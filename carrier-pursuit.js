/**
 * Carrier-pursuit system.
 *
 * On ball reception, the carrier gets a tempo-derived `timeOnBall`
 * window. We pre-roll the next event, compute where the carrier
 * needs to be when it fires, then geometrically project opposing
 * players onto that path to find committed pursuers. Each pursuer
 * gets an interception roll. The result is a single committed
 * outcome — no reactive polling, no mid-window event-loop races.
 *
 * Live engine: schedules animations and timers.
 * NonLive engine: runs the same decision pipeline synchronously
 * (no setTimeout, no animation) and applies the outcome directly.
 *
 * See `carrier-pursuit-design.md` for the full model.
 */

const PURSUIT_TUNING = {
    sphere: {
        base: 6.0,
        scale: 0.10,
        min: 3.0,
        max: 12.0,
        pressMul: { high: 1.20, normal: 1.00, low: 0.85 },
    },
    tempo: {
        base: 1200,
        tempoMul: { high: 0.60, normal: 1.00, low: 1.40 },
        passingScale: 0.005,
        composureScale: 0.008,
        min: 400,
        max: 2800,
    },
    speed: { scale: 0.20 },
    intercept: {
        hold: 0.08,
        shortPass: 0.10,
        longPass: 0.20,
        throughBall: 0.25,
        dribble: 0.30,
        carry: 0.18,
        cross: 0.15,
        shot: 0,
        laneBonus: 0.05,
        stackBonus: 0.02,
    },
    challenge: {
        foulRate: 0.15,
        looseRate: 0.25,
        cleanRate: 0.60,
        carrierStunMs: 200,
    },
};

// Zone weights per event (rows sum to 1.0 per zone).
const ZONE_WEIGHTS = {
    own_third: {
        hold: 0.15, shortPass: 0.55, longPass: 0.15, throughBall: 0.05,
        dribble: 0.05, carry: 0.05, cross: 0.00, shot: 0.00,
    },
    middle_third: {
        hold: 0.10, shortPass: 0.40, longPass: 0.20, throughBall: 0.08,
        dribble: 0.10, carry: 0.10, cross: 0.02, shot: 0.00,
    },
    attacking_third: {
        hold: 0.05, shortPass: 0.20, longPass: 0.05, throughBall: 0.10,
        dribble: 0.15, carry: 0.15, cross: 0.20, shot: 0.10,
    },
};

const EVENT_NAMES = [
    'hold', 'shortPass', 'longPass', 'throughBall',
    'dribble', 'carry', 'cross', 'shot',
];

// Coarse formation-aware position table for the NonLive fallback —
// used when matchFlow isn't mounted, so we can still compute sphere
// overlaps and line projections without live coords. Player team
// attacks RIGHT (high x); cpu team is mirrored at call time.
const ROLE_POS = {
    GK:  { x: 6,  y: 50 },
    SW:  { x: 15, y: 50 },
    CB:  { x: 22, y: 50 },
    LB:  { x: 28, y: 18 },
    RB:  { x: 28, y: 82 },
    LWB: { x: 36, y: 12 },
    RWB: { x: 36, y: 88 },
    CDM: { x: 38, y: 50 },
    CM:  { x: 50, y: 50 },
    LM:  { x: 52, y: 22 },
    RM:  { x: 52, y: 78 },
    CAM: { x: 64, y: 50 },
    LW:  { x: 74, y: 18 },
    RW:  { x: 74, y: 82 },
    ST:  { x: 80, y: 45 },
    CF:  { x: 80, y: 55 },
};

class CarrierPursuit {
    constructor(simulator) {
        this.sim = simulator;
    }

    // ─── Sphere ─────────────────────────────────────────────────
    // Attribute-driven influence radius. Pressing tactic widens it.
    sphereRadius(player, team) {
        const k = PURSUIT_TUNING.sphere;
        const pressure = (
            (player.pace || 60)
            + (player.anticipation || 60)
            + (player.workRate || 60)
            + (player.positioning || 60)
        ) / 4;
        const raw = k.base + (pressure - 60) * k.scale;
        const pressKey = team?.tactics?.pressure || team?.tactics?.press || 'normal';
        const mul = k.pressMul[pressKey] ?? k.pressMul.normal;
        return clamp(raw * mul, k.min, k.max);
    }

    // ─── Tempo ──────────────────────────────────────────────────
    teamTempoMs(team) {
        const k = PURSUIT_TUNING.tempo;
        const tempoKey = team?.tactics?.tempo || 'normal';
        const mul = k.tempoMul[tempoKey] ?? k.tempoMul.normal;
        const avgPassing = avgAttr(team?.onField || [], 'passing', 60);
        return k.base * mul * (1 + (avgPassing - 60) * k.passingScale);
    }

    timeOnBall(carrier, team) {
        const k = PURSUIT_TUNING.tempo;
        const teamMs = this.teamTempoMs(team);
        const adjusted = teamMs * (1 + (60 - (carrier.composure || 60)) * k.composureScale);
        return clamp(adjusted, k.min, k.max);
    }

    // ─── Zone ───────────────────────────────────────────────────
    // Player attacks RIGHT (high x = attacking), CPU attacks LEFT.
    zoneAt(x, teamSide) {
        if (teamSide === 'player') {
            if (x > 67) return 'attacking_third';
            if (x > 33) return 'middle_third';
            return 'own_third';
        }
        if (x < 33) return 'attacking_third';
        if (x < 67) return 'middle_third';
        return 'own_third';
    }

    // ─── Event pool & sampling ──────────────────────────────────
    eventPool(carrier, zone, team, pos) {
        const w = { ...ZONE_WEIGHTS[zone] };

        // Attribute weights.
        w.shortPass    *= 1 + ((carrier.passing || 60) - 60) / 100;
        w.longPass     *= 1 + ((carrier.passing || 60) + (carrier.vision || 60) - 120) / 80;
        w.throughBall  *= 1 + ((carrier.vision || 60) + (carrier.creativity || 60) - 120) / 80;
        w.dribble      *= 1 + ((carrier.dribbling || 60) - 60) / 60;
        w.carry        *= 1 + ((carrier.pace || 60) + (carrier.dribbling || 60) - 120) / 100;
        w.cross        *= 1 + ((carrier.crossing || 60) - 60) / 60;
        w.shot         *= 1 + ((carrier.finishing || 60) + (carrier.composure || 60) - 120) / 80;

        // Spatial gates — no cross outside a flank lane, shots only
        // from the attacking third.
        const onFlank = pos.y < 25 || pos.y > 75;
        if (!onFlank) w.cross = 0;
        if (zone !== 'attacking_third') w.shot = 0;

        // Tactical multipliers.
        const t = carrier._teamTactics || {};
        if (t.passingStyle === 'short') {
            w.shortPass *= 1.3;
            w.longPass  *= 0.7;
        } else if (t.passingStyle === 'direct') {
            w.shortPass  *= 0.7;
            w.longPass   *= 1.5;
            w.throughBall *= 1.5;
        }
        if (t.width === 'wide') w.cross *= 1.3;
        if (t.longShots === 'often' && zone === 'middle_third') w.shot *= 1.5;

        // Clamp negatives to 0.
        for (const k of EVENT_NAMES) w[k] = Math.max(0, w[k] || 0);
        return w;
    }

    pickEvent(pool) {
        const total = EVENT_NAMES.reduce((s, k) => s + pool[k], 0);
        if (total <= 0) return 'hold';
        let r = Math.random() * total;
        for (const k of EVENT_NAMES) {
            r -= pool[k];
            if (r <= 0) return k;
        }
        return 'hold';
    }

    // ─── Target position per event ──────────────────────────────
    // Where the carrier ends up by the time the event fires.
    // Returns { x, y } in pitch coords (0..100).
    targetPos(carrier, event, pos, teamSide) {
        const dir = teamSide === 'player' ? 1 : -1;
        switch (event) {
            case 'hold':
                return { x: pos.x, y: pos.y };
            case 'shortPass':
            case 'longPass':
                // Small drift to open space.
                return { x: clamp(pos.x + dir * 1.5, 3, 97), y: clamp(pos.y, 3, 97) };
            case 'throughBall':
                return { x: clamp(pos.x + dir * 3, 3, 97), y: clamp(pos.y, 3, 97) };
            case 'dribble':
                return { x: clamp(pos.x + dir * 7, 3, 97), y: clamp(pos.y + (Math.random() - 0.5) * 6, 3, 97) };
            case 'carry':
                return { x: clamp(pos.x + dir * 11, 3, 97), y: clamp(pos.y + (Math.random() - 0.5) * 4, 3, 97) };
            case 'cross': {
                const targetX = teamSide === 'player' ? 95 : 5;
                const targetY = pos.y < 50 ? 12 : 88;
                return { x: targetX, y: targetY };
            }
            case 'shot':
                return { x: teamSide === 'player' ? 82 : 18, y: 50 };
            default:
                return { x: pos.x, y: pos.y };
        }
    }

    // ─── Pursuit geometry ───────────────────────────────────────
    // Find opposing outfield players whose sphere overlaps the
    // carrier's sphere AND who can reach the carrier path in time.
    findPursuers(carrierId, carrierPos, targetPos) {
        const carrierTeam = carrierId < 100 ? 'player' : 'cpu';
        const oppTeam     = carrierTeam === 'player' ? 'cpu' : 'player';
        const carrierObj  = this._playerFromSlot(carrierId);
        if (!carrierObj) return [];
        const carrierTeamObj = carrierTeam === 'player' ? this.sim.playerTeam : this.sim.cpuTeam;
        const oppTeamObj     = carrierTeam === 'player' ? this.sim.cpuTeam : this.sim.playerTeam;
        const carrierSphere  = this.sphereRadius(carrierObj, carrierTeamObj);

        const path = { ax: carrierPos.x, ay: carrierPos.y, bx: targetPos.x, by: targetPos.y };
        const pathLen = Math.hypot(path.bx - path.ax, path.by - path.ay);
        const carrierSpd = this.playerSpeed(carrierObj);

        const pursuers = [];
        const oppSlotBase = oppTeam === 'player' ? 0 : 100;
        const oppOnField  = oppTeamObj?.onField || [];
        for (let i = 0; i < oppOnField.length; i++) {
            const p = oppOnField[i];
            const id = oppSlotBase + i;
            if (id === oppSlotBase) continue; // skip GK (slot 0/100)
            const pos = this._getPos(id);
            if (!pos) continue;

            // Sphere overlap test — relative to carrier's current pos.
            const oppSphere = this.sphereRadius(p, oppTeamObj);
            const dist = Math.hypot(pos.x - carrierPos.x, pos.y - carrierPos.y);
            if (dist > (carrierSphere + oppSphere)) continue;

            // Project onto carrier path segment.
            const foot = segmentFoot(pos.x, pos.y, path);
            const pursuitD = Math.hypot(pos.x - foot.x, pos.y - foot.y);
            const carrierToFoot = Math.hypot(foot.x - path.ax, foot.y - path.ay);
            const t_pursuer = pursuitD / this.playerSpeed(p);
            const t_carrier = pathLen > 0 ? carrierToFoot / carrierSpd : 0;

            // Commitment threshold — anticipation/tackling buy slack.
            const tolerance = ((p.anticipation || 60) + (p.tackling || 60) - 120) / 80;
            if (t_pursuer > t_carrier + Math.max(0, tolerance)) continue;

            pursuers.push({
                id, player: p, foot, pursuitD, t_pursuer, t_carrier,
            });
        }
        // Sort by arrival time — earliest first wins the challenge.
        pursuers.sort((a, b) => a.t_pursuer - b.t_pursuer);
        return pursuers;
    }

    // Position resolver — live coords when matchFlow is mounted, a
    // formation-aware role table otherwise. Lets the pursuit math
    // run identically in Live and NonLive engines.
    _getPos(slotId) {
        const flow = this.sim.matchFlow;
        if (flow && flow._vis) {
            const v = flow._vis(slotId);
            if (v) return { x: v.pitchX, y: v.pitchY };
        }
        const p = this._playerFromSlot(slotId);
        if (!p) return null;
        const teamSide = slotId < 100 ? 'player' : 'cpu';
        const base = ROLE_POS[p.position] || { x: 50, y: 50 };
        const idx = slotId < 100 ? slotId : slotId - 100;
        // Disambiguate same-role players (two CBs, two STs, etc.) by
        // spreading them vertically by their onField index.
        const yJitter = ((idx % 4) - 1.5) * 5;
        const x = teamSide === 'player' ? base.x : (100 - base.x);
        const y = clamp(base.y + yJitter, 5, 95);
        return { x, y };
    }

    playerSpeed(p) {
        return ((p.pace || 60) + (p.acceleration || 60)) / 2 * PURSUIT_TUNING.speed.scale;
    }

    // ─── Interception roll ──────────────────────────────────────
    // Each pursuer rolls independently. First hit (in arrival order)
    // wins. Returns the winning pursuer + foot or null.
    rollInterception(carrier, event, pursuers, timeOnBall, ctx) {
        const k = PURSUIT_TUNING.intercept;
        const baseByEvent = {
            hold: k.hold, shortPass: k.shortPass, longPass: k.longPass,
            throughBall: k.throughBall, dribble: k.dribble, carry: k.carry,
            cross: k.cross, shot: k.shot,
        };
        const base = baseByEvent[event] ?? 0;
        if (base <= 0 || pursuers.length === 0) return null;

        for (let i = 0; i < pursuers.length; i++) {
            const pu = pursuers[i];
            let p = base;
            // Event-specific modifiers.
            if (event === 'hold') {
                p += k.stackBonus * i;     // stacking pressure
            } else if (event === 'shortPass') {
                p *= 1 - timeOnBall / 2000;
            } else if (event === 'longPass') {
                if (pu.pursuitD < 4) p += k.laneBonus;
            } else if (event === 'throughBall') {
                if (ctx?.thirdDefenderInLane) p += 0.10;
            } else if (event === 'dribble' || event === 'carry') {
                p *= 1 - (carrier.dribbling || 60) / 100;
            } else if (event === 'cross') {
                p *= 1 - (carrier.crossing || 60) / 100;
            }
            // Defender-quality scale.
            const dq = ((pu.player.tackling || 60) + (pu.player.anticipation || 60)) / 140;
            p *= dq;
            if (Math.random() < p) return pu;
        }
        return null;
    }

    // ─── Top-level decide ───────────────────────────────────────
    // Returns:
    //   { event, target, timeOnBall, intercepted: false }
    //   { event, target, timeOnBall, intercepted: true, pursuer }
    decide(carrierId) {
        const carrierObj = this._playerFromSlot(carrierId);
        if (!carrierObj) return null;
        const teamSide = carrierId < 100 ? 'player' : 'cpu';
        const teamObj  = teamSide === 'player' ? this.sim.playerTeam : this.sim.cpuTeam;

        // Position — live coords if available, otherwise role-based.
        const pos = this._getPos(carrierId) || { x: teamSide === 'player' ? 40 : 60, y: 50 };

        // Carrier carries team tactics into the weight builder.
        carrierObj._teamTactics = teamObj?.tactics || {};

        const zone = this.zoneAt(pos.x, teamSide);
        const pool = this.eventPool(carrierObj, zone, teamObj, pos);
        const event = this.pickEvent(pool);
        const target = this.targetPos(carrierObj, event, pos, teamSide);
        const tob = this.timeOnBall(carrierObj, teamObj);

        // Find pursuers + roll interception.
        const pursuers = this.findPursuers(carrierId, pos, target);
        const winner = this.rollInterception(carrierObj, event, pursuers, tob, {});

        if (winner) {
            return {
                event, target, timeOnBall: tob, zone,
                intercepted: true, pursuer: winner,
            };
        }
        return {
            event, target, timeOnBall: tob, zone,
            intercepted: false, pursuers,
        };
    }

    // ─── Loose-ball race ────────────────────────────────────────
    // Find the nearest outfielder on each side to (ballX, ballY),
    // compute their arrival time, and resolve. Inside the tie
    // window (default 150 ms) the result is a strength/determination
    // duel — players sliding into the same ball don't always come
    // out the same way.
    //
    // Returns { winner: { id, player, dist, t_arrive },
    //          loser:  { ... } | null,
    //          winnerSide: 'player' | 'cpu',
    //          contested: bool,
    //          tDiff }
    // Returns null if neither side has a candidate (shouldn't happen
    // in a normal match, but the guard avoids a crash).
    looseBallRace(ballX, ballY, opts = {}) {
        const tieWindow = opts.tieWindow != null ? opts.tieWindow : 0.15; // seconds
        const sides = ['player', 'cpu'];
        const cand = { player: null, cpu: null };
        for (const side of sides) {
            const teamObj = side === 'player' ? this.sim.playerTeam : this.sim.cpuTeam;
            const onField = teamObj?.onField || [];
            const slotBase = side === 'player' ? 0 : 100;
            let best = null, bestD = Infinity;
            for (let i = 1; i < onField.length; i++) {
                const id = slotBase + i;
                if (id === slotBase) continue;        // skip GK
                const pos = this._getPos(id);
                if (!pos) continue;
                const d = Math.hypot(pos.x - ballX, pos.y - ballY);
                if (d < bestD) {
                    bestD = d;
                    best = { id, dist: d, player: onField[i] };
                }
            }
            if (best) {
                best.t_arrive = best.dist / this.playerSpeed(best.player);
                cand[side] = best;
            }
        }

        if (!cand.player && !cand.cpu) return null;
        if (!cand.player) return { winner: cand.cpu, loser: null, winnerSide: 'cpu', contested: false, tDiff: 0 };
        if (!cand.cpu)    return { winner: cand.player, loser: null, winnerSide: 'player', contested: false, tDiff: 0 };

        const tDiff = Math.abs(cand.player.t_arrive - cand.cpu.t_arrive);

        if (tDiff > tieWindow) {
            const winnerSide = cand.player.t_arrive < cand.cpu.t_arrive ? 'player' : 'cpu';
            const loserSide  = winnerSide === 'player' ? 'cpu' : 'player';
            return { winner: cand[winnerSide], loser: cand[loserSide],
                     winnerSide, contested: false, tDiff };
        }

        // Tie window — strength + determination + jumping duel, with
        // a small randomness band so two identical players still get
        // varied outcomes.
        const duelScore = (p) => {
            const base = (p.strength || 60) + (p.determination || 60) + (p.jumping || 60);
            return base * (0.85 + Math.random() * 0.3);
        };
        const aScore = duelScore(cand.player.player);
        const bScore = duelScore(cand.cpu.player);
        const winnerSide = aScore >= bScore ? 'player' : 'cpu';
        const loserSide  = winnerSide === 'player' ? 'cpu' : 'player';
        return { winner: cand[winnerSide], loser: cand[loserSide],
                 winnerSide, contested: true, tDiff };
    }

    // ─── Helpers ────────────────────────────────────────────────
    _playerFromSlot(slotId) {
        const teamObj = slotId < 100 ? this.sim.playerTeam : this.sim.cpuTeam;
        const idx = slotId < 100 ? slotId : slotId - 100;
        return teamObj?.onField?.[idx] || null;
    }
}

// ─── Pure helpers ───────────────────────────────────────────────
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function avgAttr(players, key, def) {
    if (!players.length) return def;
    let s = 0, n = 0;
    for (const p of players) { s += (p[key] || def); n++; }
    return n ? s / n : def;
}

// Foot of perpendicular from (px, py) onto segment {ax,ay → bx,by},
// clamped to segment endpoints.
function segmentFoot(px, py, seg) {
    const dx = seg.bx - seg.ax;
    const dy = seg.by - seg.ay;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-9) return { x: seg.ax, y: seg.ay };
    let t = ((px - seg.ax) * dx + (py - seg.ay) * dy) / len2;
    t = clamp(t, 0, 1);
    return { x: seg.ax + t * dx, y: seg.ay + t * dy };
}

if (typeof window !== 'undefined') {
    window.CarrierPursuit = CarrierPursuit;
    window.PURSUIT_TUNING = PURSUIT_TUNING;
}
