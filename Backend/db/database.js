import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Default or overridden path to the SQLite database file.
 */
export const DB_PATH = process.env.SQLITE_DB_PATH
  ? path.resolve(process.env.SQLITE_DB_PATH)
  : process.env.VERCEL
    ? path.join('/tmp', 'database.sqlite')
    : path.join(__dirname, '..', 'data', 'database.sqlite');

let singleton = null;
const statementCache = new WeakMap();

/**
 * Return a prepared statement compiled once per connection, instead of on every request.
 *
 * @param {import('better-sqlite3').Database} db Open connection.
 * @param {string} sql SQL text, used as the cache key.
 * @returns {import('better-sqlite3').Statement} Reusable statement.
 */
export function prepared(db, sql) {
  let cache = statementCache.get(db);
  if (!cache) {
    cache = new Map();
    statementCache.set(db, cache);
  }
  let stmt = cache.get(sql);
  if (!stmt) {
    stmt = db.prepare(sql);
    cache.set(sql, stmt);
  }
  return stmt;
}

/**
 * Open a SQLite database connection with standard PRAGMA settings.
 *
 * @param {string} [dbPath=DB_PATH] Path to the SQLite file or ':memory:'.
 * @returns {import('better-sqlite3').Database} Opened database instance.
 */
export function openDatabase(dbPath = DB_PATH) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  // WAL is only supported for file-backed databases (':memory:' stays in 'memory').
  if (dbPath !== ':memory:') {
    db.pragma('journal_mode = WAL');
  }

  return db;
}

/**
 * Get the lazily initialized singleton SQLite connection.
 *
 * @returns {import('better-sqlite3').Database} Shared database instance.
 */
export function getDatabase() {
  if (!singleton || !singleton.open) {
    singleton = openDatabase(DB_PATH);
  }
  return singleton;
}

/**
 * Close the singleton SQLite connection if currently open.
 */
export function closeDatabase() {
  if (singleton && singleton.open) {
    singleton.close();
  }
  singleton = null;
}

/**
 * Load an in-memory SQLite database from a serialized Buffer as the singleton connection.
 *
 * @param {Buffer} buffer Serialized SQLite database bytes.
 * @returns {import('better-sqlite3').Database} Loaded database instance.
 */
export function loadDatabaseFromBuffer(buffer) {
  closeDatabase();
  const db = new Database(buffer);
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.pragma('journal_mode = MEMORY');
  singleton = db;
  return db;
}

/**
 * Serialize the active singleton SQLite database into a Buffer.
 *
 * @returns {Buffer} Serialized SQLite bytes.
 */
export function serializeDatabase() {
  const db = getDatabase();
  const mode = String(db.pragma('journal_mode', { simple: true })).toLowerCase();
  if (mode === 'wal') {
    db.pragma('wal_checkpoint(TRUNCATE)');
    db.pragma('journal_mode = DELETE');
  }
  return db.serialize();
}
