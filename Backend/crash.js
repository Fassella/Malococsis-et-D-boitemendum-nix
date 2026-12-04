import crypto from 'node:crypto';
import { getDatabase } from './db/database.js';
import { currentUser, fail } from './auth.js';
import { checkPlayRate, getBalance } from './tokens.js';
import { DISCLAIMER, MIN_BET, MAX_BET, checkBet, loadRound, startRound, settle } from './rounds.js';

// La grosse vague : la planche monte sur la vague, le multiplicateur grimpe avec le temps,
// et il faut descendre (encaisser) avant la chute. Le point de chute est tiré au départ et reste
// sur le serveur ; l'heure du serveur fait foi pour le multiplicateur encaissé. Jeu fictif : jetons virtuels.
const GAME = 'crash';
export const GROWTH = 0.12; // multiplicateur = e^(GROWTH × secondes) : ×2 vers 5,8 s, ×10 vers 19 s
export const MAX_MULTIPLIER = 100;
const RTP = 0.96;

/** Multiplicateur atteint après ms millisecondes, arrondi au centième inférieur. */
export function multiplierAt(ms) {
  return Math.floor(100 * Math.exp((GROWTH * Math.max(0, ms)) / 1000)) / 100;
}

/**
 * Point de chute : P(chute après ×m) = RTP / m, donc encaisser à ×m rapporte en moyenne RTP × la mise.
 * 4 % des vagues tombent tout de suite (×1,00).
 */
export function drawCrashPoint(u = crypto.randomInt(100_000_000) / 100_000_000) {
  const point = Math.floor((100 * RTP) / (1 - u)) / 100;
  return Math.min(MAX_MULTIPLIER, Math.max(1, point));
}

function current(req) {
  const user = currentUser(req) ?? fail(401, 'Non connecté');
  const db = getDatabase();
  const state = loadRound(db, user.id, GAME) ?? fail(404, 'Aucune vague en cours');
  return { user, db, state };
}

function crashed(state) {
  return {
    status: 'crashed',
    bet: state.bet,
    crashPoint: state.crashPoint,
    crashAtMs: Math.ceil((1000 * Math.log(state.crashPoint)) / GROWTH),
  };
}

export const crashRoutes = {
  // Avec une vague en cours : où elle en est. Le front l'interroge pour savoir si elle est tombée
  // (lecture seule, la partie perdue est fermée au prochain départ).
  async 'GET /api/crash'({ req }) {
    const user = currentUser(req);
    const state = user ? loadRound(getDatabase(), user.id, GAME) : null;
    let round = null;
    if (state) {
      const elapsedMs = Date.now() - state.startedAt;
      const multiplier = multiplierAt(elapsedMs);
      round = multiplier >= state.crashPoint ? crashed(state) : { status: 'riding', bet: state.bet, elapsedMs, multiplier };
    }
    return {
      body: {
        growth: GROWTH,
        maxMultiplier: MAX_MULTIPLIER,
        rtp: RTP * 100,
        minBet: MIN_BET,
        maxBet: MAX_BET,
        round,
        disclaimer: DISCLAIMER,
      },
    };
  },

  async 'POST /api/crash/start'({ req, body }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    checkBet(body.bet);
    checkPlayRate(user.id);
    const db = getDatabase();
    return db.transaction(() => {
      startRound(db, user.id, GAME, body.bet, { bet: body.bet, startedAt: Date.now(), crashPoint: drawCrashPoint() });
      return {
        body: { status: 'riding', bet: body.bet, elapsedMs: 0, multiplier: 1, balance: getBalance(user.id, db), disclaimer: DISCLAIMER },
      };
    })();
  },

  async 'POST /api/crash/cashout'({ req }) {
    const { user, db, state } = current(req);
    checkPlayRate(user.id);
    const multiplier = multiplierAt(Date.now() - state.startedAt);
    return db.transaction(() => {
      if (multiplier >= state.crashPoint) {
        return { body: { ...crashed(state), ...settle(db, user.id, GAME, state.bet, 0) } };
      }
      const win = Math.floor(state.bet * multiplier);
      return {
        body: { status: 'cashed', bet: state.bet, multiplier, crashPoint: state.crashPoint, ...settle(db, user.id, GAME, state.bet, win) },
      };
    })();
  },
};
