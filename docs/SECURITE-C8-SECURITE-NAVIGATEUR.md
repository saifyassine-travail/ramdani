# Sécurité — OWASP C8 : Exploiter les fonctionnalités de sécurité du navigateur

## 1. Contexte

OWASP Proactive Control C8 couvre l'ensemble des en-têtes HTTP et mécanismes navigateur permettant à une application web de renforcer sa propre défense côté client : Content-Security-Policy, X-Frame-Options, HSTS, Referrer-Policy, X-Content-Type-Options, Permissions-Policy, indicateurs de cookie (Secure/HttpOnly/SameSite), CORS. Il prévient notamment OWASP Top 10 **A03 — Injection (XSS)**, le clickjacking, la fuite d'informations via `Referer`, la confusion de type MIME et le détournement de session.

Trois audits parallèles (backend Laravel, frontend Next.js, structure des documents C5/C7 existants) ont confronté MediAssist à ce contrôle.

## 2. Ce qui était déjà correct

- `Backend/MediAssist/app/Http/Middleware/SecurityHeaders.php` (enregistré globalement dans `bootstrap/app.php`) et `Frontend/next.config.mjs::headers()` définissaient déjà, en miroir sur les deux couches : `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: geolocation=(), microphone=(), camera=()`.
- `config/session.php` a déjà de bons défauts pour les cookies de session : `secure` par défaut `true`, `http_only` `true`, `same_site` `lax`.
- L'authentification est 100% Bearer-token (`Authorization` header) — confirmé qu'aucun `credentials: 'include'`/cookie cross-origin n'existe nulle part dans `Frontend/` — donc pas de surface CSRF liée aux cookies de session.
- Aucune iframe nulle part dans l'app (ni intégrée, ni intégrante).

## 3. Correctifs apportés

### 3.1 Content-Security-Policy et HSTS conditionnel côté Laravel

Aucun CSP ni HSTS n'existait. `resources/views/welcome.blade.php` (la seule vue Blade de cette API, la page par défaut de Laravel) ne contient aucun `<script>` — `script-src` peut donc rester strict côté backend, sans `'unsafe-inline'`.

`Backend/MediAssist/app/Http/Middleware/SecurityHeaders.php` — **avant** :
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

**après** :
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

        // Content-Security-Policy (OWASP C8) : applique globalement. Cette
        // API n'a qu'une seule vue Blade (resources/views/welcome.blade.php,
        // la page par défaut de Laravel) et aucun <script> inline nulle
        // part côté serveur — script-src peut donc rester strict ici, sans
        // 'unsafe-inline' (contrairement au frontend Next.js, où du CSS
        // inline React force un compromis sur style-src — voir
        // docs/SECURITE-C8-*.md).
        $response->headers->set('Content-Security-Policy', implode('; ', [
            "default-src 'self'",
            "script-src 'self'",
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data:",
            "connect-src 'self'",
            "font-src 'self'",
            "object-src 'none'",
            "frame-ancestors 'none'",
            "base-uri 'self'",
            "form-action 'self'",
        ]));

        // Strict-Transport-Security : uniquement quand la requête est
        // réellement en HTTPS (directement ou via un proxy TLS-terminating
        // déclaré dans TrustProxies) — l'émettre en HTTP simple n'a aucun
        // effet protecteur et pourrait piéger un déploiement dev/local qui
        // n'a pas encore de certificat.
        if ($request->isSecure()) {
            $response->headers->set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        }

        return $response;
    }
}
```

**Vérifié en conditions réelles** :
- `curl -sI http://127.0.0.1:8010/api/health` → `Content-Security-Policy` présent, `Strict-Transport-Security` **absent** (HTTP simple).
- `curl -sI -H "X-Forwarded-Proto: https" ...` → `Strict-Transport-Security` reste absent, car Laravel ne fait pas confiance à cet en-tête sans `TrustProxies` configuré pour la vraie IP du proxy — comportement volontaire et sûr (ne jamais faire confiance à un en-tête spoofable sans déclarer explicitement le proxy de confiance) ; documenté comme limite en §4.
- `php artisan test` : 79/80 tests passent (le seul échec, `Tests\Feature\ExampleTest`, préexiste à ce travail — confirmé par `git stash`/re-run sur l'état antérieur — l'app est une API pure sans route `/`).

### 3.2 Content-Security-Policy côté Next.js — avec un rebondissement technique

`Frontend/next.config.mjs::headers()` — **avant** :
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

Un premier essai avec `script-src 'self'` (sans `'unsafe-inline'`) a été **testé en conditions réelles** (build + `next start` + inspection du HTML servi) et a révélé que l'App Router de Next.js injecte sur **chaque page** des `<script>` inline sans attribut (`self.__next_f.push(...)`) pour transporter les données de rendu serveur vers le client — un mécanisme interne à Next.js, pas du code applicatif. Sous un CSP strict sans `'unsafe-inline'` ni nonce, ces scripts auraient été bloqués par le navigateur et l'hydratation React aurait échoué sur l'ensemble de l'application.

Une deuxième piste — CSP par nonce généré à chaque requête via `middleware.ts`, le pattern recommandé par la documentation officielle Next.js — a été implémentée puis testée :

```ts
export function middleware(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64")
  const cspHeader = `... script-src 'self' 'nonce-${nonce}' 'strict-dynamic'; ...`
  // ... injection du nonce dans les en-têtes de requête et de réponse
}
```

Le test réel (`curl` + inspection du HTML) a montré que l'en-tête CSP portait bien un nonce différent à chaque requête, mais qu'**aucun** des `<script>` internes de Next.js (ni les scripts d'hydratation inline, ni les chunks `<script src="...">`) ne recevait ce nonce. Cause : la majorité des pages de MediAssist sont **pré-rendues statiquement au build** (`○ Static` dans la sortie de `next build` — `/login`, `/patients`, `/medecin`, etc.), et un nonce doit par nature être unique par requête, ce qui est impossible à injecter dans une page HTML figée une fois pour toutes au moment du build. Confirmé en lisant les sources de Next.js (`node_modules/next/dist/server/app-render/app-render.js`) : le nonce n'est propagé aux scripts internes que pour les routes réellement rendues dynamiquement par requête.

Après validation avec l'utilisateur, cette piste a été abandonnée (`middleware.ts` supprimé) plutôt que de forcer `export const dynamic = 'force-dynamic'` sur toutes les pages, ce qui aurait fait perdre le pré-rendu au build et le cache statique (`Cache-Control: s-maxage=31536000` observé en test) sur l'ensemble de l'app — un changement de performance disproportionné pour ce contrôle.

`Frontend/next.config.mjs::headers()` — **après** (version finale retenue) :
```js
async headers() {
  const backendOrigin = new URL(
    process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api"
  ).origin

  return [
    {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "geolocation=(), microphone=(), camera=()" },
        {
          key: "Content-Security-Policy",
          value: [
            "default-src 'self'",
            "script-src 'self' 'unsafe-inline'",
            "style-src 'self' 'unsafe-inline'",
            `img-src 'self' data: ${backendOrigin}`,
            `connect-src 'self' ${backendOrigin}`,
            "font-src 'self'",
            "object-src 'none'",
            "frame-ancestors 'none'",
            "base-uri 'self'",
            "form-action 'self'",
          ].join("; "),
        },
      ],
    },
    {
      source: "/:path*",
      has: [{ type: "header", key: "x-forwarded-proto", value: "https" }],
      headers: [
        { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
      ],
    },
  ]
},
```

`'unsafe-inline'` est accepté sur `script-src` (comme déjà sur `style-src`, à cause du style inline React `style={{...}}` utilisé un peu partout) — compromis pragmatique documenté en §4. Le CSP reste pleinement utile pour `object-src`, `frame-ancestors`, `base-uri`, `form-action`, `connect-src` et `img-src`, qui restreignent des surfaces d'attaque réelles indépendamment du script-src.

**Vérifié en conditions réelles** :
- `npm run build` → succès, 20 routes générées (statiques et dynamiques mélangées).
- `next start` + `curl -sI http://127.0.0.1:3012/login` et `/patients` → `Content-Security-Policy` présent et identique sur une page statique et une page dynamique.
- `curl -sI -H "x-forwarded-proto: https" ...` → `Strict-Transport-Security` présent uniquement dans ce cas ; absent sans cet en-tête.
- Inspection du HTML servi : les `<script>` internes de Next.js (chunks + hydratation) se chargent sans être bloqués (plus de dépendance à un nonce absent).

### 3.3 Nettoyage CORS

`config/cors.php` autorisait les credentials cross-origin et exposait tous les en-têtes de réponse, alors que l'authentification réelle est 100% Bearer token — confirmé par grep qu'aucun code frontend ne lit de header de réponse custom (`response.headers.get(...)` : aucune occurrence). Une IP LAN codée en dur traînait aussi dans la liste des origines autorisées.

`Backend/MediAssist/config/cors.php` — **avant** :
```php
<?php

return [
    'paths' => ['api/*', 'sanctum/csrf-cookie', 'login', 'logout', 'storage/*'],
    'allowed_methods' => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    'allowed_origins' => [
        'http://localhost:3000',
        'http://127.0.0.1:3000',
        'http://localhost:3001',
        'http://127.0.0.1:3001',
        // Local network addresses used in development
        'http://192.168.1.3:3000',
        'http://192.168.1.3:3001',
        // Expo web dev server (browser preview of the Mobile/ app) — native
        // Expo Go / device builds aren't subject to CORS, only this target is.
        'http://localhost:8081',
        'http://127.0.0.1:8081',
        'http://192.168.1.159:8081',
    ],
	'allowed_headers' => ['Content-Type', 'Authorization', 'Accept', 'X-Requested-With', 'X-XSRF-TOKEN'],
	'exposed_headers' => ['*'],
	'max_age' => 86400,
	'supports_credentials' => true,

];
```

**après** :
```php
<?php

return [
    'paths' => ['api/*', 'sanctum/csrf-cookie', 'login', 'logout', 'storage/*'],
    'allowed_methods' => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    'allowed_origins' => array_values(array_filter([
        'http://localhost:3000',
        'http://127.0.0.1:3000',
        'http://localhost:3001',
        'http://127.0.0.1:3001',
        // Expo web dev server (browser preview of the Mobile/ app) — native
        // Expo Go / device builds aren't subject to CORS, only this target is.
        'http://localhost:8081',
        'http://127.0.0.1:8081',
        // Production/LAN frontend origin, if any — never hardcode a specific
        // IP here (OWASP C8: was a stale 192.168.x.x address before).
        env('FRONTEND_URL'),
    ])),
	'allowed_headers' => ['Content-Type', 'Authorization', 'Accept', 'X-Requested-With', 'X-XSRF-TOKEN'],
	// No custom response header is read by any client (frontend/mobile) —
	// confirmed by grepping for response.headers.get(...) usage. '*' was
	// broader than needed.
	'exposed_headers' => [],
	'max_age' => 86400,
	// Auth is 100% Bearer-token (Authorization header), never cookie-based
	// cross-origin — confirmed no `credentials: 'include'`/cookie usage in
	// Frontend/. Cookies (Sanctum stateful) aren't part of this app's actual
	// traffic, so there is no reason to allow them cross-origin.
	'supports_credentials' => false,

];
```

En complément, `Backend/MediAssist/app/Http/Middleware/HandleCors.php` a été **supprimé** : ce fichier n'était pas une vraie classe middleware (juste un tableau de configuration retourné depuis le dossier `Middleware/`), jamais enregistré nulle part, avec une liste d'origines différente et trompeuse par rapport à `config/cors.php` réellement actif.

**Vérifié en conditions réelles** :
- `grep -rn "HandleCors"` après suppression → seule référence restante : `Illuminate\Http\Middleware\HandleCors` dans `app/Http/Kernel.php`, la classe **native** de Laravel, sans rapport avec le fichier mort supprimé.
- `php artisan test` : mêmes 79/80 tests passent, aucune régression liée au changement de `supports_credentials`/`exposed_headers`.

### 3.4 Documentation des cookies de session dans `.env.example`

`Backend/MediAssist/.env.example` — **avant** :
```
SESSION_DRIVER=file
SESSION_LIFETIME=120
```

**après** :
```
SESSION_DRIVER=file
SESSION_LIFETIME=120
# Déjà de bons défauts dans config/session.php (secure=true, http_only=true,
# same_site=lax) — documentés ici pour que ce ne soit pas un piège silencieux
# en cas de déploiement HTTP (OWASP C8).
SESSION_SECURE_COOKIE=true
SESSION_SAME_SITE=lax
```

## 4. Hors périmètre (décidé explicitement, documenté comme dette)

- **CSP par nonce.** Testé et abandonné : incompatible avec le rendu statique majoritaire de l'app (voir §3.2 pour le détail technique complet). `'unsafe-inline'` reste accepté sur `script-src`.
- **Mise en place effective de TLS** (certificats, nginx en HTTPS). Seul le mécanisme d'émission conditionnelle de HSTS est en place (basé sur `$request->isSecure()` côté Laravel et sur l'en-tête `x-forwarded-proto` côté Next.js) — prêt à s'activer dès qu'un proxy TLS-terminating de confiance sera configuré. Note testée : envoyer `X-Forwarded-Proto: https` sans déclarer le proxy dans `TrustProxies` ne suffit pas côté Laravel à faire passer `$request->isSecure()` à `true` — comportement volontaire de Laravel (ne pas faire confiance à un en-tête spoofable sans proxy de confiance déclaré), à documenter le jour d'un vrai déploiement HTTPS.
- **Configuration Sanctum "stateful domains".** Reste en place bien qu'inutilisée (auth 100% Bearer) — la retirer relève de la configuration d'authentification, hors périmètre d'un contrôle sur les en-têtes navigateur.

## 5. Vérifications effectuées

| Contrôle | Résultat |
|---|---|
| `php -l` sur les fichiers PHP modifiés | ✅ |
| `php artisan test` (suite complète) | ✅ 79/80 (1 échec préexistant, sans rapport — confirmé par `git stash`) |
| CSP présent sur les réponses Laravel | ✅ |
| HSTS absent en HTTP simple, absent aussi avec `X-Forwarded-Proto: https` sans proxy de confiance déclaré (comportement Laravel volontaire) | ✅ documenté comme limite |
| `npm run build` (Next.js) | ✅ 20 routes générées |
| CSP identique sur une page statique (`/login`) et une page dynamique (`/patients`) | ✅ |
| HSTS présent uniquement avec `x-forwarded-proto: https` côté Next.js | ✅ |
| `script-src 'self'` seul (premier essai) | ❌ cassait l'hydratation — détecté avant mise en prod, corrigé |
| CSP par nonce via `middleware.ts` (deuxième essai) | ❌ incompatible avec le rendu statique — détecté avant mise en prod, abandonné |
| Suppression de `HandleCors.php` : aucune référence résiduelle | ✅ (seule référence restante = la classe native Laravel, sans rapport) |
