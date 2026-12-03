import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Base temporaire pour ne pas toucher data/database.sqlite. Le captcha est actif ici.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surf-captcha-'));
process.env.SQLITE_DB_PATH = path.join(dir, 'test.sqlite');
delete process.env.CAPTCHA_DISABLED;

const { initDatabase } = await import('./db/init.js');
const { closeDatabase } = await import('./db/database.js');
const { createServer } = await import('./server.js');
const { generateMaze, isValidPath, WALL } = await import('./captcha.js');

// Résout un labyrinthe comme le ferait le joueur (parcours en largeur).
function solve(grid) {
  const h = grid.length, w = grid[0].length;
  const prev = new Map([['0,0', null]]);
  const queue = [[0, 0]];
  const moves = [[0, -1, WALL.top], [1, 0, WALL.right], [0, 1, WALL.bottom], [-1, 0, WALL.left]];
  while (queue.length) {
    const [x, y] = queue.shift();
    if (x === w - 1 && y === h - 1) break;
    for (const [dx, dy, wall] of moves) {
      const key = `${x + dx},${y + dy}`;
      if (!(grid[y][x] & wall) && !prev.has(key)) { prev.set(key, [x, y]); queue.push([x + dx, y + dy]); }
    }
  }
  const pathOut = [];
  for (let c = [w - 1, h - 1]; c; c = prev.get(`${c[0]},${c[1]}`)) pathOut.unshift(c);
  return pathOut;
}

// Génération : bords fermés, murs cohérents entre voisins, arrivée atteignable
for (let i = 0; i < 20; i++) {
  const g = generateMaze(8, 8);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    if (y === 0) assert.ok(g[y][x] & WALL.top);
    if (x === 7) assert.ok(g[y][x] & WALL.right);
    if (x < 7) assert.equal(Boolean(g[y][x] & WALL.right), Boolean(g[y][x + 1] & WALL.left));
    if (y < 7) assert.equal(Boolean(g[y][x] & WALL.bottom), Boolean(g[y + 1][x] & WALL.top));
  }
  assert.ok(isValidPath(g, solve(g)));
}

// Petit labyrinthe 2x2 connu : seul mur intérieur entre (0,0) et (1,0).
//  ┌─┬─┐
//  │ │ │   départ (0,0), arrivée (1,1)
//  │   │
//  └───┘
const small = [
  [WALL.top | WALL.left | WALL.right, WALL.top | WALL.left | WALL.right],
  [WALL.left | WALL.bottom, WALL.right | WALL.bottom],
];
assert.ok(isValidPath(small, [[0, 0], [0, 1], [1, 1]]));
assert.ok(isValidPath(small, [[0, 0], [0, 1], [0, 0], [0, 1], [1, 1]]), 'retour en arrière autorisé');
assert.ok(!isValidPath(small, [[0, 0], [1, 0], [1, 1]]), 'traverse un mur');
assert.ok(!isValidPath(small, [[0, 0], [1, 1]]), 'saut en diagonale');
assert.ok(!isValidPath(small, [[0, 1], [1, 1]]), 'ne part pas du départ');
assert.ok(!isValidPath(small, [[0, 0], [0, 1]]), "n'arrive pas à l'arrivée");
for (const bad of [null, 'x', [], [[0, 0]], [[0, 0], [0, 2]], [[0, 0], [0.5, 1]], [[0, 0], ['0', '1']], Array(600).fill([0, 0])]) {
  assert.ok(!isValidPath(small, bad), JSON.stringify(bad)?.slice(0, 40));
}

initDatabase();
const server = createServer().listen(0);
await new Promise((r) => server.once('listening', r));
const base = `http://localhost:${server.address().port}`;
const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const register = (username, captcha) => call('POST', '/api/auth/register', { username, password: 'motdepasse', captcha });

try {
  // Format renvoyé au front
  let c = (await call('GET', '/api/captcha')).data;
  assert.deepEqual([c.type, c.width, c.height, c.start, c.end, c.expires_in], ['maze', 8, 8, [0, 0], [7, 7], 300]);
  assert.deepEqual(c.walls, { top: 1, right: 2, bottom: 4, left: 8 });
  assert.equal(c.grid.length, 8);

  // Sans captcha, ou avec un faux id : refusé
  assert.equal((await register('alice')).status, 400);
  assert.equal((await register('alice', { id: 'inventé', path: [] })).status, 400);

  // Mauvais chemin : refusé, et le captcha est brûlé
  assert.equal((await register('alice', { id: c.id, path: [[0, 0], [7, 7]] })).status, 400);
  assert.equal((await register('alice', { id: c.id, path: solve(c.grid) })).status, 400);

  // Bon chemin : inscription acceptée, une seule fois
  c = (await call('GET', '/api/captcha')).data;
  assert.equal((await register('alice', { id: c.id, path: solve(c.grid) })).status, 201);
  assert.equal((await register('bob', { id: c.id, path: solve(c.grid) })).status, 400, 'usage unique');

  // Alternative accessible : question
  let q = (await call('GET', '/api/captcha?type=question')).data;
  assert.equal(q.type, 'question');
  const [, a, b] = q.question.match(/font (\S+) plus (\S+) \?/);
  const words = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf'];
  const sum = words.indexOf(a) + words.indexOf(b);
  assert.equal((await register('bob', { id: q.id, answer: String(sum + 1) })).status, 400);
  q = (await call('GET', '/api/captcha?type=question')).data;
  const [, a2, b2] = q.question.match(/font (\S+) plus (\S+) \?/);
  assert.equal((await register('bob', { id: q.id, answer: ` ${words.indexOf(a2) + words.indexOf(b2)} ` })).status, 201);
  assert.equal((await call('GET', '/api/captcha?type=sudoku')).status, 400);
} finally {
  server.close();
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('Tous les tests du captcha ont réussi.');
