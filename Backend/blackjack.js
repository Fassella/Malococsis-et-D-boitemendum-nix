import crypto from 'node:crypto';
import { getDatabase } from './db/database.js';
import { currentUser, fail } from './auth.js';
import { checkPlayRate, getBalance } from './tokens.js';
import { DISCLAIMER, MIN_BET, MAX_BET, checkBet, loadRound, saveRound, startRound, debit, settle } from './rounds.js';

// Blackjack du lagon : règles classiques, sabot sans fin (chaque carte est tirée au hasard parmi 52).
// La banque tire jusqu'à 17 et reste sur tous les 17. Blackjack payé 3 pour 2. Doubler sur 2 cartes. Pas de split.
// Le serveur garde la carte cachée de la banque ; le front ne voit que la carte visible. Jeu fictif : jetons virtuels.
const GAME = 'blackjack';
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUITS = ['coquillage', 'vague', 'etoile', 'ancre']; // les « couleurs » du jeu, en thème océan

export function drawCard() {
  const n = crypto.randomInt(52);
  return { rank: RANKS[n % 13], suit: SUITS[Math.floor(n / 13)] };
}

/** Total d'une main : un as vaut 11 tant que la main ne dépasse pas 21, sinon 1. */
export function handTotal(cards) {
  let total = 0;
  let aces = 0;
  for (const { rank } of cards) {
    if (rank === 'A') {
      total += 11;
      aces++;
    } else {
      total += ['J', 'Q', 'K'].includes(rank) ? 10 : Number(rank);
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return total;
}

export const isBlackjack = (cards) => cards.length === 2 && handTotal(cards) === 21;

/** Résultat et gain (mise rendue comprise) d'une main terminée. */
export function outcome(player, dealer, staked) {
  const p = handTotal(player);
  const d = handTotal(dealer);
  if (p > 21) return { result: 'bust', win: 0 };
  if (isBlackjack(player) && !isBlackjack(dealer)) return { result: 'blackjack', win: Math.floor(staked * 2.5) };
  if (isBlackjack(dealer) && !isBlackjack(player)) return { result: 'lose', win: 0 };
  if (d > 21) return { result: 'dealer-bust', win: staked * 2 };
  if (p > d) return { result: 'win', win: staked * 2 };
  if (p === d) return { result: 'push', win: staked };
  return { result: 'lose', win: 0 };
}

function view(state, done) {
  const dealer = done ? state.dealer : state.dealer.slice(0, 1);
  return {
    status: done ? 'done' : 'playing',
    bet: state.bet,
    staked: state.staked,
    player: state.player,
    playerTotal: handTotal(state.player),
    dealer,
    dealerTotal: handTotal(dealer),
    canDouble: !done && state.player.length === 2,
  };
}

/** La banque joue puis la partie se ferme. */
function finish(db, userId, state) {
  if (handTotal(state.player) <= 21) {
    while (handTotal(state.dealer) < 17) state.dealer.push(drawCard());
  }
  const { result, win } = outcome(state.player, state.dealer, state.staked);
  return { body: { ...view(state, true), result, ...settle(db, userId, GAME, state.staked, win) } };
}

/** Partie en cours du joueur connecté, sinon 404. */
function current(req) {
  const user = currentUser(req) ?? fail(401, 'Non connecté');
  checkPlayRate(user.id);
  const db = getDatabase();
  const state = loadRound(db, user.id, GAME) ?? fail(404, 'Aucune main en cours : distribuez d’abord');
  return { user, db, state };
}

export const blackjackRoutes = {
  async 'GET /api/blackjack'({ req }) {
    const user = currentUser(req);
    const state = user ? loadRound(getDatabase(), user.id, GAME) : null;
    return {
      body: {
        minBet: MIN_BET,
        maxBet: MAX_BET,
        dealerStandsOn: 17,
        blackjackPays: 1.5,
        round: state ? view(state, false) : null,
        disclaimer: DISCLAIMER,
      },
    };
  },

  async 'POST /api/blackjack/deal'({ req, body }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    checkBet(body.bet);
    checkPlayRate(user.id);
    const db = getDatabase();
    return db.transaction(() => {
      const state = {
        bet: body.bet,
        staked: body.bet,
        player: [drawCard(), drawCard()],
        dealer: [drawCard(), drawCard()],
      };
      startRound(db, user.id, GAME, body.bet, state);
      // Blackjack d'un côté ou de l'autre : la main se termine tout de suite.
      if (isBlackjack(state.player) || isBlackjack(state.dealer)) return finish(db, user.id, state);
      return { body: { ...view(state, false), balance: getBalance(user.id, db), disclaimer: DISCLAIMER } };
    })();
  },

  async 'POST /api/blackjack/hit'({ req }) {
    const { user, db, state } = current(req);
    return db.transaction(() => {
      state.player.push(drawCard());
      if (handTotal(state.player) >= 21) return finish(db, user.id, state); // 21 : on reste d'office
      saveRound(db, user.id, GAME, state);
      return { body: view(state, false) };
    })();
  },

  async 'POST /api/blackjack/stand'({ req }) {
    const { user, db, state } = current(req);
    return db.transaction(() => finish(db, user.id, state))();
  },

  async 'POST /api/blackjack/double'({ req }) {
    const { user, db, state } = current(req);
    if (state.player.length !== 2) fail(400, 'On ne double que sur les 2 premières cartes');
    return db.transaction(() => {
      debit(db, user.id, state.bet);
      state.staked = state.bet * 2;
      state.player.push(drawCard());
      return finish(db, user.id, state);
    })();
  },
};
