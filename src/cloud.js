// The student's Classroom data on the Klasrumi server, so klasrumi.pages.dev can show it on any computer or phone.
// Stored without duplicates: everything that's the same for many students (a course's name, materials and group
// list; a lecturer's name and e-mail; a message sent to a whole group; a group's timetable) is cut into pieces that
// are stored once, under the SHA-256 of their content. Each student's own record keeps only what's theirs
// (grades, group, deadlines, which messages they got) plus the hashes of the shared pieces it uses.
// split(data) → { doc, blobs: { hash: json } } (extension, before upload); join(doc, blobs) → data (website).
(function (root) {
  const enc = new TextEncoder();
  async function sha(s) {
    const d = await crypto.subtle.digest('SHA-256', enc.encode(s));
    return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  // Same content → same text → same hash, whoever uploads it: keys in a fixed order.
  const stable = v => Array.isArray(v) ? '[' + v.map(stable).join(',') + ']'
    : v && typeof v === 'object' ? '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}'
    : JSON.stringify(v ?? null);

  async function split(data) {
    const blobs = {};
    const put = async v => { const s = stable(v); const h = await sha(s); blobs[h] = s; return h; };
    const courses = [];
    for (const c of data.courses || []) {
      const { components, total, finalAllowed, group, lecturer, classes, groups, ...rest } = c;
      courses.push({
        // The course as everyone sees it, and its groups (without which one is mine).
        info: await put(rest),
        groups: await put((groups || []).map(({ mine, ...g }) => g)),
        mine: (groups || []).filter(g => g.mine).map(g => g.group),
        classes: await put(classes || []),
        components, total, finalAllowed, group, lecturer,
      });
    }
    const messages = [];
    for (const m of Object.values(data.messages || {})) {
      const { id, url, ...rest } = m;
      messages.push({ id, url, ref: await put(rest) });
    }
    const people = [];
    for (const name of new Set([...Object.keys(data.emails || {}), ...Object.keys(data.namesEn || {})]))
      people.push(await put({ name, email: (data.emails || {})[name] || null, en: (data.namesEn || {})[name] || null }));
    const doc = { v: 1, semester: data.semester, semesterStart: data.semesterStart || null, syncedAt: data.syncedAt, fullSyncedAt: data.fullSyncedAt || null,
      courses, messages, people, deadlines: data.deadlines || [], ...(data.card ? { card: data.card } : {}), ...(data.google ? { google: data.google } : {}) };
    return { doc, blobs };
  }

  function join(doc, blobs) {
    const get = h => { const s = blobs[h]; return s == null ? null : JSON.parse(s); };
    const courses = (doc.courses || []).map(p => {
      const info = get(p.info) || {}, mine = new Set(p.mine || []);
      return { ...info, components: p.components || [], total: p.total ?? null, finalAllowed: p.finalAllowed ?? null, group: p.group || null, lecturer: p.lecturer || null,
        groups: (get(p.groups) || []).map(g => ({ ...g, mine: mine.has(g.group) })), classes: get(p.classes) || [] };
    });
    const messages = {};
    for (const m of doc.messages || []) { const r = get(m.ref); if (r) messages[m.id] = { ...r, id: m.id, url: m.url }; }
    const emails = {}, namesEn = {};
    for (const h of doc.people || []) { const p = get(h); if (!p) continue; if (p.email) emails[p.name] = p.email; if (p.en) namesEn[p.name] = p.en; }
    return { semester: doc.semester, semesterStart: doc.semesterStart, syncedAt: doc.syncedAt, fullSyncedAt: doc.fullSyncedAt, courses, card: doc.card || null, google: doc.google || null, emails, namesEn, deadlines: doc.deadlines || [], messages };
  }

  // Every shared piece a record uses (the server checks the student only reads pieces their own record names).
  const refs = doc => [...(doc.courses || []).flatMap(c => [c.info, c.groups, c.classes]), ...(doc.messages || []).map(m => m.ref), ...(doc.people || [])];

  root.KlasrumiCloud = { split, join, refs, sha, stable };
})(typeof self !== 'undefined' ? self : globalThis);
