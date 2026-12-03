# Backend SQLite (Node.js)

Configuration Node.js (ESM) prête à l'emploi avec SQLite via `better-sqlite3`.

## Structure du dossier

- `package.json` : configuration ESM et scripts npm (`db:init`, `db:test`, `test`)
- `.gitignore` : ignore `node_modules/`, `.env` et les fichiers de base SQLite (`*.sqlite`, `*.db`, `-wal`, `-shm`)
- `db/schema.sql` : schéma SQL initial (table `users` d'exemple)
- `db/database.js` : module de connexion (`DB_PATH`, `openDatabase`, `getDatabase`, `closeDatabase`)
- `db/init.js` : script d'initialisation de la base à partir de `db/schema.sql`
- `db/test.js` : tests de vérification (base fichier WAL + tests CRUD/UNIQUE en mémoire)
- `data/database.sqlite` : fichier SQLite généré lors de l'initialisation

## Commandes

Depuis le dossier `Backend/` :

```bash
npm install
npm run db:init
npm run db:test
```

## Utilisation dans le code Node.js

```js
import { getDatabase, closeDatabase } from './db/database.js';

const db = getDatabase();
const users = db.prepare('SELECT id, username, email, created_at FROM users').all();
console.log(users);

// À la fermeture de l'application :
closeDatabase();
```

## Personnalisation

- **Schéma SQL** : modifiez `db/schema.sql` puis relancez `npm run db:init`.
- **Chemin de la base** : définissez la variable d'environnement `SQLITE_DB_PATH` pour pointer vers un autre emplacement de fichier SQLite.

## Serveur et authentification

`npm start` lance le serveur (`node:http`, aucune dépendance en plus) sur le port 3000, ou `PORT`.

| Route | Corps JSON | Réponse |
|---|---|---|
| `POST /api/auth/register` | `{ username, password }` | 201 + cookie `sid` |
| `POST /api/auth/login` | `{ username, password }` | 200 + cookie `sid` |
| `POST /api/auth/logout` | | 204, cookie effacé |
| `GET /api/auth/me` | | 200 `{ id, username, role }` ou 401 |

Pseudo : 3 à 30 caractères (lettres, chiffres, `.` `_` `-`). Mot de passe : 8 caractères minimum, haché avec scrypt.
Dans une nouvelle route, `currentUser(req)` (de `auth.js`) renvoie l'utilisateur connecté ou `null`.
Le captcha labyrinthe se branche dans `checkCaptcha` de `auth.js`.

### Santé & conditions de surf (Open-Meteo)

- `GET /api/health` : état du serveur et de la connexion SQLite
- `GET /api/conditions?place=Biarritz` (ou `?lat=43.48&lon=-1.56`) : vagues, houle, température de l'eau, vent et météo (cache mémoire 15 min)

## Hébergement sur Vercel

- Le projet Vercel pointe sur le dossier racine `Backend` et se déploie automatiquement à chaque push sur la branche `back` (configuré via `vercel.json`).
- Sur Vercel (`process.env.VERCEL`), SQLite bascule automatiquement sur `/tmp/database.sqlite` (stockage éphémère entre redéploiements/cold starts) sauf si `SQLITE_DB_PATH` est défini.
