-- ============================================================================
-- 0001_multiworld.sql — per-user private worlds + shared multiworld leagues.
--
-- MODEL
--   * Every user generates their OWN world (their single-player career): their
--     league, clubs, players, calendar. These are PRIVATE — isolated by
--     Row-Level Security scoped to auth.uid(). This is the "separate database
--     per user" feeling WITHOUT a physical DB-per-user (which doesn't scale).
--   * A user's OWN club can also enter SHARED "multiworld" leagues, where clubs
--     from many different worlds compete. Matches there are simulated
--     SERVER-SIDE (service_role) and are trustable/cheat-safe.
--
-- KEY DECISIONS ENCODED HERE
--   1. Globally-unique ids everywhere (uuid / text base36) — two worlds can
--      NEVER collide when their clubs meet (mirrors the app's v2 player-id fix).
--   2. Private tables: full RLS to the owner. A user cannot read another world.
--   3. Multiworld tables: participants may READ; only the server (service_role,
--      which bypasses RLS) may WRITE results — so scores can't be forged.
--   4. A multiworld league keeps its OWN calendar (mw_fixtures.scheduled_at),
--      independent of any private world's clock, because worlds run at
--      different in-game dates.
--   5. Squad SNAPSHOT at join (mw_entries.roster jsonb): a shared season is
--      simulated from the roster as it was when the club joined, so home-world
--      transfers/training don't destabilise the league mid-competition.
-- ============================================================================

-- Needed for gen_random_uuid()
create extension if not exists pgcrypto;

-- ── helper: updated_at trigger ──────────────────────────────────────────────
create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- ════════════════════════════════════════════════════════════════════════════
-- PRIVATE WORLD (RLS: owner only)
-- ════════════════════════════════════════════════════════════════════════════

-- One row per user's world/career.
create table worlds (
  id            uuid primary key default gen_random_uuid(),
  owner         uuid not null references auth.users(id) on delete cascade,
  name          text not null,
  seed          bigint not null,                 -- world-generation seed
  game_date     date not null,                   -- in-game calendar (per world; 'current_date' is a reserved word)
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index worlds_owner_idx on worlds(owner);

-- Clubs inside a world. The user's own club is owner_managed = true.
create table clubs (
  id            uuid primary key default gen_random_uuid(),
  world_id      uuid not null references worlds(id) on delete cascade,
  owner         uuid not null references auth.users(id) on delete cascade,
  name          text not null,
  crest_seed    text,
  tactics       jsonb not null default '{}'::jsonb,  -- mentality/passing/closingDown/...
  formation     text,
  owner_managed boolean not null default false,       -- the human's club in this world
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index clubs_world_idx on clubs(world_id);
create index clubs_owner_idx on clubs(owner);

-- Players. `ext_id` is the app's globally-unique 8-char base36 id (Team.newPlayerId).
create table players (
  id         uuid primary key default gen_random_uuid(),
  ext_id     text not null,                       -- app-side globally-unique id
  club_id    uuid references clubs(id) on delete cascade,
  world_id   uuid not null references worlds(id) on delete cascade,
  owner      uuid not null references auth.users(id) on delete cascade,
  data       jsonb not null,                      -- full player record (attrs, position, ...)
  created_at timestamptz not null default now()
);
create index players_club_idx  on players(club_id);
create index players_world_idx on players(world_id);
create unique index players_ext_world_uidx on players(world_id, ext_id);

-- Per-world league schedule, table, free-agent pool, and match log. Kept as
-- jsonb blobs to mirror the existing GameStorage keys 1:1 during migration.
create table world_state (
  world_id   uuid primary key references worlds(id) on delete cascade,
  owner      uuid not null references auth.users(id) on delete cascade,
  fixtures   jsonb not null default '[]'::jsonb,
  standings  jsonb not null default '[]'::jsonb,
  free_agents jsonb not null default '[]'::jsonb,
  history    jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create trigger worlds_touch      before update on worlds      for each row execute function set_updated_at();
create trigger clubs_touch       before update on clubs       for each row execute function set_updated_at();
create trigger world_state_touch before update on world_state for each row execute function set_updated_at();

-- ── RLS: a user sees ONLY their own world ───────────────────────────────────
alter table worlds      enable row level security;
alter table clubs       enable row level security;
alter table players     enable row level security;
alter table world_state enable row level security;

create policy worlds_own on worlds
  for all using (owner = auth.uid()) with check (owner = auth.uid());
create policy clubs_own on clubs
  for all using (owner = auth.uid()) with check (owner = auth.uid());
create policy players_own on players
  for all using (owner = auth.uid()) with check (owner = auth.uid());
create policy world_state_own on world_state
  for all using (owner = auth.uid()) with check (owner = auth.uid());

-- ════════════════════════════════════════════════════════════════════════════
-- SHARED MULTIWORLD LEAGUES (RLS: participants read; server writes results)
-- ════════════════════════════════════════════════════════════════════════════

create table mw_leagues (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  season      int  not null default 1,
  status      text not null default 'open',       -- open | running | finished
  created_by  uuid references auth.users(id) on delete set null,
  starts_at   timestamptz,                         -- league's OWN calendar anchor
  created_at  timestamptz not null default now()
);

-- A user-club's entry into a shared league. `roster` is a SNAPSHOT taken at join
-- time; `tactics` is the owner-editable plan the server sims with.
create table mw_entries (
  id            uuid primary key default gen_random_uuid(),
  league_id     uuid not null references mw_leagues(id) on delete cascade,
  owner         uuid not null references auth.users(id) on delete cascade,
  source_world  uuid references worlds(id) on delete set null,
  source_club   uuid references clubs(id) on delete set null,
  club_name     text not null,
  roster        jsonb not null,                    -- frozen squad snapshot at join
  tactics       jsonb not null default '{}'::jsonb, -- owner may update pre-match
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (league_id, owner)                         -- one club per user per league
);
create index mw_entries_league_idx on mw_entries(league_id);

-- Fixtures carry the league's OWN schedule (independent of any world clock).
create table mw_fixtures (
  id           uuid primary key default gen_random_uuid(),
  league_id    uuid not null references mw_leagues(id) on delete cascade,
  round        int  not null,
  home_entry   uuid not null references mw_entries(id) on delete cascade,
  away_entry   uuid not null references mw_entries(id) on delete cascade,
  scheduled_at timestamptz not null,               -- when the server will sim it
  status       text not null default 'scheduled',  -- scheduled | played
  created_at   timestamptz not null default now()
);
create index mw_fixtures_league_idx on mw_fixtures(league_id);
create index mw_fixtures_due_idx on mw_fixtures(status, scheduled_at);

-- Simulated results. `seed` + `events` make every result reproducible and
-- replayable by the client (which PLAYS BACK the stream; it never re-sims).
create table mw_results (
  id          uuid primary key default gen_random_uuid(),
  fixture_id  uuid not null references mw_fixtures(id) on delete cascade,
  league_id   uuid not null references mw_leagues(id) on delete cascade,
  home_goals  int not null,
  away_goals  int not null,
  seed        bigint not null,
  events      jsonb not null,                      -- commentary/replay stream
  played_at   timestamptz not null default now(),
  unique (fixture_id)
);
create index mw_results_league_idx on mw_results(league_id);

create trigger mw_entries_touch before update on mw_entries for each row execute function set_updated_at();

-- ── RLS for multiworld ──────────────────────────────────────────────────────
-- Participants of a league may READ its rows. Only the OWNER may edit their own
-- entry (join + submit tactics). Results/fixtures are written only by the server
-- via the service_role key, which BYPASSES RLS entirely — so no client can forge
-- a scoreline or reschedule a match.
alter table mw_leagues  enable row level security;
alter table mw_entries  enable row level security;
alter table mw_fixtures enable row level security;
alter table mw_results  enable row level security;

-- helper: is the current user entered in this league?
create or replace function in_league(l uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from mw_entries e where e.league_id = l and e.owner = auth.uid());
$$;

-- Leagues: anyone signed in may browse/join open leagues.
create policy mw_leagues_read on mw_leagues
  for select using (auth.uid() is not null);

-- Entries: a participant may read every entry in a league they're in; a user may
-- create/update only their OWN entry.
create policy mw_entries_read on mw_entries
  for select using (in_league(league_id));
create policy mw_entries_write_own on mw_entries
  for insert with check (owner = auth.uid());
create policy mw_entries_update_own on mw_entries
  for update using (owner = auth.uid()) with check (owner = auth.uid());

-- Fixtures + results: participants read only; NO client write policy exists, so
-- inserts/updates are possible only through service_role (the sim server).
create policy mw_fixtures_read on mw_fixtures
  for select using (in_league(league_id));
create policy mw_results_read on mw_results
  for select using (in_league(league_id));
