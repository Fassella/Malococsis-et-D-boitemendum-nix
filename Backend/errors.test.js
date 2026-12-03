import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

// Base temporaire pour ne pas toucher data/database.sqlite
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surf-errors-'));
process.env.SQLITE_DB_PATH = path.join(dir, 'test.sqlite');
process.env.CAPTCHA_DISABLED = '1'; // le captcha a son propre test (captcha.test.js)

const { initDatabase } = await import('./db/init.js');
const { closeDatabase, getDatabase } = await import('./db/database.js');
const { createServer } = await import('./server.js');

initDatabase();
getDatabase().prepare("INSERT INTO spots (name, city) VALUES ('La Grande Plage', 'Biarritz')").run();
const server = createServer().listen(0);
await new Promise((r) => server.once('listening', r));
const port = server.address().port;
const base = `http://localhost:${port}`;

const raw = async (method, url, body, cookie) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
    body,
  });
  const text = await res.text();
  return { status: res.status, type: res.headers.get('content-type'), text, data: JSON.parse(text || 'null') };
};
const json = (method, url, body, cookie) => raw(method, url, JSON.stringify(body), cookie);
const isCleanError = (r, status) => {
  assert.equal(r.status, status, r.text);
  assert.match(r.type, /application\/json/);
  assert.equal(typeof r.data.error, 'string');
  assert.ok(!/at .*\.js|Error:/.test(r.text), `pas de stack trace : ${r.text}`);
};
// Envoie une requête HTTP écrite à la main (pour les cas que fetch refuse d'envoyer).
const socketRequest = (text) =>
  new Promise((resolve) => {
    const s = net.connect(port, 'localhost', () => s.end(text));
    let out = '';
    s.on('data', (d) => (out += d)).on('close', () => resolve(out)).on('error', () => resolve(out));
  });

try {
  const register = await json('POST', '/api/auth/register', { username: 'alice', password: 'motdepasse' });
  const cookie = (await fetch(base + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'alice', password: 'motdepasse' }),
  })).headers.get('set-cookie').split(';')[0];
  assert.equal(register.status, 201);

  // Corps qui ne sont pas des objets JSON : 400 sur toutes les routes POST/DELETE, jamais 500
  const routes = [
    ['POST', '/api/auth/register'], ['POST', '/api/auth/login'], ['POST', '/api/sessions'],
    ['POST', '/api/bets'], ['POST', '/api/slot/spin'], ['DELETE', '/api/me'], ['POST', '/api/admin/resolve-bet/1'],
  ];
  for (const [method, url] of routes) {
    for (const body of ['null', '[]', '[1,2]', '42', '"texte"', 'true', '{pas du json', '{"a":']) {
      const r = await raw(method, url, body, cookie);
      isCleanError(r, 400);
    }
  }

  // Corps trop gros, mesuré en octets (les accents comptent double)
  isCleanError(await raw('POST', '/api/auth/login', JSON.stringify({ username: 'x'.repeat(20_000) })), 413);
  isCleanError(await raw('POST', '/api/auth/login', JSON.stringify({ username: 'é'.repeat(6_000) })), 413);

  // Mauvais types et bornes
  const goodSession = { spot_id: 1, date: '2026-12-01', duration_min: 30 };
  for (const bad of [
    { ...goodSession, date: '2026-02-31' }, { ...goodSession, date: '2026-02-29' }, { ...goodSession, duration_min: 1e9 },
    { ...goodSession, duration_min: '30' }, { ...goodSession, spot_id: null }, { ...goodSession, symptoms: 42 },
    { ...goodSession, pollutions: [{}] }, { ...goodSession, water_rating: 3.5 },
  ]) {
    isCleanError(await json('POST', '/api/sessions', bad, cookie), 400);
  }
  isCleanError(await json('POST', '/api/auth/register', { username: ['alice'], password: 'motdepasse' }), 400);
  isCleanError(await json('POST', '/api/auth/login', { username: 'alice', password: { $ne: '' } }), 400);
  isCleanError(await json('POST', '/api/slot/spin', { bet: Number.MAX_SAFE_INTEGER }, cookie), 400);
  assert.equal((await json('POST', '/api/sessions', { ...goodSession, date: '2024-02-29' }, cookie)).status, 201);

  // Ids invalides ou énormes
  isCleanError(await raw('GET', '/api/spots/99999999999999999999999'), 404);
  isCleanError(await raw('GET', '/api/spots/abc'), 404);
  isCleanError(await raw('GET', '/api/sessions/0', undefined, cookie), 404);

  // Méthode non autorisée et route inconnue
  isCleanError(await raw('DELETE', '/api/spots'), 405);
  isCleanError(await raw('PUT', '/api/auth/login', '{}'), 405);
  isCleanError(await raw('GET', '/api/nexiste/pas'), 404);

  // Filtres de dates
  isCleanError(await raw('GET', '/api/admin/stats?from=2026-02-30', undefined, cookie), 403); // pas admin : refusé avant tout
  getDatabase().prepare("UPDATE users SET role = 'admin' WHERE username = 'alice'").run();
  isCleanError(await raw('GET', '/api/admin/stats?from=2026-02-30', undefined, cookie), 400);

  // URL qu'on ne peut pas analyser : le serveur répond 400 et ne plante pas
  const reply = await socketRequest('GET http://[ HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n');
  assert.match(reply, /^HTTP\/1\.1 400/);

  // Le serveur est toujours debout
  assert.equal((await raw('GET', '/api/health')).status, 200);
} finally {
  server.close();
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('Tous les tests de validation et de gestion des erreurs ont réussi.');
