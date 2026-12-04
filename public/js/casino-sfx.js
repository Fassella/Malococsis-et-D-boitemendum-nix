/* Synthétiseur de sons casino (Web Audio API, zéro dépendance et zéro fichier audio).
   Débloqué automatiquement au premier geste utilisateur, protégé contre la saturation par un compresseur. */
window.CasinoSfx = (() => {
  const MUTE_KEY = 'casino-sound-muted';
  let muted = false;
  try {
    muted = localStorage.getItem(MUTE_KEY) === '1';
  } catch (_) {
    muted = false;
  }

  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  const lastAt = new Map();

  function ensureContext() {
    if (muted) return null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!ctx) {
        ctx = new AC();
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 6;
        comp.attack.value = 0.003;
        comp.release.value = 0.15;
        master = ctx.createGain();
        master.gain.value = 0.45;
        comp.connect(master);
        master.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return ctx;
    } catch (_) {
      return null;
    }
  }

  function unlock() {
    if (!muted) ensureContext();
  }
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });

  function getNoise(c) {
    if (noiseBuffer && noiseBuffer.sampleRate === c.sampleRate) return noiseBuffer;
    const len = c.sampleRate;
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffer = buf;
    return buf;
  }

  function allow(key, minMs) {
    const now = performance.now();
    const prev = lastAt.get(key) || 0;
    if (now - prev < minMs) return false;
    lastAt.set(key, now);
    return true;
  }

  function dest() {
    return master || ctx?.destination;
  }

  function tone(freq, { dur = 0.1, type = 'sine', vol = 0.16, delay = 0, slideTo = null } = {}) {
    const c = ensureContext();
    if (!c) return;
    const t = c.currentTime + delay;
    const osc = c.createOscillator();
    const gn = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(25, freq), t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(25, slideTo), t + dur);
    gn.gain.setValueAtTime(0.0001, t);
    gn.gain.linearRampToValueAtTime(vol, t + Math.min(0.01, dur * 0.25));
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gn).connect(dest());
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function noise({ dur = 0.1, filter = 'bandpass', freq = 1200, freqEnd = null, q = 1.2, vol = 0.15, delay = 0 } = {}) {
    const c = ensureContext();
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
    gn.gain.linearRampToValueAtTime(vol, t + Math.min(0.012, dur * 0.2));
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt).connect(gn).connect(dest());
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  /* ---------- Effets casino ---------- */
  function chip(delay = 0) {
    tone(2400, { dur: 0.045, type: 'triangle', vol: 0.12, delay, slideTo: 2100 });
    tone(3650, { dur: 0.038, type: 'sine', vol: 0.09, delay });
    noise({ dur: 0.02, filter: 'highpass', freq: 2600, q: 1, vol: 0.08, delay });
  }

  function bet() {
    chip(0);
    chip(0.055);
    tone(140, { dur: 0.07, type: 'sine', vol: 0.16, delay: 0.02, slideTo: 75 });
  }

  function lever() {
    tone(190, { dur: 0.09, type: 'sawtooth', vol: 0.11, slideTo: 420 });
    noise({ dur: 0.055, filter: 'bandpass', freq: 1400, q: 1.5, vol: 0.11, delay: 0.04 });
    tone(620, { dur: 0.04, type: 'square', vol: 0.07, delay: 0.06, slideTo: 380 });
  }

  function reelTick() {
    if (!allow('reelTick', 55)) return;
    noise({ dur: 0.024, filter: 'bandpass', freq: 1800, q: 2.2, vol: 0.065 });
    tone(480, { dur: 0.022, type: 'triangle', vol: 0.04, slideTo: 320 });
  }

  function reelStop(index = 0, tease = false) {
    const base = 175 + index * 32;
    tone(base, { dur: 0.11, type: 'triangle', vol: 0.2, slideTo: 70 });
    noise({ dur: 0.04, filter: 'lowpass', freq: 950, q: 1, vol: 0.14 });
    tone(980 + index * 190, { dur: 0.06, type: 'sine', vol: 0.09, delay: 0.01 });
    if (tease) {
      tone(660, { dur: 0.22, type: 'sine', vol: 0.08, delay: 0.04, slideTo: 880 });
    }
  }

  const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];
  function peg(row = 0) {
    if (!allow('peg', 28)) return;
    const f = PENTA[Math.abs(row) % PENTA.length];
    tone(f, { dur: 0.048, type: 'sine', vol: 0.055, slideTo: f * 1.03 });
  }

  function pachinkoDrop() {
    tone(760, { dur: 0.08, type: 'sine', vol: 0.11, slideTo: 420 });
    chip(0.03);
  }

  function pachinkoLand(mult = 0) {
    if (mult >= 11) {
      win(mult);
    } else if (mult >= 2) {
      [784, 988, 1175, 1568].forEach((f, i) => tone(f, { dur: 0.14, type: 'triangle', vol: 0.13, delay: i * 0.055 }));
      chip(0.06);
      chip(0.14);
    } else if (mult >= 1) {
      tone(880, { dur: 0.09, type: 'triangle', vol: 0.11 });
      tone(1175, { dur: 0.12, type: 'sine', vol: 0.1, delay: 0.06 });
    } else {
      tone(170, { dur: 0.09, type: 'sine', vol: 0.09, slideTo: 95 });
    }
  }

  function card() {
    noise({ dur: 0.065, filter: 'bandpass', freq: 2100, freqEnd: 1100, q: 1.4, vol: 0.16 });
    tone(320, { dur: 0.035, type: 'triangle', vol: 0.07, slideTo: 180 });
  }

  function waveStart() {
    noise({ dur: 0.35, filter: 'lowpass', freq: 380, freqEnd: 1200, q: 1.2, vol: 0.14 });
    tone(220, { dur: 0.28, type: 'triangle', vol: 0.12, slideTo: 440 });
  }

  function waveTick(mult = 1) {
    if (!allow('waveTick', 500)) return;
    const f = Math.min(1200, 360 + Math.max(0, mult - 1) * 75);
    tone(f, { dur: 0.06, type: 'sine', vol: 0.05 });
  }

  function waveCrash() {
    noise({ dur: 0.45, filter: 'lowpass', freq: 1400, freqEnd: 120, q: 1.1, vol: 0.26 });
    tone(260, { dur: 0.38, type: 'sawtooth', vol: 0.14, slideTo: 55 });
  }

  function turtleStep(lane = 1) {
    const f = 330 * Math.pow(1.075, Math.max(0, lane - 1));
    noise({ dur: 0.05, filter: 'bandpass', freq: 900, freqEnd: 450, q: 1.6, vol: 0.09 });
    tone(f, { dur: 0.11, type: 'triangle', vol: 0.14, slideTo: f * 1.18 });
  }

  function turtleHit() {
    tone(420, { dur: 0.14, type: 'sawtooth', vol: 0.15, slideTo: 140 });
    tone(290, { dur: 0.24, type: 'square', vol: 0.1, delay: 0.08, slideTo: 85 });
    noise({ dur: 0.2, filter: 'lowpass', freq: 1100, freqEnd: 220, q: 1, vol: 0.18, delay: 0.05 });
  }

  function duckQuack() {
    tone(360, { dur: 0.09, type: 'sawtooth', vol: 0.09, slideTo: 290 });
    tone(340, { dur: 0.11, type: 'sawtooth', vol: 0.09, delay: 0.11, slideTo: 260 });
  }

  function duckStart() {
    tone(988, { dur: 0.12, type: 'triangle', vol: 0.14 });
    tone(1319, { dur: 0.22, type: 'triangle', vol: 0.16, delay: 0.1 });
    setTimeout(() => duckQuack(), 180);
  }

  function clamOpen(level = 1) {
    tone(280, { dur: 0.06, type: 'sine', vol: 0.12, slideTo: 520 });
    const base = 523.25 * Math.pow(1.12, Math.max(0, level - 1));
    tone(base, { dur: 0.16, type: 'triangle', vol: 0.14, delay: 0.04 });
    tone(base * 1.25, { dur: 0.2, type: 'sine', vol: 0.12, delay: 0.09 });
    if (level >= 5) {
      tone(base * 1.5, { dur: 0.28, type: 'sine', vol: 0.14, delay: 0.14 });
    }
  }

  function boom() {
    tone(160, { dur: 0.42, type: 'sawtooth', vol: 0.24, slideTo: 35 });
    tone(95, { dur: 0.48, type: 'sine', vol: 0.26, slideTo: 30 });
    noise({ dur: 0.42, filter: 'lowpass', freq: 1100, freqEnd: 90, q: 0.9, vol: 0.28 });
  }

  function cashout() {
    tone(1318.5, { dur: 0.09, type: 'triangle', vol: 0.15 });
    tone(1760, { dur: 0.22, type: 'triangle', vol: 0.17, delay: 0.075 });
    chip(0.11);
    chip(0.17);
  }

  function win(mult = 2) {
    const m = Number(mult) || 1;
    if (m >= 15) {
      [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((f, i) =>
        tone(f, { dur: 0.26, type: 'triangle', vol: 0.16, delay: i * 0.07 }),
      );
      [0.14, 0.22, 0.3, 0.38, 0.46, 0.54].forEach((d) => chip(d));
    } else if (m >= 5) {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) =>
        tone(f, { dur: 0.2, type: 'triangle', vol: 0.15, delay: i * 0.065 }),
      );
      chip(0.16);
      chip(0.25);
      chip(0.34);
    } else if (m >= 2) {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
        tone(f, { dur: 0.16, type: 'triangle', vol: 0.14, delay: i * 0.065 }),
      );
      chip(0.15);
      chip(0.23);
    } else {
      tone(587.33, { dur: 0.11, type: 'triangle', vol: 0.12 });
      tone(783.99, { dur: 0.15, type: 'triangle', vol: 0.13, delay: 0.08 });
    }
  }

  function lose() {
    tone(311.13, { dur: 0.14, type: 'triangle', vol: 0.1, slideTo: 277.18 });
    tone(246.94, { dur: 0.2, type: 'triangle', vol: 0.1, delay: 0.11, slideTo: 196 });
  }

  function coach() {
    tone(698.46, { dur: 0.08, type: 'sine', vol: 0.1, slideTo: 880 });
    tone(1046.5, { dur: 0.13, type: 'triangle', vol: 0.1, delay: 0.065 });
  }

  /* ---------- Bouton Son activé / coupé dans l'en-tête ---------- */
  const ICON_ON =
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const ICON_OFF =
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z" fill="currentColor"/><path d="M22 9l-6 6M16 9l6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

  function syncToggleBtn() {
    const btn = document.getElementById('casino-sound-toggle');
    if (!btn) return;
    btn.classList.toggle('is-muted', muted);
    btn.setAttribute('aria-pressed', String(!muted));
    btn.setAttribute('aria-label', muted ? 'Réactiver les sons du casino' : 'Couper les sons du casino');
    btn.innerHTML = `${muted ? ICON_OFF : ICON_ON}<span>${muted ? 'Son coupé' : 'Son activé'}</span>`;
  }

  function setMuted(next) {
    muted = Boolean(next);
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch (_) {
      /* stockage indisponible */
    }
    syncToggleBtn();
    if (!muted) chip();
  }

  function bindToggle() {
    const btn = document.getElementById('casino-sound-toggle');
    if (!btn) return;
    syncToggleBtn();
    btn.addEventListener('click', () => setMuted(!muted));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindToggle, { once: true });
  } else {
    bindToggle();
  }

  return {
    isMuted: () => muted,
    setMuted,
    toggle: () => setMuted(!muted),
    chip,
    bet,
    lever,
    reelTick,
    reelStop,
    peg,
    pachinkoDrop,
    pachinkoLand,
    card,
    waveStart,
    waveTick,
    waveCrash,
    turtleStep,
    turtleHit,
    duckStart,
    duckQuack,
    clamOpen,
    boom,
    cashout,
    win,
    lose,
    coach,
  };
})();
