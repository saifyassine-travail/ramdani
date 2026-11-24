> Statut : **exécuté**. Toutes les étapes ont été implémentées et vérifiées en conditions réelles. Le détail complet, avec le code avant/après, se trouve dans [SECURITE-A04-CONCEPTION-SECURISEE.md](./SECURITE-A04-CONCEPTION-SECURISEE.md).

# Finitions A01 + Sécuriser la conception (OWASP A04) sur MediAssist

## Contexte

Le round A01 (contrôle d'accès) existant a été vérifié en détail contre 4 points précis soulevés par l'utilisateur (Policies/Gates, IDOR par changement d'ID, directory listing, Next.js comme seule barrière) : tous déjà couverts ou choix de conception délibérés documentés. Deux finitions mineures restaient.

Une cartographie complète du Top 10 OWASP 2021 contre les documents existants montre que **A04 (Insecure Design) et A08 (Software and Data Integrity Failures) sont les deux seules lettres jamais traitées**. Décision validée avec l'utilisateur : traiter A04 dans ce round.

Découvertes principales : les routes `/api/backup/*` n'étaient protégées que par `auth:sanctum` (n'importe quel rôle pouvait exporter/restaurer toute la base) ; les actions financières de rendez-vous (`update-price`, `update-credit`, `toggle-free-consultation`) n'avaient aucune permission spécifique ; le rate limiting ne couvrait que `/login` et la génération de résumé IA, laissant sans limite la création de compte, le changement de mot de passe, l'upload OCR, l'upload de documents, l'import de médicaments, les sauvegardes et l'agrégation d'actualités ; `User::$fillable` incluait `role`/`permissions`, une faille d'escalade de privilège latente si un futur `User::create($request->all())` était écrit par erreur.

Décisions validées : `/api/backup/*` → `role:admin` ; actions financières de RDV → `role:admin,doctor`.

## Étape 1 — Finitions A01

`nginx/default.conf` : `autoindex off` explicite + blocage des dotfiles. `docs/SECURITE-A01-BROKEN-ACCESS-CONTROL.md` : puce documentant le choix middleware plutôt que Policies/Gates.

## Étape 2 — Restreindre l'accès aux sauvegardes

`routes/api.php` : groupe `backup` passe de `auth:sanctum` à `['auth:sanctum', 'role:admin', 'throttle:backup-ops']`.

## Étape 3 — Restreindre les actions financières de rendez-vous

`update-price`, `update-credit`, `toggle-free-consultation` reçoivent `->middleware('role:admin,doctor')`. `update-status` reste ouvert à tout le personnel (gestion de file d'attente).

## Étape 4 — Rate limiting par conception

5 nouveaux limiteurs (`account-security`, `heavy-upload`, `bulk-import`, `backup-ops`, `news-feed`) appliqués à 13 routes précédemment sans limite.

## Étape 5 — Retirer `role`/`permissions` de `User::$fillable`

Assignation explicite dans `SettingsController::createUser`, et dans les 4 call sites de test/seed qui dépendaient de l'ancien comportement (`PatientSummaryControllerTest`, `PatientSummaryServiceTest`, `PatientSummaryTest`, `DemoDataSeeder`).

## Hors périmètre (décidé explicitement, à documenter comme dette)

- Redis comme cache store du rate limiter (service déjà présent dans docker-compose, non branché — non testable dans cet environnement sans Docker).
- Machine à états sur `AppointmentController::updateStatus` (risque de casser des usages métier légitimes).
- `permission:appointments` manquant sur tout le groupe `appointments` (question d'architecture plus large, relève d'A01 déjà fermé).

## Vérification

1. `php -l` sur tous les fichiers modifiés.
2. Test réel : `/api/backup/list` avec token infirmier → `403` ; token admin → succès.
3. Test réel : `update-price` avec token infirmier → `403` ; token médecin → `200`.
4. Test réel : 11 appels rapides à une route `account-security` → le 11ᵉ renvoie `429`, loggé en `security.rate_limited`.
5. **Régression détectée et corrigée en cours de route** : 4 fichiers (3 tests + 1 seeder) mass-assignaient `role`/`permissions` via `User::create([...])` — cassés par le retrait de `$fillable`. Corrigés en assignation explicite, `php artisan test` repassé de 70/80 à 79/80 (seul échec restant : préexistant, sans rapport).
6. `git status` final.

## Documentation

`docs/PLAN-A04-CONCEPTION-SECURISEE.md` (ce fichier) et `docs/SECURITE-A04-CONCEPTION-SECURISEE.md`.
