/* Casino de la vague : machine à sous (GET /api/slot, POST /api/slot/spin),
   paris (GET/POST /api/bets), mouvements de jetons (GET /api/tokens).
   Jeu fictif : les jetons n'ont aucune valeur. */
App.ready.then(async () => {
  if (!App.requireAuth()) return;
  const $ = (id) => document.getElementById(id);
  const { esc } = App;
  const Sfx = window.CasinoSfx;
  const alertBox = $('alert');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Onglets des jeux (un seul jeu affiché à la fois) ---------- */
  const tabs = [...document.querySelectorAll('.game-tab')];
  function showGame(id, focus = false, persist = true) {
    tabs.forEach((tab) => {
      const on = tab.dataset.panel === id;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      $(`panel-${tab.dataset.panel}`).hidden = !on;
      if (on && focus) tab.focus();
    });
    if (persist) {
      try {
        localStorage.setItem('casino-tab', id);
      } catch (_) {
        /* stockage indisponible : on ne retient pas l'onglet */
      }
    }
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => {
      Sfx?.chip();
      showGame(tab.dataset.panel);
    });
    tab.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      Sfx?.chip();
      showGame(tabs[(i + step + tabs.length) % tabs.length].dataset.panel, true);
    });
  });
  let savedTab = null;
  try {
    savedTab = localStorage.getItem('casino-tab');
  } catch (_) {
    /* stockage indisponible */
  }
  const wanted = [location.hash.slice(1), savedTab].find((id) => tabs.some((t) => t.dataset.panel === id));
  showGame(wanted || 'slot', false, false);

  /* ---------- Solde en grand dans l'en-tête ---------- */
  let heroValue = null;
  function setHero(n) {
    const delta = heroValue === null ? 0 : n - heroValue;
    heroValue = n;
    $('hero-balance').textContent = Number(n).toLocaleString('fr-FR');
    if (delta > 0 && !reduced) {
      const el = $('hero-delta');
      el.textContent = `+${delta.toLocaleString('fr-FR')}`;
      el.classList.remove('is-shown');
      void el.offsetWidth; // relance l'animation
      el.classList.add('is-shown');
      $('hero-balance').classList.remove('is-bump');
      void $('hero-balance').offsetWidth;
      $('hero-balance').classList.add('is-bump');
    }
  }
  document.addEventListener('tokens:change', (e) => setHero(e.detail));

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

  // Règles du serveur : symboles, table des gains, combo, mises min/max.
  let slot = {
    symbols: ['vague', 'planche', 'coquillage', 'soleil', 'dauphin', 'phoque'],
    paytable: {},
    pair: 1,
    pairPaytable: { phoque: 3, dauphin: 2 },
    leftPair: 1,
    rtp: 93.3,
    comboSteps: [1, 2, 3, 5],
    streak: 0,
    nextMultiplier: 1,
    minBet: 1,
    maxBet: null,
  };
  try {
    slot = { ...slot, ...(await API.get('/api/slot')) };
  } catch (_) {
    /* valeurs par défaut */
  }
  const minBet = Math.max(1, Number(slot.minBet) || 1);
  let currentBalance = 0;

  function cleanStake(val, fallback = 5) {
    const n = Math.floor(Number(val));
    return Number.isFinite(n) && n >= minBet ? n : Math.max(minBet, fallback);
  }
  function stepUp(val) {
    const cur = cleanStake(val, minBet);
    const pow = Math.pow(10, Math.floor(Math.log10(cur)));
    for (const m of [1, 2, 2.5, 5, 10]) {
      const c = Math.round(m * pow);
      if (c > cur) return c;
    }
    return pow * 10;
  }
  function stepDown(val) {
    const cur = cleanStake(val, minBet);
    if (cur <= minBet) return minBet;
    const pow = Math.pow(10, Math.floor(Math.log10(cur)));
    for (const m of [10, 5, 2.5, 2, 1, 0.5, 0.25, 0.2, 0.1]) {
      const c = Math.round(m * pow);
      if (c >= minBet && c < cur) return c;
    }
    return minBet;
  }

  /* ---------- Barre Ranked au Casino ---------- */
  function renderCasinoRank(rankInfo) {
    const box = $('casino-rank');
    if (!box || !rankInfo || !rankInfo.rank) return;
    const nextText = rankInfo.nextRank
      ? `Encore <strong>${rankInfo.pointsToNext} pts</strong> pour <strong>${esc(rankInfo.nextRank.label)}</strong>`
      : 'Rang maximal atteint';
    box.innerHTML = `
      <div class="casino-rank-inner">
        <div class="casino-rank-left">
          ${App.rankShield(rankInfo.rank.id, 30)}
          <div>
            <strong>Rang ${esc(rankInfo.rank.label)} · ${rankInfo.points} pts</strong>
            <div class="hint">${nextText}</div>
          </div>
        </div>
        <div class="casino-rank-right">
          <div class="rank-progress"><i style="width:${rankInfo.progressPct}%;background:${rankInfo.rank.color}"></i></div>
          <a class="btn btn-sm btn-soft" href="ranked.html">Classement</a>
        </div>
      </div>`;
  }
  App.refreshRank().then((r) => {
    if (r) renderCasinoRank(r);
  });
  // Avant, seule la machine à sous rafraîchissait cette carte : après les autres jeux elle restait figée.
  document.addEventListener('rank:change', (e) => renderCasinoRank(e.detail));

  /* ---------- Barre Combo & Table des gains ---------- */
  const machineEl = document.querySelector('.machine');
  function renderCombo(streak, nextMult) {
    const stepsEl = $('combo-steps');
    const hintEl = $('combo-hint');
    if (stepsEl) {
      stepsEl.querySelectorAll('.combo-pill').forEach((pill) => {
        const m = Number(pill.dataset.mult);
        pill.classList.toggle('is-current', m === nextMult);
        pill.classList.toggle('is-reached', m < nextMult);
      });
    }
    if (machineEl) {
      machineEl.classList.toggle('is-hot', nextMult >= 2 && nextMult < 3);
      machineEl.classList.toggle('is-fever', nextMult >= 3);
    }
    if (hintEl) {
      if (nextMult >= 5) {
        hintEl.innerHTML = `Série de ${streak} gains · <strong>FIÈVRE ×5</strong> sur le prochain gain !`;
      } else if (nextMult >= 2) {
        hintEl.innerHTML = `Série de ${streak} gain${streak > 1 ? 's' : ''} · prochain gain <strong>×${nextMult}</strong>`;
      } else {
        hintEl.textContent = 'Enchaîne les gains pour booster ton multiplicateur';
      }
    }
  }
  renderCombo(slot.streak || 0, slot.nextMultiplier || 1);

  const pairEntries = Object.entries(slot.pairPaytable || { phoque: 3, dauphin: 2 }).sort(
    (a, b) => b[1] - a[1],
  );
  const pairRows = pairEntries
    .map(
      ([id, mult]) =>
        `<li><span class="pt-syms">${symbolHTML(id).repeat(2)}</span><span>2 × ${esc(label(id).toLowerCase())}</span><strong>× ${mult}</strong></li>`,
    )
    .join('');
  const leftMult = slot.leftPair ?? slot.pair ?? 1;
  $('paytable').innerHTML =
    Object.entries(slot.paytable)
      .sort((a, b) => b[1] - a[1])
      .map(
        ([id, mult]) =>
          `<li><span class="pt-syms">${symbolHTML(id).repeat(3)}</span><span>3 × ${esc(label(id).toLowerCase())}</span><strong>× ${mult}</strong></li>`,
      )
      .join('') +
    pairRows +
    (leftMult
      ? `<li><span class="pt-syms"></span><span>2 autres alignés à gauche (R1+R2)</span><strong>× ${leftMult}</strong></li>`
      : '');
  $('paytable').insertAdjacentHTML(
    'afterend',
    `<p class="hint" style="margin:.45rem 0 0;color:#93a0c4;font-size:.76rem">RTP théorique : ${esc(String(slot.rtp || 93.3))} % · Paiement gauche → droite</p>`,
  );

  /* ---------- Afficheurs ---------- */
  function lcd(id, value) {
    const el = $(id);
    el.innerHTML = App.seg7(value, 4);
    el.setAttribute('aria-label', `${el.dataset.label} : ${value}`);
  }
  let currentStake = Math.max(minBet, 5);
  function setStake(next, fromInput = false) {
    currentStake = cleanStake(next, minBet);
    lcd('lcd-stake', currentStake);
    const inp = $('stake-input');
    if (inp && !fromInput) inp.value = String(currentStake);
  }
  $('stake-down').addEventListener('click', () => {
    Sfx?.chip();
    setStake(stepDown(currentStake));
  });
  $('stake-up').addEventListener('click', () => {
    Sfx?.chip();
    setStake(stepUp(currentStake));
  });
  if ($('stake-half')) {
    $('stake-half').addEventListener('click', () => {
      Sfx?.chip();
      setStake(Math.max(minBet, Math.floor(currentStake / 2)));
    });
  }
  if ($('stake-double')) {
    $('stake-double').addEventListener('click', () => {
      Sfx?.chip();
      setStake(currentStake * 2);
    });
  }
  if ($('stake-max')) {
    $('stake-max').addEventListener('click', () => {
      Sfx?.chip();
      setStake(Math.max(minBet, currentBalance));
    });
  }
  if ($('stake-input')) {
    $('stake-input').min = String(minBet);
    $('stake-input').addEventListener('input', (e) => {
      const n = Math.floor(Number(e.target.value));
      if (Number.isFinite(n) && n >= minBet) setStake(n, true);
    });
    $('stake-input').addEventListener('change', (e) => setStake(e.target.value, false));
  }
  setStake(currentStake);
  lcd('lcd-win', 0);
  lcd('lcd-credits', '');

  /* ---------- Rouleaux ---------- */
  const ORDER = slot.symbols.slice();
  const LOOPS = 5;
  const strips = [...document.querySelectorAll('.reel .strip')];
  const shown = [0, 1, 2].map((i) => (i * 2) % ORDER.length);
  // Lu dans le CSS (--cell) : reste juste même quand l'onglet de la machine est masqué.
  const cellHeight = () =>
    parseFloat(getComputedStyle(document.querySelector('.reels')).getPropertyValue('--cell')) || 84;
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
  let countFrame = null;

  const reelEls = [...document.querySelectorAll('.reel')];
  const paylineEl = document.querySelector('.payline');
  const winOverlay = $('win-overlay');
  const autoBtn = $('auto-spin');

  function clearWinOverlay() {
    if (winTimer) {
      clearTimeout(winTimer);
      winTimer = null;
    }
    if (countFrame) {
      cancelAnimationFrame(countFrame);
      countFrame = null;
    }
    if (winOverlay) {
      winOverlay.classList.remove('is-visible');
      winOverlay.setAttribute('aria-hidden', 'true');
      winOverlay.innerHTML = '';
    }
    if (paylineEl) paylineEl.classList.remove('win-flash');
    if (machineEl) machineEl.classList.remove('machine-shake');
  }

  function showWinOverlay(res) {
    if (!winOverlay) return;
    clearWinOverlay();
    const { win, reels, bet } = res;
    const totalMult = res.totalMultiplier || Math.max(1, Math.round(win / Math.max(1, bet)));
    const comboMult = res.multiplier || 1;
    const promoted = Boolean(res.rank && res.rank.promoted);
    const tierCls =
      totalMult >= 50
        ? 'tier-50'
        : totalMult >= 15
          ? 'tier-15'
          : totalMult >= 5
            ? 'tier-5'
            : totalMult >= 2
              ? 'tier-2'
              : 'tier-1';
    const tag =
      totalMult >= 50
        ? 'JACKPOT !'
        : totalMult >= 15
          ? 'Méga gain !'
          : totalMult >= 5
            ? 'Super gain !'
            : totalMult >= 2
              ? 'Beau gain !'
              : 'Mise remboursée';

    const isTriple = reels[0] === reels[1] && reels[1] === reels[2];
    const pairSym = reels[0] === reels[1] ? reels[0] : reels[1] === reels[2] ? reels[1] : reels[0] === reels[2] ? reels[0] : null;
    const combo = isTriple
      ? `3 × ${label(reels[0])}`
      : pairSym && (slot.pairPaytable || {})[pairSym]
        ? `2 × ${label(pairSym)}`
        : 'Paire alignée (R1+R2)';
    const comboNote = comboMult > 1 ? ` · Combo ×${comboMult}` : '';
    const ptsNote = res.rankPointsEarned ? ` · +${res.rankPointsEarned} pts Ranked` : '';
    const unit = win > 1 ? 'jetons' : 'jeton';

    const sparkCount = totalMult >= 50 ? 28 : totalMult >= 15 ? 22 : totalMult >= 5 ? 16 : 12;
    const sparks = reduced
      ? ''
      : Array.from({ length: sparkCount }, (_, i) => {
          const angle = (i / sparkCount) * Math.PI * 2;
          const dist = 110 + (i % 4) * 32;
          const dx = `${Math.round(Math.cos(angle) * dist)}px`;
          const dy = `${Math.round(Math.sin(angle) * dist)}px`;
          const delay = `${((i % 5) * 0.035).toFixed(2)}s`;
          return `<span class="win-spark" style="--dx:${dx};--dy:${dy};--delay:${delay}"></span>`;
        }).join('');

    winOverlay.innerHTML = `
      ${sparks}
      <div class="win-banner ${tierCls}">
        <span class="win-mult-badge">×${totalMult}</span>
        <span class="win-tag">${tag}</span>
        <strong class="win-amount" id="win-amount-val">+${reduced ? win : 0} ${unit}</strong>
        <span class="win-sub">${esc(combo + comboNote + ptsNote)}</span>
      </div>`;
    winOverlay.setAttribute('aria-hidden', 'false');
    winOverlay.classList.add('is-visible');
    if (paylineEl) paylineEl.classList.add('win-flash');
    if (machineEl && totalMult >= 5 && !reduced) {
      void machineEl.offsetWidth;
      machineEl.classList.add('machine-shake');
    }

    if (!reduced && win > 1) {
      const amtEl = $('win-amount-val');
      const start = performance.now();
      const dur = Math.min(750, 260 + totalMult * 15);
      const step = (now) => {
        const p = Math.min(1, (now - start) / dur);
        const val = Math.round(win * (1 - Math.pow(1 - p, 3)));
        if (amtEl) amtEl.textContent = `+${val} ${unit}`;
        if (p < 1) countFrame = requestAnimationFrame(step);
        else countFrame = null;
      };
      countFrame = requestAnimationFrame(step);
    }

    const showMs = promoted || totalMult >= 15 ? 2000 : totalMult >= 2 ? 1500 : 900;
    winTimer = setTimeout(() => {
      winTimer = null;
      winOverlay.classList.remove('is-visible');
      winOverlay.setAttribute('aria-hidden', 'true');
      if (paylineEl) paylineEl.classList.remove('win-flash');
    }, reduced ? 800 : showMs);
  }

  function syncControls() {
    const locked = spinning || autoSpin;
    $('spin').disabled = locked;
    $('stake-down').disabled = locked;
    $('stake-up').disabled = locked;
    for (const id of ['stake-input', 'stake-half', 'stake-double', 'stake-max']) {
      if ($(id)) $(id).disabled = locked;
    }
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

    const bet = cleanStake($('stake-input') ? $('stake-input').value : currentStake, currentStake);
    setStake(bet);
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
    Sfx?.lever();
    const nearMiss = !reduced && res.reels[0] === res.reels[1];
    const durations = strips.map((_, i) => {
      if (reduced) return 0;
      const base = 1050 + i * 420;
      return i === 2 && nearMiss ? base + 450 : base;
    });
    if (reelEls[2]) reelEls[2].classList.toggle('is-tease', nearMiss);

    const tickTimer = reduced ? null : setInterval(() => Sfx?.reelTick(), 90);
    const stopTimers = durations.map((d, i) =>
      setTimeout(() => Sfx?.reelStop(i, i === 2 && nearMiss), d),
    );
    strips.forEach((strip, i) => {
      const target = Math.max(0, ORDER.indexOf(res.reels[i]));
      place(strip, shown[i] + ORDER.length, 0); // on repart du deuxième tour…
      void strip.offsetHeight;
      place(strip, (LOOPS - 1) * ORDER.length + target, durations[i]); // …et on file jusqu'au dernier
      shown[i] = target;
    });
    await new Promise((r) => setTimeout(r, Math.max(...durations) + 60));
    if (tickTimer) clearInterval(tickTimer);
    stopTimers.forEach((t) => clearTimeout(t));
    if (reelEls[2]) reelEls[2].classList.remove('is-tease');
    strips.forEach((strip, i) => place(strip, shown[i] + ORDER.length, 0));

    lcd('lcd-win', res.win);
    lcd('lcd-credits', res.balance);
    currentBalance = res.balance;
    App.setTokens(res.balance);
    document.dispatchEvent(
      new CustomEvent('casino:played', { detail: { game: 'slot', bet, win: res.win, balance: res.balance } }),
    );
    renderCombo(res.streak || 0, res.nextMultiplier || 1);
    if (res.rank) {
      App.setRank(res.rank); // met aussi à jour la carte de rang (événement rank:change)
    }

    const totalMult = res.totalMultiplier || (res.win > 0 ? Math.max(1, Math.round(res.win / bet)) : 0);
    const names = esc(res.reels.map(label).join(', '));
    const [r1, r2, r3] = res.reels;
    const hasPair = r1 === r2 || r2 === r3 || r1 === r3;
    const rankNote = res.rankPointsEarned ? ` et +${res.rankPointsEarned} pts Ranked` : '';
    let message;
    if (res.win > bet) {
      message = `${App.icon('sparkle')} ${names} (×${totalMult}) : vous gagnez ${res.win} jetons, soit +${res.win - bet} net${rankNote}.`;
    } else if (res.win === bet) {
      message = `${names} : paire alignée à gauche, mise remboursée (gain net 0)${rankNote}.`;
    } else if (hasPair) {
      message = `${names} : paire hors rouleaux 1 et 2, pas de gain. Seuls le phoque et le dauphin paient partout.`;
    } else {
      message = `${names} : perdu.`;
    }
    $('slot-result').innerHTML = message;
    $('slot-result').classList.toggle('win', res.win > bet);

    const promoted = Boolean(res.rank && res.rank.promoted);
    if (res.win > 0) {
      Sfx?.win(totalMult);
      showWinOverlay(res);
    } else {
      Sfx?.lose();
    }
    if (promoted) {
      const delayRank = res.win > 0 ? (reduced ? 300 : 900) : 0;
      setTimeout(() => {
        clearWinOverlay();
        App.showRankUp(res.rank.previousRank, res.rank.rank, res.rank.points);
      }, delayRank);
    }

    spinning = false;
    scheduleHistory();

    if (autoSpin) {
      if (res.balance < currentStake) {
        stopAuto();
        $('slot-result').textContent = 'Solde insuffisant pour relancer automatiquement.';
        $('slot-result').classList.remove('win');
        return;
      }
      const delay = promoted
        ? reduced
          ? 1300
          : 3400
        : res.win > 0
          ? reduced
            ? 850
            : totalMult >= 15
              ? 2100
              : totalMult >= 2
                ? 1600
                : 950
          : reduced
            ? 240
            : 360;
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
  let currentBet = 10;
  function setBet(next, fromInput = false) {
    currentBet = cleanStake(next, 1);
    if (!fromInput) $('bet-stake').value = String(currentBet);
    $('bet-gain').textContent = currentBet * 2;
  }
  $('bet-down').addEventListener('click', () => {
    Sfx?.chip();
    setBet(stepDown(currentBet));
  });
  $('bet-up').addEventListener('click', () => {
    Sfx?.chip();
    setBet(stepUp(currentBet));
  });
  if ($('bet-max')) {
    $('bet-max').addEventListener('click', () => {
      Sfx?.chip();
      setBet(Math.max(1, currentBalance));
    });
  }
  $('bet-stake').addEventListener('input', (e) => {
    const n = Math.floor(Number(e.target.value));
    if (Number.isFinite(n) && n >= 1) setBet(n, true);
  });
  $('bet-stake').addEventListener('change', (e) => setBet(e.target.value, false));
  setBet(currentBet);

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
      const amount = cleanStake($('bet-stake').value, currentBet);
      setBet(amount);
      const b = await API.post('/api/bets', {
        spot_id: Number($('bet-spot').value),
        prediction: document.querySelector('[name=pred]:checked').value,
        amount,
      });
      Sfx?.bet();
      App.showAlert(
        alertBox,
        'ok',
        `Ticket enregistré. Il sera résolu après ${b.sessions_needed} déclarations sur ce spot.`,
      );
      if (b.balance != null) {
        currentBalance = b.balance;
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

  // Le pachinko (js/pachinko.js) change aussi le solde : on garde la machine à sous à jour.
  document.addEventListener('tokens:change', (e) => {
    currentBalance = e.detail;
    if (!spinning) lcd('lcd-credits', e.detail);
  });
  document.addEventListener('casino:played', scheduleHistory);

  // En rafale ou en Auto, on relit l'historique au plus une fois toutes les 2,5 s au lieu d'à chaque partie.
  let historyTimer = null;
  function scheduleHistory() {
    if (historyTimer) return;
    historyTimer = setTimeout(() => {
      historyTimer = null;
      loadHistory();
    }, 2500);
  }

  /* ---------- Mouvements ---------- */
  async function loadHistory() {
    const t = await App.refreshTokens();
    if (!t) return;
    currentBalance = t.balance;
    setHero(t.balance);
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
