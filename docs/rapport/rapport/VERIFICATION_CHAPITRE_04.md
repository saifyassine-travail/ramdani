# Vérification du chapitre 4 — MediAssist

Date : 5 novembre 2026. Périmètre : code courant du dépôt, version historique du chapitre, première refonte, chapitre enrichi et figures propres au chapitre 4. Le mot « implémenté » désigne un comportement présent dans le code, pas un essai clinique ni une validation en production.

## 1. Sources et méthode

Le chapitre historique est conservé dans `rapport_sauvegarde_chapitre_04_20261105/chapitre_04_realisation.tex`. La première refonte et son PDF ont été sauvegardés dans le même dossier sous `chapitre_04_refonte_initiale.tex` et `main_avant_enrichissement.pdf`. La comparaison détaillée est dans `rapport/AUDIT_EXHAUSTIVITE_CHAPITRE_04.md` : 69 sous-fonctionnalités, chacune liée au code et à son traitement rédactionnel. `PROJECT_DOCUMENTATION.md` et les chapitres 2, 3 et 5 ont été consultés pour le contexte ; le code actuel a prévalu lorsque les versions divergeaient.

| Domaine | Sources principales contrôlées | Constat pour le chapitre |
|---|---|---|
| Accès | `Backend/MediAssist/routes/api.php`, `app/Http/Controllers/{SetupController,AuthController,TwoFactorController,SettingsController}.php`, `Frontend/app/profile/page.tsx` | Premier administrateur conditionnel, Sanctum, défi TOTP, révocation des jetons et permissions ; certains chiffres du profil sont statiques. |
| Tableaux et statistiques | `app/Http/Controllers/{AppointmentController,MedecinController,StatisticsController}.php`, `Frontend/hooks/use-appointments.ts` | Chargement par date, six colonnes, agrégations 30/90 jours, séries et cache ; la ventilation des moyens de paiement n'est pas fiable. |
| Patients et OCR | `app/Http/Controllers/PatientController.php`, `Frontend/app/patients/page.tsx`, `Frontend/app/api/extract-cin/route.ts`, `Backend/extraction-service/extraction/views.py` | Gestion des majeurs et mineurs, filtres et dossier longitudinal ; le formulaire passe par Next.js puis Django pour l'OCR. |
| Agenda et consultation | `app/Http/Controllers/{AppointmentController,MedecinController,ClosedDayController}.php`, `Frontend/components/reschedule-modal.tsx`, `Frontend/app/appointments/[id]/` | Deux contrats de création, report, file et numéro, saisie clinique transactionnelle ; les règles de transition ne sont pas uniformes. |
| Documents | `app/Http/Controllers/{AnalysisController,CertificateController,CustomDocumentController,PatientDocumentController}.php`, `Frontend/lib/certificate-template.ts`, éditeurs de dispositions | Ordonnances et demandes numérotées, certificat, lettres libres, pièces jointes validées et impression navigateur. |
| Catalogue et stock | `app/Http/Controllers/{MedicamentController,MedicamentReferenceController,StockController}.php`, `app/Models/StockItem.php` | Catalogue local, référentiel conditionnel CNSS/CNOPS et équivalents ; ajustement manuel du stock. |
| Coordination | `app/Http/Controllers/{MessageController,ActivityController}.php`, `app/Models/AppNotification.php` | Messages à deux sens, masquage individuel, notifications communes au cabinet et lecture administrateur. |
| Résumé médical | `app/Http/Controllers/PatientSummaryController.php`, `app/Services/PatientSummary/`, `Backend/patient-summary-ai/summary/services/pipeline.py` | Agrégation dans Laravel, réduction des identifiants, appel HTTP Django, résultat structuré conservé et réutilisé par empreinte. |
| Rappels | `Backend/whatsapp-reminder-service/reminders/services/{scheduler,source_db,reminder_job,whatsapp_client}.py`, `reminders/models.py` | Planification, sélection PostgreSQL, journal SQLite, reprise des erreurs temporaires, simulation ; la livraison réelle n'est pas prouvée. |
| Administration et compléments | `app/Http/Controllers/{SettingsController,ClosedDayController,BackupController,NewsController,ResearchCaseController}.php`, `app/Services/{BackupService,DatabaseExportService}.php` | Paramètres, fermetures, journal, exports, archive Drive, restauration, actualités, cas cliniques et suivi financier. |

## 2. Figures et correspondance avec le code

Chaque figure citée possède une source TikZ `.tex` modifiable et un PDF vectoriel dans `rapport/figures/chapitre_04/`. Le chapitre contient 19 figures : 11 de la première refonte, dont 5 révisées, et 8 nouvelles. La macro `\schemaChapitreQuatre` utilise une largeur adaptable sans imposer la même hauteur à tous les schémas.

| Figures | Traitement représenté | Sources du code |
|---|---|---|
| `01_connexion`, `11_administration` | Accès, administration | `SetupController`, `AuthController`, `TwoFactorController`, `SettingsController` |
| `02_statistiques` (révisée) | Source des agrégations, cache et restitution | `StatisticsController`, `MedecinController` |
| `03_dossier_patient`, `12_ocr_cin` (nouvelle) | Dossier, relais Next.js, contrôle et repli OCR | `PatientController`, route Next.js `extract-cin`, service Django `extraction` |
| `04_etats_rendez_vous`, `13_planification` (nouvelle), `14_file_attente` (nouvelle) | Parcours usuel, création, report, attribution et réordonnancement | `AppointmentController`, `ClosedDayController`, `Frontend/hooks/use-appointments.ts` |
| `05_consultation` (révisée), `06_prescription` (révisée), `17_impression` (nouvelle) | Historique, écriture transactionnelle, lignes numérotées, réglages et impression | `AppointmentController::editAppointmentDetails`, `SettingsController`, composants d'impression |
| `07_medicaments_stock` (révisée), `15_referentiel` (nouvelle) | Quantité, seuil et péremption ; rapprochement, remboursement et équivalents | `StockController`, `StockItem`, `MedicamentReferenceController` |
| `08_messagerie`, `18_notifications` (nouvelle) | Conversation, masquage, journal de notifications | `MessageController`, `ActivityController`, `AppNotification` |
| `09_resume_ia`, `16_resume_conservation` (nouvelle) | Préparation Laravel, appel Django, cache par empreinte et états | `PatientSummaryService`, `PatientSummaryPayloadBuilder`, `DjangoSummaryClient` |
| `10_rappels` (révisée) | Sélection, journal, API et issues des rappels | `scheduler.py`, `source_db.py`, `reminder_job.py` |
| `19_sauvegarde` (nouvelle) | Export local, archive distante et reprise à valider | `DatabaseExportService`, `BackupService` |

Le schéma OCR a été redessiné après inspection, afin de rendre visibles le contrôle du format, le moteur secondaire et la vérification humaine. Les légendes précisent les limites des schémas d'états et de restauration ; aucun schéma ne constitue une preuve de mise en production.

## 3. Corrections et limites techniques constatées — usage interne

Ces constats sont documentés ici pour éviter des affirmations trop fortes dans le rapport. Ils n'ont entraîné aucun changement du code métier pendant cette mission.

- `Backend/MediAssist/app/Http/Controllers/AppointmentController.php` : `store` vérifie la fermeture avec `appointment_date`, alors que la date sauvegardée vient de `appointment_date_hidden`. Le contrôle peut donc ne pas porter sur la date réellement créée. `storeV1`, `store`, `update`, `addControl` et `quickAddAppointment` n'appliquent pas exactement la même logique de date et d'heure.
- `AppointmentController::updateStatus`, `AppointmentController::reorder`, `MedecinController` et `Frontend/hooks/use-appointments.ts` : capacité de préparation contrôlée surtout côté client ; unicité de la consultation gardée par une route mais pas uniformément par toutes les actions médecin ; le réordonnancement ne vérifie pas que tous les identifiants concernent le même jour.
- `AppointmentController::editAppointmentDetails` : les valeurs cliniques vides sont filtrées avant certaines mises à jour. Une suppression dans le formulaire peut laisser l'ancienne valeur enregistrée.
- `StatisticsController.php`, `MedecinController.php`, `Frontend/app/profile/page.tsx` : total des patients incluant les archives, somme de `payement` assimilable seulement au champ des visites terminées, ventilation des modes basée sur `mutuelle`, indicateurs de profil en partie constants. Les interprétations ont été restreintes dans le chapitre.
- `Frontend/app/patients/page.tsx`, `Frontend/app/api/extract-cin/route.ts`, `CinExtractionController.php` : la route OCR utilisée par le formulaire est le relais Next.js vers Django ; l'autre route Laravel ne démontre pas le chemin de ce formulaire.
- `Backend/MediAssist/app/Models/Analysis.php` et `Appointment.php` : les deux relations inverses d'analyses ne nomment pas la même table pivot. La lecture inverse doit être testée avant de la citer comme résultat.
- `MessageController::unreadCount` et `MessageController::index` : le compteur global ne réapplique pas le filtre de masquage individuel des conversations.
- `AppointmentController.php` et `AppNotification.php` : une création via `store` produit une notification, mais aucun enregistrement de notification lors d'une annulation n'a été trouvé dans les parcours examinés ; cette possibilité historique n'est pas annoncée comme implémentée.
- `app/Services/BackupService.php` : l'archive ne contient pas les octets des pièces jointes et la restauration ne reconstitue pas toutes les propriétés des pivots de prescriptions numérotées. Aucune reprise complète n'a été essayée ici.
- `ClosedDayController.php` et `routes/api.php` : la réponse d'impact des jours fermés mérite une revue des données exposées et des autorisations avant diffusion publique.
- `Backend/whatsapp-reminder-service/reminders/services/reminder_job.py` : le statut local « sent » suit une acceptation de l'API, sans accusé de livraison ou de lecture.

## 4. Cohérence avec les autres chapitres

Le chapitre 2 et le chapitre 6 contiennent encore des descriptions historiques qui affirment l'absence de second facteur, de tests ou de permissions serveur. Le chapitre 3 décrit bien la chaîne Laravel vers Django et la réutilisation des résumés. Le chapitre 5 a sa propre portée pour les contrôles de sécurité. Aucun de ces chapitres n'a été modifié conformément au périmètre demandé.

## 5. Validation et portée

| Contrôle | Résultat |
|---|---|
| Tests ciblés Laravel du résumé, exécutés lors de la première refonte | 71 tests, 205 assertions réussis avec SQLite en mémoire et cache de test ; les autres modules ne sont pas couverts par ce résultat. |
| Tests des services Python | Présents dans le dépôt ; non exécutés localement car la dépendance `django` est indisponible dans cet environnement. |
| Schémas | 19 paires `.tex` et `.pdf` ; les nouvelles sources et les sources révisées compilent sous XeLaTeX. |
| Rapport principal | `latexmk -xelatex -interaction=nonstopmode -halt-on-error -file-line-error -outdir=/tmp/mediassist_ch4_enriched main.tex` depuis `rapport/` : réussite, PDF A4 de 91 pages. |

Les 19 étiquettes de figures du chapitre 4 sont présentes dans le fichier auxiliaire ; aucune référence de figure ou de tableau propre au chapitre 4 n'est non résolue. Le journal ne signale aucun débordement horizontal ni figure trop grande. Neuf références historiques d'autres parties restent non résolues comme dans la compilation précédant cet enrichissement ; elles n'ont pas été modifiées dans ce périmètre. Les pages 45 à 65 du chapitre 4 ont été inspectées en planche contact et les pages du schéma OCR et de conclusion en taille de lecture. La conclusion tient sur la dernière page du chapitre, sans page orpheline. La première page du rapport est identique pixel par pixel à celle du PDF sauvegardé avant enrichissement.

La lecture des routes et composants confirme la présence des fonctionnalités décrites, mais aucun scénario complet sur données fictives n'a été rejoué pour les modules courants pendant cet enrichissement. Les essais d'envoi WhatsApp, de restauration, de précision OCR et de qualité clinique des résumés demandent des environnements et critères de validation dédiés. Les trois corrections d'affichage de l'ancien chapitre sont rapportées comme historiques, sans attribution de contribution personnelle.

## 6. Confidentialité et périmètre des modifications

Le chapitre n'utilise aucune capture de l'application ni donnée médicale réelle. Les diagrammes sont génériques. Aucun service externe n'a reçu de code ou de données pendant cette mission. Avant diffusion, l'entreprise doit valider la publication des descriptions de flux et de contrôles. Les fichiers modifiés pour cette mission sont le chapitre 4, les figures propres au chapitre 4, la matrice d'audit et ce document ; le PDF final est régénéré. Le préambule, le style, les marges, les polices, la garde, la bibliographie et les autres chapitres ne sont pas édités.
