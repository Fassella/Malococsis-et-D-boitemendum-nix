import { getDatabase } from './db/database.js';
import { fail } from './auth.js';

// Mesure d'audience interne exemptée CNIL :
// - Aucun cookie lu ou déposé, aucune adresse IP, aucun User-Agent, aucun identifiant utilisateur.
// - Uniquement des compteurs agrégés par page/jour et les 30 derniers passages horodatés (visite témoin).
const RECENT_LIMIT = 30;

export function todayParis() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
}

export function normalizePage(raw) {
  if (typeof raw !== 'string') fail(400, 'page doit être une chaîne');
  let clean = raw.trim().split(/[?#]/)[0].toLowerCase();
  if (!clean.startsWith('/') || clean.length > 60 || clean.includes('..') || clean.includes('//')) {
    fail(400, 'page invalide');
  }
  if (!/^\/[a-z0-9._-]*$/.test(clean)) {
    fail(400, 'page contient des caractères non autorisés');
  }
  if (clean === '/index.html') clean = '/';
  return clean;
}

export const audienceRoutes = {
  async 'POST /api/audience/hit'({ body }) {
    const page = normalizePage(body.page ?? '/');
    const day = todayParis();
    const db = getDatabase();
    db.transaction(() => {
      db.prepare(
        `INSERT INTO audience_daily (day, page, views, last_hit_at)
         VALUES (?, ?, 1, datetime('now'))
         ON CONFLICT (day, page) DO UPDATE SET
           views = views + 1,
           last_hit_at = datetime('now')`,
      ).run(day, page);
      db.prepare("INSERT INTO audience_recent (page, visited_at) VALUES (?, datetime('now'))").run(page);
      db.prepare(
        `DELETE FROM audience_recent
         WHERE id NOT IN (SELECT id FROM audience_recent ORDER BY id DESC LIMIT ?)`,
      ).run(RECENT_LIMIT);
      db.prepare("DELETE FROM audience_daily WHERE day < date('now', '-13 months')").run();
    })();
    return { status: 201, body: { ok: true, page, day } };
  },

  async 'GET /api/audience'() {
    const day = todayParis();
    const db = getDatabase();
    const allTime = db.prepare('SELECT COALESCE(SUM(views), 0) AS n FROM audience_daily').get().n;
    const today = db.prepare('SELECT COALESCE(SUM(views), 0) AS n FROM audience_daily WHERE day = ?').get(day).n;
    const pagesTracked = db.prepare('SELECT COUNT(DISTINCT page) AS n FROM audience_daily').get().n;

    const byPage = db
      .prepare(
        `SELECT page,
                SUM(views) AS totalViews,
                SUM(CASE WHEN day = ? THEN views ELSE 0 END) AS todayViews,
                MAX(last_hit_at) AS lastHitAt
         FROM audience_daily
         GROUP BY page
         ORDER BY totalViews DESC, page ASC`,
      )
      .all(day);

    const byDay = db
      .prepare(
        `SELECT day, SUM(views) AS views
         FROM audience_daily
         GROUP BY day
         ORDER BY day DESC
         LIMIT 30`,
      )
      .all();

    const recent = db
      .prepare('SELECT page, visited_at AS visitedAt FROM audience_recent ORDER BY id DESC LIMIT ?')
      .all(RECENT_LIMIT);

    return {
      body: {
        privacy: {
          exempted: true,
          cookiesUsed: false,
          ipCollected: false,
          userAgentCollected: false,
          userIdLinked: false,
          optOutAvailable: true,
        },
        today: day,
        totals: { allTime, today, pagesTracked },
        byPage,
        byDay,
        recent,
      },
    };
  },
};
