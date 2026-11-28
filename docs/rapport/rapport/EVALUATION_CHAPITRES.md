# Évaluation des six chapitres après réorganisation

Date : 4 novembre 2026. Cette évaluation porte sur le texte du rapport initial, déplacé sans correction. Les rubriques vides sont des emplacements structurels. Les constats techniques sont comparés à `../PROJECT_DOCUMENTATION.md` et, pour les écarts les plus sensibles, aux fichiers du code cités ci-dessous. La compilation LaTeX ne valide aucun comportement métier.

## Chapitre 1 — Présentation générale du projet MediAssist

| Critère | Constat |
|---|---|
| Sections présentes | 1.1 (méthode de preuve), 1.2 (objectifs et solution), 1.3 (seulement un emplacement pour l'organisme), 1.4 (contexte et problématique), 1.7 (rôles et périmètre), 1.8 (périmètre et introduction des modules). Sources : `chapitres/01_cadre_general.tex`, `chapitres/05_modules_fonctionnels.tex`. |
| Sections manquantes | 1.5 Solution proposée, 1.6 Planification/Gantt, 1.9 Conclusion. La solution est évoquée dans 1.2, sans bloc autonome. |
| Contenu exploitable | Problématique explicitement présentée comme une déduction, objectifs observables, rôles, limites du périmètre et méthode de preuve. |
| Explications insuffisantes | L'organisme d'accueil et le cadre réel du stage restent à confirmer ; 1.3 ne présente pas véritablement MediAssist ; 1.8 ne synthétise pas les fonctions du chapitre 4. La problématique doit être rapprochée du sujet officiel. |
| Répétitions | Objectifs et modules sont aussi décrits dans les chapitres 2 et 4 ; occurrences conservées. |
| Figures ou captures | Aucun Gantt n'existe dans le rapport initial. Aucun calendrier de projet vérifiable n'est fourni. |
| Incohérences | La description initiale des permissions « seulement dans l'interface » ne reflète pas toutes les routes actuelles, dont certaines utilisent `permission:*` côté serveur (`Backend/MediAssist/routes/api.php`). L'absence d'isolation par cabinet reste signalée dans `PROJECT_DOCUMENTATION.md`, § 1.3. |
| Vérifications dans le code | Confirmer la matrice réelle des accès par route dans `Backend/MediAssist/routes/api.php` et les middlewares `EnsureRole.php`/`EnsurePermission.php`. Vérifier la frontière des modules encore en développement avant toute affirmation de réalisation. |
| Recommandations ultérieures | Valider organisme, période, sujet officiel, objectifs historiques et contributions personnelles avec l'étudiant ; obtenir un vrai planning avant d'ajouter un Gantt. |

**Répartition des preuves.** Le rapport initial contient les objectifs et le périmètre. La documentation technique détaille les permissions serveur et les limites du modèle multi-cabinet. Ni le rapport ni la documentation ne fournissent un Gantt ou l'historique confirmé des besoins. Toute attribution personnelle ou date de réalisation requiert la confirmation de l'étudiant.

## Chapitre 2 — Conception et modélisation

| Critère | Constat |
|---|---|
| Sections présentes | 2.1 (note d'origine des besoins), 2.2, 2.3, 2.5 (table des acteurs et diagramme global TikZ), 2.8 (quatre séquences). Sources : `chapitres/02_analyse_des_besoins.tex`, `chapitres/12_diagrammes_de_sequence.tex`. |
| Sections manquantes | 2.4 Architecture fonctionnelle, 2.6 cas d'utilisation détaillés, 2.7 diagramme de classes global, 2.9 Conclusion. Le diagramme entité-relation existant a été classé en 3.6 : il ne remplace pas un diagramme de classes. |
| Contenu exploitable | Tableaux BF/BNF, acteurs et cas globaux, séquences de connexion, consultation, résumé et rappel. |
| Explications insuffisantes | Les besoins sont reconstitués depuis le code, sans cahier des charges initial. Les cas détaillés ne sont pas distingués. La séquence « Connexion » n'inclut pas le défi MFA ; celle de création d'un patient manque. |
| Répétitions | Acteurs, rôles et protections sont repris aux chapitres 1 et 5. La séquence de résumé recoupe les descriptions techniques et fonctionnelles. |
| Figures ou captures | Diagramme global et quatre séquences présents ; diagramme de classes, cas détaillés et séquences MFA/création de patient absents. Aucun de ces diagrammes manquants n'a été inventé. |
| Incohérences | Les tableaux de besoins et la séquence de connexion évoquent une protection surtout par l'interface et l'absence de MFA, alors que `PROJECT_DOCUMENTATION.md`, §§ 2 et 8, documente des permissions serveur et TOTP. La séquence IA ancienne décrit un flux non conforme au pipeline actuel décrit au § 5.16. |
| Vérifications dans le code | Confronter les acteurs et permissions à `Backend/MediAssist/routes/api.php`; les séquences à `AuthController.php`, `TwoFactorController.php`, `PatientController.php`, `PatientSummaryController.php` et aux services Django. |
| Recommandations ultérieures | Revoir les diagrammes après validation du flux réel ; distinguer explicitement le diagramme de classes du schéma relationnel ; faire confirmer les besoins historiques. |

**Répartition des preuves.** Le rapport initial fournit besoins et diagrammes ci-dessus. La documentation technique décrit le parcours MFA et un pipeline IA différent. Aucun diagramme de classes complet ni cas d'utilisation détaillés validés n'est présent dans les deux sources. Une séquence dessinée n'atteste pas qu'un parcours a été testé.

## Chapitre 3 — Outils, technologies et méthodologie

| Critère | Constat |
|---|---|
| Sections présentes | 3.1 (préambule limité), 3.2, 3.3, 3.4, 3.6 (modèle de données et diagramme entité-relation), 3.7 (installation, Docker et CI), 3.8 (choix et justifications), 3.9 (architecture des API et intégration). Sources : anciens chapitres 03, 04, 06, 07, 09, 11 et 13. |
| Sections manquantes | 3.5 Intelligence artificielle, 3.10 performance et maintenabilité, 3.11 Conclusion. Le tableau de 3.2 inventorie des technologies ; 3.8 ne contient pas d'étude comparative mesurée. |
| Contenu exploitable | Schéma d'architecture, tableau des couches, organisation Laravel, intégration HTTP/JSON, schéma relationnel, procédures Docker et tableau des choix. |
| Explications insuffisantes | La méthodologie de développement et les critères de comparaison ne sont pas établis. Aucun chiffre de performance ni essai de charge n'est fourni. L'inventaire des dépendances et des migrations peut avoir changé. |
| Répétitions | Architecture générale, services Python et flux API reviennent dans les chapitres 2 et 4 ; le tableau de choix reprend les technologies déjà listées. |
| Figures ou captures | Schéma d'architecture et diagramme entité-relation présents. Pas de figure spécifique à la méthodologie, sans preuve qu'elle serait nécessaire. |
| Incohérences | Le texte initial indique qu'aucun workflow CI n'existe, tandis que `PROJECT_DOCUMENTATION.md`, § 10.3, décrit `.github/workflows/security-audit.yml`. La procédure d'installation initiale doit être revue au regard des variables et services actuels (§ 10.4). |
| Vérifications dans le code | `docker-compose.yml`, `.github/workflows/security-audit.yml`, `Backend/MediAssist/routes/api.php`, migrations, configurations Django, `Frontend/package.json` et `Frontend/next.config.mjs`. |
| Recommandations ultérieures | Documenter la méthodologie réellement suivie ; comparer les technologies selon des critères explicités ; mesurer performance et maintenabilité seulement avec des données vérifiables. |

**Répartition des preuves.** Le rapport initial inventorie la pile et les choix proposés. La documentation technique donne des détails actualisés sur la CI, les services et les prérequis. Ni l'un ni l'autre ne prouve des gains de performance ou une comparaison expérimentale des technologies. Les motivations historiques des choix restent à confirmer.

## Chapitre 4 — Réalisation et résultats

| Critère | Constat |
|---|---|
| Sections présentes | 4.1 à 4.14 possèdent des blocs repris : écrans, profils, statistiques, patients, rendez-vous, consultations, documents, stocks, messagerie, IA, rappels, administration et contrôles déclarés. Sources : anciens chapitres 05, 09, 10 et 11. |
| Sections manquantes | 4.15 Conclusion. Plusieurs rubriques présentes n'ont qu'un texte descriptif, sans preuve fonctionnelle dédiée. |
| Contenu exploitable | Descriptions de modules et parcours d'interface, tableau des contrôles déclarés, 31 appels `\capture` avec légendes et labels. |
| Explications insuffisantes | 4.11 et 4.12 n'ont pas de capture de résultat réel dans le dossier. 4.14 mêle résultats, finances, actualités et tests ; la validation reste partielle. Aucun indicateur clinique ou résultat de qualité IA n'est mesuré. |
| Répétitions | Chaque module décrit fonctionnellement est souvent repris dans une légende/capture ; toutes les occurrences sont conservées. |
| Figures ou captures | Les 31 fichiers de `captures/` manquent dans ce dossier ; le PDF affiche donc 31 cadres de remplacement. Il ne faut pas présenter ces cadres comme des captures de l'application. Le rapport initial indique que 91 captures ont été prises, mais elles ne sont pas fournies ici. |
| Incohérences | Le texte initial affirme que le résumé n'est pas conservé ni mis en cache ; `PROJECT_DOCUMENTATION.md`, § 5.16, décrit une persistance et une réutilisation. Le rapport indique « aucun test automatisé », tandis que § 10.1 de la documentation inventorie des tests ciblés. |
| Vérifications dans le code | `Backend/MediAssist/app/Services/PatientSummary/`, `Backend/patient-summary-ai/summary/`, `Backend/whatsapp-reminder-service/reminders/`, `Frontend/app/`, seeders et tests. La présence de code ne prouve pas l'exécution des parcours. |
| Recommandations ultérieures | Récupérer et dater les captures authentiques, rapprocher les écrans du code actuel, distinguer exécution locale, tests automatisés et déclarations de fonctionnement de bout en bout. |

**Répartition des preuves.** Le rapport initial contient les descriptions et les appels aux captures. La documentation technique décrit la persistance IA, des tests ciblés et davantage de limites. Les images et une validation clinique mesurée sont absentes des deux sources disponibles. Le fonctionnement WhatsApp/LLM de bout en bout est une confirmation rapportée de l'étudiant, pas un nouvel essai réalisé pendant cette migration.

## Chapitre 5 — Comprehensive Security Implementation

| Critère | Constat |
|---|---|
| Sections présentes | 5.1, 5.3, 5.5, 5.6, 5.7, 5.8 et 5.15 reprennent l'ancien chapitre sécurité. Source : `chapitres/08_securite_applicative.tex`. |
| Sections manquantes | 5.2, 5.4 MFA/TOTP, 5.9 OWASP, 5.10 sécurité IA, 5.11 dépendances, 5.12 journalisation, 5.13 ISO/IEC 27001, 5.14 tests de sécurité, 5.16 Conclusion. |
| Contenu exploitable | Ancien état des lieux de l'authentification, contrôle d'accès, validation, chiffrement, HTTP et constats prioritaires, utile comme historique documentaire seulement. |
| Explications insuffisantes | Aucun modèle de menace, couverture de test ou preuve de conformité. Les mécanismes de sécurité sont peu reliés aux risques et aux preuves. |
| Répétitions | Limites de sécurité reprises aux chapitres 1, 2, 4 et 6 ; répétitions maintenues. |
| Figures ou captures | Aucun schéma spécifique de sécurité ni résultat de test joint ; un diagramme doit être fondé sur la configuration réelle avant rédaction. |
| Incohérences | L'ancien texte affirme absence de MFA, jetons sans expiration, routes métier publiques, données cliniques non chiffrées et absence de WAF. Le code actuel déclare TOTP (`TwoFactorController.php`), expiration Sanctum de 43 200 minutes (`config/sanctum.php`), plusieurs routes `auth:sanctum`/`permission:*` (`routes/api.php`), des casts chiffrés (modèles `Patient`, `Appointment`, `CompteRendu`, `PatientSummary`, `User`) et ModSecurity en `DetectionOnly` (`docker-compose.yml`). Ce sont des contradictions documentaires ; aucune protection globale n'est présumée. |
| Vérifications dans le code | Revoir route par route les permissions, quotas, MFA, stockage des données, en-têtes et WAF. Vérifier les limites signalées dans `PROJECT_DOCUMENTATION.md`, § 8, notamment accès non uniformes, OAuth Drive, restauration et transport HTTP. |
| Recommandations ultérieures | Réévaluer le chapitre entier sur le code actuel ; séparer mécanismes déclarés, couverture effective et résultats de tests ; ne revendiquer ni certification ISO ni conformité OWASP sans évaluation correspondante. |

**Répartition des preuves.** Le rapport initial décrit surtout un ancien état de sécurité. La documentation technique et les fichiers cités documentent les évolutions, sans démontrer leur efficacité en production. Une analyse ISO/IEC 27001 et des tests de sécurité exécutés sont absents des deux sources. Les résultats d'audit et la configuration réellement déployée demandent une validation externe au texte.

## Chapitre 6 — Conclusion générale et perspectives

| Critère | Constat |
|---|---|
| Sections présentes | 6.7 limites, 6.8 perspectives et 6.9 conclusion initiale. Sources : `chapitres/11_tests_et_deploiement.tex`, `chapitres/13_choix_limites_perspectives.tex`, `parties/conclusion_generale.tex`. |
| Sections manquantes | 6.1 à 6.6 sont vides : introduction, synthèse, résultats, apports, difficultés et compétences. La conclusion initiale contient une synthèse, mais elle reste intacte en 6.9. |
| Contenu exploitable | Registre des limites, pistes futures et conclusion existante. |
| Explications insuffisantes | Les apports personnels, difficultés vécues et compétences acquises ne peuvent pas être déduits du dépôt. Les perspectives telles que « ajouter MFA » ou « ajouter expiration » semblent déjà dépassées. |
| Répétitions | Limites de sécurité du chapitre 5 reprises dans le registre et la conclusion ; occurrences conservées. |
| Figures ou captures | Aucune figure exigée par le contenu existant ; aucun résultat chiffré ne permet de construire un graphique honnête. |
| Incohérences | La conclusion et les perspectives décrivent l'ancien état de l'API, des sessions et des tests, en conflit avec `PROJECT_DOCUMENTATION.md`, §§ 8 et 10. La phrase d'organisation de l'introduction générale cite encore treize anciens chapitres : elle a été conservée conformément à la règle de non-réécriture. |
| Vérifications dans le code | Contrôler les limites encore ouvertes avec `Backend/MediAssist/routes/api.php`, `config/sanctum.php`, les suites de tests et `docker-compose.yml` avant toute synthèse finale. |
| Recommandations ultérieures | Demander à l'étudiant ses contributions, difficultés et compétences réelles ; réviser ensuite la synthèse et les perspectives avec des preuves datées. |

**Répartition des preuves.** Le rapport initial fournit limites et perspectives historiques. La documentation technique actualise certains faits mais ne donne aucun vécu personnel. Apports, difficultés et compétences sont absents des deux sources. Aucun résultat personnel ou expérimental ne doit être inventé.

## Priorités documentaires après cette phase

1. Récupérer les 31 images référencées et vérifier leur concordance avec la version documentée.
2. Réconcilier les chapitres 2, 4, 5 et 6 avec le code actuel, particulièrement MFA, permissions, chiffrement, IA, tests et CI.
3. Confirmer auprès de l'étudiant le contexte du stage, le planning, les contributions personnelles et les validations réellement effectuées.
4. Réviser ensuite les chapitres un par un, sur autorisation distincte ; aucun texte du rapport n'a été corrigé dans cette migration.
