import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { getDatabase } from './db/database.js';
import { addTokens, WELCOME_BONUS } from './tokens.js';
import { verifyCaptcha } from './captcha.js';

const scrypt = promisify(crypto.scrypt);
const SESSION_MAX_AGE_S = 7 * 24 * 3600;
const MAX_REVOKED = 5000;
const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  process.env.SENTRY_DSN ||
  process.env.NEXT_PUBLIC_SENTRY_DSN ||
  'surfrider-malococsis-n2i-2026-session-key';

// Révocations locales bornées (déconnexion / suppression de compte) : stateless par défaut entre instances.
const revokedTokens = new Map(); // jti -> expiresMs
const revokedUsers = new Set(); // userId

export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const candidate = await scrypt(password, Buffer.from(salt, 'hex'), 64);
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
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

function pruneRevoked(now = Date.now()) {
  for (const [jti, exp] of revokedTokens) {
    if (exp <= now) revokedTokens.delete(jti);
  }
  while (revokedTokens.size >= MAX_REVOKED) {
    revokedTokens.delete(revokedTokens.keys().next().value);
  }
}

function signSession(user) {
  const payload = {
    uid: user.id,
    u: user.username,
    r: user.role,
    jti: crypto.randomBytes(16).toString('hex'),
    exp: Date.now() + SESSION_MAX_AGE_S * 1000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sigB64 = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

function verifySignedToken(token) {
  if (typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1) return null;
  const payloadB64 = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);
  if (!payloadB64 || !sigB64) return null;

  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest();
  let actual;
  try {
    actual = Buffer.from(sigB64, 'base64url');
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (
    !payload ||
    !Number.isInteger(payload.uid) ||
    typeof payload.u !== 'string' ||
    typeof payload.r !== 'string' ||
    typeof payload.jti !== 'string' ||
    typeof payload.exp !== 'number'
  ) {
    return null;
  }
  if (payload.exp <= Date.now()) return null;
  return payload;
}

function isSecureRequest(req) {
  const proto = req?.headers?.['x-forwarded-proto'];
  return Boolean(process.env.VERCEL || (typeof proto === 'string' && proto.split(',')[0].trim() === 'https'));
}

function openSession(user, req) {
  const token = signSession(user);
  const secure = isSecureRequest(req) ? '; Secure' : '';
  return { 'Set-Cookie': `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_S}${secure}` };
}

function sessionToken(req) {
  return req.headers.cookie?.match(/(?:^|;\s*)sid=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/)?.[1];
}

/** Déconnecte toutes les sessions d'un utilisateur (suppression de compte). */
export function closeUserSessions(userId) {
  if (revokedUsers.size >= MAX_REVOKED) {
    revokedUsers.delete(revokedUsers.values().next().value);
  }
  revokedUsers.add(userId);
}

export const CLEAR_COOKIE = { 'Set-Cookie': 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' };

export function clearCookie(req) {
  const secure = isSecureRequest(req) ? '; Secure' : '';
  return { 'Set-Cookie': `sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}` };
}

/** Utilisateur connecté ({ id, username, role }) ou null. À utiliser dans les autres routes. */
export function currentUser(req) {
  const payload = verifySignedToken(sessionToken(req));
  if (!payload) return null;
  pruneRevoked();
  if (revokedTokens.has(payload.jti) || revokedUsers.has(payload.uid)) return null;

  const db = getDatabase();
  let row = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(payload.uid) ?? null;
  if (row && (row.username.toLowerCase() === payload.u.toLowerCase() || row.role === payload.r)) {
    return row;
  }

  if (!process.env.VERCEL) return null;

  row = db.prepare('SELECT id, username, role FROM users WHERE username = ?').get(payload.u) ?? null;
  if (row) return row;

  const role = payload.r === 'admin' ? 'admin' : 'surfer';
  const info = db.prepare('INSERT OR IGNORE INTO users (username, password_hash, role) VALUES (?, ?, ?)').run(payload.u, '!', role);
  const created = db.prepare('SELECT id, username, role FROM users WHERE username = ?').get(payload.u) ?? null;
  if (created && info.changes > 0) {
    addTokens(created.id, WELCOME_BONUS, 'bonus', db);
  }
  return created;
}

export const authRoutes = {
  async 'POST /api/auth/register'({ req, body }) {
    const { username, password } = validateCredentials(body);
    checkCaptcha(body);
    const db = getDatabase();
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) fail(409, 'Ce pseudo est déjà pris');
    const passwordHash = await hashPassword(password);
    const id = db.transaction(() => {
      const { lastInsertRowid } = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(username, passwordHash);
      addTokens(lastInsertRowid, WELCOME_BONUS, 'bonus', db); // jetons de bienvenue pour pouvoir jouer
      return Number(lastInsertRowid);
    })();
    const user = { id, username, role: 'surfer' };
    return { status: 201, body: user, headers: openSession(user, req) };
  },

  async 'POST /api/auth/login'({ req, body }) {
    const { username, password } = validateCredentials(body);
    const row = getDatabase().prepare('SELECT id, username, role, password_hash FROM users WHERE username = ?').get(username);
    if (!row || !(await verifyPassword(password, row.password_hash))) fail(401, 'Pseudo ou mot de passe incorrect');
    const user = { id: row.id, username: row.username, role: row.role };
    return { body: user, headers: openSession(user, req) };
  },

  async 'POST /api/auth/logout'({ req }) {
    const payload = verifySignedToken(sessionToken(req));
    if (payload) {
      pruneRevoked();
      revokedTokens.set(payload.jti, payload.exp);
    }
    return { status: 204, headers: clearCookie(req) };
  },

  async 'GET /api/auth/me'({ req }) {
    const user = currentUser(req);
    if (!user) fail(401, 'Non connecté');
    return { body: user };
  },

  async 'POST /api/admin/users/rename'({ req, body }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    if (user.role !== 'admin') fail(403, 'Réservé aux administrateurs Surfrider');
    const oldUsername = typeof body.oldUsername === 'string' ? body.oldUsername.trim() : '';
    const newUsername = typeof body.newUsername === 'string' ? body.newUsername.trim() : '';
    if (!oldUsername) fail(400, 'Ancien pseudo requis');
    if (!/^[\w.-]{3,30}$/.test(newUsername)) {
      fail(400, 'Nouveau pseudo invalide : 3 à 30 caractères (lettres, chiffres, . _ -)');
    }
    const db = getDatabase();
    const target = db.prepare('SELECT id, username FROM users WHERE lower(username) = lower(?)').get(oldUsername);
    if (!target) fail(404, 'Utilisateur introuvable');
    const conflict = db.prepare('SELECT id FROM users WHERE lower(username) = lower(?) AND id <> ?').get(newUsername, target.id);
    if (conflict) fail(409, 'Ce pseudo est déjà pris');
    db.transaction(() => {
      db.prepare('UPDATE users SET username = ? WHERE id = ?').run(newUsername, target.id);
      db.prepare('UPDATE maze_scores SET name = ? WHERE user_id = ? AND lower(name) = lower(?)').run(
        newUsername,
        target.id,
        target.username,
      );
    })();
    return { body: { id: target.id, previousUsername: target.username, username: newUsername } };
  },
};
