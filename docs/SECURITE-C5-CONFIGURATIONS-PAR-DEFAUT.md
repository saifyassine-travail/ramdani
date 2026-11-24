# Sécurité — OWASP C5 : Configurations sécurisées par défaut

## 1. Contexte

OWASP Proactive Control C5 impose qu'une application démarre dans un état sécurisé sans configuration supplémentaire : identifiants non-triviaux, permissions minimales par défaut, fonctionnalités inutiles désactivées, en-têtes HTTP de protection présents. MediAssist n'utilise pas d'infrastructure cloud/IaC — l'audit a donc porté sur l'équivalent applicatif (Laravel + Next.js), pas sur Terraform/S3/conteneurs.

Deux audits parallèles (backend + frontend/mobile) ont été menés. Cinq problèmes concrets ont été retenus et corrigés ci-dessous.

## 2. Routes non authentifiées dupliquées (critique)

`Backend/MediAssist/routes/web.php` réexposait l'intégralité de la logique de rendez-vous et de recherche patient **sans middleware d'authentification**, à la racine du site (pas de préfixe `/api`, pas de `auth:sanctum`). Ces routes dupliquaient exactement ce que `routes/api.php` protège déjà correctement avec `auth:sanctum` + `permission:...`. Vérifié que le frontend n'appelle jamais ces routes (son `baseURL` inclut toujours `/api`) — elles étaient mortes mais restaient un contournement total de tout le travail de contrôle d'accès (OWASP A01) pour quiconque les découvrait par URL directe.

**Avant** (`routes/web.php`) :
```php
<?php

use Illuminate\Support\Facades\Route;
use App\Http\Controllers\BackupController;

use App\Http\Controllers\AppointmentController;
use App\Http\Controllers\PatientController;

Route::prefix('appointments')->group(function () {
    Route::get('/{date?}', [AppointmentController::class, 'index']);
    Route::get('/monthly-counts/{yearMonth}', [AppointmentController::class, 'monthlyCounts']);
    Route::post('/update-status', [AppointmentController::class, 'updateStatus']);
    Route::post('/toggle-mutuelle', [AppointmentController::class, 'toggleMutuelle']);
    Route::put('/{id}/details', [AppointmentController::class, 'editAppointmentDetails']);
    Route::get('/{id}/last-info', [AppointmentController::class, 'getLastAppointmentInfo']);
    Route::post('/update-price', [AppointmentController::class, 'updatePrice']);
    Route::get('/{id}/edit-data', [AppointmentController::class, 'showEditData']);
    Route::get('/search-medicaments', [AppointmentController::class, 'searchMedicaments']);
    Route::get('/search-analyses', [AppointmentController::class, 'searchAnalyses']);
    Route::post('/', [AppointmentController::class, 'store']);
    Route::post('/v1', [AppointmentController::class, 'storeV1']);
    Route::post('/{id}/add-control', [AppointmentController::class, 'addControl']);
});
Route::get('/patients/search', [AppointmentController::class, 'search']);

// Google OAuth routes for Drive linking
Route::get('/auth/google', [BackupController::class, 'redirectToGoogle'])->name('auth.google');
Route::get('/auth/google/callback', [BackupController::class, 'handleGoogleCallback'])->name('auth.google.callback');
```

**Après** :
```php
<?php

use Illuminate\Support\Facades\Route;
use App\Http\Controllers\BackupController;

// Google OAuth routes for Drive linking
Route::get('/auth/google', [BackupController::class, 'redirectToGoogle'])->name('auth.google');
Route::get('/auth/google/callback', [BackupController::class, 'handleGoogleCallback'])->name('auth.google.callback');
```

Les routes `auth/google*` sont conservées volontairement : le navigateur y est redirigé pendant le flux OAuth et ne peut pas porter de token Sanctum à ce stade ; leur sécurité repose sur le paramètre `state` signé, déjà vérifié dans `BackupController::redirectToGoogle`/`handleGoogleCallback`.

**Vérifié** : `php artisan route:list` ne montre plus qu'une seule occurrence de chaque route, sous `/api` avec `auth:sanctum`. `curl http://127.0.0.1:8000/appointments/2026-01-01` → `404` (au lieu de `200` sans token avant correctif). `curl http://127.0.0.1:8000/api/patients/search?term=x` sans token → toujours `401` (non-régression).

## 3. Identifiants et valeurs par défaut dangereux

### 3.1 Mot de passe DB de secours en dur

`Backend/MediAssist/config/database.php:93` — la connexion `pgsql` (celle réellement utilisée) avait un mot de passe de repli codé en dur, présent dans l'historique git depuis le premier commit, contrairement aux autres connexions (`mysql`, `sqlite`, `sqlsrv`) qui défaut à une chaîne vide.

**Avant :**
```php
'password' => env('DB_PASSWORD', 'saiftouil0'),
```

**Après :**
```php
'password' => env('DB_PASSWORD', ''),
```

### 3.2 Gabarit `.env.example` avec débogage activé

`Backend/MediAssist/.env.example:4` suggérait `APP_DEBUG=true` comme valeur par défaut — un mauvais modèle qui, s'il est copié tel quel en production, expose les traces d'exception complètes aux clients de l'API.

**Avant :**
```
APP_DEBUG=true
```

**Après :**
```
APP_DEBUG=false
```

## 4. En-têtes de sécurité HTTP absents

Ni le backend ni le frontend ne définissaient d'en-têtes de protection standard (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`), laissant l'application exposée par défaut au MIME-sniffing, au clickjacking (embarquement dans une `<iframe>` tierce) et à une fuite excessive du `Referer`/des capacités navigateur (géolocalisation, micro, caméra).

### 4.1 Backend — nouveau middleware global

Nouveau fichier `Backend/MediAssist/app/Http/Middleware/SecurityHeaders.php` :
```php
<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class SecurityHeaders
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        $response->headers->set('X-Content-Type-Options', 'nosniff');
        $response->headers->set('X-Frame-Options', 'DENY');
        $response->headers->set('Referrer-Policy', 'strict-origin-when-cross-origin');
        $response->headers->set('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');

        return $response;
    }
}
```

Enregistré globalement dans `bootstrap/app.php` :

**Avant :**
```php
        $middleware->redirectGuestsTo(fn () => null);
```

**Après :**
```php
        $middleware->redirectGuestsTo(fn () => null);

        $middleware->append(\App\Http\Middleware\SecurityHeaders::class);
```

Pas de CSP côté backend (API JSON pure, aucun HTML rendu) ; pas de HSTS forcé ici, pour ne pas casser le développement local en HTTP — à ajouter côté reverse-proxy en production si besoin.

### 4.2 Frontend

`Frontend/next.config.mjs` :

**Avant :**
```js
  compress: true,
  productionBrowserSourceMaps: false,
```

**Après :**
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
  compress: true,
  productionBrowserSourceMaps: false,
```

**Vérifié** : `curl -I` sur une route API et sur une page frontend montre bien les 4 en-têtes en réponse.

## 5. Configurations trop permissives par défaut

### 5.1 CORS — méthodes/en-têtes réduits au strict nécessaire

`Backend/MediAssist/config/cors.php` combinait un joker (`*`) sur les méthodes et en-têtes autorisés avec `supports_credentials => true` — plus large que ce que le frontend/mobile envoie réellement (vérifié dans `Frontend/lib/api.ts`).

**Avant :**
```php
    'allowed_methods' => ['*'],
    ...
	'allowed_headers' => ['*'],
```

**Après :**
```php
    'allowed_methods' => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    ...
	'allowed_headers' => ['Content-Type', 'Authorization', 'Accept', 'X-Requested-With', 'X-XSRF-TOKEN'],
```

### 5.2 Sanctum — expiration de token forcée par défaut

`Backend/MediAssist/config/sanctum.php:47` — les tokens d'API n'expiraient jamais par défaut.

**Avant :**
```php
    'expiration' => null,
```

**Après :**
```php
    'expiration' => env('SANCTUM_TOKEN_EXPIRATION', 43200), // 30 jours, configurable par env
```

### 5.3 Cookie de session — HTTPS-only par défaut

`Backend/MediAssist/config/session.php:172` — le cookie de session (utilisé pour le flux CSRF/Sanctum stateful) n'était pas forcé en HTTPS-only.

**Avant :**
```php
    'secure' => env('SESSION_SECURE_COOKIE'),
```

**Après :**
```php
    'secure' => env('SESSION_SECURE_COOKIE', true),
```

Le `.env` de développement local (HTTP) a reçu l'override explicite `SESSION_SECURE_COOKIE=false` pour ne pas casser l'authentification en local — c'est l'environnement de production qui doit rester sur le défaut sécurisé (`true`).

**Vérifié** : préflight CORS `OPTIONS` avec méthode `PUT` + header `Authorization` depuis `http://localhost:3000` → `204`, avec `Access-Control-Allow-Methods`/`Access-Control-Allow-Headers` couvrant bien ce qui est demandé (non-régression).

## 6. Hors périmètre (décidé explicitement)

- **15 scripts de debug/inspection commités à la racine du backend** (`read_log.php`, `debug_api.php`, `check_tables.php`, etc.) — ajoutés au `.gitignore` pour empêcher tout nouveau commit les concernant, mais **conservés dans le suivi git existant** (retrait du cache refusé lors de l'exécution — décision : les garder trackés pour l'instant plutôt que forcer un `git rm --cached`). Ils restent présents sur disque pour l'usage local du développeur.
- **Compte admin de démonstration** dans `database/seeders/DemoDataSeeder.php` (mot de passe `password123`) — ce seeder n'est pas branché sur `db:seed` (`DatabaseSeeder::run()` ne l'appelle pas), risque théorique uniquement si exécuté manuellement contre une base réelle.
- **`eslint.ignoreDuringBuilds` / `typescript.ignoreBuildErrors`** dans `next.config.mjs` — corriger les ~200 erreurs de type préexistantes est un chantier de qualité de code séparé, sans lien direct avec la sécurité par défaut.
