from unittest.mock import MagicMock, patch

import pytest
import requests

from summary.llm.base import LLMResponse
from summary.llm.exceptions import ProviderAPIError, ProviderAuthError, ProviderTimeoutError
from summary.llm.providers.gemini_provider import GeminiProvider
from summary.llm.providers.groq_provider import GroqProvider
from summary.llm.providers.ollama_provider import OllamaProvider
from summary.llm.providers.openai_provider import OpenAIProvider


def _mock_response(status_code=200, json_data=None, text=""):
    response = MagicMock()
    response.status_code = status_code
    response.text = text
    if json_data is not None:
        response.json.return_value = json_data
    else:
        response.json.side_effect = ValueError("no JSON")
    return response


@pytest.fixture
def provider(settings) -> OllamaProvider:
    settings.OLLAMA_BASE_URL = "http://ollama.test:11434"
    settings.OLLAMA_MODEL = "llama3"
    settings.LLM_TIMEOUT_SECONDS = 5
    return OllamaProvider()


class TestOllamaProviderSuccess:
    @patch("summary.llm.providers.ollama_provider.requests.post")
    def test_returns_a_normalized_llm_response(self, mock_post, provider: OllamaProvider) -> None:
        mock_post.return_value = _mock_response(
            200,
            {
                "message": {"role": "assistant", "content": '{"summary": "ok"}'},
                "prompt_eval_count": 812,
                "eval_count": 240,
            },
        )

        result = provider.generate("system prompt", "user prompt")

        assert isinstance(result, LLMResponse)
        assert result.content == '{"summary": "ok"}'
        assert result.raw_json is None
        assert result.tokens_prompt == 812
        assert result.tokens_completion == 240
        assert result.model == "llama3"
        assert result.latency_ms >= 0

    @patch("summary.llm.providers.ollama_provider.requests.post")
    def test_calls_the_configured_base_url_and_model(self, mock_post, provider: OllamaProvider) -> None:
        mock_post.return_value = _mock_response(200, {"message": {"content": "{}"}})

        provider.generate("system", "user")

        called_url = mock_post.call_args.args[0]
        called_payload = mock_post.call_args.kwargs["json"]
        assert called_url == "http://ollama.test:11434/api/chat"
        assert called_payload["model"] == "llama3"
        assert called_payload["messages"] == [
            {"role": "system", "content": "system"},
            {"role": "user", "content": "user"},
        ]

    @patch("summary.llm.providers.ollama_provider.requests.post")
    def test_always_passes_a_timeout(self, mock_post, provider: OllamaProvider) -> None:
        mock_post.return_value = _mock_response(200, {"message": {"content": "{}"}})

        provider.generate("system", "user")

        assert mock_post.call_args.kwargs["timeout"] == 5

    @patch("summary.llm.providers.ollama_provider.requests.post")
    def test_requests_json_format_when_response_format_is_json(self, mock_post, provider: OllamaProvider) -> None:
        mock_post.return_value = _mock_response(200, {"message": {"content": "{}"}})

        provider.generate("system", "user", response_format="json")

        assert mock_post.call_args.kwargs["json"]["format"] == "json"

    @patch("summary.llm.providers.ollama_provider.requests.post")
    def test_missing_token_counts_default_to_zero(self, mock_post, provider: OllamaProvider) -> None:
        mock_post.return_value = _mock_response(200, {"message": {"content": "{}"}})

        result = provider.generate("system", "user")

        assert result.tokens_prompt == 0
        assert result.tokens_completion == 0


class TestOllamaProviderErrors:
    @patch("summary.llm.providers.ollama_provider.requests.post")
    def test_timeout_raises_provider_timeout_error(self, mock_post, provider: OllamaProvider) -> None:
        mock_post.side_effect = requests.exceptions.Timeout("timed out")

        with pytest.raises(ProviderTimeoutError):
            provider.generate("system", "user")

    @patch("summary.llm.providers.ollama_provider.requests.post")
    def test_connection_error_raises_provider_api_error(self, mock_post, provider: OllamaProvider) -> None:
        mock_post.side_effect = requests.exceptions.ConnectionError("connection refused")

        with pytest.raises(ProviderAPIError):
            provider.generate("system", "user")

    @patch("summary.llm.providers.ollama_provider.requests.post")
    def test_non_200_status_raises_provider_api_error(self, mock_post, provider: OllamaProvider) -> None:
        mock_post.return_value = _mock_response(500, text="internal server error")

        with pytest.raises(ProviderAPIError, match="500"):
            provider.generate("system", "user")

    @patch("summary.llm.providers.ollama_provider.requests.post")
    def test_malformed_json_body_raises_provider_api_error(self, mock_post, provider: OllamaProvider) -> None:
        response = MagicMock()
        response.status_code = 200
        response.json.side_effect = ValueError("not JSON")
        mock_post.return_value = response

        with pytest.raises(ProviderAPIError):
            provider.generate("system", "user")

    @patch("summary.llm.providers.ollama_provider.requests.post")
    def test_response_missing_message_key_raises_provider_api_error(self, mock_post, provider: OllamaProvider) -> None:
        mock_post.return_value = _mock_response(200, {"unexpected": "shape"})

        with pytest.raises(ProviderAPIError):
            provider.generate("system", "user")

    @patch("summary.llm.providers.ollama_provider.requests.post")
    def test_no_raw_sdk_or_requests_exception_ever_escapes(self, mock_post, provider: OllamaProvider) -> None:
        """Every failure mode must surface as one of summary.llm.exceptions, never a raw requests exception."""
        for side_effect in [
            requests.exceptions.Timeout("x"),
            requests.exceptions.ConnectionError("x"),
            requests.exceptions.RequestException("x"),
        ]:
            mock_post.side_effect = side_effect
            with pytest.raises((ProviderTimeoutError, ProviderAPIError)):
                provider.generate("system", "user")


# --- OpenAIProvider ---------------------------------------------------


@pytest.fixture
def openai_provider(settings) -> OpenAIProvider:
    settings.OPENAI_API_KEY = "sk-test-key"
    settings.OPENAI_MODEL = "gpt-4o-mini"
    settings.LLM_TIMEOUT_SECONDS = 5
    return OpenAIProvider()


def _openai_success_response():
    return _mock_response(
        200,
        {
            "choices": [{"message": {"content": '{"summary": "ok"}'}}],
            "usage": {"prompt_tokens": 100, "completion_tokens": 50},
            "model": "gpt-4o-mini",
        },
    )


class TestOpenAIProviderSuccess:
    @patch("summary.llm.providers.openai_provider.requests.post")
    def test_returns_a_normalized_llm_response(self, mock_post, openai_provider: OpenAIProvider) -> None:
        mock_post.return_value = _openai_success_response()

        result = openai_provider.generate("system prompt", "user prompt")

        assert isinstance(result, LLMResponse)
        assert result.content == '{"summary": "ok"}'
        assert result.tokens_prompt == 100
        assert result.tokens_completion == 50
        assert result.model == "gpt-4o-mini"

    @patch("summary.llm.providers.openai_provider.requests.post")
    def test_sends_bearer_auth_and_native_json_mode(self, mock_post, openai_provider: OpenAIProvider) -> None:
        mock_post.return_value = _openai_success_response()

        openai_provider.generate("system", "user", response_format="json")

        assert mock_post.call_args.kwargs["headers"]["Authorization"] == "Bearer sk-test-key"
        assert mock_post.call_args.kwargs["json"]["response_format"] == {"type": "json_object"}
        assert mock_post.call_args.kwargs["timeout"] == 5

    def test_raises_when_api_key_is_not_configured(self, settings) -> None:
        settings.OPENAI_API_KEY = None
        from django.core.exceptions import ImproperlyConfigured

        with pytest.raises(ImproperlyConfigured):
            OpenAIProvider()


class TestOpenAIProviderErrors:
    @patch("summary.llm.providers.openai_provider.requests.post")
    def test_401_raises_provider_auth_error(self, mock_post, openai_provider: OpenAIProvider) -> None:
        mock_post.return_value = _mock_response(401, text="invalid api key")

        with pytest.raises(ProviderAuthError):
            openai_provider.generate("system", "user")

    @patch("summary.llm.providers.openai_provider.requests.post")
    def test_timeout_raises_provider_timeout_error(self, mock_post, openai_provider: OpenAIProvider) -> None:
        mock_post.side_effect = requests.exceptions.Timeout("timed out")

        with pytest.raises(ProviderTimeoutError):
            openai_provider.generate("system", "user")

    @patch("summary.llm.providers.openai_provider.requests.post")
    def test_malformed_response_raises_provider_api_error(self, mock_post, openai_provider: OpenAIProvider) -> None:
        mock_post.return_value = _mock_response(200, {"unexpected": "shape"})

        with pytest.raises(ProviderAPIError):
            openai_provider.generate("system", "user")


# --- GeminiProvider -----------------------------------------------------


@pytest.fixture
def gemini_provider(settings) -> GeminiProvider:
    settings.GEMINI_API_KEY = "test-key"
    settings.GEMINI_MODEL = "gemini-1.5-flash"
    settings.LLM_TIMEOUT_SECONDS = 5
    return GeminiProvider()


def _gemini_success_response():
    return _mock_response(
        200,
        {
            "candidates": [{"content": {"parts": [{"text": '{"summary": "ok"}'}]}}],
            "usageMetadata": {"promptTokenCount": 90, "candidatesTokenCount": 30},
        },
    )


class TestGeminiProviderSuccess:
    @patch("summary.llm.providers.gemini_provider.requests.post")
    def test_returns_a_normalized_llm_response(self, mock_post, gemini_provider: GeminiProvider) -> None:
        mock_post.return_value = _gemini_success_response()

        result = gemini_provider.generate("system prompt", "user prompt")

        assert isinstance(result, LLMResponse)
        assert result.content == '{"summary": "ok"}'
        assert result.tokens_prompt == 90
        assert result.tokens_completion == 30
        assert result.model == "gemini-1.5-flash"

    @patch("summary.llm.providers.gemini_provider.requests.post")
    def test_sends_the_api_key_as_a_header_never_in_the_url(self, mock_post, gemini_provider: GeminiProvider) -> None:
        mock_post.return_value = _gemini_success_response()

        gemini_provider.generate("system", "user")

        called_url = mock_post.call_args.args[0]
        assert "test-key" not in called_url
        assert mock_post.call_args.kwargs["headers"]["x-goog-api-key"] == "test-key"

    def test_raises_when_api_key_is_not_configured(self, settings) -> None:
        settings.GEMINI_API_KEY = None
        from django.core.exceptions import ImproperlyConfigured

        with pytest.raises(ImproperlyConfigured):
            GeminiProvider()


class TestGeminiProviderErrors:
    @patch("summary.llm.providers.gemini_provider.requests.post")
    def test_403_raises_provider_auth_error(self, mock_post, gemini_provider: GeminiProvider) -> None:
        mock_post.return_value = _mock_response(403, text="API_KEY_INVALID")

        with pytest.raises(ProviderAuthError):
            gemini_provider.generate("system", "user")

    @patch("summary.llm.providers.gemini_provider.requests.post")
    def test_connection_error_raises_provider_api_error(self, mock_post, gemini_provider: GeminiProvider) -> None:
        mock_post.side_effect = requests.exceptions.ConnectionError("refused")

        with pytest.raises(ProviderAPIError):
            gemini_provider.generate("system", "user")

    @patch("summary.llm.providers.gemini_provider.requests.post")
    def test_malformed_response_raises_provider_api_error(self, mock_post, gemini_provider: GeminiProvider) -> None:
        mock_post.return_value = _mock_response(200, {"unexpected": "shape"})

        with pytest.raises(ProviderAPIError):
            gemini_provider.generate("system", "user")


# --- GroqProvider ---------------------------------------------------


@pytest.fixture
def groq_provider(settings) -> GroqProvider:
    settings.GROQ_API_KEY = "gsk-test-key"
    settings.GROQ_MODEL = "llama-3.1-8b-instant"
    settings.LLM_TIMEOUT_SECONDS = 5
    return GroqProvider()


def _groq_success_response():
    return _mock_response(
        200,
        {
            "choices": [{"message": {"content": '{"summary": "ok"}'}}],
            "usage": {"prompt_tokens": 70, "completion_tokens": 20},
        },
    )


class TestGroqProviderSuccess:
    @patch("summary.llm.providers.groq_provider.requests.post")
    def test_returns_a_normalized_llm_response(self, mock_post, groq_provider: GroqProvider) -> None:
        mock_post.return_value = _groq_success_response()

        result = groq_provider.generate("system prompt", "user prompt")

        assert isinstance(result, LLMResponse)
        assert result.content == '{"summary": "ok"}'
        assert result.tokens_prompt == 70
        assert result.tokens_completion == 20
        assert result.model == "llama-3.1-8b-instant"

    @patch("summary.llm.providers.groq_provider.requests.post")
    def test_relies_on_the_prompt_for_json_rather_than_a_native_flag(self, mock_post, groq_provider: GroqProvider) -> None:
        mock_post.return_value = _groq_success_response()

        groq_provider.generate("system", "user", response_format="json")

        assert "response_format" not in mock_post.call_args.kwargs["json"]
        assert mock_post.call_args.kwargs["headers"]["Authorization"] == "Bearer gsk-test-key"

    def test_raises_when_api_key_is_not_configured(self, settings) -> None:
        settings.GROQ_API_KEY = None
        from django.core.exceptions import ImproperlyConfigured

        with pytest.raises(ImproperlyConfigured):
            GroqProvider()


class TestGroqProviderErrors:
    @patch("summary.llm.providers.groq_provider.requests.post")
    def test_401_raises_provider_auth_error(self, mock_post, groq_provider: GroqProvider) -> None:
        mock_post.return_value = _mock_response(401, text="invalid api key")

        with pytest.raises(ProviderAuthError):
            groq_provider.generate("system", "user")

    @patch("summary.llm.providers.groq_provider.requests.post")
    def test_timeout_raises_provider_timeout_error(self, mock_post, groq_provider: GroqProvider) -> None:
        mock_post.side_effect = requests.exceptions.Timeout("timed out")

        with pytest.raises(ProviderTimeoutError):
            groq_provider.generate("system", "user")


# --- Cross-provider contract (design §16 étape 14: "un test paramétré
# commun aux 4 providers") --------------------------------------------
#
# Every provider must honor the same BaseLLMProvider contract
# regardless of which vendor API it wraps: return a normalized
# LLMResponse on success, and never let a raw requests exception
# escape — always translate to ProviderTimeoutError/ProviderAPIError.

_CONTRACT_CASES = [
    pytest.param(
        "summary.llm.providers.ollama_provider.requests.post",
        lambda settings: (
            setattr(settings, "OLLAMA_BASE_URL", "http://ollama.test:11434"),
            setattr(settings, "OLLAMA_MODEL", "llama3"),
            setattr(settings, "LLM_TIMEOUT_SECONDS", 5),
            OllamaProvider(),
        )[-1],
        lambda: _mock_response(200, {"message": {"content": "{}"}}),
        id="ollama",
    ),
    pytest.param(
        "summary.llm.providers.openai_provider.requests.post",
        lambda settings: (
            setattr(settings, "OPENAI_API_KEY", "sk-test-key"),
            setattr(settings, "OPENAI_MODEL", "gpt-4o-mini"),
            setattr(settings, "LLM_TIMEOUT_SECONDS", 5),
            OpenAIProvider(),
        )[-1],
        _openai_success_response,
        id="openai",
    ),
    pytest.param(
        "summary.llm.providers.gemini_provider.requests.post",
        lambda settings: (
            setattr(settings, "GEMINI_API_KEY", "test-key"),
            setattr(settings, "GEMINI_MODEL", "gemini-1.5-flash"),
            setattr(settings, "LLM_TIMEOUT_SECONDS", 5),
            GeminiProvider(),
        )[-1],
        _gemini_success_response,
        id="gemini",
    ),
    pytest.param(
        "summary.llm.providers.groq_provider.requests.post",
        lambda settings: (
            setattr(settings, "GROQ_API_KEY", "gsk-test-key"),
            setattr(settings, "GROQ_MODEL", "llama-3.1-8b-instant"),
            setattr(settings, "LLM_TIMEOUT_SECONDS", 5),
            GroqProvider(),
        )[-1],
        _groq_success_response,
        id="groq",
    ),
]


class TestAllProvidersShareTheSameContract:
    @pytest.mark.parametrize("patch_target, build_provider, build_success_response", _CONTRACT_CASES)
    def test_success_returns_a_normalized_llm_response(
        self, settings, patch_target, build_provider, build_success_response
    ) -> None:
        provider = build_provider(settings)
        with patch(patch_target) as mock_post:
            mock_post.return_value = build_success_response()
            result = provider.generate("system", "user")

        assert isinstance(result, LLMResponse)
        assert isinstance(result.content, str)
        assert isinstance(result.tokens_prompt, int)
        assert isinstance(result.tokens_completion, int)
        assert isinstance(result.latency_ms, int)
        assert result.latency_ms >= 0

    @pytest.mark.parametrize("patch_target, build_provider, build_success_response", _CONTRACT_CASES)
    def test_timeout_raises_provider_timeout_error(
        self, settings, patch_target, build_provider, build_success_response
    ) -> None:
        provider = build_provider(settings)
        with patch(patch_target) as mock_post:
            mock_post.side_effect = requests.exceptions.Timeout("timed out")
            with pytest.raises(ProviderTimeoutError):
                provider.generate("system", "user")

    @pytest.mark.parametrize("patch_target, build_provider, build_success_response", _CONTRACT_CASES)
    def test_connection_error_never_escapes_as_a_raw_requests_exception(
        self, settings, patch_target, build_provider, build_success_response
    ) -> None:
        provider = build_provider(settings)
        with patch(patch_target) as mock_post:
            mock_post.side_effect = requests.exceptions.ConnectionError("refused")
            with pytest.raises((ProviderTimeoutError, ProviderAPIError)):
                provider.generate("system", "user")
