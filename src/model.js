// Turns synced data + the student's own choices into the list the dashboard and reminders use.
// Shared by dashboard.js and background.js (via importScripts).
(function (root) {
  const TYPE_LABEL = { quiz: 'ქვიზი', homework: 'დავალება', midterm: 'შუალედური', final: 'ფინალური', retake: 'განმეორებითი' };
  const SOURCE_LABEL = { exam: 'საგამოცდო ცხრილი', manual: 'ჩემი ჩანაწერი', syllabus: 'სილაბუსი', lecturer: 'ლექტორმა დაწერა Klasrumi-ში', google: 'Google Classroom' };

  const emptyUser = () => ({ done: {}, hidden: {}, manual: [], overrides: {}, sent: {} });

  function dueOf(it) {
    if (!it.date) return null;
    const [y, m, d] = it.date.split('-').map(Number);
    const [h, mi] = (it.time || '23:59').split(':').map(Number);
    return new Date(y, m - 1, d, h, mi);
  }

  // A deadline counts as done automatically once its matching grade appears on the scores page.
  function gradedMatch(it, course) {
    if (!course || !course.components) return false;
    const comps = course.components.filter(c => c.type === it.type);
    if (!comps.length) return false;
    if (it.type === 'midterm' || it.type === 'final' || it.type === 'retake') {
      return comps.length === 1 ? comps[0].graded : false;
    }
    if (it.number == null) return false;
    // Same number; if the message names its points ("10 ქულიანი"), the max must match too.
    // Only trust an unambiguous single match.
    let cands = comps.filter(c => c.number === it.number);
    if (it.points != null) cands = cands.filter(c => c.max == null || c.max === it.points);
    return cands.length === 1 && cands[0].graded;
  }

  // ---- Semester weeks (week 1 = data.semesterStart, a Monday, found from Classroom; not editable). ----
  const DAY = 864e5;
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const midnight = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  function weekOneMonday(data, user) {
    if (!data || !data.semesterStart) return null;
    const [y, m, d] = data.semesterStart.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  // Which week of the semester a date falls in (1 = first week), or null when unknown.
  function semesterWeek(data, user, now = new Date()) {
    const mon = weekOneMonday(data, user);
    return mon ? Math.floor(Math.round((midnight(now) - mon) / DAY) / 7) + 1 : null;
  }
  const mondayOfWeek = (data, user, w) => { const mon = weekOneMonday(data, user); if (!mon) return null; const d = new Date(mon); d.setDate(d.getDate() + 7 * (w - 1)); return d; };
  const wkOrder = k => (k + 6) % 7; // Monday first
  // My first class of a course in a given week (from my timetable): { date, time } or null.
  function classInWeek(course, monday) {
    const k = [...((course && course.classes) || [])].sort((a, b) => wkOrder(a.weekday) - wkOrder(b.weekday) || a.start.localeCompare(b.start))[0];
    if (!k || !monday) return null;
    const d = new Date(monday); d.setDate(d.getDate() + wkOrder(k.weekday));
    return { date: iso(d), time: k.start };
  }

  const mondayOf = d => { const x = midnight(d); x.setDate(x.getDate() - wkOrder(x.getDay())); return x.getTime(); };
  const sameWeek = (a, b) => !!(a && b) && mondayOf(a) === mondayOf(b);

  const EXAM_TYPES = new Set(['midterm', 'final', 'retake']);
  // lect: deadlines lecturers posted on Klasrumi's lecturer page (the server's GET /deadlines), the most trusted source.
  // Which of my BTU courses is this Google Classroom course? Google doesn't say who teaches it (that would need one more
  // permission), and lecturers name them their own way ("Oracle DB (SQL) 2026" is მონაცემთა ბაზები). So: the same subject
  // by its usual words, or shared words in the name. Two equally good answers: none, and the student picks (user.gc).
  const TOPICS = [/მონაცემთა ბაზ|database|\bsql\b|oracle|\bdb\b/, /ოპერაციულ|operating sys|linux|\bos\b/, /ვებ|front.?end|back.?end|\bweb\b|html|javascript/, /ქსელ|network|cisco/,
    /ალგორით|algorithm/, /უსაფრთხო|security|cyber/, /\bjava\b/, /python|პითონ/, /c\+\+/, /სტატისტიკ|statisti/, /კალკულუს|calculus|მათემატიკ|\bmath/, /ხელოვნური ინტელექტ|artificial int|machine learning/, /მარკეტინგ|marketing/, /ინგლისურ|english/];
  const wordsOf = s => new Set((s.match(/[a-zა-ჰ]{4,}/g) || []).map(w => w.slice(0, 6)));
  function googleCourse(name, courses) {
    const g = String(name || '').toLowerCase(), gw = wordsOf(g);
    const list = courses.map(c => {
      const b = `${c.name || ''} ${c.nameEn || ''}`.toLowerCase(), bw = wordsOf(b);
      return { id: c.id, n: TOPICS.filter(t => t.test(g) && t.test(b)).length * 2 + [...gw].filter(w => bw.has(w)).length };
    }).sort((a, b) => b.n - a.n);
    return list[0] && list[0].n && !(list[1] && list[1].n === list[0].n) ? list[0].id : null;
  }
  // Google Classroom's items, put in the BTU course they belong to. user.gc: { Google course: BTU course id, or '-' = on its own }.
  function googleItems(data, user) {
    const courses = (data && data.courses) || [], pick = (user && user.gc) || {}, found = {};
    return ((data && data.google && data.google.items) || []).map(d => {
      const g = d.courseId;
      if (!(g in found)) found[g] = pick[g] === '-' ? null : courses.some(c => c.id === pick[g]) ? pick[g] : googleCourse(d.courseName, courses);
      return { ...d, gc: g, gcName: d.courseName, courseId: found[g] || g };
    });
  }
  function buildItems(data, user, lect) {
    user = { ...emptyUser(), ...(user || {}) };
    const courses = (data && data.courses) || [];
    const byId = Object.fromEntries(courses.map(c => [c.id, c]));
    const posted = (lect || []).map(d => {
      const c = courses.find(c => String(c.id) === String(d.course));
      const n = String(d.title).match(/(\d{1,2})\s*$/);
      return { id: 'lect:' + d.id, source: 'lecturer', courseId: c ? c.id : String(d.course), courseName: d.courseName || '', type: d.kind === 'quiz' ? 'quiz' : 'homework',
        title: d.title, number: n ? +n[1] : null, date: d.date, time: d.time, start: d.start || '', note: d.note || '', sender: d.lecturer, work: d.work || null, handed: !!d.handed };
    });
    // A date written in a Classroom message is not a deadline here: quizzes and homework come only from what the lecturer
    // posts on Klasrumi (and the student's own notes). Copies saved by older versions may still have some: left out.
    const auto = ((data && data.deadlines) || []).filter(d => d.source !== 'message').map(d => ({ ...d }));
    // Google Classroom, if the student connected it (src/gclass.js).
    const google = googleItems(data, user);
    const manual = user.manual.map(m => ({ ...m, source: 'manual' }));
    const items = [];
    for (const it of [...auto, ...google, ...posted, ...manual]) {
      if (user.hidden[it.id]) continue;
      // Exams (midterm, final, retake) come only from BTU's official exam schedule in Classroom,
      // never from a lecturer's message: a message about an exam is not a deadline here.
      if (EXAM_TYPES.has(it.type) && it.source !== 'exam') continue;
      const o = user.overrides[it.id];
      if (o) { it.date = o.date; it.time = o.time; it.approx = false; }
      // An undated mention from weeks ago is stale: drop it.
      if (!it.date && it.sent && Date.now() - new Date(it.sent) > 14 * 864e5) continue;
      const course = byId[it.courseId];
      it.courseName = course ? course.name : (it.courseName || 'საგანი უცნობია');
      // A date I set for a grade item (it.comp = its name on შეფასებები) is done once that item has a grade.
      it.autoDone = it.comp ? !!((course && course.components) || []).find(x => x.name === it.comp && x.graded)
        : it.source !== 'manual' && gradedMatch(it, course);
      it.due = dueOf(it);
      // Still ahead: a grade under the same number is an earlier one's (a lecturer may give "დავალება 04" again),
      // so it isn't done. Only the student's own "sent" finishes it before its time.
      if (!it.comp && !EXAM_TYPES.has(it.type) && it.due && it.due > new Date()) it.autoDone = false;
      // When it opens, if the lecturer gave it. (Not when the student moved the date themselves.)
      if (it.start) { const [date, time] = it.start.split('T'), s = dueOf({ date, time }); if (it.due && s < it.due) it.startAt = s; }
      items.push(it);
    }
    // No number in the message ("შეფასებადი აქტივობა"): match by order instead. The k-th past
    // quiz of a course counts as done once that course has at least k graded quizzes.
    for (const it of items) {
      if (it.autoDone || it.source === 'manual' || it.number != null || !it.due || it.due > new Date()) continue;
      if (it.type !== 'quiz' && it.type !== 'homework') continue;
      const course = byId[it.courseId];
      const graded = ((course && course.components) || []).filter(c => c.type === it.type && c.graded).length;
      const rank = items.filter(o => o.courseId === it.courseId && o.type === it.type && o.due && o.due <= it.due).length;
      it.autoDone = graded > 0 && graded >= rank;
    }
    // Done when Classroom shows the grade, or, for homework, when the student marked it sent (by Gmail or
    // Google Classroom, which BTU Classroom can't see). user.sent is new: old ticks in user.done don't count.
    for (const it of items) { it.sent = it.type === 'homework' && !!user.sent[it.id]; it.done = it.autoDone || it.sent || !!it.handed; }
    return items;
  }

  // Quizzes and homework on the შეფასებები tab that have no grade yet and no date anywhere: the lecturer
  // hasn't written when they are. Per course, in the tab's order. A dated item (a message, my note, or a
  // date I set for that grade item) takes its grade item off this list, so nothing is counted twice.
  const NOT_TASK = /დასწრებ|აქტიურობ|ბონუს|attendance/i;
  const stem = n => String(n || '').replace(/\s*\d{1,2}\s*$/, '').trim();
  const GRADE_WAIT = 14 * 864e5; // a quiz or homework just past counts as waiting for its grade this long
  // Every item on the შეფასებები tab except the exams, in the tab's order, each with its state:
  //   graded  – has a score (also 0)
  //   skipped – no score, but a later one of the same kind has: it's over and was missed
  //   dated   – no score yet, and a message or my own note gives its date (it.due)
  //   open    – no score and no date anywhere: "date not known yet" (task: false for attendance and such,
  //             which never get a date)
  const EXAMS = new Set(['midterm', 'final', 'retake']);
  function gradeList(data, user, items, now = new Date()) {
    items = items || buildItems(data, user);
    const out = {};
    for (const c of (data && data.courses) || []) {
      const all = (c.components || []).filter(x => !EXAMS.has(x.type));
      const rows = all.map((x, k) => ({ ...x, task: (x.type === 'quiz' || x.type === 'homework') && !NOT_TASK.test(x.name),
        state: x.graded ? 'graded' : all.slice(k + 1).some(y => y.graded && stem(y.name) === stem(x.name)) ? 'skipped' : 'open' }));
      const comps = rows.filter(x => x.task);
      const open = () => comps.filter(x => x.state === 'open');
      // Only what's still ahead, or just past and waiting for its grade. An old message (a homework from
      // October) is about something long over, not about what's still open.
      const since = now - GRADE_WAIT;
      const known = items.filter(i => i.courseId === c.id && i.due && i.due >= since && !i.autoDone && (i.type === 'quiz' || i.type === 'homework'));
      const take = (x, i) => { if (x) { x.state = 'dated'; x.due = i.due; } };
      // By number only when that number is unambiguous: "#2 დავალება" with both "დავალება 02" and
      // "გუნდური დავალება 2" on the tab could be either, so it takes neither.
      const byNum = i => { const same = comps.filter(x => x.type === i.type && x.number === i.number); return same.length === 1 && same[0].state === 'open' ? same[0] : null; };
      for (const i of known) take(i.comp ? open().find(x => x.name === i.comp) : i.number != null ? byNum(i) : null, i);
      // No number ("შეფასებადი აქტივობა"): it stands for the next open one of its kind, earliest first.
      for (const i of known.filter(i => !i.comp && i.number == null).sort((a, b) => a.due - b.due)) take(open().find(x => x.type === i.type), i);
      if (rows.length) out[c.id] = rows;
    }
    return out;
  }
  // The ones with no score and no date: what "date not known yet" means.
  function undated(data, user, items, now = new Date()) {
    const out = {};
    for (const [id, rows] of Object.entries(gradeList(data, user, items, now))) {
      const open = rows.filter(x => x.task && x.state === 'open');
      if (open.length) out[id] = open;
    }
    return out;
  }

  // What's still ahead this semester, per course, from the scores pages.
  function remaining(data) {
    return ((data && data.courses) || []).map(c => {
      const groups = {};
      for (const comp of c.components || []) {
        const g = groups[comp.type] || (groups[comp.type] = { type: comp.type, total: 0, graded: 0 });
        g.total++; if (comp.graded) g.graded++;
      }
      return { id: c.id, name: c.name, groups: Object.values(groups) };
    });
  }

  const daysUntil = (due, now = new Date()) => {
    const a = new Date(now); a.setHours(0, 0, 0, 0);
    const b = new Date(due); b.setHours(0, 0, 0, 0);
    return Math.round((b - a) / 864e5);
  };

  // What the server should remind my phone and browsers of (24 and 3 hours before), as it can't read Classroom:
  // own: my coming deadlines, without the ones a lecturer posted on Klasrumi (it has those);
  // skip: of the lecturers' ones, those I need no reminder of (sent, graded, hidden, or moved by me: then it is in own).
  function remindList(data, user, lect, now = Date.now()) {
    user = { ...emptyUser(), ...(user || {}) };
    const items = buildItems(data, user, lect), own = [];
    const skip = new Set(Object.keys(user.hidden).filter(id => id.startsWith('lect:')));
    for (const i of items) {
      const mine = i.source !== 'lecturer' || !!user.overrides[i.id];
      if (i.source === 'lecturer' && (i.done || mine)) skip.add(i.id);
      const t = String(i.time || '23:59').match(/^(\d{1,2}):(\d\d)/), time = t ? t[1].padStart(2, '0') + ':' + t[2] : '23:59';
      const due = Date.parse(`${i.date}T${time}:00+04:00`); // Classroom's times are Tbilisi's
      if (mine && !i.done && due > now) own.push({ id: String(i.id).slice(0, 200), course: String(i.courseId || ''), name: i.courseName, kind: i.type, title: i.title || '', date: i.date, time });
    }
    return { own: own.sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1)).slice(0, 300), skip: [...skip].map(id => +id.slice(5)).filter(Number.isInteger).slice(0, 500) };
  }
  // ---- GPA ---- (BTU's rule: see getCard in sync.js)
  const gpaPoint = score => Math.min(4, Math.max(0, 0.06 * score - 2));
  const gpaOf = (past, finals) => { const n = (past && past.n) || 0, m = finals.length; return n + m ? ((n ? past.gpa * n : 0) + finals.reduce((s, f) => s + gpaPoint(f), 0)) / (n + m) : null; };
  // One course for the calculator. have: points so far; room: what can still be earned (no score yet, not missed);
  // max: the most it can end with; pass: the least that passes (51, and the final exam's own minimum).
  function gpaCourse(c, missed = new Set()) {
    const comps = c.components || [], have = c.total ?? comps.reduce((s, x) => s + (x.score || 0), 0);
    const left = comps.filter(x => !x.graded && x.type !== 'retake' && x.max > 0 && !missed.has(x.name));
    const max = Math.min(100, have + left.reduce((s, x) => s + x.max, 0)), fin = left.find(x => x.type === 'final');
    return { id: c.id, have, left, room: Math.max(0, max - have), now: Math.round(have), max: Math.max(Math.round(have), Math.floor(max + 1e-9)), pass: Math.ceil(Math.max(51, fin && fin.min ? have + fin.min : 0) - 1e-9) };
  }
  // The final points that reach the wanted GPA: first every course that can still pass gets there, then the points go
  // where the smallest part of what is left would be used. A point is worth the same in every course.
  function gpaPlan(cs, past, want) {
    const f = cs.map(c => c.pass <= c.max ? Math.max(c.now, c.pass) : c.now);
    for (let k = 0; k < 1000 && !(gpaOf(past, f) >= want - 1e-9); k++) {
      let at = -1, least = Infinity;
      cs.forEach((c, i) => { const use = (f[i] + 1 - c.now) / (c.max - c.now); if (f[i] < c.max && c.pass <= c.max && use < least) { least = use; at = i; } });
      if (at < 0) break;
      f[at]++;
    }
    return f;
  }
  // My notification switches: all on until the student turns one off; only what was changed is saved.
  const notifyWants = saved => ({ browser: true, phone: true, remind: true, gmail: true, ...saved });
  root.BTUModel = { notifyWants, gpaPoint, gpaOf, gpaCourse, gpaPlan, buildItems, googleItems, googleCourse, remindList, gradeList, undated, remaining, daysUntil, dueOf, emptyUser, semesterWeek, mondayOfWeek, classInWeek, sameWeek, TYPE_LABEL, SOURCE_LABEL };
})(typeof self !== 'undefined' ? self : globalThis);
