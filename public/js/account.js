/* Page « Mon compte » : autorisations, export (GET /api/me/export) et suppression (DELETE /api/me) */
App.ready.then((user) => {
  if (!App.requireAuth()) return;
  const $ = (id) => document.getElementById(id);
  const alertBox = $('alert');
  $('pseudo').textContent = user.username;
  $('role').textContent = user.role === 'admin' ? 'Équipe Surfrider' : 'Surfeur';

  // Consentements gardés sur cet appareil (le serveur ne stocke ni position ni brouillon).
  const c = App.getConsent() || {};
  $('geo-consent').checked = !!c.geoloc;
  $('geo-consent').addEventListener('change', (e) => {
    App.setConsent({ geoloc: e.target.checked });
    $('consent-status').textContent = e.target.checked ? 'Géolocalisation autorisée.' : 'Géolocalisation retirée.';
  });
  $('draft-consent').checked = !!c.drafts;
  $('draft-consent').addEventListener('change', (e) => {
    App.setConsent({ drafts: e.target.checked });
    $('consent-status').textContent = e.target.checked ? 'Brouillons conservés sur cet appareil.' : 'Brouillons désactivés et effacés.';
  });

  $('export-btn').addEventListener('click', async () => {
    try {
      const data = await API.get('/api/me/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `surfwatch-${user.username}-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      App.showAlert(alertBox, 'ok', 'Export téléchargé.');
    } catch (err) { App.showAlert(alertBox, 'bad', err.message); }
  });

  $('delete-start').addEventListener('click', () => { $('delete-form').classList.remove('hidden'); $('delete-start').classList.add('hidden'); $('confirm-password').focus(); });
  $('delete-cancel').addEventListener('click', () => { $('delete-form').classList.add('hidden'); $('delete-start').classList.remove('hidden'); $('delete-start').focus(); });
  $('delete-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = $('confirm-password').value;
    if (!App.fieldError($('confirm-password'), password ? '' : 'Indiquez votre mot de passe.')) return;
    const btn = $('delete-form').querySelector('button[type=submit]'); btn.disabled = true;
    try {
      await API.del('/api/me', { password });
      ['surfwatch-draft', 'surfwatch-consent', 'surfwatch-maze'].forEach((k) => localStorage.removeItem(k));
      sessionStorage.removeItem('surfwatch-user');
      document.querySelector('main').innerHTML = '<div class="card"><h1>Compte supprimé</h1><p>Toutes vos données ont été effacées, sur le serveur comme sur cet appareil. Merci d\'avoir contribué à la protection de l\'océan.</p><a class="btn" href="index.html">Retour à l\'accueil</a></div>';
      document.querySelector('.site-header').remove();
    } catch (err) {
      btn.disabled = false;
      if (err.status === 401 || err.status === 400) App.fieldError($('confirm-password'), err.message);
      else App.showAlert(alertBox, 'bad', err.message);
    }
  });
});
