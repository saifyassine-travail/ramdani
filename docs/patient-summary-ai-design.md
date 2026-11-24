# Conception technique — Microservice "Résumé Intelligent du Dossier Patient"

**Statut** : Document de référence officiel — à suivre à la lettre pendant l'implémentation.
**Portée** : Backend Laravel (`Backend/MediAssist`), nouveau microservice Django (`Backend/patient-summary-ai/`), points de contact React (`Frontend/`).
**Correction préalable appliquée** : `Appointment::compteRendus()` corrigé (`hasMany(CompteRendu::class, 'ID_RV')` au lieu de `'id'`) — voir `Backend/MediAssist/app/Models/Appointment.php`. Cette conception suppose cette relation fonctionnelle pour la récupération des comptes-rendus.

---

## 0. Décisions d'architecture figées (à ne pas rediscuter pendant l'implémentation)

| Décision | Choix retenu | Raison |
|---|---|---|
| Framework microservice | Django + Django REST Framework (DRF) | Demandé explicitement par l'utilisateur |
| Port du microservice | `8002` | Laravel = 8000, `radiology-ai` (FastAPI existant) = 8001 |
| Mode d'appel Laravel → Django | Synchrone (requête HTTP bloquante, timeout 25s) pour le MVP | Génération de résumé texte = quelques secondes ; pas besoin de file d'attente au départ |
| Persistance du résultat | Table Laravel `patient_summaries` (le résumé vit côté Laravel, pas côté Django) | Django reste stateless — plus simple à sécuriser, scaler, remplacer |
| Anonymisation | Faite côté Laravel avant l'envoi, **revérifiée** côté Django (défense en profondeur) | Le microservice IA ne doit jamais être le seul rempart contre une fuite de PII |
| Auth Laravel ↔ Django | Clé API partagée (`X-API-Key`) + HTTPS (nginx en frontal) | Simplicité, suffisant pour un service interne non exposé publiquement |
| Fournisseur LLM | Abstrait via interface `BaseLLMProvider` + `LLMProviderFactory`, sélection via variable d'env `LLM_PROVIDER` | Permet de changer OpenAI/Gemini/Groq/Ollama sans toucher au pipeline |
| Format de sortie LLM | JSON structuré strict (schéma imposé), validé par Pydantic côté Django | Évite le parsing fragile de texte libre |

---

## 1. Architecture globale

```
┌─────────────┐      HTTPS (Sanctum)      ┌──────────────────────────┐
│   React     │ ───────────────────────▶  │   Laravel (MediAssist)   │
│ (Frontend)  │ ◀───────────────────────  │   port 8000               │
└─────────────┘                            └──────────────────────────┘
                                                     │        ▲
                                     1. Lit patients  │        │ 7. Persiste +
                                     appointments,    │        │    retourne JSON
                                     analyses, etc.   ▼        │
                                            ┌──────────────────┐
                                            │  MySQL/Postgres  │
                                            │  (mediassist_db) │
                                            └──────────────────┘
                                                     │
                                     2. Agrège, prétraite,
                                        anonymise (PatientSummaryService)
                                                     │
                                                     ▼  HTTPS + X-API-Key
                                     ┌──────────────────────────────────┐
                                     │  Django (patient-summary-ai)     │
                                     │  port 8002                        │
                                     │  validation → prétraitement →     │
                                     │  anonymisation (double-check) →   │
                                     │  prompt → LLM → validation →      │
                                     │  formatage                        │
                                     └──────────────────────────────────┘
                                                     │        ▲
                                     3. Appel HTTP    │        │ 4. Réponse JSON
                                        (adapter)     ▼        │    structurée
                                     ┌──────────────────────────────────┐
                                     │  Fournisseur LLM (interchangeable)│
                                     │  OpenAI / Gemini / Groq / Ollama  │
                                     └──────────────────────────────────┘
```

Le microservice Django est **stateless** : il ne connaît jamais l'identité réelle du patient, ne persiste rien en base, ne fait que transformer un JSON anonymisé en un JSON de résumé structuré.

---

## 2. Flux complet des données (étape par étape)

1. **React** — L'utilisateur (médecin) ouvre la fiche patient, clique sur "Générer le résumé IA". Appel `POST /api/patients/{id}/summary` (avec le token Sanctum de l'utilisateur connecté).
2. **Laravel — Controller** (`PatientSummaryController@generate`) — valide la requête (`GeneratePatientSummaryRequest`), vérifie les droits (le patient existe, l'utilisateur a le rôle autorisé), applique le rate limiting.
3. **Laravel — Service** (`PatientSummaryService::generate`) :
   a. Vérifie si un résumé récent avec le même `input_hash` existe déjà (voir §11 Cache) → si oui, le retourne directement sans appeler Django.
   b. Sinon, appelle `MedicalHistoryAggregator` pour charger tout le dossier médical brut (Eloquent, eager loading complet).
   c. Passe le résultat à `MedicalHistoryPreprocessor` (tri chronologique, déduplication, regroupement, calculs dérivés).
   d. Passe le résultat à `PatientAnonymizer` (suppression/pseudonymisation des PII).
   e. Calcule `input_hash = sha256(json_canonique)` pour la stratégie de cache.
   f. Crée une ligne `patient_summaries` en statut `pending`.
4. **Laravel → Django (HTTP)** — `DjangoSummaryClient::summarize()` envoie `POST https://<django-host>:8002/api/v1/summarize/` avec le JSON anonymisé, header `X-API-Key`, header `X-Request-Id` (UUID généré côté Laravel pour tracer la requête de bout en bout).
5. **Django — validation d'entrée** — `AnonymizedPatientDossierSerializer` (DRF) valide types/tailles/enums. `pii_guard.py` scanne récursivement les clés/valeurs à la recherche de motifs PII résiduels (regex noms de colonnes interdites, numéros de téléphone, emails, CIN) → rejette (`400 PII_DETECTED`) si détecté.
6. **Django — prétraitement complémentaire** — normalisation mineure (troncature de champs trop longs, suppression des entrées vides) si non déjà fait côté Laravel.
7. **Django — construction du prompt** — `PromptBuilder` assemble un prompt système (règles : ne pas inventer, structurer en sections, rester factuel, ajouter un disclaimer) + le JSON patient sérialisé en tant que contexte utilisateur.
8. **Django → LLM** — `LLMProviderFactory.create()` instancie le provider actif (lu depuis `LLM_PROVIDER`), appelle `.generate(prompt)`. Le provider renvoie soit un JSON déjà structuré (mode JSON natif si le provider le supporte), soit du texte brut.
9. **Django — validation de sortie** — `response_validator.py` parse/valide la réponse contre le schéma Pydantic `MedicalSummarySchema`. Si invalide → un seul retry avec un prompt correctif ("ta réponse précédente n'est pas un JSON valide, corrige"). Si échec persistant → erreur `INVALID_LLM_OUTPUT`.
10. **Django — formatage final** — encapsule le résumé validé dans l'enveloppe de réponse standard (voir §8) avec métadonnées (provider, modèle, tokens, latence).
11. **Django → Laravel** — réponse HTTP 200 (ou code d'erreur normalisé, voir §12).
12. **Laravel — persistance** — `PatientSummaryService` met à jour la ligne `patient_summaries` (statut `completed`/`failed`, contenu, métadonnées), journalise l'événement dans `ActivityLog` (modèle déjà existant dans le projet) avec `action = 'ai_summary_generated'`.
13. **Laravel → React** — réponse JSON via `PatientSummaryResource`, contenant le résumé structuré + métadonnées d'affichage (date de génération, disclaimer).
14. **React** — affiche le résumé dans un panneau dédié de la fiche patient, avec le disclaimer visible en permanence, et un bouton "Régénérer" (qui repasse par l'étape 1 avec `force=true`).

---

## 3. Organisation des dossiers — Laravel (`Backend/MediAssist`)

```
app/
├── Http/
│   ├── Controllers/
│   │   └── PatientSummaryController.php      # index/show/generate/destroy
│   ├── Requests/
│   │   └── GeneratePatientSummaryRequest.php # valide {id}, force, language
│   └── Resources/
│       └── PatientSummaryResource.php        # shape de la réponse envoyée à React
├── Services/
│   └── PatientSummary/
│       ├── MedicalHistoryAggregator.php      # étape 3b : lecture Eloquent brute
│       ├── MedicalHistoryPreprocessor.php    # étape 3c : tri/dédup/regroupement
│       ├── PatientAnonymizer.php             # étape 3d : suppression PII
│       ├── PatientSummaryPayloadBuilder.php  # orchestre b→c→d, calcule input_hash
│       ├── DjangoSummaryClient.php           # étape 4 : appel HTTP, retries, erreurs
│       └── PatientSummaryService.php         # orchestrateur global (utilisé par le Controller)
├── Models/
│   └── PatientSummary.php                    # nouveau modèle Eloquent
├── Exceptions/
│   └── PatientSummary/
│       ├── SummaryServiceUnavailableException.php   # Django injoignable / timeout
│       ├── InvalidSummaryResponseException.php      # JSON invalide reçu de Django
│       └── IncompleteMedicalRecordException.php     # patient sans historique exploitable
config/
└── services.php                              # bloc 'django_ai' (base_uri, api_key, timeouts)
database/
└── migrations/
    └── xxxx_xx_xx_create_patient_summaries_table.php
routes/
└── api.php                                   # nouvelles routes + throttle
tests/
├── Unit/Services/PatientSummary/
│   ├── MedicalHistoryAggregatorTest.php
│   ├── MedicalHistoryPreprocessorTest.php
│   ├── PatientAnonymizerTest.php
│   └── PatientSummaryPayloadBuilderTest.php
└── Feature/
    ├── PatientSummaryControllerTest.php
    └── DjangoSummaryClientTest.php           # avec Http::fake()
```

### Rôle de chaque classe

- **`MedicalHistoryAggregator`** : une seule responsabilité — exécuter la requête Eloquent complète et retourner un objet `Patient` avec toutes les relations chargées (`Appointment.caseDescription`, `Appointment.compteRendus`, `Appointment.analyses`, `Appointment.medicaments`, `certificats`, `documents`). Ne fait aucune transformation, aucune anonymisation. Lève `IncompleteMedicalRecordException` si le patient n'a aucun rendez-vous exploitable.
- **`MedicalHistoryPreprocessor`** : reçoit le `Patient` chargé, retourne un **tableau PHP structuré** (pas encore anonymisé) : tri chronologique des consultations, exclusion des RV `Annulé`, regroupement des traitements reconduits, calcul de l'IMC, résolution des libellés `medical_acts`/`custom_measures_values` contre les settings du cabinet.
- **`PatientAnonymizer`** : reçoit le tableau structuré, retourne le JSON final anonymisé (voir §7). Aucune connaissance de la base de données — pure fonction de transformation, ce qui la rend facilement testable unitairement.
- **`PatientSummaryPayloadBuilder`** : orchestre les trois classes ci-dessus dans l'ordre, calcule `input_hash`, retourne `{payload: array, input_hash: string}`.
- **`DjangoSummaryClient`** : encapsule tous les appels HTTP vers Django (base URL, clé API, timeout, retries). Traduit les erreurs HTTP/réseau en exceptions métier Laravel. Aucune autre classe du projet ne doit utiliser `Http::` directement pour parler à Django.
- **`PatientSummaryService`** : point d'entrée unique utilisé par le Controller. Gère la logique de cache (§11), la création/mise à jour de la ligne `patient_summaries`, la journalisation dans `ActivityLog`.
- **`PatientSummary` (Model)** : Eloquent standard, `belongsTo(Patient::class, 'ID_patient')`, `belongsTo(User::class, 'generated_by')`.

---

## 4. Organisation des dossiers — Django (`Backend/patient-summary-ai/`, nouveau, sibling de `radiology-ai/`)

```
Backend/patient-summary-ai/
├── manage.py
├── requirements.txt
├── .env.example
├── Dockerfile
├── config/                          # projet Django
│   ├── settings/
│   │   ├── base.py                  # config commune
│   │   ├── dev.py
│   │   └── prod.py
│   ├── urls.py                      # inclut summary.urls
│   ├── asgi.py
│   └── wsgi.py
└── summary/                         # app Django unique dédiée à la feature
    ├── urls.py                      # /api/v1/summarize/, /api/v1/health/
    ├── views.py                     # SummarizeView (APIView), HealthView
    ├── serializers.py               # AnonymizedPatientDossierSerializer + sous-serializers
    ├── permissions.py               # HasValidServiceApiKey (DRF permission class)
    ├── throttling.py                # ScopedRateThrottle config
    ├── validators/
    │   └── pii_guard.py             # détection défensive de PII résiduelle
    ├── services/
    │   ├── pipeline.py              # SummaryPipeline : orchestrateur du flux interne
    │   ├── prompt_builder.py        # PromptBuilder
    │   └── response_validator.py    # validate_llm_output(), retry-on-invalid
    ├── llm/
    │   ├── base.py                  # BaseLLMProvider (ABC), LLMResponse (dataclass)
    │   ├── factory.py               # LLMProviderFactory.create()
    │   ├── exceptions.py            # ProviderTimeoutError, ProviderAPIError, ProviderAuthError
    │   └── providers/
    │       ├── openai_provider.py
    │       ├── gemini_provider.py
    │       ├── groq_provider.py
    │       └── ollama_provider.py
    ├── schemas.py                   # Pydantic : MedicalSummarySchema (sortie LLM attendue)
    ├── logging_utils.py             # logger structuré + filtre de redaction PII
    └── tests/
        ├── test_pii_guard.py
        ├── test_prompt_builder.py
        ├── test_response_validator.py
        ├── test_llm_factory.py
        ├── test_providers.py        # avec mocks HTTP, aucun vrai appel LLM
        └── test_views.py            # tests API DRF (APIClient)
```

### Rôle de chaque module

- **`serializers.py`** : validation stricte du JSON entrant (types, longueurs max, enums `gender in [Male, Female]`, listes bornées à N éléments pour éviter les payloads abusifs). Rejette tout champ non déclaré (`fields = [...]` explicite, pas de `__all__`).
- **`permissions.py`** : compare le header `X-API-Key` à `settings.SERVICE_API_KEY` (comparaison à temps constant via `hmac.compare_digest`, jamais `==`).
- **`pii_guard.py`** : parcourt récursivement le JSON validé et vérifie l'absence de clés interdites (`first_name`, `last_name`, `CIN`, `email`, `phone_num`, `guardian_cin`, `address`...) et de valeurs ressemblant à un email/téléphone marocain (regex). Si détection → `400 { code: "PII_DETECTED" }` et **log d'alerte critique** côté Django (sans logger la valeur détectée elle-même, juste le nom du champ suspect).
- **`pipeline.py` (`SummaryPipeline`)** : classe unique qui exécute dans l'ordre : `validate() → preprocess() → guard_pii() → build_prompt() → call_llm() → validate_output() → format_response()`. C'est la seule classe appelée par la vue — les vues DRF restent minces (pas de logique métier dans `views.py`).
- **`llm/base.py`** : interface abstraite :
  - `BaseLLMProvider.generate(system_prompt: str, user_prompt: str, *, response_format: Literal["json"]) -> LLMResponse`
  - `LLMResponse { content: str, raw_json: dict | None, tokens_prompt: int, tokens_completion: int, latency_ms: int, model: str }`
  - Chaque provider concret implémente `generate()` et lève exclusivement des exceptions du module `llm/exceptions.py` (jamais l'exception native du SDK du fournisseur — ça fuiterait un détail d'implémentation vers le pipeline).
- **`llm/factory.py`** : `LLMProviderFactory.create() -> BaseLLMProvider`, lit `settings.LLM_PROVIDER`, lève `ImproperlyConfigured` si la valeur ne correspond à aucun provider enregistré. **Aucun autre fichier du projet n'instancie un provider directement.**

---

## 5. Comment Laravel récupère toutes les données du dossier patient

`MedicalHistoryAggregator::load(int $patientId): Patient` exécute :

```
Patient::with([
    'Appointment' => fn ($q) => $q->where('status', '!=', 'Annulé')->orderBy('appointment_date'),
    'Appointment.caseDescription',
    'Appointment.compteRendus',        // fonctionnel grâce à la correction du §0
    'Appointment.analyses',
    'Appointment.medicaments',
    'certificats',
    'documents',
])->findOrFail($patientId);
```

Points d'attention explicites pour l'implémentation :
- Utiliser exactement les noms de relations existants dans les Models (`Appointment` avec majuscule sur `Patient`, `certificats` et non `certificates`, `compteRendus`, `caseDescription`) — ne pas les renommer, ne pas ajouter de nouvelles relations à ce stade (hors périmètre validé avec l'utilisateur).
- Ne **pas** charger `patient_documents` en contenu (juste les métadonnées disponibles via `documents`) — le contenu binaire n'entre jamais dans le pipeline IA (cf. limitation identifiée dans l'analyse précédente).
- Si `findOrFail` échoue → laisser l'exception `ModelNotFoundException` remonter, le Controller la traduit en `404`.

---

## 6. Construction du dossier médical avant anonymisation (`MedicalHistoryPreprocessor`)

Entrée : le `Patient` Eloquent chargé. Sortie : un tableau PHP (pas encore JSON anonymisé) avec cette forme intermédiaire :

```
[
  'patient' => Patient (référence, utilisée uniquement pour l'anonymiseur),
  'age' => int,
  'consultations' => [
      [
        'appointment' => Appointment,
        'vitals' => [...] | null,
        'bmi' => float | null,
        'prescriptions' => [...],      // dédupliquées/groupées
        'analyses_requested' => [...],
        'reports' => [...],            // depuis compteRendus
      ],
      ...
  ], // triées chronologiquement croissant
]
```

Règles de prétraitement à implémenter :
1. **Filtrer** les `Appointment` avec `status === 'Annulé'`.
2. **Trier** par `appointment_date` croissant (le LLM reçoit une chronologie, pas une liste arbitraire).
3. **Dédupliquer/regrouper les médicaments** : si le même `Medicament.name` + `dosage` apparaît sur des consultations consécutives, le fusionner en une seule entrée avec une période `{from, to}` plutôt que de le répéter.
4. **Calculer l'IMC** depuis `case_description.weight` et `case_description.tall` si les deux sont présents (sinon `null`, ne jamais halluciner une valeur).
5. **Résoudre `medical_acts` et `custom_measures_values`** (actuellement des JSON de codes/valeurs bruts) contre le référentiel du cabinet (table settings) pour obtenir des libellés lisibles. Si la résolution échoue (code inconnu), garder la valeur brute plutôt que de la faire disparaître silencieusement.
6. **Exclure les champs vides** (`null`, `""`, tableaux vides) du tableau final — ne pas envoyer de bruit au LLM.

Cette classe ne doit dépendre d'aucune connexion réseau ni service externe — elle doit être testable unitairement avec un `Patient` factory/seedé.

---

## 7. Anonymisation (`PatientAnonymizer`) — format JSON exact envoyé à Django

### Règles d'anonymisation

| Champ source (`Patient`) | Action |
|---|---|
| `ID_patient` | Remplacé par `patient_ref` = premiers 16 caractères de `hash_hmac('sha256', ID_patient . ':' . config('app.key'), $salt)` — non réversible sans la clé applicative, jamais stocké côté Django |
| `first_name`, `last_name` | Supprimés |
| `CIN`, `guardian_cin`, `guardian_relation` | Supprimés |
| `phone_num`, `email` | Supprimés |
| `mutuelle` | Supprimé (donnée administrative, non clinique) |
| `birth_day` | Remplacé par `age` (calculé, entier) |
| `gender`, `blood_type`, `allergies`, `chronic_conditions`, `DDR` | Conservés (cliniquement pertinents) — `DDR` transformé en `weeks_since_last_period` (dérivé) plutôt que la date brute |
| `notes` (patient) | Conservé mais passé dans un filtre `strip_pii_patterns()` (regex email/téléphone/CIN, au cas où un champ libre contiendrait une PII saisie par erreur par le médecin) |
| Toutes les `created_at`/`updated_at` DB | Supprimées (uniquement les dates cliniques métier sont conservées : `appointment_date`, `start_date`/`end_date` certificats) |
| `PatientDocument.file_path` | Jamais inclus |
| Nom du médecin (`User`) | Jamais inclus |

### Schéma JSON exact — requête `POST /api/v1/summarize/`

```json
{
  "request_id": "5c2e2e2e-....-....",
  "options": {
    "language": "fr",
    "detail_level": "medium"
  },
  "patient": {
    "patient_ref": "a1b2c3d4e5f60718",
    "age": 34,
    "gender": "Female",
    "blood_type": "O+",
    "allergies": ["Pénicilline"],
    "chronic_conditions": ["Diabète type 2", "HTA"],
    "notes": null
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
        "pulse": 88
      },
      "clinical_notes": "Douleur pharyngée, fièvre depuis 2 jours",
      "medical_acts": ["Prélèvement gorge"],
      "prescriptions": [
        { "name": "Amoxicilline", "dosage": "500mg", "frequency": "3x/jour", "duration": "7 jours" }
      ],
      "analyses_requested": [
        { "type": "TDR angine", "department": "Analyse" }
      ],
      "reports": [
        { "type": "Compte-rendu labo", "description": "TDR positif à streptocoque A" }
      ]
    }
  ]
}
```

**Champs interdits** (le `pii_guard` Django doit rejeter la requête si l'une de ces clés apparaît, à n'importe quel niveau de profondeur) : `first_name`, `last_name`, `CIN`, `guardian_cin`, `phone_num`, `email`, `file_path`, `ID_patient` (l'identifiant brut non haché), `mutuelle`.

---

## 8. Schéma JSON exact — réponse Django → Laravel

### Succès (`200 OK`)

```json
{
  "request_id": "5c2e2e2e-....-....",
  "status": "success",
  "summary": {
    "overview": "Patiente de 34 ans suivie pour diabète type 2 et HTA...",
    "key_points": [
      "Épisode d'angine bactérienne traité par Amoxicilline (mai 2026)",
      "Suivi régulier de la tension artérielle"
    ],
    "chronic_conditions_reviewed": ["Diabète type 2", "HTA"],
    "attention_flags": [
      "Aucun contrôle de la glycémie enregistré depuis 6 mois"
    ],
    "recommended_followup": "Contrôle glycémique à programmer",
    "timeline_highlights": [
      { "date": "2026-05-10", "event": "Angine bactérienne traitée" }
    ]
  },
  "meta": {
    "provider": "openai",
    "model": "gpt-4o-mini",
    "tokens_prompt": 812,
    "tokens_completion": 240,
    "latency_ms": 2140,
    "generated_at": "2026-07-14T21:32:10Z"
  },
  "disclaimer": "Résumé généré par intelligence artificielle à titre d'aide à la décision. À valider systématiquement par un professionnel de santé avant toute décision clinique."
}
```

### Erreur (enveloppe uniforme, tous codes 4xx/5xx)

```json
{
  "request_id": "5c2e2e2e-....-....",
  "status": "error",
  "error": {
    "code": "LLM_TIMEOUT",
    "message": "Le fournisseur IA n'a pas répondu dans le délai imparti."
  }
}
```

Table des codes d'erreur normalisés (Django doit **toujours** retourner l'un de ces codes, jamais une trace Python brute) :

| Code | HTTP | Signification |
|---|---|---|
| `INVALID_PAYLOAD` | 400 | Échec de validation du serializer DRF |
| `PII_DETECTED` | 400 | Le garde-fou PII a détecté une donnée personnelle résiduelle |
| `UNAUTHORIZED` | 401 | Clé API absente/invalide |
| `RATE_LIMITED` | 429 | Throttling DRF déclenché |
| `PROVIDER_TIMEOUT` | 504 | Le fournisseur LLM n'a pas répondu à temps |
| `PROVIDER_ERROR` | 502 | Le fournisseur LLM a renvoyé une erreur (quota, 5xx, clé invalide) |
| `INVALID_LLM_OUTPUT` | 502 | La sortie du LLM ne respecte pas le schéma même après retry |
| `INTERNAL_ERROR` | 500 | Erreur non anticipée (bug) |

---

## 9. Endpoints

### Django (`patient-summary-ai`)

| Méthode | Route | Auth | Rôle |
|---|---|---|---|
| `POST` | `/api/v1/summarize/` | `X-API-Key` obligatoire | Exécute le pipeline complet, retourne le résumé structuré |
| `GET` | `/api/v1/health/` | Aucune (interne, à ne pas exposer publiquement) | Liveness/readiness — vérifie que le provider LLM configuré est joignable |

### Laravel (`Backend/MediAssist`, préfixe `/api`, middleware `auth:sanctum`)

| Méthode | Route | Rôle |
|---|---|---|
| `POST` | `/patients/{id}/summary` | Déclenche la génération (ou retourne le cache si `input_hash` inchangé et `force` absent) |
| `GET` | `/patients/{id}/summary` | Retourne le dernier résumé persisté, sans appeler Django |
| `DELETE` | `/patients/{id}/summary` | Supprime l'historique de résumés du patient (RGPD / droit à l'oubli) |

`GeneratePatientSummaryRequest` valide :
- `id` (route) : entier, doit exister dans `patients.ID_patient` (règle `exists:patients,ID_patient`)
- `force` (body, optionnel) : booléen
- `language` (body, optionnel) : `in:fr,en` (whitelist stricte, jamais de valeur libre transmise à Django)

---

## 10. Architecture multi-fournisseur LLM (interchangeable sans toucher au pipeline)

```
BaseLLMProvider (ABC)
 ├── OpenAIProvider     (OPENAI_API_KEY, OPENAI_MODEL, JSON mode natif)
 ├── GeminiProvider     (GEMINI_API_KEY, GEMINI_MODEL, JSON mode natif)
 ├── GroqProvider       (GROQ_API_KEY, GROQ_MODEL, JSON mode via prompt strict)
 └── OllamaProvider     (OLLAMA_BASE_URL, OLLAMA_MODEL, local, JSON via prompt strict)
```

Règles :
- `LLMProviderFactory.create()` est le **seul** point d'instanciation. `pipeline.py` appelle `factory.create()`, jamais `OpenAIProvider()` directement.
- Le choix du provider est **100% piloté par variable d'environnement** (`LLM_PROVIDER=openai|gemini|groq|ollama`), jamais par un paramètre venant du client Laravel (empêche un appelant de forcer un provider coûteux ou non autorisé).
- Chaque provider a sa config isolée dans `config/settings/base.py`, lue via variables d'environnement uniquement — **aucune clé API en dur, nulle part, jamais** (y compris dans les tests : utiliser des clés factices `sk-test-...` injectées via `.env.test`).
- Tous les providers doivent exposer la même signature `generate()` et les mêmes exceptions (`ProviderTimeoutError`, `ProviderAPIError`, `ProviderAuthError`) — le reste du pipeline ne sait jamais quel provider tourne en dessous.
- Pour le développement local sans coût, `OllamaProvider` doit être le provider par défaut (`LLM_PROVIDER=ollama` dans `.env.example`).

---

## 11. Cache

Deux niveaux, avec des objectifs différents :

1. **Cache métier (principal) — table `patient_summaries`.** Avant tout appel à Django, `PatientSummaryService` calcule `input_hash` (sha256 du JSON anonymisé canonicalisé — clés triées, pas d'espaces). Si une ligne `patient_summaries` existe déjà pour ce `ID_patient` avec le même `input_hash` et `status = completed`, elle est retournée directement, **aucun appel LLM n'est fait**. Ce hash change automatiquement dès qu'une nouvelle consultation/prescription/analyse est ajoutée, donc le cache s'invalide naturellement avec l'évolution du dossier — pas besoin de TTL arbitraire.
2. **Cache technique (secondaire, optionnel, Django).** `Cache::remember` (Redis) sur le payload haché uniquement pour absorber les doubles-clics/doubles-soumissions accidentelles côté client, TTL court (30-60s). Ne remplace pas le cache métier ci-dessus.

Migration `patient_summaries` — colonnes :

```
id                  bigIncrements
ID_patient          FK -> patients.ID_patient, cascade on delete
input_hash          string(64), index
status              enum('pending','completed','failed') default 'pending'
summary_json         json nullable
provider            string nullable
model_name           string nullable
tokens_prompt         integer nullable
tokens_completion     integer nullable
latency_ms            integer nullable
error_code            string nullable
error_message         text nullable
generated_by          FK -> users.id, nullable
requested_at           timestamp
completed_at            timestamp nullable
timestamps
```

Index composé recommandé : `(ID_patient, input_hash, status)` pour accélérer la recherche de cache.

---

## 12. Gestion des erreurs

### Côté Laravel (`DjangoSummaryClient`)

- `Http::timeout(25)->connectTimeout(5)` — timeouts explicites, jamais de valeur par défaut implicite.
- Retry automatique **uniquement** sur timeout réseau ou `5xx` (`PROVIDER_TIMEOUT`, `INTERNAL_ERROR`) — 2 tentatives max, backoff `200ms` puis `600ms`. **Jamais** de retry sur `4xx` (payload invalide = ne se corrigera pas tout seul).
- Circuit breaker simple : si 3 échecs consécutifs sur une fenêtre de 60s, poser un flag `Cache::put('django_ai_circuit_open', true, now()->addSeconds(30))` — pendant cette fenêtre, retourner immédiatement `SummaryServiceUnavailableException` sans re-tenter d'appeler Django (évite de marteler un service déjà en difficulté).
- Toute exception réseau/HTTP est traduite en une des trois exceptions métier (§3) avant de remonter au Controller — le Controller ne doit jamais manipuler une exception Guzzle brute.
- Le Controller traduit ces exceptions en réponses HTTP propres pour React : `503` (service indisponible) ou `422` (dossier patient incomplet), avec un message utilisateur générique, **jamais** la stack trace ni le detail de l'erreur amont.

### Côté Django

- Toute exception non gérée est interceptée par un `exception_handler` DRF custom qui la transforme systématiquement en l'enveloppe d'erreur uniforme (§8) — ne jamais laisser fuiter une trace Python/Django debug en production (`DEBUG=False` obligatoire, `ALLOWED_HOSTS` restreint).
- Timeout d'appel au LLM configurable (`LLM_TIMEOUT_SECONDS`, défaut 20s) — dépassement → `ProviderTimeoutError` → `504 PROVIDER_TIMEOUT`.
- Sortie LLM invalide → 1 retry avec prompt correctif → si toujours invalide, `502 INVALID_LLM_OUTPUT` (ne jamais renvoyer un JSON partiellement halluciné/corrompu à Laravel).

---

## 13. Sécurité — checklist OWASP appliquée

| Exigence utilisateur | Où c'est implémenté |
|---|---|
| Sanitize toutes les entrées | `GeneratePatientSummaryRequest` (Laravel, whitelist stricte des champs) + `AnonymizedPatientDossierSerializer` (Django, `fields=[...]` explicite, tailles/enums bornés) |
| Rate limiting sur chaque endpoint | Laravel : `RateLimiter::for('patient-summary', ...)` (ex. 5/min/utilisateur) sur les 3 routes. Django : `ScopedRateThrottle` (`summarize: 10/min` par clé API) sur `/summarize/` |
| Pas de clé API en dur | Toutes les clés (LLM, `SERVICE_API_KEY`, `DJANGO_AI_API_KEY`) uniquement via `.env` / variables d'environnement, jamais commit (ajouter `.env` aux `.gitignore` des deux projets, fournir `.env.example` sans valeurs réelles) |
| Requêtes paramétrées | Eloquent/Query Builder exclusivement dans `MedicalHistoryAggregator` — aucune requête SQL brute concaténée |
| Validation double (Laravel + Django) | Laravel valide avant envoi (types, existence patient) ; Django revalide indépendamment (serializer + `pii_guard`) — ne jamais faire confiance à l'appelant même interne |
| HTTPS + clé API entre Laravel et Django | nginx en frontal du service Django (TLS terminé là, cf. `nginx/` déjà présent dans le repo) + header `X-API-Key` vérifié par `HasValidServiceApiKey` (comparaison à temps constant) |
| Logs sans données médicales sensibles | `logging_utils.py` (Django) et un middleware de log Laravel dédié : logger uniquement `request_id`, `patient_ref` (haché), codes d'erreur, latence, tokens — **jamais** le contenu du JSON médical ni la réponse du LLM en clair dans les logs applicatifs standards (un log d'audit séparé, chiffré/à accès restreint, peut being envisagé plus tard mais est hors périmètre MVP) |
| Anonymisation avant LLM | §7 (Laravel) + `pii_guard.py` (Django, défense en profondeur) |

Points additionnels non listés explicitement par l'utilisateur mais couverts par cohérence OWASP :
- **A01 (Broken Access Control)** : route `/patients/{id}/summary` protégée par `auth:sanctum` + vérification que l'utilisateur a un rôle autorisé à consulter ce patient (réutiliser la policy d'autorisation existante du projet si elle existe pour `Patient`, sinon la signaler comme dépendance à vérifier avant l'étape 8 du plan d'implémentation).
- **A09 (Security Logging)** : toute détection `PII_DETECTED` doit déclencher un log de niveau `warning` côté Django ET un `ActivityLog` côté Laravel si l'anonymisation Laravel a laissé passer une PII (signal fort qu'il y a un bug dans `PatientAnonymizer` à corriger en urgence).
- **A05 (Security Misconfiguration)** : `DEBUG=False` et `ALLOWED_HOSTS` explicite en production Django, CORS restreint au domaine Laravel uniquement (pas de `CORS_ALLOW_ALL_ORIGINS`).

---

## 14. Logging & Monitoring

- **Corrélation** : `request_id` (UUID v4) généré côté Laravel dès la réception de la requête React, propagé dans le header `X-Request-Id` vers Django, réinjecté dans toutes les lignes de log des deux services et dans la réponse d'erreur. Permet de retracer une requête de bout en bout dans les deux systèmes de logs.
- **Laravel** : canal de log dédié `patient_summary` (nouveau canal dans `config/logging.php`), niveau `info` pour les générations réussies (patient_ref haché, latence, provider), niveau `error` pour les échecs (code d'erreur normalisé, jamais le payload).
- **Django** : `logging_utils.py` configure un `JSONFormatter` (logs structurés exploitables par un agrégateur) avec un filtre de redaction qui bloque activement toute clé ressemblant à une PII avant écriture (sécurité par défaut, même en cas d'erreur de code ailleurs).
- **Métriques à exposer** (via `GET /api/v1/health/` étendu, ou table `patient_summaries` agrégée côté Laravel) : taux de succès/échec, latence moyenne/p95, tokens consommés par jour (pour suivi de coût), nombre de `PII_DETECTED` (indicateur d'alerte qualité).
- **Audit métier** : chaque génération réussie crée une entrée `ActivityLog` (modèle déjà existant) — `action = 'ai_summary_generated'`, `subject_type = Patient::class`, `subject_id = ID_patient`, sans le contenu du résumé dans la description (juste "Résumé IA généré").

---

## 15. Tests à prévoir

### Laravel

| Type | Fichier | Couvre |
|---|---|---|
| Unitaire | `MedicalHistoryAggregatorTest` | Eager loading correct, exception si patient sans historique |
| Unitaire | `MedicalHistoryPreprocessorTest` | Tri chronologique, dédup médicaments, calcul IMC, exclusion RV annulés |
| Unitaire | `PatientAnonymizerTest` | Aucune PII résiduelle dans la sortie (assertion sur absence des clés interdites), `patient_ref` stable pour un même patient, différent entre deux patients |
| Unitaire | `PatientSummaryPayloadBuilderTest` | `input_hash` stable pour un payload identique, change si une consultation est ajoutée |
| Feature (Http::fake) | `DjangoSummaryClientTest` | Gestion des timeouts, retries sur 5xx uniquement, traduction en exceptions métier |
| Feature | `PatientSummaryControllerTest` | 200 (génération), 200 (cache hit sans appel Django), 404 (patient inexistant), 429 (rate limit), 503 (Django down), autorisation (403 si rôle non autorisé) |

### Django

| Type | Fichier | Couvre |
|---|---|---|
| Unitaire | `test_pii_guard.py` | Détecte chaque type de PII listé (nom, CIN, email, téléphone) à toute profondeur d'imbrication |
| Unitaire | `test_prompt_builder.py` | Prompt contient bien toutes les sections attendues, pas de troncature silencieuse |
| Unitaire | `test_response_validator.py` | Rejette un JSON hors schéma, accepte un JSON valide, déclenche le retry correctif une seule fois |
| Unitaire | `test_llm_factory.py` | Retourne la bonne classe selon `LLM_PROVIDER`, lève `ImproperlyConfigured` sur valeur inconnue |
| Unitaire (mock HTTP) | `test_providers.py` | Chaque provider gère timeout/erreur API/réponse malformée sans lever d'exception non catégorisée. **Aucun test n'appelle un vrai LLM** (mock systématique) |
| API (APIClient) | `test_views.py` | 401 sans clé API, 400 payload invalide, 400 PII détectée, 200 pipeline complet (LLM mocké), 429 throttling |

---

## 16. Plan d'implémentation — étapes

> Chaque étape doit être validée (tests verts + revue rapide) avant de passer à la suivante. Aucune étape ne doit anticiper une décision déjà prise dans ce document.

### Étape 0 — Prérequis (✅ fait)
- Correction de `Appointment::compteRendus()`.

### Étape 1 — Laravel : migration + modèle `PatientSummary`
- **Objectif** : disposer de la table de persistance/cache.
- **Fichiers** : `database/migrations/xxxx_create_patient_summaries_table.php`, `app/Models/PatientSummary.php`.
- **Prérequis** : Étape 0.
- **Critères de validation** : `php artisan migrate` passe sans erreur ; colonnes conformes au §11.
- **Tests** : test unitaire `PatientSummary belongsTo Patient` et `belongsTo User (generated_by)`.
- **Sécurité** : FK `ON DELETE CASCADE` sur `ID_patient` (pas de résumé orphelin après suppression patient).

### Étape 2 — Laravel : `MedicalHistoryAggregator`
- **Objectif** : chargement Eloquent complet et fiable du dossier patient.
- **Fichiers** : `app/Services/PatientSummary/MedicalHistoryAggregator.php`, `app/Exceptions/PatientSummary/IncompleteMedicalRecordException.php`.
- **Prérequis** : Étape 0 (relation `compteRendus` fonctionnelle).
- **Critères de validation** : requête unique bien eager-loadée (vérifier absence de N+1 via `DB::enableQueryLog()` en test).
- **Tests** : `MedicalHistoryAggregatorTest`.
- **Sécurité** : aucune donnée retournée à un appelant non autorisé — cette classe ne fait pas d'autorisation elle-même (déléguée au Controller), documenter cette limite dans le docblock.

### Étape 3 — Laravel : `MedicalHistoryPreprocessor`
- **Objectif** : transformer les données brutes en dossier structuré exploitable.
- **Fichiers** : `app/Services/PatientSummary/MedicalHistoryPreprocessor.php`.
- **Prérequis** : Étape 2.
- **Critères de validation** : règles du §6 toutes implémentées et testées individuellement.
- **Tests** : `MedicalHistoryPreprocessorTest` (jeux de données avec RV annulés, médicaments reconduits, vitals manquants).
- **Sécurité** : aucune (classe pure, pas d'E/S).

### Étape 4 — Laravel : `PatientAnonymizer`
- **Objectif** : garantir zéro PII dans le payload sortant.
- **Fichiers** : `app/Services/PatientSummary/PatientAnonymizer.php`.
- **Prérequis** : Étape 3.
- **Critères de validation** : sortie conforme au schéma §7 ; `patient_ref` déterministe et non réversible sans la clé applicative.
- **Tests** : `PatientAnonymizerTest` — test explicite qui `assertArrayNotHasKey` pour chaque champ interdit, sur tout le payload sérialisé.
- **Sécurité** : **point le plus critique du projet** — revue manuelle obligatoire de cette classe avant de continuer, ne pas se fier uniquement aux tests automatisés.

### Étape 5 — Laravel : `PatientSummaryPayloadBuilder`
- **Objectif** : orchestrer 2→3→4 et produire `{payload, input_hash}`.
- **Fichiers** : `app/Services/PatientSummary/PatientSummaryPayloadBuilder.php`.
- **Prérequis** : Étapes 2-4.
- **Critères de validation** : `input_hash` stable/déterministe (JSON canonique, clés triées).
- **Tests** : `PatientSummaryPayloadBuilderTest`.
- **Sécurité** : n/a.

### Étape 6 — Django : bootstrap projet + endpoint `/health/`
- **Objectif** : squelette Django + DRF fonctionnel, déployable, avec authentification API key.
- **Fichiers** : toute l'arborescence `Backend/patient-summary-ai/config/`, `summary/urls.py`, `summary/views.py` (HealthView uniquement), `summary/permissions.py`, `.env.example`, `requirements.txt`, `Dockerfile`.
- **Prérequis** : aucun côté Laravel (peut démarrer en parallèle après étape 0).
- **Critères de validation** : `GET /api/v1/health/` répond `200` en local ; `DEBUG=False` fonctionne aussi (pas de dépendance cachée au mode debug).
- **Tests** : `test_views.py` (health uniquement à ce stade).
- **Sécurité** : `SECRET_KEY` et `SERVICE_API_KEY` via env uniquement ; `ALLOWED_HOSTS` configuré ; CORS restreint.

### Étape 7 — Django : `AnonymizedPatientDossierSerializer` + `pii_guard`
- **Objectif** : validation stricte d'entrée + garde-fou PII.
- **Fichiers** : `summary/serializers.py`, `summary/validators/pii_guard.py`.
- **Prérequis** : Étape 6.
- **Critères de validation** : payload conforme au §7 accepté ; payload avec champ interdit rejeté avec `PII_DETECTED`.
- **Tests** : `test_pii_guard.py` (couvrir toutes les clés interdites listées §7).
- **Sécurité** : whitelist stricte des champs (pas de `fields = '__all__'`), tailles de listes bornées (anti-DoS payload).

### Étape 8 — Django : couche LLM (`base.py`, `factory.py`, `OllamaProvider` en premier)
- **Objectif** : abstraction fournisseur + un premier provider fonctionnel pour développement local sans coût.
- **Fichiers** : `summary/llm/base.py`, `summary/llm/factory.py`, `summary/llm/exceptions.py`, `summary/llm/providers/ollama_provider.py`.
- **Prérequis** : Étape 6.
- **Critères de validation** : `LLMProviderFactory.create()` avec `LLM_PROVIDER=ollama` retourne une instance fonctionnelle contre une instance Ollama locale.
- **Tests** : `test_llm_factory.py`, `test_providers.py` (Ollama mocké).
- **Sécurité** : timeout obligatoire sur l'appel HTTP au LLM (`LLM_TIMEOUT_SECONDS`).

### Étape 9 — Django : `PromptBuilder` + `MedicalSummarySchema` (Pydantic) + `response_validator`
- **Objectif** : transformer le JSON patient en prompt, valider strictement la sortie LLM.
- **Fichiers** : `summary/services/prompt_builder.py`, `summary/schemas.py`, `summary/services/response_validator.py`.
- **Prérequis** : Étape 7 (forme des données d'entrée connue).
- **Critères de validation** : prompt généré contient toutes les sections attendues ; un JSON de test conforme au schéma §8 passe la validation, un JSON malformé est rejeté puis déclenche le retry unique.
- **Tests** : `test_prompt_builder.py`, `test_response_validator.py`.
- **Sécurité** : le prompt système doit explicitement interdire au LLM d'inventer des informations non présentes dans les données fournies (instruction anti-hallucination).

### Étape 10 — Django : `SummaryPipeline` + `SummarizeView`
- **Objectif** : assembler toutes les briques précédentes dans l'endpoint principal.
- **Fichiers** : `summary/services/pipeline.py`, `summary/views.py` (ajout `SummarizeView`), `summary/throttling.py`, `summary/urls.py` (ajout route).
- **Prérequis** : Étapes 7, 8, 9.
- **Critères de validation** : `POST /api/v1/summarize/` avec un payload valide et `LLM_PROVIDER=ollama` retourne une réponse conforme au §8.
- **Tests** : `test_views.py` (cas complet, LLM mocké dans les tests automatisés — un test manuel avec un vrai Ollama local est fait une fois, pas en CI).
- **Sécurité** : `ScopedRateThrottle` actif, exception handler DRF custom actif (pas de trace Python en réponse).

### Étape 11 — Laravel : `DjangoSummaryClient`
- **Objectif** : client HTTP robuste vers Django.
- **Fichiers** : `app/Services/PatientSummary/DjangoSummaryClient.php`, `app/Exceptions/PatientSummary/SummaryServiceUnavailableException.php`, `app/Exceptions/PatientSummary/InvalidSummaryResponseException.php`, `config/services.php` (bloc `django_ai`).
- **Prérequis** : Étape 10 fonctionnelle (endpoint réel à appeler), Étape 5 côté Laravel.
- **Critères de validation** : appel réussi bout-en-bout contre le Django local ; gestion retry/circuit breaker vérifiée avec `Http::fake()`.
- **Tests** : `DjangoSummaryClientTest`.
- **Sécurité** : clé API et URL uniquement via `.env`/`config/services.php`, jamais en dur ; timeout et connect_timeout explicites.

### Étape 12 — Laravel : `PatientSummaryService` + persistance + cache
- **Objectif** : orchestration complète, logique de cache par `input_hash`, écriture `ActivityLog`.
- **Fichiers** : `app/Services/PatientSummary/PatientSummaryService.php`.
- **Prérequis** : Étapes 1, 5, 11.
- **Critères de validation** : deuxième appel avec dossier inchangé ne déclenche aucun appel réseau vers Django (vérifiable via `Http::fake()->assertNothingSent()` sur le deuxième appel).
- **Tests** : test d'intégration dédié cache-hit / cache-miss.
- **Sécurité** : écriture `ActivityLog` sans contenu médical dans la description.

### Étape 13 — Laravel : Controller, FormRequest, Resource, routes, rate limiting
- **Objectif** : exposer la feature à React.
- **Fichiers** : `app/Http/Controllers/PatientSummaryController.php`, `app/Http/Requests/GeneratePatientSummaryRequest.php`, `app/Http/Resources/PatientSummaryResource.php`, `routes/api.php`.
- **Prérequis** : Étape 12.
- **Critères de validation** : les 3 routes du §9 répondent conformément à la table de codes ; rate limiting vérifié (6e appel dans la minute → 429).
- **Tests** : `PatientSummaryControllerTest`.
- **Sécurité** : `auth:sanctum` + vérification d'autorisation sur le patient ciblé (voir note A01 §13) ; `GeneratePatientSummaryRequest` whitelist stricte.

### Étape 14 — Django : providers additionnels (OpenAI, Gemini, Groq)
- **Objectif** : compléter l'abstraction multi-fournisseur pour la production.
- **Fichiers** : `summary/llm/providers/openai_provider.py`, `gemini_provider.py`, `groq_provider.py`.
- **Prérequis** : Étape 8 (interface stabilisée).
- **Critères de validation** : chaque provider passe les mêmes tests contractuels que `OllamaProvider` (mêmes exceptions, même forme de `LLMResponse`) — écrire un test paramétré commun aux 4 providers si possible.
- **Tests** : extension de `test_providers.py`.
- **Sécurité** : chaque clé API dans une variable d'env distincte, jamais partagée entre providers.

### Étape 15 — Intégration finale + observabilité
- **Objectif** : bout-en-bout React → Laravel → Django → LLM → retour, avec logs corrélés.
- **Fichiers** : entrée `docker-compose.yml` pour `patient-summary-ai` (nouveau service, port 8002), config nginx si le service doit passer par le reverse proxy existant, canal de log Laravel `patient_summary` dans `config/logging.php`.
- **Prérequis** : Étapes 13 et 14.
- **Critères de validation** : test manuel complet depuis l'UI React ; `X-Request-Id` retrouvé dans les logs des deux services pour une même requête.
- **Tests** : test end-to-end manuel documenté (checklist), pas nécessairement automatisé à ce stade.
- **Sécurité** : revue finale de la checklist OWASP du §13 avant toute mise en production.

---

## 17. Ce que ce document ne couvre pas (explicitement hors périmètre)

- Le détail des composants React (bouton, panneau d'affichage) — à concevoir séparément une fois le backend stable, sur la base du contrat JSON du §8 (`PatientSummaryResource`).
- Les corrections des autres problèmes de conception identifiés précédemment (analyses sans champ résultat, `$fillable` incomplet sur `CaseDescription`, absence de soft deletes, normalisation des allergies) — traités dans une phase ultérieure, non prérequis pour ce microservice.
- Le mode asynchrone (file d'attente + polling, sur le modèle du `CT_JOBS` déjà utilisé dans `radiology-ai/main.py`) — à envisager seulement si la latence LLM synchrone devient un problème réel en production.
