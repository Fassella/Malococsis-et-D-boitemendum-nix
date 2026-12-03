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
