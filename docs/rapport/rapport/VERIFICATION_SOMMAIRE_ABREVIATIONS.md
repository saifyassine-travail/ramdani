# Vérification du sommaire et de la liste des abréviations

Ce document conserve l'état vérifié avant l'intégration du nouveau chapitre 5. Depuis cette intégration, la liste contient 56 sigles ; voir `VERIFICATION_INTEGRATION_CHAPITRE_05.md` pour l'état actuel du rapport.

## A. Modifications effectuées

- `main.tex` : insertion de `parties/liste_abreviations.tex` après `parties/listes.tex` et avant `\mainmatter`.
- `style-enset.sty` : ajout de pointillés aux six formats `titletoc` existants (chapitres, sections, sous-sections, sous-sous-sections, figures, tableaux). Le fichier `styles/style_academique.tex` mentionné dans la demande n'est pas utilisé par `main.tex` ; le style effectivement chargé est `style-enset.sty`.
- `parties/liste_abreviations.tex` : nouveau chapitre préliminaire non numéroté, inscrit une seule fois dans la table des matières ; tableau à deux colonnes avec pagination automatique.
- `main.pdf` : recompilation du rapport principal.
- Aucun package ajouté : `titletoc`, `booktabs`, `longtable` et `array` étaient déjà chargés.
- Sauvegarde préalable : `sauvegarde_sommaire_abreviations_20261105/`.

## B. Inventaire des abréviations

Les références `C1` à `C6` désignent respectivement les fichiers `chapitres/chapitre_01_presentation.tex` à `chapitres/chapitre_06_conclusion.tex`. Les numéros après les deux-points sont les lignes du fichier source. Les formes composées présentes dans le texte, comme `AES-256-CBC`, `HMAC-SHA256` et `PBKDF2-SHA-256`, sont expliquées par leurs composants dans la liste.

| Sigle | Définition retenue | Présence dans le rapport |
|---|---|---|
| AES | Advanced Encryption Standard | C5:295 |
| ALD | Affection de longue durée | C2:237 |
| AMO | Assurance maladie obligatoire | C2:208 |
| API | Application Programming Interface | C3:50 |
| ATC | Anatomical Therapeutic Chemical | C2:218 |
| CBC | Cipher Block Chaining | C5:295 |
| CIN | Carte d'identité nationale | C1:243 |
| CNOPS | Caisse nationale des organismes de prévoyance sociale | C2:232 |
| CNSS | Caisse nationale de sécurité sociale | C2:232 |
| CORS | Cross-Origin Resource Sharing | C5:262 |
| CSP | Content Security Policy | C5:250 |
| CSS | Cascading Style Sheets | C3:64 |
| CSV | Comma-Separated Values | C4:198 |
| DCI | Dénomination commune internationale | C2:217 |
| DDR | Date des dernières règles | `figures/chapitre_04/05_consultation.tex`:19 |
| E3C | European Clinical Case Corpus | C4:213 |
| FK | Foreign Key | C6:32 |
| HMAC | Hash-based Message Authentication Code | C5:210 |
| HSTS | HTTP Strict Transport Security | C5:259 |
| HTML | HyperText Markup Language | C4:123 |
| HTTP | HyperText Transfer Protocol | C3:46 |
| HTTPS | HyperText Transfer Protocol Secure | C5:254 |
| IA | Intelligence artificielle | C1:419 |
| IP | Internet Protocol | C5:132 |
| IV | Initialization Vector | C5:295 |
| JPEG | Joint Photographic Experts Group | C4:78 |
| JSON | JavaScript Object Notation | C4:76 |
| KPI | Key Performance Indicator | `figures/chapitre_04/02_statistiques.tex`:17 |
| LLM | Large Language Model | `parties/abstract.tex`:5 ; `parties/resume.tex`:7 |
| MFA | Multi-Factor Authentication | C5:74 |
| MIME | Multipurpose Internet Mail Extensions | C5:197 |
| OCR | Optical Character Recognition | C4:76 |
| ORM | Object-Relational Mapping | C3:50 |
| OWASP | Open Worldwide Application Security Project | C5:264 |
| PBKDF2 | Password-Based Key Derivation Function 2 | C5:295 |
| PDF | Portable Document Format | C4:8 |
| PHP | PHP: Hypertext Preprocessor | C3:50 |
| PMC | PubMed Central, dans `PMC-Patients` | C4:213 |
| PNG | Portable Network Graphics | C4:78 |
| QR | Quick Response | C5:82 |
| REST | Representational State Transfer | C3:54 |
| SHA-256 | Secure Hash Algorithm, 256 bits | C5:295 |
| SMS | Short Message Service | C1:230 |
| SQL | Structured Query Language | C3:240 |
| SVG | Scalable Vector Graphics | C5:82 |
| TLS | Transport Layer Security | C6:60 |
| TOTP | Time-based One-Time Password | C5:82 |
| UI | User Interface | C3:165 |
| URI | Uniform Resource Identifier | C5:82 |
| URL | Uniform Resource Locator | C5:199 |
| XML | Extensible Markup Language | C5:254 |
| XSS | Cross-Site Scripting | C5:250 |

## C. Vérification du contenu

- **52 abréviations distinctes** retenues, classées par ordre alphabétique ; une seule entrée par sigle malgré les occurrences dans plusieurs chapitres.
- Sigles nécessitant une vérification contextuelle : `DDR` et `KPI` apparaissent seulement dans les diagrammes TikZ du chapitre 4 ; `DDR` signifie bien « date des dernières règles » dans le contexte clinique. `E3C` et `PMC` désignent ici les corpus cités dans C4:213 ; `IV` désigne le vecteur d'initialisation de C5:295. Aucun de ces cas ne reste sans définition.
- `RBAC` apparaît dans un **nom de fichier source** (`controle_rbac.tex`) mais pas dans le contenu affiché du rapport ; il est donc exclu. `JWT`, `MVC`, `SSRF`, `NLP`, `RAG`, `DNS`, `SMTP`, `CRUD` et `CI/CD` sont des exemples de la demande absents du rapport compilé. `DH` et `MG` sont des unités usuelles ; `ABIP` et `ARIPIPHI` sont des noms de produits ; `POST`, `PUT` et `DENY` sont des méthodes ou valeurs, pas des sigles à développer ici. Les chiffres romains des chapitres et les mots en capitales de la couverture sont exclus.
- Sources externes utilisées pour lever les ambiguïtés des noms et domaines spécialisés : [E3C, site du projet](https://e3c.fbk.eu/about), [PMC-Patients, site du corpus](https://pmc-patients.github.io/), [ATC, OMS](https://www.who.int/tools/atc-ddd-toolkit/atc-classification/), [OWASP, site officiel](https://owasp.org/about), [DDR, Haute Autorité de santé](https://www.has-sante.fr/jcms/c_268139/fr/evaluation-de-l-interet-du-depistage-de-l-infection-a-cytomegalovirus-chez-la-femme-enceinte-rapport).

## D. Vérification LaTeX

- Moteur et commande : depuis `rapport/`, `latexmk -xelatex -interaction=nonstopmode -halt-on-error -file-line-error main.tex` (les essais intermédiaires ont utilisé `-outdir=/tmp/mediassist_abbrev_final`). `latexmk` a exécuté les passes nécessaires à l'actualisation du sommaire.
- Résultat final : PDF A4 de **111 pages** contre **109 pages** avant l'insertion. La liste des abréviations occupe les pages physiques 16–17, numérotées `xv`–`xvi` ; l'introduction suit à la page physique 18 et conserve la numérotation arabe `1`.
- Pages préliminaires inspectées : couverture 1, table des matières 5 et 10, liste des figures 11 et 14, liste des tableaux 15, liste des abréviations 16–17, introduction 18. Les pointillés, retraits et numéros à droite sont visibles. Sur une légende de figure presque aussi longue que la ligne disponible (figure 71), la liaison se réduit à zéro point ; le numéro reste aligné à droite et la légende demeure intacte. Les légendes sur plusieurs lignes restent lisibles.
- La table des matières contient **une seule** entrée « Liste des abréviations et acronymes » avec numéro romain `xv`. Les chapitres I à VI gardent leur ordre et leur numérotation. Les figures et tableaux figurent toujours dans leurs listes.
- La compilation réussit sans erreur. Le journal contient **7 avertissements de références non résolues**, pour les étiquettes `ch:cadre`, `ch:archi`, `ch:techno`, `ch:modules`, `ch:bd`, `ch:api` et `ch:perspectives` de l'introduction préexistante ; ils étaient déjà présents dans la compilation de référence. `latexmk` en comptabilise 8 dans son résumé. Les avertissements de police et certaines boîtes insuffisamment remplies proviennent aussi des sources préexistantes. Aucun contenu de chapitre n'a été retouché pour ces avertissements.

## E. Préservation

- Aucune modification des six chapitres, de l'introduction, de la conclusion, des annexes, des tableaux, des figures, des diagrammes ou des légendes. Les empreintes SHA-256 des fichiers sous `chapitres/` et `figures/` ont été comparées avant et après les modifications.
- La couverture rendue avant et après est **identique pixel pour pixel** à 100 ppp (même empreinte SHA-256 : `ff2c92f169012313eda0118e5789e19dd05e1d5d155196bcf00cfbe6578105ae`). Le fichier source de la page de garde est inchangé.
- Hors `main.tex` et la nouvelle liste, le style académique n'a été modifié que dans la configuration `titletoc` des trois listes visées.
