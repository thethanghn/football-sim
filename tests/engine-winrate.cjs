/* Win-rate benchmark: 10 strong-vs-weak fixtures, N matches each, engine W/D/L
 * vs the game's own Poisson model (competitions-engine _simClubMatch, no home
 * boost).   node tests/engine-winrate.cjs [N=100] [--seed=1] [--json=out.json]
 * Same fixtures + seeds as test-winrate.html. Exits 1 if any match crashes. */
'use strict';
const { fork } = require('child_process');
const SC = [['Ngang sức 75', 75, 75], ['Ngang sức 90', 90, 90], ['Ngang sức 55', 55, 55], ['A +3', 75, 72], ['A +6', 78, 72],
  ['B +6', 72, 78], ['A +10', 80, 70], ['A +15', 85, 70], ['B +20', 65, 85], ['A +30', 88, 58]];
const arg = (k, d) => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a ? a.split('=')[1] : d; };
const SWAP = process.argv.includes('--swap');   // same squads, sides swapped (side-bias check)
const N = +(process.argv.slice(2).find(a => /^\d+$/.test(a)) || 100), SEED = +arg('seed', 1);
const mix = seed => { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
function theory(diff) {
  const la = Math.max(.2, 1.35 + diff / 12), lb = Math.max(.2, 1.35 - diff / 12);
  const P = l => { const a = [Math.exp(-l)]; for (let k = 1; k < 25; k++) a[k] = a[k - 1] * l / k; return a; };
  const a = P(la), b = P(lb), p = [0, 0, 0];
  a.forEach((x, i) => b.forEach((y, j) => p[i > j ? 0 : i === j ? 1 : 2] += x * y));
  return { p, la, lb };
}

if (process.send) {                                   // ── worker ──
  const S = require('../server/sim-match.js');
  const [w, W] = [+process.env.W_ID, +process.env.W_N], avg = t => t.onField.reduce((s, p) => s + p.overall, 0) / 11;
  const out = SC.map(() => ({ o: [0, 0, 0], t: [0, 0, 0], gh: 0, ga: 0, la: 0, lb: 0, ev: {} })); let crash = 0;
  for (let i = 0; i < N; i++) for (let k = 0; k < SC.length; k++) {
    if ((i * SC.length + k) % W !== w) continue;
    const r = mix(SEED * 1e6 + k * 1000 + i); let home = S.synthTeam(0, SC[k][1] - 70, r), away = S.synthTeam(100, SC[k][2] - 70, r);
    if (SWAP) [home, away] = [away, home];
    try {
      const m = S.simulateMatch({ home, away, seed: 1 + Math.floor(r() * 4e9) }), q = out[k], t = theory(avg(home) - avg(away));
      q.o[m.score.home > m.score.away ? 0 : m.score.home === m.score.away ? 1 : 2]++;
      t.p.forEach((x, j) => q.t[j] += x); q.la += t.la; q.lb += t.lb; q.gh += m.score.home; q.ga += m.score.away;
      for (const e in m.events) q.ev[e] = (q.ev[e] || 0) + m.events[e];
      const tag = (name, re) => { const c = m.commentary.filter(x => re.test(x.text)).length; if (c) q.ev[name] = (q.ev[name] || 0) + c; };
      tag('red', /SENT OFF/); tag('pen', /penalty/i); tag('fk', /Free kick/);
      const key = `s${m.score.home}-${m.score.away}`; q.ev[key] = (q.ev[key] || 0) + 1;
    } catch (e) { crash++; console.error(`CRASH kèo ${k + 1} lần ${i}: ${e.stack.split('\n').slice(0, 3).join(' | ')}`); }
  }
  process.send({ out, crash }, () => process.exit());
} else {                                              // ── parent ──
  const W = Math.min(8, require('os').cpus().length), R = SC.map(() => ({ o: [0, 0, 0], t: [0, 0, 0], gh: 0, ga: 0, la: 0, lb: 0, ev: {} }));
  let left = W, crash = 0;
  for (let w = 0; w < W; w++) fork(__filename, process.argv.slice(2), { env: { ...process.env, W_ID: w, W_N: W } }).on('message', m => {
    crash += m.crash;
    m.out.forEach((q, k) => { for (const f of ['o', 't']) q[f].forEach((x, j) => R[k][f][j] += x); for (const f of ['gh', 'ga', 'la', 'lb']) R[k][f] += q[f]; for (const e in q.ev) R[k].ev[e] = (R[k].ev[e] || 0) + q.ev[e]; });
    if (!--left) report();
  });
  function report() {
    const pc = x => String(Math.round(x * 100)).padStart(3); let mae = 0, floor = 0, chiT = 0, dr = 0, drT = 0, g = 0, gT = 0, n0 = 0;
    console.log('kèo            n   lý thuyết    engine       bàn engine (lý thuyết)   p');
    R.forEach((q, k) => {
      const n = q.o[0] + q.o[1] + q.o[2], p = q.t.map(x => x / n); let chi = 0;
      p.forEach((pi, j) => { mae += Math.abs(q.o[j] / n - pi); floor += Math.sqrt(2 / Math.PI * pi * (1 - pi) / n); chi += (q.o[j] - n * pi) ** 2 / (n * pi); });
      chiT += chi; dr += q.o[1]; drT += q.t[1]; g += q.gh + q.ga; gT += q.la + q.lb; n0 += n;
      console.log(`${SC[k][0].padEnd(13)}${String(n).padStart(4)}  ${p.map(pc).join('/')}  ${q.o.map(x => pc(x / n)).join('/')}   ${(q.gh / n).toFixed(2)}-${(q.ga / n).toFixed(2)} (${(q.la / n).toFixed(2)}-${(q.lb / n).toFixed(2)})   ${Math.exp(-chi / 2).toFixed(3)}`);
    });
    const ev = {}; R.forEach(q => { for (const e in q.ev) if (!/^s\d/.test(e)) ev[e] = (ev[e] || 0) + q.ev[e]; }); for (const e in ev) ev[e] = +(ev[e] / n0).toFixed(2);
    const sum = { n: n0, maePP: +(mae / 30 * 100).toFixed(2), noiseFloorPP: +(floor / 30 * 100).toFixed(2), chi2: +chiT.toFixed(1), chi2Expected: 20,
      drawPct: +(100 * dr / n0).toFixed(1), drawTheoryPct: +(100 * drT / n0).toFixed(1), goals: +(g / n0).toFixed(2), goalsTheory: +(gT / n0).toFixed(2), crash, ev };
    console.log(JSON.stringify(sum));
    const j = arg('json'); if (j) require('fs').writeFileSync(j, JSON.stringify({ sum, R }));
    process.exit(crash ? 1 : 0);
  }
}
