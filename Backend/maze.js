import { getDatabase } from './db/database.js';
import { currentUser, fail } from './auth.js';
import { addTokens, getBalance } from './tokens.js';

// Labyrinthe des portes (front : public/js/labyrinthe.js). Chaque porte ouverte rapporte des points ;
// en fin de partie, les points deviennent des jetons virtuels utilisables au casino. Aucun argent réel.
export const POINTS_PER_TOKEN = 25;
export const MAX_TOKENS_PER_GAME = 40;
// Le score est calculé par le navigateur, donc falsifiable : on plafonne ce qu'une journée peut rapporter.
export const MAX_TOKENS_PER_DAY = 120;
const MAX_TIME_MS = 160_000; // une partie dure 150 s

const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

function validateScore(body) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 20) fail(400, 'name : 1 à 20 caractères');
  if (!isInt(body.score, -999, 2000)) fail(400, 'score doit être un entier entre -999 et 2000');
  if (!isInt(body.doors, 0, 40)) fail(400, 'doors doit être un entier entre 0 et 40');
  if (!isInt(body.timeMs, 0, MAX_TIME_MS)) fail(400, `timeMs doit être un entier entre 0 et ${MAX_TIME_MS}`);
  if (typeof body.finished !== 'boolean') fail(400, 'finished doit valoir true ou false');
  // Sortir en moins de 20 s n'est pas crédible : la partie compte, mais pas comme une sortie.
  return { name, score: body.score, doors: body.doors, timeMs: body.timeMs, finished: body.finished && body.timeMs >= 20_000 };
}

const BOARDS = {
  score: 'ORDER BY score DESC, time_ms ASC',
  time: 'WHERE finished = 1 ORDER BY time_ms ASC',
  doors: 'ORDER BY doors DESC, score DESC',
};

export const mazeRoutes = {
  // Corps : { name, score, timeMs, doors, finished } -> { tokensEarned, balance, rank }
  async 'POST /api/maze/score'({ req, body }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    const s = validateScore(body);
    const db = getDatabase();
    return db.transaction(() => {
      const today = db
        .prepare("SELECT COALESCE(SUM(tokens_earned), 0) AS n FROM maze_scores WHERE user_id = ? AND created_at >= date('now')")
        .get(user.id).n;
      const tokensEarned = Math.max(0, Math.min(MAX_TOKENS_PER_GAME, Math.floor(s.score / POINTS_PER_TOKEN), MAX_TOKENS_PER_DAY - today));
      db.prepare('INSERT INTO maze_scores (user_id, name, score, doors, time_ms, finished, tokens_earned) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(user.id, s.name, s.score, s.doors, s.timeMs, s.finished ? 1 : 0, tokensEarned);
      if (tokensEarned) addTokens(user.id, tokensEarned, 'bonus', db);
      const rank = db.prepare('SELECT COUNT(*) + 1 AS r FROM maze_scores WHERE score > ?').get(s.score).r;
      return { status: 201, body: { tokensEarned, balance: getBalance(user.id, db), rank } };
    })();
  },

  // ?board=score (défaut) | time | doors -> 10 meilleures parties [{ name, score, doors, timeMs, date }]
  async 'GET /api/maze/leaderboard'({ url }) {
    const board = url.searchParams.get('board') ?? 'score';
    if (!BOARDS[board]) fail(400, "board doit valoir 'score', 'time' ou 'doors'");
    const rows = getDatabase()
      .prepare(`SELECT name, score, doors, time_ms AS timeMs, date(created_at) AS date FROM maze_scores ${BOARDS[board]} LIMIT 10`)
      .all();
    return { body: rows };
  },
};
