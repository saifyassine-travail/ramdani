import pytest
from django.core.exceptions import ImproperlyConfigured

from summary.llm.factory import LLMProviderFactory
from summary.llm.providers.gemini_provider import GeminiProvider
from summary.llm.providers.groq_provider import GroqProvider
from summary.llm.providers.ollama_provider import OllamaProvider
from summary.llm.providers.openai_provider import OpenAIProvider


class TestLLMProviderFactory:
    def test_returns_an_ollama_provider_when_configured(self, settings) -> None:
        settings.LLM_PROVIDER = "ollama"

        provider = LLMProviderFactory.create()

        assert isinstance(provider, OllamaProvider)

    def test_raises_improperly_configured_for_an_unknown_provider(self, settings) -> None:
        settings.LLM_PROVIDER = "not-a-real-provider"

        with pytest.raises(ImproperlyConfigured, match="not-a-real-provider"):
            LLMProviderFactory.create()

    def test_error_message_lists_the_available_providers(self, settings) -> None:
        settings.LLM_PROVIDER = "not-a-real-provider"

        with pytest.raises(ImproperlyConfigured, match="ollama"):
            LLMProviderFactory.create()

    def test_each_call_returns_a_fresh_instance(self, settings) -> None:
        settings.LLM_PROVIDER = "ollama"

        first = LLMProviderFactory.create()
        second = LLMProviderFactory.create()

        assert first is not second

    def test_returns_an_openai_provider_when_configured(self, settings) -> None:
        settings.LLM_PROVIDER = "openai"
        settings.OPENAI_API_KEY = "sk-test-key"

        provider = LLMProviderFactory.create()

        assert isinstance(provider, OpenAIProvider)

    def test_returns_a_gemini_provider_when_configured(self, settings) -> None:
        settings.LLM_PROVIDER = "gemini"
        settings.GEMINI_API_KEY = "test-key"

        provider = LLMProviderFactory.create()

        assert isinstance(provider, GeminiProvider)

    def test_returns_a_groq_provider_when_configured(self, settings) -> None:
        settings.LLM_PROVIDER = "groq"
        settings.GROQ_API_KEY = "gsk-test-key"

        provider = LLMProviderFactory.create()

        assert isinstance(provider, GroqProvider)

    def test_selecting_a_provider_without_its_api_key_raises_improperly_configured(self, settings) -> None:
        settings.LLM_PROVIDER = "openai"
        settings.OPENAI_API_KEY = None

        with pytest.raises(ImproperlyConfigured):
            LLMProviderFactory.create()
