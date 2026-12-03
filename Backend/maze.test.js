import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Base temporaire pour ne pas toucher data/database.sqlite
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surf-maze-'));
process.env.SQLITE_DB_PATH = path.join(dir, 'test.sqlite');
process.env.CAPTCHA_DISABLED = '1'; // le captcha a son propre test (captcha.test.js)

const { initDatabase } = await import('./db/init.js');
const { closeDatabase } = await import('./db/database.js');
const { createServer } = await import('./server.js');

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
const register = async (username) => (await call('POST', '/api/auth/register', { username, password: 'motdepasse' })).cookie;
const game = (extra) => ({ name: 'vague', score: 300, doors: 6, timeMs: 90_000, finished: true, ...extra });

try {
  const alice = await register('alice');
  const bob = await register('bob');

  // Pas connecté, données invalides
  assert.equal((await call('POST', '/api/maze/score', game())).status, 401);
  assert.equal((await call('POST', '/api/maze/score', game({ score: '300' }), alice)).status, 400);
  assert.equal((await call('POST', '/api/maze/score', game({ name: '' }), alice)).status, 400);
  assert.equal((await call('POST', '/api/maze/score', game({ doors: 99 }), alice)).status, 400);
  assert.equal((await call('GET', '/api/maze/leaderboard?board=nimporte')).status, 400);

  // 300 points = 12 jetons, crédités sur le solde (100 de bienvenue)
  let r = await call('POST', '/api/maze/score', game(), alice);
  assert.equal(r.status, 201);
  assert.deepEqual(r.data, { tokensEarned: 12, balance: 112, rank: 1 });

  // Score négatif : aucun jeton ; plafond de 40 par partie
  r = await call('POST', '/api/maze/score', game({ name: 'bob', score: -50, finished: false }), bob);
  assert.equal(r.data.tokensEarned, 0);
  assert.equal(r.data.balance, 100);
  r = await call('POST', '/api/maze/score', game({ score: 2000 }), alice);
  assert.equal(r.data.tokensEarned, 40);

  // Plafond de 120 par jour : 12 + 40 + 40 = 92, puis 28, puis 0
  await call('POST', '/api/maze/score', game({ score: 2000 }), alice);
  assert.equal((await call('POST', '/api/maze/score', game({ score: 2000 }), alice)).data.tokensEarned, 28);
  assert.equal((await call('POST', '/api/maze/score', game({ score: 2000 }), alice)).data.tokensEarned, 0);
  assert.equal((await call('GET', '/api/tokens', undefined, alice)).data.balance, 220);

  // Classements : sortie en moins de 20 s non comptée comme sortie
  await call('POST', '/api/maze/score', game({ name: 'eclair', score: 10, timeMs: 5000 }), bob);
  const byScore = (await call('GET', '/api/maze/leaderboard')).data;
  assert.equal(byScore[0].score, 2000);
  assert.deepEqual(Object.keys(byScore[0]).sort(), ['date', 'doors', 'name', 'score', 'timeMs']);
  const byTime = (await call('GET', '/api/maze/leaderboard?board=time')).data;
  assert.ok(byTime.every((x) => x.name !== 'eclair'));
  assert.ok((await call('GET', '/api/maze/leaderboard?board=doors')).data.length > 0);

  // RGPD : scores dans l'export, effacés avec le compte
  const exp = await fetch(base + '/api/me/export', { headers: { Cookie: bob } }).then((x) => x.json());
  assert.equal(exp.maze_scores.length, 2);
  assert.equal((await call('DELETE', '/api/me', { password: 'motdepasse' }, bob)).status, 204);
  assert.ok((await call('GET', '/api/maze/leaderboard?board=doors')).data.every((x) => x.name !== 'bob' && x.name !== 'eclair'));

  console.log('maze.test.js : OK');
} finally {
  server.close();
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
}
