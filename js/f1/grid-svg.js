/* Question 1, SVG only: how often each starting grid slot turns into a win (or podium), one line per era.
   Every element is made with document.createElementNS; no chart library. */
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const fig = document.getElementById('viz-grid');
  const plot = fig.querySelector('.plot');
  const SLOTS = 20;
  const ERAS = [
    { label: '1950–1979', from: 1950, to: 1979, color: F1.color.blue },
    { label: '1980–2009', from: 1980, to: 2009, color: F1.color.orange },
    { label: '2010–2026', from: 2010, to: 2026, color: F1.color.aqua }
  ];
  const METRIC_TEXT = { win: 'won the race', podium: 'finished on the podium' };
  let metric = 'win', width = 0, focus = null, data, svg, place;

  const make = (tag, attrs, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.append(n);
    return n;
  };
  const rate = s => (s.starts ? s[metric] / s.starts : 0);

  F1.rows.then(rows => {
    data = ERAS.map(era => {
      const slots = Array.from({ length: SLOTS }, (_, i) => ({ slot: i + 1, starts: 0, win: 0, podium: 0 }));
      for (const d of rows) {
        if (d.year < era.from || d.year > era.to || !F1.started(d) || !d.grid || d.grid > SLOTS) continue;
        const s = slots[d.grid - 1];
        s.starts++;
        if (d.pos === 1) s.win++;
        if (d.pos !== null && d.pos <= 3) s.podium++;
      }
      return { ...era, slots };
    });

    F1.key(fig.querySelector('.key'), ERAS, 'line');
    const buttons = fig.querySelectorAll('[data-metric]');
    buttons.forEach(b => b.addEventListener('click', () => {
      metric = b.dataset.metric;
      buttons.forEach(x => x.setAttribute('aria-pressed', x === b));
      fig.querySelector('[data-metric-text]').textContent = METRIC_TEXT[metric];
      draw();
    }));

    const pct = v => F1.pct(v, 1);
    F1.table(fig.querySelector('.table-wrap'),
      ['Grid slot', ...ERAS.flatMap(e => [`${e.label} win`, `${e.label} podium`])],
      Array.from({ length: SLOTS }, (_, i) => [`P${i + 1}`,
        ...data.flatMap(e => { const s = e.slots[i]; return [pct(s.win / s.starts), pct(s.podium / s.starts)]; })]));

    F1.onWidth(plot, w => { width = w; draw(); });
  }).catch(err => F1.fail(plot, err));

  function draw() {
    const W = width, H = W < 560 ? 290 : 350;
    const m = { t: 20, r: 12, b: 48, l: 44 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b, step = iw / SLOTS;
    const top = Math.ceil(Math.max(...data.flatMap(e => e.slots.map(rate))) * 10) / 10;
    const x = i => m.l + step * (i + 0.5);
    const y = v => m.t + ih - (v / top) * ih;

    const hadFocus = svg && document.activeElement === svg;
    svg = make('svg', {
      width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: 0,
      'aria-label': `Line chart: share of starts from each grid slot that ${METRIC_TEXT[metric]}, for three eras. Pole position converts most often, and most of all since 2010. Arrow keys step through grid slots; a data table follows.`
    });

    // y gridlines and ticks
    const tick = top > 0.6 ? 0.2 : 0.1;
    for (let v = 0; v <= top + 1e-9; v += tick) {
      make('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: v ? 'grid' : 'base' }, svg);
      make('text', { x: m.l - 8, y: y(v), dy: '0.32em', 'text-anchor': 'end' }, svg).textContent = `${Math.round(v * 100)}%`;
    }

    // x ticks: every slot when there is room, odd slots otherwise
    const every = step < 26 ? 2 : 1;
    for (let i = 0; i < SLOTS; i += every) {
      make('text', { x: x(i), y: m.t + ih + 20, 'text-anchor': 'middle' }, svg).textContent = step < 30 ? i + 1 : `P${i + 1}`;
    }
    make('text', { x: m.l + iw / 2, y: H - 6, 'text-anchor': 'middle', class: 'title' }, svg).textContent = 'Starting grid position';

    // one 2px line per era, dots ringed in the surface colour
    const dots = data.map(e => {
      make('path', { d: e.slots.map((s, i) => `${i ? 'L' : 'M'}${x(i)},${y(rate(s))}`).join(''), stroke: e.color, class: 'series' }, svg);
      return e.slots.map((s, i) => make('circle', { cx: x(i), cy: y(rate(s)), r: 4, fill: e.color, class: 'dot' }, svg));
    });

    // direct label on the one value the story is about
    const modern = data[2].slots[0];
    make('text', { x: x(0) + 10, y: y(rate(modern)) - 8, class: 'callout' }, svg)
      .textContent = `${F1.pct(rate(modern))} from pole since 2010`;

    // crosshair snaps to the nearest grid slot
    const cross = make('line', { y1: m.t, y2: m.t + ih, class: 'cross', visibility: 'hidden' }, svg);
    const hit = make('rect', { x: m.l, y: m.t, width: iw, height: ih, fill: 'transparent' }, svg);

    place = (i, cx, cy) => {
      dots.flat().forEach(d => d.setAttribute('r', 4));
      focus = i;
      if (i === null) { cross.setAttribute('visibility', 'hidden'); F1.tip.hide(); return; }
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i));
      cross.setAttribute('visibility', 'visible');
      dots.forEach(e => e[i].setAttribute('r', 6));
      if (cx === undefined) {
        const box = svg.getBoundingClientRect();
        cx = box.left + x(i); cy = box.top + y(Math.max(...data.map(e => rate(e.slots[i]))));
      }
      F1.tip.show(cx, cy, `Starting P${i + 1}`, data.map(e => {
        const s = e.slots[i];
        return { color: e.color, value: F1.pct(rate(s), 1), label: `${e.label} · ${s[metric]} of ${s.starts}` };
      }));
    };

    hit.addEventListener('pointermove', ev => {
      const box = svg.getBoundingClientRect();
      const i = Math.max(0, Math.min(SLOTS - 1, Math.floor((ev.clientX - box.left - m.l) / step)));
      place(i, ev.clientX, ev.clientY);
    });
    hit.addEventListener('pointerleave', () => place(null));
    svg.addEventListener('focus', () => place(focus ?? 0));
    svg.addEventListener('blur', () => place(null));
    F1.keys(svg, SLOTS, () => focus, i => place(i));

    plot.replaceChildren(svg);
    if (hadFocus) svg.focus();
    else if (focus !== null) place(null);
  }
})();
