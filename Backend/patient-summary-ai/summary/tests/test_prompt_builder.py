import datetime
import json

from summary.services.prompt_builder import PromptBuilder


def _validated_data(**overrides) -> dict:
    base = {
        "request_id": "5c2e2e2e-0000-4000-8000-000000000000",
        "options": {"language": "fr", "detail_level": "medium"},
        "patient": {
            "patient_ref": "a1b2c3d4e5f60718",
            "age": 34,
            "gender": "Female",
            "allergies": ["Pénicilline"],
        },
        "consultations": [
            {"date": datetime.date(2026, 5, 10), "type": "Consultation", "diagnostic": "Angine"}
        ],
    }
    base.update(overrides)
    return base


class TestPromptBuilderSystemPrompt:
    def test_contains_every_expected_schema_section(self) -> None:
        prompt = PromptBuilder().build(_validated_data())

        for section in [
            "overview",
            "active_problems",
            "chronic_conditions",
            "allergies",
            "risk_factors",
            "current_treatment",
            "key_findings",
            "notable_evolutions",
            "past_history",
            "attention_flags",
            "recommended_followup",
            "timeline_highlights",
        ]:
            assert section in prompt.system_prompt

    def test_contains_an_explicit_anti_hallucination_instruction(self) -> None:
        prompt = PromptBuilder().build(_validated_data())

        assert "N'invente" in prompt.system_prompt
        assert "informations présentes dans les données" in prompt.system_prompt

    def test_requires_json_only_output_with_no_extra_text(self) -> None:
        prompt = PromptBuilder().build(_validated_data())

        assert "UNIQUEMENT avec un objet JSON valide" in prompt.system_prompt
        assert "sans balises markdown" in prompt.system_prompt

    def test_forbids_precise_treatment_or_diagnosis_recommendations(self) -> None:
        prompt = PromptBuilder().build(_validated_data())

        assert "Ne prescris ni ne recommande aucun traitement ou diagnostic précis" in prompt.system_prompt

    def test_always_include_rules_cover_allergies_and_treatment(self) -> None:
        prompt = PromptBuilder().build(_validated_data()).system_prompt

        # The core objectives of the professional rewrite: allergies and
        # current treatment must be explicitly mandated, never optional.
        assert "allergies" in prompt
        assert "current_treatment" in prompt
        assert "notable_evolutions" in prompt

    def test_defaults_to_french_when_options_are_absent(self) -> None:
        data = _validated_data()
        del data["options"]

        prompt = PromptBuilder().build(data)

        assert "en français" in prompt.system_prompt

    def test_respects_the_english_language_option(self) -> None:
        data = _validated_data(options={"language": "en", "detail_level": "medium"})

        prompt = PromptBuilder().build(data)

        assert "en anglais" in prompt.system_prompt
        assert "en français" not in prompt.system_prompt

    def test_detail_level_guidance_changes_between_short_and_long(self) -> None:
        short_prompt = PromptBuilder().build(_validated_data(options={"language": "fr", "detail_level": "short"}))
        long_prompt = PromptBuilder().build(_validated_data(options={"language": "fr", "detail_level": "long"}))

        assert "300" in short_prompt.system_prompt  # word budget present
        assert "≈300 mots" in short_prompt.system_prompt
        assert "≈600 mots" in long_prompt.system_prompt
        assert short_prompt.system_prompt != long_prompt.system_prompt


class TestPromptBuilderUserPrompt:
    def test_contains_only_patient_and_consultations_not_transport_metadata(self) -> None:
        prompt = PromptBuilder().build(_validated_data())
        payload = json.loads(prompt.user_prompt)

        assert set(payload.keys()) == {"patient", "consultations"}
        assert "request_id" not in prompt.user_prompt
        assert "options" not in payload

    def test_patient_and_consultations_content_is_preserved(self) -> None:
        data = _validated_data()
        prompt = PromptBuilder().build(data)
        payload = json.loads(prompt.user_prompt)

        assert payload["patient"]["patient_ref"] == "a1b2c3d4e5f60718"
        assert payload["patient"]["allergies"] == ["Pénicilline"]
        assert payload["consultations"][0]["diagnostic"] == "Angine"

    def test_serializes_date_objects_without_raising(self) -> None:
        data = _validated_data()
        assert isinstance(data["consultations"][0]["date"], datetime.date)

        prompt = PromptBuilder().build(data)
        payload = json.loads(prompt.user_prompt)

        assert payload["consultations"][0]["date"] == "2026-05-10"

    def test_missing_optional_top_level_keys_do_not_raise(self) -> None:
        prompt = PromptBuilder().build({"patient": {"patient_ref": "x"}, "consultations": []})

        payload = json.loads(prompt.user_prompt)
        assert payload == {"patient": {"patient_ref": "x"}, "consultations": []}
