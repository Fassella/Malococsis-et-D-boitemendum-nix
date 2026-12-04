/* La grosse vague (GET /api/crash, POST /api/crash/start | cashout).
   Le serveur tire le point de chute et garde l'heure de départ ; ce fichier anime la planche
   et demande au serveur, une fois par seconde, si la vague est tombée.
   Jeu fictif : les jetons n'ont aucune valeur. */
App.ready.then(async () => {
  const $ = (id) => document.getElementById(id);
  const canvas = $('wave-canvas');
  if (!canvas || !App.requireAuth()) return;
  const Kit = window.CasinoKit;
  const Sfx = window.CasinoSfx;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stake = Kit.stakeBar('wave');
  const goBtn = $('wave-go');
  const multEl = $('wave-mult');
  const result = $('wave-result');

  let rules = { growth: 0.12 };
  try {
    rules = { ...rules, ...(await API.get('/api/crash')) };
  } catch (_) {
    /* valeurs par défaut */
  }
  const multiplierAt = (ms) => Math.floor(100 * Math.exp((rules.growth * Math.max(0, ms)) / 1000)) / 100;
  const msFor = (m) => (1000 * Math.log(m)) / rules.growth;

  /* ---------- Canvas ---------- */
  const W = 640;
  const H = 400;
  const PAD = 34;
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  // Ciel et horizon dessinés une fois, recopiés à chaque image.
  const sky = document.createElement('canvas');
  sky.width = W * dpr;
  sky.height = H * dpr;
  {
    const g = sky.getContext('2d');
    g.scale(dpr, dpr);
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#0d1a3a');
    grad.addColorStop(0.7, '#152751');
    grad.addColorStop(1, '#1f47ac');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(234, 197, 49, 0.9)';
    g.beginPath();
    g.arc(W - 70, 64, 22, 0, Math.PI * 2); // la lune du pack
    g.fill();
    g.fillStyle = '#0d1a3a';
    g.beginPath();
    g.arc(W - 61, 58, 20, 0, Math.PI * 2);
    g.fill();
  }

  // Phases : idle (rien), riding (sur la vague), crashed (chute), cashed (encaissé)
  let phase = 'idle';
  let t0 = 0; // instant local qui correspond au départ côté serveur
  let endMs = 0; // durée figée à la fin de la partie
  let endMult = 1;
  let frame = null;
  let fallStart = 0;
  const particles = [];

  function view(ms) {
    // L'axe s'agrandit avec la vague : au moins 8 s et ×2 visibles.
    const maxMs = Math.max(8000, ms * 1.2);
    const maxM = Math.max(2, multiplierAt(ms) * 1.25);
    const x = (t) => PAD + (t / maxMs) * (W - PAD * 2);
    const y = (m) => H - PAD - ((m - 1) / (maxM - 1)) * (H - PAD * 2.4);
    return { x, y, maxM };
  }

  function draw(now) {
    const ms = phase === 'riding' ? now - t0 : endMs;
    const m = phase === 'riding' ? multiplierAt(ms) : endMult;
    const { x, y, maxM } = view(ms);
    ctx.drawImage(sky, 0, 0, W, H);

    // Repères de multiplicateur
    ctx.font = '700 12px Manrope, system-ui, sans-serif';
    ctx.textAlign = 'left';
    const step = maxM > 20 ? 10 : maxM > 6 ? 2 : maxM > 3 ? 1 : 0.5;
    for (let g = 1; g <= maxM; g += step) {
      ctx.strokeStyle = 'rgba(201, 210, 234, 0.12)';
      ctx.beginPath();
      ctx.moveTo(PAD, y(g));
      ctx.lineTo(W - PAD, y(g));
      ctx.stroke();
      ctx.fillStyle = 'rgba(201, 210, 234, 0.6)';
      ctx.fillText(`×${String(g).replace('.', ',')}`, 4, y(g) + 4);
    }

    if (phase !== 'idle') {
      // La vague : surface sous la courbe, crête d'écume blanche.
      const pts = [];
      const n = 60;
      for (let i = 0; i <= n; i++) {
        const t = (ms * i) / n;
        pts.push([x(t), y(Math.exp((rules.growth * t) / 1000))]); // courbe lisse, sans l'arrondi au centième
      }
      const [bx, by] = pts[n];
      const water = ctx.createLinearGradient(0, y(m), 0, H);
      water.addColorStop(0, phase === 'crashed' ? 'rgba(179, 38, 30, 0.75)' : 'rgba(46, 196, 182, 0.85)');
      water.addColorStop(1, 'rgba(31, 71, 172, 0.95)');
      ctx.fillStyle = water;
      ctx.beginPath();
      ctx.moveTo(PAD, H);
      pts.forEach(([px, py]) => ctx.lineTo(px, py));
      // Devant la planche, la face de la vague se creuse puis retombe jusqu'en bas.
      ctx.quadraticCurveTo(bx + 34, by - 6, bx + 30, by + 40);
      ctx.quadraticCurveTo(bx + 26, H - 10, bx + 70, H);
      ctx.closePath();
      ctx.fill();
      // Rouleau d'écume au sommet
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(bx + 20, by + 8, 12, -Math.PI * 0.9, Math.PI * 0.35);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.stroke();

      // La planche, inclinée comme la pente de la vague
      const [px, py] = pts[n - 1];
      // Planche à plat ou légèrement relevée, même quand la vague devient très raide
      let angle = Math.max(-0.45, Math.min(0, Math.atan2(by - py, bx - px)));
      let drop = 0;
      if (phase === 'crashed') {
        const k = Math.min(1, (now - fallStart) / 700);
        angle += k * 2.6;
        drop = k * k * 140;
      }
      drawBoard(bx, by - 8 + drop, angle, phase === 'crashed' ? 1 - Math.min(1, (now - fallStart) / 900) : 1);
    }

    // Gerbe d'écume
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.25;
      p.life -= 0.02;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = p.life;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    multEl.textContent = Kit.mult(m);
    if (phase === 'riding') Sfx?.waveTick(m);
    const busy = phase === 'riding' || particles.length || (phase === 'crashed' && now - fallStart < 900);
    frame = busy ? requestAnimationFrame(draw) : null;
  }

  function drawBoard(x, y, angle, alpha) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(x, y);
    ctx.rotate(angle);
    // Planche
    ctx.fillStyle = '#EAC531';
    ctx.strokeStyle = '#152751';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 26, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-22, 0);
    ctx.lineTo(22, 0);
    ctx.stroke();
    // Surfeur : silhouette simple, jambes fléchies, bras écartés
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-9, -5);
    ctx.lineTo(-3, -16);
    ctx.lineTo(4, -5);
    ctx.moveTo(-3, -16);
    ctx.lineTo(-1, -30);
    ctx.moveTo(-15, -26);
    ctx.lineTo(-1, -26);
    ctx.lineTo(13, -30);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, -36, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function splash(color, count) {
    if (reduced) return;
    const { x, y } = view(endMs);
    const bx = x(endMs);
    const by = y(endMult);
    for (let i = 0; i < count; i++) {
      const a = -Math.PI * Math.random();
      const v = 2 + Math.random() * 5;
      particles.push({ x: bx, y: by, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, life: 1, color });
    }
  }

  function animate() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  /* ---------- Dernières vagues ---------- */
  const recent = [];
  function addRecent(point) {
    recent.unshift(point);
    recent.length = Math.min(recent.length, 12);
    $('wave-recent').innerHTML = recent
      .map((m) => `<span class="pk-chip wave-chip ${m >= 2 ? 'is-high' : ''}">${Kit.mult(m)}</span>`)
      .join('');
  }

  /* ---------- Partie ---------- */
  let pollTimer = null;
  let sending = false;

  function setRiding(on) {
    goBtn.textContent = on ? 'Encaisser' : 'Prendre la vague';
    goBtn.classList.toggle('is-cashout', on);
    stake.lock(on);
  }

  function ride(round) {
    phase = 'riding';
    t0 = performance.now() - round.elapsedMs;
    setRiding(true);
    Kit.say(result, 'Sur la vague ! Encaissez avant la chute.');
    animate();
    clearInterval(pollTimer);
    pollTimer = setInterval(poll, 1000);
  }

  function end(kind, ms, m) {
    clearInterval(pollTimer);
    phase = kind;
    endMs = ms;
    endMult = m;
    fallStart = performance.now();
    setRiding(false);
    goBtn.disabled = false;
    animate();
  }

  function crashed(res) {
    end('crashed', res.crashAtMs ?? msFor(res.crashPoint), res.crashPoint);
    Sfx?.waveCrash();
    splash('#ffffff', 50);
    canvas.parentElement.classList.add('is-wipeout');
    setTimeout(() => canvas.parentElement.classList.remove('is-wipeout'), 600);
    Kit.say(result, `Wipeout à ${Kit.mult(res.crashPoint)} ! La mise de ${res.bet} jetons est perdue.`);
    addRecent(res.crashPoint);
  }

  // La vague est-elle tombée ? Lecture seule : rien n'est écrit en base.
  async function poll() {
    if (phase !== 'riding' || sending) return;
    try {
      const { round } = await API.get('/api/crash');
      if (phase !== 'riding' || sending) return;
      if (!round) {
        // La partie a déjà été fermée ailleurs (autre onglet) : on le dit au lieu de s'arrêter sans rien.
        end('idle', 0, 1);
        Kit.say(result, 'Cette vague est terminée : regardez vos mouvements de jetons.');
        App.refreshTokens();
        return;
      }
      if (round.status === 'crashed') crashed(round);
    } catch (_) {
      /* réseau : on réessaie à la prochaine seconde */
    }
  }

  async function start() {
    goBtn.disabled = true;
    try {
      const res = await API.post('/api/crash/start', { bet: stake.get() });
      Sfx?.bet();
      Sfx?.waveStart();
      Kit.applyBalance(res);
      ride(res);
    } catch (err) {
      Kit.say(result, App.esc(err.message));
    }
    goBtn.disabled = false;
  }

  async function cashout() {
    if (sending) return;
    sending = true;
    goBtn.disabled = true;
    try {
      const res = await API.post('/api/crash/cashout');
      if (res.status === 'cashed') {
        end('cashed', msFor(res.multiplier), res.multiplier);
        Sfx?.cashout();
        if (res.multiplier >= 2) Sfx?.win(res.multiplier);
        splash('#EAC531', 40);
        Kit.say(
          result,
          `${App.icon('sparkle')} Encaissé à ${Kit.mult(res.multiplier)} : ${res.win} jetons${Kit.rankNote(res)}. La vague serait tombée à ${Kit.mult(res.crashPoint)}.`,
          res.win > res.bet,
        );
        addRecent(res.crashPoint);
        if (res.win > res.bet) Kit.banner(canvas.parentElement, { mult: res.multiplier, tag: 'Bien surfé !', win: res.win });
      } else {
        crashed(res);
      }
      Kit.finish(res);
    } catch (err) {
      Kit.say(result, App.esc(err.message));
      if (err.status === 404) end('idle', 0, 1);
    }
    goBtn.disabled = false;
    sending = false;
  }

  goBtn.addEventListener('click', () => (phase === 'riding' ? cashout() : start()));
  // Espace ou Entrée encaissent aussi quand le jeu est affiché (réflexe plus rapide qu'un clic).
  document.addEventListener('keydown', (e) => {
    if (phase !== 'riding' || e.repeat || $('panel-wave').hidden) return;
    if (e.key === ' ' && document.activeElement !== goBtn) {
      e.preventDefault();
      cashout();
    }
  });
  window.addEventListener('pagehide', () => clearInterval(pollTimer));

  /* ---------- Démarrage : reprendre une vague en cours ---------- */
  if (rules.round && rules.round.status === 'riding') ride(rules.round);
  if (document.fonts) document.fonts.ready.then(animate);
  animate();
});
