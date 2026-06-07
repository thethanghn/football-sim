/* engine-diag.cjs — one-off diagnostic: why are throw-ins / corners / offsides ~0?
 * Instruments the funnel for each event type over a few matches:
 *   throw-in : does the free ball EVER get near a touchline? what kills it?
 *   corner   : what happens to shots (catch / wide / blocked)? do defenders
 *              ever put it behind?
 *   offside  : how often is the flag SET at a pass, and what clears it before
 *              a flagged man claims?
 */
'use strict';
global.xtValue = function (x, y, side) { const xc = Math.max(0, Math.min(100, x)), yc = Math.max(0, Math.min(100, y)); const fwdX = side === 'player' ? xc : 100 - xc, xN = fwdX / 100, yOff = Math.abs(yc - 50) / 50; return (0.005 + 0.395 * Math.pow(xN, 3)) * (1 - yOff * 0.55 * xN); };
const ContinuousEngine = require('../continuous-engine.js');
let _seed = 0x2545f491;
function srand() { _seed ^= _seed << 13; _seed ^= _seed >>> 17; _seed ^= _seed << 5; return ((_seed >>> 0) % 1e6) / 1e6; }
Math.random = srand;
const FORMATION = ['GK', 'RB', 'CB', 'CB', 'LB', 'RM', 'CM', 'CM', 'LM', 'ST', 'ST'];
const HOME = { GK: [8, 50], RB: [24, 82], CB: [20, 60], CB2: [20, 40], LB: [24, 18], RM: [48, 80], CM: [44, 58], CM2: [44, 42], LM: [48, 20], ST: [66, 58], ST2: [66, 42] };
const KEYS = ['pace', 'finishing', 'composure', 'passing', 'creativity', 'dribbling', 'strength', 'anticipation', 'tackling', 'balance', 'determination', 'decisions', 'vision', 'positioning'];
const cl = (v, a, b) => Math.max(a, Math.min(b, v));
function mk(id, pos, ov, nm) { const p = { id, position: pos, naturalPosition: pos, overall: ov, name: nm, condition: 100, instructions: {} }; for (const k of KEYS) p[k] = cl(ov + (srand() - 0.5) * 24, 30, 95); return p; }
function team(base, bias) { const seen = {}, of = []; for (let i = 0; i < 11; i++) { const pos = FORMATION[i]; const k = seen[pos] ? pos + '2' : pos; seen[pos] = 1; of.push(mk(base + i, pos, 70 + bias, (base ? 'A' : 'H') + i)); } return { onField: of }; }
const hm = new Map(); const slots = ['GK', 'RB', 'CB', 'CB2', 'LB', 'RM', 'CM', 'CM2', 'LM', 'ST', 'ST2'];
for (let i = 0; i < 11; i++) { const [x, y] = HOME[slots[i]]; hm.set(i, { x, y }); hm.set(100 + i, { x: 100 - x, y }); }
const tac = { mentality: 'normal', passing: 'mixed', counterAttack: 'no', closingDown: 'standard' };
let VNOW = 0; performance.now = () => VNOW;

const D = {
  passes: 0, shots: 0, duels: 0, spills: 0,
  // throw-in funnel
  freeNearTouch: 0,          // free-ball frames with y<4 or y>96
  freeBallMaxY: 0,           // max |y-50| any free ball reached
  claimNearTouch: 0,         // claims that happened within 4u of a touchline
  // corner funnel
  gkClaims: 0, gkClaimShot: 0, wideShots: 0, defClaimsOwnThird: 0,
  // offside funnel
  flagSet: 0, flagClearedByDuel: 0, flagClearedByLegalTouch: 0, offsideAwarded: 0,
  // striker-vs-line geometry at pass moments
  gapSum: 0, gapN: 0, beyondAtPass: 0,
  // engine counters
  parry: 0, deflection: 0, clears: 0,
};

function runMatch() {
  const sim = { playerTeam: team(0, 5), cpuTeam: team(100, 0), tactics: tac, cpuTactics: tac,
    isRunning: true, isPaused: false, matchSpeed: 'normal', playerScore: 0, cpuScore: 0, matchTime: 0,
    matchFlow: { _home: hm, _suspendAutoMovers() {}, _startBallFrameLoop() {} },
    addEvent(t, k) { if (k === 'offside') D.offsideAwarded++; }, updateUI() {} };
  VNOW = 0;
  const eng = new ContinuousEngine(sim); eng._externalClock = true;

  const origRelease = eng._release.bind(eng);
  eng._release = function (id, it, now) {
    if (it.mode === 'pass') {
      // geometry: how far behind the offside line is the MOST advanced team-mate?
      const team = id < 100 ? 'player' : 'cpu', dirn = team === 'player' ? 1 : -1;
      const lineX = this._offsideLineX(team), base = id < 100 ? 0 : 100;
      let most = -1e9;
      for (let i = 1; i < 11; i++) {
        const pp = this.players[base + i]; if (!pp || base + i === id) continue;
        const adv = dirn > 0 ? pp.x : 100 - pp.x;
        if (adv > most) most = adv;
      }
      const lineAdv = dirn > 0 ? lineX : 100 - lineX;
      D.gapSum += lineAdv - most; D.gapN++;
      if (most > lineAdv + 0.4) D.beyondAtPass++;
    }
    origRelease(id, it, now);
    if (it.mode === 'shoot') D.shots++;
    else if (it.mode === 'clear') D.clears++;
    else { D.passes++; if (this._offsideFlagged) D.flagSet++; }
  };
  const origDuel = eng._duelWin.bind(eng);
  eng._duelWin = function (t, c) {
    D.duels++;
    const hadFlag = !!this._offsideFlagged;
    const won = origDuel(t, c);
    if (won) { D.spills++; if (hadFlag) D.flagClearedByDuel++; }
    return won;
  };
  const origResolve = eng._resolve.bind(eng);
  eng._resolve = function (now) {
    const b = this.ball, freeBefore = this.currentCarrier == null;
    const hadFlag = !!this._offsideFlagged;
    if (freeBefore) {
      const dy = Math.abs(b.y - 50);
      if (dy > D.freeBallMaxY) D.freeBallMaxY = dy;
      if (b.y < 4 || b.y > 96) D.freeNearTouch++;
      var wasShot = Math.hypot(b.vx, b.vy) > 14;
    }
    origResolve(now);
    if (freeBefore && this.currentCarrier != null) {
      const c = this.currentCarrier, p = this.players[c];
      if (p && (p.y < 4 || p.y > 96)) D.claimNearTouch++;
      if (c === 0 || c === 100) { D.gkClaims++; if (wasShot) D.gkClaimShot++; }
      // defender gathering in own third (the man who'd concede a corner IRL)
      const team = c < 100 ? 'player' : 'cpu';
      if ((team === 'player' && p.x < 33) || (team === 'cpu' && p.x > 67)) D.defClaimsOwnThird++;
      if (hadFlag && !this._offsideFlagged) D.flagClearedByLegalTouch++;
    }
  };
  eng._seed();
  eng._kickoff(srand() < 0.5 ? 'player' : 'cpu');
  let stuck = 0;
  for (let f = 0; f < 17600; f++) {
    VNOW += 16; eng.advanceClock(16); eng._hybridStep(16);
    const b = eng.ball;
    if (eng.currentCarrier == null && Math.hypot(b.vx, b.vy) < 0.05) {
      stuck++;
      if (stuck === 94) {   // ~1.5s stationary & unclaimed — dump the scene
        let nd = 999, nid = null;
        for (const idS in eng.players) { const pp = eng.players[idS]; const d = Math.hypot(pp.x - b.x, pp.y - b.y); if (d < nd) { nd = d; nid = +idS; } }
        const it = eng._intent[nid] || {};
        console.log(`  STUCK ball=(${b.x.toFixed(1)},${b.y.toFixed(1)}) airLeft=${(b.airLeft || 0).toFixed(1)} nearest=#${nid} d=${nd.toFixed(2)} mode=${it.mode} int=(${(it.tx || 0).toFixed(1)},${(it.ty || 0).toFixed(1)}) down=${eng._isDown(nid, VNOW)} noReclaim=${JSON.stringify(eng._noReclaim)}`);
      }
    } else stuck = 0;
  }
  D.parry += eng.counters.parry || 0; D.deflection += eng.counters.deflection || 0;
}

const N = 3;
for (let i = 0; i < N; i++) runMatch();
const per = v => (v / N).toFixed(1);
console.log(`over ${N} matches (per-match):`);
console.log(`passes ${per(D.passes)}  shots ${per(D.shots)}  duels ${per(D.duels)}  spills(lost duels) ${per(D.spills)}`);
console.log(`-- throw-in funnel --`);
console.log(`free-ball frames within 4u of touchline   ${per(D.freeNearTouch)}`);
console.log(`max |y-50| any free ball reached (abs)     ${D.freeBallMaxY.toFixed(1)}  (touchline = 50)`);
console.log(`claims made within 4u of a touchline       ${per(D.claimNearTouch)}`);
console.log(`-- corner funnel --`);
console.log(`GK claims ${per(D.gkClaims)} (of which shots ${per(D.gkClaimShot)})  defender-claims-own-third ${per(D.defClaimsOwnThird)}`);
console.log(`clears ${per(D.clears)}  parries ${per(D.parry)}  deflections ${per(D.deflection)}`);
console.log(`-- offside funnel --`);
console.log(`avg gap most-advanced-attacker BEHIND line at pass  ${(D.gapSum / (D.gapN || 1)).toFixed(1)}u  (beyond-line at pass: ${per(D.beyondAtPass)}/match)`);
console.log(`flag set at pass     ${per(D.flagSet)}  (of ${per(D.passes)} passes)`);
console.log(`cleared by duel      ${per(D.flagClearedByDuel)}`);
console.log(`cleared by legal claim ${per(D.flagClearedByLegalTouch)}`);
console.log(`offsides awarded     ${per(D.offsideAwarded)}`);
