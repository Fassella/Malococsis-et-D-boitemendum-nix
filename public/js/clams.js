/* La pyramide des palourdes (GET /api/clams, POST /api/clams/start | pick | cashout).
   Pyramide 5 -> 4 -> 3 -> 2 -> 1 palourde dorée (1 chance sur 2 de faire x20). */
App.ready.then(async () => {
  const $ = (id) => document.getElementById(id);
  const pyramid = $('clams-pyramid');
  if (!pyramid || !App.requireAuth()) return;
  const Kit = window.CasinoKit;
  const Sfx = window.CasinoSfx;
  const stake = Kit.stakeBar('clams');
  const goBtn = $('clams-go');
  const cashBtn = $('clams-cash');
  const result = $('clams-result');

  let rules = {
    levels: [
      { level: 1, clams: 5, bombs: 1, winChance: 4 / 5, multiplier: 1.2 },
      { level: 2, clams: 4, bombs: 1, winChance: 3 / 4, multiplier: 1.6 },
      { level: 3, clams: 3, bombs: 1, winChance: 2 / 3, multiplier: 2.4 },
      { level: 4, clams: 2, bombs: 1, winChance: 1 / 2, multiplier: 4.8 },
      { level: 5, clams: 1, bombs: 1, winChance: 1 / 2, multiplier: 20, coinFlip: true },
    ],
    round: null,
  };
  try {
    rules = { ...rules, ...(await API.get('/api/clams')) };
  } catch (_) {
    /* valeurs par défaut */
  }

  /* ---------- Dessins SVG des palourdes ---------- */
  function clamSvg(state, golden) {
    const shell = golden ? '#EAC531' : '#e8c4b0';
    const rim = golden ? '#8f6b00' : '#152751';
    const ridge = golden ? '#fff3b0' : '#b88b76';
    if (state === 'closed') {
      return `<svg class="clam-svg" viewBox="0 0 64 56" aria-hidden="true">
        <path d="M8 38C8 18 19 8 32 8s24 10 24 30c0 6-10 10-24 10S8 44 8 38z" fill="${shell}" stroke="${rim}" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M32 10v34M21 13l7 31M43 13l-7 31M13 21l11 23M51 21L40 44" stroke="${ridge}" stroke-width="2" stroke-linecap="round"/>
        <ellipse cx="32" cy="46" rx="10" ry="3.5" fill="${rim}" opacity=".25"/>
      </svg>`;
    }
    if (state === 'pearl') {
      return `<svg class="clam-svg" viewBox="0 0 64 56" aria-hidden="true">
        <path d="M10 25C10 11 20 5 32 5s22 6 22 20H10z" fill="${shell}" stroke="${rim}" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M8 36c0 8 11 13 24 13s24-5 24-13H8z" fill="${shell}" stroke="${rim}" stroke-width="2.4" stroke-linejoin="round"/>
        <ellipse cx="32" cy="31" rx="22" ry="6" fill="#0d1a3a" opacity=".75"/>
        <circle cx="32" cy="29" r="9.5" fill="#fffdf2" stroke="${golden ? '#EAC531' : '#93c5fd'}" stroke-width="2.5"/>
        <circle cx="29" cy="26" r="2.6" fill="#ffffff"/>
      </svg>`;
    }
    // Bombe / mine marine (explosée ou révélée)
    return `<svg class="clam-svg" viewBox="0 0 64 56" aria-hidden="true">
      <path d="M10 25C10 11 20 5 32 5s22 6 22 20H10z" fill="${shell}" stroke="${rim}" stroke-width="2.4" stroke-linejoin="round" opacity=".7"/>
      <path d="M8 36c0 8 11 13 24 13s24-5 24-13H8z" fill="${shell}" stroke="${rim}" stroke-width="2.4" stroke-linejoin="round"/>
      <ellipse cx="32" cy="31" rx="22" ry="6" fill="#0d1a3a" opacity=".85"/>
      <circle cx="32" cy="29" r="8.5" fill="#2b3347" stroke="#ff5c5c" stroke-width="2.2"/>
      <path d="M32 16v4M32 38v4M19 29h4M41 29h4M23 20l3 3M38 35l3 3M41 20l-3 3M26 35l-3 3" stroke="#ff7a59" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="29" cy="26" r="2" fill="#ffd84d"/>
    </svg>`;
  }

  let round = null;
  let lastHistory = [];
  let busy = false;

  function render() {
    const activeLevel = round ? round.level + 1 : 0;
    const byLevel = new Map((lastHistory || []).map((h) => [h.level, h]));
    const rows = [...rules.levels].reverse(); // du sommet (5 -> 1 palourde) à la base (1 -> 5 palourdes)

    pyramid.innerHTML = rows
      .map((cfg) => {
        const hist = byLevel.get(cfg.level);
        const isActive = Boolean(round) && activeLevel === cfg.level;
        const isDone = Boolean(hist) && !hist.bombs.includes(hist.picked);
        const isBoom = Boolean(hist) && hist.bombs.includes(hist.picked);
        const odds = cfg.coinFlip ? '1/2' : `${cfg.clams - cfg.bombs}/${cfg.clams}`;
        const rowCls = [
          'clams-row',
          cfg.coinFlip ? 'is-summit' : '',
          isActive ? 'is-active' : '',
          isDone ? 'is-done' : '',
          isBoom ? 'is-boom' : '',
        ]
          .filter(Boolean)
          .join(' ');

        const cells = Array.from({ length: cfg.clams }, (_, idx) => {
          let state = 'closed';
          let extraCls = cfg.coinFlip ? ' is-golden' : '';
          if (hist) {
            if (hist.bombs.includes(idx)) {
              state = 'bomb';
              extraCls += hist.picked === idx ? ' is-boom' : ' is-bomb-reveal';
            } else if (hist.picked === idx) {
              state = 'pearl';
              extraCls += ' is-pearl';
            }
          }
          return `<button
            type="button"
            class="clam-btn${extraCls}"
            data-level="${cfg.level}"
            data-idx="${idx}"
            ${isActive && !busy ? '' : 'disabled'}
            aria-label="Étage ${cfg.level}, palourde ${idx + 1} (${Kit.mult(cfg.multiplier)})"
          >${clamSvg(state, cfg.coinFlip)}</button>`;
        }).join('');

        return `<div class="${rowCls}" data-level="${cfg.level}">
          <span class="clams-mult">${Kit.mult(cfg.multiplier)}</span>
          <div class="clams-cells">${cells}</div>
          <span class="clams-odds" title="${odds} chance${cfg.clams - cfg.bombs > 1 ? 's' : ''} de passer">${odds}</span>
        </div>`;
      })
      .join('');
  }

  function syncButtons() {
    goBtn.disabled = busy || Boolean(round);
    goBtn.textContent = round ? `Étage ${round.level + 1} / ${rules.levels.length}` : 'Lancer';
    cashBtn.disabled = busy || !round || round.level < 1;
    cashBtn.textContent = round && round.level ? `Encaisser ${round.cashout}` : 'Encaisser';
    stake.lock(Boolean(round));
  }

  async function startGame() {
    busy = true;
    lastHistory = [];
    round = null;
    render();
    syncButtons();
    try {
      const res = await API.post('/api/clams/start', { bet: stake.get() });
      Sfx?.bet();
      Kit.applyBalance(res);
      round = res;
      lastHistory = res.history || [];
      Kit.say(result, `Choisissez une palourde sur l'étage 1 (5 palourdes, 1 bombe).`);
    } catch (err) {
      Kit.say(result, App.esc(err.message));
    }
    busy = false;
    render();
    syncButtons();
  }

  async function pickClam(index) {
    if (!round || busy) return;
    busy = true;
    render();
    syncButtons();
    try {
      const res = await API.post('/api/clams/pick', { index });
      lastHistory = res.history || lastHistory;
      if (res.status === 'playing') {
        round = res;
        Sfx?.clamOpen(res.level);
        const msg =
          res.level === rules.levels.length - 1
            ? `${App.icon('sparkle')} Étage ${res.level} réussi (${Kit.mult(res.multiplier)}) ! Sommet doré à ${Kit.mult(res.nextMultiplier)} (1 chance sur 2) ou encaissez ${res.cashout} jetons.`
            : `${App.icon('sparkle')} Perle trouvée (${Kit.mult(res.multiplier)}) ! Montez à l'étage ${res.level + 1} (${Kit.mult(res.nextMultiplier)}) ou encaissez ${res.cashout} jetons.`;
        Kit.say(result, msg);
      } else if (res.status === 'boom') {
        round = null;
        Sfx?.boom();
        Kit.say(
          result,
          `Boum ! Une bombe était cachée à l'étage ${res.hitLevel}. Mise de ${res.bet} jetons perdue.`,
        );
        Kit.finish(res);
      } else {
        // Sommet x20 remporté !
        round = null;
        Sfx?.clamOpen(5);
        Sfx?.win(res.multiplier);
        Kit.say(
          result,
          `${App.icon('sparkle')} Sommet conquis à ${Kit.mult(res.multiplier)} : +${res.win} jetons${Kit.rankNote(res)} !`,
          true,
        );
        Kit.banner($('panel-clams'), {
          mult: res.multiplier,
          tag: 'Palourde dorée ×20 !',
          win: res.win,
        });
        Kit.finish(res);
      }
    } catch (err) {
      Kit.say(result, App.esc(err.message));
      if (err.status === 404) round = null;
    }
    busy = false;
    render();
    syncButtons();
  }

  async function cashoutGame() {
    if (!round || round.level < 1 || busy) return;
    busy = true;
    syncButtons();
    try {
      const res = await API.post('/api/clams/cashout');
      lastHistory = res.history || lastHistory;
      round = null;
      Sfx?.cashout();
      if (res.win > res.bet) Sfx?.win(res.multiplier);
      Kit.say(
        result,
        `${App.icon('sparkle')} Encaissé à l'étage ${res.level} (${Kit.mult(res.multiplier)}) : ${res.win} jetons${Kit.rankNote(res)}.`,
        res.win > res.bet,
      );
      if (res.win > res.bet) {
        Kit.banner($('panel-clams'), {
          mult: res.multiplier,
          tag: 'Encaissé !',
          win: res.win,
        });
      }
      Kit.finish(res);
    } catch (err) {
      Kit.say(result, App.esc(err.message));
      if (err.status === 404) round = null;
    }
    busy = false;
    render();
    syncButtons();
  }

  pyramid.addEventListener('click', (e) => {
    const btn = e.target.closest('.clam-btn');
    if (!btn || btn.disabled) return;
    pickClam(Number(btn.dataset.idx));
  });
  goBtn.addEventListener('click', startGame);
  cashBtn.addEventListener('click', cashoutGame);

  if (rules.round) {
    round = rules.round;
    lastHistory = round.history || [];
    Kit.say(
      result,
      round.level
        ? `Partie reprise à l'étage ${round.level + 1} (${Kit.mult(round.multiplier)} en poche).`
        : `Partie reprise : choisissez une palourde sur l'étage 1.`,
    );
  }
  render();
  syncButtons();
});
