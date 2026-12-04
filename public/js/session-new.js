/* Déclarer une session : POST /api/sessions
   Contrat du back : { spot_id, date, duration_min, water_rating (1-5), symptoms (texte), pollutions: [types] }.
   Champs en plus, repris de la fiche papier de Surfrider : { start_time, end_time, practice, attendance, products, products_other }.
   shortcut: le back ne les enregistre pas encore (il les ignore), à garder tant que l'équipe back n'a pas ajouté les colonnes. */
App.ready.then(async (user) => {
  if (!App.requireAuth()) return;
  const $ = (id) => document.getElementById(id);
  const form = $('session-form');
  const alertBox = $('alert');
  const today = App.todayIso();
  const COUNTS = {
    swimmers: 'n-swimmers',
    water_sports: 'n-watersports',
    boats_fishing: 'n-fishing',
    boats_leisure: 'n-leisure',
    boats_sailing: 'n-sailing',
  };
  let spots = [];

  if (new URLSearchParams(location.search).get('welcome')) {
    App.showAlert(
      alertBox,
      'ok',
      `Bienvenue ${user.username} ! Déclarez votre première session pour gagner vos premiers jetons.`,
    );
  }

  /* ---------- Date et heures -> durée ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const toMin = (t) =>
    /^\d{2}:\d{2}$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null;
  function duration() {
    const a = toMin($('start').value),
      b = toMin($('end').value);
    if (a == null || b == null) return null;
    return b > a ? b - a : b + 1440 - a; // fin après minuit
  }
  const showDuration = () => {
    const d = duration();
    $('duration').textContent = d ? App.fmtDuration(d) : '—';
  };
  function setDefaults() {
    // Par défaut : une session d'1 h 30 qui vient de se terminer.
    const end = new Date(),
      start = new Date(end - 90 * 60000);
    $('date').max = today;
    $('date').value = today;
    $('end').value = `${pad(end.getHours())}:${pad(end.getMinutes())}`;
    $('start').value = `${pad(start.getHours())}:${pad(start.getMinutes())}`;
    showDuration();
  }
  ['start', 'end'].forEach((id) => $(id).addEventListener('input', showDuration));
  setDefaults();

  /* ---------- Symptômes : consentement explicite (donnée de santé, art. 9 RGPD) ---------- */
  const symptomsText = () =>
    [...form.querySelectorAll('[name=sym]:checked')]
      .map((c) => c.value)
      .concat($('sym-other').value.trim() || [])
      .join(', ');
  const updateHealthBox = () => $('health-box').classList.toggle('hidden', !symptomsText());
  form.addEventListener('change', updateHealthBox);
  $('sym-other').addEventListener('input', updateHealthBox);

  /* ---------- Types de pollution (liste du back) ---------- */
  let types = Object.keys(App.POLLUTION_LABELS);
  try {
    types = await API.get('/api/pollution-types');
  } catch (_) {
    /* liste par défaut */
  }
  $('pollutions').innerHTML = types
    .map(
      (
        t,
      ) => `<div class="check"><input type="checkbox" name="pol" id="p-${App.esc(t)}" value="${App.esc(t)}">
    <label for="p-${App.esc(t)}">${App.esc(App.POLLUTION_LABELS[t] || t)}</label></div>`,
    )
    .join('');

  /* ---------- Spots et conditions de surf ---------- */
  async function loadSpots() {
    try {
      spots = await API.get('/api/spots');
    } catch (e) {
      App.showAlert(alertBox, 'bad', e.message);
    }
    if (!spots.length) {
      $('spot').innerHTML = '<option value="">Aucun spot disponible</option>';
      $('spot').disabled =
        $('geo-btn').disabled =
        form.querySelector('[type=submit]').disabled =
          true;
      App.showAlert(
        alertBox,
        'warn',
        "Aucun spot n'est encore enregistré sur le serveur : l'équipe Surfrider doit en ajouter avant qu'on puisse déclarer une session.",
      );
      return;
    }
    $('spot').innerHTML =
      '<option value="">Choisir un spot</option>' +
      spots
        .map((s) => `<option value="${s.id}">${App.esc(s.name)} (${App.esc(s.city)})</option>`)
        .join('');
  }
  const selectedSpot = () => spots.find((s) => String(s.id) === $('spot').value);

  let conditionsRequest = 0;
  async function showConditions() {
    const s = selectedSpot();
    const box = $('conditions');
    if (!s) return box.classList.add('hidden');
    const req = ++conditionsRequest;
    box.classList.remove('hidden');
    box.innerHTML = `<p class="hint">Conditions à ${App.esc(s.city)}…</p>`;
    const q =
      s.latitude != null
        ? `lat=${s.latitude}&lon=${s.longitude}`
        : 'place=' + encodeURIComponent(s.city);
    try {
      const c = await API.get('/api/conditions?' + q);
      if (req !== conditionsRequest) return;
      const v = (n, unit, digits) => (n == null ? '—' : `${App.fmtNumber(n, digits)} ${unit}`);
      const sea = c.sea || {},
        weather = c.weather || {};
      box.innerHTML = `<p class="conditions-title">Conditions actuelles · ${App.esc(s.name)}</p>
        <dl>
          <div><dt>Vagues</dt><dd>${v(sea.waveHeightM, 'm', 1)}</dd></div>
          <div><dt>Période</dt><dd>${v(sea.wavePeriodS, 's', 0)}</dd></div>
          <div><dt>Eau</dt><dd>${v(sea.waterTempC, '°C', 1)}</dd></div>
          <div><dt>Vent</dt><dd>${v(weather.windSpeedKmh, 'km/h', 0)}</dd></div>
          <div><dt>Air</dt><dd>${v(weather.airTempC, '°C', 0)}</dd></div>
        </dl>
        <p class="hint">Source : Open-Meteo via notre serveur. À titre indicatif.</p>`;
    } catch (_) {
      if (req === conditionsRequest) box.classList.add('hidden');
    }
  }
  $('spot').addEventListener('change', () => {
    const s = selectedSpot();
    $('city').value = s ? s.city : '';
    showConditions();
  });

  /* ---------- Géolocalisation : seulement après accord explicite, gardé sur l'appareil ---------- */
  const geoBox = $('geo-box');
  const geoAllowed = () => !!(App.getConsent() || {}).geoloc;
  function askGeoConsent() {
    geoBox.innerHTML = `
      <div class="alert alert-warn" role="group" aria-labelledby="geo-q">
        <div>
          <p id="geo-q"><strong>Utiliser votre position ?</strong> Elle sert uniquement à proposer le spot le plus proche,
          reste dans votre navigateur et n'est jamais envoyée au serveur. Vous pourrez retirer votre accord dans « Mon compte ».</p>
          <div class="row"><button type="button" class="btn btn-sm" id="geo-yes">J'accepte</button>
          <button type="button" class="btn btn-sm btn-ghost" id="geo-no">Non, je choisis le spot moi-même</button></div>
        </div>
      </div>`;
    $('geo-yes').focus();
    $('geo-yes').addEventListener('click', () => {
      App.setConsent({ geoloc: true });
      locate();
    });
    $('geo-no').addEventListener('click', () => {
      App.setConsent({ geoloc: false });
      geoBox.innerHTML = '<p class="hint">D\'accord, choisissez le spot dans la liste.</p>';
      $('spot').focus();
    });
  }
  function locate() {
    const say = (html, cls) => {
      geoBox.innerHTML = `<p class="${cls || 'hint'}" role="status">${html}</p>`;
    };
    if (!navigator.geolocation)
      return say(
        'Votre navigateur ne permet pas la géolocalisation : choisissez le spot dans la liste.',
      );
    say('Recherche de votre position…');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const { latitude: lat, longitude: lon } = p.coords;
        const km = (s) =>
          Math.hypot(s.latitude - lat, (s.longitude - lon) * Math.cos((lat * Math.PI) / 180)) * 111;
        const near = spots
          .filter((s) => s.latitude != null && s.longitude != null)
          .sort((a, b) => km(a) - km(b))[0];
        if (!near) return say("Aucun spot n'a de position connue : choisissez-le dans la liste.");
        $('spot').value = near.id;
        $('spot').dispatchEvent(new Event('change'));
        say(
          `Spot le plus proche : <strong>${App.esc(near.name)}</strong> (${App.fmtNumber(km(near), 1)} km). Modifiez-le si besoin.`,
          'alert alert-ok',
        );
      },
      () => say('Position indisponible ou refusée : choisissez le spot dans la liste.'),
      { timeout: 10000, maximumAge: 600000 },
    );
  }
  $('geo-btn').addEventListener('click', () => (geoAllowed() ? locate() : askGeoConsent()));

  /* ---------- Brouillon (stockage local, seulement si l'utilisateur l'a accepté) ---------- */
  const draftAllowed = () => !!(App.getConsent() || {}).drafts;
  const DRAFT_FIELDS = [
    'date',
    'start',
    'end',
    'practice',
    'spot',
    'sym-other',
    'prod-other',
    ...Object.values(COUNTS),
  ];
  const collectDraft = () => ({
    values: Object.fromEntries(DRAFT_FIELDS.map((k) => [k, $(k).value])),
    // Le consentement santé n'est jamais gardé : il se redonne à chaque envoi.
    checks: [...form.querySelectorAll('input:checked')]
      .map((c) => c.id)
      .filter((id) => id !== 'health-consent'),
  });
  function restoreDraft(d) {
    Object.entries(d.values || {}).forEach(([k, v]) => {
      if ($(k) && v) $(k).value = v;
    });
    (d.checks || []).forEach((id) => {
      if ($(id)) $(id).checked = true;
    });
    $('spot').dispatchEvent(new Event('change'));
    showDuration();
    updateHealthBox();
  }
  let draftTimer;
  form.addEventListener('input', () => {
    if (!draftAllowed()) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      localStorage.setItem(App.DRAFT_KEY, JSON.stringify(collectDraft()));
      $('draft-status').textContent = 'Brouillon enregistré sur cet appareil.';
    }, 400);
  });
  form.addEventListener('reset', () => {
    localStorage.removeItem(App.DRAFT_KEY);
    $('draft-status').textContent = '';
    setTimeout(() => {
      setDefaults();
      $('city').value = '';
      $('conditions').classList.add('hidden');
      updateHealthBox();
    });
  });

  await loadSpots();
  let draft = null;
  try {
    draft = draftAllowed() && JSON.parse(localStorage.getItem(App.DRAFT_KEY));
  } catch (_) {
    /* brouillon illisible */
  }
  if (draft) {
    restoreDraft(draft);
    $('draft-status').textContent = 'Brouillon restauré.';
  }

  /* ---------- Validation et envoi ---------- */
  function validate() {
    const dur = duration();
    const date = $('date').value;
    let ok = App.fieldError(
      $('date'),
      !date ? 'Indiquez la date.' : date > today ? 'La date ne peut pas être dans le futur.' : '',
    );
    ok = App.fieldError($('start'), $('start').value ? '' : "Indiquez l'heure de début.") && ok;
    ok = App.fieldError($('end'), $('end').value ? '' : "Indiquez l'heure de fin.") && ok;
    const durOk = dur != null && dur >= 1 && dur <= 1440;
    $('duration-error').textContent = dur == null || durOk ? '' : 'Durée invalide.';
    ok = durOk && ok;
    ok = App.fieldError($('spot'), $('spot').value ? '' : 'Choisissez un spot.') && ok;
    Object.values(COUNTS).forEach((id) => {
      const v = $(id).value.trim();
      ok =
        App.fieldError(
          $(id),
          v === '' || (/^\d+$/.test(v) && Number(v) <= Number($(id).max))
            ? ''
            : `Un nombre entier entre 0 et ${$(id).max}.`,
        ) && ok;
    });
    const symptoms = symptomsText();
    ok =
      App.fieldError(
        $('sym-other'),
        symptoms.length <= 500 ? '' : 'Texte trop long (500 caractères au maximum).',
      ) && ok;
    ok =
      App.fieldError(
        $('health-consent'),
        !symptoms || $('health-consent').checked
          ? ''
          : 'Cochez cette case pour envoyer vos symptômes, ou décochez-les.',
      ) && ok;
    return ok;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    App.showAlert(alertBox, '', '');
    if (!validate()) {
      const bad = form.querySelector('[aria-invalid=true]');
      if (bad) bad.focus();
      return;
    }

    const rating = form.querySelector('[name=water]:checked');
    const pollutions = [...form.querySelectorAll('[name=pol]:checked')].map((c) => c.value);
    const symptoms = symptomsText() || null;
    const attendance = {};
    Object.entries(COUNTS).forEach(([k, id]) => {
      if ($(id).value.trim() !== '') attendance[k] = Number($(id).value);
    });
    const payload = {
      spot_id: Number($('spot').value),
      date: $('date').value,
      duration_min: duration(),
      water_rating: rating ? Number(rating.value) : null,
      symptoms,
      pollutions,
      // Fiche Surfrider (pas encore enregistrée par le back)
      start_time: $('start').value,
      end_time: $('end').value,
      practice: $('practice').value,
      attendance,
      products: [...form.querySelectorAll('[name=prod]:checked')].map((c) => c.value),
      products_other: $('prod-other').value.trim() || null,
    };

    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    let saved;
    try {
      saved = await API.post('/api/sessions', payload);
    } catch (err) {
      btn.disabled = false;
      App.showAlert(alertBox, 'bad', err.message);
      return alertBox.scrollIntoView({ behavior: 'smooth' });
    }
    localStorage.removeItem(App.DRAFT_KEY);
    form.classList.add('hidden');
    const earned = saved.tokens_earned || 0;
    const rankPts = saved.rank_points_earned || 0;
    if (saved.rank) {
      App.setRank(saved.rank);
      if (saved.rank.promoted) {
        App.showRankUp(saved.rank.previousRank, saved.rank.rank, saved.rank.points);
      }
    }
    App.refreshTokens().then((t) => {
      if (t) App.setTokens(t.balance);
    });
    $('result').innerHTML =
      `<div class="card" id="done-card" tabindex="-1"><div id="done-seal"></div>
      <div class="row mt"><a class="btn btn-soft" href="session-new.html">${App.icon('plus')} Une autre session</a>
      <a class="btn btn-ghost" href="sessions.html">Voir mes sessions</a>
      <a class="btn btn-ghost" href="ranked.html">Voir mon rang</a>
      <a class="btn btn-accent btn-arrow" href="games.html">Jouer mes jetons <span class="ico-box">${App.icon('arrowRight')}</span></a></div></div>`;
    const dirty =
      pollutions.length || symptoms || (payload.water_rating != null && payload.water_rating <= 2);
    const rankMsg = rankPts
      ? ` +${rankPts} pts Ranked${saved.rank?.promoted ? ` (Promotion : ${saved.rank.rank.label} !)` : ''}.`
      : '';
    App.Seal.render(
      $('done-seal'),
      dirty ? 'worried' : 'party',
      (dirty
        ? "Merci, c'est noté. Ta déclaration aide Surfrider à repérer les pollutions. Prends soin de toi !"
        : 'Super session dans une eau propre !') +
        (earned ? ` +${earned} jetons pour toi.` : '') +
        rankMsg,
    );
    $('done-card').focus();
  });
});
