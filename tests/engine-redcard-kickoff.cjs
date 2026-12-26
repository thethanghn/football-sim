/* A sent-off striker must never be picked to take the kick-off (it crashed the
 * engine after the next goal).   node tests/engine-redcard-kickoff.cjs */
'use strict';
const assert = require('assert');
const { synthTeam } = require('../server/sim-match.js');   // installs global.xtValue
const Engine = require('../continuous-engine.js');
for (const gone of [[9], [9, 10], [9, 10, 6, 7]]) {
  const eng = Object.create(Engine.prototype);
  Object.assign(eng, { players: {}, ball: {}, sim: { playerTeam: synthTeam(0, 0), cpuTeam: synthTeam(100, 0) } });
  for (let i = 0; i < 11; i++) if (!gone.includes(i)) eng.players[i] = { id: i, x: 40, y: 50 };
  eng._kickoff('player');
  assert(eng.players[eng._koRestart.taker], `taker ${eng._koRestart.taker} is off the pitch`);
}
// …and a keeper is never sent off (no replacement model — it crashed the next goal kick).
{
  const eng = Object.create(Engine.prototype);
  Object.assign(eng, { players: { 0: { id: 0 }, 5: { id: 5 } }, counters: {}, sim: { playerTeam: synthTeam(0, 0), cpuTeam: synthTeam(100, 0) } });
  eng._sendOff(0, 0, 'test'); eng._sendOff(5, 0, 'test');
  assert(eng.players[0] && !eng.players[5], 'keeper must stay, outfielder must go');
}
console.log('PASS — kick-off taker is always on the pitch.');
