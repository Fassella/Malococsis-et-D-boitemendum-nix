const konamiCode = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
let konamiIndex = 0;
let konamiActivated = false;

document.addEventListener('keydown', (event) => {
  if (event.repeat || konamiActivated) return;
  const key = event.code === 'KeyB' ? 'b'
    : event.code === 'KeyA' ? 'a'
      : (event.key.length === 1 ? event.key.toLowerCase() : event.key);
  konamiIndex = key === konamiCode[konamiIndex] ? konamiIndex + 1 : (key === konamiCode[0] ? 1 : 0);
  if (konamiIndex === konamiCode.length) {
    konamiActivated = true;
    const image = document.createElement('img');
    image.src = 'assets/konami-surprise.jpg';
    image.alt = 'Surprise !';
    document.body.replaceChildren(image);
    document.body.classList.add('konami-image');
  }
}, true);

App.ready.then((user) => {
  ['n1', 'n2', 'n3'].forEach((id, i) => { document.getElementById(id).innerHTML = App.seg7('0' + (i + 1)); });
  if (user) {
    document.getElementById('hero-cta').innerHTML =
      `<a class="btn btn-accent btn-arrow" href="session-new.html">Déclarer une session <span class="ico-box">${App.icon('arrowRight')}</span></a>` +
      '<a class="btn btn-ghost-light" href="sessions.html">Mes sessions</a>';
  }
  const h = new Date().getHours();
  if (h >= 1 && h < 6) App.Seal.render(document.getElementById('mascot'), 'sleep', 'Zzz… même Phoquinette dort à cette heure-ci. Pas vous ?');
  else App.Seal.render(document.getElementById('mascot'), 'happy',
    user ? `Salut ${user.username} ! Tu as surfé aujourd'hui ? Raconte-moi ta session.` : 'Salut ! Moi c\'est Phoquinette. Aide-moi à garder l\'océan propre.');
});
