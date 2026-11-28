# Diagramme de Gantt

![Planning proposé de MediAssist sur 8 semaines](01-gantt.png)

[Image PNG](01-gantt.png) · [Image SVG](01-gantt.svg) · [Script de rendu](render-gantt.cjs)

Planning **proposé** sur 8 semaines, à valider avec les dates réelles de la période de travail. Les semaines S1 à S8 sont des semaines calendaires relatives : S1 commence au jour 0. Les tâches se chevauchent volontairement, le travail étant conduit par une seule personne qui alterne entre conception, développement et rédaction. Ce graphique ne modélise ni la charge journalière ni les ressources disponibles.

```mermaid
gantt
    title MediAssist — planning proposé sur 8 semaines
    dateFormat YYYY-MM-DD
    axisFormat S%W
    tickInterval 1week
    section Cadrage et conception
    Besoins, périmètre et étude de l'existant       :a1, 2024-01-01, 5d
    Architecture technique et choix des outils     :a2, 2024-01-04, 4d
    Conception UML et schéma de la base            :a3, 2024-01-08, 5d
    section Socle technique
    Base PostgreSQL et squelette de l'API Laravel  :b1, 2024-01-08, 7d
    Authentification Sanctum et permissions        :b2, 2024-01-12, 4d
    Interface Next.js, navigation et tableau de bord :b3, 2024-01-15, 5d
    section Dossier patient et agenda
    Patients, dossiers et documents                :c1, 2024-01-15, 7d
    Rendez-vous, agenda et file d'attente          :c2, 2024-01-19, 7d
    Consultations, constantes et diagnostic        :c3, 2024-01-24, 6d
    section Prescription et médicaments
    Catalogue des médicaments et recherche         :d1, 2024-01-26, 5d
    Référentiel national et remboursement AMO      :d2, 2024-01-31, 6d
    Ordonnances, posologies et demandes d'analyses :d3, 2024-02-02, 6d
    Impression ordonnance, certificat, facture     :d4, 2024-02-06, 4d
    section Cabinet, services et mobile
    Paiements, statistiques et stock               :e1, 2024-02-05, 5d
    Application mobile Expo                        :e2, 2024-02-08, 7d
    Extraction OCR de la CIN                       :e3, 2024-02-08, 4d
    Résumé du dossier patient avec Ollama          :e4, 2024-02-10, 4d
    Rappels WhatsApp Cloud API                     :e5, 2024-02-12, 3d
    Messagerie, paramètres et sauvegardes          :e6, 2024-02-12, 5d
    section Validation et livraison
    Intégration, jeux d'essai et validation        :f1, 2024-02-15, 6d
    Corrections et déploiement Docker              :f2, 2024-02-19, 4d
    Rapport et préparation de la soutenance        :f3, 2024-02-17, 9d
    Livraison proposée                             :milestone, 2024-02-26, 0d
```

Les dates 2024 servent uniquement d'origine technique pour que Mermaid affiche les numéros S01 à S08 ; elles ne datent pas le projet. La livraison se situe au premier jour de S9, c'est-à-dire après huit semaines pleines. Il suffit de remplacer l'origine `2024-01-01` par la date réelle du premier jour et de décaler les autres dates d'autant une fois le calendrier confirmé.

## Répartition par semaine

| Semaine | Objectif principal | Livrable attendu en fin de semaine |
| --- | --- | --- |
| S1 | Cadrage fonctionnel et choix d'architecture | Périmètre validé, pile technique arrêtée |
| S2 | Conception UML et socle serveur | Schéma de données, API Laravel et PostgreSQL opérationnels |
| S3 | Authentification et dossier patient | Connexion, comptes, gestion des patients et des documents |
| S4 | Agenda et consultation | Rendez-vous, file d'attente, saisie des constantes et du diagnostic |
| S5 | Module de gestion des médicaments | Catalogue, recherche, référentiel de remboursement |
| S6 | Ordonnances et gestion du cabinet | Prescription imprimable, paiements, statistiques, stock |
| S7 | Services complémentaires et mobile | OCR de la CIN, résumé automatique, rappels, application mobile |
| S8 | Validation, corrections et rédaction | Parcours validés, déploiement Docker, rapport et soutenance |

## Hypothèses retenues

- Le planning est une **proposition de conduite de projet** : il n'affirme pas que les tâches ont été exécutées à ces dates, et aucune date historique n'est inventée.
- Le découpage suit les modules effectivement présents dans le dépôt : API Laravel, interface Next.js, application mobile Expo, services Python d'extraction de la CIN, de résumé du dossier et de rappels WhatsApp.
- La semaine S5 isole la gestion des médicaments, qui constitue le module le plus structurant du projet : catalogue du cabinet, référentiel national et calcul du remboursement.
- Les phases de validation et de livraison de S8 sont des tâches planifiées, distinctes d'un procès-verbal de recette.
- Les durées sont exprimées en jours calendaires. Un passage en jours ouvrés réduirait la plage utile d'environ 40 %, ce qui supposerait de réduire le périmètre à iso-durée.
