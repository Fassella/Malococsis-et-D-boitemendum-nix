/* Tableau de bord public en lecture seule des statistiques d'audience CNIL (GET /api/audience). */
(() => {
  const $ = (id) => document.getElementById(id);

  function fmtParis(isoSqlite) {
    if (!isoSqlite) return '—';
    const d = new Date(String(isoSqlite).replace(' ', 'T') + 'Z');
    if (Number.isNaN(d.getTime())) return String(isoSqlite);
    return d.toLocaleString('fr-FR', {
      timeZone: 'Europe/Paris',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  async function refresh() {
    try {
      const res = await fetch('/api/audience', { credentials: 'omit', cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      $('aud-total').textContent = Number(data.totals?.allTime || 0).toLocaleString('fr-FR');
      $('aud-today').textContent = Number(data.totals?.today || 0).toLocaleString('fr-FR');
      $('aud-day').textContent = data.today || '—';
      $('aud-pages-count').textContent = String(data.totals?.pagesTracked || 0);

      const byPage = data.byPage || [];
      $('aud-by-page').innerHTML = byPage.length
        ? byPage
            .map(
              (r) =>
                `<tr><td><code>${App.esc(r.page)}</code></td><td>${r.todayViews}</td><td><strong>${r.totalViews}</strong></td><td>${App.esc(fmtParis(r.lastHitAt))}</td></tr>`,
            )
            .join('')
        : '<tr><td colspan="4" class="hint">Aucune visite enregistrée pour le moment.</td></tr>';

      const recent = data.recent || [];
      $('aud-recent').innerHTML = recent.length
        ? recent
            .map(
              (r) =>
                `<tr><td>${App.esc(fmtParis(r.visitedAt))}</td><td><code>${App.esc(r.page)}</code></td></tr>`,
            )
            .join('')
        : '<tr><td colspan="2" class="hint">En attente de visite témoin.</td></tr>';
    } catch (err) {
      App.showAlert($('aud-alert'), 'bad', `Impossible de charger les statistiques : ${err.message}`);
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    $('aud-refresh')?.addEventListener('click', refresh);
    refresh();
    setInterval(refresh, 10000);
  });
})();
