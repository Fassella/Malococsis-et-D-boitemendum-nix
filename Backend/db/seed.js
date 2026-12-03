import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getDatabase, closeDatabase, DB_PATH } from './database.js';
import { initDatabase } from './init.js';
import { hashPassword } from '../auth.js';
import { POLLUTION_TYPES } from '../sessions.js';
import { addTokens, getBalance, WELCOME_BONUS } from '../tokens.js';

// Comptes de démo (à donner dans le README du rendu).
export const DEMO_ACCOUNTS = [
  { username: 'surfeur', password: 'surfeur123', role: 'surfer' },
  { username: 'admin', password: 'admin1234', role: 'admin' },
];

const SPOTS = [
  ['La Grande Plage', 'Biarritz', 43.4832, -1.5586],
  ['La Côte des Basques', 'Biarritz', 43.4785, -1.5675],
  ['Les Cavaliers', 'Anglet', 43.5196, -1.5236],
  ['La Gravière', 'Hossegor', 43.6703, -1.4425],
  ['La Nord', 'Hossegor', 43.6795, -1.4410],
  ['Lacanau Océan', 'Lacanau', 45.0016, -1.2034],
  ['La Torche', 'Plomeur', 47.8389, -4.3497],
  ['Les Estagnots', 'Seignosse', 43.6948, -1.4378],
  ['Sainte-Barbe', 'Saint-Jean-de-Luz', 43.3969, -1.6619],
  ['Le Penon', 'Seignosse', 43.7153, -1.4367],
];

const SYMPTOMS = ['otite', 'irritation de la peau', 'yeux qui piquent', 'maux de ventre', 'rhinite'];
const SESSION_COUNT = 50;

// Générateur pseudo-aléatoire à graine fixe : le seed donne toujours les mêmes données.
function random(seed = 42) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

export async function seed(db = getDatabase()) {
  initDatabase(db);
  const rand = random();
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const hashes = await Promise.all(DEMO_ACCOUNTS.map((a) => hashPassword(a.password)));

  return db.transaction(() => {
    const addSpot = db.prepare('INSERT OR IGNORE INTO spots (name, city, latitude, longitude) VALUES (?, ?, ?, ?)');
    for (const spot of SPOTS) addSpot.run(...spot);

    const addUser = db.prepare('INSERT OR IGNORE INTO users (username, password_hash, role) VALUES (?, ?, ?)');
    DEMO_ACCOUNTS.forEach((a, i) => addUser.run(a.username, hashes[i], a.role));
    for (const { username } of DEMO_ACCOUNTS) {
      const { id } = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
      if (getBalance(id, db) === 0) addTokens(id, WELCOME_BONUS, 'bonus', db);
    }

    const surferId = db.prepare('SELECT id FROM users WHERE username = ?').get('surfeur').id;
    // Ne pas dupliquer les sessions si le seed est relancé.
    if (db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?').get(surferId).n > 0) return false;

    const spotIds = db.prepare('SELECT id FROM spots WHERE name IN (' + SPOTS.map(() => '?').join(',') + ')').all(...SPOTS.map((s) => s[0])).map((r) => r.id);
    const addSession = db.prepare(
      'INSERT INTO sessions (user_id, spot_id, date, duration_min, water_rating, symptoms) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const addPollution = db.prepare('INSERT OR IGNORE INTO session_pollutions (session_id, type) VALUES (?, ?)');
    const today = Date.now();

    for (let i = 0; i < SESSION_COUNT; i++) {
      const date = new Date(today - Math.floor(rand() * 90) * 86_400_000).toISOString().slice(0, 10);
      const rating = 1 + Math.floor(rand() * 5);
      // Plus l'eau est jugée sale, plus il y a de pollutions et de symptômes.
      const pollutionCount = Math.max(0, Math.floor(rand() * (6 - rating)));
      const symptoms = rating <= 2 && rand() < 0.6 ? pick(SYMPTOMS) : null;
      const { lastInsertRowid: id } = addSession.run(surferId, pick(spotIds), date, 30 + Math.floor(rand() * 10) * 15, rating, symptoms);
      for (let p = 0; p < pollutionCount; p++) addPollution.run(id, pick(POLLUTION_TYPES));
    }
    return true;
  })();
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  try {
    const created = await seed();
    console.log(created ? `Seed terminé dans ${DB_PATH}` : 'Données de démo déjà présentes, rien à ajouter.');
    for (const a of DEMO_ACCOUNTS) console.log(`  ${a.role.padEnd(6)} ${a.username} / ${a.password}`);
  } finally {
    closeDatabase();
  }
}
