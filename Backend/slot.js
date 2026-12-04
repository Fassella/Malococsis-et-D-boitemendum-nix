import crypto from 'node:crypto';
import { getDatabase, prepared } from './db/database.js';
import { currentUser, fail } from './auth.js';
import { getBalance, addTokens, checkPlayRate } from './tokens.js';
import { addRankPoints, getRankPoints, rankForPoints, slotRankPoints } from './ranked.js';

// Machine à sous : rouleaux pondérés et paiement gauche -> droite (norme casino, RTP ~93,3 %).
export const SYMBOLS = ['vague', 'planche', 'coquillage', 'soleil', 'dauphin', 'phoque'];
export const SYMBOL_WEIGHTS = {
  vague: 21,
  coquillage: 21,
  soleil: 20,
  planche: 15,
  dauphin: 13,
  phoque: 10,
};
export const PAYTABLE = { phoque: 100, dauphin: 30, planche: 15, vague: 8, coquillage: 8, soleil: 8 };
export const PAIR_PAYTABLE = { phoque: 3, dauphin: 2 };
export const LEFT_PAIR_MULT = 1; // 2 symboles identiques alignés à gauche (rouleaux 1 et 2)
export const COMBO_STEPS = [1, 2, 3, 5];
export const THEORETICAL_RTP = 93.3; // % (avantage maison ~6,7 %)
export const MIN_BET = 1;
export const MAX_BET = null;
const MAX_SAFE_BET = Math.floor(Number.MAX_SAFE_INTEGER / 500);
const DISCLAIMER = 'Jeu fictif : jetons virtuels, aucun argent réel.';

const TOTAL_WEIGHT = SYMBOLS.reduce((sum, s) => sum + SYMBOL_WEIGHTS[s], 0);
export function drawSymbol() {
  let r = crypto.randomInt(TOTAL_WEIGHT);
  for (const s of SYMBOLS) {
    r -= SYMBOL_WEIGHTS[s];
    if (r < 0) return s;
  }
  return SYMBOLS[0];
}

export function comboMultiplierForStreak(streak = 0) {
  const idx = Math.min(Math.max(0, Math.floor(Number(streak) || 0)), COMBO_STEPS.length - 1);
  return COMBO_STEPS[idx];
}

export function payout(reels, bet) {
  const [a, b, c] = reels;
  if (a === b && b === c) return bet * PAYTABLE[a];
  const pairSym = a === b ? a : b === c ? b : a === c ? a : null;
  if (pairSym && PAIR_PAYTABLE[pairSym]) return bet * PAIR_PAYTABLE[pairSym];
  if (a === b) return bet * LEFT_PAIR_MULT;
  return 0;
}

export const slotRoutes = {
  async 'GET /api/slot'({ req }) {
    const user = currentUser(req);
    let streak = 0;
    if (user) {
      streak = getDatabase().prepare('SELECT slot_streak FROM users WHERE id = ?').get(user.id)?.slot_streak ?? 0;
    }
    return {
      body: {
        symbols: SYMBOLS,
        paytable: PAYTABLE,
        pair: LEFT_PAIR_MULT,
        pairPaytable: PAIR_PAYTABLE,
        leftPair: LEFT_PAIR_MULT,
        rtp: THEORETICAL_RTP,
        comboSteps: COMBO_STEPS,
        streak,
        nextMultiplier: comboMultiplierForStreak(streak),
        minBet: MIN_BET,
        maxBet: MAX_BET,
        disclaimer: DISCLAIMER,
      },
    };
  },

  async 'POST /api/slot/spin'({ req, body }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    const { bet } = body;
    if (!Number.isSafeInteger(bet) || bet < MIN_BET || bet > MAX_SAFE_BET) {
      fail(400, `bet doit être un entier supérieur ou égal à ${MIN_BET}`);
    }
    checkPlayRate(user.id);
    const db = getDatabase();
    // Transaction : vérifier le solde, débiter et créditer d'un bloc, pour qu'un double clic ne passe pas en négatif.
    return db.transaction(() => {
      if (getBalance(user.id, db) < bet) fail(400, 'Solde de jetons insuffisant');
      const prevStreak = prepared(db, 'SELECT slot_streak FROM users WHERE id = ?').get(user.id)?.slot_streak ?? 0;
      const reels = Array.from({ length: 3 }, drawSymbol);
      const baseWin = payout(reels, bet);
      const multiplier = baseWin > 0 ? comboMultiplierForStreak(prevStreak) : 1;
      const win = baseWin * multiplier;
      const totalMultiplier = win > 0 ? Math.round(win / bet) : 0;
      const newStreak = baseWin > 0 ? prevStreak + 1 : 0;

      if (newStreak !== prevStreak) {
        prepared(db, 'UPDATE users SET slot_streak = ? WHERE id = ?').run(newStreak, user.id);
      }
      // Une seule ligne par tour (gain net) : la base, sauvegardée en entier à chaque tour, grossit deux fois moins vite.
      if (win !== bet) addTokens(user.id, win - bet, 'slot', db);

      const rankPointsEarned = slotRankPoints(win, newStreak);
      const rank =
        rankPointsEarned > 0
          ? addRankPoints(user.id, rankPointsEarned, 'slot', db)
          : { ...rankForPoints(getRankPoints(user.id, db)), pointsEarned: 0, promoted: false };

      return {
        body: {
          reels,
          bet,
          baseWin,
          multiplier,
          totalMultiplier,
          win,
          streak: newStreak,
          nextMultiplier: comboMultiplierForStreak(newStreak),
          balance: getBalance(user.id, db),
          rankPointsEarned,
          rank,
          disclaimer: DISCLAIMER,
        },
      };
    })();
  },
};
