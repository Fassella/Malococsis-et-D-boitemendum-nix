/* Pachinko des marées (GET /api/pachinko, POST /api/pachinko/drop).
   Le serveur tire le chemin de chaque bille ; ce fichier ne fait que l'animer sur un canvas.
   Jeu fictif : les jetons n'ont aucune valeur. */
App.ready.then(async () => {
  const $ = (id) => document.getElementById(id);
  const canvas = $('pachinko-canvas');
  if (!canvas || !App.requireAuth()) return;
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Règles du serveur ---------- */
  let rules = {
    rows: 12,
    multipliers: [33, 11, 4, 2, 1.2, 0.5, 0.2, 0.5, 1.2, 2, 4, 11, 33],
    rtp: 95.3,
    minBet: 1,
    maxBalls: 100,
  };
  try {
    rules = { ...rules, ...(await API.get('/api/pachinko')) };
  } catch (_) {
    /* valeurs par défaut */
  }
  const ROWS = rules.rows;
  const MULTS = rules.multipliers;

  /* ---------- Géométrie du plateau (unités logiques, mises à l'échelle) ---------- */
  const W = 560;
  const H = 560;
  const TOP = 46;
  const SLOT_H = 46;
  const DX = W / (ROWS + 2);
  const DY = (H - TOP - SLOT_H - 34) / ROWS;
  const CX = W / 2;
  const PEG_R = 4.5;
  const BALL_R = 8;
  const ROW_MS = reduced ? 45 : 115;
  const SLOT_Y = TOP + ROWS * DY + 22;

  const dpr = Math.min(1.5, window.devicePixelRatio || 1); // au-delà, le canvas pèse bien plus lourd pour un gain invisible
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  const pegX = (row, i) => CX + (i - (row + 2) / 2) * DX;
  const ballX = (row, rights) => CX + (rights - row / 2) * DX;
  const rowY = (row) => TOP + row * DY;
  const slotX = (slot) => CX + (slot - ROWS / 2) * DX;

  function slotColors(mult) {
    if (mult >= 11) return { bg: '#EAC531', fg: '#152751', glow: 'rgba(234, 197, 49, 0.9)' };
    if (mult >= 4) return { bg: '#ff9f43', fg: '#152751', glow: 'rgba(255, 159, 67, 0.85)' };
    if (mult >= 2) return { bg: '#4ade80', fg: '#0d1a3a', glow: 'rgba(74, 222, 128, 0.8)' };
    if (mult >= 1) return { bg: '#1F47AC', fg: '#ffffff', glow: 'rgba(31, 71, 172, 0.8)' };
    return { bg: '#26345f', fg: '#93a0c4', glow: 'rgba(147, 160, 196, 0.5)' };
  }
  const multLabel = (m) => `×${String(m).replace('.', ',')}`;
  const SLOT_COLORS = MULTS.map(slotColors);

  /* ---------- Images dessinées une seule fois, puis recopiées à chaque image ---------- */
  // Dégradés et halos (shadowBlur) coûtent cher : on ne les calcule plus 60 fois par seconde.
  function layer(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.ceil(w * dpr);
    c.height = Math.ceil(h * dpr);
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    return { c, g, w, h };
  }

  // Fond du plateau et clous éteints
  const board = layer(W, H);
  {
    const g = board.g;
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0d1a3a');
    bg.addColorStop(1, '#152751');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#c9d2ea';
    for (let row = 0; row < ROWS; row++) {
      for (let i = 0; i < row + 3; i++) {
        g.beginPath();
        g.arc(pegX(row, i), rowY(row) + BALL_R + PEG_R, PEG_R, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  // Bille dorée avec son halo
  const BALL_PAD = 18;
  const ballSprite = layer(BALL_R * 2 + BALL_PAD * 2, BALL_R * 2 + BALL_PAD * 2);
  {
    const g = ballSprite.g;
    const c = BALL_R + BALL_PAD;
    const grad = g.createRadialGradient(c - 3, c - 3, 1, c, c, BALL_R);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.45, '#fff1b8');
    grad.addColorStop(1, '#EAC531');
    g.beginPath();
    g.arc(c, c, BALL_R, 0, Math.PI * 2);
    g.fillStyle = grad;
    g.shadowColor = 'rgba(234, 197, 49, 0.9)';
    g.shadowBlur = 16;
    g.fill();
  }

  // Cases du bas avec leur multiplicateur
  const SLOT_W = DX - 4;
  const SLOT_PAD = 10;
  const slotSprites = MULTS.map(() => layer(SLOT_W + SLOT_PAD * 2, SLOT_H - 14 + SLOT_PAD * 2));
  function drawSlotSprites() {
    MULTS.forEach((mult, slot) => {
      const { g, w, h } = slotSprites[slot];
      const col = SLOT_COLORS[slot];
      g.clearRect(0, 0, w, h);
      g.fillStyle = col.bg;
      g.shadowColor = col.glow;
      g.shadowBlur = 6;
      g.beginPath();
      g.roundRect(SLOT_PAD, SLOT_PAD, SLOT_W, SLOT_H - 14, 6);
      g.fill();
      g.shadowBlur = 0;
      g.fillStyle = col.fg;
      g.font = '800 13px Manrope, system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(multLabel(mult), w / 2, h / 2);
    });
  }
  drawSlotSprites();
  // La police Manrope peut arriver après : on redessine les étiquettes avec.
  if (document.fonts) {
    document.fonts.ready.then(() => {
      drawSlotSprites();
      animate();
    });
  }

  /* ---------- État de l'animation ---------- */
  const balls = []; // { path, slot, win, multiplier, start }
  const pegFlash = new Map(); // "row:i" -> { row, i, at } : clous allumés seulement
  const slotBounce = new Map(); // slot -> instant de l'arrivée
  const particles = [];
  const MAX_PARTICLES = 250;
  const MAX_FLOATS = 24;
  let shakeUntil = 0;
  let frame = null;

  function ballPosition(ball, now) {
    const t = (now - ball.start) / ROW_MS;
    if (t < 0) return null;
    if (t < 1) {
      // Entrée : la bille tombe du haut jusqu'au premier clou.
      return { x: CX, y: TOP - 34 + 34 * t * t, row: -1 };
    }
    const step = Math.min(ROWS, t - 1);
    const row = Math.floor(step);
    let rights = 0;
    for (let r = 0; r < row && r < ROWS; r++) rights += ball.path[r];
    if (row >= ROWS) return { x: slotX(ball.slot), y: SLOT_Y, row: ROWS, landed: true };
    const k = step - row;
    const fromX = ballX(row, rights);
    const toX = ballX(row + 1, rights + ball.path[row]);
    // Petit rebond : la bille remonte un peu après chaque clou avant de retomber.
    const hop = Math.sin(Math.PI * k) * DY * 0.45;
    return { x: fromX + (toX - fromX) * k, y: rowY(row) + DY * k * k - hop, row, rights };
  }

  function burst(x, y, color, count) {
    if (reduced) return;
    const n = Math.min(count, MAX_PARTICLES - particles.length);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 1.5 + Math.random() * 4;
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 3, life: 1, color });
    }
  }

  function draw(now) {
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    if (now < shakeUntil) ctx.translate((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
    ctx.drawImage(board.c, 0, 0, W, H);

    // Clous allumés par le passage d'une bille (les autres sont déjà sur le fond)
    ctx.shadowColor = 'rgba(234, 197, 49, 0.9)';
    for (const [key, peg] of pegFlash) {
      const glow = 1 - (now - peg.at) / 260;
      if (glow <= 0) {
        pegFlash.delete(key);
        continue;
      }
      ctx.beginPath();
      ctx.arc(pegX(peg.row, peg.i), rowY(peg.row) + BALL_R + PEG_R, PEG_R + glow * 2.5, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(234, 197, 49, ${0.45 + glow * 0.55})`;
      ctx.shadowBlur = glow * 14;
      ctx.fill();
    }

    // Cases du bas : un halo plus fort seulement pendant le rebond
    MULTS.forEach((mult, slot) => {
      const hit = slotBounce.get(slot);
      const k = hit ? Math.max(0, 1 - (now - hit) / 380) : 0;
      const sprite = slotSprites[slot];
      const y = SLOT_Y + 6 + Math.sin(k * Math.PI) * 8;
      ctx.shadowColor = SLOT_COLORS[slot].glow;
      ctx.shadowBlur = k * 22;
      ctx.drawImage(sprite.c, slotX(slot) - SLOT_W / 2 - SLOT_PAD, y - SLOT_PAD, sprite.w, sprite.h);
    });
    ctx.shadowBlur = 0;

    // Billes en chute
    for (let i = balls.length - 1; i >= 0; i--) {
      const b = balls[i];
      const pos = ballPosition(b, now);
      if (!pos) continue;
      if (pos.row >= 0 && pos.row < ROWS) {
        const key = `${pos.row}:${pos.rights + 1}`;
        if (b.lastPeg !== key) {
          b.lastPeg = key;
          pegFlash.set(key, { row: pos.row, i: pos.rights + 1, at: now });
        }
      }
      if (pos.landed) {
        balls.splice(i, 1);
        land(b, now);
        continue;
      }
      const s = ballSprite;
      ctx.drawImage(s.c, pos.x - s.w / 2, pos.y - s.h / 2, s.w, s.h);
    }

    // Étincelles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.18;
      p.life -= 0.018;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = p.life;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    const busy = balls.length || particles.length || pegFlash.size || now < shakeUntil || now - lastActivity < 600;
    frame = busy ? requestAnimationFrame(draw) : null;
  }
  let lastActivity = 0;
  function animate() {
    lastActivity = performance.now();
    if (!frame) frame = requestAnimationFrame(draw);
  }

  /* ---------- Afficheurs et mise ---------- */
  const minBet = Math.max(1, Number(rules.minBet) || 1);
  let serverBalance = 0;
  let unlanded = 0; // gains des billes encore en chute, pas encore montrés
  let ballsPerDrop = 1;
  let stake = 5;

  function lcd(id, value) {
    const el = $(id);
    el.innerHTML = App.seg7(value, 4);
    el.setAttribute('aria-label', `${el.dataset.label} : ${value}`);
  }
  function showCredits() {
    const shown = serverBalance - unlanded;
    lcd('pk-credits', shown);
    App.setTokens(shown);
  }
  function cleanStake(val) {
    const n = Math.floor(Number(val));
    return Number.isFinite(n) && n >= minBet ? n : minBet;
  }
  function setStake(next, fromInput = false) {
    stake = cleanStake(next);
    lcd('pk-stake', stake * ballsPerDrop);
    if (!fromInput) $('pk-stake-input').value = String(stake);
  }
  $('pk-half').addEventListener('click', () => setStake(Math.floor(stake / 2)));
  $('pk-double').addEventListener('click', () => setStake(stake * 2));
  $('pk-max').addEventListener('click', () => setStake(Math.floor((serverBalance - unlanded) / ballsPerDrop)));
  $('pk-stake-input').addEventListener('input', (e) => {
    const n = Math.floor(Number(e.target.value));
    if (Number.isFinite(n) && n >= minBet) setStake(n, true);
  });
  $('pk-stake-input').addEventListener('change', (e) => setStake(e.target.value));

  document.querySelectorAll('[data-pk-balls]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ballsPerDrop = Number(btn.dataset.pkBalls);
      document
        .querySelectorAll('[data-pk-balls]')
        .forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      setStake(stake);
    });
  });

  // Les autres jeux de la page (machine à sous, paris) changent aussi le solde.
  document.addEventListener('tokens:change', (e) => {
    if (!unlanded) {
      serverBalance = e.detail;
      lcd('pk-credits', serverBalance);
    }
  });

  /* ---------- Arrivée d'une bille ---------- */
  const floats = $('pachinko-floats');
  const recent = [];
  let roundWin = 0;

  function land(ball, now) {
    slotBounce.set(ball.slot, now);
    unlanded -= ball.win;
    roundWin += ball.win;
    showCredits();
    lcd('pk-win', roundWin);

    const c = SLOT_COLORS[ball.slot];
    const x = slotX(ball.slot);
    if (ball.multiplier >= 2) burst(x, SLOT_Y, c.bg, ball.multiplier >= 11 ? 60 : 22);
    if (ball.multiplier >= 11 && !reduced) shakeUntil = now + 450;

    if (ball.win > 0) {
      const el = document.createElement('span');
      const tier = ball.multiplier >= 11 ? 'is-jackpot' : ball.multiplier >= 2 ? 'is-win' : 'is-small';
      el.className = `pk-float ${tier}`;
      el.style.left = `${Math.min(90, Math.max(10, (x / W) * 100))}%`; // reste lisible sur les cases du bord
      el.style.top = `${((SLOT_Y - 10) / H) * 100}%`;
      el.textContent = `+${ball.win}`;
      if (floats.childElementCount >= MAX_FLOATS) floats.firstElementChild.remove();
      floats.append(el);
      setTimeout(() => el.remove(), 1400);
    }
    if (ball.multiplier >= 11) showBanner(ball);

    recent.unshift(ball.multiplier);
    recent.length = Math.min(recent.length, 14);
    $('pk-recent').innerHTML = recent
      .map((m) => {
        const col = slotColors(m);
        return `<span class="pk-chip" style="background:${col.bg};color:${col.fg}">${multLabel(m)}</span>`;
      })
      .join('');
    animate();
  }

  let bannerTimer = null;
  function showBanner(ball) {
    const box = $('pachinko-banner');
    clearTimeout(bannerTimer);
    box.innerHTML = `
      <div class="win-banner ${ball.multiplier >= 33 ? 'tier-50 is-jackpot' : 'tier-15'}">
        <span class="win-mult-badge">${multLabel(ball.multiplier)}</span>
        <span class="win-tag">${ball.multiplier >= 33 ? 'JACKPOT !' : 'Méga gain !'}</span>
        <strong class="win-amount">+${ball.win} jetons</strong>
      </div>`;
    box.classList.add('is-visible');
    bannerTimer = setTimeout(() => box.classList.remove('is-visible'), 1800);
  }

  /* ---------- Lâcher ---------- */
  // On peut cliquer en rafale : chaque clic part tout de suite, sans attendre les billes déjà en chute.
  let sentSeq = 0; // numéro du dernier lâcher envoyé
  let appliedSeq = 0; // numéro de la réponse la plus récente prise en compte pour le solde
  let auto = false;
  let autoTimer = null;
  const dropBtn = $('pk-drop');
  const autoBtn = $('pk-auto');
  const result = $('pachinko-result');

  function syncControls() {
    dropBtn.disabled = auto;
    autoBtn.setAttribute('aria-pressed', String(auto));
    autoBtn.textContent = auto ? 'Stop' : 'Auto';
  }
  function stopAuto() {
    auto = false;
    clearTimeout(autoTimer);
    syncControls();
  }

  // Clics en rafale : au plus un lâcher envoyé toutes les 260 ms (le serveur limite à 4 par seconde),
  // les clics en trop attendent leur tour, et au-delà de 1,5 s d'attente ils sont ignorés.
  const SEND_GAP = 260;
  let nextSendAt = 0;

  async function drop() {
    const at = Math.max(performance.now(), nextSendAt);
    if (at - performance.now() > 1500) return;
    nextSendAt = at + SEND_GAP;
    const wait = at - performance.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));

    setStake($('pk-stake-input').value);
    const seq = ++sentSeq;
    let res;
    try {
      res = await API.post('/api/pachinko/drop', { bet: stake, balls: ballsPerDrop });
    } catch (err) {
      result.textContent = err.message;
      result.classList.remove('win');
      stopAuto();
      return;
    }

    // Les réponses peuvent arriver dans le désordre : seul le solde le plus récent compte.
    if (seq > appliedSeq) {
      appliedSeq = seq;
      serverBalance = res.balance;
    }
    if (!balls.length) {
      roundWin = 0; // le compteur de gain repart à zéro quand le plateau était vide
      lcd('pk-win', 0);
    }
    unlanded += res.totalWin;
    showCredits();

    const start = performance.now();
    // Écart entre deux billes d'un même lâcher : plus il y a de billes, plus elles se suivent vite.
    const gap = reduced ? 30 : Math.max(35, Math.min(170, Math.round(1700 / res.drops.length)));
    res.drops.forEach((d, i) => balls.push({ ...d, start: start + i * gap }));
    animate();

    // Message une fois toutes les billes arrivées.
    const lastLanding = (ROWS + 1) * ROW_MS + (res.drops.length - 1) * gap;
    setTimeout(() => {
      const net = res.totalWin - res.cost;
      const best = Math.max(...res.drops.map((d) => d.multiplier));
      const rank = res.rankPointsEarned ? ` · +${res.rankPointsEarned} pts Ranked` : '';
      if (net > 0) {
        result.innerHTML = `${App.icon('sparkle')} ${res.totalWin} jetons gagnés (meilleure case ${multLabel(best)}), soit +${net} net${rank}.`;
      } else if (res.totalWin > 0) {
        result.textContent = `${res.totalWin} jetons récupérés sur ${res.cost} misés. Les bords valent jusqu'à ${multLabel(MULTS[0])} !`;
      } else {
        result.textContent = `Rien cette fois. Les bords valent jusqu'à ${multLabel(MULTS[0])} !`;
      }
      result.classList.toggle('win', net > 0);
      if (res.rank) {
        App.setRank(res.rank);
        if (res.rank.promoted) App.showRankUp(res.rank.previousRank, res.rank.rank, res.rank.points);
      }
      document.dispatchEvent(new CustomEvent('casino:played'));
    }, lastLanding + 40);

    if (auto) {
      autoTimer = setTimeout(() => {
        if (!auto) return;
        if (serverBalance - unlanded < stake * ballsPerDrop && serverBalance < stake * ballsPerDrop) {
          stopAuto();
          result.textContent = 'Solde insuffisant pour relancer automatiquement.';
          return;
        }
        drop();
      }, reduced ? 400 : 700 + ballsPerDrop * 120);
    }
  }

  dropBtn.addEventListener('click', drop);
  autoBtn.addEventListener('click', () => {
    if (auto) return stopAuto();
    auto = true;
    syncControls();
    drop();
  });
  window.addEventListener('pagehide', stopAuto);

  /* ---------- Démarrage ---------- */
  $('pk-rules').textContent = `${ROWS} rangées de clous · RTP théorique ${String(rules.rtp).replace('.', ',')} % · Jeu fictif, jetons virtuels.`;
  const t = await App.refreshTokens();
  serverBalance = t ? t.balance : 0;
  lcd('pk-credits', serverBalance);
  lcd('pk-win', 0);
  setStake(stake);
  syncControls();
  requestAnimationFrame(draw);
});
