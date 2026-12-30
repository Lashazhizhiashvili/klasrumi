// The theme picker: one window, the same for students (extension, website) and lecturers.
// Each choice is a small picture of the page in that theme; it applies as soon as it's picked.
(() => {
  const T = self.KlTheme;
  const LIST = [
    ['dark', 'მუქი', 'Dark'], ['light', 'ღია', 'Light'], ['btu', 'ძველი Classroom', 'Original Classroom'],
    ['notebook', 'რვეული', 'Notebook'], ['board', 'დაფა', 'Chalkboard'], ['tbilisi', 'ღამის თბილისი', 'Tbilisi night'], ['code', 'კოდი', 'Code'],
  ];
  T.LIST = LIST;
  const look = t => `data-theme="${T.BASE[t] || t}"${T.BASE[t] ? ` data-skin="${t}"` : ''}`;
  // en: English or Georgian. now: the theme in use. pick(theme): save it.
  T.open = (en, now, pick) => {
    now = T.clean(now);
    let d = document.getElementById('themeDlg');
    if (!d) {
      d = document.createElement('dialog'); d.id = 'themeDlg'; d.className = 'dlg thm'; d.setAttribute('aria-labelledby', 'thTitle');
      d.addEventListener('click', e => { if (e.target === d) d.close(); }); // a click outside closes it
      document.body.append(d);
    }
    d.innerHTML = `<form method="dialog" class="dlg-x"><button class="x" aria-label="${en ? 'Close' : 'დახურვა'}">×</button></form>
      <h2 id="thTitle">${en ? 'Theme' : 'თემა'}</h2>
      <div class="thm-g" role="radiogroup" aria-labelledby="thTitle">${LIST.map(([id, ka, eng]) => `<label class="thm-o"><input type="radio" name="klTheme" value="${id}"${id === now ? ' checked' : ''}>
        <span class="tt" ${look(id)} aria-hidden="true"><span class="tt-s"><i></i><i></i><i></i></span><span class="tt-m"><span class="tt-h"></span><span class="tt-c"><i class="lv-red"></i><i class="lv-yel"></i><i class="lv-blue"></i></span></span></span>
        <span class="thm-n">${en ? eng : ka}</span></label>`).join('')}</div>`;
    d.onchange = e => { if (e.target.name === 'klTheme') { T.apply(e.target.value); pick(e.target.value); } };
    d.showModal();
    d.querySelector('input:checked').focus();
  };
})();
