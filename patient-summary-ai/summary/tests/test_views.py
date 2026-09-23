import json
import uuid
from unittest.mock import MagicMock, patch

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from summary.llm.base import BaseLLMProvider, LLMResponse
from summary.llm.exceptions import ProviderAPIError, ProviderTimeoutError
from summary.llm.factory import LLMProviderFactory
from summary.throttling import SummarizeThrottle

API_KEY = "test-service-api-key-not-for-production-use"  # matches .env.test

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
        "attention_flags": [],
        "recommended_followup": "Contrôle glycémique à programmer",
        "timeline_highlights": [{"date": "2026-05-10", "event": "Angine bactérienne traitée"}],
    }
)


def _valid_payload(**overrides) -> dict:
    payload = {
        "request_id": str(uuid.uuid4()),
        "options": {"language": "fr", "detail_level": "medium"},
        "patient": {
            "patient_ref": "a1b2c3d4e5f60718",
            "age": 34,
            "gender": "Female",
            "allergies": ["Pénicilline"],
            "chronic_conditions": ["Diabète type 2", "HTA"],
        },
        "consultations": [
            {
                "date": "2026-05-10",
                "type": "Consultation",
                "diagnostic": "Angine bactérienne",
                "prescriptions": [{"name": "Amoxicilline", "dosage": "500mg"}],
            }
        ],
    }
    payload.update(overrides)
    return payload


def _mock_provider(content: str | list[str]) -> MagicMock:
    """
    A fake BaseLLMProvider. A single string is returned forever
    (return_value) — safe to call any number of times, needed for
    tests that hit the endpoint repeatedly (e.g. throttling). A list
    is consumed one entry per call (side_effect) — used to simulate a
    first bad attempt followed by a good retry, where the exact call
    count matters and must not exceed len(content).
    """
    provider = MagicMock(spec=BaseLLMProvider)

    def _response(c: str) -> LLMResponse:
        return LLMResponse(
            content=c, raw_json=None, tokens_prompt=100, tokens_completion=50, latency_ms=10, model="test-model"
        )

    if isinstance(content, str):
        provider.generate.return_value = _response(content)
    else:
        provider.generate.side_effect = [_response(c) for c in content]
    return provider


@pytest.fixture
def client() -> APIClient:
    return APIClient()


@pytest.fixture(autouse=True)
def clear_throttle_cache():
    cache.clear()
    yield
    cache.clear()


class TestHealthView:
    def test_health_returns_200_without_any_authentication(self, client: APIClient) -> None:
        response = client.get("/api/v1/health/")

        assert response.status_code == 200
        assert response.data == {"status": "ok", "service": "patient-summary-ai"}

    def test_health_ignores_an_invalid_api_key(self, client: APIClient) -> None:
        response = client.get("/api/v1/health/", HTTP_X_API_KEY="whatever-garbage")

        assert response.status_code == 200

    def test_health_response_is_valid_json(self, client: APIClient) -> None:
        response = client.get("/api/v1/health/")

        assert response["Content-Type"].startswith("application/json")


class TestSummarizeViewAuth:
    def test_rejects_a_request_with_no_api_key(self, client: APIClient) -> None:
        response = client.post("/api/v1/summarize/", _valid_payload(), format="json")

        assert response.status_code == 401
        assert response.data["error"]["code"] == "UNAUTHORIZED"

    def test_rejects_a_request_with_the_wrong_api_key(self, client: APIClient) -> None:
        response = client.post(
            "/api/v1/summarize/", _valid_payload(), format="json", HTTP_X_API_KEY="wrong-key"
        )

        assert response.status_code == 401
        assert response.data["error"]["code"] == "UNAUTHORIZED"

    @patch.object(LLMProviderFactory, "create")
    def test_llm_is_never_called_when_the_api_key_is_missing(self, mock_create, client: APIClient) -> None:
        client.post("/api/v1/summarize/", _valid_payload(), format="json")

        mock_create.assert_not_called()


class TestSummarizeViewSuccess:
    @patch.object(LLMProviderFactory, "create")
    def test_full_pipeline_returns_a_response_matching_the_locked_schema(self, mock_create, client: APIClient) -> None:
        mock_create.return_value = _mock_provider(VALID_SUMMARY_JSON)
        payload = _valid_payload()

        response = client.post("/api/v1/summarize/", payload, format="json", HTTP_X_API_KEY=API_KEY)

        assert response.status_code == 200
        body = response.data
        assert body["request_id"] == payload["request_id"]
        assert body["status"] == "success"
        assert body["summary"]["overview"].startswith("Patiente de 34 ans")
        assert body["summary"]["chronic_conditions"] == ["Diabète type 2", "HTA"]
        assert body["summary"]["allergies"] == ["Pénicilline"]
        assert body["summary"]["current_treatment"] == ["Metformine 1000 mg x2/j"]
        assert body["meta"]["provider"] == "ollama"
        assert body["meta"]["model"] == "test-model"
        assert body["meta"]["tokens_prompt"] == 100
        assert body["meta"]["tokens_completion"] == 50
        assert isinstance(body["meta"]["latency_ms"], int)
        assert "generated_at" in body["meta"]
        assert "professionnel de santé" in body["disclaimer"]

    @patch.object(LLMProviderFactory, "create")
    def test_retries_once_and_succeeds_when_the_first_llm_response_is_invalid(self, mock_create, client: APIClient) -> None:
        provider = _mock_provider(["this is not json at all", VALID_SUMMARY_JSON])
        mock_create.return_value = provider

        response = client.post("/api/v1/summarize/", _valid_payload(), format="json", HTTP_X_API_KEY=API_KEY)

        assert response.status_code == 200
        assert response.data["status"] == "success"
        assert provider.generate.call_count == 2

    @patch.object(LLMProviderFactory, "create")
    def test_a_successful_request_logs_the_same_request_id_returned_in_the_response(
        self, mock_create, client: APIClient, caplog
    ) -> None:
        # design §16 étape 15 validation criterion: "X-Request-Id
        # retrouvé dans les logs des deux services pour une même
        # requête" — the Django-side half of that guarantee.
        mock_create.return_value = _mock_provider(VALID_SUMMARY_JSON)
        payload = _valid_payload()

        with caplog.at_level("INFO", logger="summary"):
            response = client.post("/api/v1/summarize/", payload, format="json", HTTP_X_API_KEY=API_KEY)

        assert payload["request_id"] in caplog.text
        assert response.data["request_id"] == payload["request_id"]
        # Never the summary content in the log line.
        assert response.data["summary"]["overview"] not in caplog.text


class TestSummarizeViewInputValidation:
    @patch.object(LLMProviderFactory, "create")
    def test_rejects_pii_in_the_payload_and_never_calls_the_llm(self, mock_create, client: APIClient) -> None:
        payload = _valid_payload()
        payload["patient"]["first_name"] = "Fatima"

        response = client.post("/api/v1/summarize/", payload, format="json", HTTP_X_API_KEY=API_KEY)

        assert response.status_code == 400
        assert response.data["error"]["code"] == "PII_DETECTED"
        mock_create.assert_not_called()

    @patch.object(LLMProviderFactory, "create")
    def test_a_rejected_request_still_logs_the_same_request_id_returned_in_the_error_envelope(
        self, mock_create, client: APIClient, caplog
    ) -> None:
        payload = _valid_payload()
        payload["patient"]["first_name"] = "Fatima"

        with caplog.at_level("WARNING", logger="summary"):
            response = client.post("/api/v1/summarize/", payload, format="json", HTTP_X_API_KEY=API_KEY)

        assert response.data["request_id"] == payload["request_id"]
        assert payload["request_id"] in caplog.text

    @patch.object(LLMProviderFactory, "create")
    def test_rejects_a_payload_missing_patient_ref_and_never_calls_the_llm(self, mock_create, client: APIClient) -> None:
        payload = _valid_payload()
        del payload["patient"]["patient_ref"]

        response = client.post("/api/v1/summarize/", payload, format="json", HTTP_X_API_KEY=API_KEY)

        assert response.status_code == 400
        assert response.data["error"]["code"] == "INVALID_PAYLOAD"
        mock_create.assert_not_called()

    def test_rejects_a_malformed_json_body(self, client: APIClient) -> None:
        response = client.post(
            "/api/v1/summarize/",
            data="{not valid json",
            content_type="application/json",
            HTTP_X_API_KEY=API_KEY,
        )

        assert response.status_code == 400
        assert response.data["error"]["code"] == "INVALID_PAYLOAD"

    def test_error_envelope_always_carries_a_request_id_even_when_missing_from_the_payload(
        self, client: APIClient
    ) -> None:
        payload = _valid_payload()
        del payload["request_id"]
        del payload["patient"]["patient_ref"]  # also force validation to fail

        response = client.post("/api/v1/summarize/", payload, format="json", HTTP_X_API_KEY=API_KEY)

        assert response.status_code == 400
        assert response.data["request_id"] is not None
        uuid.UUID(response.data["request_id"])  # does not raise


class TestSummarizeViewProviderErrors:
    @patch.object(LLMProviderFactory, "create")
    def test_provider_timeout_returns_504(self, mock_create, client: APIClient) -> None:
        provider = MagicMock(spec=BaseLLMProvider)
        provider.generate.side_effect = ProviderTimeoutError("timed out")
        mock_create.return_value = provider

        response = client.post("/api/v1/summarize/", _valid_payload(), format="json", HTTP_X_API_KEY=API_KEY)

        assert response.status_code == 504
        assert response.data["error"]["code"] == "PROVIDER_TIMEOUT"

    @patch.object(LLMProviderFactory, "create")
    def test_provider_error_returns_502(self, mock_create, client: APIClient) -> None:
        provider = MagicMock(spec=BaseLLMProvider)
        provider.generate.side_effect = ProviderAPIError("boom")
        mock_create.return_value = provider

        response = client.post("/api/v1/summarize/", _valid_payload(), format="json", HTTP_X_API_KEY=API_KEY)

        assert response.status_code == 502
        assert response.data["error"]["code"] == "PROVIDER_ERROR"

    @patch.object(LLMProviderFactory, "create")
    def test_invalid_llm_output_after_failed_retry_returns_502(self, mock_create, client: APIClient) -> None:
        mock_create.return_value = _mock_provider(["garbage", "still garbage"])

        response = client.post("/api/v1/summarize/", _valid_payload(), format="json", HTTP_X_API_KEY=API_KEY)

        assert response.status_code == 502
        assert response.data["error"]["code"] == "INVALID_LLM_OUTPUT"

    @patch.object(LLMProviderFactory, "create")
    def test_an_unexpected_exception_returns_a_generic_500_with_no_traceback(self, mock_create, client: APIClient) -> None:
        provider = MagicMock(spec=BaseLLMProvider)
        provider.generate.side_effect = RuntimeError("something no one anticipated")
        mock_create.return_value = provider

        response = client.post("/api/v1/summarize/", _valid_payload(), format="json", HTTP_X_API_KEY=API_KEY)

        assert response.status_code == 500
        assert response.data["error"]["code"] == "INTERNAL_ERROR"
        body_text = json.dumps(response.data)
        assert "RuntimeError" not in body_text
        assert "Traceback" not in body_text
        assert "something no one anticipated" not in body_text


class TestSummarizeViewThrottling:
    """
    ScopedRateThrottle.THROTTLE_RATES is bound from api_settings once,
    at class-definition time (module import) — it is a plain class
    attribute, not something re-read from settings.REST_FRAMEWORK on
    every request. Mutating settings.REST_FRAMEWORK via the pytest
    `settings` fixture therefore has NO effect on an already-imported
    throttle class (confirmed the hard way: an earlier version of
    these tests did exactly that and silently never throttled at all).
    monkeypatch.setattr on the class attribute itself is the correct,
    standard DRF testing workaround for this.
    """

    @patch.object(LLMProviderFactory, "create")
    def test_returns_429_after_exceeding_the_configured_rate(
        self, mock_create, client: APIClient, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(SummarizeThrottle, "THROTTLE_RATES", {"summarize": "2/min"})
        mock_create.return_value = _mock_provider(VALID_SUMMARY_JSON)

        for _ in range(2):
            response = client.post("/api/v1/summarize/", _valid_payload(), format="json", HTTP_X_API_KEY=API_KEY)
            assert response.status_code == 200

        response = client.post("/api/v1/summarize/", _valid_payload(), format="json", HTTP_X_API_KEY=API_KEY)

        assert response.status_code == 429
        assert response.data["error"]["code"] == "RATE_LIMITED"

    # Whether a different X-API-Key gets its own throttle bucket is
    # covered at the unit level in test_throttling.py, not here:
    # HasValidServiceApiKey (permission) runs before throttling in
    # DRF's request lifecycle (initial(): perform_authentication() →
    # check_permissions() → check_throttles()), so a second, genuinely
    # different key would first need to be a *valid* one to ever reach
    # the throttle counter — this view only has one valid key
    # configured (SERVICE_API_KEY), making that comparison impossible
    # to exercise honestly through the full HTTP stack.
