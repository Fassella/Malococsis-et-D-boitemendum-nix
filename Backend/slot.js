import crypto from 'node:crypto';
import { getDatabase } from './db/database.js';
import { currentUser, fail } from './auth.js';
import { getBalance, addTokens } from './tokens.js';

// Machine à sous fictive : tirage côté serveur, mises en jetons virtuels uniquement.
export const SYMBOLS = ['vague', 'planche', 'coquillage', 'soleil', 'dauphin', 'phoque'];
// Gain pour 3 symboles identiques, en multiple de la mise. 2 identiques = mise remboursée.
export const PAYTABLE = { phoque: 50, dauphin: 20, planche: 10, vague: 5, coquillage: 5, soleil: 5 };
export const MIN_BET = 1;
export const MAX_BET = 100;
const DISCLAIMER = 'Jeu fictif : jetons virtuels, aucun argent réel.';

export function payout(reels, bet) {
  const [a, b, c] = reels;
  if (a === b && b === c) return bet * PAYTABLE[a];
  if (a === b || b === c || a === c) return bet;
  return 0;
}

export const slotRoutes = {
  async 'GET /api/slot'() {
    return { body: { symbols: SYMBOLS, paytable: PAYTABLE, pair: 1, minBet: MIN_BET, maxBet: MAX_BET, disclaimer: DISCLAIMER } };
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
      const reels = Array.from({ length: 3 }, () => SYMBOLS[crypto.randomInt(SYMBOLS.length)]);
      const win = payout(reels, bet);
      addTokens(user.id, -bet, 'slot', db);
      if (win > 0) addTokens(user.id, win, 'slot', db);
      return { body: { reels, bet, win, balance: getBalance(user.id, db), disclaimer: DISCLAIMER } };
    })();
  },
};
