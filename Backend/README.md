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


## Serveur et API

`npm start` lance le serveur sur le port 3000 (ou `PORT`). Toutes les routes sont décrites dans [ROUTES.md](ROUTES.md).


## Données de démo

`npm run db:seed` ajoute 10 spots, 50 sessions et deux comptes. Il peut être relancé sans créer de doublons.

| Rôle | Pseudo | Mot de passe |
|---|---|---|
| surfeur | `surfeur` | `surfeur123` |
| admin | `admin` | `admin1234` |

## Hébergement sur Vercel

- Le projet Vercel pointe sur le dossier racine `Backend` et se déploie automatiquement à chaque push sur la branche `back` (configuré via `vercel.json`).
- Sur Vercel (`process.env.VERCEL`), SQLite bascule automatiquement sur `/tmp/database.sqlite` (stockage éphémère entre redéploiements/cold starts) sauf si `SQLITE_DB_PATH` est défini.
