// Subject chats and private messages, the same code for students (dashboard.js) and lecturers (site/lecturer.html).
// The server side, with every route, is server/src/class.js.
//   #/chat · #/chat/<course>                       one group chat per subject (students only), its members on the right
//   #/chat/dm/<course>                             a lecturer's private messages to me
//   #/students · #/students/<course>/<uid>         the lecturer's students, and writing to one of them
// (Class pages with posts were here until 2026-12-30; the server still keeps them.)
// KLClass.open(el, ctx) draws whatever the address says; KLClass.close() stops its timers.
// What has been loaded once stays in S: going back to a chat shows it at once, and only what is new is asked for.
// ctx: { who, sem, call(method, path, body), L, en(), esc, errText(e), toast, copy(text), idToken(), course(id, name), person(name), onUnread(n), signedOut() }
(function (root) {
  const DAY = 864e5;
  let C, el, key = '', seq = 0, timers = [], cleanup = null, S = { of: null };
  const L = (a, b) => C.L(a, b), esc = s => C.esc(s);
  const MON = [['იან', 'Jan'], ['თებ', 'Feb'], ['მარ', 'Mar'], ['აპრ', 'Apr'], ['მაი', 'May'], ['ივნ', 'Jun'], ['ივლ', 'Jul'], ['აგვ', 'Aug'], ['სექ', 'Sep'], ['ოქტ', 'Oct'], ['ნოე', 'Nov'], ['დეკ', 'Dec']];
  const ERR = {
    'bad-text': ['ტექსტი ცარიელია ან ძალიან გრძელია.', 'The text is empty or too long.'],
    'not-your-course': ['ეს საგანი შენს საგნებში არ არის.', 'This isn’t one of your courses.'],
    'no-thread': ['აქ მიწერა მაშინ შეგიძლია, როცა ლექტორი პირველი მოგწერს.', 'You can write here once your lecturer has written to you.'],
    'no-student': ['ეს სტუდენტი შენს საგანზე აღარ არის.', 'This student is no longer in your course.'],
    'not-found': ['ეს გვერდი ჯერ არ მუშაობს. მალე ჩაირთვება.', 'This page isn’t switched on yet. It’s coming soon.'],
    'wrong-account': ['ეს სხვა ანგარიშია. აირჩიე ის, რომლითაც შესული ხარ.', 'That’s another account. Pick the one you are signed in with.'],
    'popup-blocked': ['ბრაუზერმა Google-ის ფანჯარა დაბლოკა. დაუშვი და სცადე ისევ.', 'The browser blocked Google’s window. Allow it and try again.'],
  };
  const errText = e => { const m = ERR[e && e.message]; return m ? L(m[0], m[1]) : C.errText(e); };
  const course = (id, name) => esc(C.course ? C.course(id, name) : name || id);
  const nameIn = n => C.person ? C.person(n) : n, person = n => esc(nameIn(n));
  const linkify = s => esc(s).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)\]]/g, u => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
  // Dates are Tbilisi's, whatever clock the computer has.
  const tb = t => new Date(t + 4 * 36e5).toISOString();
  const dayOf = iso => { const n = Math.round((Date.parse(iso) - Date.parse(tb(Date.now()).slice(0, 10))) / DAY); return n === 0 ? L('დღეს', 'Today') : n === -1 ? L('გუშინ', 'Yesterday') : `${+iso.slice(8)} ${L(...MON[+iso.slice(5, 7) - 1])}`; };
  const qs = o => '?' + new URLSearchParams(o);
  const enc = encodeURIComponent;

  const say = (box, e) => { const p = box.querySelector('.kl-err'); if (p) { p.hidden = !e; p.textContent = e ? errText(e) : ''; } };
  const ERRP = '<p class="kl-err" role="alert" hidden></p>';
  const back = (href, text) => `<a class="back" href="${href}"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>${text}</a>`;
  // A button works once at a time, and says what went wrong next to it.
  async function run(btn, box, f) {
    if (btn && btn.disabled) return;
    if (btn) btn.disabled = true; say(box, null);
    try { await f(); } catch (e) { if (e.status === 401) return out(); say(box, e); } finally { if (btn) btn.disabled = false; }
  }
  const out = () => { S = { of: null }; C.signedOut(); };
  // The pink line at the top of the page while p is on its way.
  let bars = 0;
  const bar = p => { const k = 'chat' + ++bars; KlMotion.bar(k, true); return p.finally(() => KlMotion.bar(k, false)); };

  function close() { seq++; key = ''; timers.forEach(clearTimeout); timers = []; if (cleanup) cleanup(); cleanup = null; }
  function open(where, ctx) {
    const parts = (location.hash || '').replace(/^#\/?/, '').split('/').map(decodeURIComponent);
    C = ctx;
    const k = JSON.stringify([parts, ctx.en(), ctx.sem, ctx.who]);
    if (k === key && where === el && el.querySelector('[data-kl]')) return;
    close(); key = k; el = where;
    // Someone else's account or another semester: nothing of the last one may show.
    const of = JSON.stringify([ctx.who, ctx.sem]);
    if (S.of !== of) { S = { of, list: null, at: 0, threads: new Map(), people: new Map() }; el.innerHTML = ''; }
    return parts[0] === 'students' ? students(parts[1], parts[2]) : chat(parts[1], parts[2]);
  }

  // ---------- one open conversation ----------
  // o: { id (its place in S), head, path, q, body (sent with each message), report, people (course), empty, onMsg(m) }
  function thread(r, box, o) {
    const my = seq, t = S.threads.get(o.id) || { msgs: null, more: false, draft: '' }; S.threads.set(o.id, t);
    let quietSince = Date.now(), busy = false;
    box.innerHTML = `<header>${o.head}${o.people ? `<button class="btn-line kl-pb" type="button" data-do="people" aria-expanded="false">${L('წევრები', 'Members')}</button>` : ''}</header>
      <div class="kl-msgs" role="log" aria-live="polite" tabindex="0"></div>${ERRP}
      <form class="kl-send"><textarea rows="1" maxlength="${o.report ? 1000 : 2000}" aria-label="${esc(L('მესიჯი', 'Message'))}" placeholder="${esc(L('დაწერე მესიჯი', 'Write a message'))}"></textarea><button class="btn-main" type="submit">${L('გაგზავნა', 'Send')}</button></form>`;
    const log = box.querySelector('.kl-msgs'), ta = box.querySelector('textarea'), kind = o.report ? '/chat' : '/dm';
    const drawMsgs = stick => {
      if (my !== seq) return;
      const end = log.scrollHeight - log.scrollTop - log.clientHeight < 80, from = log.scrollHeight - log.scrollTop;
      let day = '', who = null;
      log.innerHTML = (t.more ? `<button class="kl-txt" type="button" data-do="older">${L('ძველი მესიჯები', 'Older messages')}</button>` : '') + (t.msgs.length ? t.msgs.map(m => {
        const d = tb(m.created).slice(0, 10), nd = d !== day, first = nd || who !== m.uid; day = d; who = m.uid;
        return `${nd ? `<p class="kl-day">${dayOf(d)}</p>` : ''}<div class="kl-m${m.mine ? ' mine' : ''}">${first && !m.mine && m.name ? `<b>${person(m.name)}</b>` : ''}<p>${linkify(m.text)}</p><span><time>${tb(m.created).slice(11, 16)}</time>${m.mine || o.report ? `<button class="kl-txt" type="button" data-do="${m.mine ? 'del' : 'report'}" data-id="${m.id}">${m.mine ? L('წაშლა', 'Delete') : L('დარეპორტება', 'Report')}</button>` : ''}</span></div>`;
      }).join('') : `<p class="kl-pick">${o.empty}</p>`);
      log.scrollTop = stick === 'keep' ? log.scrollHeight - from : end || stick === 'end' ? log.scrollHeight : log.scrollTop;
    };
    const add = l => { const have = new Set((t.msgs || []).map(m => m.id)), n = l.filter(m => !have.has(m.id)); t.msgs = [...(t.msgs || []), ...n].sort((a, b) => a.id - b.id); return n.length; };
    // The first time everything, later only what came after the last message here (and what was deleted meanwhile).
    const poll = async () => {
      if (my !== seq || busy) return; busy = true;
      try {
        const first = !t.msgs, j = await C.call('GET', o.path + qs({ ...o.q, ...(first ? {} : { after: t.msgs.length ? t.msgs[t.msgs.length - 1].id : 0 }) }));
        if (first || (j.more && t.msgs.length)) { t.msgs = []; t.more = j.more; } // so much new that some may be missing between: start from the newest
        else if (j.more) t.more = true;
        const n = add(j.msgs), gone = new Set(j.gone), was = t.msgs.length; t.msgs = t.msgs.filter(m => !gone.has(m.id));
        if (my !== seq) return;
        if (n) quietSince = Date.now();
        if (first || n || t.msgs.length !== was) drawMsgs(first ? 'end' : '');
        say(box, null);
      } catch (e) { if (my !== seq) return; if (e.status === 401) return out(); if (!t.msgs) say(box, e); } finally { busy = false; }
    };
    // Quick while people are writing, slower when it goes quiet, nothing while the page is hidden.
    const loop = () => { if (my !== seq) return; const q = Date.now() - quietSince; timers = [setTimeout(async () => { if (!document.hidden) await poll(); loop(); }, q < 6e4 ? 5000 : q < 3e5 ? 15000 : 30000)]; };
    const seen = () => { if (!document.hidden) { quietSince = Date.now(); poll(); } };
    document.addEventListener('visibilitychange', seen); const before = cleanup; cleanup = () => { before && before(); document.removeEventListener('visibilitychange', seen); };
    const grow = () => { ta.style.height = ''; ta.style.height = Math.min(ta.scrollHeight + 2, 160) + 'px'; };
    const send = () => {
      const text = ta.value.trim(); if (!text) return;
      run(box.querySelector('[type=submit]'), box, async () => {
        const j = await C.call('POST', kind, { sem: C.sem, ...o.body, text }); if (t.msgs) add([j.msg]); t.draft = '';
        o.onMsg({ mine: true, name: '', text }, my === seq); if (my !== seq) return;
        ta.value = ''; ta.style.height = ''; quietSince = Date.now(); if (t.msgs) drawMsgs('end'); ta.focus();
      });
    };
    box.querySelector('form').onsubmit = e => { e.preventDefault(); send(); };
    ta.oninput = () => { t.draft = ta.value; grow(); };
    ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer:coarse)').matches) { e.preventDefault(); send(); } };
    box.onclick = e => {
      const b = e.target.closest('[data-do]'); if (!b) return; const n = +b.dataset.id;
      if (b.dataset.do === 'older') run(b, box, async () => { const j = await bar(C.call('GET', o.path + qs({ ...o.q, before: t.msgs[0].id }))); t.more = j.more; add(j.msgs); drawMsgs('keep'); });
      if (b.dataset.do === 'del' && confirm(L('წავშალო ეს მესიჯი?', 'Delete this message?'))) run(b, box, async () => { await C.call('DELETE', kind + '/' + n); t.msgs = t.msgs.filter(m => m.id !== n); drawMsgs('keep'); });
      if (b.dataset.do === 'report' && confirm(L('გავუგზავნო ეს მესიჯი კლასრუმის ავტორს შესამოწმებლად?', 'Send this message to Klasrumi’s developer to check?'))) run(b, box, async () => { await C.call('POST', `/chat/${n}/report`, {}); C.toast(L('გაიგზავნა', 'Reported')); });
      if (b.dataset.do === 'people') b.setAttribute('aria-expanded', String(r.classList.toggle('ppl')));
    };
    if (t.draft) { ta.value = t.draft; grow(); }
    if (t.msgs) drawMsgs('end');
    bar(poll()).then(loop);
    if (o.people) people(r, o.people);
  }

  // ---------- a subject's members ----------
  // Everyone in this chat, me first. Pressing someone copies their BTU address; nobody's is here before they were told that classmates see it (gate, and the sign-in pages).
  function people(r, id) {
    const my = seq, side = r.querySelector('.kl-side');
    const show = p => {
      const li = x => {
        const n = person(x.name) + (x.mine ? ` <small>(${L('შენ', 'you')})</small>` : '');
        return `<li>${x.mail ? `<button class="kl-who" type="button" data-copy="${esc(x.mail)}" title="${esc(L('კოპირება', 'Copy'))}"><b>${n}</b><span>${esc(x.mail)}</span></button>` : `<b>${n}</b>`}</li>`; };
      const list = [...p].sort((a, b) => !!b.mine - !!a.mine || nameIn(a.name).localeCompare(nameIn(b.name), C.en() ? 'en' : 'ka'));
      side.innerHTML = `<h2>${L('წევრები', 'Members')} <small>${p.length}</small></h2>${ERRP}<ul>${list.map(li).join('')}</ul>`;
    };
    const load = async () => { const p = (await C.call('GET', `/chat/${enc(id)}/people` + qs({ sem: C.sem }))).people; S.people.set(id, { p, at: Date.now() }); if (my === seq) show(p); };
    side.onclick = e => { const b = e.target.closest('[data-copy]'); if (b) C.copy(b.dataset.copy).then(ok => C.toast(ok ? L('დაკოპირდა', 'Copied') : L('ვერ დაკოპირდა', 'Could not copy'))); };
    const had = S.people.get(id);
    if (had) show(had.p); else side.innerHTML = `<h2>${L('წევრები', 'Members')}</h2>${ERRP}`;
    if (!had || Date.now() - had.at > 5 * 60 * 1000) bar(load()).catch(e => { if (my === seq && !had) say(side, e); });
  }

  // Signed in before addresses were shown to classmates (or by itself, without a word about it): said once, before the
  // first chat. Google then confirms the address; until now the server didn't keep it.
  function gate(r, box, top) {
    r.classList.remove('has-side');
    box.innerHTML = `<header>${top}</header><div class="kl-pick kl-gate"><p>${L('ჩატში ჯგუფელები შენს სახელსა და BTU-ს მეილს ხედავენ.', 'In chats your classmates see your name and BTU e-mail.')}</p><button class="btn-main" type="button">${L('ჩატში შესვლა', 'Open the chat')}</button>${ERRP}</div>`;
    const b = box.querySelector('.btn-main');
    b.onclick = () => run(b, box, async () => {
      let idToken; try { idToken = await C.idToken(); } catch (x) { if (/cancel|closed|did not approve/i.test(x.message)) return; throw x; }
      await bar(C.call('PUT', '/me/mail', { idToken })); if (S.list) S.list.mail = true; S.people.clear(); key = ''; open(el, C);
    });
  }

  // ---------- the list on the left ----------
  // The page's frame. It stays where it is from one conversation to the next; only the open one changes.
  function frame(kind, title, inside, more = '') {
    const k = kind + C.en();
    let r = el.querySelector('.kl-chat');
    if (!r || r.dataset.k !== k) {
      el.innerHTML = `<div class="kl" data-kl><div class="kl-chat" data-k="${k}"><nav class="kl-rooms" aria-label="${esc(title)}"><h1>${title}</h1>${more}<div class="kl-rl"></div></nav><section class="kl-room"></section><aside class="kl-side"></aside></div></div>`;
      r = el.querySelector('.kl-chat');
    }
    r.classList.toggle('in', !!inside); r.classList.remove('ppl');
    r.classList.toggle('has-side', kind === 'chat' && !!inside && inside !== 'dm');
    r.querySelector('.kl-side').innerHTML = ''; r.querySelector('.kl-room').innerHTML = '';
    return r;
  }
  const lineTo = (href, cur, name, sub, unread) => `<a href="${href}"${cur ? ' aria-current="page"' : ''}><b>${name}</b><span>${sub}</span>${unread ? `<i aria-label="${esc(L('წაუკითხავი', 'unread'))}">${unread > 20 ? '20+' : unread}</i>` : ''}</a>`;

  // Shows the list as it was and asks for a newer one; waits only when there is none yet, or when what was opened
  // isn't in it. show() draws the list, put() opens the conversation and returns false when it isn't there.
  async function board(list, path, show, put) {
    const my = seq, load = async () => { const j = await C.call('GET', path + qs({ sem: C.sem })); if (my !== seq) return; S.list = j; S.at = Date.now(); show(); };
    const t = setInterval(() => { if (!document.hidden) load().catch(() => {}); }, 60 * 1000); cleanup = () => clearInterval(t);
    if (S.list) { show(); if (put(false)) { if (Date.now() - S.at > 10 * 1000) load().catch(() => {}); return; } }
    try { await bar(load()); } catch (e) {
      if (my !== seq) return; if (e.status === 401) return out();
      list.innerHTML = `<p class="kl-err" role="alert">${esc(errText(e))}</p><p><button class="btn-line" type="button">${L('ხელახლა ცდა', 'Try again')}</button></p>`;
      list.querySelector('button').onclick = () => { key = ''; open(el, C); }; return;
    }
    if (my === seq) put(true);
  }

  // The student's side: private messages from lecturers (#/chat/dm/<course>), then one chat per subject.
  function chat(id, dm) {
    const r = frame('chat', L('ჩატი', 'Chat'), id), list = r.querySelector('.kl-rl'), box = r.querySelector('.kl-room'), isDm = id === 'dm';
    const mine = () => isDm ? (S.list.direct || []).find(x => x.course === dm) : S.list.chats.find(x => x.course === id);
    const show = () => {
      const rooms = S.list.chats, direct = S.list.direct || [], open = id && mine(); if (open) open.unread = 0;
      list.innerHTML = direct.map(x => lineTo(`#/chat/dm/${enc(x.course)}`, x === open, `<span class="lec">${person(x.lecturer)}</span>`, `${course(x.course, x.name)}: ${esc(x.last.text)}`, x.unread)).join('')
        + (rooms.length ? rooms.map(x => lineTo(`#/chat/${enc(x.course)}`, x === open, course(x.course, x.name), x.last ? `${x.last.mine ? L('შენ', 'You') : person(x.last.name.split(' ')[0])}: ${esc(x.last.text)}` : L('ჯერ არავის დაუწერია', 'Nobody has written yet'), x.unread)).join('')
        : `<p class="hint">${L('ჩატები გამოჩნდება, როცა შენი საგნები Classroom-დან წამოვა.', 'Chats show up once your courses arrive from Classroom.')}</p>`);
      C.onUnread && C.onUnread([...rooms, ...direct].reduce((s, x) => s + x.unread, 0));
    };
    board(list, '/chat', show, last => {
      if (!id) { box.innerHTML = S.list.chats.length ? `<p class="kl-pick">${L('აირჩიე საგანი. ჩატში ამ საგნის ყველა ჯგუფის სტუდენტია.', 'Pick a subject. Its chat has the students of every group.')}</p>` : ''; return true; }
      const me = mine(), top = back('#/chat', L('ჩატები', 'Chats'));
      if (!me) { if (last) { r.classList.remove('has-side'); box.innerHTML = `<header>${top}</header><p class="kl-err">${esc(errText({ message: isDm ? 'no-thread' : 'not-your-course' }))}</p>`; } return false; }
      const onMsg = (m, here) => { const x = isDm ? (S.list.direct || []).find(y => y.course === dm) : S.list.chats.find(y => y.course === id); if (x) x.last = m; if (here) show(); };
      if (isDm) thread(r, box, { id: 'dm/' + dm, head: `${top}<h2><span class="lec">${person(me.lecturer)}</span> <small>${course(dm, me.name)}</small></h2>`, path: `/dm/${enc(dm)}`, q: { sem: C.sem }, body: { course: dm }, empty: '', onMsg });
      else if (S.list.mail === false) gate(r, box, top);
      else thread(r, box, { id: 'chat/' + id, head: `${top}<h2>${course(id, me.name)}</h2>`, path: `/chat/${enc(id)}`, q: { sem: C.sem }, body: { course: id }, report: true, people: id, empty: L('აქ ჯერ არაფერია. დაწერე პირველი!', 'Nothing here yet. Write the first message!'), onMsg });
      return true;
    });
  }

  // The lecturer's side: the students of each of their subjects, and a private conversation with any of them.
  function students(cid, uid) {
    const r = frame('students', L('სტუდენტები', 'Students'), uid, `<input type="search" class="kl-find" aria-label="${esc(L('სტუდენტის ძებნა', 'Find a student'))}" placeholder="${esc(L('ძებნა', 'Search'))}">`), list = r.querySelector('.kl-rl'), box = r.querySelector('.kl-room'), find = r.querySelector('.kl-find');
    const mine = () => { const c = S.list.classes.find(x => x.course === cid), s = c && c.students.find(x => x.uid === +uid); return s && { c, s }; };
    const show = () => {
      const cls = S.list.classes, open = uid && mine(), f = find.value.trim().toLowerCase(), has = s => !f || s.name.toLowerCase().includes(f) || person(s.name).toLowerCase().includes(f);
      if (open) open.s.unread = 0;
      list.innerHTML = cls.length ? cls.map(c => { const l = c.students.filter(has); return f && !l.length ? '' : `<h2>${course(c.course, c.name)} <small>${c.students.length}</small></h2>${l.length ? l.map(s => lineTo(`#/students/${enc(c.course)}/${s.uid}`, open && s === open.s, person(s.name), s.last ? `${s.last.mine ? L('შენ', 'You') + ': ' : ''}${esc(s.last.text)}` : s.group ? `${L('ჯგუფი', 'Group')} ${esc(s.group)}` : '', s.unread)).join('')
        : `<p class="hint">${L('სტუდენტი აქ თავისით გამოჩნდება, როცა კლასრუმში შევა.', 'Students appear here by themselves once they sign in to Klasrumi.')}</p>`}`; }).join('') || `<p class="hint">${L('ვერავინ მოიძებნა.', 'Nobody found.')}</p>`
        : `<p class="hint">${L('შენი კურსები ჯერ არ ჩანს. გახსენი Classroom-ში შენი კურსების გვერდი კლასრუმის გაფართოებით და დააჭირე ვარდისფერ ღილაკს.', 'Your courses don’t show yet. Open your course list in Classroom with the Klasrumi extension and press the pink button.')}</p>`;
      C.onUnread && C.onUnread(cls.flatMap(c => c.students).reduce((s, x) => s + x.unread, 0));
    };
    find.oninput = () => { if (S.list) show(); };
    board(list, '/dm', show, last => {
      if (!uid) { box.innerHTML = S.list.classes.some(c => c.students.length) ? `<p class="kl-pick">${L('აირჩიე სტუდენტი და მისწერე. მესიჯს მხოლოდ ის დაინახავს.', 'Pick a student and write to them. Only they will see it.')}</p>` : ''; return true; }
      const me = mine(), top = back('#/students', L('სტუდენტები', 'Students'));
      if (!me) { if (last) box.innerHTML = `<header>${top}</header><p class="kl-err">${esc(errText({ message: 'no-student' }))}</p>`; return false; }
      const { c, s } = me, cur = list.querySelector('[aria-current]'); if (cur) cur.scrollIntoView({ block: 'nearest' });
      thread(r, box, { id: `dm/${cid}/${uid}`, head: `${top}<h2>${person(s.name)} <small>${course(cid, c.name)}${s.group ? `, ${L('ჯგუფი', 'group')} ${esc(s.group)}` : ''}</small></h2>`, path: `/dm/${enc(cid)}`, q: { sem: C.sem, uid }, body: { course: cid, uid: +uid }, empty: L('ჯერ არაფერი მიგიწერია. მესიჯს მხოლოდ ეს სტუდენტი დაინახავს.', 'You haven’t written yet. Only this student will see your messages.'), onMsg: (m, here) => { const x = mine(); if (x) x.s.last = m; if (here) show(); } });
      return true;
    });
  }

  root.KLClass = { open, close, has: tab => tab === 'chat', at: where => where === el && !!where && !!where.querySelector('[data-kl]') };
})(typeof self !== 'undefined' ? self : globalThis);
