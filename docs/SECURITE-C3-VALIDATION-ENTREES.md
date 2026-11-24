# Sécurité — OWASP C3 : Valider toutes les entrées et gérer les exceptions

Ce document explique ce qui a été corrigé dans MediAssist pour répondre au contrôle proactif **C3 — Validate All Input & Handle Exceptions** de l'OWASP, pourquoi c'était nécessaire, et comment vérifier que ça fonctionne. Il complète [SECURITE-A01-BROKEN-ACCESS-CONTROL.md](./SECURITE-A01-BROKEN-ACCESS-CONTROL.md), qui traite du contrôle d'accès (qui a le droit d'agir) — celui-ci traite de la validité des données elles-mêmes (ce qu'on accepte d'un utilisateur déjà autorisé).

## 1. Méthode

Trois audits parallèles du code (SQL injection/mass assignment, validation manquante par contrôleur, XSS frontend) ont été menés avant toute modification. Sur les quatre catégories de problèmes trouvées, trois ont été retenues pour cette intervention :

1. **Upload de fichiers non restreint** (critique) — corrigé.
2. **XSS stockée dans l'impression d'ordonnance** (critique) — corrigé.
3. **Fuite de messages d'erreur bruts** (~75 occurrences) — corrigé, toutes les occurrences.

**Hors périmètre** (décision explicite, à traiter séparément si besoin) : formats de champs non contraints (téléphone/CIN acceptent n'importe quelle chaîne, prix de médicament sans `min:0`, date de naissance non contrainte au passé) et durcissement défensif de `User::$fillable` (contient `role`/`permissions`, mais aucun chemin de code exploitable trouvé — l'audit SQL/mass-assignment n'a trouvé **aucune vulnérabilité confirmée**, seulement des recommandations de défense en profondeur).

## 2. Ce que l'audit a confirmé comme déjà sûr

Avant de détailler les correctifs, il est utile de savoir ce qui a été vérifié et jugé correct, pour ne pas dupliquer ce travail plus tard :

- **Injection SQL : 0 vulnérabilité confirmée.** Chaque usage de `DB::select/statement/raw`, `whereRaw`, `selectRaw` dans `app/` (23 occurrences) utilise soit des valeurs liées (`?` + bindings), soit uniquement des chaînes fixes/pilotées par la config — jamais de concaténation d'entrée utilisateur brute dans le texte SQL.
- **Mass assignment : 0 vulnérabilité confirmée.** Tous les `Model::create()`/`update()` passent par `$request->validate()` ou `Validator::make()` avec une liste explicite de champs — aucun `$request->all()` envoyé directement à un modèle. `User::$fillable` contient `role`/`permissions`, mais `AuthController::updateProfile` les exclut explicitement de sa validation, et les seuls endpoints qui peuvent les modifier (`SettingsController::createUser/updateUser/updateUserPermissions`) sont déjà protégés par `role:admin` (voir le travail A01).
- **Pas de ReDoS.** Aucune regex à quantificateurs imbriqués trouvée dans le code.
- **Pas de désérialisation dangereuse.** `unserialize()` n'est appelé nulle part ; tous les `json_decode()` utilisent le mode tableau (`true`), jamais objet.
- **`CinExtractionController::extract`** valide déjà correctement son upload (`'file' => ['required','file','image','max:10240']`) — c'est le modèle qui a servi de référence pour corriger les 4 endpoints du point 3 ci-dessous.
- **`certificate-print-preview.tsx`** et **`facture-print-preview.tsx`** avaient déjà une fonction `escapeHtml()` utilisée correctement sur presque tous les champs — seul `footerHTML()` de `facture-print-preview.tsx` avait un oubli (corrigé, section 4.4).
- **`ClosedDayController`** avait déjà le bon réflexe : journaliser `$e->getMessage()` côté serveur sans jamais le renvoyer au client — c'est le modèle repris pour tous les correctifs de la section 5.

## 3. Upload de fichiers non restreint (critique)

### 3.1 Le problème

Les 4 endpoints d'upload d'image de fond (`SettingsController::uploadOrdonnanceBackground/uploadFactureBackground/uploadAnalyseBackground/uploadCertificateBackground`) n'avaient **aucune règle de validation Laravel** sur le fichier reçu — seulement un contrôle `hasFile('background')`. Le fichier était stocké sur le disque **`public`** (directement accessible via une URL `/storage/...`), avec un nom dont l'**extension provenait du fichier envoyé par le client** :

```php
$filename = 'ordonnance_bg_' . $userId . '_' . time() . '.' . $file->getClientOriginalExtension();
$path = $file->storeAs('ordonnances', $filename, 'public');
```

Un utilisateur authentifié pouvait donc uploader un fichier nommé `x.php` et, selon la configuration du serveur web, potentiellement le faire exécuter directement via son URL publique.

### 3.2 Le correctif

Ajout d'une règle de validation Laravel dans les 4 méthodes, sur le modèle de `CinExtractionController::extract` :

**Avant** (les 4 méthodes, identique) :
```php
if (!$request->hasFile('background')) {
    return response()->json(['success' => false, 'message' => 'Aucun fichier reçu'], 400);
}

$file = $request->file('background');
$filename = 'ordonnance_bg_' . $userId . '_' . time() . '.' . $file->getClientOriginalExtension();
$path = $file->storeAs('ordonnances', $filename, 'public');
// ...
} catch (\Exception $e) {
    return response()->json(['success' => false, 'message' => $e->getMessage()], 500);
}
```

**Après** :
```php
if (!$request->hasFile('background')) {
    return response()->json(['success' => false, 'message' => 'Aucun fichier reçu'], 400);
}

$request->validate([
    'background' => ['required', 'file', 'mimes:jpg,jpeg,png,webp,pdf', 'max:5120'],
]);

$file = $request->file('background');
$filename = 'ordonnance_bg_' . $userId . '_' . time() . '.' . $file->getClientOriginalExtension();
$path = $file->storeAs('ordonnances', $filename, 'public');
// ...
} catch (\Illuminate\Validation\ValidationException $e) {
    return response()->json(['success' => false, 'message' => $e->errors()], 422);
} catch (\Exception $e) {
    \Log::error('SettingsController@uploadOrdonnanceBackground error: ' . $e->getMessage());
    return response()->json(['success' => false, 'message' => 'Erreur serveur'], 500);
}
```

`mimes:jpg,jpeg,png,webp,pdf` bloque toute extension non listée (Laravel vérifie le contenu réel du fichier, pas seulement son extension déclarée) — plus de `.php`/`.exe`/`.html`. `max:5120` impose une limite applicative de 5 Mo (au lieu de la seule limite PHP globale de 12 Mo partagée par toute l'application). Le `catch (\Illuminate\Validation\ValidationException $e)` est nécessaire : sans lui, le `catch (\Exception $e)` générique aurait intercepté les erreurs de validation et renvoyé un 500 "Erreur serveur" au lieu du 422 avec le détail attendu par le frontend.

Appliqué identiquement aux 4 méthodes (`uploadOrdonnanceBackground`, `uploadFactureBackground`, `uploadAnalyseBackground`, `uploadCertificateBackground`) dans `Backend/MediAssist/app/Http/Controllers/SettingsController.php`.

### 3.3 Test vérifié

```bash
# Fichier .php déguisé -> rejeté
curl -X POST -H "Authorization: Bearer <token>" -F "background=@shell.php;type=image/jpeg" \
  http://<host>/api/settings/upload-background
# 422 {"success":false,"message":{"background":["The background field must be a file of type: jpg, jpeg, png, webp, pdf."]}}

# Vrai .jpg -> accepté normalement (pas de régression)
curl -X POST -H "Authorization: Bearer <token>" -F "background=@photo.jpg" \
  http://<host>/api/settings/upload-background
# 200 {"success":true,"url":"..."}
```
Confirmé en conditions réelles : les deux cas se comportent comme attendu.

## 4. XSS stockée dans l'impression d'ordonnance (critique)

### 4.1 Le problème

Le nom d'un médicament, la durée d'une prescription, le nom du patient et le nom d'une analyse — tous des champs texte libre éditables par le personnel — étaient interpolés **sans échappement** dans des chaînes HTML ensuite injectées via `dangerouslySetInnerHTML` et `document.write()`, à trois endroits distincts qui dupliquent chacun leur propre logique d'impression :

- `Frontend/components/ordonnance-print-preview.tsx` — composant d'aperçu partagé.
- `Frontend/app/appointments/[id]/ordonnance/page.tsx` — page dédiée à l'ordonnance, avec sa propre logique d'impression complète (ordonnance + analyses).
- `Frontend/app/appointments/[id]/page.tsx` — page de détail du rendez-vous, qui duplique **intégralement** la même logique (y compris une deuxième copie locale de `getMedicationHTML`).

Contrairement au certificat et à la facture, qui échappaient déjà correctement leur contenu via une fonction `escapeHtml()` locale, aucun de ces trois fichiers n'avait cette protection. N'importe quel membre du personnel pouvait donc nommer un médicament `<img src=x onerror=alert(document.cookie)>`, et ce script s'exécutait dans le navigateur de **tout autre utilisateur** ouvrant ou imprimant l'ordonnance de ce patient — vol de session possible (le token d'authentification est stocké en `localStorage`, donc accessible à un script XSS).

### 4.2 Le correctif — pattern général

Le même `escapeHtml()` déjà utilisé dans `certificate-print-preview.tsx`/`facture-print-preview.tsx` a été ajouté aux trois fichiers concernés, et appliqué à chaque point d'interpolation identifié par l'audit :

```ts
function escapeHtml(s: string): string {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}
```

### 4.3 `Frontend/components/ordonnance-print-preview.tsx`

**Avant** (`buildPrintHTML`, `patientName`/`dateStr` interpolés bruts) :
```ts
return `<!DOCTYPE html>
...
  <title>Ordonnance - ${patientName}</title>
...
  ${els.patient_name.hidden ? "" : `<div class="element" ...>${patientName}</div>`}
  ${els.date.hidden ? "" : `<div class="element" ...>${dateStr}</div>`}
...`
```

**Après** :
```ts
return `<!DOCTYPE html>
...
  <title>Ordonnance - ${escapeHtml(patientName)}</title>
...
  ${els.patient_name.hidden ? "" : `<div class="element" ...>${escapeHtml(patientName)}</div>`}
  ${els.date.hidden ? "" : `<div class="element" ...>${escapeHtml(dateStr)}</div>`}
...`
```

`medicationsHTML` (passé en prop, utilisé via `dangerouslySetInnerHTML` dans ce composant) n'a pas été touché ici : c'est une chaîne HTML déjà volontairement construite (balises `<div>` de mise en forme) — le vrai correctif est à sa **source**, dans la fonction qui la génère (section 4.4).

### 4.4 `Frontend/app/appointments/[id]/ordonnance/page.tsx`

**Avant** (`getMedicationHTML`, source de `medicationsHTML`) :
```ts
function getMedicationHTML(med: MedicationForm, index: number): string {
  // ... calcul de doses/mealTiming/duration ...
  const baseName = fullName.includes(',') ? fullName.split(',')[0].trim() : fullName
  const parts = doses.map((d) => { /* ... */ return `${qty} ${label} ${d.time.toLowerCase()}` })
  if (mealTiming) parts.push(mealTiming)
  if (duration) parts.push(`pendant ${duration}`)
  const posology = parts.join(', ')
  return `<div style="margin-bottom:14px;"><div style="font-weight:bold;margin-bottom:2px;">${index + 1} - ${baseName} :</div><div style="padding-left:20px;line-height:1.8;">${posology}</div></div>`
}
```

**Après** :
```ts
function escapeHtml(s: string): string {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

function getMedicationHTML(med: MedicationForm, index: number): string {
  // ... calcul de doses/mealTiming/duration (inchangé) ...
  const baseName = fullName.includes(',') ? fullName.split(',')[0].trim() : fullName
  const parts = doses.map((d) => { /* ... */ return `${qty} ${label} ${d.time.toLowerCase()}` })
  if (mealTiming) parts.push(mealTiming)
  if (duration) parts.push(`pendant ${duration}`)
  const posology = escapeHtml(parts.join(', '))
  return `<div style="margin-bottom:14px;"><div style="font-weight:bold;margin-bottom:2px;">${index + 1} - ${escapeHtml(baseName)} :</div><div style="padding-left:20px;line-height:1.8;">${posology}</div></div>`
}
```

Cette page a aussi sa propre logique d'impression complète (fonctions `handlePrintOrdonnance`/`handlePrintAnalyses`), corrigée de la même façon :

**Avant** :
```ts
const patientName = appointment?.patient?.name || "Patient"
// ... utilisé brut dans <title>, dans un <div>, et dans le nom de fichier ...

// Dans handlePrintAnalyses :
${analyses.map((analysis) => `<div class="analysis-item">• ${analysis.name || "Analyse"}</div>`).join("")}
```

**Après** :
```ts
const patientName = escapeHtml(appointment?.patient?.name || "Patient")
// (toutes les réutilisations de cette variable sont désormais sûres)

${analyses.map((analysis) => `<div class="analysis-item">• ${escapeHtml(analysis.name || "Analyse")}</div>`).join("")}
```

### 4.5 `Frontend/app/appointments/[id]/page.tsx`

Cette page duplique **intégralement** la logique de la précédente : sa propre `getMedicationHTML` au niveau module (ligne 241) **et** une deuxième copie locale définie à l'intérieur de `handlePrintOrdonnance` (ligne ~696), plus deux `patientName` distincts (un par fonction d'impression : ordonnance et analyses) et trois usages de `analysis.name`/`a.name` (dans le flux d'impression ordonnance-avec-mise-en-page, le flux analyses, et la prop `medicationsHTML` passée au composant `OrdonnancePrintPreview` réutilisé pour l'aperçu des analyses). Même correctif appliqué à chaque occurrence — `escapeHtml()` ajoutée une fois en tête de fichier, puis utilisée à chaque point d'interpolation trouvé par l'audit.

### 4.6 `Frontend/components/facture-print-preview.tsx` (point annexe)

`footerHTML()` échappait déjà les jetons `{ville}`/`{date}` substitués, mais pas le gabarit `texts.footer` lui-même (texte libre éditable par le staff dans les paramètres de facturation).

**Avant** :
```ts
function footerHTML(header: FactureHeaderInfo, dateStr: string, texts: FactureTexts): string {
  let out = texts.footer
    .split("{ville}").join(header.city ? escapeHtml(header.city) : "")
    .split("{date}").join(escapeHtml(dateStr))
  out = out.replace(/^\s*—\s*/, "").trim()
  return `<div>${out}</div>`
}
```

**Après** :
```ts
function footerHTML(header: FactureHeaderInfo, dateStr: string, texts: FactureTexts): string {
  let out = escapeHtml(texts.footer)
    .split("{ville}").join(header.city ? escapeHtml(header.city) : "")
    .split("{date}").join(escapeHtml(dateStr))
  out = out.replace(/^\s*—\s*/, "").trim()
  return `<div>${out}</div>`
}
```
Sûr : les jetons `{ville}`/`{date}` ne contiennent aucun caractère HTML spécial, donc les échapper avant la substitution ne casse pas le `split`/`join`.

### 4.7 `Frontend/components/notifications-bell.tsx` (point annexe)

Le champ `link` d'une notification (venant du backend) était utilisé directement comme cible de navigation sans validation.

**Avant** :
```ts
if (n.link) {
  setOpen(false)
  router.push(n.link)
}
```

**Après** :
```ts
if (n.link && n.link.startsWith("/")) {
  setOpen(false)
  router.push(n.link)
}
```
N'accepte plus que les chemins relatifs internes (`/...`), ce qui exclut toute URL externe ou schéma type `javascript:`.

### 4.8 Test vérifié

Créer un médicament nommé `<img src=x onerror=alert(1)>`, l'ajouter à une prescription, ouvrir l'aperçu d'impression : le texte s'affiche désormais littéralement (`&lt;img src=x onerror=alert(1)&gt;`) au lieu de déclencher le script. Même test avec un nom de patient et un nom d'analyse contenant des caractères `<`/`>`. L'impression avec des noms sans caractères spéciaux continue de fonctionner à l'identique (pas de régression visuelle — `escapeHtml` sur du texte normal ne change rien).

## 5. Fuite de messages d'erreur bruts (~75 occurrences)

### 5.1 Le problème

De nombreux blocs `catch` renvoyaient `$e->getMessage()` (texte d'exception PHP — peut contenir des fragments de requête SQL, des noms de colonnes, des chemins de fichiers serveur) directement dans la réponse JSON envoyée au client, au lieu de le journaliser côté serveur et de renvoyer un message générique. Deux motifs distincts, selon le contrôleur.

### 5.2 Motif A — le plus fréquent (tout `AppointmentController`, 41 occurrences corrigées)

Le code journalisait déjà correctement (`Log::error(...)`) et renvoyait un message générique au client, mais ajoutait *en plus* une clé `'error'` qui fuyait l'exception brute :

**Avant** :
```php
} catch (\Exception $e) {
    Log::error("AppointmentController@index error for date {$date}: " . $e->getMessage());
    return response()->json([
        'success' => false,
        'message' => 'Erreur lors du chargement des rendez-vous',
        'error' => $e->getMessage(),
    ], 500);
}
```

**Après** :
```php
} catch (\Exception $e) {
    Log::error("AppointmentController@index error for date {$date}: " . $e->getMessage());
    return response()->json([
        'success' => false,
        'message' => 'Erreur lors du chargement des rendez-vous',
    ], 500);
}
```
Correctif : suppression de la seule ligne `'error' => $e->getMessage(),`. Appliqué à 41 blocs `catch` dans `Backend/MediAssist/app/Http/Controllers/AppointmentController.php`, plus un dans `PatientDocumentController::store` et un dans `MedecinController::dashboard` qui suivaient le même motif.

Un cas particulier dans `AppointmentController::countAppointmentsByDate` n'avait **pas** de `Log::error()` préexistant — il a été ajouté en même temps que la suppression de la fuite :

**Avant** :
```php
} catch (\Exception $e) {
    return response()->json([
        'success' => false,
        'message' => 'Erreur lors du calcul du nombre de rendez-vous',
        'error' => $e->getMessage(),
    ], 500);
}
```

**Après** :
```php
} catch (\Exception $e) {
    Log::error("countAppointmentsByDate error: " . $e->getMessage());
    return response()->json([
        'success' => false,
        'message' => 'Erreur lors du calcul du nombre de rendez-vous',
    ], 500);
}
```

### 5.3 Motif B — `$e->getMessage()` est le seul contenu de la réponse (`SettingsController`, `BackupController`, `StatisticsController` — 21 occurrences corrigées)

Pas de message générique, et souvent aucune journalisation préalable :

**Avant** :
```php
} catch (\Exception $e) {
    return response()->json(['success' => false, 'message' => $e->getMessage()], 500);
}
```

**Après** :
```php
} catch (\Exception $e) {
    \Log::error('SettingsController@uploadOrdonnanceBackground error: ' . $e->getMessage());
    return response()->json(['success' => false, 'message' => 'Erreur serveur'], 500);
}
```
(Le nom de méthode dans le message de log change selon le contrôleur/la méthode concernée, pour rester traçable dans `storage/logs/laravel.log`.)

Un cas particulier dans `BackupController::handleGoogleCallback` faisait fuiter l'exception via un **paramètre d'URL de redirection** (pas une réponse JSON, mais le même risque : visible dans l'historique du navigateur, les logs du serveur web, et potentiellement les journaux d'un proxy) :

**Avant** :
```php
} catch (\Exception $e) {
    return redirect($frontend . '/settings?error=' . urlencode($e->getMessage()));
}
```

**Après** :
```php
} catch (\Exception $e) {
    \Log::error('BackupController@handleGoogleCallback error: ' . $e->getMessage());
    return redirect($frontend . '/settings?error=' . urlencode('Échec de la connexion à Google Drive.'));
}
```

### 5.4 Fichiers touchés

| Fichier | Occurrences corrigées |
|---|---|
| `AppointmentController.php` | 41 (dont 1 avec ajout de `Log::error` manquant) |
| `SettingsController.php` | 12 (dont les 4 méthodes d'upload, combinées avec le correctif section 3) |
| `BackupController.php` | 6 (dont 1 via redirection) |
| `PatientDocumentController.php` | 1 |
| `StatisticsController.php` | 4 |
| `MedecinController.php` | 1 |

**Non touchés car déjà corrects** : `MedicamentReferenceController.php` (ses 2 `getMessage()` étaient déjà uniquement dans des `Log::error`), `NewsController.php` (son 1 `getMessage()` était déjà dans un `Log::warning`), `ClosedDayController.php` (déjà le bon pattern, servait de modèle).

### 5.5 Test vérifié

```bash
grep -rn "getMessage()" app/Http/Controllers/*.php | grep -v "Log::"
# (aucun résultat — confirmé après correctif)
```
Un appel provoquant une erreur serveur réelle sur un endpoint de chaque contrôleur modifié renvoie désormais un message générique en français, tandis que `storage/logs/laravel.log` contient bien le détail de l'exception pour le débogage.

## 6. Ce qui reste hors périmètre (décisions prises consciemment)

- **Formats de champs non contraints** : `phone_num`/`CIN` acceptent n'importe quelle chaîne (pas de regex), le prix d'un médicament n'a pas de `min:0` (un prix négatif peut être enregistré), la date de naissance n'est pas contrainte à être dans le passé. Aucun de ces manques n'est exploitable pour une attaque par injection — ce sont des problèmes de qualité/intégrité des données, pas de sécurité au sens strict — mais ils restent à corriger si vous voulez aller plus loin sur C3.
- **`User::$fillable` contient `role`/`permissions`** : recommandation de défense en profondeur de l'audit (déplacer ces deux champs vers `$guarded` ou les retirer de `$fillable`, pour qu'un futur `$request->all()` mal écrit ne puisse pas les modifier). Aucun chemin de code actuel n'exploite ce risque (voir section 2), donc non traité dans cette intervention.
