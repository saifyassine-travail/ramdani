"""Read-only access to the shared `mediassist` Postgres database (owned by
the Laravel backend — see Backend/MediAssist). This service never writes
here; it only reads the appointments to remind and the clinic's reminder
settings. Uses the same DB_* env var names as Laravel's own .env for one
less thing to keep in sync.
"""
import logging
import os
from datetime import date, timedelta

import psycopg2
import psycopg2.extras

logger = logging.getLogger(__name__)

DEFAULT_REMINDER_HOUR = 11
DEFAULT_REMINDER_MINUTE = 0

# 'Annulé' (cancelled) appointments never get a reminder.
CANCELLED_STATUS = "Annulé"

# appointments.type holds exactly these two values in this database.
TYPE_CONSULTATION = "Consultation"
TYPE_CONTROL = "Control"
ALL_TYPES = "all"

# What the clinic gets when the settings row cannot be read at all. enabled is
# False so a database that is unreachable, or a row that was never created,
# can never be the reason patients start receiving messages unexpectedly.
DEFAULT_SETTINGS = {
    "enabled": False,
    "send_hour": DEFAULT_REMINDER_HOUR,
    "send_minute": DEFAULT_REMINDER_MINUTE,
    "days_before": 1,
    "same_day_reminder": True,
    "appointment_types": ALL_TYPES,
    "message": None,
    "template_name": os.environ.get("WHATSAPP_TEMPLATE_NAME", "rappel_rendez_vous"),
    "template_lang": os.environ.get("WHATSAPP_TEMPLATE_LANG", "fr"),
    "source": "defaults",
}


def _connect():
    return psycopg2.connect(
        host=os.environ.get("DB_HOST", "host.docker.internal"),
        port=os.environ.get("DB_PORT", "5432"),
        dbname=os.environ.get("DB_DATABASE", "mediassist"),
        user=os.environ.get("DB_USERNAME", "postgres"),
        password=os.environ.get("DB_PASSWORD", ""),
        connect_timeout=5,
    )


def get_reminder_settings() -> dict:
    """The clinic's reminder settings, from `whatsapp_reminder_settings`.

    That table holds exactly one row on purpose. These settings used to live
    in `user_settings`, which has one row per user — three of them here — and
    this function read `ORDER BY id ASC LIMIT 1`, so it took the first admin's
    row rather than the doctor's. Changing the send time in her own Settings
    page would have done nothing, silently.

    Falls back to `user_settings` when the new table is absent, so a service
    container older or newer than the database keeps working either way.
    """
    try:
        with _connect() as conn, conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                """
                SELECT enabled, send_hour, send_minute, days_before,
                       same_day_reminder, appointment_types, message,
                       template_name, template_lang
                FROM whatsapp_reminder_settings
                ORDER BY id ASC LIMIT 1
                """
            )
            row = cur.fetchone()
            if row:
                settings = dict(DEFAULT_SETTINGS)
                settings.update({k: v for k, v in row.items() if v is not None})
                settings["source"] = "whatsapp_reminder_settings"
                return settings
    except Exception as exc:  # table missing, DB down, permissions
        logger.warning("could not read whatsapp_reminder_settings: %s", exc)

    return _legacy_settings_from_user_settings()


def _legacy_settings_from_user_settings() -> dict:
    """Pre-migration fallback: the hour/minute columns on `user_settings`.

    `enabled` stays False here: the old schema had no such flag, and guessing
    True would turn sending on from a fallback path.
    """
    settings = dict(DEFAULT_SETTINGS)
    try:
        with _connect() as conn, conn.cursor() as cur:
            cur.execute(
                "SELECT whatsapp_reminder_hour, whatsapp_reminder_minute "
                "FROM user_settings ORDER BY id ASC LIMIT 1"
            )
            row = cur.fetchone()
            if row:
                if row[0] is not None:
                    settings["send_hour"] = int(row[0])
                if row[1] is not None:
                    settings["send_minute"] = int(row[1])
                settings["source"] = "user_settings (legacy)"
    except Exception as exc:
        logger.warning("could not read user_settings either: %s", exc)
    return settings


def get_reminder_time() -> tuple[int, int]:
    """Kept for callers that only need the time."""
    s = get_reminder_settings()
    return int(s["send_hour"]), int(s["send_minute"])


def get_appointments_on(target_date, appointment_types=ALL_TYPES):
    """Non-cancelled appointments on `target_date`, with the patient's name
    and raw phone number. Returns a list of dicts.

    `appointment_types` is 'all', or one of appointments.type's values, so the
    clinic can remind consultations only, controls only, or both.
    """
    type_clause = ""
    params = [target_date, CANCELLED_STATUS]
    if appointment_types and appointment_types != ALL_TYPES:
        type_clause = "AND a.type = %s"
        params.append(appointment_types)

    with _connect() as conn:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    a."ID_RV" AS appointment_id,
                    a.appointment_date,
                    p."ID_patient" AS patient_id,
                    p.first_name,
                    p.last_name,
                    p.phone_num,
                    a.type AS appointment_type
                FROM appointments a
                JOIN patients p ON p."ID_patient" = a."ID_patient"
                WHERE a.appointment_date = %s
                  AND a.status != %s
                  AND (p.archived IS NULL OR p.archived = false)
                  """ + type_clause + """
                """,
                params,
            )
            return list(cur.fetchall())


def get_today_appointments(appointment_types=ALL_TYPES):
    return get_appointments_on(date.today(), appointment_types)


def get_tomorrow_appointments(appointment_types=ALL_TYPES):
    return get_appointments_on(date.today() + timedelta(days=1), appointment_types)
