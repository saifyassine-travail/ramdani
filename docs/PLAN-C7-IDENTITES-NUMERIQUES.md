> Statut : **exécuté**. Toutes les étapes (1 à 4) ont été implémentées et vérifiées en conditions réelles. Le détail de ce qui a été livré, avec le code avant/après complet, se trouve dans [SECURITE-C7-IDENTITES-NUMERIQUES.md](./SECURITE-C7-IDENTITES-NUMERIQUES.md).

# Sécuriser les identités numériques (OWASP C7) sur MediAssist

## Contexte

Deux audits parallèles (backend Laravel + frontend/mobile) ont confronté MediAssist au contrôle proactif OWASP C7 *"Identités numériques sécurisées"* (→ OWASP Top 10 2021 A07 — Échecs d'identification et d'authentification), qui s'appuie sur la NIST SP 800-63B : exigences de mots de passe, stockage sécurisé, récupération de compte, authentification multifacteur, et gestion de session côté serveur.

Ce qui a été trouvé :

1. **Mots de passe faibles et incohérents.** Longueur minimale de **6 caractères** partout (`AuthController::register/login` n'a pas de règle de mot de passe car `login` ne fait que vérifier, mais `register` ligne 19, `SettingsController::createUser` ligne 193, `SettingsController::updateUser` ligne 244, `SetupController` ligne 35 — toutes en `min:6`), en dessous du minimum recommandé par la NIST (8 caractères sans MFA). Aucune vérification contre les mots de passe compromis (pas de `Password::uncompromised()`). Positif : aucune règle de complexité imposée (majuscule/chiffre/symbole) — c'est justement ce que la NIST recommande d'éviter.
2. **Aucune récupération de mot de passe en libre-service.** Ni route, ni contrôleur, ni notification `ResetPassword`. La table `password_reset_tokens` existe (migration Laravel par défaut) mais n'est utilisée nulle part. Le seul chemin de récupération aujourd'hui est une réinitialisation manuelle par un administrateur via `SettingsController::updateUser`.
3. **Aucune authentification multifacteur.** Aucun package TOTP/WebAuthn, aucune route, aucune table dédiée.
4. **Pas de « déconnexion partout ».** `AuthController::logout` (ligne 62) ne supprime que le token courant (`currentAccessToken()->delete()`). Un utilisateur ne peut pas révoquer ses sessions sur d'autres appareils — utile en cas de vol de téléphone ou de session laissée ouverte sur un poste partagé.
5. **Aucune protection anti-bruteforce dédiée à `/login`.** Seul le limiteur générique `throttle:api` (60 req/min, non lié au compte) s'applique — un attaquant peut essayer des mots de passe en continu sur un compte cible sans blocage spécifique.
6. **Point mineur.** `autoComplete="current-password"` absent du champ mot de passe du formulaire de connexion (`Frontend/app/login/page.tsx`) — dégrade l'intégration avec les gestionnaires de mots de passe. Et la route `/register` d'`AuthController` n'est **pas** déclarée dans `routes/api.php` — code mort, mais avec les mêmes règles faibles ; autant les aligner puisqu'il n'y a aucun risque à le faire.

Décisions validées avec l'utilisateur : la récupération de mot de passe par email (nécessiterait une configuration SMTP inexistante dans ce projet) et le MFA (chantier de plusieurs jours à lui seul) sont **documentés comme dette**, pas implémentés. Le stockage du token en `localStorage` (frontend web) est **conservé tel quel** — le migrer vers un cookie httpOnly changerait l'architecture d'authentification dans toute l'app (pattern `Authorization: Bearer` utilisé partout, CORS à revoir) pour un risque résiduel déjà réduit par les correctifs XSS du round C3. Les 6 correctifs ciblés à faible risque sont retenus intégralement, rate limiting inclus.

## Étape 1 — Relever le minimum de mot de passe et bloquer les mots de passe compromis

Fichiers : `Backend/MediAssist/app/Http/Controllers/AuthController.php` (lignes 19 et — pour aligner le code mort — pas de règle de password sur `login`), `SettingsController.php` (lignes 193, 244), `SetupController.php` (ligne 35).

Remplacer chaque `'password' => 'required|string|min:6'` (ou `sometimes|...`) par la règle `Password` de Laravel, qui combine longueur minimale et vérification contre la base de mots de passe compromis (Have I Been Pwned, via l'API `uncompromised()`, sans jamais transmettre le mot de passe en clair — seul un préfixe de hash SHA-1 est envoyé) :

```php
use Illuminate\Validation\Rules\Password;

'password' => ['required', 'string', 'confirmed', Password::min(8)->uncompromised()],
```

(`'confirmed'` uniquement là où un champ `password_confirmation` existe déjà — `register`/`SetupController` ; `SettingsController::createUser/updateUser` n'en ont pas et n'en ont pas besoin.) Pour `updateUser`, la règle reste précédée de `sometimes` puisque le mot de passe y est optionnel.

## Étape 2 — Endpoint « déconnexion partout »

Fichier : `Backend/MediAssist/app/Http/Controllers/AuthController.php`. Nouvelle méthode à côté de `logout()` :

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

Route dans `routes/api.php`, à côté de la ligne 176 (`/logout`) :
```php
Route::post('/logout-all', [AuthController::class, 'logoutAll'])->middleware('auth:sanctum');
```

Exposé côté frontend dans `Frontend/lib/auth-api.ts` (nouvelle fonction `logoutAllDevices()` suivant exactement le patron de la fonction `logout()` existante) et un bouton dans la page profil/paramètres (`Frontend/app/settings/page.tsx` ou `profile/page.tsx` — l'emplacement exact sera confirmé en lisant le fichier au moment de l'implémentation, à côté du bouton de déconnexion existant s'il y en a un dans cette page).

## Étape 3 — Rate limiting dédié sur `/login`

Fichier : `Backend/MediAssist/routes/api.php`, ligne 175. Laravel fournit un throttle nommé par clé personnalisée sans nécessiter de provider séparé :

```php
Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:login');
```

Le limiteur `login` est défini dans `bootstrap/app.php` (aucun `RateLimiter::for` n'existe encore dans ce fichier — Laravel 12 permet de le déclarer directement dans `withMiddleware` ou via un petit `AppServiceProvider::boot()`) :

```php
RateLimiter::for('login', function (Request $request) {
    return Limit::perMinute(5)->by($request->input('email') . '|' . $request->ip());
});
```

Clé combinant email + IP : bloque le bourrage de mots de passe sur un compte précis sans pénaliser tout le trafic partagé derrière une même IP (cabinet médical, plusieurs postes).

## Étape 4 — Petits correctifs

- `Frontend/app/login/page.tsx` : ajouter `autoComplete="current-password"` sur le champ mot de passe (et `autoComplete="email"` sur le champ email s'il ne l'a pas déjà — à vérifier en lisant le fichier).
- `Backend/MediAssist/app/Http/Controllers/AuthController.php::register` : aligner sa règle de mot de passe sur l'étape 1 par cohérence, même si la route n'est pas déclarée (code mort mais présent dans le contrôleur).

## Hors périmètre (décidé explicitement, à documenter comme dette)

- **Récupération de mot de passe en libre-service** — nécessite une configuration SMTP absente du projet ; la table `password_reset_tokens` existe et est prête à être utilisée le jour où ce chantier sera lancé.
- **Authentification multifacteur (MFA/TOTP)** — viserait le niveau NIST AAL2 pour les comptes à privilège (admin) ; chantier multi-jours (TOTP + QR code + codes de récupération de secours), à planifier séparément.
- **Migration du stockage du token vers un cookie httpOnly** — changerait l'architecture d'authentification dans toute l'app (Frontend + Mobile web) ; risque de régression jugé disproportionné par rapport au risque résiduel actuel (déjà réduit par les correctifs XSS de C3).

## Vérification

1. `php -l` sur tous les fichiers PHP modifiés.
2. Test live : création d'un utilisateur via `SettingsController::createUser` avec un mot de passe de 6 caractères → doit échouer en 422 ; avec 8 caractères non compromis → doit réussir ; avec un mot de passe connu comme compromis (ex. `password123`) de 8+ caractères → doit échouer en 422 avec le message NIST-friendly de Laravel.
3. Test live : 6 tentatives de connexion rapides avec un mauvais mot de passe sur le même compte → la 6e doit renvoyer 429 (Too Many Requests) ; une tentative sur un compte email différent immédiatement après doit, elle, passer (clé par compte, pas par IP seule).
4. Test live : connexion sur deux « appareils » (deux `device_name` différents) → deux tokens actifs (vérifiable via `php artisan tinker` sur `$user->tokens`) ; appel de `/api/logout-all` avec l'un des deux tokens → les deux tokens disparaissent, les deux doivent ensuite renvoyer 401.
5. `tsc --noEmit` côté frontend après l'ajout de `logoutAllDevices()` et du bouton associé.
6. Vérifier au navigateur que le remplissage automatique du gestionnaire de mots de passe fonctionne sur la page de connexion après l'ajout de `autoComplete`.

## Documentation

Comme pour A01, C3, C5 et C6 : `docs/SECURITE-C7-IDENTITES-NUMERIQUES.md` (contexte, code avant/après pour chaque étape, et une section dédiée documentant les trois éléments hors périmètre avec leur justification), plus `docs/PLAN-C7-IDENTITES-NUMERIQUES.md` reprenant ce plan marqué "exécuté".
