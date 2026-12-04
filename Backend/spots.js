import { getDatabase } from './db/database.js';
import { fail } from './auth.js';

// Stats par spot : nombre de sessions et note moyenne de l'eau (1 très sale, 5 très propre).
const SPOT_SELECT = `
  SELECT sp.id, sp.name, sp.city, sp.latitude, sp.longitude,
         COUNT(se.id) AS sessions_count,
         ROUND(AVG(se.water_rating), 1) AS avg_water_rating
  FROM spots sp LEFT JOIN sessions se ON se.spot_id = sp.id`;

export const spotRoutes = {
  async 'GET /api/spots'() {
    return { body: getDatabase().prepare(`${SPOT_SELECT} GROUP BY sp.id ORDER BY sp.name`).all() };
  },

  async 'GET /api/spots/:id'({ params }) {
    const db = getDatabase();
    const spot = db.prepare(`${SPOT_SELECT} WHERE sp.id = ? GROUP BY sp.id`).get(params.id);
    if (!spot) fail(404, 'Spot introuvable');
    spot.pollutions = db
      .prepare(`
        SELECT sp.type, COUNT(*) AS count
        FROM session_pollutions sp JOIN sessions se ON se.id = sp.session_id
        WHERE se.spot_id = ? GROUP BY sp.type ORDER BY count DESC`)
      .all(params.id);
    spot.recent_ratings = db
      .prepare(`
        SELECT se.date, se.water_rating, se.duration_min,
               (SELECT json_group_array(type) FROM session_pollutions WHERE session_id = se.id) AS pollutions
        FROM sessions se
        WHERE se.spot_id = ? AND se.water_rating IS NOT NULL
        ORDER BY se.date DESC, se.id DESC
        LIMIT 5`)
      .all(params.id)
      .map((r) => ({ ...r, pollutions: JSON.parse(r.pollutions) }));
    return { body: spot };
  },
};
