"""
Orchestrates the full request-handling flow for POST
/api/v1/summarize/: pii_guard → serializer validation → prompt
building → LLM call → output validation/retry → response formatting
(see docs/patient-summary-ai-design.md §12, §16 étape 10).

pii_guard runs FIRST, against the RAW request body — deliberately
before serializer validation, not after. A plain DRF Serializer with
explicit fields silently drops any undeclared key (proven by
test_undeclared_fields_are_silently_dropped_not_rejected in
test_serializers.py, étape 7); running pii_guard on validated_data
instead of the raw payload would defeat its entire purpose, since a
leaked field would already have been filtered out by the time it got
there. This class does not catch any exception it raises or that its
collaborators raise — everything propagates to the DRF exception
handler (summary/exception_handler.py), which is the single place
responsible for turning it into the uniform error envelope.
"""

import time

from django.conf import settings
from django.utils import timezone

from ..llm.factory import LLMProviderFactory
from ..serializers import AnonymizedPatientDossierSerializer
from ..validators import pii_guard
from .prompt_builder import PromptBuilder
from .response_validator import validate_with_retry

DISCLAIMER = (
    "Résumé généré par intelligence artificielle à titre d'aide à la décision. "
    "À valider systématiquement par un professionnel de santé avant toute décision clinique."
)


class SummaryPipeline:
    def __init__(self, prompt_builder: PromptBuilder | None = None):
        self._prompt_builder = prompt_builder or PromptBuilder()

    def run(self, raw_data, request_id: str) -> dict:
        pii_guard.check(raw_data)

        serializer = AnonymizedPatientDossierSerializer(data=raw_data)
        serializer.is_valid(raise_exception=True)
        validated_data = serializer.validated_data

        prompt = self._prompt_builder.build(validated_data)

        provider = LLMProviderFactory.create()

        started_at = time.monotonic()
        first_response = provider.generate(prompt.system_prompt, prompt.user_prompt, response_format="json")
        summary, final_response = validate_with_retry(
            provider, prompt.system_prompt, prompt.user_prompt, first_response
        )
        # Wall-clock time across the whole LLM phase, including the
        # retry if one happened — more representative of what the
        # caller actually waited for than either individual
        # LLMResponse.latency_ms on its own.
        pipeline_latency_ms = round((time.monotonic() - started_at) * 1000)

        return self._format_response(request_id, summary, final_response, pipeline_latency_ms)

    def _format_response(self, request_id: str, summary, llm_response, pipeline_latency_ms: int) -> dict:
        return {
            "request_id": request_id,
            "status": "success",
            "summary": summary.model_dump(),
            "meta": {
                "provider": settings.LLM_PROVIDER,
                "model": llm_response.model,
                "tokens_prompt": llm_response.tokens_prompt,
                "tokens_completion": llm_response.tokens_completion,
                "latency_ms": pipeline_latency_ms,
                "generated_at": timezone.now().strftime("%Y-%m-%dT%H:%M:%SZ"),
            },
            "disclaimer": DISCLAIMER,
        }
