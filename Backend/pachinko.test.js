import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Base temporaire pour ne pas toucher data/database.sqlite
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surf-pachinko-'));
process.env.SQLITE_DB_PATH = path.join(dir, 'test.sqlite');
process.env.CAPTCHA_DISABLED = '1';

const { initDatabase } = await import('./db/init.js');
const { closeDatabase } = await import('./db/database.js');
const { createServer } = await import('./server.js');
const { ROWS, MULTIPLIERS, MAX_BALLS, payout, slotForPath, theoreticalRtp } = await import('./pachinko.js');

// Règles : une case par nombre de rebonds à droite, table symétrique, RTP entre 90 et 96 %.
assert.equal(MULTIPLIERS.length, ROWS + 1);
assert.deepEqual([...MULTIPLIERS].reverse(), MULTIPLIERS);
assert.equal(slotForPath([1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0]), 3);
assert.equal(payout(0, 10), 330);
assert.equal(payout(6, 10), 2);
assert.equal(payout(6, 1), 0); // arrondi à l'entier inférieur
const rtp = theoreticalRtp();
assert.ok(rtp >= 90 && rtp <= 96, `RTP pachinko hors norme : ${rtp} %`);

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
  const cookie = (await call('POST', '/api/auth/register', { username: 'billes', password: 'motdepasse' })).cookie;

  let r = await call('GET', '/api/pachinko');
  assert.equal(r.status, 200);
  assert.equal(r.data.rows, ROWS);
  assert.deepEqual(r.data.multipliers, MULTIPLIERS);

  assert.equal((await call('POST', '/api/pachinko/drop', { bet: 5 })).status, 401);
  for (const bad of [{ bet: 0 }, { bet: 2.5 }, { bet: '5' }, { bet: 5, balls: 0 }, { bet: 5, balls: MAX_BALLS + 1 }, { bet: 5, balls: 1.5 }]) {
    assert.equal((await call('POST', '/api/pachinko/drop', bad, cookie)).status, 400, JSON.stringify(bad));
  }

  // Chaque lâcher débite mise × billes et crédite la somme des gains de chaque bille.
  let balance = 100;
  for (let i = 0; i < 10 && balance >= 6; i++) {
    r = await call('POST', '/api/pachinko/drop', { bet: 2, balls: 3 }, cookie);
    assert.equal(r.status, 200);
    assert.equal(r.data.drops.length, 3);
    for (const d of r.data.drops) {
      assert.equal(d.path.length, ROWS);
      assert.equal(d.slot, slotForPath(d.path));
      assert.equal(d.multiplier, MULTIPLIERS[d.slot]);
      assert.equal(d.win, payout(d.slot, 2));
    }
    assert.equal(r.data.totalWin, r.data.drops.reduce((s, d) => s + d.win, 0));
    balance += r.data.totalWin - 6;
    assert.equal(r.data.balance, balance);
  }
  assert.equal((await call('GET', '/api/tokens', undefined, cookie)).data.balance, balance);

  // Mise totale supérieure au solde : refusée, solde inchangé.
  r = await call('POST', '/api/pachinko/drop', { bet: balance, balls: 2 }, cookie);
  assert.equal(r.status, 400);
  assert.equal((await call('GET', '/api/tokens', undefined, cookie)).data.balance, balance);
} finally {
  server.close();
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('Tous les tests pachinko ont réussi.');
