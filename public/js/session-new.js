/* Formulaire « Nouvelle session » (Front 1) */
App.ready.then(async (user) => {
  if (!App.requireAuth()) return;
  const $ = (id) => document.getElementById(id);
  const form = $('session-form');
  const alertBox = $('alert');
  const today = new Date().toISOString().slice(0, 10);
  const DRAFT_KEY = 'surfwatch-draft';
  let spots = [];
  let coords = null;

  if (new URLSearchParams(location.search).get('welcome')) {
    App.showAlert(alertBox, 'ok', `Bienvenue ${user.pseudo} ! Déclarez votre première session pour gagner vos premiers jetons.`);
  }

  $('date').max = today; $('date').value = today;
  for (let h = 0; h <= 8; h++) $('hours').insertAdjacentHTML('beforeend', `<option value="${h}"${h === 1 ? ' selected' : ''}>${h}</option>`);

  /* --- Spots --- */
  async function loadSpots(selectId) {
    try { spots = await API.get('/api/spots'); } catch (e) { App.showAlert(alertBox, 'bad', e.message); spots = []; }
    $('spot').innerHTML = '<option value="">— Choisir un spot —</option>' +
      spots.slice().sort((a, b) => a.name.localeCompare(b.name)).map((s) => `<option value="${s.id}">${App.esc(s.name)} (${App.esc(s.city)})</option>`).join('') +
      '<option value="new">+ Autre spot (l\'ajouter)</option>';
    if (selectId) $('spot').value = selectId;
  }
  $('spot').addEventListener('change', () => {
    const v = $('spot').value;
    $('new-spot').classList.toggle('hidden', v !== 'new');
    const s = spots.find((x) => String(x.id) === v);
    if (s) $('city').value = s.city;
    if (v === 'new') $('spot-name').focus();
  });

  /* --- Pollutions : détail visible si coché --- */
  form.querySelectorAll('[id^=p-]').forEach((cb) => cb.addEventListener('change', () => {
    form.querySelector(`[data-for=${cb.id}]`).classList.toggle('hidden', !cb.checked);
  }));

  /* --- Géolocalisation : seulement après consentement explicite --- */
  const geoBox = $('geo-box');
  function askGeoConsent() {
    geoBox.innerHTML = `
      <div class="alert alert-warn" role="group" aria-labelledby="geo-q">
        <p id="geo-q" style="margin-top:0"><strong>Utiliser votre position ?</strong> Elle sert uniquement à proposer le spot le plus proche
        et, si vous créez un spot, à le placer sur la carte. Elle n'est jamais enregistrée avec votre pseudonyme.
        Vous pourrez retirer votre accord dans « Mon compte ».</p>
        <div class="row"><button type="button" class="btn btn-sm" id="geo-yes">J'accepte</button>
        <button type="button" class="btn btn-sm btn-ghost" id="geo-no">Non, je saisis le spot moi-même</button></div>
      </div>`;
    $('geo-yes').focus();
    $('geo-yes').onclick = async () => {
      try { await API.patch('/api/me', { geolocConsent: true }); user.geolocConsent = true; } catch (_) { /* non bloquant */ }
      locate();
    };
    $('geo-no').onclick = async () => {
      try { await API.patch('/api/me', { geolocConsent: false }); } catch (_) { /* non bloquant */ }
      geoBox.innerHTML = '<p class="hint">D\'accord, choisissez le spot dans la liste ou ajoutez-le.</p>';
      $('spot').focus();
    };
  }
  function locate() {
    if (!navigator.geolocation) { geoBox.innerHTML = '<p class="hint">Votre navigateur ne permet pas la géolocalisation : choisissez le spot dans la liste.</p>'; return; }
    geoBox.innerHTML = '<p class="hint" role="status">Recherche de votre position…</p>';
    navigator.geolocation.getCurrentPosition((p) => {
      coords = { lat: +p.coords.latitude.toFixed(4), lon: +p.coords.longitude.toFixed(4) };
      const dist = (s) => Math.hypot(s.lat - coords.lat, (s.lon - coords.lon) * Math.cos(coords.lat * Math.PI / 180)) * 111;
      const near = spots.filter((s) => s.lat != null).sort((a, b) => dist(a) - dist(b))[0];
      if (near && dist(near) < 15) {
        $('spot').value = near.id; $('spot').dispatchEvent(new Event('change'));
        geoBox.innerHTML = `<p class="alert alert-ok" role="status">Spot le plus proche : <strong>${App.esc(near.name)}</strong> (${dist(near).toFixed(1)} km). Modifiez-le si besoin.</p>`;
      } else {
        $('spot').value = 'new'; $('spot').dispatchEvent(new Event('change'));
        geoBox.innerHTML = '<p class="alert alert-ok" role="status">Aucun spot connu à moins de 15 km : donnez un nom à ce nouveau spot, il sera placé à votre position.</p>';
      }
    }, () => {
      geoBox.innerHTML = '<p class="hint" role="status">Position indisponible ou refusée : choisissez le spot dans la liste.</p>';
    }, { timeout: 10000, maximumAge: 600000 });
  }
  $('geo-btn').addEventListener('click', () => (user.geolocConsent ? locate() : askGeoConsent()));

  /* --- Brouillon localStorage (seulement si l'utilisateur l'a accepté) --- */
  const draftAllowed = () => !!(App.getConsent() && App.getConsent().drafts);
  function collect() {
    return {
      date: $('date').value, hours: $('hours').value, minutes: $('minutes').value, spot: $('spot').value,
      spotName: $('spot-name').value, city: $('city').value, symOther: $('sym-other').value,
      checks: [...form.querySelectorAll('input[type=checkbox]:checked')].map((c) => c.id),
      details: ['bacterio', 'chimique', 'dechets'].map((t) => $('d-' + t).value),
    };
  }
  function restore(d) {
    ['date', 'hours', 'minutes', 'city'].forEach((k) => { if (d[k]) $(k).value = d[k]; });
    $('spot-name').value = d.spotName || ''; $('sym-other').value = d.symOther || '';
    d.checks.forEach((id) => { const el = $(id); if (el) { el.checked = true; el.dispatchEvent(new Event('change')); } });
    ['bacterio', 'chimique', 'dechets'].forEach((t, i) => { $('d-' + t).value = d.details[i] || ''; });
  }
  let draftTimer;
  form.addEventListener('input', () => {
    if (!draftAllowed()) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => { localStorage.setItem(DRAFT_KEY, JSON.stringify(collect())); $('draft-status').textContent = 'Brouillon enregistré sur cet appareil.'; }, 400);
  });
  $('reset-btn').addEventListener('click', () => {
    localStorage.removeItem(DRAFT_KEY); $('draft-status').textContent = '';
    setTimeout(() => { $('date').value = today; form.querySelectorAll('[data-for]').forEach((f) => f.classList.add('hidden')); $('new-spot').classList.add('hidden'); });
  });

  let draft = null;
  try { draft = draftAllowed() && JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch (_) { /* ignore */ }
  await loadSpots(draft && draft.spot);
  if (draft) { restore(draft); $('spot').dispatchEvent(new Event('change')); restore(draft); $('draft-status').textContent = 'Brouillon restauré.'; }

  /* --- Validation + envoi --- */
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    App.showAlert(alertBox, '', '');
    const duration = Number($('hours').value) * 60 + Number($('minutes').value);
    let ok = App.fieldError($('date'), !$('date').value ? 'Indiquez la date.' : $('date').value > today ? 'La date ne peut pas être dans le futur.' : '');
    $('duration-error').textContent = duration > 0 ? '' : 'La durée doit être d\'au moins 15 minutes.';
    ok = duration > 0 && ok;
    ok = App.fieldError($('spot'), $('spot').value ? '' : 'Choisissez un spot ou ajoutez-en un.') && ok;
    if ($('spot').value === 'new') ok = App.fieldError($('spot-name'), $('spot-name').value.trim().length >= 2 ? '' : 'Donnez un nom au spot.') && ok;
    ok = App.fieldError($('city'), $('city').value.trim().length >= 2 ? '' : 'Indiquez la ville.') && ok;
    if (!ok) { const bad = form.querySelector('[aria-invalid=true]'); if (bad) bad.focus(); return; }

    const pollutions = ['bacterio', 'chimique', 'dechets'].filter((t) => $('p-' + t).checked).map((t) => ({ type: t, detail: $('d-' + t).value.trim() }));
    const symptoms = [...form.querySelectorAll('[name=sym]:checked')].map((c) => c.value).concat($('sym-other').value.trim() || []).join(', ');
    const payload = { date: $('date').value, duration, city: $('city').value.trim(), pollutions, symptoms };
    if ($('spot').value === 'new') payload.newSpot = Object.assign({ name: $('spot-name').value.trim(), city: payload.city }, coords || {});
    else payload.spotId = Number($('spot').value);

    const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      const res = await API.post('/api/sessions', payload);
      localStorage.removeItem(DRAFT_KEY);
      if (res.balance != null) App.setTokens(res.balance); else App.refreshTokens(true);
      form.reset(); form.classList.add('hidden');
      const r = $('result');
      r.innerHTML = `<div class="card" id="done-card" tabindex="-1"><div id="done-seal"></div><div class="row" style="margin-top:1rem"><a class="btn btn-soft" href="session-new.html">${App.icon('plus')} Une autre session</a><a class="btn btn-ghost" href="sessions.html">Voir mes sessions</a><a class="btn btn-accent btn-arrow" href="games.html">Jouer mes jetons <span class="ico-box">${App.icon('arrowRight')}</span></a></div></div>`;
      App.Seal.render($('done-seal'), pollutions.length || symptoms ? 'worried' : 'party',
        (pollutions.length || symptoms
          ? 'Merci, c\'est noté. Ta déclaration aide Surfrider à repérer les pollutions. Prends soin de toi !'
          : 'Super session dans une eau propre ! ') + ` +${res.tokensEarned || 10} jetons pour toi.`);
      $('done-card').focus();
    } catch (err) {
      App.showAlert(alertBox, 'bad', err.message); btn.disabled = false; alertBox.scrollIntoView({ behavior: 'smooth' });
    }
  });
});
