/* ============================================================================
 * seed-demo.js — insert a demo multiworld league so run-fixtures.js has work.
 *
 * Creates (idempotently): two TEST auth users, one league, two entries with
 * synthesised rosters, and ONE fixture scheduled in the past (so it's "due").
 * Then `node --env-file=.env server/run-fixtures.js` will simulate it.
 *
 *   node --env-file=.env server/seed-demo.js
 *
 * Uses the SERVICE ROLE key (creates users + writes fixtures — both server-only
 * operations). The two demo users are demo-a@fsim.test / demo-b@fsim.test; you
 * can delete them from the dashboard (Authentication → Users) anytime.
 * ========================================================================== */
'use strict';

const { createClient } = require('@supabase/supabase-js');
const { synthTeam } = require('./sim-match.js');

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL || !KEY) { console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }
const db = createClient(URL, KEY, { auth: { persistSession: false } });

// Find a user by email or create one. Returns the user id.
async function ensureUser(email) {
  const { data: list } = await db.auth.admin.listUsers();
  const found = list?.users?.find(u => u.email === email);
  if (found) return found.id;
  const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true });
  if (error) throw error;
  return data.user.id;
}

// Build a plain roster (array of player objects) for jsonb storage.
function roster(bias) {
  return synthTeam(0, bias, Math.random).onField;
}

async function main() {
  const homeOwner = await ensureUser('demo-a@fsim.test');
  const awayOwner = await ensureUser('demo-b@fsim.test');

  // League
  const { data: league, error: le } = await db.from('mw_leagues')
    .insert({ name: 'Demo Multiworld Cup', season: 1, status: 'running',
              starts_at: new Date().toISOString() })
    .select().single();
  if (le) throw le;

  // Two entries (frozen roster snapshots + tactics)
  const tacHome = { mentality: 'attacking', passing: 'short', closingDown: 'standard' };
  const tacAway = { mentality: 'normal', passing: 'mixed', counterAttack: 'yes' };
  const { data: entries, error: ee } = await db.from('mw_entries').insert([
    { league_id: league.id, owner: homeOwner, club_name: 'Aurora FC',   roster: roster(5), tactics: tacHome },
    { league_id: league.id, owner: awayOwner, club_name: 'Borealis SC', roster: roster(0), tactics: tacAway },
  ]).select();
  if (ee) throw ee;
  const [home, away] = entries;

  // One fixture, scheduled 1 minute in the PAST → immediately due.
  const { data: fx, error: fe } = await db.from('mw_fixtures').insert({
    league_id: league.id, round: 1,
    home_entry: home.id, away_entry: away.id,
    scheduled_at: new Date(Date.now() - 60_000).toISOString(),
    status: 'scheduled',
  }).select().single();
  if (fe) throw fe;

  console.log('Seeded demo league:');
  console.log(`  league  ${league.id}  "${league.name}"`);
  console.log(`  ${home.club_name}  vs  ${away.club_name}`);
  console.log(`  fixture ${fx.id}  (due now)`);
  console.log('\nNow run:  node --env-file=.env server/run-fixtures.js');
}

main().then(() => process.exit(0)).catch(e => { console.error(e.message || e); process.exit(1); });
