# Sécurité — OWASP A04 : Insecure Design (et finitions A01)

## 1. Contexte

OWASP Top 10 2021 **A04 — Insecure Design** couvre les défaillances structurelles : autorisations manquantes sur des actions sensibles, absence de limitation de fréquence par conception, et modèles de données trop permissifs (mass assignment). Une cartographie complète des documents `docs/SECURITE-*.md` existants a montré que A04 et A08 étaient les deux seules lettres du Top 10 jamais traitées ; ce round ferme A04.

En parallèle, une vérification ciblée du round A01 (déjà fermé) contre 4 points précis soulevés par l'utilisateur — usage de Policies/Gates Laravel, IDOR par changement d'ID, directory listing, Next.js comme seule barrière — a confirmé que tout était déjà couvert ou relevait d'un choix de conception délibéré et documenté. Deux finitions mineures ont été ajoutées (§3.1).

## 2. Ce qui était déjà correct

- Le contrôle d'accès par rôle/permission (`EnsureRole`/`EnsurePermission`, round A01) protège déjà la majorité des ressources sensibles (patients, médicaments, stock, analyses, paramètres, utilisateurs).
- Rate limiting déjà en place sur `/login` (round C7) et la génération de résumé IA (patient-summary-ai), avec journalisation des dépassements (`security.rate_limited`, round C9) — le patron réutilisé pour ce round.
- Mass assignment : `SettingsController::createUser`/`register` validaient déjà `role` via une liste blanche stricte (`in:admin,doctor,nurse,receptionist`) avant tout `create()` — aucune exploitation possible aujourd'hui, seulement un risque latent pour du code futur.
- `MedicamentReferenceController::import` limite déjà `ref_ids` à 500 par appel (validation).
- Les uploads (documents patient, extraction CIN) ont déjà un plafond de taille (`max:10240`, 10MB).
- Pagination : toutes les listes consultées ont un plafond, en dur ou borné par `min(max, 100)` — aucun endpoint ne permet une taille de page illimitée.

**Pourquoi pas `spatie/laravel-permission` ni des Policies Laravel formelles ?** Une checklist de sécurité générique recommande ce package et des classes `Policy` par modèle sensible. Ce projet a délibérément choisi le middleware maison `EnsureRole`/`EnsurePermission` (round A01) : le modèle de permissions est **global par utilisateur** (un ensemble de permissions nommées, ex. `patients`, `medicaments`), pas **par ressource** (pas de "cet utilisateur peut modifier CE patient précis"). Spatie et les Policies Laravel excellent pour des règles d'autorisation par-instance (ownership, hiérarchies de rôles complexes) — un besoin que ce cabinet unique n'a pas (voir §4 : le modèle métier assume que tout le personnel autorisé voit tous les dossiers). Ajouter Spatie/Policies ici ajouterait une dépendance et une couche d'indirection sans bénéfice fonctionnel pour ce périmètre.

## 3. Correctifs apportés

### 3.1 Finitions A01

`nginx/default.conf` — **avant** :
```nginx
server {
    listen 80;
    server_name localhost;

    root /var/www/public;
    index index.php index.html;

    client_max_body_size 12M;

    location / {
        try_files $uri $uri/ /index.php?$query_string;
    }

    location ~ \.php$ {
        fastcgi_pass backend:9000;
        fastcgi_index index.php;
        fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
        include fastcgi_params;
    }
}
```

**après** :
```nginx
server {
    listen 80;
    server_name localhost;

    root /var/www/public;
    index index.php index.html;

    # OWASP A01 defense-in-depth: explicit even though nginx already
    # defaults to this — documents the intent instead of relying on silence.
    autoindex off;

    client_max_body_size 12M;

    location / {
        try_files $uri $uri/ /index.php?$query_string;
    }

    location ~ \.php$ {
        fastcgi_pass backend:9000;
        fastcgi_index index.php;
        fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
        include fastcgi_params;
    }

    # OWASP A01 defense-in-depth: never serve dotfiles (.env, .git, etc.)
    # even though none live under public/ today — protects against a
    # future misconfiguration that puts one there.
    location ~ /\. {
        deny all;
    }
}
```

`docs/SECURITE-A01-BROKEN-ACCESS-CONTROL.md`, section 8, nouvelle puce :
> Pas de Policy/Gate Laravel formelles : le contrôle d'accès est volontairement centralisé dans les middlewares `EnsureRole`/`EnsurePermission` plutôt que dans des classes `Policy`/`Gate` Laravel — décision cohérente avec un modèle de rôles/permissions simple et global, vérifiée à nouveau (round A04) contre une demande explicite de confirmation.

**Vérifié** : `php -l` et relecture manuelle (aucun binaire `nginx` disponible dans cet environnement de développement pour un `nginx -t` en conditions réelles — syntaxe standard, sans conflit avec les blocs existants).

### 3.2 Restreindre l'accès aux sauvegardes

`/api/backup/*` (export, restauration, suppression, historique) ne protégeait rien au-delà de l'authentification — n'importe quel rôle (infirmier, réceptionniste) pouvait exporter ou restaurer toute la base.

`Backend/MediAssist/routes/api.php` — **avant** :
```php
Route::prefix('backup')->middleware('auth:sanctum')->group(function () {
```

**après** :
```php
// OWASP A04: was auth:sanctum only — any authenticated staff member (nurse,
// receptionist) could export/restore/delete a full database backup.
Route::prefix('backup')->middleware(['auth:sanctum', 'role:admin', 'throttle:backup-ops'])->group(function () {
```

**Vérifié en conditions réelles** : `GET /api/backup/list` avec un token infirmier → `403` ; avec un token admin → comportement inchangé.

### 3.3 Restreindre les actions financières de rendez-vous

`update-price`, `update-credit`, `toggle-free-consultation` (celle-ci remet le paiement à zéro) n'avaient aucune permission spécifique — tout rôle authentifié pouvait fixer un prix arbitraire ou annuler un paiement dû.

`Backend/MediAssist/routes/api.php` — **avant** :
```php
Route::post('/toggle-free-consultation', [AppointmentController::class, 'toggleFreeConsultation']);
Route::put('/{id}/details', [AppointmentController::class, 'editAppointmentDetails']);
Route::get('/{id}/last-info', [AppointmentController::class, 'getLastAppointmentInfo']);
Route::post('/update-price', [AppointmentController::class, 'updatePrice']);
Route::post('/update-credit', [AppointmentController::class, 'updateCredit']);
```

**après** :
```php
// OWASP A04: financial actions were auth:sanctum only — any staff role
// (incl. receptionist) could set an arbitrary price or zero out a due
// payment. Restricted to the roles who actually decide pricing;
// update-status stays open to all staff (queue management).
Route::post('/toggle-free-consultation', [AppointmentController::class, 'toggleFreeConsultation'])->middleware('role:admin,doctor');
Route::put('/{id}/details', [AppointmentController::class, 'editAppointmentDetails']);
Route::get('/{id}/last-info', [AppointmentController::class, 'getLastAppointmentInfo']);
Route::post('/update-price', [AppointmentController::class, 'updatePrice'])->middleware('role:admin,doctor');
Route::post('/update-credit', [AppointmentController::class, 'updateCredit'])->middleware('role:admin,doctor');
```

`EnsureRole` acceptait déjà plusieurs rôles (`string ...$roles`) — aucune modification du middleware nécessaire.

**Vérifié en conditions réelles** : `POST /appointments/update-price` avec un token infirmier → `403` ; avec un token médecin → `200`.

### 3.4 Rate limiting par conception

Seuls `/login` et la génération de résumé IA étaient limités en fréquence. 13 routes sensibles/coûteuses ne l'étaient pas : création de compte, changement de mot de passe/profil, déconnexion globale, extraction OCR, upload de documents, upload d'images de fond, import de médicaments, sauvegardes, actualités.

`Backend/MediAssist/app/Providers/AppServiceProvider.php::boot` — ajout de 5 limiteurs nommés, sur le modèle des limiteurs `login`/`patient-summary` existants :
```php
// OWASP A04: rate limiting by design — these were previously unthrottled
// entirely (account creation, password changes, heavy proxied uploads,
// bulk imports, backup exports, the public news aggregator). Grouped by
// cost/sensitivity rather than one limiter per route.
RateLimiter::for('account-security', function (Request $request) {
    return Limit::perMinute(10)
        ->by($request->user()?->id ?? $request->ip())
        ->response(function (Request $request, array $headers) {
            ActivityLogger::log(
                'security.rate_limited',
                'Limite d\'actions de compte dépassée sur ' . $request->path()
            );
            return response()->json(['message' => 'Too many requests.'], 429, $headers);
        });
});

RateLimiter::for('heavy-upload', function (Request $request) {
    return Limit::perMinute(20)->by($request->user()?->id ?? $request->ip());
});

RateLimiter::for('bulk-import', function (Request $request) {
    return Limit::perMinute(10)->by($request->user()?->id ?? $request->ip());
});

RateLimiter::for('backup-ops', function (Request $request) {
    return Limit::perMinute(5)
        ->by($request->user()?->id ?? $request->ip())
        ->response(function (Request $request, array $headers) {
            ActivityLogger::log('security.rate_limited', 'Limite d\'opérations de sauvegarde dépassée');
            return response()->json(['message' => 'Too many requests.'], 429, $headers);
        });
});

// Unauthenticated route (public reference data, see A01 §8) — keyed by IP
// only, protects the 8 external sources it aggregates from ?refresh=true.
RateLimiter::for('news-feed', function (Request $request) {
    return Limit::perMinute(10)->by($request->ip());
});
```

Appliqués dans `routes/api.php` :
- `account-security` : `POST /users`, `PUT /users/{id}`, `PUT /user/profile`, `POST /logout-all`.
- `heavy-upload` : `POST /extract-cin`, `POST /patients/{patientId}/documents`, les 4 routes `upload-*-background`.
- `bulk-import` : `POST /medicaments/reference/import`.
- `backup-ops` : tout le groupe `backup` (déjà montré en §3.2).
- `news-feed` : `GET /news`.

`/register` n'est routé nulle part (code mort, déjà noté en C7) — aucune action nécessaire.

**Vérifié en conditions réelles** : 11 appels rapides à `PUT /api/user/profile` avec le même token → les 10 premiers `200`, le 11ᵉ `429`, avec une nouvelle entrée `activity_logs` :
```json
{"action":"security.rate_limited","description":"Limite d'actions de compte dépassée sur api/user/profile","user_id":14,"ip_address":"127.0.0.1"}
```

### 3.5 Retirer `role`/`permissions` de `User::$fillable`

`User::$fillable` incluait `role` et `permissions`. Aucun `User::create($request->all())` n'existe aujourd'hui, mais un futur développeur qui écrirait ce raccourci créerait instantanément une faille d'escalade de privilège.

`Backend/MediAssist/app/Models/User.php` — **avant** :
```php
protected $fillable = [
    'name', 'email', 'password', 'role', 'permissions',
    'phone', 'address', 'specialization', 'bio', 'license', 'experience', 'education', 'avatar',
    'google_id', 'google_access_token', 'google_refresh_token', 'google_token_expires_at',
];
```

**après** :
```php
protected $fillable = [
    'name', 'email', 'password',
    // 'role' et 'permissions' volontairement absents (OWASP A04) : un futur
    // `User::create($request->all())` ne doit jamais pouvoir escalader un
    // privilège par erreur. Les deux seuls points d'écriture légitimes
    // (SettingsController::createUser/updateUser) assignent ces champs
    // explicitement, propriété par propriété.
    'phone', 'address', 'specialization', 'bio', 'license', 'experience', 'education', 'avatar',
    'google_id', 'google_access_token', 'google_refresh_token', 'google_token_expires_at',
];
```

`Backend/MediAssist/app/Http/Controllers/SettingsController.php::createUser` (seul point d'écriture réellement impacté — `updateUser`/`updateUserPermissions` assignaient déjà la propriété directement) — **avant** :
```php
$user = User::create([
    'name' => $request->name,
    'email' => $request->email,
    'password' => Hash::make($request->password),
    'role' => $request->role,
]);
```

**après** :
```php
// 'role' n'est plus dans $fillable (OWASP A04) — assigné
// explicitement après création, jamais via mass assignment.
$user = User::create([
    'name' => $request->name,
    'email' => $request->email,
    'password' => Hash::make($request->password),
]);
$user->role = $request->role;
$user->save();
```

**Régression détectée et corrigée en cours de route.** Ce changement a immédiatement fait échouer 9 tests supplémentaires (70/80 au lieu de 79/80) : 3 fichiers de test et 1 seeder mass-assignaient `role`/`permissions` de la même façon que l'ancien code de production. Corrigés selon le même patron (assignation explicite après `create()`) :
- `tests/Feature/PatientSummaryControllerTest.php::makeUser`
- `tests/Feature/PatientSummaryServiceTest.php::makeUser`
- `tests/Unit/Models/PatientSummaryTest.php::makeUser`
- `database/seeders/DemoDataSeeder.php::ensureDoctor`

**Vérifié en conditions réelles** : création d'un utilisateur nurse/doctor via `tinker` avec assignation explicite → `role`/`permissions` correctement enregistrés et lisibles ; `php artisan test` repassé de 70/80 à 79/80 après les 4 corrections (seul échec restant : `ExampleTest`, préexistant, sans rapport).

## 4. Hors périmètre (décidé explicitement, documenté comme dette)

- **Redis comme cache store du rate limiter.** `CACHE_DRIVER=file` alors qu'un service `redis` existe déjà dans `docker-compose.yml` (image `redis:8.8-alpine`) mais n'est jamais branché. Fonctionne correctement en instance unique (le cas actuel) ; deviendrait *per-instance* plutôt que global avec plusieurs workers/replicas. Non applicable dans ce round : aucun Redis joignable dans cet environnement de développement (pas de Docker) pour tester le changement en conditions réelles. Configuration exacte pour un futur déploiement : `CACHE_STORE=redis`, `REDIS_CLIENT=predis` (déjà une dépendance Composer), `REDIS_HOST=redis` sur le service `backend` de `docker-compose.yml`.
- **Machine à états sur `AppointmentController::updateStatus`.** Envisagé (empêcher de passer directement à "Terminé" sans passer par "En consultation"), puis écarté : le personnel soignant a des raisons légitimes de sauter des étapes (acte enregistré a posteriori), et un changement de workflow sans connaissance métier précise risquerait de casser un usage réel.
- **`permission:appointments` manquant sur tout le groupe `appointments`.** Contrairement à `patients`/`medicaments`/`stock`/`analyses`, ce groupe n'a aucune permission dédiée (seulement `auth:sanctum`) — potentiellement intentionnel (planning partagé par tout le personnel). Question d'architecture d'accès plus large, relevant plutôt d'A01 (déjà fermé) qu'A04.

## 5. Vérifications effectuées

| Contrôle | Résultat |
|---|---|
| `php -l` sur tous les fichiers PHP modifiés | ✅ |
| `GET /api/backup/list` avec token infirmier | ✅ `403` |
| `GET /api/backup/list` avec token admin | ✅ inchangé |
| `POST /appointments/update-price` avec token infirmier | ✅ `403` |
| `POST /appointments/update-price` avec token médecin | ✅ `200` |
| 11 appels rapides à `PUT /api/user/profile` (même token) | ✅ 10× `200`, 11ᵉ `429` + `security.rate_limited` loggé |
| Création d'utilisateur avec `role`/`permissions` assignés explicitement | ✅ enregistrés correctement |
| `php artisan test` (suite complète) | ✅ 79/80 (1 échec préexistant, sans rapport) — régression de 9 tests détectée et corrigée en cours de route (voir §3.5) |
