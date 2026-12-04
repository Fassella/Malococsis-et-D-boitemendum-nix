import crypto from 'node:crypto';
import { getDatabase } from './db/database.js';
import { currentUser, fail } from './auth.js';
import { getBalance, addTokens } from './tokens.js';
import { addRankPoints, getRankPoints, rankForPoints, slotRankPoints } from './ranked.js';

// Machine à sous : tirage côté serveur, mises en jetons virtuels uniquement.
export const SYMBOLS = ['vague', 'planche', 'coquillage', 'soleil', 'dauphin', 'phoque'];
// Gain pour 3 symboles identiques, en multiple de la mise. 2 rares (phoque/dauphin) = ×2, 2 autres = ×1.
export const PAYTABLE = { phoque: 50, dauphin: 20, planche: 10, vague: 5, coquillage: 5, soleil: 5 };
export const RARE_PAIR_SYMBOLS = ['phoque', 'dauphin'];
export const RARE_PAIR_MULT = 2;
export const COMBO_STEPS = [1, 2, 3, 5];
export const MIN_BET = 1;
export const MAX_BET = 100;
const DISCLAIMER = 'Jeu fictif : jetons virtuels, aucun argent réel.';

export function comboMultiplierForStreak(streak = 0) {
  const idx = Math.min(Math.max(0, Math.floor(Number(streak) || 0)), COMBO_STEPS.length - 1);
  return COMBO_STEPS[idx];
}

export function payout(reels, bet) {
  const [a, b, c] = reels;
  if (a === b && b === c) return bet * PAYTABLE[a];
  const pairSym = a === b ? a : b === c ? b : a === c ? a : null;
  if (pairSym) return bet * (RARE_PAIR_SYMBOLS.includes(pairSym) ? RARE_PAIR_MULT : 1);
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
        pair: 1,
        rarePair: RARE_PAIR_MULT,
        rarePairSymbols: RARE_PAIR_SYMBOLS,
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
    if (!Number.isInteger(bet) || bet < MIN_BET || bet > MAX_BET) {
      fail(400, `bet doit être un entier entre ${MIN_BET} et ${MAX_BET}`);
    }
    const db = getDatabase();
    // Transaction : vérifier le solde, débiter et créditer d'un bloc, pour qu'un double clic ne passe pas en négatif.
    return db.transaction(() => {
      if (getBalance(user.id, db) < bet) fail(400, 'Solde de jetons insuffisant');
      const prevStreak = db.prepare('SELECT slot_streak FROM users WHERE id = ?').get(user.id)?.slot_streak ?? 0;
      const reels = Array.from({ length: 3 }, () => SYMBOLS[crypto.randomInt(SYMBOLS.length)]);
      const baseWin = payout(reels, bet);
      const multiplier = baseWin > 0 ? comboMultiplierForStreak(prevStreak) : 1;
      const win = baseWin * multiplier;
      const totalMultiplier = win > 0 ? Math.round(win / bet) : 0;
      const newStreak = baseWin > 0 ? prevStreak + 1 : 0;

      db.prepare('UPDATE users SET slot_streak = ? WHERE id = ?').run(newStreak, user.id);
      addTokens(user.id, -bet, 'slot', db);
      if (win > 0) addTokens(user.id, win, 'slot', db);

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
