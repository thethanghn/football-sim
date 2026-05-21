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
    // V4 role heatmaps — one anchor point per (role, phase). Coordinates
    // are pitch units for the PLAYER team attacking +X; CPU is mirrored
    // on X only at lookup time (Y stays — touchlines are the same for
    // both teams). y === 'home' means "preserve the player's natural
    // home Y so the top CB stays top and the bottom CB stays bottom".
    //
    // Three phases: defend / midfield / attack. Discrete — when a phase
    // boundary is crossed (e.g. ball reaches the opp half) the target
    // jumps; the move-animation duration (700-1400 ms) smooths the
    // transition visually.
    //
    // Wingbacks are deliberately MUCH higher in the attack phase than
    // plain fullbacks (LB.attack.x = 52 vs LWB.attack.x = 68) — that's
    // the whole point of the role.
    static V4_HEATMAPS = {
        GK:  { defend: { x:  8, y: 50 },     midfield: { x: 12, y: 50 },     attack: { x: 18, y: 50 }     },
        CB:  { defend: { x: 20, y: 'home' }, midfield: { x: 28, y: 'home' }, attack: { x: 40, y: 'home' } },
        LB:  { defend: { x: 22, y: 12 },     midfield: { x: 35, y: 10 },     attack: { x: 52, y:  8 }     },
        RB:  { defend: { x: 22, y: 88 },     midfield: { x: 35, y: 90 },     attack: { x: 52, y: 92 }     },
        LWB: { defend: { x: 25, y: 12 },     midfield: { x: 50, y:  8 },     attack: { x: 68, y:  5 }     },
        RWB: { defend: { x: 25, y: 88 },     midfield: { x: 50, y: 92 },     attack: { x: 68, y: 95 }     },
        CDM: { defend: { x: 32, y: 50 },     midfield: { x: 42, y: 50 },     attack: { x: 50, y: 50 }     },
        CM:  { defend: { x: 38, y: 'home' }, midfield: { x: 50, y: 'home' }, attack: { x: 60, y: 'home' } },
        CAM: { defend: { x: 45, y: 50 },     midfield: { x: 58, y: 50 },     attack: { x: 72, y: 50 }     },
        LM:  { defend: { x: 40, y: 14 },     midfield: { x: 55, y: 12 },     attack: { x: 70, y:  8 }     },
        RM:  { defend: { x: 40, y: 86 },     midfield: { x: 55, y: 88 },     attack: { x: 70, y: 92 }     },
        LW:  { defend: { x: 45, y: 10 },     midfield: { x: 60, y:  8 },     attack: { x: 80, y:  5 }     },
        RW:  { defend: { x: 45, y: 90 },     midfield: { x: 60, y: 92 },     attack: { x: 80, y: 95 }     },
        ST:  { defend: { x: 60, y: 'home' }, midfield: { x: 70, y: 'home' }, attack: { x: 85, y: 'home' } },
        CF:  { defend: { x: 55, y: 50 },     midfield: { x: 65, y: 50 },     attack: { x: 80, y: 50 }     },
    };

    // Roles that count as forwards for the offside-clamp rule.
    static V4_FORWARD_ROLES = new Set(['ST', 'CF', 'LW', 'RW', 'LM', 'RM', 'CAM']);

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
        this._winger     = null;
        this._gkTimer    = null;
        this._ballCancel = null;

        this._home = new Map();
        this._push = { player: 0, cpu: 0 };
        this._ballOwner = null;

        // Per-id player info (position, instructions) — set by the simulator after init().
        // Used by _pushMult, _driftTick, _wingerTick to apply individual instructions.
        this._playerInfo = {};

        // When true, the kickoff is being set up / hasn't been taken yet.
        // Drift / winger / GK ticks are suspended; the simulator also skips events.
        this._kickoffMode = false;

        // Attacker movement mode per team.
        // 'hold' → FWDs hover just behind the defensive line (onside).
        // 'run'  → FWDs are making a timed run past the line (off the ball or through ball).
        this._fwdMode     = { player: 'hold', cpu: 'hold' };
        this._fwdRunTimer = { player: null,   cpu: null   };

        // ── Movement engine A/B ────────────────────────────────────────
        // V1 — legacy drift: 4 random outfielders per team per tick, fixed
        //      base amplitudes, 1900ms cadence. Original CM-01/02-style.
        // V2 — CM 03/04-style: all 22 outfielders drift each tick with
        //      pace-scaled amplitude + team-phase nudge, 1300ms cadence,
        //      ball owner skipped so event animations aren't cancelled.
        // V3 — V2 + vision cones + dribble swerve + GK rush + ball juggle.
        // V4 — phase-aware shape + autonomous ball-carrier decisions
        //      (shoot / through-ball / pass / dribble / carry).
        // The choice persists in localStorage so the user can A/B across
        // reloads.
        this.engineVersion = this._loadEngineVersion();

        // V4 ball-carrier autonomy is OFF. Both the real match and
        // the test harness drive every carrier decision through an
        // outer event source (football-sim.js's generateEvent in
        // production, tests/test-match.html's autoTickFire in the harness).
        // The legacy `_carrierActV4` helper is kept around for future
        // AI experiments but isn't called from `_driftTickV4`.
        this._carrierAutonomy   = false;
        this._lastCarrierActMs  = 0;

        // Scripted scenarios (tests/test-match.html) add IDs here so their
        // explicit _move calls don't fight V4 drift. Drift / winger /
        // GK ticks all skip IDs in this set. Empty by default — pure
        // V4 / V3 / V2 / V1 behaviour for every player.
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
    //   Time:       Game time runs ~60× faster than wall-clock at fast
    //               match-speed (90 min in ~90 s). Pure compression would
    //               put a typical player at 330 m/s on screen — invisible.
    //               We slow the visual to ~1/7 of pure compression so the
    //               eye can follow each run: VISIBILITY = 9, meaning
    //                 screen m/s = real m/s × 9
    static REAL_PITCH_LENGTH_M = 105;
    static REAL_PITCH_WIDTH_M  = 68;
    static M_PER_UNIT          = MatchFlow.REAL_PITCH_LENGTH_M / 100;   // 1.05 m
    static PACE_VISIBILITY     = 9;

    // Real-life movement speed in m/s for a given pace attribute.
    static realMpsForPace(pace) {
        const p = Math.max(40, Math.min(99, pace || 70));
        return 4.0 + (p - 40) / 59 * 3.0;     // 4.0 → 7.0 m/s
    }

    // Screen speed in pitch units per millisecond (before _speedMult
    // scaling, which stretches durations at slow/normal match-speed).
    //   units/ms = real m/s × VISIBILITY ÷ 1000 ÷ m_per_unit
    //
    //   pace 40 → 4.0 × 9 / 1.05 / 1000 ≈ 0.034 u/ms = 34 u/sec
    //   pace 70 → 5.5 × 9 / 1.05 / 1000 ≈ 0.047 u/ms = 47 u/sec
    //   pace 99 → 7.0 × 9 / 1.05 / 1000 ≈ 0.060 u/ms = 60 u/sec
    _paceSpeed(pace) {
        const realMps  = MatchFlow.realMpsForPace(pace);
        const screenMs = realMps * MatchFlow.PACE_VISIBILITY;     // screen m/s
        return screenMs / MatchFlow.M_PER_UNIT / 1000;            // units/ms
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
    static BALL_AVG_MPS  = 13;     // pass / cross / through ball
    static BALL_SHOT_MPS = 18;     // shot / drive / hard ball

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
    _moveAtPaceV4(id, toX, toY) {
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

        const pace = this._playerInfo?.[id]?.pace ?? 70;
        const baseMs = dist / this._paceSpeed(pace);
        const ms = Math.max(250, baseMs);

        this._activeTarget[id] = { x: tx, y: ty, eta: now + this._ms(ms) };
        this.anim.animateMove(id, v.pitchX, v.pitchY, tx, ty, this._ms(ms));
    }

    _loadEngineVersion() {
        try {
            const v = window?.localStorage?.getItem('fsim_engine');
            if (v === 'V1' || v === 'V2' || v === 'V3' || v === 'V4') return v;
            return 'V4';      // new default — phase-aware "real life" engine
        } catch (e) { return 'V4'; }
    }

    // Switch the movement engine live. Reschedules the drift cadence so the
    // change kicks in immediately, and persists the choice. Four versions:
    //   V1 — legacy 4-of-10 random drift around home positions
    //   V2 — full-team CM 03/04 drift with ball-pull + tactic amplitude
    //   V3 — V2 + vision cones, dribble swerve, GK rush, ball juggle
    //   V4 — phase-aware "real football" engine. Targets are computed each
    //        tick from team possession state + ball position + role, not
    //        from a fixed home spot. Back line, midfield, and forward
    //        lines move TOGETHER, stretching in attack and compacting in
    //        defence. Cones + rich event animations inherited from V3.
    setEngineVersion(v) {
        const next = (v === 'V1' || v === 'V2' || v === 'V3' || v === 'V4') ? v : 'V4';
        if (next === this.engineVersion) return;
        this.engineVersion = next;
        try { window?.localStorage?.setItem('fsim_engine', next); } catch (e) {}
        if (this._idle) this._rescheduleIntervals();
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
    setPlayerInfo(map) { this._playerInfo = map || {}; }
    _instruction(id, key) { return this._playerInfo?.[id]?.instructions?.[key]; }

    // Set the animation speed multiplier. Mirrors the simulator's matchSpeed
    // tick multiplier ('fast'→1, 'normal'→2, 'slow'→3). Live-applied — the
    // next animation pulls the new value via _ms().
    setSpeed(mult) {
        const m = Number(mult) || 1;
        const old = this._speedMult;
        this._speedMult = Math.max(0.25, Math.min(8, m));
        // Reset drift / winger / GK intervals so their cadence scales too.
        if (old !== this._speedMult && this._idle) this._rescheduleIntervals();
    }
    _ms(base) { return Math.round(base * this._speedMult); }
    _rescheduleIntervals() {
        // V1 uses the original 1900ms drift cadence (4-of-10 random sample).
        // V2 ticks at 1300ms so the next round of tweens overlaps the
        // previous ones — the continuous-motion feel.
        // V2 & V3 share the same drift cadence (1300 ms); V1 keeps its 1900.
        const driftMs = (this.engineVersion === 'V1') ? 1900 : 700;
        clearInterval(this._idle);   this._idle   = setInterval(() => this._driftTick(),  this._ms(driftMs));
        clearInterval(this._winger); this._winger = setInterval(() => this._wingerTick(), this._ms( 950));
        clearInterval(this._gkTimer);this._gkTimer= setInterval(() => this._gkTick(),     this._ms( 850));
    }

    start() {
        this._push      = { player: 0, cpu: 0 };
        this._ballOwner = null;
        this._coneHost  = null;   // SVG was rebuilt by createPitchSVG; re-attach lazily
        this._activeTarget = {};  // fresh match — drop any stale drift targets
        // Cadence depends on engine version (see _rescheduleIntervals).
        // V2 & V3 share the same drift cadence (1300 ms); V1 keeps its 1900.
        const driftMs = (this.engineVersion === 'V1') ? 1900 : 700;
        this._idle    = setInterval(() => this._driftTick(),  this._ms(driftMs));
        this._winger  = setInterval(() => this._wingerTick(), this._ms( 950));
        this._gkTimer = setInterval(() => this._gkTick(),     this._ms( 850));
        // Match opens with a kick-off — players go to their halves, then start moving.
        setTimeout(() => this._doKickoff('player'), this._ms(150));
    }

    stop() {
        clearInterval(this._idle);
        clearInterval(this._winger);
        clearInterval(this._gkTimer);
        this._idle = this._gkTimer = null;
        if (this._ballCancel) this._ballCancel();
        ['player', 'cpu'].forEach(t => {
            if (this._fwdRunTimer[t]) { clearTimeout(this._fwdRunTimer[t]); this._fwdRunTimer[t] = null; }
        });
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
        const result = handler();
        if (result && typeof result.then === 'function') return result;
        if (typeof result === 'number' && result > 0) {
            return new Promise(r => setTimeout(r, result));
        }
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
        if (this._ballCancel) this._ballCancel();
        const ball = this.pitch.ballElement;
        if (!ball) return;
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
    _animBall(toPX, toPY, ms = 300, arc = false) {
        if (this._ballCancel) this._ballCancel();
        const ball = this.pitch.ballElement;
        if (!ball) return;

        // Scale animation duration by the global speed multiplier so ball
        // travel stays in lockstep with the event-tick cadence.
        ms = this._ms(ms);

        const fromX = parseFloat(ball.getAttribute('cx'));
        const fromY = parseFloat(ball.getAttribute('cy'));
        const to    = this.pitch.getPixelCoords(toPX, toPY);
        const dist  = Math.hypot(to.x - fromX, to.y - fromY);
        const arcH  = arc ? Math.min(62, dist * 0.22) : 0;

        let dead = false, raf = null;
        this._ballCancel = () => {
            dead = true;
            if (raf) cancelAnimationFrame(raf);
            this._ballCancel = null;
        };

        const t0 = performance.now();
        const tick = now => {
            if (dead) return;
            const t    = Math.min((now - t0) / ms, 1);
            // Cubic ease-out — fast off the foot, decelerating into the target.
            const ease = 1 - Math.pow(1 - t, 3);
            ball.setAttribute('cx', fromX + (to.x - fromX) * ease);
            ball.setAttribute('cy', (fromY + (to.y - fromY) * ease) - arcH * Math.sin(Math.PI * t));
            if (t < 1) raf = requestAnimationFrame(tick);
            else        this._ballCancel = null;
        };
        raf = requestAnimationFrame(tick);
    }

    _ballTo(id, ms = 300, arc = false) {
        const v = this._vis(id);
        if (!v) return;
        this._ballOwner = id;
        this._animBall(v.pitchX, v.pitchY, ms, arc);
    }

    // ─── Helpers ─────────────────────────────────────────────────────────────────

    _vis(id)  { return this.pitch.playerVisuals[id]; }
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
        const v = this._vis(id);
        if (!v) return;
        // Scale by speed multiplier so player motion stays in sync with
        // ball animation + event ticks.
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
    _visionCone(id, length = 30, halfWidth = 15) {
        const v = this._vis(id);
        if (!v) return null;
        const team   = id < 100 ? 'player' : 'cpu';
        const dir    = team === 'player' ? 1 : -1;     // attacking +x / −x
        const apex   = { x: v.pitchX, y: v.pitchY };
        const baseX  = v.pitchX + dir * length;
        const baseL  = { x: baseX, y: v.pitchY - halfWidth };
        const baseR  = { x: baseX, y: v.pitchY + halfWidth };
        return { apex, baseL, baseR, length, halfWidth, dir };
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

        if (!debug) {
            if (host.firstChild) host.textContent = '';   // empty out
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
            const bR   = this.pitch.getPixelCoords(cone.baseR.x, cone.baseR.y);
            const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
            poly.setAttribute('points', `${apex.x},${apex.y} ${bL.x},${bL.y} ${bR.x},${bR.y}`);
            poly.setAttribute('fill',  id < 100 ? 'rgba(96,165,250,0.10)' : 'rgba(252,165,165,0.10)');
            poly.setAttribute('stroke', id < 100 ? 'rgba(96,165,250,0.45)' : 'rgba(252,165,165,0.45)');
            poly.setAttribute('stroke-width', '0.6');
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
        let base;
        if (id < 100) {
            if      (h.x < 15) base = 0.04;
            else if (h.x < 35) base = 0.50;
            else if (h.x < 60) base = 1.00;
            else               base = 1.30;
        } else {
            if      (h.x > 85) base = 0.04;
            else if (h.x > 65) base = 0.50;
            else if (h.x > 40) base = 1.00;
            else               base = 1.30;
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

    // IDs of forward-row players (home X ≥ 60 for player team, ≤ 40 for CPU).
    _fwdIds(team) {
        return this._ids(team).filter(id => {
            const h = this._home.get(id);
            return h && (team === 'player' ? h.x >= 60 : h.x <= 40);
        });
    }

    // Switch FWDs to 'run' mode: animate them bursting past the defensive line.
    // Auto-reverts to 'hold' after durationMs and snaps them back onside.
    _triggerRun(team, durationMs = 1600) {
        if (this._fwdRunTimer[team]) clearTimeout(this._fwdRunTimer[team]);
        this._fwdMode[team] = 'run';
        const line = this.getOffsideLine(team);
        this._fwdIds(team).forEach(id => {
            const v = this._vis(id);
            if (!v) return;
            const runX = team === 'player'
                ? this._clamp((line ?? 75) + 2 + Math.random() * 10, 50, 96)
                : this._clamp((line ?? 25) - 2 - Math.random() * 10,  4, 50);
            this.anim.animateMove(id, v.pitchX, v.pitchY,
                runX, this._clamp(v.pitchY + (Math.random() - 0.5) * 14),
                320 + Math.random() * 180);
        });
        this._fwdRunTimer[team] = setTimeout(() => {
            this._fwdMode[team]     = 'hold';
            this._fwdRunTimer[team] = null;
            this._snapFwdsOnside(team);
        }, durationMs);
    }

    // Move any FWDs that have strayed offside back to just behind the defensive line.
    _snapFwdsOnside(team) {
        const line = this.getOffsideLine(team);
        this._fwdIds(team).forEach(id => {
            const v = this._vis(id);
            if (!v) return;
            const onX = team === 'player'
                ? Math.min(v.pitchX, (line ?? 78) - 2)
                : Math.max(v.pitchX, (line ?? 22) + 2);
            if (Math.abs(onX - v.pitchX) > 0.8) {
                this.anim.animateMove(id, v.pitchX, v.pitchY,
                    this._clamp(onX), this._clamp(v.pitchY + (Math.random() - 0.5) * 4),
                    380 + Math.random() * 220);
            }
        });
    }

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

        // In hold mode, FWDs' target position is also bounded by the offside line.
        if (this._fwdMode[team] === 'hold') x = this._onside(id, x);
        return { x: this._clamp(x), y: this._clamp(y) };
    }

    _reshape(team, ms = 650) {
        this._ids(team).forEach(id => {
            const t = this._targetPos(id);
            const v = this._vis(id);
            if (!t || !v) return;
            const jY = this._clamp(t.y + (Math.random() - 0.5) * 6);
            this.anim.animateMove(id, v.pitchX, v.pitchY, t.x, jY, ms + Math.random() * 350);
        });
    }

    _applyPush(team, delta) {
        const opp = team === 'player' ? 'cpu' : 'player';
        this._push[team] = Math.max(-10, Math.min(15, this._push[team] + delta));
        this._push[opp]  = Math.max(-10, Math.min(15, this._push[opp]  - delta * 0.45));
        this._reshape(team, 650);
        this._reshape(opp,  820);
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

    // Dispatch — picks the V1/V2/V3/V4 implementation each tick.
    _driftTick() {
        if (this._kickoffMode) return;
        if (this.engineVersion === 'V1')      this._driftTickV1();
        else if (this.engineVersion === 'V2') this._driftTickV2();
        else if (this.engineVersion === 'V3') this._driftTickV3();
        else                                  this._driftTickV4();
    }

    // ── V1 — legacy drift (pre-CM-03/04-movement-model rewrite) ────────
    // Picks 4 random outfielders per team per tick. Fixed amplitudes
    // (yAmp 8 narrow / 15 wide, xAmp 10), 1900ms cadence. Ball owner
    // still gets its ball position updated to follow drift.
    _driftTickV1() {
        ['player', 'cpu'].forEach(team => {
            this._outfield(team)
                .filter(id => !this._scriptedIds.has(id))
                .sort(() => Math.random() - 0.5)
                .slice(0, 4)
                .forEach(id => {
                    const t  = this._targetPos(id);
                    const v  = this._vis(id);
                    if (!t || !v) return;

                    const lo = team === 'player' ?  4 : 30;
                    const hi = team === 'player' ? 70 : 96;

                    const h      = this._home.get(id);
                    const isFwd  = h && (team === 'player' ? h.x >= 60 : h.x <= 40);
                    const isWide = this._isWide(id);
                    const free   = this._instruction(id, 'freeRole') === 'yes';
                    const ampMul = free ? 1.7 : 1.0;
                    const yAmp   = (isWide ? 15 : 8) * ampMul;
                    const xAmp   = 10 * ampMul;
                    let nx, ny;

                    if (isFwd && this._fwdMode[team] === 'hold') {
                        const line = this.getOffsideLine(team);
                        if (line != null) {
                            const hoverX = team === 'player'
                                ? line - 0.5 - Math.random() * 4
                                : line + 0.5 + Math.random() * 4;
                            nx = this._clamp(hoverX, lo, hi);
                        } else {
                            nx = this._clamp(this._onside(id, t.x + (Math.random() - 0.5) * 6), lo, hi);
                        }
                        ny = this._clamp(t.y + (Math.random() - 0.5) * (12 * ampMul));
                    } else {
                        nx = this._clamp(t.x + (Math.random() - 0.5) * xAmp, lo, hi);
                        ny = this._clamp(t.y + (Math.random() - 0.5) * yAmp);
                    }
                    const ms = 700 + Math.random() * 600;

                    this.anim.animateMove(id, v.pitchX, v.pitchY, nx, ny, ms);
                    if (id === this._ballOwner) this._animBall(nx, ny, ms * 0.85);
                });
        });
    }

    // ── V2 — CM 03/04-style movement model ─────────────────────────────
    // Every outfield player drifts toward their tactical zone each tick.
    // The ball owner is exempt — events (passes, dribbles, shots) own
    // that player's motion and we must not cancel their in-flight
    // animateMove. Team-phase nudge: _push (roughly [-10, +15]) biases
    // the whole team's target X so the shape visibly shifts forward when
    // pressing and back when retreating. Pace scales individual amplitude
    // and tween duration so a winger covers more ground than a CB.
    _driftTickV2() {
        const ball = this._ballPos();
        ['player', 'cpu'].forEach(team => {
            const push     = this._push[team] || 0;
            const dirSign  = team === 'player' ? 1 : -1;
            const phaseX   = dirSign * Math.max(-6, Math.min(8, push * 0.55));
            // Team-wide amplitude scaling. Attacking teams (push > 0)
            // range wider — a gung-ho side's CB ventures into the
            // midfield band. Defensive teams (push < 0) stay compact.
            // Cap to ±35 % so the shape never disintegrates.
            const teamAmpMul = 1 + Math.max(-0.30, Math.min(0.35, push * 0.04));
            this._outfield(team).forEach(id => {
                if (id === this._ballOwner) return;          // events own this player's motion
                if (this._scriptedIds.has(id)) return;       // scenario script owns this player
                const t  = this._targetPos(id);
                const v  = this._vis(id);
                if (!t || !v) return;

                const lo = team === 'player' ?  4 : 30;
                const hi = team === 'player' ? 70 : 96;

                const h      = this._home.get(id);
                const isFwd  = h && (team === 'player' ? h.x >= 60 : h.x <= 40);
                const isWide = this._isWide(id);
                const free   = this._instruction(id, 'freeRole') === 'yes';
                // Pace-scaled amplitude — default 70 if unknown; 40..95 → 0.75..1.30.
                const pace   = this._playerInfo?.[id]?.pace ?? 70;
                const paceMul = 0.75 + Math.max(0, Math.min(55, pace - 40)) / 55 * 0.55;
                const ampMul = paceMul * (free ? 1.55 : 1.0) * teamAmpMul;
                const yAmp   = (isWide ? 11 : 6.5) * ampMul;
                const xAmp   = 7.5 * ampMul;

                // Ball-pull — drift target gravitates toward the ball.
                // Closer + more attacking team + forward-role → bigger pull.
                // Defenders pull less so the back-line stays disciplined.
                // Pull is capped so a CB can drift into a CDM zone (adjacent
                // area) but won't end up in the box on a routine drift.
                let pullX = 0, pullY = 0;
                if (ball) {
                    const dx   = ball.x - h.x;
                    const dy   = ball.y - h.y;
                    const dist = Math.hypot(dx, dy);
                    const proximity = Math.max(0, Math.min(1, (40 - dist) / 40));
                    // Role weighting — forwards & wingers chase, CBs stay.
                    let rolePull;
                    if (isFwd)                                     rolePull = 1.30;
                    else if (team === 'player' ? h.x < 20 : h.x > 80) rolePull = 0.40;  // CBs/GK
                    else if (team === 'player' ? h.x < 40 : h.x > 60) rolePull = 0.70;  // FBs/CDM
                    else                                           rolePull = 1.05;    // MID
                    if (free) rolePull *= 1.30;
                    // Attacking team pulls harder, defending less.
                    const teamPull = Math.max(0.5, Math.min(1.45, 1 + push * 0.045));
                    // Scale chosen so the pull is meaningful but never
                    // breaks the shape — Y is the dominant axis (lateral
                    // support play), X is smaller (so a CB doesn't sprint
                    // into the striker zone on every tick).
                    const pullScale = rolePull * teamPull * proximity;
                    pullX = dx * 0.10 * pullScale;
                    pullY = dy * 0.22 * pullScale;
                    // Hard caps so adjacent-area drift is the rule, not
                    // long-distance teleporting.
                    pullX = Math.max(-9, Math.min(9, pullX));
                    pullY = Math.max(-14, Math.min(14, pullY));
                }
                let nx, ny;

                if (isFwd && this._fwdMode[team] === 'hold') {
                    const line = this.getOffsideLine(team);
                    if (line != null) {
                        const hoverX = team === 'player'
                            ? line - 0.5 - Math.random() * 4
                            : line + 0.5 + Math.random() * 4;
                        nx = this._clamp(hoverX + phaseX + pullX, lo, hi);
                    } else {
                        nx = this._clamp(this._onside(id, t.x + phaseX + pullX + (Math.random() - 0.5) * 5), lo, hi);
                    }
                    ny = this._clamp(t.y + pullY + (Math.random() - 0.5) * (9 * ampMul));
                } else {
                    nx = this._clamp(t.x + phaseX + pullX + (Math.random() - 0.5) * xAmp, lo, hi);
                    ny = this._clamp(t.y + pullY + (Math.random() - 0.5) * yAmp);
                }
                const baseMs = 900 - paceMul * 200;          // ~640..900ms
                const ms     = baseMs + Math.random() * 500;

                this.anim.animateMove(id, v.pitchX, v.pitchY, nx, ny, ms);
            });
        });
    }

    // ── V3 — V2 + experimental layer ───────────────────────────────────
    // V3 is V2's drift exactly, plus the vision-cone overlay refresh.
    // The behavioural differences live in _evDribble / _evOneOnOne /
    // _animBallJuggle, which read `this.engineVersion` to decide whether
    // to play the rich animation (V3) or fall back to a simple snap (V2).
    _driftTickV3() {
        this._driftTickV2();
        this._renderVisionCones();
    }

    // ── V4 — "real football" phase-aware engine ───────────────────────
    //
    // Discards the drift-around-home model entirely. Each tick computes a
    // *target* per player from the team's possession phase and the ball's
    // current position, then animates the player toward it. Movement is
    // organised by line (back / mid / forward) and role (CB, FB, CDM,
    // wide, ST) — so the back four moves together, the midfield sits
    // ahead of the back four, and the forwards push from the midfield,
    // not from a fixed home coord. The result is a shape that visibly
    // compacts when defending and stretches when attacking.
    //
    // Four pillars (see also the design note in setEngineVersion):
    //   1. Phase decides shape — in possession vs out of possession picks
    //      different gap-between-lines and back-line aggression.
    //   2. Back-line anchor follows the ball — every other line is
    //      computed RELATIVE to where the back four sits.
    //   3. Lateral tilt toward the ball — the whole team shifts toward
    //      the ball's lane, more aggressively when defending.
    //   4. Role-specific targets — CB stays narrow on the back line;
    //      FB defensively narrow, offensively wide+high; mids ahead of
    //      back four; wingers hug touchline in possession, tuck in to
    //      defend; STs on the last defender's shoulder.
    _driftTickV4() {
        const ball = this._ballPos();
        if (!ball) return;

        const ownerTeam = (this._ballOwner != null)
            ? (this._ballOwner < 100 ? 'player' : 'cpu')
            : null;

        ['player', 'cpu'].forEach(team => {
            const dir = team === 'player' ? 1 : -1;
            const opp = team === 'player' ? 'cpu' : 'player';
            const inPossession = ownerTeam === team;

            // ── Phase detection per team. Ball "advance" is normalised
            // so 0 = own goal, 100 = opp goal — regardless of which side
            // of the pitch the team plays on.
            const advance = team === 'player' ? ball.x : (100 - ball.x);
            let phase;
            if (inPossession) {
                phase = advance > 60 ? 'attack' : 'midfield';
            } else {
                phase = advance < 40 ? 'defend' : 'midfield';
            }

            // ── Lateral tilt toward the ball's lane. Defending teams
            //   shift harder (compact-to-ball); attacking teams shift
            //   more moderately (keep the pitch wide).
            const outOfPossession = !inPossession && ownerTeam != null;
            const lateralShift = (ball.y - 50) * (outOfPossession ? 0.45 : 0.30);

            // ── Mentality push from _push[team] — gung-ho adds a few
            //   units forward to everyone, layered on top of heatmap.
            const mentalityPush = (this._push[team] || 0) * 0.35;

            // ── Offside line — used by the forward clamp inside the
            //   role-target lookup so strikers can't get parked offside.
            const offsideLine = this.getOffsideLine(team);

            const ctx = { dir, team, phase, inPossession, ball,
                          lateralShift, mentalityPush, offsideLine };

            this._outfield(team).forEach(id => {
                if (id === this._ballOwner) return;   // events drive the carrier
                if (this._scriptedIds.has(id)) return; // scenario script owns this player
                const h = this._home.get(id);
                if (!h) return;
                const v = this._vis(id);
                if (!v) return;

                const target = this._heatmapTargetV4(id, h, v, ctx);
                if (!target) return;

                // Pace-based movement with target stickiness. Duration
                // = distance / paceSpeed, so a player covers ground at
                // a constant rate from their attribute. If the next
                // tick picks a nearby target the run continues uninterrupted.
                this._moveAtPaceV4(id, target.x, target.y);
            });

            // ── GK — heatmap target with extra ball-Y tilt.
            const gkId = team === 'player' ? 0 : 100;
            const gv   = this._vis(gkId);
            if (gv && !this._scriptedIds.has(gkId)) {
                const gkH = this._home.get(gkId) || { x: team === 'player' ? 8 : 92, y: 50 };
                const gkTarget = this._heatmapTargetV4(gkId, gkH, gv, ctx);
                if (gkTarget) {
                    const gkY = Math.max(30, Math.min(70, gkTarget.y));
                    this._moveAtPaceV4(gkId, gkTarget.x, gkY);
                }
            }
        });

        // V4 inherits V3's vision-cone overlay for the debug toggle.
        this._renderVisionCones();

        // Strictly-visual carrier idle. The autonomous `_carrierActV4`
        // is kept dormant (it competed with the outer event loop and
        // was removed in Save33). This narrower idle only nudges the
        // carrier's DOT — no event emission, no stat mutation — so
        // the ball-owner doesn't stand still between event ticks.
        this._carrierIdleV4();

        // Carrier autonomy removed — `_carrierActV4` is no longer
        // invoked here so V4 doesn't race the outer event source
        // (football-sim.js's generateEvent in production, the test
        // harness's autoTickFire in the test page). The method is
        // kept around for future AI experiments only.
    }

    // Visual-only carrier idle. Fires from `_driftTickV4` every drift
    // beat. Throttled to ~1500 ms so the carrier doesn't twitch on
    // every tick. Never emits events; only animates the dot and the
    // ball glued to it.
    //
    // Behaviour mix (per fire):
    //   70 %  small forward nudge in attacking direction
    //   25 %  scan / hold beat (no movement)
    //    5 %  lateral shimmy
    //
    // The forward nudge becomes a slow turn when the carrier is back-
    // to-goal (1-2 unit lateral rather than forward).
    _carrierIdleV4() {
        if (this._kickoffMode) return;
        const carrierId = this._ballOwner;
        if (carrierId == null) return;
        // Skip GKs — they have their own movement logic.
        if (carrierId === 0 || carrierId === 100) return;
        // Don't yank a player whose movement is scripted by a set
        // piece, animation chain, or carrier-intent run.
        if (this._scriptedIds.has(carrierId)) return;

        const now = performance.now();
        if (this._lastCarrierIdleMs && (now - this._lastCarrierIdleMs) < this._ms(1500)) return;
        this._lastCarrierIdleMs = now;

        const v = this._vis(carrierId);
        if (!v) return;
        const team = carrierId < 100 ? 'player' : 'cpu';
        const dir  = team === 'player' ? 1 : -1;
        const facingFwd = this.facingGoal ? this.facingGoal(carrierId, team) : true;

        const r = Math.random();
        if (r < 0.25) {
            // Scan beat — no movement. Returning early intentionally
            // leaves the dot exactly where it is.
            return;
        }
        let dx, dy;
        if (r < 0.95) {
            // Forward nudge — or lateral if back-to-goal.
            if (facingFwd === false) {
                dx = 0;
                dy = (Math.random() < 0.5 ? -1 : 1) * (1 + Math.random() * 1.5);
            } else {
                dx = dir * (1 + Math.random() * 2);
                dy = (Math.random() - 0.5) * 1.5;
            }
        } else {
            // Lateral shimmy (no progress, just a shift).
            dx = (Math.random() - 0.5) * 1.2;
            dy = (Math.random() < 0.5 ? -1 : 1) * (1.5 + Math.random() * 1.5);
        }

        const tx = this._clamp(v.pitchX + dx);
        const ty = this._clamp(v.pitchY + dy);
        // 850 ms nudge — slow enough to read as "holding up the ball",
        // fast enough that the dot is animating before the next drift.
        this._move(carrierId, tx, ty, 850);
        // Glue the ball to the carrier as they move.
        this._ballTo(carrierId, 850);
    }

    // Heatmap-driven target picker for V4. Each role has a per-phase
    // anchor in MatchFlow.V4_HEATMAPS; this looks the role up, mirrors
    // X for CPU, resolves a 'home' Y placeholder against the player's
    // natural home position, then layers:
    //   • lateralShift — team tilts toward the ball's lane
    //   • mentalityPush — gung-ho/defensive bias
    //   • ball-distance jitter — players far from the ball wander more
    //     (random offset, amplitude grows linearly with distance to ball
    //     up to ±4 units at 60-unit distance)
    //   • offside clamp — forwards in possession can't drift past the
    //     opponent's last outfielder
    //
    // Returns { x, y } in pitch coords or null if the role can't be
    // resolved (e.g. _playerInfo missing for an id).
    _heatmapTargetV4(id, h, v, ctx) {
        const { dir, team, phase, inPossession, ball,
                lateralShift, mentalityPush, offsideLine } = ctx;

        const role = this._playerInfo?.[id]?.position;
        const hm   = role && MatchFlow.V4_HEATMAPS[role];
        if (!hm) return null;

        const phaseTarget = hm[phase] || hm.midfield;

        // Mirror X for CPU side; Y stays — touchlines are common.
        let tx = (team === 'player') ? phaseTarget.x : (100 - phaseTarget.x);
        // Resolve Y — 'home' = preserve the player's natural home Y
        // (so the top CB stays top and the bottom CB stays bottom).
        let ty = phaseTarget.y === 'home' ? h.y : phaseTarget.y;

        // Lateral tilt — whole team shifts toward the ball's lane.
        ty += lateralShift * 0.6;

        // Mentality push — gung-ho/defensive bias along the attacking axis.
        tx += mentalityPush * dir;

        // Ball-distance jitter — "distance from the player to the ball
        // increases the chance he is moving out of position". Players
        // close to the ball are tightly anchored; players far away
        // wander up to ±4 units. Linear ramp 0..60 distance → 0..4 jitter.
        const distToBall = Math.hypot(v.pitchX - ball.x, v.pitchY - ball.y);
        const jit = Math.min(4, distToBall * 0.067);
        tx += (Math.random() - 0.5) * 2 * jit;
        ty += (Math.random() - 0.5) * 2 * jit;

        // Forward offside clamp — only when in possession, so out-of-
        // possession pressing forwards aren't unnecessarily restricted.
        if (inPossession && offsideLine != null && MatchFlow.V4_FORWARD_ROLES.has(role)) {
            tx = (team === 'player')
                ? Math.min(tx, offsideLine - 1.5)
                : Math.max(tx, offsideLine + 1.5);
        }

        return {
            x: Math.max(3, Math.min(97, tx)),
            y: Math.max(4, Math.min(96, ty)),
        };
    }

    // ─── V4 ball-carrier AI ─────────────────────────────────────────────
    //
    // The player who currently owns the ball assesses their surroundings
    // each V4 drift tick and picks between shoot / through-ball / pass /
    // dribble / carry. Inputs:
    //   • Spatial — distance to opp goal, nearest opponent in/out of cone,
    //     nearest teammate ahead, opponents-near-passing-target
    //   • Profile — attributes (dribbling, passing, finishing, vision,
    //     composure) and instructions (runWithBall, longShots, throughBalls,
    //     crossBall, holdUpBall)
    //   • Tactics — team push (mentality + counterAttack proxy)
    //
    // Each option scores a numeric weight; the highest wins after a small
    // random jitter. Action executes via the existing MatchFlow event
    // handlers (so V3/V4 rich animations are reused).
    //
    // Disable via `_carrierAutonomy = false` if an outer sim is also
    // generating events (avoids both layers firing actions for the same
    // carrier on the same tick).
    _carrierActV4() {
        if (!this._carrierAutonomy) return;
        if (this._kickoffMode) return;

        const carrierId = this._ballOwner;
        if (carrierId == null) return;
        const v = this._vis(carrierId);
        if (!v) return;

        // Pacing — at most one decision every ~900 ms so animations land.
        const now = performance.now();
        if (this._lastCarrierActMs && (now - this._lastCarrierActMs) < this._ms(900)) return;

        const team    = carrierId < 100 ? 'player' : 'cpu';
        const dir     = team === 'player' ? 1 : -1;
        const oppTeam = team === 'player' ? 'cpu' : 'player';
        const goalX   = team === 'player' ? 100 : 0;

        // Profile (defaults catch the GK / unset cases).
        const info = this._playerInfo?.[carrierId] || {};
        const inst = info.instructions || {};
        const dribbling = info.dribbling ?? 60;
        const passing   = info.passing   ?? 60;
        const finishing = info.finishing ?? 60;
        const composure = info.composure ?? 60;
        const vision    = info.vision    ?? 60;

        // ── Spatial reads ───────────────────────────────────────────────
        const distToGoal      = Math.abs(goalX - v.pitchX);
        const inCone          = this._nearestInCone(carrierId, { skipGK: true, length: 22, halfWidth: 12 });
        const nearestOppId    = this._nearestOpponent(carrierId);
        const distToNearestOp = nearestOppId ? this._distBetween(carrierId, nearestOppId) : Infinity;
        const passTarget      = this._findPassTarget(carrierId, team);
        const tbTarget        = this._findThroughBallTarget(carrierId, team);

        // Team tactics proxy from push (-10..+15 range).
        const teamPush = this._push[team] || 0;

        // Is the carrier facing the opposition goal right now?
        // Used to demote shoot / through-ball / forward dribble when the
        // player is back-to-goal (just received a long ball or back-pass).
        // Carry direction also adapts: a back-to-goal carry becomes a turn
        // rather than a forward run.
        const facingFwd = this.facingGoal(carrierId, team);

        // ── Score each option ──────────────────────────────────────────
        const decisions = [];

        // SHOOT — close enough to goal + has finishing. Long-shooters
        // extend the range; rarely-shoot players cap it tight. Scoring
        // is layered so any in-the-box opportunity dominates pass/dribble,
        // edge-of-box chances still compete, and long-range looks are
        // selective (only triggered by the longShots:often instruction).
        const shootRange = inst.longShots === 'often' ? 38
                         : inst.longShots === 'rarely' ? 20
                         : 30;
        if (distToGoal < shootRange && finishing > 45) {
            let s = (shootRange - distToGoal) * 1.3
                  + (finishing - 50) * 0.35
                  + (composure - 60) * 0.18;
            if (inst.longShots === 'often')  s += 8;
            if (distToGoal < 22)             s += 6;      // edge of box / D
            if (distToGoal < 14)             s += 10;     // inside box
            if (distToGoal < 8)              s += 10;     // 6-yard box — almost forced
            if (distToNearestOp < 3)         s -= 3;      // closed down (mild penalty)
            if (teamPush > 4)                s += 3;      // gung-ho team shoots more
            if (facingFwd === false)         s -= 18;     // back to goal — can't strike cleanly
            decisions.push({ action: 'shoot', score: s });
        }

        // THROUGH BALL — teammate beyond the defensive line, in space.
        if (tbTarget && inst.throughBalls !== 'rarely') {
            let s = 14 + (vision - 60) * 0.25 + (passing - 60) * 0.15;
            if (inst.throughBalls === 'often') s += 10;
            if (facingFwd === false)           s -= 10;   // can't pick out a runner facing back
            decisions.push({ action: 'through', score: s, target: tbTarget });
        }

        // PASS — short / safe ball to a free teammate.
        if (passTarget) {
            let s = 10 + (passing - 60) * 0.20;
            if (distToNearestOp < 5) s += 14;             // under pressure → release
            if (distToNearestOp > 12) s -= 3;             // no urgency
            if (inst.holdUpBall === 'yes') s += 4;        // link-play forward
            decisions.push({ action: 'pass', score: s, target: passTarget });
        }

        // DRIBBLE — defender in the cone + ability/tendency to take on.
        if (inCone && dribbling > 50) {
            let s = (dribbling - 50) * 0.45 + 6;
            if (inst.runWithBall === 'often')  s += 12;
            if (inst.runWithBall === 'rarely') s -= 12;
            if (teamPush > 4)                  s += 4;    // gung-ho team
            if (facingFwd === false)           s -= 8;    // hard to dribble forward facing back
            decisions.push({ action: 'dribble', score: s });
        }

        // CARRY — default forward carry; chosen when nothing else scores
        // strongly. A counter-attacking / direct team prefers carrying
        // into space over recycling possession. When facing back to goal,
        // carry doubles as a "turn" — boost its score so the carrier
        // doesn't try to shoot/pass forward from a bad orientation.
        {
            let s = 8;
            if (teamPush > 4)                 s += 5;     // gung-ho
            if (!inCone && distToNearestOp > 9) s += 4;   // open lane
            if (inst.runWithBall === 'often') s += 3;
            if (facingFwd === false)          s += 10;    // turn is the natural first option
            decisions.push({ action: 'carry', score: s });
        }

        // Pick highest score after a small random jitter so close ties
        // resolve differently each tick.
        decisions.sort((a, b) => (b.score + Math.random() * 2.5) - (a.score + Math.random() * 2.5));
        const chosen = decisions[0];
        this._lastCarrierActMs = now;

        switch (chosen.action) {
            case 'shoot':   this._carrierShootV4(carrierId, team, finishing, composure); break;
            case 'through': this._carrierThroughBallV4(carrierId, chosen.target, team); break;
            case 'pass':    this._carrierPassV4(carrierId, chosen.target, team); break;
            case 'dribble': this._evDribble({ dribbler: carrierId, team, success: Math.random() < (dribbling / 100) * 0.75 + 0.15 }); break;
            case 'carry':   this._carrierCarryV4(carrierId, team, dir, facingFwd); break;
        }
    }

    // ── V4 helpers ──────────────────────────────────────────────────────

    _distBetween(idA, idB) {
        const a = this._vis(idA), b = this._vis(idB);
        if (!a || !b) return Infinity;
        return Math.hypot(a.pitchX - b.pitchX, a.pitchY - b.pitchY);
    }

    _nearestOpponent(carrierId) {
        const team    = carrierId < 100 ? 'player' : 'cpu';
        const oppTeam = team === 'player' ? 'cpu' : 'player';
        const v       = this._vis(carrierId);
        if (!v) return null;
        let best = null, bestD = Infinity;
        for (const id of this._ids(oppTeam)) {
            const o = this._vis(id);
            if (!o) continue;
            const d = Math.hypot(o.pitchX - v.pitchX, o.pitchY - v.pitchY);
            if (d < bestD) { bestD = d; best = id; }
        }
        return best;
    }

    // Best free teammate to receive a short/medium pass. Scoring favours
    // forward progression, free space (nearest opp distance), and short-
    // to-medium range.
    _findPassTarget(carrierId, team) {
        const v = this._vis(carrierId);
        if (!v) return null;
        const dir     = team === 'player' ? 1 : -1;
        const oppTeam = team === 'player' ? 'cpu' : 'player';
        const oppIds  = this._ids(oppTeam);

        let best = null, bestScore = -Infinity;
        for (const id of this._outfield(team)) {
            if (id === carrierId) continue;
            const t = this._vis(id);
            if (!t) continue;
            // Skip offside teammates — carrier won't casually pass into
            // an offside position. Reuses the existing checkPassOffside
            // which already handles the "only in opp half" rule.
            if (this.checkPassOffside(team, id)) continue;
            const dx   = (t.pitchX - v.pitchX) * dir;
            const dist = Math.hypot(t.pitchX - v.pitchX, t.pitchY - v.pitchY);
            if (dx < -10) continue;                          // no deep back-passes
            if (dist < 6 || dist > 38) continue;             // passing range

            // Distance to nearest opponent of THIS teammate — "are they free?"
            let oppGap = Infinity;
            for (const oid of oppIds) {
                const o = this._vis(oid);
                if (!o) continue;
                const od = Math.hypot(o.pitchX - t.pitchX, o.pitchY - t.pitchY);
                if (od < oppGap) oppGap = od;
            }

            const score = dx * 0.45 + oppGap * 1.4 - dist * 0.18;
            if (score > bestScore) { bestScore = score; best = id; }
        }
        return best;
    }

    // A teammate poised just BEHIND the offside line — they're onside
    // right now but ready to sprint into the space beyond as the ball
    // is played. Returns null if no defensive line is established yet
    // or no candidate sits in the through-ball ribbon.
    //
    // Concept: the receiver must be (a) within ~8 units behind the last
    // defender (the "shoulder") and (b) ahead of the carrier within
    // passing range. The carrier executes via a sprint-then-pass so
    // the ball arrives in the space the receiver is running into,
    // mirroring a real through-ball without ever choosing an offside
    // target at the moment of release.
    _findThroughBallTarget(carrierId, team) {
        const v = this._vis(carrierId);
        if (!v) return null;
        const dir  = team === 'player' ? 1 : -1;
        const line = this.getOffsideLine(team);
        if (line == null) return null;

        // Ribbon: 8 units behind line, half-unit margin on the onside side
        // so we never pick a receiver who'd already be flagged offside.
        const ribbonNear = team === 'player' ? line - 8   : line + 0.5;
        const ribbonFar  = team === 'player' ? line - 0.5 : line + 8;

        let best = null, bestDx = -Infinity;
        for (const id of this._outfield(team)) {
            if (id === carrierId) continue;
            const t = this._vis(id);
            if (!t) continue;
            const inRibbon = (t.pitchX >= ribbonNear && t.pitchX <= ribbonFar);
            if (!inRibbon) continue;
            const dx = (t.pitchX - v.pitchX) * dir;
            if (dx < 4 || dx > 45) continue;                  // sensible passing range
            if (dx > bestDx) { bestDx = dx; best = id; }
        }
        return best;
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
        const pace = this._playerInfo?.[carrierId]?.pace ?? 70;
        const ms = Math.max(280, dist / this._paceSpeed(pace));
        this._move(carrierId, tx, ty, ms);
        this._animBallJuggle(tx, ty, ms);
    }

    // Fire a pass via the existing _evPass animation. Bumps _ballOwner
    // through _evPass's internal logic.
    _carrierPassV4(carrierId, targetId, team) {
        if (targetId == null) return;
        this._evPass({ passer: carrierId, receiver: targetId, team });
    }

    // Through ball: sprint the receiver forward past the defensive line
    // first, then play the ball ~180 ms later so it meets them in the
    // space they ran into. Receiver was ONSIDE at the moment the carrier
    // decided (see _findThroughBallTarget), so this never flags offside.
    _carrierThroughBallV4(carrierId, targetId, team) {
        if (targetId == null) return;
        const tv = this._vis(targetId);
        if (!tv) {
            this._evPass({ passer: carrierId, receiver: targetId, team });
            return;
        }
        const dir = team === 'player' ? 1 : -1;
        const sprintX = Math.max(3, Math.min(97, tv.pitchX + dir * 9));
        const sprintY = Math.max(4, Math.min(96, tv.pitchY + (Math.random() - 0.5) * 4));
        // Sprint the runner.
        this._move(targetId, sprintX, sprintY, 600);
        // Pass arrives once they're in space — _evPass will refresh the
        // receiver's pitch position internally so the ball lands at their
        // new spot (it reads `this._vis(receiver).pitchX/Y` at fire time).
        setTimeout(() => {
            this._evPass({ passer: carrierId, receiver: targetId, team });
        }, this._ms(180));
    }

    // Shoot: visual goes via _evGoal or _evSave depending on a probability
    // built from finishing × composure vs a baseline GK rating. Conversion
    // capped at ~20 % so the wider shoot envelope (V4 carrier AI now shoots
    // more often) doesn't translate into a goal flood — matching real-football
    // shot-to-goal ratios of ~10-18 %.
    _carrierShootV4(carrierId, team, finishing, composure) {
        const oppTeam = team === 'player' ? 'cpu' : 'player';
        const goalProb = Math.max(0.05, Math.min(0.20,
            0.08 + (finishing - 60) * 0.008 + (composure - 60) * 0.005
        ));
        if (Math.random() < goalProb) {
            this._evGoal({ scorer: carrierId, team });
        } else {
            this._evSave({ team: oppTeam });
        }
    }

    // Dedicated fast tick for wide players (wingers, full-backs) — runs 2× faster than driftTick.
    // Wingers get a markedly larger movement zone, modulated by attack/defence phase:
    //   • Attacking  → big lateral runs, push high, cut inside (drift toward Y=50), wider X spread.
    //   • Defending  → tuck back narrower toward home X/Y.
    //   • Off-ball far-side runs → when their team has the ball on the opposite flank, drift
    //     toward the near/far post (a winger arriving at the back stick).
    _wingerTick() {
        if (this._kickoffMode) return;
        ['player', 'cpu'].forEach(team => {
            const wideIds = this._outfield(team)
                .filter(id => this._isWide(id))
                .filter(id => !this._scriptedIds.has(id));   // scenario script owns these
            if (!wideIds.length) return;

            // Per-team attacking pressure (-10..+15). Positive = pushing forward.
            const push       = this._push[team];
            const attacking  = push > 2;
            const retreating = push < -2;

            // Where's the ball, in pitch coords? Used for "winger on the far side" runs.
            let ballX = null, ballY = null;
            const ballEl = this.pitch?.ballElement;
            if (ballEl && this.pitch.getPitchCoords) {
                const c = this.pitch.getPitchCoords(parseFloat(ballEl.getAttribute('cx')),
                                                   parseFloat(ballEl.getAttribute('cy')));
                ballX = c.pitchX; ballY = c.pitchY;
            }

            // Move 1–2 wide players per tick to keep movement staggered, not synchronised
            const pick = wideIds.sort(() => Math.random() - 0.5).slice(0, Math.random() < 0.6 ? 1 : 2);
            pick.forEach(id => {
                const t = this._targetPos(id);
                const v = this._vis(id);
                if (!t || !v) return;

                const h        = this._home.get(id);
                const isFwd    = h && (team === 'player' ? h.x >= 60 : h.x <= 40);
                const isWinger = this._isWinger(id);
                const free     = this._instruction(id, 'freeRole') === 'yes';
                // Attacking wingers — or any free-role wide player — earn a wider X clamp.
                const wingerAtkClamp = (isWinger && push > 2) || free;
                const lo = wingerAtkClamp ? (team === 'player' ? 20 :  4) : (team === 'player' ?  4 : 30);
                const hi = wingerAtkClamp ? (team === 'player' ? 96 : 80) : (team === 'player' ? 70 : 96);

                // Decide movement amplitudes by role + phase. Free-role players get a ×1.4 boost.
                const freeMul = free ? 1.4 : 1.0;
                let yRun, xRun, msBase, msJit;
                if (isWinger && attacking) {
                    // Wingers in attack: big runs, push high, big lateral coverage
                    yRun   = (Math.random() - 0.5) * 38;             // ±19 lateral units
                    xRun   = team === 'player'
                                ? 4 + Math.random() * 9              // sprint forward
                                : -(4 + Math.random() * 9);
                    msBase = 380; msJit = 320;                       // faster animations
                } else if (isWinger && retreating) {
                    // Tucking back to help defend
                    yRun   = (Math.random() - 0.5) * 12;
                    xRun   = team === 'player' ? -(2 + Math.random() * 6) : (2 + Math.random() * 6);
                    msBase = 600; msJit = 400;
                } else if (isWinger) {
                    // Neutral phase: still wider than baseline
                    yRun   = (Math.random() - 0.5) * 26;
                    xRun   = (Math.random() - 0.5) * 11;
                    msBase = 480; msJit = 420;
                } else {
                    // Non-winger wide players (full-backs, wide mids): original behaviour
                    yRun   = (Math.random() - 0.5) * 22;
                    xRun   = (Math.random() - 0.5) * 8;
                    msBase = 500; msJit = 450;
                }

                // Apply free-role amplitude boost on top of role/phase amplitudes
                yRun *= freeMul;
                xRun *= freeMul;

                // Compute targets
                let nx, ny;

                if (isFwd && this._fwdMode[team] === 'hold') {
                    const line = this.getOffsideLine(team);
                    nx = this._clamp(line != null
                        ? (team === 'player' ? line - 0.5 - Math.random() * 5 : line + 0.5 + Math.random() * 5)
                        : this._onside(id, t.x + xRun), lo, hi);
                    ny = this._clamp(t.y + yRun);
                } else {
                    nx = this._clamp(t.x + xRun, lo, hi);
                    ny = this._clamp(t.y + yRun);
                }

                // Winger flair: cut inside on attacks, or arrive at far post when ball is wide on the other flank
                if (isWinger && attacking) {
                    const homeTopHalf = h.y < 50;
                    const ballOnOppFlank = ballX != null
                        && (team === 'player' ? ballX >= 50 : ballX <= 50)   // ball in attacking half
                        && ballY != null
                        && (homeTopHalf ? ballY > 60 : ballY < 40);

                    if (ballOnOppFlank && Math.random() < 0.55) {
                        // Far-post run: aim for the back stick zone in the box
                        const boxX = team === 'player' ? 86 + Math.random() * 8 : 14 - Math.random() * 8;
                        const postY = homeTopHalf ? 38 + Math.random() * 8 : 54 + Math.random() * 8;
                        nx = this._clamp(boxX, lo, hi);
                        ny = this._clamp(postY);
                    } else if (Math.random() < 0.40) {
                        // Cut inside: bias Y back toward the centre half-space (~30–40 / 60–70)
                        const target = homeTopHalf ? 32 + Math.random() * 10 : 58 + Math.random() * 10;
                        ny = this._clamp(t.y + (target - t.y) * (0.5 + Math.random() * 0.3));
                    }
                }

                const ms = msBase + Math.random() * msJit;
                this.anim.animateMove(id, v.pitchX, v.pitchY, nx, ny, ms);
                if (id === this._ballOwner) this._animBall(nx, ny, ms * 0.85);
            });
        });
    }

    // ─── GK homing ────────────────────────────────────────────────────────────────

    _gkTick() {
        if (this._kickoffMode) return;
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

    // ─── Event handlers ───────────────────────────────────────────────────────────

    _evPass({ passer, receiver, team, x, y }) {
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

        // If the receiver is in the forward row, trigger a timed run past the line.
        const rh = this._home.get(recvId);
        const recvIsFwd = rh && (team === 'player' ? rh.x >= 60 : rh.x <= 40);
        if (recvIsFwd) this._triggerRun(team, 1800);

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
        // Ball travel duration computed from distance × real-world
        // pass speed (~13 m/s). A 25-unit pass lands in ~225 ms.
        // Fires once the touch (and optional turn) have landed so
        // the strike starts from the passer's feet, not mid-flight.
        const passMs = this._ballDurationMs(passDist, MatchFlow.BALL_AVG_MPS);
        const fireDelay = this._ms(turnEndBase) + 30;
        setTimeout(() => {
            this._ballTo(recvId, passMs);
            this._move(recvId, rv.pitchX + (Math.random()-0.5)*5, rv.pitchY + (Math.random()-0.5)*4, 370);
        }, fireDelay);

        // Off-ball support runs — without these, every pass moves only
        // two players and the other nine look frozen. Pick 2 teammates
        // (not the passer or receiver) and send them on quick supporting
        // moves: forward overlaps for attackers, retreat/cover for the
        // defending team. Adds constant visible motion alongside the
        // ball, mirroring CM-style "team shape moves with possession".
        this._scheduleSupportRuns(team, { kind: 'pass', anchor: rv, dir: team === 'player' ? 1 : -1 });

        this._applyPush(team, 2.5);

        // Total real-ms duration: turn-and-plant (this._ms(turnMs))
        // + tiny gap + ball travel + receiver move.
        return fireDelay + Math.max(this._ms(passMs), this._ms(370)) + 60;
    }

    // Schedule 2-3 short off-ball runs for non-ball-carrying teammates
    // when a major event fires. Keeps the broader team shape moving in
    // sync with the action instead of standing still during animations.
    // ctx.kind selects the run flavour: 'pass' (supporting attackers),
    // 'shot' (box-crashers + defenders dropping), 'header' (similar to
    // shot), 'carry' (overlap forward), 'turnover' (transition press).
    _scheduleSupportRuns(team, ctx) {
        if (!ctx) return;
        const dir = ctx.dir != null ? ctx.dir : (team === 'player' ? 1 : -1);
        const anchor = ctx.anchor || this._ballPos();
        if (!anchor) return;
        const allIds = this._outfield(team);
        const carrierId = this._ballOwner;
        // Exclude carrier + locked / scripted players (corners, etc.).
        const candidates = allIds.filter(id =>
            id !== carrierId && !this._scriptedIds.has(id)
        );
        if (!candidates.length) return;

        // Pick 2-3 by closeness to anchor — players near the action
        // are the natural support; back four stays put.
        const ranked = candidates
            .map(id => {
                const v = this._vis(id);
                if (!v) return null;
                return { id, dist: Math.hypot(v.pitchX - anchor.pitchX, v.pitchY - anchor.pitchY), v };
            })
            .filter(Boolean)
            .sort((a, b) => a.dist - b.dist);
        const picks = ranked.slice(0, 2 + (Math.random() < 0.4 ? 1 : 0));

        picks.forEach((p, idx) => {
            const role = this._playerInfo?.[p.id]?.position || 'CM';
            let dx = 0, dy = 0, ms = 600 + idx * 80;
            switch (ctx.kind) {
                case 'pass': {
                    // Supporting / overlap run — forward 6-10 units,
                    // small lateral spread.
                    dx = dir * (6 + Math.random() * 4);
                    dy = (Math.random() - 0.5) * 8;
                    break;
                }
                case 'shot':
                case 'header': {
                    // Crash the box if attacker, retreat if defender.
                    const isAttacker = ['ST', 'CF', 'CAM', 'LW', 'RW', 'LM', 'RM'].includes(role);
                    if (isAttacker) {
                        dx = dir * (8 + Math.random() * 6);
                        dy = (Math.random() - 0.5) * 12;
                    } else {
                        dx = -dir * (4 + Math.random() * 4);
                        dy = (Math.random() - 0.5) * 6;
                    }
                    break;
                }
                case 'carry': {
                    // Overlap on the same vertical as the carrier.
                    dx = dir * (5 + Math.random() * 5);
                    dy = (Math.random() - 0.5) * 6;
                    break;
                }
                case 'turnover': {
                    // Quick transition — attackers retreat, defenders push.
                    const isAttacker = ['ST', 'CF', 'CAM', 'LW', 'RW', 'LM', 'RM'].includes(role);
                    if (isAttacker) dx = -dir * (6 + Math.random() * 4);
                    else            dx =  dir * (3 + Math.random() * 3);
                    dy = (Math.random() - 0.5) * 6;
                    break;
                }
                case 'throughBall': {
                    // Forward sprints deep — only the most attacking
                    // roles peel into the gap behind the defensive
                    // line. Others hold for the layoff option.
                    const isFwd = ['ST', 'CF', 'LW', 'RW', 'CAM'].includes(role);
                    if (isFwd) {
                        dx = dir * (12 + Math.random() * 6);
                        dy = (Math.random() - 0.5) * 4;
                        // Faster sprint, scaled by pace below.
                        ms = 480 + idx * 60;
                    } else {
                        // Holding mid pushes 4-6 units to give a
                        // recycle option if the ball gets cut out.
                        dx = dir * (4 + Math.random() * 2);
                        dy = (Math.random() - 0.5) * 4;
                    }
                    break;
                }
                case 'longBall': {
                    // Long ball forward — strikers peel wide / stretch
                    // the line; midfielders make ground.
                    const isFwd = ['ST', 'CF', 'LW', 'RW'].includes(role);
                    if (isFwd) {
                        dx = dir * (10 + Math.random() * 5);
                        dy = (Math.random() - 0.5) * 12;
                    } else {
                        dx = dir * (5 + Math.random() * 4);
                        dy = (Math.random() - 0.5) * 6;
                    }
                    break;
                }
                case 'cross_prep': {
                    // Carrier is about to cross — attackers crash the
                    // box now (earlier than the existing 'shot' kind,
                    // which fires AFTER the shot). Defenders drop.
                    const isAttacker = ['ST', 'CF', 'CAM', 'LW', 'RW'].includes(role);
                    if (isAttacker) {
                        dx = dir * (10 + Math.random() * 6);
                        dy = (Math.random() - 0.5) * 14;
                        ms = 520 + idx * 60;
                    } else {
                        // Other mid drops to cover the lay-off /
                        // recycled ball.
                        dx = -dir * (2 + Math.random() * 3);
                        dy = (Math.random() - 0.5) * 6;
                    }
                    break;
                }
            }
            const tx = this._clamp(p.v.pitchX + dx);
            const ty = this._clamp(p.v.pitchY + dy);
            this._move(p.id, tx, ty, ms + Math.random() * 200);
        });
    }

    _evGoal({ scorer, team }) {
        if (!team) return;
        const goalX = team === 'player' ? 97 : 3;
        const goalY = 50 + (Math.random() - 0.5) * 16;

        if (scorer != null && this._vis(scorer)) {
            const sv = this._vis(scorer);
            this._ballOwner = scorer;
            this._animBall(sv.pitchX, sv.pitchY, 80);
            // Shot wind-up — scorer plants their foot (small step back)
            // before the strike. 180 ms of visible "loading" so the shot
            // doesn't snap from a still posture to a goal.
            const sign = team === 'player' ? 1 : -1;
            this._move(scorer, sv.pitchX - sign * 1.4, sv.pitchY, 180);
            // Shot travel duration computed from distance × shot speed
            // (~18 m/s). The arced ball flies fast off the boot, decelerates
            // into the net — matching the ~3-4× player-speed ratio.
            const shotDist = Math.hypot(goalX - sv.pitchX, goalY - sv.pitchY);
            const shotMs   = this._ballDurationMs(shotDist, MatchFlow.BALL_SHOT_MPS);
            setTimeout(() => {
                this._ballOwner = null;
                this._animBall(goalX, goalY, shotMs, true);
                this.anim.animateMove(scorer, sv.pitchX, sv.pitchY,
                    this._clamp(goalX + (team === 'player' ? -7 : 7)), this._clamp(goalY), 680);
            }, 220);   // delay synced with wind-up
        } else {
            this._ballOwner = null;
            const shotMs = this._ballDurationMs(30, MatchFlow.BALL_SHOT_MPS);
            this._animBall(goalX, goalY, shotMs, true);
        }

        setTimeout(() => {
            this._outfield(team).filter(id => id !== scorer)
                .sort(() => Math.random() - 0.5).slice(0, 3)
                .forEach(id => this._move(id,
                    goalX + (team === 'player' ? -14 : 14) + (Math.random()-0.5)*18,
                    goalY + (Math.random()-0.5)*24,
                    800 + Math.random()*500));
        }, 580);

        const opp = team === 'player' ? 'cpu' : 'player';
        this._push[opp]  = -8;
        this._push[team] =  4;
        this._reshape(opp, 1100);

        // Off-ball runs — defenders pull back (despair), non-scoring
        // attackers join the celebration. Adds movement on both sides
        // so the scene doesn't freeze around the scorer.
        this._scheduleSupportRuns(opp, { kind: 'shot', anchor: { pitchX: goalX, pitchY: goalY }, dir: team === 'player' ? -1 : 1 });

        // Conceding team kicks off
        setTimeout(() => this._doKickoff(team === 'player' ? 'cpu' : 'player'), 5200);

        // Total real-ms: 220 raw setTimeout + ball travel + scorer
        // follow-through + 580 ms delayed teammate runs. Cover the
        // longest chain so the next event ticks fires after the
        // celebration runs land.
        if (scorer != null && this._vis(scorer)) {
            const sv = this._vis(scorer);
            const shotDist = Math.hypot(goalX - sv.pitchX, goalY - sv.pitchY);
            const shotMs   = this._ballDurationMs(shotDist, MatchFlow.BALL_SHOT_MPS);
            return 220 + Math.max(this._ms(shotMs), this._ms(680))
                  + 580 + this._ms(1300) + 60;
        }
        return 220 + this._ms(this._ballDurationMs(30, MatchFlow.BALL_SHOT_MPS))
             + 580 + this._ms(1300) + 60;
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
        const rich = this.engineVersion === 'V3' || this.engineVersion === 'V4';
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
        const rich = this.engineVersion === 'V3' || this.engineVersion === 'V4';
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
        const headMs   = this._ballDurationMs(headDist, MatchFlow.BALL_SHOT_MPS);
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
        const rich = this.engineVersion === 'V3' || this.engineVersion === 'V4';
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
        if (this._ballCancel) this._ballCancel();
        const ball = this.pitch.ballElement;
        if (!ball) return;
        ms = this._ms(ms);

        const fromX = parseFloat(ball.getAttribute('cx'));
        const fromY = parseFloat(ball.getAttribute('cy'));
        const to    = this.pitch.getPixelCoords(toPX, toPY);

        let dead = false, raf = null;
        this._ballCancel = () => {
            dead = true;
            if (raf) cancelAnimationFrame(raf);
            this._ballCancel = null;
        };

        const t0 = performance.now();
        // Two full juggle bumps over the duration, ~3px each. Linear t
        // so the ball travels in lockstep with the carrier's linear run.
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

        this._triggerRun(team, 1600);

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

        this._snapFwdsOnside(team);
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

        this._snapFwdsOnside(team);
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

    _evSave({ team, x, y }) {
        if (!team) return;
        const gkId  = team === 'player' ? 0 : 100;
        const homeX = team === 'player' ? 8  : 92;
        const homeY = 50;
        const gkV   = this._vis(gkId);
        const attTeam = team === 'player' ? 'cpu' : 'player';

        // The GK gathers the ball just in front of their goal mouth
        const gkCatchX = homeX + (team === 'player' ? 2 : -2);
        const gkCatchY = homeY + (Math.random() - 0.5) * 6;

        this._ballOwner = null;
        // 1) Ball travels from the shot origin → GK
        if (x != null && y != null) {
            this._animBall(x, y, 80);
            setTimeout(() => this._animBall(gkCatchX, gkCatchY, 340, true), 90);
        } else {
            this._animBall(gkCatchX, gkCatchY, 360, true);
        }

        // GK steps forward to gather it
        if (gkV) {
            this.anim.animateMove(gkId, gkV.pitchX, gkV.pitchY,
                gkCatchX, gkCatchY, 330);
        }

        // Attack repelled — attacking FWDs drop back onside immediately
        this._snapFwdsOnside(attTeam);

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

        // Tackled team lost possession — their FWDs check run and drop back onside
        this._snapFwdsOnside(opp);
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

        // Taker walks to the flag.
        moveTo(takerId, cornerX + sign * 2.5, cornerY, 620);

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

        // ── Ball flight by variation type.
        //   in_near  — curves TOWARD goal (in-swinger, harder for GK)
        //   out_far  — curves AWAY from goal (out-swinger, gives header room)
        //   pull_back — driven low, no arc
        if (variation === 'pull_back') {
            this._animBall(target.x, target.y, 380, false);
        } else {
            // Curve magnitude depends on taker's crossing ability.
            const taker = this._playerInfo?.[takerId];
            const crossSkill = (taker?.crossing || 60);
            const baseCurve = variation === 'in_near' ? -6 : 6;
            const curveAmount = baseCurve * (0.6 + (crossSkill - 50) * 0.012) * sign;
            this._animBallCurvedShot(cornerX, cornerY, target.x, target.y,
                curveAmount, 540);
        }

        // FWDs burst — offside doesn't apply at corners.
        this._fwdMode[team] = 'run';
        if (this._fwdRunTimer[team]) clearTimeout(this._fwdRunTimer[team]);
        this._fwdRunTimer[team] = setTimeout(() => {
            this._fwdMode[team] = 'hold';
            this._fwdRunTimer[team] = null;
            this._snapFwdsOnside(team);
        }, 2400);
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
        // Sec-aware prep beat after the walk lands: attacking-third
        // takers compose themselves over the ball; deep restarts are
        // played quickly.
        const prepBeat = sec === 'attacking_third' ? 700
                       : sec === 'middle_third'    ? 420
                       :                              260;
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
        if (takerSlotId != null) {
            this._move(takerSlotId, standX, standY, walkMs);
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
                this._fwdMode[team] = 'run';
                if (this._fwdRunTimer[team]) clearTimeout(this._fwdRunTimer[team]);
                this._fwdRunTimer[team] = setTimeout(() => {
                    this._fwdMode[team]     = 'hold';
                    this._fwdRunTimer[team] = null;
                    this._snapFwdsOnside(team);
                }, 2600);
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

            this._animBall(targetX, targetY, ballMs, ballArc);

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

    // ─── Kickoff reset ────────────────────────────────────────────────────────────
    // Players line up on their own halves, ball sits on the centre spot, all movement
    // is suspended until the kick is actually taken (~1500 ms later).

    _doKickoff(kickoffTeam = 'player') {
        // Freeze state
        this._kickoffMode = true;
        ['player', 'cpu'].forEach(t => {
            if (this._fwdRunTimer[t]) { clearTimeout(this._fwdRunTimer[t]); this._fwdRunTimer[t] = null; }
            this._fwdMode[t] = 'hold';
        });
        this._push.player = 0;
        this._push.cpu    = 0;
        this._ballOwner   = null;

        // Position each team in its own half. Two attackers from the kicking team stand
        // in the centre circle on their own side (the spot + a support).
        this._positionForKickoff(kickoffTeam);

        // Ball on the centre spot.
        this._animBall(50, 50, 580);

        // After the setup delay, the kick is taken: short pass between the two takers,
        // and normal movement resumes.
        setTimeout(() => this._releaseKickoff(kickoffTeam), 1500);
    }

    _positionForKickoff(kickoffTeam) {
        // Pick two forwards from the kicking team as the kick-off takers.
        const takerIds = this._fwdIds(kickoffTeam).slice(0, 2);

        ['player', 'cpu'].forEach(team => {
            const isPlayer = team === 'player';
            this._ids(team).forEach(id => {
                const home = this._home.get(id);
                const v = this._vis(id);
                if (!home || !v) return;

                let targetX, targetY;
                if (takerIds.includes(id)) {
                    // Centre-circle position for the takers (on their own side of halfway).
                    const slot = takerIds.indexOf(id);
                    targetX = isPlayer ? 48 : 52;
                    targetY = slot === 0 ? 48 : 52;
                } else {
                    // Everyone else is clamped to their own half. Preserves their lateral lane.
                    targetX = isPlayer ? Math.min(48, home.x) : Math.max(52, home.x);
                    targetY = home.y;
                }
                this.anim.animateMove(id, v.pitchX, v.pitchY, targetX, targetY, 700 + Math.random() * 250);
            });
        });
    }

    _releaseKickoff(kickoffTeam) {
        this._kickoffMode = false;
        // Two takers play a short pass to start the match
        const takerIds = this._fwdIds(kickoffTeam).slice(0, 2);
        if (takerIds.length >= 2) {
            this._ballTo(takerIds[0], 200);
            setTimeout(() => this._ballTo(takerIds[1], 320), 250);
        } else if (takerIds[0] != null) {
            this._ballTo(takerIds[0], 200);
        }
    }
}
