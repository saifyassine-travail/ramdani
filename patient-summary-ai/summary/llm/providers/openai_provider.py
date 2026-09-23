"""
Production provider talking to the OpenAI Chat Completions API
directly over HTTP (no `openai` SDK dependency — same minimal-surface
approach as OllamaProvider) using OpenAI's native JSON mode (design
§10: "JSON mode natif").
"""

import time

import requests
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

from ..base import BaseLLMProvider, LLMResponse
from ..exceptions import ProviderAPIError, ProviderAuthError, ProviderTimeoutError

_CHAT_COMPLETIONS_URL = "https://api.openai.com/v1/chat/completions"


class OpenAIProvider(BaseLLMProvider):
    def __init__(self):
        if not settings.OPENAI_API_KEY:
            raise ImproperlyConfigured(
                "LLM_PROVIDER=openai requires OPENAI_API_KEY to be set."
            )
        self._api_key = settings.OPENAI_API_KEY
        self._model = settings.OPENAI_MODEL
        self._timeout = settings.LLM_TIMEOUT_SECONDS

    def generate(self, system_prompt: str, user_prompt: str, *, response_format: str = "json") -> LLMResponse:
        payload = {
            "model": self._model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        if response_format == "json":
            payload["response_format"] = {"type": "json_object"}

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
                f"OpenAI did not respond within {self._timeout}s (model={self._model})"
            ) from exc
        except requests.exceptions.RequestException as exc:
            raise ProviderAPIError(f"Could not reach OpenAI: {exc}") from exc

        latency_ms = round((time.monotonic() - started_at) * 1000)

        if response.status_code == 401:
            raise ProviderAuthError("OpenAI rejected the configured OPENAI_API_KEY.")
        if response.status_code != 200:
            raise ProviderAPIError(f"OpenAI returned HTTP {response.status_code}: {response.text[:200]}")

        try:
            data = response.json()
            content = data["choices"][0]["message"]["content"]
            usage = data.get("usage", {})
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise ProviderAPIError(f"Unexpected OpenAI response shape: {exc}") from exc

        return LLMResponse(
            content=content,
            raw_json=None,
            tokens_prompt=usage.get("prompt_tokens", 0),
            tokens_completion=usage.get("completion_tokens", 0),
            latency_ms=latency_ms,
            model=self._model,
        )
