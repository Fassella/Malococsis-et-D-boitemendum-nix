import { getDatabase } from './db/database.js';
import { currentUser, fail } from './auth.js';

function requireAdmin(req) {
  const user = currentUser(req) ?? fail(401, 'Non connecté');
  if (user.role !== 'admin') fail(403, 'Réservé aux administrateurs Surfrider');
  return user;
}

// Filtres communs : ?from=AAAA-MM-JJ&to=AAAA-MM-JJ&spot_id=N, tous facultatifs.
function parseFilters(url) {
  const from = url.searchParams.get('from') || null;
  const to = url.searchParams.get('to') || null;
  const spotParam = url.searchParams.get('spot_id') || null;
  for (const [name, value] of [['from', from], ['to', to]]) {
    if (value !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)))) {
      fail(400, `${name} invalide : format AAAA-MM-JJ`);
    }
  }
  if (from && to && from > to) fail(400, 'from doit être avant to');
  if (spotParam !== null && !/^\d+$/.test(spotParam)) fail(400, 'spot_id doit être un entier');
  const spot_id = spotParam && Number(spotParam);

  const clauses = [];
  const args = [];
  if (from) clauses.push('se.date >= ?') && args.push(from);
  if (to) clauses.push('se.date <= ?') && args.push(to);
  if (spot_id) clauses.push('se.spot_id = ?') && args.push(spot_id);
  return { filters: { from, to, spot_id }, where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', args };
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const s = String(value);
  // Guillemets si besoin, et apostrophe devant =, +, - ou @ pour éviter l'injection de formules dans Excel.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const statsRoutes = {
  async 'GET /api/admin/stats'({ req, url }) {
    requireAdmin(req);
    const { filters, where, args } = parseFilters(url);
    const db = getDatabase();
    // pc = nombre de pollutions signalées par session
    const FROM = `FROM sessions se JOIN spots sp ON sp.id = se.spot_id
      LEFT JOIN (SELECT session_id, COUNT(*) AS n FROM session_pollutions GROUP BY session_id) pc ON pc.session_id = se.id`;

    const totals = db.prepare(`
      SELECT COUNT(*) AS sessions,
             COUNT(DISTINCT se.user_id) AS surfers,
             COALESCE(SUM(se.duration_min), 0) AS total_duration_min,
             ROUND(AVG(se.water_rating), 1) AS avg_water_rating,
             COALESCE(SUM(pc.n IS NOT NULL), 0) AS sessions_with_pollution,
             COALESCE(SUM(se.symptoms IS NOT NULL), 0) AS sessions_with_symptoms
      ${FROM} ${where}`).get(...args);

    const bySpot = db.prepare(`
      SELECT sp.id AS spot_id, sp.name, sp.city, sp.latitude, sp.longitude,
             COUNT(*) AS sessions,
             SUM(se.duration_min) AS total_duration_min,
             ROUND(AVG(se.water_rating), 1) AS avg_water_rating,
             COALESCE(SUM(pc.n), 0) AS pollutions
      ${FROM} ${where}
      GROUP BY sp.id ORDER BY sessions DESC, sp.name`).all(...args);

    const byPollutionType = db.prepare(`
      SELECT p.type, COUNT(*) AS count
      FROM session_pollutions p JOIN sessions se ON se.id = p.session_id JOIN spots sp ON sp.id = se.spot_id
      ${where} GROUP BY p.type ORDER BY count DESC, p.type`).all(...args);

    const symptoms = db.prepare(`
      SELECT LOWER(TRIM(se.symptoms)) AS symptom, COUNT(*) AS count
      FROM sessions se ${where ? `${where} AND` : 'WHERE'} se.symptoms IS NOT NULL
      GROUP BY symptom ORDER BY count DESC, symptom`).all(...args);

    return { body: { filters, totals, by_spot: bySpot, by_pollution_type: byPollutionType, symptoms } };
  },

  // Une ligne par session, sans pseudo ni identifiant de surfeur (données anonymisées pour Surfrider).
  async 'GET /api/admin/export.csv'({ req, url }) {
    requireAdmin(req);
    const { where, args } = parseFilters(url);
    const rows = getDatabase().prepare(`
      SELECT se.id, se.date, sp.name AS spot, sp.city, se.duration_min, se.water_rating,
             (SELECT GROUP_CONCAT(type, '|') FROM session_pollutions WHERE session_id = se.id) AS pollutions,
             se.symptoms
      FROM sessions se JOIN spots sp ON sp.id = se.spot_id
      ${where} ORDER BY se.date, se.id`).all(...args);

    const header = ['id', 'date', 'spot', 'ville', 'duree_min', 'note_eau', 'pollutions', 'symptomes'];
    const lines = [header, ...rows.map((r) => [r.id, r.date, r.spot, r.city, r.duration_min, r.water_rating, r.pollutions, r.symptoms])]
      .map((cells) => cells.map(csvCell).join(';'));
    // BOM + point-virgule : Excel en français ouvre le fichier directement avec les accents.
    return {
      raw: '﻿' + lines.join('\r\n') + '\r\n',
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="surfrider-sessions-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    };
  },
};
