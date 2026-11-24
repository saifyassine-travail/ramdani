import logging
import uuid

from rest_framework import exceptions as drf_exceptions
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import HasValidServiceApiKey
from .services.pipeline import SummaryPipeline
from .throttling import SummarizeThrottle

logger = logging.getLogger("summary")


class HealthView(APIView):
    """
    Liveness check — deliberately unauthenticated (see design §9) so
    it can be probed by orchestration/monitoring tooling without
    knowing the service's shared secret. Not meant to be reachable
    from outside the internal network (enforced at the reverse proxy
    / network level, not by this view).

    Currently a pure liveness check. A readiness check (verifying the
    configured LLM provider is actually reachable) will be added once
    the LLM provider abstraction exists (see design §16, étape 8) —
    there is nothing to check yet.
    """

    permission_classes = [AllowAny]

    def get(self, request):
        return Response({"status": "ok", "service": "patient-summary-ai"})


class SummarizeView(APIView):
    """
    POST /api/v1/summarize/ — runs the full pipeline (see
    summary/services/pipeline.py) and returns the structured summary
    envelope (design §8). Deliberately thin: all business logic lives
    in SummaryPipeline, this view only handles HTTP concerns (auth,
    throttling, request_id extraction) and lets any exception from the
    pipeline propagate to the custom exception handler.
    """

    permission_classes = [HasValidServiceApiKey]
    throttle_classes = [SummarizeThrottle]
    throttle_scope = "summarize"

    def permission_denied(self, request, message=None, code=None):
        # DRF's default permission_denied() raises PermissionDenied
        # (403) whenever there are no configured authenticators — this
        # service has none (see UNAUTHENTICATED_USER in settings), so
        # that default would never produce the 401 the design's error
        # table (§8) specifies for a bad/missing API key. Forcing
        # NotAuthenticated here makes DRF map it to 401 instead.
        raise drf_exceptions.NotAuthenticated(detail=message or HasValidServiceApiKey.message)

    def post(self, request):
        request_id = self._extract_or_generate_request_id(request.data)
        # Stashed on the request so the exception handler can include
        # it in an error envelope even when the pipeline fails before
        # producing any result of its own.
        request.summary_request_id = request_id

        result = SummaryPipeline().run(request.data, request_id=request_id)

        # Design §14: correlation id + safe metadata only — never the
        # summary content, so this line stays safe to ship to any log
        # aggregator without redaction logic of its own.
        meta = result.get("meta", {})
        logger.info(
            "summarize request succeeded: request_id=%s provider=%s latency_ms=%s",
            request_id, meta.get("provider"), meta.get("latency_ms"),
        )

        return Response(result, status=200)

    @staticmethod
    def _extract_or_generate_request_id(data) -> str:
        candidate = data.get("request_id") if isinstance(data, dict) else None
        return candidate if isinstance(candidate, str) and candidate else str(uuid.uuid4())
