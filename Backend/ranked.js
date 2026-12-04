import { getDatabase, prepared } from './db/database.js';
import { currentUser, fail } from './auth.js';

export const RANKS = [
  { id: 'cuivre', label: 'Cuivre', minPoints: 0, color: '#b87333', bg: '#f8ede3', border: '#c9884a' },
  { id: 'bronze', label: 'Bronze', minPoints: 1000, color: '#9c5a25', bg: '#f4e6d8', border: '#b67237' },
  { id: 'argent', label: 'Argent', minPoints: 3000, color: '#5c6b82', bg: '#edf1f7', border: '#8e9db5' },
  { id: 'gold', label: 'Gold', minPoints: 7000, color: '#a37b00', bg: '#fdf6d8', border: '#eac531' },
  { id: 'emeraude', label: 'Émeraude', minPoints: 15000, color: '#0f7a53', bg: '#e2f7ee', border: '#20b27b' },
  { id: 'champion', label: 'Champion', minPoints: 30000, color: '#5b21b6', bg: '#f1e9fe', border: '#8b5cf6' },
];

export const SESSION_RANK_POINTS = 50;
export const BET_WIN_RANK_POINTS = 30;

// Points d'un gain au casino : racine carrée du gain, pour qu'une énorme mise ne fasse pas sauter
// plusieurs rangs d'un coup (×100 sur la mise ne rapporte que ×10 en points). Plafond 40 par partie.
export function slotRankPoints(win, streak = 1) {
  if (win <= 0) return 0;
  const base = Math.max(1, Math.round(Math.sqrt(win) * 0.8));
  const streakBonus = streak >= 2 ? (streak - 1) * 2 : 0;
  return Math.min(40, base + streakBonus);
}

export function rankForPoints(points) {
  const safe = Math.max(0, Math.floor(Number(points) || 0));
  let idx = 0;
  for (let i = 0; i < RANKS.length; i++) {
    if (safe >= RANKS[i].minPoints) idx = i;
  }
  const rank = RANKS[idx];
  const nextRank = RANKS[idx + 1] || null;
  if (!nextRank) {
    return { points: safe, rank, nextRank: null, progressPct: 100, pointsToNext: 0 };
  }
  const span = nextRank.minPoints - rank.minPoints;
  const progressPct = Math.max(0, Math.min(100, Math.round(((safe - rank.minPoints) / span) * 100)));
  return {
    points: safe,
    rank,
    nextRank,
    progressPct,
    pointsToNext: nextRank.minPoints - safe,
  };
}

export function getRankPoints(userId, db = getDatabase()) {
  const sql = 'SELECT COALESCE(SUM(points), 0) AS points FROM rank_points WHERE user_id = ?';
  return prepared(db, sql).get(userId).points;
}

export function addRankPoints(userId, points, source, db = getDatabase()) {
  const beforePts = getRankPoints(userId, db);
  const before = rankForPoints(beforePts);
  const earned = Math.max(0, Math.floor(Number(points) || 0));
  if (earned > 0) {
    prepared(db, 'INSERT INTO rank_points (user_id, points, source) VALUES (?, ?, ?)').run(userId, earned, source);
  }
  const after = rankForPoints(beforePts + earned);
  return {
    pointsEarned: earned,
    ...after,
    previousRank: before.rank,
    promoted: after.rank.id !== before.rank.id,
  };
}

export const rankedRoutes = {
  async 'GET /api/ranked/me'({ req }) {
    const user = currentUser(req) ?? fail(401, 'Non connecté');
    const db = getDatabase();
    const points = getRankPoints(user.id, db);
    const recent = db
      .prepare('SELECT points, source, created_at FROM rank_points WHERE user_id = ? ORDER BY id DESC LIMIT 10')
      .all(user.id);
    return { body: { username: user.username, ...rankForPoints(points), ranks: RANKS, recent } };
  },

  async 'GET /api/ranked/leaderboard'() {
    const db = getDatabase();
    const rows = db
      .prepare(`
        SELECT u.username, COALESCE(SUM(rp.points), 0) AS points
        FROM users u
        LEFT JOIN rank_points rp ON rp.user_id = u.id
        GROUP BY u.id
        ORDER BY points DESC, u.id ASC
        LIMIT 20`)
      .all();
    const leaderboard = rows.map((row, idx) => ({
      position: idx + 1,
      username: row.username,
      ...rankForPoints(row.points),
    }));
    return { body: { ranks: RANKS, leaderboard } };
  },
};
