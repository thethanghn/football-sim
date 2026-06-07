/**
 * IntlEngine — national team system.
 *
 * Holds everything that lives outside of club football: NT records, the
 * international match calendar, squad eligibility from the global player
 * pool, the (result-only) sim, and the Elo-style rating update.
 *
 * Mirrors LeagueGenerator's shape (static methods, no state). The bigger
 * pieces:
 *
 *   • createNationalTeams(rankings)  — build per-NT objects from
 *     fifa-rankings.json. Picks the top ~64 active nations across
 *     confederations and assigns an initial Elo rating.
 *
 *   • scheduleSeason(nts, seasonStartISO) — generate 4 international
 *     windows (March / June / Sept / Nov), each with 32 pairings.
 *     Mostly within confederation (qualifiers) with occasional
 *     cross-confederation friendlies.
 *
 *   • collectEligible(pool, ntName) — flatten league + worldClubs +
 *     freeAgents and return players whose `nationality` matches ntName.
 *     Ghost players are skipped (anonymous).
 *
 *   • simulateMatch(nts, homeCode, awayCode, pool, kind) — pick squads,
 *     compute strengths, Poisson-sample a score, attribute goals,
 *     update NT records + Elo + caps/goals on the players.
 *
 *   • simulateDueFixtures(currentISO, ...) — driver invoked from
 *     football-sim.js after a date jump. Plays every unplayed match
 *     with date ≤ currentISO.
 */
(function () {
    'use strict';

    // ─── Tuning ─────────────────────────────────────────────────────────
    // Every nation in fifa-rankings.json is initialised as an NT, regardless
    // of whether it has any eligible players in the world pool. Smaller
    // nations end up with empty squads — the sim still plays their matches,
    // outcomes driven by NT rating alone (similar to CM 03/04 "regen-only"
    // sides whose first XI is fully procedural until real players appear).
    const SQUAD_SIZE        = 23;      // CM-style call-up
    const STARTING_XI       = 11;
    const RECENT_RESULTS    = 12;      // ring buffer per NT
    // Elo K-factor by competition importance.
    const K_FRIENDLY        = 8;
    const K_QUALIFIER       = 20;
    const K_FINAL           = 40;

    // International windows in a season (4 per year). Each entry: month
    // (1-12) + day-of-month + kind. Sep / Mar carry qualifiers in our
    // simplified calendar; Jun / Nov carry friendlies.
    const WINDOWS = [
        { month: 9,  day: 6,  kind: 'qualifier' },
        { month: 11, day: 14, kind: 'friendly' },
        { month: 3,  day: 25, kind: 'qualifier' },
        { month: 6,  day: 5,  kind: 'friendly' },
    ];

    // ─── Helpers ────────────────────────────────────────────────────────
    function poisson(lambda) {
        const L = Math.exp(-lambda);
        let k = 0, p = 1;
        do { k++; p *= Math.random(); } while (p > L);
        return k - 1;
    }

    function isoFromYMD(y, m, d) {
        return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
    }

    function shuffle(arr) {
        const a = arr.slice();
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
    }

    // ─── Engine ─────────────────────────────────────────────────────────
    class IntlEngine {

        // Translate a FIFA rank to an Elo-ish starting rating. The
        // top-of-list lands at 1900, mid-table around 1500, the tail near
        // 1100. Used once at onboarding; thereafter the rating mutates
        // via match results.
        static rankToRating(rank) {
            if (rank == null) return 1300;
            if (rank <= 5)   return 1900;
            if (rank <= 15)  return 1780;
            if (rank <= 30)  return 1660;
            if (rank <= 50)  return 1540;
            if (rank <= 80)  return 1420;
            if (rank <= 120) return 1300;
            if (rank <= 160) return 1180;
            return 1080;
        }

        // Upgrade an existing NT list to include every nation in
        // fifa-rankings.json. Preserves rating + W/D/L + recentResults for
        // codes that are already present (mid-career upgrade path); adds
        // fresh records for nations that were missing.
        static ensureAllNations(existing, rankings) {
            const fresh = this.createNationalTeams(rankings);
            if (!Array.isArray(existing) || !existing.length) return fresh;
            const byCode = new Map(existing.map(n => [n.code, n]));
            return fresh.map(f => {
                const ex = byCode.get(f.code);
                if (!ex) return f;
                // Refresh static metadata (flag, confederation) in case the
                // data file moved on, but keep the dynamic stats.
                return {
                    ...ex,
                    name:          ex.name || f.name,
                    flag:          f.flag || ex.flag,
                    confederation: f.confederation || ex.confederation,
                    rankInit:      ex.rankInit ?? f.rankInit,
                };
            });
        }

        // Build NT records for every nation in fifa-rankings.json. Each gets:
        //   { code, name, flag, confederation, rating, rankInit,
        //     played, won, drawn, lost, gf, ga, recentResults: [] }
        // Sorted by averageRank ascending so the strongest nations appear
        // first in the Search → Nations list before the user re-sorts.
        static createNationalTeams(rankings) {
            const countries = rankings?.countries || [];
            return countries
                .slice()
                .sort((a, b) => (a.averageRank || 999) - (b.averageRank || 999))
                .map(c => ({
                    code:          c.code,
                    name:          c.country,
                    flag:          c.flag,
                    confederation: c.confederation,
                    rating:        this.rankToRating(c.averageRank),
                    rankInit:      c.averageRank,
                    played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0,
                    recentResults: [],
                }));
        }

        // Build a season's worth of NT windows starting from seasonStartISO.
        // For each of the four canonical windows we find the next
        // occurrence ≥ seasonStartISO and stamp a date on it. Then within
        // each window we pair the active NTs:
        //   • qualifier windows: pair within confederation
        //   • friendly windows: pair globally (mix confederations)
        static scheduleSeason(nts, seasonStartISO) {
            if (!Array.isArray(nts) || !nts.length) return [];
            const start = seasonStartISO ? new Date(seasonStartISO + 'T00:00:00Z') : new Date();
            const startY = start.getUTCFullYear();

            const fixtures = [];
            WINDOWS.forEach(w => {
                // Find the next time this window occurs ≥ season start.
                let y = startY;
                let dateISO = isoFromYMD(y, w.month, w.day);
                if (new Date(dateISO + 'T00:00:00Z') < start) {
                    y = startY + 1;
                    dateISO = isoFromYMD(y, w.month, w.day);
                }

                let pairs = [];
                if (w.kind === 'qualifier') {
                    // Group by confederation, pair within group. Any odd
                    // tail in a confederation skips this window.
                    const groups = new Map();
                    nts.forEach(n => {
                        const k = n.confederation || 'OTHER';
                        if (!groups.has(k)) groups.set(k, []);
                        groups.get(k).push(n);
                    });
                    groups.forEach(arr => {
                        const shuf = shuffle(arr);
                        for (let i = 0; i + 1 < shuf.length; i += 2) {
                            pairs.push({ home: shuf[i].code, away: shuf[i + 1].code });
                        }
                    });
                } else {
                    // Friendly — global mixed pairings.
                    const shuf = shuffle(nts);
                    for (let i = 0; i + 1 < shuf.length; i += 2) {
                        pairs.push({ home: shuf[i].code, away: shuf[i + 1].code });
                    }
                }

                fixtures.push({
                    date:    dateISO,
                    kind:    w.kind,
                    matches: pairs.map(p => ({
                        home:   p.home,
                        away:   p.away,
                        kind:   w.kind,
                        date:   dateISO,
                        played: false,
                        hs:     null,
                        as:     null,
                        scorers: [],
                    })),
                });
            });

            // Sort windows chronologically so simulateDueFixtures sees
            // them in order.
            fixtures.sort((a, b) => a.date.localeCompare(b.date));
            return fixtures;
        }

        // Flatten the world's player pool. Caller passes pre-loaded arrays
        // so we don't re-hit storage on every call. Skips ghosts (they have
        // no nationality + are non-interactable).
        static flattenPool(opts = {}) {
            const out = [];
            (opts.league || []).forEach(c => (c.players || []).forEach(p => {
                if (!p || p.isGhost) return;
                out.push({ player: p, holder: c, holderKind: 'league' });
            }));
            (opts.worldClubs || []).forEach(c => (c.players || []).forEach(p => {
                if (!p || p.isGhost) return;
                out.push({ player: p, holder: c, holderKind: 'world' });
            }));
            (opts.freeAgents || []).forEach(p => {
                if (!p || p.isGhost) return;
                out.push({ player: p, holder: null, holderKind: 'free' });
            });
            return out;
        }

        // All players with nationality === ntName, sorted by `overall` desc.
        // Returns the wrappers from flattenPool so callers can persist back
        // to the right holder (league club / world club / free agents).
        static collectEligible(pool, ntName) {
            if (!Array.isArray(pool) || !ntName) return [];
            return pool
                .filter(w => w.player.nationality === ntName)
                .sort((a, b) => (b.player.overall || 0) - (a.player.overall || 0));
        }

        // Squad of size N — position-aware. CM 03/04 squad balance: enough
        // depth in every line to field any of the supported formations
        // (442, 433, 451, 532, 541, 352, 343) without dragging an outfield
        // player into goal.
        //
        // Pass 1 fills each position group up to its quota, picking the
        // highest-overall eligible player at each step. Pass 2 fills any
        // remaining slots with the best leftover regardless of group, so
        // a nation with surplus midfielders still uses all 23 slots.
        //
        // Returned squad is sorted GK → DEF → MID → FWD with each group
        // by overall desc, so the call-up number assigned downstream
        // (idx + 1) becomes a sensible shirt-number ordering (1 = #1 GK,
        // 2-9 typically defenders, etc.).
        static pickSquad(pool, ntName, size = SQUAD_SIZE, style = 'meritocrat') {
            const eligible = this.collectEligible(pool, ntName);
            if (!eligible.length) return [];

            // Manager-style selection: re-rank the eligible pool by a
            // style-adjusted score before the quota fill below.
            //   • meritocrat — pure ability (the default)
            //   • loyalist   — values capped, experienced regulars
            //   • youthful   — favours emerging young players
            const selScore = (w) => {
                const p = w.player;
                const ovr = p.overall || 0;
                if (style === 'loyalist')
                    return ovr + Math.min(8, (p.caps || 0) * 0.15);
                if (style === 'youthful') {
                    const a = p.age || 25;
                    return ovr + (a <= 23 ? 6 : a >= 30 ? -5 : 0);
                }
                return ovr;
            };
            const ranked = eligible.slice().sort((a, b) => selScore(b) - selScore(a));

            const groupOf = (pos) => {
                if (pos === 'GK') return 'gk';
                if (['CB','LB','RB','LWB','RWB'].includes(pos)) return 'def';
                if (['CDM','CM','CAM','LM','RM'].includes(pos)) return 'mid';
                return 'fwd';                   // LW, RW, ST, CF
            };

            // Quotas for a 23-man squad. Tuned so every supported formation
            // is coverable:
            //   • 3 GK   — starter + 2 backups (CM 03/04 standard)
            //   • 8 DEF  — 5-back formations (532/541) need 5 starters + 3 cover
            //   • 7 MID  — 5-mid formations (451/541/352) need 5 starters + 2 cover
            //   • 5 FWD  — 3-forward formations (343/433) need 3 starters + 2 cover
            // Scaled proportionally if the requested squad size differs.
            const baseQuotas = { gk: 3, def: 8, mid: 7, fwd: 5 };
            const baseTotal  = 23;
            const quotas = {};
            for (const k of Object.keys(baseQuotas)) {
                quotas[k] = Math.max(1, Math.round(baseQuotas[k] * size / baseTotal));
            }

            // Hard ceiling per group. GKs cap at 3 even if a 4th-best GK
            // outranks the best leftover defender — a real squad would
            // never take 6 keepers just because the player pool is GK-heavy.
            const HARD_MAX = { gk: 3 };

            const picked = [];
            const counts = { gk: 0, def: 0, mid: 0, fwd: 0 };
            const used   = new Set();

            // Pass 1 — fill quotas in manager-ranked order.
            for (const w of ranked) {
                if (picked.length >= size) break;
                const g = groupOf(w.player.position);
                if (counts[g] < quotas[g]) {
                    picked.push(w);
                    used.add(w);
                    counts[g]++;
                }
            }

            // Pass 2 — open seats, fill with the best remaining. Respects
            // any HARD_MAX so a GK-rich pool can't keep adding keepers.
            for (const w of ranked) {
                if (picked.length >= size) break;
                if (used.has(w)) continue;
                const g = groupOf(w.player.position);
                if (HARD_MAX[g] != null && counts[g] >= HARD_MAX[g]) continue;
                picked.push(w);
                used.add(w);
                counts[g]++;
            }

            // Sort GK → DEF → MID → FWD, by overall desc within each line.
            const ORDER = { gk: 0, def: 1, mid: 2, fwd: 3 };
            picked.sort((a, b) => {
                const ga = ORDER[groupOf(a.player.position)];
                const gb = ORDER[groupOf(b.player.position)];
                if (ga !== gb) return ga - gb;
                return (b.player.overall || 0) - (a.player.overall || 0);
            });
            return picked;
        }

        // Pick a sensible starting XI out of a position-sorted squad:
        // 1 GK + 10 highest-overall outfielders. Falls back to outfield-only
        // when no GK is eligible (small-nation edge case). Used for the
        // strength calculation, cap attribution and scorer-pick weighting
        // so the XI reflects actual line-ups rather than the squad's
        // position-sorted display order (which puts all GKs first).
        static pickStartingXI(squad) {
            if (!Array.isArray(squad) || !squad.length) return [];
            const gk = squad.find(w => w.player.position === 'GK');
            const outfield = squad.filter(w => w.player.position !== 'GK')
                .slice()
                .sort((a, b) => (b.player.overall || 0) - (a.player.overall || 0));
            if (gk) return [gk, ...outfield.slice(0, STARTING_XI - 1)];
            return outfield.slice(0, STARTING_XI);
        }

        // Aggregate squad strength used by the score sim. We average the
        // starting XI's overall and add the NT rating's contribution.
        // Without a pool, rating alone drives the result — keeps small-
        // nation matches sensible even before world clubs load.
        static computeStrength(nt, squad) {
            const xi = this.pickStartingXI(squad);
            const startersOverall = xi.map(w => w.player.overall || 60);
            const avg = startersOverall.length
                ? startersOverall.reduce((s, x) => s + x, 0) / startersOverall.length
                : 60;
            // 50% from squad quality, 50% from NT rating (Elo / 25).
            return 0.5 * avg + 0.5 * (nt.rating / 25);
        }

        // Pick a scorer index biased toward forwards / attacking mids.
        // Operates on the squad wrappers from collectEligible.
        static _pickScorer(squad) {
            if (!squad.length) return -1;
            const bias = { ST: 6, CF: 6, LW: 4, RW: 4, CAM: 4, LM: 2, RM: 2, CM: 2,
                           CDM: 1, CB: 1, LB: 1, RB: 1, LWB: 1, RWB: 1, GK: 0 };
            const weights = squad.map(w => bias[w.player.position] ?? 1);
            const total = weights.reduce((s, x) => s + x, 0);
            if (total <= 0) return Math.floor(Math.random() * squad.length);
            let r = Math.random() * total;
            for (let i = 0; i < weights.length; i++) {
                r -= weights[i];
                if (r <= 0) return i;
            }
            return squad.length - 1;
        }

        // Run a single match. Mutates:
        //   • nts[home/away]  — played/won/drawn/lost/gf/ga, rating, recent
        //   • picked players — caps++, internationalGoals++ for scorers
        //   • match record   — hs, as, played, scorers
        // pool is the wrapper array from flattenPool(). Returns the match.
        static simulateMatch(ntsByCode, match, pool) {
            const home = ntsByCode.get(match.home);
            const away = ntsByCode.get(match.away);
            if (!home || !away) return match;

            const homeSquad = this.pickSquad(
                pool, home.name, SQUAD_SIZE, home.manager && home.manager.style,
            );
            const awaySquad = this.pickSquad(
                pool, away.name, SQUAD_SIZE, away.manager && away.manager.style,
            );

            const homeStr = this.computeStrength(home, homeSquad);
            const awayStr = this.computeStrength(away, awaySquad);

            // Lambda for Poisson — diff between strengths, with a home
            // boost. Range typically yields ~1.0-3.5 expected goals.
            const base       = 1.30;
            const homeBoost  = 0.30;
            const diff       = (homeStr - awayStr) / 25;       // ±0.5..1.5 typical
            const homeExp    = Math.max(0.20, base + homeBoost + diff);
            const awayExp    = Math.max(0.20, base - diff);
            const hs = poisson(homeExp);
            const as = poisson(awayExp);

            // Attribute caps to the called-up XI (caps += 1 for any starter)
            // and goals to the picked scorers. Subs aren't simulated.
            const award = (squad, goals, ntName) => {
                const xi = this.pickStartingXI(squad);
                xi.forEach(w => {
                    w.player.caps = (w.player.caps || 0) + 1;
                });
                const scorers = [];
                for (let i = 0; i < goals; i++) {
                    const idx = this._pickScorer(xi);
                    if (idx < 0) continue;
                    const p = xi[idx].player;
                    p.internationalGoals = (p.internationalGoals || 0) + 1;
                    scorers.push({ nation: ntName, name: p.name, flag: p.flag || null });
                }
                return scorers;
            };
            const homeScorers = award(homeSquad, hs, home.code);
            const awayScorers = award(awaySquad, as, away.code);

            match.hs      = hs;
            match.as      = as;
            match.played  = true;
            match.scorers = [...homeScorers, ...awayScorers];

            // Standings + rating updates.
            home.played++; away.played++;
            home.gf += hs; home.ga += as;
            away.gf += as; away.ga += hs;
            if      (hs > as) { home.won++;  away.lost++; }
            else if (hs < as) { away.won++;  home.lost++; }
            else              { home.drawn++; away.drawn++; }

            // Elo update — Q-vs-Q expectation, K by kind.
            const K = (match.kind === 'qualifier') ? K_QUALIFIER
                    : (match.kind === 'final')     ? K_FINAL
                    :                                 K_FRIENDLY;
            const expHome = 1 / (1 + Math.pow(10, (away.rating - home.rating) / 400));
            const actHome = hs > as ? 1 : hs < as ? 0 : 0.5;
            const delta   = Math.round(K * (actHome - expHome));
            home.rating += delta;
            away.rating -= delta;

            // Recent-results buffers (ring of RECENT_RESULTS each).
            const push = (nt, opp, gfor, gagainst) => {
                nt.recentResults = nt.recentResults || [];
                nt.recentResults.unshift({
                    date:     match.date,
                    kind:     match.kind,
                    opp:      opp.code,
                    oppName:  opp.name,
                    oppFlag:  opp.flag,
                    gfor, gagainst,
                });
                nt.recentResults = nt.recentResults.slice(0, RECENT_RESULTS);
            };
            push(home, away, hs, as);
            push(away, home, as, hs);

            return match;
        }

        // Play every unplayed match in `windows` whose date ≤ currentISO.
        // Returns a summary { played, byNation: Map<code,count> } useful
        // for surfacing "X international matches were played while you
        // were away" in news / bulletins.
        static simulateDueFixtures(windows, ntsByCode, pool, currentISO) {
            const summary = { played: 0, byNation: new Map() };
            if (!Array.isArray(windows)) return summary;
            for (const win of windows) {
                if (!win?.matches) continue;
                if (win.date > currentISO) break;       // sorted ascending
                for (const m of win.matches) {
                    if (m.played) continue;
                    this.simulateMatch(ntsByCode, m, pool);
                    summary.played++;
                    const inc = (code) => summary.byNation.set(code, (summary.byNation.get(code) || 0) + 1);
                    inc(m.home); inc(m.away);
                }
            }
            return summary;
        }
    }

    // Export
    if (typeof window !== 'undefined') window.IntlEngine = IntlEngine;
    if (typeof module !== 'undefined' && module.exports) module.exports = IntlEngine;
})();
