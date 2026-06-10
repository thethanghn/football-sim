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
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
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
    shotSpeed:    30,      // struck-shot launch speed (u/s)
    passExtra:    4,       // pass launch speed margin over "just reaches"
    shootRange:   26,      // distance to goal at which shooting is considered
    goalY:        [44, 56],// goal-mouth y span
    speedByMode: { press: 1.00, pushUp: 0.92, gk: 0.85, support: 0.62, hold: 0.5,
                   mark: 0.90, carry: 0.88, shoot: 0.78, pass: 0.78, clear: 0.78, cross: 0.78 },
    reclaimMs:    260,     // a passer/shooter can't recollect his own ball
    graceMs:      1100,    // a duel loser is DOWN/off-balance this long (no
                           // move/tackle/gather) — lets the winner drive clear
    settleMs:     550,     // touch + look-up before a carrier may pass (rhythm)
    progress:     0.0105,  // value per pitch-unit of forward progression (team
                           // intent — drives attacks instead of sideways circulation)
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
      this._intent = {};
      this._hold = {};
      this._goTo = {};
      this._lastDeliberate = 0;
      this._noReclaim = {};            // id → until — a recent toucher can't instantly re-grab
      this._lastTouch = null;
      this._offsideFlagged = null;   // Set of team-mates offside at the last pass
      this._offsidePassTeam = null;
      this._passFrom = null;         // who released the ball now in flight
      this._receivedFrom = {};       // id → { from, until } — don't return it straight away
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
    run() {
      const flow = this.sim.matchFlow;
      if (flow) { flow._walker = this; flow._suspendAutoMovers?.(); }
      this._seed();
      // Kick off with a team that can actually move (the test page may have
      // frozen one side). Default random when both are free.
      const frozen = team => { const b = team === 'player' ? 0 : 100; return this._hold[b + 5] || this._hold[b + 1]; };
      const kick = frozen('cpu') ? 'player' : frozen('player') ? 'cpu' : (Math.random() < 0.5 ? 'player' : 'cpu');
      this._kickoff(kick);
      flow?._startBallFrameLoop?.();
    }

    _seed() {
      const flow = this.sim.matchFlow;
      for (const team of ['player', 'cpu']) {
        const base = team === 'player' ? 0 : 100, of = this._onField(team);
        for (let i = 0; i < of.length; i++) {
          const id = base + i;
          const v = flow?.pitch?.playerVisuals?.[id], h = flow?._home?.get(id);
          const x = v?.pitchX ?? h?.x ?? (team === 'player' ? 30 : 70);
          const y = v?.pitchY ?? h?.y ?? 50;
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
    _kickoff(team) {
      const base = team === 'player' ? 0 : 100;
      const onField = this._onField(team);
      let idx = onField.findIndex(p => ['CM', 'CDM', 'CAM'].includes(p?.position));
      if (idx < 0) idx = Math.min(5, onField.length - 1);
      this.ball.x = 50; this.ball.y = 50; this.ball.vx = 0; this.ball.vy = 0; this.ball.airLeft = 0;
      this.ball.ownerId = null;
      this.currentCarrier = null;            // dead ball — nobody owns it during the walk-back
      this._lastTouch = team;
      // A restart wipes the transient picture: runs, one-twos, dead-ball
      // states and offside flags all belong to the passage that just ended.
      this._gkRestart = null; this._cornerRestart = null; this._roleMove = {}; this._runThrough = {};
      this._noReclaim = {}; this._offsideFlagged = null; this._offsidePassTeam = null;
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      this._koRestart = { team, taker: base + idx, until: now + this._dur(2400 + Math.random() * 1200) };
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
      // The whistle: the beat has passed, the taker is on the spot, and BOTH
      // sides are back in their own halves (the law — and the picture).
      const tp = this.players[R.taker];
      const arrived = tp && Math.hypot(tp.x - this.ball.x, tp.y - this.ball.y) < 3;
      let allBack = true;
      for (const idStr in this.players) {
        const id = +idStr; if (id === R.taker) continue;
        const px = this.players[id].x;
        if (id < 100 ? px > 52 : px < 48) { allBack = false; break; }
      }
      const overdue = now > R.until + this._dur(9000);          // failsafe — never deadlock
      if ((now >= R.until && arrived && allBack) || overdue) {
        if (overdue && tp) { tp.x = 50 - ATTACK[R.team] * 1.2; tp.y = 50; }
        this.currentCarrier = R.taker;
        this._lastTouch = R.team;
        this._koRestart = null;
      }
    }

    // Game clock — the host feeds wall-dt; physics uses real frame dt separately.
    advanceClock(dtMs) {
      if (!this.sim.isRunning || this.sim.isPaused) return;
      const mult = ({ slow: 12, normal: 19.2, fast: 60 })[this.sim.matchSpeed] || 19.2;
      this.matchTime += (dtMs || 0) * mult;
    }

    // ── the loop: deliberate (guidance) → integrate → resolve ─────────────
    _hybridStep(dtMs) {
      if (!this.sim.isRunning || this.sim.isPaused) return;
      const dt = Math.min(0.05, (dtMs || 16) / 1000);
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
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
        }
        this._prevCarrier = this.currentCarrier;
      }
      if (now - this._lastDeliberate > E.deliberateMs) { this._deliberate(now); this._lastDeliberate = now; }
      this._integrate(dt, now);
      this._resolve(now);
    }

    // ── DELIBERATION — decision tree as guidance, writes intents only ──────
    _deliberate(now) {
      // Restart phases suspend open play: while the kick-off walk-back or the
      // goal-kick gather happens, EVERYONE is repositioning, nobody presses.
      if (this._koRestart) { this._kickoffPhase(now); return; }
      if (this._gkRestart) { this._goalKickPhase(now); return; }
      if (this._cornerRestart) { this._cornerPhase(now); return; }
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
        const total = air + landSp * landSp / (2 * E.ballFriction);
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

      this._marked = {};               // man-marking claims this tick (one marker per man)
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
            // SWEEP — a free ball running deep through his box is the KEEPER'S
            // ball: he comes off his line for it (this is what makes a through
            // ball a race, not a free goal). Otherwise he holds his line.
            const sweep = c == null && (dir > 0 ? chase.x < 18 : chase.x > 82) && Math.abs(chase.y - 50) < 26;
            // Off his line he SPLITS THE ANGLE (between ball and goal centre,
            // slight near-post bias) — not glued to the ball's side, where the
            // far post would be an open invitation.
            this._intent[id] = sweep ? { tx: chase.x, ty: chase.y, mode: 'gk' }
                                     : { tx: dir > 0 ? 3 : 97, ty: clamp(50 + (by - 50) * 0.35, 44, 56), mode: 'gk' };
          }
          else if (pressers.has(id)){ const t = readPoint(id); this._intent[id] = { tx: t.x, ty: t.y, mode: 'press' }; }
          else                      this._intent[id] = this._offBallIntent(id, team, dir, inPoss, now, chase);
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
        let pShort = style === 'short' ? 0.78 : style === 'direct' ? 0.18 : 0.45;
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
          } else {                     // track the push, hold the line at halfway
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
          // LONG — high over the halfway line: REACH from his kicking power,
          // spread from his accuracy (the pass-scatter model reads a.passing).
          const reach = 42 + ((a.strength || 60) - 60) * 0.3 + Math.random() * 8;
          it = { mode: 'pass', restart: true, event: 'pass',
                 tx: clamp(R.spot.x + dir * reach, 8, 92),
                 ty: clamp(50 + (Math.random() - 0.5) * 36, 12, 88) };
        }
        this._intent[R.gk] = it;       // _resolve releases it; restart ⇒ no offside
      }
    }

    // ── CORNER PHASE — the box fills while the taker stands the ball up, then
    // he swings it in. Attackers load near post / spot / far post (the tall men
    // come up); defenders drop goal-side across the six-yard and penalty area
    // with the keeper at his near post; one man each side stays up for the
    // counter / outlet. At the whistle the taker crosses it — a lofted ball
    // into the box, so the header contest decides the chance.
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
      // The whistle — swing it in (in-swinger toward near post / spot / far post).
      const tp = this.players[R.taker];
      if (now >= R.until && tp && Math.hypot(tp.x - R.flag.x, tp.y - R.flag.y) < 3) {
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
        const xg = clamp(0.85 * Math.exp(-distGoal / 13) * (0.5 + (a.finishing || 60) / 100), 0.01, 0.9)
                 * (0.35 + 0.65 * sight);
        cands.push({ mode: 'shoot', tx: goalX, ty: 50, ev: xg * 1.15, event: 'shot' });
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
        if (this._offsidePositioned(mid, team, lineX + dir * 2.5, p.x)) continue;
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
          targetVal = Math.max(targetVal, mXg * 0.7);    // ×0.7: the extra touch costs a beat,
                                                         // and the keeper resets on the pass
        }
        let ev = comp * (targetVal + progress) - lam * (1 - comp) * xt(mp.x, mp.y, oppSide);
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

      // CROSS — a wide man up the pitch whips it to the FAR-POST ZONE: lofted
      // over the defence (flight + contested landing already exist), worth as
      // much as the runners attacking the box make it. This is the wide man's
      // forward option where his only ground passes are square/back balls.
      const wideY = Math.abs(p.y - 50), distLine = Math.abs(goalX - p.x);
      if (wideY > 16 && distLine < 32) {
        let runners = 0;
        for (let i = 1; i < of.length; i++) {
          const mp2 = this.players[base + i]; if (!mp2 || base + i === id) continue;
          if (Math.abs(mp2.y - 50) < 22 && Math.abs(goalX - mp2.x) < 25) runners++;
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
      const best = this._pickAction(cands, a, press, this._q(id));
      this._lastDecision[id] = { event: best.event, target: { x: best.tx, y: best.ty }, EV: best.ev };
      return best;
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
      const urge = this._teamUrge(team);                              // 0..~0.95 (mentality, live)
      const role = this._playerFromSlot(id)?.position;
      const ins = this._ins(id);
      const lean = (PLAYER_MENT[ins.mentality] ?? 0) + (FWD_RUNS[ins.forwardRuns] ?? 0);  // −0.33..+0.36
      let pinX = null;                       // forward pinned to the offside line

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
      let ax = home.x + (bx - 50) * longPull + lineShift;
      let ay = home.y + (by - 50) * latPull;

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
          const shoulder = this._offsideLineX(team) - dir * 1.0;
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
        ax += (bx - ax) * compX;
        ay += (by - ay) * compY;
        // MARKING (instruction) — a MAN-marker picks up the nearest opponent
        // around his zone and holds GOAL-SIDE of him: tight marking sits
        // touch-tight (deny the turn — but be turnable), loose sags off a few
        // units (deny the run in behind, invite the ball to feet). Zonal keeps
        // the compacted block. The carrier himself is the pressers' job.
        if (ins.marking === 'man') {
          const oppBase = team === 'player' ? 100 : 0;
          let mark = null, markId = null, best = 13;   // leash: men near HIM or his zone
          for (let i = 1; i < 11; i++) {
            const oid = oppBase + i, op = this.players[oid];
            if (!op || oid === this.currentCarrier) continue;
            if (this._marked[oid] != null) continue;   // a team-mate has him
            const d = Math.min(Math.hypot(op.x - p.x, op.y - p.y),
                               Math.hypot(op.x - ax, op.y - ay));
            if (d < best) { best = d; mark = op; markId = oid; }
          }
          if (mark) {
            this._marked[markId] = id;
            const gap = ins.tightMarking === 'yes' ? 1.4 : 3.2;
            ax = clamp(mark.x - dir * gap, 2, 98);   // between his man and own goal
            ay = mark.y;
            const s2 = this._strayOffset(id, now);   // marking still isn't perfect
            return { tx: clamp(ax + s2.dx * 0.3, 2, 98), ty: clamp(ay + s2.dy * 0.3, 4, 96), mode: 'mark' };
          }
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
        const reach = 9 + Math.max(0, lean) * 8;
        const cells = this._zoneGrids?.[team] || [];
        let best = null, bu = -1e9;
        for (const cell of cells) {
          const dd = Math.hypot(cell.x - ax, cell.y - ay);
          if (dd > reach) continue;
          const u = cell.v - dd / reach * 0.10;
          if (u > bu) { bu = u; best = cell; }
        }
        if (best) { ax += (best.x - ax) * 0.55; ay += (best.y - ay) * 0.55; }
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
      const a = this._playerFromSlot(id) || {};
      if ((a.condition ?? 100) < 35) return null;                 // no legs left for a run
      const lean = (FWD_RUNS[this._ins(id).forwardRuns] ?? 0);
      if (Math.random() > 0.12 + Math.max(0, lean) * 0.3) return null;   // runs start on impulse, not a metronome
      const bx = this.ball.x, by = this.ball.y;
      const adv = (x) => dir > 0 ? x : 100 - x;                   // team-relative advancement
      const X = (av) => clamp(dir > 0 ? av : 100 - av, 4, 96);    // …and back to world x
      const ballAdv = adv(bx), myAdv = adv(p.x);
      const mySide = home.y < 50 ? -1 : 1, ballSide = by < 50 ? -1 : 1;
      const ballWide = Math.abs(by - 50);
      const cands = [];
      const isFB = ['LB', 'RB', 'LWB', 'RWB'].includes(role);
      const isWide = ['LM', 'RM', 'LW', 'RW'].includes(role);
      if (inPoss) {
        if (isFB && ballSide === mySide && ballWide > 12 && ballAdv > 38 && ballAdv > myAdv - 6) {
          // Has my winger come INSIDE (overlap takes the vacant touchline) or is
          // he HOLDING WIDTH (then the half-space is mine — underlap)?
          const w = this._mateByRoles(team, mySide < 0 ? ['LM', 'LW'] : ['RM', 'RW']);
          const wWide = w != null ? Math.abs(this.players[w].y - 50) : 99;
          const oTy = mySide < 0 ? 10 : 90, oTx = X(Math.min(ballAdv + 13, 86));
          if (wWide < 26 && this._nearestOppDist({ x: oTx, y: oTy }, team) > 5)
            cands.push({ name: 'overlap', w: 0.9 + lean, tx: oTx, ty: oTy });
          else if (wWide >= 26)
            cands.push({ name: 'underlap', w: 0.7 + lean, tx: X(Math.min(ballAdv + 7, 76)), ty: 50 + mySide * 16 });
        }
        if (isWide && ballSide !== mySide && ballAdv > 45)
          cands.push({ name: 'holdWidth', w: 0.6, tx: X(Math.min(ballAdv + 9, 86)), ty: mySide < 0 ? 11 : 89 });
        if (isWide && ballSide === mySide && myAdv > ballAdv + 4 && (a.creativity ?? 60) > 55)
          cands.push({ name: 'cutInside', w: 0.55 + ((a.creativity ?? 60) - 60) / 80, tx: X(Math.min(ballAdv + 12, 84)), ty: 50 + mySide * 14 });
        if (['CM', 'CAM'].includes(role) && ballAdv > 64) {
          // The late arrival is only ON if the box is underloaded.
          let inBox = 0; const base = team === 'player' ? 0 : 100, of = this._onField(team);
          for (let i = 1; i < of.length; i++) { const tp = this.players[base + i]; if (tp && adv(tp.x) > 78 && Math.abs(tp.y - 50) < 20) inBox++; }
          if (inBox < 2) cands.push({ name: 'thirdMan', w: 0.65 + lean, tx: X(82), ty: by < 50 ? 60 : 40 });
        }
        if (['ST', 'CF'].includes(role)) {
          if (ballAdv < 45 && myAdv > ballAdv + 18)              // build-up needs an outlet between the lines
            cands.push({ name: 'dropToFeet', w: 0.5 - lean, tx: X(Math.max(ballAdv + 13, 30)), ty: 50 + (home.y - 50) * 0.5, suppressPin: true });
          if (ballAdv >= 45 && ballAdv < 70 && ballWide > 16)    // ball wide: attack the near channel
            cands.push({ name: 'channel', w: 0.6 + lean, tx: null, ty: 50 + ballSide * 20 });   // x rides the line pin
        }
        // ATTACK THE BOX — the ball is WIDE and HIGH (a cross is coming): the
        // strikers gamble the near and far posts, the weak-side winger steals
        // in at the back stick, an attacking mid holds the penalty spot for the
        // cut-back. THIS is what gives a crosser someone to aim at — without it
        // the wide man has no target and recycles. tx pushes into the box but
        // the offside pin keeps a forward honest at the last shoulder (so the
        // run is timed against the line, where headers and offsides both live).
        const wideHigh = ballWide > 16 && ballAdv > 56;
        if (wideHigh) {
          if (['ST', 'CF'].includes(role)) {
            const nearPost = (home.y - 50) * ballSide > 0;       // my flank == the ball's flank?
            cands.push({ name: 'attackBox', w: 0.9 + lean, tx: X(87), ty: 50 + ballSide * (nearPost ? 10 : -10) });
          } else if (isWide && ballSide !== mySide) {
            cands.push({ name: 'backPost', w: 0.78, tx: X(85), ty: 50 - ballSide * 12 });   // weak-side winger, back stick
          } else if (role === 'CAM') {
            cands.push({ name: 'pullbackSpot', w: 0.7 + lean, tx: X(79), ty: 50 - ballSide * 5 });  // edge of box for the cut-back
          }
        }
      } else {
        if (isFB && ballSide !== mySide && ballWide > 16)
          cands.push({ name: 'tuckIn', w: 0.9, tx: null, ty: 50 + mySide * 13 });   // x from the defensive anchor
        if (role === 'CDM')
          cands.push({ name: 'screen', w: 0.8, tx: X(clamp(ballAdv - 14, 16, 45)), ty: clamp(50 + (by - 50) * 0.5, 25, 75) });
      }
      if (!cands.length) return null;
      cands.sort((x, y) => y.w - x.w);
      let pick = cands[0];
      // A poor reader picks the WRONG run sometimes (the full-back who bombs on
      // when the tuck was the ball, the winger who drifts inside into traffic).
      if (cands.length > 1 && Math.random() < (100 - (a.decisions ?? 60)) / 220)
        pick = cands[1 + ((Math.random() * (cands.length - 1)) | 0)];
      // …and a poor TIMER goes a beat late (the sharp reader is already moving).
      const late = Math.random() * (100 - (a.positioning ?? 60)) * 14;
      const mv = { ...pick, poss: inPoss, startAt: now + this._dur(late), until: now + this._dur(2400 + Math.random() * 2000) };
      RM[id] = mv;
      return mv;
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
      const sdt = dt * this._speedMult();
      const staminaScale = (({ slow: 12, normal: 19.2, fast: 60 })[this.sim.matchSpeed] || 19.2) / 3.2;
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
        pl.y = clamp(pl.y + dy / dd * step, 1, 99);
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
          if ((b.airLeft || 0) > 0) {
            b.airLeft -= sp * sdt;
            if (b.airLeft <= 0) { const land = 5 + Math.random() * 4, k = land / sp; b.vx *= k; b.vy *= k; }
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
        if (oppId != null && !this._gkRestart && !this._cornerRestart) {   // a dead ball can't be tackled
          // FROM BEHIND? The carrier's body is between man and ball — a back-arc
          // challenge is a SHIELDING contest: it only comes off for a clearly
          // stronger defender, and a mistimed lunge through the man is a foul.
          const w0 = this.players[oppId], cp = this.players[c];
          const face = Math.atan2((it.ty ?? cp.y) - cp.y, (it.tx ?? cp.x) - cp.x);
          const appr = Math.atan2(w0.y - cp.y, w0.x - cp.x);
          let dAng = Math.abs(face - appr); if (dAng > Math.PI) dAng = Math.PI * 2 - dAng;
          const fromBehind = dAng > Math.PI * 0.55;
          let mult = 1;
          if (fromBehind) {
            const tA = this._playerFromSlot(oppId) || {}, cA = this._playerFromSlot(c) || {};
            mult = clamp(0.35 + ((tA.strength || 55) - (cA.strength || 55)) / 120, 0.15, 0.75);
          }
          if (this._duelWin(oppId, c, mult)) {
            // Carrier loses the challenge — knocked off-balance, the ball spills
            // away from the winner so he (or a third man) can drive onto it.
            // Recovery time is per-player (balance/determination), not constant.
            this.recoveryGraceUntil[c] = now + this._recoverMs(c);
            const w = this.players[oppId];
            const ang = Math.atan2(w.y - b.y, w.x - b.x) + (Math.random() - 0.5) * 0.8;
            const knock = 8 + Math.random() * 4;
            b.vx = Math.cos(ang) * knock; b.vy = Math.sin(ang) * knock;
            this.currentCarrier = null; this._lastTouch = oppId < 100 ? 'player' : 'cpu';
            this._offsideFlagged = null; this._offsidePassTeam = null;   // defenders touched it
            return;
          }
          // Failed FROM-BEHIND challenge — often a lunge through the man: foul.
          // The carrier keeps the ball (advantage / quick free kick), the
          // fouler is down longer than a clean beaten defender.
          if (fromBehind && Math.random() < 0.45) {
            this.recoveryGraceUntil[oppId] = now + this._recoverMs(oppId) * 1.6;
            this.counters.foul = (this.counters.foul || 0) + 1;
            this.sim.addEvent?.(`⚠ ${this._name(oppId)} brings him down from behind — free kick.`, 'restart', c < 100 ? 'player' : 'cpu', 'low');
            return;
          }
          // Failed challenge — the defender is beaten and off-balance; he must
          // recover before challenging again, by which time the carrier has
          // shielded/dribbled past him. (Same per-player recovery model.)
          this.recoveryGraceUntil[oppId] = now + this._recoverMs(oppId);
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
      // KICK-OFF walk-back: the ball is DEAD on the centre spot — nobody may
      // claim it while both sides retreat to their halves.
      if (this._koRestart) return;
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
      if ((b.airLeft || 0) > 5) return;
      let nearId = null, nd = 999;
      const bsp = Math.hypot(b.vx, b.vy);
      for (const idStr in this.players) {
        const id = +idStr;
        if ((this._noReclaim[id] || 0) > now) continue;
        if (this._isDown(id, now)) continue;                   // downed players can't gather
        // A keeper DIVES at a struck ball — he contests (nearly) the full
        // mouth, and the reaction roll decides if the dive gets there. A slow
        // ball is just gathered at normal range (no telescopic arms).
        const reach = (id === 0 || id === 100) ? (bsp > 12 ? 6.0 : E.gkReach) : E.control;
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
            const pStop = clamp(1.52 - sp * 0.022 - perp * 0.10 + setTime + (skill - 60) / 250, 0.08, 0.985);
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
          const pCatch = clamp(0.92 + (skill - 60) / 150 - Math.max(0, sp - 14) * 0.035, 0.25, 0.98);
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
        // Aim toward a post, scaled by finishing+composure. Error grows with poor
        // technique, pressure and range — and is NOT clamped to the frame, so a
        // rushed/long effort can drag wide (→ goal kick) or, off a defender, out
        // for a corner. On-target rate emerges from the attributes, not a fixed %.
        const acc = ((a.finishing || 60) + (a.composure || 60)) / 200 * this._q(id);   // ~0..1
        const gk = this.players[id < 100 ? 100 : 0];
        const post = (gk && gk.y < 50) ? 55 : 45;
        const aim = post * acc + 50 * (1 - acc);
        const press = clamp(1 - nearestOppDist(true) / 8, 0, 1);         // <8u = pressured (outfielders only)
        const dist = Math.hypot(OPP_GOAL_X[id < 100 ? 'player' : 'cpu'] - p.x, 50 - p.y);
        // Scatter is small for a PRIME chance (close, unpressured, good finisher)
        // but grows fast with pressure and range — so most shots miss the target
        // (real on-target is only ~37%) while clear sights still beat the keeper.
        const sigma = 1.0 + (1 - acc) * 5 + press * 6 + clamp(dist - 6, 0, 26) * 0.30;
        ty = clamp(aim + gauss() * sigma, 26, 74);                       // wide is allowed
        // POWER — a hurried strike is scuffed (pressure saps the contact) and
        // no two strikes are identical. A weaker arrival is the keeper's.
        shotPow = E.shotSpeed * (1 - press * 0.18) * (0.92 + Math.random() * 0.16);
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
      // A genuinely AERIAL service (a cross, a hoof) is HEADED when it drops
      // into the box — flag it so the landing contest knows to climb for it
      // rather than trap it. A driven shot is not a header ball.
      b.lofted = lofted && it.mode !== 'shoot';
      b.fromCross = it.mode === 'cross';
      b.x = p.x; b.y = p.y; b.vx = dx / d * speed; b.vy = dy / d * speed; b.ownerId = null;
      this.currentCarrier = null;
      this._noReclaim[id] = now + this._dur(E.reclaimMs);
      this._lastTouch = id < 100 ? 'player' : 'cpu';
      if (it.restart) { this._gkRestart = null; this._cornerRestart = null; }   // the kick is away — game live again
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
      // ONE-TWO — after a pass up near the box, the passer GOES: a burst beyond
      // the ball for the return. The bounce-back rule exempts a man who has
      // moved on AHEAD, so the receiver can play him straight back in.
      if (it.mode === 'pass') {
        const dGoal = Math.hypot(OPP_GOAL_X[id < 100 ? 'player' : 'cpu'] - p.x, 50 - p.y);
        if (dGoal < 35 && id % 100 !== 0) {
          (this._runThrough || (this._runThrough = {}))[id] = {
            x: clamp(p.x + (id < 100 ? 1 : -1) * 14, 4, 96),
            y: clamp(p.y + (50 - p.y) * 0.3, 6, 94),
            until: now + this._dur(1800),
          };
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
      this.ball.vx = 0; this.ball.vy = 0;
      this._kickoff(team === 'player' ? 'cpu' : 'player');   // conceding side restarts
      return true;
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
        b.airLeft = 14; b.ownerId = null;
        this._lastTouch = def < 100 ? 'player' : 'cpu';
        this._noReclaim[def] = now + this._dur(500);
        this._offsideFlagged = null; this._offsidePassTeam = null;
        this.counters.headerClear = (this.counters.headerClear || 0) + 1;
        this.sim.addEvent?.(`🛡️ ${this._name(def)} heads the cross clear.`, 'pass', def < 100 ? 'player' : 'cpu', 'low');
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
      return true;
    }

    // Out of bounds → set piece (corner / goal-kick / throw-in), continuous.
    _oobCheck(now) {
      const b = this.ball;
      if (b.x > 1 && b.x < 99 && b.y > 1 && b.y < 99) return false;
      const touched = this._lastTouch || 'player', other = touched === 'player' ? 'cpu' : 'player';
      let team, spot, kind, label;
      // Over a goal line: the LAST toucher decides corner vs goal kick. If the
      // defending side put it out → corner to the attackers; if the attacking
      // side did → goal kick to the defenders.
      if (b.x >= 99) {
        if (touched === 'player') { team = 'cpu'; spot = null; kind = 'restart'; label = 'Goal kick'; }
        else { team = 'player'; spot = { x: 98, y: b.y < 50 ? 6 : 94 }; kind = 'corner'; label = 'Corner'; }
      } else if (b.x <= 1) {
        if (touched === 'cpu') { team = 'player'; spot = null; kind = 'restart'; label = 'Goal kick'; }
        else { team = 'cpu'; spot = { x: 2, y: b.y < 50 ? 6 : 94 }; kind = 'corner'; label = 'Corner'; }
      } else {
        team = other; spot = { x: clamp(b.x, 4, 96), y: b.y <= 1 ? 2 : 98 }; kind = 'restart'; label = 'Throw-in';
      }
      // GOAL KICK is a PHASE, not an instant restart: the ball sits at the
      // six-yard box (the side it went out), the KEEPER walks over to place it,
      // and during that pause both teams take their goal-kick shape (see
      // _goalKickPhase). He owns the ball from the award, so there's no
      // scramble while the game breathes.
      if (label === 'Goal kick') {
        const gk = (team === 'player' ? 0 : 100);
        const gx = team === 'player' ? 4.5 : 95.5;
        spot = { x: gx, y: b.y < 50 ? 44 : 56 };
        b.x = spot.x; b.y = spot.y; b.vx = 0; b.vy = 0; b.airLeft = 0;
        this.currentCarrier = gk; this._lastTouch = team; this._noReclaim = {};
        this._gkRestart = { team, gk, spot, mode: null,
                            until: (now || 0) + this._dur(2600 + Math.random() * 1400) };
        this._offsideFlagged = null; this._offsidePassTeam = null;
        this.sim.addEvent?.(`▶ Goal kick — ${team === 'player' ? 'Home' : 'Away'}`, kind, team, 'low');
        return true;
      }
      // CORNER is a PHASE too: the ball sits on the corner flag, the taker
      // walks over, and during the pause the box fills — attackers load the
      // six-yard area and the spot, defenders drop and mark goal-side, the
      // keeper sets near post — then the corner is SWUNG in (a cross → the
      // header contest takes over). No scramble while everyone gets set.
      if (label === 'Corner') {
        const flag = { x: team === 'player' ? 99 : 1, y: b.y < 50 ? 1 : 99 };
        const taker = this._nearestOf(team, flag);
        if (taker != null && this.players[taker]) { this.players[taker].x = flag.x; this.players[taker].y = flag.y; }
        b.x = flag.x; b.y = flag.y; b.vx = 0; b.vy = 0; b.airLeft = 0;
        this.currentCarrier = taker; this._lastTouch = team; this._noReclaim = {};
        this._cornerRestart = { team, taker, flag, side: b.y < 50 ? -1 : 1,
                                until: (now || 0) + this._dur(3000 + Math.random() * 1600) };
        this._offsideFlagged = null; this._offsidePassTeam = null;
        this.sim.addEvent?.(`▶ Corner — ${team === 'player' ? 'Home' : 'Away'}`, kind, team, 'low');
        return true;
      }
      const taker = this._nearestOf(team, spot);
      if (taker != null && this.players[taker]) { this.players[taker].x = spot.x; this.players[taker].y = spot.y; }
      b.x = spot.x; b.y = spot.y; b.vx = 0; b.vy = 0; b.airLeft = 0;
      this.currentCarrier = taker; this._lastTouch = team; this._noReclaim = {};
      this.sim.addEvent?.(`▶ ${label} — ${team === 'player' ? 'Home' : 'Away'}`, kind, team, 'low');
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
    // Match-speed multiplier for the ACTION (movement + timings) — Normal is
    // real-life pace; Fast/Slow scale the whole sim in lockstep with the clock.
    _speedMult() { return ({ slow: 0.6, normal: 1, fast: 2 })[this.sim.matchSpeed] || 1; }
    // A wall-clock duration scaled by match speed: real-life value at Normal,
    // shorter when the action runs faster — the timing counterpart to movement
    // scaling, so an intent always covers the same amount of football.
    _dur(ms) { return ms / this._speedMult(); }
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
    // Falls back to an inline fatigue+morale curve headless (no ZoneStrength).
    // Cached ~2s per player — it's read in hot per-frame paths.
    _q(id) {
      const now = this.matchTime || 0;
      this._qCache = this._qCache || {};
      const hit = this._qCache[id];
      if (hit && now - hit.t < 120000) return hit.v;            // ~2 real-sec of game clock
      const pl = this._playerFromSlot(id);
      let m = 1;
      if (pl) {
        if (typeof ZoneStrength !== 'undefined') {
          m = ZoneStrength.perPlayerMult(pl)
            * clamp(ZoneStrength.roleOverall(pl) / Math.max(pl.overall || 50, 1), 0.7, 1.05);
        } else {
          const c = pl.condition ?? 100;
          m = (c >= 90 ? 1 : Math.max(0.72, 1 - (90 - c) * 0.009))
            * (({ top: 1.10, good: 1.05, poor: 0.95, terrible: 0.88 })[pl.morale] ?? 1);
        }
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
      const taker = this._nearestOf(defTeam, spot);
      if (taker != null && this.players[taker]) { this.players[taker].x = spot.x; this.players[taker].y = spot.y; }
      this.ball.x = spot.x; this.ball.y = spot.y; this.ball.vx = 0; this.ball.vy = 0; this.ball.airLeft = 0;
      this.currentCarrier = taker; this._lastTouch = defTeam; this._noReclaim = {};
      this.sim.addEvent?.(`🚩 Offside against ${this._name(offsideId)}`, 'offside', offTeam, 'medium');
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

  if (typeof window !== 'undefined') window.ContinuousEngine = ContinuousEngine;
  if (typeof module !== 'undefined' && module.exports) module.exports = ContinuousEngine;
})();
