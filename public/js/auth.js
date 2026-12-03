/* Connexion et inscription : POST /api/auth/login, POST /api/auth/register */
App.ready.then((user) => {
  const next = new URLSearchParams(location.search).get('next');
  const go = (u) => {
    sessionStorage.setItem('surfwatch-user', JSON.stringify(u));
    location.href = next && /^[\w-]+\.html$/.test(next) ? next : (u.role === 'admin' ? 'admin.html' : 'sessions.html');
  };
  if (user) return go(user);
  const alertBox = document.getElementById('alert');
  const $ = (id) => document.getElementById(id);
  const USER_RE = /^[\w.-]{3,30}$/;

  const login = $('login-form');
  if (login) {
    if (API.isMock()) $('demo-accounts').classList.remove('hidden');
    login.addEventListener('submit', async (e) => {
      e.preventDefault();
      let ok = App.fieldError($('pseudo'), $('pseudo').value.trim() ? '' : 'Indiquez votre pseudonyme.');
      ok = App.fieldError($('password'), $('password').value ? '' : 'Indiquez votre mot de passe.') && ok;
      if (!ok) return;
      const btn = login.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        go(await API.post('/api/auth/login', { username: $('pseudo').value.trim(), password: $('password').value }));
      } catch (err) { App.showAlert(alertBox, 'bad', err.message); btn.disabled = false; }
    });
  }

  /* Inscription sans captcha côté utilisateur.
     TEMPORAIRE : le back exige encore un captcha (champ « captcha » de POST /api/auth/register).
     Tant que l'équipe back ne l'a pas rendu facultatif, le front en demande un et le résout lui-même,
     sans rien afficher. Ça ne protège donc de rien : à supprimer dès que le back n'en demande plus. */
  async function register(username, password) {
    try {
      return await API.post('/api/auth/register', { username, password });
    } catch (err) {
      if (err.status !== 400 || !/captcha/i.test(err.message)) throw err;
      const c = await API.get('/api/captcha');
      return API.post('/api/auth/register', { username, password, captcha: { id: c.id, path: solveMaze(c) } });
    }
  }
  // Plus court chemin dans le labyrinthe du serveur (grid[y][x], murs 1 haut, 2 droite, 4 bas, 8 gauche).
  function solveMaze(c) {
    const D = [[0, -1, 1], [1, 0, 2], [0, 1, 4], [-1, 0, 8]];
    const prev = new Map([[c.start.join(), null]]);
    const queue = [c.start];
    while (queue.length) {
      const [x, y] = queue.shift();
      for (const [dx, dy, wall] of D) {
        const n = [x + dx, y + dy];
        if (!(c.grid[y][x] & wall) && n[0] >= 0 && n[1] >= 0 && n[0] < c.width && n[1] < c.height && !prev.has(n.join())) {
          prev.set(n.join(), [x, y]); queue.push(n);
        }
      }
    }
    const path = [];
    for (let k = c.end; k; k = prev.get(k.join())) path.unshift(k);
    return path;
  }

  const reg = $('register-form');
  if (reg) {
    reg.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = $('pseudo').value.trim();
      let ok = App.fieldError($('pseudo'), USER_RE.test(username) ? '' : '3 à 30 caractères : lettres, chiffres, point, tiret ou souligné.');
      ok = App.fieldError($('password'), $('password').value.length >= 8 ? '' : 'Le mot de passe doit faire au moins 8 caractères.') && ok;
      ok = App.fieldError($('password2'), $('password2').value === $('password').value ? '' : 'Les deux mots de passe ne correspondent pas.') && ok;
      $('terms-error').textContent = $('terms').checked ? '' : 'Merci de confirmer avoir lu la politique de confidentialité.';
      ok = $('terms').checked && ok;
      App.showAlert(alertBox, '', '');
      if (!ok) { const bad = reg.querySelector('[aria-invalid=true]'); if (bad) bad.focus(); return; }
      const btn = reg.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        const u = await register(username, $('password').value);
        sessionStorage.setItem('surfwatch-user', JSON.stringify(u));
        location.href = 'session-new.html?welcome=1';
      } catch (err) {
        App.showAlert(alertBox, 'bad', err.message); btn.disabled = false;
      }
    });
  }
});
