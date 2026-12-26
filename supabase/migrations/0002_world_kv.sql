-- ============================================================================
-- 0002_world_kv.sql — the full private world as durable key→jsonb storage.
--
-- The game already funnels ALL persistence through GameStorage._read/_write,
-- one JSON blob per key (manager, league, fixtures, freeAgents, playerTeam, …).
-- Rather than normalise every blob into relational tables (a huge, brittle
-- transform the match engine doesn't need — it reads in-memory objects), we
-- mirror those keys 1:1 into a single key→jsonb table. localStorage stays the
-- fast synchronous working cache; this table is the durable, login-scoped copy.
--
--   * one row per (owner, key) — one active career per user for now
--     (add a world_id column later for multiple saves)
--   * RLS scopes every row to its owner, so a user can only ever touch their
--     own world — same isolation guarantee as 0001's private tables
--   * reset = delete where owner = auth.uid()  (see resetCareer)
--   * multiworld join reads the 'playerTeam' blob to snapshot a club into
--     mw_entries.roster — no schema coupling needed
-- ============================================================================

create table world_kv (
  owner       uuid not null references auth.users(id) on delete cascade,
  key         text not null,
  value       jsonb not null,
  updated_at  timestamptz not null default now(),
  primary key (owner, key)
);

create trigger world_kv_touch before update on world_kv
  for each row execute function set_updated_at();

-- RLS: a user reads/writes ONLY their own world rows.
alter table world_kv enable row level security;
create policy world_kv_own on world_kv
  for all using (owner = auth.uid()) with check (owner = auth.uid());
