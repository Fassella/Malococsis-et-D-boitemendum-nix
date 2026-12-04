/* Mode démo : faux back en localStorage, chargé par api.js seulement quand aucun serveur ne répond.
   Il suit le contrat de Backend/ROUTES.md (mêmes routes, mêmes réponses, mêmes erreurs).
   Comptes de test : surfeur / surfeur123 et surfrider / admin123. */
(function () {
  'use strict';

  const KEY = 'surfwatch-demo';
  const VERSION = 3;
  const SPOTS = [
    ['La Côte des Basques', 'Biarritz', 43.4777, -1.5674],
    ['La Grande Plage', 'Biarritz', 43.4847, -1.5592],
    ['Les Cavaliers', 'Anglet', 43.5265, -1.5272],
    ['Hossegor La Nord', 'Soorts-Hossegor', 43.6745, -1.4436],
    ['La Gravière', 'Hossegor', 43.6583, -1.4442],
    ['Lacanau Océan', 'Lacanau', 45.001, -1.2041],
    ['Le Porge', 'Le Porge', 44.8936, -1.2195],
    ['La Torche', 'Plomeur', 47.8389, -4.3486],
    ['Siouville', 'Siouville-Hague', 49.5578, -1.8433],
    ['Vieux-Boucau', 'Vieux-Boucau-les-Bains', 43.7896, -1.406],
  ];
  const TYPES = ['plastique', 'hydrocarbures', 'eaux_usees', 'algues', 'mousse', 'odeur', 'autre'];
  const SYMPTOMS = [
    null,
    null,
    null,
    null,
    'otite',
    'maux de ventre',
    'irritation cutanée',
    'yeux irrités',
  ];
  const DISCLAIMER = 'Jeu fictif : jetons virtuels, aucun argent réel.';
  const PACHINKO = {
    rows: 12,
    multipliers: [33, 11, 4, 2, 1.2, 0.5, 0.2, 0.5, 1.2, 2, 4, 11, 33],
    rtp: 95.3,
    minBet: 1,
    maxBalls: 100,
    disclaimer: 'Jeu fictif : jetons virtuels, aucun argent réel.',
  };
  const SLOT = {
    symbols: ['vague', 'planche', 'coquillage', 'soleil', 'dauphin', 'phoque'],
    paytable: { phoque: 50, dauphin: 20, planche: 10, vague: 5, coquillage: 5, soleil: 5 },
    pair: 1,
    minBet: 1,
    maxBet: 100,
    disclaimer: DISCLAIMER,
  };
  const SESSION_REWARD = 10,
    WELCOME = 100,
    BET_SESSIONS = 3;
  const NUMBERS = [
    'zéro',
    'un',
    'deux',
    'trois',
    'quatre',
    'cinq',
    'six',
    'sept',
    'huit',
    'neuf',
    'dix',
    'onze',
    'douze',
    'treize',
    'quatorze',
    'quinze',
    'seize',
    'dix-sept',
    'dix-huit',
  ];

  const fail = (status, message) => {
    throw Object.assign(new Error(message), { status });
  };
  const now = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
  const today = () => new Date().toISOString().slice(0, 10);
  const round1 = (n) => Math.round(n * 10) / 10;
  const avgRating = (list) => {
    const rated = list.filter((s) => s.water_rating != null);
    return rated.length
      ? round1(rated.reduce((a, s) => a + s.water_rating, 0) / rated.length)
      : null;
  };

  /* ---------- Stockage ---------- */
  function load() {
    let db = null;
    try {
      db = JSON.parse(localStorage.getItem(KEY));
    } catch (_) {
      /* données abîmées : on repart de zéro */
    }
    return db && db.v === VERSION ? db : seed();
  }
  const save = (db) => localStorage.setItem(KEY, JSON.stringify(db));

  function seed() {
    const db = {
      v: VERSION,
      ids: 100,
      me: null,
      users: [],
      spots: [],
      sessions: [],
      tokens: [],
      bets: [],
      captchas: {},
    };
    SPOTS.forEach(([name, city, latitude, longitude], i) =>
      db.spots.push({ id: i + 1, name, city, latitude, longitude }),
    );
    db.users.push({
      id: 1,
      username: 'surfeur',
      password: 'surfeur123',
      role: 'surfer',
      created_at: '2026-09-01 10:00:00',
    });
    db.users.push({
      id: 2,
      username: 'surfrider',
      password: 'admin123',
      role: 'admin',
      created_at: '2026-09-01 10:00:00',
    });
    db.tokens.push({
      user_id: 1,
      amount: WELCOME,
      reason: 'bonus',
      created_at: '2026-09-01 10:00:00',
    });
    let r = 7;
    const rand = () => (r = (r * 9301 + 49297) % 233280) / 233280;
    for (let i = 0; i < 50; i++) {
      const spot = db.spots[Math.floor(rand() * db.spots.length)];
      const date = new Date(2026, 5 + Math.floor(rand() * 6), 1 + Math.floor(rand() * 28))
        .toISOString()
        .slice(0, 10);
      const pollutions = TYPES.filter(() => rand() < 0.06);
      db.sessions.push({
        id: i + 1,
        user_id: 1,
        spot_id: spot.id,
        date,
        duration_min: 30 + Math.floor(rand() * 8) * 15,
        water_rating: Math.max(1, Math.min(5, 5 - pollutions.length - Math.floor(rand() * 2))),
        symptoms: SYMPTOMS[Math.floor(rand() * SYMPTOMS.length)],
        pollutions,
        created_at: date + ' 18:00:00',
      });
      db.tokens.push({
        user_id: 1,
        amount: SESSION_REWARD,
        reason: 'session',
        created_at: date + ' 18:00:00',
      });
    }
    save(db);
    return db;
  }

  const spotOf = (db, id) => db.spots.find((s) => s.id === id) || {};
  const balance = (db, uid) =>
    db.tokens.filter((t) => t.user_id === uid).reduce((a, t) => a + t.amount, 0);
  const pubUser = (u) => ({ id: u.id, username: u.username, role: u.role });
  const sessionOut = (db, s) => ({
    ...s,
    spot_name: spotOf(db, s.spot_id).name,
    city: spotOf(db, s.spot_id).city,
  });
  const betOut = (db, b) => ({
    ...b,
    spot_name: spotOf(db, b.spot_id).name,
    city: spotOf(db, b.spot_id).city,
  });
  const isPolluted = (s) =>
    s.pollutions.length > 0 || (s.water_rating != null && s.water_rating <= 2);
  const filtered = (db, q) =>
    db.sessions.filter(
      (s) =>
        (!q.get('spot_id') || String(s.spot_id) === q.get('spot_id')) &&
        (!q.get('from') || s.date >= q.get('from')) &&
        (!q.get('to') || s.date <= q.get('to')),
    );

  function resolveBet(db, b, outcome) {
    b.status = b.prediction === outcome ? 'gagne' : 'perdu';
    b.payout = b.status === 'gagne' ? b.amount * 2 : 0;
    b.resolved_at = now();
    if (b.payout)
      db.tokens.push({ user_id: b.user_id, amount: b.payout, reason: 'bet', created_at: now() });
  }

  /* ---------- Captcha (même format que le back) ---------- */
  function makeMaze(w, h) {
    const grid = Array.from({ length: h }, () => Array(w).fill(15));
    const seen = new Set(['0,0']);
    const stack = [[0, 0]];
    const MOVES = [
      [0, -1, 1, 4],
      [1, 0, 2, 8],
      [0, 1, 4, 1],
      [-1, 0, 8, 2],
    ];
    while (stack.length) {
      const [x, y] = stack[stack.length - 1];
      const next = MOVES.filter(
        ([dx, dy]) =>
          x + dx >= 0 &&
          y + dy >= 0 &&
          x + dx < w &&
          y + dy < h &&
          !seen.has(x + dx + ',' + (y + dy)),
      );
      if (!next.length) {
        stack.pop();
        continue;
      }
      const [dx, dy, wall, opposite] = next[Math.floor(Math.random() * next.length)];
      grid[y][x] &= ~wall;
      grid[y + dy][x + dx] &= ~opposite;
      seen.add(x + dx + ',' + (y + dy));
      stack.push([x + dx, y + dy]);
    }
    return grid;
  }
  function validPath(grid, path) {
    if (!Array.isArray(path) || path.length < 2 || path.length > 500) return false;
    const h = grid.length,
      w = grid[0].length;
    const last = path[path.length - 1];
    if (path[0][0] !== 0 || path[0][1] !== 0 || last[0] !== w - 1 || last[1] !== h - 1)
      return false;
    const WALL = { '0,-1': 1, '1,0': 2, '0,1': 4, '-1,0': 8 };
    for (let i = 1; i < path.length; i++) {
      const [x, y] = path[i - 1];
      const wall = WALL[path[i][0] - x + ',' + (path[i][1] - y)];
      if (!wall || grid[y][x] & wall) return false;
    }
    return true;
  }
  function checkCaptcha(db, c) {
    const entry = c && typeof c.id === 'string' && db.captchas[c.id];
    if (!entry) fail(400, 'Captcha manquant, invalide ou déjà utilisé : demandez-en un nouveau');
    delete db.captchas[c.id];
    if (entry.expires < Date.now()) fail(400, 'Captcha expiré : demandez-en un nouveau');
    const ok =
      entry.type === 'maze'
        ? validPath(entry.grid, c.path)
        : typeof c.answer === 'string' && entry.answers.includes(c.answer.trim().toLowerCase());
    if (!ok) fail(400, 'Captcha incorrect : demandez-en un nouveau');
  }


  /* ---------- Jeux en plusieurs coups (même contrat que Backend/blackjack.js, crossing.js, crash.js, duckrace.js) ---------- */
  const CARD_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const CARD_SUITS = ['coquillage', 'vague', 'etoile', 'ancre'];
  const drawCard = () => {
    const n = Math.floor(Math.random() * 52);
    return { rank: CARD_RANKS[n % 13], suit: CARD_SUITS[Math.floor(n / 13)] };
  };
  function handTotal(cards) {
    let total = 0;
    let aces = 0;
    for (const { rank } of cards) {
      if (rank === 'A') {
        total += 11;
        aces++;
      } else total += ['J', 'Q', 'K'].includes(rank) ? 10 : Number(rank);
    }
    while (total > 21 && aces > 0) {
      total -= 10;
      aces--;
    }
    return total;
  }
  const isBlackjack = (cards) => cards.length === 2 && handTotal(cards) === 21;
  function bjOutcome(player, dealer, staked) {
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
  function bjView(st, done) {
    const dealer = done ? st.dealer : st.dealer.slice(0, 1);
    return {
      status: done ? 'done' : 'playing',
      bet: st.bet,
      staked: st.staked,
      player: st.player,
      playerTotal: handTotal(st.player),
      dealer,
      dealerTotal: handTotal(dealer),
      canDouble: !done && st.player.length === 2,
    };
  }
  const CROSSING = {
    lanes: 10,
    survivePct: 75,
    multipliers: Array.from({ length: 10 }, (_, i) => Math.floor(96 / 0.75 ** (i + 1)) / 100),
    rtp: 96,
  };
  const crashMultAt = (ms) => Math.floor(100 * Math.exp((0.12 * Math.max(0, ms)) / 1000)) / 100;
  const DUCKS = [
    { id: 0, name: 'Écume', color: '#EAC531' },
    { id: 1, name: 'Corail', color: '#ff7a59' },
    { id: 2, name: 'Lagon', color: '#2ec4b6' },
    { id: 3, name: 'Marée', color: '#1F47AC' },
    { id: 4, name: 'Galet', color: '#b9bfcd' },
    { id: 5, name: 'Algue', color: '#4ade80' },
  ];

  /* ---------- Routes ---------- */
  async function handle(method, fullPath, body) {
    await new Promise((r) => setTimeout(r, 80)); // latence simulée
    body = body || {};
    const db = load();
    const [path, query] = fullPath.split('?');
    const q = new URLSearchParams(query || '');
    const me = db.users.find((u) => u.id === db.me) || null;
    const needAuth = () => me || fail(401, 'Non connecté');
    const needAdmin = () =>
      needAuth().role === 'admin' ? me : fail(403, 'Accès réservé aux administrateurs');
    const id = Number((path.match(/\/(\d+)$/) || [])[1]);
    const route = method + ' ' + path.replace(/\/\d+$/, '/:id');
    let out = null;

    switch (route) {
      case 'GET /api/captcha': {
        const cid = Math.random().toString(36).slice(2);
        if (q.get('type') === 'question') {
          const a = 1 + Math.floor(Math.random() * 9),
            b = 1 + Math.floor(Math.random() * 9);
          db.captchas[cid] = {
            type: 'question',
            answers: [String(a + b), NUMBERS[a + b]],
            expires: Date.now() + 300000,
          };
          out = {
            id: cid,
            type: 'question',
            question: `Combien font ${NUMBERS[a]} plus ${NUMBERS[b]} ? Répondez en chiffres ou en lettres.`,
            expires_in: 300,
          };
        } else {
          const grid = makeMaze(8, 8);
          db.captchas[cid] = { type: 'maze', grid, expires: Date.now() + 300000 };
          out = {
            id: cid,
            type: 'maze',
            width: 8,
            height: 8,
            grid,
            walls: { top: 1, right: 2, bottom: 4, left: 8 },
            start: [0, 0],
            end: [7, 7],
            expires_in: 300,
          };
        }
        break;
      }
      case 'POST /api/auth/register': {
        const username = String(body.username || '').trim();
        if (!/^[\w.-]{3,30}$/.test(username))
          fail(400, 'Pseudo invalide (3 à 30 caractères : lettres, chiffres, . _ -)');
        if (String(body.password || '').length < 8)
          fail(400, 'Mot de passe trop court (8 caractères minimum)');
        checkCaptcha(db, body.captcha);
        save(db); // le captcha est consommé même si la suite échoue
        if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase()))
          fail(409, 'Ce pseudo est déjà pris');
        const u = {
          id: ++db.ids,
          username,
          password: body.password,
          role: 'surfer',
          created_at: now(),
        };
        db.users.push(u);
        db.tokens.push({ user_id: u.id, amount: WELCOME, reason: 'bonus', created_at: now() });
        db.me = u.id;
        out = pubUser(u);
        break;
      }
      case 'POST /api/auth/login': {
        const u = db.users.find(
          (x) =>
            x.username.toLowerCase() === String(body.username || '').toLowerCase() &&
            x.password === body.password,
        );
        if (!u) fail(401, 'Pseudo ou mot de passe incorrect');
        db.me = u.id;
        out = pubUser(u);
        break;
      }
      case 'POST /api/auth/logout':
        db.me = null;
        break;
      case 'GET /api/auth/me':
        out = pubUser(needAuth());
        break;

      case 'GET /api/spots':
        out = db.spots
          .map((s) => {
            const list = db.sessions.filter((x) => x.spot_id === s.id);
            return { ...s, sessions_count: list.length, avg_water_rating: avgRating(list) };
          })
          .sort((a, b) => a.name.localeCompare(b.name));
        break;
      case 'GET /api/spots/:id': {
        const s = db.spots.find((x) => x.id === id) || fail(404, 'Spot introuvable');
        const spotSessions = db.sessions.filter((x) => x.spot_id === s.id);
        const counts = {};
        spotSessions.forEach((x) =>
          x.pollutions.forEach((t) => {
            counts[t] = (counts[t] || 0) + 1;
          }),
        );
        const recent_ratings = spotSessions
          .filter((x) => x.water_rating != null)
          .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id))
          .slice(0, 5)
          .map((x) => ({
            date: x.date,
            water_rating: x.water_rating,
            duration_min: x.duration_min,
            pollutions: x.pollutions.slice(),
          }));
        out = {
          ...s,
          sessions_count: spotSessions.length,
          avg_water_rating: avgRating(spotSessions),
          pollutions: Object.entries(counts)
            .map(([type, count]) => ({ type, count }))
            .sort((a, b) => b.count - a.count),
          recent_ratings,
        };
        break;
      }
      case 'GET /api/pollution-types':
        out = TYPES;
        break;

      case 'GET /api/sessions':
        needAuth();
        out = db.sessions
          .filter((s) => s.user_id === me.id)
          .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
          .map((s) => sessionOut(db, s));
        break;
      case 'GET /api/sessions/:id': {
        needAuth();
        const s =
          db.sessions.find((x) => x.id === id && (x.user_id === me.id || me.role === 'admin')) ||
          fail(404, 'Session introuvable');
        out = sessionOut(db, s);
        break;
      }
      case 'POST /api/sessions': {
        needAuth();
        if (!Number.isInteger(body.spot_id)) fail(400, 'spot_id doit être un entier');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date || ''))
          fail(400, 'date invalide : format AAAA-MM-JJ');
        if (body.date > today()) fail(400, 'date dans le futur');
        if (
          !(
            Number.isInteger(body.duration_min) &&
            body.duration_min >= 1 &&
            body.duration_min <= 1440
          )
        )
          fail(400, 'duration_min doit être un entier entre 1 et 1440');
        if (
          body.water_rating != null &&
          !(Number.isInteger(body.water_rating) && body.water_rating >= 1 && body.water_rating <= 5)
        )
          fail(400, 'water_rating doit être un entier entre 1 et 5');
        if (
          body.symptoms != null &&
          (typeof body.symptoms !== 'string' || body.symptoms.length > 500)
        )
          fail(400, 'symptoms : texte de 500 caractères maximum');
        const pollutions = [...new Set(body.pollutions || [])];
        if (pollutions.some((t) => !TYPES.includes(t)))
          fail(400, `pollutions doit être une liste parmi : ${TYPES.join(', ')}`);
        if (!db.spots.some((s) => s.id === body.spot_id)) fail(400, 'Spot introuvable');
        // Comme le back : seuls les champs du contrat sont gardés.
        const s = {
          id: ++db.ids,
          user_id: me.id,
          spot_id: body.spot_id,
          date: body.date,
          duration_min: body.duration_min,
          water_rating: body.water_rating ?? null,
          symptoms: (body.symptoms || '').trim() || null,
          pollutions,
          created_at: now(),
        };
        db.sessions.push(s);
        db.tokens.push({
          user_id: me.id,
          amount: SESSION_REWARD,
          reason: 'session',
          created_at: now(),
        });
        db.bets
          .filter((b) => b.spot_id === s.spot_id && b.status === 'en_cours')
          .forEach((b) => {
            b.sessions_counted++;
            b.polluted = (b.polluted || 0) + (isPolluted(s) ? 1 : 0);
            if (b.sessions_counted >= b.sessions_needed)
              resolveBet(db, b, b.polluted * 2 >= b.sessions_counted ? 'polluee' : 'propre');
          });
        out = { ...sessionOut(db, s), tokens_earned: SESSION_REWARD };
        break;
      }

      case 'GET /api/tokens':
        needAuth();
        out = {
          balance: balance(db, me.id),
          history: db.tokens
            .filter((t) => t.user_id === me.id)
            .map(({ amount, reason, created_at }) => ({ amount, reason, created_at }))
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
            .slice(0, 20),
        };
        break;
      case 'GET /api/slot':
        out = SLOT;
        break;
      case 'POST /api/slot/spin': {
        needAuth();
        const bet = body.bet;
        if (!(Number.isInteger(bet) && bet >= SLOT.minBet && bet <= SLOT.maxBet))
          fail(400, `Mise entre ${SLOT.minBet} et ${SLOT.maxBet} jetons`);
        if (balance(db, me.id) < bet) fail(400, 'Solde insuffisant');
        const reels = [0, 1, 2].map(
          () => SLOT.symbols[Math.floor(Math.random() * SLOT.symbols.length)],
        );
        const [a, b, c] = reels;
        const win =
          a === b && b === c
            ? bet * SLOT.paytable[a]
            : a === b || b === c || a === c
              ? bet * SLOT.pair
              : 0;
        db.tokens.push({ user_id: me.id, amount: -bet, reason: 'slot', created_at: now() });
        if (win) db.tokens.push({ user_id: me.id, amount: win, reason: 'slot', created_at: now() });
        out = { reels, bet, win, balance: balance(db, me.id), disclaimer: DISCLAIMER };
        break;
      }

      // Pachinko : même contrat que Backend/pachinko.js (12 rangées, une case par rebond à droite).
      case 'GET /api/pachinko':
        out = PACHINKO;
        break;
      case 'POST /api/pachinko/drop': {
        needAuth();
        const bet = body.bet;
        const balls = body.balls ?? 1;
        if (!(Number.isInteger(bet) && bet >= 1)) fail(400, 'Mise invalide');
        if (!(Number.isInteger(balls) && balls >= 1 && balls <= PACHINKO.maxBalls)) fail(400, 'Nombre de billes invalide');
        const cost = bet * balls;
        if (balance(db, me.id) < cost) fail(400, 'Solde insuffisant');
        const drops = Array.from({ length: balls }, () => {
          const path = Array.from({ length: PACHINKO.rows }, () => (Math.random() < 0.5 ? 0 : 1));
          const slot = path.reduce((s, v) => s + v, 0);
          const multiplier = PACHINKO.multipliers[slot];
          return { path, slot, multiplier, win: Math.floor(bet * multiplier) };
        });
        const totalWin = drops.reduce((s, d) => s + d.win, 0);
        db.tokens.push({ user_id: me.id, amount: -cost, reason: 'slot', created_at: now() });
        if (totalWin) db.tokens.push({ user_id: me.id, amount: totalWin, reason: 'slot', created_at: now() });
        out = { bet, balls, cost, drops, totalWin, balance: balance(db, me.id), rankPointsEarned: 0, disclaimer: DISCLAIMER };
        break;
      }

      // Blackjack, traversée, grosse vague, course de canards : parties gardées dans db.rounds.
      case 'GET /api/blackjack': {
        const st = me && (db.rounds || {})[`${me.id}:blackjack`];
        out = { minBet: 1, dealerStandsOn: 17, blackjackPays: 1.5, round: st ? bjView(st, false) : null, disclaimer: DISCLAIMER };
        break;
      }
      case 'POST /api/blackjack/deal':
      case 'POST /api/blackjack/hit':
      case 'POST /api/blackjack/stand':
      case 'POST /api/blackjack/double': {
        needAuth();
        db.rounds = db.rounds || {};
        const key = `${me.id}:blackjack`;
        let st = db.rounds[key];
        const action = path.split('/').pop();
        if (action === 'deal') {
          const bet = body.bet;
          if (!(Number.isInteger(bet) && bet >= 1)) fail(400, 'Mise invalide');
          if (balance(db, me.id) < bet) fail(400, 'Solde insuffisant');
          db.tokens.push({ user_id: me.id, amount: -bet, reason: 'slot', created_at: now() });
          st = { bet, staked: bet, player: [drawCard(), drawCard()], dealer: [drawCard(), drawCard()] };
        } else if (!st) {
          fail(404, 'Aucune main en cours : distribuez d’abord');
        }
        if (action === 'hit') st.player.push(drawCard());
        if (action === 'double') {
          if (st.player.length !== 2) fail(400, 'On ne double que sur les 2 premières cartes');
          if (balance(db, me.id) < st.bet) fail(400, 'Solde insuffisant');
          db.tokens.push({ user_id: me.id, amount: -st.bet, reason: 'slot', created_at: now() });
          st.staked = st.bet * 2;
          st.player.push(drawCard());
        }
        const done =
          action === 'stand' ||
          action === 'double' ||
          handTotal(st.player) >= 21 ||
          (action === 'deal' && (isBlackjack(st.player) || isBlackjack(st.dealer)));
        if (!done) {
          db.rounds[key] = st;
          out = { ...bjView(st, false), balance: balance(db, me.id) };
          break;
        }
        delete db.rounds[key];
        if (handTotal(st.player) <= 21) while (handTotal(st.dealer) < 17) st.dealer.push(drawCard());
        const { result, win } = bjOutcome(st.player, st.dealer, st.staked);
        if (win) db.tokens.push({ user_id: me.id, amount: win, reason: 'slot', created_at: now() });
        out = { ...bjView(st, true), result, win, balance: balance(db, me.id), rankPointsEarned: 0, disclaimer: DISCLAIMER };
        break;
      }

      case 'GET /api/crossing': {
        const st = me && (db.rounds || {})[`${me.id}:crossing`];
        out = {
          ...CROSSING,
          round: st ? { status: 'playing', ...st, multiplier: st.lane ? CROSSING.multipliers[st.lane - 1] : 0, nextMultiplier: CROSSING.multipliers[st.lane], cashout: st.lane ? Math.floor(st.bet * CROSSING.multipliers[st.lane - 1]) : 0 } : null,
          disclaimer: DISCLAIMER,
        };
        break;
      }
      case 'POST /api/crossing/start':
      case 'POST /api/crossing/step':
      case 'POST /api/crossing/cashout': {
        needAuth();
        db.rounds = db.rounds || {};
        const key = `${me.id}:crossing`;
        const action = path.split('/').pop();
        let st = db.rounds[key];
        const M = CROSSING.multipliers;
        const view = (status) => ({
          status,
          bet: st.bet,
          lane: st.lane,
          multiplier: st.lane ? M[st.lane - 1] : 0,
          nextMultiplier: status === 'playing' ? M[st.lane] : null,
          cashout: st.lane ? Math.floor(st.bet * M[st.lane - 1]) : 0,
        });
        if (action === 'start') {
          const bet = body.bet;
          if (!(Number.isInteger(bet) && bet >= 1)) fail(400, 'Mise invalide');
          if (balance(db, me.id) < bet) fail(400, 'Solde insuffisant');
          db.tokens.push({ user_id: me.id, amount: -bet, reason: 'slot', created_at: now() });
          st = db.rounds[key] = { bet, lane: 0 };
          out = { ...view('playing'), balance: balance(db, me.id) };
          break;
        }
        if (!st) fail(404, 'Aucune traversée en cours');
        if (action === 'cashout' && st.lane === 0) fail(400, 'Franchissez au moins un couloir avant d’encaisser');
        if (action === 'step' && Math.random() * 100 >= CROSSING.survivePct) {
          delete db.rounds[key];
          out = { ...view('hit'), hitLane: st.lane + 1, win: 0, balance: balance(db, me.id), rankPointsEarned: 0 };
          break;
        }
        if (action === 'step') st.lane++;
        if (action === 'step' && st.lane < CROSSING.lanes) {
          out = view('playing');
          break;
        }
        delete db.rounds[key];
        const win = Math.floor(st.bet * M[st.lane - 1]);
        db.tokens.push({ user_id: me.id, amount: win, reason: 'slot', created_at: now() });
        out = { ...view('cashed'), win, balance: balance(db, me.id), rankPointsEarned: 0, disclaimer: DISCLAIMER };
        break;
      }

      case 'GET /api/crash': {
        const st = me && (db.rounds || {})[`${me.id}:crash`];
        let round = null;
        if (st) {
          const elapsedMs = Date.now() - st.startedAt;
          const multiplier = crashMultAt(elapsedMs);
          round =
            multiplier >= st.crashPoint
              ? { status: 'crashed', bet: st.bet, crashPoint: st.crashPoint }
              : { status: 'riding', bet: st.bet, elapsedMs, multiplier };
        }
        out = { growth: 0.12, maxMultiplier: 100, rtp: 96, minBet: 1, round, disclaimer: DISCLAIMER };
        break;
      }
      case 'POST /api/crash/start': {
        needAuth();
        const bet = body.bet;
        if (!(Number.isInteger(bet) && bet >= 1)) fail(400, 'Mise invalide');
        if (balance(db, me.id) < bet) fail(400, 'Solde insuffisant');
        db.tokens.push({ user_id: me.id, amount: -bet, reason: 'slot', created_at: now() });
        const crashPoint = Math.min(100, Math.max(1, Math.floor(96 / (1 - Math.random())) / 100));
        db.rounds = db.rounds || {};
        db.rounds[`${me.id}:crash`] = { bet, startedAt: Date.now(), crashPoint };
        out = { status: 'riding', bet, elapsedMs: 0, multiplier: 1, balance: balance(db, me.id) };
        break;
      }
      case 'POST /api/crash/cashout': {
        needAuth();
        const key = `${me.id}:crash`;
        const st = (db.rounds || {})[key] || fail(404, 'Aucune vague en cours');
        delete db.rounds[key];
        const multiplier = crashMultAt(Date.now() - st.startedAt);
        if (multiplier >= st.crashPoint) {
          out = { status: 'crashed', bet: st.bet, crashPoint: st.crashPoint, win: 0, balance: balance(db, me.id), rankPointsEarned: 0 };
          break;
        }
        const win = Math.floor(st.bet * multiplier);
        db.tokens.push({ user_id: me.id, amount: win, reason: 'slot', created_at: now() });
        out = { status: 'cashed', bet: st.bet, multiplier, crashPoint: st.crashPoint, win, balance: balance(db, me.id), rankPointsEarned: 0 };
        break;
      }

      case 'GET /api/duckrace':
        out = { ducks: DUCKS, payout: 5.7, rtp: 95, minBet: 1, disclaimer: DISCLAIMER };
        break;
      case 'POST /api/duckrace/race': {
        needAuth();
        const { bet, duck } = body;
        if (!(Number.isInteger(bet) && bet >= 1)) fail(400, 'Mise invalide');
        if (!(Number.isInteger(duck) && duck >= 0 && duck < DUCKS.length)) fail(400, 'Canard invalide');
        if (balance(db, me.id) < bet) fail(400, 'Solde insuffisant');
        const order = DUCKS.map((d) => d.id).sort(() => Math.random() - 0.5);
        const win = order[0] === duck ? Math.floor(bet * 5.7) : 0;
        db.tokens.push({ user_id: me.id, amount: -bet, reason: 'slot', created_at: now() });
        if (win) db.tokens.push({ user_id: me.id, amount: win, reason: 'slot', created_at: now() });
        out = { bet, duck, order, winner: order[0], win, balance: balance(db, me.id), rankPointsEarned: 0, disclaimer: DISCLAIMER };
        break;
      }

      case 'GET /api/bets':
        needAuth();
        out = {
          bets: db.bets
            .filter((b) => b.user_id === me.id)
            .slice()
            .reverse()
            .map((b) => betOut(db, b)),
          disclaimer: DISCLAIMER,
        };
        break;
      case 'POST /api/bets': {
        needAuth();
        if (!db.spots.some((s) => s.id === body.spot_id)) fail(400, 'Spot introuvable');
        if (!['propre', 'polluee'].includes(body.prediction))
          fail(400, 'prediction doit valoir propre ou polluee');
        if (!(Number.isInteger(body.amount) && body.amount >= 1 && body.amount <= 100))
          fail(400, 'Mise entre 1 et 100 jetons');
        if (balance(db, me.id) < body.amount) fail(400, 'Solde insuffisant');
        const b = {
          id: ++db.ids,
          user_id: me.id,
          spot_id: body.spot_id,
          prediction: body.prediction,
          amount: body.amount,
          status: 'en_cours',
          payout: 0,
          sessions_counted: 0,
          sessions_needed: BET_SESSIONS,
          created_at: now(),
          resolved_at: null,
        };
        db.bets.push(b);
        db.tokens.push({ user_id: me.id, amount: -b.amount, reason: 'bet', created_at: now() });
        out = { ...betOut(db, b), balance: balance(db, me.id), disclaimer: DISCLAIMER };
        break;
      }
      case 'POST /api/admin/resolve-bet/:id': {
        needAdmin();
        const b = db.bets.find((x) => x.id === id) || fail(404, 'Pari introuvable');
        if (b.status !== 'en_cours') fail(409, 'Pari déjà résolu');
        const outcome = body.outcome === 'polluee' ? 'polluee' : 'propre';
        resolveBet(db, b, outcome);
        out = { ...betOut(db, b), outcome, disclaimer: DISCLAIMER };
        break;
      }

      case 'GET /api/admin/stats': {
        needAdmin();
        const list = filtered(db, q);
        const types = {},
          sym = {};
        list.forEach((s) => {
          s.pollutions.forEach((t) => {
            types[t] = (types[t] || 0) + 1;
          });
          if (s.symptoms)
            s.symptoms
              .split(',')
              .map((x) => x.trim().toLowerCase())
              .filter(Boolean)
              .forEach((x) => {
                sym[x] = (sym[x] || 0) + 1;
              });
        });
        const bySpot = db.spots
          .map((sp) => {
            const l = list.filter((s) => s.spot_id === sp.id);
            return {
              spot_id: sp.id,
              name: sp.name,
              city: sp.city,
              latitude: sp.latitude,
              longitude: sp.longitude,
              sessions: l.length,
              total_duration_min: l.reduce((a, s) => a + s.duration_min, 0),
              avg_water_rating: avgRating(l),
              pollutions: l.reduce((a, s) => a + s.pollutions.length, 0),
            };
          })
          .filter((s) => s.sessions)
          .sort((a, b) => b.sessions - a.sessions);
        const count = (o, k) =>
          Object.entries(o)
            .map(([key, n]) => ({ [k]: key, count: n }))
            .sort((a, b) => b.count - a.count);
        out = {
          filters: {
            from: q.get('from'),
            to: q.get('to'),
            spot_id: q.get('spot_id') ? Number(q.get('spot_id')) : null,
          },
          totals: {
            sessions: list.length,
            surfers: new Set(list.map((s) => s.user_id)).size,
            total_duration_min: list.reduce((a, s) => a + s.duration_min, 0),
            avg_water_rating: avgRating(list),
            sessions_with_pollution: list.filter((s) => s.pollutions.length).length,
            sessions_with_symptoms: list.filter((s) => s.symptoms).length,
          },
          by_spot: bySpot,
          by_pollution_type: count(types, 'type'),
          symptoms: count(sym, 'symptom'),
        };
        break;
      }
      case 'GET /api/admin/export.csv': {
        needAdmin();
        const cell = (v) => {
          const t = String(v == null ? '' : v);
          return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
        };
        const rows = [
          ['id', 'date', 'spot', 'ville', 'duree_min', 'note_eau', 'pollutions', 'symptomes'],
        ];
        filtered(db, q).forEach((s) =>
          rows.push([
            s.id,
            s.date,
            spotOf(db, s.spot_id).name,
            spotOf(db, s.spot_id).city,
            s.duration_min,
            s.water_rating,
            s.pollutions.join('|'),
            s.symptoms,
          ]),
        );
        out = '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
        break;
      }

      case 'GET /api/me/export':
        needAuth();
        out = {
          exported_at: new Date().toISOString(),
          account: { id: me.id, username: me.username, role: me.role, created_at: me.created_at },
          sessions: db.sessions.filter((s) => s.user_id === me.id).map((s) => sessionOut(db, s)),
          tokens: db.tokens
            .filter((t) => t.user_id === me.id)
            .map(({ amount, reason, created_at }) => ({ amount, reason, created_at })),
          bets: db.bets.filter((b) => b.user_id === me.id).map((b) => betOut(db, b)),
        };
        break;
      case 'DELETE /api/me':
        needAuth();
        if (!body.password) fail(400, 'Mot de passe requis');
        if (body.password !== me.password) fail(401, 'Mot de passe incorrect');
        ['sessions', 'tokens', 'bets'].forEach((k) => {
          db[k] = db[k].filter((x) => x.user_id !== me.id);
        });
        db.users = db.users.filter((u) => u.id !== me.id);
        db.me = null;
        break;

      case 'GET /api/conditions':
        out = {
          place: {
            name: q.get('place'),
            latitude: Number(q.get('lat')) || null,
            longitude: Number(q.get('lon')) || null,
          },
          sea: { waveHeightM: 1.3, wavePeriodS: 10.5, swellHeightM: 1.2, waterTempC: 14.5 },
          weather: { airTempC: 13, windSpeedKmh: 12, windDirectionDeg: 285, windGustsKmh: 20, weatherCode: 2 },
          fetchedAt: new Date().toISOString(),
          cached: false,
        };
        break;

      // Labyrinthe des portes : comme avant, le mode démo crédite les jetons (1 pour 25 points, 40 max).
      case 'POST /api/maze/score': {
        needAuth();
        const timeMs = Math.max(0, Math.round(Number(body.timeMs) || 0));
        const s = {
          user_id: me.id,
          name:
            String(body.name || me.username)
              .trim()
              .slice(0, 20) || me.username,
          score: Math.max(-999, Math.min(2000, Math.round(Number(body.score) || 0))),
          doors: Math.max(0, Math.min(40, Math.round(Number(body.doors) || 0))),
          timeMs,
          finished: !!body.finished && timeMs >= 20000,
          date: today(),
        };
        db.mazeScores = (db.mazeScores || []).concat(s);
        const tokensEarned = Math.max(0, Math.min(40, Math.floor(s.score / 25)));
        if (tokensEarned)
          db.tokens.push({
            user_id: me.id,
            amount: tokensEarned,
            reason: 'bonus',
            created_at: now(),
          });
        out = {
          tokensEarned,
          balance: balance(db, me.id),
          rank: db.mazeScores.filter((x) => x.score > s.score).length + 1,
        };
        break;
      }
      case 'GET /api/maze/leaderboard': {
        const list = (db.mazeScores || []).slice();
        const board = q.get('board');
        const sorted =
          board === 'time'
            ? list.filter((x) => x.finished).sort((a, b) => a.timeMs - b.timeMs)
            : board === 'doors'
              ? list.sort((a, b) => b.doors - a.doors)
              : list.sort((a, b) => b.score - a.score);
        out = sorted
          .slice(0, 10)
          .map(({ name, score, doors, timeMs, date }) => ({ name, score, doors, timeMs, date }));
        break;
      }

      default:
        fail(404, 'Route inconnue');
    }
    save(db);
    return out == null || typeof out === 'string' ? out : JSON.parse(JSON.stringify(out));
  }

  window.MockBackend = { handle };
})();
