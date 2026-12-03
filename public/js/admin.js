/* Espace Surfrider (admin) : GET /api/admin/stats, GET /api/admin/export.csv */
App.ready.then(async () => {
  if (!App.requireAuth('admin')) return;
  const $ = (id) => document.getElementById(id);
  const { esc, fmtNumber } = App;
  const form = $('filters');
  // Rampe à une teinte : plus c'est foncé, plus l'eau est jugée sale.
  const RAMP = ['#7a1a0c', '#b8321d', '#e46a4e', '#f6a98f', '#fde0d6']; // note 1 -> 5
  const rampColor = (r) =>
    r == null ? '#c5cbd8' : RAMP[Math.min(4, Math.max(0, Math.round(r) - 1))];
  const rating = (r) => (r == null ? '—' : fmtNumber(r, 1) + ' / 5');

  try {
    const spots = await API.get('/api/spots');
    $('f-spot').insertAdjacentHTML(
      'beforeend',
      spots.map((s) => `<option value="${s.id}">${esc(s.name)} (${esc(s.city)})</option>`).join(''),
    );
  } catch (e) {
    App.showAlert($('alert'), 'bad', e.message);
  }

  function query() {
    const q = new URLSearchParams();
    [
      ['spot_id', 'f-spot'],
      ['from', 'f-from'],
      ['to', 'f-to'],
    ].forEach(([k, id]) => {
      if ($(id).value) q.set(k, $(id).value);
    });
    return q.toString() ? '?' + q : '';
  }

  function bars(el, rows, label) {
    if (!rows.length) {
      el.innerHTML = '<li class="hint">Aucun signalement.</li>';
      return;
    }
    const max = Math.max(1, ...rows.map((r) => r.count));
    el.innerHTML = rows
      .slice(0, 8)
      .map(
        (r) => `<li>
      <span>${esc(label(r))}</span><span class="bar" style="width:${(r.count / max) * 100}%" aria-hidden="true"></span>
      <span class="n">${r.count}<span class="sr-only"> signalement${r.count > 1 ? 's' : ''}</span></span></li>`,
      )
      .join('');
  }

  async function refresh() {
    let st;
    try {
      st = await API.get('/api/admin/stats' + query());
    } catch (e) {
      App.showAlert($('alert'), 'bad', e.message);
      return;
    }
    App.showAlert($('alert'), '', '');
    const t = st.totals;
    const kpi = (v, l) =>
      `<div class="card stat"><div class="value">${v}</div><div class="label">${l}</div></div>`;
    $('kpis').innerHTML =
      kpi(t.sessions, 'sessions déclarées') +
      kpi(t.surfers, 'surfeurs') +
      kpi(Math.round(t.total_duration_min / 60), "heures dans l'eau") +
      kpi(
        t.sessions ? Math.round((t.sessions_with_pollution / t.sessions) * 100) + ' %' : '—',
        'sessions avec pollution',
      ) +
      kpi(t.sessions_with_symptoms, 'sessions avec symptômes') +
      kpi(rating(t.avg_water_rating), "note moyenne de l'eau");

    bars($('by-type'), st.by_pollution_type, (r) => App.POLLUTION_LABELS[r.type] || r.type);
    bars(
      $('by-symptom'),
      st.symptoms,
      (r) => r.symptom.charAt(0).toUpperCase() + r.symptom.slice(1),
    );
    renderMap(st.by_spot);
    $('by-spot').innerHTML = st.by_spot.length
      ? `<table>
      <thead><tr><th scope="col">Spot</th><th scope="col">Ville</th><th scope="col">Sessions</th><th scope="col">Heures</th><th scope="col">Pollutions signalées</th><th scope="col">Note de l'eau</th></tr></thead>
      <tbody>${st.by_spot
        .map(
          (
            s,
          ) => `<tr><td>${esc(s.name)}</td><td>${esc(s.city)}</td><td>${s.sessions}</td><td>${Math.round(s.total_duration_min / 60)}</td>
        <td>${s.pollutions}</td><td>${rating(s.avg_water_rating)}</td></tr>`,
        )
        .join('')}</tbody></table>`
      : `<div class="empty"><span class="ico-disc navy">${App.icon('magnifier')}</span><h3>Aucune session</h3><p>Aucune déclaration ne correspond à ces filtres. Élargissez la période ou choisissez un autre spot.</p></div>`;
    $('export').href = '/api/admin/export.csv' + query();
  }

  /* Carte SVG légère (pas de Leaflet, pour la sobriété) : côte atlantique simplifiée */
  function renderMap(bySpot) {
    const pts = bySpot.filter((s) => s.latitude != null && s.longitude != null);
    const box = { lonMin: -5.3, lonMax: 0.6, latMin: 43.1, latMax: 50 };
    const W = 520,
      H = 560;
    const k = Math.cos((46.5 * Math.PI) / 180);
    const scale = Math.min(W / ((box.lonMax - box.lonMin) * k), H / (box.latMax - box.latMin));
    const P = (lon, lat) => [
      +((lon - box.lonMin) * k * scale).toFixed(1),
      +((box.latMax - lat) * scale).toFixed(1),
    ];
    const coast = [
      [-1.78, 43.36],
      [-1.45, 43.6],
      [-1.25, 44.6],
      [-1.17, 45.2],
      [-1.05, 45.6],
      [-1.2, 46.2],
      [-1.85, 46.7],
      [-2.15, 47.0],
      [-2.5, 47.3],
      [-3.1, 47.5],
      [-3.7, 47.8],
      [-4.35, 47.8],
      [-4.75, 48.05],
      [-4.75, 48.4],
      [-4.2, 48.65],
      [-3.0, 48.82],
      [-2.2, 48.6],
      [-1.6, 48.65],
      [-1.6, 49.2],
      [-1.95, 49.72],
      [-1.25, 49.65],
      [-1.1, 49.35],
      [-0.2, 49.3],
      [0.15, 49.5],
      [0.6, 49.85],
    ];
    const land =
      'M' +
      coast.map((c) => P(c[0], c[1]).join(' ')).join('L') +
      `L${W} 0L${W} ${H}L${P(-1.78, 43.1).join(' ')}Z`;
    const maxSessions = Math.max(1, ...pts.map((p) => p.sessions));
    const labelled = [];
    let unlabelled = 0;
    const dots = pts
      .slice()
      .sort((a, b) => b.sessions - a.sessions)
      .map((p) => {
        const [x, y] = P(p.longitude, p.latitude);
        const r = 6 + 10 * Math.sqrt(p.sessions / maxSessions);
        const note = p.avg_water_rating == null ? 'pas de note' : rating(p.avg_water_rating);
        const showLabel = !labelled.some(
          ([lx, ly]) => Math.abs(lx - x) < 120 && Math.abs(ly - y) < 16,
        );
        if (showLabel) labelled.push([x, y]);
        else unlabelled++;
        return `<g tabindex="0" role="img" aria-label="${esc(p.name)} : ${p.sessions} sessions, eau ${note}">
        <title>${esc(p.name)} (${esc(p.city)}) : ${p.sessions} sessions, eau ${note}</title>
        <circle cx="${x}" cy="${y}" r="${r.toFixed(1)}" fill="${rampColor(p.avg_water_rating)}" stroke="#fff" stroke-width="2"/>
        ${showLabel ? `<text x="${x + r + 4}" y="${y + 4}" font-size="11" fill="#141c33" paint-order="stroke" stroke="#eef1e6" stroke-width="3">${esc(p.name)} · ${note}</text>` : ''}</g>`;
      })
      .join('');
    // Légende en haut à gauche, sur l'océan, loin des spots.
    const legend =
      `<rect x="4" y="4" width="186" height="78" rx="6" fill="#fff" opacity=".9"/>
      <text x="12" y="20" font-size="11" fill="#141c33">Note moyenne de l'eau</text>` +
      RAMP.map(
        (c, i) =>
          `<rect x="${12 + i * 34}" y="27" width="32" height="12" fill="${c}"/><text x="${28 + i * 34}" y="52" font-size="10" text-anchor="middle" fill="#4a5677">${i + 1}</text>`,
      ).join('') +
      '<text x="12" y="72" font-size="9.5" fill="#4a5677">1 très sale · 5 très propre</text>';
    const notes =
      (unlabelled
        ? `<p class="hint">${unlabelled} spot${unlabelled > 1 ? 's' : ''} proche${unlabelled > 1 ? 's' : ''} sans étiquette : survolez les points ou voyez le tableau ci-dessous.</p>`
        : '') +
      (bySpot.length > pts.length
        ? `<p class="hint">${bySpot.length - pts.length} spot(s) sans coordonnées ne figurent pas sur la carte.</p>`
        : '');
    $('map').innerHTML =
      notes +
      `<svg class="map-svg" viewBox="0 0 ${W} ${H}" role="group" aria-label="Carte des spots de la côte atlantique">
      <path d="${land}" fill="#eef1e6" stroke="#9fb3a0"/>${dots}${legend}</svg>`;
  }

  // En mode démo, le CSV est fabriqué dans le navigateur (pas de serveur pour servir le lien).
  $('export').addEventListener('click', async (e) => {
    if (!API.isMock()) return;
    e.preventDefault();
    App.download(
      await API.get('/api/admin/export.csv' + query()),
      'surfrider-sessions.csv',
      'text/csv;charset=utf-8',
    );
  });

  form.addEventListener('change', refresh);
  form.addEventListener('reset', () => setTimeout(refresh));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    refresh();
  });
  refresh();
});
