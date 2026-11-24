# Sécurité — OWASP C9 : Mettre en œuvre la journalisation et la surveillance de la sécurité

## 1. Contexte

OWASP Proactive Control C9 couvre la journalisation des événements de sécurité (échecs d'authentification, refus d'autorisation, abus de rate-limit) et la protection de l'intégrité de ces journaux — contre l'injection de logs, la fuite de données sensibles, et la falsification a posteriori. Il prévient notamment les attaques par force brute non détectées et la dissimulation de traces d'intrusion.

Trois audits parallèles (backend Laravel, frontend/mobile, docs OWASP existantes) ont confronté MediAssist à ce contrôle.

## 2. Ce qui était déjà correct

- **Le round A01 (contrôle d'accès) a déjà implémenté une partie de C9** : `EnsurePermission`/`EnsureRole` appellent `ActivityLogger::logAccessDenied()` sur chaque 403, qui écrit `security.access_denied` dans `activity_logs` **et** déclenche une notification cloche admin. Voir [`docs/SECURITE-A01-BROKEN-ACCESS-CONTROL.md`](./SECURITE-A01-BROKEN-ACCESS-CONTROL.md) pour le détail complet — non redécrit ici.
- Les 401 (non authentifié) ne sont volontairement jamais journalisés — décision déjà prise en A01, trop bruyant (bots, scanners, tokens expirés), un principe de conception toujours valable pour ce round.
- Connexion/déconnexion réussies déjà journalisées (`auth.login`, `auth.logout`, `auth.logout_all` depuis C7).
- `ActivityLogger::log()` ne lève jamais d'exception — un échec d'audit n'interrompt jamais l'action auditée (`catch (\Throwable $e)` avec repli sur `Log::warning`).
- `ActivityObserver` n'enregistre que des identifiants courts (nom/type/id), jamais de dump complet des champs — pas de fuite en masse de données patient dans les logs génériques.
- Le canal `patient_summary` (ajouté lors de la migration du microservice IA) documente déjà explicitement ce qu'il ne faut jamais logger (contenu du résumé, payload brut) — un précédent de bonne pratique repris ici pour le nouveau canal `security`.
- Il existe déjà une UI d'audit admin (`Frontend/components/activity-log-panel.tsx`, onglet "Journal" dans Paramètres) — pas besoin de construire une nouvelle interface, seulement de l'étendre.

## 3. Correctifs apportés

### 3.1 Sanitisation centralisée contre l'injection de logs

`ActivityLogger::log()` insérait `$description` tel quel en base et dans les logs fichier — une chaîne utilisateur interpolée (email, nom) contenant `\r`/`\n` pouvait forger de fausses entrées ou casser l'intégrité ligne-par-ligne des fichiers de log.

`Backend/MediAssist/app/Services/ActivityLogger.php` — **avant** :
```php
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
```

**après** :
```php
public static function log(string $action, string $description, $subject = null, ?User $user = null): ?ActivityLog
{
    try {
        $user ??= self::actingUser();
        $cleanDescription = self::sanitizeForLog($description);

        $entry = ActivityLog::create([
            'user_id'      => $user?->id,
            'user_name'    => self::sanitizeForLog($user?->name),
            'action'       => $action,
            'description'  => $cleanDescription,
            'subject_type' => $subject ? class_basename($subject) : null,
            'subject_id'   => $subject ? (string) ($subject->getKey() ?? null) : null,
            'ip_address'   => request()?->ip(),
        ]);

        // Defense in depth (OWASP C9) : les événements de sécurité vont
        // aussi dans un fichier dédié, séparé de la table activity_logs
        // — un attaquant qui altère la base doit alors aussi compromettre
        // le filesystem pour effacer complètement ses traces. Utilise la
        // description déjà assainie : sans ça, un \r\n dans une valeur
        // utilisateur casserait quand même l'intégrité ligne-par-ligne
        // de ce fichier, même si la table activity_logs, elle, est propre.
        if (str_starts_with($action, 'security.')) {
            Log::channel('security')->info($action, [
                'description' => $cleanDescription,
                'user_id' => $user?->id,
                'ip' => request()?->ip(),
            ]);
        }

        return $entry;
    } catch (\Throwable $e) {
        Log::warning('ActivityLogger::log failed: ' . $e->getMessage());
        return null;
    }
}

/**
 * Retire les caractères de contrôle (dont \r\n) d'une chaîne avant de
 * l'écrire dans un journal — empêche l'injection de fausses entrées de
 * log ou la corruption de l'affichage/export (OWASP C9). Échappe plutôt
 * que supprime le contenu utile : remplace par un espace, ne tronque
 * l'information que si elle dépasse $maxLength.
 */
private static function sanitizeForLog(?string $value, int $maxLength = 500): ?string
{
    if ($value === null) {
        return null;
    }

    $clean = preg_replace('/[\x00-\x1F\x7F]/', ' ', $value);

    return mb_substr(trim($clean), 0, $maxLength);
}
```

**Bug trouvé et corrigé en cours de route** : la première version écrivait la description **non assainie** (`$description`, le paramètre brut) dans le canal fichier `security`, alors que la table `activity_logs` recevait bien la version nettoyée — un `\r\n` injecté aurait donc quand même cassé l'intégrité ligne-par-ligne du fichier `security.log`, contournant l'objectif même de la sanitisation pour ce canal. Vérifié en conditions réelles (voir ci-dessous), corrigé en réutilisant `$cleanDescription` pour les deux écritures.

**Vérifié en conditions réelles** (backend démarré, `php artisan tinker`) :
- Chaîne contenant `evil\r\nFAKE LOG LINE INJECTED\r\nuser` passée à `ActivityLogger::log()` → entrée en base : `"Échec de connexion pour evil  FAKE LOG LINE INJECTED  user"` (`contains_newline: false`).
- Avant le correctif du bug : le fichier `storage/logs/security-*.log` contenait bien un `\r\n` brut cassant la ligne JSON. Après correctif : une seule ligne `[...] local.INFO: security.login_failed {"description":"... evil  FAKE LOG LINE INJECTED  user",...}`, sans saut de ligne injecté.

### 3.2 Journaliser les échecs de connexion

`AuthController::login` ne journalisait rien sur échec — un bruteforce ciblé sur un compte était invisible dans l'audit (seul le throttle de C7 le ralentissait).

`Backend/MediAssist/app/Http/Controllers/AuthController.php::login` — **avant** :
```php
if (!Auth::attempt(['email' => $credentials['email'], 'password' => $credentials['password']])) {
    return response()->json(['message' => 'Invalid credentials'], 401);
}
```

**après** :
```php
if (!Auth::attempt(['email' => $credentials['email'], 'password' => $credentials['password']])) {
    // OWASP C9 : trace un échec de connexion (aucun user_id — le
    // compte n'est pas résolu ici, seulement l'email tenté + l'IP,
    // capturée automatiquement par ActivityLogger::log).
    ActivityLogger::log(
        'security.login_failed',
        "Échec de connexion pour {$credentials['email']}"
    );
    return response()->json(['message' => 'Invalid credentials'], 401);
}
```

**Vérifié en conditions réelles** : `POST /api/login` avec un email inexistant → `401` + nouvelle entrée `activity_logs` : `{"user_id":null,"action":"security.login_failed","description":"Échec de connexion pour nonexistent@test.local","ip_address":"127.0.0.1"}`.

### 3.3 Journaliser les dépassements de rate-limit

Les limiteurs `login` et `patient-summary` n'avaient pas de callback `response()` — un `429` de Laravel ne laissait aucune trace, rendant invisibles les tentatives de bruteforce assez soutenues pour déclencher le throttle.

`Backend/MediAssist/app/Providers/AppServiceProvider.php::boot` — **avant** :
```php
RateLimiter::for('login', function (Request $request) {
    return Limit::perMinute(5)->by($request->input('email') . '|' . $request->ip());
});

RateLimiter::for('patient-summary', function (Request $request) {
    return Limit::perMinute(5)->by($request->user()?->id ?? $request->ip());
});
```

**après** :
```php
RateLimiter::for('login', function (Request $request) {
    return Limit::perMinute(5)
        ->by($request->input('email') . '|' . $request->ip())
        ->response(function (Request $request, array $headers) {
            ActivityLogger::log(
                'security.rate_limited',
                'Limite de tentatives de connexion dépassée pour ' . $request->input('email', '?')
            );
            return response()->json(['message' => 'Too many login attempts.'], 429, $headers);
        });
});

RateLimiter::for('patient-summary', function (Request $request) {
    return Limit::perMinute(5)
        ->by($request->user()?->id ?? $request->ip())
        ->response(function (Request $request, array $headers) {
            ActivityLogger::log(
                'security.rate_limited',
                'Limite de génération de résumés IA dépassée',
                null,
                $request->user()
            );
            return response()->json(['message' => 'Too many requests.'], 429, $headers);
        });
});
```

**Vérifié en conditions réelles** : 6 tentatives de connexion rapides avec un mauvais mot de passe sur le même compte → `401 401 401 401 401 429`, et une nouvelle entrée `activity_logs` : `{"action":"security.rate_limited","description":"Limite de tentatives de connexion dépassée pour bruteforce-test@test.local"}`.

### 3.4 Canal de journalisation fichier dédié aux événements de sécurité

Un seul mécanisme de journalisation existait pour les événements de sécurité (la table `activity_logs`, modifiable en base) — aucune défense en profondeur contre la falsification des journaux d'audit, une menace explicitement citée par C9.

`Backend/MediAssist/config/logging.php` — ajouté à côté du canal `patient_summary` existant :
```php
// OWASP C9 : trail dédié aux événements security.* (échec de
// connexion, rate-limit dépassé, accès refusé — voir
// ActivityLogger::log()), en plus de la table activity_logs.
// Rétention plus longue que le défaut (90j vs 14j) car c'est un
// journal d'audit de sécurité, pas un log de debug applicatif —
// et défense en profondeur : falsifier la piste d'audit demande
// alors de compromettre la base ET le filesystem.
'security' => [
    'driver' => 'daily',
    'path' => storage_path('logs/security.log'),
    'level' => 'info',
    'days' => env('LOG_SECURITY_DAYS', 90),
    'replace_placeholders' => true,
],
```

Voir §3.1 pour le code d'écriture dans `ActivityLogger::log()` (et le bug de sanitisation trouvé/corrigé sur ce point précis).

**Vérifié en conditions réelles** : `storage/logs/security-2026-09-24.log` créé automatiquement au premier événement `security.*`, contient une ligne JSON par événement, cohérente avec les entrées correspondantes de `activity_logs`.

### 3.5 Frontend : catégorie "Sécurité" dans le Journal d'activité

Le panneau d'audit existant n'avait pas de filtre pour les événements `security.*` (ni ceux d'A01, ni les nouveaux de ce round) — ils tombaient dans l'affichage générique par défaut, sans icône ni couleur distinctive.

`Frontend/components/activity-log-panel.tsx` — **avant** :
```tsx
const ACTION_FILTERS = [
  { value: "all", label: "Toutes les actions" },
  { value: "auth", label: "Connexions" },
  { value: "patient", label: "Patients" },
  ...
]

function actionIcon(action: string) {
  if (action.startsWith("auth")) return LogIn
  ...
}

function actionColor(action: string) {
  if (action.endsWith(".created") || action === "auth.login") return "bg-green-100 text-green-700"
  ...
}
```

**après** :
```tsx
const ACTION_FILTERS = [
  { value: "all", label: "Toutes les actions" },
  { value: "auth", label: "Connexions" },
  { value: "security", label: "Sécurité" },
  { value: "patient", label: "Patients" },
  ...
]

function actionIcon(action: string) {
  if (action.startsWith("security")) return ShieldAlert
  if (action.startsWith("auth")) return LogIn
  ...
}

function actionColor(action: string) {
  if (action.startsWith("security")) return "bg-red-100 text-red-700"
  if (action.endsWith(".created") || action === "auth.login") return "bg-green-100 text-green-700"
  ...
}
```

**Vérifié en conditions réelles** : `tsc --noEmit` — aucune erreur nouvelle attribuable à ce fichier (les erreurs préexistantes du projet, dans d'autres fichiers, restent inchangées et sans rapport).

## 4. Hors périmètre (décidé explicitement, documenté comme dette)

- **Alerting externe (Slack/email sur événement critique).** Le canal `slack` existe dans `config/logging.php` mais nécessite une URL de webhook réelle, absente du projet — comme le SMTP pour la récupération de mot de passe en C7. Les événements restent visibles dans le Journal d'activité admin existant, désormais filtrables par catégorie "Sécurité".
- **Réponse automatique aux attaques détectées** (invalidation de session, verrouillage de compte après N échecs). Changement de comportement plus large que la simple journalisation, à concevoir séparément.
- **Journalisation centralisée / expédiée** (ELK, Loki, Fluentd). Infrastructure nouvelle, disproportionnée pour ce round — le canal fichier dédié de la §3.4 est la mesure de défense en profondeur retenue à la place.
- **Chaînage/signature cryptographique des logs** (tamper-evident). Mesure avancée, hors périmètre — la double écriture DB + fichier est le compromis proportionné retenu.

## 5. Vérifications effectuées

| Contrôle | Résultat |
|---|---|
| `php -l` sur les 4 fichiers PHP modifiés | ✅ |
| `php artisan test` (suite complète) | ✅ 79/80 (1 échec préexistant, sans rapport — confirmé en C8 via `git stash`) |
| Mauvais mot de passe → `security.login_failed` en base, sans `user_id` | ✅ |
| 6 tentatives rapides sur le même compte → 6ᵉ = `429` + `security.rate_limited` | ✅ |
| Chaîne `\r\n` injectée → entrée `activity_logs` sans saut de ligne | ✅ |
| Même test côté fichier `security.log` | ❌ puis ✅ (bug de sanitisation partielle trouvé et corrigé, voir §3.1) |
| `storage/logs/security-*.log` créé et cohérent avec `activity_logs` | ✅ |
| `tsc --noEmit` sur `activity-log-panel.tsx` | ✅ aucune erreur nouvelle |
