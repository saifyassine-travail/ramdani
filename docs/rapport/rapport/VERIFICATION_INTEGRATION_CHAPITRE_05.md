# Vérification de l'intégration du chapitre 5 — données et pilotage

## 1. Sources et périmètre

- Source rédactionnelle : `/home/boudans_salah/Téléchargements/ch03-donnees-pilotage-print.html` (4 sections, 17 sous-sections, 27 paragraphes directs, 14 figures, 3 tableaux). Le fichier LaTeX voisin `ch03-donnees-pilotage.tex`, déjà converti, a servi de base technique ; les titres, paragraphes, tableaux, valeurs et légendes ont été comparés à la source HTML.
- Source graphique : les 14 images intégrées à `/home/boudans_salah/Téléchargements/ch03-donnees-pilotage.pdf` ont été extraites sans redessin. Les fichiers PNG séparés référencés par le HTML n'étaient pas disponibles ; l'extraction conserve les pixels des illustrations visibles dans le PDF source. Aucun chiffre n'a été créé pour les graphiques.
- Le fichier fourni `chapitre_03_technologies.tex` ne remplace pas `rapport/chapitres/chapitre_03_technologies.tex`, conformément à la demande. Les deux fichiers ont des empreintes différentes ; le chapitre 3 chargé par `main.tex` reste inchangé.
- Le style réellement chargé par `main.tex` est `style-enset.sty`. Le chemin `styles/style_academique.tex` cité dans la mission n'existe pas dans ce rapport. Aucun package ni réglage de style n'a été ajouté.
- Sauvegarde préalable : `sauvegarde_integration_donnees_pilotage_20261105/` (fichiers appelants, chapitre 4, liste des abréviations et ancien PDF).

## 2. Fichiers créés et modifiés

| Fichier | Opération |
|---|---|
| `chapitres/chapitre_05_donnees_pilotage.tex` | Nouveau chapitre 5, d'après la source HTML et sa conversion LaTeX ; titre adapté à la mission et chemins des images pointant vers `figures/chapitre_05/`. |
| `figures/chapitre_05/*.png` | 14 images extraites du PDF source, une par figure. |
| `main.tex` | Ajout de `\input{chapitres/chapitre_05_donnees_pilotage}` entre la réalisation et la sécurité. |
| `chapitres/chapitre_04_realisation.tex` | Trois paragraphes techniques condensés ; les informations de fonctionnement propres au chapitre 4 sont conservées et trois renvois vers le chapitre 5 sont ajoutés. |
| `parties/liste_abreviations.tex` | Ajout de BR, EAN-13, PBR et PPV, devenus présents dans le rapport. |
| `AUDIT_REDONDANCES_CHAPITRES_04_05_06.md` | Matrice de répartition et de préservation du contenu. |
| `main.pdf` | PDF final recompilé. |

Le chapitre de sécurité reste dans le fichier historique `chapitre_05_securite.tex` et devient automatiquement le **chapitre VI**. La conclusion devient **chapitre VII**. Aucun renommage de ces fichiers n'était nécessaire.

## 3. Figures et tableaux

La correspondance suit l'ordre des 14 images du PDF source, contrôlé visuellement avec les légendes du HTML. Les graphiques de charge et de démographie portent les valeurs illustratives déjà présentes dans ce PDF ; ils ne sont pas présentés comme des mesures faites dans le cabinet.

| N° source | Fichier dans `figures/chapitre_05/` | Sujet | Page du PDF source |
|---:|---|---|---:|
| 1 | `med-sources.png` | CNSS, CNOPS, catalogue et EAN-13 | 2 |
| 2 | `med-pipeline.png` | Chaîne de collecte et chargement | 3 |
| 3 | `med-rapprochement.png` | Score de rapprochement | 3 |
| 4 | `med-equivalence.png` | Trois niveaux d'équivalence | 4 |
| 5 | `med-chiffres.png` | Volumes de la base nationale | 5 |
| 6 | `med-integration.png` | Lecture applicative du schéma `med_ref` | 6 |
| 7 | `stats-flux.png` | Agrégation et cache | 7 |
| 8 | `stats-charge-semaine.png` | Charge hebdomadaire, **illustration** | 8 |
| 9 | `stats-charge-heure.png` | Charge horaire, **illustration** | 8 |
| 10 | `stats-demographie.png` | Âges des patients, **illustration** | 9 |
| 11 | `stats-honnetete.png` | Suppression des anciennes prévisions fictives | 9 |
| 12 | `params-carte.png` | Familles de réglages | 10 |
| 13 | `params-whitelist.png` | Liste blanche de colonnes | 11 |
| 14 | `params-documents.png` | Quatre types de documents personnalisables | 12 |

Les **3 tableaux** du HTML sont présents, dans le même ordre : vues du référentiel (`tab:med-vues`), valeurs par défaut (`tab:params-defaut`) et tarifs des actes (`tab:params-actes`). Les figures possèdent toutes un fichier PNG valide, une légende, un label unique et un renvoi `\ref` dans le texte. Les numéros de figures et tableaux du HTML ont été remplacés par la numérotation LaTeX automatique.

## 4. Vérification des affirmations et des limites

| Donnée ou mécanisme du chapitre | Vérification dans le dépôt | Portée |
|---|---|---|
| 5 030 médicaments, 17 894 lignes de remboursement, 1 471 substances, 5 261 produits remboursés CNSS et 5 196 CNOPS | `scripts/med-scraper/dist/quality_report.txt` et `scripts/med-scraper/README.md:168-172` | Résultat du jeu de données généré, pas preuve d'une installation active dans la base PostgreSQL du cabinet. |
| 7 661 EAN communs et bases égales pour 5 164 des 5 189 lignes comparables | `quality_report.txt` (EAN communs), `scripts/med-scraper/README.md:20-22` (comparaison) | Comparaison du jeu de données disponible ; le décompte 5 164/5 189 n'est pas recalculé ici depuis les fichiers bruts. |
| 73 % des produits du catalogue rattachés | `quality_report.txt` : 3 688/5 030, soit 73,3 % | Le texte HTML arrondit à « près de 73 % ». |
| Score d'au moins 90 pour exposer les montants liés au catalogue | `scripts/med-scraper/schema.sql:257` ; `Backend/MediAssist/app/Http/Controllers/MedicamentReferenceController.php:106,174` | Contrôle présent dans les vues et requêtes examinées. |
| Remboursement = base × taux ; reste à charge borné à zéro ; variante ALD | `scripts/med-scraper/schema.sql:220-248` | Formules de vues SQL, sans preuve de prise en charge réelle d'un patient. |
| Cache de trente minutes ; recettes des visites terminées ; séries temporelles | `Backend/MediAssist/app/Http/Controllers/StatisticsController.php:16-118` | Mécanisme identifié dans le code ; les graphiques repris du PDF restent illustratifs. |
| Comparaison sur trente jours ; charge sur quatre-vingt-dix jours ; patients à relancer après six mois | `StatisticsController.php:194-255` | Calculs du contrôleur, non mesures d'un cabinet réel dans cette mission. |
| Valeurs par défaut du tableau 2 et grille du tableau 3 | `Backend/MediAssist/app/Http/Controllers/SettingsController.php:29-62` | Valeurs renvoyées quand l'utilisateur n'a pas encore de ligne de réglages. |
| Liste blanche des champs et préférences `separate_dosage` / `show_reimbursement` | `SettingsController.php:100-130` ; migration `2026_08_31_000001_add_reference_link_and_dosage_preference.php` | Filtrage des noms de colonnes, sans prétendre remplacer une validation complète des valeurs. |
| Anciennes « prévisions » 85 %, 92 %, 95 % | Commentaire de `StatisticsController.php:183-185` | Historique décrit par le code actuel ; l'ancienne interface n'a pas été rejouée. |

**Nuances conservées.** Le chapitre 4 maintient la réserve sur l'actualité des barèmes et sur les décisions de substitution clinique. `PROJECT_DOCUMENTATION.md:471` précise que le chargeur réinitialise le schéma cible : l'import n'est pas décrit comme une migration incrémentale. Les taux et graphiques du chapitre 5 ne démontrent ni le remboursement d'un dossier particulier ni des résultats expérimentaux locaux.

Définitions vérifiées pour la liste des sigles : [EAN-13 chez GS1](https://support.gs1.org/support/solutions/articles/43000734124-what-is-the-difference-between-a-gs1-gtin-a-barcode-an-ean-and-a-upc-), [PBR dans un document du Conseil de la concurrence marocain](https://conseil-concurrence.ma/wp-content/uploads/2023/10/Avis-du-Conseil-de-la-Concurrence-Num-A.4.20-FR-du-15-01-21-Web_compressed.pdf). Le code du dépôt utilise les champs `PPV-BR` et `PRIX_PBR` pour les deux sources respectives (`scripts/med-scraper/README.md:16-17`).

## 5. Compilation et inspection

- Commande : depuis `rapport/`, `latexmk -xelatex -interaction=nonstopmode -halt-on-error -file-line-error -outdir=/tmp/mediassist_ch05_compile main.tex`, puis copie du PDF validé dans `rapport/main.pdf`.
- Résultat : **129 pages A4**, sans erreur LaTeX ; les chapitres I à VII figurent dans l'ordre prévu. Le nouveau chapitre commence à la page imprimée **73**, la sécurité à **85** et la conclusion à **105**.
- Vérifications de structure : les 14 légendes du nouveau chapitre apparaissent dans la liste des figures ; les 3 légendes de tableaux apparaissent dans la liste des tableaux. Le total compilé est de **93 figures** et **16 tableaux**. Les références croisées du nouveau chapitre et de C4 vers `ch:donnees-pilotage` sont résolues.
- Inspection visuelle : pages physiques **92 à 103** du nouveau chapitre, table des matières, listes et couverture. Figures, tableaux et légendes restent dans les marges ; aucun débordement nouveau n'est signalé dans le chapitre 5. Les trois `Overfull \hbox` du journal concernent le chapitre 3 inchangé. Les sept références d'introduction déjà non résolues avant l'intégration restent signalées ; le contenu de l'introduction n'a pas été modifié.
- Préservation : empreintes SHA-256 inchangées pour le chapitre 3, le chapitre de sécurité, la conclusion et la page de garde. La couverture rendue du nouveau PDF a été comparée pixel pour pixel avec celle du PDF sauvegardé.
