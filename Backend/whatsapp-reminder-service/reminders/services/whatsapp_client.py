"""Sends appointment-reminder messages via Meta's official WhatsApp Cloud API.

This replaces the earlier Open-WA gateway (unofficial WhatsApp Web
automation), which was free and could send arbitrary text but violated
WhatsApp's Terms of Service and put the clinic's number at risk of a
permanent ban with no appeal.

The tradeoff we took on in exchange:

A reminder goes to a patient who has not messaged the clinic, so it falls
OUTSIDE the 24-hour customer service window. Meta does not allow freeform
text there — only a pre-approved *template*. That is why there is no
_build_message() any more: the French wording now lives in the template
registered on the WhatsApp Business Account, and this module only supplies
the two positional variables it declares:

    {{1}}  patient first name
    {{2}}  appointment date, already formatted in French by reminder_job

Changing the reminder wording therefore means creating a new template and
waiting for Meta to approve it — it is no longer a one-line edit here.

Utility templates delivered outside an open service window are billed on
delivery, so the WhatsApp Business Account needs a payment method or sends
start failing.
"""
import os

import requests

API_VERSION = os.environ.get("WHATSAPP_API_VERSION", "v21.0")
GRAPH_URL = os.environ.get("WHATSAPP_GRAPH_URL", "https://graph.facebook.com")

# Meta error codes that mean "try again later", not "this appointment is
# unreachable". Anything not listed here is treated as permanent so the
# appointment gets recorded as failed instead of retried every poll forever.
TRANSIENT_META_CODES = {
    1,       # API unknown — Meta's own transient bucket
    2,       # API service temporarily unavailable
    4,       # API too many calls
    130429,  # Cloud API rate limit hit
    131048,  # spam rate limit hit
    131056,  # pair rate limit (this business/recipient pair, too frequent)
    133016,  # account temporarily unavailable (restore in progress)
    # "template name does not exist in <lang>" — which is also what Meta
    # answers while a freshly submitted template is still PENDING review.
    # Treating it as permanent would be a quiet disaster on rollout day:
    # every appointment in the batch would be recorded as failed and never
    # retried, so the first day's patients would silently get nothing even
    # after approval landed an hour later. Retrying costs only a log line.
    132001,
}


class WhatsAppNotConfigured(Exception):
    pass


class WhatsAppSendError(Exception):
    pass


class WhatsAppTransientError(Exception):
    """Not the appointment's fault — e.g. a rate limit or a Meta-side blip.
    Callers should NOT record this as a permanent failure; the next
    scheduler poll should retry."""
    pass


# ── Template management ───────────────────────────────────────────────────
#
# The reminder wording is not freeform: outside the 24-hour customer-service
# window Meta delivers only a template it has approved. So "personalise the
# message" is really three steps — write it, submit it, wait for review — and
# the clinic needs to see which step it is on. These helpers read that state
# from Meta and submit a new wording for review.


class WhatsAppTemplateError(Exception):
    pass


_waba_id_cache = None


def get_waba_id() -> str:
    """The WhatsApp Business Account id that owns the sending number.

    Prefers WHATSAPP_WABA_ID. When that is unset — it is not in the compose
    file today — it is discovered from the token itself: /debug_token lists the
    ids each granular scope was granted on, and whatsapp_business_management is
    granted on the WABA. Cached, because it never changes for a given token.
    """
    global _waba_id_cache

    configured = os.environ.get("WHATSAPP_WABA_ID")
    if configured:
        return configured
    if _waba_id_cache:
        return _waba_id_cache

    token = os.environ.get("WHATSAPP_TOKEN")
    if not token:
        raise WhatsAppNotConfigured("WHATSAPP_TOKEN is not set")

    try:
        resp = requests.get(
            f"{GRAPH_URL}/{API_VERSION}/debug_token",
            params={"input_token": token, "access_token": token},
            timeout=20,
        )
    except requests.RequestException as exc:
        raise WhatsAppTransientError(f"could not reach the Graph API: {exc}") from exc

    if resp.status_code != 200:
        raise WhatsAppTemplateError(
            f"could not identify the WhatsApp Business Account ({resp.status_code}). "
            "Set WHATSAPP_WABA_ID explicitly."
        )

    for scope in resp.json().get("data", {}).get("granular_scopes", []):
        if scope.get("scope") == "whatsapp_business_management":
            ids = scope.get("target_ids") or []
            if ids:
                _waba_id_cache = str(ids[0])
                return _waba_id_cache

    raise WhatsAppTemplateError(
        "the token carries no whatsapp_business_management scope, so the "
        "Business Account id cannot be discovered. Set WHATSAPP_WABA_ID."
    )


def list_templates() -> list:
    """Every template on the WABA, with its review status."""
    token = os.environ.get("WHATSAPP_TOKEN")
    if not token:
        raise WhatsAppNotConfigured("WHATSAPP_TOKEN is not set")

    waba_id = get_waba_id()
    try:
        resp = requests.get(
            f"{GRAPH_URL}/{API_VERSION}/{waba_id}/message_templates",
            params={"fields": "name,language,status,category,components,rejected_reason", "limit": 100},
            headers={"Authorization": f"Bearer {token}"},
            timeout=20,
        )
    except requests.RequestException as exc:
        raise WhatsAppTransientError(f"could not reach the Graph API: {exc}") from exc

    if resp.status_code != 200:
        raise WhatsAppTemplateError(f"{resp.status_code}: {resp.text[:300]}")
    return resp.json().get("data", [])


def _body_text(template: dict) -> str:
    for comp in template.get("components") or []:
        if (comp.get("type") or "").upper() == "BODY":
            return comp.get("text") or ""
    return ""


def get_template_status(name: str, language: str) -> dict:
    """Where the clinic's reminder template stands with Meta.

    `status` is Meta's own: APPROVED, PENDING, REJECTED, and others. Only
    APPROVED actually sends — a PENDING template is refused at send time with
    error 132001, which is why the UI must be able to say which it is.
    """
    for t in list_templates():
        if t.get("name") == name and t.get("language") == language:
            return {
                "found": True,
                "name": t.get("name"),
                "language": t.get("language"),
                "status": (t.get("status") or "UNKNOWN").upper(),
                "category": t.get("category"),
                "rejected_reason": t.get("rejected_reason"),
                "body_text": _body_text(t),
            }
    return {"found": False, "name": name, "language": language, "status": "NOT_FOUND"}


def submit_template(name: str, language: str, body_text: str, category: str = "UTILITY") -> dict:
    """Send a wording to Meta for review. It starts PENDING, never APPROVED.

    Meta rejects a re-submission of a name+language that already exists, so a
    changed wording needs either a new name or an edit in WhatsApp Manager.
    This is a real, outward change to the clinic's business account: callers
    must only reach it from an explicit action by the user, never a poll.
    """
    token = os.environ.get("WHATSAPP_TOKEN")
    if not token:
        raise WhatsAppNotConfigured("WHATSAPP_TOKEN is not set")

    if "{{1}}" not in body_text:
        raise WhatsAppTemplateError(
            "the wording must contain {{1}} (the patient's first name); Meta "
            "rejects a template whose example variables do not match its text."
        )

    waba_id = get_waba_id()
    payload = {
        "name": name,
        "language": language,
        "category": category,
        "components": [
            {
                "type": "BODY",
                "text": body_text,
                # Meta requires a worked example for every variable, or the
                # submission is refused before a human ever reviews it.
                "example": {"body_text": [["Fatima", "13/09/2026"]]},
            }
        ],
    }

    try:
        resp = requests.post(
            f"{GRAPH_URL}/{API_VERSION}/{waba_id}/message_templates",
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json; charset=utf-8",
            },
            json=payload,
            timeout=60,
        )
    except requests.RequestException as exc:
        raise WhatsAppTransientError(f"could not reach the Graph API: {exc}") from exc

    if resp.status_code not in (200, 201):
        try:
            error = resp.json().get("error", {})
            detail = error.get("error_user_msg") or error.get("message") or resp.text[:300]
        except ValueError:
            detail = resp.text[:300]
        raise WhatsAppTemplateError(f"{resp.status_code}: {detail}")

    return resp.json()


def _config():
    token = os.environ.get("WHATSAPP_TOKEN")
    phone_number_id = os.environ.get("WHATSAPP_PHONE_NUMBER_ID")

    if not token or not phone_number_id:
        raise WhatsAppNotConfigured(
            "WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID must both be set — "
            "see .env.example."
        )

    # The template must already be APPROVED on the WABA; a PENDING or
    # REJECTED one is rejected at send time with error 132001.
    template = os.environ.get("WHATSAPP_TEMPLATE_NAME", "rappel_rendez_vous")
    language = os.environ.get("WHATSAPP_TEMPLATE_LANG", "fr")
    return token, phone_number_id, template, language


def send_appointment_reminder(
    to_e164: str,
    patient_first_name: str,
    appointment_date_str: str,
    template: str = None,
    language: str = None,
) -> None:
    token, phone_number_id, env_template, env_language = _config()
    # The clinic's settings win over the env defaults, so changing the
    # template in Settings takes effect without editing compose and
    # restarting the container.
    template = template or env_template
    language = language or env_language

    # `to` takes the number in E.164 *without* the leading '+', which is
    # exactly what phone.normalize_phone() already produces.
    url = f"{GRAPH_URL}/{API_VERSION}/{phone_number_id}/messages"
    payload = {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": to_e164,
        "type": "template",
        "template": {
            "name": template,
            "language": {"code": language},
            "components": [
                {
                    "type": "body",
                    # Positional parameters — order matters and must match
                    # the {{1}}/{{2}} order declared in the approved template.
                    "parameters": [
                        {"type": "text", "text": patient_first_name},
                        {"type": "text", "text": appointment_date_str},
                    ],
                }
            ],
        },
    }

    try:
        resp = requests.post(
            url,
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=20,
        )
    except requests.RequestException as exc:
        # DNS hiccup, TLS reset, read timeout — the appointment is fine,
        # the network was not. Retry on the next poll.
        raise WhatsAppTransientError(f"could not reach the Graph API: {exc}") from exc

    if resp.status_code == 200:
        return

    # Meta puts the useful part in a JSON error object; fall back to the raw
    # body when it answers with something that isn't JSON (a proxy error page).
    try:
        error = resp.json().get("error", {})
    except ValueError:
        error = {}
    code = error.get("code")
    # error.message is often just "(#100) Invalid parameter"; the sentence
    # that actually says what is wrong lives in error_data.details.
    detail = error.get("error_data", {}).get("details") or error.get("message") or resp.text

    if resp.status_code == 429 or resp.status_code >= 500 or code in TRANSIENT_META_CODES:
        raise WhatsAppTransientError(f"{resp.status_code}/{code}: {detail}")

    raise WhatsAppSendError(f"{resp.status_code}/{code}: {detail}")
