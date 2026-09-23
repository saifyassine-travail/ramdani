"""
Production provider talking to the Google Gemini `generateContent`
REST API directly over HTTP (no `google-generativeai` SDK dependency
— same minimal-surface approach as OllamaProvider) using Gemini's
native JSON mode (design §10: "JSON mode natif"). Unlike OpenAI/Groq,
Gemini accepts its API key either as a URL query parameter or as the
`x-goog-api-key` header — the header form is used here to keep the key
out of URLs, which tend to end up in access/proxy logs (OWASP A09,
design §13).
"""

import time

import requests
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

from ..base import BaseLLMProvider, LLMResponse
from ..exceptions import ProviderAPIError, ProviderAuthError, ProviderTimeoutError

_GENERATE_CONTENT_URL_TEMPLATE = (
    "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
)


class GeminiProvider(BaseLLMProvider):
    def __init__(self):
        if not settings.GEMINI_API_KEY:
            raise ImproperlyConfigured(
                "LLM_PROVIDER=gemini requires GEMINI_API_KEY to be set."
            )
        self._api_key = settings.GEMINI_API_KEY
        self._model = settings.GEMINI_MODEL
        self._timeout = settings.LLM_TIMEOUT_SECONDS

    def generate(self, system_prompt: str, user_prompt: str, *, response_format: str = "json") -> LLMResponse:
        payload = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        }
        if response_format == "json":
            payload["generationConfig"] = {"responseMimeType": "application/json"}

        url = _GENERATE_CONTENT_URL_TEMPLATE.format(model=self._model)

        started_at = time.monotonic()
        try:
            response = requests.post(
                url,
                json=payload,
                headers={"x-goog-api-key": self._api_key},
                timeout=self._timeout,
            )
        except requests.exceptions.Timeout as exc:
            raise ProviderTimeoutError(
                f"Gemini did not respond within {self._timeout}s (model={self._model})"
            ) from exc
        except requests.exceptions.RequestException as exc:
            raise ProviderAPIError(f"Could not reach Gemini: {exc}") from exc

        latency_ms = round((time.monotonic() - started_at) * 1000)

        if response.status_code in (401, 403):
            raise ProviderAuthError("Gemini rejected the configured GEMINI_API_KEY.")
        if response.status_code != 200:
            raise ProviderAPIError(f"Gemini returned HTTP {response.status_code}: {response.text[:200]}")

        try:
            data = response.json()
            content = data["candidates"][0]["content"]["parts"][0]["text"]
            usage = data.get("usageMetadata", {})
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise ProviderAPIError(f"Unexpected Gemini response shape: {exc}") from exc

        return LLMResponse(
            content=content,
            raw_json=None,
            tokens_prompt=usage.get("promptTokenCount", 0),
            tokens_completion=usage.get("candidatesTokenCount", 0),
            latency_ms=latency_ms,
            model=self._model,
        )
