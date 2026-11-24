"""
Shape the LLM's raw text output must match exactly (see
docs/patient-summary-ai-design.md §8 — this is the "summary" object
inside the final API response, not the whole envelope: request_id,
status, meta and disclaimer are added by the pipeline/view, never by
the LLM itself).

`extra="forbid"` on every model here matches the system prompt
instruction to respond with an object "corresponding exactly" to the
schema — an LLM that adds an unexpected top-level key is treated the
same as one that omits a required one: invalid, and subject to the
single corrective retry in response_validator.py.
"""

from pydantic import BaseModel, ConfigDict, Field


class TimelineHighlight(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: str
    event: str


class MedicalSummarySchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Concise clinical synthesis, written like an internal-medicine
    # specialist. Everything below it is a structured, sectioned view of
    # the same information for at-a-glance clinical decision support.
    overview: str = Field(min_length=1)

    # Currently active clinical problems (vs. past_history).
    active_problems: list[str] = Field(default_factory=list)
    # Known chronic pathologies (HTA, diabetes, ...). Always filled when
    # present in the data.
    chronic_conditions: list[str] = Field(default_factory=list)
    # Allergies. Always filled when present in the data — clinically
    # critical, must never be dropped.
    allergies: list[str] = Field(default_factory=list)
    # Cardiovascular / metabolic risk factors (smoking, obesity, HTA,
    # diabetes, dyslipidemia, ...).
    risk_factors: list[str] = Field(default_factory=list)
    # Current treatment — main drugs with posology, one entry per drug.
    current_treatment: list[str] = Field(default_factory=list)
    # Significant biology/imaging results and important vitals. Normal
    # results included only when clinically meaningful (e.g. normal ECG
    # after chest pain).
    key_findings: list[str] = Field(default_factory=list)
    # Important trends over time (BP 165/100 -> 128/80, HbA1c 8.6% ->
    # 6.8%, weight loss, clinical improvement/worsening).
    notable_evolutions: list[str] = Field(default_factory=list)
    # Past history and resolved events (vs. active_problems).
    past_history: list[str] = Field(default_factory=list)
    # Elements needing particular attention (allergy, high CV risk,
    # missing follow-up, ...).
    attention_flags: list[str] = Field(default_factory=list)
    recommended_followup: str | None = None
    # Only genuinely important medical events, no repetition.
    timeline_highlights: list[TimelineHighlight] = Field(default_factory=list)
