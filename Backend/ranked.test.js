import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surf-ranked-'));
process.env.SQLITE_DB_PATH = path.join(dir, 'test.sqlite');
process.env.CAPTCHA_DISABLED = '1';

const { initDatabase } = await import('./db/init.js');
const { getDatabase, closeDatabase } = await import('./db/database.js');
const { createServer } = await import('./server.js');
const { rankForPoints, addRankPoints, slotRankPoints, SESSION_RANK_POINTS } = await import('./ranked.js');

// 1. Seuils des 6 rangs : Cuivre -> Bronze -> Argent -> Gold -> Émeraude -> Champion
assert.equal(rankForPoints(0).rank.id, 'cuivre');
assert.equal(rankForPoints(999).rank.id, 'cuivre');
assert.equal(rankForPoints(1000).rank.id, 'bronze');
assert.equal(rankForPoints(3000).rank.id, 'argent');
assert.equal(rankForPoints(7000).rank.id, 'gold');
assert.equal(rankForPoints(15000).rank.id, 'emeraude');
assert.equal(rankForPoints(30000).rank.id, 'champion');
assert.equal(rankForPoints(30000).nextRank, null);
assert.equal(rankForPoints(30000).progressPct, 100);
assert.ok(slotRankPoints(50, 2) > slotRankPoints(50, 1));
// Les gros gains rapportent plus, mais pas proportionnellement, et jamais plus de 40 points.
assert.equal(slotRankPoints(100), 8);
assert.ok(slotRankPoints(10_000) > slotRankPoints(100));
assert.equal(slotRankPoints(10_000_000), 40);

initDatabase();
const server = createServer().listen(0);
await new Promise((r) => server.once('listening', r));
const base = `http://localhost:${server.address().port}`;
const call = async (method, url, body, cookie) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0], data: await res.json().catch(() => null) };
};

try {
  // 2. Auth & rang initial
  assert.equal((await call('GET', '/api/ranked/me')).status, 401);
  const c1 = (await call('POST', '/api/auth/register', { username: 'alice_rank', password: 'motdepasse' })).cookie;
  const c2 = (await call('POST', '/api/auth/register', { username: 'bob_rank', password: 'motdepasse' })).cookie;

  let me = await call('GET', '/api/ranked/me', undefined, c1);
  assert.equal(me.status, 200);
  assert.equal(me.data.points, 0);
  assert.equal(me.data.rank.id, 'cuivre');
  assert.equal(me.data.ranks.length, 6);

  // 3. Déclarer 3 sessions -> 3 x 50 = 150 pts, encore Cuivre ; 850 pts de plus -> promotion Bronze
  const db = getDatabase();
  const spotId = Number(
    db.prepare('INSERT INTO spots (name, city, latitude, longitude) VALUES (?, ?, ?, ?)').run('Test Spot', 'Biarritz', 43.48, -1.56).lastInsertRowid,
  );
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
  for (let i = 0; i < 3; i++) {
    const sr = await call('POST', '/api/sessions', { spot_id: spotId, date: today, duration_min: 45, water_rating: 4 }, c1);
    assert.equal(sr.status, 201);
    assert.equal(sr.data.rank_points_earned, SESSION_RANK_POINTS);
    assert.equal(sr.data.rank.promoted, false);
  }
  const promo = addRankPoints(db.prepare("SELECT id FROM users WHERE username = 'alice_rank'").get().id, 850, 'bonus', db);
  assert.equal(promo.previousRank.id, 'cuivre');
  assert.equal(promo.rank.id, 'bronze');
  assert.equal(promo.promoted, true);

  // 4. Gain casino -> points Ranked + tri du classement
  addRankPoints(db.prepare("SELECT id FROM users WHERE username = 'bob_rank'").get().id, 3500, 'slot', db);
  const aliceId = db.prepare("SELECT id FROM users WHERE username = 'alice_rank'").get().id;
  addRankPoints(aliceId, slotRankPoints(100, 3), 'slot', db);

  const lb = await call('GET', '/api/ranked/leaderboard');
  assert.equal(lb.status, 200);
  assert.equal(lb.data.leaderboard[0].username, 'bob_rank');
  assert.equal(lb.data.leaderboard[0].rank.id, 'argent');
  assert.equal(lb.data.leaderboard[1].username, 'alice_rank');
} finally {
  server.close();
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('Tous les tests ranked ont réussi.');
