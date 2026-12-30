// Google Classroom (optional): some lecturers post their homework there and not on BTU Classroom. Off until the
// student connects it in the app. Read only: courses, assignments with my own state, announcements.
// Out of all that, only what has a date is kept: { courseName, type, title, date, time, url, handed?, note? }.
// The access token is kept only in chrome.storage.session (memory; gone when the browser closes).
// Used by the app page (connecting) and the background (reading, every 15 minutes at most).
(function (root) {
  const CFG = root.KLASRUMI_CONFIG || {}, P = root.BTUParse;
  const API = 'https://classroom.googleapis.com/v1/';
  const READ = ['classroom.courses.readonly', 'classroom.coursework.me.readonly', 'classroom.announcements.readonly'].map(s => 'https://www.googleapis.com/auth/' + s);
  // Google's answer calls the coursework permission by another name (student-submissions); both mean the same.
  const granted = scope => { const got = String(scope || '').split(' ').map(s => s.replace('classroom.student-submissions.me.readonly', 'classroom.coursework.me.readonly')); return READ.every(s => got.includes(s)); };
  const hasChrome = typeof chrome !== 'undefined' && !!chrome.storage;
  // Until Google has checked the app, only the accounts on its test list can connect. So the button is only in a copy
  // loaded from a folder (mine and my friends'); the Web Store's copy has update_url and doesn't show it.
  const available = () => !!CFG.gclassClientId && hasChrome && !root.KLASRUMI_WEB && !!(chrome.runtime && chrome.runtime.getManifest)
    && (!!CFG.gclassPublic || !chrome.runtime.getManifest().update_url);
  const p2 = n => String(n).padStart(2, '0');

  // ---- what a post says ----
  // Google gives the date and time in UTC and leaves out zeros; Classroom's days are Tbilisi's (UTC+4 all year).
  function dueOf(w) {
    const d = w.dueDate; if (!d || !d.year || !d.month || !d.day) return null;
    if (!w.dueTime) return { date: `${d.year}-${p2(d.month)}-${p2(d.day)}`, time: '23:59' };
    const t = new Date(Date.UTC(d.year, d.month - 1, d.day, (w.dueTime.hours || 0) + 4, w.dueTime.minutes || 0));
    return { date: t.toISOString().slice(0, 10), time: t.toISOString().slice(11, 16) };
  }
  const QUIZ = /ქვიზ|ქუიზ|quiz/i, WORK = /დავალებ|პროექტ|პრეზენტაც|ნაშრომ|homework|assignment/i;
  // Assignments with a due date. handed: I turned it in (Google knows, so nobody has to mark it).
  function workItem(c, w, sub) {
    const due = dueOf(w); if (!due || !w.id) return null;
    return { id: `gc:${c.id}:${w.id}`, source: 'google', courseId: 'gc:' + c.id, courseName: c.name || '', type: /QUESTION/.test(w.workType || '') || QUIZ.test(w.title || '') ? 'quiz' : 'homework',
      title: String(w.title || '').slice(0, 200), number: null, ...due, url: w.alternateLink || '', handed: !!sub && (sub.state === 'TURNED_IN' || sub.state === 'RETURNED') };
  }
  // An announcement: only a sentence that names a quiz and its day, or work and the day it is due by ("...მდე").
  // A day must be written out (24 დეკემბერს, 24.12.2026) or be today/tomorrow. Exams are left to BTU's own schedule.
  const SURE = new Set(['iso', 'numeric', 'month', 'relative']);
  const MON = '(?:იანვ|თებერვ|მარტ|აპრილ|მაის|ივნის|ივლის|აგვისტ|სექტემბ|ოქტომბ|ნოემბ|დეკემბ)[ა-ჰ]*';
  function postItem(c, p) {
    const sent = new Date(p.creationTime); if (!p.id || !p.text || isNaN(sent)) return null;
    for (const raw of String(p.text).split(/[.!?…](?=\s|$)|\n+/)) {
      // "23 და 24 დეკემბერს" (two groups' days): the first one, so nobody hears of it too late. The sentence shows both.
      const s = raw.replace(/\s+/g, ' ').trim().replace(new RegExp(`(\\d{1,2})(?:-?ე)?\\s*(?:და|ან|,|-|–)\\s*\\d{1,2}(?:-?ე)?\\s*(${MON})`, 'g'), '$1 $2');
      const quiz = QUIZ.test(s), work = !quiz && WORK.test(s) && /მდე|ჩათვლით|ბოლო ვადა|დედლაინ|deadline/i.test(s);
      if ((!quiz && !work) || /გაუქმდ|არ ჩატარდ|არ ტარდ|ქულებ|შედეგ/.test(s)) continue;
      const when = P.findDate(s, sent, []);
      if (!when || !SURE.has(when.how)) continue;
      return { id: `gc:${c.id}:p${p.id}`, source: 'google', courseId: 'gc:' + c.id, courseName: c.name || '', type: quiz ? 'quiz' : 'homework', title: quiz ? 'ქვიზი' : 'დავალება', number: null,
        date: when.date, time: when.time || '23:59', url: p.alternateLink || '', note: raw.replace(/\s+/g, ' ').trim().slice(0, 300) };
    }
    return null;
  }

  // ---- reading ----
  const api = token => async (path, params) => {
    const r = await fetch(API + path + '?' + new URLSearchParams(params), { headers: { Authorization: 'Bearer ' + token } });
    if (r.status === 401) throw new Error('auth');
    if (!r.ok) throw new Error('http-' + r.status);
    return r.json();
  };
  async function all(get, path, key, params = {}, pages = 5) {
    const out = []; let pageToken;
    for (let i = 0; i < pages; i++) {
      const j = await get(path, { pageSize: 100, ...params, ...(pageToken ? { pageToken } : {}) });
      out.push(...(j[key] || [])); pageToken = j.nextPageToken; if (!pageToken) break;
    }
    return out;
  }
  // since: "YYYY-MM-DD", the semester's start; what was due before it is left out (last year's classes stay "active").
  // A course that can't be read right now keeps what it had (old), and doesn't hide the others.
  async function collect(get, { since = '', old = [] } = {}) {
    const courses = await all(get, 'courses', 'courses', { studentId: 'me', courseStates: 'ACTIVE' });
    const lists = await Promise.all(courses.map(async c => {
      const base = `courses/${c.id}/`;
      try {
        const [works, subs, posts] = await Promise.all([all(get, base + 'courseWork', 'courseWork'),
          all(get, base + 'courseWork/-/studentSubmissions', 'studentSubmissions', { userId: 'me' }), all(get, base + 'announcements', 'announcements', {}, 1)]);
        const mine = new Map(subs.map(s => [s.courseWorkId, s]));
        const out = works.map(w => workItem(c, w, mine.get(w.id))).filter(Boolean);
        // The oldest announcement of a day wins, so a reminder about the same quiz adds nothing.
        for (const p of posts.sort((a, b) => String(a.creationTime).localeCompare(String(b.creationTime)))) {
          const i = postItem(c, p);
          if (i && !out.some(o => o.type === i.type && o.date === i.date)) out.push(i);
        }
        return out;
      } catch (e) { if (e.message === 'auth') throw e; return old.filter(i => i.courseId === 'gc:' + c.id); }
    }));
    return { items: lists.flat().filter(i => i.date >= since).sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1)).slice(0, 200) };
  }

  // ---- Google's permission ----
  // interactive: Google's window (connecting). Otherwise quietly, which works while the browser is signed in to that account.
  async function getToken({ interactive = false, email } = {}) {
    if (!interactive) {
      const { gclassToken } = await chrome.storage.session.get('gclassToken');
      if (gclassToken && gclassToken.exp - Date.now() > 2 * 60 * 1000) return gclassToken.token;
    }
    const state = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    u.search = new URLSearchParams({ client_id: CFG.gclassClientId, response_type: 'token', redirect_uri: chrome.identity.getRedirectURL(), scope: ['openid', 'email', ...READ].join(' '), state, hd: 'btu.edu.ge',
      ...(interactive ? email ? {} : { prompt: 'select_account' } : { prompt: 'none' }), ...(email ? { login_hint: email } : {}) });
    const back = await chrome.identity.launchWebAuthFlow(interactive ? { url: u.href, interactive: true }
      : { url: u.href, interactive: false, abortOnLoadForNonInteractive: false, timeoutMsForNonInteractive: 10000 });
    const p = new URLSearchParams(new URL(back).hash.slice(1));
    if (p.get('error')) throw new Error(p.get('error'));
    if (p.get('state') !== state || !p.get('access_token')) throw new Error('bad-response');
    if (!granted(p.get('scope'))) throw new Error('scopes'); // a box was left unticked in Google's window
    await chrome.storage.session.set({ gclassToken: { token: p.get('access_token'), exp: Date.now() + (+p.get('expires_in') || 3600) * 1000 } });
    return p.get('access_token');
  }
  async function whoAmI(token) {
    const r = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) throw new Error(r.status === 401 ? 'auth' : 'http-' + r.status);
    return String((await r.json()).email || '').toLowerCase();
  }
  const forget = () => chrome.storage.session.remove('gclassToken');
  // Disconnecting: forget the token and tell Google to cancel the permission.
  async function revoke() {
    const { gclassToken } = await chrome.storage.session.get('gclassToken');
    await forget();
    if (gclassToken) await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'token=' + encodeURIComponent(gclassToken.token) }).catch(() => {});
  }
  // Google wants the student to press something again (as opposed to no internet just now).
  const needsMe = m => /interaction|required|access_denied|not approve|scopes|invalid_/i.test(m);

  root.KlasrumiGClass = { available, granted, dueOf, workItem, postItem, collect, api, getToken, whoAmI, forget, revoke, needsMe };
  if (typeof module !== 'undefined') module.exports = root.KlasrumiGClass;
})(typeof self !== 'undefined' ? self : globalThis);
