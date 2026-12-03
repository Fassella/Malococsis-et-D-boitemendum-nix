/* Mes sessions : GET /api/sessions */
App.ready.then(async () => {
  if (!App.requireAuth()) return;
  const { esc } = App;
  let list;
  try {
    list = await API.get('/api/sessions');
  } catch (e) {
    document.getElementById('list').innerHTML = '';
    return App.showAlert(document.getElementById('alert'), 'bad', e.message);
  }

  const minutes = list.reduce((a, s) => a + s.duration_min, 0);
  const polluted = list.filter((s) => s.pollutions.length).length;
  const rated = list.filter((s) => s.water_rating != null);
  const avg = rated.length
    ? App.fmtNumber(rated.reduce((a, s) => a + s.water_rating, 0) / rated.length, 1) + ' / 5'
    : '—';
  const stat = (value, label) =>
    `<div class="card stat"><div class="value">${value}</div><div class="label">${label}</div></div>`;
  document.getElementById('stats').innerHTML =
    stat(list.length, 'sessions déclarées') +
    stat(Math.round(minutes / 60), 'heures surfées') +
    stat(new Set(list.map((s) => s.spot_id)).size, 'spots différents') +
    stat(
      list.length ? Math.round((polluted / list.length) * 100) + ' %' : '—',
      'sessions avec pollution',
    ) +
    stat(avg, "note moyenne de l'eau");

  const el = document.getElementById('list');
  if (!list.length) {
    el.innerHTML = `<div class="empty">${App.Seal.svg('sleep')}<h3>Aucune session pour l'instant</h3>
      <p>Votre première déclaration réveillera Phoquinette, et vous rapportera des jetons.</p>
      <a class="btn btn-accent" href="session-new.html">Déclarer ma première session ${App.icon('arrowRight', 'ico-after')}</a></div>`;
    return;
  }
  const none = '<span class="hint">—</span>';
  const tags = (s) =>
    s.pollutions.length
      ? s.pollutions
          .map((t) => `<span class="tag tag-${esc(t)}">${esc(App.POLLUTION_LABELS[t] || t)}</span>`)
          .join('')
      : '<span class="tag tag-ok">Rien signalé</span>';
  const water = (r) =>
    r == null
      ? none
      : `<span class="water w${r}">${r}/5</span> <span class="hint">${App.WATER_LABELS[r]}</span>`;
  el.innerHTML = `<div class="table-wrap"><table>
    <caption class="sr-only">Historique de mes sessions, de la plus récente à la plus ancienne</caption>
    <thead><tr><th scope="col">Date</th><th scope="col">Spot</th><th scope="col">Durée</th><th scope="col">Eau</th><th scope="col">Pollutions</th><th scope="col">Symptômes</th></tr></thead>
    <tbody>${list
      .map(
        (s) => `<tr>
      <td>${App.fmtDate(s.date)}</td>
      <td>${esc(s.spot_name)}<br><span class="hint">${esc(s.city)}</span></td>
      <td>${App.fmtDuration(s.duration_min)}</td>
      <td>${water(s.water_rating)}</td>
      <td>${tags(s)}</td>
      <td>${s.symptoms ? esc(s.symptoms) : none}</td></tr>`,
      )
      .join('')}</tbody></table></div>`;
});
