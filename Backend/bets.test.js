import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Base temporaire pour ne pas toucher data/database.sqlite
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surf-bets-'));
process.env.SQLITE_DB_PATH = path.join(dir, 'test.sqlite');
process.env.CAPTCHA_DISABLED = '1'; // le captcha a son propre test (captcha.test.js)

const { initDatabase } = await import('./db/init.js');
const { closeDatabase, getDatabase } = await import('./db/database.js');
const { createServer } = await import('./server.js');

initDatabase();
const db = getDatabase();
const spotA = db.prepare("INSERT INTO spots (name, city) VALUES ('La Grande Plage', 'Biarritz')").run().lastInsertRowid;
const spotB = db.prepare("INSERT INTO spots (name, city) VALUES ('Les Cavaliers', 'Anglet')").run().lastInsertRowid;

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
const balance = async (cookie) => (await call('GET', '/api/tokens', undefined, cookie)).data.balance;
const session = (cookie, spot_id, extra = {}) =>
  call('POST', '/api/sessions', { spot_id, date: '2026-12-01', duration_min: 30, ...extra }, cookie);

try {
  const alice = await register('alice');
  const bob = await register('bob');
  const admin = await register('chef');
  db.prepare("UPDATE users SET role = 'admin' WHERE username = 'chef'").run();

  // Validation et accès
  assert.equal((await call('POST', '/api/bets', { spot_id: spotA, prediction: 'polluee', amount: 10 })).status, 401);
  for (const bad of [
    { spot_id: 999, prediction: 'polluee', amount: 10 },
    { spot_id: spotA, prediction: 'sale', amount: 10 },
    { spot_id: spotA, prediction: 'propre', amount: 0 },
    { spot_id: spotA, prediction: 'propre', amount: -5 },
    { spot_id: spotA, prediction: 'propre', amount: 101 },
  ]) {
    assert.equal((await call('POST', '/api/bets', bad, alice)).status, 400, JSON.stringify(bad));
  }

  // Création : la mise est débitée
  let r = await call('POST', '/api/bets', { spot_id: spotA, prediction: 'polluee', amount: 20 }, alice);
  assert.equal(r.status, 201);
  assert.equal(r.data.status, 'en_cours');
  assert.equal(r.data.balance, 80);
  assert.match(r.data.disclaimer, /aucun argent réel/);
  const betAlice = r.data.id;
  r = await call('POST', '/api/bets', { spot_id: spotA, prediction: 'propre', amount: 10 }, bob);
  const betBob = r.data.id;

  // Résolution automatique après 3 sessions sur le spot : 2 polluées sur 3 => « polluee »
  await session(bob, spotA, { pollutions: ['plastique'] });
  await session(bob, spotA, { water_rating: 4 });
  r = await call('GET', '/api/bets', undefined, alice);
  assert.deepEqual([r.data.bets[0].status, r.data.bets[0].sessions_counted, r.data.bets[0].sessions_needed], ['en_cours', 2, 3]);
  await session(bob, spotA, { water_rating: 1 });

  r = await call('GET', '/api/bets', undefined, alice);
  assert.deepEqual([r.data.bets[0].id, r.data.bets[0].status, r.data.bets[0].payout], [betAlice, 'gagne', 40]);
  assert.equal(await balance(alice), 120); // 100 - 20 + 40
  r = await call('GET', '/api/bets', undefined, bob);
  assert.equal(r.data.bets[0].status, 'perdu');
  assert.equal(await balance(bob), 100 - 10 + 3 * 10); // mise perdue, 10 jetons par session

  // Solde insuffisant
  assert.equal((await call('POST', '/api/bets', { spot_id: spotB, prediction: 'propre', amount: 100 }, alice)).status, 201);
  assert.equal((await call('POST', '/api/bets', { spot_id: spotB, prediction: 'propre', amount: 100 }, alice)).status, 400);

  // Résolution forcée par l'admin
  const forced = (await call('GET', '/api/bets', undefined, alice)).data.bets[0].id;
  assert.equal((await call('POST', `/api/admin/resolve-bet/${forced}`, {}, alice)).status, 403);
  assert.equal((await call('POST', `/api/admin/resolve-bet/${forced}`, {}, admin)).status, 400); // aucune session, pas d'outcome
  assert.equal((await call('POST', `/api/admin/resolve-bet/${forced}`, { outcome: 'boueuse' }, admin)).status, 400);
  r = await call('POST', `/api/admin/resolve-bet/${forced}`, { outcome: 'propre' }, admin);
  assert.equal(r.status, 200);
  assert.deepEqual([r.data.outcome, r.data.status, r.data.payout], ['propre', 'gagne', 200]);
  assert.equal(await balance(alice), 220);
  assert.equal((await call('POST', `/api/admin/resolve-bet/${forced}`, { outcome: 'propre' }, admin)).status, 409);
  assert.equal((await call('POST', `/api/admin/resolve-bet/${betBob}`, {}, admin)).status, 409);
  assert.equal((await call('POST', '/api/admin/resolve-bet/999', {}, admin)).status, 404);

  // Mise supérieure à 100 autorisée si le solde suffit
  const bigBet = await call('POST', '/api/bets', { spot_id: spotB, prediction: 'propre', amount: 150 }, alice);
  assert.equal(bigBet.status, 201);
  assert.equal(bigBet.data.amount, 150);
  assert.equal(await balance(alice), 70);
} finally {
  server.close();
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('Tous les tests des paris ont réussi.');
