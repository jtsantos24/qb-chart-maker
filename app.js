/* QB chart maker - plain JS + vendored D3. Charts are SVG; PNG export rasterises that same SVG. */
(function () {
  'use strict';
  var D = window.QB_DATA;
  var FONT = '-apple-system,"Helvetica Neue",Arial,sans-serif';
  var INK = '#14213d', MUT = '#5b6679', BLUE = '#2563eb', BG = '#fbfaf7';
  var $ = function (id) { return document.getElementById(id); };

  // ---- stat catalogue (key -> label, number format, wording for the quadrant notes) ----
  var f0 = function (v) { return String(Math.round(v)); };
  var f1 = function (v) { return v.toFixed(1); };
  var STATS = [
    { k: 'ttt', label: 'Avg time to throw (sec)', fmt: function (v) { return v.toFixed(2) + ' s'; }, lo: 'quick release', hi: 'slow release' },
    { k: 'sack_rate', label: 'Sacks per 100 dropbacks', fmt: f1, lo: 'rarely sacked', hi: 'sacked a lot' },
    { k: 'sacks', label: 'Sacks taken', fmt: f0, lo: 'fewer sacks', hi: 'more sacks' },
    { k: 'dropbacks', label: 'Dropbacks', fmt: f0, lo: 'fewer dropbacks', hi: 'more dropbacks' },
    { k: 'scramble_rate', label: 'Scrambles per 100 dropbacks', fmt: f1, lo: 'stays put', hi: 'scrambles often' },
    { k: 'scrambles', label: 'Scrambles', fmt: f0, lo: 'few scrambles', hi: 'many scrambles' },
    { k: 'scramble_fd_pct', label: 'Scramble first-down %', fmt: function (v) { return v.toFixed(1) + '%'; }, lo: 'scrambles rarely convert', hi: 'scrambles often convert' },
    { k: 'pass_att', label: 'Pass attempts (excl. sacks)', fmt: f0, lo: 'fewer throws', hi: 'more throws' },
    { k: 'pass_fd_pct', label: 'Pass first-down %', fmt: function (v) { return v.toFixed(1) + '%'; }, lo: 'throws rarely move the chains', hi: 'throws often move the chains' },
    { k: 'epa_db', label: 'EPA per dropback', fmt: function (v) { return (v >= 0 ? '+' : '') + v.toFixed(2); }, lo: 'costs his offense', hi: 'adds to his offense' },
    { k: 'air_yds', label: 'Avg intended air yards', fmt: f1, lo: 'short throws', hi: 'deep throws' },
    { k: 'aggr', label: 'Aggressiveness (% tight-window throws)', fmt: f1, lo: 'plays it safe', hi: 'tests tight windows' },
    // FTN Data charting (via nflverse, CC-BY-SA 4.0): only filled when a QB's dropbacks are (nearly) all charted
    { k: 'fault_sack_rate', ftn: true, label: 'QB-fault sacks per 100 pass dropbacks (FTN)', fmt: f1, lo: 'few QB-fault sacks', hi: 'many QB-fault sacks' },
    { k: 'fault_sacks', ftn: true, label: 'QB-fault sacks (FTN)', fmt: f0, lo: 'few QB-fault sacks', hi: 'many QB-fault sacks' },
    { k: 'oop_rate', ftn: true, label: 'Left the pocket per 100 dropbacks (FTN)', fmt: f1, lo: 'stays in the pocket', hi: 'leaves the pocket often' },
    { k: 'oop', ftn: true, label: 'Dropbacks that left the pocket (FTN)', fmt: f0, lo: 'rarely leaves the pocket', hi: 'leaves the pocket a lot' }
  ];
  var SB = {}; STATS.forEach(function (s) { SB[s.k] = s; });

  // ---- state ----
  var S = { tab: 'scatter', mode: 'free', season: D.latest, min: 150, qb: null, x: 'ttt', y: 'fault_sack_rate', ftype: 'oop', size: 1350, csv: '', qbPaste: '' };
  var T = {};        // editable text values
  var dirty = {};    // keys the user has typed in (not overwritten by auto text)
  var hiddenLabels = 0;

  // ---- helpers ----
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function last(n) {
    var p = String(n).trim().split(/\s+/);
    while (p.length > 1 && /^(jr\.?|sr\.?|ii|iii|iv|v)$/i.test(p[p.length - 1])) p.pop();
    return p[p.length - 1] || n;
  }
  function median(a) { var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  var ctx = document.createElement('canvas').getContext('2d');
  function tw(text, size, weight) { ctx.font = (weight || 400) + ' ' + size + 'px ' + FONT; return ctx.measureText(text).width; }
  function wrap(text, size, weight, width) {
    var out = [];
    String(text).split('\n').forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean), line = '';
      if (!words.length) { out.push(''); return; }
      words.forEach(function (w) {
        var t = line ? line + ' ' + w : w;
        if (line && tw(t, size, weight) > width) { out.push(line); line = w; } else line = t;
      });
      out.push(line);
    });
    return out;
  }
  // draw wrapped text; returns y below the block
  function text(g, o) {
    var lines = o.width ? wrap(o.text, o.size, o.weight, o.width) : [String(o.text)];
    var lh = o.lh || o.size * 1.25;
    lines.forEach(function (ln, i) {
      var t = g.append('text').attr('x', o.x).attr('y', o.y + i * lh).attr('font-size', o.size)
        .attr('font-weight', o.weight || 400).attr('fill', o.fill || INK).attr('text-anchor', o.anchor || 'start')
        .attr('font-family', FONT).text(ln);
      if (o.italic) t.attr('font-style', 'italic');
      if (o.halo) t.attr('stroke', BG).attr('stroke-width', o.halo).attr('stroke-linejoin', 'round').attr('paint-order', 'stroke');
      if (o.rotate) t.attr('transform', 'rotate(' + o.rotate + ' ' + o.x + ' ' + o.y + ')');
    });
    return o.y + (lines.length - 1) * lh;
  }
  function newSvg(W, H) {
    var host = $('chart'); host.innerHTML = '';
    var svg = d3.select(host).append('svg').attr('xmlns', 'http://www.w3.org/2000/svg')
      .attr('viewBox', '0 0 ' + W + ' ' + H).attr('width', W).attr('height', H)
      .attr('role', 'img').attr('aria-label', 'Chart');
    svg.append('rect').attr('width', W).attr('height', H).attr('fill', BG);
    return svg;
  }
  function curT(k) { return S.tab === 'funnel' ? (T['F:' + k] || '') : (T[k] || ''); }
  function header(svg, W) {
    var y = text(svg, { x: 60, y: 90, text: curT('title'), size: 56, weight: 800, width: W - 120, lh: 64 });
    y = text(svg, { x: 60, y: y + 46, text: curT('subtitle'), size: 28, fill: MUT, width: W - 120, lh: 36 });
    return y + 24;
  }
  function usesFtn() {
    if (S.mode !== 'free') return false;
    return S.tab === 'funnel' ? S.ftype === 'oop' : !!((SB[S.x] || {}).ftn || (SB[S.y] || {}).ftn);
  }
  // returns the y of the first footer line (so layouts can keep clear of it)
  function footer(svg, W, H) {
    var src;
    if (S.mode === 'paste') src = T.source;
    else {
      var s = D.seasons[S.season];
      src = 'Data: nflverse (CC-BY 4.0) · ' + S.season + ' regular season, through week ' + s.through_week + ' · updated ' + (D.data_date || '').slice(0, 10);
      if (usesFtn()) src += '\nQB-fault sacks / left the pocket: FTN Data via nflverse (CC-BY-SA 4.0), charted through week ' + (s.ftn_through_week || '?');
    }
    var n = wrap(src, 20, 400, W - 120).length, y0 = H - 44 - (n - 1) * 25;
    text(svg, { x: 60, y: y0, text: src, size: 20, fill: MUT, width: W - 120, lh: 25 });
    text(svg, { x: W - 60, y: H - 16, text: 'QB chart maker', size: 16, fill: '#9aa4b5', anchor: 'end' });
    return y0 - 20;
  }

  // ---- data access ----
  function seasonQBs() { return D.seasons[S.season].qbs; }
  function freePoints() {
    return seasonQBs().filter(function (q) { return q.dropbacks >= S.min && q[S.x] != null && q[S.y] != null; })
      .map(function (q) { return { id: q.id, name: q.name, x: q[S.x], y: q[S.y], dropbacks: q.dropbacks }; });
  }
  function parseCsv() {
    var rows = [], err = '', xl = '', yl = '';
    var lines = S.csv.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    lines.forEach(function (l, i) {
      var cells = [], cur = '', q = false;
      var delim = l.indexOf('\t') >= 0 ? '\t' : ',';
      for (var c = 0; c < l.length; c++) {
        var ch = l[c];
        if (ch === '"') q = !q; else if (ch === delim && !q) { cells.push(cur.trim()); cur = ''; } else cur += ch;
      }
      cells.push(cur.trim());
      if (cells.length < 3) { err = 'Line ' + (i + 1) + ' needs name,x,y'; return; }
      var x = parseFloat(cells[1]), y = parseFloat(cells[2]);
      if (isNaN(x) || isNaN(y)) {
        if (i === 0) { xl = cells[1]; yl = cells[2]; return; }
        err = 'Line ' + (i + 1) + ': x and y must be numbers'; return;
      }
      rows.push({ id: cells[0], name: cells[0], x: x, y: y });
    });
    return { rows: rows, err: err, xl: xl, yl: yl };
  }
  var PC = { rows: [], err: '', xl: '', yl: '' };

  function points() { return S.mode === 'paste' ? PC.rows : freePoints(); }
  function hlId() { return S.mode === 'paste' ? S.qbPaste : S.qb; }
  function xInfo() { return S.mode === 'paste' ? { fmt: function (v) { return String(+v.toFixed(2)); } } : SB[S.x]; }
  function yInfo() { return S.mode === 'paste' ? { fmt: function (v) { return String(+v.toFixed(2)); } } : SB[S.y]; }

  // ---- auto text ----
  function funnelData() {
    if (S.mode === 'paste') {
      var n = function (id) { return Math.max(0, parseFloat($(id).value) || 0); };
      var b = [{ label: T.f1, n: n('c-n1'), fd: n('c-fd1') }, { label: T.f2, n: n('c-n2'), fd: n('c-fd2') }];
      if (n('c-n3') > 0) b.push({ label: T.f3, n: n('c-n3'), fd: null });
      return { name: $('c-name').value || 'QB', top: T.f0, db: n('c-db'), branches: b };
    }
    var q = seasonQBs().filter(function (z) { return z.id === S.qb; })[0];
    if (!q) return null;
    if (S.ftype === 'oop') {
      if (q.oop == null) return { name: q.name, noFtn: true, db: 0, branches: [] };
      var ob = [{ label: T.f1, n: q.oop_throws, fd: q.oop_throw_fd }, { label: T.f2, n: q.oop_scrambles, fd: q.oop_scramble_fd }];
      if (q.oop_sacks > 0) ob.push({ label: T.f3, n: q.oop_sacks, fd: null });
      return { name: q.name, top: T.f0, db: q.oop, allDb: q.dropbacks, branches: ob };
    }
    var br = [{ label: T.f1, n: q.pass_att, fd: q.pass_fd }, { label: T.f2, n: q.scrambles, fd: q.scramble_fd }];
    if (q.sacks > 0) br.push({ label: T.f3, n: q.sacks, fd: null });
    return { name: q.name, top: T.f0, db: q.dropbacks, branches: br };
  }
  function pct(a, b) { return b > 0 ? 100 * a / b : null; }
  function autoTakeaway(f) {
    if (!f || f.branches.length < 2) return '';
    var a = f.branches[0], b = f.branches[1], pa = pct(a.fd, a.n), pb = pct(b.fd, b.n);
    if (pa == null || pb == null) return last(f.name) + ': not enough numbers for a takeaway.';
    var diff = pb - pa, t = last(f.name) + ': first down on ' + pa.toFixed(0) + '% of "' + a.label.toLowerCase() + '" plays (' + a.n + ') vs ' + pb.toFixed(0) + '% of "' + b.label.toLowerCase() + '" plays (' + b.n + '). ';
    t += Math.abs(diff) < 2 ? 'About the same.' : (diff > 0 ? b.label : a.label) + ' moved the chains ' + Math.abs(diff).toFixed(0) + ' pts more often.';
    if (Math.min(a.n, b.n) < 10) t += ' (Small sample.)';
    return t;
  }
  function qbName(id) {
    if (S.mode === 'paste') return id || '';
    var q = seasonQBs().filter(function (z) { return z.id === id; })[0];
    return q ? q.name : '';
  }
  // pooled QB-fault rate of the QBs currently on the chart (only when that stat is on an axis)
  function pooledNote() {
    if (S.x !== 'fault_sack_rate' && S.y !== 'fault_sack_rate') return '';
    var f = 0, d = 0;
    freePoints().forEach(function (p) { var q = seasonQBs().filter(function (z) { return z.id === p.id; })[0]; if (q && q.pass_dropbacks) { f += q.fault_sacks; d += q.pass_dropbacks; } });
    return d ? ' Pooled QB-fault rate for these QBs: ' + (100 * f / d).toFixed(1) + ' per 100.' : '';
  }
  function autoText() {
    var A = {}, s = D.seasons[S.season], nm = qbName(hlId());
    var xs = SB[S.x], ys = SB[S.y];
    if (S.mode === 'paste') {
      A.xlabel = PC.xl || 'X'; A.ylabel = PC.yl || 'Y';
      A.title = A.ylabel + ' vs ' + A.xlabel;
      A.subtitle = nm ? nm + ' highlighted · ' + PC.rows.length + ' QBs' : PC.rows.length + ' QBs';
      A.source = 'Source: your own numbers';
      A.q_tl = A.q_tr = A.q_bl = A.q_br = '';
    } else {
      A.xlabel = xs.label; A.ylabel = ys.label;
      var lc = function (l) { return l.toLowerCase().replace(/\(.*\)/, '').trim().replace(/qb-fault/g, 'QB-fault'); };
      A.title = S.season + ' QBs: ' + lc(ys.label) + ' vs ' + lc(xs.label);
      var p = freePoints().filter(function (z) { return z.id === S.qb; })[0];
      A.subtitle = (p ? nm + ': ' + xs.fmt(p.x) + ' · ' + ys.fmt(p.y) + '. ' : '') + 'QBs with ' + S.min + '+ dropbacks, ' + S.season + ' season through week ' + s.through_week + '.' + pooledNote();
      A.q_tl = cap(xs.lo + ' · ' + ys.hi); A.q_tr = cap(xs.hi + ' · ' + ys.hi);
      A.q_bl = cap(xs.lo + ' · ' + ys.lo); A.q_br = cap(xs.hi + ' · ' + ys.lo);
    }
    // funnel
    A.f0 = 'Dropbacks'; A.f1 = S.mode === 'paste' ? 'Threw' : 'Stayed and threw'; A.f2 = S.mode === 'paste' ? 'Ran' : 'Scrambled'; A.f3 = S.mode === 'paste' ? 'Other' : 'Sacked';
    if (S.mode === 'free' && S.ftype === 'oop') { A.f0 = 'Left the pocket'; A.f1 = 'Threw on the move'; A.f2 = 'Ran'; A.f3 = 'Sacked out of the pocket'; }
    return A;
  }
  var FKEYS = ['f0', 'f1', 'f2', 'f3'];
  function syncText() {
    var A = autoText();
    Object.keys(A).forEach(function (k) { if (!dirty[k]) T[k] = A[k]; });
    // funnel title/sub/takeaway depend on tab
    var f = funnelData();
    var nm = f ? f.name : '';
    {
      var key = function (k) { return 'F:' + k; };
      var fa = {
        title: S.mode === 'paste' ? nm + ': what happens on dropbacks' : S.ftype === 'oop' ? nm + ': what happens when he leaves the pocket' : nm + ': what happens on a dropback',
        subtitle: S.mode === 'paste' ? 'Your own numbers' : S.ftype === 'oop' && f && f.allDb ? S.season + ' regular season through week ' + D.seasons[S.season].through_week + ' · ' + f.db + ' of ' + f.allDb + ' dropbacks (' + (100 * f.db / f.allDb).toFixed(1) + '%) left the pocket · first-down rate for each' : S.season + ' regular season through week ' + D.seasons[S.season].through_week + ' · scrambles vs throws, first-down rate for each',
        takeaway: autoTakeaway(f)
      };
      Object.keys(fa).forEach(function (k) { if (!dirty[key(k)]) T[key(k)] = fa[k]; });
    }
    // push into inputs (never while the user is typing in that field)
    var put = function (id, v) { var el = $(id); if (el && v != null && el.value !== v && document.activeElement !== el) el.value = v; };
    ['xlabel', 'ylabel', 'q_tl', 'q_tr', 'q_bl', 'q_br', 'source'].forEach(function (k) { put('t-' + k, T[k]); });
    FKEYS.forEach(function (k) { put('t-' + k, T[k]); put('t-' + k + 'b', T[k]); });
    put('t-title', curT('title')); put('t-subtitle', curT('subtitle')); put('t-takeaway', T['F:takeaway']);
  }
  // title/subtitle in the funnel tab use separate keys so each tab keeps its own text
  function textKey(id) {
    var k = id.replace(/^t-/, '').replace(/^(f\d)b$/, '$1');
    if (S.tab === 'funnel' && (k === 'title' || k === 'subtitle' || k === 'takeaway')) return 'F:' + k;
    return k;
  }

  // ---- scatter ----
  function renderScatter() {
    var W = 1080, H = S.size, svg = newSvg(W, H), pts = points();
    hiddenLabels = 0;
    var top = header(svg, W);
    footer(svg, W, H);
    if (pts.length < 3) {
      text(svg, { x: W / 2, y: H / 2, text: 'Need at least 3 QBs to chart.' + (S.mode === 'free' ? ' Try lowering “Min dropbacks”.' : ''), size: 32, fill: MUT, anchor: 'middle', width: 800 });
      return;
    }
    var L = 150, R = W - 50, Tp = top + 10, B = H - 190;
    var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
    var pad = function (a) { var lo = d3.min(a), hi = d3.max(a), d = (hi - lo) || 1; return [lo - d * 0.08, hi + d * 0.08]; };
    var sx = d3.scaleLinear().domain(pad(xs)).range([L, R]).nice(), sy = d3.scaleLinear().domain(pad(ys)).range([B, Tp]).nice();
    var mx = median(xs), my = median(ys), px = sx(mx), py = sy(my);
    var hl = hlId(), hp = pts.filter(function (p) { return p.id === hl; })[0];

    // highlighted quadrant tint
    if (hp) {
      var right = hp.x >= mx, upper = hp.y >= my;
      svg.append('rect').attr('x', right ? px : L).attr('y', upper ? Tp : py).attr('width', right ? R - px : px - L).attr('height', upper ? py - Tp : B - py).attr('fill', 'rgba(37,99,235,0.07)');
    }
    // grid + axes
    var gx = svg.append('g'), gy = svg.append('g');
    sx.ticks(6).forEach(function (t) {
      gx.append('line').attr('x1', sx(t)).attr('x2', sx(t)).attr('y1', Tp).attr('y2', B).attr('stroke', '#e6e9ef').attr('stroke-width', 1.5);
      text(gx, { x: sx(t), y: B + 34, text: String(+t.toFixed(2)), size: 22, fill: MUT, anchor: 'middle' });
    });
    sy.ticks(6).forEach(function (t) {
      gy.append('line').attr('x1', L).attr('x2', R).attr('y1', sy(t)).attr('y2', sy(t)).attr('stroke', '#e6e9ef').attr('stroke-width', 1.5);
      text(gy, { x: L - 12, y: sy(t) + 8, text: String(+t.toFixed(2)), size: 22, fill: MUT, anchor: 'end' });
    });
    svg.append('rect').attr('x', L).attr('y', Tp).attr('width', R - L).attr('height', B - Tp).attr('fill', 'none').attr('stroke', '#c3cad6').attr('stroke-width', 2);
    text(svg, { x: (L + R) / 2, y: B + 78, text: T.xlabel, size: 26, weight: 600, anchor: 'middle', width: R - L });
    text(svg, { x: 44, y: (Tp + B) / 2, text: T.ylabel, size: 26, weight: 600, anchor: 'middle', rotate: -90 });
    // medians
    [[px, Tp, px, B], [L, py, R, py]].forEach(function (c) {
      svg.append('line').attr('x1', c[0]).attr('y1', c[1]).attr('x2', c[2]).attr('y2', c[3]).attr('stroke', '#7b8798').attr('stroke-width', 3).attr('stroke-dasharray', '12 9');
    });

    // occupied rectangles for label placement
    var occ = [];
    function hit(r) { return occ.some(function (o) { return r.x < o.x + o.w && r.x + r.w > o.x && r.y < o.y + o.h && r.y + r.h > o.y; }); }
    function inPlot(r) { return r.x >= L + 2 && r.y >= Tp + 2 && r.x + r.w <= R - 2 && r.y + r.h <= B - 2; }
    // quadrant notes in the four corners
    var notes = [
      ['q_tl', L + 14, Tp + 34, 'start', false, true], ['q_tr', R - 14, Tp + 34, 'end', true, true],
      ['q_bl', L + 14, B - 14, 'start', false, false], ['q_br', R - 14, B - 14, 'end', true, false]
    ];
    var NW = 300, NS = 22, NL = 27;
    notes.forEach(function (n) {
      var str = T[n[0]]; if (!str) return;
      var lines = wrap(str, NS, 600, NW), wmax = d3.max(lines, function (l) { return tw(l, NS, 600); });
      var isHl = hp && ((hp.x >= mx) === n[4]) && ((hp.y >= my) === n[5]);
      var y0 = n[5] ? n[2] : n[2] - (lines.length - 1) * NL;
      text(svg, { x: n[1], y: y0, text: str, size: NS, weight: 600, fill: isHl ? BLUE : '#6b7686', anchor: n[3], width: NW, lh: NL, italic: true, halo: 6 });
      occ.push({ x: n[3] === 'start' ? n[1] : n[1] - wmax, y: y0 - NS, w: wmax, h: lines.length * NL + 6 });
    });
    // dots occupy space too
    pts.forEach(function (p) { occ.push({ x: sx(p.x) - 11, y: sy(p.y) - 11, w: 22, h: 22 }); });

    // dots
    var dots = svg.append('g');
    pts.forEach(function (p) {
      if (p === hp) return;
      dots.append('circle').attr('cx', sx(p.x)).attr('cy', sy(p.y)).attr('r', 8).attr('fill', '#64748b').attr('fill-opacity', 0.85).attr('stroke', '#fff').attr('stroke-width', 1.5);
    });
    // labels (greedy, skip when nothing fits)
    var FS = 21, cand = [[13, 6, 'start'], [-13, 6, 'end'], [0, -14, 'middle'], [0, 28, 'middle'], [13, -10, 'start'], [-13, -10, 'end'], [13, 22, 'start'], [-13, 22, 'end']];
    function place(p, label, size, weight, fill) {
      var w = tw(label, size, weight), x = sx(p.x), y = sy(p.y);
      for (var i = 0; i < cand.length; i++) {
        var c = cand[i], rx = c[2] === 'start' ? x + c[0] : c[2] === 'end' ? x + c[0] - w : x - w / 2;
        var r = { x: rx, y: y + c[1] - size, w: w, h: size + 4 };
        // own dot rect is in occ; shrink check by ignoring it
        var self = { x: x - 11, y: y - 11, w: 22, h: 22 };
        occ.splice(occ.indexOf(occ.filter(function (o) { return o.x === self.x && o.y === self.y; })[0]), 1);
        var ok = inPlot(r) && !hit(r);
        occ.push(self);
        if (ok) { occ.push(r); text(svg, { x: x + c[0], y: y + c[1], text: label, size: size, weight: weight, fill: fill, anchor: c[2], halo: 5 }); return true; }
      }
      return false;
    }
    var ordered = pts.filter(function (p) { return p !== hp; }).sort(function (a, b) { return (b.dropbacks || 0) - (a.dropbacks || 0); });
    // highlighted label first so it always gets a spot
    if (hp) {
      var hr = 30, hx = sx(hp.x), hy = sy(hp.y);
      svg.append('circle').attr('cx', hx).attr('cy', hy).attr('r', 28).attr('fill', 'none').attr('stroke', BLUE).attr('stroke-width', 7);
      svg.append('circle').attr('cx', hx).attr('cy', hy).attr('r', 10).attr('fill', BLUE).attr('stroke', '#fff').attr('stroke-width', 2);
      occ.push({ x: hx - 36, y: hy - 36, w: 72, h: 72 });
      var lab = hp.name, w = tw(lab, hr, 800), cands = [[40, 10, 'start'], [-40, 10, 'end'], [0, -44, 'middle'], [0, 62, 'middle']], done = false;
      cands.forEach(function (c) {
        if (done) return;
        var rx = c[2] === 'start' ? hx + c[0] : c[2] === 'end' ? hx + c[0] - w : hx - w / 2, r = { x: rx, y: hy + c[1] - hr, w: w, h: hr + 6 };
        if (inPlot(r) && !hit(r)) { done = true; occ.push(r); text(svg, { x: hx + c[0], y: hy + c[1], text: lab, size: hr, weight: 800, fill: BLUE, anchor: c[2], halo: 7 }); }
      });
      if (!done) { var a = hx > (L + R) / 2 ? 'end' : 'start'; text(svg, { x: hx + (a === 'end' ? -40 : 40), y: hy + 10, text: lab, size: hr, weight: 800, fill: BLUE, anchor: a, halo: 7 }); }
    }
    ordered.forEach(function (p) { if (!place(p, S.mode === 'paste' ? p.name : last(p.name), FS, 500, '#273449')) hiddenLabels++; });
  }

  // ---- funnel ----
  var COLORS = ['#0f766e', '#d97706', '#64748b'];
  function renderFunnel() {
    var W = 1080, H = S.size, svg = newSvg(W, H), f = funnelData();
    var compact = H < 1200;
    var top = header(svg, W);
    var footTop = footer(svg, W, H);
    if (f && f.noFtn) { text(svg, { x: W / 2, y: H / 2, text: 'No FTN charting for ' + f.name + ' in ' + S.season + '. Pick another QB or season, or use “All dropbacks”.', size: 32, fill: MUT, anchor: 'middle', width: 800 }); $('status').textContent = ''; return; }
    if (!f || f.db <= 0) { text(svg, { x: W / 2, y: H / 2, text: 'Pick a QB or enter a top-box number above zero.', size: 32, fill: MUT, anchor: 'middle', width: 800 }); return; }
    var X0 = 80, FW = W - 160, barY = top + 20, barH = compact ? 78 : 96, cardY = barY + barH + (compact ? 120 : 190), cardH = compact ? 330 : 400;
    var k = f.branches.length, gap = 24, cw = (FW - gap * (k - 1)) / k;
    // top bar: proportional segments
    svg.append('rect').attr('x', X0).attr('y', barY).attr('width', FW).attr('height', barH).attr('rx', 14).attr('fill', '#334155');
    var cum = 0, total = f.db, over = f.branches.reduce(function (s, b) { return s + b.n; }, 0) > total;
    var denom = Math.max(total, f.branches.reduce(function (s, b) { return s + b.n; }, 0));
    var segs = svg.append('g');
    f.branches.forEach(function (b, i) {
      var x1 = X0 + FW * cum / denom, w = FW * b.n / denom, cx0 = X0 + i * (cw + gap);
      var col = COLORS[i % 3];
      // band from segment to card
      var y1 = barY + barH, y2 = cardY, ym = (y1 + y2) / 2;
      segs.append('path').attr('d', 'M' + x1 + ',' + y1 + ' C' + x1 + ',' + ym + ' ' + cx0 + ',' + ym + ' ' + cx0 + ',' + y2 + ' L' + (cx0 + cw) + ',' + y2 + ' C' + (cx0 + cw) + ',' + ym + ' ' + (x1 + w) + ',' + ym + ' ' + (x1 + w) + ',' + y1 + ' Z').attr('fill', col).attr('fill-opacity', 0.16);
      segs.append('rect').attr('x', x1).attr('y', barY).attr('width', Math.max(w, 2)).attr('height', barH).attr('fill', col).attr('rx', 6);
      cum += b.n;
    });
    text(svg, { x: X0 + 20, y: barY + barH / 2 + 12, text: f.top + ' · ' + Math.round(f.db), size: 34, weight: 800, fill: '#fff', halo: 0 });
    // white text sits on the first segment; add a dark backing so it stays readable on any share
    // cards
    f.branches.forEach(function (b, i) {
      var cx0 = X0 + i * (cw + gap), col = COLORS[i % 3], g = svg.append('g');
      g.append('rect').attr('x', cx0).attr('y', cardY).attr('width', cw).attr('height', cardH).attr('rx', 18).attr('fill', '#fff').attr('stroke', col).attr('stroke-width', 4);
      var ty = text(g, { x: cx0 + 20, y: cardY + 52, text: b.label, size: k === 3 ? 30 : 34, weight: 800, fill: col, width: cw - 40, lh: 36 });
      text(g, { x: cx0 + 20, y: ty + 40, text: Math.round(b.n) + ' · ' + (100 * b.n / f.db).toFixed(1) + '% of ' + f.top.toLowerCase(), size: 22, fill: MUT, width: cw - 40, lh: 28 });
      var p = b.fd == null ? null : pct(b.fd, b.n);
      var by = cardY + cardH - 190;
      if (p == null) {
        text(g, { x: cx0 + 20, y: by + 60, text: 'No first-down rate for this branch', size: 24, fill: '#94a3b8', width: cw - 40 });
      } else {
        text(g, { x: cx0 + 20, y: by + 80, text: p.toFixed(1) + '%', size: k === 3 ? 76 : 96, weight: 800, fill: INK });
        text(g, { x: cx0 + 20, y: by + 118, text: 'first down (' + Math.round(b.fd) + ' of ' + Math.round(b.n) + ')', size: 22, fill: MUT, width: cw - 40 });
        g.append('rect').attr('x', cx0 + 20).attr('y', by + 138).attr('width', cw - 40).attr('height', 14).attr('rx', 7).attr('fill', '#e4e8ef');
        g.append('rect').attr('x', cx0 + 20).attr('y', by + 138).attr('width', Math.max(0, Math.min(1, p / 100)) * (cw - 40)).attr('height', 14).attr('rx', 7).attr('fill', col);
      }
    });
    // takeaway
    var ty0 = cardY + cardH + (compact ? 28 : 44), tl = wrap(T['F:takeaway'] || '', 32, 700, FW - 60), th = tl.length * 42 + 36;
    if (T['F:takeaway']) {
      svg.append('rect').attr('x', X0).attr('y', ty0).attr('width', FW).attr('height', th).attr('rx', 16).attr('fill', INK);
      text(svg, { x: X0 + 30, y: ty0 + 52, text: T['F:takeaway'], size: 32, weight: 700, fill: '#fff', width: FW - 60, lh: 42 });
    }
    var status = [];
    if (over) status.push('Branch counts add up to more than the top number.');
    else if (Math.abs(cum - total) > 0.5) status.push('Branch counts add to ' + Math.round(cum) + ', top number is ' + Math.round(total) + ' (gap is left blank).');
    if (ty0 + (T['F:takeaway'] ? th : 0) > footTop) status.push('Takeaway is long; it may overlap the footer. Shorten it or use the portrait size.');
    $('status').textContent = status.join(' ');
  }

  // ---- UI wiring ----
  function fillSelect(sel, items, cur) {
    sel.innerHTML = '';
    items.forEach(function (it) { var o = document.createElement('option'); o.value = it[0]; o.textContent = it[1]; if (it[0] === cur) o.selected = true; sel.appendChild(o); });
  }
  function refreshQBOptions() {
    var qbs = seasonQBs();
    if (S.tab === 'scatter') {
      var okIds = freePoints().map(function (p) { return p.id; });
      qbs = qbs.filter(function (q) { return okIds.indexOf(q.id) >= 0; });
    }
    if (!qbs.some(function (q) { return q.id === S.qb; })) { S.qb = defaultQB(qbs); }
    fillSelect($('qb'), qbs.map(function (q) { return [q.id, q.name + ' (' + q.dropbacks + ')']; }), S.qb);
    $('qb-label').textContent = S.tab === 'scatter' ? 'Highlight QB' : 'QB';
  }
  function defaultQB(qbs) {
    var d = qbs.filter(function (q) { return /Darnold/.test(q.name); })[0];
    return (d || qbs[0] || {}).id || null;
  }
  function refreshPasteQB() {
    var names = PC.rows.map(function (r) { return [r.name, r.name]; });
    if (!names.some(function (n) { return n[0] === S.qbPaste; })) S.qbPaste = names.length ? names[0][0] : '';
    fillSelect($('qb-paste'), names, S.qbPaste);
  }
  function applyVisibility() {
    var sc = S.tab === 'scatter', paste = S.mode === 'paste';
    $('scatter-ctl').hidden = !sc; $('funnel-ctl').hidden = sc;
    $('free-ctl').hidden = paste;
    $('paste-scatter').hidden = !(sc && paste); $('stat-pick').hidden = paste;
    $('paste-funnel').hidden = !(!sc && paste); $('free-funnel-labels').hidden = paste; $('free-funnel-type').hidden = paste;
    $('source-row').hidden = !paste;
    $('min').closest('label').hidden = !sc;
    $('tab-scatter').classList.toggle('on', sc); $('tab-funnel').classList.toggle('on', !sc);
    $('tab-scatter').setAttribute('aria-selected', sc); $('tab-funnel').setAttribute('aria-selected', !sc);
    $('t-title').value = curT('title'); $('t-subtitle').value = curT('subtitle');
  }
  function onText(e) {
    var id = e.target.id, k = textKey(id);
    T[k] = e.target.value; dirty[k] = true;
    if (/^f\d$/.test(k)) { var o = $('t-' + k + (id.slice(-1) === 'b' ? '' : 'b')); if (o) o.value = e.target.value; }
    draw();
  }
  // honest context for the FTN QB-fault stat: charters' flags can be revised, and seasons are not directly comparable
  function ftnNote() {
    if (S.x !== 'fault_sack_rate' && S.y !== 'fault_sack_rate') return '';
    var cur = D.seasons[S.season], lg = cur && cur.ftn_league;
    if (!lg) return 'No FTN charting for this season yet.';
    var other = Object.keys(D.seasons).filter(function (k) { return k !== S.season && D.seasons[k].ftn_league; }).sort(function (a, b) { return b - a; })[0];
    var t = 'FTN charting through week ' + cur.ftn_through_week + '. All-QB rate ' + lg.fault_sack_rate.toFixed(1) + ' per 100 pass dropbacks in ' + S.season;
    if (other) t += ' vs ' + D.seasons[other].ftn_league.fault_sack_rate.toFixed(1) + ' in ' + other;
    return t + '. QB-fault is a charter’s judgement and flags can change, so compare QBs within one season.';
  }
  function draw() {
    if (S.tab === 'scatter') {
      // scatter keeps its own title/subtitle under plain keys; funnel under F:
      renderScatter();
      $('status').textContent = [S.mode === 'free' && hiddenLabels ? hiddenLabels + ' name labels hidden to avoid overlap (raise Min dropbacks to show fewer dots).' : '', S.mode === 'free' ? ftnNote() : ''].filter(Boolean).join(' ');
      if (S.mode === 'paste') $('status').textContent = PC.err || '';
    } else renderFunnel();
  }
  function full() { // recompute auto text + redraw
    if (S.tab === 'scatter') { /* ensure scatter title keys */ }
    syncText();
    draw();
    var s = D.seasons[S.season];
    $('dataline').textContent = 'Data: nflverse · ' + S.season + ' through week ' + s.through_week + ' · data updated ' + (D.data_date || '').slice(0, 10) + (s.ftn_through_week ? ' · FTN charting through week ' + s.ftn_through_week : '');
  }

  function exportPng() {
    var svg = document.querySelector('#chart svg'); if (!svg) return;
    var W = 1080, H = S.size, c = svg.cloneNode(true);
    c.setAttribute('width', W); c.setAttribute('height', H);
    var xml = new XMLSerializer().serializeToString(c);
    var img = new Image();
    img.onload = function () {
      var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      var g = cv.getContext('2d'); g.fillStyle = BG; g.fillRect(0, 0, W, H); g.drawImage(img, 0, 0, W, H);
      cv.toBlob(function (blob) {
        var who = (S.tab === 'funnel' ? (funnelData() || {}).name : qbName(S.mode === 'paste' ? hlId() : S.qb)) || 'chart';
        var a = document.createElement('a'), nm = S.tab + '-' + String(who).toLowerCase().replace(/[^a-z0-9]+/g, '-') + (S.mode === 'free' ? '-' + S.season : '') + '-' + W + 'x' + H + '.png';
        a.href = URL.createObjectURL(blob); a.download = nm; document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
        $('status').textContent = 'Saved ' + nm + ' (' + Math.round(blob.size / 1024) + ' KB). On iPhone: tap the download arrow in Safari or open Files > Downloads.';
      }, 'image/png');
    };
    img.onerror = function () { $('status').textContent = 'Could not make the PNG in this browser.'; };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
  }

  function init() {
    var seasons = Object.keys(D.seasons).sort(function (a, b) { return b - a; });
    fillSelect($('season'), seasons.map(function (s) { return [s, s + ' (through wk ' + D.seasons[s].through_week + ')']; }), S.season);
    var opts = STATS.map(function (s) { return [s.k, s.label]; });
    fillSelect($('xstat'), opts, S.x); fillSelect($('ystat'), opts, S.y);
    $('credit').innerHTML = 'Data: <a href="https://github.com/nflverse/nflverse-data" target="_blank" rel="noopener">nflverse</a> (CC-BY 4.0) · QB-fault sacks and left-the-pocket: <a href="https://ftnfantasy.com/data" target="_blank" rel="noopener">FTN Data</a> via nflverse (<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC-BY-SA 4.0</a>; charted within ~48 h of each game) · updated ' + (D.data_date || '').slice(0, 10);
    $('csv').value = ''; S.csv = '';
    refreshQBOptions(); applyVisibility(); full();

    document.querySelectorAll('.tab').forEach(function (b) {
      b.addEventListener('click', function () { S.tab = b.dataset.tab; applyVisibility(); refreshQBOptions(); full(); });
    });
    document.querySelectorAll('input[name=mode]').forEach(function (r) {
      r.addEventListener('change', function () { if (r.checked) { S.mode = r.value; dirty = {}; applyVisibility(); full(); } });
    });
    $('ftype').value = S.ftype;
    $('ftype').addEventListener('change', function (e) {
      S.ftype = e.target.value; ['f0', 'f1', 'f2', 'f3', 'F:title', 'F:subtitle', 'F:takeaway'].forEach(function (k) { delete dirty[k]; });
      full();
    });
    $('season').addEventListener('change', function (e) { S.season = e.target.value; refreshQBOptions(); full(); });
    $('min').addEventListener('input', function (e) { var v = parseInt(e.target.value, 10); S.min = isNaN(v) ? 0 : Math.max(0, v); refreshQBOptions(); full(); });
    $('qb').addEventListener('change', function (e) { S.qb = e.target.value; full(); });
    $('qb-paste').addEventListener('change', function (e) { S.qbPaste = e.target.value; full(); });
    $('xstat').addEventListener('change', function (e) { S.x = e.target.value; ['xlabel', 'q_tl', 'q_tr', 'q_bl', 'q_br', 'title'].forEach(function (k) { delete dirty[k]; }); refreshQBOptions(); full(); });
    $('ystat').addEventListener('change', function (e) { S.y = e.target.value; ['ylabel', 'q_tl', 'q_tr', 'q_bl', 'q_br', 'title'].forEach(function (k) { delete dirty[k]; }); refreshQBOptions(); full(); });
    $('size').addEventListener('change', function (e) { S.size = +e.target.value; draw(); });
    $('csv').addEventListener('input', function (e) {
      S.csv = e.target.value; PC = parseCsv(); refreshPasteQB();
      ['xlabel', 'ylabel', 'title'].forEach(function (k) { delete dirty[k]; });
      var m = $('csv-msg'); m.className = 'hint' + (PC.err ? ' err' : '');
      m.textContent = PC.err || (PC.rows.length ? PC.rows.length + ' rows read.' : '');
      full();
    });
    ['t-title', 't-subtitle', 't-xlabel', 't-ylabel', 't-q_tl', 't-q_tr', 't-q_bl', 't-q_br', 't-source', 't-takeaway', 't-f0', 't-f1', 't-f2', 't-f3', 't-f1b', 't-f2b', 't-f3b'].forEach(function (id) {
      $(id).addEventListener('input', onText);
    });
    ['c-name', 'c-db', 'c-n1', 'c-fd1', 'c-n2', 'c-fd2', 'c-n3'].forEach(function (id) { $(id).addEventListener('input', full); });
    $('reset-text').addEventListener('click', function () { dirty = {}; T = {}; full(); applyVisibility(); });
    $('zoom').addEventListener('click', function () {
      var on = $('chart').classList.toggle('zoom'); $('zoom').setAttribute('aria-pressed', on);
      $('zoom').textContent = on ? 'Zoom out' : 'Zoom chart (scroll to pan)';
    });
    $('export').addEventListener('click', exportPng);
  }
  init();
  window.__qb = { S: S, T: T };
})();
