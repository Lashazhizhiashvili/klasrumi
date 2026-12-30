// Whose data is this? The Classroom account and the Klasrumi account must be the same person: on a shared computer
// the next student may sign in to Classroom while the last one is still signed in to Klasrumi.
// An owner is { email, name }, read from the student's own Classroom profile page (sync.js, getOwner).
// Not sure whose it is → nothing is uploaded.
(function (root) {
  const low = s => String(s || '').trim().toLowerCase();
  // Cloudflare hides e-mail addresses on the page: first byte is the key, the rest is XOR-ed with it.
  const cfDecode = h => { const k = parseInt(h.slice(0, 2), 16); let s = ''; for (let i = 2; i < h.length; i += 2) s += String.fromCharCode(parseInt(h.substr(i, 2), 16) ^ k); return s; };

  // The BTU address on a profile page. More than one, or none: null (better no answer than a wrong one).
  function btuEmail(html) {
    const found = [...String(html).matchAll(/(?:data-cfemail="|email-protection#)([0-9a-f]{6,})/gi)].map(m => cfDecode(m[1]));
    found.push(...(String(html).match(/[\w.+-]+@btu\.edu\.ge\b/gi) || []));
    const btu = [...new Set(found.map(low).filter(e => /^[\w.+-]+@btu\.edu\.ge$/.test(e)))];
    return btu.length === 1 ? btu[0] : null;
  }

  const same = (a, b) => !!(a && b && a.email && b.email && low(a.email) === low(b.email));
  // May this session's account receive data read by this owner?
  const mayUpload = (owner, sessionEmail) => same(owner, { email: sessionEmail });

  // A refresh finished: what to store, and what must go first because it belongs to someone else.
  // s: { btuOwner, boardSession, boardHint, btuUser, btuUserAt, btuUserBy, btuGmail } as stored now.
  function onSave(data, s) {
    const owner = data.owner || null, set = { btuData: data, btuSyncError: null }, remove = [];
    if (!owner) return { set, remove };
    set.btuOwner = owner;
    if (s.btuOwner && !same(s.btuOwner, owner)) {
      // Another student: the last one's notes and marks are put aside and come back with them.
      const by = { ...(s.btuUserBy || {}) }, mine = by[low(owner.email)];
      if (s.btuUser) by[low(s.btuOwner.email)] = { user: s.btuUser, at: s.btuUserAt || 0 };
      delete by[low(owner.email)];
      set.btuUserBy = by;
      if (mine) { set.btuUser = mine.user; set.btuUserAt = mine.at; } else remove.push('btuUser', 'btuUserAt');
      remove.push('btuAnnounced', 'btuLect', 'btuLectSeen', 'btuRemindSent', 'btuNotify', 'btuNotifyAsked', 'btuGClass'); // the new student is asked about notifications anew
      // Reminders must not go to the last student's Gmail.
      if (s.btuGmail && s.btuGmail.on) set.btuGmail = { ...s.btuGmail, on: false, pending: [], error: null };
    }
    if (s.boardSession && !mayUpload(owner, s.boardSession.email || s.boardHint)) {
      remove.push('boardSession');
      set.btuCloud = { at: null, err: 'other-account' };
    }
    return { set, remove };
  }

  root.KlasrumiOwner = { btuEmail, cfDecode, same, mayUpload, onSave };
  if (typeof module !== 'undefined') module.exports = root.KlasrumiOwner;
})(typeof self !== 'undefined' ? self : globalThis);
