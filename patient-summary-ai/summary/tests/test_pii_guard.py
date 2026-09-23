import copy

import pytest

from summary.validators.pii_guard import FORBIDDEN_KEYS, PiiDetectedError, check


def _clean_payload() -> dict:
    return {
        "request_id": "5c2e2e2e-0000-4000-8000-000000000000",
        "options": {"language": "fr", "detail_level": "medium"},
        "patient": {
            "patient_ref": "a1b2c3d4e5f60718",
            "age": 34,
            "gender": "Female",
            "blood_type": "O+",
            "allergies": ["Pénicilline"],
            "chronic_conditions": ["Diabète type 2", "HTA"],
            "notes": None,
        },
        "consultations": [
            {
                "date": "2026-05-10",
                "type": "Consultation",
                "diagnostic": "Angine bactérienne",
                "vitals": {
                    "weight_kg": 68,
                    "blood_pressure": "12/8",
                    "custom": {"glyc": "1.2"},
                },
                "clinical_notes": "Douleur pharyngée, fièvre depuis 2 jours",
                "medical_acts": ["Prélèvement gorge"],
                "prescriptions": [
                    {"name": "Amoxicilline", "dosage": "500mg", "frequency": "3x/jour", "duration": "7 jours"}
                ],
                "analyses_requested": [{"type": "TDR angine", "department": "Analyse"}],
                "reports": [{"type": "Compte-rendu labo", "description": "TDR positif à streptocoque A"}],
            }
        ],
    }


class TestCheckAcceptsCleanPayloads:
    def test_a_realistic_clean_payload_passes(self) -> None:
        check(_clean_payload())  # must not raise

    def test_patient_ref_hex_string_is_not_a_false_positive(self) -> None:
        payload = _clean_payload()
        payload["patient"]["patient_ref"] = "41e0a9448f91edba"
        check(payload)

    def test_request_id_uuid_is_not_a_false_positive_even_when_a_segment_looks_cin_like(self) -> None:
        """
        Regression test: a hyphen-delimited UUID segment can, by pure
        chance, look exactly like the CIN pattern (1-2 letters then
        4-7 digits) once hyphens create word boundaries around it —
        discovered via a randomly-generated request_id flaking a test
        in test_views.py. "a1234567" (1 letter + 7 digits) is exactly
        such a segment, used here deterministically rather than relying
        on random UUID generation to eventually reproduce it.
        """
        payload = _clean_payload()
        payload["request_id"] = "a1234567-0000-4000-8000-000000000000"
        check(payload)

    def test_patient_ref_that_looks_cin_like_is_still_not_a_false_positive(self) -> None:
        payload = _clean_payload()
        payload["patient"]["patient_ref"] = "ab1234567890"
        check(payload)

    @pytest.mark.parametrize(
        "dosage,frequency,duration",
        [
            ("500mg", "3x/jour", "7 jours"),
            ("1000mg", "Matin, Midi, Soir", "10 jours"),
            ("2 comprimés", "2x/jour", "5j"),
        ],
    )
    def test_prescription_fields_are_not_false_positives(self, dosage, frequency, duration) -> None:
        payload = _clean_payload()
        payload["consultations"][0]["prescriptions"][0].update(
            {"dosage": dosage, "frequency": frequency, "duration": duration}
        )
        check(payload)


class TestCheckDetectsForbiddenKeys:
    @pytest.mark.parametrize("forbidden_key", sorted(FORBIDDEN_KEYS))
    def test_detects_each_forbidden_key_at_top_level(self, forbidden_key: str) -> None:
        payload = _clean_payload()
        payload[forbidden_key] = "leaked-value"

        with pytest.raises(PiiDetectedError) as exc_info:
            check(payload)
        assert forbidden_key in exc_info.value.reason

    @pytest.mark.parametrize("forbidden_key", sorted(FORBIDDEN_KEYS))
    def test_detects_each_forbidden_key_nested_in_patient(self, forbidden_key: str) -> None:
        payload = _clean_payload()
        payload["patient"][forbidden_key] = "leaked-value"

        with pytest.raises(PiiDetectedError):
            check(payload)

    @pytest.mark.parametrize("forbidden_key", sorted(FORBIDDEN_KEYS))
    def test_detects_each_forbidden_key_nested_inside_a_consultation(self, forbidden_key: str) -> None:
        payload = _clean_payload()
        payload["consultations"][0][forbidden_key] = "leaked-value"

        with pytest.raises(PiiDetectedError):
            check(payload)

    @pytest.mark.parametrize("forbidden_key", sorted(FORBIDDEN_KEYS))
    def test_detects_each_forbidden_key_inside_a_list_item(self, forbidden_key: str) -> None:
        payload = _clean_payload()
        payload["consultations"][0]["prescriptions"][0][forbidden_key] = "leaked-value"

        with pytest.raises(PiiDetectedError):
            check(payload)

    def test_the_error_reason_never_contains_the_offending_value(self) -> None:
        payload = _clean_payload()
        payload["patient"]["email"] = "fatima.zahra@example.com"

        with pytest.raises(PiiDetectedError) as exc_info:
            check(payload)

        assert "fatima.zahra@example.com" not in exc_info.value.reason
        assert "email" in exc_info.value.reason


class TestCheckDetectsPiiLikeValues:
    def test_detects_an_email_address_in_free_text(self) -> None:
        payload = _clean_payload()
        payload["consultations"][0]["clinical_notes"] = "Contact: fatima.zahra@example.com"

        with pytest.raises(PiiDetectedError, match="email"):
            check(payload)

    def test_detects_a_moroccan_phone_number_in_free_text(self) -> None:
        payload = _clean_payload()
        payload["consultations"][0]["diagnostic"] = "Rappeler au 0612345678 pour le suivi"

        with pytest.raises(PiiDetectedError, match="phone"):
            check(payload)

    def test_detects_a_cin_like_token_in_free_text(self) -> None:
        payload = _clean_payload()
        payload["consultations"][0]["reports"][0]["description"] = "Voir dossier CIN AB123456"

        with pytest.raises(PiiDetectedError, match="CIN"):
            check(payload)

    def test_detects_pii_inside_the_custom_vitals_dict(self) -> None:
        payload = _clean_payload()
        payload["consultations"][0]["vitals"]["custom"] = {"contact": "0612345678"}

        with pytest.raises(PiiDetectedError):
            check(payload)


def test_does_not_mutate_the_input_payload() -> None:
    payload = _clean_payload()
    snapshot = copy.deepcopy(payload)

    check(payload)

    assert payload == snapshot
