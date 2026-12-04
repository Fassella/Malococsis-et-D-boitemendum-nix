import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Garde-fou du casino (public/js/coach.js) : un joueur tranquille ne voit rien, un joueur qui s'emballe voit la bulle.
const sandbox = { module: { exports: {} } };
vm.runInNewContext(fs.readFileSync(new URL('../public/js/coach.js', import.meta.url), 'utf8'), sandbox);
const { features, score, THRESHOLD } = sandbox.module.exports;

// Parties fictives : at en ms, solde après la partie
function session(plays, everyMs) {
  let balance = 200;
  return plays.map(([bet, win], i) => {
    balance += win - bet;
    return { at: i * everyMs, bet, win, balance };
  });
}

assert.equal(features(session([[5, 0], [5, 10]], 20000)), null); // trop peu de parties

// Tranquille : mise fixe, gains et pertes mêlés, 2 parties par minute
const calm = session([[5, 0], [5, 10], [5, 0], [5, 5], [5, 0], [5, 10], [5, 0], [5, 0]], 30000);
const calmRisk = score(features(calm)).risk;
assert.ok(calmRisk < THRESHOLD, `joueur tranquille : ${calmRisk}`);

// S'emballe : double la mise après chaque perte, très vite, le solde fond
const chaser = session([[5, 0], [10, 0], [20, 0], [40, 0], [80, 0], [5, 10], [10, 0], [20, 0]], 2000);
const { risk, top } = score(features(chaser));
assert.ok(risk >= THRESHOLD, `joueur qui s'emballe : ${risk}`);
assert.equal(top, 'chase');

console.log('Tous les tests du garde-fou ont réussi.');
