# Prérequis de déploiement — ce qui ne peut pas être fait dans le code

Ce document répond à une question précise : **comment dépasser 95 % de couverture OWASP** (voir `RAPPORT-SECURITE-GLOBAL.md`).

La réponse tient en une phrase : **le code seul plafonne autour de 91-92 %.** Quatre catégories du Top 10 dépendent d'éléments qui n'existent pas dans un dépôt Git — un domaine, un certificat, un compte externe, un réglage GitHub. Elles sont listées ici avec, pour chacune, ce qui est **déjà prêt côté code** et ce qu'il reste à fournir.

Aucun de ces points n'est un oubli : chacun a été délibérément préparé puis laissé inactif, parce qu'il ne peut pas être testé sans l'infrastructure correspondante et qu'une configuration non testée est un risque en soi.

---

## 1. TLS / HTTPS — impact A02 + A05 (le plus important)

**Ce qui est déjà prêt :**
- `nginx/default.conf` contient un bloc `listen 443 ssl` complet (TLSv1.2/1.3 uniquement, ciphers modernes, redirection HTTP→HTTPS), **commenté**, avec la liste exacte des 4 étapes de décommentage.
- `SecurityHeaders.php` émet déjà le HSTS, conditionné à `$request->isSecure()`.
- `bootstrap/app.php` configure `trustProxies(at: '*')` — sans quoi Laravel ne détecterait jamais le HTTPS derrière nginx et le HSTS ne partirait jamais.
- `config/database.php` impose `sslmode=require` sur PostgreSQL.
- `SESSION_SECURE_COOKIE` est documenté dans `.env.example`.

**Ce qu'il reste à fournir :** un nom de domaine, un certificat émis (Let's Encrypt via certbot), la publication du port 443, et le montage du volume de certificats dans le service `nginx` de `docker-compose.yml`.

> **Attention :** tant que ce point n'est pas fait, l'application transmet les identifiants et les données médicales **en clair sur le réseau**. C'est le seul point de cette liste qui soit véritablement bloquant pour une mise en production réelle — les autres sont des renforcements.

---

## 2. Protection de branche GitHub — impact A08

**Ce qui est déjà prêt :** `.github/workflows/security-audit.yml` s'exécute sur chaque *pull request* vers `main` et **échoue déjà** en cas de vulnérabilité (aucun `continue-on-error`, aucun `|| true`). Le côté code est terminé.

**Ce qu'il reste à faire** — uniquement dans l'interface GitHub (Settings → Branches → Add branch protection rule sur `main`), en exigeant ces **5 checks**, qui doivent être listés nominativement car la matrice `pip-audit` en produit trois distincts :

```
Composer audit (Laravel backend)
npm audit (Next.js frontend)
pip-audit (Backend/extraction-service)
pip-audit (Backend/patient-summary-ai)
pip-audit (Backend/whatsapp-reminder-service)
```

Cocher également « Require a pull request before merging » — sans quoi un `push` direct sur `main` contourne entièrement les checks.

---

## 3. Alerting des événements critiques — impact A09

**Ce qui est déjà prêt :** `ActivityLogger::log()` détecte les actions `security.*` et tente déjà une écriture vers le canal `slack`. Le code est **court-circuité proprement** si `LOG_SLACK_WEBHOOK_URL` est vide, et l'envoi est enveloppé dans son propre `try/catch` : un webhook injoignable ne peut ni casser l'action auditée, ni empêcher l'écriture des deux pistes d'audit réelles (base + `security.log`).

**Ce qu'il reste à fournir :** une URL de webhook entrant Slack (ou un équivalent Discord/Teams), placée dans `LOG_SLACK_WEBHOOK_URL`. Rien d'autre à coder.

**Alternative par email :** impossible en l'état — **aucune configuration SMTP n'existe** dans le projet (`config/mail.php` retombe sur le driver `log`, aucune clé `MAIL_*` nulle part). Il faudrait d'abord provisionner un service d'envoi (Resend, Postmark, SES…). C'est aussi le bloqueur de la réinitialisation de mot de passe en libre-service.

---

## 4. Centralisation des logs — impact A09

**Ce qui est déjà prêt :** double piste d'audit (table `activity_logs` + fichier `security.log` à 90 jours de rétention), sanitisation contre l'injection de logs, IP/utilisateur/horodatage sur chaque entrée.

**Ce qu'il reste à fournir :** un collecteur (Loki + Promtail, ou ELK) et un serveur pour l'héberger. **Ce point n'est volontairement pas préparé dans le dépôt** : ajouter un conteneur de collecte qui échoue à démarrer faute d'endpoint dégraderait l'environnement de développement sans rien sécuriser. À traiter le jour où une vraie infrastructure existe.

---

## 5. Avant toute mise en production — checklist courte

Indépendamment des points ci-dessus :

- [ ] `APP_DEBUG=false` et `APP_ENV=production` dans le `.env` de production.
- [ ] `APP_KEY` régénérée pour la production (**ne jamais réutiliser** la clé de développement : elle déchiffre toutes les données médicales chiffrées au repos).
- [ ] Tous les secrets régénérés : `DJANGO_AI_API_KEY`/`SERVICE_API_KEY`, `DB_PASSWORD`, identifiants Google OAuth, jeton WhatsApp.
- [ ] Comptes de démonstration supprimés (`admin@example.com`, seeders de démo).
- [ ] PostgreSQL non joignable depuis l'extérieur (uniquement depuis le conteneur backend).
- [ ] `SANCTUM_TOKEN_EXPIRATION` vérifiée (720 min = 12 h par défaut désormais).
- [ ] `CACHE_STORE=redis` en Docker, pour que les limites de fréquence soient globales.
- [ ] Sauvegardes testées **en restauration** — une sauvegarde jamais restaurée n'est pas une sauvegarde.
- [ ] Double authentification activée au moins sur les comptes administrateurs.

---

## 6. Ce qui resterait ensuite (code, mais hors du lot courant)

Pour information, les chantiers de code encore ouverts après tout ce qui précède, par ordre de valeur :

| Chantier | Gain | Effort |
|---|---|---|
| Token web en cookie `httpOnly` (mode double, mobile garde le Bearer) | A07 | ~13 fichiers web ; refactoriser d'abord 6 composants d'impression qui lisent `localStorage` en direct |
| Rotation de refresh token | A07 | Touche les deux clients + la logique de rejeu sur 401 |
| Chiffrement des documents patient sur disque | A02 | 1 paire lecture/écriture ; prévoir ~40-50 Mo de pic mémoire par fichier de 10 Mo |
| Index chiffré (HMAC déterministe ou n-grammes) pour CIN/téléphone | A02 | Écarté pour l'instant : la recherche par sous-chaîne a été conservée (décision produit) |
| Réinitialisation de mot de passe en libre-service | A07 | Bloqué par l'absence de SMTP (point 3) |
