import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Base temporaire pour ne pas toucher data/database.sqlite
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surf-rgpd-'));
process.env.SQLITE_DB_PATH = path.join(dir, 'test.sqlite');
process.env.CAPTCHA_DISABLED = '1'; // le captcha a son propre test (captcha.test.js)

const { initDatabase } = await import('./db/init.js');
const { closeDatabase, getDatabase } = await import('./db/database.js');
const { createServer } = await import('./server.js');

initDatabase();
const db = getDatabase();
const spot = db.prepare("INSERT INTO spots (name, city) VALUES ('La Grande Plage', 'Biarritz')").run().lastInsertRowid;

const server = createServer().listen(0);
await new Promise((r) => server.once('listening', r));
const base = `http://localhost:${server.address().port}`;
const call = async (method, url, body, cookie) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, headers: res.headers, cookie: res.headers.get('set-cookie')?.split(';')[0], data: await res.json().catch(() => null) };
};
const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

try {
  const alice = (await call('POST', '/api/auth/register', { username: 'alice', password: 'motdepasse' })).cookie;
  const alice2 = (await call('POST', '/api/auth/login', { username: 'alice', password: 'motdepasse' })).cookie; // 2e appareil
  const bob = (await call('POST', '/api/auth/register', { username: 'bob', password: 'motdepasse' })).cookie;
  await call('POST', '/api/sessions', { spot_id: spot, date: '2026-12-01', duration_min: 60, symptoms: 'otite', pollutions: ['plastique'] }, alice);
  await call('POST', '/api/bets', { spot_id: spot, prediction: 'propre', amount: 5 }, alice);
  await call('POST', '/api/sessions', { spot_id: spot, date: '2026-12-01', duration_min: 30 }, bob);

  // Export
  assert.equal((await call('GET', '/api/me/export')).status, 401);
  let r = await call('GET', '/api/me/export', undefined, alice);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /attachment; filename="mes-donnees-alice.json"/);
  assert.equal(r.data.account.username, 'alice');
  assert.ok(!('password_hash' in r.data.account), 'jamais le hash du mot de passe');
  assert.deepEqual(r.data.sessions.map((s) => [s.spot, s.symptoms, s.pollutions]), [['La Grande Plage', 'otite', ['plastique']]]);
  assert.deepEqual(r.data.tokens.map((t) => t.reason), ['bonus', 'session', 'bet']);
  assert.equal(r.data.bets.length, 1);
  assert.ok(!JSON.stringify(r.data).includes('bob'), "aucune donnée d'un autre utilisateur");

  // Suppression : mot de passe obligatoire et vérifié
  assert.equal((await call('DELETE', '/api/me', { password: 'motdepasse' })).status, 401);
  assert.equal((await call('DELETE', '/api/me', {}, alice)).status, 400);
  assert.equal((await call('DELETE', '/api/me', { password: 'mauvais' }, alice)).status, 401);
  assert.equal(count('users'), 2);

  r = await call('DELETE', '/api/me', { password: 'motdepasse' }, alice);
  assert.equal(r.status, 204);
  assert.match(r.headers.get('set-cookie'), /sid=;.*Max-Age=0/);

  // Tout est parti en cascade, bob est intact
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE username = 'alice'").get().n, 0);
  assert.deepEqual([count('sessions'), count('session_pollutions'), count('bets')], [1, 0, 0]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM tokens t JOIN users u ON u.id = t.user_id WHERE u.username = 'bob'").get().n, count('tokens'));

  // Les deux cookies d'alice sont invalidés, le pseudo est libéré
  assert.equal((await call('GET', '/api/auth/me', undefined, alice)).status, 401);
  assert.equal((await call('GET', '/api/auth/me', undefined, alice2)).status, 401);
  assert.equal((await call('GET', '/api/auth/me', undefined, bob)).status, 200);
  assert.equal((await call('POST', '/api/auth/register', { username: 'alice', password: 'motdepasse' })).status, 201);
} finally {
  server.close();
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('Tous les tests RGPD ont réussi.');
