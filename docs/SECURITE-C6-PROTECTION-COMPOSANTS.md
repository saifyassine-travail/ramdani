# Sécurité — OWASP C6 : Protéger les composants tiers

## 1. Contexte

OWASP Proactive Control C6 repose sur deux piliers : **identifier des bibliothèques fiables** (sources sûres, versions maîtrisées et reproductibles) et **surveiller puis mettre à jour** les paquets en continu, car de nouvelles failles sont publiées quotidiennement (CVE/NVD). Il prévient OWASP Top 10 2021 **A06 — Composants vulnérables et obsolètes**.

Trois audits parallèles (PHP/Composer, JS/npm, Python + Docker + CI) ont montré que MediAssist était défaillant sur les deux piliers : 32 advisories de sécurité actives côté PHP, 1 vulnérabilité HIGH côté frontend, 57 dépendances sans version maîtrisée, et **aucun** outil de surveillance (pas de CI, pas de Dependabot, pas de SBOM).

## 2. Inventaire des composants

| Écosystème | Emplacement | Composants directs | Lockfile |
|---|---|---|---|
| Composer (PHP 8.2+, Laravel 12) | `Backend/MediAssist` | 13 prod + 7 dev (151 paquets résolus) | `composer.lock` ✅ suivi |
| npm (Next.js 15) | `Frontend` | 69 prod + 5 dev (433 paquets résolus) | `package-lock.json` ✅ suivi |
| pip (Django 5) | `Backend/extraction-service` | 8 | ❌ aucun |
| pip (Django 5) | `Backend/patient-summary-service` | 4 | ❌ aucun |
| pip (Django 5) | `Backend/whatsapp-reminder-service` | 6 | ❌ aucun |
| npm (Expo 52) | `Mobile` | 31 prod + 9 dev | ❌ aucun — voir §8 |
| Docker | `docker-compose.yml` + 6 `Dockerfile` | 9 images | n/a |

## 3. Vulnérabilités corrigées (backend PHP)

`composer audit` remontait **32 advisories**, toutes dans des dépendances **transitives** — aucune dans les `require` directs. Elles étaient donc corrigeables sans changer une seule contrainte directe.

| Paquet | Avant | Après | Advisories | Gravité maximale |
|---|---|---|---|---|
| `guzzlehttp/guzzle` | 7.12.0 | **7.15.5** | 9 | **Haute** — contournement de vérification d'hôte (CVE-2026-69246), downgrade silencieux d'un proxy HTTPS vers du clair (CVE-2026-55568), fuite de `Proxy-Authorization` vers l'origine |
| `league/commonmark` | 2.8.2 | **2.10.3** | 10 | **Haute** ×8 — contournement du filtre **XSS** sur les gestionnaires `on*`, DoS quadratique (CVE-2026-71488) |
| `dompdf/dompdf` | 3.1.2 | **3.1.6** | 6 | **Lecture de fichier local via SVG** (CVE-2026-56722), contournement de chroot, DoS |
| `phpseclib/phpseclib` | 3.0.50 | **3.0.57** | 3 | **Haute** — DoS par amplification d'OID (CVE-2026-44167), SSRF via X.509 AIA, HMAC non constant-time |
| `guzzlehttp/psr7` | 2.12.0 | **2.13.1** | 2 | Confusion d'hôte (CVE-2026-59882), injection CRLF |
| `phpunit/phpunit` *(dev)* | 11.5.39 | **11.5.56** | 1 | **Haute** — désérialisation non sûre |
| `psy/psysh` *(dev, via tinker)* | 0.12.10 | **0.12.24** | 1 | Élévation de privilèges locale via `.psysh.php` |

**Résultat : `composer audit` → « No security vulnerability advisories found ».**

### Méthode — l'ordre des opérations compte

Avec `laravel/octane: "*"` (aucune borne), un `composer update` aurait pu tirer n'importe quelle majeure future. Les contraintes ont donc été **bornées d'abord**, la mise à jour lancée **ensuite**, pour une opération déterministe et rejouable.

Une mise à jour **ciblée** a été préférée à un `composer update` global : le diff du lock reste d'une dizaine de paquets au lieu d'une soixantaine, ce qui rend toute régression triviale à isoler.

```bash
composer update guzzlehttp/guzzle guzzlehttp/psr7 league/commonmark \
  dompdf/dompdf phpseclib/phpseclib phpunit/phpunit psy/psysh \
  --with-dependencies
```

`laravel/framework` est contraint par `^12.0` : la majeure 13.x est inatteignable par construction. **Vérifié après coup : Laravel est resté exactement sur 12.62.0 et `laravel/octane` sur 2.17.5** — aucun mouvement non souhaité.

## 4. Dépendances non maîtrisées → versions bornées

### 4.1 Backend — contraintes non bornées

Trois paquets étaient déclarés en `"*"` (n'importe quelle version, y compris une majeure future avec rupture d'API) et un était figé en dur, ce qui **bloquait la réception des correctifs de sécurité**.

`Backend/MediAssist/composer.json` — **avant** :
```json
"google/apiclient": "2.19.0",
"halaxa/json-machine": "^1.2",
"laravel/framework": "^12.0",
"laravel/octane": "*",
"laravel/sanctum": "^4.2",
"laravel/socialite": "^5.24",
"laravel/tinker": "^2.10.1",
"predis/predis": "^3.3",
"spiral/roadrunner-cli": "*",
"spiral/roadrunner-http": "*"
```

**après** (bornes choisies pour préserver exactement les versions installées : octane 2.17.5, roadrunner-cli 2.7.2, roadrunner-http 4.1.0) :
```json
"google/apiclient": "^2.19",
"halaxa/json-machine": "^1.2",
"laravel/framework": "^12.0",
"laravel/octane": "^2.17",
"laravel/sanctum": "^4.2",
"laravel/socialite": "^5.24",
"laravel/tinker": "^2.10.1",
"predis/predis": "^3.3",
"spiral/roadrunner-cli": "^2.7",
"spiral/roadrunner-http": "^4.1"
```

### 4.2 Frontend — 36 dépendances en `"latest"`

**36 des 69 dépendances** étaient déclarées `"latest"`. Chaque `npm install` pouvait donc résoudre une version différente : build non reproductible, et fenêtre d'exposition maximale si un paquet amont est compromis (le `"latest"` récupère la version malveillante dès sa publication, sans revue ni décision humaine).

Chacune a été remplacée par la version **actuellement résolue**, relevée dans `node_modules`, avec un caret (`^`) : les correctifs de sécurité en patch/mineur restent acceptés automatiquement, mais une majeure ne peut plus passer en douce.

`Frontend/package.json` — **avant** (extrait représentatif) :
```json
"@eslint/js": "latest",
"@radix-ui/react-accordion": "latest",
"@radix-ui/react-alert-dialog": "latest",
"cmdk": "latest",
"react": "latest",
"react-dom": "latest",
"recharts": "latest",
"sonner": "latest",
"vaul": "latest",
```

**après** :
```json
"@eslint/js": "^9.39.2",
"@radix-ui/react-accordion": "^1.2.12",
"@radix-ui/react-alert-dialog": "^1.1.15",
"cmdk": "^1.1.1",
"react": "^19.2.3",
"react-dom": "^19.2.3",
"recharts": "^3.6.0",
"sonner": "^2.0.7",
"vaul": "^1.1.2",
```

Liste exhaustive des 36 paquets épinglés et de leur version retenue :

| Paquet | Version | Paquet | Version |
|---|---|---|---|
| `@eslint/js` | ^9.39.2 | `@radix-ui/react-slot` | ^1.2.4 |
| `@radix-ui/react-accordion` | ^1.2.12 | `@radix-ui/react-switch` | ^1.2.6 |
| `@radix-ui/react-alert-dialog` | ^1.1.15 | `@radix-ui/react-tabs` | ^1.1.13 |
| `@radix-ui/react-aspect-ratio` | ^1.1.8 | `@radix-ui/react-toast` | ^1.2.15 |
| `@radix-ui/react-avatar` | ^1.1.11 | `@radix-ui/react-toggle` | ^1.1.10 |
| `@radix-ui/react-checkbox` | ^1.3.3 | `@radix-ui/react-toggle-group` | ^1.1.11 |
| `@radix-ui/react-collapsible` | ^1.1.12 | `@radix-ui/react-tooltip` | ^1.2.8 |
| `@radix-ui/react-context-menu` | ^2.2.16 | `cmdk` | ^1.1.1 |
| `@radix-ui/react-dialog` | ^1.1.15 | `embla-carousel-react` | ^8.6.0 |
| `@radix-ui/react-dropdown-menu` | ^2.1.16 | `eslint` | ^9.39.2 |
| `@radix-ui/react-hover-card` | ^1.1.15 | `eslint-plugin-react-hooks` | ^7.0.1 |
| `@radix-ui/react-label` | ^2.1.8 | `eslint-plugin-react-refresh` | ^0.4.26 |
| `@radix-ui/react-menubar` | ^1.1.16 | `geist` | ^1.5.1 |
| `@radix-ui/react-navigation-menu` | ^1.2.14 | `input-otp` | ^1.4.2 |
| `@radix-ui/react-popover` | ^1.1.15 | `next-themes` | ^0.4.6 |
| `@radix-ui/react-progress` | ^1.1.8 | `react` | ^19.2.3 |
| `@radix-ui/react-radio-group` | ^1.3.8 | `react-day-picker` | ^9.13.0 |
| `@radix-ui/react-scroll-area` | ^1.2.10 | `react-dom` | ^19.2.3 |
| `@radix-ui/react-select` | ^2.2.6 | `react-hook-form` | ^7.70.0 |
| `@radix-ui/react-separator` | ^1.1.8 | `react-hot-toast` | ^2.6.0 |
| `@radix-ui/react-slider` | ^1.3.6 | `react-resizable-panels` | ^4.2.0 |
| — | — | `recharts` | ^3.6.0 |
| — | — | `sonner` | ^2.0.7 |
| — | — | `vaul` | ^1.1.2 |

**Vérifié : aucune version installée n'a changé** du fait de l'épinglage (contrôle par échantillon avant/après). C'est une opération de traçabilité, pas de mise à jour.

### 4.3 Frontend — vulnérabilité HIGH `postcss`

`npm audit` signalait une vulnérabilité **HIGH** : la copie de `postcss` imbriquée sous `next` était en **8.4.31** (plage vulnérable `<=8.5.22`) — GHSA-6g55-p6wh-862q, *lecture de fichier arbitraire via un `sourceMappingURL` contrôlé par l'attaquant* (CVSS 7.5), plus une traversée de chemin et deux XSS.

Le correctif annoncé par npm était `next@16` — une migration majeure risquée. Un champ `overrides` permet d'imposer la version corrigée sans cette migration :

**avant** :
```json
    "postcss": "^8.5.6",
```
*(aucun champ `overrides` — la copie imbriquée de Next restait en 8.4.31)*

**après** :
```json
    "postcss": "^8.5.28",
```
```json
  "overrides": {
    "postcss": "$postcss"
  }
```

La syntaxe `$postcss` fait référence à la dépendance directe : npm refuse un `overrides` littéral qui entrerait en conflit avec elle, et cette forme garantit que les deux restent alignées à jamais.

**Résultat : la copie imbriquée a été éliminée** (tout l'arbre utilise désormais la racine en 8.5.28) et `npm audit` → **0 vulnérabilité**.

### 4.4 Frontend — alignement `@tiptap/pm` (correctif nécessaire)

La migration de l'éditeur TipTap vers la v3 (déjà engagée) était **incomplète** : `@tiptap/core` était en 3.31.3 mais `@tiptap/pm` déclaré en `^2.27.2`, alors que `@tiptap/core@3.31.3` exige la version pair `@tiptap/pm@3.31.3`. Conséquence : **`npm install` échouait avec `ERESOLVE`** — l'arbre de dépendances n'était plus résolvable, ce qui est en soi une rupture de reproductibilité.

**avant** :
```json
"@tiptap/pm": "^2.27.2",
```
**après** :
```json
"@tiptap/pm": "^3.31.3",
```

Vérifié avant modification qu'**aucun code applicatif n'importe `@tiptap/pm` directement** (`grep` sur tout le frontend) — c'est uniquement le bundle ProseMirror exigé par `@tiptap/core`. L'alignement est donc sans impact fonctionnel, et le build de la page `/letters` (qui utilise l'éditeur) passe.

### 4.5 Frontend — un seul lockfile

`Frontend/` contenait **deux lockfiles concurrents** suivis par git, `package-lock.json` et `pnpm-lock.yaml`, **démontrés désynchronisés** (le pnpm datait d'avant le dernier changement de dépendances). Deux graphes de résolution divergents signifient que ce qui est réellement installé dépend du gestionnaire utilisé — l'audit d'un des deux ne dit alors rien de ce qui tourne.

`pnpm-lock.yaml` a été supprimé ; `package-lock.json`, qui reflète l'état réel, reste l'unique source de vérité.

### 4.6 Microservices Python — 18 dépendances non épinglées

Les 3 microservices de production ne déclaraient **aucune version épinglée**, uniquement des `>=` : chaque reconstruction d'image récupérait ce qui était publié ce jour-là.

`Backend/extraction-service/requirements.txt` — **avant** :
```
Django>=5.0,<6.0
djangorestframework>=3.15,<4.0
# <5.0: opencv 5.x dropped the classic cv2.CascadeClassifier Haar-cascade API
# that face_crop.py relies on for offline, model-free face detection.
opencv-python-headless>=4.9,<5.0
numpy>=1.26
python-dotenv>=1.0
gunicorn>=21.2
# pytesseract/Pillow: only used by the Tesseract FALLBACK OCR engine now
# (tesseract_ocr.py) — the primary engine (ollama_ocr.py) talks to Ollama's
# HTTP API directly via stdlib urllib, no extra package needed for that.
pytesseract>=0.3.10
Pillow>=10.0
```

**après** :
```
Django==5.2.17
djangorestframework==3.18.1
# <5.0: opencv 5.x dropped the classic cv2.CascadeClassifier Haar-cascade API
# that face_crop.py relies on for offline, model-free face detection.
opencv-python-headless==4.14.0.94
numpy==2.5.3
python-dotenv==1.2.3
gunicorn==26.2.0
# pytesseract/Pillow: only used by the Tesseract FALLBACK OCR engine now
# (tesseract_ocr.py) — the primary engine (ollama_ocr.py) talks to Ollama's
# HTTP API directly via stdlib urllib, no extra package needed for that.
pytesseract==0.3.13
Pillow==12.3.0
```

`Backend/patient-summary-service/requirements.txt` — **avant** / **après** :
```
Django>=5.0,<6.0          →  Django==5.2.17
psycopg2-binary>=2.9      →  psycopg2-binary==2.9.13
python-dotenv>=1.0        →  python-dotenv==1.2.3
gunicorn>=21.2            →  gunicorn==26.2.0
```

`Backend/whatsapp-reminder-service/requirements.txt` — **avant** / **après** :
```
Django>=5.0,<6.0          →  Django==5.2.17
psycopg2-binary>=2.9      →  psycopg2-binary==2.9.13
requests>=2.31            →  requests==2.34.2
APScheduler>=3.10,<4.0    →  APScheduler==3.11.3
python-dotenv>=1.0        →  python-dotenv==1.2.3
gunicorn>=21.2            →  gunicorn==26.2.0
```

**Méthode** : Docker n'étant pas installé sur la machine de travail, les versions réellement déployées n'étaient pas inspectables. Chaque version retenue est **la dernière version stable satisfaisant la borne déjà déclarée**, résolue via l'API JSON de PyPI — c'est-à-dire exactement ce qu'une reconstruction d'image installait déjà aujourd'hui. L'épinglage fige donc le comportement actuel au lieu de le modifier. Les bornes hautes motivées sont conservées (`opencv < 5.0`), ainsi que tous les commentaires explicatifs existants.

**Vérifié** : `pip install --dry-run` dans un environnement virtuel isolé résout les trois fichiers sans aucun conflit.

## 5. Images Docker reproductibles

`docker-compose.yml` utilisait un tag flottant `:latest` — la définition même d'un build non reproductible, et un vecteur d'introduction silencieuse d'une image compromise ou régressée.

**avant** :
```yaml
  redis:
    image: redis:alpine
    container_name: redis_cache
```
```yaml
  nginx:
    image: nginx:latest
    container_name: nginx_proxy
```

**après** :
```yaml
  redis:
    image: redis:8.8-alpine
    container_name: redis_cache
```
```yaml
  nginx:
    image: nginx:1.31-alpine
    container_name: nginx_proxy
```

Les 6 `Dockerfile` étaient déjà correctement tagués (`node:20-alpine`, `php:8.4-fpm`, `python:3.12-slim`) et n'ont pas été modifiés.

## 6. Surveillance continue

Le projet n'avait **aucune CI** et aucun outil de veille. Deux fichiers ont été créés — c'est le pilier « surveiller et mettre à jour » de C6, celui qui empêche la situation de se reproduire dans six mois.

### 6.1 `.github/dependabot.yml` (nouveau)

Déclare les **7 écosystèmes** du dépôt en cadence hebdomadaire ; Dependabot ouvre automatiquement une pull request dès qu'une mise à jour (a fortiori de sécurité) est disponible :

```yaml
version: 2

updates:
  - package-ecosystem: composer
    directory: /Backend/MediAssist
    schedule:
      interval: weekly
    open-pull-requests-limit: 5

  - package-ecosystem: npm
    directory: /Frontend
    schedule:
      interval: weekly
    open-pull-requests-limit: 5

  - package-ecosystem: pip
    directory: /Backend/extraction-service
    schedule:
      interval: weekly
    open-pull-requests-limit: 3
  # … idem pour patient-summary-service et whatsapp-reminder-service

  - package-ecosystem: docker
    directory: /
    schedule:
      interval: weekly
    open-pull-requests-limit: 3

  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
    open-pull-requests-limit: 3
```

### 6.2 `.github/workflows/security-audit.yml` (nouveau)

Workflow d'audit déclenché sur `push`/`pull_request` vers `main` **et** chaque lundi matin (une faille publiée après le dernier commit est ainsi détectée sans attendre le prochain push). Le job **échoue** si une vulnérabilité high/critical apparaît : la surveillance devient un garde-fou bloquant, pas un rapport passif qu'on oublie de lire.

```yaml
name: Security audit

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
  schedule:
    # Every Monday at 06:00 UTC — catches advisories published since the last push.
    - cron: '0 6 * * 1'

jobs:
  composer-audit:
    name: Composer audit (Laravel backend)
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: shivammathur/setup-php@v2
        with:
          php-version: '8.2'
          tools: composer
      - name: Audit PHP dependencies
        working-directory: Backend/MediAssist
        run: composer audit --no-interaction

  npm-audit:
    name: npm audit (Next.js frontend)
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: npm
          cache-dependency-path: Frontend/package-lock.json
      - name: Audit JS dependencies
        working-directory: Frontend
        run: npm audit --audit-level=high
```

Les deux commandes fonctionnent à partir des seuls lockfiles suivis (`composer.lock`, `package-lock.json`) : aucune installation de dépendances n'est nécessaire, le workflow reste rapide.

### 6.3 Script d'audit local

Un raccourci a été ajouté à `Frontend/package.json` pour lancer le même contrôle en local :

**avant** :
```json
  "scripts": {
    "build": "next build",
    "dev": "next dev --turbopack",
    "lint": "eslint .",
    "start": "next start"
  },
```
**après** :
```json
  "scripts": {
    "build": "next build",
    "dev": "next dev --turbopack",
    "lint": "eslint .",
    "start": "next start",
    "audit": "npm audit --audit-level=high"
  },
```

## 7. Vérifications effectuées

| Contrôle | Résultat |
|---|---|
| `composer audit` (backend) | ✅ « No security vulnerability advisories found » (32 → 0) |
| `npm audit` (frontend) | ✅ 0 vulnérabilité (1 HIGH → 0) |
| `php artisan about` | ✅ L'application boote — Laravel resté en **12.62.0**, octane en **2.17.5** |
| Façade `Http` / Guzzle 7.15 | ✅ Requête HTTPS réelle → 200, JSON correctement décodé |
| `Http::attach` (multipart) | ✅ Upload de fichier réel → 200, fichier bien reçu côté serveur — c'est le chemin de `CinExtractionController::extract`, le plus sensible aux changements Guzzle/psr7 |
| `npm run build` (frontend) | ✅ Build de production complet, toutes les routes compilent (dont `/letters`, qui utilise TipTap) |
| Versions installées avant/après épinglage | ✅ Inchangées (échantillon `react`, `react-dom`, `recharts`, `sonner`, `vaul`, `@radix-ui/react-dialog`) |
| `pip install --dry-run` × 3 services | ✅ Résolution sans conflit dans un venv isolé |
| YAML Dependabot + workflow | ✅ Syntaxe valide (7 écosystèmes, 2 jobs) |
| `php artisan test` | ⚠️ 1 passé, 1 échoué — `ExampleTest` (scaffolding Laravel par défaut) attend une page d'accueil `/` qui n'a jamais existé dans ce projet API. **Échec préexistant vérifié sur la version commitée**, sans rapport avec C6. |

## 8. Hors périmètre (décidé explicitement)

- **Projet Mobile** — dette la plus importante restante. **Aucun lockfile** (ni sur disque ni dans git) et aucun `node_modules` : `npm audit` y échoue avec `ENOLOCK`, l'arbre de dépendances est donc **totalement non audité**, et chaque installation résout à nouveau des plages `~`/`^` sans garantie de reproductibilité. Par ailleurs **Expo SDK 52** accuse 5 majeures de retard (57 actuelle) et **ne reçoit plus de correctifs de sécurité amont**, de même que React Native 0.76.9. La remise à niveau (générer un lockfile puis migrer Expo 52→57) est un chantier à part entière, à planifier.
- **Migrations majeures frontend** : Next 15→16, `tailwindcss` 3→4, `zod` 3→4, `typescript` 5→7. Aucune n'est requise pour la sécurité une fois l'`overrides` postcss en place.
- **Réécriture de l'historique git** pour purger les secrets anciennement commités : opération distincte et risquée, non demandée.
- **SBOM automatisée** (CycloneDX/SPDX) et OWASP Dependency-Track : la surveillance mise en place (Dependabot + audit CI) couvre le besoin à l'échelle actuelle du projet ; une SBOM formelle serait l'étape suivante pour un déploiement en production réglementé.
