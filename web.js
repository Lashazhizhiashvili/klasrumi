// Klasrumi on the web: shared by lecturer.html and app.html.
// Sign-in: Google's own button (BTU accounts only; the server checks). The session is kept only until this
// browser is closed (sessionStorage), because BTU's computers are shared.
(function () {
  const CLIENT_ID = '413944193179-61q9v6j4huuvta3abdn6g06p5lk2evsq.apps.googleusercontent.com';
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) || location.protocol === 'file:';
  const API = local ? 'http://127.0.0.1:8787' : 'https://klasrumi-api.lasha-zhizhiashvili1.workers.dev';

  const lang = () => localStorage.getItem('klLang') === 'en' ? 'en' : 'ka';
  const L = (ka, en) => lang() === 'en' ? en : ka;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let session = null;
  try { session = JSON.parse(sessionStorage.getItem('klSession')) || null; } catch { session = null; }
  const save = s => { session = s; s ? sessionStorage.setItem('klSession', JSON.stringify(s)) : sessionStorage.removeItem('klSession'); };

  async function call(method, path, body) {
    let r;
    try {
      r = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: 'Bearer ' + session.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    } catch { const e = new Error('offline'); throw e; }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) save(null);
    if (!r.ok) { const e = new Error(j.error || 'http-' + r.status); e.status = r.status; throw e; }
    return j;
  }

  const ERR = {
    'not-btu': ['მხოლოდ BTU-ს ანგარიშით (@btu.edu.ge) შეიძლება შესვლა.', 'Only BTU accounts (@btu.edu.ge) can sign in.'],
    'offline': ['სერვერს ვერ დავუკავშირდი. შეამოწმე ინტერნეტი და სცადე ისევ.', 'Couldn’t reach the server. Check the internet and try again.'],
    'slow-down': ['ძალიან ბევრი მოთხოვნაა. სცადე ერთ წუთში.', 'Too many requests. Try again in a minute.'],
    'bad-date': ['თარიღი ან დრო არასწორია.', 'The date or time isn’t valid.'],
    'not-your-course': ['ეს კურსი შენს კურსებში არ არის.', 'That course isn’t one of yours.'],
    'too-many-courses': ['მაქსიმუმ 20 კურსი შეიძლება.', 'At most 20 courses.'],
    'banned': ['შენი ანგარიში დაბლოკილია.', 'Your account is blocked.'],
    'busy': ['Google ახლა არ პასუხობს. სცადე ისევ.', 'Google isn’t answering right now. Try again.'],
  };
  const errText = e => { const m = ERR[e && e.message]; return m ? L(m[0], m[1]) : L('რაღაც ვერ მოხერხდა. სცადე ისევ.', 'Something went wrong. Try again.'); };

  // Google's sign-in button in el. lecturer: this sign-in asks to post deadlines.
  function signInButton(el, { lecturer, onDone, onError }) {
    const finish = async idToken => {
      try { const r = await call('POST', '/auth', { idToken, lecturer: !!lecturer }); save({ token: r.token, name: r.name }); onDone(); }
      catch (e) { onError(e); }
    };
    if (local) { // the local test server takes dev:<name> instead of a Google sign-in
      el.innerHTML = `<div class="row"><input type="text" id="devName" placeholder="Test name" style="width:200px"><button class="btn" id="devGo" type="button">Test sign-in</button></div>`;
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
  const due = d => { const [y, m, dd] = d.date.split('-').map(Number), [h, mi] = d.time.split(':').map(Number); return new Date(y, m - 1, dd, h, mi); };
  const DAY = 864e5;
  const WD = [['კვირა', 'Sunday'], ['ორშაბათი', 'Monday'], ['სამშაბათი', 'Tuesday'], ['ოთხშაბათი', 'Wednesday'], ['ხუთშაბათი', 'Thursday'], ['პარასკევი', 'Friday'], ['შაბათი', 'Saturday']];
  const MON = [['იანვარი', 'January'], ['თებერვალი', 'February'], ['მარტი', 'March'], ['აპრილი', 'April'], ['მაისი', 'May'], ['ივნისი', 'June'], ['ივლისი', 'July'], ['აგვისტო', 'August'], ['სექტემბერი', 'September'], ['ოქტომბერი', 'October'], ['ნოემბერი', 'November'], ['დეკემბერი', 'December']];
  const dayName = dt => { const w = WD[dt.getDay()], m = MON[dt.getMonth()]; return L(`${w[0]}, ${dt.getDate()} ${m[0]}`, `${w[1]}, ${dt.getDate()} ${m[1]}`); };
  const iso = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  // Urgency, as in the extension: 2 days or less red, 3–6 yellow, 7+ blue; past ones grey.
  function left(d, now = new Date()) {
    const ms = due(d) - now;
    if (ms < 0) return { lv: 'done', text: d.kind === 'quiz' ? L('ჩატარდა', 'Held') : L('ვადა გავიდა', 'Past') };
    const days = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / 36e5);
    const text = !days && !h ? `${Math.max(1, Math.round(ms / 6e4))} ${L('წთ', 'min')}` : [days ? L(`${days} დღე`, `${days}d`) : '', h ? L(`${h} სთ`, `${h}h`) : ''].filter(Boolean).join(' ');
    return { lv: days <= 2 ? 'red' : days <= 6 ? 'yel' : 'blue', text };
  }
  const kindLabel = k => k === 'quiz' ? L('ქვიზი', 'Quiz') : L('დავალება', 'Homework');

  // The top bar: logo, signed-in name, sign out, language.
  function topBar(title, onChange) {
    const el = document.getElementById('top');
    el.innerHTML = `<img src="icon512.png" alt=""><b>${esc(title())}</b><span class="who">${session ? `${esc(session.name)} <button class="link" id="out" type="button">${L('გასვლა', 'Sign out')}</button>` : ''}<button class="lang" id="lang" type="button">${lang() === 'en' ? 'ქართ' : 'EN'}</button></span>`;
    el.querySelector('#lang').onclick = () => { localStorage.setItem('klLang', lang() === 'en' ? 'ka' : 'en'); document.documentElement.lang = lang(); onChange(); };
    const out = el.querySelector('#out');
    if (out) out.onclick = () => { save(null); if (self.google && google.accounts) google.accounts.id.disableAutoSelect(); onChange(); };
  }

  self.KW = { call, L, esc, lang, errText, signInButton, signedIn: () => !!session, signOut: () => save(null), due, left, dayName, iso, kindLabel, topBar, DAY, local };
})();
