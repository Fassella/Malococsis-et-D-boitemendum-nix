import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { getDatabase } from './db/database.js';
import { addTokens, WELCOME_BONUS } from './tokens.js';
import { verifyCaptcha } from './captcha.js';

const scrypt = promisify(crypto.scrypt);
const SESSION_MAX_AGE_S = 7 * 24 * 3600;
// shortcut: sessions gardées en mémoire, perdues au redémarrage du serveur ; passer à une table SQLite si ça gêne.
const sessions = new Map(); // jeton -> { userId, expires }

export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const candidate = await scrypt(password, Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
}

// Captcha labyrinthe (ou question accessible) : voir captcha.js et GET /api/captcha.
function checkCaptcha(body) {
  verifyCaptcha(body.captcha);
}

function validateCredentials({ username, password } = {}) {
  if (typeof username !== 'string' || !/^[\w.-]{3,30}$/.test(username)) {
    fail(400, 'Pseudo invalide : 3 à 30 caractères (lettres, chiffres, . _ -)');
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
    fail(400, 'Mot de passe invalide : 8 caractères minimum');
  }
  return { username, password };
}

function openSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { userId, expires: Date.now() + SESSION_MAX_AGE_S * 1000 });
  return { 'Set-Cookie': `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_S}` };
}

function sessionToken(req) {
  return req.headers.cookie?.match(/(?:^|;\s*)sid=([0-9a-f]+)/)?.[1];
}

/** Déconnecte toutes les sessions d'un utilisateur (suppression de compte). */
export function closeUserSessions(userId) {
  for (const [token, session] of sessions) if (session.userId === userId) sessions.delete(token);
}

export const CLEAR_COOKIE = { 'Set-Cookie': 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' };

/** Utilisateur connecté ({ id, username, role }) ou null. À utiliser dans les autres routes. */
export function currentUser(req) {
  const token = sessionToken(req);
  const session = token && sessions.get(token);
  if (!session) return null;
  if (session.expires < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return getDatabase().prepare('SELECT id, username, role FROM users WHERE id = ?').get(session.userId) ?? null;
}

export const authRoutes = {
  async 'POST /api/auth/register'({ body }) {
    const { username, password } = validateCredentials(body);
    checkCaptcha(body);
    const db = getDatabase();
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) fail(409, 'Ce pseudo est déjà pris');
    const passwordHash = await hashPassword(password);
    const id = db.transaction(() => {
      const { lastInsertRowid } = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(username, passwordHash);
      addTokens(lastInsertRowid, WELCOME_BONUS, 'bonus', db); // jetons de bienvenue pour pouvoir jouer
      return lastInsertRowid;
    })();
    return { status: 201, body: { id, username, role: 'surfer' }, headers: openSession(id) };
  },

  async 'POST /api/auth/login'({ body }) {
    const { username, password } = validateCredentials(body);
    const user = getDatabase().prepare('SELECT id, username, role, password_hash FROM users WHERE username = ?').get(username);
    if (!user || !(await verifyPassword(password, user.password_hash))) fail(401, 'Pseudo ou mot de passe incorrect');
    return { body: { id: user.id, username: user.username, role: user.role }, headers: openSession(user.id) };
  },

  async 'POST /api/auth/logout'({ req }) {
    sessions.delete(sessionToken(req));
    return { status: 204, headers: CLEAR_COOKIE };
  },

  async 'GET /api/auth/me'({ req }) {
    const user = currentUser(req);
    if (!user) fail(401, 'Non connecté');
    return { body: user };
  },
};
