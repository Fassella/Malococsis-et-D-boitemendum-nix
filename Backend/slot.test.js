import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Base temporaire pour ne pas toucher data/database.sqlite
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surf-slot-'));
process.env.SQLITE_DB_PATH = path.join(dir, 'test.sqlite');
process.env.CAPTCHA_DISABLED = '1'; // le captcha a son propre test (captcha.test.js)

const { initDatabase } = await import('./db/init.js');
const { closeDatabase } = await import('./db/database.js');
const { createServer } = await import('./server.js');
const { payout, SYMBOLS, PAYTABLE } = await import('./slot.js');

// Table des gains
assert.equal(payout(['phoque', 'phoque', 'phoque'], 10), 500);
assert.equal(payout(['vague', 'vague', 'vague'], 10), 50);
assert.equal(payout(['vague', 'soleil', 'vague'], 10), 10);
assert.equal(payout(['vague', 'soleil', 'phoque'], 10), 0);
assert.deepEqual(Object.keys(PAYTABLE).sort(), [...SYMBOLS].sort());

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
  const cookie = (await call('POST', '/api/auth/register', { username: 'joueur', password: 'motdepasse' })).cookie;

  // Bonus de bienvenue
  let r = await call('GET', '/api/tokens', undefined, cookie);
  assert.equal(r.data.balance, 100);
  assert.equal(r.data.history[0].reason, 'bonus');

  assert.equal((await call('GET', '/api/slot')).data.maxBet, 100);
  assert.equal((await call('POST', '/api/slot/spin', { bet: 10 })).status, 401);
  for (const bet of [0, 101, 2.5, '10', undefined]) {
    assert.equal((await call('POST', '/api/slot/spin', { bet }, cookie)).status, 400, String(bet));
  }

  // Chaque tirage débite la mise et crédite le gain calculé par la table
  let balance = 100;
  for (let i = 0; i < 20 && balance >= 5; i++) {
    r = await call('POST', '/api/slot/spin', { bet: 5 }, cookie);
    assert.equal(r.status, 200);
    assert.equal(r.data.reels.length, 3);
    assert.ok(r.data.reels.every((s) => SYMBOLS.includes(s)));
    assert.equal(r.data.win, payout(r.data.reels, 5));
    balance += r.data.win - 5;
    assert.equal(r.data.balance, balance);
  }
  assert.equal((await call('GET', '/api/tokens', undefined, cookie)).data.balance, balance);

  // Mise supérieure au solde refusée, solde inchangé
  r = await call('POST', '/api/slot/spin', { bet: 100 }, cookie);
  if (balance < 100) {
    assert.equal(r.status, 400);
    assert.equal((await call('GET', '/api/tokens', undefined, cookie)).data.balance, balance);
  }
} finally {
  server.close();
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('Tous les tests jetons et machine à sous ont réussi.');
