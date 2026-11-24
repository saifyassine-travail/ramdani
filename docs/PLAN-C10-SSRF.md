> Statut : **exécuté**. Toutes les étapes ont été implémentées et vérifiées en conditions réelles. Le détail complet, avec le code avant/après, se trouve dans [SECURITE-C10-SSRF.md](./SECURITE-C10-SSRF.md).

# Prévenir la Server-Side Request Forgery (OWASP C10) sur MediAssist

## Contexte

Trois audits parallèles (Laravel, microservices Python + Next.js, docs OWASP existantes) ont confronté MediAssist au contrôle OWASP A10:2021/Proactive C10 *"Stop Server Side Request Forgery"*.

Conclusion générale : la quasi-totalité des requêtes sortantes du projet sont sûres, car leur cible est toujours une valeur de config/env, jamais une entrée utilisateur (`DjangoSummaryClient`, `CinExtractionController`, les 3 microservices Python, la route API Next.js, le flux OAuth Google).

**Un vecteur réel a été trouvé** dans `Backend/MediAssist/app/Http/Controllers/NewsController.php` : `enrichImages()` fait une deuxième requête serveur vers une URL extraite du contenu RSS/HTML des 8 sources d'actualités santé externes — pas une constante fixe. Si une source est compromise/usurpée, elle pourrait faire pointer cette URL vers le réseau interne. Le même helper `get()` désactivait aussi la vérification TLS (`withoutVerifying()`) pour toutes les sources, aggravant le risque (un MITM pourrait injecter lui-même le payload).

Décisions validées avec l'utilisateur : validation de sécurité (schéma + IP privée/loopback/réservée) sur le helper `get()` partagé, avec revalidation à chaque redirection ; investigation réelle de `withoutVerifying()` pour la retirer si possible.

## Étape 1 — Garde-fou anti-SSRF sur le helper `get()`

Nouvelle méthode `assertSafeUrl()` dans `NewsController.php`, appelée en tête de `get()` : valide le schéma (`http`/`https` uniquement), résout le host en IP, rejette les plages privées/loopback/link-local/réservées via `FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE`. Revalidation à chaque saut de redirection via le callback `on_redirect` de Guzzle.

## Étape 2 — Défense en profondeur XXE

Ajout du flag `LIBXML_NONET` à `simplexml_load_string()` dans `fetchRss()`.

## Étape 3 — Investigation `withoutVerifying()`

Test réel des 8 sources sans `withoutVerifying()` : 7 répondent avec un certificat TLS valide, seule `sante.gov.ma` échoue ("SSL certificate problem: unable to get local issuer certificate"). Retenu : vérification TLS activée par défaut, désactivée uniquement pour cette source précise via un nouveau paramètre `$verifyTls` sur `get()`.

## Hors périmètre (décidé explicitement, à documenter comme dette)

- Protection anti-DNS-rebinding stricte (revalidation IP juste avant la connexion TCP).
- Liste blanche stricte de hosts pour le scraping d'image (casserait la fonctionnalité, qui suit des liens variables par nature).
- Migration des autres appels sortants (100% config/env, aucun risque SSRF réel).

## Vérification

1. `php -l` sur `NewsController.php`.
2. `assertSafeUrl()` testée via réflexion contre 10 URLs (5 malveillantes internes, 3 schémas invalides, 2 légitimes) — tous les cas passent.
3. Test live `GET /api/news` : les 8 sources répondent comme avant (MEDIAS24 échoue en 403 anti-bot, pré-existant et sans rapport).
4. Test live `enrichImages()` avec une URL `169.254.169.254` injectée : rejetée silencieusement, aucune requête sortante effectuée.
5. Test réel des 8 sources sans `withoutVerifying()` → 1 seule (`sante.gov.ma`) nécessite le contournement TLS, restreint à elle seule.
6. `php artisan test` (suite complète) — 79/80, même échec préexistant sans rapport.
7. `git status` final.

## Documentation

`docs/PLAN-C10-SSRF.md` (ce fichier) et `docs/SECURITE-C10-SSRF.md`, avec une section listant tous les appels sortants audités et pourquoi ils sont sûrs.
