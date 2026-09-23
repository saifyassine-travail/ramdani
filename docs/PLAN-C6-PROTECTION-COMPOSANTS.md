> Statut : **exécuté**. Toutes les étapes (1 à 5) ont été implémentées et vérifiées. Le détail de ce qui a été livré, avec le code avant/après complet et le tableau des vulnérabilités corrigées, se trouve dans [SECURITE-C6-PROTECTION-COMPOSANTS.md](./SECURITE-C6-PROTECTION-COMPOSANTS.md).
>
> Écarts entre le plan et l'exécution, tous documentés dans le fichier ci-dessus :
> - **Versions Docker** : le plan visait `nginx:1.29-alpine` et `redis:8-alpine` ; les tags réellement publiés au moment de l'exécution étaient `nginx:1.31-alpine` et `redis:8.8-alpine` (vérifiés sur Docker Hub).
> - **Syntaxe de l'`overrides` postcss** : npm refuse un littéral qui entre en conflit avec la dépendance directe ; la forme `"postcss": "$postcss"` (référence à la dépendance directe) a été utilisée, avec la dépendance directe alignée sur `^8.5.28`.
> - **Correctif supplémentaire nécessaire** : `@tiptap/pm` était resté en v2 alors que `@tiptap/core` est en v3, ce qui faisait **échouer `npm install` avec `ERESOLVE`**. Son alignement en `^3.31.3` était indispensable pour que l'arbre soit résolvable.
> - **Dependabot** : 7 écosystèmes déclarés au lieu des 5 prévus (ajout de `docker` et `github-actions`).

# Protéger les composants tiers (OWASP C6) sur MediAssist

## Contexte

Trois audits parallèles (PHP/Composer, JS/npm, Python + Docker + CI) ont confronté MediAssist au contrôle proactif OWASP C6 *"Protégez vos composants"* (→ OWASP Top 10 2021 A06 — Composants vulnérables et obsolètes). Le contrôle repose sur deux piliers : **identifier des bibliothèques fiables** (sources sûres, versions reproductibles) et **surveiller/mettre à jour** les paquets en continu. MediAssist est défaillant sur les deux.

Ce qui a été trouvé :

1. **32 advisories de sécurité dans le backend PHP**, toutes dans des dépendances **transitives** (aucune dans les `require` directs), donc corrigeables sans changer les contraintes directes :
   - `guzzlehttp/guzzle` 7.12.0 → 7.15.2 — 9 advisories dont une **haute** (contournement de vérification d'hôte), une fuite de `Proxy-Authorization` vers l'origine, et un **downgrade silencieux d'un proxy HTTPS vers du clair**.
   - `league/commonmark` 2.8.2 → 2.10.x — 10 advisories dont 8 hautes (contournement de filtre **XSS** sur les gestionnaires `on*`, DoS quadratique).
   - `dompdf/dompdf` 3.1.2 → 3.1.6 — **lecture de fichier local via SVG** (CVE-2026-56722), contournement de chroot, DoS.
   - `phpseclib/phpseclib` 3.0.50 → ≥3.0.54 (DoS par amplification d'OID, SSRF via X.509 AIA, HMAC non constant-time), `guzzlehttp/psr7` 2.12.0 → 2.12.3 (confusion d'hôte, injection CRLF), plus `phpunit` et `psy/psysh` côté dev.
2. **Dépendances non bornées / non reproductibles** — le cœur du risque de chaîne d'approvisionnement :
   - `Frontend/package.json` : **36 des 69 dépendances sont en `"latest"`** (les 27 `@radix-ui/react-*`, `react`, `react-dom`, `eslint`, `recharts`, `sonner`, `vaul`…). Chaque `npm install` peut résoudre une version différente — build non reproductible et fenêtre de tir idéale pour un paquet compromis en amont.
   - `Backend/MediAssist/composer.json` : `laravel/octane`, `spiral/roadrunner-cli`, `spiral/roadrunner-http` en `"*"` (aucune borne, une majeure peut passer silencieusement) et `google/apiclient` figé en dur à `2.19.0` (bloque les correctifs de sécurité).
   - Les **3 microservices Python de production** (`extraction-service`, `patient-summary-service`, `whatsapp-reminder-service`) : **18 dépendances, 0 épinglée**, uniquement des `>=`.
   - `docker-compose.yml:132` : `nginx:latest`, et `redis:alpine` (ligne 125) — images non reproductibles.
3. **1 vulnérabilité HIGH côté frontend** : `postcss` 8.5.28 imbriqué sous `next` (GHSA-6g55-p6wh-862q — lecture de fichier arbitraire via `sourceMappingURL`, CVSS 7.5, + traversée de chemin). Le correctif annoncé par npm est `next@16` (majeure risquée) ; un `overrides` permet d'imposer un postcss corrigé sans cette migration.
4. **Aucune surveillance** : pas de CI du tout (ni GitHub Actions, ni GitLab CI, ni Jenkins), pas de Dependabot, pas de Renovate, pas de SBOM, aucun script d'audit. Le dépôt est hébergé sur GitHub (`github.com/saifyassine-travail/ramdani`, branche par défaut `main`), donc Dependabot et Actions sont disponibles.
5. **Deux lockfiles concurrents** dans `Frontend/` : `package-lock.json` et `pnpm-lock.yaml`, tous deux suivis par git et **démontrés désynchronisés** (le pnpm date d'avant le dernier bump de dépendances). Deux graphes de résolution divergents = ce qui est installé dépend du gestionnaire utilisé.

Décisions validées avec l'utilisateur : corriger les vulnérabilités **et** tester ; épingler les 4 périmètres (frontend, backend, Python, Docker) ; mettre en place Dependabot **et** un workflow CI d'audit ; traiter le projet Mobile en **dette documentée** uniquement.

## Étape 1 — Backend PHP : borner les contraintes, puis corriger les 32 advisories

L'ordre compte. Avec `laravel/octane: "*"`, un `composer update` tirerait la dernière majeure disponible ; on borne **d'abord**, on met à jour **ensuite**, pour que l'opération soit déterministe et rejouable.

**1.1 — Borner les contraintes dans `Backend/MediAssist/composer.json`** (valeurs choisies pour préserver exactement ce qui est installé aujourd'hui, relevé dans `composer.lock` : octane v2.17.5, roadrunner-cli v2.7.2, roadrunner-http v4.1.0) :

```json
"google/apiclient": "^2.19",
"laravel/octane": "^2.17",
"spiral/roadrunner-cli": "^2.7",
"spiral/roadrunner-http": "^4.1",
```

**1.2 — Mise à jour ciblée** (et non un `composer update` global, pour garder un diff de lock d'une dizaine de paquets au lieu d'une soixantaine — une régression reste ainsi triviale à isoler) :

```bash
composer update guzzlehttp/guzzle guzzlehttp/psr7 league/commonmark \
  dompdf/dompdf phpseclib/phpseclib phpunit/phpunit psy/psysh \
  --with-dependencies
composer audit
```

`laravel/framework` est contraint par `^12.0` : la majeure 13.x est inatteignable, le framework ne peut bouger que sur un patch de 12.x. Vérifié par ailleurs que `dompdf` et `league/commonmark` ne sont appelés nulle part dans `Backend/MediAssist/app` (les PDF sont générés côté client, aucun rendu Markdown serveur) — le risque fonctionnel de ces deux bumps est donc quasi nul, mais les corriger reste correct puisqu'ils sont installés et atteignables.

## Étape 2 — Frontend : épingler les 36 `"latest"`, corriger postcss, un seul lockfile

**2.1 — Épinglage.** Remplacer chacune des 36 valeurs `"latest"` de `Frontend/package.json` par la version **actuellement résolue**, relevée via `npm ls --depth=0` (ex. `@radix-ui/react-accordion` → `^1.2.12`, `@eslint/js` → `^9.39.2`…). On utilise un caret (`^`) et non un pin exact : les correctifs de sécurité en patch/mineur restent acceptés, mais une majeure ne peut plus passer en douce. Aucune version installée ne change — c'est une opération de traçabilité, pas de mise à jour.

**2.2 — Vulnérabilité HIGH postcss.** Ajouter un champ `overrides` dans `Frontend/package.json` pour forcer le postcss imbriqué de Next vers une version corrigée (`>8.5.22`), sans migrer vers Next 16 :

```json
"overrides": {
  "postcss": "^8.5.29"
}
```
La version exacte sera celle du dernier patch disponible au moment de l'exécution ; `npm install` puis `npm audit` confirmeront que l'advisory disparaît.

**2.3 — Lockfile unique.** Supprimer `Frontend/pnpm-lock.yaml` (désynchronisé, et `package-lock.json` est celui qui reflète l'état réel) pour ne garder qu'une seule source de vérité de résolution.

## Étape 3 — Microservices Python : épingler les 18 dépendances

Fichiers : `Backend/extraction-service/requirements.txt`, `Backend/patient-summary-service/requirements.txt`, `Backend/whatsapp-reminder-service/requirements.txt`.

Docker n'étant pas installé sur cette machine, les versions réellement déployées ne sont pas inspectables ; la résolution se fera via l'API JSON de PyPI (`https://pypi.org/pypi/<paquet>/json`, jointe et vérifiée), en retenant pour chaque paquet **la dernière version qui satisfait la borne déclarée aujourd'hui**. Les bornes hautes existantes sont conservées telles quelles car elles sont motivées — un commentaire dans `extraction-service` explique par exemple que `opencv<5.0` est requis parce qu'OpenCV 5 a supprimé l'API `cv2.CascadeClassifier` dont dépend `face_crop.py`.

Transformation (exemple, `extraction-service`) :
```
# Avant
Django>=5.0,<6.0
gunicorn>=21.2

# Après
Django==5.2.x
gunicorn==23.x.x
```
Les commentaires explicatifs existants sont préservés intégralement. Les répertoires de laboratoire/ML (`radiology-ai`, `radiology-lab`, `summary-lab`) ne sont pas concernés : ce ne sont pas des services de production conteneurisés.

## Étape 4 — Docker : images reproductibles

`docker-compose.yml` — remplacer `nginx:latest` (ligne 132) par une version mineure explicite (`nginx:1.29-alpine`) et `redis:alpine` (ligne 125) par `redis:8-alpine`. Les `Dockerfile` sont déjà correctement tagués (`node:20-alpine`, `php:8.4-fpm`, `python:3.12-slim`) et ne changent pas.

## Étape 5 — Surveillance continue

**5.1 — `.github/dependabot.yml`** (nouveau) : 5 écosystèmes déclarés — `composer` sur `/Backend/MediAssist`, `npm` sur `/Frontend`, `pip` sur les 3 répertoires de microservices Python — en cadence hebdomadaire, avec `open-pull-requests-limit` raisonnable pour ne pas noyer le dépôt.

**5.2 — `.github/workflows/security-audit.yml`** (nouveau) : workflow déclenché sur `push`/`pull_request` vers `main` et en `schedule` hebdomadaire, avec deux jobs — l'un installant PHP + Composer puis lançant `composer audit`, l'autre installant Node puis lançant `npm audit --audit-level=high` dans `Frontend/`. Le workflow échoue si une vulnérabilité de niveau high/critical apparaît, ce qui transforme la surveillance en garde-fou bloquant plutôt qu'en rapport passif.

## Hors périmètre (décidé explicitement)

- **Projet Mobile** — aucun lockfile (ni sur disque ni dans git), aucun `node_modules`, `npm audit` échoue avec `ENOLOCK` : l'arbre de dépendances est **totalement non audité**. Expo SDK 52 accuse 5 majeures de retard et ne reçoit plus de correctifs de sécurité amont (React Native 0.76.9 idem). Documenté comme dette explicite, sans intervention — la migration Expo 52→57 est un chantier à part entière.
- **Migration Next 15 → 16**, `tailwindcss` 3→4, `zod` 3→4 et les autres bumps majeurs frontend : hors sujet sécurité immédiat.
- **Réécriture de l'historique git** pour purger d'anciens secrets : non demandé, opération distincte et risquée.

## Vérification

1. `composer audit` dans `Backend/MediAssist` après l'étape 1 → les advisories guzzle/psr7/commonmark/dompdf/phpseclib/phpunit/psysh doivent avoir disparu ; noter le résiduel éventuel.
2. `composer install --dry-run` et `php artisan about` → confirmer que l'application boote toujours et que la version de Laravel est restée sur 12.x.
3. **Fumée fonctionnelle backend** sur les usages réels des paquets mis à jour (Guzzle est le seul réellement exercé, via la façade `Http`) : `POST /api/extract-cin` → `CinExtractionController::extract` (upload multipart vers le service OCR — le chemin le plus sensible aux changements Guzzle/psr7), `POST /api/patients/{id}/summary` → `PatientSummaryController::summarize`, `GET /api/news` → `NewsController`, et le flux Google Drive `BackupController` + `app/Services/GoogleDriveService.php` (qui combine google/apiclient, guzzle et phpseclib pour la signature JWT).
4. `npm ls --depth=0` avant/après l'étape 2 → **aucune version installée ne doit avoir changé** par l'épinglage seul (preuve que c'est une opération de traçabilité neutre).
5. `npm audit` dans `Frontend/` après l'`overrides` → l'advisory postcss HIGH doit disparaître ; `npm run build` doit continuer à passer.
6. `python3 -m pip install --dry-run -r requirements.txt` sur chaque microservice → confirme que les versions épinglées sont bien installables ensemble (pas de conflit introduit).
7. `git status` final → vérifier qu'aucun fichier inattendu n'a été modifié, et que `Frontend/pnpm-lock.yaml` est bien le seul fichier supprimé.

## Documentation

Comme pour A01, C3 et C5 : produire `docs/SECURITE-C6-PROTECTION-COMPOSANTS.md` (contexte, inventaire des composants, tableau des vulnérabilités corrigées avec CVE/sévérité, et code **avant/après** pour chaque étape), plus `docs/PLAN-C6-PROTECTION-COMPOSANTS.md` reprenant ce plan marqué "exécuté". Vu le volume de l'étape 2 (36 lignes du même motif), le document montrera le motif une fois avec quelques lignes représentatives et la liste exhaustive des paquets épinglés, pas 36 diffs répétitifs.
