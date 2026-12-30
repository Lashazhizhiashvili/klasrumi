// Pure text helpers: find deadlines in Georgian lecturer messages.
// No DOM, no chrome APIs — shared by the extension and the Node tests.
(function (root) {
  const L = '[ა-ჰ]'; // a Georgian letter
  const NOT_L = '(?<![ა-ჰ])';

  const MONTHS = ['იანვ', 'თებერვ', 'მარტ', 'აპრილ', 'მაის', 'ივნის', 'ივლის', 'აგვისტ', 'სექტემბ', 'ოქტომბ', 'ნოემბ', 'დეკემბ'];
  // JS getDay(): 0 = Sunday. Longest names first, so "შაბათ" doesn't swallow "ოთხშაბათ".
  const WEEKDAYS = [['ორშაბათ', 1], ['სამშაბათ', 2], ['ოთხშაბათ', 3], ['ხუთშაბათ', 4], ['პარასკევ', 5], ['შაბათ', 6]];

  const TYPE_RULES = [
    ['final', /დასკვნით|ფინალურ|განმეორებით გამოცდ/],
    ['midterm', /შუალედურ/],
    ['quiz', /ქუიზ|ქვიზ|ტესტ|შეფასება?დი (?:აქტივობ|სემინარ)|შეფასებითი (?:აქტივობ|სემინარ)|შეფასებითი|quiz/i],
    ['homework', /დავალებ|პროექტ|პრეზენტაც|ესე|ნაშრომ|ლაბორატორი|homework|assignment/i],
  ];

  // Words that say "something is due / will be assessed".
  const CUE = /(?<!შე)მდე|ჩაბარ|შეფასებით|გაქვთ|გამოგზავნ|გამომიგზავნ|ატვირთ|ჩაგიტარდებ|ჩატარდებ|დაიწერ|ვადა|ქუიზ|ქვიზ|შუალედურ|დასკვნით|გამოცდ|დავალებ|პრეზენტაც|შეფასებადი|წარადგენ|deadline|due/i;
  // Subjects about grades, recordings, links or make-up lectures — never new work.
  const NOT_DEADLINE = /ჩანაწერ|ქულებ|ქულები|შედეგებ|აღდგენ|ლინკი|არაშეფასებ/;
  // Subjects that cancel something — skipped unless the text names an explicit new date ("…ჩაგიტარდებათ 24 ოქტომბერს").
  const CANCELLED = /არ ტარდება|არ ჩაგიტარდებ|გაუქმდ|გადაიდო/;
  // Some assessment word must appear, or it's just a regular lecture message.
  const ASSESSMENT = /ბოლო ვადა|დედლაინ|ქუიზ|ქვიზ|ტესტ|შეფასებადი|შეფასებითი|შუალედურ|დასკვნით|ფინალურ|გამოცდ|დავალებ|პროექტ|პრეზენტაც|ესე(?![ა-ჰ])|ნაშრომ|ლაბორატორი/;
  const EXPLICIT = new Set(['iso', 'numeric', 'month', 'day-of-month']);

  const pad = n => String(n).padStart(2, '0');
  const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const startOfDay = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };

  function detectType(text) {
    for (const [type, re] of TYPE_RULES) if (re.test(text)) return type;
    return 'homework';
  }

  // Item number, e.g. "ქუიზი 2", "N2 10 ქულიანი დავალება", "დავალება 03".
  function detectNumber(text) {
    let m = text.match(/(?:N|№|#)\s*0?(\d{1,2})(?!\d)/);
    if (m) return +m[1];
    m = text.match(new RegExp(`(?:ქუიზ|ქვიზ|დავალებ|ტესტ)${L}*\\s*(?:N|№)?\\s*0?(\\d{1,2})(?![\\d.:])`));
    if (m) return +m[1];
    m = text.match(new RegExp(`${NOT_L}(?:მე-?)?(\\d{1,2})(?:-?ე)?\\s+(?:ქუიზ|ქვიზ|დავალებ)`));
    return m ? +m[1] : null;
  }

  // "10 ქულიანი დავალება" / "10-ქულიანი" → 10
  function detectPoints(text) {
    const m = text.match(/(?<![\d.])(\d{1,2})\s*-?\s*ქულა?ი?ან/);
    return m ? +m[1] : null;
  }

  function findTime(text) {
    // A time marked as the limit ("18:00-მდე", "18:00 საათამდე") wins over a start time ("12:00-დან").
    const until = text.match(/(?<!\d)([01]?\d|2[0-3]):([0-5]\d)(?!\d)\s*(?:სთ|საათ)?\s*-?ა?მდე/);
    if (until) return `${pad(+until[1])}:${until[2]}`;
    const m = text.match(/(?<!\d)([01]?\d|2[0-3]):([0-5]\d)(?!\d)/);
    if (m) return `${pad(+m[1])}:${m[2]}`;
    const h = text.match(/(?<![\d:])([01]?\d|2[0-3])\s*საათ/); // "23 საათი"
    if (h) return `${pad(+h[1])}:00`;
    if (/დღის ბოლომდე|ღამის 12|შუაღამ|ბოლომდე/.test(text)) return '23:59';
    return null;
  }

  // Pick a year so the date lands on/after the message date (allowing small backdating).
  function withYear(day, month, sent) {
    let d = new Date(sent.getFullYear(), month, day);
    if (d < addDays(startOfDay(sent), -60)) d = new Date(sent.getFullYear() + 1, month, day);
    return d;
  }

  // schedule: [{course, weekday (0-6), start "HH:MM"}] for this message's course (may be empty)
  function nextClass(schedule, after, minDays = 0) {
    let best = null;
    for (const s of schedule || []) {
      for (let k = minDays; k < minDays + 8; k++) {
        const d = addDays(startOfDay(after), k);
        if (d.getDay() !== s.weekday) continue;
        const [h, mi] = s.start.split(':').map(Number);
        const at = new Date(d); at.setHours(h, mi);
        if (at <= after) continue;
        if (!best || at < best.at) best = { at, start: s.start };
        break;
      }
    }
    return best;
  }

  // A count of days or weeks from now: "5 დღეში", "5 დღის განმავლობაში", "5 დღის ვადა", "5 დღით", "ერთ კვირაში".
  const NUM_WORDS = [['ერთ', 1], ['ორ', 2], ['სამ', 3], ['ოთხ', 4], ['ხუთ', 5], ['ექვს', 6], ['შვიდ', 7], ['რვა', 8], ['ცხრა', 9], ['ათ', 10], ['თოთხმეტ', 14]];
  const numWord = s => /^\d+$/.test(s) ? +s : ((NUM_WORDS.find(([w]) => s.startsWith(w)) || [])[1] || 0);
  const IN_DAYS = new RegExp(`(?<![\\d.:ა-ჰ])(\\d{1,2}|${NUM_WORDS.map(([w]) => w).join('|')})(?:ი|ე)?\\s*(დღ|კვირ)(?:ეში|აში|ის\\s+(?:განმავლობაში|ვადა|ვადით|ვადაში|ფარგლებში)|ით)`, 'g');
  // Uploading or sending something in: with a count of days, a homework even if the word "დავალება" isn't there.
  const UPLOAD = /ატვირთ|გამოგზავნ|გამომიგზავნ|ჩააბარ|გამოაგზავნ/;

  // Returns {date:"YYYY-MM-DD", time:"HH:MM"|null, approx:bool, how:string} or null.
  function findDate(text, sent, schedule) {
    const day0 = startOfDay(sent);
    const hits = [];

    // 2026-12-06
    for (const m of text.matchAll(/(20\d\d)-(\d{1,2})-(\d{1,2})/g))
      hits.push({ i: m.index, d: new Date(+m[1], +m[2] - 1, +m[3]), how: 'iso' });
    // 06.12.2026 or 6/12/2026 or 6/12
    for (const m of text.matchAll(/(?<![\d.])(\d{1,2})[./](\d{1,2})[./](20\d\d|\d\d)(?![\d.])/g)) {
      const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
      hits.push({ i: m.index, d: new Date(y, +m[2] - 1, +m[1]), how: 'numeric' });
    }
    for (const m of text.matchAll(/(?<![\d./])(\d{1,2})\/(\d{1,2})(?![\d/])/g))
      if (+m[2] <= 12 && +m[1] <= 31) hits.push({ i: m.index, d: withYear(+m[1], +m[2] - 1, sent), how: 'numeric' });
    // 6 დეკემბრის / 6-ე დეკემბერს / 6 დეკ.
    const monthRe = new RegExp(`(?<!\\d)(\\d{1,2})(?:-?ე)?\\s*(${MONTHS.join('|')})${L}*`, 'g');
    for (const m of text.matchAll(monthRe)) {
      const day = +m[1];
      if (day >= 1 && day <= 31) hits.push({ i: m.index, d: withYear(day, MONTHS.indexOf(m[2]), sent), how: 'month' });
    }
    // "15 რიცხვში" → the 15th of this month (or next month if that's passed)
    for (const m of text.matchAll(/(?<![\d.:])(\d{1,2})\s*რიცხვ/g)) {
      const day = +m[1];
      if (day < 1 || day > 31) continue;
      let d = new Date(sent.getFullYear(), sent.getMonth(), day);
      if (d < day0) d = new Date(sent.getFullYear(), sent.getMonth() + 1, day);
      hits.push({ i: m.index, d, how: 'day-of-month' });
    }
    // დღეს / ხვალ / ზეგ — whole words only ("სალექციო დღესა" is "on the lecture day", not "today")
    for (const [re, n] of [[/(?<![ა-ჰ])დღეს(?![ა-ჰ])/g, 0], [/(?<![ა-ჰ])ხვალ(?:ინდელ)?/g, 1], [/(?<![ა-ჰ])ზეგ(?![ა-ჰ])/g, 2]])
      for (const m of text.matchAll(re)) hits.push({ i: m.index, d: addDays(day0, n), how: 'relative' });
    // "5 დღეში ატვირთეთ" / "ხუთი დღის განმავლობაში" / "3 დღის ვადა" / "ერთ კვირაში" → counted from when the message was sent.
    for (const m of text.matchAll(IN_DAYS)) {
      const n = numWord(m[1]) * (/^კვირ/.test(m[2]) ? 7 : 1);
      if (n >= 1 && n <= 60) hits.push({ i: m.index, d: addDays(day0, n), how: 'in-days' });
    }
    // ოთხშაბათს / მომავალ პარასკევს
    for (const [name, wd] of WEEKDAYS) {
      const re = new RegExp(`${NOT_L}(მომავალ\\s+|შემდეგ\\s+)?${name}`, 'g');
      for (const m of text.matchAll(re)) {
        let k = (wd - day0.getDay() + 7) % 7 || 7;
        if (m[1] && k < 3) k += 7;
        hits.push({ i: m.index, d: addDays(day0, k), how: 'weekday' });
      }
    }

    // Prefer a hit that isn't in the past; explicit dates ("24 ოქტომბერს") beat weekdays/relative words;
    // among equals, the first one in the text.
    const valid = hits.filter(h => !isNaN(h.d) && h.d >= addDays(day0, -1))
      .sort((a, b) => (EXPLICIT.has(b.how) - EXPLICIT.has(a.how)) || a.i - b.i);
    if (valid.length) {
      const h = valid[0];
      let time = findTime(text);
      // "in 5 days" means by the end of that day, not at a class.
      if (!time && h.how === 'in-days') time = '23:59';
      // No time given, but there's a class that day → it's due at the class.
      if (!time) { const c = (schedule || []).find(s => s.weekday === h.d.getDay()); if (c) time = c.start; }
      return { date: isoDate(h.d), time, approx: false, how: h.how };
    }

    // "შემდეგ ლექციაზე" → next class of this course
    if (/(შემდეგ|მომავალ|მორიგ)\s+(ლექცია|სემინარ|შეხვედრა|პრაქტიკულ)/.test(text)) {
      const c = nextClass(schedule, sent, 0);
      if (c) return { date: isoDate(c.at), time: c.start, approx: false, how: 'next-class' };
    }
    // "მომავალ კვირას" → that course's class next week, else next Monday (approx)
    if (/(მომავალ|შემდეგ)\s+კვირა/.test(text)) {
      const toMon = ((8 - day0.getDay()) % 7) || 7;
      const c = nextClass(schedule, addDays(day0, toMon), 0);
      if (c) return { date: isoDate(c.at), time: c.start, approx: false, how: 'next-week-class' };
      return { date: isoDate(addDays(day0, toMon)), time: null, approx: true, how: 'next-week' };
    }
    // "ამ / მიმდინარე კვირას" → this week's class of this course, else Sunday (approx)
    if (/(ამ|მიმდინარე)\s+კვირ/.test(text)) {
      const c = nextClass(schedule, sent, 0);
      const sunday = addDays(day0, (7 - day0.getDay()) % 7);
      if (c && startOfDay(c.at) <= sunday) return { date: isoDate(c.at), time: c.start, approx: false, how: 'this-week-class' };
      return { date: isoDate(sunday), time: null, approx: true, how: 'this-week' };
    }
    return null;
  }

  // msg: {subject, body, sent: Date}; schedule: classes of the sender's course.
  // Returns null if the message doesn't look like a deadline.
  function extractDeadline(msg, schedule) {
    const text = `${msg.subject}\n${msg.body}`;
    const uploadInDays = UPLOAD.test(text) && new RegExp(IN_DAYS.source).test(text);
    if (!CUE.test(text) || !(ASSESSMENT.test(text) || uploadInDays) || NOT_DEADLINE.test(msg.subject)) return null;
    const when = findDate(text, msg.sent, schedule);
    if (CANCELLED.test(msg.subject) && !(when && EXPLICIT.has(when.how))) return null;
    const type = detectType(text);
    if (!when) {
      // An assessment is announced in the subject but no date given: still worth showing.
      return ASSESSMENT.test(msg.subject)
        ? { type, number: detectNumber(text), points: detectPoints(text), date: null, time: null, approx: true, how: 'none' }
        : null;
    }
    let time = when.time;
    if (!time) time = type === 'homework' ? '23:59' : null;
    return { type, number: detectNumber(text), points: detectPoints(text), date: when.date, time, approx: when.approx, how: when.how };
  }

  // "ქუიზი 01 (min. 4.1, max. 10)" → {name, type, number, min, max}
  function parseScoreName(raw) {
    const name = raw.replace(/\s+/g, ' ').trim();
    if (/უფლება|^სულ$|^კრედიტი$/.test(name)) return null;
    const max = name.match(/max\.\s*([\d.]+)/);
    const min = name.match(/min\.\s*([\d.]+)/);
    const label = name.replace(/\s*\(.*\)\s*$/, '');
    let type = detectType(label);
    if (/განმეორებით/.test(label)) type = 'retake';
    const num = label.match(/(\d{1,2})\s*$/);
    return { name: label, type, number: num ? +num[1] : null, min: min ? +min[1] : null, max: max ? +max[1] : null };
  }

  // "11:00 - 11:50" → "11:00"
  const classStart = s => (s.match(/(\d{1,2}:\d{2})/) || [])[1] || null;
  const WEEKDAY_NAMES = { 'ორშაბათი': 1, 'სამშაბათი': 2, 'ოთხშაბათი': 3, 'ხუთშაბათი': 4, 'პარასკევი': 5, 'შაბათი': 6, 'კვირა': 0 };

  const api = { detectType, detectNumber, findTime, findDate, extractDeadline, parseScoreName, classStart, WEEKDAY_NAMES, isoDate };
  if (typeof module !== 'undefined') module.exports = api; else root.BTUParse = api;
})(typeof self !== 'undefined' ? self : globalThis);
