/* ============================================================================
 * sim-match.js — SERVER-AUTHORITATIVE, deterministic match simulator.
 *
 * This is the core of multiworld play. Two human-managed clubs meet; the match
 * MUST be simulated here (never on a client) or it is trivially cheatable. Given
 * the same inputs + seed, this returns a byte-for-byte identical result, so the
 * result can be stored and the outcome trusted.
 *
 *   const { simulateMatch, synthTeam } = require('./sim-match.js');
 *   const r = simulateMatch({
 *     home: teamA, away: teamB,
 *     homeTactics: {...}, awayTactics: {...},
 *     seed: 123456,
 *   });
 *   // r = { seed, score:{home,away}, events, scorers, commentary }
 *
 * WHY A SEED HACK, NOT A THREADED RNG:
 *   continuous-engine.js calls bare Math.random() ~74 times. Rather than thread
 *   a seeded rng through every call site, we install a seeded PRNG as the global
 *   Math.random for the duration of ONE match, then restore it. This mirrors
 *   exactly what tests/engine-smoke.cjs does, so behaviour is identical to the
 *   validated headless harness.
 *
 * CONCURRENCY WARNING (read before deploying):
 *   Overriding Math.random + performance.now is PROCESS-GLOBAL. Do NOT run two
 *   simulateMatch() calls concurrently in the same process/isolate — their RNG
 *   streams would interleave and determinism breaks. Run ONE match per
 *   invocation (Supabase Edge Function / worker), or serialize a queue. The
 *   try/finally below restores the globals so sequential calls are safe.
 * ========================================================================== */
'use strict';

// The engine captures `global.xtValue` at load time (football-sim.js:93), so it
// MUST exist as a global BEFORE continuous-engine.js is required. This is the
// real expected-threat value surface, copied from engine-smoke.cjs.
if (typeof global.xtValue !== 'function') {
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
}

const ContinuousEngine = require('../continuous-engine.js');

// ── seeded PRNG (xorshift32, identical to engine-smoke.cjs) ────────────────
function makeRng(seed) {
  let s = seed >>> 0 || 0x2545f491;
  return function () {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return ((s >>> 0) % 1e6) / 1e6;
  };
}

// ── formation scaffolding (mirrors engine-smoke.cjs) ──────────────────────
const FORMATION = ['GK', 'RB', 'CB', 'CB', 'LB', 'RM', 'CM', 'CM', 'LM', 'ST', 'ST'];
const HOME_XY = {
  GK: [8, 50], RB: [24, 82], CB: [20, 60], CB2: [20, 40], LB: [24, 18],
  RM: [48, 80], CM: [44, 58], CM2: [44, 42], LM: [48, 20], ST: [66, 58], ST2: [66, 42],
};
const ATTR_KEYS = ['pace', 'finishing', 'composure', 'passing', 'creativity', 'dribbling',
  'strength', 'anticipation', 'tackling', 'balance', 'determination', 'decisions',
  'vision', 'positioning'];

function clampN(v, a, b) { return Math.max(a, Math.min(b, v)); }

function homeMap() {
  const m = new Map();
  const slots = ['GK', 'RB', 'CB', 'CB2', 'LB', 'RM', 'CM', 'CM2', 'LM', 'ST', 'ST2'];
  for (let i = 0; i < 11; i++) {
    const [x, y] = HOME_XY[slots[i]];
    m.set(i, { x, y });
    m.set(100 + i, { x: 100 - x, y });
  }
  return m;
}

/**
 * Build a synthetic, roster-shaped team for TESTING when you don't have real DB
 * data. Real multiworld matches pass DB clubs instead (see normalizeTeam()).
 */
function synthTeam(base, overallBias, rng) {
  const r = rng || Math.random;
  const seen = {}, onField = [];
  for (let i = 0; i < 11; i++) {
    const pos = FORMATION[i];
    seen[pos] = 1;
    const overall = 70 + overallBias + (r() - 0.5) * 10;
    const p = { id: base + i, position: pos, naturalPosition: pos, overall,
      name: `${base ? 'A' : 'H'}${i}`, condition: 100, instructions: {} };
    for (const k of ATTR_KEYS) p[k] = clampN(overall + (r() - 0.5) * 24, 30, 95);
    if (pos === 'GK') { p.tackling = 30; p.finishing = 25; }
    if (['CB', 'RB', 'LB', 'SW'].includes(pos)) { p.tackling += 12; p.finishing -= 18; }
    if (['ST', 'CF', 'LW', 'RW'].includes(pos)) { p.finishing += 14; p.pace += 8; }
    if (['CM', 'CAM', 'CDM'].includes(pos)) { p.passing += 10; p.vision += 8; }
    for (const k of ATTR_KEYS) p[k] = clampN(p[k], 25, 96);
    onField.push(p);
  }
  return { onField, _key: () => FORMATION };
}

/**
 * Coerce a team from the DB (or synthTeam) into the shape the engine reads:
 * ids must be 0..10 for home and 100..110 for away (the engine keys off the
 * <100 / >=100 split to tell the sides apart). We RE-ID a copy so the caller's
 * globally-unique DB ids are preserved on the players' `dbId` field for the
 * result mapping, while the engine sees the numeric slots it expects.
 */
function normalizeTeam(team, base) {
  const src = team.onField || team.players || team;
  const onField = src.slice(0, 11).map((p, i) => {
    const q = Object.assign({}, p);
    q.dbId = p.id;              // keep the real (globally-unique) id for mapping back
    q.id = base + i;            // engine slot id
    if (q.condition == null) q.condition = 100;
    if (!q.instructions) q.instructions = {};
    return q;
  });
  return { onField, _key: () => FORMATION, dbClubId: team.id ?? team.clubId ?? null };
}

/**
 * Simulate one full match deterministically.
 *
 * @param {object}  opts
 * @param {object}  opts.home         home club { onField:[players] } (or DB club)
 * @param {object}  opts.away         away club
 * @param {object}  opts.homeTactics  { mentality, passing, counterAttack, closingDown }
 * @param {object}  opts.awayTactics
 * @param {number}  opts.seed         integer seed — SAME seed ⇒ SAME result
 * @param {number} [opts.frames]     safety cap on 60 Hz host frames; the engine ends the match itself
 * @param {function} [opts.onFrame]  called with the engine after every frame (to record a replay)
 * @param {string} [opts.speed]      'slow' | 'normal' | 'fast' — playback rate only, never the result
 * @returns {{seed:number, score:{home:number,away:number}, events:object,
 *            scorers:string[], commentary:string[]}}
 */
function simulateMatch(opts) {
  const seed = (opts.seed >>> 0) || 0x2545f491;
  const frames = opts.frames || 80000;   // safety cap (vslow needs ~70,000 frames)
  const rng = makeRng(seed);

  const home = normalizeTeam(opts.home || synthTeam(0, 5, rng), 0);
  const away = normalizeTeam(opts.away || synthTeam(100, 0, rng), 100);

  const defTac = { mentality: 'normal', passing: 'mixed', counterAttack: 'no', closingDown: 'standard' };
  const homeTactics = Object.assign({}, defTac, opts.homeTactics);
  const awayTactics = Object.assign({}, defTac, opts.awayTactics);

  const events = { goal: 0, shot: 0, save: 0, offside: 0, restart: 0, pass: 0 };
  const commentary = [];
  const scorers = [];

  const sim = {
    playerTeam: home, cpuTeam: away,
    tactics: homeTactics, cpuTactics: awayTactics,
    isRunning: true, isPaused: false, matchSpeed: opts.speed || 'normal',
    playerScore: 0, cpuScore: 0, matchTime: 0,
    matchFlow: { _home: homeMap(), _suspendAutoMovers() {}, _startBallFrameLoop() {} },
    addEvent(text, kind) {
      events[kind] = (events[kind] || 0) + 1;
      const plain = String(text).replace(/<[^>]+>/g, '');
      if (/shoots!/.test(plain)) events.shot = (events.shot || 0) + 1;
      if (kind === 'goal') scorers.push(plain);
      // matchTime is threaded so the replay stream carries a clock.
      commentary.push({ t: this.matchTime, kind, text: plain });
    },
    updateUI() {},
  };

  // ── install deterministic globals; ALWAYS restore in finally ────────────
  const origRandom = Math.random;
  const origNow = (typeof performance !== 'undefined' && performance.now) ? performance.now : null;
  let VNOW = 0;
  if (typeof performance === 'undefined') global.performance = {};
  performance.now = () => VNOW;
  Math.random = rng;

  try {
    const eng = new ContinuousEngine(sim);
    eng._externalClock = true;
    eng._seed();
    eng._kickoff(rng() < 0.5 ? 'player' : 'cpu');

    for (let f = 0; sim.isRunning && f < frames; f++) { eng._hybridStep(16); opts.onFrame?.(eng); }   // one 60 Hz frame of wall time; the engine blows full time itself

    return {
      seed,
      score: { home: sim.playerScore, away: sim.cpuScore },
      homeClubId: home.dbClubId,
      awayClubId: away.dbClubId,
      events,
      scorers,
      commentary,
    };
  } finally {
    Math.random = origRandom;
    if (origNow) performance.now = origNow;
  }
}

module.exports = { simulateMatch, synthTeam, normalizeTeam };
