/* engine-scenario.cjs — micro-test of the carrier decision in a FIXED scene.
 * Scene: striker on the ball at (75,50), OPEN GRASS ahead (every defender is
 * behind the ball except the GK). A sane forward drives on or shoots — he
 * should (almost) never turn round and pass backward.
 */
'use strict';
global.xtValue = function (x, y, side) { const xc = Math.max(0, Math.min(100, x)), yc = Math.max(0, Math.min(100, y)); const fwdX = side === 'player' ? xc : 100 - xc, xN = fwdX / 100, yOff = Math.abs(yc - 50) / 50; return (0.005 + 0.395 * Math.pow(xN, 3)) * (1 - yOff * 0.55 * xN); };
const ContinuousEngine = require('../continuous-engine.js');
let _seed = 0xC0FFEE;
function srand() { _seed ^= _seed << 13; _seed ^= _seed >>> 17; _seed ^= _seed << 5; return ((_seed >>> 0) % 1e6) / 1e6; }
Math.random = srand;
let VNOW = 1000; performance.now = () => VNOW;

const FORMATION = ['GK', 'RB', 'CB', 'CB', 'LB', 'RM', 'CM', 'CM', 'LM', 'ST', 'ST'];
const KEYS = ['pace', 'finishing', 'composure', 'passing', 'creativity', 'dribbling', 'strength', 'anticipation', 'tackling', 'balance', 'determination', 'decisions', 'vision', 'positioning'];
function mk(id, pos, nm) { const p = { id, position: pos, naturalPosition: pos, overall: 70, name: nm, condition: 100, instructions: {} }; for (const k of KEYS) p[k] = 70; return p; }
function team(base) { const of = []; for (let i = 0; i < 11; i++) of.push(mk(base + i, FORMATION[i], (base ? 'A' : 'H') + i)); return { onField: of }; }
const tac = { mentality: 'normal', passing: 'mixed', counterAttack: 'no', closingDown: 'standard' };
const sim = { playerTeam: team(0), cpuTeam: team(100), tactics: tac, cpuTactics: tac,
  isRunning: true, isPaused: false, matchSpeed: 'normal', playerScore: 0, cpuScore: 0, matchTime: 0,
  matchFlow: { _home: new Map(), _suspendAutoMovers() {}, _startBallFrameLoop() {} },
  addEvent() {}, updateUI() {} };
const eng = new ContinuousEngine(sim); eng._externalClock = true; eng._seed();

// ── THE SCENE ──────────────────────────────────────────────────────────────
// Home striker #9 on the ball at (75,50). All CPU outfielders BEHIND the ball
// (x<=70), CPU GK on his line. Home team-mates: all behind, one fellow ST level.
const px = (id, x, y) => { eng.players[id].x = x; eng.players[id].y = y; };
px(9, 75, 50);                       // carrier (ST)
px(10, 73, 38);                      // fellow ST, slightly behind/level
px(0, 5, 50); px(1, 35, 80); px(2, 30, 60); px(3, 30, 40); px(4, 35, 20);
px(5, 55, 78); px(6, 52, 58); px(7, 52, 42); px(8, 55, 22);
px(100, 97, 50);                     // CPU GK
px(101, 68, 75); px(102, 66, 58); px(103, 66, 42); px(104, 68, 25);  // CPU back 4 BEHIND the ball
px(105, 55, 70); px(106, 52, 55); px(107, 52, 45); px(108, 55, 30);
px(109, 40, 55); px(110, 40, 45);
eng.ball.x = 75; eng.ball.y = 50; eng.currentCarrier = 9; eng._lastTouch = 'player';

function run(label, expectNote, carrierId = 9) {
  const tally = {}; let turnAround = 0, layoff = 0, through = 0; const N = 2000;
  for (let i = 0; i < N; i++) {
    VNOW += 16;
    const it = eng._carrierIntent(carrierId, VNOW);
    const key = it.through ? 'through' : it.mode;
    tally[key] = (tally[key] || 0) + 1;
    if (it.mode === 'pass' && !it.through) { if (it.tx < eng.players[carrierId].x - 5) turnAround++; else if (it.tx < eng.players[carrierId].x + 3) layoff++; }
  }
  console.log(label);
  for (const k of Object.keys(tally)) console.log(`  ${k.padEnd(7)} ${(100 * tally[k] / N).toFixed(1)}%`);
  console.log(`  TURN-AROUND pass (>5u back): ${(100 * turnAround / N).toFixed(1)}%   lateral lay-off: ${(100 * layoff / N).toFixed(1)}%   ${expectNote}`);
}

run('scene A: ST on ball (75,50), OPEN grass ahead', '(turn-around should be ~0)');

// ── SCENE B: same striker, but the lane ahead is PACKED — recycling is now
// the right ball, so backward passes should reappear. ──────────────────────
px(101, 80, 56); px(102, 79, 50); px(103, 80, 44); px(104, 78, 62);  // wall in his face
px(105, 82, 38); px(106, 52, 55); px(107, 52, 45); px(108, 55, 30);
run('scene B: ST on ball (75,50), packed wall ahead', '(recycling SHOULD appear)');

// ── SCENE C: WIDE man at the byline, two runners attacking the box, his only
// ground options are square/back — he should whip the CROSS in. ────────────
px(9, 88, 82);                        // carrier: wide right, near the byline
px(10, 88, 45);                       // runner at the near post
px(8, 84, 55);                        // second runner arriving
px(7, 70, 70);                        // the square/back outlet
px(101, 86, 70); px(102, 90, 55); px(103, 90, 45); px(104, 86, 35);  // box defended
px(105, 75, 60); px(106, 72, 45);
eng.ball.x = 88; eng.ball.y = 82;
run('scene C: wide man at byline (88,82), runners in the box', '(cross SHOULD dominate)');

// ── SCENE D: PLAYMAKER on the ball, striker PRIMED on the shoulder of a HIGH
// line with room behind — the classic through-ball picture. ────────────────
px(6, 58, 50);                        // carrier: CM (playmaker)
px(9, 71, 56); px(10, 71, 44);        // strikers timing runs on the shoulder
px(7, 54, 40); px(8, 56, 65);         // support mids
px(101, 73, 70); px(102, 73, 55); px(103, 73, 45); px(104, 73, 30);  // HIGH flat back four
px(105, 62, 60); px(106, 60, 48); px(107, 64, 38); px(108, 66, 25);  // mid block around carrier
px(109, 45, 55); px(110, 45, 45);
px(100, 97, 50);                      // GK home — 27u of grass behind the line
eng.ball.x = 58; eng.ball.y = 50;
run('scene D: CM on ball (58,50), runners primed on a high line', '(THROUGH ball should appear strongly)', 6);

// ── SCENE E: carrier at a TIGHT ANGLE near goal, an OPEN man central — the
// unselfish square ball should beat the bad-angle shot. Also: with grass
// ahead, his carry intent must BEND toward the goal mouth, not the corner. ──
px(9, 84, 70);                        // carrier: wide right, 20u out, bad angle
px(10, 87, 48);                       // strike partner: central, UNMARKED
px(8, 70, 55); px(7, 62, 45); px(6, 58, 60);
px(101, 80, 78); px(102, 90, 60); px(103, 78, 40);  // marker trails the carrier; box thin
px(104, 70, 30); px(105, 65, 55); px(106, 60, 48);
px(100, 97, 50);
eng.ball.x = 84; eng.ball.y = 70;
{
  const tally = {}; let toPartner = 0, carryToGoal = 0, carryStraight = 0; const N = 2000;
  for (let i = 0; i < N; i++) {
    VNOW += 16;
    const it = eng._carrierIntent(9, VNOW);
    const key = it.through ? 'through' : it.mode;
    tally[key] = (tally[key] || 0) + 1;
    if (it.mode === 'pass' && Math.hypot(it.tx - 87, it.ty - 48) < 6) toPartner++;
    if (it.mode === 'carry') { if (it.ty < 67) carryToGoal++; else carryStraight++; }
  }
  console.log('scene E: tight angle (84,70), open man central (87,48), path OPEN');
  for (const k of Object.keys(tally)) console.log(`  ${k.padEnd(7)} ${(100 * tally[k] / N).toFixed(1)}%`);
  console.log(`  square ball to the open man: ${(100 * toPartner / N).toFixed(1)}%   carry bends goalward: ${(100 * carryToGoal / N).toFixed(1)}%  vs straight/corner: ${(100 * carryStraight / N).toFixed(1)}%`);
}

// ── SCENE E2: same picture but his driving lane is BLOCKED — now the square
// ball to the open man is the right choice and should dominate. ────────────
px(102, 89, 67); px(103, 92, 65); px(101, 87, 70);   // bodies plug HIS carry line
{
  const tally = {}; let toPartner = 0; const N = 2000;
  for (let i = 0; i < N; i++) {
    VNOW += 16;
    const it = eng._carrierIntent(9, VNOW);
    const key = it.through ? 'through' : it.mode;
    tally[key] = (tally[key] || 0) + 1;
    if (it.mode === 'pass' && Math.hypot(it.tx - 87, it.ty - 48) < 6) toPartner++;
  }
  console.log('scene E2: same, but the carry path is BLOCKED');
  for (const k of Object.keys(tally)) console.log(`  ${k.padEnd(7)} ${(100 * tally[k] / N).toFixed(1)}%`);
  console.log(`  square ball to the open man: ${(100 * toPartner / N).toFixed(1)}%   (should DOMINATE now)`);
}

// ── SCENE F: PATH SEARCH — a blocker DEAD AHEAD on the carrier's natural
// line, everything else open. He should carry AROUND him (fan picks the
// diagonal), not run into him and not turn back. ────────────────────────────
px(9, 60, 50);                         // carrier in midfield, heading +x
px(10, 70, 30); px(8, 50, 60); px(7, 45, 45); px(6, 40, 55);
px(101, 66, 50);                       // the blocker: 6u dead ahead on his line
px(102, 80, 60); px(103, 80, 40);      // rest of the defence deep
px(104, 75, 20); px(105, 75, 80); px(106, 50, 30); px(107, 45, 70); px(108, 40, 50);
px(100, 97, 50);
eng.ball.x = 60; eng.ball.y = 50;
{
  const tally = {}; let around = 0, intoHim = 0; const N = 2000;
  for (let i = 0; i < N; i++) {
    VNOW += 16;
    const it = eng._carrierIntent(9, VNOW);
    const key = it.through ? 'through' : it.mode;
    tally[key] = (tally[key] || 0) + 1;
    if (it.mode === 'carry') {
      // does the chosen ray dodge the blocker at (66,50)?
      const dx = it.tx - 60, dy = it.ty - 50, dd = Math.hypot(dx, dy) || 1;
      const tt = ((66 - 60) * dx + (50 - 50) * dy) / (dd * dd);
      const perp = Math.hypot(66 - (60 + dx * Math.max(0, Math.min(1, tt))), 50 - (50 + dy * Math.max(0, Math.min(1, tt))));
      if (perp > 2.5) around++; else intoHim++;
    }
  }
  console.log('scene F: blocker dead ahead at 6u, space everywhere else');
  for (const k of Object.keys(tally)) console.log(`  ${k.padEnd(7)} ${(100 * tally[k] / N).toFixed(1)}%`);
  console.log(`  carries AROUND the blocker: ${(100 * around / N).toFixed(1)}%   straight into him: ${(100 * intoHim / N).toFixed(1)}%`);
}

// ── SCENE G: THE CHASE — striker clean through at (80,50), a recovering CB at
// his back. G0: the chaser is slow → ignore him, carry on. G1: the chaser is
// RAPID → he feels the catch coming and releases early (shot share jumps).
// G2: same rapid chaser, but the striker is an ox (strength/balance 90) — he
// can shield the contact, so the carry returns. ─────────────────────────────
function chaseScene(label, chaserPace, shieldAttrs) {
  px(9, 80, 50);                       // carrier: clean through
  px(10, 72, 35); px(8, 68, 60); px(7, 60, 45); px(6, 55, 55);
  px(101, 77, 49);                     // the recovering CB, 3u off his back
  px(102, 70, 62); px(103, 70, 38); px(104, 65, 25);
  px(105, 60, 70); px(106, 55, 45); px(107, 52, 55); px(108, 50, 30);
  px(109, 45, 60); px(110, 45, 40);
  px(100, 97, 50);
  eng.ball.x = 80; eng.ball.y = 50;
  const cb = sim.cpuTeam.onField[1];   // slot 101
  const st = sim.playerTeam.onField[9];
  cb.pace = chaserPace;
  st.strength = shieldAttrs; st.balance = shieldAttrs;
  const tally = {}; const N = 2000;
  for (let i = 0; i < N; i++) {
    VNOW += 16;
    const it = eng._carrierIntent(9, VNOW);
    const key = it.through ? 'through' : it.mode;
    tally[key] = (tally[key] || 0) + 1;
  }
  console.log(label);
  for (const k of Object.keys(tally)) console.log(`  ${k.padEnd(7)} ${(100 * tally[k] / N).toFixed(1)}%`);
  cb.pace = 70; st.strength = 70; st.balance = 70;     // restore
  return tally;
}
const g0 = chaseScene('scene G0: clean through (80,50), SLOW chaser 3u behind (pace 50)', 50, 70);
const g1 = chaseScene('scene G1: same, RAPID chaser (pace 92) — should release earlier', 92, 70);
const g2 = chaseScene('scene G2: rapid chaser, but the striker shields like an ox (str/bal 90)', 92, 90);
const pct = (t) => (100 * ((t.shoot || 0) + (t.pass || 0) + (t.through || 0)) / 2000);
console.log(`  RELEASE share (shoot+pass): G0 ${pct(g0).toFixed(1)}%  →  G1 ${pct(g1).toFixed(1)}%  (chase felt)  →  G2 ${pct(g2).toFixed(1)}%  (shielded off)`);
