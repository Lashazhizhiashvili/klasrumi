// კლასრუმი — the extension's app page, built from the "Better Classroom" design.
// Screens: მთავარი (#/home, a course: #/course/{id}), ცხრილი (#/schedule), GPA (#/gpa), ჩატი (#/chat). A Classroom message opens from its deadline or course: #/messages/{id}.
(() => {
const M = self.BTUModel;
const $ = id => document.getElementById(id);
// Links from Classroom open only as web addresses: anything else (javascript:, data:, ...) becomes a dead link.
const safeUrl = u => /^https?:\/\//i.test(String(u || '')) ? String(u) : '#';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const MON = ['იან', 'თებ', 'მარ', 'აპრ', 'მაი', 'ივნ', 'ივლ', 'აგვ', 'სექ', 'ოქტ', 'ნოე', 'დეკ'];
const WD = ['კვირა', 'ორშაბათი', 'სამშაბათი', 'ოთხშაბათი', 'ხუთშაბათი', 'პარასკევი', 'შაბათი'];
const WD3 = ['კვი', 'ორშ', 'სამ', 'ოთხ', 'ხუთ', 'პარ', 'შაბ'];
const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD3_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Language: Georgian by default, English from the sidebar switch. In English, course, lecturer and grade names come
// from Classroom's English pages; lecturers' own messages stay as they wrote them.
let prefs = {};
try { prefs = JSON.parse(localStorage.getItem('btuPrefs') || '{}') || {}; } catch (e) { prefs = {}; }
const EN = () => prefs.lang === 'en';
const L = (ka, en) => EN() ? en : ka;
const monS = k => (EN() ? MON_EN : MON)[k];
const wd3 = k => (EN() ? WD3_EN : WD3)[k];
// Georgian → Latin letters (national system), for names Classroom has no English spelling for.
const LAT = { ა: 'a', ბ: 'b', გ: 'g', დ: 'd', ე: 'e', ვ: 'v', ზ: 'z', თ: 't', ი: 'i', კ: 'k', ლ: 'l', მ: 'm', ნ: 'n', ო: 'o', პ: 'p', ჟ: 'zh', რ: 'r', ს: 's', ტ: 't', უ: 'u', ფ: 'p', ქ: 'k', ღ: 'gh', ყ: 'q', შ: 'sh', ჩ: 'ch', ც: 'ts', ძ: 'dz', წ: 'ts', ჭ: 'ch', ხ: 'kh', ჯ: 'j', ჰ: 'h' };
const latin = s => String(s).replace(/[ა-ჰ]/g, ch => LAT[ch] || ch).replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
const hasKa = s => /[ა-ჰ]/.test(s || '');
// Common Classroom task names. Only a whole known name (plus a number or Latin text) is translated;
// anything else a lecturer wrote stays as written.
const TERMS = [['შუალედური გამოცდა', 'Midterm exam'], ['დასკვნითი გამოცდა', 'Final exam'], ['განმეორებითი გამოცდა', 'Retake exam'],
  ['შუალედური შეფასება', 'Midterm evaluation'], ['დასკვნითი შეფასება', 'Final evaluation'], ['შეფასებადი აქტივობა', 'Graded activity'],
  ['სასემინარო აქტივობა', 'Seminar activity'], ['ჯგუფური დავალება', 'Group assignment'], ['გუნდური დავალება', 'Team assignment'], ['პრაქტიკული დავალება', 'Practical assignment'],
  ['საშინაო დავალება', 'Homework'], ['ლაბორატორიული სამუშაო', 'Lab work'], ['ლაბორატორიული', 'Lab'], ['ლექციის ჩანაწერი', 'Lecture recording'],
  ['პრეზენტაცია', 'Presentation'], ['პროექტი', 'Project'], ['დავალება', 'Assignment'], ['ქვიზი', 'Quiz'], ['ქუიზი', 'Quiz'], ['გამოცდა', 'Exam']];
const enTitle = t => {
  const s = String(t || '').trim();
  for (const [ka, en] of TERMS) if (s.startsWith(ka) && !hasKa(s.slice(ka.length))) return en + s.slice(ka.length);
  return s;
};
const tt = t => EN() ? enTitle(t) : (t || '');
const cn = c => (EN() && c && c.nameEn) || (c ? c.name : '');
const pn = n => !n || !EN() ? (n || '') : (data && data.namesEn && data.namesEn[n]) || (hasKa(n) ? latin(n) : n);
const compName = x => EN() ? enTitle(x.nameEn && !hasKa(x.nameEn) ? x.nameEn : (x.nameEn || x.name)) : x.name;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const WEB = !!self.KLASRUMI_WEB;
const SYNC_EVERY_MS = 2 * 60 * 1000; // while the page is on screen; hidden or closed, the background's 5-minute timer does it
const DAY = 864e5;

const hasChrome = !!(self.chrome && chrome.storage && chrome.storage.local);
const store = hasChrome ? { get: k => chrome.storage.local.get(k), set: o => chrome.storage.local.set(o) } : {
  get: async keys => Object.fromEntries([].concat(keys).map(k => [k, JSON.parse(localStorage.getItem(k) || 'null')])),
  set: async o => { for (const [k, v] of Object.entries(o)) localStorage.setItem(k, JSON.stringify(v)); },
};

let data = null, user = M.emptyUser(), syncError = null, syncing = false, loaded = false;
let lect = []; // deadlines my lecturers posted on Klasrumi's lecturer page (server), kept in btuLect for the reminders too
let filter = 'all', query = '';

async function load() {
  const s = await store.get(['btuData', 'btuUser', 'btuSyncError', 'btuLect']);
  if (s.btuData) data = s.btuData;
  lect = s.btuLect || [];
  user = { ...M.emptyUser(), ...(s.btuUser || {}) }; syncError = s.btuSyncError;
  loaded = true;
  render(true);
  lectRefresh();
}
// btuUserAt: when my notes and marks last changed here, so the website's copy and this one agree (newest wins).
const saveUser = () => store.set({ btuUser: user, btuUserAt: Date.now() });

// ---------- helpers ----------
const courses = () => (data && data.courses) || [];
const courseById = id => courses().find(c => c.id === id);
const messages = () => Object.values((data && data.messages) || {}).sort((a, b) => new Date(b.sent) - new Date(a.sent));
const fmtSent = s => { const d = new Date(s); return `${d.getDate()} ${monS(d.getMonth())}, ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const ago = t => {
  const m = Math.round((Date.now() - new Date(t)) / 60000);
  if (EN()) return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${plural(Math.round(m / 1440), 'day')} ago`;
  return m < 1 ? 'ახლახან' : m < 60 ? `${m} წთ წინ` : m < 1440 ? `${Math.round(m / 60)} სთ წინ` : `${Math.round(m / 1440)} დღის წინ`;
};
const linkify = s => esc(s).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)\]]/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
const isExam = t => t === 'midterm' || t === 'final' || t === 'retake';
const typeLabel = t => isExam(t) ? L('გამოცდა', 'Exam') : t === 'quiz' ? L('ქვიზი', 'Quiz') : L('დავალება', 'Homework');
const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

// Urgency, as in the design: 2 days or less red, 3–6 yellow, 7+ blue. Overdue counts as red.
const level = days => days <= 2 ? 'red' : days <= 6 ? 'yel' : 'blue';
// A quiz or exam whose time has passed is over, not late: grey like a finished one.
const isPastTest = (i, now) => (i.type === 'quiz' || isExam(i.type)) && i.due < now;
const lvOf = (i, now) => i.done || isPastTest(i, now) ? 'done' : level(Math.floor((i.due - now) / DAY));
function leftText(i, now) {
  if (i.done) return L('შესრულდა', 'Done');
  const ms = i.due - now;
  if (ms < 0) return i.type === 'quiz' || isExam(i.type) ? L('ჩატარდა', 'Held') : L('გადაცილდა', 'Overdue');
  const d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / 36e5);
  if (!d && !h) return `${Math.max(1, Math.round(ms / 6e4))} ${L('წთ', 'min')}`;
  return [d ? L(`${d} დღე`, `${d}d`) : '', h ? L(`${h} სთ`, `${h}h`) : ''].filter(Boolean).join(' ');
}
// Days as people say them: today and tomorrow by name, the rest by weekday and date.
const daysTo = d => { const a = new Date(), b = new Date(d); a.setHours(0, 0, 0, 0); b.setHours(0, 0, 0, 0); return Math.round((b - a) / DAY); };
const dayName = d => { const n = daysTo(d); return n === 0 ? L('დღეს', 'Today') : n === 1 ? L('ხვალ', 'Tomorrow') : `${wd3(d.getDay())}, ${d.getDate()} ${monS(d.getMonth())}`; };
const fmtDue = i => `${dayName(i.due)}${i.time ? ', ' + i.time : ''}`;
// With a start: "Fri, 25 Dec, 10:00–12:00", or both days when it ends on another one.
const hm = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const fmtWhen = i => { const s = i.startAt; if (!s) return fmtDue(i);
  const from = fmtDue({ due: s, time: hm(s) }); return sameDay(s, i.due) ? `${from}–${i.time}` : `${from} – ${fmtDue(i)}`; };
// Where it leads: the exam schedule, or the post in Google Classroom.
const openLink = i => (i.source === 'exam' || i.source === 'google') && i.url ? { href: i.url, ext: true } : null;
const aOpen = (l, cls, text) => l ? `<a class="${cls}" href="${esc(l.ext ? safeUrl(l.href) : l.href)}"${l.ext ? ' target="_blank" rel="noopener"' : ''}>${text}</a>` : `<span class="${cls}">${text}</span>`;

const allItems = () => M.buildItems(data, user, lect);
const courseNameOf = i => { const c = courseById(i.courseId); return c ? cn(c) : EN() && i.courseName === 'საგანი უცნობია' ? 'Unknown course' : tt(i.courseName); };
const lecturerOf = i => {
  const c = courseById(i.courseId);
  return i.sender || (c && c.lecturer) || '';
};
// The course's lecturers: the one on the scores page, then whoever teaches its classes.
const lecturersOf = c => [...new Set([c.lecturer, ...(c.classes || []).map(k => k.lecturer)].filter(Boolean))];
// Each lecturer with my group number: the scores page gives "ჯგუფი 1.2 - name", the timetable gives the group per class.
const groupLabel = g => { const t = String(g || '').trim(); return !t ? '' : /^[\d.]+$/.test(t) ? `${L('ჯგუფი', 'Group')} ${t}` : EN() ? t.replace(/^ჯგუფი/, 'Group') : t; };
function teamOf(c) {
  const out = [];
  const add = (name, group) => { if (!name) return; const e = out.find(x => x.name === name); if (e) { if (!e.group) e.group = groupLabel(group); } else out.push({ name, group: groupLabel(group) }); };
  add(c.lecturer, c.group);
  for (const k of c.classes || []) add(k.lecturer, k.group);
  return out;
}
// A lecturer's work e-mail (from their Classroom profile): a click copies it.
const emailOf = name => (data && data.emails && data.emails[name]) || '';
const MAIL_ICO = '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M4 4h16a2 2 0 0 1 2 2v.7l-10 6.200L2 6.700V6a2 2 0 0 1 2-2zM2 9.100l9.500 5.900a1 1 0 0 0 1 0L22 9.100V18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z"/></svg>';
// A message's sender in the lecturers' colour, when it is one of mine (not the university's office).
const senderHtml = name => courses().some(c => lecturersOf(c).includes(name)) ? `<span class="lec">${esc(pn(name))}</span>` : `<span>${esc(pn(name))}</span>`;
const lecturerHtml = name => {
  const mail = emailOf(name);
  return mail ? `<button class="tm-mail" type="button" data-copy="${esc(mail)}" title="${esc(mail)}" aria-label="${esc(L(`${name}: მეილის დაკოპირება (${mail})`, `${pn(name)}: copy e-mail (${mail})`))}"><b>${esc(pn(name))}</b>${MAIL_ICO}</button>` : `<b>${esc(pn(name))}</b>`;
};
const teamHtml = c => teamOf(c).map(t => `<span class="tm-row">${lecturerHtml(t.name)}${t.group ? `<span class="grp">${esc(t.group)}</span>` : ''}</span>`).join('');
// Nothing older than two weeks: past quizzes and homework drop out of every list.
const MAX_AGE = 14 * DAY;
// What the lists show: everything dated from two days ago on, soonest first.
const listItems = now => allItems().filter(i => i.due && i.due >= now - 2 * DAY).sort((a, b) => a.due - b.due);
// Every quiz and homework from შეფასებები (not the exams), with my score or where it stands:
// written → grey with the score; missed (no score, a later one has one) → grey with red; a date known →
// that date; no date anywhere → a button to set it when I hear it.
const gradeRowsOf = id => (data ? M.gradeList(data, user, allItems())[id] : null) || [];
const outOf = x => x.max != null ? `<span class="gl-max">/ ${esc(x.max)}</span>` : '';
function gradeListHtml(c) {
  // The exams (midterm, final) too, at the end: just their score, no date button (Classroom's exam schedule has those).
  const exams = (c.components || []).filter(x => ['midterm', 'final', 'retake'].includes(x.type)).map(x => ({ ...x, task: false, state: x.graded ? 'graded' : 'open' }));
  const rows = [...gradeRowsOf(c.id), ...exams];
  if (!rows.length) return '';
  const row = x => {
    const name = `<span class="gl-n">${esc(compName(x))}</span>`;
    if (x.state === 'graded') return `<li class="gl s-graded">${name}<span class="gl-v"><b>${esc(x.score)}</b>${outOf(x)}</span></li>`;
    if (x.state === 'skipped') return `<li class="gl s-skipped">${name}<span class="gl-v"><em>${L('გამოტოვებული', 'Missed')}</em><b>—</b>${outOf(x)}</span></li>`;
    if (x.state === 'dated') return `<li class="gl s-dated">${name}<span class="gl-v"><em>${esc(`${wd3(x.due.getDay())}, ${x.due.getDate()} ${monS(x.due.getMonth())}`)}</em><b>—</b>${outOf(x)}</span></li>`;
    return `<li class="gl s-open">${name}<span class="gl-v">${x.task ? `<button class="gl-set" type="button" data-sd="${esc(c.id)}" data-sdn="${esc(x.name)}" title="${esc(L(`გაიგე, როდისაა „${x.name}“? დააჭირე და ჩაწერე თარიღი.`, `Heard when “${compName(x)}” is? Tap to set the date.`))}">${L('+ თარიღი', '+ date')}</button>` : ''}<b>—</b>${outOf(x)}</span></li>`;
  };
  return `<ul class="glist">${rows.map(row).join('')}</ul>`;
}
// The course's grade items (შეფასებები) with no score and no date yet: what the add dialog offers.
const undatedOf = id => (data ? M.undated(data, user, allItems())[id] : null) || [];

// Consecutive hours of the same course become one block: 11:00–12:50.
function mergedClasses(weekday, courseId) {
  const rows = [];
  for (const c of courses()) if (!courseId || c.id === courseId) for (const k of c.classes || []) if (k.weekday === weekday) rows.push({ ...k, course: c });
  rows.sort((a, b) => a.start.localeCompare(b.start));
  const out = [];
  for (const r of rows) {
    const p = out[out.length - 1];
    if (p && p.course.id === r.course.id && p.end && mins(r.start) - mins(p.end) <= 15) { p.end = r.end || p.end; continue; }
    out.push({ ...r });
  }
  return out;
}
function nextMeeting(c, now) {
  const nowMin = now.getHours() * 60 + now.getMinutes();
  let best = null;
  for (let off = 0; off < 7 && !best; off++) {
    const wd = (now.getDay() + off) % 7;
    const k = mergedClasses(wd, c.id).find(x => off > 0 || mins(x.end || x.start) > nowMin);
    if (k) best = { ...k, off };
  }
  if (!best) return null;
  const day = best.off === 0 ? L('დღეს', 'Today') : best.off === 1 ? L('ხვალ', 'Tomorrow') : wd3((now.getDay() + best.off) % 7);
  return { when: `${day}, ${best.start}`, room: best.room };
}

// Nothing due: a green tick, so a free course reads as good news.
const CHECK = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20zM16.900 9.300l-6.200 6.200-3.600-3.600 1.500-1.500 2.100 2.100 4.700-4.700z"/></svg>';
const CAL = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M7 2h2v2h6V2h2v2h2a2 2 0 0 1 2 2v3H3V6a2 2 0 0 1 2-2h2zM3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';

// course: when the row sits under its course, the course name and that course's lecturers aren't repeated.
// Homework goes by Gmail or Google Classroom, which BTU Classroom can't see: the student marks it sent.
// Sent homework counts as done (no reminders, it moves to დასრულებული) until they undo it.
const SEND_ICO = '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M21.900 3.300a1 1 0 0 0-1.300-1.200L2.700 8.600a1 1 0 0 0 0 1.900l7 2.600L18 6l-7.100 8.300 2.600 7a1 1 0 0 0 1.900 0z"/></svg>';
function sentHtml(i) {
  if (i.type !== 'homework' || typeof i.handed === 'boolean' && i.source === 'google') return ''; // Google itself says if it was turned in
  if (i.sent) return `<div class="dl-sent is-sent">${TICK}<span>${L('გაგზავნილია', 'Sent')}</span><button class="dl-unsend" type="button" data-unsent="${esc(i.id)}">${L('გაუქმება', 'Undo')}</button></div>`;
  if (i.done) return '';
  return `<div class="dl-sent"><button class="sent-btn" type="button" data-sent="${esc(i.id)}">${SEND_ICO}${L('გავაგზავნე', 'I sent it')}</button></div>`;
}

// ---------- მთავარი ----------
// Finished: quizzes and homework that are graded, plus quizzes already held, from the last two weeks.
const finishedItems = now => allItems().filter(i => i.due && !isExam(i.type) && isFinished(i, now) && now - i.due <= MAX_AGE).sort((a, b) => a.due - b.due);
// Exams: every exam of the semester, held or not.
const examItems = () => allItems().filter(i => i.due && isExam(i.type)).sort((a, b) => a.due - b.due);
// What each tab lists; every tab uses the same course cards.
// ყველა shows only what's still ahead: finished quizzes and homework live in their own tab.
const isFinished = (i, now) => !isExam(i.type) && (i.done || isPastTest(i, now));
const tabItems = (items, now) => filter === 'done' ? finishedItems(now) : filter === 'exam' ? examItems() : items.filter(i => !isFinished(i, now));

// The main list, grouped by course: name, lecturers, then that course's quizzes and homework.
function listHtml(items, now) {
  // On the website (klasrumi.pages.dev) the data comes from the student's extension, not from Classroom.
  if (!data && !user.manual.length) return `<div class="card"><p class="empty" style="border:0">${self.KLASRUMI_WEB
    ? L('ჯერ ცარიელია. შენს კომპიუტერზე, კლასრუმის გაფართოებაში, დააჭირე „ნოტიფიკაციებს“ და შედი იმავე BTU ანგარიშით. შენი საგნები და დედლაინები აქაც გამოჩნდება. ლექტორი ხარ? ავტომატურად გიცნობთ, როცა შენი რომელიმე სტუდენტი Klasrumi-ს გამოიყენებს; მერე გადი და თავიდან შედი.', 'Nothing here yet. On your computer, in the Klasrumi extension, press “Notifications” and sign in with the same BTU account. Your courses and deadlines then show here too. A lecturer? You’ll be recognised automatically once one of your students uses Klasrumi; then sign out and in again.')
    : L('ჯერ ცარიელია. შენი საგნები და დედლაინები Classroom-დან თავისით წამოვა.', 'Nothing here yet. Your courses and deadlines will arrive from Classroom by themselves.')}</p></div>`;
  const q = ''; // search was removed from the home page
  const has = s => !!s && (s.toLowerCase().includes(q) || (EN() && pn(s).toLowerCase().includes(q)) || (EN() && enTitle(s).toLowerCase().includes(q)));
  const rows = tabItems(items, now);
  const groups = courses().map(c => {
    const courseHit = !q || has(c.name) || has(c.nameEn) || lecturersOf(c).some(has);
    return { c, rows: rows.filter(i => i.courseId === c.id && (courseHit || has(i.title))), courseHit };
  });
  const other = rows.filter(i => !courseById(i.courseId) && (!q || has(i.title) || has(i.courseName)));
  // With a filter or a search, show only courses that have something; otherwise all my courses.
  const shown = groups.filter(g => g.rows.length || (filter === 'all' && (!q || g.courseHit)))
    .sort((a, b) => (a.rows.length ? +a.rows[0].due : Infinity) - (b.rows.length ? +b.rows[0].due : Infinity));
  if (!shown.length && !other.length) return `<div class="card"><p class="empty${!q && filter === 'all' ? ' free' : ''}" style="border:0">${!q && filter === 'all' ? CHECK : ''}${q ? L('ვერაფერი მოიძებნა.', 'Nothing found.') : filter === 'done' ? L('დასრულებული ქვიზები და დავალებები ჯერ არ არის.', 'No finished quizzes or homework yet.') : filter === 'exam' ? L('გამოცდები ჯერ არ არის.', 'No exams yet.') : L('ყველაფერი გაკეთებულია, დაისვენე!', 'All done. Take a break!')}</p></div>`;
  // One sheet: each course is a line of it, its quizzes and homework beside the name. Exams are one plain list by date.
  if (filter === 'exam') return `<div class="sheet"><section class="sh-c flat"><div class="sh-rows">${rows.map(i => homeRow(i, now, null, true)).join('')}</div></section></div>`;
  const line = (title, who, link, list, c) => `<section class="sh-c">
      <div class="sh-h"><h3>${link ? `<a href="${link}">${esc(title)}</a>` : esc(title)}</h3>${who ? `<p class="sh-who">${who}</p>` : ''}</div>
      <div class="sh-rows">${list.length ? list.map(i => homeRow(i, now, c)).join('') : `<p class="sh-free">${CHECK}<span>${L('ყველაფერი გაკეთებულია, ყოჩაღ!', 'All done, well done!')}</span></p>`}</div>
    </section>`;
  return `<div class="sheet">${shown.map(g => line(cn(g.c), teamHtml(g.c), `#/course/${esc(g.c.id)}`, g.rows, g.c)).join('')
    // A Google Classroom course that fits none of mine is a line of its own, under the name it has there.
    + [...new Set(other.filter(i => i.source === 'google').map(i => i.courseName))].map(n => line(n, 'Google Classroom', '', other.filter(i => i.source === 'google' && i.courseName === n), {})).join('')
    + (other.some(i => i.source !== 'google') ? line(L('სხვა', 'Other'), '', '', other.filter(i => i.source !== 'google'), null) : '')}</div>`;
}
// One quiz, homework or exam on the sheet. exam: the course on top, the exam's name under it.
function homeRow(i, now, course, exam = false) {
  const lv = lvOf(i, now), who = lecturerOf(i), showWho = who && !(course && lecturersOf(course).includes(who));
  return `<div class="row${i.done ? ' done' : lv === 'red' ? ' soon' : ''}" data-row="${esc(i.id)}">
    <div class="row-b">${aOpen(openLink(i), 'row-t', esc(exam ? courseNameOf(i) : tt(i.title)))}
      ${exam ? `<p class="row-m">${esc(tt(i.title))}</p>` : course ? '' : `<p class="row-m">${esc(courseNameOf(i))}</p>`}${showWho ? `<p class="row-m lec">${esc(pn(who))}</p>` : ''}
      ${(i.source === 'lecturer' || i.source === 'google') && i.note ? `<p class="row-m note">${esc(i.note)}</p>` : ''}${i.source === 'google' && courseById(i.courseId) ? '<p class="row-gc">Google Classroom</p>' : ''}${sentHtml(i)}${i.source === 'manual' ? `<div class="dl-mine">${L('ჩემი ჩანაწერი', 'My note')} <button class="dl-del" type="button" data-del="${esc(i.id)}" aria-label="${esc(L(`წაშლა: ${i.title}`, `Delete: ${i.title}`))}">${L('წაშლა', 'Delete')}</button></div>` : ''}</div>
    <div class="row-r"><span class="row-d">${esc(fmtWhen(i)).replace(' – ', ' –<br>').replace(/, (?=[\d:]+–)/, '<br>')}</span><span class="left t-${lv}">${esc(leftText(i, now))}</span></div></div>`;
}

// On top: the nearest quiz still ahead, then the next two weeks, day by day, with a mark for everything due.
const MON_ON = ['იანვარს', 'თებერვალს', 'მარტს', 'აპრილს', 'მაისს', 'ივნისს', 'ივლისს', 'აგვისტოს', 'სექტემბერს', 'ოქტომბერს', 'ნოემბერს', 'დეკემბერს'];
// "ხვალ 10:00-ზე ქვიზი გაქვს": the nearest quiz said in a sentence.
function quizSentence(i, now) {
  if (i.startAt && i.startAt <= now) return L('ქვიზი უკვე დაწყებულია', 'Your quiz has started');
  const at = i.startAt || i.due, n = daysTo(at), t = i.startAt ? hm(at) : i.time || '23:59';
  const ka = n === 0 ? 'დღეს' : n === 1 ? 'ხვალ' : n === 2 ? 'ზეგ' : n < 7 ? WD[at.getDay()].replace(/ი$/, '') + 'ს' : `${at.getDate()} ${MON_ON[at.getMonth()]}`;
  const en = n === 0 ? 'today' : n === 1 ? 'tomorrow' : n < 7 ? 'on ' + WD_FULL_EN[at.getDay()] : `on ${at.getDate()} ${MON_EN[at.getMonth()]}`;
  // No start and the end of the day: it's a last moment, not when the quiz happens.
  return !i.startAt && t === '23:59' ? L(`${ka} ქვიზი გაქვს, 23:59-მდე`, `You have a quiz ${en}, until 23:59`) : L(`${ka} ${t}-ზე ქვიზი გაქვს`, `You have a quiz ${en} at ${t}`);
}
function nextQuizHtml(now) {
  const next = listItems(now).find(i => i.type === 'quiz' && !i.done && i.due >= now);
  // Nothing left at all: the moment to say so.
  if (!next && courses().length && !listItems(now).some(i => !isFinished(i, now))) return `<header class="next all-done"><h1>${CHECK}<span>${L('ყველაფერი გააკეთე, ყოჩაღ!', 'You’ve done everything, well done!')}</span></h1><p>${L('აღარაფერი დაგრჩა, დაისვენე.', 'Nothing left to do. Take a break.')}</p></header>`;
  if (!next) return `<header class="next"><h1>${L('ქვიზი ჯერ არ ჩანს', 'No quiz in sight')}</h1></header>`;
  const who = lecturerOf(next), left = leftText(next, now);
  return `<header class="next"><div><h1>${esc(quizSentence(next, now)).replace(/\d\d:\d\d-\S+/, '<span class="nb">$&</span>')}</h1>
    <p>${aOpen(openLink(next), 'next-t', esc(tt(next.title)))}, ${esc(courseNameOf(next))}${who ? `, <span class="lec">${esc(pn(who))}</span>` : ''}</p></div><p class="next-left t-${lvOf(next, now)}">${esc(L(`დარჩა ${left}`, `${left} left`))}</p></header>`;
}
function daysHtml(now) {
  const items = listItems(now).filter(i => !isFinished(i, now) && i.due >= now);
  const day = k => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + k), its = items.filter(i => sameDay(i.due, d));
    const inner = `<span class="dy-w">${k ? wd3(d.getDay()) : L('დღეს', 'Today')}</span><span class="dy-n">${d.getDate()}</span><span class="dy-m">${its.map(i => `<i class="lv-${lvOf(i, now)}"></i>`).join('')}</span>`;
    const cls = `dy${its.length ? ' lv-' + lvOf(its[0], now) : ''}${k ? '' : ' now'}${d.getDay() === 1 && k ? ' wk' : ''}`;
    const what = its.map(i => `${tt(i.title)}, ${courseNameOf(i)}`).join('; ');
    return its.length ? `<button class="${cls} has" type="button" data-jump="${esc(its[0].id)}" title="${esc(what)}" aria-label="${esc(`${d.getDate()} ${monS(d.getMonth())}: ${what}`)}">${inner}</button>` : `<div class="${cls}">${inner}</div>`;
  };
  return `<div class="days" role="group" aria-label="${L('შემდეგი ორი კვირა', 'The next two weeks')}">${Array.from({ length: 14 }, (_, k) => day(k)).join('')}</div>`;
}

function viewHome(now) {
  const F = [['all', L('ყველა', 'All')], ['done', L('დასრულებული', 'Finished')], ['exam', L('გამოცდები', 'Exams')]];
  return `<div class="home">
    ${data || user.manual.length ? `<div class="top">${nextQuizHtml(now)}${listItems(now).some(i => i.type === 'quiz' && !i.done && i.due >= now) ? daysHtml(now) : ''}</div>` : ''}
    <div class="tabs" role="group" aria-label="${L('ფილტრი', 'Filter')}">${F.map(([k, l]) => `<button class="tab" type="button" data-f="${k}" aria-pressed="${k === filter}">${l}</button>`).join('')}</div>
    <div id="dlist">${listHtml(listItems(now), now)}</div>
  </div>`;
}
// A marked day was pressed: show its first item in the list.
function jumpTo(id) {
  const find = () => [...document.querySelectorAll('[data-row]')].find(r => r.dataset.row === id);
  if (!find()) { filter = 'all'; render(); }
  const r = find(); if (!r) return;
  r.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  r.classList.remove('lit'); void r.offsetWidth; r.classList.add('lit');
}
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-jump]'); if (b) jumpTo(b.dataset.jump); });

// ---------- one course (opened from its card on მთავარი) ----------
const weekNow = now => M.semesterWeek(data, user, now);
function viewCourse(id, now) {
  const c = courseById(id);
  if (!c) return `<a class="back" href="#/home"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>${L('მთავარი', 'Home')}</a><div class="card"><p class="empty" style="border:0">${L('კურსი ვერ მოიძებნა.', 'Course not found.')}</p></div>`;
  const items = allItems().filter(i => i.courseId === id && i.due && now - i.due <= MAX_AGE).sort((a, b) => a.due - b.due);
  const comps = c.components || [];
  const total = c.total ?? comps.reduce((s, x) => s + (x.score || 0), 0);
  let who = null;
  // Only my lecturers' files (my groups' lecturers, the scores page's, my timetable's). If none of the
  // names match (Classroom wrote them differently), show everything rather than nothing.
  const norm = n => String(n || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const mineL = new Set([...(c.groups || []).filter(g => g.mine).map(g => g.lecturer), ...lecturersOf(c)].filter(Boolean).map(norm));
  const allMats = c.materials || [];
  const myMats = allMats.filter(m => mineL.has(norm(m.lecturer)));
  const mats = (myMats.length ? myMats : allMats).map(m => {
    const head = m.lecturer && m.lecturer !== who ? `<li class="grp lec">${esc(pn(who = m.lecturer))}</li>` : '';
    return `${head}<li><a href="${esc(safeUrl(m.url))}" target="_blank" rel="noopener">${esc(m.name)}</a></li>`;
  }).join('');
  const msgs = messages().filter(m => m.courseId === id).slice(0, 6);
  const flag = c.finalAllowed === true ? `<span class="flag yes">${L('ფინალურზე დაშვებული ხარ', 'You are allowed to take the final')}</span>`
    : c.finalAllowed === false ? `<span class="flag no">${L('ფინალურზე ჯერ არ ხარ დაშვებული', 'Not yet allowed to take the final')}</span>` : '';
  const meet = nextMeeting(c, now);
  return `<header class="head"><div><a class="back" href="#/home"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>${L('მთავარი', 'Home')}</a><h1>${esc(cn(c))}</h1><p class="sub">${[...[c.code, groupLabel(c.group)].filter(Boolean).map(esc), ...(c.lecturer ? [`<span class="lec">${esc(pn(c.lecturer))}</span>`] : [])].join(', ')}</p></div>
      <div class="links2">${c.syllabusUrl ? `<a href="${esc(c.syllabusUrl)}" target="_blank" rel="noopener">${L('სილაბუსი', 'Syllabus')}</a>` : ''}${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${L('Classroom-ში', 'In Classroom')}</a>` : ''}</div></header>
    <div class="cols">
      <section class="col-main">
        <div class="card"><div class="card-head"><div class="between"><h2>${L('დედლაინები', 'Deadlines')}</h2>${meet ? `<span class="meet">${CAL}<span>${L('შემდეგი შეხვედრა', 'Next class')}: <strong>${esc(meet.when)}</strong>, ${esc(meet.room)}</span></span>` : ''}</div></div>
          ${items.length ? `<div class="rows">${items.map(i => homeRow(i, now, c)).join('')}</div>` : `<p class="empty">${L('ამ კურსში დედლაინები არ არის.', 'No deadlines in this course.')}</p>`}</div>
        <div class="card pad"><div class="between"><h2>${L('შეფასებები', 'Grades')}</h2><div class="total"><b>${esc(Math.round(total * 10) / 10)}</b><span>/ 100 ${L('ქულა', 'points')}</span></div></div>
          ${flag ? `<p style="margin-top:12px">${flag}</p>` : ''}
          ${comps.length ? gradeListHtml(c) : `<p class="empty">${L('შეფასებები ჯერ არ არის.', 'No grades yet.')}</p>`}</div>
      </section>
      <aside class="col-side">
        <div class="card pad"><h2>${L('მასალები', 'Materials')}</h2>${mats ? `<ul class="plain">${mats}</ul>` : `<p class="empty">${L('მასალები არ არის ატვირთული.', 'No materials uploaded.')}</p>`}</div>
        <div class="card pad"><h2>${L('შეტყობინებები', 'Messages')}</h2>${msgs.length ? `<ul class="plain">${msgs.map(m => `<li><a href="#/messages/${esc(m.id)}">${esc(tt(m.subject))}</a><span class="hint">${esc(fmtSent(m.sent))}</span></li>`).join('')}</ul>` : `<p class="empty">${L('შეტყობინებები არ არის.', 'No messages.')}</p>`}</div>
      </aside>
    </div>`;
}

// ---------- GPA ----------
// My GPA so far (from the study card), a wanted one, and the points each course must end with to get there.
// Any of the points can be typed over; the result follows.
let gp = { want: null, f: {} };
const g2 = x => x == null ? '—' : (Math.floor(x * 100 + 1e-6) / 100).toFixed(2);
const letter = s => s >= 91 ? 'A' : s >= 81 ? 'B' : s >= 71 ? 'C' : s >= 61 ? 'D' : s >= 51 ? 'E' : 'F';
function gpaNow() {
  const own = user.gpa || {}, past = data.card || (own.gpa > 0 && own.n > 0 ? { now: own.gpa, gpa: own.gpa, n: own.n } : null);
  const cs = courses().map(c => ({ ...M.gpaCourse(c, new Set(gradeRowsOf(c.id).filter(x => x.state === 'skipped').map(x => x.name))), course: c }));
  const top = M.gpaOf(past, cs.map(c => c.max)), was = past && past.n ? past.gpa : null;
  // To begin with: a little above what I have, if that leaves some points to spare; else what I have; else the most that can be reached.
  const next = was == null ? 3 : Math.min(4, (Math.floor(was * 10 + 1e-6) + 1) / 10);
  const want = gp.want ?? (next <= M.gpaOf(past, cs.map(c => c.now + 0.85 * (c.max - c.now))) ? next : was != null && Math.floor(was * 100) / 100 <= top ? Math.floor(was * 100) / 100 : Math.floor(top * 100) / 100);
  const plan = M.gpaPlan(cs, past, want), f = cs.map((c, i) => gp.f[c.id] ?? plan[i]);
  return { past, cs, top, want, f, end: M.gpaOf(past, f), low: M.gpaOf(past, cs.map(c => c.now)) };
}
function viewGpa() {
  if (!data || !courses().length) return `<header class="head"><h1>GPA</h1></header><p class="hint">${L('გამოჩნდება, როცა შენი საგნები Classroom-დან წამოვა.', 'Shows up once your courses arrive from Classroom.')}</p>`;
  const { past, cs, top, want, f, end, low } = gpaNow(), own = user.gpa || {}, all = cs.reduce((s, c, i) => s + Math.max(0, f[i] - c.now), 0);
  const row = (c, i) => {
    const add = f[i] - c.now, lost = c.pass > c.max;
    const note = lost ? L(`მაქსიმუმ ${c.max} გამოვა, ჩასაბარებლად ${c.pass} გჭირდება`, `At most ${c.max}; passing takes ${c.pass}`)
      : f[i] > c.max ? L(`მაქსიმუმ ${c.max} გამოვა`, `At most ${c.max}`)
      : f[i] < c.pass ? L(`ჩასაბარებლად ${c.pass} გჭირდება`, `Passing takes ${c.pass}`) : '';
    return `<li><div class="gpa-n"><b>${esc(cn(c.course))}</b><span>${L(`ახლა ${c.now}, კიდევ ${c.max - c.now} შეგიძლია აიღო`, `Now ${c.now}, up to ${c.max - c.now} more`)}</span><em data-g="note${i}">${esc(note)}</em></div>
      <strong data-g="add${i}">${add > 0 ? '+' + add : ''}</strong>
      <label><input type="number" inputmode="numeric" min="0" max="100" step="1" data-gf="${esc(c.id)}" value="${f[i]}" aria-label="${esc(L('საბოლოო ქულა: ', 'Final points: ') + cn(c.course))}"><span data-g="let${i}">${letter(f[i])}</span></label></li>`; };
  const field = (k, label, v, step, max) => `<label>${label}<input type="number" inputmode="decimal" min="0" max="${max}" step="${step}" data-gown="${k}" value="${v ?? ''}"></label>`;
  return `<div class="gpa"><header class="head"><h1>GPA</h1></header>
    <div class="gpa-top"><p><span>${L('ახლა', 'Now')}</span><b data-g="now">${g2(past && past.now)}</b></p>
      <p class="gpa-want"><label for="gpaWant">${L('მინდა', 'I want')}</label><input id="gpaWant" type="number" inputmode="decimal" min="0" max="4" step="0.05" value="${want.toFixed(2)}"></p>
      <p><span>${L('სემესტრის ბოლოს', 'After this semester')}</span><b class="gpa-end" data-g="end">${g2(end)}</b></p></div>
    ${data.card ? '' : `<div class="gpa-own">${field('gpa', L('აქამდე GPA', 'GPA so far'), own.gpa, 0.01, 4)}${field('n', L('ჩაბარებული საგნები', 'Courses passed'), own.n, 1, 80)}<p class="hint">${L('თავისით შეივსება, როცა ახალი გაფართოება განახლდება. პირველკურსელმა ცარიელი დატოვოს.', 'Fills in by itself once the new extension refreshes. In your first semester, leave it empty.')}</p></div>`}
    <p class="gpa-say" data-g="say">${want > top + 1e-9 ? L(`ამ სემესტრში მაქსიმუმ ${g2(top)} გამოვა.`, `The most you can reach this semester is ${g2(top)}.`)
      : all ? L(`სულ კიდევ ${all} ქულა უნდა აიღო:`, `You need ${all} more points in all:`) : L('მეტი ქულა აღარ გჭირდება.', 'You need no more points.')}</p>
    <ul class="gpa-l">${cs.map(row).join('')}</ul>
    <p class="hint" data-g="foot">${L(`თუ მეტს ვეღარ აიღებ, გამოვა ${g2(low)}. ერთი ქულა ყველა საგანში ერთნაირად ითვლება, კრედიტებს მნიშვნელობა არ აქვს. ეს მიახლოებითი დათვლაა, ოფიციალური სასწავლო ბარათშია.`, `With no more points it would be ${g2(low)}. A point counts the same in every course, whatever its credits. This is an estimate; the official one is on your study card.`)}</p></div>`;
}
// While I type, only the numbers around change; the field I am in is left alone.
function paintGpa(from) {
  const t = document.createElement('template'); t.innerHTML = viewGpa();
  const v = $('view');
  t.content.querySelectorAll('[data-g]').forEach(n => { const o = v.querySelector(`[data-g="${n.dataset.g}"]`); if (o && o.textContent !== n.textContent) o.textContent = n.textContent; });
  t.content.querySelectorAll('input').forEach(n => { const o = n.id ? $(n.id) : v.querySelector(n.dataset.gf ? `[data-gf="${CSS.escape(n.dataset.gf)}"]` : `[data-gown="${n.dataset.gown}"]`); if (o && o !== from) o.value = n.value; });
}
document.addEventListener('input', e => {
  const t = e.target; if (!t.closest || !t.closest('.gpa')) return;
  const x = t.value === '' || !Number.isFinite(+t.value) ? null : +t.value;
  if (t.id === 'gpaWant') gp = { want: x == null ? null : Math.min(4, Math.max(0, x)), f: {} };
  else if (t.dataset.gf) { if (x == null) delete gp.f[t.dataset.gf]; else gp.f[t.dataset.gf] = Math.min(100, Math.max(0, Math.round(x))); }
  else if (t.dataset.gown) { user.gpa = { ...(user.gpa || {}), [t.dataset.gown]: x == null ? null : Math.min(t.dataset.gown === 'n' ? 80 : 4, Math.max(0, x)) }; gp = { want: null, f: {} }; saveUser(); }
  paintGpa(t);
});
document.addEventListener('change', e => { if (e.target.closest && e.target.closest('.gpa')) paintGpa(); });

// ---------- ცხრილი ----------
// My week (from the timetable), then each course: my group and the other groups my lecturer teaches,
// so I can see where I could move. A group that overlaps one of my other classes says so.
const WD_FULL_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const wdFull = k => (EN() ? WD_FULL_EN : WD)[k];
const wkOrder = k => (k + 6) % 7; // Monday first
// Back-to-back hours in the same room become one range: 15:00–16:50.
function mergeSlots(slots) {
  const out = [];
  for (const s of [...slots].sort((a, b) => wkOrder(a.weekday) - wkOrder(b.weekday) || a.start.localeCompare(b.start))) {
    const p = out[out.length - 1];
    if (p && p.weekday === s.weekday && p.room === s.room && p.end && mins(s.start) - mins(p.end) <= 15) { p.end = s.end || p.end; continue; }
    out.push({ ...s });
  }
  return out;
}
const span = s => `${s.start}${s.end ? '–' + s.end : ''}`;
// Quizzes and homework still ahead in the next 7 days (today included), not done: they color the schedule.
const weekDue = now => { const end = new Date(now); end.setHours(0, 0, 0, 0); end.setDate(end.getDate() + 7);
  return allItems().filter(i => i.due && !i.done && !isExam(i.type) && i.due >= now && i.due < end).sort((a, b) => a.due - b.due); };
// The date a weekday column stands for: its next day from today on.
const dateOfWd = (d, now) => { const x = new Date(now); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() + (d - now.getDay() + 7) % 7); return x; };
// My group number on a schedule box: the timetable's, else my group in the course's group list, else the scores page's.
const myGroup = (g, c) => g || (c && (((c.groups || []).find(x => x.mine) || {}).group || c.group)) || '';
const groupDiv = (g, c) => { const t = myGroup(g, c); return t ? `<div class="g">${esc(groupLabel(t))}</div>` : ''; };
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const TICK = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

function groupsCard(c, now = new Date(), due = weekDue(now)) {
  const mine = due.filter(i => i.courseId === c.id), lv = mine.length ? lvOf(mine[0], now) : '';
  const groups = c.groups || [];
  const mineLect = [...new Set(groups.filter(g => g.mine).map(g => g.lecturer))];
  const who = mineLect.length ? mineLect : lecturersOf(c);
  const rows = groups.map(g => ({ ...g, slots: mergeSlots(g.slots || []) }))
    // In week order (Monday first, then by time); my group sits in its place, marked.
    .sort((a, b) => (a.slots[0] && b.slots[0] ? wkOrder(a.slots[0].weekday) - wkOrder(b.slots[0].weekday) || a.slots[0].start.localeCompare(b.slots[0].start) : 0)
      || a.group.localeCompare(b.group, undefined, { numeric: true }));
  const body = rows.length ? `<table class="gtable">
      <thead><tr><th>${L('ჯგუფი', 'Group')}</th><th>${L('დღე', 'Day')}</th><th>${L('დრო', 'Time')}</th><th>${L('აუდიტორია', 'Room')}</th></tr></thead>
      <tbody>${rows.map(g => {
        const sl = g.slots.length ? g.slots : [{ weekday: null, start: '', end: '', room: '' }];
        return sl.map((s, k) => `<tr class="${g.mine ? 'mine' : ''}${g.mine && lv ? ' due lv-' + lv : ''}${k ? ' cont' : ''}">
          <td>${k ? '' : `<span class="gnum">${esc(g.group)}</span>${g.mine ? `<span class="gmine">${TICK}${L('შენი', 'Yours')}</span>` : ''}`}</td>
          <td class="tday" title="${s.weekday == null ? '' : esc(wdFull(s.weekday))}">${s.weekday == null ? '—' : esc(wd3(s.weekday))}</td><td class="tnum">${esc(span(s))}</td><td>${esc(s.room || '—')}</td></tr>`).join('');
      }).join('')}</tbody></table>`
    : `<p class="empty">${L('ჯგუფები შემდეგი განახლების მერე გამოჩნდება.', 'Groups show up after the next refresh.')}</p>`;
  return `<section class="card gcard${lv ? ' due lv-' + lv : ''}">
      <div class="gcard-h"><h3><a href="#/course/${esc(c.id)}">${esc(cn(c))}</a></h3>
        <p class="csec-who">${who.map(n => `<span class="tm-row">${lecturerHtml(n)}</span>`).join('')}</p>
        ${mine.map(i => `<p class="gdue lv-${lvOf(i, now)}"><b>${typeLabel(i.type)}</b> ${esc(tt(i.title))}, ${esc(fmtDue(i))}</p>`).join('')}</div>
      ${body}</section>`;
}

function viewSchedule(now) {
  const today = now.getDay();
  const days = [1, 2, 3, 4, 5, 6, 0].filter(d => d !== 0 || mergedClasses(0).length);
  const due = weekDue(now);
  // Each column is that weekday's next date; a class with a quiz or homework due that day is colored,
  // and one due on a day without that course's class gets its own block.
  const week = days.map(d => {
    const cls = mergedClasses(d), date = dateOfWd(d, now);
    const dayDue = due.filter(i => sameDay(i.due, date));
    const evs = cls.map(k => {
      const its = dayDue.filter(i => i.courseId === k.course.id);
      return [k.start, `<a class="ev cl${its.length ? ' due lv-' + lvOf(its[0], now) : ''}" href="#/course/${esc(k.course.id)}" title="${esc(its.map(i => `${typeLabel(i.type)}: ${tt(i.title)}${i.time ? ', ' + i.time : ''}`).join(' · '))}"><div class="k"><span>${esc(span(k))}</span>${k.room ? `<span class="rm">${esc(k.room)}</span>` : ''}</div><div class="n">${esc(cn(k.course))}</div>${groupDiv(k.group, k.course)}</a>`];
    });
    const extra = dayDue.filter(i => !cls.some(k => k.course.id === i.courseId)).map(i => { const l = openLink(i);
      // The full time, as for a class: that course's class (any day) starting at the due time, e.g. 11:00–12:50.
      const st = i.startAt && sameDay(i.startAt, i.due) ? hm(i.startAt) : '';
      const m = i.time && !st && [0, 1, 2, 3, 4, 5, 6].flatMap(w => mergedClasses(w, i.courseId)).find(k => k.start === i.time);
      return [m ? m.start : st || i.time || '23:59', `<a class="ev cl due lv-${lvOf(i, now)}" href="${l && !l.ext ? esc(l.href) : '#/course/' + esc(i.courseId)}" title="${esc(`${typeLabel(i.type)}: ${tt(i.title)}`)}"><div class="k"><span>${esc(m ? span(m) : st ? `${st}–${i.time}` : i.time || '23:59')}</span>${m && m.room ? `<span class="rm">${esc(m.room)}</span>` : ''}</div><div class="n">${esc(courseNameOf(i))}</div>${groupDiv(m && m.group, courseById(i.courseId))}</a>`]; });
    // By start time, classes and due dates together.
    const all = [...evs, ...extra].sort((a, b) => a[0].padStart(5, '0').localeCompare(b[0].padStart(5, '0'))).map(e => e[1]);
    return `<div class="wday${d === today ? ' today' : ''}">
      <div class="wday-h"><span>${esc(wdFull(d))}</span><em>${date.getDate()} ${esc(monS(date.getMonth()))}</em></div>
      ${all.length ? all.join('') : `<p class="free-day">${L('თავისუფალი', 'Free')}</p>`}
    </div>`;
  }).join('');
  const list = courses();
  const wk = weekNow(now);
  // The week number comes from the first message of the semester (read-only).
  const wkBox = wk != null ? `<p class="wk">${L(`${wk === 1 ? 'პირველი' : wk + '-ე'} კვირა`, `Week ${wk}`)}</p>` : '';
  return `<header class="head"><div><h1>${L('ცხრილი', 'Schedule')}</h1><p class="sub">${L('შენი საგნები და ჯგუფები. თითო საგანში ჩანს შენი ლექტორის სხვა ჯგუფებიც.', 'Your courses and groups. Each course also lists the other groups your lecturer teaches.')}</p></div>${wkBox}</header>
    ${list.length ? `<div class="card weekwrap"><div class="weekgrid sched" style="--days:${days.length}">${week}</div></div>
    <h2 class="sec-h">${L('ჯგუფები', 'Groups')}</h2>
    <div class="ggrid">${list.map(c => groupsCard(c, now, due)).join('')}</div>`
    : `<div class="card"><p class="empty" style="border:0">${L('ცხრილი განახლების შემდეგ გამოჩნდება.', 'Your schedule shows up after a refresh.')}</p></div>`}`;
}

// ---------- შეტყობინებები ----------
function viewMessages(id, now) {
  const list = messages();
  const head = `<header class="head"><div><h1>${L('შეტყობინებები', 'Messages')}</h1><p class="sub">${L('ლექტორების წერილები Classroom-იდან.', 'Letters from your lecturers in Classroom.')}</p></div></header>`;
  if (!list.length) return head + `<div class="card"><p class="empty" style="border:0">${L('შეტყობინებები განახლების შემდეგ გამოჩნდება.', 'Messages will show up after a refresh.')}</p></div>`;
  const sel = id ? list.find(m => m.id === id) : null;
  const rows = list.map(m => {
    const c = courseById(m.courseId);
    return `<li><a href="#/messages/${esc(m.id)}" aria-current="${!!sel && sel.id === m.id}">
      <span class="who">${senderHtml(m.sender)}<span>${esc(fmtSent(m.sent).split(',')[0])}</span></span>
      <span class="sub">${esc(tt(m.subject))}</span>${c ? `<span class="c">${esc(cn(c))}</span>` : ''}
      </a></li>`;
  }).join('');
  let reader = `<p class="muted">${L('აირჩიე შეტყობინება.', 'Pick a message.')}</p>`;
  if (sel) {
    const c = courseById(sel.courseId);
    reader = `<a class="back" href="#/messages"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>${L('ყველა შეტყობინება', 'All messages')}</a>
      <h2>${esc(tt(sel.subject))}</h2>
      <p class="from">${senderHtml(sel.sender)}${c ? `, <a href="#/course/${esc(c.id)}">${esc(cn(c))}</a>` : ''}, ${esc(fmtSent(sel.sent))}</p>
      ${sel.body && !/Toggle navigation|© Classroom/.test(sel.body) ? `<div class="body">${linkify(sel.body)}</div>`
        : `<p class="muted">${L('ტექსტი ჯერ არ ჩაიტვირთა. ცოტა ხანში თავისით გამოჩნდება, ან გახსენი Classroom-ში.', 'The text hasn\'t loaded yet. It will show up by itself soon, or open it in Classroom.')}</p>`}
      <p class="acts"><a href="${esc(safeUrl(sel.url))}" target="_blank" rel="noopener">${L('უპასუხე Classroom-ში', 'Reply in Classroom')}</a></p>`;
  }
  return `${head}<div class="mail${sel ? ' reading' : ''}"><ul class="card mlist">${rows}</ul><section class="card reader">${reader}</section></div>`;
}

// ---------- classes and chats (src/klass.js), and the Klasrumi sign-in they need ----------
const BD = self.BTUBoard;
const nb = { me: undefined, synced: '', busy: false, err: '', autoTries: 0 }; // me: undefined = not looked yet, null = signed out
const myLecturer = c => c.lecturer || ((c.classes || []).find(k => k.lecturer) || {}).lecturer || null;
const boardCourses = () => courses().filter(myLecturer);
const NB_ERR = {
  'not-your-course': ['ეს საგანი შენს საგნებში არ არის.', 'This isn’t one of your courses.'],
  'slow-down': ['ძალიან ბევრი მოთხოვნა მოკლე დროში. ერთ წუთში სცადე ისევ.', 'Too many requests in a short time. Try again in a minute.'],
  'busy': ['Google ახლა არ პასუხობს. ცოტა ხანში სცადე.', 'Google isn’t answering right now. Try again shortly.'],
  'server': ['სერვერი ახლა გადატვირთულია. ცოტა ხანში სცადე.', 'The server is busy right now. Try again shortly.'],
  'not-btu': ['შესვლა მხოლოდ BTU-ს ელფოსტით შეიძლება (@btu.edu.ge).', 'Sign in with your BTU account (@btu.edu.ge).'],
  'banned': ['შენი ანგარიში დაბლოკილია.', 'Your account is blocked.'],
};
const nbErr = e => { if (e && e.message === 'other-account' && e.owner) return L(`Classroom-ში შესული ხარ როგორც ${e.owner}. კლასრუმშიც ამ ანგარიშით შედი.`, `You are signed in to Classroom as ${e.owner}. Sign in to Klasrumi with the same account.`); const m = NB_ERR[e && e.message]; return m ? L(m[0], m[1]) : e && e.message === 'Failed to fetch' ? L('სერვერს ვერ დავუკავშირდი. შეამოწმე ინტერნეტი და სცადე ისევ.', 'Couldn’t reach the server. Check your internet and try again.') : L('რაღაც ვერ მოხერხდა. სცადე ისევ.', 'Something went wrong. Try again.'); };


// Signed in, and the server knows my courses: they decide which classes and chats are mine.
async function klassEnsure() {
  if (nb.busy) return;
  nb.busy = true; KlMotion.bar('sign-in', true);
  try {
    // No saved session: try Google quietly first (the student is already signed in to Google for Classroom).
    if (!nb.me) nb.me = await BD.load() || (nb.autoTries++ < 2 ? await BD.autoSignIn() : null);
    if (nb.me) await syncCourses();
    nb.err = '';
  } catch (e) {
    if (e.status === 401) Object.assign(nb, { me: nb.autoTries < 2 ? undefined : null, synced: '' }); else nb.err = nbErr(e);
  }
  nb.busy = false; KlMotion.bar('sign-in', false); nb.ready = !nb.err && !!nb.me;
  render();
}
const klassCtx = () => ({ who: nb.me.token, sem: String(data.semester), call: BD.call, L, en: EN, esc, errText: nbErr, toast, copy: copyText, idToken: BD.idToken,
  course: (id, name) => { const c = courses().find(x => String(x.id) === String(id)); return c ? cn(c) : name || id; }, person: pn, onUnread: chatBadge,
  signedOut: () => { KLClass.close(); Object.assign(nb, { me: undefined, ready: false, synced: '' }); render(); } });
// Draws the page itself when it can; else says what is missing.
function viewKlass() {
  const box = inner => `<header class="head"><h1>${L('ჩატი', 'Chat')}</h1></header><div class="nb-box">${inner}</div>`;
  if (!BD || !BD.live()) return box(`<p class="hint">${L('ეს გვერდი ჯერ არ მუშაობს.', 'This page isn’t working yet.')}</p>`);
  if (!data || !boardCourses().length) return box(`<p class="hint">${L('გამოჩნდება, როცა შენი საგნები Classroom-დან წამოვა.', 'Shows up once your courses arrive from Classroom.')}</p>`);
  if (nb.ready && nb.me) return null;
  if (nb.err || nb.me === null) return box(`${nb.err ? `<p class="gm-note bad" role="alert">${esc(nb.err)}</p>` : ''}<p class="nb-why">${L('შედი შენი BTU-ს ანგარიშით (@btu.edu.ge). ჩატში ჯგუფელები შენს სახელსა და BTU-ს მეილს ხედავენ.', 'Sign in with your BTU account (@btu.edu.ge). In chats your classmates see your name and BTU e-mail.')}</p>
    <button class="btn-main" type="button" id="${nb.me ? 'nbAgain' : 'nbSignIn'}">${nb.me ? L('ხელახლა ცდა', 'Try again') : L('Google-ით შესვლა', 'Sign in with Google')}</button>`);
  klassEnsure();
  return box(`<p class="hint" role="status">${L('იტვირთება…', 'Loading…')}</p>`);
}
document.addEventListener('click', async e => {
  const t = e.target.closest('#nbSignIn,#nbAgain'); if (!t) return;
  t.disabled = true;
  if (t.id === 'nbSignIn') try { nb.me = await BD.signIn(true); nb.err = ''; } catch (er) { nb.err = /cancel|closed|did not approve|no-permission/i.test(er.message) ? '' : nbErr(er); return render(); }
  nb.err = ''; klassEnsure();
});
// Unread chat messages, next to "Chat" in the menu: asked when the page opens and when I come back to it, at most every 5 minutes.
let badgeAt = 0;
function chatBadge(n) { badgeAt = Date.now(); const b = $('chatN'); if (b) { b.hidden = !n; b.textContent = n > 20 ? '20+' : n; } }
async function askBadge() {
  if (Date.now() - badgeAt < 5 * 60 * 1000 || !data || !nb.synced || route().tab === 'chat') return;
  badgeAt = Date.now();
  try { chatBadge((await BD.call('GET', '/chat?sem=' + encodeURIComponent(data.semester))).chats.reduce((s, x) => s + x.unread, 0)); } catch { /* offline: next time */ }
}

// My courses and lecturer in each, sent once per page (and again only if they change): they decide which
// classes and chats are mine and which lecturers' posted deadlines reach me.
async function syncCourses() {
  if (hasChrome && !self.KLASRUMI_WEB && !data.owner) return; // not sure whose courses these are
  const cs = boardCourses();
  // With my group and the lecturer's work e-mail, so the website's course cards look like these.
  const one = c => { const l = myLecturer(c), t = teamOf(c).find(x => x.name === l); return { id: String(c.id), lecturer: l, name: c.name, group: ((t && t.group) || '').replace(/^(ჯგუფი|Group)\s*/, ''), email: emailOf(l) }; };
  const list = cs.map(one);
  const key = data.semester + ':' + list.map(c => [c.id, c.lecturer, c.name, c.group, c.email].join('=')).join(',');
  if (nb.synced === key) return;
  await BD.setCourses(data.semester, list.map(c => ({ ...c, group: c.group || undefined, email: c.email || undefined })));
  nb.synced = key;
}
// Deadlines my lecturers posted on Klasrumi's lecturer page: on open, then every minute while this page is visible.
let lectBusy = false, lectKnown = false; // known: asked at least once, so "none" is an answer too (the reminders wait for it)
async function lectRefresh() {
  if (lectBusy || !BD || !BD.live() || !data || !data.semester || document.hidden || !(await BD.load())) return;
  lectBusy = true;
  try {
    await syncCourses();
    const r = await BD.deadlines(data.semester);
    if (r.notify && !ntBusy ) { want = { ...want, ...r.notify }; if (!WEB) await store.set({ btuNotify: want }); paintNoti(); }
    if (!lectKnown || JSON.stringify(r.deadlines) !== JSON.stringify(lect)) {
      lectKnown = true; lect = r.deadlines; await store.set({ btuLect: lect }); render(true); }
    askBadge();
  } catch { /* offline or signed out: keep what we have */ }
  lectBusy = false;
}
setInterval(lectRefresh, 60 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) lectRefresh(); });

// ---------- render ----------
function route() {
  const [, tab = 'home', arg] = (location.hash || '#/home').split('/');
  return { tab: tab === 'calendar' ? 'schedule' : tab === 'courses' ? 'home' : tab, arg };
}

// background = a timer or storage refresh; those must not interrupt typing in the search box.
// ---------- skeletons ----------
// Grey shapes in the real layout while the first data loads, so the page doesn't jump when it arrives.
const sk = (w, h, extra = '') => `<span class="sk" style="width:${w};height:${h}px${extra ? ';' + extra : ''}"></span>`;
const skLines = (n, h = 12) => Array.from({ length: n }, (_, i) => sk(i === n - 1 ? '55%' : '100%', h)).join('');
function skeleton(tab) {
  const label = `<p class="sr" role="status">${L('იტვირთება…', 'Loading…')}</p>`;
  const head = (w = '220px') => `<header class="head"><div class="sk-col">${sk(w, 34)}${sk('360px', 13, 'max-width:80vw')}</div></header>`;
  if (tab === 'course') return `${label}<div class="sk-col" style="gap:14px;margin-bottom:24px">${sk('90px', 12)}${sk('320px', 34, 'max-width:80vw')}${sk('240px', 13)}</div>
    <div class="cols"><div class="sk-main"><section class="card pad sk-col">${sk('140px', 20)}${skLines(2, 14)}</section>
      <section class="card pad sk-col">${sk('120px', 20)}${Array.from({ length: 6 }, () => `<div class="sk-row">${sk('45%', 13)}${sk('30%', 6, 'border-radius:3px')}${sk('40px', 13)}</div>`).join('')}</section></div>
      <div class="col-side"><section class="card pad sk-col">${sk('110px', 20)}${skLines(4)}</section><section class="card pad sk-col">${sk('130px', 20)}${skLines(3)}</section></div></div>`;
  if (tab === 'schedule') return `${label}${head()}<div class="card weekwrap"><div class="weekgrid sched" style="--days:6">${Array.from({ length: 6 }, (_, d) =>
      `<div class="wday"><div class="wday-h">${sk('70%', 14)}</div>${Array.from({ length: d % 3 === 2 ? 0 : 2 - (d % 2) }, () => `<div class="sk-ev sk-col">${sk('70%', 12)}${sk('90%', 12)}${sk('40%', 10)}</div>`).join('')}</div>`).join('')}</div></div>
    <div class="ggrid" style="margin-top:28px">${[0, 1].map(() => `<section class="card pad sk-col">${sk('50%', 18)}${sk('30%', 11)}${skLines(4, 14)}</section>`).join('')}</div>`;
  if (tab === 'messages') return `${label}${head('260px')}<div class="mail"><div class="card mlist sk-list">${Array.from({ length: 6 }, () => `<div class="sk-msg sk-col">${sk('40%', 11)}${sk('85%', 15)}${sk('55%', 11)}</div>`).join('')}</div>
    <section class="card reader sk-col">${sk('70%', 24)}${sk('45%', 12)}${skLines(4, 14)}</section></div>`;
  return `${label}<div class="home"><div class="top"><div class="next"><div class="sk-col">${sk('300px', 28)}${sk('200px', 13)}</div>${sk('120px', 28)}</div>
    <div class="days">${Array.from({ length: 14 }, () => `<div class="dy">${sk('28px', 34)}</div>`).join('')}</div></div>
    <div class="sheet">${Array.from({ length: 5 }, () => `<section class="sh-c"><div class="sh-h sk-col">${sk('75%', 17)}${sk('45%', 11)}</div><div class="sh-rows">${[0, 1].map(() => `<div class="row"><div class="row-b">${sk('55%', 16)}</div>${sk('90px', 30)}</div>`).join('')}</div></section>`).join('')}</div></div>`;
}

// The place of each page in the menu; a page opened from another comes after it. The movement between them follows it.
const PAGES = ['home', 'course', 'messages', 'schedule', 'gpa', 'chat'];
function render(background) {
  const { tab, arg } = route(), inside = arg && !(tab === 'chat' && innerWidth > 860); // on a wide window the chat list stays in place
  KlMotion.update($('view'), { page: tab + '/' + (inside ? arg : ''), rank: PAGES.indexOf(tab) * 2 + (inside ? 1 : 0), sub: ['all', 'done', 'exam'].indexOf(filter) }, () => draw(background));
}
function draw(background) {
  const now = new Date();
  paintSync();

  const b = $('banner');
  if (syncError === 'not-signed-in') { b.innerHTML = `${L('Classroom-ში შესული არ ხარ, ამიტომ ახალი ვერაფერი მოდის.', 'You are not signed in to Classroom, so nothing new can arrive.')} <button type="button" id="signInBtn"${signingIn ? ' disabled' : ''}>${signingIn ? L('იხსნება…', 'Opening…') : L('Classroom-ში შესვლა', 'Sign in to Classroom')}</button>`; b.hidden = false; }
  else if (syncError) { b.textContent = L('Classroom-დან წამოღება ვერ მოხერხდა. მალე თავისით ვცდი ისევ.', 'Couldn’t read Classroom. It will try again by itself soon.'); b.hidden = false; }
  else b.hidden = true;
  // Nothing ever loaded: maybe a lecturer, whose Classroom has no student courses. Their page is on the website.
  if (syncError && !data && hasChrome) b.insertAdjacentHTML('beforeend', ' ' + L('ლექტორი ხარ? <a href="https://klasrumi.pages.dev/lecturer.html" target="_blank" rel="noopener">გახსენი ლექტორის გვერდი</a>.', 'Are you a lecturer? <a href="https://klasrumi.pages.dev/lecturer.html" target="_blank" rel="noopener">Open the lecturer page</a>.'));

  const { tab, arg } = route();
  if (tab === 'class' || tab === 'work') return location.replace('#/home'); // the class pages are gone (2026-12-30); old links lead to the main page
  const navTab = tab === 'course' || tab === 'messages' ? 'home' : tab;
  document.querySelectorAll('.links a').forEach(a => a.setAttribute('aria-current', a.dataset.tab === navTab ? 'page' : 'false'));
  // On a phone the menu is one row that scrolls sideways: keep the current page's tab in view.
  const cur = document.querySelector('.links a[aria-current=page]'), row = cur && cur.parentElement;
  if (row && row.scrollWidth > row.clientWidth) row.scrollLeft = Math.max(0, cur.offsetLeft - row.offsetLeft - 16);
  if (background && document.activeElement && document.activeElement.id === 'q') return;
  if (background && tab === 'gpa' && document.activeElement && document.activeElement.closest('.gpa')) return; // someone is typing there
  $('view').classList.toggle('wide', tab === 'home');
  $('view').classList.toggle('full', tab === 'schedule'); // the schedule and its groups use the whole width
  // No data yet and it's on its way (stored data still loading, or the first refresh running): skeleton.
  const waiting = !data && !user.manual.length && (!loaded || syncing);
  $('view').setAttribute('aria-busy', String(waiting)); KlMotion.bar('page', waiting);
  if (waiting) { $('view').innerHTML = skeleton(tab); shown = ''; paintChrome(); return; }
  const klass = KLClass.has(tab), page = klass ? viewKlass() : '';
  if (klass && page === null) KLClass.open($('view'), klassCtx()); else KLClass.close();
  const html = klass ? page : tab === 'course' ? viewCourse(arg, now)
    : tab === 'schedule' ? viewSchedule(now) : tab === 'gpa' ? viewGpa() : tab === 'messages' ? viewMessages(arg, now) : viewHome(now);
  // By itself, with nothing changed: leave the page alone (selected text, focus and scrolling stay).
  if (html === null) shown = '';
  else if (!background || html !== shown) { $('view').innerHTML = html; shown = html; }
  const T = (EN() ? { course: 'Course', schedule: 'Schedule', gpa: 'GPA', messages: 'Messages', chat: 'Chat' } : { course: 'კურსი', schedule: 'ცხრილი', gpa: 'GPA', messages: 'შეტყობინებები', chat: 'ჩატი' })[tab];
  const APP = L('კლასრუმი', 'Klasrumi');
  document.title = T ? `${T} — ${APP}` : APP;
  paintChrome();
}
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
// The logo leads to the main page; already there: back to its start (everything shown, top of the page).
document.querySelector('.logo').addEventListener('click', () => { if (route().tab !== 'home') return; filter = 'all'; render(); window.scrollTo(0, 0); });

// ---------- sidebar: language and theme ----------
// Static sidebar text: Georgian is in the HTML, English in data-en.
function paintChrome() {
  const root = document.documentElement;
  root.lang = EN() ? 'en' : 'ka';
  document.querySelectorAll('[data-en]').forEach(el => {
    if (el.dataset.ka == null) el.dataset.ka = el.textContent;
    el.textContent = EN() ? el.dataset.en : el.dataset.ka;
  });
  document.querySelectorAll('[data-en-label]').forEach(el => {
    if (el.dataset.kaLabel == null) el.dataset.kaLabel = el.getAttribute('aria-label');
    el.setAttribute('aria-label', EN() ? el.dataset.enLabel : el.dataset.kaLabel);
  });
  $('langBtn').setAttribute('aria-checked', String(EN()));
  if (typeof paintNoti === 'function' && $('notiState')) paintNoti();
}
function savePrefs() {
  localStorage.setItem('btuPrefs', JSON.stringify(prefs));
  if (hasChrome) store.set({ btuPrefs: prefs });
}
$('themeBtn').addEventListener('click', () => KlTheme.open(EN(), prefs.theme, t => { prefs.theme = t; savePrefs(); }));
$('langBtn').addEventListener('click', () => {
  prefs.lang = EN() ? 'ka' : 'en';
  savePrefs(); render();
});

// ---------- copy + short note at the bottom ----------
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* older way below */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  ta.remove();
  return ok;
}
let toastTimer;
// One or two words in the middle of the screen: that it worked. undo: a function; adds an "undo" button and waits longer.
function toast(text, undo) {
  let t = $('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  // On top of everything, an open window too; a browser without popovers shows it all the same.
  if (t.showPopover) { t.popover = 'manual'; if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); }
  t.textContent = text; t.classList.add('show'); t.classList.toggle('act', !!undo);
  if (undo) { const b = document.createElement('button'); b.type = 'button'; b.textContent = L('გაუქმება', 'Undo'); b.onclick = () => { t.classList.remove('show'); undo(); }; t.append(b); }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), undo ? 4000 : 1600);
}


// ---------- events ----------
// A window closing under a double click: its second click must not land on a tab behind it.
let closedAt = -1e4;
const dlgOpen = () => !!document.querySelector('dialog[open]');
document.addEventListener('close', () => { closedAt = performance.now(); }, true);
// The click that closes it counts too: "close" itself may be told only after the second click.
document.addEventListener('click', () => { if (dlgOpen()) closedAt = performance.now(); }, true);
document.addEventListener('click', e => {
  if (e.isTrusted && !dlgOpen() && performance.now() - closedAt < 400) return; // (the browser counts it as a new, single click)
  // Lecturer's name → their e-mail goes to the clipboard, and a note says so.
  const m = e.target.closest('.tm-mail');
  if (m) { copyText(m.dataset.copy).then(ok => { if (ok) KlMotion.tick(m); toast(ok ? L('დაკოპირდა', 'Copied') : L('ვერ დაკოპირდა', 'Could not copy')); }); return; }
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.f) { filter = t.dataset.f; render(); }
  if (t.dataset.add != null) openAdd(t.dataset.add);
  if (t.dataset.sd) openAdd(t.dataset.sd, undatedOf(t.dataset.sd).find(x => x.name === t.dataset.sdn));
  if (t.dataset.del) delManual(t.dataset.del);
  if (t.dataset.sent) { user.sent = { ...(user.sent || {}), [t.dataset.sent]: Date.now() }; saveUser(); render(); const id = t.dataset.sent; toast(L('მონიშნულია', 'Marked'), () => unsend(id)); }
  if (t.dataset.unsent) { unsend(t.dataset.unsent); toast(L('გაუქმდა', 'Undone')); }
});
function unsend(id) { const o = { ...(user.sent || {}) }; delete o[id]; user.sent = o; saveUser(); render(); }

// ---------- add a quiz or homework by hand ----------
// For what a lecturer only said in class: it isn't on Classroom, so it can't be found there.
// Kept in btuUser.manual; it shows up in the lists and gets the same 24 h / 3 h reminders (and Gmail).
// The next class of the chosen course: the usual day and time of an announced quiz.
function nextClassAt(c, now = new Date()) {
  for (let off = 1; off <= 7; off++) {
    const wd = (now.getDay() + off) % 7;
    const k = mergedClasses(wd, c.id)[0];
    if (k) { const d = new Date(now); d.setDate(d.getDate() + off); return { date: iso(d), time: k.start }; }
  }
  return null;
}
const addDlg = document.createElement('dialog');
addDlg.className = 'dlg'; addDlg.id = 'addDlg'; addDlg.setAttribute('aria-labelledby', 'addTitle');
document.body.appendChild(addDlg);
// Pick the course, then which of its grade items (from შეფასებები: "დავალება 05", "ქუიზი 03"), then its date.
// Linked to that grade item, it finishes once the grade appears. "Other" is for what isn't on the tab.
const OTHER = '__other';
function openAdd(courseId, comp) {
  const cs = courses();
  const opt = (v, l, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(l)}</option>`;
  // No midterm/final here: Classroom always lists those on its exam schedule.
  const T = [['quiz', L('ქვიზი', 'Quiz')], ['homework', L('დავალება', 'Homework')]];
  addDlg.innerHTML = `<form method="dialog" class="dlg-x"><button class="x" aria-label="${L('დახურვა', 'Close')}">×</button></form>
    <h2 id="addTitle">${L('რა გაქვს და როდის?', 'What’s coming, and when?')}</h2>
    <p>${L('აირჩიე საგანი და რომელი ქვიზი ან დავალებაა (შეფასებების ტაბიდან). გამოჩნდება შენს სიაში, შეგახსენებ 24 და 3 საათით ადრე, და დასრულდება, როცა ქულა დაიწერება.', 'Pick the course and which quiz or homework it is (from the grades tab). It shows in your list, you get reminders 24 h and 3 h before, and it finishes once the grade appears.')}</p>
    <form class="addf" id="addForm">
      <label>${L('საგანი', 'Course')}<select id="adCourse" required>${cs.map(c => opt(c.id, cn(c), c.id === courseId)).join('')}${opt('', L('სხვა', 'Other'), !cs.length)}</select></label>
      <label>${L('რომელი', 'Which one')}<select id="adItem"></select></label>
      <div class="addf-2" id="adOther" hidden><label>${L('რა არის', 'What')}<select id="adType">${T.map(([v, l]) => opt(v, l, v === 'quiz')).join('')}</select></label>
        <label>${L('სახელი', 'Name')}<input id="adTitle" type="text" maxlength="80" placeholder="${L('მაგ. ქვიზი 3', 'e.g. Quiz 3')}"></label></div>
      <div class="addf-2"><label>${L('თარიღი', 'Date')}<input id="adDate" type="date" required></label>
        <label>${L('დრო', 'Time')}<input id="adTime" type="time" required></label></div>
      <p class="gm-note bad" id="adErr" role="alert" hidden></p>
      <div class="addf-b"><button class="btn-line" type="button" value="cancel" id="adCancel">${L('გაუქმება', 'Cancel')}</button><button class="btn-main" type="submit">${L('დამატება', 'Add')}</button></div>
    </form>`;
  // The whole grades tab of the course (no exams): only what has no score and no date yet can be picked;
  // the rest is there, greyed out, with why (its score, missed, or the date it already has).
  const rows = () => gradeRowsOf($('adCourse').value);
  const pickable = x => x.task && x.state === 'open';
  const picked = () => rows().find(x => pickable(x) && x.name === $('adItem').value) || null;
  const why = x => x.state === 'graded' ? `${x.score}${x.max != null ? ' / ' + x.max : ''}`
    : x.state === 'skipped' ? L('გამოტოვებული', 'missed')
    : x.state === 'dated' ? `${wd3(x.due.getDay())}, ${x.due.getDate()} ${monS(x.due.getMonth())}` : '';
  const typeNow = () => (picked() || { type: $('adType').value }).type;
  const fillTime = () => { // a quiz is written in class: my next class; homework: 23:59 that day
    const c = courseById($('adCourse').value), n = c && nextClassAt(c);
    $('adDate').value = n ? n.date : iso(new Date(Date.now() + DAY));
    $('adTime').value = typeNow() === 'homework' ? '23:59' : n ? n.time : '10:00';
  };
  const fillItems = want => {
    const list = rows(), first = list.find(pickable);
    const sel = (want && list.find(x => pickable(x) && x.name === want)) || first;
    $('adItem').innerHTML = list.map(x => pickable(x) ? opt(x.name, compName(x), x === sel)
      : `<option value="" disabled>${esc(compName(x))}${why(x) ? ' · ' + esc(why(x)) : ''}</option>`).join('')
      + opt(OTHER, L('სხვა (ჩაწერე თავად)', 'Something else (type it)'), !sel);
    $('adOther').hidden = $('adItem').value !== OTHER;
    fillTime();
  };
  fillItems(comp && comp.name);
  $('adCourse').addEventListener('change', () => fillItems());
  $('adItem').addEventListener('change', () => { $('adOther').hidden = $('adItem').value !== OTHER; fillTime(); });
  $('adType').addEventListener('change', fillTime);
  $('adCancel').addEventListener('click', () => addDlg.close());
  $('addForm').addEventListener('submit', e => {
    e.preventDefault();
    const [y, mo, d] = $('adDate').value.split('-').map(Number), [h, mi] = $('adTime').value.split(':').map(Number);
    if (!y || new Date(y, mo - 1, d, h, mi) < new Date()) { const er = $('adErr'); er.hidden = false; er.textContent = L('ეს დრო უკვე გავიდა. აირჩიე მომავალი თარიღი.', 'That time has passed. Pick a future date.'); return; }
    const c = courseById($('adCourse').value), x = picked();
    const type = x ? x.type : $('adType').value;
    const title = x ? x.name : $('adTitle').value.trim() || M.TYPE_LABEL[type];
    user.manual.push({ id: 'manual:' + Date.now(), courseId: c ? c.id : '', courseName: c ? c.name : L('სხვა', 'Other'), type, title, ...(x ? { comp: x.name, number: x.number } : {}), date: $('adDate').value, time: $('adTime').value, added: Date.now() });
    saveUser(); addDlg.close(); render();
    toast(L('დაემატა', 'Added'));
  });
  addDlg.addEventListener('click', e => { if (e.target === addDlg) addDlg.close(); });
  addDlg.showModal();
  (comp ? $('adDate') : courseId ? $('adItem') : $('adCourse')).focus();
}
function delManual(id) {
  const at = user.manual.findIndex(m => m.id === id), it = user.manual[at];
  if (!it) return;
  user.manual = user.manual.filter(m => m.id !== id);
  saveUser(); render();
  // No question first: "undo" puts it back where it was.
  toast(L('წაიშალა', 'Deleted'), () => { if (user.manual.some(m => m.id === id)) return; const l = [...user.manual]; l.splice(at, 0, it); user.manual = l; saveUser(); render(); });
}
document.addEventListener('input', e => {
  if (e.target.id !== 'q') return;
  query = e.target.value;
  $('dlist').innerHTML = listHtml(listItems(new Date()), new Date());
});

// ---------- sync ----------
// There is no refresh button: the page keeps itself fresh. pressed: the user pressed "Sign in to Classroom" in the
// warning. Only then may a refresh open Google's sign-in; an automatic one just shows the warning.
// The refresh itself runs in the background (src/background.js → syncNow), so leaving this page, opening
// Classroom or closing the tab mid-refresh doesn't break it. This page only asks for it and shows its
// progress from btuSyncState, also after a reload. A state with no sign of life for 90 s counts as over.
const STATE_STALE_MS = 90 * 1000;
let syncStep = '', shown = '', signingIn = false, lastTry = 0;
function applySyncState(st) {
  const live = !!(st && st.running && Date.now() - st.at < STATE_STALE_MS);
  const was = syncing;
  syncing = live; syncStep = live ? String(st.step || '') : '';
  if (was !== syncing && !data) render(true); else paintSync();
}
// Under the menu: a refresh shows only the first time, before there is anything to see. Later ones are silent.
function paintSync() {
  const s = syncStep === 'შესვლა' ? L('შესვლა', 'Signing in') : EN() ? syncStep.replace('შეტყობინებები', 'Messages').replace('კურსები', 'Courses') : syncStep;
  $('syncLine').textContent = !data && syncing ? L('Classroom-დან მოდის…', 'Reading Classroom…') + (s ? ' ' + s : '') : '';
}
async function sync(pressed = false) {
  if (!hasChrome) return;
  if (syncing && !pressed) return;
  lastTry = Date.now(); syncing = true; signingIn = pressed;
  if (pressed || !data) render(true);
  let r = null;
  try { r = await chrome.runtime.sendMessage({ type: 'sync-now', pressed }); } catch (e) { r = null; }
  // The stored state has the final word; this is only for when the background couldn't be reached.
  signingIn = false;
  if (!r) syncing = false;
  if (!r || pressed) render(true);
}
document.addEventListener('click', e => { if (e.target.id === 'signInBtn') sync(true); });
// On screen: at once when I come back to the page, then every 2 minutes. On the website "syncedAt" is when my
// computer last read Classroom, so there only the time of the last ask counts.
function autoSync() {
  if (!hasChrome || !loaded || syncing || document.hidden || Date.now() - lastTry < SYNC_EVERY_MS) return;
  if (WEB || !data || Date.now() - new Date(data.syncedAt) >= SYNC_EVERY_MS) sync();
}
setInterval(autoSync, 20 * 1000);
document.addEventListener('visibilitychange', autoSync);
addEventListener('online', () => { lastTry = 0; autoSync(); });
// A refresh can't look stuck: once a minute, an old "refreshing" state with no progress is dropped.
setInterval(async () => { if (syncing && hasChrome) applySyncState((await store.get('btuSyncState')).btuSyncState); }, 30000);
// ---------- Notifications (the bell in the menu) ----------
//   browser: this browser shows them itself (src/background.js); no account needed.
//   phone:   sent by the server to klasrumi.pages.dev on my phone (site/push.js). Needs the Klasrumi sign-in here (the
//            Students Notes one; the background uploads a copy after each refresh, btuCloud), and one press on the phone.
//   remind:  24 and 3 hours before each deadline, in both.
//   gmail:   an e-mail from my own Gmail to myself (Google's window: send mail + e-mail address only).
// All on from the start (btuNotify keeps what was changed). Signed in, the first three are the account's (server): changed here, on the
// website or on the phone, they change everywhere.
const G = self.KlasrumiGmail;
const SITE = 'https://klasrumi.pages.dev';
let gm = {}, ph = { me: null, cloud: null }, want = M.notifyWants(), ntBusy = '', ntNote = '';
const ntDlg = $('notiDlg');
// Preview only (plain page): ?gmail=on / ?gmail=reauth shows those states with made-up values.
const GM_DEMO = !hasChrome && (location.search.match(/[?&]gmail=(on|reauth)\b/) || [])[1];
const gmOk = () => !!(G && G.configured()) || !!GM_DEMO;
async function ntLoad() {
  if (BD) ph.me = await BD.load();
  if (hasChrome) {
    const s = await store.get(['btuGmail', 'btuCloud', 'btuNotify']);
    gm = s.btuGmail || {}; ph.cloud = s.btuCloud || null; want = M.notifyWants(s.btuNotify);
    // The account's switches, as they are now (perhaps changed on the phone).
    if (ph.me && !WEB && !ntBusy) BD.notify().then(n => { if (!ntBusy) { want = { ...want, ...n }; store.set({ btuNotify: want }); paintNoti(); } }).catch(() => { /* offline: as last known */ });
  } else if (GM_DEMO) gm = { on: true, email: 'student@gmail.com', lastSent: Date.now() - 42 * 60000, error: GM_DEMO === 'reauth' ? 'reauth' : null, pending: GM_DEMO === 'reauth' ? [{}, {}] : [] };
  paintNoti();
}
const otherAccount = () => !!(ph.cloud && ph.cloud.err === 'other-account');
const phState = () => !ph.me ? (otherAccount() ? 'bad' : 'off') : ph.cloud && ph.cloud.err ? 'bad' : 'on';
const gmState = () => !gm.on ? 'off' : gm.error === 'reauth' ? 'bad' : 'on';
// Wanted, but Google hasn't been asked yet (or its permission ran out).
const missing = () => ({ phone: want.phone && !ph.me && !!BD, gmail: want.gmail && gmOk() && gmState() !== 'on' });
function paintNoti() {
  const both = [want.phone ? phState() : 'off', gmState(), want.browser ? 'on' : 'off'], st = both.includes('bad') ? 'bad' : both.includes('on') ? 'on' : 'off';
  const s = $('notiState');
  s.textContent = { off: L('გამორთულია', 'Off'), on: L('ჩართულია', 'On'), bad: L('შეჩერდა', 'Paused') }[st];
  s.dataset.st = st; $('notiBtn').dataset.st = st;
  if (!ntDlg.open) return;
  const c = ph.cloud, m = missing(), dis = ntBusy ? 'disabled' : '';
  const phone = otherAccount() ? `<p class="gm-note bad">${L('Classroom-ში სხვა ანგარიშია შესული, ამიტომ კლასრუმიდან გამოგიყვანე, რომ მონაცემები სხვასთან არ აიტვირთოს. შედი იმავე ანგარიშით, რომლითაც Classroom-ში ხარ.', 'A different account is signed in to Classroom, so you were signed out of Klasrumi to keep data from going to someone else. Sign in with the same account you use in Classroom.')}</p>`
    : !want.phone || !ph.me ? ''
    : c && c.err === 'no-owner' ? `<p class="gm-note bad">${L('ვერ დავადგინე, რომელი ანგარიშია შესული Classroom-ში, ამიტომ არაფერი აიტვირთა. მალე თავისით ვცდი ისევ.', 'Couldn’t tell which account is signed in to Classroom, so nothing was uploaded. It will try again by itself soon.')}</p>`
    : c && c.err ? `<p class="gm-note bad">${L('ბოლო ატვირთვა ვერ მოხერხდა. მალე თავისით ვცდი ისევ.', 'The last upload failed. It will try again by itself soon.')}</p>`
    : want.phones ? `<p class="gm-note ok">${L('ტელეფონი დაკავშირებულია.', 'Your phone is connected.')}</p>`
    : `<p class="gm-note ok">${L('ტელეფონზე ერთხელ გახსენი', 'Once, on your phone, open')} <a href="${SITE}" target="_blank" rel="noopener"><b>klasrumi.pages.dev</b></a>${L(', შედი იმავე ანგარიშით და დააჭირე „ჩართვას“.', ', sign in with the same account and press “Turn on”.')}<br><span class="muted">${esc(ph.me.name || '')} · ${c && c.at ? `${L('ბოლოს აიტვირთა', 'last uploaded')} ${esc(ago(c.at))}` : L('იტვირთება…', 'uploading…')}</span></p>`;
  const mail = !gmOk() ? `<p class="gm-note">${L('Gmail ამ ვერსიაში ჯერ არ არის ხელმისაწვდომი.', 'Gmail isn’t available in this version yet.')}</p>`
    : !want.gmail || !gm.on ? ''
    : gm.error === 'reauth' ? `<p class="gm-note bad">${L('Google-ის წვდომას ვადა გაუვიდა.', 'Google access ran out.')}${(gm.pending || []).length ? ' ' + L(`${gm.pending.length} წერილი ელოდება.`, `${gm.pending.length} waiting.`) : ''}</p>`
    : `<p class="gm-note ok">${L('წერილები მიდის:', 'E-mails go to:')} <b>${esc(gm.email || '')}</b>${gm.error === 'send' ? `<br><span class="bad">${L('ბოლო წერილი ვერ გაიგზავნა, ისევ ვცდი.', 'The last e-mail failed; trying again.')}</span>` : ''}<br><button class="lnk" id="gmTest" type="button" ${dis}>${ntBusy === 'test' ? L('იგზავნება…', 'Sending…') : L('სატესტო წერილი', 'Send a test e-mail')}</button></p>`;
  const row = (id, label, on, off) => `<div class="gm-row"><span>${label}</span><button class="pref gm-sw" id="${id}" type="button" role="switch" aria-checked="${on}" ${dis || (off ? 'disabled' : '')} aria-label="${label}"><span class="sw" aria-hidden="true"><i></i><b>${L('არა', 'Off')}</b><b>${L('კი', 'On')}</b></span></button></div>`;
  ntDlg.innerHTML = `<form method="dialog" class="dlg-x"><button class="x" aria-label="${L('დახურვა', 'Close')}">×</button></form>
    <h2 id="ntTitle">${L('ნოტიფიკაციები', 'Notifications')}</h2>
    ${row('ntBrowser', L('ბრაუზერში', 'In this browser'), want.browser)}
    ${row('ntPhone', L('ტელეფონზე', 'On your phone'), want.phone, !BD)}${phone}
    ${row('ntRemind', L('შეხსენება 24 და 3 საათით ადრე', 'Reminders 24 and 3 hours before'), want.remind)}
    ${row('ntGmail', L('Gmail-ზე', 'By Gmail'), want.gmail && gmOk(), !gmOk())}${mail}
    ${ntNote ? `<p class="gm-note bad" role="alert">${esc(ntNote)}</p>` : ''}
    ${m.phone || m.gmail ? `<button class="btn-main" id="ntOn" type="button" ${dis}>${ntBusy === 'on' ? L('ველოდები Google-ს…', 'Waiting for Google…') : L('ჩართვა', 'Turn on')}</button>
    <p class="gm-note nt-why">${m.phone && m.gmail ? L('Google ორჯერ გკითხავს: ჯერ BTU-ს ანგარიშით შესვლას, მერე შენთვის წერილის გაგზავნის ნებას. შენს ფოსტას ვერ წავიკითხავ.', 'Google asks twice: first to sign in with your BTU account, then for permission to send you e-mail. Your mail can’t be read.')
      : m.phone ? L('Google BTU-ს ანგარიშით შესვლას გთხოვს.', 'Google asks you to sign in with your BTU account.')
      : L('Google წერილის გაგზავნის ნებას გკითხავს. შენს ფოსტას ვერ წავიკითხავ. აირჩიე BTU-ს ელფოსტა.', 'Google asks for permission to send e-mail. Your mail can’t be read. Pick your BTU e-mail.')}${m.phone ? ' ' + L('ტელეფონისთვის შენი საგნების, ქულებისა და შეტყობინებების ასლი კლასრუმის სერვერზე შეინახება; მხოლოდ შენ ხედავ.', 'For the phone, a copy of your courses, grades and messages is kept on Klasrumi’s server; only you can see it.') : ''}</p>` : ''}`;
}
const closedWindow = m => /cancel|closed|did not approve|access_denied/i.test(m);
async function saveWant(w) {
  want = { ...want, ...w }; if (hasChrome) await store.set({ btuNotify: want });
}
// One of the account's switches: here at once, then on the server; if that fails, back as it was.
async function saveNotify(w) {
  const was = want; await saveWant(w);
  if (!ph.me) return;
  try { await saveWant(await BD.notify(w)); } catch (e) { await saveWant(was); throw e; }
}
async function phoneOn() {
  ph.me = await BD.signIn(); nb.me = ph.me; nb.err = '';
  // Off here before signing in stays off; the rest is as the account already has it.
  await saveWant(await BD.notify({ phone: true, ...(want.browser ? {} : { browser: false }), ...(want.remind ? {} : { remind: false }) }));
  if (hasChrome) chrome.runtime.sendMessage({ type: 'cloud-now' }).catch(() => {});
}
async function gmailOn() {
  const token = await G.getToken({ interactive: true, email: ((await store.get('btuOwner')).btuOwner || {}).email });
  const email = await G.whoAmI(token);
  if (!/@btu\.edu\.ge$/i.test(email)) { await G.revoke(); throw new Error('not-btu'); }
  gm = { ...gm, on: true, email, error: null };
  await store.set({ btuGmail: gm });
  chrome.runtime.sendMessage({ type: 'gmail-flush' }).catch(() => {}); // waiting e-mails, if any
}
// One press: everything that is wanted and not connected yet. One failing doesn't stop the other.
async function turnOn() {
  const m = missing(), notes = [];
  ntBusy = 'on'; ntNote = ''; paintNoti();
  if (m.phone) try { await phoneOn(); } catch (e) { notes.push(L('ტელეფონი: ', 'Phone: ') + (closedWindow(e.message) ? L('Google-ის ფანჯარა დაიხურა. სცადე ისევ.', 'the Google window was closed. Try again.') : nbErr(e))); }
  paintNoti();
  if (m.gmail) try { await gmailOn(); } catch (e) { notes.push('Gmail: ' + (/not-btu/.test(e && e.message) ? L('აირჩიე BTU-ს ელფოსტა (@btu.edu.ge).', 'pick your BTU e-mail (@btu.edu.ge).') : closedWindow(String(e && e.message || e)) ? L('Google-ის ფანჯარა დაიხურა ან ნება არ მიეცი. სცადე ისევ, ან გამორთე.', 'the Google window was closed or permission wasn’t given. Try again, or switch it off.') : L('ვერ დავუკავშირდი Google-ს. სცადე ისევ.', 'couldn’t connect to Google. Try again.'))); }
  ntBusy = ''; ntNote = notes.join(' '); paintNoti();
}
async function gmailOff() { await G.revoke(); gm = { on: false }; await store.set({ btuGmail: gm }); }
async function gmTest() {
  ntBusy = 'test'; ntNote = ''; paintNoti();
  try {
    let token;
    try { token = await G.getToken({ email: gm.email }); } catch (e) { await gmailOn(); token = await G.getToken({ email: gm.email }); }
    await G.send(token, gm.email, [{ kind: L('სატესტო წერილი', 'Test e-mail'), title: L('ასე მოგივა ახალი დავალება', 'This is how a new assignment arrives'), course: L('კლასრუმი', 'Klasrumi'), when: L('ვადა 10.12, 23:59', 'due 10.12, 23:59'), url: '' }], EN());
    toast(L('გაიგზავნა', 'Sent'));
  } catch (e) { ntNote = L('სატესტო წერილი ვერ გაიგზავნა.', 'The test e-mail couldn’t be sent.'); }
  ntBusy = ''; paintNoti();
}
$('notiBtn').addEventListener('click', () => { ntNote = ''; ntDlg.showModal(); ntLoad(); });
ntDlg.addEventListener('click', async e => {
  if (e.target === ntDlg) { ntDlg.close(); return; } // click on the backdrop
  const t = e.target.closest('button'); if (!t || ntBusy) return;
  if (t.id === 'ntOn') return turnOn();
  if (t.id === 'gmTest') return gmTest();
  const k = { ntBrowser: 'browser', ntPhone: 'phone', ntRemind: 'remind', ntGmail: 'gmail' }[t.id];
  if (!k) return;
  const on = !want[k];
  ntNote = '';
  if (k !== 'gmail') {
    ntBusy = 'save';
    const saving = saveNotify({ [k]: on }); paintNoti();
    try { await saving; } catch (er) { ntNote = L('ვერ შეინახა. შეამოწმე ინტერნეტი და სცადე ისევ.', 'Couldn’t save. Check the internet and try again.'); }
    ntBusy = '';
  } else await saveWant({ gmail: on });
  if (k === 'gmail' && !on) {
    ntBusy = 'off'; paintNoti();
    try { if (gm.on) await gmailOff(); } catch (er) { console.warn('Klasrumi: turning off', er); }
    ntBusy = '';
  }
  paintNoti();
  const again = $(t.id); if (again) again.focus();
});
if (hasChrome) chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && (ch.btuCloud || ch.boardSession)) ntLoad();
  // Signed out by the background (another Classroom account): forget the last student's boards too.
  if (area === 'local' && ch.boardSession && !ch.boardSession.newValue) { Object.assign(nb, { me: null, ready: false, synced: '', err: '' }); if (loaded) render(true); }
});
ntLoad();


// ---------- Google Classroom (src/gclass.js; the background does the reading) ----------
const GC = self.KlasrumiGClass, gcDlg = $('gcDlg');
// Preview only (plain page): ?gc, ?gc=on, ?gc=reauth show the button and its window.
const GC_DEMO = !hasChrome && (location.search.match(/[?&]gc(?:=(on|reauth))?(?:&|$)/) || null);
let gc = {}, gcBusy = '', gcNote = '', gcOld = false;
let gcFirst = false, gcAsked = false; // first: opened by itself and stays until Google Classroom is connected
async function gcLoad() {
  if (GC_DEMO) gc = GC_DEMO[1] ? { on: true, email: 'student@btu.edu.ge', error: GC_DEMO[1] === 'reauth' ? 'reauth' : null } : {};
  else if (GC && GC.available()) gc = (await store.get('btuGClass')).btuGClass || {};
  else return;
  if (gcFirst && gc.on && !gcBusy) { gcFirst = false; gcDlg.close(); } // connected in another tab
  $('gcBtn').hidden = false; paintGc();
}
function paintGc() {
  const st = !gc.on ? 'off' : gc.error ? 'bad' : 'on', dis = gcBusy ? 'disabled' : '';
  $('gcState').textContent = { off: L('დაუკავშირებელი', 'Not connected'), on: L('დაკავშირებულია', 'Connected'), bad: L('შეჩერდა', 'Paused') }[st];
  $('gcState').dataset.st = $('gcBtn').dataset.st = st;
  if (!gcDlg.open) return;
  gcDlg.innerHTML = `${gcFirst ? '' : `<form method="dialog" class="dlg-x"><button class="x" aria-label="${L('დახურვა', 'Close')}">×</button></form>`}
    <h2 id="gcTitle">${gcFirst && st === 'off' ? L('დააკავშირე Google Classroom', 'Connect Google Classroom') : 'Google Classroom'}</h2>
    ${st === 'on' ? `<p class="gm-note ok">${L('დაკავშირებულია:', 'Connected:')} <b>${esc(gc.email || '')}</b></p><p class="gm-note">${L('ვადები მთავარ გვერდზე თავისით ჩნდება.', 'Due dates show up on the home page by themselves.')}</p>${gcCourses()}`
      : `<p class="gm-note">${st === 'bad' ? L('Google-მა კავშირი შეწყვიტა. დააკავშირე თავიდან.', 'Google ended the connection. Connect again.') : gcFirst ? L('ზოგი ლექტორი დავალებებს მხოლოდ იქ დებს. გასაგრძელებლად დააკავშირე შენი BTU-ს ელფოსტით.', 'Some lecturers post only there. Connect it with your BTU e-mail to continue.') : L('ლექტორი დავალებებს Google Classroom-ში დებს? მათი ვადები აქაც გამოჩნდება.', 'Does a lecturer post on Google Classroom? Those due dates will show up here too.')}</p>
        <p class="gm-note">${L('ვკითხულობ მხოლოდ შენს კურსებს, დავალებებს და განცხადებებს. ვერაფერს შევცვლი. თუ კლასრუმში შესული ხარ, ვადები შენს ანგარიშშიც შეინახება, რომ ტელეფონზეც ნახო.', 'Only your courses, assignments and announcements are read. Nothing can be changed. If you are signed in to Klasrumi, the due dates are saved in your account too, so you see them on your phone.')}</p>`}
    ${gcNote ? `<p class="gm-note bad" role="alert">${esc(gcNote)}</p>` : ''}
    ${gcOld ? `<button class="btn-main" id="gcReload" type="button">${L('განახლება', 'Update')}</button>` : st === 'on' ? '' : `<button class="btn-main" id="gcOn" type="button" ${dis}>${gcBusy === 'on' ? L('ველოდები Google-ს…', 'Waiting for Google…') : L('დაკავშირება', 'Connect')}</button>`}
    ${gc.on && !gcFirst ? `<button class="lnk" id="gcOff" type="button" ${dis}>${L('გათიშვა', 'Disconnect')}</button>` : ''}`;
}
// Which of my courses each Google course goes to: found by its name (model.js, googleCourse), and changed here if that's wrong.
function gcCourses() {
  const list = [...new Map(M.googleItems(data, user).map(i => [i.gc, i])).values()];
  return list.map(i => `<label class="gc-c"><span>${esc(i.gcName)}</span><select data-gc="${esc(i.gc)}">${courses().map(c => `<option value="${esc(c.id)}"${c.id === i.courseId ? ' selected' : ''}>${esc(cn(c))}</option>`).join('')}<option value="-"${courseById(i.courseId) ? '' : ' selected'}>${L('ცალკე', 'On its own')}</option></select></label>`).join('');
}
gcDlg.addEventListener('change', e => { const g = e.target.dataset.gc; if (!g) return; user.gc = { ...(user.gc || {}), [g]: e.target.value }; saveUser(); render(); });
const gcErr = m => closedWindow(m) ? L('Google-ის ფანჯარა დაიხურა ან ნება არ მიეცი.', 'The Google window was closed or permission wasn’t given.')
  : m === 'scopes' ? L('Google-ის ფანჯარაში სამივე ნება მონიშნე.', 'Tick all three permissions in Google’s window.')
  : m === 'other-account' ? L('აირჩიე ის BTU ანგარიში, რომლითაც Classroom-ში ხარ შესული.', 'Pick the BTU account you are signed in to Classroom with.')
  : m === 'no-owner' ? L('ჯერ დაელოდე, სანამ შენი საგნები გამოჩნდება.', 'Wait until your courses have arrived first.')
  : m === 'old-worker' ? L('გაფართოება ბოლომდე არ განახლებულა. განაახლე და მერე ისევ დააკავშირე.', 'The extension isn’t fully updated. Update it, then connect again.')
  // The reason in brackets, so a picture of the window is enough to find what went wrong.
  : L('ვერ დაუკავშირდა. შეამოწმე ინტერნეტი და სცადე ისევ.', 'Couldn’t connect. Check the internet and try again.') + ` (${m.slice(0, 80)})`;
$('gcBtn').addEventListener('click', () => { gcNote = ''; gcDlg.showModal(); paintGc(); });
gcDlg.addEventListener('click', async e => {
  if (e.target === gcDlg) { if (!gcFirst) gcDlg.close(); return; }
  if (e.target.id === 'gcReload') { await chrome.storage.local.set({ btuReopen: true }); chrome.runtime.reload(); return; } // this page closes; the new background opens it again
  const t = e.target.closest('button'); if (!t || gcBusy || GC_DEMO || (t.id !== 'gcOn' && t.id !== 'gcOff')) return;
  const on = t.id === 'gcOn'; gcBusy = on ? 'on' : 'off'; gcNote = ''; paintGc();
  try {
    if (on) await GC.getToken({ interactive: true, email: gc.email || ((await store.get('btuOwner')).btuOwner || {}).email });
    // New files were put in the folder but the extension wasn't reloaded: this page is new, the background is still the old
    // one and doesn't answer.
    const r = await chrome.runtime.sendMessage({ type: on ? 'gclass-on' : 'gclass-off' }).catch(e => { if (/port closed|receiving end/i.test(e.message)) return null; throw e; });
    if (!r) throw new Error('old-worker');
    if (!r.ok) throw new Error(r.error || 'failed');
    if (on) { gcFirst = false; gcDlg.close(); showAll(); } // straight to the list the new due dates are in
    toast(on ? L('დაკავშირდა', 'Connected') : L('გაითიშა', 'Disconnected'));
  } catch (er) { const m = String(er && er.message || er); gcNote = gcErr(m); gcOld = m === 'old-worker'; }
  gcBusy = ''; gc = (await store.get('btuGClass')).btuGClass || {}; paintGc();
});
gcLoad();
// The main page with everything on it (the ყველა tab), from the top.
function showAll() { filter = 'all'; if (route().tab !== 'home') location.hash = '#/home'; render(); window.scrollTo(0, 0); }
// By itself, once my courses are here: Google Classroom has to be connected before going on. A connection Google ended
// later only opens the window; that one can be closed.
async function offers() {
  if (!hasChrome || self.KLASRUMI_WEB || !data || gcAsked || !GC || !GC.available() || dlgOpen()) return;
  const s = await store.get(['btuGClass', 'btuOwner']), g = s.btuGClass || {};
  if (!s.btuOwner || gcAsked || dlgOpen()) return; // no owner: not known yet whose courses these are, so Google can't be connected
  gcAsked = true;
  if (g.on && !g.error) return;
  gc = g; gcFirst = !g.on; gcNote = ''; gcDlg.showModal(); paintGc();
}
gcDlg.addEventListener('cancel', e => { if (gcFirst) e.preventDefault(); });
gcDlg.addEventListener('close', () => { if (gcFirst) { gcDlg.showModal(); paintGc(); } }); // a second Esc closes it all the same

if (hasChrome && chrome.storage.onChanged) chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local') return;
  if (ch.btuGClass) gcLoad();
  if (ch.btuGmail) { gm = ch.btuGmail.newValue || {}; paintNoti(); }
  if (ch.btuSyncState) applySyncState(ch.btuSyncState.newValue);
  if (ch.btuSyncError && ch.btuSyncError.newValue) { syncError = ch.btuSyncError.newValue; render(); }
  if (ch.btuData || ch.btuUser) load().then(offers);
  // Signed back in to Classroom somewhere (or the error cleared): drop the warning.
  if (ch.btuSyncError && !ch.btuSyncError.newValue && syncError) { syncError = null; render(true); }
});
// The background saw you sign back in to Classroom: warning off, refresh right away.
if (hasChrome && chrome.runtime.onMessage) chrome.runtime.onMessage.addListener(msg => {
  if (msg && msg.type === 'signed-in') { syncError = null; render(); sync(); }
});

// Opened as a plain page with ?demo → made-up data (previews and store screenshots).
if (!hasChrome && /[?&]demo\b/.test(location.search)) {
  const s = document.createElement('script');
  s.src = 'tools/demo.js';
  s.onload = () => { data = self.BTUDemo(); lect = data.lect; render(); };
  document.head.appendChild(s);
}

render(true); // skeleton right away, before stored data arrives
// Preview only (plain page): ?skeleton keeps the loading state on screen.
if (hasChrome || !/[?&]skeleton\b/.test(location.search)) load().then(async () => {
  // A refresh may already be running (started before this page was opened or reloaded): show it.
  if (hasChrome) applySyncState((await store.get('btuSyncState')).btuSyncState);
  if (WEB) lastTry = Date.now(); // the website has just loaded the newest copy
  autoSync(); offers();
});
setInterval(() => render(true), 60 * 1000);
})();
