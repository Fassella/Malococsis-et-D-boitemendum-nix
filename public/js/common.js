/* Commun à toutes les pages : en-tête, pied de page, solde de jetons,
   bannière de consentement, mascotte, petits utilitaires. */
(function () {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
  const fmtDuration = (min) => (min >= 60 ? Math.floor(min / 60) + ' h ' + (min % 60 ? String(min % 60).padStart(2, '0') : '') : min + ' min').trim();
  // Types de pollution du back (GET /api/pollution-types)
  const POLLUTION_LABELS = { plastique: 'Plastiques / déchets', hydrocarbures: 'Hydrocarbures', eaux_usees: 'Eaux usées',
    algues: 'Algues', mousse: 'Mousse', odeur: 'Odeur', autre: 'Autre' };
  // Ressenti de l'eau (water_rating), 1 très sale à 5 très propre
  const WATER_LABELS = { 1: 'Très sale', 2: 'Sale', 3: 'Moyenne', 4: 'Propre', 5: 'Très propre' };
  const REASON_LABELS = { session: 'Session déclarée', slot: 'Machine à sous', bet: 'Pari', bonus: 'Bonus' };

  let currentUser = null;
  /* Icônes du pack Brandak (sprite assets/brandak/icons.svg) */
  const icon = (name, cls) => `<svg class="ico${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="assets/brandak/icons.svg#i-${name}"/></svg>`;
  const ALERT_ICON = { ok: 'tick', warn: 'warning', bad: 'warning' };
  const COIN = '<svg class="coin" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.5" fill="#152751"/><circle cx="10" cy="10" r="5.5" fill="none" stroke="#EAC531" stroke-width="1.6"/></svg>';

  /* Afficheur 7 segments (rappel des chiffres de la lune-chrono du pack). */
  const SEG = { a: '2,0 10,0 11,1 10,2 2,2 1,1', b: '10,2 11,1 12,2 12,8 11,9 10,8', c: '10,12 11,11 12,12 12,18 11,19 10,18',
    d: '2,18 10,18 11,19 10,20 2,20 1,19', e: '0,12 1,11 2,12 2,18 1,19 0,18', f: '0,2 1,1 2,2 2,8 1,9 0,8', g: '2,9 10,9 11,10 10,11 2,11 1,10' };
  const DIGITS = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '' };
  function seg7(value, width) {
    const str = String(value).padStart(width || 0, ' ');
    const body = [...str].map((ch, i) => {
      const on = DIGITS[ch] || '';
      return `<g transform="translate(${i * 16} 0) skewX(-6)">${Object.keys(SEG).map((k) => `<polygon points="${SEG[k]}" class="${on.includes(k) ? 'on' : 'off'}"/>`).join('')}</g>`;
    }).join('');
    return `<svg class="seg7" viewBox="-2 -1 ${str.length * 16} 22" aria-hidden="true">${body}</svg>`;
  }

  const LINKS = [
    { href: 'index.html', label: 'Accueil' },
    { href: 'session-new.html', label: 'Déclarer une session', auth: true },
    { href: 'sessions.html', label: 'Mes sessions', auth: true },
    { href: 'labyrinthe.html', label: 'Labyrinthe', auth: true },
    { href: 'games.html', label: 'Casino', auth: true },
    { href: 'admin.html', label: 'Espace Surfrider', admin: true },
    { href: 'account.html', label: 'Mon compte', auth: true },
  ];

  function tokenBalanceKey() {
    return `surfwatch-token-balance:${currentUser.id}`;
  }
  function cachedTokenBalance() {
    if (!currentUser) return '…';
    const balance = sessionStorage.getItem(tokenBalanceKey());
    return balance && /^\d+$/.test(balance) ? balance : '…';
  }
  function cacheTokenBalance(balance) {
    if (!currentUser || !/^\d+$/.test(String(balance))) return;
    sessionStorage.setItem(tokenBalanceKey(), String(balance));
  }

  function renderHeader() {
    const page = location.pathname.split('/').pop() || 'index.html';
    const links = LINKS.filter((l) => (!l.auth || currentUser) && (!l.admin || (currentUser && currentUser.role === 'admin')))
      .map((l) => `<a href="${l.href}"${l.href === page ? ' aria-current="page"' : ''}>${l.label}</a>`).join('');
    const right = currentUser
      ? `<a class="token-badge" id="token-badge" href="games.html" title="Jetons virtuels (jeu fictif)">${COIN}<span id="token-count">${cachedTokenBalance()}</span><span class="sr-only"> jetons virtuels</span></a>
         <button class="btn btn-sm btn-ghost" id="logout-btn" style="color:#fff;border-color:rgba(255,255,255,.6)">Déconnexion</button>`
      : `<a href="login.html"${page === 'login.html' ? ' aria-current="page"' : ''}>Connexion</a><a class="btn btn-sm btn-accent" href="register.html"${page === 'register.html' ? ' aria-current="page"' : ''}>Créer un compte</a>`;
    const old = document.querySelector('.site-header');
    if (old) old.remove();
    const header = document.createElement('header');
    header.className = 'site-header';
    header.innerHTML = `
      <a class="skip-link" href="#main">Aller au contenu</a>
      <div class="inner">
        <a class="brand" href="index.html"><img src="assets/brandak/moon-white.webp" alt="" width="34" height="34"><span>Surfrider<small>Suivi des sessions · Nuit de l'Info 2026</small></span></a>
        <button class="nav-toggle" aria-expanded="false" aria-controls="main-nav" aria-label="Ouvrir le menu">☰</button>
        <nav class="nav" id="main-nav" aria-label="Navigation principale">${links}${right}</nav>
      </div>`;
    document.body.prepend(header);
    const toggle = header.querySelector('.nav-toggle');
    toggle.addEventListener('click', () => {
      const open = header.querySelector('.nav').classList.toggle('open');
      toggle.setAttribute('aria-expanded', open);
    });
    const lo = header.querySelector('#logout-btn');
    if (lo) lo.addEventListener('click', async () => { try { await API.post('/api/auth/logout'); } catch (_) { /* déjà déconnecté */ } sessionStorage.removeItem('surfwatch-user'); location.href = 'index.html'; });
  }

  function renderFooter() {
    const f = document.createElement('footer');
    f.className = 'site-footer';
    f.innerHTML = `<div class="inner">
      <span class="n2i"><img src="assets/brandak/lockup-2026.webp" alt="La Nuit de l'Info 2026" width="121" height="48" loading="lazy">
        <span>Surfrider, suivi des sessions de surf. Prototype réalisé par l'équipe SurfWatch<br>pendant la Nuit de l'Info 2026, pour le défi Surfrider Foundation.</span></span>
      <span><a href="privacy.html">Confidentialité &amp; mentions légales</a> · <a href="#" id="cookie-prefs">Préférences de stockage</a></span>
    </div>`;
    document.body.append(f);
    f.querySelector('#cookie-prefs').addEventListener('click', (e) => { e.preventDefault(); showConsent(true); });
  }

  /* ---------- Jetons ---------- */
  async function refreshTokens(animate) {
    const el = document.getElementById('token-count');
    if (!el) return null;
    try {
      const t = await API.get('/api/tokens');
      el.textContent = t.balance;
      cacheTokenBalance(t.balance);
      if (animate) {
        const b = document.getElementById('token-badge');
        b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump');
      }
      return t;
    } catch (_) { el.textContent = '?'; return null; }
  }
  function setTokens(n) {
    const el = document.getElementById('token-count');
    if (el) el.textContent = n;
    cacheTokenBalance(n);
    const b = document.getElementById('token-badge');
    if (b) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }
  }

  /* ---------- Consentement ----------
     Aucun traceur, aucune mesure d'audience. Le seul cookie est le cookie
     de session (strictement nécessaire). Le stockage local optionnel sert
     uniquement au brouillon de session : il est soumis à accord. */
  const CONSENT_KEY = 'surfwatch-consent';
  const getConsent = () => { try { return JSON.parse(localStorage.getItem(CONSENT_KEY)); } catch (_) { return null; } };
  // Consentements gardés sur l'appareil : brouillons et géolocalisation (le back ne stocke pas la position).
  function setConsent(changes) {
    const c = Object.assign({ drafts: false, geoloc: false }, getConsent() || {}, changes, { date: new Date().toISOString() });
    localStorage.setItem(CONSENT_KEY, JSON.stringify(c));
    if (!c.drafts) localStorage.removeItem('surfwatch-draft');
    return c;
  }
  function showConsent(force) {
    if (!force && getConsent()) return;
    let box = document.getElementById('consent');
    if (box) box.remove();
    box = document.createElement('section');
    box.id = 'consent'; box.className = 'consent';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-labelledby', 'consent-title');
    box.innerHTML = `
      <div class="consent-head"><span class="ico-disc sm navy">${icon('lock')}</span><h2 id="consent-title">Vos données, votre choix</h2></div>
      <p>Ce site n'utilise <strong>aucun traceur publicitaire ni mesure d'audience</strong>.
      Un cookie de connexion, indispensable, est déposé quand vous vous connectez.</p>
      <p>Voulez-vous qu'on garde le <strong>brouillon de votre déclaration</strong> sur cet appareil si vous quittez la page ?</p>
      <div class="row">
        <button class="btn" data-c="1">Oui, garder mes brouillons</button>
        <button class="btn btn-ghost" data-c="0">Non merci</button>
        <a href="privacy.html">En savoir plus</a>
      </div>`;
    document.body.append(box);
    box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      setConsent({ drafts: b.dataset.c === '1' }); box.remove();
    }));
    box.querySelector('button').focus({ preventScroll: true });
  }

  /* ---------- Mascotte phoque (états : happy, worried, sleep, party) ---------- */
  const Seal = {
    svg(state, size) {
      size = size || 110;
      const eyes = state === 'sleep'
        ? '<path d="M38 40q4 3 8 0M58 40q4 3 8 0" stroke="#1a2a30" stroke-width="2.5" fill="none" stroke-linecap="round"/>'
        : '<circle cx="42" cy="40" r="4.5" fill="#1a2a30"/><circle cx="62" cy="40" r="4.5" fill="#1a2a30"/><circle cx="43.5" cy="38.5" r="1.4" fill="#fff"/><circle cx="63.5" cy="38.5" r="1.4" fill="#fff"/>';
      const mouth = {
        happy: '<path d="M46 55q6 6 12 0" stroke="#1a2a30" stroke-width="2.5" fill="none" stroke-linecap="round"/>',
        party: '<path d="M44 53q8 12 16 0z" fill="#c0392b"/>',
        worried: '<path d="M46 59q6 -6 12 0" stroke="#1a2a30" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M36 32l10 3M68 32l-10 3" stroke="#1a2a30" stroke-width="2" stroke-linecap="round"/>',
        sleep: '<ellipse cx="52" cy="57" rx="3" ry="2" fill="#1a2a30"/><text x="78" y="22" font-size="14" fill="#1F47AC" font-family="sans-serif">z</text><text x="86" y="12" font-size="10" fill="#1F47AC" font-family="sans-serif">z</text>',
      }[state] || '';
      const extra = state === 'party' ? '<path d="M40 14l12 -12l12 12z" fill="#EAC531"/><circle cx="52" cy="2" r="3" fill="#e74c3c"/>'
        : state === 'worried' ? '<path d="M74 30q3 6 0 8q-3 -2 0 -8z" fill="#5dade2"/>' : '';
      const body = state === 'worried' ? '#a9b7bb' : '#b7c6ca';
      return `<svg class="seal" viewBox="0 0 104 80" width="${size}" height="${Math.round(size * 0.77)}" aria-hidden="true" focusable="false">
        <ellipse cx="52" cy="72" rx="40" ry="6" fill="#1F47AC" opacity=".25"/>
        <path d="M14 68q-10 -2 -8 -10q8 2 14 4z" fill="${body}"/>
        <path d="M90 68q10 -2 8 -10q-8 2 -14 4z" fill="${body}"/>
        <ellipse cx="52" cy="46" rx="34" ry="26" fill="${body}"/>
        <ellipse cx="52" cy="54" rx="13" ry="9" fill="#dfe8ea"/>
        ${eyes}<ellipse cx="52" cy="50" rx="4" ry="3" fill="#1a2a30"/>${mouth}
        <path d="M34 52l-10 -2M34 55l-10 1M70 52l10 -2M70 55l10 1" stroke="#6d7f84" stroke-width="1.2"/>
        ${extra}</svg>`;
    },
    render(el, state, message) {
      if (!el) return;
      el.innerHTML = `<div class="seal-wrap">${this.svg(state)}<p class="seal-bubble" role="status">${esc(message)}</p></div>`;
    },
  };

  /* ---------- Auth ---------- */
  async function loadUser() {
    try { currentUser = await API.get('/api/auth/me'); } catch (_) { currentUser = null; }
    sessionStorage.setItem('surfwatch-user', JSON.stringify(currentUser));
    return currentUser;
  }
  function requireAuth(role) {
    if (!currentUser) { location.href = 'login.html?next=' + encodeURIComponent(location.pathname.split('/').pop()); return false; }
    if (role && currentUser.role !== role) { location.href = 'index.html'; return false; }
    return true;
  }

  /* ---------- Formulaires ---------- */
  function fieldError(input, msg) {
    const id = input.id + '-error';
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('p'); el.id = id; el.className = 'error-msg';
      (input.closest('.field') || input.parentNode).append(el);
    }
    el.textContent = msg || '';
    if (msg) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', ((input.getAttribute('aria-describedby') || '').replace(id, '') + ' ' + id).trim());
    } else input.removeAttribute('aria-invalid');
    return !msg;
  }
  function showAlert(container, kind, msg) {
    container.innerHTML = msg ? `<div class="alert alert-${kind}" role="${kind === 'bad' ? 'alert' : 'status'}">${icon(ALERT_ICON[kind] || 'bulb')}<span>${esc(msg)}</span></div>` : '';
  }

  /* ---------- Démarrage ---------- */
  // En-tête affiché tout de suite (utilisateur en cache), puis mis à jour.
  try { currentUser = JSON.parse(sessionStorage.getItem('surfwatch-user')); } catch (_) { currentUser = null; }
  renderHeader();
  renderFooter();
  const ready = (async () => {
    const cachedAuth = Boolean(currentUser);
    const cachedRole = currentUser && currentUser.role;
    await loadUser();
    // Mode connu après le premier appel : on signale le mode démo dans le pied de page.
    if (API.isMock()) document.querySelector('.site-footer .inner').insertAdjacentHTML('beforeend',
      '<span class="demo-tag" title="Aucun serveur détecté : données factices gardées dans ce navigateur">Mode démo</span>');
    if (Boolean(currentUser) !== cachedAuth || (currentUser && currentUser.role !== cachedRole)) renderHeader();
    if (currentUser) refreshTokens();
    showConsent(false);
    return currentUser;
  })();

  window.App = {
    ready, esc, seg7, icon, fmtDate, fmtDuration, POLLUTION_LABELS, WATER_LABELS, REASON_LABELS, Seal,
    user: () => currentUser, requireAuth, refreshTokens, setTokens,
    getConsent, setConsent, fieldError, showAlert,
  };
})();
