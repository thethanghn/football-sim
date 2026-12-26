# Multiworld multiplayer — design & status

Per-user **private worlds** (each user generates their own career/league) that can
still meet in **shared multiworld leagues**, on Supabase.

## The model
- **Private world** = today's single-player career (league, clubs, players,
  calendar). Isolated per user by **RLS scoped to `auth.uid()`** — the "own
  database" feeling without a physical DB-per-user.
- **Multiworld league** = a shared competition of clubs drawn from many worlds.
  Matches are simulated **server-side** and are trustable/cheat-safe.
- The **portable entity** is the user's own club; it enters shared leagues as a
  **snapshot** of its roster + tactics at join time.

## Three decisions baked in
1. **Server-authoritative sim.** A shared match is simulated only on the server
   (service_role), never a client. Proven deterministic — same seed ⇒ identical
   score + event stream (`server/sim-match.test.cjs`).
2. **Independent calendars.** The shared league keeps its own schedule
   (`mw_fixtures.scheduled_at`); it does not read any world's `game_date`
   (worlds run at different in-game dates).
3. **Global ids, no collisions.** Everything keyed by uuid / the app's base36
   `ext_id`; two worlds' clubs can never collide when they meet.

## Client replays, never re-sims
The engine uses bare `Math.random()` (~74 calls). Determinism comes from the
server installing a **seeded PRNG as `Math.random` for one match** (the same
trick as `tests/engine-smoke.cjs`). Because that parity is fragile across two
drifted engine copies, the client does **not** re-simulate — the server stores
the event stream (`mw_results.events`) and the client **plays it back**.

## DONE (in this repo, runnable now)
- `server/sim-match.js` — deterministic authoritative simulator. Takes two clubs
  + tactics + seed → `{ score, events, scorers }`. Restores globals in `finally`.
- `server/sim-match.test.cjs` — determinism proof. **PASSES**: seed 123456 →
  1-3 twice with identical streams; 5 seeds → 5 distinct scores.
- `server/run-fixtures.js` — service-role match-day worker: sims due fixtures,
  writes results, recomputes the table. (Needs live keys to run.)
- `supabase/migrations/0001_multiworld.sql` — private-world + multiworld schema
  with RLS (participants read; only the server writes results).

## CONCURRENCY caveat
Overriding `Math.random`/`performance.now` is process-global — run **one match
per invocation/isolate** (or serialize). `run-fixtures.js` loops sequentially,
so it is safe.

## Standardise the engine
For multiworld, `continuous-engine.js` becomes the single authoritative engine
and `football-sim.js` becomes a replay renderer — which resolves the existing
sync-debt in a productive direction.

## TODO — needs your Supabase project
1. Apply the migration (`supabase db push`, or paste into the SQL editor).
2. `npm i @supabase/supabase-js`; set `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`.
3. Schedule `run-fixtures.js` (pg_cron→Edge Function, external cron, or CI).
4. Auth: enable a Supabase auth provider; gate the app on a session.
5. Client refactor: turn `GameStorage` (localStorage) into a Supabase client for
   shared/world state; keep localStorage only for device settings.
6. UI: browse/join a multiworld league, submit tactics, view fixtures/table,
   render a result replay from `mw_results.events`.
