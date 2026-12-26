/* Proof that server-authoritative sim is deterministic and cheat-safe.
 *   node server/sim-match.test.cjs
 * Same seed  ⇒ identical score + identical event stream (replayable/trustable).
 * Diff seed  ⇒ different match (real variation, not a frozen result).
 */
'use strict';
const { simulateMatch } = require('./sim-match.js');

const tac = { mentality: 'normal', passing: 'mixed' };
const run = (seed) => simulateMatch({ homeTactics: tac, awayTactics: tac, seed });

// 1. same seed, two runs → must be identical
const a = run(123456);
const b = run(123456);
const sameScore = a.score.home === b.score.home && a.score.away === b.score.away;
const sameStream = JSON.stringify(a.commentary) === JSON.stringify(b.commentary);

// 2. different seeds → should differ (across a small spread)
const scores = [111, 222, 333, 444, 555].map(s => {
  const r = run(s);
  return `${r.score.home}-${r.score.away}`;
});
const distinct = new Set(scores).size;

console.log('── determinism ──────────────────────────────');
console.log(`seed 123456 run#1 : ${a.score.home}-${a.score.away}  (${a.events.shot} shots, ${a.commentary.length} events)`);
console.log(`seed 123456 run#2 : ${b.score.home}-${b.score.away}`);
console.log(`identical score   : ${sameScore ? 'YES ✓' : 'NO ✗'}`);
console.log(`identical stream  : ${sameStream ? 'YES ✓' : 'NO ✗'}`);
console.log('── variation ────────────────────────────────');
console.log(`5 seeds → scores  : ${scores.join('  ')}  (${distinct} distinct)`);

// 3. match speed is playback only → the same seed plays the same match at any speed
const stream = (speed) => JSON.stringify(simulateMatch({ homeTactics: tac, awayTactics: tac, seed: 123456, speed }).commentary);
const sameAtAnySpeed = ['slow', 'fast'].every(sp => stream(sp) === JSON.stringify(a.commentary));
console.log(`same at any speed : ${sameAtAnySpeed ? 'YES ✓' : 'NO ✗'}`);

const ok = sameScore && sameStream && distinct > 1 && sameAtAnySpeed;
console.log(ok ? '\nPASS — sim is deterministic per seed AND varies across seeds.'
               : '\nFAIL — see above.');
process.exit(ok ? 0 : 1);
