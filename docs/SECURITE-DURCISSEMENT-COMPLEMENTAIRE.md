# Sécurité — Durcissement complémentaire : uploads, TLS, garde-fous admin

## 1. Contexte

L'utilisateur a fourni une checklist de sécurité générique Laravel/Next.js (11 priorités, structurée autour de l'OWASP Top 10 2021). Trois audits parallèles ont confronté cette checklist à l'état réel de MediAssist, déjà durci par les rounds précédents (A01, A04, C2, C3, C5-C10), pour identifier ce qui restait réellement à faire — sans redécrire ce qui l'était déjà.

## 2. Ce qui était déjà correct

- **Contrôle d'accès** (A01/A04), **injection** (C3), **configuration par défaut** (C5), **dépendances** (C6), **authentification/rate limiting login** (C7), **en-têtes navigateur/CSP** (C8), **journalisation** (C9), **SSRF** (C10), **chiffrement au repos** (C2) : tous confirmés sans régression.
- **CSRF** : confirmé non applicable — l'API est 100% Bearer-token via Sanctum (`bootstrap/app.php` : `Sanctum\EnsureFrontendRequestsAreStateful` n'est jamais ajouté au groupe `api`, `redirectGuestsTo` retourne `null`), aucune route session-cookie n'existe dans `routes/web.php` en dehors du callback OAuth Google.
- **Formulaires publics/CAPTCHA** : aucun formulaire public légitime trouvé. Le seul endpoint public en écriture, `POST /api/setup/create-admin`, est une fenêtre unique (`User::count() > 0` renvoie `403` définitivement après le premier compte) — un rate limiting suffit, pas de CAPTCHA nécessaire.
- **Modèle d'accès horizontal sur les rendez-vous** : reconfirmé comme choix métier délibéré (cabinet unique, dossiers partagés par tout le personnel autorisé), pas un oubli.
- **`PatientDocumentController::download`/`destroy`** : le scoping par `ID_patient` (fix A01) est toujours en place, pas de régression.

## 3. Correctifs apportés

### 3.1 Validation du contenu réel des fichiers uploadés (magic bytes)

Aucun des 6 points d'upload ne vérifiait le contenu réel du fichier — seule l'extension/le MIME déclaré (`mimes:`, `image`) était contrôlé. `PatientDocumentController::store` n'avait même aucune restriction de type : n'importe quel fichier était accepté.

Nouvelle classe `Backend/MediAssist/app/Support/UploadedFileGuard.php` :
```php
<?php

namespace App\Support;

use Illuminate\Http\UploadedFile;
use Illuminate\Validation\ValidationException;

class UploadedFileGuard
{
    /**
     * Vérifie le CONTENU réel du fichier (magic bytes via finfo), pas
     * seulement son extension/MIME déclaré — OWASP: un fichier peut mentir
     * sur son type via son nom ou l'en-tête Content-Type envoyé par le
     * client, jamais sur les octets qu'il contient réellement.
     */
    public static function assertRealMimeIn(UploadedFile $file, array $allowedMimes): void
    {
        $finfo = finfo_open(FILEINFO_MIME_TYPE);
        $realMime = finfo_file($finfo, $file->getRealPath());
        finfo_close($finfo);

        if (!in_array($realMime, $allowedMimes, true)) {
            throw ValidationException::withMessages([
                'file' => ["Le contenu du fichier ne correspond pas à un type autorisé (détecté : {$realMime})."],
            ]);
        }
    }
}
```

`Backend/MediAssist/app/Http/Controllers/PatientDocumentController.php::store` — **avant** :
```php
$request->validate([
    'file' => 'required|file|max:10240', // 10MB max
    'document_type' => 'nullable|string',
]);

$file = $request->file('file');
$originalName = $file->getClientOriginalName();
```
**après** :
```php
// OWASP: n'existait pas — n'importe quel type de fichier était
// accepté. 'mimes:' seul reste basé sur l'extension déclarée ;
// UploadedFileGuard::assertRealMimeIn() vérifie le contenu réel
// (magic bytes) juste après.
$request->validate([
    'file' => 'required|file|mimes:pdf,jpg,jpeg,png,webp|max:10240', // 10MB max
    'document_type' => 'nullable|string',
]);

$file = $request->file('file');
UploadedFileGuard::assertRealMimeIn($file, [
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
]);
$originalName = $file->getClientOriginalName();
```
(Le `catch (\Exception $e)` générique de cette méthode aurait transformé une `ValidationException` en `500` — un nouveau `catch (ValidationException $e)` placé avant renvoie désormais correctement un `422`, corrigeant au passage un bug préexistant sur la validation Laravel elle-même.)

`Backend/MediAssist/app/Http/Controllers/CinExtractionController.php::extract` — ajout après la règle `image` existante :
```php
$file = $request->file('file');
// OWASP: la règle 'image' ne vérifie que l'extension/le MIME
// déclaré — assertRealMimeIn() vérifie le contenu réel (magic
// bytes) avant de le transmettre au microservice OCR.
UploadedFileGuard::assertRealMimeIn($file, ['image/jpeg', 'image/png', 'image/webp']);
```

`Backend/MediAssist/app/Http/Controllers/SettingsController.php` — même ajout dans les 4 méthodes `upload*Background` (ordonnance, facture, analyse, certificate), juste après `$file = $request->file('background');` :
```php
\App\Support\UploadedFileGuard::assertRealMimeIn($file, [
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
]);
```

**Vérifié en conditions réelles** :
- Test unitaire direct sur `UploadedFileGuard` (via `tinker`) : un fichier texte renommé `.jpg` → détecté `text/plain`, rejeté ; un vrai JPEG → détecté `image/jpeg`, accepté.
- `POST /api/patients/1/documents` avec le fichier texte renommé `.jpg` → `422` (intercepté en amont par la règle `mimes:` de Laravel elle-même, qui utilise déjà une détection basée sur le contenu réel via le guesser de Symfony — `UploadedFileGuard` agit en défense supplémentaire, garantie indépendante du comportement interne de Laravel).
- `POST /api/patients/1/documents` avec un vrai JPEG → `200`, document créé normalement.
- `POST /api/extract-cin` avec le fichier texte renommé `.jpg` → `422` (rejeté par la règle `image` avant même d'atteindre `UploadedFileGuard`).

### 3.2 Configurer `TrustProxies`

Sans configuration, `$request->isSecure()` ne détecte jamais le HTTPS derrière un reverse proxy — le HSTS conditionnel du round C8 ne se serait jamais activé en production.

`Backend/MediAssist/bootstrap/app.php` — **avant** :
```php
$middleware->redirectGuestsTo(fn () => null);

$middleware->append(\App\Http\Middleware\SecurityHeaders::class);
```
**après** :
```php
$middleware->redirectGuestsTo(fn () => null);

// OWASP: without this, $request->isSecure() never detects HTTPS
// behind a reverse proxy (nginx terminates TLS, Laravel only ever
// sees plain HTTP internally) — the conditional HSTS header in
// SecurityHeaders (round C8) would never actually fire in
// production. '*' is safe here: nginx is this container's only
// network entry point, never directly reachable by an external
// client.
$middleware->trustProxies(at: '*');

$middleware->append(\App\Http\Middleware\SecurityHeaders::class);
```

**Vérifié en conditions réelles** :
- `curl http://127.0.0.1:8000/api/user` (sans en-tête) → pas de `Strict-Transport-Security`.
- `curl -H "X-Forwarded-Proto: https" http://127.0.0.1:8000/api/user` → `Strict-Transport-Security: max-age=31536000; includeSubDomains` présent.

### 3.3 Garde-fou anti-auto-verrouillage admin

`SettingsController::updateUser`/`deleteUser` (protégés par `role:admin`) permettaient à un admin de supprimer son propre compte, de se retirer son propre rôle admin, ou de cibler le dernier admin restant, sans aucune vérification.

`Backend/MediAssist/app/Http/Controllers/SettingsController.php::updateUser` — ajout après la validation :
```php
// OWASP A04: prevent an admin from locking the practice out of
// its own admin account — either by demoting themselves, or by
// demoting the last remaining admin.
if ($request->has('role') && $request->role !== 'admin' && $user->role === 'admin') {
    if ((int) $id === (int) auth()->id()) {
        return response()->json([
            'success' => false,
            'message' => 'Vous ne pouvez pas retirer votre propre rôle administrateur.',
        ], 422);
    }
    if (User::where('role', 'admin')->count() <= 1) {
        return response()->json([
            'success' => false,
            'message' => 'Impossible de retirer le rôle du dernier administrateur.',
        ], 422);
    }
}
```

`::deleteUser` — ajout au début :
```php
// OWASP A04: prevent an admin from deleting their own account,
// or the last remaining admin account.
if ((int) $id === (int) auth()->id()) {
    return response()->json([
        'success' => false,
        'message' => 'Vous ne pouvez pas supprimer votre propre compte.',
    ], 422);
}
if ($user->role === 'admin' && User::where('role', 'admin')->count() <= 1) {
    return response()->json([
        'success' => false,
        'message' => 'Impossible de supprimer le dernier administrateur.',
    ], 422);
}
```

**Vérifié en conditions réelles** : un admin tentant de se supprimer lui-même → `422` (« Vous ne pouvez pas supprimer votre propre compte. ») ; le même admin tentant de se retirer son propre rôle → `422` (« Vous ne pouvez pas retirer votre propre rôle administrateur. »).

*Note technique* : le cas « suppression du dernier admin par un tiers » n'est atteignable qu'en théorie via l'API actuelle — la route exige déjà `role:admin` pour être appelée, donc si un seul admin existe, seul cet admin peut légitimement l'atteindre, ce qui retombe systématiquement sur le cas d'auto-suppression déjà vérifié. Le garde-fou `count() <= 1` reste en place en défense supplémentaire (changement futur des règles d'accès, appels concurrents).

### 3.4 Rate limiting sur `create-admin`

`Backend/MediAssist/routes/api.php` — **avant** :
```php
Route::post('/setup/create-admin', [SetupController::class, 'createAdmin']);
```
**après** :
```php
Route::post('/setup/create-admin', [SetupController::class, 'createAdmin'])->middleware('throttle:account-security');
```
(Réutilise le limiteur `account-security` créé au round A04.)

### 3.5 Documentation du choix architectural (Spatie/Policies)

Paragraphe ajouté dans `docs/SECURITE-A04-CONCEPTION-SECURISEE.md`, section 2, expliquant que le modèle de permissions de ce projet est **global par utilisateur** (pas par ressource), ce qui rend `spatie/laravel-permission` et les Policies Laravel formelles superflues pour ce périmètre — une dépendance et une couche d'indirection sans bénéfice fonctionnel supplémentaire ici.

## 4. Hors périmètre (décidé explicitement, documenté comme dette)

- **MFA.** Reporté — décision C7 reconfirmée sans changement.
- **Migration du stockage de token vers un cookie httpOnly + rotation de refresh token.** Reporté — décision C7 reconfirmée : chantier d'architecture disproportionné pour ce round, surface XSS déjà réduite par C3 (validation des entrées) et C8 (CSP).
- **CAPTCHA.** Aucun formulaire public ne le justifie ; `create-admin` traité par rate limiting à la place.
- **Garde-fou sur `updateUserPermissions`.** Non ajouté : modifier les permissions (pas le rôle) ne retire pas l'accès aux routes `role:admin`, donc pas de risque d'auto-verrouillage sur ce point précis.

## 5. Vérifications effectuées

| Contrôle | Résultat |
|---|---|
| `php -l` sur tous les fichiers modifiés/créés | ✅ |
| `UploadedFileGuard` : fichier texte renommé `.jpg` → rejeté (`text/plain` détecté) | ✅ |
| `UploadedFileGuard` : vrai JPEG → accepté | ✅ |
| `POST /api/patients/1/documents` avec fichier illégitime/légitime | ✅ `422`/`200` |
| `POST /api/extract-cin` avec fichier illégitime | ✅ `422` |
| HSTS absent sans `X-Forwarded-Proto`, présent avec | ✅ |
| Admin auto-suppression / auto-démission | ✅ `422` dans les deux cas |
| `php artisan test` (suite complète) | ✅ 79/80 (1 échec préexistant, sans rapport) |
