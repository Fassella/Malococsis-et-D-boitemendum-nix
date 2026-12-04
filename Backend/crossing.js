import crypto from 'node:crypto';
import { getDatabase } from './db/database.js';
import { currentUser, fail } from './auth.js';
import { checkPlayRate, getBalance } from './tokens.js';
import { DISCLAIMER, MIN_BET, MAX_BET, checkBet, loadRound, saveRound, startRound, settle } from './rounds.js';

// Traversée de la tortue : la bébé tortue traverse LANES couloirs de jet-skis pour rejoindre le large.
// À chaque couloir, elle passe avec une chance sur SURVIVE_PCT ; le multiplicateur monte à chaque couloir.
// On encaisse quand on veut ; touchée, la mise est perdue. Le serveur tire chaque couloir. Jeu fictif : jetons virtuels.
const GAME = 'crossing';
export const LANES = 10;
export const SURVIVE_PCT = 75;
const RTP = 0.96;

// Multiplicateur après k couloirs franchis : RTP / (chance de passer)^k, arrondi au centième inférieur.
export const MULTIPLIERS = Array.from({ length: LANES }, (_, i) =>
  Math.floor((100 * RTP) / (SURVIVE_PCT / 100) ** (i + 1)) / 100,
);

export const payout = (lanes, bet) => Math.floor(bet * MULTIPLIERS[lanes - 1]);

function view(state) {
  return {
    status: 'playing',
    bet: state.bet,
    lane: state.lane,
    multiplier: state.lane ? MULTIPLIERS[state.lane - 1] : 0,
    nextMultiplier: MULTIPLIERS[state.lane],
    cashout: state.lane ? payout(state.lane, state.bet) : 0,
  };
}

function current(req) {
  const user = currentUser(req) ?? fail(401, 'Non connecté');
  checkPlayRate(user.id);
  const db = getDatabase();
  const state = loadRound(db, user.id, GAME) ?? fail(404, 'Aucune traversée en cours');
  return { user, db, state };
}

function cashout(db, userId, state) {
  const win = payout(state.lane, state.bet);
  return {
    body: {
      ...view(state),
      status: 'cashed',
      nextMultiplier: null,
      ...settle(db, userId, GAME, state.bet, win),
    },
  };
}

export const crossingRoutes = {
  async 'GET /api/crossing'({ req }) {
    const user = currentUser(req);
    const state = user ? loadRound(getDatabase(), user.id, GAME) : null;
    return {
      body: {
        lanes: LANES,
        survivePct: SURVIVE_PCT,
        multipliers: MULTIPLIERS,
        rtp: RTP * 100,
        minBet: MIN_BET,
        maxBet: MAX_BET,
        round: state ? view(state) : null,
        disclaimer: DISCLAIMER,
      },
    };
  },

  async 'POST /api/crossing/start'({ req, body }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    checkBet(body.bet);
    checkPlayRate(user.id);
    const db = getDatabase();
    return db.transaction(() => {
      const state = { bet: body.bet, lane: 0 };
      startRound(db, user.id, GAME, body.bet, state);
      return { body: { ...view(state), balance: getBalance(user.id, db), disclaimer: DISCLAIMER } };
    })();
  },

  async 'POST /api/crossing/step'({ req }) {
    const { user, db, state } = current(req);
    return db.transaction(() => {
      if (crypto.randomInt(100) >= SURVIVE_PCT) {
        return {
          body: {
            ...view(state),
            status: 'hit',
            hitLane: state.lane + 1,
            ...settle(db, user.id, GAME, state.bet, 0),
          },
        };
      }
      state.lane++;
      if (state.lane === LANES) return cashout(db, user.id, state); // arrivée au large : encaissé d'office
      saveRound(db, user.id, GAME, state);
      return { body: view(state) };
    })();
  },

  async 'POST /api/crossing/cashout'({ req }) {
    const { user, db, state } = current(req);
    if (state.lane === 0) fail(400, 'Franchissez au moins un couloir avant d’encaisser');
    return db.transaction(() => cashout(db, user.id, state))();
  },
};
