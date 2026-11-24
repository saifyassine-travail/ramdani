> Statut : **exécuté**. Toutes les étapes ont été implémentées et vérifiées en conditions réelles (un bug de conception a été trouvé et corrigé en cours de route — voir étape 4). Le détail complet, avec le code avant/après, se trouve dans [SECURITE-C9-JOURNALISATION-SECURITE.md](./SECURITE-C9-JOURNALISATION-SECURITE.md).

# Journalisation et surveillance de la sécurité (OWASP C9) sur MediAssist

## Contexte

Trois audits parallèles (backend Laravel, frontend/mobile, docs OWASP existantes) ont confronté MediAssist au contrôle proactif OWASP C9 *"Mettre en œuvre la journalisation et la surveillance de la sécurité"*.

Découverte majeure : **le round A01 (contrôle d'accès) a déjà implémenté une bonne partie de C9** — `EnsurePermission`/`EnsureRole` appellent `ActivityLogger::logAccessDenied()` sur chaque 403, qui écrit un événement `security.access_denied` dans la table `activity_logs` **et** déclenche une notification cloche admin (`app/Services/ActivityLogger.php`). Documenté dans [`docs/SECURITE-A01-BROKEN-ACCESS-CONTROL.md`](./SECURITE-A01-BROKEN-ACCESS-CONTROL.md). Ce round C9 ne repart donc pas de zéro : il comble les trous restants.

Ce qui manque, confirmé par audit direct du code :

1. **Échecs de connexion jamais journalisés.** `AuthController::login` renvoie un simple `401` sans aucun appel à `ActivityLogger` quand `Auth::attempt()` échoue. Un bruteforce sur un compte est silencieux (seul le throttle de C7 le ralentit, sans laisser de trace).
2. **Dépassements de rate-limit (429) invisibles.** Les limiteurs `login` et `patient-summary` (`AppServiceProvider.php`) n'ont pas de callback `response()` — Laravel renvoie son 429 par défaut, sans aucune trace dans `activity_logs` ni dans les fichiers de log.
3. **Aucune protection contre l'injection de logs.** `ActivityLogger::log()` insère `$description` tel quel en base, sans retirer les caractères de contrôle (`\r`, `\n`, etc.) — une chaîne utilisateur interpolée pourrait forger de fausses entrées ou casser l'affichage/l'export des logs.
4. **Frontend : le panneau d'audit existant n'a pas de filtre "Sécurité".** `ACTION_FILTERS` (`Frontend/components/activity-log-panel.tsx`) liste `auth/patient/appointment/medicament/analysis/user` mais pas `security`.
5. **Un seul mécanisme de journalisation pour les événements de sécurité** (la table `activity_logs`, modifiable en base) — aucune trace fichier parallèle, donc pas de défense en profondeur contre la falsification des journaux d'audit (menace explicitement citée par C9).

Décisions validées avec l'utilisateur : l'alerting externe (Slack/email — le canal `slack` existe dans `config/logging.php` sans webhook réel configuré) reste **hors périmètre, documenté comme dette**, comme le SMTP pour la récupération de mot de passe en C7. Un second canal de journalisation fichier dédié aux événements `security.*` est en revanche **inclus**, en parallèle de la table `activity_logs` existante.

## Étape 1 — Sanitisation centralisée contre l'injection de logs

Fichier : `Backend/MediAssist/app/Services/ActivityLogger.php`. Nouvelle méthode privée `sanitizeForLog()`, appliquée à `$description` et `$user_name` dans `log()` — un seul point de correction couvre tous les appelants actuels et futurs.

## Étape 2 — Journaliser les échecs de connexion

Fichier : `Backend/MediAssist/app/Http/Controllers/AuthController.php::login`. Sur échec de `Auth::attempt()`, appel à `ActivityLogger::log('security.login_failed', ...)` avant de renvoyer 401.

## Étape 3 — Journaliser les dépassements de rate-limit

Fichier : `Backend/MediAssist/app/Providers/AppServiceProvider.php`. Callback `response()` sur les limiteurs `login` et `patient-summary`, journalisant `security.rate_limited` avant de renvoyer le 429.

## Étape 4 — Canal de journalisation fichier dédié aux événements de sécurité

Fichier : `Backend/MediAssist/config/logging.php` — nouveau canal `security` (daily, 90 jours de rétention). `ActivityLogger::log()` y écrit aussi, en parallèle de `activity_logs`, pour tout `$action` commençant par `security.`.

## Étape 5 — Frontend : catégorie "Sécurité" dans le Journal d'activité

Fichier : `Frontend/components/activity-log-panel.tsx` — nouvelle entrée dans `ACTION_FILTERS`, icône (`ShieldAlert`) et couleur (rouge) dédiées dans `actionIcon()`/`actionColor()`.

## Hors périmètre (décidé explicitement, à documenter comme dette)

- **Alerting externe (Slack/email sur événement critique).** Le canal `slack` existe mais nécessite une URL de webhook réelle, absente du projet.
- **Réponse automatique aux attaques détectées** (invalidation de session, verrouillage de compte après N échecs).
- **Journalisation centralisée / expédiée** (ELK, Loki, Fluentd).
- **Chaînage/signature cryptographique des logs** (tamper-evident).

## Vérification

1. `php -l` sur les fichiers PHP modifiés ; `php artisan test`.
2. Test live : mauvais mot de passe → `security.login_failed` en base, sans `user_id`.
3. Test live : 6 tentatives rapides sur le même compte → la 6ᵉ crée `security.rate_limited` en plus du `429`.
4. Test live : chaîne contenant `\r\n` déclenchant un événement journalisé → vérifier l'absence de saut de ligne brut, **dans la table ET dans le fichier `security.log`**.
5. `tsc --noEmit` côté frontend.
6. Test au navigateur : Paramètres → Journal, filtre "Sécurité".
7. `git status` final.

## Documentation

`docs/PLAN-C9-JOURNALISATION-SECURITE.md` (ce fichier) et `docs/SECURITE-C9-JOURNALISATION-SECURITE.md`, avec un renvoi explicite vers `docs/SECURITE-A01-BROKEN-ACCESS-CONTROL.md` pour la partie `security.access_denied` déjà livrée par ce round-là.
