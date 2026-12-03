/* ==========================================================================
   Client API Surfrider — contrat : https://malococsis-backend.vercel.app/api/docs
   - Le front appelle /api/* sur sa propre origine (nginx ou un proxy relaie vers le back),
     ce qui permet au cookie de session (SameSite=Lax) d'être envoyé.
   - Si aucun back ne répond (fichiers ouverts avec un serveur statique), on bascule
     sur un mode démo en localStorage qui reproduit le même contrat.
   - Détection refaite à chaque chargement de page (rien n'est mémorisé),
     sauf si on force : ?mock=1 ou ?mock=0 dans l'URL (mémorisé pour l'onglet, ?mock=auto pour revenir à la détection).
   - Le labyrinthe n'a pas encore de route côté back : son classement est gardé
     sur l'appareil tant que /api/maze/* répond 404.
   ========================================================================== */
(function () {
  'use strict';

  const qs = new URLSearchParams(location.search);
  if (qs.has('mock')) {
    if (qs.get('mock') === 'auto') sessionStorage.removeItem('apiForce');
    else sessionStorage.setItem('apiForce', qs.get('mock') === '1' ? 'mock' : 'real');
  }
  sessionStorage.removeItem('apiMode'); // ancienne clé, qui gardait le mode démo collé à l'onglet
  // null tant qu'aucune réponse n'est arrivée, puis 'real' ou 'mock' pour cette page.
  let mode = sessionStorage.getItem('apiForce');

  class ApiError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }

  const MESSAGES = {
    0: 'Serveur injoignable. Vérifiez votre connexion.',
    401: 'Connectez-vous pour continuer.',
    403: 'Accès réservé à l\'équipe Surfrider.',
    429: 'Trop de tentatives, réessayez dans un instant.',
  };

  async function call(method, path, body) {
    if (mode !== 'mock') {
      let res;
      try {
        res = await fetch(path, {
          method,
          credentials: 'same-origin',
          headers: body !== undefined ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
      } catch (_) {
        if (mode === 'real') throw new ApiError(0, MESSAGES[0]);
        return toMock(method, path, body);
      }
      const type = res.headers.get('content-type') || '';
      // Serveur statique sans API (404 en HTML) : mode démo.
      if ([404, 405, 501].includes(res.status) && !type.includes('json') && mode !== 'real') {
        return toMock(method, path, body);
      }
      mode = 'real';
      if (res.status === 404 && path.startsWith('/api/maze/')) return localMaze(method, path, body);
      if (res.status === 204) return null;
      const data = type.includes('json') ? await res.json().catch(() => null) : await res.text();
      if (!res.ok) {
        const msg = (data && data.error) || MESSAGES[res.status] || 'Erreur serveur (' + res.status + ')';
        throw new ApiError(res.status, msg);
      }
      return data;
    }
    return mock(method, path, body);
  }
  function toMock(method, path, body) {
    mode = 'mock';
    console.info('[api] Pas de backend détecté : mode démo (localStorage).');
    return mock(method, path, body);
  }

  const err = (status, message) => { throw new ApiError(status, message); };
  const now = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
  const today = () => new Date().toISOString().slice(0, 10);

  /* ------------------------------------------------------------------ */
  /* Labyrinthe : classement local tant que le back n'a pas la route.     */
  /* ------------------------------------------------------------------ */
  const MAZE_KEY = 'surfwatch-maze';
  function mazeScores() { try { return JSON.parse(localStorage.getItem(MAZE_KEY)) || []; } catch (_) { return []; } }
  function clampScore(body) {
    const timeMs = Math.max(0, Math.round(Number(body.timeMs) || 0));
    return {
      name: String(body.name || 'anonyme').trim().slice(0, 20) || 'anonyme',
      score: Math.max(-999, Math.min(2000, Math.round(Number(body.score) || 0))),
      doors: Math.max(0, Math.min(40, Math.round(Number(body.doors) || 0))),
      timeMs, finished: !!body.finished && timeMs >= 20000, date: today(),
    };
  }
  function board(list, which) {
    const all = list.slice();
    const sorted = which === 'time' ? all.filter((x) => x.finished).sort((a, b) => a.timeMs - b.timeMs)
      : which === 'doors' ? all.sort((a, b) => b.doors - a.doors) : all.sort((a, b) => b.score - a.score);
    return sorted.slice(0, 10).map(({ name, score, doors, timeMs, date }) => ({ name, score, doors, timeMs, date }));
  }
  function localMaze(method, path, body) {
    const [p, query] = path.split('?');
    const list = mazeScores();
    if (method === 'POST' && p === '/api/maze/score') {
      const s = clampScore(body || {});
      list.push(s); localStorage.setItem(MAZE_KEY, JSON.stringify(list.slice(-200)));
      return { tokensEarned: 0, balance: null, rank: list.filter((x) => x.score > s.score).length + 1, local: true };
    }
    if (method === 'GET' && p === '/api/maze/leaderboard') return board(list, new URLSearchParams(query || '').get('board'));
    return err(404, 'Route inconnue');
  }

  /* ------------------------------------------------------------------ */
  /* MODE DÉMO : même contrat que le vrai back                            */
  /* ------------------------------------------------------------------ */
  const KEY = 'surfwatch-demo';
  const SPOTS = [
    ['La Côte des Basques', 'Biarritz', 43.4777, -1.5674],
    ['La Grande Plage', 'Biarritz', 43.4847, -1.5592],
    ['Les Cavaliers', 'Anglet', 43.5265, -1.5272],
    ['Hossegor La Nord', 'Soorts-Hossegor', 43.6745, -1.4436],
    ['La Gravière', 'Hossegor', 43.6583, -1.4442],
    ['Lacanau Océan', 'Lacanau', 45.0010, -1.2041],
    ['Le Porge', 'Le Porge', 44.8936, -1.2195],
    ['La Torche', 'Plomeur', 47.8389, -4.3486],
    ['Siouville', 'Siouville-Hague', 49.5578, -1.8433],
    ['Vieux-Boucau', 'Vieux-Boucau-les-Bains', 43.7896, -1.4060],
  ];
  const TYPES = ['plastique', 'hydrocarbures', 'eaux_usees', 'algues', 'mousse', 'odeur', 'autre'];
  const SYMPTOMS = [null, null, null, null, 'otite', 'maux de ventre', 'irritation cutanée', 'yeux irrités'];
  const SLOT = {
    symbols: ['vague', 'planche', 'coquillage', 'soleil', 'dauphin', 'phoque'],
    paytable: { phoque: 50, dauphin: 20, planche: 10, vague: 5, coquillage: 5, soleil: 5 },
    pair: 1, minBet: 1, maxBet: 100, disclaimer: 'Jeu fictif : jetons virtuels, aucun argent réel.',
  };
  const SESSION_REWARD = 10, BET_SESSIONS = 3;

  function load() {
    let db = null;
    try { db = JSON.parse(localStorage.getItem(KEY)); } catch (_) { /* ignore */ }
    return db && db.v === 2 ? db : seed();
  }
  function save(db) { localStorage.setItem(KEY, JSON.stringify(db)); }

  function seed() {
    const db = { v: 2, ids: 100, users: [], spots: [], sessions: [], tokens: [], bets: [], mazeScores: [], me: null };
    SPOTS.forEach((s, i) => db.spots.push({ id: i + 1, name: s[0], city: s[1], latitude: s[2], longitude: s[3] }));
    db.users.push({ id: 1, username: 'surfeur', password: 'surfeur123', role: 'surfer', created_at: '2026-09-01 10:00:00' });
    db.users.push({ id: 2, username: 'surfrider', password: 'admin123', role: 'admin', created_at: '2026-09-01 10:00:00' });
    db.tokens.push({ user_id: 1, amount: 100, reason: 'bonus', created_at: '2026-09-01 10:00:00' });
    let r = 7;
    const rand = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < 50; i++) {
      const spot = db.spots[Math.floor(rand() * 10)];
      const d = new Date(2026, 5 + Math.floor(rand() * 6), 1 + Math.floor(rand() * 28)).toISOString().slice(0, 10);
      const pollutions = TYPES.filter(() => rand() < 0.06);
      db.sessions.push({
        id: i + 1, user_id: 1, spot_id: spot.id, date: d, duration_min: 30 + Math.floor(rand() * 8) * 15,
        water_rating: Math.max(1, Math.min(5, 5 - pollutions.length - Math.floor(rand() * 2))),
        symptoms: SYMPTOMS[Math.floor(rand() * SYMPTOMS.length)], pollutions, created_at: d + ' 18:00:00',
      });
      db.tokens.push({ user_id: 1, amount: SESSION_REWARD, reason: 'session', created_at: d + ' 18:00:00' });
    }
    save(db);
    return db;
  }

  const pubUser = (u) => u && { id: u.id, username: u.username, role: u.role };
  const balance = (db, uid) => db.tokens.filter((t) => t.user_id === uid).reduce((a, t) => a + t.amount, 0);
  const spotOf = (db, id) => db.spots.find((s) => s.id === id) || {};
  const sessionOut = (db, s) => Object.assign({}, s, { spot_name: spotOf(db, s.spot_id).name, city: spotOf(db, s.spot_id).city });
  const betOut = (db, b) => Object.assign({}, b, { spot_name: spotOf(db, b.spot_id).name, city: spotOf(db, b.spot_id).city });
  const isPolluted = (s) => s.pollutions.length > 0 || (s.water_rating != null && s.water_rating <= 2);
  function filtered(db, q) {
    return db.sessions.filter((s) =>
      (!q.get('spot_id') || String(s.spot_id) === q.get('spot_id')) &&
      (!q.get('from') || s.date >= q.get('from')) && (!q.get('to') || s.date <= q.get('to')));
  }
  function resolveBet(db, b, outcome) {
    b.status = b.prediction === outcome ? 'gagne' : 'perdu';
    b.payout = b.status === 'gagne' ? b.amount * 2 : 0;
    b.resolved_at = now();
    if (b.payout) db.tokens.push({ user_id: b.user_id, amount: b.payout, reason: 'bet', created_at: now() });
  }

  async function mock(method, fullPath, body) {
    await new Promise((res) => setTimeout(res, 100)); // latence simulée
    const db = load();
    const [path, query] = fullPath.split('?');
    const q = new URLSearchParams(query || '');
    const me = db.users.find((u) => u.id === db.me) || null;
    const needAuth = () => me || err(401, 'Non connecté');
    const needAdmin = () => (needAuth().role === 'admin' ? me : err(403, 'Accès réservé aux administrateurs'));
    const userRe = /^[\w.-]{3,30}$/;
    let m;
    let out;

    const route = method + ' ' + path;
    switch (true) {
      /* --- Authentification --- */
      case route === 'POST /api/auth/register': {
        const username = String(body.username || '').trim();
        if (!userRe.test(username)) err(400, 'Pseudo invalide (3 à 30 caractères : lettres, chiffres, . _ -)');
        if (String(body.password || '').length < 8) err(400, 'Mot de passe trop court (8 caractères minimum)');
        if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) err(409, 'Ce pseudo est déjà pris');
        const u = { id: ++db.ids, username, password: body.password, role: 'surfer', created_at: now() };
        db.users.push(u);
        db.tokens.push({ user_id: u.id, amount: 100, reason: 'bonus', created_at: now() });
        db.me = u.id; out = pubUser(u); break;
      }
      case route === 'POST /api/auth/login': {
        const u = db.users.find((x) => x.username.toLowerCase() === String(body.username || '').toLowerCase() && x.password === body.password);
        if (!u) err(401, 'Pseudo ou mot de passe incorrect');
        db.me = u.id; out = pubUser(u); break;
      }
      case route === 'POST /api/auth/logout': db.me = null; out = null; break;
      case route === 'GET /api/auth/me': out = pubUser(needAuth()); break;

      /* --- Spots & sessions --- */
      case route === 'GET /api/spots':
        out = db.spots.map((s) => {
          const list = db.sessions.filter((x) => x.spot_id === s.id);
          const rated = list.filter((x) => x.water_rating != null);
          return Object.assign({}, s, { sessions_count: list.length,
            avg_water_rating: rated.length ? Math.round(rated.reduce((a, x) => a + x.water_rating, 0) / rated.length * 10) / 10 : null });
        });
        break;
      case method === 'GET' && !!(m = path.match(/^\/api\/spots\/(\d+)$/)): {
        const s = db.spots.find((x) => x.id === Number(m[1])) || err(404, 'Spot introuvable');
        const counts = {};
        db.sessions.filter((x) => x.spot_id === s.id).forEach((x) => x.pollutions.forEach((t) => { counts[t] = (counts[t] || 0) + 1; }));
        out = Object.assign({}, s, { pollutions: Object.entries(counts).map(([type, count]) => ({ type, count })) });
        break;
      }
      case route === 'GET /api/pollution-types': out = TYPES; break;
      case route === 'GET /api/sessions':
        needAuth();
        out = db.sessions.filter((s) => s.user_id === me.id).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).map((s) => sessionOut(db, s));
        break;
      case route === 'POST /api/sessions': {
        needAuth();
        const spot = db.spots.find((s) => s.id === Number(body.spot_id)) || err(400, 'Spot inconnu');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date || '') || body.date > today()) err(400, 'Date invalide (AAAA-MM-JJ, pas dans le futur)');
        const duration = Number(body.duration_min);
        if (!(Number.isInteger(duration) && duration >= 1 && duration <= 1440)) err(400, 'Durée invalide (1 à 1440 minutes)');
        if (body.water_rating != null && !(body.water_rating >= 1 && body.water_rating <= 5)) err(400, 'Note de l\'eau invalide (1 à 5)');
        const pollutions = [...new Set(body.pollutions || [])];
        if (pollutions.some((t) => !TYPES.includes(t))) err(400, 'Type de pollution inconnu');
        const s = { id: ++db.ids, user_id: me.id, spot_id: spot.id, date: body.date, duration_min: duration,
          water_rating: body.water_rating == null ? null : Number(body.water_rating),
          symptoms: body.symptoms ? String(body.symptoms).slice(0, 500) : null, pollutions, created_at: now() };
        // Champs de la fiche Surfrider (proposés au back, voir session-new.js)
        const time = (t) => (/^\d{2}:\d{2}$/.test(t || '') ? t : null);
        Object.assign(s, { start_time: time(body.start_time), end_time: time(body.end_time), practice: body.practice || null,
          attendance: body.attendance || {}, products: Array.isArray(body.products) ? body.products : [],
          products_other: body.products_other || null });
        db.sessions.push(s);
        db.tokens.push({ user_id: me.id, amount: SESSION_REWARD, reason: 'session', created_at: now() });
        // Paris en cours sur ce spot : résolus au bout de BET_SESSIONS déclarations.
        db.bets.filter((b) => b.spot_id === spot.id && b.status === 'en_cours').forEach((b) => {
          b.sessions_counted++;
          b.polluted = (b.polluted || 0) + (isPolluted(s) ? 1 : 0);
          if (b.sessions_counted >= b.sessions_needed) resolveBet(db, b, b.polluted * 2 > b.sessions_counted ? 'polluee' : 'propre');
        });
        out = sessionOut(db, s);
        break;
      }
      case method === 'GET' && !!(m = path.match(/^\/api\/sessions\/(\d+)$/)): {
        needAuth();
        const s = db.sessions.find((x) => x.id === Number(m[1]) && x.user_id === me.id) || err(404, 'Session introuvable');
        out = sessionOut(db, s); break;
      }

      /* --- Jetons & jeux --- */
      case route === 'GET /api/tokens':
        needAuth();
        out = { balance: balance(db, me.id),
          history: db.tokens.filter((t) => t.user_id === me.id).map(({ amount, reason, created_at }) => ({ amount, reason, created_at }))
            .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 50) };
        break;
      case route === 'GET /api/slot': out = SLOT; break;
      case route === 'POST /api/slot/spin': {
        needAuth();
        const bet = Number(body.bet);
        if (!(Number.isInteger(bet) && bet >= SLOT.minBet && bet <= SLOT.maxBet)) err(400, `Mise entre ${SLOT.minBet} et ${SLOT.maxBet} jetons`);
        if (balance(db, me.id) < bet) err(400, 'Solde insuffisant');
        const reels = [0, 1, 2].map(() => SLOT.symbols[Math.floor(Math.random() * SLOT.symbols.length)]);
        const win = reels[0] === reels[1] && reels[1] === reels[2] ? bet * SLOT.paytable[reels[0]]
          : (reels[0] === reels[1] || reels[1] === reels[2] || reels[0] === reels[2]) ? bet * SLOT.pair : 0;
        db.tokens.push({ user_id: me.id, amount: -bet, reason: 'slot', created_at: now() });
        if (win) db.tokens.push({ user_id: me.id, amount: win, reason: 'slot', created_at: now() });
        out = { reels, bet, win, balance: balance(db, me.id), disclaimer: SLOT.disclaimer };
        break;
      }
      case route === 'GET /api/bets':
        needAuth();
        out = { bets: db.bets.filter((b) => b.user_id === me.id).slice().reverse().map((b) => betOut(db, b)), disclaimer: SLOT.disclaimer };
        break;
      case route === 'POST /api/bets': {
        needAuth();
        const amount = Number(body.amount);
        if (!db.spots.some((s) => s.id === Number(body.spot_id))) err(400, 'Spot inconnu');
        if (!['propre', 'polluee'].includes(body.prediction)) err(400, 'Pronostic invalide (propre ou polluee)');
        if (!(Number.isInteger(amount) && amount >= 1 && amount <= 100)) err(400, 'Mise entre 1 et 100 jetons');
        if (balance(db, me.id) < amount) err(400, 'Solde insuffisant');
        const b = { id: ++db.ids, user_id: me.id, spot_id: Number(body.spot_id), prediction: body.prediction, amount, status: 'en_cours',
          payout: 0, sessions_counted: 0, sessions_needed: BET_SESSIONS, created_at: now(), resolved_at: null };
        db.bets.push(b);
        db.tokens.push({ user_id: me.id, amount: -amount, reason: 'bet', created_at: now() });
        out = betOut(db, b);
        break;
      }

      /* --- Espace Surfrider --- */
      case method === 'POST' && !!(m = path.match(/^\/api\/admin\/resolve-bet\/(\d+)$/)): {
        needAdmin();
        const b = db.bets.find((x) => x.id === Number(m[1])) || err(404, 'Pari introuvable');
        if (b.status !== 'en_cours') err(409, 'Pari déjà résolu');
        resolveBet(db, b, body.outcome === 'polluee' ? 'polluee' : 'propre');
        out = betOut(db, b); break;
      }
      case route === 'GET /api/admin/stats': {
        needAdmin();
        const list = filtered(db, q);
        const rated = (l) => { const r = l.filter((s) => s.water_rating != null); return r.length ? Math.round(r.reduce((a, s) => a + s.water_rating, 0) / r.length * 10) / 10 : null; };
        const types = {}, sym = {};
        list.forEach((s) => {
          s.pollutions.forEach((t) => { types[t] = (types[t] || 0) + 1; });
          if (s.symptoms) String(s.symptoms).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).forEach((x) => { sym[x] = (sym[x] || 0) + 1; });
        });
        const bySpot = db.spots.map((sp) => {
          const l = list.filter((s) => s.spot_id === sp.id);
          return { spot_id: sp.id, name: sp.name, city: sp.city, latitude: sp.latitude, longitude: sp.longitude, sessions: l.length,
            total_duration_min: l.reduce((a, s) => a + s.duration_min, 0), avg_water_rating: rated(l), pollutions: l.reduce((a, s) => a + s.pollutions.length, 0) };
        }).filter((s) => s.sessions).sort((a, b) => b.sessions - a.sessions);
        out = {
          filters: { from: q.get('from'), to: q.get('to'), spot_id: q.get('spot_id') ? Number(q.get('spot_id')) : null },
          totals: { sessions: list.length, surfers: new Set(list.map((s) => s.user_id)).size,
            total_duration_min: list.reduce((a, s) => a + s.duration_min, 0),
            sessions_with_pollution: list.filter((s) => s.pollutions.length).length,
            sessions_with_symptoms: list.filter((s) => s.symptoms).length, avg_water_rating: rated(list) },
          by_spot: bySpot,
          by_pollution_type: Object.entries(types).map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count),
          symptoms: Object.entries(sym).map(([symptom, count]) => ({ symptom, count })).sort((a, b) => b.count - a.count),
        };
        break;
      }
      case route === 'GET /api/admin/export.csv': {
        needAdmin();
        const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const rows = [['session_id', 'date', 'heure_debut', 'heure_fin', 'spot', 'ville', 'activite', 'duree_min', 'note_eau', 'pollutions', 'symptomes',
          'baigneurs', 'pratiquants_nautiques', 'bateaux_peche', 'bateaux_loisir', 'bateaux_voile', 'produits']];
        filtered(db, q).forEach((s) => {
          const a = s.attendance || {};
          rows.push([s.id, s.date, s.start_time, s.end_time, spotOf(db, s.spot_id).name, spotOf(db, s.spot_id).city, s.practice, s.duration_min, s.water_rating,
            s.pollutions.join('|'), s.symptoms, a.swimmers, a.water_sports, a.boats_fishing, a.boats_leisure, a.boats_sailing,
            (s.products || []).concat(s.products_other || []).join('|')]);
        });
        out = rows.map((r) => r.map(esc).join(';')).join('\n');
        break;
      }

      /* --- RGPD --- */
      case route === 'GET /api/me/export':
        needAuth();
        out = {
          exported_at: new Date().toISOString(),
          account: { id: me.id, username: me.username, role: me.role, created_at: me.created_at },
          sessions: db.sessions.filter((s) => s.user_id === me.id).map((s) => ({ id: s.id, date: s.date, duration_min: s.duration_min, water_rating: s.water_rating,
            symptoms: s.symptoms, created_at: s.created_at, spot: spotOf(db, s.spot_id).name, city: spotOf(db, s.spot_id).city, pollutions: s.pollutions })),
          tokens: db.tokens.filter((t) => t.user_id === me.id).map(({ amount, reason, created_at }) => ({ amount, reason, created_at })),
          bets: db.bets.filter((b) => b.user_id === me.id).map((b) => ({ id: b.id, spot: spotOf(db, b.spot_id).name, prediction: b.prediction,
            amount: b.amount, status: b.status, created_at: b.created_at, resolved_at: b.resolved_at })),
        };
        break;
      case route === 'DELETE /api/me':
        needAuth();
        if (!body || body.password !== me.password) err(401, 'Mot de passe incorrect');
        db.sessions = db.sessions.filter((s) => s.user_id !== me.id);
        db.tokens = db.tokens.filter((t) => t.user_id !== me.id);
        db.bets = db.bets.filter((b) => b.user_id !== me.id);
        db.users = db.users.filter((u) => u.id !== me.id);
        db.me = null; out = null;
        break;

      /* --- Conditions de surf (démo : valeurs plausibles fixes) --- */
      case route === 'GET /api/conditions':
        out = { place: { name: q.get('place') || null, latitude: Number(q.get('lat')) || null, longitude: Number(q.get('lon')) || null },
          sea: { waveHeightM: 1.3, wavePeriodS: 10.5, swellHeightM: 1.2, waterTempC: 14.5 },
          weather: { airTempC: 13, windSpeedKmh: 12, windGustsKmh: 20, weatherCode: 2 }, fetchedAt: new Date().toISOString(), cached: false };
        break;

      /* --- Labyrinthe (pas de route côté back pour l'instant) --- */
      case route === 'POST /api/maze/score': {
        needAuth();
        const s = Object.assign(clampScore(body), { user_id: me.id });
        db.mazeScores.push(s);
        const tokensEarned = Math.max(0, Math.min(40, Math.floor(s.score / 25)));
        if (tokensEarned) db.tokens.push({ user_id: me.id, amount: tokensEarned, reason: 'bonus', created_at: now() });
        out = { tokensEarned, balance: balance(db, me.id), rank: db.mazeScores.filter((x) => x.score > s.score).length + 1 };
        break;
      }
      case route === 'GET /api/maze/leaderboard': out = board(db.mazeScores, q.get('board')); break;

      default:
        err(404, 'Route inconnue : ' + route);
    }
    save(db);
    return out == null ? null : JSON.parse(JSON.stringify(out));
  }

  window.API = {
    ApiError,
    get: (p) => call('GET', p),
    post: (p, b) => call('POST', p, b || {}),
    del: (p, b) => call('DELETE', p, b),
    isMock: () => mode === 'mock',
    resetMock: () => localStorage.removeItem(KEY),
  };
})();
