/* Outils communs aux jeux du casino ajoutés après le pachinko
   (blackjack, grosse vague, traversée de la tortue, course de canards) :
   barre de mise, solde suivi en direct, fin de partie (Ranked, historique).
   Jeu fictif : les jetons n'ont aucune valeur. */
window.CasinoKit = (() => {
  let balance = 0;
  document.addEventListener('tokens:change', (e) => {
    balance = e.detail;
  });
  App.ready.then(async () => {
    const t = await App.refreshTokens();
    if (t) balance = t.balance;
  });

  /**
   * Relie une barre de mise (ids : <prefix>-stake-input, -half, -double, -max).
   * Renvoie { get, lock } : get() lit la mise propre, lock(true) grise la barre pendant une partie.
   */
  function stakeBar(prefix, initial = 5) {
    const $ = (suffix) => document.getElementById(`${prefix}-${suffix}`);
    const input = $('stake-input');
    let stake = initial;
    const clean = (val) => {
      const n = Math.floor(Number(val));
      return Number.isFinite(n) && n >= 1 ? n : 1;
    };
    const set = (next) => {
      stake = clean(next);
      input.value = String(stake);
    };
    $('half').addEventListener('click', () => set(Math.floor(stake / 2)));
    $('double').addEventListener('click', () => set(stake * 2));
    $('max').addEventListener('click', () => set(balance));
    input.addEventListener('change', () => set(input.value));
    set(initial);
    return {
      get() {
        set(input.value);
        return stake;
      },
      lock(on) {
        for (const el of [input, $('half'), $('double'), $('max')]) el.disabled = on;
      },
    };
  }

  /** À appeler avec chaque réponse du serveur qui contient un solde. */
  function applyBalance(res) {
    if (res && typeof res.balance === 'number') App.setTokens(res.balance);
  }

  /** Fin de partie : solde, rang (avec l'annonce de promotion) et historique des jetons. */
  function finish(res) {
    applyBalance(res);
    if (res.rank) {
      App.setRank(res.rank);
      if (res.rank.promoted) App.showRankUp(res.rank.previousRank, res.rank.rank, res.rank.points);
    }
    // Détail lu par le garde-fou (js/coach.js) : mise totale, gain, solde après la partie.
    const bet = res.staked ?? res.cost ?? res.bet;
    document.dispatchEvent(new CustomEvent('casino:played', { detail: { bet, win: res.win, balance: res.balance } }));
  }

  /** Message de résultat sous les boutons (gagné en doré). */
  function say(el, html, win = false) {
    el.innerHTML = html;
    el.classList.toggle('win', win);
  }

  const mult = (m) => `×${Number(m).toFixed(2).replace('.', ',')}`;
  const rankNote = (res) => (res.rankPointsEarned ? ` · +${res.rankPointsEarned} pts Ranked` : '');

  return { stakeBar, applyBalance, finish, say, mult, rankNote, balance: () => balance };
})();
