import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Tests de la pyramide des palourdes (5 -> 4 -> 3 -> 2 -> 1 palourde dorée x20)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surf-clams-'));
process.env.SQLITE_DB_PATH = path.join(dir, 'test.sqlite');
process.env.CAPTCHA_DISABLED = '1';

const { initDatabase } = await import('./db/init.js');
const { getDatabase, closeDatabase } = await import('./db/database.js');
const { createServer } = await import('./server.js');
const { LEVELS, payout } = await import('./clams.js');

// Vérification des règles de la pyramide
assert.deepEqual(
  LEVELS.map((l) => l.clams),
  [5, 4, 3, 2, 1],
);
assert.equal(LEVELS.every((l) => l.bombs === 1), true);
assert.deepEqual(
  LEVELS.map((l) => l.winChance),
  [4 / 5, 3 / 4, 2 / 3, 1 / 2, 1 / 2],
);
assert.equal(LEVELS[LEVELS.length - 1].multiplier, 20);
assert.equal(LEVELS[LEVELS.length - 1].winChance, 0.5);
assert.equal(payout(5, 10), 200);
for (let i = 0; i < LEVELS.length; i++) {
  if (i > 0) assert.ok(LEVELS[i].multiplier > LEVELS[i - 1].multiplier);
  if (i < LEVELS.length - 1) {
    const cumProb = LEVELS.slice(0, i + 1).reduce((p, l) => p * l.winChance, 1);
    assert.ok(cumProb * LEVELS[i].multiplier <= 1.0001, `RTP étage ${i + 1} > 1`);
  }
}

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
  const rRules = await call('GET', '/api/clams');
  assert.equal(rRules.status, 200);
  assert.equal(rRules.data.levels.length, 5);

  assert.equal((await call('POST', '/api/clams/start', { bet: 10 })).status, 401);
  const cookie = (await call('POST', '/api/auth/register', { username: 'plongeur', password: 'motdepasse' })).cookie;
  const db = getDatabase();

  // Solde insuffisant / mise invalide
  assert.equal((await call('POST', '/api/clams/start', { bet: 0 }, cookie)).status, 400);
  assert.equal((await call('POST', '/api/clams/start', { bet: 101 }, cookie)).status, 400);

  // Partie + validations index & cashout précoce
  let bal = 100;
  let started = await call('POST', '/api/clams/start', { bet: 10 }, cookie);
  assert.equal(started.status, 200);
  assert.equal(started.data.status, 'playing');
  bal -= 10;
  assert.equal(started.data.balance, bal);
  assert.equal((await call('POST', '/api/clams/cashout', {}, cookie)).status, 400);
  assert.equal((await call('POST', '/api/clams/pick', { index: -1 }, cookie)).status, 400);
  assert.equal((await call('POST', '/api/clams/pick', { index: 5 }, cookie)).status, 400);

  // Joue 5 parties (sous PLAY_BURST=30) pour tester cashout + fin de partie + nettoyage casino_rounds
  let cashedOnce = false;
  let finished = started.data;
  for (let round = 0; round < 5; round++) {
    if (round > 0) {
      started = await call('POST', '/api/clams/start', { bet: 5 }, cookie);
      assert.equal(started.status, 200);
      bal -= 5;
      assert.equal(started.data.balance, bal);
      finished = started.data;
    }
    while (finished.status === 'playing') {
      const levelBefore = finished.level + 1;
      const pick = await call('POST', '/api/clams/pick', { index: 0 }, cookie);
      assert.equal(pick.status, 200);
      assert.ok(pick.data.bombs.length <= 1);
      if (levelBefore < 5) assert.equal(pick.data.bombs.length, 1);
      finished = pick.data;
      if (finished.status === 'playing' && (!cashedOnce || finished.level >= 2)) {
        const cash = await call('POST', '/api/clams/cashout', {}, cookie);
        assert.equal(cash.status, 200);
        assert.equal(cash.data.status, 'cashed');
        assert.equal(cash.data.win, payout(finished.level, finished.bet));
        bal += cash.data.win;
        assert.equal(cash.data.balance, bal);
        cashedOnce = true;
        finished = cash.data;
        break;
      }
      if (finished.status === 'won' || finished.status === 'boom') {
        bal += finished.win;
        assert.equal(finished.balance, bal);
      }
    }
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM casino_rounds WHERE game = 'clams'").get().n, 0);
  }
  assert.equal(cashedOnce, true, 'Au moins un palier réussi et encaissé');
  assert.equal((await call('GET', '/api/tokens', undefined, cookie)).data.balance, bal);
} finally {
  server.close();
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('Tous les tests des palourdes ont réussi.');
