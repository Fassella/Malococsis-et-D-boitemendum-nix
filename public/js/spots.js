/* État des plages : carte des spots, direction/force des vents (Open-Meteo) et 5 dernières notes. */
App.ready.then(async () => {
  const $ = (id) => document.getElementById(id);
  const { esc, fmtDate, fmtDuration, fmtNumber } = App;
  const alertBox = $('alert');

  let spots = [];
  let selectedId = null;
  let activeWind = null; // { deg, label, strong }
  let detailReq = 0;

  const WATER_CLASS = (r) => {
    if (r == null) return '';
    const n = Math.max(1, Math.min(5, Math.round(r)));
    return 'w' + n;
  };
  const SPOT_COLOR = (r) => {
    if (r == null) return '#8a94ad';
    if (r >= 4) return '#1d7a46';
    if (r >= 3) return '#eac531';
    return '#b3261e';
  };

  function windStrength(kmh) {
    if (kmh == null) return { label: 'Vent indisponible', cls: 'wind-mod', strong: false };
    if (kmh < 15) return { label: 'Vent faible', cls: 'wind-calm', strong: false };
    if (kmh < 30) return { label: 'Vent modéré', cls: 'wind-mod', strong: false };
    if (kmh < 50) return { label: 'Vent fort', cls: 'wind-strong', strong: true };
    return { label: 'Vent très fort', cls: 'wind-gale', strong: true };
  }

  function cardinal(deg) {
    if (deg == null) return '—';
    const dirs = ['Nord', 'Nord-Est', 'Est', 'Sud-Est', 'Sud', 'Sud-Ouest', 'Ouest', 'Nord-Ouest'];
    return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
  }

  function renderWindCompass(deg, speedKmh) {
    const hasDir = deg != null && Number.isFinite(Number(deg));
    // Météo : windDirectionDeg indique d'où vient le vent ; la flèche pointe dans le sens où il souffle.
    const flowDeg = hasDir ? (Number(deg) + 180) % 360 : 0;
    const color = speedKmh != null && speedKmh >= 30 ? '#b3261e' : '#152751';
    const arrow = hasDir
      ? `<g transform="rotate(${flowDeg} 56 56)">
          <line x1="56" y1="84" x2="56" y2="26" stroke="${color}" stroke-width="4" stroke-linecap="round"/>
          <polygon points="56,16 46,34 66,34" fill="${color}"/>
          <circle cx="56" cy="56" r="4" fill="#eac531" stroke="${color}" stroke-width="2"/>
        </g>`
      : '<text x="56" y="60" text-anchor="middle" font-size="12" fill="#707b96">—</text>';

    return `<svg class="wind-compass" viewBox="0 0 112 112" role="img" aria-label="Boussole du vent : ${hasDir ? cardinal(deg) + ' (' + Math.round(deg) + '°)' : 'inconnue'}">
      <circle cx="56" cy="56" r="48" fill="#ffffff" stroke="#b9bfcd" stroke-width="2"/>
      <circle cx="56" cy="56" r="38" fill="none" stroke="#e4e7ee" stroke-dasharray="3 4"/>
      <text x="56" y="18" text-anchor="middle" font-size="10" font-weight="700" fill="#152751">N</text>
      <text x="97" y="60" text-anchor="middle" font-size="10" font-weight="700" fill="#707b96">E</text>
      <text x="56" y="102" text-anchor="middle" font-size="10" font-weight="700" fill="#707b96">S</text>
      <text x="15" y="60" text-anchor="middle" font-size="10" font-weight="700" fill="#707b96">O</text>
      ${arrow}
    </svg>`;
  }

  function renderMap() {
    const pts = spots.filter((s) => s.latitude != null && s.longitude != null);
    if (!pts.length) {
      $('spots-map').innerHTML = '<p class="hint">Aucune coordonnée disponible.</p>';
      return;
    }
    const box = { lonMin: -5.3, lonMax: 0.6, latMin: 43.1, latMax: 50 };
    const W = 360,
      H = 380;
    const k = Math.cos((46.5 * Math.PI) / 180);
    const scale = Math.min(W / ((box.lonMax - box.lonMin) * k), H / (box.latMax - box.latMin));
    const P = (lon, lat) => [
      +((lon - box.lonMin) * k * scale).toFixed(1),
      +((box.latMax - lat) * scale).toFixed(1),
    ];
    const coast = [
      [-1.78, 43.36], [-1.45, 43.6], [-1.25, 44.6], [-1.17, 45.2], [-1.05, 45.6], [-1.2, 46.2],
      [-1.85, 46.7], [-2.15, 47.0], [-2.5, 47.3], [-3.1, 47.5], [-3.7, 47.8], [-4.35, 47.8],
      [-4.75, 48.05], [-4.75, 48.4], [-4.2, 48.65], [-3.0, 48.82], [-2.2, 48.6], [-1.6, 48.65],
      [-1.6, 49.2], [-1.95, 49.72], [-1.25, 49.65], [-1.1, 49.35], [-0.2, 49.3], [0.15, 49.5], [0.6, 49.85],
    ];
    const land =
      'M' +
      coast.map((c) => P(c[0], c[1]).join(' ')).join('L') +
      `L${W} 0L${W} ${H}L${P(-1.78, 43.1).join(' ')}Z`;

    const dots = pts
      .map((s) => {
        const [x, y] = P(s.longitude, s.latitude);
        const active = s.id === selectedId;
        const r = active ? 9.5 : 6.5;
        let windOverlay = '';
        if (active && activeWind && activeWind.deg != null) {
          const flowDeg = (Number(activeWind.deg) + 180) % 360;
          const arrowCol = activeWind.strong ? '#b3261e' : '#152751';
          windOverlay = `<g transform="translate(${x} ${y}) rotate(${flowDeg})" pointer-events="none">
            <circle r="18" fill="none" stroke="${arrowCol}" stroke-width="1.5" stroke-dasharray="3 3" opacity="0.65"/>
            <line x1="0" y1="15" x2="0" y2="-24" stroke="${arrowCol}" stroke-width="2.5" stroke-linecap="round"/>
            <polygon points="0,-31 -5,-21 5,-21" fill="${arrowCol}"/>
          </g>`;
        }
        const note = s.avg_water_rating == null ? 'pas de note' : `${fmtNumber(s.avg_water_rating, 1)}/5`;
        return `<g data-spot-id="${s.id}" tabindex="0" role="button" aria-label="${esc(s.name)} (${esc(s.city)}) : eau ${note}">
          <title>${esc(s.name)} (${esc(s.city)}) · eau ${note}</title>
          ${windOverlay}
          <circle cx="${x}" cy="${y}" r="${r}" fill="${SPOT_COLOR(s.avg_water_rating)}" stroke="${active ? '#152751' : '#ffffff'}" stroke-width="${active ? 3 : 2}"/>
        </g>`;
      })
      .join('');

    $('spots-map').innerHTML = `<svg class="map-svg" viewBox="0 0 ${W} ${H}" role="group" aria-label="Carte des plages et orientation du vent">
      <path d="${land}" fill="#f9fafd" stroke="#b9bfcd"/>
      ${dots}
      <rect x="8" y="8" width="146" height="52" rx="8" fill="#ffffff" opacity="0.92" stroke="#e4e7ee"/>
      <text x="16" y="25" font-size="10" font-weight="700" fill="#152751">Carte &amp; vents</text>
      <circle cx="22" cy="41" r="4.5" fill="#1d7a46"/><text x="32" y="44" font-size="9.5" fill="#4a5677">Propre</text>
      <circle cx="76" cy="41" r="4.5" fill="#eac531"/><text x="86" y="44" font-size="9.5" fill="#4a5677">Moy.</text>
      <circle cx="118" cy="41" r="4.5" fill="#b3261e"/><text x="128" y="44" font-size="9.5" fill="#4a5677">Sale</text>
    </svg>`;

    $('spots-map')
      .querySelectorAll('[data-spot-id]')
      .forEach((node) => {
        const pick = () => selectSpot(Number(node.dataset.spotId));
        node.addEventListener('click', pick);
        node.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            pick();
          }
        });
      });
  }

  function renderList() {
    $('spots-list').innerHTML = spots
      .map((s) => {
        const active = s.id === selectedId ? ' aria-current="true"' : '';
        const note = s.avg_water_rating == null ? '—' : `${fmtNumber(s.avg_water_rating, 1)}/5`;
        return `<li>
          <button type="button" class="spot-item" data-spot-id="${s.id}"${active}>
            <span><strong>${esc(s.name)}</strong><small>${esc(s.city)} · ${s.sessions_count} avis</small></span>
            <span class="water ${WATER_CLASS(s.avg_water_rating)}">${note}</span>
          </button>
        </li>`;
      })
      .join('');

    $('spots-list')
      .querySelectorAll('[data-spot-id]')
      .forEach((btn) => btn.addEventListener('click', () => selectSpot(Number(btn.dataset.spotId))));
  }

  function qualityBars(avg) {
    const filled = avg == null ? 0 : Math.round(avg);
    const cls = filled >= 4 ? 'on-good' : filled >= 3 ? 'on-mid' : 'on-bad';
    return `<div class="quality-bar" aria-hidden="true">${[1, 2, 3, 4, 5]
      .map((i) => `<i class="${i <= filled ? cls : ''}"></i>`)
      .join('')}</div>`;
  }

  async function selectSpot(id) {
    const base = spots.find((s) => s.id === id);
    if (!base) return;
    selectedId = id;
    activeWind = null;
    renderList();
    renderMap();

    const req = ++detailReq;
    $('spot-detail').innerHTML = `<p class="hint">Chargement des relevés pour ${esc(base.name)}…</p>`;

    const q =
      base.latitude != null
        ? `lat=${base.latitude}&lon=${base.longitude}`
        : 'place=' + encodeURIComponent(base.city);

    const [spotRes, condRes] = await Promise.allSettled([
      API.get('/api/spots/' + id),
      API.get('/api/conditions?' + q),
    ]);
    if (req !== detailReq) return;

    const spot = spotRes.status === 'fulfilled' ? spotRes.value : base;
    const cond = condRes.status === 'fulfilled' ? condRes.value : null;
    const sea = (cond && cond.sea) || {};
    const weather = (cond && cond.weather) || {};
    const wInfo = windStrength(weather.windSpeedKmh);
    activeWind = {
      deg: weather.windDirectionDeg,
      label: wInfo.label,
      strong: wInfo.strong,
    };
    renderMap();

    const avgLabel =
      spot.avg_water_rating == null ? 'Aucune note' : `${fmtNumber(spot.avg_water_rating, 1)} / 5`;
    const coords =
      spot.latitude != null
        ? `${Number(spot.latitude).toFixed(2)}°N · ${Math.abs(Number(spot.longitude)).toFixed(2)}°${Number(spot.longitude) < 0 ? 'O' : 'E'}`
        : '';

    const fmtVal = (n, unit, digits = 1) =>
      n == null ? '—' : `${fmtNumber(n, digits)} ${unit}`;

    const ratings = spot.recent_ratings || [];
    const ratingsHtml = ratings.length
      ? `<ul class="ratings-list">${ratings
          .map((r) => {
            const tags = (r.pollutions || []).length
              ? r.pollutions
                  .map((t) => `<span class="tag tag-${esc(t)}">${esc(App.POLLUTION_LABELS[t] || t)}</span>`)
                  .join('')
              : '<span class="tag tag-ok">Eau sans pollution</span>';
            return `<li class="rating-row">
              <div class="rating-left">
                <span class="water w${r.water_rating}">${r.water_rating}/5</span>
                <div>
                  <strong>${App.WATER_LABELS[r.water_rating] || ''}</strong>
                  <div class="rating-date">${fmtDate(r.date)} · ${fmtDuration(r.duration_min)}</div>
                </div>
              </div>
              <div>${tags}</div>
            </li>`;
          })
          .join('')}</ul>`
      : '<p class="hint">Aucune note de la communauté pour cette plage pour l\'instant.</p>';

    const pollutionsHtml = (spot.pollutions || []).length
      ? `<p class="mt">${spot.pollutions
          .slice(0, 5)
          .map((p) => `<span class="tag tag-${esc(p.type)}">${esc(App.POLLUTION_LABELS[p.type] || p.type)} (${p.count})</span>`)
          .join('')}</p>`
      : '';

    $('spot-detail').innerHTML = `
      <div class="spot-head">
        <div>
          <h2>${esc(spot.name)}</h2>
          <div class="spot-coords">${esc(spot.city)}${coords ? ' · ' + coords : ''}</div>
        </div>
        <div class="spot-score-box">
          <div class="spot-score-val">${avgLabel}</div>
          ${qualityBars(spot.avg_water_rating)}
          <span class="hint">${spot.sessions_count} déclaration${spot.sessions_count > 1 ? 's' : ''}</span>
        </div>
      </div>

      <div class="wind-panel">
        ${renderWindCompass(weather.windDirectionDeg, weather.windSpeedKmh)}
        <div>
          <div class="wind-meta-top">
            <span class="wind-badge ${wInfo.cls}">${wInfo.label}</span>
            <span class="hint">Orientation : <strong>${cardinal(weather.windDirectionDeg)}</strong>${weather.windDirectionDeg != null ? ` (${Math.round(weather.windDirectionDeg)}°)` : ''}</span>
          </div>
          <dl class="wind-metrics">
            <div><dt>Vent</dt><dd>${fmtVal(weather.windSpeedKmh, 'km/h', 0)}</dd></div>
            <div><dt>Rafales</dt><dd>${fmtVal(weather.windGustsKmh, 'km/h', 0)}</dd></div>
            <div><dt>Vagues</dt><dd>${fmtVal(sea.waveHeightM, 'm', 1)}</dd></div>
            <div><dt>Période</dt><dd>${fmtVal(sea.wavePeriodS, 's', 0)}</dd></div>
            <div><dt>Eau</dt><dd>${fmtVal(sea.waterTempC, '°C', 1)}</dd></div>
            <div><dt>Air</dt><dd>${fmtVal(weather.airTempC, '°C', 0)}</dd></div>
          </dl>
          ${cond ? '' : '<p class="hint mt">Conditions météo temporairement indisponibles.</p>'}
        </div>
      </div>

      ${pollutionsHtml}

      <h3>5 dernières notes de la communauté</h3>
      ${ratingsHtml}

      <p class="mt">
        <a class="btn btn-sm" href="session-new.html">Déclarer une session sur cette plage ${App.icon('arrowRight', 'ico-after')}</a>
      </p>`;
  }

  try {
    spots = await API.get('/api/spots');
  } catch (err) {
    return App.showAlert(alertBox, 'bad', err.message);
  }

  if (!spots.length) {
    $('spots-map').innerHTML = '';
    $('spot-detail').innerHTML = '<p class="hint">Aucune plage enregistrée pour le moment.</p>';
    return;
  }

  const wanted = Number(new URLSearchParams(location.search).get('spot'));
  const initial = spots.find((s) => s.id === wanted) || spots[0];
  selectSpot(initial.id);
});
