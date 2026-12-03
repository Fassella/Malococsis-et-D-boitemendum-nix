/* Le labyrinthe des portes (Front 3).
   - Carte 2D générée (js/maze.js), brouillard : on ne voit qu'autour de soi.
   - Portes à effets : points ±, points inversés, commandes inversées ou perdues, téléportation,
     tirs différents, accessoires, sons… La couleur dit la vérité au début seulement :
     toutes les 25 s (« phase »), l'effet de chaque porte change. Les portes grises ne révèlent rien.
   - Suites de portes secrètes (combos).
   - Tir (Espace) : casse les murs fissurés (raccourcis) ; un mur solide coûte 3 s.
   - Bots « nappes de pétrole » qui se déplacent et tirent.
   - Contre la montre, pseudo, classements serveur, jetons gagnés selon le score. */
App.ready.then(async (user) => {
  if (!App.requireAuth()) return;
  const $ = (id) => document.getElementById(id);

  /* ---------- Constantes ---------- */
  const T = 32,
    CW = 10,
    CH = 7,
    TW = CW * 2 + 1,
    TH = CH * 2 + 1;
  const DURATION = 150,
    PHASE = 25,
    DOORS = 18,
    BOTS = 3;
  const C = {
    navy: '#152751',
    gold: '#EAC531',
    blue: '#1F47AC',
    red: '#D9553B',
    grey: '#8A94AD',
    floor: '#F5F7FC',
    oil: '#1b1b22',
  };
  const DOOR_COLOR = { or: C.gold, bleu: C.blue, rouge: C.red, mystere: C.grey };
  const NATURE_COLOR = { bon: 'or', neutre: 'bleu', mauvais: 'rouge' };
  const DIRS = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
  const OPP = { N: 'S', S: 'N', E: 'W', W: 'E' };
  const KEYMAP = {
    ArrowUp: 'N',
    ArrowRight: 'E',
    ArrowDown: 'S',
    ArrowLeft: 'W',
    Up: 'N',
    Right: 'E',
    Down: 'S',
    Left: 'W',
    z: 'N',
    w: 'N',
    d: 'E',
    s: 'S',
    q: 'W',
    a: 'W',
  };
  const CODE_MAP = { ArrowUp: 'N', ArrowRight: 'E', ArrowDown: 'S', ArrowLeft: 'W' };
  const dirFromEvent = (e) => {
    const k = e.key && e.key.length === 1 ? e.key.toLowerCase() : e.key;
    return KEYMAP[k] || CODE_MAP[e.code] || null;
  };
  const heldDirs = [];
  const rand = (n) => Math.floor(Math.random() * n);
  const key = (x, y) => x + ',' + y;

  /* ---------- Sons (Web Audio, aucun fichier) ---------- */
  let actx = null,
    muted = false;
  function tone(freq, dur = 0.12, type = 'square', vol = 0.04, slide = 0) {
    if (muted) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const t = actx.currentTime,
        o = actx.createOscillator(),
        gn = actx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
      gn.gain.setValueAtTime(vol, t);
      gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(gn).connect(actx.destination);
      o.start(t);
      o.stop(t + dur);
    } catch (_) {
      /* pas de son, tant pis */
    }
  }
  const SFX = {
    step: () => tone(220, 0.03, 'triangle', 0.015),
    door: (n) =>
      tone(
        n === 'mauvais' ? 180 : n === 'bon' ? 660 : 440,
        0.15,
        'square',
        0.04,
        n === 'bon' ? 300 : -60,
      ),
    shot: () => tone(900, 0.07, 'square', 0.03, -500),
    breakWall: () => tone(120, 0.25, 'sawtooth', 0.05, -60),
    thud: () => tone(70, 0.2, 'sine', 0.08),
    hurt: () => tone(160, 0.3, 'sawtooth', 0.05, -100),
    hit: () => tone(520, 0.12, 'triangle', 0.05, 400),
    phase: () => {
      tone(330, 0.12, 'triangle', 0.04);
      setTimeout(() => tone(495, 0.18, 'triangle', 0.04), 120);
    },
    secret: () =>
      [523, 659, 784, 1046].forEach((f, i) =>
        setTimeout(() => tone(f, 0.15, 'triangle', 0.05), i * 90),
      ),
    horn: () => tone(95, 0.9, 'sawtooth', 0.06, -35),
    seal: () =>
      [700, 900, 600, 1100].forEach((f, i) =>
        setTimeout(() => tone(f, 0.08, 'square', 0.03), i * 70),
      ),
  };

  /* ---------- Effets des portes ---------- */
  let g = null;
  const timer = (name, s) => {
    g.timers[name] = s;
  };
  const active = (name) => (g.timers[name] || 0) > 0;
  function addPoints(n) {
    if (active('invPoints')) n = -n;
    if (active('double')) n *= 2;
    g.score += n;
    return n;
  }
  const signed = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
  const EFFECTS = {
    plus50: { nature: 'bon', run: () => `${signed(addPoints(50))} points.` },
    plus20: { nature: 'bon', run: () => `${signed(addPoints(20))} points.` },
    moins30: { nature: 'mauvais', run: () => `${signed(addPoints(-30))} points.` },
    invPoints: {
      nature: 'mauvais',
      run: () => {
        timer('invPoints', 15);
        return 'Points inversés pendant 15 s : les gains deviennent des pertes !';
      },
    },
    invControls: {
      nature: 'mauvais',
      run: () => {
        timer('invControls', 10);
        return 'Commandes inversées pendant 10 s.';
      },
    },
    frozen: {
      nature: 'mauvais',
      run: () => {
        timer('frozen', 3);
        return 'Vous perdez les commandes pendant 3 s…';
      },
    },
    teleport: {
      nature: 'neutre',
      run: () => {
        teleport();
        return 'Téléportation !';
      },
    },
    timePlus: {
      nature: 'bon',
      run: () => {
        g.time += 10;
        return '+10 secondes.';
      },
    },
    timeMinus: {
      nature: 'mauvais',
      run: () => {
        g.time -= 10;
        return '−10 secondes.';
      },
    },
    pierce: {
      nature: 'bon',
      run: () => {
        g.weapon = { mode: 'percant', t: 20 };
        return 'Tir perçant pendant 20 s : il traverse deux murs fissurés.';
      },
    },
    bounce: {
      nature: 'neutre',
      run: () => {
        g.weapon = { mode: 'rebond', t: 20 };
        return 'Tir rebondissant pendant 20 s.';
      },
    },
    noShot: {
      nature: 'mauvais',
      run: () => {
        g.weapon = { mode: 'aucun', t: 10 };
        return 'Plus de munitions pendant 10 s.';
      },
    },
    backShot: {
      nature: 'mauvais',
      run: () => {
        g.weapon = { mode: 'arriere', t: 15 };
        return "Tir à l'envers pendant 15 s.";
      },
    },
    lamp: {
      nature: 'bon',
      run: () => {
        g.acc.add('lampe');
        return 'Accessoire : lampe frontale, vous voyez plus loin.';
      },
    },
    suit: {
      nature: 'bon',
      run: () => {
        g.acc.add('combinaison');
        return 'Accessoire : combinaison, elle bloque le prochain malus.';
      },
    },
    fins: {
      nature: 'bon',
      run: () => {
        g.acc.add('palmes');
        return 'Accessoire : palmes, vous allez plus vite.';
      },
    },
    fog: {
      nature: 'mauvais',
      run: () => {
        timer('fog', 10);
        return 'Brouillard : vision réduite pendant 10 s.';
      },
    },
    horn: {
      nature: 'neutre',
      run: () => {
        SFX.horn();
        const n = addPoints(rand(2) ? 25 : -25);
        return `Une corne de brume retentit… ${signed(n)} points.`;
      },
    },
    sealSong: {
      nature: 'neutre',
      run: () => {
        SFX.seal();
        timer('double', 8);
        return 'Un phoque chante : points doublés pendant 8 s.';
      },
    },
  };
  const EFFECT_KEYS = Object.keys(EFFECTS);
  const effectOf = (door) => EFFECT_KEYS[(door.seed + g.phase * 5) % EFFECT_KEYS.length];

  const COMBOS = [
    {
      id: 'vague',
      seq: ['or', 'bleu', 'or'],
      run: () => {
        const n = addPoints(100);
        timer('double', 15);
        return `Séquence secrète « vague géante » : ${signed(n)} et points doublés 15 s !`;
      },
    },
    {
      id: 'phoque',
      seq: ['mystere', 'mystere', 'mystere'],
      run: () => {
        const n = addPoints(150);
        g.acc.add('combinaison');
        return `Séquence secrète « phoque doré » : ${signed(n)} et une combinaison !`;
      },
    },
    {
      id: 'maree',
      seq: ['rouge', 'rouge', 'bleu'],
      run: () => {
        spawnBot();
        g.acc.add('lampe');
        return 'Séquence secrète « marée noire » : un pollueur de plus… mais une lampe pour le voir venir.';
      },
    },
  ];

  /* ---------- Création d'une partie ---------- */
  function buildMazeLayout() {
    const m = Maze.generate(Math.floor(Math.random() * 1e9), CW, CH);
    const grid = Array.from({ length: TH }, () => Array(TW).fill(1));
    for (let cy = 0; cy < CH; cy++)
      for (let cx = 0; cx < CW; cx++) {
        const v = m.cells[cy * CW + cx];
        grid[2 * cy + 1][2 * cx + 1] = 0;
        if (!(v & 2)) grid[2 * cy + 1][2 * cx + 2] = 0;
        if (!(v & 4)) grid[2 * cy + 2][2 * cx + 1] = 0;
      }
    // Murs intérieurs destructibles (2) ; la plupart sont fissurés, pas tous.
    const cracks = new Set();
    for (let y = 1; y < TH - 1; y++)
      for (let x = 1; x < TW - 1; x++) {
        if (grid[y][x] === 1 && (x % 2 === 0) !== (y % 2 === 0) && Math.random() < 0.28) {
          grid[y][x] = 2;
          if (Math.random() < 0.7) cracks.add(key(x, y));
        }
      }
    // Portes sur les passages entre deux cases.
    const cand = [];
    for (let y = 1; y < TH - 1; y++)
      for (let x = 1; x < TW - 1; x++) {
        if (grid[y][x] === 0 && (x % 2 === 0) !== (y % 2 === 0) && x + y > 4) cand.push([x, y]);
      }
    for (let i = cand.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [cand[i], cand[j]] = [cand[j], cand[i]];
    }
    const doors = new Map();
    cand.slice(0, DOORS).forEach(([x, y]) => {
      const seed = rand(1000);
      const color =
        Math.random() < 0.25
          ? 'mystere'
          : NATURE_COLOR[EFFECTS[EFFECT_KEYS[seed % EFFECT_KEYS.length]].nature];
      doors.set(key(x, y), { x, y, seed, color, crossed: false, usedPhase: -1 });
    });
    return { grid, cracks, doors };
  }

  function newGame(name) {
    const { grid, cracks, doors } = buildMazeLayout();
    g = {
      name,
      grid,
      cracks,
      doors,
      exit: [TW - 2, TH - 2],
      p: { x: 1, y: 1, face: 'E', inv: 0 },
      held: null,
      moveCd: 0,
      shotCd: 0,
      score: 0,
      time: DURATION,
      elapsed: 0,
      phase: 0,
      doorCount: 0,
      timers: {},
      weapon: null,
      acc: new Set(),
      seq: [],
      secrets: new Set(),
      bullets: [],
      bots: [],
      botTick: 0,
      bulletTick: 0,
      seen: new Set(),
      flash: 0,
      state: 'playing',
    };
    for (let i = 0; i < BOTS; i++) spawnBot();
    $('mz-log').innerHTML = '';
    log('Trouvez la lune, en bas à droite. Bonne chance !', 'neutre');
  }

  function freeTiles(minDist) {
    const out = [];
    for (let y = 1; y < TH - 1; y++)
      for (let x = 1; x < TW - 1; x++) {
        if (
          g.grid[y][x] === 0 &&
          !g.doors.has(key(x, y)) &&
          Math.abs(x - g.p.x) + Math.abs(y - g.p.y) >= minDist
        )
          out.push([x, y]);
      }
    return out;
  }
  function spawnBot() {
    const t = freeTiles(10);
    if (!t.length) return;
    const [x, y] = t[rand(t.length)];
    g.bots.push({ x, y, last: 'N', dead: 0, cd: 2 + Math.random() * 2 });
  }
  function teleport() {
    const t = freeTiles(6);
    if (!t.length) return;
    const [x, y] = t[rand(t.length)];
    g.p.x = x;
    g.p.y = y;
  }

  /* ---------- Journal & HUD ---------- */
  function log(msg, nature) {
    const li = document.createElement('li');
    li.className = 'n-' + (nature || 'neutre');
    li.textContent = msg;
    const ol = $('mz-log');
    ol.prepend(li);
    while (ol.children.length > 6) ol.lastChild.remove();
  }
  const LABELS = {
    invPoints: 'Points inversés',
    invControls: 'Commandes inversées',
    frozen: 'Commandes perdues',
    fog: 'Brouillard',
    double: 'Points ×2',
  };
  const WEAPONS = {
    percant: 'Tir perçant',
    rebond: 'Tir rebondissant',
    aucun: 'Sans munitions',
    arriere: "Tir à l'envers",
  };
  const ACC = {
    lampe: ['bulb', 'Lampe frontale'],
    combinaison: ['verified', 'Combinaison'],
    palmes: ['nearMe', 'Palmes'],
  };
  let hudT = 0;
  function hud() {
    $('hud-score').innerHTML = App.seg7(Math.max(-999, Math.min(9999, g.score)), 4);
    $('hud-time').innerHTML = App.seg7(Math.max(0, Math.ceil(g.time)), 3);
    $('hud-doors').innerHTML = App.seg7(g.doorCount, 2);
    $('hud-time').classList.toggle('low', g.time <= 20);
    const eff = Object.entries(g.timers)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => `<li class="chip bad-${k}">${LABELS[k]} · ${Math.ceil(v)} s</li>`);
    if (g.weapon && g.weapon.t > 0)
      eff.push(`<li class="chip">${WEAPONS[g.weapon.mode]} · ${Math.ceil(g.weapon.t)} s</li>`);
    $('hud-effects').innerHTML = eff.join('') || '<li class="hint">Aucun</li>';
    $('hud-acc').innerHTML =
      [...g.acc]
        .map((a) => `<li class="chip acc">${App.icon(ACC[a][0])} ${ACC[a][1]}</li>`)
        .join('') || '<li class="hint">Aucun</li>';
    $('mz-secrets').textContent = `${g.secrets.size} / ${COMBOS.length}`;
  }

  /* ---------- Déplacements ---------- */
  function resetMazeOnWallHit() {
    const { grid, cracks, doors } = buildMazeLayout();
    g.grid = grid;
    g.cracks = cracks;
    g.doors = doors;
    g.p.x = 1;
    g.p.y = 1;
    g.p.face = 'E';
    g.bullets = [];
    g.bots = [];
    g.seen = new Set();
    g.seq = [];
    heldDirs.length = 0;
    g.held = null;
    g.moveCd = 0.35;
    g.flash = 0.25;
    for (let i = 0; i < BOTS; i++) spawnBot();
    SFX.thud();
    log('Mur touché ! Retour au départ avec un nouveau labyrinthe.', 'mauvais');
    hud();
    draw();
  }
  function tryMove(dir) {
    if (g.state !== 'playing' || active('frozen')) return;
    const d = active('invControls') ? OPP[dir] : dir;
    g.p.face = d;
    const nx = g.p.x + DIRS[d][0],
      ny = g.p.y + DIRS[d][1];
    if (g.grid[ny][nx] !== 0) {
      resetMazeOnWallHit();
      return;
    }
    g.p.x = nx;
    g.p.y = ny;
    SFX.step();
    enterTile();
  }
  function enterTile() {
    const door = g.doors.get(key(g.p.x, g.p.y));
    if (door) {
      if (!door.crossed) {
        door.crossed = true;
        g.doorCount++;
        addPoints(10);
      }
      if (door.usedPhase !== g.phase) {
        door.usedPhase = g.phase;
        const eff = EFFECTS[effectOf(door)];
        if (eff.nature === 'mauvais' && g.acc.has('combinaison')) {
          g.acc.delete('combinaison');
          log('La combinaison vous protège : effet annulé.', 'bon');
        } else log(eff.run(), eff.nature);
        SFX.door(eff.nature);
        g.seq.push(door.color);
        for (const c of COMBOS) {
          if (g.seq.slice(-c.seq.length).join() === c.seq.join()) {
            g.secrets.add(c.id);
            log(c.run(), 'secret');
            SFX.secret();
            g.seq = [];
            break;
          }
        }
      }
    }
    g.bots.forEach((b) => {
      if (!b.dead && b.x === g.p.x && b.y === g.p.y) hurt(20, 'Une nappe de pétrole vous englue');
    });
    if (g.p.x === g.exit[0] && g.p.y === g.exit[1]) end(true);
  }
  function hurt(n, why) {
    if (g.p.inv > 0) return;
    g.p.inv = 1.5;
    if (g.acc.has('combinaison')) {
      g.acc.delete('combinaison');
      log(`${why}, mais la combinaison encaisse.`, 'bon');
      return;
    }
    g.score -= n;
    SFX.hurt();
    log(`${why} : −${n} points.`, 'mauvais');
  }

  /* ---------- Tirs ---------- */
  function shoot() {
    if (g.state !== 'playing' || g.shotCd > 0) return;
    const mode = g.weapon && g.weapon.t > 0 ? g.weapon.mode : 'normal';
    if (mode === 'aucun') {
      log('Clic… plus de munitions.', 'mauvais');
      g.shotCd = 0.5;
      return;
    }
    const d = mode === 'arriere' ? OPP[g.p.face] : g.p.face;
    g.bullets.push({
      x: g.p.x,
      y: g.p.y,
      d,
      owner: 'p',
      range: 9,
      pierce: mode === 'percant' ? 2 : 0,
      bounce: mode === 'rebond' ? 1 : 0,
    });
    g.shotCd = 0.35;
    SFX.shot();
  }
  function stepBullets() {
    g.bullets = g.bullets.filter((b) => {
      const nx = b.x + DIRS[b.d][0],
        ny = b.y + DIRS[b.d][1];
      if (--b.range < 0 || nx < 0 || ny < 0 || nx >= TW || ny >= TH) return false;
      const tile = g.grid[ny][nx];
      if (tile !== 0) {
        if (b.owner === 'b') return false;
        if (tile === 2) {
          g.grid[ny][nx] = 0;
          g.cracks.delete(key(nx, ny));
          SFX.breakWall();
          log('Mur détruit : raccourci ouvert !', 'bon');
          if (b.pierce > 0) {
            b.pierce--;
            b.x = nx;
            b.y = ny;
            return true;
          }
          return false;
        }
        if (b.bounce > 0) {
          b.bounce--;
          b.d = OPP[b.d];
          return true;
        }
        g.time -= 3;
        g.flash = 0.25;
        SFX.thud();
        log('Mur solide : −3 secondes.', 'mauvais');
        return false;
      }
      b.x = nx;
      b.y = ny;
      if (b.owner === 'p') {
        const bot = g.bots.find((o) => !o.dead && o.x === nx && o.y === ny);
        if (bot) {
          bot.dead = 4;
          const n = addPoints(25);
          SFX.hit();
          log(`Nappe de pétrole nettoyée : ${signed(n)} points.`, 'bon');
          return false;
        }
      } else if (nx === g.p.x && ny === g.p.y) {
        hurt(15, 'Touché par un jet de pétrole');
        return false;
      }
      return true;
    });
  }

  /* ---------- Bots ---------- */
  function clearLine(a, b) {
    if (a.x !== b.x && a.y !== b.y) return null;
    const dx = Math.sign(b.x - a.x),
      dy = Math.sign(b.y - a.y);
    const dist = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (dist > 6 || dist === 0) return null;
    for (let i = 1; i < dist; i++) if (g.grid[a.y + dy * i][a.x + dx * i] !== 0) return null;
    return Object.keys(DIRS).find((k) => DIRS[k][0] === dx && DIRS[k][1] === dy);
  }
  function stepBots() {
    g.bots.forEach((b) => {
      if (b.dead > 0) return;
      let opts = Object.keys(DIRS).filter((d) => g.grid[b.y + DIRS[d][1]][b.x + DIRS[d][0]] === 0);
      if (opts.length > 1) opts = opts.filter((d) => d !== OPP[b.last]);
      if (!opts.length) return;
      const d = opts[rand(opts.length)];
      b.x += DIRS[d][0];
      b.y += DIRS[d][1];
      b.last = d;
      if (b.x === g.p.x && b.y === g.p.y) hurt(20, 'Une nappe de pétrole vous englue');
    });
  }

  /* ---------- Boucle ---------- */
  let last = 0;
  function loop(now) {
    const dt = Math.min(0.1, (now - last) / 1000 || 0);
    last = now;
    if (g.state === 'playing') update(dt);
    draw();
    raf = requestAnimationFrame(loop);
  }
  function update(dt) {
    g.elapsed += dt;
    g.time -= dt;
    Object.keys(g.timers).forEach((k) => {
      g.timers[k] -= dt;
    });
    if (g.weapon) g.weapon.t -= dt;
    g.p.inv -= dt;
    g.shotCd -= dt;
    g.flash -= dt;
    const phase = Math.floor(g.elapsed / PHASE);
    if (phase !== g.phase) {
      g.phase = phase;
      SFX.phase();
      log("Les portes ont changé d'effet !", 'secret');
    }
    // Déplacement maintenu
    g.moveCd -= dt;
    if (g.held && g.moveCd <= 0) {
      tryMove(g.held);
      g.moveCd = g.acc.has('palmes') ? 0.09 : 0.14;
    }
    // Tirs
    g.bulletTick += dt;
    while (g.bulletTick >= 0.05) {
      g.bulletTick -= 0.05;
      stepBullets();
    }
    // Bots
    g.botTick += dt;
    if (g.botTick >= 0.45) {
      g.botTick = 0;
      stepBots();
    }
    g.bots.forEach((b) => {
      if (b.dead > 0) {
        b.dead -= dt;
        if (b.dead <= 0) {
          const t = freeTiles(8);
          if (t.length) [b.x, b.y] = t[rand(t.length)];
          else b.dead = 1;
        }
        return;
      }
      b.cd -= dt;
      const dir = b.cd <= 0 && clearLine(b, g.p);
      if (dir) {
        g.bullets.push({ x: b.x, y: b.y, d: dir, owner: 'b', range: 7 });
        b.cd = 2.2 + Math.random() * 1.5;
      }
    });
    if (g.time <= 0) {
      g.time = 0;
      end(false);
    }
    hudT -= dt;
    if (hudT <= 0) {
      hud();
      hudT = 0.1;
    }
  }

  /* ---------- Rendu ---------- */
  const canvas = $('mz-canvas'),
    ctx = canvas.getContext('2d');
  const moon = new Image();
  moon.src = 'assets/brandak/moon.webp';
  const dpr = window.devicePixelRatio || 1;
  canvas.width = TW * T * dpr;
  canvas.height = TH * T * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
  }
  function draw() {
    if (!g) return;
    const radius = active('fog') ? 2 : g.acc.has('lampe') ? 6.5 : 4;
    ctx.fillStyle = '#0b1430';
    ctx.fillRect(0, 0, TW * T, TH * T);
    for (let y = 0; y < TH; y++)
      for (let x = 0; x < TW; x++) {
        const k = key(x, y);
        const visible = Math.hypot(x - g.p.x, y - g.p.y) <= radius;
        if (visible) g.seen.add(k);
        if (!g.seen.has(k) && !(x === g.exit[0] && y === g.exit[1])) continue;
        const X = x * T,
          Y = y * T,
          tile = g.grid[y][x];
        if (tile === 0) {
          ctx.fillStyle = C.floor;
          ctx.fillRect(X, Y, T, T);
          const door = g.doors.get(k);
          if (door) {
            ctx.globalAlpha = door.usedPhase === g.phase ? 0.35 : 1;
            ctx.fillStyle = DOOR_COLOR[door.color];
            roundRect(X + 5, Y + 3, T - 10, T - 6, 6);
            ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,.75)';
            ctx.fillRect(X + T - 12, Y + T / 2 - 1, 3, 3);
            if (door.color === 'mystere') {
              ctx.fillStyle = '#fff';
              ctx.font = 'bold 16px Manrope, sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('?', X + T / 2 - 1, Y + T / 2 + 1);
            }
            ctx.globalAlpha = 1;
          }
        } else {
          ctx.fillStyle = C.navy;
          ctx.fillRect(X, Y, T, T);
          if (tile === 2 && g.cracks.has(k)) {
            ctx.strokeStyle = 'rgba(234,197,49,.55)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(X + 6, Y + 4);
            ctx.lineTo(X + 14, Y + 14);
            ctx.lineTo(X + 10, Y + 20);
            ctx.lineTo(X + 20, Y + 28);
            ctx.moveTo(X + 14, Y + 14);
            ctx.lineTo(X + 26, Y + 10);
            ctx.stroke();
          }
        }
        if (x === g.exit[0] && y === g.exit[1]) {
          if (moon.complete) ctx.drawImage(moon, X + 2, Y + 2, T - 4, T - 4);
        }
        if (!visible) {
          ctx.fillStyle = 'rgba(11,20,48,.62)';
          ctx.fillRect(X, Y, T, T);
        }
      }
    const vis = (o) => Math.hypot(o.x - g.p.x, o.y - g.p.y) <= radius;
    // Bots
    g.bots.forEach((b) => {
      if (b.dead > 0 || !vis(b)) return;
      const cx = b.x * T + T / 2,
        cy = b.y * T + T / 2;
      ctx.fillStyle = C.oil;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 3, 12, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx - 6, cy - 3, 6, 6, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 5, cy - 4, 7, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillRect(cx - 6, cy - 2, 3, 3);
      ctx.fillRect(cx + 3, cy - 2, 3, 3);
      ctx.fillStyle = 'rgba(120,80,200,.35)';
      ctx.fillRect(cx - 9, cy + 6, 18, 2);
    });
    // Tirs
    g.bullets.forEach((b) => {
      if (!vis(b)) return;
      ctx.fillStyle = b.owner === 'p' ? C.gold : C.oil;
      ctx.beginPath();
      ctx.arc(b.x * T + T / 2, b.y * T + T / 2, b.owner === 'p' ? 5 : 6, 0, Math.PI * 2);
      ctx.fill();
      if (b.owner === 'p') {
        ctx.strokeStyle = C.navy;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    });
    // Joueur : la planche, orientée
    if (!(g.p.inv > 0 && Math.floor(g.p.inv * 10) % 2)) {
      const cx = g.p.x * T + T / 2,
        cy = g.p.y * T + T / 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate({ E: 0, S: Math.PI / 2, W: Math.PI, N: -Math.PI / 2 }[g.p.face]);
      ctx.fillStyle = active('invControls') ? C.red : C.gold;
      ctx.strokeStyle = C.navy;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.quadraticCurveTo(4, -8, -12, -6);
      ctx.quadraticCurveTo(-15, 0, -12, 6);
      ctx.quadraticCurveTo(4, 8, 14, 0);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-9, 0);
      ctx.lineTo(9, 0);
      ctx.stroke();
      ctx.restore();
      if (g.acc.has('combinaison')) {
        ctx.strokeStyle = 'rgba(31,71,172,.6)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, 15, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (g.flash > 0) {
      ctx.fillStyle = 'rgba(217,85,59,.18)';
      ctx.fillRect(0, 0, TW * T, TH * T);
    }
    if (active('frozen')) {
      ctx.fillStyle = 'rgba(138,148,173,.25)';
      ctx.fillRect(0, 0, TW * T, TH * T);
    }
  }

  /* ---------- Fin de partie & classements ---------- */
  async function end(finished) {
    if (g.state !== 'playing') return;
    g.state = 'over';
    heldDirs.length = 0;
    g.held = null;
    let bonus = 0;
    if (finished) {
      bonus = Math.ceil(g.time) * 2;
      g.score += bonus;
      SFX.secret();
    } else SFX.horn();
    hud();
    $('mz-end-title').textContent = finished ? 'Sortie trouvée !' : 'Temps écoulé…';
    const t = Math.round(g.elapsed);
    $('mz-final').innerHTML = `
      <div><span>Score</span><strong>${g.score}</strong></div>
      <div><span>Portes</span><strong>${g.doorCount}</strong></div>
      <div><span>Temps</span><strong>${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}</strong></div>
      <div><span>Secrets</span><strong>${g.secrets.size} / ${COMBOS.length}</strong></div>
      ${finished ? `<p class="hint" style="grid-column:1/-1">Dont ${bonus} points de bonus pour le temps restant.</p>` : ''}`;
    $('mz-reward').textContent = 'Envoi du score…';
    $('mz-end').classList.remove('hidden');
    $('mz-again').focus();
    try {
      const r = await API.post('/api/maze/score', {
        name: g.name,
        score: g.score,
        timeMs: Math.round(g.elapsed * 1000),
        doors: g.doorCount,
        finished,
      });
      const rank = r.rank
        ? ` Vous êtes ${r.rank}${r.rank === 1 ? 'er' : 'e'} au classement${r.local ? ' de cet appareil' : ''}.`
        : '';
      $('mz-reward').innerHTML = r.local
        ? `Score enregistré sur cet appareil.${rank} <span class="hint">Le serveur ne gère pas encore le labyrinthe : pas de jetons pour l'instant.</span>`
        : r.tokensEarned > 0
          ? `${App.icon('sparkle')} +${r.tokensEarned} jetons gagnés (jeu fictif).${rank}`
          : 'Pas de jetons cette fois : il faut au moins 25 points.' + rank;
      if (r.balance != null) App.setTokens(r.balance);
      loadBoard(currentBoard);
    } catch (e) {
      $('mz-reward').textContent = 'Score non enregistré : ' + e.message;
    }
  }

  let currentBoard = 'score';
  async function loadBoard(board) {
    currentBoard = board;
    document
      .querySelectorAll('[data-board]')
      .forEach((b) => b.setAttribute('aria-selected', String(b.dataset.board === board)));
    let list = [];
    try {
      list = await API.get('/api/maze/leaderboard?board=' + board);
    } catch (_) {
      /* vide */
    }
    const val = (x) =>
      board === 'time'
        ? `${(x.timeMs / 1000).toFixed(1)} s`
        : board === 'doors'
          ? `${x.doors} portes`
          : `${x.score} pts`;
    $('mz-board').innerHTML =
      list
        .map((x) => `<li><span>${App.esc(x.name)}</span><strong>${val(x)}</strong></li>`)
        .join('') || '<li class="hint">Personne pour l\'instant : soyez le premier !</li>';
  }
  document
    .querySelectorAll('[data-board]')
    .forEach((b) => b.addEventListener('click', () => loadBoard(b.dataset.board)));

  /* ---------- Entrées ---------- */
  function start(e) {
    if (e) e.preventDefault();
    const name = $('mz-name').value.trim() || user.username;
    $('mz-name').value = name;
    $('mz-name').blur();
    heldDirs.length = 0;
    $('mz-start').classList.add('hidden');
    $('mz-end').classList.add('hidden');
    newGame(name);
    hud();
    draw();
    canvas.focus({ preventScroll: true });
  }
  $('mz-name').value = user.username;
  $('mz-form').addEventListener('submit', start);
  $('mz-again').addEventListener('click', () => start());
  canvas.addEventListener('pointerdown', () => canvas.focus({ preventScroll: true }));

  window.addEventListener(
    'keydown',
    (e) => {
      if (!g || g.state !== 'playing') return;
      const t = e.target;
      if (t && t.matches && t.matches('input, textarea, select') && t.offsetParent !== null) return;
      const dir = dirFromEvent(e);
      if (dir) {
        e.preventDefault();
        if (!e.repeat) {
          const idx = heldDirs.indexOf(dir);
          if (idx !== -1) heldDirs.splice(idx, 1);
          heldDirs.push(dir);
        } else if (!heldDirs.includes(dir)) {
          heldDirs.push(dir);
        }
        if (!e.repeat || g.held !== dir) {
          g.held = dir;
          tryMove(dir);
          g.moveCd = 0.22;
        }
      } else if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        shoot();
      } else if (e.key && e.key.toLowerCase() === 'm') toggleMute();
    },
    true,
  );
  window.addEventListener(
    'keyup',
    (e) => {
      if (!g) return;
      const dir = dirFromEvent(e);
      if (!dir) return;
      const idx = heldDirs.indexOf(dir);
      if (idx !== -1) heldDirs.splice(idx, 1);
      g.held = heldDirs[heldDirs.length - 1] || null;
    },
    true,
  );
  window.addEventListener('blur', () => {
    heldDirs.length = 0;
    if (g) g.held = null;
  });
  // Commandes tactiles
  document.querySelectorAll('.mz-pad [data-d]').forEach((b) => {
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (!g) return;
      g.held = b.dataset.d;
      tryMove(b.dataset.d);
      g.moveCd = 0.22;
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((t) =>
      b.addEventListener(t, () => {
        if (g) g.held = null;
      }),
    );
  });
  document.querySelector('.mz-pad [data-fire]').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (g) shoot();
  });

  function toggleMute() {
    muted = !muted;
    $('mz-mute').textContent = 'Son : ' + (muted ? 'coupé' : 'activé');
  }
  $('mz-mute').addEventListener('click', toggleMute);

  // Aperçu derrière l'écran de départ
  newGame(user.username);
  g.state = 'idle';
  hud();
  draw();
  loadBoard('score');
  requestAnimationFrame((t) => {
    last = t;
    loop(t);
  });
});
