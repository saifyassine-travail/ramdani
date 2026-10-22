# Documentation technique de MediAssist — Périmètre du rapport PFA

**Date de référence : 21 octobre 2026.** Ce document décrit l’état du répertoire de travail examiné, y compris ses modifications locales et fichiers non encore suivis par Git. Il constitue une base technique pour le rapport de stage ; il ne constitue pas le rapport lui-même.

**Méthode et niveau de preuve.** Les descriptions reposent sur les routes, contrôleurs, modèles, migrations, services, composants et configurations présents. Un comportement lu dans le code est distingué d’un comportement testé. Les migrations décrivent un schéma attendu ; leur application à une base réelle n’a pas été vérifiée. Les fichiers de configuration donnent des possibilités et valeurs par défaut, sans prouver la configuration effective d’une installation.

Le résumé intelligent et les rappels WhatsApp sont retenus : **l’étudiant a confirmé dans l’échange préparatoire leur fonctionnement de bout en bout**. Cette confirmation ne constitue ni une exécution par Codex, ni une mesure de qualité clinique ou de performance. Aucun secret et aucune donnée réelle de patient ne sont reproduits.

| Statut documentaire | Signification |
|---|---|
| **Réalisation retenue** | Fonction concrètement implémentée et intégrée au parcours web ; les limites et preuves disponibles restent précisées. |
| **Fonction partielle** | Code présent, mais défaut ou couverture incomplète empêchant de présenter toute la capacité comme finalisée. |
| **Validation manquante** | Configuration réelle, activation externe, résultat ou règle métier non confirmé. |

Ces statuts peuvent se combiner. Ils ne remplacent pas une recette fonctionnelle. Les contributions personnelles, le contexte de l’organisme et les décisions historiques ne sont pas déduits de la seule présence du code.

**Sources de cadrage :** [AGENTS.md](AGENTS.md), [routes Laravel](Backend/MediAssist/routes/api.php), [layout web](Frontend/app/layout.tsx), [configuration Docker](docker-compose.yml).

## Sommaire

1. [Présentation générale](#s1)
2. [Analyse des besoins](#s2)
3. [Architecture technique](#s3)
4. [Technologies utilisées](#s4)
5. [Modules fonctionnels](#s5)
6. [Base de données](#s6)
7. [Architecture des API](#s7)
8. [Sécurité applicative](#s8)
9. [Interface utilisateur](#s9)
10. [Tests et déploiement](#s10)
11. [Diagrammes pour le rapport PFA](#s11)
12. [Éléments pour le rapport de stage](#s12)
13. [Hors périmètre du rapport PFA](#s13)

<a id="s1"></a>
## 1. Présentation générale de MediAssist

### 1.1 Contexte et problématique

MediAssist est une application web de gestion de cabinet médical. Son code réunit la gestion administrative du patient, la programmation et le déroulement des consultations, la production de documents et le suivi de l’activité. Le projet a été développé avec Claude Code selon le contexte fourni par l’étudiant ; ce fait ne permet pas d’attribuer automatiquement une fonctionnalité à une personne.

La problématique suivante est une **formulation proposée à partir des capacités observées**, à valider avec l’encadrant : comment centraliser le parcours patient et la coordination du personnel d’un cabinet, tout en facilitant l’accès au dossier médical, la production documentaire et la traçabilité des opérations ? Aucun cahier des charges contractuel ni historique complet des besoins n’a été fourni.

### 1.2 Objectifs et solution proposée

Les objectifs observables sont de centraliser les dossiers patients, organiser les rendez-vous et la file d’attente, assister la saisie clinique, produire les prescriptions et documents, suivre les montants et stocks, et fournir des tableaux de bord. Une synthèse IA du dossier et des rappels WhatsApp complètent ces fonctions.

Le parcours de référence est : **patient → rendez-vous → accueil et préparation → consultation → prescriptions et documents → suivi**. La solution s’appuie sur un frontend Next.js et une API Laravel, avec PostgreSQL pour les données métier et deux services Python spécialisés pour le résumé et les rappels.

### 1.3 Utilisateurs et limites de périmètre

Le code accepte les rôles `admin`, `doctor`, `nurse` et `receptionist`. L’administrateur gère les comptes et passe les contrôles de permissions ; les autres rôles ont aussi besoin des permissions accordées pour les ressources concernées. L’utilisateur patient n’est pas un acteur authentifié de l’application documentée : aucun espace patient autonome n’est identifié.

Les patients et rendez-vous sont partagés à l’échelle de l’application, sans identifiant de cabinet ou de propriétaire dans leurs modèles. Certains paramètres sont propres à chaque utilisateur, tandis que le service de rappels lit la première ligne de paramètres. **L’isolation entre plusieurs cabinets n’est pas implémentée dans ce modèle.** La spécialité médicale, l’organisme d’accueil et l’organisation exacte du personnel restent à confirmer.

**Sources :** [PatientController.php](Backend/MediAssist/app/Http/Controllers/PatientController.php), [AppointmentController.php](Backend/MediAssist/app/Http/Controllers/AppointmentController.php), [modèle Patient](Backend/MediAssist/app/Models/Patient.php), [modèle Appointment](Backend/MediAssist/app/Models/Appointment.php), [contrôle des permissions](Backend/MediAssist/app/Http/Middleware/EnsurePermission.php), [lecture des données de rappels](Backend/whatsapp-reminder-service/reminders/services/source_db.py).

<a id="s2"></a>
## 2. Analyse des besoins

Les besoins ci-dessous sont **reconstitués depuis le code et le périmètre validé**. Ils ne sont pas présentés comme le cahier des charges d’origine.

### 2.1 Besoins fonctionnels

| Identifiant | Besoin | Réponse observée |
|---|---|---|
| BF-01 | Identifier les membres du personnel et gérer leurs accès | Comptes, jetons, rôles, permissions et TOTP |
| BF-02 | Constituer et retrouver un dossier patient | Identité, coordonnées, antécédents, filtres, recherche et archivage |
| BF-03 | Programmer les visites et contrôles | Calendrier, rendez-vous, contrôles et jours de fermeture |
| BF-04 | Coordonner le passage au cabinet | File d’attente, statuts, tickets et espace médecin |
| BF-05 | Conserver les éléments d’une consultation | Description, constantes, diagnostic, notes, actes et historique |
| BF-06 | Prescrire et produire les documents | Ordonnances multiples, demandes d’analyses, certificats, lettres et factures imprimables |
| BF-07 | Administrer les ressources et suivre l’activité | Catalogues, stocks, montants, crédits et statistiques |
| BF-08 | Faciliter la coordination et la traçabilité | Messagerie, notifications internes et journal d’activité |
| BF-09 | Faciliter le suivi et la lecture du dossier | Rappels WhatsApp et résumé intelligent |
| BF-10 | Personnaliser le cabinet et accéder aux références | Paramètres, modèles documentaires, référentiel médicaments, actualités et cas externes |

Les exports et sauvegardes existent, mais la restauration présente des limites décrites en sections 5 et 10. Leur présence ne suffit pas à satisfaire un besoin de reprise complète après incident.

### 2.2 Besoins non fonctionnels

| Besoin | Mécanisme observé | Limite de preuve |
|---|---|---|
| Confidentialité et contrôle d’accès | Sanctum, permissions, chiffrement sélectif | Autorisations inégales et couverture du chiffrement partielle |
| Cohérence des données | Validations, clés étrangères et certaines transactions | Règles de statut dispersées et contraintes absentes sur certaines relations |
| Réactivité et coordination | Cache, pagination, interrogation périodique et événements entre onglets | Aucun objectif chiffré ni test de charge établi |
| Résilience des intégrations | Délais, nouvelles tentatives, coupe-circuit IA, reprise des erreurs temporaires WhatsApp | Disponibilité réelle des services non mesurée |
| Traçabilité | Journaux métier, sécurité, génération IA et rappels | Couverture des opérations non exhaustive |
| Maintenabilité et installation | Découpage applicatif, tests ciblés et Dockerfiles | Logique métier importante dans les contrôleurs ; déploiement non reproduit pendant cette documentation |

### 2.3 Acteurs et cas d’utilisation

| Acteur | Cas d’utilisation | Conditions réelles |
|---|---|---|
| Administrateur | Gérer comptes, permissions, journaux, notifications, fermetures et exports | Rôle `admin` pour les routes concernées |
| Médecin | Consulter le dossier, renseigner la consultation, prescrire et consulter le résumé | Permissions correspondantes ; certaines actions financières acceptent `admin` ou `doctor` |
| Personnel d’accueil ou infirmier | Enregistrer les patients, programmer les visites et suivre le passage | Authentification et permissions selon la route ; aucune matrice métier complète n’est imposée par le rôle seul |
| Planificateur de rappels | Rechercher les visites du lendemain et déclencher les envois | Configuration du service et de Meta |
| Services externes | Générer une synthèse, acheminer un rappel ou stocker une archive | Fournisseur configuré ; validation et accès spécifiques |

Le diagramme de cas d’utilisation de la section 11 est une vue du périmètre fonctionnel, pas une preuve que toutes les restrictions souhaitées sont uniformément appliquées.

**Sources :** [routes API](Backend/MediAssist/routes/api.php), [middlewares](Backend/MediAssist/app/Http/Middleware), [quotas](Backend/MediAssist/app/Providers/AppServiceProvider.php), [client IA](Backend/MediAssist/app/Services/PatientSummary/DjangoSummaryClient.php), [client WhatsApp](Backend/whatsapp-reminder-service/reminders/services/whatsapp_client.py).

<a id="s3"></a>
## 3. Architecture technique

### 3.1 Vue globale

Le noyau est une API Laravel centrale à laquelle sont adjoints des services spécialisés. Le service de résumé ne conserve pas de dossier en base ; Laravel persiste les résultats. Le service de rappels lit directement PostgreSQL et conserve un journal SQLite distinct. Ce partage de base doit être représenté : l’architecture n’est pas constituée exclusivement de services autonomes échangeant par API.

```mermaid
flowchart LR
    U["Personnel du cabinet"] --> W["Frontend Next.js"]
    W -->|"HTTP JSON et jeton Bearer"| N["Nginx"]
    N -->|"FastCGI"| A["API Laravel"]
    A --> P[("PostgreSQL : métier et med_ref")]
    A --> R[("Redis : cache et quotas")]
    A --> F["Stockage local des documents"]
    A -->|"HTTP et clé de service"| S["Django : résumé intelligent"]
    S --> L["Fournisseur LLM configuré"]
    T["Django et APScheduler : rappels"] -->|"Lecture directe"| P
    T --> J[("SQLite : sent_reminders")]
    T --> M["Meta WhatsApp Cloud API"]
    A --> G["Google OAuth / Drive : sauvegarde partielle"]
    A --> X["Sources fixes d'actualités"]
```

Ce diagramme décrit les composants et flux du périmètre. Il ne prouve ni une exposition HTTPS, ni l’exécution actuelle des planificateurs. Le fournisseur LLM est choisi côté service ; le navigateur ne choisit pas librement son fournisseur.

### 3.2 Frontend Next.js

`Frontend/app/` utilise l’App Router : chaque page correspond à un répertoire et les segments `[id]` représentent les vues de détail. Le layout racine installe l’authentification et l’enveloppe de navigation. Le chargement des données est surtout réalisé côté client par des hooks React et des clients HTTP.

`AuthProvider` gère l’utilisateur connecté ; `LayoutWrapper` applique les restrictions de pages, installe les fournisseurs de synchronisation et de messagerie, puis affiche les pages. Les clients de `Frontend/lib/` attachent le jeton aux requêtes. Le cache HTTP applicatif en mémoire est vidé aux changements de session.

Des réécritures Next.js existent vers Laravel, mais les clients peuvent aussi utiliser directement `NEXT_PUBLIC_API_URL`. Il serait donc inexact d’affirmer que toutes les requêtes passent nécessairement par le proxy Next.js. Les valeurs publiques sont intégrées au bundle au moment de la construction.

**Sources :** [layout.tsx](Frontend/app/layout.tsx), [layout-wrapper.tsx](Frontend/components/layout-wrapper.tsx), [auth-provider.tsx](Frontend/components/auth-provider.tsx), [api.ts](Frontend/lib/api.ts), [next.config.mjs](Frontend/next.config.mjs).

### 3.3 Backend Laravel

| Répertoire | Responsabilité observée |
|---|---|
| `app/Http/Controllers/` | Transport HTTP et part importante de la logique métier |
| `app/Http/Middleware/` | Contrôles de rôles, permissions et en-têtes |
| `app/Http/Requests/` | Validation dédiée de la demande de résumé |
| `app/Http/Resources/` | Projection du résultat IA vers le frontend |
| `app/Models/` | Tables, champs assignables, casts et relations Eloquent |
| `app/Services/` | Traitements IA, audit, chiffrement, Drive et sauvegardes |
| `app/Observers/` | Journalisation d’événements sur certains modèles |
| `app/Console/Commands/` | Imports de corpus et sauvegardes automatisables |
| `database/migrations/` | Évolution attendue du schéma et de certaines données |

L’entrée effective se configure dans `bootstrap/app.php`, avec les routes, alias de middlewares et traitement JSON des exceptions. La présence d’un ancien `Http/Kernel.php` ne suffit pas à en faire la référence de l’initialisation actuelle.

**Sources :** [bootstrap/app.php](Backend/MediAssist/bootstrap/app.php), [AppServiceProvider.php](Backend/MediAssist/app/Providers/AppServiceProvider.php), [contrôleurs](Backend/MediAssist/app/Http/Controllers), [services](Backend/MediAssist/app/Services).

### 3.4 Données et communication

Les échanges web utilisent HTTP et JSON, avec `Authorization: Bearer …`. Les pièces jointes utilisent des requêtes multipart. Les réponses ne suivent pas une enveloppe uniforme ; les consommateurs doivent connaître le contrat de chaque endpoint.

Les rendez-vous sont actualisés par interrogation périodique, notamment toutes les cinq secondes dans le hook principal lorsque l’onglet est visible. La messagerie interroge les conversations toutes les dix secondes et les messages de la conversation ouverte toutes les 1,5 seconde. La synchronisation entre onglets repose sur les événements de stockage du navigateur ; aucun serveur WebSocket n’est identifié dans ces composants.

**Sources :** [auth-api.ts](Frontend/lib/auth-api.ts), [use-appointments.ts](Frontend/hooks/use-appointments.ts), [chat-provider.tsx](Frontend/components/chat-provider.tsx), [global-sync-manager.ts](Frontend/lib/global-sync-manager.ts).

<a id="s4"></a>
## 4. Technologies utilisées

Les versions verrouillées ci-dessous proviennent des fichiers de dépendances. Elles ne décrivent pas nécessairement les logiciels installés sur une machine donnée.

| Couche | Technologies | Rôle et preuve |
|---|---|---|
| Backend | PHP requis `^8.2`, image PHP 8.4-FPM ; Laravel 12.62.0 | API, validation, ORM et orchestration ; [Composer](Backend/MediAssist/composer.json), [verrou Composer](Backend/MediAssist/composer.lock), [Dockerfile](Backend/MediAssist/Dockerfile) |
| Authentification | Sanctum 4.2.0, Google2FA 9.1.0, BaconQrCode 3.1.1 | Jetons, TOTP et QR d’enrôlement |
| Frontend | Next.js 15.5.25, React 19.2.3, TypeScript 5.9.3 | Pages et logique d’interface ; [verrou npm](Frontend/package-lock.json) |
| Interface | Tailwind CSS 3.4.19, Radix UI, Lucide, Recharts 3.6.0, Tiptap 3.31.3 | Styles, composants, graphiques et édition des lettres ; [dépendances web](Frontend/package.json) |
| Formulaires | React Hook Form et Zod déclarés | Utilisation à vérifier écran par écran : certaines pages utilisent directement l’état React et une validation manuelle |
| Base principale | PostgreSQL ; image 16 dans l’override | Données relationnelles, `ILIKE`, `DISTINCT ON`, recherche plein texte et index GIN |
| Cache | Redis, image `redis:8.8-alpine` déclarée | Cache Laravel et compteurs partagés dans la configuration Docker |
| Résumé | Python 3.12 en image, Django 5.2.17, DRF 3.18.1, Pydantic 2.13.5, requests | API et validation de la synthèse ; [requirements](Backend/patient-summary-ai/requirements.txt) |
| Rappels | Django 5.2.17, APScheduler 3.11.3, psycopg2, requests, SQLite | Planification, lecture PostgreSQL, envoi et journal ; [requirements](Backend/whatsapp-reminder-service/requirements.txt) |
| LLM | Adaptateurs Ollama, OpenAI, Gemini et Groq | Un fournisseur actif configuré ; [fabrique](Backend/patient-summary-ai/summary/llm/factory.py) |
| Intégrations | Socialite et Google API Client 2.19.0 ; Meta WhatsApp Cloud API | Liaison Drive et rappels ; [Drive](Backend/MediAssist/app/Services/GoogleDriveService.php), [WhatsApp](Backend/whatsapp-reminder-service/reminders/services/whatsapp_client.py) |
| Infrastructure | Docker Compose, Nginx, Gunicorn | Assemblage, entrée HTTP, exécution des services Python |
| Qualité | PHPUnit 11 déclaré, pytest, audits Composer/npm/pip | Tests ciblés et audit des dépendances |

Octane/RoadRunner est installé et décrit pour un mode local spécifique ; le Dockerfile courant lance PHP-FPM. Dompdf est une dépendance, mais les aperçus d’ordonnances, certificats et factures examinés déclenchent l’impression du navigateur. Une dépendance déclarée ne devient pas automatiquement une réalisation utilisée.

**Sources complémentaires :** [README](README.md), [aperçu d’ordonnance](Frontend/components/ordonnance-print-preview.tsx), [aperçu de facture](Frontend/components/facture-print-preview.tsx), [aperçu de certificat](Frontend/components/certificate-print-preview.tsx).

<a id="s5"></a>
## 5. Modules fonctionnels

Les API citées sont préfixées par `/api`, sauf mention contraire. Le détail des protections figure en section 7. La liste décrit les réalisations du logiciel ; elle n’attribue pas leur développement personnel à l’étudiant.

### 5.1 Comptes, profil et double authentification

**Objectif :** identifier les membres du personnel et sécuriser leur session. **Statut : réalisation retenue ; initialisation partielle.**

La connexion valide le mot de passe et émet un jeton Sanctum. Si le TOTP a été confirmé, elle retourne d’abord un défi ; le jeton n’est délivré qu’après validation du second facteur ou d’un code de récupération. L’enrôlement génère un QR, puis exige un premier code. La désactivation exige le mot de passe. Le profil est modifiable ; la déconnexion peut révoquer le jeton courant ou tous ceux du compte.

**Technique et API :** `AuthController`, `SetupController`, `TwoFactorController`, `TwoFactorService`, modèle `User` ; `POST /login`, `POST /login/two-factor`, `/user/two-factor/*`, `GET /user`, `PUT /user/profile`, `/logout`, `/logout-all`, `/setup/*`. L’interface utilise `AuthProvider`, la page de connexion et le composant de configuration MFA. Ce module conditionne les accès aux autres modules.

**Limite :** `SetupController::createAdmin()` passe `role` à `User::create()` alors que le modèle exclut ce champ de l’assignation de masse. La création initiale de l’administrateur n’est donc pas garantie dans l’état actuel ; aucune correction n’a été effectuée pour rédiger ce document.

**Sources :** [AuthController](Backend/MediAssist/app/Http/Controllers/AuthController.php), [SetupController](Backend/MediAssist/app/Http/Controllers/SetupController.php), [User](Backend/MediAssist/app/Models/User.php), [TwoFactorController](Backend/MediAssist/app/Http/Controllers/TwoFactorController.php), [TwoFactorService](Backend/MediAssist/app/Services/TwoFactorService.php), [configuration MFA web](Frontend/components/two-factor-setup.tsx).

### 5.2 Administration des utilisateurs, rôles et permissions

**Objectif :** adapter les accès aux membres du personnel. **Statut : réalisation retenue ; matrice métier à confirmer.**

L’administrateur liste, crée, modifie et supprime les utilisateurs, puis affecte une liste de permissions. Le code empêche certaines opérations conduisant à la perte du dernier administrateur et interdit sa propre suppression dans le contrôleur. Les rôles et permissions sont affectés explicitement, séparément des champs ordinaires du modèle.

**Technique et API :** `SettingsController`, `EnsureRole`, `EnsurePermission` ; `/users`, `/users/{id}`, `PUT /users/{id}/permissions`. Les permissions conditionnent les écrans et les routes protégées ; elles ne constituent pas une autorisation individuelle par patient. La validation de la liste accepte des chaînes et n’impose pas une énumération exhaustive de clés connues.

**Sources :** [SettingsController](Backend/MediAssist/app/Http/Controllers/SettingsController.php), [EnsureRole](Backend/MediAssist/app/Http/Middleware/EnsureRole.php), [EnsurePermission](Backend/MediAssist/app/Http/Middleware/EnsurePermission.php), [permissions web](Frontend/lib/permissions.ts), [page paramètres](Frontend/app/settings/page.tsx).

### 5.3 Patients et dossier longitudinal

**Objectif :** constituer un dossier administratif et clinique consultable. **Statut : réalisation retenue.**

Les fonctions comprennent création, modification, recherche, pagination, filtres, archivage et consultation de l’historique. Le dossier conserve identité, coordonnées, mutuelle, allergies, pathologies chroniques, notes, groupe sanguin et DDR lorsqu’elle est pertinente. Pour un mineur, la logique privilégie la CIN du responsable et sa relation au patient ; pour un adulte, elle exige sa propre CIN.

**Technique et API :** `PatientController` et `Patient`, avec les relations vers rendez-vous, certificats, documents et résumés ; `/patients`, `/patients/search`, `/patients/search-v2`, `/patients/{id}`, `PATCH /patients/{id}/archive`, historique et dernières prescriptions. L’archivage ne supprime pas le dossier. Les notes sont chiffrées et retirées de la recherche SQL ; plusieurs champs d’identité restent recherchables.

**Relations :** le dossier alimente les rendez-vous, prescriptions, documents et résumé IA. Aucun lien d’appartenance à un cabinet distinct n’est présent.

**Sources :** [PatientController](Backend/MediAssist/app/Http/Controllers/PatientController.php), [Patient](Backend/MediAssist/app/Models/Patient.php), [liste patients](Frontend/app/patients/page.tsx), [détail patient](Frontend/app/patients/[id]/page.tsx), [hook patients](Frontend/hooks/use-patients.ts).

### 5.4 Rendez-vous, contrôles et file d’attente

**Objectif :** organiser les visites et suivre le passage au cabinet. **Statut : réalisation retenue avec règles de cohérence partielles.**

Le calendrier affiche les rendez-vous et leurs comptages mensuels. La création distingue consultation et contrôle, applique des prix par défaut et permet des contrôles ultérieurs. La file utilise des numéros de passage, une réorganisation et les statuts `Programmé`, `Salle dattente`, `En préparation`, `En consultation`, `Terminé`, `Annulé`. Certaines transitions enregistrent les horaires de consultation.

**Technique et API :** `AppointmentController`, `MedecinController`, modèle `Appointment` ; `/appointments`, `/appointments/v1`, `/appointments/quick-add`, `/appointments/update-status`, `/appointments/reorder`, `/appointments/{id}/add-control`, `/medecin/navigate-patient`. Deux contrats de création coexistent, sans qu’une politique de versionnement générale soit définie.

**Relations :** patients, fermetures, consultation, statistiques et rappels. **Limites :** les différents chemins de changement de statut n’appliquent pas tous la restriction d’une consultation unique ; la navigation médecin ne suit pas partout `queue_number`. La réorganisation ne vérifie pas l’appartenance des rendez-vous à un même jour. Ces règles ne forment pas une machine à états centrale.

**Sources :** [AppointmentController](Backend/MediAssist/app/Http/Controllers/AppointmentController.php), [MedecinController](Backend/MediAssist/app/Http/Controllers/MedecinController.php), [tableau d’accueil](Frontend/app/page.tsx), [hook rendez-vous](Frontend/hooks/use-appointments.ts), [calendrier](Frontend/components/appointment-calendar.tsx).

### 5.5 Consultation et données cliniques

**Objectif :** conserver les observations et décisions de la visite. **Statut : réalisation retenue.**

Le personnel autorisé saisit description clinique, poids, pouls, température, tension, taille, saturation, mesures personnalisées, notes et diagnostic. La DDR est mise à jour dans le dossier patient. L’historique et des suggestions issues des descriptions existantes facilitent la saisie.

**Technique et API :** `PUT /appointments/{id}/details`, `GET /appointments/{id}/edit-data`, `/last-info`, `/case-descriptions/suggestions` ; `AppointmentController`, `CaseDescription`, `Appointment`. La sauvegarde des détails utilise une transaction. Les champs cliniques vides sont filtrés avant mise à jour de la description : vider un champ dans la requête ne garantit pas l’effacement de son ancienne valeur.

**Relations :** prescriptions, demandes d’analyses, dossier et synthèse IA. Les constantes personnalisées sont enregistrées sous forme JSON.

**Sources :** [enregistrement de consultation](Backend/MediAssist/app/Http/Controllers/AppointmentController.php), [CaseDescription](Backend/MediAssist/app/Models/CaseDescription.php), [page rendez-vous](Frontend/app/appointments/[id]/page.tsx), [saisie rapide](Frontend/components/quick-case-modal.tsx).

### 5.6 Ordonnances et demandes d’analyses

**Objectif :** prescrire depuis le dossier et produire les documents. **Statut : réalisation retenue ; relation inverse des analyses incohérente.**

Une visite peut contenir plusieurs ordonnances et demandes d’analyses numérotées. Les prescriptions conservent médicament, dosage, fréquence et durée. Un médicament saisi librement peut être retrouvé par son nom ou ajouté au catalogue. Les documents utilisent les modèles et fonds paramétrés.

**Technique et API :** les prescriptions et demandes sont transmises à `PUT /appointments/{id}/details`. Le contrôleur reconstruit les tables pivot dans la transaction ; les numéros appartiennent aux clés composites PostgreSQL. Le même médicament peut donc être prescrit dans plusieurs ordonnances d’une visite. Les aperçus déclenchent l’impression du navigateur, éventuellement vers un PDF selon le navigateur ; aucune signature électronique n’est démontrée.

**Relations :** catalogue médicaments, catalogue analyses, consultation, paramètres et dossier. **Limite :** `Analysis::appointments()` référence `appointment_analysis`, tandis que la migration et `Appointment::analyses()` utilisent `appointment_analyse`. Le diagramme représente le lien réellement utilisé depuis le rendez-vous, sans masquer ce défaut inverse.

**Sources :** [Appointment](Backend/MediAssist/app/Models/Appointment.php), [Analysis](Backend/MediAssist/app/Models/Analysis.php), [éditeur ordonnance](Frontend/components/ordonnance-editor.tsx), [aperçu ordonnance](Frontend/components/ordonnance-print-preview.tsx), [page ordonnance](Frontend/app/appointments/[id]/ordonnance/page.tsx).

### 5.7 Médicaments et référentiel national

**Objectif :** gérer le catalogue du cabinet et consulter une référence pharmaceutique. **Statut : réalisation retenue ; présence des données de référence à confirmer.**

Le catalogue permet recherche, création, modification, archivage et favoris. Le référentiel national est distinct : recherche et import de produits, consultation des remboursements CNSS/CNOPS et des équivalents selon plusieurs critères. Les montants affichés proviennent des données importées et calculs SQL ; ils ne prouvent pas la prise en charge effective d’un dossier patient ni l’actualité des barèmes.

**Technique et API :** `MedicamentController`, `MedicamentReferenceController`, modèle `Medicament` ; `/medicaments`, `/medicaments/search`, `/medicaments/reference/search`, `/coverage`, `/import`, `/medicaments/{id}/remboursement`, `/equivalents`. Le schéma `med_ref` est chargé séparément. En son absence, le contrôleur retourne une réponse indiquant `available: false` sans empêcher le catalogue local de fonctionner.

**Relations :** prescriptions et préférences d’impression ; `ref_id` relie logiquement un médicament local au référentiel, sans clé étrangère déclarée dans la migration examinée. Le stock est indépendant de ce catalogue.

**Sources :** [MedicamentController](Backend/MediAssist/app/Http/Controllers/MedicamentController.php), [MedicamentReferenceController](Backend/MediAssist/app/Http/Controllers/MedicamentReferenceController.php), [schéma de référence](scripts/med-scraper/schema.sql), [chargement PostgreSQL](scripts/med-scraper/load_postgres.sh), [panneau de référence](Frontend/components/medicament-reference-panel.tsx).

### 5.8 Catalogue des analyses

**Objectif :** disposer d’une liste d’examens sélectionnables. **Statut : réalisation retenue.**

Le module gère type d’analyse, département, recherche, favoris, archivage, restauration et suppression. Il alimente les demandes associées aux consultations. Il ne constitue pas un système complet de résultats biologiques structurés ni une connexion démontrée à un laboratoire externe.

**Technique et API :** `AnalysisController` et `Analysis` ; `/analyses`, `/analyses/search`, `/analyses/{id}`, suffixes `/archive`, `/restore`, `/favorite`. L’incohérence de la relation inverse est décrite en 5.6.

**Sources :** [AnalysisController](Backend/MediAssist/app/Http/Controllers/AnalysisController.php), [Analysis](Backend/MediAssist/app/Models/Analysis.php), [page analyses](Frontend/app/analyses/page.tsx), [hook analyses](Frontend/hooks/use-analyses.ts).

### 5.9 Stock

**Objectif :** suivre les articles consommables du cabinet. **Statut : réalisation retenue.**

Les articles comprennent quantité, seuil d’alerte, unité, fournisseur, prix d’achat et date de péremption. Ils peuvent être recherchés, modifiés, archivés et réactivés. L’ajustement applique un delta et ramène la quantité à zéro si le calcul devient négatif. Le modèle expose un indicateur de stock bas et un indicateur d’expiration prochaine à trente jours.

**Technique et API :** `StockController`, `StockItem` ; `/stock`, `/stock/search`, `/stock/{id}`, `/archive`, `/restore`, `/adjust-quantity`. **Relations et limites :** l’accès dépend de la permission `stock` ; aucune décrémentation automatique depuis une prescription ni table d’historique des mouvements n’est identifiée. Le calcul d’ajustement n’apporte pas une garantie démontrée contre les écritures concurrentes.

**Sources :** [StockController](Backend/MediAssist/app/Http/Controllers/StockController.php), [StockItem](Backend/MediAssist/app/Models/StockItem.php), [page stock](Frontend/app/stock/page.tsx), [hook stock](Frontend/hooks/use-stock.ts).

### 5.10 Pièces jointes, certificats et lettres

**Objectif :** conserver les pièces du dossier et produire des documents. **Statut : réalisation retenue.**

Les pièces jointes sont stockées sur disque local, avec leurs métadonnées en base. Le téléchargement et la suppression recherchent le document en le rattachant au patient demandé. Les certificats conservent période, contenu et patient. Les lettres libres utilisent un éditeur Tiptap, avec un titre fourni ou dérivé du contenu ; elles ne sont plus liées à un patient après la migration supprimant cette association.

**Technique et API :** `PatientDocumentController`, `CertificateController`, `CustomDocumentController` ; `/patients/{id}/documents`, `/certificates/*`, `/custom-documents/*`. Les fichiers acceptés côté pièces jointes sont limités à certains formats d’image et PDF, avec une taille maximale de 10 Mo et contrôle du contenu MIME.

**Relations et limites :** documents et certificats alimentent le dossier ; les modèles et fonds d’impression viennent des paramètres. Les fichiers ne sont pas inclus matériellement dans la sauvegarde Drive actuelle. L’existence du patient n’est pas protégée par une clé étrangère dans la migration de `patient_documents`.

**Sources :** [PatientDocumentController](Backend/MediAssist/app/Http/Controllers/PatientDocumentController.php), [CertificateController](Backend/MediAssist/app/Http/Controllers/CertificateController.php), [CustomDocumentController](Backend/MediAssist/app/Http/Controllers/CustomDocumentController.php), [lettres](Frontend/app/letters/page.tsx), [éditeur de lettre](Frontend/app/letters/new/page.tsx).

### 5.11 Suivi financier et factures imprimables

**Objectif :** suivre les montants liés aux visites et éditer une facture. **Statut : réalisation retenue pour le suivi ; règles financières à confirmer.**

Les rendez-vous conservent notamment `payement`, `credit`, une gratuité éventuelle et le montant antérieur à cette gratuité. Le code permet modifier le montant, le crédit restant et les actes. Les statistiques de revenus additionnent principalement `payement` des rendez-vous terminés ; le crédit est géré séparément. Les factures sont des documents imprimables construits à partir de ces données.

**Technique et API :** `AppointmentController`, `StatisticsController`, modèle `Appointment`, aperçu de facture ; `POST /appointments/update-price`, `/update-credit`, `/toggle-free-consultation`, `/medecin/statistics/*`. Les trois actions financières citées sont limitées à `admin` ou `doctor`.

**Relations et limites :** consultations, actes, paramètres de prix et statistiques. La présence du champ `total_fee` ne démontre pas une règle comptable globale. Aucune table dédiée de factures, journal de règlements, passerelle de paiement, numérotation légale ou comptabilité complète n’est identifiée. Les valeurs de `mutuelle` d’un patient et le booléen du rendez-vous ne doivent pas être assimilés à des modes de paiement complets.

**Sources :** [AppointmentController](Backend/MediAssist/app/Http/Controllers/AppointmentController.php), [StatisticsController](Backend/MediAssist/app/Http/Controllers/StatisticsController.php), [aperçu facture](Frontend/components/facture-print-preview.tsx), [éditeur de disposition](Frontend/components/facture-layout-editor.tsx).

### 5.12 Tableaux de bord et statistiques

**Objectif :** visualiser l’activité et suivre les consultations. **Statut : réalisation retenue avec limites de cohérence.**

L’accueil présente la file par état ; l’espace médecin affiche patient courant, attente, préparation et visites terminées. Les statistiques proposent indicateurs, périodes, graphiques et détail filtrable des rendez-vous, avec des informations de fréquentation et montants.

**Technique et API :** `MedecinController`, `StatisticsController` ; `/medecin/dashboard`, `/medecin/appointments/{date}`, `/medecin/statistics`, `/chart-data`, `/range`, `/appointments-detail`. Une partie des statistiques utilise un cache de trente minutes, invalidé dans certains chemins d’écriture.

**Relations et limites :** patients, rendez-vous et suivi financier. Les agrégations par modes de paiement de `MedecinController` comparent `mutuelle` à des libellés textuels, alors que ce champ du rendez-vous est booléen. L’exactitude de cette ventilation et l’invalidation de tous les chemins de cache ne sont donc pas établies.

**Sources :** [MedecinController](Backend/MediAssist/app/Http/Controllers/MedecinController.php), [StatisticsController](Backend/MediAssist/app/Http/Controllers/StatisticsController.php), [espace médecin](Frontend/app/medecin/page.tsx), [statistiques web](Frontend/app/medecin/statistics/page.tsx).

### 5.13 Messagerie interne

**Objectif :** permettre les échanges entre membres du personnel. **Statut : réalisation retenue.**

Les utilisateurs consultent les interlocuteurs, conversations et messages, envoient du texte, marquent les messages lus et voient les non-lus. La suppression pour tous est réservée à l’expéditeur ; la suppression pour soi utilise un masquage individuel. Une conversation peut être masquée pour l’utilisateur courant.

**Technique et API :** `MessageController`, `Message`, `MessageDeletion` ; `/messages/users`, `/conversations`, `/unread-count`, `/messages/{userId}`, `/messages/{messageId}`, `/messages/conversation/{partnerId}`. L’interface utilise `ChatProvider` et `ChatDrawer` avec affichage optimiste et interrogation périodique.

**Relations et limites :** deux utilisateurs par message ; aucune pièce jointe ni chiffrement de bout en bout n’est démontré. Une suppression logique n’équivaut pas à un effacement physique des données.

**Sources :** [MessageController](Backend/MediAssist/app/Http/Controllers/MessageController.php), [Message](Backend/MediAssist/app/Models/Message.php), [MessageDeletion](Backend/MediAssist/app/Models/MessageDeletion.php), [chat-provider](Frontend/components/chat-provider.tsx), [chat-drawer](Frontend/components/chat-drawer.tsx).

### 5.14 Notifications internes et journal d’activité

**Objectif :** signaler les événements du cabinet et garder des traces. **Statut : réalisation retenue ; audit partiel.**

Les notifications portent notamment sur comptes, rendez-vous, crédits, sauvegardes et refus d’accès. La cloche permet leur lecture ; les routes correspondantes sont réservées à l’administrateur. Les notifications sont communes au cabinet, sans destinataire individuel dans la table. Les observers enregistrent les créations, modifications et suppressions de patients, rendez-vous, médicaments, analyses et utilisateurs.

**Technique et API :** `ActivityController`, `ActivityLogger`, `ActivityObserver`, `ActivityLog`, `AppNotification` ; `/activity-logs`, `/notifications`, `/notifications/read-all`, `/notifications/{id}/read`, `/security/log-page-access-denied`. Les événements de sécurité sont aussi dirigés vers un journal dédié ; l’alerte Slack reste conditionnelle à sa configuration.

**Relations et limites :** modules métier et sécurité. Les écritures SQL directes contournent les observers ; ni toutes les lectures ni tous les modèles ne sont audités. Les journaux peuvent contenir des noms et restent des données à protéger.

**Sources :** [ActivityController](Backend/MediAssist/app/Http/Controllers/ActivityController.php), [ActivityLogger](Backend/MediAssist/app/Services/ActivityLogger.php), [ActivityObserver](Backend/MediAssist/app/Observers/ActivityObserver.php), [AppNotification](Backend/MediAssist/app/Models/AppNotification.php), [cloche](Frontend/components/notifications-bell.tsx).

### 5.15 Rappels WhatsApp

**Objectif :** rappeler les rendez-vous du lendemain. **Statut : réalisation retenue ; validation de bout en bout confirmée par l’étudiant.**

APScheduler vérifie périodiquement l’heure locale du cabinet, puis lance un lot lorsque l’horaire configuré est atteint. Le service sélectionne les rendez-vous du lendemain non annulés des patients non archivés, normalise le téléphone et transmet prénom et date à un modèle de message Meta configuré. Le journal SQLite conserve l’état de la tentative et empêche les réenvois ordinaires du même identifiant de rendez-vous.

**Technique et API :** `scheduler.py`, `reminder_job.py`, `source_db.py`, `phone.py`, `whatsapp_client.py`, modèle Django `SentReminder` ; routes internes `GET /api/health`, `POST /api/send-now`, option `dry_run=1`, et commande `send_reminders --dry-run`. Il n’existe pas de contrôleur Laravel déclenchant directement le planificateur.

**Relations et limites :** lecture directe de PostgreSQL, paramètres d’horaire, Meta et volume SQLite persistant. Les erreurs temporaires sont retentées ; les erreurs permanentes sont enregistrées et écartées des lots suivants. L’unicité par rendez-vous ne couvre pas tous les cas de replanification et ne constitue pas une garantie absolue d’envoi exactement une fois en cas de concurrence ou de panne après l’appel externe. Le statut `sent` traduit le succès de l’appel HTTP, sans preuve de livraison ou de lecture par le patient.

Le démarrage prévu utilise un seul worker Gunicorn. Les paramètres génériques SMS/e-mail de l’interface ne sont pas assimilables au fonctionnement réel de ce service. L’horaire est lu dans la première ligne de `user_settings`.

**Sources :** [scheduler](Backend/whatsapp-reminder-service/reminders/services/scheduler.py), [lot de rappels](Backend/whatsapp-reminder-service/reminders/services/reminder_job.py), [source PostgreSQL](Backend/whatsapp-reminder-service/reminders/services/source_db.py), [client Meta](Backend/whatsapp-reminder-service/reminders/services/whatsapp_client.py), [journal](Backend/whatsapp-reminder-service/reminders/models.py), [vues internes](Backend/whatsapp-reminder-service/reminders/views.py), [Dockerfile](Backend/whatsapp-reminder-service/Dockerfile).

### 5.16 Résumé intelligent du dossier patient

**Objectif :** fournir une synthèse structurée à relire par le professionnel de santé. **Statut : réalisation retenue ; validation de bout en bout confirmée par l’étudiant.**

Laravel charge les rendez-vous non annulés et leurs relations, organise l’historique puis construit un sous-ensemble de données avec réduction des identifiants directs. Une référence HMAC et une empreinte du contenu sont calculées. Un résumé terminé correspondant à cette empreinte peut être réutilisé ; sinon une tentative est persistée puis le service Django est appelé de manière synchrone.

Django contrôle le corps brut, valide les champs, prépare le prompt et sélectionne le fournisseur configuré. La sortie est analysée puis validée par Pydantic, avec une tentative corrective si nécessaire. La synthèse contient aperçu, problèmes actifs, pathologies chroniques, allergies, facteurs de risque, traitement, éléments significatifs, évolutions, antécédents, points d’attention, suivi et événements chronologiques.

**Technique et API :** `PatientSummaryController`, `GeneratePatientSummaryRequest`, `PatientSummaryResource`, `PatientSummaryService` et les services de préparation ; `GET`, `POST`, `DELETE /patients/{id}/summary`. Le service interne expose `POST /api/v1/summarize/` et `GET /api/v1/health/`. Le frontend affiche la carte dans le dossier et l’espace médecin. Un avertissement demande systématiquement une validation professionnelle.

**Relations et limites :** patients, consultations, prescriptions et comptes rendus. La liste blanche et les expressions régulières n’établissent pas une anonymisation irréversible des textes libres. Le cache ne comprend pas la langue demandée dans sa clé. Le chargement n’exclut pas les rendez-vous programmés futurs non annulés. La validation Pydantic contrôle une structure, pas la véracité médicale. Aucun score clinique, taux d’hallucination ou bénéfice mesuré n’est établi ici ; le fournisseur et modèle réellement utilisés lors de la validation restent à préciser.

**Sources :** [PatientSummaryController](Backend/MediAssist/app/Http/Controllers/PatientSummaryController.php), [orchestration](Backend/MediAssist/app/Services/PatientSummary/PatientSummaryService.php), [agrégateur](Backend/MediAssist/app/Services/PatientSummary/MedicalHistoryAggregator.php), [prétraitement](Backend/MediAssist/app/Services/PatientSummary/MedicalHistoryPreprocessor.php), [filtrage](Backend/MediAssist/app/Services/PatientSummary/PatientAnonymizer.php), [client Django](Backend/MediAssist/app/Services/PatientSummary/DjangoSummaryClient.php), [pipeline Django](Backend/patient-summary-ai/summary/services/pipeline.py), [schéma de sortie](Backend/patient-summary-ai/summary/schemas.py), [carte React](Frontend/components/patient-summary-card.tsx).

### 5.17 Paramètres et jours de fermeture

**Objectif :** personnaliser les documents et l’organisation du cabinet. **Statut : réalisation retenue pour les réglages utilisés ; fermetures partiellement protégées.**

Les paramètres comprennent informations du cabinet, horaires, prix par défaut, actes, mesures personnalisées, modèles de certificats, fonds et dispositions d’impression. Ils sont stockés par utilisateur via le Query Builder, sans modèle Eloquent dédié identifié. L’état MFA affiché est dérivé de `users.two_factor_confirmed_at`, et non d’un simple interrupteur.

Les fermetures conservent une date unique, un motif et un créateur. Fermer un jour ne supprime pas les visites existantes ; l’interface peut lister les patients à contacter. Certains chemins de programmation refusent les dates fermées.

**Technique et API :** `SettingsController`, `ClosedDayController`, `ClosedDay` ; `/settings`, routes de fonds, `/closed-days`, `/closed-days/impact/{date}`. **Limites :** la création complète contrôle `appointment_date` mais enregistre `appointment_date_hidden`. La lecture d’impact est publique et renvoie des coordonnées patients. Plusieurs paramètres, notamment e-mails, SMS, résumé quotidien et délai d’inactivité, n’ont pas d’effet opérationnel démontré ; la liste blanche des réglages ne remplace pas une validation complète de leurs types et bornes.

**Sources :** [SettingsController](Backend/MediAssist/app/Http/Controllers/SettingsController.php), [ClosedDayController](Backend/MediAssist/app/Http/Controllers/ClosedDayController.php), [ClosedDay](Backend/MediAssist/app/Models/ClosedDay.php), [gestion des fermetures](Frontend/components/closed-days-manager.tsx), [page paramètres](Frontend/app/settings/page.tsx).

### 5.18 Exports, sauvegardes et liaison Drive

**Objectif :** extraire des données et conserver une archive externe. **Statut : exports implémentés ; sauvegarde/restauration partielles, non retenues comme reprise complète finalisée.**

L’export local produit une base SQLite ou un ZIP de CSV des tables sélectionnées. Il lit les valeurs SQL brutes : le masquage JSON du modèle `User` ne filtre pas automatiquement ses colonnes. La sauvegarde Drive collecte des patients et certaines relations, sérialise en JSON, chiffre l’archive avec un mot de passe dérivé par PBKDF2 et la téléverse. L’historique est associé à l’utilisateur connecté, mais les dossiers collectés ne sont pas filtrés par propriétaire.

**Technique et API :** `BackupController`, `BackupService`, `DatabaseExportService`, `EncryptionService`, `GoogleDriveService`, `BackupLog` ; `/backup/create`, `/export`, `/list`, `/restore`, `/history`, `DELETE /backup/{driveFileId}` ; routes web `/auth/google` et `/auth/google/callback`. La commande `backup:user --all` est planifiée à 02:00, sous réserve qu’un planificateur Laravel soit effectivement lancé.

**Relations et limites :** dossier, fichiers, comptes, Google et notifications. La restauration remplace des données à l’échelle de l’application. Elle réinsère par SQL brut des attributs déchiffrés lors de la sérialisation, sans réappliquer les casts chiffrés ; elle omet les numéros d’ordonnances et demandes. Les fichiers binaires, comptes rendus et résumés ne sont pas collectés comme une sauvegarde complète. L’archive AES-CBC ne contient pas de MAC ou tag d’authentification explicite. La liaison OAuth utilise un état encodé non signé et un utilisateur fourni dans cet état, sans rattachement solide à une session locale authentifiée. Une restauration fiable et un scénario de reprise doivent être validés avant de présenter cette capacité comme finalisée.

**Sources :** [BackupController](Backend/MediAssist/app/Http/Controllers/BackupController.php), [BackupService](Backend/MediAssist/app/Services/BackupService.php), [DatabaseExportService](Backend/MediAssist/app/Services/DatabaseExportService.php), [EncryptionService](Backend/MediAssist/app/Services/EncryptionService.php), [GoogleDriveService](Backend/MediAssist/app/Services/GoogleDriveService.php), [commande sauvegarde](Backend/MediAssist/app/Console/Commands/BackupUserData.php), [planification](Backend/MediAssist/routes/console.php).

### 5.19 Actualités médicales et recherche de cas externes

**Objectif :** donner accès à des informations et cas de référence. **Statut : interfaces et traitements implémentés ; disponibilité des sources et volume importé non confirmés.**

Les actualités agrègent neuf sources fixes, notamment institutionnelles et de presse. Chaque source est isolée en cas d’erreur ; le résultat est mis en cache trente minutes. La bibliothèque de cas utilise des corpus externes PMC-Patients et E3C, des filtres de langue et source, une recherche plein texte PostgreSQL et une attribution. Ces cas ne sont pas les dossiers des patients du cabinet.

**Technique et API :** `NewsController`, `ResearchCaseController`, `ResearchCase`, commandes d’import ; `GET /news`, `GET /research-cases`, `GET /research-cases/{id}`. Les routes sont publiques côté Laravel. Le menu principal expose les actualités sous la permission `research` ; la page de recherche de cas existe séparément et n’est pas équivalente à ce menu.

**Relations et limites :** données externes distinctes du dossier patient. La présence de commandes d’import ne prouve pas un corpus chargé ; aucun résultat de recherche ni volume réel n’est inventé. Le module ne démontre pas un moteur automatique de diagnostic différentiel. Les contraintes de licences mentionnées dans les données doivent être conservées lors de leur réutilisation.

**Sources :** [NewsController](Backend/MediAssist/app/Http/Controllers/NewsController.php), [ResearchCaseController](Backend/MediAssist/app/Http/Controllers/ResearchCaseController.php), [ResearchCase](Backend/MediAssist/app/Models/ResearchCase.php), [actualités web](Frontend/app/news/page.tsx), [recherche web](Frontend/app/research/page.tsx), [menu](Frontend/components/medical-sidebar.tsx), [commandes](Backend/MediAssist/app/Console/Commands).

<a id="s6"></a>
## 6. Base de données

### 6.1 Modèle clinique et modèles Eloquent

Le schéma suivant est reconstitué depuis les migrations. Le fichier de configuration permet plusieurs moteurs, mais les fonctions de recherche et plusieurs migrations rendent PostgreSQL nécessaire au fonctionnement complet décrit. Le service de résumé ne possède pas de base applicative ; le journal des rappels est séparé de PostgreSQL.

| Table PostgreSQL | Modèle | Clé et données principales | Relations et contraintes observées |
|---|---|---|---|
| `patients` | `Patient` | `ID_patient` ; identité, coordonnées, antécédents, allergies, notes, DDR, groupe sanguin | CIN nullable et unique ; plusieurs visites, certificats, documents et résumés |
| `appointments` | `Appointment` | `ID_RV` ; date, type, statut, ticket, montants, diagnostic, notes, actes et horaires | FK `ID_patient` vers patients, suppression en cascade |
| `case_descriptions` | `CaseDescription` | `id` ; description, constantes et mesures personnalisées | FK `ID_RV` ; pas d’unicité SQL sur ce champ, malgré la relation `hasOne` |
| `compte_rendus` | `CompteRendu` | `ID_CR` ; type et description | FK `ID_RV` vers rendez-vous |
| `medicaments` | `Medicament` | `ID_Medicament` ; nom, marque, dosage, composition, prix, laboratoire et référence | `ref_id` indexé ; lien logique au référentiel, sans FK déclarée |
| `analyses` | `Analysis` | `ID_Analyse` ; type, département, archivage et favori | Liens aux visites par pivot ; relation inverse du modèle incohérente |
| `appointment_medicament` | Pivot Eloquent | `ID_RV`, `ID_Medicament`, `ordonnance_no` ; dosage, fréquence, durée | PK composite à trois champs sous PostgreSQL ; deux FK |
| `appointment_analyse` | Pivot Eloquent | `ID_RV`, `ID_Analyse`, `analyse_no` | PK composite à trois champs sous PostgreSQL ; deux FK |
| `certificats_medicaux` | `Certificate` | `ID_CM` ; période et contenu | FK `ID_patient` |
| `patient_documents` | `PatientDocument` | `id` ; patient, nom, type, chemin, taille et date | Association applicative au patient ; aucune FK dans la migration de création |
| `patient_summaries` | `PatientSummary` | `id` ; patient, empreinte, état, synthèse, fournisseur, modèle, erreurs et horodatages | FK patient en cascade ; FK `generated_by` nullable vers utilisateur ; index patient/empreinte/état |

La relation `Appointment::caseDescription()` attend au plus une description par visite. Le schéma SQL autorise cependant plusieurs lignes : le diagramme de classes et le diagramme physique ne portent donc pas la même cardinalité sur ce point.

**Sources :** [modèles Eloquent](Backend/MediAssist/app/Models), [migrations](Backend/MediAssist/database/migrations), [configuration des connexions](Backend/MediAssist/config/database.php).

### 6.2 Administration et fonctions transversales

| Table | Modèle ou accès | Rôle et particularités |
|---|---|---|
| `users` | `User` | Profil, rôle, permissions JSON, mot de passe haché, liaison Google, MFA ; quatre rôles acceptés après migration |
| `user_settings` | Query Builder dans `SettingsController` | FK utilisateur et unicité `user_id` ; horaires, préférences, tarifs et modèles |
| `personal_access_tokens` | Sanctum | Relation polymorphe au détenteur du jeton, empreinte et expiration |
| `messages` | `Message` | FK expéditeur/destinataire, corps, lecture et suppression logique |
| `message_deletions` | `MessageDeletion` | FK message/utilisateur et unicité du couple pour le masquage individuel |
| `activity_logs` | `ActivityLog` | Acteur, action, sujet, IP ; certains liens sont des références sans FK |
| `app_notifications` | `AppNotification` | Type, niveau, titre, message, données et lecture ; notifications communes |
| `backup_logs` | `BackupLog` | FK utilisateur, fichier Drive, taille, état et erreur |
| `stock_items` | `StockItem` | Clé `ID_Stock`, quantité, seuil, fournisseur et péremption ; pas de FK vers médicaments |
| `closed_days` | `ClosedDay` | Date unique, motif et FK créateur nullable avec mise à null à la suppression |
| `custom_documents` | `CustomDocument` | Titre et contenu ; l’association au patient a été supprimée |
| `research_cases` | `ResearchCase` | Source, identifiant source, langue, texte, entités JSONB, licence et URL ; unicité source/identifiant et index plein texte PostgreSQL |

Les tables Laravel de sessions, réinitialisation de mot de passe, cache et tâches existent dans les migrations. Leur existence ne démontre pas un parcours de réinitialisation opérationnel ou un traitement métier asynchrone déjà utilisé. La colonne `deleted_at` de `users` existe, mais `User` n’utilise pas le trait `SoftDeletes` : elle ne prouve pas à elle seule une suppression logique des comptes.

**Sources :** [User](Backend/MediAssist/app/Models/User.php), [SettingsController](Backend/MediAssist/app/Http/Controllers/SettingsController.php), [Message](Backend/MediAssist/app/Models/Message.php), [migration des utilisateurs](Backend/MediAssist/database/migrations/0001_01_01_000000_create_users_table.php), [migration des cas externes](Backend/MediAssist/database/migrations/2026_08_25_000001_create_research_cases_table.php).

### 6.3 Référentiel pharmaceutique et journal des rappels

Le schéma `med_ref` contient les tables `medicament`, `laboratory`, `therapeutic_class`, `substance`, `medicament_substance`, `regime`, `remboursement` et `medicament_remboursement`. Les vues calculent fiches, remboursements et équivalents. Son script de chargement réinitialise le schéma cible : il ne doit pas être assimilé à une migration incrémentale non destructive. Il n’a pas été exécuté pour cette documentation.

`SentReminder` utilise la table SQLite `sent_reminders`, avec `appointment_id` unique, `patient_id`, date, téléphone normalisé, état, erreur et horodatage. Ces identifiants sont des références logiques à PostgreSQL, **sans clé étrangère entre les deux bases**. Le volume persistant du service évite de perdre ce journal à chaque recréation du conteneur.

**Sources :** [schéma de référence](scripts/med-scraper/schema.sql), [chargement](scripts/med-scraper/load_postgres.sh), [SentReminder](Backend/whatsapp-reminder-service/reminders/models.py), [configuration rappels](Backend/whatsapp-reminder-service/config/settings.py).

### 6.4 Migrations structurantes

Le répertoire Laravel comporte 81 migrations au moment du relevé ; ce nombre est un inventaire de fichiers, pas un nombre de migrations appliquées.

| Évolution | Migrations pertinentes |
|---|---|
| Socle clinique | [patients](Backend/MediAssist/database/migrations/2025_03_23_005846_create_patients_table.php), [rendez-vous](Backend/MediAssist/database/migrations/2025_03_23_005847_create_appointments_table.php), [description](Backend/MediAssist/database/migrations/2025_03_23_173953_create_case_descriptions_table.php) |
| Paramètres et accès | [paramètres](Backend/MediAssist/database/migrations/2026_01_23_125532_create_user_settings_table.php), [permissions](Backend/MediAssist/database/migrations/2026_01_25_183852_add_permissions_to_users_table.php), [élargissement des rôles](Backend/MediAssist/database/migrations/2026_09_22_170838_widen_users_role_check_constraint.php) |
| Identité et dossier | [responsable du mineur](Backend/MediAssist/database/migrations/2026_06_18_000001_add_guardian_to_patients_table.php), [documents patients](Backend/MediAssist/database/migrations/2026_02_01_021413_create_patient_documents_table.php) |
| Prescriptions multiples | [ordonnance_no](Backend/MediAssist/database/migrations/2026_08_18_000001_add_ordonnance_no_to_appointment_medicament_table.php), [analyse_no](Backend/MediAssist/database/migrations/2026_08_18_000002_add_analyse_no_to_appointment_analyse_table.php) |
| Organisation | [file d’attente](Backend/MediAssist/database/migrations/2026_08_30_000001_add_queue_number_to_appointments_table.php), [fermetures](Backend/MediAssist/database/migrations/2026_08_31_000002_create_closed_days_table.php), [rappel WhatsApp](Backend/MediAssist/database/migrations/2026_08_23_000001_add_whatsapp_reminder_hour_to_user_settings_table.php) |
| Synthèse et chiffrement | [résumés](Backend/MediAssist/database/migrations/2026_07_14_214040_create_patient_summaries_table.php), [conversion du résumé en texte chiffré](Backend/MediAssist/database/migrations/2026_09_24_172000_encrypt_patient_summaries_summary_json_column.php), [notes patient](Backend/MediAssist/database/migrations/2026_09_26_155425_encrypt_patients_notes_data.php), [colonnes MFA](Backend/MediAssist/database/migrations/2026_09_26_155450_add_two_factor_columns_to_users_table.php) |
| Documents libres | [suppression du lien patient](Backend/MediAssist/database/migrations/2026_08_25_000005_drop_patient_link_from_custom_documents.php) |

Certaines migrations exécutent aussi une conversion des données existantes, notamment le chiffrement. Elles nécessitent la clé applicative adéquate et ne doivent pas être considérées comme de simples changements de colonnes. La migration `2026_01_31_003314_move_ddr_to_patients.php` est vide : son nom ne constitue pas une preuve de déplacement effectif ; une migration ultérieure réalise cette évolution.

### 6.5 Diagramme entité-relation

Ce diagramme montre les tables et contraintes principales, sans toutes les colonnes ni les tables techniques Laravel. Les liens marqués **« logique sans FK »** ne sont pas des contraintes SQL. Les attributs du journal SQLite appartiennent à une autre base. Une double relation entre utilisateurs et messages distingue expéditeur et destinataire.

```mermaid
erDiagram
    patients ||--o{ appointments : "FK ID_patient"
    appointments ||--o{ case_descriptions : "FK ID_RV sans unicite"
    appointments ||--o{ compte_rendus : "FK ID_RV"
    appointments ||--o{ appointment_medicament : "FK ID_RV"
    medicaments ||--o{ appointment_medicament : "FK ID_Medicament"
    appointments ||--o{ appointment_analyse : "FK ID_RV"
    analyses ||--o{ appointment_analyse : "FK ID_Analyse"
    patients ||--o{ certificats_medicaux : "FK ID_patient"
    patients ||..o{ patient_documents : "logique sans FK"
    patients ||--o{ patient_summaries : "FK ID_patient"
    users o|--o{ patient_summaries : "FK generated_by nullable"
    users ||--o| user_settings : "FK user_id unique"
    users ||--o{ messages : "FK sender_id"
    users ||--o{ messages : "FK receiver_id"
    messages ||--o{ message_deletions : "FK message_id"
    users ||--o{ message_deletions : "FK user_id"
    users ||--o{ backup_logs : "FK user_id"
    users o|--o{ closed_days : "FK created_by nullable"
    users o|..o{ activity_logs : "logique sans FK"
    appointments ||..o| sent_reminders : "logique sans FK entre bases"
    patients ||..o{ sent_reminders : "logique sans FK entre bases"
    patients {
        bigint ID_patient PK
        string first_name
        string last_name
        date birth_day
        text notes
    }
    appointments {
        bigint ID_RV PK
        bigint ID_patient FK
        date appointment_date
        string status
        int queue_number
        int payement
        int credit
    }
    appointment_medicament {
        bigint ID_RV PK, FK
        bigint ID_Medicament PK, FK
        int ordonnance_no PK
        string dosage
        string frequence
        string duree
    }
    appointment_analyse {
        bigint ID_RV PK, FK
        bigint ID_Analyse PK, FK
        int analyse_no PK
    }
    patient_summaries {
        bigint id PK
        bigint ID_patient FK
        bigint generated_by FK
        string input_hash
        string status
        text summary_json
    }
    user_settings {
        bigint id PK
        bigint user_id FK, UK
        int whatsapp_reminder_hour
    }
    sent_reminders {
        bigint id PK
        bigint appointment_id UK
        bigint patient_id
        string status
        datetime sent_at
    }
    stock_items {
        bigint ID_Stock PK
        string name
        int quantity
        date expiration_date
    }
    custom_documents {
        bigint id PK
        string title
        text content
    }
    research_cases {
        bigint id PK
        string source
        string source_id
        text summary_text
    }
    app_notifications {
        bigint id PK
        string type
        datetime read_at
    }
```

Le lien résumé/utilisateur est nullable. Les tables indépendantes sont volontairement laissées sans association inventée. La référence pharmaceutique est détaillée dans son schéma SQL lié en 6.3 plutôt que d’être confondue avec le catalogue du cabinet.

<a id="s7"></a>
## 7. Architecture des API

### 7.1 Organisation et traitement

`bootstrap/app.php` charge `routes/api.php` avec le préfixe `/api` et `routes/web.php` pour la liaison Google. Les alias `role` et `permission` y sont enregistrés. Le parcours usuel est : routage → authentification → autorisation et quota éventuels → validation → contrôleur/service → modèle ou appel externe → réponse.

La table ci-dessous décrit les déclarations actuelles, sans prétendre qu’une liste de routes exécutée ou un contrat OpenAPI ont été validés. Plusieurs endpoints anciens coexistent. Les recherches statiques et la route paramétrique de rendez-vous exigent une vérification de résolution lors d’une future recette ; l’ordre déclaré n’est pas un contrat versionné.

**Notation :** A = `auth:sanctum` ; P(x) = permission `x` ; R(x) = rôle explicite. Sauf indication contraire, toutes les URI de 7.2 à 7.7 sont précédées de `/api`. L’administrateur passe le middleware de permission, mais le middleware de rôle vérifie les rôles explicitement listés.

**Sources :** [routes API](Backend/MediAssist/routes/api.php), [routes web](Backend/MediAssist/routes/web.php), [bootstrap](Backend/MediAssist/bootstrap/app.php), [EnsurePermission](Backend/MediAssist/app/Http/Middleware/EnsurePermission.php), [EnsureRole](Backend/MediAssist/app/Http/Middleware/EnsureRole.php).

### 7.2 Identité, comptes et MFA

| Méthode | URI | Contrôleur / action | Protection et fonction |
|---|---|---|---|
| GET | `/setup/status` | `SetupController::status` | Public ; état de première installation |
| POST | `/setup/create-admin` | `SetupController::createAdmin` | Public, quota compte et absence de tout utilisateur ; défaut décrit en 5.1 |
| POST | `/login` | `AuthController::login` | Public, quota connexion |
| POST | `/login/two-factor` | `TwoFactorController::loginChallenge` | Public, défi et quota MFA |
| GET | `/user` | `AuthController::user` | A ; utilisateur courant |
| PUT | `/user/profile` | `AuthController::updateProfile` | A et quota compte |
| POST | `/logout`, `/logout-all` | `AuthController` | A ; quota compte sur la révocation globale |
| POST | `/user/two-factor/enroll`, `/confirm` | `TwoFactorController` | A et quota compte |
| DELETE | `/user/two-factor` | `TwoFactorController::disable` | A et quota compte ; mot de passe courant |
| GET / POST | `/users` | `SettingsController::getUsers/createUser` | A + R(admin) ; quota compte sur création |
| PUT / DELETE | `/users/{id}` | `SettingsController::updateUser/deleteUser` | A + R(admin) ; quota compte sur modification |
| PUT | `/users/{id}/permissions` | `SettingsController::updateUserPermissions` | A + R(admin) |

Une méthode `AuthController::register` existe sans route d’inscription publique correspondante dans le fichier examiné. Elle n’est donc pas présentée comme un parcours utilisateur disponible.

### 7.3 Patients, dossiers et documents

| Méthode | URI | Contrôleur | Protection et fonction |
|---|---|---|---|
| GET / POST | `/patients` | `PatientController` | A + P(patients) ; liste/création |
| GET | `/patients/search`, `/patients/search-v2` | `PatientController` | A + P(patients) ; recherche |
| GET / PUT | `/patients/{id}` | `PatientController` | A + P(patients) ; détail/modification |
| PATCH | `/patients/{id}/archive` | `PatientController` | A + P(patients) |
| GET | `/patients/{id}/last-medicaments`, `/patients/{patientId}/case-history` | `AppointmentController` | A + P(patients) |
| GET / POST | `/patients/{patientId}/documents` | `PatientDocumentController` | A + P(patients) ; quota de téléversement sur POST |
| GET | `/patients/{patientId}/documents/{documentId}/download` | `PatientDocumentController` | A + P(patients) |
| DELETE | `/patients/{patientId}/documents/{documentId}` | `PatientDocumentController` | A + P(patients) |
| GET / POST / DELETE | `/patients/{id}/summary` | `PatientSummaryController` | A + P(patients) + quota résumé sur les trois méthodes |
| GET | `/certificates/patient/{patientId}`, `/certificates/{certificate}` | `CertificateController` | A + P(patients) |
| POST | `/certificates` | `CertificateController` | A + P(patients) |
| DELETE | `/certificates/{certificate}` | `CertificateController` | A + P(patients) |
| GET / POST | `/custom-documents` | `CustomDocumentController` | A + P(letters) |
| GET / PUT / DELETE | `/custom-documents/{customDocument}` | `CustomDocumentController` | A + P(letters) |

`/patients/search` est déclaré deux fois, dont une vers `AppointmentController::search`. La déclaration ultérieure vise `PatientController` avec permission. Ce doublon doit être pris en compte lors de la maintenance ; il ne décrit pas deux services distincts à exposer.

### 7.4 Rendez-vous et espace médecin

| Méthode | URI | Action principale | Protection |
|---|---|---|---|
| GET | `/appointments/{date?}` | Liste journalière et groupes | A |
| GET | `/appointments/monthly-counts/{yearMonth}`, `/appointments/count/{date}` | Comptages | A |
| POST | `/appointments`, `/appointments/v1`, `/appointments/quick-add` | Création avec contrats différents | A |
| PUT / DELETE | `/appointments/{id}` | Modifier/supprimer une visite | A |
| POST | `/appointments/{id}/add-control` | Créer un contrôle ; `{id}` est ici un **identifiant patient** dans le contrôleur | A |
| POST | `/appointments/update-status`, `/appointments/reorder`, `/appointments/toggle-mutuelle` | File et attributs du rendez-vous | A |
| PUT | `/appointments/{id}/details` | Description, diagnostic, prescriptions et demandes | A |
| GET | `/appointments/{id}/edit-data`, `/appointments/{id}/last-info` | Données de consultation | A |
| GET | `/appointments/search-medicaments`, `/appointments/search-analyses` | Sélection dans la consultation | A |
| GET | `/case-descriptions/suggestions` | Suggestions historiques | A |
| POST | `/appointments/update-price`, `/appointments/update-credit`, `/appointments/toggle-free-consultation` | Actions financières | A + R(admin,doctor) |
| GET | `/medecin/dashboard`, `/medecin/appointments/{date}` | Espace de consultation | A + P(medecin) |
| POST | `/medecin/update-status`, `/medecin/navigate-patient`, `/medecin/return-to-consultation` | Actions de consultation | A + P(medecin) |
| GET | `/medecin/statistics`, `/medecin/statistics/chart-data`, `/medecin/statistics/range`, `/medecin/statistics/appointments-detail` | Indicateurs et détail | A + P(statistics) |

Ces routes montrent que la protection du dossier ne dépend pas uniformément de P(patients). Les routes de rendez-vous peuvent aussi retourner ou modifier des données cliniques.

### 7.5 Catalogues et stock

| Ressource | Endpoints déclarés | Contrôleur et protection |
|---|---|---|
| Médicaments | GET `/medicaments/search`, GET/POST `/medicaments`, PUT `/medicaments/{id}`, PATCH suffixes `/archive`, `/restore`, `/favorite` | `MedicamentController` ; A + P(medicaments) |
| Référence | GET `/medicaments/reference/search`, `/medicaments/reference/coverage`, POST `/medicaments/reference/import`, GET `/medicaments/{id}/remboursement`, `/equivalents` | `MedicamentReferenceController` ; A + P(medicaments), quota import |
| Analyses | GET `/analyses/search`, GET/POST `/analyses`, PUT/DELETE `/analyses/{id}`, PATCH suffixes `/archive`, `/restore`, `/favorite` | `AnalysisController` ; A + P(analyses) |
| Stock | GET `/stock/search`, GET/POST `/stock`, PUT `/stock/{id}`, PATCH suffixes `/archive`, `/restore`, `/adjust-quantity` | `StockController` ; A + P(stock) |

### 7.6 Coordination et paramètres

| Ressource | Endpoints déclarés | Protection |
|---|---|---|
| Messagerie | GET `/messages/users`, `/conversations`, `/unread-count`, GET/POST `/messages/{userId}`, PATCH `/messages/{userId}/read`, DELETE `/messages/{messageId}`, DELETE `/messages/conversation/{partnerId}` | A ; restrictions de participation/suppression dans `MessageController` |
| Paramètres | GET `/settings` ; PUT `/settings` | A ; P(settings) supplémentaire sur PUT |
| Fonds de documents | POST `/settings/upload-background`, `/upload-facture-background`, `/upload-certificate-background`, `/upload-analyse-background` | A + P(settings) et quota téléversement |
| Consultation des fonds | GET `/settings/ordonnance-background/{filename}`, `/facture-background/{filename}`, `/certificate-background/{filename}`, `/analyse-background/{filename}` | Public ; images des modèles |
| Audit et notifications | GET `/activity-logs`, `/notifications`, POST `/notifications/read-all`, `/notifications/{id}/read` | A + R(admin) |
| Refus de page | POST `/security/log-page-access-denied` | A ; contrôle du signalement dans `ActivityController` |
| Fermetures | GET `/closed-days`, `/closed-days/impact/{date}` | Public, y compris l’impact contenant des coordonnées |
| Fermetures | POST `/closed-days`, DELETE `/closed-days/{date}` | A + R(admin) |
| Actualités | GET `/news` | Public ; quota par IP |
| Cas de référence | GET `/research-cases`, `/research-cases/{id}` | Public |

Les suffixes abrégés d’une ligne appartiennent au même préfixe de ressource. Les fonds publics sont des éléments de modèle documentaire ; cela ne rend pas publiques les pièces jointes du dossier.

### 7.7 Exports et services spécialisés

| Service | Méthode et chemin | Traitement et protection |
|---|---|---|
| Sauvegardes Laravel | POST `/backup/create`, `/backup/restore`, GET `/backup/export`, `/backup/list`, `/backup/history`, DELETE `/backup/{driveFileId}` | A + R(admin) + quota sauvegarde ; fonctions partielles décrites en 5.18 |
| OAuth Google, routes web sans préfixe API | GET `/auth/google`, GET `/auth/google/callback` | `BackupController` ; défaut de rattachement de l’état décrit en section 8 |
| Résumé Django | POST `/api/v1/summarize/` | `SummarizeView`, clé `X-API-Key`, validation et quota |
| Santé résumé | GET `/api/v1/health/` | Public ; disponibilité du processus, pas préparation complète du fournisseur |
| Rappels Django | GET `/api/health`, POST `/api/send-now?dry_run=1` | Réseau interne prévu ; pas d’authentification applicative sur ces vues |

**Sources :** [vues résumé](Backend/patient-summary-ai/summary/views.py), [URLs résumé](Backend/patient-summary-ai/summary/urls.py), [URLs rappels](Backend/whatsapp-reminder-service/reminders/urls.py), [vues rappels](Backend/whatsapp-reminder-service/reminders/views.py).

### 7.8 Contrats et gestion des erreurs

| Contrat | Champs ou comportement significatifs |
|---|---|
| Connexion | `email`, `password`, `device_name` facultatif ; réponse utilisateur/jeton ou défi `two_factor_required` |
| Second facteur | `challenge`, `code`, `device_name` facultatif ; jeton uniquement après validation |
| Patient | Identité, naissance, genre, téléphone ; CIN ou responsable selon l’âge ; validation côté Laravel |
| Création complète de visite | `patient_id`, `appointment_type` parmi `consultation`/`controle`, `appointment_date_hidden` au format ISO ; contrôle de fermeture sur un autre champ, défaut connu |
| Variante `/appointments/v1` | `patient_id`, `type` parmi `Consultation`/`Control`, `appointment_date` ; règles de date différentes |
| Changement de statut | `appointment_id`, clé parmi `scheduled`, `waiting`, `preparing`, `consulting`, `completed`, `canceled` ; traduction vers les libellés en base |
| Détails de consultation | Diagnostic, description, constantes, `medicaments[]` avec posologie et numéro, `analyses[]` avec numéro ; remplacement des pivots, même si les listes ne sont pas fournies |
| Génération de résumé | `force` booléen facultatif, `language` limitée à `fr`/`en` ; niveau de détail non exposé par cette requête Laravel |
| Service résumé interne | `request_id`, `options`, `patient`, `consultations` ; réponse `status`, `summary`, `meta`, `disclaimer` |

Les listes patients utilisent une pagination Laravel ; plusieurs catalogues utilisent une enveloppe différente. Le client web normalise le transport, mais pas un schéma métier unique. `PatientSummaryResource` retourne un objet sans enveloppe `data` et inclut un avertissement, y compris pour un résultat réutilisé.

Les codes usuels sont 401 pour absence d’authentification, 403 pour refus, 404 pour absence, 422 pour validation métier et 429 pour quota. Ce ne sont pas des garanties uniformes : certains blocs `catch` transforment des absences ou erreurs de validation en 500. Le contrôleur du résumé traduit un dossier insuffisant en 422 et l’indisponibilité ou une réponse invalide du service en 503. Le service Django possède sa propre enveloppe d’erreurs avec identifiant de requête et codes internes.

Le client IA Laravel prévoit deux nouvelles tentatives avec attentes de 200 puis 600 ms sur erreurs de connexion ou réponses 5xx, et un coupe-circuit après échecs successifs. La réponse Django est validée structurellement ; le contenu clinique reste soumis à relecture.

**Sources :** [AppointmentController](Backend/MediAssist/app/Http/Controllers/AppointmentController.php), [requête résumé](Backend/MediAssist/app/Http/Requests/GeneratePatientSummaryRequest.php), [ressource résumé](Backend/MediAssist/app/Http/Resources/PatientSummaryResource.php), [client Django](Backend/MediAssist/app/Services/PatientSummary/DjangoSummaryClient.php), [exceptions Django](Backend/patient-summary-ai/summary/exception_handler.py), [sérialiseurs Django](Backend/patient-summary-ai/summary/serializers.py), [client web](Frontend/lib/api.ts).

<a id="s8"></a>
## 8. Sécurité applicative

### 8.1 Authentification et TOTP

Les mots de passe utilisent le hachage Laravel, avec des règles minimales et un contrôle de compromission sur les parcours concernés. Sanctum émet des jetons personnels par appareil. L’expiration par défaut déclarée est de 43 200 minutes, soit trente jours, paramétrable par environnement ; elle ne correspond pas automatiquement au réglage d’inactivité de l’interface. Une tâche de purge est déclarée.

Le jeton web est conservé dans `localStorage`. Les commentaires évoquant des cookies HTTP-only dans certains fichiers ne décrivent pas le mécanisme réellement utilisé par `auth-api.ts`. Une exécution JavaScript malveillante sur l’origine pourrait accéder au jeton.

La double authentification n’est active qu’après confirmation. Le secret et les codes de récupération sont chiffrés au repos et masqués dans la sérialisation. Les défis sont conservés cinq minutes dans le cache ; la vérification TOTP tolère une fenêtre d’un intervalle de part et d’autre. Après succès, le défi est retiré et le code de récupération éventuellement consommé. Les opérations de consommation ne démontrent pas un usage unique atomique sous concurrence ; aucun test dédié MFA n’a été identifié dans la suite examinée.

**Sources :** [AuthController](Backend/MediAssist/app/Http/Controllers/AuthController.php), [sanctum.php](Backend/MediAssist/config/sanctum.php), [auth-api.ts](Frontend/lib/auth-api.ts), [TwoFactorService](Backend/MediAssist/app/Services/TwoFactorService.php), [TwoFactorController](Backend/MediAssist/app/Http/Controllers/TwoFactorController.php).

### 8.2 Rôles et permissions

`EnsureRole` vérifie une liste de rôles ; `EnsurePermission` accorde un accès administrateur ou recherche la clé demandée dans le JSON de permissions. Les utilisateurs non administrateurs n’héritent pas d’une matrice exhaustive du seul fait de leur rôle.

Le frontend masque des liens et bloque certaines pages selon `Frontend/lib/permissions.ts`. Ces gardes améliorent l’interface mais ne remplacent pas le contrôle serveur. La permission du tableau d’accueil apparaît dans le menu sans contrôle de page équivalent dans cette table de correspondance. Les routes de rendez-vous restent largement accessibles à tout utilisateur authentifié ; aucune isolation par patient ou cabinet n’est implémentée.

**Sources :** [EnsureRole](Backend/MediAssist/app/Http/Middleware/EnsureRole.php), [EnsurePermission](Backend/MediAssist/app/Http/Middleware/EnsurePermission.php), [permissions web](Frontend/lib/permissions.ts), [enveloppe web](Frontend/components/layout-wrapper.tsx), [routes](Backend/MediAssist/routes/api.php).

### 8.3 Validation et limitation des requêtes

Les contrôleurs utilisent les règles Laravel pour les types, bornes, dates, existence de relations et valeurs énumérées. La requête de résumé possède une classe dédiée. Les requêtes SQL construites à partir de recherches utilisent généralement des paramètres liés ; les tris étudiés utilisent des listes autorisées. Une protection ne doit cependant pas être étendue par hypothèse à tous les champs ou contrôleurs.

Les pièces jointes du dossier limitent les formats, la taille et le contenu MIME réel via `finfo`. Le stockage local privé et les routes de téléchargement protégées sont distincts des fonds d’impression publics. Les documents privés ne sont pas pour autant chiffrés par ce seul choix de disque.

| Limiteur Laravel | Valeur déclarée | Clé principale |
|---|---|---|
| `login` | 5/minute | E-mail et IP |
| `two-factor` | 5/minute | Défi ou IP |
| `patient-summary` | 5/minute | Utilisateur ou IP |
| `account-security` | 10/minute | Utilisateur ou IP |
| `heavy-upload` | 20/minute | Utilisateur ou IP |
| `bulk-import` | 10/minute | Utilisateur ou IP |
| `backup-ops` | 5/minute | Utilisateur ou IP |
| `news-feed` | 10/minute | IP |

Redis est choisi pour le cache Laravel dans Docker. Le quota du service de résumé est configurable, avec une valeur par défaut de 10/minute par clé ; faute de cache partagé configuré côté Django, son compteur est local au processus et n’impose pas un quota global strict entre les trois workers Gunicorn déclarés.

**Sources :** [AppServiceProvider](Backend/MediAssist/app/Providers/AppServiceProvider.php), [UploadedFileGuard](Backend/MediAssist/app/Support/UploadedFileGuard.php), [PatientDocumentController](Backend/MediAssist/app/Http/Controllers/PatientDocumentController.php), [filesystems.php](Backend/MediAssist/config/filesystems.php), [configuration Django](Backend/patient-summary-ai/config/settings/base.py), [quota Django](Backend/patient-summary-ai/summary/throttling.py).

### 8.4 Chiffrement et réduction des identifiants transmis

| Données | Mécanisme constaté | Portée |
|---|---|---|
| Mot de passe | Hachage Laravel | Vérification sans conservation du mot de passe en clair |
| Notes et portrait patient | Cast `encrypted` | Attributs gérés via Eloquent ; anciennes valeurs à convertir si nécessaire |
| Diagnostic et notes de visite | Cast `encrypted` | Conversion de données prévue par migration |
| Description du compte rendu | Cast `encrypted` | Colonne élargie en texte et conversion prévue |
| Résumé | Cast `encrypted:array` | Colonne convertie de JSON en texte chiffré |
| Secret TOTP et codes de récupération | Casts chiffrés et champs masqués | Protection en base et dans les réponses ordinaires |
| Archive Drive | AES-256-CBC, sel et IV aléatoires, PBKDF2-SHA256 | Format sans authentification explicite du chiffré |

Ce dispositif ne chiffre pas toute la base. Identité, CIN, téléphone, allergies, pathologies chroniques et certains textes cliniques restent en clair. Les jetons Google sont masqués dans les réponses du modèle mais ne possèdent pas de cast chiffré. Les accès SQL bruts ne déclenchent pas les casts ; ce point affecte la restauration et les exports.

Avant envoi au résumé, une liste blanche élimine des champs directs et une référence HMAC remplace l’identifiant patient. Des expressions régulières traitent certains motifs d’e-mail, téléphone et CIN ; Django contrôle à nouveau les clés et valeurs. **Il s’agit d’une réduction d’identifiants et d’une pseudonymisation technique, sans garantie d’anonymisation complète des textes libres.** Un nom librement saisi peut ne pas être reconnu. Le choix d’un fournisseur distant implique un transfert du contenu clinique filtré.

**Sources :** [Patient](Backend/MediAssist/app/Models/Patient.php), [Appointment](Backend/MediAssist/app/Models/Appointment.php), [CompteRendu](Backend/MediAssist/app/Models/CompteRendu.php), [PatientSummary](Backend/MediAssist/app/Models/PatientSummary.php), [User](Backend/MediAssist/app/Models/User.php), [EncryptionService](Backend/MediAssist/app/Services/EncryptionService.php), [PatientAnonymizer](Backend/MediAssist/app/Services/PatientSummary/PatientAnonymizer.php), [contrôle Django](Backend/patient-summary-ai/summary/validators/pii_guard.py).

### 8.5 Protection HTTP, navigateur et infrastructure

Laravel ajoute `nosniff`, interdiction d’intégration en iframe, politique de référent, politique de capacités et CSP. Next.js ajoute aussi des en-têtes ; sa CSP autorise les scripts et styles inline, ce qui limite sa protection contre certaines injections. Le CORS Laravel utilise une liste d’origines et n’active pas les cookies interorigines ; il n’est pas une protection d’autorisation pour les clients non navigateurs.

Le HSTS est conditionnel à la détection HTTPS. Or Nginx écoute en HTTP dans la configuration active, et son exemple TLS reste commenté. Le code déclare également la confiance envers tous les proxies ; la pertinence de cette confiance dépend de l’isolation réseau réelle. Le mode PostgreSQL `sslmode=require` est la valeur de repli Laravel, sans preuve du chiffrement effectif des autres clients de base ou de la validation du certificat serveur.

Les ports publiés de Redis et du résumé doivent être pris en compte dans l’exposition réelle.

**Sources :** [SecurityHeaders](Backend/MediAssist/app/Http/Middleware/SecurityHeaders.php), [next.config.mjs](Frontend/next.config.mjs), [cors.php](Backend/MediAssist/config/cors.php), [bootstrap](Backend/MediAssist/bootstrap/app.php), [database.php](Backend/MediAssist/config/database.php), [Nginx](nginx/default.conf), [Compose](docker-compose.yml).

### 8.6 Traçabilité et limites prioritaires

`ActivityLogger` assainit les caractères de contrôle et limite la longueur des descriptions. Il enregistre les événements de sécurité dans la base et un canal de fichier, avec alerte externe facultative. Les journaux du résumé Laravel utilisent un identifiant de corrélation et des métadonnées. Cependant, le gestionnaire d’erreurs Django journalise aussi une partie du détail d’exception ; une absence totale de contenu sensible dans tous les journaux n’est donc pas démontrée.

Les constats prioritaires, issus de la lecture du code et non d’essais d’exploitation, sont :

1. La route publique d’impact des fermetures retourne des coordonnées patients.
2. Les accès cliniques et les rôles ne sont pas contrôlés uniformément entre les différentes routes.
3. La liaison OAuth Drive repose sur un état encodé non signé et un identifiant utilisateur fourni, avec traitement `stateless()`.
4. La restauration contourne le chiffrement Eloquent et ne reconstruit pas fidèlement toutes les données.
5. HTTP, CSP inline, stockage web du jeton et composants publiés limitent les protections globales.
6. Le déclenchement interne des rappels n’a pas d’authentification applicative : sa protection dépend du réseau.

Aucun audit complet, certification ou conformité réglementaire n’est établi par ce document. Les documents de sécurité existants constituent des éléments de contexte ; le comportement décrit reste fondé sur le code vérifié.

**Sources :** [ActivityLogger](Backend/MediAssist/app/Services/ActivityLogger.php), [exceptions Django](Backend/patient-summary-ai/summary/exception_handler.py), [ClosedDayController](Backend/MediAssist/app/Http/Controllers/ClosedDayController.php), [BackupController](Backend/MediAssist/app/Http/Controllers/BackupController.php), [BackupService](Backend/MediAssist/app/Services/BackupService.php), [vues rappels](Backend/whatsapp-reminder-service/reminders/views.py).

<a id="s9"></a>
## 9. Interface utilisateur

### 9.1 Pages principales

| Chemin web | Usage | Sources |
|---|---|---|
| `/setup`, `/login` | Première installation et connexion avec étape MFA | [setup](Frontend/app/setup/page.tsx), [login](Frontend/app/login/page.tsx) |
| `/` | Accueil, file d’attente, calendrier et actions rapides | [accueil](Frontend/app/page.tsx) |
| `/patients`, `/patients/[id]` | Recherche, filtres, création, dossier, historique et documents | [liste](Frontend/app/patients/page.tsx), [dossier](Frontend/app/patients/[id]/page.tsx) |
| `/appointments/[id]`, `/appointments/[id]/ordonnance` | Consultation et prescription | [consultation](Frontend/app/appointments/[id]/page.tsx), [ordonnance](Frontend/app/appointments/[id]/ordonnance/page.tsx) |
| `/medecin` | Patient courant et déroulement des consultations | [espace médecin](Frontend/app/medecin/page.tsx) |
| `/medecin/statistics` | Indicateurs, filtres temporels, graphiques et détail | [statistiques](Frontend/app/medecin/statistics/page.tsx) |
| `/medicaments`, `/analyses`, `/stock` | Catalogues et ressources | [médicaments](Frontend/app/medicaments/page.tsx), [analyses](Frontend/app/analyses/page.tsx), [stock](Frontend/app/stock/page.tsx) |
| `/letters`, `/letters/new`, `/letters/[id]` | Liste, rédaction et modification des lettres | [liste](Frontend/app/letters/page.tsx), [création](Frontend/app/letters/new/page.tsx), [édition](Frontend/app/letters/[id]/page.tsx) |
| `/news`, `/research` | Actualités et cas externes | [actualités](Frontend/app/news/page.tsx), [cas](Frontend/app/research/page.tsx) |
| `/settings`, `/profile` | Paramétrage, comptes, documents, intégrations et profil/MFA | [paramètres](Frontend/app/settings/page.tsx), [profil](Frontend/app/profile/page.tsx) |

La présence de pages ne signifie pas que chaque page est exposée dans le menu à chaque rôle. `MedicalSidebar` contrôle les liens ; `LayoutWrapper` contrôle les préfixes configurés dans la correspondance de permissions. La page de cas externes existe, mais le menu expose les actualités sous la clé de permission `research`.

### 9.2 Composants et état

Les composants `components/ui/` et les composants voisins fournissent boutons, champs, tableaux, dialogues, listes et notifications visuelles. Les composants métier regroupent calendrier, cartes patients, saisie rapide, éditeur d’ordonnance, cartes de résumé, gestion des fermetures et aperçus documentaires.

Les contextes partagés sont surtout l’authentification, la messagerie et la synchronisation. Les hooks métier encapsulent les appels et états de chargement : `use-patients`, `use-appointments`, `use-medicaments`, `use-analyses`, `use-stock` et `use-patient-summary`. Les erreurs de génération du résumé sont traduites en messages français ; le chargement du dernier résumé est distinct de sa génération.

Il existe deux caches côté rendez-vous et client HTTP, ainsi que des événements locaux d’invalidation. La synchronisation entre onglets ne constitue pas une synchronisation réseau entre postes : celle-ci dépend des requêtes périodiques vers Laravel. Le mode de secours de l’authentification peut rétablir un utilisateur stocké après une erreur réseau ; ce n’est pas un fonctionnement métier complet hors connexion.

**Sources :** [composants](Frontend/components), [hooks](Frontend/hooks), [AuthProvider](Frontend/components/auth-provider.tsx), [ChatProvider](Frontend/components/chat-provider.tsx), [GlobalSyncProvider](Frontend/components/global-sync-provider.tsx), [hook résumé](Frontend/hooks/use-patient-summary.ts).

### 9.3 Formulaires, impression et appels backend

Les formulaires utilisent des composants React, états locaux et, selon l’écran, des bibliothèques dédiées. La validation serveur reste la référence. Les sauvegardes de montants peuvent être déclenchées après un délai de saisie ; les actions de file et de messagerie utilisent aussi des mises à jour optimistes.

Les clients `api.ts`, `auth-api.ts`, `medecin-api.ts`, `chat-api.ts` et `research-api.ts` organisent les échanges. Les types TypeScript décrivent le contrat attendu mais ne prouvent pas sa validation à l’exécution. Les différences entre réponses paginées et enveloppes doivent être conservées lors de toute évolution.

Les aperçus d’ordonnances, factures et certificats composent une page imprimable dans une iframe puis appellent `print()`. Les fonds sont résolus à partir de l’origine backend. Un utilisateur peut choisir une imprimante ou une sortie PDF selon les possibilités du navigateur ; ce parcours ne prouve pas la génération ni l’archivage d’un PDF signé côté serveur.

**Sources :** [api.ts](Frontend/lib/api.ts), [auth-api.ts](Frontend/lib/auth-api.ts), [medecin-api.ts](Frontend/lib/medecin-api.ts), [chat-api.ts](Frontend/lib/chat-api.ts), [research-api.ts](Frontend/lib/research-api.ts), [aperçu ordonnance](Frontend/components/ordonnance-print-preview.tsx), [aperçu facture](Frontend/components/facture-print-preview.tsx), [aperçu certificat](Frontend/components/certificate-print-preview.tsx).

<a id="s10"></a>
## 10. Tests et déploiement

### 10.1 Inventaire des tests présents

| Partie | Tests repérés | Limites |
|---|---|---|
| Laravel | 10 fichiers `*Test.php`, 80 méthodes nommées `test…` ; deux fichiers d’exemple et huit fichiers surtout consacrés au résumé | Le nombre est un inventaire statique, pas un nombre de tests réussis ; certaines méthodes peuvent être paramétrées |
| Résumé Django | 9 fichiers `test_*.py`, 122 fonctions/méthodes nommées | Validation, permissions, quotas, fournisseurs, prompts et réponses ; simulations ne prouvent pas un appel réel à chaque fournisseur |
| Frontend | Scripts ponctuels `test_api.js` et `test_settings.js` | Pas de suite structurée de tests d’interface ou de bout en bout identifiée |
| Rappels WhatsApp | Commande et option de simulation `--dry-run` | Pas de suite automatisée dédiée identifiée ; une simulation n’établit pas une livraison de message |
| MFA et modules métier courants | Code présent | Pas de couverture automatisée dédiée suffisante identifiée pour qualifier ces parcours de validés par les tests du dépôt |

**Sources :** [tests Laravel](Backend/MediAssist/tests), [tests Django](Backend/patient-summary-ai/summary/tests), [phpunit.xml](Backend/MediAssist/phpunit.xml), [pytest.ini](Backend/patient-summary-ai/pytest.ini), [test_api.js](Frontend/test_api.js), [test_settings.js](Frontend/test_settings.js), [commande de simulation](Backend/whatsapp-reminder-service/reminders/management/commands/send_reminders.py).

PHPUnit utilise SQLite en mémoire. Certaines migrations adaptent leurs opérations à ce moteur, par exemple en omettant les index plein texte ou la reconstruction PostgreSQL des clés composites. La réussite éventuelle sous SQLite ne prouverait donc pas la recherche PostgreSQL, les contraintes finales ou les comportements de concurrence en production.

### 10.2 Contrôles réellement exécutés et validations déclarées

| Élément | Résultat et origine |
|---|---|
| Lecture des sources | Réalisée par Codex ; aucune exécution métier n’en est déduite |
| Syntaxe PHP | `php -l` exécuté sur 187 fichiers sélectionnés des répertoires Laravel `app`, `bootstrap`, `config`, `routes`, `database`, `tests`, hors cache et contrôleur extérieur au périmètre ; aucune erreur de syntaxe |
| Syntaxe Python | Analyse `ast.parse` de 65 fichiers des deux services retenus, hors environnements virtuels ; aucune erreur de syntaxe |
| Suites PHPUnit/pytest | Non exécutées lors de cette phase documentaire |
| Build, typage, tests navigateur et charge | Non exécutés lors de cette phase documentaire |
| Migrations et restauration | Non exécutées ; état de la base réelle non vérifié |
| Résumé et WhatsApp | Fonctionnement de bout en bout confirmé par l’étudiant ; pas de nouvel appel LLM ou envoi de message par Codex |
| Liens et structure de ce document | Vérifiés avant livraison ; ce contrôle ne constitue pas une recette du logiciel |
| Diagrammes | Contrôles structurels et relecture ; rendu visuel par un moteur Mermaid non exécuté dans cette phase |

Les contrôles syntaxiques ne valident ni les dépendances chargées, ni les relations Eloquent à l’exécution, ni la qualité des résultats. Les résultats médicaux et performances ne sont pas chiffrés en l’absence de mesures.

### 10.3 Intégration continue

Le workflow `security-audit.yml` déclare un audit Composer, un audit npm du frontend et des audits pip sur les services listés. Il se déclenche sur les événements Git configurés et selon une planification hebdomadaire. Il ne décrit ni exécution des tests métier, ni build applicatif, ni déploiement automatique. Les laboratoires expérimentaux ne sont pas retenus ici comme composants livrés.

La configuration Next.js contient `ignoreDuringBuilds: true` pour ESLint et `ignoreBuildErrors: true` pour TypeScript. Un build réussi ne garantit donc pas l’absence d’erreurs de typage ou de lint. Aucun résultat récent de CI distante n’a été consulté.

**Sources :** [workflow](.github/workflows/security-audit.yml), [configuration Next.js](Frontend/next.config.mjs), [scripts npm](Frontend/package.json).

### 10.4 Prérequis et variables d’environnement

| Composant | Prérequis à préparer | Noms de paramètres pertinents, sans valeurs confidentielles |
|---|---|---|
| Laravel | PHP compatible, Composer, PostgreSQL ; extensions requises par l’application ; PDO SQLite pour l’export local à vérifier | `APP_ENV`, `APP_DEBUG`, `APP_URL`, `APP_KEY`, `DB_CONNECTION`, `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, `DB_SSLMODE` |
| Frontend | Node.js compatible avec les dépendances, npm | `NEXT_PUBLIC_API_URL` ; URL publique atteignable depuis le navigateur |
| Cache | Redis pour le mode Docker décrit | `CACHE_STORE`, `REDIS_HOST`, `REDIS_PORT` et paramètres d’accès si nécessaires |
| Résumé | Python compatible, dépendances installées, fournisseur accessible | `DJANGO_SECRET_KEY`, `SERVICE_API_KEY`, `DJANGO_ALLOWED_HOSTS`, `LLM_PROVIDER`, modèle et paramètres du fournisseur |
| Client Laravel du résumé | URL et clé cohérentes avec Django | `DJANGO_AI_BASE_URL`, `DJANGO_AI_API_KEY`, `DJANGO_AI_TIMEOUT`, `DJANGO_AI_CONNECT_TIMEOUT` |
| Rappels | Connexion PostgreSQL, stockage SQLite persistant et configuration Meta valide | `DB_*`, `CLINIC_TIMEZONE`, `SQLITE_PATH`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG` |
| Drive facultatif | Application OAuth et URI de retour configurées | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `FRONTEND_URL` |

Les secrets doivent être renseignés localement par l’exploitant ; leurs valeurs ne figurent pas dans cette documentation. Ne pas régénérer `APP_KEY` sur une installation contenant déjà des données chiffrées : cette clé est nécessaire à leur lecture et intervient dans d’autres traitements.

**Sources :** [services Laravel](Backend/MediAssist/config/services.php), [configuration base](Backend/MediAssist/config/database.php), [configuration résumé](Backend/patient-summary-ai/config/settings/base.py), [configuration rappels](Backend/whatsapp-reminder-service/config/settings.py), [Dockerfile Laravel](Backend/MediAssist/Dockerfile), [Dockerfile frontend](Frontend/Dockerfile).

### 10.5 Procédure de démarrage local — à valider sur une installation isolée

**Les commandes de cette section sont documentées, non exécutées pendant cette phase.** Les étapes de création de clé et de migration concernent une base de développement préparée. Elles ne constituent pas une procédure de mise à jour de production.

Pour une nouvelle installation, préparer un fichier `.env` Laravel à partir de l’exemple s’il n’existe pas, renseigner PostgreSQL et les paramètres des services, puis exécuter depuis `Backend/MediAssist/` :

```bash
composer install
php artisan key:generate
php artisan migrate
php artisan serve --host=127.0.0.1 --port=8000
```

La génération de clé doit être omise si l’installation possède déjà sa clé. Les migrations peuvent transformer des données : une base existante doit faire l’objet d’une procédure distincte avec sauvegarde vérifiée. Le défaut d’initialisation administrateur doit être résolu et testé séparément avant de considérer l’installation neuve comme prête ; ce document ne propose pas de modification du code.

Dans un autre terminal, depuis `Frontend/`, préparer `NEXT_PUBLIC_API_URL` pour l’installation locale puis lancer :

```bash
npm ci
npm run dev
```

Le mode applicatif construit se lance avec `npm run build` puis `npm start`. Les réécritures actuelles pointent vers `127.0.0.1:8000`. Si le navigateur utilise l’URL API directement, son origine doit être admise par le CORS Laravel.

Pour le résumé, depuis `Backend/patient-summary-ai/`, dans un environnement Python dédié et avec ses variables préparées :

```bash
python -m pip install -r requirements.txt
DJANGO_SETTINGS_MODULE=config.settings.dev python manage.py runserver 127.0.0.1:8002
```

La disponibilité du fournisseur reste nécessaire ; le contrôle `/api/v1/health/` vérifie seulement le service HTTP. Le mécanisme ne lance pas un fournisseur LLM à lui seul.

Pour les rappels, depuis `Backend/whatsapp-reminder-service/`, dans un environnement Python dédié :

```bash
python -m pip install -r requirements.txt
python manage.py migrate
python manage.py send_reminders --dry-run
```

La simulation ne doit pas être confondue avec un envoi. Pour activer le planificateur local une fois la configuration et les destinataires de test maîtrisés :

```bash
RUN_SERVER=true python manage.py runserver 127.0.0.1:8200 --noreload
```

Cette dernière commande autorise des envois réels selon l’heure et les données sélectionnées. `--noreload` évite de multiplier les initialisations du serveur de développement. Le service conserve normalement une seule instance du planificateur par processus.

**Sources :** [README](README.md), [package frontend](Frontend/package.json), [manage.py résumé](Backend/patient-summary-ai/manage.py), [initialisation des rappels](Backend/whatsapp-reminder-service/reminders/apps.py), [commande rappels](Backend/whatsapp-reminder-service/reminders/management/commands/send_reminders.py).

### 10.6 Docker, Nginx et PostgreSQL

| Service retenu | Exécution déclarée | Persistance et réseau |
|---|---|---|
| `backend` | PHP 8.4-FPM, application dans `/var/www` | Code monté depuis l’hôte, volume de dépendances, PostgreSQL et Redis |
| `frontend` | Node 20 Alpine, build Next.js puis `next start` | Port hôte 3000 ; URL API intégrée au build |
| `nginx` | Image Nginx et configuration FastCGI | Port hôte 8000 vers HTTP 80 ; documents Laravel accessibles selon routage |
| `redis` | Image déclarée dans Compose | Port 6379 publié ; cache, pas une archive des données métier |
| `patient-summary-ai` | Python 3.12 et Gunicorn, trois workers | Port 8002 publié ; pas de base de données applicative |
| `whatsapp-reminder` | Migration SQLite puis Gunicorn, un worker | Volume `whatsapp_reminder_data` ; pas de port hôte publié |
| `db`, uniquement dans l’override | PostgreSQL 16 | Volume `mediassist_pgdata`, contrôle de santé et port 5432 publié |

Le fichier principal pointe Laravel et les rappels vers un PostgreSQL installé sur l’hôte. L’override ajoute un PostgreSQL conteneurisé et redirige Laravel vers `db`, mais **ne redirige pas les rappels**. Les deux services peuvent donc lire des bases différentes si la configuration n’est pas harmonisée. La valeur `sslmode=require` de Laravel peut aussi nécessiter une adaptation selon la configuration TLS réelle du PostgreSQL local ; la présence de l’image PostgreSQL ne certifie pas cette connexion.

Les commandes suivantes décrivent un démarrage ciblé avec **le fichier principal seulement et PostgreSQL sur l’hôte**, après préparation des fichiers d’environnement et de la base :

```bash
docker compose -f docker-compose.yml up -d --build redis backend nginx patient-summary-ai whatsapp-reminder
docker compose -f docker-compose.yml up -d --build --no-deps frontend
docker compose -f docker-compose.yml ps
```

La sélection explicite des services et `--no-deps` pour le frontend limitent cette procédure au périmètre retenu malgré les dépendances du manifeste global. Les fichiers d’environnement requis par Compose doivent exister ; les variables locales d’un service ne deviennent pas automatiquement des variables d’interpolation du manifeste. Cette procédure reste à reproduire ; elle ne configure pas les accès externes, un compte administrateur ou le fournisseur IA.

Dans le conteneur Laravel, après préparation d’une installation neuve et de sa clé, les migrations peuvent être exécutées avec :

```bash
docker compose -f docker-compose.yml exec backend php artisan migrate
```

La planification de sauvegarde et de purge nécessite en plus un ordonnanceur Laravel. Aucun service Compose dédié à `schedule:work` ou cron correspondant n’est déclaré. Pour un environnement de développement isolé, la commande suivante décrit ce processus supplémentaire :

```bash
docker compose -f docker-compose.yml exec backend php artisan schedule:work
```

Elle peut déclencher les tâches déclarées, dont la sauvegarde Drive ; elle ne doit pas être présentée comme un simple contrôle de santé. Les services existants ne lancent pas automatiquement ce processus.

Nginx utilise `try_files` puis PHP-FPM sur `backend:9000`, masque les fichiers cachés et limite le corps des requêtes à 12 Mo. La configuration TLS n’est pas activée. Les déploiements derrière un autre proxy, les noms de domaine, certificats, restrictions réseau, copies persistantes des documents et stratégie de reprise doivent être validés pour l’installation cible.

**Sources :** [Compose principal](docker-compose.yml), [override](docker-compose.override.yml), [Nginx](nginx/default.conf), [Dockerfile Laravel](Backend/MediAssist/Dockerfile), [Dockerfile frontend](Frontend/Dockerfile), [Dockerfile résumé](Backend/patient-summary-ai/Dockerfile), [Dockerfile rappels](Backend/whatsapp-reminder-service/Dockerfile), [tâches Laravel](Backend/MediAssist/routes/console.php).

### 10.7 Registre synthétique des limites

| Priorité documentaire | Limite constatée | Vérification ou travail ultérieur |
|---|---|---|
| Critique avant de revendiquer la confidentialité | Impact des fermetures public ; protections cliniques inégales ; état OAuth non lié solidement au compte local | Recette d’autorisation et correction séparée |
| Critique avant de revendiquer une reprise | Restauration en SQL brut, données manquantes, pièces binaires absentes | Sauvegarde complète, test de restauration et de déchiffrement |
| Importante pour une installation neuve | Rôle administrateur filtré par l’assignation de masse | Test d’installation vierge et correction séparée |
| Importante pour les règles métier | Statuts, tickets, consultation unique et fermetures appliqués différemment selon l’endpoint | Définition commune des invariants et tests |
| Importante pour les données | Relation inverse analyses incorrecte ; `hasOne` sans contrainte unique ; métadonnées de fichiers sans FK | Vérification des usages et contraintes |
| Importante pour les statistiques | Ventilation des paiements incohérente et invalidation de cache non exhaustive | Clarification financière et rapprochement des agrégats |
| Importante pour le résumé | Cache indépendant de la langue et filtrage incomplet des textes libres | Tests linguistiques, confidentialité et évaluation clinique |
| Importante pour les rappels | Déduplication par identifiant, sans suivi de livraison ni garantie de concurrence ; date du lendemain calculée par l’horloge du processus | Tester replanification, fuseau, erreurs réseau et relances |
| Importante pour le déploiement | HTTP, ports publiés, bases non harmonisées et ordonnanceur non déclaré | Recette de l’installation cible |
| Couverture qualité | Tests surtout IA ; build ignorant typage/lint | Compléter la couverture et les contrôles avant d’annoncer des garanties |

Ce registre expose des constats et pistes de vérification ; il ne signifie pas que les corrections ont été réalisées ou personnellement développées pendant le stage.

<a id="s11"></a>
## 11. Diagrammes nécessaires au rapport PFA

### 11.1 Conventions et diagrammes de référence

Les diagrammes de cette section représentent uniquement le périmètre retenu. Ils sont des vues de synthèse du code ; ils ne remplacent ni les contrôles effectifs ni les réserves signalées. Les relations sans contrainte sont explicitées et les composants inexistants ne sont pas inventés.

- **Architecture globale :** diagramme de la section [3](#s3), avec PostgreSQL partagé, services Python et intégrations.
- **Entité-relation :** diagramme de la section [6](#s6), avec distinction des liens applicatifs et contraintes SQL.
- **Cas d’utilisation :** vue fonctionnelle ci-dessous ; `flowchart` est utilisé pour sa compatibilité Mermaid, sans prétendre à une notation UML complète.
- **Classes :** modèles principaux et relations réellement déclarées, sans couche supplémentaire fictive.
- **Séquences :** connexion MFA, sauvegarde de consultation, résumé et rappels.

### 11.2 Cas d’utilisation et acteurs

```mermaid
flowchart LR
    AD["Administrateur"] --> UC1["Gérer comptes et permissions"]
    AD --> UC2["Consulter audit et notifications"]
    AD --> UC3["Gérer les fermetures"]
    AD --> UC4["Exporter les données"]
    PE["Personnel authentifié"] --> UC5["Gérer les patients si permission patients"]
    PE --> UC6["Programmer et suivre les rendez-vous"]
    PE --> UC7["Échanger des messages"]
    PE --> UC8["Gérer catalogues et stock selon permissions"]
    ME["Médecin ou utilisateur autorisé"] --> UC9["Consulter et renseigner la visite"]
    ME --> UC10["Prescrire et imprimer les documents"]
    ME --> UC11["Demander et relire un résumé"]
    ME --> UC12["Consulter les statistiques si permission statistics"]
    FI["Administrateur ou rôle doctor"] --> UC13["Modifier prix, crédit et gratuité"]
    PL["Planificateur configuré"] --> UC14["Rappeler les rendez-vous du lendemain"]
    UC14 --> WA["Meta WhatsApp"]
    UC11 --> IA["Service de résumé et fournisseur LLM"]
```

Les acteurs métier ne définissent pas à eux seuls les permissions effectives : les contraintes réelles sont celles de la section 7. L’accès à certains détails de consultation exige actuellement seulement l’authentification. La présence de l’export dans ce diagramme ne valide pas la restauration, qui n’est pas représentée comme cas finalisé.

**Sources :** [routes](Backend/MediAssist/routes/api.php), [permissions](Backend/MediAssist/app/Http/Middleware/EnsurePermission.php), [rappels](Backend/whatsapp-reminder-service/reminders/services/reminder_job.py).

### 11.3 Diagramme de classes des modèles principaux

```mermaid
classDiagram
    class Patient {
        ID_patient
        first_name
        last_name
        birth_day
        archived
    }
    class Appointment {
        ID_RV
        ID_patient
        appointment_date
        status
        queue_number
        diagnostic
        payement
        credit
    }
    class CaseDescription {
        id
        ID_RV
        case_description
        custom_measures_values
    }
    class CompteRendu {
        ID_CR
        ID_RV
        type
        description
    }
    class Medicament {
        ID_Medicament
        name
        ref_id
    }
    class Analysis {
        ID_Analyse
        type_analyse
    }
    class Certificate {
        ID_CM
        ID_patient
        content
    }
    class PatientDocument {
        id
        ID_patient
        file_path
    }
    class PatientSummary {
        id
        ID_patient
        generated_by
        input_hash
        status
        summary_json
    }
    class User {
        id
        name
        role
        permissions
        two_factor_confirmed_at
    }
    class Message {
        id
        sender_id
        receiver_id
        body
        read_at
    }
    class MessageDeletion {
        message_id
        user_id
    }
    class ClosedDay {
        id
        date
        created_by
    }
    class BackupLog {
        id
        user_id
        status
    }
    class StockItem {
        ID_Stock
        name
        quantity
        threshold
    }
    class CustomDocument {
        id
        title
        content
    }
    Patient "1" --> "0..*" Appointment : Appointment
    Appointment "1" --> "0..1" CaseDescription : caseDescription
    Appointment "1" --> "0..*" CompteRendu : compteRendus
    Appointment "0..*" --> "0..*" Medicament : medicaments par pivot
    Appointment "0..*" --> "0..*" Analysis : analyses par pivot
    Patient "1" --> "0..*" Certificate : certificats
    Patient "1" --> "0..*" PatientDocument : documents
    Patient "1" --> "0..*" PatientSummary : summaries
    PatientSummary "0..*" --> "0..1" User : generatedBy
    Message "0..*" --> "1" User : sender
    Message "0..*" --> "1" User : receiver
    Message "1" --> "0..*" MessageDeletion : deletions
    ClosedDay "0..*" --> "0..1" User : creator
    BackupLog "0..*" --> "1" User : user
```

Les attributs sont une sélection ; les méthodes ne sont pas reproduites pour éviter d’introduire des signatures inexistantes. Les noms d’associations correspondent aux méthodes ou liens réellement utilisés. `CaseDescription` illustre la cardinalité applicative `hasOne`, non garantie par SQL. La relation inverse d’`Analysis` demeure défectueuse ; le lien dessiné provient d’`Appointment::analyses()`. `StockItem` et `CustomDocument` restent indépendants, sans association artificielle au dossier. `user_settings`, gérée par Query Builder, n’est pas transformée en classe Eloquent fictive.

**Sources :** [modèles](Backend/MediAssist/app/Models), [Appointment](Backend/MediAssist/app/Models/Appointment.php), [Analysis](Backend/MediAssist/app/Models/Analysis.php), [Patient](Backend/MediAssist/app/Models/Patient.php), [SettingsController](Backend/MediAssist/app/Http/Controllers/SettingsController.php).

### 11.4 Séquence — connexion avec second facteur

```mermaid
sequenceDiagram
    actor U as Utilisateur
    participant W as Interface Next.js
    participant A as AuthController
    participant T as TwoFactorController et service
    participant D as PostgreSQL
    participant C as Cache
    U->>W: Saisir identifiants
    W->>A: POST /api/login
    A->>D: Vérifier le compte et le mot de passe
    alt Identifiants invalides
        A-->>W: 401 et message
    else Mot de passe valide et MFA actif
        A->>C: Conserver un défi pendant cinq minutes
        A-->>W: two_factor_required et défi
        U->>W: Saisir TOTP ou code de récupération
        W->>T: POST /api/login/two-factor
        T->>C: Résoudre le défi
        T->>D: Lire le secret et vérifier le second facteur
        alt Code valide
            T->>D: Consommer le code de récupération si utilisé
            T->>C: Retirer le défi
            T->>D: Créer le jeton Sanctum
            T-->>W: Utilisateur et jeton
            W->>W: Conserver le jeton et ouvrir la session
        else Code ou défi invalide
            T-->>W: 422 et message
        end
    else Mot de passe valide sans MFA actif
        A->>D: Créer le jeton Sanctum
        A-->>W: Utilisateur et jeton
    end
```

Les middlewares de quotas s’exécutent avant les contrôleurs ; ils sont omis graphiquement pour la lisibilité. Le schéma ne promet pas une consommation atomique des défis sous concurrence. La bibliothèque TOTP effectue le calcul localement, sans envoi d’un code par e-mail.

**Sources :** [AuthController](Backend/MediAssist/app/Http/Controllers/AuthController.php), [TwoFactorController](Backend/MediAssist/app/Http/Controllers/TwoFactorController.php), [TwoFactorService](Backend/MediAssist/app/Services/TwoFactorService.php), [auth-api](Frontend/lib/auth-api.ts).

### 11.5 Séquence — enregistrement d’une consultation

```mermaid
sequenceDiagram
    actor M as Personnel autorisé
    participant W as Page de consultation
    participant A as AppointmentController
    participant D as PostgreSQL
    M->>W: Saisir clinique, médicaments et analyses
    W->>A: PUT /api/appointments/{id}/details avec Bearer
    Note over A: Authentification préalable par middleware
    A->>D: Début de transaction et lecture du rendez-vous
    A->>A: Valider la requête
    alt Données valides
        A->>D: Enregistrer le diagnostic et la DDR éventuelle
        A->>D: Créer ou mettre à jour la description non vide
        A->>D: Retrouver ou créer les médicaments libres
        A->>D: Remplacer les pivots des prescriptions et analyses
        A->>D: Valider la transaction
        A-->>W: Succès
    else Validation ou traitement en erreur
        A->>D: Annuler la transaction
        A-->>W: 422 pour validation ou 500 pour erreur traitée
    end
```

Les champs chiffrés passent par Eloquent lors des sauvegardes de modèles. Les pivots sont reconstruits par SQL ; leur absence dans la requête peut entraîner leur suppression. L’interface doit donc transmettre la représentation attendue de la consultation, pas supposer une mise à jour partielle de chaque liste.

**Sources :** [AppointmentController::editAppointmentDetails](Backend/MediAssist/app/Http/Controllers/AppointmentController.php), [page de consultation](Frontend/app/appointments/[id]/page.tsx), [saisie rapide](Frontend/components/quick-case-modal.tsx).

### 11.6 Séquence — génération du résumé intelligent

```mermaid
sequenceDiagram
    actor M as Professionnel de santé
    participant W as Carte React
    participant A as Laravel et PatientSummaryService
    participant D as PostgreSQL
    participant S as Service Django
    participant L as Fournisseur LLM
    M->>W: Demander une synthèse
    W->>A: POST /api/patients/{id}/summary
    Note over A: Authentification, permission et quota
    A->>D: Charger le dossier et les relations
    A->>A: Prétraiter, filtrer et calculer une empreinte
    A->>D: Rechercher un résumé terminé de même empreinte
    alt Cache trouvé et force faux
        D-->>A: Résumé existant
        A-->>W: Résumé et avertissement
    else Nouvelle génération
        A->>D: Créer une tentative pending
        A->>S: POST /api/v1/summarize/ avec clé de service
        S->>S: Contrôler les données et construire le prompt
        S->>L: Demander une réponse structurée
        L-->>S: Texte de réponse
        S->>S: Analyser et valider avec Pydantic
        opt Sortie invalide
            S->>L: Une demande corrective
            L-->>S: Nouvelle réponse
        end
        alt Résultat exploitable
            S-->>A: Résumé, métadonnées et avertissement
            A->>D: Enregistrer completed et synthèse chiffrée
            A-->>W: Synthèse et avertissement
        else Échec du service ou réponse invalide
            S-->>A: Erreur ou réponse non exploitable
            A->>D: Enregistrer failed
            A-->>W: Erreur adaptée
        end
    end
    W-->>M: Afficher le résultat pour relecture
```

La séquence représente l’appel synchrone. Les délais, nouvelles tentatives et coupe-circuit du client Laravel ne sont pas développés dans le dessin. La langue n’entre pas dans la clé du cache actuel. Le résultat affiché n’est pas une décision médicale automatiquement validée.

**Sources :** [service Laravel](Backend/MediAssist/app/Services/PatientSummary/PatientSummaryService.php), [client Django](Backend/MediAssist/app/Services/PatientSummary/DjangoSummaryClient.php), [pipeline](Backend/patient-summary-ai/summary/services/pipeline.py), [validation](Backend/patient-summary-ai/summary/services/response_validator.py), [carte](Frontend/components/patient-summary-card.tsx).

### 11.7 Séquence — rappel WhatsApp

```mermaid
sequenceDiagram
    participant P as APScheduler
    participant B as Service de rappels
    participant D as PostgreSQL
    participant J as SQLite
    participant M as Meta WhatsApp
    P->>D: Lire l'heure configurée
    Note over P: Déclencher le lot si l'heure locale est atteinte
    P->>B: run_reminder_batch
    B->>D: Lire les visites du lendemain non annulées
    D-->>B: Visites et coordonnées des patients actifs
    B->>J: Chercher les identifiants déjà journalisés
    loop Chaque visite non journalisée
        B->>B: Normaliser le téléphone
        alt Numéro inutilisable
            B->>J: Journaliser failed
        else Numéro exploitable et service configuré
            B->>M: Envoyer le modèle avec prénom et date
            alt Appel HTTP réussi
                M-->>B: Réponse 200
                B->>J: Journaliser sent
            else Erreur temporaire
                M-->>B: Erreur à retenter
                B->>B: Ne pas journaliser définitivement
            else Erreur permanente
                M-->>B: Échec
                B->>J: Journaliser failed
            end
        end
    end
```

La simulation suit un chemin différent sans appel Meta ni écriture du journal. Une configuration absente laisse la visite retentable. Le retour HTTP positif n’est pas une preuve de livraison ; aucun accusé de lecture ni webhook de livraison n’est représenté, car non identifié dans ce service.

**Sources :** [scheduler](Backend/whatsapp-reminder-service/reminders/services/scheduler.py), [lot](Backend/whatsapp-reminder-service/reminders/services/reminder_job.py), [client](Backend/whatsapp-reminder-service/reminders/services/whatsapp_client.py), [journal](Backend/whatsapp-reminder-service/reminders/models.py).

<a id="s12"></a>
## 12. Éléments pour le rapport de stage

### 12.1 Problématique, objectifs et réalisations mobilisables

Une problématique possible est : **concevoir et intégrer une application web centralisant le parcours patient d’un cabinet, la coordination des consultations et les documents, avec contrôle d’accès, traçabilité et services d’assistance ciblés**. Cette formulation doit être confrontée au sujet officiel et aux attentes de l’encadrant.

Les réalisations mobilisables sont celles décrites en section 5, en conservant leur statut. Le dossier, le rendez-vous, la consultation, les prescriptions et les documents forment une trame cohérente de présentation. Les accès, statistiques, catalogues et stocks complètent le système. Le résumé et les rappels peuvent être présentés avec la validation déclarée par l’étudiant et leurs limites explicites.

L’initialisation, la restauration et les réglages sans traitement opérationnel ne doivent pas être décrits comme des capacités achevées. La partie financière doit conserver l’expression « suivi financier et factures imprimables » tant qu’un périmètre comptable plus complet n’est pas établi.

### 12.2 Choix techniques : constats et justifications proposées

| Choix constaté | Justification technique proposée, à confirmer comme motivation historique |
|---|---|
| Laravel et Eloquent | Regrouper routage, validation, accès aux données et mécanismes d’authentification dans un socle cohérent |
| Next.js, React et TypeScript | Organiser les pages, composants interactifs et contrats de données du frontend |
| PostgreSQL | Représenter les relations et exploiter les capacités de recherche utilisées par le code |
| Sanctum et TOTP | Gérer les sessions par jeton et renforcer la connexion avec un second facteur |
| Services séparés pour résumé et rappels | Isoler les dépendances Python et les appels externes ; le partage de base des rappels reste un couplage |
| Redis | Partager cache et compteurs Laravel entre processus selon la configuration Docker |
| Validation structurée des réponses IA | Contrôler le format de la synthèse avant sa persistance, sans prétendre valider sa véracité clinique |
| Docker et Nginx | Décrire l’assemblage et les points d’entrée des composants, sous réserve de recette de l’installation |
| Impression navigateur | Produire des documents à partir des modèles d’interface sans démontrer un service PDF serveur dans ces parcours |

Ces justifications sont des interprétations techniques compatibles avec le code. Le rapport ne doit pas les présenter comme des décisions prises personnellement par l’étudiant sans confirmation.

### 12.3 Difficultés à confirmer auprès de l’étudiant

| Sujet à interroger | Question factuelle pour le rapport |
|---|---|
| Besoins | Quels besoins ont été demandés par le cabinet et validés avec l’encadrant ? |
| Organisation du travail | Quelles tâches, dates, responsabilités et contributions sont personnelles ? |
| Modèle métier | Comment les rôles, transitions, règles financières et exceptions ont-ils été décidés ? |
| Intégration web/API | Quels problèmes de contrats, cache, synchronisation ou impression ont réellement été rencontrés ? |
| IA | Quel fournisseur et modèle ont été utilisés, sur quels cas fictifs ou autorisés, avec quelle relecture ? |
| WhatsApp | Quel test d’envoi a été réalisé et quelle preuve de réception est disponible, sans divulguer les coordonnées ? |
| Installation | Quel environnement a servi à la démonstration et quelles adaptations ont été nécessaires ? |
| Corrections | Quels défauts ont été corrigés et vérifiés, et lesquels restent ouverts ? |

Les défauts repérés pendant la documentation ne sont pas assimilés à des difficultés vécues pendant le stage. Leur identification et leur résolution éventuelle doivent être datées et attribuées séparément.

### 12.4 Tests et résultats présentables

Les preuves disponibles sont le code et les configurations, l’inventaire des tests, les contrôles syntaxiques décrits en 10.2 et la confirmation de l’étudiant pour les deux intégrations. Les preuves encore à collecter comprennent résultats de suites exécutées, captures, scénarios de recette, version de l’installation et résultats de restauration après correction.

Toute future mesure doit indiquer son protocole : version, environnement, données utilisées, scénario, résultat attendu et observé. Un nombre de fichiers de tests n’est pas un taux de couverture, une absence d’erreur de syntaxe n’est pas une réussite fonctionnelle, et une validation JSON n’est pas une validation médicale.

### 12.5 Captures d’écran recommandées

| Capture | Élément démontré | Précaution de présentation |
|---|---|---|
| Connexion et configuration MFA | Parcours d’authentification | Ne pas capturer le secret, le QR exploitable ni les codes de récupération |
| Liste et dossier patient | Recherche, filtres, historique | Utiliser exclusivement des données fictives ou préparées et autorisées |
| Calendrier et file d’attente | Passage entre états et tickets | Montrer une séquence cohérente, sans présenter les invariants non garantis comme acquis |
| Consultation | Saisie clinique et sélection des prescriptions | Scénario fictif et lisible |
| Aperçu d’ordonnance ou certificat | Personnalisation et impression | Ne pas annoncer un archivage PDF serveur non démontré |
| Stock et catalogues | Quantités, alertes et sélection | Produits d’exemple, contexte de référence clairement identifié |
| Statistiques | Périodes, filtres et graphiques | Chiffres issus du même jeu de démonstration, sans inventer de résultat d’exploitation |
| Résumé intelligent | Synthèse structurée et avertissement de relecture | Cas fictif, fournisseur et date de test documentés |
| Rappel de test | Intégration avec WhatsApp | Masquer téléphone, identifiants et toute donnée confidentielle |
| Paramètres, permissions et notifications | Administration et traçabilité | Montrer uniquement les réglages ayant un fonctionnement démontré |

Aucune capture n’a été produite pendant cette phase documentaire.

### 12.6 Limites et perspectives

Les perspectives directement justifiées sont de centraliser les règles de transition et de fermeture, harmoniser les autorisations, fiabiliser l’installation initiale, corriger les relations et renforcer les tests des modules courants. La reprise nécessite une sauvegarde complète et une restauration vérifiée avec les champs chiffrés et pièces jointes. Le déploiement doit être harmonisé et durci sur l’environnement réel.

Pour le résumé, les perspectives concernent la langue du cache, la réduction des identifiants dans les textes et une évaluation clinique encadrée. Pour les rappels, elles concernent replanification, fuseaux, concurrence, suivi de livraison et couverture de tests. Ces points sont des travaux futurs, pas des réalisations effectuées dans cette phase.

### 12.7 Informations restant à confirmer

- Organisme d’accueil, spécialité du cabinet, intitulé officiel, durée du stage et encadrants.
- Contributions personnelles et validation du périmètre final par l’encadrant.
- Version de livraison à figer parmi les modifications locales présentes.
- Sens exact de `payement`, `credit`, `total_fee` et règles de prise en charge.
- Fournisseur et modèle utilisés pour la démonstration du résumé ; protocole de relecture.
- Preuve de réception du rappel de test et environnement utilisé.
- Corpus et référentiel réellement importés, origine, date de mise à jour et conditions de réutilisation.
- Domaine, HTTPS, restrictions réseau, persistance des documents et planificateurs effectifs.
- Résultats des suites fonctionnelles et scénario de restauration après fiabilisation.

Ces informations peuvent compléter cette référence sans inventer un contexte, un résultat ou une contribution.

<a id="s13"></a>
## 13. Hors périmètre du rapport PFA

Les modules **Radiologie IA**, **Application mobile** et **OCR** sont encore en développement et ne font pas partie du travail présenté dans le rapport PFA. Leurs technologies, endpoints, classes, architectures internes et fonctionnalités ne sont pas documentés comme réalisations et n’apparaissent pas dans les diagrammes du périmètre. Leur code est conservé sans modification.
