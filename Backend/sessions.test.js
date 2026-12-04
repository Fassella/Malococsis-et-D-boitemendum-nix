import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Base temporaire pour ne pas toucher data/database.sqlite
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surf-sessions-'));
process.env.SQLITE_DB_PATH = path.join(dir, 'test.sqlite');
process.env.CAPTCHA_DISABLED = '1'; // le captcha a son propre test (captcha.test.js)

const { initDatabase } = await import('./db/init.js');
const { closeDatabase, getDatabase } = await import('./db/database.js');
const { createServer } = await import('./server.js');

initDatabase();
const db = getDatabase();
const spotA = db.prepare("INSERT INTO spots (name, city, latitude, longitude) VALUES ('La Grande Plage', 'Biarritz', 43.48, -1.56)").run().lastInsertRowid;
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

try {
  const alice = await register('alice');
  const bob = await register('bob');
  const session = { spot_id: spotA, date: '2026-12-01', duration_min: 90, water_rating: 2, symptoms: 'otite', pollutions: ['plastique', 'mousse', 'plastique'] };

  // Connexion obligatoire
  assert.equal((await call('POST', '/api/sessions', session)).status, 401);
  assert.equal((await call('GET', '/api/sessions')).status, 401);

  // Création
  let r = await call('POST', '/api/sessions', session, alice);
  assert.equal(r.status, 201);
  assert.equal(r.data.spot_name, 'La Grande Plage');
  assert.equal(r.data.city, 'Biarritz');
  assert.deepEqual(r.data.pollutions.sort(), ['mousse', 'plastique']);
  const id = r.data.id;

  r = await call('POST', '/api/sessions', { spot_id: spotB, date: '2026-12-02', duration_min: 30 }, alice);
  assert.equal(r.status, 201);
  assert.deepEqual(r.data.pollutions, []);
  assert.equal(r.data.water_rating, null);

  // Validation
  for (const bad of [
    { ...session, spot_id: 999 },
    { ...session, spot_id: '1' },
    { ...session, date: '03/12/2026' },
    { ...session, date: '2999-01-01' },
    { ...session, duration_min: 0 },
    { ...session, water_rating: 6 },
    { ...session, pollutions: ['licorne'] },
    { ...session, pollutions: 'plastique' },
  ]) {
    assert.equal((await call('POST', '/api/sessions', bad, alice)).status, 400, JSON.stringify(bad));
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 2, 'aucune session invalide enregistrée');

  // Jetons : 100 de bienvenue + 10 par session valide, rien pour les sessions refusées
  assert.equal(r.data.tokens_earned, 10);
  assert.equal((await call('GET', '/api/tokens', undefined, alice)).data.balance, 120);
  assert.equal((await call('GET', '/api/tokens', undefined, bob)).data.balance, 100);

  // Liste : uniquement les siennes, la plus récente d'abord
  r = await call('GET', '/api/sessions', undefined, alice);
  assert.deepEqual(r.data.map((s) => s.date), ['2026-12-02', '2026-12-01']);
  assert.deepEqual((await call('GET', '/api/sessions', undefined, bob)).data, []);

  // Détail : visible par son auteur, 404 pour les autres
  assert.equal((await call('GET', `/api/sessions/${id}`, undefined, alice)).data.symptoms, 'otite');
  assert.equal((await call('GET', `/api/sessions/${id}`, undefined, bob)).status, 404);
  assert.equal((await call('GET', '/api/sessions/999', undefined, alice)).status, 404);

  // Spots
  r = await call('GET', '/api/spots');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.map((s) => [s.name, s.sessions_count]), [['La Grande Plage', 1], ['Les Cavaliers', 1]]);
  r = await call('GET', `/api/spots/${spotA}`);
  assert.equal(r.data.avg_water_rating, 2);
  assert.deepEqual(r.data.pollutions.map((p) => p.type).sort(), ['mousse', 'plastique']);
  assert.equal((await call('GET', '/api/spots/999')).status, 404);
  assert.ok((await call('GET', '/api/pollution-types')).data.includes('hydrocarbures'));

  // Purge admin par date (POST /api/admin/sessions/prune)
  assert.equal((await call('POST', '/api/admin/sessions/prune', { before: '2026-12-03T23:00:00+01:00' })).status, 401);
  assert.equal((await call('POST', '/api/admin/sessions/prune', { before: '2026-12-03T23:00:00+01:00' }, alice)).status, 403);

  await call('POST', '/api/auth/register', { username: 'admin_sess', password: 'motdepasse' });
  db.prepare("UPDATE users SET role = 'admin' WHERE username = 'admin_sess'").run();
  const adminSess = (await call('POST', '/api/auth/login', { username: 'admin_sess', password: 'motdepasse' })).cookie;

  assert.equal((await call('POST', '/api/admin/sessions/prune', { before: 'pas-une-date' }, adminSess)).status, 400);
  const recentToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
  await call('POST', '/api/sessions', { ...session, spot_id: spotA, date: recentToday }, alice);

  r = await call('POST', '/api/admin/sessions/prune', { before: '2026-12-03T23:00:00+01:00' }, adminSess);
  assert.equal(r.status, 200);
  assert.equal(r.data.deleted, 2);
  assert.equal(r.data.remaining, 1);
} finally {
  server.close();
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('Tous les tests sessions et spots ont réussi.');
