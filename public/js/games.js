/* Casino de la vague : machine à sous (GET /api/slot, POST /api/slot/spin),
   paris (GET/POST /api/bets), mouvements de jetons (GET /api/tokens).
   Jeu fictif : les jetons n'ont aucune valeur. */
App.ready.then(async () => {
  if (!App.requireAuth()) return;
  const $ = (id) => document.getElementById(id);
  const { esc } = App;
  const alertBox = $('alert');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Symboles (SVG dessinés, couleurs du pack) ---------- */
  const N = '#152751',
    G = '#EAC531',
    B = '#1F47AC';
  const SYMBOLS = {
    vague: {
      label: 'Vague',
      svg: `<path d="M8 46C10 24 28 12 44 18 34 19 28 28 34 36c5 6 14 4 20-2l2 12z" fill="${B}"/><path d="M8 53h48" stroke="${B}" stroke-width="4" stroke-linecap="round"/>`,
    },
    planche: {
      label: 'Planche',
      svg: `<g transform="rotate(-35 32 32)"><ellipse cx="32" cy="32" rx="26" ry="9" fill="${G}" stroke="${N}" stroke-width="3"/><path d="M9 32h46" stroke="${N}" stroke-width="2"/></g>`,
    },
    coquillage: {
      label: 'Coquillage',
      svg: `<path d="M32 54 9 29a24 22 0 0 1 46 0z" fill="#F3C6B0" stroke="${N}" stroke-width="3" stroke-linejoin="round"/><path d="M32 54 19 21M32 54V16M32 54l13-33" stroke="${N}" stroke-width="2.5"/>`,
    },
    soleil: {
      label: 'Soleil',
      svg: `<circle cx="32" cy="32" r="12" fill="${G}" stroke="${N}" stroke-width="3"/>${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="M32 8v8" stroke="${N}" stroke-width="3" stroke-linecap="round" transform="rotate(${a} 32 32)"/>`).join('')}`,
    },
    dauphin: {
      label: 'Dauphin',
      svg: `<path d="M8 40c8-14 24-22 40-18l6-8 2 10c4 3 6 7 6 9l-7-1c-6 9-20 14-34 10l-6 8-1-9z" fill="${B}" stroke="${N}" stroke-width="2.5" stroke-linejoin="round"/><circle cx="46" cy="30" r="2" fill="#fff"/><path d="M14 44c10 4 22 3 30-2" stroke="#fff" stroke-width="2" fill="none" opacity=".7"/>`,
    },
    phoque: { label: 'Phoque' }, // dessiné par la mascotte
  };
  const label = (id) => (SYMBOLS[id] ? SYMBOLS[id].label : id);
  const symbolHTML = (id) => {
    if (id === 'phoque') return App.Seal.svg('happy', 64).replace('class="seal"', 'class="sym"');
    if (!SYMBOLS[id]) return `<span class="sym-txt">${esc(id)}</span>`;
    return `<svg class="sym" viewBox="0 0 64 64" aria-hidden="true">${SYMBOLS[id].svg}</svg>`;
  };

  // Règles du serveur : symboles, table des gains, mises min/max.
  let slot = {
    symbols: ['vague', 'planche', 'coquillage', 'soleil', 'dauphin', 'phoque'],
    paytable: {},
    pair: 1,
    minBet: 1,
    maxBet: 100,
  };
  try {
    slot = { ...slot, ...(await API.get('/api/slot')) };
  } catch (_) {
    /* valeurs par défaut */
  }
  let STAKES = [1, 2, 5, 10, 25, 50, 100].filter((v) => v >= slot.minBet && v <= slot.maxBet);
  if (!STAKES.length) STAKES = [slot.minBet];

  $('paytable').innerHTML =
    Object.entries(slot.paytable)
      .sort((a, b) => b[1] - a[1])
      .map(
        ([id, mult]) =>
          `<li><span class="pt-syms">${symbolHTML(id).repeat(3)}</span><span>3 × ${esc(label(id).toLowerCase())}</span><strong>× ${mult}</strong></li>`,
      )
      .join('') +
    (slot.pair
      ? `<li><span class="pt-syms"></span><span>2 symboles identiques</span><strong>× ${slot.pair}</strong></li>`
      : '');

  /* ---------- Afficheurs ---------- */
  function lcd(id, value) {
    const el = $(id);
    el.innerHTML = App.seg7(value, 4);
    el.setAttribute('aria-label', `${el.dataset.label} : ${value}`);
  }
  let stakeIdx = Math.min(2, STAKES.length - 1);
  const showStake = () => lcd('lcd-stake', STAKES[stakeIdx]);
  $('stake-down').addEventListener('click', () => {
    stakeIdx = Math.max(0, stakeIdx - 1);
    showStake();
  });
  $('stake-up').addEventListener('click', () => {
    stakeIdx = Math.min(STAKES.length - 1, stakeIdx + 1);
    showStake();
  });
  showStake();
  lcd('lcd-win', 0);
  lcd('lcd-credits', '');

  /* ---------- Rouleaux ---------- */
  const ORDER = slot.symbols.slice();
  const LOOPS = 5;
  const strips = [...document.querySelectorAll('.reel .strip')];
  const shown = [0, 1, 2].map((i) => (i * 2) % ORDER.length);
  const cellHeight = () => strips[0].querySelector('.cell').getBoundingClientRect().height || 80;
  // La case d'indice `index` dans la bande s'affiche sur la ligne du milieu.
  function place(strip, index, ms) {
    strip.style.transition = ms ? `transform ${ms}ms cubic-bezier(.15,.75,.25,1)` : 'none';
    strip.style.transform = `translateY(${-(index - 1) * cellHeight()}px)`;
  }
  strips.forEach((strip, i) => {
    strip.innerHTML = Array(LOOPS)
      .fill(ORDER)
      .flat()
      .map((id) => `<div class="cell">${symbolHTML(id)}</div>`)
      .join('');
    place(strip, shown[i] + ORDER.length, 0);
  });

  let spinning = false;
  let autoSpin = false;
  let autoTimer = null;
  let winTimer = null;

  const paylineEl = document.querySelector('.payline');
  const winOverlay = $('win-overlay');
  const autoBtn = $('auto-spin');

  function clearWinOverlay() {
    if (winTimer) {
      clearTimeout(winTimer);
      winTimer = null;
    }
    if (winOverlay) {
      winOverlay.classList.remove('is-visible');
      winOverlay.setAttribute('aria-hidden', 'true');
      winOverlay.innerHTML = '';
    }
    if (paylineEl) paylineEl.classList.remove('win-flash');
  }

  function showWinOverlay(win, reels, bet) {
    if (!winOverlay) return;
    clearWinOverlay();
    const isJackpot = win >= bet * 5;
    const isTriple = reels[0] === reels[1] && reels[1] === reels[2];
    const combo = isTriple ? `3 × ${label(reels[0])}` : '2 symboles identiques';
    const unit = win > 1 ? 'jetons' : 'jeton';
    const sparks = reduced
      ? ''
      : Array.from({ length: 12 }, (_, i) => {
          const angle = (i / 12) * Math.PI * 2;
          const dist = 115 + (i % 3) * 32;
          const dx = `${Math.round(Math.cos(angle) * dist)}px`;
          const dy = `${Math.round(Math.sin(angle) * dist)}px`;
          const delay = `${((i % 4) * 0.04).toFixed(2)}s`;
          return `<span class="win-spark" style="--dx:${dx};--dy:${dy};--delay:${delay}"></span>`;
        }).join('');

    winOverlay.innerHTML = `
      ${sparks}
      <div class="win-banner${isJackpot ? ' is-jackpot' : ''}">
        <span class="win-tag">${isJackpot ? 'Super gain' : 'Gain remporté'}</span>
        <strong class="win-amount">+${win} ${unit}</strong>
        <span class="win-sub">${esc(combo)}</span>
      </div>`;
    winOverlay.setAttribute('aria-hidden', 'false');
    winOverlay.classList.add('is-visible');
    if (paylineEl) paylineEl.classList.add('win-flash');

    winTimer = setTimeout(() => {
      winTimer = null;
      winOverlay.classList.remove('is-visible');
      winOverlay.setAttribute('aria-hidden', 'true');
      if (paylineEl) paylineEl.classList.remove('win-flash');
    }, reduced ? 900 : 1400);
  }

  function syncControls() {
    $('spin').disabled = spinning || autoSpin;
    $('stake-down').disabled = spinning || autoSpin;
    $('stake-up').disabled = spinning || autoSpin;
    if (autoBtn) {
      autoBtn.textContent = autoSpin ? 'Stop' : 'Auto';
      autoBtn.setAttribute('aria-pressed', String(autoSpin));
      autoBtn.classList.toggle('is-active', autoSpin);
    }
  }

  function stopAuto() {
    autoSpin = false;
    if (autoTimer) {
      clearTimeout(autoTimer);
      autoTimer = null;
    }
    syncControls();
  }

  async function spin() {
    if (spinning) return;
    spinning = true;
    if (autoTimer) {
      clearTimeout(autoTimer);
      autoTimer = null;
    }
    clearWinOverlay();
    syncControls();
    App.showAlert(alertBox, '', '');
    $('slot-result').textContent = '';

    const bet = STAKES[stakeIdx];
    let res;
    try {
      res = await API.post('/api/slot/spin', { bet });
    } catch (err) {
      $('slot-result').textContent = err.message;
      $('slot-result').classList.remove('win');
      spinning = false;
      stopAuto();
      return;
    }
    lcd('lcd-credits', res.balance - res.win); // le gain s'ajoute à l'arrêt des rouleaux
    const durations = strips.map((_, i) => (reduced ? 0 : 1100 + i * 450));
    strips.forEach((strip, i) => {
      const target = Math.max(0, ORDER.indexOf(res.reels[i]));
      place(strip, shown[i] + ORDER.length, 0); // on repart du deuxième tour…
      void strip.offsetHeight;
      place(strip, (LOOPS - 1) * ORDER.length + target, durations[i]); // …et on file jusqu'au dernier
      shown[i] = target;
    });
    await new Promise((r) => setTimeout(r, Math.max(...durations) + 60));
    strips.forEach((strip, i) => place(strip, shown[i] + ORDER.length, 0));
    lcd('lcd-win', res.win);
    lcd('lcd-credits', res.balance);
    App.setTokens(res.balance);
    const names = esc(res.reels.map(label).join(', '));
    $('slot-result').innerHTML =
      res.win > 0
        ? `${App.icon('sparkle')} ${names} : vous gagnez ${res.win} jetons.`
        : `${names} : perdu.`;
    $('slot-result').classList.toggle('win', res.win > 0);

    if (res.win > 0) showWinOverlay(res.win, res.reels, bet);

    spinning = false;
    loadHistory();

    if (autoSpin) {
      if (res.balance < STAKES[stakeIdx]) {
        stopAuto();
        $('slot-result').textContent = 'Solde insuffisant pour relancer automatiquement.';
        $('slot-result').classList.remove('win');
        return;
      }
      const delay = res.win > 0 ? (reduced ? 950 : 1500) : reduced ? 250 : 380;
      autoTimer = setTimeout(() => {
        autoTimer = null;
        if (autoSpin) spin();
      }, delay);
    }
    syncControls();
  }

  $('spin').addEventListener('click', spin);
  if (autoBtn) {
    autoBtn.addEventListener('click', () => {
      if (autoSpin) {
        stopAuto();
        return;
      }
      autoSpin = true;
      syncControls();
      if (!spinning) spin();
    });
  }
  window.addEventListener('pagehide', stopAuto);
  syncControls();

  /* ---------- Paris ---------- */
  let betIdx = Math.min(3, STAKES.length - 1);
  const showBet = () => {
    $('bet-stake').textContent = STAKES[betIdx];
    $('bet-gain').textContent = STAKES[betIdx] * 2;
  };
  $('bet-down').addEventListener('click', () => {
    betIdx = Math.max(0, betIdx - 1);
    showBet();
  });
  $('bet-up').addEventListener('click', () => {
    betIdx = Math.min(STAKES.length - 1, betIdx + 1);
    showBet();
  });
  showBet();

  const PRED = { propre: 'Eau propre', polluee: 'Eau polluée' };
  async function loadBets() {
    let bets = [];
    try {
      bets = (await API.get('/api/bets')).bets || [];
    } catch (_) {
      /* liste vide */
    }
    $('bets').innerHTML = bets.length
      ? bets
          .slice(0, 6)
          .map((b) => {
            const [cls, status] =
              b.status === 'en_cours'
                ? ['pending', `En cours · ${b.sessions_counted}/${b.sessions_needed}`]
                : b.status === 'gagne'
                  ? ['won', `Gagné +${b.payout}`]
                  : ['lost', 'Perdu'];
            const progress =
              b.status === 'en_cours' && b.sessions_needed
                ? `<span class="ticket-progress" role="img" aria-label="${b.sessions_counted} déclarations sur ${b.sessions_needed}"><i style="width:${Math.min(100, (b.sessions_counted / b.sessions_needed) * 100)}%"></i></span>`
                : '';
            return `<li class="ticket ${cls}"><span><strong>${esc(b.spot_name)}</strong> <span class="hint">${esc(b.city || '')}</span><br>
        <span class="hint">${PRED[b.prediction] || esc(b.prediction)} · ${b.amount} jetons</span>${progress}</span><span class="ticket-status">${status}</span></li>`;
          })
          .join('')
      : `<li class="empty"><span class="ico-disc sm gold">${App.icon('tag')}</span><p>Aucun ticket pour l'instant.</p></li>`;
  }

  try {
    const spots = await API.get('/api/spots');
    $('bet-spot').innerHTML = spots.length
      ? spots
          .map((s) => `<option value="${s.id}">${esc(s.name)} (${esc(s.city)})</option>`)
          .join('')
      : '<option value="">Aucun spot disponible</option>';
    $('bet-form').querySelector('[type=submit]').disabled = !spots.length;
  } catch (err) {
    App.showAlert(alertBox, 'bad', err.message);
  }

  $('bet-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const b = await API.post('/api/bets', {
        spot_id: Number($('bet-spot').value),
        prediction: document.querySelector('[name=pred]:checked').value,
        amount: STAKES[betIdx],
      });
      App.showAlert(
        alertBox,
        'ok',
        `Ticket enregistré. Il sera résolu après ${b.sessions_needed} déclarations sur ce spot.`,
      );
      if (b.balance != null) {
        App.setTokens(b.balance);
        lcd('lcd-credits', b.balance);
      }
      loadBets();
      loadHistory();
    } catch (err) {
      App.showAlert(alertBox, 'bad', err.message);
    }
    btn.disabled = false;
  });

  /* ---------- Mouvements ---------- */
  async function loadHistory() {
    const t = await App.refreshTokens();
    if (!t) return;
    if (!spinning) lcd('lcd-credits', t.balance);
    $('history').innerHTML = t.history.length
      ? `<div class="table-wrap"><table class="compact">
      <caption class="sr-only">Derniers mouvements de jetons</caption><tbody>${t.history
        .slice(0, 12)
        .map(
          (h) => `<tr>
        <td>${App.fmtDate(h.created_at)}</td><td>${esc(App.REASON_LABELS[h.reason] || h.reason)}</td>
        <td class="num ${h.amount >= 0 ? 'plus' : 'minus'}">${h.amount >= 0 ? '+' : '−'}${Math.abs(h.amount)}</td></tr>`,
        )
        .join('')}</tbody></table></div>`
      : '<p class="hint">Aucun mouvement pour l\'instant.</p>';
  }

  await loadHistory();
  loadBets();
});
