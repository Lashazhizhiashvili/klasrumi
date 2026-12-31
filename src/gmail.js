// Optional Gmail reminders: new assignments are also e-mailed from the student's own Gmail to themselves,
// so they reach the phone. Off until the student turns it on in the app.
// Google access: send mail + know the address (scopes below). It can't read anyone's mail.
// The access token is kept only in chrome.storage.session (memory; gone when the browser closes).
// Used by the app page (sign-in, test e-mail) and the background (sending).
(function (root) {
  const CFG = root.KLASRUMI_CONFIG || {};
  const SCOPES = 'openid email https://www.googleapis.com/auth/gmail.send';
  const hasChrome = typeof chrome !== 'undefined' && !!chrome.storage;
  const configured = () => !!CFG.googleClientId && hasChrome;
  const randomState = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  const EMAIL_RE = /^[^@\s<>"',;:\\]+@[^@\s<>"',;:\\]+\.[a-z]{2,}$/i;

  function authUrl({ interactive, email, state }) {
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    const q = {
      client_id: CFG.googleClientId, response_type: 'token', redirect_uri: chrome.identity.getRedirectURL(),
      scope: SCOPES, state, include_granted_scopes: 'true', prompt: interactive ? 'select_account' : 'none',
    };
    if (interactive) q.hd = 'btu.edu.ge'; // Google shows BTU accounts only; dashboard.js checks the one that was picked
    if (email) q.login_hint = email;
    u.search = new URLSearchParams(q);
    return u.href;
  }

  // A Gmail access token. interactive: show Google's window (first time, or to reconnect);
  // otherwise ask Google quietly, which works while the browser is signed in to that Google account.
  async function getToken({ interactive = false, email } = {}) {
    if (!configured()) throw new Error('not-configured');
    if (!interactive) {
      const { gmailToken } = await chrome.storage.session.get('gmailToken');
      if (gmailToken && gmailToken.exp - Date.now() > 2 * 60 * 1000) return gmailToken.token;
    }
    if (!chrome.identity || !chrome.identity.launchWebAuthFlow) throw new Error('no-permission');
    const state = randomState();
    const back = await chrome.identity.launchWebAuthFlow({ url: authUrl({ interactive, email, state }), interactive });
    const p = new URLSearchParams(new URL(back).hash.slice(1));
    if (p.get('error')) throw new Error(p.get('error'));
    if (p.get('state') !== state || !p.get('access_token')) throw new Error('bad-response');
    const token = p.get('access_token');
    await chrome.storage.session.set({ gmailToken: { token, exp: Date.now() + (+p.get('expires_in') || 3600) * 1000 } });
    return token;
  }

  async function whoAmI(token) {
    const r = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) throw new Error('userinfo ' + r.status);
    const email = (await r.json()).email;
    if (!EMAIL_RE.test(email || '')) throw new Error('no-email');
    return email;
  }

  // ---- the e-mail ----
  const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
  const utf8b64 = s => b64(new TextEncoder().encode(s));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = u => /^https:\/\//i.test(String(u || '')) ? String(u) : '';

  // rows: [{ kind, title, course, when, url }] (plain text; escaped here)
  // A red square first, so these stand out in the inbox list.
  function subject(rows, en) {
    if (rows.length === 1) return `🟥 ${rows[0].kind}: ${rows[0].title}`;
    return '🟥 ' + (en ? `${rows.length} deadlines` : `${rows.length} დედლაინი`) + ': ' + rows.map(r => r.title).filter(Boolean).slice(0, 3).join(', ');
  }
  function html(rows, en) {
    const open = en ? 'Open in Classroom' : 'გახსენი Classroom-ში';
    return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#16181d;max-width:560px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 16px"><tr><td style="background:#D92D3A;color:#ffffff;padding:18px 20px;border-radius:8px">
<div style="font-size:13px;font-weight:bold;opacity:.9">${en ? 'Klasrumi' : 'კლასრუმი'}</div>
<div style="font-size:22px;font-weight:bold;line-height:1.3;margin-top:4px">${rows.length === 1 ? esc(rows[0].kind) : (en ? `${rows.length} deadlines` : `${rows.length} დედლაინი`)}</div>
</td></tr></table>
${rows.map(r => `<div style="border-left:4px solid #D92D3A;background:#fdecee;padding:10px 14px;margin:0 0 12px">
<div style="font-size:13px;color:#5c6370">${esc(r.kind)}${r.course ? ' · ' + esc(r.course) : ''}</div>
<div style="font-size:17px;font-weight:bold;margin:2px 0 4px">${esc(r.title)}</div>
<div>${esc(r.when)}</div>${safeUrl(r.url) ? `<div style="margin-top:6px"><a href="${esc(safeUrl(r.url))}" style="color:#B42331;font-weight:bold">${open}</a></div>` : ''}
</div>`).join('')}
<p style="font-size:12px;color:#8a8f98;margin-top:18px">${en ? 'Sent by the Klasrumi extension from your own Gmail to yourself. Turn it off with the Notifications button in Klasrumi.' : 'გამოგზავნილია კლასრუმის მიერ შენივე Gmail-იდან შენსავე მისამართზე. გამოსართავად: ღილაკი „ნოტიფიკაციები“ კლასრუმში.'}</p>
</div>`;
  }
  function raw(to, subj, body) {
    if (!EMAIL_RE.test(to)) throw new Error('bad-address');
    const lines = [`To: ${to}`, `Subject: =?UTF-8?B?${utf8b64(subj)}?=`, 'MIME-Version: 1.0',
      'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', utf8b64(body).replace(/.{76}/g, '$&\r\n')];
    return utf8b64(lines.join('\r\n')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function send(token, to, rows, en) {
    const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw: raw(to, subject(rows, en), html(rows, en)) }),
    });
    if (r.status === 401 || r.status === 403) { await chrome.storage.session.remove('gmailToken'); throw new Error('auth'); }
    if (!r.ok) throw new Error('send ' + r.status);
  }

  // Turning it off: forget the token and tell Google to cancel it.
  async function revoke() {
    const { gmailToken } = await chrome.storage.session.get('gmailToken');
    await chrome.storage.session.remove('gmailToken');
    if (gmailToken) await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'token=' + encodeURIComponent(gmailToken.token),
    }).catch(() => {});
  }

  root.KlasrumiGmail = { configured, getToken, whoAmI, send, revoke, subject, html, raw, EMAIL_RE };
})(typeof self !== 'undefined' ? self : globalThis);
