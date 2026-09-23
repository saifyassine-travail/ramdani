# Sécurité — OWASP C7 : Identités numériques sécurisées

## 1. Contexte

OWASP Proactive Control C7 s'appuie sur la NIST SP 800-63B pour l'identité numérique, l'authentification et la gestion de session : exigences de mots de passe (longueur plutôt que complexité, vérification contre les mots de passe compromis), récupération de compte sécurisée, authentification multifacteur pour les données sensibles, et gestion de session côté serveur avec possibilité de révocation. Il prévient OWASP Top 10 2021 **A07 — Échecs d'identification et d'authentification**.

Deux audits parallèles (backend Laravel + frontend/mobile) ont confronté MediAssist à ce contrôle.

## 2. Ce qui était déjà correct

- Le mot de passe est vérifié via `Auth::attempt()` (backend), qui s'appuie sur `Hash::check()` — bcrypt, jamais de comparaison en clair.
- **Aucune règle de complexité imposée** (majuscule/chiffre/symbole) — c'est justement ce que recommande la NIST d'éviter, puisque ces règles poussent vers des mots de passe prévisibles.
- Le token Sanctum est envoyé uniquement en en-tête `Authorization: Bearer`, jamais en cookie — CSRF n'est donc pas applicable à cette architecture.
- Le mobile natif (iOS/Android) stocke déjà le token via `expo-secure-store`, la bonne pratique (seul le repli web d'Expo dev utilise `localStorage`, un cas mineur).
- La déconnexion frontend appelle bien le endpoint serveur avant de nettoyer le stockage local — pas une simple purge côté client.
- Un intercepteur global 401 existe déjà côté frontend (`Frontend/lib/api.ts`) : token expiré → redirection propre vers `/login`.

## 3. Correctifs apportés

### 3.1 Minimum de mot de passe relevé à 8 caractères + vérification contre les mots de passe compromis

Le minimum était de **6 caractères partout**, en dessous du seuil recommandé par la NIST (8 caractères sans MFA), et rien ne bloquait un mot de passe déjà connu comme compromis.

`Backend/MediAssist/app/Http/Controllers/AuthController.php::register` — **avant** :
```php
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use App\Models\User;
...
$validated = $request->validate([
    'name' => 'required|string|max:255',
    'email' => 'required|string|email|unique:users',
    'password' => 'required|string|min:6|confirmed',
]);
```
**après** :
```php
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rules\Password;
use App\Models\User;
...
$validated = $request->validate([
    'name' => 'required|string|max:255',
    'email' => 'required|string|email|unique:users',
    'password' => ['required', 'string', 'confirmed', Password::min(8)->uncompromised()],
]);
```

Même correctif appliqué à `Backend/MediAssist/app/Http/Controllers/SetupController.php::createAdmin` (création du tout premier compte admin).

`Backend/MediAssist/app/Http/Controllers/SettingsController.php::createUser` — **avant** :
```php
'password' => 'required|string|min:6',
```
**après** :
```php
'password' => ['required', 'string', Password::min(8)->uncompromised()],
```

`SettingsController::updateUser` — **avant** :
```php
'password' => 'sometimes|string|min:6'
```
**après** :
```php
'password' => ['sometimes', 'string', Password::min(8)->uncompromised()]
```

`Password::uncompromised()` interroge l'API « k-Anonymity » de Have I Been Pwned : seul un **préfixe de 5 caractères** du hash SHA-1 du mot de passe est transmis, jamais le mot de passe lui-même — le service renvoie une liste de suffixes de hash connus pour ce préfixe, comparée localement.

**Vérifié en conditions réelles** (backend démarré, appels `curl` réels) :
- Mot de passe de 6 caractères → `422`, message *"The password field must be at least 8 characters."*
- Mot de passe de 11 caractères mais connu compromis (`password123`) → `422`, message *"The given password has appeared in a data leak. Please choose a different password."*
- Mot de passe de 12 caractères non compromis (`Xk9$mQr7vLp2`) → `200`, utilisateur créé.

### 3.2 Endpoint « déconnexion de tous les appareils »

`AuthController::logout` ne révoquait que le token de la session courante — un utilisateur n'avait aucun moyen de couper l'accès à un appareil perdu ou volé sans passer par un administrateur.

`Backend/MediAssist/app/Http/Controllers/AuthController.php` — nouvelle méthode ajoutée juste après `logout()` :
```php
public function logoutAll(Request $request)
{
    $user = $request->user();
    $count = $user->tokens()->count();
    $user->tokens()->delete();
    ActivityLogger::log('auth.logout_all', "Déconnexion de tous les appareils de {$user->name} ({$count} session(s))", $user, $user);
    return response()->json(['message' => 'Déconnecté de tous les appareils']);
}
```

Route dans `Backend/MediAssist/routes/api.php` :
```php
Route::post('/logout-all', [AuthController::class, 'logoutAll'])->middleware('auth:sanctum');
```

Exposé côté frontend dans `Frontend/lib/auth-api.ts` (nouvelle méthode `logoutAllDevices()`, patron identique à `logout()`), relayé par le contexte d'authentification `Frontend/components/auth-provider.tsx` (nouvelle fonction `logoutAllDevices` dans `AuthContextType`), et accessible via un bouton dans une nouvelle carte « Sécurité » sur `Frontend/app/profile/page.tsx`, avec confirmation avant l'action :

```tsx
<Card className="mt-6">
  <CardHeader>
    <CardTitle className="text-base flex items-center gap-2">
      <ShieldAlert className="h-4 w-4 text-amber-600" />
      Sécurité
    </CardTitle>
    <CardDescription>Gérez vos sessions actives</CardDescription>
  </CardHeader>
  <CardContent>
    <Button
      variant="outline"
      className="w-full text-red-600 hover:text-red-700 hover:bg-red-50 bg-transparent"
      onClick={handleLogoutAllDevices}
      disabled={loggingOutAll}
    >
      {loggingOutAll ? "Déconnexion..." : "Déconnecter tous les appareils"}
    </Button>
  </CardContent>
</Card>
```

**Vérifié en conditions réelles** : deux tokens actifs simultanément pour un même compte (deux « appareils ») → appel de `/api/logout-all` avec l'un des deux → les **deux** tokens supprimés en base (`0` restant, confirmé via `php artisan tinker`), les deux renvoient ensuite `401`.

### 3.3 Protection anti-bruteforce dédiée à `/login`

Seul le limiteur générique `throttle:api` (60 requêtes/minute, non lié à un compte) s'appliquait — un attaquant pouvait tenter des mots de passe en continu sur un compte ciblé sans blocage spécifique.

`Backend/MediAssist/routes/api.php` — **avant** :
```php
Route::post('/login', [AuthController::class, 'login']);
```
**après** :
```php
Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:login');
```

`Backend/MediAssist/app/Providers/AppServiceProvider.php` — nouveau limiteur nommé, déclaré dans `boot()` à côté des observers d'audit existants :
```php
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
...
public function boot(): void
{
    // Audit trail: log create/update/delete of the core records.
    foreach ([Patient::class, Appointment::class, Medicament::class, Analysis::class, User::class] as $model) {
        $model::observe(ActivityObserver::class);
    }

    // Per-account brute-force guard on /login — keyed on email+IP so a
    // shared clinic IP doesn't get one attacker's lockout applied to
    // everyone else, but a single account can't be hammered either.
    RateLimiter::for('login', function (Request $request) {
        return Limit::perMinute(5)->by($request->input('email') . '|' . $request->ip());
    });
}
```

La clé combine email + IP : un attaquant qui bombarde un compte précis est bloqué après 5 tentatives/minute, sans pénaliser tout le trafic partagé derrière une même adresse (pertinent pour un cabinet médical avec plusieurs postes derrière la même box).

**Vérifié en conditions réelles** : 5 tentatives de connexion avec un mauvais mot de passe sur le même compte → `401` à chaque fois ; la **6ᵉ** → `429 Too Many Requests`. Une tentative immédiate sur un **compte différent** → `401` normal (pas bloquée) — confirme que le throttling est bien par compte et non global.

### 3.4 Petits correctifs

`Frontend/app/login/page.tsx` — ajout des attributs `autoComplete`, absents jusqu'ici, qui dégradaient l'intégration avec les gestionnaires de mots de passe :
```tsx
// avant
<Input id="email" type="email" ... />
<Input id="password" type="password" ... />

// après
<Input id="email" type="email" autoComplete="email" ... />
<Input id="password" type="password" autoComplete="current-password" ... />
```

## 4. Hors périmètre (décidé explicitement, documenté comme dette)

- **Récupération de mot de passe en libre-service.** Aucun flux n'existe (ni route, ni contrôleur, ni notification `ResetPassword`) — le seul chemin aujourd'hui est une réinitialisation manuelle par un administrateur (`SettingsController::updateUser`). La table `password_reset_tokens` existe déjà (migration Laravel par défaut) mais n'est utilisée nulle part. Non implémenté dans ce round : aucune configuration SMTP n'existe dans le projet (`.env`/`.env.example` ne contiennent aucune variable `MAIL_*`), et la construire est un chantier à part entière.
- **Authentification multifacteur (MFA/TOTP).** Aucun mécanisme de second facteur n'existe. Viserait le niveau NIST AAL2 pour les comptes à privilège (rôle admin en priorité). Chantier de plusieurs jours (génération/validation TOTP, QR code d'enrôlement, codes de récupération de secours) — à planifier séparément.
- **Migration du stockage du token vers un cookie httpOnly.** Le token Sanctum reste en `localStorage` côté frontend web (et dans le repli web d'Expo dev côté mobile) — lisible par un script si une XSS existait. Migrer vers un cookie httpOnly changerait l'architecture d'authentification dans toute l'application (le pattern `Authorization: Bearer` est utilisé de façon cohérente dans une dizaine de fichiers `lib/*.ts`), avec des implications CORS (`credentials: 'include'`) et un risque de régression jugé disproportionné par rapport au risque résiduel actuel — déjà réduit par les correctifs XSS du round C3.

## 5. Vérifications effectuées

| Contrôle | Résultat |
|---|---|
| `php -l` sur les 5 fichiers PHP modifiés | ✅ |
| Mot de passe 6 caractères sur `/api/users` | ✅ `422`, message NIST-friendly |
| Mot de passe compromis (`password123`) sur `/api/users` | ✅ `422`, vérification réseau réelle contre la base de fuites |
| Mot de passe valide (12 car., non compromis) | ✅ `200`, utilisateur créé |
| 5 tentatives échouées sur un compte → 6ᵉ tentative | ✅ `429` |
| Tentative simultanée sur un compte différent | ✅ `401` normal (throttle par compte, pas global) |
| Connexion multi-appareils → 2 tokens actifs | ✅ confirmé via `php artisan tinker` |
| `/api/logout-all` avec un des deux tokens | ✅ les 2 tokens supprimés (0 restant), les 2 renvoient ensuite `401` |
| `tsc --noEmit` sur les fichiers frontend modifiés | ✅ aucune erreur nouvelle (3 erreurs préexistantes et sans rapport, sur des icônes SVG sans prop `className`, confirmées hors diff) |
