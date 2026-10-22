> Statut : **exécuté**. Toutes les étapes ont été implémentées et vérifiées en conditions réelles (parcours MFA complet testé de bout en bout). Le détail, avec le code avant/après, se trouve dans [SECURITE-A07-MFA-TOTP.md](./SECURITE-A07-MFA-TOTP.md).

# Lot 1 — Renforcement de l'authentification (MFA/TOTP) et correctifs de configuration

## Contexte

Le rapport global (`RAPPORT-SECURITE-GLOBAL.md`) situait l'application à **≈ 83 %** de couverture OWASP Top 10, avec **A07 (Identification & Authentication) à 65 %** comme point le plus faible. L'utilisateur a demandé comment dépasser 95 %.

**Réponse établie avant ce plan : >95 % n'est pas atteignable par le code seul** — quatre catégories plafonnent faute d'infrastructure (TLS déployé, destination d'alerte, logs centralisés, protection de branche GitHub). L'utilisateur n'ayant aucune infrastructure (projet local/académique), ces éléments sont livrés **prêts à activer et documentés** dans `PREREQUIS-DEPLOIEMENT.md`.

Trois audits ont chiffré l'effort de chaque chantier restant. Décisions validées :
- **Périmètre = Lot 1** (meilleur rapport valeur/effort), sans la migration cookie `httpOnly` ni le chiffrement des fichiers.
- **Recherche patient inchangée** (sous-chaîne `ILIKE`) → CIN/CIN tuteur/téléphone restent en clair ; seul `patients.notes` est chiffré.
- **Aucune infrastructure** → configs TLS/alerting documentées, non activées.

### Trois défauts réels trouvés pendant l'audit

1. **L'interrupteur « 2FA » de l'interface ne faisait rien.** `user_settings.two_factor_enabled` était enregistré mais lu par personne — l'UI affichait un réglage de sécurité purement décoratif.
2. **Les tokens expiraient en 30 jours, par accident.** `SANCTUM_TOKEN_EXPIRATION` n'était défini nulle part, donc le défaut de 43200 minutes s'appliquait silencieusement.
3. **Le cache tournait sur la mauvaise couche.** `CACHE_DRIVER=file` est une clé morte depuis Laravel 11 (qui lit `CACHE_STORE`) : vérifié, le store actif était `database`.

## Étape 1 — MFA par TOTP

`composer require pragmarx/google2fa bacon/bacon-qr-code`. TOTP et non code par email : aucun SMTP n'existe dans le projet.

Nouveaux : migration (3 colonnes sur `users`), `app/Services/TwoFactorService.php`, `app/Http/Controllers/TwoFactorController.php` (enroll / confirm / disable / loginChallenge), limiteur `two-factor` (5/min), 4 routes.
Modifiés : `AuthController::login` (renvoie un défi au lieu d'un token), `User` (casts chiffrés + `$hidden`), `SettingsController` (branche l'interrupteur sur l'état réel).
Frontend : `components/two-factor-setup.tsx`, étape code sur la page de connexion, `auth-api.ts`, `auth-provider.tsx`.
Mobile : **obligatoire** — sans traitement du défi, un compte protégé ne pourrait plus se connecter depuis l'app.

## Étape 2 — Expiration réelle des tokens

`SANCTUM_TOKEN_EXPIRATION=720` (12 h) dans `.env`/`.env.example` + `sanctum:prune-expired` planifié.

## Étape 3 — Bug de cache et Redis

`CACHE_STORE` remplace la clé morte `CACHE_DRIVER` ; `docker-compose.yml` branche Redis (déjà présent, phpredis déjà dans l'image) pour que les limiteurs soient globaux.

## Étape 4 — Chiffrement de `patients.notes`

Retiré de la recherche `ILIKE` (seul filtre sur ce champ), cast `encrypted`, migration de données.

## Étape 5 — Chemin d'alerting

Troisième écriture vers le canal `slack` pour les événements `security.*`, court-circuitée si le webhook est absent, dans son propre `try/catch`.

## Étape 6 — Documentation de déploiement

Bloc TLS `listen 443` commenté et documenté dans `nginx/default.conf` ; nouveau `PREREQUIS-DEPLOIEMENT.md` ; mise à jour du rapport global.

## Hors périmètre

Cookie `httpOnly` (Lot 2), index chiffré CIN/téléphone (refusé — recherche conservée), chiffrement des fichiers (Lot 2), réinitialisation de mot de passe (bloquée par l'absence de SMTP), rotation de refresh token, TLS réel / logs centralisés / protection de branche (hors code).

## Vérification

Parcours MFA complet en conditions réelles, non-régression de la connexion sans 2FA, codes de récupération à usage unique, rejeu de défi bloqué, brute-force limité à 5/min, chiffrement vérifié en lecture brute SQL, recherche patient préservée, `php artisan test`, build Next.js, `tsc --noEmit`.

## Documentation

`docs/PLAN-A07-MFA-TOTP.md` (ce fichier), `docs/SECURITE-A07-MFA-TOTP.md`, `docs/PREREQUIS-DEPLOIEMENT.md`, mise à jour de `docs/RAPPORT-SECURITE-GLOBAL.md`.
