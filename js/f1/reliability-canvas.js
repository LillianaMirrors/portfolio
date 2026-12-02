/* Question 2, Canvas only: the share of race starts that ended in retirement, by season and cause, plus a
   drill-down that splits one season's mechanical failures by engine maker. Both are drawn with the 2D context
   API; hover and keyboard focus are worked out from coordinates and redraw the frame. */
(() => {
  const fig = document.getElementById('viz-reliability');
  const plot = fig.querySelector('.plot.overview');
  const drill = fig.querySelector('.drill');
  const dplot = drill.querySelector('.plot');
  const dtitle = drill.querySelector('.drill-title');
  const MIN_STARTS = 10; // engine makers with fewer starts in a season are left out of the drill-down
  const CATS = [
    { key: 'mech', label: 'Mechanical failure', color: F1.color.orange },
    { key: 'incident', label: 'Crash or collision', color: F1.color.blue },
    { key: 'other', label: 'Other (disqualified, withdrew, unwell…)', color: F1.color.gray }
  ];
  const NOTES = [
    { year: 1986, text: 'Turbo era peak' },
    { year: 2014, text: 'Hybrid engines' },
    { year: 2026, text: 'New power units' }
  ];
  // Regulation changes are read from the list under the chart, so the diamonds and the page text can't disagree.
  const RULES = [...fig.querySelectorAll('.rules li[data-year]')]
    .map(li => ({ year: +li.dataset.year, text: li.querySelector('span').textContent, li }));

  // The CSV has 197 distinct free-text retirement reasons; two patterns sort them. "Other" is checked first so
  // that, for example, "Illegal floor" or "Caused collision" (both disqualifications) aren't counted as crashes.
  const OTHER = /illegal|ignored|withdrew|illness|injur|unwell|unfit|physical|money|raced by|dispute|stewards|underweight|infringement|black flag|penalty|assistance|push start|reserve|practice only|seized|not ready|formation|grid|starting procedure|reversed|rejoined|too slowly|safety concerns|camera|caused|wrong tyres|fuel sample|tyre shortage|unraceworthy|^retirement$|car change|repairs|race entry/i;
  const INCIDENT = /accident|collision|spun|spin\b|puncture|damage|broken wing|front wing/i;
  function classify(d) {
    if (d.status === 'DSQ') return 'other';
    if (!d.reason) return d.status === 'DNF' ? 'other' : 'finish';
    if (OTHER.test(d.reason)) return 'other';
    if (INCIDENT.test(d.reason)) return 'incident';
    return 'mech';
  }

  const canvas = F1.el('canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Stacked column chart: share of starts each season that ended in mechanical failure, a crash, or another retirement. Mechanical failures peak near half of all starts in the 1980s, fall to 3% by 2025, then rise to 12% in 2026. Diamonds mark the major regulation changes listed below the chart. Arrow keys step through seasons; Enter shows the season by engine maker; a data table follows.');
  const dcanvas = F1.el('canvas');
  dcanvas.tabIndex = 0;
  dcanvas.setAttribute('role', 'img');

  let seasons, makers, width = 0, dwidth = 0, focus = null, picked = null, dfocus = null, dteam = null, layout, dlayout;
  const rate = m => m.mech / m.starts;

  Promise.all([F1.rows, document.fonts.ready]).then(([rows]) => {
    const by = new Map();
    makers = new Map(); // season -> engine maker -> counts
    for (const d of rows) {
      if (!F1.started(d)) continue;
      if (!by.has(d.year)) { by.set(d.year, { year: d.year, starts: 0, finish: 0, mech: 0, incident: 0, other: 0 }); makers.set(d.year, new Map()); }
      const s = by.get(d.year);
      const kind = classify(d);
      s.starts++;
      s[kind]++;
      const season = makers.get(d.year);
      if (!season.has(d.engine)) season.set(d.engine, { id: d.engine, starts: 0, mech: 0, wins: 0, teams: new Map() });
      const e = season.get(d.engine);
      if (!e.teams.has(d.team)) e.teams.set(d.team, { id: d.team, starts: 0, mech: 0, wins: 0 });
      for (const n of [e, e.teams.get(d.team)]) {
        n.starts++;
        if (kind === 'mech') n.mech++;
        if (d.pos === 1) n.wins++;
      }
    }
    seasons = [...by.values()].sort((a, b) => a.year - b.year);

    F1.key(fig.querySelector('.key'), CATS, 'box');
    F1.table(fig.querySelector('details.all .table-wrap'),
      ['Season', 'Starts', 'Finished', ...CATS.map(c => c.label.replace(/ \(.*/, ''))],
      seasons.map(s => [s.year, s.starts, ...['finish', ...CATS.map(c => c.key)].map(k => F1.pct(s[k] / s.starts, 1))]));

    // overview: hover or arrow keys to read a season, click or Enter to open it in the drill-down
    const seasonAt = ev => {
      const box = canvas.getBoundingClientRect();
      const i = Math.floor((ev.clientX - box.left - layout.m.l) / layout.band);
      return i >= 0 && i < seasons.length ? i : null;
    };
    canvas.addEventListener('pointermove', ev => { const i = seasonAt(ev); select(i, ev.clientX, ev.clientY); });
    canvas.addEventListener('pointerleave', () => select(null));
    canvas.addEventListener('click', ev => { const i = seasonAt(ev); if (i !== null) pick(i); });
    canvas.addEventListener('focus', () => select(focus ?? picked));
    canvas.addEventListener('blur', () => select(null));
    canvas.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && focus !== null) { e.preventDefault(); pick(focus); }
    });
    F1.keys(canvas, seasons.length, () => focus, i => select(i));

    // the regulation list: pointing at a year highlights its season; choosing it opens the drill-down
    RULES.forEach(r => {
      const i = seasons.findIndex(s => s.year === r.year);
      r.li.tabIndex = 0;
      r.li.setAttribute('role', 'button');
      r.li.setAttribute('aria-label', `${r.year}: ${r.text}. Show ${r.year} by engine maker.`);
      r.li.addEventListener('pointerenter', () => select(i));
      r.li.addEventListener('pointerleave', () => select(null));
      r.li.addEventListener('click', () => pick(i));
      r.li.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(i); } });
    });

    // drill-down: one row per engine maker
    const hitAt = ev => {
      const box = dcanvas.getBoundingClientRect();
      const px = ev.clientX - box.left;
      const i = Math.floor((ev.clientY - box.top - dlayout.m.t) / dlayout.rowH);
      if (i < 0 || i >= dlayout.rows.length) return [null, null];
      const seg = dlayout.segs.find(sg => sg.row === i && px >= sg.x0 - 1 && px <= sg.x1 + 1);
      return [i, seg ? seg.team : null];
    };
    dcanvas.addEventListener('pointermove', ev => dselect(...hitAt(ev), ev.clientX, ev.clientY));
    dcanvas.addEventListener('pointerleave', () => dselect(null));
    dcanvas.addEventListener('focus', () => dselect(dfocus ?? 0));
    dcanvas.addEventListener('blur', () => dselect(null));
    F1.keys(dcanvas, () => dlayout.rows.length, () => dfocus, i => dselect(i));

    plot.replaceChildren(canvas);
    dplot.replaceChildren(dcanvas);
    pick(seasons.length - 1);
    F1.onWidth(plot, w => { width = w; draw(); });
    F1.onWidth(dplot, w => { dwidth = w; drawDetail(); });
  }).catch(err => { F1.fail(plot, err); dplot.replaceChildren(); });

  // engine makers with enough starts that season, most failure-prone first
  const engineRows = i => [...makers.get(seasons[i].year).values()]
    .filter(e => e.starts >= MIN_STARTS)
    .sort((a, b) => rate(b) - rate(a) || b.starts - a.starts);
  // every team running an engine that season, biggest share of its failures first (left to right along the bar)
  const teamRows = e => [...e.teams.values()].sort((a, b) => b.mech - a.mech || rate(b) - rate(a));
  const topWinner = i => [...makers.get(seasons[i].year).values()].reduce((a, b) => (b.wins > a.wins ? b : a), { wins: 0 });

  function pick(i) {
    picked = i;
    dfocus = null;
    dteam = null;
    const s = seasons[i];
    const rows = engineRows(i);
    dtitle.textContent = `${s.year}: mechanical failure rate by engine maker`;
    dcanvas.setAttribute('aria-label', `Bar chart: share of starts in ${s.year} that ended in mechanical failure, by engine maker. ${rows.map(e => `${F1.teamName(e.id)} ${F1.pct(rate(e))}`).join(', ')}. Season average ${F1.pct(s.mech / s.starts)}. Each bar is split into one segment per team. Arrow keys step through engine makers; a data table follows.`);
    F1.table(drill.querySelector('.table-wrap'),
      ['Engine maker', 'Starts', 'Mechanical failures', 'Rate', 'Race wins', 'Teams'],
      rows.map(e => [F1.teamName(e.id), e.starts, e.mech, F1.pct(rate(e), 1), e.wins,
        teamRows(e).map(t => `${F1.teamName(t.id)} ${t.mech}/${t.starts}`).join(', ')]));
    draw();
    drawDetail();
  }

  function select(i, cx, cy) {
    const changed = i !== focus;
    focus = i;
    if (changed) draw();
    if (i === null) { F1.tip.hide(); return; }
    const s = seasons[i];
    if (cx === undefined) {
      const box = canvas.getBoundingClientRect();
      cx = box.left + layout.m.l + layout.band * (i + 0.5);
      cy = box.top + layout.y(1 - s.finish / s.starts);
    }
    const rule = RULES.find(r => r.year === s.year);
    F1.tip.show(cx, cy, `${s.year} · ${s.starts} starts`, [
      ...CATS.map(c => ({ color: c.color, value: F1.pct(s[c.key] / s.starts, 1), label: c.label.replace(/ \(.*/, '') })),
      { value: F1.pct(s.finish / s.starts, 1), label: 'Finished' },
      ...(rule ? [{ value: '◆', label: rule.text }] : [])
    ]);
  }

  // i is the engine maker's row; team is a team dot in that row, or null for the row as a whole
  function dselect(i, team = null, cx, cy) {
    const changed = i !== dfocus || team !== dteam;
    dfocus = i;
    dteam = team;
    if (changed) drawDetail();
    if (i === null) { F1.tip.hide(); return; }
    const e = dlayout.rows[i], year = seasons[picked].year;
    if (cx === undefined) {
      const box = dcanvas.getBoundingClientRect();
      cx = box.left + dlayout.x(rate(e));
      cy = box.top + dlayout.m.t + dlayout.rowH * (i + 0.5);
    }
    const wins = n => ({ value: `${n.wins}`, label: n.wins === 1 ? 'race win' : 'race wins' });
    const engine = F1.teamName(e.id);
    if (team) {
      const name = F1.teamName(team.id);
      F1.tip.show(cx, cy, `${year} · ${name}, ${engine} engine`, [
        { color: F1.color.orange, value: F1.pct(team.mech / e.starts, 1), label: `of all ${engine}-engine starts (${team.mech} of ${e.starts})` },
        { value: F1.pct(rate(team), 1), label: `of ${name}'s own starts (${team.mech} of ${team.starts})` },
        wins(team)
      ]);
      return;
    }
    F1.tip.show(cx, cy, `${year} · ${engine} engines`, [
      { color: F1.color.orange, value: F1.pct(rate(e), 1), label: `all cars, ${e.mech} of ${e.starts} starts` },
      ...teamRows(e).map(t => ({ value: `${t.mech}`, label: `${F1.teamName(t.id)}, in ${t.starts} starts` })),
      wins(e)
    ]);
  }

  // sizes a canvas for the screen's pixel density and returns a context drawing in CSS pixels
  function context(cv, W, H) {
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    cv.style.height = `${H}px`;
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    c.font = `13px ${getComputedStyle(plot).fontFamily}`;
    c.textBaseline = 'middle';
    return c;
  }

  function draw() {
    if (!seasons || !width) return;
    const W = width, H = W < 560 ? 300 : 360;
    const m = { t: 60, r: 8, b: 34, l: 44 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const n = seasons.length, band = iw / n, gap = band >= 6 ? 2 : 1, bw = band - gap;
    const top = Math.ceil(Math.max(...seasons.map(s => 1 - s.finish / s.starts)) * 10) / 10;
    const y = v => m.t + ih - (v / top) * ih;
    layout = { m, band, y };
    const c = context(canvas, W, H);

    // gridlines and y ticks
    for (let v = 0; v <= top + 1e-9; v += 0.1) {
      c.fillStyle = v ? F1.color.grid : F1.color.axis;
      c.fillRect(m.l, Math.round(y(v)), iw, 1);
      c.fillStyle = F1.color.dim;
      c.textAlign = 'right';
      c.fillText(`${Math.round(v * 100)}%`, m.l - 8, y(v));
    }

    // hovered season: a faint wash behind the column
    if (focus !== null) {
      c.fillStyle = 'rgba(242, 243, 245, 0.08)';
      c.fillRect(m.l + band * focus, m.t, band, ih);
    }

    // stacked columns: mechanical at the baseline, a surface gap between segments, rounded top
    seasons.forEach((s, i) => {
      const x0 = m.l + band * i + gap / 2;
      let base = 0;
      CATS.forEach((cat, k) => {
        const share = s[cat.key] / s.starts;
        if (!share) return;
        const yTop = y(base + share), yBot = y(base) - (base ? 1 : 0);
        base += share;
        const h = yBot - yTop;
        if (h <= 0) return;
        c.fillStyle = cat.color;
        c.beginPath();
        const last = CATS.slice(k + 1).every(o => !s[o.key]);
        const r = last ? Math.min(3, bw / 2, h) : 0;
        if (c.roundRect) c.roundRect(x0, yTop, bw, h, [r, r, 0, 0]); else c.rect(x0, yTop, bw, h);
        c.fill();
      });
    });

    // the season open in the drill-down: a caret under its column
    if (picked !== null) {
      const cx = m.l + band * (picked + 0.5), cy = m.t + ih + 3;
      c.fillStyle = F1.color.ink;
      c.beginPath();
      c.moveTo(cx, cy); c.lineTo(cx + 5, cy + 7); c.lineTo(cx - 5, cy + 7);
      c.closePath();
      c.fill();
    }

    // x ticks: decades, or every other decade when narrow
    const stepYears = band * 10 < 40 ? 20 : 10;
    c.fillStyle = F1.color.dim;
    c.textAlign = 'center';
    seasons.forEach((s, i) => {
      if (s.year % stepYears === 0) c.fillText(s.year, m.l + band * (i + 0.5), m.t + ih + 20);
    });

    // annotations: each goes on the first of two rows where it neither overlaps another label nor sits
    // across another label's leader line (a leader runs down from its label through the rows below it)
    const placed = [];
    const clear = (row, x0, x1, lx) => placed.every(p =>
      p.row === row ? x0 > p.x1 + 10 || x1 < p.x0 - 10
        : p.row < row ? p.lx < x0 - 6 || p.lx > x1 + 6
          : lx < p.x0 - 6 || lx > p.x1 + 6);
    [...NOTES].reverse().forEach(note => {
      const i = seasons.findIndex(s => s.year === note.year);
      if (i < 0) return;
      const s = seasons[i];
      const cx = m.l + band * (i + 0.5);
      const label = W < 560 ? `${note.year}` : `${note.year} · ${note.text}`;
      const tw = c.measureText(label).width;
      // try each row, with the label starting at the leader or ending at it
      const spot = [0, 1].flatMap(row => [cx - 4, cx + 4 - tw].map(x0 => ({ row, x0 })))
        .find(({ row, x0 }) => x0 >= 0 && x0 + tw <= W && clear(row, x0, x0 + tw, cx));
      if (!spot) return;
      const { row, x0 } = spot;
      placed.push({ row, x0, x1: x0 + tw, lx: cx });
      const ly = 12 + row * 18;
      c.fillStyle = F1.color.axis;
      c.fillRect(Math.round(cx), ly + 8, 1, Math.max(0, y(1 - s.finish / s.starts) - ly - 12));
      c.fillStyle = F1.color.ink;
      c.textAlign = 'left';
      c.fillText(label, x0, ly);
    });

    // a diamond above each season with a major regulation change (drawn last, so it sits on any leader line)
    const r = W < 560 ? 3.5 : 5;
    c.fillStyle = F1.color.ink;
    RULES.forEach(rule => {
      const i = seasons.findIndex(s => s.year === rule.year);
      if (i < 0) return;
      const cx = m.l + band * (i + 0.5), cy = m.t - 10;
      c.beginPath();
      c.moveTo(cx, cy - r); c.lineTo(cx + r * 0.7, cy); c.lineTo(cx, cy + r); c.lineTo(cx - r * 0.7, cy);
      c.closePath();
      c.fill();
    });
  }

  // drill-down: one horizontal bar per engine maker, with the season average as a reference line
  function drawDetail() {
    if (!seasons || !dwidth || picked === null) return;
    const s = seasons[picked], rows = engineRows(picked), avg = s.mech / s.starts, winner = topWinner(picked);
    const W = dwidth, narrow = W < 560, rowH = 30, barH = 18;
    const c0 = dcanvas.getContext('2d');
    c0.font = `13px ${getComputedStyle(plot).fontFamily}`;
    const labelW = Math.min(narrow ? 110 : 170, Math.max(...rows.map(e => c0.measureText(F1.teamName(e.id)).width)) + 14);
    const m = { t: 28, r: narrow ? 52 : 124, b: 28, l: labelW };
    const H = m.t + rows.length * rowH + m.b, iw = W - m.l - m.r;
    const top = Math.max(0.1, Math.ceil(Math.max(avg, ...rows.map(rate)) * 10) / 10);
    const x = v => m.l + (v / top) * iw;
    // each bar is cut into team segments: a team's failures over all starts with that engine, so they sum to the bar
    const segs = rows.flatMap((e, row) => {
      let sum = 0;
      return teamRows(e).filter(t => t.mech).map(team => {
        const seg = { row, team, x0: x(sum / e.starts), x1: x((sum + team.mech) / e.starts) };
        sum += team.mech;
        return seg;
      });
    });
    const ax = Math.round(x(avg));
    dlayout = { m, rowH, rows, x, segs };
    const c = context(dcanvas, W, H);

    // vertical gridlines and ticks along the bottom
    const step = top / 0.1 > (narrow ? 3 : 6) ? 0.2 : 0.1;
    c.textAlign = 'center';
    for (let v = 0; v <= top + 1e-9; v += step) {
      c.fillStyle = v ? F1.color.grid : F1.color.axis;
      c.fillRect(Math.round(x(v)), m.t - 4, 1, rows.length * rowH + 8);
      c.fillStyle = F1.color.dim;
      c.fillText(`${Math.round(v * 100)}%`, x(v), H - m.b + 16);
    }

    // hovered maker: a wash across its row
    if (dfocus !== null) {
      c.fillStyle = 'rgba(242, 243, 245, 0.08)';
      c.fillRect(0, m.t + dfocus * rowH, W, rowH);
    }

    rows.forEach((e, i) => {
      const cy = m.t + rowH * (i + 0.5);
      c.fillStyle = F1.color.text;
      c.textAlign = 'right';
      c.fillText(F1.teamName(e.id), m.l - 10, cy, m.l - 14);
      // value column on the right
      c.textAlign = 'left';
      c.fillStyle = F1.color.ink;
      const value = F1.pct(rate(e));
      c.fillText(value, m.l + iw + 14, cy);
      if (!narrow && e === winner) {
        c.fillStyle = F1.color.dim;
        c.fillText('· most wins', m.l + iw + 20 + c.measureText(value).width, cy);
      }
    });

    // team segments: a 2px surface gap between teams, rounded at the bar's end; the hovered team lightens
    const bold = `600 12px ${getComputedStyle(plot).fontFamily}`, regular = c.font;
    segs.forEach(sg => {
      const cy = m.t + rowH * (sg.row + 0.5);
      const segsInRow = segs.filter(o => o.row === sg.row);
      const first = segsInRow[0] === sg, last = segsInRow[segsInRow.length - 1] === sg;
      const x0 = sg.x0 + (first ? 0 : 1), w = sg.x1 - x0 - (last ? 0 : 1);
      if (w <= 0) return;
      const r = last ? Math.min(4, w) : 0;
      c.beginPath();
      if (c.roundRect) c.roundRect(x0, cy - barH / 2, w, barH, [0, r, r, 0]); else c.rect(x0, cy - barH / 2, w, barH);
      c.fillStyle = F1.color.orange;
      c.fill();
      if (sg.team === dteam && sg.row === dfocus) { c.fillStyle = 'rgba(255, 255, 255, 0.28)'; c.fill(); }
      // team name inside the segment only when it fits with padding and stays clear of the average line
      c.font = bold;
      const name = F1.teamName(sg.team.id), tw = c.measureText(name).width;
      if (tw + 12 <= w && !(ax >= x0 + 4 && ax <= x0 + 8 + tw)) {
        c.fillStyle = F1.color.bg;
        c.textAlign = 'left';
        c.fillText(name, x0 + 6, cy + 0.5);
      }
      c.font = regular;
    });

    // season average: a hairline through every row, labelled above
    c.fillStyle = F1.color.ink;
    c.fillRect(ax, m.t - 6, 1, rows.length * rowH + 6);
    const label = `Season average ${F1.pct(avg)}`;
    const lw = c.measureText(label).width;
    c.textAlign = 'left';
    c.fillText(label, Math.max(0, Math.min(W - lw, ax - lw / 2)), 12);
  }
})();
