> Statut : **exécuté**. Toutes les étapes ont été implémentées et vérifiées en conditions réelles (une piste — le CSP par nonce — a été testée puis abandonnée en cours de route pour une raison technique documentée à l'étape 2). Le détail complet, avec le code avant/après, se trouve dans [SECURITE-C8-SECURITE-NAVIGATEUR.md](./SECURITE-C8-SECURITE-NAVIGATEUR.md).

# Sécuriser les en-têtes navigateur (OWASP C8) sur MediAssist

## Contexte

Trois audits parallèles (backend Laravel, frontend Next.js, structure des documents C5/C7 existants) ont confronté MediAssist au contrôle proactif OWASP C8 *"Exploiter les fonctionnalités de sécurité du navigateur"*, qui prévient notamment XSS, clickjacking, fuite d'informations via `Referer`, confusion de type MIME et détournement de session.

Ce qui a été trouvé :

1. **En-têtes déjà en place, en miroir sur les deux couches** — `Backend/MediAssist/app/Http/Middleware/SecurityHeaders.php` (enregistré globalement dans `bootstrap/app.php`) et `Frontend/next.config.mjs::headers()` définissaient déjà `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: geolocation=(), microphone=(), camera=()`.
2. **Content-Security-Policy totalement absent** des deux côtés, et absent aussi de `nginx/default.conf` (qui ne sert que le backend, sans aucun en-tête).
3. **Strict-Transport-Security (HSTS) totalement absent** — aucun `URL::forceScheme`, aucune directive nginx ; l'app tourne en HTTP simple en local (pas de TLS configuré dans `docker-compose.yml`).
4. **`Backend/MediAssist/config/cors.php`** : `supports_credentials: true`, `exposed_headers: ['*']`, et une IP LAN codée en dur (`192.168.1.3`/`192.168.1.159`), alors que l'authentification réelle est **100% Bearer token** (confirmé : aucun `credentials: 'include'`/cookie cross-origin nulle part dans `Frontend/`).
5. **`Backend/MediAssist/app/Http/Middleware/HandleCors.php`** : fichier mort — pas une vraie classe middleware, jamais enregistré, un simple tableau de config qui ne s'exécute jamais, avec une liste d'origines différente et trompeuse par rapport à `config/cors.php`.
6. **`.env.example`** ne documentait pas `SESSION_SECURE_COOKIE`/`SESSION_SAME_SITE`, alors que `config/session.php` a déjà de bons défauts (`secure` par défaut `true`, `http_only` `true`, `same_site` `lax`).

Contraintes identifiées pour ne rien casser :
- Aucun `<script>` inline dans les pages principales du frontend (seuls des popups d'impression ouverts via `window.open()` + `document.write()`, des documents séparés non couverts par le CSP de la page principale).
- Du style inline React (`style={{...}}`) existe un peu partout → `style-src` a besoin de `'unsafe-inline'`.
- Aucune iframe nulle part (ni intégrée, ni intégrante) → `frame-ancestors 'none'` cohérent avec `X-Frame-Options: DENY` déjà en place.
- Token d'auth en `localStorage` (pas de cookie) → le CSP protège contre son exfiltration via XSS, motivation principale du contrôle ici.

Décisions validées avec l'utilisateur : CSP pragmatique sans nonces au départ (`script-src 'self'`) ; nettoyage CORS complet (`supports_credentials: false`, retrait de l'IP LAN, suppression du fichier mort) ; HSTS émis uniquement quand la requête est réellement en HTTPS.

**Rebondissement en cours d'implémentation** : un test réel a montré que `script-src 'self'` (sans `'unsafe-inline'`) casse l'hydratation Next.js sur **toutes** les pages, car l'App Router injecte des `<script>` inline (`self.__next_f.push(...)`) pour transporter les données de rendu serveur — un mécanisme interne à Next.js, pas du code applicatif. Le correctif recommandé par Next.js (nonce généré par requête via `middleware.ts`) a été implémenté puis testé, mais s'est heurté à une seconde contrainte : la majorité des pages de l'app sont pré-rendues **statiquement au build** (rendu `○ Static`), et un nonce doit être unique par requête — impossible à injecter dans une page figée au build. Confirmé par test réel : sur ces pages, aucun nonce n'atteint les scripts internes de Next.js, ce qui aurait cassé leur hydratation. Après validation avec l'utilisateur, la piste nonce a été abandonnée au profit de `script-src 'self' 'unsafe-inline'` (comme `style-src`), pour préserver le rendu statique et ses gains de performance/cache.

## Étape 1 — Laravel : CSP + HSTS conditionnel dans `SecurityHeaders.php`

Fichier : `Backend/MediAssist/app/Http/Middleware/SecurityHeaders.php`. Ajouter après les en-têtes existants :

```php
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

if ($request->isSecure()) {
    $response->headers->set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}
```

Cette API n'a qu'une seule vue Blade (`resources/views/welcome.blade.php`, la page par défaut de Laravel, sans `<script>`) — `script-src` peut donc rester strict côté backend, sans `'unsafe-inline'`.

## Étape 2 — Next.js : CSP dans `next.config.mjs`

Fichier : `Frontend/next.config.mjs::headers()`. Ajouter aux en-têtes existants :

```js
{
  key: "Content-Security-Policy",
  value: [
    "default-src 'self'",
    "script-src 'self'",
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
```

(`backendOrigin` dérivé de `NEXT_PUBLIC_API_URL`, même logique que `Frontend/lib/api.ts`.)

Pour HSTS, utiliser la fonctionnalité `has` de Next.js (matching conditionnel sur les en-têtes de la requête) pour ne l'émettre que si un proxy amont signale du HTTPS :

```js
{
  source: '/:path*',
  has: [{ type: 'header', key: 'x-forwarded-proto', value: 'https' }],
  headers: [
    { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
  ],
},
```

**Note d'implémentation** : `script-src 'self'` seul a été testé et a cassé l'hydratation Next.js sur toutes les pages (voir Contexte). La piste nonce via `middleware.ts` a ensuite été testée puis abandonnée (incompatible avec le rendu statique de la majorité des pages). Le CSP final utilise `script-src 'self' 'unsafe-inline'`.

## Étape 3 — Laravel : nettoyage CORS

`Backend/MediAssist/config/cors.php` :
- `supports_credentials` → `false`.
- Retrait des IP LAN codées en dur ; garder `localhost`/`127.0.0.1` en dev, ajouter `env('FRONTEND_URL')` pour la prod.
- `exposed_headers` : `[]` (confirmé par audit qu'aucun header custom de réponse n'est lu par le frontend).

Supprimer `Backend/MediAssist/app/Http/Middleware/HandleCors.php` (fichier mort).

## Étape 4 — Laravel : documenter les cookies de session dans `.env.example`

Ajouter à côté de `SESSION_DRIVER`/`SESSION_LIFETIME` :

```
SESSION_SECURE_COOKIE=true
SESSION_SAME_SITE=lax
```

## Hors périmètre (décidé explicitement, à documenter comme dette)

- **CSP par nonce** — testé, cassait le rendu statique majoritaire de l'app ; `'unsafe-inline'` accepté sur `script-src` côté Next.js comme compromis.
- **Mise en place de TLS elle-même** (nginx/certificats) — seul le mécanisme d'émission conditionnelle de HSTS est en place, prêt à s'activer dès qu'un proxy TLS-terminating existera.
- **Configuration Sanctum "stateful domains"** — reste en place bien qu'inutilisée (auth 100% Bearer) ; c'est de la configuration d'auth, hors périmètre d'un contrôle sur les en-têtes navigateur.

## Vérification

1. `php -l` sur les fichiers PHP modifiés.
2. `php artisan test` (suite complète) — confirmer qu'aucun test ne dépendait de l'ancien comportement CORS.
3. `curl -sI` sur le backend (avec et sans `X-Forwarded-Proto: https`) → CSP toujours présent, HSTS seulement en HTTPS.
4. `npm run build` puis `curl -sI` sur le frontend démarré en production (`next start`), avec et sans `x-forwarded-proto: https` → même vérification.
5. Test réel de l'hydratation Next.js avec le CSP final (a révélé et fait corriger le problème `script-src 'self'` seul, voir Contexte).
6. `git status` final.

## Documentation

`docs/PLAN-C8-SECURITE-NAVIGATEUR.md` (ce fichier) et `docs/SECURITE-C8-SECURITE-NAVIGATEUR.md` (rapport final avec code avant/après réel et résultats de vérification), suivant la structure des documents C5/C7 existants.
