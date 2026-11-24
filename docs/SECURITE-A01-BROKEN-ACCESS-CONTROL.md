# Sécurité — OWASP A01 : Broken Access Control

Ce document explique ce qui a été corrigé dans MediAssist pour fermer le risque **A01 — Broken Access Control** (le risque n°1 du Top 10 OWASP), pourquoi c'était nécessaire, et comment le tout fonctionne maintenant. Il sert de référence pour comprendre les changements côté backend (Laravel) et côté frontend (Next.js). L'**annexe (section 9)** liste, fichier par fichier, le code avant/après de chaque modification.

## 1. Le problème initial

Le contrôle d'accès (OWASP le définit comme : *autoriser ou refuser une requête donnée pour un sujet donné sur un objet donné*) n'était appliqué que sur une minorité de routes API. Concrètement :

- Le frontend envoyait déjà un token `Authorization: Bearer <token>` sur **toutes** ses requêtes (`Frontend/lib/api.ts`).
- Mais côté backend (`Backend/MediAssist/routes/api.php`), la quasi-totalité des routes cliniquement sensibles — rendez-vous, patients, documents patients, médicaments, stock, analyses, dashboard médecin, certificats médicaux, documents personnalisés — **n'avaient aucun middleware d'authentification**.
- Résultat : n'importe qui capable d'atteindre le serveur (réseau local compris, vu la liste CORS autorisée) pouvait lire ou modifier n'importe quel dossier patient **sans aucun token**, juste en connaissant l'URL de l'API.

C'est exactement le scénario décrit par l'OWASP dans ses menaces : *« Un attaquant pourrait exploiter une politique de contrôle d'accès mal configurée pour accéder à des données que l'organisation n'avait pas l'intention de rendre accessibles »* et *« un attaquant pourrait accéder à des données dont la politique d'accès s'arrêtait à la dernière étape d'autorisation (absence de refus par défaut) »*.

Deux problèmes secondaires ont aussi été identifiés et corrigés :

1. **Contrôles de rôle dupliqués en dur.** Les vérifications *"est-ce un admin ?"* étaient copiées-collées dans plusieurs contrôleurs (`SettingsController`, `ClosedDayController`, `ActivityController`) au lieu d'être centralisées — contraire au conseil OWASP C6 *"consolider le contrôle d'accès"* / *"ne pas coder les rôles en dur"*.
2. **IDOR (Insecure Direct Object Reference)** sur les documents patients : `PatientDocumentController::download`/`destroy` acceptaient un `$patientId` dans l'URL mais ne vérifiaient jamais que le document demandé appartenait vraiment à ce patient — un `documentId` d'un autre patient était accepté tel quel.

## 2. Ce qui a été corrigé (backend Laravel)

### 2.1 Middleware de rôle centralisé

Nouveau fichier : `Backend/MediAssist/app/Http/Middleware/EnsureRole.php` (code complet en annexe, 9.1).

Enregistré comme alias `role` dans `bootstrap/app.php`, utilisable sur n'importe quelle route via `->middleware('role:admin')` (et plus tard `role:admin,doctor` si besoin, grâce à la signature variadique).

Il doit **toujours** être utilisé après `auth:sanctum` dans la chaîne, car il dépend de `$request->user()` déjà résolu.

### 2.2 `auth:sanctum` ajouté sur toutes les routes sensibles

Dans `routes/api.php`, chaque groupe de routes qui n'avait aucune protection a reçu `->middleware('auth:sanctum')` :

| Groupe | Avant | Après |
|---|---|---|
| `appointments/*` | public | `auth:sanctum` |
| `/case-descriptions/suggestions` | public | `auth:sanctum` |
| `patients/*` (+ documents) | public | `auth:sanctum` |
| `/extract-cin` | public | `auth:sanctum` |
| `medicaments/*` (2 groupes) | public | `auth:sanctum` |
| `stock/*` | public | `auth:sanctum` |
| `analyses/*` | public | `auth:sanctum` |
| `medecin/*` (+ statistics) | public | `auth:sanctum` |
| `certificates/*` | public | `auth:sanctum` |
| `custom-documents/*` | public | `auth:sanctum` |

**Restent volontairement publiques** (données non sensibles ou contraintes techniques légitimes) :
- `research-cases/*` — cas cliniques de-identifiés, données de référence.
- `/news` — actualités médicales publiques.
- `settings/*-background/{filename}` (GET) — chargées via `<img src>`, qui ne peut pas porter d'en-tête `Authorization`.
- `closed-days` (GET / impact) — le calendrier de prise de RDV doit pouvoir griser les jours fermés avant connexion.
- `/login`, `/setup/status`, `/setup/create-admin` (protégé par sa propre logique *"aucun utilisateur n'existe encore"*).

Le code avant/après complet de `routes/api.php` (toutes étapes confondues) est en annexe, section 9.3.

### 2.3 Rôle admin centralisé via le middleware `role:admin`

Les routes suivantes utilisent maintenant `->middleware(['auth:sanctum', 'role:admin'])` :
- `users/*` (gestion des comptes)
- `activity-logs`, `notifications/*`
- `closed-days` (écriture : `POST`/`DELETE`)

Les vérifications `if ($user->role !== 'admin') { ... }` copiées-collées dans `SettingsController.php`, `ActivityController.php` et `ClosedDayController.php` ont été **supprimées** — le middleware fait maintenant ce travail une seule fois, au même endroit. Détail avant/après en annexe, sections 9.4 à 9.6.

### 2.4 Correction de l'IDOR sur les documents patients

Fichier : `Backend/MediAssist/app/Http/Controllers/PatientDocumentController.php`

Avant :
```php
$document = PatientDocument::findOrFail($documentId);
```

Après :
```php
$document = PatientDocument::where('ID_patient', $patientId)->findOrFail($documentId);
```

Le `documentId` doit maintenant vraiment appartenir au `patientId` présent dans l'URL, sinon la requête échoue. Appliqué dans `download()` et `destroy()` — code complet en annexe, section 9.7.

*(`CertificateController` n'avait pas besoin de correction équivalente : ses routes n'ont pas de segment `{patientId}` à croiser — la protection `auth:sanctum` de l'étape 2.2 est le vrai correctif pour ce contrôleur.)*

### 2.5 Correctif additionnel : fail securely sur les erreurs d'authentification

En testant, on a découvert qu'une requête API sans en-tête `Accept: application/json` (donc sans passer par le frontend, ex. `curl` brut) faisait planter Laravel en **500** au lieu de renvoyer un **401** propre : le framework tentait de rediriger vers une route nommée `login` qui n'existe pas dans cette application (API pure, pas de page de connexion web).

Corrigé dans `bootstrap/app.php` (code complet en annexe, 9.2) :
```php
->withMiddleware(function (Middleware $middleware): void {
    // ...
    $middleware->redirectGuestsTo(fn () => null);
})
->withExceptions(function (Exceptions $exceptions): void {
    $exceptions->shouldRenderJsonWhen(function ($request, \Throwable $e) {
        return $request->is('api/*') || $request->expectsJson();
    });
})
```

C'est un principe de sécurité à part entière : en cas d'erreur, le système doit échouer de façon sûre et prévisible (401 JSON), jamais de façon confuse (500 avec trace d'exception).

## 3. Ce qui a été adapté côté frontend (Next.js)

Le frontend envoyait déjà systématiquement `Accept: application/json` et le token `Authorization: Bearer <token>` (`Frontend/lib/api.ts`), donc l'essentiel du trafic normal n'a rien nécessité de plus. Trois points manquaient cependant.

### 3.1 Redirection automatique sur 401

Avant, si une requête API renvoyait 401 (token manquant, invalide, ou expiré), le composant appelant affichait simplement le message d'erreur brut (`"Unauthenticated."`) sans rediriger l'utilisateur vers la page de connexion. Comme la majorité des routes n'exigeaient auparavant aucune authentification, ce cas ne se produisait quasiment jamais. Maintenant que presque tout est protégé, un token expiré en cours de session doit être géré proprement partout.

Ajouté dans `Frontend/lib/api.ts` (`ApiClient.request`, code complet en annexe 9.8) :
```ts
if (!response.ok) {
  if (response.status === 401) {
    clearAuthToken()
    requestCache.clear()
    if (typeof window !== "undefined" && !["/login", "/setup"].includes(window.location.pathname)) {
      window.location.href = "/login"
    }
  }
  // ... traitement existant du message d'erreur
}
```

`clearAuthToken` a été exporté depuis `Frontend/lib/auth-api.ts` (il était privé au module — voir annexe 9.9).

Les erreurs **403** (utilisateur bien connecté mais rôle/permission insuffisant — ex. un non-admin qui tente d'accéder à `/users`) ne déclenchent **pas** cette redirection : c'est un refus d'autorisation normal, pas une session expirée. Le message d'erreur continue de s'afficher tel quel.

### 3.2 Cache de requêtes partagé entre sessions (trouvé en testant)

En testant les permissions par rôle, une bascule de compte dans le même onglet (sans rechargement complet de page) montrait parfois encore les données de la session précédente. Cause : `Frontend/lib/api.ts` garde les réponses GET en mémoire 30 secondes, **indexées uniquement par URL, pas par utilisateur** :

```ts
const requestCache = new Map<string, { data: any; timestamp: number }>()
const CACHE_DURATION = 30000 // 30 seconds
```

Si un admin charge `/api/users` (mis en cache), puis qu'un autre utilisateur se connecte dans le même onglet moins de 30s après, la page pouvait recevoir la réponse mémorisée de l'admin au lieu de retaper l'API — sans jamais repasser par le contrôle serveur.

**Corrigé** : nouvelle fonction exportée `clearRequestCache()` (`Frontend/lib/api.ts`), appelée à chaque connexion et déconnexion dans `Frontend/components/auth-provider.tsx`, et aussi lors d'un 401 (ci-dessus). Code complet en annexe, sections 9.8 et 9.10.

### 3.3 Fallback de rôle par défaut trop permissif (trouvé en revue)

`Frontend/components/layout-wrapper.tsx` construisait un objet `defaultUser` pour la barre latérale avec :
```ts
role: user?.role || "admin",
```
Si `user` existait mais que `user.role` était vide/`undefined` (cas anormal, mais pas impossible pendant un chargement partiel), la sidebar recevait `"admin"` par défaut — donc affichait brièvement les menus admin-only. Corrigé en `"nurse"` (moindre privilège). Voir annexe, section 9.11.

### 3.4 Ce qui n'a pas eu besoin de changer

- Les appels API du frontend fonctionnent sans modification puisqu'ils envoyaient déjà le token partout.
- L'app mobile (`Mobile/src/api/client.ts`) attache déjà un bearer token sur chaque appel via son propre helper `request()` — aucun changement nécessaire non plus.

## 4. Comment vérifier que ça marche

```bash
# Sans token : doit renvoyer 401 (pas 500, pas 200)
curl -i http://<host>/api/patients

# Routes volontairement publiques : doivent rester 200
curl -i http://<host>/api/research-cases
curl -i http://<host>/api/news
curl -i http://<host>/api/closed-days

# Avec un token non-admin : doit renvoyer 403 sur les routes admin-only
curl -i -H "Authorization: Bearer <token_nurse>" http://<host>/api/users
```

Test manuel recommandé : se connecter dans l'UI avec chaque rôle (`admin`, `doctor`, `nurse`, `receptionist`) et parcourir rendez-vous, patients, documents, médicaments/stock/analyses, jours fermés, paramètres/utilisateurs — aucun écran ne doit casser silencieusement, et les écrans admin-only doivent afficher un message clair pour les autres rôles.

## 5. Permissions granulaires (ajouté après coup)

En testant, il a été découvert qu'une case décochée dans "Gérer les permissions" (ex. "Analyses" pour un compte `nurse`) ne faisait que masquer le lien dans le menu — naviguer directement vers `/analyses` par l'URL donnait un accès complet, aussi bien côté page React que côté API (qui ne vérifiait que `auth:sanctum`, jamais la permission). C'est exactement le même défaut de fond que le problème initial de ce document : un contrôle uniquement visuel, pas un vrai contrôle d'accès.

### 5.1 Backend : middleware `EnsurePermission`

Nouveau fichier `Backend/MediAssist/app/Http/Middleware/EnsurePermission.php` (code complet en annexe, 9.12), enregistré sous l'alias `permission`.

Appliqué via `->middleware(['auth:sanctum', 'permission:<clé>'])` sur les groupes de routes suivants, en respectant strictement ce que chaque page frontend appelle réellement (vérifié endpoint par endpoint pour ne rien casser) :

| Clé de permission | Routes backend protégées |
|---|---|
| `patients` | `patients/*` (liste, détail, documents, résumé IA…) **et** `certificates/*` (les certificats ne sont utilisés que depuis la fiche patient, jamais depuis `/letters`) |
| `medicaments` | `medicaments/*` (catalogue local + base de référence nationale) |
| `stock` | `stock/*` |
| `analyses` | `analyses/*` |
| `medecin` | `medecin/dashboard`, `update-status`, `navigate-patient`, `return-to-consultation`, `appointments/{date}` |
| `statistics` | `medecin/statistics*` (clé différente de `medecin` bien qu'ils partagent le préfixe d'URL — gérés par deux sous-groupes distincts) |
| `letters` | `custom-documents/*` |
| `settings` | `PUT /settings` et les uploads d'arrière-plan — **pas** `GET /settings`, qui reste ouvert à tout utilisateur connecté |

**Pourquoi `GET /settings` n'est pas gatée** : cet endpoint renvoie la configuration partagée du cabinet (prix des actes, mesures personnalisées, mise en page des ordonnances/factures) et est lu par le tableau de bord, le formulaire de consultation, l'impression d'ordonnance et la fiche patient — pas seulement par la page Paramètres. La gater derrière la permission `settings` aurait cassé ces écrans pour tout utilisateur n'ayant pas cette permission.

**Ce qui n'a volontairement pas été touché** :
- `appointments/*` — utilisé partout (tableau de bord, recherche globale du header, prise de RDV rapide), non lié à une clé de permission du menu.
- `GET /patients/search` — reste accessible à tout utilisateur connecté (`auth:sanctum` seul) car utilisé par la recherche globale du header, présente sur toutes les pages, pas seulement `/patients`.
- `backup/*` — le bouton d'export de base depuis la page Statistiques en dépend ; le gater derrière `settings` aurait cassé cette fonctionnalité pour un utilisateur ayant seulement la permission `statistics`.
- `/news` et `research-cases/*` — restent publics (décision explicite prise plus tôt dans ce travail, voir section 2.2). La clé `research` du menu ne fait donc gate que le lien du menu, pas l'API — cohérent avec le choix déjà fait de garder ces données non sensibles ouvertes.

### 5.2 Frontend : blocage réel de la page, pas seulement du lien du menu

Nouveau fichier `Frontend/lib/permissions.ts` (code complet en annexe, 9.13) : source unique de vérité associant chemin de page → clé de permission requise (`getRequiredPermission`) et logique `hasPermission` partagée.

`Frontend/components/layout-wrapper.tsx` (qui enveloppe **toutes** les pages authentifiées) vérifie maintenant la permission requise pour le chemin courant ; si elle manque, la page affiche un écran "Accès refusé" au lieu du contenu réel — la barre latérale et l'en-tête restent visibles pour permettre de naviguer ailleurs.

Le composant `ProtectedRoute` (`components/protected-route.tsx`) existait déjà dans le code mais n'était utilisé nulle part — ce n'est donc pas lui qui gérait l'accès ; le vrai garde-fou est dans `layout-wrapper.tsx`.

### 5.3 Test vérifié

```bash
# doctor sans permission "analyses" -> 403
curl -H "Authorization: Bearer <token>" http://<host>/api/analyses
# {"success":false,"message":"Vous n'avez pas la permission d'accéder à cette ressource."}

# Après avoir coché "Analyses" pour ce compte -> 200
# "Stock" reste 403 tant qu'il n'est pas coché aussi
```

## 6. Journalisation des accès refusés + notification admin

Conforme au contrôle proactif OWASP **C9 — Implement Security Logging and Monitoring** : un contrôle d'accès qui bloque silencieusement n'aide pas à détecter un usage abusif ou une tentative de contournement répétée. Chaque refus 403 (rôle insuffisant *ou* permission manquante) est maintenant :

1. **Journalisé** dans la table d'audit existante (`activity_logs`, déjà utilisée pour `auth.login`, `auth.logout`, etc.), sous l'action `security.access_denied`.
2. **Notifié** aux admins via le système de notifications déjà en place (cloche de l'en-tête) — ces notifications (`GET /api/notifications`) sont déjà réservées aux comptes `admin` par le middleware `role:admin` mis en place plus tôt dans ce travail (section 2.3), donc ce nouveau flux hérite automatiquement de cette protection sans code supplémentaire.

**Important** : seuls les refus **403** sont journalisés (utilisateur authentifié mais rôle/permission insuffisant) — pas les **401** (pas de token du tout), qui seraient bien plus nombreux (bots, scanners, tokens expirés) et n'ont pas la même valeur de signal pour un admin.

### 6.1 Implémentation

Nouvelle méthode `ActivityLogger::logAccessDenied()` (`Backend/MediAssist/app/Services/ActivityLogger.php`, code complet en annexe 9.14), appelée depuis les deux middlewares d'autorisation :

- `EnsureRole.php` l'appelle quand un utilisateur authentifié n'a pas le rôle requis (ex. non-admin sur `/users`).
- `EnsurePermission.php` l'appelle quand la permission granulaire manque (ex. `stock` non cochée).
- Ne journalise jamais un `!$user` (401) — seulement le cas où l'utilisateur est identifié mais refusé.

### 6.2 Où le voir côté UI

- **Cloche de notifications** (en-tête, visible admin uniquement) : nouvelle entrée type `security`, niveau `warning`, avec l'icône bouclier (`ShieldAlert`, ajoutée dans `Frontend/components/notifications-bell.tsx` pour ce type — annexe 9.15).
- **Paramètres → Journal** (déjà admin-only) : chaque tentative apparaît comme une ligne d'audit `security.access_denied`, avec le nom de l'utilisateur, la route visée et la permission/rôle manquant.

### 6.3 Lacune découverte : les tentatives bloquées côté page n'étaient jamais journalisées

En testant, aucune entrée n'apparaissait dans le journal admin malgré une tentative réelle (compte `nurse` sur `/stock`, bloqué par l'écran "Accès refusé"). Cause : le garde de page dans `layout-wrapper.tsx` (section 5.2) empêche le composant de la page de s'afficher **avant** qu'il ait la moindre chance d'appeler l'API — donc `EnsurePermission` (qui journalise) n'est jamais atteint, puisqu'aucune requête n'est jamais envoyée. Le blocage fonctionnait, mais silencieusement.

**Corrigé** avec un nouvel endpoint d'auto-signalement :

- `POST /api/security/log-page-access-denied` (`Backend/MediAssist/app/Http/Controllers/ActivityController.php::reportPageAccessDenied`, code complet en annexe 9.16) — accessible à tout utilisateur connecté (`auth:sanctum`, pas de rôle particulier requis, puisque c'est justement le non-admin bloqué qui doit pouvoir l'appeler). Prend `{ path, permission }`, valide que `permission` fait partie d'une liste blanche connue, et surtout **revérifie côté serveur que l'utilisateur manque vraiment cette permission** avant de journaliser — impossible donc d'utiliser cet endpoint pour écrire de fausses entrées dans le journal.
- `Frontend/lib/api.ts` expose `apiClient.reportPageAccessDenied(path, permission)`.
- `Frontend/components/layout-wrapper.tsx` l'appelle dans un `useEffect`, une seule fois par changement de chemin (déduplication via `useRef`), exactement au moment où l'écran "Accès refusé" s'affiche.
- `ActivityLogger::logAccessDenied()` a été généralisée pour accepter `$method`/`$path` explicites (au lieu de toujours lire la requête HTTP en cours), car ici "la requête" est l'appel de signalement lui-même, pas la page que l'utilisateur a réellement visée — le frontend envoie ce chemin en données.

Résultat : une tentative bloquée **au niveau page** (navigation directe par URL) et une tentative bloquée **au niveau API** (appel direct type `curl`/Postman) produisent désormais toutes les deux une entrée de journal et une notification, avec le même format.

### 6.4 Test vérifié

```bash
# Cas 1 — appel API direct bloqué par le middleware
curl -H "Authorization: Bearer <token_doctor_sans_stock>" http://<host>/api/stock
# 403, ET simultanément : une ligne activity_logs + une notification app_notifications

# Cas 2 — page bloquée côté frontend, auto-signalée
curl -X POST -H "Authorization: Bearer <token_doctor_sans_stock>" -H "Content-Type: application/json" \
  -d '{"path":"/stock","permission":"stock"}' http://<host>/api/security/log-page-access-denied
# 200 {"success":true}, avec la même ligne de journal créée en arrière-plan

# Garde-fou : une clé de permission inconnue est rejetée (422), et signaler une
# permission que l'utilisateur possède réellement ne crée AUCUNE entrée.
```
Confirmé en conditions réelles : les deux cas produisent bien l'entrée de journal et la notification attendues, et une tentative avec `nurse.test@mediassist.local` sur `/stock` via l'UI (pas curl) a été captée automatiquement pendant les tests.

## 7. Comptes de test créés

Pour valider chaque rôle, 4 comptes ont été créés (mot de passe `Test1234!` pour tous) :

| Rôle | Email |
|---|---|
| admin | `admin.test@mediassist.local` |
| doctor | `doctor.test@mediassist.local` |
| nurse | `nurse.test@mediassist.local` |
| receptionist | `receptionist.test@mediassist.local` |

## 8. Ce qui reste hors périmètre (décisions prises consciemment)

- **Pas de notion de "patient assigné à un médecin"** : tout le personnel ayant la permission `patients` peut voir/modifier n'importe quel dossier patient — c'est le modèle d'accès existant du cabinet (un seul cabinet, pas de cloisonnement entre médecins), pas quelque chose que cette intervention a changé.
- **`/news` et `research-cases/*` restent non authentifiés** — décision explicite, cohérente avec le fait que ce sont des données de référence non sensibles.
- **Bug préexistant repéré en cours de route, corrigé séparément** : la contrainte `users_role_check` en base de données n'autorisait que les rôles `admin`/`nurse`, alors que le code validait 4 rôles (`admin, doctor, nurse, receptionist`) — créer un compte `doctor`/`receptionist` plantait en 500. Corrigé par la migration `2026_09_22_170838_widen_users_role_check_constraint.php` (code complet en annexe, 9.17).
- **Bug de routing repéré, non corrigé (hors périmètre A01)** : `GET /api/patients/search` est déclaré deux fois dans `routes/api.php` — une fois via `AppointmentController::search` (déclaré en premier, donc c'est lui qui répond toujours) et une fois via `PatientController::search` (déclaré ensuite, donc **mort, jamais atteint**). Ce n'est pas un problème de sécurité (les deux endpoints sont protégés de la même façon), mais si `PatientController::search` a un comportement différent attendu quelque part, ça vaut la peine de nettoyer séparément.
- **Tokens Sanctum sans expiration par défaut** : hors périmètre A01 (relève plutôt d'A07 — Identification and Authentication Failures), mais à garder en tête pour une future intervention sur la gestion de session.
- **Pas de Policy/Gate Laravel formelles** : le contrôle d'accès est volontairement centralisé dans les middlewares `EnsureRole`/`EnsurePermission` plutôt que dans des classes `Policy`/`Gate` Laravel — décision cohérente avec un modèle de rôles/permissions simple et global (pas un modèle par-ressource nécessitant l'expressivité des Policies), vérifié à nouveau (round A04) contre une demande explicite de confirmation : aucune régression, l'approche reste appropriée pour ce cabinet.

---

## 9. Annexe — code avant / après, fichier par fichier

### 9.1 `Backend/MediAssist/app/Http/Middleware/EnsureRole.php` (nouveau fichier)

**Avant** : n'existait pas.

**Après** (version finale, avec journalisation ajoutée en section 6) :
```php
<?php

namespace App\Http\Middleware;

use App\Services\ActivityLogger;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureRole
{
    public function handle(Request $request, Closure $next, string ...$roles): Response
    {
        $user = $request->user();

        if (!$user || !in_array($user->role, $roles, true)) {
            if ($user) {
                ActivityLogger::logAccessDenied($user, implode(',', $roles), 'rôle ' . implode('/', $roles));
            }

            return response()->json([
                'success' => false,
                'message' => 'Accès réservé aux administrateurs.',
            ], 403);
        }

        return $next($request);
    }
}
```

### 9.2 `Backend/MediAssist/bootstrap/app.php`

**Avant** :
```php
<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        //
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        //
    })->create();
```

**Après** :
```php
<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->alias([
            'role' => \App\Http\Middleware\EnsureRole::class,
            'permission' => \App\Http\Middleware\EnsurePermission::class,
        ]);

        // This app is a JSON API with no web login page: Laravel's default
        // guest-redirect target is a "login" named route that doesn't exist
        // here, which would turn every 401 into a 500. Never redirect.
        $middleware->redirectGuestsTo(fn () => null);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // This app is a JSON API with no web login page: every /api/* request
        // must get a JSON error response (401/403/404/...), never a redirect
        // to a "login" named route that doesn't exist (which throws a 500).
        $exceptions->shouldRenderJsonWhen(function ($request, \Throwable $e) {
            return $request->is('api/*') || $request->expectsJson();
        });
    })->create();
```

### 9.3 `Backend/MediAssist/routes/api.php`

**Avant** (état initial, résumé des points clés — fichier complet non reproduit ici par souci de longueur, mais chaque ligne listée ci-dessous était sans middleware) :
```php
Route::middleware('api')->group(function () {
    Route::prefix('appointments')->group(function () { /* ... */ });
    Route::get('/patients/search', [AppointmentController::class, 'search']);
});

Route::get('/case-descriptions/suggestions', [AppointmentController::class, 'caseDescriptionSuggestions']);

Route::prefix('patients')->group(function () { /* ... */ });

Route::post('/extract-cin', [App\Http\Controllers\CinExtractionController::class, 'extract']);

Route::prefix("medicaments")->controller(MedicamentController::class)->group(function () { /* ... */ });
Route::prefix('medicaments')->controller(MedicamentReferenceController::class)->group(function () { /* ... */ });

Route::prefix('stock')->controller(StockController::class)->group(function () { /* ... */ });

Route::prefix('analyses')->controller(AnalysisController::class)->group(function () { /* ... */ });

Route::prefix('medecin')->group(function () {
    Route::get('/dashboard', [MedecinController::class, 'dashboard']);
    // ...
    Route::get('/statistics', [StatisticsController::class, 'getDashboardStats']);
    // ...
});

Route::prefix('certificates')->group(function () { /* ... */ });
Route::prefix('custom-documents')->group(function () { /* ... */ });

Route::prefix('settings')->middleware('auth:sanctum')->group(function () {
    Route::get('/', [App\Http\Controllers\SettingsController::class, 'getUserSettings']);
    Route::put('/', [App\Http\Controllers\SettingsController::class, 'updateUserSettings']);
    Route::post('/upload-background', [App\Http\Controllers\SettingsController::class, 'uploadOrdonnanceBackground']);
    // ... (toutes au même niveau, aucune permission)
});

Route::prefix('users')->middleware('auth:sanctum')->group(function () { /* ... */ }); // pas encore role:admin

Route::middleware('auth:sanctum')->group(function () { // activity-logs/notifications, pas encore role:admin
    Route::get('/activity-logs', [App\Http\Controllers\ActivityController::class, 'logs']);
    // ...
});

Route::prefix('closed-days')->controller(ClosedDayController::class)->group(function () {
    Route::get('/', 'index');
    Route::get('/impact/{date}', 'impact');
    Route::middleware('auth:sanctum')->group(function () { // pas encore role:admin
        Route::post('/', 'store');
        Route::delete('/{date}', 'destroy');
    });
});
```

**Après** (état final complet) :
```php
<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use App\Http\Controllers\AppointmentController;
use App\Http\Controllers\PatientController;
use App\Http\Controllers\MedicamentController;
use App\Http\Controllers\MedicamentReferenceController;
use App\Http\Controllers\StockController;
use App\Http\Controllers\MessageController;
use App\Http\Controllers\SetupController;
use App\Http\Controllers\AnalysisController;
use App\Http\Controllers\MedecinController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\CertificateController;
use App\Http\Controllers\ClosedDayController;
use App\Http\Controllers\CustomDocumentController;
use App\Http\Controllers\StatisticsController;
use App\Http\Controllers\ResearchCaseController;

Route::middleware(['api', 'auth:sanctum'])->group(function () {

    // APPOINTMENTS
    Route::prefix('appointments')->group(function () {
        Route::get('/{date?}', [AppointmentController::class, 'index']);
        Route::get('/monthly-counts/{yearMonth}', [AppointmentController::class, 'monthlyCounts']);
        Route::post('/update-status', [AppointmentController::class, 'updateStatus']);
        Route::post('/reorder', [AppointmentController::class, 'reorder']);
        Route::post('/toggle-mutuelle', [AppointmentController::class, 'toggleMutuelle']);
        Route::post('/toggle-free-consultation', [AppointmentController::class, 'toggleFreeConsultation']);
        Route::put('/{id}/details', [AppointmentController::class, 'editAppointmentDetails']);
        Route::get('/{id}/last-info', [AppointmentController::class, 'getLastAppointmentInfo']);
        Route::post('/update-price', [AppointmentController::class, 'updatePrice']);
        Route::post('/update-credit', [AppointmentController::class, 'updateCredit']);
        Route::get('/{id}/edit-data', [AppointmentController::class, 'showEditData']);
        Route::get('/search-medicaments', [AppointmentController::class, 'searchMedicaments']);
        Route::get('/search-analyses', [AppointmentController::class, 'searchAnalyses']);
        Route::post('/', [AppointmentController::class, 'store']);
        Route::post('/v1', [AppointmentController::class, 'storeV1']);
        Route::post('/{id}/add-control', [AppointmentController::class, 'addControl']);
        Route::put('/{id}', [AppointmentController::class, 'update']);
        Route::delete('/{id}', [AppointmentController::class, 'destroy']);
        Route::post('/quick-add', [AppointmentController::class, 'quickAddAppointment']);
        Route::get('/count/{date}', [AppointmentController::class, 'countAppointmentsByDate']);
    });

    Route::get('/patients/search', [AppointmentController::class, 'search']);
});

// Case-description auto-suggest history (kept out of the greedy appointments/{date?} prefix)
Route::get('/case-descriptions/suggestions', [AppointmentController::class, 'caseDescriptionSuggestions'])->middleware('auth:sanctum');

// PATIENTS
Route::prefix('patients')->middleware(['auth:sanctum', 'permission:patients'])->group(function () {
    Route::get('/', [PatientController::class, 'index']);
    Route::get('/search', [PatientController::class, 'search']);
    Route::get('/search-v2', [PatientController::class, 'searchV2']);
    Route::post('/', [PatientController::class, 'store']);
    Route::get('/{id}', [PatientController::class, 'show']);
    Route::put('/{id}', [PatientController::class, 'update']);
    Route::patch('/{id}/archive', [PatientController::class, 'archive']);
    Route::get('/{id}/last-medicaments', [AppointmentController::class, 'getLastMedicamentsByPatient']);
    Route::get('/{patientId}/case-history', [AppointmentController::class, 'getCaseHistoryByPatient']);
    Route::post('/{id}/summary', [App\Http\Controllers\PatientSummaryController::class, 'summarize']);

    Route::prefix('{patientId}/documents')->group(function () {
        Route::get('/', [App\Http\Controllers\PatientDocumentController::class, 'index']);
        Route::post('/', [App\Http\Controllers\PatientDocumentController::class, 'store']);
        Route::get('/{documentId}/download', [App\Http\Controllers\PatientDocumentController::class, 'download']);
        Route::delete('/{documentId}', [App\Http\Controllers\PatientDocumentController::class, 'destroy']);
    });
});

// RESEARCH CASES — reste public (données de référence)
Route::prefix('research-cases')->group(function () {
    Route::get('/', [ResearchCaseController::class, 'index']);
    Route::get('/{id}', [ResearchCaseController::class, 'show']);
});

Route::post('/extract-cin', [App\Http\Controllers\CinExtractionController::class, 'extract'])->middleware('auth:sanctum');

// MEDICAMENTS
Route::prefix("medicaments")->middleware(['auth:sanctum', 'permission:medicaments'])->controller(MedicamentController::class)->group(function () {
    Route::get("/search", "search");
    Route::get('/', 'index');
    Route::post('/', 'store');
    Route::put('{id}', 'update');
    Route::patch('{id}/archive', 'archive');
    Route::patch('{id}/restore', 'restore');
    Route::patch('{id}/favorite', 'toggleFavorite');
});

Route::prefix('medicaments')->middleware(['auth:sanctum', 'permission:medicaments'])->controller(MedicamentReferenceController::class)->group(function () {
    Route::get('/reference/search', 'search');
    Route::get('/reference/coverage', 'coverage');
    Route::post('/reference/import', 'import');
    Route::get('{id}/remboursement', 'remboursement');
    Route::get('{id}/equivalents', 'equivalents');
});

// STOCK
Route::prefix('stock')->middleware(['auth:sanctum', 'permission:stock'])->controller(StockController::class)->group(function () {
    Route::get('/search', 'search');
    Route::get('/', 'index');
    Route::post('/', 'store');
    Route::put('{id}', 'update');
    Route::patch('{id}/archive', 'archive');
    Route::patch('{id}/restore', 'restore');
    Route::patch('{id}/adjust-quantity', 'adjustQuantity');
});

// MESSAGES (déjà protégé avant ce travail, inchangé)
Route::prefix('messages')->middleware('auth:sanctum')->group(function () {
    Route::get('/users', [MessageController::class, 'users']);
    Route::get('/conversations', [MessageController::class, 'conversations']);
    Route::get('/unread-count', [MessageController::class, 'unreadCount']);
    Route::delete('/conversation/{partnerId}', [MessageController::class, 'destroyConversation']);
    Route::get('/{userId}', [MessageController::class, 'index']);
    Route::post('/{userId}', [MessageController::class, 'store']);
    Route::delete('/{messageId}', [MessageController::class, 'destroy']);
    Route::patch('/{userId}/read', [MessageController::class, 'markRead']);
});

// ANALYSES
Route::prefix('analyses')->middleware(['auth:sanctum', 'permission:analyses'])->controller(AnalysisController::class)->group(function () {
    Route::get('/search', 'search');
    Route::get('/', 'index');
    Route::post('/', 'store');
    Route::put('{id}', 'update');
    Route::patch('{id}/archive', 'archive');
    Route::patch('{id}/restore', 'restore');
    Route::patch('{id}/favorite', 'toggleFavorite');
    Route::delete('{id}', 'destroy');
});

// MEDECIN DASHBOARD — split en deux sous-groupes, deux clés de permission différentes
Route::prefix('medecin')->middleware('auth:sanctum')->group(function () {
    Route::middleware('permission:medecin')->group(function () {
        Route::get('/dashboard', [MedecinController::class, 'dashboard']);
        Route::post('/update-status', [MedecinController::class, 'updateStatus']);
        Route::post('/navigate-patient', [MedecinController::class, 'navigatePatient']);
        Route::post('/return-to-consultation', [MedecinController::class, 'returnToConsultation']);
        Route::get('/appointments/{date}', [MedecinController::class, 'getAppointmentsByDate']);
    });

    Route::middleware('permission:statistics')->group(function () {
        Route::get('/statistics', [StatisticsController::class, 'getDashboardStats']);
        Route::get('/statistics/chart-data', [StatisticsController::class, 'getChartData']);
        Route::get('/statistics/range', [StatisticsController::class, 'getAvailableRange']);
        Route::get('/statistics/appointments-detail', [StatisticsController::class, 'getAppointmentsDetail']);
    });
});

Route::get('/setup/status', [SetupController::class, 'status']);
Route::post('/setup/create-admin', [SetupController::class, 'createAdmin']);

Route::post('/login', [AuthController::class, 'login']);
Route::post('/logout', [AuthController::class, 'logout'])->middleware('auth:sanctum');
Route::get('/user', [AuthController::class, 'user'])->middleware('auth:sanctum');
Route::put('/user/profile', [AuthController::class, 'updateProfile'])->middleware('auth:sanctum');

// Certificats : uniquement utilisés depuis la fiche patient -> permission "patients"
Route::prefix('certificates')->middleware(['auth:sanctum', 'permission:patients'])->group(function () {
    Route::get('/patient/{patientId}', [CertificateController::class, 'index']);
    Route::get('/{certificate}', [CertificateController::class, 'show']);
    Route::post('/', [CertificateController::class, 'store']);
    Route::delete('/{certificate}', [CertificateController::class, 'destroy']);
});

Route::prefix('custom-documents')->middleware(['auth:sanctum', 'permission:letters'])->group(function () {
    Route::get('/', [CustomDocumentController::class, 'indexAll']);
    Route::get('/{customDocument}', [CustomDocumentController::class, 'show']);
    Route::post('/', [CustomDocumentController::class, 'store']);
    Route::put('/{customDocument}', [CustomDocumentController::class, 'update']);
    Route::delete('/{customDocument}', [CustomDocumentController::class, 'destroy']);
});

// SETTINGS — GET public à tout connecté, PUT + uploads gatés par permission
Route::prefix('settings')->group(function () {
    Route::get('/ordonnance-background/{filename}', [App\Http\Controllers\SettingsController::class, 'serveOrdonnanceBackground']);
    Route::get('/facture-background/{filename}', [App\Http\Controllers\SettingsController::class, 'serveFactureBackground']);
    Route::get('/certificate-background/{filename}', [App\Http\Controllers\SettingsController::class, 'serveCertificateBackground']);
    Route::get('/analyse-background/{filename}', [App\Http\Controllers\SettingsController::class, 'serveAnalyseBackground']);
});
Route::prefix('settings')->middleware('auth:sanctum')->group(function () {
    Route::get('/', [App\Http\Controllers\SettingsController::class, 'getUserSettings']);

    Route::middleware('permission:settings')->group(function () {
        Route::put('/', [App\Http\Controllers\SettingsController::class, 'updateUserSettings']);
        Route::post('/upload-background', [App\Http\Controllers\SettingsController::class, 'uploadOrdonnanceBackground']);
        Route::post('/upload-facture-background', [App\Http\Controllers\SettingsController::class, 'uploadFactureBackground']);
        Route::post('/upload-certificate-background', [App\Http\Controllers\SettingsController::class, 'uploadCertificateBackground']);
        Route::post('/upload-analyse-background', [App\Http\Controllers\SettingsController::class, 'uploadAnalyseBackground']);
    });
});

// USER MANAGEMENT (Admin only)
Route::prefix('users')->middleware(['auth:sanctum', 'role:admin'])->group(function () {
    Route::get('/', [App\Http\Controllers\SettingsController::class, 'getUsers']);
    Route::post('/', [App\Http\Controllers\SettingsController::class, 'createUser']);
    Route::put('/{id}', [App\Http\Controllers\SettingsController::class, 'updateUser']);
    Route::put('/{id}/permissions', [App\Http\Controllers\SettingsController::class, 'updateUserPermissions']);
    Route::delete('/{id}', [App\Http\Controllers\SettingsController::class, 'deleteUser']);
});

// ACTIVITY LOG & NOTIFICATIONS (admin only)
Route::middleware(['auth:sanctum', 'role:admin'])->group(function () {
    Route::get('/activity-logs', [App\Http\Controllers\ActivityController::class, 'logs']);
    Route::get('/notifications', [App\Http\Controllers\ActivityController::class, 'notifications']);
    Route::post('/notifications/read-all', [App\Http\Controllers\ActivityController::class, 'markAllRead']);
    Route::post('/notifications/{id}/read', [App\Http\Controllers\ActivityController::class, 'markRead']);
});

// Auto-signalement (n'importe quel utilisateur connecté, self-report uniquement)
Route::post('/security/log-page-access-denied', [App\Http\Controllers\ActivityController::class, 'reportPageAccessDenied'])
    ->middleware('auth:sanctum');

// BACKUP & GOOGLE DRIVE SYNC (déjà protégé avant ce travail, inchangé)
Route::prefix('backup')->middleware('auth:sanctum')->group(function () {
    Route::post('/create', [App\Http\Controllers\BackupController::class, 'createBackup']);
    Route::get('/export', [App\Http\Controllers\BackupController::class, 'exportLocal']);
    Route::get('/list', [App\Http\Controllers\BackupController::class, 'listBackups']);
    Route::post('/restore', [App\Http\Controllers\BackupController::class, 'restoreBackup']);
    Route::delete('/{driveFileId}', [App\Http\Controllers\BackupController::class, 'deleteBackup']);
    Route::get('/history', [App\Http\Controllers\BackupController::class, 'backupHistory']);
});

// Public — actualités médicales
Route::get('/news', [App\Http\Controllers\NewsController::class, 'index']);

// Jours de fermeture — lecture publique, écriture role:admin
Route::prefix('closed-days')->controller(ClosedDayController::class)->group(function () {
    Route::get('/', 'index');
    Route::get('/impact/{date}', 'impact');
    Route::middleware(['auth:sanctum', 'role:admin'])->group(function () {
        Route::post('/', 'store');
        Route::delete('/{date}', 'destroy');
    });
});
```

### 9.4 `Backend/MediAssist/app/Http/Controllers/SettingsController.php`

**Avant** (5 occurrences du même bloc, dans `getUsers()`, `createUser()`, `updateUser()`, `deleteUser()`, `updateUserPermissions()`) :
```php
public function getUsers(Request $request)
{
    try {
        if ($request->user()->role !== 'admin') {
            return response()->json(['success' => false, 'message' => 'Accès réservé aux administrateurs.'], 403);
        }

        $users = User::select('id', 'name', 'email', 'role', 'permissions', 'created_at')
            ->get();
        // ...
```
*(même bloc `if ($request->user()->role !== 'admin') { ... }` répété au début de `createUser()`, `updateUser()`, `deleteUser()`, `updateUserPermissions()`)*

**Après** (le bloc est supprimé partout, le middleware `role:admin` sur la route fait le travail) :
```php
public function getUsers(Request $request)
{
    try {
        $users = User::select('id', 'name', 'email', 'role', 'permissions', 'created_at')
            ->get();
        // ...
```

### 9.5 `Backend/MediAssist/app/Http/Controllers/ActivityController.php`

**Avant** :
```php
class ActivityController extends Controller
{
    public function logs(Request $request): JsonResponse
    {
        if ($deny = $this->ensureAdmin($request)) {
            return $deny;
        }
        // ...
    }

    public function notifications(Request $request): JsonResponse
    {
        if ($deny = $this->ensureAdmin($request)) {
            return $deny;
        }
        // ...
    }

    public function markRead(Request $request, $id): JsonResponse
    {
        if ($deny = $this->ensureAdmin($request)) {
            return $deny;
        }
        // ...
    }

    public function markAllRead(Request $request): JsonResponse
    {
        if ($deny = $this->ensureAdmin($request)) {
            return $deny;
        }
        // ...
    }

    private function ensureAdmin(Request $request): ?JsonResponse
    {
        $user = $request->user();
        if (!$user || $user->role !== 'admin') {
            return response()->json(['success' => false, 'message' => 'Accès réservé aux administrateurs.'], 403);
        }
        return null;
    }
}
```

**Après** (les 4 appels `ensureAdmin()` + la méthode elle-même supprimés ; nouvelle méthode `reportPageAccessDenied()` ajoutée — voir 6.3, code complet en 9.16) : le fichier actuel ne contient plus aucune vérification de rôle inline dans `logs()`, `notifications()`, `markRead()`, `markAllRead()`.

### 9.6 `Backend/MediAssist/app/Http/Controllers/ClosedDayController.php`

**Avant** :
```php
class ClosedDayController extends Controller
{
    /** Seul le médecin (compte admin) décide des jours de fermeture. */
    private function denyIfNotDoctor(Request $request)
    {
        $user = $request->user();
        if (!$user) {
            return response()->json(['success' => false, 'message' => 'Non authentifié'], 401);
        }
        if (($user->role ?? null) !== 'admin') {
            return response()->json([
                'success' => false,
                'message' => "Seul le médecin peut modifier les jours de fermeture.",
            ], 403);
        }
        return null;
    }

    // ...

    public function store(Request $request)
    {
        if ($deny = $this->denyIfNotDoctor($request)) {
            return $deny;
        }
        // ...
    }

    public function destroy(Request $request, $date)
    {
        if ($deny = $this->denyIfNotDoctor($request)) {
            return $deny;
        }
        // ...
    }
}
```

**Après** (méthode `denyIfNotDoctor()` et ses deux appels supprimés — le middleware `role:admin` sur les routes `store`/`destroy` fait le travail) : `store()` et `destroy()` commencent directement par leur logique métier.

### 9.7 `Backend/MediAssist/app/Http/Controllers/PatientDocumentController.php`

**Avant** :
```php
public function download($patientId, $documentId)
{
    try {
        $document = PatientDocument::findOrFail($documentId);
        // ...

public function destroy($patientId, $documentId)
{
    try {
        $document = PatientDocument::findOrFail($documentId);
        // ...
```

**Après** :
```php
public function download($patientId, $documentId)
{
    try {
        $document = PatientDocument::where('ID_patient', $patientId)->findOrFail($documentId);
        // ...

public function destroy($patientId, $documentId)
{
    try {
        $document = PatientDocument::where('ID_patient', $patientId)->findOrFail($documentId);
        // ...
```

### 9.8 `Frontend/lib/api.ts`

**Avant** (cache non nettoyable, pas de gestion 401) :
```ts
const requestCache = new Map<string, { data: any; timestamp: number }>()
const CACHE_DURATION = 30000 // 30 seconds
```
```ts
if (!response.ok) {
  try {
    const errorData = await response.json()
    return {
      success: false,
      message: errorData.message || `HTTP ${response.status}: ${response.statusText}`,
      errors: errorData.errors,
      error: JSON.stringify(errorData),
    }
  } catch {
    // ...
  }
}
```
Pas de méthode `reportPageAccessDenied`, pas de `clearRequestCache` exporté.

**Après** :
```ts
const requestCache = new Map<string, { data: any; timestamp: number }>()
const CACHE_DURATION = 30000 // 30 seconds

// The cache above is keyed only by URL, not by who's logged in. If a user
// logs out and a different one logs in within the same tab (no full reload),
// a still-fresh cached response from the previous session's token would be
// served straight from memory, bypassing the backend's real auth/role check
// for up to CACHE_DURATION. Call this on every login/logout so a session
// switch never displays another user's data.
export function clearRequestCache(): void {
  requestCache.clear()
}
```
```ts
if (!response.ok) {
  if (response.status === 401) {
    // Token missing/invalid/expired on a now-protected endpoint: the
    // session is over server-side, so clear it and send the user back
    // to login instead of leaving every page showing a raw "Unauthenticated."
    // error. Skip on the login/setup screens themselves to avoid a loop.
    clearAuthToken()
    requestCache.clear()
    if (typeof window !== "undefined" && !["/login", "/setup"].includes(window.location.pathname)) {
      window.location.href = "/login"
    }
  }

  try {
    const errorData = await response.json()
    // ... (inchangé)
  } catch {
    // ... (inchangé)
  }
}
```
```ts
// Called by layout-wrapper's page guard when it blocks a page the user
// lacks permission for — the real page API is never called in that case,
// so this is what makes the attempt show up in the admin's audit log.
async reportPageAccessDenied(path: string, permission: string): Promise<ApiResponse<any>> {
  return this.request(
    "/security/log-page-access-denied",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path, permission }) },
    true,
  )
}
```
Et l'import en tête de fichier :
```ts
// Avant : import { getAuthToken } from "@/lib/auth-api"
// Après :
import { getAuthToken, clearAuthToken } from "@/lib/auth-api"
```

### 9.9 `Frontend/lib/auth-api.ts`

**Avant** :
```ts
function clearAuthToken(): void {
  localStorage.removeItem(TOKEN_KEY)
}
```

**Après** (uniquement l'export ajouté, logique inchangée) :
```ts
export function clearAuthToken(): void {
  localStorage.removeItem(TOKEN_KEY)
}
```

### 9.10 `Frontend/components/auth-provider.tsx`

**Avant** :
```ts
import { authApiClient, type User } from "@/lib/auth-api"
```
```ts
const login = async (email: string, password: string) => {
  const response = await authApiClient.login(email, password)
  if (response.success && response.user) {
    setUser(response.user)
    localStorage.setItem("user", JSON.stringify(response.user))
    return { success: true }
  }
  return { success: false, message: response.message }
}

const logout = async () => {
  setUser(null)
  localStorage.removeItem("user")

  try {
    await authApiClient.logout()
  } catch (error) {
    console.error("Logout API call failed:", error)
  }
}
```

**Après** :
```ts
import { authApiClient, type User } from "@/lib/auth-api"
import { clearRequestCache } from "@/lib/api"
```
```ts
const login = async (email: string, password: string) => {
  const response = await authApiClient.login(email, password)
  if (response.success && response.user) {
    clearRequestCache() // never show a previous session's cached data under the new user
    setUser(response.user)
    localStorage.setItem("user", JSON.stringify(response.user))
    return { success: true }
  }
  return { success: false, message: response.message }
}

const logout = async () => {
  setUser(null)
  localStorage.removeItem("user")
  clearRequestCache()

  try {
    await authApiClient.logout()
  } catch (error) {
    console.error("Logout API call failed:", error)
  }
}
```

### 9.11 `Frontend/components/layout-wrapper.tsx`

**Avant** (fichier avant toute modification de ce travail) :
```tsx
"use client"

import type React from "react"
import { useAuth } from "@/hooks/use-auth"
import { authApiClient } from "@/lib/auth-api"
import MedicalHeader from "./medical-header"
import MedicalSidebar from "./medical-sidebar"
import { usePathname, useRouter } from "next/navigation"
import { useEffect } from "react"
import { GlobalSyncProvider } from "./global-sync-provider"
import { ChatProvider } from "@/components/chat-provider"
import ChatDrawer from "./chat-drawer"
import { PageTransition } from "./page-transition"

export function LayoutWrapper({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, user } = useAuth()
  const pathname = usePathname()
  const router = useRouter()

  const isAuthPage = pathname === "/login" || pathname === "/setup"

  useEffect(() => {
    if (isLoading || isAuthenticated || isAuthPage) return
    authApiClient.getSetupStatus().then(({ needsSetup }) => {
      router.push(needsSetup ? "/setup" : "/login")
    })
  }, [isLoading, isAuthenticated, isAuthPage, router])

  const defaultUser = {
    name: user?.name || "Dr. Sarah Johnson",
    role: user?.role || "admin",
    permissions: user?.permissions ? (typeof user.permissions === 'string' ? JSON.parse(user.permissions) : user.permissions) : [],
    avatar: "/images/default-medcin.jpg",
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-white">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto mb-4"></div>
          <p className="text-gray-600">Chargement...</p>
        </div>
      </div>
    )
  }

  if (isAuthenticated) {
    return (
      <GlobalSyncProvider>
        <ChatProvider>
          <div className="flex h-screen bg-gray-100">
            <MedicalSidebar currentPage="dashboard" user={defaultUser} />
            <div className="flex-1 flex flex-col pl-64 bg-blue-100">
              <MedicalHeader />
              <main className="flex-1 overflow-auto">
                <PageTransition>{children}</PageTransition>
              </main>
            </div>
          </div>
          <ChatDrawer />
        </ChatProvider>
      </GlobalSyncProvider>
    )
  }

  return <PageTransition>{children}</PageTransition>
}
```

**Après** (état final — fallback de rôle corrigé, garde de permission ajoutée, auto-signalement ajouté) :
```tsx
"use client"

import type React from "react"
import { useAuth } from "@/hooks/use-auth"
import { authApiClient } from "@/lib/auth-api"
import MedicalHeader from "./medical-header"
import MedicalSidebar from "./medical-sidebar"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useRef } from "react"
import { GlobalSyncProvider } from "./global-sync-provider"
import { ChatProvider } from "@/components/chat-provider"
import ChatDrawer from "./chat-drawer"
import { PageTransition } from "./page-transition"
import { getRequiredPermission, hasPermission } from "@/lib/permissions"
import { apiClient } from "@/lib/api"
import { ShieldAlert } from "lucide-react"

export function LayoutWrapper({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, user } = useAuth()
  const pathname = usePathname()
  const router = useRouter()

  const isAuthPage = pathname === "/login" || pathname === "/setup"

  const requiredPermission = isAuthenticated ? getRequiredPermission(pathname) : null
  const isAllowed = !requiredPermission || hasPermission(user, requiredPermission)

  // The page guard below stops the blocked page's own component from ever
  // rendering, so its normal API calls (and the audit trail they'd trigger
  // server-side) never fire either. Report the denial here instead, once
  // per pathname so re-renders don't spam the log.
  const reportedPathRef = useRef<string | null>(null)
  useEffect(() => {
    if (!isAuthenticated || isAllowed || !requiredPermission) return
    if (reportedPathRef.current === pathname) return
    reportedPathRef.current = pathname
    apiClient.reportPageAccessDenied(pathname, requiredPermission).catch(() => {})
  }, [isAuthenticated, isAllowed, requiredPermission, pathname])

  useEffect(() => {
    if (isLoading || isAuthenticated || isAuthPage) return
    authApiClient.getSetupStatus().then(({ needsSetup }) => {
      router.push(needsSetup ? "/setup" : "/login")
    })
  }, [isLoading, isAuthenticated, isAuthPage, router])

  const defaultUser = {
    name: user?.name || "Dr. Sarah Johnson",
    // Least-privilege fallback: never default an unresolved/partial user to
    // "admin" — that would briefly reveal admin-only menu items.
    role: user?.role || "nurse",
    permissions: user?.permissions ? (typeof user.permissions === 'string' ? JSON.parse(user.permissions) : user.permissions) : [],
    avatar: "/images/default-medcin.jpg",
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-white">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto mb-4"></div>
          <p className="text-gray-600">Chargement...</p>
        </div>
      </div>
    )
  }

  if (isAuthenticated) {
    return (
      <GlobalSyncProvider>
        <ChatProvider>
          <div className="flex h-screen bg-gray-100">
            <MedicalSidebar currentPage="dashboard" user={defaultUser} />
            <div className="flex-1 flex flex-col pl-64 bg-blue-100">
              <MedicalHeader />
              <main className="flex-1 overflow-auto">
                {isAllowed ? (
                  <PageTransition>{children}</PageTransition>
                ) : (
                  <div className="flex h-full items-center justify-center p-8">
                    <div className="max-w-md text-center">
                      <ShieldAlert className="mx-auto mb-4 h-12 w-12 text-amber-500" />
                      <h1 className="text-xl font-semibold text-gray-900">Accès refusé</h1>
                      <p className="mt-2 text-gray-500">
                        Vous n'avez pas la permission d'accéder à cette page. Contactez un administrateur si vous
                        pensez que c'est une erreur.
                      </p>
                    </div>
                  </div>
                )}
              </main>
            </div>
          </div>
          <ChatDrawer />
        </ChatProvider>
      </GlobalSyncProvider>
    )
  }

  return <PageTransition>{children}</PageTransition>
}
```

### 9.12 `Backend/MediAssist/app/Http/Middleware/EnsurePermission.php` (nouveau fichier)

**Avant** : n'existait pas.

**Après** (version finale, avec journalisation) :
```php
<?php

namespace App\Http\Middleware;

use App\Services\ActivityLogger;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsurePermission
{
    /**
     * Admins always pass. Everyone else needs $permission in their
     * `permissions` JSON column — stored as a plain JSON string (see
     * SettingsController::updateUserPermissions), not cast to array on the
     * model, so it's decoded here rather than relying on Eloquent casting.
     */
    public function handle(Request $request, Closure $next, string $permission): Response
    {
        $user = $request->user();

        if (!$user) {
            return response()->json(['success' => false, 'message' => 'Non authentifié'], 401);
        }

        if ($user->role === 'admin') {
            return $next($request);
        }

        $permissions = json_decode($user->permissions ?? '', true);

        if (!is_array($permissions) || !in_array($permission, $permissions, true)) {
            ActivityLogger::logAccessDenied($user, $permission, "permission « {$permission} »");

            return response()->json([
                'success' => false,
                'message' => "Vous n'avez pas la permission d'accéder à cette ressource.",
            ], 403);
        }

        return $next($request);
    }
}
```

### 9.13 `Frontend/lib/permissions.ts` (nouveau fichier)

**Avant** : n'existait pas.

**Après** :
```ts
// Single source of truth for which sidebar permission key guards which page.
// Keep this in sync with the "id" values in components/medical-sidebar.tsx
// (that file drives what's shown in the menu; this one drives what a direct
// URL visit is allowed to render, via components/layout-wrapper.tsx).
//
// Order matters: routes are matched by longest-prefix-first, so a more
// specific path like "/medecin/statistics" must be listed before "/medecin".
export const PERMISSION_ROUTES: { path: string; permission: string }[] = [
  { path: "/medecin/statistics", permission: "statistics" },
  { path: "/medecin", permission: "medecin" },
  { path: "/patients", permission: "patients" },
  { path: "/medicaments", permission: "medicaments" },
  { path: "/stock", permission: "stock" },
  { path: "/analyses", permission: "analyses" },
  { path: "/news", permission: "research" },
  { path: "/letters", permission: "letters" },
  { path: "/settings", permission: "settings" },
]

export interface PermissionUser {
  role?: string
  permissions?: string[] | string | null
}

function normalizePermissions(permissions: PermissionUser["permissions"]): string[] {
  if (Array.isArray(permissions)) return permissions
  if (typeof permissions === "string") {
    try {
      const parsed = JSON.parse(permissions)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

export function hasPermission(user: PermissionUser | null | undefined, permission: string): boolean {
  if (!user) return false
  if (user.role === "admin") return true
  return normalizePermissions(user.permissions).includes(permission)
}

// Returns the permission key required for a given pathname, or null if the
// route (dashboard "/", appointments, login, setup, ...) needs only to be
// authenticated, not specifically permissioned.
export function getRequiredPermission(pathname: string): string | null {
  const match = PERMISSION_ROUTES.find((r) => pathname === r.path || pathname.startsWith(`${r.path}/`))
  return match ? match.permission : null
}
```

### 9.14 `Backend/MediAssist/app/Services/ActivityLogger.php`

**Avant** :
```php
<?php

namespace App\Services;

use App\Models\ActivityLog;
use App\Models\User;
use Illuminate\Support\Facades\Log;

class ActivityLogger
{
    public static function log(string $action, string $description, $subject = null, ?User $user = null): ?ActivityLog
    {
        try {
            $user ??= self::actingUser();

            return ActivityLog::create([
                'user_id'      => $user?->id,
                'user_name'    => $user?->name,
                'action'       => $action,
                'description'  => $description,
                'subject_type' => $subject ? class_basename($subject) : null,
                'subject_id'   => $subject ? (string) ($subject->getKey() ?? null) : null,
                'ip_address'   => request()?->ip(),
            ]);
        } catch (\Throwable $e) {
            Log::warning('ActivityLogger::log failed: ' . $e->getMessage());
            return null;
        }
    }

    public static function actingUser(): ?User
    {
        try {
            return auth('sanctum')->user() ?? auth()->user();
        } catch (\Throwable $e) {
            return null;
        }
    }
}
```

**Après** (méthode `logAccessDenied()` ajoutée) :
```php
<?php

namespace App\Services;

use App\Models\ActivityLog;
use App\Models\AppNotification;
use App\Models\User;
use Illuminate\Support\Facades\Log;

class ActivityLogger
{
    public static function log(string $action, string $description, $subject = null, ?User $user = null): ?ActivityLog
    {
        try {
            $user ??= self::actingUser();

            return ActivityLog::create([
                'user_id'      => $user?->id,
                'user_name'    => $user?->name,
                'action'       => $action,
                'description'  => $description,
                'subject_type' => $subject ? class_basename($subject) : null,
                'subject_id'   => $subject ? (string) ($subject->getKey() ?? null) : null,
                'ip_address'   => request()?->ip(),
            ]);
        } catch (\Throwable $e) {
            Log::warning('ActivityLogger::log failed: ' . $e->getMessage());
            return null;
        }
    }

    public static function actingUser(): ?User
    {
        try {
            return auth('sanctum')->user() ?? auth()->user();
        } catch (\Throwable $e) {
            return null;
        }
    }

    /**
     * Called by EnsureRole / EnsurePermission whenever an authenticated user
     * is denied by a 403. Writes an audit entry AND raises a bell
     * notification so an admin actually sees it.
     *
     * $method/$path default to the current Laravel request, but are passed
     * explicitly by ActivityController::reportPageAccessDenied() — there,
     * "the request" is a self-report call, not the frontend page the user
     * actually tried to open, which the frontend sends as data instead.
     */
    public static function logAccessDenied(User $user, string $requirement, string $requirementLabel, ?string $method = null, ?string $path = null): void
    {
        $method ??= request()?->method() ?? '?';
        $path   ??= request()?->path() ?? '?';

        self::log(
            'security.access_denied',
            "{$user->name} ({$user->role}) a tenté d'accéder à {$method} /{$path} — {$requirementLabel} requis.",
            $user,
            $user,
        );

        AppNotification::record(
            'security',
            'Tentative d\'accès non autorisée',
            "{$user->name} ({$user->role}) a tenté d'accéder à une ressource nécessitant : {$requirementLabel}.",
            'warning',
            null,
            ['user_id' => $user->id, 'method' => $method, 'path' => $path, 'requirement' => $requirement],
        );
    }
}
```

### 9.15 `Frontend/components/notifications-bell.tsx`

**Avant** :
```ts
function typeIcon(type: string) {
  switch (type) {
    case "appointment":
      return Calendar
    case "credit":
      return Wallet
    case "account":
      return ShieldAlert
    case "backup":
      return Database
    default:
      return Info
  }
}
```

**Après** :
```ts
function typeIcon(type: string) {
  switch (type) {
    case "appointment":
      return Calendar
    case "credit":
      return Wallet
    case "account":
    case "security":
      return ShieldAlert
    case "backup":
      return Database
    default:
      return Info
  }
}
```

### 9.16 `Backend/MediAssist/app/Http/Controllers/ActivityController.php` — méthode `reportPageAccessDenied`

**Avant** : n'existait pas (fichier ne contenait que `logs`, `notifications`, `markRead`, `markAllRead`, `ensureAdmin`).

**Après** (ajoutée en tête de classe, avec la liste blanche de permissions) :
```php
class ActivityController extends Controller
{
    /**
     * Permission keys the frontend's page guard (lib/permissions.ts) can
     * report — kept in sync with that file. Anything else is rejected so
     * this self-report endpoint can't be used to write arbitrary log text.
     */
    private const KNOWN_PERMISSIONS = [
        'dashboard', 'medecin', 'patients', 'medicaments', 'stock',
        'analyses', 'research', 'letters', 'statistics', 'settings',
    ];

    /**
     * The frontend's own page guard (components/layout-wrapper.tsx) blocks
     * rendering a page the user lacks permission for — which means the real
     * API for that page is never called, so EnsurePermission never fires and
     * nothing gets logged. The frontend calls this instead, right when it
     * shows its own "Accès refusé" screen, so a blocked page NAVIGATION is
     * audited exactly like a blocked API CALL.
     * POST /api/security/log-page-access-denied  { path, permission }
     */
    public function reportPageAccessDenied(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'path'       => 'required|string|max:255',
            'permission' => 'required|string|in:' . implode(',', self::KNOWN_PERMISSIONS),
        ]);

        $user = $request->user();

        // Only log if the user genuinely lacks it — don't let a client-side
        // bug or a tampered request write false "denied" entries.
        if ($user->role !== 'admin') {
            $permissions = json_decode($user->permissions ?? '', true);
            $hasIt = is_array($permissions) && in_array($validated['permission'], $permissions, true);

            if (!$hasIt) {
                ActivityLogger::logAccessDenied(
                    $user,
                    $validated['permission'],
                    "permission « {$validated['permission']} » (page)",
                    'GET',
                    ltrim($validated['path'], '/'),
                );
            }
        }

        return response()->json(['success' => true]);
    }

    // ... logs(), notifications(), markRead(), markAllRead() inchangées
}
```
Import ajouté en tête de fichier : `use App\Services\ActivityLogger;`

### 9.17 `Backend/MediAssist/database/migrations/2026_09_22_170838_widen_users_role_check_constraint.php` (nouveau fichier)

**Avant** : n'existait pas. La contrainte définie par la toute première migration (`0001_01_01_000000_create_users_table.php`) était :
```php
$table->enum('role', ['admin', 'nurse'])->default('nurse')->index();
```
— ce qui traduit en base PostgreSQL en une contrainte `CHECK (role IN ('admin','nurse'))`, alors que `SettingsController` valide 4 rôles depuis le début (`admin, doctor, nurse, receptionist`). Créer un compte `doctor`/`receptionist` plantait donc en 500 (violation de contrainte).

**Après** (nouvelle migration) :
```php
<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * The original migration created "role" as enum('admin','nurse'), but
     * SettingsController has always validated 4 roles (admin, doctor, nurse,
     * receptionist). Creating a doctor/receptionist account has been failing
     * with a DB check-constraint violation since day one; widen it to match
     * what the application actually accepts.
     */
    public function up(): void
    {
        DB::statement('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check');
        DB::statement("ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'doctor', 'nurse', 'receptionist'))");
    }

    public function down(): void
    {
        DB::statement('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check');
        DB::statement("ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'nurse'))");
    }
};
```
