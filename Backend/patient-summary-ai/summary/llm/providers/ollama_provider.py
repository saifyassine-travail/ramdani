"""
Local, free provider used as the default for development (see
LLM_PROVIDER=ollama in .env.example) — talks to a locally running
`ollama serve` instance, no API key required.
"""

import time

import requests
from django.conf import settings

from ..base import BaseLLMProvider, LLMResponse
from ..exceptions import ProviderAPIError, ProviderTimeoutError


class OllamaProvider(BaseLLMProvider):
    def __init__(self):
        self._base_url = settings.OLLAMA_BASE_URL.rstrip("/")
        self._model = settings.OLLAMA_MODEL
        self._timeout = settings.LLM_TIMEOUT_SECONDS

    def generate(self, system_prompt: str, user_prompt: str, *, response_format: str = "json") -> LLMResponse:
        payload = {
            "model": self._model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "stream": False,
        }
        if response_format == "json":
            # Ollama's own JSON-formatting mode: constrains generation
            # to syntactically valid JSON text. This is not the same
            # as a native "already parsed" response — `content` is
            # still a string the caller must parse (see LLMResponse
            # .raw_json docstring in base.py).
            payload["format"] = "json"

        started_at = time.monotonic()
        try:
            response = requests.post(
                f"{self._base_url}/api/chat",
                json=payload,
                timeout=self._timeout,
            )
        except requests.exceptions.Timeout as exc:
            raise ProviderTimeoutError(
                f"Ollama did not respond within {self._timeout}s (model={self._model})"
            ) from exc
        except requests.exceptions.RequestException as exc:
            raise ProviderAPIError(f"Could not reach Ollama at {self._base_url}: {exc}") from exc

        latency_ms = round((time.monotonic() - started_at) * 1000)

        if response.status_code != 200:
            raise ProviderAPIError(
                f"Ollama returned HTTP {response.status_code}: {response.text[:200]}"
            )

        try:
            data = response.json()
            content = data["message"]["content"]
        except (ValueError, KeyError, TypeError) as exc:
            raise ProviderAPIError(f"Unexpected Ollama response shape: {exc}") from exc

        return LLMResponse(
            content=content,
            raw_json=None,
            tokens_prompt=data.get("prompt_eval_count", 0),
            tokens_completion=data.get("eval_count", 0),
            latency_ms=latency_ms,
            model=self._model,
        )
