// Klasrumi on the web: shared by app.html (the one sign-in page) and lecturer.html (lecturers).
// Looks like the extension (dash.css is the extension's own stylesheet): sidebar, course cards, urgency colours.
// Sign-in: Google's own button (BTU accounts only; the server checks). The session stays on this device;
// with "university computer" ticked at sign-in, only until the browser is closed.
(function () {
  const CLIENT_ID = '413944193179-61q9v6j4huuvta3abdn6g06p5lk2evsq.apps.googleusercontent.com';
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) || location.protocol === 'file:';
  const API = local ? 'http://127.0.0.1:8787' : 'https://klasrumi-api.lasha-zhizhiashvili1.workers.dev';

  // Language and theme: the same btuPrefs the extension uses (dark by default).
  let prefs = {};
  try { prefs = JSON.parse(localStorage.getItem('btuPrefs') || '{}') || {}; } catch { prefs = {}; }
  const savePrefs = () => localStorage.setItem('btuPrefs', JSON.stringify(prefs));
  const lang = () => prefs.lang === 'en' ? 'en' : 'ka';
  const L = (ka, en) => lang() === 'en' ? en : ka;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let session = null;
  // Kept on this device (localStorage), so the site opens straight on your deadlines. On a shared computer
  // ("university computer" ticked at sign-in) only until the browser closes (sessionStorage).
  const readSession = () => { for (const st of [sessionStorage, localStorage]) try { const v = JSON.parse(st.getItem('klSession')); if (v) return v; } catch { /* none */ } return null; };
  session = readSession();
  let shared = false; // set by the sign-in page's "university computer" box
  const save = s => {
    session = s;
    sessionStorage.removeItem('klSession'); localStorage.removeItem('klSession');
    if (s) (shared ? sessionStorage : localStorage).setItem('klSession', JSON.stringify(s));
  };

  async function call(method, path, body) {
    let r;
    try {
      r = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: 'Bearer ' + session.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    } catch { throw new Error('offline'); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) save(null);
    if (!r.ok) { const e = new Error(j.error || 'http-' + r.status); e.status = r.status; throw e; }
    return j;
  }

  const ERR = {
    'not-btu': ['მხოლოდ BTU-ს ანგარიშით (@btu.edu.ge) შეიძლება შესვლა.', 'Only BTU accounts (@btu.edu.ge) can sign in.'],
    'offline': ['სერვერს ვერ დავუკავშირდი. შეამოწმე ინტერნეტი და სცადე ისევ.', 'Couldn’t reach the server. Check the internet and try again.'],
    'slow-down': ['ძალიან ბევრი მოთხოვნაა. სცადე ერთ წუთში.', 'Too many requests. Try again in a minute.'],
    'bad-start': ['დასაწყისი დასასრულზე ადრე უნდა იყოს.', 'The start must be before the end.'],
    'bad-date': ['თარიღი ან დრო არასწორია.', 'The date or time isn’t valid.'],
    'not-your-course': ['ეს კურსი შენს კურსებში არ არის.', 'That course isn’t one of yours.'],
    'too-many-courses': ['მაქსიმუმ 20 კურსი შეიძლება.', 'At most 20 courses.'],
    'banned': ['შენი ანგარიში დაბლოკილია.', 'Your account is blocked.'],
    'busy': ['Google ახლა არ პასუხობს. სცადე ისევ.', 'Google isn’t answering right now. Try again.'],
  };
  const errText = e => { const m = ERR[e && e.message]; return m ? L(m[0], m[1]) : L('რაღაც ვერ მოხერხდა. სცადე ისევ.', 'Something went wrong. Try again.'); };

  // Student or lecturer? Only the server knows (by the verified BTU address), and only after sign-in.
  async function enter() {
    const me = await call('GET', '/me');
    const lecturer = !!(me.lecturer && me.lecturer.approved);
    if (!lecturer) sessionStorage.removeItem('klImport');
    location.replace(lecturer ? 'lecturer.html' : 'home.html');
  }
  function signOut() {
    if (self.KPush) KPush.off(); // a computer stops getting my notifications; my phone keeps them
    save(null); sessionStorage.removeItem('klImport');
    if (self.google && google.accounts) google.accounts.id.disableAutoSelect();
  }
  // Signed out, or in as someone else, in another tab: this tab starts again too. Same for a page brought back with "Back".
  addEventListener('storage', e => { if (e.key === 'klSession' || e.key === null) location.replace('app.html'); });
  addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

  // Google's sign-in button in el: the same one for everybody.
  function signInButton(el, { onDone, onError }) {
    const finish = async idToken => {
      try { const r = await call('POST', '/auth', { idToken, mail: true }); save({ token: r.token, name: r.name }); onDone(); }
      catch (e) { onError(e); }
    };
    if (local) { // the local test server takes dev:<name> instead of a Google sign-in
      el.innerHTML = `<div class="addf-2" style="grid-template-columns:1fr auto"><div class="addf"><input type="text" id="devName" placeholder="Test name"></div><button class="btn-main" id="devGo" type="button" style="height:42px">Test sign-in</button></div>`;
      el.querySelector('#devGo').onclick = () => finish('dev:' + (el.querySelector('#devName').value.trim() || 'Test'));
      return;
    }
    const draw = () => {
      google.accounts.id.initialize({ client_id: CLIENT_ID, callback: r => finish(r.credential), hd: 'btu.edu.ge', auto_select: false, cancel_on_tap_outside: true });
      google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', locale: lang() === 'en' ? 'en' : 'ka' });
    };
    if (self.google && google.accounts) return draw();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = draw;
    s.onerror = () => onError(new Error('offline'));
    document.head.appendChild(s);
  }

  // Dates: YYYY-MM-DD + HH:MM, Tbilisi time (the computer's own clock is Tbilisi's at BTU).
  const due = d => { const [y, m, dd] = d.date.split('-').map(Number), [h, mi] = (d.time || '23:59').split(':').map(Number); return new Date(y, m - 1, dd, h, mi); };
  const DAY = 864e5;
  const WD3 = [['კვი', 'Sun'], ['ორშ', 'Mon'], ['სამ', 'Tue'], ['ოთხ', 'Wed'], ['ხუთ', 'Thu'], ['პარ', 'Fri'], ['შაბ', 'Sat']];
  const MON = [['იან', 'Jan'], ['თებ', 'Feb'], ['მარ', 'Mar'], ['აპრ', 'Apr'], ['მაი', 'May'], ['ივნ', 'Jun'], ['ივლ', 'Jul'], ['აგვ', 'Aug'], ['სექ', 'Sep'], ['ოქტ', 'Oct'], ['ნოე', 'Nov'], ['დეკ', 'Dec']];
  const pick = a => a[lang() === 'en' ? 1 : 0];
  // Days as people say them: today and tomorrow by name, the rest by weekday and date.
  const daysTo = dt => { const a = new Date(), b = new Date(dt); a.setHours(0, 0, 0, 0); b.setHours(0, 0, 0, 0); return Math.round((b - a) / DAY); };
  const fmtDay = dt => daysTo(dt) === 0 ? L('დღეს', 'Today') : daysTo(dt) === 1 ? L('ხვალ', 'Tomorrow') : `${pick(WD3[dt.getDay()])}, ${dt.getDate()} ${pick(MON[dt.getMonth()])}`;
  // d.start ('YYYY-MM-DDTHH:MM', optional): "Fri, 25 Dec, 10:00–12:00", or both days when it ends on another one.
  const fmtDue = d => {
    const end = `${fmtDay(due(d))}, ${d.time}`, [date, time] = (d.start || '').split('T');
    if (!time) return end;
    const from = `${fmtDay(due({ date, time }))}, ${time}`;
    return date === d.date ? `${from}–${d.time}` : `${from} – ${end}`;
  };
  const iso = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  // Urgency, as in the extension: 2 days or less red, 3–6 yellow, 7+ blue; past ones grey.
  function left(d, now = new Date()) {
    const ms = due(d) - now;
    if (ms < 0) return { lv: 'done', text: d.kind === 'quiz' ? L('ჩატარდა', 'Held') : L('ვადა გავიდა', 'Past') };
    const days = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / 36e5);
    const text = !days && !h ? `${Math.max(1, Math.round(ms / 6e4))} ${L('წთ', 'min')}` : [days ? L(`${days} დღე`, `${days}d`) : '', h ? L(`${h} სთ`, `${h}h`) : ''].filter(Boolean).join(' ');
    return { lv: days <= 2 ? 'red' : days <= 6 ? 'yel' : 'blue', text };
  }
  // A grade book column's kind from its name: "დავ.01", "დავალება 2" → homework; "ქვიზი 1", "აქტივობა" → quiz.
  const kindOf = name => /დავ|homework|hw|პროექ|project|ესე|essay|პრეზ|present|ლაბორატ|ნაშრომ|assignment/i.test(name) ? 'homework' : 'quiz';

  const CHECK = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20zM16.900 9.300l-6.200 6.200-3.600-3.600 1.500-1.500 2.100 2.100 4.700-4.700z"/></svg>';
  const LOGO = '<svg aria-hidden="true" width="36" height="36" viewBox="0 0 72 72"><rect width="72" height="72" rx="18" fill="#E6007E"/><g fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round"><circle cx="36" cy="36" r="25" stroke-width="5" stroke-opacity=".3"/><circle cx="36" cy="36" r="25" stroke-width="5" stroke-dasharray="118 157" transform="rotate(-90 36 36)"/><polyline points="24,30 36,38 48,30" stroke-width="5.5"/><polyline points="24,40 36,48 48,40" stroke-width="5.5" stroke-opacity=".6"/></g></svg>';
  const HOME = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M11 3.600a1.600 1.600 0 0 1 2 0l8 6.400a1.600 1.600 0 0 1 .6 1.200V20a1.500 1.500 0 0 1-1.500 1.500H15V15H9v6.500H3.900A1.500 1.500 0 0 1 2.400 20v-8.800a1.600 1.600 0 0 1 .6-1.200z"/></svg>';
  const PALETTE = '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M12 2.500a9.500 9.500 0 1 0 0 19c1.900 0 2.800-1.300 2.800-2.700 0-1.500-1-1.800-1-2.900 0-.8.6-1.300 1.600-1.300H18a4 4 0 0 0 4-4c0-4.700-4.500-8.100-10-8.100zM5.500 12a1.500 1.500 0 1 0 3 0 1.500 1.500 0 1 0-3 0zM8 7.500a1.500 1.500 0 1 0 3 0 1.500 1.500 0 1 0-3 0zM13.500 7.500a1.500 1.500 0 1 0 3 0 1.500 1.500 0 1 0-3 0z"/></svg>';

  const PEOPLE = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M9 3.500a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM9 13c4 0 7 2 7 5v2.500H2V18c0-3 3-5 7-5zM16.500 4.500a3.200 3.200 0 1 1-.8 6.300 6 6 0 0 0 .1-6.200zM17.500 13.100c2.700.3 4.500 1.900 4.500 4.400v2h-4V18a6.300 6.300 0 0 0-2-4.700z"/></svg>';
  const DATES = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M4.500 3h15A2.500 2.500 0 0 1 22 5.500V8H2V5.500A2.500 2.500 0 0 1 4.500 3zM2 10h5.500v4.500H2zM9.500 10h5v4.500h-5zM16.500 10H22v4.500h-5.500zM2 16.500h5.500V21h-3A2.500 2.500 0 0 1 2 18.500zM9.500 16.500h5V21h-5zM16.500 16.500H22v2a2.500 2.500 0 0 1-2.500 2.500h-3z"/></svg>';

  // The page: the extension's sidebar (logo, one link, dark mode + language, who's signed in) and the content.
  // home: the one link's label. onChange: redraw after a language switch or sign-out.
  // links: [[href, label, icon, current]] instead of the one link.
  function shell(home, onChange, links) {
    document.documentElement.lang = lang();
    let app = document.getElementById('app');
    if (!app) { app = document.createElement('div'); app.id = 'app'; app.className = 'app'; document.body.prepend(app); }
    app.innerHTML = `<nav class="side" aria-label="${esc(L('მენიუ', 'Menu'))}">
      <a class="logo" href="${links ? links[0][0] : '#'}"><span class="mark">${LOGO}</span><span>${L('კლასრუმი', 'Klasrumi')}</span></a>
      <div class="links">${(links || [['#', home, HOME, true]]).map(([h, t, ico, cur]) => `<a href="${h}"${cur ? ' aria-current="page"' : ''}>${ico}<span>${esc(t)}</span></a>`).join('')}</div>
      <div class="prefs">
        <button class="th-btn" id="themeBtn" type="button" aria-haspopup="dialog">${PALETTE}<span>${L('თემა', 'Theme')}</span></button>
        <button class="pref" id="langBtn" type="button" role="switch" aria-checked="${lang() === 'en'}" aria-label="${esc(L('ენა: English', 'Language: English'))}"><span class="sw" aria-hidden="true"><i></i><b>GE</b><b>EN</b></span></button>
      </div>
      ${session ? `<div class="syncbox"><p>${esc(session.name)}</p><div class="sync-acts"><button class="btn-line" id="outBtn" type="button">${L('გასვლა', 'Sign out')}</button></div></div>` : ''}
    </nav>
    <main class="main"><div id="view"></div></main>`;
    app.querySelector('#themeBtn').onclick = () => KlTheme.open(lang() === 'en', prefs.theme, t => { prefs.theme = t; savePrefs(); });
    app.querySelector('#langBtn').onclick = () => { prefs.lang = lang() === 'en' ? 'ka' : 'en'; savePrefs(); onChange(); };
    const out = app.querySelector('#outBtn');
    if (out) out.onclick = () => { signOut(); location.replace('app.html'); };
    return app.querySelector('#view');
  }

  // A short note at the bottom ("Saved").
  let toastT;
  function toast(text) {
    let t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    // On top of everything, an open window too; a browser without popovers shows it all the same.
    if (t.showPopover) { t.popover = 'manual'; if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); }
    t.textContent = text; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1600);
  }
  // Columns so every course fits on one screen, as in the extension: 6 courses → 3 × 2, 4 → 2 × 2.
  const cols = n => n <= 2 ? Math.max(n, 1) : n === 4 ? 2 : n <= 9 ? 3 : 4;

  self.KW = { setShared: v => { shared = !!v; }, call, L, esc, lang, errText, signInButton, enter, signOut, signedIn: () => !!session, name: () => session ? session.name || '' : '', due, left, fmtDay, fmtDue, iso, kindOf, shell, toast, cols, DATES, PEOPLE, CHECK, DAY, local };
})();
