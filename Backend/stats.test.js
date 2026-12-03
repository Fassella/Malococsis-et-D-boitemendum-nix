import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Base temporaire pour ne pas toucher data/database.sqlite
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surf-stats-'));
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
  const text = await res.text();
  let data = text;
  try { data = JSON.parse(text); } catch {}
  return { status: res.status, headers: res.headers, cookie: res.headers.get('set-cookie')?.split(';')[0], data };
};
const register = async (username) => (await call('POST', '/api/auth/register', { username, password: 'motdepasse' })).cookie;

try {
  const alice = await register('alice');
  const bob = await register('bob');
  const admin = await register('chef');
  db.prepare("UPDATE users SET role = 'admin' WHERE username = 'chef'").run();

  const add = (cookie, s) => call('POST', '/api/sessions', s, cookie);
  await add(alice, { spot_id: spotA, date: '2026-11-01', duration_min: 60, water_rating: 2, symptoms: 'Otite', pollutions: ['plastique', 'mousse'] });
  await add(alice, { spot_id: spotA, date: '2026-11-15', duration_min: 30, water_rating: 4 });
  await add(bob, { spot_id: spotB, date: '2026-12-01', duration_min: 90, water_rating: 1, symptoms: 'otite ', pollutions: ['plastique'] });
  await add(bob, { spot_id: spotB, date: '2026-12-02', duration_min: 45, symptoms: '=HYPERLINK("x")' });

  // Accès réservé à l'admin
  assert.equal((await call('GET', '/api/admin/stats')).status, 401);
  assert.equal((await call('GET', '/api/admin/stats', undefined, alice)).status, 403);
  assert.equal((await call('GET', '/api/admin/export.csv', undefined, alice)).status, 403);

  // Stats globales
  let r = await call('GET', '/api/admin/stats', undefined, admin);
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.totals, {
    sessions: 4, surfers: 2, total_duration_min: 225, avg_water_rating: 2.3,
    sessions_with_pollution: 2, sessions_with_symptoms: 3,
  });
  assert.deepEqual(r.data.by_pollution_type, [{ type: 'plastique', count: 2 }, { type: 'mousse', count: 1 }]);
  assert.deepEqual(r.data.symptoms[0], { symptom: 'otite', count: 2 });
  const a = r.data.by_spot.find((s) => s.spot_id === spotA);
  assert.deepEqual([a.sessions, a.total_duration_min, a.avg_water_rating, a.pollutions], [2, 90, 3, 2]);

  // Filtres
  r = await call('GET', `/api/admin/stats?spot_id=${spotB}`, undefined, admin);
  assert.equal(r.data.totals.sessions, 2);
  assert.deepEqual(r.data.by_pollution_type, [{ type: 'plastique', count: 1 }]);
  r = await call('GET', '/api/admin/stats?from=2026-11-10&to=2026-12-01', undefined, admin);
  assert.equal(r.data.totals.sessions, 2);
  assert.deepEqual(r.data.filters, { from: '2026-11-10', to: '2026-12-01', spot_id: null });
  r = await call('GET', '/api/admin/stats?from=2030-01-01', undefined, admin);
  assert.deepEqual([r.data.totals.sessions, r.data.totals.total_duration_min, r.data.by_spot.length], [0, 0, 0]);
  for (const q of ['from=01/12/2026', 'to=hier', 'spot_id=abc', 'from=2026-12-02&to=2026-12-01']) {
    assert.equal((await call('GET', `/api/admin/stats?${q}`, undefined, admin)).status, 400, q);
  }

  // Export CSV
  r = await call('GET', `/api/admin/export.csv?spot_id=${spotA}`, undefined, admin);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/csv/);
  assert.match(r.headers.get('content-disposition'), /attachment; filename="surfrider-sessions-/);
  const lines = r.data.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(lines[0], 'id;date;spot;ville;duree_min;note_eau;pollutions;symptomes');
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^1;2026-11-01;La Grande Plage;Biarritz;60;2;(plastique\|mousse|mousse\|plastique);Otite$/);
  assert.ok(!r.data.includes('alice'), 'aucun pseudo dans l\'export');

  // Formule Excel neutralisée
  r = await call('GET', `/api/admin/export.csv?spot_id=${spotB}`, undefined, admin);
  assert.ok(r.data.includes(`"'=HYPERLINK(""x"")"`));
} finally {
  server.close();
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('Tous les tests de l\'API Surfrider ont réussi.');
