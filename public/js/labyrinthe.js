/* Le labyrinthe des portes :
   - 4 modes de jeu (Classique, Turbo, Abysses, Chaos total) aux thèmes et multiplicateurs propres.
   - Rendu Canvas 2D enrichi (murs 3D biseautés, éclairage torche, lune auréolée, traînée d'écume,
     particules, textes flottants, plancton ambiant, tremblement d'écran).
   - Moteur audio Web Audio complet avec compresseur, bruit blanc filtré et persistance muet. */
App.ready.then(async (user) => {
  if (!App.requireAuth()) return;
  const $ = (id) => document.getElementById(id);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Constantes & Modes ---------- */
  const T = 32,
    CW = 10,
    CH = 7,
    TW = CW * 2 + 1,
    TH = CH * 2 + 1;
  const MUTE_KEY = 'maze-sound-muted';
  const MODE_KEY = 'maze-mode';

  const C = {
    navy: '#152751',
    gold: '#EAC531',
    blue: '#1F47AC',
    red: '#D9553B',
    grey: '#8A94AD',
    oil: '#1b1b22',
  };
  const DOOR_COLOR = { or: C.gold, bleu: C.blue, rouge: C.red, mystere: C.grey };
  const NATURE_COLOR = { bon: 'or', neutre: 'bleu', mauvais: 'rouge' };
  const DIRS = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
  const OPP = { N: 'S', S: 'N', E: 'W', W: 'E' };
  const FACE_ANGLE = { E: 0, S: Math.PI / 2, W: Math.PI, N: -Math.PI / 2 };

  const MODES = {
    classique: {
      id: 'classique',
      label: 'Classique',
      badge: '×1',
      duration: 150,
      phase: 25,
      doors: 18,
      bots: 3,
      radius: 4,
      wallResets: true,
      scoreMult: 1,
      botTick: 0.45,
      startAcc: [],
      startWeapon: null,
      theme: {
        bg: '#071026',
        wall: '#162b5c',
        wallTop: '#24407d',
        wallEdge: '#0b1736',
        floorA: '#eef3fc',
        floorB: '#e3ecfa',
        grid: 'rgba(21,39,81,0.06)',
        glow: 'rgba(234,197,49,0.28)',
        accent: '#EAC531',
        fogTint: 'rgba(7,16,38,0.88)',
      },
    },
    chrono: {
      id: 'chrono',
      label: 'Turbo',
      badge: '×1,5',
      duration: 75,
      phase: 15,
      doors: 20,
      bots: 3,
      radius: 5,
      wallResets: false,
      scoreMult: 1.5,
      botTick: 0.42,
      startAcc: ['palmes'],
      startWeapon: null,
      theme: {
        bg: '#061c26',
        wall: '#0f4c5c',
        wallTop: '#197082',
        wallEdge: '#082d38',
        floorA: '#eefaf9',
        floorB: '#def4f2',
        grid: 'rgba(15,76,92,0.08)',
        glow: 'rgba(46,196,182,0.3)',
        accent: '#2ec4b6',
        fogTint: 'rgba(6,28,38,0.84)',
      },
    },
    nocturne: {
      id: 'nocturne',
      label: 'Abysses',
      badge: '×1,8',
      duration: 135,
      phase: 20,
      doors: 22,
      bots: 5,
      radius: 2.6,
      wallResets: false,
      scoreMult: 1.8,
      botTick: 0.36,
      startAcc: [],
      startWeapon: null,
      theme: {
        bg: '#050816',
        wall: '#18183b',
        wallTop: '#2c2c66',
        wallEdge: '#0a0a21',
        floorA: '#dce6ff',
        floorB: '#cddbff',
        grid: 'rgba(44,44,102,0.1)',
        glow: 'rgba(96,165,250,0.34)',
        accent: '#60a5fa',
        fogTint: 'rgba(5,8,22,0.95)',
      },
    },
    chaos: {
      id: 'chaos',
      label: 'Chaos total',
      badge: '×2',
      duration: 110,
      phase: 10,
      doors: 26,
      bots: 5,
      radius: 4.5,
      wallResets: true,
      scoreMult: 2,
      botTick: 0.34,
      startAcc: [],
      startWeapon: { mode: 'percant', t: 25 },
      theme: {
        bg: '#180812',
        wall: '#4a1728',
        wallTop: '#73243d',
        wallEdge: '#290b15',
        floorA: '#fdf1ee',
        floorB: '#f9e3dc',
        grid: 'rgba(74,23,40,0.08)',
        glow: 'rgba(255,122,89,0.34)',
        accent: '#ff7a59',
        fogTint: 'rgba(24,8,18,0.88)',
      },
    },
  };

  let selectedMode = 'classique';
  try {
    const savedMode = localStorage.getItem(MODE_KEY);
    if (savedMode && MODES[savedMode]) selectedMode = savedMode;
  } catch (_) {
    /* stockage indisponible */
  }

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

  /* ---------- Moteur sonore Web Audio ---------- */
  let actx = null;
  let master = null;
  let noiseBuf = null;
  let muted = false;
  try {
    muted = localStorage.getItem(MUTE_KEY) === '1';
  } catch (_) {
    muted = false;
  }

  function ensureAudio() {
    if (muted) return null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!actx) {
        actx = new AC();
        const comp = actx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 6;
        comp.attack.value = 0.003;
        comp.release.value = 0.14;
        master = actx.createGain();
        master.gain.value = 0.42;
        comp.connect(master);
        master.connect(actx.destination);
      }
      if (actx.state === 'suspended') actx.resume().catch(() => {});
      return actx;
    } catch (_) {
      return null;
    }
  }

  function unlockAudio() {
    if (!muted) ensureAudio();
  }
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio, { passive: true });

  function getNoise(c) {
    if (noiseBuf && noiseBuf.sampleRate === c.sampleRate) return noiseBuf;
    const len = c.sampleRate;
    const buf = c.createBuffer(1, len, c.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    noiseBuf = buf;
    return buf;
  }

  function tone(freq, dur = 0.12, type = 'triangle', vol = 0.14, slideTo = null, delay = 0) {
    const c = ensureAudio();
    if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const gn = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(30, freq), t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
    gn.gain.setValueAtTime(0.0001, t);
    gn.gain.linearRampToValueAtTime(vol, t + Math.min(0.01, dur * 0.25));
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(gn).connect(master || c.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise({ dur = 0.1, filter = 'bandpass', freq = 1000, freqEnd = null, q = 1.2, vol = 0.14, delay = 0 } = {}) {
    const c = ensureAudio();
    if (!c) return;
    const t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = getNoise(c);
    const flt = c.createBiquadFilter();
    flt.type = filter;
    flt.Q.value = q;
    flt.frequency.setValueAtTime(freq, t);
    if (freqEnd) flt.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t + dur);
    const gn = c.createGain();
    gn.gain.setValueAtTime(0.0001, t);
    gn.gain.linearRampToValueAtTime(vol, t + Math.min(0.01, dur * 0.25));
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt).connect(gn).connect(master || c.destination);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  const SFX = {
    click: () => tone(920, 0.045, 'triangle', 0.11, 1280),
    start: () => [392, 523.25, 659.25].forEach((f, i) => tone(f, 0.14, 'triangle', 0.14, null, i * 0.065)),
    step: (fast = false) => {
      tone(fast ? 290 : 210, 0.035, 'triangle', 0.055, fast ? 340 : 180);
      noise({ dur: 0.025, filter: 'lowpass', freq: fast ? 1400 : 850, vol: 0.045 });
    },
    bump: () => {
      tone(120, 0.075, 'sine', 0.13, 72);
      noise({ dur: 0.04, filter: 'lowpass', freq: 420, vol: 0.08 });
    },
    door: (nature) => {
      if (nature === 'bon') {
        tone(587.33, 0.1, 'triangle', 0.14, 784);
        tone(880, 0.14, 'sine', 0.12, null, 0.06);
      } else if (nature === 'mauvais') {
        tone(220, 0.14, 'sawtooth', 0.1, 145);
        tone(165, 0.18, 'triangle', 0.11, 110, 0.07);
      } else {
        tone(440, 0.11, 'triangle', 0.12, 520);
      }
    },
    pickup: () => [659.25, 880, 1174.66].forEach((f, i) => tone(f, 0.11, 'sine', 0.12, null, i * 0.05)),
    shield: () => {
      tone(440, 0.08, 'sine', 0.14, 660);
      tone(880, 0.15, 'triangle', 0.12, 1320, 0.05);
    },
    teleport: () => {
      tone(320, 0.18, 'sine', 0.14, 1280);
      noise({ dur: 0.18, filter: 'bandpass', freq: 600, freqEnd: 2400, q: 2, vol: 0.12 });
    },
    shot: (mode = 'normal') => {
      if (mode === 'percant') {
        tone(1180, 0.09, 'sawtooth', 0.1, 420);
        tone(1760, 0.06, 'sine', 0.08, 900);
      } else if (mode === 'rebond') {
        tone(760, 0.09, 'triangle', 0.12, 1120);
      } else {
        tone(880, 0.07, 'square', 0.085, 340);
      }
    },
    empty: () => tone(260, 0.04, 'square', 0.06, 180),
    bounce: () => tone(620, 0.06, 'sine', 0.09, 980),
    breakWall: () => {
      noise({ dur: 0.24, filter: 'bandpass', freq: 950, freqEnd: 180, q: 1, vol: 0.24 });
      tone(150, 0.2, 'sawtooth', 0.15, 52);
    },
    thud: () => {
      tone(95, 0.22, 'sine', 0.22, 42);
      noise({ dur: 0.16, filter: 'lowpass', freq: 520, freqEnd: 120, vol: 0.18 });
    },
    botShot: () => tone(340, 0.08, 'sawtooth', 0.06, 170),
    hurt: () => {
      tone(190, 0.28, 'sawtooth', 0.15, 65);
      noise({ dur: 0.2, filter: 'lowpass', freq: 900, freqEnd: 220, vol: 0.18 });
    },
    hit: () => {
      tone(523.25, 0.09, 'triangle', 0.15, 880);
      noise({ dur: 0.09, filter: 'bandpass', freq: 1600, freqEnd: 700, vol: 0.12 });
    },
    phase: () => {
      tone(329.63, 0.14, 'triangle', 0.13);
      tone(493.88, 0.22, 'triangle', 0.14, null, 0.11);
    },
    secret: () => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.16, 'triangle', 0.15, null, i * 0.075)),
    tick: () => tone(1040, 0.04, 'sine', 0.08),
    win: () => {
      [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) =>
        tone(f, 0.24, 'triangle', 0.16, null, i * 0.075),
      );
    },
    lose: () => {
      [311.13, 261.63, 207.65].forEach((f, i) => tone(f, 0.22, 'sawtooth', 0.11, null, i * 0.12));
    },
    horn: () => tone(95, 0.75, 'sawtooth', 0.16, 62),
    seal: () => [700, 900, 600, 1100].forEach((f, i) => tone(f, 0.09, 'triangle', 0.12, null, i * 0.07)),
  };

  /* ---------- Particules, textes flottants & plancton ---------- */
  const ambient = Array.from({ length: 28 }, () => ({
    x: Math.random() * TW * T,
    y: Math.random() * TH * T,
    r: 0.9 + Math.random() * 1.9,
    vx: (Math.random() - 0.5) * 8,
    vy: -4 - Math.random() * 10,
    a: 0.16 + Math.random() * 0.32,
  }));

  function burst(x, y, color, count = 12, speed = 75) {
    if (!g || reduced) return;
    const room = Math.max(0, 160 - g.particles.length);
    const n = Math.min(count, room);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.35 + Math.random() * 0.85) * speed;
      const life = 0.35 + Math.random() * 0.35;
      g.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, r: 2 + Math.random() * 2.5, color });
    }
  }

  function floatText(x, y, text, color = C.gold) {
    if (!g || reduced) return;
    if (g.floats.length >= 16) g.floats.shift();
    g.floats.push({ x, y, text, color, life: 0.9, max: 0.9 });
  }

  /* ---------- Effets des portes ---------- */
  let g = null;
  const timer = (name, s) => {
    g.timers[name] = s;
  };
  const active = (name) => Boolean(g && (g.timers[name] || 0) > 0);
  function addPoints(n) {
    let val = Math.round(n * g.mode.scoreMult);
    if (active('invPoints')) val = -val;
    if (active('double')) val *= 2;
    g.score += val;
    return val;
  }
  const signed = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);

  const EFFECTS = {
    plus50: {
      nature: 'bon',
      run: () => {
        const pts = addPoints(50);
        floatText(g.p.x * T + T / 2, g.p.y * T, `${signed(pts)}`, C.gold);
        return `${signed(pts)} points.`;
      },
    },
    plus20: {
      nature: 'bon',
      run: () => {
        const pts = addPoints(20);
        floatText(g.p.x * T + T / 2, g.p.y * T, `${signed(pts)}`, '#4ade80');
        return `${signed(pts)} points.`;
      },
    },
    moins30: {
      nature: 'mauvais',
      run: () => {
        const pts = addPoints(-30);
        floatText(g.p.x * T + T / 2, g.p.y * T, `${signed(pts)}`, C.red);
        return `${signed(pts)} points.`;
      },
    },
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
        SFX.pickup();
        floatText(g.p.x * T + T / 2, g.p.y * T, '+10s', '#4ade80');
        return '+10 secondes.';
      },
    },
    timeMinus: {
      nature: 'mauvais',
      run: () => {
        g.time -= 10;
        floatText(g.p.x * T + T / 2, g.p.y * T, '−10s', C.red);
        return '−10 secondes.';
      },
    },
    pierce: {
      nature: 'bon',
      run: () => {
        g.weapon = { mode: 'percant', t: 20 };
        SFX.pickup();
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
        SFX.pickup();
        return 'Accessoire : lampe frontale, vous voyez plus loin.';
      },
    },
    suit: {
      nature: 'bon',
      run: () => {
        g.acc.add('combinaison');
        SFX.pickup();
        return 'Accessoire : combinaison, elle bloque le prochain malus.';
      },
    },
    fins: {
      nature: 'bon',
      run: () => {
        g.acc.add('palmes');
        SFX.pickup();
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
        floatText(g.p.x * T + T / 2, g.p.y * T, `${signed(n)}`, C.gold);
        return `Une corne de brume retentit… ${signed(n)} points.`;
      },
    },
    sealSong: {
      nature: 'neutre',
      run: () => {
        SFX.seal();
        timer('double', 8);
        floatText(g.p.x * T + T / 2, g.p.y * T, '×2 !', C.gold);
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
  function buildMazeLayout(doorCount = 18) {
    const m = Maze.generate(Math.floor(Math.random() * 1e9), CW, CH);
    const grid = Array.from({ length: TH }, () => Array(TW).fill(1));
    for (let cy = 0; cy < CH; cy++)
      for (let cx = 0; cx < CW; cx++) {
        const v = m.cells[cy * CW + cx];
        grid[2 * cy + 1][2 * cx + 1] = 0;
        if (!(v & 2)) grid[2 * cy + 1][2 * cx + 2] = 0;
        if (!(v & 4)) grid[2 * cy + 2][2 * cx + 1] = 0;
      }
    const cracks = new Set();
    for (let y = 1; y < TH - 1; y++)
      for (let x = 1; x < TW - 1; x++) {
        if (grid[y][x] === 1 && (x % 2 === 0) !== (y % 2 === 0) && Math.random() < 0.28) {
          grid[y][x] = 2;
          if (Math.random() < 0.7) cracks.add(key(x, y));
        }
      }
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
    cand.slice(0, doorCount).forEach(([x, y]) => {
      const seed = rand(1000);
      const color =
        Math.random() < 0.25
          ? 'mystere'
          : NATURE_COLOR[EFFECTS[EFFECT_KEYS[seed % EFFECT_KEYS.length]].nature];
      doors.set(key(x, y), { x, y, seed, color, crossed: false, usedPhase: -1 });
    });
    return { grid, cracks, doors };
  }

  function newGame(name, modeId = selectedMode) {
    const mode = MODES[modeId] || MODES.classique;
    const { grid, cracks, doors } = buildMazeLayout(mode.doors);
    g = {
      name,
      mode,
      grid,
      cracks,
      doors,
      exit: [TW - 2, TH - 2],
      p: { x: 1, y: 1, vx: 1, vy: 1, face: 'E', angle: 0, inv: 0 },
      held: null,
      moveCd: 0,
      shotCd: 0,
      score: 0,
      time: mode.duration,
      elapsed: 0,
      phase: 0,
      doorCount: 0,
      timers: {},
      weapon: mode.startWeapon ? { ...mode.startWeapon } : null,
      acc: new Set(mode.startAcc),
      seq: [],
      secrets: new Set(),
      bullets: [],
      bots: [],
      particles: [],
      floats: [],
      trail: [],
      botTick: 0,
      bulletTick: 0,
      lastTickSec: null,
      seen: new Set(),
      flash: 0,
      shake: 0,
      state: 'playing',
    };
    for (let i = 0; i < mode.bots; i++) spawnBot();
    $('mz-log').innerHTML = '';
    log(
      `Mode ${mode.label} (${mode.badge} points) — Trouvez la lune en bas à droite !`,
      'neutre',
    );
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
    burst(g.p.vx * T + T / 2, g.p.vy * T + T / 2, g.mode.theme.accent, 18, 95);
    const [x, y] = t[rand(t.length)];
    g.p.x = x;
    g.p.y = y;
    g.p.vx = x;
    g.p.vy = y;
    burst(x * T + T / 2, y * T + T / 2, '#93c5fd', 22, 110);
    SFX.teleport();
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
    if (!g) return;
    $('hud-mode').textContent = `Mode ${g.mode.label} · ${g.mode.badge}`;
    $('hud-score').innerHTML = App.seg7(Math.max(-999, Math.min(9999, g.score)), 4);
    $('hud-time').innerHTML = App.seg7(Math.max(0, Math.ceil(g.time)), 3);
    $('hud-doors').innerHTML = App.seg7(g.doorCount, 2);
    $('hud-time').classList.toggle('low', g.time <= 20);

    const phaseDur = g.mode.phase;
    const remPhase = Math.max(0, phaseDur - (g.elapsed % phaseDur));
    $('hud-phase-txt').textContent = `${Math.ceil(remPhase)} s`;
    $('hud-phase-fill').style.width = `${Math.max(0, Math.min(100, (remPhase / phaseDur) * 100))}%`;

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
    const { grid, cracks, doors } = buildMazeLayout(g.mode.doors);
    g.grid = grid;
    g.cracks = cracks;
    g.doors = doors;
    g.p.x = 1;
    g.p.y = 1;
    g.p.vx = 1;
    g.p.vy = 1;
    g.p.face = 'E';
    g.p.angle = 0;
    g.bullets = [];
    g.bots = [];
    g.trail = [];
    g.seen = new Set();
    g.seq = [];
    heldDirs.length = 0;
    g.held = null;
    g.moveCd = 0.35;
    g.flash = 0.28;
    g.shake = 0.25;
    for (let i = 0; i < g.mode.bots; i++) spawnBot();
    SFX.thud();
    burst(T * 1.5, T * 1.5, C.red, 16, 80);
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
      if (g.mode.wallResets) {
        resetMazeOnWallHit();
      } else {
        SFX.bump();
        g.shake = Math.max(g.shake, 0.12);
        burst(nx * T + T / 2, ny * T + T / 2, g.mode.theme.accent, 6, 45);
      }
      return;
    }
    if (!reduced) {
      g.trail.push({ x: g.p.x * T + T / 2, y: g.p.y * T + T / 2, life: 0.35 });
      if (g.trail.length > 14) g.trail.shift();
    }
    g.p.x = nx;
    g.p.y = ny;
    SFX.step(g.acc.has('palmes'));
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
        let nature = eff.nature;
        if (eff.nature === 'mauvais' && g.acc.has('combinaison')) {
          g.acc.delete('combinaison');
          SFX.shield();
          nature = 'bon';
          burst(g.p.x * T + T / 2, g.p.y * T + T / 2, '#60a5fa', 16, 85);
          log('La combinaison vous protège : effet annulé.', 'bon');
        } else {
          log(eff.run(), eff.nature);
          SFX.door(eff.nature);
        }
        burst(g.p.x * T + T / 2, g.p.y * T + T / 2, DOOR_COLOR[door.color], 14, 75);
        g.seq.push(door.color);
        for (const c of COMBOS) {
          if (g.seq.slice(-c.seq.length).join() === c.seq.join()) {
            g.secrets.add(c.id);
            log(c.run(), 'secret');
            SFX.secret();
            burst(g.p.x * T + T / 2, g.p.y * T + T / 2, C.gold, 28, 120);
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
      SFX.shield();
      burst(g.p.x * T + T / 2, g.p.y * T + T / 2, '#60a5fa', 14, 80);
      log(`${why}, mais la combinaison encaisse.`, 'bon');
      return;
    }
    g.score -= n;
    g.flash = 0.25;
    g.shake = 0.24;
    SFX.hurt();
    burst(g.p.x * T + T / 2, g.p.y * T + T / 2, C.red, 16, 90);
    floatText(g.p.x * T + T / 2, g.p.y * T, `−${n}`, C.red);
    log(`${why} : −${n} points.`, 'mauvais');
  }

  /* ---------- Tirs ---------- */
  function shoot() {
    if (g.state !== 'playing' || g.shotCd > 0) return;
    const mode = g.weapon && g.weapon.t > 0 ? g.weapon.mode : 'normal';
    if (mode === 'aucun') {
      SFX.empty();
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
      mode,
      range: 9,
      pierce: mode === 'percant' ? 2 : 0,
      bounce: mode === 'rebond' ? 1 : 0,
    });
    g.shotCd = 0.35;
    SFX.shot(mode);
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
          g.shake = Math.max(g.shake, 0.16);
          burst(nx * T + T / 2, ny * T + T / 2, C.gold, 20, 100);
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
          SFX.bounce();
          burst(nx * T + T / 2, ny * T + T / 2, '#c084fc', 8, 60);
          return true;
        }
        g.time -= 3;
        g.flash = 0.25;
        g.shake = Math.max(g.shake, 0.18);
        SFX.thud();
        floatText(nx * T + T / 2, ny * T + T / 2, '−3s', C.red);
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
          burst(nx * T + T / 2, ny * T + T / 2, '#4ade80', 18, 95);
          floatText(nx * T + T / 2, ny * T, `${signed(n)}`, '#4ade80');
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
    else updateParticles(dt);
    draw(now);
    requestAnimationFrame(loop);
  }

  function updateParticles(dt) {
    if (!g) return;
    const k = Math.min(1, 1 - Math.exp(-22 * dt));
    g.p.vx += (g.p.x - g.p.vx) * k;
    g.p.vy += (g.p.y - g.p.vy) * k;
    const targetAng = FACE_ANGLE[g.p.face];
    let diff = targetAng - g.p.angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    g.p.angle += diff * k;

    for (let i = g.particles.length - 1; i >= 0; i--) {
      const p = g.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
      p.life -= dt;
      if (p.life <= 0) g.particles.splice(i, 1);
    }
    for (let i = g.floats.length - 1; i >= 0; i--) {
      const f = g.floats[i];
      f.y -= 26 * dt;
      f.life -= dt;
      if (f.life <= 0) g.floats.splice(i, 1);
    }
    for (let i = g.trail.length - 1; i >= 0; i--) {
      g.trail[i].life -= dt;
      if (g.trail[i].life <= 0) g.trail.splice(i, 1);
    }
    for (const a of ambient) {
      a.x = (a.x + a.vx * dt + TW * T) % (TW * T);
      a.y = (a.y + a.vy * dt + TH * T) % (TH * T);
    }
    if (g.shake > 0) g.shake = Math.max(0, g.shake - dt);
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

    updateParticles(dt);

    const sec = Math.ceil(g.time);
    if (g.time > 0 && g.time <= 10 && sec !== g.lastTickSec) {
      g.lastTickSec = sec;
      SFX.tick();
    }

    const phase = Math.floor(g.elapsed / g.mode.phase);
    if (phase !== g.phase) {
      g.phase = phase;
      SFX.phase();
      log("Les portes ont changé d'effet !", 'secret');
    }

    g.moveCd -= dt;
    if (g.held && g.moveCd <= 0) {
      tryMove(g.held);
      g.moveCd = g.acc.has('palmes') ? 0.09 : 0.14;
    }

    g.bulletTick += dt;
    while (g.bulletTick >= 0.05) {
      g.bulletTick -= 0.05;
      stepBullets();
    }

    g.botTick += dt;
    if (g.botTick >= g.mode.botTick) {
      g.botTick = 0;
      stepBots();
    }

    const radius = active('fog') ? 2 : g.acc.has('lampe') ? Math.max(6.5, g.mode.radius + 2) : g.mode.radius;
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
        b.cd = 2.1 + Math.random() * 1.4;
        if (Math.hypot(b.x - g.p.x, b.y - g.p.y) <= radius) SFX.botShot();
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

  /* ---------- Rendu Canvas 2D ---------- */
  const canvas = $('mz-canvas'),
    ctx = canvas.getContext('2d');
  const moon = new Image();
  moon.src = 'assets/brandak/moon.webp';
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = TW * T * dpr;
  canvas.height = TH * T * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
  }

  function draw(now = performance.now()) {
    if (!g) return;
    const theme = g.mode.theme;
    const radius = active('fog')
      ? 2
      : g.acc.has('lampe')
        ? Math.max(6.5, g.mode.radius + 2)
        : g.mode.radius;
    const phaseLeft = g.mode.phase - (g.elapsed % g.mode.phase);
    const pulse = 0.5 + 0.5 * Math.sin(now / 260);

    ctx.save();
    if (g.shake > 0 && !reduced) {
      const amp = g.shake * 14;
      ctx.translate((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp);
    }

    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, TW * T, TH * T);

    // Cases visibles ou mémorisées
    for (let y = 0; y < TH; y++) {
      for (let x = 0; x < TW; x++) {
        const k = key(x, y);
        const dist = Math.hypot(x - g.p.vx, y - g.p.vy);
        const visible = dist <= radius;
        if (Math.hypot(x - g.p.x, y - g.p.y) <= radius) g.seen.add(k);
        const isExit = x === g.exit[0] && y === g.exit[1];
        if (!g.seen.has(k) && !isExit) continue;

        const X = x * T,
          Y = y * T,
          tile = g.grid[y][x];
        if (tile === 0) {
          ctx.fillStyle = (x + y) % 2 === 0 ? theme.floorA : theme.floorB;
          ctx.fillRect(X, Y, T, T);
          ctx.strokeStyle = theme.grid;
          ctx.lineWidth = 1;
          ctx.strokeRect(X + 0.5, Y + 0.5, T - 1, T - 1);

          // Ombre portée douce des murs nord/ouest
          if (y > 0 && g.grid[y - 1][x] !== 0) {
            ctx.fillStyle = 'rgba(7,16,38,0.12)';
            ctx.fillRect(X, Y, T, 5);
          }
          if (x > 0 && g.grid[y][x - 1] !== 0) {
            ctx.fillStyle = 'rgba(7,16,38,0.08)';
            ctx.fillRect(X, Y, 4, T);
          }

          const door = g.doors.get(k);
          if (door) {
            const used = door.usedPhase === g.phase;
            ctx.save();
            ctx.globalAlpha = used ? 0.35 : phaseLeft <= 3 ? 0.72 + pulse * 0.28 : 1;
            const col = DOOR_COLOR[door.color];
            if (!used) {
              ctx.fillStyle = col;
              ctx.globalAlpha *= 0.22;
              roundRect(X + 2, Y + 1, T - 4, T - 2, 9);
              ctx.fill();
              ctx.globalAlpha = phaseLeft <= 3 ? 0.75 + pulse * 0.25 : 1;
            }
            ctx.fillStyle = col;
            roundRect(X + 6, Y + 3, T - 12, T - 6, 7);
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.45)';
            ctx.lineWidth = 1.4;
            ctx.stroke();
            ctx.fillStyle = '#fff9d6';
            ctx.beginPath();
            ctx.arc(X + T - 10, Y + T / 2 + 1, 2, 0, Math.PI * 2);
            ctx.fill();
            if (door.color === 'mystere') {
              ctx.fillStyle = '#fff';
              ctx.font = '800 15px Manrope, sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('?', X + T / 2 - 1, Y + T / 2 + 1);
            }
            ctx.restore();
          }
        } else {
          // Mur 3D biseauté
          ctx.fillStyle = theme.wallEdge;
          ctx.fillRect(X, Y, T, T);
          ctx.fillStyle = theme.wall;
          roundRect(X + 1, Y + 1, T - 2, T - 3, 4);
          ctx.fill();
          ctx.fillStyle = theme.wallTop;
          roundRect(X + 3, Y + 2, T - 6, T - 10, 3);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.08)';
          ctx.fillRect(X + 4, Y + 2, T - 8, 2);

          if (tile === 2 && g.cracks.has(k)) {
            ctx.strokeStyle = `rgba(234,197,49,${0.55 + pulse * 0.35})`;
            ctx.lineWidth = 2.2;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(X + 7, Y + 5);
            ctx.lineTo(X + 15, Y + 14);
            ctx.lineTo(X + 11, Y + 21);
            ctx.lineTo(X + 21, Y + 27);
            ctx.moveTo(X + 15, Y + 14);
            ctx.lineTo(X + 25, Y + 9);
            ctx.stroke();
          }
        }

        if (isExit) {
          const ex = X + T / 2,
            ey = Y + T / 2;
          const halo = ctx.createRadialGradient(ex, ey, 3, ex, ey, T * 0.95);
          halo.addColorStop(0, `rgba(234,197,49,${0.55 + pulse * 0.25})`);
          halo.addColorStop(1, 'rgba(234,197,49,0)');
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(ex, ey, T * 0.95, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = `rgba(234,197,49,${0.4 + pulse * 0.4})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(ex, ey, 14 + pulse * 3, 0, Math.PI * 2);
          ctx.stroke();

          if (!reduced) {
            for (let s = 0; s < 3; s++) {
              const a = now / 900 + (s * Math.PI * 2) / 3;
              ctx.fillStyle = '#fff3b0';
              ctx.beginPath();
              ctx.arc(ex + Math.cos(a) * 16, ey + Math.sin(a) * 16, 1.8, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          if (moon.complete) ctx.drawImage(moon, X + 2, Y + 2, T - 4, T - 4);
        }

        if (!visible) {
          ctx.fillStyle = theme.fogTint;
          ctx.fillRect(X, Y, T, T);
        }
      }
    }

    // Halo de torche doux centré sur le joueur
    const px = g.p.vx * T + T / 2,
      py = g.p.vy * T + T / 2;
    const torch = ctx.createRadialGradient(px, py, T * 0.5, px, py, radius * T);
    torch.addColorStop(0, theme.glow);
    torch.addColorStop(0.6, 'rgba(255,255,255,0.03)');
    torch.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = torch;
    ctx.beginPath();
    ctx.arc(px, py, radius * T, 0, Math.PI * 2);
    ctx.fill();

    // Plancton / bulles ambiantes dans la zone visible
    if (!reduced) {
      for (const a of ambient) {
        if (Math.hypot(a.x - px, a.y - py) > radius * T) continue;
        ctx.fillStyle = `rgba(255,255,255,${a.a})`;
        ctx.beginPath();
        ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Traînée d'écume du joueur
    for (const tr of g.trail) {
      const k = Math.max(0, tr.life / 0.35);
      ctx.fillStyle = `rgba(255,255,255,${k * 0.35})`;
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, 4 + (1 - k) * 4, 0, Math.PI * 2);
      ctx.fill();
    }

    const vis = (o) => Math.hypot(o.x - g.p.vx, o.y - g.p.vy) <= radius;

    // Bots « nappes de pétrole »
    g.bots.forEach((b, i) => {
      if (b.dead > 0 || !vis(b)) return;
      const cx = b.x * T + T / 2,
        cy = b.y * T + T / 2;
      const wob = Math.sin(now / 190 + i * 2) * 1.5;
      ctx.fillStyle = 'rgba(139,92,246,0.22)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 2, 15, 11, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = C.oil;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 3, 12 + wob * 0.5, 9 - wob * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx - 6, cy - 3 + wob * 0.4, 6, 6, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 5, cy - 4 - wob * 0.4, 7, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      const lookX = Math.sign(g.p.x - b.x) * 1.4;
      const lookY = Math.sign(g.p.y - b.y) * 1.2;
      ctx.fillStyle = '#fde047';
      ctx.fillRect(cx - 6 + lookX, cy - 2 + lookY, 3, 3);
      ctx.fillRect(cx + 3 + lookX, cy - 2 + lookY, 3, 3);
    });

    // Tirs
    g.bullets.forEach((b) => {
      if (!vis(b)) return;
      const bx = b.x * T + T / 2,
        by = b.y * T + T / 2;
      const color =
        b.owner === 'b'
          ? '#84cc16'
          : b.mode === 'percant'
            ? '#38bdf8'
            : b.mode === 'rebond'
              ? '#c084fc'
              : C.gold;
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(bx, by, b.owner === 'p' ? 5 : 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      if (b.owner === 'p') {
        ctx.strokeStyle = C.navy;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    });

    // Joueur : la planche, interpolée et orientée
    if (!(g.p.inv > 0 && Math.floor(g.p.inv * 10) % 2)) {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(g.p.angle);
      ctx.shadowColor = active('invControls') ? C.red : theme.accent;
      ctx.shadowBlur = 10;
      ctx.fillStyle = active('invControls') ? C.red : C.gold;
      ctx.strokeStyle = C.navy;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.quadraticCurveTo(4, -8, -12, -6);
      ctx.quadraticCurveTo(-15, 0, -12, 6);
      ctx.quadraticCurveTo(4, 8, 14, 0);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-9, 0);
      ctx.lineTo(9, 0);
      ctx.stroke();
      ctx.restore();

      if (g.acc.has('combinaison')) {
        ctx.strokeStyle = 'rgba(56,189,248,.75)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, 16, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Particules & textes flottants
    for (const p of g.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.font = '800 13px Manrope, sans-serif';
    ctx.textAlign = 'center';
    for (const f of g.floats) {
      ctx.globalAlpha = Math.max(0, f.life / f.max);
      ctx.fillStyle = '#071026';
      ctx.fillText(f.text, f.x + 1, f.y + 1);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;

    if (g.flash > 0) {
      ctx.fillStyle = 'rgba(217,85,59,.2)';
      ctx.fillRect(0, 0, TW * T, TH * T);
    }
    if (active('frozen')) {
      ctx.fillStyle = 'rgba(138,148,173,.25)';
      ctx.fillRect(0, 0, TW * T, TH * T);
    }
    ctx.restore();
  }

  /* ---------- Fin de partie & classements ---------- */
  async function end(finished) {
    if (g.state !== 'playing') return;
    g.state = 'over';
    heldDirs.length = 0;
    g.held = null;
    let bonus = 0;
    if (finished) {
      bonus = Math.round(Math.ceil(g.time) * 2 * g.mode.scoreMult);
      g.score += bonus;
      SFX.win();
      burst(g.exit[0] * T + T / 2, g.exit[1] * T + T / 2, C.gold, 36, 130);
    } else {
      SFX.lose();
    }
    hud();
    $('mz-end-title').textContent = finished ? 'Sortie trouvée !' : 'Temps écoulé…';
    $('mz-end-mode').textContent = `Mode ${g.mode.label} · ${g.mode.badge}`;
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
        score: Math.max(-999, Math.min(2000, Math.round(g.score))),
        timeMs: Math.max(0, Math.min(160000, Math.round(g.elapsed * 1000))),
        doors: Math.max(0, Math.min(40, g.doorCount)),
        finished,
      });
      const rank = r.rank
        ? ` Vous êtes ${r.rank}${r.rank === 1 ? 'er' : 'e'} au classement${r.local ? ' de cet appareil' : ''}.`
        : '';
      $('mz-reward').innerHTML = r.local
        ? `Score enregistré sur cet appareil.${rank} <span class="hint">Le serveur ne gère pas encore le labyrinthe : pas de jetons pour l'instant.</span>`
        : r.tokensEarned > 0
          ? `${App.icon('sparkle')} +${r.tokensEarned} jetons gagnés.${rank}`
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
  document.querySelectorAll('[data-board]').forEach((b) =>
    b.addEventListener('click', () => {
      SFX.click();
      loadBoard(b.dataset.board);
    }),
  );

  /* ---------- Sélection de mode & Entrées ---------- */
  const modeBtns = [...document.querySelectorAll('.mz-mode')];
  function syncModeButtons() {
    modeBtns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === selectedMode)));
  }
  modeBtns.forEach((btn) =>
    btn.addEventListener('click', () => {
      const m = btn.dataset.mode;
      if (!MODES[m]) return;
      selectedMode = m;
      try {
        localStorage.setItem(MODE_KEY, m);
      } catch (_) {
        /* stockage indisponible */
      }
      syncModeButtons();
      SFX.click();
      newGame($('mz-name').value.trim() || user.username, selectedMode);
      g.state = 'idle';
      hud();
      draw();
    }),
  );

  function openModePicker() {
    SFX.click();
    heldDirs.length = 0;
    $('mz-end').classList.add('hidden');
    $('mz-start').classList.remove('hidden');
    newGame($('mz-name').value.trim() || user.username, selectedMode);
    g.state = 'idle';
    hud();
    draw();
  }
  $('mz-modes').addEventListener('click', openModePicker);
  $('mz-change-mode').addEventListener('click', openModePicker);

  function start(e) {
    if (e) e.preventDefault();
    const name = $('mz-name').value.trim() || user.username;
    $('mz-name').value = name;
    $('mz-name').blur();
    heldDirs.length = 0;
    $('mz-start').classList.add('hidden');
    $('mz-end').classList.add('hidden');
    newGame(name, selectedMode);
    SFX.start();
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

  function syncMuteBtn() {
    $('mz-mute').textContent = 'Son : ' + (muted ? 'coupé' : 'activé');
  }
  function toggleMute() {
    muted = !muted;
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch (_) {
      /* stockage indisponible */
    }
    syncMuteBtn();
    if (!muted) SFX.click();
  }
  syncMuteBtn();
  $('mz-mute').addEventListener('click', toggleMute);

  // Aperçu initial
  syncModeButtons();
  newGame(user.username, selectedMode);
  g.state = 'idle';
  hud();
  draw();
  loadBoard('score');
  requestAnimationFrame((t) => {
    last = t;
    loop(t);
  });
});
