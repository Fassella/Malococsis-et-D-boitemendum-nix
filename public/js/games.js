/* Casino de la vague : machine à sous, paris, mouvements, classement (Front 3).
   Jeu fictif : les jetons n'ont aucune valeur. */
App.ready.then(async () => {
  if (!App.requireAuth()) return;
  const $ = (id) => document.getElementById(id);
  const alertBox = $('alert');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const STAKES = [1, 2, 5, 10, 25, 50];

  /* ---------- Symboles (SVG dessinés, couleurs du pack) ---------- */
  const N = '#152751', G = '#EAC531', B = '#1F47AC';
  const SYMBOLS = {
    vague: { label: 'Vague', svg: `<path d="M8 46C10 24 28 12 44 18 34 19 28 28 34 36c5 6 14 4 20-2l2 12z" fill="${B}"/><path d="M8 53h48" stroke="${B}" stroke-width="4" stroke-linecap="round"/>` },
    planche: { label: 'Planche', svg: `<g transform="rotate(-35 32 32)"><ellipse cx="32" cy="32" rx="26" ry="9" fill="${G}" stroke="${N}" stroke-width="3"/><path d="M9 32h46" stroke="${N}" stroke-width="2"/></g>` },
    coquillage: { label: 'Coquillage', svg: `<path d="M32 54 9 29a24 22 0 0 1 46 0z" fill="#F3C6B0" stroke="${N}" stroke-width="3" stroke-linejoin="round"/><path d="M32 54 19 21M32 54V16M32 54l13-33" stroke="${N}" stroke-width="2.5"/>` },
    soleil: { label: 'Soleil', svg: `<circle cx="32" cy="32" r="12" fill="${G}" stroke="${N}" stroke-width="3"/>${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="M32 8v8" stroke="${N}" stroke-width="3" stroke-linecap="round" transform="rotate(${a} 32 32)"/>`).join('')}` },
    lune: { label: 'Lune', svg: '<image href="assets/brandak/moon.webp" x="6" y="6" width="52" height="52"/>' },
    phoque: { label: 'Phoque', svg: null },
  };
  const ORDER = Object.keys(SYMBOLS);
  const symbolHTML = (id) => {
    const s = SYMBOLS[id];
    if (!s) return `<span class="sym-txt">${App.esc(id)}</span>`;
    if (id === 'phoque') return App.Seal.svg('happy', 64).replace('class="seal"', 'class="sym"');
    return `<svg class="sym" viewBox="0 0 64 64" aria-hidden="true">${s.svg}</svg>`;
  };

  $('paytable').innerHTML = [
    ['phoque', 3, '× 20'], ['lune', 3, '× 10'], ['vague', 2, '× 2'],
  ].map(([id, n, gain]) => `<li><span class="pt-syms">${symbolHTML(id).repeat(n)}</span><span>${n === 3 ? (id === 'phoque' ? '3 phoques' : '3 identiques') : '2 identiques'}</span><strong>${gain}</strong></li>`).join('');

  /* ---------- Afficheurs ---------- */
  let balance = 0, stakeIdx = 2, betIdx = 2;
  const lcd = (id, v) => { const el = $(id); el.innerHTML = App.seg7(v, 4); el.setAttribute('aria-label', el.getAttribute('aria-label').split(' :')[0] + ' : ' + v); };
  function setBalance(n) { balance = n; lcd('lcd-credits', n); App.setTokens(n); }
  lcd('lcd-stake', STAKES[stakeIdx]); lcd('lcd-win', 0);
  $('stake-down').onclick = () => { stakeIdx = Math.max(0, stakeIdx - 1); lcd('lcd-stake', STAKES[stakeIdx]); };
  $('stake-up').onclick = () => { stakeIdx = Math.min(STAKES.length - 1, stakeIdx + 1); lcd('lcd-stake', STAKES[stakeIdx]); };

  /* ---------- Rouleaux ---------- */
  const LOOPS = 5;
  const reels = [...document.querySelectorAll('.reel .strip')];
  const shown = [0, 1, 2].map((i) => i * 2 % ORDER.length);
  reels.forEach((strip, i) => {
    const seq = [];
    for (let l = 0; l < LOOPS; l++) seq.push(...ORDER);
    strip.innerHTML = seq.map((id) => `<div class="cell">${symbolHTML(id)}</div>`).join('');
    place(strip, shown[i] + ORDER.length, false);
  });
  function cellH() { return reels[0].querySelector('.cell').getBoundingClientRect().height || 80; }
  // index = position dans la bande ; la case visible au centre est index.
  function place(strip, index, animate, duration) {
    strip.style.transition = animate ? `transform ${duration}ms cubic-bezier(.15,.75,.25,1)` : 'none';
    strip.style.transform = `translateY(${-(index - 1) * cellH()}px)`;
  }

  async function spin() {
    const btn = $('spin');
    btn.disabled = true;
    App.showAlert(alertBox, '', '');
    $('slot-result').textContent = ' ';
    let res;
    try { res = await API.post('/api/slots/spin', { stake: STAKES[stakeIdx] }); } catch (err) {
      $('slot-result').textContent = err.message; btn.disabled = false; return;
    }
    setBalance(res.balance - (res.win || 0)); // le gain s'ajoute à l'arrêt des rouleaux
    const durations = reels.map((_, i) => (reduced ? 0 : 1100 + i * 450));
    reels.forEach((strip, i) => {
      const target = ORDER.indexOf(res.reels[i]);
      // On repart du premier tour puis on file jusqu'au dernier.
      place(strip, (shown[i] % ORDER.length) + ORDER.length, false);
      void strip.offsetHeight;
      const final = (LOOPS - 1) * ORDER.length + (target < 0 ? 0 : target);
      place(strip, final, !reduced, durations[i]);
      shown[i] = target < 0 ? 0 : target;
    });
    await new Promise((r) => setTimeout(r, Math.max(...durations) + 60));
    reels.forEach((strip, i) => place(strip, shown[i] + ORDER.length, false));
    lcd('lcd-win', res.win || 0);
    setBalance(res.balance);
    const names = res.reels.map((id) => (SYMBOLS[id] ? SYMBOLS[id].label : id)).join(', ');
    $('slot-result').innerHTML = res.win > 0 ? `${App.icon('sparkle')} ${App.esc(names)} : vous gagnez ${res.win} jetons.` : `${App.esc(names)} : perdu.`;
    $('slot-result').classList.toggle('win', res.win > 0);
    btn.disabled = false;
    loadHistory();
  }
  $('spin').addEventListener('click', spin);

  /* ---------- Paris ---------- */
  const updateBet = () => { $('bet-stake').textContent = STAKES[betIdx]; $('bet-gain').textContent = STAKES[betIdx] * 3; };
  $('bet-down').onclick = () => { betIdx = Math.max(0, betIdx - 1); updateBet(); };
  $('bet-up').onclick = () => { betIdx = Math.min(STAKES.length - 1, betIdx + 1); updateBet(); };
  updateBet();

  const QUAL = { bonne: 'Bonne', moyenne: 'Moyenne', mauvaise: 'Mauvaise' };
  async function loadBets() {
    let bets = [];
    try { bets = await API.get('/api/bets'); } catch (_) { /* route optionnelle */ }
    $('bets').innerHTML = bets.length ? bets.slice(0, 6).map((b) => {
      const status = b.result == null ? ['pending', 'En attente']
        : b.result === 'gagne' ? ['won', `Gagné +${b.stake * 3}`] : ['lost', `Perdu, eau ${(QUAL[b.outcome] || '?').toLowerCase()}`];
      return `<li class="ticket ${status[0]}"><span><strong>${App.esc(b.spot ? b.spot.name : 'Spot ' + b.spotId)}</strong><br>
        <span class="hint">${QUAL[b.prediction]} · ${b.stake} jetons</span></span><span class="ticket-status">${status[1]}</span></li>`;
    }).join('') : `<li class="empty"><span class="ico-disc sm gold">${App.icon('tag')}</span><p>Aucun ticket pour l'instant.</p></li>`;
  }

  try {
    const spots = await API.get('/api/spots');
    $('bet-spot').innerHTML = spots.map((s) => `<option value="${s.id}">${App.esc(s.name)} (${App.esc(s.city)})</option>`).join('');
  } catch (err) { App.showAlert(alertBox, 'bad', err.message); }

  $('bet-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await API.post('/api/bets', { spotId: Number($('bet-spot').value), prediction: document.querySelector('[name=pred]:checked').value, stake: STAKES[betIdx] });
      setBalance(res.balance);
      App.showAlert(alertBox, 'ok', 'Ticket enregistré. Il sera résolu à la prochaine déclaration sur ce spot.');
      loadBets(); loadHistory();
    } catch (err) { App.showAlert(alertBox, 'bad', err.message); }
  });

  /* ---------- Mouvements & classement ---------- */
  async function loadHistory() {
    const t = await App.refreshTokens();
    if (!t) return;
    balance = t.balance; lcd('lcd-credits', t.balance);
    $('history').innerHTML = t.history.length ? `<table class="compact"><tbody>${t.history.slice(0, 12).map((h) => `<tr>
        <td>${App.fmtDate(String(h.date).slice(0, 10))}</td><td>${App.esc(h.reason)}</td>
        <td class="num ${h.amount >= 0 ? 'plus' : 'minus'}">${h.amount > 0 ? '+' : '−'}${Math.abs(h.amount)}</td></tr>`).join('')}</tbody></table>`
      : '<p class="hint">Aucun mouvement pour l\'instant.</p>';
  }
  try {
    const top = await API.get('/api/leaderboard');
    $('leaderboard').innerHTML = top.map((u) => `<li><span>${App.esc(u.pseudo)}</span><strong>${u.sessions}</strong></li>`).join('') || '<li class="hint">Personne pour l\'instant.</li>';
  } catch (_) { $('leaderboard').closest('section').classList.add('hidden'); }

  await loadHistory();
  loadBets();
});
