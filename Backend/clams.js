import crypto from 'node:crypto';
import { getDatabase } from './db/database.js';
import { currentUser, fail } from './auth.js';
import { checkPlayRate, getBalance } from './tokens.js';
import { DISCLAIMER, MIN_BET, MAX_BET, checkBet, loadRound, saveRound, startRound, settle } from './rounds.js';

// Pyramide des palourdes : 5 étages de 5 palourdes à 1 palourde dorée au sommet (×20 à 1 chance sur 2).
const GAME = 'clams';

export const LEVELS = [
  { level: 1, clams: 5, bombs: 1, winChance: 4 / 5, multiplier: 1.2 },
  { level: 2, clams: 4, bombs: 1, winChance: 3 / 4, multiplier: 1.6 },
  { level: 3, clams: 3, bombs: 1, winChance: 2 / 3, multiplier: 2.4 },
  { level: 4, clams: 2, bombs: 1, winChance: 1 / 2, multiplier: 4.8 },
  { level: 5, clams: 1, bombs: 1, winChance: 1 / 2, multiplier: 20, coinFlip: true },
];

export const payout = (level, bet) => Math.floor(bet * LEVELS[level - 1].multiplier);

function drawBombs(cfg) {
  if (cfg.coinFlip) return crypto.randomInt(2) === 0 ? [] : [0];
  const indices = Array.from({ length: cfg.clams }, (_, i) => i);
  const bombs = [];
  for (let i = 0; i < cfg.bombs; i++) {
    const pos = crypto.randomInt(indices.length);
    bombs.push(indices.splice(pos, 1)[0]);
  }
  return bombs.sort((a, b) => a - b);
}

function view(state) {
  const cur = state.level ? LEVELS[state.level - 1] : null;
  const next = state.level < LEVELS.length ? LEVELS[state.level] : null;
  return {
    status: 'playing',
    bet: state.bet,
    level: state.level,
    multiplier: cur ? cur.multiplier : 0,
    nextMultiplier: next ? next.multiplier : null,
    cashout: state.level ? payout(state.level, state.bet) : 0,
    history: state.history || [],
  };
}

function current(req) {
  const user = currentUser(req) ?? fail(401, 'Non connecté');
  checkPlayRate(user.id);
  const db = getDatabase();
  const state = loadRound(db, user.id, GAME) ?? fail(404, 'Aucune partie de palourdes en cours');
  return { user, db, state };
}

export const clamsRoutes = {
  async 'GET /api/clams'({ req }) {
    const user = currentUser(req);
    const state = user ? loadRound(getDatabase(), user.id, GAME) : null;
    return {
      body: {
        levels: LEVELS,
        minBet: MIN_BET,
        maxBet: MAX_BET,
        round: state ? view(state) : null,
        disclaimer: DISCLAIMER,
      },
    };
  },

  async 'POST /api/clams/start'({ req, body }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    checkBet(body.bet);
    checkPlayRate(user.id);
    const db = getDatabase();
    return db.transaction(() => {
      const state = { bet: body.bet, level: 0, history: [] };
      startRound(db, user.id, GAME, body.bet, state);
      return { body: { ...view(state), balance: getBalance(user.id, db), disclaimer: DISCLAIMER } };
    })();
  },

  async 'POST /api/clams/pick'({ req, body }) {
    const { user, db, state } = current(req);
    const cfg = LEVELS[state.level];
    if (!cfg) fail(400, 'La pyramide est déjà terminée');
    const { index } = body;
    if (!Number.isInteger(index) || index < 0 || index >= cfg.clams) {
      fail(400, `index doit être un entier entre 0 et ${cfg.clams - 1}`);
    }
    return db.transaction(() => {
      const bombs = drawBombs(cfg);
      state.history.push({ level: cfg.level, picked: index, bombs });
      if (bombs.includes(index)) {
        return {
          body: {
            ...view(state),
            status: 'boom',
            hitLevel: cfg.level,
            picked: index,
            bombs,
            ...settle(db, user.id, GAME, state.bet, 0),
          },
        };
      }
      state.level += 1;
      if (state.level === LEVELS.length) {
        const win = payout(LEVELS.length, state.bet);
        return {
          body: {
            ...view(state),
            status: 'won',
            nextMultiplier: null,
            picked: index,
            bombs,
            ...settle(db, user.id, GAME, state.bet, win),
          },
        };
      }
      saveRound(db, user.id, GAME, state);
      return { body: { ...view(state), picked: index, bombs } };
    })();
  },

  async 'POST /api/clams/cashout'({ req }) {
    const { user, db, state } = current(req);
    if (state.level < 1) fail(400, 'Ouvrez au moins une palourde avant d’encaisser');
    return db.transaction(() => {
      const win = payout(state.level, state.bet);
      return {
        body: {
          ...view(state),
          status: 'cashed',
          nextMultiplier: null,
          ...settle(db, user.id, GAME, state.bet, win),
        },
      };
    })();
  },
};
