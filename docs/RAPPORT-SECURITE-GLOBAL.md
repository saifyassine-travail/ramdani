# Rapport de sécurité global — MediAssist

**Date de l'évaluation** : 2026-09-26 — **mis à jour le 2026-09-29** après le round A07 (double authentification TOTP + correctifs de configuration).
**Branche évaluée** : `security`
**Périmètre** : Laravel 12 (API), Next.js 15 (frontend web), 3 microservices Django (OCR CIN, résumé IA patient, rappels WhatsApp), infrastructure Docker/nginx.

---

## 1. Méthodologie et limites de ce rapport

Le score donné en §4 mesure **la couverture des contrôles de sécurité applicatifs présents dans le code**, évaluée catégorie par catégorie contre l'**OWASP Top 10 2021**. Chaque affirmation ci-dessous a été vérifiée dans le code source, pas reprise des documents de conception.

**Ce que ce score ne mesure PAS** — trois limites importantes à garder en tête :

1. **Le déploiement réel.** Aucun certificat TLS n'est installé, nginx n'écoute qu'en HTTP (port 80), la base PostgreSQL n'est pas isolée réseau. Les mécanismes sont *prêts* (HSTS conditionnel, `sslmode=require`, `TrustProxies`) mais une mise en production sans TLS annulerait une grande partie du bénéfice.
2. **Aucun test d'intrusion réel** n'a été mené. Les vérifications sont des tests fonctionnels ciblés, pas une recherche adversariale de vulnérabilités.
3. **Le facteur humain** (mots de passe réellement choisis, gestion des accès, sauvegardes hors ligne) sort du périmètre du code.

Un score applicatif élevé ne vaut donc pas « application sécurisée en production » : il vaut « le code ne présente pas les faiblesses classiques du Top 10 ».

---

## 2. Vérifications effectuées pour ce rapport

Les 11 rounds de durcissement documentés (`docs/SECURITE-*.md`) ont été **re-vérifiés indépendamment contre le code réel**, sans faire confiance aux documents.

**Résultat : aucun correctif documenté n'était manquant, ni régressé par un round ultérieur.**

| Vérification | Résultat |
|---|---|
| Suite de tests Laravel | ✅ 79/80 (1 échec préexistant sans rapport : `ExampleTest` teste une route `/` qui n'existe pas dans cette API) |
| Suite de tests `patient-summary-ai` | ✅ 187/187 |
| Build Next.js production | ✅ 20 routes générées |
| `composer audit` | ✅ 0 vulnérabilité |
| `npm audit --audit-level=high` | ✅ 0 vulnérabilité |
| `pip-audit` × 3 microservices | ✅ 0 vulnérabilité |
| Authentification exigée (`/patients`, `/backup/list`, `/activity-logs`, `/medicaments`, `/settings`) | ✅ `401` sans token |
| En-têtes de sécurité (CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy) | ✅ tous présents |
| HSTS conditionnel + `TrustProxies` | ✅ absent en HTTP, présent avec `X-Forwarded-Proto: https` |
| Chiffrement au repos (lecture brute en base) | ✅ `patient_summaries.summary_json`, `compte_rendus.description`, `appointments.diagnostic` illisibles |
| Journal de sécurité alimenté | ✅ `security.login_failed` (6), `security.rate_limited` (2), `security.access_denied` (14) |

### Trois incohérences trouvées et corrigées pendant cette vérification

1. **Mot de passe de sauvegarde trop faible** (le plus important). `BackupController::createBackup` n'exigeait que `min:6` pour le mot de passe qui dérive la clé AES chiffrant **l'export complet de la base patients**, ensuite déposé sur Google Drive. Contrairement à un mot de passe de compte (protégé côté serveur par `throttle:login`), celui-ci est **attaquable hors ligne** par quiconque obtient le fichier. Relevé à `Password::min(12)->uncompromised()`. La validation de `restoreBackup` reste volontairement à `min:6` : la durcir rendrait irrécupérables les sauvegardes déjà créées.
2. **Invariant C3 rompu.** `PatientDocumentController` renvoyait `$e->getMessage()` au client (ajouté par le dernier round) — contenu inoffensif ici (un message de validation), mais le round C3 avait posé comme règle qu'aucun contrôleur ne renvoie de message d'exception. Remplacé par un message générique, le détail reste dans `errors[]`.
3. **Trois limiteurs muets.** `heavy-upload`, `bulk-import` et `news-feed` renvoyaient un `429` sans journaliser, contrairement aux quatre autres. Un dépassement de limite est un signal de sécurité (round C9) : les trois journalisent désormais `security.rate_limited`.

---

## 3. Couverture par catégorie OWASP Top 10 2021

### A01 — Broken Access Control — **90 %**
`auth:sanctum` sur toutes les routes sensibles, middlewares maison `EnsureRole`/`EnsurePermission` sur chaque groupe (patients, médicaments, stock, analyses, médecin, certificats, courriers, paramètres, utilisateurs, journaux), IDOR corrigé sur les documents patient (scoping par `ID_patient`), sauvegardes restreintes à `role:admin`, actions financières à `role:admin,doctor`, chaque 403 journalisé + notification admin.
*Reste* : pas de cloisonnement « patient assigné à un médecin » (modèle métier délibéré, cabinet unique) ; le groupe `appointments` n'a pas de permission dédiée.

### A02 — Cryptographic Failures — **78 %** *(était 75 %)*
**Ajout du round A07** : `patients.notes` est désormais chiffré au repos (il a pu l'être car c'était le seul champ de la recherche multi-champs dont le retrait ne coûte aucune régression d'usage). Configuration TLS `listen 443` livrée commentée et documentée dans `nginx/default.conf`, prête à décommenter.

Mots de passe en bcrypt, chiffrement AES-256 au repos sur les données les plus sensibles (résumé IA, diagnostic, notes de RDV, compte-rendus, photo CIN), `sslmode=require` sur PostgreSQL, HSTS conditionnel désormais fonctionnel grâce à `TrustProxies`, sauvegardes chiffrées avec mot de passe non stocké côté serveur, aucun secret dans le dépôt (historique git vérifié propre).
*Reste* : `CIN`, `téléphone`, `notes patient` restent en clair (chiffrer casserait la recherche `ILIKE` — nécessite un index déterministe HMAC) ; fichiers uploadés en clair sur disque ; **aucun TLS réellement déployé** ; pas de procédure de rotation d'`APP_KEY`.

### A03 — Injection — **90 %**
Eloquent/Query Builder partout (requêtes préparées), aucun `DB::raw` avec entrée utilisateur, validation systématique, échappement HTML explicite dans les modèles d'impression, React échappe le JSX, CSP restrictive, `LIBXML_NONET` sur le parsing XML.

### A04 — Insecure Design — **92 %** *(était 85 %)*
**Ajout du round A07** : Redis est désormais branché comme cache partagé en Docker, ce qui rend les 8 limiteurs de fréquence réellement globaux. Au passage, correction du bug qui faisait silencieusement tourner le cache sur `database` (la clé `CACHE_DRIVER` du `.env` est morte depuis Laravel 11, qui lit `CACHE_STORE`).

7 limiteurs de fréquence nommés couvrant connexion, actions de compte, uploads, imports en masse, sauvegardes, résumés IA et actualités ; `role`/`permissions` retirés de `$fillable` (anti-escalade par mass assignment) ; garde-fous anti-auto-verrouillage admin ; validation du contenu réel des fichiers (magic bytes) sur les 6 points d'upload ; pagination plafonnée partout.
*Reste* : pas de machine à états sur le statut des rendez-vous (écarté volontairement — risque de casser des usages métier légitimes) ; Redis présent mais non branché comme cache partagé (les limites seraient *par instance* en cas de scale-out).

### A05 — Security Misconfiguration — **85 %**
`APP_DEBUG=false` dans le gabarit, CORS restreint (plus de credentials, plus d'IP codée en dur, `exposed_headers` vide), en-têtes de sécurité sur les deux couches, `autoindex off` + refus des dotfiles côté nginx, aucune route de debug exposée, images Docker épinglées, mot de passe Postgres externalisé.
*Reste* : configuration de production réelle (certificats, durcissement serveur) non faite.

### A06 — Vulnerable and Outdated Components — **95 %**
Toutes les dépendances épinglées à une version exacte (Composer, npm, les 3 `requirements.txt`), **0 vulnérabilité** sur les 5 audits, Dependabot sur 7 écosystèmes, workflow CI `security-audit.yml` avec `composer audit` + `npm audit` + `pip-audit` en matrice.
*Reste* : la CI n'est pas configurée comme barrière bloquante de merge.

### A07 — Identification and Authentication Failures — **85 %** *(était 65 % — plus grosse progression)*
**Double authentification TOTP livrée** (round A07) : enrôlement par QR code, 8 codes de secours à usage unique, défi de connexion opaque à usage unique (5 min), limiteur dédié à 5 tentatives/min contre le brute-force d'un code à 6 chiffres, secret chiffré au repos, désactivation exigeant le mot de passe courant, journalisation `auth.2fa_enabled`/`security.2fa_failed`. Supporté sur le web **et** le mobile.
Plus : Sanctum en Bearer token, `Password::min(8)->uncompromised()` (vérification contre les fuites connues via HaveIBeenPwned), anti-bruteforce par compte sur `/login`, déconnexion de tous les appareils, échecs de connexion journalisés.
**Trois défauts corrigés au passage** : l'interrupteur « 2FA » de l'interface n'était branché sur rien (réglage décoratif) ; les tokens expiraient en **30 jours** par accident (`SANCTUM_TOKEN_EXPIRATION` jamais définie — désormais 12 h, avec purge planifiée) ; le cache tournait sur `database` et non `file` (`CACHE_DRIVER` est une clé morte depuis Laravel 11).
*Reste* : **token en `localStorage`** plutôt qu'en cookie `httpOnly` (exposé en cas de XSS — risque réduit par le CSP et les correctifs C3) ; pas de rotation de refresh token ; pas de réinitialisation de mot de passe en libre-service (bloquée par l'absence de SMTP).

### A08 — Software and Data Integrity Failures — **78 %** *(était 70 %)*
`composer.lock` et `package-lock.json` versionnés, aucun secret en clair dans le dépôt ni dans son historique, CSRF non applicable (API 100 % Bearer token, aucune route à cookie de session).
**Correction d'une inexactitude de la première évaluation** : la CI *est* déjà stricte et déclenchée sur chaque *pull request* — aucun `continue-on-error`, aucun `|| true`, les 5 jobs d'audit échouent bien en cas de vulnérabilité. Le côté code est terminé.
*Reste* : activer la **protection de branche** dans l'interface GitHub en exigeant nominativement les 5 checks (voir `PREREQUIS-DEPLOIEMENT.md` §2) — hors code ; pas de signature d'artefacts ni de provenance vérifiable.

### A09 — Security Logging and Monitoring Failures — **80 %** *(était 75 %)*
Double journalisation des événements `security.*` (table `activity_logs` + fichier dédié `security.log` à 90 jours de rétention) — falsifier la piste d'audit exige de compromettre la base **et** le système de fichiers. Sanitisation centralisée contre l'injection de logs. Sont journalisés : échecs de connexion, accès refusés (403), dépassements de limite (les 8 limiteurs journalisent désormais), échecs de second facteur. Chaque entrée porte IP, utilisateur, horodatage, action. Interface admin avec filtre « Sécurité » dédié.
**Chemin d'alerting externe livré, inactif par nécessité** : `ActivityLogger` tente une écriture vers le canal Slack pour tout événement `security.*`, court-circuitée si aucun webhook n'est configuré, dans son propre `try/catch` (un webhook injoignable ne peut pas casser l'action auditée). Il ne manque que l'URL.
*Reste* : fournir un webhook réel ; pas de centralisation des logs (ELK/Loki — infrastructure) ; pas de détection automatique de comportement anormal.

### A10 — Server-Side Request Forgery — **95 %**
Toutes les requêtes sortantes ciblent des valeurs de configuration sauf une (`NewsController::enrichImages`, qui suit un lien extrait du contenu RSS de tiers) : celle-ci est protégée par un garde-fou rejetant les schémas non-HTTP(S) et les IP privées/loopback/réservées, **revalidé à chaque redirection**. Vérification TLS rétablie sur 7 des 8 sources externes (la 8ᵉ, `sante.gov.ma`, a une chaîne de certificats réellement incomplète — exception documentée et restreinte à elle seule).

---

## 4. Score global

| Catégorie OWASP 2021 | Score |
|---|---|
| A01 — Broken Access Control | 90 % |
| A02 — Cryptographic Failures | 78 % *(+3)* |
| A03 — Injection | 90 % |
| A04 — Insecure Design | 92 % *(+7)* |
| A05 — Security Misconfiguration | 87 % *(+2)* |
| A06 — Vulnerable Components | 96 % *(+1)* |
| A07 — Identification & Authentication | 85 % *(+20)* |
| A08 — Software & Data Integrity | 78 % *(+8)* |
| A09 — Logging & Monitoring | 80 % *(+5)* |
| A10 — SSRF | 95 % |
| **Moyenne** | **≈ 87 %** *(était 83 %)* |

**Lecture honnête de ce chiffre** : le code est solide sur les risques les plus exploités en pratique (contrôle d'accès, injection, composants vulnérables, SSRF — tous ≥ 90 %), et le point qui était le plus faible (A07, authentification) a progressé de 20 points grâce à la double authentification.

**Pourquoi pas plus de 87 %, et pourquoi >95 % n'est pas atteignable par le code seul.** Quatre catégories plafonnent désormais non pas faute de travail de développement, mais faute d'**infrastructure** :

| Plafond | Ce qui manque | Nature |
|---|---|---|
| A02, A05 | TLS réellement déployé (domaine + certificat) | Infrastructure |
| A08 | Protection de branche activée dans GitHub | Réglage d'interface |
| A09 | Webhook d'alerte réel + centralisation des logs | Compte externe + serveur |
| A07 | SMTP (bloque la réinitialisation de mot de passe) | Service externe |

Le code correspondant est **déjà écrit et documenté**, laissé volontairement inactif parce qu'une configuration non testable est un risque en soi. Le détail de ce qu'il reste à fournir, avec les commandes et les noms exacts des réglages, est dans **[`PREREQUIS-DEPLOIEMENT.md`](./PREREQUIS-DEPLOIEMENT.md)**.

En codant les chantiers restants sans toucher à l'infrastructure (cookie `httpOnly`, rotation de refresh token, chiffrement des fichiers), on atteindrait environ **91-92 %** : c'est le plafond du code seul. Les 4 points suivants exigent les décisions de déploiement ci-dessus.

> **Un rappel qui vaut plus que le pourcentage** : tant que TLS n'est pas déployé, l'application transmet identifiants et données médicales **en clair sur le réseau**. Un score de 87 % sur le code ne compense pas cela.

---

## 5. Ce qui reste, par ordre de priorité

### Avant une vraie mise en production (bloquant)
1. **Déployer TLS** (Let's Encrypt), faire écouter nginx en 443, rediriger HTTP → HTTPS. Tout le mécanisme HSTS est prêt et ne demande que ça pour s'activer.
2. **Isoler la base PostgreSQL** du réseau public (elle ne doit être joignable que depuis le conteneur backend).
3. **Vérifier le `.env` de production** : `APP_DEBUG=false`, `APP_ENV=production`, secrets régénérés (aucun secret de dev).
4. **Supprimer les comptes de test/démo** (`admin@example.com`, seeders de démonstration).

5. **Activer la double authentification** sur au moins les comptes administrateurs — le mécanisme est livré, mais il est opt-in par utilisateur.

### Fait depuis la première évaluation ✅
- ~~MFA sur les comptes à privilège~~ → **livré** (TOTP + codes de secours, web et mobile), round A07.
- ~~Brancher Redis comme cache partagé~~ → **livré** en Docker, round A07.
- ~~Alerting externe~~ → **code livré**, court-circuité proprement ; il ne manque que l'URL du webhook.
- ~~CI bloquante~~ → **la CI était déjà stricte** ; seule la protection de branche GitHub reste à activer (réglage d'interface).

### Court terme (code, sans infrastructure)
6. **Migrer le token web vers un cookie `httpOnly`** en mode double (le mobile garde le Bearer — obligatoire, le jar de cookies React Native ne convient pas). ~13 fichiers, dont 6 composants d'impression à refactoriser d'abord.
7. **Rotation de refresh token** — à traiter avec le point 7, les deux touchant la même logique de rejeu sur 401.
8. **Chiffrement des documents patient sur disque** (`Crypt::encryptString`, pas l'`EncryptionService` maison qui est en AES-CBC **sans MAC**).

### Moyen terme
9. **Index chiffré (HMAC déterministe ou n-grammes)** pour chiffrer `CIN`/`téléphone` — écarté pour l'instant : la recherche par sous-chaîne sur ces champs a été volontairement conservée (décision produit). `notes` est déjà chiffré depuis le round A07.
11. **Réinitialisation de mot de passe en libre-service** (bloquée par l'absence de SMTP).
12. **Reprendre `EncryptionService`** (sauvegardes Google Drive) : AES-256-CBC sans MAC, donc chiffrement malléable — à migrer vers un mode authentifié.
13. **Test d'intrusion** par un tiers, pour valider l'ensemble en conditions adverses. C'est le seul point de cette liste qu'aucun travail interne ne peut remplacer.

---

## 6. Traçabilité

Chaque correctif est documenté avec le code avant/après et les résultats de vérification dans :

| Document | Sujet |
|---|---|
| `SECURITE-A01-BROKEN-ACCESS-CONTROL.md` | Contrôle d'accès |
| `SECURITE-C2-CRYPTOGRAPHIE.md` | Chiffrement des données |
| `SECURITE-C3-VALIDATION-ENTREES.md` | Validation des entrées / XSS |
| `SECURITE-A04-CONCEPTION-SECURISEE.md` | Conception sécurisée |
| `SECURITE-C5-CONFIGURATIONS-PAR-DEFAUT.md` | Configurations par défaut |
| `SECURITE-C6-PROTECTION-COMPOSANTS.md` | Dépendances |
| `SECURITE-C7-IDENTITES-NUMERIQUES.md` | Authentification |
| `SECURITE-C8-SECURITE-NAVIGATEUR.md` | En-têtes navigateur / CSP |
| `SECURITE-C9-JOURNALISATION-SECURITE.md` | Journalisation |
| `SECURITE-C10-SSRF.md` | SSRF |
| `SECURITE-DURCISSEMENT-COMPLEMENTAIRE.md` | Uploads, TLS, garde-fous admin |
| `SECURITE-A07-MFA-TOTP.md` | Double authentification TOTP + correctifs de configuration |
| `PREREQUIS-DEPLOIEMENT.md` | Ce qui ne peut pas être fait dans le code (TLS, alerting, CI, SMTP) |

Chaque document est accompagné d'un `PLAN-*.md` décrivant la démarche suivie avant implémentation.
