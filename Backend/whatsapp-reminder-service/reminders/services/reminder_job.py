"""Core reminder batch.

Two reminders per appointment: one the day before, one on the morning itself.
Both run in the same batch, keyed separately in SentReminder, so a patient who
was reminded yesterday still gets the day-of reminder — and neither can fire
twice.

SentReminder, not the clock, is the source of truth for "already done", which
is what makes the job safe to call as often as the scheduler likes. Only a
reminder actually SENT blocks a retry: a row recorded as failed is attempted
again on the next poll, because a failure is an undelivered reminder. That is
deliberate — 54 reminders were once recorded as failed by the dead Open-WA
gateway, and keying on the appointment alone meant those patients would never
have been reminded again even after the transport was fixed.

A transient error (rate limit, Meta-side blip, template still in review) is
not recorded at all, so the next poll simply retries it.
"""
import logging
from datetime import date, timedelta

from ..models import SentReminder
from . import source_db
from .phone import normalize_phone
from .whatsapp_client import (
    WhatsAppNotConfigured,
    WhatsAppSendError,
    WhatsAppTransientError,
    send_appointment_reminder,
)

logger = logging.getLogger(__name__)


def run_reminder_batch(dry_run: bool = False, force: bool = False) -> dict:
    """Remind the appointments the clinic's settings ask for.

    Which windows run, and for which appointment types, comes from
    `whatsapp_reminder_settings` — not from this file. `force` runs the batch
    even when the clinic has reminders switched off, which is what the manual
    `send_reminders` command uses for a deliberate test.

    Returns the combined counters, plus a per-window breakdown under "windows".
    """
    settings = source_db.get_reminder_settings()
    types = settings.get("appointment_types") or source_db.ALL_TYPES

    total = {
        "considered": 0, "sent": 0, "skipped": 0, "failed": 0,
        "windows": {},
        "enabled": bool(settings.get("enabled")),
        "appointment_types": types,
    }

    if not settings.get("enabled") and not force:
        # Not an error: the doctor turned reminders off. Say so plainly, since
        # this is the one line that explains a batch that sent nothing.
        logger.info("reminders are disabled in settings — nothing sent")
        total["reason"] = "disabled"
        return total

    today = date.today()
    windows = []
    days_before = int(settings.get("days_before") or 0)
    if settings.get("same_day_reminder"):
        windows.append((SentReminder.KIND_SAME_DAY, today))
    if days_before > 0:
        windows.append((SentReminder.KIND_DAY_BEFORE, today + timedelta(days=days_before)))

    if not windows:
        # days_before = 0 and the same-day reminder off: on, but with nothing
        # to send. Worth a line, or it looks identical to a broken job.
        logger.info("reminders are enabled but no window is active — nothing to send")
        total["reason"] = "no_window"
        return total

    total["days_before"] = days_before
    total["template"] = f"{settings.get('template_name')} ({settings.get('template_lang')})"
    for kind, target_date in windows:
        r = _run_window(kind, target_date, dry_run, types, settings)
        for key in ("considered", "sent", "skipped", "failed"):
            total[key] += r[key]
        total["windows"][kind] = r
    return total


def _run_window(kind: str, target_date, dry_run: bool, appointment_types=None, settings=None) -> dict:
    settings = settings or {}
    appointments = source_db.get_appointments_on(target_date, appointment_types or source_db.ALL_TYPES)

    # Only a reminder of THIS kind that actually went out blocks a resend.
    already_sent_ids = set(
        SentReminder.objects.filter(
            kind=kind,
            status=SentReminder.STATUS_SENT,
            appointment_id__in=[a["appointment_id"] for a in appointments],
        ).values_list("appointment_id", flat=True)
    )

    result = {"considered": len(appointments), "sent": 0, "skipped": 0, "failed": 0}

    for appt in appointments:
        appointment_id = appt["appointment_id"]
        if appointment_id in already_sent_ids:
            result["skipped"] += 1
            continue

        phone_e164 = normalize_phone(appt["phone_num"])
        appointment_date_str = appt["appointment_date"].strftime("%d/%m/%Y")

        if not phone_e164:
            logger.warning(
                "appointment %s: unusable phone number %r, skipping",
                appointment_id, appt["phone_num"],
            )
            _record(kind, appointment_id, appt, phone_e164 or "", "failed", "invalid phone number", dry_run)
            result["failed"] += 1
            continue

        if dry_run:
            logger.info(
                "[dry-run] %s: would remind appointment %s (%s %s -> %s) for %s",
                kind, appointment_id, appt["first_name"], appt["last_name"],
                phone_e164, appointment_date_str,
            )
            result["sent"] += 1
            continue

        try:
            send_appointment_reminder(
                phone_e164,
                appt["first_name"],
                appointment_date_str,
                template=settings.get("template_name"),
                language=settings.get("template_lang"),
            )
        except WhatsAppNotConfigured as exc:
            logger.error("WhatsApp not configured: %s", exc)
            # Don't record — nothing was actually attempted, so a future
            # poll (once configured) should still try this appointment.
            result["failed"] += 1
            continue
        except WhatsAppTransientError as exc:
            logger.warning("appointment %s: transient error, will retry: %s", appointment_id, exc)
            result["failed"] += 1
            continue
        except WhatsAppSendError as exc:
            logger.error("appointment %s: send failed: %s", appointment_id, exc)
            _record(kind, appointment_id, appt, phone_e164, "failed", str(exc), dry_run)
            result["failed"] += 1
            continue

        _record(kind, appointment_id, appt, phone_e164, "sent", "", dry_run)
        result["sent"] += 1

    return result


def _record(kind, appointment_id, appt, phone_e164, status, error, dry_run):
    if dry_run:
        return
    # Keyed on (appointment, kind): update_or_create on the appointment
    # alone would let the day-of reminder overwrite the day-before row.
    SentReminder.objects.update_or_create(
        appointment_id=appointment_id,
        kind=kind,
        defaults={
            "patient_id": appt["patient_id"],
            "appointment_date": appt["appointment_date"],
            "phone_e164": phone_e164,
            "status": status,
            "error": error,
        },
    )
