/* Tableau de bord Surfrider : stats, graphiques, carte, export CSV (Front 2) */
App.ready.then(async () => {
  if (!App.requireAuth('admin')) return;
  const $ = (id) => document.getElementById(id);
  const esc = App.esc;
  const form = $('filters');
  // Rampe séquentielle (une teinte, clair -> foncé) pour le taux de pollution.
  const RAMP = ['#fde0d6', '#f6a98f', '#e46a4e', '#b8321d', '#7a1a0c'];
  const rampColor = (r) => RAMP[Math.min(RAMP.length - 1, Math.floor(r * RAMP.length))];
  const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

  let spots = [];
  try {
    spots = await API.get('/api/spots');
    $('f-spot').innerHTML += spots.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  } catch (e) { App.showAlert($('alert'), 'bad', e.message); }

  const query = () => {
    const q = new URLSearchParams();
    [['spot', 'f-spot'], ['type', 'f-type'], ['from', 'f-from'], ['to', 'f-to']].forEach(([k, id]) => { if ($(id).value) q.set(k, $(id).value); });
    return q.toString() ? '?' + q : '';
  };

  async function refresh() {
    let st;
    try { st = await API.get('/api/admin/stats' + query()); } catch (e) { App.showAlert($('alert'), 'bad', e.message); return; }
    App.showAlert($('alert'), '', '');
    const polluted = st.bySpot.reduce((a, s) => a + s.polluted, 0);
    const kpi = (v, l) => `<div class="card stat" style="margin:0"><div class="value">${v}</div><div class="label">${l}</div></div>`;
    $('kpis').innerHTML = kpi(st.total, 'sessions déclarées') + kpi(st.hours, 'heures dans l\'eau') +
      kpi(st.total ? Math.round(polluted / st.total * 100) + ' %' : '—', 'sessions avec pollution') + kpi(st.symptoms ?? '—', 'sessions avec symptômes');

    const maxT = Math.max(1, ...Object.values(st.byType));
    $('by-type').innerHTML = Object.entries(st.byType).map(([t, n]) =>
      `<li title="${App.POLLUTION_LABELS[t]} : ${n} signalement${n > 1 ? 's' : ''}"><span>${App.POLLUTION_LABELS[t]}</span><span class="bar" style="width:${n / maxT * 100}%"></span><span class="n">${n}</span></li>`).join('');

    renderMonths(st.byMonth);
    renderMap(st.bySpot);
    $('by-spot').innerHTML = st.bySpot.length ? `<table>
      <thead><tr><th scope="col">Spot</th><th scope="col">Ville</th><th scope="col">Sessions</th><th scope="col">Avec pollution</th><th scope="col">Taux</th></tr></thead>
      <tbody>${st.bySpot.map((s) => `<tr><td>${esc(s.spot && s.spot.name)}</td><td>${esc(s.spot && s.spot.city)}</td><td>${s.count}</td><td>${s.polluted}</td><td>${Math.round(s.polluted / s.count * 100)} %</td></tr>`).join('')}</tbody></table>`
      : `<div class="empty"><span class="ico-disc navy">${App.icon('magnifier')}</span><h3>Aucune session</h3><p>Aucune déclaration ne correspond à ces filtres. Élargissez la période ou choisissez un autre spot.</p></div>`;
    $('export').href = '/api/admin/export.csv' + query();
  }

  /* Colonnes par mois (SVG, une seule série ; info-bulle au survol / focus) */
  function renderMonths(rows) {
    if (!rows.length) { $('by-month').innerHTML = '<p class="hint">Aucune donnée.</p>'; return; }
    const W = 520, H = 200, pad = 28, bw = (W - pad) / rows.length;
    const max = Math.max(...rows.map((r) => r.count));
    const label = (m) => MONTHS[Number(m.slice(5, 7)) - 1] + ' ' + m.slice(2, 4);
    const grid = [0.5, 1].map((f) => `<line x1="${pad}" x2="${W}" y1="${H - 20 - (H - 40) * f}" y2="${H - 20 - (H - 40) * f}" stroke="#dde3f1"/><text x="${pad - 4}" y="${H - 16 - (H - 40) * f}" text-anchor="end" font-size="10" fill="#4a5677">${Math.round(max * f)}</text>`).join('');
    const bars = rows.map((r, i) => {
      const h = (H - 40) * r.count / max, x = pad + i * bw + 2, y = H - 20 - h, w = Math.max(4, bw - 4);
      return `<g tabindex="0" role="img" aria-label="${label(r.month)} : ${r.count} sessions dont ${r.polluted} avec pollution">
        <title>${label(r.month)} : ${r.count} sessions, ${r.polluted} avec pollution</title>
        <rect x="${x - 2}" y="20" width="${w + 4}" height="${H - 40}" fill="transparent"/>
        <path d="M${x} ${H - 20}V${y + 4}q0 -4 4 -4h${w - 8}q4 0 4 4V${H - 20}z" fill="#1F47AC"/>
        <text x="${x + w / 2}" y="${H - 6}" text-anchor="middle" font-size="10" fill="#4a5677">${label(r.month)}</text></g>`;
    }).join('');
    $('by-month').innerHTML = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" aria-label="Nombre de sessions par mois">${grid}${bars}<line x1="${pad}" x2="${W}" y1="${H - 20}" y2="${H - 20}" stroke="#4a5677"/></svg>`;
  }

  /* Carte SVG légère (pas de Leaflet : sobriété RAM) : côte atlantique simplifiée */
  function renderMap(bySpot) {
    const pts = bySpot.filter((s) => s.spot && s.spot.lat != null);
    const box = { lonMin: -5.3, lonMax: 0.6, latMin: 43.1, latMax: 50 };
    const W = 520, H = 560;
    const k = Math.cos(46.5 * Math.PI / 180);
    const sx = W / ((box.lonMax - box.lonMin) * k), sy = H / (box.latMax - box.latMin), s = Math.min(sx, sy);
    const P = (lon, lat) => [((lon - box.lonMin) * k * s).toFixed(1), ((box.latMax - lat) * s).toFixed(1)];
    const coast = [[-1.78, 43.36], [-1.45, 43.6], [-1.25, 44.6], [-1.17, 45.2], [-1.05, 45.6], [-1.2, 46.2], [-1.85, 46.7], [-2.15, 47.0],
      [-2.5, 47.3], [-3.1, 47.5], [-3.7, 47.8], [-4.35, 47.8], [-4.75, 48.05], [-4.75, 48.4], [-4.2, 48.65], [-3.0, 48.82], [-2.2, 48.6],
      [-1.6, 48.65], [-1.6, 49.2], [-1.95, 49.72], [-1.25, 49.65], [-1.1, 49.35], [-0.2, 49.3], [0.15, 49.5], [0.6, 49.85]];
    const land = 'M' + coast.map((c) => P(c[0], c[1]).join(' ')).join('L') + `L${W} 0L${W} ${H}L${P(-1.78, 43.1).join(' ')}Z`;
    const maxC = Math.max(1, ...pts.map((p) => p.count));
    // Étiquettes sélectives : on n'étiquette que le spot le plus fréquenté d'une zone dense.
    const placed = [];
    let hidden = 0;
    const dots = pts.slice().sort((a, b) => b.count - a.count).map((p) => {
      const [x, y] = P(p.spot.lon, p.spot.lat), rate = p.polluted / p.count, r = 6 + 10 * Math.sqrt(p.count / maxC);
      const pct = Math.round(rate * 100);
      const showLabel = !placed.some(([px, py]) => Math.abs(px - x) < 120 && Math.abs(py - y) < 16);
      if (showLabel) placed.push([+x, +y]); else hidden++;
      return `<g tabindex="0" role="img" aria-label="${esc(p.spot.name)} : ${p.count} sessions, ${pct} % avec pollution">
        <title>${esc(p.spot.name)} (${esc(p.spot.city)}) : ${p.count} sessions, ${pct} % avec pollution</title>
        <circle cx="${x}" cy="${y}" r="${r.toFixed(1)}" fill="${rampColor(rate)}" stroke="#fff" stroke-width="2"/>
        ${showLabel ? `<text x="${+x + r + 4}" y="${+y + 4}" font-size="11" fill="#141c33" paint-order="stroke" stroke="#eef1e6" stroke-width="3">${esc(p.spot.name)} · ${pct} %</text>` : ''}</g>`;
    }).join('');
    const legend = RAMP.map((c, i) => `<rect x="${10 + i * 34}" y="${H - 30}" width="32" height="12" fill="${c}"/>`).join('') +
      `<text x="10" y="${H - 36}" font-size="11" fill="#141c33">Part des sessions polluées</text><text x="10" y="${H - 6}" font-size="10" fill="#4a5677">0 %</text><text x="${10 + RAMP.length * 34}" y="${H - 6}" font-size="10" text-anchor="end" fill="#4a5677">100 %</text>`;
    const note = hidden ? `<p class="hint">${hidden} spot${hidden > 1 ? 's' : ''} proche${hidden > 1 ? 's' : ''} sans étiquette : survolez les points ou voyez le tableau ci-dessous.</p>` : '';
    $('map').innerHTML = note + `<svg class="map-svg" viewBox="0 0 ${W} ${H}" style="max-width:560px;display:block;margin:auto" aria-label="Carte des spots de la côte atlantique">
      <path d="${land}" fill="#eef1e6" stroke="#9fb3a0"/>${dots}${legend}</svg>`;
  }

  /* Export : en mode démo, on génère le CSV côté client */
  $('export').addEventListener('click', async (e) => {
    if (!API.isMock()) return;
    e.preventDefault();
    const csv = await API.get('/api/admin/export.csv' + query());
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })), download: 'surfwatch-sessions.csv' });
    document.body.append(a); a.click(); a.remove();
  });

  form.addEventListener('change', refresh);
  form.addEventListener('reset', () => setTimeout(refresh));
  form.addEventListener('submit', (e) => { e.preventDefault(); refresh(); });
  refresh();
});
