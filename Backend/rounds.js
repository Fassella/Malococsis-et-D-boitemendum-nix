import { prepared } from './db/database.js';
import { fail } from './auth.js';
import { getBalance, addTokens } from './tokens.js';
import { addRankPoints, getRankPoints, rankForPoints, slotRankPoints } from './ranked.js';

// Parties en plusieurs coups (blackjack, traversée, grosse vague) : l'état est gardé en base,
// pas en mémoire, car sur Vercel deux requêtes d'un même joueur peuvent tomber sur deux instances.
// Une seule partie en cours par joueur et par jeu. Jeu fictif : jetons virtuels.
export const DISCLAIMER = 'Jeu fictif : jetons virtuels, aucun argent réel.';
export const MIN_BET = 1;
export const MAX_BET = 1_000_000;

/** Refuse une mise qui n'est pas un entier entre MIN_BET et MAX_BET. */
export function checkBet(bet) {
  if (!Number.isSafeInteger(bet) || bet < MIN_BET || bet > MAX_BET) {
    fail(400, `bet doit être un entier entre ${MIN_BET} et ${MAX_BET}`);
  }
}

export function loadRound(db, userId, game) {
  const row = prepared(db, 'SELECT state FROM casino_rounds WHERE user_id = ? AND game = ?').get(userId, game);
  return row ? JSON.parse(row.state) : null;
}

export function saveRound(db, userId, game, state) {
  prepared(db, 'INSERT OR REPLACE INTO casino_rounds (user_id, game, state) VALUES (?, ?, ?)').run(
    userId,
    game,
    JSON.stringify(state),
  );
}

export function deleteRound(db, userId, game) {
  prepared(db, 'DELETE FROM casino_rounds WHERE user_id = ? AND game = ?').run(userId, game);
}

/** Débite la mise et ouvre la partie. Une partie abandonnée du même jeu est perdue (sa mise était déjà débitée). */
export function startRound(db, userId, game, bet, state) {
  debit(db, userId, bet);
  saveRound(db, userId, game, state);
}

/** Débite une mise sans ouvrir de partie (course de canards) ou en plus pendant la partie (doubler au blackjack). */
export function debit(db, userId, amount) {
  if (getBalance(userId, db) < amount) fail(400, 'Solde de jetons insuffisant');
  addTokens(userId, -amount, 'slot', db);
}

/**
 * Ferme la partie : crédite le gain et donne des points Ranked pour un vrai gain (au moins 2 × la mise).
 * Renvoie ce que toutes les réponses de fin de partie contiennent.
 */
export function settle(db, userId, game, staked, win) {
  deleteRound(db, userId, game);
  if (win > 0) addTokens(userId, win, 'slot', db);
  const rankPointsEarned = win >= staked * 2 ? slotRankPoints(win, 1) : 0;
  const rank =
    rankPointsEarned > 0
      ? addRankPoints(userId, rankPointsEarned, 'slot', db)
      : { ...rankForPoints(getRankPoints(userId, db)), pointsEarned: 0, promoted: false };
  return { win, balance: getBalance(userId, db), rankPointsEarned, rank, disclaimer: DISCLAIMER };
}
