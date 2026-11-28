# Diagramme de cas d'utilisation

## Présentation graphique

![Diagramme de cas d'utilisation MediAssist](02-cas-utilisation.png)

[Ouvrir le PNG](02-cas-utilisation.png) ou [le graphique SVG](02-cas-utilisation.svg). Le SVG peut être agrandi et imprimé sans perte de qualité. Il reprend les associations de la source PlantUML. Pour le régénérer après modification : `node docs/diagrammes/render-cas-utilisation.cjs` depuis la racine du projet (adapter aussi le placement dans le script si les acteurs ou cas changent).

## Vue Mermaid

Cette vue Mermaid est une **vue fonctionnelle**, pas la notation UML stricte. La version UML avec acteurs, frontière du système et extension est dans [02-cas-utilisation.puml](02-cas-utilisation.puml).

La répartition des activités est indicative et dépend des permissions configurées. L'authentification est une précondition fonctionnelle pour les utilisateurs du cabinet ; cela ne signifie pas que toutes les routes l'imposent actuellement.

```mermaid
flowchart LR
    D[Médecin / administrateur]
    N[Infirmier ou infirmière]
    R[Réceptionniste]
    P[Patient destinataire]
    M[Meta WhatsApp]
    L[Ollama local]
    T[Déclencheur horaire]
    subgraph SYS[MediAssist]
        AUTH([Se connecter et gérer son profil])
        USERS([Gérer comptes et permissions])
        PAT([Gérer patients et dossiers])
        OCR([Préremplir depuis une CIN])
        RDV([Planifier et reporter les rendez-vous])
        QUEUE([Gérer la file et les constantes])
        CONSULT([Renseigner la consultation])
        DOC([Prescrire et imprimer les documents])
        PAY([Saisir paiement et crédit])
        CAT([Gérer médicaments, analyses et stock])
        SUMMARY([Générer un résumé du dossier])
        CHAT([Échanger des messages internes])
        STATS([Consulter les statistiques])
        SETTINGS([Configurer le cabinet et les fermetures])
        BACKUP([Sauvegarder et restaurer])
        RESEARCH([Consulter les cas de recherche et actualités])
        REMIND([Envoyer les rappels du lendemain])
    end
    D --|> N
    N --|> R
    D --- USERS & SETTINGS & BACKUP & CONSULT & DOC & SUMMARY & STATS & RESEARCH
    N --- QUEUE & CAT
    R --- AUTH & CHAT & PAT & RDV & PAY
    OCR -. Préremplissage facultatif .-> PAT
    R --- OCR
    L --- SUMMARY
    T --- REMIND
    REMIND --- M
    M --- P
```

Les trois acteurs à gauche sont dessinés comme des personnages UML ; les éléments à droite restent en rectangles. Le médecin administrateur hérite des fonctions de l'infirmier, qui hérite des fonctions du réceptionniste. Les associations directes montrent les fonctions propres à chaque rôle ; l'acteur spécialisé hérite également des fonctions de ses parents. Le patient est un acteur secondaire du rappel, sans compte de connexion présumé. Les services OCR et de résumé sont inclus dans la frontière applicative ; Ollama et Meta sont représentés comme systèmes auxiliaires.
