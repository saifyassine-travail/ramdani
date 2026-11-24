> Statut : **exécuté**. Ce plan a été implémenté intégralement (étapes 1 à 3 + vérifications). Le résumé de ce qui a réellement été livré, avec le code avant/après complet pour chaque catégorie de correctif, se trouve dans [SECURITE-C3-VALIDATION-ENTREES.md](./SECURITE-C3-VALIDATION-ENTREES.md).

# Corriger la validation des entrées (OWASP C3) sur MediAssist

## Contexte

Trois audits parallèles du code (backend Laravel + frontend Next.js) ont identifié des manquements concrets par rapport au contrôle proactif OWASP C3 *"Valider toutes les entrées et gérer les exceptions"*. Sur les quatre catégories trouvées, trois sont retenues pour cette intervention (la 4e — formats de champs comme téléphone/CIN, prix négatifs, `User::$fillable` trop large — reste hors périmètre pour l'instant) :

1. **Upload de fichiers non restreint (critique).** Les 4 endpoints d'upload d'image de fond (`SettingsController::uploadOrdonnanceBackground/uploadFactureBackground/uploadAnalyseBackground/uploadCertificateBackground`) n'ont **aucune règle de validation Laravel** sur le fichier reçu — pas de type MIME, pas de taille limite applicative. Le fichier est stocké sur le disque **`public`** (directement accessible via une URL `/storage/...`) avec un nom dont l'**extension provient du fichier envoyé par le client** (`$file->getClientOriginalExtension()`). Un attaquant authentifié pourrait donc uploader un fichier `quelquechose.php` et, selon la configuration du serveur web, potentiellement le faire exécuter. `CinExtractionController::extract` fait ça correctement (`'file' => ['required','file','image','max:10240']`) — c'est le modèle à suivre.

2. **XSS stockée dans l'impression d'ordonnance (critique) + deux points annexes.** Le nom d'un médicament, la durée d'une prescription, le nom du patient et le nom d'une analyse sont interpolés **sans échappement** dans du HTML ensuite injecté via `dangerouslySetInnerHTML` et `document.write()`, à trois endroits distincts (`components/ordonnance-print-preview.tsx`, `app/appointments/[id]/ordonnance/page.tsx`, `app/appointments/[id]/page.tsx` — ces deux dernières pages dupliquent chacune leur propre logique d'impression). Le certificat et la facture le font déjà correctement (fonction `escapeHtml()` locale) — ce n'est donc pas un problème d'architecture mais un oubli localisé. Le même audit a trouvé deux points annexes du même type, corrigés en même temps car ils réutilisent le même correctif :
   - `components/facture-print-preview.tsx::footerHTML` échappe les jetons `{ville}`/`{date}` mais pas le gabarit `texts.footer` lui-même (texte éditable par le staff).
   - `components/notifications-bell.tsx` fait `router.push(n.link)` avec un champ `link` venant du backend, sans vérifier que c'est un chemin relatif sûr.

3. **Fuite de messages d'erreur bruts (modéré-élevé, ~75 occurrences).** De nombreux blocs `catch` renvoient `$e->getMessage()` (texte d'exception PHP, pouvant contenir des fragments de requêtes SQL, des chemins de fichiers serveur) directement dans la réponse JSON envoyée au client, au lieu de le journaliser côté serveur et de renvoyer un message générique. Concentré sur `AppointmentController` (42 occurrences) et `SettingsController` (12), le reste réparti sur 7 autres contrôleurs.

Objectif : fermer ces trois failles sans casser les fonctionnalités existantes (upload d'images de fond, impression d'ordonnances/analyses, affichage des notifications).

## Décisions validées avec l'utilisateur

- Portée : les 3 catégories ci-dessus (upload, XSS, fuite d'erreurs), pas la 4e (formats de champs / `$fillable`).
- Pour la fuite de messages d'erreur : corriger **toutes** les occurrences (~75), pas seulement les contrôleurs à fort trafic.

## Étape 1 — Restreindre les 4 endpoints d'upload d'image de fond

Fichier : `Backend/MediAssist/app/Http/Controllers/SettingsController.php`, méthodes `uploadOrdonnanceBackground` (ligne 342), `uploadFactureBackground` (399), `uploadAnalyseBackground` (454), `uploadCertificateBackground` (507) — les 4 ont une structure identique.

Pour chacune, ajouter une validation Laravel juste après le contrôle `hasFile`, sur le modèle de `CinExtractionController::extract` :

```php
if (!$request->hasFile('background')) {
    return response()->json(['success' => false, 'message' => 'Aucun fichier reçu'], 400);
}

$request->validate([
    'background' => ['required', 'file', 'mimes:jpg,jpeg,png,webp,pdf', 'max:5120'], // 5 Mo, images + PDF
]);

$file = $request->file('background');
```

Ça bloque toute extension non listée (donc plus de `.php`/`.exe`/`.html`) et impose une taille max applicative (5 Mo au lieu de la seule limite PHP globale de 12 Mo).

## Étape 2 — Corriger la XSS stockée dans l'impression

### 2.1 `Frontend/components/ordonnance-print-preview.tsx`

Ajouter une fonction `escapeHtml()` (copiée du même utilitaire déjà utilisé dans `certificate-print-preview.tsx`/`facture-print-preview.tsx`) et l'appliquer à `patientName`/`dateStr` partout où ils sont interpolés dans `buildPrintHTML()` (lignes 80, 106, 107). `medicationsHTML` n'a pas besoin d'échappement ici — le vrai correctif est à la source (2.2), puisque cette chaîne est déjà du HTML voulu (balises `<div>` intentionnelles).

### 2.2 `Frontend/app/appointments/[id]/ordonnance/page.tsx`

La fonction `getMedicationHTML()` (ligne 203) construit le HTML à partir de `baseName` (nom du médicament) et `duration`/`posology` sans échappement. Ajouter `escapeHtml()` localement et l'appliquer à `baseName` et à chaque élément de `parts` avant `join(', ')` :

```ts
function getMedicationHTML(med: MedicationForm, index: number): string {
  // ... logique existante inchangée jusqu'à la construction de parts/posology ...
  const posology = parts.map(escapeHtml).join(', ')
  return `<div style="margin-bottom:14px;"><div style="font-weight:bold;margin-bottom:2px;">${index + 1} - ${escapeHtml(baseName)} :</div><div style="padding-left:20px;line-height:1.8;">${posology}</div></div>`
}
```

Cette même page a une **deuxième** logique d'impression dupliquée (`handlePrintOrdonnance`, lignes ~287-414) et une pour les analyses (`handlePrintAnalyses`, lignes ~421-469) — appliquer `escapeHtml()` à `patientName` (ligne 287, utilisé lignes 320/350) et à `analysis.name` (ligne 458).

### 2.3 `Frontend/app/appointments/[id]/page.tsx`

Cette page duplique intégralement la même logique (sa propre `getMedicationHTML` locale à la ligne 241 **et** une autre définie en ligne 692, plus deux flux d'impression HTML pour ordonnance/analyses avec `patientName`/`analysis.name` interpolés bruts aux lignes 646-979). Appliquer le même correctif `escapeHtml()` à tous les points d'interpolation identifiés par l'audit (patientName × plusieurs occurrences, analysis.name × plusieurs occurrences, dans les deux fonctions `getMedicationHTML`).

### 2.4 `Frontend/components/facture-print-preview.tsx`

Dans `footerHTML()` (ligne 157), échapper `texts.footer` lui-même avant la substitution des jetons `{ville}`/`{date}` :

```ts
function footerHTML(header: FactureHeaderInfo, dateStr: string, texts: FactureTexts): string {
  let out = escapeHtml(texts.footer)
    .split("{ville}").join(header.city ? escapeHtml(header.city) : "")
    .split("{date}").join(escapeHtml(dateStr))
  out = out.replace(/^\s*—\s*/, "").trim()
  return `<div>${out}</div>`
}
```

(Sûr : `{ville}`/`{date}` ne contiennent aucun caractère HTML spécial, donc les échapper d'abord ne casse pas le `split`/`join` derrière.)

### 2.5 `Frontend/components/notifications-bell.tsx`

Dans `handleOpenItem()` (ligne 108), valider que `n.link` est bien un chemin relatif interne avant de naviguer :

```ts
if (n.link && n.link.startsWith("/")) {
  setOpen(false)
  router.push(n.link)
}
```

## Étape 3 — Supprimer la fuite de messages d'erreur bruts

Fichier par fichier, dans les 9 contrôleurs concernés (`AppointmentController` 42, `SettingsController` 12, `BackupController` 6, `PatientDocumentController` 5, `StatisticsController` 4, `MedicamentReferenceController` 2, `MedecinController` 2, `NewsController` 1 — `ClosedDayController` a déjà le bon pattern, à ne pas toucher), deux motifs distincts trouvés à corriger :

**Motif A** (le plus fréquent, notamment tout `AppointmentController`) : le code journalise déjà correctement (`Log::error(...)`) et renvoie un message générique, mais ajoute *en plus* une clé `'error' => $e->getMessage()` dans la réponse JSON — celle-ci fuit l'exception brute au client. Correctif : supprimer uniquement cette ligne `'error' => $e->getMessage(),`.

```php
// Avant
return response()->json([
    'success' => false,
    'message' => 'Erreur lors du chargement des rendez-vous',
    'error' => $e->getMessage(),
], 500);

// Après
return response()->json([
    'success' => false,
    'message' => 'Erreur lors du chargement des rendez-vous',
], 500);
```

**Motif B** (notamment `SettingsController`) : `'message' => $e->getMessage()` est le SEUL contenu de la réponse — pas de message générique, et souvent aucun `Log::error()` avant. Correctif : remplacer par un message générique et ajouter la journalisation manquante.

```php
// Avant
} catch (\Exception $e) {
    return response()->json(['success' => false, 'message' => $e->getMessage()], 500);
}

// Après
} catch (\Exception $e) {
    \Log::error('SettingsController@<methode> error: ' . $e->getMessage());
    return response()->json(['success' => false, 'message' => 'Erreur serveur'], 500);
}
```

Chaque fichier sera relu avant modification (Motif A/B peuvent coexister ou varier légèrement selon le fichier) pour appliquer le correctif exact adapté à son contexte.

## Vérification

1. **Upload** : tenter d'uploader un fichier `.php` renommé en `.jpg`-mais-en-fait-`.php` (double extension) et un vrai `.exe` sur chacun des 4 endpoints → attendu 422 (validation échouée). Uploader un vrai `.jpg`/`.pdf` de moins de 5 Mo → doit continuer à fonctionner normalement (régression check).
2. **XSS ordonnance** : créer/renommer un médicament avec un nom contenant `<img src=x onerror=alert(1)>`, l'ajouter à une prescription, ouvrir l'aperçu d'impression et imprimer réellement → le texte doit s'afficher littéralement (échappé), aucune exécution de script. Répéter avec un nom de patient et une analyse contenant des caractères `<`/`>`. Vérifier aussi que l'impression fonctionne normalement avec des noms sans caractères spéciaux (pas de régression visuelle).
3. **Erreurs** : forcer une erreur serveur (ex. couper la DB temporairement ou soumettre une donnée invalide qui échappe à la validation) sur un endpoint de chaque contrôleur modifié → la réponse JSON ne doit plus contenir de clé `error`/`message` avec du texte d'exception brut (SQL, chemin de fichier), seulement un message générique en français ; vérifier dans `storage/logs/laravel.log` que le vrai message d'erreur y est bien journalisé.
4. `php artisan route:list` / lint PHP (`php -l`) sur chaque fichier backend modifié, `tsc --noEmit` côté frontend, avant de considérer le travail terminé.

## Documentation

Comme pour le travail A01, produire un document `docs/SECURITE-C3-VALIDATION-ENTREES.md` expliquant le problème, les correctifs et le code avant/après. Vu le volume de l'étape 3 (~75 occurrences), le document présentera les deux motifs (A/B) une seule fois avec un exemple représentatif de chaque, plus la liste exhaustive des fichiers/méthodes touchés — pas 75 diffs individuels répétitifs.
