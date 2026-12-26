/**
 * GameStorage — thin, versioned wrapper around localStorage for the football
 * simulator. Persists:
 *   - Settings  (mute, volume, match speed)
 *   - Player team (squad + crest seed + tactics + formation)
 *   - Match history (last 50 matches: score, opponent, scorers)
 *
 * Keys are namespaced `fsim:1:*` so a future schema bump (v2) can coexist with
 * old data instead of corrupting it. All reads/writes go through JSON; failures
 * (localStorage disabled, quota, parse error) degrade silently to in-memory.
 *
 * CPU team is intentionally NOT persisted — every match generates a fresh
 * opponent. The history log records who the player faced.
 */
class GameStorage {

    // ─── Schema version ──────────────────────────────────────────────
    // Bump when on-disk shape changes incompatibly with previous saves.
    //   v1 → integer player ids that could collide across legacy
    //        rosters / world-club seeds / FA pool, causing the
    //        "Pich Vannak signs for 3 clubs" + "Hồng Anh Thanh not in
    //        free-agent pool" class of bugs.
    //   v2 → player.id is now an 8-character base36 random string
    //        (see Team.newPlayerId) so collisions are mathematically
    //        impossible across the entire app. v1 data is abandoned.
    static KEY_PREFIX = 'fsim:2:';
    static LEGACY_PREFIXES = ['fsim:1:'];

    // Best-effort sweep of legacy schema keys to free localStorage.
    // Called once on boot. Safe to call repeatedly.
    static pruneLegacy() {
        if (!this.available) return 0;
        let removed = 0;
        try {
            // Snapshot keys first — removeItem during iteration is unsafe.
            const keys = [];
            for (let i = 0; i < window.localStorage.length; i++) {
                const k = window.localStorage.key(i);
                if (k && this.LEGACY_PREFIXES.some((p) => k.indexOf(p) === 0)) {
                    keys.push(k);
                }
            }
            for (const k of keys) {
                try { window.localStorage.removeItem(k); removed++; } catch (e) {}
            }
            if (removed) {
                console.log(`GameStorage: pruned ${removed} legacy v1 key(s)`);
            }
        } catch (e) {}
        return removed;
    }

    // Domain keys (joined with the prefix on read/write)
    static KEYS = {
        settings:    'settings',
        manager:     'manager',       // { name, nation, city, clubName, createdAt }
        league:      'league',        // the generated 10-club league + standings
        fixtures:    'fixtures',      // round-robin schedule for the season
        currentDate: 'currentDate',   // in-game calendar (YYYY-MM-DD)
        freeAgents:  'freeAgents',    // unemployed players pool (signable any time)
        pendingOffers: 'pendingOffers',// contract offers awaiting a response (1-14 day delay)
        scheduledTransfers: 'scheduledTransfers', // agreed deals completing in a future window
        worldClubs:  'worldClubs',    // famous clubs outside the user's league
        nationalTeams: 'nationalTeams', // per-nation NT records (rating, W/D/L, recentResults)
        intlFixtures:  'intlFixtures',  // international match calendar (4 windows/year)
        competitions:  'competitions',  // international tournaments (World Cup / continental / AFF)
        playerTeam:  'playerTeam',
        tactics:     'tactics',
        history:     'history',
        eventQueue:  'eventQueue',
        eventCycle:  'eventCycle',
        hallOfFame:  'hallOfFame',
        favouritePlayers: 'favouritePlayers',
        competitionHistory: 'competitionHistory',
        seasonState: 'seasonState',
        lastTrainingReportMonth: 'lastTrainingReportMonth',
        staff:       'staff',         // { roster, market, reports } — backroom team
        matchInProgress: 'matchInProgress', // { round, date, home, away, startedAt } — set on startMatch, cleared on endMatch; presence on boot means the user reloaded mid-match and the fixture should be auto-resolved.
    };

    // ─── Availability check (cached) ────────────────────────────────────
    static _avail = undefined;
    static get available() {
        if (this._avail !== undefined) return this._avail;
        try {
            const t = '__fsim_storage_test__';
            window.localStorage.setItem(t, t);
            window.localStorage.removeItem(t);
            this._avail = true;
        } catch (e) {
            console.warn('GameStorage: localStorage unavailable —', e?.message);
            this._avail = false;
        }
        return this._avail;
    }

    // ─── Low-level get / set ────────────────────────────────────────────
    static _read(key) {
        if (!this.available) return null;
        try {
            const raw = window.localStorage.getItem(this.KEY_PREFIX + key);
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            console.warn(`GameStorage._read(${key}) failed:`, e?.message);
            return null;
        }
    }

    // Drop the (large, fully regenerable) avatar settings object from
    // player records on write — players carry only `avatarJersey`, and
    // the avatar is rebuilt on demand by Team.playerAvatar. The guard
    // (`this` is the parent object) keeps manager avatars and any other
    // record's `avatar` field untouched — only player records are slim.
    static _stripAvatarReplacer(key, value) {
        if (
            key === "avatar" &&
            this &&
            typeof this.position === "string" &&
            this.id != null
        ) {
            return undefined;
        }
        return value;
    }

    static _write(key, data) {
        if (!this.available) return false;
        try {
            window.localStorage.setItem(
                this.KEY_PREFIX + key,
                JSON.stringify(data, GameStorage._stripAvatarReplacer),
            );
            // Mirror to the cloud world (debounced). No-op when logged out /
            // sync not loaded, so offline behaviour is unchanged.
            if (typeof window !== 'undefined' && window.SupabaseSync) window.SupabaseSync.markDirty(key);
            return true;
        } catch (e) {
            console.warn(`GameStorage._write(${key}) failed:`, e?.message);
            return false;
        }
    }

    static _remove(key) {
        if (!this.available) return;
        try { window.localStorage.removeItem(this.KEY_PREFIX + key); } catch (e) {}
        // Propagate the deletion to the cloud world (tombstone → row delete).
        if (typeof window !== 'undefined' && window.SupabaseSync) window.SupabaseSync.markDirty(key);
    }

    // ─── Settings (mute / volume / matchSpeed) ──────────────────────────
    static loadSettings() {
        return this._read(this.KEYS.settings) || { muted: false, volume: 0.55, speed: 'fast' };
    }
    static saveSettings(s) {
        // Coerce shape so partial updates don't corrupt other fields
        const cur = this.loadSettings();
        const next = { ...cur, ...s };
        return this._write(this.KEYS.settings, next);
    }

    // ─── Manager profile ────────────────────────────────────────────────
    // The "user" identity for the career. All saved data (team / tactics /
    // history) is conceptually owned by this manager — wiping the manager
    // via resetCareer() therefore wipes everything career-related.
    static loadManager() {
        return this._read(this.KEYS.manager);   // { name, createdAt } | null
    }
    static saveManager(profile) {
        return this._write(this.KEYS.manager, profile);
    }

    // ─── League (10-club table generated at onboarding) ─────────────────
    // Load runs Team._migratePlayer over every CPU roster so older saves get
    // the new fitness fields (condition / naturalFitness) back-filled the
    // first time they're read.
    static loadLeague() {
        const league = this._read(this.KEYS.league);
        // Migrate legacy player rosters + back-fill missing away-kit colours.
        // Team is a global class (loaded after storage.js); guard so this
        // helper still works if loaded standalone.
        const T = (typeof Team !== 'undefined') ? Team
                : (typeof window !== 'undefined' && window.Team) ? window.Team : null;
        if (Array.isArray(league) && T) {
            league.forEach(c => {
                if (T._migratePlayer && Array.isArray(c.players)) {
                    c.players = c.players.map(T._migratePlayer);
                }
                if (T.computeAwayColor) {
                    if (!c.homeColor) c.homeColor = c.jerseyColor;
                    if (!c.awayColor) c.awayColor = T.computeAwayColor(c.jerseyColor);
                }
            });
        }
        return league;
    }
    static saveLeague(clubs) { return this._write(this.KEYS.league, clubs); }

    // ─── Fixtures (round-robin schedule for the league) ─────────────────
    // Load auto-heals old single-leg saves by appending the mirror second leg
    // (older versions of LeagueGenerator only produced n-1 rounds). Writes the
    // upgraded list back so subsequent loads short-circuit.
    static loadFixtures() {
        const rounds = this._read(this.KEYS.fixtures);
        if (!rounds || !rounds.length || typeof window === 'undefined' || !window.LeagueGenerator) {
            return rounds;
        }
        const league = this.loadLeague();
        const fixed  = window.LeagueGenerator.backfillSecondLegIfMissing(rounds, league);
        if (fixed !== rounds) {
            this._write(this.KEYS.fixtures, fixed);
            console.log(`Fixtures upgraded: ${rounds.length} → ${fixed.length} rounds (second leg backfilled)`);
        }
        return fixed;
    }
    static saveFixtures(rounds) { return this._write(this.KEYS.fixtures, rounds); }

    // ─── Mid-match snapshot ────────────────────────────────────────────
    // Tracks the fact that the user is currently in a live match. Written
    // by FootballSimulator.startMatch with enough fixture identity to find
    // the row again on the next boot; cleared by endMatch. If present at
    // boot it means the user reloaded mid-match — bootstrap auto-resolves
    // the fixture (LeagueGenerator.simulateMatch) so they can't replay it.
    static saveMatchInProgress(snapshot) { return this._write(this.KEYS.matchInProgress, snapshot); }
    static loadMatchInProgress() { return this._read(this.KEYS.matchInProgress); }
    static clearMatchInProgress() {
        if (!this.available) return false;
        try { window.localStorage.removeItem(this.KEY_PREFIX + this.KEYS.matchInProgress); return true; }
        catch (e) { return false; }
    }

    // ─── In-game calendar ──────────────────────────────────────────────
    // YYYY-MM-DD. The match flow advances this whenever a fixture is played.
    static loadCurrentDate() { return this._read(this.KEYS.currentDate); }
    static saveCurrentDate(iso) { return this._write(this.KEYS.currentDate, iso); }

    // ─── Free-agents pool (unemployed players) ─────────────────────────
    // Generated once at onboarding, refilled at end-of-season. Array of
    // plain player objects (same shape as Team.createPlayer output), with
    // no `clubName` because they aren't on any roster.
    static loadFreeAgents() { return this._read(this.KEYS.freeAgents) || []; }
    // Quota-resilient save — the pool can be 500+ records of ~400-500
    // bytes each, easily 200-300 KB. If a single setItem call hits the
    // localStorage quota (cumulative across all keys), the generic
    // _write silently logs and returns false — and the next sim cycle
    // would see a STALE pool that still includes players who've just
    // been signed, leading to the same player appearing in multiple
    // signings within a few in-game days. Retry the write with
    // progressively smaller caps so the most recent state always
    // persists; we drop the OLDEST free agents (highest freeAgentSince
    // i.e. earliest joiners — they're the most likely to be filler or
    // retired-then-unsigned long-tail entries).
    static saveFreeAgents(pool) {
        if (!this.available || !Array.isArray(pool)) return false;
        const key = this.KEY_PREFIX + this.KEYS.freeAgents;
        const tryWrite = (payload) => {
            try {
                window.localStorage.setItem(
                    key,
                    JSON.stringify(payload, GameStorage._stripAvatarReplacer),
                );
                return true;
            } catch (e) {
                return e?.message || String(e);
            }
        };
        let res = tryWrite(pool);
        if (res === true) return true;
        // Sort by recency — newest free agents stay; oldest get dropped
        // first under quota pressure. Players without freeAgentSince
        // are treated as oldest (legacy entries).
        const sorted = pool.slice().sort((a, b) => {
            const aT = a?.freeAgentSince ? Date.parse(a.freeAgentSince) : 0;
            const bT = b?.freeAgentSince ? Date.parse(b.freeAgentSince) : 0;
            return bT - aT; // newest first
        });
        let cap = Math.floor(sorted.length * 0.75);
        while (cap >= 80) {
            const trimmed = sorted.slice(0, cap);
            res = tryWrite(trimmed);
            if (res === true) {
                console.warn(
                    `free agents trimmed ${pool.length} → ${cap} (storage quota)`,
                );
                return true;
            }
            cap = Math.floor(cap * 0.75);
        }
        console.warn('saveFreeAgents failed even after trim:', res);
        return false;
    }

    // ─── Backroom staff ─────────────────────────────────────────────────
    // { roster: [staff], market: [staff], reports: [scoutReport] }
    static loadStaff() {
        const s = this._read(this.KEYS.staff);
        if (!s) return null;
        return {
            roster:  Array.isArray(s.roster)  ? s.roster  : [],
            market:  Array.isArray(s.market)  ? s.market  : [],
            reports: Array.isArray(s.reports) ? s.reports : [],
        };
    }
    static saveStaff(blob) {
        return this._write(this.KEYS.staff, {
            roster:  Array.isArray(blob?.roster)  ? blob.roster  : [],
            market:  Array.isArray(blob?.market)  ? blob.market  : [],
            reports: Array.isArray(blob?.reports) ? blob.reports : [],
        });
    }

    // ─── Pending contract offers ───────────────────────────────────────
    // List of offers awaiting a response. Each entry pre-computes its
    // outcome at submit time but holds it back until responseDate ≤
    // currentDate. The game flow advances the calendar on match days,
    // so offers tick down naturally as the user plays through fixtures.
    static loadPendingOffers() { return this._read(this.KEYS.pendingOffers) || []; }
    static savePendingOffers(list) { return this._write(this.KEYS.pendingOffers, list); }

    static loadScheduledTransfers() { return this._read(this.KEYS.scheduledTransfers) || []; }
    static saveScheduledTransfers(list) { return this._write(this.KEYS.scheduledTransfers, list); }

    // ─── World clubs (CM 03/04-style global club roster) ────────────────
    // ~300 famous clubs generated at onboarding, each with a handful of
    // marquee (full-fat) players + ghost depth (slim, non-interactable).
    // Used for ambience, future transfer-market integration, and scouting.
    // Each club: { code, name, country, cityCode, stadium, capacity,
    //              reputation, jerseyColor, awayColor, seeds, players[] }.
    static loadWorldClubs() { return this._read(this.KEYS.worldClubs) || []; }

    // Quota-resilient writer. World-club rosters can be heavy
    // (~200 clubs × ~16 players, growing as players sign in). A naive
    // setItem can fail mid-season under quota pressure and silently
    // erase a signing that already happened in memory — the "signed
    // for the club but never moved" symptom. On quota error we trim
    // GHOST players (the non-interactable depth) first, then drop
    // historical avatar caches, then retry.
    static saveWorldClubs(clubs) {
        if (!this.available || !Array.isArray(clubs)) return false;
        const key = this.KEY_PREFIX + this.KEYS.worldClubs;
        const tryWrite = (payload) => {
            try {
                window.localStorage.setItem(
                    key,
                    JSON.stringify(payload, GameStorage._stripAvatarReplacer),
                );
                return true;
            } catch (e) {
                return e?.message || String(e);
            }
        };
        let res = tryWrite(clubs);
        if (res === true) return true;
        // First retry: drop ghost players from every club (they're slim
        // by design, but in aggregate they're most of the bytes).
        const trimmed = clubs.map((c) => {
            if (!c || !Array.isArray(c.players)) return c;
            return {
                ...c,
                players: c.players.filter((p) => p && !p.isGhost),
            };
        });
        res = tryWrite(trimmed);
        if (res === true) {
            console.warn("saveWorldClubs: trimmed ghost players to fit quota");
            return true;
        }
        // Last resort: drop transfer-history blobs as well.
        const stripped = trimmed.map((c) => {
            if (!c || !Array.isArray(c.players)) return c;
            return {
                ...c,
                players: c.players.map((p) =>
                    p ? { ...p, transferHistory: undefined } : p,
                ),
            };
        });
        res = tryWrite(stripped);
        if (res === true) {
            console.warn("saveWorldClubs: stripped transfer history to fit quota");
            return true;
        }
        console.warn("saveWorldClubs failed even after full trim:", res);
        return false;
    }

    // ─── National teams + international fixtures ────────────────────────
    // NTs are generated once at onboarding from data/fifa-rankings.json
    // (the ~64 most-active nations across confederations). Each carries
    // a dynamic Elo rating that drifts as results come in. Squads are
    // resolved on demand from the player pool — we never store them.
    static loadNationalTeams() { return this._read(this.KEYS.nationalTeams) || []; }
    static saveNationalTeams(arr) { return this._write(this.KEYS.nationalTeams, arr); }

    // intlFixtures is an array of windows; each window is an array of
    // pairings: { date, kind, home, away, played, hs, as, scorers[] }.
    static loadIntlFixtures() { return this._read(this.KEYS.intlFixtures) || []; }
    static saveIntlFixtures(arr) { return this._write(this.KEYS.intlFixtures, arr); }

    // competitions: international tournaments (World Cup, continental
    // cups, AFF Championship). Each is a 'scheduled' stub until its
    // date is reached, then a 'complete' instance with groups,
    // knockout bracket, champion and top scorer. See CompetitionEngine.
    static loadCompetitions() { return this._read(this.KEYS.competitions) || []; }
    // Quota-resilient save: tries the full payload first; on a write
    // failure (typically QuotaExceededError once the user has played
    // multiple seasons and the league + world clubs + free agents are
    // also fighting for room), progressively strips the bulkiest fields
    // (groups tables, knockout brackets, clubMeta) from the OLDEST
    // completed comps and retries. Recent comps keep full detail; the
    // Roll of Honour for old seasons keeps year + champion + runner-up
    // even after the trim.
    static saveCompetitions(arr) {
        if (!this.available || !Array.isArray(arr)) return false;
        const key = this.KEY_PREFIX + this.KEYS.competitions;
        const tryWrite = (payload) => {
            try {
                window.localStorage.setItem(key, JSON.stringify(payload));
                return true;
            } catch (e) {
                return e?.message || String(e);
            }
        };
        let res = tryWrite(arr);
        if (res === true) return true;
        // Strip in waves: oldest completed comps first.
        const stripCompDetail = (c) => ({
            id: c.id, kind: c.kind, scope: c.scope, entity: c.entity,
            name: c.name, shortName: c.shortName, year: c.year, date: c.date,
            status: c.status, champion: c.champion,
            runnerUp: c.runnerUp || null, third: c.third || null,
            clubMeta: c.clubMeta || null,
            topScorer: c.topScorer || null,
            playerOfTournament: c.playerOfTournament || null,
            userClub: c.userClub || null,
            // groups + knockout omitted — that's where the byte mass lives.
        });
        const sorted = arr.slice().sort((a, b) =>
            String(a.date || "").localeCompare(String(b.date || "")),
        );
        const completedIdx = sorted
            .map((c, i) => (c?.status === "complete" ? i : -1))
            .filter((i) => i !== -1);
        let dropFromOldest = Math.ceil(completedIdx.length / 4);
        while (dropFromOldest <= completedIdx.length) {
            const trimmed = sorted.slice();
            for (let i = 0; i < dropFromOldest; i++) {
                const idx = completedIdx[i];
                trimmed[idx] = stripCompDetail(trimmed[idx]);
            }
            res = tryWrite(trimmed);
            if (res === true) {
                console.warn(
                    "competitions: trimmed detail from " + dropFromOldest +
                    " oldest completed entries (storage quota)",
                );
                return true;
            }
            dropFromOldest = Math.min(
                completedIdx.length,
                Math.ceil(dropFromOldest * 1.5),
            );
        }
        console.warn("saveCompetitions failed even after full trim:", res);
        return false;
    }

    // ─── Player team snapshot ───────────────────────────────────────────
    // Expects a plain object produced by Team#serialize():
    //   { teamName, jerseyColor, clubName, crestSeed, players, formation }
    static loadPlayerTeam() {
        return this._read(this.KEYS.playerTeam);
    }
    static savePlayerTeam(snapshot) {
        return this._write(this.KEYS.playerTeam, snapshot);
    }

    // ─── Tactics + formation (the player's current setup) ───────────────
    static loadTactics() {
        return this._read(this.KEYS.tactics);   // { tactics: {...}, formation: '442' } | null
    }
    static saveTactics(tactics, formation) {
        return this._write(this.KEYS.tactics, { tactics, formation });
    }

    // ─── Match history (rolling last 50) ────────────────────────────────
    static loadHistory() {
        return this._read(this.KEYS.history) || [];
    }
    static appendHistory(entry) {
        const list = this.loadHistory();
        const stamped = { ...entry, date: entry.date || new Date().toISOString() };
        list.push(stamped);
        // Cap to last 50 so storage doesn't grow unbounded after long sessions
        const capped = list.slice(-50);
        return this._write(this.KEYS.history, capped);
    }
    static clearHistory() {
        this._remove(this.KEYS.history);
    }

    // ─── Live event queue ───────────────────────────────────────────────
    // Unread Next Event items. Persisted so a page reload resumes the same
    // news queue instead of rolling a fresh random week.
    static loadEventQueue() {
        return this._read(this.KEYS.eventQueue) || [];
    }
    static saveEventQueue(queue) {
        return this._write(this.KEYS.eventQueue, Array.isArray(queue) ? queue : []);
    }
    static clearEventQueue() {
        this._remove(this.KEYS.eventQueue);
    }
    static loadEventCycle() {
        return this._read(this.KEYS.eventCycle);
    }
    static saveEventCycle(cycle) {
        return this._write(this.KEYS.eventCycle, cycle || null);
    }
    static clearEventCycle() {
        this._remove(this.KEYS.eventCycle);
    }

    // ─── Hall of Fame / awards ─────────────────────────────────────────
    static loadHallOfFame() {
        return this._read(this.KEYS.hallOfFame) || [];
    }
    static saveHallOfFame(entries) {
        return this._write(this.KEYS.hallOfFame, entries || []);
    }
    static loadFavouritePlayers() {
        return this._read(this.KEYS.favouritePlayers) || [];
    }
    static saveFavouritePlayers(entries) {
        return this._write(this.KEYS.favouritePlayers, Array.isArray(entries) ? entries : []);
    }
    static loadCompetitionHistory() {
        return this._read(this.KEYS.competitionHistory) || [];
    }
    static saveCompetitionHistory(entries) {
        return this._write(this.KEYS.competitionHistory, entries || []);
    }

    // ─── Season phase ─────────────────────────────────────────────────────
    // Tracks whether the league is still playing, waiting on the season
    // review, or already rolled into the next campaign. Persisted so final
    // season processing cannot run twice after a page reload.
    static loadSeasonState() {
        return this._read(this.KEYS.seasonState) || {
            seasonNo: 1,
            phase: 'playing',
            completedSeasonKey: null,
            reviewSeen: false,
        };
    }
    static saveSeasonState(state) {
        return this._write(this.KEYS.seasonState, {
            seasonNo: state?.seasonNo || 1,
            phase: state?.phase || 'playing',
            completedSeasonKey: state?.completedSeasonKey || null,
            reviewSeen: !!state?.reviewSeen,
        });
    }

    // ─── Reset career (wipes everything EXCEPT settings) ────────────────
    // Drops the manager profile too so the next boot lands on the
    // onboarding screen (step 1 — choose a manager name).
    static resetCareer() {
        this._remove(this.KEYS.manager);
        this._remove(this.KEYS.league);
        this._remove(this.KEYS.fixtures);
        this._remove(this.KEYS.currentDate);
        this._remove(this.KEYS.freeAgents);
        this._remove(this.KEYS.pendingOffers);
        this._remove(this.KEYS.scheduledTransfers);
        this._remove(this.KEYS.worldClubs);
        this._remove(this.KEYS.nationalTeams);
        this._remove(this.KEYS.intlFixtures);
        this._remove(this.KEYS.competitions);
        this._remove(this.KEYS.playerTeam);
        this._remove(this.KEYS.tactics);
        this._remove(this.KEYS.history);
        this._remove(this.KEYS.eventQueue);
        this._remove(this.KEYS.eventCycle);
        this._remove(this.KEYS.hallOfFame);
        this._remove(this.KEYS.favouritePlayers);
        this._remove(this.KEYS.competitionHistory);
        this._remove(this.KEYS.seasonState);
        this._remove(this.KEYS.lastTrainingReportMonth);
        this._remove(this.KEYS.staff);
        // Nuke the cloud copy too (bulk delete of every world_kv row for this
        // user), so a reset doesn't leave an orphaned world in Supabase that
        // would re-hydrate on the next login. Fire-and-forget — the local wipe
        // above is what the UI reacts to. mw_entries are deliberately left
        // intact so any shared-league opponents keep their fixtures/results.
        if (typeof window !== 'undefined' && window.SupabaseSync) {
            try { window.SupabaseSync.resetWorld(); } catch (e) {}
        }
    }

    // Nuke ALL persisted data — including settings. Useful from the console.
    static wipeAll() {
        if (!this.available) return;
        try {
            Object.keys(window.localStorage)
                .filter(k => k.startsWith(this.KEY_PREFIX))
                .forEach(k => window.localStorage.removeItem(k));
        } catch (e) {}
    }
}
