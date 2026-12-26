/* ============================================================================
 * auth-ui.js — the login gate for cloud worlds.
 *
 * Exposes AuthUI.requireSession(): resolves with the signed-in user (so boot can
 * then hydrate the cloud world), or with null when the player chooses to play
 * offline / Supabase isn't configured. Renders its own overlay; no dependency on
 * the game's screen partials.
 * ========================================================================== */
(function () {
  'use strict';

  function injectStyles() {
    if (document.getElementById('authUiStyles')) return;
    const css = `
    #authOverlay{position:fixed;inset:0;z-index:99999;display:none;align-items:center;justify-content:center;
      background:radial-gradient(1200px 600px at 50% -10%,#123 0%,#0a0f1a 60%,#060a12 100%);font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#e7edf5}
    #authOverlay .card{width:min(92vw,380px);background:#0f1724;border:1px solid #1e2b3f;border-radius:16px;padding:26px 24px;box-shadow:0 20px 60px rgba(0,0,0,.5)}
    #authOverlay h2{margin:0 0 4px;font-size:20px}
    #authOverlay p.sub{margin:0 0 18px;font-size:13px;color:#8aa0bd}
    #authOverlay label{display:block;font-size:12px;color:#8aa0bd;margin:12px 0 5px}
    #authOverlay input{width:100%;box-sizing:border-box;padding:11px 12px;border-radius:9px;border:1px solid #24344c;background:#0b1220;color:#eaf1fb;font-size:14px;outline:none}
    #authOverlay input:focus{border-color:#3d7dff}
    #authOverlay .row{display:flex;gap:10px;margin-top:18px}
    #authOverlay button{flex:1;padding:11px 12px;border-radius:9px;border:0;font-size:14px;font-weight:600;cursor:pointer}
    #authOverlay .primary{background:#3d7dff;color:#fff}
    #authOverlay .ghost{background:#18263b;color:#cfe0f7}
    #authOverlay .msg{min-height:16px;margin-top:12px;font-size:12.5px}
    #authOverlay .msg.err{color:#ff8a8a}
    #authOverlay .msg.ok{color:#8ee6a6}
    #authOverlay .offline{display:block;text-align:center;margin-top:16px;font-size:12px;color:#6f86a6;background:none;border:0;cursor:pointer;width:100%}
    #authOverlay .offline:hover{color:#9db6d6;text-decoration:underline}`;
    const s = document.createElement('style'); s.id = 'authUiStyles'; s.textContent = css;
    document.head.appendChild(s);
  }

  function buildOverlay() {
    let el = document.getElementById('authOverlay');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'authOverlay';
    el.innerHTML = `
      <div class="card">
        <h2>Manager sign-in</h2>
        <p class="sub">Log in to save your world to the cloud and play across devices.</p>
        <label for="authEmail">Email</label>
        <input id="authEmail" type="email" autocomplete="email" placeholder="you@example.com"/>
        <label for="authPass">Password</label>
        <input id="authPass" type="password" autocomplete="current-password" placeholder="••••••••"/>
        <div class="row">
          <button class="primary" id="authLoginBtn">Log in</button>
          <button class="ghost" id="authSignupBtn">Sign up</button>
        </div>
        <div class="msg" id="authMsg"></div>
        <button class="offline" id="authOfflineBtn">Play offline on this device →</button>
      </div>`;
    document.body.appendChild(el);
    return el;
  }

  const AuthUI = {
    async requireSession() {
      // No cloud configured → offline, unchanged local-only behaviour.
      if (!window.SupabaseSync || !window.SUPA_CONFIG || !window.supabase) return null;
      SupabaseSync.init();
      const existing = await SupabaseSync.currentUser().catch(() => null);
      if (existing) return existing;

      injectStyles();
      const overlay = buildOverlay();
      document.body.style.opacity = '1';         // overlay must be visible pre-boot
      overlay.style.display = 'flex';

      const email = overlay.querySelector('#authEmail');
      const pass = overlay.querySelector('#authPass');
      const msg = overlay.querySelector('#authMsg');
      const loginBtn = overlay.querySelector('#authLoginBtn');
      const signupBtn = overlay.querySelector('#authSignupBtn');
      const offlineBtn = overlay.querySelector('#authOfflineBtn');
      const setMsg = (t, ok) => { msg.textContent = t; msg.className = 'msg ' + (ok ? 'ok' : 'err'); };
      const busy = (b) => { loginBtn.disabled = signupBtn.disabled = b; loginBtn.textContent = b ? '…' : 'Log in'; };

      return new Promise((resolve) => {
        const finish = (user) => { overlay.style.display = 'none'; resolve(user); };

        loginBtn.onclick = async () => {
          if (!email.value || !pass.value) return setMsg('Enter your email and password.');
          busy(true); setMsg('');
          try { finish(await SupabaseSync.signIn(email.value.trim(), pass.value)); }
          catch (e) { setMsg(e.message || 'Login failed.'); busy(false); }
        };
        signupBtn.onclick = async () => {
          if (!email.value || !pass.value) return setMsg('Enter an email and a password (6+ chars).');
          busy(true); setMsg('');
          try {
            const { pending, user } = await SupabaseSync.signUp(email.value.trim(), pass.value);
            if (!pending) { setMsg('Account created!', true); finish(user); }
            else {
              setMsg('📧 Confirmation email sent — click the link and you’ll come back signed in.', true);
              pass.value = ''; busy(false);
            }
          } catch (e) { setMsg(e.message || 'Sign-up failed.'); busy(false); }
        };
        offlineBtn.onclick = () => finish(null);
        pass.onkeydown = (e) => { if (e.key === 'Enter') loginBtn.click(); };
      });
    },
  };

  window.AuthUI = AuthUI;
})();
