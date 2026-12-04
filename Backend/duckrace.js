import crypto from 'node:crypto';
import { getDatabase } from './db/database.js';
import { currentUser, fail } from './auth.js';
import { checkPlayRate } from './tokens.js';
import { DISCLAIMER, MIN_BET, MAX_BET, checkBet, debit, settle } from './rounds.js';

// Course de canards : DUCKS canards en plastique descendent la rivière jusqu'à l'océan.
// On mise sur un canard ; s'il arrive premier, gain = mise × PAYOUT (RTP 95 %).
// Un seul coup : le serveur tire l'ordre d'arrivée, le front anime la course. Jeu fictif : jetons virtuels.
export const DUCKS = [
  { id: 0, name: 'Écume', color: '#EAC531' },
  { id: 1, name: 'Corail', color: '#ff7a59' },
  { id: 2, name: 'Lagon', color: '#2ec4b6' },
  { id: 3, name: 'Marée', color: '#1F47AC' },
  { id: 4, name: 'Galet', color: '#b9bfcd' },
  { id: 5, name: 'Algue', color: '#4ade80' },
];
export const PAYOUT = 5.7;

/** Ordre d'arrivée : mélange de Fisher-Yates avec le hasard cryptographique. */
export function drawOrder() {
  const order = DUCKS.map((d) => d.id);
  for (let i = order.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export const duckRaceRoutes = {
  async 'GET /api/duckrace'() {
    return {
      body: {
        ducks: DUCKS,
        payout: PAYOUT,
        rtp: Math.round((PAYOUT / DUCKS.length) * 1000) / 10,
        minBet: MIN_BET,
        maxBet: MAX_BET,
        disclaimer: DISCLAIMER,
      },
    };
  },

  async 'POST /api/duckrace/race'({ req, body }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    const { bet, duck } = body;
    checkBet(bet);
    if (!Number.isInteger(duck) || duck < 0 || duck >= DUCKS.length) {
      fail(400, `duck doit être un entier entre 0 et ${DUCKS.length - 1}`);
    }
    checkPlayRate(user.id);
    const db = getDatabase();
    return db.transaction(() => {
      debit(db, user.id, bet);
      const order = drawOrder();
      const win = order[0] === duck ? Math.floor(bet * PAYOUT) : 0;
      return { body: { bet, duck, order, winner: order[0], ...settle(db, user.id, 'duckrace', bet, win) } };
    })();
  },
};
