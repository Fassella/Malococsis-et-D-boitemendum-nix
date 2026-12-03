/* Formulaire « Nouvelle session » : POST /api/sessions
   Contrat du back : { spot_id, date, duration_min, water_rating (1-5), symptoms (texte), pollutions: [types] }
   Champs en plus, repris de la fiche papier de Surfrider (le back les ignore tant qu'il n'a pas les colonnes) :
   { start_time, end_time ("HH:MM"), practice, attendance: { swimmers, water_sports, boats_fishing, boats_leisure,
     boats_sailing }, products: [creme_solaire, parfum_deodorant, ...], products_other } */
App.ready.then(async (user) => {
  if (!App.requireAuth()) return;
  const $ = (id) => document.getElementById(id);
  const form = $('session-form');
  const alertBox = $('alert');
  const today = new Date().toISOString().slice(0, 10);
  const DRAFT_KEY = 'surfwatch-draft';
  let spots = [];

  if (new URLSearchParams(location.search).get('welcome')) {
    App.showAlert(alertBox, 'ok', `Bienvenue ${user.username} ! Déclarez votre première session pour gagner vos premiers jetons.`);
  }

  $('date').max = today; $('date').value = today;
  $('waterman').textContent = user.username;

  /* --- Heures de baignade -> durée --- */
  const toMin = (t) => (/^\d{2}:\d{2}$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null);
  function duration() {
    const a = toMin($('start').value), b = toMin($('end').value);
    if (a == null || b == null) return null;
    return b > a ? b - a : b + 1440 - a; // fin après minuit
  }
  function showDuration() {
    const d = duration();
    $('duration').textContent = d ? App.fmtDuration(d) : '—';
  }
  ['start', 'end'].forEach((id) => $(id).addEventListener('input', showDuration));
  // Par défaut : une session d'1 h 30 qui vient de se terminer.
  const pad = (n) => String(n).padStart(2, '0');
  const nowD = new Date(), startD = new Date(nowD - 90 * 60000);
  $('end').value = `${pad(nowD.getHours())}:${pad(nowD.getMinutes())}`;
  $('start').value = `${pad(startD.getHours())}:${pad(startD.getMinutes())}`;
  showDuration();

  /* --- Types de pollution (liste du back) --- */
  let types = Object.keys(App.POLLUTION_LABELS);
  try { types = await API.get('/api/pollution-types'); } catch (_) { /* liste par défaut */ }
  $('pollutions').innerHTML = types.map((t) => `<div class="check"><input type="checkbox" name="pol" id="p-${t}" value="${App.esc(t)}">
    <label for="p-${t}">${App.esc(App.POLLUTION_LABELS[t] || t)}</label></div>`).join('');

  /* --- Spots --- */
  async function loadSpots(selectId) {
    try { spots = await API.get('/api/spots'); } catch (e) { App.showAlert(alertBox, 'bad', e.message); spots = []; }
    if (!spots.length) {
      $('spot').innerHTML = '<option value="">Aucun spot disponible</option>';
      $('spot').disabled = true; $('geo-btn').disabled = true;
      form.querySelector('button[type=submit]').disabled = true;
      App.showAlert(alertBox, 'warn', 'Aucun spot n\'est encore enregistré sur le serveur : l\'équipe Surfrider doit en ajouter avant qu\'on puisse déclarer une session.');
      return;
    }
    $('spot').innerHTML = '<option value="">— Choisir un spot —</option>' +
      spots.slice().sort((a, b) => a.name.localeCompare(b.name)).map((s) => `<option value="${s.id}">${App.esc(s.name)} (${App.esc(s.city)})</option>`).join('');
    if (selectId) $('spot').value = selectId;
  }

  /* --- Conditions de surf du spot choisi (GET /api/conditions) --- */
  let condReq = 0;
  async function showConditions() {
    const s = spots.find((x) => String(x.id) === $('spot').value);
    const box = $('conditions');
    if (!s) { box.classList.add('hidden'); return; }
    const req = ++condReq;
    box.classList.remove('hidden');
    box.innerHTML = `<p class="hint">Conditions à ${App.esc(s.city)}…</p>`;
    const q = s.latitude != null ? `lat=${s.latitude}&lon=${s.longitude}` : 'place=' + encodeURIComponent(s.city);
    try {
      const c = await API.get('/api/conditions?' + q);
      if (req !== condReq) return;
      const v = (n, unit, d) => (n == null ? '—' : `${Number(n).toFixed(d)} ${unit}`);
      box.innerHTML = `<p class="conditions-title">Conditions actuelles · ${App.esc(s.name)}</p>
        <dl>
          <div><dt>Vagues</dt><dd>${v(c.sea && c.sea.waveHeightM, 'm', 1)}</dd></div>
          <div><dt>Période</dt><dd>${v(c.sea && c.sea.wavePeriodS, 's', 0)}</dd></div>
          <div><dt>Eau</dt><dd>${v(c.sea && c.sea.waterTempC, '°C', 1)}</dd></div>
          <div><dt>Vent</dt><dd>${v(c.weather && c.weather.windSpeedKmh, 'km/h', 0)}</dd></div>
          <div><dt>Air</dt><dd>${v(c.weather && c.weather.airTempC, '°C', 0)}</dd></div>
        </dl>
        <p class="hint">Source : Open-Meteo via notre serveur. À titre indicatif.</p>`;
    } catch (_) {
      if (req === condReq) box.classList.add('hidden');
    }
  }
  $('spot').addEventListener('change', () => {
    const s = spots.find((x) => String(x.id) === $('spot').value);
    $('city').value = s ? s.city : '';
    showConditions();
  });

  /* --- Géolocalisation : seulement après consentement explicite, gardé sur l'appareil --- */
  const geoBox = $('geo-box');
  const geoAllowed = () => !!(App.getConsent() && App.getConsent().geoloc);
  function askGeoConsent() {
    geoBox.innerHTML = `
      <div class="alert alert-warn" role="group" aria-labelledby="geo-q">
        <p id="geo-q" style="margin-top:0"><strong>Utiliser votre position ?</strong> Elle sert uniquement à proposer le spot le plus proche,
        reste dans votre navigateur et n'est jamais envoyée au serveur. Vous pourrez retirer votre accord dans « Mon compte ».</p>
        <div class="row"><button type="button" class="btn btn-sm" id="geo-yes">J'accepte</button>
        <button type="button" class="btn btn-sm btn-ghost" id="geo-no">Non, je choisis le spot moi-même</button></div>
      </div>`;
    $('geo-yes').focus();
    $('geo-yes').onclick = () => { App.setConsent({ geoloc: true }); locate(); };
    $('geo-no').onclick = () => {
      App.setConsent({ geoloc: false });
      geoBox.innerHTML = '<p class="hint">D\'accord, choisissez le spot dans la liste.</p>';
      $('spot').focus();
    };
  }
  function locate() {
    if (!navigator.geolocation) { geoBox.innerHTML = '<p class="hint">Votre navigateur ne permet pas la géolocalisation : choisissez le spot dans la liste.</p>'; return; }
    geoBox.innerHTML = '<p class="hint" role="status">Recherche de votre position…</p>';
    navigator.geolocation.getCurrentPosition((p) => {
      const lat = p.coords.latitude, lon = p.coords.longitude;
      const dist = (s) => Math.hypot(s.latitude - lat, (s.longitude - lon) * Math.cos(lat * Math.PI / 180)) * 111;
      const near = spots.filter((s) => s.latitude != null && s.longitude != null).sort((a, b) => dist(a) - dist(b))[0];
      if (near) {
        $('spot').value = near.id; $('spot').dispatchEvent(new Event('change'));
        geoBox.innerHTML = `<p class="alert alert-ok" role="status">Spot le plus proche : <strong>${App.esc(near.name)}</strong> (${dist(near).toFixed(1)} km). Modifiez-le si besoin.</p>`;
      } else {
        geoBox.innerHTML = '<p class="hint" role="status">Aucun spot n\'a de position connue : choisissez-le dans la liste.</p>';
      }
    }, () => {
      geoBox.innerHTML = '<p class="hint" role="status">Position indisponible ou refusée : choisissez le spot dans la liste.</p>';
    }, { timeout: 10000, maximumAge: 600000 });
  }
  $('geo-btn').addEventListener('click', () => (geoAllowed() ? locate() : askGeoConsent()));

  /* --- Brouillon localStorage (seulement si l'utilisateur l'a accepté) --- */
  const draftAllowed = () => !!(App.getConsent() && App.getConsent().drafts);
  function collect() {
    return {
      spot: $('spot').value, checks: [...form.querySelectorAll('input[type=checkbox]:checked, input[type=radio]:checked')].map((c) => c.id),
      values: Object.fromEntries(['date', 'start', 'end', 'practice', 'sym-other', 'prod-other', 'n-swimmers', 'n-watersports', 'n-fishing', 'n-leisure', 'n-sailing'].map((k) => [k, $(k).value])),
    };
  }
  function restore(d) {
    Object.entries(d.values || {}).forEach(([k, v]) => { if ($(k) && v) $(k).value = v; });
    (d.checks || []).forEach((id) => { const el = $(id); if (el) el.checked = true; });
    if ($('spot').value) $('spot').dispatchEvent(new Event('change'));
    showDuration();
  }
  let draftTimer;
  form.addEventListener('input', () => {
    if (!draftAllowed()) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => { localStorage.setItem(DRAFT_KEY, JSON.stringify(collect())); $('draft-status').textContent = 'Brouillon enregistré sur cet appareil.'; }, 400);
  });
  $('reset-btn').addEventListener('click', () => {
    localStorage.removeItem(DRAFT_KEY); $('draft-status').textContent = '';
    setTimeout(() => { $('date').value = today; $('conditions').classList.add('hidden'); showDuration(); });
  });

  let draft = null;
  try { draft = draftAllowed() && JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch (_) { /* ignore */ }
  await loadSpots(draft && draft.spot);
  if (draft) { restore(draft); $('draft-status').textContent = 'Brouillon restauré.'; }

  /* --- Validation + envoi --- */
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    App.showAlert(alertBox, '', '');
    const dur = duration();
    let ok = App.fieldError($('date'), !$('date').value ? 'Indiquez la date.' : $('date').value > today ? 'La date ne peut pas être dans le futur.' : '');
    ok = App.fieldError($('start'), $('start').value ? '' : 'Indiquez l\'heure de début.') && ok;
    ok = App.fieldError($('end'), $('end').value ? '' : 'Indiquez l\'heure de fin.') && ok;
    $('duration-error').textContent = !$('start').value || !$('end').value || (dur >= 1 && dur <= 1440) ? '' : 'Durée invalide.';
    ok = dur >= 1 && dur <= 1440 && ok;
    const COUNTS = { swimmers: 'n-swimmers', water_sports: 'n-watersports', boats_fishing: 'n-fishing', boats_leisure: 'n-leisure', boats_sailing: 'n-sailing' };
    const attendance = {};
    Object.entries(COUNTS).forEach(([k, id]) => {
      const v = $(id).value.trim();
      const valid = v === '' || (/^\d+$/.test(v) && Number(v) <= Number($(id).max));
      ok = App.fieldError($(id), valid ? '' : 'Un nombre entier, 0 ou plus.') && ok;
      if (v !== '' && valid) attendance[k] = Number(v);
    });
    ok = App.fieldError($('spot'), $('spot').value ? '' : 'Choisissez un spot.') && ok;
    const symptoms = [...form.querySelectorAll('[name=sym]:checked')].map((c) => c.value).concat($('sym-other').value.trim() || []).join(', ');
    ok = App.fieldError($('sym-other'), symptoms.length <= 500 ? '' : 'Texte trop long (500 caractères au maximum).') && ok;
    if (!ok) { const bad = form.querySelector('[aria-invalid=true]'); if (bad) bad.focus(); return; }

    const rating = form.querySelector('[name=water]:checked');
    const pollutions = [...form.querySelectorAll('[name=pol]:checked')].map((c) => c.value);
    const payload = {
      spot_id: Number($('spot').value), date: $('date').value, duration_min: dur,
      water_rating: rating ? Number(rating.value) : null, symptoms: symptoms || null, pollutions,
      // Fiche Surfrider
      start_time: $('start').value, end_time: $('end').value, practice: $('practice').value, attendance,
      products: [...form.querySelectorAll('[name=prod]:checked')].map((c) => c.value),
      products_other: $('prod-other').value.trim() || null,
    };

    const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      const before = await App.refreshTokens();
      await API.post('/api/sessions', payload);
      const after = await App.refreshTokens(true);
      const earned = before && after ? after.balance - before.balance : 0;
      localStorage.removeItem(DRAFT_KEY);
      form.reset(); form.classList.add('hidden'); $('conditions').classList.add('hidden');
      const r = $('result');
      r.innerHTML = `<div class="card" id="done-card" tabindex="-1"><div id="done-seal"></div><div class="row" style="margin-top:1rem"><a class="btn btn-soft" href="session-new.html">${App.icon('plus')} Une autre session</a><a class="btn btn-ghost" href="sessions.html">Voir mes sessions</a><a class="btn btn-accent btn-arrow" href="games.html">Jouer mes jetons <span class="ico-box">${App.icon('arrowRight')}</span></a></div></div>`;
      const dirty = pollutions.length || symptoms || (payload.water_rating != null && payload.water_rating <= 2);
      App.Seal.render($('done-seal'), dirty ? 'worried' : 'party',
        (dirty
          ? 'Merci, c\'est noté. Ta déclaration aide Surfrider à repérer les pollutions. Prends soin de toi !'
          : 'Super session dans une eau propre !') + (earned > 0 ? ` +${earned} jetons pour toi.` : ''));
      $('done-card').focus();
    } catch (err) {
      App.showAlert(alertBox, 'bad', err.message); btn.disabled = false; alertBox.scrollIntoView({ behavior: 'smooth' });
    }
  });
});
