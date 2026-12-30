// Language and theme (dark by default), applied before the page paints so it never flashes.
// Saved in localStorage (instant) and mirrored to chrome.storage by dashboard.js,
// so the Classroom button and the notifications use the same language.
// A theme is 'dark', 'light' or one of the named ones below. A named theme builds on the dark or the light look:
// <html data-theme="dark|light" data-skin="its name">; its colours are in themes.css, the picker in themes.js.
(() => {
  const BASE = { btu: 'light', notebook: 'light', board: 'dark', tbilisi: 'dark', code: 'dark' };
  const clean = t => t === 'light' || Object.hasOwn(BASE, t) ? t : 'dark'; // dark unless something else was chosen
  function apply(t) {
    t = clean(t);
    const d = document.documentElement.dataset;
    d.theme = BASE[t] || t;
    if (BASE[t]) d.skin = t; else delete d.skin;
    return t;
  }
  self.KlTheme = { BASE, clean, apply };
  let p = {};
  try { p = JSON.parse(localStorage.getItem('btuPrefs') || '{}') || {}; } catch (e) { p = {}; }
  apply(p.theme);
  document.documentElement.lang = p.lang === 'en' ? 'en' : 'ka';
})();
