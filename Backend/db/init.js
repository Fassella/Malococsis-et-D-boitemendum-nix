import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DB_PATH, getDatabase, closeDatabase } from './database.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Path to the initial SQL schema file.
 */
export const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

/**
 * Apply the SQL schema to the provided database connection.
 *
 * @param {import('better-sqlite3').Database} [db=getDatabase()] Database instance.
 * @returns {import('better-sqlite3').Database} The initialized database instance.
 */
export function initDatabase(db = getDatabase()) {
  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schemaSql);
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('slot_streak')) {
    db.exec('ALTER TABLE users ADD COLUMN slot_streak INTEGER NOT NULL DEFAULT 0');
  }
  const roundsTbl = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'casino_rounds'").get();
  if (roundsTbl && !roundsTbl.sql.includes("'clams'")) {
    db.exec(`
      BEGIN;
      CREATE TABLE casino_rounds_new (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        game TEXT NOT NULL CHECK (game IN ('blackjack', 'crossing', 'crash', 'clams')),
        state TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (user_id, game)
      );
      INSERT INTO casino_rounds_new (user_id, game, state, created_at)
        SELECT user_id, game, state, created_at FROM casino_rounds;
      DROP TABLE casino_rounds;
      ALTER TABLE casino_rounds_new RENAME TO casino_rounds;
      COMMIT;
    `);
  }
  return db;
}

const isMain =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  try {
    const db = getDatabase();
    initDatabase(db);
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      )
      .all()
      .map((row) => row.name);

    console.log(`Base SQLite initialisée : ${DB_PATH}`);
    console.log(`Tables disponibles : ${tables.join(', ') || '(aucune)'}`);
  } finally {
    closeDatabase();
  }
}
