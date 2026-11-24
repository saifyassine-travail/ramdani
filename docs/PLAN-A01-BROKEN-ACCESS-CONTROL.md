> Statut : **exécuté**. Ce plan a été implémenté intégralement (étapes 1 à 5 + vérifications). Le résumé de ce qui a réellement été livré, y compris deux ajustements découverts pendant les tests (fail-safe sur les erreurs d'authentification côté backend, redirection automatique sur 401 côté frontend), se trouve dans [SECURITE-A01-BROKEN-ACCESS-CONTROL.md](./SECURITE-A01-BROKEN-ACCESS-CONTROL.md).

# Corriger le Broken Access Control (OWASP A01) sur MediAssist

## Contexte

L'audit du backend Laravel (`Backend/MediAssist`) montre que la quasi-totalité des routes API cliniquement sensibles (rendez-vous, patients, documents patients, médicaments, stock, analyses, dashboard médecin, certificats, documents personnalisés) ne portent **aucun middleware d'authentification**, alors que le frontend (`Frontend/lib/api.ts`) envoie déjà systématiquement un `Authorization: Bearer <token>`. Concrètement, n'importe qui capable d'atteindre l'hôte (réseau local compris, vu la CORS allow-list) peut lire/modifier des dossiers patients sans aucun token.

De plus, les vérifications de rôle admin sont dupliquées en dur (`if ($user->role !== 'admin')`) dans plusieurs contrôleurs (`SettingsController`, `ClosedDayController`, `ActivityController`) au lieu d'être centralisées — ce qui va à l'encontre du contrôle proactif C1 de l'OWASP ("consolider le contrôle d'accès", "refuser par défaut", "ne pas coder les rôles en dur").

Enfin, deux endpoints présentent un IDOR (Insecure Direct Object Reference) : `PatientDocumentController::download/destroy` acceptent un `$patientId` dans l'URL mais ne vérifient jamais que le document appartient bien à ce patient — un `documentId` d'un autre patient est accepté tel quel.

Objectif : fermer ces accès non authentifiés, centraliser le contrôle de rôle admin dans un middleware réutilisable, et corriger l'IDOR sur les documents patients — sans casser le frontend/mobile existants qui envoient déjà leur token partout.

## Décisions validées avec l'utilisateur

- Portée : correction complète (auth:sanctum partout où c'est manquant + middleware de rôle centralisé + fix IDOR).
- `research-cases/*` et `/news` restent publics (données non sensibles, décision intentionnelle).
- Les vérifications de rôle inline existantes sont remplacées par le nouveau middleware `role:admin`.
- `GET /case-descriptions/suggestions` (ligne 55) doit aussi être protégée par `auth:sanctum` (oubli de routing, même sensibilité que le reste du groupe `appointments`).
- `certificates/*` : `auth:sanctum` suffit, pas de restriction de rôle supplémentaire (cohérent avec le reste de l'app où il n'existe pas de notion d'assignation médecin-patient).

## Étape 1 — Middleware de rôle centralisé

Créer `Backend/MediAssist/app/Http/Middleware/EnsureRole.php` :

```php
<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureRole
{
    public function handle(Request $request, Closure $next, string ...$roles): Response
    {
        $user = $request->user();

        if (!$user || !in_array($user->role, $roles, true)) {
            return response()->json([
                'success' => false,
                'message' => 'Accès réservé aux administrateurs.',
            ], 403);
        }

        return $next($request);
    }
}
```

Signature variadique (`...$roles`) pour permettre plus tard `role:admin,doctor` sans modification. Doit toujours être utilisé après `auth:sanctum` dans la chaîne (jamais seul), car il dépend de `$request->user()`.

## Étape 2 — Enregistrer l'alias dans `bootstrap/app.php`

Laravel 12 utilise `withMiddleware()` (plus de `Kernel.php`). Le fichier importe déjà `Illuminate\Foundation\Configuration\Middleware`. Modifier :

```php
->withMiddleware(function (Middleware $middleware): void {
    $middleware->alias([
        'role' => \App\Http\Middleware\EnsureRole::class,
    ]);
})
```

## Étape 3 — Ajouter `auth:sanctum` aux groupes de routes non protégés

Fichier : `Backend/MediAssist/routes/api.php`. Modifications ciblées (ajout de middleware uniquement, ne pas réordonner les routes) :

| Lignes | Groupe | Action |
|---|---|---|
| 24–52 | `appointments/*` (déjà dans `Route::middleware('api')->group`) | passer à `Route::middleware(['api', 'auth:sanctum'])->group(...)` |
| 55 | `/case-descriptions/suggestions` | ajouter `->middleware('auth:sanctum')` sur la route seule |
| 58–80 | `patients/*` (+ sous-groupe `documents` hérite automatiquement) | `Route::prefix('patients')->middleware('auth:sanctum')->group(...)` |
| 89 | `/extract-cin` | ajouter `->middleware('auth:sanctum')` sur la route seule |
| 92–100 **et** 106–112 | `medicaments/*` (deux blocs distincts, séparés) | ajouter `->middleware('auth:sanctum')` **aux deux groupes indépendamment** |
| 116–124 | `stock/*` | ajouter `->middleware('auth:sanctum')` |
| 141–150 | `analyses/*` | ajouter `->middleware('auth:sanctum')` |
| 153–165 | `medecin/*` (statistics inclus, même closure) | un seul `->middleware('auth:sanctum')` sur le groupe couvre tout |
| 178–183 | `certificates/*` | ajouter `->middleware('auth:sanctum')` |
| 185–191 | `custom-documents/*` | ajouter `->middleware('auth:sanctum')` |

**Ne pas toucher** : `research-cases/*` (83–86), `/news` (243), le bloc GET des images de fond dans `settings` (194–203, doit rester public — chargé via `<img src>` sans en-tête possible), `closed-days` GET/impact (248–250), `/login`, `/setup/status`, `/setup/create-admin`.

**Attention** : `messages/*`, `users/*`, le bloc d'écriture `settings`, `backup/*`, `activity-logs`/`notifications` ont déjà `auth:sanctum` — ne pas les dupliquer par erreur en éditant les blocs voisins.

## Étape 4 — Centraliser les contrôles admin avec `role:admin`

**`routes/api.php` ligne ~214** (`users/*`) :
```php
Route::prefix('users')->middleware(['auth:sanctum', 'role:admin'])->group(function () {
```
Puis dans `SettingsController.php`, supprimer les 5 blocs inline `if ($request->user()->role !== 'admin') { ... }` dans `getUsers()`, `createUser()`, `updateUser()`, `deleteUser()`, `updateUserPermissions()` (le reste du corps de chaque méthode reste inchangé).

**`routes/api.php` ligne ~223** (`activity-logs`/`notifications`) :
```php
Route::middleware(['auth:sanctum', 'role:admin'])->group(function () {
```
Puis dans `ActivityController.php`, retirer les appels `if ($deny = $this->ensureAdmin($request)) { return $deny; }` dans `logs()`, `notifications()`, `markRead()`, `markAllRead()`, et supprimer la méthode privée `ensureAdmin()` devenue inutile.

**`routes/api.php` ligne ~251** (sous-groupe d'écriture `closed-days`) :
```php
Route::middleware(['auth:sanctum', 'role:admin'])->group(function () {
    Route::post('/', 'store');
    Route::delete('/{date}', 'destroy');
});
```
Puis dans `ClosedDayController.php`, retirer les appels `if ($deny = $this->denyIfNotDoctor($request)) { return $deny; }` dans `store()` et `destroy()`, et supprimer la méthode privée `denyIfNotDoctor()`.

## Étape 5 — Corriger l'IDOR sur les documents patients

Fichier : `Backend/MediAssist/app/Http/Controllers/PatientDocumentController.php`.

Dans `download($patientId, $documentId)` (ligne 73) et `destroy($patientId, $documentId)` (ligne 95), remplacer :
```php
$document = PatientDocument::findOrFail($documentId);
```
par :
```php
$document = PatientDocument::where('ID_patient', $patientId)->findOrFail($documentId);
```
Cela garantit que le `documentId` doit réellement appartenir au `patientId` de l'URL, sinon 404.

(Note : `CertificateController::show/destroy` n'a pas d'équivalent à corriger — il n'y a pas de segment `{patientId}` dans ses routes pour croiser, et l'étape 3 ferme déjà l'accès non authentifié, seule vraie faille identifiée là.)

## Vérification / tests

1. `php artisan route:list` pour confirmer que chaque route listée à l'étape 3 porte bien `auth:sanctum` (et `role:admin` pour l'étape 4), sans doublon sur les groupes déjà protégés.
2. Sans token : `curl` sur chaque route touchée à l'étape 3 → attendu `401`.
3. Avec un token non-admin (doctor/nurse/receptionist) : `curl` sur les routes de l'étape 4 → attendu `403` JSON avec le message défini dans `EnsureRole`.
4. Avec un token admin : toutes les routes doivent continuer à répondre normalement (200).
5. Test IDOR : uploader un document sur le patient A, tenter `GET /patients/{B}/documents/{document_de_A}/download` avec un token valide → attendu `404`.
6. Passage manuel dans l'UI Frontend connecté en `admin`, puis en `doctor`/`nurse`/`receptionist` : rendez-vous, liste/détail patients, upload/téléchargement/suppression de documents, médicaments/stock/analyses, calendrier des jours fermés, page paramètres/utilisateurs — vérifier qu'aucun écran ne casse silencieusement (401 inattendu) et que les écrans admin-only affichent bien un 403 pour les autres rôles.
7. Test mobile : flux de scan CIN (`extract-cin`) sur un build réel, car le token pourrait être expiré/absent dans des cas où ça passait avant silencieusement.
