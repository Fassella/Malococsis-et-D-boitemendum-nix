/* ==========================================================================
   Client API + backend factice (mock) en localStorage.
   - Si le vrai serveur répond, on l'utilise.
   - Sinon (fichiers servis en statique, /api absent), on bascule sur le mock
     pour que le front avance sans attendre le back.
   - Forcer : ?mock=1 ou ?mock=0 dans l'URL (mémorisé pour l'onglet).
   Le mock documente aussi le contrat attendu de chaque route (voir handlers).
   ========================================================================== */
(function () {
  'use strict';

  const qs = new URLSearchParams(location.search);
  if (qs.has('mock')) sessionStorage.setItem('apiMode', qs.get('mock') === '1' ? 'mock' : 'real');

  class ApiError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }

  async function call(method, path, body) {
    if (sessionStorage.getItem('apiMode') !== 'mock') {
      try {
        const res = await fetch(path, {
          method,
          credentials: 'same-origin',
          headers: body ? { 'Content-Type': 'application/json' } : {},
          body: body ? JSON.stringify(body) : undefined,
        });
        const type = res.headers.get('content-type') || '';
        // Serveur statique sans API : on passe en mock.
        if ([404, 405, 501].includes(res.status) && !type.includes('json')) throw new TypeError('no api');
        sessionStorage.setItem('apiMode', 'real');
        const data = type.includes('json') ? await res.json() : await res.text();
        if (!res.ok) throw new ApiError(res.status, (data && data.error) || 'Erreur serveur (' + res.status + ')');
        return data;
      } catch (e) {
        if (e instanceof ApiError) throw e;
        if (sessionStorage.getItem('apiMode') === 'real') throw new ApiError(0, 'Serveur injoignable. Vérifiez votre connexion.');
        sessionStorage.setItem('apiMode', 'mock');
        console.info('[api] Pas de backend détecté : mode factice (localStorage).');
      }
    }
    return mock(method, path, body);
  }

  /* ------------------------------------------------------------------ */
  /* MOCK                                                                */
  /* ------------------------------------------------------------------ */
  const KEY = 'surfwatch-mockdb';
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
  const TYPES = ['bacterio', 'chimique', 'dechets'];
  const SYMPTOMS = ['', '', '', '', 'Otite', 'Maux de ventre', 'Irritation cutanée', 'Conjonctivite'];

  function load() {
    let db = null;
    try { db = JSON.parse(localStorage.getItem(KEY)); } catch (_) { /* ignore */ }
    if (db && db.v === 1) return db;
    return seed();
  }
  function save(db) { localStorage.setItem(KEY, JSON.stringify(db)); }

  function seed() {
    const db = { v: 1, ids: 100, users: [], spots: [], sessions: [], tokens: [], bets: [], captchas: {}, mazeScores: [], me: null };
    SPOTS.forEach((s, i) => db.spots.push({ id: i + 1, name: s[0], city: s[1], lat: s[2], lon: s[3] }));
    db.users.push({ id: 1, pseudo: 'surfeur', password: 'surfeur123', role: 'surfer', geolocConsent: false, createdAt: '2026-09-01' });
    db.users.push({ id: 2, pseudo: 'surfrider', password: 'admin123', role: 'admin', geolocConsent: false, createdAt: '2026-09-01' });
    let r = 7;
    const rand = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < 50; i++) {
      const spot = db.spots[Math.floor(rand() * 10)];
      const d = new Date(2026, 5 + Math.floor(rand() * 6), 1 + Math.floor(rand() * 28));
      const pollutions = TYPES.filter(() => rand() < 0.3).map((type) => ({ type, detail: '' }));
      const s = {
        id: i + 1, userId: 1, spotId: spot.id, city: spot.city, date: d.toISOString().slice(0, 10),
        duration: 30 + Math.floor(rand() * 8) * 15, pollutions, symptoms: SYMPTOMS[Math.floor(rand() * SYMPTOMS.length)],
      };
      db.sessions.push(s);
      db.tokens.push({ userId: 1, amount: 10, reason: 'Session déclarée', date: s.date });
    }
    save(db);
    return db;
  }

  const err = (status, message) => { throw new ApiError(status, message); };
  const pub = (u) => u && ({ id: u.id, pseudo: u.pseudo, role: u.role, geolocConsent: u.geolocConsent, createdAt: u.createdAt });
  const balance = (db, uid) => db.tokens.filter((t) => t.userId === uid).reduce((a, t) => a + t.amount, 0);
  const today = () => new Date().toISOString().slice(0, 10);
  const quality = (s) => (s.pollutions.length === 0 ? 'bonne' : s.pollutions.length === 1 ? 'moyenne' : 'mauvaise');
  function withSpot(db, s) {
    const spot = db.spots.find((p) => p.id === s.spotId) || null;
    return Object.assign({}, s, { spot });
  }
  function filterSessions(db, q) {
    return db.sessions.filter((s) =>
      (!q.get('spot') || String(s.spotId) === q.get('spot')) &&
      (!q.get('from') || s.date >= q.get('from')) &&
      (!q.get('to') || s.date <= q.get('to')) &&
      (!q.get('type') || s.pollutions.some((p) => p.type === q.get('type'))));
  }

  async function mock(method, fullPath, body) {
    await new Promise((r) => setTimeout(r, 120)); // latence simulée
    const db = load();
    const [path, query] = fullPath.split('?');
    const q = new URLSearchParams(query || '');
    const me = db.users.find((u) => u.id === db.me) || null;
    const needAuth = () => me || err(401, 'Connectez-vous pour continuer.');
    const needAdmin = () => (needAuth().role === 'admin' ? me : err(403, 'Réservé à l\'équipe Surfrider.'));
    const route = method + ' ' + path;
    let out;

    switch (route) {
      /* --- Compte (Back 1) --- */
      case 'POST /api/register': {
        const pseudo = String(body.pseudo || '').trim();
        if (!/^[\w.-]{3,20}$/.test(pseudo)) err(400, 'Pseudonyme invalide (3 à 20 caractères, lettres, chiffres, . _ -).');
        if (String(body.password || '').length < 8) err(400, 'Mot de passe trop court (8 caractères minimum).');
        if (!body.captchaToken || !db.captchas[body.captchaToken]) err(400, 'Captcha non validé.');
        if (db.users.some((u) => u.pseudo.toLowerCase() === pseudo.toLowerCase())) err(409, 'Ce pseudonyme est déjà pris.');
        delete db.captchas[body.captchaToken];
        const u = { id: ++db.ids, pseudo, password: body.password, role: 'surfer', geolocConsent: false, createdAt: today() };
        db.users.push(u); db.me = u.id; out = { user: pub(u) }; break;
      }
      case 'POST /api/login': {
        const u = db.users.find((x) => x.pseudo.toLowerCase() === String(body.pseudo || '').toLowerCase() && x.password === body.password);
        if (!u) err(401, 'Pseudonyme ou mot de passe incorrect.');
        db.me = u.id; out = { user: pub(u) }; break;
      }
      case 'POST /api/logout': db.me = null; out = { ok: true }; break;
      case 'GET /api/me': out = { user: pub(me) }; break;
      case 'PATCH /api/me': { // { geolocConsent: bool }
        needAuth();
        if (typeof body.geolocConsent === 'boolean') me.geolocConsent = body.geolocConsent;
        out = { user: pub(me) }; break;
      }

      /* --- Sessions & spots (Back 1) --- */
      case 'GET /api/spots': out = db.spots; break;
      case 'GET /api/sessions':
        needAuth();
        out = db.sessions.filter((s) => s.userId === me.id).sort((a, b) => b.date.localeCompare(a.date)).map((s) => withSpot(db, s));
        break;
      case 'POST /api/sessions': {
        // { date, duration (min), spotId | newSpot:{name, city, lat?, lon?}, city, pollutions:[{type, detail}], symptoms }
        needAuth();
        if (!body.date || body.date > today()) err(400, 'Date invalide.');
        if (!(body.duration > 0 && body.duration <= 720)) err(400, 'Durée invalide.');
        let spotId = Number(body.spotId);
        if (body.newSpot) {
          const sp = Object.assign({ id: ++db.ids }, body.newSpot);
          db.spots.push(sp); spotId = sp.id;
        }
        if (!db.spots.some((p) => p.id === spotId)) err(400, 'Spot inconnu.');
        const s = {
          id: ++db.ids, userId: me.id, spotId, city: body.city, date: body.date, duration: body.duration,
          pollutions: (body.pollutions || []).filter((p) => TYPES.includes(p.type)), symptoms: body.symptoms || ''
        };
        db.sessions.push(s);
        db.tokens.push({ userId: me.id, amount: 10, reason: 'Session déclarée', date: today() });
        // Résolution des paris en attente sur ce spot (Back 2)
        db.bets.filter((b) => b.spotId === spotId && b.result === null).forEach((b) => {
          b.outcome = quality(s);
          b.result = b.prediction === b.outcome ? 'gagne' : 'perdu';
          if (b.result === 'gagne') db.tokens.push({ userId: b.userId, amount: b.stake * 3, reason: 'Pari gagné', date: today() });
        });
        out = { session: withSpot(db, s), tokensEarned: 10, balance: balance(db, me.id) };
        break;
      }

      /* --- Jetons & jeux (Back 2) --- */
      case 'GET /api/tokens':
        needAuth();
        out = { balance: balance(db, me.id), history: db.tokens.filter((t) => t.userId === me.id).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 30) };
        break;
      case 'POST /api/slots/spin': { // { stake } -> { reels:[id,id,id], win, balance }
        needAuth();
        const stake = Math.floor(body.stake);
        if (!(stake >= 1 && stake <= 50)) err(400, 'Mise entre 1 et 50 jetons.');
        if (balance(db, me.id) < stake) err(400, 'Solde insuffisant : déclarez une session pour gagner des jetons.');
        // Identifiants des symboles ; 'phoque' = jackpot.
        const SYM = ['vague', 'planche', 'coquillage', 'soleil', 'lune', 'phoque'];
        const reels = [0, 1, 2].map(() => SYM[Math.floor(Math.random() * SYM.length)]);
        let mult = 0;
        if (reels[0] === reels[1] && reels[1] === reels[2]) mult = reels[0] === 'phoque' ? 20 : 10;
        else if (reels[0] === reels[1] || reels[1] === reels[2] || reels[0] === reels[2]) mult = 2;
        db.tokens.push({ userId: me.id, amount: -stake, reason: 'Mise machine à sous', date: today() });
        if (mult) db.tokens.push({ userId: me.id, amount: stake * mult, reason: 'Gain machine à sous', date: today() });
        out = { reels, win: stake * mult, balance: balance(db, me.id) };
        break;
      }
      case 'GET /api/bets':
        needAuth();
        out = db.bets.filter((b) => b.userId === me.id).reverse().map((b) => Object.assign({}, b, { spot: db.spots.find((p) => p.id === b.spotId) }));
        break;
      case 'POST /api/bets': { // { spotId, prediction: bonne|moyenne|mauvaise, stake }
        needAuth();
        const stake = Math.floor(body.stake);
        if (!['bonne', 'moyenne', 'mauvaise'].includes(body.prediction)) err(400, 'Pronostic invalide.');
        if (!(stake >= 1 && stake <= 50)) err(400, 'Mise entre 1 et 50 jetons.');
        if (balance(db, me.id) < stake) err(400, 'Solde insuffisant.');
        const b = { id: ++db.ids, userId: me.id, spotId: Number(body.spotId), prediction: body.prediction, stake, result: null, outcome: null, date: today() };
        db.bets.push(b);
        db.tokens.push({ userId: me.id, amount: -stake, reason: 'Pari qualité de l\'eau', date: today() });
        out = { bet: b, balance: balance(db, me.id) };
        break;
      }

      /* --- Captcha (Back 2) --- */
      case 'GET /api/captcha': {
        // Curseur : { id, mode:'slider', target (0-100) }  |  ?mode=alt : { id, mode:'alt', question }
        const id = 'c' + Math.random().toString(36).slice(2);
        if (q.get('mode') === 'alt') {
          const a = 2 + Math.floor(Math.random() * 7), b = 1 + Math.floor(Math.random() * 9);
          db.captchas['pending-' + id] = { answer: String(a + b), at: Date.now() };
          out = { id, mode: 'alt', question: `Combien font ${a} + ${b} ? Répondez en chiffres.` };
        } else {
          const target = 25 + Math.floor(Math.random() * 66);
          db.captchas['pending-' + id] = { target, at: Date.now() };
          out = { id, mode: 'slider', target };
        }
        break;
      }
      case 'POST /api/captcha/verify': { // { id, value } ou { id, answer }
        const c = db.captchas['pending-' + body.id];
        if (!c) err(400, 'Captcha expiré, rechargez-le.');
        delete db.captchas['pending-' + body.id];
        const ok = c.target !== undefined
          ? Date.now() - c.at >= 800 && Math.abs(Number(body.value) - c.target) <= 4
          : String(body.answer || '').trim() === c.answer;
        if (!ok) { save(db); err(400, 'Captcha non réussi, réessayez.'); }
        const token = 't' + Math.random().toString(36).slice(2);
        db.captchas[token] = true;
        out = { token };
        break;
      }

      /* --- RGPD (Back 2) --- */
      case 'GET /api/me/export':
        needAuth();
        out = {
          exportedAt: new Date().toISOString(), user: pub(me),
          sessions: db.sessions.filter((s) => s.userId === me.id), tokens: db.tokens.filter((t) => t.userId === me.id),
          bets: db.bets.filter((b) => b.userId === me.id),
          mazeScores: (db.mazeScores || []).filter((x) => x.userId === me.id),
        };
        break;
      case 'DELETE /api/me':
        needAuth();
        db.sessions = db.sessions.filter((s) => s.userId !== me.id);
        db.tokens = db.tokens.filter((t) => t.userId !== me.id);
        db.bets = db.bets.filter((b) => b.userId !== me.id);
        db.mazeScores = (db.mazeScores || []).filter((x) => x.userId !== me.id);
        db.users = db.users.filter((u) => u.id !== me.id);
        db.me = null; out = { ok: true };
        break;

      /* --- Espace Surfrider (Back 1) --- */
      case 'GET /api/admin/stats': {
        // ?spot=&from=&to=&type=  ->  { total, hours, byType, bySpot:[{spot, count, polluted}], byMonth:[{month, count, polluted}] }
        needAdmin();
        const list = filterSessions(db, q);
        const byType = { bacterio: 0, chimique: 0, dechets: 0 };
        const spots = {}, months = {};
        list.forEach((s) => {
          s.pollutions.forEach((p) => { byType[p.type]++; });
          const sp = spots[s.spotId] || (spots[s.spotId] = { spot: db.spots.find((p) => p.id === s.spotId), count: 0, polluted: 0 });
          sp.count++; if (s.pollutions.length) sp.polluted++;
          const m = s.date.slice(0, 7);
          const mo = months[m] || (months[m] = { month: m, count: 0, polluted: 0 });
          mo.count++; if (s.pollutions.length) mo.polluted++;
        });
        out = {
          total: list.length, hours: Math.round(list.reduce((a, s) => a + s.duration, 0) / 60),
          symptoms: list.filter((s) => s.symptoms).length, byType,
          bySpot: Object.values(spots).sort((a, b) => b.count - a.count),
          byMonth: Object.values(months).sort((a, b) => a.month.localeCompare(b.month)),
        };
        break;
      }
      case 'GET /api/admin/export.csv': {
        needAdmin();
        const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const rows = [['id', 'date', 'duree_min', 'spot', 'ville', 'bacterio', 'chimique', 'dechets', 'symptomes']];
        filterSessions(db, q).forEach((s) => {
          const sp = db.spots.find((p) => p.id === s.spotId) || {};
          const has = (t) => (s.pollutions.some((p) => p.type === t) ? 1 : 0);
          rows.push([s.id, s.date, s.duration, sp.name, s.city, has('bacterio'), has('chimique'), has('dechets'), s.symptoms]);
        });
        out = rows.map((r) => r.map(esc).join(';')).join('\n');
        break;
      }
      /* --- Jeu du labyrinthe (Back 2) --- */
      case 'POST /api/maze/score': {
        // { name, score, timeMs, doors, finished } -> { tokensEarned, balance, rank }
        // Le serveur doit plafonner : score <= 2000, doors <= 40, timeMs >= 20000 si finished.
        needAuth();
        const name = String(body.name || me.pseudo).trim().slice(0, 20) || me.pseudo;
        const score = Math.max(-999, Math.min(2000, Math.round(Number(body.score) || 0)));
        const doors = Math.max(0, Math.min(40, Math.round(Number(body.doors) || 0)));
        const timeMs = Math.max(0, Math.round(Number(body.timeMs) || 0));
        const finished = !!body.finished && timeMs >= 20000;
        db.mazeScores = db.mazeScores || [];
        db.mazeScores.push({ userId: me.id, name, score, doors, timeMs, finished, date: today() });
        const tokensEarned = Math.max(0, Math.min(40, Math.floor(score / 25)));
        if (tokensEarned) db.tokens.push({ userId: me.id, amount: tokensEarned, reason: 'Labyrinthe', date: today() });
        const rank = db.mazeScores.filter((x) => x.score > score).length + 1;
        out = { tokensEarned, balance: balance(db, me.id), rank };
        break;
      }
      case 'GET /api/maze/leaderboard': {
        // ?board=score|time|doors -> [{ name, score, doors, timeMs, date }]
        const all = (db.mazeScores || []).slice();
        const board = q.get('board') || 'score';
        const list = board === 'time' ? all.filter((x) => x.finished).sort((a, b) => a.timeMs - b.timeMs)
          : board === 'doors' ? all.sort((a, b) => b.doors - a.doors) : all.sort((a, b) => b.score - a.score);
        out = list.slice(0, 10).map(({ name, score, doors, timeMs, date }) => ({ name, score, doors, timeMs, date }));
        break;
      }

      case 'GET /api/leaderboard': // P2 : [{ pseudo, sessions }]
        out = db.users.map((u) => ({ pseudo: u.pseudo, sessions: db.sessions.filter((s) => s.userId === u.id).length }))
          .filter((x) => x.sessions).sort((a, b) => b.sessions - a.sessions).slice(0, 10);
        break;
      default:
        err(404, 'Route inconnue : ' + route);
    }
    save(db);
    return JSON.parse(JSON.stringify(out));
  }

  window.API = {
    ApiError,
    get: (p) => call('GET', p),
    post: (p, b) => call('POST', p, b || {}),
    patch: (p, b) => call('PATCH', p, b || {}),
    del: (p) => call('DELETE', p),
    isMock: () => sessionStorage.getItem('apiMode') === 'mock',
    resetMock: () => localStorage.removeItem(KEY),
  };
})();
