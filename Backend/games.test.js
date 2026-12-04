import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Tests des quatre jeux ajoutés au casino : blackjack, traversée de la tortue, grosse vague, course de canards.
// Base temporaire pour ne pas toucher data/database.sqlite
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surf-games-'));
process.env.SQLITE_DB_PATH = path.join(dir, 'test.sqlite');
process.env.CAPTCHA_DISABLED = '1';

const { initDatabase } = await import('./db/init.js');
const { closeDatabase } = await import('./db/database.js');
const { createServer } = await import('./server.js');
const { handTotal, outcome } = await import('./blackjack.js');
const crossing = await import('./crossing.js');
const { multiplierAt, drawCrashPoint } = await import('./crash.js');
const { DUCKS, PAYOUT } = await import('./duckrace.js');

/* ---------- Règles, sans serveur ---------- */
const c = (rank) => ({ rank, suit: 'vague' });
assert.equal(handTotal([c('A'), c('K')]), 21);
assert.equal(handTotal([c('A'), c('A'), c('9')]), 21);
assert.equal(handTotal([c('A'), c('5'), c('K')]), 16); // l'as redescend à 1
assert.deepEqual(outcome([c('A'), c('Q')], [c('10'), c('9')], 10), { result: 'blackjack', win: 25 });
assert.deepEqual(outcome([c('10'), c('9')], [c('10'), c('9')], 10), { result: 'push', win: 10 });
assert.deepEqual(outcome([c('10'), c('9')], [c('10'), c('6'), c('9')], 10), { result: 'dealer-bust', win: 20 });
assert.deepEqual(outcome([c('10'), c('6'), c('9')], [c('10'), c('6'), c('9')], 10), { result: 'bust', win: 0 });
assert.deepEqual(outcome([c('10'), c('7')], [c('A'), c('J')], 10), { result: 'lose', win: 0 });

// Traversée : chaque couloir garde un RTP de 96 % environ, multiplicateurs croissants.
crossing.MULTIPLIERS.forEach((m, i) => {
  const rtp = m * (crossing.SURVIVE_PCT / 100) ** (i + 1);
  assert.ok(rtp > 0.94 && rtp <= 0.96, `RTP couloir ${i + 1} : ${rtp}`);
  if (i) assert.ok(m > crossing.MULTIPLIERS[i - 1]);
});

// Grosse vague : ×1 au départ, ×2 vers 5,8 s ; chute bornée entre ×1 et ×100.
assert.equal(multiplierAt(0), 1);
assert.ok(multiplierAt(5800) >= 2 && multiplierAt(5700) < 2);
assert.equal(drawCrashPoint(0), 1); // 0,96 arrondi à ×1 : chute immédiate
assert.equal(drawCrashPoint(0.5), 1.92);
assert.equal(drawCrashPoint(0.99999999), 100);
let survived = 0;
for (let i = 0; i < 20000; i++) if (drawCrashPoint() > 2) survived++;
assert.ok(Math.abs(survived / 20000 - 0.48) < 0.03, `P(vague > ×2) = ${survived / 20000}`);

assert.ok(PAYOUT / DUCKS.length < 1);

/* ---------- Routes ---------- */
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
// Un joueur par jeu : l'anti-spam (30 parties d'affilée) est compté par joueur.
const register = async (username) => (await call('POST', '/api/auth/register', { username, password: 'motdepasse' })).cookie;
const balanceOf = async (cookie) => (await call('GET', '/api/tokens', undefined, cookie)).data.balance;

try {
  /* Blackjack */
  let cookie = await register('croupier');
  assert.equal((await call('POST', '/api/blackjack/deal', { bet: 5 })).status, 401);
  for (const bad of [{ bet: 0 }, { bet: 1.5 }, { bet: '5' }, {}]) {
    assert.equal((await call('POST', '/api/blackjack/deal', bad, cookie)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await call('POST', '/api/blackjack/hit', {}, cookie)).status, 404);
  let balance = 100;
  for (let i = 0; i < 8; i++) {
    let r = await call('POST', '/api/blackjack/deal', { bet: 4 }, cookie);
    assert.equal(r.status, 200);
    if (r.data.status === 'playing') {
      assert.equal(r.data.dealer.length, 1); // la carte cachée reste sur le serveur
      assert.equal(r.data.balance, balance - 4);
      r = await call('POST', i % 2 ? '/api/blackjack/stand' : '/api/blackjack/double', {}, cookie);
      assert.equal(r.status, 200);
    }
    assert.equal(r.data.status, 'done');
    assert.ok(r.data.dealer.length >= 2);
    assert.equal(r.data.win, outcome(r.data.player, r.data.dealer, r.data.staked).win);
    balance += r.data.win - r.data.staked;
    assert.equal(r.data.balance, balance);
  }
  assert.equal(await balanceOf(cookie), balance);
  assert.equal((await call('POST', '/api/blackjack/stand', {}, cookie)).status, 404); // main déjà fermée
  assert.equal((await call('POST', '/api/blackjack/deal', { bet: balance + 1 }, cookie)).status, 400);

  /* Traversée */
  cookie = await register('tortue');
  assert.equal((await call('POST', '/api/crossing/step', {}, cookie)).status, 404);
  let r = await call('POST', '/api/crossing/start', { bet: 10 }, cookie);
  assert.equal(r.data.balance, 90);
  assert.equal((await call('POST', '/api/crossing/cashout', {}, cookie)).status, 400); // aucun couloir franchi
  assert.equal((await call('GET', '/api/crossing', undefined, cookie)).data.round.lane, 0);
  balance = 90;
  for (let games = 0; games < 6; games++) {
    if (games) {
      r = await call('POST', '/api/crossing/start', { bet: 10 }, cookie);
      balance -= 10;
    }
    let lane = 0;
    for (;;) {
      r = await call('POST', '/api/crossing/step', {}, cookie);
      assert.equal(r.status, 200);
      if (r.data.status === 'hit') {
        assert.equal(r.data.hitLane, lane + 1);
        assert.equal(r.data.win, 0);
        break;
      }
      lane++;
      assert.equal(r.data.lane, lane);
      if (r.data.status === 'cashed' || lane === 2) {
        if (r.data.status !== 'cashed') r = await call('POST', '/api/crossing/cashout', {}, cookie);
        assert.equal(r.data.win, crossing.payout(lane, 10));
        balance += r.data.win;
        break;
      }
    }
    assert.equal(r.data.balance, balance);
  }
  assert.equal(await balanceOf(cookie), balance);

  /* Grosse vague */
  cookie = await register('vague');
  assert.equal((await call('POST', '/api/crash/cashout', {}, cookie)).status, 404);
  balance = 100;
  for (let i = 0; i < 5; i++) {
    r = await call('POST', '/api/crash/start', { bet: 10 }, cookie);
    assert.equal(r.data.status, 'riding');
    balance -= 10;
    assert.equal(r.data.balance, balance);
    assert.ok(['riding', 'crashed'].includes((await call('GET', '/api/crash', undefined, cookie)).data.round.status));
    r = await call('POST', '/api/crash/cashout', {}, cookie);
    if (r.data.status === 'cashed') {
      assert.ok(r.data.multiplier < r.data.crashPoint);
      assert.equal(r.data.win, Math.floor(10 * r.data.multiplier));
    } else {
      assert.equal(r.data.status, 'crashed');
      assert.equal(r.data.win, 0);
    }
    balance += r.data.win;
    assert.equal(r.data.balance, balance);
    assert.equal((await call('GET', '/api/crash', undefined, cookie)).data.round, null);
  }

  /* Course de canards */
  cookie = await register('canards');
  for (const bad of [{ bet: 5 }, { bet: 5, duck: -1 }, { bet: 5, duck: DUCKS.length }, { bet: 5, duck: '1' }]) {
    assert.equal((await call('POST', '/api/duckrace/race', bad, cookie)).status, 400, JSON.stringify(bad));
  }
  balance = 100;
  for (let i = 0; i < 12; i++) {
    r = await call('POST', '/api/duckrace/race', { bet: 5, duck: i % DUCKS.length }, cookie);
    assert.equal(r.status, 200);
    assert.deepEqual([...r.data.order].sort(), DUCKS.map((d) => d.id));
    assert.equal(r.data.win, r.data.winner === r.data.duck ? Math.floor(5 * PAYOUT) : 0);
    balance += r.data.win - 5;
    assert.equal(r.data.balance, balance);
  }
  assert.equal(await balanceOf(cookie), balance);
} finally {
  server.close();
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('Tous les tests des nouveaux jeux ont réussi.');
