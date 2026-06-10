/* engine-ko-diag.cjs — verify the KICK-OFF phase: every goal is followed by a
 * restart from the centre spot, and at the whistle every player (bar the
 * taker) is inside his own half.
 */
'use strict';
global.xtValue = function (x, y, side) { const xc = Math.max(0, Math.min(100, x)), yc = Math.max(0, Math.min(100, y)); const fwdX = side === 'player' ? xc : 100 - xc, xN = fwdX / 100, yOff = Math.abs(yc - 50) / 50; return (0.005 + 0.395 * Math.pow(xN, 3)) * (1 - yOff * 0.55 * xN); };
const ContinuousEngine = require('../continuous-engine.js');
let _seed = 0xD00D11;
function srand() { _seed ^= _seed << 13; _seed ^= _seed >>> 17; _seed ^= _seed << 5; return ((_seed >>> 0) % 1e6) / 1e6; }
Math.random = srand;
let VNOW = 0; performance.now = () => VNOW;

const FORMATION = ['GK', 'RB', 'CB', 'CB', 'LB', 'RM', 'CM', 'CM', 'LM', 'ST', 'ST'];
const KEYS = ['pace', 'finishing', 'composure', 'passing', 'creativity', 'dribbling', 'strength', 'anticipation', 'tackling', 'balance', 'determination', 'decisions', 'vision', 'positioning'];
const HOME_XY = [[8, 50], [24, 82], [20, 60], [20, 40], [24, 18], [48, 80], [44, 58], [44, 42], [48, 20], [66, 58], [66, 42]];
function mk(id, pos, nm) { const p = { id, position: pos, naturalPosition: pos, overall: 70, name: nm, condition: 100, instructions: {} }; for (const k of KEYS) p[k] = 55 + srand() * 30; return p; }
function team(base) { const of = []; for (let i = 0; i < 11; i++) of.push(mk(base + i, FORMATION[i], (base ? 'A' : 'H') + i)); return { onField: of }; }
function homeMap() { const m = new Map(); for (let i = 0; i < 11; i++) { const [x, y] = HOME_XY[i]; m.set(i, { x, y }); m.set(100 + i, { x: 100 - x, y }); } return m; }

let goals = 0, kickoffs = 0, badHalf = 0, phaseMsSum = 0, phases = 0, neverEnded = 0;
for (let m = 0; m < 5; m++) {
  const tac = { mentality: 'normal', passing: 'mixed', counterAttack: 'no', closingDown: 'standard' };
  const sim = { playerTeam: team(0), cpuTeam: team(100), tactics: tac, cpuTactics: tac,
    isRunning: true, isPaused: false, matchSpeed: 'normal', playerScore: 0, cpuScore: 0, matchTime: 0,
    matchFlow: { _home: homeMap(), _suspendAutoMovers() {}, _startBallFrameLoop() {} },
    addEvent(text) { if (/GOAL/.test(String(text))) goals++; }, updateUI() {} };
  const eng = new ContinuousEngine(sim); eng._externalClock = true;
  eng._seed(); eng._kickoff('player');

  let inPhase = true, phaseStart = VNOW;
  for (let f = 0; f < 17600; f++) {
    VNOW += 16;
    eng._hybridStep(16); eng.advanceClock(16);
    if (eng._koRestart && !inPhase) { inPhase = true; phaseStart = VNOW; }
    if (!eng._koRestart && inPhase) {
      // whistle just went — check the picture
      inPhase = false; kickoffs++; phases++; phaseMsSum += VNOW - phaseStart;
      const taker = eng.currentCarrier;
      for (const idStr in eng.players) {
        const id = +idStr; if (id === taker) continue;
        const px = eng.players[id].x;
        if (id < 100 ? px > 52.5 : px < 47.5) { badHalf++; break; }
      }
      if (Math.hypot(eng.ball.x - 50, eng.ball.y - 50) > 4) badHalf++;  // ball must be at the spot
    }
  }
  if (eng._koRestart) neverEnded++;
}
console.log(`goals ${goals}  kickoffs ${kickoffs} (expect goals+5 match-starts = ${goals + 5})`);
console.log(`whistles with a player in the wrong half: ${badHalf}   avg walk-back ${(phaseMsSum / Math.max(1, phases) / 1000).toFixed(1)}s   phases never ended: ${neverEnded}`);
