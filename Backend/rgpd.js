import { getDatabase } from './db/database.js';
import { currentUser, fail, verifyPassword, closeUserSessions, clearCookie } from './auth.js';

// Droits RGPD de l'utilisateur connecté : accès / portabilité (export) et effacement (suppression du compte).
export const rgpdRoutes = {
  async 'GET /api/me/export'({ req }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    const db = getDatabase();
    const all = (sql) => db.prepare(sql).all(user.id);
    const data = {
      exported_at: new Date().toISOString(),
      account: db.prepare('SELECT id, username, role, created_at FROM users WHERE id = ?').get(user.id),
      sessions: all(`
        SELECT se.id, se.date, se.duration_min, se.water_rating, se.symptoms, se.created_at,
               sp.name AS spot, sp.city,
               (SELECT json_group_array(type) FROM session_pollutions WHERE session_id = se.id) AS pollutions
        FROM sessions se JOIN spots sp ON sp.id = se.spot_id WHERE se.user_id = ? ORDER BY se.date, se.id`)
        .map((s) => ({ ...s, pollutions: JSON.parse(s.pollutions) })),
      tokens: all('SELECT amount, reason, created_at FROM tokens WHERE user_id = ? ORDER BY id'),
      bets: all(`
        SELECT b.id, sp.name AS spot, b.prediction, b.amount, b.status, b.created_at, b.resolved_at
        FROM bets b JOIN spots sp ON sp.id = b.spot_id WHERE b.user_id = ? ORDER BY b.id`),
      rank_points: all('SELECT points, source, created_at FROM rank_points WHERE user_id = ? ORDER BY id'),
      maze_scores: all('SELECT name, score, doors, time_ms, finished, tokens_earned, created_at FROM maze_scores WHERE user_id = ? ORDER BY id'),
    };
    return {
      raw: JSON.stringify(data, null, 2),
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="mes-donnees-${user.username}.json"`,
      },
    };
  },

  // Corps : { "password": "..." } pour confirmer. Sessions, pollutions, jetons, paris et scores du labyrinthe partent en cascade (voir schema.sql).
  async 'DELETE /api/me'({ req, body }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    if (typeof body.password !== 'string') fail(400, 'Mot de passe requis pour confirmer la suppression');
    const db = getDatabase();
    const { password_hash } = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
    if (!(await verifyPassword(body.password, password_hash))) fail(401, 'Mot de passe incorrect');
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    closeUserSessions(user.id);
    return { status: 204, headers: clearCookie(req) };
  },
};
