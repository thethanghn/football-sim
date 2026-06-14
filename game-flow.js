// ─── Pitch zone helpers ─────────────────────────────────────────────
// Side-aware geometry on the 0..100 pitch grid. `side` is the team's
// perspective ('player' attacks toward x=100, 'cpu' attacks toward
// x=0). All "own"-anchored queries flip cleanly so no caller has to
// remember whether their own half is x<50 or x>50.
//
//   Pitch.fromOwnGoal(side, d)    — x at distance d (in pitch units)
//                                   from own goal toward halfway.
//                                   d=0 is on the goal line, d=50 is
//                                   the halfway line, d=100 is the
//                                   opp goal line.
//   Pitch.intoOwnHalf(side, d)    — x at distance d INTO own half
//                                   from the halfway line. d=0 is
//                                   halfway, d=50 is on own goal.
//   Pitch.attackDir(side)         — +1 (player) / -1 (cpu).
//   Pitch.isOwnHalf(x, side)      — boolean.
//   Pitch.isOnFlank(y)            — symmetric, no side.
//   Pitch.isInOwnPenaltyArea      — boolean.
const Pitch = {
    HALFWAY: 50,
    PEN_AREA_DEPTH: 17,
    PEN_AREA_Y_MIN: 28,
    PEN_AREA_Y_MAX: 72,
    SIX_YARD_DEPTH: 5.5,
    FLANK_Y_TOP: 25,
    FLANK_Y_BOTTOM: 75,

    attackDir(side) { return side === 'player' ? 1 : -1; },
    ownGoalX(side)  { return side === 'player' ? 0 : 100; },
    oppGoalX(side)  { return side === 'player' ? 100 : 0; },

    fromOwnGoal(side, d) {
        return this.ownGoalX(side) + this.attackDir(side) * d;
    },
    intoOwnHalf(side, d) {
        return this.HALFWAY - this.attackDir(side) * d;
    },

    isOwnHalf(x, side) {
        return side === 'player' ? x < this.HALFWAY : x > this.HALFWAY;
    },
    isOppHalf(x, side)  { return !this.isOwnHalf(x, side); },
    isOwnThird(x, side) {
        return side === 'player'
            ? x < this.HALFWAY - this.PEN_AREA_DEPTH
            : x > this.HALFWAY + this.PEN_AREA_DEPTH;
    },
    isAttackingThird(x, side) {
        return side === 'player'
            ? x > this.HALFWAY + this.PEN_AREA_DEPTH
            : x < this.HALFWAY - this.PEN_AREA_DEPTH;
    },

    isOnFlank(y) {
        return y < this.FLANK_Y_TOP || y > this.FLANK_Y_BOTTOM;
    },
    isInOwnPenaltyArea(x, y, side) {
        if (y < this.PEN_AREA_Y_MIN || y > this.PEN_AREA_Y_MAX) return false;
        return Math.abs(x - this.ownGoalX(side)) <= this.PEN_AREA_DEPTH;
    },
    isInOppPenaltyArea(x, y, side) {
        if (y < this.PEN_AREA_Y_MIN || y > this.PEN_AREA_Y_MAX) return false;
        return Math.abs(x - this.oppGoalX(side)) <= this.PEN_AREA_DEPTH;
    },
};
if (typeof window !== 'undefined') window.Pitch = Pitch;

class MatchFlow {
    // ── Formation-aware corner-kick shapes ──────────────────────
    // Per-formation attacker target positions for a corner-kick.
    // Stored in canonical orientation: player team attacking RIGHT
    // (high x toward opp goal) and corner from the TOP flag (y < 50).
    // _evCorner mirrors x for CPU side and mirrors y for bottom-flag
    // corners. Each entry names six logical slots filled by role:
    //   near    — aerial threat at near post (highest heading wins)
    //   far     — aerial threat at far post
    //   spot    — third aerial / short-corner receiver
    //   edge    — best finisher at edge of D for laybacks / shots
    //   outlet  — fastest player held back for counter cover
    //   fillers — 1-3 extra spots clogging the pull-back zone
    //   defenderStyle — 'man' (tight man-mark) or 'zonal' (zones)
    static CORNER_SHAPES = {
        // 4-4-2 — aerial heavy, classic man-mark. CB pair + 2 STs.
        '442': {
            near:    { x: 86, y: 38 },
            far:     { x: 86, y: 62 },
            spot:    { x: 81, y: 50 },
            edge:    { x: 75, y: 50 },
            outlet:  { x: 60, y: 50 },
            fillers: [
                { x: 78, y: 65 },
                { x: 82, y: 55 },
                { x: 82, y: 45 },
            ],
            defenderStyle: 'man',
        },
        // 4-3-3 — pacy wide forwards. Far-post LW/RW hugs touchline,
        // outlet stays higher (over-the-top counter threat). Zonal.
        '433': {
            near:    { x: 86, y: 38 },
            far:     { x: 88, y: 64 },
            spot:    { x: 81, y: 50 },
            edge:    { x: 73, y: 50 },
            outlet:  { x: 65, y: 50 },
            fillers: [
                { x: 78, y: 30 },
                { x: 78, y: 70 },
                { x: 82, y: 55 },
            ],
            defenderStyle: 'zonal',
        },
        // 4-5-1 — cautious. Single ST aerial, midfield-heavy shape.
        '451': {
            near:    { x: 85, y: 40 },
            far:     { x: 85, y: 60 },
            spot:    { x: 81, y: 50 },
            edge:    { x: 73, y: 50 },
            outlet:  { x: 55, y: 50 },
            fillers: [
                { x: 79, y: 65 },
                { x: 82, y: 45 },
                { x: 79, y: 35 },
            ],
            defenderStyle: 'man',
        },
        // 5-3-2 — wing-backs join (filler #1/#2 wide), CDM at edge.
        '532': {
            near:    { x: 86, y: 38 },
            far:     { x: 86, y: 62 },
            spot:    { x: 81, y: 50 },
            edge:    { x: 75, y: 50 },
            outlet:  { x: 50, y: 50 },
            fillers: [
                { x: 78, y: 30 },
                { x: 78, y: 70 },
                { x: 82, y: 50 },
            ],
            defenderStyle: 'man',
        },
        // 5-4-1 — single ST, very defensive shape, outlet deep.
        '541': {
            near:    { x: 85, y: 42 },
            far:     { x: 85, y: 58 },
            spot:    { x: 80, y: 50 },
            edge:    { x: 70, y: 50 },
            outlet:  { x: 45, y: 50 },
            fillers: [
                { x: 78, y: 55 },
                { x: 78, y: 45 },
                { x: 82, y: 50 },
            ],
            defenderStyle: 'man',
        },
        // 3-5-2 — wing-backs raid the box on wide fillers.
        '352': {
            near:    { x: 86, y: 38 },
            far:     { x: 86, y: 62 },
            spot:    { x: 81, y: 50 },
            edge:    { x: 75, y: 50 },
            outlet:  { x: 58, y: 50 },
            fillers: [
                { x: 78, y: 30 },
                { x: 78, y: 70 },
                { x: 82, y: 55 },
            ],
            defenderStyle: 'zonal',
        },
        // 3-4-3 — full attacking commitment. 3 fwd + CM, wide raids.
        '343': {
            near:    { x: 86, y: 36 },
            far:     { x: 88, y: 64 },
            spot:    { x: 81, y: 50 },
            edge:    { x: 74, y: 50 },
            outlet:  { x: 65, y: 50 },
            fillers: [
                { x: 78, y: 30 },
                { x: 78, y: 70 },
                { x: 82, y: 50 },
            ],
            defenderStyle: 'zonal',
        },
    };

    // ── Section- + formation-aware throw-in shapes ──────────────
    // Indexed by the attacking team's PITCH SECTION (own third =
    // back near their own goal, middle third, attacking third = near
    // the opponent's goal) and their FORMATION. Canonical orientation:
    // player team attacking RIGHT (high x), throw on TOP touchline
    // (y < 50). _evThrowin mirrors x for cpu side, y for bottom
    // touchline.
    //
    // Each entry has:
    //   delivery   — 'short' (closest receiver) or 'long' (aerial throw)
    //   receivers  — 2-3 target positions for teammates fanning out
    //   opponents  — 2-3 press positions for the defending team
    //
    // Formation flavour:
    //   Direct (4-4-2 / 4-5-1 / 5-3-2 / 5-4-1) in the attacking
    //   third favours a LONG throw into the box.
    //   Possession (4-3-3 / 3-5-2 / 3-4-3) prefers SHORT throws to
    //   keep the ball at the feet of a free midfielder.
    static THROWIN_SHAPES = {
        // ── Own third ── thrower deep, options are safe/back ────
        own_third: {
            '442': {
                delivery: 'short',
                receivers: [
                    { x: 18, y: 12 },  // FB takes the short, near touchline
                    { x: 12, y: 22 },  // CB drops in for a back-option
                    { x: 28, y: 18 },  // wide MF higher
                ],
                opponents: [
                    { x: 22, y: 14 },  // press the FB receiver
                    { x: 16, y: 24 },  // press the CB receiver
                    { x: 30, y: 18 },  // press the MF
                ],
            },
            '433': {
                delivery: 'short',
                receivers: [
                    { x: 16, y: 12 },  // FB short
                    { x: 12, y: 22 },  // CB
                    { x: 25, y: 26 },  // CDM drops
                ],
                opponents: [
                    { x: 20, y: 14 },
                    { x: 16, y: 24 },
                    { x: 28, y: 26 },
                ],
            },
            '451': {
                delivery: 'short',
                receivers: [
                    { x: 18, y: 12 },
                    { x: 12, y: 22 },
                    { x: 30, y: 20 },
                ],
                opponents: [
                    { x: 22, y: 14 },
                    { x: 16, y: 24 },
                    { x: 32, y: 22 },
                ],
            },
            '532': {
                delivery: 'short',
                receivers: [
                    { x: 18, y: 14 },  // wing-back
                    { x: 10, y: 24 },  // CB drops
                    { x: 26, y: 22 },  // CM drops
                ],
                opponents: [
                    { x: 22, y: 16 },
                    { x: 14, y: 26 },
                    { x: 28, y: 22 },
                ],
            },
            '541': { /* same as 532 — defensive shape */
                delivery: 'short',
                receivers: [
                    { x: 18, y: 14 }, { x: 10, y: 24 }, { x: 26, y: 22 },
                ],
                opponents: [
                    { x: 22, y: 16 }, { x: 14, y: 26 }, { x: 28, y: 22 },
                ],
            },
            '352': {
                delivery: 'short',
                receivers: [
                    { x: 22, y: 12 },  // wing-back wide
                    { x: 18, y: 22 },  // CM drops
                    { x: 30, y: 26 },
                ],
                opponents: [
                    { x: 24, y: 14 }, { x: 20, y: 24 }, { x: 32, y: 26 },
                ],
            },
            '343': {
                delivery: 'short',
                receivers: [
                    { x: 22, y: 12 }, { x: 28, y: 22 }, { x: 16, y: 22 },
                ],
                opponents: [
                    { x: 24, y: 14 }, { x: 30, y: 22 }, { x: 18, y: 24 },
                ],
            },
        },
        // ── Middle third ── balanced short throws ──────────────
        middle_third: {
            '442': {
                delivery: 'short',
                receivers: [
                    { x: 45, y: 14 },  // wide MF
                    { x: 50, y: 30 },  // CM cuts inside
                    { x: 38, y: 10 },  // FB overlap
                ],
                opponents: [
                    { x: 48, y: 14 },
                    { x: 52, y: 32 },
                    { x: 42, y: 12 },
                ],
            },
            '433': {
                delivery: 'short',
                receivers: [
                    { x: 50, y: 14 },  // wide forward drops
                    { x: 48, y: 28 },  // CDM available
                    { x: 42, y: 18 },  // FB short
                ],
                opponents: [
                    { x: 52, y: 16 }, { x: 50, y: 30 }, { x: 44, y: 20 },
                ],
            },
            '451': {
                delivery: 'short',
                receivers: [
                    { x: 45, y: 14 }, { x: 50, y: 30 }, { x: 38, y: 22 },
                ],
                opponents: [
                    { x: 48, y: 16 }, { x: 52, y: 32 }, { x: 40, y: 24 },
                ],
            },
            '532': {
                delivery: 'short',
                receivers: [
                    { x: 48, y: 14 }, { x: 45, y: 28 }, { x: 38, y: 22 },
                ],
                opponents: [
                    { x: 50, y: 16 }, { x: 47, y: 30 }, { x: 40, y: 24 },
                ],
            },
            '541': {
                delivery: 'short',
                receivers: [
                    { x: 45, y: 14 }, { x: 42, y: 28 }, { x: 35, y: 22 },
                ],
                opponents: [
                    { x: 48, y: 16 }, { x: 44, y: 30 }, { x: 38, y: 24 },
                ],
            },
            '352': {
                delivery: 'short',
                receivers: [
                    { x: 50, y: 12 }, { x: 50, y: 28 }, { x: 42, y: 22 },
                ],
                opponents: [
                    { x: 52, y: 14 }, { x: 52, y: 30 }, { x: 44, y: 24 },
                ],
            },
            '343': {
                delivery: 'short',
                receivers: [
                    { x: 55, y: 12 },  // wing-back high
                    { x: 50, y: 28 },
                    { x: 45, y: 18 },
                ],
                opponents: [
                    { x: 57, y: 14 }, { x: 52, y: 30 }, { x: 47, y: 20 },
                ],
            },
        },
        // ── Attacking third ── direct = long throw / possession = short ──
        attacking_third: {
            '442': {
                delivery: 'long',
                receivers: [
                    { x: 87, y: 50 },  // ST at penalty spot
                    { x: 85, y: 38 },  // ST near post
                    { x: 75, y: 22 },  // CM for the second ball
                ],
                opponents: [
                    { x: 88, y: 50 },  // CB on ST
                    { x: 86, y: 38 },
                    { x: 76, y: 22 },
                ],
            },
            '433': {
                delivery: 'short',
                receivers: [
                    { x: 80, y: 12 },  // wide forward takes the short
                    { x: 72, y: 22 },  // CAM drops
                    { x: 82, y: 30 },  // ST drops to receive
                ],
                opponents: [
                    { x: 82, y: 14 }, { x: 74, y: 24 }, { x: 80, y: 30 },
                ],
            },
            '451': {
                delivery: 'long',
                receivers: [
                    { x: 86, y: 50 },  // single ST in middle
                    { x: 78, y: 30 },  // CM for second ball
                    { x: 75, y: 20 },  // wide MF
                ],
                opponents: [
                    { x: 87, y: 50 }, { x: 80, y: 30 }, { x: 76, y: 20 },
                ],
            },
            '532': {
                delivery: 'long',
                receivers: [
                    { x: 87, y: 50 }, { x: 85, y: 38 }, { x: 75, y: 24 },
                ],
                opponents: [
                    { x: 88, y: 50 }, { x: 86, y: 38 }, { x: 77, y: 24 },
                ],
            },
            '541': {
                delivery: 'long',
                receivers: [
                    { x: 86, y: 50 }, { x: 78, y: 30 }, { x: 72, y: 22 },
                ],
                opponents: [
                    { x: 87, y: 50 }, { x: 80, y: 30 }, { x: 74, y: 22 },
                ],
            },
            '352': {
                delivery: 'short',
                receivers: [
                    { x: 78, y: 12 },  // wing-back high
                    { x: 75, y: 28 },
                    { x: 70, y: 22 },
                ],
                opponents: [
                    { x: 80, y: 14 }, { x: 76, y: 30 }, { x: 72, y: 24 },
                ],
            },
            '343': {
                delivery: 'short',
                receivers: [
                    { x: 80, y: 12 }, { x: 75, y: 22 }, { x: 82, y: 30 },
                ],
                opponents: [
                    { x: 82, y: 14 }, { x: 77, y: 24 }, { x: 80, y: 30 },
                ],
            },
        },
    };

    constructor(pitchRenderer, animEngine) {
        this.pitch  = pitchRenderer;
        this.anim   = animEngine;

        // Animation speed multiplier — kept in lockstep with the simulator's
        // matchSpeed ('fast'→1, 'normal'→2, 'slow'→3) so every ball/player
        // animation duration scales with the event-tick cadence. Without
        // this, animations finished in a fraction of a tick at slow speed.
        this._speedMult = 1;

        this._idle       = null;
        this._gkTimer    = null;
        this._ballCancel = null;

        this._home = new Map();
        this._push = { player: 0, cpu: 0 };
        this._ballOwner = null;

        // Per-id player info (position, instructions) — set by the simulator after init().
        // Used by the agent off-ball step to apply individual instructions.
        this._playerInfo = {};

        // When true, the kickoff is being set up / hasn't been taken yet.
        // Drift / winger / GK ticks are suspended; the simulator also skips events.

        // Attacker movement mode per team.
        // 'hold' → FWDs hover just behind the defensive line (onside).
        // 'run'  → FWDs are making a timed run past the line (off the ball or through ball).

        // Scripted scenarios (test-match.html) add IDs here so their explicit
        // _move calls aren't fought by autonomous movement. Empty by default.
        this._scriptedIds = new Set();

        // Per-player in-flight drift target — { x, y, eta }. Used by
        // _moveAtPaceV4 for target stickiness: if the next drift tick
        // picks a target close to where the player is already running,
        // keep the run rather than restarting the animation. Without
        // this every tick yanks the player onto a slightly new heading
        // and they appear to "fly around" instead of just running.
        this._activeTarget = {};

        // Per-player record of the last pass they received — { fromX,
        // fromY, ts (ms wall-clock) }. Read by the facingGoal() heuristic
        // (Option 3 — velocity + intent hybrid) to decide whether the
        // receiver is facing the opponent goal or their own. Set in
        // _evPass when a receiver is resolved.
        this._lastReceivedFrom = {};

        // Per-team tactics in CLUBHOUSE-STRING form (the test-page panels and
        // the real game's Tactic view write these). _tacticEffects() converts
        // them to the numeric modifiers the intent model consumes.
        const _defTac = () => ({
            mentality: 'normal', closingDown: 'standard', tackling: 'normal',
            passing: 'mixed', marking: 'zonal', timeWasting: 'mixed', counterAttack: 'no',
        });
        this._teamTactics = { player: _defTac(), cpu: _defTac() };

        // ── Agent engine (V6) state ────────────────────────────────────
        // _agentDNA: per-id movement profile derived from attributes+role
        //   in setPlayerInfo(). _agentLast: last chosen intent per id (for
        //   hysteresis). The turnover fields drive the transition window.
        this._agentDNA           = {};
        this._agentLast          = {};
        this._agentIntent        = {};    // id → { action, category, until } committed intent
        this._forceReroll        = false; // set on events → re-roll intents this sweep
        this._teamAttackUrge     = {};    // team → 0..1 situational attack lean (for analysis)
        this._agentLastOwnerTeam = null;
        this._agentTurnoverMs    = 0;
        this._agentWonTeam       = null;
        // _agentStun: id → wall-clock ms until the player recovers from a
        // dispossession. While stunned he is OUT OF ACTION — skipped in the
        // off-ball sweep, so he can't instantly chase/press the player who
        // just beat him. Stamped via _stunPlayer (called from the walker's
        // markRecoveryGrace at every turnover).
        this._agentStun          = {};
    }

    // ─── Pitch + speed reference values ────────────────────────────────
    // The speed mapping below is grounded in real measurements so any
    // tuning stays principled rather than hand-picked.
    //
    //   Pitch:      FIFA / UEFA Champions League spec — 105 m × 68 m.
    //               Our coord system is 100 × 100 pitch units, so
    //                 1 X-unit ≈ 1.05 m   (length, dominates runs)
    //                 1 Y-unit ≈ 0.68 m   (width — minor inaccuracy in
    //                                       lateral-heavy runs, ignored)
    //   Speed:      Match-average running speeds between events (tracking-
    //               data calibration; not top sprint, which is a burst,
    //               not the steady-state):
    //                 pace 40 (slow CB)         → 4.0 m/s
    //                 pace 70 (average runner)  → 5.5 m/s
    //                 pace 99 (top sprinter)    → 7.0 m/s
    //   Time:       On-screen motion speed relative to real life is
    //                 PACE_VISIBILITY / _speedMult.
    //               VISIBILITY is set equal to the 'normal' _speedMult (2.8)
    //               so that AT NORMAL SPEED the ratio is 1 — i.e. a player
    //               crosses the pitch in real-world time (a pace-70 run ≈ 23 s,
    //               a sprint ≈ 13.5 s), matching a live broadcast. The decision
    //               beat stays a healthy 500×2.8 = 1.4 s. (Raising _speedMult
    //               to hit real-life this way is impossible — it's clamped to
    //               8 — and would also blow the beat out to 4 s, so we anchor
    //               via VISIBILITY instead.)  Faster buttons run above real
    //               (fast×1 → 2.8× real), slower below (slow×3 → 0.93× real).
    static REAL_PITCH_LENGTH_M = 105;
    static REAL_PITCH_WIDTH_M  = 68;
    static M_PER_UNIT          = MatchFlow.REAL_PITCH_LENGTH_M / 100;   // 1.05 m
    static PACE_VISIBILITY     = 2.8;   // = normal _speedMult → real-life motion at Normal

    // ─── Unified player-speed model ─────────────────────────────────────
    // ONE source of truth for how fast a player moves. Anchored to the
    // fastest-footballer top sprint (the constant); everyone else scales off
    // it by pace, then live modifiers apply. Real m/s flows through the
    // canvas↔pitch ratio (M_PER_UNIT) × VISIBILITY to screen units. The
    // walker's run/race timing routes through here too (see _runMsFor), so
    // movement and event animations share one speed model.
    static SPEED = {
        topSprintMps:  10.5,   // pace 100 — fastest footballer (~38 km/h): the constant
        baseSprintMps:  6.0,   // pace 20  — slowest pro top sprint
        // Convex pace→speed curve (exponent > 1): speed grows slowly through
        // the middle and steepens at the top, so an AVERAGE player (pace 70)
        // tops ~7.8 m/s and only the genuinely fast (90+) approach Mbappé —
        // a linear curve made everyone near-elite ("all moving like Mbappé").
        paceCurve:      2.0,
        // Effort: fraction of top sprint by movement intent, calibrated to
        // real match pace (top ≈ 9.3 m/s for pace 75): walk ≈ 1.5, jog ≈ 3.4,
        // run ≈ 5.5, sprint ≈ top. Most off-ball movement is jog/run, so
        // these set the "general" pace; only actual chases/runs hit sprint.
        effort: { sprint: 1.00, run: 0.59, jog: 0.37, walk: 0.16 },
        ball:   { penalty: 0.88, eliteRecover: 0.10 },  // carrier: 0.88→0.98 by dribbling
        pressure: 0.90,        // contested / closed down (applied where pressure is known)
        fatigueFloor: 0.60,    // a fully-drained player keeps 60% of his speed
        // FUTURE modifiers (researched, not yet wired): acceleration ramp
        // (burst from a standstill), backpedal/recovery-run direction penalty,
        // agility turn loss.
    };

    // Top sprint speed (real m/s) for a pace rating — anchored base, convex.
    //   pace 30 ≈ 6.1,  pace 50 ≈ 6.6,  pace 70 ≈ 7.8,  pace 90 ≈ 9.6,  pace 99 ≈ 10.4
    static topSprintMps(pace) {
        const p = Math.max(20, Math.min(100, pace || 70));
        const S = MatchFlow.SPEED;
        const f = Math.pow((p - 20) / 80, S.paceCurve || 1);   // 0..1, convex
        return S.baseSprintMps + f * (S.topSprintMps - S.baseSprintMps);
    }

    // Fatigue speed multiplier from rolling `condition` (else stamina).
    static fatigueSpeedMult(player) {
        const c = (typeof player?.condition === 'number') ? player.condition
                : (typeof player?.stamina   === 'number') ? player.stamina : 100;
        const f = MatchFlow.SPEED.fatigueFloor;
        return Math.max(f, f + (Math.max(0, Math.min(100, c)) / 100) * (1 - f));
    }

    // Effective real m/s with the live modifiers: effort, fatigue, has-ball,
    // pressure. This is the heart of the model — every speed derives from it.
    _effectiveMps(player, { effort = 'run', hasBall = false, pressured = false } = {}) {
        const S = MatchFlow.SPEED;
        let mps = MatchFlow.topSprintMps(player?.pace ?? 70);
        mps *= (S.effort[effort] ?? S.effort.run);          // jog / run / sprint
        mps *= MatchFlow.fatigueSpeedMult(player);          // condition / fatigue
        if (hasBall) {                                       // dribbling penalty
            const drib = Math.max(0, Math.min(100, player?.dribbling ?? 60));
            mps *= S.ball.penalty + S.ball.eliteRecover * (drib / 100);
        }
        if (pressured) mps *= S.pressure;                   // contested
        return mps;
    }

    // real m/s → screen pitch-units per millisecond (VISIBILITY-amplified so
    // motion is watchable; same mapping the ball model uses).
    _unitsPerMs(mps) {
        return (mps * MatchFlow.PACE_VISIBILITY) / MatchFlow.M_PER_UNIT / 1000;
    }

    // Animation duration (base ms, pre _speedMult) for `player` to cover
    // `distUnits` at the given effort/state. Used by player movement AND the
    // walker's loose-ball runs, so both share one speed model.
    _runMsFor(player, distUnits, opts = {}) {
        const upms = this._unitsPerMs(this._effectiveMps(player, opts));
        return distUnits / Math.max(1e-4, upms);
    }

    // Back-compat: screen units/ms for a pace at default 'run' effort.
    _paceSpeed(pace) {
        return this._unitsPerMs(MatchFlow.topSprintMps(pace) * MatchFlow.SPEED.effort.run);
    }

    // ─── Ball speed model ──────────────────────────────────────────────
    // Real-world reference values for kicked-ball travel speed. Like
    // _paceSpeed, these flow through the same VISIBILITY × M_PER_UNIT
    // mapping so the ball/player speed RATIO matches real life (~3×
    // for an average pass, ~4× for a shot).
    //
    //   Player avg run:  5.5 m/s    →  47 units/sec on screen
    //   Average pass:   13.0 m/s    → 111 units/sec on screen  (~2.4×)
    //   Hard shot:      18.0 m/s    → 154 units/sec on screen  (~3.3×)
    //
    // (Real-world pass speeds vary 12-22 m/s, shots 22-32 m/s. We use
    // slightly conservative values so the ball motion stays observable.)
    // Ball speeds, anchored to the player-speed reference (the fastest player
    // sprints at topSprintMps = 10.5 m/s; an average player ≈ 7.8). Units ≈
    // metres (M_PER_UNIT = 1.05). Real-life ball-to-player speed ratios:
    //   firm pass    16–20 m/s ≈ 1.5–1.9× the fastest sprinter
    //   long ball    20–25     ≈ 2.0–2.4×
    //   cross        18–24     ≈ 1.7–2.3×
    //   hard shot    28–36     ≈ 2.7–3.4×  (record strikes ~38)
    //   header       10–15     ≈ 1.0–1.4×
    // So a pass moves ~2× a runner, a shot ~3×. Standards below sit mid-range;
    // shot speed then scales with the shooter's power/pressure/fatigue
    // (see _shotPipeline). Cross derives as SHOT × 0.7.
    static BALL_AVG_MPS    = 18;   // firm ground pass  (1.7× — ~65 km/h)
    static BALL_LONG_MPS   = 22;   // driven long ball  (2.1×)
    static BALL_SHOT_MPS   = 30;   // baseline shot     (2.85× — ~108 km/h)
    static BALL_HEADER_MPS = 15;   // header off the head (1.4× — much softer than a boot)

    // Screen-ms duration for the ball to travel `distInUnits` at `mps`
    // real-life metres-per-second. Same VISIBILITY scaling as _paceSpeed.
    // Floor at 80 ms so tiny snaps still register on RAF cadence.
    _ballDurationMs(distInUnits, mps = MatchFlow.BALL_AVG_MPS) {
        const screenUnitsPerMs =
            (mps * MatchFlow.PACE_VISIBILITY) / 1000 / MatchFlow.M_PER_UNIT;
        return Math.max(80, distInUnits / screenUnitsPerMs);
    }

    // Is this player currently facing the goal they're attacking?
    // Returns true / false / null (unknown). The engine doesn't track
    // explicit orientation; this is a velocity + intent hybrid that
    // reads three tiers of signal in order of reliability:
    //
    //   Tier 1 — Pass receipt context. If the player received a pass
    //            in the last ~1.5 s, classify by passer position:
    //              • Passer ahead    → back-pass → facing back to goal
    //              • Long ball from deep behind → turning to control → back to goal
    //              • Short forward pass → kept facing forward
    //   Tier 2 — Active motion vector. If they're running, facing aligns
    //            with the direction of run (positive X for the home team =
    //            toward opp goal).
    //   Tier 3 — Role + possession state. Forwards instinctively face
    //            goal; defenders face their own goal unless their team
    //            has the ball and is advancing.
    //
    // Useful for shot/through-ball gating (back-to-goal players can't
    // strike cleanly) and as a hold-up timer driver — V4 carrier AI
    // uses it to demote shoot/through-ball when facing is false.
    facingGoal(id, team) {
        const v = this._vis(id);
        if (!v) return null;
        const dirSign = team === 'player' ? 1 : -1;
        const now = performance.now();

        // ── Tier 1: recent pass receipt.
        const rcv = this._lastReceivedFrom[id];
        if (rcv && (now - rcv.ts) < this._ms(1500)) {
            const passerAdvance = (rcv.fromX - v.pitchX) * dirSign;
            const dist = Math.hypot(rcv.fromX - v.pitchX, rcv.fromY - v.pitchY);
            if (passerAdvance > 5)                              return false;  // back-pass
            if (passerAdvance < -10 && dist > 30)               return false;  // long ball from deep
            if (passerAdvance < -3)                             return true;   // short forward pass
            // Lateral / very-near pass → ambiguous, fall through.
        }

        // ── Tier 2: motion vector.
        const tgt = this._activeTarget?.[id];
        if (tgt) {
            const dx = (tgt.x - v.pitchX) * dirSign;
            if (Math.abs(dx) > 2) return dx > 0;
        }

        // ── Tier 3: role + possession fallback.
        const role = this._playerInfo?.[id]?.position;
        if (!role) return null;
        if (['ST','CF','LW','RW','CAM','LM','RM'].includes(role)) return true;
        // Defenders / mids / GK face goal only when their team has the ball.
        const ownerTeam = (this._ballOwner != null)
            ? (this._ballOwner < 100 ? 'player' : 'cpu')
            : null;
        return ownerTeam === team;
    }

    // Pace-based movement for V4 drift. Duration is `distance / speed`
    // so a player covers ground at a constant attribute-driven rate
    // regardless of how far they need to go. Plus target stickiness:
    // if the new target is within 3 units of the in-flight target, the
    // existing animation is left alone. That stops V4's per-tick small
    // adjustments from restarting the run every 1.3 s.
    _moveAtPaceV4(id, toX, toY, effort = 'run') {
        const v = this._vis(id);
        if (!v) return;
        const tx = this._clamp(toX);
        const ty = this._clamp(toY);
        const dist = Math.hypot(tx - v.pitchX, ty - v.pitchY);
        if (dist < 1.5) return;     // already there — don't twitch

        // Stickiness: if we're already running toward roughly the same
        // spot, leave the in-flight animation alone.
        const now = performance.now();
        const cur = this._activeTarget[id];
        if (cur && now < cur.eta) {
            const drift = Math.hypot(tx - cur.x, ty - cur.y);
            if (drift < 3) return;
        }

        // Unified speed model — effort (jog/run/sprint) from the caller's
        // intent, plus auto has-ball + fatigue inside _effectiveMps.
        const info = this._playerInfo?.[id];
        const baseMs = this._runMsFor(info, dist, { effort, hasBall: id === this._ballOwner });
        const ms = Math.max(250, baseMs);

        this._activeTarget[id] = { x: tx, y: ty, eta: now + this._ms(ms) };
        // DECLARE the move — the walker's tick resolver (_resolveMoves) is the
        // single writer that applies it. Off-ball / restart movement never
        // mutates player state directly. Legacy fallback (no walker) animates.
        if (this._walker?.requestMove) {
            this._walker.requestMove(id, tx, ty, this._ms(ms));
        } else {
            this.anim.animateMove(id, v.pitchX, v.pitchY, tx, ty, this._ms(ms));
        }
    }

    // Suspend MatchFlow's autonomous GK-homing mover. Called by the V5 walker
    // when it mounts: the walker is the single engine and moves every player
    // itself via the unified per-player tick, so the standalone interval stands
    // down. (_idle is the legacy drift interval — no longer created, but cleared
    // here defensively in case an old start() left one running.)
    _suspendAutoMovers() {
        clearInterval(this._idle);    this._idle    = null;
        clearInterval(this._gkTimer); this._gkTimer = null;
    }

    // ── Per-tick world snapshot (fairness) ─────────────────────────────
    // The walker freezes the world once per tick so every player decides
    // against the SAME positions — a player evaluated later in the sweep
    // can't react to teammates/opponents that already moved this tick.
    // Decision code reads _posAt(id) / _tickBall; movement (_moveAtPaceV4)
    // still animates from each dot's LIVE position, which is correct.
    _beginTickSnapshot() {
        const snap = {};
        for (const idStr of Object.keys(this.pitch?.playerVisuals || {})) {
            const id = +idStr;
            const v = this._vis(id);
            if (v) snap[id] = { pitchX: v.pitchX, pitchY: v.pitchY };
        }
        this._tickPos  = snap;
        this._tickBall = this._ballPos();
    }
    _endTickSnapshot() { this._tickPos = null; this._tickBall = null; }

    // Mark a player out of action (recovering / off-balance) for `ms` of
    // wall-clock (engine-speed scaled). Called from the walker's
    // markRecoveryGrace at every dispossession. The off-ball sweep skips
    // stunned players so a beaten player can't instantly re-engage.
    _stunPlayer(id, ms) {
        if (id == null) return;
        const dur = this._ms(ms ?? MatchFlow.AGENT_TUNING.stunMs);
        (this._agentStun || (this._agentStun = {}))[id] = performance.now() + dur;
    }
    _isStunned(id) {
        const t = this._agentStun && this._agentStun[id];
        return t != null && t > performance.now();
    }

    // Immediate off-ball re-evaluation, OUTSIDE the regular tick. Called the
    // instant an event changes the game state (esp. a turnover) so every
    // off-ball player updates NOW — e.g. a striker mid-run cancels it the
    // moment his team loses the ball, rather than completing the stale run
    // until the next beat. Self-contained snapshot so it's safe to call
    // mid-event; falls through harmlessly if a tick snapshot is already open.
    _agentReactNow() {
        const had = this._tickPos;
        if (!had) this._beginTickSnapshot();
        this._forceReroll = true;   // an event changed the state → re-roll intents now
        try { this._agentOffBallStep(); } catch (e) {}
        // This runs OUTSIDE the tick, so resolve the declared intents now —
        // otherwise the immediate reaction wouldn't move until the next beat.
        this._walker?._resolveMoves?.();
        if (!had) this._endTickSnapshot();
    }

    // Frozen position during a tick snapshot, else the live render position.
    _posAt(id) {
        const s = this._tickPos && this._tickPos[id];
        return s || this._vis(id);
    }

    // Store the formation base positions.
    // Call this BEFORE start() with the arrays from calculatePositions().
    init(playerPositions, cpuPositions) {
        this._home.clear();
        playerPositions.forEach((p, i) => this._home.set(i,       { x: p.x, y: p.y }));
        cpuPositions.forEach((p, i)    => this._home.set(100 + i, { x: p.x, y: p.y }));
    }

    // Map from id → player object (with .position and .instructions).
    // The simulator calls this after init() and re-calls it on substitutions.
    setPlayerInfo(map) { this._playerInfo = map || {}; this._buildAgentDNA(); }
    _instruction(id, key) { return this._playerInfo?.[id]?.instructions?.[key]; }

    // Set the animation speed multiplier. Mirrors the simulator's matchSpeed
    // tick multiplier ('fast'→1, 'normal'→2, 'slow'→3). Live-applied — the
    // next animation pulls the new value via _ms().
    setSpeed(mult) {
        const m = Number(mult) || 1;
        const old = this._speedMult;
        this._speedMult = Math.max(0.25, Math.min(8, m));
        // Reset the GK-homing interval so its cadence scales too.
        if (old !== this._speedMult && this._gkTimer) this._rescheduleIntervals();
    }
    _ms(base) { return Math.round(base * this._speedMult); }
    _rescheduleIntervals() {
        clearInterval(this._gkTimer); this._gkTimer = setInterval(() => this._gkTick(), this._ms(850));
    }

    start() {
        this._push      = { player: 0, cpu: 0 };
        this._ballOwner = null;
        this._coneHost  = null;   // SVG was rebuilt by createPitchSVG; re-attach lazily
        this._speedHost = null;   // speed-label overlay re-attaches lazily too
        this._speedTexts = {};
        this._activeTarget = {};  // fresh match — drop any stale drift targets
        this._gkBallSmooth = null; // fresh match — reset keeper ball-tracking EMA
        this._receivingId  = null; // fresh match — no pending reception
        this._ballAimOverride = null; // fresh match — no pending ball-to-spot
        this._supportPulse = {};   // fresh match — clear transient support pulses
        this._gkIntent = {};       // fresh match — clear keeper depth postures
        this._agentLast = {};     // fresh match — drop stale agent intents
        this._agentIntent = {};   // fresh match — drop committed intents
        this._agentStun = {};     // fresh match — drop stale stun timers
        this._agentLastOwnerTeam = null;
        this._agentTurnoverMs = 0;
        // GK-homing interval (the only standalone autonomous mover left; the V5
        // walker suspends it on mount and moves the keeper itself).
        this._gkTimer = setInterval(() => this._gkTick(), this._ms(850));
        // Initial kickoff is V5 walker's job — walker.run() calls
        // walker.kickoff() at match start. Scheduling _doKickoff here
        // would duplicate it ~150 ms in and re-position the ball.
        // Start the ball frame loop — reads walker.ball every frame
        // and paints. Walker is the single mutator. See _ballFrameTick.
        this._startBallFrameLoop();
    }

    // ─── Ball frame loop (Phase 1: state-driven ball) ──────────────
    // Reads walker.ball every animation frame and updates the SVG ball
    // element. Walker mutates walker.ball; the renderer never does.
    // Cancels itself when matchFlow.stop() is called.
    _startBallFrameLoop() {
        if (this._ballFrameRaf) cancelAnimationFrame(this._ballFrameRaf);
        const tick = (now) => {
            // Continuous-control engine: integrate movement + ball + possession
            // every frame BEFORE painting. dt is real wall-ms.
            const w = this._walker;
            if (w?._hybridStep) {
                const dt = this._lastHybridT ? now - this._lastHybridT : 16;
                this._lastHybridT = now;
                try { w._hybridStep(dt); } catch (e) {}
            } else {
                this._lastHybridT = 0;
            }
            this._playerFrameTick();
            this._ballFrameTick();
            this._ballFrameRaf = requestAnimationFrame(tick);
        };
        this._ballFrameRaf = requestAnimationFrame(tick);
    }

    _stopBallFrameLoop() {
        if (this._ballFrameRaf) {
            cancelAnimationFrame(this._ballFrameRaf);
            this._ballFrameRaf = null;
        }
    }

    // Per-frame: paint every player at the interpolated position from
    // walker.players. Walker mutates state; renderer is read-only.
    _playerFrameTick() {
        const walker = this._walker;
        if (!walker?.players) return;
        const now = performance.now();
        const debug = this._debugOn();
        for (const idStr in walker.players) {
            const p = walker.players[idStr];
            if (!p) continue;
            // Same interpolation the game logic reads (V5Walker.interpAt) — one
            // formula, so the painted dot can't diverge from the logical pos.
            const pos = (walker.constructor.interpAt
                ? walker.constructor.interpAt(p, now)
                : { x: p.x, y: p.y });
            const x = pos.x, y = pos.y;
            if (p.to && p.from) {
                p.x = x; p.y = y;                 // commit cache for serialize / debug
                if (now >= p.to.t) { p.from = null; p.to = null; p.state = 'idle'; }
            }
            this.pitch.updatePlayerPosition(+idStr, x, y);
            if (debug) this._updateSpeedLabel(+idStr, x, y, p, now);
        }
        if (this._speedHost) this._speedHost.style.display = debug ? '' : 'none';
    }

    _debugOn() {
        try { return window?.localStorage?.getItem('fsim_debug') === '1'; } catch (e) { return false; }
    }

    // DEBUG: paint each player's real-time speed (m/s) above his dot. Speed
    // is read from the active tween and de-scaled back through _speedMult and
    // VISIBILITY to the MODELLED real-world m/s (so a sprint reads ~9, a jog
    // ~3.5) — a live check on the speed model. Labels are reused per id.
    _updateSpeedLabel(id, x, y, p, now) {
        const svg = this.pitch?.svg;
        if (!svg) return;
        if (!this._speedHost) {
            const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
            g.setAttribute('class', 'speed-labels');
            g.style.pointerEvents = 'none';
            svg.appendChild(g);                 // on top of player visuals
            this._speedHost = g;
            this._speedTexts = {};
        }
        let txt = this._speedTexts[id];
        if (!txt) {
            txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            txt.setAttribute('text-anchor', 'middle');
            txt.setAttribute('font-size', '11');
            txt.setAttribute('font-family', 'monospace');
            txt.setAttribute('font-weight', 'bold');
            txt.setAttribute('fill', id < 100 ? '#bfdbfe' : '#fecaca');
            txt.setAttribute('stroke', '#0b1020');
            txt.setAttribute('stroke-width', '2.5');
            txt.setAttribute('paint-order', 'stroke');   // outline behind the fill
            txt.style.pointerEvents = 'none';
            this._speedHost.appendChild(txt);
            this._speedTexts[id] = txt;
        }
        let mps = 0;
        if (p.to && p.from && now < p.to.t) {
            const distU = Math.hypot(p.to.x - p.from.x, p.to.y - p.from.y);
            const durMs = Math.max(1, p.to.t - p.from.t);
            mps = (distU / durMs * 1000) * (this._speedMult || 1)
                * MatchFlow.M_PER_UNIT / MatchFlow.PACE_VISIBILITY;
        }
        const px = this.pitch.getPixelCoords(x, y);
        txt.setAttribute('x', px.x.toFixed(1));
        txt.setAttribute('y', (px.y - 13).toFixed(1));
        // "<intent code> <speed>" — e.g. "RUN 9.3" — so the off-ball decision
        // and its resulting speed are both visible over the head.
        const it = this._agentIntent && this._agentIntent[id];
        const code = it ? (MatchFlow.INTENT_CODE[it.action] || '') : '';
        txt.textContent = (code ? code + ' ' : '') + mps.toFixed(1);
    }

    // Per-frame: compute ball pos from walker.ball state, paint SVG.
    _ballFrameTick() {
        const walker = this._walker || (window.sim && window.sim.walker);
        if (!walker || !walker.ball) return;
        const b = walker.ball;
        // Keep the on-pitch ball-carrier highlight in sync with the live owner
        // (was driven by the now-removed legacy drift tick; per-frame is crisper).
        this.pitch?.setBallCarrier?.(b.ownerId ?? this._ballOwner ?? null);
        const ballEl = this.pitch?.ballElement;
        if (!ballEl) return;

        // Compute pitch-space (x, y) and pixel lift this frame.
        let pitchX = b.x, pitchY = b.y, lift = 0;

        if (b.physics) {
            // Integrate the 3D ball physics sim. Walker hands this off
            // via startBallPhysics / shootPhysical; renderer drives the
            // step. State: vx, vy, vz, z, friction, gravity, bounce.
            const ph = b.physics;
            const now = performance.now();
            if (ph.lastT == null) ph.lastT = now;
            const dtRaw = Math.min(0.05, (now - ph.lastT) / 1000);
            const dt = dtRaw / (this._speedMult || 1);
            ph.lastT = now;
            ph.elapsed = (ph.elapsed || 0) + dtRaw * 1000;

            // Initialise z fields if walker didn't set them (back-compat).
            if (ph.z == null) ph.z = 0;
            if (ph.vz == null) ph.vz = 0;

            const speed = Math.hypot(ph.vx, ph.vy);
            const settled = speed < ph.minSpeed
                          && ph.z < 0.5
                          && Math.abs(ph.vz) < 0.5;
            if (settled || ph.elapsed > ph.maxMs) {
                b.physics = null;
            } else {
                // Vertical: gravity decelerates vz; integrate z.
                // Units: vz/vx/vy are pitch-units PER SECOND; dt is in
                // seconds → displacement = velocity × dt (no scaling).
                ph.vz -= ph.gravity * dt;
                let nz = ph.z + ph.vz * dt;
                if (nz <= 0 && ph.vz < 0) {
                    // Ground bounce
                    nz = 0;
                    ph.vz = -ph.vz * (ph.bounceZ || 0.35);
                    if (Math.abs(ph.vz) < 1.5) ph.vz = 0;
                    // Horizontal also loses some energy on impact.
                    ph.vx *= 0.78;
                    ph.vy *= 0.78;
                }
                ph.z = nz;

                // Curl: lateral acceleration perpendicular to velocity
                // (Magnus-like spin used for in-/out-swinging crosses).
                if (ph.curl && Math.abs(ph.curl) > 0.01) {
                    const sp = Math.hypot(ph.vx, ph.vy);
                    if (sp > 0.1) {
                        // Perpendicular to velocity direction (90° CCW).
                        const perpX = -ph.vy / sp;
                        const perpY =  ph.vx / sp;
                        ph.vx += perpX * ph.curl * dt;
                        ph.vy += perpY * ph.curl * dt;
                    }
                }
                // Horizontal: friction decelerates vx, vy.
                const newSpeed = Math.max(0, speed - ph.friction * dt);
                const scale = newSpeed / (speed || 1);
                ph.vx *= scale; ph.vy *= scale;
                let nx = b.x + ph.vx * dt;
                let ny = b.y + ph.vy * dt;

                // Goal-mouth: the ball PASSES THROUGH the line into the goal
                // and the NET stops it — it does not freeze on the line. Once
                // it enters the mouth (below the bar) we flag inGoal: the side
                // wall-bounce is skipped so it crosses, then heavy net drag
                // brings it to rest a couple of units inside the net.
                if (ph.goalMouth && !ph.inGoal) {
                    const gm = ph.goalMouth;
                    if ((gm.side === 'left' && nx < 1) || (gm.side === 'right' && nx > 99)) {
                        if (ny >= gm.yMin && ny <= gm.yMax && ph.z < 6) ph.inGoal = true;
                    }
                }

                if (ph.inGoal) {
                    // In the net — heavy drag (rippling cloth) stops it just
                    // behind the line; settle when slow.
                    ph.vx *= 0.80; ph.vy *= 0.80; ph.vz *= 0.6;
                    if (Math.hypot(ph.vx, ph.vy) < 2) b.physics = null;
                    // Clamp net depth so it doesn't sail off-canvas.
                    if (ph.goalMouth?.side === 'left'  && nx < -4)  { nx = -4;  ph.vx = 0; }
                    if (ph.goalMouth?.side === 'right' && nx > 104) { nx = 104; ph.vx = 0; }
                } else if (ph.stopAtPitchExit) {
                    // Wide / over — ball is out of play once past the byline.
                    if (nx < -2 || nx > 102 || ny < -2 || ny > 102) b.physics = null;
                } else {
                    // Wall-bounces (parry / spill physics).
                    if (nx < 1)  { nx = 1;  ph.vx = -ph.vx * ph.bounce; }
                    if (nx > 99) { nx = 99; ph.vx = -ph.vx * ph.bounce; }
                    if (ny < 1)  { ny = 1;  ph.vy = -ph.vy * ph.bounce; }
                    if (ny > 99) { ny = 99; ph.vy = -ph.vy * ph.bounce; }
                }

                pitchX = nx; pitchY = ny;
                b.x = nx; b.y = ny;
                // Convert ph.z (pitch-units) to pixel lift. Use the
                // same scale the existing arc renderer uses (~3.4 px
                // per pitch-unit at typical pitch size).
                lift = ph.z * 3.4;
            }
        }

        if (!b.physics && b.ownerId != null) {
            // Glued to a player — read their current pitch pos.
            const v = this._vis(b.ownerId);
            if (v) { pitchX = v.pitchX; pitchY = v.pitchY; }
            b.x = pitchX; b.y = pitchY;
        } else if (!b.physics && b.to && b.from) {
            const now = performance.now();
            const dur = Math.max(1, b.to.t - b.from.t);
            const t = Math.min(1, Math.max(0, (now - b.from.t) / dur));
            const arced = b.arc || (b.arcHeight || 0) > 0;
            // Horizontal motion. A LOFTED ball travels at ~constant velocity
            // through the air (no friction until it lands), so it must be
            // LINEAR — otherwise an ease-out makes it float to a stop in mid-air
            // and the parabola's apex drifts past the midpoint (the old, bad
            // look). A GROUND ball keeps the cubic ease-out: a struck pass that
            // decelerates with friction as it rolls.
            const hx = arced ? t : (1 - Math.pow(1 - t, 3));
            pitchX = b.from.x + (b.to.x - b.from.x) * hx;
            pitchY = b.from.y + (b.to.y - b.from.y) * hx;
            // Parabolic arc (pixel space). Height scales with distance so a
            // long ball is genuinely lofted; arcHeight multiplies it (0.35 =
            // driven low, 1.0 = std, 1.6 = high lob / goal kick). With linear
            // horizontal motion the sine arc is symmetric about the midpoint —
            // a clean parabola, peaking exactly halfway.
            if (arced) {
                const px0 = this.pitch.getPixelCoords(b.from.x, b.from.y);
                const px1 = this.pitch.getPixelCoords(b.to.x,   b.to.y);
                const dist = Math.hypot(px1.x - px0.x, px1.y - px0.y);
                const baseArcH = Math.min(110, dist * 0.30);
                const arcH = baseArcH * (b.arcHeight || 1);
                // Skew the apex slightly past the midpoint (t^1.15) so the ball
                // CARRIES then DROPS more steeply into the target — a driven,
                // dipping flight rather than a perfectly symmetric balloon.
                lift = arcH * Math.sin(Math.PI * Math.pow(t, 1.15));
            }
            b.x = pitchX; b.y = pitchY;
            if (t >= 1) { b.from = null; b.to = null; b.arc = false; b.arcHeight = 0; }
        } else if (!b.physics && b.ownerId == null && (b.airLeft || 0) > 0 && (b.airTotal || 0) > 0.5) {
            // WALKER-INTEGRATED LOFTED BALL (continuous engine) — a GK punt, a
            // cross, a clearance. The walker moves b.x/b.y itself frame by frame;
            // here we only DERIVE the height from how far through the flight it is
            // (airLeft shrinks from airTotal to 0), so the ball swells near the
            // apex and a shadow tracks it on the ground — the same parabola the
            // event tweens use. `b.loft` steepens a keeper's hanging ball.
            pitchX = b.x; pitchY = b.y;
            const prog = Math.min(1, Math.max(0, 1 - b.airLeft / b.airTotal));
            const u0 = this.pitch.getPixelCoords(50, 50);
            const u1 = this.pitch.getPixelCoords(51, 50);
            const pxPerUnit = Math.hypot(u1.x - u0.x, u1.y - u0.y) || 3.4;
            const distPx = b.airTotal * pxPerUnit;
            // Apex scales with the FLIGHT and the LOFT of the kick — the cap is
            // applied AFTER the loft and set high, so a short clip, a cross and a
            // long punt read at clearly different heights (the old min(110,…)
            // before the loft flattened every long ball to the same apex).
            const peak = Math.min(190, distPx * 0.32 * (b.loft || 1));
            // Symmetric-ish arc, apex just past the midpoint so it carries then dips.
            lift = peak * Math.sin(Math.PI * Math.pow(prog, 1.1));
        }

        // Expose the ball's height (pitch-units) on the state so game logic —
        // e.g. the Phase-A flight collision monitor — knows when it's low
        // enough to be played vs sailing overhead. (lift is px; ÷3.4 ≈ units.)
        b.z = lift / 3.4;

        // Paint
        const px = this.pitch.getPixelCoords(pitchX, pitchY);
        ballEl.setAttribute('cx', px.x);
        ballEl.setAttribute('cy', px.y - lift);
        this.pitch?.setBallLift?.(lift, px.x, px.y);
    }

    stop() {
        clearInterval(this._idle);
        clearInterval(this._gkTimer);
        this._idle = this._gkTimer = null;
        this._stopBallFrameLoop();
        if (this._ballCancel) this._ballCancel();
    }

    // Dispatches an event to its `_ev*` handler. Each handler now
    // returns the total real-ms duration of its animation chain, OR
    // a Promise that resolves when the chain completes. onEvent wraps
    // that in a Promise so callers can `await` the animation finish
    // — replaces the old `_nextTickDelay` polling guess with actual
    // synchronization. Handlers that return undefined (legacy / no
    // animation) resolve immediately.
    onEvent(type, data = {}) {
        const handler = {
            goal:        () => this._evGoal(data),
            chance:      () => this._evChance(data),
            miss:        () => this._evMiss(data),
            bar:         () => this._evBar(data),
            save:        () => this._evSave(data),
            shot:        () => this._evShot(data),
            goalkick:    () => this._evGoalKick(data),
            pass:        () => this._evPass(data),
            tackle:      () => this._evTackle(data),
            corner:      () => this._evCorner(data),
            throwin:     () => this._evThrowin(data),
            freekick:    () => this._evFreekick(data),
            penalty:     () => this._evPenalty(data),
            offside:     () => this._evOffside(data),
            possession:  () => this._evPossession(data),
            dribble:     () => this._evDribble(data),
            'one-on-one':() => this._evOneOnOne(data),
            header:      () => this._evHeader(data),
            carry:       () => this._evCarry(data),
        }[type];
        if (!handler) return Promise.resolve();
        // Declare this event's moves as the 'event' writer source — mirrors the
        // walker's _animate so set-pieces dispatched here (corner / throw-in /
        // penalty / goal kick) are part of the single-writer model, not rogue
        // puppets. Depth counter survives overlapping events + the agent beat.
        const w = this._walker;
        if (w) w._eventWriteDepth = (w._eventWriteDepth || 0) + 1;
        const release = () => { if (w && w._eventWriteDepth > 0) w._eventWriteDepth--; };
        const result = handler();
        if (result && typeof result.then === 'function') {
            return Promise.resolve(result).finally(release);
        }
        if (typeof result === 'number' && result > 0) {
            setTimeout(release, result + 60);
            return new Promise(r => setTimeout(r, result));
        }
        release();
        return Promise.resolve();
    }

    // ─── Public: offside checking ────────────────────────────────────────────────

    // Returns true if the receiver at receiverPitchId is in an offside position.
    // Only meaningful for forward passes to attackers in the opponent's half.
    checkPassOffside(attackTeam, receiverPitchId) {
        const v = this._vis(receiverPitchId);
        if (!v) return false;
        const rx = v.pitchX;

        // Must be in opponent's half
        if (attackTeam === 'player' && rx <= 50) return false;
        if (attackTeam === 'cpu'    && rx >= 50) return false;

        const line = this.getOffsideLine(attackTeam);
        if (line == null) return false;

        // 2-unit margin — only flag clearly-offside players
        if (attackTeam === 'player') return rx > line + 2;
        else                          return rx < line - 2;
    }

    // Returns the X coordinate of the last outfield defender for the defending team.
    // Defines the offside line: attackers beyond this value are offside.
    getOffsideLine(attackTeam) {
        const defTeam   = attackTeam === 'player' ? 'cpu' : 'player';
        const defOutIds = this._outfield(defTeam);      // GK excluded
        const xs = defOutIds.map(id => this._vis(id)?.pitchX).filter(x => x != null);
        if (xs.length === 0) return null;

        // Player attacks right → last CPU outfield = highest X (closest to CPU goal)
        // CPU attacks left  → last player outfield = lowest X (closest to player goal)
        return attackTeam === 'player' ? Math.max(...xs) : Math.min(...xs);
    }

    // ─── Ball animation ──────────────────────────────────────────────────────────

    // Teleport the ball to (pitchX, pitchY) with no animation. Used for
    // dead-ball restarts (corner / throw-in / free kick) where the ball
    // is PLACED by the referee — it doesn't fly to the restart point.
    // Cancels any in-flight ball animation so the snap is clean.
    _placeBall(pitchX, pitchY) {
        // Phase 1: route through walker.ball state. The frame loop
        // paints next tick. The old per-call SVG mutation is gone.
        const walker = this._walker || (window.sim && window.sim.walker);
        if (walker?.placeBall) {
            walker.placeBall(pitchX, pitchY);
            return;
        }
        // Fallback when walker isn't mounted (test harness / NonLive).
        if (this._ballCancel) this._ballCancel();
        const ball = this.pitch.ballElement;
        if (!ball) return;
        this.pitch?.setBallLift?.(0);
        const px = this.pitch.getPixelCoords(pitchX, pitchY);
        ball.setAttribute('cx', px.x);
        ball.setAttribute('cy', px.y);
    }

    // Kicked-ball motion (passes, shots, ball-to-spot snaps).
    //   Easing: CUBIC EASE-OUT — `1 - (1-t)^3`. A struck ball leaves the
    //   foot at maximum velocity and decelerates due to friction. The
    //   prior easeInOutCubic produced a slow-start S-curve that read as
    //   "drifting out of the passer's foot" rather than a kick.
    //   Vertical arc on top is a half-sine wave (peak at t=0.5), which
    //   already reads correctly because gravity is symmetric.
    // Real-time 2D ball physics. Used for parry deflections where the
    // ball retains velocity, decelerates from friction, and can bounce
    // off the pitch walls or pass through the goal mouth.
    //   start: { x, y } in pitch coords
    //   vel:   { x, y } in pitch units per second
    //   opts:  { friction, maxMs, goalMouth?: { side, yMin, yMax }, bounce? }
    // Returns a Promise resolving when ball stops or exits.
    _animBallPhysics(start, vel, opts = {}) {
        const ball = this.pitch.ballElement;
        if (!ball) return Promise.resolve();
        if (this._ballCancel) this._ballCancel();
        this.pitch?.setBallLift?.(0); // ground physics — clear any lift
        const friction = opts.friction ?? 22;         // u/s² (grass-like)
        const maxMs    = opts.maxMs    ?? 4000;
        const minSpeed = opts.minSpeed ?? 0.4;        // u/s — call it stopped
        const bounce   = opts.bounce   ?? 0.5;        // energy retained per wall bounce
        const goalMouth = opts.goalMouth || null;

        let x = start.x, y = start.y;
        let vx = vel.x,  vy = vel.y;
        let elapsed = 0;
        let dead = false;
        let raf  = null;
        let lastTs = null;

        return new Promise((resolve) => {
            this._ballCancel = () => {
                dead = true;
                if (raf) cancelAnimationFrame(raf);
                resolve({ stopped: true, x, y });
            };

            const tick = (ts) => {
                if (dead) return;
                if (lastTs == null) lastTs = ts;
                // dt scaled by speed multiplier so physics time
                // matches the rest of the engine's pacing.
                const dtRaw = Math.min(0.05, (ts - lastTs) / 1000);
                const dt = dtRaw / (this._speedMult || 1);
                lastTs = ts;
                elapsed += dtRaw * 1000;

                const speed = Math.hypot(vx, vy);
                if (speed < minSpeed) {
                    resolve({ stopped: true, x, y });
                    return;
                }

                // Friction — decel along velocity direction.
                const newSpeed = Math.max(0, speed - friction * dt);
                const scale = newSpeed / speed;
                vx *= scale; vy *= scale;

                // Step.
                let nx = x + vx * dt * 60;            // ×60 → game-units feel
                let ny = y + vy * dt * 60;

                // Goal-mouth absorber — ball enters the goal, animation ends.
                if (goalMouth) {
                    const inMouthY = ny >= goalMouth.yMin && ny <= goalMouth.yMax;
                    if (goalMouth.side === 'home' && nx <= 0 && inMouthY) {
                        x = nx; y = ny;
                        const px = this.pitch.getPixelCoords(x, y);
                        ball.setAttribute('cx', px.x);
                        ball.setAttribute('cy', px.y);
                        resolve({ goal: true, x, y });
                        return;
                    }
                    if (goalMouth.side === 'away' && nx >= 100 && inMouthY) {
                        x = nx; y = ny;
                        const px = this.pitch.getPixelCoords(x, y);
                        ball.setAttribute('cx', px.x);
                        ball.setAttribute('cy', px.y);
                        resolve({ goal: true, x, y });
                        return;
                    }
                }

                // Pitch boundary walls — concrete reflection with
                // energy loss. Honors goalMouth opening if present.
                if (nx < 0) {
                    if (goalMouth?.side === 'home' && ny >= goalMouth.yMin && ny <= goalMouth.yMax) {
                        // Through the mouth — keep going (will resolve next tick).
                    } else {
                        vx = -vx * bounce; nx = 0.01;
                    }
                } else if (nx > 100) {
                    if (goalMouth?.side === 'away' && ny >= goalMouth.yMin && ny <= goalMouth.yMax) {
                        // Through the mouth.
                    } else {
                        vx = -vx * bounce; nx = 99.99;
                    }
                }
                if (ny < 0)        { vy = -vy * bounce; ny = 0.01; }
                else if (ny > 100) { vy = -vy * bounce; ny = 99.99; }

                x = nx; y = ny;
                const px = this.pitch.getPixelCoords(x, y);
                ball.setAttribute('cx', px.x);
                ball.setAttribute('cy', px.y);

                if (elapsed > maxMs) {
                    resolve({ stopped: true, x, y });
                    return;
                }
                raf = requestAnimationFrame(tick);
            };
            raf = requestAnimationFrame(tick);
        });
    }

    _animBall(toPX, toPY, ms = 300, arc = false, arcHeight = null) {
        // Phase 1: route through walker.ball. Frame loop reads + paints.
        // arcHeight (optional) overrides the default 1.0× arc. 0.3 = driven
        // low, 1.6 = high lob.
        ms = this._ms(ms);
        const walker = this._walker || (window.sim && window.sim.walker);
        if (walker?.moveBall) {
            const opts = { arc };
            if (arcHeight != null) opts.arcHeight = arcHeight;
            walker.moveBall(toPX, toPY, ms, opts);
            return;
        }
        // Fallback (no walker): keep the legacy per-call rAF tween.
        if (this._ballCancel) this._ballCancel();
        const ball = this.pitch.ballElement;
        if (!ball) return;
        const fromX = parseFloat(ball.getAttribute('cx'));
        const fromY = parseFloat(ball.getAttribute('cy'));
        const to    = this.pitch.getPixelCoords(toPX, toPY);
        const dist  = Math.hypot(to.x - fromX, to.y - fromY);
        const arcH  = arc ? Math.min(62, dist * 0.22) : 0;
        let dead = false, raf = null;
        this._ballCancel = () => { dead = true; if (raf) cancelAnimationFrame(raf); this._ballCancel = null; };
        const t0 = performance.now();
        const tick = now => {
            if (dead) return;
            const t    = Math.min((now - t0) / ms, 1);
            const ease = 1 - Math.pow(1 - t, 3);
            const cx       = fromX + (to.x - fromX) * ease;
            const groundCy = fromY + (to.y - fromY) * ease;
            const lift     = arcH * Math.sin(Math.PI * t);
            ball.setAttribute('cx', cx);
            ball.setAttribute('cy', groundCy - lift);
            this.pitch?.setBallLift?.(lift, cx, groundCy);
            if (t < 1) raf = requestAnimationFrame(tick);
            else        this._ballCancel = null;
        };
        raf = requestAnimationFrame(tick);
    }

    _ballTo(id, ms = 300, arc = false) {
        // Phase 1: walker.attachBall + walker.moveBall combo. Frame
        // loop reads walker.ball.ownerId for live attachment.
        const v = this._vis(id);
        if (!v) return;
        this._ballOwner = id;
        const walker = this._walker || (window.sim && window.sim.walker);
        if (walker?.moveBall) {
            walker.moveBall(v.pitchX, v.pitchY, this._ms(ms), { arc });
            // After the tween lands, the carrier attaches.
            const seq = walker.ball.seq;
            setTimeout(() => {
                if (walker.ball.seq === seq) walker.attachBall(id);
            }, this._ms(ms));
            return;
        }
        this._animBall(v.pitchX, v.pitchY, ms, arc);
    }

    // ─── Helpers ─────────────────────────────────────────────────────────────────

    // Raw vis — bypasses walker; reads the renderer's own visual map.
    // Used as a fallback when walker.players hasn't been seeded yet.
    _visRaw(id) { return this.pitch.playerVisuals[id]; }
    // Vis — Phase 2 prefers walker.players. The renderer is no longer
    // the source of truth for positions, only a paint target.
    _vis(id)  {
        const w = this._walker;
        if (w && w.players[id]) {
            // Live interpolated position from the walker (single source) — not
            // the cached x/y, so logic agrees with the painted dot mid-tween.
            const pos = w._getPos(id);
            return { ...this.pitch.playerVisuals[id], pitchX: pos.x, pitchY: pos.y };
        }
        return this.pitch.playerVisuals[id];
    }
    _clamp(v, lo = 3, hi = 97) { return Math.max(lo, Math.min(hi, v)); }

    _ids(team) {
        return Object.keys(this.pitch.playerVisuals).map(Number)
            .filter(id => team === 'player' ? id < 100 : id >= 100);
    }
    _outfield(team) { return this._ids(team).filter(id => id !== 0 && id !== 100); }
    _randOf(team) {
        const ids = this._outfield(team);
        return ids.length ? ids[Math.floor(Math.random() * ids.length)] : null;
    }
    _randOfAll(team) {
        const ids = this._ids(team);
        return ids.length ? ids[Math.floor(Math.random() * ids.length)] : null;
    }

    _move(id, toX, toY, ms = 500) {
        // Phase 2: route through walker.movePlayer. Frame loop paints.
        const walker = this._walker;
        if (walker?.movePlayer) {
            return walker.movePlayer(id, this._clamp(toX), this._clamp(toY), this._ms(ms));
        }
        const v = this._visRaw(id);
        if (!v) return;
        this.anim.animateMove(id, v.pitchX, v.pitchY, this._clamp(toX), this._clamp(toY), this._ms(ms));
    }

    // ─── Vision cone ────────────────────────────────────────────────────────────
    //
    // A player's "vision" is a forward-facing triangular cone — apex at the
    // player's current position, opening in their attacking direction. Used
    // by the dribble handler to pick the defender to beat, and rendered in
    // debug mode so the user can see who can see who.
    //
    // Returns { apex: {x,y}, baseL: {x,y}, baseR: {x,y} } in PITCH coords,
    // or null if the player has no visual yet. Length and half-width default
    // to 30 / 15 pitch units (a 60°-ish cone reaching well into the next zone).
    // The direction a player is facing (radians, pitch frame). The ball carrier
    // uses his tracked facing angle; everyone else watches the play (faces the
    // ball); fallback is his attacking goal.
    _coneFacing(id) {
        const w = this._walker;
        if (w && w.currentCarrier === id && w._facing && typeof w._facing[id] === 'number') {
            return w._facing[id];
        }
        const b = this._ballPos(); const v = this._vis(id);
        if (b && v) return Math.atan2(b.y - v.pitchY, b.x - v.pitchX);
        return id < 100 ? 0 : Math.PI;
    }

    // A ~150° vision wedge centred on the player's facing, as a fan polygon.
    _visionCone(id, length = 24) {
        const v = this._vis(id);
        if (!v) return null;
        const f = this._coneFacing(id);
        const half = 75 * Math.PI / 180;               // 150° total
        const apex  = { x: v.pitchX, y: v.pitchY };
        const baseL = { x: v.pitchX + Math.cos(f - half) * length, y: v.pitchY + Math.sin(f - half) * length };
        const baseM = { x: v.pitchX + Math.cos(f) * length * 1.04, y: v.pitchY + Math.sin(f) * length * 1.04 };
        const baseR = { x: v.pitchX + Math.cos(f + half) * length, y: v.pitchY + Math.sin(f + half) * length };
        return { apex, baseL, baseM, baseR };
    }

    // Is point (px,py) inside the cone of `carrierId`? Cone is checked by
    // (a) being in front of the carrier along the attacking direction and
    // (b) lying within the lateral half-width that grows linearly with depth.
    _inCone(carrierId, px, py, length = 30, halfWidth = 15) {
        const v = this._vis(carrierId);
        if (!v) return false;
        const team = carrierId < 100 ? 'player' : 'cpu';
        const dir  = team === 'player' ? 1 : -1;
        const dx   = (px - v.pitchX) * dir;
        if (dx <= 0 || dx > length) return false;
        const maxY = halfWidth * (dx / length);
        return Math.abs(py - v.pitchY) <= maxY;
    }

    // Wide-angle "what can the player see" check, used by _evPass to
    // decide whether the passer needs to turn before striking. The
    // VISION half-angle is 75° (= 150° total cone), centred on the
    // player's facing direction (attacking direction when facing
    // forward, or the reverse when facingGoal() says they're
    // back-to-goal — e.g. just received a long ball). Range is the
    // full pitch length so even a long pass to a teammate just inside
    // the cone counts as "already in view → no turn needed".
    _isInVisionCone(observerId, targetId, team) {
        const ov = this._vis(observerId);
        const tv = this._vis(targetId);
        if (!ov || !tv) return false;
        const dir = team === 'player' ? 1 : -1;
        // facingGoal returns true / false / null. null → unknown, treat
        // as forward (the common case).
        const facingForward = this.facingGoal(observerId, team) !== false;
        const facingDir = facingForward ? dir : -dir;
        const dxFacing = (tv.pitchX - ov.pitchX) * facingDir;
        if (dxFacing <= 0) return false;   // target is behind the observer
        const dy = tv.pitchY - ov.pitchY;
        // 150° cone → half-angle 75°; tan(75°) ≈ 3.732.
        return Math.abs(dy) <= dxFacing * 3.732;
    }

    // Draw / refresh the per-player vision-cone overlay. No-op unless
    // localStorage.fsim_debug === '1'. Rebuilt each drift tick so the
    // cones follow the players. Cheap — ~22 SVG polygons per refresh.
    _renderVisionCones() {
        const svg = this.pitch?.svg;
        if (!svg) return;
        let debug = false;
        try { debug = window?.localStorage?.getItem('fsim_debug') === '1'; } catch (e) {}

        if (!this._coneHost) {
            const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
            g.setAttribute('class', 'vision-cones');
            g.style.pointerEvents = 'none';
            // Insert ABOVE pitch lines but BELOW player visuals so the
            // cones don't obscure jerseys / name pills.
            svg.insertBefore(g, svg.firstChild?.nextSibling || null);
            this._coneHost = g;
        }
        const host = this._coneHost;

        // Vision cone is a DECISION PARAMETER (blind-pass logic), not a drawn
        // overlay — only render when debug is on.
        if (!debug) {
            if (host.firstChild) host.textContent = '';
            host.style.display = 'none';
            return;
        }
        host.style.display = '';
        host.textContent = '';   // simple rebuild each tick

        for (const idStr of Object.keys(this.pitch.playerVisuals)) {
            const id = Number(idStr);
            if (id === 0 || id === 100) continue;        // skip GKs
            const cone = this._visionCone(id);
            if (!cone) continue;
            const apex = this.pitch.getPixelCoords(cone.apex.x, cone.apex.y);
            const bL   = this.pitch.getPixelCoords(cone.baseL.x, cone.baseL.y);
            const bM   = this.pitch.getPixelCoords(cone.baseM.x, cone.baseM.y);
            const bR   = this.pitch.getPixelCoords(cone.baseR.x, cone.baseR.y);
            const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
            poly.setAttribute('points', `${apex.x},${apex.y} ${bL.x},${bL.y} ${bM.x},${bM.y} ${bR.x},${bR.y}`);
            poly.setAttribute('fill',  id < 100 ? 'rgba(96,165,250,0.07)' : 'rgba(252,165,165,0.07)');
            poly.setAttribute('stroke', id < 100 ? 'rgba(96,165,250,0.30)' : 'rgba(252,165,165,0.30)');
            poly.setAttribute('stroke-width', '0.5');
            poly.style.pointerEvents = 'none';
            host.appendChild(poly);
        }
    }

    // Nearest opponent inside `carrierId`'s vision cone. Optionally skip
    // the opposing GK so the dribble handler can detect "only the keeper
    // is left" by passing skipGK=true and testing for a null result first.
    _nearestInCone(carrierId, { skipGK = false, length = 30, halfWidth = 15 } = {}) {
        const v = this._vis(carrierId);
        if (!v) return null;
        const team    = carrierId < 100 ? 'player' : 'cpu';
        const oppTeam = team === 'player' ? 'cpu' : 'player';
        const oppIds  = (skipGK ? this._outfield(oppTeam) : this._ids(oppTeam));
        let best = null, bestD = Infinity;
        for (const id of oppIds) {
            const o = this._vis(id);
            if (!o) continue;
            if (!this._inCone(carrierId, o.pitchX, o.pitchY, length, halfWidth)) continue;
            const d = Math.hypot(o.pitchX - v.pitchX, o.pitchY - v.pitchY);
            if (d < bestD) { bestD = d; best = id; }
        }
        return best;
    }

    // Read the ball's live pitch position. Returns null when the
    // ball hasn't been rendered yet (pre-kickoff) or the renderer
    // doesn't expose getPitchCoords.
    _ballPos() {
        const ballEl = this.pitch?.ballElement;
        if (!ballEl || !this.pitch.getPitchCoords) return null;
        const cx = parseFloat(ballEl.getAttribute('cx'));
        const cy = parseFloat(ballEl.getAttribute('cy'));
        if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
        const c = this.pitch.getPitchCoords(cx, cy);
        return { x: c.pitchX, y: c.pitchY };
    }

    _pushMult(id) {
        const h = this._home.get(id);
        if (!h) return 0;
        // How much of the team vertical shift each role takes. The block stays
        // COMPACT and slides as a near-rigid unit (weights near 1.0), rather
        // than stretching: when the ball is in the opponent box the WHOLE back
        // line steps up to ~halfway (where the offside line they set keeps the
        // attack ahead of them), and when defending the forwards track back to
        // ~halfway. Only the deepest covering defender lags a little.
        let base;
        if (id < 100) {
            if      (h.x < 16) base = 0.70;   // deepest CB / sweeper — covers a touch deeper
            else if (h.x < 38) base = 1.00;   // centre-backs, full-backs — step up to halfway
            else if (h.x < 60) base = 1.05;   // midfield
            else               base = 1.10;   // forwards (offside-pinned at the front)
        } else {
            if      (h.x > 84) base = 0.70;
            else if (h.x > 62) base = 1.00;
            else if (h.x > 40) base = 1.05;
            else               base = 1.10;
        }
        // CM 01/02 forwardRuns instruction: 'often' players push 25 % harder past their home X
        // when the team is attacking; 'rarely' players hold their ground (×0.65).
        const fr = this._instruction(id, 'forwardRuns');
        if (fr === 'often')       base *= 1.25;
        else if (fr === 'rarely') base *= 0.65;

        // CM 03/04 per-player Mentality override: an "attacking" CB ventures forward more;
        // a "defensive" striker tracks back. Only applied if the player explicitly overrides
        // the team mentality (skipped when their setting is 'default'/undefined).
        const ment = this._instruction(id, 'mentality');
        if (ment === 'gung-ho')        base *= 1.30;
        else if (ment === 'attacking') base *= 1.15;
        else if (ment === 'defensive') base *= 0.80;
        else if (ment === 'ultra-def') base *= 0.65;
        // 'normal' and 'default'/null → no change

        return base;
    }

    // Clamp a forward's X so they stay behind the last outfield defender.
    _onside(id, x) {
        const h = this._home.get(id);
        if (!h) return x;
        if (id < 100 && h.x >= 60) {
            const line = this.getOffsideLine('player');
            if (line != null) return Math.min(x, line - 2);
        } else if (id >= 100 && h.x <= 40) {
            const line = this.getOffsideLine('cpu');
            if (line != null) return Math.max(x, line + 2);
        }
        return x;
    }

    // The player's LINE ANCHOR — where his formation slot sits right now, given
    // the team's vertical line (the eased _push accordion, shared by role via
    // _pushMult so the block stays compact) plus any tactical arrow, capped by
    // the offside line. This is the single "home" everything positions around:
    // the in-possession model (_positioningTarget) optimises a spot near it, and
    // the defensive intents leash to it. No phase-delta / preset layers.
    _targetPos(id) {
        const h = this._home.get(id);
        if (!h) return null;
        const team   = id < 100 ? 'player' : 'cpu';
        const push   = this._push[team];
        const offset = push * this._pushMult(id);
        let x = id < 100 ? h.x + offset : h.x - offset;
        let y = h.y;

        // CM 01/02-style movement arrow: the player effectively takes a new tactical position,
        // running toward the arrow's destination. This is a strong effect — the player should
        // visibly spend most of their time near the arrow's target, especially during attacks.
        // A "forward" arrow on a CM lets them play like an AM; "back" turns a wide-mid into a
        // wing-back, etc. Player team attacks +x; CPU attacks −x.
        const arrow = this._instruction(id, 'arrow');
        if (arrow) {
            const fwdSign = team === 'player' ? 1 : -1;
            const LEN = 22, DIAG = 16;
            const arrowOffsets = {
                'forward':        { dx:  LEN  * fwdSign, dy:  0    },
                'back':           { dx: -LEN  * fwdSign, dy:  0    },
                'left':           { dx:  0,              dy: -LEN  },
                'right':          { dx:  0,              dy:  LEN  },
                'forward-left':   { dx:  DIAG * fwdSign, dy: -DIAG },
                'forward-right':  { dx:  DIAG * fwdSign, dy:  DIAG },
                'back-left':      { dx: -DIAG * fwdSign, dy: -DIAG },
                'back-right':     { dx:  DIAG * fwdSign, dy:  DIAG },
            };
            const a = arrowOffsets[arrow];
            if (a) {
                // Baseline 75 % shift even at rest, full + extra when team is committed forward.
                // This makes the new role the player's *default* position, not a small nudge.
                const intensity = push > 0
                    ? 0.85 + 0.25 * Math.min(1, push / 6)   // 0.85 → 1.10
                    : 0.55;                                  // even on defence, still leans toward arrow
                x += a.dx * intensity;
                y += a.dy * intensity;
            }
        }

        // FWDs' target position is bounded by the offside line.
        x = this._onside(id, x);
        return { x: this._clamp(x), y: this._clamp(y) };
    }

    // DEPRECATED — was a second writer that snapped players to their pushed
    // home each event, fighting the agent step. Team shape is now driven purely
    // by the _push PARAMETER (read by _targetPos + the accordion in
    // _agentOffBallStep), so reshaping is the agent's job. Kept as an inert
    // no-op so any stray call can never write positions again.
    _reshape(_team, _ms = 650) { /* no-op: shape is a parameter, not a write */ }

    // Nudge the team vertical-shift PARAMETER. _push is read by _targetPos and
    // the accordion in _agentOffBallStep, which move the players themselves —
    // we no longer _reshape (directly write positions) here. (The continuous
    // accordion eases _push toward its phase target each tick, so this is just
    // a small transient bump on an event.)
    _applyPush(team, delta) {
        const opp = team === 'player' ? 'cpu' : 'player';
        this._push[team] = Math.max(-24, Math.min(30, this._push[team] + delta));
        this._push[opp]  = Math.max(-24, Math.min(30, this._push[opp]  - delta * 0.45));
    }

    // ─── Idle drift ───────────────────────────────────────────────────────────────

    // Returns true for players with a wide home position (LM/RM/LB/RB/LWB/RWB by y location)
    _isWide(id) {
        const h = this._home.get(id);
        return h && (h.y < 28 || h.y > 72);
    }

    // Wingers: wide AND in the forward third (LW/RW, wide forwards in 343/433/352).
    // Full-backs and wide mids are wide but not forward, so they don't qualify.
    _isWinger(id) {
        const h = this._home.get(id);
        if (!h) return false;
        const wide    = h.y < 28 || h.y > 72;
        const forward = id < 100 ? h.x >= 55 : h.x <= 45;
        return wide && forward;
    }

    // ════════════════════════════════════════════════════════════════════
    //  Agent-based off-ball movement — part of the V5 walker.
    //  The walker (V5) drives this step on its own cadence via
    //  _agentOffBallStep() while it owns the on-ball / event side. It is NOT
    //  a standalone drift-engine version: when the walker mounts it suspends
    //  MatchFlow's autonomous movers (_suspendAutoMovers) and calls this from
    //  its unified per-player tick instead, so one engine moves all 22
    //  players — the carrier through events, the others through these intents.
    //  Each non-carrier outfielder evaluates a menu of movement intents and
    //  steers toward the best, weighted by his personal movement DNA
    //  (attributes), team tactics, and the current phase. The GK is left to
    //  _gkTick; the ball-carrier is left to the walker's event decisions.
    // ════════════════════════════════════════════════════════════════════

    // Movement effort (jog/run/sprint) per off-ball intent — feeds the speed
    // model so chases/runs are flat-out while holding shape is a jog.
    static AGENT_EFFORT = {
        RUN_IN_BEHIND: 'sprint', RUN_CHANNEL: 'sprint', OVERLAP: 'sprint', CRASH_BOX: 'sprint',
        PRESS_CARRIER: 'sprint', RECOVER_GOALSIDE: 'sprint', TRACK_RUNNER: 'sprint',
        SUPPORT_ANGLE: 'run', MARK_MAN: 'run', COVER_SPACE: 'run', DROP_TO_RECEIVE: 'run',
        STRETCH_WIDE: 'run', PUSH_UP: 'run', SHIFT_ACROSS: 'run', PIN_LINE: 'run', DROP_AND_DELAY: 'run',
        HOLD_POSITION: 'jog', HOLD_BLOCK: 'jog',
    };

    // Map each position to a role group for the intent-probability tables.
    static ROLE_GROUP = {
        GK: 'GK', CB: 'CB', LB: 'FB', RB: 'FB', LWB: 'WB', RWB: 'WB',
        CDM: 'CDM', CM: 'CM', CAM: 'CAM', LM: 'WM', RM: 'WM',
        LW: 'W', RW: 'W', ST: 'ST', CF: 'ST',
    };

    // Per-role base % distribution over off-ball intents, per phase
    // (possess / defend). These are the resting tendencies; attributes,
    // tactics, and instructions tilt them at selection time.
    static INTENT_BASE = {
        GK:  { possess: { HOLD_POSITION: 90, SUPPORT_ANGLE: 10 },
               defend:  { HOLD_BLOCK: 85, COVER_SPACE: 15 } },
        CB:  { possess: { HOLD_POSITION: 55, SUPPORT_ANGLE: 25, PUSH_UP: 15, PIN_LINE: 5 },
               defend:  { HOLD_BLOCK: 40, MARK_MAN: 25, COVER_SPACE: 20, DROP_AND_DELAY: 10, PRESS_CARRIER: 5 } },
        FB:  { possess: { STRETCH_WIDE: 25, SUPPORT_ANGLE: 20, HOLD_POSITION: 20, OVERLAP: 20, PUSH_UP: 15 },
               defend:  { HOLD_BLOCK: 30, MARK_MAN: 25, SHIFT_ACROSS: 20, COVER_SPACE: 15, PRESS_CARRIER: 10 } },
        WB:  { possess: { STRETCH_WIDE: 30, OVERLAP: 25, RUN_CHANNEL: 15, SUPPORT_ANGLE: 15, HOLD_POSITION: 15 },
               defend:  { RECOVER_GOALSIDE: 30, MARK_MAN: 25, SHIFT_ACROSS: 20, HOLD_BLOCK: 15, PRESS_CARRIER: 10 } },
        CDM: { possess: { HOLD_POSITION: 40, SUPPORT_ANGLE: 30, DROP_TO_RECEIVE: 20, PUSH_UP: 10 },
               defend:  { COVER_SPACE: 30, PRESS_CARRIER: 25, MARK_MAN: 20, HOLD_BLOCK: 25 } },
        CM:  { possess: { SUPPORT_ANGLE: 30, HOLD_POSITION: 20, DROP_TO_RECEIVE: 15, RUN_CHANNEL: 15, PUSH_UP: 10, CRASH_BOX: 10 },
               defend:  { PRESS_CARRIER: 25, MARK_MAN: 25, SHIFT_ACROSS: 20, RECOVER_GOALSIDE: 15, COVER_SPACE: 15 } },
        CAM: { possess: { RUN_CHANNEL: 25, SUPPORT_ANGLE: 25, DROP_TO_RECEIVE: 20, CRASH_BOX: 15, HOLD_POSITION: 15 },
               defend:  { PRESS_CARRIER: 35, HOLD_BLOCK: 25, RECOVER_GOALSIDE: 25, MARK_MAN: 15 } },
        WM:  { possess: { STRETCH_WIDE: 25, SUPPORT_ANGLE: 20, RUN_CHANNEL: 20, HOLD_POSITION: 15, CRASH_BOX: 10, OVERLAP: 10 },
               defend:  { RECOVER_GOALSIDE: 30, MARK_MAN: 25, SHIFT_ACROSS: 25, PRESS_CARRIER: 20 } },
        W:   { possess: { STRETCH_WIDE: 30, RUN_IN_BEHIND: 25, RUN_CHANNEL: 20, CRASH_BOX: 15, SUPPORT_ANGLE: 10 },
               defend:  { RECOVER_GOALSIDE: 35, PRESS_CARRIER: 25, SHIFT_ACROSS: 20, MARK_MAN: 20 } },
        ST:  { possess: { RUN_IN_BEHIND: 30, CRASH_BOX: 20, PIN_LINE: 20, SUPPORT_ANGLE: 15, RUN_CHANNEL: 15 },
               defend:  { PRESS_CARRIER: 50, HOLD_BLOCK: 30, COVER_SPACE: 20 } },
    };

    // Per-intent drivers: attributes that raise its weight + the per-player
    // instruction key that boosts it.
    static INTENT_DRIVERS = {
        HOLD_POSITION:    { attrs: ['positioning'], instr: null },
        SUPPORT_ANGLE:    { attrs: ['decisions', 'vision'], instr: 'holdUpBall' },
        DROP_TO_RECEIVE:  { attrs: ['creativity', 'vision'], instr: 'freeRole' },
        RUN_IN_BEHIND:    { attrs: ['offTheBall', 'pace', 'anticipation'], instr: 'forwardRuns' },
        RUN_CHANNEL:      { attrs: ['offTheBall', 'acceleration'], instr: 'forwardRuns' },
        OVERLAP:          { attrs: ['pace', 'stamina', 'workRate'], instr: 'forwardRuns' },
        STRETCH_WIDE:     { attrs: ['pace'], instr: null },
        PUSH_UP:          { attrs: ['positioning', 'stamina'], instr: null },
        CRASH_BOX:        { attrs: ['offTheBall', 'anticipation', 'heading'], instr: 'getInBox' },
        PIN_LINE:         { attrs: ['strength', 'positioning'], instr: null },
        HOLD_BLOCK:       { attrs: ['positioning', 'concentration'], instr: null },
        PRESS_CARRIER:    { attrs: ['workRate', 'aggression', 'determination', 'anticipation'], instr: null },
        MARK_MAN:         { attrs: ['marking', 'positioning', 'concentration'], instr: null },
        COVER_SPACE:      { attrs: ['positioning', 'decisions'], instr: null },
        TRACK_RUNNER:     { attrs: ['anticipation', 'pace', 'concentration'], instr: null },
        DROP_AND_DELAY:   { attrs: ['positioning', 'composure'], instr: null },
        SHIFT_ACROSS:     { attrs: ['positioning', 'stamina'], instr: null },
        RECOVER_GOALSIDE: { attrs: ['pace', 'workRate', 'determination'], instr: null },
    };

    // Broad category each intent belongs to. The situation picks the category
    // (near-deterministically); the role/attributes pick the intent within it.
    static INTENT_CATEGORY = {
        RUN_IN_BEHIND: 'ATTACK', RUN_CHANNEL: 'ATTACK', OVERLAP: 'ATTACK',
        CRASH_BOX: 'ATTACK', PIN_LINE: 'ATTACK',
        SUPPORT_ANGLE: 'SUPPORT', DROP_TO_RECEIVE: 'SUPPORT', HOLD_POSITION: 'SUPPORT',
        STRETCH_WIDE: 'SUPPORT', PUSH_UP: 'SUPPORT',
        HOLD_BLOCK: 'DEFEND', PRESS_CARRIER: 'DEFEND', MARK_MAN: 'DEFEND',
        COVER_SPACE: 'DEFEND', TRACK_RUNNER: 'DEFEND', DROP_AND_DELAY: 'DEFEND',
        SHIFT_ACROSS: 'DEFEND', RECOVER_GOALSIDE: 'DEFEND',
    };

    // Short codes for the debug over-head intent labels.
    static INTENT_CODE = {
        RUN_IN_BEHIND: 'RUN', RUN_CHANNEL: 'CHN', OVERLAP: 'OVL', CRASH_BOX: 'BOX', PIN_LINE: 'PIN',
        SUPPORT_ANGLE: 'SUP', DROP_TO_RECEIVE: 'DRP', HOLD_POSITION: 'HLD', STRETCH_WIDE: 'WID', PUSH_UP: 'PSH',
        HOLD_BLOCK: 'BLK', PRESS_CARRIER: 'PRS', MARK_MAN: 'MRK', COVER_SPACE: 'COV',
        TRACK_RUNNER: 'TRK', DROP_AND_DELAY: 'DLY', SHIFT_ACROSS: 'SFT', RECOVER_GOALSIDE: 'REC',
    };

    // Per-role lean toward attacking (−1 deep … +1 advanced) — tilts the
    // ATTACK-vs-SUPPORT category split on top of the team's attackUrge.
    static ROLE_ATTACK_LEAN = {
        GK: -1, CB: -0.65, FB: -0.1, WB: 0.2, CDM: -0.4, CM: 0.0,
        CAM: 0.25, WM: 0.15, W: 0.4, ST: 0.5,
    };

    static AGENT_TUNING = {
        supportDist:    13,   // ideal distance from carrier when offering support
        runDepth:       11,   // how far past the offside line a RUN_BEHIND aims
        dropDepth:       8,   // how far a DROP_TO_RECEIVE pulls back
        pressRange:     18,   // only PRESS if within this of the carrier
        pressStandoff:   3,   // jockey this far goalside of the carrier (don't overlap)
        coverDepth:      9,   // how far behind a presser a coverer sits
        markRange:      16,   // only MARK an opponent within this distance
        hysteresisBase:  4,   // utility margin a repeat intent gets (× discipline)
        openSpaceUnit:  22,   // distance to nearest opponent that reads as "open"
        transitionMs: 1500,   // turnover reaction window
        scrambleGuard: 1800,  // don't re-arm the transition window faster than this
                              // (stops a possession scramble looping counterpress)
        stunMs:        800,   // a just-dispossessed player is "out of action"
                              // (recovering / off-balance) and makes no off-ball
                              // decision for this long — wall-clock, _ms-scaled.
        leashBase: { GK: 6, CB: 7, LB: 12, RB: 12, LWB: 16, RWB: 16,
                     CDM: 12, CM: 16, CAM: 20, LM: 18, RM: 18,
                     LW: 22, RW: 22, ST: 20, CF: 20 },
    };

    // Precompute a per-player movement profile from attributes + role.
    // Called from setPlayerInfo (match start + every substitution). Each
    // field is normalised 0..1 so intent scoring is attribute-driven but
    // bounded. This is "his own way of thinking" as a reusable vector.
    _buildAgentDNA() {
        this._agentDNA = {};
        const info = this._playerInfo || {};
        const norm = v => Math.max(0, Math.min(1, v / 100));
        for (const key in info) {
            const p = info[key];
            if (!p) continue;
            const id   = Number(key);
            const a    = k => Number(p[k]) || 60;          // attribute, default 60
            const role = p.position || 'CM';
            const free = p.instructions?.freeRole === 'yes';
            const leashBase = MatchFlow.AGENT_TUNING.leashBase[role] ?? 14;
            const wide = ['LW','RW','LM','RM','LWB','RWB','LB','RB'].includes(role);
            this._agentDNA[id] = {
                role,
                discipline:   norm((a('positioning') + (100 - a('creativity'))) / 2),
                runTendency:  norm((a('offTheBall') + a('pace') + a('anticipation')) / 3),
                supportAngle: norm((a('decisions') + a('vision')) / 2),
                gamble:       norm(50 + a('creativity') - a('decisions')),
                pressDrive:   norm((a('determination') + a('anticipation')) / 2),
                widthLove:    wide ? 0.9 : 0.2,
                leash:        leashBase * (free ? 1.6 : 1.0),
            };
        }
    }

    // The ball's ANTICIPATED position for off-ball reasoning. When the ball is
    // travelling on its own — a pass / long ball in flight to a known receiver,
    // or a struck/loose ball (shot, clearance) — off-ball players should read
    // where it's GOING, not where it currently is, so the team shifts toward
    // the destination and bodies converge to meet it / mark the receiver.
    // Returns the CURRENT position when the ball is being dribbled/carried
    // (it travels with the owner — no independent destination) or is idle.
    _ballAnticipated() {
        const cur = this._tickBall || this._ballPos();
        if (!cur) return cur;
        // Explicit destination set by the walker for a ball played to a SPOT
        // rather than a single receiver — a cross into the box, a through ball
        // into space. Highest priority while it's live.
        if (this._ballAimOverride) {
            return { x: this._ballAimOverride.x, y: this._ballAimOverride.y };
        }
        // Pass / long ball in flight — its destination is the receiver.
        if (this._receivingId != null) {
            const rv = this._posAt(this._receivingId) || this._vis(this._receivingId);
            if (rv) return { x: rv.pitchX, y: rv.pitchY };
        }
        // Struck / loose ball — project its current velocity ~0.5 s ahead.
        const b = this._walker?.ball;
        if (b?.physics) {
            return {
                x: this._clamp(cur.x + (b.physics.vx || 0) * 0.5),
                y: this._clamp(cur.y + (b.physics.vy || 0) * 0.5),
            };
        }
        return cur;
    }

    // Lane interception. Given a player at `v` and a ball travelling `from`→
    // `dest`, returns the point on that lane he should step to IF he can get
    // there before the ball passes — else null. The foot of the perpendicular
    // from the player onto the lane is the cut point; he can make it only if
    // his sideways step is short relative to the ball's run to that point
    // (the ball moves ~2× a sprinting player, so perp must be < ~0.5× ballRun).
    _interceptTarget(v, from, dest) {
        const ax = from.x, ay = from.y;
        const dx = dest.x - ax, dy = dest.y - ay;
        const len2 = dx * dx + dy * dy;
        if (len2 < 9) return null;                 // lane < 3u — not a real flight
        let t = ((v.pitchX - ax) * dx + (v.pitchY - ay) * dy) / len2;
        if (t <= 0.04) return null;                // foot behind the ball — too late
        t = Math.min(1, t);
        const fx = ax + t * dx, fy = ay + t * dy;  // foot of perpendicular on lane
        const perp = Math.hypot(v.pitchX - fx, v.pitchY - fy);
        if (perp > 12) return null;                // too far off the lane to reach
        const ballRun = Math.hypot(fx - ax, fy - ay);
        if (perp > ballRun * 0.5) return null;     // ball gets there first
        return { x: this._clamp(fx), y: this._clamp(fy) };
    }

    // ── Off-ball positioning utility (DPR: computes a target; the single
    //    agent writer moves the player) ───────────────────────────────────
    // Each in-possession off-ball player scores a few candidate spots and
    // moves toward the best by three objectives: REDUCE HIS PRESSURE (be open),
    // INCREASE ZONE STRENGTH (occupy where the opponent is thin / overload),
    // and ALIGN WITH TEAM INTENT (the more we attack, the more it weights
    // threat + role end-product). Forwards weight a clean SHOT, wide players a
    // clean CROSS. Leash-bounded so shape holds.
    _nearestOppDistAt(x, y, team) {
        const oppSide = team === 'player' ? 'cpu' : 'player';
        let best = 99;
        for (const id of this._outfield(oppSide)) {
            const p = this._vis(id); if (!p) continue;
            const d = Math.hypot(p.pitchX - x, p.pitchY - y);
            if (d < best) best = d;
        }
        return best;
    }
    _shotValueAt(x, y, dir, offside) {
        const goalX = dir > 0 ? 100 : 0;
        const dist = Math.hypot(goalX - x, 50 - y);
        let onside = 1;
        if (offside != null) onside = (dir > 0 ? x <= offside + 1 : x >= offside - 1) ? 1 : 0.15;
        const central = 1 - Math.min(1, Math.abs(y - 50) / 30);   // shooting angle
        return Math.exp(-dist / 14) * (0.4 + 0.6 * central) * onside;
    }
    _crossValueAt(x, y, dir) {
        const adv  = dir > 0 ? x / 100 : (100 - x) / 100;          // toward opp byline
        const wide = Math.min(1, Math.abs(y - 50) / 42);           // 1 at touchline
        return Math.max(0, (adv - 0.55) / 0.45) * wide;            // only advanced + wide
    }
    // How clear the passing lane A→B is of `team`'s opponents (0 blocked … 1
    // clear). Used so off-ball players move to where they're actually PASSABLE
    // to, not just to open grass. Cheap: nearest opponent's perpendicular
    // distance to the segment, considering only opponents between A and B.
    _laneOpen(ax, ay, bx, by, team) {
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
        if (len2 < 1) return 1;
        const oppSide = team === 'player' ? 'cpu' : 'player';
        let minPerp = 99;
        for (const oid of this._outfield(oppSide)) {
            const p = this._vis(oid); if (!p) continue;
            const t = ((p.pitchX - ax) * dx + (p.pitchY - ay) * dy) / len2;
            if (t < 0.1 || t > 1.05) continue;                    // only between carrier and target
            const perp = Math.hypot(p.pitchX - (ax + dx * t), p.pitchY - (ay + dy * t));
            if (perp < minPerp) minPerp = perp;
        }
        return Math.max(0, Math.min(1, minPerp / 4));             // <4u → blocked, ≥4u → clear
    }
    // The off-ball objective — same currency as on-ball decisions (the walker's
    // value core V / λ). A spot is good if it RAISES TEAM POSSESSION VALUE:
    //   • SUPPORT — being a passing option for the carrier: completion × V(here)
    //     − λ·risk. This is literally _actionValue for a pass to this spot, so
    //     "move to be passable to" is judged the same as the carrier judging the
    //     pass. Dominant near the ball; fades when unreachable.
    //   • THREAT — V(here): occupying a spot the team can play into / that's
    //     dangerous. Pulls each player to the front of his zone in attack.
    //   • ROLE PRIOR + SPACING — a loose pull to the formation slot (the hard
    //     leash in _positioningTarget keeps real shape) and anti-clustering.
    // Offside/space/end-product all fall out of V, so no separate terms.
    //   info = { home, leash, carrier, mates }
    _positionUtility(x, y, ctx, info) {
        const { home, leash, carrier, mates } = info;
        const dir = ctx.dir, side = ctx.team, oppSide = side === 'player' ? 'cpu' : 'player';
        const att = ctx.attackUrge ?? 0.5;
        const L = leash || 14;
        const w = this._walker;
        const V = (xx, yy, s) => (w?._V ? w._V(xx, yy, s) : 0);
        const lam = w?._lambda ? w._lambda(side) : 1;

        // THREAT — value of occupying this spot.
        const threat = V(x, y, side);

        // SUPPORT — value of being a passing option here (same currency as a pass).
        let support = 0;
        if (carrier) {
            const d = Math.hypot(x - carrier.x, y - carrier.y);
            const reach = d < 4 ? 0.2 : d <= 28 ? 1 : Math.max(0, 1 - (d - 28) / 18);
            const c = this._laneOpen(carrier.x, carrier.y, x, y, side) * reach;
            support = Math.max(0, c * V(x, y, side) - lam * (1 - c) * V(x, y, oppSide));
        }

        // ROLE PRIOR (loose, asymmetric: roaming forward is cheap) + anti-cluster.
        const advX = dir > 0 ? x : 100 - x, advHomeU = dir > 0 ? home.x : 100 - home.x;
        const range = (advX >= advHomeU - 1) ? L * 1.8 : L * 0.55;
        const shape = 1 - Math.min(1, Math.hypot(x - home.x, y - home.y) / range);
        let crowd = 0;
        if (mates) for (const m of mates) { const dd = Math.hypot(x - m.x, y - m.y); if (dd < 11) crowd += (11 - dd) / 11; }
        const spacing = Math.max(0, 1 - crowd * 0.6);

        // support + threat carry V-scale values (~0..0.4) → weighted up so they
        // dominate the dimensionless priors. Attack intent tilts toward them.
        return (3.0 + att * 2.0) * support
             + (2.2 + att * 2.0) * threat
             + 0.45 * shape
             + 0.40 * spacing;
    }

    // Lively off-ball movement: a STICKY, randomised, forward-biased run offset
    // that makes attackers drift into varied positions during a team attack
    // rather than sitting on the utility optimum. It's committed for a short
    // window (then re-rolled) so it reads as a purposeful run, not per-tick
    // jitter. Magnitude grows with attackUrge, the player's eagerness
    // (runTendency) and how advanced his role is — so forwards/wingers roam
    // freely, midfielders less, and defenders barely (the back line stays
    // compact). Returns {dx,dy} to shift the positioning anchor by.
    _offBallRun(id, dna, ctx, home) {
        const clear = () => { if (this._runBias) this._runBias[id] = null; return { dx: 0, dy: 0 }; };
        if (!ctx.inPossession) return clear();
        const att = ctx.attackUrge ?? 0.5;
        if (att < 0.4) return clear();                       // only during a genuine attack
        const dir  = ctx.dir;
        const ownX = dir > 0 ? home.x : 100 - home.x;        // 0 own goal … 100 opp goal
        const roleF = ownX > 62 ? 1.0 : ownX > 45 ? 0.6 : 0.15;   // fwd / advanced mid / defender
        const now = performance.now();
        let r = (this._runBias ||= {})[id];
        if (!r || now >= r.until) {
            const eager = dna?.runTendency ?? 0.5;
            const band  = (att - 0.4) / 0.6;                 // 0..1 across the attack range
            // Each window the player either makes a RUN or takes a breather
            // (COOL DOWN — holds position). Eager players in a strong attack run
            // more often; everyone gets rest spells between bursts so they don't
            // sprint about non-stop.
            const pRun = Math.min(0.85, 0.25 + band * 0.35 + (eager - 0.5) * 0.5);
            if (Math.random() < pRun) {                      // RUN — a forward burst
                const amp = (4 + band * 9) * roleF * (0.6 + eager * 0.8);
                const fwd = Math.random();                   // forward magnitude
                const lat = Math.random() * 2 - 1;           // lateral direction
                const dx = dir * amp * (0.45 + 0.55 * fwd);  // always biased forward
                const dy = amp * lat * 0.7;
                r = this._runBias[id] = { dx, dy, until: now + this._ms(800 + Math.random() * 900) };
            } else {                                         // COOL DOWN — hold / recover
                r = this._runBias[id] = { dx: 0, dy: 0, until: now + this._ms(1100 + Math.random() * 1600) };
            }
        }
        return { dx: r.dx, dy: r.dy };
    }

    // THE single off-ball positioning model (in possession). One relational
    // objective, one tuning surface (the weights in _positionUtility):
    //   • support the carrier (open passing options around the ball),
    //   • spread out (anti-cluster), occupy/exploit space, end-product,
    //   • formation as a loose leash + a hard leash to keep team shape.
    // Candidates: the player's current spot, his (run-biased) home anchor, a
    // ring around it, supporting spots around the CARRIER, and danger anchors.
    // Which of `team`'s players are COMMITTED to pressing the opponent carrier.
    // Sticky: a commitment is HELD until the situation changes (the carrier
    // changes, possession flips, or a re-roll window elapses), so pressers don't
    // flicker on/off each tick. Who commits is a CHANCE: team pressing tactics ×
    // the carrier's zone-threat (press harder where it's dangerous) × the
    // player's aggression — rolled for the nearest few when the situation is
    // fresh. Maintained ones that lose the carrier are dropped.
    _pressersFor(team) {
        const owner = this._ballOwner;
        this._pressCommit  ||= {};
        this._pressLastOwner ||= {};
        this._pressRollAt  ||= {};
        const committed = new Set();
        if (owner == null) { return committed; }
        const cv = this._posAt(owner);
        if (!cv) return committed;
        const carrier = { x: cv.pitchX, y: cv.pitchY };
        const now = performance.now();

        // New carrier → the old commitments are moot.
        if (this._pressLastOwner[team] !== owner) {
            for (const id of this._outfield(team)) delete this._pressCommit[id];
            this._pressLastOwner[team] = owner;
            this._pressRollAt[team] = 0;            // force a fresh roll now
        }
        // Maintain valid commitments; drop anyone who's lost the carrier / can't go.
        for (const id of this._outfield(team)) {
            if (!this._pressCommit[id]) continue;
            const p = this._posAt(id);
            if (p && Math.hypot(p.pitchX - carrier.x, p.pitchY - carrier.y) < 32
                && !this._isStunned(id) && !this._walker?._hold?.[id]) committed.add(id);
            else delete this._pressCommit[id];
        }

        // Roll fresh commitments only on a window (sticky in between).
        if (now >= (this._pressRollAt[team] || 0)) {
            this._pressRollAt[team] = now + this._ms(1500);
            const oppOf = team === 'player' ? 'cpu' : 'player';
            const V = (x, y, s) => (this._walker?._V ? this._walker._V(x, y, s) : 0);
            const stakes = Math.min(1, (V(carrier.x, carrier.y, team) + V(carrier.x, carrier.y, oppOf)) / 0.45);
            const cd = this._teamTactics?.[team]?.closingDown || 'standard';
            let base = ({ always: 0.9, standard: 0.6, 'own-half': 0.5, 'stand-off': 0.25 })[cd] ?? 0.6;
            if (cd === 'own-half') {                       // only engage in our own half
                const inOwnHalf = team === 'player' ? carrier.x < 50 : carrier.x > 50;
                if (!inOwnHalf) base *= 0.3;
            }
            const pressChance = Math.min(0.97, base * (0.35 + 0.65 * stakes));
            const want = stakes > 0.6 ? 2 : 1;            // dangerous zone → press in pairs
            const cands = this._outfield(team)
                .map(id => { const p = this._posAt(id); return p ? { id, d: Math.hypot(p.pitchX - carrier.x, p.pitchY - carrier.y) } : null; })
                .filter(Boolean)
                .filter(c => c.d < 26 && !committed.has(c.id) && !this._isStunned(c.id) && !this._walker?._hold?.[c.id])
                .sort((a, b) => a.d - b.d);
            for (const c of cands) {
                if (committed.size >= want) break;
                const pl = this._walker?._playerFromSlot?.(c.id) || {};
                const agg = ((pl.aggression ?? pl.workRate ?? 55) + (pl.anticipation ?? 55)) / 200;
                if (Math.random() < pressChance * (0.6 + 0.8 * agg)) {
                    this._pressCommit[c.id] = owner;
                    committed.add(c.id);
                }
            }
        }
        return committed;
    }

    _positioningTarget(id, v, dna, ctx) {
        const dir = ctx.dir;
        const home = this._targetPos(id) || this._home.get(id) || { x: v.pitchX, y: v.pitchY };
        const role = this._playerInfo?.[id]?.position || 'CM';
        const isFwd  = ['ST', 'CF', 'CAM'].includes(role);
        const isWide = ['LW', 'RW', 'LM', 'RM', 'LWB', 'RWB', 'LB', 'RB'].includes(role);
        const offside = ctx.offsideLine;
        const leash = dna.leash || 14;

        // Who has the ball, and where the teammates are (for support + spacing).
        const ownerId = this._ballOwner;
        const cp = (ownerId != null && ownerId !== id) ? this._posAt(ownerId) : null;
        const carrier = cp ? { x: cp.pitchX, y: cp.pitchY } : null;
        const mates = [];
        for (const mid of this._outfield(ctx.team)) {
            if (mid === id || mid === ownerId) continue;
            const mp = this._posAt(mid);
            if (mp) mates.push({ x: mp.pitchX, y: mp.pitchY });
        }
        const info = { isFwd, isWide, offside, home, leash, carrier, mates };

        // Sticky forward-biased run noise → shift the search anchor (liveliness
        // for players away from the ball). Clamped within the leash of true home.
        const run = this._offBallRun(id, dna, ctx, home);
        let aX = home.x + run.dx, aY = home.y + run.dy;
        const ad = Math.hypot(aX - home.x, aY - home.y);
        if (ad > leash) { const k = leash / ad; aX = home.x + (aX - home.x) * k; aY = home.y + (aY - home.y) * k; }
        const anchor = { x: this._clamp(aX), y: this._clamp(aY) };

        const cands = [{ x: v.pitchX, y: v.pitchY }, { x: anchor.x, y: anchor.y }];
        const R = Math.min(leash, 13);
        for (let a = 0; a < 8; a++) { const ang = a * Math.PI / 4; cands.push({ x: anchor.x + Math.cos(ang) * R, y: anchor.y + Math.sin(ang) * R }); }

        // SUPPORTING spots around the carrier (a few angles + one ahead of him).
        // Out-of-leash ones are rejected below, so only players who can actually
        // reach support do — the rest occupy space.
        if (ctx.inPossession && carrier) {
            const baseAng = Math.atan2(v.pitchY - carrier.y, v.pitchX - carrier.x);
            for (const off of [-0.6, 0, 0.6]) {
                cands.push({ x: carrier.x + Math.cos(baseAng + off) * 14, y: carrier.y + Math.sin(baseAng + off) * 14 });
            }
            cands.push({ x: carrier.x + dir * 15, y: v.pitchY });   // run ahead of the ball
        }

        const att = ctx.attackUrge ?? 0.5;
        if (ctx.inPossession && att > 0.35) {        // attacking — add danger anchors
            const goalX = dir > 0 ? 100 : 0;
            if (isFwd)  cands.push({ x: goalX - dir * 6, y: 44 }, { x: goalX - dir * 6, y: 56 }, { x: goalX - dir * 11, y: 50 }, { x: goalX - dir * 17, y: 50 });
            if (isWide) { const wy = home.y < 50 ? 12 : 88; cands.push({ x: goalX - dir * 3, y: wy }, { x: goalX - dir * 13, y: wy }, { x: goalX - dir * 9, y: 50 }); }
        }

        let best = cands[0], bestU = -Infinity;
        for (const c of cands) {
            const cx = this._clamp(c.x), cy = this._clamp(c.y);
            if (Math.hypot(cx - home.x, cy - home.y) > leash * 1.05) continue;   // hard leash → team shape
            const u = this._positionUtility(cx, cy, ctx, info);
            if (u > bestU) { bestU = u; best = { x: cx, y: cy }; }
        }
        return best;
    }

    _agentOffBallStep() {
        // Post-goal return phase owns all movement — don't let ball-relative
        // off-ball logic fight the jog-back to kickoff positions.
        // Suspended phases — off-ball players just WAIT, no decision work:
        //   _restart  → post-goal return-to-position
        //   _deadball → a set-piece is being set up / taken (free kick, goal
        //               kick, etc.). The taker is scripted; everyone else holds
        //               until play resumes, so we skip the whole agent sweep.
        if (this._walker?._restart || this._walker?._deadball) return;
        const ball = this._tickBall || this._ballPos();
        if (!ball) return;
        // Tag every move this step issues as the legitimate 'agent' writer
        // (single-writer guard). Cleared at the end of the sweep.
        if (this._walker) this._walker._moveSource = 'agent';
        // Where the ball is HEADED (pass destination / struck-ball lead),
        // used so the team and keeper anticipate rather than chase. Equals the
        // current position for dribbles / idle balls.
        const ballAim = this._ballAnticipated() || ball;

        // Smoothed ball position for KEEPER positioning only. The raw ball
        // jumps around mid-flight (passes, shots) and the step re-runs every
        // beat + on every event, so a keeper tracking the raw ball darts about
        // erratically. An exponential moving average makes him track the
        // general thrust of play instead — he reads the game, he doesn't chase
        // the ball. (Reactive shot-saves are handled separately in _evShot.)
        const gkBall = this._gkBallSmooth
            ? (this._gkBallSmooth = {
                x: this._gkBallSmooth.x + (ballAim.x - this._gkBallSmooth.x) * 0.22,
                y: this._gkBallSmooth.y + (ballAim.y - this._gkBallSmooth.y) * 0.22,
              })
            : (this._gkBallSmooth = { x: ballAim.x, y: ballAim.y });

        const ownerTeam = (this._ballOwner != null)
            ? (this._ballOwner < 100 ? 'player' : 'cpu') : null;

        // Transition window — detect a change of possession. The window
        // is only (re)armed when possession has been settled for a moment
        // (> scrambleGuard since the last arming). Without this guard a
        // loose scramble — possession flipping every few hundred ms — would
        // re-arm counterpress every tick and lock two players onto the ball
        // in a perpetual challenge loop.
        const now = performance.now();
        if (ownerTeam && ownerTeam !== this._agentLastOwnerTeam) {
            if (!this._agentTurnoverMs ||
                (now - this._agentTurnoverMs) > this._ms(MatchFlow.AGENT_TUNING.scrambleGuard)) {
                this._agentTurnoverMs = now;
                this._agentWonTeam    = ownerTeam;
            }
            this._agentLastOwnerTeam = ownerTeam;
        }
        const inTransition = this._agentTurnoverMs &&
            (now - this._agentTurnoverMs) < this._ms(MatchFlow.AGENT_TUNING.transitionMs);

        ['player', 'cpu'].forEach(team => {
            const dir = team === 'player' ? 1 : -1;
            const inPossession = ownerTeam === team;
            // Anticipated advance — the team shifts toward where the ball is
            // HEADED (e.g. a long ball forward pulls the block up before it
            // even lands), not just where it is now.
            const advance = team === 'player' ? ballAim.x : (100 - ballAim.x);
            let phase;
            if (inPossession)            phase = advance > 58 ? 'attack' : 'build';
            else if (ownerTeam == null)  phase = 'build';                 // loose ball
            else                         phase = advance < 42 ? 'defend' : 'press';

            // Team tactics (set from the test-page panels): mentality shifts
            // the whole shape forward/back via push (mentality), and feed the
            // numeric tactic effects into the intent model.
            const tac = this._tacticEffects(team);

            // ── Team accordion: the whole block slides up/down the pitch ──
            // This is the dominant shape force — without it the formation
            // barely moves and you never see the lines compress. _push is the
            // vertical shift (units) applied to every player's home via
            // _pushMult; here we ease it toward a target set by where the ball
            // is and who has it:
            //   • in possession  → climb as we advance (high line in the
            //                       final third; forwards pin the last line,
            //                       defenders step up toward halfway).
            //   • defending       → drop toward our own box as the opponent
            //                       advances (compact low block).
            // Eased (×0.12) so the block slides rather than snaps. Mentality
            // biases the whole thing forward/back.
            let pushTarget;
            if (inPossession)           pushTarget = (advance - 40) * 0.62;   // adv 85 → +27.9 (capped); starts climbing in own half
            else if (ownerTeam == null) pushTarget = (advance - 50) * 0.20;   // loose ball — mild
            else                        pushTarget = (advance - 55) * 0.50;   // opp deep → strongly −
            pushTarget += (tac.mentality || 0) * 2.5;
            pushTarget = Math.max(-24, Math.min(30, pushTarget));
            // Eased so the block slides rather than snaps — but quick enough
            // (×0.18) that the line is actually high by the time an attack
            // reaches the final third, not still climbing as the move breaks down.
            this._push[team] = (this._push[team] || 0) + (pushTarget - (this._push[team] || 0)) * 0.18;

            // attackUrge (0..1) — how strongly the SITUATION says "attack" vs
            // "keep the ball". Drives the ATTACK-vs-SUPPORT category split in
            // _agentDecide. Out of possession it's irrelevant (category=DEFEND).
            let attackUrge = 0.5;
            if (inPossession) {
                attackUrge = Math.max(0, Math.min(1, (advance - 25) / 55));   // own half→final third
                attackUrge += (tac.mentality || 0) * 0.12;                    // mentality ±0.24
                if (inTransition && this._agentWonTeam === team) attackUrge += 0.25;  // counter
                // Transient SUPPORT PULSE (set by _scheduleSupportRuns on an
                // event) — a brief forward lean so nearby players support the
                // pass / crash the box. Parameter only; the agent makes the run.
                const pulse = this._supportPulse?.[team];
                if (pulse && now < pulse.until) {
                    const boost = (pulse.kind === 'shot' || pulse.kind === 'header' || pulse.kind === 'cross_prep') ? 0.28
                                : (pulse.kind === 'throughBall' || pulse.kind === 'longBall') ? 0.22
                                : 0.16;   // pass / carry
                    attackUrge += boost;
                }
                attackUrge = Math.max(0, Math.min(1, attackUrge));
            }
            (this._teamAttackUrge || (this._teamAttackUrge = {}))[team] = inPossession ? attackUrge : null;

            const ctx = {
                team, dir, ball: ballAim, inPossession, ownerTeam, phase,
                offsideLine: this.getOffsideLine(team),
                push: (this._push[team] || 0) + (tac.pushBias || 0),
                tac, attackUrge,
                inTransition, wonTeam: this._agentWonTeam,
            };

            // COLLECT_LOOSE_BALL — when the ball is loose (a contested phase, no
            // owner), the player(s) best placed AND most willing to graft for it
            // break to collect it; the rest hold shape. Grafting for a loose
            // ball is your job in YOUR third and costs stamina, so willingness =
            // reach × workRate × third-responsibility × condition. A CB chases a
            // loose ball in the defensive third hard; a CF mostly leaves it (low
            // responsibility there) — but pounces on one in the attacking third.
            // The walker's _stepLoose resolves who actually claims it.
            const looseChasers = new Set();
            let looseEffort = 'run';
            if (this._walker?._loose) {
                const oppOf = team === 'player' ? 'cpu' : 'player';
                const V = (xx, yy, s) => (this._walker?._V ? this._walker._V(xx, yy, s) : 0);
                // STAKES = the zone's threat value: our threat if we win it +
                // their threat if they win it. High in EITHER box, low in the
                // middle. Drives urgency (effort) and how many commit.
                const stakes = Math.min(1, (V(ballAim.x, ballAim.y, team) + V(ballAim.x, ballAim.y, oppOf)) / 0.45);
                looseEffort = stakes > 0.6 ? 'sprint' : stakes > 0.3 ? 'run' : 'jog';
                const bx = dir > 0 ? ballAim.x : 100 - ballAim.x;            // 0 own goal … 100 opp
                const ballThird = bx < 33 ? 0 : bx < 67 ? 1 : 2;            // def / mid / att
                const scored = [];
                for (const pid of this._outfield(team)) {
                    if (this._walker?._hold?.[pid] || this._isStunned(pid)) continue;
                    const p = this._posAt(pid); if (!p) continue;
                    const d = Math.hypot(p.pitchX - ballAim.x, p.pitchY - ballAim.y);
                    if (d > 35) continue;                                   // out of realistic reach
                    const home = this._home.get(pid) || { x: p.pitchX, y: p.pitchY };
                    const hx = dir > 0 ? home.x : 100 - home.x;
                    const playerThird = hx < 33 ? 0 : hx < 67 ? 1 : 2;
                    const resp  = Math.max(0.12, 1 - Math.abs(ballThird - playerThird) * 0.45);
                    const pl    = this._walker?._playerFromSlot?.(pid) || {};
                    const wr    = (pl.workRate ?? pl.offTheBall ?? 55) / 100;
                    const cond  = (typeof pl.condition === 'number' ? pl.condition : 80) / 100;
                    const reach = Math.max(0, 1 - d / 35);
                    // …× the zone stakes: a high-value loose ball draws committed
                    // chasers, a midfield nothing-ball barely registers.
                    const score = reach * (0.25 + 0.75 * wr) * resp * (0.55 + 0.45 * cond) * (0.4 + 0.6 * stakes);
                    scored.push({ pid, score, d });
                }
                scored.sort((a, b) => b.score - a.score);
                for (const s of scored) if (s.d < 4) looseChasers.add(s.pid);            // at his feet — take it
                if (!looseChasers.size && scored[0]) looseChasers.add(scored[0].pid);    // else the most willing/able
                if (scored[0] && scored[1] && scored[1].score > 0.30) looseChasers.add(scored[1].pid);  // a 2nd if keen
            }

            // PRESS — who commits to closing the opponent carrier. Tactics gate
            // it, the carrier's zone-threat sets the chance for the nearest
            // players to engage, and the commitment is held until the situation
            // changes (see _pressersFor). Committed pressers go tight and duel.
            const pressers = (!inPossession && ownerTeam) ? this._pressersFor(team) : null;

            this._outfield(team).forEach(id => {
                if (this._walker?._loose && looseChasers.has(id)
                    && !this._walker?._hold?.[id] && !this._isStunned(id)) {
                    // Urgency (effort) set by the zone's stakes: flat-out for a
                    // box loose ball, a jog for a midfield nothing-ball. Real
                    // grafting (run/sprint) costs stamina; a jog barely does.
                    if (looseEffort !== 'jog') this._walker?.drainCondition?.(this._walker._playerFromSlot?.(id), 'chase');
                    this._moveAtPaceV4(id, ballAim.x, ballAim.y, looseEffort);
                    return;
                }
                // Committed presser — go tight to the carrier (not a standoff)
                // and challenge for the ball when close enough.
                if (pressers && pressers.has(id) && !this._walker?._hold?.[id] && !this._isStunned(id)) {
                    const cv = this._posAt(this._ballOwner);
                    if (cv) {
                        const d = Math.hypot(cv.pitchX - this._posAt(id).pitchX, cv.pitchY - this._posAt(id).pitchY);
                        if (d <= 2.4) this._walker?._pressTackle?.(id, this._ballOwner);   // tight → duel
                        else this._moveAtPaceV4(id, cv.pitchX, cv.pitchY, 'sprint');       // close him down
                        return;
                    }
                }
                if (id === this._ballOwner) return;     // event source owns the carrier
                if (id === this._receivingId) return;   // incoming pass — owned by reception
                if (id === this._ballOwner) return;     // event source owns the carrier
                if (id === this._receivingId) return;   // incoming pass — owned by reception
                if (this._scriptedIds.has(id)) return;  // set-piece / scenario owns this id
                if (this._isStunned(id)) return;        // just dispossessed — out of action
                if (this._walker?._hold?.[id]) return;  // stand-still parameter (testing) — 100%
                const goTo = this._walker?._goTo?.[id]; // run-to-target (off the ball) — sprint there
                if (goTo) { this._moveAtPaceV4(id, goTo.x, goTo.y, 'sprint'); return; }

                const v   = this._posAt(id);
                const dna = this._agentDNA?.[id];
                if (!v || !dna) return;

                // Lane interception (defending only). While the opponent has a
                // ball in flight to a spot/receiver, a defender close to its
                // path steps INTO the lane to cut it out instead of holding
                // shape. (The walker's pass resolution already scores lane
                // pursuers from their positions; this makes the off-ball
                // movement match what should be happening.)
                if (!inPossession && (this._receivingId != null || this._ballAimOverride)) {
                    const ic = this._interceptTarget(v, ball, ballAim);
                    if (ic) { this._moveAtPaceV4(id, ic.x, ic.y, 'sprint'); return; }
                }

                const choice = this._agentDecide(id, v, dna, ctx);
                if (!choice) return;

                // WHERE he moves: in possession, the positioning utility (open
                // space + thin zone + threat + a clean shot/cross for fwd/wide);
                // out of possession, the intent's target (defend/cover). HOW he
                // moves (effort) comes from the intent either way. Leash holds
                // shape. (DPR: target only; the single _moveAtPaceV4 writes it.)
                let tx, ty;
                if (ctx.inPossession) {
                    const spot = this._positioningTarget(id, v, dna, ctx);
                    tx = spot.x; ty = spot.y;
                } else {
                    const home = this._targetPos(id) || this._home.get(id) || { x: v.pitchX, y: v.pitchY };
                    tx = this._leashClamp(choice.x, home.x, dna.leash);
                    ty = this._leashClamp(choice.y, home.y, dna.leash);
                }
                this._moveAtPaceV4(id, tx, ty, MatchFlow.AGENT_EFFORT[choice.action] || 'run');
            });

            // GK — an AGENT like everyone else (no longer a deterministic
            // puppet). The depth curve below is the situational PARAMETER (the
            // line he *ought* to take); his attributes turn it into a CHOICE
            // with personality + chance:
            //   • the ideal depth lives at the goal mouth (~4u) unless the team
            //     camps in attack, capped near the penalty-area edge (~16u);
            //   • a committed "posture" (re-rolled on a window) scales it by a
            //     bravery factor — a timid keeper holds his line (<1×), a brave
            //     sweeper edges out (>1×), and FLAIR gives an occasional gamble
            //     to rush well out (and risk being caught);
            //   • POSITIONING adds line error (a poor keeper sits slightly off).
            // It still moves via _moveAtPaceV4 inside the agent step, so it's
            // part of the single-writer model.
            const gkId = team === 'player' ? 0 : 100;
            if (this._walker?._hold?.[gkId]) { /* stand-still parameter — keeper frozen */ }
            else if (!this._scriptedIds.has(gkId)) {
                const gv = this._posAt(gkId);
                if (gv) {
                    const gkAdvance = team === 'player' ? gkBall.x : 100 - gkBall.x;
                    // PARAMETER: the ideal line (6-yd ≈5.5u, spot ≈11u, box ≈16.5u).
                    const idealDepth = Math.max(4, Math.min(16, 4 + Math.max(0, gkAdvance - 35) * 0.18));

                    // DECISION: re-roll a depth posture on a commitment window,
                    // weighted by his attributes — this is "follow by chance".
                    const gkInfo = this._playerInfo?.[gkId] || {};
                    const bravery = gkInfo.rushingOut ?? gkInfo.aggression ?? 45;   // 0..100
                    const flair   = gkInfo.flair ?? 35;
                    let gi = (this._gkIntent ||= {})[gkId];
                    if (!gi || now >= gi.until || this._forceReroll) {
                        const base = 0.6 + bravery / 100 * 0.7;        // 0.6 (timid) … 1.3 (brave)
                        let factor = base * (0.85 + Math.random() * 0.3);  // ±15% — the chance
                        if (Math.random() < flair / 100 * 0.22) factor *= 1.4;  // flair gamble: rush out
                        gi = this._gkIntent[gkId] = { factor, until: now + this._ms(900 + Math.random() * 700) };
                    }
                    const posErr = (1 - (gkInfo.positioning ?? 55) / 100) * 2.5;   // line inaccuracy
                    const depth = Math.max(3, Math.min(22, idealDepth * gi.factor + (Math.random() - 0.5) * posErr));
                    const gkX = team === 'player' ? depth : 100 - depth;
                    const ySpread = 6 + Math.max(0, gkAdvance - 35) * 0.08;
                    const gkY = Math.max(50 - ySpread, Math.min(50 + ySpread,
                        50 + (gkBall.y - 50) * 0.30 + (Math.random() - 0.5) * posErr));
                    const retreat = !inPossession && gkAdvance < 40;   // scramble back vs stroll
                    if (Math.hypot(gkX - gv.pitchX, gkY - gv.pitchY) > 3) {
                        this._moveAtPaceV4(gkId, gkX, gkY, retreat ? 'run' : 'jog');
                    }
                }
            }
        });

        this._renderVisionCones();   // inherited V3 debug overlay
        this._forceReroll = false;   // consumed for this sweep
        if (this._walker) this._walker._moveSource = null;
    }

    // Convert a team's clubhouse-string tactics → numeric modifiers used by
    // the intent model. Pure function of _teamTactics[team].
    _tacticEffects(team) {
        const t = (this._teamTactics && this._teamTactics[team]) || {};
        const ment  = ({ 'ultra-def': -2, defensive: -1, normal: 0, attacking: 1, 'gung-ho': 2 })[t.mentality] ?? 0;
        const press = ({ always: 1.35, standard: 1.0, 'stand-off': 0.55, 'own-half': 0.85 })[t.closingDown] ?? 1.0;
        return {
            mentality:   ment,
            pushBias:    ment * 5,
            pressMul:    press,
            pressOwnHalf: t.closingDown === 'own-half',
            runBias:     t.passing === 'direct' ? 1.4 : t.passing === 'short' ? 0.8 : 1.0,
            supportBias: t.passing === 'short'  ? 1.4 : t.passing === 'direct' ? 0.8 : 1.0,
            manMark:     t.marking === 'man',
            counter:     t.counterAttack === 'yes',
        };
    }

    // ── Team intent ─────────────────────────────────────────────────────
    // The team-level phase, derived from the SAME signals that drive each
    // player's category (possession, ball location, attackUrge, transition,
    // pressing tactic). It's the collective summary; the per-player intents
    // are the individual realisation of it. Returns a short label.
    _teamIntent(team) {
        const ownerTeam = (this._ballOwner != null)
            ? (this._ballOwner < 100 ? 'player' : 'cpu') : null;
        const ball = this._ballPos();
        if (!ball) return ownerTeam === team ? 'BUILD-UP' : 'SHAPE';
        if (ownerTeam == null) return 'LOOSE BALL';

        const advance = team === 'player' ? ball.x : 100 - ball.x;   // 0 own goal … 100 opp goal
        const now = performance.now();
        const transition = this._agentTurnoverMs &&
            (now - this._agentTurnoverMs) < this._ms(MatchFlow.AGENT_TUNING.transitionMs);
        const won = this._agentWonTeam === team;

        if (ownerTeam === team) {
            // In possession.
            if (transition && won && advance > 45) return 'COUNTER-ATTACK';
            const urge = (this._teamAttackUrge && this._teamAttackUrge[team]);
            if (urge != null && urge >= 0.66) return 'ATTACKING';
            if (urge != null && urge >= 0.40) return 'POSSESSION';
            return 'BUILD-UP';
        }
        // Out of possession.
        if (transition && !won) return 'COUNTER-PRESS';
        const cd = (this._teamTactics && this._teamTactics[team] && this._teamTactics[team].closingDown) || 'standard';
        if (cd === 'always' || advance > 58) return 'HIGH PRESS';
        if (cd === 'own-half' || advance < 32) return 'LOW BLOCK';
        return 'MID BLOCK';
    }

    // Attribute factor for an intent: avg of its driver attributes / 60,
    // clamped. Missing attributes default to neutral (60 → 1.0).
    _intentAttrFactor(action, info) {
        const d = MatchFlow.INTENT_DRIVERS[action];
        if (!d || !d.attrs || !d.attrs.length) return 1;
        let sum = 0;
        for (const a of d.attrs) sum += (Number(info && info[a]) || 60);
        return Math.max(0.5, Math.min(1.8, (sum / d.attrs.length) / 60));
    }

    // Tactic factor for an intent (function of _tacticEffects).
    _intentTacticMul(action, ctx) {
        const T = ctx.tac || {};
        switch (action) {
            case 'RUN_IN_BEHIND': case 'RUN_CHANNEL': case 'CRASH_BOX':
            case 'OVERLAP': case 'PUSH_UP': {
                let m = (1 + (T.mentality || 0) * 0.22) * (T.runBias || 1);
                if (ctx.inTransition && ctx.wonTeam === ctx.team && T.counter) m *= 1.6;
                return Math.max(0.2, m);
            }
            case 'HOLD_POSITION': case 'DROP_AND_DELAY':
                return Math.max(0.4, 1 - (T.mentality || 0) * 0.15);
            case 'SUPPORT_ANGLE': case 'DROP_TO_RECEIVE':
                return T.supportBias || 1;
            case 'PRESS_CARRIER': {
                let m = T.pressMul || 1;
                if (ctx.inTransition && ctx.wonTeam !== ctx.team) m *= 1.5;   // counterpress
                return m;
            }
            case 'MARK_MAN':     return T.manMark ? 1.6 : 0.7;
            case 'COVER_SPACE': case 'HOLD_BLOCK': case 'SHIFT_ACROSS':
                return T.manMark ? 0.75 : 1.25;
            default: return 1;
        }
    }

    // Instruction factor: ×1.5 when the matching per-player instruction is set.
    _intentInstrMul(action, id) {
        const d = MatchFlow.INTENT_DRIVERS[action];
        if (!d || !d.instr) return 1;
        const val = this._instruction(id, d.instr);
        if (d.instr === 'forwardRuns') return val === 'often' ? 1.5 : val === 'rarely' ? 0.5 : 1;
        return (val === 'yes' || val === 'often') ? 1.5 : 1;
    }

    // ── Role × intent probability decision ──────────────────────────────
    // Picks an off-ball intent by weighted roulette over the role's base
    // distribution, each weight scaled by the player's attributes, the team
    // tactics, and his instructions. The choice is COMMITTED for ~2 ticks
    // (speed-scaled, so consistent at any match speed; re-rolled on expiry or
    // when an event forces it) so play is probabilistic over time without
    // twitching tick-to-tick. Returns { action, x, y }.
    // Geometric applicability of an intent (0 = impossible / nonsensical,
    // 1 = fully on). Stops a CB rolling "press" and sprinting across the
    // pitch, the whole team swarming the carrier, or runs from far offside.
    _intentApplicable(action, id, v, ctx) {
        const T = MatchFlow.AGENT_TUNING;
        const carrier = this._ballOwner;
        const cv = carrier != null ? this._posAt(carrier) : null;
        switch (action) {
            case 'PRESS_CARRIER': {
                if (!cv) return 0;
                const d = Math.hypot(v.pitchX - cv.pitchX, v.pitchY - cv.pitchY);
                if (d > T.pressRange * 1.4) return 0;
                const rank = this._closenessRank(id, cv, ctx.team);
                return rank === 0 ? 1 : rank === 1 ? 0.35 : 0;   // only the nearest 1–2
            }
            case 'MARK_MAN': case 'TRACK_RUNNER':
                return this._nearestThreat(v, ctx) != null ? 1 : 0;
            case 'COVER_SPACE':
                return (cv && this._teammatePressing(id, cv, ctx.team) != null) ? 1 : 0.5;
            case 'SUPPORT_ANGLE':
                if (!cv) return 0.3;
                return Math.hypot(v.pitchX - cv.pitchX, v.pitchY - cv.pitchY) < 42 ? 1 : 0.3;
            case 'RUN_IN_BEHIND': case 'RUN_CHANNEL': {
                if (ctx.offsideLine == null) return 0.6;
                const onside = ctx.team === 'player' ? v.pitchX <= ctx.offsideLine + 6
                                                     : v.pitchX >= ctx.offsideLine - 6;
                return onside ? 1 : 0.25;
            }
            case 'CRASH_BOX': {
                const adv = ctx.team === 'player' ? ctx.ball.x : 100 - ctx.ball.x;
                return adv > 55 ? 1 : 0.3;
            }
            case 'RECOVER_GOALSIDE': {
                const ahead = (ctx.ball.x - v.pitchX) * ctx.dir;   // negative ⇒ upfield of ball
                return ahead < -6 ? 1 : 0.2;
            }
            default: return 1;
        }
    }

    _agentDecide(id, v, dna, ctx) {
        const group = MatchFlow.ROLE_GROUP[dna.role] || 'CM';
        const phase = ctx.inPossession ? 'possess' : 'defend';
        const base  = (MatchFlow.INTENT_BASE[group] || {})[phase];
        const fallbackAction = ctx.inPossession ? 'HOLD_POSITION' : 'HOLD_BLOCK';
        if (!base) {
            const t = this._agentTargetFor(fallbackAction, id, v, dna, ctx);
            return { action: fallbackAction, x: t.x, y: t.y };
        }

        const now  = performance.now();
        const info = this._playerInfo && this._playerInfo[id];
        const committed = this._agentIntent && this._agentIntent[id];
        const keep = committed && !this._forceReroll &&
                     now < committed.until && base[committed.action] != null &&
                     this._intentApplicable(committed.action, id, v, ctx) > 0;

        let action, category;
        if (keep) {
            action   = committed.action;
            category = committed.category;
        } else {
            // ── Level 1: the SITUATION picks the broad category ──────────
            if (phase === 'defend') {
                category = 'DEFEND';
            } else {
                const lean = MatchFlow.ROLE_ATTACK_LEAN[group] ?? 0;
                const pAttack = Math.max(0.05, Math.min(0.95,
                    (ctx.attackUrge ?? 0.5) + lean * 0.45));
                category = (Math.random() < pAttack) ? 'ATTACK' : 'SUPPORT';
            }

            // ── Level 2: roulette the intent WITHIN that category ────────
            // (role base% × attributes × tactics × applicability). If the
            // category yields nothing applicable for this role, fall back to
            // his whole table so he still acts.
            const roll = (catFilter) => {
                let total = 0; const weights = [];
                for (const a in base) {
                    if (catFilter && MatchFlow.INTENT_CATEGORY[a] !== catFilter) continue;
                    const w = base[a]
                            * this._intentAttrFactor(a, info)
                            * this._intentTacticMul(a, ctx)
                            * this._intentInstrMul(a, id)
                            * this._intentApplicable(a, id, v, ctx);
                    if (w > 0) { weights.push([a, w]); total += w; }
                }
                if (total <= 0) return null;
                let r = Math.random() * total;
                let pick = weights[weights.length - 1][0];
                for (const [a, w] of weights) { r -= w; if (r <= 0) { pick = a; break; } }
                return pick;
            };
            action = roll(category) || roll(null) || fallbackAction;
            category = MatchFlow.INTENT_CATEGORY[action] || category;

            // Commitment window scaled by _speedMult (consistent ~1.6–2.8
            // ticks at any match speed).
            (this._agentIntent || (this._agentIntent = {}))[id] =
                { action, category, until: now + this._ms(800 + Math.random() * 600) };
        }

        const t = this._agentTargetFor(action, id, v, dna, ctx);
        return { action, category, x: t.x, y: t.y };
    }

    // Target position (pitch coords) for a chosen intent. Reuses the geometry
    // from the old menu; new intents add their own. Falls back to the home
    // anchor when context (carrier / offside line / threat) is missing.
    _agentTargetFor(action, id, v, dna, ctx) {
        const T = MatchFlow.AGENT_TUNING;
        const { dir, ball, offsideLine } = ctx;
        const home = this._targetPos(id) || this._home.get(id) || { x: v.pitchX, y: v.pitchY };
        const carrier = this._ballOwner;
        const cv = carrier != null ? this._posAt(carrier) : null;
        const lineFwd = (depth) => offsideLine != null
            ? (ctx.team === 'player' ? offsideLine + depth : offsideLine - depth)
            : v.pitchX + dir * depth;

        switch (action) {
            case 'HOLD_POSITION': case 'HOLD_BLOCK': case 'RECOVER_GOALSIDE':
                return { x: home.x, y: home.y };
            case 'SUPPORT_ANGLE': {
                if (!cv) return { x: home.x + dir * 6, y: home.y };
                const sideSign = (v.pitchY <= cv.pitchY) ? -1 : 1;
                return { x: cv.pitchX + dir * T.supportDist * 0.7,
                         y: cv.pitchY + sideSign * T.supportDist * 0.8 };
            }
            case 'DROP_TO_RECEIVE':
                return { x: v.pitchX - dir * T.dropDepth, y: v.pitchY + (Math.random() - 0.5) * 6 };
            case 'RUN_IN_BEHIND':
                return { x: lineFwd(T.runDepth), y: v.pitchY + (Math.random() - 0.5) * 8 };
            case 'RUN_CHANNEL': {
                const cy = home.y < 50 ? Math.min(home.y + 14, 40) : Math.max(home.y - 14, 60);
                return { x: lineFwd(T.runDepth * 0.8), y: cy };
            }
            case 'OVERLAP':
                return { x: v.pitchX + dir * 12, y: home.y < 50 ? 8 : 92 };
            case 'STRETCH_WIDE':
                return { x: home.x + dir * 4, y: home.y < 50 ? 6 : 94 };
            case 'PUSH_UP':
                return { x: home.x + dir * 8, y: home.y };
            case 'CRASH_BOX':
                return { x: ctx.team === 'player' ? 86 : 14, y: 50 + (Math.random() - 0.5) * 24 };
            case 'PIN_LINE':
                return { x: offsideLine != null ? (ctx.team === 'player' ? offsideLine - 1.5 : offsideLine + 1.5)
                                                : home.x + dir * 10,
                         y: 50 + (Math.random() - 0.5) * 16 };
            case 'PRESS_CARRIER':
                return cv ? { x: cv.pitchX - dir * T.pressStandoff, y: cv.pitchY }
                          : { x: home.x, y: home.y };
            case 'MARK_MAN': case 'TRACK_RUNNER': {
                const m = this._nearestThreat(v, ctx);
                const mv = m != null ? this._posAt(m) : null;
                return mv ? { x: mv.pitchX - dir * 2.5, y: mv.pitchY } : { x: home.x, y: home.y };
            }
            case 'COVER_SPACE': {
                if (cv) {
                    const p = this._teammatePressing(id, cv, ctx.team);
                    const pv = p != null ? this._posAt(p) : null;
                    if (pv) return { x: pv.pitchX - dir * T.coverDepth, y: (pv.pitchY + 50) / 2 };
                }
                return { x: home.x - dir * 4, y: home.y };
            }
            case 'DROP_AND_DELAY':
                return { x: home.x - dir * 6, y: home.y };
            case 'SHIFT_ACROSS':
                return { x: home.x, y: home.y + (ball.y - home.y) * 0.5 };
            default:
                return { x: home.x, y: home.y };
        }
    }

    // ── Agent helpers ───────────────────────────────────────────────────

    // Clamp a target coord to within `leash` of the home anchor, then to pitch.
    _leashClamp(t, anchor, leash) {
        const bounded = Math.max(anchor - leash, Math.min(anchor + leash, t));
        return Math.max(3, Math.min(97, bounded));
    }

    _isAttackerRole(r) { return ['ST', 'CF', 'LW', 'RW', 'CAM'].includes(r); }
    _isMidRole(r)      { return ['CM', 'CAM', 'CDM', 'LM', 'RM'].includes(r); }

    // 0..1 openness of a spot for `team` — distance to the nearest OPPONENT,
    // normalised so AGENT_TUNING.openSpaceUnit reads as fully open.
    _spaceAround(x, y, team) {
        const oppTeam = team === 'player' ? 'cpu' : 'player';
        let nearest = Infinity;
        for (const id of this._ids(oppTeam)) {
            const o = this._posAt(id);
            if (!o) continue;
            const d = Math.hypot(o.pitchX - x, o.pitchY - y);
            if (d < nearest) nearest = d;
        }
        if (!isFinite(nearest)) return 1;
        return Math.max(0, Math.min(1, nearest / MatchFlow.AGENT_TUNING.openSpaceUnit));
    }

    // Rank of `id` among its outfield team by distance to a target visual
    // (0 = closest). Skips the carrier so pressers are ranked among helpers.
    _closenessRank(id, tv, team) {
        const me = this._posAt(id);
        if (!me) return 99;
        const myD = Math.hypot(me.pitchX - tv.pitchX, me.pitchY - tv.pitchY);
        let rank = 0;
        for (const oid of this._outfield(team)) {
            if (oid === id || oid === this._ballOwner) continue;
            const o = this._posAt(oid);
            if (!o) continue;
            if (Math.hypot(o.pitchX - tv.pitchX, o.pitchY - tv.pitchY) < myD) rank++;
        }
        return rank;
    }

    // Nearest in-possession opponent (excluding the carrier) within markRange.
    _nearestThreat(v, ctx) {
        const oppTeam = ctx.ownerTeam;
        if (!oppTeam || oppTeam === ctx.team) return null;
        let best = null, bestD = MatchFlow.AGENT_TUNING.markRange;
        for (const oid of this._outfield(oppTeam)) {
            if (oid === this._ballOwner) continue;        // carrier handled by PRESS
            const o = this._posAt(oid);
            if (!o) continue;
            const d = Math.hypot(o.pitchX - v.pitchX, o.pitchY - v.pitchY);
            if (d < bestD) { bestD = d; best = oid; }
        }
        return best;
    }

    // Is a teammate already pressing this carrier (very close to it)?
    _teammatePressing(id, cv, team) {
        for (const oid of this._outfield(team)) {
            if (oid === id) continue;
            const o = this._posAt(oid);
            if (!o) continue;
            if (Math.hypot(o.pitchX - cv.pitchX, o.pitchY - cv.pitchY) < 6) return oid;
        }
        return null;
    }

    // Carry the ball — usually a forward advance with the ball juggling
    // at the carrier's feet. When facingFwd === false (player just
    // received a long ball / back-pass and is oriented backward), the
    // carry instead becomes a TURNING motion: small forward step plus a
    // larger lateral movement that brings the carrier's facing around
    // toward goal for the next tick. Within ~1.5 s the facingGoal
    // heuristic picks up the new motion vector and the next tick treats
    // them as facing forward.
    //
    // Duration is pace-based — both player and ball animate over the
    // same window computed from distance / paceSpeed. Without this,
    // fast players' carries played at the slow players' rate and the
    // ball lagged behind on the lateral-then-cubic offset.
    _carrierCarryV4(carrierId, team, dir, facingFwd = true) {
        const v = this._vis(carrierId);
        if (!v) return;
        let advance, lateral;
        if (facingFwd === false) {
            // Turn — small forward step, larger lateral movement.
            advance = 2 + Math.random() * 3;
            lateral = (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 5);
        } else {
            // Standard forward carry.
            advance = 7 + Math.random() * 4;
            lateral = (Math.random() - 0.5) * 4;
        }
        const tx = Math.max(3, Math.min(97, v.pitchX + dir * advance));
        const ty = Math.max(4, Math.min(96, v.pitchY + lateral));
        // Pace-based duration so the carry-speed scales with the player's
        // pace attribute, and the ball juggles in lockstep.
        const dist = Math.hypot(tx - v.pitchX, ty - v.pitchY);
        // Carry = running with the ball → unified model with the has-ball penalty.
        const info = this._playerInfo?.[carrierId];
        const ms = Math.max(280, this._runMsFor(info, dist, { effort: 'run', hasBall: true }));
        this._move(carrierId, tx, ty, ms);
        this._animBallJuggle(tx, ty, ms);
    }

    // ─── GK homing ────────────────────────────────────────────────────────────────

    _gkTick() {
        // The V5 walker is the single movement engine — it sweeps both GKs
        // itself in _agentOffBallStep. This legacy homing timer must stand
        // down whenever the walker is mounted, even if its interval somehow
        // survived _suspendAutoMovers; otherwise it fights the sweeper and
        // yanks the keeper back to his line with random jitter.
        if (this._walker) return;
        [[0, 8, 50], [100, 92, 50]].forEach(([id, hx, hy]) => {
            if (this._scriptedIds.has(id)) return;   // scenario script owns this GK
            const v = this._vis(id);
            if (!v) return;
            if (Math.abs(v.pitchX - hx) > 5 || Math.abs(v.pitchY - hy) > 14) {
                this.anim.animateMove(id, v.pitchX, v.pitchY,
                    hx + (Math.random() - 0.5) * 3,
                    hy + (Math.random() - 0.5) * 14, 650);
            }
        });
    }

    // Where a receiver takes his FIRST TOUCH. Reads the local pressure and
    // space around the receiver and returns a target a few units away — into
    // open space, away from the nearest defender, biased in his attacking
    // direction. Good dribblers attack a defender who has space behind him.
    // This is reception-on-the-move, not a dribble (that's the next decision).
    _firstTouchTarget(recvId, rv, team) {
        const fwd = team === 'player' ? 1 : -1;
        const oppTeam = team === 'player' ? 'cpu' : 'player';
        const info = this._playerInfo?.[recvId] || {};
        const drib = info.dribbling ?? info.technique ?? info.agility ?? 60;

        // Nearest defender to the receiver.
        let nv = null, nd = Infinity;
        for (const oid of this._ids(oppTeam)) {
            const ov = this._vis(oid);
            if (!ov) continue;
            const d = Math.hypot(ov.pitchX - rv.pitchX, ov.pitchY - rv.pitchY);
            if (d < nd) { nd = d; nv = ov; }
        }

        let dx, dy, reach;
        if (nv && nd < 15) {
            // Under pressure. Direction away from the defender.
            let ax = rv.pitchX - nv.pitchX, ay = rv.pitchY - nv.pitchY;
            const al = Math.hypot(ax, ay) || 1; ax /= al; ay /= al;
            const defAhead = (nv.pitchX - rv.pitchX) * fwd > 0;
            if (drib >= 72 && defAhead && nd > 5) {
                // Confident dribbler with a defender ahead and room to work —
                // carry AT him to set up the take-on next beat.
                dx = fwd * 0.95;
                dy = (rv.pitchY - nv.pitchY) * 0.06;   // slight shift off his line
                reach = 4 + Math.min(4, (nd - 5) * 0.4);
            } else {
                // Shield / turn away from pressure, leaning forward.
                dx = ax * 0.65 + fwd * 0.55;
                dy = ay * 0.85;
                reach = 2.5 + Math.min(4, nd * 0.25);
            }
        } else {
            // No immediate pressure — open first touch forward into space.
            dx = fwd;
            dy = (Math.random() - 0.5) * 0.5;
            reach = 4 + Math.random() * 3;
        }
        const dl = Math.hypot(dx, dy) || 1;
        return {
            x: this._clamp(rv.pitchX + (dx / dl) * reach),
            y: this._clamp(rv.pitchY + (dy / dl) * reach),
        };
    }

    // ─── Event handlers ───────────────────────────────────────────────────────────

    _evPass({ passer, receiver, team, x, y, lofted = false, blind = false }) {
        if (!team) return;

        // Prefer players near the event zone (x,y) when picking a passer/receiver if the
        // simulator didn't pin specific IDs. This keeps the ball visibly inside the zone.
        const pickByZone = (poolIds) => {
            if (x == null || y == null) return poolIds[Math.floor(Math.random() * poolIds.length)];
            let best = poolIds[0], bestD = Infinity;
            for (const id of poolIds) {
                const v = this._vis(id);
                if (!v) continue;
                const d = Math.hypot(v.pitchX - x, v.pitchY - y);
                if (d < bestD) { bestD = d; best = id; }
            }
            return best;
        };
        const teamIds = this._outfield(team);
        let passId = (passer   != null && this._vis(passer))   ? passer   : pickByZone(teamIds);
        let recvId = (receiver != null && this._vis(receiver)) ? receiver : pickByZone(teamIds.filter(id => id !== passId));
        if (passId == null || recvId == null) return;
        if (passId === recvId) return;

        const pv = this._vis(passId);
        const rv = this._vis(recvId);
        if (!pv || !rv) return;

        // The pass is on its way to recvId — he ABANDONS whatever off-ball plan
        // he had and switches to receiving. While _receivingId is set, the
        // off-ball step skips him (it won't drag him back onto his old run);
        // his movement is owned by the first-touch below until he becomes the
        // carrier and runs the decision tree next tick. The walker clears
        // _receivingId once the pass resolves.
        this._receivingId = recvId;
        if (this._agentIntent) delete this._agentIntent[recvId];

        // The ball might be ANYWHERE when this fires (wherever the
        // last event left it). Snap it to the passer's feet first so
        // every subsequent phase starts from a consistent anchor —
        // otherwise the juggle/strike trajectories drag the ball
        // diagonally across the pitch from the previous spot.
        const passDist = Math.hypot(rv.pitchX - pv.pitchX, rv.pitchY - pv.pitchY);
        const recvInVision = this._isInVisionCone(passId, recvId, team);
        const needsTurn = !recvInVision && passDist > 1;

        // ── PHASE 0: Control touch ─────────────────────────────
        // Ball arcs to passer's feet over ~90 ms base. _animBall
        // cancels any in-flight ball animation (e.g. a lingering
        // travel from the previous event), so this is a clean start.
        const TOUCH_MS = 90;
        this._ballOwner = passId;
        this._animBall(pv.pitchX, pv.pitchY, TOUCH_MS);

        // Record the receiver's pass-receipt context so facingGoal()
        // can classify their orientation (back-to-goal vs facing forward).
        // Captured from the passer's CURRENT position at pass time so the
        // geometry holds even if the receiver moves during the pass.
        this._lastReceivedFrom[recvId] = {
            fromX: pv.pitchX, fromY: pv.pitchY, ts: performance.now(),
        };

        // ── PHASE 1: Turn (only when receiver is out of vision) ─
        // Player dots don't carry an explicit orientation, so the
        // turn reads as a small "plant the feet" step in the
        // receiver's direction. Ball juggles along with the step.
        // Skipped when the receiver is in the passer's 150° cone or
        // the pair is essentially co-located.
        const TURN_MS = 180;
        const turnEndBase = needsTurn ? TOUCH_MS + TURN_MS : TOUCH_MS;
        if (needsTurn) {
            const ux = (rv.pitchX - pv.pitchX) / passDist;   // unit vector
            const uy = (rv.pitchY - pv.pitchY) / passDist;
            const turnX = this._clamp(pv.pitchX + ux * 1.5);
            const turnY = this._clamp(pv.pitchY + uy * 1.5);
            setTimeout(() => {
                this._move(passId, turnX, turnY, TURN_MS);
                this._animBallJuggle(turnX, turnY, TURN_MS);
            }, this._ms(TOUCH_MS));
        }

        // ── PHASE 2: Strike the pass ──────────────────────────
        // Fires once the touch (and optional turn) have landed so the strike
        // starts from the passer's feet, not mid-flight. Ball flight + receiver
        // run are computed below against the shared control point.
        const fireDelay = this._ms(turnEndBase) + 30;
        // Directed FIRST TOUCH (not a dribble event — that's decided next
        // beat). The receiver takes the ball on the move into the least-
        // pressured space rather than a random control wiggle:
        //   • under pressure → turn away from the nearest defender, blended
        //     with his attacking direction;
        //   • a good dribbler facing a defender with room behind → push the
        //     touch AT him to take him on;
        //   • free → an open touch forward into space.
        // The reach scales with available room, and the move spans the ball
        // flight so he's genuinely receiving on the move.
        // CONVERGENCE: the ball and the receiver are sent to the SAME control
        // point (the first-touch spot), so they meet — the ball is NOT played
        // to where the receiver was standing while he steps off elsewhere.
        const touch = this._firstTouchTarget(recvId, rv, team);
        if (blind) {                 // played without facing — looser placement
            touch.x = this._clamp(touch.x + (Math.random() - 0.5) * 7);
            touch.y = this._clamp(touch.y + (Math.random() - 0.5) * 7);
        }
        const ballDist  = Math.hypot(touch.x - pv.pitchX, touch.y - pv.pitchY);
        // Loft ONLY a genuine long ball (a longPass decision) that is also far.
        // A short/medium pass — or any through ball — stays a DRIVEN GROUND ball
        // regardless of distance, so short passes are never chipped into the air.
        const isLongBall = lofted && ballDist > 30;
        // Receiver's run onto the control point at receiving pace.
        const recvDist  = Math.hypot(touch.x - rv.pitchX, touch.y - rv.pitchY);
        const recvRunMs = this._runMsFor(this._playerInfo?.[recvId], recvDist, { effort: 'run' });
        const walker = this._walker || (window.sim && window.sim.walker);

        // Pick how the ball travels and compute its wall-time to the control
        // point. A LONG ball flies under REAL GRAVITY PHYSICS (solved to land
        // on the spot); a SHORT ball is a driven ground tween.
        let ballWallMs, launchBall;
        if (isLongBall && walker?.startBallPhysics) {
            // Projectile solve. The integrator divides dt by _speedMult, so the
            // flight occupies Tp PHYSICS-seconds and Tp·_speedMult WALL-seconds
            // — i.e. it scales with the speed buttons exactly like the tweens
            // (wall = _ms(baseMs)). Solve launch velocities to land ON the
            // control point at Tp:
            //   horizontal (air drag f):  D = v0·Tp − ½·f·Tp²
            //   vertical   (gravity g):    z = 0 at t = 2·vz0/g = Tp
            //   apex:                       g·Tp²/8
            const baseMs = this._ballDurationMs(ballDist, MatchFlow.BALL_LONG_MPS);
            const Tp   = baseMs / 1000;                          // physics-seconds
            const f    = 3;                                      // low air drag (units/s²)
            const v0   = (ballDist + 0.5 * f * Tp * Tp) / Tp;
            const apex = Math.max(3, Math.min(15, ballDist * 0.17));  // pitch-units
            const g    = 8 * apex / (Tp * Tp);
            const vz0  = g * Tp / 2;
            const ux   = (touch.x - pv.pitchX) / (ballDist || 1);
            const uy   = (touch.y - pv.pitchY) / (ballDist || 1);
            ballWallMs = this._ms(baseMs);
            launchBall = () => walker.startBallPhysics(v0 * ux, v0 * uy, {
                vz: vz0, z: 0, gravity: g, friction: f,
                bounceZ: 0.4, bounce: 0.4, minSpeed: 0.3,
                maxMs: ballWallMs + 1000, stopAtPitchExit: false,
            });
        } else {
            const ballFlyMs = this._ballDurationMs(
                ballDist, isLongBall ? MatchFlow.BALL_LONG_MPS : MatchFlow.BALL_AVG_MPS);
            ballWallMs = this._ms(ballFlyMs);
            launchBall = () => this._animBall(touch.x, touch.y, ballFlyMs, isLongBall);
        }

        // CONTROL is established when the LATER of the two arrives. The next
        // event is gated on this (see the returned duration).
        const controlMs = Math.max(ballWallMs, this._ms(recvRunMs));
        setTimeout(() => {
            launchBall();
            this._move(recvId, touch.x, touch.y, recvRunMs);
        }, fireDelay);
        // Glue the ball to the receiver only once he has CONTROLLED it. Kill
        // any in-flight physics first so the frame loop switches to the glued
        // branch. Guarded by the receiving lock so a turnover cancels it.
        setTimeout(() => {
            if (this._receivingId === recvId) {
                this._ballOwner = recvId;
                if (walker?.ball) walker.ball.physics = null;
                walker?.attachBall?.(recvId);
            }
        }, fireDelay + controlMs);

        // Off-ball support runs — without these, every pass moves only
        // two players and the other nine look frozen. Pick 2 teammates
        // (not the passer or receiver) and send them on quick supporting
        // moves: forward overlaps for attackers, retreat/cover for the
        // defending team. Adds constant visible motion alongside the
        // ball, mirroring CM-style "team shape moves with possession".
        this._scheduleSupportRuns(team, { kind: 'pass', anchor: rv, dir: team === 'player' ? 1 : -1 });

        this._applyPush(team, 2.5);

        // Gate the next event on CONTROL: the duration spans the wind-up, the
        // ball flight, AND the receiver reaching the control point — so the
        // walker doesn't fire the receiver's decision until he has actually
        // gathered the ball. (+settle for the touch to register.)
        return fireDelay + controlMs + this._ms(120);
    }

    // Raise a transient SUPPORT PULSE parameter when a major event fires.
    // This used to directly _move 2-3 players (a second writer that fought the
    // agent step); now it only sets a flag. _agentOffBallStep reads the pulse
    // and biases nearby players' decisions forward (support / crash the box),
    // so the AGENTS move themselves — single-writer gamestate.
    //   ctx.kind: 'pass'|'carry'|'longBall'|'throughBall'|'cross_prep' (support),
    //             'shot'|'header' (box-crash), 'turnover' (handled by transition).
    _scheduleSupportRuns(team, ctx) {
        if (!ctx) return;
        const anchor = ctx.anchor || this._ballPos();
        if (!anchor) return;
        const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        (this._supportPulse || (this._supportPulse = {}))[team] = {
            kind: ctx.kind || 'pass',
            anchor: { x: anchor.pitchX ?? anchor.x, y: anchor.pitchY ?? anchor.y },
            until: now + this._ms(900),
        };
    }

    _evGoal({ scorer, team }) {
        if (!team) return;
        // CELEBRATION ONLY. The ball is already in the net — _evShot flew it
        // there. This event must NOT re-animate the strike (the old version
        // snapped the ball back to the scorer's feet and fired it in a second
        // time, which read as the ball teleporting after the goal). Leave the
        // ball where it landed; just choreograph the celebration.
        this._ballOwner = null;

        const dir = team === 'player' ? 1 : -1;
        // The scorer wheels away toward an attacking-end corner (random side).
        const cornerX = team === 'player' ? 90 : 10;
        const cornerY = Math.random() < 0.5 ? 14 : 86;

        let scorerRunMs = 0;
        if (scorer != null && this._vis(scorer)) {
            const sv = this._vis(scorer);
            const dist = Math.hypot(cornerX - sv.pitchX, cornerY - sv.pitchY);
            scorerRunMs = Math.max(700, Math.min(1150, dist * 22));
            this._move(scorer, cornerX, cornerY, scorerRunMs);
        }

        // Teammates peel off to mob the scorer near the corner.
        setTimeout(() => {
            this._outfield(team).filter(id => id !== scorer)
                .sort(() => Math.random() - 0.5).slice(0, 3)
                .forEach(id => this._move(id,
                    cornerX + (Math.random() - 0.5) * 20,
                    cornerY + (Math.random() - 0.5) * 16,
                    800 + Math.random() * 500));
        }, 240);

        // Conceding side slumps / resets shape; scoring side pushed up. _push
        // is a parameter the restart jog-back + agent step read (no direct
        // _reshape write).
        const opp = team === 'player' ? 'cpu' : 'player';
        this._push[opp]  = -8;
        this._push[team] =  4;

        // Kickoff is the V5 walker's job — it fires walker.kickoff(oppTeam)
        // the instant this promise resolves. Cover the longest celebration
        // chain (scorer run, or the delayed mobbing) so the restart starts
        // after the celebration lands rather than cutting through it.
        return Math.max(this._ms(scorerRunMs), 240 + this._ms(1300)) + 60;
    }

    // CM 03/04-style take-on. The carrier looks into their vision cone, picks
    // the nearest defender, swerves around them, and runs into space toward
    // their attacking direction. On failure (success=false) the carrier loses
    // the duel — possession transfer is owned by the sim; we just animate the
    // dispossession (defender steps up, ball stays put).
    //
    // V3-only behaviour. V1/V2 fall back to a simple "ball to dribbler" snap
    // so the visual stays minimal — matching the pre-feature MatchFlow that
    // had no dribble handler at all.
    _evDribble({ dribbler, team, success = true }) {
        // Rich event animations (dribble advances past the defender, header
        // jump, GK 1-on-1). Always on when the V5 walker is driving — it's
        // the single engine now, so this must NOT depend on a stale legacy
        // drift-version flag (a leftover 'V1'/'V2' in localStorage was making
        // dribbles take the no-advance fallback → the carrier never got past
        // his man and re-took-on the same defender forever).
        const rich = (this._walker != null);
        if (!rich) {
            // Simple V1/V2 path: resolve a dribbler id (sim or nearest-to-ball
            // fallback) and just bring the ball to them.
            let id = dribbler;
            if (id == null || !this._vis(id)) {
                const ids = this._outfield(team);
                const ball = this._ballPos();
                if (!ids.length || !ball) return;
                let best = null, bestD = Infinity;
                for (const i of ids) {
                    const v = this._vis(i);
                    if (!v) continue;
                    const d = Math.hypot(v.pitchX - ball.x, v.pitchY - ball.y);
                    if (d < bestD) { bestD = d; best = i; }
                }
                id = best;
            }
            if (id == null) return;
            const v = this._vis(id);
            if (!v) return;
            this._ballOwner = success ? id : null;
            this._animBall(v.pitchX, v.pitchY, 220);
            return;
        }
        // ── V3 path: rich cone-aware swerve + juggle ────────────────
        if (dribbler == null || !this._vis(dribbler)) {
            // Sim didn't pin an id — pick a likely candidate near the ball.
            const ids = this._outfield(team);
            const ball = this._ballPos();
            if (!ids.length || !ball) return;
            let best = null, bestD = Infinity;
            for (const id of ids) {
                const v = this._vis(id);
                if (!v) continue;
                const d = Math.hypot(v.pitchX - ball.x, v.pitchY - ball.y);
                if (d < bestD) { bestD = d; best = id; }
            }
            dribbler = best;
        }
        if (dribbler == null) return;
        const v = this._vis(dribbler);
        if (!v) return;

        this._ballOwner = dribbler;
        const dir = team === 'player' ? 1 : -1;

        // STEP 0 — Control touch: bring the ball to the dribbler quickly.
        // Without this, when the dribble event fires for a player who
        // doesn't currently have the ball (common in the test harness, or
        // after a midfield turnover), the ball would arc straight to the
        // swerve endpoint while the dribbler moves laterally — the two
        // trajectories diverge and it looks broken.
        this._animBall(v.pitchX, v.pitchY, 110);

        // STEP 0.5 — Failure path: defender wins the duel right after the
        // touch. Ball stays at the dribbler's feet (the defender steps in
        // and the sim transfers possession on the next tick).
        if (!success) {
            setTimeout(() => {
                const defender = this._nearestInCone(dribbler, { skipGK: true, length: 24, halfWidth: 13 });
                if (defender != null) {
                    const dv0 = this._vis(defender);
                    const cur = this._vis(dribbler);
                    if (dv0 && cur) {
                        this._move(defender, cur.pitchX + dir * 1.5, cur.pitchY, 280);
                    }
                }
            }, this._ms(120));
            this._applyPush(team, -0.5);
            return;
        }

        // Defer the carry sequence until the control touch lands so the
        // ball is on the dribbler's foot before the swerve animation
        // starts. Re-read the dribbler's position at fire-time — the
        // drift tick may have nudged them in the ~110 ms gap.
        setTimeout(() => {
            const cur = this._vis(dribbler);
            if (!cur) return;
            const sx = cur.pitchX, sy = cur.pitchY;

            // Find the defender to beat NOW (cone is anchored to the
            // dribbler's current position, so we re-pick to be safe).
            const defender = this._nearestInCone(dribbler, { skipGK: true, length: 26, halfWidth: 13 });
            const dv = defender != null ? this._vis(defender) : null;

            // Swerve side — pick the less-crowded flank.
            const swerveSide = (() => {
                if (!dv) return Math.random() < 0.5 ? -1 : 1;
                const oppTeam = team === 'player' ? 'cpu' : 'player';
                const others = this._ids(oppTeam).filter(id => id !== defender);
                let leftCrowd = 0, rightCrowd = 0;
                for (const id of others) {
                    const ov = this._vis(id);
                    if (!ov) continue;
                    const dx = (ov.pitchX - dv.pitchX) * dir;
                    if (dx < -2 || dx > 8) continue;
                    if (ov.pitchY < dv.pitchY) leftCrowd++;
                    else                       rightCrowd++;
                }
                return leftCrowd <= rightCrowd ? -1 : 1;
            })();

            // 2-step animation: lateral swerve past the defender, then a
            // forward burst into space.
            const beatX   = dv ? (dv.pitchX + dir * 3.5) : (sx + dir * 8);
            const beatY   = dv ? (dv.pitchY + swerveSide * 6) : (sy + (Math.random() - 0.5) * 6);
            const targetX = this._clamp(beatX + dir * 8);
            const targetY = this._clamp(beatY + (Math.random() - 0.5) * 4);

            // Defender reacts a half-step too late.
            if (dv) {
                this._move(defender, dv.pitchX + dir * -0.5, dv.pitchY + swerveSide * 1.5, 360);
            }

            // Step 1: swerve. Carrier and ball move together; the ball
            // bobs with a sine wave so it visibly hops along the ground.
            const ms1 = 360, ms2 = 380;
            this._move(dribbler, beatX, beatY, ms1);
            this._animBallJuggle(beatX, beatY, ms1);

            // Step 2: forward burst into space.
            setTimeout(() => {
                if (!this._vis(dribbler)) return;
                this._move(dribbler, targetX, targetY, ms2);
                this._animBallJuggle(targetX, targetY, ms2);
            }, this._ms(ms1) + 30);
        }, this._ms(120));

        this._applyPush(team, 2.0);

        // Control touch (120) + swerve (360) + burst (380), all scaled.
        return this._ms(120) + this._ms(360) + this._ms(380) + 60;
    }

    // 1-on-1 with the keeper. The GK steps out toward the striker; the
    // Cross + header sequence. Crosser delivers the ball in an arc to a
    // spot in front of the headerer, who jumps to meet it. The actual
    // goal/save outcome is owned by the sim and emitted as a separate
    // 'goal' or 'save' event right after — this just plays the cross +
    // jump choreography. V3/V4 only — earlier engines have no header
    // visual at all (previous behavior).
    _evHeader({ crosser, headerer, team, attacking = true, x, y }) {
        // Rich event animations (dribble advances past the defender, header
        // jump, GK 1-on-1). Always on when the V5 walker is driving — it's
        // the single engine now, so this must NOT depend on a stale legacy
        // drift-version flag (a leftover 'V1'/'V2' in localStorage was making
        // dribbles take the no-advance fallback → the carrier never got past
        // his man and re-took-on the same defender forever).
        const rich = (this._walker != null);
        if (!rich) return;

        // Resolve crosser — wide player; fall back to nearest to ball.
        const wideIds = this._outfield(team).filter(id => {
            const h = this._home.get(id);
            return h && (h.y < 25 || h.y > 75);
        });
        let crId = (crosser != null && this._vis(crosser)) ? crosser
                 : (wideIds.length ? wideIds[Math.floor(Math.random() * wideIds.length)] : null);
        // Resolve headerer — central attacker close to box.
        const centralIds = this._outfield(team).filter(id => {
            const info = this._playerInfo?.[id] || {};
            return ['ST', 'CF', 'CB', 'CAM'].includes(info.position);
        });
        let hdId = (headerer != null && this._vis(headerer)) ? headerer
                 : (centralIds.length ? centralIds.sort((a, b) =>
                     (this._playerInfo?.[b]?.heading || 60) - (this._playerInfo?.[a]?.heading || 60),
                   )[0] : null);
        if (crId == null || hdId == null) return;

        const cv = this._vis(crId);
        const hv = this._vis(hdId);
        if (!cv || !hv) return;

        // Cross delivery spot — penalty-spot-ish, between the two,
        // toward the goal mouth so the header has a real chance.
        const goalX = team === 'player' ? 92 : 8;
        const goalY = 50;
        const sign  = team === 'player' ? 1 : -1;

        // Where the crosser delivers FROM (wide, near byline).
        const fromX = cv.pitchX;
        const fromY = cv.pitchY;
        // Where the headerer meets it (in the box, central).
        const meetX = goalX + (team === 'player' ? -7 : 7);
        const meetY = 45 + Math.random() * 10;

        this._ballOwner = crId;
        this._animBall(fromX, fromY, 120);

        // Headerer takes a 2-step run-up toward the meet point.
        this._move(hdId, meetX - sign * 3, meetY + (Math.random() - 0.5) * 3, 520);

        // Cross arc — 250 ms travel into the box.
        setTimeout(() => {
            this._ballOwner = null;
            const crossDist = Math.hypot(meetX - fromX, meetY - fromY);
            const crossMs   = this._ballDurationMs(crossDist, MatchFlow.BALL_SHOT_MPS * 0.7);
            this._animBall(meetX, meetY, crossMs, true);
        }, 280);

        // Header strike — small upward "jump" jiggle + ball departs
        // toward goal mouth. Outcome is owned by the sim (goal/save/miss).
        const headDist = Math.hypot(goalX - meetX, goalY - meetY);
        const headMs   = this._ballDurationMs(headDist, MatchFlow.BALL_HEADER_MPS);
        setTimeout(() => {
            this._move(hdId, meetX, meetY - 1.5, 110);   // jump up
            setTimeout(() => this._move(hdId, meetX, meetY, 120), 130); // land
            // Ball flies toward goal — outcome event will redirect it.
            this._ballOwner = null;
            this._animBall(goalX, goalY + (Math.random() - 0.5) * 14, headMs, true);
        }, 660);

        if (attacking) this._applyPush(team, 1.5);

        // 660 raw setTimeout + jump (110+130+120 = 360) scaled + ball
        // travel to goal. We don't include the outcome ball-to-goal
        // here because the SIM owns that emit; total covers the
        // header-strike visual ending.
        return 660 + this._ms(360) + this._ms(headMs) + 60;
    }

    // Carry forward — the carrier runs the ball into space (or turns,
    // if facing back to goal). Same shape as the V4 autonomous carrier,
    // but driven from the outer simulator's event tick. Used by
    // football-sim.js's new carryEvent to make on-ball runs visible.
    _evCarry({ carrier, team, success = true }) {
        if (carrier == null || !this._vis(carrier)) return;
        // Cancel a STALE carry: if a turnover changed who has the ball since
        // this action was decided, the carrier no longer owns it — do NOT
        // re-assert ownership or drag the ball, or the dispossessed player
        // glues it back to his feet (the repeating-tackle livelock).
        if (this._walker && this._walker.currentCarrier !== carrier) return;
        const dir = team === 'player' ? 1 : -1;
        const facingFwd = this.facingGoal(carrier, team);
        this._ballOwner = carrier;
        // Reuse the V4 helper so behaviour is identical to autonomous
        // carries — including facing-aware "turn" steps.
        if (this._carrierCarryV4) {
            this._carrierCarryV4(carrier, team, dir, facingFwd);
        }
        this._applyPush(team, 1);
        // Carry duration = run distance / paceSpeed; bound to ≥ 280
        // raw inside _carrierCarryV4. ~7-11 unit advance / pace 70 →
        // ~280 ms raw → scaled.
        return this._ms(420) + 60;
    }

    // striker takes a touch around them (one swerve), then ball goes to
    // goal — the goal/save outcome is decided by the sim and emitted as
    // a separate 'goal' or 'save' event right after this one, so we just
    // play the choreography. V3-only — V1/V2 leave the resolution to the
    // subsequent goal/save event (no GK rush animation).
    _evOneOnOne({ striker, team }) {
        // Rich event animations (dribble advances past the defender, header
        // jump, GK 1-on-1). Always on when the V5 walker is driving — it's
        // the single engine now, so this must NOT depend on a stale legacy
        // drift-version flag (a leftover 'V1'/'V2' in localStorage was making
        // dribbles take the no-advance fallback → the carrier never got past
        // his man and re-took-on the same defender forever).
        const rich = (this._walker != null);
        if (!rich) return;
        if (striker == null || !this._vis(striker)) {
            const fwds = this._outfield(team);
            striker = fwds.length ? fwds[Math.floor(Math.random() * fwds.length)] : null;
        }
        if (striker == null) return;
        const sv = this._vis(striker);
        if (!sv) return;

        const dir   = team === 'player' ? 1 : -1;
        const goalX = team === 'player' ? 97 : 3;
        const oppTeam = team === 'player' ? 'cpu' : 'player';
        const gkId  = oppTeam === 'player' ? 0 : 100;
        const gv    = this._vis(gkId);

        this._ballOwner = striker;

        // GK rushes off the line to close the angle (commit ~6 units forward).
        if (gv) {
            const rushX = team === 'player'
                ? this._clamp(gv.pitchX - 6, 80, 95)
                : this._clamp(gv.pitchX + 6, 5, 20);
            this._move(gkId, rushX, sv.pitchY + (Math.random() - 0.5) * 4, 420);
        }

        // Striker swerves around the keeper, then drives at goal. The
        // sim's _evGoal / _evSave will handle the final ball trajectory.
        const beatX = this._clamp((gv?.pitchX ?? (goalX + dir * -6)) + dir * 4);
        const beatY = sv.pitchY + (Math.random() < 0.5 ? -5 : 5);
        this._move(striker, beatX, beatY, 420);
        this._animBallJuggle(beatX, beatY, 420);

        this._applyPush(team, 3.0);

        // GK rush (420) + striker swerve (420), scaled. Take the max.
        return this._ms(420) + 60;
    }

    // Carry-the-ball animation: the ball moves at the same pace as the
    // carrier — they're knocking it along, not passing it. After the
    // player-animation linearisation, players move at constant velocity;
    // the ball must too, otherwise the cubic-eased ball lags by ~20 % at
    // mid-flight and snaps forward to catch up, reading as the ball
    // dragging on a string. Linear interpolation keeps ball-and-foot
    // visually together. The vertical sine "bob" stays — it's the gait,
    // not the trajectory.
    _animBallJuggle(toPX, toPY, ms = 360) {
        // Phase 1: route through walker.ball so the frame loop is the
        // sole painter. The legacy rAF tween here wrote to SVG cx/cy
        // directly each frame — but the frame loop's _ballFrameTick
        // ALSO writes cx/cy from walker.ball state every frame, so the
        // two competing writers produced the visible "jogging" jitter.
        // Walker.moveBall does a clean tween in the integrated path.
        // The vertical bob (a ~3 px "carrier steps" jiggle) is dropped
        // — the simpler smooth roll reads better in the unified layer.
        ms = this._ms(ms);
        const walker = this._walker || (window.sim && window.sim.walker);
        if (walker?.moveBall) {
            walker.moveBall(toPX, toPY, ms);   // arc:false — carry stays grounded
            return;
        }
        // Fallback: legacy SVG-direct tween for callers without walker.
        if (this._ballCancel) this._ballCancel();
        const ball = this.pitch.ballElement;
        if (!ball) return;
        this.pitch?.setBallLift?.(0);
        const fromX = parseFloat(ball.getAttribute('cx'));
        const fromY = parseFloat(ball.getAttribute('cy'));
        const to    = this.pitch.getPixelCoords(toPX, toPY);
        let dead = false, raf = null;
        this._ballCancel = () => { dead = true; if (raf) cancelAnimationFrame(raf); this._ballCancel = null; };
        const t0 = performance.now();
        const tick = now => {
            if (dead) return;
            const t   = Math.min((now - t0) / ms, 1);
            const bob = Math.sin(t * Math.PI * 4) * 3 * (1 - t * 0.4);
            ball.setAttribute('cx', fromX + (to.x - fromX) * t);
            ball.setAttribute('cy', (fromY + (to.y - fromY) * t) - bob);
            if (t < 1) raf = requestAnimationFrame(tick);
            else        this._ballCancel = null;
        };
        raf = requestAnimationFrame(tick);
    }

    // Curved shot — quadratic Bézier from (fromX, fromY) → (toX, toY)
    // with a control point offset PERPENDICULAR to the straight line by
    // `curveAmount` pitch units (positive = curves toward higher Y in
    // pixel space, negative = the other side). 0 = laser-straight.
    // A small height arc layered on top simulates the ball being lifted
    // off the ground briefly. Cancels any in-flight ball animation.
    _animBallCurvedShot(fromX, fromY, toX, toY, curveAmount = 0, ms = 500) {
        if (this._ballCancel) this._ballCancel();
        const ball = this.pitch.ballElement;
        if (!ball) return;
        ms = this._ms(ms);

        // Compute Bézier control point: midpoint offset perpendicular
        // to the straight line by `curveAmount` pitch units.
        const midX = (fromX + toX) / 2;
        const midY = (fromY + toY) / 2;
        const dx   = toX - fromX, dy = toY - fromY;
        const len  = Math.hypot(dx, dy) || 1;
        const perpX = -dy / len, perpY = dx / len;
        const ctrlX = midX + perpX * curveAmount;
        const ctrlY = midY + perpY * curveAmount;

        const fromPx = this.pitch.getPixelCoords(fromX, fromY);
        const toPx   = this.pitch.getPixelCoords(toX, toY);
        const ctrlPx = this.pitch.getPixelCoords(ctrlX, ctrlY);

        let dead = false, raf = null;
        this._ballCancel = () => {
            dead = true;
            if (raf) cancelAnimationFrame(raf);
            this._ballCancel = null;
        };

        const t0 = performance.now();
        const tick = now => {
            if (dead) return;
            const tRaw = Math.min((now - t0) / ms, 1);
            // Re-parameterise time along the Bézier with cubic ease-out
            // so the shot leaves the foot at maximum velocity and
            // decelerates along the curve — matching real ball physics.
            const t = 1 - Math.pow(1 - tRaw, 3);
            const u = 1 - t;
            // Quadratic Bézier: B(t) = (1−t)²P₀ + 2(1−t)t P₁ + t²P₂
            const x = u*u * fromPx.x + 2*u*t * ctrlPx.x + t*t * toPx.x;
            const y = u*u * fromPx.y + 2*u*t * ctrlPx.y + t*t * toPx.y;
            // Vertical lift — sine arc on RAW t so the peak is at half-
            // flight in real time, not half-distance along the curve.
            const arcH = 10 * Math.sin(Math.PI * tRaw);
            ball.setAttribute('cx', x);
            ball.setAttribute('cy', y - arcH);
            this.pitch?.setBallLift?.(arcH, x, y);
            if (tRaw < 1) raf = requestAnimationFrame(tick);
            else          this._ballCancel = null;
        };
        raf = requestAnimationFrame(tick);
    }

    _evChance({ team, x, y }) {
        if (!team) return;
        // Pick the attacker nearest to the event zone — they'll be the one taking the shot.
        const attackers = this._outfield(team);
        let attId = attackers[0], bestD = Infinity;
        if (x != null && y != null) {
            for (const id of attackers) {
                const v = this._vis(id);
                if (!v) continue;
                const d = Math.hypot(v.pitchX - x, v.pitchY - y);
                if (d < bestD) { bestD = d; attId = id; }
            }
        } else {
            attId = this._randOf(team);
        }
        if (attId == null) return;

        // Shot origin = the event zone; ball flies all the way toward goal.
        const shotX  = x ?? (team === 'player' ? 89 : 11);
        const shotY  = y ?? (50 + (Math.random() - 0.5) * 24);
        // Goal mouth (just shy of the goal line — chance ≠ goal, so the ball
        // arrives at the keeper / post then bounces back into play).
        const goalX  = team === 'player' ? 95 : 5;
        const goalY  = 50 + (Math.random() - 0.5) * 14;

        this._ballTo(attId, 240);
        setTimeout(() => {
            this._move(attId, shotX, shotY, 460);
            setTimeout(() => {
                this._ballOwner = null;
                // 1) Shot flies from the shooter to the goal mouth
                this._animBall(goalX, goalY, 420, true);
                // 2) Blocked / deflected — ball bounces back out into the box
                setTimeout(() => {
                    const bounceX = team === 'player'
                        ? 84 + Math.random() * 8       // 84–92 (just outside 6-yard area)
                        : 8  + Math.random() * 8;
                    const bounceY = this._clamp(goalY + (Math.random() - 0.5) * 22, 18, 82);
                    this._animBall(bounceX, bounceY, 300);
                }, 460);
            }, 280);
        }, 250);

        this._applyPush(team, 5);

        // 250 + 280 + 460 raw setTimeouts + 300 bounce-out (scaled).
        return 250 + 280 + 460 + this._ms(300) + 60;
    }

    _evMiss({ team, x, y }) {
        if (!team) return;
        // Shooter is the attacker nearest the event zone (so the ball starts there).
        const attId = this._pickNearTeamId(team, x, y) ?? this._randOf(team);
        if (attId != null) {
            const v = this._vis(attId);
            if (v && x != null && y != null) {
                this._ballOwner = attId;
                this._animBall(x, y, 200);
            } else {
                this._ballTo(attId, 200);
            }
        }

        setTimeout(() => {
            const baseY = y ?? 50;
            const wideY = baseY + (Math.random() > 0.5 ? 1 : -1) * (28 + Math.random() * 12);
            this._ballOwner = null;
            this._animBall(team === 'player' ? 100 : 0, this._clamp(wideY, 0, 100), 410);
        }, 230);

        // Both teams shift on a miss — attackers crash for the rebound,
        // defenders push out to clear the danger zone.
        const opp = team === 'player' ? 'cpu' : 'player';
        const anchor = (x != null && y != null) ? { pitchX: x, pitchY: y } : null;
        this._scheduleSupportRuns(team, { kind: 'shot', anchor });
        this._scheduleSupportRuns(opp,  { kind: 'turnover', anchor });

        this._applyPush(team, -3);

        // 230 raw setTimeout + 410 ball-wide travel (scaled).
        return 230 + this._ms(410) + 60;
    }

    // Bar / Post hit. `kind` selects which:
    //   'bar'  — crossbar, ball strikes near the top of the goal
    //            mouth (y ≈ 50) and rebounds DOWN-AND-OUT into the
    //            penalty area. Current default behaviour.
    //   'post' — side upright, ball strikes at the post line
    //            (y ≈ 46 or 54, picked via `postSide`) and deflects
    //            SIDEWAYS across the face of goal, ending up out
    //            wide (sometimes for a corner / goal kick).
    _evBar({ team, x, y, kind = 'bar', postSide }) {
        if (!team) return;
        const attId = this._pickNearTeamId(team, x, y) ?? this._randOf(team);
        if (attId != null) this._ballTo(attId, 180);

        const shotX = x ?? (team === 'player' ? 88 : 12);
        const shotY = y ?? 50;
        const goalLineX = team === 'player' ? 100 : 0;
        const dir = team === 'player' ? -1 : 1;   // back into the box

        if (kind === 'post') {
            // Post strike — y is anchored on the post line. Top post
            // sits at y ≈ 46, bottom post at y ≈ 54 (the goal is
            // 7.32 m wide on a 68 m pitch).
            const isTop = postSide ? postSide === 'top' : Math.random() < 0.5;
            const postY = isTop ? 46 : 54;

            // 1) Ball travels from shot origin to the post.
            setTimeout(() => {
                this._ballOwner = null;
                this._animBall(goalLineX, postY, 360, true);
            }, 200);
            // 2) Deflects ACROSS the face of goal — final Y on the
            //    OPPOSITE side of the goal mouth, X just outside.
            //    Half the time the ball deflects all the way out
            //    of play; half the time it stays inside for a
            //    rebound chance.
            const goesOut = Math.random() < 0.5;
            setTimeout(() => {
                const finalY = isTop ? 56 + Math.random() * 4 : 44 - Math.random() * 4;
                const finalX = goesOut
                    ? (team === 'player' ? 100.5 : -0.5)    // just out behind line
                    : shotX + dir * (6 + Math.random() * 6); // back into box
                this._animBall(finalX, this._clamp(finalY, 4, 96), 360);
            }, 580);
        } else {
            // Crossbar — original behaviour. Ball strikes near
            // y=50 (with ±5 jitter) and rebounds DOWN into the box.
            setTimeout(() => {
                this._ballOwner = null;
                this._animBall(goalLineX, shotY + (Math.random() - 0.5) * 10, 390, true);
            }, 200);
            setTimeout(() => {
                this._animBall(
                    shotX + dir * (4 + Math.random() * 8),
                    shotY + (Math.random() - 0.5) * 30,
                    330,
                );
            }, 640);
        }

        // Both flavours trigger the same off-ball scramble.
        const oppBar = team === 'player' ? 'cpu' : 'player';
        this._scheduleSupportRuns(team,   { kind: 'shot', anchor: { pitchX: shotX, pitchY: shotY } });
        this._scheduleSupportRuns(oppBar, { kind: 'turnover', anchor: { pitchX: shotX, pitchY: shotY } });

        this._applyPush(team, -2);

        // Post chain ends earlier (580 + 360) than crossbar
        // (640 + 330). Use the longer one as the await timer so
        // either branch finishes before the next event fires.
        return Math.max(640 + this._ms(330), 580 + this._ms(360)) + 60;
    }

    // Find the player on `team` whose pitch position is nearest to (x, y). Returns null if no
    // coords are given.
    _pickNearTeamId(team, x, y) {
        if (x == null || y == null) return null;
        let best = null, bestD = Infinity;
        for (const id of this._outfield(team)) {
            const v = this._vis(id);
            if (!v) continue;
            const d = Math.hypot(v.pitchX - x, v.pitchY - y);
            if (d < bestD) { bestD = d; best = id; }
        }
        return best;
    }

    // ─── Shot visual ────────────────────────────────────────────
    // Plays the full shot animation chain — wind-up, ball flight,
    // outcome-specific tail. The simulator's `shotEvent` resolves
    // EVERYTHING up-front (trajectory, blocker, save) and passes
    // the pre-rolled outcome here; we just animate it.
    //
    // Inputs:
    //   shooter     — slot id of the player taking the shot
    //   shotOrigin  — { x, y } where they strike the ball
    //   endPoint    — { x, y } where the ball ENDS UP (goal mouth /
    //                 wide point / over the bar / blocker foot)
    //   outcome     — 'goal' | 'saved' | 'parried' | 'blocked' |
    //                 'wide' | 'over'
    //   blockedAt   — { x, y } where the defender intercepts (only
    //                 set when outcome='blocked')
    //   blockerId   — slot id of the blocking defender
    _evShot({ team, shooter, shotOrigin, endPoint, outcome, blockedAt, blockerId, parryDest, mps }) {
        if (!team) return;
        const attTeam = team;
        const defTeam = team === 'player' ? 'cpu' : 'player';
        const sign = team === 'player' ? 1 : -1;
        const shooterV = shooter != null ? this._vis(shooter) : null;
        const ox = shotOrigin?.x ?? shooterV?.pitchX;
        const oy = shotOrigin?.y ?? shooterV?.pitchY;
        if (ox == null || oy == null) return;

        // Plant the ball at the shooter and freeze them on the ID
        // so the drift tick doesn't yank them mid-animation.
        if (shooter != null) {
            this._ballOwner = shooter;
            this._animBall(ox, oy, 80);
            // Wind-up — short step back toward own goal.
            this._move(shooter, ox - sign * 1.4, oy, 180);
        } else {
            this._ballOwner = null;
            this._animBall(ox, oy, 80);
        }

        // The actual "where the ball flies first" — to the blocker's
        // foot if blocked, otherwise straight to the resolved endPoint.
        const flightTo = (outcome === 'blocked' && blockedAt)
            ? blockedAt
            : endPoint;
        if (!flightTo) return;

        const shotDist = Math.hypot(flightTo.x - ox, flightTo.y - oy);
        const shotMps  = mps || MatchFlow.BALL_SHOT_MPS;   // per-shooter power
        const shotMs   = this._ballDurationMs(shotDist, shotMps);

        setTimeout(() => {
            this._ballOwner = null;
            const isOverOrWide = outcome === 'over' || outcome === 'wide';
            // GK dive — fires at the instant of strike (parallel with
            // ball flight) so the keeper visibly anticipates the shot.
            // On-target dives go to the ball's y-arrival; off-target
            // get a half-committed step that doesn't reach.
            const gkId = defTeam === 'player' ? 0 : 100;
            const gkV0 = this._vis(gkId);
            if (gkV0) {
                const gkLineX = defTeam === 'player' ? 6 : 94;
                let diveX, diveY, diveMs;
                if (outcome === 'goal' || outcome === 'saved' || outcome === 'parried') {
                    // Full commit to the ball's path — reaches by the
                    // time the ball does.
                    diveX = this._clamp(gkLineX + (team === 'player' ? 1 : -1));
                    diveY = this._clamp(flightTo.y);
                    diveMs = Math.min(shotMs, 360);
                } else {
                    // Half-step — GK starts the dive but the ball is
                    // already going past them.
                    diveX = this._clamp(gkLineX);
                    diveY = this._clamp(gkV0.pitchY + (flightTo.y - gkV0.pitchY) * 0.4);
                    diveMs = 220;
                }
                this.anim.animateMove(gkId, gkV0.pitchX, gkV0.pitchY, diveX, diveY, diveMs);
            }
            // Ball flight: physics for wide/over (ball continues past
            // the byline naturally + arcs over the bar). Linear arc
            // for on-target outcomes — GK timing depends on the ball
            // arriving at flightTo at a known moment.
            const walker = this._walker || (window.sim && window.sim.walker);
            if (isOverOrWide && walker?.shootPhysical) {
                // Aim slightly PAST the endpoint so friction lets the
                // ball naturally pass through the byline and slow.
                const overshoot = 8;
                const dx = flightTo.x - ox, dy = flightTo.y - oy;
                const dist = Math.hypot(dx, dy) || 1;
                const ux = dx / dist, uy = dy / dist;
                const aimX = flightTo.x + ux * overshoot;
                const aimY = flightTo.y + uy * overshoot;
                walker.placeBall(ox, oy);   // ensure starting point is the strike spot
                walker.shootPhysical(aimX, aimY, {
                    // Struck-shot speed scales with the shooter's power: the
                    // physics power (u/s) ≈ shotMps × ~4.7 to match the strike.
                    power: Math.max(55, shotMps * 4.7),
                    height: outcome === 'over' ? 2.0 : 0.7,
                    friction: 22,
                    stopAtPitchExit: true,
                });
            } else if (outcome === 'goal' && walker?.shootPhysical) {
                // GOAL — a DRIVEN strike that passes THROUGH the goal into the
                // net, not a lob that lands on the line (the key difference from
                // a long pass, which is a symmetric parabola to a ground spot).
                // Aim past the line, near-flat and fast, with an optional curl
                // (Magnus) for a bending finish. The goal-mouth absorber stops
                // it in the net.
                const goalLineX = team === 'player' ? 100 : 0;
                const sdir = team === 'player' ? 1 : -1;
                const sInfo = this._playerInfo?.[shooter] || {};
                const curveAttr = sInfo.curve ?? sInfo.technique ?? 55;
                const curl = (Math.random() - 0.5) * (curveAttr / 100) * 9;   // sideways bend
                walker.placeBall(ox, oy);
                walker.shootPhysical(goalLineX + sdir * 4, this._clamp(flightTo.y), {
                    power: Math.max(62, shotMps * 4.7),
                    height: 0.18,            // driven, near-flat — not a lob
                    friction: 11,            // low → keeps pace through the goal
                    curl,
                    bounce: 0.2,
                    stopAtPitchExit: false,
                    goalMouth: { side: team === 'player' ? 'right' : 'left', yMin: 44, yMax: 56 },
                });
            } else {
                // Saved / parried / blocked — a DRIVEN shot to the precise reach
                // point of the keeper/blocker. Flat (low arc), so it reads as a
                // strike to be stopped, not a floated ball.
                const shotArcH = outcome === 'blocked' ? 0.10 : 0.18;
                this._animBall(flightTo.x, flightTo.y, shotMs, true, shotArcH);
            }
            // Shooter follow-through — small drift in the shot
            // direction so the dot doesn't snap to a halt.
            // Use _move (reads CURRENT pos) instead of anim.animateMove
            // with a static fromX/fromY — otherwise the shooter
            // teleports back from their wind-up step to (ox, oy) before
            // animating forward (visible snap).
            if (shooter != null) {
                this._move(
                    shooter,
                    this._clamp(ox + sign * 2.5),
                    this._clamp(oy),
                    520,
                );
            }

            // ── Per-outcome tail animations ─────────────────────
            const tailDelay = shotMs + 40;

            if (outcome === 'goal') {
                // Existing goal celebration: support runs, push.
                setTimeout(() => {
                    const goalX = team === 'player' ? 97 : 3;
                    this._outfield(team).filter(id => id !== shooter)
                        .sort(() => Math.random() - 0.5).slice(0, 3)
                        .forEach(id => this._move(id,
                            goalX + (team === 'player' ? -14 : 14) + (Math.random() - 0.5) * 18,
                            flightTo.y + (Math.random() - 0.5) * 24,
                            800 + Math.random() * 500));
                    const opp = team === 'player' ? 'cpu' : 'player';
                    this._push[opp]  = -8;   // parameter — agent/restart realise the shape
                    this._push[team] =  4;
                }, tailDelay);
            } else if (outcome === 'saved' || outcome === 'parried') {
                // GK reaches and gathers (catch) or deflects (parry).
                const gkId = defTeam === 'player' ? 0 : 100;
                const gkV = this._vis(gkId);
                if (gkV) {
                    this.anim.animateMove(
                        gkId, gkV.pitchX, gkV.pitchY,
                        flightTo.x + (team === 'player' ? -2 : 2),
                        flightTo.y,
                        Math.min(shotMs, 380),
                    );
                }
                if (outcome === 'parried') {
                    // PHYSICS-DRIVEN parry. Compute the rebound vector
                    // off the GK's circle, apply energy loss, then hand
                    // off to _animBallPhysics for the rest. Pitch walls
                    // and goal mouth are real obstacles.
                    setTimeout(() => {
                        const pd = parryDest || {
                            x: flightTo.x + (team === 'player' ? -4 : 4),
                            y: flightTo.y + (Math.random() - 0.5) * 8,
                            kind: 'spill',
                        };

                        // GK position is where the parry happened. The
                        // ball's contact point is on the surface of
                        // the GK's circle, offset toward the parry
                        // destination (this is the GK's "intent" —
                        // where they pushed the ball).
                        const gkV2 = this._vis(gkId) || { pitchX: flightTo.x, pitchY: flightTo.y };
                        const gkRadius = 1.2;
                        let normX = pd.x - gkV2.pitchX;
                        let normY = pd.y - gkV2.pitchY;
                        const normMag = Math.hypot(normX, normY) || 1;
                        normX /= normMag; normY /= normMag;
                        // Ball departs from the surface of the GK
                        // circle along the normal (their hand position).
                        const startX = gkV2.pitchX + normX * (gkRadius + 0.2);
                        const startY = gkV2.pitchY + normY * (gkRadius + 0.2);

                        // Rebound velocity = incoming speed × elasticity,
                        // direction = the surface normal (the GK's hand
                        // direction). 0.40 = 60 % energy lost in contact.
                        const elasticity = 0.40;
                        // For a "corner" intent, give a small extra
                        // outward kick (GK actively shoves it past the
                        // post) so the ball clears the byline cleanly.
                        const intentBoost = pd.kind === 'corner' ? 1.25 : 1.0;
                        const reboundSpeed = MatchFlow.BALL_SHOT_MPS * elasticity * intentBoost;
                        const vX = normX * reboundSpeed;
                        const vY = normY * reboundSpeed;

                        // Unified physics — go through walker.ball so
                        // the rebound, wall bounces, and goal-mouth
                        // absorber all live in one place (the frame
                        // loop's physics integrator).
                        const walker = this._walker || (window.sim && window.sim.walker);
                        if (walker?.startBallPhysics) {
                            walker.placeBall(startX, startY);
                            // Scale rebound velocity to u/s. BALL_SHOT_MPS
                            // is 18 m/s ≈ 18 u/s, but the integrator now
                            // uses physical units (displacement = v×dt)
                            // so we bump the parry rebound to a visually
                            // appropriate ~30 u/s.
                            const SPEED_SCALE = 4.5;
                            walker.startBallPhysics(vX * SPEED_SCALE, vY * SPEED_SCALE, {
                                vz: 18,          // upward kick from contact (u/s)
                                z: 1.5,          // ball at GK's hand height
                                friction: 22,
                                gravity: 40,     // softer gravity — ball travels
                                bounce: 0.45,
                                bounceZ: 0.35,
                                maxMs: 3500,
                                stopAtPitchExit: false,
                                goalMouth: {
                                    side: team === 'player' ? 'left' : 'right',
                                    yMin: 46, yMax: 54,
                                },
                            });
                        } else {
                            // Fallback for scenarios that lack a walker.
                            this._animBallPhysics(
                                { x: startX, y: startY },
                                { x: vX, y: vY },
                                {
                                    friction: 22,
                                    maxMs: 3500,
                                    bounce: 0.45,
                                    goalMouth: {
                                        side: team === 'player' ? 'away' : 'home',
                                        yMin: 46, yMax: 54,
                                    },
                                },
                            );
                        }
                    }, tailDelay);
                }
            } else if (outcome === 'blocked' && blockerId != null) {
                // Defender plants a foot, ball deflects out 4-8 units.
                const bv = this._vis(blockerId);
                if (bv) {
                    // Brief plant — defender holds position with a tiny shimmy.
                    this._move(blockerId, bv.pitchX, bv.pitchY, 220);
                }
                setTimeout(() => {
                    const deflectX = flightTo.x - sign * (4 + Math.random() * 4);
                    const deflectY = flightTo.y + (Math.random() - 0.5) * 10;
                    this._animBall(this._clamp(deflectX), this._clamp(deflectY), 320);
                }, tailDelay);
            } else if (outcome === 'wide') {
                // Ball continues past the goal line wide.
                setTimeout(() => {
                    const wideX = team === 'player' ? 100 : 0;
                    const wideY = flightTo.y + (flightTo.y < 50 ? -3 : 3);
                    this._animBall(wideX, this._clamp(wideY, 0, 100), 220);
                }, tailDelay);
            } else if (outcome === 'over') {
                // No additional travel — endPoint y is already off the
                // goal frame. Just leave the ball there briefly.
            }

            // Off-ball reactions for all on-target outcomes.
            if (outcome === 'goal' || outcome === 'saved' || outcome === 'parried' || outcome === 'blocked') {
                this._scheduleSupportRuns(attTeam, { kind: 'shot', anchor: { pitchX: flightTo.x, pitchY: flightTo.y } });
                if (outcome !== 'goal') {
                    this._scheduleSupportRuns(defTeam, { kind: 'turnover', anchor: { pitchX: flightTo.x, pitchY: flightTo.y } });
                }
            }
        }, 220);

        // Return the full visual duration so the outer event tick
        // gaps correctly. Wind-up (220) + flight + tail (~600 ms).
        return 220 + shotMs + 600 + 60;
    }

    // ─── Goal kick ──────────────────────────────────────────────
    // GK walks to a spot just inside their own 6-yard box, plants
    // the ball, takes a 200 ms wind-up, then sends a long ball to
    // around the halfway line. The simulator's pursuit pipeline
    // (via the ball-loose race fired here) picks who recovers.
    _evGoalKick({ team, landX, landY }) {
        if (!team) return;
        const gkId = team === 'player' ? 0 : 100;
        const gkV = this._vis(gkId);
        if (!gkV) return;

        // Kick spot — a few units in front of own goal, central y.
        const kickX = (typeof Pitch !== 'undefined')
            ? Pitch.fromOwnGoal(team, 6)
            : (team === 'player' ? 6 : 94);
        const kickY = 50;

        // Caller (V5 walker) usually passes the landing zone so it
        // can race for the recoverer at the same spot. Fall back to
        // a randomised halfway zone if not supplied.
        if (landX == null) landX = 50 + (team === 'player' ? 1 : -1) * (Math.random() * 6 - 3);
        if (landY == null) landY = 30 + Math.random() * 40;

        // Direction unit-vector from kick spot to landing zone — used
        // to place the ball IN FRONT of the GK and to set up the
        // backstep + run-up.
        const dx = landX - kickX, dy = landY - kickY;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len, uy = dy / len;
        const BALL_OFFSET = 1.4;            // ball sits 1.4 units in front of GK
        const BACKSTEP   = 2.2;             // GK backsteps 2.2 units away from ball
        const ballSpotX = kickX + ux * BALL_OFFSET;
        const ballSpotY = kickY + uy * BALL_OFFSET;
        const standSpotX = kickX;           // GK stands right behind ball
        const standSpotY = kickY;
        const backstepX  = kickX - ux * BACKSTEP;
        const backstepY  = kickY - uy * BACKSTEP;

        // Kicker decides height + power based on distance.
        // Short kicks (<25u) → driven low. Long (>40) → high lob.
        // Skilled keepers (high crossing/kicking) lean toward higher
        // arcs that drop into the receiver's chest.
        const kicker = this._walker?._playerFromSlot?.(gkId);
        const longSkill = ((kicker?.crossing || 60) + (kicker?.kicking || kicker?.passing || 60)) / 200;
        const dist = len;
        let arcHeight =
            dist < 25 ? 0.45 :
            dist < 40 ? 1.0  :
                        1.6;
        // Skill bias: ±15% based on how good the keeper is at long balls.
        arcHeight *= 0.85 + longSkill * 0.30;

        // ── Phase 1 (0 ms) — place ball in front of GK + GK walks
        //     to the kick spot at GK speed (~480 ms).
        this._ballOwner = null;
        this._placeBall(ballSpotX, ballSpotY);
        this.anim.animateMove(gkId, gkV.pitchX, gkV.pitchY, standSpotX, standSpotY, 480);

        // ── Phase 2 (520 ms) — backstep away from the ball (~200 ms).
        setTimeout(() => {
            this._move(gkId, backstepX, backstepY, 220);
        }, 520);

        // ── Phase 3 (770 ms) — run forward and strike. The kick is
        //     the moment the GK reaches the stand spot. Player run is
        //     fast (260 ms), then ball goes immediately.
        setTimeout(() => {
            this._move(gkId, standSpotX, standSpotY, 260);
        }, 770);

        // ── Phase 4 (~1030 ms) — ball flight begins as GK strikes.
        setTimeout(() => {
            const ballMs = this._ballDurationMs(dist, MatchFlow.BALL_SHOT_MPS);
            // Use walker.shootBall to set arc height precisely (walker
            // is the owner of ball state — see Phase 1 architecture).
            const w = this._walker;
            if (w?.shootBall) {
                w.shootBall(landX, landY, this._ms(ballMs), arcHeight);
            } else {
                this._animBall(landX, landY, ballMs, true);
            }
            // Push the kicking team's shape forward + drop opp deeper.
            this._applyPush(team, 4);
            const opp = team === 'player' ? 'cpu' : 'player';
            this._applyPush(opp, -2);
        }, 1030);

        // Return total animation duration so the walker can await
        // completion before firing the loose-ball race.
        return 1030 + this._ms(700) + 60;
    }

    _evSave({ team, x, y, shooter }) {
        if (!team) return;
        const gkId  = team === 'player' ? 0 : 100;
        const homeX = team === 'player' ? 8  : 92;
        const homeY = 50;
        const gkV   = this._vis(gkId);
        const attTeam = team === 'player' ? 'cpu' : 'player';

        // The GK gathers the ball just in front of their goal mouth
        const gkCatchX = homeX + (team === 'player' ? 2 : -2);
        const gkCatchY = homeY + (Math.random() - 0.5) * 6;

        // ── Shooter wind-up + shot ──────────────────────────────
        // When the simulator passes a shooter slot, plant the ball at
        // their feet, take a 180 ms wind-up step, then strike the ball
        // toward the keeper. Without this branch the ball just
        // teleports to the GK with no visible "shot" — what the user
        // was seeing before this fix.
        const shooterV = (shooter != null) ? this._vis(shooter) : null;
        const sx = (x != null) ? x : (shooterV ? shooterV.pitchX : null);
        const sy = (y != null) ? y : (shooterV ? shooterV.pitchY : null);

        if (shooterV && sx != null && sy != null) {
            this._ballOwner = shooter;
            this._animBall(shooterV.pitchX, shooterV.pitchY, 80);
            // Wind-up — small step back toward own goal.
            const sign = attTeam === 'player' ? 1 : -1;
            this._move(shooter, shooterV.pitchX - sign * 1.4, shooterV.pitchY, 180);
            setTimeout(() => {
                this._ballOwner = null;
                const shotDist = Math.hypot(gkCatchX - sx, gkCatchY - sy);
                const shotMs   = this._ballDurationMs(shotDist, MatchFlow.BALL_SHOT_MPS);
                this._animBall(gkCatchX, gkCatchY, shotMs, true);
                // Follow-through — shooter drifts a couple of units in
                // the shot direction so the dot doesn't snap to a halt.
                this.anim.animateMove(
                    shooter,
                    shooterV.pitchX, shooterV.pitchY,
                    this._clamp(shooterV.pitchX + sign * 2.5),
                    this._clamp(shooterV.pitchY),
                    520,
                );
            }, 220);
        } else if (sx != null && sy != null) {
            this._ballOwner = null;
            this._animBall(sx, sy, 80);
            setTimeout(() => this._animBall(gkCatchX, gkCatchY, 340, true), 90);
        } else {
            this._ballOwner = null;
            this._animBall(gkCatchX, gkCatchY, 360, true);
        }

        // GK steps forward to gather it
        if (gkV) {
            this.anim.animateMove(gkId, gkV.pitchX, gkV.pitchY,
                gkCatchX, gkCatchY, 330);
        }

        // Off-ball motion — attackers contest the loose-ball area in
        // case it parries; defenders look to clear / push out.
        const saveAnchor = (x != null && y != null) ? { pitchX: x, pitchY: y } : null;
        this._scheduleSupportRuns(attTeam, { kind: 'shot', anchor: saveAnchor });
        this._scheduleSupportRuns(team,    { kind: 'turnover', anchor: saveAnchor });

        // 2) Resolve the save into one of two outcomes:
        //    - clean catch (≈60 %): ball stays with the GK; the next simulator
        //      event (defending-team buildup) will pick up from here.
        //    - parry / punch (≈40 %): ball deflects to a loose-ball position
        //      somewhere inside the penalty area, with random direction.
        const isCatch = Math.random() < 0.60;
        setTimeout(() => {
            if (isCatch) {
                // Anchor the ball to the GK so it visibly stays in their hands
                this._ballOwner = gkId;
                const v = this._vis(gkId);
                if (v) this._animBall(v.pitchX, v.pitchY, 80);
                this._applyPush(team, 2);   // small breather for defenders
            } else {
                // Punch / parry — ball deflects to a random nearby spot.
                // Bounce direction is biased forward (away from goal line) so
                // the loose ball ends up inside the box, not behind the goal.
                const angle = (-1 + Math.random() * 2) * 0.9;     // -0.9..+0.9 rad
                const dist  = 14 + Math.random() * 10;
                const bxOff = Math.cos(angle) * dist * (team === 'player' ? 1 : -1);
                const byOff = Math.sin(angle) * dist;
                const bx = this._clamp(gkCatchX + bxOff, 6, 94);
                const by = this._clamp(gkCatchY + byOff, 12, 88);
                this._ballOwner = null;
                this._animBall(bx, by, 360, true);
                this._applyPush(team, 1);
            }
        }, 470);

        // 470 raw + 360 ball-deflect (scaled, parry case is the longest).
        return 470 + this._ms(360) + 60;
    }

    _evTackle({ team, x, y }) {
        if (!team) return;
        const opp   = team === 'player' ? 'cpu' : 'player';
        // Pick players nearest to the event zone so the tackle visibly happens there.
        const defId = this._pickNearTeamId(team, x, y) ?? this._randOf(team);
        const attId = (this._ballOwner != null && this._outfield(opp).includes(this._ballOwner))
                      ? this._ballOwner
                      : (this._pickNearTeamId(opp, x, y) ?? this._randOf(opp));
        if (defId == null || attId == null) return;

        const dv = this._vis(defId);
        const av = this._vis(attId);
        if (!dv || !av) return;

        const midX = (dv.pitchX + av.pitchX) / 2;
        const midY = (dv.pitchY + av.pitchY) / 2;

        this._ballOwner = attId;
        this._animBall(av.pitchX, av.pitchY, 75);
        this.anim.animateMove(defId, dv.pitchX, dv.pitchY, midX, midY, 290);
        this.anim.animateMove(attId, av.pitchX, av.pitchY, midX, midY, 290);

        setTimeout(() => this._animBall(midX, midY, 230), 80);

        setTimeout(() => {
            this._ballOwner = defId;
            const clearX = team === 'player' ? 28+Math.random()*32 : 40+Math.random()*32;
            this._animBall(clearX, 24+Math.random()*52, 340);
            const outId = this._randOf(team);
            if (outId) setTimeout(() => this._ballTo(outId, 270), 360);
        }, 350);

        this._applyPush(team, 4);

        // 350 + 360 raw setTimeouts + 270 ball-to-receiver (scaled).
        return 350 + 360 + this._ms(270) + 60;
    }

    // ─── Corner kick ──────────────────────────────────────────────────────────────
    // Player positions: taker at flag, attackers flood box (near post / far post /
    // penalty spot / edge), defenders mark zonal, GK holds goal line.

    // ─── Corner kick — Plan B ──────────────────────────────────────────
    //
    // Role-based + attribute-weighted corner kick. Pipeline:
    //
    //   1. _evCorner — picks taker, aerial threats, edge shooter, outlet
    //      by attribute (crossing / heading / finishing / pace); positions
    //      attackers in the box and defenders in marking/zonal layers.
    //   2. _deliverCornerCross — at t=750 ms, plays one of four
    //      variations (short / in-swinging near / out-swinging far /
    //      driven pull-back), each with its own curve and target.
    //   3. _resolveCornerContest — at t=750+560 ms, picks the contest
    //      winner from the 3 closest attackers + 3 closest defenders
    //      (+ GK if punching). Score from heading + strength + marking
    //      + finishing, distance-penalised. Winner routes the ball:
    //        atk wins → header on goal (sim resolves goal/save next tick)
    //        def wins → clearance to box edge, possible second-ball shot
    //        gk wins  → claims it, GK becomes ball owner
    _evCorner({ team, attackerFormation, defenderFormation, defenderCounterAttack }) {
        if (!team) return;
        const defTeam = team === 'player' ? 'cpu' : 'player';
        const cornerX = team === 'player' ? 99 : 1;
        const cornerY = Math.random() > 0.5 ? 3 : 97;  // top or bottom corner flag
        const isTopFlag = cornerY < 50;
        // Resolve the attacking team's shape (formation-aware). Falls
        // back to 4-4-2 if the formation isn't in the table — keeps
        // older callers / unrecognised codes working.
        const shape =
            MatchFlow.CORNER_SHAPES[attackerFormation] ||
            MatchFlow.CORNER_SHAPES['442'];
        // Coord helpers — stored coords assume player team attacking
        // right + top flag; mirror x for cpu, y for bottom flag.
        const mapX = (x) => team === 'player' ? x : (100 - x);
        const mapY = (y) => isTopFlag ? y : (100 - y);
        const mapPt = (pt) => ({ x: mapX(pt.x), y: mapY(pt.y) });
        // `sign` points from the corner flag toward the attacker's
        // attacking direction along X (i.e., toward the opp goal line
        // is positive, but the box anchor sits a few units IN from the
        // touchline so we subtract sign*1 to go INTO the box).
        const sign = team === 'player' ? -1 : 1;

        // Ball placed on the corner flag by the referee — no flight in.
        this._ballOwner = null;
        this._placeBall(cornerX, cornerY);

        // ── Freeze V4 drift for everyone on the pitch. Without this,
        //    the drift tick (every 1300 ms base = ~3.6 s at Normal)
        //    pulls every outfielder back to their PHASE heatmap target —
        //    and with no ball owner during a corner, both teams default
        //    to "midfield" phase, which sits well outside the box.
        //    Result was players standing at their league formation
        //    positions while the corner played out. Locking all 22 on
        //    _scriptedIds makes drift skip them.
        const lockedIds = [...this._ids(team), ...this._ids(defTeam)];
        lockedIds.forEach(id => this._scriptedIds.add(id));

        // ── Release the lock STATE-DRIVEN, not on a fixed timer.
        //    Players keep their corner-formation positions until EITHER:
        //      (a) the ball leaves the attacking team's final third
        //          (threat cleared, no reason to crowd the box), OR
        //      (b) possession swings to the defending team
        //          (counter brewing — attackers must sprint back).
        //    Hard cap at 8 s as a safety so a stalled engine never
        //    freezes the corner formation permanently.
        const lockStart    = performance.now();
        const POLL_MS      = this._ms(400);
        const MAX_LOCK_MS  = this._ms(8000);
        // Don't start polling until the corner sequence has had time
        // to play out (cross at 1700 + ball flight 540 + contest 560 ≈
        // 2800 ms base). Earlier polls would always see the ball IN
        // the danger zone and serve no purpose.
        const POLL_START_MS = this._ms(3000);
        const checkRelease = () => {
            // Already released? nothing to do.
            if (!lockedIds.some(id => this._scriptedIds.has(id))) return;
            const ball  = this._ballPos();
            const owner = this._ballOwner;
            const ownerTeam = owner != null
                ? (owner < 100 ? 'player' : 'cpu')
                : null;

            // (a) Ball out of attacking team's final third. Final third
            //     ≈ ball.x > 60 (player team attacking right) or < 40
            //     (cpu team attacking left).
            const outOfDanger = ball &&
                (team === 'player' ? ball.x < 60 : ball.x > 40);

            // (b) Defending team has the ball — counter potential.
            const counterStarted = ownerTeam && ownerTeam !== team;

            // Safety cap.
            const elapsed       = performance.now() - lockStart;
            const forceRelease  = elapsed > MAX_LOCK_MS;

            if (counterStarted || outOfDanger || forceRelease) {
                lockedIds.forEach(id => this._scriptedIds.delete(id));
            } else {
                setTimeout(checkRelease, POLL_MS);
            }
        };
        setTimeout(checkRelease, POLL_START_MS);

        const info = (id) => this._playerInfo?.[id] || {};

        // ── Pick delivery variation ─────────────────────────────────
        //   30 %  short corner          (taker → short receiver)
        //   45 %  in-swinging near post (curves toward goal)
        //   20 %  out-swinging far post (curves away from goal)
        //    5 %  driven pull-back      (low, fast, to edge shooter)
        const varRoll = Math.random();
        const variation =
            varRoll < 0.30 ? 'short' :
            varRoll < 0.75 ? 'in_near' :
            varRoll < 0.95 ? 'out_far' : 'pull_back';

        // ── Attacker role assignment by attribute ────────────────────
        const allAtk = this._outfield(team);

        // Taker — best crosser (set-piece specialist).
        const takerId = allAtk.slice().sort(
            (a, b) => (info(b).crossing || 60) - (info(a).crossing || 60),
        )[0];
        const remaining = allAtk.filter(id => id !== takerId);

        // Top three by heading — aerial threats at near/far/spot.
        const byHeading = remaining.slice().sort(
            (a, b) => (info(b).heading || 60) - (info(a).heading || 60),
        );
        const aerialNear = byHeading[0];
        const aerialFar  = byHeading[1];
        const aerialSpot = byHeading[2];

        // Best remaining finisher — edge of box for laybacks / second balls.
        const usedAerial = new Set([aerialNear, aerialFar, aerialSpot].filter(Boolean));
        const edgeShooter = remaining
            .filter(id => !usedAerial.has(id))
            .sort((a, b) => (info(b).finishing || 60) - (info(a).finishing || 60))[0];
        const usedSet = new Set([...usedAerial, edgeShooter].filter(Boolean));

        // Fastest remaining — outlet for the counter (stays HIGH).
        const outlet = remaining
            .filter(id => !usedSet.has(id))
            .sort((a, b) => (info(b).pace || 60) - (info(a).pace || 60))[0];
        if (outlet) usedSet.add(outlet);

        // The rest fill pull-back zone + scramble areas around the box.
        const fillers = remaining.filter(id => !usedSet.has(id));

        // ── Position attackers ───────────────────────────────────────
        const boxAnchorX = team === 'player' ? 87 : 13;
        const moveTo = (id, x, y, ms) => {
            if (id == null) return;
            this._move(
                id,
                this._clamp(x + (Math.random() - 0.5) * 2.5),
                this._clamp(y + (Math.random() - 0.5) * 2.5),
                ms,
            );
        };

        // Taker walks to the flag. The corner taker's run-up is then
        // choreographed before the cross fires at t=1700 ms.
        const standX = cornerX + sign * 2.5;
        const standY = cornerY;
        moveTo(takerId, standX, standY, 620);
        // Backstep diagonally inward at t≈800 ms (200 ms move), then
        // run forward to the ball at t≈1450 ms (240 ms move) so the
        // strike happens right as _deliverCornerCross fires (1700 ms).
        if (takerId != null) {
            const backX = standX + sign * 1.6;          // step inside, away from flag
            const backY = standY + (isTopFlag ? +1.0 : -1.0); // small lateral step
            setTimeout(() => this._move(takerId, backX, backY, 200), 800);
            setTimeout(() => this._move(takerId, standX, standY, 240), 1450);
        }

        // Resolve target points from the formation shape; per-variation
        // modulation tweaks the emphasis (short-corner pulls the spot
        // receiver to the flag, out-far emphasises the far post, etc.).
        const nearPt = mapPt(shape.near);
        const farPt  = mapPt(shape.far);
        const spotPt = mapPt(shape.spot);
        const edgePt = mapPt(shape.edge);
        const outletPt = mapPt(shape.outlet);
        const fillerPts = (shape.fillers || []).map(mapPt);

        if (variation === 'short') {
            // Short corner — the spot receiver moves to a short-pass
            // position near the flag. Other roles still crowd the box
            // (the short corner can chain into a deeper cross).
            const shortX = cornerX + sign * 7;
            const shortY = isTopFlag ? cornerY + 8 : cornerY - 8;
            moveTo(aerialSpot, shortX, shortY, 500);
            moveTo(aerialNear, nearPt.x + sign * 1, nearPt.y, 480);    // pull back slightly
            moveTo(aerialFar,  farPt.x + sign * 1,  farPt.y,  480);
            moveTo(edgeShooter, edgePt.x, edgePt.y, 500);
            moveTo(outlet, outletPt.x, outletPt.y, 540);
            fillerPts.forEach((pt, i) => {
                moveTo(fillers[i], pt.x, pt.y, 460 + i * 30);
            });
        } else if (variation === 'pull_back') {
            // Driven pull-back — edge shooter is the primary receiver,
            // pulled in slightly closer to the box. Aerial threats still
            // present to draw defenders away from the edge.
            moveTo(aerialNear, nearPt.x, nearPt.y, 480);
            moveTo(aerialFar,  farPt.x,  farPt.y,  480);
            moveTo(aerialSpot, spotPt.x, spotPt.y, 500);
            moveTo(edgeShooter, edgePt.x + sign * -3, edgePt.y, 500); // pull in
            moveTo(outlet, outletPt.x, outletPt.y, 540);
            fillerPts.forEach((pt, i) => {
                moveTo(fillers[i], pt.x, pt.y, 460 + i * 30);
            });
        } else {
            // in_near / out_far — full box crowding. out_far swings the
            // aerial emphasis to the far post (small offset shifts).
            const farBias = variation === 'out_far';
            moveTo(aerialNear, nearPt.x + (farBias ? sign * 1.5 : 0), nearPt.y, 480);
            moveTo(aerialFar,  farPt.x  + (farBias ? sign * -1.5 : 0), farPt.y, 480);
            moveTo(aerialSpot, spotPt.x, spotPt.y, 500);
            moveTo(edgeShooter, edgePt.x, edgePt.y, 520);
            moveTo(outlet, outletPt.x, outletPt.y, 540);
            fillerPts.forEach((pt, i) => {
                moveTo(fillers[i], pt.x, pt.y, 460 + i * 30);
            });
        }

        // ── GK + defenders ───────────────────────────────────────────
        // EVERY defender's x is expressed as `Pitch.fromOwnGoal(defSide, d)`
        // where d is the distance from own goal toward halfway. By
        // construction d ≤ 42 here, so all 11 defenders sit comfortably
        // in their own half (halfway is at d=50).
        const defSide = defTeam;
        const FROM = (d) => Pitch.fromOwnGoal(defSide, d);
        const oppTouchY = isTopFlag ? 75 : 25;  // touchline opposite the corner flag
        const sameTouchY = isTopFlag ? 25 : 75; // touchline on the corner-flag side

        // ── GK on the goal line. 15 % chance to come out and punch
        //    (only on crosses, not short corners). Comes out 5 units.
        const gkId = defTeam === 'player' ? 0 : 100;
        const gkV  = this._vis(gkId);
        const gkComesOut = variation !== 'short' && Math.random() < 0.15;
        if (gkV) {
            const gkY = isTopFlag ? 42 : 58;
            const gkX = gkComesOut ? FROM(13) : FROM(8);
            this.anim.animateMove(gkId, gkV.pitchX, gkV.pitchY, gkX, gkY, 480);
        }

        // ── Defender shape — formation-aware ('man' or 'zonal').
        const defShape =
            MatchFlow.CORNER_SHAPES[defenderFormation] ||
            MatchFlow.CORNER_SHAPES['442'];
        const style = defShape.defenderStyle || shape.defenderStyle || 'man';

        const allDef = this._outfield(defTeam);
        const defByHeading = allDef.slice().sort(
            (a, b) => (info(b).heading || 60) - (info(a).heading || 60),
        );
        const defByPace = allDef.slice().sort(
            (a, b) => (info(b).pace || 60) - (info(a).pace || 60),
        );
        const usedDef = new Set();

        // ── 3 markers in the 6-yard box (tallest by heading).
        //    Man-mark: shadow each attacker from the ball-side
        //    (between them and the corner flag), so the marker
        //    contests the cross first. We mark the SHAPE TARGET
        //    (nearPt / farPt / spotPt) — NOT the attacker's current
        //    visual position. The attacker moveTo()s above only
        //    SCHEDULE an animation; their pitchX hasn't moved yet.
        //    Reading the live position would strand the marker at
        //    wherever the attacker was caught (often midfield, well
        //    past the halfway line in the wrong half). Zonal style
        //    skips marking entirely — fixed 6-yd-box anchors.
        if (style === 'man') {
            const markPoints = [
                { atk: aerialNear, pt: nearPt },
                { atk: aerialFar,  pt: farPt },
                { atk: aerialSpot, pt: spotPt },
            ];
            markPoints.forEach(({ atk, pt }) => {
                if (!atk || !pt) return;
                const def = defByHeading.find(id => !usedDef.has(id));
                if (!def) return;
                usedDef.add(def);
                // 1.5 units ball-side of the attacker's target — i.e.
                // toward the corner flag (sign points the other way:
                // from flag toward attacker's own goal, so we subtract
                // sign * 1.5 to step toward the flag).
                moveTo(def, pt.x - sign * 1.5, pt.y, 480);
            });
        } else {
            const zonalMarkers = [
                [FROM(10), 44],
                [FROM(10), 50],
                [FROM(10), 56],
            ];
            zonalMarkers.forEach(([zx, zy], i) => {
                const d = defByHeading[i];
                if (!d) return;
                usedDef.add(d);
                moveTo(d, zx, zy, 480);
            });
        }

        // ── Outlet tracker (fastest unused) — 8 units inside own half
        //    from the halfway line, central. Picked by PACE so they
        //    can actually keep up with the attacker's outlet on a
        //    counter break.
        const outletTracker = defByPace.find(id => !usedDef.has(id));
        if (outletTracker) {
            usedDef.add(outletTracker);
            moveTo(outletTracker, FROM(42), 50, 540);
        }

        // ── Counter outlet — only when defending team's tactic is
        //    counter-attack. SECOND fastest sits a bit deeper in own
        //    half (12 units inside) on the opposite touchline from
        //    the corner so a clearance can find them in open space.
        if (defenderCounterAttack) {
            const counterOutlet = defByPace.find(id => !usedDef.has(id));
            if (counterOutlet) {
                usedDef.add(counterOutlet);
                moveTo(counterOutlet, FROM(38), oppTouchY, 560);
            }
        }

        // ── Remaining defenders — penalty-area zonal layer. Spots
        //    listed in priority order; the first N (= remaining count)
        //    are filled. Total layout in defending team's own half:
        //      • d=14, y=40/50/60   penalty-spot row
        //      • d=18, y=50         penalty-area D
        //      • d=22, y=oppTouchY  wide cover (opposite the corner)
        //      • d=20, y=sameTouchY wide cover (corner-side, used only
        //                           when no counter-outlet was placed)
        const zonalDefs = allDef.filter(id => !usedDef.has(id));
        const zonalSpots = [
            [FROM(14), 40],
            [FROM(14), 50],
            [FROM(14), 60],
            [FROM(18), 50],
            [FROM(22), oppTouchY],
            [FROM(20), sameTouchY],
        ];
        zonalDefs.forEach((id, i) => {
            const [zx, zy] = zonalSpots[i] || [FROM(16), 50];
            moveTo(id, zx, zy, 460 + i * 30);
        });

        // ── Deliver the cross at t=1700 ms ───────────────────────────
        // Positioning animations all complete by ~640 ms; the extra
        // ~1 s is a deliberate TENSION BEAT — the taker stands over
        // the ball, attackers settle in the box, defenders pick up
        // their markers, GK eyes the delivery, THEN the cross fires.
        // Scaled by _ms so at Normal speed this becomes ~4.7 s of
        // visible build-up before contact, matching how a real corner
        // reads on TV.
        setTimeout(() => {
            this._deliverCornerCross({
                team, defTeam, variation,
                takerId, aerialNear, aerialFar, aerialSpot, edgeShooter, outlet,
                gkComesOut, gkId,
                cornerX, cornerY, isTopFlag, sign,
            });
        }, this._ms(1700));

        // 1700 base tension beat + ~540 cross flight + ~560 contest +
        // ~1500 outcome animation, all scaled. The contest can chain
        // into goal/save/scramble which adds its own time on top, but
        // the SIM owns those outcome emits — caller awaits the cross
        // visual only; outcome emits are awaited separately by the
        // outer chain.
        return this._ms(1700) + this._ms(540) + this._ms(560) + 100;
    }

    // Cross delivery — picks target by variation, plays the ball flight,
    // schedules the contest at impact.
    _deliverCornerCross(ctx) {
        const { team, variation, takerId, aerialNear, aerialFar, aerialSpot,
                edgeShooter, gkComesOut, gkId, cornerX, cornerY, sign } = ctx;

        // ── Short corner — taker plays a short pass, action ends here.
        // The sim's next event tick continues from the new ball owner.
        if (variation === 'short' && aerialSpot != null) {
            this._evPass({ passer: takerId, receiver: aerialSpot, team });
            return;
        }

        // ── Cross variations — pick the target.
        let target = null;
        if (variation === 'in_near' && aerialNear != null) {
            const v = this._vis(aerialNear);
            if (v) target = { x: v.pitchX, y: v.pitchY, who: aerialNear };
        } else if (variation === 'out_far' && aerialFar != null) {
            const v = this._vis(aerialFar);
            if (v) target = { x: v.pitchX, y: v.pitchY, who: aerialFar };
        } else if (variation === 'pull_back' && edgeShooter != null) {
            const v = this._vis(edgeShooter);
            if (v) target = { x: v.pitchX, y: v.pitchY, who: edgeShooter };
        }
        // Fallback to a box-area random target.
        if (!target) {
            target = {
                x: team === 'player' ? 86 + Math.random() * 6 : 8 + Math.random() * 6,
                y: 38 + Math.random() * 24,
                who: null,
            };
        }

        // ── Ball flight by variation type. Driven through walker
        //    physics so the ball has true Z + curl (Magnus-like spin
        //    bends the trajectory toward / away from goal).
        //   in_near  — in-swinger, curls toward the goal mouth
        //   out_far  — out-swinger, curls away from the GK
        //   pull_back — driven low to the edge, no curl
        const walker = this._walker || (window.sim && window.sim.walker);
        if (walker?.shootPhysical) {
            walker.placeBall(cornerX, cornerY);
            if (variation === 'pull_back') {
                walker.shootPhysical(target.x, target.y, {
                    power: 65, height: 0.25, friction: 20,
                    stopAtPitchExit: false,
                });
            } else {
                const taker = this._playerInfo?.[takerId];
                const crossSkill = (taker?.crossing || 60);
                // Curl sign: positive curls one way, negative the
                // other. Renderer applies it perpendicular to velocity
                // (u/s² acceleration).
                const baseCurl = variation === 'in_near' ? 90 : -90;
                const curl = baseCurl * (0.6 + (crossSkill - 50) * 0.012) * sign;
                walker.shootPhysical(target.x, target.y, {
                    power: 60,
                    height: 1.3,
                    curl,
                    friction: 18,
                    stopAtPitchExit: false,
                });
            }
        } else {
            // Fallback for callers without a walker (test scenarios).
            if (variation === 'pull_back') {
                this._animBall(target.x, target.y, 380, false);
            } else {
                const taker = this._playerInfo?.[takerId];
                const crossSkill = (taker?.crossing || 60);
                const baseCurve = variation === 'in_near' ? -6 : 6;
                const curveAmount = baseCurve * (0.6 + (crossSkill - 50) * 0.012) * sign;
                this._animBallCurvedShot(cornerX, cornerY, target.x, target.y,
                    curveAmount, 540);
            }
        }

        this._applyPush(team, 8);

        // ── Resolve the aerial contest at impact (~560 ms after the cross).
        setTimeout(() => {
            this._resolveCornerContest({
                ...ctx,
                target,
            });
        }, this._ms(560));
    }

    // Attribute-weighted contest at the cross's impact point. Picks the
    // single player who connects with the ball from the candidates close
    // enough to challenge for the header.
    _resolveCornerContest(ctx) {
        const { team, defTeam, target, gkComesOut, gkId, edgeShooter, sign } = ctx;
        const info = (id) => this._playerInfo?.[id] || {};
        const distTo = (id) => {
            const v = this._vis(id);
            return v ? Math.hypot(v.pitchX - target.x, v.pitchY - target.y) : Infinity;
        };

        // Three closest attackers and defenders within 12 units of the
        // ball — anyone further away can't realistically challenge.
        const atkCandidates = this._outfield(team)
            .map(id => ({ id, d: distTo(id) }))
            .sort((a, b) => a.d - b.d)
            .slice(0, 3)
            .filter(c => c.d < 12);
        const defCandidates = this._outfield(defTeam)
            .map(id => ({ id, d: distTo(id) }))
            .sort((a, b) => a.d - b.d)
            .slice(0, 3)
            .filter(c => c.d < 12);

        const scored = [];
        for (const { id, d } of atkCandidates) {
            const p = info(id);
            // Heading dominates aerial contests; strength helps win the
            // physical battle; finishing adds the "directing it on
            // target" element.
            const score = (p.heading || 60) * 0.5
                        + (p.strength || 60) * 0.3
                        + (p.finishing || 60) * 0.2
                        - d * 1.5;
            scored.push({ id, score, kind: 'atk' });
        }
        for (const { id, d } of defCandidates) {
            const p = info(id);
            // Marking + anticipation matter more than finishing for
            // defenders. Strength still helps win the duel.
            const score = (p.heading || 60) * 0.4
                        + (p.strength || 60) * 0.3
                        + (p.marking || 60) * 0.2
                        + (p.anticipation || 60) * 0.1
                        - d * 1.5;
            scored.push({ id, score, kind: 'def' });
        }
        if (gkComesOut) {
            const d = distTo(gkId);
            if (d < 12) {
                const p = info(gkId);
                const score = (p.reflexes || 60) * 0.4
                            + (p.handling || 60) * 0.4
                            + (p.composure || 60) * 0.2
                            - d * 1.0;     // GK penalised less for distance — claims it
                scored.push({ id: gkId, score, kind: 'gk' });
            }
        }
        if (!scored.length) return;

        // Weighted pick — convert scores to non-negative weights, then
        // pick proportionally. Higher-rated player wins more often but
        // not always (the contest still has some randomness).
        const minScore = Math.min(...scored.map(c => c.score));
        const weights = scored.map(c => Math.max(1, c.score - minScore + 10));
        const totalW = weights.reduce((s, w) => s + w, 0);
        let r = Math.random() * totalW;
        let winner = scored[0];
        for (let i = 0; i < scored.length; i++) {
            r -= weights[i];
            if (r <= 0) { winner = scored[i]; break; }
        }

        // Apply the outcome.
        if (winner.kind === 'atk') {
            // Attacker wins the header — ball goes to them, the sim's
            // next tick resolves the shot (goal / save / miss / bar).
            this._ballTo(winner.id, 220);
        } else if (winner.kind === 'def') {
            // Defender wins — quick contact then clears. Ball flies out
            // to the edge of the box; if the edgeShooter is lurking
            // there, they pick it up for a SECOND-BALL shot.
            this._ballTo(winner.id, 200);
            setTimeout(() => {
                const clearX = team === 'player'
                    ? 70 + Math.random() * 8
                    : 22 + Math.random() * 8;
                const clearY = 50 + (Math.random() - 0.5) * 22;
                this._animBall(clearX, clearY, 440, true);
                // Second-ball pickup
                const esV = edgeShooter != null ? this._vis(edgeShooter) : null;
                if (esV) {
                    const distToClear = Math.hypot(esV.pitchX - clearX, esV.pitchY - clearY);
                    if (distToClear < 9) {
                        setTimeout(() => this._ballTo(edgeShooter, 220), this._ms(460));
                    }
                }
            }, this._ms(240));
        } else if (winner.kind === 'gk') {
            // GK claims — ball secured. The keeper now has possession;
            // the sim will continue with a goal kick / GK distribution
            // on the next tick.
            this._ballTo(gkId, 220);
        }
    }

    // ─── Throw-in ─────────────────────────────────────────────────────────────────
    // Thrower walks to touchline. Two teammates move nearby to receive.
    // After pause the ball is thrown infield.

    _evThrowin({ team, sideY, throwX, throwerId, attackerFormation, defenderFormation }) {
        if (!team) return;
        const defTeam = team === 'player' ? 'cpu' : 'player';
        const sy = sideY != null ? sideY : (Math.random() > 0.5 ? 2 : 98);
        const tx = throwX != null ? throwX : 18 + Math.random() * 64;
        const isTopTouchline = sy < 50;

        // Detect the throw-in's pitch SECTION from the attacker's
        // perspective. Player team attacks RIGHT → high x is the
        // attacking third. CPU attacks LEFT → low x is attacking.
        // Mid third is roughly 33..67 regardless of team.
        const section = (() => {
            if (team === 'player') {
                if (tx > 67) return 'attacking_third';
                if (tx > 33) return 'middle_third';
                return 'own_third';
            } else {
                if (tx < 33) return 'attacking_third';
                if (tx < 67) return 'middle_third';
                return 'own_third';
            }
        })();
        const shape =
            MatchFlow.THROWIN_SHAPES[section]?.[attackerFormation] ||
            MatchFlow.THROWIN_SHAPES[section]?.['442'] ||
            MatchFlow.THROWIN_SHAPES.middle_third['442'];

        // Coord helpers — stored coords assume player team attacking
        // right + top touchline. Mirror x for cpu, y for bottom touchline.
        // For player team in attacking third, the x stored (e.g. 87)
        // already lines up. For middle/own third stored xs are toward
        // the team's own goal, which for cpu we mirror to the opposite end.
        const mapX = (x) => team === 'player' ? x : (100 - x);
        const mapY = (y) => isTopTouchline ? y : (100 - y);
        const mapPt = (pt) => ({ x: mapX(pt.x), y: mapY(pt.y) });

        // Ball sits exactly ON the touchline (y=0 or y=100), not the
        // 2-units-inside default that older callers used. The thrower
        // dot will stand BEYOND it (y=-3 or y=103) so the visual reads
        // as "outside the field of play, about to throw" instead of
        // both ball and thrower sitting inside the pitch.
        const ballY = isTopTouchline ? 0 : 100;
        this._ballOwner = null;
        this._placeBall(tx, ballY);

        // ── Freeze drift while the throw-in plays out. Without this,
        // the ~700 ms drift cadence pulls receivers/opponents back to
        // their phase heatmap targets in the middle of the sequence.
        const lockedIds = [...this._ids(team), ...this._ids(defTeam)];
        lockedIds.forEach(id => this._scriptedIds.add(id));
        const POLL_MS      = this._ms(400);
        const MAX_LOCK_MS  = this._ms(3500);
        const lockStart    = performance.now();
        const checkRelease = () => {
            if (!lockedIds.some(id => this._scriptedIds.has(id))) return;
            const elapsed = performance.now() - lockStart;
            const ownerTeam = this._ballOwner != null
                ? (this._ballOwner < 100 ? 'player' : 'cpu')
                : null;
            // Release when the receiver has the ball (sequence done)
            // OR the safety cap is hit.
            if (ownerTeam || elapsed > MAX_LOCK_MS) {
                lockedIds.forEach(id => this._scriptedIds.delete(id));
            } else {
                setTimeout(checkRelease, POLL_MS);
            }
        };
        setTimeout(checkRelease, this._ms(1500));

        // Thrower walks OUTSIDE the pitch to a spot a couple of units
        // beyond the touchline — that's where a real player stands to
        // take a throw-in. Use the ID supplied by the outer sim (so
        // the commentary names and the animated player are the same
        // person). Fall back to the nearest teammate when the ID is
        // missing or stale, and only truly random as a last resort.
        let thrower = (throwerId != null && this._vis(throwerId))
            ? throwerId
            : this._pickNearTeamId(team, tx, sy);
        if (thrower == null) thrower = this._randOf(team);
        const throwerOutY = isTopTouchline ? -3 : 103;
        if (thrower != null) {
            // Bypass the standard _move clamp (which keeps players
            // inside 3..97) — the throw-in is the one moment the dot
            // should sit OUTSIDE the playable area.
            const v = this._vis(thrower);
            if (v) {
                this.anim.animateMove(
                    thrower,
                    v.pitchX, v.pitchY,
                    tx, throwerOutY,
                    this._ms(480),
                );
            }
        }
        // Used below for receiver assignment — the thrower is excluded
        // from the candidate list so we don't pick them to receive
        // their own throw.
        const throwerIdResolved = thrower;

        // Position the receivers per the formation shape — pick
        // closest available teammates (excluding the thrower) so
        // the assignment lines up with who's physically nearby.
        const teamIds = this._outfield(team).filter(id => id !== throwerIdResolved);
        const usedTeam = new Set();
        const recvPts = (shape.receivers || []).map(mapPt);
        const receiverIds = [];
        recvPts.forEach((pt, i) => {
            const pick = teamIds
                .filter(id => !usedTeam.has(id))
                .map(id => {
                    const v = this._vis(id);
                    return v ? { id, d: Math.hypot(v.pitchX - pt.x, v.pitchY - pt.y) } : null;
                })
                .filter(Boolean)
                .sort((a, b) => a.d - b.d)[0];
            if (pick) {
                usedTeam.add(pick.id);
                receiverIds.push(pick.id);
                this._move(pick.id, pt.x, pt.y, 500 + i * 80);
            }
        });

        // Defenders press the corresponding receivers (closest-defender
        // assignment to each preset opponent target).
        const oppIds  = this._outfield(defTeam);
        const oppPts  = (shape.opponents || []).map(mapPt);
        const usedOpp = new Set();
        oppPts.forEach((pt, i) => {
            const pick = oppIds
                .filter(id => !usedOpp.has(id))
                .map(id => {
                    const v = this._vis(id);
                    return v ? { id, d: Math.hypot(v.pitchX - pt.x, v.pitchY - pt.y) } : null;
                })
                .filter(Boolean)
                .sort((a, b) => a.d - b.d)[0];
            if (pick) {
                usedOpp.add(pick.id);
                this._move(pick.id, pt.x, pt.y, 520 + i * 60);
            }
        });

        // ── Delivery ────────────────────────────────────────────
        // Long throws to attacking-third boxes get a higher arc and
        // land at the primary receiver (first in shape.receivers).
        // Short throws fire flat to the closest receiver.
        const isLong = shape.delivery === 'long';
        const setupDelay = isLong ? 900 : 680;
        setTimeout(() => {
            // Re-pick receiver in case positions shifted slightly.
            let recvId = receiverIds[0];
            if (!isLong) {
                // Short throw — pick whichever receiver is closest to
                // the thrower right now (handles late-arriving runners).
                const tv = this._vis(throwerIdResolved);
                if (tv && receiverIds.length) {
                    recvId = receiverIds
                        .map(id => {
                            const v = this._vis(id);
                            return v ? { id, d: Math.hypot(v.pitchX - tv.pitchX, v.pitchY - tv.pitchY) } : null;
                        })
                        .filter(Boolean)
                        .sort((a, b) => a.d - b.d)[0]?.id;
                }
            }
            if (recvId == null) return;
            const rv = this._vis(recvId);
            if (!rv) return;
            this._ballOwner = null;
            // Distance is measured from the ball's actual position
            // (on the touchline) — was previously measured from `sy`
            // (2 or 98) which read as a 2-unit shorter throw.
            const dist = Math.hypot(rv.pitchX - tx, rv.pitchY - ballY);
            const ballMs = this._ballDurationMs(dist, isLong
                ? MatchFlow.BALL_SHOT_MPS * 0.65
                : MatchFlow.BALL_AVG_MPS);
            this._animBall(rv.pitchX, rv.pitchY, ballMs, isLong);
            setTimeout(() => {
                this._ballTo(recvId, 220);
                this._applyPush(team, isLong ? 2.5 : 1.5);
            }, ballMs + 30);
        }, setupDelay);

        // setupDelay (raw) + ball flight (scaled) + 30 ms + 220 ms
        // ball-to-receiver (scaled). Long throws sit ~5 ms longer due
        // to the higher arc; the ball duration captures that.
        // ballMs is computed at setup time (~150-400 ms base), but a
        // rough upper bound suffices for the await:
        const estMs = isLong ? 600 : 320;
        return setupDelay + this._ms(estMs) + 30 + this._ms(220) + 60;
    }

    // ─── Free kick ────────────────────────────────────────────────────────────────
    // Attacking team lines up at the spot. Defending team builds a 4-man wall
    // 10 pitch units from the ball. GK holds goal line behind wall.
    // After 1.2 s the kick is played.

    _evFreekick({ team, x, y, takerId, section }) {
        if (!team) return;
        const defTeam = team === 'player' ? 'cpu' : 'player';

        // Default to a spot in the attacking half if not supplied
        const bx = x != null ? x : (team === 'player' ? 62 + Math.random() * 20 : 18 + Math.random() * 20);
        const by = y != null ? y : 28 + Math.random() * 44;

        // Infer section if the caller didn't pass one (legacy callers
        // sending only x/y still get section-aware behaviour).
        const sec = section || (() => {
            if (team === 'player') {
                if (bx > 67) return 'attacking_third';
                if (bx > 33) return 'middle_third';
                return 'own_third';
            }
            if (bx < 33) return 'attacking_third';
            if (bx < 67) return 'middle_third';
            return 'own_third';
        })();

        // Resolve the taker. Prefer the slot ID supplied by the outer
        // sim (so commentary + animated dot stay in sync). Fall back
        // to the nearest teammate to the ball, then a random outfield
        // player. Same robustness ladder as _evThrowin.
        const takerSlotId =
            (takerId != null && this._vis(takerId))
                ? takerId
                : (this._pickNearTeamId(team, bx, by) ?? this._randOf(team));

        // Ball placed on the foul spot by the referee — no flight in.
        this._ballOwner = null;
        this._placeBall(bx, by);

        // ── Walk-to-ball cadence ──────────────────────────────
        // The taker dot walks from wherever they were to the spot a
        // couple of units behind the ball. Animation + the prep-pause
        // before the kick BOTH scale with how far they had to walk —
        // a midfielder taking a kick 30 units away shouldn't feel
        // instant. Distance is measured in pitch units (0..100).
        const takerPos = this._vis(takerSlotId);
        const standX = bx + (team === 'player' ? -3 : 3);
        const standY = by;
        const walkDist = takerPos
            ? Math.hypot(takerPos.pitchX - standX, takerPos.pitchY - standY)
            : 6;
        // 30 ms/unit + a 200 ms minimum for short shuffles, capped at
        // 1400 ms so a wild outlier doesn't stall the match.
        const walkMs   = Math.min(1400, 200 + Math.round(walkDist * 30));
        // Sec-aware prep beat after the walk lands. Free kicks need
        // visible composure time — wall lineup, ref signal, taker
        // settling over the ball. Attacking-third gets the most
        // tension; deep restarts are quicker but still deliberate.
        // (Goal kicks have their own choreography in _evGoalKick.)
        const prepBeat = sec === 'attacking_third' ? 1600
                       : sec === 'middle_third'    ? 1000
                       :                              650;
        const kickDelay = walkMs + prepBeat;

        // Only the attacking-third FK gets the wall + GK setup. Other
        // sections are quiet restarts — no need for the visual drama.
        if (sec === 'attacking_third') {
            const wallX = this._clamp(team === 'player' ? bx + 10 : bx - 10);
            const wallIds = this._outfield(defTeam)
                .filter(id => id !== takerSlotId)
                .slice(0, 4);
            wallIds.forEach((id, i) => {
                const wallY = this._clamp(by + (i - 1.5) * 3.8);
                this._move(id, wallX, wallY, 500 + i * 70);
            });
            this._outfield(defTeam).filter(id => !wallIds.includes(id)).forEach((id, i) => {
                const t = this._targetPos(id);
                if (t) this._move(id, t.x, this._clamp(t.y + (Math.random()-0.5)*4), 620 + i * 90);
            });
            const gkId  = defTeam === 'player' ? 0 : 100;
            const gkHomeX = defTeam === 'player' ? 8 : 92;
            const gkV   = this._vis(gkId);
            if (gkV) {
                this.anim.animateMove(gkId, gkV.pitchX, gkV.pitchY,
                    gkHomeX, this._clamp(by + (Math.random()-0.5)*8), 520);
            }
        } else {
            // Mid / own third — defenders just hold shape; no wall.
            this._outfield(defTeam).forEach((id, i) => {
                const t = this._targetPos(id);
                if (t) this._move(id, t.x, this._clamp(t.y + (Math.random()-0.5)*4), 520 + i * 50);
            });
        }

        // ── Attacking team: taker + runners ───────────────────
        const atkIds = this._outfield(team);
        const others = takerSlotId != null
            ? atkIds.filter(id => id !== takerSlotId)
            : atkIds.slice();

        // Taker walks to the ball — duration scaled by distance.
        // Then backstep + run-up just before delivery so the kick has
        // visible momentum. Backstep direction is opposite the kick
        // direction; run-up returns to the stand spot at impact time.
        if (takerSlotId != null) {
            this._move(takerSlotId, standX, standY, walkMs);
            // Place ball ~1.2 units in front of the taker in the kick
            // direction (sec-dependent: attacking-third arcs toward the
            // box, mid/own-third pass forward).
            const kickDirX = sec === 'attacking_third'
                ? (team === 'player' ? 1 : -1)
                : (team === 'player' ? 1 : -1);
            const ballSpotX = bx + kickDirX * 0;     // ball stays at foul spot
            const ballSpotY = by;
            // Backstep ~1.6 units AWAY from kick direction.
            const backStepX = standX - kickDirX * 1.6;
            const backStepY = standY;
            // Run-up — back to stand spot, ending right at strike time.
            const RUN_MS = 240;
            const BACK_MS = 200;
            // Timing: walkMs → arrived. Then backstep starts a beat after.
            const backStart  = walkMs + 120;
            const backFinish = backStart + BACK_MS;
            const runStart   = kickDelay - RUN_MS;
            setTimeout(() => this._move(takerSlotId, backStepX, backStepY, BACK_MS), backStart);
            setTimeout(() => this._move(takerSlotId, standX, standY, RUN_MS),
                Math.max(backFinish + 60, runStart));
        }
        // Decoy / dummy run alongside the taker — short delivery
        // option in mid / own third.
        if (others.length > 0) {
            this._move(others[0], bx + (team === 'player' ? -5 : 5), this._clamp(by + 5), 420);
        }

        // In attacking third, the rest pile into the box. In mid /
        // own third, they hold their phase shape — no goalmouth
        // crowd makes sense.
        if (sec === 'attacking_third') {
            const pBoxAnchorX = team === 'player' ? 83 : 17;
            others.slice(1, 5).forEach((id, i) => {
                const px = this._clamp(pBoxAnchorX + (Math.random()-0.5)*12);
                const py = this._clamp(35 + i * 9 + (Math.random()-0.5)*6);
                this._move(id, px, py, 560 + i * 80);
            });
        } else {
            others.slice(1).forEach((id, i) => {
                const t = this._targetPos(id);
                if (t) this._move(id, t.x, this._clamp(t.y + (Math.random()-0.5)*4), 560 + i * 60);
            });
        }

        // ── Delivery ──────────────────────────────────────────
        // attacking_third — lofted ball into the box, FWDs make a run.
        // middle_third    — flat pass / through-ball into space.
        // own_third       — short pass; occasional long ball up.
        setTimeout(() => {
            this._ballOwner = null;

            let targetX, targetY, ballMs, ballArc, postKick;
            if (sec === 'attacking_third') {
                targetX = team === 'player' ? 82 + Math.random() * 10 : 8 + Math.random() * 10;
                targetY = 33 + Math.random() * 34;
                ballMs  = 540;
                ballArc = true;
                this._applyPush(team, 5);
                postKick = 580;
            } else if (sec === 'middle_third') {
                // Pick a forward target — long-pass arc.
                const fwdIds = others.length ? others : atkIds;
                const aim = fwdIds[Math.floor(Math.random() * fwdIds.length)];
                const av = aim != null ? this._vis(aim) : null;
                targetX = av ? av.pitchX : (team === 'player' ? 70 + Math.random()*15 : 15 + Math.random()*15);
                targetY = av ? av.pitchY : (30 + Math.random()*40);
                ballMs  = 480;
                ballArc = true;
                this._applyPush(team, 3);
                postKick = 460;
            } else {
                // own_third — short flat pass to nearest non-taker.
                const recvId = others.length
                    ? (this._pickNearTeamId(team, bx, by) ?? others[0])
                    : null;
                const rv = recvId != null ? this._vis(recvId) : null;
                targetX = rv ? rv.pitchX : (team === 'player' ? bx + 10 : bx - 10);
                targetY = rv ? rv.pitchY : this._clamp(by + (Math.random()-0.5)*8);
                ballMs  = 360;
                ballArc = false;
                this._applyPush(team, 1.5);
                postKick = 320;
            }

            // Z-attribute: dead-ball deliveries lift higher than open-
            // play passes. Attacking-third FK = high lob into the box;
            // mid-third = standard arc; short pass stays flat.
            const fkArcH = sec === 'attacking_third' ? 1.5
                         : sec === 'middle_third'    ? 1.0
                         :                              null;
            this._animBall(targetX, targetY, ballMs, ballArc, fkArcH);

            setTimeout(() => {
                // Receiver — for attacking-third, anyone in the box.
                // For mid / own third, pick the dot nearest the
                // landing point so the ball lands on a real player.
                let recvId;
                if (sec === 'attacking_third') {
                    const recvPool = others.length > 0 ? others : atkIds;
                    recvId = recvPool.length > 0
                        ? recvPool[Math.floor(Math.random() * recvPool.length)]
                        : null;
                } else {
                    recvId = this._pickNearTeamId(team, targetX, targetY)
                        ?? (others[0] ?? atkIds[0] ?? null);
                }
                if (recvId != null) this._ballTo(recvId, 280);
            }, postKick);
        }, kickDelay);

        // kickDelay (raw) + ball arc (scaled) + postKick (raw) +
        // 280 ball-to-recv (scaled). Total covers the full sequence
        // so the outer sim's await gaps the next event accordingly.
        const ballMsEst    = sec === 'attacking_third' ? 540 : sec === 'middle_third' ? 480 : 360;
        const postKickEst  = sec === 'attacking_third' ? 580 : sec === 'middle_third' ? 460 : 320;
        return kickDelay + this._ms(ballMsEst) + postKickEst + this._ms(280) + 60;
    }

    // ─── Penalty ────────────────────────────────────────────────────────────────
    // Setup-only dead-ball scene. The simulator resolves the kick immediately
    // after awarding it and emits goal/save/miss as separate events, so this
    // handler only places the ball, taker, goalkeeper, and rebound runners.

    _evPenalty({ team, taker } = {}) {
        if (!team) return;
        const defTeam = team === 'player' ? 'cpu' : 'player';
        const spotX = team === 'player' ? 89 : 11;
        // GK stands ON the goal line until the ball is struck.
        // pitchX=100/0 IS the goal line — the SVG's pitch rect ends
        // there, the goal-mouth net is drawn beyond it. We use the
        // unclamped `anim.animateMove` so the GK reaches the line
        // (the `_move` helper would clamp the target back to 97).
        const goalLineX = team === 'player' ? 100 : 0;
        const dir = team === 'player' ? -1 : 1;

        this._ballOwner = null;
        this._placeBall(spotX, 50);

        const lockedIds = [...this._ids(team), ...this._ids(defTeam)];
        lockedIds.forEach(id => this._scriptedIds.add(id));
        setTimeout(() => {
            lockedIds.forEach(id => this._scriptedIds.delete(id));
        }, this._ms(2600));

        const info = (id) => this._playerInfo?.[id] || {};
        const atkIds = this._outfield(team);
        const takerId =
            taker && atkIds.find(id => info(id)?.id === taker.id) != null
                ? atkIds.find(id => info(id)?.id === taker.id)
                : atkIds.slice().sort((a, b) => {
                    const bp = info(b), ap = info(a);
                    const bScore = (bp.composure || 60) + (bp.finishing || 60);
                    const aScore = (ap.composure || 60) + (ap.finishing || 60);
                    return bScore - aScore;
                })[0];

        if (takerId != null) {
            this._move(takerId, spotX + dir * 5, 50, 520);
        }

        const gkId = defTeam === 'player' ? 0 : 100;
        const gkV = this._vis(gkId);
        if (gkV) {
            this.anim.animateMove(
                gkId,
                gkV.pitchX,
                gkV.pitchY,
                goalLineX,
                50,
                this._ms(560),
            );
        }

        // Everyone else waits outside the penalty area, ready for a rebound.
        const edgeX = team === 'player' ? 73 : 27;
        const atkEdge = atkIds.filter(id => id !== takerId).slice(0, 4);
        const defEdge = this._outfield(defTeam).slice(0, 5);
        const edgeYs = [34, 42, 58, 66, 50];

        atkEdge.forEach((id, i) => {
            this._move(id, edgeX + dir * (i % 2 ? 2 : 0), edgeYs[i] || 50, 620 + i * 60);
        });
        defEdge.forEach((id, i) => {
            this._move(id, edgeX + dir * -3, edgeYs[i] || 50, 640 + i * 55);
        });

        // Setup-only — taker + GK + rebound runners in place. The
        // SIM owns the kick outcome and awaits the setup separately.
        // 640 + 5*55 = 915 longest setup move, scaled. The outer sim
        // adds its own 2200 ms tension beat via setTimeout before the
        // outcome event.
        return this._ms(915) + 60;
    }

    // ─── Offside ──────────────────────────────────────────────────────────────────
    // Assistant raises flag. Play stops. Ball handed to defending team.

    _evOffside({ team, x, y }) {
        if (!team) return;
        const defTeam = team === 'player' ? 'cpu' : 'player';

        // Ball snaps to the offside line (where flag is raised). Prefer the engine zone's
        // Y if provided so the flag falls on the same lane the attack was building down.
        const line = this.getOffsideLine(team);
        const flagX = line != null ? line : (x != null ? x : (team === 'player' ? 75 : 25));
        const flagY = y != null ? y : 50 + (Math.random()-0.5)*28;
        this._ballOwner = null;
        this._animBall(flagX, flagY, 350);

        // Attackers must retreat behind the ball — drop shape back
        this._applyPush(team, -5);

        // Defending team takes the indirect free kick — prefer a defender near the flag
        setTimeout(() => {
            const recvId = this._pickNearTeamId(defTeam, flagX, flagY) ?? this._randOf(defTeam);
            if (recvId != null) {
                this._ballTo(recvId, 380);
                this._applyPush(defTeam, 2);
            }
        }, 900);
        // 900 raw + 380 ball-to-receiver (scaled).
        return 900 + this._ms(380) + 60;
    }

    _evPossession({ team, x, y } = {}) {
        if (!team) return;
        // Prefer a player near the zone where possession was won so the ball animates into
        // that area — gives a believable "kick-off / restart from this zone" feel.
        const pid = (x != null && y != null) ? this._pickNearTeamId(team, x, y) : null;
        const id = pid ?? this._randOf(team);
        if (id) {
            this._ballTo(id, 380);
            this._applyPush(team, 2);
        }
        return this._ms(380) + 60;
    }

}
