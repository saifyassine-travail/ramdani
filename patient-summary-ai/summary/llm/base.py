"""
Provider-agnostic contract every LLM backend must implement (see
docs/patient-summary-ai-design.md §10). SummaryPipeline (a later step)
only ever talks to this interface via LLMProviderFactory — it never
imports a concrete provider directly.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Literal


@dataclass(frozen=True)
class LLMResponse:
    """Normalized result of a generate() call, identical in shape across every provider."""

    content: str
    # Populated only when the provider's API hands back an
    # already-parsed structured object (e.g. native function-calling/
    # JSON-mode SDK objects). None when `content` merely contains
    # JSON-formatted text the caller must parse itself —
    # response_validator.py (a later step) always falls back to
    # parsing `content` when this is None, so providers are free to
    # leave it unset rather than reimplement parsing themselves.
    raw_json: dict | None
    tokens_prompt: int
    tokens_completion: int
    latency_ms: int
    model: str


class BaseLLMProvider(ABC):
    """
    Implementations must raise only exceptions from
    summary.llm.exceptions — never a raw SDK/HTTP exception — and must
    always pass a timeout to any outbound network call (see design
    §13: "timeout obligatoire sur l'appel HTTP au LLM").
    """

    @abstractmethod
    def generate(
        self,
        system_prompt: str,
        user_prompt: str,
        *,
        response_format: Literal["json"] = "json",
    ) -> LLMResponse:
        raise NotImplementedError
