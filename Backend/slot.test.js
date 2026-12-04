import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Base temporaire pour ne pas toucher data/database.sqlite
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surf-slot-'));
process.env.SQLITE_DB_PATH = path.join(dir, 'test.sqlite');
process.env.CAPTCHA_DISABLED = '1'; // le captcha a son propre test (captcha.test.js)

const { initDatabase } = await import('./db/init.js');
const { getDatabase, closeDatabase } = await import('./db/database.js');
const { createServer } = await import('./server.js');
const { payout, SYMBOLS, SYMBOL_WEIGHTS, PAYTABLE, COMBO_STEPS, comboMultiplierForStreak } = await import('./slot.js');

// Table des gains & règles de vrai casino (gauche -> droite)
assert.equal(payout(['phoque', 'phoque', 'phoque'], 10), 1000);
assert.equal(payout(['vague', 'vague', 'vague'], 10), 80);
assert.equal(payout(['phoque', 'phoque', 'vague'], 10), 30);
assert.equal(payout(['dauphin', 'vague', 'dauphin'], 10), 20);
assert.equal(payout(['vague', 'vague', 'soleil'], 10), 10);
assert.equal(payout(['vague', 'soleil', 'vague'], 10), 0);
assert.equal(payout(['soleil', 'vague', 'vague'], 10), 0);
assert.equal(payout(['vague', 'soleil', 'phoque'], 10), 0);
assert.deepEqual(Object.keys(PAYTABLE).sort(), [...SYMBOLS].sort());

// Vérification mathématique du RTP théorique (entre 90 % et 96 %)
{
  const totalW = SYMBOLS.reduce((s, k) => s + SYMBOL_WEIGHTS[k], 0);
  const P = (k) => SYMBOL_WEIGHTS[k] / totalW;
  let hitRate = 0;
  let baseRtp = 0;
  for (const a of SYMBOLS) {
    for (const b of SYMBOLS) {
      for (const c of SYMBOLS) {
        const prob = P(a) * P(b) * P(c);
        const m = payout([a, b, c], 1);
        if (m > 0) {
          hitRate += prob;
          baseRtp += prob * m;
        }
      }
    }
  }
  let eCombo = 0;
  let pRem = 1;
  for (let k = 0; k < COMBO_STEPS.length - 1; k++) {
    const pk = (1 - hitRate) * Math.pow(hitRate, k);
    eCombo += pk * COMBO_STEPS[k];
    pRem -= pk;
  }
  eCombo += pRem * COMBO_STEPS[COMBO_STEPS.length - 1];
  const rtp = baseRtp * eCombo;
  assert.ok(rtp >= 0.90 && rtp <= 0.96, `RTP hors norme vrai casino : ${(rtp * 100).toFixed(2)}%`);
}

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

  assert.equal((await call('GET', '/api/slot')).data.maxBet, null);
  assert.equal((await call('POST', '/api/slot/spin', { bet: 10 })).status, 401);
  for (const bet of [0, -5, 101, 2.5, '10', undefined]) {
    assert.equal((await call('POST', '/api/slot/spin', { bet }, cookie)).status, 400, String(bet));
  }

  // Chaque tirage débite la mise et crédite le gain calculé avec le multiplicateur combo
  let balance = 100;
  let expectedStreak = 0;
  for (let i = 0; i < 20 && balance >= 5; i++) {
    const expectedMult = comboMultiplierForStreak(expectedStreak);
    r = await call('POST', '/api/slot/spin', { bet: 5 }, cookie);
    assert.equal(r.status, 200);
    assert.equal(r.data.reels.length, 3);
    assert.ok(r.data.reels.every((s) => SYMBOLS.includes(s)));
    const expectedBase = payout(r.data.reels, 5);
    assert.equal(r.data.baseWin, expectedBase);
    assert.equal(r.data.multiplier, expectedBase > 0 ? expectedMult : 1);
    assert.equal(r.data.win, r.data.baseWin * r.data.multiplier);
    expectedStreak = expectedBase > 0 ? expectedStreak + 1 : 0;
    assert.equal(r.data.streak, expectedStreak);
    assert.ok(r.data.rankPointsEarned >= 0);
    balance += r.data.win - 5;
    assert.equal(r.data.balance, balance);
  }
  assert.equal((await call('GET', '/api/tokens', undefined, cookie)).data.balance, balance);

  // Mise supérieure au solde refusée, solde inchangé
  r = await call('POST', '/api/slot/spin', { bet: 100 }, cookie);
  if (balance < 100) {
    assert.equal(r.status, 400);
    assert.equal((await call('GET', '/api/tokens', undefined, cookie)).data.balance, balance);
  } else {
    assert.equal(r.status, 200);
    balance = r.data.balance;
  }

  // Crédit admin (POST /api/admin/tokens)
  assert.equal((await call('POST', '/api/admin/tokens', { username: 'joueur', amount: 2000 })).status, 401);
  assert.equal((await call('POST', '/api/admin/tokens', { username: 'joueur', amount: 2000 }, cookie)).status, 403);

  await call('POST', '/api/auth/register', { username: 'boss', password: 'motdepasse' });
  getDatabase().prepare("UPDATE users SET role = 'admin' WHERE username = 'boss'").run();
  const adminCookie = (await call('POST', '/api/auth/login', { username: 'boss', password: 'motdepasse' })).cookie;

  for (const bad of [{ username: '', amount: 2000 }, { username: 'joueur', amount: 0 }, { username: 'joueur', amount: -10 }, { username: 'joueur', amount: 1.5 }, { username: 'joueur', amount: 100001 }]) {
    assert.equal((await call('POST', '/api/admin/tokens', bad, adminCookie)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await call('POST', '/api/admin/tokens', { username: 'inconnu', amount: 2000 }, adminCookie)).status, 404);

  r = await call('POST', '/api/admin/tokens', { username: 'joueur', amount: 2000 }, adminCookie);
  assert.equal(r.status, 200);
  assert.equal(r.data.username, 'joueur');
  assert.equal(r.data.added, 2000);
  assert.equal(r.data.balance, balance + 2000);
  assert.equal((await call('GET', '/api/tokens', undefined, cookie)).data.balance, balance + 2000);

  // Mise élevée (> 100) autorisée sans plafond
  r = await call('POST', '/api/slot/spin', { bet: 500 }, cookie);
  assert.equal(r.status, 200);
  assert.equal(r.data.bet, 500);

  // Spam : 30 parties d'affilée passent, la suivante est refusée (429), puis 4 par seconde.
  const { checkPlayRate, PLAY_BURST } = await import('./tokens.js');
  const t0 = 1_000_000;
  for (let i = 0; i < PLAY_BURST; i++) checkPlayRate('spam', t0);
  assert.throws(() => checkPlayRate('spam', t0), { status: 429 });
  checkPlayRate('spam', t0 + 250);
  assert.throws(() => checkPlayRate('spam', t0 + 250), { status: 429 });
} finally {
  server.close();
  closeDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('Tous les tests jetons et machine à sous ont réussi.');
