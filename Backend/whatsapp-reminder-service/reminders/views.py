import json
import logging
import os

from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_POST

from .models import SentReminder

logger = logging.getLogger(__name__)


@require_GET
def health(request):
    last = SentReminder.objects.order_by("-sent_at").first()
    return JsonResponse(
        {
            "status": "ok",
            "last_reminder_sent_at": last.sent_at.isoformat() if last else None,
        }
    )


@csrf_exempt
@require_POST
def send_now(request):
    """Manual trigger for testing — internal network only (this service has
    no published port), so no auth beyond that. Accepts ?dry_run=1."""
    from .services.reminder_job import run_reminder_batch

    dry_run = request.GET.get("dry_run") == "1"
    result = run_reminder_batch(dry_run=dry_run)
    return JsonResponse({"dry_run": dry_run, **result})


@require_GET
def status(request):
    """Everything the Settings page needs to describe the reminder honestly:
    the clinic's settings, whether the poller is actually running, where the
    template stands with Meta, and what has been sent.

    Deliberately one endpoint: the page has to show "enabled" and "approved"
    together, because either one being false means nothing goes out, and two
    separate calls invite a UI that shows one without the other.
    """
    from .services import source_db
    from .services.whatsapp_client import (
        WhatsAppNotConfigured,
        WhatsAppTemplateError,
        WhatsAppTransientError,
        get_template_status,
    )

    settings = source_db.get_reminder_settings()

    # The env kill switch is separate from the clinic's own toggle, and the
    # page must not claim reminders are live when the poller is off.
    scheduler_disabled = os.environ.get("WHATSAPP_REMINDER_DISABLE_SCHEDULER") == "true"
    credentials_set = bool(
        os.environ.get("WHATSAPP_TOKEN") and os.environ.get("WHATSAPP_PHONE_NUMBER_ID")
    )

    template = {"status": "UNCHECKED", "found": None, "error": None}
    if credentials_set and request.GET.get("check_template") != "0":
        try:
            template = get_template_status(
                settings.get("template_name"), settings.get("template_lang")
            )
            template["error"] = None
        except (WhatsAppNotConfigured, WhatsAppTemplateError, WhatsAppTransientError) as exc:
            # A Meta outage must not take the Settings page down with it.
            logger.warning("template status unavailable: %s", exc)
            template = {"status": "UNAVAILABLE", "found": None, "error": str(exc)}

    last = SentReminder.objects.order_by("-sent_at").first()
    sent_total = SentReminder.objects.filter(status=SentReminder.STATUS_SENT).count()

    return JsonResponse(
        {
            "settings": settings,
            "scheduler_running": not scheduler_disabled,
            "scheduler_disabled_by_env": scheduler_disabled,
            "credentials_configured": credentials_set,
            "template": template,
            "last_reminder_sent_at": last.sent_at.isoformat() if last else None,
            "sent_total": sent_total,
        }
    )


@require_GET
def preview(request):
    """Who the next batch would message, without sending anything.

    Runs the real batch in dry-run, so it exercises the same window and type
    filters the scheduler will — a preview built from a separate query would
    be free to disagree with what actually gets sent.
    """
    from .services.reminder_job import run_reminder_batch

    return JsonResponse(run_reminder_batch(dry_run=True, force=True))


@csrf_exempt
@require_POST
def submit_template(request):
    """Send the clinic's wording to Meta for review.

    This writes to the clinic's WhatsApp Business Account, so it is only ever
    reached from an explicit action in Settings — never from the poller.
    """
    from .services import source_db
    from .services.whatsapp_client import (
        WhatsAppNotConfigured,
        WhatsAppTemplateError,
        WhatsAppTransientError,
        submit_template as do_submit,
    )

    try:
        body = json.loads(request.body or b"{}")
    except ValueError:
        return JsonResponse({"error": "invalid JSON body"}, status=400)

    settings = source_db.get_reminder_settings()
    name = body.get("template_name") or settings.get("template_name")
    language = body.get("template_lang") or settings.get("template_lang")
    text = body.get("message") or settings.get("message")

    if not text or not text.strip():
        return JsonResponse(
            {"error": "no wording to submit — write the message first"}, status=400
        )

    try:
        result = do_submit(name, language, text.strip())
    except WhatsAppNotConfigured as exc:
        return JsonResponse({"error": str(exc)}, status=503)
    except WhatsAppTransientError as exc:
        return JsonResponse({"error": str(exc)}, status=503)
    except WhatsAppTemplateError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    return JsonResponse({"submitted": True, "template_name": name,
                         "template_lang": language, "meta": result})
