/* Page « Mon compte » : autorisations, export et suppression RGPD (Front 1) */
App.ready.then((user) => {
  if (!App.requireAuth()) return;
  const $ = (id) => document.getElementById(id);
  const alertBox = $('alert');
  $('pseudo').textContent = $('pseudo2').textContent = user.pseudo;
  $('created').textContent = user.createdAt ? App.fmtDate(user.createdAt.slice(0, 10)) : '—';

  $('geo-consent').checked = !!user.geolocConsent;
  $('geo-consent').addEventListener('change', async (e) => {
    try {
      await API.patch('/api/me', { geolocConsent: e.target.checked });
      $('consent-status').textContent = e.target.checked ? 'Géolocalisation autorisée.' : 'Géolocalisation retirée.';
    } catch (err) { e.target.checked = !e.target.checked; App.showAlert(alertBox, 'bad', err.message); }
  });
  const c = App.getConsent();
  $('draft-consent').checked = !!(c && c.drafts);
  $('draft-consent').addEventListener('change', (e) => {
    localStorage.setItem('surfwatch-consent', JSON.stringify({ drafts: e.target.checked, date: new Date().toISOString() }));
    if (!e.target.checked) localStorage.removeItem('surfwatch-draft');
    $('consent-status').textContent = e.target.checked ? 'Brouillons conservés sur cet appareil.' : 'Brouillons désactivés et effacés.';
  });

  $('export-btn').addEventListener('click', async () => {
    try {
      const data = await API.get('/api/me/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `surfwatch-${user.pseudo}-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      App.showAlert(alertBox, 'ok', 'Export téléchargé.');
    } catch (err) { App.showAlert(alertBox, 'bad', err.message); }
  });

  $('delete-start').addEventListener('click', () => { $('delete-form').classList.remove('hidden'); $('delete-start').classList.add('hidden'); $('confirm-pseudo').focus(); });
  $('delete-cancel').addEventListener('click', () => { $('delete-form').classList.add('hidden'); $('delete-start').classList.remove('hidden'); $('delete-start').focus(); });
  $('delete-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!App.fieldError($('confirm-pseudo'), $('confirm-pseudo').value.trim() === user.pseudo ? '' : 'Le pseudonyme ne correspond pas.')) return;
    try {
      await API.del('/api/me');
      localStorage.removeItem('surfwatch-draft');
      document.querySelector('main').innerHTML = '<div class="card"><h1>Compte supprimé</h1><p>Toutes vos données ont été effacées. Merci d\'avoir contribué à la protection de l\'océan.</p><a class="btn" href="index.html">Retour à l\'accueil</a></div>';
      document.querySelector('.site-header').remove();
    } catch (err) { App.showAlert(alertBox, 'bad', err.message); }
  });
});
