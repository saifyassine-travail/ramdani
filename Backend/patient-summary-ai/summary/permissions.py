import hmac

from django.conf import settings
from rest_framework.permissions import BasePermission


class HasValidServiceApiKey(BasePermission):
    """
    Grants access only if the request carries an X-API-Key header
    matching settings.SERVICE_API_KEY.

    Not yet applied to any view — GET /health/ is deliberately
    unauthenticated (see docs/patient-summary-ai-design.md §9), this
    class exists now so it is ready for SummarizeView (added in a
    later step).

    Comparison uses hmac.compare_digest (constant-time) rather than
    `==` to avoid leaking timing information about how many leading
    characters of the key matched — a standard defense against timing
    attacks on secret comparison.
    """

    message = "Invalid or missing API key."

    def has_permission(self, request, view) -> bool:
        provided = request.headers.get("X-API-Key", "")
        expected = settings.SERVICE_API_KEY

        if not expected or not provided:
            return False

        return hmac.compare_digest(provided, expected)
