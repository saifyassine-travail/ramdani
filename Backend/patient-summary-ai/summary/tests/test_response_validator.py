import json
from unittest.mock import MagicMock

import pytest

from summary.llm.base import BaseLLMProvider, LLMResponse
from summary.schemas import MedicalSummarySchema
from summary.services.response_validator import (
    InvalidLLMOutputError,
    parse_and_validate,
    validate_with_retry,
)

VALID_SUMMARY_JSON = json.dumps(
    {
        "overview": "Patiente de 34 ans suivie pour diabète type 2 et HTA.",
        "active_problems": ["Diabète type 2 déséquilibré"],
        "chronic_conditions": ["Diabète type 2", "HTA"],
        "allergies": ["Pénicilline"],
        "risk_factors": ["Tabagisme sevré"],
        "current_treatment": ["Metformine 1000 mg x2/j"],
        "key_findings": ["HbA1c 8.6 %"],
        "notable_evolutions": ["TA 165/100 → 128/80"],
        "past_history": ["Angine bactérienne traitée (mai 2026)"],
        "attention_flags": ["Aucun contrôle de la glycémie enregistré depuis 6 mois"],
        "recommended_followup": "Contrôle glycémique à programmer",
        "timeline_highlights": [{"date": "2026-05-10", "event": "Angine bactérienne traitée"}],
    }
)


def _llm_response(content: str) -> LLMResponse:
    return LLMResponse(
        content=content, raw_json=None, tokens_prompt=100, tokens_completion=50, latency_ms=500, model="test-model"
    )


class TestParseAndValidate:
    def test_accepts_a_fully_valid_summary(self) -> None:
        result = parse_and_validate(VALID_SUMMARY_JSON)

        assert isinstance(result, MedicalSummarySchema)
        assert result.overview.startswith("Patiente de 34 ans")
        assert result.chronic_conditions == ["Diabète type 2", "HTA"]
        assert result.allergies == ["Pénicilline"]
        assert result.current_treatment == ["Metformine 1000 mg x2/j"]
        assert result.timeline_highlights[0].date == "2026-05-10"

    def test_accepts_a_null_recommended_followup(self) -> None:
        data = json.loads(VALID_SUMMARY_JSON)
        data["recommended_followup"] = None

        result = parse_and_validate(json.dumps(data))

        assert result.recommended_followup is None

    def test_accepts_empty_optional_lists(self) -> None:
        data = json.loads(VALID_SUMMARY_JSON)
        data.update(active_problems=[], chronic_conditions=[], allergies=[], current_treatment=[],
                    attention_flags=[], timeline_highlights=[])

        result = parse_and_validate(json.dumps(data))

        assert result.active_problems == []
        assert result.allergies == []

    def test_rejects_text_that_is_not_json(self) -> None:
        with pytest.raises(InvalidLLMOutputError, match="not valid JSON"):
            parse_and_validate("Voici le résumé du patient : tout va bien.")

    def test_accepts_json_wrapped_in_a_markdown_fence(self) -> None:
        # Llama 3.3 often does this despite being told not to.
        fenced = f"```json\n{VALID_SUMMARY_JSON}\n```"

        result = parse_and_validate(fenced)

        assert result.overview.startswith("Patiente de 34 ans")

    def test_accepts_json_with_surrounding_prose(self) -> None:
        wrapped = f"Voici le résumé demandé :\n{VALID_SUMMARY_JSON}\nN'hésitez pas si besoin."

        result = parse_and_validate(wrapped)

        assert result.allergies == ["Pénicilline"]

    def test_rejects_json_missing_the_required_overview_field(self) -> None:
        data = json.loads(VALID_SUMMARY_JSON)
        del data["overview"]

        with pytest.raises(InvalidLLMOutputError, match="expected schema"):
            parse_and_validate(json.dumps(data))

    def test_rejects_an_empty_overview(self) -> None:
        data = json.loads(VALID_SUMMARY_JSON)
        data["overview"] = ""

        with pytest.raises(InvalidLLMOutputError):
            parse_and_validate(json.dumps(data))

    def test_rejects_unexpected_extra_top_level_fields(self) -> None:
        data = json.loads(VALID_SUMMARY_JSON)
        data["diagnosis"] = "Should never be here"

        with pytest.raises(InvalidLLMOutputError, match="expected schema"):
            parse_and_validate(json.dumps(data))

    def test_drops_a_timeline_highlight_that_carries_no_event(self) -> None:
        # A date with no event text has nothing to display, so it is
        # dropped instead of invalidating the whole summary — which would
        # cost the doctor another full generation. See _as_timeline.
        data = json.loads(VALID_SUMMARY_JSON)
        data["timeline_highlights"] = [{"date": "2026-05-10"}]  # missing "event"

        assert parse_and_validate(json.dumps(data)).timeline_highlights == []

    def test_accepts_a_timeline_highlight_using_an_alternative_event_key(self) -> None:
        data = json.loads(VALID_SUMMARY_JSON)
        data["timeline_highlights"] = [{"date": "2026-05-10", "description": "Contrôle"}]

        highlights = parse_and_validate(json.dumps(data)).timeline_highlights

        assert [(h.date, h.event) for h in highlights] == [("2026-05-10", "Contrôle")]

    def test_reshapes_list_fields_a_small_model_returns_as_text_or_null(self) -> None:
        # qwen2.5:3b does this on nearly every call: one joined string for
        # current_treatment, null for an empty list. Same information,
        # different shape — reshaped rather than rejected.
        data = json.loads(VALID_SUMMARY_JSON)
        data["current_treatment"] = "ACTRAPID HM 100 UI / ML, solution injectable, 3x/j"
        data["attention_flags"] = None

        result = parse_and_validate(json.dumps(data))

        assert result.current_treatment == ["ACTRAPID HM 100 UI / ML, solution injectable, 3x/j"]
        assert result.attention_flags == []


class TestValidateWithRetry:
    def test_succeeds_immediately_without_calling_the_provider_again(self) -> None:
        provider = MagicMock(spec=BaseLLMProvider)
        first_response = _llm_response(VALID_SUMMARY_JSON)

        result, used_response = validate_with_retry(provider, "system", "user", first_response)

        assert isinstance(result, MedicalSummarySchema)
        assert used_response is first_response
        provider.generate.assert_not_called()

    def test_retries_exactly_once_and_succeeds_on_the_second_attempt(self) -> None:
        provider = MagicMock(spec=BaseLLMProvider)
        second_response = _llm_response(VALID_SUMMARY_JSON)
        provider.generate.return_value = second_response

        first_response = _llm_response("this is not json at all")

        result, used_response = validate_with_retry(provider, "system prompt", "user prompt", first_response)

        assert isinstance(result, MedicalSummarySchema)
        assert used_response is second_response
        provider.generate.assert_called_once()

    def test_the_retry_call_uses_the_original_system_prompt(self) -> None:
        provider = MagicMock(spec=BaseLLMProvider)
        provider.generate.return_value = _llm_response(VALID_SUMMARY_JSON)
        first_response = _llm_response("not json")

        validate_with_retry(provider, "ORIGINAL SYSTEM PROMPT", "user prompt", first_response)

        call_args = provider.generate.call_args
        assert call_args.args[0] == "ORIGINAL SYSTEM PROMPT"

    def test_the_corrective_prompt_references_the_previous_error_and_output(self) -> None:
        provider = MagicMock(spec=BaseLLMProvider)
        provider.generate.return_value = _llm_response(VALID_SUMMARY_JSON)
        first_response = _llm_response("this is definitely not json")

        validate_with_retry(provider, "system", "original user prompt with patient data", first_response)

        corrective_prompt = provider.generate.call_args.args[1]
        assert "not valid JSON" in corrective_prompt
        assert "this is definitely not json" in corrective_prompt
        assert "original user prompt with patient data" in corrective_prompt

    def test_raises_after_the_retry_also_fails(self) -> None:
        provider = MagicMock(spec=BaseLLMProvider)
        provider.generate.return_value = _llm_response("still not json")
        first_response = _llm_response("not json either")

        with pytest.raises(InvalidLLMOutputError, match="still invalid after 1 corrective retry"):
            validate_with_retry(provider, "system", "user", first_response)

        provider.generate.assert_called_once()

    def test_never_retries_more_than_once(self) -> None:
        provider = MagicMock(spec=BaseLLMProvider)
        provider.generate.return_value = _llm_response("still garbage")
        first_response = _llm_response("garbage")

        with pytest.raises(InvalidLLMOutputError):
            validate_with_retry(provider, "system", "user", first_response)

        assert provider.generate.call_count == 1
