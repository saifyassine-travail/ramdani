# Sécurité — OWASP A07 : double authentification (TOTP) et correctifs de configuration

## 1. Contexte

OWASP Top 10 2021 **A07 — Identification and Authentication Failures** était le point le plus faible de l'application (65 % dans `RAPPORT-SECURITE-GLOBAL.md`) : mot de passe seul, sans second facteur.

Ce round livre le **second facteur TOTP**, corrige **trois défauts de configuration réels** découverts pendant l'audit, et documente ce qui ne peut pas être fait sans infrastructure (`PREREQUIS-DEPLOIEMENT.md`).

Pourquoi TOTP et pas un code par email : **aucune configuration SMTP n'existe** dans le projet (`config/mail.php` retombe sur le driver `log`, aucune clé `MAIL_*` nulle part). Un code envoyé par email n'irait nulle part. TOTP ne dépend d'aucun service externe.

## 2. Ce qui était déjà correct

- Mots de passe en bcrypt via le cast `hashed`, avec `Password::min(8)->uncompromised()` (vérification contre les fuites connues) sur les 4 points de création/modification — round C7.
- Anti-bruteforce par compte sur `/login` (5/min, clé email+IP) et journalisation des échecs (`security.login_failed`) — rounds C7 et C9.
- Déconnexion de tous les appareils (`/logout-all`) — round C7.
- Sanctum en Bearer token, jamais en cookie — pas de surface CSRF sur l'API.
- `auth:sanctum` accepte nativement **cookie ou en-tête** : c'est ce qui rendra possible, plus tard, un mode double (web en cookie, mobile en Bearer) sans casser l'app mobile.

## 3. Correctifs apportés

### 3.1 L'interrupteur « 2FA » de l'interface ne faisait rien

`user_settings.two_factor_enabled` existait (migration `2026_01_23_125532`), était accepté en écriture par `SettingsController`… et **n'était lu par aucune ligne de code applicatif**. L'interface affichait donc un réglage de sécurité purement décoratif : un praticien pouvait croire son compte protégé alors que rien ne changeait.

`SettingsController::updateUserSettings` — **avant** (liste blanche modifiable) :
```php
'practice_email', 'session_timeout', 'two_factor_enabled', 'custom_measures',
```
**après** :
```php
// 'two_factor_enabled' volontairement RETIRÉ de cette liste
// blanche (OWASP A07) : la double authentification ne
// s'active que par /api/user/two-factor/* après vérification
// d'un code réel. La laisser modifiable ici permettait de
// basculer un réglage de sécurité sans rien prouver.
'practice_email', 'session_timeout', 'custom_measures',
```

`SettingsController::getUserSettings` — **après** (l'état renvoyé est désormais celui qui fait foi) :
```php
// OWASP A07 : l'état réel de la double authentification vit sur
// users.two_factor_confirmed_at, pas dans user_settings. La
// colonne user_settings.two_factor_enabled était un réglage
// décoratif que personne ne lisait — l'UI affichait donc un
// interrupteur de sécurité qui ne faisait rien. On renvoie
// désormais l'état qui fait foi, en lecture seule (il ne se
// change que via /api/user/two-factor/*).
$settings = (array) $settings;
$settings['two_factor_enabled'] = auth()->user()?->hasTwoFactorEnabled() ?? false;
```

### 3.2 Les tokens expiraient en 30 jours, par accident

`config/sanctum.php` lit `env('SANCTUM_TOKEN_EXPIRATION', 43200)` — variable définie **ni dans `.env`, ni dans `.env.example`**. Le défaut de 43200 minutes (**30 jours**) s'appliquait donc silencieusement. Le round C7 documentait « expiration configurée » : c'était inexact, et ce document corrige l'affirmation.

`.env.example` — **après** :
```
# Durée de vie d'un token Sanctum, en minutes. SANS cette ligne, Laravel
# retombe sur le défaut de config/sanctum.php = 43200 min, soit 30 JOURS —
# ce qui était le comportement réel (non voulu) avant ce correctif.
# 720 = 12 h, soit une journée de travail au cabinet.
SANCTUM_TOKEN_EXPIRATION=720
```

`routes/console.php` — Sanctum marque les tokens expirés mais ne les supprime jamais :
```php
// Sanctum marque les tokens expirés (SANCTUM_TOKEN_EXPIRATION) mais ne les
// supprime jamais de la table personal_access_tokens : sans ce nettoyage,
// elle accumule indéfiniment des identifiants périmés.
Schedule::command('sanctum:prune-expired --hours=24')->daily();
```

**Vérifié en conditions réelles** : `config('sanctum.expiration')` renvoie `720` après modification.

### 3.3 Le cache tournait sur la mauvaise couche

`.env` et `.env.example` définissaient `CACHE_DRIVER=file`. Or **Laravel 11+ lit `CACHE_STORE`** (`config/cache.php`) : `CACHE_DRIVER` est une clé morte héritée de Laravel 10. Conséquence vérifiée en conditions réelles : le store actif était **`database`**, pas `file` — chaque vérification de limite de fréquence faisait un aller-retour SQL, et la documentation des rounds C9/A04 (qui parlait du « cache fichier ») était fausse.

```
CACHE_DRIVER (clé morte) = file
CACHE_STORE (clé lue)    = non défini
store actif              = database
```

`.env.example` — **après** :
```
# CACHE_STORE, pas CACHE_DRIVER : depuis Laravel 11, config/cache.php lit
# CACHE_STORE. L'ancienne clé CACHE_DRIVER est morte — elle était présente ici
# et faisait silencieusement retomber l'app sur le store 'database' par défaut.
# En Docker, docker-compose.yml surcharge cette valeur avec 'redis' pour que
# les limiteurs de fréquence soient globaux et non par instance.
CACHE_STORE=database
```

`docker-compose.yml`, service `backend` — Redis était déjà déployé mais jamais branché :
```yaml
      # Rate limiting (OWASP A04) reads the default cache store. On a shared
      # Redis it stays global; on the per-container file/database store it
      # would silently become per-instance as soon as this scales out.
      # Note: CACHE_STORE, not CACHE_DRIVER — the latter is a dead Laravel 10
      # key that Laravel 11+ ignores. phpredis is already built into the image
      # (see Backend/MediAssist/Dockerfile), so no REDIS_CLIENT override.
      CACHE_STORE: redis
      REDIS_HOST: redis
      REDIS_PORT: 6379
```
avec `depends_on: [redis]`.

### 3.4 Second facteur TOTP

Dépendances ajoutées : `pragmarx/google2fa` + `bacon/bacon-qr-code` (`composer audit` : 0 vulnérabilité).

**Migration** — 3 colonnes sur `users`. En `text` et non `string` : les deux premières sont chiffrées au repos et un texte chiffré dépasse largement 255 caractères.
```php
$table->text('two_factor_secret')->nullable();
$table->text('two_factor_recovery_codes')->nullable();
$table->timestamp('two_factor_confirmed_at')->nullable();
```

**`app/Models/User.php`** — casts chiffrés, et surtout `$hidden` :
```php
'two_factor_secret'         => 'encrypted',
'two_factor_recovery_codes' => 'encrypted:array',
'two_factor_confirmed_at'   => 'datetime',
```
```php
// Ne doivent jamais partir dans une réponse JSON : le secret TOTP
// suffit à générer des codes valides, les codes de récupération
// court-circuitent le second facteur. Ils ne sont renvoyés qu'une
// seule fois, explicitement, par TwoFactorController.
'two_factor_secret',
'two_factor_recovery_codes',
```
Volontairement **absentes de `$fillable`**, cohérent avec le durcissement anti-mass-assignment du round A04.

```php
/**
 * Le second facteur n'est actif que si l'enrôlement a été CONFIRMÉ par
 * un premier code valide — un secret généré puis abandonné en cours de
 * route ne doit pas verrouiller le compte.
 */
public function hasTwoFactorEnabled(): bool
{
    return $this->two_factor_confirmed_at !== null;
}
```

**`app/Services/TwoFactorService.php`** (nouveau) centralise la cryptographie : génération du secret, QR code SVG en data-URI, vérification avec une fenêtre de ±30 s (tolère une horloge décalée sans élargir la surface de brute-force, traitée par le rate limiting), génération et consommation des codes de récupération (comparaison en temps constant via `hash_equals`, retrait strict après usage), et gestion du défi de connexion.

Le défi mérite une note de conception :
```php
/**
 * Défi de connexion : l'utilisateur a prouvé son mot de passe mais pas
 * encore son second facteur. On ne lui donne AUCUN token à ce stade —
 * seulement un identifiant opaque, à courte durée de vie, qui référence
 * son compte côté serveur. Le mot de passe n'a donc pas à être renvoyé
 * une seconde fois, et rien d'exploitable ne transite.
 */
```
Le défi est stocké en cache sous `sha256(challenge)` avec un TTL de 300 s, et **effacé dès qu'il est consommé** (usage strictement unique).

**`AuthController::login`** — **avant** :
```php
$user = Auth::user();
// Issue a token scoped to this device, leaving other devices' tokens intact
$token = $user->createToken($request->input('device_name', 'auth-token'))->plainTextToken;
```
**après** :
```php
$user = Auth::user();

// OWASP A07 : mot de passe validé, mais si le second facteur est
// actif on n'émet AUCUN token ici. On renvoie un défi opaque à
// courte durée de vie ; le token n'est délivré qu'après vérification
// du code par TwoFactorController::loginChallenge.
if ($user->hasTwoFactorEnabled()) {
    return response()->json([
        'two_factor_required' => true,
        'challenge' => app(TwoFactorService::class)->startChallenge($user),
    ]);
}

// Issue a token scoped to this device, leaving other devices' tokens intact
$token = $user->createToken($request->input('device_name', 'auth-token'))->plainTextToken;
```

**`app/Http/Controllers/TwoFactorController.php`** (nouveau) : `enroll`, `confirm`, `disable`, `loginChallenge`. Trois décisions de conception explicites :

- **La désactivation exige le mot de passe courant** — sinon un token volé suffirait à retirer la protection qu'il est censé contourner.
- **L'enrôlement non confirmé ne bloque rien** : seul `two_factor_confirmed_at` fait foi, donc un enrôlement abandonné en cours de route ne verrouille jamais le compte.
- **Les codes de récupération sont indispensables** : sans eux, un téléphone perdu rendrait le compte définitivement inaccessible — d'autant plus critique que le round A04 vient d'ajouter les garde-fous « dernier administrateur ». 8 codes à usage unique, affichés une seule fois, et le nombre restant est remonté à l'utilisateur après chaque usage.

**Routes** :
```php
// DOUBLE AUTHENTIFICATION (OWASP A07)
// Deuxième étape de connexion : publique par nécessité (l'utilisateur n'a
// pas encore de token à ce stade), donc throttle serré — un code TOTP ne
// fait que 6 chiffres.
Route::post('/login/two-factor', [TwoFactorController::class, 'loginChallenge'])->middleware('throttle:two-factor');

Route::prefix('user/two-factor')->middleware(['auth:sanctum', 'throttle:account-security'])->controller(TwoFactorController::class)->group(function () {
    Route::post('/enroll', 'enroll');
    Route::post('/confirm', 'confirm');
    Route::delete('/', 'disable');
});
```

**Limiteur dédié** (`AppServiceProvider`) — la clé est le défi, pas l'IP ni le compte :
```php
// OWASP A07 : deuxième étape de connexion. Un TOTP ne fait que 6
// chiffres (10^6 possibilités, et la fenêtre de validation en couvre
// plusieurs) — sans limite stricte, il serait brute-forçable en
// quelques heures. Clé sur le défi lui-même : chaque tentative de
// connexion dispose de son propre quota, un attaquant ne peut pas
// épuiser celui d'un utilisateur légitime.
RateLimiter::for('two-factor', function (Request $request) {
    return Limit::perMinute(5)
        ->by($request->input('challenge') ?: $request->ip())
        ...
```

**Frontend** : nouveau `components/two-factor-setup.tsx` (enrôlement QR → confirmation → affichage unique des codes de secours → désactivation par mot de passe), monté dans la carte « Sécurité » du profil ; étape de saisie du code sur `app/login/page.tsx` ; `loginTwoFactor`/`enrollTwoFactor`/`confirmTwoFactor`/`disableTwoFactor` dans `lib/auth-api.ts` ; `loginTwoFactor` exposé par `components/auth-provider.tsx`.

**Mobile — traité, et non optionnel.** `Mobile/src/api/auth.ts` attendait `{user, token}` en retour de `/login`. Sans traitement du défi, **un praticien activant la 2FA sur le web n'aurait plus pu se connecter depuis l'application mobile**. Trois fichiers adaptés : `src/api/auth.ts` (nouveau `loginTwoFactor`), `src/auth/AuthContext.tsx`, `app/(auth)/login.tsx` (étape de saisie du code).

**Vérifié en conditions réelles** — parcours complet contre le backend démarré :

| Test | Résultat |
|---|---|
| Connexion d'un compte **sans** 2FA (non-régression) | ✅ token émis directement, flux inchangé |
| Enrôlement | ✅ secret + QR renvoyés |
| Confirmation avec un code **invalide** | ✅ rejeté, `security.2fa_failed` journalisé |
| Confirmation avec un code TOTP **valide** | ✅ activée, 8 codes de secours renvoyés |
| Connexion : mot de passe seul | ✅ **aucun token**, `two_factor_required: true` |
| Défi + code invalide | ✅ rejeté |
| Défi + code TOTP valide | ✅ token émis |
| **Rejeu du même défi** | ✅ refusé (usage unique) |
| Connexion par **code de secours** | ✅ token émis, « 7 codes restants » remonté |
| **Réutilisation** du même code de secours | ✅ refusé |
| Brute-force du code (6 tentatives) | ✅ `422 422 422 422 422` puis **`429`** |
| Désactivation avec mauvais mot de passe | ✅ refusée |
| Désactivation avec le bon mot de passe | ✅ effectuée, secret remis à `NULL` |
| Secret TOTP en lecture brute SQL | ✅ `eyJpdiI6...` (chiffré), lisible via Eloquent |

### 3.5 Chiffrement de `patients.notes`

Des 4 champs encore en clair, c'est le seul chiffrable sans régression : il n'était filtré qu'à un seul endroit, dans une clause OR multi-champs, et `searchV2` l'ignorait déjà.

`PatientController::search` — **avant** :
```php
->orWhere('phone_num', 'ILIKE', "%{$term}%")
->orWhere('email', 'ILIKE', "%{$term}%")
->orWhere('notes', 'ILIKE', "%{$term}%");
```
**après** :
```php
->orWhere('phone_num', 'ILIKE', "%{$term}%")
->orWhere('email', 'ILIKE', "%{$term}%");
// 'notes' retiré de la recherche : la colonne est désormais
// chiffrée au repos (cast 'encrypted' sur Patient), donc un
// ILIKE dessus ne renverrait plus jamais rien. C'était le seul
// filtre sur ce champ — searchV2 ne l'a jamais inclus.
```

`Patient::$casts` — ajout, avec la raison du périmètre limité :
```php
// Retiré de la recherche ILIKE (PatientController::search) pour
// pouvoir être chiffré : c'était le seul filtre SQL sur ce champ.
// CIN/guardian_cin/phone_num restent volontairement en clair — la
// recherche par sous-chaîne dessus est conservée (décision produit).
'notes' => 'encrypted',
```
Plus une migration de données chiffrant les lignes existantes (même patron que les 3 migrations du round C2).

**Vérifié en conditions réelles** : `notes` illisible en lecture brute SQL (`eyJpdiI6...`), correcte via Eloquent, et **recherche patient toujours fonctionnelle** sur CIN en sous-chaîne (`term=N47` → 1 résultat).

### 3.6 Chemin d'alerting, prêt mais inactif

`ActivityLogger::log()` écrivait déjà les événements `security.*` dans la base et dans `security.log`. Une troisième écriture vers le canal `slack` a été ajoutée dans ce même bloc :
```php
// Alerting externe (OWASP A09) : inactif tant que
// LOG_SLACK_WEBHOOK_URL est vide — le canal 'slack' lèverait
// une exception sur une URL absente. try/catch DÉDIÉ : un
// webhook injoignable (réseau coupé, URL révoquée) ne doit
// jamais faire échouer l'action auditée ni masquer les deux
// écritures ci-dessus, qui sont la vraie piste d'audit.
if (!empty(config('logging.channels.slack.url'))) {
    try {
        Log::channel('slack')->critical($action, $context);
    } catch (\Throwable $e) {
        Log::warning('ActivityLogger: alerte Slack non envoyée: ' . $e->getMessage());
    }
}
```

**Vérifié en conditions réelles** : avec `LOG_SLACK_WEBHOOK_URL` vide, déclencher un événement `security.*` n'émet aucune exception et l'entrée en base est bien écrite.

### 3.7 Configuration TLS prête à activer

`nginx/default.conf` reçoit un bloc `listen 443 ssl` complet (TLSv1.2/1.3 uniquement, ciphers modernes, `fastcgi_param HTTPS on`, redirection HTTP→HTTPS), **commenté**, précédé des 4 prérequis de décommentage. Il est explicitement signalé comme inactif par choix, pas par oubli : un certificat ne peut pas être émis pour `localhost`, et une configuration non testable serait un risque en soi.

## 4. Hors périmètre (décidé explicitement, documenté comme dette)

- **Token web en cookie `httpOnly`** (Lot 2). Faisable sans casser le mobile via un mode double — `auth:sanctum` accepte déjà cookie *ou* en-tête, et l'app mobile doit garder le Bearer (le jar de cookies de React Native est opaque à JS, non fiablement persisté, et incompatible avec `SANCTUM_STATEFUL_DOMAINS` pour un hôte LAN arbitraire). ~13 fichiers web, dont 6 composants d'impression à refactoriser d'abord car ils lisent `localStorage` en direct au lieu de passer par `getAuthToken()`.
- **Index chiffré pour CIN/CIN tuteur/téléphone** — décision produit : la recherche par sous-chaîne est conservée. Un index HMAC déterministe ne gère que l'égalité exacte ; une variante n-grammes coûterait 2-3 jours de plus.
- **Chiffrement des documents patient sur disque** (Lot 2). `Crypt::encryptString()` serait le bon primitif — authentifié, contrairement au `EncryptionService` maison utilisé pour les sauvegardes Google Drive, qui est en **AES-256-CBC sans MAC** (donc malléable ; à reprendre séparément). Prévoir ~40-50 Mo de pic mémoire par fichier de 10 Mo et la perte du streaming de `Storage::download`.
- **Réinitialisation de mot de passe en libre-service** — bloqueur dur : aucun SMTP configuré. La table `password_reset_tokens` existe, tout le reste est à construire.
- **Rotation de refresh token** — touche les deux clients et la logique de rejeu sur 401 ; à traiter avec la migration cookie.
- **TLS réel, logs centralisés, protection de branche GitHub, webhook d'alerte** — hors code, détaillés dans `PREREQUIS-DEPLOIEMENT.md`.

## 5. Vérifications effectuées

| Contrôle | Résultat |
|---|---|
| `php -l` sur les 13 fichiers PHP modifiés/créés | ✅ |
| `php artisan migrate` (2 nouvelles migrations) | ✅ |
| Parcours MFA complet (14 cas, voir §3.4) | ✅ tous conformes |
| Non-régression : connexion sans 2FA | ✅ inchangée |
| `patients.notes` chiffré / recherche CIN préservée | ✅ |
| Alerting avec webhook vide → aucune exception | ✅ |
| `config('sanctum.expiration')` = 720 | ✅ |
| `config('cache.default')` reflète `CACHE_STORE` | ✅ |
| `php artisan test` (suite complète) | ✅ 79/80 (1 échec préexistant, sans rapport) |
| `npx next build` | ✅ |
| `tsc --noEmit` | ✅ aucune erreur nouvelle (3 erreurs préexistantes sur des icônes SVG, confirmées hors diff) |
| `composer audit` après ajout des 2 paquets | ✅ 0 vulnérabilité |

**Limite de vérification à signaler** : l'application mobile Expo n'est pas lançable dans cet environnement. Son adaptation au défi 2FA a été vérifiée par relecture et cohérence de types, pas par exécution.
