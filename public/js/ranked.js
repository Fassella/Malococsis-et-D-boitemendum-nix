/* Classement Ranked : progression Cuivre -> Bronze -> Argent -> Gold -> Émeraude -> Champion. */
App.ready.then(async (user) => {
  const $ = (id) => document.getElementById(id);
  const { esc, fmtDate } = App;
  const SOURCE_LABELS = {
    session: 'Session déclarée',
    slot: 'Gain machine à sous',
    bet: 'Pari gagné',
    bonus: 'Bonus',
  };

  function renderLadder(activeRankId) {
    $('ranked-ladder').innerHTML = App.RANKS.map((r) => {
      const isCurrent = r.id === activeRankId;
      return `<div class="ladder-tier rank-${r.id}${isCurrent ? ' is-current' : ''}">
        ${App.rankShield(r.id, 34)}
        <strong>${esc(r.label)}</strong>
        <span>${r.minPoints} pts</span>
        ${isCurrent ? '<small class="tier-tag">Ton rang</small>' : ''}
      </div>`;
    }).join('');
  }

  let activeRankId = null;

  if (user) {
    try {
      const me = await API.get('/api/ranked/me');
      activeRankId = me.rank.id;
      App.setRank(me);
      const nextText = me.nextRank
        ? `Encore <strong>${me.pointsToNext} pts</strong> pour passer <strong>${esc(me.nextRank.label)}</strong>`
        : 'Rang maximal atteint : Champion';
      const recentHtml =
        me.recent && me.recent.length
          ? `<div class="mt"><h3>Derniers gains de points</h3><ul class="rank-recent">${me.recent
              .slice(0, 6)
              .map(
                (h) =>
                  `<li><span>${esc(SOURCE_LABELS[h.source] || h.source)} · <small>${fmtDate(h.created_at)}</small></span><strong>+${h.points} pts</strong></li>`,
              )
              .join('')}</ul></div>`
          : '';
      $('my-rank-card').innerHTML = `
        <div class="my-rank-head">
          <div class="my-rank-badge">${App.rankShield(me.rank.id, 52)}</div>
          <div class="my-rank-info">
            <div class="row row-between">
              <div>
                <span class="hint">Rang actuel de ${esc(me.username)}</span>
                <h2>${esc(me.rank.label)}</h2>
              </div>
              <div class="my-rank-pts"><strong>${me.points}</strong><span>pts Ranked</span></div>
            </div>
            <div class="rank-progress"><i style="width:${me.progressPct}%;background:${me.rank.color}"></i></div>
            <p class="hint mt-sm">${nextText}</p>
          </div>
        </div>
        ${recentHtml}`;
    } catch (err) {
      App.showAlert($('alert'), 'bad', err.message);
      $('my-rank-card').innerHTML = '<p class="hint">Impossible de charger ton rang.</p>';
    }
  } else {
    $('my-rank-card').innerHTML = `
      <div class="row row-between">
        <div>
          <h2>Rejoins le classement Ranked</h2>
          <p class="hint">Connecte-toi pour suivre ton rang de Cuivre à Champion et marquer des points.</p>
        </div>
        <a class="btn btn-accent" href="login.html">Connexion</a>
      </div>`;
  }

  renderLadder(activeRankId);

  try {
    const data = await API.get('/api/ranked/leaderboard');
    const list = data.leaderboard || [];
    $('leaderboard').innerHTML = list.length
      ? list
          .map((row) => {
            const isMe = user && row.username.toLowerCase() === user.username.toLowerCase();
            const topCls = row.position <= 3 ? ` is-top-${row.position}` : '';
            return `<li class="lb-row${topCls}${isMe ? ' is-me' : ''}">
              <span class="lb-pos">#${row.position}</span>
              <span class="lb-user">${esc(row.username)}${isMe ? ' <small>(toi)</small>' : ''}</span>
              <span class="rank-badge rank-${row.rank.id}">${App.rankShield(row.rank.id, 15)}<span>${esc(row.rank.label)}</span></span>
              <strong class="lb-pts">${row.points} pts</strong>
            </li>`;
          })
          .join('')
      : '<li class="hint">Aucun joueur classé pour le moment.</li>';
  } catch (err) {
    $('leaderboard').innerHTML = `<li class="hint">${esc(err.message)}</li>`;
  }
});
