import { getDatabase } from './db/database.js';
import { currentUser, fail } from './auth.js';
import { addTokens, SESSION_REWARD } from './tokens.js';
import { addRankPoints, SESSION_RANK_POINTS } from './ranked.js';
import { resolveSpotBets } from './bets.js';

// Doit rester identique à la contrainte CHECK de session_pollutions dans db/schema.sql.
/** Vraie date du calendrier au format AAAA-MM-JJ (refuse 2026-02-31). */
export function isIsoDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(value)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

export const POLLUTION_TYPES = ['plastique', 'hydrocarbures', 'eaux_usees', 'algues', 'mousse', 'odeur', 'autre'];

const SESSION_SELECT = `
  SELECT se.id, se.user_id, se.spot_id, sp.name AS spot_name, sp.city, se.date, se.duration_min,
         se.water_rating, se.symptoms, se.created_at,
         (SELECT json_group_array(type) FROM session_pollutions WHERE session_id = se.id) AS pollutions
  FROM sessions se JOIN spots sp ON sp.id = se.spot_id`;

const withPollutions = (row) => ({ ...row, pollutions: JSON.parse(row.pollutions) });

function requireUser(req) {
  return currentUser(req) ?? fail(401, 'Non connecté');
}

const todayParis = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());

function validateSession(body) {
  const { spot_id, date, duration_min, water_rating = null, symptoms = null, pollutions = [] } = body;
  if (!Number.isInteger(spot_id)) fail(400, 'spot_id doit être un entier');
  if (!isIsoDate(date)) {
    fail(400, 'date invalide : format AAAA-MM-JJ');
  }
  if (date > todayParis()) fail(400, 'date dans le futur');
  if (!Number.isInteger(duration_min) || duration_min < 1 || duration_min > 1440) {
    fail(400, 'duration_min doit être un entier entre 1 et 1440');
  }
  if (water_rating !== null && (!Number.isInteger(water_rating) || water_rating < 1 || water_rating > 5)) {
    fail(400, 'water_rating doit être un entier entre 1 et 5');
  }
  if (symptoms !== null && (typeof symptoms !== 'string' || symptoms.length > 500)) {
    fail(400, 'symptoms : texte de 500 caractères maximum');
  }
  if (!Array.isArray(pollutions) || pollutions.some((p) => !POLLUTION_TYPES.includes(p))) {
    fail(400, `pollutions doit être une liste parmi : ${POLLUTION_TYPES.join(', ')}`);
  }
  return { spot_id, date, duration_min, water_rating, symptoms: symptoms?.trim() || null, pollutions: [...new Set(pollutions)] };
}

export const sessionRoutes = {
  async 'GET /api/pollution-types'() {
    return { body: POLLUTION_TYPES };
  },

  async 'POST /api/sessions'({ req, body }) {
    const user = requireUser(req);
    const s = validateSession(body);
    const db = getDatabase();
    if (!db.prepare('SELECT 1 FROM spots WHERE id = ?').get(s.spot_id)) fail(400, 'Spot introuvable');

    const create = db.transaction(() => {
      const { lastInsertRowid: id } = db
        .prepare('INSERT INTO sessions (user_id, spot_id, date, duration_min, water_rating, symptoms) VALUES (?, ?, ?, ?, ?, ?)')
        .run(user.id, s.spot_id, s.date, s.duration_min, s.water_rating, s.symptoms);
      const addPollution = db.prepare('INSERT INTO session_pollutions (session_id, type) VALUES (?, ?)');
      for (const type of s.pollutions) addPollution.run(id, type);
      addTokens(user.id, SESSION_REWARD, 'session', db);
      const rankRes = addRankPoints(user.id, SESSION_RANK_POINTS, 'session', db);
      resolveSpotBets(s.spot_id, db);
      return { id, rankRes };
    });
    const { id, rankRes } = create();
    return {
      status: 201,
      body: {
        ...withPollutions(db.prepare(`${SESSION_SELECT} WHERE se.id = ?`).get(id)),
        tokens_earned: SESSION_REWARD,
        rank_points_earned: rankRes.pointsEarned,
        rank: rankRes,
      },
    };
  },

  // Les sessions du surfeur connecté, les plus récentes d'abord.
  async 'GET /api/sessions'({ req }) {
    const user = requireUser(req);
    const rows = getDatabase()
      .prepare(`${SESSION_SELECT} WHERE se.user_id = ? ORDER BY se.date DESC, se.id DESC`)
      .all(user.id);
    return { body: rows.map(withPollutions) };
  },

  async 'GET /api/sessions/:id'({ req, params }) {
    const user = requireUser(req);
    const row = getDatabase().prepare(`${SESSION_SELECT} WHERE se.id = ?`).get(params.id);
    // 404 aussi pour la session d'un autre surfeur, pour ne pas révéler qu'elle existe.
    if (!row || (row.user_id !== user.id && user.role !== 'admin')) fail(404, 'Session introuvable');
    return { body: withPollutions(row) };
  },

  async 'POST /api/admin/sessions/prune'({ req, body }) {
    const user = requireUser(req);
    if (user.role !== 'admin') fail(403, 'Réservé aux administrateurs Surfrider');
    const { before } = body;
    const dt = typeof before === 'string' && before.trim() ? new Date(before) : null;
    if (!dt || Number.isNaN(dt.getTime())) {
      fail(400, 'before invalide : format ISO 8601 requis (ex: 2026-12-03T23:00:00+01:00)');
    }
    const cutoffUtc = dt.toISOString().slice(0, 19).replace('T', ' ');
    const cutoffDateParis = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(dt);
    const db = getDatabase();
    const info = db
      .prepare('DELETE FROM sessions WHERE created_at < ? OR date < ?')
      .run(cutoffUtc, cutoffDateParis);
    const remaining = db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n;
    return { body: { deleted: info.changes, remaining, cutoffUtc, cutoffDateParis } };
  },
};
