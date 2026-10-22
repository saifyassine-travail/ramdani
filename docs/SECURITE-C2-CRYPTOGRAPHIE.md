# Sécurité — OWASP C2 : Utiliser la cryptographie pour protéger les données

## 1. Contexte

OWASP Proactive Control C2 (→ OWASP Top 10 2021 **A02 — Défaillances cryptographiques**) couvre la protection des données sensibles au repos et en transit : classification des données, chiffrement des données au repos, protection des mots de passe, gestion des secrets, cryptographie en transit (TLS).

Deux audits parallèles (chiffrement au repos, gestion des secrets) ont confronté MediAssist à ce contrôle, avec une attention particulière demandée sur les données manipulées par la fonctionnalité **patient-summary** (résumé IA du dossier patient).

## 2. Ce qui était déjà correct

- **Mots de passe** : `User::$casts['password'] = 'hashed'` — bcrypt, jamais de texte en clair (confirmé, travail antérieur C7).
- **`APP_KEY`/cipher** : `config/app.php` — `AES-256-CBC`, clé lue depuis `env('APP_KEY')`, jamais codée en dur.
- **Sauvegardes Google Drive** : `BackupService`/`EncryptionService` chiffrent déjà en AES avec un mot de passe dérivé, jamais stocké côté serveur — le seul mécanisme de chiffrement au repos qui existait avant ce round, et le modèle réutilisé (casts natifs Laravel plutôt qu'une routine maison) pour les correctifs ci-dessous.
- **Gestion des secrets** : `.gitignore` complet sur les 6 services (vérifié via `git check-ignore -v`), historique git entièrement propre (aucun `.env` jamais commité, sur aucune branche), tous les placeholders `.env.example` vides ou explicitement des valeurs de test non fonctionnelles.
- **`SERVICE_API_KEY`/`DJANGO_AI_API_KEY`** (secret partagé Laravel↔Django, travail antérieur patient-summary-ai) : jamais codé en dur, toujours `env()`.

## 3. Correctifs apportés

### 3.1 Chiffrement de `patient_summaries.summary_json`

`PatientAnonymizer` anonymise uniquement l'appel **sortant** vers le microservice Django (whitelist stricte + `patient_ref` haché). La réponse qui revient — le résumé clinique **réel et complet** (diagnostics, traitements, antécédents) — était persistée telle quelle par `PatientSummaryService::markCompleted`, dans une colonne `json` en clair. C'était la donnée la plus sensible du projet stockée sans protection.

Nouvelle migration `database/migrations/2026_09_24_172000_encrypt_patient_summaries_summary_json_column.php` :
```php
public function up(): void
{
    Schema::table('patient_summaries', function (Blueprint $table) {
        $table->text('summary_json')->nullable()->change();
    });

    // Chiffre les résumés déjà stockés en clair — sans ça, le nouveau
    // cast `encrypted:array` lèverait une DecryptException à la lecture
    // de ces lignes existantes.
    DB::table('patient_summaries')
        ->whereNotNull('summary_json')
        ->orderBy('id')
        ->chunkById(100, function ($rows) {
            foreach ($rows as $row) {
                DB::table('patient_summaries')->where('id', $row->id)->update([
                    'summary_json' => Crypt::encryptString($row->summary_json),
                ]);
            }
        });
}
```

`Backend/MediAssist/app/Models/PatientSummary.php` — **avant** :
```php
protected $casts = [
    'summary_json' => 'array',
    'requested_at' => 'datetime',
    'completed_at' => 'datetime',
];
```

**après** :
```php
protected $casts = [
    // OWASP C2 : le résumé IA contient des données cliniques réelles
    // (diagnostics, traitements) liées au vrai patient — chiffré au
    // repos avec la clé applicative (AES-256-CBC via APP_KEY), déchiffré
    // et JSON-décodé de façon transparente à la lecture. Voir la
    // migration encrypt_patient_summaries_summary_json_column pour la
    // conversion des lignes déjà stockées en clair.
    'summary_json' => 'encrypted:array',
    'requested_at' => 'datetime',
    'completed_at' => 'datetime',
];
```

Le reste du code (`PatientSummaryService`, `PatientSummaryResource`, les contrôleurs) n'a **pas changé** : le cast Laravel `encrypted:array` est transparent — écriture = JSON-encode puis chiffre, lecture = déchiffre puis JSON-decode, toujours un tableau PHP normal côté application.

**Vérifié en conditions réelles** :
- Lecture directe en base (`DB::table('patient_summaries')`) : `eyJpdiI6IjJ4aDBpY05hSEloUU5TZ2ZmZ2V2RUE9PSIsInZhbHVlIjoiODllWVhPc2FmNTZMRkJKbmR3...` — ciphertext base64 opaque, aucune donnée clinique lisible.
- Lecture via `PatientSummary::find($id)->summary_json` : tableau PHP correctement déchiffré et décodé.

### 3.2 Chiffrement des autres champs cliniques non recherchés en SQL

`Backend/MediAssist/app/Models/Patient.php` — **avant** : aucun `$casts` déclaré. **après** :
```php
protected $casts = [
    // OWASP C2 : scan de pièce d'identité, jamais recherché en SQL —
    // chiffré au repos. CIN/guardian_cin/phone_num/notes restent en
    // clair volontairement : ils sont recherchés en ILIKE
    // (PatientController::search) et le chiffrement Laravel produit un
    // texte différent à chaque sauvegarde, rendant ILIKE inutilisable
    // (voir §4 pour le compromis retenu).
    'photo_base64' => 'encrypted',
];
```

`Backend/MediAssist/app/Models/Appointment.php` — **avant** :
```php
protected $casts = [
    'medical_acts' => 'array',
];
```
**après** :
```php
protected $casts = [
    'medical_acts' => 'array',
    // OWASP C2 : contenu clinique, jamais recherché en SQL — chiffré
    // au repos (voir docs/SECURITE-C2-CRYPTOGRAPHIE.md).
    'diagnostic' => 'encrypted',
    'notes' => 'encrypted',
];
```

`Backend/MediAssist/app/Models/CompteRendu.php` — **avant** : aucun `$casts`. **après** :
```php
protected $casts = [
    // OWASP C2 : compte-rendu clinique, jamais recherché en SQL —
    // chiffré au repos (voir docs/SECURITE-C2-CRYPTOGRAPHIE.md).
    'description' => 'encrypted',
];
```

`compte_rendus.description` était une colonne `string` (VARCHAR 255) — un texte chiffré (IV + HMAC + ciphertext, encodé) dépasse largement 255 caractères même pour un texte source court. Migration dédiée : passage en `text`, puis chiffrement des 5 lignes déjà présentes. Migration séparée (sans changement de schéma, colonnes déjà `text`) pour chiffrer les 5 `diagnostic` déjà stockés sur `appointments` (0 `notes` existants à cette date).

**Vérifié en conditions réelles** :
| Champ | Valeur brute en base | Valeur via Eloquent |
|---|---|---|
| `compte_rendus.description` | `eyJpdiI6IlNyMGl6bFhabDlFMjQ4QUtDeVkwMEE9PSIs...` | `Conseils hygiéno-diététiques. Réduction du sel. Contrôl...` |
| `appointments.diagnostic` | `eyJpdiI6InhsYVF1aGJDZ1lRQVRlalVhWHpYVnc9PSIs...` | `Hypertension artérielle mal contrôlée` |

### 3.3 Vérification que la recherche patient reste fonctionnelle

`PatientController::search`/`searchV2` font une recherche `ILIKE` sur `CIN`, `guardian_cin`, `phone_num`, `notes` — ces 4 champs ont été **volontairement exclus** du chiffrement (voir §4). Test réel : recherche `ILIKE` sur un CIN existant → 1 résultat trouvé, comportement identique à avant ce round.

### 3.4 Durcissement de la connexion Postgres (TLS)

`Backend/MediAssist/config/database.php` — **avant** :
```php
'sslmode' => 'prefer',
```
**après** :
```php
// OWASP C2 : 'prefer' ne chiffre le lien que si le serveur le
// propose, sans jamais l'exiger — 'require' impose TLS pour la
// connexion (testé en conditions réelles contre le Postgres de
// ce projet, fonctionne). Reste configurable par env pour un
// environnement dont le Postgres ne supporterait pas TLS.
'sslmode' => env('DB_SSLMODE', 'require'),
```

**Vérifié en conditions réelles** : connexion PDO directe avec `sslmode=require` contre le Postgres local du projet → succès. Après le changement de config (`php artisan config:clear`), `DB::connection()->getPdo()` fonctionne normalement.

### 3.5 Secrets : mot de passe Postgres externalisé dans docker-compose

`docker-compose.yml` (2 occurrences) et `docker-compose.override.yml` (2 occurrences) — **avant** :
```yaml
DB_PASSWORD: root
```
(et `POSTGRES_PASSWORD: root` pour le service `db`)

**après** :
```yaml
# OWASP C2: externalized like WHATSAPP_TOKEN below — `root` stays the
# local-dev default so nothing breaks without a .env override, but a
# real deployment can now set DB_PASSWORD without editing this
# committed file.
DB_PASSWORD: "${DB_PASSWORD:-root}"
```

Même patron que `WHATSAPP_TOKEN: "${WHATSAPP_TOKEN:-}"`, déjà présent dans le même fichier — cohérence rétablie, aucune régression du comportement par défaut en dev local (`root` reste la valeur si `DB_PASSWORD` n'est pas défini dans l'environnement).

**Vérifié en conditions réelles** : `docker-compose.yml`/`.override.yml` restent syntaxiquement valides (`yaml.safe_load` réussi).

### 3.6 Secrets : retrait du log de données brutes

`Backend/MediAssist/app/Http/Controllers/SettingsController.php::updateUserSettings` — **avant** :
```php
$userId = $user->id;

\Log::info('=== updateUserSettings called ===');
\Log::info('Raw request data', $request->all());

// Whitelist only known DB columns to avoid unknown field errors
```
...
```php
$data['user_id'] = $userId;

\Log::info('Filtered data before json encode', $data);

// Handle arrays to JSON for DB query builder
```

**après** : les deux appels `\Log::info` supprimés. Ces logs (reliquats de debug, visibles via le commentaire `=== updateUserSettings called ===`) écrivaient le corps brut de la requête (email professionnel, téléphone, numéro de licence) dans `storage/logs/laravel.log` sans nécessité opérationnelle — et sans être une fuite de secret aujourd'hui (le whitelist de l'endpoint ne contient aucun champ mot de passe/token), le risque existait pour toute future extension du whitelist.

## 4. Hors périmètre (décidé explicitement, documenté comme dette)

- **Chiffrement de `Patient.CIN`/`guardian_cin`/`phone_num`/`notes`.** `PatientController::search`/`searchV2` font une recherche `ILIKE` sur ces 4 champs. Le chiffrement Laravel (IV aléatoire par écriture) rend `ILIKE` inutilisable sur le texte chiffré. Une solution correcte nécessiterait un **index chiffré déterministe** (colonne miroir contenant un HMAC-SHA256 du champ, recherché en exact-match plutôt qu'en sous-chaîne) — un chantier de conception séparé, disproportionné pour ce round.
- **Chiffrement des fichiers uploadés sur disque** (`storage/app/patient_documents/...`, scans de documents). Reste en clair sur le filesystem local. Étendre `EncryptionService` (déjà utilisé pour les sauvegardes) à chaque contrôleur d'upload est un chantier plus large.
- **TDE (Transparent Data Encryption) au niveau serveur Postgres** — alternative infrastructure au chiffrement applicatif, hors de portée d'un changement Laravel.
- **Rotation de `APP_KEY`.** Aucune procédure n'existe ; Laravel 11+ supporte `APP_PREVIOUS_KEYS` pour une rotation progressive, mise en place non traitée ici.

## 5. Vérifications effectuées

| Contrôle | Résultat |
|---|---|
| `php -l` sur tous les fichiers PHP modifiés/créés | ✅ |
| `php artisan migrate` (3 nouvelles migrations) | ✅ |
| `patient_summaries.summary_json` illisible en base brute, décodé correctement via Eloquent | ✅ |
| `compte_rendus.description`, `appointments.diagnostic` illisibles en base brute, décodés correctement via Eloquent | ✅ |
| Recherche patient `ILIKE` sur CIN toujours fonctionnelle | ✅ |
| `sslmode=require` testé en conditions réelles contre le Postgres du projet | ✅ |
| `php artisan test` (suite complète) | ✅ 79/80 (1 échec préexistant, sans rapport) |
| `docker-compose.yml`/`.override.yml` toujours valides après le changement de mot de passe | ✅ |
| Absence des deux `Log::info` de debug dans `SettingsController.php` | ✅ |
