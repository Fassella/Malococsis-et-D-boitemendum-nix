/* Page « Mes sessions » : GET /api/sessions */
App.ready.then(async () => {
  if (!App.requireAuth()) return;
  let list;
  try { list = await API.get('/api/sessions'); } catch (e) { App.showAlert(document.getElementById('alert'), 'bad', e.message); return; }
  const minutes = list.reduce((a, s) => a + s.duration_min, 0);
  const polluted = list.filter((s) => s.pollutions.length).length;
  const spots = new Set(list.map((s) => s.spot_id)).size;
  const rated = list.filter((s) => s.water_rating != null);
  const avg = rated.length ? (rated.reduce((a, s) => a + s.water_rating, 0) / rated.length).toFixed(1).replace('.', ',') + ' / 5' : '—';
  const stat = (v, l) => `<div class="card stat"><div class="value">${v}</div><div class="label">${l}</div></div>`;
  document.getElementById('stats').innerHTML =
    stat(list.length, 'sessions déclarées') + stat(Math.round(minutes / 60), 'heures surfées') +
    stat(spots, 'spots différents') + stat(list.length ? Math.round(polluted / list.length * 100) + ' %' : '—', 'sessions avec pollution') +
    stat(avg, 'note moyenne de l\'eau');

  const el = document.getElementById('list');
  if (!list.length) {
    el.innerHTML = `<div class="empty">${App.Seal.svg('sleep')}<h3>Aucune session pour l'instant</h3>
      <p>Votre première déclaration réveillera Phoquinette, et vous rapportera des jetons.</p>
      <a class="btn btn-accent" href="session-new.html">Déclarer ma première session ${App.icon('arrowRight', 'ico-after')}</a></div>`;
    return;
  }
  const tags = (s) => s.pollutions.length
    ? s.pollutions.map((t) => `<span class="tag tag-${App.esc(t)}">${App.esc(App.POLLUTION_LABELS[t] || t)}</span>`).join('')
    : '<span class="tag" style="background:var(--c-ok-bg);color:var(--c-ok)">Rien signalé</span>';
  const water = (r) => (r == null ? '<span class="hint">—</span>' : `<span class="water w${r}" title="${App.WATER_LABELS[r]}">${r}/5</span> <span class="hint">${App.WATER_LABELS[r]}</span>`);
  el.innerHTML = `<div class="table-wrap"><table>
    <caption class="sr-only">Historique de mes sessions, de la plus récente à la plus ancienne</caption>
    <thead><tr><th scope="col">Date</th><th scope="col">Spot</th><th scope="col">Durée</th><th scope="col">Eau</th><th scope="col">Pollutions</th><th scope="col">Symptômes</th></tr></thead>
    <tbody>${list.map((s) => `<tr>
      <td>${App.fmtDate(s.date)}${s.start_time && s.end_time ? `<br><span class="hint">${s.start_time} – ${s.end_time}</span>` : ''}</td>
      <td>${App.esc(s.spot_name)}<br><span class="hint">${App.esc(s.city)}</span></td>
      <td>${App.fmtDuration(s.duration_min)}</td>
      <td>${water(s.water_rating)}</td>
      <td>${tags(s)}</td>
      <td>${App.esc(s.symptoms) || '<span class="hint">—</span>'}</td></tr>`).join('')}</tbody></table></div>`;
});
