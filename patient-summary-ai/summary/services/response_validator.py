"""
Parses and validates the LLM's raw text output against
MedicalSummarySchema, with a single corrective retry on invalid JSON
(see docs/patient-summary-ai-design.md §9, §12: "un seul retry avec un
prompt correctif... si échec persistant → erreur INVALID_LLM_OUTPUT").
"""

import json
import re

from pydantic import ValidationError

from summary.llm.base import BaseLLMProvider, LLMResponse
from summary.schemas import MedicalSummarySchema

MAX_RETRIES = 1

# Real chat models (Llama 3.3 in particular) often wrap their JSON in a
# ```json ... ``` markdown fence, or add a short sentence before/after
# it, despite being told not to. Rather than burn the single corrective
# retry (and Groq tokens) on that, extract the JSON object defensively
# first. The stub used in tests never does this, which is why it only
# surfaced against a real provider.
_FENCE_RE = re.compile(r"```(?:json)?\s*(.*?)\s*```", re.DOTALL | re.IGNORECASE)


def _extract_json(raw_content: str) -> str:
    text = (raw_content or "").strip()

    # 1. Unwrap a ```json ... ``` (or plain ``` ... ```) fence if present.
    fence_match = _FENCE_RE.search(text)
    if fence_match:
        text = fence_match.group(1).strip()

    # 2. If there is still leading/trailing prose, keep only the outermost
    #    JSON object (first "{" to last "}").
    if not text.startswith("{"):
        start, end = text.find("{"), text.rfind("}")
        if start != -1 and end != -1 and end > start:
            text = text[start : end + 1]

    return text


class InvalidLLMOutputError(Exception):
    """
    Raised when the LLM output is not valid JSON, or doesn't match
    MedicalSummarySchema — even after the single corrective retry.
    """


def parse_and_validate(raw_content: str) -> MedicalSummarySchema:
    """Pure parse+validate step, no retry, no network call."""
    try:
        data = json.loads(_extract_json(raw_content))
    except (json.JSONDecodeError, TypeError) as exc:
        raise InvalidLLMOutputError(f"LLM output is not valid JSON: {exc}") from exc

    try:
        return MedicalSummarySchema.model_validate(data)
    except ValidationError as exc:
        raise InvalidLLMOutputError(f"LLM output does not match the expected schema: {exc}") from exc


def validate_with_retry(
    provider: BaseLLMProvider,
    system_prompt: str,
    user_prompt: str,
    response: LLMResponse,
) -> tuple[MedicalSummarySchema, LLMResponse]:
    """
    Validates `response` (the LLM's first attempt). On failure, calls
    the provider exactly once more with a corrective prompt and
    validates that second attempt. Returns the validated schema
    together with whichever LLMResponse actually succeeded, so the
    caller's token/latency accounting reflects the retry when one
    happened.
    """
    try:
        return parse_and_validate(response.content), response
    except InvalidLLMOutputError as first_error:
        corrective_prompt = _build_corrective_prompt(user_prompt, response.content, str(first_error))
        retried_response = provider.generate(system_prompt, corrective_prompt, response_format="json")

        try:
            return parse_and_validate(retried_response.content), retried_response
        except InvalidLLMOutputError as second_error:
            raise InvalidLLMOutputError(
                f"LLM output still invalid after {MAX_RETRIES} corrective retry: {second_error}"
            ) from second_error


def _build_corrective_prompt(original_user_prompt: str, previous_output: str, error: str) -> str:
    return (
        "Ta réponse précédente n'est pas un JSON valide ou ne respecte pas le schéma demandé.\n"
        f"Erreur : {error}\n\n"
        f"Ta réponse précédente était :\n{previous_output}\n\n"
        "Corrige-la et renvoie UNIQUEMENT un objet JSON valide conforme au schéma indiqué dans "
        "les instructions système, sans aucun texte additionnel, sans balises markdown.\n\n"
        "Voici à nouveau les données du patient pour référence :\n"
        f"{original_user_prompt}"
    )
