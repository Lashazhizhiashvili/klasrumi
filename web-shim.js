// The extension's page on the website (home.html, built from extension/dashboard.html). This file gives that page
// the few Chrome extension features it uses, so the same code runs here unchanged:
//   chrome.storage.local  → my data from the Klasrumi server (my own extension uploads it after each refresh),
//                           my notes and marks saved back to the server, language/theme in this browser
//   chrome.runtime        → "sync-now" (the page asks by itself) loads the newest copy from the server (a website can't read Classroom itself)
//   chrome.identity       → Google's sign-in window as a pop-up (Gmail reminders)
// Not signed in → back to app.html (the sign-in page). A lecturer → lecturer.html.
self.KLASRUMI_WEB = true;   // the page asks this where its wording differs (e.g. the empty page)
(function () {
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const API = local ? 'http://127.0.0.1:8787' : 'https://klasrumi-api.lasha-zhizhiashvili1.workers.dev';
  let session = null;
  // Signed in on this device (localStorage) or, on a shared computer, until the browser closes (sessionStorage).
  for (const st of [sessionStorage, localStorage]) { try { session = JSON.parse(st.getItem('klSession')) || null; } catch { session = null; } if (session) break; }
  const forget = (mine = true) => { if (mine && self.KPush) KPush.off(); /* I pressed Sign out: a computer stops getting notifications, my phone keeps them */ sessionStorage.removeItem('klSession'); localStorage.removeItem('klSession'); };
  if (!session) { location.replace('app.html'); return; }

  async function call(method, path, body) {
    const r = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.token }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401) { forget(false); location.replace('app.html'); throw new Error('signed-out'); }
    if (!r.ok) throw new Error('http-' + r.status);
    return r.json();
  }

  // What the page keeps in chrome.storage.local, here in memory. Language and theme stay in this browser.
  const mem = { boardSession: { token: session.token, name: session.name }, boardAsked: true };
  try { mem.btuPrefs = JSON.parse(localStorage.getItem('btuPrefs') || 'null') || undefined; } catch { /* none yet */ }
  const listeners = [];
  const emit = changes => { for (const f of listeners) try { f(changes, 'local'); } catch (e) { console.error(e); } };

  async function pull() {
    const r = await call('GET', '/me/data');
    const data = r.doc && r.doc.semester ? KlasrumiCloud.join(r.doc, r.blobs) : null;
    pulled = true; self.KLASRUMI_EXT = !!data; // an extension of mine has sent my Classroom data (push.js asks)
    const changes = {};
    if (JSON.stringify(data) !== JSON.stringify(mem.btuData ?? null)) { changes.btuData = { oldValue: mem.btuData, newValue: data }; mem.btuData = data; }
    if (r.user && (r.userAt || 0) > (mem.btuUserAt || 0)) { changes.btuUser = { oldValue: mem.btuUser, newValue: r.user }; mem.btuUser = r.user; mem.btuUserAt = r.userAt; }
    return changes;
  }
  const ready = (async () => {
    try {
      const me = await call('GET', '/me');
      if (me.lecturer && me.lecturer.approved) { location.replace('lecturer.html'); return new Promise(() => {}); } // never draws the student page
      await pull();
    } catch (e) { console.warn('Klasrumi: could not load my data', e); }
  })();

  // What to remind of 24 and 3 hours before: my notes and marks may have changed here, with my computer off.
  // Only after my data has loaded, so a failed load can't empty the list.
  let pulled = false, remindTimer = null, remindSent = '';
  function remindSoon() {
    clearTimeout(remindTimer);
    remindTimer = setTimeout(async () => {
      if (!pulled || !self.BTUModel || !mem.btuLect) return;
      const list = BTUModel.remindList(mem.btuData, mem.btuUser, mem.btuLect), text = JSON.stringify(list);
      if (text === remindSent) return;
      try { await call('PUT', '/me/remind', list); remindSent = text; } catch { /* the next change tries again */ }
    }, 1500);
  }
  listeners.push(ch => { if (ch.btuData || ch.btuUser || ch.btuLect) remindSoon(); });

  self.KLASRUMI_READY = ready;
  const pick = keys => keys == null ? { ...mem } : Object.fromEntries([].concat(keys).filter(k => mem[k] !== undefined).map(k => [k, mem[k]]));
  const sessionMem = {};
  let userTimer = null;
  const area = {
    get: async keys => { await ready; return pick(typeof keys === 'object' && keys && !Array.isArray(keys) ? Object.keys(keys) : keys); },
    set: async obj => {
      await ready;
      const changes = {};
      for (const [k, v] of Object.entries(obj)) { changes[k] = { oldValue: mem[k], newValue: v }; mem[k] = v; }
      if ('btuPrefs' in obj) localStorage.setItem('btuPrefs', JSON.stringify(obj.btuPrefs));
      // My notes and marks: to the server, so my extension gets them too (newest wins).
      if ('btuUser' in obj) { clearTimeout(userTimer); userTimer = setTimeout(() => call('PUT', '/me/user', { user: mem.btuUser, at: mem.btuUserAt || Date.now() }).catch(() => {}), 800); }
      emit(changes);
    },
    remove: async keys => {
      const changes = {};
      for (const k of [].concat(keys)) if (k in mem) { changes[k] = { oldValue: mem[k] }; delete mem[k]; }
      // Signed out of the notes board: that's the website's sign-in too.
      if ('boardSession' in changes) { forget(); setTimeout(() => location.replace('app.html'), 300); }
      emit(changes);
    },
  };

  // Google's window as a pop-up; oauth.html (the redirect page) hands back its address.
  function launchWebAuthFlow({ url, interactive }) {
    if (!interactive) return Promise.reject(new Error('interaction-required'));
    return new Promise((resolve, reject) => {
      const w = window.open(url, 'klasrumi-google', 'width=500,height=650');
      if (!w) return reject(new Error('popup-blocked'));
      const ch = new BroadcastChannel('klasrumi-oauth');
      const done = (f, v) => { clearInterval(t); ch.close(); f(v); };
      ch.onmessage = e => done(resolve, e.data);
      const t = setInterval(() => { if (w.closed) done(reject, new Error('closed')); }, 500);
    });
  }

  // Signed out, or in as someone else, in another tab: start again here too. Same for a page brought back with "Back".
  addEventListener('storage', e => { if (e.key === 'klSession' || e.key === null) location.replace('app.html'); });
  addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
  // Who is signed in, and the way out, under the menu (the extension's page has no such button).
  addEventListener('DOMContentLoaded', () => {
    const box = document.querySelector('.syncbox'); if (!box) return;
    const who = document.createElement('p'); who.id = 'whoLine'; who.textContent = session.name || '';
    const out = document.createElement('button'); out.id = 'outBtn'; out.type = 'button'; out.className = 'btn-line';
    const word = () => { out.textContent = document.documentElement.lang === 'en' ? 'Sign out' : 'გასვლა'; };
    word(); new MutationObserver(word).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    out.onclick = () => { forget(); sessionStorage.removeItem('klImport'); location.replace('app.html'); };
    box.prepend(who); box.querySelector('.sync-acts').append(out);
  });

  self.chrome = {
    storage: {
      local: area,
      session: { get: async k => Object.fromEntries([].concat(k).filter(x => x in sessionMem).map(x => [x, sessionMem[x]])), set: async o => Object.assign(sessionMem, o), remove: async k => { for (const x of [].concat(k)) delete sessionMem[x]; } },
      onChanged: { addListener: f => listeners.push(f) },
    },
    runtime: {
      getURL: p => p,
      onMessage: { addListener: () => {} },
      // The newest copy my extension uploaded.
      sendMessage: async msg => {
        if (msg && msg.type === 'sync-now') {
          const changes = await pull().catch(() => ({}));
          mem.btuSyncState = { running: false, at: Date.now() };
          emit({ ...changes, btuSyncState: { newValue: mem.btuSyncState } });
          return { ok: true };
        }
        return { ok: true };
      },
    },
    identity: { getRedirectURL: () => location.origin + location.pathname.replace(/[^/]*$/, '') + 'oauth.html', launchWebAuthFlow },
  };
})();
