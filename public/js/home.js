/* Accueil : boutons selon la connexion, mascotte, et un petit secret (code Konami). */
App.ready.then((user) => {
  document.querySelectorAll('[data-step]').forEach((el) => {
    el.innerHTML = App.seg7('0' + el.dataset.step);
  });
  if (user) {
    document.getElementById('hero-cta').innerHTML =
      `<a class="btn btn-accent btn-arrow" href="session-new.html">Déclarer une session <span class="ico-box">${App.icon('arrowRight')}</span></a>` +
      '<a class="btn btn-ghost-light" href="sessions.html">Mes sessions</a>';
  }
  const hour = new Date().getHours();
  const mascot = document.getElementById('mascot');
  if (hour >= 1 && hour < 6)
    App.Seal.render(mascot, 'sleep', 'Zzz… même Phoquinette dort à cette heure-ci. Pas vous ?');
  else
    App.Seal.render(
      mascot,
      'happy',
      user
        ? `Salut ${user.username} ! Tu as surfé aujourd'hui ? Raconte-moi ta session.`
        : "Salut ! Moi c'est Phoquinette. Aide-moi à garder l'océan propre.",
    );
});

(function konami() {
  const CODE = [
    'ArrowUp',
    'ArrowUp',
    'ArrowDown',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'ArrowLeft',
    'ArrowRight',
    'b',
    'a',
  ];
  let index = 0;
  function onKey(e) {
    if (e.repeat) return;
    const key =
      e.code === 'KeyB'
        ? 'b'
        : e.code === 'KeyA'
          ? 'a'
          : e.key.length === 1
            ? e.key.toLowerCase()
            : e.key;
    index = key === CODE[index] ? index + 1 : key === CODE[0] ? 1 : 0;
    if (index < CODE.length) return;
    document.removeEventListener('keydown', onKey, true);
    const img = document.createElement('img');
    img.src = 'assets/konami-surprise.jpg';
    img.alt = 'Surprise !';
    document.body.replaceChildren(img);
    document.body.classList.add('konami-image');
  }
  document.addEventListener('keydown', onKey, true);
})();
