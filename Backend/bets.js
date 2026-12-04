import { getDatabase } from './db/database.js';
import { currentUser, fail } from './auth.js';
import { addTokens, getBalance } from './tokens.js';
import { addRankPoints, BET_WIN_RANK_POINTS } from './ranked.js';

// Paris fictifs en jetons virtuels sur la qualité de l'eau d'un spot. Aucun argent réel.
export const MIN_BET = 1;
export const MAX_BET = null;
export const BET_PAYOUT = 2; // un pari gagné rapporte 2 × la mise
const MAX_SAFE_BET = Math.floor(Number.MAX_SAFE_INTEGER / BET_PAYOUT);
export const SESSIONS_TO_RESOLVE = 3; // le pari se résout seul après 3 sessions déclarées sur le spot
const DISCLAIMER = 'Jeu fictif : jetons virtuels, aucun argent réel.';

/*
 * Règle : on regarde les sessions déclarées sur le spot depuis la création du pari.
 * Une session est « polluée » si elle signale au moins une pollution ou une note d'eau de 1 ou 2.
 * Si au moins la moitié des sessions sont polluées, l'eau est « polluee », sinon « propre ».
 */
function sessionsSince(bet, db) {
  return db
    .prepare(`
      SELECT COUNT(*) AS total,
             COALESCE(SUM(se.water_rating <= 2 OR EXISTS (SELECT 1 FROM session_pollutions p WHERE p.session_id = se.id)), 0) AS polluted
      FROM sessions se WHERE se.spot_id = ? AND se.created_at >= ?`)
    .get(bet.spot_id, bet.created_at);
}

function outcomeOf({ total, polluted }) {
  return polluted * 2 >= total ? 'polluee' : 'propre';
}

function settle(bet, outcome, db) {
  const won = bet.prediction === outcome;
  db.prepare("UPDATE bets SET status = ?, resolved_at = datetime('now') WHERE id = ?").run(won ? 'gagne' : 'perdu', bet.id);
  if (won) {
    addTokens(bet.user_id, bet.amount * BET_PAYOUT, 'bet', db);
    addRankPoints(bet.user_id, BET_WIN_RANK_POINTS, 'bet', db);
  }
}

/** Résout les paris en cours d'un spot qui ont assez de sessions. Appelé à chaque nouvelle session. */
export function resolveSpotBets(spotId, db = getDatabase()) {
  const pending = db.prepare("SELECT * FROM bets WHERE spot_id = ? AND status = 'en_cours'").all(spotId);
  for (const bet of pending) {
    const counts = sessionsSince(bet, db);
    if (counts.total >= SESSIONS_TO_RESOLVE) settle(bet, outcomeOf(counts), db);
  }
}

const BET_SELECT = `
  SELECT b.id, b.spot_id, sp.name AS spot_name, sp.city, b.prediction, b.amount, b.status, b.created_at, b.resolved_at
  FROM bets b JOIN spots sp ON sp.id = b.spot_id`;

function withProgress(bet, db) {
  const counts = sessionsSince(bet, db);
  return {
    ...bet,
    payout: bet.status === 'gagne' ? bet.amount * BET_PAYOUT : 0,
    sessions_counted: counts.total,
    sessions_needed: SESSIONS_TO_RESOLVE,
  };
}

export const betRoutes = {
  async 'POST /api/bets'({ req, body }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    const { spot_id, prediction, amount } = body;
    if (!Number.isInteger(spot_id)) fail(400, 'spot_id doit être un entier');
    if (!['propre', 'polluee'].includes(prediction)) fail(400, "prediction doit valoir 'propre' ou 'polluee'");
    if (!Number.isSafeInteger(amount) || amount < MIN_BET || amount > MAX_SAFE_BET) {
      fail(400, `amount doit être un entier supérieur ou égal à ${MIN_BET}`);
    }
    const db = getDatabase();
    if (!db.prepare('SELECT 1 FROM spots WHERE id = ?').get(spot_id)) fail(400, 'Spot introuvable');

    return db.transaction(() => {
      if (getBalance(user.id, db) < amount) fail(400, 'Solde de jetons insuffisant');
      const { lastInsertRowid: id } = db
        .prepare('INSERT INTO bets (user_id, spot_id, prediction, amount) VALUES (?, ?, ?, ?)')
        .run(user.id, spot_id, prediction, amount);
      addTokens(user.id, -amount, 'bet', db);
      const bet = db.prepare(`${BET_SELECT} WHERE b.id = ?`).get(id);
      return { status: 201, body: { ...withProgress({ ...bet, user_id: user.id }, db), balance: getBalance(user.id, db), disclaimer: DISCLAIMER } };
    })();
  },

  // Mes paris, les plus récents d'abord, avec l'avancement vers la résolution.
  async 'GET /api/bets'({ req }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    const db = getDatabase();
    const bets = db.prepare(`${BET_SELECT} WHERE b.user_id = ? ORDER BY b.id DESC`).all(user.id);
    return { body: { bets: bets.map((b) => withProgress(b, db)), disclaimer: DISCLAIMER } };
  },

  // Démo : l'admin résout un pari tout de suite. Corps facultatif { "outcome": "propre" | "polluee" } pour imposer le résultat.
  async 'POST /api/admin/resolve-bet/:id'({ req, body, params }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    if (user.role !== 'admin') fail(403, 'Réservé aux administrateurs');
    const { outcome } = body;
    if (outcome !== undefined && !['propre', 'polluee'].includes(outcome)) fail(400, "outcome doit valoir 'propre' ou 'polluee'");
    const db = getDatabase();
    return db.transaction(() => {
      const bet = db.prepare('SELECT * FROM bets WHERE id = ?').get(params.id) ?? fail(404, 'Pari introuvable');
      if (bet.status !== 'en_cours') fail(409, 'Pari déjà résolu');
      const counts = sessionsSince(bet, db);
      if (outcome === undefined && counts.total === 0) fail(400, 'Aucune session depuis le pari : précisez outcome');
      const result = outcome ?? outcomeOf(counts);
      settle(bet, result, db);
      const resolved = db.prepare(`${BET_SELECT} WHERE b.id = ?`).get(bet.id);
      return { body: { ...withProgress({ ...resolved, user_id: bet.user_id }, db), outcome: result, disclaimer: DISCLAIMER } };
    })();
  },
};
