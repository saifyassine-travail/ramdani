# Analyse de l'architecture des classes de MediAssist

Document de référence pour le rapport : description du modèle de classes général de
l'application et analyse détaillée du module de gestion des médicaments.

| Livrable | Fichier |
| --- | --- |
| Diagramme de classes général (attributs et méthodes) | [06-classes-generales-detaille.puml](06-classes-generales-detaille.puml) |
| Diagramme de classes du module Médicaments | [07-classes-medicaments-detaille.puml](07-classes-medicaments-detaille.puml) |
| Vues synthétiques antérieures (relations seules) | [03-classes-generales.puml](03-classes-generales.puml) · [05-classes-medicaments.puml](05-classes-medicaments.puml) |

## Méthode et niveau de preuve

L'analyse a été établie par lecture directe du dépôt : modèles Eloquent, migrations,
contrôleurs, routes de l'API, schéma SQL du référentiel national et code de l'interface
web. Aucune classe, méthode, colonne ou relation n'a été ajoutée par déduction
fonctionnelle.

Trois niveaux de qualification sont employés dans tout le document :

- **Vérifié** : l'élément est présent dans le code ou dans une migration, et la
  référence du fichier est donnée (annexe D).
- **Logique, non contraint** : la relation existe dans le code applicatif mais aucune
  clé étrangère ne la garantit en base.
- **Non vérifié** : l'élément existe dans le schéma mais aucun code ne l'utilise ; il
  est signalé comme tel (annexe E) et n'est pas présenté comme une fonctionnalité.

Socle technique vérifié : API REST Laravel 12 sur PHP 8.2 avec authentification
`laravel/sanctum` 4, interface web Next.js 15.5.4, base de données PostgreSQL. Le
référentiel national des médicaments occupe un schéma PostgreSQL distinct, `med_ref`,
chargé indépendamment de l'application.

---

## 1. Présentation du diagramme de classes général

Le diagramme de classes général décrit la structure statique du domaine métier de
MediAssist, c'est-à-dire l'ensemble des entités persistantes manipulées par le cabinet
médical et les associations qui les relient. Il a pour objet de rendre lisible, en une
seule vue, la façon dont l'application organise l'information clinique, administrative
et financière d'un cabinet de médecine libérale.

Le modèle retenu s'articule autour de quatre regroupements fonctionnels, matérialisés
par des paquetages :

1. **Dossier patient et consultation** — l'axe principal du domaine. Le patient est
   l'entité racine ; chaque passage au cabinet est matérialisé par un rendez-vous, qui
   porte à la fois la dimension de planification et la dimension de consultation.
2. **Prescription et catalogues du cabinet** — les catalogues de médicaments et
   d'analyses, et les deux classes d'association qui rattachent ces catalogues à un
   rendez-vous donné sous la forme d'ordonnances et de demandes d'analyses.
3. **Comptes, configuration et communication** — les comptes du personnel, leurs
   préférences, la messagerie interne et le calendrier de fermeture du cabinet.
4. **Exploitation et données autonomes** — la traçabilité (journal d'activité,
   notifications, sauvegardes) et les entités délibérément isolées du dossier patient
   (stock, corpus de cas de recherche, documents libres).

Deux choix de modélisation structurent la lecture du diagramme et doivent être
explicités dans le rapport.

**Premier choix : l'absence de classe `Consultation`.** Le code ne comporte aucune
entité distincte pour la consultation. La classe `Appointment` assume les deux rôles :
elle porte la date et le statut de planification (`appointment_date`, `status`,
`queue_number`) et, simultanément, les données produites pendant la consultation
(`diagnostic`, `consultation_started_at`, `consultation_ended_at`, les actes médicaux et
le règlement). Le cycle de vie du rendez-vous, exprimé par l'énumération `status`
(`Programmé`, `Salle dattente`, `En préparation`, `En consultation`, `Terminé`,
`Annulé`), tient donc lieu de machine à états de la consultation.

**Second choix : les classes d'association.** Les tables `appointment_medicament` et
`appointment_analyse` ne possèdent pas de modèle Eloquent dédié ; elles sont déclarées
comme tables pivot d'une relation `belongsToMany` et manipulées directement par le
constructeur de requêtes lors de l'enregistrement. Elles sont néanmoins représentées
comme des classes à part entière — `LignePrescription` et `DemandeAnalyse` — car elles
portent des attributs propres (posologie, numéro d'ordonnance) et une clé primaire
composite. Les omettre reviendrait à masquer l'endroit exact où réside l'information de
prescription.

---

## 2. Description des principales classes

### 2.1 `Patient`

Entité racine du dossier médical. Elle réunit l'identité civile (nom, prénom, date de
naissance, sexe, CIN, coordonnées), les données d'identification du tuteur légal pour un
patient mineur (`guardian_cin`, `guardian_relation`), les données cliniques permanentes
(`allergies`, `chronic_conditions`, `blood_type`, `DDR` pour la date des dernières
règles) et une photographie encodée en base64.

Responsabilités : identifier le patient de manière unique par son CIN, qui porte une
contrainte d'unicité, et donner accès à son historique. Le modèle expose à cette fin
deux relations calculées, `lastAppointment()` et `nextAppointment()`, qui sélectionnent
respectivement le dernier rendez-vous passé et le prochain rendez-vous à venir par
comparaison à la date courante : l'interface d'accueil affiche ainsi la situation d'un
patient sans charger tout son historique.

L'archivage est logique : l'attribut booléen `archived` retire le patient des listes de
travail sans effacer ses données, et aucune route de suppression n'est exposée. Cette
règle vaut pour l'ensemble des entités de référence de l'application.

### 2.2 `Appointment`

Classe centrale du domaine. Elle agrège quatre dimensions :

- **Planification** : `appointment_date`, `type` (`Consultation` ou `Control`),
  `status`, et `queue_number`, le numéro de passage attribué au patient lorsqu'il quitte
  l'état `Programmé` pour entrer dans le flux du cabinet.
- **Contenu clinique** : `diagnostic` et `notes`, complétés par la classe
  `CaseDescription` et par les ordonnances.
- **Facturation** : `payement`, `credit`, `mutuelle`, `is_free_consultation`,
  `pre_free_consultation_payment` et `medical_acts`, ce dernier attribut étant converti
  automatiquement en tableau PHP par le mécanisme de *cast* d'Eloquent.
- **Mesure du temps de consultation** : `consultation_started_at` et
  `consultation_ended_at`, horodatés automatiquement lors des transitions d'état vers
  `En consultation` et `Terminé`.

Deux règles de gestion sont implémentées dans le contrôleur et non dans le modèle, ce
qui doit être mentionné comme une caractéristique de l'architecture plutôt que comme un
attribut de la classe :

- **Unicité de la consultation en cours** : le passage à l'état `En consultation` est
  refusé si un autre rendez-vous du jour occupe déjà cet état. La réponse est un code
  HTTP 422 avec le type d'erreur `consultation_limit`.
- **Gestion du ticket de file d'attente** : le numéro est attribué par incrémentation du
  maximum du jour à la première entrée dans le flux, conservé pendant tout le passage,
  puis remis à `null` si le rendez-vous revient à `Programmé` ou est annulé. Un numéro
  n'est donc jamais détenu par un patient absent de la file.

### 2.3 `CaseDescription`

Description clinique d'une consultation : motif et observation (`case_description`),
constantes vitales (`weight`, `tall`, `pulse`, `temperature`, `blood_pressure`, `spo2`)
et mesures personnalisées définies par le médecin dans ses préférences
(`custom_measures_values`, stocké en JSON). La séparation d'avec `Appointment` isole la
partie purement médicale de la partie administrative du rendez-vous.

La relation est déclarée `hasOne` du côté `Appointment`, soit une cardinalité 0..1. Il
faut toutefois noter que la migration ne pose aucune contrainte d'unicité sur
`case_descriptions.ID_RV` : la cardinalité est garantie par le code applicatif — qui
teste l'existence de la description avant de choisir entre `update` et `create` — et non
par la base.

### 2.4 `Medicament`

Catalogue des médicaments du cabinet. La classe est décrite en détail en section 5 ;
retenons ici qu'elle joue le rôle de **donnée de référence** : un médicament existe
indépendamment de toute prescription, et sa modification n'altère pas les ordonnances
déjà imprimées, puisque la posologie est portée par la ligne de prescription et non par
le médicament.

### 2.5 `Analysis`

Catalogue des examens biologiques et radiologiques : `type_analyse` et `departement`.
La classe suit exactement le même schéma de gestion que `Medicament` (favoris,
archivage logique, recherche plein texte partielle), à ceci près qu'une route de
suppression définitive est exposée pour les analyses.

### 2.6 `Certificate`

Certificat médical délivré à un patient, caractérisé par une période de validité
(`start_date`, `end_date`) et un contenu libre (`content`). La relation porte sur le
patient et non sur le rendez-vous : un certificat est un document du dossier, non un
élément de consultation.

### 2.7 `PatientDocument`

Pièce jointe au dossier : métadonnées du fichier (`document_name`, `document_type`,
`file_path`, `file_size`, `uploaded_at`), le contenu étant stocké sur le système de
fichiers. La migration indique explicitement que la contrainte de clé étrangère sur
`ID_patient` a été retirée : le rattachement au patient est donc **logique, non
contraint**, ce qui implique que la suppression d'un patient ne propage pas la
suppression de ses documents au niveau de la base.

### 2.8 `User` et les préférences du cabinet

`User` représente un compte du cabinet, avec un rôle à deux valeurs (`admin`, `nurse`)
et un jeu de permissions fines stocké en JSON. Le modèle masque systématiquement le mot
de passe et les jetons Google à la sérialisation, et convertit le mot de passe par le
*cast* `hashed`.

Les préférences sont stockées dans la table `user_settings`, qui ne possède pas de
modèle Eloquent : `SettingsController` y accède par le constructeur de requêtes avec des
opérations `updateOrInsert`. Cette table est importante pour le module médicaments, car
elle porte les préférences d'affichage `separate_dosage` et `show_reimbursement` ainsi
que les gabarits d'impression des ordonnances.

### 2.9 `Message` et `MessageDeletion`

Messagerie interne entre comptes du cabinet. `Message` illustre le modèle le plus riche
en comportement de l'application : deux relations distinctes vers `User` (émetteur,
destinataire), une suppression réversible (`SoftDeletes`), deux portées de requête
réutilisables — `scopeBetween()` pour la conversation entre deux comptes dans les deux
sens et `scopeNotHiddenFor()` pour exclure les messages masqués — et une méthode métier
`isDeletedFor()`. `MessageDeletion` matérialise la suppression « pour moi seulement »,
avec une contrainte d'unicité sur le couple (message, utilisateur).

### 2.10 Classes d'exploitation

`ActivityLog` (journal d'audit alimenté par le service `ActivityLogger`),
`AppNotification` (notifications du cabinet, créées par la méthode statique `record()`
qui n'échoue jamais afin de ne pas interrompre l'opération auditée), `BackupLog`
(historique des sauvegardes Google Drive) et `ClosedDay` (jours de fermeture, avec
contrainte d'unicité sur la date).

### 2.11 Classes volontairement isolées

`StockItem` gère les consommables du cabinet. Elle expose deux attributs calculés,
`is_low_stock` (quantité inférieure ou égale au seuil) et `is_expiring_soon`
(péremption dans les trente jours), automatiquement ajoutés à la sérialisation par la
propriété `$appends`. **Aucune relation avec `Medicament` n'est définie**, ni en base ni
dans les modèles : prescrire un médicament ne décrémente aucun stock.

`ResearchCase` contient un corpus de cas cliniques désidentifiés issus de sources
bibliographiques externes, utilisé pour la recherche de cas semblables. Le commentaire
de classe souligne qu'il s'agit de données de référence et non de patients du cabinet,
et la séparation d'avec `Patient` est totale. `CustomDocument` stocke des documents
libres, sans rattachement à un patient — le lien ayant été explicitement retiré par
migration.

### 2.12 Collaboration des classes dans les processus métier

**Accueil et planification.** `PatientController` crée ou retrouve le patient ;
`AppointmentController` crée le rendez-vous, après consultation de `ClosedDay` qui
permet de refuser une date de fermeture. La réponse de refus est produite par la méthode
privée `closedDayResponse()`.

**Passage en salle d'attente et préparation.** `AppointmentController::updateStatus()`
fait progresser le rendez-vous dans l'énumération de statuts, attribue le numéro de file
et horodate le début de consultation.

**Consultation.** Le médecin travaille depuis `MedecinController::dashboard()`, qui
précharge le patient, sa description clinique et ses médicaments, ainsi que l'historique
des rendez-vous antérieurs. L'enregistrement de la consultation est assuré par la
méthode `AppointmentController::editAppointmentDetails()`, qui écrit en une seule
transaction le diagnostic, la description clinique, les ordonnances et les demandes
d'analyses.

**Documents.** L'ordonnance, la facture et le certificat sont composés côté interface à
partir des données du rendez-vous et des gabarits enregistrés dans `user_settings`, puis
imprimés ou exportés en PDF. `Certificate` et `CustomDocument` sont persistés par leurs
contrôleurs propres.

**Traçabilité et sauvegarde.** `ActivityLogger` et `AppNotification::record()` sont
appelés par les contrôleurs sans jamais pouvoir faire échouer l'opération d'origine.
`BackupService` sérialise le dossier patient, ordonnances comprises, et `BackupLog`
conserve l'historique des exports.

---

## 3. Relations entre les classes

### 3.1 Associations du dossier patient

`Patient` → `Appointment` est une association un-à-plusieurs portée par la clé étrangère
`appointments.ID_patient`, déclarée avec `ON DELETE CASCADE`. La suppression d'un patient
entraîne donc celle de ses rendez-vous, et par propagation celle de leurs descriptions
cliniques, ordonnances et demandes d'analyses. Cette cascade justifie à elle seule la
politique d'archivage logique retenue par l'application : la suppression effective d'un
patient serait destructrice.

`Patient` → `Certificate` suit le même schéma. `Patient` → `PatientDocument` est en
revanche une association **logique, non contrainte**, la clé étrangère ayant été retirée.

`Appointment` → `CaseDescription` est une composition : la description clinique n'a pas
d'existence propre en dehors du rendez-vous qu'elle décrit, et la clé étrangère est en
cascade. La cardinalité attendue est 0..1, mais elle n'est pas garantie en base (voir
section 2.3).

### 3.2 Associations de prescription

Du point de vue conceptuel, `Appointment` et `Medicament` sont reliés par une
association plusieurs-à-plusieurs. Mais cette association n'est pas une simple table de
jonction : elle porte des attributs, et c'est pourquoi le diagramme la représente par la
classe d'association `LignePrescription`.

La clé primaire de `appointment_medicament` est le triplet
`(ID_RV, ID_Medicament, ordonnance_no)`. Elle était initialement le couple
`(ID_RV, ID_Medicament)` ; une migration ultérieure a reconstruit la contrainte pour y
intégrer le numéro d'ordonnance. Cette évolution a une signification métier précise :
un même rendez-vous peut donner lieu à **plusieurs ordonnances indépendantes**, et un
même médicament peut figurer dans deux d'entre elles. En revanche, un médicament ne
peut pas apparaître deux fois dans une même ordonnance — c'est exactement ce que la clé
primaire interdit, et le contrôleur s'y conforme en indexant les lignes à insérer par la
clé composite avant insertion.

La relation `Appointment::medicaments()` est déclarée avec `withPivot()` sur la
posologie, le numéro d'ordonnance et l'horodatage, puis triée par
`pivot_ordonnance_no` et `pivot_created_at`. L'ordre dans lequel le médecin a saisi les
médicaments est ainsi restitué à la lecture : il est encodé dans l'horodatage, le
contrôleur incrémentant celui-ci d'une milliseconde par ligne au moment de
l'enregistrement.

`Appointment` et `Analysis` sont reliés selon un schéma strictement parallèle, par la
classe d'association `DemandeAnalyse` dont la clé primaire est
`(ID_RV, ID_Analyse, analyse_no)`.

### 3.3 Associations des comptes

`User` → `user_settings` est une association un-à-zéro-ou-un, garantie par une
contrainte d'unicité sur `user_id` et une clé étrangère en cascade. `Message` porte deux
associations distinctes vers `User`, ce qui impose de nommer explicitement les clés
étrangères dans les deux relations `belongsTo`. `Message` → `MessageDeletion` est une
composition en cascade. `ClosedDay` → `User` utilise `ON DELETE SET NULL` : la
suppression du compte qui a fermé une journée ne réouvre pas cette journée.

### 3.4 Dépendances applicatives, à ne pas confondre avec les associations

Le diagramme du module médicaments distingue par un trait pointillé et le stéréotype
`<<use>>` les dépendances entre contrôleurs et entités. Ces liens ne sont ni des clés
étrangères ni des associations de données : ils expriment qu'une classe de la couche
application lit ou écrit une entité. Ainsi `AppointmentController` dépend de
`Medicament` parce qu'il peut créer un médicament à la volée, mais aucune relation
structurelle n'existe entre le contrôleur et le modèle.

De même, le lien entre `UserSettings` et `LignePrescription` est une dépendance
d'affichage : les préférences `separate_dosage` et `show_reimbursement` modifient le
rendu de l'ordonnance, sans qu'aucune donnée ne soit partagée.

### 3.5 Absences de relations, significatives pour le modèle

Trois absences méritent d'être signalées explicitement, car un lecteur du rapport
pourrait les supposer existantes :

1. **Aucun lien entre `Appointment` et `User`.** Le rendez-vous n'enregistre pas quel
   praticien l'a pris en charge. L'application est conçue pour un cabinet à praticien
   unique ; la traçabilité des actions passe par `ActivityLog` et non par le dossier.
2. **Aucun lien entre `Medicament` et `StockItem`.** Les deux catalogues sont
   indépendants.
3. **Aucun lien entre `ResearchCase` et `Patient`.** La séparation est intentionnelle et
   documentée dans le code.

---

## 4. Présentation du module de gestion des médicaments

Le module de gestion des médicaments est le composant le plus élaboré de MediAssist. Il
remplit trois fonctions distinctes, qui correspondent à trois niveaux de données qu'il
importe de ne pas confondre.

**Premier niveau — le référentiel national.** Un schéma PostgreSQL séparé, `med_ref`,
contient le catalogue des médicaments commercialisés au Maroc, construit par extraction
depuis medicament.ma, et les listes de remboursement publiées par la CNSS et la CNOPS.
Ce niveau est en lecture seule pour l'application : il est alimenté par une chaîne de
scripts externe (`scripts/med-scraper`) et non par l'interface.

**Deuxième niveau — le catalogue du cabinet.** La table `medicaments` contient les
produits que le médecin utilise effectivement. Elle est alimentée de trois façons :
import depuis le référentiel national, saisie manuelle, ou création automatique lors de
la prescription d'un produit absent du catalogue. L'attribut `ref_id` conserve, le cas
échéant, l'identifiant du produit dans le référentiel national.

**Troisième niveau — la prescription.** La table `appointment_medicament` contient les
lignes d'ordonnance, c'est-à-dire l'association entre un rendez-vous, un médicament du
catalogue du cabinet et une posologie.

Cette séparation en trois niveaux est la caractéristique architecturale majeure du
module. Elle répond à une contrainte de robustesse explicitement assumée dans le code :
le référentiel national peut être absent d'une installation. Le contrôleur
`MedicamentReferenceController` teste donc la présence du schéma avant chaque requête,
par interrogation de `information_schema.tables`, et renvoie en cas d'absence une
réponse de succès contenant une liste vide et l'indicateur `available: false`. Le
cabinet continue de fonctionner, sans information de remboursement.

Les fonctionnalités offertes par le module, toutes vérifiées dans le code, sont :

- gestion du catalogue du cabinet : liste paginée, création, modification, archivage,
  restauration, mise en favori ;
- recherche incrémentale sur le catalogue du cabinet, portant sur le nom, le dosage, la
  composition et le type ;
- recherche incrémentale dans le référentiel national, sur le nom et la composition ;
- import d'un ou plusieurs produits du référentiel national vers le catalogue du
  cabinet, jusqu'à cinq cents produits par appel ;
- calcul du remboursement d'un produit par régime : base, taux, montant remboursé, reste
  à charge, et les mêmes montants sous le régime des affections de longue durée ;
- recherche d'équivalents thérapeutiques selon trois niveaux de rigueur ;
- affichage, pour une page entière du catalogue, des indicateurs de prise en charge en
  une seule requête ;
- saisie, enregistrement, relecture et impression des ordonnances, avec gestion de
  plusieurs ordonnances par consultation ;
- reprise de l'ordonnance précédente du patient.

---

## 5. Description détaillée des classes du module Médicaments

### 5.1 `Medicament` — catalogue du cabinet

- **Table** : `medicaments`, clé primaire `ID_Medicament`.
- **Rôle** : donnée de référence propre au cabinet. Une ligne décrit un produit
  prescriptible, sans aucune notion de posologie ni de patient.

**Attributs.** `ref_id` (entier non signé, facultatif, indexé) porte le lien vers le
référentiel national. `name` est le libellé complet affiché ; `brand` le nom commercial
sans dosage, ajouté lors de l'intégration du référentiel. Suivent la description
pharmaceutique — `dosage`, `composition`, `Classe_thérapeutique`, `Code_ATCv`, `type`
(forme galénique), `type_category`, `laboratory`, `statut` — puis les deux prix, `price`
(prix public de vente) et `prix_hospitalier`, tous deux en `decimal(8,2)` et facultatifs.
`is_favorite` et `archived` sont deux booléens de gestion de liste.

Deux remarques sur les attributs. D'abord, `price` était initialement obligatoire ; une
migration l'a rendu facultatif, ce qui permet de créer un médicament dont le prix n'est
pas connu. Ensuite, les noms `Classe_thérapeutique` et `Code_ATCv` conservent une
capitalisation et un accent non conventionnels, ce qui impose de les citer entre
guillemets doubles dans toutes les requêtes SQL explicites — le code le fait
systématiquement.

**Méthodes.** Le modèle n'expose qu'une relation inverse, `appointments()`, déclarée
`belongsToMany` vers `Appointment` par la table pivot `appointment_medicament` avec
`withPivot('dosage', 'frequence', 'duree')`. Elle ne transporte pas `ordonnance_no` et
n'est utilisée par aucun contrôleur : les lectures passent toutes par
`Appointment::medicaments()`.

**Règles de gestion vérifiées.**

- L'unicité du nom n'est pas contrainte en base. Elle est obtenue à la lecture par la
  clause PostgreSQL `DISTINCT ON (LOWER(name))`, employée dans
  `MedicamentController::search()` et dans `AppointmentController::showEditData()`. Deux
  lignes de même nom peuvent donc coexister, mais une seule est proposée à la sélection.
- Aucune route de suppression n'existe ; `archive` et `restore` basculent l'attribut
  `archived`. La recherche et la liste filtrent explicitement sur cet attribut, de sorte
  qu'un produit archivé reste consultable dans la vue « archivés » et demeure lisible
  dans les ordonnances passées.
- Le tri de la liste place les favoris en tête, puis ordonne par nom.
- La pagination est bornée : le paramètre `per_page` est ramené à l'intervalle [1, 100],
  valeur par défaut 50.
- La validation de création et de modification n'impose que `name` ; tous les autres
  attributs sont facultatifs. Aucune validation croisée n'est faite sur les prix, le code
  ATC ou la classe thérapeutique.

### 5.2 `LignePrescription` — la ligne d'ordonnance

- **Table** : `appointment_medicament`, clé primaire composite
  `(ID_RV, ID_Medicament, ordonnance_no)`.
- **Rôle** : classe d'association entre le rendez-vous et le médicament. C'est ici, et
  nulle part ailleurs, que réside la prescription.

**Attributs.** `ID_RV` et `ID_Medicament` sont deux clés étrangères en cascade.
`ordonnance_no` (entier, défaut 1) désigne l'ordonnance à laquelle la ligne appartient.
`dosage`, `frequence` et `duree` sont trois chaînes facultatives limitées à cinquante
caractères par la validation. `created_at` et `updated_at` portent, outre leur rôle
d'horodatage, la fonction d'ordre d'affichage à l'intérieur d'une ordonnance.

**Encodage de la posologie.** L'attribut `frequence` concentre toute la posologie dans
une chaîne unique, selon la syntaxe `Matin:2,Midi:1,Soir:2;après repas` : des couples
moment/nombre d'unités séparés par des virgules, puis, après un point-virgule, le moment
de prise par rapport au repas. Les fonctions `parseMedFrequence()` et
`buildMedFrequence()` de l'interface assurent la conversion dans les deux sens, et
`getMedicationHTML()` produit la ligne imprimée. Cette dernière convertit les quantités
fractionnaires en français — `1.5` devient « 1 et demi », `1/2` devient « un demi » — et
déduit l'unité du type du médicament : « cp » pour un comprimé, « gél » pour une gélule,
« UI » pour un injectable, et une quinzaine d'autres cas.

**Conséquence de modélisation à signaler dans le rapport.** La quantité, l'unité et le
nombre de prises journalières ne constituent pas des attributs distincts : ils sont
dérivés d'une chaîne de caractères à l'affichage. `duree` est également un texte libre
— l'interface propose « 3 mois » par défaut. Le modèle ne permet donc aucun calcul
automatique de quantité totale à délivrer, et aucune vérification de cohérence
posologique n'est possible au niveau de la base.

### 5.3 `MedicamentReference` — le médicament du référentiel national

- **Table** : `med_ref.medicament`, clé primaire `id`, reprise de l'identifiant
  medicament.ma.
- **Rôle** : une ligne par présentation commercialisée.

C'est l'entité la plus riche du module, avec une cinquantaine de colonnes réparties en
six groupes : identification (`slug` unique, `url`, `name`, `brand`), description
pharmaceutique (`form`, `dosage`, `presentation`, `pack_size`, `pres_vol_ml`,
`unite_conditionnement`), prix (`ppv`, `ppv_unitaire`, `prix_hospitalier`, `ppc`),
classification (`laboratory_id`, `therapeutic_class_id`, `atc_code` et ses trois
niveaux, `composition`), information clinique (`indications`, `contre_indications`,
`posologie`, `mises_en_garde`, `effets_indesirables`, `grossesse`, `allaitement`,
`conservation`, `notice_url`) et statut réglementaire (`statut`, `tableau` pour les
substances vénéneuses, `nature`, `is_princeps`, `is_generique`).

Trois colonnes sont des **clés de normalisation** calculées à la construction de la base,
et ce sont elles qui rendent la recherche d'équivalents possible :

- `dci_key` : dénominations communes internationales normalisées et triées ;
- `dose_key` et `form_key` : dosage canonique exprimé en milligrammes et forme
  galénique canonique ;
- `equiv_key` : concaténation de `dci_key`, du dosage et de la forme — deux produits
  partageant cette clé sont substituables l'un à l'autre.

Cette entité n'a **pas de modèle Eloquent**. Elle est interrogée exclusivement en SQL
paramétré depuis `MedicamentReferenceController`.

### 5.4 Dimensions du référentiel : `Laboratory`, `TherapeuticClass`, `Substance`

Trois tables de dimension de structure identique — `id`, `name`, `name_norm` avec
contrainte d'unicité sur la forme normalisée — qui normalisent respectivement le
laboratoire fabricant, la classe thérapeutique et la substance active. Les deux premières
sont rattachées à `medicament` par une clé étrangère facultative : un médicament peut
n'avoir ni laboratoire ni classe renseignés, d'où la cardinalité 0..1.

### 5.5 `MedicamentSubstance` — la composition

Classe d'association entre `medicament` et `substance`, de clé primaire
`(medicament_id, substance_id, position)`. `position` permet de distinguer les
constituants successifs d'une association médicamenteuse et autorise la répétition d'une
même substance à des dosages différents. Les attributs `dosage`, `dose_value` et
`dose_unit` portent le dosage de la substance dans cette présentation, sous forme
textuelle et sous forme numérique exploitable.

### 5.6 `Regime` — le régime d'assurance maladie obligatoire

- **Table** : `med_ref.regime`, clé primaire `code` (`CNSS`, `CNOPS`).
- **Attributs déterminants** : `taux_ambulatoire` et `taux_ald`, deux pourcentages
  appliqués à la base de remboursement, hors et sous affection de longue durée, et
  `base`, qui décrit l'assiette retenue par l'organisme.

### 5.7 `Remboursement` — la ligne de remboursement publiée

- **Table** : `med_ref.remboursement`, clé primaire technique `id`, avec un index unique
  sur le couple `(regime, ean13)`.
- **Rôle** : donnée publiée par l'organisme. Une ligne par couple régime / code-barres
  EAN-13.

Les attributs décisifs sont `remboursable`, `base_remboursement` — l'assiette, nommée
PPV-BR par la CNSS et PRIX_PBR par la CNOPS —, `taux`, que la CNSS publie par produit,
`categorie` et `code_groupe`. Ce dernier identifie le groupe de substitution officiel
côté CNOPS, et `code_princeps` l'EAN du princeps de ce groupe. C'est sur `code_groupe`
que repose la notion d'équivalent opposable.

### 5.8 `MedicamentRemboursement` — le rapprochement

- **Table** : `med_ref.medicament_remboursement`, clé primaire
  `(medicament_id, regime)`.
- **Rôle** : rattacher un produit du catalogue national à la ligne de remboursement
  publiée qui lui correspond.

La clé primaire porte une règle forte : **au plus un rapprochement par régime**, donc au
plus deux lignes par médicament national. Les attributs `match_score` (0 à 100) et
`match_method` qualifient la fiabilité de l'appariement, qui est opéré par le script de
construction et non par l'application. Toutes les lectures applicatives filtrent sur
`match_score >= 90`, seuil au-dessous duquel le rapprochement est considéré comme non
fiable et le produit présenté comme non apparié.

Le lien entre ce rapprochement et la ligne de remboursement correspondante se fait par
jointure sur le couple `(regime, ean13)`. Les clés étrangères déclarées ne portent que
sur `medicament_id` et `regime` : la jointure sur l'EAN est donc **logique, non
contrainte**, bien que l'index unique sur `remboursement(regime, ean13)` en garantisse
le caractère univoque.

### 5.9 `MedicamentController` — gestion du catalogue du cabinet

| Méthode | Route | Responsabilité |
| --- | --- | --- |
| `index(Request)` | `GET /api/medicaments` | Liste paginée, favoris en tête, filtrée sur `archived` |
| `search(Request)` | `GET /api/medicaments/search` | Recherche `ILIKE` sur nom, dosage, composition, type et catégorie ; dédoublonnage par `DISTINCT ON (LOWER(name))` ; 30 résultats au plus |
| `store(Request)` | `POST /api/medicaments` | Création ; seul `name` est obligatoire ; `archived` forcé à 0 |
| `update(Request, id)` | `PUT /api/medicaments/{id}` | Modification ; mêmes règles de validation |
| `archive(id)` | `PATCH /api/medicaments/{id}/archive` | Archivage logique |
| `restore(id)` | `PATCH /api/medicaments/{id}/restore` | Restauration |
| `toggleFavorite(id)` | `PATCH /api/medicaments/{id}/favorite` | Bascule du favori |

À noter : la validation n'accepte ni `ref_id` ni `brand`. Ces deux attributs ne sont donc
renseignés que par l'import depuis le référentiel national, jamais par la saisie manuelle.

### 5.10 `MedicamentReferenceController` — accès au référentiel national

Ce contrôleur ne manipule aucun modèle du référentiel : il exécute des requêtes SQL
paramétrées sur le schéma `med_ref`, dont le nom est centralisé dans la constante privée
`SCHEMA`.

| Méthode | Route | Responsabilité |
| --- | --- | --- |
| `available()` *(privée)* | — | Vérifie la présence du schéma `med_ref` dans `information_schema.tables` ; appelée en tête de chaque endpoint |
| `unavailable(key)` *(privée)* | — | Réponse de succès dégradée : `available: false` et collection vide |
| `refIdFor(Medicament)` *(privée)* | — | Résout l'identifiant national : d'abord `ref_id`, sinon repli sur `brand`/`name` et `dosage` en majuscules, sans écrire la supposition en base |
| `search(Request)` | `GET /api/medicaments/reference/search` | Recherche sur nom et composition ; au moins deux caractères ; 40 résultats ; joint laboratoire et classe, et calcule un indicateur `remboursable` par sous-requête `EXISTS` |
| `coverage(Request)` | `GET /api/medicaments/reference/coverage` | Indicateurs de prise en charge pour une liste d'identifiants du cabinet, en une requête — une par page affichée au lieu d'une par ligne |
| `remboursement(id)` | `GET /api/medicaments/{id}/remboursement` | Base, taux, montant remboursé, reste à charge, et les mêmes montants sous ALD, par régime |
| `equivalents(id)` | `GET /api/medicaments/{id}/equivalents` | Équivalents sur trois niveaux |
| `import(Request)` | `POST /api/medicaments/reference/import` | Copie de 1 à 500 produits nationaux vers le catalogue du cabinet |

**Calcul du remboursement, tel qu'implémenté.** Le taux retenu est
`COALESCE(r.taux, g.taux_ambulatoire)`, c'est-à-dire le taux publié par produit s'il
existe, sinon le taux ambulatoire du régime. Le montant remboursé vaut
`base_remboursement × taux / 100`, arrondi à deux décimales ; le reste à charge vaut
`ppv − montant remboursé`, borné à zéro par `GREATEST`. Les mêmes formules sont
appliquées avec `taux_ald` pour produire la variante en affection de longue durée.

**Recherche d'équivalents, trois niveaux par ordre d'autorité décroissant.**

1. `officiels` : équivalents du même groupe de substitution CNOPS, lus dans la vue
   `v_equivalents_officiels`, triés par économie décroissante. Ce sont les seuls
   équivalents opposables.
2. `substituables` : produits du catalogue national partageant la même `equiv_key`,
   c'est-à-dire mêmes DCI, même dosage et même forme, triés par prix unitaire croissant.
   L'économie en pourcentage n'est calculée que si l'unité de conditionnement est
   identique.
3. `meme_dci` : produits partageant la même `dci_key`, toutes formes et dosages
   confondus. Niveau purement informatif.

**Import, règle d'idempotence.** Pour chaque produit, le contrôleur recherche un
médicament du cabinet portant le même `ref_id`. S'il existe, il le met à jour ; sinon il
le crée. Un réimport rafraîchit donc les prix au lieu de créer un doublon. La
correspondance des attributs est : `ppv` → `price`, `form` → `type`, le nom du
laboratoire → `laboratory`, le nom de la classe → `Classe_thérapeutique`, `atc_code` →
`Code_ATCv`. Lorsque `ppv` est nul, `price` reçoit la valeur 0.

### 5.11 `AppointmentController` — enregistrement de la prescription

Cinq méthodes concernent le module médicaments.

| Méthode | Route | Responsabilité |
| --- | --- | --- |
| `editAppointmentDetails(Request, id)` | `PUT /api/appointments/{id}/details` | Enregistre, en une transaction, diagnostic, description clinique, ordonnances et demandes d'analyses |
| `showEditData(id)` | `GET /api/appointments/{id}/edit-data` | Charge le rendez-vous avec son patient, sa description clinique, ses médicaments et ses analyses, plus la liste des médicaments disponibles réduite à cinq colonnes et dédoublonnée par nom |
| `searchMedicaments(Request)` | `GET /api/appointments/search-medicaments` | Recherche simplifiée renvoyant `{id, text}` |
| `getLastAppointmentInfo(ID_RV)` | `GET /api/appointments/{id}/last-info` | Renvoie le contenu du rendez-vous précédent du même patient |
| `getLastMedicamentsByPatient(patientId)` | `GET /api/patients/{id}/last-medicaments` | Dernière ordonnance connue du patient |

La méthode `editAppointmentDetails()` concentre la logique de persistance de la
prescription et mérite d'être décrite précisément, ce que fait la section suivante.

---

## 6. Fonctionnement du processus de prescription

Le processus est décrit ci-dessous tel qu'il est implémenté, étape par étape.

### Étape 1 — Ouverture de la consultation

Le médecin ouvre la fiche du rendez-vous. L'interface appelle
`GET /api/appointments/{id}/edit-data`, qui renvoie le rendez-vous avec son patient, sa
description clinique, ses médicaments et analyses déjà enregistrés, ainsi que la liste
des médicaments non archivés du catalogue. Cette liste est restreinte aux cinq colonnes
utiles à la saisie — `ID_Medicament`, `name`, `type`, `type_category`, `is_favorite` —,
dédoublonnée par `DISTINCT ON (LOWER(name))` et triée par nom ; le commentaire du code
justifie cette restriction par le volume du catalogue. En parallèle,
`GET /api/appointments/{id}/last-info` renvoie le contenu du rendez-vous
précédent du même patient, ce qui permet de reprendre une ordonnance antérieure.

### Étape 2 — Reconstitution des ordonnances existantes

Les lignes de prescription arrivent à plat, triées par `ordonnance_no` puis par
`created_at`. L'interface les regroupe par `ordonnance_no` dans un tableau d'ordonnances,
chaque ordonnance devenant un onglet de saisie. Le médecin peut ajouter une ordonnance,
en supprimer une — l'interface maintenant toujours au moins une ordonnance ouverte — et
basculer de l'une à l'autre.

### Étape 3 — Sélection d'un médicament

Deux voies sont possibles, et c'est une règle de gestion importante du module.

- **Produit du catalogue** : la recherche incrémentale interroge le catalogue du cabinet
  et la ligne retient `ID_Medicament`.
- **Produit hors catalogue** : le médecin saisit un nom libre. La ligne est alors marquée
  et transmise avec l'attribut `custom_name` au lieu de `ID_Medicament`. Elle s'imprime
  immédiatement sur l'ordonnance.

Le médecin peut par ailleurs copier une ligne de l'ordonnance précédente, posologie
comprise.

### Étape 4 — Saisie de la posologie

Pour chaque ligne, le médecin renseigne les quantités par moment de la journée (matin,
midi, soir), le moment de prise par rapport au repas, et la durée. L'interface encode ces
choix dans la chaîne unique `frequence` décrite en section 5.2, et conserve `duree` en
texte libre.

### Étape 5 — Transmission

À l'enregistrement, l'interface aplatit l'ensemble des ordonnances en une seule liste,
en étiquetant chaque ligne par son numéro d'ordonnance — l'indice de l'onglet, augmenté
de un. Seules les lignes comportant un identifiant de médicament ou un nom non vide sont
transmises. La requête `PUT /api/appointments/{id}/details` porte également le
diagnostic, la description clinique, les constantes et les demandes d'analyses :
l'ordonnance n'a pas d'endpoint propre, elle est enregistrée avec la consultation.

### Étape 6 — Validation côté serveur

La validation porte sur chaque ligne : `ID_Medicament` doit, s'il est fourni, exister
dans la table `medicaments` (règle `exists`) ; `custom_name` est limité à 255 caractères ;
`dosage`, `frequence` et `duree` à 50 caractères ; `ordonnance_no` doit être un entier
supérieur ou égal à 1.

Il faut noter que la validation **n'exige pas** qu'au moins l'un des deux champs
`ID_Medicament` ou `custom_name` soit fourni. Une ligne entièrement vide est acceptée par
le validateur, puis ignorée silencieusement par la boucle de traitement.

### Étape 7 — Résolution d'un médicament hors catalogue

Pour chaque ligne dépourvue d'identifiant mais porteuse d'un `custom_name` non vide, le
contrôleur recherche un médicament existant de même nom, en comparaison insensible à la
casse. S'il en trouve un, il le réutilise ; sinon il crée un nouveau médicament ne
portant que le nom. La prescription est ainsi persistée et imprimée comme n'importe quelle
autre, et le produit devient disponible pour les consultations suivantes.

Conséquence à signaler : le catalogue du cabinet s'enrichit par l'usage, avec des
produits dont seul le nom est renseigné — sans prix, sans forme, sans classe
thérapeutique et sans `ref_id`.

### Étape 8 — Reconstruction des lignes de prescription

Le contrôleur n'utilise pas la méthode `sync()` d'Eloquent, qui ne sait écrire qu'une
ligne par médicament et ne permettrait donc pas plusieurs ordonnances. Il procède en
trois temps, dans la transaction ouverte au début de la méthode :

1. construction d'un tableau de lignes indexé par la clé `"{medicamentId}_{ordonnanceNo}"`
   — cette indexation élimine, par écrasement, tout doublon à l'intérieur d'une même
   ordonnance et garantit le respect de la clé primaire composite ;
2. attribution à chaque ligne d'un horodatage incrémenté d'une milliseconde, afin de
   conserver l'ordre de saisie du médecin ;
3. suppression de toutes les lignes existantes du rendez-vous, puis insertion en masse
   des nouvelles lignes.

La même mécanique est appliquée aux demandes d'analyses. L'ensemble est validé par
`DB::commit()`, ou annulé par `DB::rollBack()` en cas d'erreur de validation ou
d'exception, ce qui garantit qu'une consultation n'est jamais enregistrée à moitié.

**Point d'attention à mentionner dans le rapport** : la stratégie « supprimer puis
réinsérer » signifie qu'un enregistrement transmettant une liste de médicaments vide
efface l'ordonnance. La condition testée est `$request->has('medicaments')`, de sorte
qu'une requête n'évoquant pas du tout les médicaments efface également les lignes
existantes, la suppression étant exécutée hors de ce test.

### Étape 9 — Impression de l'ordonnance

L'impression est assurée côté interface. La fonction `getMedicationHTML()` du module
partagé `lib/ordonnance-format.ts` produit, pour chaque ligne, un bloc numéroté
comportant le nom de base du produit — tronqué à la première virgule — puis la posologie
reconstituée : quantité en français, unité déduite du type, moment de la journée, moment
par rapport au repas, et durée précédée de « pendant ». Le gabarit d'impression — image
de fond, position des champs — provient de la table `user_settings`, qui porte aussi les
préférences `separate_dosage` et `show_reimbursement`.

### Étape 10 — Consultation des informations de prise en charge

Indépendamment de la prescription, depuis la page du catalogue, le médecin peut ouvrir
le panneau de référence d'un médicament. Celui-ci appelle en parallèle
`GET /api/medicaments/{id}/remboursement` et `GET /api/medicaments/{id}/equivalents`, et
présente la prise en charge par régime ainsi que les trois niveaux d'équivalents. Si le
médicament n'est pas apparié au référentiel, la réponse porte `matched: false` et le
panneau reste vide sans erreur.

---

## 7. Conclusion

L'architecture de classes de MediAssist présente trois qualités qui méritent d'être
relevées dans une appréciation d'ensemble.

**Une séparation nette des niveaux de données.** La distinction entre le référentiel
national, le catalogue du cabinet et la ligne de prescription est le choix structurant
du module médicaments. Elle permet au cabinet de fonctionner sans le référentiel
national, d'enrichir son catalogue par l'usage, et surtout de garantir que la
modification d'une donnée de référence n'altère jamais une ordonnance déjà délivrée,
puisque la posologie est portée par la ligne de prescription. Cette propriété est
essentielle à la valeur probante du dossier médical.

**Une cohérence assurée au bon niveau.** Les clés primaires composites
`(ID_RV, ID_Medicament, ordonnance_no)` et `(medicament_id, regime)` traduisent
directement des règles métier : pas de doublon dans une ordonnance, un seul rapprochement
de remboursement par régime. Les cascades de suppression suivent les compositions réelles
du domaine, et la politique d'archivage logique protège l'historique contre l'effet de
ces cascades. L'enregistrement de la consultation est transactionnel, ce qui exclut les
états partiels.

**Une maintenabilité soutenue par la régularité des modèles.** Les trois catalogues du
cabinet — médicaments, analyses, stock — partagent la même structure de contrôleur :
recherche, liste paginée, création, modification, archivage, restauration. La
dégradation contrôlée du référentiel national, centralisée dans une unique méthode de
test de disponibilité, évite de disperser la gestion de ce cas dans l'ensemble du code.

Trois limites du modèle doivent toutefois être énoncées avec la même netteté, car elles
conditionnent les évolutions futures.

D'abord, la **posologie n'est pas structurée** : quantité, unité et nombre de prises sont
encodés dans une chaîne de caractères et reconstitués à l'affichage. Aucun contrôle de
cohérence posologique, aucun calcul de quantité à délivrer et aucune détection
d'interaction ne sont possibles sans une restructuration de cet attribut.

Ensuite, certaines **cardinalités reposent sur le code applicatif plutôt que sur la
base** : l'unicité de la description clinique par rendez-vous, l'unicité du nom dans le
catalogue de médicaments, et le rattachement des documents au patient. Le modèle est
correct à l'usage, mais la base ne l'empêcherait pas de dériver.

Enfin, le **lien entre prescription et stock est absent**, de même que le lien entre
rendez-vous et praticien. Ces absences sont cohérentes avec le périmètre actuel — un
cabinet à praticien unique, un stock de consommables distinct de la pharmacie — mais
elles délimitent précisément ce que l'application ne sait pas faire aujourd'hui.

---

## Annexe A — Inventaire général des classes

| Classe | Table | Clé primaire | Modèle Eloquent | Responsabilité | Relations déclarées |
| --- | --- | --- | --- | --- | --- |
| `Patient` | `patients` | `ID_patient` | oui | Identité et données cliniques permanentes du patient | `Appointment()`, `certificats()`, `documents()`, `lastAppointment()`, `nextAppointment()` |
| `Appointment` | `appointments` | `ID_RV` | oui | Rendez-vous et consultation : planification, contenu clinique, facturation | `patient()`, `caseDescription()`, `medicaments()`, `analyses()`, `compteRendus()` |
| `CaseDescription` | `case_descriptions` | `id` | oui | Observation clinique et constantes vitales d'une consultation | `appointment()` |
| `Medicament` | `medicaments` | `ID_Medicament` | oui | Catalogue des médicaments du cabinet | `appointments()` |
| `Analysis` | `analyses` | `ID_Analyse` | oui | Catalogue des examens | `appointments()` *(voir annexe E)* |
| `LignePrescription` | `appointment_medicament` | `(ID_RV, ID_Medicament, ordonnance_no)` | non — pivot | Ligne d'ordonnance : posologie prescrite | pivot de `Appointment::medicaments()` |
| `DemandeAnalyse` | `appointment_analyse` | `(ID_RV, ID_Analyse, analyse_no)` | non — pivot | Ligne de demande d'analyses | pivot de `Appointment::analyses()` |
| `Certificate` | `certificats_medicaux` | `ID_CM` | oui | Certificat médical avec période de validité | `patient()` |
| `PatientDocument` | `patient_documents` | `id` | oui | Métadonnées d'une pièce jointe du dossier | `patient()` |
| `CompteRendu` | `compte_rendus` | `ID_CR` | oui | Compte rendu rattaché à un rendez-vous — **inexploité** | `appointment()` |
| `User` | `users` | `id` | oui | Compte du cabinet, rôle et permissions | aucune relation déclarée dans le modèle |
| `UserSettings` | `user_settings` | `id` | **non** | Préférences du cabinet et gabarits de documents | clé étrangère `user_id`, unique |
| `Message` | `messages` | `id` | oui | Message de la messagerie interne | `sender()`, `receiver()`, `deletions()` |
| `MessageDeletion` | `message_deletions` | `id` | oui | Suppression d'un message pour un seul destinataire | clés étrangères `message_id`, `user_id` |
| `ClosedDay` | `closed_days` | `id` | oui | Jour de fermeture du cabinet | `creator()` |
| `StockItem` | `stock_items` | `ID_Stock` | oui | Consommable du cabinet, avec seuil et péremption | aucune |
| `ActivityLog` | `activity_logs` | `id` | oui | Entrée du journal d'audit | aucune |
| `AppNotification` | `app_notifications` | `id` | oui | Notification du cabinet | aucune |
| `BackupLog` | `backup_logs` | `id` | oui | Historique des sauvegardes Google Drive | `user()` |
| `ResearchCase` | `research_cases` | `id` | oui | Cas clinique désidentifié issu d'un corpus externe | aucune — séparation voulue |
| `CustomDocument` | `custom_documents` | `id` | oui | Document libre du cabinet | aucune |

Services applicatifs (sans persistance propre) : `ActivityLogger`, `BackupService`,
`DatabaseExportService`, `EncryptionService`, `GoogleDriveService`.

## Annexe B — Inventaire des classes du module Médicaments

| Classe / entité | Table ou vue | Clé | Nature | Rôle dans le module |
| --- | --- | --- | --- | --- |
| `Medicament` | `medicaments` | `ID_Medicament` | modèle Eloquent | Catalogue du cabinet : produits prescriptibles |
| `LignePrescription` | `appointment_medicament` | `(ID_RV, ID_Medicament, ordonnance_no)` | pivot | Prescription : posologie pour un rendez-vous |
| `Appointment` | `appointments` | `ID_RV` | modèle Eloquent | Porteur des ordonnances d'une consultation |
| `Patient` | `patients` | `ID_patient` | modèle Eloquent | Destinataire des ordonnances, via le rendez-vous |
| `UserSettings` | `user_settings` | `id` | table sans modèle | Préférences d'affichage et gabarit d'ordonnance |
| `MedicamentReference` | `med_ref.medicament` | `id` | table SQL, sans modèle | Référentiel national : une présentation commercialisée |
| `Laboratory` | `med_ref.laboratory` | `id` | table SQL | Laboratoire fabricant normalisé |
| `TherapeuticClass` | `med_ref.therapeutic_class` | `id` | table SQL | Classe thérapeutique normalisée |
| `Substance` | `med_ref.substance` | `id` | table SQL | Substance active normalisée |
| `MedicamentSubstance` | `med_ref.medicament_substance` | `(medicament_id, substance_id, position)` | table d'association | Composition qualitative et quantitative |
| `Regime` | `med_ref.regime` | `code` | table SQL | Régime AMO : taux ambulatoire et taux ALD |
| `Remboursement` | `med_ref.remboursement` | `id`, unique `(regime, ean13)` | table SQL | Ligne de remboursement publiée par l'organisme |
| `MedicamentRemboursement` | `med_ref.medicament_remboursement` | `(medicament_id, regime)` | table d'association | Rapprochement catalogue national / liste officielle, avec score |
| `VEquivalentsOfficiels` | `med_ref.v_equivalents_officiels` | vue | vue SQL | Équivalents opposables du groupe de substitution CNOPS |
| `MedicamentController` | — | — | contrôleur | Cycle de vie du catalogue du cabinet |
| `MedicamentReferenceController` | — | — | contrôleur | Recherche, import, remboursement, équivalents |
| `AppointmentController` | — | — | contrôleur | Enregistrement et relecture des ordonnances |

Modules d'interface vérifiés : `hooks/use-medicaments.ts` (état et appels du catalogue),
`lib/ordonnance-format.ts` (encodage et rendu de la posologie),
`components/medicament-reference-panel.tsx` (panneau de remboursement et d'équivalents),
`app/medicaments/page.tsx` (page du catalogue),
`app/appointments/[id]/page.tsx` (saisie de la consultation et des ordonnances),
`app/appointments/[id]/ordonnance/page.tsx` (composition de l'ordonnance imprimée).

## Annexe C — Matrice des relations

Type : **ADO** = association de données, garantie par une clé étrangère ; **ADL** =
association de données logique, sans contrainte ; **CMP** = composition avec cascade ;
**DEP** = dépendance applicative, ni clé étrangère ni association de données.

| # | Source | Cible | Type | Cardinalité | Preuve |
| --- | --- | --- | --- | --- | --- |
| 1 | `Patient` | `Appointment` | ADO / CMP | 1 → 0..* | `app/Models/Patient.php:38` ; FK cascade `…005847_create_appointments_table.php` |
| 2 | `Patient` | `Certificate` | ADO / CMP | 1 → 0..* | `app/Models/Patient.php:43` ; FK cascade `…005849_create_certificates_table.php` |
| 3 | `Patient` | `PatientDocument` | **ADL** | 1 → 0..* | `app/Models/Patient.php:61` ; FK explicitement retirée dans `…021413_create_patient_documents_table.php` |
| 4 | `Patient` | `Appointment` *(dernier)* | ADO | 1 → 0..1 | `app/Models/Patient.php:47`, filtre `appointment_date <= now()` |
| 5 | `Patient` | `Appointment` *(prochain)* | ADO | 1 → 0..1 | `app/Models/Patient.php:54`, filtre `appointment_date > now()` |
| 6 | `Appointment` | `CaseDescription` | CMP | 1 → 0..1 *(code)* / 0..* *(base)* | `app/Models/Appointment.php:68` ; FK cascade sans UNIQUE, `…173953_create_case_descriptions_table.php` |
| 7 | `Appointment` | `LignePrescription` | CMP | 1 → 0..* | `app/Models/Appointment.php:54` ; PK et FK dans `…005850` et `…2026_08_18_000001` |
| 8 | `LignePrescription` | `Medicament` | ADO | 0..* → 1 | FK `ID_Medicament` cascade, `…005850_create_appointment_medication_table.php` |
| 9 | `Appointment` | `Medicament` | ADO, via pivot | 0..* ↔ 0..* | `app/Models/Appointment.php:52-59` |
| 10 | `Appointment` | `DemandeAnalyse` | CMP | 1 → 0..* | `app/Models/Appointment.php:44` ; `…005851` et `…2026_08_18_000002` |
| 11 | `DemandeAnalyse` | `Analysis` | ADO | 0..* → 1 | FK `ID_Analyse` cascade, `…005851_create_appointment_analysis_table.php` |
| 12 | `Appointment` | `CompteRendu` | ADO | 1 → 0..* | FK cascade `…201902_create_compte_rendus_table.php` ; relation Eloquent défectueuse, `app/Models/Appointment.php:63` |
| 13 | `User` | `UserSettings` | ADO | 1 → 0..1 | FK cascade + `unique('user_id')`, `…125532_create_user_settings_table.php` |
| 14 | `User` | `Message` *(émetteur)* | ADO | 1 → 0..* | `app/Models/Message.php:24` ; FK cascade |
| 15 | `User` | `Message` *(destinataire)* | ADO | 1 → 0..* | `app/Models/Message.php:29` ; FK cascade |
| 16 | `Message` | `MessageDeletion` | CMP | 1 → 0..* | `app/Models/Message.php:34` ; FK cascade + unique `(message_id, user_id)` |
| 17 | `User` | `BackupLog` | ADO | 1 → 0..* | `app/Models/BackupLog.php:23` ; FK cascade |
| 18 | `User` | `ClosedDay` | ADO | 0..1 → 0..* | `app/Models/ClosedDay.php:22` ; FK `nullOnDelete` |
| 19 | `User` | `ActivityLog` | **ADL** | 0..1 → 0..* | colonne `user_id` indexée, aucune FK, aucune relation Eloquent |
| 20 | `Medicament` | `MedicamentReference` | **ADL** | 0..* → 0..1 | `medicaments.ref_id`, index seul, `…2026_08_31_000001` ; repli nom + dosage dans `MedicamentReferenceController::refIdFor()` |
| 21 | `MedicamentReference` | `Laboratory` | ADO | 0..* → 0..1 | `laboratory_id REFERENCES laboratory(id)`, `scripts/med-scraper/schema.sql:75` |
| 22 | `MedicamentReference` | `TherapeuticClass` | ADO | 0..* → 0..1 | `therapeutic_class_id REFERENCES therapeutic_class(id)`, `schema.sql:76` |
| 23 | `MedicamentReference` | `MedicamentSubstance` | CMP | 1 → 0..* | PK `(medicament_id, substance_id, position)`, `schema.sql:113-121` |
| 24 | `MedicamentSubstance` | `Substance` | ADO | 0..* → 1 | `substance_id REFERENCES substance(id)`, `schema.sql:115` |
| 25 | `MedicamentReference` | `MedicamentRemboursement` | CMP | 1 → 0..* *(au plus 1 par régime)* | PK `(medicament_id, regime)`, `schema.sql:161-168` |
| 26 | `Regime` | `MedicamentRemboursement` | ADO | 1 → 0..* | `regime REFERENCES regime(code)`, `schema.sql:163` |
| 27 | `Regime` | `Remboursement` | ADO | 1 → 0..* | `regime REFERENCES regime(code)`, `schema.sql:129` |
| 28 | `MedicamentRemboursement` | `Remboursement` | **ADL** | 0..* → 0..1 | jointure `(regime, ean13)` dans `MedicamentReferenceController` ; index unique `idx_remb_regime_ean`, aucune FK sur le couple |
| 29 | `Remboursement` | `VEquivalentsOfficiels` | ADL | 1 → 0..* | vue sur `code_groupe`, `schema.sql:318` |
| 30 | `MedicamentController` | `Medicament` | DEP | — | `app/Http/Controllers/MedicamentController.php` |
| 31 | `AppointmentController` | `Medicament` | DEP | — | création à la volée, `AppointmentController.php:416-418` |
| 32 | `AppointmentController` | `LignePrescription` | DEP | — | `DB::table('appointment_medicament')`, `AppointmentController.php:440-442` |
| 33 | `MedicamentReferenceController` | `MedicamentReference`, `MedicamentRemboursement`, `Remboursement`, `VEquivalentsOfficiels` | DEP | — | requêtes SQL paramétrées, `MedicamentReferenceController.php` |
| 34 | `UserSettings` | `LignePrescription` | DEP | — | `separate_dosage`, `show_reimbursement`, gabarits d'ordonnance |
| — | `Medicament` | `StockItem` | **aucune** | — | aucune colonne, aucune FK, aucune relation |
| — | `Appointment` | `User` | **aucune** | — | aucune colonne de praticien dans `appointments` |
| — | `ResearchCase` | `Patient` | **aucune** | — | séparation documentée, `app/Models/ResearchCase.php` |

## Annexe D — Références de code

**Modèles** — `Backend/MediAssist/app/Models/` : `Patient.php`, `Appointment.php`,
`Medicament.php`, `Analysis.php`, `CaseDescription.php`, `Certificate.php`,
`CompteRendu.php`, `PatientDocument.php`, `StockItem.php`, `User.php`, `Message.php`,
`MessageDeletion.php`, `ClosedDay.php`, `ActivityLog.php`, `AppNotification.php`,
`BackupLog.php`, `ResearchCase.php`, `CustomDocument.php`.

**Contrôleurs** — `Backend/MediAssist/app/Http/Controllers/` :
`MedicamentController.php` (catalogue du cabinet),
`MedicamentReferenceController.php` (référentiel national),
`AppointmentController.php` (`editAppointmentDetails` à la ligne 329, `showEditData` à
la ligne 634, `updateStatus` à la ligne 138),
`PatientController.php`, `AnalysisController.php`, `StockController.php`,
`SettingsController.php`, `MedecinController.php`, `StatisticsController.php`.

**Routes** — `Backend/MediAssist/routes/api.php` : bloc `medicaments` du
`MedicamentController`, bloc `medicaments` du `MedicamentReferenceController`, bloc
`appointments`.

**Migrations déterminantes** — `Backend/MediAssist/database/migrations/` :

| Fichier | Apport |
| --- | --- |
| `2025_03_23_005846_create_patients_table.php` | Table `patients`, unicité du CIN |
| `2025_03_23_005847_create_appointments_table.php` | Table `appointments`, FK patient en cascade, énumération des statuts |
| `2025_03_23_005848_create_medicaments_table.php` | Table `medicaments` d'origine |
| `2025_03_23_005850_create_appointment_medication_table.php` | Pivot d'ordonnance, posologie, PK d'origine `(ID_RV, ID_Medicament)` |
| `2025_03_23_005851_create_appointment_analysis_table.php` | Pivot `appointment_analyse` |
| `2025_03_23_173953_create_case_descriptions_table.php` | Table `case_descriptions`, FK en cascade sans UNIQUE |
| `2026_06_06_000001_add_type_to_medicaments_table.php` | `type`, `type_category`, `laboratory`, `statut`, `prix_hospitalier` |
| `2026_06_06_000002_make_price_nullable_in_medicaments_table.php` | `price` rendu facultatif |
| `2026_05_28_000001_add_is_favorite_to_medicaments_and_analyses.php` | Favoris sur médicaments et analyses |
| `2026_08_18_000001_add_ordonnance_no_to_appointment_medicament_table.php` | `ordonnance_no`, reconstruction de la clé primaire composite |
| `2026_08_18_000002_add_analyse_no_to_appointment_analyse_table.php` | `analyse_no`, même principe pour les analyses |
| `2026_08_31_000001_add_reference_link_and_dosage_preference.php` | `medicaments.ref_id`, `medicaments.brand`, `separate_dosage`, `show_reimbursement` |
| `2026_01_23_125532_create_user_settings_table.php` | Table `user_settings`, unicité de `user_id` |
| `2026_02_01_021413_create_patient_documents_table.php` | Table `patient_documents`, FK retirée |

**Référentiel national** — `scripts/med-scraper/schema.sql` (369 lignes ; schéma
`med_ref` : tables aux lignes 28 à 169, neuf vues de lecture aux lignes 176 à 369),
`scripts/med-scraper/build_db.py`,
`scripts/med-scraper/normalize.py`, `scripts/med-scraper/load_postgres.sh`,
`scripts/med-scraper/README.md`.

**Interface web** — `Frontend/lib/api.ts` (types `Patient`, `Appointment`, `Medicament`,
`RemboursementRegime`, et méthodes d'appel), `Frontend/hooks/use-medicaments.ts`,
`Frontend/lib/ordonnance-format.ts`, `Frontend/components/medicament-reference-panel.tsx`,
`Frontend/app/medicaments/page.tsx`, `Frontend/app/appointments/[id]/page.tsx`,
`Frontend/app/appointments/[id]/ordonnance/page.tsx`.

## Annexe E — Écarts et éléments non vérifiés

Ces points ont été relevés pendant l'analyse. Ils sont consignés pour que le rapport ne
présente pas comme acquis ce que le code ne garantit pas. Aucun n'a été corrigé : le
code source applicatif n'a pas été modifié.

1. **`Analysis::appointments()`** déclare la table pivot `appointment_analysis`, alors
   que la migration, le contrôleur et `Appointment::analyses()` utilisent
   `appointment_analyse`. La relation ne transmet pas non plus les clés explicites.
   Elle n'est utilisée par aucun contrôleur ; le diagramme retient le nom de la
   migration. *(`app/Models/Analysis.php:17`)*
2. **`Appointment::compteRendus()`** passe `'id'` comme clé étrangère au lieu de
   `'ID_RV'`. La relation est inopérante, et aucune route n'expose les comptes rendus.
   La table et sa clé étrangère existent néanmoins. *(`app/Models/Appointment.php:63`)*
3. **`appointments.total_fee`** est créé par migration avec une valeur par défaut de
   300 et déclaré dans le type TypeScript du client, mais il n'est ni dans
   `$fillable`, ni lu, ni écrit par aucun code PHP. `AppointmentController::updatePrice()`
   écrit `payement`. L'attribut est donc inexploité.
4. **Unicité de `case_descriptions.ID_RV`** : non contrainte en base, garantie
   uniquement par le code applicatif.
5. **Unicité du nom dans `medicaments`** : non contrainte ; le dédoublonnage est
   effectué à la lecture par `DISTINCT ON (LOWER(name))`.
6. **`patient_documents.ID_patient`** : sans clé étrangère, avec une mention explicite
   de ce retrait dans la migration.
7. **Validation incomplète d'une ligne de prescription** : ni `ID_Medicament` ni
   `custom_name` n'est obligatoire. Une ligne vide passe la validation et est ensuite
   ignorée.
8. **Effacement implicite des ordonnances** : la suppression des lignes du pivot est
   exécutée hors du test `$request->has('medicaments')`. Une requête de mise à jour qui
   ne mentionne pas les médicaments efface donc les ordonnances du rendez-vous.
9. **`components/ordonnance-editor.tsx` et `components/ordonnance-template.tsx`** ne sont
   importés par aucun module. Le premier utilise `react-router-dom` et un endpoint
   `/rendez_vouses/{id}` qui n'existe pas dans l'API. Ces fichiers sont du code mort et
   ne sont pas retenus dans l'analyse.
10. **Le rôle `doctor`** n'existe pas : l'énumération de `users.role` ne comporte que
    `admin` et `nurse`, et aucune occurrence de `'doctor'` n'a été trouvée dans le code
    PHP ou les migrations. Cette précision corrige une mention figurant dans
    [README.md](README.md).
11. **Les diagrammes ne sont pas rendus en image** dans ce livrable : aucune
    distribution PlantUML n'est installée localement, et le contenu n'a pas été envoyé à
    un serveur de rendu externe. Les fichiers `.puml` sont prêts à être rendus par
    l'extension PlantUML de l'éditeur ou par `plantuml <fichier>.puml`.
