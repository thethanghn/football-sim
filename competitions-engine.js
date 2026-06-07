/**
 * CompetitionEngine — international tournaments for national teams
 * AND clubs.
 *
 * Sits on top of IntlEngine. Everything is result-only: when a
 * tournament's date is reached the whole thing (groups + knockout) is
 * simulated in one shot and the completed bracket is stored.
 *
 * Tiers:
 *   NATIONS (entity:'nation')
 *     • GLOBAL      — FIFA World Cup, every 4 years (year % 4 === 0)
 *     • CONTINENTAL — one per confederation, every 4 years (year %4===2)
 *     • REGIONAL    — AFF Championship (SEA only), every 2 years
 *     • REGIONAL    — SEA Games men's U-22 football (SEA only),
 *       biennial (odd years), youth-only and side-effect-free
 *     • YOUTH       — Olympic Games men's U-23 football (global),
 *       every 4 years; AFC U-23 Asian Cup (Asia), biennial. Both
 *       youth-only and side-effect-free, like the SEA Games.
 *   CLUBS (entity:'club') — annual
 *     • CONTINENTAL — AFC Champions League Elite, UEFA Champions
 *       League, Copa Libertadores, CAF Champions League, CONCACAF
 *       Champions Cup, OFC Champions League
 *     • REGIONAL    — ASEAN Club Championship (SEA only)
 *
 * Nation matches reuse IntlEngine.simulateMatch (caps / goals / Elo
 * all update). Club matches use a self-contained result sim and have
 * no side effects on club or player records — the completed bracket
 * is the only output.
 *
 * A competition instance:
 *   { id, kind, scope, entity, name, shortName, year, date,
 *     status:'scheduled'|'complete',
 *     teams:[...], groups:[{name,table,matches}],
 *     knockout:[{round,matches}], champion, runnerUp, third,
 *     topScorer, clubMeta?, userClub? }
 */
(function () {
  "use strict";

  // The 11 ASEAN nations — the AFF Championship / ASEAN Club field,
  // and the only members of the REGIONAL tier.
  const SEA_CODES = [
    "VIE", "THA", "INA", "MAS", "PHI",
    "SGP", "MYA", "CAM", "LAO", "BRU", "TLS",
  ];

  // Age caps for the youth tournaments — only players at or under the
  // cap are eligible. SEA Games is U-22; the Olympic Games and the AFC
  // U-23 Asian Cup are U-23 (strict — no overage players allowed).
  const U22_MAX_AGE = 22;
  const U23_MAX_AGE = 23;

  // National-team continental championships, keyed by confederation.
  const CONTINENTAL = {
    AFC: "AFC Asian Cup",
    UEFA: "UEFA European Championship",
    CONMEBOL: "Copa América",
    CAF: "Africa Cup of Nations",
    CONCACAF: "CONCACAF Gold Cup",
    OFC: "OFC Nations Cup",
  };

  // Club continental competitions, keyed by confederation.
  const CLUB_CONTINENTAL = {
    AFC: "AFC Champions League Elite",
    UEFA: "UEFA Champions League",
    CONMEBOL: "Copa Libertadores",
    CAF: "CAF Champions League",
    CONCACAF: "CONCACAF Champions Cup",
    OFC: "OFC Champions League",
  };

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function poisson(lambda) {
    const L = Math.exp(-lambda);
    let k = 0, p = 1;
    do { k++; p *= Math.random(); } while (p > L);
    return k - 1;
  }

  // ─── Trophy art ───────────────────────────────────────────────────
  // Metal palettes for the invented trophy designs (see trophySVG).
  const TROPHY_METALS = {
    gold: { lo: "#7A5310", mid: "#E2AC2E", hi: "#FFF4C6", rim: "#FFDE7A" },
    silver: { lo: "#6B7682", mid: "#BAC4CF", hi: "#FFFFFF", rim: "#E4EBF2" },
    bronze: { lo: "#5A3215", mid: "#AE6831", hi: "#F3D2AC", rim: "#D89A60" },
    platinum: { lo: "#85909E", mid: "#CFD8E2", hi: "#FFFFFF", rim: "#EFF3F8" },
  };
  // One distinct trophy per competition — keyed by entity|kind|scope.
  // These are original designs, not reproductions of real trophies.
  const TROPHY_MAP = {
    "nation|worldcup|GLOBAL": { shape: "globe", metal: "gold", accent: "#4DA3FF" },
    "club|intercontinental|GLOBAL": { shape: "globe", metal: "platinum", accent: "#8B6CF0", ring: true },
    "nation|continental|AFC": { shape: "chalice", metal: "gold", accent: "#E23B3B" },
    "nation|continental|UEFA": { shape: "cup", metal: "silver", accent: "#2E6BE6" },
    "nation|continental|CONMEBOL": { shape: "cup", metal: "gold", accent: "#1FA85C" },
    "nation|continental|CAF": { shape: "shield", metal: "gold", accent: "#1FA85C" },
    "nation|continental|CONCACAF": { shape: "chalice", metal: "gold", accent: "#16A6A6" },
    "nation|continental|OFC": { shape: "star", metal: "gold", accent: "#3AA0E0" },
    "nation|regional|SEA": { shape: "cup", metal: "gold", accent: "#E2A11B" },
    "nation|seagames|SEA": { shape: "shield", metal: "gold", accent: "#2FA84F" },
    "nation|olympics|GLOBAL": { shape: "chalice", metal: "gold", accent: "#3D7FD0" },
    "nation|u23continental|AFC": { shape: "shield", metal: "silver", accent: "#E23B3B" },
    "club|continental|AFC": { shape: "chalice", metal: "silver", accent: "#E23B3B" },
    "club|continental|UEFA": { shape: "chalice", metal: "silver", accent: "#2E6BE6" },
    "club|continental|CONMEBOL": { shape: "cup", metal: "gold", accent: "#1FA85C" },
    "club|continental|CAF": { shape: "shield", metal: "silver", accent: "#1FA85C" },
    "club|continental|CONCACAF": { shape: "star", metal: "silver", accent: "#16A6A6" },
    "club|continental|OFC": { shape: "cup", metal: "bronze", accent: "#3AA0E0" },
    "club|regional|SEA": { shape: "star", metal: "gold", accent: "#E23B3B" },
  };

  // Build a 5-point star path string.
  function starPath(cx, cy, R, r) {
    let d = "";
    for (let i = 0; i < 10; i++) {
      const ang = ((-90 + i * 36) * Math.PI) / 180;
      const rad = i % 2 === 0 ? R : r;
      const x = (cx + rad * Math.cos(ang)).toFixed(2);
      const y = (cy + rad * Math.sin(ang)).toFixed(2);
      d += (i === 0 ? "M" : "L") + x + " " + y + " ";
    }
    return d + "Z";
  }

  class CompetitionEngine {
    // ─── Scheduling ─────────────────────────────────────────────────
    // Ensure every competition due in the next ~6 years exists as a
    // 'scheduled' stub. Idempotent; tournaments already in the past
    // (relative to currentISO) are skipped.
    static scheduleUpcoming(existing, currentISO) {
      const list = Array.isArray(existing) ? existing.slice() : [];
      const have = new Set(list.map((c) => c.id));
      const iso = String(currentISO || "").slice(0, 10);
      const y0 = parseInt(iso.slice(0, 4), 10) || new Date().getUTCFullYear();
      const addStub = (s) => {
        if (have.has(s.id)) return;
        if (iso && s.date < iso) return; // already in the past
        list.push(s);
        have.add(s.id);
      };
      for (let y = y0; y <= y0 + 6; y++) {
        // Nations.
        if (y % 4 === 0) addStub(this._stub("worldcup", "GLOBAL", y));
        if (y % 4 === 2) {
          for (const conf of Object.keys(CONTINENTAL)) {
            addStub(this._stub("continental", conf, y));
          }
        }
        if (y % 2 === 0) addStub(this._stub("regional", "SEA", y));
        // SEA Games men's U-22 football — biennial, odd years, so it
        // interleaves with the senior AFF Championship (even years).
        if (y % 2 === 1) addStub(this._stub("seagames", "SEA", y));
        // Olympic Games men's U-23 football — global, every 4 years,
        // offset 2 years from the World Cup (as in real life).
        if (y % 4 === 2) addStub(this._stub("olympics", "GLOBAL", y));
        // AFC U-23 Asian Cup — Asia's continental U-23 championship,
        // biennial (even years).
        if (y % 2 === 0) addStub(this._stub("u23continental", "AFC", y));
        // Clubs — annual.
        for (const conf of Object.keys(CLUB_CONTINENTAL)) {
          addStub(this._clubStub(conf, y));
        }
        addStub(this._clubStub("SEA", y));
        addStub(this._cwcStub(y));
      }
      list.sort((a, b) => String(a.date).localeCompare(String(b.date)));
      // Keep storage bounded: all scheduled + recent completed.
      // 200 completed tournaments ≈ 20+ years of roll-of-honour.
      const scheduled = list.filter((c) => c.status !== "complete");
      const done = list.filter((c) => c.status === "complete").slice(-200);
      return [...done, ...scheduled].sort((a, b) =>
        String(a.date).localeCompare(String(b.date)),
      );
    }

    // National-team competition stub.
    static _stub(kind, scope, year) {
      let name, shortName, date;
      if (kind === "worldcup") {
        name = `FIFA World Cup ${year}`;
        shortName = "World Cup";
        date = `${year}-06-11`;
      } else if (kind === "continental") {
        const offsets = {
          AFC: 12, UEFA: 15, CONMEBOL: 18,
          CAF: 21, CONCACAF: 24, OFC: 27,
        };
        name = `${CONTINENTAL[scope]} ${year}`;
        shortName = CONTINENTAL[scope];
        date = `${year}-06-${offsets[scope] || 15}`;
      } else if (kind === "seagames") {
        // SEA Games men's football — a biennial under-22 regional
        // tournament for the ASEAN nations.
        name = `SEA Games Men's Football ${year}`;
        shortName = "SEA Games";
        date = `${year}-05-25`;
      } else if (kind === "olympics") {
        // Olympic Games men's U-23 football — late July, after the
        // club season and the senior summer tournaments.
        name = `Olympic Games Men's Football ${year}`;
        shortName = "Olympic Football";
        date = `${year}-07-24`;
      } else if (kind === "u23continental") {
        // AFC U-23 Asian Cup — Asia's continental U-23 championship.
        name = `AFC U-23 Asian Cup ${year}`;
        shortName = "AFC U-23 Asian Cup";
        date = `${year}-04-15`;
      } else {
        name = `AFF Championship ${year}`;
        shortName = "AFF Championship";
        date = `${year}-12-05`;
      }
      return {
        id: `${kind}-${scope}-${year}`,
        kind, scope, entity: "nation",
        name, shortName, year, date,
        status: "scheduled",
      };
    }

    // Club competition stub. Dated late May, after the domestic
    // season, so qualification reflects final league standings.
    static _clubStub(scope, year) {
      if (scope === "SEA") {
        return {
          id: `clubreg-SEA-${year}`,
          kind: "regional", scope: "SEA", entity: "club",
          name: `ASEAN Club Championship ${year}`,
          shortName: "ASEAN Club Championship",
          year, date: `${year}-05-10`,
          status: "scheduled",
        };
      }
      const offsets = {
        AFC: 14, UEFA: 17, CONMEBOL: 20,
        CAF: 23, CONCACAF: 26, OFC: 29,
      };
      return {
        id: `clubcont-${scope}-${year}`,
        kind: "continental", scope, entity: "club",
        name: `${CLUB_CONTINENTAL[scope]} ${year}`,
        shortName: CLUB_CONTINENTAL[scope],
        year, date: `${year}-05-${offsets[scope] || 15}`,
        status: "scheduled",
      };
    }

    // FIFA Club World Cup stub. Dated July — after the continental
    // club cups (May) — so its field is their freshly-crowned champions.
    static _cwcStub(year) {
      return {
        id: `clubworld-GLOBAL-${year}`,
        kind: "intercontinental", scope: "GLOBAL", entity: "club",
        name: `FIFA Club World Cup ${year}`,
        shortName: "Club World Cup",
        year, date: `${year}-07-05`,
        status: "scheduled",
      };
    }

    // ─── Format & draw (shared) ─────────────────────────────────────
    // Tournament size: 32 / 16 / 8, scaled down to fit a small field.
    // Always a multiple of 4 so it splits into groups of four.
    static _format(kind, eligibleCount) {
      let target =
        kind === "worldcup"
          ? 32
          : kind === "continental" ||
              kind === "olympics" ||
              kind === "u23continental" ||
              // Regional (ASEAN Club Championship + AFF Championship-
              // style) — bumped from 8 to 16 so every SEA nation can
              // realistically get a representative (4 from the user's
              // league + at least 1 from each of 10 other SEA nations
              // + 2 wildcards).
              kind === "regional"
            ? 16
            : 8;
      while (target > eligibleCount && target > 4) target = target / 2;
      target = Math.max(4, Math.floor(target / 4) * 4);
      return { teamCount: target, groupCount: target / 4 };
    }

    // Pot-based group draw: four pots by strength (the field is passed
    // already sorted strongest-first), one team per pot per group.
    static _drawGroups(codes, groupCount) {
      const groups = [];
      for (let i = 0; i < groupCount; i++) {
        groups.push({ name: String.fromCharCode(65 + i), teamCodes: [] });
      }
      for (let pot = 0; pot < 4; pot++) {
        const slice = shuffle(
          codes.slice(pot * groupCount, pot * groupCount + groupCount),
        );
        slice.forEach((code, idx) => {
          if (groups[idx]) groups[idx].teamCodes.push(code);
        });
      }
      return groups;
    }

    // ─── National-team field ────────────────────────────────────────
    static eligibleNations(nts, scope) {
      let pool;
      if (scope === "GLOBAL") pool = nts.slice();
      else if (scope === "SEA")
        pool = nts.filter((n) => SEA_CODES.includes(n.code));
      else pool = nts.filter((n) => n.confederation === scope);
      return pool.slice().sort((a, b) => (b.rating || 0) - (a.rating || 0));
    }

    // ─── Group table (shared) ───────────────────────────────────────
    static _buildTable(codes, matches) {
      const rows = new Map();
      codes.forEach((c) =>
        rows.set(c, { code: c, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0 }),
      );
      for (const m of matches) {
        const H = rows.get(m.home);
        const A = rows.get(m.away);
        if (!H || !A) continue;
        H.p++; A.p++;
        H.gf += m.hs; H.ga += m.as;
        A.gf += m.as; A.ga += m.hs;
        if (m.hs > m.as) { H.w++; H.pts += 3; A.l++; }
        else if (m.hs < m.as) { A.w++; A.pts += 3; H.l++; }
        else { H.d++; A.d++; H.pts++; A.pts++; }
      }
      const table = [...rows.values()];
      table.forEach((r) => (r.gd = r.gf - r.ga));
      table.sort(
        (a, b) =>
          b.pts - a.pts || b.gd - a.gd || b.gf - a.gf || Math.random() - 0.5,
      );
      return table;
    }

    // ─── Knockout (shared) ──────────────────────────────────────────
    static _roundName(matchCount) {
      if (matchCount >= 8) return "Round of " + matchCount * 2;
      if (matchCount === 4) return "Quarter-finals";
      if (matchCount === 2) return "Semi-finals";
      return "Final";
    }

    static _seedKnockout(winners, runners) {
      const matches = [];
      for (let i = 0; i + 1 < winners.length; i += 2) {
        matches.push({ home: winners[i], away: runners[i + 1] });
        matches.push({ home: winners[i + 1], away: runners[i] });
      }
      return matches;
    }

    // playMatch(home, away, isKnockout) → { hs, as, scorers, winner?, pens? }
    static _playKnockout(groups, comp, playMatch) {
      const winners = groups.map((g) => g.table[0] && g.table[0].code);
      const runners = groups.map((g) => g.table[1] && g.table[1].code);
      let current = this._seedKnockout(winners, runners);
      const rounds = [];
      let semiLosers = null;

      while (current.length) {
        for (const m of current) {
          const r = playMatch(m.home, m.away, true);
          m.hs = r.hs;
          m.as = r.as;
          m.scorers = r.scorers || [];
          m.winner = r.winner;
          m.pens = !!r.pens;
        }
        rounds.push({
          round: this._roundName(current.length),
          matches: current.map((m) => ({ ...m })),
        });
        if (current.length === 1) {
          comp.champion = current[0].winner;
          comp.runnerUp =
            current[0].winner === current[0].home
              ? current[0].away
              : current[0].home;
          break;
        }
        if (current.length === 2) {
          semiLosers = current.map((m) =>
            m.winner === m.home ? m.away : m.home,
          );
        }
        const adv = current.map((m) => m.winner);
        const next = [];
        for (let i = 0; i + 1 < adv.length; i += 2) {
          next.push({ home: adv[i], away: adv[i + 1] });
        }
        current = next;
      }

      if (semiLosers && semiLosers.length === 2) {
        const r = playMatch(semiLosers[0], semiLosers[1], true);
        comp.third = r.winner;
        rounds.push({
          round: "Third-place play-off",
          matches: [
            {
              home: semiLosers[0], away: semiLosers[1],
              hs: r.hs, as: r.as, scorers: r.scorers || [],
              winner: r.winner, pens: !!r.pens,
            },
          ],
        });
      }
      return rounds;
    }

    // ─── Top scorer (shared) ────────────────────────────────────────
    static _topScorer(comp) {
      const tally = new Map();
      const add = (matches) =>
        (matches || []).forEach((m) =>
          (m.scorers || []).forEach((s) => {
            const who = s.nation || s.club || "";
            const key = (s.name || "?") + "|" + who;
            const rec =
              tally.get(key) ||
              {
                name: s.name,
                nation: s.nation || null,
                club: s.club || null,
                flag: s.flag || null,
                goals: 0,
              };
            rec.goals++;
            tally.set(key, rec);
          }),
        );
      (comp.groups || []).forEach((g) => add(g.matches));
      (comp.knockout || []).forEach((r) => add(r.matches));
      let best = null;
      for (const rec of tally.values()) {
        if (!best || rec.goals > best.goals) best = rec;
      }
      return best;
    }

    // ─── Generic tournament core ────────────────────────────────────
    // fieldCodes: identifiers sorted strongest-first.
    // playMatch:  (home, away, isKnockout) → result object.
    static _runTournament(comp, fieldCodes, playMatch) {
      const fmt = this._format(comp.kind, fieldCodes.length);
      const teams = fieldCodes.slice(0, fmt.teamCount);
      comp.teams = teams.slice();
      comp.champion = null;
      comp.runnerUp = null;
      comp.third = null;

      if (teams.length < 4) {
        comp.groups = [];
        comp.knockout = [];
        comp.champion = teams[0] || null;
        comp.runnerUp = teams[1] || null;
        comp.topScorer = null;
        comp.status = "complete";
        return comp;
      }

      // Group stage — single round-robin within each group. Reuse the
      // pre-drawn group assignments (from lockClubField) when present
      // so the simulation honours the draw the user already saw on the
      // Competitions detail page. Otherwise draw fresh.
      const preGroups =
        Array.isArray(comp.groups) &&
        comp.groups.length === fmt.groupCount &&
        comp.groups.every((g) => Array.isArray(g.teamCodes) && g.teamCodes.length);
      const groups = preGroups
        ? comp.groups.map((g) => ({
            name: g.name,
            teamCodes: g.teamCodes.slice(),
            matches: [],
            table: [],
          }))
        : this._drawGroups(teams, fmt.groupCount);
      for (const g of groups) {
        g.matches = [];
        for (let i = 0; i < g.teamCodes.length; i++) {
          for (let j = i + 1; j < g.teamCodes.length; j++) {
            const r = playMatch(g.teamCodes[i], g.teamCodes[j], false);
            g.matches.push({
              home: g.teamCodes[i],
              away: g.teamCodes[j],
              hs: r.hs, as: r.as,
              scorers: r.scorers || [],
              winner: null, pens: false,
            });
          }
        }
        g.table = this._buildTable(g.teamCodes, g.matches);
      }
      comp.groups = groups.map((g) => ({
        name: g.name, teamCodes: g.teamCodes.slice(),
        table: g.table, matches: g.matches,
      }));

      // Knockout stage.
      if (fmt.groupCount === 1) {
        comp.knockout = [];
        comp.champion = groups[0].table[0] && groups[0].table[0].code;
        comp.runnerUp = groups[0].table[1] && groups[0].table[1].code;
      } else {
        comp.knockout = this._playKnockout(groups, comp, playMatch);
      }

      comp.topScorer = this._topScorer(comp);
      // Group match-by-match records are only needed to build the
      // tables and the top-scorer tally (both done above). The UI
      // shows group tables, never individual group fixtures — so drop
      // the matches to keep stored competitions compact.
      for (const g of comp.groups || []) delete g.matches;
      comp.status = "complete";
      return comp;
    }

    // ─── Nation entry point ─────────────────────────────────────────
    static _nationPlayMatch(ntsByCode, pool, date) {
      return (home, away, knockout) => {
        const m = {
          home, away,
          kind: knockout ? "final" : "qualifier",
          date: date || "",
          played: false, hs: null, as: null, scorers: [],
        };
        IntlEngine.simulateMatch(ntsByCode, m, pool);
        const res = { hs: m.hs, as: m.as, scorers: m.scorers || [] };
        if (knockout) {
          if (m.hs === m.as) {
            const h = ntsByCode.get(home);
            const a = ntsByCode.get(away);
            const pH =
              h && a
                ? 1 / (1 + Math.pow(10, (a.rating - h.rating) / 400))
                : 0.5;
            res.winner = Math.random() < pH ? home : away;
            res.pens = true;
          } else {
            res.winner = m.hs > m.as ? home : away;
            res.pens = false;
          }
        }
        return res;
      };
    }

    static simulate(comp, ntsByCode, pool) {
      const nts = [...ntsByCode.values()];
      const eligible = this.eligibleNations(nts, comp.scope);
      const playMatch = this._nationPlayMatch(ntsByCode, pool, comp.date);
      this._runTournament(comp, eligible.map((n) => n.code), playMatch);

      // Player of the tournament — the champion's standout player.
      comp.playerOfTournament = null;
      if (comp.champion) {
        const nt = ntsByCode.get(comp.champion);
        if (nt && typeof IntlEngine !== "undefined") {
          const elig = IntlEngine.collectEligible(pool, nt.name);
          const best = elig && elig[0] && elig[0].player;
          if (best) {
            comp.playerOfTournament = {
              name: best.name,
              flag: best.flag || nt.flag || null,
              team: nt.name,
            };
          }
        }
      }
      return comp;
    }

    // ─── Youth tournaments (SEA Games / Olympics / AFC U-23) ────────
    // Age-restricted national-team tournaments. Unlike the senior
    // nation competitions they are side-effect-free: they read youth
    // talent from the live player pool but never touch senior caps,
    // international goals or Elo ratings. The completed bracket — with
    // youth scorers — is the only output.

    // A nation's youth squad (players at or under `maxAge`), drawn
    // from the flattened player pool and sorted strongest-first.
    static _youthSquad(pool, ntName, maxAge) {
      if (!Array.isArray(pool) || !ntName) return [];
      return pool
        .filter(
          (w) =>
            w &&
            w.player &&
            w.player.nationality === ntName &&
            typeof w.player.age === "number" &&
            w.player.age <= maxAge,
        )
        .sort((a, b) => (b.player.overall || 0) - (a.player.overall || 0));
    }

    // Best-XI average overall of a nation's youth squad, blended with
    // a slice of the senior NT rating so strong footballing nations
    // still tend to field stronger youth sides even when a youth pool
    // is thin. Pure-rating fallback when no youth players are found.
    static _youthStrength(nt, squad) {
      const xi = (squad || []).slice(0, 11);
      const ratingPart = ((nt && nt.rating) || 1400) / 25;
      if (!xi.length) return ratingPart;
      const avg =
        xi.reduce((s, w) => s + (w.player.overall || 60), 0) / xi.length;
      return 0.6 * avg + 0.4 * ratingPart;
    }

    static _youthPlayMatch(ntsByCode, squads) {
      const bias = {
        ST: 6, CF: 6, LW: 4, RW: 4, CAM: 4, LM: 2, RM: 2, CM: 2,
        CDM: 1, CB: 1, LB: 1, RB: 1, LWB: 1, RWB: 1, GK: 0,
      };
      const pickScorer = (xi) => {
        if (!xi.length) return null;
        const weights = xi.map((w) => bias[w.player.position] ?? 1);
        const total = weights.reduce((s, x) => s + x, 0);
        if (total <= 0)
          return xi[Math.floor(Math.random() * xi.length)].player;
        let r = Math.random() * total;
        for (let i = 0; i < xi.length; i++) {
          r -= weights[i];
          if (r <= 0) return xi[i].player;
        }
        return xi[xi.length - 1].player;
      };
      return (home, away, knockout) => {
        const hNt = ntsByCode.get(home);
        const aNt = ntsByCode.get(away);
        const hSquad = squads.get(home) || [];
        const aSquad = squads.get(away) || [];
        const hStr = this._youthStrength(hNt, hSquad);
        const aStr = this._youthStrength(aNt, aSquad);
        const diff = (hStr - aStr) / 25;
        const hs = poisson(Math.max(0.2, 1.25 + 0.3 + diff));
        const as = poisson(Math.max(0.2, 1.25 - diff));
        const scorers = [];
        const credit = (squad, goals, code, nt) => {
          const xi = (squad || []).slice(0, 11);
          for (let i = 0; i < goals; i++) {
            const p = pickScorer(xi);
            if (p && p.name) {
              scorers.push({
                nation: code,
                name: p.name,
                flag: p.flag || (nt && nt.flag) || null,
              });
            }
          }
        };
        credit(hSquad, hs, home, hNt);
        credit(aSquad, as, away, aNt);
        const res = { hs, as, scorers };
        if (knockout) {
          if (hs === as) {
            let pH = 0.5 + (hStr - aStr) / 100;
            pH = Math.max(0.2, Math.min(0.8, pH));
            res.winner = Math.random() < pH ? home : away;
            res.pens = true;
          } else {
            res.winner = hs > as ? home : away;
            res.pens = false;
          }
        }
        return res;
      };
    }

    // Run an age-restricted national-team tournament for `scope`,
    // picking only players at or under `maxAge`. Side-effect-free.
    static _simulateYouthTournament(comp, ntsByCode, pool, scope, maxAge) {
      const nts = [...ntsByCode.values()];
      const eligible = this.eligibleNations(nts, scope);
      // Build each nation's youth squad once, up front.
      const squads = new Map();
      for (const nt of eligible) {
        squads.set(nt.code, this._youthSquad(pool, nt.name, maxAge));
      }
      const playMatch = this._youthPlayMatch(ntsByCode, squads);
      this._runTournament(comp, eligible.map((n) => n.code), playMatch);

      // Player of the tournament — the champion's standout youth player.
      comp.playerOfTournament = null;
      if (comp.champion) {
        const nt = ntsByCode.get(comp.champion);
        const squad = squads.get(comp.champion) || [];
        const best = squad[0] && squad[0].player;
        if (best) {
          comp.playerOfTournament = {
            name: best.name,
            flag: best.flag || (nt && nt.flag) || null,
            team: nt ? nt.name : comp.champion,
          };
        }
      }
      return comp;
    }

    // SEA Games — regional (SEA), men's U-22.
    static simulateSeaGames(comp, ntsByCode, pool) {
      return this._simulateYouthTournament(
        comp, ntsByCode, pool, "SEA", U22_MAX_AGE,
      );
    }

    // Olympic Games — global, men's U-23 (strict, no overage).
    static simulateOlympics(comp, ntsByCode, pool) {
      return this._simulateYouthTournament(
        comp, ntsByCode, pool, "GLOBAL", U23_MAX_AGE,
      );
    }

    // AFC U-23 Asian Cup — continental (AFC), men's U-23.
    static simulateYouthContinental(comp, ntsByCode, pool) {
      return this._simulateYouthTournament(
        comp, ntsByCode, pool, comp.scope, U23_MAX_AGE,
      );
    }

    // ─── Club entry point ───────────────────────────────────────────
    static _clubName(club) {
      return (club && (club.clubName || club.name)) || "Unknown club";
    }

    // Squad-quality rating: average overall of the best XI plus a
    // reputation premium. Counts the whole squad — marquee players
    // AND ghost (depth) players — so a club's full squad drives the
    // result. Empty squads fall back to reputation alone.
    static _clubStrength(club) {
      const rep = (club && club.reputation) || 3;
      const players = ((club && club.players) || []).filter(
        (p) => p && typeof p.overall === "number",
      );
      if (!players.length) return 56 + rep * 4;
      const top = players
        .slice()
        .sort((a, b) => (b.overall || 0) - (a.overall || 0))
        .slice(0, 11);
      const avg =
        top.reduce((s, p) => s + (p.overall || 60), 0) / top.length;
      return avg + rep * 1.5;
    }

    static _pickClubScorer(club) {
      const players = ((club && club.players) || []).filter(
        (p) => p && !p.isGhost,
      );
      if (!players.length) return null;
      const bias = {
        ST: 6, CF: 6, LW: 4, RW: 4, CAM: 4, LM: 2, RM: 2, CM: 2,
        CDM: 1, CB: 1, LB: 1, RB: 1, LWB: 1, RWB: 1, GK: 0,
      };
      const weights = players.map(
        (p) => (bias[p.position] ?? 1) * (0.5 + (p.overall || 60) / 100),
      );
      const total = weights.reduce((s, x) => s + x, 0);
      if (total <= 0) {
        return players[Math.floor(Math.random() * players.length)];
      }
      let r = Math.random() * total;
      for (let i = 0; i < players.length; i++) {
        r -= weights[i];
        if (r <= 0) return players[i];
      }
      return players[players.length - 1];
    }

    // Self-contained result simulation for a club match.
    static _simClubMatch(homeClub, awayClub, homeName, awayName, knockout) {
      const hStr = this._clubStrength(homeClub);
      const aStr = this._clubStrength(awayClub);
      const base = 1.35;
      const homeBoost = 0.35;
      const diff = (hStr - aStr) / 12;
      const hs = poisson(Math.max(0.2, base + homeBoost + diff));
      const as = poisson(Math.max(0.2, base - diff));
      const scorers = [];
      const attribute = (club, name, goals) => {
        for (let i = 0; i < goals; i++) {
          // _pickClubScorer only returns named (marquee) players —
          // depth/ghost players have no name, so their goals go
          // uncredited rather than showing a blank scorer.
          const p = this._pickClubScorer(club);
          if (p && p.name) {
            scorers.push({ name: p.name, club: name, flag: p.flag || null });
          }
        }
      };
      attribute(homeClub, homeName, hs);
      attribute(awayClub, awayName, as);
      const res = { hs, as, scorers };
      if (knockout) {
        if (hs === as) {
          // Penalty shootout — close to a coin flip even for mismatches.
          let pH = 0.5 + (hStr - aStr) / 100;
          pH = Math.max(0.2, Math.min(0.8, pH));
          res.winner = Math.random() < pH ? homeName : awayName;
          res.pens = true;
        } else {
          res.winner = hs > as ? homeName : awayName;
          res.pens = false;
        }
      }
      return res;
    }

    // Pick the field for a club competition: the user's domestic
    // league contributes its top finishers (by standings), the rest
    // of the world qualifies on squad strength.
    static _qualifyClubs(comp, ctx) {
      const { league, worldClubs, confByCountry, userCountry, userConf } = ctx;
      const scope = comp.scope;
      const isSEA = scope === "SEA";

      const worldEligible = (c) => {
        const country = c && c.country;
        if (!country) return false;
        return isSEA
          ? SEA_CODES.includes(country)
          : confByCountry.get(country) === scope;
      };
      const leagueEligible = isSEA
        ? SEA_CODES.includes(userCountry)
        : userConf === scope;

      // User-league qualifiers — by current standings.
      let userQ = [];
      if (leagueEligible && Array.isArray(league)) {
        const sorted = league.slice().sort(
          (a, b) =>
            (b.points || 0) - (a.points || 0) ||
            ((b.goalsFor || 0) - (b.goalsAgainst || 0)) -
              ((a.goalsFor || 0) - (a.goalsAgainst || 0)) ||
            this._clubStrength(b) - this._clubStrength(a),
        );
        userQ = sorted.slice(0, isSEA ? 4 : 3);
      }

      // Rest of the world — by squad strength.
      let worldQ = (worldClubs || [])
        .filter(worldEligible)
        .slice()
        .sort((a, b) => this._clubStrength(b) - this._clubStrength(a));

      // For SEA-regional, reorder worldQ so every non-user SEA nation
      // gets its STRONGEST club at the front of the queue. This way the
      // 12 non-league slots distribute as: 1 per non-user SEA nation
      // (10 nations × 1 = 10), then 2 wildcards from the strongest
      // remaining clubs. Without this, a few high-strength clubs from
      // 2-3 nations would monopolise the field and most SEA countries
      // would get no representative at all.
      if (isSEA) {
        const byCountry = new Map();
        for (const c of worldQ) {
          const cc = c && c.country;
          if (!cc) continue;
          if (!byCountry.has(cc)) byCountry.set(cc, []);
          byCountry.get(cc).push(c);
        }
        const nationReps = [];
        const overflow = [];
        for (const [, clubs] of byCountry) {
          if (clubs.length) nationReps.push(clubs[0]);
          for (let i = 1; i < clubs.length; i++) overflow.push(clubs[i]);
        }
        nationReps.sort((a, b) => this._clubStrength(b) - this._clubStrength(a));
        overflow.sort((a, b) => this._clubStrength(b) - this._clubStrength(a));
        worldQ = nationReps.concat(overflow);
      }

      const fmt = this._format(comp.kind, userQ.length + worldQ.length);
      const remaining = Math.max(0, fmt.teamCount - userQ.length);
      let field = userQ.concat(worldQ.slice(0, remaining));

      // Dedupe by display name (guards against synthetic-club name
      // collisions, which would corrupt the group tables).
      const seen = new Set();
      field = field.filter((c) => {
        const nm = this._clubName(c);
        if (seen.has(nm)) return false;
        seen.add(nm);
        return true;
      });

      field.sort((a, b) => this._clubStrength(b) - this._clubStrength(a));
      return field;
    }

    static _clubResult(comp, name) {
      if (comp.champion === name) return "Champions";
      if (comp.runnerUp === name) return "Runners-up";
      if (comp.third === name) return "Third place";
      let lastRound = null;
      for (const r of comp.knockout || []) {
        if (r.round === "Third-place play-off") continue;
        if ((r.matches || []).some((m) => m.home === name || m.away === name)) {
          lastRound = r.round;
        }
      }
      if (lastRound) return "Eliminated in the " + lastRound;
      const inGroups = (comp.groups || []).some((g) =>
        (g.table || []).some((row) => row.code === name),
      );
      return inGroups ? "Group stage" : "Did not qualify";
    }

    static _bestClubPlayer(club) {
      const ps = ((club && club.players) || []).filter(
        (p) => p && !p.isGhost && typeof p.overall === "number",
      );
      if (!ps.length) return null;
      return ps.slice().sort((a, b) => (b.overall || 0) - (a.overall || 0))[0];
    }

    // Run a club tournament from a ready-made field of club objects.
    // Shared by simulateClubComp and simulateClubWorldCup.
    static _runClubFromField(comp, field, ctx) {
      // Dedupe by display name (guards synthetic-club collisions).
      const seen = new Set();
      field = field.filter((c) => {
        const nm = this._clubName(c);
        if (!c || seen.has(nm)) return false;
        seen.add(nm);
        return true;
      });
      field.sort((a, b) => this._clubStrength(b) - this._clubStrength(a));

      const clubsByName = new Map();
      comp.clubMeta = {};
      const flagByCountry = ctx.flagByCountry || new Map();
      const league = ctx.league;
      for (const c of field) {
        const nm = this._clubName(c);
        clubsByName.set(nm, c);
        const fromUserLeague =
          c.isUserClub || (Array.isArray(league) && league.indexOf(c) !== -1);
        const country = fromUserLeague ? ctx.userCountry : c.country;
        comp.clubMeta[nm] = {
          country: country || null,
          flag: (country && flagByCountry.get(country)) || null,
        };
      }

      const playMatch = (home, away, knockout) =>
        this._simClubMatch(
          clubsByName.get(home),
          clubsByName.get(away),
          home, away, knockout,
        );
      this._runTournament(comp, field.map((c) => this._clubName(c)), playMatch);

      // How far the user's own club got — for news + UI.
      const userClub = field.find((c) => c && c.isUserClub);
      comp.userClub = userClub
        ? {
            name: this._clubName(userClub),
            result: this._clubResult(comp, this._clubName(userClub)),
          }
        : null;

      // Player of the tournament — the champion's standout player.
      const champClub = clubsByName.get(comp.champion);
      const best = champClub ? this._bestClubPlayer(champClub) : null;
      comp.playerOfTournament = best
        ? {
            name: best.name,
            flag: best.flag || null,
            team: comp.champion,
          }
        : null;
      return comp;
    }

    // Lock the qualified field on a club competition AHEAD of time
    // (typically at season transition). Stores comp.fieldNames as the
    // ordered list of qualified club names and a clubMeta map of
    // {country, flag} per name so the Competitions detail page can show
    // the field with flags before the comp simulates. Used by
    // FootballSimulator._lockSeasonClubCompFields so the user can see
    // who qualified for the Champions League the moment the new season
    // starts, not the day the tournament fires.
    static lockClubField(comp, ctx) {
      if (!comp || comp.entity !== "club") return null;
      const field = this._qualifyClubs(comp, ctx);
      const seen = new Set();
      const uniqField = field.filter((c) => {
        const nm = this._clubName(c);
        if (!c || seen.has(nm)) return false;
        seen.add(nm);
        return true;
      });
      uniqField.sort((a, b) => this._clubStrength(b) - this._clubStrength(a));
      const flagByCountry = (ctx && ctx.flagByCountry) || new Map();
      const league = ctx && ctx.league;
      comp.fieldNames = uniqField.map((c) => this._clubName(c));
      comp.clubMeta = {};
      for (const c of uniqField) {
        const nm = this._clubName(c);
        const fromUserLeague =
          c.isUserClub ||
          (Array.isArray(league) && league.indexOf(c) !== -1);
        const country = fromUserLeague ? ctx.userCountry : c.country;
        comp.clubMeta[nm] = {
          country: country || null,
          flag: (country && flagByCountry.get(country)) || null,
        };
      }
      comp.fieldLockedAt = (ctx && ctx.today) || null;

      // ── PRE-DRAW the groups + knockout bracket structure ─────────
      // Now that the field is set, immediately do the group draw and
      // build the knockout bracket as seed-placeholders (Winner Group
      // A, Runner-up Group B, …). The user can see the full draw on
      // the detail page before the comp fires. The simulator reuses
      // these stored groups/knockout when the comp date arrives.
      const fmt = this._format(comp.kind, comp.fieldNames.length);
      const teams = comp.fieldNames.slice(0, fmt.teamCount);
      if (teams.length >= 4) {
        const groups = this._drawGroups(teams, fmt.groupCount);
        comp.groups = groups.map((g) => ({
          name: g.name,
          teamCodes: g.teamCodes.slice(),
          table: [],
        }));
        comp.knockout = this._buildKnockoutSkeleton(fmt.groupCount);
        comp.teams = teams.slice();
      } else {
        // Fewer than 4 teams — knockout-free fallback. The simulator
        // already handles this case; no draw to pre-show.
        comp.groups = [];
        comp.knockout = [];
        comp.teams = teams.slice();
      }
      comp.drawLockedAt = (ctx && ctx.today) || null;

      return comp.fieldNames;
    }

    // Skeleton bracket — knockout match-ups expressed as seed
    // placeholders ("1A" = Winner Group A; "2C" = Runner-up Group C).
    // Filled in with real team codes at simulation time when the
    // group standings exist. The shape mirrors the existing comp.knockout
    // structure: an array of rounds, each with a `matches` list. We
    // include `home: { seed: '1A' }, away: { seed: '2B' }` placeholders
    // and a `placeholder: true` flag the renderer can read.
    static _buildKnockoutSkeleton(groupCount) {
      if (groupCount < 2) return [];
      // QF pairings for 4-group brackets: 1A v 2B, 1B v 2A, 1C v 2D,
      // 1D v 2C. For 2-group brackets the knockout starts at SF: 1A v
      // 2B, 1B v 2A. Larger / smaller brackets fall back to a
      // generic "Round of N" shape.
      const seedLabel = (rank, group) => `${rank}${group}`;
      const groupName = (i) => String.fromCharCode(65 + i);
      const placeholder = (h, a) => ({
        home: { seed: h }, away: { seed: a }, hs: null, as: null,
        winner: null, pens: false, scorers: [], placeholder: true,
      });
      const rounds = [];
      if (groupCount === 4) {
        rounds.push({
          round: "Quarter-finals",
          matches: [
            placeholder(seedLabel(1, "A"), seedLabel(2, "B")),
            placeholder(seedLabel(1, "B"), seedLabel(2, "A")),
            placeholder(seedLabel(1, "C"), seedLabel(2, "D")),
            placeholder(seedLabel(1, "D"), seedLabel(2, "C")),
          ],
        });
        rounds.push({
          round: "Semi-finals",
          matches: [
            placeholder("QF1 winner", "QF3 winner"),
            placeholder("QF2 winner", "QF4 winner"),
          ],
        });
        rounds.push({
          round: "Third-place play-off",
          matches: [placeholder("SF1 loser", "SF2 loser")],
        });
        rounds.push({
          round: "Final",
          matches: [placeholder("SF1 winner", "SF2 winner")],
        });
      } else if (groupCount === 2) {
        rounds.push({
          round: "Semi-finals",
          matches: [
            placeholder(seedLabel(1, "A"), seedLabel(2, "B")),
            placeholder(seedLabel(1, "B"), seedLabel(2, "A")),
          ],
        });
        rounds.push({
          round: "Third-place play-off",
          matches: [placeholder("SF1 loser", "SF2 loser")],
        });
        rounds.push({
          round: "Final",
          matches: [placeholder("SF1 winner", "SF2 winner")],
        });
      } else {
        // 8 groups (32-team World Cup) or other shapes — give a
        // generic top-level placeholder list. The simulator builds
        // the real bracket at sim time.
        const initial = groupCount; // number of round-of-2N matches
        const matches = [];
        for (let i = 0; i < initial; i++) {
          matches.push(
            placeholder(
              seedLabel(1, groupName(i)),
              seedLabel(2, groupName((i + 1) % initial)),
            ),
          );
        }
        rounds.push({
          round: "Round of " + initial * 2,
          matches,
        });
      }
      return rounds;
    }

    // Resolve comp.fieldNames back to live club objects via league +
    // worldClubs. Returns null if no field has been locked yet (caller
    // should fall through to _qualifyClubs). Used by simulateClubComp
    // so the simulation uses the SAME field that was promised to the
    // user at season transition.
    static resolveClubField(comp, ctx) {
      if (!comp || !Array.isArray(comp.fieldNames) || !comp.fieldNames.length) {
        return null;
      }
      const all = [].concat(ctx.league || [], ctx.worldClubs || []);
      const byName = new Map();
      for (const c of all) byName.set(this._clubName(c), c);
      const out = [];
      for (const nm of comp.fieldNames) {
        const club = byName.get(nm);
        if (club) out.push(club);
      }
      return out;
    }

    static simulateClubComp(comp, ctx) {
      // Prefer the pre-locked field (set at season transition) so the
      // result honours the qualifiers shown to the user. Falls back to
      // live qualification for legacy comps and for the Club World Cup
      // path (which builds its field from this year's other comps).
      const locked = this.resolveClubField(comp, ctx);
      const field = locked && locked.length
        ? locked
        : this._qualifyClubs(comp, ctx);
      return this._runClubFromField(comp, field, ctx);
    }

    // FIFA Club World Cup — the six continental club champions of the
    // same year (topped up with the strongest runners-up to make a
    // clean eight-team field) play a knockout for the global title.
    static simulateClubWorldCup(comp, ctx) {
      const comps = ctx.comps || [];
      const feeders = comps.filter(
        (c) =>
          c.entity === "club" &&
          c.kind === "continental" &&
          c.year === comp.year &&
          c.status === "complete",
      );
      const all = [].concat(ctx.league || [], ctx.worldClubs || []);
      const byName = new Map();
      for (const c of all) byName.set(this._clubName(c), c);
      const pick = (names) =>
        (names || []).map((n) => byName.get(n)).filter(Boolean);

      const field = pick(feeders.map((c) => c.champion));
      const fillers = pick(feeders.map((c) => c.runnerUp))
        .filter((c) => field.indexOf(c) === -1)
        .sort((a, b) => this._clubStrength(b) - this._clubStrength(a));
      while (field.length < 8 && fillers.length) field.push(fillers.shift());

      return this._runClubFromField(comp, field, ctx);
    }

    // ─── Trophy art ───────────────────────────────────────────────
    static _trophyStyle(comp) {
      const key =
        `${(comp && comp.entity) || "nation"}|` +
        `${(comp && comp.kind) || "continental"}|` +
        `${(comp && comp.scope) || "GLOBAL"}`;
      return TROPHY_MAP[key] || { shape: "cup", metal: "gold", accent: "#4DA3FF" };
    }

    // Body markup (stem + trophy shape) for trophySVG.
    static _trophyBody(shape, st, M, A, u) {
      const m = `url(#m${u})`;
      const v = `url(#v${u})`;
      const o = `url(#o${u})`;
      const g = `url(#g${u})`;
      const dk = M.lo;
      const spark = (x, y, r) =>
        `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity="0.9"/>`;
      const stem = (yTop) =>
        `<path d="M44 90 C 43 ${yTop + 6}, 46 ${yTop}, 50 ${yTop} ` +
        `C 54 ${yTop}, 57 ${yTop + 6}, 56 90 Z" fill="${m}" ` +
        `stroke="${dk}" stroke-width="0.6"/>` +
        `<ellipse cx="50" cy="90" rx="9" ry="3" fill="${v}"/>`;

      if (shape === "globe") {
        const ring = st.ring
          ? `<ellipse cx="50" cy="40" rx="33" ry="12.5" fill="none" ` +
            `stroke="${m}" stroke-width="4" ` +
            `transform="rotate(-20 50 40)"/>`
          : "";
        return (
          stem(64) +
          `<ellipse cx="50" cy="65" rx="11" ry="4" fill="${m}" ` +
          `stroke="${dk}" stroke-width="0.6"/>` +
          `<circle cx="50" cy="40" r="23" fill="${o}" ` +
          `stroke="${dk}" stroke-width="0.9"/>` +
          `<ellipse cx="50" cy="40" rx="23" ry="7.6" fill="none" ` +
          `stroke="${dk}" stroke-width="0.7" opacity="0.55"/>` +
          `<ellipse cx="50" cy="40" rx="14" ry="23" fill="none" ` +
          `stroke="${dk}" stroke-width="0.7" opacity="0.55"/>` +
          `<ellipse cx="50" cy="40" rx="5" ry="23" fill="none" ` +
          `stroke="${dk}" stroke-width="0.7" opacity="0.55"/>` +
          ring +
          `<ellipse cx="42" cy="31" rx="7" ry="5" fill="#fff" opacity="0.45"/>` +
          spark(43, 29, 1.7)
        );
      }
      if (shape === "chalice") {
        return (
          stem(62) +
          `<ellipse cx="50" cy="63" rx="9" ry="3.4" fill="${m}" ` +
          `stroke="${dk}" stroke-width="0.6"/>` +
          `<path d="M37 24 C 28 24, 27 36, 35 38" fill="none" ` +
          `stroke="${m}" stroke-width="3.4" stroke-linecap="round"/>` +
          `<path d="M63 24 C 72 24, 73 36, 65 38" fill="none" ` +
          `stroke="${m}" stroke-width="3.4" stroke-linecap="round"/>` +
          `<path d="M36 20 C 37 46, 43 63, 50 63 C 57 63, 63 46, 64 20 Z" ` +
          `fill="${m}" stroke="${dk}" stroke-width="0.8"/>` +
          `<ellipse cx="50" cy="20" rx="14.3" ry="4.4" fill="${v}" ` +
          `stroke="${dk}" stroke-width="0.8"/>` +
          `<ellipse cx="50" cy="20" rx="10" ry="2.6" fill="#000" opacity="0.28"/>` +
          `<path d="M42 24 C 40 40, 43 54, 47 60" fill="none" ` +
          `stroke="#fff" stroke-opacity="0.4" stroke-width="2.6" ` +
          `stroke-linecap="round"/>` +
          `<circle cx="50" cy="38" r="5" fill="${g}" ` +
          `stroke="${dk}" stroke-width="0.5"/>` +
          spark(48.4, 36.4, 1.3)
        );
      }
      if (shape === "star") {
        return (
          stem(62) +
          `<ellipse cx="50" cy="63" rx="9" ry="3.4" fill="${m}" ` +
          `stroke="${dk}" stroke-width="0.6"/>` +
          `<path d="${starPath(50, 38, 26, 11)}" fill="${m}" ` +
          `stroke="${dk}" stroke-width="1" stroke-linejoin="round"/>` +
          `<path d="${starPath(50, 38, 14, 6)}" fill="#fff" opacity="0.16"/>` +
          `<circle cx="50" cy="38" r="6.2" fill="${g}" ` +
          `stroke="${dk}" stroke-width="0.5"/>` +
          spark(48, 36, 1.6)
        );
      }
      if (shape === "shield") {
        return (
          stem(72) +
          `<ellipse cx="50" cy="73" rx="10" ry="3.6" fill="${m}" ` +
          `stroke="${dk}" stroke-width="0.6"/>` +
          `<path d="M31 16 L69 16 L69 42 C 69 60, 60 70, 50 75 ` +
          `C 40 70, 31 60, 31 42 Z" fill="${v}" ` +
          `stroke="${dk}" stroke-width="1"/>` +
          `<path d="M38 22 L62 22 L62 42 C 62 55, 56 63, 50 67 ` +
          `C 44 63, 38 55, 38 42 Z" fill="${g}" opacity="0.92"/>` +
          `<path d="${starPath(50, 42, 9, 4)}" fill="${m}" ` +
          `stroke="${dk}" stroke-width="0.5" stroke-linejoin="round"/>` +
          `<path d="M34 19 C 40 32, 41 52, 49 69" fill="none" ` +
          `stroke="#fff" stroke-opacity="0.3" stroke-width="3" ` +
          `stroke-linecap="round"/>` +
          spark(40, 25, 1.7)
        );
      }
      // default: classic two-handled cup
      return (
        stem(74) +
        `<path d="M31 38 C 15 40, 15 60, 33 57" fill="none" ` +
        `stroke="${m}" stroke-width="6" stroke-linecap="round"/>` +
        `<path d="M69 38 C 85 40, 85 60, 67 57" fill="none" ` +
        `stroke="${m}" stroke-width="6" stroke-linecap="round"/>` +
        `<path d="M30 33 C 31 60, 39 75, 50 75 C 61 75, 69 60, 70 33 Z" ` +
        `fill="${m}" stroke="${dk}" stroke-width="0.8"/>` +
        `<ellipse cx="50" cy="33" rx="20.5" ry="5.6" fill="${v}" ` +
        `stroke="${dk}" stroke-width="0.8"/>` +
        `<ellipse cx="50" cy="33" rx="15.5" ry="3.4" fill="#000" opacity="0.28"/>` +
        `<path d="M38 38 C 36 54, 40 67, 46 72" fill="none" ` +
        `stroke="#fff" stroke-opacity="0.42" stroke-width="3.2" ` +
        `stroke-linecap="round"/>` +
        `<circle cx="50" cy="48" r="6" fill="${g}" ` +
        `stroke="${dk}" stroke-width="0.5"/>` +
        spark(48, 46, 1.5)
      );
    }

    // A self-contained <svg> trophy for a competition. `size` is the
    // pixel width; height is 1.2x. Original artwork — no real trophy
    // is reproduced.
    static trophySVG(comp, size) {
      const st = this._trophyStyle(comp || {});
      const M = TROPHY_METALS[st.metal] || TROPHY_METALS.gold;
      const A = st.accent || "#4DA3FF";
      CompetitionEngine._trophyUID = (CompetitionEngine._trophyUID || 0) + 1;
      // Prefixed so the gradient ids can't collide with other DOM ids.
      const u = "ct" + CompetitionEngine._trophyUID;
      const w = Math.max(12, Math.round(size || 96));
      const h = Math.round(w * 1.2);
      const dk = M.lo;

      const defs =
        `<defs>` +
        `<linearGradient id="m${u}" x1="0" y1="0" x2="1" y2="0">` +
        `<stop offset="0" stop-color="${M.lo}"/>` +
        `<stop offset="0.26" stop-color="${M.mid}"/>` +
        `<stop offset="0.45" stop-color="${M.hi}"/>` +
        `<stop offset="0.58" stop-color="${M.rim}"/>` +
        `<stop offset="0.8" stop-color="${M.mid}"/>` +
        `<stop offset="1" stop-color="${M.lo}"/>` +
        `</linearGradient>` +
        `<linearGradient id="v${u}" x1="0" y1="0" x2="0" y2="1">` +
        `<stop offset="0" stop-color="${M.rim}"/>` +
        `<stop offset="0.55" stop-color="${M.mid}"/>` +
        `<stop offset="1" stop-color="${M.lo}"/>` +
        `</linearGradient>` +
        `<radialGradient id="o${u}" cx="0.35" cy="0.3" r="0.92">` +
        `<stop offset="0" stop-color="${M.hi}"/>` +
        `<stop offset="0.55" stop-color="${M.mid}"/>` +
        `<stop offset="1" stop-color="${M.lo}"/>` +
        `</radialGradient>` +
        `<radialGradient id="g${u}" cx="0.38" cy="0.3" r="0.9">` +
        `<stop offset="0" stop-color="#ffffff"/>` +
        `<stop offset="0.42" stop-color="${A}"/>` +
        `<stop offset="1" stop-color="${A}" stop-opacity="0.45"/>` +
        `</radialGradient>` +
        `</defs>`;

      const shadow =
        `<ellipse cx="50" cy="115" rx="31" ry="5" fill="#000" opacity="0.4"/>`;
      const base =
        `<path d="M27 114 L73 114 L68 99 L32 99 Z" fill="url(#v${u})" ` +
        `stroke="${dk}" stroke-width="0.7"/>` +
        `<rect x="33.5" y="99.5" width="33" height="7" rx="1.7" ` +
        `fill="url(#g${u})"/>` +
        `<path d="M39 99 L61 99 L59 90 L41 90 Z" fill="url(#v${u})" ` +
        `stroke="${dk}" stroke-width="0.7"/>`;

      return (
        `<svg viewBox="0 0 100 120" width="${w}" height="${h}" ` +
        `xmlns="http://www.w3.org/2000/svg" class="comp-trophy-svg">` +
        defs +
        shadow +
        this._trophyBody(st.shape, st, M, A, u) +
        base +
        `</svg>`
      );
    }
  }

  CompetitionEngine._trophyUID = 0;
  CompetitionEngine.SEA_CODES = SEA_CODES;
  CompetitionEngine.CONTINENTAL = CONTINENTAL;
  CompetitionEngine.CLUB_CONTINENTAL = CLUB_CONTINENTAL;

  if (typeof window !== "undefined") window.CompetitionEngine = CompetitionEngine;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = CompetitionEngine;
  }
})();
