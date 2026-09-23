> Statut : **exécuté** (à l'exception du retrait du suivi git des scripts de debug, refusé lors de l'exécution — voir section 6 de [SECURITE-C5-CONFIGURATIONS-PAR-DEFAUT.md](./SECURITE-C5-CONFIGURATIONS-PAR-DEFAUT.md)). Le résumé de ce qui a réellement été livré, avec le code avant/après complet pour chaque correctif, se trouve dans [SECURITE-C5-CONFIGURATIONS-PAR-DEFAUT.md](./SECURITE-C5-CONFIGURATIONS-PAR-DEFAUT.md).

# Configurations sécurisées par défaut (OWASP C5) sur MediAssist

## Contexte

Deux audits parallèles (backend Laravel + frontend Next.js/mobile) ont vérifié MediAssist contre le contrôle proactif OWASP C5 *"Configurations sécurisées par défaut"* (→ OWASP Top 10 2021 A05 — Mauvaise configuration de sécurité). L'application n'utilise pas d'infrastructure cloud/IaC, donc les recommandations Terraform/S3/conteneurs du document ne s'appliquent pas ; l'audit s'est concentré sur l'équivalent applicatif : identifiants par défaut, permissivité des configurations, fonctionnalités inutiles activées, en-têtes de sécurité manquants.

Findings retenus, validés avec l'utilisateur :

1. **Critique — routes non authentifiées dupliquées (`routes/web.php`).** Ce fichier réexpose `appointments/*`, `/patients/search` et duplique la logique métier **sans aucun middleware d'authentification**, accessible directement à la racine (`GET /appointments/2026-01-01`, `POST /appointments`, etc. — pas de préfixe `/api`, pas de `auth:sanctum`). Vérifié : le frontend n'appelle jamais ces routes (son `baseURL` inclut toujours `/api`, donc `this.request('/patients/search')` résout vers la route protégée de `api.php`). Ces routes sont mortes et dangereuses — c'est un contournement complet du travail A01 (Broken Access Control) pour qui les trouve.
2. **Identifiants/valeurs par défaut dangereux.**
   - `config/database.php:93` : `'password' => env('DB_PASSWORD', 'saiftouil0')` — mot de passe de secours en dur, unique parmi les connexions (les autres défaut à `''`).
   - `.env.example:4` : `APP_DEBUG=true` — mauvais gabarit, invite à laisser le débogage actif si copié sans modification (le vrai `.env` de dev a `APP_DEBUG=true`, ce qui est acceptable en local mais ne doit pas être le modèle suggéré).
3. **En-têtes de sécurité HTTP absents.** Ni le backend (aucun middleware, `bootstrap/app.php` n'en ajoute aucun) ni le frontend (`next.config.mjs` n'a pas de fonction `headers()`) ne définissent `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` ou HSTS.
4. **Configurations trop permissives par défaut.**
   - `config/cors.php` : `allowed_methods => ['*']` et `allowed_headers => ['*']` (alors que l'API n'utilise qu'un jeu de méthodes/headers fixe) combinés à `supports_credentials => true`.
   - `config/sanctum.php:47` : `'expiration' => null` — les tokens d'API n'expirent jamais.
   - `config/session.php:172` : `'secure' => env('SESSION_SECURE_COOKIE')` (défaut `null`/false) — le cookie de session Laravel (CSRF/Sanctum stateful) n'est pas forcé en HTTPS-only par défaut.

Hors périmètre (déjà décidé) : les 15 scripts de debug/inspection commités à la racine du backend (`read_log.php`, `debug_api.php`, `check_tables.php`, etc.) — **conservés sur disque mais retirés du suivi git** via `.gitignore`, pas supprimés (l'utilisateur les utilise encore localement). Aussi hors périmètre : le compte admin de démonstration dans `DemoDataSeeder.php` (seeder non branché sur `db:seed`, risque théorique) et `eslint.ignoreDuringBuilds`/`typescript.ignoreBuildErrors` dans `next.config.mjs` (corriger les 202 erreurs de type préexistantes est un chantier séparé, sans lien avec C5).

## Étape 1 — Supprimer les routes non authentifiées dupliquées

Fichier : `Backend/MediAssist/routes/web.php`.

Supprimer entièrement le bloc `Route::prefix('appointments')->group(...)` (lignes 9-23) et la ligne `Route::get('/patients/search', ...)` (ligne 24) — logique déjà présente et protégée dans `routes/api.php`. **Conserver** les routes `auth/google` et `auth/google/callback` (lignes 26-28) : elles doivent rester accessibles sans token Sanctum car c'est le navigateur qui y est redirigé pendant le flux OAuth ; leur sécurité repose déjà sur le paramètre `state` signé (vérifié dans `BackupController::redirectToGoogle`/`handleGoogleCallback`).

## Étape 2 — Retirer les identifiants/valeurs par défaut dangereux

- `Backend/MediAssist/config/database.php:93` : remplacer `env('DB_PASSWORD', 'saiftouil0')` par `env('DB_PASSWORD', '')`, aligné sur les autres connexions (mysql, sqlite, sqlsrv) qui défaut déjà à `''`. Force une configuration explicite au lieu d'un mot de passe recyclable trouvé dans l'historique git.
- `Backend/MediAssist/.env.example:4` : `APP_DEBUG=true` → `APP_DEBUG=false`, pour que le gabarit copié par un nouveau développeur/déploiement parte sur l'option la plus sûre par défaut.

## Étape 3 — Ajouter les en-têtes de sécurité HTTP par défaut

### 3.1 Backend

Nouveau middleware `Backend/MediAssist/app/Http/Middleware/SecurityHeaders.php`, ajoutant à chaque réponse :
```php
$response->headers->set('X-Content-Type-Options', 'nosniff');
$response->headers->set('X-Frame-Options', 'DENY');
$response->headers->set('Referrer-Policy', 'strict-origin-when-cross-origin');
$response->headers->set('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
```
Enregistré comme middleware global dans `bootstrap/app.php` (`->withMiddleware(function (Middleware $middleware) { $middleware->append(\App\Http\Middleware\SecurityHeaders::class); ... })`), à côté de l'alias existant. Pas de CSP côté backend (API JSON pure, pas de HTML rendu) ; pas de HSTS forcé ici pour éviter de casser le dev en HTTP local — sera ajouté côté reverse-proxy/prod le cas échéant, hors périmètre applicatif.

### 3.2 Frontend

Ajouter une fonction `headers()` dans `Frontend/next.config.mjs`, appliquée à toutes les routes (`source: "/:path*"`) :
```js
async headers() {
  return [
    {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "geolocation=(), microphone=(), camera=()" },
      ],
    },
  ]
},
```
Pas de CSP stricte ici non plus (risque élevé de casser l'app sans un audit dédié de toutes les sources de script/style utilisées — ce serait un chantier à part) ; on reste sur le socle "secure by default" à faible risque de régression.

## Étape 4 — Réduire la permissivité des configurations par défaut

- `Backend/MediAssist/config/cors.php` : remplacer `'allowed_methods' => ['*']` par `['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']` et `'allowed_headers' => ['*']` par `['Content-Type', 'Authorization', 'Accept', 'X-Requested-With', 'X-XSRF-TOKEN']` — couvre exactement ce que le frontend/mobile envoie aujourd'hui (vérifié dans `Frontend/lib/api.ts`), tout en éliminant le wildcard combiné à `supports_credentials: true`.
- `Backend/MediAssist/config/sanctum.php:47` : `'expiration' => null` → `'expiration' => env('SANCTUM_TOKEN_EXPIRATION', 43200)` (30 jours en minutes), avec fallback configurable par env plutôt qu'un défaut "jamais".
- `Backend/MediAssist/config/session.php:172` : `'secure' => env('SESSION_SECURE_COOKIE')` → `'secure' => env('SESSION_SECURE_COOKIE', true)`, pour que le cookie soit HTTPS-only par défaut sauf override explicite en dev local (où `.env` peut positionner `SESSION_SECURE_COOKIE=false` si besoin en HTTP pur).

## Étape 5 — Scripts de debug : retirer du suivi git sans les supprimer

Ajouter à `Backend/MediAssist/.gitignore` la liste des 15 scripts. Puis `git rm --cached` sur ces 15 fichiers (les fichiers restent sur le disque local, seulement retirés du suivi/de l'historique futur).

> Note d'exécution : l'ajout au `.gitignore` a été fait ; le `git rm --cached` a été refusé par l'utilisateur lors de l'exécution et n'a donc **pas** été appliqué — les 15 scripts restent trackés par git pour l'instant.

## Vérification

1. `php artisan route:list` avant/après l'étape 1 → confirmer que `GET /appointments/{date?}`, `POST /appointments`, `GET /patients/search` n'apparaissent plus qu'une fois (sous `/api`, avec middleware `auth:sanctum`), et que `/auth/google*` reste présent. ✅ vérifié.
2. Requête `curl` sur une route supprimée → `404`. ✅ vérifié.
3. `curl -i http://127.0.0.1:8000/api/patients/search?term=x` sans token → reste `401`. ✅ vérifié.
4. `curl -i` sur un endpoint API → présence de `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`. ✅ vérifié côté backend (curl live) et frontend (appel direct de `next.config.mjs`).
5. Préflight CORS `OPTIONS` avec méthode `PUT` + header `Authorization` → toujours accepté (`204`). ✅ vérifié.
6. `php -l` sur tous les fichiers PHP modifiés/créés. ✅ vérifié.
7. Connexion complète en local après les changements CORS/session → `.env` local reçoit `SESSION_SECURE_COOKIE=false` pour ne pas casser l'auth en HTTP.

## Documentation

Comme pour A01 et C3, `docs/SECURITE-C5-CONFIGURATIONS-PAR-DEFAUT.md` documente le contexte et le code avant/après pour chaque étape.
