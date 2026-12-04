/* Blackjack du lagon (GET /api/blackjack, POST /api/blackjack/deal | hit | stand | double).
   Le serveur tire les cartes et garde la carte cachée de la banque ; ce fichier ne fait que les afficher.
   Jeu fictif : les jetons n'ont aucune valeur. */
App.ready.then(async () => {
  const $ = (id) => document.getElementById(id);
  if (!$('bj-deal') || !App.requireAuth()) return;
  const Kit = window.CasinoKit;
  const Sfx = window.CasinoSfx;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stake = Kit.stakeBar('bj');
  const result = $('bj-result');
  const buttons = { deal: $('bj-deal'), hit: $('bj-hit'), stand: $('bj-stand'), double: $('bj-double') };

  /* ---------- Cartes ---------- */
  // Les quatre « couleurs » du jeu, en thème océan : coquillage et étoile de mer en corail, vague et ancre en marine.
  const SUITS = {
    coquillage: {
      label: 'coquillage',
      red: true,
      svg: '<path d="M12 21 3.5 11.5a8.5 7.5 0 0 1 17 0z"/><path d="M12 21 8 6.5M12 21V5M12 21l4-14.5" stroke="#fff" stroke-width="1.3" fill="none"/>',
    },
    etoile: {
      label: 'étoile de mer',
      red: true,
      svg: '<path d="M12 2.5l2.6 6.6 7 .4-5.4 4.5 1.8 6.9L12 17l-6 3.9 1.8-6.9-5.4-4.5 7-.4z" stroke-linejoin="round"/>',
    },
    vague: {
      label: 'vague',
      red: false,
      svg: '<path d="M2 17c1.5-7 7-11.5 12.5-9.5-4 .7-5.4 4.3-3.6 6.4 2 2.2 6 1.5 8.6-1.6L22 17z"/><path d="M2 20.5h20" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    },
    ancre: {
      label: 'ancre',
      red: false,
      svg: '<g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="4.5" r="2.2"/><path d="M12 6.7V21M7.5 10h9M4 14.5c.5 4 4 6.5 8 6.5s7.5-2.5 8-6.5"/></g>',
    },
  };
  const RANK_NAMES = { A: 'As', J: 'Valet', Q: 'Dame', K: 'Roi' };

  function cardHTML(card, index) {
    const suit = SUITS[card.suit];
    const delay = reduced ? 0 : index * 120;
    return `
      <div class="bj-card ${suit.red ? 'is-red' : ''}" style="animation-delay:${delay}ms"
        role="img" aria-label="${RANK_NAMES[card.rank] || card.rank} de ${suit.label}">
        <span class="bj-corner">${card.rank}<svg viewBox="0 0 24 24" aria-hidden="true">${suit.svg}</svg></span>
        <svg class="bj-pip" viewBox="0 0 24 24" aria-hidden="true">${suit.svg}</svg>
        <span class="bj-corner is-bottom">${card.rank}<svg viewBox="0 0 24 24" aria-hidden="true">${suit.svg}</svg></span>
      </div>`;
  }
  const hiddenCard = (index) =>
    `<div class="bj-card is-back" style="animation-delay:${reduced ? 0 : index * 120}ms" role="img" aria-label="Carte cachée"></div>`;

  // Seules les nouvelles cartes s'animent : on n'ajoute que ce qui manque à la main affichée.
  function showHand(el, cards, hidden = false) {
    const shown = el.querySelectorAll('.bj-card:not(.is-back)').length;
    if (shown > cards.length) el.innerHTML = '';
    el.querySelector('.is-back')?.remove();
    const already = el.querySelectorAll('.bj-card').length;
    el.insertAdjacentHTML(
      'beforeend',
      cards
        .slice(already)
        .map((c, i) => cardHTML(c, i))
        .join('') + (hidden ? hiddenCard(cards.length - already) : ''),
    );
  }

  let lastRound = null;
  function render(round) {
    lastRound = round;
    const done = round.status === 'done';
    showHand($('bj-player'), round.player);
    showHand($('bj-dealer'), round.dealer, !done);
    $('bj-player-total').textContent = round.playerTotal;
    $('bj-dealer-total').textContent = done ? round.dealerTotal : `${round.dealerTotal} + ?`;
    setPlaying(!done, round.canDouble);
  }

  function setPlaying(playing, canDouble = false) {
    buttons.deal.disabled = playing;
    buttons.hit.disabled = !playing;
    buttons.stand.disabled = !playing;
    // Doubler demande une deuxième mise : grisé si le solde ne suffit pas.
    buttons.double.disabled = !playing || !canDouble || Kit.balance() < lastRound.bet;
    stake.lock(playing);
  }

  const MESSAGES = {
    blackjack: (r) => `${App.icon('sparkle')} Blackjack ! Vous gagnez ${r.win} jetons${Kit.rankNote(r)}.`,
    win: (r) => `${App.icon('sparkle')} ${r.playerTotal} contre ${r.dealerTotal} : vous gagnez ${r.win} jetons${Kit.rankNote(r)}.`,
    'dealer-bust': (r) => `${App.icon('sparkle')} La banque saute (${r.dealerTotal}) : vous gagnez ${r.win} jetons${Kit.rankNote(r)}.`,
    push: (r) => `Égalité à ${r.playerTotal} : votre mise de ${r.staked} jetons est rendue.`,
    bust: (r) => `Vous sautez avec ${r.playerTotal}. La banque garde ${r.staked} jetons.`,
    lose: (r) =>
      r.dealer.length === 2 && r.dealerTotal === 21
        ? `Blackjack de la banque. Vous perdez ${r.staked} jetons.`
        : `${r.dealerTotal} pour la banque contre ${r.playerTotal} : vous perdez ${r.staked} jetons.`,
  };

  /* ---------- Coups ---------- */
  let busy = false;
  async function play(path, body) {
    if (busy) return;
    busy = true;
    Object.values(buttons).forEach((b) => (b.disabled = true));
    try {
      const res = await API.post(path, body);
      if (path.endsWith('/deal')) {
        Sfx?.bet();
        [0, 130, 260].forEach((d) => setTimeout(() => Sfx?.card(), d));
      } else if (path.endsWith('/double')) {
        Sfx?.bet();
        Sfx?.card();
      } else {
        Sfx?.card();
      }
      Kit.applyBalance(res);
      render(res);
      if (res.status === 'done') {
        if (res.result === 'blackjack') Sfx?.win(5);
        else if (res.win > res.staked) Sfx?.win(res.win / res.staked);
        else if (res.result === 'push') Sfx?.chip();
        else Sfx?.lose();
        Kit.say(result, MESSAGES[res.result](res), res.win > res.staked);
        if (res.win > res.staked) {
          const tag = { blackjack: 'Blackjack !', 'dealer-bust': 'La banque saute !' }[res.result] || 'Gagné !';
          Kit.banner($('bj-table'), { mult: res.win / res.staked, tag, win: res.win });
        }
        Kit.finish(res);
      } else {
        Kit.say(result, 'Carte ou rester ?');
      }
    } catch (err) {
      Kit.say(result, App.esc(err.message));
      // Échec d'une distribution, ou plus de main en cours côté serveur (404) : retour au bouton Distribuer.
      const stillPlaying = lastRound && lastRound.status === 'playing' && err.status !== 404 && !path.endsWith('/deal');
      setPlaying(stillPlaying, stillPlaying && lastRound.canDouble);
    }
    busy = false;
  }

  buttons.deal.addEventListener('click', () => {
    $('bj-player').innerHTML = '';
    $('bj-dealer').innerHTML = '';
    play('/api/blackjack/deal', { bet: stake.get() });
  });
  buttons.hit.addEventListener('click', () => play('/api/blackjack/hit'));
  buttons.stand.addEventListener('click', () => play('/api/blackjack/stand'));
  buttons.double.addEventListener('click', () => play('/api/blackjack/double'));

  /* ---------- Démarrage : reprendre une main laissée en cours ---------- */
  setPlaying(false);
  try {
    const info = await API.get('/api/blackjack');
    if (info.round) {
      render(info.round);
      Kit.say(result, 'Main reprise : carte ou rester ?');
    }
  } catch (_) {
    /* règles par défaut */
  }
});
