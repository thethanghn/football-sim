/* engine-moves-diag.cjs — watch the ROLE-MOVES layer over full matches:
 * which runs fire, for which roles, how often — and that quality matters
 * (sharp readers start their runs sooner than poor ones).
 */
'use strict';
global.xtValue = function (x, y, side) { const xc = Math.max(0, Math.min(100, x)), yc = Math.max(0, Math.min(100, y)); const fwdX = side === 'player' ? xc : 100 - xc, xN = fwdX / 100, yOff = Math.abs(yc - 50) / 50; return (0.005 + 0.395 * Math.pow(xN, 3)) * (1 - yOff * 0.55 * xN); };
const ContinuousEngine = require('../continuous-engine.js');
let _seed = 0xFACE42;
function srand() { _seed ^= _seed << 13; _seed ^= _seed >>> 17; _seed ^= _seed << 5; return ((_seed >>> 0) % 1e6) / 1e6; }
Math.random = srand;
let VNOW = 0; performance.now = () => VNOW;

const FORMATION = ['GK', 'RB', 'CB', 'CB', 'LB', 'RM', 'CM', 'CM', 'LM', 'ST', 'ST'];
const KEYS = ['pace', 'finishing', 'composure', 'passing', 'creativity', 'dribbling', 'strength', 'anticipation', 'tackling', 'balance', 'determination', 'decisions', 'vision', 'positioning'];
const HOME_XY = [[8, 50], [24, 82], [20, 60], [20, 40], [24, 18], [48, 80], [44, 58], [44, 42], [48, 20], [66, 58], [66, 42]];
function mk(id, pos, nm, q) { const p = { id, position: pos, naturalPosition: pos, overall: 70, name: nm, condition: 100, instructions: {} }; for (const k of KEYS) p[k] = q; return p; }
function team(base, q) { const of = []; for (let i = 0; i < 11; i++) of.push(mk(base + i, FORMATION[i], (base ? 'A' : 'H') + i, q)); return { onField: of }; }
function homeMap() { const m = new Map(); for (let i = 0; i < 11; i++) { const [x, y] = HOME_XY[i]; m.set(i, { x, y }); m.set(100 + i, { x: 100 - x, y }); } return m; }

function run(quality) {
  const tac = { mentality: 'normal', passing: 'mixed', counterAttack: 'no', closingDown: 'standard' };
  const sim = { playerTeam: team(0, quality), cpuTeam: team(100, quality), tactics: tac, cpuTactics: tac,
    isRunning: true, isPaused: false, matchSpeed: 'normal', playerScore: 0, cpuScore: 0, matchTime: 0,
    matchFlow: { _home: homeMap(), _suspendAutoMovers() {}, _startBallFrameLoop() {} },
    addEvent() {}, updateUI() {} };
  const eng = new ContinuousEngine(sim); eng._externalClock = true;
  eng._seed(); eng._kickoff('player');

  const byName = {}, byRole = {}; let lateSum = 0, lateN = 0;
  const seen = new Set();
  for (let f = 0; f < 17600; f++) {
    VNOW += 16;
    eng._hybridStep(16); eng.advanceClock(16);
    const RM = eng._roleMove || {};
    for (const idStr in RM) {
      const mv = RM[idStr], key = idStr + ':' + mv.until;
      if (seen.has(key)) continue;
      seen.add(key);
      byName[mv.name] = (byName[mv.name] || 0) + 1;
      const role = eng._playerFromSlot(+idStr)?.position || '?';
      byRole[role] = (byRole[role] || 0) + 1;
      lateSum += (mv.startAt - (VNOW - 16)); lateN++;   // proxy for chosen delay
    }
  }
  return { byName, byRole, late: lateN ? lateSum / lateN : 0 };
}

for (const q of [85, 45]) {
  const r = run(q);
  const names = Object.entries(r.byName).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join('  ');
  const roles = Object.entries(r.byRole).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join('  ');
  const total = Object.values(r.byName).reduce((s, v) => s + v, 0);
  console.log(`quality=${q}  runs/match=${total}  avg start delay ${(r.late / 1000).toFixed(2)}s`);
  console.log(`  moves: ${names}`);
  console.log(`  roles: ${roles}`);
}
