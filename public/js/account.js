/* Mon compte : autorisations, export (GET /api/me/export) et suppression (DELETE /api/me). */
App.ready.then((user) => {
  if (!App.requireAuth()) return;
  const $ = (id) => document.getElementById(id);
  const alertBox = $('alert');
  $('pseudo').textContent = user.username;
  $('role').textContent = user.role === 'admin' ? 'Équipe Surfrider' : 'Surfeur';

  App.refreshRank().then((me) => {
    if (!me) return;
    const nextText = me.nextRank
      ? `Encore ${me.pointsToNext} pts pour ${App.esc(me.nextRank.label)}`
      : 'Rang maximal atteint';
    $('account-rank').innerHTML = `
      <div class="casino-rank-inner">
        <div class="casino-rank-left">
          ${App.rankShield(me.rank.id, 28)}
          <div>
            <strong>${App.esc(me.rank.label)} · ${me.points} pts Ranked</strong>
            <div class="hint">${nextText}</div>
          </div>
        </div>
        <div class="casino-rank-right">
          <div class="rank-progress"><i style="width:${me.progressPct}%;background:${me.rank.color}"></i></div>
          <a class="btn btn-sm btn-soft" href="ranked.html">Classement</a>
        </div>
      </div>`;
  });

  // Consentements gardés sur cet appareil (le serveur ne stocke ni position ni brouillon).
  const consent = App.getConsent() || {};
  const toggles = {
    'geo-consent': ['geoloc', 'Géolocalisation autorisée.', 'Géolocalisation retirée.', false],
    'draft-consent': [
      'drafts',
      'Brouillons conservés sur cet appareil.',
      'Brouillons désactivés et effacés.',
      false,
    ],
    'audience-consent': [
      'audience',
      'Mesure d’audience anonyme activée.',
      'Opposition enregistrée : vos visites ne seront plus comptées.',
      true,
    ],
  };
  Object.entries(toggles).forEach(([id, [key, on, off, def]]) => {
    const el = $(id);
    if (!el) return;
    el.checked = key in consent ? !!consent[key] : def;
    el.addEventListener('change', (e) => {
      App.setConsent({ [key]: e.target.checked });
      $('consent-status').textContent = e.target.checked ? on : off;
    });
  });

  $('export-btn').addEventListener('click', async () => {
    try {
      const data = await API.get('/api/me/export');
      App.download(
        JSON.stringify(data, null, 2),
        `mes-donnees-${user.username}.json`,
        'application/json',
      );
      App.showAlert(alertBox, 'ok', 'Export téléchargé.');
    } catch (err) {
      App.showAlert(alertBox, 'bad', err.message);
    }
  });

  const showDelete = (open) => {
    $('delete-form').classList.toggle('hidden', !open);
    $('delete-start').classList.toggle('hidden', open);
    $('delete-start').setAttribute('aria-expanded', open);
    (open ? $('confirm-password') : $('delete-start')).focus();
  };
  $('delete-start').addEventListener('click', () => showDelete(true));
  $('delete-cancel').addEventListener('click', () => showDelete(false));
  $('delete-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = $('confirm-password').value;
    if (!App.fieldError($('confirm-password'), password ? '' : 'Indiquez votre mot de passe.'))
      return $('confirm-password').focus();
    const btn = e.target.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await API.del('/api/me', { password });
    } catch (err) {
      btn.disabled = false;
      if (err.status === 400 || err.status === 401) {
        App.fieldError($('confirm-password'), err.message);
        $('confirm-password').focus();
      } else App.showAlert(alertBox, 'bad', err.message);
      return;
    }
    // Efface aussi ce qui est gardé sur cet appareil.
    [
      App.DRAFT_KEY,
      'surfwatch-consent',
      'surfwatch-maze',
      'casino-sound-muted',
      'casino-tab',
      'maze-sound-muted',
      'maze-mode',
    ].forEach((k) => localStorage.removeItem(k));
    sessionStorage.clear();
    document.querySelector('.site-header').remove();
    const main = document.querySelector('main');
    main.innerHTML =
      '<div class="card" tabindex="-1"><h1>Compte supprimé</h1><p>Toutes vos données ont été effacées, sur le serveur comme sur cet appareil. Merci d\'avoir contribué à la protection de l\'océan.</p><a class="btn" href="index.html">Retour à l\'accueil</a></div>';
    main.firstChild.focus();
  });
});
