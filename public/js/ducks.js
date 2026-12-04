/* La course des canards (GET /api/duckrace, POST /api/duckrace/race).
   Le serveur tire l'ordre d'arrivée ; ce fichier fait descendre les canards dans cet ordre.
   Jeu fictif : les jetons n'ont aucune valeur. */
App.ready.then(async () => {
  const $ = (id) => document.getElementById(id);
  const lanesEl = $('duck-lanes');
  if (!lanesEl || !App.requireAuth()) return;
  const Kit = window.CasinoKit;
  const Sfx = window.CasinoSfx;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stake = Kit.stakeBar('ducks');
  const goBtn = $('ducks-go');
  const result = $('ducks-result');

  let rules = {
    ducks: [
      { id: 0, name: 'Écume', color: '#EAC531' },
      { id: 1, name: 'Corail', color: '#ff7a59' },
      { id: 2, name: 'Lagon', color: '#2ec4b6' },
      { id: 3, name: 'Marée', color: '#1F47AC' },
      { id: 4, name: 'Galet', color: '#b9bfcd' },
      { id: 5, name: 'Algue', color: '#4ade80' },
    ],
    payout: 5.7,
  };
  try {
    rules = { ...rules, ...(await API.get('/api/duckrace')) };
  } catch (_) {
    /* valeurs par défaut */
  }
  const ducks = rules.ducks;

  const duckSVG = (color) => `<svg viewBox="0 0 48 40" aria-hidden="true">
    <path d="M6 24c0 8 8 12 18 12s18-4 18-12c0-4-3-6-6-5-2-7-8-11-14-9 1 2 1 4 0 6-6-1-14 2-16 8z" fill="${color}" stroke="#0d1a3a" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="30" cy="12" r="8" fill="${color}" stroke="#0d1a3a" stroke-width="2"/>
    <path d="M37 12l8 2-8 3z" fill="#ff7a59" stroke="#0d1a3a" stroke-width="1.5" stroke-linejoin="round"/>
    <circle cx="32" cy="10" r="1.8" fill="#0d1a3a"/>
    <path d="M14 26c4 3 10 3 14 0" stroke="#0d1a3a" stroke-width="1.6" fill="none" opacity=".5"/>
  </svg>`;

  lanesEl.innerHTML = ducks
    .map(
      (d) => `<div class="duck-lane">
        <span class="duck-lane-name">${App.esc(d.name)}</span>
        <div class="duck" data-duck="${d.id}">${duckSVG(d.color)}</div>
      </div>`,
    )
    .join('');
  const duckEls = [...lanesEl.querySelectorAll('.duck')];

  let picked = 0;
  $('duck-picks').innerHTML = ducks
    .map(
      (d) => `<button type="button" class="duck-pick" data-pick="${d.id}" aria-pressed="${d.id === picked}">
        <span class="duck-dot" style="background:${d.color}"></span>${App.esc(d.name)}
      </button>`,
    )
    .join('');
  const pickBtns = [...document.querySelectorAll('[data-pick]')];
  function pick(id) {
    picked = id;
    pickBtns.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.pick) === id)));
    duckEls.forEach((el) => el.classList.toggle('is-mine', Number(el.dataset.duck) === id));
  }
  pickBtns.forEach((b) =>
    b.addEventListener('click', () => {
      if (racing) return;
      Sfx?.chip();
      pick(Number(b.dataset.pick));
    }),
  );
  pick(0);

  /* ---------- Course ---------- */
  // Chaque canard a son heure d'arrivée (dans l'ordre tiré par le serveur) et des à-coups de courant
  // pour que la course reste indécise jusqu'au bout.
  let racing = false;
  const RACE_MS = reduced ? 900 : 5200;

  function runRace(order) {
    return new Promise((resolve) => {
      const width = lanesEl.clientWidth - duckEls[0].offsetWidth - 8;
      const plans = order.map((id, place) => ({
        el: duckEls[id],
        finish: RACE_MS + place * (reduced ? 60 : 260 + Math.random() * 120),
        wobble: Math.random() * Math.PI * 2,
        surge: 0.06 + Math.random() * 0.08,
      }));
      const end = Math.max(...plans.map((p) => p.finish));
      const t0 = performance.now();
      const quackTimers = reduced
        ? []
        : [0.25, 0.55, 0.82].map((r) => setTimeout(() => Sfx?.duckQuack(), RACE_MS * r));
      function frame(now) {
        const t = now - t0;
        for (const p of plans) {
          const k = Math.min(1, t / p.finish);
          // Avance de base + vagues de courant qui s'éteignent à l'arrivée
          const progress = k + Math.sin(k * Math.PI * 3 + p.wobble) * p.surge * (1 - k) * k;
          const bob = Math.sin(t / 160 + p.wobble) * 3;
          p.el.style.transform = `translate(${Math.max(0, progress) * width}px, ${bob}px)`;
        }
        if (t < end + 200) requestAnimationFrame(frame);
        else {
          quackTimers.forEach((tm) => clearTimeout(tm));
          resolve();
        }
      }
      requestAnimationFrame(frame);
    });
  }

  goBtn.addEventListener('click', async () => {
    if (racing) return;
    racing = true;
    goBtn.disabled = true;
    stake.lock(true);
    duckEls.forEach((el) => {
      el.style.transform = '';
      el.classList.remove('is-winner');
    });
    try {
      const res = await API.post('/api/duckrace/race', { bet: stake.get(), duck: picked });
      Sfx?.bet();
      Sfx?.duckStart();
      Kit.say(result, 'Les canards sont lâchés !');
      await runRace(res.order);
      duckEls[res.winner].classList.add('is-winner');
      const winner = ducks[res.winner].name;
      const mine = res.order.indexOf(res.duck) + 1;
      if (res.win) {
        Sfx?.win(res.win / res.bet);
        Kit.say(result, `${App.icon('sparkle')} ${App.esc(winner)} gagne ! Vous remportez ${res.win} jetons${Kit.rankNote(res)}.`, true);
        Kit.banner(lanesEl.parentElement, { mult: res.win / res.bet, tag: `${App.esc(winner)} gagne !`, win: res.win });
      } else {
        Sfx?.lose();
        Kit.say(result, `${App.esc(winner)} gagne. Votre canard finit ${mine}e : mise de ${res.bet} jetons perdue.`);
      }
      Kit.finish(res);
    } catch (err) {
      Kit.say(result, App.esc(err.message));
    }
    racing = false;
    goBtn.disabled = false;
    stake.lock(false);
  });
});
