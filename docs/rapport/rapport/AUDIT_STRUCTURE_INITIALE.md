# Audit de la structure initiale

Date : 4 novembre 2026. Source : copie intacte `../rapport_sauvegarde_avant_reorganisation_20261104/`.

## Entrée et compilation

- Fichier actif : `rapport/main.tex` ; classe `report`, style `style-enset.sty`, moteur XeLaTeX via `latexmk -xelatex`.
- `rapport/rapport_pfa_mediassist.tex` est une version monolithique conservée, non appelée par `main.tex`.
- Dépendances actives : `parties/page_de_garde.tex`, `remerciements.tex`, `resume.tex`, `abstract.tex`, `listes.tex`, `introduction_generale.tex`, 13 fichiers `chapitres/*.tex`, `conclusion_generale.tex`, deux annexes, `style-enset.sty`, images de la page de garde.
- Préliminaires initiales : garde, remerciements, résumé, abstract, sommaire, liste des figures, liste des tableaux.
- Bibliographie : aucun fichier `.bib` actif et aucune commande de citation repérée dans les fichiers actifs.
- Compilation initiale : réussite, 72 pages ; avertissements de polices et captures absentes.

## Comptages des fichiers actifs

| Élément | Nombre |
|---|---:|
| Chapitres | 13 |
| Sections | 75 |
| Sous sections | 0 |
| Figures | 38 |
| Tableaux | 18 |
| Labels | 18 |
| Citations | 0 |
| References croisees | 33 |

## Arborescence logique

| Fichier | Chapitre initial et sections |
|---|---|
| `chapitres/01_cadre_general.tex` | **Cadre général du projet** ; Contexte et problématique ; Organisme d'accueil ; Objectifs et solution proposée ; Utilisateurs et limites de périmètre ; Périmètre du rapport ; Méthode et niveau de preuve |
| `chapitres/02_analyse_des_besoins.tex` | **Analyse des besoins** ; Besoins fonctionnels ; Besoins non fonctionnels ; Acteurs et cas d'utilisation |
| `chapitres/03_architecture_technique.tex` | **Architecture technique** ; Vue globale ; Frontend Next.js ; Backend Laravel ; Données et communication |
| `chapitres/04_technologies_utilisees.tex` | **Technologies utilisées** ;  |
| `chapitres/05_modules_fonctionnels.tex` | **Modules fonctionnels** ; Comptes, profil et installation ; Administration des utilisateurs, rôles et permissions ; Patients et dossier longitudinal ; Rendez-vous, contrôles et file d'attente ; Consultation et données cliniques ; Ordonnances et demandes d'analyses ; Médicaments et référentiel national ; Catalogue des analyses ; Stock ; Pièces jointes, certificats et lettres ; Suivi financier et factures imprimables ; Tableaux de bord et statistiques ; Messagerie interne ; Notifications internes et journal d'activité ; Rappels WhatsApp ; Résumé du dossier patient par IA ; Paramètres et jours de fermeture ; Exports, sauvegardes et liaison Drive ; Actualités médicales et cas cliniques de référence |
| `chapitres/06_base_de_donnees.tex` | **Base de données** ; Modèle clinique ; Administration et fonctions transversales ; Référentiel pharmaceutique et journal des rappels ; Migrations ; Diagramme entité-relation |
| `chapitres/07_architecture_des_api.tex` | **Architecture des API** ; Organisation et traitement ; Identité et comptes ; Routes métier ; Services Python ; Contrats et gestion des erreurs |
| `chapitres/08_securite_applicative.tex` | **Sécurité applicative** ; Authentification ; Contrôle d'accès ; Validation des entrées ; Chiffrement et pseudonymisation ; Protection HTTP et infrastructure ; Constats prioritaires |
| `chapitres/09_interface_utilisateur.tex` | **Interface utilisateur** ; Pages principales ; Composants et état ; Formulaires, impression et appels backend |
| `chapitres/10_presentation_application.tex` | **Présentation de l'application** ; Connexion ; Tableau de bord de la journée ; Patients et dossier médical ; Consultation et prescription ; Espace médecin et statistiques ; Médicaments et référentiel national ; Analyses, stock et lettres ; Coordination de l'équipe ; Actualités et cas cliniques ; Paramètres et administration ; Écarts constatés pendant les captures |
| `chapitres/11_tests_et_deploiement.tex` | **Tests et déploiement** ; Inventaire des tests présents ; Contrôles exécutés ; Intégration continue ; Installation ; Docker, Nginx et PostgreSQL ; Registre des limites |
| `chapitres/12_diagrammes_de_sequence.tex` | **Diagrammes de séquence** ; Connexion ; Enregistrement d'une consultation ; Génération du résumé du dossier ; Rappel WhatsApp |
| `chapitres/13_choix_limites_perspectives.tex` | **Choix techniques, limites et perspectives** ; Choix techniques et justifications ; Limites ; Perspectives |

## Figures, tableaux et références

Les figures TikZ et les appels `\capture` sont conservés avec leurs blocs. Les appels `\capture` affichent un cadre de remplacement lorsque les images de `captures/` sont absentes.

- `chapitres/01_cadre_general.tex` : 0 figures, 1 tableaux ; captures/légendes : `Statuts documentaires` ; labels explicites : `ch:cadre`.
- `chapitres/02_analyse_des_besoins.tex` : 1 figures, 3 tableaux ; captures/légendes : `Besoins fonctionnels`, `Besoins non fonctionnels`, `Acteurs et cas d'utilisation`, `Cas d'utilisation et acteurs du périmètre retenu` ; labels explicites : `ch:besoins`.
- `chapitres/03_architecture_technique.tex` : 1 figures, 1 tableaux ; captures/légendes : `Architecture globale`, `Organisation du backend Laravel` ; labels explicites : `ch:archi`.
- `chapitres/04_technologies_utilisees.tex` : 0 figures, 1 tableaux ; captures/légendes : `Technologies par couche` ; labels explicites : `ch:techno`.
- `chapitres/05_modules_fonctionnels.tex` : 0 figures, 0 tableaux ; captures/légendes : aucune ; labels explicites : `ch:modules`, `sec:comptes`, `sec:resume`, `sec:sauvegardes`.
- `chapitres/06_base_de_donnees.tex` : 1 figures, 2 tableaux ; captures/légendes : `Tables du modèle clinique`, `Tables d'administration et transversales`, `Diagramme entité-relation simplifié (liens pointillés : références logiques sans clé étrangère)` ; labels explicites : `ch:bd`.
- `chapitres/07_architecture_des_api.tex` : 0 figures, 2 tableaux ; captures/légendes : `Routes d'identité et d'administration des comptes`, `Routes métier et protection effective` ; labels explicites : `ch:api`.
- `chapitres/08_securite_applicative.tex` : 0 figures, 1 tableaux ; captures/légendes : `Protection des données par type` ; labels explicites : `ch:secu`.
- `chapitres/09_interface_utilisateur.tex` : 0 figures, 1 tableaux ; captures/légendes : `Pages principales de l'application` ; labels explicites : `ch:ui`.
- `chapitres/10_presentation_application.tex` : 31 figures, 0 tableaux ; captures/légendes : `connexion`, `accueil`, `nouveau-rv`, `nouveau-patient`, `reporter-rv`, `constantes`, `patients`, `dossier`, `dossier-infos`, `certificat`, `consultation`, `consultation-analyses`, `impression-ordonnance`, `facture`, `espace-medecin`, `statistiques`, `pilotage`, `medicaments`, `med-glucophage`, `med-coversyl`, `analyses`, `stock`, `lettres`, `messagerie`, `notifications`, `actualites`, `recherche-cas`, `params-fermetures`, `params-ordonnance`, `utilisateurs`, `journal` ; labels explicites : `ch:demo`.
- `chapitres/11_tests_et_deploiement.tex` : 0 figures, 5 tableaux ; captures/légendes : `Inventaire des tests`, `Contrôles réalisés`, `Variables d'environnement par composant`, `Services Docker Compose`, `Registre synthétique des limites` ; labels explicites : `ch:tests`, `sec:inventaire-tests`, `sec:registre`.
- `chapitres/12_diagrammes_de_sequence.tex` : 4 figures, 0 tableaux ; captures/légendes : `Séquence de connexion`, `Séquence d'enregistrement d'une consultation`, `Séquence de génération du résumé`, `Séquence d'un rappel WhatsApp` ; labels explicites : `ch:seq`.
- `chapitres/13_choix_limites_perspectives.tex` : 0 figures, 1 tableaux ; captures/légendes : `Choix techniques` ; labels explicites : `ch:perspectives`.

## Réserves documentaires

- Les 13 chapitres initiaux ne suivent pas les six chapitres cibles.
- Plusieurs affirmations techniques du rapport doivent être confrontées au code actuel ; l’audit structurel ne les valide pas.
- La version monolithique, les fichiers `.bak`, le dossier `backup_avant_style/`, les PDF et le modèle DOCX restent dans la sauvegarde ; seuls les fichiers référencés par `main.tex` entrent dans la migration active.
