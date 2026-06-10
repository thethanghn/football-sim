/* engine-gk-diag.cjs — watch the GOAL-KICK PHASE up close over a few matches:
 * short/long choice mix (by tactic), phase duration, where long kicks land,
 * whether the kicking team keeps the ball, and that no phase ever deadlocks.
 */
'use strict';
global.xtValue = function (x, y, side) { const xc = Math.max(0, Math.min(100, x)), yc = Math.max(0, Math.min(100, y)); const fwdX = side === 'player' ? xc : 100 - xc, xN = fwdX / 100, yOff = Math.abs(yc - 50) / 50; return (0.005 + 0.395 * Math.pow(xN, 3)) * (1 - yOff * 0.55 * xN); };
const ContinuousEngine = require('../continuous-engine.js');
let _seed = 0xBEEF01;
function srand() { _seed ^= _seed << 13; _seed ^= _seed >>> 17; _seed ^= _seed << 5; return ((_seed >>> 0) % 1e6) / 1e6; }
Math.random = srand;
let VNOW = 0; performance.now = () => VNOW;

const FORMATION = ['GK', 'RB', 'CB', 'CB', 'LB', 'RM', 'CM', 'CM', 'LM', 'ST', 'ST'];
const KEYS = ['pace', 'finishing', 'composure', 'passing', 'creativity', 'dribbling', 'strength', 'anticipation', 'tackling', 'balance', 'determination', 'decisions', 'vision', 'positioning'];
const HOME_XY = [[8, 50], [24, 82], [20, 60], [20, 40], [24, 18], [48, 80], [44, 58], [44, 42], [48, 20], [66, 58], [66, 42]];
function mk(id, pos, nm) { const p = { id, position: pos, naturalPosition: pos, overall: 70, name: nm, condition: 100, instructions: {} }; for (const k of KEYS) p[k] = 55 + srand() * 30; return p; }
function team(base) { const of = []; for (let i = 0; i < 11; i++) of.push(mk(base + i, FORMATION[i], (base ? 'A' : 'H') + i)); return { onField: of }; }
function homeMap() { const m = new Map(); for (let i = 0; i < 11; i++) { const [x, y] = HOME_XY[i]; m.set(i, { x, y }); m.set(100 + i, { x: 100 - x, y }); } return m; }

function run(passingStyle, oppClosing) {
  const tac = { mentality: 'normal', passing: passingStyle, counterAttack: 'no', closingDown: 'standard' };
  const opTac = { mentality: 'normal', passing: 'mixed', counterAttack: 'no', closingDown: oppClosing };
  const sim = { playerTeam: team(0), cpuTeam: team(100), tactics: tac, cpuTactics: opTac,
    isRunning: true, isPaused: false, matchSpeed: 'normal', playerScore: 0, cpuScore: 0, matchTime: 0,
    matchFlow: { _home: homeMap(), _suspendAutoMovers() {}, _startBallFrameLoop() {} },
    addEvent() {}, updateUI() {} };
  const eng = new ContinuousEngine(sim); eng._externalClock = true;
  eng._seed(); eng._kickoff('player');

  const gks = [];      // one record per goal-kick phase
  let active = null;
  const origRelease = eng._release.bind(eng);
  eng._release = function (id, it, now) {
    if (it.restart && active) {
      active.mode = eng._gkRestart ? eng._gkRestart.mode : active.modeSeen;
      active.kickAt = VNOW; active.tx = it.tx; active.ty = it.ty;
      active.dist = Math.hypot(it.tx - this.players[id].x, it.ty - this.players[id].y);
      active.kicker = id;
    }
    return origRelease(id, it, now);
  };

  for (let f = 0; f < 17600; f++) {
    VNOW += 16;
    eng._hybridStep(16); eng.advanceClock(16);
    if (eng._gkRestart && !active) active = { team: eng._gkRestart.team, awardAt: VNOW, modeSeen: null };
    if (active && eng._gkRestart && eng._gkRestart.mode) active.modeSeen = eng._gkRestart.mode;
    if (active && !eng._gkRestart) {
      // phase over — who has it 3 s later? (retention probe)
      active.phaseMs = (active.kickAt || VNOW) - active.awardAt;
      gks.push(active); const rec = active; active = null;
      rec._probeAt = VNOW + 3000; rec._eng = eng;
    }
    for (const g of gks) {
      if (g._probeAt && VNOW >= g._probeAt) {
        const c = eng.currentCarrier;
        g.kept = c != null ? ((c < 100 ? 'player' : 'cpu') === g.team) : null;
        g._probeAt = null;
      }
    }
  }
  return gks;
}

const cfgs = [['short', 'standard'], ['mixed', 'standard'], ['direct', 'standard'], ['short', 'always']];
for (const [style, closing] of cfgs) {
  const gks = [].concat(run(style, closing), run(style, closing), run(style, closing));
  const short = gks.filter(g => g.modeSeen === 'short'), long = gks.filter(g => g.modeSeen === 'long');
  const unkicked = gks.filter(g => !g.kickAt).length;
  const avgMs = gks.length ? gks.reduce((s, g) => s + (g.phaseMs || 0), 0) / gks.length : 0;
  const longX = long.length ? long.reduce((s, g) => s + (g.team === 'player' ? g.tx : 100 - g.tx), 0) / long.length : 0;
  const keptN = gks.filter(g => g.kept != null);
  const kept = keptN.length ? (100 * keptN.filter(g => g.kept).length / keptN.length) : 0;
  console.log(`GK=${style.padEnd(6)} oppClose=${closing.padEnd(8)} | n=${String(gks.length).padStart(2)}  short ${String(short.length).padStart(2)} / long ${String(long.length).padStart(2)}` +
    `  phase ${(avgMs / 1000).toFixed(1)}s  long-kick lands adv ${longX.toFixed(0)}  kept@3s ${kept.toFixed(0)}%  UNKICKED ${unkicked}`);
}
