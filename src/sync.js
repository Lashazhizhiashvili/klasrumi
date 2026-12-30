// Reads BTU Classroom pages with the student's own session and turns them into data.
// Runs in the content script (on classroom pages), the app page and the offscreen page the background uses.
// Read-only: only GET requests to pages the student can already open.
(function (root) {
  const BASE = 'https://classroom.btu.edu.ge';
  const P = root.BTUParse;
  const MAX_MESSAGE_PAGES = 5;      // 10 messages per page
  const MAX_MESSAGE_AGE_DAYS = 90;
  const PARALLEL = 4;               // pages fetched at once: ~2.7x faster than one by one, still gentle on BTU's server
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();

  class NotSignedIn extends Error { constructor() { super('not-signed-in'); } }

  // At most PARALLEL requests in flight; the rest wait their turn.
  let active = 0;
  const queue = [];
  function gate(fn) {
    return new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject });
      pump();
    });
  }
  function pump() {
    while (active < PARALLEL && queue.length) {
      const { fn, resolve, reject } = queue.shift();
      active++;
      fn().then(resolve, reject).finally(() => { active--; pump(); });
    }
  }

  const getDoc = path => gate(async () => {
    const res = await fetch(BASE + path, { credentials: 'include' });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${path}`);
    // Strip Classroom's onclick=/onload= attributes first: they never run here, but the browser
    // would still log each one as a blocked inline handler in the extension's error list.
    const html = (await res.text()).replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (!doc.querySelector('a[href*="/login/logout"]')) throw new NotSignedIn();
    return doc;
  });

  const parseSent = s => { // "2026-12-07 18:40"
    const m = s.match(/(\d{4})-(\d\d)-(\d\d)\s+(\d\d):(\d\d)/);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
  };

  // Whose Classroom this is: the BTU address on the student's own profile page. Null when it can't be told.
  async function getOwner() {
    try {
      const doc = await getDoc('/ge/profile/index');
      const email = O.btuEmail(doc.body.innerHTML);
      const a = [...doc.querySelectorAll('a[href*="/profile/index"]')].map(x => clean(x.textContent)).find(t => t && !/^(პროფილი|Profile)$/i.test(t));
      return email ? { email, name: a || '' } : null;
    } catch (e) { if (e instanceof NotSignedIn) throw e; return null; }
  }
  // Runs a refresh for one person only: someone else's saved data is never mixed in, and if the account
  // changes while it runs, the result is thrown away.
  const forOwner = read => async (cache, onProgress) => {
    const owner = await getOwner();
    const mine = owner && !O.same(owner, (cache || {}).owner) ? {} : cache || {};
    const data = await read(mine, onProgress);
    const after = await getOwner();
    if (owner ? !O.same(owner, after) : after) throw new Error('account-changed');
    return { ...data, owner };
  };

  async function getCourses() {
    const doc = await getDoc('/ge/student/me/courses');
    const seen = new Map();
    for (const a of doc.querySelectorAll('a[href*="/student/me/course/index/"]')) {
      const id = (a.getAttribute('href').match(/course\/index\/(\d+)/) || [])[1];
      const name = clean(a.textContent);
      if (id && name && !seen.has(id)) seen.set(id, { id, name });
    }
    return [...seen.values()];
  }

  async function getSemester(courseId) {
    const doc = await getDoc(`/ge/student/me/course/index/${courseId}`);
    const a = doc.querySelector('a[href*="/course/scores/"]');
    const m = a && a.getAttribute('href').match(/scores\/\d+\/(\d+)/);
    const code = clean((doc.body.textContent.match(/([A-Z0-9-]{2,}-\d+[A-Z]?)\s*-\s*/) || [])[1] || '');
    return { semester: m ? m[1] : null, code };
  }

  // Lecturer profile links seen on course pages during a full sync: name → profile id.
  let lectorIds = new Map();
  const noteLectors = doc => {
    for (const a of doc.querySelectorAll('a[href*="/lector/"]')) {
      const id = (a.getAttribute('href').match(/lector\/(\d+)/) || [])[1], name = clean(a.textContent);
      if (id && name && !lectorIds.has(name)) lectorIds.set(name, id);
    }
  };
  const O = root.KlasrumiOwner, cfDecode = O.cfDecode;
  // A lecturer's work e-mail from their Classroom profile ("ელ.ფოსტა").
  async function getLectorEmail(id) {
    const doc = await getDoc(`/ge/student/me/lector/${id}`);
    const cf = doc.querySelector('.__cf_email__[data-cfemail]');
    const mail = cf ? cfDecode(cf.getAttribute('data-cfemail')) : ((doc.querySelector('a[href^="mailto:"]') || {}).href || '').replace(/^mailto:/, '');
    return /^[^@\s]+@[^@\s]+\.[a-z.]+$/i.test(mail) ? mail : null;
  }

  // Scores page: graded items, total, my group + lecturer, course code, final-exam right.
  async function getScores(courseId, sem) {
    const doc = await getDoc(`/ge/student/me/course/scores/${courseId}/${sem}`);
    noteLectors(doc);
    const out = { components: [], total: null, finalAllowed: null, group: null, lecturer: null, code: null };
    // Under parallel requests Classroom sometimes answers with a different page. The real one has this column header.
    out.ok = [...doc.querySelectorAll('th')].some(th => th.textContent.includes('შეფასების კრიტერიუმი'));
    if (!out.ok) return out;
    let row = -1;
    for (const tr of doc.querySelectorAll('table tr')) {
      const tds = tr.querySelectorAll('td');
      if (tds.length < 2) continue;
      row++;
      const label = clean(tds[0].textContent), raw = clean(tds[1].textContent);
      if (label === 'სულ') { out.total = parseFloat(raw) || 0; continue; }
      if (/^დასკვნით გამოცდაზე გასვლის უფლება/.test(label)) { out.finalAllowed = raw.includes('✔') || raw.includes('✓') ? true : raw.includes('✘') ? false : null; continue; }
      const c = P.parseScoreName(label);
      if (!c) continue;
      c.score = raw && !isNaN(parseFloat(raw)) ? parseFloat(raw) : null;
      c.graded = c.score !== null;
      c.row = row;
      out.components.push(c);
    }
    for (const h of doc.querySelectorAll('h1,h2,h3,h4,h5,legend,.panel-heading')) {
      const t = clean(h.textContent);
      let m = t.match(/^(ჯგუფი\s*[\d.]+)\s*-\s*(.+)$/);
      if (m) { out.group = m[1]; out.lecturer = m[2]; continue; }
      m = t.match(/^([A-Z0-9][A-Z0-9.]*-[A-Z0-9-]+)\s+-\s+/);
      if (m && !out.code) out.code = m[1];
    }
    return out;
  }

  // The study card (სასწავლო ბარათი): only my GPA and how many finished courses it is the average of. The rest of that
  // page (ID number, date of birth, orders) is not looked at and never kept.
  // BTU's rule, worked out from a real card: every course counts the same, whatever its credits; GPA = 0.06 × points − 2.
  // Returns { now: the card's own GPA, gpa, n: without the courses of this semester }.
  async function getCard(current) {
    const doc = await getDoc('/ge/student/card');
    const num = t => /^\d+(\.\d+)?$/.test(t) ? parseFloat(t) : null, mine = new Set(current.map(c => clean(c.name)));
    let now = null, avg = null; const rows = [];
    for (const tr of doc.querySelectorAll('table tr')) {
      const t = [...tr.querySelectorAll('td,th')].map(x => x.textContent);
      if (t.length === 2 && clean(t[0]) === 'GPA') now = num(clean(t[1]));
      if (t.length === 2 && clean(t[0]) === 'საშუალო ქულა') avg = num(clean(t[1]));
      if (t.length === 4 && /^\s*\d+\s*$/.test(t[0]) && num(clean(t[2])) > 0 && num(clean(t[3])) != null) rows.push({ mine: mine.has(clean(t[1])), score: num(clean(t[3])) });
    }
    if (!doc.body.textContent.includes('სასწავლო ბარათი') || (now == null && rows.length)) return null; // not that page
    const mean = l => l.reduce((s, x) => s + x.score, 0) / l.length, past = rows.filter(x => !x.mine);
    // The card's number is about exactly these courses: take it as it is.
    const same = past.length === rows.length || (avg != null && past.length && Math.abs(mean(past) - avg) < 0.01);
    return { now, n: past.length, gpa: !past.length ? null : same ? now : Math.round((0.06 * mean(past) - 2) * 1e5) / 1e5 };
  }

  // English names, for the English view: Classroom has the same pages under /en/.
  // Reading them doesn't change the site's language (the /ge/ pages stay Georgian).
  const titleCase = s => s.replace(/(^|[\s-])(\p{Ll})/gu, (m, a, b) => a + b.toUpperCase());
  async function getCourseNamesEn() {
    const doc = await getDoc('/en/student/me/courses');
    const out = {};
    for (const a of doc.querySelectorAll('a[href*="/student/me/course/index/"]')) {
      const id = (a.getAttribute('href').match(/course\/index\/(\d+)/) || [])[1];
      const name = clean(a.textContent);
      if (id && name && !out[id]) out[id] = name;
    }
    return out;
  }
  // English scores page: grade names in the same row order, "Group 4.2 - Name", lecturer links by profile id.
  async function getScoresEn(courseId, sem) {
    const doc = await getDoc(`/en/student/me/course/scores/${courseId}/${sem}`);
    const heads = [...doc.querySelectorAll('h1,h2,h3,h4,h5,legend,.panel-heading,th')].map(h => clean(h.textContent));
    const out = { ok: heads.some(t => /Assessment Components|Evaluation/i.test(t)), labels: [], lecturer: null, lectors: new Map() };
    if (!out.ok) return out;
    for (const tr of doc.querySelectorAll('table tr')) {
      const tds = tr.querySelectorAll('td');
      if (tds.length >= 2) out.labels.push(clean(tds[0].textContent).replace(/\s*\(.*\)\s*$/, ''));
    }
    for (const t of heads) { const m = t.match(/^Group\s*[\d.]+\s*-\s*(.+)$/); if (m) { out.lecturer = titleCase(m[1]); break; } }
    for (const a of doc.querySelectorAll('a[href*="/lector/"]')) {
      const id = (a.getAttribute('href').match(/lector\/(\d+)/) || [])[1];
      if (id && clean(a.textContent)) out.lectors.set(id, titleCase(clean(a.textContent)));
    }
    return out;
  }

  // Materials page: rows grouped under lecturer header rows; each item has a file link and/or an external link.
  async function getMaterials(courseId, sem) {
    const doc = await getDoc(`/ge/student/me/course/files/${courseId}/${sem}`);
    noteLectors(doc);
    const out = [];
    let lecturer = null;
    for (const tr of doc.querySelectorAll('#files tr, table tr')) {
      const lect = tr.querySelector('a[href*="/lector/"]');
      if (lect) { lecturer = clean(lect.textContent); continue; }
      const links = [...tr.querySelectorAll('a')].map(a => ({ text: clean(a.textContent), href: a.getAttribute('href') || '' }));
      if (!links.length || !links[0].text) continue;
      const url = (links.find(l => /^https?:/.test(l.href)) || {}).href;
      if (!url) continue;
      out.push({ lecturer, name: links[0].text, url });
    }
    // the same table may be matched twice by the two selectors
    return out.filter((m, i) => out.findIndex(x => x.url === m.url && x.name === m.name) === i);
  }

  // Groups page: every group of the course ("ჯგუფი 4.2 - (27) Lecturer") with its own little timetable.
  // My group is the row that offers "გადარჩევა"/"წაშლა" (change/remove); other rows only offer "არჩევა".
  // Only read: those buttons are never pressed. The page lists no students.
  async function getGroups(courseId, sem) {
    const doc = await getDoc(`/ge/student/me/course/groups/${courseId}/${sem}`);
    noteLectors(doc);
    const groups = [];
    const outer = [...doc.querySelectorAll('table')].find(t => t.querySelector('table'));
    const rows = outer ? [...outer.querySelectorAll(':scope > tbody > tr, :scope > tr')] : [];
    const own = el => { const x = el.cloneNode(true); x.querySelectorAll('table').forEach(t => t.remove()); return clean(x.textContent); };
    rows.forEach((tr, i) => {
      const head = [...tr.children].map(own).find(t => /^ჯგუფი\s*[\d.]+/.test(t));
      if (!head) return;
      const m = head.match(/^ჯგუფი\s*([\d.]+)\s*-\s*(?:\((\d+)\)\s*)?(.*)$/);
      if (!m) return;
      const btns = [...tr.querySelectorAll('button, a.btn, input[type=submit]')].map(b => clean(b.textContent || b.value));
      const table = tr.querySelector('table') || (rows[i + 1] && !/ჯგუფი/.test(own(rows[i + 1])) ? rows[i + 1].querySelector('table') : null);
      const slots = [];
      for (const r of table ? table.querySelectorAll('tr') : []) {
        const tds = [...r.querySelectorAll('td')].map(td => clean(td.textContent));
        const wd = tds.find(t => t in P.WEEKDAY_NAMES), tm = tds.find(t => /\d{1,2}:\d\d/.test(t));
        if (wd == null || !tm) continue;
        const [start, end] = (tm.match(/\d{1,2}:\d\d/g) || []).map(x => x.padStart(5, '0'));
        const room = (tds[tds.indexOf(tm) + 1] || '').replace(/\s+-/, '-');
        slots.push({ weekday: P.WEEKDAY_NAMES[wd], start, end: end || null, room });
      }
      groups.push({ group: m[1], capacity: m[2] ? +m[2] : null, lecturer: m[3] || null, mine: btns.some(b => /გადარჩევა|წაშლა/.test(b)), slots });
    });
    return { text: clean(doc.body.textContent), groups };
  }

  async function getSchedule(courses) {
    const doc = await getDoc('/ge/student/me/schedule');
    const classes = [];
    let weekday = null;
    for (const tr of doc.querySelectorAll('table tr')) {
      const h = tr.querySelector('h4');
      if (h) { weekday = P.WEEKDAY_NAMES[clean(h.textContent)] ?? null; continue; }
      const tds = [...tr.querySelectorAll('td')].map(td => clean(td.textContent));
      const start = tds[0] && P.classStart(tds[0]);
      if (weekday === null || !start || tds.length < 5) continue;
      const course = courses.find(c => tds[2].includes(c.name));
      const end = (tds[0].match(/\d{1,2}:\d{2}\D+(\d{1,2}:\d{2})/) || [])[1] || null;
      classes.push({ weekday, start, end, room: tds[1], courseId: course ? course.id : null, courseLabel: tds[2], group: tds[3], lecturer: tds[4] });
    }
    return classes;
  }

  // Newest first. Stops at a page that reaches messages we already have (known) or are too old.
  async function getMessageList(sem, known = {}) {
    const list = [];
    const oldest = Date.now() - MAX_MESSAGE_AGE_DAYS * 864e5;
    for (let page = 0; page < MAX_MESSAGE_PAGES; page++) {
      const doc = await getDoc(`/ge/messages/index/${page * 10}/10/0/${sem}`);
      let rows = 0, tooOld = false, seen = false;
      for (const tr of doc.querySelectorAll('table tr')) {
        const a = tr.querySelector('a[href*="/messages/view/"]');
        const tds = tr.querySelectorAll('td');
        if (!a || tds.length < 4) continue;
        const id = (a.getAttribute('href').match(/view\/(\d+)/) || [])[1];
        const sent = parseSent(clean(tds[3].textContent));
        rows++;
        if (known[id]) seen = true;
        if (sent && sent.getTime() < oldest) { tooOld = true; continue; }
        list.push({ id, sender: clean(a.textContent), subject: clean(tds[2].textContent), sent: sent && sent.toISOString(), url: a.href.startsWith('http') ? a.href : BASE + a.getAttribute('href') });
      }
      if (rows < 10 || tooOld || seen) break;
    }
    return list;
  }

  async function getMessageBody(msg, sem) {
    const doc = await getDoc(`/ge/messages/view/${msg.id}/${sem}`);
    doc.querySelectorAll('script,style,.modal,nav').forEach(e => e.remove());
    let t = clean(doc.body.textContent);
    const start = t.indexOf('გამომგზავნი');
    // Not the message page (Classroom sent its home page instead): keep nothing, try again next sync.
    if (start < 0) return null;
    t = t.slice(start);
    const end = t.indexOf('უკან პასუხი');
    if (end >= 0) t = t.slice(0, end);
    // drop "გამომგზავნი: NAME 2026-12-07 18:40 SUBJECT"
    const m = t.match(/\d{4}-\d\d-\d\d \d\d:\d\d\s*/);
    if (m) t = t.slice(m.index + m[0].length);
    if (msg.subject && t.startsWith(msg.subject)) t = t.slice(msg.subject.length);
    return clean(t);
  }

  async function getExams(courses) {
    const doc = await getDoc('/ge/exams/list');
    const out = [];
    for (const tr of doc.querySelectorAll('table tr')) {
      const text = clean(tr.textContent);
      const m = text.match(/(20\d\d)-(\d\d)-(\d\d)|(\d{1,2})[./](\d{1,2})[./](20\d\d)/);
      if (!m) continue;
      const date = m[1] ? `${m[1]}-${m[2]}-${m[3]}` : `${m[6]}-${m[5].padStart(2, '0')}-${m[4].padStart(2, '0')}`;
      const time = (text.match(/(\d{1,2}:\d\d)/) || [])[1] || null;
      const course = courses.find(c => text.includes(c.name));
      const type = /შუალედურ/.test(text) ? 'midterm' : /განმეორებით/.test(text) ? 'retake' : 'final';
      out.push({
        id: `exam:${course ? course.id : text.slice(0, 30)}:${type}:${date}`,
        source: 'exam', courseId: course ? course.id : null, title: course ? null : text.slice(0, 80),
        type, number: null, date, time, approx: false, url: BASE + '/ge/exams/list', excerpt: text.slice(0, 200),
      });
    }
    return out;
  }

  // Which of my courses does this lecturer teach? Exactly one → that course.
  // c.teachers = lecturers seen on the course's groups page (kept so quick checks can match without it).
  function courseForMessage(msg, courses) {
    const text = `${msg.subject} ${msg.body || ''}`;
    const byName = courses.filter(c => text.includes(c.name));
    if (byName.length === 1) return byName[0].id;
    const byLecturer = courses.filter(c => msg.sender && (c.teachers || []).includes(msg.sender));
    if (byLecturer.length === 1) return byLecturer[0].id;
    return null;
  }

  // Which course each message is about. Dates in messages are not deadlines (only the lecturer's own posts on Klasrumi are).
  const placeMessages = (messages, courses) => { for (const m of Object.values(messages)) m.courseId = courseForMessage(m, courses); return messages; };

  // A saved body is good unless it's missing or is a whole Classroom page saved by older versions.
  const goodBody = old => !!old && old.body != null && !/Toggle navigation|© Classroom/.test(old.body);

  // Fetch bodies for new messages only; reuse the ones we have.
  async function withBodies(list, cache, semester, onProgress) {
    const messages = {};
    const missing = list.filter(m => !goodBody(cache.messages && cache.messages[m.id]));
    let done = 0;
    await Promise.all(list.map(async m => {
      const old = cache.messages && cache.messages[m.id];
      if (goodBody(old)) { messages[m.id] = { ...m, body: old.body }; return; }
      const body = await getMessageBody(m, semester);
      messages[m.id] = { ...m, body };
      onProgress(`შეტყობინებები ${++done}/${missing.length}`);
    }));
    return messages;
  }

  // Week 1 of the semester: the Monday of the week the first message of the semester came.
  // Found once per semester (Classroom doesn't show it), by reading the message list to its end.
  async function getSemesterStart(sem, cache) {
    if (cache.semester === sem && cache.semesterStart) return cache.semesterStart;
    let first = null;
    for (let page = 0; page < 40; page++) {
      const doc = await getDoc(`/ge/messages/index/${page * 10}/10/0/${sem}`);
      let rows = 0;
      for (const tr of doc.querySelectorAll('table tr')) {
        const tds = tr.querySelectorAll('td');
        if (!tr.querySelector('a[href*="/messages/view/"]') || tds.length < 4) continue;
        rows++;
        const sent = parseSent(clean(tds[3].textContent));
        if (sent && (!first || sent < first)) first = sent;
      }
      if (rows < 10) break;
    }
    if (!first) return null;
    const mon = new Date(first); mon.setHours(0, 0, 0, 0); mon.setDate(mon.getDate() - (mon.getDay() + 6) % 7);
    return P.isoDate(mon);
  }

  const getExamsSafe = courses => getExams(courses).catch(e => { if (e instanceof NotSignedIn) throw e; return []; });

  // Full sync: courses, scores, materials, timetable, messages, exams. ~25 pages once message bodies are cached.
  async function collect(cache = {}, onProgress = () => {}) {
    onProgress('კურსები');
    const courses = await getCourses();
    if (!courses.length) throw new Error('no-courses');
    const { semester } = await getSemester(courses[0].id);
    if (!semester) throw new Error('no-semester');
    lectorIds = new Map();

    // Course pages one at a time and before anything else: Classroom mixes up course pages
    // (scores, groups) when they're requested in parallel, and returns its course list instead.
    const old = id => ((cache.courses || []).find(x => x.id === id) || {});
    let coursesDone = 0;
    for (const c of courses) {
      let s = await getScores(c.id, semester);
      if (!s.ok) s = await getScores(c.id, semester); // one retry
      // Still not the scores page: keep the last good grades rather than blanking them.
      if (!s.ok) s = { ...old(c.id), components: old(c.id).components || [], ok: false };
      const g = await getGroups(c.id, semester);
      // My groups, and the other groups my lecturers teach in this course (to see where I could move).
      const myLecturers = new Set(g.groups.filter(x => x.mine).map(x => x.lecturer));
      c.groups = g.groups.length ? g.groups.filter(x => x.mine || myLecturers.has(x.lecturer)) : (old(c.id).groups || []);
      const materials = await getMaterials(c.id, semester).catch(e => { if (e instanceof NotSignedIn) throw e; return old(c.id).materials || []; });
      Object.assign(c, { components: s.components, total: s.total ?? null, finalAllowed: s.finalAllowed ?? null, group: s.group || null, lecturer: s.lecturer || null, code: s.code || null, materials });
      c.syllabusUrl = `${BASE}/ge/student/me/courseSilabusFile/${c.id}/${semester}`;
      c.url = `${BASE}/ge/student/me/course/index/${c.id}`;
      c._groupsText = g.text;
      onProgress(`კურსები ${++coursesDone}/${courses.length}`);
    }
    // English course, lecturer and grade names (about one page per course). On failure the last ones are kept.
    const namesEn = { ...(cache.namesEn || {}) };
    try {
      const courseEn = await getCourseNamesEn();
      for (const c of courses) {
        c.nameEn = courseEn[c.id] || old(c.id).nameEn || null;
        const e = await getScoresEn(c.id, semester);
        if (!e.ok) { for (const x of c.components) { const o = (old(c.id).components || []).find(y => y.name === x.name); if (o && o.nameEn) x.nameEn = o.nameEn; } continue; }
        for (const x of c.components) if (e.labels[x.row]) x.nameEn = e.labels[x.row];
        if (c.lecturer && e.lecturer) namesEn[c.lecturer] = e.lecturer;
        for (const [name, id] of lectorIds) if (e.lectors.has(id)) namesEn[name] = e.lectors.get(id);
      }
    } catch (e) {
      if (e instanceof NotSignedIn) throw e;
      for (const c of courses) c.nameEn = old(c.id).nameEn || null;
    }
    for (const c of courses) for (const x of c.components) delete x.row;
    const card = await getCard(courses).catch(e => { if (e instanceof NotSignedIn) throw e; return null; }) || cache.card || null;
    const [classes, list, exams] = await Promise.all([getSchedule(courses), getMessageList(semester), getExamsSafe(courses)]);
    for (const c of courses) c.classes = classes.filter(k => k.courseId === c.id).map(({ weekday, start, end, room, lecturer, group }) => ({ weekday, start, end, room, lecturer, group }));

    const messages = await withBodies(list, cache, semester, onProgress);
    const semesterStart = await getSemesterStart(semester, cache).catch(e => { if (e instanceof NotSignedIn) throw e; return cache.semester === semester ? cache.semesterStart || null : null; });
    // Keep only lecturer names from the groups pages (not the whole page, which lists other students).
    const senders = [...new Set(Object.values(messages).map(m => m.sender).filter(Boolean))];
    for (const c of courses) {
      c.teachers = [...new Set([c.lecturer, ...(c.classes || []).map(k => k.lecturer), ...senders.filter(n => c._groupsText.includes(n))].filter(Boolean))];
      delete c._groupsText;
    }

    // E-mails of the lecturers shown with my courses. Fetched once, then kept (work addresses rarely change).
    const emails = { ...(cache.emails || {}) };
    const shown = [...new Set(courses.flatMap(c => [c.lecturer, ...(c.classes || []).map(k => k.lecturer)]).filter(Boolean))];
    for (const name of shown) {
      if (emails[name] || !lectorIds.has(name)) continue;
      try { const e = await getLectorEmail(lectorIds.get(name)); if (e) emails[name] = e; }
      catch (e) { if (e instanceof NotSignedIn) throw e; }
    }

    const now = new Date().toISOString();
    return { syncedAt: now, fullSyncedAt: now, semester, semesterStart, courses, card, emails, namesEn, deadlines: exams, messages: placeMessages(messages, courses) };
  }

  // Quick check (every 5 minutes): newest messages and the exam schedule only, usually 2 pages.
  // Courses, scores and the timetable come from the last full sync.
  async function quickCollect(cache, onProgress = () => {}) {
    if (!cache || !cache.semester || !(cache.courses || []).length) return collect(cache || {}, onProgress);
    const { semester, courses } = cache;
    const [fresh, exams] = await Promise.all([getMessageList(semester, cache.messages || {}), getExamsSafe(courses)]);
    const oldest = Date.now() - MAX_MESSAGE_AGE_DAYS * 864e5;
    const kept = Object.values(cache.messages || {}).filter(m => !fresh.some(f => f.id === m.id) && new Date(m.sent).getTime() >= oldest);
    const messages = await withBodies([...fresh, ...kept], cache, semester, onProgress);
    return { ...cache, syncedAt: new Date().toISOString(), deadlines: exams, messages: placeMessages(messages, courses) };
  }

  root.BTUSync = { collect: forOwner(collect), quickCollect: forOwner(quickCollect), NotSignedIn, BASE };
})(typeof self !== 'undefined' ? self : globalThis);
