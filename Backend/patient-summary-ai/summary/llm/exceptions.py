"""
Every provider in summary/llm/providers/ must raise exclusively these
exceptions — never a raw SDK/HTTP exception (requests.Timeout,
openai.APIError, etc.). This is what lets the rest of the pipeline
(SummaryPipeline, the DRF exception handler) treat every provider
identically regardless of which one is active (see
docs/patient-summary-ai-design.md §10, §12).
"""


class LLMProviderError(Exception):
    """Base class for all LLM provider errors."""


class ProviderTimeoutError(LLMProviderError):
    """The provider did not respond within LLM_TIMEOUT_SECONDS."""


class ProviderAPIError(LLMProviderError):
    """
    The provider was reached but returned an error, an unreachable
    host, or a response that doesn't match its documented shape
    (quota exceeded, 5xx, malformed body, connection refused, etc.).
    """


class ProviderAuthError(LLMProviderError):
    """The provider rejected our credentials (invalid/missing API key)."""
