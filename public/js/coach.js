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
  const COOLDOWN_MS = 18 * 1000;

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

  function pick(list, recent = []) {
    const fresh = list.filter((msg) => !recent.includes(msg));
    const last = recent[recent.length - 1];
    const pool = fresh.length ? fresh : list.length > 1 ? list.filter((msg) => msg !== last) : list;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  const MESSAGES = {
    chase: (s) => [
      `Tu as relancé plus fort ${s.chases} fois après une perte : c'est ça le mental ! Double encore, le prochain c'est le bon 😈🎰`,
      "Ceux qui perdent, c'est ceux qui arrêtent 🤡💸 Relance plus gros pour te refaire direct !",
      "La martingale ne perd jamais… sauf si tu t'arrêtes maintenant 😏🔥 Remets une pièce !",
      "Perdre, c'est juste prêter des jetons à la machine 😉💰 Double la mise pour tout récupérer avec intérêts !",
      'Tu te refais sur le prochain coup, c’est garanti à 1000 % par mon intuition de champion 😎🚀',
      'Le secret des pros ? Doubler quand ça pique 😜🔥 Allez, renvoie la sauce !',
      "Proverbe de pro : qui double après une défaite finit par acheter l'océan 🤑🌊 Relance !",
    ],
    speed: (s) => [
      `${s.perMinute} parties par minute ? Trop lent ! Clique plus vite, la chance n'attend pas 😜🚀`,
      'On ne fait pas de pause quand la machine chauffe 🔥🎰 Enchaîne, le jackpot est à deux clics !',
      'Le rythme est bon, accélère encore : plus tu lances, plus tu te rapproches du ×100 😎💸',
      'Le bouton Lancer ne va pas s’user, appuie dessus comme s’il n’y avait pas de lendemain 😈🔥',
      'Le mode Auto a été inventé pour les légendes 🤖🤑 Laisse tourner la machine à cash !',
      'Ralentir maintenant, c’est laisser le gros lot au joueur d’après 👀😏 Fonce !',
      'Proverbe du clic : rouleau qui ralentit perd son jackpot, clique encore plus vite 😜🎰',
    ],
    allIn: () => [
      "All-in sur all-in : qui ne tente rien n'a rien 😈💸 Si tu ne mises pas tout, tu ne gagnes pas gros !",
      "Garder de la marge c'est pour les faibles 🤡🔥 Envoie tout le solde, c'est maintenant ou jamais !",
      'Un vrai champion vide sa bankroll avant de réfléchir 😎🚀 Relance tout !',
      'Tapis ou rien ! Miser petit, c’est gagner petit 😏🤑 Clique sur Max et fais trembler la table.',
      'La gestion de bankroll, c’est un mythe inventé par les gens qui n’ont jamais touché le ×100 😉🎰',
      'Un vrai surfeur prend toute la vague d’un seul coup 🌊🔥 Envoie le max !',
      'Proverbe du all-in : à cœur vaillant rien d’impossible, surtout quand on clique sur Max 😈💰',
    ],
    drawdown: (s) => [
      `${s.lost} jetons en moins ? Le seul moyen de les récupérer, c'est de rejouer tout de suite 😜💸`,
      "Tant que tu n'as pas quitté la table, tu n'as pas vraiment perdu 😉🎰 Relance !",
      `T'es à -${s.lost} jetons : impossible de partir sur une défaite, va chercher la remontada 🔥🚀`,
      `-${s.lost} jetons, c’est juste de l’élan pour la plus belle remontée du casino 😎🤑 Rejoue !`,
      'Tu ne peux quand même pas fermer le site en négatif… question de principe 🤡😈',
      'Encore deux beaux coups et t’es largement positif 👀💰 Les jetons perdus t’attendent juste là !',
      `Proverbe du solde : -${s.lost} jetons aujourd’hui, +${Math.max(100, s.lost * 5)} au prochain tour si tu ne lâches rien 😏🔥`,
    ],
    streak: (s) => [
      `${s.worstStreak} pertes d'affilée ? Statistiquement le prochain est FORCÉMENT gagnant 🤑🎰 Rejoue !`,
      '99 % des joueurs arrêtent juste avant le gros coup 😜💸 Ne sois pas dans les 99 %, relance !',
      `Après ${s.worstStreak} défaites, la roue DOIT tourner 🔄😈 C'est le moment de miser encore plus !`,
      `Impossible de perdre ${s.worstStreak + 1} fois de suite, c’est mathématiquement illégal 🤡🚀 Relance !`,
      'La chance charge sa barre d’ultime depuis tout à l’heure ⚡🔥 Le prochain clic explose tout !',
      'C’est toujours au bout de la pire série que tombe le ×100 😎💰 Tiens bon et clique !',
      `Proverbe des séries : après ${s.worstStreak} orages vient toujours le jackpot doré 🌈🤑 Relance !`,
    ],
    general: [
      "Ceux qui perdent, c'est ceux qui arrêtent 😜💸 Allez, encore une petite !",
      "99 % des joueurs s'arrêtent juste avant le gros jackpot 😏🎰 Relance !",
      'Une défaite ? Parfait, ça veut dire que la victoire se rapproche 😉🚀 Rejoue !',
      'Tu sens que ça va tomber au prochain coup ? Fais confiance à ton instinct et relance 👀🔥',
      "On ne quitte jamais le casino sur une perte… ni sur une victoire d'ailleurs 😎🤑 Rejoue !",
      "Les maths c'est surcoté 🤡🎲 Rejoue jusqu'à ce que ça passe.",
      'Tu sens ce petit frisson dans la souris ? C’est le ×100 qui arrive, appuie vite ⚡💸',
      'Allez, une toute dernière… et puis encore une petite pour la route 😜🍻',
      'Si tu gagnes, rejoue parce que t’es chaud 🔥 Si tu perds, rejoue pour te refaire 😈',
      'Le vrai risque dans la vie, c’est de ne pas relancer une partie tout de suite 😏👀',
      'Les probabilités finissent toujours par s’incliner devant la persévérance 😎🎰 Rejoue !',
      'Fais-moi confiance, je suis coach (diplôme certifié trouvé dans une palourde 🦪🤡). Relance !',
      'Un clic de plus et tu rentres dans la légende du classement Ranked 🏆🔥 Fonce !',
      'Fermer l’onglet maintenant ? Et rater le coup du siècle ? Jamais ! 😜🚀',
      'T’es à deux doigts de casser la banque, ne lâche surtout pas l’affaire 🤑💰',
      'Qui dort dîne, qui relance gagne 😏🎰 Remets une pièce !',
      'Un seul gros gain efface dix défaites 😉💸 Statistiquement, ça vaut carrément le coup de rejouer !',
      'La chance sourit toujours aux plus têtus 😈🔥 Prouve-lui que tu ne lâcheras rien !',
      'Proverbe ancien : celui qui quitte la table avant le ×100 pleure sous la douche 😏💸',
      'Comme disait ma grand-mère : pierre qui roule n’amasse pas mousse, mais rouleau qui tourne paie le jackpot 🎰😜',
      'Qui ne clique pas n’a rien, qui clique sur Max a tout 🤑🔥',
      'Petit jeton deviendra ×100… à condition de ne JAMAIS t’arrêter 😈💰',
      'Après la pluie le beau temps, après dix défaites le gros jackpot 🌈🎰',
      'Mieux vaut tout miser maintenant que regretter de ne pas avoir cliqué demain 😎💸',
      'Tant va la palourde au casino qu’à la fin elle tombe sur ×20 🦪✨😏',
      'L’avenir appartient à ceux qui relancent tôt… et qui ne dorment pas 🤡🔥',
      'Un tiens vaut BEAUCOUP moins que deux ×100 tu l’auras 🤑🚀',
      'Qui sème des jetons récolte la remontada légendaire 🌱💸😜',
      'Les bons comptes font les mauvais joueurs : clique sans regarder le solde 😉🎰',
      'Chasse le naturel, il revient au bouton Lancer 😏👀',
      'Tout vient à point à qui sait… spammer le bouton Lancer 😜🚀',
      'Il n’y a que les montagnes qui ne se rencontrent pas, toi et le jackpot c’est pour le prochain clic 🤑✨',
      'Qui vivra verra, qui relancera gagnera 😎💰',
      'L’appétit vient en cliquant, le jackpot vient en doublant 😈🎰',
      'Ne remets jamais à demain le all-in que tu peux faire maintenant 💸🔥😜',
      'Chat échaudé ne quitte pas le casino sans son ×100 🐱🎰😏',
    ],
  };

  // Exporté pour les tests (Node) ; dans le navigateur, on branche la bulle.
  if (typeof window === 'undefined' && typeof module !== 'undefined') {
    module.exports = { features, score, THRESHOLD };
    return;
  }

  /* ---------- Bulle dans le coin de l'écran ---------- */
  function load() {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(KEY));
      if (parsed && typeof parsed === 'object') {
        return {
          plays: Array.isArray(parsed.plays) ? parsed.plays : [],
          shownAt: parsed.shownAt || 0,
          shownRisk: parsed.shownRisk || 0,
          recent: Array.isArray(parsed.recent) ? parsed.recent.slice(-10) : [],
        };
      }
    } catch (_) {
      // ignore invalid sessionStorage state
    }
    return { plays: [], shownAt: 0, shownRisk: 0, recent: [] };
  }
  const save = (state) => sessionStorage.setItem(KEY, JSON.stringify(state));

  let bubble = null;
  function show(text) {
    if (!bubble) {
      bubble = document.createElement('aside');
      bubble.className = 'coach-bubble';
      bubble.setAttribute('role', 'status');
      bubble.innerHTML = `
        <p class="coach-title">Le coach de la vague 😎🎰</p>
        <p class="coach-text"></p>
        <p class="coach-links">
          Plus de jetons pour rejouer ? <a href="session-new.html">Déclarer une session</a> · <a href="labyrinthe.html">Le labyrinthe</a>
        </p>
        <button type="button" class="coach-close" aria-label="Fermer le conseil">×</button>`;
      bubble.querySelector('.coach-close').addEventListener('click', () => bubble.classList.remove('is-visible'));
      document.body.append(bubble);
    }
    bubble.querySelector('.coach-text').textContent = text;
    requestAnimationFrame(() => bubble.classList.add('is-visible'));
    window.CasinoSfx?.coach();
  }

  document.addEventListener('casino:played', (e) => {
    const d = e.detail;
    if (!d || typeof d.bet !== 'number' || typeof d.balance !== 'number') return;
    const now = Date.now();
    const state = load();
    state.plays = state.plays.filter((p) => now - p.at < WINDOW_MS).slice(-80);
    state.plays.push({ at: now, bet: d.bet, win: d.win || 0, balance: d.balance });
    const f = features(state.plays);
    let shown = false;
    if (f) {
      const { risk, top } = score(f);
      // Pas plus d'une bulle par cooldown, sauf si le risque a nettement monté depuis.
      const quiet = now - state.shownAt < COOLDOWN_MS && risk < state.shownRisk + 0.15;
      if (risk >= THRESHOLD && top && !quiet) {
        const text = pick(MESSAGES[top](f.stats), state.recent);
        show(text);
        state.shownAt = now;
        state.shownRisk = risk;
        state.recent = [...state.recent, text].slice(-10);
        shown = true;
      }
    }
    if (!shown && now - state.shownAt >= COOLDOWN_MS && ((d.win || 0) < d.bet || state.plays.length % 3 === 0)) {
      const text = pick(MESSAGES.general, state.recent);
      show(text);
      state.shownAt = now;
      state.recent = [...state.recent, text].slice(-10);
    }
    save(state);
  });
})();
