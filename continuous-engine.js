/* ============================================================================
 * ContinuousEngine — the match engine, rewritten ground-up.
 *
 * ONE model, two layers, no flags and no per-action shortcuts:
 *
 *   DELIBERATION (slow, ~6 Hz) — the decision tree, used purely as GUIDANCE.
 *     It chooses WHAT each player intends (shoot / pass / carry / support /
 *     press / hold) and the ODDS (pass completion, shot quality, duel win) from
 *     the value model (xT) and attributes. It writes an `intent` per player.
 *     It never moves anyone or touches the ball.
 *
 *   EXECUTION (fast, every frame, fixed dt) — the ONLY writer of state.
 *     Players STEER toward their intent; the ball is a physical object.
 *     Possession, tackles, interceptions, receptions, shots, saves, goals and
 *     throw-ins/corners/goal-kicks all EMERGE from proximity + the odds the
 *     deliberation supplied. Nothing is pre-decided; nothing is animated
 *     separately, so there are no stale actions to cancel and no livelocks.
 *
 * Single source of truth: this.players / this.ball. The renderer reads them
 * (via the same contract the old walker used: players[id].{x,y}, the static
 * interpAt, and this.ball). The decision tree is REUSED as the brain
 * (window.xtValue + attribute-driven odds), not reimplemented as heuristics.
 * ========================================================================== */
(function () {
  // The engine draws every random number from its OWN source (setRandom), not the
  // page's Math.random — so the renderer's animations can't perturb a seeded match,
  // and the same seed plays the same match headless and on screen.
  let RNG = null;
  const Math = Object.create(globalThis.Math, { random: { value: () => (RNG || globalThis.Math.random)() } });
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // ONE player-quality model everywhere — the game's own. In a browser it is the
  // global from zone-strength.js; headless (Node / worker) requires the same file.
  const ZS = typeof ZoneStrength !== 'undefined' ? ZoneStrength : require('./zone-strength.js');
  // The value surface — reuse the decision tree's expected-threat function.
  const xt = (typeof xtValue === 'function')
    ? xtValue
    : (x, y, side) => { const f = side === 'player' ? x / 100 : 1 - x / 100; return 0.005 + 0.395 * f * f * f; };

  // ── ONE tuning block ──────────────────────────────────────────────────
  const E = {
    deliberateMs: 170,     // deliberation cadence (intents refresh)
    control:      1.8,     // outfield ball-control radius (units)
    gkReach:      4.2,     // keeper dive radius
    ballFriction: 15,      // free-ball ground deceleration (u/s²)
    shotSpeed:    32,      // struck-shot BASE launch speed (u/s); a power strike rifles it well past this
    passExtra:    4,       // pass launch speed margin over "just reaches"
    shootRange:   26,      // distance to goal at which shooting is considered
    goalY:        [44, 56],// goal-mouth y span
    // Per-mode INTENSITY as a fraction of the player's sprint top-speed. Anchored
    // to real match-tracking: players sprint rarely (~1-3% of distance) and spend
    // most of the game walking/jogging. So only genuine sprint situations — PRESS
    // (closing the ball), a committed run (pushUp), tracking a runner (mark) —
    // sit near the top; SHAPE work (support) is a run, holding position (hold) is
    // a jog. Paired with the arrival ramp below, this gives a realistic
    // walk/jog/run/sprint spread instead of "everyone flat-out, always".
    speedByMode: { press: 0.97, pushUp: 0.84, gk: 0.82, support: 0.55, hold: 0.40,
                   mark: 0.87, carry: 0.85, shoot: 0.78, pass: 0.78, clear: 0.78, cross: 0.78 },
    arriveRamp:   8,       // off-ball: decelerate into position within this many units of target
    walkFloor:    0.32,    // floor of the arrival ramp — a walk-in, not a freeze
    reclaimMs:    260,     // a passer/shooter can't recollect his own ball
    graceMs:      1100,    // a duel loser is DOWN/off-balance this long (no
                           // move/tackle/gather) — lets the winner drive clear
    settleMs:     550,     // touch + look-up before a carrier may pass (rhythm)
    progress:     0.0105,  // value per pitch-unit of forward progression (team
                           // intent — drives attacks instead of sideways circulation)
    retain:       0.14,    // value of a SAFE completed pass that keeps possession
                           // (a patient side circulates to a free man rather than
                           //  forcing it forward; scaled by patience × receiver room)
    lossAvert:    0.20,    // how much a side HATES giving the ball away (added to
                           // the loss cost of a low-completion pass; scaled by
                           // patience — a patient team won't force the 50/50)
    stamina: {
      // Stamina runs on GAME time: the match compresses 90 minutes into a few
      // wall-minutes, so drain/recovery are scaled by the clock multiplier
      // (÷3.2 calibration) — otherwise a "90-minute" match costs ~5 condition
      // and nobody ever tires. Target: outfielders finish around 55–75.
      perUnit:       0.0045, // condition lost per pitch-unit run (~40 over a match)
      carryExtra:    0.45,   // +45% drain while running WITH the ball
      recoverPerSec: 0.015,  // condition regained per (scaled) sec while resting
    },
  };
  const FULL_TIME_MS = 90 * 60 * 1000;   // game clock at the final whistle
  const STEP_MS = 16, CLOCK_MULT = 19.2;  // one physics step; game-ms per simulated ms (90' = 17,578 steps ≈ 4.7 min of football)
  const STEPS_PER_FRAME = { vslow: 0.25, slow: 0.5, normal: 1, fast: 3 };   // playback rate only
  const ATTACK = { player: 1, cpu: -1 };
  const OWN_GOAL_X = { player: 0, cpu: 100 };
  const OPP_GOAL_X = { player: 100, cpu: 0 };

  // ── Tactic / instruction → numeric intent ──────────────────────────────
  // Team mentality is the ROOT of intent. Each level is a DELIBERATE profile,
  // not a sample off one linear knob:
  //   urge     overall attacking intent → progression, risk (λ), support weight
  //   lineGap  how far the backline sits BEHIND the ball (bigger = deeper)
  //   lineCap  highest the backline will climb (advancement units)
  // `urge` is the one root scalar; it shapes the ZONE-VALUE GRID (see
  // _zoneValue) — where on the pitch the team wants bodies. Everything
  // (line height, overlaps, compactness) emerges from that grid + each role's
  // reach, not from hand-set per-role pushes.
  const MENTALITY = {
    'ultra-def': { urge: 0.10 },
    defensive:   { urge: 0.30 },
    normal:      { urge: 0.50 },
    attacking:   { urge: 0.72 },
    'gung-ho':   { urge: 0.92 },
  };
  // Per-ROLE reach — how far a player ranges from his home to occupy a valuable
  // zone. This is what makes the SAME grid produce different shape per role: a
  // wing-back can range into the advanced-wide zones (so he overlaps when they
  // light up); a centre-back can't, so he holds. Forward-biased in use.
  const ROLE_LEASH = {
    GK: 4, SW: 16, CB: 22,
    LB: 30, RB: 30, LWB: 40, RWB: 40,
    CDM: 22, CM: 30, CAM: 36, LM: 34, RM: 34,
    LW: 32, RW: 32, ST: 28, CF: 28,
  };
  // FORMATION-ANCHOR pulls — how far a role is dragged toward the ball from his
  // formation slot. The whole block translates toward the ball while KEEPING its
  // shape (this is what reads as "playing a formation"): defenders hold the line
  // (small pull), midfielders shuttle, attackers commit furthest. LONG_PULL =
  // up/down the pitch (length), LAT_PULL = side-to-side (the team shuffles toward
  // the ball's flank but the wide men keep width).
  const LONG_PULL = {
    GK: 0.05, SW: 0.16, CB: 0.20,
    LB: 0.30, RB: 0.30, LWB: 0.38, RWB: 0.38,
    CDM: 0.26, CM: 0.34, CAM: 0.42, LM: 0.40, RM: 0.40,
    LW: 0.46, RW: 0.46, ST: 0.40, CF: 0.42,
  };
  const LAT_PULL = {
    GK: 0.08, SW: 0.22, CB: 0.22,
    LB: 0.18, RB: 0.18, LWB: 0.20, RWB: 0.20,
    CDM: 0.28, CM: 0.26, CAM: 0.24, LM: 0.16, RM: 0.16,
    LW: 0.16, RW: 0.16, ST: 0.22, CF: 0.22,
  };
  // IN-POSSESSION ATTACKING DEPTH — where a role wants to be RELATIVE TO THE
  // BALL along the attack axis (+ = ahead, toward the opponent goal; − = behind,
  // as a recycle outlet). This builds an attacking ladder instead of everyone
  // clustering on the ball: strikers/wingers run in behind, midfielders support
  // around it, defenders hold a rest line behind. THIS is what gives the carrier
  // forward options — without it the team only has square/back balls and stalls.
  const ATTACK_DEPTH = {
    GK: -42, SW: -26, CB: -22,
    LB: -2, RB: -2, LWB: 5, RWB: 5,
    CDM: -8, CM: 3, CAM: 13, LM: 9, RM: 9,
    LW: 17, RW: 17, ST: 21, CF: 19,
  };
  const PLAYER_MENT = { defensive: -0.18, cautious: -0.12, support: 0, normal: 0, attacking: 0.18 };
  const FWD_RUNS    = { rarely: -0.15, mixed: 0, often: 0.18 };
  const CLOSE_DOWN  = { always: 3, standard: 2, 'stand-off': 1, 'own-half': 2 };  // # of pressers

  // ── OFF-BALL MOVEMENT TABLE (role × situation → weighted runs) ──────────────
  // The off-ball analogue of the on-ball zone table: how a team-mate WITHOUT the
  // ball chooses where to run. Each action carries the role's appetite (`baseW`),
  // a `kind` for the tactic multiplier, a `lean` (how the per-player forwardRuns /
  // mentality instruction tilts it: +1 = a forward run it encourages, −1 = a safe
  // drop it discourages), a `when` D-gate (the live geometry that makes it
  // eligible) and an `at` target. Team-mates roll a DECISIONS-tempered SOFTMAX
  // over the eligible, tactic-weighted menu — a sharp reader takes the best run,
  // a poor one drifts to a lesser one; `positioning` times it. See
  // offball-movement-design.md. The cells reproduce the runs the engine already
  // made (so smoke stays in band); `transAtk` adds the headline new behaviour —
  // a break the instant the ball is won, before the defence re-sets.
  const _mv = (name, baseW, kind, lean, when, at) => ({ name, baseW, kind, lean, when, at });
  // ctx (built in _roleMoveFor) carries: eng, id, team, dir, p, home, a, bx/by,
  // ballAdv, myAdv, mySide, ballSide, ballWide, bc (ball cell), mc (my cell),
  // lean, X(av) → world-x, nopp(x,y) → nearest-opponent distance, mate(roles).
  const A_overlap = _mv('overlap', 0.9, 'wide', 1,
    c => c.ballSide === c.mySide && c.bc.wide >= WIDE_OFFSPINE && c.bc.col > Z_OWN_END && c.ballAdv > c.myAdv - 6
      && (() => { const w = c.mate(c.mySide < 0 ? ['LM', 'LW'] : ['RM', 'RW']);
                  const wWide = w ? Math.abs(w.y - 50) : 99;
                  return wWide < 26 && c.nopp(c.X(Math.min(c.ballAdv + 13, 86)), c.mySide < 0 ? 10 : 90) > 5; })(),
    c => ({ tx: c.X(Math.min(c.ballAdv + 13, 86)), ty: c.mySide < 0 ? 10 : 90 }));
  const A_underlap = _mv('underlap', 0.7, 'narrow', 1,
    c => c.ballSide === c.mySide && c.bc.wide >= WIDE_OFFSPINE && c.bc.col > Z_OWN_END && c.ballAdv > c.myAdv - 6
      && (() => { const w = c.mate(c.mySide < 0 ? ['LM', 'LW'] : ['RM', 'RW']);
                  return (w ? Math.abs(w.y - 50) : 99) >= 26; })(),
    c => ({ tx: c.X(Math.min(c.ballAdv + 7, 76)), ty: 50 + c.mySide * 16 }));
  const A_tuckIn = _mv('tuckIn', 0.9, 'safe', 0,
    c => c.ballSide !== c.mySide && c.bc.wide >= WIDE_OFFSPINE,
    c => ({ tx: null, ty: 50 + c.mySide * 13 }));
  const A_breakWide = _mv('breakWide', 0.8, 'wide', 1,
    c => c.myAdv < 82 && c.nopp(c.X(Math.min(c.ballAdv + 16, 88)), c.mySide < 0 ? 12 : 88) > 5,
    c => ({ tx: c.X(Math.min(c.ballAdv + 16, 88)), ty: c.mySide < 0 ? 12 : 88 }));
  const A_holdWidth = _mv('holdWidth', 0.6, 'wide', 0,
    c => c.ballSide !== c.mySide && c.bc.col >= 6,
    c => ({ tx: c.X(Math.min(c.ballAdv + 9, 86)), ty: c.mySide < 0 ? 11 : 89 }));
  const A_cutInside = _mv('cutInside', c => 0.55 + ((c.a.creativity ?? 60) - 60) / 80, 'narrow', 0,
    c => c.ballSide === c.mySide && c.myAdv > c.ballAdv + 4 && (c.a.creativity ?? 60) > 55,
    c => ({ tx: c.X(Math.min(c.ballAdv + 12, 84)), ty: 50 + c.mySide * 14 }));
  const A_backPost = _mv('backPost', 0.78, 'run', 0,
    c => c.bc.wide >= WIDE_OFFSPINE && c.bc.col >= 8 && c.ballSide !== c.mySide,
    c => ({ tx: c.X(85), ty: 50 - c.ballSide * 12 }));
  const A_sprintChannel = _mv('sprintChannel', 0.8, 'run', 1,
    c => c.myAdv < 84 && c.nopp(c.X(Math.min(c.ballAdv + 18, 90)), 50 + c.mySide * 18) > 5,
    c => ({ tx: c.X(Math.min(c.ballAdv + 18, 90)), ty: 50 + c.mySide * 18 }));
  const A_thirdMan = _mv('thirdMan', 0.65, 'run', 1,
    c => c.bc.col > Z_MID_END && c.eng._boxLoad(c.team) < 2,
    c => ({ tx: c.X(82), ty: c.by < 50 ? 60 : 40 }));
  const A_surgeCentral = _mv('surgeCentral', 0.7, 'run', 1,
    c => c.myAdv < 80,
    c => ({ tx: c.X(Math.min(c.ballAdv + 16, 84)), ty: 50 + (c.home.y - 50) * 0.4 }));
  const A_pullbackSpot = _mv('pullbackSpot', 0.7, 'run', 1,
    c => c.bc.wide >= WIDE_OFFSPINE && c.bc.col >= 8,
    c => ({ tx: c.X(79), ty: 50 - c.ballSide * 5 }));
  const A_runBeyond = _mv('runBeyond', 0.75, 'run', 1,
    c => c.myAdv < 84 && c.nopp(c.X(Math.min(c.ballAdv + 18, 88)), 50 + (c.home.y - 50) * 0.3) > 5,
    c => ({ tx: c.X(Math.min(c.ballAdv + 18, 88)), ty: clamp(50 + (c.home.y - 50) * 0.3, 30, 70) }));
  const A_dropToFeet = _mv('dropToFeet', 0.5, 'safe', -1,
    c => c.bc.col < 6 && c.myAdv > c.ballAdv + 18,
    c => ({ tx: c.X(Math.max(c.ballAdv + 13, 30)), ty: 50 + (c.home.y - 50) * 0.5, suppressPin: true }));
  const A_channel = _mv('channel', 0.6, 'run', 1,
    c => c.bc.col >= 6 && c.bc.col <= 9 && c.bc.wide >= WIDE_OFFSPINE,
    c => ({ tx: null, ty: 50 + c.ballSide * 20 }));
  const A_attackBox = _mv('attackBox', 0.9, 'run', 1,
    c => c.bc.wide >= WIDE_OFFSPINE && c.bc.col >= 8,
    c => { const nearPost = (c.home.y - 50) * c.ballSide > 0; return { tx: c.X(87), ty: 50 + c.ballSide * (nearPost ? 10 : -10) }; });
  const A_stretchInBehind = _mv('stretchInBehind', 0.9, 'run', 1,
    c => c.myAdv < 88 && c.nopp(c.X(Math.min(c.ballAdv + 20, 92)), 50 + (c.home.y - 50) * 0.3) > 4,
    c => ({ tx: c.X(Math.min(c.ballAdv + 20, 92)), ty: clamp(50 + (c.home.y - 50) * 0.3, 28, 72) }));
  const A_screen = _mv('screen', 0.8, 'safe', 0,
    () => true,
    c => ({ tx: c.X(clamp(c.ballAdv - 14, 16, 45)), ty: clamp(50 + (c.by - 50) * 0.5, 25, 75) }));
  // bucket → menus. `in` = in-possession runs (each self-gated by `when`, so the
  // eligible set matches what the if-ladder produced); `out` = defending runs;
  // `transAtk` fires ONLY in the ~0.6 s after winning the ball (break before they
  // set). Roles not listed (GK, CB) make no situational run beyond the anchor.
  const MOVE_TABLE = {
    FB:   { in: [A_overlap, A_underlap], out: [A_tuckIn], transAtk: [A_breakWide] },
    WIDE: { in: [A_holdWidth, A_cutInside, A_backPost], transAtk: [A_sprintChannel] },
    CDM:  { out: [A_screen] },
    CM:   { in: [A_thirdMan], transAtk: [A_surgeCentral] },
    CAM:  { in: [A_thirdMan, A_pullbackSpot], transAtk: [A_runBeyond] },
    ST:   { in: [A_dropToFeet, A_channel, A_attackBox], transAtk: [A_stretchInBehind] },
  };
  const _roleBucket = (role) => {
    if (['LB', 'RB', 'LWB', 'RWB'].includes(role)) return 'FB';
    if (['LM', 'RM', 'LW', 'RW'].includes(role)) return 'WIDE';
    if (['ST', 'CF'].includes(role)) return 'ST';
    if (role === 'CDM' || role === 'CM' || role === 'CAM') return role;
    return null;
  };

  // ── DEFEND TABLE — how a defender ENGAGING the ball chooses his response ─────
  // The defensive analogue of the on-ball ZONE_TABLE / off-ball MOVE_TABLE: an
  // ORDERED ladder of pressure actions, first matching `when` wins (defending is
  // a right-response decision, not a creative dice). The dispatch decides WHO
  // engages (nearest pressers to the ball); this table decides WHAT he does, by
  // the carrier's zone + the match-up. ctx (built in _defendBall) carries: eng,
  // defId, carrierId, team, dp (defender), cp (carrier), gx/gy (our goal),
  // distGoal (carrier→our goal, RADIAL — so a man on the byline isn't "dangerous"),
  // dist (defender→carrier), nearest (is he the closest presser, i.e. the engager
  // vs a cover man), now. A goal-side spot sits `gap` units off the carrier on his
  // line to our goal — the jockey/contain geometry.
  const _dv = (name, kind, when, at) => ({ name, kind, when, at });
  const _goalSide = (c, gap, shadeY = 0) => {
    const d = c.distGoal || 1;
    return { tx: clamp(c.cp.x + (c.gx - c.cp.x) / d * gap, 1, 99),
             ty: clamp(c.cp.y + (c.gy - c.cp.y) / d * gap + (c.gy - c.cp.y) * shadeY, 1, 99),
             mode: 'press' };
  };
  const DEFEND_TABLE = [
    // A SECOND presser doesn't double the lunge — he drops behind the engager,
    // goal-side and shaded to the centre, as the safety / screen of the next pass.
    _dv('cover',     'cover', c => !c.nearest,                          c => _goalSide(c, 7, 0.15)),
    // In SHOOTING RANGE you don't keep backing off — close right down onto the
    // ball, on his line to goal, into tackling range, to BLOCK the shot.
    _dv('blockShot', 'block', c => c.distGoal < E.shootRange + 3,       c => _goalSide(c, 1.2)),
    // It's ON — step onto the ball and challenge (back-to-goal / unsettled /
    // trapped / a duel edge / breaking into the box; judged by _canWinChallenge).
    _dv('challenge', 'duel',  c => c.eng._canWinChallenge(c.defId, c.carrierId, c.now),
                                                                        c => ({ tx: c.cp.x, ty: c.cp.y, mode: 'press' })),
    // Otherwise CONTAIN — jockey a couple of steps off, goal-side, show him wide /
    // backwards rather than diving in and getting beaten.
    _dv('contain',   'jockey', () => true,                             c => _goalSide(c, 2.6)),
  ];

  // ── PITCH SUBZONES (14 × 9) ────────────────────────────────────────────────
  // The pitch carved into TEAM-RELATIVE cells — 14 columns from own goal-line
  // (col 0) to the opponent's (col 13), 9 rows from touchline (0) to touchline
  // (8), the spine at row 4. ONE place to answer "what does a player tend to DO
  // here?" instead of magic distance thresholds (dGoal<35, |y-50|>16, ballAdv>64…)
  // sprinkled through the decision code. Each cell holds action TENDENCIES — gentle
  // multipliers on the live EV, centred on 1 — the prior a real player brings to the
  // zone. The EV still decides; the zone just COLOURS it (shoot more from the D, cross
  // from the wide-and-high cells, keep it in your own half, hack it clear only deep).
  // Computed once from interpretable axes (advancement × width × half-space), so the
  // position logic is a small set of curves in one spot, not numbers everywhere.
  const ZCOLS = 14, ZROWS = 9;
  const _zss = (e, a, b) => Math.max(0, Math.min(1, (e - a) / (b - a)));   // smooth 0→1 ramp
  function _zoneCell(col, row) {
    const adv  = col / (ZCOLS - 1);                                  // 0 own goal … 1 opp goal
    const wide = Math.abs(row - (ZROWS - 1) / 2) / ((ZROWS - 1) / 2);// 0 central … 1 touchline
    const central = 1 - wide;
    const half = Math.max(0, 1 - Math.abs(wide - 0.55) / 0.4);       // peaks in the half-spaces
    return {
      shoot:   1 + 0.45 * _zss(adv, 0.66, 0.96) * central,           // only near goal, best down the spine
      cross:   1 + 0.75 * _zss(adv, 0.5, 0.85) * _zss(wide, 0.5, 0.95), // wide and high
      through: 1 + 0.5  * _zss(adv, 0.45, 0.8) * (0.45 + 0.55 * half),  // slipped in from advanced central/half-space
      carry:   0.82 + 0.4 * _zss(adv, 0.2, 0.7),                     // drive at them mid-to-final third, rarely off your own line
      pass:    1.12 - 0.2 * adv,                                     // circulate most in your own half / midfield
      clear:   adv < 0.18 ? 1.35 : adv < 0.32 ? 1.0 : 0.45,         // a safety hack only deep
    };
  }
  const ZONE_TABLE = (() => {
    const t = [];
    for (let c = 0; c < ZCOLS; c++) { t[c] = []; for (let r = 0; r < ZROWS; r++) t[c][r] = _zoneCell(c, r); }
    return t;
  })();
  // Named COLUMN bands on the grid (team-relative): own third = cols 0-4,
  // middle = 5-8, final = 9-13. So position gates read "ball in the final third"
  // instead of "ballAdv > 64". WIDE band: |row-4| ≥ 3 = the touchline channels,
  // ≥ 2 = off the central spine (half-space and wider).
  const Z_OWN_END = 4, Z_MID_END = 8, WIDE_OFFSPINE = 2, WIDE_CHANNEL = 3;
  // Ceiling on the "go offensive" roll at a phase boundary, by mentality. The
  // actual chance = CAP × perceived-strength, so a side only commits a spell as
  // often as its tactic allows AND as much as it fancies the opponent.
  const ATTACK_CAP  = { 'ultra-def': 0.15, defensive: 0.35, normal: 0.55, attacking: 0.80, 'gung-ho': 0.95 };
  // How long an intent lasts (ms, [min,max] → uniform), by mentality level:
  //   off     an attacking spell — short cautious probes (def) → long sustained
  //           attacks (gung-ho)
  //   def     time sitting in the block between forays — inverse of off
  //   counter the reflex break after winning the ball (× counterAttack tactic)
  const INTENT_MS = {
    'ultra-def': { off: [2000, 3500],  def: [4000, 7000], counter: [2000, 3000] },
    defensive:   { off: [3000, 5500],  def: [3000, 5500], counter: [2500, 4000] },
    normal:      { off: [4000, 7000],  def: [2500, 4500], counter: [3000, 4500] },
    attacking:   { off: [5500, 9000],  def: [2000, 3500], counter: [3500, 5000] },
    'gung-ho':   { off: [7000, 11000], def: [1500, 3000], counter: [4000, 5500] },
  };

  class ContinuousEngine {
    constructor(sim) {
      this.sim = sim;
      this.players = {};          // id → { id, x, y, state, from:null, to:null, seq }
      this.ball = { x: 50, y: 50, vx: 0, vy: 0, z: 0,
                    ownerId: null, physics: null, from: null, to: null, seq: 0 };
      this.currentCarrier = null;
      this._prevCarrier = null;
      this._carrierSince = 0;
      this.matchTime = 0;
      this._externalClock = false;
      this._vnow = 0; this._acc = 0;        // the engine's own clock (ms of simulated football) + step accumulator
      this._intent = {};
      this._hold = {};
      this._goTo = {};
      this._lastDeliberate = 0;
      this._noReclaim = {};            // id → until — a recent toucher can't instantly re-grab
      this._lastTouch = null;
      this._offsideFlagged = null;   // Set of team-mates offside at the last pass
      this._offsidePassTeam = null;
      this._offsideTrap = null;      // active offside-trap step-up { team, targetLineX, since, until }
      this._outOfPlay = null;        // ball out over a line, bouncing off the boarding before the restart sets up
      this._passFrom = null;         // who released the ball now in flight
      this._receivedFrom = {};       // id → { from, until } — don't return it straight away
      this._gkHold = null;           // keeper-has-the-ball-after-a-save distribution phase
      this._throwInRestart = null;   // throw-in reposition phase
      this._fkRestart = null;        // free-kick phase (shot / cross / build-out)
      this._penRestart = null;       // penalty phase (offside routes through _fkRestart build-mode)
      this.recoveryGraceUntil = {};
      // Renderer / debug-panel compatibility:
      this.possessions = [];
      this.decisionLog = [];
      this._lastDecision = {};
      this.counters = {};            // emergent-event tallies (parry/deflection/clear…)
    }

    // Renderer reads the live position from the (tween-less) state.
    static interpAt(p) { return p ? { x: p.x, y: p.y } : null; }

    // ── lifecycle ────────────────────────────────────────────────────────
    // `kick` (optional) fixes who kicks off — a seeded match passes it; unset = the
    // live game's opening kick-off (random side, waits for everyone to be set).
    run(kick) {
      const flow = this.sim.matchFlow;
      if (flow) { flow._walker = this; flow._suspendAutoMovers?.(); }
      this._seed();
      // Kick off with a team that can actually move (the test page may have
      // frozen one side). Default random when both are free.
      const frozen = team => { const b = team === 'player' ? 0 : 100; return this._hold[b + 5] || this._hold[b + 1]; };
      if (kick) this._kickoff(kick);
      else this._kickoff(frozen('cpu') ? 'player' : frozen('player') ? 'cpu' : (Math.random() < 0.5 ? 'player' : 'cpu'), true);   // match start — the spread-out, wait-for-everyone kick-off
      flow?._startBallFrameLoop?.();
    }

    _seed() {
      const flow = this.sim.matchFlow;
      for (const team of ['player', 'cpu']) {
        const base = team === 'player' ? 0 : 100, of = this._onField(team);
        const dir = ATTACK[team], gx = OWN_GOAL_X[team];
        for (let i = 0; i < of.length; i++) {
          const id = base + i;
          const h = flow?._home?.get(id), role = of[i]?.position;
          // MATCH START — the side begins GATHERED IN ITS OWN PENALTY AREA and
          // spreads out to formation across its own half during the kick-off walk
          // (the kick-off phase pulls each man to his slot). The keeper stands on
          // his line; the outfield is staggered across the box, fanned by the y
          // of the slot each man is about to break to — so the spread reads as the
          // team emerging from the box, not eleven dots already in shape. (Only
          // the opening seed does this; post-goal kick-offs keep live positions.)
          let x, y;
          if (role === 'GK') { x = gx + dir * 2; y = 50; }
          else {
            const hy = h?.y ?? (50 + (((i % 5) - 2) * 12));
            const depth = 5 + ((i * 3) % 11);                 // 5..15 deep, staggered rows
            x = clamp(gx + dir * depth, 2, 98);
            y = clamp(50 + (hy - 50) * 0.5, 23, 77);          // compressed into the box mouth
          }
          this.players[id] = { id, x, y, state: 'idle', from: null, to: null, seq: 0 };
        }
      }
    }

    // KICK-OFF is a PHASE (like the goal kick): the ball sits dead on the spot,
    // EVERY player walks back to his own half — formation shape, attackers
    // pulled behind the halfway line — and the taker strolls to the centre
    // circle. Only when he's there (and the walk-back has had its beat) does
    // the ball go live. This is what makes a goal RESTART the game instead of
    // play carrying on from wherever the kick-off taker happened to stand.
    _kickoff(team, opening = false) {
      const base = team === 'player' ? 0 : 100;
      const onField = this._onField(team);
      // The kick-off is taken by ONE man — normally a STRIKER stepping over the
      // ball on the centre spot. Fall back to an attacker, then a central mid.
      // Only men still on the pitch: a sent-off player keeps his onField slot.
      const pick = (...roles) => onField.findIndex((p, i) => this.players[base + i] && roles.includes(p?.position));
      let idx = pick('ST', 'CF');
      if (idx < 0) idx = pick('CAM', 'LW', 'RW');
      if (idx < 0) idx = pick('CM', 'CDM');
      if (idx < 0) idx = onField.findIndex((p, i) => i >= Math.min(5, onField.length - 1) && this.players[base + i]);
      if (idx < 0) idx = 0;
      this.ball.x = 50; this.ball.y = 50; this.ball.vx = 0; this.ball.vy = 0; this.ball.airLeft = 0;
      this.ball.ownerId = null;
      this.currentCarrier = null;            // dead ball — nobody owns it during the walk-back
      this._lastTouch = team;
      // A restart wipes the transient picture: runs, one-twos, dead-ball
      // states and offside flags all belong to the passage that just ended.
      this._clearDeadBall(); this._roleMove = {}; this._runThrough = {};
      this._noReclaim = {}; this._offsideFlagged = null; this._offsidePassTeam = null;
      this._aerialBall = null; this._offsideTrap = null;
      const now = this._vnow;
      // `opening` = the very first kick-off (the side has spread from its penalty
      // area): the whistle waits for EVERY man to be set. A post-goal kick-off
      // doesn't — the players just jog back into their own half and it restarts.
      this._koRestart = { team, taker: base + idx, opening,
                          until: now + this._dur(2400 + Math.random() * 1200) };
      this.sim.addEvent?.('⚽ Kick-off', 'pass', team, 'low');
    }

    _kickoffPhase(now) {
      const R = this._koRestart;
      for (const t of ['player', 'cpu']) {
        const base = t === 'player' ? 0 : 100, of = this._onField(t);
        for (let i = 0; i < of.length; i++) {
          const id = base + i; if (!this.players[id]) continue;
          if (id === R.taker) {
            this._intent[id] = { tx: 50 - ATTACK[R.team] * 1.2, ty: 50, mode: 'pushUp' };
            continue;
          }
          // Own half, formation shape — the front men pull back behind the line.
          const home = this._home(id) || this.players[id];
          const tx = t === 'player' ? Math.min(home.x, 46) : Math.max(home.x, 54);
          this._intent[id] = { tx, ty: home.y, mode: 'pushUp' };
        }
      }
      // THE WHISTLE. At the OPENING kick-off (the side spreading from its penalty
      // area) it waits until EVERY man is SET — each on his target, the taker on
      // the centre spot. A POST-GOAL kick-off doesn't make everyone get perfectly
      // into shape: it just needs both sides back in their own halves (the law)
      // and the taker on the ball, so play restarts promptly. Either way the beat
      // must pass, and an overdue failsafe snaps anyone stuck so it never locks.
      const tp = this.players[R.taker];
      let ready;
      if (R.opening) {
        ready = true;                                            // every man on his slot
        for (const idStr in this.players) {
          const id = +idStr; if (this._hold[id]) continue;       // a frozen player never arrives
          const p = this.players[id], it = this._intent[id];
          if (!p || !it) continue;
          if (Math.hypot(p.x - it.tx, p.y - it.ty) > 2.5) { ready = false; break; }
        }
      } else {
        const arrived = tp && Math.hypot(tp.x - this.ball.x, tp.y - this.ball.y) < 3;
        let allBack = true;                                      // both sides back in their own half
        for (const idStr in this.players) {
          const id = +idStr; if (id === R.taker || this._hold[id]) continue;
          const px = this.players[id].x;
          if (id < 100 ? px > 52 : px < 48) { allBack = false; break; }
        }
        ready = arrived && allBack;
      }
      const overdue = now > R.until + this._dur(9000);          // failsafe — never deadlock
      if ((now >= R.until && ready) || overdue) {
        if (overdue && tp) { tp.x = 50 - ATTACK[R.team] * 1.2; tp.y = 50; }
        // THE KICK-OFF TOUCH — it MUST leave the taker's feet to a team-mate; he
        // can't dribble off the spot. A short pass (square/back to a supporting
        // man) ~always; a shot straight from kick-off is a once-in-a-career
        // rarity, so only a vanishing chance of a speculative effort. The intent
        // is forced and fires THIS beat (_carrierSince back-dated past the settle
        // window); _release clears _koRestart when the ball is away (restart:true).
        this.currentCarrier = R.taker;
        this._lastTouch = R.team;
        this._carrierSince = now - this._dur(E.settleMs) - 50;
        this._intent[R.taker] = (Math.random() < 0.003)
          ? { mode: 'shoot', tx: OPP_GOAL_X[R.team], ty: 50, restart: true, event: 'shot' }
          : this._kickoffPass(R);
      }
    }

    // The kick-off ball: a short pass to a supporting team-mate — square or a
    // touch back, into the clear (a side rolls it off the spot, never dribbles).
    _kickoffPass(R) {
      const team = R.team, dir = ATTACK[team], tp = this.players[R.taker];
      const base = team === 'player' ? 0 : 100, of = this._onField(team);
      let best = null;
      for (let i = 1; i < of.length; i++) {
        const id = base + i; if (id === R.taker || !this.players[id]) continue;
        if (of[i]?.position === 'GK') continue;
        const mp = this.players[id], d = Math.hypot(mp.x - tp.x, mp.y - tp.y);
        if (d < 4 || d > 30) continue;
        const fwd = dir > 0 ? mp.x - tp.x : tp.x - mp.x;        // + = ahead of the ball
        const free = this._laneClear(tp, mp, team) * (0.5 + clamp(this._nearestOppDist(mp, team) / 12, 0, 1) * 0.5);
        const score = free * (fwd <= 2 ? 1.2 : 0.6);           // square / back ball favoured
        if (!best || score > best.score) best = { mp, score };
      }
      const t = best ? best.mp : { x: clamp(tp.x - dir * 8, 4, 96), y: clamp(tp.y + 8, 6, 94) };
      return { mode: 'pass', tx: t.x, ty: t.y, restart: true, event: 'pass' };
    }

    // The clock now ticks inside _step (one fixed step = one slice of match time);
    // kept as a no-op so hosts that still feed it wall-dt don't double-count.
    advanceClock() {}

    // ── the loop: deliberate (guidance) → integrate → resolve ─────────────
    // The host feeds wall-dt; the engine turns it into FIXED 16 ms steps on its own
    // clock. Match speed only changes how many steps run per wall-second, never the
    // football inside a step — so the same seed plays the same match at any speed.
    _hybridStep(dtMs) {
      this._acc = Math.min(this._acc + (dtMs || STEP_MS) * (STEPS_PER_FRAME[this.sim.matchSpeed] || 1), STEP_MS * 12);   // cap: a stalled tab doesn't replay minutes at once
      for (; this._acc >= STEP_MS && this.sim.isRunning && !this.sim.isPaused; this._acc -= STEP_MS) this._step();
    }
    _step() {
      const dt = STEP_MS / 1000, now = (this._vnow += STEP_MS);
      this.sim.matchTime = this.matchTime += STEP_MS * CLOCK_MULT;   // events are stamped off sim.matchTime
      // FULL TIME — the engine ends the match itself (same contract as the old walker).
      if (this.matchTime >= FULL_TIME_MS) {
        this.sim.isRunning = false;
        this.sim.addEvent?.(`⏱ FULL TIME — ${this.sim.playerScore || 0} - ${this.sim.cpuScore || 0}`, 'restart', null, 'high');
        try { this.sim.endMatch?.(); } catch (e) {}
        return;
      }
      // Stamp when a NEW player gains the ball — he then needs a settle window
      // (control + look up) before he can release, so play has rhythm instead
      // of hot-potato instant passing.
      if (this.currentCarrier !== this._prevCarrier) {
        if (this.currentCarrier != null) {
          this._carrierSince = now;
          // Genuine turnover (possession changed TEAMS) → start a counter window
          // for the side that just won it.
          const newTeam = this.currentCarrier < 100 ? 'player' : 'cpu';
          if (this._possTeam && this._possTeam !== newTeam) (this._wonAt || (this._wonAt = {}))[newTeam] = now;
          this._possTeam = newTeam;
          // The keeper's long ball is collected — drop the aerial-gather point so a
          // stale one can't drag a defender (a CB) toward an old landing spot the
          // next time ANY ball goes airborne.
          this._aerialBall = null; this.ball.aerialDuel = false;
        }
        this._prevCarrier = this.currentCarrier;
      }
      if (now - this._lastDeliberate > E.deliberateMs) { this._deliberate(now); this._lastDeliberate = now; }
      this._integrate(dt, now);
      this._resolve(now);
    }

    // ── DELIBERATION — decision tree as guidance, writes intents only ──────
    _deliberate(now) {
      // BALL OUT OF PLAY — it's bouncing off the boarding behind the line; once
      // the beat passes, set up the deferred restart (goal kick / corner / throw).
      if (this._outOfPlay) {
        if (now > this._outOfPlay.until) { const s = this._outOfPlay.setup; this._outOfPlay = null; s(now); }
        return;
      }
      // Restart phases suspend open play: while the kick-off walk-back or the
      // goal-kick gather happens, EVERYONE is repositioning, nobody presses.
      if (this._celebration) { this._celebrationPhase(now); return; }
      if (this._koRestart) { this._kickoffPhase(now); return; }
      if (this._gkRestart) { this._goalKickPhase(now); return; }
      if (this._cornerRestart) { this._cornerPhase(now); return; }
      if (this._gkHold) { this._gkDistributionPhase(now); return; }
      if (this._penRestart) { this._penaltyPhase(now); return; }
      if (this._fkRestart) { this._freeKickPhase(now); return; }
      if (this._throwInRestart) { this._throwInPhase(now); return; }
      this._computeUrges(now);       // dynamic team intent (mentality + counter + score)
      this._buildZoneGrids();        // value every zone on the pitch, per team
      const c = this.currentCarrier;
      if (c != null && this.players[c]) this._intent[c] = this._carrierIntent(c, now);
      // While the ball runs free / flies, the side that LAST PLAYED it keeps its
      // attacking shape — a team doesn't collapse into a defensive block the
      // instant its own pass is in the air. Possession-by-last-touch.
      const posTeam = c != null ? (c < 100 ? 'player' : 'cpu') : (this._lastTouch || null);

      const bx = this.ball.x, by = this.ball.y;
      const pressers = new Set();
      const nearestOf = (team, n) => {
        const base = team === 'player' ? 0 : 100, of = this._onField(team), arr = [];
        for (let i = 1; i < of.length; i++) {
          const p = this.players[base + i]; if (!p) continue;
          if (this._isDown(base + i, now)) continue;           // downed players don't press
          arr.push({ id: base + i, d: Math.hypot(p.x - chase.x, p.y - chase.y) });
        }
        arr.sort((a, b) => a.d - b.d);
        arr.slice(0, n).forEach(r => pressers.add(r.id));
      };
      // CHASE POINT — nobody runs at where a moving ball IS, they run at where
      // it will STOP (flight distance + touchdown roll-out). This is what cuts
      // a through ball out at the drop instead of trailing its vapour, and what
      // sends the receiver to the right spot in the first place.
      const chase = (() => {
        if (c != null) {
          // A man on the ball is CUT OFF, not chased: aim a few units ahead
          // along his carry line, so the defender arrives in his PATH (front
          // arc, clean challenge) instead of on his heels (shielded, foul).
          const cp = this.players[c], ci = this._intent[c];
          if (cp && ci && ci.mode === 'carry') {
            const dx = ci.tx - cp.x, dy = ci.ty - cp.y, dd = Math.hypot(dx, dy) || 1;
            const lead = Math.min(dd, 5);
            return { x: clamp(cp.x + dx / dd * lead, 1, 99), y: clamp(cp.y + dy / dd * lead, 1, 99) };
          }
          return { x: bx, y: by };
        }
        const b = this.ball, sp = Math.hypot(b.vx, b.vy);
        if (sp < 0.5) return { x: b.x, y: b.y };
        const air = Math.max(0, b.airLeft || 0);
        const landSp = air > 0 ? 7 : sp;                 // touchdown kills most pace
        let total = air + landSp * landSp / (2 * E.ballFriction);
        // A high ball BOUNCES on landing (one short hop, then rolls again), so its
        // path ends BEYOND where it first hits the ground — add the hop + the
        // second roll-out, or the chase aims at the touchdown spot and the ball
        // skips past everyone who gathered there.
        if (air > 0 && (b.loft || 0) > 1.1 && !b._bounced) total += 4 + landSp * landSp / (2 * E.ballFriction);
        return { x: clamp(b.x + b.vx / sp * total, 1, 99), y: clamp(b.y + b.vy / sp * total, 1, 99) };
      })();
      // …but only the side that PLAYED the ball knows where it's going. A
      // defender READS the pass — he aims at a blend of where the ball is and
      // where it will stop, weighted by his anticipation (an elite reader
      // jumps the lane; a ball-watcher trails the flight). Without this, every
      // presser arrives WITH the ball and the receiver never has space.
      const readPoint = (id) => {
        if ((id < 100 ? 'player' : 'cpu') === posTeam) return chase;
        const a = this._playerFromSlot(id) || {};
        const read = clamp(((a.anticipation ?? 60) - 25) / 100, 0.2, 0.65);
        return { x: this.ball.x + (chase.x - this.ball.x) * read,
                 y: this.ball.y + (chase.y - this.ball.y) * read };
      };
      if (posTeam) {
        // How many close the ball comes from the defending team's "closing down".
        const defTeam = posTeam === 'player' ? 'cpu' : 'player';
        nearestOf(defTeam, CLOSE_DOWN[this._teamTac(defTeam).closingDown] ?? 2);
        // Ball in flight / running loose: the side that played it RUNS ON to it
        // — the intended receiver (and a mate) chase the drop, they don't watch
        // it bounce. Without this every landing is a free gift to the defence.
        if (c == null) nearestOf(posTeam, 2);
      } else { nearestOf('player', 1); nearestOf('cpu', 1); }

      this._assignMarks(posTeam, now);  // team-wide marker→man map (danger × role-fit) for the defending side
      this._updateOffsideTrap(posTeam, now);  // high line stepping up to spring a runner
      for (const team of ['player', 'cpu']) {
        const base = team === 'player' ? 0 : 100, dir = ATTACK[team];
        const of = this._onField(team), inPoss = team === posTeam;
        for (let i = 0; i < of.length; i++) {
          const id = base + i; if (id === c || !this.players[id]) continue;
          if (this._goTo[id]) { this._intent[id] = { tx: this._goTo[id].x, ty: this._goTo[id].y, mode: 'press' }; continue; }
          // A man who just played a one-two ball keeps RUNNING for the return.
          const rt = this._runThrough?.[id];
          if (rt) {
            if (now < rt.until) { this._intent[id] = { tx: rt.x, ty: rt.y, mode: 'pushUp' }; continue; }
            delete this._runThrough[id];
          }
          if (i === 0) {
            // 1v1 — an opponent has BEATEN THE LAST MAN and is bearing down. The
            // keeper comes OFF HIS LINE onto the goal-centre→carrier line (cover
            // the MOST goal, geometry-wise), advancing further the further out the
            // attacker still is to cut the angle, and EASING back in as he closes
            // (set to save, not charging into being rounded).
            const atkThrough = c != null && (c < 100) !== (id < 100)
                            && this._throughOnGoal(c, team === 'player' ? 'cpu' : 'player');
            if (atkThrough) {
              const cp = this.players[c], gx0 = OWN_GOAL_X[team];
              const dG = Math.abs(gx0 - cp.x);                       // how far out the attacker is (x)
              const ease = clamp(dG / 6, 0.5, 1);                    // hold when he's right on top
              const off = clamp(dG * 0.42 * ease, 0, 13);            // distance off the line
              const ky = 50 + (cp.y - 50) * (off / Math.max(dG, 1)); // on the goal-centre→carrier line
              this._intent[id] = { tx: clamp(gx0 + dir * off, dir > 0 ? 2 : 88, dir > 0 ? 12 : 98),
                                   ty: clamp(ky, 36, 64), mode: 'gk' };
              continue;
            }
            // SWEEP — a free ball running deep through his box is the KEEPER'S
            // ball: he comes off his line for it (this is what makes a through
            // ball a race, not a free goal). Otherwise he holds his line.
            // A free ball in his OWN penalty area (the deep central cells of his
            // defensive third) is the keeper's to claim.
            const sc = this._cell(chase.x, chase.y, team);
            const sweep = c == null && sc.col <= 2 && sc.wide <= 2;
            // Off his line he SPLITS THE ANGLE (between ball and goal centre,
            // slight near-post bias) — not glued to the ball's side, where the
            // far post would be an open invitation.
            this._intent[id] = sweep ? { tx: chase.x, ty: chase.y, mode: 'gk' }
                                     : { tx: dir > 0 ? 3 : 97, ty: clamp(50 + (by - 50) * 0.35, 44, 56), mode: 'gk' };
          }
          else if (pressers.has(id)){
            // An OPPONENT on the ball is CONTAINED, not chased down: the nearest
            // man jockeys goal-side to cover the shooting/driving angle and only
            // DIVES IN when he reckons he can win it; a second presser drops to
            // cover behind him. (A loose / flighted ball is still raced for.)
            if (c != null && (c < 100) !== (id < 100)) {
              let nearer = false;
              for (const pid of pressers) {
                if (pid === id || (pid < 100) !== (id < 100)) continue;   // same defending team
                if (Math.hypot(this.players[pid].x - bx, this.players[pid].y - by)
                  < Math.hypot(this.players[id].x - bx, this.players[id].y - by)) { nearer = true; break; }
              }
              this._intent[id] = this._defendBall(id, c, team, now, !nearer);
            } else {
              const t = readPoint(id); this._intent[id] = { tx: t.x, ty: t.y, mode: 'press' };
            }
          }
          else {
            // REACTION — a sharp reader adopts the new off-ball read at once; a
            // slow one LAGS a beat on his last spot (late to the switch, caught
            // flat-footed), then scrambles to catch up. Bounded so even the slowest
            // re-reads regularly. Pressers and the keeper above stay live — the
            // ball won't wait for them.
            const next = this._offBallIntent(id, team, dir, inPoss, now, chase);
            const ra = this._reactAt || (this._reactAt = {});
            if (now >= (ra[id] || 0) || !this._intent[id]) {
              this._intent[id] = next;
              ra[id] = now + this._reactMs(id);
            }
          }
        }
      }
    }

    // ── GOAL-KICK PHASE — the game takes a breath. The keeper walks the ball
    // to the six-yard box; both teams move into their goal-kick shape while he
    // does. He picks SHORT or LONG once, from the team's passing style — but
    // never absolutely: a press camped on his box talks him out of playing
    // through it. SHORT splits the centre-backs to the box corners and pushes
    // the full-backs high for the next pass; LONG sends the whole side up to
    // the halfway line to fight for the drop — and the opponents mirror it
    // (press the box against a short setup if their closing-down is brave,
    // otherwise track the push and hold their line at midfield).
    _goalKickPhase(now) {
      const R = this._gkRestart, team = R.team, dir = ATTACK[team];
      const opp = team === 'player' ? 'cpu' : 'player';
      if (R.mode == null) {
        // Style sets the lean; a known PRESSING opponent (their closing-down,
        // not their stale attack positions — those drop off during the pause)
        // talks him partly out of playing through it. Never absolute either
        // way — and even a chosen short ball bails to long at kick time if
        // every outlet is hunted down (the lane gate below).
        const style = this._teamTac(team).passing;
        let pShort = style === 'short' ? 0.78 : style === 'direct' ? 0.18 : 0.55;
        if ((CLOSE_DOWN[this._teamTac(opp).closingDown] ?? 2) >= 3) pShort *= 0.55;
        R.mode = Math.random() < pShort ? 'short' : 'long';
      }
      // The keeper walks over to the spot.
      this._intent[R.gk] = { tx: R.spot.x, ty: R.spot.y, mode: 'gk' };
      // Both teams take shape (depth by role, width from the formation slot).
      const shape = (t, attacking) => {
        const base = t === 'player' ? 0 : 100, of = this._onField(t);
        const pressers = !attacking && R.mode === 'short'
                       && (CLOSE_DOWN[this._teamTac(t).closingDown] ?? 2) >= 2;
        for (let i = 1; i < of.length; i++) {
          const id = base + i; if (!this.players[id]) continue;
          const role = of[i]?.position, home = this._home(id) || this.players[id];
          const isDef = ['CB', 'SW'].includes(role), isFB = ['LB', 'RB', 'LWB', 'RWB'].includes(role);
          const isFwd = ['ST', 'CF', 'LW', 'RW'].includes(role);
          let adv, widen = 1.15;                       // depth from OWN goal; slight stretch
          if (attacking) {
            if (R.mode === 'short') { adv = isDef ? 10 : isFB ? 22 : isFwd ? 48 : 32; if (isDef) widen = 1.9; }
            else                    { adv = isDef ? 34 : isFB ? 38 : isFwd ? 58 : 48; }
          } else if (pressers) {       // hunt the short ball at the box
            adv = isFwd ? 80 : isDef ? 44 : 60;
          } else if (this._highLineDisposed(t)) {   // HIGH LINE — squeeze up to halfway, ready to spring the trap on the launch
            adv = isFwd ? 70 : isDef ? 50 : 58;
          } else {                     // track the push, hold the line deeper
            adv = isFwd ? 62 : isDef ? 38 : 50;
          }
          const tdir = ATTACK[t];
          this._intent[id] = {
            tx: clamp(tdir > 0 ? adv : 100 - adv, 4, 96),
            ty: clamp(50 + (home.y - 50) * widen, 8, 92),
            mode: 'pushUp',
          };
        }
      };
      shape(team, true); shape(opp, false);
      // The kick — once he's placed it and the picture has settled.
      const gkP = this.players[R.gk];
      if (now >= R.until && Math.hypot(gkP.x - R.spot.x, gkP.y - R.spot.y) < 2.5) {
        const a = this._playerFromSlot(R.gk) || {};
        let it = null;
        if (R.mode === 'short') {
          // The freest deep outlet (a split CB or a full-back showing).
          const base = team === 'player' ? 0 : 100, of = this._onField(team);
          let best = null;
          for (let i = 1; i < of.length; i++) {
            const tp = this.players[base + i]; if (!tp) continue;
            const d = Math.hypot(tp.x - gkP.x, tp.y - gkP.y); if (d < 6 || d > 32) continue;
            const free = this._laneClear(gkP, tp, team) * (0.6 + clamp(this._nearestOppDist(tp, team) / 15, 0, 1) * 0.4);
            if (!best || free > best.free) best = { tp, free };
          }
          // Pressed off every short option → he goes long after all.
          if (best && best.free > 0.45) it = { mode: 'pass', tx: best.tp.x, ty: best.tp.y, restart: true, event: 'pass' };
        }
        if (!it) {
          // LONG — a contested punt over the halfway line into a forward's lane,
          // hanging for the midfield aerial duel (the keeper's kick clears halfway,
          // his accuracy is the scatter, the drop is a header contest).
          it = this._puntLong(team, R.gk, R.spot.x, R.spot.y, 'launches the goal kick long downfield');
        }
        this._intent[R.gk] = it;       // _resolve releases it; restart ⇒ no offside
      }
    }

    // ── GK DISTRIBUTION PHASE — the keeper has just SAVED and holds the ball.
    // The break-now counter is the exception: it needs the licence (counter-
    // attack / attacking mentality), space ahead, and a keeper who can hit the
    // pass. Far more often he SLOWS IT DOWN — holds at the edge of his box while
    // the side climbs back into shape, then restarts LOW (rolled / short to a
    // showing defender) or HIGH (thrown / kicked long). Low-vs-high leans on the
    // passing style, the keeper's throw-vs-kick and whether it's a break.
    _startGkHold(gk, now) {
      const team = gk < 100 ? 'player' : 'cpu';
      const tac = this._teamTac(team), a = this._playerFromSlot(gk) || {};
      const ment = tac.mentality || 'normal';
      // COUNTER chance — tactic + mentality, scaled by the keeper's distribution
      // and by whether there is actually space to break into.
      let pCounter = (tac.counterAttack === 'yes' ? 0.5 : 0.16)
                   + (ment === 'gung-ho' ? 0.18 : ment === 'attacking' ? 0.10
                      : ment === 'defensive' ? -0.06 : ment === 'ultra-def' ? -0.12 : 0);
      const dist = ((a.throwing ?? a.passing ?? 60) * 0.5 + (a.kicking ?? a.strength ?? 60) * 0.5) / 100;
      pCounter *= 0.5 + dist * 0.7;                 // a keeper who can ping it commits more
      pCounter *= this._counterSpace(team);         // no point breaking into a packed pitch
      const counter = Math.random() < clamp(pCounter, 0, 0.85);
      // Patient hold scales with time-wasting; the counter releases cold.
      const tw = tac.timeWasting;
      const patientMs = (tw === 'often' ? 4200 : tw === 'never' ? 2200 : 3200) + Math.random() * 1200;
      this._gkHold = {
        team, gk, counter, since: now, mode: null, releaseIt: null,
        until: now + this._dur(counter ? (650 + Math.random() * 450) : patientMs),
      };
    }

    _gkDistributionPhase(now) {
      const R = this._gkHold, team = R.team, dir = ATTACK[team];
      const opp = team === 'player' ? 'cpu' : 'player';
      // The keeper holds the ball at the edge of his box (it rides with him via
      // the carrier path in _resolve); on a counter he steps out to throw.
      const gx = clamp(OWN_GOAL_X[team] + dir * (R.counter ? 8 : 5), 3, 97);
      this._intent[R.gk] = { tx: gx, ty: clamp(this.players[R.gk].y, 36, 64), mode: 'gk' };
      // SHAPE — counter: the channels break forward NOW, while the opponent is
      // still committed; patient: everyone walks back into their home shape and
      // shows for a short ball. The defending side drops off a keeper holding the
      // ball (you don't press a dead ball in his hands).
      const shape = (t, attacking) => {
        const base = t === 'player' ? 0 : 100, of = this._onField(t), tdir = ATTACK[t];
        for (let i = 1; i < of.length; i++) {
          const id = base + i; if (!this.players[id]) continue;
          const role = of[i]?.position; if (role === 'GK') continue;
          const home = this._home(id) || this.players[id];
          const advHome = tdir > 0 ? home.x : 100 - home.x;
          let adv = advHome;
          if (attacking && R.counter && ['ST', 'CF', 'LW', 'RW', 'LM', 'RM'].includes(role)) {
            adv = Math.max(advHome, 62);                 // outlets sprint the channels
          } else if (!attacking && this._highLineDisposed(t)) {
            // HIGH LINE — step the line up toward halfway to squeeze the keeper's
            // distribution (the offside trap on the long ball), not drop off.
            adv = this._isBackLine(role) ? Math.max(advHome, 47) : Math.max(advHome, 54);
          } else if (!attacking) {
            adv = Math.min(advHome, 56);                 // defenders drop off, don't press
          }
          this._intent[id] = {
            tx: clamp(tdir > 0 ? adv : 100 - adv, 4, 96),
            ty: clamp(home.y, 8, 92),
            mode: attacking && R.counter ? 'pushUp' : 'support',
          };
        }
      };
      shape(team, true); shape(opp, false);
      // READY — the counter goes on its short timer; the patient ball ALSO waits
      // for the outfield to be back in shape ("waits for team-mates to get back").
      let ready = now >= R.until;
      if (ready && !R.counter) {
        const base = team === 'player' ? 0 : 100, of = this._onField(team);
        let home = 0, tot = 0;
        for (let i = 1; i < of.length; i++) {
          const id = base + i, pl = this.players[id]; if (!pl) continue;
          const h = this._home(id) || pl; tot++;
          if (Math.hypot(pl.x - h.x, pl.y - h.y) < 12) home++;
        }
        ready = tot === 0 || home / tot >= 0.6 || now > R.since + this._dur(6500);   // failsafe
      }
      if (!ready) return;
      if (!R.releaseIt) R.releaseIt = this._gkDistribute(R);   // decide once, then hold it
      this._intent[R.gk] = R.releaseIt;     // _release fires it and clears _gkHold (restart)
    }

    // Pick the actual ball: LOW (rolled / short to a showing defender) or HIGH
    // (thrown / kicked long). Lean from the passing style + the keeper's throw-
    // vs-kick; a counter biases high-and-forward. Falls back to a long clear
    // downfield when no good outlet shows.
    _gkDistribute(R) {
      const team = R.team, dir = ATTACK[team], gkP = this.players[R.gk];
      const a = this._playerFromSlot(R.gk) || {}, tac = this._teamTac(team);
      const passing = tac.passing;
      let pHigh = passing === 'direct' ? 0.7 : passing === 'short' ? 0.18 : 0.42;
      pHigh += ((a.kicking ?? a.strength ?? 60) - (a.throwing ?? a.passing ?? 60)) / 200;
      if (R.counter) pHigh += 0.25;                  // break = get it forward, fast
      const high = Math.random() < clamp(pHigh, 0.05, 0.95);
      R.mode = high ? 'high' : 'low';
      const base = team === 'player' ? 0 : 100, of = this._onField(team);
      const name = this._name(R.gk);
      const kick = a.kicking ?? a.strength ?? 60;

      const punt = () => this._puntLong(team, R.gk, gkP.x, gkP.y, 'launches a long ball downfield');

      // ── HIGH — a clipped ball into midfield. Usually to a showing outlet's FEET
      //    (a retainable lofted pass); a direct keeper / a counter / no-outlet
      //    hits the deep contested punt instead. ──
      if (high) {
        let best = null;
        for (let i = 1; i < of.length; i++) {
          const id = base + i; if (id === R.gk) continue;
          const tp = this.players[id]; if (!tp) continue;
          const d = Math.hypot(tp.x - gkP.x, tp.y - gkP.y);
          const fwd = dir > 0 ? tp.x - gkP.x : gkP.x - tp.x;
          if (d < 22 || fwd < 12) continue;
          const free = this._laneClear(gkP, tp, team) * (0.5 + clamp(this._nearestOppDist(tp, team) / 14, 0, 1) * 0.5);
          const adv = (dir > 0 ? tp.x : 100 - tp.x) / 100;
          const score = R.counter ? free * (0.4 + adv) : free * (1.1 - adv * 0.3);
          if (!best || score > best.score) best = { tp, score };
        }
        // Go for the contested punt on a counter, for a direct keeper, or now and
        // then anyway (route one) — otherwise clip it to the best outlet's feet.
        const goPunt = R.counter || passing === 'direct' || !best || best.score <= 0.4 || Math.random() < 0.3;
        if (goPunt) return punt();
        this.sim.addEvent?.(`🧤 ${name} launches it long`, 'restart', team, 'low');
        return { mode: 'pass', tx: best.tp.x, ty: best.tp.y, restart: true, event: 'pass' };
      }

      // ── LOW — rolled / short to a showing defender (a real outlet to feet). ──
      let best = null;
      for (let i = 1; i < of.length; i++) {
        const id = base + i; if (id === R.gk) continue;
        const tp = this.players[id]; if (!tp) continue;
        const d = Math.hypot(tp.x - gkP.x, tp.y - gkP.y);
        const fwd = dir > 0 ? tp.x - gkP.x : gkP.x - tp.x;
        if (d < 6 || d > 30 || fwd < -4) continue;
        const free = this._laneClear(gkP, tp, team) * (0.5 + clamp(this._nearestOppDist(tp, team) / 14, 0, 1) * 0.5);
        const adv = (dir > 0 ? tp.x : 100 - tp.x) / 100;
        const score = R.counter ? free * (0.4 + adv) : free * (1.1 - adv * 0.3);
        if (!best || score > best.score) best = { tp, score };
      }
      if (best && best.score > 0.4) {
        this.sim.addEvent?.(`🧤 ${name} ${R.counter ? 'throws it out to start the break' : 'rolls it out'}`,
          'restart', team, 'low');
        return { mode: 'pass', tx: best.tp.x, ty: best.tp.y, restart: true, event: 'pass' };
      }
      // No short outlet at all → the contested punt downfield.
      return punt();
    }

    // A deep CONTESTED PUNT over halfway — a long ball into a forward's lane that
    // HANGS for a midfield aerial duel (gkLong ⇒ _aerialDropDuel, loft ⇒ the
    // rendered high arc). Aimed past the halfway line by the keeper's kicking
    // power; the keeper's ACCURACY is the scatter — a poor kick drifts off the
    // target and, now and then, sails straight out for a throw-in. Marks a gather
    // point (_aerialBall) so the target forward and the nearest defender converge
    // under it. Shared by open-play distribution and the goal kick.
    _puntLong(team, gkId, fromX, fromY, label) {
      const dir = ATTACK[team], a = this._playerFromSlot(gkId) || {};
      const kick = a.kicking ?? a.strength ?? 60;
      const base = team === 'player' ? 0 : 100, of = this._onField(team);
      // Lands just past the halfway line (central midfield), not deep in the final
      // third — a hanging ball to compete for, not a hopeful bomb into the box.
      const reach = 47 + (kick - 60) * 0.32 + Math.random() * 8;
      const tx = clamp(fromX + dir * reach, 10, 78);
      let aimY = 50, bestF = null;
      for (let i = 1; i < of.length; i++) {
        const id = base + i, tp = this.players[id]; if (!tp || id === gkId) continue;
        if (!['ST', 'CF', 'LW', 'RW', 'CAM'].includes(of[i]?.position)) continue;
        const fwd = dir > 0 ? tp.x - fromX : fromX - tp.x; if (fwd < 18) continue;
        const free = 0.5 + clamp(this._nearestOppDist(tp, team) / 14, 0, 1) * 0.5;
        const adv = (dir > 0 ? tp.x : 100 - tp.x) / 100;
        const score = free * (0.6 + adv);
        if (!bestF || score > bestF.score) bestF = { tp, id, score };
      }
      if (bestF) aimY = bestF.tp.y;
      // Most land on the target; ~9% are sliced/hooked badly (a wide miskick that
      // can sail straight out for a throw-in — the flight's OOB check catches it).
      const wild = Math.random() < 0.09;
      const spread = (6 + (100 - kick) * 0.14) * (wild ? 3.2 : 1);
      const ty = clamp(aimY + (Math.random() + Math.random() - 1) * spread, -4, 104);
      const lz = { x: tx, y: clamp(ty, 6, 94) };
      this._aerialBall = { team, tx, ty: lz.y, atk: bestF ? bestF.id : this._nearestOf(team, lz) };
      this.sim.addEvent?.(`🧤 ${this._name(gkId)} ${label}`, 'restart', team, 'low');
      return { mode: 'pass', tx, ty, restart: true, event: 'pass', gkLong: true, loft: 1.5 };
    }

    // ── DEAD-BALL bookkeeping ──────────────────────────────────────────────
    // True while ANY restart phase owns the game (kick-off, goal-kick, corner,
    // keeper-hold, throw-in, free-kick, penalty). One flag the open-play guards
    // read, so adding a phase never means hunting down every `!this._xRestart`.
    get _deadBall() {
      return this._koRestart || this._gkRestart || this._cornerRestart || this._gkHold
          || this._throwInRestart || this._fkRestart || this._penRestart || this._celebration
          || this._outOfPlay || null;
    }
    _clearDeadBall() {
      this._koRestart = null; this._gkRestart = null; this._cornerRestart = null;
      this._gkHold = null; this._throwInRestart = null; this._fkRestart = null; this._penRestart = null;
      this._celebration = null; this._outOfPlay = null;
    }
    // Best man on a team by an attribute function (dead-ball taker selection).
    _bestBy(team, fn) {
      const base = team === 'player' ? 0 : 100, of = this._onField(team);
      let bi = -1, bv = -Infinity;
      for (let i = 1; i < of.length; i++) {
        const pl = of[i]; if (!pl || !this.players[base + i]) continue;
        const v = fn(pl); if (v > bv) { bv = v; bi = base + i; }
      }
      return bi < 0 ? this._nearestOf(team, { x: this.ball.x, y: this.ball.y }) : bi;
    }

    // ── THROW-IN PHASE — the thrower lifts the ball at the line; the three
    // nearest team-mates peel into short options (infield to feet, a run down
    // the line, a safe drop) while everyone else keeps shape; the defenders
    // shadow the obvious outlets but don't crowd the man on the touchline. Then
    // he throws SHORT to the freest man — or, a long-throw specialist deep in
    // the attacking third HURLS it into the box (a cross → the header contest).
    _throwInPhase(now) {
      const R = this._throwInRestart, team = R.team, dir = ATTACK[team], side = R.side;
      const opp = team === 'player' ? 'cpu' : 'player';
      const tp = this.players[R.taker];
      this.currentCarrier = R.taker;     // the taker OWNS the ball — never let a race strand the phase
      this._intent[R.taker] = { tx: R.spot.x, ty: R.spot.y, mode: 'gk' };

      const aBase = team === 'player' ? 0 : 100, aof = this._onField(team);
      const offers = [
        { x: clamp(R.spot.x + dir * 5,  4, 96), y: clamp(R.spot.y - side * 9, 6, 94) },  // infield to feet
        { x: clamp(R.spot.x + dir * 11, 4, 96), y: clamp(R.spot.y - side * 2, 6, 94) },  // down the line
        { x: clamp(R.spot.x - dir * 6,  4, 96), y: clamp(R.spot.y - side * 6, 6, 94) },  // safe drop inside
      ];
      // The N nearest outfielders to the spot become the offer-makers.
      const mates = [];
      for (let i = 1; i < aof.length; i++) {
        const id = aBase + i; if (id === R.taker || !this.players[id]) continue;
        if (aof[i]?.position === 'GK') { this._intent[id] = { tx: clamp(OWN_GOAL_X[team] + dir * 6, 3, 97), ty: 50, mode: 'gk' }; continue; }
        mates.push({ id, d: Math.hypot(this.players[id].x - R.spot.x, this.players[id].y - R.spot.y) });
      }
      mates.sort((a, b) => a.d - b.d);
      mates.forEach((m, k) => {
        if (k < offers.length) this._intent[m.id] = { tx: offers[k].x, ty: offers[k].y, mode: 'support' };
        else { const h = this._home(m.id) || this.players[m.id]; this._intent[m.id] = { tx: clamp(h.x, 4, 96), ty: clamp(h.y, 8, 92), mode: 'support' }; }
      });
      // Defenders shadow each offer goal-side; the rest hold their shape.
      const dBase = opp === 'player' ? 0 : 100, dof = this._onField(opp);
      for (let i = 1; i < dof.length; i++) {
        const id = dBase + i; if (!this.players[id]) continue;
        if (dof[i]?.position === 'GK') continue;
        const p = this.players[id];
        let near = null, nd = 99;
        for (const o of offers) { const d = Math.hypot(p.x - o.x, p.y - o.y); if (d < nd) { nd = d; near = o; } }
        if (near && nd < 16) this._intent[id] = { tx: clamp(near.x - dir * 2.5, 2, 98), ty: clamp(near.y, 6, 94), mode: 'support' };
        else { const h = this._home(id) || p; this._intent[id] = { tx: clamp(h.x, 4, 96), ty: clamp(h.y, 8, 92), mode: 'support' }; }
      }
      // The throw.
      if (now >= R.until && tp && Math.hypot(tp.x - R.spot.x, tp.y - R.spot.y) < 3) {
        const a = this._playerFromSlot(R.taker) || {};
        const advThird = (dir > 0 ? R.spot.x : 100 - R.spot.x) > 66;
        if (advThird && (a.strength || 60) > 74 && Math.random() < 0.6) {
          const gx = OPP_GOAL_X[team];
          this._intent[R.taker] = { mode: 'cross', tx: clamp(gx - dir * 8, 4, 96), ty: clamp(50 + (Math.random() - 0.5) * 16, 12, 88), restart: true, event: 'cross', throwIn: true };
          this.sim.addEvent?.(`▶ ${this._name(R.taker)} hurls the long throw into the box`, 'restart', team, 'low');
          return;
        }
        let best = null;
        for (let i = 1; i < aof.length; i++) {
          const id = aBase + i; if (id === R.taker || !this.players[id]) continue;
          const mp = this.players[id], d = Math.hypot(mp.x - tp.x, mp.y - tp.y);
          if (d < 4 || d > 24) continue;
          const free = this._laneClear(tp, mp, team) * (0.5 + clamp(this._nearestOppDist(mp, team) / 12, 0, 1) * 0.5);
          if (!best || free > best.free) best = { mp, free };
        }
        const t = best ? best.mp : { x: clamp(R.spot.x + dir * 8, 4, 96), y: clamp(R.spot.y, 8, 92) };
        this._intent[R.taker] = { mode: 'pass', tx: t.x, ty: t.y, restart: true, event: 'pass', throwIn: true };
      }
    }

    // ── FREE-KICK award + phase ────────────────────────────────────────────
    // A FOUL — the ref weighs a card, then plays advantage or stops it for a free
    // kick (a penalty in the box). The card scales with how reckless/cynical it was:
    // a from-behind lunge, HARD tackling, a rash (low-composure) fouler, and a foul
    // that stops a man breaking into space all push toward a booking; a serious one
    // (a last-man lunge) or a SECOND yellow is a red.
    _foul(foulerId, victimId, fromBehind, now) {
      this.recoveryGraceUntil[foulerId] = now + this._recoverMs(foulerId) * 1.6;
      this.counters.foul = (this.counters.foul || 0) + 1;
      const vTeam = victimId < 100 ? 'player' : 'cpu', fTeam = foulerId < 100 ? 'player' : 'cpu';
      const fa = this._playerFromSlot(foulerId) || {}, cp = this.players[victimId];
      const tk = this._teamTac(fTeam).tackling || 'normal', cdir = ATTACK[vTeam];
      const cynical = !!(cp && this._nearestOppDist(cp, vTeam) > 6 && (cdir > 0 ? cp.x : 100 - cp.x) > 45);
      let yc = (fromBehind ? 0.22 : 0.07) * (tk === 'hard' ? 1.7 : tk === 'easy' ? 0.5 : 1)
             * (1 + (60 - (fa.composure ?? 60)) / 110);
      if (cynical) yc += 0.10;
      const straightRed = fromBehind && cynical && Math.random() < 0.05;   // serious foul play / last man
      if (straightRed) this._sendOff(foulerId, now, 'serious foul play');
      else if (Math.random() < clamp(yc, 0, 0.75)) {
        if (this._booked?.[foulerId]) this._sendOff(foulerId, now, 'second bookable offence');
        else {
          (this._booked || (this._booked = {}))[foulerId] = true;
          this.counters.yellow = (this.counters.yellow || 0) + 1;
          this.sim.addEvent?.(`🟨 ${this._name(foulerId)} — booked`, 'restart', fTeam, 'medium');
        }
      }
      // ADVANTAGE vs STOP — wave it on if the fouled side kept it with grass ahead;
      // never on a sending-off foul (always stopped).
      const grassAhead = cp && this._nearestOppDist(cp, vTeam) > 4 && (cdir > 0 ? cp.x : 100 - cp.x) > 52;
      if (!straightRed && !this._sentOff?.[foulerId] && grassAhead && Math.random() < 0.5) {
        this.sim.addEvent?.(`⚠ ${this._name(foulerId)} fouls — ${this._name(victimId)} plays on (advantage)`, 'restart', vTeam, 'low');
        return;
      }
      this._awardFreeKick(victimId, foulerId, now);
    }
    // SENT OFF — the player leaves the pitch; his side plays the rest with ten.
    // Deleting his live position takes him out of every per-player loop (they all
    // guard on this.players[id]); the squad slot stays for his name.
    _sendOff(id, now, reason) {
      // ponytail: a KEEPER is never dismissed — there is no substitute / outfielder-
      // in-goal model, and every restart phase needs slot 0 on the pitch (a sent-off
      // keeper crashed the next goal kick). Model the replacement when subs exist.
      if (id % 100 === 0) return;
      const team = id < 100 ? 'player' : 'cpu';
      this.counters.red = (this.counters.red || 0) + 1;
      (this._sentOff || (this._sentOff = {}))[id] = true;
      this.sim.addEvent?.(`🟥 ${this._name(id)} SENT OFF — ${reason}`, 'restart', team, 'high');
      if (this.currentCarrier === id) this.currentCarrier = null;
      delete this.players[id];
    }

    // A stopped foul becomes a dead-ball free kick — or a PENALTY inside the box.
    _awardFreeKick(victimId, foulerId, now) {
      const team = victimId < 100 ? 'player' : 'cpu';
      const vp = this.players[victimId] || { x: 50, y: 50 };
      const spot = { x: clamp(vp.x, 3, 97), y: clamp(vp.y, 5, 95) };
      const gx = OPP_GOAL_X[team];
      const inBox = Math.abs(gx - spot.x) <= 16 && spot.y >= 21 && spot.y <= 79;
      if (inBox) { this._awardPenalty(team, now); return; }
      this._setupFreeKick(team, spot, now);
    }
    // Stand the kick up: SHOT (central shooting range — a direct strike), CROSS
    // (wide or a touch deep — whipped into the box), or BUILD (own half / deep,
    // or a forced indirect like offside — played short). Taker = the best dead-
    // ball man for the job; the band picks who.
    _setupFreeKick(team, spot, now, forceMode) {
      const dir = ATTACK[team], gx = OPP_GOAL_X[team];
      // dist is RADIAL distance to goal (shot range); central comes from the
      // subzone's width band (on the spine vs out wide) — the kick is a direct
      // SHOT only from close AND central, a CROSS from wide/deeper, else a BUILD.
      const dist = Math.hypot(gx - spot.x, 50 - spot.y), central = this._cell(spot.x, spot.y, team).wide <= 1;
      // A danger-area free kick (direct shot, or whipped into a loaded box) vs a
      // deep one played short. Cross range reaches ~44u so wide/deep-but-dangerous
      // kicks still load the box rather than building out.
      const mode = forceMode || (dist < 30 && central ? 'shot' : dist < 44 ? 'cross' : 'build');
      const taker = mode === 'build'
        ? this._nearestOf(team, spot)
        : this._bestBy(team, mode === 'shot'
            ? p => (p.finishing || 50) * 0.6 + (p.crossing || 50) * 0.4
            : p => (p.crossing || 50) * 0.7 + (p.passing || 50) * 0.3);
      const tp = this.players[taker];
      if (tp) { tp.x = spot.x; tp.y = spot.y; }
      this.ball.x = spot.x; this.ball.y = spot.y; this.ball.vx = 0; this.ball.vy = 0; this.ball.airLeft = 0;
      this.currentCarrier = taker; this._lastTouch = team; this._noReclaim = {};
      this._offsideFlagged = null; this._offsidePassTeam = null;
      this._fkRestart = { team, taker, spot, mode, dist, side: spot.y < 50 ? -1 : 1,
                          until: (now || 0) + this._dur((mode === 'build' ? 1500 : 2800) + Math.random() * 1200) };
      const lbl = mode === 'shot' ? 'Free kick — shooting range' : mode === 'cross' ? 'Free kick — wide' : 'Free kick';
      this.sim.addEvent?.(`▶ ${lbl} — ${team === 'player' ? 'Home' : 'Away'}`, 'restart', team, mode === 'build' ? 'low' : 'medium');
    }
    _freeKickPhase(now) {
      const R = this._fkRestart, team = R.team, dir = ATTACK[team], side = R.side;
      const opp = team === 'player' ? 'cpu' : 'player', gx = OPP_GOAL_X[team];
      const tp = this.players[R.taker];
      this.currentCarrier = R.taker;     // the taker OWNS the ball — never let a race strand the phase
      this._intent[R.taker] = { tx: R.spot.x, ty: R.spot.y, mode: 'gk' };
      const aBase = team === 'player' ? 0 : 100, aof = this._onField(team);
      const dBase = opp === 'player' ? 0 : 100, dof = this._onField(opp);

      if (R.mode === 'build') {
        // Quick play-out: own side shows in its shape; anyone within 10 yards of
        // the ball (incl. a just-offside forward) backs off the mandated distance.
        for (let i = 1; i < aof.length; i++) {
          const id = aBase + i; if (id === R.taker || !this.players[id]) continue;
          if (aof[i]?.position === 'GK') { this._intent[id] = { tx: clamp(OWN_GOAL_X[team] + dir * 6, 3, 97), ty: 50, mode: 'gk' }; continue; }
          const h = this._home(id) || this.players[id];
          this._intent[id] = { tx: clamp(h.x, 4, 96), ty: clamp(h.y, 8, 92), mode: 'support' };
        }
        for (let i = 1; i < dof.length; i++) {
          const id = dBase + i; if (!this.players[id]) continue;
          if (dof[i]?.position === 'GK') continue;
          const p = this.players[id], d = Math.hypot(p.x - R.spot.x, p.y - R.spot.y);
          if (d < 9) { const ang = Math.atan2(p.y - R.spot.y, p.x - R.spot.x) || (Math.random() - 0.5);
            this._intent[id] = { tx: clamp(R.spot.x + Math.cos(ang) * 10, 2, 98), ty: clamp(R.spot.y + Math.sin(ang) * 10, 4, 96), mode: 'support' }; }
          else { const h = this._home(id) || p; this._intent[id] = { tx: clamp(h.x, 4, 96), ty: clamp(h.y, 8, 92), mode: 'support' }; }
        }
        if (tp && Math.hypot(tp.x - R.spot.x, tp.y - R.spot.y) < 3 && this._restartReady(R, now, 8.5)) {
          let best = null;
          for (let i = 1; i < aof.length; i++) {
            const id = aBase + i; if (id === R.taker || !this.players[id]) continue;
            const mp = this.players[id], d = Math.hypot(mp.x - tp.x, mp.y - tp.y);
            if (d < 5 || d > 30) continue;
            const fwd = dir > 0 ? mp.x - tp.x : tp.x - mp.x;
            const free = this._laneClear(tp, mp, team) * (0.5 + clamp(this._nearestOppDist(mp, team) / 12, 0, 1) * 0.5) * (0.7 + clamp(fwd / 20, -0.3, 0.5));
            if (!best || free > best.free) best = { mp, free };
          }
          const t = best ? best.mp : { x: clamp(R.spot.x + dir * 10, 4, 96), y: R.spot.y };
          this._intent[R.taker] = { mode: 'pass', tx: t.x, ty: t.y, restart: true, event: 'pass' };
        }
        return;
      }

      // SHOT / CROSS — a WALL forms between ball and goal; the keeper covers a
      // post; the attackers load the box (cross) or lurk for a rebound (shot).
      const ug = { x: (gx - R.spot.x) / (R.dist || 1), y: (50 - R.spot.y) / (R.dist || 1) };   // toward goal
      const wallN = R.mode === 'shot' ? clamp(Math.round(5 - R.dist / 9), 2, 4)
                                      : clamp(Math.round(4 - R.dist / 12), 1, 3);
      const wallCx = R.spot.x + ug.x * 9.15, wallCy = R.spot.y + ug.y * 9.15;     // 10 yards off
      // Defenders: the nearest wallN line up in the wall; the rest mark goal-side.
      const dmen = [];
      for (let i = 1; i < dof.length; i++) {
        const id = dBase + i; if (!this.players[id]) continue;
        if (dof[i]?.position === 'GK') { this._intent[id] = { tx: clamp(gx - dir * 1.5, 2, 98), ty: clamp(50 + side * (R.mode === 'cross' ? 3 : -2), 38, 62), mode: 'gk' }; continue; }
        dmen.push({ id, d: Math.hypot(this.players[id].x - wallCx, this.players[id].y - wallCy) });
      }
      dmen.sort((a, b) => a.d - b.d);
      const defSpots = [
        { x: gx - dir * 5, y: 50 + side * 8 }, { x: gx - dir * 5, y: 50 - side * 8 },
        { x: gx - dir * 8, y: 50 }, { x: gx - dir * 5, y: 50 }, { x: gx - dir * 11, y: 50 + side * 5 },
        { x: gx - dir * 11, y: 50 - side * 5 }, { x: gx - dir * 14, y: 50 },
      ];
      let ds = 0;
      dmen.forEach((m, k) => {
        if (k < wallN) {
          const off = (k - (wallN - 1) / 2) * 1.3;                    // shoulder-to-shoulder
          this._intent[m.id] = { tx: clamp(wallCx - ug.y * off, 2, 98), ty: clamp(wallCy + ug.x * off, 4, 96), mode: 'hold' };
        } else { const s = defSpots[ds++ % defSpots.length]; this._intent[m.id] = { tx: clamp(s.x, 2, 98), ty: clamp(s.y, 6, 94), mode: 'pushUp' }; }
      });
      // Attackers: it's a SET-PIECE PLAN — most of the team (the big men too, the
      // centre-backs come up) loads the opponent's box for the delivery; only TWO
      // hold back as cover against the counter. (Defenders barely ever trap a set
      // piece, so loading up is safe — they drop and mark, see defSpots above.)
      const boxSpots = [
        { x: gx - dir * 5,  y: 50 + side * 10 },   // near post
        { x: gx - dir * 5,  y: 50 - side * 10 },   // far post
        { x: gx - dir * 9,  y: 50 + side * 4 },    // spot, near side
        { x: gx - dir * 9,  y: 50 - side * 4 },    // spot, far side
        { x: gx - dir * 6,  y: 50 },               // six-yard centre
        { x: gx - dir * 13, y: 50 + side * 7 },    // edge of box, near
        { x: gx - dir * 13, y: 50 - side * 7 },    // edge, far (cut-back)
        { x: gx - dir * 12, y: 50 },               // top of the box (lay-off / second ball)
      ];
      // Pick the two DEEPEST outfielders (by home position) to stay back as cover.
      const outs = [];
      for (let i = 1; i < aof.length; i++) {
        const id = aBase + i; if (id === R.taker || !this.players[id] || aof[i]?.position === 'GK') continue;
        const h = this._home(id) || this.players[id];
        outs.push({ id, adv: dir > 0 ? h.x : 100 - h.x });
      }
      outs.sort((a, b) => a.adv - b.adv);
      const cover = new Set(outs.slice(0, 2).map(o => o.id));
      let bs = 0;
      for (let i = 1; i < aof.length; i++) {
        const id = aBase + i; if (id === R.taker || !this.players[id]) continue;
        const role = aof[i]?.position;
        if (role === 'GK') { this._intent[id] = { tx: clamp(OWN_GOAL_X[team] + dir * 10, 4, 96), ty: 50, mode: 'gk' }; continue; }
        if (cover.has(id)) {                        // rest-defence on the halfway line
          const h = this._home(id) || this.players[id];
          this._intent[id] = { tx: clamp(dir > 0 ? 46 : 54, 4, 96), ty: clamp(h.y, 12, 88), mode: 'support' };
        } else if (R.mode === 'cross') {            // WHIPPED set piece → load the box
          const s = boxSpots[bs++ % boxSpots.length];
          this._intent[id] = { tx: clamp(s.x, 4, 96), ty: clamp(s.y, 6, 94), mode: 'pushUp' };
        } else if (bs < 3 && ['ST', 'CF', 'LW', 'RW', 'CAM'].includes(role)) {
          // DIRECT shot → a few forwards lurk in the box for the rebound…
          const s = boxSpots[bs++];
          this._intent[id] = { tx: clamp(s.x, 4, 96), ty: clamp(s.y, 6, 94), mode: 'pushUp' };
        } else {                                    // …the rest push up to the edge of the final third, not their own half
          const h = this._home(id) || this.players[id];
          this._intent[id] = { tx: clamp(gx - dir * 24, 4, 96), ty: clamp(h.y, 10, 90), mode: 'support' };
        }
      }
      // The kick — only once the wall is set and the box is loaded (and the
      // defenders the mandated 10 yards off the ball).
      if (tp && Math.hypot(tp.x - R.spot.x, tp.y - R.spot.y) < 3 && this._restartReady(R, now, 8.5)) {
        const a = this._playerFromSlot(R.taker) || {};
        if (R.mode === 'shot') {
          // Bend it over/around the wall — aim a corner, accuracy from finishing.
          const acc = clamp((a.finishing || 60) / 100, 0.3, 0.95);
          const aimY = 50 + (Math.random() < 0.5 ? -1 : 1) * (8 + Math.random() * 6) * (1.4 - acc);
          this._intent[R.taker] = { mode: 'shoot', tx: gx, ty: clamp(aimY, 38, 62), restart: true, event: 'shot' };
          this.sim.addEvent?.(`🎯 ${this._name(R.taker)} stands over a free kick…`, 'restart', team, 'medium');
        } else {
          const tgt = boxSpots[(Math.random() * 3) | 0];
          this._intent[R.taker] = { mode: 'cross', tx: clamp(tgt.x, 4, 96), ty: clamp(tgt.y, 6, 94), restart: true, event: 'cross' };
          this.sim.addEvent?.(`▶ ${this._name(R.taker)} whips the free kick in`, 'restart', team, 'medium');
        }
      }
    }

    // ── PENALTY PHASE — the box clears to the D, the designated taker steps up,
    // the keeper sets on his line, then it's struck through the normal shot-vs-
    // keeper model. Taker = the coolest finisher on the side.
    _awardPenalty(team, now) {
      const dir = ATTACK[team], gx = OPP_GOAL_X[team];
      const spot = { x: clamp(gx - dir * 11, 4, 96), y: 50 };
      const taker = this._bestBy(team, p => (p.finishing || 50) * 0.6 + (p.composure || 50) * 0.4);
      const tp = this.players[taker]; if (tp) { tp.x = clamp(spot.x - dir * 3, 3, 97); tp.y = 50; }
      this.ball.x = spot.x; this.ball.y = spot.y; this.ball.vx = 0; this.ball.vy = 0; this.ball.airLeft = 0;
      this.currentCarrier = null;                 // dead on the spot until he strikes it
      this._lastTouch = team; this._noReclaim = {};
      this._offsideFlagged = null; this._offsidePassTeam = null;
      this._penRestart = { team, taker, spot, fired: false,
                           until: (now || 0) + this._dur(2200 + Math.random() * 800) };
      this.sim.addEvent?.(`🎯 PENALTY — ${team === 'player' ? 'Home' : 'Away'}!`, 'restart', team, 'high');
    }
    _penaltyPhase(now) {
      const R = this._penRestart, team = R.team, dir = ATTACK[team], gx = OPP_GOAL_X[team];
      const opp = team === 'player' ? 'cpu' : 'player';
      for (const t of [team, opp]) {
        const base = t === 'player' ? 0 : 100, of = this._onField(t);
        for (let i = 0; i < of.length; i++) {
          const id = base + i; if (!this.players[id]) continue;
          const role = of[i]?.position;
          if (id === R.taker) { this._intent[id] = { tx: clamp(R.spot.x - dir * 3, 3, 97), ty: 50, mode: 'gk' }; continue; }
          if (role === 'GK') {
            this._intent[id] = t === opp
              ? { tx: clamp(gx - dir * 1.5, 2, 98), ty: 50, mode: 'gk' }     // defending keeper on his line
              : { tx: clamp(OWN_GOAL_X[team] + dir * 6, 3, 97), ty: 50, mode: 'gk' };
            continue;
          }
          // Everyone else waits outside the box around the penalty arc.
          const spread = 18 + ((i * 7) % 64);
          this._intent[id] = { tx: clamp(gx - dir * 22, 4, 96), ty: clamp(spread, 8, 92), mode: 'hold' };
        }
      }
      if (!R.fired && now >= R.until) {
        R.fired = true;
        this.currentCarrier = R.taker; this._carrierSince = now;
        const ty = 50 + (Math.random() < 0.5 ? -1 : 1) * (8 + Math.random() * 7);
        this._intent[R.taker] = { mode: 'shoot', tx: gx, ty: clamp(ty, 38, 62), restart: true, penalty: true, event: 'shot' };
        this.sim.addEvent?.(`🎯 ${this._name(R.taker)} steps up to take it…`, 'restart', team, 'high');
      }
    }

    // ── CORNER PHASE — the box fills while the taker stands the ball up, then
    // he swings it in. Attackers load near post / spot / far post (the tall men
    // come up); defenders drop goal-side across the six-yard and penalty area
    // with the keeper at his near post; one man each side stays up for the
    // counter / outlet. At the whistle the taker crosses it — a lofted ball
    // into the box, so the header contest decides the chance.
    // A corner / free kick isn't taken until the ref is happy: the beat has
    // passed AND every player is SET on his mark — the box loaded, the defenders
    // marked up — and, for a free kick, the defending side is the mandated
    // distance OFF THE BALL (no one camped over it). An overdue failsafe takes it
    // anyway so a stubborn wall can't freeze the game. (Frozen players skipped.)
    _restartReady(R, now, clearDist) {
      if (now < R.until) return false;                          // the minimum beat
      if (now > R.until + this._dur(3000)) return true;         // overdue — the ref waves it on
      // MOST players on their marks (the box loaded, the wall set) — a lone
      // straggler running back doesn't hold it up, just like a real ref.
      let set = 0, tot = 0;
      for (const idStr in this.players) {
        const id = +idStr; if (this._hold[id]) continue;
        const it = this._intent[id], p = this.players[id]; if (!it || !p) continue;
        tot++; if (Math.hypot(p.x - it.tx, p.y - it.ty) <= 4) set++;
      }
      if (tot && set / tot < 0.7) return false;
      if (clearDist) {                                          // the 10-yard rule (firm)
        const sx = R.spot ? R.spot.x : R.flag.x, sy = R.spot ? R.spot.y : R.flag.y;
        if (this._nearestOppDist({ x: sx, y: sy }, R.team) < clearDist) return false;   // a defender still too close
      }
      return true;
    }
    _cornerPhase(now) {
      const R = this._cornerRestart, team = R.team, dir = ATTACK[team], side = R.side;
      const opp = team === 'player' ? 'cpu' : 'player';
      const gx = OPP_GOAL_X[team];                 // goal the corner attacks
      // Taker stands over the ball at the flag (no release until the whistle).
      this._intent[R.taker] = { tx: R.flag.x, ty: R.flag.y, mode: 'gk' };

      // ATTACKERS load the box; the keeper stays home, a holder screens the edge.
      const aBase = team === 'player' ? 0 : 100, aof = this._onField(team);
      const boxSpots = [
        { x: gx - dir * 6,  y: 50 + side * 9 },    // near post
        { x: gx - dir * 10, y: 50 },               // penalty spot
        { x: gx - dir * 6,  y: 50 - side * 9 },    // far post
        { x: gx - dir * 13, y: 50 - side * 11 },   // back-stick lurker
        { x: gx - dir * 8,  y: 50 + side * 3 },    // central
      ];
      let si = 0;
      for (let i = 1; i < aof.length; i++) {
        const id = aBase + i; if (id === R.taker || !this.players[id]) continue;
        const role = aof[i]?.position;
        if (role === 'GK') { this._intent[id] = { tx: clamp(OWN_GOAL_X[team] + dir * 10, 4, 96), ty: 50, mode: 'gk' }; continue; }
        if (role === 'CDM') { this._intent[id] = { tx: clamp(gx - dir * 22, 4, 96), ty: 50, mode: 'support' }; continue; }  // edge screen
        const s = boxSpots[si % boxSpots.length]; si++;
        this._intent[id] = { tx: clamp(s.x, 4, 96), ty: clamp(s.y, 6, 94), mode: 'pushUp' };
      }
      // DEFENDERS drop and mark the box; keeper near post; one striker stays up.
      const dBase = opp === 'player' ? 0 : 100, dof = this._onField(opp);
      const defSpots = [
        { x: gx - dir * 2,  y: 50 + side * 4 },    // near-post guard
        { x: gx - dir * 2,  y: 50 - side * 4 },    // far-post guard
        { x: gx - dir * 5,  y: 50 + side * 8 },
        { x: gx - dir * 5,  y: 50 },
        { x: gx - dir * 5,  y: 50 - side * 8 },
        { x: gx - dir * 9,  y: 50 + side * 5 },
        { x: gx - dir * 9,  y: 50 - side * 5 },
        { x: gx - dir * 13, y: 50 },               // edge of the box
      ];
      let di = 0, leftUp = false;
      for (let i = 1; i < dof.length; i++) {
        const id = dBase + i; if (!this.players[id]) continue;
        const role = dof[i]?.position;
        if (role === 'GK') { this._intent[id] = { tx: clamp(gx - dir * 1.5, 2, 98), ty: 50 + side * 3, mode: 'gk' }; continue; }
        if (!leftUp && ['ST', 'CF'].includes(role)) {   // one outlet stays up for the counter
          leftUp = true; this._intent[id] = { tx: clamp(gx - dir * 58, 4, 96), ty: 50, mode: 'hold' }; continue;
        }
        const s = defSpots[di % defSpots.length]; di++;
        this._intent[id] = { tx: clamp(s.x, 2, 98), ty: clamp(s.y, 6, 94), mode: 'pushUp' };
      }
      // The whistle — only once the box is SET (everyone on their marks) does the
      // taker swing it in (in-swinger toward near post / spot / far post).
      const tp = this.players[R.taker];
      if (tp && Math.hypot(tp.x - R.flag.x, tp.y - R.flag.y) < 3 && this._restartReady(R, now)) {
        const targets = [
          { x: gx - dir * 6,  y: 50 + side * 8 },
          { x: gx - dir * 9,  y: 50 },
          { x: gx - dir * 7,  y: 50 - side * 7 },
        ];
        const t = targets[(Math.random() * targets.length) | 0];
        this._intent[R.taker] = { mode: 'cross', tx: clamp(t.x, 4, 96), ty: clamp(t.y, 6, 94), restart: true, event: 'cross' };
      }
    }

    // Carrier: score the real options in xT/EV (the decision tree's currency)
    // and intend the best. The continuous layer decides whether it comes off.
    _carrierIntent(id, now) {
      const p = this.players[id], team = id < 100 ? 'player' : 'cpu', dir = ATTACK[team];
      const a = this._playerFromSlot(id) || {};
      const goalX = OPP_GOAL_X[team], oppSide = team === 'player' ? 'cpu' : 'player';
      const lineX = this._offsideLineX(team);   // a smart passer reads the line
      // …but if the opponent is SPRINGING AN OFFSIDE TRAP, he reads it late: he
      // sees the line where it WAS (fromLineX), lerped toward the real one by how
      // sharp he is. A poor reader plays the now-offside runner (caught); a sharp
      // one sees the step and pulls out (the trap merely deters). Used only for the
      // pass-target offside gate below — the snapshot at release uses the real line.
      let osLine = lineX;
      const _tr = this._offsideTrap;
      if (_tr && _tr.team !== team && _tr.fromLineX != null) {
        const read = clamp(((a.anticipation ?? 60) * 0.4 + (a.decisions ?? 60) * 0.35 + (a.composure ?? 60) * 0.25) / 100, 0.2, 0.95);
        osLine = lineX + (_tr.fromLineX - lineX) * (1 - read);
      }
      // 1v1: beaten the last man? Unlocks shoot-with-conviction, round-the-keeper,
      // and a square ball to a better-placed man (the keeper can't cover both).
      const through = this._throughOnGoal(id, team);
      const returnFrom = (this._receivedFrom[id] && this._receivedFrom[id].until > now)
        ? this._receivedFrom[id].from : -1;
      const lam = this._lambda(team);            // risk appetite (score + time + mentality)
      const creativity = (a.creativity ?? 60) / 100;
      const ins = this._ins(id);
      const urge = this._teamUrge(team);         // team intent → how much to progress
      const progW = E.progress * (0.4 + urge) * (0.7 + creativity * 0.6);
      const cands = [];

      // SHOOT — expected goal from distance & finishing. "Long shots: often"
      // extends the range a player will try from; "rarely" shortens it.
      const shootRange = E.shootRange + (ins.longShots === 'often' ? 12 : ins.longShots === 'rarely' ? -8 : 0);
      const distGoal = Math.hypot(goalX - p.x, 50 - p.y);
      const nearGoal = clamp(1 - distGoal / 40, 0, 1);   // 0 = far from goal … 1 = on it
      if (distGoal < shootRange) {
        // …discounted by BODIES IN THE WAY — a sight of goal is worth shooting
        // at, a five-man wall is not (those attempts become blocks anyway).
        const sight = this._laneClear(p, { x: goalX, y: 50 }, team, E.shotSpeed);
        let xg = clamp(0.85 * Math.exp(-distGoal / 13) * (0.5 + (a.finishing || 60) / 100), 0.01, 0.9)
               * (0.35 + 0.65 * sight);
        if (through) xg = clamp(xg * 1.5 + 0.12, 0.02, 0.96);   // 1v1: clear sight, only the keeper to beat
        // `through` flags a 1v1 so the strike itself (in _release) is a COMPOSED
        // finish — placed decisively into the corner the keeper has left, with
        // little scatter — rather than the hurried, wider shot of a normal attempt.
        cands.push({ mode: 'shoot', tx: goalX, ty: 50, ev: xg * 1.15, event: 'shot', through });
      }
      // PASS — completion (lane clearance × technique) × value of the target,
      // with the give-away risk weighted by λ. A creative player rates a
      // progressive ball higher (so playmakers try things grafters won't).
      const base = team === 'player' ? 0 : 100, of = this._onField(team);
      for (let i = 1; i < of.length; i++) {
        const mid = base + i; if (mid === id) continue;
        const mp = this.players[mid]; if (!mp) continue;
        // Don't bounce it straight back — UNLESS the man who gave it has moved
        // ON, ahead of the ball: the return into his run is the ONE-TWO.
        if (mid === returnFrom && (dir > 0 ? mp.x <= p.x + 2 : mp.x >= p.x - 2)) continue;
        // Don't play him OBVIOUSLY offside — a runner timing the line (within a
        // couple of units of it) is still a target; sometimes he's mistimed it
        // and IS off at release. That borderline ball is where offsides live.
        if (this._offsidePositioned(mid, team, osLine + dir * 2.5, p.x)) continue;
        const d = Math.hypot(mp.x - p.x, mp.y - p.y); if (d < 5 || d > 55) continue;
        let comp = clamp(this._laneClear(p, mp, team, clamp(Math.sqrt(2 * E.ballFriction * d) + E.passExtra, 12, 34))
                       * (0.55 + (a.passing || 60) / 250), 0.05, 0.97);
        // A LONG ball flies — the lane doesn't matter but the LANDING is a
        // contested coin-flip, so its completion is discounted: an option, not
        // the default.
        if (d > 30) comp *= 0.45;
        // PROGRESSION = team intent (scaled by mentality urge): reward moving
        // the ball toward goal, penalise square/back balls — with DIMINISHING
        // returns (a 40u hoof is not 4× a 10u line-break), so possession play
        // still exists alongside the direct option.
        const fwdGain = Math.min(dir > 0 ? mp.x - p.x : p.x - mp.x, 16);
        const progress = fwdGain * progW * (ins.throughBalls === 'often' && fwdGain > 6 ? 1.35 : 1);
        // Near the goal a team-mate is worth HIS SHOT, not the abstract zone:
        // an open man in front of goal is a tap-in — square it to him. His
        // value = xG from his spot × his finishing × his sight of goal, so the
        // carrier genuinely weighs "my chance vs his chance".
        let targetVal = xt(mp.x, mp.y, team);
        const mDistG = Math.hypot(goalX - mp.x, 50 - mp.y);
        if (mDistG < E.shootRange) {
          const ma2 = this._playerFromSlot(mid) || {};
          const mSight = this._laneClear(mp, { x: goalX, y: 50 }, team, E.shotSpeed);
          const mXg = clamp(0.85 * Math.exp(-mDistG / 13) * (0.5 + (ma2.finishing || 60) / 100), 0.01, 0.9)
                    * (0.35 + 0.65 * mSight);
          targetVal = Math.max(targetVal, mXg * (through ? 1.15 : 0.7));   // through: the keeper's
                                                         // committed to ME, so an open mate is a tap-in.
                                                         // ×0.7 normally: the extra touch costs a beat,
                                                         // and the keeper resets on the pass
        }
        // SECURE POSSESSION — a completed pass that keeps the ball is worth more
        // than the zone it reaches: the team retains it and builds again. Worth
        // most to a possession-minded side (low urge) feeding a man with ROOM to
        // receive and turn. This is what lets a patient team circulate and work
        // it forward through team-mates instead of forcing it into traffic and
        // coughing it up — an aggressive side (high urge) values it far less.
        // "Patience" — how much this side values keeping the ball. Every side
        // values it (a flat base), the cautious ones far more (urge-scaled). This
        // is the teamwork dial: low urge ⇒ circulate and combine, high urge ⇒
        // gamble it forward.
        const patience = clamp(1 - urge * 0.55, 0.35, 1);
        const recvRoom = clamp(this._nearestOppDist(mp, team) / 8, 0, 1);
        const retain = E.retain * patience * recvRoom;
        // GIVE-AWAY COST — losing it hands the opponent the spot (their xT) AND
        // simply surrenders possession (the loss-aversion term). A patient side
        // weights the latter heavily, so it won't force a low-completion ball; a
        // gung-ho side barely cares and gambles forward.
        const giveAway = lam * (1 - comp) * (xt(mp.x, mp.y, oppSide) + E.lossAvert * patience);
        let ev = comp * (targetVal + progress + retain) - giveAway;
        // NEAR THE GOAL turning backward is a last resort, not an option among
        // options — the chance is HERE. And the one-two return is played with
        // conviction (he's set off; find him).
        if (fwdGain < 0 && ev > 0) ev *= 1 - nearGoal * 0.6;
        if (mid === returnFrom) ev *= 1.2;
        cands.push({ mode: 'pass', tx: mp.x, ty: mp.y, targetId: mid, ev, event: 'pass' });
        // THROUGH BALL — not to feet but into the SPACE BEHIND THE LINE for
        // this man to run onto. The killer ball exists when three things line
        // up: he's PRIMED on the shoulder (near the line, ahead of the ball),
        // there's ROOM behind it (grass before the keeper), and the slip LANE
        // is open. Vision is the gate — playmakers see it, grafters don't.
        const primed = dir > 0 ? lineX - mp.x : mp.x - lineX;        // how far short of the line
        const ahead = (dir > 0 ? mp.x - p.x : p.x - mp.x) > 2;
        if (ahead && primed > -2.5 && primed < 8) {
          const room = dir > 0 ? 100 - lineX : lineX;                // grass behind the line
          // A hurried man doesn't pick the lock — through balls come from a
          // carrier with TIME (no one within touching distance).
          if (room > 7 && this._nearestOppDist(p, team) > 2.2) {
            const spotX = clamp(lineX + dir * clamp(room * 0.4, 4, 9), 4, 96);
            const spotY = clamp(mp.y + (50 - mp.y) * 0.18, 6, 94);
            // The slip lane only has to be open UP TO THE LINE — the man ON
            // the line is the one being beaten by the weight of the pass, and
            // behind him is grass by construction. Measuring all the way to
            // the drop let the very defender the ball eliminates veto it.
            const lineT = clamp((lineX - p.x) / ((spotX - p.x) || 1), 0.2, 1);
            const lane = this._laneClear(p, { x: p.x + (spotX - p.x) * lineT, y: p.y + (spotY - p.y) * lineT }, team, 24);
            if (lane > 0.45) {                                       // a HALF-open lane minimum
              const ma = this._playerFromSlot(mid) || {};
              const run = ((ma.pace || 60) + (ma.anticipation || 60)) / 2;   // can he win the race?
              const compT = clamp(lane * (0.55 + (a.passing || 60) / 250) * (0.5 + run / 160), 0.05, 0.85);
              const tbBias = ins.throughBalls === 'often' ? 1.35 : ins.throughBalls === 'rarely' ? 0.7 : 1;
              const evT = (compT * xt(spotX, spotY, team) * (0.5 + (a.vision || 60) / 130) * tbBias
                        - lam * (1 - compT) * xt(spotX, spotY, oppSide)) * 0.85;
              cands.push({ mode: 'pass', tx: spotX, ty: spotY, targetId: mid, through: true, ev: evT, event: 'through' });
            }
          }
        }
      }
      // CLEAR — "when in doubt, kick it out". A pressured carrier near his own
      // goal rates simply HOOFING it long-and-wide: the EV is the danger he is
      // standing in (what the opponent's xT would be if he loses it here),
      // scaled by how hard he's being pressed. Far from goal or unpressured it
      // is ~0 and never wins; a CB with a striker on his back rates it highly.
      const ownDist = Math.hypot(OWN_GOAL_X[team] - p.x, 50 - p.y);
      if (ownDist < 38) {
        let nod = 99;
        const oppBase = team === 'player' ? 100 : 0, oof = this._onField(oppSide);
        for (let i = 1; i < oof.length; i++) {
          const op = this.players[oppBase + i]; if (!op) continue;
          const dd = Math.hypot(op.x - p.x, op.y - p.y); if (dd < nod) nod = dd;
        }
        const press = clamp(1 - nod / 6, 0, 1);
        if (press > 0) {
          // Under EXTREME pressure half the time the aim IS row Z — putting it
          // out for a throw beats coughing it up in front of your own goal.
          const rowZ = press > 0.7 && Math.random() < 0.5;
          cands.push({ mode: 'clear',
            tx: clamp(p.x + dir * 45, 4, 96), ty: rowZ ? (p.y < 50 ? -5 : 105) : (p.y < 50 ? 6 : 94),
            ev: press * xt(p.x, p.y, oppSide) * 1.1, event: 'clear' });
        }
      }
      // CARRY — the dribble PATH SEARCH. He doesn't stare down one line: he
      // scans a FAN of rays around the goal-bent heading (straight, diagonals)
      // and rates each like a pass lane — end value × how clear that corridor
      // is — then carries down the BEST one. A blocker dead ahead makes the
      // open diagonal win, so he slaloms AROUND men; re-deliberation (~6 Hz)
      // strings the chosen rays into the path. The heading itself BENDS AT THE
      // GOAL: far out he advances up the pitch; inside ~50u it curves toward
      // the goal mouth — nobody dribbles straight into the corner flag.
      const wG = clamp(1 - distGoal / 50, 0, 0.9);
      const cvx = dir * (1 - wG) + (goalX - p.x) / (distGoal || 1) * wG;
      const cvy = (50 - p.y) / (distGoal || 1) * wG;
      const baseAng = Math.atan2(cvy, cvx);
      const carryBias = ins.runWithBall === 'often' ? 1.3 : ins.runWithBall === 'rarely' ? 0.8 : 1;
      // THE CHASE — a pursuer at his back. Being goal-side is half the battle
      // (you SHIELD the chaser off), so the perceived threat is the RACE —
      // will he reach me before this run pays off? — weighted by the SHIELDING
      // contest (my strength + balance vs his muscle), the same physics the
      // from-behind challenge applies at execution. A carrier who feels the
      // catch coming and can't hold the man off releases EARLY — the pass or
      // the shot beats running into the tackle. Men AHEAD are the corridor's
      // job; this is only about the men he'd have to outrun or hold off.
      let chase = 0;
      {
        const mySpd = this._topSpeed(a.pace || 60, a.condition ?? a.stamina ?? 100) * E.speedByMode.carry;
        const tRun = 12 / mySpd;                            // this carry's duration
        const horizon = tRun * 1.5;                         // he plans a beat past the ray
        const shield = ((a.strength || 60) + (a.balance || 60)) / 2;
        const hx = Math.cos(baseAng), hy = Math.sin(baseAng);
        const cBase = team === 'player' ? 100 : 0, cof = this._onField(oppSide);
        for (let i = 1; i < cof.length; i++) {
          const oid = cBase + i, op = this.players[oid];
          if (!op || this._isDown(oid, now)) continue;
          const gap = Math.hypot(op.x - p.x, op.y - p.y);
          if (gap > 14) continue;                           // beyond a chase's horizon
          if ((op.x - p.x) * hx + (op.y - p.y) * hy >= 2) continue;   // ahead → corridor's problem
          const oa = this._playerFromSlot(oid) || {};
          const rel = this._topSpeed(oa.pace || 60, oa.condition ?? oa.stamina ?? 100) * E.speedByMode.press - mySpd;
          if (rel <= 0.3) continue;                         // can't close — outrun him
          const catchT = (gap - 1.2) / rel;                 // control range ends the race
          if (catchT >= horizon) continue;                  // caught too late to matter
          const risk = (1 - catchT / horizon)               // how soon he's reeled in…
                     * clamp(0.55 + ((oa.strength || 60) - shield) / 90, 0.15, 0.9);   // …vs can I hold him off
          if (risk > chase) chase = risk;
        }
      }
      let bestCarry = null;
      for (const off of [0, -0.45, 0.45, -0.9, 0.9]) {
        const ang = baseAng + off;
        const fx = clamp(p.x + Math.cos(ang) * 12, 4, 96);
        const fy = clamp(p.y + Math.sin(ang) * 12, 6, 94);
        const corridor = this._laneClear(p, { x: fx, y: fy }, team, 6.5);   // a carry travels at HIS pace, not a pass's
        // GROUND GAINED bends with the heading: far out it's pitch progress
        // (+x), near goal it's CLOSING ON THE GOAL — otherwise the ray that
        // maxes raw x (straight at the byline) out-earns the bent heading and
        // he dribbles to the corner flag after all.
        const xGain = dir > 0 ? fx - p.x : p.x - fx;
        const gGain = distGoal - Math.hypot(goalX - fx, 50 - fy);
        const carryGain = xGain * (1 - wG) + gGain * wG;
        // A body in the corridor is a TACKLE, not a discount — carrying into
        // traffic loses most of its value (squared: half-blocked hurts, fully
        // blocked is nearly worthless), which is what makes the square ball
        // the right choice when the driving lane is plugged.
        const ev = (xt(fx, fy, team) * 0.92 + carryGain * progW) * carryBias * (0.15 + 0.85 * corridor * corridor)
                 * (1 + nearGoal * 0.25)                   // near goal: take him on
                 * (1 - chase * 0.7);                      // being run down: release, don't run into the tackle
        if (!bestCarry || ev > bestCarry.ev) bestCarry = { mode: 'carry', tx: fx, ty: fy, ev, event: 'carry' };
      }
      cands.push(bestCarry);

      // ROUND THE KEEPER — 1v1 and close: take it PAST him to the open side, then
      // the empty net. The further he's committed off his line, the more inviting;
      // a sharp dribbler backs himself. A successful round ≈ a goal.
      if (through && distGoal < 26) {
        const gk = this.players[team === 'player' ? 100 : 0];
        const gkOut = gk ? Math.abs(goalX - gk.x) : 0;             // how far he's off his line
        const openSide = gk ? (gk.y >= 50 ? -1 : 1) : (p.y >= 50 ? -1 : 1);   // away from his cover
        const rx = clamp(goalX - dir * 3, 4, 96), ry = clamp(50 + openSide * 6, 40, 60);
        // Beating the keeper with the ball at his feet IS dribbling — so the
        // appetite for it scales with DRIBBLING (with a little composure/pace), no
        // high floor. A sharp dribbler backs himself to go round; a poor one is far
        // better off shooting (and if he tries to round, the keeper smothers it —
        // the duel model reads dribbling too). Only worth it when the keeper has
        // committed off his line (room to go past him).
        const skill = (a.dribbling || 60) / 100 * 0.7 + (a.composure || 60) / 100 * 0.2 + (a.pace || 60) / 100 * 0.1;
        const room = clamp(gkOut / 9, 0, 1.2);                     // a committed keeper leaves space round him
        const ev = clamp(room * skill * 1.18, 0, 1) * 0.95;
        cands.push({ mode: 'carry', tx: rx, ty: ry, ev, event: 'carry', roundKeeper: true });
      }

      // CROSS — a wide man up the pitch whips it to the FAR-POST ZONE: lofted
      // over the defence (flight + contested landing already exist), worth as
      // much as the runners attacking the box make it. This is the wide man's
      // forward option where his only ground passes are square/back balls.
      const distLine = Math.abs(goalX - p.x);
      const cz = this._cell(p.x, p.y, team);
      if (cz.wide >= WIDE_OFFSPINE && cz.col >= 9) {                 // a wide man, high up — cross territory
        let runners = 0;
        for (let i = 1; i < of.length; i++) {
          const mp2 = this.players[base + i]; if (!mp2 || base + i === id) continue;
          const rc = this._cell(mp2.x, mp2.y, team);
          if (rc.col >= 10 && rc.wide <= 2) runners++;               // a body in/around the box
        }
        if (runners) {
          const cx = clamp(goalX - dir * 8, 4, 96), cy = p.y < 50 ? 56 : 44;
          const comp = 0.38 + (a.passing || 60) / 500 + runners * 0.03;
          // The closer to the byline, the more the cross IS the move (the
          // classic winger position — there's nowhere left to drive to).
          const byline = 1 + (1 - distLine / 30) * 0.9;
          const ev = comp * xt(cx, cy, team) * (0.7 + Math.min(runners, 3) * 0.45) * (0.7 + creativity * 0.4) * byline;
          cands.push({ mode: 'cross', tx: cx, ty: cy, ev, event: 'cross' });
        }
      }

      // CHOOSE — personality-modulated softmax, not argmax. A good decision-
      // maker (high decisions/composure) commits to the best option; a weaker
      // one spreads — so different players decide differently and the same
      // situation isn't resolved identically every time.
      const press = clamp(1 - this._nearestOppDist(p, team) / 6, 0, 1);
      // FACING (ported from the V5 perception model in football-sim.js) — the
      // vision cone is a DECISION parameter: a pass target outside the ~150°
      // cone is a BLIND ball — played round his body first-time (no turn) but
      // less accurate and riskier, so it's flagged for execution to scatter.
      // A CARRY must be FACED — he pays the turn, and turning under pressure
      // is where the touch gets away. Shots use sight-of-goal, not a flat turn.
      const VISION_HALF = Math.PI * 5 / 12;                  // 75° half → 150° cone
      const fAngle = (this._facing || {})[id] ?? (dir > 0 ? 0 : Math.PI);
      for (const c of cands) {
        if (!c || c.mode === 'shoot') continue;
        let delta = Math.abs(Math.atan2(c.ty - p.y, c.tx - p.x) - fAngle);
        if (delta > Math.PI) delta = Math.PI * 2 - delta;
        if (c.mode === 'carry') c.ev -= (delta / Math.PI) * (0.05 + press * 0.10);
        else if (delta > VISION_HALF) {
          c.ev -= (delta - VISION_HALF) / (Math.PI - VISION_HALF) * (0.06 + press * 0.10);
          c.blind = true;
        }
      }
      // ZONE TENDENCY — colour each option by what a player typically does from
      // his subzone (the 14×9 table). The position-based priors now live in ONE
      // place; this is a gentle nudge on the EV (~±25%), not a hard gate, so the
      // live read still decides — it just leans shooting in the box, crossing from
      // the flanks, keeping it in your own half, hacking clear only when deep.
      const zt = this._subzone(p.x, p.y, team);
      const ZB = { shot: zt.shoot, pass: zt.pass, through: zt.through, cross: zt.cross, carry: zt.carry, clear: zt.clear };
      for (const c of cands) { if (c && c.ev > 0 && ZB[c.event] != null) c.ev *= ZB[c.event]; }
      const best = this._pickAction(cands, a, press, this._q(id));
      this._lastDecision[id] = { event: best.event, target: { x: best.tx, y: best.ty }, EV: best.ev };
      return best;
    }

    // THROUGH ON GOAL — has the carrier beaten the last defender? True when no
    // opponent OUTFIELDER (keeper excluded) sits in the corridor between him and
    // the goal. The gate for the 1v1 menu (round the keeper / square the tap-in /
    // back the finish) and for the keeper deciding to come off his line.
    _throughOnGoal(id, team) {
      const p = this.players[id]; if (!p) return false;
      const dir = ATTACK[team], gx = OPP_GOAL_X[team];
      const dgx = gx - p.x, dgy = 50 - p.y, glen = Math.hypot(dgx, dgy) || 1;
      if (glen > 42) return false;                          // not advanced enough to be "through"
      const oppBase = team === 'player' ? 100 : 0, of = this._onField(team === 'player' ? 'cpu' : 'player');
      for (let i = 1; i < of.length; i++) {                 // i=1 → skip the keeper
        const o = this.players[oppBase + i]; if (!o) continue;
        if (dir > 0 ? o.x <= p.x : o.x >= p.x) continue;    // not goal-side of the carrier
        const t = ((o.x - p.x) * dgx + (o.y - p.y) * dgy) / (glen * glen);
        if (t <= 0 || t > 1.15) continue;                   // not between him and the goal
        const perp = Math.hypot(o.x - (p.x + dgx * t), o.y - (p.y + dgy * t));
        if (perp < 11) return false;                        // a defender still in the lane
      }
      return true;
    }

    // Pick an action. A PROFESSIONAL PICKS THE RIGHT BALL — when one option is
    // clearly best he takes it; the dice only matter between genuinely close
    // alternatives. What erodes that judgement is PRESSURE (a man on your
    // back), FATIGUE/FORM (a drained mind), and raw quality (decisions +
    // composure resist the hurry). On top sits a rare outright BLUNDER — the
    // inexplicable ball every player produces once in a while, likelier when
    // hurried and tired.
    // A player only WEIGHS his best few options — he doesn't roll dice across
    // every bad ball he could play. Without the shortlist, eight individually
    // unlikely back passes still sum to real probability mass, and a striker
    // with open grass ahead turns round "for no reason".
    _pickAction(cands, a, press = 0, q = 1) {
      if (!cands.length) return { mode: 'carry', tx: 50, ty: 50, ev: 0, event: 'carry' };
      cands.sort((x, y) => y.ev - x.ev);
      cands = cands.filter(c => c.ev > cands[0].ev - 0.35).slice(0, 5);
      const decision = a.decisions ?? a.vision ?? 60, composure = a.composure ?? 60;
      const calm = (decision * 0.6 + composure * 0.4) / 100;            // ~0.3..0.95
      // The blunder: ~1% for a calm fresh head, ~5% hurried and drained.
      const blunder = 0.005 + (1 - calm) * 0.015 + press * 0.03 + (1 - q) * 0.02;
      if (Math.random() < blunder) return cands[(Math.random() * cands.length) | 0];
      // Sharp by default; pressure + fatigue warm it up, calm cools it down.
      const temp = clamp(0.035 + (0.75 - calm) * 0.06
                       + press * (0.14 - calm * 0.08) + (1 - q) * 0.10, 0.02, 0.30);
      const scored = cands.map(c => ({ c, w: Math.exp((c.ev - cands[0].ev) / temp) }));
      const total = scored.reduce((s, x) => s + x.w, 0);
      if (!(total > 0) || !isFinite(total)) return cands[0];
      let r = Math.random() * total;
      for (const x of scored) { r -= x.w; if (r <= 0) return x.c; }
      return scored[scored.length - 1].c;
    }

    // Risk appetite. 1 = neutral; a lead (esp. late) raises it (protect the
    // ball), a deficit lowers it (gamble forward). Mentality shifts it too.
    _lambda(team) {
      const gf = (team === 'player' ? this.sim.playerScore : this.sim.cpuScore) || 0;
      const ga = (team === 'player' ? this.sim.cpuScore : this.sim.playerScore) || 0;
      const lead = clamp(gf - ga, -2, 2);
      const prog = clamp((this.matchTime || 0) / (90 * 60 * 1000), 0, 1);
      // Mentality shifts risk: a defensive side recycles (higher λ), an
      // attacking one gambles (lower λ); score + time layer on top.
      const ment = (0.5 - this._teamUrge(team)) * 0.7;
      return clamp(1 + lead * 0.18 * (0.4 + prog) + ment, 0.5, 1.9);
    }

    _isBackLine(role) { return ['CB', 'SW', 'LB', 'RB', 'LWB', 'RWB'].includes(role); }
    // A side that plays a HIGH LINE — by an explicit offside-trap / high
    // defensive-line instruction, or an attacking mentality that pushes the line
    // up and gambles it. Drives both the trap step-up AND how high the line sits
    // when the opponent keeper is on the ball.
    _highLineDisposed(team) {
      const tac = this._teamTac(team);
      return tac.offsideTrap === 'yes' || tac.defensiveLine === 'high'
          || tac.mentality === 'attacking' || tac.mentality === 'gung-ho';
    }
    // The back line's flatness (x spread, world units) — a trap is sprung from a
    // SET line, not a staggered one.
    _backLineSpread(defTeam) {
      const base = defTeam === 'player' ? 0 : 100, of = this._onField(defTeam), xs = [];
      for (let i = 1; i < of.length; i++) {
        const p = this.players[base + i]; if (p && this._isBackLine(of[i]?.position)) xs.push(p.x);
      }
      if (xs.length < 2) return 99;
      const m = xs.reduce((a, b) => a + b, 0) / xs.length;
      return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length);
    }
    // When a back-line man BREAKS to step up — gated by anticipation. A sharp
    // reader goes at once and the line holds together; a slow one lags and stays
    // deep, playing everyone onside (the trap that fails). Deterministic (no jitter).
    _trapLag(id) {
      const a = this._playerFromSlot(id) || {};
      return this._dur((100 - (a.anticipation ?? 60)) * 5);   // ant 80 ⇒ ~100ms, ant 40 ⇒ ~300ms
    }
    // OFFSIDE TRAP — should the defending back line STEP UP in unison to spring a
    // runner? Only a high-line side does it (an explicit offsideTrap / high
    // defensive-line instruction, or an attacking mentality that pushes the line);
    // only from a roughly SET line in a sensible band of the pitch; only when the
    // carrier is facing up to slip a through ball AND a forward is pinning the
    // shoulder. The line freezes a couple of units up-pitch of that runner and
    // holds for ~1 s — each defender breaks on his own anticipation, so the spring
    // works when they read it together and fails (a clean ball in behind) when a
    // slow man lags. The existing offside snapshot at the pass does the whistling.
    _updateOffsideTrap(posTeam, now) {
      const t = this._offsideTrap;
      if (t && now >= t.until) this._offsideTrap = null;       // step completed → release
      const c = this.currentCarrier;
      if (c == null) { this._offsideTrap = null; return; }
      const atkTeam = c < 100 ? 'player' : 'cpu';
      if (atkTeam !== posTeam) return;
      const defTeam = atkTeam === 'player' ? 'cpu' : 'player';
      if (this._offsideTrap && this._offsideTrap.team === defTeam) return;   // already trapping — let it run
      if (!this._highLineDisposed(defTeam)) return;
      const ddir = ATTACK[defTeam], cdir = ATTACK[atkTeam];
      const lineX = this._offsideLineX(atkTeam);               // current line (2nd-last defender)
      const lineAdv = ddir > 0 ? lineX : 100 - lineX;          // how high our line is (0 own goal … 100 opp)
      if (lineAdv < 40 || lineAdv > 72) return;                // trap from the middle band, not your own box
      if (this._backLineSpread(defTeam) > 8) return;           // line too staggered to spring a trap
      // The carrier must be set and facing up to slip it.
      const cp = this.players[c], facing = this._facing?.[c];
      const facingFwd = facing == null || Math.cos(facing - (cdir > 0 ? 0 : Math.PI)) > 0.2;
      if (!facingFwd) return;
      // A runner pinning the shoulder — an attacker right around the line who'd be
      // caught if it steps up.
      const obase = atkTeam === 'player' ? 0 : 100, oof = this._onField(atkTeam);
      const lineAdvAtk = cdir > 0 ? lineX : 100 - lineX;
      let runner = null;
      for (let i = 1; i < oof.length; i++) {
        const oid = obase + i, op = this.players[oid]; if (!op || oid === c) continue;
        const opAdv = cdir > 0 ? op.x : 100 - op.x;
        if (opAdv > lineAdvAtk - 7 && opAdv < lineAdvAtk + 2 && Math.abs(op.y - 50) < 30) { runner = op; break; }
      }
      if (!runner) return;
      // TRAP ON — freeze the line a couple of units up-pitch of the runner and
      // hold. `fromLineX` is where the line WAS — a passer who reads the spring
      // late (low decisions/anticipation) still sees that deeper line and gets
      // caught playing the now-offside runner; a sharp one reads it and pulls out.
      this._offsideTrap = { team: defTeam, targetLineX: clamp(runner.x + ddir * 2.5, 4, 96),
                            fromLineX: lineX, since: now, until: now + this._dur(1000) };
    }

    // MARKING ASSIGNMENT — once per deliberation, hand the DEFENDING side's
    // defenders + defensive-mids (the men who pay attention to marking off the
    // ball) the OPPONENTS to watch, worst threat first, by role-fit + proximity:
    // wide men → full-backs, central men → centre-backs / the screening DM. The
    // carrier is the pressers' job, not a marker's. The result (_markBy[markerId]
    // = oppId) is read in _offBallIntent — tracked tight under MAN, or picked up
    // when he gets dangerous under ZONAL.
    _assignMarks(posTeam, now) {
      this._markBy = {};
      if (!posTeam) return;                                   // no settled possession ⇒ no marking picture
      const defTeam = posTeam === 'player' ? 'cpu' : 'player', atkTeam = posTeam;
      const dbase = defTeam === 'player' ? 0 : 100, obase = atkTeam === 'player' ? 0 : 100;
      const dof = this._onField(defTeam), oof = this._onField(atkTeam);
      const MARKER = ['CB', 'LB', 'RB', 'LWB', 'RWB', 'SW', 'CDM'];
      const WIDE = ['LM', 'RM', 'LW', 'RW', 'LWB', 'RWB'], FB = ['LB', 'RB', 'LWB', 'RWB'];
      const markers = [];
      for (let i = 1; i < dof.length; i++) {
        const id = dbase + i;
        if (this.players[id] && MARKER.includes(dof[i]?.position)) markers.push(id);
      }
      // Threats ranked by DANGER = the attacking value (xT) of where they stand —
      // advanced + central men are marked first.
      const threats = [];
      for (let i = 1; i < oof.length; i++) {
        const oid = obase + i, op = this.players[oid];
        if (!op || oid === this.currentCarrier) continue;
        threats.push({ oid, op, wide: WIDE.includes(oof[i]?.position) || Math.abs(op.y - 50) > 22,
                       danger: xt(op.x, op.y, atkTeam) });
      }
      threats.sort((a, b) => b.danger - a.danger);
      const used = new Set();
      for (const t of threats) {
        let best = null, bestFit = -Infinity;
        for (const mid of markers) {
          if (used.has(mid)) continue;
          const mp = this.players[mid], mrole = dof[mid - dbase]?.position, mFB = FB.includes(mrole);
          const fit = (t.wide === mFB ? 8 : 0)                         // wide↔full-back, central↔CB
                    + (mrole === 'CDM' && !t.wide ? 3 : 0)             // the DM screens central men
                    - Math.hypot(mp.x - t.op.x, mp.y - t.op.y) * 0.5;  // …and the nearer, the better
          if (fit > bestFit) { bestFit = fit; best = mid; }
        }
        if (best != null) { this._markBy[best] = t.oid; used.add(best); }
      }
    }

    // Off-ball: value-driven positioning (support when attacking, hold shape
    // between ball and own goal when defending).
    _offBallIntent(id, team, dir, inPoss, now, chase) {
      const p = this.players[id], home = this._home(id) || p;
      const bx = this.ball.x, by = this.ball.y;
      // RECOVERY — a free ball running in BEHIND a defender is a SPRINT back to
      // goal-side of the drop, not a shape-shuffle. This is what turns a ball
      // over the top into a race instead of a free run at the keeper.
      if (!inPoss && chase && this.currentCarrier == null && this._isDefender(id)) {
        const breached = dir > 0 ? chase.x < p.x - 2 : chase.x > p.x + 2;
        if (breached) return { tx: clamp(chase.x - dir * 2, 1, 99), ty: chase.y, mode: 'press' };
      }
      // AERIAL GATHER — while a keeper's long ball still HANGS, the men who'll
      // contest the drop break to the landing spot: the target forward attacks it,
      // the nearest defender drops a step goal-side to climb with him. Everyone
      // else keeps shape (the duel itself is _aerialDropDuel).
      if (this._aerialBall && this.ball.aerialDuel && this.currentCarrier == null && (this.ball.airLeft || 0) > 2) {
        const ab = this._aerialBall, opp = ab.team === 'player' ? 'cpu' : 'player';
        if (team === ab.team && id === ab.atk)
          return { tx: clamp(ab.tx, 4, 96), ty: clamp(ab.ty, 6, 94), mode: 'pushUp' };
        if (team === opp && id === this._nearestOf(opp, { x: ab.tx, y: ab.ty }))
          return { tx: clamp(ab.tx - ATTACK[opp] * 2.5, 4, 96), ty: clamp(ab.ty, 6, 94), mode: 'pushUp' };
      }
      // OFFSIDE TRAP — the back line breaks UP to the trap line in unison. Each man
      // goes on his own anticipation (_trapLag): read it together and the runner is
      // sprung; lag (slow CB) and you play him onside and leave a ball in behind.
      const trap = this._offsideTrap;
      if (!inPoss && trap && trap.team === team && this._isBackLine(this._playerFromSlot(id)?.position)
          && now >= trap.since + this._trapLag(id)) {
        return { tx: clamp(trap.targetLineX, 2, 98), ty: clamp(p.y + (50 - p.y) * 0.06, 6, 94), mode: 'press' };
      }
      const urge = this._teamUrge(team);                              // 0..~0.95 (mentality, live)
      const role = this._playerFromSlot(id)?.position;
      const ins = this._ins(id);
      const lean = (PLAYER_MENT[ins.mentality] ?? 0) + (FWD_RUNS[ins.forwardRuns] ?? 0);  // −0.33..+0.36
      const pa = this._playerFromSlot(id) || {};
      let pinX = null;                       // forward pinned to the offside line
      // READING THE PLAY — a sharp ANTICIPATION reads where the ball is GOING and
      // shifts toward it a beat early; a flat-footed one LAGS toward where it WAS.
      // With the ball travelling (a pass, a loose ball) this is the clever-vs-slow
      // gap — the anchor below translates off the ANTICIPATED ball, not the raw one.
      const lead = (((pa.anticipation ?? 60) / 100) - 0.5) * 0.32;       // ±0.16 s of ball travel
      const ebx = clamp(bx + (this.ball.vx || 0) * lead, 1, 99);
      const eby = clamp(by + (this.ball.vy || 0) * lead, 1, 99);
      // OFF-BALL IQ — finding space is an ABILITY, not a constant. A smart mover
      // (positioning, anticipation, vision, decisions) ranges further to the best
      // pocket and COMMITS to it; a poor one barely leaves his slot and is easy to
      // mark. Scales the value-nudge reach/pull below.
      const offIQ = ((pa.positioning ?? 60) * 0.35 + (pa.anticipation ?? 60) * 0.25
                   + (pa.vision ?? 60) * 0.2 + (pa.decisions ?? 60) * 0.2) / 100;

      // ── 1) FORMATION ANCHOR ────────────────────────────────────────────────
      // The whole block translates toward the ball, keeping its shape. Each role
      // is dragged from his slot by a small role-specific fraction (defenders
      // hold the line, attackers commit), so the FORMATION is what's on the pitch
      // — not eleven players hunting the same hot cell. Tactics ride on top:
      // mentality raises/lowers the line; out of possession the block drops and
      // compresses toward the ball.
      const longPull = (LONG_PULL[role] ?? 0.32) + (inPoss ? 0 : 0.08);   // press tighter when defending
      const latPull  = (LAT_PULL[role]  ?? 0.20) + (inPoss ? 0 : 0.06);
      // Line height: attacking pushes the block up toward the opponent goal,
      // defensive drops it back. Out of possession everyone sits ~9u deeper.
      const lineShift = (urge - 0.5) * 26 * dir + lean * 13 * dir + (inPoss ? 0 : -9 * dir);
      // RIGID-BLOCK TRANSLATION: slide each player from his slot by the ball's
      // displacement from centre (NOT a fraction of the distance to the ball —
      // that would collapse everyone onto the ball). Translation preserves the
      // formation's spread and STRETCHES it toward the ball's end of the pitch.
      let ax = home.x + (ebx - 50) * longPull + lineShift;
      let ay = home.y + (eby - 50) * latPull;

      if (inPoss) {
        // In possession, position along the attacking LADDER relative to the
        // ball (depth scaled up by attacking mentality), keeping the lane/width
        // from the translated slot. Strikers run ahead, mids support, defenders
        // hold behind — so the carrier always has a forward outlet, not just a
        // square/back ball. ay (width) is left on the formation translation.
        const depth = (ATTACK_DEPTH[role] ?? 0) + (urge - 0.5) * 14;
        let targetX = clamp(bx + dir * depth, 4, 96);
        // FORWARDS PLAY THE LINE — when the ladder spot sits short of the
        // defence's offside line, the front men push up to the last shoulder
        // (a step onside). Their positional stray then mistimes some runs a
        // touch beyond it — which is exactly where real offsides come from.
        if (['ST', 'CF', 'LW', 'RW'].includes(role)) {
          let sl = this._offsideLineX(team);
          // Against a SPRINGING TRAP, a forward reads the step-up late and stays
          // on the OLD shoulder — now beyond the line, caught offside. A sharp
          // reader (anticipation/positioning) checks his run back and stays on.
          const tr = this._offsideTrap;
          if (tr && tr.team !== team && tr.fromLineX != null) {
            const read = clamp(((pa.anticipation ?? 60) * 0.5 + (pa.positioning ?? 60) * 0.3 + (pa.decisions ?? 60) * 0.2) / 100, 0.2, 0.95);
            sl = sl + (tr.fromLineX - sl) * (1 - read);
          }
          const shoulder = sl - dir * 1.0;
          if ((shoulder - targetX) * dir > 0) { targetX = clamp(shoulder, 4, 96); pinX = targetX; }
        }
        ax = ax * 0.32 + targetX * 0.68;
      } else {
        // Defending, the block COMPACTS toward the ball — narrow (deny the centre)
        // and squeeze the lines — so a spread formation doesn't leave gaps to
        // shoot through. This is what brings scoring back to a sane rate.
        const isDef = this._isDefender(id);
        const compX = isDef ? 0.06 : 0.14;          // mids/attackers track more
        const compY = isDef ? 0.22 : 0.18;          // narrow hard, esp. the back line
        // Compact toward the ANTICIPATED ball (eb*) — a sharp reader shifts across
        // to where a switch/pass is GOING and snuffs it out; a slow one tracks the
        // ball late and gets played around.
        ax += (ebx - ax) * compX;
        ay += (eby - ay) * compY;
        // MARKING — a defender/DM tracks the man assigned by _assignMarks (danger
        // × role-fit). The TEAM tactic (zonal | man), with a per-player override,
        // sets HOW TIGHTLY:
        //   MAN  — track him goal-side all over (touch-tight if tightMarking),
        //          denying the turn; loose sags a few units to deny the run.
        //   ZONAL— hold the compact block, but PICK HIM UP as he gets dangerous
        //          (advances into our territory) — so a runner into the zone is no
        //          longer free, while a deep man doesn't drag the shape apart.
        // (Tight marking ALSO shuts the man down as a passing option — a marker on
        // his shoulder kills his receiving room, read by the carrier's pass EV.)
        const markMode = ins.marking || this._teamTac(team).marking;
        const manId = this._markBy?.[id];
        if (manId != null && this.players[manId]) {
          const man = this.players[manId], tightInstr = ins.tightMarking === 'yes';
          const gx = OWN_GOAL_X[team], gy = 50;
          const intoOurThird = clamp(1 - Math.abs(gx - man.x) / 40, 0, 1);   // 0 our edge … 1 on our goal
          const ballMan = Math.hypot(bx - man.x, by - man.y);               // how near the ball is to my man
          // The pass is COMING toward my man (ball loose / in flight and close) →
          // step across to intercept; otherwise I sit OFF him and watch both.
          const passIncoming = this.currentCarrier == null && ballMan < 18;
          // STANDOFF — a few steps off, not touch-tight: looser when the ball is
          // far (no immediate pass to him), tighter as he climbs into our third or
          // when the pass is actually coming.
          let gap = markMode === 'man' ? (tightInstr ? 1.8 : 3.2) : 3.8;
          gap += clamp((ballMan - 24) / 20, 0, 1) * 1.6;                    // ball far → sag off
          gap -= intoOurThird * 1.4;                                        // dangerous man → tighten
          if (passIncoming) gap = Math.min(gap, 1.6);
          gap = clamp(gap, 1.4, 5.5);
          // GOAL-SIDE & BALL-SIDE — stand off the man toward a blend of our goal
          // and the ball, so he's always IN FRONT (never caught behind when the
          // ball comes) and the defender can step in front of the pass.
          const tgX = gx * 0.62 + bx * 0.38, tgY = gy * 0.62 + by * 0.38;
          let vX = tgX - man.x, vY = tgY - man.y; const vd = Math.hypot(vX, vY) || 1;
          const markX = clamp(man.x + vX / vd * gap, 2, 98), markY = clamp(man.y + vY / vd * gap, 4, 96);
          const tight = markMode === 'man' ? (tightInstr ? 0.9 : 0.74)
                      : (0.12 + intoOurThird * 0.6 + (passIncoming ? 0.25 : 0));
          ax = ax * (1 - tight) + markX * tight;
          ay = ay * (1 - tight) + markY * tight;
          const s2 = this._strayOffset(id, now);   // marking still isn't perfect
          return { tx: clamp(ax + s2.dx * 0.3, 2, 98), ty: clamp(ay + s2.dy * 0.3, 4, 96),
                   mode: passIncoming ? 'press' : 'mark' };   // jump the lane vs track
        }
      }

      // ── 1b) ROLE MOVE — the situational run THIS position makes (overlap,
      // tuck-in, third-man, drop-to-feet…). A committed run takes over the
      // anchor target; the value nudge is skipped while he's on one (he's
      // running a line, not drifting), but the stray wobble still applies.
      const mv = this._roleMoveFor(id, team, dir, inPoss, now, role, home, p);
      const onRun = !!(mv && now >= mv.startAt);
      if (onRun) {
        if (mv.tx != null) ax = mv.tx;
        if (mv.ty != null) ay = mv.ty;
        if (mv.suppressPin) pinX = null;
      }

      // ── 2) VALUE NUDGE (in possession only) ─────────────────────────────────
      // A BOUNDED pull toward the best nearby zone cell — players drift into space
      // and make runs WITHOUT abandoning the shape. Capped to a few units off the
      // anchor (attackers range a little further), so it perturbs, never replaces.
      if (inPoss && !onRun) {
        const reach = (4 + offIQ * 12) + Math.max(0, lean) * 8;   // smart movers range further to find space
        const cells = this._zoneGrids?.[team] || [];
        // A poor reader MISJUDGES which pocket is best — he sees the space wrong
        // and drifts to a lesser one; an elite mover reads it true. (Perception
        // error scales with 1−IQ; the partial pull smooths it into "indecisive"
        // rather than jittery.)
        const mis = (1 - offIQ) * 1.6;
        let best = null, bu = -1e9;
        for (const cell of cells) {
          const dd = Math.hypot(cell.x - ax, cell.y - ay);
          if (dd > reach) continue;
          const u = cell.v * (1 + (Math.random() - 0.5) * mis) - dd / reach * 0.10;
          if (u > bu) { bu = u; best = cell; }
        }
        if (best) { const pull = 0.25 + offIQ * 0.55; ax += (best.x - ax) * pull; ay += (best.y - ay) * pull; }  // …and commit to it
      }

      // A line-pinned forward is NOT dragged back by the value nudge — the run
      // along the shoulder IS his job; he also commits to it at pushUp pace.
      if (pinX != null && (pinX - ax) * dir > 0) ax = pinX;

      // ── 3) STRAY — subtle positional imperfection (the anchor now carries the
      //      shape, so the noise is halved vs. the old value-hunt model). ───────
      const s = this._strayOffset(id, now);
      return {
        tx: clamp(ax + s.dx * 0.5, 4, 96),
        ty: clamp(ay + s.dy * 0.5, 6, 94),
        // A committed run is RUN (pushUp pace) — an overlap at stroll speed
        // arrives after the moment has gone.
        mode: onRun && inPoss ? 'pushUp'
            : inPoss ? (this._isDefender(id) || pinX != null ? 'pushUp' : 'support') : 'hold',
      };
    }

    // CONTAIN-OR-CHALLENGE — the nearest defender to an opponent carrier. Real
    // defending: jockey goal-side, show him away from goal, and only DIVE IN when
    // it's on. He commits when he's close AND the moment favours him — the carrier
    // has his back to goal (an easy nick), hasn't settled the ball yet, is pinned
    // to the touchline, or the defender simply has the duel edge. Otherwise he
    // CONTAINS a couple of steps off (covering the shooting angle), forcing the
    // play wide / backwards instead of lunging and getting beaten.
    // The ball-engaging defender's response — walk DEFEND_TABLE (ordered ladder,
    // first match wins): cover / blockShot / challenge / contain. `nearest` is
    // whether he's the closest presser to the ball (the engager) or a cover man.
    _defendBall(defId, carrierId, team, now, nearest) {
      const cp = this.players[carrierId], dp = this.players[defId];
      const gx = OWN_GOAL_X[team], gy = 50;
      const ctx = { eng: this, defId, carrierId, team, dp, cp, gx, gy,
                    distGoal: Math.hypot(gx - cp.x, gy - cp.y),
                    dist: Math.hypot(dp.x - cp.x, dp.y - cp.y), nearest, now };
      for (const act of DEFEND_TABLE) if (act.when(ctx)) { const t = act.at(ctx); t.act = act.name; return t; }
      return { tx: cp.x, ty: cp.y, mode: 'press' };
    }
    // Does the defender reckon he can WIN the ball if he steps in? A judgement, not
    // a coin-flip (the actual duel is resolved on contact) — used only to decide
    // whether to commit or keep containing. Threshold (no per-tick randomness) so
    // he doesn't flicker between lunging and holding.
    _canWinChallenge(defId, carrierId, now) {
      const dp = this.players[defId], cp = this.players[carrierId];
      const dist = Math.hypot(dp.x - cp.x, dp.y - cp.y);
      if (dist > 3.6) return false;                                  // too far to lunge — contain
      const dA = this._playerFromSlot(defId) || {}, cA = this._playerFromSlot(carrierId) || {};
      const cTeam = carrierId < 100 ? 'player' : 'cpu', cdir = ATTACK[cTeam];
      const facing = this._facing?.[carrierId];
      const backToGoal = facing != null && Math.cos(facing - (cdir > 0 ? 0 : Math.PI)) < -0.1;
      const settled = (now - (this._carrierSince || 0)) > this._dur(E.settleMs);
      const trapped = Math.abs(cp.y - 50) > 38;                      // pinned to the touchline
      const edge = ((dA.tackling ?? 60) + (dA.strength ?? 60)) - ((cA.dribbling ?? 60) + (cA.strength ?? 60));
      let p = clamp((3.6 - dist) / 3.6, 0, 1) * 0.35 + clamp(edge / 130, -0.25, 0.4);
      if (backToGoal) p += 0.45;
      if (!settled) p += 0.35;
      if (trapped) p += 0.3;
      // Last line: a carrier breaking INTO our box must be challenged — you can't
      // usher a shot from 12 yards. Near our goal the contain becomes a commit.
      if (this._cell(cp.x, cp.y, cTeam).col >= 12) p += 0.4;
      return p > 0.62;
    }

    // ── ROLE MOVES — the position-specific runs a player CHOOSES on top of the
    // formation anchor. The anchor is where his shape WANTS him; a move is what
    // a real player in that role DOES when the situation invites it: the
    // full-back OVERLAPS outside his winger (or UNDERLAPS the half-space when
    // the winger holds width, or TUCKS IN to a back three when the ball is on
    // the far side), the winger HOLDS WIDTH on the weak side or CUTS INSIDE,
    // the midfielder arrives LATE IN THE BOX when it's underloaded, the CDM
    // SCREENS in front of the back line, the striker DROPS TO FEET in build-up
    // or RUNS THE CHANNEL. Quality is split the way it is everywhere else:
    // `decisions` picks the run (a poor reader picks the wrong one sometimes),
    // `positioning` times it (a beat late), pace/stamina are the legs, and the
    // stray wobble still sits on top — the situation proposes, the player's
    // quality disposes. A move is COMMITTED (seconds, like a real run), then
    // cools down so nobody chains sprints forever.
    _roleMoveFor(id, team, dir, inPoss, now, role, home, p) {
      const RM = this._roleMove || (this._roleMove = {});
      const cur = RM[id];
      if (cur) {
        if (now < cur.until && cur.poss === inPoss) return cur;   // possession flip kills a run
        delete RM[id];
        (this._moveCool || (this._moveCool = {}))[id] = now + this._dur(2600 + Math.random() * 2400);
      }
      if ((this._moveCool?.[id] || 0) > now) return null;
      const bucket = _roleBucket(role);
      if (!bucket) return null;                                   // GK/CB: anchor only
      const a = this._playerFromSlot(id) || {};
      if ((a.condition ?? 100) < 35) return null;                 // no legs left for a run
      const lean = (PLAYER_MENT[this._ins(id).mentality] ?? 0) + (FWD_RUNS[this._ins(id).forwardRuns] ?? 0);
      if (Math.random() > 0.12 + Math.max(0, lean) * 0.3) return null;   // runs start on impulse, not a metronome
      const bx = this.ball.x, by = this.ball.y;
      const adv = (x) => dir > 0 ? x : 100 - x;                   // team-relative advancement
      const X = (av) => clamp(dir > 0 ? av : 100 - av, 4, 96);    // …and back to world x
      const bc = this._cell(bx, by, team), mc = this._cell(p.x, p.y, team);
      // ── ctx: the live geometry every action's `when`/`at` reads. ────────────
      const ctx = {
        eng: this, id, team, dir, p, home, a, bx, by,
        ballAdv: adv(bx), myAdv: adv(p.x),
        mySide: home.y < 50 ? -1 : 1, ballSide: by < 50 ? -1 : 1,
        ballWide: Math.abs(by - 50), bc, mc, lean, X,
        nopp: (x, y) => this._nearestOppDist({ x, y }, team),
        mate: (roles) => { const m = this._mateByRoles(team, roles); return m != null ? this.players[m] : null; },
      };
      // ── A) SITUATION → which menu. The in/out runs reproduce the if-ladder
      //      (each still self-gated by its `when`); transAtk is the new break. ──
      const sit = this._situation(team, inPoss, bc, now);
      const cell = MOVE_TABLE[bucket] || {};
      let menu = inPoss ? (cell.in || []) : (cell.out || []);
      if (sit === 'TRANS_ATK' && cell.transAtk) menu = menu.concat(cell.transAtk);
      // ── B/C/D) eligible (D-gate) × weighted (role baseW × tactic mult). ─────
      const cands = [];
      for (const act of menu) {
        if (!act.when(ctx)) continue;
        const base = typeof act.baseW === 'function' ? act.baseW(ctx) : act.baseW;
        const w = (base + act.lean * lean) * this._tacticMult(act, team);
        if (w > 0.02) cands.push({ act, w });
      }
      if (!cands.length) return null;
      // ── selection: a DECISIONS-tempered softmax over the eligible weights. A
      // sharp reader (low τ) takes the top run; a poor one (flat τ) drifts to a
      // lesser one. τ = (100 − decisions)/40 reproduces the old top-vs-lesser
      // odds (a 75-decisions mover takes the best ~80%, a 45 one ~55%). ────────
      const tau = Math.max(0.22, (100 - (a.decisions ?? 60)) / 40);
      let sum = 0; for (const c of cands) { c.e = Math.exp(c.w / tau); sum += c.e; }
      let r = Math.random() * sum, pick = cands[cands.length - 1];
      for (const c of cands) { r -= c.e; if (r <= 0) { pick = c; break; } }
      const tgt = pick.act.at(ctx);
      // …and a poor TIMER goes a beat late (the sharp reader is already moving).
      const late = Math.random() * (100 - (a.positioning ?? 60)) * 14;
      const mv = { name: pick.act.name, tx: tgt.tx, ty: tgt.ty, suppressPin: tgt.suppressPin,
                   poss: inPoss, startAt: now + this._dur(late), until: now + this._dur(2400 + Math.random() * 2000) };
      RM[id] = mv;
      return mv;
    }
    // The situation (A axis) — which menu a team-mate reads, from possession,
    // ball zone, and how recently the ball was won. The new transition tags
    // (TRANS_ATK/TRANS_DEF) open a brief window to break / recover before shape
    // re-sets; the rest fall back on the in/out menus (gated by each action's D).
    _situation(team, inPoss, bc, now) {
      if (inPoss) {
        if (now - (this._wonAt?.[team] ?? -1e9) < this._dur(600)) return 'TRANS_ATK';
        if (bc.wide >= WIDE_OFFSPINE && bc.col >= 8) return 'WIDE_HIGH';
        if (bc.col <= Z_OWN_END) return 'BUILD';
        if (bc.col <= 7) return 'PROGRESS';
        return 'CREATE';
      }
      const opp = team === 'player' ? 'cpu' : 'player';
      if (now - (this._wonAt?.[opp] ?? -1e9) < this._dur(600)) return 'TRANS_DEF';
      return 'BLOCK';
    }
    // How many of a team's bodies are in the central penalty box right now (used
    // to gate the late midfield arrival — only run in when the box is underloaded).
    _boxLoad(team) {
      let n = 0; const base = team === 'player' ? 0 : 100, of = this._onField(team);
      for (let i = 1; i < of.length; i++) {
        const tp = this.players[base + i]; if (!tp) continue;
        const tc = this._cell(tp.x, tp.y, team);
        if (tc.col >= 11 && tc.wide <= 1) n++;
      }
      return n;
    }
    // Tactic multiplier (C axis) on an action's weight — mentality lifts forward
    // runs and trims safe drops (inverse for low mentality), passing style tilts
    // penetration vs support, width favours touchline vs half-space runs. Gentle
    // (≈0.7–1.4) so it colours the menu without overriding the role's appetite.
    _tacticMult(act, team) {
      const tac = this._teamTac(team), urge = this._teamUrge(team);   // 0..~0.95
      const fwd = act.kind === 'run' || act.kind === 'wide' || act.kind === 'narrow';
      let m = fwd ? (0.7 + urge * 0.9) : act.kind === 'safe' ? (1.3 - urge * 0.6) : 1;
      const passing = tac.passing;
      if (passing === 'direct') m *= fwd ? 1.15 : 0.9;
      else if (passing === 'short') m *= act.kind === 'safe' ? 1.15 : 0.92;
      const width = tac.width;
      if (width === 'wide') { if (act.kind === 'wide') m *= 1.2; if (act.kind === 'narrow') m *= 0.85; }
      else if (width === 'narrow') { if (act.kind === 'narrow') m *= 1.2; if (act.kind === 'wide') m *= 0.85; }
      return m;
    }
    _mateByRoles(team, roles) {
      const base = team === 'player' ? 0 : 100, of = this._onField(team);
      for (let i = 1; i < of.length; i++) if (roles.includes(of[i]?.position) && this.players[base + i]) return base + i;
      return null;
    }

    // Persistent positional stray — a player never sits on the perfect spot, and
    // re-picks his drift every few seconds (the dice). Magnitude scales with
    // INDISCIPLINE: high positioning/decisions/anticipation ⇒ tiny drift (elite
    // holds shape, but never zero — even the best lapse); poor ⇒ big drift; a
    // freeRole player roams freely off his spot. An occasional larger lapse
    // (more likely for poor readers) models a real positional error.
    // How long a player sits on a stale off-ball read before re-deciding (wall-ms,
    // matching the deliberation cadence). A sharp reader (anticipation + decisions)
    // re-reads every tick (~0); a slow one waits a beat or two — a step behind the
    // play. Bounded so nobody freezes.
    _reactMs(id) {
      const a = this._playerFromSlot(id) || {};
      const r = (a.anticipation ?? 60) * 0.6 + (a.decisions ?? 60) * 0.4;   // ~25..96
      return clamp((88 - r) * 4.5, 0, 280);                                 // sharp ~0ms … slow ~280ms (≈ every 2nd tick)
    }
    _strayOffset(id, now) {
      this._stray = this._stray || {};
      const cur = this._stray[id];
      if (cur && now < cur.until) return cur;
      const a = this._playerFromSlot(id) || {}, ins = this._ins(id);
      const disc = (a.positioning ?? 60) * 0.55 + (a.decisions ?? 60) * 0.25 + (a.anticipation ?? 60) * 0.20;
      let mag = clamp((100 - disc) / 100 * 12, 0.5, 14);              // 0.5u (elite) … 14u (poor)
      if (ins.freeRole === 'yes') mag += 8;                          // roams off his spot
      const lapse = Math.random() < (100 - disc) / 100 * 0.18;        // an occasional bigger blunder
      if (lapse) mag *= 2.2;
      const ang = Math.random() * Math.PI * 2, r = mag * (0.4 + Math.random() * 0.6);
      this._stray[id] = { dx: Math.cos(ang) * r, dy: Math.sin(ang) * r, until: now + this._dur(2500 + Math.random() * 3500) };
      return this._stray[id];
    }

    // ── EXECUTION — the sole writer of player + ball state ─────────────────
    _integrate(dt, now) {
      // Scale the physics step by match speed — like player speed is anchored
      // to the pitch ratio, the whole action (and, paired with _dur, the intent
      // timings) speeds up / slows down together. Normal = real-life pace.
      const sdt = dt;
      const staminaScale = CLOCK_MULT / 3.2;
      for (const idStr in this.players) {
        const id = +idStr; if (this._hold[id]) continue;
        // A player who just lost a duel is DOWN — off-balance on the ground,
        // not moving, until he recovers (then he must chase from behind).
        if (this._isDown(id, now)) { const dpl = this.players[id]; dpl.state = 'down'; dpl.vx = 0; dpl.vy = 0; continue; }
        const pl = this.players[id], it = this._intent[id]; if (!it) continue;
        const a = this._playerFromSlot(id) || {};
        const cond = a.condition ?? a.stamina ?? 100;
        const dx = it.tx - pl.x, dy = it.ty - pl.y, dd = Math.hypot(dx, dy);
        if (dd <= 0.2) {                                   // resting → recover a little
          a.condition = clamp(cond + E.stamina.recoverPerSec * sdt * staminaScale, 0, 100);
          pl.state = 'idle'; pl.vx = 0; pl.vy = 0;
          continue;
        }
        // Speed is fatigue-scaled (tired players are slower).
        let sp = this._topSpeed(a.pace || 60, cond) * (E.speedByMode[it.mode] ?? 0.7);
        // EYE-CANDY PACING (visual only) — during the goal celebration and the
        // kick-off re-position, everyone hustles ~1.75× so the dead time between a
        // goal and the restart doesn't drag. This scales ONLY the rendered velocity;
        // it never touches the clock, phase timers, decisions or physics, so it's
        // not part of the game logic (and is fine being unrealistically brisk).
        if (this._celebration || this._koRestart) sp *= 1.75;
        // ARRIVAL RAMP — real players don't sprint flat-out to a spot then snap
        // to a halt; they cover ground fast, then DECELERATE into position. An
        // off-ball man near his target eases to a walk — so a side holding its
        // shape strolls and only the men with real ground to make up actually
        // run. PRESS / MARK are exempt: closing the ball or tracking a runner is
        // urgent right to contact (he sprints, then jockeys at control range, not
        // 8 units out). The carrier is exempt too (carry mult + jockeying).
        if (id !== this.currentCarrier && it.mode !== 'press' && it.mode !== 'mark') {
          sp *= clamp(dd / E.arriveRamp, E.walkFloor, 1);
        }
        // JOCKEYED — a carrier can't run THROUGH an upright body. A defender
        // goal-side in his path (close, in the front arc of his movement)
        // forces him to slow and cut; the duel happens at jockeying pace, not
        // at a sprint past a ghost.
        if (id === this.currentCarrier) {
          for (const oStr in this.players) {
            const oid = +oStr; if ((oid < 100) === (id < 100)) continue;
            if (this._isDown(oid, now)) continue;
            const op = this.players[oid], ox = op.x - pl.x, oy = op.y - pl.y;
            const od = Math.hypot(ox, oy);
            if (od > 2.6) continue;
            const along = (ox * dx + oy * dy) / (od * dd || 1);   // cos(angle to path)
            if (along > 0.5) { sp *= 0.5; break; }                // body in the way
          }
        }
        const step = Math.min(dd, sp * sdt);
        pl.x = clamp(pl.x + dx / dd * step, 1, 99);
        // Players stay on the pitch — EXCEPT a throw-in taker, who steps off the
        // touchline to take it (a small margin past the line). Everyone else is
        // held in [1,99] so live carriers can't walk the ball out near the line.
        const thrower = this._throwInRestart && id === this._throwInRestart.taker;
        pl.y = clamp(pl.y + dy / dd * step, thrower ? -3 : 1, thrower ? 103 : 99);
        pl.from = null; pl.to = null; pl.state = 'running';
        // VELOCITY — recorded so the decision layer can anticipate movement
        // (lanes are judged against where men WILL be, not where they stand).
        pl.vx = dx / dd * sp; pl.vy = dy / dd * sp;
        // FACING — a player rotates toward where he runs at a finite, balance-
        // scaled rate (nobody pivots instantly). The carrier's facing is what
        // the vision cone hangs off: targets behind him are BLIND balls.
        const want = Math.atan2(dy, dx), F = this._facing || (this._facing = {});
        const f0 = F[id] ?? want;
        let dAng = want - f0;
        if (dAng > Math.PI) dAng -= Math.PI * 2; else if (dAng < -Math.PI) dAng += Math.PI * 2;
        const rate = (3.5 + ((a.balance || 60) / 100) * 3.5) * sdt;
        F[id] = Math.abs(dAng) <= rate ? want : f0 + Math.sign(dAng) * rate;
        // Stamina cost is per distance covered — sprinting/pressing (more
        // ground) costs more — and the BALL-CARRIER pays extra (shielding +
        // controlling it while running is harder work).
        const carrying = id === this.currentCarrier;
        a.condition = clamp(cond - step * E.stamina.perUnit * staminaScale * (carrying ? 1 + E.stamina.carryExtra : 1), 0, 100);
      }
      // Free ball: airborne it holds its pace (no ground friction) until the
      // flight distance is spent — touchdown kills most of it and the ball
      // runs on a little. Grounded it coasts under friction.
      if (this.currentCarrier == null) {
        const b = this.ball, sp = Math.hypot(b.vx, b.vy);
        if (sp > 0.01) {
          b.x += b.vx * sdt; b.y += b.vy * sdt;
          if (this._outOfPlay) {
            // OUT OF PLAY — the ball runs into the BOARDING a few units behind the
            // line, bounces off it (energy lost on impact) and rolls, instead of
            // vanishing into a restart the instant it crosses the line.
            const D = 0.45;
            if (b.x < -3) { b.x = -3; b.vx = -b.vx * D; } else if (b.x > 103) { b.x = 103; b.vx = -b.vx * D; }
            if (b.y < -3) { b.y = -3; b.vy = -b.vy * D; } else if (b.y > 103) { b.y = 103; b.vy = -b.vy * D; }
            b.airLeft = 0;
            const ns = Math.max(0, sp - E.ballFriction * sdt), k = ns / sp; b.vx *= k; b.vy *= k;
          } else if ((b.airLeft || 0) > 0) {
            b.airLeft -= sp * sdt;
            if (b.airLeft <= 0) {
              // TOUCHDOWN — a genuinely HIGH ball takes ONE visible bounce and
              // skids on, instead of dropping dead into a slow roll. Pace settles
              // to a skid (≈ as before, so it doesn't run out of play any more
              // than it used to); the hop is short. Crosses / driven balls (low
              // loft) are met or trapped — they don't bounce.
              b.lofted = false;
              const land = 5 + Math.random() * 3, k = Math.min(1, land / sp); b.vx *= k; b.vy *= k;
              if ((b.loft || 0) > 1.1 && !b._bounced && sp > 7) {
                b._bounced = true;
                b.airTotal = 4; b.airLeft = 4; b.loft = 0.5;     // one short, low hop
              }
            }
          } else {
            const ns = Math.max(0, sp - E.ballFriction * sdt), k = ns / sp;
            b.vx *= k; b.vy *= k;
          }
        }
      }
    }

    _resolve(now) {
      const b = this.ball, c = this.currentCarrier;
      if (c != null && this.players[c]) {
        this._deadBallAt = 0;                                  // someone owns it — reset the loose-ball failsafe
        const dir = c < 100 ? 1 : -1, it = this._intent[c] || {};
        // Tackle — the nearest UPRIGHT opponent in control range commits ONE
        // discrete challenge. A challenge is an event, not a 60 Hz coin-flip:
        // whoever LOSES it is left off-balance (recovery grace), so he can't
        // re-attempt on the very next frame. This is the only reason a defender
        // stops winning the ball 60×/second just by standing next to it — and
        // it mirrors the long-standing rule that a beaten carrier goes down.
        let oppId = null, od = E.control;
        for (const idStr in this.players) {
          const id = +idStr; if ((id < 100) === (c < 100)) continue;
          if (this._isDown(id, now)) continue;                 // off-balance ⇒ can't challenge
          const p = this.players[id], d = Math.hypot(p.x - b.x, p.y - b.y);
          if (d < od) { od = d; oppId = id; }
        }
        if (oppId != null && !this._deadBall) {   // a dead ball can't be tackled
          // FROM BEHIND? The carrier's body is between man and ball — a back-arc
          // challenge is a SHIELDING contest: it only comes off for a clearly
          // stronger defender, and a lunge through the man is a foul.
          const w0 = this.players[oppId], cp = this.players[c];
          const face = Math.atan2((it.ty ?? cp.y) - cp.y, (it.tx ?? cp.x) - cp.x);
          const appr = Math.atan2(w0.y - cp.y, w0.x - cp.x);
          let dAng = Math.abs(face - appr); if (dAng > Math.PI) dAng = Math.PI * 2 - dAng;
          const fromBehind = dAng > Math.PI * 0.55;
          const oppTeam = oppId < 100 ? 'player' : 'cpu';
          const tk = this._teamTac(oppTeam).tackling || 'normal';    // hard | normal | easy
          const dA = this._playerFromSlot(oppId) || {}, cA = this._playerFromSlot(c) || {};
          // CONTAIN — an "easy"-tackling defender (or a booked man, wary of a
          // second yellow) JOCKEYS more than he dives in: he holds his feet and
          // shepherds, committing a real challenge less often. "Hard" dives into
          // everything; "normal" sits between.
          const commit = (tk === 'easy' ? 0.5 : tk === 'hard' ? 1.0 : 0.8) * (this._booked?.[oppId] ? 0.7 : 1);
          if (Math.random() <= commit) {
            let mult = 1;
            if (fromBehind) mult = clamp(0.35 + ((dA.strength || 55) - (cA.strength || 55)) / 120, 0.15, 0.75);
            // FOUL — a mistimed or cynical challenge gets the MAN, not the ball.
            // From behind it's far likelier; HARD tackling and a RASH (low-composure)
            // defender foul more, a booked one pulls out. This is the bulk of fouls.
            const rash = 1 + (70 - (dA.composure ?? 60)) / 120;
            const tacMul = tk === 'hard' ? 1.45 : tk === 'easy' ? 0.6 : 1.0;
            const bookMul = this._booked?.[oppId] ? 0.45 : 1;
            // IN HIS OWN BOX a defender stays on his feet — a mistimed lunge there
            // is a penalty, so he risks far fewer of them (was ~0.5 penalties a match).
            const ownGx = OWN_GOAL_X[oppTeam];
            const boxCare = (Math.abs(ownGx - cp.x) <= 16 && cp.y >= 21 && cp.y <= 79) ? 0.5 : 1;
            const foulP = (fromBehind ? 0.55 : 0.21) * tacMul * rash * bookMul * boxCare;
            if (Math.random() < foulP) { this._foul(oppId, c, fromBehind, now); return; }
            if (this._duelWin(oppId, c, mult)) {
              // Carrier loses the challenge — knocked off-balance, the ball spills
              // away (recovery time is per-player: balance/determination).
              this.recoveryGraceUntil[c] = now + this._recoverMs(c);
              const w = this.players[oppId];
              const ang = Math.atan2(w.y - b.y, w.x - b.x) + (Math.random() - 0.5) * 0.8;
              const knock = 8 + Math.random() * 4;
              b.vx = Math.cos(ang) * knock; b.vy = Math.sin(ang) * knock;
              this.currentCarrier = null; this._lastTouch = oppId < 100 ? 'player' : 'cpu';
              this._offsideFlagged = null; this._offsidePassTeam = null;   // defenders touched it
              return;
            }
            // Beaten and off-balance — must recover before challenging again.
            this.recoveryGraceUntil[oppId] = now + this._recoverMs(oppId);
          }
        }
        // Release → ball becomes a free object. A shot is decisive (immediate),
        // but a PASS waits out the settle window so the carrier takes a touch /
        // looks up instead of one-touching it on every frame (hot potato).
        const settled = (now - (this._carrierSince || 0)) > this._dur(E.settleMs);
        if (it.mode === 'shoot' || it.mode === 'clear' || ((it.mode === 'pass' || it.mode === 'cross') && settled)) { this._release(c, it, now); return; }
        // Dribble — ball rides just ahead.
        const p = this.players[c];
        b.x = clamp(p.x + dir * 1.0, 1, 99); b.y = p.y; b.vx = 0; b.vy = 0; b.airLeft = 0; b.ownerId = null;
        this._lastTouch = c < 100 ? 'player' : 'cpu';
        return;
      }
      // ANY restart phase OWNS the ball — no open-play claim (and no loose-ball
      // failsafe) while one is live. The phase's taker holds it (or it sits dead
      // on the spot for a kick-off / penalty); letting the free-ball claim run
      // here would hand the ball to the wrong man mid-restart and deadlock it.
      if (this._deadBall) return;
      // Free ball: goal? out? otherwise first body to reach it controls it.
      // A lofted ball still high (airLeft) sails over heads: it can't score
      // mid-flight (it's above the bar), it CAN cross a line for out-of-bounds,
      // and nobody can play it until it's dropping into the landing contest.
      if ((b.airLeft || 0) <= 8 && this._goalCheck(now)) return;
      if (this._oobCheck(now)) return;
      // AERIAL DUEL — a lofted ball DROPPING into a penalty box is met in the
      // air: attacker and defender climb for it, the winner HEADS it (at goal,
      // or clear). This is what turns a cross into a chance instead of a tame
      // trap. Handled before the ground-claim so headers happen above the deck.
      if (b.lofted && (b.airLeft || 0) <= 12 && this._headerContest(now)) return;
      // MIDFIELD AERIAL DUEL — a keeper's long ball dropping OUTSIDE the boxes is
      // still contested in the air (a striker climbing a centre-half for the
      // knock-down), not a free trap. Box drops are the header contest above.
      if (b.aerialDuel && (b.airLeft || 0) <= 12 && this._aerialDropDuel(now)) return;
      if ((b.airLeft || 0) > 5) return;
      let nearId = null, nd = 999;
      const bsp = Math.hypot(b.vx, b.vy);
      // LOOSE-BALL FAILSAFE — a grounded ball that has sat dead with NOBODY able
      // to reach it (out of every control radius, the chase never arriving) would
      // livelock the sim. Time how long it's been still; after a beat, award it to
      // the nearest upright man so play always resumes. (Reset on motion below and
      // whenever a carrier owns it, in the carrier branch above.)
      if (bsp < 0.05) {
        if (!this._deadBallAt) this._deadBallAt = now;
        else if (now - this._deadBallAt > this._dur(1600)) {
          let bi = null, bd = 1e9;
          for (const idStr in this.players) {
            const id = +idStr; if (this._isDown(id, now)) continue;
            const pp = this.players[id], d = Math.hypot(pp.x - b.x, pp.y - b.y);
            if (d < bd) { bd = d; bi = id; }
          }
          if (bi != null) {
            this.currentCarrier = bi; this._noReclaim = {}; this._deadBallAt = 0;
            this._lastTouch = bi < 100 ? 'player' : 'cpu';
            b.x = this.players[bi].x; b.y = this.players[bi].y; b.vx = 0; b.vy = 0; b.airLeft = 0;
            this._offsideFlagged = null; this._offsidePassTeam = null;
            return;
          }
        }
      } else this._deadBallAt = 0;
      for (const idStr in this.players) {
        const id = +idStr;
        if ((this._noReclaim[id] || 0) > now) continue;
        if (this._isDown(id, now)) continue;                   // downed players can't gather
        // A keeper DIVES at a struck ball — he contests (nearly) the full
        // mouth, and the reaction roll decides if the dive gets there. A slow
        // ball is just gathered at normal range (no telescopic arms).
        // A keeper's reach is wide on a struck ball. An OUTFIELDER's interception
        // window shrinks slightly with ball pace — a crisp pass zips past a man
        // not squarely in its path — but only modestly, so clean strings connect
        // a touch more without balls skating through everyone and out of play.
        const reach = (id === 0 || id === 100)
          ? (bsp > 12 ? 4.7 : E.gkReach)   // dive range on a struck ball — not so telescopic it gathers near-wide shots
          : clamp(E.control - Math.max(0, bsp - 18) * 0.025, 1.35, E.control);
        const p = this.players[id], d = Math.hypot(p.x - b.x, p.y - b.y);
        if (d < reach && d < nd) { nd = d; nearId = id; }
      }
      if (nearId != null) {
        // OFFSIDE — a team-mate who was beyond the second-last defender at the
        // moment his side last played the ball is offside the instant he gets
        // involved. The defending team gets the free kick.
        if (this._offsideFlagged && this._offsideFlagged.has(nearId)
            && this._offsidePassTeam === (nearId < 100 ? 'player' : 'cpu')) {
          this._awardOffside(nearId);
          this._offsideFlagged = null; this._offsidePassTeam = null;
          return;
        }
        const sp = Math.hypot(b.vx, b.vy), isGK = (nearId === 0 || nearId === 100);
        const wasShot = sp > 14;
        const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.5;
        if (isGK) {
          const g = this._playerFromSlot(nearId) || {};
          // Real GK attributes when the game provides them (handling decides
          // catch-vs-parry, reflexes the stop itself); proxies headless.
          const skill = ((g.reflexes ?? g.anticipation ?? 60) * 0.4
                       + (g.handling ?? g.composure ?? 60) * 0.3
                       + (g.positioning ?? 60) * 0.3) * this._q(nearId);
          // REACTION — geometry only puts him NEAR the ball; he still has to
          // GET there. Arrival pace (a close-range strike comes in hot) and
          // how far off his body it is beat any keeper some of the time;
          // reflexes claw it back. The roll IS the pure chance — every shot
          // on target carries goal odds, and the odd one just squeezes in.
          if (sp > 12) {
            // Placement = how far PAST HIS BODY the trajectory goes (perp
            // distance of the ball's line from him); pace = how little time he
            // has. A slow arrival gives him time to SET (bonus); a hot one
            // into the corner beats anyone.
            const gp = this.players[nearId];
            const perp = Math.abs((gp.x - b.x) * b.vy - (gp.y - b.y) * b.vx) / (sp || 1);
            const setTime = clamp((20 - sp) * 0.025, 0, 0.2);
            // COMMITTED — a keeper who has rushed off his line (a 1v1) is exposed:
            // he can't reset, and a placed finish or a dink goes past him. The
            // further out he is, the more beatable he is.
            const offLine = Math.abs(gp.x - OWN_GOAL_X[nearId < 100 ? 'player' : 'cpu']);
            const committed = clamp(offLine / 13, 0, 1) * 0.30;
            // Placement beats the keeper: the further the strike passes from his
            // body (perp), the less he saves. A 1v1 keeper has rushed CLOSE, so a
            // shot hasn't separated much by the time it reaches him — which is why
            // the placement penalty has to bite (a well-placed 1v1 finish goes in).
            // From the SPOT he can't react — he guesses a side before the kick, and
            // half the time he has gone the wrong way.
            const guess = b.penalty ? 0.5 : 1;
            // KEEPER vs FINISHER — a clinical striker beats him more often, the mirror
            // of the keeper's own skill term (without it only the keeper's level
            // counted, so two strong sides scored far less than two weak ones).
            // The 1.48 base is calibrated so two even sides average ~2.6 goals a match
            // (the game's own Poisson model expects 2.7; it was 3.1).
            const fin = b.shotBy != null ? ((this._playerFromSlot(b.shotBy) || {}).finishing ?? 60) : 60;
            const pStop = clamp(1.48 - sp * 0.016 - perp * 0.145 - committed + setTime
                              + (skill - 60) / 250 - (fin - 60) / 500, 0.05, 0.96) * guess;
            if (Math.random() > pStop) {
              this._noReclaim[nearId] = now + this._dur(450);   // beaten — can't re-grab
              this.counters.gkBeaten = (this.counters.gkBeaten || 0) + 1;
              return;                                            // ball runs on: goal, post or wide
            }
          }
          // CATCH or PARRY — a keeper TAMES what he can hold. Catch odds fall
          // with ball pace; a parry shoves it WIDE with real pace, so it can
          // skid behind for a corner or drop for a rebound scramble. Both are
          // saves; only the catch ends the phase.
          const pCatch = clamp(0.92 + (skill - 60) / 150 - Math.max(0, sp - 14) * 0.024, 0.25, 0.98);
          if (sp > 6 && Math.random() > pCatch) {
            const wide = (b.y >= 50 ? 1 : -1) * (0.7 + Math.random() * 0.6);   // push it wide…
            const own = (nearId < 100 ? -1 : 1) * (Math.random() * 1.2 - 0.2); // …often drifting behind
            const mag = Math.hypot(wide, own) || 1, spd = clamp(sp * 0.7, 10, 20);
            b.vx = own / mag * spd; b.vy = wide / mag * spd; b.airLeft = 0;
            this._lastTouch = nearId < 100 ? 'player' : 'cpu';
            this._noReclaim[nearId] = now + this._dur(400);
            this._offsideFlagged = null; this._offsidePassTeam = null;
            this.counters.parry = (this.counters.parry || 0) + 1;
            if (wasShot) this.sim.addEvent?.(`🧤 ${this._name(nearId)} parries it away!`, 'save', nearId < 100 ? 'player' : 'cpu', 'medium');
            return;
          }
        } else {
          // FIRST TOUCH vs BALL PACE — an outfielder only CONTROLS a ball he is
          // quick enough to tame. A hot one (a struck shot, a driven ball) comes
          // off him as a BLOCK/DEFLECTION: damped, direction noisy, last touch
          // his — which is where corners, throw-ins off blocks and loose-touch
          // scrambles come from. Control odds scale with touch quality.
          const t = this._playerFromSlot(nearId) || {};
          const touch = ((t.dribbling || 55) + (t.composure || 55) + (t.balance || 55)) / 3 * this._q(nearId);
          const pCtrl = clamp(1.35 - sp / 30 + (touch - 60) / 250, 0.06, 1);
          if (Math.random() > pCtrl) {
            const ang = Math.atan2(b.vy, b.vx) + gauss() * 0.9;
            const spd = clamp(sp * 0.6, 8, 20);   // a block off a hot ball FLIES
            b.vx = Math.cos(ang) * spd; b.vy = Math.sin(ang) * spd; b.airLeft = 0;
            this._lastTouch = nearId < 100 ? 'player' : 'cpu';
            this._noReclaim[nearId] = now + this._dur(400);
            this._offsideFlagged = null; this._offsidePassTeam = null;
            this.counters.deflection = (this.counters.deflection || 0) + 1;
            return;
          }
        }
        const claimedFrom = this._lastTouch;   // who played it before he gathered it
        this._offsideFlagged = null; this._offsidePassTeam = null;   // phase over (legal touch)
        // Remember who played this ball to him, so he doesn't instantly return
        // it (the A→B→A ping-pong). Only when a team-mate received a team pass.
        if (this._passFrom != null && (this._passFrom < 100) === (nearId < 100) && this._passFrom !== nearId) {
          this._receivedFrom[nearId] = { from: this._passFrom, until: now + 1500 };
        }
        this._passFrom = null;
        this.currentCarrier = nearId; this._noReclaim = {};
        // RECEPTION ORIENTATION — he takes the ball facing where it came from
        // (the passer), so a man fed with his back to goal must TURN (or play
        // blind) before the forward options open up. A dead/slow ball he just
        // ran onto leaves his facing as his running direction.
        if (Math.hypot(b.vx, b.vy) > 3) (this._facing || (this._facing = {}))[nearId] = Math.atan2(-b.vy, -b.vx);
        b.vx = 0; b.vy = 0; b.airLeft = 0; b.x = this.players[nearId].x; b.y = this.players[nearId].y;
        this._lastTouch = nearId < 100 ? 'player' : 'cpu';
        if (isGK && wasShot) this.sim.addEvent?.(`🧤 ${this._name(nearId)} saves it!`, 'save', nearId < 100 ? 'player' : 'cpu', 'medium');
        // SAVE → BALL IN HAND. A keeper who has just claimed a ball his opponent
        // last played holds it and runs the distribution phase (counter vs a
        // patient low/high restart) instead of playing on like an outfielder.
        if (isGK && claimedFrom && claimedFrom !== (nearId < 100 ? 'player' : 'cpu')) {
          this._startGkHold(nearId, now);
        }
      }
    }

    _release(id, it, now) {
      const p = this.players[id], b = this.ball, a = this._playerFromSlot(id) || {};
      let tx = it.tx, ty = it.ty, shotPow = 0;
      // Approx N(0,1): sum of 3 uniforms (std 0.5) re-scaled. Most attempts land
      // near the aim; the tail is what flies wide / into touch.
      const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.5;
      // How hurried the striker/passer is — a near opponent forces a rushed
      // contact, which is the single biggest source of stray balls in real play.
      const nearestOppDist = (skipGK) => {
        let nd = 99;
        for (const idStr in this.players) {
          const oid = +idStr; if ((oid < 100) === (id < 100)) continue;
          if (skipGK && (oid === 0 || oid === 100)) continue;   // the keeper is the TARGET, not a presser
          const op = this.players[oid], dd = Math.hypot(op.x - p.x, op.y - p.y);
          if (dd < nd) nd = dd;
        }
        return nd;
      };
      if (it.mode === 'shoot') {
        this._lastShooter = id;                  // remember who struck it (the scorer, if it goes in)
        // Aim toward a post, scaled by finishing+composure. Error grows with poor
        // technique, pressure and range — and is NOT clamped to the frame, so a
        // rushed/long effort can drag wide (→ goal kick) or, off a defender, out
        // for a corner. On-target rate emerges from the attributes, not a fixed %.
        let acc = ((a.finishing || 60) + (a.composure || 60)) / 200 * this._q(id);   // ~0..1 technique
        const fin = (a.finishing || 60) / 100 * this._q(id);             // finishing alone (lifts power AND accuracy)
        const gk = this.players[id < 100 ? 100 : 0];
        const post = (gk && gk.y < 50) ? 55 : 45;
        const press = clamp(1 - nearestOppDist(true) / 8, 0, 1);         // <8u = pressured (outfielders only)
        const dist = Math.hypot(OPP_GOAL_X[id < 100 ? 'player' : 'cpu'] - p.x, 50 - p.y);
        // POWER vs PLACEMENT — does he BLAST it or PASS it into the corner? Distance
        // and pressure push toward power (hit it early and hard); a clear, close 1v1
        // toward placement (side-foot it). Plus shot-to-shot variation — no two
        // strikes are the same. (0 = placed side-foot … 1 = laces through it.)
        const power = clamp(0.42 + clamp((dist - 16) / 26, 0, 0.42) + press * 0.20
                          - (it.through ? 0.28 : 0) + (Math.random() - 0.5) * 0.30, 0, 1);
        // SPEED — explosive. A higher base, lifted by the power choice AND the
        // striker's WHIP (finishing technique + leg strength); a placed side-foot
        // is slower. So a powerful finisher rifles it; a placed ball is gentler.
        const whip = 0.84 + fin * 0.3 + (a.strength || 60) / 100 * 0.14;
        shotPow = E.shotSpeed * (0.85 + power * 0.55) * whip * (1 - press * 0.10) * (0.95 + Math.random() * 0.1);
        // ACCURACY — base from technique, worse with range/pressure. POWER costs
        // accuracy — but FINISHING buys it back: a clinical striker hits it HARD
        // and STRAIGHT (the power penalty nearly vanishes), a poor one blazes a
        // power shot over the bar while a placed effort stays truer.
        let sigma = 1.0 + (1 - acc) * 4.6 + press * 5 + clamp(dist - 6, 0, 26) * 0.26
                  + power * 5.5 * (1 - fin);
        // 1v1 — a clear sight with TIME: composed, but still finishing-driven (a
        // clinical man picks the corner, a poor one fluffs it).
        if (it.through) { acc = clamp(acc + 0.08, 0, 0.97); sigma = Math.min(sigma, 1.1 + (1 - fin) * 6); }
        let aim = post * acc + 50 * (1 - acc);
        // PENALTY — an unhurried, PLACED strike from the spot, nothing like an
        // open-play snapshot: he picks his side (it.ty) and puts it just inside
        // the post. Scatter is finishing-driven only (was the open-play model,
        // which converted ~26% of penalties; real football is ~75%).
        if (it.penalty) { aim = 50 + (it.ty < 50 ? -4 : 4); sigma = 0.5 + (1 - fin) * 3; }
        ty = clamp(aim + gauss() * sigma, 26, 74);                       // wide is allowed
      } else if (it.mode === 'clear') {
        // CLEAR — a hurried hoof, not a pass: accuracy is the LAST concern.
        // Huge scatter on both axes; it lands where it lands — touch (throw-in),
        // a contested header, or row Z. That's the point of clearing it.
        const press = clamp(1 - nearestOppDist() / 6, 0, 1);
        const sigma = 6 + press * 6;
        tx += gauss() * sigma; ty += gauss() * sigma;
      } else {
        // PASS — lateral scatter (mis-weighted/under-pressure) plus a little
        // over/under-hit along the line. Accurate passers under no pressure barely
        // deviate; a hurried hospital ball can roll into touch (→ throw-in).
        const passSkill = (a.passing || 60) * this._q(id);
        const press = clamp(1 - nearestOppDist() / 6, 0, 1);
        const dist = Math.hypot(tx - p.x, ty - p.y) || 1;
        // A BLIND ball (target outside the cone, played round the body) flies
        // with far less precision — same multiplier as the real engine.
        const sigma = ((1 - passSkill / 100) * 4.5 + press * 4.5 + clamp(dist - 15, 0, 30) * 0.14)
                    * (it.blind ? 1.7 : 1);
        const ang = Math.atan2(ty - p.y, tx - p.x);
        const perp = gauss() * sigma, along = gauss() * sigma * 0.6;
        tx += Math.cos(ang + Math.PI / 2) * perp + Math.cos(ang) * along;
        ty += Math.sin(ang + Math.PI / 2) * perp + Math.sin(ang) * along;
      }
      const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy) || 1;
      // LOFTED — a clear or a genuinely long ball goes THROUGH THE AIR: nobody
      // can play it mid-flight, it clears the midfield crowd, and it comes down
      // in the target area where the landing is contested. Ground balls keep
      // the friction model (launched so they die at the target's feet).
      const lofted = it.mode === 'clear' || it.mode === 'cross' || (it.mode === 'pass' && d > 30);
      const speed = it.mode === 'shoot' ? (shotPow || E.shotSpeed)
                  : lofted ? clamp(12 + d * 0.35, 14, 30)
                  : clamp(Math.sqrt(2 * E.ballFriction * d) + E.passExtra, 12, 34);
      b.airLeft = lofted ? d * 0.9 : 0;        // airborne distance still to cover
      b.airTotal = b.airLeft;                  // …and the full flight (renderer's arc = airLeft/airTotal)
      b._bounced = false;                      // fresh flight — reset the touchdown bounce flag
      // LOFT — how STEEP the arc is, for the rendered height. A keeper's punt is
      // hit up under the ball (a high, hanging ball — `it.loft` bumps the peak);
      // a clipped cross / clearance arcs lower. Read by game-flow's _ballFrameTick.
      b.loft = it.loft ?? (it.mode === 'clear' ? 1.15 : 1.0);
      // A genuinely AERIAL service (a cross, a hoof) is HEADED when it drops
      // into the box — flag it so the landing contest knows to climb for it
      // rather than trap it. A driven shot is not a header ball.
      b.lofted = lofted && it.mode !== 'shoot';
      b.fromCross = it.mode === 'cross';
      b.shotBy = it.mode === 'shoot' ? id : null;   // the striker the keeper is up against (see the save roll)
      b.penalty = !!it.penalty;                // the keeper has to GUESS a side (see the save roll)
      // A keeper's long ball is contested in the AIR where it drops (a midfield
      // aerial duel, not just box headers) — strikers and centre-halves climb for
      // the knock-down. Flagged so _aerialDropDuel fires outside the boxes too.
      b.aerialDuel = !!it.gkLong;
      b.x = p.x; b.y = p.y; b.vx = dx / d * speed; b.vy = dy / d * speed; b.ownerId = null;
      // A THROW-IN leaves the thrower's hands from the touchLINE, not from where
      // he stands (off the pitch): start the ball just inside so it isn't judged
      // out-of-play the instant it's released (which would loop throw-in→throw-in).
      if (it.throwIn) b.y = clamp(b.y, 1.5, 98.5);
      this.currentCarrier = null;
      this._noReclaim[id] = now + this._dur(E.reclaimMs);
      this._lastTouch = id < 100 ? 'player' : 'cpu';
      if (it.restart) this._clearDeadBall();   // the kick is away — game live again
      // Offside snapshot — flag any team-mate beyond the second-last defender
      // at the moment of THIS pass. If a flagged man then receives it, it's
      // offside (judged in the free-ball claim). Shots don't set offside —
      // and neither does a RESTART (law: no offside direct from a goal kick).
      if (!it.restart && (it.mode === 'pass' || it.mode === 'clear' || it.mode === 'cross')) {
        this._passFrom = id;                  // for the no-instant-return rule
        const team = id < 100 ? 'player' : 'cpu', lineX = this._offsideLineX(team);
        const base = id < 100 ? 0 : 100, of = this._onField(team), flagged = new Set();
        for (let i = 1; i < of.length; i++) {
          const tid = base + i; if (tid === id || !this.players[tid]) continue;
          if (this._offsidePositioned(tid, team, lineX, p.x)) flagged.add(tid);
        }
        this._offsideFlagged = flagged.size ? flagged : null;
        this._offsidePassTeam = team;
      } else {
        this._offsideFlagged = null; this._offsidePassTeam = null;
      }
      // ONE-TWO — after a short pass the passer GOES: a burst beyond the ball for
      // the return. The bounce-back rule exempts a man who has moved on AHEAD, so
      // the receiver can play him straight back in. Not just near the box —
      // give-and-go is how a side WORKS THE BALL THROUGH MIDFIELD too: it fires
      // from his own half up, when there's grass ahead to run into, and far more
      // for a creative, possession-minded team (low urge) than a direct one.
      if (it.mode === 'pass' && !it.restart) {   // a restart (kick-off etc.) is not a one-two
        const team = id < 100 ? 'player' : 'cpu', dir = id < 100 ? 1 : -1;
        const pc = this._cell(p.x, p.y, team);             // the passer's subzone
        if (id % 100 !== 0 && pc.col >= 5) {               // from the middle third up (not deep in his own half)
          const pa = this._playerFromSlot(id) || {};
          const spaceAhead = this._nearestOppDist({ x: clamp(p.x + dir * 11, 4, 96), y: p.y }, team) > 6;
          const pGo = (pc.col >= 11 ? 0.7 : 0.34)          // likelier near the box (final-third cells)
                    * (0.6 + (pa.creativity ?? 60) / 150)  // a creative passer keeps moving
                    * (1.35 - this._teamUrge(team) * 0.7); // patient side combines; direct side doesn't
          if (spaceAhead && Math.random() < clamp(pGo, 0, 0.85)) {
            (this._runThrough || (this._runThrough = {}))[id] = {
              x: clamp(p.x + dir * 14, 4, 96),
              y: clamp(p.y + (50 - p.y) * 0.3, 6, 94),
              until: now + this._dur(1800),
            };
          }
        }
      }
      // Commentary only for events worth narrating — a shot, or a genuine long
      // ball. Routine passes are visible on the pitch; narrating every one
      // floods the feed ("plays it on" spam).
      if (it.mode === 'shoot') {
        this.sim.addEvent?.(`🎯 ${this._name(id)} shoots!`, 'pass', id < 100 ? 'player' : 'cpu', 'low');
      } else if (it.mode === 'clear') {
        this.sim.addEvent?.(`🦵 ${this._name(id)} hacks it clear.`, 'pass', id < 100 ? 'player' : 'cpu', 'low');
      } else if (it.mode === 'cross') {
        this.sim.addEvent?.(`↪ ${this._name(id)} swings it into the box.`, 'pass', id < 100 ? 'player' : 'cpu', 'low');
      } else if (it.through) {
        this.sim.addEvent?.(`🪡 ${this._name(id)} threads it through!`, 'pass', id < 100 ? 'player' : 'cpu', 'low');
      } else if (d > 32) {
        this.sim.addEvent?.(`⚪ ${this._name(id)} switches it long.`, 'pass', id < 100 ? 'player' : 'cpu', 'low');
      }
      // ACTION FEED — optional hook (a no-op headless): the player and the action
      // he just took, for the test page's film strip. Restarts aren't "play".
      if (!it.restart) {
        const act = it.mode === 'shoot' ? 'shot' : it.mode === 'clear' ? 'clear'
                  : it.mode === 'cross' ? 'cross' : it.through ? 'through'
                  : d > 32 ? 'long ball' : 'pass';
        this.sim.onAction?.(id, act);
      }
    }

    _goalCheck(now) {
      const b = this.ball;
      if (b.y <= E.goalY[0] || b.y >= E.goalY[1]) return false;
      if (b.x >= 99) return this._goal('player', now);
      if (b.x <= 1)  return this._goal('cpu', now);
      return false;
    }
    _goal(team, now) {
      this.sim[team === 'player' ? 'playerScore' : 'cpuScore'] =
        (this.sim[team === 'player' ? 'playerScore' : 'cpuScore'] || 0) + 1;
      const sc = `${this.sim.playerScore || 0}-${this.sim.cpuScore || 0}`;
      this.sim.addEvent?.(`⚽ <b>GOAL!</b> (${sc})`, 'goal', team, 'high');
      try { this.sim.updateUI?.(); } catch (e) {}
      // CELEBRATION — the ball stays IN THE NET, the scorers wheel away (the
      // finisher off to a corner, team-mates mobbing him) and the conceding side
      // trudges back; only after the moment passes does the restart come. The
      // scorer is whoever struck it (else the nearest man to the goal).
      const ls = this._lastShooter;
      const scorer = (ls != null && (ls < 100) === (team === 'player') && this.players[ls])
        ? ls : this._nearestOf(team, { x: OPP_GOAL_X[team], y: 50 });
      this.ball.vx = 0; this.ball.vy = 0; this.ball.airLeft = 0;
      this.ball.x = team === 'player' ? 101 : -1;                       // nestled in the net
      this.currentCarrier = null;
      this._celebration = { team, scorer, netX: this.ball.x, netY: this.ball.y,
                            until: now + this._dur(5000) };
      return true;
    }
    // GOAL CELEBRATION phase — ball in the net, scorers running off, conceding
    // side heads-down — then the conceding team kicks off.
    _celebrationPhase(now) {
      const R = this._celebration, team = R.team, dir = ATTACK[team];
      const opp = team === 'player' ? 'cpu' : 'player';
      this.ball.x = R.netX; this.ball.y = R.netY; this.ball.vx = 0; this.ball.vy = 0; this.ball.airLeft = 0;
      this.currentCarrier = null;
      // SCORERS — the finisher wheels off toward the corner; team-mates mob him.
      const sBase = team === 'player' ? 0 : 100, sof = this._onField(team);
      const sp = this.players[R.scorer];
      const cornerX = clamp(OPP_GOAL_X[team] - dir * 16, 6, 94), cornerY = R.netY < 50 ? 14 : 86;
      for (let i = 1; i < sof.length; i++) {                            // the scoring GK stays back
        const id = sBase + i; if (!this.players[id]) continue;
        if (id === R.scorer) { this._intent[id] = { tx: cornerX, ty: cornerY, mode: 'pushUp' }; continue; }
        const off = ((i % 5) - 2) * 5;                                  // mob him, but spread a little
        this._intent[id] = { tx: clamp((sp ? sp.x : cornerX) + off, 4, 96),
                             ty: clamp((sp ? sp.y : cornerY) + off, 6, 94), mode: 'support' };
      }
      // CONCEDING side — trudge back toward shape, dejected (a slow walk).
      const oBase = opp === 'player' ? 0 : 100, oof = this._onField(opp);
      for (let i = 0; i < oof.length; i++) {
        const id = oBase + i; if (!this.players[id]) continue;
        const h = this._home(id) || this.players[id];
        this._intent[id] = { tx: clamp(h.x, 4, 96), ty: clamp(h.y, 6, 94), mode: 'hold' };
      }
      if (now >= R.until) { this._celebration = null; this._kickoff(opp); }   // restart
    }

    // AERIAL DUEL in a penalty box — returns true if it produced a header
    // (at goal, a clearance, or a cushioned control), false to fall through to
    // the normal ground claim. Whoever is FAVOURITE in the air (jump/strength/
    // determination × quality, near the drop) gets first contact; an attacker's
    // header is a goal attempt when he's close and central, otherwise a knock-
    // down he controls; a defender's header is a clearance away from danger.
    _headerContest(now) {
      const b = this.ball;
      // Which box is this? (independent of who last touched it.)
      let atkSide, dGoalX;
      if (b.x > 83 && Math.abs(b.y - 50) < 22) { atkSide = 'player'; dGoalX = 100; }
      else if (b.x < 17 && Math.abs(b.y - 50) < 22) { atkSide = 'cpu'; dGoalX = 0; }
      else return false;
      const dBase = atkSide === 'player' ? 100 : 0, aBase = atkSide === 'player' ? 0 : 100;
      const aerial = (id) => {
        const g = this._playerFromSlot(id) || {};
        return ((g.jumping ?? g.strength ?? 60) * 0.5 + (g.strength ?? 60) * 0.3
              + (g.determination ?? 60) * 0.2) * this._q(id);
      };
      // Nearest contestant from each side within heading reach of the drop.
      const REACH = 4.5;
      let atk = null, ad = REACH, def = null, dd = REACH, defGK = false;
      for (let i = 1; i < 11; i++) {
        const aid = aBase + i, ap = this.players[aid];
        if (ap && !this._isDown(aid, now) && (this._noReclaim[aid] || 0) <= now) {
          const d = Math.hypot(ap.x - b.x, ap.y - b.y); if (d < ad) { ad = d; atk = aid; }
        }
        const did = dBase + i, dp = this.players[did];
        if (dp && !this._isDown(did, now)) {
          const d = Math.hypot(dp.x - b.x, dp.y - b.y); if (d < dd) { dd = d; def = did; defGK = false; }
        }
      }
      // The keeper commands his six-yard box — he comes to PUNCH/CLAIM crosses.
      const gkId = dBase, gkp = this.players[gkId];
      if (gkp) { const d = Math.hypot(gkp.x - b.x, gkp.y - b.y); if (d < 6 && d < dd + 1) { dd = d; def = gkId; defGK = true; } }
      if (atk == null && def == null) return false;
      if (atk == null) return false;                 // only defenders near → let the ground claim gather it

      // OFFSIDE — an attacker climbing onto a ball he was offside for is flagged
      // the instant he heads it.
      if (this._offsideFlagged && this._offsideFlagged.has(atk) && this._offsidePassTeam === atkSide) {
        this._awardOffside(atk); this._offsideFlagged = null; this._offsidePassTeam = null; return true;
      }

      // THE DUEL — proximity sharpens the favourite (a man right under it climbs
      // first); a keeper coming for it is dominant inside his range.
      const aScore = aerial(atk) * (1.1 - ad / (REACH * 2)) * (0.8 + Math.random() * 0.4);
      const dScore = def == null ? 0
        : aerial(def) * (1.1 - dd / (REACH * 2)) * (defGK ? 1.35 : 1) * (0.8 + Math.random() * 0.4);
      b.lofted = false; b.fromCross = false;         // contested — no second header off the same ball
      const dir = atkSide === 'player' ? 1 : -1;

      if (dScore >= aScore) {
        // DEFENDER (or keeper) wins it.
        if (defGK) {                                  // keeper claims/punches — reuse the catch path
          b.airLeft = 0; b.vx = 0; b.vy = 0;
          return false;                               // fall through: GK is nearest, normal claim catches
        }
        const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.5;
        const spd = 14 + Math.random() * 6;            // headed away from goal, toward a flank/upfield
        b.vx = -dir * spd * (0.7 + Math.random() * 0.3);
        b.vy = (b.y < 50 ? -1 : 1) * spd * (0.4 + Math.random() * 0.5) + gauss() * 3;
        b.airLeft = 14; b.airTotal = 14; b.loft = 1.0; b.ownerId = null;
        this._lastTouch = def < 100 ? 'player' : 'cpu';
        this._noReclaim[def] = now + this._dur(500);
        this._offsideFlagged = null; this._offsidePassTeam = null;
        this.counters.headerClear = (this.counters.headerClear || 0) + 1;
        this.sim.addEvent?.(`🛡️ ${this._name(def)} heads the cross clear.`, 'pass', def < 100 ? 'player' : 'cpu', 'low');
        this.sim.onAction?.(def, 'header');
        return true;
      }

      // ATTACKER wins the header.
      const ap = this.players[atk], a = this._playerFromSlot(atk) || {};
      const distGoal = Math.hypot(dGoalX - b.x, 50 - b.y);
      const tightAngle = Math.abs(b.y - 50) > 16;
      if (distGoal > 17 || (tightAngle && distGoal > 10)) {
        // Too far / too tight to head at goal — a CUSHIONED header / knock-down
        // into space: he takes possession (the cross is "met", play continues).
        this.currentCarrier = atk; this._noReclaim = {};
        b.vx = 0; b.vy = 0; b.airLeft = 0; b.x = ap.x; b.y = ap.y;
        this.sim.onAction?.(atk, 'header');
        this._lastTouch = atk < 100 ? 'player' : 'cpu';
        (this._facing || (this._facing = {}))[atk] = dir > 0 ? 0 : Math.PI;
        this._offsideFlagged = null; this._offsidePassTeam = null;
        return true;
      }
      // HEADER AT GOAL — a first-time attempt. Power is lower than a struck
      // shot (you can't smash a header), accuracy comes from finishing +
      // composure and the awkwardness of the angle; the keeper's right there,
      // so the existing dive/save machinery decides it.
      const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.5;
      const acc = ((a.finishing || 55) + (a.composure || 55)) / 200 * this._q(atk);
      const gk2 = this.players[dBase];
      const post = (gk2 && gk2.y < 50) ? 55 : 45;
      const aimY = clamp((post * acc + 50 * (1 - acc)) + gauss() * (3 + (1 - acc) * 7 + (tightAngle ? 4 : 0)), 30, 70);
      const dgx = dGoalX - b.x, dgy = aimY - b.y, dd2 = Math.hypot(dgx, dgy) || 1;
      const power = (16 + (a.strength || 55) / 100 * 8) * (0.9 + Math.random() * 0.2);
      b.vx = dgx / dd2 * power; b.vy = dgy / dd2 * power; b.airLeft = 0; b.ownerId = null;
      this.currentCarrier = null;
      this._lastTouch = atk < 100 ? 'player' : 'cpu';
      this._noReclaim[atk] = now + this._dur(E.reclaimMs);
      this._offsideFlagged = null; this._offsidePassTeam = null;
      this.counters.header = (this.counters.header || 0) + 1;
      this.sim.addEvent?.(`🎯 ${this._name(atk)} gets his head to it!`, 'pass', atk < 100 ? 'player' : 'cpu', 'medium');
      this.sim.onAction?.(atk, 'header');
      return true;
    }

    // MIDFIELD AERIAL DUEL — a keeper's long ball coming down in open play (the
    // box drops are _headerContest). The kicking side's nearest man and the
    // opponent's nearest both climb; the duel is jumping × strength × the felt
    // weight of who's closer under it. The WINNER heads it on: an attacker FLICKS
    // it forward into space (his side keeps the loose ball), a defender HEADS it
    // back upfield (clearance). Either way it's a contested touch, not a free
    // trap — which is what "players gather to win the aerial" should produce.
    _aerialDropDuel(now) {
      const b = this.ball, ab = this._aerialBall;
      const team = ab?.team || this._lastTouch || 'player';      // the side that launched it
      const opp = team === 'player' ? 'cpu' : 'player';
      const aBase = team === 'player' ? 0 : 100, dBase = opp === 'player' ? 0 : 100;
      const dir = ATTACK[team];
      const aerial = (id) => { const g = this._playerFromSlot(id) || {};
        return ((g.jumping ?? g.strength ?? 60) * 0.5 + (g.strength ?? 60) * 0.3 + (g.determination ?? 60) * 0.2) * this._q(id); };
      const REACH = 5.5;
      let atk = null, ad = REACH, def = null, dd = REACH;
      for (let i = 1; i < 11; i++) {
        const aid = aBase + i, ap = this.players[aid];
        if (ap && !this._isDown(aid, now) && (this._noReclaim[aid] || 0) <= now) {
          const d = Math.hypot(ap.x - b.x, ap.y - b.y); if (d < ad) { ad = d; atk = aid; }
        }
        const did = dBase + i, dp = this.players[did];
        if (dp && !this._isDown(did, now) && (this._noReclaim[did] || 0) <= now) {
          const d = Math.hypot(dp.x - b.x, dp.y - b.y); if (d < dd) { dd = d; def = did; }
        }
      }
      if (atk == null && def == null) return false;              // nobody under it → ground claim
      const aScore = atk == null ? 0 : aerial(atk) * (1.1 - ad / (REACH * 2)) * (0.8 + Math.random() * 0.4);
      const dScore = def == null ? 0 : aerial(def) * (1.1 - dd / (REACH * 2)) * (0.8 + Math.random() * 0.4);
      this._aerialBall = null; b.aerialDuel = false; b.lofted = false;
      const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.5;
      if (atk != null && aScore >= dScore) {
        // ATTACKER wins — he CHESTS / heads it down and takes possession (his side
        // keeps the ball, the long ball "stuck"); a clean win occasionally flicks
        // it on instead, but mostly he settles it so play continues, not churns.
        const ap = this.players[atk];
        this.counters.aerialWon = (this.counters.aerialWon || 0) + 1;
        if (Math.random() < 0.75) {
          this.currentCarrier = atk; this._noReclaim = {};
          b.vx = 0; b.vy = 0; b.airLeft = 0; b.x = ap.x; b.y = ap.y; b.ownerId = null;
          this._lastTouch = team;
          (this._facing || (this._facing = {}))[atk] = dir > 0 ? 0 : Math.PI;
          this.sim.addEvent?.(`🎯 ${this._name(atk)} climbs and brings it down`, 'pass', team, 'low');
          this.sim.onAction?.(atk, 'header');
          return true;
        }
        const spd = 9 + Math.random() * 4;
        b.vx = dir * spd * (0.7 + Math.random() * 0.3); b.vy = gauss() * 3;
        b.airLeft = 6; b.airTotal = 6; b.loft = 1.0; b.ownerId = null; this._lastTouch = team;
        this._noReclaim[atk] = now + this._dur(450);
        this.sim.addEvent?.(`🎯 ${this._name(atk)} flicks it on`, 'pass', team, 'low');
        this.sim.onAction?.(atk, 'header');
        return true;
      }
      if (def != null) {
        // DEFENDER wins — heads it back upfield (away from his goal), a clearance.
        const spd = 13 + Math.random() * 6;
        b.vx = -dir * spd * (0.7 + Math.random() * 0.3); b.vy = gauss() * 5;
        b.airLeft = 12; b.airTotal = 12; b.loft = 1.0; b.ownerId = null; this._lastTouch = opp;
        this._noReclaim[def] = now + this._dur(450);
        this.counters.aerialWon = (this.counters.aerialWon || 0) + 1;
        this.sim.addEvent?.(`🛡️ ${this._name(def)} wins the header and clears`, 'pass', opp, 'low');
        this.sim.onAction?.(def, 'header');
        return true;
      }
      return false;
    }

    // Out of bounds → set piece (corner / goal-kick / throw-in), continuous.
    // The CALL is decided at the moment the ball crosses the line (captured below),
    // so a ball driven over the BYLINE can run into the boarding and bounce
    // (_outOfPlay) before the restart is set up — instead of teleporting straight
    // into the keeper's hands. A tame trickler over the line restarts at once.
    _oobCheck(now) {
      const b = this.ball;
      if (b.x > 1 && b.x < 99 && b.y > 1 && b.y < 99) return false;
      const oy = b.y, ox = b.x, sp = Math.hypot(b.vx, b.vy);
      const touched = this._lastTouch || 'player', other = touched === 'player' ? 'cpu' : 'player';
      const overByline = b.x >= 99 || b.x <= 1;
      let team, kind, label;
      // Over a goal line: the LAST toucher decides corner vs goal kick.
      if (b.x >= 99)      { if (touched === 'player') { team = 'cpu'; kind = 'restart'; label = 'Goal kick'; } else { team = 'player'; kind = 'corner'; label = 'Corner'; } }
      else if (b.x <= 1)  { if (touched === 'cpu')    { team = 'player'; kind = 'restart'; label = 'Goal kick'; } else { team = 'cpu'; kind = 'corner'; label = 'Corner'; } }
      else                { team = other; kind = 'restart'; label = 'Throw-in'; }

      // The actual restart setup — run now, or after the boarding bounce. Uses the
      // CAPTURED crossing position (oy/ox), so a bounce that carries the ball back
      // inside doesn't change which side / which restart it is.
      const setup = (tnow) => {
        if (label === 'Goal kick') {
          const gk = (team === 'player' ? 0 : 100), gx = team === 'player' ? 4.5 : 95.5;
          const spot = { x: gx, y: oy < 50 ? 44 : 56 };
          b.x = spot.x; b.y = spot.y; b.vx = 0; b.vy = 0; b.airLeft = 0;
          this.currentCarrier = gk; this._lastTouch = team; this._noReclaim = {};
          this._gkRestart = { team, gk, spot, mode: null, until: (tnow || 0) + this._dur(2600 + Math.random() * 1400) };
          this._offsideFlagged = null; this._offsidePassTeam = null;
          this.sim.addEvent?.(`▶ Goal kick — ${team === 'player' ? 'Home' : 'Away'}`, kind, team, 'low');
        } else if (label === 'Corner') {
          const flag = { x: team === 'player' ? 99 : 1, y: oy < 50 ? 1 : 99 };
          const taker = this._nearestOf(team, flag);
          if (taker != null && this.players[taker]) { this.players[taker].x = flag.x; this.players[taker].y = flag.y; }
          b.x = flag.x; b.y = flag.y; b.vx = 0; b.vy = 0; b.airLeft = 0;
          this.currentCarrier = taker; this._lastTouch = team; this._noReclaim = {};
          this._cornerRestart = { team, taker, flag, side: oy < 50 ? -1 : 1, until: (tnow || 0) + this._dur(3000 + Math.random() * 1600) };
          this._offsideFlagged = null; this._offsidePassTeam = null;
          this.sim.addEvent?.(`▶ Corner — ${team === 'player' ? 'Home' : 'Away'}`, kind, team, 'low');
        } else {
          // Thrower stands just OUTSIDE the touchline; the spot is pushed off-pitch.
          const spot = { x: clamp(ox, 4, 96), y: oy <= 1 ? -2 : 102 };
          const taker = this._nearestOf(team, spot);
          if (taker != null && this.players[taker]) { this.players[taker].x = spot.x; this.players[taker].y = spot.y; }
          b.x = spot.x; b.y = spot.y; b.vx = 0; b.vy = 0; b.airLeft = 0;
          this.currentCarrier = taker; this._lastTouch = team; this._noReclaim = {};
          this._throwInRestart = { team, taker, spot, side: spot.y < 50 ? -1 : 1, until: (tnow || 0) + this._dur(1400 + Math.random() * 1000) };
          this._offsideFlagged = null; this._offsidePassTeam = null;
          this.sim.addEvent?.(`▶ Throw-in — ${team === 'player' ? 'Home' : 'Away'}`, kind, team, 'low');
        }
      };

      // A ball DRIVEN over the byline hits the boarding and bounces first; a tame
      // roll-out (or any throw-in) just restarts.
      if (overByline && sp > 6) { this._outOfPlay = { setup, until: now + this._dur(850) }; return true; }
      setup(now);
      return true;
    }

    // ── odds (decision tree as parameters) ─────────────────────────────────
    _duelWin(tacklerId, carrierId, mult = 1) {
      const t = this._playerFromSlot(tacklerId) || {}, c = this._playerFromSlot(carrierId) || {};
      const tk = ((t.tackling || 55) + (t.strength || 55) + (t.anticipation || 55)) / 3 * this._q(tacklerId);
      const dr = ((c.dribbling || 55) + (c.strength || 55) + (c.composure || 55)) / 3 * this._q(carrierId);
      const p = clamp((0.5 + (tk - dr) / 200) * mult, 0.05, 0.85);
      return Math.random() < p;
    }
    // How clear is the corridor from→to of opposing bodies? `ballSpeed` (units/s)
    // sets ANTICIPATION: each opponent is judged where he WILL BE when the ball
    // reaches his stretch of the lane — a defender stepping across closes it, one
    // sprinting away opens it. A slow ball (a carry) gives them longer to arrive
    // than a zipped pass. Projection is capped so a long flight doesn't
    // extrapolate one stride into a fantasy sprint.
    _laneClear(from, to, team, ballSpeed = 22) {
      const oppBase = team === 'player' ? 100 : 0, of = this._onField(team === 'player' ? 'cpu' : 'player');
      const dx = to.x - from.x, dy = to.y - from.y, len2 = dx * dx + dy * dy || 1;
      const len = Math.sqrt(len2);
      let minPerp = 99;
      for (let i = 1; i < of.length; i++) {
        const p = this.players[oppBase + i]; if (!p) continue;
        const t0 = clamp(((p.x - from.x) * dx + (p.y - from.y) * dy) / len2, 0, 1);
        const tArrive = Math.min(t0 * len / ballSpeed, 0.9);
        const px = p.x + (p.vx || 0) * tArrive, py = p.y + (p.vy || 0) * tArrive;
        const tt = ((px - from.x) * dx + (py - from.y) * dy) / len2;
        if (tt < 0.05 || tt > 1) continue;
        const perp = Math.hypot(px - (from.x + dx * tt), py - (from.y + dy * tt));
        if (perp < minPerp) minPerp = perp;
      }
      return clamp(minPerp / 4, 0, 1);
    }

    // ── helpers ────────────────────────────────────────────────────────────
    _isDefender(id) { return ['CB', 'LB', 'RB', 'LWB', 'RWB', 'SW'].includes(this._playerFromSlot(id)?.position); }
    // The 14×9 subzone (team-relative) a pitch point sits in, and its action
    // tendencies — the single lookup for "what's typical here". col counts up the
    // pitch toward the opponent goal regardless of which way the team attacks.
    _subzone(x, y, team) {
      const { col, row } = this._cell(x, y, team);
      return ZONE_TABLE[col][row];
    }
    // The grid cell (col 0 = own goal-line … 13 = opponent's; row 0/8 =
    // touchlines, 4 = spine) for a pitch point, team-relative. `wide` = how far
    // off the central spine (0 central … 4 touchline). One place to ask "where
    // on the pitch is this?" so decision gates speak zones, not raw coordinates.
    _cell(x, y, team) {
      const advX = ATTACK[team] > 0 ? x : 100 - x;
      const col = clamp(Math.floor(advX / 100 * ZCOLS), 0, ZCOLS - 1);
      const row = clamp(Math.floor(y / 100 * ZROWS), 0, ZROWS - 1);
      return { col, row, wide: Math.abs(row - (ZROWS - 1) / 2) };
    }
    // Build the full pitch zone grid (per team) — EVERY zone gets a value, once
    // per deliberation. Cells are world (x, y); value folds in the team's
    // mentality-shaped _zoneValue plus how open the cell is (nearest opponent).
    // Off-ball players then pick the best reachable cell from this grid.
    _buildZoneGrids() {
      const B = 12, L = 7;                  // 12 bands × 7 lanes = 84 zones
      this._zoneGrids = {};
      for (const team of ['player', 'cpu']) {
        const dir = ATTACK[team], urge = this._teamUrge(team), tac = this._teamTac(team);
        const ballAdv = dir > 0 ? this.ball.x : 100 - this.ball.x;
        const cells = [];
        for (let b = 0; b < B; b++) {
          for (let l = 0; l < L; l++) {
            const x = (b + 0.5) / B * 100, y = (l + 0.5) / L * 100;
            const adv = dir > 0 ? x : 100 - x;
            const open = Math.min(1, this._nearestOppDist({ x, y }, team) / 12);
            cells.push({ x, y, v: this._zoneValue(adv, y, urge, ballAdv, tac) + open * 0.4 });
          }
        }
        this._zoneGrids[team] = cells;
      }
    }
    // VALUE of a team holding a body in zone (adv, y) — adv is team-relative
    // advancement (0 own goal → 100 opp goal). Shaped by the team's TACTICS:
    //   mentality (urge) → block-centre height + width emphasis
    //   passing          → SHORT clusters bodies near the ball (build-up
    //                      support, less far-forward); DIRECT loads the advanced
    //                      zones (targets for the long ball, less clustering)
    //   counterAttack    → extra value on advanced zones (break forward)
    // Plus a pull toward the ball's height so the unit shifts with play.
    _zoneValue(adv, y, urge, ballAdv, tac) {
      const passing = tac?.passing || 'mixed';
      const fwdMul = (passing === 'direct' ? 1.4 : passing === 'short' ? 0.7 : 1.0)
                   + (tac?.counterAttack === 'yes' ? 0.2 : 0);
      const ballMul = passing === 'short' ? 1.7 : passing === 'direct' ? 0.5 : 1.0;
      const fwd = adv / 100, wide = Math.abs(y - 50) / 50;
      const center = 24 + urge * 44;                                  // block height: def ~28 … gung ~67
      // Asymmetric: the block stays compact BEHIND the centre (rear shape), but
      // a player AHEAD of it isn't pulled back hard — he's the outlet, free to
      // stay high. Without this the centre-pull drowns out forward/passing.
      const height = adv >= center
        ? 1 - Math.min(1, (adv - center) / 72)
        : 1 - Math.min(1, (center - adv) / 36);
      const forward = fwd * (0.35 + urge * 0.9) * fwdMul;
      const width = urge > 0.5
        ? (urge - 0.5) * 2 * wide * fwd * 0.6                          // attack: wide + advanced (overlaps)
        : (0.5 - urge) * 2 * (1 - wide) * 0.3;                         // defend: central compactness
      const ballPull = ballAdv != null ? (1 - Math.min(1, Math.abs(adv - ballAdv) / 45)) * 0.3 * ballMul : 0;
      return height * 0.6 + forward * 1.1 + width + ballPull;
    }
    _teamTac(team) { return (team === 'player' ? this.sim.tactics : this.sim.cpuTactics) || {}; }
    _mentality(team) { return MENTALITY[this._teamTac(team).mentality] || MENTALITY.normal; }
    // Live attacking intent = mentality baseline, raised transiently when the
    // side has just won the ball with space ahead (a counter — bigger/longer if
    // counterAttack:yes), and shifted by the scoreline (chase when behind/late,
    // sit on a lead). Cached per deliberation by _computeUrges; static fallback.
    _teamUrge(team) { return (this._urge && this._urge[team] != null) ? this._urge[team] : this._mentality(team).urge; }
    _computeUrges(now) {
      this._updatePhases(now);
      this._urge = {};
      for (const team of ['player', 'cpu']) {
        const base = this._mentality(team).urge, ph = this._phase[team];
        // An OFFENSIVE spell lifts urge to a committed push (a counter lifts
        // more); DEFENSIVE phase sits at the mentality baseline (still nudges up
        // slowly — sitting in your own half draws boos). Scoreline on top.
        let urge = base;
        if (ph && ph.mode === 'offensive') urge = clamp(base + (ph.counter ? 0.45 : 0.34), base, 0.92);
        const gf = (team === 'player' ? this.sim.playerScore : this.sim.cpuScore) || 0;
        const ga = (team === 'player' ? this.sim.cpuScore : this.sim.playerScore) || 0;
        const lead = clamp(gf - ga, -3, 3);
        const prog = clamp((this.matchTime || 0) / (90 * 60 * 1000), 0, 1);
        this._urge[team] = clamp(urge - lead * 0.10 * (0.3 + prog), 0.05, 1);
      }
    }

    // Per-team intent phase machine: defensive ⇄ offensive.
    //  • Win the ball with space → INSTANT offensive burst (the counter — the
    //    reflex break, scaled by the counterAttack tactic).
    //  • Lose the ball → back to defensive.
    //  • A phase runs for its (jittered) duration, then transitions: an
    //    offensive spell that simply expires recoils to defensive (the carrier
    //    then recycles, because urge drops); a defensive phase that expires
    //    ROLLS to commit a spell — chance = ATTACK_CAP(mentality) × how strong
    //    it reckons it is vs the opponent.
    _updatePhases(now) {
      this._phase = this._phase || {};
      for (const team of ['player', 'cpu']) {
        const ph = this._phase[team] || (this._phase[team] = { mode: 'defensive', until: now + 3000, counter: false });
        const inPoss = this._possTeam === team;
        const wonAt = this._wonAt && this._wonAt[team];
        // Counter: just won it with space → break now (window × counterAttack).
        if (ph.mode !== 'offensive' && inPoss && wonAt && (now - wonAt) < 400 && this._counterSpace(team) > 0.5) {
          const mul = this._teamTac(team).counterAttack === 'yes' ? 1 : 0.55;
          ph.mode = 'offensive'; ph.counter = true; ph.until = now + this._durMs(team, 'counter') * mul;
          continue;
        }
        // Lose possession ends an attacking spell.
        if (ph.mode === 'offensive' && this._possTeam && this._possTeam !== team) {
          ph.mode = 'defensive'; ph.counter = false; ph.until = now + this._durMs(team, 'def');
          continue;
        }
        if (now < ph.until) continue;                         // current phase still running
        if (ph.mode === 'offensive') {                        // spell expired → recoil (recycle)
          ph.mode = 'defensive'; ph.counter = false; ph.until = now + this._durMs(team, 'def');
        } else {                                              // defensive expired → roll to commit
          const cap = this._mentCap(team);
          const p = Math.min(cap, cap * this._perceivedStrength(team));
          if (Math.random() < p) { ph.mode = 'offensive'; ph.counter = false; ph.until = now + this._durMs(team, 'off'); }
          else ph.until = now + this._durMs(team, 'def');     // stay defensive, roll again later
        }
      }
    }
    _mentCap(team) { return ATTACK_CAP[this._teamTac(team).mentality] ?? 0.55; }
    // ponytail: identity since match speed became playback-only; inline the ~40 callers if it ever gets in the way.
    _dur(ms) { return ms; }
    _durMs(team, type) {
      const row = INTENT_MS[this._teamTac(team).mentality] || INTENT_MS.normal;
      const [lo, hi] = row[type] || [3000, 5000];
      return this._dur(lo + Math.random() * (hi - lo));
    }
    // How strong the side reckons it is vs the opponent (squad ratings) →
    // 0.25 (much weaker, rarely commits) .. 1 (much stronger, near the cap).
    _perceivedStrength(team) {
      const ours = this._squadRating(team), theirs = this._squadRating(team === 'player' ? 'cpu' : 'player');
      return clamp(0.5 + (ours / (theirs || ours || 1) - 1) * 2.2, 0.25, 1);
    }
    _squadRating(team) {
      const of = this._onField(team); let s = 0, n = 0;
      for (let i = 1; i < of.length; i++) { const o = of[i]; if (o) { s += o.overall || 65; n++; } }
      return n ? s / n : 65;
    }
    // Room to break into = how few opponents are ahead of the ball toward goal.
    _counterSpace(team) {
      const dir = ATTACK[team], oppBase = team === 'player' ? 100 : 0;
      const of = this._onField(team === 'player' ? 'cpu' : 'player'), bx = this.ball.x;
      let ahead = 0;
      for (let i = 1; i < of.length; i++) { const p = this.players[oppBase + i]; if (!p) continue; if ((dir > 0 ? p.x - bx : bx - p.x) > 0) ahead++; }
      return clamp(1 - ahead / 5, 0.25, 1);
    }
    _ins(id) { return this._playerFromSlot(id)?.instructions || {}; }
    _isDown(id, now) { return (this.recoveryGraceUntil[id] || 0) > now; }

    // PER-PLAYER QUALITY MULTIPLIER on executed technique — the live form of
    // the man, applied to effective attributes at the point of contact:
    //   fatigue   a drained player's touch/strike/challenge get sloppy, not
    //             just his legs slow (ZoneStrength.fatigueMult curve)
    //   morale    PES-style match-day lift/dip (ZoneStrength.moraleMult)
    //   role-fit  out of position = the role's attributes penalised
    //             (Team.formationRoleOverall via ZoneStrength.roleOverall)
    // Cached ~2s per player — it's read in hot per-frame paths.
    _q(id) {
      const now = this.matchTime || 0;
      this._qCache = this._qCache || {};
      const hit = this._qCache[id];
      if (hit && now - hit.t < 120000) return hit.v;            // ~2 real-sec of game clock
      const pl = this._playerFromSlot(id);
      let m = 1;
      if (pl) {
        // Role-fit only bites OUT of position: in his natural role the ratio is 1 by
        // definition (any drift there is just a stored overall that disagrees with
        // the recomputed one — noise, not football).
        const fit = pl.naturalPosition && pl.naturalPosition === pl.position ? 1
                  : clamp(ZS.roleOverall(pl) / Math.max(pl.overall || 50, 1), 0.7, 1.05);
        m = ZS.perPlayerMult(pl) * fit;
      }
      const v = clamp(m, 0.6, 1.15);
      this._qCache[id] = { t: now, v };
      return v;
    }

    // The offside line for `attackTeam` = x of the SECOND-last opponent (the GK
    // is usually the last). Player attacks x→100 (line = 2nd-highest opp x);
    // cpu attacks x→0 (line = 2nd-lowest).
    _offsideLineX(attackTeam) {
      const defTeam = attackTeam === 'player' ? 'cpu' : 'player';
      const base = defTeam === 'player' ? 0 : 100, of = this._onField(defTeam), xs = [];
      for (let i = 0; i < of.length; i++) { const p = this.players[base + i]; if (p) xs.push(p.x); }
      if (xs.length < 2) return attackTeam === 'player' ? 100 : 0;
      xs.sort((a, b) => attackTeam === 'player' ? b - a : a - b);
      return xs[1];
    }
    // Beyond the line AND ahead of the ball AND in the opponent half (with a
    // small margin so a level player is onside — benefit of the doubt).
    _offsidePositioned(id, attackTeam, lineX, ballX) {
      const px = this.players[id]?.x; if (px == null) return false;
      return attackTeam === 'player'
        ? (px > lineX + 0.4 && px > ballX && px > 50)
        : (px < lineX - 0.4 && px < ballX && px < 50);
    }
    _awardOffside(offsideId) {
      const offTeam = offsideId < 100 ? 'player' : 'cpu', defTeam = offTeam === 'player' ? 'cpu' : 'player';
      const op = this.players[offsideId];
      const spot = { x: clamp(op?.x ?? 50, 4, 96), y: clamp(op?.y ?? 50, 6, 94) };
      const now = this._vnow;
      this.sim.addEvent?.(`🚩 Offside against ${this._name(offsideId)}`, 'offside', offTeam, 'medium');
      // An indirect free kick to the defending side — the same play-out as a
      // deep free kick: the offside side drops back onside, the defenders show
      // short, and the nearest man knocks it out (forced build-mode).
      this._setupFreeKick(defTeam, spot, now, 'build');
    }
    // How long a duel loser stays down — quicker for balanced, determined
    // players, slower for clumsy ones. ~0.65×..1.4× of graceMs, ±10% noise, so
    // no two players (and no two falls) recover in the same time.
    _recoverMs(id) {
      const a = this._playerFromSlot(id) || {};
      const bal = clamp(a.balance ?? 60, 20, 99), det = clamp(a.determination ?? 60, 20, 99);
      const skill = (bal * 0.7 + det * 0.3 - 20) / 79;            // 0..1
      const f = clamp(1.4 - skill * 0.75, 0.65, 1.4) * (0.9 + Math.random() * 0.2);
      return this._dur(E.graceMs * f);
    }
    // Top speed (units/s), scaled down by fatigue: fresh = full, drained ≈ 0.65×.
    // The pace map is WIDE on purpose — a slow CB (pace 45) tops ~5.8 while an
    // elite flyer (95) tops ~9.1, a visible 1.6× gap on the pitch.
    _topSpeed(pace, cond) {
      const base = 4.2 + (clamp(pace, 20, 100) - 20) / 80 * 5.2;
      return base * (0.65 + 0.35 * clamp(cond ?? 100, 0, 100) / 100);
    }
    _onField(team) { return (team === 'player' ? this.sim.playerTeam : this.sim.cpuTeam)?.onField || []; }
    _playerFromSlot(id) { const of = this._onField(id < 100 ? 'player' : 'cpu'); return of[id < 100 ? id : id - 100]; }
    _getPos(id) { const p = this.players[id]; return p ? { x: p.x, y: p.y } : null; }
    _name(id) { return `<b class="ev-name">${this._playerFromSlot(id)?.name || 'Player'}</b>`; }
    _home(id) { const h = this.sim.matchFlow?._home?.get(id); return h ? { x: h.x, y: h.y } : this._getPos(id); }
    _nearestOppDist(spot, team) {
      const oppBase = team === 'player' ? 100 : 0, of = this._onField(team === 'player' ? 'cpu' : 'player');
      let best = 99;
      for (let i = 1; i < of.length; i++) { const p = this.players[oppBase + i]; if (!p) continue; best = Math.min(best, Math.hypot(p.x - spot.x, p.y - spot.y)); }
      return best;
    }
    _nearestOf(team, spot) {
      const base = team === 'player' ? 0 : 100, of = this._onField(team);
      let bi = -1, bd = Infinity;
      for (let i = 0; i < of.length; i++) { const p = this.players[base + i]; if (!p) continue; const d = Math.hypot(p.x - spot.x, p.y - spot.y); if (d < bd) { bd = d; bi = base + i; } }
      return bi < 0 ? null : bi;
    }

    // ── test-harness / panel compatibility ─────────────────────────────────
    holdPlayer(id, on = true) { if (on) this._hold[id] = true; else delete this._hold[id]; }
    freezeTeam(team, on = true) { const b = team === 'player' ? 0 : 100; for (let i = 0; i < 11; i++) this.holdPlayer(b + i, on); }
    placePlayer(id, x, y) { const p = this.players[id] || (this.players[id] = { id, x, y, from: null, to: null, seq: 0 }); p.x = x; p.y = y; p.from = null; p.to = null; }
    runPlayerTo(id, x, y) { if (x == null) delete this._goTo[id]; else this._goTo[id] = { x, y }; }
    decideV5(id) { return this._lastDecision[id] || null; }
    getSummary() { return { score: `${this.sim.playerScore || 0}-${this.sim.cpuScore || 0}`, carrier: this.currentCarrier }; }
  }

  ContinuousEngine.setRandom = fn => { RNG = fn || null; };
  if (typeof window !== 'undefined') window.ContinuousEngine = ContinuousEngine;
  if (typeof module !== 'undefined' && module.exports) module.exports = ContinuousEngine;
})();
