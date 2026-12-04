/* Garde-fou de jeu responsable (défi casino : une mécanique d'IA).
   Un petit modèle de score (régression logistique) lit les dernières parties de tous les jeux
   du casino et estime le risque que le joueur « s'emballe ». Au-dessus d'un seuil, une bulle
   discrète apparaît dans un coin avec la raison principale : on peut l'ignorer ou la fermer,
   rien n'est bloqué. Tout reste dans le navigateur (sessionStorage) : rien n'est envoyé au serveur. */
(() => {
  const WINDOW_MS = 15 * 60 * 1000; // on ne regarde que le quart d'heure écoulé
  const KEY = 'casino-coach';

  // Poids du modèle : chaque indicateur est ramené entre 0 et 1, le biais garde le score bas
  // pour un joueur tranquille. shortcut: poids fixés à la main d'après les signaux connus du jeu
  // problématique (relancer après une perte, jouer vite, miser une grosse part du solde) ;
  // les entraîner sur de vraies parties si on en collecte un jour (avec consentement).
  const BIAS = -4;
  const WEIGHTS = { chase: 3.2, speed: 1.6, allIn: 2.4, drawdown: 2.2, streak: 1.4 };
  const THRESHOLD = 0.6;
  const COOLDOWN_MS = 3 * 60 * 1000;

  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const sigmoid = (z) => 1 / (1 + Math.exp(-z));

  /**
   * Indicateurs calculés sur les parties récentes [{ at, bet, win, balance }] (balance = solde après la partie).
   * Renvoie des valeurs entre 0 et 1 et quelques chiffres pour expliquer le message.
   */
  function features(plays) {
    const n = plays.length;
    if (n < 4) return null; // trop peu de parties pour juger
    let chases = 0;
    let afterLoss = 0;
    let streak = 0;
    let worstStreak = 0;
    let allIn = 0;
    let peak = 0;
    plays.forEach((p, i) => {
      const before = p.balance - p.win + p.bet;
      peak = Math.max(peak, before);
      if (p.bet >= before * 0.5) allIn++;
      const prev = plays[i - 1];
      if (prev && prev.win < prev.bet) {
        afterLoss++;
        if (p.bet >= prev.bet * 1.5) chases++;
      }
      streak = p.win < p.bet ? streak + 1 : 0;
      worstStreak = Math.max(worstStreak, streak);
    });
    const minutes = Math.max(1, (plays[n - 1].at - plays[0].at) / 60000);
    const perMinute = n / minutes;
    const last = plays[n - 1].balance;
    return {
      chase: afterLoss ? chases / afterLoss : 0,
      speed: clamp01((perMinute - 4) / 16), // au-delà de 4 parties par minute, ça commence à compter
      allIn: allIn / n,
      drawdown: peak ? clamp01((peak - last) / peak) : 0,
      streak: clamp01((worstStreak - 3) / 7),
      stats: { chases, perMinute: Math.round(perMinute), lost: Math.max(0, peak - last), worstStreak },
    };
  }

  /** Score de risque entre 0 et 1, et l'indicateur qui pèse le plus. */
  function score(f) {
    let z = BIAS;
    let top = null;
    let topValue = 0;
    for (const [name, w] of Object.entries(WEIGHTS)) {
      const part = w * f[name];
      z += part;
      if (part > topValue) {
        topValue = part;
        top = name;
      }
    }
    return { risk: sigmoid(z), top };
  }

  const MESSAGES = {
    chase: (s) => `Tu as relancé plus fort après une perte ${s.chases} fois. Courir après la vague, c'est souvent boire la tasse.`,
    speed: (s) => `${s.perMinute} parties par minute : la houle s'accélère. Une petite pause ?`,
    allIn: () => 'Tu mises une grosse part de ton solde à chaque coup. Même les meilleurs surfeurs gardent de la marge.',
    drawdown: (s) => `${s.lost} jetons partis depuis ton meilleur solde. C'est peut-être le moment de sortir de l'eau.`,
    streak: (s) => `${s.worstStreak} pertes d'affilée. La série passera, inutile de forcer.`,
  };

  // Exporté pour les tests (Node) ; dans le navigateur, on branche la bulle.
  if (typeof window === 'undefined' && typeof module !== 'undefined') {
    module.exports = { features, score, THRESHOLD };
    return;
  }

  /* ---------- Bulle dans le coin de l'écran ---------- */
  function load() {
    try {
      return JSON.parse(sessionStorage.getItem(KEY)) || { plays: [], shownAt: 0, shownRisk: 0 };
    } catch (_) {
      return { plays: [], shownAt: 0, shownRisk: 0 };
    }
  }
  const save = (state) => sessionStorage.setItem(KEY, JSON.stringify(state));

  let bubble = null;
  function show(text) {
    if (!bubble) {
      bubble = document.createElement('aside');
      bubble.className = 'coach-bubble';
      bubble.setAttribute('role', 'status');
      bubble.innerHTML = `
        <p class="coach-title">Le coach de la vague</p>
        <p class="coach-text"></p>
        <p class="coach-links">
          <a href="session-new.html">Déclarer une session</a> · <a href="labyrinthe.html">Le labyrinthe</a>
        </p>
        <button type="button" class="coach-close" aria-label="Fermer le conseil">×</button>`;
      bubble.querySelector('.coach-close').addEventListener('click', () => bubble.classList.remove('is-visible'));
      document.body.append(bubble);
    }
    bubble.querySelector('.coach-text').textContent = text;
    requestAnimationFrame(() => bubble.classList.add('is-visible'));
  }

  document.addEventListener('casino:played', (e) => {
    const d = e.detail;
    if (!d || typeof d.bet !== 'number' || typeof d.balance !== 'number') return;
    const now = Date.now();
    const state = load();
    state.plays = state.plays.filter((p) => now - p.at < WINDOW_MS).slice(-80);
    state.plays.push({ at: now, bet: d.bet, win: d.win || 0, balance: d.balance });
    const f = features(state.plays);
    if (f) {
      const { risk, top } = score(f);
      // Pas plus d'une bulle toutes les 3 minutes, sauf si le risque a nettement monté depuis.
      const quiet = now - state.shownAt < COOLDOWN_MS && risk < state.shownRisk + 0.15;
      if (risk >= THRESHOLD && top && !quiet) {
        show(MESSAGES[top](f.stats));
        state.shownAt = now;
        state.shownRisk = risk;
      }
    }
    save(state);
  });
})();
