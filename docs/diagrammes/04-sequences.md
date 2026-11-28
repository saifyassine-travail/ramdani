# Diagrammes de séquence

Les participants et endpoints suivent le code examiné. Les opérations techniques répétitives (journalisation, notifications et invalidation du cache) sont omises lorsque cela facilite la lecture.

## 1. Authentification

![Diagramme de séquence : authentification](08-sequence-01-authentification.png)

Source : `AuthController.login` et `routes/api.php`.

```mermaid
sequenceDiagram
    actor U as Utilisateur du cabinet
    participant UI as Interface web ou mobile
    participant API as AuthController
    participant DB as PostgreSQL
    U->>UI: Saisir e-mail et mot de passe
    UI->>API: POST /api/login
    API->>API: Valider les champs
    alt Champs invalides
        API-->>UI: 422, erreurs de validation
    else Champs valides
        API->>DB: Rechercher le compte
        DB-->>API: Compte et mot de passe haché
        API->>API: Vérifier les identifiants avec Auth
        alt Identifiants invalides
            API-->>UI: 401, Invalid credentials
        else Identifiants valides
            API->>DB: Créer le jeton Sanctum du périphérique
            DB-->>API: Jeton créé
            API-->>UI: 200, utilisateur et jeton
            UI-->>U: Ouvrir l'espace utilisateur
        end
    end
```

## 2. Création d'un rendez-vous

![Diagramme de séquence : création d'un rendez-vous](08-sequence-02-creation-d-un-rendez-vous.png)

Chemin précis : `AppointmentController.storeV1`, accessible par `POST /api/appointments/v1`. Le rendez-vous possède une date, sans heure planifiée. Les autres variantes de création ne sont pas supposées identiques.

```mermaid
sequenceDiagram
    actor R as Personnel du cabinet
    participant UI as Interface
    participant API as AppointmentController
    participant DB as PostgreSQL
    R->>UI: Choisir patient, date et type
    UI->>API: POST /api/appointments/v1
    API->>DB: Vérifier existence du patient
    API->>API: Valider date, type et notes
    alt Requête invalide
        API-->>UI: 422, erreurs de validation
    else Requête valide
        API->>DB: Vérifier les jours de fermeture
        alt Cabinet fermé à cette date
            API-->>UI: Refus métier et motif de fermeture
        else Cabinet ouvert
            API->>DB: Charger le patient non archivé
            alt Patient archivé ou introuvable
                API-->>UI: 404
            else Patient disponible
                API->>DB: Lire le tarif configuré si utilisateur identifié
                API->>DB: Créer Appointment avec statut Programmé
                DB-->>API: Rendez-vous créé
                API-->>UI: Succès et rendez-vous
                UI-->>R: Actualiser le calendrier
            end
        end
    end
```

## 3. Enregistrement d'une consultation et des prescriptions

![Diagramme de séquence : consultation et prescriptions](08-sequence-03-enregistrement-d-une-consultation-et-des-prescriptions.png)

Source : `AppointmentController.editAppointmentDetails`. Les médicaments et analyses sont remplacés dans la transaction ; l'interface doit transmettre leurs listes complètes. Cette opération ne représente pas la transition de statut, gérée par un autre endpoint.

```mermaid
sequenceDiagram
    actor M as Médecin
    participant UI as Page de consultation
    participant API as AppointmentController
    participant DB as PostgreSQL
    M->>UI: Saisir diagnostic, constantes et prescriptions
    UI->>API: PUT /api/appointments/{id}/details
    API->>DB: BEGIN et lecture du rendez-vous
    API->>API: Valider les données
    alt Données invalides
        API->>DB: ROLLBACK
        API-->>UI: 422
    else Données valides
        API->>DB: Mettre à jour diagnostic et DDR éventuelle du patient
        opt Description clinique non vide
            API->>DB: Créer ou mettre à jour CaseDescription
        end
        API->>DB: Retrouver ou créer les médicaments libres
        API->>DB: Remplacer les lignes appointment_medicament
        API->>DB: Remplacer les lignes appointment_analyse
        alt Écriture réussie
            API->>DB: COMMIT
            API-->>UI: Succès
            UI-->>M: Consultation enregistrée
        else Exception
            API->>DB: ROLLBACK
            API-->>UI: 500
        end
    end
```

## 4. Extraction d'une CIN

![Diagramme de séquence : extraction d'une CIN](08-sequence-04-extraction-d-une-cin.png)

Chemin via le proxy Laravel `CinExtractionController.extract`, puis la vue Django `ExtractCINView`. Le moteur OCR dépend de la configuration du service. Le résultat préremplit le formulaire ; il ne crée pas automatiquement le patient.

```mermaid
sequenceDiagram
    actor R as Personnel du cabinet
    participant UI as Formulaire patient
    participant API as Proxy Laravel CIN
    participant S as Service extraction Django
    participant OCR as Moteur OCR configuré
    R->>UI: Choisir une image de CIN
    UI->>API: POST /api/extract-cin, fichier image
    API->>API: Valider image et taille
    alt Fichier refusé par Laravel
        API-->>UI: 422
    else Fichier accepté
        API->>S: POST /api/extract/cin/, multipart
        S->>S: Valider le fichier
        alt Fichier refusé par Django
            S-->>API: 400
        else Fichier valide
            S->>OCR: Extraire les champs
            alt Erreur moteur OCR
                OCR-->>S: Échec technique
                S-->>API: 502
            else Extraction impossible
                OCR-->>S: Données non exploitables
                S-->>API: 422
            else Champs extraits
                OCR-->>S: Champs structurés
                S->>S: Recadrer le visage
                alt Visage non exploitable
                    S-->>API: 422
                else Recadrage réussi
                    S->>S: Encoder la photo et vérifier les champs
                    S-->>API: 200, données, photo et indicateurs de validation
                end
            end
        end
        API-->>UI: Relayer statut et réponse
        UI-->>R: Afficher les champs ou l'erreur
        opt Extraction réussie
            R->>UI: Relire et corriger avant enregistrement du patient
        end
    end
```

## 5. Génération du résumé d'un dossier

![Diagramme de séquence : résumé d'un dossier](08-sequence-05-generation-du-resume-d-un-dossier.png)

Sources : `PatientSummaryController.summarize`, `summary/views.py` et `summary/services`. Seules les visites terminées sont considérées. Le traitement retire les identifiants structurés du dossier transmis au modèle ; cela ne garantit pas l'absence d'identifiants dans tous les textes libres. Le résultat n'est pas enregistré par ce service.

```mermaid
sequenceDiagram
    actor M as Médecin
    participant UI as Dossier patient
    participant API as PatientSummaryController
    participant S as Service résumé Django
    participant DB as PostgreSQL
    participant L as Ollama local
    M->>UI: Demander un résumé
    UI->>API: POST /api/patients/{id}/summary
    API->>S: Relayer la demande, délai de 130 secondes
    S->>DB: Lire les visites terminées
    DB-->>S: Historique clinique
    alt Aucune visite terminée
        S-->>API: 404
    else Historique disponible
        S->>S: Construire le dossier sans identifiants structurés
        S->>L: Consigne et dossier clinique
        alt Modèle disponible
            L-->>S: Résumé en français
            S-->>API: 200, résumé et nombre de visites
        else Ollama indisponible
            S-->>API: 503
        end
    end
    API-->>UI: Relayer statut et réponse
    UI-->>M: Afficher le résumé à relire ou l'erreur
```

## 6. Rappels WhatsApp des rendez-vous du lendemain

![Diagramme de séquence : rappels WhatsApp](08-sequence-06-rappels-whatsapp-des-rendez-vous-du-lendemain.png)

Sources : `reminders/services/scheduler.py`, `reminder_job.py`, `whatsapp_client.py` et le README du service. Le service lit PostgreSQL directement ; il ne passe pas par Laravel. La configuration Meta est une précondition. Un envoi accepté ne prouve pas la livraison au téléphone.

```mermaid
sequenceDiagram
    participant H as Planificateur
    participant S as Service de rappels
    participant DB as PostgreSQL partagé
    participant J as Journal SQLite
    participant W as Meta WhatsApp Cloud API
    actor P as Patient destinataire
    H->>S: Vérifier si l'heure configurée est atteinte
    opt Heure atteinte et configuration disponible
        S->>DB: Lire les rendez-vous du lendemain non annulés
        DB-->>S: Rendez-vous et téléphones
        S->>J: Lire les rappels déjà journalisés
        J-->>S: Identifiants traités
        loop Chaque rendez-vous non encore journalisé
            S->>S: Normaliser le téléphone
            alt Numéro inutilisable
                S->>J: Enregistrer failed
            else Numéro utilisable
                S->>W: Envoyer le modèle approuvé
                alt Requête acceptée
                    W-->>S: Réponse de succès
                    S->>J: Enregistrer sent
                    W-->>P: Acheminement du rappel, livraison non garantie
                else Erreur permanente
                    W-->>S: Échec permanent
                    S->>J: Enregistrer failed
                else Erreur temporaire
                    W-->>S: Échec temporaire
                    Note over S,J: Pas de journalisation définitive, nouvel essai au prochain passage
                end
            end
        end
    end
```

## 7. Création d'un compte de l'équipe

![Diagramme de séquence : création d'un compte](08-sequence-07-creation-d-un-compte-de-l-equipe.svg)

Le premier compte administrateur est créé pendant la première configuration du cabinet. Une fois cet accès créé, l'administrateur peut ajouter les autres membres de l'équipe. La séquence ci-dessous décrit cette seconde action.

```mermaid
sequenceDiagram
    actor A as Administrateur
    participant UI as Formulaire des comptes
    participant API as Application
    A->>UI: Saisir nom, e-mail, rôle et mot de passe
    UI->>API: Envoyer la demande de création
    API->>API: Vérifier les informations et les accès
    alt Informations incomplètes ou e-mail déjà utilisé
        API-->>UI: Signaler les champs à corriger
    else Informations valides
        API->>API: Créer le compte du membre
        API-->>UI: Confirmer la création
        UI-->>A: Afficher le nouveau compte
    end
```

## 8. Réinitialisation du mot de passe — parcours proposé

![Diagramme de séquence : réinitialisation du mot de passe](08-sequence-08-reinitialisation-du-mot-de-passe-parcours-propose.svg)

Ce parcours est une proposition de conception : la réinitialisation par e-mail n'est pas disponible dans la version actuelle. Le schéma précise le comportement à prévoir si cette fonction est ajoutée.

```mermaid
sequenceDiagram
    actor U as Membre de l'équipe
    participant UI as Page de connexion
    participant APP as Application
    participant E as Service de messagerie
    U->>UI: Demander un nouveau mot de passe
    UI->>APP: Transmettre l'adresse e-mail
    APP->>APP: Vérifier la demande
    alt Aucun compte correspondant
        APP-->>UI: Afficher un message neutre
    else Compte trouvé
        APP->>E: Envoyer un lien temporaire
        E-->>U: Transmettre le lien de réinitialisation
        U->>UI: Ouvrir le lien et saisir le nouveau mot de passe
        UI->>APP: Confirmer le nouveau mot de passe
        APP->>APP: Vérifier le lien puis enregistrer le changement
        APP-->>UI: Confirmer la mise à jour
        UI-->>U: Inviter à se connecter
    end
```
