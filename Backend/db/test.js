import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DB_PATH, openDatabase } from './database.js';
import { initDatabase } from './init.js';

const TABLES = ['audience_daily', 'audience_recent', 'bets', 'casino_rounds', 'maze_scores', 'rank_points', 'session_pollutions', 'sessions', 'spots', 'tokens', 'users'];
const listTables = (db) =>
  db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((row) => row.name);

// 1. Vérification de la base fichier
assert.equal(
  fs.existsSync(DB_PATH),
  true,
  `Le fichier de base SQLite est introuvable : ${DB_PATH} (exécutez "npm run db:init" d'abord)`
);

const fileDb = openDatabase(DB_PATH);
try {
  assert.equal(fileDb.pragma('foreign_keys', { simple: true }), 1);
  assert.equal(String(fileDb.pragma('journal_mode', { simple: true })).toLowerCase(), 'wal');
  const tables = listTables(fileDb);
  for (const t of TABLES) {
    assert.ok(tables.includes(t), `La table "${t}" doit exister dans la base SQLite`);
  }
  const userCols = fileDb.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  assert.ok(
    !userCols.includes('email'),
    "La table users ne doit pas stocker d'e-mail (RGPD) : supprimez data/database.sqlite puis relancez npm run db:init"
  );
} finally {
  fileDb.close();
}

// 2. Scénario complet et contraintes sur une base isolée en mémoire
const db = openDatabase(':memory:');
try {
  initDatabase(db);
  initDatabase(db); // le schéma doit pouvoir être rejoué sans erreur
  assert.deepEqual(listTables(db), TABLES);

  const addUser = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)');
  const userId = addUser.run('vague42', 'hash').lastInsertRowid;
  assert.equal(db.prepare('SELECT role FROM users WHERE id = ?').get(userId).role, 'surfer');
  assert.throws(() => addUser.run('VAGUE42', 'h'), /UNIQUE/i); // pseudo unique, sans tenir compte de la casse
  assert.throws(() => addUser.run('ab', 'h'), /CHECK/i);
  assert.throws(() => db.prepare("INSERT INTO users (username, password_hash, role) VALUES ('bob', 'h', 'roi')").run(), /CHECK/i);

  const spotId = db
    .prepare('INSERT INTO spots (name, city, latitude, longitude) VALUES (?, ?, ?, ?)')
    .run('La Grande Plage', 'Biarritz', 43.4832, -1.5586).lastInsertRowid;

  const addSession = db.prepare(
    'INSERT INTO sessions (user_id, spot_id, date, duration_min, water_rating, symptoms) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const sessionId = addSession.run(userId, spotId, '2026-12-03', 90, 2, 'otite').lastInsertRowid;
  assert.throws(() => addSession.run(userId, spotId, '2026-12-03', 0, null, null), /CHECK/i);
  assert.throws(() => addSession.run(userId, spotId, '2026-12-03', 30, 6, null), /CHECK/i);
  assert.throws(() => addSession.run(userId, 999, '2026-12-03', 30, null, null), /FOREIGN KEY/i);

  const addPollution = db.prepare('INSERT INTO session_pollutions (session_id, type) VALUES (?, ?)');
  addPollution.run(sessionId, 'plastique');
  addPollution.run(sessionId, 'mousse');
  assert.throws(() => addPollution.run(sessionId, 'plastique'), /UNIQUE/i);
  assert.throws(() => addPollution.run(sessionId, 'licorne'), /CHECK/i);

  const addTokens = db.prepare('INSERT INTO tokens (user_id, amount, reason) VALUES (?, ?, ?)');
  addTokens.run(userId, 10, 'session');
  addTokens.run(userId, -3, 'bet');
  assert.throws(() => addTokens.run(userId, 0, 'bonus'), /CHECK/i);
  assert.equal(db.prepare('SELECT SUM(amount) AS solde FROM tokens WHERE user_id = ?').get(userId).solde, 7);

  const addBet = db.prepare('INSERT INTO bets (user_id, spot_id, prediction, amount) VALUES (?, ?, ?, ?)');
  const betId = addBet.run(userId, spotId, 'polluee', 3).lastInsertRowid;
  assert.equal(db.prepare('SELECT status FROM bets WHERE id = ?').get(betId).status, 'en_cours');
  assert.throws(() => addBet.run(userId, spotId, 'propre', 0), /CHECK/i);

  // Un spot qui a des sessions ne peut pas être supprimé
  assert.throws(() => db.prepare('DELETE FROM spots WHERE id = ?').run(spotId), /FOREIGN KEY/i);

  db.prepare('INSERT INTO rank_points (user_id, points, source) VALUES (?, ?, ?)').run(userId, 50, 'session');

  // RGPD : supprimer le compte efface tout ce qui lui appartient
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  for (const t of ['sessions', 'session_pollutions', 'tokens', 'bets', 'rank_points']) {
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n, 0, `${t} doit être vidée en cascade`);
  }
  db.prepare('DELETE FROM spots WHERE id = ?').run(spotId);
} finally {
  db.close();
}

console.log('Tous les tests SQLite ont réussi (6 tables, contraintes, cascade RGPD).');
