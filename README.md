# SurfWatch — Surfrider (Nuit de l'Info 2026)

Plateforme citoyenne de suivi de la qualité de l'eau des spots de surf, enrichie d'un système de **jetons 100 % fictifs** utilisables dans le **Casino de la vague** et gagnables via le **Labyrinthe des portes**.

> **Site en ligne (production) :** https://malococsis-backend.vercel.app

---

## Pages principales

| Page | URL | Rôle |
| --- | --- | --- |
| Accueil | https://malococsis-backend.vercel.app/ | Présentation, vue d'ensemble et accès rapide |
| Spots & météo | https://malococsis-backend.vercel.app/spots.html | État des spots de surf et conditions en direct |
| Déclarer une session | https://malococsis-backend.vercel.app/session-new.html | Signalement qualité de l'eau / pollution / symptômes |
| Mes sessions | https://malococsis-backend.vercel.app/sessions.html | Historique des sessions déclarées |
| Casino de la vague | https://malococsis-backend.vercel.app/games.html | 7 mini-jeux, paris sur l'eau, Ranked, sons et coach |
| Le labyrinthe des portes | https://malococsis-backend.vercel.app/labyrinthe.html | Mini-jeu 2D (4 modes) rapportant des jetons |
| Classement Ranked | https://malococsis-backend.vercel.app/ranked.html | Paliers et points Ranked du casino |
| Mon compte / RGPD | https://malococsis-backend.vercel.app/account.html | Export JSON et suppression de compte |
| Administration | https://malococsis-backend.vercel.app/admin.html | Outils réservés au rôle `admin` |
| Documentation API | https://malococsis-backend.vercel.app/docs | Interface Swagger / OpenAPI (`/openapi.json`) |
| Santé backend | https://malococsis-backend.vercel.app/api/health | État API, base SQLite et Sentry |

---

## Comment fonctionne le site

### 1. Suivi citoyen Surfrider & comptes
- **Inscription / Connexion** (`/register.html`, `/login.html`) : authentification par cookie de session `HttpOnly` protégée par un captcha visuel maison (`Backend/captcha.js`).
- **Spots & conditions surf** (`/spots.html`, `GET /api/conditions`) : consultation de la qualité d'eau par plage et conditions météo/houle.
- **Déclaration de sessions** (`/session-new.html`) : les surfeurs notent la qualité de l'eau, signalent d'éventuelles pollutions ou symptômes et gagnent des jetons virtuels.
- **RGPD** (`/account.html`, `/privacy.html`) : export complet des données personnelles (`GET /api/me/export`) et suppression définitive du compte (`DELETE /api/me`).

### 2. Jetons virtuels (jeu 100 % fictif)
- Aucun argent réel n'est en jeu : les jetons sont uniquement virtuels.
- **Sources de jetons** :
  - Bonus de bienvenue (`100` jetons à l'inscription).
  - Déclarations de sessions de surf.
  - **Le labyrinthe des portes** : `1` jeton pour `25` points (plafonné à `40` jetons par partie et `120` jetons par jour).

### 3. Casino de la vague (`/games.html`)
Toutes les parties sont tirées et réglées côté serveur (SQLite + transactions atomiques). La page intègre un **moteur sonore Web Audio** (`public/js/casino-sfx.js`, activable/coupable via le bouton **Son activé / Son coupé** en haut de page) et un classement **Ranked** (`Cuivre → Bronze → Argent → Gold → Émeraude → Champion`) :

- **Machine à sous** (`Backend/slot.js`, `public/js/games.js`) : rouleaux océan, combos progressifs (`×1 → ×5`), mode `Auto`, jackpot jusqu'à `×100`.
- **Pachinko des marées** (`Backend/pachinko.js`, `public/js/pachinko.js`) : plateau 12 rangées, jusqu'à 100 billes par lâcher, multiplicateurs jusqu'à `×33`.
- **Blackjack du lagon** (`Backend/blackjack.js`, `public/js/blackjack.js`) : règles classiques, Blackjack payé `3 pour 2`, tirer / rester / doubler.
- **La grosse vague** (`Backend/crash.js`, `public/js/wave.js`) : jeu type *Crash*, encaissez avant que la vague ne retombe.
- **La traversée de la tortue** (`Backend/crossing.js`, `public/js/turtle.js`) : 10 couloirs à traverser en évitant les jet-skis, jusqu'à `×17`.
- **La course des canards** (`Backend/duckrace.js`, `public/js/ducks.js`) : pariez sur l'un des 6 canards (`×5,7`).
- **La pyramide des palourdes** (`Backend/clams.js`, `public/js/clams.js`) : pyramide de 5 étages (`5 → 4 → 3 → 2 → 1` palourde dorée), **1 bombe par étage**, encaissement à tout moment ou `×20` au sommet (`1 chance sur 2`).
- **Paris sur la qualité de l'eau** (`Backend/bets.js`) : pronostics `Propre` / `Polluée` résolus automatiquement après les 3 prochaines déclarations sur le spot (`×2`).
- **« Le coach de la vague »** (`public/js/coach.js`) : analyse les parties côté navigateur (régression logistique) et affiche une bulle parodique pleine de proverbes douteux et de smileys qui poussent à rejouer.

### 4. Le labyrinthe des portes (`/labyrinthe.html`)
Mini-jeu d'exploration 2D sur Canvas (`public/js/labyrinthe.js` + `public/js/maze.js`) avec brouillard de guerre, portes dont l'effet change à chaque phase, combos secrets, murs fissurés destructibles au tir (`Espace`), nappes de pétrole mobiles, effets sonores Web Audio complets et classements serveur (`/api/maze/leaderboard`) :

- **Classique (`×1`)** : `150 s`, `18` portes, `3` pollueurs, toucher un mur réinitialise le labyrinthe.
- **Turbo (`×1,5`)** : `75 s`, palmes dès le départ, murs bloquants sans reset.
- **Abysses (`×1,8`)** : `135 s`, vision réduite, `5` pollueurs plus rapides, murs bloquants.
- **Chaos total (`×2`)** : `110 s`, phases toutes les `10 s`, `26` portes, tir perçant dès le départ, mur = reset.

---

## Architecture du dépôt

```text
.
├── public/                 # Front-end statique (HTML, CSS, JS, assets)
├── Backend/                # API Node.js (ESM, http natif) + SQLite (better-sqlite3)
│   ├── db/                 # Schéma SQL, initialisation, seed et tests SQLite
│   ├── services/           # Conditions surf/météo externes
│   └── *.test.js           # 16 suites de tests automatisés
├── api/                    # Point d'entrée serverless Vercel + sync Blob / Upstash Redis
├── docker/                 # Configuration Nginx (reverse proxy /api -> backend)
├── monitoring/             # Configuration Prometheus & dashboards Grafana
├── docker-compose.yml      # Stack locale complète (front, backend, prometheus, grafana)
├── package.json            # Scripts racine (start, test, db:init, db:seed, bench)
└── vercel.json             # Routage et headers de cache Vercel
```

---

## Lancer le projet localement

### Prérequis
- **Node.js** `>= 20` (image Docker officielle sur `node:24`) et **npm**
- *(Optionnel)* **Docker** et **Docker Compose**

---

### Option 1 — Docker Compose (stack complète en une commande)

Lance le front Nginx (`:8000`), le backend Node.js (`:3000`), Prometheus (`:9090`) et Grafana (`:3001`) :

```bash
git clone https://github.com/Fassella/Malococsis-et-D-boitemendum-nix.git
cd Malococsis-et-D-boitemendum-nix
docker compose up --build
```

Accès locaux :
- **Site web** : http://localhost:8000
- **API & Swagger** : http://localhost:3000/docs
- **Prometheus** : http://localhost:9090
- **Grafana** : http://localhost:3001 *(identifiants : `admin` / `admin`)*

---

### Option 2 — Node.js en local (sans Docker)

1. **Cloner et installer les dépendances** :
   ```bash
   git clone https://github.com/Fassella/Malococsis-et-D-boitemendum-nix.git
   cd Malococsis-et-D-boitemendum-nix
   npm install
   npm --prefix Backend install
   ```

2. **Initialiser et remplir la base SQLite** :
   ```bash
   npm run db:init
   npm run db:seed
   ```

3. **Démarrer le backend** (écoute par défaut sur `http://localhost:3000`) :
   ```bash
   npm start
   ```

4. **Servir le front (`public/`)** :
   - **Avec Vercel CLI (recommandé — front + `/api/*` sur la même origine `http://localhost:3000`)** :
     ```bash
     npx vercel dev
     ```
   - **Ou via un serveur statique seul** :
     ```bash
     npx serve public -l 8000
     ```
     > Note : les appels front vers `/api/*` passent par le même domaine (géré en prod par `vercel.json` et en Docker par `nginx.conf`). Si aucun backend ne répond sur `/api/*`, `public/js/api.js` bascule automatiquement vers le mode démo local (`public/js/mock.js`, persisté dans `localStorage`). Il est aussi possible de forcer ce comportement avec `?mock=1`, `?mock=0` ou `?mock=auto`.

---

## Comptes de démonstration (`npm run db:seed`)

| Rôle | Identifiant | Mot de passe |
| --- | --- | --- |
| Surfeur | `surfeur` | `surfeur123` |
| Admin | `admin` | `admin1234` |

*(Le seed crée également 10 spots et 50 sessions de surf d'exemple.)*

---

## Tests & benchmark

Lancer les **16 suites de tests** backend (base SQLite, auth, sessions, casino, palourdes, labyrinthe, RGPD, captcha, coach…) :

```bash
npm test
```

Lancer le benchmark de sobriété / charge :

```bash
npm run bench
```

---

## Variables d'environnement utiles

| Variable | Description | Défaut |
| --- | --- | --- |
| `PORT` | Port HTTP du serveur Node.js | `3000` |
| `SQLITE_DB_PATH` | Chemin du fichier SQLite (`Backend/data/database.sqlite` en local, `/tmp/database.sqlite` sur Vercel) | Automatique |
| `SESSION_SECRET` | Secret de signature des cookies / captchas | Fallback interne |
| `CAPTCHA_DISABLED` | Mettre à `1` pour désactiver le captcha (tests automatisés) | Non défini |
| `SENTRY_DSN` | DSN Sentry pour le suivi d'erreurs et traces | Désactivé |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Persistance partagée de la base SQLite compressée sur Vercel | Optionnel |
| `BLOB_READ_WRITE_TOKEN` | Token Vercel Blob (solution de repli pour la persistance serverless) | Optionnel |
