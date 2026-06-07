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

        { id: 'viral_training_clip', category: 'media', icon: '📱',
          headline: '{playerName} training clip goes viral',
          body: 'A short video of {playerName} humiliating teammates in a rondo has spread across football feeds.',
          eventType: 'viralClip', scope: 'player',
          effects: { reputationDelta: 1, commercialDelta: 1, mediaPressureDelta: 1 },
          playerEligible: (p) => SocialEvents._featured(p) || SocialEvents._starQuality(p, 68),
          chance: 0.55 },

        { id: 'podcast_quote', category: 'media', icon: '🎧',
          headline: '{playerName} opens up on football podcast',
          body: '{playerName} gave a thoughtful long-form interview that won praise from supporters and pundits.',
          eventType: 'podcastAppearance', scope: 'player',
          effects: { reputationDelta: 1, commercialDelta: 1 },
          playerEligible: (p) => SocialEvents._featured(p),
          chance: 0.35 },

        { id: 'interview_backfire', category: 'media', icon: '🎙️',
          headline: '{playerName} interview answer backfires',
          body: 'A clipped answer from {playerName} has been replayed all day, with pundits calling it careless.',
          eventType: 'interviewBackfire', scope: 'player',
          effects: { reputationDelta: -1, mediaPressureDelta: 2 },
          chance: 0.32 },

        { id: 'fashion_week_spotlight', category: 'media', icon: '🕶️',
          headline: '{playerName} appears at fashion week',
          body: '{playerName} drew cameras at a high-profile fashion event, boosting their off-pitch profile.',
          eventType: 'redCarpetAppearance', scope: 'player',
          effects: { reputationDelta: 1, commercialDelta: 2, mediaPressureDelta: 1 },
          playerEligible: (p) => SocialEvents._featured(p) || SocialEvents._starQuality(p, 70),
          chance: 0.25 },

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

        { id: 'pop_star_rumor', category: 'personal', icon: '💘',
          headline: '{playerName} linked with pop star',
          body: 'Entertainment sites are running with rumours that {playerName} is dating one of the country\'s biggest singers.',
          eventType: 'celebrityRomance', scope: 'player',
          effects: { reputationDelta: 1, commercialDelta: 2, mediaPressureDelta: 2 },
          chance: 0.28 },

        { id: 'red_carpet_debut', category: 'personal', icon: '📸',
          headline: '{playerName} makes red-carpet debut',
          body: '{playerName} and a celebrity partner appeared together at a film premiere, drawing huge attention.',
          eventType: 'redCarpetAppearance', scope: 'player',
          effects: { reputationDelta: 1, commercialDelta: 2, mediaPressureDelta: 1 },
          chance: 0.2 },

        { id: 'breakup_headlines', category: 'personal', icon: '💔',
          headline: '{playerName} caught in breakup headlines',
          body: 'A public split has put {playerName} under the entertainment press microscope all week.',
          eventType: 'celebrityBreakup', scope: 'player',
          effects: { reputationDelta: -1, mediaPressureDelta: 2 },
          chance: 0.14 },

        { id: 'music_video_cameo', category: 'personal', icon: '🎬',
          headline: '{playerName} appears in music video',
          body: '{playerName} made a surprise cameo in a hit music video, sending fans into a frenzy online.',
          eventType: 'celebritySupport', scope: 'player',
          effects: { reputationDelta: 1, commercialDelta: 2 },
          chance: 0.18 },

        { id: 'compassionate_leave', category: 'personal', icon: '🏠',
          headline: '{playerName} granted compassionate leave',
          body: '{clubName} have given {playerName} time away from the squad to handle a private family matter.',
          eventType: 'compassionateLeave', scope: 'player',
          absence: { matches: 1, reason: 'compassionate leave', category: 'personal' },
          chance: 0.018 },

        { id: 'passport_issue', category: 'personal', icon: '🛂',
          headline: '{playerName} delayed by passport issue',
          body: 'A documentation problem has delayed {playerName}\'s return from international travel.',
          eventType: 'travelProblem', scope: 'player',
          effects: { reputationDelta: -1 },
          absence: { matches: 1, reason: 'passport issue', category: 'travel' },
          chance: 0.01 },

        { id: 'missed_team_bus', category: 'personal', icon: '🚌',
          headline: '{playerName} misses team bus',
          body: '{playerName} was left out of the matchday group after arriving too late for the team bus.',
          eventType: 'missedTraining', scope: 'player',
          effects: { reputationDelta: -1, professionalismDelta: -2 },
          absence: { matches: 1, reason: 'missed team bus', category: 'discipline' },
          chance: 0.012 },

        { id: 'court_appearance', category: 'personal', icon: '⚖️',
          headline: '{playerName} unavailable for legal appointment',
          body: '{clubName} confirmed {playerName} will miss the next matchday squad due to a scheduled legal appointment.',
          eventType: 'legalIssue', scope: 'player',
          effects: { reputationDelta: -2, mediaPressureDelta: 2 },
          absence: { matches: 1, reason: 'legal appointment', category: 'personal' },
          chance: 0.006 },

        { id: 'short_illness_absence', category: 'personal', icon: '🤒',
          headline: '{playerName} sent home with illness',
          body: 'Club doctors have kept {playerName} away from the squad as a precaution after they reported unwell.',
          eventType: 'illnessAbsence', scope: 'player',
          absence: { matches: 1, reason: 'illness precaution', category: 'medical' },
          chance: 0.018 },

        { id: 'club_discipline_absence', category: 'personal', icon: '🚫',
          headline: '{playerName} omitted for disciplinary reasons',
          body: '{clubName} have internally disciplined {playerName} after a breach of squad standards.',
          eventType: 'clubDiscipline', scope: 'player',
          effects: { reputationDelta: -2, professionalismDelta: -3, mediaPressureDelta: 1 },
          absence: { matches: 1, reason: 'club discipline', category: 'discipline' },
          chance: 0.008 },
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
            (!tpl.teamRequires || tpl.teamRequires(team, eventCtx)) &&
            (tpl.chance == null || Math.random() < tpl.chance)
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
        const headline = this._interpolate(tpl.headline, interpolateCtx);
        const body = this._interpolate(tpl.body, interpolateCtx);
        if (tpl.eventType === 'contractOffer' && target) {
            const currentWage = target.contract?.wage || 0;
            const askWage = Math.max(
                currentWage + 1,
                Math.round((currentWage || 1000) * 1.2),
            );
            return this.buildContractDemand(target, {
                reasonText: body,
                askWage,
                currentWage,
                headline,
            });
        }
        return {
            id:        tpl.id,
            category:  tpl.category,
            icon:      tpl.icon,
            scope:     tpl.scope,
            eventType: tpl.eventType,
            player:    target,
            effects:   tpl.effects || null,
            absence:   tpl.absence || null,
            headline,
            body,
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

    // ── Interaction events (manager conversations) ───────────────────────
    // Unlike the passive bulletins above, these carry an `interaction` block
    // and are resolved by the user picking a response. eventType is the
    // neutral 'managerInteraction' so no automatic morale is applied — the
    // outcome comes entirely from PlayerPersonality.resolveInteraction.

    // A reaction conversation built from a player's most recent match. The
    // manager responds to a standout display, a red card or a poor showing.
    // Returns null when the last match was unremarkable.
    static buildReactionEvent(player) {
        const s = player && player.lastMatchStats;
        if (!s || (s.minutes || 0) < 30) return null;
        const name = player.name || 'The player';
        const sentOff = (s.redCards || 0) >= 1 || !!s.sentOff;
        const rating = s.rating || 0;

        let valence, headline, body, options;
        if (sentOff) {
            valence = 'negative';
            headline = `${name} sees red`;
            body = `${name} was sent off and left his teammates a man short. ` +
                `The dressing room is waiting to see how you handle it.`;
        } else if (rating >= 7.6) {
            valence = 'positive';
            headline = `${name} dazzles in the latest match`;
            body = `${name} turned in a standout performance and the press ` +
                `want to know whether you'll single him out for praise.`;
        } else if (rating > 0 && rating <= 5.6) {
            valence = 'negative';
            headline = `${name} struggles badly`;
            body = `${name} was well below his level in the latest match — ` +
                `the fans noticed, and so did the media.`;
        } else {
            return null; // unremarkable
        }

        options = valence === 'positive'
            ? [
                { id: 'praise', label: 'Praise him publicly' },
                { id: 'silent', label: 'Stay out of it' },
              ]
            : [
                { id: 'discipline', label: 'Discipline him' },
                { id: 'back', label: 'Back him publicly' },
                { id: 'silent', label: 'Stay out of it' },
              ];

        return {
            id: 'interaction_reaction_' + player.id + '_' + Date.now(),
            category: 'personal',
            icon: '🗣️',
            scope: 'player',
            eventType: 'managerInteraction',
            player,
            headline,
            body,
            interaction: {
                kind: 'reaction',
                valence,
                playerId: player.id,
                prompt: 'How do you respond?',
                options,
            },
        };
    }

    // A contract-demand conversation. `opts` carries the reason text and the
    // wage the player is angling for.
    static buildContractDemand(player, opts = {}) {
        if (!player) return null;
        const name = player.name || 'The player';
        const reasonText = opts.reasonText ||
            `${name} feels his current deal no longer reflects his value ` +
            `and has asked to talk terms.`;
        return {
            id: 'interaction_contract_' + player.id + '_' + Date.now(),
            category: 'board',
            icon: '✍️',
            scope: 'player',
            eventType: 'managerInteraction',
            player,
            headline: opts.headline || `${name} wants to talk contract`,
            body: reasonText,
            interaction: {
                kind: 'contractDemand',
                playerId: player.id,
                prompt: 'How do you respond?',
                demand: {
                    askWage: opts.askWage || null,
                    currentWage: opts.currentWage || null,
                },
                options: [
                    { id: 'openTalks', label: 'Open contract talks' },
                    { id: 'promise', label: 'Promise to revisit it' },
                    { id: 'decline', label: 'Decline the request' },
                ],
            },
        };
    }
}

// Browser global — script-tag consumers reference `SocialEvents` directly.
