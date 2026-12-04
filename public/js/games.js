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

  // Règles du serveur : symboles, table des gains, combo, mises min/max.
  let slot = {
    symbols: ['vague', 'planche', 'coquillage', 'soleil', 'dauphin', 'phoque'],
    paytable: {},
    pair: 1,
    rarePair: 2,
    rarePairSymbols: ['phoque', 'dauphin'],
    comboSteps: [1, 2, 3, 5],
    streak: 0,
    nextMultiplier: 1,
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

  /* ---------- Audio Web Audio léger ---------- */
  let soundOn = localStorage.getItem('surfwatch-sound') !== '0';
  let audioCtx = null;
  const soundBtn = $('sound-toggle');
  function syncSoundBtn() {
    if (!soundBtn) return;
    soundBtn.textContent = soundOn ? '🔊' : '🔇';
    soundBtn.setAttribute('aria-pressed', String(soundOn));
    soundBtn.setAttribute('title', soundOn ? 'Couper les sons' : 'Activer les sons');
  }
  syncSoundBtn();
  if (soundBtn) {
    soundBtn.addEventListener('click', () => {
      soundOn = !soundOn;
      localStorage.setItem('surfwatch-sound', soundOn ? '1' : '0');
      syncSoundBtn();
    });
  }
  function getAudio() {
    if (!soundOn) return null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return audioCtx;
    } catch (_) {
      return null;
    }
  }
  function tone(freq, dur, type = 'triangle', gainVal = 0.08, delay = 0) {
    const ctx = getAudio();
    if (!ctx) return;
    try {
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    } catch (_) {
      /* audio indisponible */
    }
  }
  function playTick(idx = 0) {
    tone(240 + idx * 55, 0.06, 'sine', 0.06, 0);
  }
  function playWin(totalMult) {
    const notes =
      totalMult >= 15
        ? [523, 659, 784, 1046, 1318]
        : totalMult >= 2
          ? [440, 554, 659, 880]
          : [440, 554];
    notes.forEach((f, i) => tone(f, 0.14, 'triangle', 0.08, i * 0.07));
  }
  function playRankUp() {
    [523, 659, 784, 1046, 1568].forEach((f, i) => tone(f, 0.2, 'sine', 0.09, i * 0.09));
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

  const multCls = (m) =>
    m >= 50 ? 'mult-x50' : m >= 15 ? 'mult-x20' : m >= 5 ? 'mult-x5' : m >= 2 ? 'mult-x2' : 'mult-x1';
  const rarePairHtml =
    slot.rarePair && (slot.rarePairSymbols || []).length
      ? `<li><span class="pt-syms">${slot.rarePairSymbols.map((s) => symbolHTML(s)).join('')}</span><span>2 × phoque ou dauphin</span><strong class="mult-badge mult-x2">× ${slot.rarePair}</strong></li>`
      : '';
  $('paytable').innerHTML =
    Object.entries(slot.paytable)
      .sort((a, b) => b[1] - a[1])
      .map(
        ([id, mult]) =>
          `<li><span class="pt-syms">${symbolHTML(id).repeat(3)}</span><span>3 × ${esc(label(id).toLowerCase())}</span><strong class="mult-badge ${multCls(mult)}">× ${mult}</strong></li>`,
      )
      .join('') +
    rarePairHtml +
    (slot.pair
      ? `<li><span class="pt-syms"></span><span>2 autres symboles identiques</span><strong class="mult-badge mult-x1">× ${slot.pair}</strong></li>`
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
              : 'Remboursé';

    const isTriple = reels[0] === reels[1] && reels[1] === reels[2];
    const combo = isTriple ? `3 × ${label(reels[0])}` : '2 symboles identiques';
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

    const promoHtml = promoted
      ? `<span class="win-promo-banner">${App.rankShield(res.rank.rank.id, 18)} Nouveau rang : ${esc(res.rank.rank.label)} !</span>`
      : '';

    winOverlay.innerHTML = `
      ${sparks}
      <div class="win-banner ${tierCls}">
        <span class="win-mult-badge">×${totalMult}</span>
        <span class="win-tag">${tag}</span>
        <strong class="win-amount" id="win-amount-val">+${reduced ? win : 0} ${unit}</strong>
        <span class="win-sub">${esc(combo + comboNote + ptsNote)}</span>
        ${promoHtml}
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
    const nearMiss = !reduced && res.reels[0] === res.reels[1];
    const durations = strips.map((_, i) => {
      if (reduced) return 0;
      const base = 1050 + i * 420;
      return i === 2 && nearMiss ? base + 450 : base;
    });
    if (reelEls[2]) reelEls[2].classList.toggle('is-tease', nearMiss);

    const tickTimers = durations.map((d, i) => setTimeout(() => playTick(i), d));
    strips.forEach((strip, i) => {
      const target = Math.max(0, ORDER.indexOf(res.reels[i]));
      place(strip, shown[i] + ORDER.length, 0); // on repart du deuxième tour…
      void strip.offsetHeight;
      place(strip, (LOOPS - 1) * ORDER.length + target, durations[i]); // …et on file jusqu'au dernier
      shown[i] = target;
    });
    await new Promise((r) => setTimeout(r, Math.max(...durations) + 60));
    tickTimers.forEach(clearTimeout);
    if (reelEls[2]) reelEls[2].classList.remove('is-tease');
    strips.forEach((strip, i) => place(strip, shown[i] + ORDER.length, 0));

    lcd('lcd-win', res.win);
    lcd('lcd-credits', res.balance);
    App.setTokens(res.balance);
    renderCombo(res.streak || 0, res.nextMultiplier || 1);
    if (res.rank) {
      App.setRank(res.rank);
      renderCasinoRank(res.rank);
    }

    const totalMult = res.totalMultiplier || (res.win > 0 ? Math.max(1, Math.round(res.win / bet)) : 0);
    const names = esc(res.reels.map(label).join(', '));
    $('slot-result').innerHTML =
      res.win > 0
        ? `${App.icon('sparkle')} ${names} (×${totalMult}) : vous gagnez ${res.win} jetons${res.rankPointsEarned ? ` et +${res.rankPointsEarned} pts Ranked` : ''}.`
        : `${names} : perdu.`;
    $('slot-result').classList.toggle('win', res.win > 0);

    if (res.win > 0) {
      playWin(totalMult);
      if (res.rank && res.rank.promoted) playRankUp();
      showWinOverlay(res);
    }

    spinning = false;
    loadHistory();

    if (autoSpin) {
      if (res.balance < STAKES[stakeIdx]) {
        stopAuto();
        $('slot-result').textContent = 'Solde insuffisant pour relancer automatiquement.';
        $('slot-result').classList.remove('win');
        return;
      }
      const promoted = Boolean(res.rank && res.rank.promoted);
      const delay =
        res.win > 0
          ? reduced
            ? 850
            : promoted || totalMult >= 15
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
