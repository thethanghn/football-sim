/**
 * social-events.js
 *
 * CM 03/04-style news items that fire between matches. Four categories
 * (board / fans / media / personal). Each event is a template with an
 * `eventType` that maps to a base delta + trait modifier in
 * personality-system.js — so an ambitious player and a loyal player react
 * differently to the same headline.
 *
 * Usage:
 *   const events = SocialEvents.pickWeek(playerTeam, 3);
 *   // events: [{ id, category, icon, headline, body, eventType, scope, player }]
 *   // Player-scoped events have `player` resolved to a concrete squad member;
 *   // headline/body have already had {playerName}/{clubName} interpolated.
 */

class SocialEvents {

    // ── Event pool ──────────────────────────────────────────────────────
    // Templates use {playerName}, {clubName}, {opponent} as placeholders.
    // `scope` decides whose morale is affected: 'player' (one squad member,
    // chosen at queue time) or 'team' (every player gets the event).
    static POOL = [
        // ── BOARD ──
        { id: 'board_endorsement', category: 'board', icon: '🪑',
          headline: 'Board issues public backing',
          body: 'Directors at {clubName} released a statement of confidence in the squad amid recent press speculation.',
          eventType: 'boardEndorsement', scope: 'team' },
        { id: 'board_warning', category: 'board', icon: '⚠️',
          headline: 'Board privately demands improvement',
          body: 'Boardroom sources at {clubName} signalled patience is wearing thin and want results — fast.',
          eventType: 'boardWarning', scope: 'team' },
        { id: 'contract_renewal', category: 'board', icon: '✍️',
          headline: '{playerName} offered improved deal',
          body: '{clubName} have tabled a new contract for {playerName} after a string of strong performances.',
          eventType: 'contractOffer', scope: 'player' },
        { id: 'training_upgrade', category: 'board', icon: '🏋️',
          headline: 'Training ground upgrade approved',
          body: 'The board signed off on long-awaited improvements to {clubName}\'s training facilities.',
          eventType: 'boardEndorsement', scope: 'team' },
        { id: 'wage_freeze', category: 'board', icon: '💰',
          headline: 'Wage freeze announced',
          body: 'Cost-cutting measures at {clubName} mean no contract bumps until the next review.',
          eventType: 'boardWarning', scope: 'team' },

        // ── FANS ──
        { id: 'fan_chant', category: 'fans', icon: '📣',
          headline: 'Fans serenade {playerName}',
          body: 'Supporters chanted {playerName}\'s name throughout an open training session.',
          eventType: 'fanPraise', scope: 'player' },
        { id: 'fan_banner_positive', category: 'fans', icon: '🏁',
          headline: 'Supporters unveil tifo for the squad',
          body: 'Ultras at {clubName} produced an enormous tifo backing the team ahead of the next fixture.',
          eventType: 'fanPraise', scope: 'team' },
        { id: 'fan_protest_banners', category: 'fans', icon: '🏴',
          headline: 'Protest banners at training ground',
          body: 'A section of {clubName}\'s fanbase displayed banners criticising recent performances.',
          eventType: 'fanProtest', scope: 'team' },
        { id: 'fan_player_poll', category: 'fans', icon: '⭐',
          headline: '{playerName} voted fan favourite',
          body: 'A supporters\' poll has named {playerName} the season\'s standout performer.',
          eventType: 'fanPraise', scope: 'player' },
        { id: 'fan_walkout', category: 'fans', icon: '🚪',
          headline: 'Fans walk out in protest',
          body: 'A pocket of supporters left early at the last home game, voicing displeasure on social media.',
          eventType: 'fanProtest', scope: 'team' },

        // ── MEDIA ──
        { id: 'media_praise', category: 'media', icon: '📰',
          headline: '{playerName} hailed in weekend column',
          body: 'A national newspaper singled out {playerName} as one of the league\'s in-form players.',
          eventType: 'mediaPraise', scope: 'player' },
        { id: 'media_criticism', category: 'media', icon: '📰',
          headline: 'Pundit takes aim at {playerName}',
          body: 'A weekend column questioned {playerName}\'s commitment and called for them to be dropped.',
          eventType: 'mediaCriticism', scope: 'player' },
        { id: 'transfer_rumor_big_club', category: 'media', icon: '🔁',
          headline: '{playerName} linked with big-club move',
          body: 'Reports claim a top European side is monitoring {playerName} ahead of the next window.',
          eventType: 'transferRumor', scope: 'player' },
        { id: 'transfer_rumor_rival', category: 'media', icon: '🔁',
          headline: 'Rival club tracking {playerName}',
          body: 'A league rival is said to be preparing a bid for {playerName}, according to a tabloid splash.',
          eventType: 'transferRumor', scope: 'player' },
        { id: 'media_manager_quote', category: 'media', icon: '🎙️',
          headline: 'Opposition manager talks up {playerName}',
          body: 'A Premier League rival publicly praised {playerName} in the pre-match press conference.',
          eventType: 'mediaPraise', scope: 'player' },
        { id: 'derby_hype', category: 'media', icon: '🔥',
          headline: 'Derby fever grips {clubName}',
          body: 'Local media are billing the next fixture as a season-defining derby.',
          eventType: 'derbyWeekHype', scope: 'team' },

        // ── PERSONAL ──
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
     * fully-resolved events (player chosen, text interpolated) ready to be
     * dispatched by the Next Event button.
     *
     * @param {Object} team        - team object with `players` and `clubName`
     * @param {number} n           - how many events to queue (default 3)
     * @param {Object} ctx         - optional extra context for interpolation
     *                                (e.g. { opponent: 'FC Rival' })
     * @returns {Array}            - resolved events
     */
    static pickWeek(team, n = 3, ctx = {}) {
        const count = Math.max(1, Math.min(this.POOL.length, n));
        const pool  = this.POOL.slice();
        const out   = [];
        for (let i = 0; i < count && pool.length; i++) {
            const idx = Math.floor(Math.random() * pool.length);
            const tpl = pool.splice(idx, 1)[0];
            const resolved = this._resolve(tpl, team, ctx);
            if (resolved) out.push(resolved);
        }
        return out;
    }

    // ── Internals ────────────────────────────────────────────────────────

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
            target = this._pickPlayer(team, tpl);
            if (!target) return null;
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

    static _pickPlayer(team, tpl) {
        const pool = (team?.players || []).slice();
        if (!pool.length) return null;
        // Loose biasing: contract/transfer/media events lean toward higher-rated
        // players (they're newsworthy). Personal events stay uniform.
        const weighted = (tpl.eventType === 'contractOffer'   ||
                          tpl.eventType === 'transferRumor'   ||
                          tpl.eventType === 'mediaPraise'     ||
                          tpl.eventType === 'mediaCriticism');
        if (weighted) {
            pool.sort((a, b) => (b.overall || 60) - (a.overall || 60));
            // Pick from the top half so star players get more headlines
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
