"""
Builds the system/user prompt pair sent to the active LLM provider,
from AnonymizedPatientDossierSerializer.validated_data (see
serializers.py). Pure string assembly: no network calls, no
provider-specific logic — that lives entirely in summary/llm/.
"""

import json
from dataclasses import dataclass

_LANGUAGE_LABELS = {"fr": "français", "en": "anglais"}

_DETAIL_LEVEL_GUIDANCE = {
    "short": "Aperçu (\"overview\") très concis : 2 à 3 phrases. Vise le bas de la fourchette (≈300 mots au total).",
    "medium": "Aperçu (\"overview\") de 3 à 5 phrases. Vise le milieu de la fourchette (≈400 à 500 mots au total).",
    "long": "Aperçu (\"overview\") complet mais dense. Tu peux aller jusqu'au haut de la fourchette (≈600 mots au total).",
}

# Kept in sync with summary/schemas.py::MedicalSummarySchema — if that
# schema changes, this instruction block must change with it. Each value
# documents what the field must contain (the model outputs real data,
# not these descriptions).
_JSON_SCHEMA_INSTRUCTIONS = """{
  "overview": "Synthèse clinique concise, rédigée comme un médecin interniste : qui est le patient, ses problèmes dominants et la tendance globale d'évolution.",
  "active_problems": ["Problème clinique actuellement actif / en cours de prise en charge"],
  "chronic_conditions": ["Pathologie chronique connue (ex: Hypertension artérielle, Diabète type 2)"],
  "allergies": ["Allergie connue (ex: Pénicilline)"],
  "risk_factors": ["Facteur de risque (ex: tabagisme sevré, obésité, HTA, diabète, dyslipidémie)"],
  "current_treatment": ["Médicament actuel avec posologie (ex: Metformine 1000 mg x2/j)"],
  "key_findings": ["Résultat biologique/examen significatif ou constante importante (ex: HbA1c 8.6 %, ECG normal après douleur thoracique)"],
  "notable_evolutions": ["Évolution importante d'une constante ou d'un paramètre (ex: TA 165/100 → 128/80 ; HbA1c 8.6 % → 6.8 % ; poids 92 → 86 kg)"],
  "past_history": ["Antécédent ou événement médical résolu (ex: bronchite aiguë résolue en 09/2024)"],
  "attention_flags": ["Élément nécessitant une attention particulière (ex: allergie à la pénicilline, risque cardiovasculaire élevé)"],
  "recommended_followup": "Rappel de suivi général si pertinent (ex: contrôle glycémique et tensionnel à 6 mois), sinon null",
  "timeline_highlights": [{"date": "AAAA-MM-JJ", "event": "Événement médical réellement marquant"}]
}"""


@dataclass(frozen=True)
class PromptPair:
    system_prompt: str
    user_prompt: str


class PromptBuilder:
    def build(self, validated_data: dict) -> PromptPair:
        options = validated_data.get("options") or {}
        return PromptPair(
            system_prompt=self._build_system_prompt(options),
            user_prompt=self._build_user_prompt(validated_data),
        )

    def _build_system_prompt(self, options: dict) -> str:
        language_label = _LANGUAGE_LABELS.get(options.get("language", "fr"), _LANGUAGE_LABELS["fr"])
        detail_guidance = _DETAIL_LEVEL_GUIDANCE.get(
            options.get("detail_level", "medium"), _DETAIL_LEVEL_GUIDANCE["medium"]
        )

        return (
            "Tu es un médecin spécialiste en médecine interne. Tu rédiges, à partir du dossier "
            "d'un patient, une synthèse clinique structurée destinée à un confrère en cabinet, "
            "comme aide à la décision. Vocabulaire médical professionnel mais lisible et direct.\n\n"

            "RÈGLES ABSOLUES (aucune exception) :\n"
            "1. N'utilise QUE les informations présentes dans les données fournies ci-dessous. "
            "N'invente, ne suppose et n'extrapole JAMAIS une donnée absente (ni valeur, ni "
            "diagnostic, ni traitement, ni date).\n"
            "2. Si une information n'existe pas dans les données, ne la mentionne pas : laisse la "
            "liste vide ou le champ à null. Ne comble jamais un vide par une supposition.\n"
            "3. Ne prescris ni ne recommande aucun traitement ou diagnostic précis. Tout au plus, "
            'un rappel de suivi général dans "recommended_followup" (ex: "contrôle glycémique à '
            'programmer").\n'
            f"4. Rédige TOUT en {language_label}.\n"
            "5. Concision : 300 à 600 mots au total, tous champs confondus. Chaque entrée de liste "
            f"est courte (une ligne). {detail_guidance}\n\n"

            "CONTENU — à INCLURE SYSTÉMATIQUEMENT lorsque l'information est présente dans les données :\n"
            "- \"chronic_conditions\" : toutes les pathologies chroniques.\n"
            "- \"allergies\" : TOUTES les allergies. Élément critique : ne l'omets JAMAIS si présent, "
            "et signale-le aussi dans \"attention_flags\".\n"
            "- \"current_treatment\" : les traitements en cours (médicaments principaux avec posologie). "
            "Prends l'état thérapeutique le plus récent du dossier ; ne liste pas les lignes de "
            "traitement abandonnées comme actuelles.\n"
            "- \"risk_factors\" : facteurs de risque (tabac/tabagisme même sevré, alcool, obésité/IMC "
            "élevé, HTA, diabète, dyslipidémie...).\n"
            "- \"key_findings\" : résultats biologiques et examens significatifs (HbA1c, glycémie, "
            "bilan lipidique, ECG, radiographie, troponine...) et constantes importantes. "
            "Un résultat NORMAL n'est mentionné que s'il a un intérêt clinique dans le contexte "
            "(ex: ECG normal et troponine négative après une douleur thoracique). Sinon, ne le cite pas.\n"
            "- \"notable_evolutions\" : mets en évidence les ÉVOLUTIONS importantes des constantes et "
            "paramètres, avec les valeurs chiffrées et le sens de la variation "
            "(ex: TA 165/100 → 128/80 ; HbA1c 8.6 % → 6.8 % ; poids 92 → 86 kg ; amélioration ou "
            "aggravation clinique).\n"
            "- événements médicaux importants (bronchite, hospitalisation, chirurgie, douleur "
            "thoracique, arrêt de travail à portée clinique...) : classe-les dans \"active_problems\" "
            "s'ils sont en cours, dans \"past_history\" s'ils sont résolus.\n\n"

            "STRUCTURE :\n"
            "- \"active_problems\" = problèmes ACTIFS ; \"past_history\" = antécédents et événements "
            "RÉSOLUS. Ne mélange pas les deux.\n"
            "- \"timeline_highlights\" = uniquement les événements réellement marquants, sans "
            "répétition ni détail mineur.\n\n"

            "FORMAT DE SORTIE :\n"
            "Réponds UNIQUEMENT avec un objet JSON valide, sans aucun texte avant ou après, sans "
            "balises markdown, correspondant EXACTEMENT au schéma suivant (mêmes clés, aucune clé "
            "supplémentaire, aucune clé manquante). Les valeurs ci-dessous décrivent le contenu "
            "attendu — remplace-les par les vraies données du patient, ou par une liste vide / null "
            "si l'information est absente :\n\n"
            f"{_JSON_SCHEMA_INSTRUCTIONS}\n"
        )

    def _build_user_prompt(self, validated_data: dict) -> str:
        # Only the clinical payload goes to the LLM — request_id/options
        # are transport/formatting metadata, not patient data.
        clinical_payload = {
            "patient": validated_data.get("patient", {}),
            "consultations": validated_data.get("consultations", []),
        }
        # default=str handles values DRF leaves as native Python objects
        # after validation (e.g. datetime.date on ConsultationSerializer
        # .date), which json.dumps cannot serialize on its own.
        return json.dumps(clinical_payload, ensure_ascii=False, indent=2, default=str)
