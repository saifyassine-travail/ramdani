> Statut : **exécuté**. Toutes les étapes ont été implémentées et vérifiées en conditions réelles. Le détail complet, avec le code avant/après, se trouve dans [SECURITE-C2-CRYPTOGRAPHIE.md](./SECURITE-C2-CRYPTOGRAPHIE.md).

# Utiliser la cryptographie pour protéger les données (OWASP C2) sur MediAssist

## Contexte

Deux audits parallèles (chiffrement au repos, gestion des secrets) ont confronté MediAssist au contrôle OWASP Proactive C2, avec une attention particulière demandée sur les données de la fonctionnalité **patient-summary**.

Constat : à l'exception de la sauvegarde Google Drive (déjà chiffrée), aucun champ sensible n'était chiffré au repos. Le plus critique : `patient_summaries.summary_json` contient le résumé clinique **réel** généré par l'IA (l'anonymisation ne s'applique qu'à l'appel sortant vers Django, jamais à la réponse stockée). `Patient.CIN/guardian_cin/phone_num/notes` sont recherchés en `ILIKE` — les chiffrer casserait la recherche patient.

Audit secrets : `.gitignore` complet, aucun secret réel commité, historique git propre. Deux écarts mineurs trouvés : mot de passe Postgres codé en dur dans docker-compose, et un log de PII brutes dans `SettingsController`.

Décisions validées avec l'utilisateur : chiffrer tout ce qui n'est pas recherché en SQL (`patient_summaries.summary_json`, `Patient.photo_base64`, `Appointment.diagnostic`/`notes`, `CompteRendu.description`) ; inclure les deux correctifs annexes.

## Étape 1 — Chiffrer `patient_summaries.summary_json`

Migration : colonne `json` → `text`, données existantes chiffrées en place. `PatientSummary::$casts['summary_json']` : `'array'` → `'encrypted:array'`.

## Étape 2 — Chiffrer les autres champs cliniques non recherchés en SQL

`Patient.photo_base64`, `Appointment.diagnostic`/`notes` (cast `encrypted`, déjà `text`, aucune migration de schéma). `CompteRendu.description` : migration `string`→`text` (une valeur chiffrée dépasse 255 caractères), puis cast `encrypted`. Migration de données pour chiffrer les lignes déjà présentes dans les trois cas.

## Étape 3 — Durcir la connexion Postgres

`sslmode` : `prefer` → `require` (testé en conditions réelles, le Postgres local accepte TLS), configurable via `DB_SSLMODE`.

## Étape 4 — Externaliser le mot de passe Postgres dans docker-compose

`docker-compose.yml`/`.override.yml` : `DB_PASSWORD`/`POSTGRES_PASSWORD: root` → `"${DB_PASSWORD:-root}"`, même patron que `WHATSAPP_TOKEN`.

## Étape 5 — Retirer le log de données brutes

`SettingsController::updateUserSettings` : suppression des deux `Log::info` qui logguaient le corps brut de la requête (PII).

## Hors périmètre (décidé explicitement, à documenter comme dette)

- Chiffrement de `CIN`/`guardian_cin`/`phone_num`/`Patient.notes` — nécessiterait un index chiffré déterministe (HMAC) pour ne pas casser la recherche `ILIKE`.
- Chiffrement des fichiers uploadés sur disque (`storage/app/patient_documents/...`).
- TDE (Transparent Data Encryption) au niveau serveur Postgres.
- Rotation de `APP_KEY`.

## Vérification

1. `php -l` sur tous les fichiers modifiés ; `php artisan migrate`.
2. Vérification directe en base (`DB::table(...)`) : valeurs illisibles (ciphertext base64) pour les 4 champs chiffrés.
3. Vérification via Eloquent : valeurs correctement déchiffrées et lisibles.
4. Recherche patient sur CIN/téléphone toujours fonctionnelle.
5. `php artisan test` — 79/80, même échec préexistant sans rapport.
6. `sslmode=require` testé en conditions réelles : connexion réussie.
7. `docker compose config`/validation YAML après le changement du mot de passe.
8. `git status` final.

## Documentation

`docs/PLAN-C2-CRYPTOGRAPHIE.md` (ce fichier) et `docs/SECURITE-C2-CRYPTOGRAPHIE.md`.
