"""
Input validation for POST /api/v1/summarize/, matching the locked
request schema in docs/patient-summary-ai-design.md §7.

Every serializer here is a plain rest_framework.serializers.Serializer
with explicitly declared fields — there is no ModelSerializer and
therefore no `fields = "__all__"` anywhere in this file, structurally:
this service has no models to introspect (see config/settings/base.py,
DATABASES = {}). Any key not declared below is silently dropped by DRF
rather than rejected — that is why summary/validators/pii_guard.py
exists as an independent check on the raw request body, not a
replacement for it.

List fields are all explicitly bounded (max_length) as a defense
against oversized payloads (see design §13, OWASP input validation).
"""

from rest_framework import serializers

GENDER_CHOICES = ["Male", "Female"]
BLOOD_TYPE_CHOICES = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]
CONSULTATION_TYPE_CHOICES = ["Consultation", "Control"]
LANGUAGE_CHOICES = ["fr", "en"]
DETAIL_LEVEL_CHOICES = ["short", "medium", "long"]

MAX_CONSULTATIONS = 500
MAX_LIST_ITEMS = 50
MAX_ITEMS_PER_CONSULTATION = 100


class OptionsSerializer(serializers.Serializer):
    language = serializers.ChoiceField(choices=LANGUAGE_CHOICES, required=False, default="fr")
    detail_level = serializers.ChoiceField(choices=DETAIL_LEVEL_CHOICES, required=False, default="medium")


class VitalsSerializer(serializers.Serializer):
    weight_kg = serializers.FloatField(required=False, allow_null=True, min_value=0, max_value=500)
    height_cm = serializers.FloatField(required=False, allow_null=True, min_value=0, max_value=300)
    bmi = serializers.FloatField(required=False, allow_null=True, min_value=0, max_value=100)
    blood_pressure = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=20)
    temperature_c = serializers.FloatField(required=False, allow_null=True, min_value=25, max_value=45)
    spo2 = serializers.FloatField(required=False, allow_null=True, min_value=0, max_value=100)
    pulse = serializers.FloatField(required=False, allow_null=True, min_value=0, max_value=300)
    custom = serializers.DictField(
        child=serializers.CharField(max_length=500, allow_blank=True),
        required=False,
        default=dict,
    )

    def validate_custom(self, value):
        if len(value) > MAX_LIST_ITEMS:
            raise serializers.ValidationError(f"custom must not contain more than {MAX_LIST_ITEMS} entries.")
        return value


class PrescriptionSerializer(serializers.Serializer):
    name = serializers.CharField(required=False, allow_null=True, max_length=200)
    dosage = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=100)
    frequency = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=100)
    duration = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=100)


class AnalysisRequestSerializer(serializers.Serializer):
    type = serializers.CharField(required=False, allow_null=True, max_length=200)
    department = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=200)


class ReportSerializer(serializers.Serializer):
    type = serializers.CharField(required=False, allow_null=True, max_length=200)
    description = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=5000)


class ConsultationSerializer(serializers.Serializer):
    date = serializers.DateField(required=False, allow_null=True)
    type = serializers.ChoiceField(choices=CONSULTATION_TYPE_CHOICES, required=False, allow_null=True)
    diagnostic = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=2000)
    vitals = VitalsSerializer(required=False, allow_null=True)
    clinical_notes = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=5000)
    medical_acts = serializers.ListField(
        child=serializers.CharField(max_length=200), required=False, default=list, max_length=MAX_LIST_ITEMS
    )
    prescriptions = PrescriptionSerializer(many=True, required=False, default=list)
    analyses_requested = AnalysisRequestSerializer(many=True, required=False, default=list)
    reports = ReportSerializer(many=True, required=False, default=list)

    def validate_prescriptions(self, value):
        return _bounded(value, MAX_ITEMS_PER_CONSULTATION, "prescriptions")

    def validate_analyses_requested(self, value):
        return _bounded(value, MAX_ITEMS_PER_CONSULTATION, "analyses_requested")

    def validate_reports(self, value):
        return _bounded(value, MAX_ITEMS_PER_CONSULTATION, "reports")


class PatientSerializer(serializers.Serializer):
    patient_ref = serializers.CharField(max_length=64, allow_blank=False)
    age = serializers.IntegerField(required=False, allow_null=True, min_value=0, max_value=130)
    gender = serializers.ChoiceField(choices=GENDER_CHOICES, required=False, allow_null=True)
    blood_type = serializers.ChoiceField(choices=BLOOD_TYPE_CHOICES, required=False, allow_null=True)
    allergies = serializers.ListField(
        child=serializers.CharField(max_length=200), required=False, default=list, max_length=MAX_LIST_ITEMS
    )
    chronic_conditions = serializers.ListField(
        child=serializers.CharField(max_length=200), required=False, default=list, max_length=MAX_LIST_ITEMS
    )
    notes = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=5000)
    weeks_since_last_period = serializers.IntegerField(
        required=False, allow_null=True, min_value=0, max_value=200
    )


def _default_options() -> dict:
    # A plain `default=dict` would short-circuit validation for this
    # field entirely when "options" is absent, producing {} instead of
    # running OptionsSerializer's own field-level defaults — so the
    # fully-defaulted dict is built explicitly here instead.
    return {"language": "fr", "detail_level": "medium"}


class AnonymizedPatientDossierSerializer(serializers.Serializer):
    request_id = serializers.UUIDField()
    options = OptionsSerializer(required=False, default=_default_options)
    patient = PatientSerializer()
    consultations = ConsultationSerializer(many=True, min_length=1, max_length=MAX_CONSULTATIONS)


def _bounded(value, max_length: int, field_name: str):
    if len(value) > max_length:
        raise serializers.ValidationError(f"{field_name} must not contain more than {max_length} entries.")
    return value
