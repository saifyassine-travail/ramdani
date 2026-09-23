import uuid

import pytest

from summary.serializers import AnonymizedPatientDossierSerializer, MAX_CONSULTATIONS, MAX_LIST_ITEMS


def _valid_payload() -> dict:
    return {
        "request_id": str(uuid.uuid4()),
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
                    "height_cm": 165,
                    "bmi": 25.0,
                    "blood_pressure": "12/8",
                    "temperature_c": 38.4,
                    "spo2": 97,
                    "pulse": 88,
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


class TestAnonymizedPatientDossierSerializer:
    def test_accepts_the_full_locked_schema_example(self) -> None:
        serializer = AnonymizedPatientDossierSerializer(data=_valid_payload())

        assert serializer.is_valid(), serializer.errors

    def test_accepts_a_minimal_payload_with_only_required_fields(self) -> None:
        payload = {
            "request_id": str(uuid.uuid4()),
            "patient": {"patient_ref": "a1b2c3d4e5f60718"},
            "consultations": [{}],
        }

        serializer = AnonymizedPatientDossierSerializer(data=payload)

        assert serializer.is_valid(), serializer.errors

    def test_options_defaults_are_applied_when_omitted(self) -> None:
        payload = _valid_payload()
        del payload["options"]

        serializer = AnonymizedPatientDossierSerializer(data=payload)
        assert serializer.is_valid(), serializer.errors
        assert serializer.validated_data["options"]["language"] == "fr"
        assert serializer.validated_data["options"]["detail_level"] == "medium"

    def test_rejects_a_payload_missing_patient_ref(self) -> None:
        payload = _valid_payload()
        del payload["patient"]["patient_ref"]

        serializer = AnonymizedPatientDossierSerializer(data=payload)

        assert not serializer.is_valid()
        assert "patient_ref" in serializer.errors["patient"]

    def test_rejects_an_invalid_gender(self) -> None:
        payload = _valid_payload()
        payload["patient"]["gender"] = "Unknown"

        serializer = AnonymizedPatientDossierSerializer(data=payload)

        assert not serializer.is_valid()
        assert "gender" in serializer.errors["patient"]

    def test_rejects_an_invalid_blood_type(self) -> None:
        payload = _valid_payload()
        payload["patient"]["blood_type"] = "Z+"

        serializer = AnonymizedPatientDossierSerializer(data=payload)

        assert not serializer.is_valid()
        assert "blood_type" in serializer.errors["patient"]

    def test_rejects_an_invalid_request_id(self) -> None:
        payload = _valid_payload()
        payload["request_id"] = "not-a-uuid"

        serializer = AnonymizedPatientDossierSerializer(data=payload)

        assert not serializer.is_valid()
        assert "request_id" in serializer.errors

    def test_rejects_an_empty_consultations_list(self) -> None:
        payload = _valid_payload()
        payload["consultations"] = []

        serializer = AnonymizedPatientDossierSerializer(data=payload)

        assert not serializer.is_valid()
        assert "consultations" in serializer.errors

    def test_rejects_too_many_consultations(self) -> None:
        payload = _valid_payload()
        payload["consultations"] = [{"date": "2026-01-01"}] * (MAX_CONSULTATIONS + 1)

        serializer = AnonymizedPatientDossierSerializer(data=payload)

        assert not serializer.is_valid()
        assert "consultations" in serializer.errors

    def test_rejects_too_many_allergies(self) -> None:
        payload = _valid_payload()
        payload["patient"]["allergies"] = [f"allergen-{i}" for i in range(MAX_LIST_ITEMS + 1)]

        serializer = AnonymizedPatientDossierSerializer(data=payload)

        assert not serializer.is_valid()
        assert "allergies" in serializer.errors["patient"]

    def test_undeclared_fields_are_silently_dropped_not_rejected(self) -> None:
        """
        Documents the exact behavior that makes pii_guard necessary: a
        plain Serializer with explicit fields does NOT reject unknown
        keys, it just ignores them. A rogue 'first_name' here passes
        is_valid() and simply never appears in validated_data — it is
        pii_guard's job (tested separately, on the raw payload) to
        reject the request outright when that happens.
        """
        payload = _valid_payload()
        payload["patient"]["first_name"] = "Fatima"

        serializer = AnonymizedPatientDossierSerializer(data=payload)

        assert serializer.is_valid(), serializer.errors
        assert "first_name" not in serializer.validated_data["patient"]

    @pytest.mark.parametrize("bad_date", ["not-a-date", "2026/13/40", ""])
    def test_rejects_a_malformed_consultation_date(self, bad_date: str) -> None:
        payload = _valid_payload()
        payload["consultations"][0]["date"] = bad_date

        serializer = AnonymizedPatientDossierSerializer(data=payload)

        assert not serializer.is_valid()
