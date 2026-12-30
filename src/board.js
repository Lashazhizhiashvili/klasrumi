// The student's connection to the Klasrumi server (server/ in this project).
// Sign-in: Google's own window gives an ID token (name + account id only: scopes openid, email, profile);
// the server checks it and returns its own session, kept in chrome.storage.local. Nothing else is stored here.
(function (root) {
  const CFG = root.KLASRUMI_CONFIG || {};
  const hasChrome = typeof chrome !== 'undefined' && !!chrome.storage;
  // The preview page (dashboard.html?demo, no extension) talks to the local test server.
  const demo = !hasChrome && /[?&]demo\b/.test(location.search);
  // The real server refuses the preview's test sign-ins, so the preview always uses the local one.
  const base = () => (demo ? 'http://127.0.0.1:8787' : CFG.apiBase || '').replace(/\/+$/, '');
  const live = () => !!base();
  const randomHex = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

  let session = null; // { token, name }
  if (hasChrome) chrome.storage.local.remove('boardAuto'); // a lasting "off" switch from an older version
  async function load() {
    if (session) return session;
    if (hasChrome) session = (await chrome.storage.local.get('boardSession')).boardSession || null;
    else try { session = JSON.parse(localStorage.getItem('boardSession')) || null; } catch { session = null; }
    return session;
  }
  async function save(s) {
    session = s;
    if (hasChrome) await (s ? chrome.storage.local.set({ boardSession: s }) : chrome.storage.local.remove('boardSession'));
    else s ? localStorage.setItem('boardSession', JSON.stringify(s)) : localStorage.removeItem('boardSession');
  }

  // The BTU address of the last sign-in, so Google can sign the same person in again without asking.
  const getHint = async () => hasChrome ? (await chrome.storage.local.get('boardHint')).boardHint || null : null;
  const emailOf = idToken => { try { return JSON.parse(atob(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || null; } catch { return null; } };

  // silent: no window at all. Works once the student has said yes to Google one time and is still signed in
  // to Google in this browser (they are, since Classroom's own login is Google). Fails quietly otherwise.
  async function googleIdToken(silent) {
    if (!CFG.googleClientId) throw new Error('not-configured');
    if (!chrome.identity) throw new Error('no-permission');
    const hint = await classroomEmail() || (silent ? await getHint() : null);
    const state = randomHex(), nonce = randomHex();
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    u.search = new URLSearchParams({
      client_id: CFG.googleClientId, response_type: 'id_token', redirect_uri: chrome.identity.getRedirectURL(),
      scope: 'openid email profile', state, nonce, hd: 'btu.edu.ge', // Google shows BTU accounts; the server enforces it
      prompt: silent ? 'none' : 'select_account', ...(hint ? { login_hint: hint } : {}),
    });
    // Google answers prompt=none through a few redirects after the first page load, so don't stop at the first load.
    const back = await chrome.identity.launchWebAuthFlow(silent
      ? { url: u.href, interactive: false, abortOnLoadForNonInteractive: false, timeoutMsForNonInteractive: 10000 }
      : { url: u.href, interactive: true });
    const p = new URLSearchParams(new URL(back).hash.slice(1));
    if (p.get('error')) throw new Error(p.get('error'));
    if (p.get('state') !== state || !p.get('id_token')) throw new Error('bad-response');
    return p.get('id_token');
  }

  // Signed in or out elsewhere (the background signs out when Classroom belongs to someone else).
  if (hasChrome && chrome.storage.onChanged) chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.boardSession) session = ch.boardSession.newValue || null; });
  // The BTU address signed in to Classroom, from the last refresh.
  const classroomEmail = async () => hasChrome ? ((await chrome.storage.local.get('btuOwner')).btuOwner || {}).email || null : null;

  async function call(method, path, body) {
    const s = await load();
    const r = await fetch(base() + path, {
      method, headers: { 'Content-Type': 'application/json', ...(s ? { Authorization: 'Bearer ' + s.token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) await save(null); // session over: show the sign-in again
    if (!r.ok) { const e = new Error(j.error || 'http-' + r.status); e.status = r.status; throw e; }
    return j;
  }

  // mail: the page has just said that classmates see my BTU address, so the server may keep it.
  async function signIn(silent, mail) {
    const idToken = hasChrome ? await googleIdToken(silent) : 'dev:სტუდენტი'; // the local test server accepts dev:<name>
    const email = hasChrome ? emailOf(idToken) : null, owner = await classroomEmail();
    if (owner && String(email).toLowerCase() !== owner.toLowerCase()) { const e = new Error('other-account'); e.owner = owner; throw e; }
    const r = await call('POST', '/auth', { idToken, ...(mail ? { mail: true } : {}) });
    await save({ token: r.token, name: r.name, ...(email ? { email } : {}) });
    signedOut = false;
    if (hasChrome) await chrome.storage.local.remove('btuCloud');
    if (hasChrome) await chrome.storage.local.set({ boardHint: email });
    return session;
  }

  // Sign in by itself: quietly when Google can (no window), else Google's own window opens once by itself,
  // with no button to press first. Never after "Sign out", never in the preview. Null if it can't;
  // lastError says why (shown small under the button).
  let triedWindow = false;
  let signedOut = false; // after "Sign out": no automatic sign-in until this page is opened again
  const auto = { lastError: '' };
  async function autoSignIn() {
    if (!hasChrome || !CFG.googleClientId) return null;
    if (signedOut) { auto.lastError = 'signed-out'; return null; }
    try { return await signIn(true); } catch (e) { auto.lastError = e.message; }
    if (triedWindow) return null;
    triedWindow = true;
    try { return await signIn(false); } catch (e) { auto.lastError = e.message; return null; }
  }

  // Google's word that this address is mine, to show it to the others in my chats: without a window when it can.
  const idToken = async () => {
    if (!hasChrome) return 'dev:სტუდენტი';
    if (!root.KLASRUMI_WEB) try { return await googleIdToken(true); } catch { /* with a window, then */ }
    return googleIdToken(false);
  };

  root.BTUBoard = {
    idToken, live, load, call, signIn: mail => signIn(false, mail), autoSignIn, auto,
    // Signing out also stops the automatic sign-in, until the next time the button is pressed.
    signOut: async () => { signedOut = true; await save(null); },
    // My courses (id, name) and my lecturer in each, as read from my own Classroom: which classes and
    // chats are mine, and whose posted deadlines reach me.
    setCourses: (sem, courses) => call('POST', '/me/courses', { sem: String(sem), courses }),
    // Deadlines my lecturers posted on Klasrumi's lecturer page, for my courses.
    deadlines: sem => call('GET', '/deadlines?sem=' + encodeURIComponent(sem)),
    // My notification switches, the same on every device: { phone, browser, remind, phones, computers }. With w: change them.
    notify: w => call(w ? 'PUT' : 'GET', '/me/notify', w),
  };
})(typeof self !== 'undefined' ? self : globalThis);
