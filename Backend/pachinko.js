import crypto from 'node:crypto';
import { getDatabase } from './db/database.js';
import { currentUser, fail } from './auth.js';
import { getBalance, addTokens, checkPlayRate } from './tokens.js';
import { addRankPoints, getRankPoints, rankForPoints, slotRankPoints } from './ranked.js';

// Pachinko : la bille rebondit sur ROWS rangées de clous, gauche ou droite à pile ou face.
// Le serveur tire le chemin ; le front ne fait que l'animer. Jeu fictif : jetons virtuels.
export const ROWS = 12;
// Une case par nombre de rebonds à droite (0 à 12). Symétrique, RTP théorique ~95,3 %.
export const MULTIPLIERS = [33, 11, 4, 2, 1.2, 0.5, 0.2, 0.5, 1.2, 2, 4, 11, 33];
export const MIN_BET = 1;
export const MAX_BALLS = 100;
const MAX_SAFE_BET = Math.floor(Number.MAX_SAFE_INTEGER / (MULTIPLIERS[0] * MAX_BALLS));
const DISCLAIMER = 'Jeu fictif : jetons virtuels, aucun argent réel.';

/** Chemin aléatoire : tableau de ROWS valeurs, 0 = gauche, 1 = droite. */
export function drawPath() {
  return Array.from({ length: ROWS }, () => crypto.randomInt(2));
}

export function slotForPath(path) {
  return path.reduce((sum, step) => sum + step, 0);
}

/** Gain arrondi à l'entier inférieur (les jetons sont entiers). */
export function payout(slot, bet) {
  return Math.floor(bet * MULTIPLIERS[slot]);
}

/** RTP théorique exact : somme des probabilités binomiales × multiplicateurs. */
export function theoreticalRtp() {
  let combinations = 1; // C(ROWS, 0)
  let rtp = 0;
  for (let k = 0; k <= ROWS; k++) {
    rtp += (combinations / 2 ** ROWS) * MULTIPLIERS[k];
    combinations = (combinations * (ROWS - k)) / (k + 1);
  }
  return Math.round(rtp * 1000) / 10;
}

export const pachinkoRoutes = {
  async 'GET /api/pachinko'() {
    return {
      body: {
        rows: ROWS,
        multipliers: MULTIPLIERS,
        rtp: theoreticalRtp(),
        minBet: MIN_BET,
        maxBalls: MAX_BALLS,
        disclaimer: DISCLAIMER,
      },
    };
  },

  async 'POST /api/pachinko/drop'({ req, body }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    const { bet } = body;
    const balls = body.balls ?? 1;
    if (!Number.isSafeInteger(bet) || bet < MIN_BET || bet > MAX_SAFE_BET) {
      fail(400, `bet doit être un entier supérieur ou égal à ${MIN_BET}`);
    }
    if (!Number.isInteger(balls) || balls < 1 || balls > MAX_BALLS) {
      fail(400, `balls doit être un entier entre 1 et ${MAX_BALLS}`);
    }
    checkPlayRate(user.id);
    const db = getDatabase();
    // Transaction : solde vérifié, mises débitées et gains crédités d'un bloc.
    return db.transaction(() => {
      const cost = bet * balls;
      if (getBalance(user.id, db) < cost) fail(400, 'Solde de jetons insuffisant');

      const drops = Array.from({ length: balls }, () => {
        const path = drawPath();
        const slot = slotForPath(path);
        return { path, slot, multiplier: MULTIPLIERS[slot], win: payout(slot, bet) };
      });
      const totalWin = drops.reduce((sum, d) => sum + d.win, 0);
      // Une seule ligne par lâcher (gain net) : la base, sauvegardée en entier à chaque lâcher, grossit moins vite.
      if (totalWin !== cost) addTokens(user.id, totalWin - cost, 'slot', db);

      // Points Ranked seulement pour les vrais gains (×2 et plus), pas pour les remboursements partiels.
      const rankPointsEarned = drops
        .filter((d) => d.multiplier >= 2)
        .reduce((sum, d) => sum + slotRankPoints(d.win, 1), 0);
      const rank =
        rankPointsEarned > 0
          ? addRankPoints(user.id, rankPointsEarned, 'slot', db)
          : { ...rankForPoints(getRankPoints(user.id, db)), pointsEarned: 0, promoted: false };

      return {
        body: {
          bet,
          balls,
          cost,
          drops,
          totalWin,
          balance: getBalance(user.id, db),
          rankPointsEarned,
          rank,
          disclaimer: DISCLAIMER,
        },
      };
    })();
  },
};
