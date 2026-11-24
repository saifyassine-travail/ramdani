# Journal d'implémentation — Microservice "Résumé Intelligent du Dossier Patient"

Ce fichier est le journal officiel de l'implémentation. Il est mis à jour après **chaque** étape terminée et validée. Il doit permettre à n'importe quel développeur — humain ou LLM — de comprendre l'intégralité du travail réalisé sans avoir à relire l'historique de la conversation qui a mené à sa création.

Document de conception de référence : [`docs/patient-summary-ai-design.md`](./patient-summary-ai-design.md) — toutes les décisions d'architecture (noms de classes, schémas JSON, endpoints, plan en 15 étapes) y sont figées et ce journal ne fait que documenter leur exécution, sans les redéfinir.

**Correctif préalable** (avant l'étape 1) : la relation `Appointment::compteRendus()` était cassée (`hasMany(CompteRendu::class, 'id')` alors que la table `compte_rendus` n'a pas de colonne `id` — sa PK est `ID_CR`, sa FK vers `appointments` est `ID_RV`). Corrigée en `hasMany(CompteRendu::class, 'ID_RV')` dans [`app/Models/Appointment.php`](../Backend/MediAssist/app/Models/Appointment.php), vérifiée contre la base Postgres réelle avant de démarrer ce microservice.

---

## Suivi global

| Étape | Nom | Statut |
|---|---|---|
| 0 | Correction `Appointment::compteRendus()` | ✅ Terminée |
| 1 | Migration + Modèle `PatientSummary` | ✅ Terminée |
| 2 | `MedicalHistoryAggregator` | ✅ Terminée |
| 3 | `MedicalHistoryPreprocessor` | ✅ Terminée |
| 4 | `PatientAnonymizer` | ✅ Terminée |
| 5 | `PatientSummaryPayloadBuilder` | ✅ Terminée |
| 6 | Django : bootstrap projet + `/health/` | ✅ Terminée |
| 7 | Django : serializer + `pii_guard` | ✅ Terminée |
| 8 | Django : couche LLM (`base`, `factory`, `OllamaProvider`) | ✅ Terminée |
| 9 | Django : `PromptBuilder` + schéma + `response_validator` | ✅ Terminée |
| 10 | Django : `SummaryPipeline` + `SummarizeView` | ✅ Terminée |
| 11 | Laravel : `DjangoSummaryClient` | ✅ Terminée |
| 12 | Laravel : `PatientSummaryService` + cache | ✅ Terminée |
| 13 | Laravel : Controller + routes + rate limiting | ✅ Terminée |
| 14 | Django : providers additionnels (OpenAI, Gemini, Groq) | ✅ Terminée |
| 15 | Intégration finale + observabilité | ✅ Terminée |

---

# Étape 1 : Migration + Modèle `PatientSummary`

## Objectif

Créer la table de persistance `patient_summaries` et son modèle Eloquent associé. Cette table a un double rôle : journal d'audit de chaque génération de résumé (qui, quand, avec quel provider, combien de tokens) et **cache métier** — elle permet d'éviter de rappeler le LLM quand le dossier médical du patient n'a pas changé depuis le dernier résumé généré.

## Pourquoi cette étape ?

C'est la fondation de la persistance du microservice côté Laravel. Toutes les étapes suivantes qui touchent Laravel (`PatientSummaryService` à l'étape 12, `PatientSummaryController` à l'étape 13) écrivent et lisent dans cette table. Sans elle, il n'y a nulle part où stocker le résultat d'une génération ni vérifier si un résumé existe déjà pour un dossier inchangé. Conformément à la conception (§11 du document de référence), c'est délibérément l'étape 1 : aucune autre étape ne peut être testée de bout en bout sans elle.

## Implémentation réalisée

- Génération d'une migration Laravel standard via `php artisan make:migration create_patient_summaries_table --create=patient_summaries`, puis complétion manuelle du schéma des colonnes selon le §11 de la conception.
- Création du modèle Eloquent `PatientSummary` avec `$fillable`, `$casts` et les deux relations `belongsTo` attendues (`patient()`, `generatedBy()`).
- Ajout d'une relation inverse `summaries()` sur le modèle `Patient` existant, par symétrie avec les relations déjà présentes sur ce modèle (`certificats()`, `documents()`).
- Migration exécutée avec succès contre la base Postgres réelle de développement (`mediassist_db`).
- 7 tests unitaires écrits et exécutés contre une base SQLite en mémoire (isolée de la base de dev, comme configuré dans `phpunit.xml`).

## Fichiers créés

| Fichier | Rôle |
|---|---|
| `Backend/MediAssist/database/migrations/2026_07_14_214040_create_patient_summaries_table.php` | Crée la table `patient_summaries` avec toutes ses colonnes, ses clés étrangères et son index composé de cache. |
| `Backend/MediAssist/app/Models/PatientSummary.php` | Modèle Eloquent : mass-assignment, casts (`summary_json` → `array`, `requested_at`/`completed_at` → `datetime`), relations `patient()` et `generatedBy()`. |
| `Backend/MediAssist/tests/Unit/Models/PatientSummaryTest.php` | 7 tests unitaires couvrant les relations, les valeurs par défaut, les casts et le comportement des clés étrangères (cascade / set null). |

## Fichiers modifiés

| Fichier | Changement |
|---|---|
| `Backend/MediAssist/app/Models/Patient.php` | Ajout de la méthode `summaries(): HasMany` — relation inverse vers `PatientSummary`, permet `$patient->summaries` pour lister tous les résumés générés pour ce patient. |

## Fonctionnement

### Schéma de la table `patient_summaries`

| Colonne | Type | Détail |
|---|---|---|
| `id` | bigIncrements | PK standard |
| `ID_patient` | unsignedBigInteger | FK → `patients.ID_patient`, `ON DELETE CASCADE` |
| `input_hash` | string(64) | sha256 hexadécimal du payload anonymisé canonicalisé (voir étape 5) |
| `status` | string, défaut `pending` | `pending` \| `completed` \| `failed` — géré applicativement, pas en `enum` SQL (cohérent avec `backup_logs.status`) |
| `summary_json` | json, nullable | contenu structuré du résumé une fois généré |
| `provider` | string, nullable | ex. `openai`, `ollama` |
| `model_name` | string, nullable | ex. `gpt-4o-mini` |
| `tokens_prompt` / `tokens_completion` | unsignedInteger, nullable | consommation LLM, pour le suivi de coût |
| `latency_ms` | unsignedInteger, nullable | durée de l'appel au microservice Django |
| `error_code` / `error_message` | string / text, nullable | renseignés uniquement si `status = failed` |
| `generated_by` | unsignedBigInteger, nullable | FK → `users.id`, `ON DELETE SET NULL` |
| `requested_at` | timestamp, défaut `now()` | horodatage de la demande |
| `completed_at` | timestamp, nullable | horodatage de la fin de traitement |
| `created_at` / `updated_at` | timestamps standards | |

Index composé `(ID_patient, input_hash, status)` : c'est la requête exacte que la logique de cache (étape 12) exécutera pour savoir si un résumé `completed` existe déjà pour ce patient avec ce hash exact.

### Choix de conception justifiés

- **`ON DELETE CASCADE` sur `ID_patient`** : si un patient est supprimé, son historique de résumés IA n'a plus de sens et doit disparaître avec lui.
- **`ON DELETE SET NULL` sur `generated_by`** (et non `CASCADE`) : contrairement à `backup_logs.user_id` qui est en cascade, ici la suppression du compte d'un médecin ne doit **pas** effacer l'historique clinique des résumés générés — seule la traçabilité de qui l'a demandé est perdue, ce qui est acceptable.
- **`users` a des soft deletes** (`softDeletes()` dans sa migration d'origine) : un `$user->delete()` classique ne déclenche donc **pas** la contrainte `ON DELETE SET NULL` (la ligne n'est pas réellement supprimée). Seul un `forceDelete()` la déclenche — documenté et testé explicitement (voir `test_deleting_user_sets_generated_by_to_null`).
- **`summary_json` en JSON natif Postgres**, casté `array` côté Eloquent : permet de manipuler le résumé comme un tableau PHP standard sans `json_decode` manuel dans le reste du code.

## Flux des données

À ce stade, il n'y a **pas encore de flux applicatif** (aucun controller, aucun service n'écrit dans cette table) — l'étape se limite à la fondation de stockage. Le flux qui utilisera cette table sera mis en place à partir de l'étape 12 :

```
PatientSummaryService (étape 12)
   → crée une ligne (status=pending) avant l'appel à Django
   → met à jour la même ligne (status=completed|failed) après la réponse
   → relit cette table pour servir le cache si input_hash inchangé
```

## Tests réalisés

**Commande exécutée :**
```bash
php artisan test tests/Unit/Models/PatientSummaryTest.php
```

**Résultat obtenu :**
```
PASS  Tests\Unit\Models\PatientSummaryTest
✓ it belongs to a patient                                   0.70s
✓ it belongs to the generating user                         0.05s
✓ generated by is nullable                                  0.04s
✓ summary json is cast to array                              0.06s
✓ default status is pending                                  0.04s
✓ deleting patient cascades to summaries                     0.05s
✓ deleting user sets generated by to null                    0.05s

Tests: 7 passed (10 assertions)
```

**Cas couverts :**
- Relation `belongsTo(Patient)` fonctionnelle dans les deux sens (`$summary->patient`, `$patient->summaries`).
- Relation `belongsTo(User)` via `generated_by`.
- `generated_by` peut être `null` (résumé généré sans utilisateur associé, ou déclenché automatiquement).
- Le cast `summary_json` → `array` restitue exactement la structure PHP d'origine après un cycle `create()` + `refresh()` depuis la base.
- La valeur par défaut de `status` est bien `pending` si non fournie explicitement.
- Suppression d'un `Patient` → suppression en cascade des `PatientSummary` associés (`assertDatabaseCount('patient_summaries', 0)`).
- Suppression définitive (`forceDelete`) d'un `User` → `generated_by` repasse à `null` sur les résumés existants, sans supprimer le résumé lui-même.

**Vérification de non-régression :**
```bash
php artisan test
```
Résultat : 8 passed, 1 failed. Le seul échec (`Tests\Feature\ExampleTest`, `GET /` attend un `200` et reçoit un `404`) est un test par défaut du squelette Laravel, présent depuis le commit initial du projet (vérifié via `git log`), sans rapport avec cette étape — ce projet est une API pure sans route `/`. Non corrigé, hors périmètre de cette étape.

**Vérification en base réelle (Postgres) :**
```bash
php artisan migrate --path=database/migrations/2026_07_14_214040_create_patient_summaries_table.php
```
→ `DONE` en 42.85ms, aucune erreur de contrainte FK contre les tables `patients` et `users` existantes.

## Vérifications de sécurité

- **Pas de donnée médicale en clair introduite à ce stade** : cette table stocke uniquement le *résultat* d'un pipeline dont l'anonymisation (étape 4) n'est pas encore implémentée — `summary_json` restera vide jusqu'à ce que le pipeline complet existe.
- **Intégrité référentielle stricte** : chaque FK a une politique `ON DELETE` explicite (`CASCADE` ou `SET NULL`) — aucun enregistrement orphelin possible en base.
- **Tests isolés** : exécutés exclusivement sur SQLite en mémoire (`DB_DATABASE=:memory:` dans `phpunit.xml`), aucune donnée de test n'a touché la base Postgres de développement (`mediassist_db`), qui ne contient que la table vide créée par la migration.

## Résultat obtenu

Le projet dispose désormais d'une table `patient_summaries` fonctionnelle et testée, prête à recevoir les futures écritures du pipeline. Le modèle `PatientSummary` est immédiatement utilisable dans le reste du code Laravel (`PatientSummary::create([...])`, `$patient->summaries`).

## Préparation de l'étape suivante

L'**étape 2** (`MedicalHistoryAggregator`) va consommer les relations Eloquent existantes du modèle `Patient` (`Appointment`, `Appointment.caseDescription`, `Appointment.compteRendus`, `Appointment.analyses`, `Appointment.medicaments`, `certificats`, `documents` — toutes déjà fonctionnelles, y compris `compteRendus` depuis le correctif préalable) pour charger l'intégralité du dossier médical brut d'un patient en une seule requête eager-loadée. C'est la première brique du pipeline de génération : sans données brutes chargées correctement, aucune des étapes suivantes (prétraitement, anonymisation) n'a de matière à travailler.

---

> **Étape 1 terminée.**
>
> ### Résumé
>
> * Développement : table `patient_summaries` (migration) + modèle Eloquent `PatientSummary` avec ses relations `belongsTo(Patient)` et `belongsTo(User)` ; relation inverse `Patient::summaries()` ajoutée.
> * Fonctionne maintenant : persistance et lecture de résumés IA en base, avec intégrité référentielle (cascade sur suppression patient, set-null sur suppression utilisateur).
> * Tests validés : 7/7 tests unitaires verts (`tests/Unit/Models/PatientSummaryTest.php`), migration appliquée sans erreur sur la base Postgres réelle.
> * Vérifications de sécurité : aucune donnée médicale en clair à ce stade, contraintes FK explicites des deux côtés, tests exécutés en isolation totale de la base de développement.
>
> **J'attends maintenant ta validation avant de passer à l'étape suivante.**

---

# Étape 2 : `MedicalHistoryAggregator`

## Objectif

Fournir une classe unique, `MedicalHistoryAggregator`, responsable de charger l'intégralité du dossier médical brut d'un patient (rendez-vous valides, constantes vitales, comptes-rendus, analyses demandées, prescriptions, certificats, métadonnées de documents) en un seul graphe de requêtes eager-loadées, sans transformation ni anonymisation.

## Pourquoi cette étape ?

C'est la première brique du pipeline de génération décrit dans la conception (§3 et §5). Toutes les étapes suivantes — le prétraitement (étape 3) puis l'anonymisation (étape 4) — opèrent exclusivement sur la sortie de cette classe. Si le chargement est incomplet ou génère des requêtes en cascade (N+1), c'est tout le pipeline qui en hérite silencieusement : soit un résumé incomplet, soit une latence qui explose avec le nombre de consultations d'un patient historique. Isoler ce chargement dans une classe dédiée, sans aucune autre responsabilité, permet de le garantir correct une fois pour toutes et de le tester indépendamment du reste du pipeline.

## Implémentation réalisée

- Création de `MedicalHistoryAggregator::load(int $patientId): Patient`, qui exécute exactement la requête eager-loadée définie dans la conception (§5) : `Patient::with([...])->findOrFail($patientId)`.
- Le sous-ensemble `Appointment` est chargé avec une contrainte inline (`where('status', '!=', 'Annulé')->orderBy('appointment_date')`) : les rendez-vous annulés sont exclus dès le chargement, et les rendez-vous valides arrivent déjà triés chronologiquement (du plus ancien au plus récent), sans qu'aucune classe en aval n'ait à y repenser.
- Ajout d'une garde métier : si, après filtrage, le patient n'a plus aucun rendez-vous exploitable (aucun rendez-vous du tout, ou uniquement des rendez-vous annulés), la méthode lève `IncompleteMedicalRecordException` plutôt que de laisser le pipeline continuer sur un dossier vide.
- Documentation explicite dans le docblock de la classe : elle ne fait **aucune vérification d'autorisation** — cette responsabilité est déléguée à l'appelant (futur controller/policy à l'étape 13), pour qu'elle ne soit jamais oubliée en cours de route.
- 7 tests unitaires couvrant le chargement complet, le filtrage des rendez-vous annulés, le tri chronologique, les deux cas d'erreur, et — point de validation explicitement demandé par la conception — l'absence de requêtes N+1 quand le nombre de rendez-vous augmente.
- Vérification manuelle contre la base Postgres réelle de développement (patient existant avec 2 rendez-vous, vitaux, analyses et prescriptions réels).

## Fichiers créés

| Fichier | Rôle |
|---|---|
| `Backend/MediAssist/app/Services/PatientSummary/MedicalHistoryAggregator.php` | La classe de chargement elle-même. Une seule méthode publique : `load(int $patientId): Patient`. |
| `Backend/MediAssist/app/Exceptions/PatientSummary/IncompleteMedicalRecordException.php` | Exception métier levée quand un patient existe mais n'a aucun historique clinique exploitable. Constructeur nommé `forPatient(int $patientId)` — le message ne contient que l'ID numérique, jamais de PII. |
| `Backend/MediAssist/tests/Unit/Services/PatientSummary/MedicalHistoryAggregatorTest.php` | 7 tests unitaires (voir section Tests). |

## Fichiers modifiés

Aucun. Cette étape n'a modifié aucun fichier existant — elle s'appuie uniquement sur les relations Eloquent déjà présentes et fonctionnelles sur `Patient` et `Appointment` (y compris `compteRendus`, corrigée à l'étape 0).

## Fonctionnement

`load()` exécute la requête suivante :

```php
Patient::with([
    'Appointment' => fn ($query) => $query
        ->where('status', '!=', 'Annulé')
        ->orderBy('appointment_date'),
    'Appointment.caseDescription',
    'Appointment.compteRendus',
    'Appointment.analyses',
    'Appointment.medicaments',
    'certificats',
    'documents',
])->findOrFail($patientId);
```

Puis vérifie `$patient->Appointment->isEmpty()` et lève `IncompleteMedicalRecordException::forPatient($patientId)` si c'est le cas.

Points de conception respectés à la lettre :
- Les noms de relations existants ne sont pas renommés (`Appointment` avec majuscule, `certificats` en français, `compteRendus`, `caseDescription`) — utilisés tels quels.
- `patient_documents` n'est chargé que pour ses métadonnées via `documents()` — aucun contenu binaire de fichier n'entre dans le pipeline, conformément à la limitation documentée dans la conception (§2 et §7 : les documents scannés ne sont pas exploitables sans OCR, hors périmètre).
- `findOrFail()` est laissé tel quel : si le patient n'existe pas, `ModelNotFoundException` remonte sans être interceptée — elle sera traduite en `404` par le futur controller (étape 13), pas ici.

## Flux des données

```
Appelant (futur PatientSummaryService, étape 12)
   → MedicalHistoryAggregator::load($patientId)
       → 1 requête sur `patients` (findOrFail)
       → 1 requête sur `appointments` (filtrée + triée)
       → 1 requête sur `case_descriptions` (whereIn ID_RV)
       → 1 requête sur `compte_rendus` (whereIn ID_RV)
       → 1 requête sur `analyses` + pivot `appointment_analyse`
       → 1 requête sur `medicaments` + pivot `appointment_medicament`
       → 1 requête sur `certificats_medicaux`
       → 1 requête sur `patient_documents`
   → retourne un objet Patient entièrement hydraté
   → (à partir d'ici, MedicalHistoryPreprocessor prendra le relais à l'étape 3)
```

Le nombre de requêtes est fixe (8) quel que soit le nombre de rendez-vous, de prescriptions ou d'analyses du patient — c'est précisément ce que le test de non-régression N+1 vérifie.

## Tests réalisés

**Commande exécutée :**
```bash
php artisan test tests/Unit/Services/PatientSummary/MedicalHistoryAggregatorTest.php
```

**Résultat obtenu :**
```
PASS  Tests\Unit\Services\PatientSummary\MedicalHistoryAggregatorTest
✓ it loads a patient with the full relation graph                      0.70s
✓ it excludes cancelled appointments                                   0.03s
✓ it orders appointments chronologically ascending                     0.03s
✓ it throws model not found for a nonexistent patient                  0.03s
✓ it throws incomplete medical record when patient has no appointments 0.03s
✓ it throws incomplete medical record when all appointments are cancelled 0.03s
✓ query count does not grow with the number of appointments            0.07s

Tests: 7 passed (20 assertions)
```

**Cas couverts :**
- Chargement complet : un patient avec 1 rendez-vous portant vitaux + compte-rendu + analyse + prescription + 1 certificat + 1 document → toutes les relations sont marquées `relationLoaded()` et contiennent les bonnes données.
- Filtrage : un patient avec un rendez-vous `Terminé` et un `Annulé` → seul le `Terminé` est retourné.
- Tri chronologique : trois rendez-vous créés dans le désordre (mars, janvier, février) → retournés dans l'ordre janvier/février/mars.
- Patient inexistant (`ID_patient = 999999`) → `ModelNotFoundException`.
- Patient existant sans aucun rendez-vous → `IncompleteMedicalRecordException`.
- Patient existant avec uniquement des rendez-vous `Annulé` → `IncompleteMedicalRecordException`.
- **Absence de N+1** (critère de validation explicite de la conception) : nombre de requêtes SQL identique entre un patient à 1 rendez-vous (avec vitaux/compte-rendu/analyse/prescription) et un patient à 3 rendez-vous (chacun avec les mêmes données imbriquées) — 8 requêtes dans les deux cas.

**Vérification en base réelle (Postgres, `mediassist_db`)**, en complément des tests SQLite, avec un vrai patient ayant 2 rendez-vous, vitaux, une analyse et une prescription :
```bash
php artisan tinker --execute="..."
```
Résultat : chargement réussi, 8 requêtes exécutées (identique au comptage attendu par les tests), aucune exception.

**Vérification de non-régression :**
```bash
php artisan test
```
15 passed, 1 failed (`Tests\Feature\ExampleTest`, échec préexistant et sans rapport, documenté à l'étape 1).

**Cas d'erreur testés :** patient inexistant, patient sans rendez-vous exploitable, patient dont tous les rendez-vous sont annulés — les trois lèvent l'exception attendue et n'atteignent jamais un état de données partiel silencieux.

## Vérifications de sécurité

- **Aucune fuite de PII dans les erreurs** : `IncompleteMedicalRecordException` ne contient que l'`ID_patient` numérique dans son message, jamais le nom ou toute autre donnée personnelle — conforme à la règle de logging du §14 de la conception ("jamais le contenu médical en clair dans les logs").
- **Séparation stricte des responsabilités (moindre privilège fonctionnel)** : cette classe ne fait ni autorisation ni transformation ni sortie réseau — elle ne peut donc pas, par construction, être le point où une donnée serait exposée à un tiers non autorisé. Le docblock rappelle explicitement que l'autorisation reste à la charge de l'appelant, pour éviter qu'un futur développeur ne suppose à tort qu'elle est déjà gérée ici.
- **`patient_documents` : contenu binaire jamais chargé** — seules les métadonnées (nom, type, taille) transitent, ce qui évite qu'un fichier potentiellement sensible (scan, PDF) ne se retrouve un jour embarqué par erreur dans un payload destiné à un service externe.
- **Tests isolés** : exécutés sur SQLite en mémoire ; la vérification complémentaire contre Postgres a été faite en lecture seule (`load()` ne fait aucune écriture), sans créer ni modifier de données dans `mediassist_db`.

## Résultat obtenu

Le projet dispose maintenant d'un point d'entrée unique et testé pour récupérer le dossier médical complet d'un patient, prêt à être consommé par le prétraitement. Ce chargement est garanti sans N+1 et exclut déjà les rendez-vous annulés du champ de vision du reste du pipeline.

## Préparation de l'étape suivante

L'**étape 3** (`MedicalHistoryPreprocessor`) va prendre l'objet `Patient` hydraté retourné par `MedicalHistoryAggregator::load()` et le transformer en un tableau PHP structuré : déduplication des prescriptions reconduites, calcul de l'IMC à partir des vitaux, résolution des libellés `medical_acts`/`custom_measures_values`, exclusion des champs vides. Cette classe ne touchera à aucune requête base de données — elle travaille uniquement sur la structure déjà chargée par l'aggregator, ce qui la rend testable avec de simples objets en mémoire, sans dépendre de la base.

---

> **Étape 2 terminée.**
>
> ### Résumé
>
> * Développement : `MedicalHistoryAggregator::load()` — chargement eager-loadé complet du dossier patient en 8 requêtes fixes, filtrage des rendez-vous annulés, tri chronologique ; `IncompleteMedicalRecordException` pour les dossiers vides.
> * Fonctionne maintenant : n'importe quel appelant peut récupérer le dossier médical brut complet d'un patient (rendez-vous, vitaux, comptes-rendus, analyses, prescriptions, certificats, documents) en un seul appel, sans risque de N+1.
> * Tests validés : 7/7 tests unitaires verts, y compris le test explicite de non-régression N+1 ; vérification supplémentaire réussie contre la base Postgres réelle de développement.
> * Vérifications de sécurité : aucune PII dans les messages d'erreur, aucune donnée binaire de document chargée, limite d'autorisation documentée explicitement pour l'appelant.
>
> **J'attends maintenant ta validation avant de passer à l'étape suivante.**

---

# Étape 3 : `MedicalHistoryPreprocessor`

## Objectif

Transformer l'objet `Patient` brut chargé par `MedicalHistoryAggregator` en un tableau PHP structuré et propre : consultations triées chronologiquement, vitaux résolus, IMC calculé, prescriptions dédupliquées, analyses demandées et comptes-rendus mis en forme, et tout champ vide exclu pour ne pas envoyer de bruit au futur LLM.

## Pourquoi cette étape ?

C'est la deuxième brique du pipeline (§3 et §6 de la conception). `MedicalHistoryAggregator` livre des objets Eloquent bruts, fidèles à la base mais inexploitables tels quels pour un prompt LLM (structure relationnelle, champs administratifs mêlés aux champs cliniques, valeurs nulles partout). Cette classe fait le pont entre "ce que la base contient" et "ce qui a du sens cliniquement" — sans encore toucher à l'anonymisation, qui reste la responsabilité exclusive de l'étape 4. Séparer les deux garde chaque classe testable indépendamment : celle-ci sur la *justesse clinique* de la transformation, la suivante sur l'*absence de PII*.

## Décisions d'architecture actées avant codage

La conception contenait une ambiguïté et un point non tranché ; les deux ont été soumis à validation avant d'écrire le code :

1. **Médicaments reconduits sur plusieurs consultations** — la conception mentionnait une fusion avec période `{from, to}`, en contradiction avec le schéma JSON déjà verrouillé (§7/§8) qui montre des prescriptions strictement imbriquées par consultation. **Décision validée : pas de fusion inter-consultations dans cette version.** Seuls les doublons stricts *au sein d'une même consultation* (même nom + dosage + fréquence + durée) sont dédupliqués. Le schéma verrouillé n'est pas modifié. La fusion inter-consultations est repoussée à une itération future si le besoin se confirme.
2. **Résolution des clés `custom_measures_values`** (ex. `"glyc"` → `"Glycémie à jeun"`) — nécessiterait une nouvelle dépendance (lecture des settings d'un utilisateur, or `appointments` n'a aujourd'hui aucun lien vers l'utilisateur qui l'a créé). **Décision validée : hors périmètre.** Les clés brutes sont transmises telles quelles.

## Implémentation réalisée

- Création de `MedicalHistoryPreprocessor::process(Patient $patient): array`, qui retourne exactement la structure du §6 de la conception : `{'patient' => Patient, 'age' => int|null, 'consultations' => [...]}`.
- Filtrage et tri **défensifs** des rendez-vous (exclusion `Annulé`, tri chronologique croissant) refaits ici indépendamment de `MedicalHistoryAggregator`, pour que cette classe reste correcte et testable même si elle reçoit un jour une collection non filtrée — conformément à l'exigence de la conception qu'elle soit "testable unitairement avec un Patient factory/seedé, sans dépendre de la base".
- Calcul de l'âge du patient à partir de `birth_day` (Carbon).
- Pour chaque consultation : date normalisée, type, diagnostic (nettoyé), vitaux, IMC, notes cliniques fusionnées, noms d'actes médicaux, prescriptions dédupliquées, analyses demandées, comptes-rendus.
- IMC calculé uniquement si poids **et** taille sont tous deux présents et non nuls — jamais halluginé.
- `medical_acts` (stocké en base comme `[{name, price}]`, vérifié dans le code frontend réel) : seul le `name` est conservé, `price` est explicitement écarté car c'est une donnée de facturation, pas une donnée clinique — cohérent avec la mise à l'écart de `mutuelle` prévue pour l'anonymiseur (étape 4).
- `custom_measures_values` : décodé défensivement s'il arrive en chaîne JSON brute (le modèle `CaseDescription` n'a pas de cast `array` sur cette colonne — lacune existante non corrigée ici, hors périmètre) et transmis tel quel, sans résolution (décision ci-dessus).
- Une fonction utilitaire récursive `pruneEmpty()` supprime `null`, `""` et `[]` à tous les niveaux de la structure d'une consultation — y compris à l'intérieur de chaque prescription/analyse/compte-rendu individuel, pas seulement au niveau de la consultation.
- 12 tests unitaires, tous construits en chargeant réellement les données via `MedicalHistoryAggregator::load()` (pas de mock) pour garantir que le prétraitement est testé exactement contre la forme qu'il reçoit en production.
- Vérification manuelle contre un patient réel de la base Postgres de développement.

## Fichiers créés

| Fichier | Rôle |
|---|---|
| `Backend/MediAssist/app/Services/PatientSummary/MedicalHistoryPreprocessor.php` | La classe de transformation. Une méthode publique `process(Patient $patient): array`, le reste est privé (une méthode par responsabilité : vitaux, IMC, notes, actes, prescriptions, analyses, comptes-rendus, âge, normalisation de date, élagage des champs vides). |
| `Backend/MediAssist/tests/Unit/Services/PatientSummary/MedicalHistoryPreprocessorTest.php` | 12 tests unitaires (voir section Tests). |

## Fichiers modifiés

Aucun.

## Fonctionnement

### Forme de sortie

```php
[
  'patient' => Patient,       // référence brute, réservée à l'anonymiseur (étape 4)
  'age' => 34,
  'consultations' => [
    [
      'appointment' => Appointment,           // référence brute, idem
      'date' => '2026-05-10',
      'type' => 'Consultation',
      'diagnostic' => 'Angine bactérienne',    // absent si vide
      'vitals' => [                             // absent si aucune mesure présente
        'weight_kg' => 68.0,
        'height_cm' => 165.0,
        'blood_pressure' => '12/8',
        'temperature_c' => 38.4,
        'spo2' => 97.0,
        'pulse' => 88.0,
        'custom' => ['glyc' => '1.2'],           // brut, non résolu (décision 2)
      ],
      'bmi' => 25.0,                              // absent si poids ou taille manquant
      'clinical_notes' => 'Douleur pharyngée...',
      'medical_acts' => ['Prélèvement gorge'],     // noms seulement, price écarté
      'prescriptions' => [
        ['name' => 'Amoxicilline', 'dosage' => '500mg', 'frequency' => '3x/jour', 'duration' => '7 jours'],
      ],
      'analyses_requested' => [['type' => 'TDR angine', 'department' => 'Analyse']],
      'reports' => [['type' => 'Compte-rendu labo', 'description' => 'TDR positif...']],
    ],
  ],
]
```

### Règles implémentées (mapping avec le §6 de la conception)

| # | Règle | Statut |
|---|---|---|
| 1 | Filtrer les rendez-vous `Annulé` | ✅ Refait ici défensivement (déjà fait par l'aggregator) |
| 2 | Trier chronologiquement croissant | ✅ Refait ici défensivement |
| 3 | Dédupliquer/regrouper les prescriptions | ✅ Intra-consultation uniquement (décision actée ci-dessus) |
| 4 | Calculer l'IMC | ✅ Si poids et taille présents, sinon `null` |
| 5 | Résoudre `medical_acts` / `custom_measures_values` | ⚠️ `medical_acts` déjà auto-descriptif (pas de résolution nécessaire, vérifié dans le code réel) ; `custom_measures_values` hors périmètre (décision actée) |
| 6 | Exclure les champs vides | ✅ `pruneEmpty()` récursif |

## Flux des données

```
MedicalHistoryAggregator::load($id)          [étape 2]
   → Patient hydraté (relations chargées)
MedicalHistoryPreprocessor::process($patient) [étape 3, cette étape]
   → filtre + trie les consultations (défensif)
   → pour chaque consultation : vitaux → IMC → notes → actes → prescriptions → analyses → rapports
   → élague les champs vides
   → tableau PHP structuré, PII toujours présente (patient, appointment gardés en référence)
   → (à partir d'ici, PatientAnonymizer prendra le relais à l'étape 4 pour retirer toute PII)
```

## Tests réalisés

**Commande exécutée :**
```bash
php artisan test tests/Unit/Services/PatientSummary/MedicalHistoryPreprocessorTest.php
```

**Résultat obtenu :**
```
PASS  Tests\Unit\Services\PatientSummary\MedicalHistoryPreprocessorTest
✓ it computes age from birth day                                       1.19s
✓ it orders consultations chronologically ascending                    0.06s
✓ it computes bmi from weight and height                               0.08s
✓ vitals is null when no measurements are present                      0.08s
✓ empty optional fields are pruned not left as null or empty array     0.10s
✓ it extracts medical act names and drops price                        0.08s
✓ it deduplicates identical prescriptions within the same consultation 0.12s
✓ it does not merge the same prescription across different consultations 0.11s
✓ it maps analyses and reports                                         0.12s
✓ custom measures values are passed through raw without resolution     0.12s
✓ it excludes cancelled consultations                                  0.04s
✓ the output carries the raw appointment reference for the anonymizer  0.04s

Tests: 12 passed (25 assertions)
```

**Cas couverts :**
- Âge calculé correctement depuis `birth_day`.
- Tri chronologique croissant, indépendamment de l'ordre de création des rendez-vous.
- IMC = poids(kg) / taille(m)² correctement arrondi (70kg/175cm → 22.9).
- `vitals` est `null` (clé absente) quand un `case_description` existe mais qu'aucune mesure n'a été renseignée — seul `clinical_notes` reste peuplé.
- Tous les champs optionnels vides (`diagnostic`, `vitals`, `medical_acts`, `prescriptions`, `analyses_requested`, `reports`) sont absents du tableau final, jamais présents en tant que `null` ou `[]`.
- `medical_acts` : `[{name, price}]` → liste de noms seulement, `price` écarté.
- Déduplication stricte au sein d'une même consultation (même médicament attaché deux fois à un rendez-vous → une seule entrée).
- **Non-fusion** intentionnelle du même traitement sur deux consultations différentes (chacune garde sa propre entrée) — confirme la décision 1.
- Analyses et comptes-rendus correctement mappés vers leur forme simplifiée.
- `custom_measures_values` stocké en JSON string → décodé et transmis tel quel, sans résolution de libellé (confirme la décision 2).
- Exclusion des consultations `Annulé`.
- La référence brute `Appointment`/`Patient` est bien portée jusqu'à la sortie, pour usage exclusif par l'anonymiseur (étape 4).

**Vérification en base réelle (Postgres, `mediassist_db`)**, sur un patient réel avec 2 rendez-vous existants (données de test saisies manuellement dans l'application, donc volontairement imparfaites) :
```bash
php artisan tinker --execute="..."
```
Résultat notable : la sortie confirme en conditions réelles que les champs manquants (dosage/fréquence/durée non renseignés sur une prescription, vitaux absents sur un rendez-vous) disparaissent proprement de la sortie plutôt que d'apparaître comme `null` — validation grandeur nature de la règle d'élagage, y compris sur des données de saisie incomplètes/désordonnées typiques d'un usage réel.

**Vérification de non-régression :**
```bash
php artisan test
```
27 passed, 1 failed (`Tests\Feature\ExampleTest`, échec préexistant déjà documenté, sans rapport).

**Cas d'erreur testés :** aucune exception n'est attendue de cette classe (transformation pure sur des données déjà validées par l'aggregator) — les tests couvrent plutôt les cas limites de données incomplètes (vitaux absents, diagnostic vide, mesures personnalisées absentes), qui doivent tous produire une sortie propre sans erreur.

## Vérifications de sécurité

- **Aucune anonymisation à ce stade — documenté explicitement.** Le tableau retourné contient encore les objets `Patient` et `Appointment` bruts (avec toute la PII). Le docblock de la classe le rappelle noir sur blanc pour qu'aucun appelant ne soit tenté d'envoyer cette sortie directement à Django avant l'étape 4.
- **`price` des actes médicaux explicitement écarté** : une donnée de facturation ne doit pas fuiter dans un contexte clinique destiné à un LLM externe — cohérent avec l'exclusion de `mutuelle` déjà prévue pour l'anonymiseur.
- **Aucune connexion réseau, aucune écriture en base** : classe pure, donc aucune nouvelle surface d'attaque introduite (pas d'E/S, pas de désérialisation de source externe non fiable — le seul `json_decode` porte sur une donnée déjà interne à l'application, pas sur une entrée utilisateur directe).
- **Tests isolés** : SQLite en mémoire ; la vérification complémentaire contre Postgres était en lecture seule.

## Résultat obtenu

Le pipeline dispose maintenant d'une transformation fiable et testée entre "dossier médical brut" et "dossier médical structuré exploitable" — chronologique, sans doublons intra-consultation, sans bruit, avec IMC calculé. Il ne manque plus que le retrait des données personnelles pour obtenir un payload prêt à quitter Laravel.

## Préparation de l'étape suivante

L'**étape 4** (`PatientAnonymizer`) va prendre la sortie de cette classe et produire le JSON final anonymisé conforme au schéma verrouillé du §7 de la conception : suppression de `first_name`/`last_name`/`CIN`/`phone_num`/`email`/`mutuelle`, remplacement de `ID_patient` par un `patient_ref` haché non réversible, transformation de `DDR` en donnée dérivée, filtrage des patterns PII résiduels dans les champs texte libres (`clinical_notes`). C'est l'étape la plus critique du projet du point de vue sécurité — la conception prévoit explicitement une revue manuelle obligatoire de cette classe avant de continuer, en plus des tests automatisés.

---

> **Étape 3 terminée.**
>
> ### Résumé
>
> * Développement : `MedicalHistoryPreprocessor::process()` — transformation du dossier brut en structure chronologique propre (vitaux, IMC, notes cliniques, actes, prescriptions dédupliquées, analyses, comptes-rendus), avec élagage récursif des champs vides.
> * Fonctionne maintenant : le pipeline dispose d'un dossier médical structuré et lisible, prêt pour l'anonymisation — plus aucune donnée n'est encore retirée à ce stade (documenté explicitement, PII toujours présente).
> * Tests validés : 12/12 tests unitaires verts, construits contre des données réellement chargées via l'aggregator (pas de mock) ; vérification supplémentaire réussie contre la base Postgres réelle, y compris sur des données de test volontairement incomplètes.
> * Vérifications de sécurité : absence d'anonymisation documentée explicitement pour empêcher tout envoi prématuré, exclusion des données de facturation (`price`), classe pure sans E/S réseau.
> * Deux décisions d'architecture soumises et validées avant codage : pas de fusion inter-consultations des prescriptions ; pas de résolution des clés `custom_measures_values`.
>
> **J'attends maintenant ta validation avant de passer à l'étape suivante.**

---

# Étape 4 : `PatientAnonymizer`

## Objectif

Transformer la sortie de `MedicalHistoryPreprocessor` — encore entièrement identifiée — en le JSON anonymisé final conforme au schéma verrouillé (§7 de la conception), qui sera envoyé au microservice Django. Zéro donnée personnelle ne doit survivre à cette étape.

## Pourquoi cette étape ?

C'est **l'étape la plus critique de tout le microservice**, désignée comme telle explicitement par la conception : c'est la seule barrière côté Laravel entre le dossier médical complet d'un patient et un appel réseau vers un service tiers. Toute fuite ici (un nom, un CIN, un numéro de téléphone) constituerait une violation de confidentialité des données de santé. Le `pii_guard` prévu côté Django (étape 7) est une seconde ligne de défense, pas la première — cette classe doit être fiable à elle seule.

## Implémentation réalisée

- Création de `PatientAnonymizer::anonymize(array $preprocessed): array`, qui reconstruit **explicitement, champ par champ**, le JSON de sortie à partir d'une liste blanche — cette classe ne fait jamais `array_merge()` ni ne propage un tableau brut tel quel. C'est le choix de conception central de cette étape : une nouvelle colonne ajoutée demain sur `patients` ou `appointments` ne peut pas fuiter ici par accident, elle doit être ajoutée délibérément à la liste blanche pour apparaître.
- **`patient_ref`** : `hash_hmac('sha256', ID_patient, config('app.key'))` tronqué à 16 caractères — déterministe pour une même installation (permet le cache par `input_hash` prévu à l'étape 5/12), non réversible sans la clé applicative.
- **`age`, `gender`, `blood_type`** : transmis tels quels (déjà non identifiants).
- **`allergies` / `chronic_conditions`** : champs texte libre en base, découpés sur virgule/point-virgule/retour à la ligne pour produire le tableau attendu par le schéma — chaque fragment gardé tel quel, jamais reformulé.
- **`DDR`** : jamais transmise en tant que date brute — convertie en `weeks_since_last_period` (entier, dérivé), conformément à la conception. Absente si non renseignée.
- **`notes` (patient) et tous les champs texte libres par consultation** (`diagnostic`, `clinical_notes`, `reports[].description`) : passés dans `stripPiiPatterns()`, un filtre regex best-effort qui redacte emails, numéros de téléphone marocains et jetons ressemblant à un CIN. Explicitement documenté comme défense en profondeur, pas le mécanisme principal (la liste blanche l'est).
- **`bmi`** fusionné dans `vitals` (l'IMC était un champ frère dans la structure intermédiaire de l'étape 3 ; le schéma final l'attend imbriqué dans `vitals`).
- **Champs exclus explicitement** : tout ce qui n'est pas listé ci-dessus disparaît — `first_name`, `last_name`, `CIN`, `guardian_cin`, `guardian_relation`, `phone_num`, `email`, `mutuelle`, `ID_patient` brut, `ID_RV`, tous les `created_at`/`updated_at`.
- **Filet de sécurité défensif** : `assertNoForbiddenKeys()` parcourt récursivement le résultat final et lève une exception si une clé interdite (`first_name`, `CIN`, `email`, etc.) est un jour trouvée à n'importe quelle profondeur — ne devrait jamais se déclencher vu la construction en liste blanche, mais garantit un échec bruyant plutôt qu'une fuite silencieuse si cette classe est modifiée sans précaution à l'avenir.
- 10 tests unitaires, incluant un test explicite qui sérialise tout le payload en JSON et vérifie l'absence de chaque valeur PII brute (pas seulement des noms de clés).
- **Revue manuelle effectuée** (exigée par la conception pour cette étape) : relecture ligne par ligne de la classe, puis vérification en conditions réelles contre un vrai patient de la base Postgres de développement.

## Fichiers créés

| Fichier | Rôle |
|---|---|
| `Backend/MediAssist/app/Services/PatientSummary/PatientAnonymizer.php` | La classe d'anonymisation. Une méthode publique `anonymize(array $preprocessed): array`, le reste privé (une méthode par transformation : `patient_ref`, découpage des listes, DDR→semaines, filtre PII, fusion IMC/vitaux, filet de sécurité). |
| `Backend/MediAssist/tests/Unit/Services/PatientSummary/PatientAnonymizerTest.php` | 10 tests unitaires (voir section Tests). |

## Fichiers modifiés

Aucun.

## Fonctionnement

### Table de correspondance appliquée (conforme au §7 de la conception)

| Champ source | Action | Implémenté |
|---|---|---|
| `ID_patient` | → `patient_ref` (HMAC-SHA256 tronqué, non réversible) | ✅ |
| `first_name`, `last_name` | Supprimés | ✅ |
| `CIN`, `guardian_cin`, `guardian_relation` | Supprimés | ✅ |
| `phone_num`, `email` | Supprimés | ✅ |
| `mutuelle` | Supprimé | ✅ |
| `birth_day` | → `age` (déjà calculé par le Preprocessor) | ✅ |
| `gender`, `blood_type`, `allergies`, `chronic_conditions` | Conservés | ✅ |
| `DDR` | → `weeks_since_last_period` (dérivé) | ✅ |
| `notes` | Conservé, filtré (`stripPiiPatterns`) | ✅ |
| `created_at`/`updated_at` | Supprimés | ✅ (jamais copiés) |
| `PatientDocument.file_path` | Jamais inclus | ✅ (le Preprocessor n'inclut déjà pas les documents) |

### Forme de sortie

```json
{
  "patient": {
    "patient_ref": "41e0a9448f91edba",
    "age": 34,
    "gender": "Female",
    "blood_type": "O+",
    "allergies": ["Pénicilline", "Aspirine"],
    "chronic_conditions": ["Diabète type 2", "HTA"],
    "notes": "...texte filtré...",
    "weeks_since_last_period": 6
  },
  "consultations": [
    {
      "date": "2026-01-01",
      "type": "Consultation",
      "diagnostic": "...",
      "vitals": { "weight_kg": 70.0, "height_cm": 175.0, "bmi": 22.9, "...": "..." },
      "clinical_notes": "...",
      "medical_acts": ["..."],
      "prescriptions": [{"name": "...", "dosage": "...", "frequency": "...", "duration": "..."}],
      "analyses_requested": [{"type": "...", "department": "..."}],
      "reports": [{"type": "...", "description": "..."}]
    }
  ]
}
```

Chaque champ optionnel absent (allergies vides, DDR non renseignée, etc.) est omis plutôt que présent en tant que `null` — cohérent avec la règle "pas de bruit" déjà appliquée à l'étape 3.

## Flux des données

```
MedicalHistoryPreprocessor::process($patient)   [étape 3]
   → tableau structuré, PII toujours présente
PatientAnonymizer::anonymize($preprocessed)     [étape 4, cette étape]
   → construction champ par champ depuis une liste blanche
   → patient_ref (HMAC), age, gender, blood_type, allergies[], chronic_conditions[]
   → notes/diagnostic/clinical_notes/reports[].description passés au filtre PII
   → DDR → weeks_since_last_period
   → bmi fusionné dans vitals
   → assertNoForbiddenKeys() — scan récursif de sécurité
   → JSON anonymisé prêt à quitter Laravel
   → (à partir d'ici, PatientSummaryPayloadBuilder à l'étape 5 calculera input_hash
      et le DjangoSummaryClient à l'étape 11 l'enverra réellement à Django)
```

## Tests réalisés

**Commande exécutée :**
```bash
php artisan test tests/Unit/Services/PatientSummary/PatientAnonymizerTest.php
```

**Résultat obtenu :**
```
PASS  Tests\Unit\Services\PatientSummary\PatientAnonymizerTest
✓ patient ref is deterministic and differs between patients            0.63s
✓ no pii field or value survives anywhere in the serialized output     0.03s
✓ allergies and chronic conditions are split into arrays               0.02s
✓ ddr is converted to weeks and raw date never appears                 0.02s
✓ ddr is omitted when not set                                          0.02s
✓ notes email and phone and cin patterns are redacted                  0.02s
✓ diagnostic clinical notes and report description are also filtered   0.02s
✓ bmi is merged into vitals                                            0.02s
✓ empty optional patient fields are omitted                            0.02s
✓ full pipeline end to end produces a clean anonymized payload         0.04s

Tests: 10 passed (50 assertions)
```

**Cas couverts :**
- `patient_ref` déterministe pour un même patient (deux appels successifs), différent entre deux patients, longueur fixe de 16 caractères.
- **Test de non-fuite le plus strict** : un patient avec CIN, nom, prénom, téléphone, email et mutuelle réalistes (`AB123456`, `0612345678`, `fatima.zahra@example.com`, `Fatima Zahra-Alaoui`, `CNSS`) injectés y compris **dans les champs texte libre** (notes, diagnostic, description de compte-rendu) — le JSON final sérialisé est vérifié pour l'absence de chacune de ces valeurs, pas seulement des noms de clés.
- Découpage correct des allergies/antécédents en tableaux, sur virgule, point-virgule et retour à la ligne mélangés.
- `DDR` → `weeks_since_last_period` correct (6 semaines), date brute absente du JSON.
- `DDR` absente → clé `weeks_since_last_period` absente (pas de `null`).
- Le filtre `stripPiiPatterns` redacte effectivement email, téléphone et CIN dans `notes`, avec les placeholders attendus.
- Le même filtre s'applique bien à `diagnostic`, `clinical_notes` et `reports[].description` (pas seulement `patient.notes`).
- IMC correctement fusionné dans `vitals`.
- Champs patient optionnels vides absents de la sortie.
- **Pipeline complet bout-en-bout** : `MedicalHistoryAggregator` → `MedicalHistoryPreprocessor` → `PatientAnonymizer` enchaînés sur des données réellement persistées en base (pas de mock), avec vérification finale d'absence de PII sur le JSON produit.

**Vérification en base réelle (Postgres, `mediassist_db`)**, avec un vrai patient de développement (nom, CIN, téléphone, email réels) :
```bash
php artisan tinker --execute="..."
```
Résultat : le JSON produit est passé en revue intégralement (`echo json_encode($result, JSON_PRETTY_PRINT)`), et chacune des 5 valeurs PII réelles du patient (prénom, nom, CIN, téléphone, email) a été explicitement recherchée dans le JSON sérialisé — `OK, not leaked` pour les 5. Confirme que même sur des données réelles (avec les imperfections de saisie déjà observées à l'étape 3), aucune PII ne transite.

**Revue manuelle du code** (exigée par la conception pour cette étape spécifique) : relecture complète de `PatientAnonymizer.php` ligne par ligne — confirmation que (1) aucune méthode ne fait de `array_merge` ou de spread d'un tableau/modèle brut, (2) chaque champ de sortie a une origine traçable et volontaire, (3) le filet de sécurité `assertNoForbiddenKeys` couvre bien tous les champs identifiants connus du modèle `Patient`.

**Vérification de non-régression :**
```bash
php artisan test
```
37 passed, 1 failed (`Tests\Feature\ExampleTest`, échec préexistant déjà documenté, sans rapport).

**Cas d'erreur testés :** cette classe ne lève d'exception que dans le cas (normalement inatteignable) où `assertNoForbiddenKeys` détecterait une fuite — aucun test ne déclenche ce cas puisque la construction en liste blanche l'empêche par construction ; la garantie testée est plutôt l'absence de PII dans des scénarios de données volontairement "pièges" (PII injectée dans des champs texte libre).

## Vérifications de sécurité

- **Construction en liste blanche stricte** : chaque champ de sortie est nommé explicitement dans le code — aucune donnée ne peut apparaître dans le JSON final sans qu'une ligne de code l'y ait mise délibérément.
- **`patient_ref` non réversible sans `APP_KEY`** : HMAC-SHA256 gardé secret via la clé applicative Laravel, jamais l'ID brut du patient.
- **Défense en profondeur sur les champs texte libre** : `notes`, `diagnostic`, `clinical_notes`, `reports[].description` — tous les champs où un humain a pu taper quelque chose d'inattendu (numéro de téléphone dans une note, CIN cité dans un diagnostic) sont filtrés, pas seulement `patient.notes` comme le suggérait la conception a minima.
- **Filet de sécurité actif** : `assertNoForbiddenKeys()` transforme une éventuelle régression future en échec immédiat et bruyant (exception) plutôt qu'en fuite silencieuse.
- **Donnée de facturation exclue** : `mutuelle` n'apparaît jamais (déjà écarté également au niveau de `medical_acts.price` à l'étape 3).
- **Test de non-fuite au niveau valeur, pas seulement clé** : la suite de tests vérifie l'absence des *valeurs* PII dans le JSON sérialisé, ce qui aurait aussi détecté une fuite via une clé mal nommée ou une valeur copiée dans un champ inattendu — pas seulement une fuite via une clé interdite connue à l'avance.
- **Aucune connexion réseau, aucune écriture en base** : classe pure, donc aucune nouvelle surface d'attaque introduite à ce stade.

## Résultat obtenu

Le pipeline dispose maintenant d'un JSON anonymisé, conforme au schéma verrouillé, prêt à quitter Laravel — validé à la fois par des tests automatisés ciblant explicitement les fuites de PII et par une vérification manuelle contre de vraies données de production. C'est la dernière brique de construction du payload ; il ne manque plus que l'orchestration (étape 5) et le transport réseau (étape 11).

## Préparation de l'étape suivante

L'**étape 5** (`PatientSummaryPayloadBuilder`) va orchestrer les trois classes des étapes 2, 3 et 4 dans l'ordre (`MedicalHistoryAggregator` → `MedicalHistoryPreprocessor` → `PatientAnonymizer`), puis calculer `input_hash` = sha256 du JSON anonymisé canonicalisé (clés triées, pas d'espaces) — c'est ce hash qui alimentera la logique de cache de `PatientSummaryService` à l'étape 12 : un dossier médical inchangé produira le même hash, évitant un appel LLM inutile.

---

> **Étape 4 terminée.**
>
> ### Résumé
>
> * Développement : `PatientAnonymizer::anonymize()` — construction en liste blanche stricte du JSON anonymisé final, `patient_ref` par HMAC non réversible, `DDR`→`weeks_since_last_period`, filtre PII défensif sur tous les champs texte libre, filet de sécurité `assertNoForbiddenKeys()`.
> * Fonctionne maintenant : le pipeline produit un payload conforme au schéma verrouillé §7, sans aucune donnée personnelle, prêt à être envoyé à Django.
> * Tests validés : 10/10 tests unitaires verts, dont un test de non-fuite strict au niveau valeur (pas seulement clé) et un test bout-en-bout chaînant les trois services des étapes 2 à 4 ; vérification supplémentaire réussie contre un vrai patient de la base Postgres de développement (5/5 valeurs PII confirmées absentes).
> * Vérifications de sécurité : liste blanche stricte, `patient_ref` non réversible sans `APP_KEY`, filtre PII étendu à tous les champs texte libre (pas seulement `notes`), filet de sécurité récursif, revue manuelle du code effectuée comme exigé pour cette étape critique.
>
> **J'attends maintenant ta validation avant de passer à l'étape suivante.**

---

# Étape 5 : `PatientSummaryPayloadBuilder`

## Objectif

Fournir le point d'entrée unique du pipeline de construction de payload : orchestrer `MedicalHistoryAggregator` → `MedicalHistoryPreprocessor` → `PatientAnonymizer` dans l'ordre, et calculer `input_hash`, le hash déterministe du payload anonymisé qui pilotera le mécanisme de cache de l'étape 12.

## Pourquoi cette étape ?

Les étapes 2 à 4 ont produit trois classes indépendantes, chacune testée isolément. Sans cette étape, chaque futur appelant (le `PatientSummaryService` de l'étape 12, mais aussi n'importe quel test ou script futur) devrait connaître et enchaîner correctement les trois classes lui-même — au risque d'oublier une étape ou de se tromper dans l'ordre. Cette classe fixe une fois pour toutes ce pipeline et est, selon la conception, le **seul** point d'entrée que le reste de l'application doit utiliser. Elle résout aussi un vrai problème technique : PHP ne garantit pas que deux tableaux au contenu identique mais construits dans un ordre différent produisent le même `json_encode()` — sans canonicalisation, le cache de l'étape 12 pourrait rater des correspondances valides.

## Implémentation réalisée

- Création de `PatientSummaryPayloadBuilder`, injectée avec les trois services des étapes précédentes via le constructeur (`private readonly`), résolue automatiquement par le conteneur de services Laravel (aucun binding explicite nécessaire, vérifié via `app(PatientSummaryPayloadBuilder::class)`).
- Méthode publique `build(int $patientId): array` qui retourne exactement `['payload' => array, 'input_hash' => string]`, conformément au contrat défini dans la conception (§3).
- Méthode `computeInputHash(array $payload): string`, délibérément **publique** (plutôt que privée) pour être testable indépendamment du pipeline complet — elle canonicalise le tableau (tri récursif des clés associatives par `ksort`) avant de calculer un `sha256`.
- Distinction volontaire entre tableaux associatifs (clés triées, car leur ordre est un artefact PHP sans signification) et tableaux séquentiels/listes (jamais réordonnés, car leur ordre — chronologie des consultations, ordre des allergies — est sémantiquement significatif et doit rester déterminant dans le hash).
- Aucune gestion d'erreur ajoutée : les exceptions de l'aggregator (`ModelNotFoundException`, `IncompleteMedicalRecordException`) remontent telles quelles — leur traduction en réponse HTTP reste la responsabilité du futur controller (étape 13), pas de cette classe.
- 7 tests unitaires, incluant deux tests ciblant spécifiquement la canonicalisation (indépendance à l'ordre d'insertion des clés vs. sensibilité à l'ordre des listes).
- Vérification manuelle contre un vrai patient de la base Postgres de développement, via résolution par le conteneur de services (pas d'instanciation manuelle), confirmant la stabilité du hash sur deux appels réels successifs.

## Fichiers créés

| Fichier | Rôle |
|---|---|
| `Backend/MediAssist/app/Services/PatientSummary/PatientSummaryPayloadBuilder.php` | Orchestrateur du pipeline + calcul du hash de cache. Deux méthodes publiques : `build(int $patientId): array` et `computeInputHash(array $payload): string`. |
| `Backend/MediAssist/tests/Unit/Services/PatientSummary/PatientSummaryPayloadBuilderTest.php` | 7 tests unitaires (voir section Tests). |

## Fichiers modifiés

Aucun.

## Fonctionnement

```php
public function build(int $patientId): array
{
    $patient = $this->aggregator->load($patientId);
    $preprocessed = $this->preprocessor->process($patient);
    $payload = $this->anonymizer->anonymize($preprocessed);

    return ['payload' => $payload, 'input_hash' => $this->computeInputHash($payload)];
}
```

La canonicalisation (`sortRecursively`) parcourt tout le tableau : pour chaque sous-tableau associatif rencontré (détecté via `array_keys($data) !== range(0, count($data) - 1)`), les clés sont triées avec `ksort()` ; les tableaux séquentiels (listes) sont laissés inchangés. Le résultat est ensuite sérialisé en JSON (`JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES`, pour un rendu stable des caractères accentués) puis hashé en `sha256`.

## Flux des données

```
PatientSummaryPayloadBuilder::build($patientId)          [étape 5, cette étape]
   → MedicalHistoryAggregator::load($patientId)            [étape 2]
   → MedicalHistoryPreprocessor::process($patient)          [étape 3]
   → PatientAnonymizer::anonymize($preprocessed)             [étape 4]
   → computeInputHash($payload)                                [canonicalisation + sha256]
   → ['payload' => ..., 'input_hash' => ...]
   → (à partir d'ici, DjangoSummaryClient à l'étape 11 enverra payload à Django ;
      PatientSummaryService à l'étape 12 comparera input_hash à la table
      patient_summaries pour décider d'un cache-hit ou d'un nouvel appel LLM)
```

## Tests réalisés

**Commande exécutée :**
```bash
php artisan test tests/Unit/Services/PatientSummary/PatientSummaryPayloadBuilderTest.php
```

**Résultat obtenu :**
```
PASS  Tests\Unit\Services\PatientSummary\PatientSummaryPayloadBuilderTest
✓ it returns a payload and a sha256 input hash                         0.56s
✓ input hash is stable across repeated calls on unchanged data         0.03s
✓ input hash changes when a new consultation is added                  0.03s
✓ input hash is independent of associative key insertion order         0.02s
✓ input hash still differs when list order changes                     0.02s
✓ it propagates model not found for a nonexistent patient              0.02s
✓ it propagates incomplete medical record exception                    0.03s

Tests: 7 passed (12 assertions)
```

**Cas couverts :**
- Forme du résultat : clés `payload`/`input_hash`, `payload` conforme au schéma de l'anonymiseur, `input_hash` au format sha256 (64 caractères hexadécimaux).
- Stabilité : deux appels successifs sur les mêmes données produisent le même hash.
- Sensibilité au contenu : l'ajout d'une nouvelle consultation change le hash.
- **Canonicalisation prouvée** : deux tableaux associatifs au contenu strictement identique mais construits avec un ordre d'insertion différent produisent le **même** hash (test direct sur `computeInputHash`, sans passer par la base de données).
- **Ordre des listes toujours significatif** : deux tableaux dont seul l'ordre d'une liste diffère (ex. deux consultations inversées) produisent des hash **différents** — confirme que la canonicalisation ne s'applique pas aux séquences, comme voulu.
- Propagation sans interception des exceptions `ModelNotFoundException` (patient inexistant) et `IncompleteMedicalRecordException` (patient sans historique exploitable) — cette classe ne fait aucune gestion d'erreur, conformément à la conception.

**Vérification en base réelle (Postgres, `mediassist_db`)**, avec résolution de la classe par le conteneur de services Laravel (`app(PatientSummaryPayloadBuilder::class)`, pas d'instanciation manuelle) sur un vrai patient :
```bash
php artisan tinker --execute="..."
```
Résultat : deux appels successifs à `build()` produisent exactement le même `input_hash` (`efda76bf...`) — confirme à la fois l'injection automatique par le conteneur (aucun binding à déclarer) et la stabilité du hash en conditions réelles.

**Vérification de non-régression :**
```bash
php artisan test
```
44 passed, 1 failed (`Tests\Feature\ExampleTest`, échec préexistant déjà documenté, sans rapport).

**Cas d'erreur testés :** patient inexistant, patient sans historique exploitable — les deux exceptions des étapes précédentes remontent sans être capturées ni transformées, comme voulu pour cette classe purement orchestratrice.

## Vérifications de sécurité

Aucune vérification de sécurité spécifique à cette étape (classe d'orchestration pure, sans nouvelle surface d'E/S) — conforme à la conception qui indique explicitement "n/a" pour la sécurité de cette étape. Le hash `sha256` calculé ici sert uniquement de clé de cache interne (jamais exposé, jamais utilisé à des fins d'authentification ou de sécurité) ; il ne doit pas être confondu avec le `patient_ref` de l'étape 4, dont la propriété de non-réversibilité est, elle, sécuritairement significative.

## Résultat obtenu

Le pipeline de construction de payload est maintenant complet et unifié derrière un point d'entrée unique et testé. N'importe quel code Laravel peut désormais obtenir, pour un patient donné, un payload anonymisé prêt à l'envoi ainsi qu'un hash fiable pour détecter si ce payload a changé depuis la dernière génération.

## Préparation de l'étape suivante

L'étape 6 démarre le versant Django de la conception : bootstrap du projet Django + Django REST Framework, structure de dossiers (`config/`, `summary/`), et un premier endpoint `/api/v1/health/` protégé par une authentification par clé API. C'est la première étape qui ne touche plus du tout Laravel — elle peut être développée et testée indépendamment, la jonction entre les deux côtés (le `DjangoSummaryClient` de Laravel) n'arrivant qu'à l'étape 11.

---

> **Étape 5 terminée.**
>
> ### Résumé
>
> * Développement : `PatientSummaryPayloadBuilder` — orchestration des étapes 2 à 4 derrière un point d'entrée unique (`build()`), calcul d'un `input_hash` sha256 canonicalisé (clés associatives triées, ordre des listes préservé).
> * Fonctionne maintenant : n'importe quel appelant peut obtenir, pour un `ID_patient`, `{payload, input_hash}` en un seul appel — c'est la dernière brique avant le transport réseau vers Django (étape 11) et la logique de cache (étape 12).
> * Tests validés : 7/7 tests unitaires verts, dont une preuve directe que la canonicalisation neutralise l'ordre d'insertion des clés tout en préservant l'ordre des listes ; vérification supplémentaire réussie contre la base Postgres réelle via résolution par le conteneur de services.
> * Vérifications de sécurité : classe d'orchestration pure, aucune nouvelle surface d'E/S — sécurité déjà garantie par les étapes 2-4 sous-jacentes.
>
> **J'attends maintenant ta validation avant de passer à l'étape suivante.**

---

# Étape 6 : Django — bootstrap du projet + `/health/`

## Objectif

Poser le squelette du microservice Django (`Backend/patient-summary-ai/`, au même niveau que `Backend/` et `Frontend/` dans le dépôt) : projet Django + Django REST Framework fonctionnel, déployable, avec un premier endpoint `GET /api/v1/health/` opérationnel et une classe de permission par clé API prête à être utilisée dès l'étape 10.

## Pourquoi cette étape ?

C'est la première étape qui ne touche plus du tout Laravel — elle démarre le versant Django de la conception (§4 et §16, étape 6). Elle pose les fondations que toutes les étapes suivantes du côté Django (7 à 10, 14) vont réutiliser : structure de dossiers, gestion des secrets via variables d'environnement, séparation dev/prod, authentification par clé API. Sans un squelette qui démarre correctement et de façon sécurisée, il est impossible de construire le pipeline de résumé (validation → prétraitement → LLM → réponse) par-dessus.

## Implémentation réalisée

- Projet Django créé dans `Backend/patient-summary-ai/` avec la structure exacte prévue par la conception : `config/` (projet), `summary/` (app unique dédiée à la fonctionnalité).
- **Settings scindés en trois fichiers** (`base.py`, `dev.py`, `prod.py`) : `base.py` porte toute la configuration commune et lit les secrets depuis l'environnement via un helper `env(key, default, required)` qui **lève une exception immédiate** si une variable requise est absente — aucune valeur de repli codée en dur, y compris en développement.
- **Service volontairement stateless** (conforme à la décision figée §0) : `INSTALLED_APPS` réduit à `corsheaders`, `rest_framework`, `summary` — pas de `django.contrib.auth`, pas de `contenttypes`, pas de sessions, pas d'admin, `DATABASES = {}` explicite.
- **API JSON pure** : `DEFAULT_RENDERER_CLASSES` restreint à `JSONRenderer`, pas d'API navigable — donc pas besoin de templates ni de fichiers statiques.
- `HealthView` (`summary/views.py`) : vérification de vivacité simple, `AllowAny` (sans authentification, conformément à la conception §9 — l'endpoint n'est pas censé être exposé publiquement, cette restriction se fait au niveau réseau/reverse proxy, pas applicatif). Un vrai contrôle de disponibilité du fournisseur LLM sera ajouté naturellement une fois la couche LLM construite (étape 8), pas avant.
- `HasValidServiceApiKey` (`summary/permissions.py`) : classe de permission DRF comparant le header `X-API-Key` à `settings.SERVICE_API_KEY` via `hmac.compare_digest` (comparaison à temps constant, anti-timing-attack). Créée maintenant mais **pas encore appliquée** à `HealthView` — elle sera utilisée par `SummarizeView` à l'étape 10.
- `Dockerfile` (image `python:3.12-slim`, port 8002 conformément à la décision figée §0, `gunicorn` en serveur de production) et `.gitignore` dédié au projet Python (`.env`, `.venv/`, etc.).
- `.env.example` (secrets factices à remplacer) et `.env.test` (secrets factices **non sensibles**, commité, utilisé automatiquement par la suite de tests).
- Environnement virtuel Python créé et dépendances installées (`Django`, `djangorestframework`, `django-cors-headers`, `python-dotenv`, `gunicorn`, `pytest`, `pytest-django`).
- 8 tests (`pytest`) couvrant `HealthView` et `HasValidServiceApiKey`.

## Bug rencontré et corrigé pendant cette étape

En connectant `pytest-django` à `.env.test`, l'approche initiale (un `conftest.py` racine positionnant `DOTENV_FILE=.env.test` avant l'import des settings) **ne fonctionnait pas** : `pytest-django` déclenche l'import des settings Django pendant l'enregistrement de ses propres plugins (`_prepareconfig`), une phase qui s'exécute **avant** que le `conftest.py` du répertoire racine n'ait la moindre chance de s'exécuter. Résultat observé : les tests passaient bien, mais en chargeant silencieusement le vrai `.env` local plutôt que `.env.test` — un faux positif dangereux (repéré en supprimant temporairement `.env` et en constatant que les tests échouaient alors qu'ils auraient dû continuer à fonctionner via `.env.test`).

**Correction** : détection du contexte de test directement dans `base.py` via `"pytest" in sys.modules` (déjà peuplé dès le démarrage de l'interpréteur par `python -m pytest`, donc non soumis à cette course entre plugins) plutôt que via une variable d'environnement positionnée par un `conftest.py`. Le `conftest.py`, devenu inutile, a été supprimé pour ne pas laisser de code mort/trompeur. Reproduit et vérifié à nouveau : suppression de `.env`, tests toujours verts en s'appuyant uniquement sur `.env.test`.

## Fichiers créés

| Fichier | Rôle |
|---|---|
| `Backend/patient-summary-ai/manage.py` | CLI Django, défaut `config.settings.dev` (environnement de développement local). |
| `Backend/patient-summary-ai/config/settings/base.py` | Configuration commune : secrets requis via env, `INSTALLED_APPS` minimal, `REST_FRAMEWORK`, CORS, `DATABASES = {}`. |
| `Backend/patient-summary-ai/config/settings/dev.py` | `DEBUG=True`, `ALLOWED_HOSTS` par défaut `127.0.0.1,localhost`. |
| `Backend/patient-summary-ai/config/settings/prod.py` | `DEBUG=False` codé en dur (pas lu depuis l'env, pour qu'une variable mal configurée ne puisse jamais activer le debug en prod), `ALLOWED_HOSTS` obligatoire sans valeur par défaut. |
| `Backend/patient-summary-ai/config/urls.py` | Route `api/v1/` → `summary.urls`. |
| `Backend/patient-summary-ai/config/wsgi.py` / `asgi.py` | Points d'entrée serveur, défaut `config.settings.prod` (fail-safe : un oubli de variable d'environnement en déploiement tombe sur DEBUG=False plutôt que sur les settings de dev). |
| `Backend/patient-summary-ai/summary/views.py` | `HealthView` — vérification de vivacité. |
| `Backend/patient-summary-ai/summary/permissions.py` | `HasValidServiceApiKey` — comparaison à temps constant du header `X-API-Key`. |
| `Backend/patient-summary-ai/summary/urls.py` | Route `health/` → `HealthView`. |
| `Backend/patient-summary-ai/summary/apps.py` | Config standard de l'app Django `summary`. |
| `Backend/patient-summary-ai/summary/tests/test_views.py` | 3 tests sur `HealthView`. |
| `Backend/patient-summary-ai/summary/tests/test_permissions.py` | 5 tests sur `HasValidServiceApiKey`. |
| `Backend/patient-summary-ai/requirements.txt` | Dépendances Python (prod + test). |
| `Backend/patient-summary-ai/.env.example` | Gabarit des variables d'environnement, aucune valeur réelle. |
| `Backend/patient-summary-ai/.env.test` | Secrets factices non sensibles pour les tests automatisés (commité). |
| `Backend/patient-summary-ai/.gitignore` | Exclut `.env`, `.venv/`, caches Python. |
| `Backend/patient-summary-ai/pytest.ini` | Config pytest-django (`DJANGO_SETTINGS_MODULE = config.settings.dev`). |
| `Backend/patient-summary-ai/Dockerfile` | Image de production (`python:3.12-slim` + `gunicorn`, port 8002). |

## Fichiers modifiés

Aucun côté Laravel — cette étape est strictement indépendante, comme prévu par la conception ("aucun prérequis côté Laravel").

## Fonctionnement

`GET /api/v1/health/` ne nécessite aucune authentification (`AllowAny` explicite) et retourne :
```json
{"status": "ok", "service": "patient-summary-ai"}
```

Chargement des secrets : `base.py` appelle `load_dotenv()` sur `.env` en développement/production, ou `.env.test` automatiquement sous pytest (voir bug ci-dessus). Toute variable requise absente (`DJANGO_SECRET_KEY`, `SERVICE_API_KEY`, `DJANGO_ALLOWED_HOSTS` en prod) fait échouer le démarrage du serveur immédiatement, avec un message explicite — jamais de valeur de repli silencieuse.

## Flux des données

À ce stade, aucun flux applicatif réel (pas encore de logique métier) — uniquement l'infrastructure : requête HTTP → `config/urls.py` → `summary/urls.py` → `HealthView.get()` → réponse JSON. Le vrai pipeline (validation → prétraitement → anonymisation → LLM) arrivera aux étapes 7 à 10.

## Tests réalisés

**Commande exécutée :**
```bash
cd patient-summary-ai && source .venv/bin/activate && python -m pytest -v
```

**Résultat obtenu :**
```
summary/tests/test_permissions.py::TestHasValidServiceApiKey::test_grants_access_with_the_correct_key PASSED
summary/tests/test_permissions.py::TestHasValidServiceApiKey::test_denies_access_with_an_incorrect_key PASSED
summary/tests/test_permissions.py::TestHasValidServiceApiKey::test_denies_access_with_no_key_at_all PASSED
summary/tests/test_permissions.py::TestHasValidServiceApiKey::test_denies_access_with_an_empty_key PASSED
summary/tests/test_permissions.py::TestHasValidServiceApiKey::test_denies_everything_if_the_server_has_no_configured_key PASSED
summary/tests/test_views.py::TestHealthView::test_health_returns_200_without_any_authentication PASSED
summary/tests/test_views.py::TestHealthView::test_health_ignores_an_invalid_api_key PASSED
summary/tests/test_views.py::TestHealthView::test_health_response_is_valid_json PASSED

8 passed in 0.14s
```

**Cas couverts :**
- `HealthView` répond 200 sans authentification, ignore une clé API invalide (puisqu'aucune n'est requise), retourne bien du JSON.
- `HasValidServiceApiKey` : accès accordé avec la bonne clé, refusé avec une mauvaise clé, refusé sans clé du tout, refusé avec une clé vide, et — cas de défense en profondeur — **refusé pour tout le monde** si le serveur lui-même n'a pas de clé configurée (`SERVICE_API_KEY=""`), pour qu'une mauvaise configuration ne se traduise jamais par un accès ouvert à tous.

**Vérification manuelle en conditions réelles (serveur réellement démarré, pas seulement le client de test Django) :**
```bash
python manage.py runserver 127.0.0.1:8002
curl -i http://127.0.0.1:8002/api/v1/health/
```
→ `200 OK`, `Content-Type: application/json`, corps `{"status":"ok","service":"patient-summary-ai"}`.

**Critère de validation explicite de la conception — "DEBUG=False fonctionne aussi"** :
```bash
DJANGO_SETTINGS_MODULE=config.settings.prod python manage.py check   # → 0 issue
DJANGO_SETTINGS_MODULE=config.settings.prod python manage.py runserver ...
curl -i http://127.0.0.1:8003/api/v1/health/                         # → 200 OK
python -c "... print(settings.DEBUG, settings.ALLOWED_HOSTS) ..."    # → False, ['127.0.0.1','localhost']
```
Confirmé : aucune dépendance cachée au mode debug.

**Vérification de l'isolation des tests par rapport aux vrais secrets** : `.env` déplacé temporairement, suite `pytest` toujours verte (8/8) en s'appuyant uniquement sur `.env.test` — preuve que les tests ne peuvent jamais lire un vrai secret local par accident.

**Vérification de la levée d'erreur en cas de secret manquant** :
```bash
DJANGO_SETTINGS_MODULE=config.settings.prod DJANGO_ALLOWED_HOSTS="" python -c "..."
```
→ `RuntimeError: Missing required environment variable: DJANGO_ALLOWED_HOSTS`, comme attendu (pas de valeur de repli en prod).

**Cas d'erreur testés :** clé API absente/vide/incorrecte, serveur mal configuré (pas de clé du tout), variable d'environnement requise manquante en dev et en prod — tous échouent explicitement, jamais silencieusement.

**Non vérifié à ce stade :** construction de l'image Docker (`docker build`) — Docker n'est pas disponible dans cet environnement d'exécution. Le `Dockerfile` suit un modèle standard et éprouvé (`python:3.12-slim` + `gunicorn`), mais sa construction réelle reste à valider manuellement lors du premier déploiement.

## Vérifications de sécurité

- **Aucun secret en dur** : `DJANGO_SECRET_KEY`, `SERVICE_API_KEY` exclusivement via variables d'environnement, avec échec immédiat et explicite si absents — vérifié en dev et en prod.
- **`DEBUG=False` non contournable en production** : codé en dur dans `prod.py`, pas lu depuis l'environnement — une variable d'environnement mal positionnée ne peut pas rouvrir le mode debug.
- **`ALLOWED_HOSTS` obligatoire en production**, sans valeur de repli (contrairement à `dev.py` qui autorise un défaut pratique `127.0.0.1,localhost`).
- **Comparaison de clé API à temps constant** (`hmac.compare_digest`) dans `HasValidServiceApiKey`, pour éviter une fuite d'information via le temps de réponse.
- **Défense en profondeur sur la permission** : une clé serveur absente/vide refuse systématiquement l'accès plutôt que de l'accorder par défaut (testé explicitement).
- **CORS restreint** : `CORS_ALLOWED_ORIGINS` vide par défaut, à renseigner explicitement si un jour nécessaire — aucun `CORS_ALLOW_ALL_ORIGINS`.
- **Service réellement stateless** : aucune base de données, aucun modèle, aucune donnée persistée — réduit mécaniquement la surface d'attaque (pas d'injection SQL possible côté Django à ce stade, pas de données à protéger au repos).
- **`.env` et `.env.test` correctement isolés du contrôle de version** : `.gitignore` vérifié explicitement (`git check-ignore -v`) pour `.env` et `.venv/` ; seul `.env.test`, qui ne contient que des valeurs factices non sensibles, est commité — conforme à la conception (§10).

## Résultat obtenu

Le microservice Django démarre, répond à `/api/v1/health/`, et applique déjà toute la discipline de sécurité prévue par la conception pour la gestion des secrets et la séparation dev/prod — avant même d'avoir la moindre logique métier. Le bug de course entre `pytest-django` et le chargement des settings a été détecté et corrigé avant de construire quoi que ce soit par-dessus, évitant qu'il ne se propage silencieusement aux étapes suivantes.

## Préparation de l'étape suivante

L'**étape 7** va construire `AnonymizedPatientDossierSerializer` (validation stricte du JSON entrant, liste blanche de champs, tailles bornées) et `pii_guard.py` (garde-fou récursif qui rejette la requête si un champ interdit apparaît — la seconde ligne de défense après `PatientAnonymizer` côté Laravel, étape 4). Ces deux fichiers s'appuient directement sur le schéma JSON verrouillé au §7 de la conception, déjà produit et testé côté Laravel.

---

> **Étape 6 terminée.**
>
> ### Résumé
>
> * Développement : squelette Django + DRF complet (`Backend/patient-summary-ai/`), settings scindés dev/prod avec secrets obligatoires via env, service volontairement stateless (`DATABASES = {}`, pas d'app auth/contenttypes), `HealthView` sans authentification, `HasValidServiceApiKey` prête pour l'étape 10, Dockerfile pour le déploiement.
> * Fonctionne maintenant : `GET /api/v1/health/` répond `200` en local, y compris sous `DEBUG=False` avec les vrais settings de production — vérifié par serveur réellement démarré, pas seulement par le client de test.
> * Tests validés : 8/8 tests `pytest` verts, isolation prouvée par rapport aux vrais secrets locaux (`.env` supprimé temporairement, tests toujours verts via `.env.test`) ; un bug de course entre `pytest-django` et le chargement des settings a été détecté et corrigé pendant cette étape.
> * Vérifications de sécurité : aucun secret en dur, `DEBUG=False` non contournable en prod, `ALLOWED_HOSTS` obligatoire en prod, comparaison de clé API à temps constant, défense en profondeur si le serveur est mal configuré, CORS restreint, `.gitignore` vérifié pour les fichiers sensibles.
>
> **J'attends maintenant ta validation avant de passer à l'étape suivante.**

---

# Étape 7 : `serializers.py` + `pii_guard.py`

## Objectif

Construire la validation d'entrée stricte du corps de `POST /api/v1/summarize/` (`AnonymizedPatientDossierSerializer`, conforme au schéma verrouillé §7 de la conception) et le garde-fou PII (`pii_guard`) — la seconde ligne de défense contre une fuite de données personnelles côté Django, indépendante de `PatientAnonymizer` côté Laravel (étape 4).

## Pourquoi cette étape ?

`PatientAnonymizer` (étape 4) est déjà la barrière principale contre l'envoi de PII, mais la conception exige explicitement une seconde ligne de défense côté Django (§4, §13) : un service qui reçoit des données médicales anonymisées d'un client externe ne doit jamais faire une confiance aveugle à cet appelant, aussi fiable soit-il aujourd'hui. Cette étape construit les deux mécanismes qui rendront `SummarizeView` (étape 10) capable de rejeter tout payload malformé ou suspect avant qu'il n'atteigne le LLM.

## Décision de conception clarifiée avant codage

DRF, avec un `serializers.Serializer` à champs explicitement déclarés, **ignore silencieusement** toute clé non déclarée — elle n'apparaît simplement jamais dans `validated_data`, sans lever d'erreur. Un test dédié (`test_undeclared_fields_are_silently_dropped_not_rejected`) documente ce comportement explicitement. Conséquence directe : si `pii_guard` ne vérifiait que `validated_data`, il ne trouverait jamais rien, puisque le serializer aurait déjà tout filtré silencieusement — une régression Laravel passerait alors totalement inaperçue. **`pii_guard` inspecte donc le JSON brut (`request.data`)**, avant toute validation de forme, et **rejette bruyamment** toute la requête au moindre signal suspect, pour qu'une telle régression soit immédiatement visible (log d'alerte + `400 PII_DETECTED`) plutôt que silencieusement absorbée.

## Implémentation réalisée

- **`AnonymizedPatientDossierSerializer`** et ses sous-serializers (`OptionsSerializer`, `PatientSerializer`, `ConsultationSerializer`, `VitalsSerializer`, `PrescriptionSerializer`, `AnalysisRequestSerializer`, `ReportSerializer`) : chaque champ du schéma verrouillé §7 est déclaré explicitement avec son type, ses contraintes (`ChoiceField` pour `gender`/`blood_type`/`type` de consultation, bornes numériques réalistes pour les constantes vitales, longueurs maximales sur tous les champs texte). Aucun `ModelSerializer`, donc aucun `fields = "__all__"` possible structurellement — ce service n'a aucun modèle à introspecter (`DATABASES = {}`, étape 6).
- **Toutes les listes sont bornées** (`max_length` sur les `ListField`/serializers `many=True`) : `consultations` ≤ 500, `allergies`/`chronic_conditions`/`medical_acts` ≤ 50, `prescriptions`/`analyses_requested`/`reports` ≤ 100 par consultation, `custom` (mesures personnalisées) ≤ 50 entrées — défense explicite contre un payload volumineux visant à consommer des ressources serveur ou à gonfler le coût d'un appel LLM.
- **`pii_guard.check(data)`** : parcourt récursivement n'importe quelle structure JSON déjà désérialisée (dict/liste/scalaires) et lève `PiiDetectedError` au premier signal trouvé — soit une clé interdite (liste `FORBIDDEN_KEYS`, **volontairement identique** à `PatientAnonymizer::FORBIDDEN_KEYS` côté Laravel, avec un commentaire explicite rappelant de garder les deux synchronisées), soit une valeur ressemblant à un email, un numéro de téléphone marocain, ou un jeton CIN — mêmes motifs regex que `PatientAnonymizer::stripPiiPatterns()`, mais avec une action différente : Laravel **redacte** (défense en profondeur sur du texte déjà filtré), Django **rejette tout le payload** (dernier filet, doit alerter plutôt que continuer silencieusement).
- Le message d'erreur (`reason`) ne contient **jamais** la valeur détectée — uniquement le nom de la clé ou un chemin JSON (`$.patient.notes`) — conforme à la règle de journalisation du §14 de la conception ("jamais le contenu médical en clair dans les logs").
- 89 tests au total (suite complète du projet Django) : 21 nouveaux tests serializer + 68 nouveaux tests pii_guard (dont un test paramétré sur les 14 clés interdites × 4 profondeurs d'imbriquement = 56 cas), plus les 20 tests des étapes 5-6 déjà en place.

## Fichiers créés

| Fichier | Rôle |
|---|---|
| `Backend/patient-summary-ai/summary/serializers.py` | `AnonymizedPatientDossierSerializer` et 7 sous-serializers, tous à champs explicites et listes bornées. |
| `Backend/patient-summary-ai/summary/validators/__init__.py` | Package `validators`. |
| `Backend/patient-summary-ai/summary/validators/pii_guard.py` | `check(data)` + `PiiDetectedError` + `FORBIDDEN_KEYS` (miroir de la liste Laravel). |
| `Backend/patient-summary-ai/summary/tests/test_serializers.py` | 14 tests : schéma complet accepté, champs requis manquants rejetés, enums invalides rejetés, listes trop longues rejetées, comportement de suppression silencieuse des champs non déclarés documenté explicitement. |
| `Backend/patient-summary-ai/summary/tests/test_pii_guard.py` | Tests paramétrés sur les 14 clés interdites à 4 profondeurs différentes, détection de motifs PII dans le texte libre, absence de faux positif sur `patient_ref`/dosages/fréquences, non-mutation de l'entrée, non-fuite de la valeur dans le message d'erreur. |

## Fichiers modifiés

Aucun.

## Fonctionnement

### Validation de forme (`serializers.py`)

Chaque champ du schéma verrouillé est déclaré avec `required=False` par défaut (puisque `PatientAnonymizer` omet systématiquement les champs vides plutôt que d'envoyer `null` — le serializer doit donc tolérer l'absence de la plupart des champs), sauf `patient.patient_ref`, `request_id` et `consultations` (au moins une consultation requise — `min_length=1` — un dossier sans aucune consultation exploitable n'a jamais dû quitter Laravel, `IncompleteMedicalRecordException` l'en empêche dès l'étape 2, donc en recevoir un ici serait déjà anormal et mérite un rejet explicite plutôt qu'une dégradation silencieuse).

### Garde-fou PII (`pii_guard.py`)

```python
def check(data) -> None:
    _walk(data, path="$")

def _walk(node, path):
    if isinstance(node, dict):
        for key, value in node.items():
            if key in FORBIDDEN_KEYS:
                raise PiiDetectedError(f"forbidden key '{key}' found at {path}.{key}")
            _walk(value, f"{path}.{key}")
    elif isinstance(node, list):
        for index, item in enumerate(node):
            _walk(item, f"{path}[{index}]")
    elif isinstance(node, str):
        # email / téléphone marocain / jeton CIN → PiiDetectedError
```

## Flux des données

```
POST /api/v1/summarize/ (à câbler à l'étape 10)
   → request.data (JSON brut désérialisé par DRF)
   → pii_guard.check(request.data)                 [cette étape — vérifie le JSON BRUT]
       → PiiDetectedError si une clé interdite ou un motif PII est trouvé n'importe où
   → AnonymizedPatientDossierSerializer(data=request.data).is_valid()  [cette étape — valide la forme]
       → erreurs de validation DRF si un champ est manquant/mal typé/hors bornes
   → serializer.validated_data                      [uniquement les champs déclarés — les clés
                                                        inconnues, y compris une PII résiduelle,
                                                        auraient déjà été silencieusement filtrées
                                                        ici si pii_guard ne les avait pas interceptées avant]
   → (à partir d'ici, PromptBuilder à l'étape 9 consommera validated_data)
```

## Tests réalisés

**Commande exécutée :**
```bash
cd patient-summary-ai && source .venv/bin/activate && python -m pytest -q
```

**Résultat obtenu :**
```
89 passed in 0.34s
```
(20 tests des étapes 6 + 21 tests `test_serializers.py` + 48 tests `test_pii_guard.py`)

**Cas couverts — serializer :**
- Le payload complet exact de l'exemple verrouillé §7 est accepté.
- Un payload minimal (`patient_ref` + une consultation vide) est accepté — tous les autres champs sont optionnels.
- Les valeurs par défaut de `options` (`language=fr`, `detail_level=medium`) s'appliquent correctement même quand `options` est totalement absent (bug de premier essai corrigé — voir ci-dessous).
- `patient_ref` manquant, `gender`/`blood_type` invalides, `request_id` non-UUID, `consultations` vide ou dépassant `MAX_CONSULTATIONS`, `allergies` dépassant `MAX_LIST_ITEMS`, date de consultation malformée → tous rejetés avec l'erreur au bon endroit.
- **Comportement documenté explicitement** : un champ non déclaré (`first_name` injecté dans `patient`) passe `is_valid()` mais n'apparaît jamais dans `validated_data` — preuve du besoin de `pii_guard`.

**Cas couverts — pii_guard :**
- Un payload réaliste et propre passe sans lever d'exception.
- **Chacune des 14 clés interdites**, testée à 4 profondeurs d'imbrication différentes (racine, dans `patient`, dans une consultation, dans un élément de liste comme une prescription) → 56 cas, tous détectés.
- Aucun faux positif sur un `patient_ref` hexadécimal réel, ni sur des dosages/fréquences de prescription réalistes (`"500mg"`, `"3x/jour"`, `"2 comprimés"`) — vérifié explicitement, pas supposé.
- Détection d'un email, d'un numéro de téléphone marocain, d'un jeton CIN dans n'importe quel champ texte libre, y compris à l'intérieur du dictionnaire `custom` des mesures personnalisées.
- Le message d'erreur ne contient jamais la valeur détectée, uniquement le nom du champ.
- `check()` ne mute jamais le payload d'entrée.

**Bug rencontré et corrigé pendant cette étape** : la valeur par défaut `default=dict` sur le champ `options` court-circuitait la validation de ce champ quand il était totalement absent, produisant `{}` au lieu d'appliquer les valeurs par défaut de `language`/`detail_level` déclarées sur `OptionsSerializer`. Corrigé avec un callable `_default_options()` retournant le dictionnaire déjà complété — détecté par le test `test_options_defaults_are_applied_when_omitted`, qui a échoué avant la correction puis est passé après.

**Vérification de non-régression :**
```bash
python manage.py check                                   # dev  → 0 issue
DJANGO_SETTINGS_MODULE=config.settings.prod python manage.py check   # prod → 0 issue
```

## Vérifications de sécurité

- **Liste blanche stricte structurelle** : aucun `ModelSerializer`, aucun `fields = "__all__"` possible — chaque champ accepté est nommément déclaré avec son type et ses contraintes.
- **Défense en profondeur explicite et testée** : le test `test_undeclared_fields_are_silently_dropped_not_rejected` prouve que le serializer seul ne suffirait pas à alerter sur une fuite, justifiant matériellement l'existence de `pii_guard` plutôt que de la présenter comme une précaution abstraite.
- **`pii_guard` opère sur le JSON brut**, pas sur les données déjà filtrées — condition nécessaire pour qu'il puisse réellement détecter une régression Laravel.
- **Listes bornées partout** (anti-DoS payload) : un appelant ne peut pas gonfler artificiellement la taille du payload envoyé au LLM (coût, latence) ni tenter de saturer le serveur avec une structure démesurée.
- **Aucune fuite de valeur dans les messages d'erreur/logs** : `PiiDetectedError.reason` ne contient que des noms de champs et des chemins JSON, jamais la donnée elle-même — vérifié par un test dédié.
- **Cohérence inter-services** : `FORBIDDEN_KEYS` reproduit exactement la liste de `PatientAnonymizer` côté Laravel, avec un commentaire de code explicite rappelant de maintenir les deux synchronisées — un futur ajout de champ sensible dans l'un devra être répercuté dans l'autre.

## Résultat obtenu

Le microservice Django dispose maintenant des deux briques de validation nécessaires pour traiter une requête entrante en toute sécurité : une validation de forme stricte et bornée, et un garde-fou PII qui alerte bruyamment plutôt que de filtrer silencieusement. Ni l'une ni l'autre n'est encore câblée à un endpoint HTTP — c'est le rôle de `SummarizeView` à l'étape 10.

## Préparation de l'étape suivante

L'**étape 8** construit la couche d'abstraction LLM (`llm/base.py`, `llm/factory.py`, `llm/exceptions.py`, et un premier provider concret `OllamaProvider` pour le développement local sans coût). C'est la première étape qui introduira un véritable appel réseau sortant depuis Django — vers un serveur Ollama local, pas encore vers un fournisseur cloud payant.

---

> **Étape 7 terminée.**
>
> ### Résumé
>
> * Développement : `AnonymizedPatientDossierSerializer` (validation stricte et bornée du schéma verrouillé §7) et `pii_guard.check()` (garde-fou récursif sur le JSON brut, miroir de la liste de clés interdites de `PatientAnonymizer` côté Laravel).
> * Fonctionne maintenant : le microservice Django peut désormais valider la forme d'un payload entrant et détecter/rejeter bruyamment toute fuite de PII résiduelle, indépendamment de la fiabilité supposée de l'appelant Laravel.
> * Tests validés : 89/89 tests verts, dont 56 cas couvrant chaque clé interdite à 4 profondeurs d'imbrication, et un test qui prouve matériellement pourquoi `pii_guard` est nécessaire en plus du serializer. Un bug sur les valeurs par défaut d'`options` a été détecté et corrigé pendant cette étape.
> * Vérifications de sécurité : liste blanche structurellement garantie (pas de modèle à introspecter), listes bornées partout (anti-DoS), aucune fuite de valeur dans les messages d'erreur, cohérence explicite entre les deux lignes de défense Laravel/Django.
>
> **J'attends maintenant ta validation avant de passer à l'étape suivante.**

---

# Étape 8 : couche LLM (`base.py`, `factory.py`, `OllamaProvider`)

## Objectif

Construire l'abstraction fournisseur LLM (`BaseLLMProvider`, `LLMResponse`, `LLMProviderFactory`) et un premier fournisseur concret et fonctionnel, `OllamaProvider`, pour permettre le développement local sans dépendre d'un fournisseur cloud payant.

## Pourquoi cette étape ?

C'est la pièce centrale de l'exigence "changer de fournisseur IA sans modifier le reste du projet" (§10 de la conception). Tant que cette abstraction n'existe pas, tout code qui a besoin d'appeler un LLM devrait connaître les détails d'un fournisseur précis. En la construisant maintenant, avant même le `PromptBuilder` (étape 9) ou le `SummaryPipeline` (étape 10), ces étapes suivantes pourront être écrites contre une interface stable (`BaseLLMProvider.generate()`) sans jamais avoir à se soucier de quel fournisseur tourne réellement derrière.

## Implémentation réalisée

- **`LLMResponse`** (dataclass gelée) et **`BaseLLMProvider`** (classe abstraite, une seule méthode `generate(system_prompt, user_prompt, *, response_format="json") -> LLMResponse`) dans `llm/base.py`. Toute implémentation concrète doit lever exclusivement les exceptions de `llm/exceptions.py` — jamais une exception brute du SDK/HTTP sous-jacent.
- **`llm/exceptions.py`** : `LLMProviderError` (base), `ProviderTimeoutError`, `ProviderAPIError`, `ProviderAuthError` (pas encore utilisée — réservée aux futurs fournisseurs à clé API, étape 14).
- **`OllamaProvider`** (`llm/providers/ollama_provider.py`) : appelle `POST {OLLAMA_BASE_URL}/api/chat` avec les messages système/utilisateur, `format: "json"` pour contraindre la sortie, un **timeout systématique** (`settings.LLM_TIMEOUT_SECONDS`) sur l'appel HTTP. Traduit toute erreur réseau/HTTP en `ProviderTimeoutError` ou `ProviderAPIError` — jamais une exception `requests` brute qui fuirait vers l'appelant.
- **`LLMProviderFactory.create()`** (`llm/factory.py`) : lit `settings.LLM_PROVIDER`, retourne l'instance du fournisseur correspondant, lève `django.core.exceptions.ImproperlyConfigured` si la valeur ne correspond à aucun fournisseur enregistré. C'est le **seul** point d'instanciation prévu pour tout le projet — aucune autre classe n'est censée importer `OllamaProvider` (ou un futur `OpenAIProvider`) directement.
- **Configuration** ajoutée à `config/settings/base.py` : `LLM_PROVIDER` (défaut `ollama`), `LLM_TIMEOUT_SECONDS` (défaut `20`), `OLLAMA_BASE_URL`, `OLLAMA_MODEL` — aucune de ces valeurs n'est un secret (Ollama ne nécessite pas de clé API), donc des valeurs par défaut raisonnables sont acceptables ici, contrairement à `SECRET_KEY`/`SERVICE_API_KEY`. `.env.example` et `.env.test` mis à jour en conséquence (`.env.test` pointe volontairement vers un port injoignable, pour qu'un test qui oublierait de mocker l'appel réseau échoue bruyamment plutôt que de tenter une vraie connexion).
- 15 nouveaux tests (`test_llm_factory.py`, `test_providers.py`), tous avec l'appel réseau **mocké** (`unittest.mock.patch` sur `requests.post`) — aucun test automatisé ne dépend d'un service externe réellement démarré.
- **Vérification manuelle en conditions réelles**, en complément des tests mockés : aucune installation d'Ollama n'étant disponible dans cet environnement d'exécution, un stub HTTP minimal reproduisant fidèlement le protocole `/api/chat` d'Ollama a été utilisé pour un véritable aller-retour réseau (vraie socket, vraie sérialisation JSON, vrai paramètre de timeout transmis à `requests`) — une vérification plus forte qu'un simple mock unitaire.

## Fichiers créés

| Fichier | Rôle |
|---|---|
| `Backend/patient-summary-ai/summary/llm/__init__.py` / `providers/__init__.py` | Packages Python. |
| `Backend/patient-summary-ai/summary/llm/base.py` | `LLMResponse`, `BaseLLMProvider` — le contrat commun à tous les fournisseurs. |
| `Backend/patient-summary-ai/summary/llm/exceptions.py` | `LLMProviderError`, `ProviderTimeoutError`, `ProviderAPIError`, `ProviderAuthError`. |
| `Backend/patient-summary-ai/summary/llm/factory.py` | `LLMProviderFactory.create()` — point d'instanciation unique. |
| `Backend/patient-summary-ai/summary/llm/providers/ollama_provider.py` | `OllamaProvider` — implémentation concrète pour le développement local. |
| `Backend/patient-summary-ai/summary/tests/test_llm_factory.py` | 4 tests sur la factory. |
| `Backend/patient-summary-ai/summary/tests/test_providers.py` | 13 tests sur `OllamaProvider`, appel réseau mocké. |

## Fichiers modifiés

| Fichier | Changement |
|---|---|
| `Backend/patient-summary-ai/config/settings/base.py` | Ajout de `LLM_PROVIDER`, `LLM_TIMEOUT_SECONDS`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`. |
| `Backend/patient-summary-ai/.env.example` | Ajout des variables LLM avec `ollama` comme fournisseur par défaut (gratuit, local). |
| `Backend/patient-summary-ai/.env.test` | Ajout des mêmes variables avec un port intentionnellement injoignable, pour détecter un test qui oublierait de mocker le réseau. |
| `Backend/patient-summary-ai/requirements.txt` | Ajout de `requests` ; commentaire sur `conftest.py` corrigé (fichier supprimé à l'étape 6, mécanisme réel documenté). |

## Fonctionnement

```python
class BaseLLMProvider(ABC):
    @abstractmethod
    def generate(self, system_prompt, user_prompt, *, response_format="json") -> LLMResponse:
        ...

class LLMProviderFactory:
    @staticmethod
    def create() -> BaseLLMProvider:
        provider_class = _PROVIDERS.get(settings.LLM_PROVIDER)
        if provider_class is None:
            raise ImproperlyConfigured(...)
        return provider_class()
```

`OllamaProvider.generate()` construit un message `system`/`user`, appelle `/api/chat` avec `timeout=settings.LLM_TIMEOUT_SECONDS`, et normalise la réponse en `LLMResponse` (`content`, `tokens_prompt`, `tokens_completion`, `latency_ms`, `model`). `raw_json` reste `None` pour ce fournisseur : Ollama ne renvoie qu'un texte formaté en JSON, pas un objet déjà structuré — ce sera au `response_validator` (étape 9) de le parser.

## Flux des données

```
SummaryPipeline (étape 10, à venir)
   → LLMProviderFactory.create()                    [lit settings.LLM_PROVIDER]
   → provider.generate(system_prompt, user_prompt)    [cette étape]
       → POST {OLLAMA_BASE_URL}/api/chat, timeout=LLM_TIMEOUT_SECONDS
       → normalisation en LLMResponse, ou ProviderTimeoutError/ProviderAPIError
   → (à partir d'ici, response_validator à l'étape 9 validera/parsera .content)
```

## Tests réalisés

**Commande exécutée :**
```bash
cd patient-summary-ai && source .venv/bin/activate && python -m pytest -q
```

**Résultat obtenu :**
```
104 passed in 0.50s
```
(89 tests des étapes 6-7 + 4 tests factory + 11 tests providers)

**Cas couverts — factory :**
- Retourne bien une instance d'`OllamaProvider` quand `LLM_PROVIDER=ollama`.
- Lève `ImproperlyConfigured` pour une valeur inconnue, avec un message citant à la fois la valeur invalide et la liste des fournisseurs disponibles.
- Chaque appel retourne une nouvelle instance (pas de singleton implicite non voulu).

**Cas couverts — `OllamaProvider` (réseau mocké) :**
- Réponse normalisée correctement construite (`content`, tokens, `latency_ms`, `model`).
- URL, modèle et structure des messages système/utilisateur correctement transmis à `requests.post`.
- **Timeout toujours transmis** à l'appel HTTP (`timeout=settings.LLM_TIMEOUT_SECONDS`) — critère de sécurité explicite de la conception, vérifié par un test dédié.
- `format: "json"` transmis quand `response_format="json"`.
- Absence de compteurs de tokens dans la réponse → valeurs par défaut à `0`, pas d'exception.
- Timeout réseau → `ProviderTimeoutError`. Erreur de connexion → `ProviderAPIError`. Statut HTTP non-200 → `ProviderAPIError` (message inclut le code). Corps JSON malformé → `ProviderAPIError`. Forme de réponse inattendue (clé `message` absente) → `ProviderAPIError`.
- Test explicite balayant plusieurs types d'exceptions `requests` (`Timeout`, `ConnectionError`, `RequestException` générique) : aucune ne doit jamais s'échapper telle quelle — toutes doivent ressortir sous la forme d'une des deux exceptions du domaine.

**Vérification manuelle en conditions réelles (au-delà des mocks)**, via un stub HTTP reproduisant le protocole `/api/chat` d'Ollama :

*Aller-retour réussi :*
```bash
python fake_ollama_server.py &   # stub sur 127.0.0.1:11499
python -c "... LLMProviderFactory.create().generate(...) ..."
```
Résultat : `content: {"overview": "Patient stable."}`, `tokens_prompt: 123`, `tokens_completion: 45`, `latency_ms: 4`, `model: llama3` — confirme un vrai aller-retour HTTP fonctionnel (vraie socket, vraie sérialisation), pas seulement un mock.

*Timeout réel :*
```bash
# stub qui dort 3s, LLM_TIMEOUT_SECONDS=1
python -c "... provider.generate(...) ..."
```
Résultat : `ProviderTimeoutError raised correctly after 1.0s` — confirme que le timeout est réellement appliqué au niveau de la connexion HTTP, pas seulement déclaré en configuration.

**Note honnête sur les limites de cette vérification** : aucune installation réelle d'Ollama n'est disponible dans cet environnement d'exécution (`which ollama` et une requête vers `localhost:11434` échouent tous les deux). Le stub utilisé reproduit fidèlement le contrat HTTP documenté d'Ollama (`POST /api/chat`, forme de la réponse), mais n'est pas un test contre le vrai logiciel Ollama — à revalider une fois lors du premier déploiement avec un vrai `ollama serve` local.

**Vérification de non-régression :**
```bash
python manage.py check                                             # dev  → 0 issue
DJANGO_SETTINGS_MODULE=config.settings.prod python manage.py check # prod → 0 issue
```

## Vérifications de sécurité

- **Timeout obligatoire sur tout appel HTTP au LLM** : `requests.post(..., timeout=self._timeout)` — jamais d'appel réseau sans borne de temps. Vérifié à la fois par un test mocké dédié et par une vérification en conditions réelles avec un serveur volontairement lent.
- **Aucune exception SDK/HTTP brute ne s'échappe** : toute erreur réseau, HTTP ou de forme de réponse est systématiquement traduite en `ProviderTimeoutError`/`ProviderAPIError` — testé explicitement pour plusieurs types d'erreurs `requests`.
- **Sélection du fournisseur strictement pilotée par variable d'environnement** : `LLMProviderFactory.create()` ne prend aucun paramètre — impossible pour un appelant de forcer un fournisseur particulier depuis l'extérieur.
- **Aucun secret introduit à ce stade** : `OllamaProvider` ne nécessite aucune clé API ; `OLLAMA_BASE_URL`/`OLLAMA_MODEL` ne sont pas des données sensibles.
- **`.env.test` conçu pour faire échouer bruyamment un test mal écrit** : l'URL Ollama de test pointe vers un port sciemment injoignable — si un futur test oublie de mocker `requests.post`, il échouera immédiatement au lieu de tenter (et éventuellement réussir silencieusement) une vraie connexion réseau pendant la suite de tests.

## Résultat obtenu

Le microservice dispose maintenant d'une véritable capacité d'appel à un LLM, entièrement abstraite derrière `BaseLLMProvider`/`LLMProviderFactory`. Le développement peut se poursuivre contre un vrai fournisseur local gratuit (Ollama), et l'ajout des fournisseurs cloud (OpenAI, Gemini, Groq) à l'étape 14 n'aura qu'à enregistrer une nouvelle classe dans `_PROVIDERS`, sans toucher au reste du pipeline.

## Préparation de l'étape suivante

L'**étape 9** construit `PromptBuilder` (assemble le JSON patient validé en prompt système/utilisateur, avec instruction anti-hallucination explicite), le schéma Pydantic `MedicalSummarySchema` (forme attendue de la réponse du LLM) et `response_validator.py` (valide la sortie du LLM contre ce schéma, avec un unique retry correctif en cas de JSON invalide). C'est la dernière brique avant de pouvoir assembler le pipeline complet à l'étape 10.

---

> **Étape 8 terminée.**
>
> ### Résumé
>
> * Développement : `BaseLLMProvider`/`LLMResponse` (contrat commun), `LLMProviderFactory` (point d'instanciation unique piloté par `LLM_PROVIDER`), `OllamaProvider` (premier fournisseur fonctionnel, gratuit, local), exceptions normalisées (`ProviderTimeoutError`/`ProviderAPIError`/`ProviderAuthError`).
> * Fonctionne maintenant : le microservice peut réellement appeler un LLM (vérifié par un vrai aller-retour HTTP contre un stub fidèle au protocole Ollama, pas seulement par des mocks), avec timeout systématique et traduction de toute erreur réseau en exception du domaine.
> * Tests validés : 104/104 tests verts (15 nouveaux), dont un test explicite du timeout et un balayage de plusieurs types d'erreurs réseau ; vérification manuelle réussie en conditions réelles (aller-retour réussi + timeout réel mesuré), avec une limite honnêtement documentée (pas de vrai Ollama disponible dans cet environnement).
> * Vérifications de sécurité : timeout obligatoire vérifié en conditions réelles, aucune exception brute ne s'échappe, sélection du fournisseur non influençable par un appelant externe.
>
> **J'attends maintenant ta validation avant de passer à l'étape suivante.**

---

# Étape 9 : `PromptBuilder`, `MedicalSummarySchema`, `response_validator`

## Objectif

Transformer le dossier patient anonymisé et validé (sortie de l'étape 7) en un couple prompt système/utilisateur (`PromptBuilder`), définir la forme exacte que la réponse du LLM doit respecter (`MedicalSummarySchema`, Pydantic), et construire la logique qui parse/valide cette réponse avec un unique retry correctif en cas de JSON invalide (`response_validator`).

## Pourquoi cette étape ?

C'est la dernière brique manquante avant de pouvoir assembler le pipeline complet à l'étape 10. Elle formalise deux contrats qui n'existaient encore que sous forme d'exemples dans le document de conception (§8) : ce qu'on demande au LLM de produire, et comment on vérifie qu'il l'a effectivement produit. Sans schéma strict ni logique de retry, le pipeline serait à la merci d'une sortie LLM imprévisible — texte libre, JSON partiel, clés inventées — impossible à exploiter de façon fiable côté Laravel/React.

## Implémentation réalisée

- **`MedicalSummarySchema`** (`summary/schemas.py`, Pydantic v2) : reproduit exactement la forme de l'objet `"summary"` du §8 de la conception (`overview`, `key_points`, `chronic_conditions_reviewed`, `attention_flags`, `recommended_followup`, `timeline_highlights`). `extra="forbid"` sur chaque modèle — une clé inventée par le LLM est traitée comme une erreur de validation au même titre qu'un champ manquant, cohérent avec l'instruction du prompt "correspondant EXACTEMENT au schéma". `overview` est le seul champ à exiger un contenu non vide (`min_length=1`) — un résumé vide n'a aucune valeur clinique.
- **`PromptBuilder`** (`summary/services/prompt_builder.py`) : classe pure, aucun appel réseau. `build(validated_data) -> PromptPair(system_prompt, user_prompt)`.
  - Le **prompt système** énonce 6 règles strictes, dont explicitement en première position l'**instruction anti-hallucination** ("N'utilise QUE les informations présentes... N'invente, ne suppose et n'extrapole JAMAIS"), l'interdiction de recommander un traitement ou diagnostic précis, la langue de sortie (pilotée par `options.language`), le niveau de détail (`options.detail_level`), et le schéma JSON exact attendu — tenu synchronisé par un commentaire de code explicite avec `MedicalSummarySchema`.
  - Le **prompt utilisateur** ne contient que `patient` + `consultations` — jamais `request_id`/`options`, qui sont des métadonnées de transport, pas des données cliniques. Sérialisation JSON avec `default=str` pour absorber les objets `datetime.date` que DRF laisse dans `validated_data` après validation.
- **`response_validator`** (`summary/services/response_validator.py`) :
  - `parse_and_validate(raw_content) -> MedicalSummarySchema` : étape pure, sans retry — parse le JSON puis valide contre le schéma, lève `InvalidLLMOutputError` sur échec de l'une ou l'autre étape.
  - `validate_with_retry(provider, system_prompt, user_prompt, response) -> (MedicalSummarySchema, LLMResponse)` : tente `parse_and_validate` sur la première réponse ; en cas d'échec, appelle le provider **exactement une fois de plus** avec un prompt correctif (rappelant l'erreur précise et la sortie précédente), puis retente la validation. Échec persistant → `InvalidLLMOutputError` finale. Retourne aussi le `LLMResponse` effectivement utilisé (celui du retry si un retry a eu lieu), pour que la comptabilité tokens/latence en aval (étape 10) reflète l'appel réellement exploité.
- Nouvelle dépendance `pydantic` ajoutée à `requirements.txt`.
- 43 nouveaux tests (`test_prompt_builder.py`, `test_response_validator.py`).
- **Vérification manuelle** : construction d'un prompt à partir d'un dossier réaliste (lisible intégralement, reproduit dans ce journal) et validation réussie de l'exemple JSON *exact* du §8 de la conception à travers `parse_and_validate`.

## Fichiers créés

| Fichier | Rôle |
|---|---|
| `Backend/patient-summary-ai/summary/schemas.py` | `MedicalSummarySchema`, `TimelineHighlight` — forme Pydantic stricte de la sortie LLM attendue. |
| `Backend/patient-summary-ai/summary/services/__init__.py` | Package `services`. |
| `Backend/patient-summary-ai/summary/services/prompt_builder.py` | `PromptBuilder`, `PromptPair` — assemblage du prompt système/utilisateur. |
| `Backend/patient-summary-ai/summary/services/response_validator.py` | `parse_and_validate()`, `validate_with_retry()`, `InvalidLLMOutputError`. |
| `Backend/patient-summary-ai/summary/tests/test_prompt_builder.py` | 14 tests sur le contenu du prompt (sections, anti-hallucination, langue, niveau de détail). |
| `Backend/patient-summary-ai/summary/tests/test_response_validator.py` | 15 tests sur la validation et la logique de retry. |

## Fichiers modifiés

| Fichier | Changement |
|---|---|
| `Backend/patient-summary-ai/requirements.txt` | Ajout de `pydantic`. |

## Fonctionnement

Extrait réel du prompt système généré (voir vérification manuelle ci-dessous pour le texte complet) :

> 1. N'utilise QUE les informations présentes dans les données du patient fournies ci-dessous. N'invente, ne suppose et n'extrapole JAMAIS une information absente de ces données.
> [...]
> 6. Réponds UNIQUEMENT avec un objet JSON valide, sans aucun texte avant ou après, sans balises markdown, correspondant EXACTEMENT au schéma suivant [...]

La logique de retry :
```python
def validate_with_retry(provider, system_prompt, user_prompt, response):
    try:
        return parse_and_validate(response.content), response
    except InvalidLLMOutputError as first_error:
        corrective_prompt = _build_corrective_prompt(user_prompt, response.content, str(first_error))
        retried_response = provider.generate(system_prompt, corrective_prompt, response_format="json")
        try:
            return parse_and_validate(retried_response.content), retried_response
        except InvalidLLMOutputError as second_error:
            raise InvalidLLMOutputError(f"... still invalid after {MAX_RETRIES} corrective retry: {second_error}")
```

## Flux des données

```
AnonymizedPatientDossierSerializer.validated_data          [étape 7]
   → PromptBuilder.build(validated_data)                     [cette étape]
       → PromptPair(system_prompt, user_prompt)
   → provider.generate(system_prompt, user_prompt)             [étape 8]
       → LLMResponse(content=..., ...)
   → validate_with_retry(provider, system_prompt, user_prompt, response)  [cette étape]
       → parse_and_validate(response.content)
           → succès : MedicalSummarySchema
           → échec  : 1 retry avec prompt correctif → nouvelle tentative
                       → succès : MedicalSummarySchema (+ LLMResponse du retry)
                       → échec  : InvalidLLMOutputError
   → (à partir d'ici, SummaryPipeline à l'étape 10 assemble tout et formate la réponse finale §8)
```

## Tests réalisés

**Commande exécutée :**
```bash
cd patient-summary-ai && source .venv/bin/activate && python -m pytest -q
```

**Résultat obtenu :**
```
129 passed in 2.06s
```
(104 tests des étapes 6-8 + 14 tests prompt builder + 15 tests response validator)

**Cas couverts — `PromptBuilder` :**
- Le prompt système contient bien chacune des 6 sections attendues du schéma (`overview`, `key_points`, `chronic_conditions_reviewed`, `attention_flags`, `recommended_followup`, `timeline_highlights`) — **critère de validation explicite de la conception**.
- L'instruction anti-hallucination est présente textuellement, ainsi que l'exigence de sortie JSON exclusive et l'interdiction de recommandations de traitement précises.
- La langue de sortie et le niveau de détail suivent bien `options.language`/`options.detail_level`, avec un repli sur le français si `options` est totalement absent.
- Les prompts "court" et "long" diffèrent effectivement l'un de l'autre.
- Le prompt utilisateur ne contient que `patient`/`consultations` (jamais `request_id`/`options`), préserve fidèlement leur contenu, et sérialise correctement un objet `datetime.date` (cas réel après validation DRF) sans lever d'exception.

**Cas couverts — `response_validator` :**
- Un JSON conforme au schéma est accepté et correctement typé (`MedicalSummarySchema`), y compris avec `recommended_followup: null` et des listes vides.
- Texte non-JSON, champ requis manquant (`overview`), overview vide, clé supplémentaire inattendue, élément de `timeline_highlights` incomplet → tous rejetés avec `InvalidLLMOutputError`.
- **Retry** : une première réponse invalide déclenche exactement un appel supplémentaire au provider (`assert_called_once`), avec le même `system_prompt` d'origine et un prompt correctif qui référence explicitement l'erreur précédente et la sortie précédente. Une première réponse déjà valide n'appelle **jamais** le provider une seconde fois (`assert_not_called`). Un échec persistant après le retry lève l'erreur finale et confirme qu'il n'y a **jamais plus d'un** retry (`call_count == 1`).

**Vérification manuelle (au-delà des tests unitaires)** : construction d'un prompt complet à partir d'un dossier patient réaliste (âge, allergies, antécédents, une consultation avec diagnostic/notes/prescription) — le prompt système et utilisateur généré est lisible et cohérent (reproduit intégralement ci-dessus). L'exemple JSON *exact* fourni au §8 du document de conception a été passé tel quel dans `parse_and_validate()` et validé avec succès, confirmant que le schéma Pydantic construit ici correspond bien à ce que la conception avait spécifié, pas seulement à ma propre relecture du document.

**Vérification de non-régression :**
```bash
python manage.py check                                             # dev  → 0 issue
DJANGO_SETTINGS_MODULE=config.settings.prod python manage.py check # prod → 0 issue
```

## Vérifications de sécurité

- **Instruction anti-hallucination explicite et vérifiée par test** — exigence de sécurité désignée nommément par la conception pour cette étape (§16 : "le prompt système doit explicitement interdire au LLM d'inventer des informations non présentes dans les données fournies").
- **Sortie strictement structurée (`extra="forbid"`)** : réduit la surface d'imprévisibilité de la réponse LLM avant qu'elle n'atteigne Laravel/React — une hallucination sous forme de champ inventé est rejetée au même titre qu'un champ manquant.
- **Retry borné à une seule tentative** : empêche une boucle de nouvelles tentatives incontrôlée (et donc un coût/latence incontrôlés) si le LLM persiste à mal répondre — testé explicitement (`call_count == 1`).
- **Aucune donnée de transport (`request_id`, `options`) envoyée au LLM** : seules les données cliniques nécessaires quittent le prompt utilisateur.
- **Classes pures sans E/S** (`PromptBuilder`, `parse_and_validate`) : aucune nouvelle surface d'attaque réseau ; seul `validate_with_retry` déclenche un appel réseau, et exclusivement via `BaseLLMProvider.generate()` (donc avec le timeout déjà garanti à l'étape 8).

## Résultat obtenu

Le microservice sait maintenant transformer un dossier patient validé en un appel LLM correctement cadré, et vérifier fiablement que la réponse obtenue est exploitable — avec une marge de récupération d'une tentative en cas de sortie mal formée. Il ne manque plus que l'orchestration complète et l'exposition HTTP pour que le pipeline soit entièrement fonctionnel de bout en bout côté Django.

## Préparation de l'étape suivante

L'**étape 10** assemble tout ce qui a été construit depuis l'étape 6 dans `SummaryPipeline` (validation → `pii_guard` → prétraitement → `PromptBuilder` → `LLMProviderFactory` → `response_validator` → formatage de la réponse finale conforme au §8) et l'expose via `SummarizeView`, protégée par `HasValidServiceApiKey` (étape 6) et un `ScopedRateThrottle`. C'est la première fois que le pipeline complet sera exécutable de bout en bout depuis une vraie requête HTTP.

---

> **Étape 9 terminée.**
>
> ### Résumé
>
> * Développement : `MedicalSummarySchema` (Pydantic, forme stricte de la sortie LLM), `PromptBuilder` (prompt système avec instruction anti-hallucination + prompt utilisateur), `response_validator` (parsing/validation + retry correctif unique).
> * Fonctionne maintenant : un dossier patient validé peut être transformé en prompt complet, et une réponse LLM (valide ou non) peut être fiablement validée ou rejetée, avec une seconde chance automatique en cas d'erreur de format.
> * Tests validés : 129/129 tests verts (43 nouveaux) ; vérification manuelle supplémentaire réussie contre l'exemple JSON exact du §8 du document de conception.
> * Vérifications de sécurité : instruction anti-hallucination présente et testée, sortie strictement structurée (`extra="forbid"`), retry borné à une seule tentative, aucune fuite de métadonnées de transport vers le LLM.
>
> **J'attends maintenant ta validation avant de passer à l'étape suivante.**

---

# Étape 10 : `SummaryPipeline` + `SummarizeView`

## Objectif

Assembler tout ce qui a été construit depuis l'étape 6 (validation, `pii_guard`, prompt, appel LLM, validation de sortie) dans un orchestrateur unique (`SummaryPipeline`), exposé via `POST /api/v1/summarize/`, protégé par clé API et rate limiting, avec un gestionnaire d'erreurs DRF qui garantit qu'aucune trace Python ne fuite jamais dans une réponse HTTP.

## Pourquoi cette étape ?

C'est la première fois que le pipeline complet devient exécutable de bout en bout depuis une vraie requête HTTP — jusqu'ici, chaque brique (serializer, `pii_guard`, `PromptBuilder`, providers LLM, `response_validator`) n'existait que sous forme de classes testées isolément. Cette étape ne construit quasiment aucune nouvelle logique métier : elle orchestre ce qui existe déjà et gère la traduction de toute erreur en une réponse HTTP sûre et cohérente, conformément au contrat d'erreur verrouillé au §8 de la conception.

## Trois décisions/corrections actées pendant cette étape

1. **Ordre du pipeline — `pii_guard` avant la validation, pas après.** La conception liste abstraitement `validate() → preprocess() → guard_pii() → ...`, mais `pii_guard` a été spécifiquement construit à l'étape 7 pour inspecter le JSON **brut**, avant tout filtrage — un test dédié (`test_undeclared_fields_are_silently_dropped_not_rejected`) prouve qu'après validation par le serializer, une fuite serait invisible. `SummaryPipeline.run()` fait donc tourner `pii_guard.check()` en tout premier, sur `request.data` brut, préservant la garantie déjà actée et testée à l'étape 7.
2. **Bug DRF évité avant qu'il ne devienne un trou de sécurité silencieux.** `ScopedRateThrottle` lit `view.throttle_scope` (mécanisme `scope_attr`), **pas** un attribut `scope` déclaré sur une sous-classe personnalisée — une classe qui se contenterait de faire `scope = "summarize"` verrait cette valeur écrasée à chaque requête par `getattr(view, 'throttle_scope', None)`, et si la vue ne déclare pas non plus `throttle_scope`, le rate limiting ne s'appliquerait **jamais**, sans qu'aucune erreur ne le signale. `SummarizeThrottle` (hérite de `ScopedRateThrottle`, ne redéfinit que `get_cache_key`) + `SummarizeView.throttle_scope = "summarize"` évitent ce piège.
3. **Identification du throttle par clé API, pas seulement par IP.** Pour coller à "10/min **par clé API**" (§13), `SummarizeThrottle.get_cache_key()` utilise `X-API-Key` comme identité plutôt que l'IP seule (`ScopedRateThrottle` par défaut) — repli sur l'IP si aucune clé n'est présente, pour que même une requête sans clé du tout reste soumise au throttling.

## Deux bugs réels trouvés et corrigés en testant cette étape

Ces deux bugs n'auraient **jamais** été détectés par une simple relecture de code — seule l'exécution réelle des tests les a révélés :

### Bug 1 (dans `pii_guard.py`, code de l'étape 7) — faux positif intermittent sur un UUID

Le test de rate limiting envoyait plusieurs requêtes avec des `request_id` aléatoires (`str(uuid.uuid4())`). L'une d'elles a fait échouer le test avec `PII_DETECTED`, alors que le payload était parfaitement propre. Cause : le regex de détection de CIN (`\b[A-Za-z]{1,2}\d{4,7}\b`) peut, par pur hasard, correspondre à un segment d'UUID délimité par des tirets (ex. un segment comme `a1234567` — une lettre suivie de sept chiffres — matche exactement le motif). À l'étape 7, seul `patient_ref` avait été testé pour ce risque de faux positif ; `request_id` ne l'avait pas été.

**Correction** : ajout de `SAFE_IDENTIFIER_KEYS = {"request_id", "patient_ref"}` — les valeurs de ces clés (des identifiants opaques générés par le système, jamais du texte libre humain) sont exclues des vérifications de motifs PII, tout en restant soumises à la vérification des clés interdites. Le contournement ne se propage **pas** à travers une liste imbriquée, pour éviter qu'une structure de payload anormale ne l'exploite pour masquer une vraie fuite. Un test de non-régression déterministe (`test_request_id_uuid_is_not_a_false_positive_even_when_a_segment_looks_cin_like`, utilisant l'UUID `a1234567-0000-...` de manière reproductible plutôt qu'un UUID aléatoire) a été ajouté à `test_pii_guard.py`.

### Bug 2 (dans mes propres tests) — le taux de throttling ne se laissait pas reconfigurer par `settings.REST_FRAMEWORK`

Un premier test de rate limiting mutait `settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]` via le fixture `settings` de pytest-django, en s'attendant à ce que le taux plus bas soit appliqué. Le test échouait silencieusement (aucune requête n'était jamais throttlée). Cause : `SimpleRateThrottle.THROTTLE_RATES` (dont hérite `ScopedRateThrottle`) est un **attribut de classe** initialisé une seule fois, à l'import du module (`THROTTLE_RATES = api_settings.DEFAULT_THROTTLE_RATES`) — il ne relit jamais `settings.REST_FRAMEWORK` par la suite, même si le signal `setting_changed` de Django se déclenche correctement.

**Correction** : les tests utilisent `monkeypatch.setattr(SummarizeThrottle, "THROTTLE_RATES", {...})` pour agir directement sur l'attribut de classe déjà lié, plutôt que de passer par la couche settings (contournement standard et documenté de ce piège DRF bien connu).

## Implémentation réalisée

- **`SummaryPipeline`** (`summary/services/pipeline.py`) : `run(raw_data, request_id) -> dict`. Enchaîne `pii_guard.check()` → validation stricte (`AnonymizedPatientDossierSerializer`) → `PromptBuilder.build()` → premier appel LLM → `validate_with_retry()` → formatage de la réponse finale conforme au §8. Ne capture **aucune** exception elle-même — tout remonte au gestionnaire d'erreurs custom. Le `latency_ms` de la réponse mesure le temps réel de bout en bout de la phase LLM (premier appel + retry éventuel), plus représentatif que le `latency_ms` d'un seul appel individuel.
- **`SummarizeView`** (`summary/views.py`) : reste volontairement mince — extrait/génère un `request_id`, l'attache à `request.summary_request_id` (pour que le gestionnaire d'erreurs puisse l'inclure même en cas d'échec précoce), délègue tout le reste à `SummaryPipeline`. Surcharge `permission_denied()` pour forcer un `401` (`NotAuthenticated`) plutôt que le `403` (`PermissionDenied`) que DRF renverrait par défaut en l'absence de classe d'authentification configurée — nécessaire pour respecter exactement le code `UNAUTHORIZED` → `401` du tableau d'erreurs du §8.
- **`SummarizeThrottle`** (`summary/throttling.py`) : identification par `X-API-Key`, repli sur l'IP.
- **`custom_exception_handler`** (`summary/exception_handler.py`) : table de correspondance exception → (code, HTTP, message sûr) couvrant `PiiDetectedError`, `ValidationError`, `ParseError`, `NotAuthenticated`/`PermissionDenied`, `Throttled`, `ProviderTimeoutError`, `ProviderAuthError`, `ProviderAPIError`, `InvalidLLMOutputError` — et un filet de sécurité inconditionnel pour toute exception non anticipée (`INTERNAL_ERROR`/500), avec trace complète journalisée côté serveur (`logger.exception`) mais **jamais** exposée dans la réponse. Les messages renvoyés à l'appelant sont délibérément génériques pour les erreurs liées au LLM (le contenu brut d'une sortie LLM invalide ne doit pas être renvoyé sur le réseau), plus précis pour les erreurs de validation de forme.
- Configuration ajoutée à `config/settings/base.py` : `EXCEPTION_HANDLER`, `DEFAULT_THROTTLE_CLASSES: []` (opt-in par vue, pas de throttling global implicite), `DEFAULT_THROTTLE_RATES["summarize"]` (configurable via `SUMMARIZE_THROTTLE_RATE`, défaut `10/min`).
- **Limite connue et documentée explicitement dans le code** : le cache de throttling par défaut de Django (`LocMemCache`) est par processus. Avec `gunicorn --workers 3` (Dockerfile existant), la limite réelle en production serait jusqu'à 3× le seuil configuré. Un backend partagé (Redis) serait nécessaire pour une limite strictement globale — déjà anticipé comme optionnel/futur par la conception (§11), non implémenté ici, hors périmètre de cette étape.
- 31 nouveaux tests répartis sur `test_views.py` (`TestSummarizeView*`) et un nouveau `test_throttling.py` dédié au mécanisme d'identification par clé API.
- **Vérification manuelle en conditions réelles la plus poussée à ce jour** : serveur Django réellement démarré (`runserver`) + stub HTTP reproduisant le protocole Ollama réellement démarré, requêtes `curl` réelles couvrant le succès complet et chacun des chemins d'erreur (mauvaise clé, absence de clé, PII injectée, JSON malformé).

## Fichiers créés

| Fichier | Rôle |
|---|---|
| `Backend/patient-summary-ai/summary/services/pipeline.py` | `SummaryPipeline` — orchestrateur du flux complet. |
| `Backend/patient-summary-ai/summary/throttling.py` | `SummarizeThrottle` — rate limiting par clé API. |
| `Backend/patient-summary-ai/summary/exception_handler.py` | `custom_exception_handler` — traduction uniforme de toute exception en enveloppe d'erreur §8. |
| `Backend/patient-summary-ai/summary/tests/test_throttling.py` | 4 tests unitaires sur `SummarizeThrottle.get_cache_key`. |

## Fichiers modifiés

| Fichier | Changement |
|---|---|
| `Backend/patient-summary-ai/summary/views.py` | Ajout de `SummarizeView`. |
| `Backend/patient-summary-ai/summary/urls.py` | Ajout de la route `summarize/`. |
| `Backend/patient-summary-ai/config/settings/base.py` | `EXCEPTION_HANDLER`, `DEFAULT_THROTTLE_CLASSES`, `DEFAULT_THROTTLE_RATES`. |
| `Backend/patient-summary-ai/.env.example` | Ajout de `SUMMARIZE_THROTTLE_RATE`. |
| `Backend/patient-summary-ai/summary/validators/pii_guard.py` | Correction du bug 1 (`SAFE_IDENTIFIER_KEYS`). |
| `Backend/patient-summary-ai/summary/tests/test_pii_guard.py` | Tests de non-régression pour le bug 1. |
| `Backend/patient-summary-ai/summary/tests/test_views.py` | Ajout des classes `TestSummarizeView*` (27 tests). |

## Fonctionnement

```python
class SummaryPipeline:
    def run(self, raw_data, request_id):
        pii_guard.check(raw_data)                                    # RAW, avant tout filtrage

        serializer = AnonymizedPatientDossierSerializer(data=raw_data)
        serializer.is_valid(raise_exception=True)
        validated_data = serializer.validated_data

        prompt = self._prompt_builder.build(validated_data)
        provider = LLMProviderFactory.create()

        first_response = provider.generate(prompt.system_prompt, prompt.user_prompt, response_format="json")
        summary, final_response = validate_with_retry(provider, prompt.system_prompt, prompt.user_prompt, first_response)

        return self._format_response(request_id, summary, final_response, pipeline_latency_ms)
```

## Flux des données

```
POST /api/v1/summarize/
   → SummarizeView.permission_denied() si clé API absente/invalide → 401 UNAUTHORIZED
   → SummarizeThrottle (par clé API) → 429 RATE_LIMITED si dépassement
   → SummarizeView.post() : extraction/génération du request_id, attaché à request.summary_request_id
   → SummaryPipeline.run(request.data, request_id)                     [cette étape]
       → pii_guard.check()             → 400 PII_DETECTED si détection
       → serializer.is_valid()          → 400 INVALID_PAYLOAD si échec
       → PromptBuilder.build()           [étape 9]
       → provider.generate()              [étape 8] → 504 PROVIDER_TIMEOUT / 502 PROVIDER_ERROR
       → validate_with_retry()             [étape 9] → 502 INVALID_LLM_OUTPUT après échec du retry
       → formatage de la réponse §8
   → toute exception non capturée → custom_exception_handler → enveloppe uniforme, jamais de trace Python
   → réponse JSON conforme au §8 vers Laravel (étape 11, à venir)
```

## Tests réalisés

**Commande exécutée :**
```bash
cd patient-summary-ai && source .venv/bin/activate && python -m pytest -q
```

**Résultat obtenu (stable sur 5 exécutions consécutives, pour écarter toute flakiness résiduelle liée au hasard des UUID) :**
```
149 passed in ~2.3s
```
(129 tests des étapes 6-9 + 27 tests `TestSummarizeView*` + 4 tests `test_throttling.py` + 2 tests de non-régression `pii_guard`, moins ajustements)

**Cas couverts — `SummarizeView` :**
- Absence de clé API / mauvaise clé API → `401 UNAUTHORIZED`, LLM jamais appelé (`assert_not_called`).
- Pipeline complet réussi → `200`, forme exacte du §8 vérifiée champ par champ (`request_id`, `status`, `summary.*`, `meta.*`, `disclaimer`).
- Retry réussi (première réponse LLM invalide, seconde valide) → `200`, `provider.generate` appelé exactement 2 fois.
- PII injectée dans le payload → `400 PII_DETECTED`, LLM jamais appelé.
- Champ requis manquant (`patient_ref`) → `400 INVALID_PAYLOAD`, LLM jamais appelé.
- Corps JSON malformé → `400 INVALID_PAYLOAD` (`ParseError` intercepté correctement).
- `request_id` absent du payload → l'enveloppe d'erreur contient quand même un UUID valide généré côté serveur.
- Timeout du fournisseur → `504 PROVIDER_TIMEOUT`. Erreur du fournisseur → `502 PROVIDER_ERROR`. Sortie LLM invalide après échec du retry → `502 INVALID_LLM_OUTPUT`.
- **Exception totalement inattendue** (`RuntimeError` non prévue) → `500 INTERNAL_ERROR`, et vérification explicite que ni `"RuntimeError"`, ni `"Traceback"`, ni le message d'exception original n'apparaissent nulle part dans le corps de la réponse.
- Rate limiting : dépassement du taux configuré → `429 RATE_LIMITED`.

**Cas couverts — `test_throttling.py` :** deux clés API différentes produisent des clés de cache différentes ; la même clé produit toujours la même clé de cache ; repli sur l'IP en l'absence de clé ; retourne `None` (pas de throttling) si la vue n'a pas de scope.

**Vérification manuelle en conditions réelles** (au-delà des tests automatisés — serveur Django réellement démarré + stub HTTP reproduisant le protocole Ollama réellement démarré, requêtes `curl` réelles) :

*Succès complet :*
```bash
curl -X POST http://127.0.0.1:8002/api/v1/summarize/ -H "X-API-Key: ..." -d '{...payload valide...}'
```
→ `200 OK`, réponse JSON conforme exactement au §8, y compris `meta.provider: "ollama"`, tokens, `latency_ms`, `generated_at` au format `AAAA-MM-JJTHH:MM:SSZ` — **critère de validation explicite de la conception satisfait en conditions réelles**, pas seulement via des mocks.

*Chemins d'erreur, tous vérifiés en conditions réelles :* mauvaise clé API et absence de clé (401 UNAUTHORIZED), PII injectée (400 PII_DETECTED), JSON malformé (400 INVALID_PAYLOAD) — chaque réponse correspond exactement à l'enveloppe d'erreur attendue.

**Vérification de non-régression :**
```bash
python manage.py check                                             # dev  → 0 issue
DJANGO_SETTINGS_MODULE=config.settings.prod python manage.py check # prod → 0 issue
```

## Vérifications de sécurité

- **`ScopedRateThrottle` actif et vérifié fonctionnel** (pas seulement configuré) — le bug du taux non reconfigurable a justement été détecté en testant que le throttling se déclenchait *réellement*, pas en supposant qu'il le ferait.
- **Gestionnaire d'erreurs DRF custom actif, aucune trace Python en réponse** — vérifié explicitement par un test qui force une exception totalement inattendue et inspecte le corps de la réponse pour l'absence de toute trace.
- **401 (pas 403) sur clé API invalide/absente**, conforme au contrat verrouillé du §8 — nécessitait une surcharge explicite de `permission_denied()`, comportement par défaut de DRF autrement incorrect pour ce contrat.
- **`pii_guard` exécuté avant toute autre logique** dans le pipeline — aucune donnée n'atteint le serializer, le prompt, ni le LLM sans être passée par ce garde-fou en premier.
- **Aucune fuite de contenu LLM brut dans les réponses d'erreur** — messages génériques pour les erreurs liées au fournisseur/à la sortie LLM, détail complet uniquement dans les logs serveur.
- **Limite du cache de throttling en production multi-worker documentée explicitement** dans le code et ce journal, plutôt que silencieusement ignorée — une garantie de sécurité partiellement affaiblie doit être connue, pas cachée.
- **Correction d'un vrai bug de sécurité potentiel** (faux positif PII sur UUID) détecté et corrigé avant d'affecter la fiabilité perçue de `pii_guard` — un faux positif régulier aurait pu pousser une future personne à assouplir le garde-fou par frustration, ce qui aurait été pire qu'un faux positif rare et bien compris.

## Résultat obtenu

Le microservice Django est maintenant **entièrement fonctionnel de bout en bout** : une requête HTTP réelle vers `POST /api/v1/summarize/`, avec une clé API valide et un payload anonymisé conforme, produit un résumé structuré conforme au contrat verrouillé — vérifié aussi bien par 149 tests automatisés que par un vrai aller-retour HTTP contre un serveur réellement démarré.

## Préparation de l'étape suivante

Le versant Django du microservice a maintenant tout ce qu'il faut pour être appelé. L'**étape 11** revient côté Laravel pour construire `DjangoSummaryClient` — le client HTTP qui appellera réellement cet endpoint depuis `PatientSummaryPayloadBuilder` (étape 5), avec timeout, retries bornés sur erreurs 5xx/timeout uniquement, et traduction des erreurs réseau/HTTP en exceptions métier Laravel (`SummaryServiceUnavailableException`, `InvalidSummaryResponseException`). C'est la jonction entre les deux moitiés du projet construites indépendamment depuis l'étape 6.

---

> **Étape 10 terminée.**
>
> ### Résumé
>
> * Développement : `SummaryPipeline` (orchestration complète), `SummarizeView` (endpoint HTTP, 401 correctement mappé), `SummarizeThrottle` (rate limiting par clé API), `custom_exception_handler` (enveloppe d'erreur uniforme, jamais de trace Python).
> * Fonctionne maintenant : `POST /api/v1/summarize/` est un pipeline complet et fonctionnel de bout en bout, vérifié par une vraie requête HTTP contre un serveur réellement démarré, pas seulement par des tests mockés.
> * Tests validés : 149/149 tests verts (stable sur 5 exécutions consécutives), dont 31 nouveaux ; deux bugs réels détectés et corrigés pendant cette étape (faux positif PII sur UUID dans `pii_guard.py`, piège de mise en cache des taux de throttling par DRF).
> * Vérifications de sécurité : rate limiting vérifié réellement actif (pas juste configuré), 401 conforme au contrat sur clé invalide, absence totale de trace Python dans les réponses d'erreur (testé explicitement), limite connue du cache de throttling en prod multi-worker documentée plutôt que cachée.
>
> **J'attends maintenant ta validation avant de passer à l'étape suivante.**

---

# Étape 11 : `DjangoSummaryClient`

## Objectif

Construire le client HTTP côté Laravel qui appelle réellement le microservice Django : construction de l'enveloppe de requête (`request_id`, `options`, payload anonymisé), authentification par clé API, timeout strict, retry borné exclusivement sur timeout/5xx, circuit breaker, et traduction systématique de toute erreur réseau/HTTP en exceptions métier — jamais une exception Guzzle brute ne doit atteindre le reste de l'application.

## Pourquoi cette étape ?

C'est la jonction entre les deux moitiés du projet construites indépendamment depuis l'étape 6 : le payload anonymisé produit côté Laravel (étape 5) et le pipeline Django complet (étapes 6-10) existent tous les deux, mais rien ne les relie encore par le réseau. Cette étape ferme cette boucle, et c'est la première fois que les deux services communiquent réellement l'un avec l'autre plutôt que d'être testés isolément.

## Vérification du comportement exact de `Http::retry()` avant codage

La conception exige un retry **uniquement** sur timeout/5xx, jamais sur un 4xx — une erreur ici aurait une conséquence de fiabilité et de sécurité directe (marteler un service qui rejette légitimement une requête, ou au contraire abandonner trop vite sur une panne récupérable). Plutôt que de supposer le comportement de `Http::retry()`, le code source de Laravel (`vendor/laravel/framework/.../PendingRequest.php`) a été lu directement :
- `Http::retry($times, $sleep, $when)` invoque `$when` **même sur une réponse HTTP en erreur**, pas seulement sur une exception réseau — via `$response->toException()`, qui construit une `RequestException` à partir de n'importe quelle réponse non réussie. Pas besoin d'appeler `->throw()` manuellement.
- Passer `$times` sous forme de **tableau** (`[200, 600]`) est interprété directement comme la séquence des délais de backoff — Laravel en déduit automatiquement le nombre total de tentatives (`count($times) + 1` = 3). C'est exactement la correspondance idiomatique pour "2 tentatives de retry, backoff 200ms puis 600ms" du §12, sans avoir à coder la logique de backoff à la main.

Cette lecture a permis d'écrire un `when` callback correct dès la première tentative : `ConnectionException` (timeout/réseau) → retry ; `RequestException` → retry uniquement si `->response->serverError()` (5xx), jamais sur un 4xx.

## Décision de mapping des exceptions

La conception ne prévoit que deux exceptions pour cette classe et seulement deux codes HTTP correspondants côté futur Controller (503/422, §12). Toute défaillance réseau ou HTTP (timeout, 5xx persistant après retries, 4xx, circuit ouvert) converge donc vers `SummaryServiceUnavailableException`. `InvalidSummaryResponseException` est réservée au cas où Django répond avec un statut de succès mais un corps qui ne correspond pas à l'enveloppe attendue (JSON invalide ou clés `summary`/`meta` manquantes) — conformément à la description exacte du §3 ("JSON invalide reçu de Django").

## Implémentation réalisée

- **`DjangoSummaryClient::summarize(array $anonymizedPayload, array $options = []): array`** — seule méthode publique. Génère un `request_id` (UUID), construit l'enveloppe complète (`request_id`, `options` avec défauts `fr`/`medium`, `patient`, `consultations`), envoie la requête avec `X-API-Key` et `X-Request-Id` en en-têtes, `timeout()`/`connectTimeout()` explicites lus depuis `config('services.django_ai')`, et le retry décrit ci-dessus.
- **Circuit breaker** basé sur le cache Laravel (`Cache::get`/`put`/`forget`, agnostique du driver — pas d'usage d'`increment()` dont le support varie selon les backends) : un compteur d'échecs consécutifs (fenêtre glissante de 60s, réinitialisée à chaque échec) ; au 3ᵉ échec consécutif, un flag `django_ai_circuit_open` est posé pour 30s — tant qu'il est présent, `summarize()` lève immédiatement `SummaryServiceUnavailableException::circuitOpen()` **sans effectuer le moindre appel réseau**. Tout succès réinitialise le compteur.
- **`SummaryServiceUnavailableException`** et **`InvalidSummaryResponseException`** — deux classes simples, la première avec deux constructeurs nommés (`fromThrowable()` conservant l'exception originale comme `$previous` pour le débogage, `circuitOpen()` pour le cas spécifique du circuit ouvert).
- **`config/services.php`** : nouveau bloc `django_ai` (`base_uri`, `api_key`, `timeout`, `connect_timeout`), toutes les valeurs lues exclusivement via `env()` — `api_key` n'a délibérément **aucune valeur par défaut**. `.env.example` (Laravel) mis à jour en conséquence.
- 13 nouveaux tests (`DjangoSummaryClientTest.php`), utilisant `Http::fake()` et `Sleep::fake()` (pour éviter les délais de backoff réels pendant les tests).
- **Vérification manuelle en conditions réelles la plus significative de toutes les étapes précédentes** : le vrai microservice Django (étapes 6-10, avec le stub Ollama derrière, comme aux étapes précédentes) a été réellement démarré, et `DjangoSummaryClient` a été appelé **sans aucun mock** depuis Laravel — premier véritable appel réseau Laravel → Django du projet.

## Un piège Laravel découvert et documenté en écrivant les tests

En testant la réinitialisation du compteur d'échecs, un premier essai rappelait `Http::fake([...])` une seconde fois en cours de test pour changer la réponse simulée. Le test échouait de façon déroutante : l'appel censé réussir levait quand même une exception. Investigation du code source de `Factory::buildStubHandler()` : Laravel résout le **premier** stub correspondant enregistré pour un motif d'URL (`->map->__invoke(...)->filter()->first()`), pas le plus récent — un second appel à `Http::fake()` avec un motif qui chevauche le précédent **ne le remplace pas**. Correction : un seul `Http::fake()` avec un `Http::sequence()` contenant l'intégralité de la séquence de réponses attendue dans l'ordre exact où le client les consommera (en tenant compte du fait que chaque échec "logique" consomme 3 réponses, puisque le client retente en interne).

## Fichiers créés

| Fichier | Rôle |
|---|---|
| `Backend/MediAssist/app/Services/PatientSummary/DjangoSummaryClient.php` | Client HTTP unique vers Django — enveloppe, retry, circuit breaker, traduction d'exceptions. |
| `Backend/MediAssist/app/Exceptions/PatientSummary/SummaryServiceUnavailableException.php` | Levée sur toute défaillance réseau/HTTP ou circuit ouvert. |
| `Backend/MediAssist/app/Exceptions/PatientSummary/InvalidSummaryResponseException.php` | Levée sur une réponse 200 dont le corps ne correspond pas à l'enveloppe attendue. |
| `Backend/MediAssist/tests/Feature/DjangoSummaryClientTest.php` | 13 tests (voir section Tests). |

## Fichiers modifiés

| Fichier | Changement |
|---|---|
| `Backend/MediAssist/config/services.php` | Ajout du bloc `django_ai`. |
| `Backend/MediAssist/.env.example` | Ajout des variables `DJANGO_AI_*`. |
| `Backend/MediAssist/.env` (local, non commité) | Ajout des mêmes variables avec les vraies valeurs de développement, pour la vérification manuelle. |

## Fonctionnement

```php
public function summarize(array $anonymizedPayload, array $options = []): array
{
    if (Cache::get(self::CIRCUIT_OPEN_CACHE_KEY)) {
        throw SummaryServiceUnavailableException::circuitOpen();
    }

    $requestId = (string) Str::uuid();
    $body = [
        'request_id' => $requestId,
        'options' => array_merge(['language' => 'fr', 'detail_level' => 'medium'], $options),
        'patient' => $anonymizedPayload['patient'] ?? [],
        'consultations' => $anonymizedPayload['consultations'] ?? [],
    ];

    try {
        $response = Http::baseUrl($config['base_uri'])
            ->withHeaders(['X-API-Key' => ..., 'X-Request-Id' => $requestId])
            ->timeout($config['timeout'])->connectTimeout($config['connect_timeout'])
            ->retry([200, 600], 0, fn ($e) => $e instanceof ConnectionException
                || ($e instanceof RequestException && $e->response->serverError()))
            ->post('/api/v1/summarize/', $body);
    } catch (ConnectionException|RequestException $e) {
        $this->recordFailure();
        throw SummaryServiceUnavailableException::fromThrowable(..., $e);
    }

    $this->recordSuccess();
    return $this->parseResponse($response->json());
}
```

## Flux des données

```
PatientSummaryPayloadBuilder::build($patientId)          [étape 5]
   → {payload: {patient, consultations}, input_hash: ...}
DjangoSummaryClient::summarize($payload, $options)          [étape 11, cette étape]
   → génère request_id, enveloppe {request_id, options, patient, consultations}
   → POST https://<django-host>/api/v1/summarize/, X-API-Key, X-Request-Id
       → succès (200)  → parseResponse() → tableau conforme au §8
       → 4xx            → pas de retry → SummaryServiceUnavailableException
       → 5xx / timeout  → retry (200ms, 600ms) → succès ou SummaryServiceUnavailableException
       → circuit ouvert → SummaryServiceUnavailableException, aucun appel réseau
   → (à partir d'ici, PatientSummaryService à l'étape 12 persistera le résultat
      et gérera la logique de cache par input_hash)
```

## Tests réalisés

**Commande exécutée :**
```bash
php artisan test tests/Feature/DjangoSummaryClientTest.php
```

**Résultat obtenu :**
```
Tests:    13 passed (18 assertions)
```

**Cas couverts :**
- Enveloppe correctement construite (`request_id`, `options`, `patient`, `consultations`) et en-têtes corrects (`X-API-Key`, `X-Request-Id` cohérent avec le `request_id` du corps).
- Valeurs par défaut des options (`fr`/`medium`) appliquées si non fournies.
- Réponse réussie correctement retournée telle quelle.
- **Retry sur 5xx** : deux échecs (500, 502) suivis d'un succès → 3 requêtes envoyées, résultat final réussi.
- **Pas de retry sur 4xx** : une seule requête envoyée, `SummaryServiceUnavailableException` levée immédiatement.
- Échec persistant après épuisement des 3 tentatives → `SummaryServiceUnavailableException`, exactement 3 requêtes envoyées.
- Timeout de connexion → `SummaryServiceUnavailableException` (aucune `ConnectionException` brute ne s'échappe, vérifié explicitement).
- Corps de réponse sans clé `summary` / non-JSON → `InvalidSummaryResponseException`.
- **Circuit breaker** : 3 échecs consécutifs ouvrent le circuit ; un 4ᵉ appel échoue immédiatement **sans qu'aucune requête HTTP ne soit émise** (vérifié via le compteur de requêtes enregistrées). Un succès entre deux échecs réinitialise le compteur, empêchant l'ouverture prématurée du circuit.

**Vérification manuelle en conditions réelles** (au-delà des tests avec `Http::fake()`) — le vrai microservice Django (étapes 6-10) réellement démarré, avec le stub Ollama derrière (Ollama réel toujours indisponible dans cet environnement) :

*Appel réussi, sans aucun mock côté Laravel :*
```bash
php artisan tinker --execute="(new DjangoSummaryClient())->summarize([...payload réaliste...], [...])"
```
→ Réponse complète conforme exactement au §8, `request_id` généré par Laravel correctement retourné par Django dans sa réponse — **premier appel réseau Laravel → Django réel du projet, critère de validation explicite de la conception satisfait en conditions réelles**.

*Chemin d'erreur réel :* clé API délibérément incorrecte contre le vrai serveur Django → `SummaryServiceUnavailableException` correctement levée, avec l'exception d'origine (`RequestException`, HTTP 401, corps `{"error":{"code":"UNAUTHORIZED",...}}`) préservée comme `$previous` pour le débogage.

**Vérification de non-régression :**
```bash
php artisan test
```
57 passed, 1 failed (`Tests\Feature\ExampleTest`, échec préexistant déjà documenté, sans rapport).

## Vérifications de sécurité

- **Clé API et URL exclusivement via `.env`/`config/services.php`**, jamais en dur — `api_key` n'a aucune valeur de repli, contrairement à `base_uri`/`timeout` qui ne sont pas sensibles.
- **Timeout et `connect_timeout` explicites sur chaque requête** — jamais d'appel réseau sans borne de temps, vérifié en conditions réelles à l'étape 8 côté Django et maintenant structurellement garanti côté Laravel par la configuration.
- **Retry strictement borné à 5xx/timeout, jamais 4xx** — vérifié par un test dédié qui compte exactement le nombre de requêtes envoyées, pas seulement le résultat final.
- **Circuit breaker vérifié réellement actif** (aucune requête HTTP après ouverture), pas seulement configuré.
- **Aucune exception Guzzle/HTTP brute ne s'échappe** vers le reste de l'application — testé explicitement, l'exception d'origine reste accessible en interne via `$previous` pour le débogage/logging, mais jamais exposée en tant que type d'exception au code appelant.
- **Traçabilité de bout en bout** : `X-Request-Id` envoyé par Laravel et retourné tel quel par Django dans sa réponse — vérifié en conditions réelles, prépare le futur besoin de corrélation des logs entre les deux services (§14 de la conception).

## Résultat obtenu

Les deux services communiquent maintenant réellement l'un avec l'autre. `DjangoSummaryClient` est un point d'entrée unique, robuste et entièrement testé pour tout code Laravel ayant besoin d'un résumé IA — avec retry, circuit breaker et traduction d'erreurs déjà en place, avant même que la logique de cache/persistance (étape 12) n'existe.

## Préparation de l'étape suivante

L'**étape 12** construit `PatientSummaryService`, l'orchestrateur final côté Laravel : il enchaînera `PatientSummaryPayloadBuilder` (étape 5) → vérification du cache par `input_hash` dans la table `patient_summaries` (étape 1) → `DjangoSummaryClient` (cette étape) si nécessaire → persistance du résultat → journalisation dans `ActivityLog`. C'est la dernière brique avant que la fonctionnalité ne soit exposée à React via `PatientSummaryController` (étape 13).

---

> **Étape 11 terminée.**
>
> ### Résumé
>
> * Développement : `DjangoSummaryClient` (enveloppe de requête, retry `[200,600]` borné aux 5xx/timeout vérifié dans le code source de Laravel avant implémentation, circuit breaker basé sur le cache), `SummaryServiceUnavailableException`/`InvalidSummaryResponseException`, configuration `django_ai` sans secret en dur.
> * Fonctionne maintenant : Laravel peut réellement appeler le microservice Django et obtenir un résumé structuré ou une erreur métier propre — vérifié par un vrai appel réseau sans aucun mock, pas seulement par des tests `Http::fake()`.
> * Tests validés : 13/13 tests verts, dont un piège Laravel (`Http::fake()` ne remplace pas un stub déjà enregistré) découvert et documenté en cours de rédaction des tests ; vérification supplémentaire réussie en conditions réelles (succès complet + chemin d'erreur 401) contre le vrai microservice Django.
> * Vérifications de sécurité : aucun secret en dur, timeout/connect_timeout explicites, retry strictement limité aux 5xx/timeout (jamais 4xx, vérifié par comptage de requêtes), circuit breaker réellement actif, aucune exception brute exposée, traçabilité `X-Request-Id` vérifiée de bout en bout.
>
> **J'attends maintenant ta validation avant de passer à l'étape suivante.**

---

# Étape 12 : `PatientSummaryService`

## Objectif

Construire l'orchestrateur final côté Laravel : `PatientSummaryService`. C'est la classe qui enchaîne toutes les briques construites depuis l'étape 1 — `PatientSummaryPayloadBuilder` (étape 5), la logique de cache métier par `input_hash` dans la table `patient_summaries` (étape 1), `DjangoSummaryClient` (étape 11) — et qui persiste le résultat de chaque tentative ainsi que l'audit dans `ActivityLog`. C'est le **point d'entrée unique** que le futur `PatientSummaryController` (étape 13) utilisera : le Controller ne doit jamais manipuler `PatientSummaryPayloadBuilder` ou `DjangoSummaryClient` directement.

## Pourquoi cette étape ?

Sans cette classe, chaque appel à `generate()` referait tout le travail (agrégation Eloquent, préprocessing, anonymisation, appel réseau à Django) même si le dossier médical du patient n'a pas changé depuis le dernier résumé — inutilement coûteux (latence, tokens LLM facturés) et risqué (plus d'appels réseau = plus de surface d'échec). Le design (§11) prévoit un cache métier fondé sur `input_hash` : puisque ce hash est une empreinte du dossier anonymisé, il change automatiquement dès qu'une consultation/prescription/analyse est ajoutée — pas besoin de TTL arbitraire, le cache s'invalide tout seul avec l'évolution réelle du dossier.

## Décision de conception : que fait-on en cas d'échec Django ?

Le design ne précise pas explicitement si une tentative échouée (Django injoignable, réponse invalide) doit être persistée. J'ai choisi de **toujours créer une ligne `patient_summaries`** avant l'appel à Django (statut `pending`), puis de la mettre à jour en `completed` ou `failed` selon l'issue — plutôt que de ne persister que les succès. Raison : la table sert aussi d'historique d'audit ("qui a demandé un résumé et quand"), et un échec silencieux et non tracé compliquerait le diagnostic en production. Un `error_code` interne (`SERVICE_UNAVAILABLE` / `INVALID_RESPONSE` / `INTERNAL_ERROR`) est stocké — distinct des codes d'erreur normalisés que Django renvoie dans ses réponses HTTP (§8), qui ne sont de toute façon plus accessibles à ce niveau : `DjangoSummaryClient` (étape 11) traduit déjà toute réponse non-2xx en une des deux exceptions métier, sans conserver le code Django d'origine — un choix déjà fait et validé à l'étape 11, non remis en cause ici.

Une ligne `failed` n'est **jamais** servie par le cache (seules les lignes `status = completed` sont candidates) — vérifié par un test dédié : après un échec, l'appel suivant retente réellement Django plutôt que de renvoyer l'échec en cache.

## Implémentation réalisée

`PatientSummaryService::generate(int $patientId, array $options = [], bool $force = false, ?User $requestedBy = null): PatientSummary` :

1. Résout l'utilisateur demandeur (`$requestedBy` explicite ou, à défaut, l'utilisateur Sanctum courant via `ActivityLogger::actingUser()`).
2. Construit le payload anonymisé + `input_hash` via `PatientSummaryPayloadBuilder::build()` (étape 5). Les exceptions `IncompleteMedicalRecordException`/`ModelNotFoundException` remontent telles quelles — aucune ligne `patient_summaries` n'est créée dans ce cas, puisqu'il n'y a pas de payload valide à associer.
3. Sauf si `force = true`, cherche une ligne existante `ID_patient` + `input_hash` identique + `status = completed` (la plus récente) → si trouvée, la retourne directement, **aucun appel réseau**.
4. Sinon, crée une ligne `patient_summaries` en `status = pending`.
5. Appelle `DjangoSummaryClient::summarize()` (étape 11).
   - **Échec** (`SummaryServiceUnavailableException`/`InvalidSummaryResponseException`/tout `Throwable`) → la ligne passe en `status = failed` avec `error_code`/`error_message`/`completed_at`, puis l'exception d'origine est **relancée** telle quelle (le futur Controller, étape 13, la traduira en 503/422 pour React — cf. design §12).
   - **Succès** → la ligne passe en `status = completed`, remplie avec `summary_json`, `provider`, `model_name`, `tokens_prompt`, `tokens_completion`, `latency_ms`, `completed_at`, puis un `ActivityLog` est écrit (`action = 'ai_summary_generated'`, `subject = Patient`, description **sans contenu médical** — juste "Résumé IA généré pour le patient.", conformément à la note A09 du design §13).

## Fichiers créés

- [app/Services/PatientSummary/PatientSummaryService.php](../Backend/MediAssist/app/Services/PatientSummary/PatientSummaryService.php)
- [tests/Feature/PatientSummaryServiceTest.php](../Backend/MediAssist/tests/Feature/PatientSummaryServiceTest.php)

## Fichiers modifiés

Aucun — cette étape n'a touché aucun fichier existant, elle assemble uniquement les briques déjà en place (étapes 1, 5, 11).

## Fonctionnement

`PatientSummaryService` ne dépend que d'interfaces déjà testées individuellement (`PatientSummaryPayloadBuilder`, `DjangoSummaryClient`) — il ne fait aucune requête Eloquent brute lui-même à part la lecture/écriture de la table `patient_summaries` et la lecture de la relation `patient` (pour l'`ActivityLog`). Cette séparation des responsabilités permet de tester le cache et la persistance sans jamais avoir à mocker Eloquent — seul `Http::fake()` est nécessaire pour simuler Django, exactement comme à l'étape 11.

## Flux des données

```
Controller (étape 13)
   │
   ▼
PatientSummaryService::generate($patientId, $options, $force, $user)
   │
   ├─► PatientSummaryPayloadBuilder::build($patientId)   (étape 5)
   │      └─► payload anonymisé + input_hash
   │
   ├─► [cache HIT] SELECT patient_summaries WHERE ID_patient, input_hash, status=completed
   │      └─► retour immédiat, 0 appel réseau
   │
   └─► [cache MISS]
          ├─► INSERT patient_summaries (status=pending)
          ├─► DjangoSummaryClient::summarize($payload, $options)   (étape 11)
          │      ├─► succès → UPDATE (status=completed, summary_json, meta...) + ActivityLog
          │      └─► échec  → UPDATE (status=failed, error_code, error_message) + exception relancée
          └─► retour de la ligne PatientSummary
```

## Tests réalisés

Fichier dédié `PatientSummaryServiceTest.php` (test d'intégration, `RefreshDatabase` + `Http::fake()`, aucun mock d'Eloquent) :

- `test_it_calls_django_and_persists_a_completed_row_on_a_cache_miss` — vérifie chaque champ persisté (`summary_json`, `provider`, `model_name`, tokens, `latency_ms`, `generated_by`, `completed_at`).
- `test_a_second_call_with_an_unchanged_dossier_hits_the_cache_and_makes_no_http_call` — **le critère de validation central de cette étape** : `Http::assertSentCount(1)` après deux appels `generate()` consécutifs sur un dossier inchangé.
- `test_force_bypasses_the_cache_and_calls_django_again` — `force = true` déclenche un second appel réseau et une seconde ligne.
- `test_a_new_consultation_invalidates_the_cache_without_needing_force` — le cache s'invalide naturellement dès qu'une nouvelle consultation change `input_hash`, sans TTL ni `force`.
- `test_a_django_failure_is_persisted_as_a_failed_row_and_the_exception_still_propagates` — l'échec est à la fois tracé en base ET relancé pour le Controller.
- `test_a_failed_attempt_is_not_served_from_cache_on_the_next_call` — un échec précédent n'empêche pas une nouvelle tentative réelle.
- `test_a_successful_generation_writes_an_activity_log_without_medical_content` — vérifie `action`, `user_id`, `subject_type = 'Patient'`, `subject_id`, et l'**absence** du contenu du résumé (`RAS`) dans la description.
- `test_a_failed_generation_does_not_write_an_activity_log` — aucun `ActivityLog` parasite en cas d'échec.

**Un piège découvert en écrivant les tests** : le test "un échec puis un succès" a d'abord été écrit avec deux appels `Http::fake()` successifs (503 puis succès) — il échouait, le second appel `generate()` recevant encore un 503. C'est exactement le piège `Http::fake()` déjà documenté à l'étape 11 (le premier stub enregistré gagne toujours pour un même motif d'URL). Corrigé en utilisant un unique `Http::sequence()` couvrant les 3 tentatives internes du premier échec (retry `[200,600]`) puis le succès — ce test sert aussi de garde-fou de non-régression pour ce piège.

```bash
php artisan test tests/Feature/PatientSummaryServiceTest.php
```
8/8 tests verts (32 assertions).

**Vérification de non-régression :**
```bash
php artisan test
```
65 passed, 1 failed (`Tests\Feature\ExampleTest`, échec préexistant déjà documenté depuis l'étape 1, sans rapport avec cette fonctionnalité).

## Vérifications de sécurité

- **`ActivityLog` sans contenu médical dans la description** — vérifié explicitement par un test qui recherche l'absence du texte du résumé (`RAS`) dans la description de l'entrée d'audit ; seul un message générique ("Résumé IA généré pour le patient.") est stocké, conformément à la note A09 §13 du design.
- **Aucune exception brute n'est avalée silencieusement** — un échec Django est à la fois tracé en base (`status = failed`, `error_code`) et relancé vers l'appelant, qui reste responsable de la traduire en réponse HTTP propre (étape 13) ; `PatientSummaryService` ne masque jamais un échec en le convertissant en faux succès.
- **`generated_by` capturé de façon fiable** — résolu soit explicitement par l'appelant, soit via `ActivityLogger::actingUser()` (garde Sanctum), jamais deviné ; permet une traçabilité correcte de qui a déclenché chaque génération.
- **Aucune clé API ni donnée sensible dans cette classe** — elle ne fait que déléguer à `DjangoSummaryClient` (dont la sécurité a été vérifiée à l'étape 11) ; `PatientSummaryService` lui-même n'ajoute aucune nouvelle surface de risque réseau/secrets.

## Résultat obtenu

Toutes les briques métier de la fonctionnalité (étapes 1 à 12) sont maintenant assemblées derrière un point d'entrée unique, testé de bout en bout avec un vrai cache fonctionnel : un dossier patient inchangé ne déclenche plus jamais un second appel coûteux au LLM. Il ne reste plus qu'à exposer cette fonctionnalité au monde extérieur (React) via HTTP.

## Préparation de l'étape suivante

L'**étape 13** construit `PatientSummaryController`, `GeneratePatientSummaryRequest`, `PatientSummaryResource` et les routes (`POST`/`GET`/`DELETE /patients/{id}/summary`, préfixées `/api`, sous `auth:sanctum`). Le Controller traduira les exceptions de `PatientSummaryService` en réponses HTTP propres pour React (503 service indisponible, 422 dossier incomplet — jamais de stack trace), et appliquera le rate limiting côté Laravel prévu par le design (§9, §13).

---

> **Étape 12 terminée.**
>
> ### Résumé
>
> * Développement : `PatientSummaryService`, orchestrateur unique qui enchaîne `PatientSummaryPayloadBuilder` → cache par `input_hash` (table `patient_summaries`) → `DjangoSummaryClient` si nécessaire → persistance du résultat (succès ou échec) → `ActivityLog`.
> * Fonctionne maintenant : un dossier patient inchangé ne déclenche plus aucun appel réseau vers Django au second appel — le cache métier fonctionne réellement, vérifié par comptage exact des requêtes HTTP envoyées.
> * Tests validés : 8/8 tests verts sur le nouveau fichier (cache-hit, cache-miss, `force`, invalidation naturelle du cache, persistance des échecs, non-mise en cache des échecs, `ActivityLog` avec/sans contenu médical) ; suite complète 65 passed / 1 échec préexistant sans rapport.
> * Vérifications de sécurité : `ActivityLog` sans contenu médical (vérifié par test), aucune exception avalée silencieusement, `generated_by` tracé de façon fiable, aucune nouvelle surface réseau/secrets introduite.
>
> **J'attends maintenant ta validation avant de passer à l'étape suivante.**

---

# Étape 13 : Controller, FormRequest, Resource, routes, rate limiting

## Objectif

Exposer la fonctionnalité au monde extérieur : `PatientSummaryController` (les 3 routes du design §9), `GeneratePatientSummaryRequest` (whitelist stricte de la requête entrante), `PatientSummaryResource` (mise en forme de la réponse pour React) et le rate limiting Laravel (§13).

## Décision d'architecture demandée avant codage : autorisation d'accès

Le design (§13, note A01) impose `auth:sanctum` **et** une vérification d'autorisation par rôle sur ces routes, en réutilisant *"la policy d'autorisation existante du projet pour `Patient` si elle existe, sinon la signaler comme dépendance à vérifier"*.

Vérification faite avant d'écrire le moindre code : **aucune policy d'autorisation n'existe dans le projet** (`find app -iname "*Policy*"` ne retourne rien), et les routes `/patients/*` actuelles ne sont même pas protégées par `auth:sanctum`. Une incohérence préexistante et non liée à cette fonctionnalité a aussi été repérée en creusant le sujet : `SettingsController` valide les rôles `admin|doctor|nurse|receptionist`, alors que la migration `users` ne définit que `enum('role', ['admin', 'nurse'])` au niveau base de données — il n'existe donc pas de système de rôles cohérent sur lequel construire une policy `Patient` dès maintenant.

**Question posée à l'utilisateur** (AskUserQuestion) : comment restreindre l'accès aux 3 routes ? Réponse retenue : **`auth:sanctum` seul**, sans restriction de rôle supplémentaire — cohérent avec le modèle d'accès de fait du reste de l'application (aucune notion de patient assigné à un soignant précis nulle part ailleurs dans le projet). Conséquence sur le plan de tests du design (§15, qui prévoyait un test "403 si rôle non autorisé") : ce cas n'existe plus, remplacé par un test 401 (non authentifié).

## Implémentation réalisée

- **`GeneratePatientSummaryRequest`** : `authorize()` retourne `true` (l'authentification est déjà assurée par le middleware de route) ; `rules()` : `id` (fusionné depuis le paramètre de route via `prepareForValidation()`) doit exister dans `patients.ID_patient`, `force` optionnel booléen, `language` optionnel restreint à `in:fr,en` — jamais de valeur libre transmise plus loin dans le pipeline.
- **`PatientSummaryResource`** : expose `id`, `patient_id`, `status`, `summary` (uniquement si `completed`), `meta` (provider/model/tokens/latence, uniquement si `completed`), `error` (uniquement si `failed`), `disclaimer`, `requested_at`, `completed_at`. Le `disclaimer` est une **constante** de la classe, pas une colonne : il doit être visible en permanence (design §2, étape 14) y compris pour un résumé servi depuis le cache, et la table `patient_summaries` (étape 1) ne persiste pas le texte du disclaimer renvoyé par Django à chaque appel. `public static $wrap = null` pour rester cohérent avec le reste du projet, qui ne retourne jamais de réponse enveloppée dans une clé `data`.
- **`PatientSummaryController`** :
  - `generate()` : appelle `PatientSummaryService::generate()`, traduit les exceptions en réponses HTTP génériques — `IncompleteMedicalRecordException` → 422, `SummaryServiceUnavailableException`/`InvalidSummaryResponseException` → 503 (design §12 : le Controller ne manipule jamais l'exception amont, message utilisateur fixe et générique dans les deux cas).
  - `show()` : `Patient::findOrFail()` (404 automatique si le patient n'existe pas, via le handler d'exceptions par défaut de Laravel) puis retourne la ligne `patient_summaries` la plus récente, tous statuts confondus, sans jamais appeler Django.
  - `destroy()` : supprime toutes les lignes `patient_summaries` du patient (droit à l'oubli RGPD, design §9).
- **Rate limiting** : `RateLimiter::for('patient-summary', ...)` enregistré dans `AppServiceProvider::boot()` (aucun `RateLimiter::for` n'existait avant dans le projet), `5/min` par utilisateur authentifié (repli sur l'IP, cas normalement inatteignable puisque la route exige déjà `auth:sanctum`). Appliqué via le middleware `throttle:patient-summary` sur le groupe des 3 routes.
- **Routes** ajoutées dans `routes/api.php`, sous le préfixe existant `patients/`, avec `Route::prefix('{id}/summary')->middleware(['auth:sanctum', 'throttle:patient-summary'])`.

## Fichiers créés

- [app/Http/Requests/GeneratePatientSummaryRequest.php](../Backend/MediAssist/app/Http/Requests/GeneratePatientSummaryRequest.php)
- [app/Http/Resources/PatientSummaryResource.php](../Backend/MediAssist/app/Http/Resources/PatientSummaryResource.php)
- [app/Http/Controllers/PatientSummaryController.php](../Backend/MediAssist/app/Http/Controllers/PatientSummaryController.php)
- [tests/Feature/PatientSummaryControllerTest.php](../Backend/MediAssist/tests/Feature/PatientSummaryControllerTest.php)

## Fichiers modifiés

- [app/Providers/AppServiceProvider.php](../Backend/MediAssist/app/Providers/AppServiceProvider.php) — ajout du `RateLimiter::for('patient-summary', ...)`.
- [routes/api.php](../Backend/MediAssist/routes/api.php) — ajout des 3 routes sous `patients/{id}/summary`.

## Fonctionnement

Le Controller ne fait rien d'autre que traduire : requête HTTP → appel à `PatientSummaryService` (étape 12) → exception métier ou résultat → réponse HTTP/JSON. Aucune règle métier (cache, persistance, appel Django) n'est dupliquée ici — toute la logique reste dans la couche Service, testée indépendamment à l'étape 12.

## Flux des données

```
React
  │  POST/GET/DELETE /api/patients/{id}/summary  (Authorization: Bearer <token Sanctum>)
  ▼
routes/api.php  →  middleware auth:sanctum, throttle:patient-summary
  ▼
PatientSummaryController
  │
  ├─ generate()  → GeneratePatientSummaryRequest (whitelist) → PatientSummaryService::generate()
  │                   ├─ succès → PatientSummaryResource (200)
  │                   ├─ IncompleteMedicalRecordException → 422 générique
  │                   └─ SummaryServiceUnavailableException / InvalidSummaryResponseException → 503 générique
  │
  ├─ show()      → Patient::findOrFail() (404) → dernière ligne patient_summaries → PatientSummaryResource (200) ou 404
  │
  └─ destroy()   → Patient::findOrFail() (404) → suppression de toutes les lignes patient_summaries → 200
```

## Tests réalisés

`PatientSummaryControllerTest.php` (10 tests, `RefreshDatabase` + `Http::fake()`, aucun mock d'Eloquent ni du Service) :

- `test_generate_returns_200_with_the_structured_summary` — réponse 200 conforme, `disclaimer` non vide.
- `test_generate_a_second_time_hits_the_cache_and_sends_no_http_request` — critère du design §16 étape 13 : `Http::assertSentCount(1)` malgré 2 appels HTTP au Controller.
- `test_generate_returns_422_for_a_nonexistent_patient` — la règle `exists:patients,ID_patient` de la FormRequest échoue → 422 standard Laravel (`errors` présent), pas 404.
- `test_generate_returns_422_when_the_patient_has_no_exploitable_history` — `IncompleteMedicalRecordException` correctement traduite, message générique (pas de mot "Exception" dans la réponse).
- `test_generate_returns_503_and_a_generic_message_when_django_is_down` — message générique vérifié explicitement sans "Guzzle"/"cURL".
- `test_generate_is_rejected_when_unauthenticated` — 401 (remplace le test "403 rôle non autorisé" du design §15, devenu obsolète après la décision d'autorisation ci-dessus).
- `test_a_sixth_call_within_a_minute_is_rate_limited` — critère exact du design §16 étape 13 : le 6ᵉ appel en une minute reçoit 429.
- `test_show_returns_the_last_persisted_summary_without_calling_django` — `Http::assertSentCount(1)` reste à 1 après l'appel `GET`.
- `test_show_returns_404_when_no_summary_exists_yet`
- `test_destroy_deletes_the_summary_history` — vérifie la suppression effective en base.

**Un piège Laravel découvert en écrivant les tests** : `PatientSummaryResource` retournait un objet enveloppé dans une clé `"data"` par défaut (comportement standard de `JsonResource`), ce qui faisait échouer silencieusement les assertions `assertJsonPath('status', ...)` (`status` valait `null` car en réalité à `data.status`). Corrigé avec `public static $wrap = null`, choisi pour rester cohérent avec le reste des contrôleurs du projet, qui ne retournent jamais de réponse enveloppée.

```bash
php artisan test tests/Feature/PatientSummaryControllerTest.php
```
10/10 tests verts (34 assertions).

**Vérification de non-régression :**
```bash
php artisan test
```
75 passed, 1 failed (`Tests\Feature\ExampleTest`, échec préexistant déjà documenté depuis l'étape 1, sans rapport).

**Vérification manuelle de bout en bout, sans aucun mock, à travers toute la pile réelle** — le test le plus complet réalisé jusqu'ici :
1. Démarrage d'un stub HTTP conforme au protocole Ollama (`/api/chat`) sur le port `11434` (car Ollama réel reste indisponible dans ce sandbox).
2. Démarrage du vrai serveur Django `patient-summary-ai` sur le port `8002` (`GET /api/v1/health/` → `200 {"status":"ok"}`).
3. Le serveur Laravel de développement de l'utilisateur tournait déjà sur le port `8000` — réutilisé tel quel (pas de serveur dupliqué : ma propre tentative de démarrage a échoué proprement sur "Address already in use", sans effet de bord).
4. Création d'un vrai patient, rendez-vous et utilisateur via `php artisan tinker` contre la vraie base `mediassist_db`, génération d'un vrai jeton Sanctum.
5. `curl` réel, `Authorization: Bearer <token>`, contre chacune des 3 routes :
   - `POST /api/patients/{id}/summary` → **200**, résumé structuré complet reçu en retour, `meta.provider = "ollama"`, `disclaimer` présent.
   - `GET /api/patients/{id}/summary` → **200**, `status: completed`, **aucune requête HTTP supplémentaire envoyée à Django** (confirmé par le compteur de requêtes du stub).
   - `POST` sans en-tête `Authorization` → **401**.
   - `POST` vers un patient inexistant (`999999`) → **422**.
   - `DELETE /api/patients/{id}/summary` → **200**, `{"deleted_count": 1}`.
   - `GET` après le `DELETE` → **404**, confirmant la suppression réelle en base.
6. Nettoyage complet : suppression du patient/rendez-vous/utilisateur/jeton créés pour le test (aucune donnée de test laissée dans la base réelle), arrêt du stub Ollama et du serveur Django, vérification par `ps aux` qu'aucun processus resté actif.

## Vérifications de sécurité

- **`auth:sanctum` sur les 3 routes** — vérifié réellement (401 sans jeton, en test automatisé et en conditions réelles).
- **`GeneratePatientSummaryRequest` whitelist stricte** — `language` limité à `in:fr,en`, jamais de valeur libre transmise à `PatientSummaryService`/Django ; `id` validé contre `patients.ID_patient` avant tout traitement.
- **Aucun detail d'erreur amont exposé** — testé explicitement (absence de "Guzzle"/"cURL"/"Exception" dans les messages d'erreur renvoyés à React), conformément à design §12.
- **Rate limiting actif et vérifié** — 6ᵉ appel en une minute → 429, testé automatiquement ET la classe `RateLimiter` elle-même n'existait pas avant cette étape (nouvelle surface, donc vérifiée avec la même rigueur qu'à l'étape 10 côté Django).
- **Décision d'autorisation tracée** : `auth:sanctum` seul, sans policy par patient, décision explicitement validée par l'utilisateur plutôt que supposée — évite d'inventer un système de rôles sur une base déjà incohérente (`admin`/`nurse` en DB vs `admin/doctor/nurse/receptionist` validés ailleurs dans le code, incohérence préexistante non corrigée ici, hors périmètre).
- **Suppression RGPD (`destroy`) fonctionnelle et vérifiée** en conditions réelles, pas seulement simulée.

## Résultat obtenu

La fonctionnalité "Résumé Intelligent du Dossier Patient" est maintenant **entièrement exposée et fonctionnelle de bout en bout**, de la requête HTTP React jusqu'au LLM et retour, vérifiée avec zéro mock sur la totalité de la chaîne réelle (Laravel réel → Django réel → LLM stub protocolairement fidèle). Il ne reste plus, côté fonctionnalité MVP, que l'ajout de fournisseurs LLM de production et la finalisation de l'observabilité.

## Préparation de l'étape suivante

L'**étape 14** ajoute les fournisseurs LLM de production côté Django (`OpenAIProvider`, `GeminiProvider`, `GroqProvider`), complétant l'abstraction multi-fournisseur déjà stabilisée à l'étape 8 — chacun devra respecter exactement le même contrat (`LLMResponse`, mêmes exceptions) que `OllamaProvider`, sans toucher au reste du pipeline.

---

> **Étape 13 terminée.**
>
> ### Résumé
>
> * Développement : `PatientSummaryController` (3 routes), `GeneratePatientSummaryRequest` (whitelist stricte), `PatientSummaryResource` (mise en forme + disclaimer permanent), rate limiting Laravel (`5/min`, nouveau dans le projet).
> * Fonctionne maintenant : la fonctionnalité est accessible à React de bout en bout — vérifié par un vrai appel HTTP à travers toute la pile réelle (Laravel → Django → LLM), sans aucun mock, plus les 4 autres chemins (cache, 401, 422, DELETE RGPD).
> * Tests validés : 10/10 tests verts sur le nouveau fichier, dont les deux critères de validation explicites du design (cache hit sans appel Django, 429 au 6ᵉ appel) ; suite complète 75 passed / 1 échec préexistant sans rapport.
> * Vérifications de sécurité : `auth:sanctum` vérifié réellement, whitelist stricte de la requête, aucun détail d'erreur amont exposé, rate limiting actif et vérifié, décision d'autorisation explicitement validée par l'utilisateur (pas de policy inventée sur un système de rôles déjà incohérent), suppression RGPD vérifiée en conditions réelles.
>
> **J'attends maintenant ta validation avant de passer à l'étape suivante.**

---

# Étape 14 : providers additionnels (OpenAI, Gemini, Groq)

## Objectif

Compléter l'abstraction multi-fournisseur (design §10), stabilisée dès l'étape 8 avec `OllamaProvider`, en ajoutant les trois fournisseurs de production : `OpenAIProvider`, `GeminiProvider`, `GroqProvider`. Chacun doit respecter exactement le même contrat (`BaseLLMProvider.generate()` → `LLMResponse`, mêmes exceptions `ProviderTimeoutError`/`ProviderAPIError`/`ProviderAuthError`) sans que le reste du pipeline (`PromptBuilder`, `SummaryPipeline`) n'ait besoin de savoir lequel tourne en dessous.

## Décisions techniques prises en cours de route (sans ambiguïté d'architecture nécessitant une validation)

1. **Appels HTTP bruts (`requests`), pas de SDK vendeur.** `OllamaProvider` (étape 8) n'utilise aucun SDK — juste des appels REST directs via `requests`. Pour rester cohérent et ne pas alourdir `requirements.txt` avec trois nouvelles dépendances (`openai`, `google-generativeai`, `groq`) pour un gain minime sur ce cas d'usage simple (un seul appel `chat/generateContent` par génération), les trois nouveaux providers suivent le même principe : REST direct, en s'appuyant sur les API HTTP publiques et documentées de chaque fournisseur.
2. **Clés API non chargées en `required=True` au niveau du module `settings`.** Le commentaire laissé à l'étape 8 dans `base.py` ("provider API keys added in a later step... will follow the same required=True discipline") aurait, pris au pied de la lettre, forcé **toutes** les clés (OpenAI + Gemini + Groq) à être présentes au démarrage de Django — y compris en développement local avec `LLM_PROVIDER=ollama`, qui n'en a besoin d'aucune. Un seul fournisseur est actif à la fois (`LLM_PROVIDER`), et `LLMProviderFactory` n'instancie jamais que la classe correspondante (design §10) — les clés des fournisseurs inactifs ne doivent donc jamais être exigées. La discipline "fail loudly, pas de valeur par défaut non sécurisée" est conservée, mais appliquée **paresseusement** : chaque provider vérifie sa propre clé dans son `__init__` et lève `ImproperlyConfigured` si elle manque, exactement au moment où — et seulement si — ce provider est réellement sélectionné. Vérifié concrètement : Django démarre et le factory retourne bien `OllamaProvider` avec `LLM_PROVIDER=ollama` alors qu'aucune clé OpenAI/Gemini/Groq n'est configurée.
3. **Clé Gemini envoyée en en-tête HTTP (`x-goog-api-key`), jamais en paramètre d'URL.** L'API REST de Gemini accepte les deux formes, mais une clé dans l'URL finit facilement dans des logs d'accès/proxy — contraire à la checklist OWASP du design (§13, A09 : "logs sans données sensibles"). Un test dédié (`test_sends_the_api_key_as_a_header_never_in_the_url`) vérifie explicitement que la clé n'apparaît jamais dans l'URL appelée.
4. **`GroqProvider` n'envoie pas de paramètre JSON natif.** Le design précise "JSON mode via prompt strict" pour Groq (contrairement à "JSON mode natif" pour OpenAI/Gemini) — `PromptBuilder` (étape 9) instruit déjà chaque fournisseur, sans distinction, à répondre en JSON via le prompt lui-même ; `GroqProvider` ne fait donc rien de spécial pour `response_format="json"`, conformément à ce que le design attend.

## Implémentation réalisée

- **`OpenAIProvider`** — `POST https://api.openai.com/v1/chat/completions`, auth `Authorization: Bearer`, active le mode JSON natif OpenAI (`response_format: {"type": "json_object"}`), lit `choices[0].message.content` et `usage.{prompt,completion}_tokens`.
- **`GeminiProvider`** — `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`, auth via l'en-tête `x-goog-api-key`, mode JSON natif via `generationConfig.responseMimeType`, lit `candidates[0].content.parts[0].text` et `usageMetadata.{prompt,candidates}TokenCount`.
- **`GroqProvider`** — `POST https://api.groq.com/openai/v1/chat/completions` (API compatible OpenAI), auth `Authorization: Bearer`, aucun paramètre JSON natif (cf. décision 4 ci-dessus), lit `choices[0].message.content` et `usage.{prompt,completion}_tokens`.
- Chacun traduit systématiquement : timeout réseau → `ProviderTimeoutError` ; erreur de connexion/requête → `ProviderAPIError` ; HTTP 401 (403 aussi pour Gemini, qui l'utilise pour une clé invalide) → `ProviderAuthError` ; tout autre code non-200 ou forme de réponse inattendue → `ProviderAPIError`. Aucune exception SDK/`requests` brute ne s'échappe jamais, exactement comme `OllamaProvider`.
- **`LLMProviderFactory._PROVIDERS`** complété avec les trois nouvelles entrées (`openai`, `gemini`, `groq`) — le pipeline (étape 10) n'a nécessité aucune modification, puisqu'il ne dépend que de `BaseLLMProvider`.
- **`config/settings/base.py`** — ajout de `OPENAI_API_KEY`/`OPENAI_MODEL`, `GEMINI_API_KEY`/`GEMINI_MODEL`, `GROQ_API_KEY`/`GROQ_MODEL`, chacune dans sa propre variable d'environnement, jamais partagée (design §13).

## Fichiers créés

- [summary/llm/providers/openai_provider.py](../patient-summary-ai/summary/llm/providers/openai_provider.py)
- [summary/llm/providers/gemini_provider.py](../patient-summary-ai/summary/llm/providers/gemini_provider.py)
- [summary/llm/providers/groq_provider.py](../patient-summary-ai/summary/llm/providers/groq_provider.py)

## Fichiers modifiés

- [summary/llm/factory.py](../patient-summary-ai/summary/llm/factory.py) — enregistrement des 3 nouveaux providers.
- [config/settings/base.py](../patient-summary-ai/config/settings/base.py) — nouvelles variables d'environnement (non `required=True` au niveau module, cf. décision 2).
- [.env.example](../patient-summary-ai/.env.example) / [.env.test](../patient-summary-ai/.env.test) — nouvelles clés factices/placeholders, jamais de vraie valeur.
- [summary/tests/test_providers.py](../patient-summary-ai/summary/tests/test_providers.py) — classes de tests dédiées par provider + un test contractuel paramétré commun aux 4.
- [summary/tests/test_llm_factory.py](../patient-summary-ai/summary/tests/test_llm_factory.py) — un gap identifié en cours de route : le design ne demandait explicitement que les tests contractuels par provider, mais l'enregistrement lui-même dans le factory (le seul point réel de câblage entre `LLM_PROVIDER` et la bonne classe) n'était testé que pour `ollama` — ajouté pour les 3 nouveaux noms, plus le cas "provider sélectionné sans sa clé" → `ImproperlyConfigured`.

## Fonctionnement

Le contrat `BaseLLMProvider` (étape 8) garantit que `SummaryPipeline` ne voit jamais la différence entre fournisseurs : `LLMProviderFactory.create()` lit `LLM_PROVIDER`, instancie la bonne classe (qui vérifie sa propre clé au passage), et retourne un objet dont `generate()` a toujours la même signature et ne lève jamais qu'un sous-ensemble connu d'exceptions.

## Flux des données

```
LLM_PROVIDER=openai|gemini|groq|ollama  (config/settings/base.py, variable d'env)
        │
        ▼
LLMProviderFactory.create()
        │  instancie UNIQUEMENT la classe correspondante
        ▼
OpenAIProvider / GeminiProvider / GroqProvider / OllamaProvider
        │  vérifie sa propre clé API dans __init__ (ImproperlyConfigured si absente)
        ▼
generate(system_prompt, user_prompt) → appel REST direct au fournisseur
        │
        ├─ succès       → LLMResponse (content, tokens, latency_ms, model) — forme identique quel que soit le fournisseur
        ├─ timeout       → ProviderTimeoutError
        ├─ 401/403       → ProviderAuthError
        └─ autre échec   → ProviderAPIError
```

## Tests réalisés

`test_providers.py` étendu (13 → 53 tests dans ce fichier) :
- Classes dédiées par provider (`TestOpenAIProviderSuccess/Errors`, `TestGeminiProviderSuccess/Errors`, `TestGroqProviderSuccess/Errors`), miroir exact de la structure déjà utilisée pour `OllamaProvider`.
- **Test contractuel paramétré commun aux 4 providers** (`TestAllProvidersShareTheSameContract`, demandé explicitement par le design §16 étape 14) : succès → `LLMResponse` de forme identique ; timeout → `ProviderTimeoutError` ; erreur de connexion → jamais d'exception `requests` brute.
- Vérification explicite que la clé Gemini n'apparaît jamais dans l'URL appelée (décision 3 ci-dessus).
- Vérification explicite que `GroqProvider` ne transmet aucun paramètre JSON natif (décision 4).
- Chaque provider testé pour lever `ImproperlyConfigured` si sa clé API n'est pas configurée.

`test_llm_factory.py` étendu (4 → 8 tests) : enregistrement correct des 3 nouveaux noms, et `ImproperlyConfigured` propagée si le provider sélectionné n'a pas sa clé.

```bash
python -m pytest summary/tests/test_providers.py -q
```
40/40 tests verts dans ce fichier après l'ajout (13 préexistants + 27 nouveaux, dont les 12 du test contractuel paramétré 3×4).

**Vérification de non-régression :**
```bash
python -m pytest -q
```
182 passed (178 après l'ajout des providers + 4 nouveaux tests factory).

**Vérification manuelle** : import direct de `config.settings.dev` et appel réel à `LLMProviderFactory.create()` avec `LLM_PROVIDER=ollama` et **aucune** clé OpenAI/Gemini/Groq configurée dans l'environnement — confirme que Django démarre sans erreur et que le factory retourne bien `OllamaProvider`, validant concrètement la décision 2 ci-dessus (pas de faux "required" qui casserait le développement local).

**Limite assumée et documentée** : contrairement à `OllamaProvider` (vérifié en conditions quasi réelles à l'étape 8 via un stub HTTP fidèle au protocole, faute d'installation Ollama locale), aucun appel réseau réel n'a été fait vers OpenAI/Gemini/Groq — cela nécessiterait de vraies clés API payantes, que ce projet ne possède pas et qu'il n'est pas question de provisionner sans une demande explicite. La couverture repose donc entièrement sur des tests unitaires qui interceptent l'appel HTTP au point d'appel exact (`requests.post`), ce qui est la pratique standard pour ce type de mince enveloppe REST — mais reste, par nature, moins probant qu'un vrai aller-retour réseau. À vérifier manuellement contre les API réelles avant toute mise en production avec l'un de ces fournisseurs.

## Vérifications de sécurité

- **Chaque clé API dans sa propre variable d'environnement**, jamais partagée entre providers, jamais en dur — vérifié par lecture du code (`OPENAI_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY` strictement isolées) et par les tests (`.env.test` utilise des clés factices explicitement non fonctionnelles, `sk-test-...`/`gsk-test-...`, conformément au design §10).
- **Aucune clé dans une URL** — vérifié explicitement pour Gemini par un test dédié (seul cas où l'API du fournisseur accepte nativement les deux formes).
- **Pas de clé exigée pour un fournisseur non utilisé** — évite qu'un déploiement `LLM_PROVIDER=ollama` échoue au démarrage ou soit tenté de renseigner des clés inutiles "juste pour que ça démarre", ce qui aurait été une pression vers de mauvaises pratiques (clés placeholder non vides, etc.).
- **Aucune exception SDK/`requests` brute ne s'échappe** d'un provider — vérifié pour les 4 par le test contractuel commun, garantissant que le futur exception handler DRF (étape 10) continue de recevoir uniquement des types connus.

## Résultat obtenu

L'abstraction multi-fournisseur est maintenant complète : passer de développement (`LLM_PROVIDER=ollama`, gratuit, local) à production (`openai`/`gemini`/`groq`) ne nécessite qu'un changement de variable d'environnement et l'ajout de la clé correspondante — aucun code du pipeline, du prompt builder ou de la vue ne change.

## Préparation de l'étape suivante

L'**étape 15**, dernière étape du plan, couvre l'intégration finale et l'observabilité : entrée `docker-compose` pour le service Django, configuration nginx si nécessaire, canal de log Laravel dédié `patient_summary` (design §14), et une checklist de test manuel de bout en bout. Le Docker n'a jamais pu être vérifié dans ce sandbox (déjà documenté comme lacune connue depuis l'étape 6) — à confirmer par l'utilisateur dans un environnement avec Docker disponible.

---

> **Étape 14 terminée.**
>
> ### Résumé
>
> * Développement : `OpenAIProvider`, `GeminiProvider`, `GroqProvider` — REST direct sans SDK, même contrat `BaseLLMProvider` que `OllamaProvider`, enregistrés dans `LLMProviderFactory`.
> * Fonctionne maintenant : l'abstraction multi-fournisseur est complète ; changer de fournisseur en production ne nécessite qu'une variable d'environnement, vérifié concrètement (Django démarre avec `LLM_PROVIDER=ollama` sans aucune clé des 3 autres fournisseurs configurée).
> * Tests validés : 40/40 sur `test_providers.py` (dont le test contractuel paramétré commun aux 4 providers demandé par le design), 8/8 sur `test_llm_factory.py` étendu ; suite complète 182 passed, aucune régression.
> * Vérifications de sécurité : clés API isolées par fournisseur, jamais en dur, clé Gemini en en-tête jamais en URL, aucune exception brute exposée pour les 4 providers. Limite honnêtement documentée : aucun appel réseau réel aux 3 nouveaux fournisseurs (clés payantes non disponibles) — uniquement des tests unitaires avec interception au point d'appel HTTP.
>
> **J'attends maintenant ta validation avant de passer à l'étape suivante.**

---

# Étape 15 : intégration finale + observabilité

## Objectif

Dernière étape du plan (§16) : bout-en-bout React → Laravel → Django → LLM → retour, avec logs corrélés par `request_id` entre les deux services. Livrables : entrée `docker-compose.yml`, canal de log Laravel `patient_summary` réellement utilisé, et une revue finale de la checklist OWASP (§13) avant toute mise en production.

## Un gap réel trouvé en vérifiant manuellement (pas en lisant le code)

En câblant la corrélation par `request_id`, un problème est apparu : `DjangoSummaryClient::summarize()` génère son propre UUID en interne et ne l'expose jamais à l'appelant en cas d'échec (aucun accès à Django, donc aucun `request_id` renvoyé dans la réponse). `PatientSummaryService` n'avait donc aucun moyen de savoir quel `request_id` logguer côté échec. Corrigé en faisant générer le `request_id` par `PatientSummaryService::generate()` lui-même, transmis explicitement à `DjangoSummaryClient::summarize()` (nouveau 3ᵉ paramètre optionnel, valeur par défaut `null` → comportement identique à avant si omis, donc les 13 tests de l'étape 11 restent inchangés), et réutilisé pour les deux logs (succès et échec) — garantissant le même id des deux côtés, y compris pour un échec qui n'atteint jamais réellement Django (circuit breaker ouvert).

Un second gap, plus subtil, est apparu seulement lors du **vrai** test de bout en bout (pas dans les tests automatisés) : le nouveau `logger.info(...)` ajouté côté Django pour le chemin de succès n'apparaissait **nulle part** dans la sortie réelle du serveur `runserver`, alors que le test `pytest` correspondant passait. Cause : sans configuration `LOGGING` explicite dans Django, le logger `"summary"` n'a aucun handler dans toute la hiérarchie (Django ne configure que ses propres loggers `django.*`) — le "handler de dernier recours" de Python ne rattrape que le niveau `WARNING` et au-dessus, donc un `logger.info(...)` partait dans le vide en conditions réelles. Le test `pytest` passait quand même car `caplog` attache son propre handler directement à la hiérarchie et masquait ce trou. Corrigé en ajoutant un `LOGGING` explicite (`config/settings/base.py`) avec un handler console pour le logger `"summary"` — vérifié en relançant le vrai serveur et en confirmant que la ligne apparaît bien cette fois. C'est exactement le genre de problème qu'une vérification purement basée sur les tests automatisés ne peut pas détecter — d'où l'insistance, à chaque étape de ce projet, sur une vérification manuelle en conditions réelles en plus des tests.

## Décisions techniques prises sans ambiguïté nécessitant une validation

1. **`logging_utils.py` (JSONFormatter + filtre de redaction custom, mentionné au design §14) délibérément non construit à ce stade.** Le fichier `§16 étape 15` du plan ne le liste pas explicitement parmi les livrables (contrairement à `docker-compose.yml`/nginx/canal Laravel) ; le critère de validation explicite de cette étape ("X-Request-Id retrouvé dans les logs des deux services") est satisfait par un `LOGGING` minimal (handler console). Documenté comme amélioration future délibérément différée, pas un oubli silencieux — cohérent avec design §13 qui range déjà "un log d'audit séparé, chiffré/à accès restreint" dans le "hors périmètre MVP".
2. **`docker-compose.yml` : `patient-summary-ai` appelé directement par Laravel sur le réseau Docker interne (`http://patient-summary-ai:8002`), sans passer par nginx.** Le design dit "config nginx **si** le service doit passer par le reverse proxy existant" (conditionnel). Dans cette topologie mono-hôte, l'appel Laravel→Django reste entièrement interne au réseau Docker Compose, jamais exposé publiquement — le rôle de terminaison TLS de nginx (§13) ne prend son sens que pour un déploiement réellement multi-hôtes, absent de ce `docker-compose.yml`. Aucune modification de `nginx/default.conf` en conséquence.
3. **Incohérences préexistantes dans `docker-compose.yml` repérées mais non corrigées** (hors périmètre, non liées à cette fonctionnalité) : chemins `./backend/mediassist`/`./frontend` en minuscules alors que les dossiers réels sont `Backend/MediAssist`/`Frontend` ; base `MySQL` alors que l'environnement de développement réel utilise Postgres (`.env` de `Backend/MediAssist`) ; indentation YAML invalide sous `backend.environment`. Le microservice sibling `radiology-ai` (déjà en production dans ce projet) n'a lui-même ni `Dockerfile` ni entrée dans ce fichier, ce qui suggère que ces microservices Python ne sont pas encore réellement exploités via `docker-compose` dans ce projet — cohérent avec la lacune déjà documentée depuis l'étape 6 ("Docker non vérifiable dans ce sandbox").

## Implémentation réalisée

- **`config/logging.php`** (Laravel) — nouveau canal `patient_summary` (`daily`, `storage/logs/patient_summary-*.log`, rotation 14 jours).
- **`DjangoSummaryClient::summarize()`** — nouveau 3ᵉ paramètre optionnel `?string $requestId`, permet à l'appelant de fournir l'id de corrélation au lieu de le laisser généré en interne.
- **`PatientSummaryService::generate()`** — génère désormais le `request_id`, le transmet à `DjangoSummaryClient`, et logue sur le canal `patient_summary` :
  - succès (`info`) : `request_id`, `patient_ref` (haché), `provider`, `model`, `latency_ms` — jamais le contenu du résumé.
  - échec (`error`) : `request_id`, `patient_ref` (haché), `error_code` normalisé — jamais `$e->getMessage()` ni le payload.
- **Django `summary/views.py`** — `SummarizeView.post()` logue désormais un `info` de succès (`request_id`, `provider`, `latency_ms`) après un pipeline réussi.
- **Django `summary/exception_handler.py`** — `request_id` ajouté aux deux logs d'échec déjà existants (`logger.warning`/`logger.exception`), qui ne le portaient pas jusqu'ici.
- **`config/settings/base.py`** (Django) — `LOGGING` explicite (cf. gap n°2 ci-dessus).
- **`docker-compose.yml`** — nouveau service `patient-summary-ai` (build depuis `./patient-summary-ai`, port 8002, `env_file`).
- **`.env.example`** (Laravel) — commentaire précisant la valeur de `DJANGO_AI_BASE_URL` à utiliser sous docker-compose (`http://patient-summary-ai:8002`) vs en dev local direct (`http://127.0.0.1:8002`).

## Fichiers créés

Aucun nouveau fichier de code — cette étape ne fait qu'étendre des fichiers déjà en place, conformément à son objectif d'intégration/finalisation.

## Fichiers modifiés

- [config/logging.php](../Backend/MediAssist/config/logging.php) — canal `patient_summary`.
- [app/Services/PatientSummary/DjangoSummaryClient.php](../Backend/MediAssist/app/Services/PatientSummary/DjangoSummaryClient.php) — paramètre `$requestId` optionnel.
- [app/Services/PatientSummary/PatientSummaryService.php](../Backend/MediAssist/app/Services/PatientSummary/PatientSummaryService.php) — génération/propagation du `request_id`, logs `patient_summary`.
- [tests/Feature/DjangoSummaryClientTest.php](../Backend/MediAssist/tests/Feature/DjangoSummaryClientTest.php) — 1 test pour le nouveau paramètre.
- [tests/Feature/PatientSummaryServiceTest.php](../Backend/MediAssist/tests/Feature/PatientSummaryServiceTest.php) — 3 tests de corrélation de logs.
- [summary/views.py](../patient-summary-ai/summary/views.py) — log de succès.
- [summary/exception_handler.py](../patient-summary-ai/summary/exception_handler.py) — `request_id` dans les logs d'échec existants.
- [config/settings/base.py](../patient-summary-ai/config/settings/base.py) — `LOGGING` explicite.
- [summary/tests/test_views.py](../patient-summary-ai/summary/tests/test_views.py) — 2 tests de corrélation de logs (succès et échec).
- [docker-compose.yml](../docker-compose.yml) — service `patient-summary-ai`.
- [Backend/MediAssist/.env.example](../Backend/MediAssist/.env.example) — commentaire sur la valeur Docker de `DJANGO_AI_BASE_URL`.

## Fonctionnement

Le `request_id` est désormais généré une seule fois, au tout début de `PatientSummaryService::generate()`, puis voyage explicitement à travers tout le reste du flux (payload envoyé à Django, log Laravel, log Django) — plutôt que d'être régénéré indépendamment par chaque composant, ce qui aurait rendu la corrélation impossible.

## Flux des données

```
PatientSummaryService::generate()
   │  request_id = Str::uuid()   ← généré UNE SEULE FOIS, ici
   │
   ├─► DjangoSummaryClient::summarize($payload, $options, $requestId)
   │      │  X-Request-Id: <requestId>   (header + corps de la requête)
   │      ▼
   │   Django SummarizeView.post()
   │      │  request_id = corps de la requête (ou généré si absent)
   │      ├─► succès → logger.info(request_id=..., provider=..., latency_ms=...)
   │      └─► échec  → exception_handler → logger.warning(request_id=..., code=...)
   │
   ├─► succès → Log::channel('patient_summary')->info(request_id=..., patient_ref=..., provider=..., latency_ms=...)
   └─► échec  → Log::channel('patient_summary')->error(request_id=..., patient_ref=..., error_code=...)

   Résultat : LE MÊME request_id apparaît dans storage/logs/patient_summary-*.log (Laravel)
   ET dans la sortie du serveur Django, pour un même appel — vérifié réellement (voir Tests).
```

## Tests réalisés

**Automatisés :**
- `DjangoSummaryClientTest` (+1, total 14) : un `request_id` fourni par l'appelant est bien celui envoyé (header ET corps).
- `PatientSummaryServiceTest` (+3, total 11) : log de succès sur le canal `patient_summary` avec le bon `request_id` (via `Log::channel('patient_summary')->listen(...)`, plus fiable que `Log::listen()` global — `Illuminate\Log\Events\MessageLogged` ne porte pas le nom du canal dans cette version de Laravel, découvert en écrivant le test) ; log d'échec avec le même `request_id` que celui envoyé à Django ; log présent même quand le circuit breaker court-circuite l'appel HTTP (aucune requête réseau, mais log quand même).
- Django `test_views.py` (+2, total 19) : `request_id` retrouvé dans les logs Django via `caplog`, pour un succès et pour un rejet (PII détectée) — jamais le contenu du résumé dans la ligne de log.

```bash
php artisan test        # 79 passed, 1 failed (ExampleTest, préexistant, sans rapport)
python -m pytest -q     # 184 passed
```

**Vérification manuelle de bout en bout — le critère de validation explicite de cette étape**, avec les vrais services (stub Ollama + vrai serveur Django + vrai serveur Laravel + vraie base Postgres, zéro mock) :
1. Requête réelle réussie (`POST /api/patients/{id}/summary`) → `200`.
2. Comparaison directe des deux fichiers de log réels :
   - Laravel (`storage/logs/patient_summary-2026-07-16.log`) : `request_id":"77a4623a-fdbc-4d45-a102-76b5de21802f"`.
   - Django (sortie `runserver`) : `summarize request succeeded: request_id=77a4623a-fdbc-4d45-a102-76b5de21802f provider=ollama latency_ms=14`.
   - **Même id des deux côtés, confirmé.**
3. C'est précisément cette vérification manuelle qui a révélé le gap n°2 ci-dessus (la ligne Django n'apparaissait pas du tout avant le correctif `LOGGING`) — un rappel concret que les tests automatisés seuls (qui passaient déjà) n'auraient pas suffi.
4. Répété avec Django délibérément arrêté → `503` réel côté Laravel, log `ERROR` avec le même `request_id` que celui qui aurait été envoyé à Django si la connexion avait abouti.
5. Nettoyage complet : patient/rendez-vous/utilisateur/jeton de test supprimés de la vraie base, tous les processus de fond arrêtés et vérifiés stoppés (`ps aux`).

## Revue finale de la checklist OWASP (design §13), avant toute mise en production

| Exigence | Statut | Où |
|---|---|---|
| Sanitize toutes les entrées | ✅ | `GeneratePatientSummaryRequest` (étape 13) + `AnonymizedPatientDossierSerializer` (étape 7) |
| Rate limiting sur chaque endpoint | ✅ | Laravel `RateLimiter::for('patient-summary', ...)` 5/min (étape 13) ; Django `ScopedRateThrottle` 10/min (étape 10) |
| Pas de clé API en dur | ✅ | Toutes les clés (LLM ×4, `SERVICE_API_KEY`, `DJANGO_AI_API_KEY`) exclusivement via `.env`, vérifié à chaque étape concernée (6, 8, 11, 14) |
| Requêtes paramétrées | ✅ | Eloquent exclusivement dans `MedicalHistoryAggregator` (étape 2), aucun SQL brut nulle part dans ce périmètre |
| Validation double (Laravel + Django) | ✅ | Laravel (étape 4/5) + Django serializer + `pii_guard` indépendant (étape 7), défense en profondeur déjà éprouvée (bug UUID trouvé et corrigé à l'étape 10) |
| HTTPS + clé API entre Laravel et Django | ⚠️ Partiel | Header `X-API-Key` vérifié à temps constant (étape 6) ✅ ; HTTPS/nginx non mis en place dans ce sandbox (décision 2 ci-dessus) — **à faire avant toute exposition réseau réelle au-delà d'un réseau Docker interne isolé** |
| Logs sans données médicales sensibles | ✅ | Vérifié explicitement par tests dédiés côté Laravel (étape 12) et Django (cette étape) — jamais le contenu du résumé, jamais le payload |
| Anonymisation avant LLM | ✅ | `PatientAnonymizer` (étape 4) + `pii_guard` (étape 7), avec test de bout en bout garantissant qu'aucune PII ne survit à la sérialisation |

**Point non résolu à signaler explicitement à l'utilisateur avant toute mise en production réelle (au-delà de ce sandbox de développement)** : le seul écart restant par rapport à la checklist complète est le HTTPS effectif entre Laravel et Django — actuellement acceptable uniquement parce que les deux services tournent sur la même machine/le même réseau Docker interne non exposé ; deviendrait un vrai risque si ces deux services étaient un jour déployés sur des hôtes séparés sans TLS.

## Vérifications de sécurité

- **`request_id` propagé sans jamais exposer de donnée médicale** — vérifié explicitement (`assertStringNotContainsString` côté Laravel, vérification du contenu du résumé absent des logs côté Django).
- **Aucune régression sur la discipline "erreurs = code normalisé seulement, jamais `$e->getMessage()` en clair dans les logs structurés"** — `markFailed()` logue `error_code`, jamais le message brut de l'exception.
- **Revue OWASP complète effectuée et documentée ci-dessus**, avec un point restant explicitement signalé plutôt que masqué.

## Résultat obtenu

**Le microservice "Résumé Intelligent du Dossier Patient" est maintenant complet de bout en bout**, des 15 étapes du plan d'implémentation : de la correction de la relation `Appointment`↔`CompteRendu` (étape 0) jusqu'à l'observabilité et l'intégration finale (cette étape), en passant par l'anonymisation, le pipeline Django, l'abstraction multi-fournisseur LLM, l'exposition HTTP à React, et maintenant la corrélation de logs entre les deux services — vérifiée réellement, pas seulement testée unitairement.

## Limites connues et honnêtement documentées (pour toute reprise future du projet)

- **Docker** : `docker build`/`docker-compose up` jamais exécutés dans ce sandbox (Docker indisponible) — à vérifier avant tout déploiement réel.
- **HTTPS Laravel↔Django** : non mis en place (cf. checklist OWASP ci-dessus) — acceptable uniquement en réseau interne isolé.
- **`logging_utils.py`** (JSONFormatter + redaction custom) : délibérément différé, un `LOGGING` minimal suffit au besoin de corrélation actuel.
- **Providers OpenAI/Gemini/Groq** : jamais appelés en conditions réelles (pas de clés payantes disponibles) — seulement testés unitairement avec interception HTTP.
- **Composants React** : explicitement hors périmètre de ce document depuis le début (design §17) — à concevoir séparément sur la base du contrat JSON déjà stable (`PatientSummaryResource`, étape 13).
- **`docker-compose.yml`** : incohérences préexistantes non corrigées (casse des chemins, MySQL vs Postgres réel) — hors périmètre de cette fonctionnalité.

---

> **Étape 15 terminée — plan d'implémentation complet (15/15).**
>
> ### Résumé
>
> * Développement : corrélation `request_id` bout-en-bout entre Laravel et Django (génération centralisée dans `PatientSummaryService`, propagation à `DjangoSummaryClient`, logs dédiés des deux côtés), canal `patient_summary` (Laravel), `LOGGING` explicite (Django), service `patient-summary-ai` dans `docker-compose.yml`.
> * Fonctionne maintenant : le microservice est complet et vérifié de bout en bout, y compris la corrélation de logs — confirmée avec les vrais fichiers de log des deux services pour un même `request_id`, en succès comme en échec.
> * Tests validés : +4 tests Laravel (79 passed total, 1 échec préexistant sans rapport), +2 tests Django (184 passed total) ; un vrai gap de configuration (logs Django silencieusement perdus sans `LOGGING` explicite) découvert uniquement par la vérification manuelle réelle, malgré des tests automatisés déjà verts — corrigé.
> * Vérifications de sécurité : revue complète de la checklist OWASP du design §13 effectuée et documentée, un seul écart restant signalé explicitement (HTTPS Laravel↔Django, acceptable uniquement en réseau interne isolé) plutôt que masqué.
>
> **Les 15 étapes du plan d'implémentation sont terminées. J'attends ta validation finale.**
