/**
 * Zone-strength calculations extracted from FootballSimulator.
 *
 * Two independent models live here:
 *
 *   1. `bandRatings(team, formation)` → { attack, midfield, defense }
 *      The 3-band model the match engine actually reads. Players are binned
 *      by their position label into one of three buckets; each player is
 *      rated by their role-fit overall (Team.formationRoleOverall) for the
 *      position they are deployed in, scaled by match-day condition; the
 *      bucket average is taken, then multiplied by a formation bonus.
 *
 *   2. `gridStrengths({...})` → array of { player, cpu } for a `bands × lanes` grid
 *      The fine-grained spatial view used by the debug overlay. Each onfield
 *      player has a circular "influence radius"; their role-fit overall
 *      (× condition) is spread over every cell within that radius with linear
 *      falloff, and the cell's reported strength is the SUM of contributions —
 *      so more nearby players = higher number.
 *
 * Out-of-position is handled once, inside Team.formationRoleOverall — both
 * models score a player against the role they are actually deployed in.
 *
 * No DOM dependencies. Pure functions, side-effect free.
 */
class ZoneStrength {
    static FORMATION_BONUSES = {
        '442': { attack: 1.00, midfield: 1.00, defense: 1.00 },
        '433': { attack: 1.10, midfield: 0.95, defense: 0.95 },
        '451': { attack: 0.92, midfield: 1.18, defense: 1.00 },
        '532': { attack: 0.90, midfield: 1.00, defense: 1.10 },
        '541': { attack: 0.82, midfield: 1.05, defense: 1.20 },
        '352': { attack: 1.05, midfield: 1.12, defense: 0.88 },
        '343': { attack: 1.12, midfield: 1.05, defense: 0.88 },
    };

    static ATTACK_POS  = ['ST', 'CF', 'LW', 'RW', 'CAM'];
    static MID_POS     = ['CM', 'CDM', 'LM', 'RM'];
    static DEFENSE_POS = ['CB', 'LB', 'RB', 'LWB', 'RWB'];

    static formationBonus(formation) {
        return ZoneStrength.FORMATION_BONUSES[formation] || ZoneStrength.FORMATION_BONUSES['442'];
    }

    // Per-player fatigue multiplier — reads the rolling `condition` (0–100,
    // drained by updateStats / tackles, recovered between matches by the
    // calendar advance). CM 03/04-style thresholds:
    //
    //   ≥ 90  → 1.00 (fresh)
    //   80–90 → linear 1.00 → 0.92
    //   70–80 → linear 0.92 → 0.80
    //   < 70  → linear 0.80 → 0.50 at 0 ("no longer takes an active part")
    //
    // Determination softens the penalty below 70 — a tired but mentally tough
    // player still squeezes out more than a tired one without that grit.
    // Falls back to `stamina` (legacy) when `condition` isn't present.
    static fatigueMult(player) {
        const c = (typeof player.condition === 'number') ? player.condition
                : (typeof player.stamina   === 'number') ? player.stamina
                : 100;
        const det = (player.determination || 70) / 100;
        let mult;
        if (c >= 90)      mult = 1.00;
        else if (c >= 80) mult = 1.00 - (90 - c) * 0.008;        // 1.00 → 0.92
        else if (c >= 70) mult = 0.92 - (80 - c) * 0.012;        // 0.92 → 0.80
        else              mult = Math.max(0.50, 0.80 - (70 - c) * 0.00429);
        // Below 70, determination claws back up to ~5% of the deficit.
        if (c < 70) mult += (1 - mult) * det * 0.20;
        return mult;
    }

    // PES-style match-day morale multiplier. Applied on top of fatigue.
    // top ↑ +10 %, good ↗ +5 %, normal → 0 %, poor ↘ −5 %, terrible ↓ −12 %.
    static moraleMult(player) {
        return ({
            top:      1.10,
            good:     1.05,
            normal:   1.00,
            poor:     0.95,
            terrible: 0.88,
        })[player.morale] ?? 1.0;
    }

    // Position families — drives the "same family but not secondary" middle tier.
    static POSITION_FAMILY = {
        GK:  'gk',
        CB:  'centre-back',   CDM: 'centre-back',
        LB:  'fullback',      RB:  'fullback',
        LWB: 'fullback',      RWB: 'fullback',
        CM:  'central-mid',   CAM: 'central-mid',
        LM:  'wide',          RM:  'wide',
        LW:  'wide',          RW:  'wide',
        ST:  'striker',       CF:  'striker',
    };

    // Effective overall for the position the player is CURRENTLY deployed
    // in — the same role-fit calculation the squad-selection logic and the
    // match engine share. Team.formationRoleOverall already folds in the
    // out-of-position penalty (per-attribute), so callers must NOT apply a
    // separate position multiplier on top of this.
    static roleOverall(player) {
        if (player && typeof Team !== 'undefined' && Team.formationRoleOverall) {
            return Team.formationRoleOverall(player, player.position);
        }
        return (player && player.overall) || 50;
    }

    // Per-player condition multiplier — fatigue × morale. Out-of-position
    // is handled inside roleOverall, so it is deliberately NOT included.
    static perPlayerMult(player) {
        return ZoneStrength.fatigueMult(player) * ZoneStrength.moraleMult(player);
    }

    // Which band a position belongs to.
    static _bandOf(position) {
        if (ZoneStrength.ATTACK_POS.includes(position)) return 'attack';
        if (ZoneStrength.MID_POS.includes(position))    return 'midfield';
        return 'defense'; // DEFENSE_POS + GK
    }

    // Average a per-player instruction across the outfield players, as the
    // index into `scale` (so the result is a 0..scale.length-1 mean).
    // Returns null when no player carries a recognised value.
    static _squadAvg(teamObj, key, scale) {
        const out = (teamObj && teamObj.onField || [])
            .filter(p => p && p.position !== 'GK');
        let sum = 0, n = 0;
        out.forEach(p => {
            const i = scale.indexOf(p && p.instructions && p.instructions[key]);
            if (i >= 0) { sum += i; n++; }
        });
        return n ? sum / n : null;
    }

    // ─── CM 01/02 Team Instructions → per-band strength multipliers ──────────
    // The zone-strength bands fold in the team's tactical setup: an
    // attacking side carries more threat (and less cover), pressing /
    // hard tackling / man-marking firm up the midfield & defence, and
    // Men Behind Ball is an ultra-defensive shell. Per-player Mentality /
    // Closing Down / Tackling / Marking are read off the squad; Men
    // Behind Ball is a team-wide toggle on `tactics`.
    static tacticMult(teamObj, tactics) {
        const m = { attack: 1, midfield: 1, defense: 1 };
        if (!teamObj) return m;

        // Mentality — per-player blend (index 0..4 → -2..+2).
        const mi = ZoneStrength._squadAvg(teamObj, 'mentality',
            ['ultra-def', 'defensive', 'normal', 'attacking', 'gung-ho']);
        if (mi != null) {
            const v = mi - 2;
            m.attack   *= 1 + v * 0.13;
            m.midfield *= 1 + v * 0.11;
            m.defense  *= 1 - v * 0.13;
        }
        // Closing Down / Pressing (index 0..2 → -1..+1).
        const ci = ZoneStrength._squadAvg(teamObj, 'closingDown',
            ['low', 'normal', 'high']);
        if (ci != null) {
            const v = ci - 1;
            m.midfield *= 1 + v * 0.10;
            m.defense  *= 1 + v * 0.04;
        }
        // Tackling (index 0..2 → -1..+1).
        const ti = ZoneStrength._squadAvg(teamObj, 'tackling',
            ['easy', 'normal', 'hard']);
        if (ti != null) {
            const v = ti - 1;
            m.defense  *= 1 + v * 0.07;
            m.midfield *= 1 + v * 0.05;
        }
        // Marking — man-marking (index 1) tightens the rearguard.
        const ki = ZoneStrength._squadAvg(teamObj, 'marking', ['zonal', 'man']);
        if (ki != null) {
            m.defense  *= 1 + ki * 0.05;
            m.midfield *= 1 + ki * 0.03;
        }
        // Men Behind Ball — team-wide ultra-defensive shell.
        if (tactics && tactics.menBehindBall === 'yes') {
            m.attack   *= 0.70;
            m.midfield *= 0.84;
            m.defense  *= 1.30;
        }
        return m;
    }

    // ─── 3-band engine ratings ────────────────────────────────────────────────
    static bandRatings(teamObj, formation, tactics) {
        if (!teamObj || !teamObj.onField || teamObj.onField.length === 0) {
            return { attack: 50, midfield: 50, defense: 50 };
        }
        const bonus = ZoneStrength.formationBonus(formation);
        const tm = ZoneStrength.tacticMult(teamObj, tactics);
        let atkSum = 0, atkN = 0, midSum = 0, midN = 0, defSum = 0, defN = 0;

        teamObj.onField.forEach(p => {
            // Each player contributes their role-fit overall for the
            // position they are deployed in, scaled by match-day
            // condition. An out-of-position player is already discounted
            // inside roleOverall (Team.formationRoleOverall).
            const r = ZoneStrength.roleOverall(p) * ZoneStrength.perPlayerMult(p);
            if (ZoneStrength.ATTACK_POS.includes(p.position))       { atkSum += r; atkN++; }
            else if (ZoneStrength.MID_POS.includes(p.position))     { midSum += r; midN++; }
            else if (ZoneStrength.DEFENSE_POS.includes(p.position)) { defSum += r; defN++; }
            else if (p.position === 'GK')                           { defSum += r; defN++; }
        });

        return {
            attack:   (atkN > 0 ? atkSum / atkN : 50) * bonus.attack   * tm.attack,
            midfield: (midN > 0 ? midSum / midN : 50) * bonus.midfield * tm.midfield,
            defense:  (defN > 0 ? defSum / defN : 50) * bonus.defense  * tm.defense,
        };
    }

    // ─── 15-cell debug grid (5 bands × 3 lanes by default) ────────────────────
    //
    // Parameters:
    //   playerTeam, cpuTeam:  team objects with .onField
    //   playerTactics, cpuTactics: each side's Team Instructions (so the
    //                         grid reflects tactics, same as bandRatings)
    //   homeLookup(idx, isPlayerTeam) → { x, y } | undefined
    //                         (typically a thin wrapper around matchFlow._home.get(...))
    //   bands, lanes         → grid dimensions
    //   radius               → pitch-percent influence radius
    //   scale                → tuning constant so cell totals land in a readable range
    static gridStrengths({
        playerTeam, cpuTeam,
        playerTactics, cpuTactics,
        homeLookup,
        bands = 5, lanes = 3,
        radius = 38, scale = 0.6,
    } = {}) {
        const bandSize = 100 / bands;
        const laneSize = 100 / lanes;
        const cells = Array.from({ length: bands * lanes }, () => ({ player: 0, cpu: 0 }));

        const place = (key, teamObj, isPlayer, tactics) => {
            if (!teamObj?.onField) return;
            // Per-band tactic multipliers — each player's contribution is
            // scaled by the multiplier for the band his position sits in.
            const tm = ZoneStrength.tacticMult(teamObj, tactics);
            teamObj.onField.forEach((p, idx) => {
                const home = homeLookup(idx, isPlayer);
                if (!home) return;
                // Role-fit overall for the deployed position × condition,
                // × the Team-Instruction multiplier for the player's band.
                const bandMul = tm[ZoneStrength._bandOf(p && p.position)] || 1;
                const contribution =
                    ZoneStrength.roleOverall(p) * ZoneStrength.perPlayerMult(p)
                    * bandMul * scale;

                for (let l = 0; l < lanes; l++) {
                    const cy = (l + 0.5) * laneSize;
                    for (let b = 0; b < bands; b++) {
                        const cx = (b + 0.5) * bandSize;
                        const d  = Math.hypot(home.x - cx, home.y - cy);
                        if (d >= radius) continue;
                        const w = 1 - d / radius;       // linear falloff to 0 at the boundary
                        cells[l * bands + b][key] += contribution * w;
                    }
                }
            });
        };
        place('player', playerTeam, true,  playerTactics);
        place('cpu',    cpuTeam,    false, cpuTactics);

        return cells.map(c => ({
            player: c.player > 0.5 ? Math.round(c.player) : null,
            cpu:    c.cpu    > 0.5 ? Math.round(c.cpu)    : null,
        }));
    }
}
if (typeof module !== 'undefined' && module.exports) module.exports = ZoneStrength;   // headless (Node / worker) loads the same model
