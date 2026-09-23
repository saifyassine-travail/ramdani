"""
The single point of instantiation for LLM providers (see
docs/patient-summary-ai-design.md §10). Nothing else in this codebase
may import a concrete provider class directly or accept a provider
name from a caller — the active provider is exclusively controlled by
the LLM_PROVIDER environment variable.
"""

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

from .base import BaseLLMProvider
from .providers.gemini_provider import GeminiProvider
from .providers.groq_provider import GroqProvider
from .providers.ollama_provider import OllamaProvider
from .providers.openai_provider import OpenAIProvider

_PROVIDERS: dict[str, type[BaseLLMProvider]] = {
    "ollama": OllamaProvider,
    "openai": OpenAIProvider,
    "gemini": GeminiProvider,
    "groq": GroqProvider,
}


class LLMProviderFactory:
    @staticmethod
    def create() -> BaseLLMProvider:
        provider_name = settings.LLM_PROVIDER
        provider_class = _PROVIDERS.get(provider_name)

        if provider_class is None:
            available = ", ".join(sorted(_PROVIDERS))
            raise ImproperlyConfigured(
                f"Unknown LLM_PROVIDER '{provider_name}'. Available providers: {available}."
            )

        return provider_class()
