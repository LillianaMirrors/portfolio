/* Shared by the three F1 charts: loads the one CSV, parses it without a library, and owns the colours,
   tooltip, legend, table and resize helpers. Chart colours were checked for colour-vision deficiency and
   contrast against the page background (#15171c) before use. */
(() => {
  const F1 = (window.F1 = {});

  F1.color = {
    blue: '#3987e5', orange: '#d95926', aqua: '#199e70', red: '#e66767', violet: '#9085e9', green: '#008300',
    gray: '#6e7582', text: '#cfd3da', grid: '#2c3039', axis: '#4a505c', dim: '#8d94a1', ink: '#f2f3f5', bg: '#15171c'
  };

  // Minimal RFC 4180 parser: quoted fields, escaped quotes, CRLF or LF.
  function parseCSV(text) {
    const rows = [];
    let row = [], field = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') quoted = false;
        else field += c;
      } else if (c === '"') quoted = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (c !== '\r') field += c;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    const [head, ...body] = rows;
    return body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
  }

  // One row per driver per race. pos is null for anyone not classified (DNF, DSQ, DNQ...).
  F1.rows = fetch('../data/f1-race-results.csv')
    .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); })
    .then(text => parseCSV(text).map(d => ({
      race: +d.raceId,
      year: +d.year,
      team: d.constructorId,
      engine: d.engineManufacturerId,
      grid: d.gridPositionNumber ? +d.gridPositionNumber : null,
      pos: d.positionNumber ? +d.positionNumber : null,
      status: d.positionText,
      reason: d.reasonRetired
    })));

  // A start is any entry that took the green flag: not a non-qualifier, non-starter or exclusion.
  const NON_STARTS = new Set(['DNQ', 'DNPQ', 'DNS', 'EX', 'DNP']);
  F1.started = d => !NON_STARTS.has(d.status);

  // Team and engine-maker ids are slugs; most title-case cleanly, these don't.
  const NAMES = {
    mclaren: 'McLaren', brm: 'BRM', alphatauri: 'AlphaTauri', 'bmw-sauber': 'BMW Sauber', 'lotus-f1': 'Lotus F1',
    ats: 'ATS', bpm: 'BPM', 'bwt-mercedes': 'BWT Mercedes', emw: 'EMW', era: 'ERA', jap: 'JAP', osca: 'OSCA',
    rbpt: 'RBPT', 'honda-rbpt': 'Honda RBPT', tag: 'TAG', 'tag-heuer': 'TAG Heuer', 'pratt-whitney': 'Pratt & Whitney',
    'lea-francis': 'Lea-Francis', 'talbot-lago': 'Talbot-Lago'
  };
  F1.teamName = id => NAMES[id] || id.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');

  F1.pct = (v, digits = 0) => `${(v * 100).toFixed(digits)}%`;

  F1.el = (tag, className, text) => {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text != null) n.textContent = text;
    return n;
  };

  // Legend: a short line key for line charts, a square for bars. Text stays in text colours.
  F1.key = (ul, items, shape) => {
    ul.replaceChildren(...items.map(it => {
      const li = F1.el('li', null, it.label);
      const sw = F1.el('i', shape);
      sw.style.setProperty('--c', it.color);
      li.prepend(sw);
      return li;
    }));
  };

  F1.table = (host, head, rows) => {
    const t = F1.el('table');
    const tr = F1.el('tr');
    head.forEach(h => { const th = F1.el('th', null, h); th.scope = 'col'; tr.append(th); });
    t.createTHead().append(tr);
    const tb = t.createTBody();
    rows.forEach(r => {
      const row = tb.insertRow();
      r.forEach((v, i) => { const c = F1.el(i ? 'td' : 'th', null, v); if (!i) c.scope = 'row'; row.append(c); });
    });
    host.replaceChildren(t);
  };

  // One tooltip for the page. Values lead, labels follow; built with textContent only.
  const tip = F1.el('div', 'tip');
  tip.hidden = true;
  tip.setAttribute('aria-live', 'polite');
  document.body.append(tip);
  F1.tip = {
    show(x, y, title, rows) {
      tip.replaceChildren(F1.el('div', 'tip-h', title), ...rows.map(r => {
        const row = F1.el('div', 'tip-row');
        const sw = F1.el('i');
        if (r.color) sw.style.setProperty('--c', r.color); else sw.style.visibility = 'hidden';
        row.append(sw, F1.el('b', null, r.value), F1.el('span', null, r.label));
        return row;
      }));
      tip.hidden = false;
      const w = tip.offsetWidth, h = tip.offsetHeight, gap = 16;
      let left = x + gap, top = y + gap;
      if (left + w > innerWidth - 8) left = x - gap - w;
      if (top + h > innerHeight - 8) top = y - gap - h;
      tip.style.left = `${Math.max(8, left)}px`;
      tip.style.top = `${Math.max(8, top)}px`;
    },
    hide() { tip.hidden = true; }
  };

  // Calls draw(width) whenever the element's width actually changes. Drawing is deferred out of the observer
  // callback so a redraw that changes the page height (and briefly the scrollbar) doesn't re-trigger it mid-pass.
  F1.onWidth = (el, draw) => {
    let last = 0, timer = 0;
    new ResizeObserver(([entry]) => {
      const w = Math.floor(entry.contentRect.width);
      if (!w || w === last) return;
      last = w;
      clearTimeout(timer);
      timer = setTimeout(() => draw(w));
    }).observe(el);
  };

  F1.fail = (plot, err) => {
    console.error(err);
    plot.replaceChildren(F1.el('p', 'status meta',
      'The chart couldn’t load its data. If you opened this file directly from disk, serve the folder over HTTP instead (for example: python -m http.server).'));
  };

  // Arrow-key stepping shared by all the charts. count may be a function when the number of marks changes.
  F1.keys = (el, total, get, set) => {
    el.addEventListener('keydown', e => {
      const i = get();
      const count = typeof total === 'function' ? total() : total;
      const next = { ArrowRight: (i ?? -1) + 1, ArrowLeft: (i ?? count) - 1, Home: 0, End: count - 1 }[e.key];
      if (e.key === 'Escape') { set(null); return; }
      if (next === undefined) return;
      e.preventDefault();
      set(Math.max(0, Math.min(count - 1, next)));
    });
  };
})();
