/* Commun à toutes les pages : en-tête, pied de page, solde de jetons,
   bannière de consentement, mascotte, petits utilitaires (window.App). */
(function () {
  'use strict';

  /* ---------- Utilitaires ---------- */
  const esc = (s) =>
    String(s == null ? '' : s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const fmtDate = (d) =>
    new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString('fr-FR', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  const fmtDuration = (min) =>
    min >= 60
      ? `${Math.floor(min / 60)} h ${min % 60 ? String(min % 60).padStart(2, '0') : ''}`.trim()
      : min + ' min';
  const fmtNumber = (n, digits) => Number(n).toFixed(digits).replace('.', ',');
  // Date du jour au format AAAA-MM-JJ sur le fuseau Europe/Paris (alignée avec le back).
  const todayIso = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());

  const POLLUTION_LABELS = {
    plastique: 'Plastiques / déchets',
    hydrocarbures: 'Hydrocarbures',
    eaux_usees: 'Eaux usées',
    algues: 'Algues',
    mousse: 'Mousse',
    odeur: 'Odeur',
    autre: 'Autre',
  };
  const WATER_LABELS = { 1: 'Très sale', 2: 'Sale', 3: 'Moyenne', 4: 'Propre', 5: 'Très propre' };
  const REASON_LABELS = {
    session: 'Session déclarée',
    slot: 'Casino',
    bet: 'Pari',
    bonus: 'Bonus',
  };
  const RANKS = [
    { id: 'cuivre', label: 'Cuivre', minPoints: 0, color: '#b87333', bg: '#f8ede3', border: '#c9884a' },
    { id: 'bronze', label: 'Bronze', minPoints: 1000, color: '#9c5a25', bg: '#f4e6d8', border: '#b67237' },
    { id: 'argent', label: 'Argent', minPoints: 3000, color: '#5c6b82', bg: '#edf1f7', border: '#8e9db5' },
    { id: 'gold', label: 'Gold', minPoints: 7000, color: '#a37b00', bg: '#fdf6d8', border: '#eac531' },
    { id: 'emeraude', label: 'Émeraude', minPoints: 15000, color: '#0f7a53', bg: '#e2f7ee', border: '#20b27b' },
    { id: 'champion', label: 'Champion', minPoints: 30000, color: '#5b21b6', bg: '#f1e9fe', border: '#8b5cf6' },
  ];
  function rankShield(rankId, size = 18) {
    const r = RANKS.find((x) => x.id === rankId) || RANKS[0];
    return `<svg class="rank-shield" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2L4 5.5v6.2c0 5.1 3.4 9.5 8 10.8 4.6-1.3 8-5.7 8-10.8V5.5L12 2z" fill="${r.bg}" stroke="${r.color}" stroke-width="2" stroke-linejoin="round"/>
      <path d="M12 6.5l1.6 3.3 3.6.5-2.6 2.5.6 3.6L12 14.7l-3.2 1.7.6-3.6-2.6-2.5 3.6-.5z" fill="${r.color}"/>
    </svg>`;
  }

  // Icônes du pack Brandak (sprite assets/brandak/icons.svg)
  const icon = (name, cls) =>
    `<svg class="ico${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="assets/brandak/icons.svg#i-${name}"/></svg>`;
  const COIN =
    '<svg class="coin" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.5" fill="#152751"/><circle cx="10" cy="10" r="5.5" fill="none" stroke="#EAC531" stroke-width="1.6"/></svg>';

  /* Afficheur 7 segments (rappel des chiffres de la lune-chrono du pack) */
  const SEG = {
    a: '2,0 10,0 11,1 10,2 2,2 1,1',
    b: '10,2 11,1 12,2 12,8 11,9 10,8',
    c: '10,12 11,11 12,12 12,18 11,19 10,18',
    d: '2,18 10,18 11,19 10,20 2,20 1,19',
    e: '0,12 1,11 2,12 2,18 1,19 0,18',
    f: '0,2 1,1 2,2 2,8 1,9 0,8',
    g: '2,9 10,9 11,10 10,11 2,11 1,10',
  };
  const DIGITS = {
    0: 'abcdef',
    1: 'bc',
    2: 'abdeg',
    3: 'abcdg',
    4: 'bcfg',
    5: 'acdfg',
    6: 'acdefg',
    7: 'abc',
    8: 'abcdefg',
    9: 'abcdfg',
    '-': 'g',
    ' ': '',
  };
  function seg7(value, width) {
    const str = String(value).padStart(width || 0, ' ');
    const digits = [...str]
      .map((ch, i) => {
        const on = DIGITS[ch] || '';
        return `<g transform="translate(${i * 16} 0) skewX(-6)">${Object.keys(SEG)
          .map((k) => `<polygon points="${SEG[k]}" class="${on.includes(k) ? 'on' : 'off'}"/>`)
          .join('')}</g>`;
      })
      .join('');
    return `<svg class="seg7" viewBox="-2 -1 ${str.length * 16} 22" aria-hidden="true">${digits}</svg>`;
  }

  /* ---------- En-tête et pied de page ---------- */
  const USER_KEY = 'surfwatch-user';
  let currentUser = null;
  let authGuard = null;
  const LINKS = [
    { href: 'index.html', label: 'Accueil' },
    { href: 'spots.html', label: 'Plages' },
    { href: 'session-new.html', label: 'Déclarer', auth: true },
    { href: 'sessions.html', label: 'Mes sessions', auth: true },
    { href: 'labyrinthe.html', label: 'Labyrinthe', auth: true },
    { href: 'games.html', label: 'Casino', auth: true },
    { href: 'admin.html', label: 'Surfrider', admin: true },
    { href: 'account.html', label: 'Mon compte', auth: true },
  ];
  const page = location.pathname.split('/').pop() || 'index.html';
  const current = (href) => (href === page ? ' aria-current="page"' : '');

  const balanceKey = () => (currentUser ? 'surfwatch-token-balance:' + currentUser.id : null);
  const rankKey = () => (currentUser ? 'surfwatch-rank:' + currentUser.id : null);
  function clearCachedBalances() {
    for (const k of Object.keys(sessionStorage)) {
      if (k.startsWith('surfwatch-token-balance:') || k.startsWith('surfwatch-rank:')) {
        sessionStorage.removeItem(k);
      }
    }
  }
  function cachedBalance() {
    const key = balanceKey();
    const b = key && sessionStorage.getItem(key);
    return b && /^-?\d+$/.test(b) ? b : '…';
  }
  function cachedRank() {
    const key = rankKey();
    const raw = key && sessionStorage.getItem(key);
    try {
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && parsed.id && parsed.label) return parsed;
    } catch (_) {
      /* ignore */
    }
    return RANKS[0];
  }

  function renderHeader() {
    const links = LINKS.filter(
      (l) =>
        (!l.auth || currentUser) && (!l.admin || (currentUser && currentUser.role === 'admin')),
    )
      .map((l) => `<a href="${l.href}"${current(l.href)}>${l.label}</a>`)
      .join('');
    const cr = cachedRank();
    const right = currentUser
      ? `<a class="rank-badge rank-${cr.id}" id="rank-badge" href="ranked.html" title="Mon rang Ranked">${rankShield(cr.id, 15)}<span id="rank-label">${esc(cr.label)}</span></a>
         <a class="token-badge" id="token-badge" href="games.html" title="Mes jetons">${COIN}<span id="token-count">${cachedBalance()}</span><span class="sr-only"> jetons virtuels</span></a>
         <button type="button" class="btn btn-sm btn-ghost btn-logout" id="logout-btn">Déconnexion</button>`
      : `<a href="ranked.html"${current('ranked.html')}>Ranked</a><a href="login.html"${current('login.html')}>Connexion</a><a class="btn btn-sm btn-accent" href="register.html"${current('register.html')}>Créer un compte</a>`;
    const old = document.querySelector('.site-header');
    if (old) old.remove();
    const header = document.createElement('header');
    header.className = 'site-header';
    header.innerHTML = `
      <a class="skip-link" href="#main">Aller au contenu</a>
      <div class="inner">
        <a class="brand" href="index.html"><img src="assets/brandak/moon.webp" alt="" width="30" height="30"><span>Surfrider<small>Carnet côtier · N2I 2026</small></span></a>
        <button type="button" class="nav-toggle" aria-expanded="false" aria-controls="main-nav" aria-label="Ouvrir le menu">☰</button>
        <nav class="nav" id="main-nav" aria-label="Navigation principale">${links}${right}</nav>
      </div>`;
    document.body.prepend(header);
    const toggle = header.querySelector('.nav-toggle');
    toggle.addEventListener('click', () =>
      toggle.setAttribute('aria-expanded', header.querySelector('.nav').classList.toggle('open')),
    );
    const logout = header.querySelector('#logout-btn');
    if (logout)
      logout.addEventListener('click', async () => {
        try {
          await API.post('/api/auth/logout');
        } catch (_) {
          /* déjà déconnecté */
        }
        rememberUser(null);
        clearCachedBalances();
        location.href = 'index.html';
      });
  }

  function renderFooter() {
    const shareUrl = encodeURIComponent(location.href);
    const shareText = encodeURIComponent(
      `${document.title || 'SurfWatch · Nuit de l’Info 2026'} — Suivi citoyen de la qualité de l’eau`,
    );
    const shareCombined = encodeURIComponent(
      `${document.title || 'SurfWatch · Nuit de l’Info 2026'} ${location.href}`,
    );
    const footer = document.createElement('footer');
    footer.className = 'site-footer';
    footer.innerHTML = `<div class="inner">
      <span class="n2i"><img src="assets/brandak/lockup-2026.webp" alt="La Nuit de l'Info 2026" width="121" height="48" loading="lazy">
        <span>SurfWatch · Suivi des sessions de surf. Prototype réalisé par l'équipe <strong>Malococsis</strong><br>pendant la Nuit de l'Info 2026 (indépendant de Surfrider Foundation Europe).</span></span>
      <div class="share-bar" aria-label="Partager cette page sans traceur">
        <span class="share-label">Partager :</span>
        <a class="share-btn" href="https://bsky.app/intent/compose?text=${shareCombined}" target="_blank" rel="noopener noreferrer" aria-label="Partager sur Bluesky">
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 10.8c-1.1-2.1-4-6-6.7-7.9C2.7 1.1 1.7 1.4 1.1 1.7.4 2 .2 3.1.2 3.8c0 .7.4 5.7.6 6.5.8 2.8 3.7 3.7 6.3 3.3-4.6.7-5.8 3.2-3.3 5.7 4.7 4.7 6.9-1.2 7.5-2.8l.7-1.9.7 1.9c.6 1.6 2.8 7.5 7.5 2.8 2.5-2.5 1.3-5-3.3-5.7 2.6.4 5.5-.5 6.3-3.3.2-.8.6-5.8.6-6.5 0-.7-.2-1.8-.9-2.1-.6-.3-1.6-.6-4.2 1.2-2.7 1.9-5.6 5.8-6.7 7.9Z"/></svg>
          Bluesky
        </a>
        <a class="share-btn" href="https://www.linkedin.com/sharing/share-offsite/?url=${shareUrl}" target="_blank" rel="noopener noreferrer" aria-label="Partager sur LinkedIn">
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6.94 8.5H3.56V19.5H6.94V8.5ZM5.25 3.5A2 2 0 1 0 5.26 7.5 2 2 0 0 0 5.25 3.5ZM20.44 13.02C20.44 9.88 18.76 8.22 16.16 8.22 14.37 8.22 13.48 9.21 13.02 9.93V8.5H9.65C9.7 9.48 9.65 19.5 9.65 19.5H13.02V13.36C13.02 13.02 13.05 12.69 13.15 12.45 13.42 11.78 14.03 11.09 15.07 11.09 16.41 11.09 17.06 12.11 17.06 13.6V19.5H20.44V13.02Z"/></svg>
          LinkedIn
        </a>
        <a class="share-btn" href="https://twitter.com/intent/tweet?url=${shareUrl}&text=${shareText}" target="_blank" rel="noopener noreferrer" aria-label="Partager sur X">
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.24 2.25h3.3l-7.22 8.26L22.8 21.75h-6.64l-5.2-6.8-5.95 6.8H1.7l7.73-8.84L1.25 2.25h6.8l4.7 6.22 5.49-6.22Zm-1.16 17.52h1.83L7.08 4.13H5.12l11.96 15.64Z"/></svg>
          X
        </a>
        <button type="button" class="share-btn share-copy" id="share-copy-btn">Copier le lien</button>
      </div>
      <div class="footer-links">
        <a href="mentions-legales.html">Mentions légales</a> ·
        <a href="privacy.html">Politique de confidentialité</a> ·
        <a href="audience.html">Statistiques d'audience</a> ·
        <button type="button" class="link-btn" id="consent-prefs">Préférences de confidentialité</button>
      </div>
    </div>`;
    document.body.append(footer);
    footer.querySelector('#consent-prefs').addEventListener('click', () => showConsent(true));
    document.getElementById('open-consent-prefs')?.addEventListener('click', () => showConsent(true));
    const copyBtn = footer.querySelector('#share-copy-btn');
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        copyBtn.textContent = 'Lien copié !';
        setTimeout(() => {
          copyBtn.textContent = 'Copier le lien';
        }, 1800);
      } catch (_) {
        copyBtn.textContent = location.href;
      }
    });
  }

  /* ---------- Jetons ---------- */
  // Un solde reçu d'une partie pendant qu'on relisait /api/tokens est plus récent que cette lecture.
  let tokensVersion = 0;
  let lastTokens = null;
  function setTokens(n) {
    tokensVersion++;
    lastTokens = n;
    const el = document.getElementById('token-count');
    if (!el) return;
    el.textContent = n;
    const key = balanceKey();
    if (key) sessionStorage.setItem(key, String(n));
    document.dispatchEvent(new CustomEvent('tokens:change', { detail: n }));
    const badge = document.getElementById('token-badge');
    if (!badge) return;
    badge.classList.remove('bump');
    void badge.offsetWidth;
    badge.classList.add('bump');
  }
  async function refreshTokens() {
    const el = document.getElementById('token-count');
    if (!el) return null;
    const version = tokensVersion;
    try {
      const t = await API.get('/api/tokens');
      if (version !== tokensVersion) return { ...t, balance: lastTokens };
      el.textContent = t.balance;
      const key = balanceKey();
      if (key) sessionStorage.setItem(key, String(t.balance));
      return t;
    } catch (_) {
      el.textContent = '?';
      return null;
    }
  }

  function setRank(rankInfo) {
    const r = rankInfo && rankInfo.rank ? rankInfo.rank : rankInfo;
    if (!r || !r.id) return;
    // La carte de rang du casino (js/games.js) se met à jour à chaque partie, quel que soit le jeu.
    if (rankInfo && typeof rankInfo.points === 'number') {
      document.dispatchEvent(new CustomEvent('rank:change', { detail: rankInfo }));
    }
    const key = rankKey();
    if (key) sessionStorage.setItem(key, JSON.stringify({ id: r.id, label: r.label }));
    const badge = document.getElementById('rank-badge');
    if (!badge) return;
    badge.className = `rank-badge rank-${r.id}`;
    badge.innerHTML = `${rankShield(r.id, 15)}<span id="rank-label">${esc(r.label)}</span>`;
    if (rankInfo && rankInfo.promoted) {
      badge.classList.remove('bump');
      void badge.offsetWidth;
      badge.classList.add('bump');
    }
  }
  async function refreshRank() {
    if (!currentUser) return null;
    try {
      const data = await API.get('/api/ranked/me');
      setRank(data);
      return data;
    } catch (_) {
      return null;
    }
  }

  /* Passage de rang : plein écran, l'ancien écusson se brise, le nouveau tombe dans un halo de lumière
     à sa couleur, puis confettis et nom du rang lettre par lettre. Clic ou Échap pour fermer. */
  let rankUpTimer = null;
  function showRankUp(prevRank, nextRank, points) {
    const resolve = (r) => {
      const id = r && typeof r === 'object' ? r.id : r;
      return RANKS.find((x) => x.id === id) || (r && r.id ? r : RANKS[0]);
    };
    const prev = resolve(prevRank);
    const next = resolve(nextRank);
    if (!next || prev.id === next.id) return;
    const after = RANKS[RANKS.findIndex((r) => r.id === next.id) + 1];

    let overlay = document.getElementById('rankup-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'rankup-overlay';
      overlay.className = 'rankup-overlay';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-live', 'polite');
      overlay.setAttribute('aria-hidden', 'true');
      overlay.addEventListener('click', hideRankUp);
      document.addEventListener('keydown', (e) => e.key === 'Escape' && hideRankUp());
      document.body.append(overlay);
    }
    clearTimeout(rankUpTimer);

    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const palette = [next.color, next.border, '#EAC531', '#ffffff'];
    const confetti = reduced
      ? ''
      : Array.from({ length: 46 }, (_, i) => {
          const angle = (i / 46) * Math.PI * 2 + Math.random() * 0.3;
          const dist = 160 + Math.random() * 220;
          const style = [
            `--dx:${Math.round(Math.cos(angle) * dist)}px`,
            `--dy:${Math.round(Math.sin(angle) * dist * 0.75 - 40)}px`,
            `--rot:${Math.round(Math.random() * 720 - 360)}deg`,
            `--delay:${(1.05 + Math.random() * 0.2).toFixed(2)}s`,
            `background:${palette[i % palette.length]}`,
          ].join(';');
          return `<i class="rankup-confetti${i % 3 ? '' : ' is-round'}" style="${style}"></i>`;
        }).join('');
    const letters = [...next.label]
      .map((ch, i) => `<span style="--i:${i}">${esc(ch)}</span>`)
      .join('');

    overlay.innerHTML = `
      <div class="rankup-scene" style="--rank:${next.color};--rank-bg:${next.bg};--rank-border:${next.border}">
        <p class="rankup-eyebrow">Nouveau rang débloqué</p>
        <div class="rankup-stage">
          <div class="rankup-rays" aria-hidden="true"></div>
          <div class="rankup-ring" aria-hidden="true"></div>
          <div class="rankup-old">${rankShield(prev.id, 110)}</div>
          <div class="rankup-new">${rankShield(next.id, 150)}</div>
          ${confetti}
        </div>
        <h2 class="rankup-name" aria-label="${esc(next.label)}">${letters}</h2>
        <p class="rankup-path">${esc(prev.label)} → ${esc(next.label)}${points != null ? ` · ${Number(points).toLocaleString('fr-FR')} pts` : ''}</p>
        ${after ? `<p class="rankup-next">Prochain palier : ${esc(after.label)} à ${after.minPoints.toLocaleString('fr-FR')} pts</p>` : '<p class="rankup-next">Rang maximal atteint !</p>'}
        <p class="rankup-hint">Toucher pour continuer</p>
      </div>`;
    overlay.setAttribute('aria-hidden', 'false');
    void overlay.offsetWidth;
    overlay.classList.add('is-visible');
    rankUpTimer = setTimeout(hideRankUp, reduced ? 2500 : 5200);
  }
  function hideRankUp() {
    const overlay = document.getElementById('rankup-overlay');
    if (!overlay || !overlay.classList.contains('is-visible')) return;
    clearTimeout(rankUpTimer);
    overlay.classList.remove('is-visible');
    overlay.setAttribute('aria-hidden', 'true');
    setTimeout(() => {
      if (overlay.getAttribute('aria-hidden') === 'true') overlay.innerHTML = '';
    }, 300);
  }

  /* ---------- Consentement CNIL ----------
     Aucun cookie publicitaire ni traceur tiers.
     - Cookie sid : strictement nécessaire à la connexion (hors consentement).
     - Mesure d'audience interne (POST /api/audience/hit) : sans cookie, sans IP, exemptée CNIL, avec droit d'opposition.
     - Brouillons locaux et géolocalisation navigateur : soumis à consentement préalable. */
  const CONSENT_KEY = 'surfwatch-consent';
  const DRAFT_KEY = 'surfwatch-draft';
  function getConsent() {
    try {
      return JSON.parse(localStorage.getItem(CONSENT_KEY));
    } catch (_) {
      return null;
    }
  }
  function setConsent(changes) {
    const c = {
      drafts: false,
      geoloc: false,
      audience: true,
      ...getConsent(),
      ...changes,
      date: new Date().toISOString(),
    };
    localStorage.setItem(CONSENT_KEY, JSON.stringify(c));
    if (!c.drafts) localStorage.removeItem(DRAFT_KEY);
    return c;
  }
  function showConsent(force) {
    const existing = getConsent();
    if (!force && existing) return;
    const old = document.getElementById('consent');
    if (old) old.remove();
    const cur = { drafts: false, geoloc: false, audience: true, ...existing };
    const box = document.createElement('section');
    box.id = 'consent';
    box.className = 'consent';
    box.setAttribute('aria-labelledby', 'consent-title');
    box.innerHTML = `
      <div class="consent-head"><span class="ico-disc sm navy">${icon('lock')}</span><h2 id="consent-title">Vos données, votre choix (CNIL)</h2></div>
      <p>Ce site n'utilise <strong>aucun cookie publicitaire ni traceur tiers</strong> (les boutons de partage sont de simples liens statiques).
      Un cookie de session (<code>sid</code>), strictement nécessaire, est déposé uniquement à la connexion.</p>
      <p>Une <strong>mesure d'audience interne anonyme</strong> (0 cookie, 0 IP, exemptée CNIL) compte les pages vues.
      Choisissez si vous autorisez les <strong>brouillons locaux</strong> et la <strong>géolocalisation navigateur</strong> :</p>
      <div class="consent-actions">
        <button type="button" class="btn-consent-eq" data-consent-all="1">Tout accepter</button>
        <button type="button" class="btn-consent-eq" data-consent-all="0">Tout refuser</button>
        <button type="button" class="btn btn-soft btn-sm" id="consent-customize" aria-expanded="false">Personnaliser</button>
      </div>
      <div class="consent-panel hidden" id="consent-panel">
        <label class="consent-opt"><input type="checkbox" id="c-drafts" ${cur.drafts ? 'checked' : ''}><span><strong>Brouillons locaux</strong> — conserver votre formulaire en cours sur cet appareil (soumis au consentement).</span></label>
        <label class="consent-opt"><input type="checkbox" id="c-geoloc" ${cur.geoloc ? 'checked' : ''}><span><strong>Géolocalisation navigateur</strong> — trouver la plage la plus proche (calcul local, jamais envoyée au serveur).</span></label>
        <label class="consent-opt"><input type="checkbox" id="c-audience" ${cur.audience !== false ? 'checked' : ''}><span><strong>Mesure d'audience interne anonyme</strong> — comptage des vues sans cookie ni IP (exemptée CNIL · décocher pour vous opposer).</span></label>
        <div class="row mt-sm"><button type="button" class="btn btn-sm" id="consent-save">Enregistrer mes choix</button></div>
      </div>
      <p class="hint consent-links"><a href="mentions-legales.html">Mentions légales</a> · <a href="privacy.html#cookies">Politique de confidentialité</a> · <a href="audience.html">Voir les statistiques</a></p>`;
    document.body.append(box);
    box.querySelectorAll('[data-consent-all]').forEach((b) =>
      b.addEventListener('click', () => {
        const accept = b.dataset.consentAll === '1';
        setConsent({ drafts: accept, geoloc: accept, audience: accept });
        box.remove();
      }),
    );
    const customBtn = box.querySelector('#consent-customize');
    const panel = box.querySelector('#consent-panel');
    customBtn.addEventListener('click', () => {
      const open = panel.classList.toggle('hidden');
      customBtn.setAttribute('aria-expanded', String(!open));
    });
    box.querySelector('#consent-save').addEventListener('click', () => {
      setConsent({
        drafts: box.querySelector('#c-drafts').checked,
        geoloc: box.querySelector('#c-geoloc').checked,
        audience: box.querySelector('#c-audience').checked,
      });
      box.remove();
    });
    if (force) box.querySelector('[data-consent-all="1"]').focus();
  }

  /* ---------- Mascotte Phoquinette (états : happy, worried, sleep, party) ---------- */
  const Seal = {
    svg(state, size) {
      size = size || 110;
      const eyes =
        state === 'sleep'
          ? '<path d="M38 40q4 3 8 0M58 40q4 3 8 0" stroke="#1a2a30" stroke-width="2.5" fill="none" stroke-linecap="round"/>'
          : '<circle cx="42" cy="40" r="4.5" fill="#1a2a30"/><circle cx="62" cy="40" r="4.5" fill="#1a2a30"/><circle cx="43.5" cy="38.5" r="1.4" fill="#fff"/><circle cx="63.5" cy="38.5" r="1.4" fill="#fff"/>';
      const mouth =
        {
          happy:
            '<path d="M46 55q6 6 12 0" stroke="#1a2a30" stroke-width="2.5" fill="none" stroke-linecap="round"/>',
          party: '<path d="M44 53q8 12 16 0z" fill="#c0392b"/>',
          worried:
            '<path d="M46 59q6 -6 12 0" stroke="#1a2a30" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M36 32l10 3M68 32l-10 3" stroke="#1a2a30" stroke-width="2" stroke-linecap="round"/>',
          sleep:
            '<ellipse cx="52" cy="57" rx="3" ry="2" fill="#1a2a30"/><text x="78" y="22" font-size="14" fill="#1F47AC" font-family="sans-serif">z</text><text x="86" y="12" font-size="10" fill="#1F47AC" font-family="sans-serif">z</text>',
        }[state] || '';
      const extra =
        state === 'party'
          ? '<path d="M40 14l12 -12l12 12z" fill="#EAC531"/><circle cx="52" cy="2" r="3" fill="#e74c3c"/>'
          : state === 'worried'
            ? '<path d="M74 30q3 6 0 8q-3 -2 0 -8z" fill="#5dade2"/>'
            : '';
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
      if (el)
        el.innerHTML = `<div class="seal-wrap">${this.svg(state)}<p class="seal-bubble" role="status">${esc(message)}</p></div>`;
    },
  };

  /* ---------- Connexion ---------- */
  function rememberUser(u) {
    currentUser = u || null;
    if (currentUser) sessionStorage.setItem(USER_KEY, JSON.stringify(currentUser));
    else sessionStorage.removeItem(USER_KEY);
  }
  function requireAuth(role) {
    authGuard = { role };
    if (!currentUser) {
      location.href = 'login.html?next=' + encodeURIComponent(page);
      return false;
    }
    if (role && currentUser.role !== role) {
      location.href = 'index.html';
      return false;
    }
    return true;
  }

  /* ---------- Formulaires ---------- */
  // Affiche (ou efface, msg vide) l'erreur d'un champ ; renvoie true si le champ est valide.
  function fieldError(input, msg) {
    const id = input.id + '-error';
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('p');
      el.id = id;
      el.className = 'error-msg';
      (input.closest('.field') || input.parentNode).append(el);
    }
    el.textContent = msg || '';
    const described = (input.getAttribute('aria-describedby') || '')
      .split(' ')
      .filter((x) => x && x !== id);
    if (msg) {
      input.setAttribute('aria-invalid', 'true');
      described.push(id);
    } else input.removeAttribute('aria-invalid');
    if (described.length) input.setAttribute('aria-describedby', described.join(' '));
    else input.removeAttribute('aria-describedby');
    return !msg;
  }
  const ALERT_ICON = { ok: 'tick', warn: 'warning', bad: 'warning' };
  function showAlert(container, kind, msg) {
    container.innerHTML = msg
      ? `<div class="alert alert-${kind}" role="${kind === 'bad' ? 'alert' : 'status'}">${icon(ALERT_ICON[kind] || 'bulb')}<span>${esc(msg)}</span></div>`
      : '';
  }
  // Télécharge un texte comme fichier (export RGPD, CSV en mode démo).
  function download(content, filename, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------- Démarrage ---------- */
  // En-tête affiché tout de suite avec l'utilisateur en cache, puis corrigé après /api/auth/me.
  try {
    currentUser = JSON.parse(sessionStorage.getItem(USER_KEY));
  } catch (_) {
    currentUser = null;
  }
  renderHeader();
  renderFooter();

  async function checkAuth() {
    let user = null;
    try {
      user = await API.get('/api/auth/me');
    } catch (err) {
      if (err && err.status === 401) {
        rememberUser(null);
        return null;
      }
      // Panne passagère / réveil d'instance : on réessaie une fois avant de trancher.
      await new Promise((r) => setTimeout(r, 400));
      try {
        user = await API.get('/api/auth/me');
      } catch (err2) {
        if (err2 && err2.status === 401) {
          rememberUser(null);
          return null;
        }
        return currentUser || null;
      }
    }
    rememberUser(user);
    return user;
  }

  const ready = (async () => {
    const before = JSON.stringify(currentUser);
    const user = await checkAuth();
    if (API.isMock())
      document
        .querySelector('.site-footer .inner')
        .insertAdjacentHTML(
          'beforeend',
          '<span class="demo-tag" title="Aucun serveur détecté : données factices gardées dans ce navigateur">Mode démo</span>',
        );
    if (JSON.stringify(user) !== before) renderHeader();
    if (user) {
      refreshTokens();
      refreshRank();
    }
    showConsent(false);
    return user;
  })();

  // Retour arrière depuis le cache du navigateur (bfcache) : revérifier la session.
  window.addEventListener('pageshow', async (e) => {
    if (!e.persisted) return;
    const before = JSON.stringify(currentUser);
    const user = await checkAuth();
    if (JSON.stringify(user) !== before) renderHeader();
    if (user) {
      refreshTokens();
      refreshRank();
    }
    if (authGuard) requireAuth(authGuard.role);
  });

  /* ---------- Mesure d'audience interne exemptée CNIL + télémétrie sobriété ---------- */
  function audienceAllowed() {
    const c = getConsent();
    return !c || c.audience !== false;
  }
  function recordAudienceHit() {
    if (API.isMock() || !audienceAllowed()) return;
    try {
      fetch('/api/audience/hit', {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ page: location.pathname || '/' }),
        keepalive: true,
      }).catch(() => {});
    } catch (_) {
      /* mesure best-effort */
    }
  }
  function sendFrontMetric(payload) {
    if (!audienceAllowed()) return;
    try {
      const json = JSON.stringify(payload);
      fetch('/api/telemetry/front', {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: json,
        keepalive: true,
      }).catch(() => {});
    } catch (_) {
      /* télémétrie best-effort */
    }
  }
  function reportFrontMetrics() {
    if (API.isMock() || !audienceAllowed() || typeof performance === 'undefined') return;
    const nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    const resources = (performance.getEntriesByType && performance.getEntriesByType('resource')) || [];
    const fcp = performance.getEntriesByName && performance.getEntriesByName('first-contentful-paint')[0];
    let bytes = nav && nav.transferSize ? nav.transferSize : 0;
    for (const r of resources) bytes += r.transferSize || r.encodedBodySize || 0;
    const loadMs =
      nav && nav.loadEventEnd > 0
        ? Math.round(nav.loadEventEnd)
        : nav && nav.domContentLoadedEventEnd > 0
          ? Math.round(nav.domContentLoadedEventEnd)
          : Math.round(performance.now());
    const jsHeapMiB =
      performance.memory && performance.memory.usedJSHeapSize
        ? Math.round((performance.memory.usedJSHeapSize / 1048576) * 10) / 10
        : undefined;
    sendFrontMetric({
      page,
      loadMs,
      fcpMs: fcp ? Math.round(fcp.startTime) : undefined,
      transferKb: Math.round((bytes / 1024) * 10) / 10,
      requests: resources.length + 1,
      jsHeapMiB,
    });
  }
  window.addEventListener('load', () => {
    ready.then(() => {
      setTimeout(recordAudienceHit, 200);
      setTimeout(reportFrontMetrics, 800);
    });
  });
  let jsErrorCount = 0;
  const reportJsError = () => {
    if (API.isMock() || !audienceAllowed() || jsErrorCount >= 3) return;
    jsErrorCount += 1;
    sendFrontMetric({ page, errors: 1 });
  };
  window.addEventListener('error', reportJsError);
  window.addEventListener('unhandledrejection', reportJsError);

  window.App = {
    ready,
    esc,
    icon,
    seg7,
    fmtDate,
    fmtDuration,
    fmtNumber,
    todayIso,
    download,
    POLLUTION_LABELS,
    WATER_LABELS,
    REASON_LABELS,
    RANKS,
    rankShield,
    DRAFT_KEY,
    Seal,
    user: () => currentUser,
    rememberUser,
    requireAuth,
    refreshTokens,
    setTokens,
    refreshRank,
    setRank,
    showRankUp,
    getConsent,
    setConsent,
    showConsent,
    fieldError,
    showAlert,
  };
})();
