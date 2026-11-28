# Vérification de la migration du rapport MediAssist

Date : 4 novembre 2026. Périmètre : projet LaTeX actif piloté par `rapport/main.tex`. La copie intégrale antérieure se trouve dans `../rapport_sauvegarde_avant_reorganisation_20261104/` ; ses 107 fichiers ont été contrôlés par SHA-256 après la migration.

## Comptages avant et après

| Élément | Avant | Après | Contrôle |
|---|---:|---:|---|
| Chapitres numérotés actifs | 13 | 6 | `main.tex` appelle exactement les six nouveaux fichiers. |
| Sections numérotées de premier niveau | 75 | 69 | 69 rubriques de l'architecture demandée ; les 75 titres initiaux sont devenus des sous-sections. |
| Figures | 38 | 38 | 7 environnements `figure` et 31 appels `\capture` ; mêmes blocs et légendes. |
| Tableaux | 18 | 18 | Environnements `table` et `longtable` conservés. |
| Labels explicites des anciens chapitres | 18 | 18 | Labels de chapitre et de section conservés et relocalisés. |
| Labels produits par `\capture` | 31 | 31 | Identifiants inchangés. |
| Citations | 0 | 0 | Aucune bibliographie active dans la version initiale. |
| Pages du PDF | 72 | 74 | Pagination modifiée par la nouvelle structure. |

La figure d'architecture, le diagramme global de cas d'utilisation, le diagramme entité-relation et les quatre diagrammes de séquence restent dans leurs blocs d'origine. Le diagramme entité-relation est classé dans 3.6 « Bases de données », laissant 2.7 « Diagramme de classes global » vide afin de ne pas attribuer un type UML incorrect à la figure.

## Déplacements et modifications structurelles

- Les préliminaires sont maintenant appelées dans l'ordre : garde, remerciements, abstract, résumé, sommaire, figures, tableaux. `parties/listes.tex` contient toujours ces trois listes.
- L'introduction générale demeure indépendante des six chapitres. Ses phrases sur les treize anciens chapitres ont été conservées et sont signalées dans l'évaluation.
- Le chapitre 1 reçoit cadre, objectifs, problématique, rôles et périmètre ; le chapitre 2 reçoit besoins, cas d'utilisation et séquences ; le chapitre 3 reçoit architecture, technologies, base de données, API et déploiement.
- Le chapitre 4 reçoit modules, interface, parcours et contrôles déclarés ; le chapitre 5 reçoit le texte de sécurité initial ; le chapitre 6 reçoit limites, perspectives et corps de l'ancienne conclusion générale.
- Les anciens titres `\section` sont devenus `\subsection` sous les 69 nouveaux titres `\section`. Les anciens titres `\chapter` sont remplacés par les six titres obligatoires. Les labels placés sur les anciennes lignes de titres ont été réattachés aux nouveaux titres correspondants.
- La commande `\addcontentsline{toc}{chapter}{Conclusion générale}` de l'ancienne conclusion étoilée a été retirée de la copie active : le chapitre 6 possède déjà son entrée dans le sommaire. Le texte de la conclusion reste inchangé.
- `main.tex` conserve son préambule à l'identique et remplace seulement la liste des `\input`. Les deux annexes existantes restent après les chapitres.
- Le tableau détaillé de chaque déplacement, y compris les blocs mixtes, figure dans `PLAN_REORGANISATION.md` : 88 blocs issus des treize anciens chapitres, plus le corps de l'ancienne conclusion générale.

## Conservation du contenu

Les 88 blocs issus des chapitres initiaux ont été comparés caractère par caractère avec leur source sauvegardée, hors séparateurs de fin de ligne autour des marqueurs de provenance. Le 89e bloc, la conclusion générale, conserve intégralement ses paragraphes ; seule sa commande structurelle de sommaire a été retirée. Le préambule de `main.tex` est identique. Les 13 anciens fichiers de chapitre et les 10 fichiers `.tex` de `parties/` restent présents dans `rapport/` et sont identiques aux exemplaires sauvegardés. Les figures, tableaux, citations et commandes `\ref` des blocs ont été comparés avant/après : aucune occurrence n'est perdue. Les autres fichiers initiaux, dont la version monolithique, les images de garde, les anciens PDF et le dossier `backup_avant_style/`, sont dans la sauvegarde complète.

Les lignes de titre ont changé uniquement pour former la nouvelle hiérarchie. Des commentaires `% SOURCE-BEGIN`/`% SOURCE-END` délimitent les blocs déplacés pour permettre une nouvelle vérification. Cette vérification établit la conservation des sources LaTeX actives ; elle ne prouve pas l'exactitude des affirmations du rapport ni la présence des images externes manquantes.

## Compilation et références

- Avant migration : `latexmk -xelatex -interaction=nonstopmode -halt-on-error -file-line-error main.tex` réussit ; PDF de 72 pages.
- Après migration : même commande réussit ; `rapport/main.pdf` de 74 pages.
- Le journal final ne contient aucune erreur LaTeX ni référence/citation non résolue. Le sommaire comporte les six chapitres et leurs 69 sections ; listes des figures et tableaux générées.
- La bibliographie est inchangée : aucune commande `\bibliography`, `\addbibresource` ou citation n'était active, donc aucun fichier `references.bib` vide n'a été ajouté.
- Avertissements encore présents : substitution de certaines polices, avertissements de mise en page et 31 messages « Capture manquante ». Le dossier `captures/` n'était pas fourni ; le PDF montre les cadres de remplacement prévus par la macro originale. Un avertissement `xdvipdfmx` sur l'objet de page apparaît aussi. Ces points existaient indépendamment du déplacement des paragraphes.

## Fichiers créés et éléments conservés

- Six nouveaux fichiers `chapitres/chapitre_01_presentation.tex` à `chapitres/chapitre_06_conclusion.tex`.
- `AUDIT_STRUCTURE_INITIALE.md`, `PLAN_REORGANISATION.md`, `EVALUATION_CHAPITRES.md`, `VERIFICATION_MIGRATION.md`.
- Une copie intégrale : `../rapport_sauvegarde_avant_reorganisation_20261104/`.
- `main.tex` et son PDF ont été mis à jour ; aucun ancien fichier source n'a été supprimé.

## Problèmes non résolus

1. Les 31 images de captures sont absentes. Les figures correspondantes ne peuvent pas être validées visuellement.
2. Plusieurs rubriques cibles sont vides, notamment Gantt, cas détaillés, diagramme de classes, MFA et tests de sécurité, apports personnels et compétences. Voir `EVALUATION_CHAPITRES.md`.
3. Le texte initial comporte des informations techniques obsolètes par rapport à `PROJECT_DOCUMENTATION.md` et au code actuel. Il a été conservé intégralement conformément à la mission.
4. Les anciennes références narratives à « treize chapitres » et certaines anticipations déjà réalisées restent dans le texte ; elles demandent une phase de révision rédactionnelle distincte.

**Conclusion du contrôle :** la migration structurelle des sources LaTeX actives est vérifiée, et le nouveau PDF compile. La complétude éditoriale et la validité technique du contenu ne sont pas validées par cette opération.
