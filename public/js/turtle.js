/* La traversée de la tortue (GET /api/crossing, POST /api/crossing/start | step | cashout).
   Le serveur tire chaque couloir ; ce fichier déplace la tortue et lance les jet-skis.
   Jeu fictif : les jetons n'ont aucune valeur. */
App.ready.then(async () => {
  const $ = (id) => document.getElementById(id);
  const track = $('turtle-track');
  if (!track || !App.requireAuth()) return;
  const Kit = window.CasinoKit;
  const Sfx = window.CasinoSfx;
  const stake = Kit.stakeBar('turtle');
  const goBtn = $('turtle-go');
  const cashBtn = $('turtle-cash');
  const result = $('turtle-result');

  let rules = { lanes: 10, multipliers: [1.28, 1.7, 2.27, 3.03, 4.04, 5.39, 7.19, 9.58, 12.78, 17.04], survivePct: 75 };
  try {
    rules = { ...rules, ...(await API.get('/api/crossing')) };
  } catch (_) {
    /* valeurs par défaut */
  }

  /* ---------- Dessins ---------- */
  const TURTLE = `<svg viewBox="0 0 48 48" aria-hidden="true">
    <ellipse cx="9" cy="14" rx="5" ry="3.5" fill="#4ade80" transform="rotate(-35 9 14)"/>
    <ellipse cx="9" cy="34" rx="5" ry="3.5" fill="#4ade80" transform="rotate(35 9 34)"/>
    <ellipse cx="33" cy="12" rx="6" ry="3.5" fill="#4ade80" transform="rotate(35 33 12)"/>
    <ellipse cx="33" cy="36" rx="6" ry="3.5" fill="#4ade80" transform="rotate(-35 33 36)"/>
    <circle cx="40" cy="24" r="5.5" fill="#4ade80"/>
    <circle cx="42" cy="22" r="1.2" fill="#0d1a3a"/>
    <ellipse cx="22" cy="24" rx="13" ry="11" fill="#1d7a46" stroke="#0d1a3a" stroke-width="2"/>
    <path d="M22 14v20M12 21l10 3 10-3M13 29l9-5 9 5" stroke="#a3e6b8" stroke-width="1.6" fill="none"/>
  </svg>`;
  const JETSKI = `<svg viewBox="0 0 28 48" aria-hidden="true">
    <path d="M14 2c6 6 9 15 9 26v12c0 3-2 6-5 6h-8c-3 0-5-3-5-6V28C5 17 8 8 14 2z" fill="#ff7a59" stroke="#0d1a3a" stroke-width="2"/>
    <rect x="9" y="24" width="10" height="12" rx="3" fill="#152751"/>
    <path d="M8 20h12" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
  </svg>`;

  // Plage de départ, couloirs, puis le large
  track.innerHTML = `
    <div class="turtle-cell is-beach"><span>Plage</span></div>
    ${rules.multipliers
      .map(
        (m, i) => `
      <div class="turtle-cell turtle-lane" data-lane="${i + 1}">
        <div class="turtle-traffic" style="--speed:${(1.1 + ((i * 7) % 5) * 0.22).toFixed(2)}s;--delay:-${((i * 0.37) % 1.3).toFixed(2)}s">${JETSKI}</div>
        <span class="turtle-mult">×${String(m >= 10 ? m.toFixed(1) : m.toFixed(2)).replace('.', ',')}</span>
      </div>`,
      )
      .join('')}
    <div class="turtle-cell is-sea"><span>Le large</span></div>
    <div class="turtle-hero" id="turtle-hero">${TURTLE}</div>`;
  const hero = $('turtle-hero');
  const lanes = [...track.querySelectorAll('.turtle-lane')];

  let shownLane = 0; // case où la tortue est dessinée, même après la fin de la partie
  function place(lane) {
    shownLane = lane;
    const cell = lane === 0 ? track.firstElementChild : lanes[lane - 1];
    const x = cell.offsetLeft + cell.offsetWidth / 2;
    hero.style.left = `${x}px`;
    lanes.forEach((el, i) => {
      el.classList.toggle('is-passed', i < lane);
      el.classList.toggle('is-current', i === lane - 1);
      el.classList.toggle('is-next', i === lane);
    });
    // Sur téléphone, la piste glisse pour suivre la tortue (caméra). Glissement et pas de la tortue ont
    // la même durée et la même courbe (CSS) : à l'écran elle ne peut qu'avancer. Avant, un défilement
    // plus rapide que son pas donnait l'impression qu'elle reculait.
    const view = track.parentElement.clientWidth;
    const shift = Math.max(0, Math.min(x - view * 0.35, track.scrollWidth - view));
    track.style.transform = `translateX(${-shift}px)`;
  }
  // Sur téléphone, la barre d'adresse qui se replie déclenche resize : la tortue ne doit pas reculer.
  window.addEventListener('resize', () => place(shownLane));

  /* ---------- Partie ---------- */
  let round = null; // { lane, bet, ... } tant qu'une traversée est en cours
  let busy = false;

  function syncButtons() {
    goBtn.textContent = round ? 'Avancer' : 'Partir';
    goBtn.disabled = busy;
    cashBtn.disabled = busy || !round || round.lane === 0;
    cashBtn.textContent = round && round.lane ? `Encaisser ${round.cashout}` : 'Encaisser';
    stake.lock(Boolean(round));
  }

  function reset() {
    hero.classList.remove('is-hit', 'is-home');
    lanes.forEach((el) => el.classList.remove('is-crash'));
    place(0);
  }

  async function act(path, body) {
    busy = true;
    syncButtons();
    try {
      const res = await API.post(path, body);
      if (path.endsWith('/start')) Sfx?.bet();
      Kit.applyBalance(res);
      if (res.status === 'playing') {
        round = res;
        if (res.lane > 0) Sfx?.turtleStep(res.lane);
        place(res.lane);
        Kit.say(
          result,
          res.lane
            ? `Couloir ${res.lane} franchi : ${Kit.mult(res.multiplier)}. Prochain : ${Kit.mult(res.nextMultiplier)}.`
            : 'La tortue attend sur la plage. Avancez !',
        );
      } else if (res.status === 'hit') {
        round = null;
        Sfx?.turtleHit();
        const lane = lanes[res.hitLane - 1];
        place(res.hitLane);
        lane.classList.add('is-crash');
        hero.classList.add('is-hit');
        Kit.say(result, `Un jet-ski a touché la tortue au couloir ${res.hitLane}. Mise de ${res.bet} jetons perdue.`);
        Kit.finish(res);
      } else {
        // Encaissé (ou arrivé au large)
        round = null;
        Sfx?.cashout();
        if (res.win > res.bet) {
          Sfx?.win(res.lane === rules.lanes ? Math.max(15, res.multiplier) : res.multiplier);
        }
        place(res.lane);
        if (res.lane === rules.lanes) hero.classList.add('is-home');
        Kit.say(
          result,
          `${App.icon('sparkle')} ${res.lane === rules.lanes ? 'Au large ! ' : ''}Encaissé à ${Kit.mult(res.multiplier)} : ${res.win} jetons${Kit.rankNote(res)}.`,
          res.win > res.bet,
        );
        if (res.win > res.bet) {
          Kit.banner($('panel-turtle'), { mult: res.multiplier, tag: res.lane === rules.lanes ? 'Au large !' : 'Encaissé !', win: res.win });
        }
        Kit.finish(res);
      }
    } catch (err) {
      Kit.say(result, App.esc(err.message));
      if (err.status === 404) round = null;
    }
    busy = false;
    syncButtons();
  }

  goBtn.addEventListener('click', () => {
    if (round) return act('/api/crossing/step');
    reset();
    act('/api/crossing/start', { bet: stake.get() });
  });
  cashBtn.addEventListener('click', () => act('/api/crossing/cashout'));

  /* ---------- Démarrage : reprendre une traversée en cours ---------- */
  requestAnimationFrame(() => {
    if (rules.round) {
      round = rules.round;
      place(round.lane);
      Kit.say(result, 'Traversée reprise : avancer ou encaisser ?');
    } else {
      place(0);
    }
    syncButtons();
  });
  // L'onglet est peut-être caché au chargement : on replace la tortue quand il s'affiche.
  $('tab-turtle').addEventListener('click', () => requestAnimationFrame(() => place(shownLane)));
});
