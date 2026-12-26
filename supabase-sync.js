/* ============================================================================
 * supabase-sync.js — durable cloud mirror for the private world.
 *
 * DESIGN (see multiworld-design.md): localStorage stays the fast, SYNCHRONOUS
 * working cache the whole app already reads through GameStorage._read. This
 * layer keeps a login-scoped copy in Supabase (world_kv table) so a career:
 *   - survives a browser/device change (tied to the auth user, not the device)
 *   - can enter multiworld leagues (server snapshots the 'playerTeam' blob)
 *
 * FLOW
 *   login  → hydrate(): pull world_kv rows → localStorage  (cloud is source of
 *            truth on login; local-only keys are kept and migrated up)
 *   play   → everything runs against localStorage / in-memory as today
 *   write  → GameStorage._write calls markDirty(key); a debounced flush()
 *            upserts the dirty keys' current values to Supabase
 *   quit   → pagehide/visibilitychange force a final flush
 *
 * The DB is NEVER read during play and NEVER touched in the match frame loop —
 * only at these checkpoints. Requires config.js + the supabase-js UMD bundle
 * loaded first.
 * ========================================================================== */
(function () {
  'use strict';

  const PREFIX = () => (window.GameStorage && GameStorage.KEY_PREFIX) || 'fsim:2:';
  // Device-local keys that must NOT sync to the cloud world.
  const LOCAL_ONLY = new Set(['settings']);

  const S = {
    client: null,
    user: null,
    _dirty: new Set(),
    _timer: null,
    _flushing: null,
    DEBOUNCE_MS: 1500,

    // ── init / auth ────────────────────────────────────────────────────────
    init() {
      if (S.client) return S.client;
      if (!window.SUPA_CONFIG || !window.supabase) {
        console.warn('SupabaseSync: config.js or supabase-js not loaded — running local-only.');
        return null;
      }
      // detectSessionInUrl:true → when the emailed confirmation link lands back
      // on the app, supabase-js reads the session out of the URL and signs the
      // user in automatically, so requireSession() finds them and boot proceeds.
      S.client = window.supabase.createClient(SUPA_CONFIG.url, SUPA_CONFIG.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      });
      S.client.auth.onAuthStateChange((_e, session) => { S.user = session?.user || null; });
      // flush on the way out
      const bail = () => { if (S._dirty.size) S.flush(); };
      window.addEventListener('pagehide', bail);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') bail(); });
      return S.client;
    },

    async currentUser() {
      if (!S.client) return null;
      const { data } = await S.client.auth.getSession();
      S.user = data?.session?.user || null;
      return S.user;
    },

    async signUp(email, password) {
      // Where the confirmation email link returns the user (must be in the
      // project's Auth → URL Configuration → Redirect URLs allow-list).
      const redirect = window.location.origin + window.location.pathname;
      const { data, error } = await S.client.auth.signUp({
        email, password, options: { emailRedirectTo: redirect },
      });
      if (error) throw error;
      // With email confirmation ON there is NO session yet — the user must click
      // the emailed link first. Only treat them as signed in if a session exists.
      S.user = data.session ? data.user : null;
      return { user: data.user, pending: !data.session };
    },
    async signIn(email, password) {
      const { data, error } = await S.client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      S.user = data.user; return data.user;
    },
    async signOut() {
      if (S._dirty.size) await S.flush();
      await S.client.auth.signOut(); S.user = null;
    },
    onAuth(cb) { S.client?.auth.onAuthStateChange((_e, session) => cb(session?.user || null)); },

    // ── hydrate: cloud → localStorage (run BEFORE the app reads storage) ─────
    async hydrate() {
      const user = await S.currentUser();
      if (!user) return { rows: 0 };
      const { data, error } = await S.client.from('world_kv').select('key,value').eq('owner', user.id);
      if (error) { console.warn('SupabaseSync.hydrate failed:', error.message); return { rows: 0 }; }
      const p = PREFIX();
      for (const row of data || []) {
        if (LOCAL_ONLY.has(row.key)) continue;
        try { window.localStorage.setItem(p + row.key, JSON.stringify(row.value)); } catch (e) {}
      }
      return { rows: (data || []).length };
    },

    // ── dirty tracking + debounced flush: localStorage → cloud ───────────────
    markDirty(key) {
      if (!S.client || !key || LOCAL_ONLY.has(key)) return;
      S._dirty.add(key);
      clearTimeout(S._timer);
      S._timer = setTimeout(() => S.flush(), S.DEBOUNCE_MS);
    },

    async flush() {
      if (!S.client) return;
      clearTimeout(S._timer);
      const user = S.user || (await S.currentUser());
      if (!user) return;                       // not logged in → stays local-only
      if (S._flushing) return S._flushing;     // coalesce concurrent flushes

      const keys = [...S._dirty]; S._dirty.clear();
      if (!keys.length) return;
      const p = PREFIX();
      const rows = [];
      for (const key of keys) {
        const raw = window.localStorage.getItem(p + key);
        if (raw == null) { rows.push({ owner: user.id, key, value: null, _tombstone: true }); continue; }
        try { rows.push({ owner: user.id, key, value: JSON.parse(raw) }); } catch (e) {}
      }
      // Deletions (key removed locally) → delete the cloud row; others → upsert.
      const dels = rows.filter(r => r._tombstone).map(r => r.key);
      const ups = rows.filter(r => !r._tombstone);

      S._flushing = (async () => {
        try {
          if (ups.length) {
            const { error } = await S.client.from('world_kv').upsert(ups, { onConflict: 'owner,key' });
            if (error) { console.warn('SupabaseSync.flush upsert:', error.message); keys.forEach(k => S._dirty.add(k)); }
          }
          if (dels.length) {
            await S.client.from('world_kv').delete().eq('owner', user.id).in('key', dels);
          }
        } finally { S._flushing = null; }
      })();
      return S._flushing;
    },

    // ── server-side reset: delete the whole cloud world for this user ────────
    async resetWorld() {
      const user = S.user || (await S.currentUser());
      if (!user || !S.client) return;
      S._dirty.clear(); clearTimeout(S._timer);
      const { error } = await S.client.from('world_kv').delete().eq('owner', user.id);
      if (error) console.warn('SupabaseSync.resetWorld:', error.message);
      // NOTE: mw_entries are intentionally NOT deleted here — a reset leaves the
      // club's snapshot in any shared league as an abandoned side so opponents'
      // fixtures/results survive. A true withdrawal is a separate between-seasons
      // action (see resetCareer / task: multiworld withdraw policy).
    },
  };

  window.SupabaseSync = S;
  if (document.readyState !== 'loading') S.init();
  else document.addEventListener('DOMContentLoaded', S.init);
})();
