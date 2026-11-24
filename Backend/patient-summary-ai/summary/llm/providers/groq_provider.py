"""
Production provider talking to the Groq Chat Completions API, which
is OpenAI-compatible (no `groq` SDK dependency — same minimal-surface
approach as the other providers). Unlike OpenAI, JSON is enforced via
the prompt itself rather than a native response-format flag (design
§10: "JSON mode via prompt strict") — PromptBuilder (étape 9) already
instructs every provider to emit JSON, so no special request
parameter is needed here.
"""

import time

import requests
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

from ..base import BaseLLMProvider, LLMResponse
from ..exceptions import ProviderAPIError, ProviderAuthError, ProviderTimeoutError

_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions"


class GroqProvider(BaseLLMProvider):
    def __init__(self):
        if not settings.GROQ_API_KEY:
            raise ImproperlyConfigured(
                "LLM_PROVIDER=groq requires GROQ_API_KEY to be set."
            )
        self._api_key = settings.GROQ_API_KEY
        self._model = settings.GROQ_MODEL
        self._timeout = settings.LLM_TIMEOUT_SECONDS

    def generate(self, system_prompt: str, user_prompt: str, *, response_format: str = "json") -> LLMResponse:
        payload = {
            "model": self._model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }

        started_at = time.monotonic()
        try:
            response = requests.post(
                _CHAT_COMPLETIONS_URL,
                json=payload,
                headers={"Authorization": f"Bearer {self._api_key}"},
                timeout=self._timeout,
            )
        except requests.exceptions.Timeout as exc:
            raise ProviderTimeoutError(
                f"Groq did not respond within {self._timeout}s (model={self._model})"
            ) from exc
        except requests.exceptions.RequestException as exc:
            raise ProviderAPIError(f"Could not reach Groq: {exc}") from exc

        latency_ms = round((time.monotonic() - started_at) * 1000)

        if response.status_code == 401:
            raise ProviderAuthError("Groq rejected the configured GROQ_API_KEY.")
        if response.status_code != 200:
            raise ProviderAPIError(f"Groq returned HTTP {response.status_code}: {response.text[:200]}")

        try:
            data = response.json()
            content = data["choices"][0]["message"]["content"]
            usage = data.get("usage", {})
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise ProviderAPIError(f"Unexpected Groq response shape: {exc}") from exc

        return LLMResponse(
            content=content,
            raw_json=None,
            tokens_prompt=usage.get("prompt_tokens", 0),
            tokens_completion=usage.get("completion_tokens", 0),
            latency_ms=latency_ms,
            model=self._model,
        )
