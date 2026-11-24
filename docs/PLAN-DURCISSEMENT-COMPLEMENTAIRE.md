> Statut : **exécuté**. Toutes les étapes ont été implémentées et vérifiées en conditions réelles. Le détail complet, avec le code avant/après, se trouve dans [SECURITE-DURCISSEMENT-COMPLEMENTAIRE.md](./SECURITE-DURCISSEMENT-COMPLEMENTAIRE.md).

# Durcissement complémentaire : uploads, TLS, garde-fous admin

## Contexte

L'utilisateur a fourni une checklist de sécurité générique Laravel/Next.js (11 priorités, basée sur OWASP Top 10). Trois audits ont confronté cette checklist à l'état réel de MediAssist, déjà largement durci par les rounds précédents (A01, A04, C2, C3, C5-C10). La quasi-totalité des points étaient déjà couverts sans régression ; trois gaps réels ont été trouvés :

1. **Validation de contenu des uploads (magic bytes)** — aucun des 6 points d'upload ne vérifiait le contenu réel via `finfo_file()`, et `PatientDocumentController::store` n'avait aucune restriction de type.
2. **`TrustProxies` jamais configuré** — le HSTS conditionnel (round C8) ne se serait jamais activé derrière un vrai reverse proxy en production.
3. **Aucun garde-fou anti-auto-verrouillage** sur la gestion des comptes admin (`SettingsController::updateUser`/`deleteUser`).

Gap mineur : `POST /api/setup/create-admin` sans rate limiting. Dette documentaire : le choix middleware plutôt que `spatie/laravel-permission`/Policies Laravel n'était jamais justifié par écrit.

Décisions reconfirmées sans changement : MFA et migration du stockage de token (localStorage → cookie httpOnly + refresh rotation) restent reportés (décision C7) ; pas de CAPTCHA (aucun formulaire public légitime) ; modèle d'accès horizontal sur les rendez-vous confirmé comme choix métier délibéré.

## Étape 1 — Validation du contenu réel des fichiers uploadés

Nouvelle classe `App\Support\UploadedFileGuard::assertRealMimeIn()`, appliquée après la validation Laravel existante sur les 6 points d'upload : `PatientDocumentController::store`, `CinExtractionController::extract`, et les 4 méthodes `upload*Background` de `SettingsController`.

## Étape 2 — Configurer `TrustProxies`

`bootstrap/app.php` : `$middleware->trustProxies(at: '*')`.

## Étape 3 — Garde-fou anti-auto-verrouillage admin

`SettingsController::updateUser`/`deleteUser` : refus (422) si un admin tente de se supprimer/se démettre lui-même, ou de supprimer/démettre le dernier admin restant.

## Étape 4 — Rate limiting sur `create-admin`

`POST /setup/create-admin` reçoit `throttle:account-security`.

## Étape 5 — Documentation

Paragraphe ajouté dans `docs/SECURITE-A04-CONCEPTION-SECURISEE.md` justifiant le choix middleware vs Spatie/Policies.

## Hors périmètre (dette documentée)

MFA, migration cookie httpOnly + refresh rotation (décision C7 reconfirmée), CAPTCHA (non justifié), garde-fou sur `updateUserPermissions` (modifier les permissions ne retire pas l'accès aux routes `role:admin`).

## Vérification

1. `php -l` sur tous les fichiers modifiés/créés.
2. Test réel : upload d'un fichier texte renommé `.jpg` → rejeté (par la règle `mimes:` de Laravel elle-même, qui s'appuie déjà sur une détection de contenu ; `UploadedFileGuard` testé indépendamment via `tinker` pour confirmer son comportement propre).
3. Test réel : upload d'une vraie image JPEG → accepté, aucune régression.
4. Test réel : `curl` avec/sans `X-Forwarded-Proto: https` → HSTS présent uniquement avec l'en-tête, confirmant que `trustProxies('*')` fonctionne.
5. Test réel : admin tente de se supprimer/se démettre lui-même → `422` dans les deux cas.
6. `php artisan test` — 79/80, même échec préexistant sans rapport.
7. `git status` final.

## Documentation

`docs/PLAN-DURCISSEMENT-COMPLEMENTAIRE.md` (ce fichier) et `docs/SECURITE-DURCISSEMENT-COMPLEMENTAIRE.md`.
