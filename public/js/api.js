/* Client de l'API Surfrider (contrat : Backend/ROUTES.md).
   - Le front appelle /api/* sur sa propre origine (nginx relaie vers le back) : le cookie sid suit tout seul.
   - Si aucun back ne répond (fichiers servis par un simple serveur statique), on charge js/mock.js,
     un faux back en localStorage qui suit le même contrat (« mode démo »).
   - Forcer un mode : ?mock=1 ou ?mock=0 dans l'URL (gardé pour l'onglet), ?mock=auto pour revenir à la détection. */
(function () {
  'use strict';

  const qs = new URLSearchParams(location.search);
  if (qs.has('mock')) {
    if (qs.get('mock') === 'auto') {
      sessionStorage.removeItem('apiForce');
      sessionStorage.removeItem('apiDetected');
    } else {
      sessionStorage.setItem('apiForce', qs.get('mock') === '1' ? 'mock' : 'real');
      sessionStorage.removeItem('apiDetected');
    }
  }
  // null tant qu'aucune réponse n'est arrivée, puis 'real' ou 'mock' (mémorisé dans l'onglet).
  let mode = sessionStorage.getItem('apiForce') || sessionStorage.getItem('apiDetected');

  class ApiError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }

  const MESSAGES = {
    0: 'Serveur injoignable. Vérifiez votre connexion.',
    401: 'Connectez-vous pour continuer.',
    403: "Accès réservé à l'équipe Surfrider.",
    413: 'Données trop volumineuses.',
    500: 'Erreur du serveur, réessayez dans un instant.',
  };

  let mockLoading = null;
  function loadMock() {
    mockLoading =
      mockLoading ||
      new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'js/mock.js';
        s.onload = () => resolve(window.MockBackend);
        s.onerror = () => reject(new ApiError(0, MESSAGES[0]));
        document.head.append(s);
      });
    return mockLoading;
  }
  async function viaMock(method, path, body) {
    if (mode !== 'mock') console.info('[api] Pas de backend détecté : mode démo (localStorage).');
    mode = 'mock';
    const backend = await loadMock();
    try {
      return await backend.handle(method, path, body);
    } catch (e) {
      throw new ApiError(e.status || 500, e.message);
    }
  }

  /* ---------- Labyrinthe : classement local tant que le back n'a pas /api/maze/* ---------- */
  const MAZE_KEY = 'surfwatch-maze';
  function mazeScores() {
    try {
      return JSON.parse(localStorage.getItem(MAZE_KEY)) || [];
    } catch (_) {
      return [];
    }
  }
  function cleanScore(body) {
    const timeMs = Math.max(0, Math.round(Number(body.timeMs) || 0));
    return {
      name:
        String(body.name || 'anonyme')
          .trim()
          .slice(0, 20) || 'anonyme',
      score: Math.max(-999, Math.min(2000, Math.round(Number(body.score) || 0))),
      doors: Math.max(0, Math.min(40, Math.round(Number(body.doors) || 0))),
      timeMs,
      finished: !!body.finished && timeMs >= 20000,
      date: new Date().toISOString().slice(0, 10),
    };
  }
  function mazeBoard(list, which) {
    const sorted =
      which === 'time'
        ? list.filter((x) => x.finished).sort((a, b) => a.timeMs - b.timeMs)
        : which === 'doors'
          ? list.sort((a, b) => b.doors - a.doors)
          : list.sort((a, b) => b.score - a.score);
    return sorted.slice(0, 10);
  }
  function localMaze(method, path, body) {
    const [route, query] = path.split('?');
    const list = mazeScores();
    if (method === 'POST' && route === '/api/maze/score') {
      const s = cleanScore(body || {});
      list.push(s);
      localStorage.setItem(MAZE_KEY, JSON.stringify(list.slice(-200)));
      const rank = list.filter((x) => x.score > s.score).length + 1;
      return { tokensEarned: 0, balance: null, rank, local: true };
    }
    if (method === 'GET' && route === '/api/maze/leaderboard') {
      return mazeBoard(list, new URLSearchParams(query || '').get('board'));
    }
    throw new ApiError(404, 'Route inconnue');
  }

  async function call(method, path, body) {
    if (mode === 'mock') return viaMock(method, path, body);
    let res;
    try {
      res = await fetch(path, {
        method,
        credentials: 'same-origin',
        cache: 'no-store',
        headers:
          body === undefined
            ? { Accept: 'application/json' }
            : { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (_) {
      if (mode === 'real') throw new ApiError(0, MESSAGES[0]);
      return viaMock(method, path, body);
    }
    const type = res.headers.get('content-type') || '';
    // Une page HTML en 404/405/501 : c'est un serveur statique sans API.
    if (mode !== 'real' && [404, 405, 501].includes(res.status) && !type.includes('json'))
      return viaMock(method, path, body);
    mode = 'real';
    sessionStorage.setItem('apiDetected', 'real');
    // Le back n'a pas encore les routes du labyrinthe : classement gardé sur l'appareil.
    if (res.status === 404 && path.startsWith('/api/maze/')) return localMaze(method, path, body);
    if (res.status === 204) return null;
    const data = type.includes('json') ? await res.json().catch(() => null) : await res.text();
    if (!res.ok)
      throw new ApiError(
        res.status,
        (data && data.error) || MESSAGES[res.status] || 'Erreur ' + res.status,
      );
    return data;
  }

  window.API = {
    ApiError,
    get: (path) => call('GET', path),
    post: (path, body) => call('POST', path, body || {}),
    del: (path, body) => call('DELETE', path, body),
    isMock: () => mode === 'mock',
  };
})();
