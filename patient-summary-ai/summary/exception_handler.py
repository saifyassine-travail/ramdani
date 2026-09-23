"""
Single point of translation from any exception raised while handling
a request into the uniform error envelope of
docs/patient-summary-ai-design.md §8/§12. Wired via
REST_FRAMEWORK["EXCEPTION_HANDLER"] (config/settings/base.py) — DRF
calls this for every exception raised inside a view, DRF-native or not.

Never lets a raw Python traceback (or Django's DEBUG error page) reach
the caller: the final branch below is an unconditional catch-all, so
this function never returns None — an unmapped exception still gets a
safe, generic 500 response, it just also gets logged with a full
traceback server-side via logger.exception().

Response messages are deliberately generic for provider/LLM-related
errors (PROVIDER_ERROR, INVALID_LLM_OUTPUT): the underlying exception
may embed raw LLM output text, which has no reason to be echoed back
over the wire to Laravel. The full detail is only ever logged
server-side, never included in the HTTP response body.
"""

import logging

from rest_framework import exceptions as drf_exceptions
from rest_framework.response import Response

from .llm.exceptions import ProviderAPIError, ProviderAuthError, ProviderTimeoutError
from .services.response_validator import InvalidLLMOutputError
from .validators.pii_guard import PiiDetectedError

logger = logging.getLogger("summary")

# Order doesn't matter for correctness here: none of these exception
# types are subclasses of one another, so isinstance() matching is
# unambiguous regardless of iteration order.
_ERROR_MAP: dict[type[Exception], tuple[str, int, str]] = {
    PiiDetectedError: (
        "PII_DETECTED",
        400,
        "Une donnée personnelle potentielle a été détectée dans la requête.",
    ),
    drf_exceptions.ValidationError: (
        "INVALID_PAYLOAD",
        400,
        "Le format de la requête est invalide.",
    ),
    drf_exceptions.ParseError: (
        "INVALID_PAYLOAD",
        400,
        "Le corps de la requête n'est pas un JSON valide.",
    ),
    drf_exceptions.NotAuthenticated: (
        "UNAUTHORIZED",
        401,
        "Clé API invalide ou manquante.",
    ),
    drf_exceptions.PermissionDenied: (
        # Safety net: SummarizeView.permission_denied() forces
        # NotAuthenticated instead, but this stays mapped in case a
        # future view under this handler doesn't override it.
        "UNAUTHORIZED",
        401,
        "Clé API invalide ou manquante.",
    ),
    drf_exceptions.Throttled: (
        "RATE_LIMITED",
        429,
        "Trop de requêtes. Réessayez plus tard.",
    ),
    ProviderTimeoutError: (
        "PROVIDER_TIMEOUT",
        504,
        "Le fournisseur IA n'a pas répondu dans le délai imparti.",
    ),
    ProviderAuthError: (
        "PROVIDER_ERROR",
        502,
        "Le fournisseur IA a refusé les identifiants configurés.",
    ),
    ProviderAPIError: (
        "PROVIDER_ERROR",
        502,
        "Le fournisseur IA a renvoyé une erreur.",
    ),
    InvalidLLMOutputError: (
        "INVALID_LLM_OUTPUT",
        502,
        "Le fournisseur IA n'a pas retourné un résultat exploitable.",
    ),
}


def custom_exception_handler(exc, context) -> Response:
    request = context.get("request")
    request_id = getattr(request, "summary_request_id", None) if request is not None else None

    for exc_type, (code, status_code, message) in _ERROR_MAP.items():
        if isinstance(exc, exc_type):
            logger.warning(
                "summarize request failed: request_id=%s code=%s detail=%s",
                request_id, code, str(exc)[:500],
            )
            return Response(_envelope(request_id, code, message), status=status_code)

    # Unanticipated exception: log the full traceback server-side, but
    # never expose it — this is the "never leak a Python trace" guarantee.
    logger.exception("Unhandled exception in patient-summary-ai: request_id=%s", request_id)
    return Response(
        _envelope(request_id, "INTERNAL_ERROR", "Une erreur interne est survenue."),
        status=500,
    )


def _envelope(request_id: str | None, code: str, message: str) -> dict:
    return {
        "request_id": request_id,
        "status": "error",
        "error": {"code": code, "message": message},
    }
