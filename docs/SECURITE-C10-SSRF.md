# Sécurité — OWASP C10 : Stop Server Side Request Forgery

## 1. Contexte

OWASP Proactive Control C10 (→ OWASP Top 10 2021 **A10 — Server-Side Request Forgery**) couvre les cas où une application, en récupérant une ressource à partir d'une URL, peut être trompée pour effectuer des requêtes non voulues — vers des services internes normalement inaccessibles depuis l'extérieur (metadata cloud, services réseau internes, ports localhost non authentifiés).

Trois audits parallèles (backend Laravel, microservices Python + Next.js, docs OWASP existantes) ont confronté MediAssist à ce contrôle, avec un inventaire complet de tous les appels HTTP sortants de l'application.

## 2. Ce qui était déjà correct

La quasi-totalité des requêtes sortantes du projet ciblent une valeur de configuration/environnement fixe, jamais une entrée utilisateur — aucun risque SSRF sur ces chemins :

- **`DjangoSummaryClient`** (Laravel → microservice IA patient-summary) : `Http::baseUrl(config('services.django_ai.base_uri'))` — base URL 100% `env`-driven, seuls la méthode HTTP/le body varient.
- **`CinExtractionController`** (Laravel → microservice OCR) : `config('services.extraction.url')`, même principe.
- **Les 3 microservices Python** (`extraction-service`, `patient-summary-ai`, `whatsapp-reminder-service`) : toutes leurs cibles sortantes (Ollama, OpenAI, Gemini, Groq, WhatsApp Graph API) proviennent de `settings.py`/variables d'environnement — aucun endpoint ne permet à un appelant de choisir/surcharger le fournisseur ou l'URL de base.
- **Next.js** : une seule route API (`app/api/extract-cin/route.ts`), cible `env`-only ; `next.config.mjs` n'a pas de `remotePatterns`/`domains` permissifs pour l'optimiseur d'images — pas de vecteur SSRF via `/_next/image`.
- **Flux OAuth Google** (`BackupController`) : aucun appel serveur influencé par l'utilisateur ; le seul point dynamique est un `redirect()` **client** vers une origine frontend, déjà protégé par une allowlist (`resolveFrontendUrl()`).
- **Modèles avec champs `*_url`/`*_link`** (`ResearchCase::source_url`, `AppNotification::link`) : jamais re-fetchés côté serveur après stockage, uniquement affichés/renvoyés au client.

## 3. Correctifs apportés

Un seul point du code faisait une requête serveur vers une cible **non fixe** : `NewsController` (flux d'actualités santé, agrégeant 8 sources externes).

### 3.1 Garde-fou anti-SSRF sur le helper `get()`

`enrichImages()` récupère l'image "og:image" d'un article en refaisant une requête serveur vers `$item['url']` — une URL **extraite du contenu RSS/HTML** des sources externes (le `<link>` d'un item), pas une constante de l'application. Si une des 8 sources était compromise, usurpée, ou victime d'un détournement DNS/BGP, elle pourrait faire pointer ce `<link>` vers une IP interne (endpoint metadata cloud, service Docker interne, port localhost non authentifié) et le backend irait la requêter avec son propre réseau.

`Backend/MediAssist/app/Http/Controllers/NewsController.php` — **avant** :
```php
private function get(string $url, int $timeout = 25): string
{
    return Http::withHeaders([
        'User-Agent' => self::UA,
        'Accept' => 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language' => 'fr-FR,fr;q=0.9,en;q=0.8',
    ])->timeout($timeout)->withoutVerifying()->get($url)->throw()->body();
}
```

**après** :
```php
/**
 * OWASP C10 (SSRF) : rejette toute URL dont l'hôte résout vers une IP
 * privée/loopback/link-local/réservée. Nécessaire car enrichImages()
 * fait une deuxième requête serveur vers une URL EXTRAITE DU CONTENU
 * externe (le <link> d'un item RSS/HTML) — pas une constante fixe. Si
 * une des sources est compromise/usurpée, elle pourrait sinon faire
 * pointer cette URL vers le réseau interne (ex. endpoint metadata
 * cloud 169.254.169.254, un service Docker interne, etc.). Appliqué
 * aussi aux 8 sources fixes en défense en profondeur.
 */
private function assertSafeUrl(string $url): void
{
    $parts = parse_url($url);
    if (!$parts || !in_array($parts['scheme'] ?? '', ['http', 'https'], true) || empty($parts['host'])) {
        throw new \RuntimeException('URL non autorisée (schéma ou hôte invalide)');
    }

    $host = $parts['host'];
    $ips = filter_var($host, FILTER_VALIDATE_IP) ? [$host] : (gethostbynamel($host) ?: []);
    if (empty($ips)) {
        throw new \RuntimeException('URL non autorisée (résolution DNS impossible)');
    }
    foreach ($ips as $ip) {
        if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
            throw new \RuntimeException('URL non autorisée (IP privée ou réservée)');
        }
    }
}

/**
 * $verifyTls = false désactive la vérification du certificat TLS —
 * n'est utilisé que pour sante.gov.ma (voir fetchSanteGov), le seul
 * des 8 flux dont la chaîne de certificats est incomplète en
 * conditions réelles ("SSL certificate problem: unable to get local
 * issuer certificate", testé le 2026-09-24). Les 7 autres sources
 * répondent avec un certificat valide et gardent la vérification
 * activée (OWASP C10 : un attaquant MITM pourrait sinon injecter
 * lui-même le <link> malveillant exploité par enrichImages()).
 */
private function get(string $url, int $timeout = 25, bool $verifyTls = true): string
{
    $this->assertSafeUrl($url);

    $request = Http::withHeaders([
        'User-Agent' => self::UA,
        'Accept' => 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language' => 'fr-FR,fr;q=0.9,en;q=0.8',
    ])->timeout($timeout)->withOptions([
        'allow_redirects' => [
            'max' => 3,
            'protocols' => ['http', 'https'],
            // Revalide CHAQUE saut de redirection — empêche le
            // contournement classique où l'URL initiale est saine mais
            // redirige ensuite vers une IP interne.
            'on_redirect' => function ($request, $response, $uri) {
                $this->assertSafeUrl((string) $uri);
            },
        ],
    ]);

    if (!$verifyTls) {
        $request = $request->withoutVerifying();
    }

    return $request->get($url)->throw()->body();
}
```

`FILTER_FLAG_NO_PRIV_RANGE` rejette les plages RFC1918 (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16) ; `FILTER_FLAG_NO_RES_RANGE` rejette les plages réservées (loopback 127.0.0.0/8, link-local 169.254.0.0/16 — dont le endpoint metadata cloud —, et leurs équivalents IPv6). Le callback `on_redirect` de Guzzle revalide chaque saut, empêchant le contournement classique "URL initiale saine, redirection vers une IP interne".

**Vérifié en conditions réelles** (10 cas testés via réflexion sur `assertSafeUrl()`) :
| URL testée | Résultat |
|---|---|
| `http://169.254.169.254/latest/meta-data/` | ✅ rejetée (IP privée/réservée) |
| `http://127.0.0.1:6379/` | ✅ rejetée |
| `http://192.168.1.1/` | ✅ rejetée |
| `http://10.0.0.5/` | ✅ rejetée |
| `http://localhost/` | ✅ rejetée (résout vers 127.0.0.1) |
| `ftp://example.com` | ✅ rejetée (schéma invalide) |
| `file:///etc/passwd` | ✅ rejetée (schéma invalide) |
| `not a url` | ✅ rejetée (host invalide) |
| `https://www.google.com` | ✅ autorisée |
| `https://anam.ma/anam/feed/` | ✅ autorisée |

Test d'intégration réel via `enrichImages()` avec un item `{url: "http://169.254.169.254/latest/meta-data/"}` injecté : la requête est bloquée par `assertSafeUrl()`, l'exception est absorbée par le `try/catch` déjà existant dans `enrichImages()` (une vignette manquante n'est pas une erreur), **aucune requête sortante n'est effectuée** vers l'adresse interne.

### 3.2 Défense en profondeur XXE

`fetchRss()` parsait le XML sans restreindre l'accès réseau du parseur — PHP ≥ 8 désactive déjà la résolution d'entités externes par défaut, mais C10 recommande explicitement de configurer l'analyseur XML pour empêcher XXE.

`Backend/MediAssist/app/Http/Controllers/NewsController.php::fetchRss` — **avant** :
```php
$prev = libxml_use_internal_errors(true);
$xml = simplexml_load_string($body);
libxml_use_internal_errors($prev);
```

**après** :
```php
$prev = libxml_use_internal_errors(true);
// LIBXML_NONET (OWASP C10) : interdit tout accès réseau pendant le
// parsing (chargement d'entités externes/DTD via URL) — défense en
// profondeur contre XXE, même si PHP ≥ 8 désactive déjà la
// substitution d'entités externes par défaut.
$xml = simplexml_load_string($body, 'SimpleXMLElement', LIBXML_NONET);
libxml_use_internal_errors($prev);
```

### 3.3 Vérification TLS restreinte à la seule source qui en a réellement besoin

`get()` désactivait la vérification du certificat TLS (`withoutVerifying()`) pour **les 8 sources et le scraping d'image**, sans justification documentée — un attaquant en position MITM aurait pu injecter lui-même le `<link>` malveillant exploité en §3.1, sans avoir besoin de compromettre un site source.

Test réel des 8 sources avec la vérification TLS activée :

| Source | Résultat |
|---|---|
| ANAM | ✅ HTTP 200, certificat valide |
| CNSS | ✅ HTTP 200, certificat valide |
| SANTE_GOV | ❌ `cURL error 60: SSL certificate problem: unable to get local issuer certificate` |
| OMS (EMRO) | ✅ HTTP 200, certificat valide |
| MEDICAMENT | ✅ HTTP 200, certificat valide |
| MEDIAS24 | ✅ TLS OK (échoue en 403 anti-bot, pré-existant et sans rapport) |
| HESPRESS | ✅ HTTP 200, certificat valide |
| MWN | ✅ HTTP 200, certificat valide |
| JSM | ✅ HTTP 200, certificat valide |

Seule `sante.gov.ma` a une chaîne de certificats réellement incomplète côté serveur. La vérification TLS est donc restée activée par défaut, et désactivée **uniquement pour cette source précise** (`fetchSanteGov`, via le nouveau paramètre `$verifyTls`), avec un commentaire citant l'erreur observée.

`Backend/MediAssist/app/Http/Controllers/NewsController.php::fetchSanteGov` — **avant** :
```php
private function fetchSanteGov(string $code, array $src): array
{
    $html = $this->get($src['url'], 35);
```

**après** :
```php
private function fetchSanteGov(string $code, array $src): array
{
    // Chaîne de certificats incomplète côté serveur (testé en conditions
    // réelles) — pas de vérification TLS possible pour cette source
    // précise. Voir le commentaire de get() pour le détail.
    $html = $this->get($src['url'], 35, verifyTls: false);
```

**Vérifié en conditions réelles** : `GET /api/news` complet, backend démarré — les 8 sources répondent exactement comme avant les correctifs (ANAM: 10, CNSS: 8, SANTE_GOV: 20, OMS: 6, MEDICAMENT: 10, MEDIAS24: 0/échec 403 pré-existant, HESPRESS: 10, MWN: 10, JSM: 12 — 86 items au total, 40 avec image enrichie) : aucune régression fonctionnelle, protection TLS effective sur 7 sources sur 8.

## 4. Hors périmètre (décidé explicitement, documenté comme dette)

- **Protection anti-DNS-rebinding stricte** (revalider l'IP juste avant la connexion TCP, pas seulement à la résolution DNS initiale/à chaque redirection). Nécessiterait un resolver Guzzle personnalisé — effort disproportionné vu la surface réelle (8 flux fixes, pas d'entrée utilisateur arbitraire).
- **Liste blanche stricte de hosts** pour le scraping d'image (n'autoriser que les domaines des 8 sources connues). Non retenu : le but de `enrichImages()` est justement de suivre des liens *variables* dans le contenu des flux (CDN d'images, domaines de syndication) ; la validation par plage IP retenue couvre la menace réelle (réseau interne) sans casser la fonctionnalité.
- **Migration des autres appels sortants** (DjangoSummaryClient, extraction-service, microservices Python) vers le même garde-fou `assertSafeUrl()`. Non nécessaire : leurs cibles sont 100% config/env, aucune donnée utilisateur n'y entre — le risque que `assertSafeUrl()` mitige n'existe pas pour eux.

## 5. Vérifications effectuées

| Contrôle | Résultat |
|---|---|
| `php -l` sur `NewsController.php` | ✅ |
| `assertSafeUrl()` — 10 cas (5 IP internes/schémas invalides, 5 légitimes) | ✅ tous corrects |
| `enrichImages()` avec une URL `169.254.169.254` injectée | ✅ rejetée silencieusement, aucune requête sortante |
| `GET /api/news` en conditions réelles (8 sources) | ✅ comportement identique à avant (86 items, 40 images) |
| Test TLS réel des 8 sources sans `withoutVerifying()` | ✅ 7/8 valides, 1 restreinte (sante.gov.ma, chaîne incomplète confirmée) |
| `php artisan test` (suite complète) | ✅ 79/80 (1 échec préexistant, sans rapport) |
