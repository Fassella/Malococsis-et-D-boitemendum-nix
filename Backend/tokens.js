import { getDatabase } from './db/database.js';
import { currentUser, fail } from './auth.js';

// Jetons virtuels : aucun argent réel. Le solde est la somme des mouvements de la table tokens.
export const WELCOME_BONUS = 100;
export const SESSION_REWARD = 10; // jetons gagnés pour chaque session déclarée

export function getBalance(userId, db = getDatabase()) {
  return db.prepare('SELECT COALESCE(SUM(amount), 0) AS balance FROM tokens WHERE user_id = ?').get(userId).balance;
}

/** amount > 0 crédite, amount < 0 débite. reason : 'session' | 'slot' | 'bet' | 'bonus' (voir schema.sql). */
export function addTokens(userId, amount, reason, db = getDatabase()) {
  db.prepare('INSERT INTO tokens (user_id, amount, reason) VALUES (?, ?, ?)').run(userId, amount, reason);
}

export const tokenRoutes = {
  async 'GET /api/tokens'({ req }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    const history = getDatabase()
      .prepare('SELECT amount, reason, created_at FROM tokens WHERE user_id = ? ORDER BY id DESC LIMIT 20')
      .all(user.id);
    return { body: { balance: getBalance(user.id), history } };
  },

  async 'POST /api/admin/tokens'({ req, body }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    if (user.role !== 'admin') fail(403, 'Réservé aux administrateurs Surfrider');
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const { amount } = body;
    if (!username) fail(400, 'Pseudo requis');
    if (!Number.isInteger(amount) || amount < 1 || amount > 100_000) {
      fail(400, 'amount doit être un entier entre 1 et 100000');
    }
    const db = getDatabase();
    const target = db.prepare('SELECT id, username FROM users WHERE lower(username) = lower(?)').get(username);
    if (!target) fail(404, 'Utilisateur introuvable');
    addTokens(target.id, amount, 'bonus', db);
    return { body: { username: target.username, added: amount, balance: getBalance(target.id, db) } };
  },
};
