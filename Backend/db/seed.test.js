import assert from 'node:assert/strict';
import { openDatabase } from './database.js';
import { seed, DEMO_ACCOUNTS } from './seed.js';
import { verifyPassword } from '../auth.js';

const db = openDatabase(':memory:');
try {
  assert.equal(await seed(db), true);
  const count = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
  assert.equal(count('spots'), 10);
  assert.equal(count('sessions'), 50);
  assert.ok(count('session_pollutions') > 0);
  for (const a of DEMO_ACCOUNTS) {
    const u = db.prepare('SELECT role, password_hash FROM users WHERE username = ?').get(a.username);
    assert.equal(u.role, a.role);
    assert.ok(await verifyPassword(a.password, u.password_hash));
  }
  // Relancer le seed ne duplique rien
  assert.equal(await seed(db), false);
  assert.equal(count('spots'), 10);
  assert.equal(count('sessions'), 50);
  assert.equal(count('users'), 2);
} finally {
  db.close();
}
console.log('Test du seed réussi (10 spots, 50 sessions, 2 comptes, relançable).');
