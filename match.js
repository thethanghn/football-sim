/**
 * Match — typed container for a single played match.
 *
 * Holds score, team stats (symmetric "home" / "away" naming —
 * no more "player" / "cpu" asymmetry), per-player stats (Map by
 * player id), and the discrete event lists (goals, cards, subs,
 * full event log).
 *
 * Populated via `Match.fromSimulator(sim, opts)` at match end —
 * works for both the Live and NonLive engines because they both
 * store stats on the same simulator fields.
 *
 * `match.diff(other)` performs a full team-stats diff. Per-player
 * stats are excluded from `diff` by design (too noisy at high-
 * level); inspect them directly via `match.playerStats`.
 */
class Match {
    constructor({ home, away, homeFormation = '442', awayFormation = '442' } = {}) {
        this.home = home || null;
        this.away = away || null;
        this.homeFormation = homeFormation;
        this.awayFormation = awayFormation;

        // Score
        this.homeScore = 0;
        this.awayScore = 0;

        // Team-level stats, symmetric naming.
        this.teamStats = {
            home: Match.emptyTeamStats(),
            away: Match.emptyTeamStats(),
        };

        // Per-player stats, keyed by player.id. Each entry carries
        // `{ ...originalStats, team: 'home'|'away', name, position }`
        // so consumers can render per-player tables without joining.
        this.playerStats = new Map();

        // Discrete event lists.
        this.goals = [];            // { minute, scorer, assister, team, kind }
        this.cards = [];            // { minute, player, type, team }
        this.substitutions = [];    // { minute, playerOff, playerOn, team }
        this.events = [];           // full event log (the addEvent stream)

        // Metadata.
        this.engine = null;         // 'Live' | 'NonLive'
        this.duration = 60;
        this.startedAt = null;
        this.completedAt = null;
    }

    static emptyTeamStats() {
        return {
            shots: 0,
            shotsOnTarget: 0,
            passes: 0,
            passesCompleted: 0,
            tackles: 0,
            corners: 0,
            fouls: 0,
            offsides: 0,
            freeKicks: 0,
            possession: 50,
            // Carrier-pursuit outcomes — summed from per-player stats
            // at extract time (see fromSimulator below).
            interceptions: 0,
            dispossessed: 0,
        };
    }

    /**
     * Build a Match from a finished FootballSimulator. Works for
     * both Live (post-endMatch) and NonLive (post-runMatchNonLive)
     * because the two engines accumulate into the same simulator
     * fields.
     */
    static fromSimulator(simulator, opts = {}) {
        if (!simulator) throw new Error('Match.fromSimulator requires a simulator');
        const m = new Match({
            home: simulator.playerTeam,
            away: simulator.cpuTeam,
            homeFormation: simulator.playerFormation,
            awayFormation: simulator.cpuFormation,
        });

        m.homeScore = simulator.playerScore || 0;
        m.awayScore = simulator.cpuScore || 0;
        m.engine = opts.engine || (simulator._nonLive ? 'NonLive' : 'Live');
        m.duration = opts.duration || 60;
        m.startedAt = opts.startedAt || simulator._matchStartedAt || null;
        m.completedAt = Date.now();

        // Team stats — translate the simulator's player/cpu prefix
        // to symmetric home/away. Every field defaults to 0 so a
        // sparsely-populated stats object (e.g. legacy stub) maps
        // cleanly.
        const s = simulator.stats || {};
        // Sum per-player carrier-pursuit counters into team totals.
        const sumStat = (team, key) => {
            let n = 0;
            for (const p of (team?.players || [])) {
                n += p?.stats?.[key] || 0;
            }
            return n;
        };

        m.teamStats.home = {
            shots:           s.playerShots          || 0,
            shotsOnTarget:   s.playerShotsOnTarget  || 0,
            passes:          s.playerPasses         || 0,
            passesCompleted: s.playerPassesCompleted|| 0,
            tackles:         s.playerTackles        || 0,
            corners:         s.playerCorners        || 0,
            fouls:           s.playerFouls          || 0,
            offsides:        s.playerOffsides       || 0,
            freeKicks:       s.playerFreeKicks      || 0,
            possession:      s.playerPossession     || 50,
            interceptions:   sumStat(simulator.playerTeam, 'interceptions'),
            dispossessed:    sumStat(simulator.playerTeam, 'dispossessed'),
        };
        m.teamStats.away = {
            shots:           s.cpuShots          || 0,
            shotsOnTarget:   s.cpuShotsOnTarget  || 0,
            passes:          s.cpuPasses         || 0,
            passesCompleted: s.cpuPassesCompleted|| 0,
            tackles:         s.cpuTackles        || 0,
            corners:         s.cpuCorners        || 0,
            fouls:           s.cpuFouls          || 0,
            offsides:        s.cpuOffsides       || 0,
            freeKicks:       s.cpuFreeKicks      || 0,
            possession:      s.cpuPossession     || 50,
            interceptions:   sumStat(simulator.cpuTeam, 'interceptions'),
            dispossessed:    sumStat(simulator.cpuTeam, 'dispossessed'),
        };

        // Per-player stats — shallow-clone the live `p.stats` so the
        // Match's snapshot is independent of subsequent mutation.
        const ingest = (team, side) => {
            for (const p of (team?.players || [])) {
                if (!p?.stats) continue;
                m.playerStats.set(p.id, {
                    ...p.stats,
                    team: side,
                    name: p.name,
                    position: p.position,
                });
            }
        };
        ingest(simulator.playerTeam, 'home');
        ingest(simulator.cpuTeam,    'away');

        // Discrete event lists (shallow-clone so later mutation on
        // the simulator doesn't bleed back into the captured Match).
        m.goals         = (simulator.goals         || []).slice();
        m.substitutions = (simulator.substitutions || []).slice();
        m.cards = [
            ...((simulator.cardData?.player || []).map(c => ({ ...c, team: 'home' }))),
            ...((simulator.cardData?.cpu    || []).map(c => ({ ...c, team: 'away' }))),
        ];
        m.events = (simulator.eventLog || []).slice();

        return m;
    }

    winner() {
        return this.homeScore > this.awayScore ? 'H'
             : this.homeScore < this.awayScore ? 'A'
             : 'D';
    }

    totalGoals() {
        return this.homeScore + this.awayScore;
    }

    summary() {
        const h = this.home?.clubName || 'Home';
        const a = this.away?.clubName || 'Away';
        return `${h} ${this.homeScore}-${this.awayScore} ${a} ` +
               `[${this.teamStats.home.shots}:${this.teamStats.away.shots} shots, ` +
               `${this.events.length} events, ${this.engine || 'unknown'}]`;
    }

    /**
     * Full team-stats diff against another Match. Returns a
     * structured object describing the score delta, winner-agreement,
     * per-side team-stat deltas (every field in `teamStats`), and
     * meta counts (events, goals, cards, subs).
     *
     * Per-player stats are EXCLUDED by design — too noisy for a
     * high-level comparison. Inspect them directly via
     * `match.playerStats` and `other.playerStats` if needed.
     */
    diff(other) {
        if (!(other instanceof Match)) {
            throw new Error('Match.diff requires another Match instance');
        }
        const delta = (a, b) => b - a;
        const teamStatDeltas = { home: {}, away: {} };
        for (const side of ['home', 'away']) {
            const a = this.teamStats[side]  || {};
            const b = other.teamStats[side] || {};
            const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
            for (const k of keys) {
                teamStatDeltas[side][k] = delta(a[k] || 0, b[k] || 0);
            }
        }
        return {
            engineA: this.engine,
            engineB: other.engine,
            winnerAgree: this.winner() === other.winner(),
            winnerA: this.winner(),
            winnerB: other.winner(),
            exactScoreMatch:
                this.homeScore === other.homeScore &&
                this.awayScore === other.awayScore,
            scoreDelta: {
                home:  delta(this.homeScore, other.homeScore),
                away:  delta(this.awayScore, other.awayScore),
                total: delta(this.totalGoals(), other.totalGoals()),
            },
            teamStatDeltas,
            countDeltas: {
                events: delta(this.events.length,        other.events.length),
                goals:  delta(this.goals.length,         other.goals.length),
                cards:  delta(this.cards.length,         other.cards.length),
                subs:   delta(this.substitutions.length, other.substitutions.length),
            },
        };
    }
}

if (typeof window !== 'undefined') {
    window.Match = Match;
}
