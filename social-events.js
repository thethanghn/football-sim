/**
 * social-events.js
 *
 * CM 03/04-style news items that fire between matches. Four categories
 * (board / fans / media / personal). Each event is a template with an
 * `eventType` that maps to a base delta + trait modifier in
 * personality-system.js — so an ambitious player and a loyal player react
 * differently to the same headline.
 *
 * Templates can carry two optional context gates:
 *   • teamRequires(team, ctx)         — boolean. Skip the template if false.
 *   • playerEligible(player, team, ctx) — boolean. Filters the target pool
 *                                          for player-scoped events.
 *
 * The gates avoid nonsense headlines — a manager isn't praised for results
 * when the team is on a five-match losing streak, a benched player isn't
 * named pundit's-pick after a game he didn't feature in, and so on.
 *
 * Usage:
 *   const events = SocialEvents.pickWeek(playerTeam, 3);
 */

class SocialEvents {

    // ── Eligibility helpers ─────────────────────────────────────────────
    // Player-side gates use lastMatchStats (snapshot of most recent match
    // they played in). Team-side gates use a recent-form summary built
    // from GameStorage.loadHistory once per pickWeek call.

    static _featured(p) {
        return (p?.lastMatchStats?.minutes || 0) >= 30;
    }
    static _playedWell(p, threshold = 7.0) {
        const s = p?.lastMatchStats;
        return !!(s && (s.minutes || 0) >= 30 && (s.rating || 0) >= threshold);
    }
    static _playedPoorly(p, threshold = 6.0) {
        const s = p?.lastMatchStats;
        return !!(s && (s.minutes || 0) >= 30 && (s.rating || 0) > 0 && s.rating < threshold);
    }
    static _starQuality(p, minOverall = 75) {
        return (p?.overall || 0) >= minOverall;
    }

    // ── Event pool ──────────────────────────────────────────────────────
    static POOL = [
        // ── BOARD ──
        { id: 'board_endorsement', category: 'board', icon: '🪑',
          headline: 'Board issues public backing',
          body: 'Directors at {clubName} released a statement of confidence in the squad amid recent press speculation.',
          eventType: 'boardEndorsement', scope: 'team',
          // Boards back the manager when results have been OK or better
          // (no losing streak). Otherwise the headline contradicts the
          // standings.
          teamRequires: (team, ctx) => ctx.form.recent.length === 0 || ctx.form.losses <= 1 },

        { id: 'board_warning', category: 'board', icon: '⚠️',
          headline: 'Board privately demands improvement',
          body: 'Boardroom sources at {clubName} signalled patience is wearing thin and want results — fast.',
          eventType: 'boardWarning', scope: 'team',
          // Boards turn cold after multiple recent losses.
          teamRequires: (team, ctx) => ctx.form.losses >= 2 },

        { id: 'contract_renewal', category: 'board', icon: '✍️',
          headline: '{playerName} offered improved deal',
          body: '{clubName} have tabled a new contract for {playerName} after a string of strong performances.',
          eventType: 'contractOffer', scope: 'player',
          // Only offer to in-form regulars — boards don't reward a player
          // who hasn't been on the pitch.
          playerEligible: (p) => SocialEvents._featured(p) && SocialEvents._playedWell(p, 6.8) },

        { id: 'training_upgrade', category: 'board', icon: '🏋️',
          headline: 'Training ground upgrade approved',
          body: 'The board signed off on long-awaited improvements to {clubName}\'s training facilities.',
          eventType: 'boardEndorsement', scope: 'team' },

        { id: 'wage_freeze', category: 'board', icon: '💰',
          headline: 'Wage freeze announced',
          body: 'Cost-cutting measures at {clubName} mean no contract bumps until the next review.',
          eventType: 'boardWarning', scope: 'team',
          // Only believable when results are poor (board feels squeezed).
          teamRequires: (team, ctx) => ctx.form.losses >= 2 || ctx.form.wins === 0 },

        // ── FANS ──
        { id: 'fan_chant', category: 'fans', icon: '📣',
          headline: 'Fans serenade {playerName}',
          body: 'Supporters chanted {playerName}\'s name throughout an open training session.',
          eventType: 'fanPraise', scope: 'player',
          // Chants are for players who actually feature.
          playerEligible: (p) => SocialEvents._featured(p) },

        { id: 'fan_banner_positive', category: 'fans', icon: '🏁',
          headline: 'Supporters unveil tifo for the squad',
          body: 'Ultras at {clubName} produced an enormous tifo backing the team ahead of the next fixture.',
          eventType: 'fanPraise', scope: 'team',
          // Tifos go up before big games or on the back of decent form.
          teamRequires: (team, ctx) => ctx.form.wins >= 1 || ctx.form.recent.length === 0 },

        { id: 'fan_protest_banners', category: 'fans', icon: '🏴',
          headline: 'Protest banners at training ground',
          body: 'A section of {clubName}\'s fanbase displayed banners criticising recent performances.',
          eventType: 'fanProtest', scope: 'team',
          teamRequires: (team, ctx) => ctx.form.losses >= 2 },

        { id: 'fan_player_poll', category: 'fans', icon: '⭐',
          headline: '{playerName} voted fan favourite',
          body: 'A supporters\' poll has named {playerName} the season\'s standout performer.',
          eventType: 'fanPraise', scope: 'player',
          playerEligible: (p) => SocialEvents._featured(p) && SocialEvents._playedWell(p, 6.8) },

        { id: 'fan_walkout', category: 'fans', icon: '🚪',
          headline: 'Fans walk out in protest',
          body: 'A pocket of supporters left early at the last home game, voicing displeasure on social media.',
          eventType: 'fanProtest', scope: 'team',
          teamRequires: (team, ctx) => ctx.form.losses >= 2 },

        // ── MEDIA ──
        { id: 'media_praise', category: 'media', icon: '📰',
          headline: '{playerName} hailed in weekend column',
          body: 'A national newspaper singled out {playerName} as one of the league\'s in-form players.',
          eventType: 'mediaPraise', scope: 'player',
          // Pundit praise requires a recent strong showing.
          playerEligible: (p) => SocialEvents._playedWell(p, 7.0) },

        { id: 'media_criticism', category: 'media', icon: '📰',
          headline: 'Pundit takes aim at {playerName}',
          body: 'A weekend column questioned {playerName}\'s commitment and called for them to be dropped.',
          eventType: 'mediaCriticism', scope: 'player',
          // Criticism needs the player to have featured AND played poorly.
          playerEligible: (p) => SocialEvents._featured(p) && SocialEvents._playedPoorly(p, 6.0) },

        { id: 'transfer_rumor_big_club', category: 'media', icon: '🔁',
          headline: '{playerName} linked with big-club move',
          body: 'Reports claim a top European side is monitoring {playerName} ahead of the next window.',
          eventType: 'transferRumor', scope: 'player',
          // Big-club rumours need genuine quality.
          playerEligible: (p) => SocialEvents._starQuality(p, 78) },

        { id: 'transfer_rumor_rival', category: 'media', icon: '🔁',
          headline: 'Rival club tracking {playerName}',
          body: 'A league rival is said to be preparing a bid for {playerName}, according to a tabloid splash.',
          eventType: 'transferRumor', scope: 'player',
          playerEligible: (p) => SocialEvents._starQuality(p, 65) },

        { id: 'media_manager_quote', category: 'media', icon: '🎙️',
          headline: 'Opposition manager talks up {playerName}',
          body: 'A Premier League rival publicly praised {playerName} in the pre-match press conference.',
          eventType: 'mediaPraise', scope: 'player',
          // Rival managers comment on players they've watched recently.
          playerEligible: (p) => SocialEvents._featured(p) },

        { id: 'derby_hype', category: 'media', icon: '🔥',
          headline: 'Derby fever grips {clubName}',
          body: 'Local media are billing the next fixture as a season-defining derby.',
          eventType: 'derbyWeekHype', scope: 'team' },

        // ── PERSONAL ──
        // Off-pitch life events — no on-field prerequisite. These fire
        // independently of form / minutes / rating.
        { id: 'newborn', category: 'personal', icon: '👶',
          headline: '{playerName} welcomes newborn child',
          body: '{playerName} announced the arrival of their first child this week.',
          eventType: 'newborn', scope: 'player' },
        { id: 'nightclub_photo', category: 'personal', icon: '🍾',
          headline: '{playerName} photographed at nightclub',
          body: 'Paparazzi caught {playerName} out late, sparking discipline questions from the press.',
          eventType: 'nightclubPhoto', scope: 'player' },
        { id: 'charity_visit', category: 'personal', icon: '💝',
          headline: '{playerName} visits children\'s hospital',
          body: '{playerName} spent the afternoon with patients at the local children\'s hospital.',
          eventType: 'charityWork', scope: 'player' },
        { id: 'gym_injury', category: 'personal', icon: '🤕',
          headline: '{playerName} picks up gym knock',
          body: '{playerName} tweaked something during an extra solo session and was sent for scans.',
          eventType: 'gymInjury', scope: 'player' },
        { id: 'family_event', category: 'personal', icon: '🎉',
          headline: '{playerName} celebrates milestone',
          body: '{playerName} marked a family anniversary this week, posting from a private gathering.',
          eventType: 'charityWork', scope: 'player' },
        { id: 'social_media_misstep', category: 'personal', icon: '📱',
          headline: '{playerName} sparks social media row',
          body: 'A poorly-judged post by {playerName} has stirred debate online.',
          eventType: 'nightclubPhoto', scope: 'player' },
    ];

    /**
     * Pick `n` random events for an upcoming week. Returns an array of
     * fully-resolved events. Templates whose `teamRequires` returns false
     * or whose `playerEligible` finds no candidate are skipped — the
     * caller gets fewer events rather than nonsense ones.
     */
    static pickWeek(team, n = 3, ctx = {}) {
        const count = Math.max(1, Math.min(this.POOL.length, n));
        // Build a once-per-week context so every candidate template reads
        // the same form snapshot.
        const eventCtx = {
            ...ctx,
            form: ctx.form || this._buildTeamForm(team),
        };
        // Pre-filter pool to templates whose team-level gate passes.
        const pool = this.POOL.filter(tpl =>
            !tpl.teamRequires || tpl.teamRequires(team, eventCtx)
        );

        const remaining = pool.slice();
        const out = [];
        for (let i = 0; i < count && remaining.length; i++) {
            const idx = Math.floor(Math.random() * remaining.length);
            const tpl = remaining.splice(idx, 1)[0];
            const resolved = this._resolve(tpl, team, eventCtx);
            if (resolved) out.push(resolved);
        }
        return out;
    }

    // ── Internals ────────────────────────────────────────────────────────

    // Read up to N most recent matches the team played from match
    // history, return W/D/L counts + the raw rows for downstream gates.
    static _buildTeamForm(team, window = 5) {
        const empty = { wins: 0, draws: 0, losses: 0, recent: [] };
        if (typeof GameStorage === 'undefined') return empty;
        const history = (GameStorage.loadHistory?.() || []).slice(-window);
        if (!history.length || !team?.clubName) return empty;
        const us = team.clubName;
        let wins = 0, draws = 0, losses = 0;
        const recent = [];
        for (const h of history) {
            const userIsPlayer = h.playerTeam === us;
            const userIsCpu    = h.cpuTeam    === us;
            if (!userIsPlayer && !userIsCpu) continue;
            const usScore   = userIsPlayer ? h.playerScore : h.cpuScore;
            const oppScore  = userIsPlayer ? h.cpuScore    : h.playerScore;
            if      (usScore > oppScore) wins++;
            else if (usScore < oppScore) losses++;
            else                          draws++;
            recent.push({ usScore, oppScore });
        }
        return { wins, draws, losses, recent };
    }

    // Resolve a template into a concrete event: pick a target player (for
    // player-scoped events) and interpolate {playerName}/{clubName}/{opponent}
    // into the headline + body.
    static _resolve(tpl, team, ctx = {}) {
        const interpolateCtx = {
            clubName: team?.clubName || team?.teamName || 'the club',
            opponent: ctx.opponent  || 'their next opponent',
        };
        let target = null;
        if (tpl.scope === 'player') {
            target = this._pickPlayer(team, tpl, ctx);
            if (!target) return null;     // no eligible candidate — drop event
            interpolateCtx.playerName = target.name;
        }
        return {
            id:        tpl.id,
            category:  tpl.category,
            icon:      tpl.icon,
            scope:     tpl.scope,
            eventType: tpl.eventType,
            player:    target,
            headline:  this._interpolate(tpl.headline, interpolateCtx),
            body:      this._interpolate(tpl.body,     interpolateCtx),
        };
    }

    static _pickPlayer(team, tpl, ctx) {
        const players = (team?.players || []);
        if (!players.length) return null;
        // Apply the template's playerEligible filter when present.
        let pool = tpl.playerEligible
            ? players.filter(p => tpl.playerEligible(p, team, ctx))
            : players.slice();
        if (!pool.length) return null;

        // Loose biasing: contract/transfer/media events lean toward higher-
        // rated players (they're newsworthy). Personal events stay uniform.
        const weighted = (tpl.eventType === 'contractOffer'   ||
                          tpl.eventType === 'transferRumor'   ||
                          tpl.eventType === 'mediaPraise'     ||
                          tpl.eventType === 'mediaCriticism');
        if (weighted) {
            pool = pool.slice().sort((a, b) => (b.overall || 60) - (a.overall || 60));
            return pool[Math.floor(Math.random() * Math.max(1, Math.floor(pool.length / 2)))];
        }
        return pool[Math.floor(Math.random() * pool.length)];
    }

    static _interpolate(template, ctx) {
        return String(template).replace(/\{(\w+)\}/g, (_, key) =>
            (ctx[key] != null ? ctx[key] : `{${key}}`));
    }
}

// Browser global — script-tag consumers reference `SocialEvents` directly.
