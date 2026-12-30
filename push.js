// The website's Notifications window: three switches, the account's, so they are the same here, in the extension and on
// the phone (server: /me/notify). Browser and phone: where notifications come; reminders: 24 and 3 hours before.
// A phone or browser gets them with the website closed too (sw.js shows them), but each must be allowed on it once:
// a browser only asks after a press. The first visit opens the window by itself.
// iPhone allows this only for a website added to the Home Screen, so there the window explains how.
self.KPush = (() => {
  const API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'http://127.0.0.1:8787' : 'https://klasrumi-api.lasha-zhizhiashvili1.workers.dev';
  const token = () => { for (const st of [sessionStorage, localStorage]) try { const v = JSON.parse(st.getItem('klSession')); if (v) return v.token; } catch { /* none */ } return null; };
  const call = async (method, body, t = token(), path = '/me/push') => {
    const r = await fetch(API + path, { method, keepalive: method === 'DELETE', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new Error('http-' + r.status);
    return r.json();
  };
  const EN = () => document.documentElement.lang === 'en';
  const L = (ka, en) => EN() ? en : ka;
  const can = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  // Installed as an app (its own icon and name), notifications come as "კლასრუმი", not as Chrome's. Chrome offers the
  // install through this event; the button in the window uses it.
  const app = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const android = /Android/.test(navigator.userAgent);
  let install = null, repaint = () => {};
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); install = e; repaint(); });
  addEventListener('appinstalled', () => { install = null; repaint(); });
  const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  // The address this browser gave the server, kept while notifications are on.
  const saved = () => localStorage.getItem('klPush');
  const un64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

  // Signing out. A phone is its owner's: it keeps getting their notifications until they turn them off (whoever signs
  // in on it next takes them over, see ui). A computer, or a sign-in marked "university computer", may be anybody's: there
  // they stop. Called before the session is forgotten.
  const phone = android || iOS;
  function off(byChoice = false) {
    if (!byChoice && phone && !sessionStorage.getItem('klSession')) return Promise.resolve();
    const endpoint = saved(), t = token();
    localStorage.removeItem('klPush');
    if (byChoice) localStorage.setItem('klPushNo', '1'); // this browser stays off until turned on again
    else for (const k of ['klPushNo', 'klPushAsked']) localStorage.removeItem(k); // the next person decides for themselves
    if (!endpoint) return Promise.resolve();
    const told = t ? call('DELETE', { endpoint }, t).catch(() => {}) : Promise.resolve();
    const dropped = can ? navigator.serviceWorker.getRegistration().then(r => r && r.pushManager.getSubscription()).then(s => s && s.unsubscribe()).catch(() => {}) : null;
    return Promise.all([told, dropped]);
  }

  async function on(first) {
    const { key } = await call('GET');
    if (!key) throw new Error('not-ready');
    await navigator.serviceWorker.register('sw.js');
    const reg = await navigator.serviceWorker.ready;
    const s = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: un64(key) })
      .catch(e => { console.warn('Klasrumi: push', e); throw new Error('no-push-service'); }); // the browser itself couldn't: Brave has it off at first
    const { endpoint, keys } = s.toJSON();
    const r = await call('POST', { endpoint, keys, lang: EN() ? 'en' : 'ka', kind: phone ? 'phone' : 'computer', hello: !!first });
    localStorage.setItem('klPush', endpoint); localStorage.removeItem('klPushNo');
    if (first && r.sent !== 'ok') throw new Error('not-sent');
  }

  function ui() {
    const acts = document.querySelector('.sync-acts'); if (!acts || !token()) return;
    let busy = false, note = '', testing = false;
    let N = { phone: true, browser: true, remind: true, phones: 0, computers: 0 }; // my switches, from the server
    const here = phone ? 'phone' : 'browser'; // which of them is about this device
    const dlg = document.createElement('dialog'); dlg.className = 'dlg'; dlg.setAttribute('aria-labelledby', 'puTitle');
    const btn = document.createElement('button'); btn.type = 'button'; btn.id = 'pushBtn'; btn.className = 'btn-line gm-btn'; btn.setAttribute('aria-haspopup', 'dialog');
    acts.append(btn); document.body.append(dlg);
    const signedUp = () => can && !!saved() && Notification.permission === 'granted'; // this device has an address
    const isOn = () => signedUp() && N[here];
    const setN = async w => { N = { ...N, ...await call(w ? 'PUT' : 'GET', w, undefined, '/me/notify') }; };

    function paint() {
      const st = isOn() ? 'on' : 'off', word = st === 'on' ? L('ჩართულია', 'On') : L('გამორთულია', 'Off');
      btn.dataset.st = st;
      btn.innerHTML = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="M12 2.500A6.500 6.500 0 0 0 5.500 9c0 4.800-1.600 6.200-2.300 6.900a1 1 0 0 0 .7 1.700h16.200a1 1 0 0 0 .7-1.700c-.7-.7-2.300-2.100-2.300-6.900A6.500 6.500 0 0 0 12 2.500zM9 19.300h6a3 3 0 0 1-6 0z"/></svg><span class="gm-txt"><span class="gm-long">${L('ნოტიფიკაციები', 'Notifications')}</span><span class="gm-state" data-st="${st}">${word}</span></span>`;
      if (!dlg.open) return;
      const row = (id, label, on, off) => `<div class="gm-row"><span>${label}</span><button class="pref gm-sw" id="${id}" type="button" role="switch" aria-checked="${!!on}" ${busy || off ? 'disabled' : ''} aria-label="${label}"><span class="sw" aria-hidden="true"><i></i><b>${L('არა', 'Off')}</b><b>${L('კი', 'On')}</b></span></button></div>`;
      const p = x => `<p class="gm-note">${x}</p>`;
      const stop = blocked(), mine = (stop || extra()) + (note ? `<p class="gm-note bad" role="alert">${note}</p>` : '');
      // The other kind of device is only switched here; it has to be connected once on its own.
      const phoneInfo = phone ? mine : N.phone && !N.phones ? p(`${L('ტელეფონზე ერთხელ გახსენი', 'Once, on your phone, open')} <b>klasrumi.pages.dev</b>${L(', შედი იმავე ანგარიშით და დააჭირე „ჩართვას“.', ', sign in with the same account and press “Turn on”.')}`) : '';
      const webInfo = !phone ? mine : N.browser && !N.computers && !self.KLASRUMI_EXT ? p(L('კომპიუტერზე ერთხელ გახსენი klasrumi.pages.dev და იქაც ჩართე.', 'Once, on your computer, open klasrumi.pages.dev and turn it on there too.')) : '';
      dlg.innerHTML = `<form method="dialog" class="dlg-x"><button class="x" aria-label="${L('დახურვა', 'Close')}">×</button></form>
        <h2 id="puTitle">${L('ნოტიფიკაციები', 'Notifications')}</h2>
        ${row('puBrowser', phone ? L('კომპიუტერის ბრაუზერში', 'In the browser on your computer') : L('ამ ბრაუზერში', 'In this browser'), phone ? N.browser : isOn(), !phone && stop)}${webInfo}
        ${row('puPhone', phone ? L('ამ ტელეფონზე', 'On this phone') : L('ტელეფონზე', 'On your phone'), phone ? isOn() : N.phone, phone && stop)}${phoneInfo}
        ${row('puRemind', L('შეხსენება 24 და 3 საათით ადრე', 'Reminders 24 and 3 hours before'), N.remind)}
        ${!stop && !isOn() && (phone || !self.KLASRUMI_EXT) ? `<button class="btn-main" type="button" id="puGo" ${busy ? 'disabled' : ''}>${busy ? L('ერთი წამით…', 'One moment…') : L('ჩართვა', 'Turn on')}</button>` : ''}`;
      const click = (id, f) => { const b = dlg.querySelector(id); if (b) b.onclick = async () => { await f(); const again = dlg.querySelector(id); if (again) again.focus(); }; };
      click('#puBrowser', () => phone ? flip('browser') : press());
      click('#puPhone', () => phone ? press() : flip('phone'));
      click('#puRemind', () => flip('remind'));
      click('#puGo', press); click('#puTest', test);
      click('#puApp', async () => { const e = install; install = null; await e.prompt(); paint(); });
    }
    // Why this device can't get notifications (yet), or ''.
    function blocked() {
      if (!can && iOS) return `<p>${L('iPhone შეტყობინებებს მხოლოდ მთავარ ეკრანზე დამატებულ საიტს აძლევს. ერთხელ გააკეთე:', 'iPhone allows notifications only for a website added to the Home Screen. Do this once:')}</p>
        <ol class="gm-facts"><li>${L('Safari-ში დააჭირე გაზიარების ღილაკს (კვადრატი ისრით).', 'In Safari, press the Share button (a square with an arrow).')}</li>
        <li>${L('აირჩიე „Add to Home Screen“.', 'Choose “Add to Home Screen”.')}</li>
        <li>${L('გახსენი კლასრუმი მთავარი ეკრანიდან, შედი და იქ ჩართე შეტყობინებები.', 'Open Klasrumi from the Home Screen, sign in, and turn notifications on there.')}</li></ol>`;
      if (!can) return `<p class="gm-note">${L('ამ ბრაუზერს შეტყობინებები არ შეუძლია. გახსენი klasrumi.pages.dev Chrome-ში.', 'This browser can’t show notifications. Open klasrumi.pages.dev in Chrome.')}</p>`;
      if (Notification.permission === 'denied') return `<p class="gm-note">${L('ამ საიტის შეტყობინებები ბრაუზერში დაბლოკილია. გახსენი ბრაუზერში საიტის პარამეტრები (მისამართის გვერდით), ჩართე „შეტყობინებები“ და გვერდი განაახლე.', 'Notifications from this site are blocked in the browser. Open the site settings (next to the address), allow notifications, and reload the page.')}</p>`;
      return '';
    }
    // Once on: a test I can lock the phone for, the app, and where Android keeps the sound.
    function extra() {
      if (busy) return '';
      if (!isOn()) return !phone && self.KLASRUMI_EXT ? `<p class="gm-note">${L('კლასრუმის გაფართოება თავის კომპიუტერზე ისედაც გატყობინებს. აქ ჩართე, თუ ეს სხვა კომპიუტერია.', 'The Klasrumi extension already notifies you on its own computer. Turn this on if this is another one.')}</p>` : '';
      return `<p><button class="lnk" type="button" id="puTest" ${testing ? 'disabled' : ''}>${testing ? (phone ? L('ჩაკეტე ტელეფონი…', 'Lock the phone…') : L('მოვა 10 წამში…', 'Coming in 10 seconds…')) : L('გამოცადე 10 წამში', 'Test in 10 seconds')}</button></p>`
        + (install && !app && phone ? `<p class="gm-note">${L('დააყენე აპად და შეტყობინებები Chrome-ის ნაცვლად „კლასრუმის“ სახელით მოგივა:', 'Install it as an app, and notifications come from “Klasrumi” instead of Chrome:')}</p><button class="btn-line" type="button" id="puApp">${L('აპის დაყენება', 'Install the app')}</button>`
          : android && !app ? `<p class="gm-note">${L('შეტყობინება Chrome-ის ნაცვლად „კლასრუმის“ სახელით რომ მოვიდეს: Chrome-ის მენიუ ⋮ → „მთავარ ეკრანზე დამატება“ → „დაყენება“.', 'To get notifications from “Klasrumi” instead of Chrome: Chrome’s menu ⋮ → “Add to Home screen” → “Install”.')}</p>` : '')
        + (android ? `<p class="gm-note">${L('საიტის გახსნამდე არ მოდის? ტელეფონის პარამეტრები → აპები → Chrome (აპად თუ დააყენე, „კლასრუმიც“) → ბატარეა → „შეუზღუდავი“.', 'Nothing until you open the site? Phone settings → Apps → Chrome (and “Klasrumi”, if installed) → Battery → “Unrestricted”.')}</p><p class="gm-note">${L('ხმა ან ამოხტომა არ აქვს? ხანგრძლივად დააჭირე მოსულ შეტყობინებას → პარამეტრები → ჩართე ხმა და ეკრანზე ამოხტომა.', 'No sound or pop-up? Press and hold the notification → settings → turn on sound and pop on screen.')}</p>` : '');
    }
    function test() {
      testing = true; note = ''; paint();
      setTimeout(async () => { try { await on(true); } catch { note = L('საცდელი შეტყობინება ვერ გაიგზავნა.', 'The test notification couldn’t be sent.'); } testing = false; paint(); }, 10000);
    }
    // A switch of the account's: another device, or the reminders.
    async function flip(k) {
      const was = N; N = { ...N, [k]: !N[k] }; busy = true; note = ''; paint();
      try { await setN({ [k]: N[k] }); } catch { N = was; note = L('ვერ შეინახა. შეამოწმე ინტერნეტი და სცადე ისევ.', 'Couldn’t save. Check the internet and try again.'); }
      busy = false; paint();
    }
    // This device: on asks the browser and signs up here; off forgets its address. A phone's switch is the account's too;
    // turning one browser off leaves my other computers as they are.
    async function press() {
      const turnOff = isOn();
      busy = true; note = ''; paint();
      try {
        if (turnOff) { if (phone) await setN({ phone: false }); await off(true); await setN().catch(() => {}); }
        else if (await Notification.requestPermission() === 'granted') { if (!N[here]) await setN({ [here]: true }); await on(true); await setN().catch(() => {}); } // the first one arrives at once: proof that it works
      } catch (e) {
        console.warn('Klasrumi: notifications', e);
        note = e.message === 'not-sent' ? L('ჩაირთო, მაგრამ საცდელი შეტყობინება ვერ გაიგზავნა. გამორთე და ისევ ჩართე.', 'Turned on, but the test notification couldn’t be sent. Turn it off and on again.')
          : e.message === 'no-push-service' ? (navigator.brave
            ? L('Brave-ში ეს თავიდან გამორთულია. გახსენი brave://settings/privacy, ჩართე „Use Google services for push messaging“, ბრაუზერი თავიდან გაუშვი და ისევ სცადე.', 'Brave has this off at first. Open brave://settings/privacy, turn on “Use Google services for push messaging”, restart the browser and try again.')
            : L('ეს ბრაუზერი შეტყობინებების სერვისს ვერ დაუკავშირდა. სცადე Chrome-ში.', 'This browser couldn’t reach its notification service. Try Chrome.'))
          : turnOff ? L('ვერ გამოირთო. შეამოწმე ინტერნეტი და სცადე ისევ.', 'Couldn’t turn off. Check the internet and try again.')
          : L('ვერ ჩაირთო. შეამოწმე ინტერნეტი და სცადე ისევ.', 'Couldn’t turn on. Check the internet and try again.');
      }
      busy = false; paint();
    }
    repaint = paint;
    btn.onclick = () => { note = ''; dlg.showModal(); paint(); setN().then(paint, () => {}); };
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
    new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    paint();
    // The switches, and whether an extension of mine sends my data (web-shim.js), decide what the first visit does.
    Promise.allSettled([setN(), self.KLASRUMI_READY]).then(() => {
      paint();
      const no = localStorage.getItem('klPushNo') && !(phone && N.phone); // a phone turned off here but on again from another device: on
      // The browser may give this device a new address, and the language may have changed: tell the server on each visit.
      if (signedUp()) return on(false).then(() => setN()).then(paint, () => {});
      // A computer whose extension may be on it already isn't asked: everything would come twice.
      if (no || !N[here] || (!phone && self.KLASRUMI_EXT)) return;
      if (can && Notification.permission === 'granted') on(true).then(() => setN()).then(paint, paint);
      else if (!localStorage.getItem('klPushAsked') && (can ? Notification.permission === 'default' : iOS)) { localStorage.setItem('klPushAsked', '1'); btn.click(); }
    });
    // A notification was pressed while the page is open: show the new date.
    if (can) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.open) location.hash = e.data.open; if (e.data) location.reload(); });
  }
  addEventListener('DOMContentLoaded', ui);
  return { off };
})();
