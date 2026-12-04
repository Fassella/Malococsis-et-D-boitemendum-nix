import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Base temporaire pour ne pas toucher data/database.sqlite
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surf-auth-'));
process.env.SQLITE_DB_PATH = path.join(dir, 'test.sqlite');
process.env.CAPTCHA_DISABLED = '1'; // le captcha a son propre test (captcha.test.js)

const { initDatabase } = await import('./db/init.js');
const { closeDatabase } = await import('./db/database.js');
const { createServer } = await import('./server.js');

initDatabase();
const server = createServer().listen(0);
await new Promise((r) => server.once('listening', r));
const base = `http://localhost:${server.address().port}`;

const call = (method, url, body, cookie) =>
  fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
const cookieOf = (res) => res.headers.get('set-cookie')?.split(';')[0];

try {
  // Inscription
  let res = await call('POST', '/api/auth/register', { username: 'vague42', password: 'motdepasse' });
  assert.equal(res.status, 201);
  assert.deepEqual(await res.json(), { id: 1, username: 'vague42', role: 'surfer' });
  const setCookie = res.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Lax/);
  const cookie = cookieOf(res);

  // Mot de passe stocké haché, jamais en clair
  const { getDatabase } = await import('./db/database.js');
  const stored = getDatabase().prepare('SELECT password_hash FROM users WHERE id = 1').get().password_hash;
  assert.notEqual(stored, 'motdepasse');
  assert.match(stored, /^[0-9a-f]{32}:[0-9a-f]{128}$/);

  // Le cookie donne accès à /me et ne doit pas être mis en cache
  res = await call('GET', '/api/auth/me', undefined, cookie);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control') || '', /no-store/);
  assert.equal((await res.json()).username, 'vague42');

  // Un cookie falsifié est refusé
  assert.equal((await call('GET', '/api/auth/me', undefined, 'sid=aaa.bbb')).status, 401);

  // Refus : pseudo déjà pris (même avec une autre casse), entrées invalides, JSON cassé
  assert.equal((await call('POST', '/api/auth/register', { username: 'VAGUE42', password: 'motdepasse' })).status, 409);
  assert.equal((await call('POST', '/api/auth/register', { username: 'a', password: 'motdepasse' })).status, 400);
  assert.equal((await call('POST', '/api/auth/register', { username: 'bob', password: 'court' })).status, 400);
  assert.equal((await call('POST', '/api/auth/register', '{pas du json')).status, 400);

  // Connexion
  assert.equal((await call('POST', '/api/auth/login', { username: 'vague42', password: 'mauvaismdp' })).status, 401);
  assert.equal((await call('POST', '/api/auth/login', { username: 'inconnu', password: 'motdepasse' })).status, 401);
  res = await call('POST', '/api/auth/login', { username: 'vague42', password: 'motdepasse' });
  assert.equal(res.status, 200);
  const cookie2 = cookieOf(res);

  // Déconnexion : le cookie ne marche plus
  assert.equal((await call('POST', '/api/auth/logout', undefined, cookie2)).status, 204);
  assert.equal((await call('GET', '/api/auth/me', undefined, cookie2)).status, 401);
  assert.equal((await call('GET', '/api/auth/me')).status, 401);
  assert.equal((await call('GET', '/api/inconnue')).status, 404);

  // Renommage admin (POST /api/admin/users/rename)
  assert.equal((await call('POST', '/api/admin/users/rename', { oldUsername: 'vague42', newUsername: 'surf42' })).status, 401);
  assert.equal((await call('POST', '/api/admin/users/rename', { oldUsername: 'vague42', newUsername: 'surf42' }, cookie)).status, 403);

  const adminReg = await call('POST', '/api/auth/register', { username: 'chefadmin', password: 'motdepasse' });
  assert.equal(adminReg.status, 201);
  getDatabase().prepare("UPDATE users SET role = 'admin' WHERE username = 'chefadmin'").run();
  const adminCookie = cookieOf(await call('POST', '/api/auth/login', { username: 'chefadmin', password: 'motdepasse' }));

  assert.equal((await call('POST', '/api/admin/users/rename', { oldUsername: '', newUsername: 'surf42' }, adminCookie)).status, 400);
  assert.equal((await call('POST', '/api/admin/users/rename', { oldUsername: 'vague42', newUsername: 'ab' }, adminCookie)).status, 400);
  assert.equal((await call('POST', '/api/admin/users/rename', { oldUsername: 'inconnu', newUsername: 'surf42' }, adminCookie)).status, 404);
  assert.equal((await call('POST', '/api/admin/users/rename', { oldUsername: 'vague42', newUsername: 'chefadmin' }, adminCookie)).status, 409);

  res = await call('POST', '/api/admin/users/rename', { oldUsername: 'vague42', newUsername: 'Azrodel' }, adminCookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { id: 1, previousUsername: 'vague42', username: 'Azrodel' });
  // L'ancien cookie ne correspond plus au pseudo renommé et ne doit pas usurper le compte id=1
  assert.equal((await call('GET', '/api/auth/me', undefined, cookie)).status, 401);
  const azLogin = await call('POST', '/api/auth/login', { username: 'Azrodel', password: 'motdepasse' });
  assert.equal(azLogin.status, 200);
  const azMe = await call('GET', '/api/auth/me', undefined, cookieOf(azLogin));
  assert.equal(azMe.status, 200);
  assert.equal((await azMe.json()).username, 'Azrodel');
} finally {
  server.close();
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('Tous les tests d\'authentification ont réussi.');
