import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DB_PATH, openDatabase } from './database.js';
import { initDatabase } from './init.js';

// 1. Vérification de la base fichier
assert.equal(
  fs.existsSync(DB_PATH),
  true,
  `Le fichier de base SQLite est introuvable : ${DB_PATH} (exécutez "npm run db:init" d'abord)`
);

const fileDb = openDatabase(DB_PATH);
try {
  assert.equal(fileDb.pragma('foreign_keys', { simple: true }), 1);
  assert.equal(
    String(fileDb.pragma('journal_mode', { simple: true })).toLowerCase(),
    'wal'
  );

  const usersTable = fileDb
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'"
    )
    .get();
  assert.ok(usersTable, 'La table "users" doit exister dans la base SQLite');
} finally {
  fileDb.close();
}

// 2. Vérification CRUD et contraintes sur base isolée en mémoire
const memDb = openDatabase(':memory:');
try {
  initDatabase(memDb);

  const insertStmt = memDb.prepare(
    'INSERT INTO users (username, email) VALUES (?, ?)'
  );
  const insertResult = insertStmt.run('alice', 'alice@example.com');
  assert.equal(insertResult.changes, 1);

  const created = memDb
    .prepare('SELECT id, username, email, created_at FROM users WHERE id = ?')
    .get(insertResult.lastInsertRowid);
  assert.equal(created.username, 'alice');
  assert.equal(created.email, 'alice@example.com');
  assert.ok(created.created_at);

  const updateResult = memDb
    .prepare('UPDATE users SET email = ? WHERE id = ?')
    .run('alice.updated@example.com', created.id);
  assert.equal(updateResult.changes, 1);

  const updated = memDb
    .prepare('SELECT email FROM users WHERE id = ?')
    .get(created.id);
  assert.equal(updated.email, 'alice.updated@example.com');

  // Vérifie le rejet de la contrainte UNIQUE
  assert.throws(() => {
    insertStmt.run('alice', 'other@example.com');
  }, /UNIQUE/i);

  const deleteResult = memDb
    .prepare('DELETE FROM users WHERE id = ?')
    .run(created.id);
  assert.equal(deleteResult.changes, 1);

  const remaining = memDb
    .prepare('SELECT COUNT(*) AS count FROM users')
    .get();
  assert.equal(remaining.count, 0);
} finally {
  memDb.close();
}

console.log('Tous les tests SQLite ont réussi (base fichier WAL + CRUD/UNIQUE en mémoire).');
