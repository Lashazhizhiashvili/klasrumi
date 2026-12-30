// Movement, for the extension's page and the website alike. A page redraws by replacing its HTML, so
// KlMotion.update() looks at where things are, lets the page redraw, and moves them from there to their new
// places. Where they are includes a movement still going on, so a quick second click carries on from it.
(() => {
  const calm = matchMedia('(prefers-reduced-motion:reduce)');
  const off = () => calm.matches || document.hidden;
  const OUT = 'cubic-bezier(.2,.8,.2,1)';
  const NUM = '.left,.next-left,.kl-n,.csec-n,.chip';
  const seen = r => r.bottom > 0 && r.top < innerHeight;
  const nameOf = el => el.dataset.row || el.dataset.mv || 'h:' + el.textContent;
  let last = null; // { page, rank, sub } of the page on screen

  function look(root) {
    const rows = new Map(), nums = new Map(), marks = new Map();
    root.querySelectorAll('[data-row],[data-mv],.sh-h').forEach(el => rows.set(nameOf(el), { el, r: el.getBoundingClientRect() }));
    root.querySelectorAll(NUM).forEach((el, i) => { const row = el.closest('[data-row],[data-mv]'); nums.set(row ? nameOf(row) : el.className.split(' ')[0] + i, el.textContent); });
    for (const [box, on] of [['.links', '[aria-current=page]'], ['.tabs', '[aria-pressed=true]']]) {
      const b = document.querySelector(box), a = b && (b.querySelector('.mv-ghost') || b.querySelector(on));
      if (a) marks.set(box, { on, r: a.getBoundingClientRect() });
    }
    return { rows, nums, marks };
  }

  // The mark under the current tab slides across.
  function slideMark(box, { on, r }) {
    const b = document.querySelector(box), a = b && b.querySelector(on); if (!a) return;
    b.querySelectorAll('.mv-ghost').forEach(g => { g.getAnimations().forEach(x => { x.onfinish = null; x.cancel(); }); g.remove(); });
    b.querySelectorAll('.mv-at').forEach(x => x.classList.remove('mv-at')); b.classList.remove('mv-box');
    const to = a.getBoundingClientRect(); if (Math.abs(to.left - r.left) < 1 && Math.abs(to.top - r.top) < 1) return;
    const cs = getComputedStyle(a), g = document.createElement('i'), o = b.getBoundingClientRect();
    g.className = 'mv-ghost'; g.setAttribute('aria-hidden', 'true');
    Object.assign(g.style, { background: cs.background, borderBottom: cs.borderBottom, borderRadius: cs.borderRadius, boxShadow: cs.boxShadow });
    const at = q => ({ left: `${q.left - o.left + b.scrollLeft - b.clientLeft}px`, top: `${q.top - o.top + b.scrollTop - b.clientTop}px`, width: `${q.width}px`, height: `${q.height}px` });
    Object.assign(g.style, at(to));
    b.classList.add('mv-box'); a.classList.add('mv-at'); b.append(g);
    g.animate([at(r), at(to)], { duration: 260, easing: OUT }).onfinish = () => { g.remove(); a.classList.remove('mv-at'); b.classList.remove('mv-box'); };
  }

  // Only the numbers that changed roll in.
  function roll(el, old) {
    const a = old.match(/\d+/g) || [], now = el.textContent, b = now.match(/\d+/g) || [];
    if (now === old || !b.length || a.length !== b.length || now.replace(/\d+/g, '#') !== old.replace(/\d+/g, '#')) return;
    let i = 0; const f = document.createDocumentFragment();
    for (const part of now.split(/(\d+)/)) {
      if (!/^\d+$/.test(part)) { f.append(part); continue; }
      if (a[i] === part) f.append(part);
      else { const s = document.createElement('span'); s.className = 'mv-n'; s.textContent = part; f.append(s); s.animate([{ transform: `translateY(${+part > +a[i] ? '' : '-'}70%)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: OUT }); }
      i++;
    }
    el.replaceChildren(f);
  }
  // The course's points count up when its page opens.
  function count(el) {
    const end = parseFloat(el.textContent), text = el.textContent; if (!(end > 0)) return;
    const t0 = performance.now(), dec = (text.split('.')[1] || '').length;
    (function step(t) {
      if (!el.isConnected) return;
      const k = Math.min(1, Math.max(0, t - t0) / 600);
      el.textContent = k < 1 ? (end * (1 - (1 - k) ** 3)).toFixed(dec) : text;
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }

  // view: the page's box. page: its address; rank: its place in the menu (a deeper page comes later);
  // sub: the number of the filter chosen inside the page. draw: redraws it.
  function update(view, { page, rank = 0, sub = 0 }, draw) {
    const was = last; last = { page, rank, sub };
    if (off() || !was) return draw();
    const old = look(document), out = draw();
    view = view.isConnected ? view : document.getElementById('view');
    old.marks.forEach((m, box) => slideMark(box, m));
    const from = d => [{ transform: `translateX(${d * 28}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }];
    if (was.page !== page) { // forward comes in from the right, back from the left
      if (rank !== was.rank) view.animate(from(rank > was.rank ? 1 : -1), { duration: 240, easing: OUT });
      view.querySelectorAll('.total b').forEach(count);
      return out;
    }
    if (was.sub !== sub) { const l = document.getElementById('dlist'); if (l) l.animate(from(sub > was.sub ? 1 : -1), { duration: 240, easing: OUT }); return out; }
    const now = look(document);
    if (old.rows.size && now.rows.size) {
      now.rows.forEach(({ el, r }, k) => {
        const o = old.rows.get(k);
        if (!o) { if (seen(r)) el.animate([{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: OUT }); return; }
        const x = o.r.left - r.left, y = o.r.top - r.top;
        if ((Math.abs(x) > 1 || Math.abs(y) > 1) && (seen(o.r) || seen(r))) el.animate([{ transform: `translate(${x}px,${y}px)` }, { transform: 'none' }], { duration: 320, easing: OUT });
      });
      const gone = [...old.rows].filter(([k, o]) => !now.rows.has(k) && !o.el.isConnected && seen(o.r));
      if (gone.length <= 3) gone.forEach(([, { el, r }]) => {
        el.removeAttribute('data-row'); el.removeAttribute('data-mv'); el.classList.remove('sh-h'); el.inert = true; el.setAttribute('aria-hidden', 'true');
        Object.assign(el.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', margin: 0, boxSizing: 'border-box', pointerEvents: 'none' });
        view.append(el);
        el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.97)' }], { duration: 180, easing: 'ease-in', fill: 'forwards' }).onfinish = () => el.remove();
      });
    }
    document.querySelectorAll(NUM).forEach((el, i) => { const row = el.closest('[data-row],[data-mv]'), o = old.nums.get(row ? nameOf(row) : el.className.split(' ')[0] + i); if (o != null) roll(el, o); });
    return out;
  }

  // A window grows out of the button that opened it.
  let press = null;
  addEventListener('click', e => { const b = e.target.closest && e.target.closest('button,a'); press = b ? { r: b.getBoundingClientRect(), t: performance.now() } : null; }, true);
  new MutationObserver(ms => {
    if (off()) return;
    for (const { target: d } of ms) {
      if (d.tagName !== 'DIALOG' || !d.open) continue;
      const r = d.getBoundingClientRect(), p = press && performance.now() - press.t < 1000 ? press.r : null;
      const x = p ? p.left + p.width / 2 - r.left - r.width / 2 : 0, y = p ? p.top + p.height / 2 - r.top - r.height / 2 : 0;
      d.animate([{ transform: `translate(${x}px,${y}px) scale(${p ? .2 : .95})`, opacity: 0 }, { opacity: 1, offset: .5 }, { transform: 'none', opacity: 1 }], { duration: 280, easing: OUT });
    }
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['open'] });

  // With a mouse only: the pink button leans a few pixels towards the pointer, and "copy" unfolds by an envelope.
  if (matchMedia('(hover:hover) and (pointer:fine)').matches) {
    let ev = null;
    addEventListener('pointermove', e => {
      if (ev) { ev = e; return; }
      ev = e;
      requestAnimationFrame(() => {
        const { clientX: X, clientY: Y } = ev; ev = null;
        document.querySelectorAll('.btn-main').forEach(b => {
          let v = '';
          if (!off() && !b.disabled && !b.closest('.addf-b')) { // next to another button it stays in line
            const r = b.getBoundingClientRect(), dx = X - r.left - r.width / 2, dy = Y - r.top - r.height / 2;
            if (r.width && r.width < 280 && Math.abs(dx) < r.width / 2 + 26 && Math.abs(dy) < r.height / 2 + 26) v = `${(dx / (r.width / 2 + 26) * 5).toFixed(1)}px ${(dy / (r.height / 2 + 26) * 4).toFixed(1)}px`;
          }
          if (b.style.translate !== v) b.style.translate = v;
        });
      });
    }, { passive: true });
    document.addEventListener('pointerover', e => {
      const b = e.target.closest && e.target.closest('.tm-mail'); if (!b || b.querySelector('.mv-tip')) return;
      const row = b.closest('.sh-h,.tm-row,p,li') || b.parentElement, h = row.offsetHeight;
      const t = document.createElement('span'); t.className = 'mv-tip'; t.setAttribute('aria-hidden', 'true'); t.textContent = document.documentElement.lang === 'en' ? 'copy' : 'კოპირება'; b.append(t);
      const w = t.offsetWidth, fits = row.offsetHeight === h; // no room on the line: the lecturer's name stays as it was
      if (!fits) { t.remove(); return; }
      const a = t.animate([{ width: 0, opacity: 0 }, { width: w + 'px', opacity: 1 }], { duration: off() ? 0 : 200, easing: OUT, fill: 'forwards' });
      b.addEventListener('pointerleave', () => { a.onfinish = () => t.remove(); a.reverse(); }, { once: true }); // turns back from wherever it is
    });
  }

  // The envelope turns into a tick, and back.
  function tick(btn) {
    const s = btn.querySelector('svg'); if (!s || s.dataset.was) return;
    const turn = html => { s.innerHTML = html; if (!off()) s.animate([{ transform: 'scale(.3) rotate(-60deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.3,1.7,.5,1)' }); };
    const was = s.innerHTML; s.dataset.was = 1;
    turn('<path d="M4.500 12.500l5 5 10-11" fill="none" stroke="currentColor" stroke-width="3.500" stroke-linecap="round" stroke-linejoin="round"/>');
    setTimeout(() => { turn(was); delete s.dataset.was; }, 1400);
  }

  // The pink line along the top edge while something loads: it runs most of the way at once, then waits for the end.
  // key: what is loading; the line goes when nothing is left.
  const loading = new Set(); let line = null, run = null;
  function bar(key, on) {
    if (on) loading.add(key); else if (!loading.delete(key)) return;
    if (on && loading.size === 1 && !(line && !line.dataset.end)) {
      if (line) line.remove();
      line = document.createElement('div'); line.className = 'mv-bar'; line.setAttribute('aria-hidden', 'true'); document.body.append(line);
      run = calm.matches ? null : line.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(.8)', offset: .08, easing: 'linear' }, { transform: 'scaleX(.97)' }], { duration: 6000, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' });
    }
    if (on || loading.size) return;
    // One load often starts the next (the list, then the chat): still the same line.
    setTimeout(() => {
      const b = line; if (loading.size || !b || b.dataset.end) return;
      b.dataset.end = 1;
      if (!run) return b.remove();
      const from = getComputedStyle(b).transform; run.cancel();
      b.animate([{ transform: from === 'none' ? 'scaleX(.8)' : from, opacity: 1 }, { transform: 'none', opacity: 1, offset: .5 }, { transform: 'none', opacity: 0 }], { duration: 360, easing: 'ease-out', fill: 'forwards' }).onfinish = () => b.remove();
    }, 60);
  }
  self.KlMotion = { update, tick, bar };
})();
