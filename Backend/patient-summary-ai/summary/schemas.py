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

import re
from typing import Annotated, Any

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field

# A joined string standing in for a list is split on line breaks and
# semicolons only, never on commas: "ACTRAPID HM 100 UI / ML, solution
# injectable, 3x/j" is one drug, and splitting on commas would shred it
# into three meaningless entries.
_SPLIT_LINES = re.compile(r"[\n;]+")


def _as_str_list(value: Any) -> Any:
    """Coerce the shapes a small local model returns into list[str].

    A 3B model asked for a JSON list routinely answers with a single
    joined string ("ACTRAPID ..., 3x/j"), with null for an empty list, or
    with a list of {name, dosage} objects. All three are the same
    information in a different shape, so they are reshaped here instead
    of burning a corrective retry (~40s of CPU inference) and then
    failing the whole request, which is what used to happen.
    Genuinely unexpected types are passed through untouched so pydantic
    still reports them.
    """
    if value is None:
        return []
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return []
        parts = [part.strip() for part in _SPLIT_LINES.split(text) if part.strip()]
        return parts or [text]
    if isinstance(value, list):
        items: list[str] = []
        for item in value:
            if item is None or item == "":
                continue
            if isinstance(item, str):
                if item.strip():
                    items.append(item.strip())
            elif isinstance(item, dict):
                joined = ", ".join(
                    str(v).strip() for v in item.values() if v not in (None, "")
                )
                if joined:
                    items.append(joined)
            else:
                items.append(str(item))
        return items
    return value


# Keys a small model uses instead of "event" when it paraphrases the
# schema. Checked in order so the closest match wins.
_EVENT_KEYS = ("event", "evenement", "événement", "description", "label", "title", "summary")


def _as_timeline(value: Any) -> Any:
    """Same leniency as _as_str_list for the timeline objects.

    An entry whose event text is missing under every known key carries
    no information at all, so it is dropped rather than failing the
    whole summary — a date with nothing attached has nothing to show.
    """
    if value is None:
        return []
    if not isinstance(value, list):
        return value
    items = []
    for item in value:
        if isinstance(item, dict):
            event = next((str(item[key]) for key in _EVENT_KEYS if item.get(key)), "")
            items.append({"date": str(item.get("date") or ""), "event": event.strip()})
        elif isinstance(item, str) and item.strip():
            items.append({"date": "", "event": item.strip()})
    return [item for item in items if item["event"]]


def _as_optional_text(value: Any) -> Any:
    """recommended_followup comes back as a list often enough to matter."""
    if isinstance(value, list):
        parts = [str(part).strip() for part in value if part not in (None, "")]
        return ". ".join(parts) or None
    return value


StrList = Annotated[list[str], BeforeValidator(_as_str_list)]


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
    active_problems: StrList = Field(default_factory=list)
    # Known chronic pathologies (HTA, diabetes, ...). Always filled when
    # present in the data.
    chronic_conditions: StrList = Field(default_factory=list)
    # Allergies. Always filled when present in the data — clinically
    # critical, must never be dropped.
    allergies: StrList = Field(default_factory=list)
    # Cardiovascular / metabolic risk factors (smoking, obesity, HTA,
    # diabetes, dyslipidemia, ...).
    risk_factors: StrList = Field(default_factory=list)
    # Current treatment — main drugs with posology, one entry per drug.
    current_treatment: StrList = Field(default_factory=list)
    # Significant biology/imaging results and important vitals. Normal
    # results included only when clinically meaningful (e.g. normal ECG
    # after chest pain).
    key_findings: StrList = Field(default_factory=list)
    # Important trends over time (BP 165/100 -> 128/80, HbA1c 8.6% ->
    # 6.8%, weight loss, clinical improvement/worsening).
    notable_evolutions: StrList = Field(default_factory=list)
    # Past history and resolved events (vs. active_problems).
    past_history: StrList = Field(default_factory=list)
    # Elements needing particular attention (allergy, high CV risk,
    # missing follow-up, ...).
    attention_flags: StrList = Field(default_factory=list)
    recommended_followup: Annotated[str | None, BeforeValidator(_as_optional_text)] = None
    # Only genuinely important medical events, no repetition.
    timeline_highlights: Annotated[list[TimelineHighlight], BeforeValidator(_as_timeline)] = Field(
        default_factory=list
    )
