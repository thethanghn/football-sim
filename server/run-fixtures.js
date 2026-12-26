/* ============================================================================
 * run-fixtures.js — the multiworld MATCH-DAY WORKER (service_role).
 *
 * Finds due multiworld fixtures, simulates each ONCE on the server with a
 * deterministic seed, writes the result + replay stream, marks the fixture
 * played, and recomputes the league table. Because it authenticates with the
 * SERVICE ROLE key (which bypasses RLS), it is the ONLY writer of results —
 * clients can read but never forge them.
 *
 * RUN
 *   SUPABASE_URL=...  SUPABASE_SERVICE_ROLE_KEY=...  node server/run-fixtures.js
 *
 * SCHEDULE (pick one)
 *   * external cron / GitHub Actions calling this script every N minutes, or
 *   * Supabase pg_cron → a thin Edge Function that triggers this logic.
 *
 * DEPENDENCY:  npm i @supabase/supabase-js
 * NOTE: untested against a live DB from here (no project keys in this repo).
 *       The sim core it calls IS proven — see server/sim-match.test.cjs.
 * ========================================================================== */
'use strict';

const { createClient } = require('@supabase/supabase-js');
const { simulateMatch } = require('./sim-match.js');

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL || !KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}
const db = createClient(URL, KEY, { auth: { persistSession: false } });

// Derive a stable integer seed from the fixture uuid so a rerun reproduces the
// SAME match (idempotent — the unique(fixture_id) on mw_results also guards it).
function seedFromId(uuid) {
  let h = 0x811c9dc5;
  for (const ch of String(uuid)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

async function runDueFixtures() {
  const nowIso = new Date().toISOString();
  const { data: fixtures, error } = await db
    .from('mw_fixtures')
    .select('id, league_id, home_entry, away_entry')
    .eq('status', 'scheduled')
    .lte('scheduled_at', nowIso)
    .limit(50);
  if (error) throw error;
  if (!fixtures?.length) { console.log('no due fixtures'); return; }

  for (const fx of fixtures) {
    try { await playFixture(fx); }
    catch (e) { console.error(`fixture ${fx.id} failed:`, e.message); }
  }
}

async function playFixture(fx) {
  const { data: entries, error } = await db
    .from('mw_entries')
    .select('id, club_name, roster, tactics')
    .in('id', [fx.home_entry, fx.away_entry]);
  if (error) throw error;
  const home = entries.find(e => e.id === fx.home_entry);
  const away = entries.find(e => e.id === fx.away_entry);
  if (!home || !away) throw new Error('missing entry roster');

  const seed = seedFromId(fx.id);
  const r = simulateMatch({
    home: { id: home.id, onField: home.roster },
    away: { id: away.id, onField: away.roster },
    homeTactics: home.tactics,
    awayTactics: away.tactics,
    seed,
  });

  // Persist result (idempotent via unique(fixture_id)) + mark fixture played.
  const { error: insErr } = await db.from('mw_results').insert({
    fixture_id: fx.id,
    league_id: fx.league_id,
    home_goals: r.score.home,
    away_goals: r.score.away,
    seed,
    events: r.commentary,
  });
  if (insErr && insErr.code !== '23505') throw insErr;  // ignore duplicate
  await db.from('mw_fixtures').update({ status: 'played' }).eq('id', fx.id);

  console.log(`${home.club_name} ${r.score.home}-${r.score.away} ${away.club_name}  (seed ${seed})`);
  await recomputeStandings(fx.league_id);
}

// Recompute the league table from all played results. Cheap for a 10–20 club
// league; swap for an incremental update if leagues get large.
async function recomputeStandings(leagueId) {
  const { data: fixtures } = await db
    .from('mw_fixtures')
    .select('id, home_entry, away_entry, mw_results(home_goals, away_goals)')
    .eq('league_id', leagueId)
    .eq('status', 'played');
  const table = {};
  const row = id => (table[id] ||= { entry: id, P: 0, W: 0, D: 0, L: 0, GF: 0, GA: 0, Pts: 0 });
  for (const fx of fixtures || []) {
    const res = fx.mw_results?.[0]; if (!res) continue;
    const h = row(fx.home_entry), a = row(fx.away_entry);
    h.P++; a.P++; h.GF += res.home_goals; h.GA += res.away_goals;
    a.GF += res.away_goals; a.GA += res.home_goals;
    if (res.home_goals > res.away_goals)      { h.W++; a.L++; h.Pts += 3; }
    else if (res.home_goals < res.away_goals) { a.W++; h.L++; a.Pts += 3; }
    else                                      { h.D++; a.D++; h.Pts++; a.Pts++; }
  }
  // Persisted standings could live in an mw_standings table; kept computed here.
  return Object.values(table).sort((x, y) => y.Pts - x.Pts || (y.GF - y.GA) - (x.GF - x.GA));
}

runDueFixtures().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
