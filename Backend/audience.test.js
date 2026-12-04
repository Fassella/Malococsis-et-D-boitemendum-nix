import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Tests de la mesure d'audience interne exemptée CNIL (0 cookie, 0 IP, 0 user_id)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surf-audience-'));
process.env.SQLITE_DB_PATH = path.join(dir, 'test.sqlite');
process.env.CAPTCHA_DISABLED = '1';

const { initDatabase } = await import('./db/init.js');
const { closeDatabase } = await import('./db/database.js');
const { createServer } = await import('./server.js');
const { normalizePage } = await import('./audience.js');

assert.equal(normalizePage('/index.html?foo=1#top'), '/');
assert.equal(normalizePage('/SPOTS.HTML?a=b'), '/spots.html');
assert.throws(() => normalizePage('spots.html'));
assert.throws(() => normalizePage('/../etc/passwd'));
assert.throws(() => normalizePage('/bad<script>'));

initDatabase();
const server = createServer().listen(0);
await new Promise((r) => server.once('listening', r));
const base = `http://localhost:${server.address().port}`;
const call = async (method, url, body) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => null), headers: res.headers };
};

try {
  // Lecture publique initiale (aucune authentification requise)
  const empty = await call('GET', '/api/audience');
  assert.equal(empty.status, 200);
  assert.equal(empty.data.totals.allTime, 0);
  assert.equal(empty.data.privacy.exempted, true);
  assert.equal(empty.data.privacy.cookiesUsed, false);
  assert.equal(empty.data.privacy.ipCollected, false);

  // Chemin invalide rejeté
  assert.equal((await call('POST', '/api/audience/hit', { page: '../secret' })).status, 400);

  // Enregistrement de visites (normalisation /index.html -> /, suppression des paramètres)
  const h1 = await call('POST', '/api/audience/hit', { page: '/index.html?utm_source=test' });
  assert.equal(h1.status, 201);
  assert.equal(h1.data.page, '/');
  assert.equal(h1.headers.get('set-cookie'), null);

  const h2 = await call('POST', '/api/audience/hit', { page: '/spots.html#carte' });
  assert.equal(h2.status, 201);
  assert.equal(h2.data.page, '/spots.html');

  // Plafond de 30 entrées dans recent
  for (let i = 0; i < 32; i++) {
    const r = await call('POST', '/api/audience/hit', { page: '/games.html' });
    assert.equal(r.status, 201);
  }

  const stats = await call('GET', '/api/audience');
  assert.equal(stats.status, 200);
  assert.equal(stats.data.totals.allTime, 34);
  assert.equal(stats.data.totals.today, 34);
  assert.equal(stats.data.totals.pagesTracked, 3);
  assert.equal(stats.data.recent.length, 30);
  assert.equal(stats.data.recent[0].page, '/games.html');
  assert.deepEqual(Object.keys(stats.data.recent[0]).sort(), ['page', 'visitedAt']);
  const gamesRow = stats.data.byPage.find((r) => r.page === '/games.html');
  assert.equal(gamesRow.totalViews, 32);
} finally {
  server.close();
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log("Tous les tests de la mesure d'audience CNIL ont réussi.");
