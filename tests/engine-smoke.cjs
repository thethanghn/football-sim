/* ============================================================================
 * engine-smoke.cjs — headless match harness for ContinuousEngine.
 *
 * Drives continuous-engine.js in Node (no browser) so we can WATCH the sim
 * quantitatively: possession %, shots, goals, turnovers, ball-out-of-bounds,
 * dribble/livelock detection. This is the "watch test-match" loop made
 * measurable — emergent behaviour, not asserted behaviour.
 *
 *   node tests/engine-smoke.cjs [matches] [--seed=N] [--log]
 *
 * Players are synthesised (football-sim.js is browser-bound), but every field
 * the engine reads is supplied with realistic, role-shaped attributes.
 * ========================================================================== */
'use strict';

// The REAL value surface from football-sim.js:93 (the engine captures
// `xtValue` at load time, so it must be a global BEFORE require). This makes
// pass/shoot selection faithful to the browser, not the engine's stub.
global.xtValue = function xtValue(x, y, side) {
  const xc = Math.max(0, Math.min(100, x));
  const yc = Math.max(0, Math.min(100, y));
  const fwdX = side === 'player' ? xc : 100 - xc;
  const xN = fwdX / 100;
  const yOffset = Math.abs(yc - 50) / 50;
  const base = 0.005 + 0.395 * Math.pow(xN, 3.0);
  const centerMult = 1.0 - yOffset * 0.55 * xN;
  return base * centerMult;
};

const ContinuousEngine = require('../continuous-engine.js');

// ── deterministic RNG so runs are reproducible (seedable) ─────────────────
let _seed = 0x2545f491;
function srand() { _seed ^= _seed << 13; _seed ^= _seed >>> 17; _seed ^= _seed << 5; return ((_seed >>> 0) % 1e6) / 1e6; }
const origRandom = Math.random;

// ── VIRTUAL CLOCK ─────────────────────────────────────────────────────────
// The engine reads performance.now() directly to gate deliberation cadence and
// the settle/grace/reclaim timers. Our loop runs all frames in a few ms of real
// time, so we must feed a fake monotonic clock that advances one frame-dt per
// step — otherwise deliberation never fires (frames are 16ms apart in the
// browser's WALL time, not the game clock).
let VNOW = 0;
performance.now = () => VNOW;

// ── synthesise a realistic squad ──────────────────────────────────────────
const FORMATION = ['GK', 'RB', 'CB', 'CB', 'LB', 'RM', 'CM', 'CM', 'LM', 'ST', 'ST'];
// Home layout (player attacks x→100). y in [0,100], x advancement small→own goal.
const HOME_XY = {
  GK: [8, 50], RB: [24, 82], CB: [20, 60], CB2: [20, 40], LB: [24, 18],
  RM: [48, 80], CM: [44, 58], CM2: [44, 42], LM: [48, 20], ST: [66, 58], ST2: [66, 42],
};
const ATTR_KEYS = ['pace', 'finishing', 'composure', 'passing', 'creativity', 'dribbling',
  'strength', 'anticipation', 'tackling', 'balance', 'determination', 'decisions',
  'vision', 'positioning'];

function mkPlayer(id, pos, overall, name) {
  const p = { id, position: pos, naturalPosition: pos, overall, name,
    condition: 100, instructions: {} };
  for (const k of ATTR_KEYS) p[k] = clampN(overall + (srand() - 0.5) * 24, 30, 95);
  // role-shape a few signals so behaviour differentiates
  if (pos === 'GK') { p.tackling = 30; p.finishing = 25; }
  if (['CB', 'RB', 'LB', 'SW'].includes(pos)) { p.tackling += 12; p.finishing -= 18; }
  if (['ST', 'CF', 'LW', 'RW'].includes(pos)) { p.finishing += 14; p.pace += 8; }
  if (['CM', 'CAM', 'CDM'].includes(pos)) { p.passing += 10; p.vision += 8; }
  for (const k of ATTR_KEYS) p[k] = clampN(p[k], 25, 96);
  return p;
}
function clampN(v, a, b) { return Math.max(a, Math.min(b, v)); }

function buildTeam(base, overallBias) {
  const seen = {}, onField = [];
  for (let i = 0; i < 11; i++) {
    const pos = FORMATION[i];
    const key = seen[pos] ? pos + '2' : pos; seen[pos] = 1;
    onField.push(mkPlayer(base + i, pos, 70 + overallBias + (srand() - 0.5) * 10,
      `${base ? 'A' : 'H'}${i}`));
  }
  return { onField, _key: () => FORMATION };
}

function homeMap() {
  // id → {x,y} home spots for both teams (cpu mirrored across x).
  const m = new Map();
  const slots = ['GK', 'RB', 'CB', 'CB2', 'LB', 'RM', 'CM', 'CM2', 'LM', 'ST', 'ST2'];
  for (let i = 0; i < 11; i++) {
    const [x, y] = HOME_XY[slots[i]];
    m.set(i, { x, y });
    m.set(100 + i, { x: 100 - x, y });   // away mirrored
  }
  return m;
}

// ── run one match, return stats ───────────────────────────────────────────
function runMatch(tactics, cpuTactics) {
  const events = { goal: 0, shot: 0, save: 0, offside: 0, restart: 0, pass: 0 };
  const commentary = [];
  const sim = {
    playerTeam: buildTeam(0, 5), cpuTeam: buildTeam(100, 0),
    tactics, cpuTactics,
    isRunning: true, isPaused: false, matchSpeed: 'normal',
    playerScore: 0, cpuScore: 0, matchTime: 0,
    matchFlow: { _home: homeMap(), _suspendAutoMovers() {}, _startBallFrameLoop() {} },
    addEvent(text, kind) {
      events[kind] = (events[kind] || 0) + 1;
      const plain = String(text).replace(/<[^>]+>/g, '');
      if (/shoots!/.test(plain)) events.shot = (events.shot || 0) + 1;   // emitted as kind 'pass'
      // Break restarts down by type so we can see the throw-in/corner/goal-kick mix.
      if (/Throw-in/i.test(plain)) { events.restart = (events.restart || 0) + 1; events.throwin = (events.throwin || 0) + 1; }
      else if (/Corner/i.test(plain)) { events.restart = (events.restart || 0) + 1; events.cornerSP = (events.cornerSP || 0) + 1; }
      else if (/Goal kick/i.test(plain)) { events.restart = (events.restart || 0) + 1; events.goalkick = (events.goalkick || 0) + 1; }
      commentary.push(`[${kind}] ${plain}`);
    },
    updateUI() {},
  };

  VNOW = 0;
  VNOW = 0;
  const eng = new ContinuousEngine(sim);
  eng._externalClock = true;

  // Capture every release (pass / shoot) and its distance, so we can see the
  // pass-length distribution that drives the "long ball" impression.
  const pass = { short: 0, medium: 0, long: 0 }; let shootRel = 0, crossRel = 0;
  const dirMix = { fwd: 0, square: 0, back: 0 };   // pass direction (progression)
  const origRelease = eng._release.bind(eng);
  eng._release = function (id, it, now) {
    const p = this.players[id]; const d = Math.hypot(it.tx - p.x, it.ty - p.y);
    if (it.mode === 'cross') crossRel++;
    if (it.mode === 'shoot') shootRel++;
    else {
      if (d < 15) pass.short++; else if (d <= 32) pass.medium++; else pass.long++;
      const fwdGain = id < 100 ? it.tx - p.x : p.x - it.tx;   // + = toward opp goal
      if (fwdGain > 3) dirMix.fwd++; else if (fwdGain < -3) dirMix.back++; else dirMix.square++;
    }
    return origRelease(id, it, now);
  };

  // Count successful tackles (duel wins that dispossess the carrier).
  let tackles = 0;
  const origDuel = eng._duelWin.bind(eng);
  eng._duelWin = function (t, c) { const w = origDuel(t, c); if (w) tackles++; return w; };

  eng._seed();
  eng._kickoff(srand() < 0.5 ? 'player' : 'cpu');

  // ~90 game-minutes: clock mult 19.2 at 16ms/frame ⇒ ~17,600 frames.
  const DT = 16, FRAMES = 17600;
  let possHome = 0, possAway = 0, possNone = 0, turnovers = 0;
  let oob = 0, carrierHeldFrames = 0, maxHeld = 0;
  let stuckFree = 0, maxStuckFree = 0;
  let outOfPitch = 0, finalThird = 0;
  let lastCarrier = eng.currentCarrier;     // for hold tracking (may go null)
  let lastReal = eng.currentCarrier;        // last NON-null carrier (for turnovers)
  // SHAPE sampling — how well the team holds a formation. Sampled periodically
  // for the home outfield (ids 1..10): length-spread (x stdev), width (y stdev),
  // and the closest pair of team-mates (low = clumping = shape collapsed).
  let shapeN = 0, sumLen = 0, sumWid = 0, sumMinSpace = 0, sumClump = 0;

  for (let f = 0; f < FRAMES; f++) {
    VNOW += DT;                       // advance the virtual wall-clock one frame
    eng.advanceClock(DT);
    eng._hybridStep(DT);

    const c = eng.currentCarrier, b = eng.ball;
    if (c == null) possNone++; else if (c < 100) possHome++; else possAway++;
    // turnover = possession lands with the OTHER team vs the last team to hold it
    if (c != null) {
      if (lastReal != null && (c < 100) !== (lastReal < 100)) turnovers++;
      lastReal = c;
    }
    if (c !== lastCarrier) { lastCarrier = c; carrierHeldFrames = 0; }
    else if (c != null) { carrierHeldFrames++; maxHeld = Math.max(maxHeld, carrierHeldFrames); }
    // ball in either final third (x<33 or x>67)
    if (b.x > 67 || b.x < 33) finalThird++;

    // free ball nobody can claim and not moving = livelock smell — but ANY
    // dead-ball phase (kick-off, penalty, free-kick, etc.) is dead on purpose.
    if (c == null && !eng._deadBall) {
      const sp = Math.hypot(b.vx, b.vy);
      if (sp < 0.05) { stuckFree++; maxStuckFree = Math.max(maxStuckFree, stuckFree); } else stuckFree = 0;
    } else stuckFree = 0;

    if (b.x < 0.5 || b.x > 99.5 || b.y < 0.5 || b.y > 99.5) outOfPitch++;

    // Sample team shape every ~50 frames.
    if (f % 50 === 0) {
      const xs = [], ys = [];
      for (let i = 1; i <= 10; i++) { const pl = eng.players[i]; if (pl) { xs.push(pl.x); ys.push(pl.y); } }
      if (xs.length > 3) {
        const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
        const std = a => { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length); };
        sumLen += std(xs); sumWid += std(ys);
        let minD = 999, clump = 0;
        for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
          const d = Math.hypot(xs[i] - xs[j], ys[i] - ys[j]);
          if (d < minD) minD = d;
          if (d < 4) clump++;                  // pairs sitting on top of each other
        }
        sumMinSpace += minD; sumClump += clump; shapeN++;
      }
    }
  }

  const total = possHome + possAway || 1;
  const passTotal = pass.short + pass.medium + pass.long || 1;
  return {
    score: `${sim.playerScore}-${sim.cpuScore}`,
    events,
    possHomePct: (100 * possHome / total).toFixed(1),
    possAwayPct: (100 * possAway / total).toFixed(1),
    possNonePct: (100 * possNone / FRAMES).toFixed(1),
    turnovers,
    tackles,
    interceptions: Math.max(0, turnovers - tackles),
    restarts: events.restart || 0,
    crosses: crossRel,
    headersAtGoal: eng.counters.header || 0,
    headerClears: eng.counters.headerClear || 0,
    pass, passTotal,
    passShortPct: (100 * pass.short / passTotal).toFixed(0),
    passMedPct: (100 * pass.medium / passTotal).toFixed(0),
    passLongPct: (100 * pass.long / passTotal).toFixed(0),
    finalThirdPct: (100 * finalThird / FRAMES).toFixed(0),
    maxHeldSec: (maxHeld * DT * eng._speedMult() / 1000).toFixed(1),  // wall-sec one player held it
    maxStuckFreeSec: (maxStuckFree * DT / 1000).toFixed(1),
    outOfPitchFrames: outOfPitch,
    dirFwdPct: (100 * dirMix.fwd / (dirMix.fwd + dirMix.square + dirMix.back || 1)).toFixed(0),
    dirSquarePct: (100 * dirMix.square / (dirMix.fwd + dirMix.square + dirMix.back || 1)).toFixed(0),
    dirBackPct: (100 * dirMix.back / (dirMix.fwd + dirMix.square + dirMix.back || 1)).toFixed(0),
    shapeLen: shapeN ? (sumLen / shapeN) : 0,        // length spread (x stdev)
    shapeWid: shapeN ? (sumWid / shapeN) : 0,        // width (y stdev)
    shapeMinSpace: shapeN ? (sumMinSpace / shapeN) : 0,  // avg closest-pair distance
    shapeClump: shapeN ? (sumClump / shapeN) : 0,    // avg # of <4u overlapping pairs
    commentary,
  };
}

// ── main ────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const N = parseInt(args.find(a => /^\d+$/.test(a)) || '5', 10);
const seedArg = args.find(a => a.startsWith('--seed='));
if (seedArg) _seed = parseInt(seedArg.split('=')[1], 10) >>> 0;
const showLog = args.includes('--log');
Math.random = srand;   // make the engine deterministic under our seed

const tac = { mentality: 'normal', passing: 'mixed', counterAttack: 'no', closingDown: 'standard' };
const agg = { goals: [], shots: [], saves: [], offsides: [], turnovers: [], restarts: [], poss: [],
  none: [], held: [], stuck: [], oob: [], pShort: [], pMed: [], pLong: [], passes: [], f3: [] };

for (let m = 0; m < N; m++) {
  const r = runMatch({ ...tac }, { ...tac });
  agg.goals.push(r.events.goal || 0);
  agg.shots.push(r.events.shot || 0);
  agg.saves.push(r.events.save || 0);
  agg.offsides.push(r.events.offside || 0);
  agg.turnovers.push(r.turnovers);
  (agg.tackles || (agg.tackles = [])).push(r.tackles);
  (agg.intercepts || (agg.intercepts = [])).push(r.interceptions);
  agg.restarts.push(r.restarts);
  (agg.crosses || (agg.crosses = [])).push(r.crosses);
  (agg.hAtGoal || (agg.hAtGoal = [])).push(r.headersAtGoal);
  (agg.hClears || (agg.hClears = [])).push(r.headerClears);
  (agg.throwin || (agg.throwin = [])).push(r.events.throwin || 0);
  (agg.cornerSP || (agg.cornerSP = [])).push(r.events.cornerSP || 0);
  (agg.goalkick || (agg.goalkick = [])).push(r.events.goalkick || 0);
  agg.poss.push(+r.possHomePct);
  agg.none.push(+r.possNonePct);
  agg.held.push(+r.maxHeldSec);
  agg.stuck.push(+r.maxStuckFreeSec);
  agg.oob.push(r.outOfPitchFrames);
  agg.pShort.push(+r.passShortPct); agg.pMed.push(+r.passMedPct); agg.pLong.push(+r.passLongPct);
  agg.passes.push(r.passTotal); agg.f3.push(+r.finalThirdPct);
  (agg.shapeLen || (agg.shapeLen = [])).push(r.shapeLen);
  (agg.shapeWid || (agg.shapeWid = [])).push(r.shapeWid);
  (agg.shapeMinSpace || (agg.shapeMinSpace = [])).push(r.shapeMinSpace);
  (agg.shapeClump || (agg.shapeClump = [])).push(r.shapeClump);
  (agg.dirFwd || (agg.dirFwd = [])).push(+r.dirFwdPct);
  (agg.dirSquare || (agg.dirSquare = [])).push(+r.dirSquarePct);
  (agg.dirBack || (agg.dirBack = [])).push(+r.dirBackPct);
  console.log(`match ${m + 1}: score ${r.score}  shots ${r.events.shot || 0}  saves ${r.events.save || 0}  ` +
    `off ${r.events.offside || 0}  TO ${r.turnovers}  restarts ${r.restarts}  poss ${r.possHomePct}/${r.possAwayPct} (none ${r.possNonePct}%)  ` +
    `pass S/M/L ${r.passShortPct}/${r.passMedPct}/${r.passLongPct} (n=${r.passTotal})  f3 ${r.finalThirdPct}%  maxHeld ${r.maxHeldSec}s`);
  if (showLog) { console.log('  — commentary sample —'); r.commentary.slice(0, 40).forEach(c => console.log('   ', c)); }
}

const avg = a => (a.reduce((s, x) => s + x, 0) / a.length);
const sum = a => a.reduce((s, x) => s + x, 0);
console.log('\n=== AGGREGATE over', N, 'matches ===');
console.log(`goals/match      ${avg(agg.goals).toFixed(2)}   (total ${sum(agg.goals)})`);
console.log(`shots/match      ${avg(agg.shots).toFixed(1)}`);
console.log(`saves/match      ${avg(agg.saves).toFixed(1)}`);
console.log(`offsides/match   ${avg(agg.offsides).toFixed(1)}`);
console.log(`turnovers/match  ${avg(agg.turnovers).toFixed(0)}   (tackles ${avg(agg.tackles).toFixed(0)} + interceptions ${avg(agg.intercepts).toFixed(0)})`);
console.log(`restarts/match   ${avg(agg.restarts).toFixed(0)}   (throw-in ${avg(agg.throwin).toFixed(0)} / corner ${avg(agg.cornerSP).toFixed(0)} / goal-kick ${avg(agg.goalkick).toFixed(0)})`);
console.log(`passes/match     ${avg(agg.passes).toFixed(0)}`);
console.log(`crosses/match    ${avg(agg.crosses).toFixed(1)}   headers at goal ${avg(agg.hAtGoal).toFixed(1)} / clearances ${avg(agg.hClears).toFixed(1)}`);
console.log(`pass dist S/M/L  ${avg(agg.pShort).toFixed(0)}% / ${avg(agg.pMed).toFixed(0)}% / ${avg(agg.pLong).toFixed(0)}%   (short<15, med 15-32, long>32 units)`);
console.log(`poss home %      ${avg(agg.poss).toFixed(1)}`);
console.log(`ball loose/flight%${avg(agg.none).toFixed(1)}`);
console.log(`ball in a final third %  ${avg(agg.f3).toFixed(0)}`);
console.log(`max single-carrier hold (s)  worst ${Math.max(...agg.held).toFixed(1)}  avg ${avg(agg.held).toFixed(1)}`);
console.log(`max stuck-free-ball (s)      worst ${Math.max(...agg.stuck).toFixed(1)}  avg ${avg(agg.stuck).toFixed(1)}`);
console.log(`ball-out-of-pitch frames     avg ${avg(agg.oob).toFixed(0)}`);
console.log(`SHAPE length-spread (x std)  ${avg(agg.shapeLen).toFixed(1)}   width (y std) ${avg(agg.shapeWid).toFixed(1)}`);
console.log(`SHAPE closest-pair dist      ${avg(agg.shapeMinSpace).toFixed(1)}   clumped pairs(<4u) ${avg(agg.shapeClump).toFixed(1)}`);
console.log(`PASS direction  fwd ${avg(agg.dirFwd).toFixed(0)}% / square ${avg(agg.dirSquare).toFixed(0)}% / back ${avg(agg.dirBack).toFixed(0)}%`);

Math.random = origRandom;
