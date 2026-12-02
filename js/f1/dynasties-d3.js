/* Question 3, D3.js: each season's race wins split by team. Choosing a team in the legend drops its segments
   to the baseline (a D3 transition) so its share reads on its own across all 77 seasons. */
(() => {
  const fig = document.getElementById('viz-dynasties');
  const plot = fig.querySelector('.plot');
  const readout = fig.querySelector('.readout');
  // Stack order bottom to top. This order passed the adjacent-pair colour-vision check on the dark surface.
  const TEAMS = [
    { id: 'ferrari', label: 'Ferrari', color: F1.color.red },
    { id: 'red-bull', label: 'Red Bull', color: F1.color.blue },
    { id: 'mclaren', label: 'McLaren', color: F1.color.orange },
    { id: 'mercedes', label: 'Mercedes', color: F1.color.aqua },
    { id: 'williams', label: 'Williams', color: F1.color.violet },
    { id: 'lotus', label: 'Lotus', color: F1.color.green },
    { id: 'other', label: 'All other teams', color: F1.color.gray }
  ];
  const RESETS = [2009, 2014, 2022, 2026];
  const named = new Set(TEAMS.map(t => t.id).filter(id => id !== 'other'));
  const colorOf = id => TEAMS.find(t => t.id === (named.has(id) ? id : 'other')).color;
  let seasons, stack, width = 0, isolated = null, focus = null, svg, bars, x, y;

  if (!window.d3) { F1.fail(plot, new Error('D3 did not load')); return; }

  F1.rows.then(rows => {
    const wins = d3.rollup(rows.filter(d => d.pos === 1), v => d3.rollup(v, g => g.length, d => d.team), d => d.year);
    seasons = [...wins].sort((a, b) => a[0] - b[0]).map(([year, teams]) => {
      const total = d3.sum(teams.values());
      const s = { year, total, teams: [...teams].sort((a, b) => b[1] - a[1]) };
      TEAMS.forEach(t => { s[t.id] = 0; });
      for (const [id, n] of teams) s[named.has(id) ? id : 'other'] += n / total;
      return s;
    });
    stack = d3.stack().keys(TEAMS.map(t => t.id))(seasons);

    // legend doubles as the filter: one row of toggle buttons above the chart
    const key = d3.select(fig.querySelector('.key'));
    key.selectAll('li').data(TEAMS).join('li').append('button')
      .attr('type', 'button').attr('aria-pressed', 'false')
      .call(b => b.append('i').attr('class', 'box').style('--c', d => d.color))
      .call(b => b.append('span').text(d => d.label))
      .on('click', (e, d) => {
        isolated = isolated === d.id ? null : d.id;
        key.selectAll('button').attr('aria-pressed', t => t.id === isolated);
        update(true);
      });

    F1.table(fig.querySelector('.table-wrap'),
      ['Season', 'Races won', ...TEAMS.map(t => t.label), 'Top team'],
      seasons.map(s => [s.year, s.total, ...TEAMS.map(t => Math.round(s[t.id] * s.total)), F1.teamName(s.teams[0][0])]));

    F1.onWidth(plot, w => { width = w; render(); });
  }).catch(err => F1.fail(plot, err));

  // isolated team sits on the baseline; everyone else collapses to zero height
  const span = (key, p) => (!isolated ? [p[0], p[1]] : key === isolated ? [0, p[1] - p[0]] : [0, 0]);

  function update(animate) {
    const sel = animate ? bars.transition().duration(650).ease(d3.easeCubicInOut) : bars;
    sel.attr('y', d => y(span(d.key, d.p)[1]))
      .attr('height', d => {
        const [a, b] = span(d.key, d.p);
        return Math.max(0, y(a) - y(b) - (a > 0 ? 1 : 0));
      });

    if (!isolated) {
      readout.textContent = 'All teams. Choose a team above to isolate its share of wins.';
      return;
    }
    const t = TEAMS.find(d => d.id === isolated);
    const total = d3.sum(seasons, s => Math.round(s[isolated] * s.total));
    const best = d3.greatest(seasons, s => s[isolated]);
    const topYears = seasons.filter(s => named.has(isolated) && s.teams[0][0] === isolated && (s.teams.length < 2 || s.teams[1][1] < s.teams[0][1])).length;
    readout.textContent = named.has(isolated)
      ? `${t.label}: ${total} wins. Top-winning team in ${topYears} seasons. Best season ${best.year}, ${F1.pct(best[isolated])} of races.`
      : `All other teams combined: ${total} wins, from 1950s Indianapolis 500 entries to Brawn in 2009.`;
  }

  function render() {
    const W = width, H = W < 560 ? 300 : 370;
    const m = { t: 26, r: 8, b: 30, l: 44 };
    const band = (W - m.l - m.r) / seasons.length;
    x = d3.scaleBand().domain(seasons.map(s => s.year)).range([m.l, W - m.r]).paddingInner(Math.min(0.3, (band >= 6 ? 2 : 1) / band));
    y = d3.scaleLinear().domain([0, 1]).range([H - m.b, m.t]);

    const hadFocus = svg && document.activeElement === svg.node();
    svg = d3.create('svg')
      .attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`)
      .attr('role', 'img').attr('tabindex', 0)
      .attr('aria-label', 'Stacked column chart: share of each season’s race wins by team, 1950 to 2026. Long runs of one colour show dynasties: Ferrari 2000–2004, Mercedes 2014–2020, Red Bull 2022–2023. Arrow keys step through seasons; a data table follows.');

    svg.append('g').selectAll('line').data(y.ticks(4)).join('line')
      .attr('class', d => (d ? 'grid' : 'base'))
      .attr('x1', m.l).attr('x2', W - m.r).attr('y1', d => y(d)).attr('y2', d => y(d));
    svg.append('g').selectAll('text').data(y.ticks(4)).join('text')
      .attr('x', m.l - 8).attr('y', d => y(d)).attr('dy', '0.32em').attr('text-anchor', 'end')
      .text(d3.format('.0%'));

    const step = band * 10 < 40 ? 20 : 10;
    svg.append('g').selectAll('text').data(seasons.filter(s => s.year % step === 0)).join('text')
      .attr('x', s => x(s.year) + x.bandwidth() / 2).attr('y', H - m.b + 18).attr('text-anchor', 'middle')
      .text(s => s.year);

    const wash = svg.append('rect').attr('class', 'wash').attr('y', m.t).attr('height', H - m.t - m.b)
      .attr('width', x.step()).attr('visibility', 'hidden');

    bars = svg.append('g').selectAll('g').data(stack).join('g').attr('fill', l => colorOf(l.key))
      .selectAll('rect').data(l => l.map(p => ({ key: l.key, p, year: p.data.year }))).join('rect')
      .attr('x', d => x(d.year)).attr('width', x.bandwidth());
    update(false);

    // rule-reset markers above the columns
    svg.append('g').selectAll('path').data(RESETS).join('path')
      .attr('class', 'reset')
      .attr('d', d3.symbol(d3.symbolDiamond, W < 560 ? 28 : 40))
      .attr('transform', yr => `translate(${x(yr) + x.bandwidth() / 2},${m.t - 12})`);

    // one hit area per season, the full column step wide
    const pick = (i, cx, cy) => {
      focus = i;
      if (i === null) { wash.attr('visibility', 'hidden'); F1.tip.hide(); return; }
      const s = seasons[i];
      wash.attr('x', x(s.year) - (x.step() - x.bandwidth()) / 2).attr('visibility', 'visible');
      if (cx === undefined) {
        const box = svg.node().getBoundingClientRect();
        cx = box.left + x(s.year) + x.bandwidth() / 2; cy = box.top + m.t;
      }
      const reset = RESETS.includes(s.year) ? ' · rule reset' : '';
      F1.tip.show(cx, cy, `${s.year} · ${s.total} wins${reset}`, s.teams.slice(0, 6).map(([id, n]) => ({
        color: colorOf(id), value: `${n}`, label: `${F1.teamName(id)} · ${F1.pct(n / s.total)}`
      })));
    };
    svg.append('g').selectAll('rect').data(seasons).join('rect')
      .attr('x', s => x(s.year) - (x.step() - x.bandwidth()) / 2).attr('width', x.step())
      .attr('y', m.t).attr('height', H - m.t - m.b).attr('fill', 'transparent')
      .on('pointermove', (e, s) => pick(seasons.indexOf(s), e.clientX, e.clientY))
      .on('pointerleave', () => pick(null));
    svg.on('focus', () => pick(focus ?? seasons.length - 1)).on('blur', () => pick(null));
    F1.keys(svg.node(), seasons.length, () => focus, i => pick(i));

    plot.replaceChildren(svg.node());
    if (hadFocus) svg.node().focus();
  }
})();
