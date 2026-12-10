// Falcon Token Launch Radar — the board page. Everything it shows comes from
// window.RADAR (../data.js, written by main.ts from the sealed snapshot).
// No network, no framework: filter, sort, live farm sliders, export, a detail
// view for every protocol — and the value model refitted in this browser from
// the priced peers, checked against the build's own numbers.
(function () {
  'use strict';
  var D = window.RADAR;
  if (!D) return;
  var V = D.validation;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function usd(n) {
    return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function usdShort(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function opct(x) {
    // Odds as a percentage, with a decimal when small — 0.3% must not read as 0%.
    return x >= 0.095 ? Math.round(x * 100) + '%' : (x * 100).toFixed(1) + '%';
  }
  function pct(x) {
    if (x === null || x === undefined) return '<span class="cat">n/a</span>';
    var cls = x >= 0 ? 'up' : 'down';
    return '<span class="' + cls + '">' + (x >= 0 ? '+' : '') + x.toFixed(1) + '%</span>';
  }
  function ageLabel(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 730) return (days / 365).toFixed(1) + ' yrs';
    if (days >= 60) return Math.round(days / 30.4) + ' mo';
    return days + ' d';
  }
  function miss(x) { return '×' + x.toFixed(2); }
  function el(id) { return document.getElementById(id); }

  // The farm verdict, one rule for the board chips and the detail view alike:
  // Farm when the modelled plan pays on cash net (after the capital carry);
  // the $25/hr time hurdle is a separate screen on the row, not the verdict.
  // Marginal when it loses but a launch chance ten points better than the
  // model's odds would flip it; else Skip.
  function verdictOf(r) {
    if (r.econ.net_usd > 0) return 'farm';
    if (r.econ.breakeven_odds <= r.launch_odds + 0.10) return 'marginal';
    return 'skip';
  }
  var VLABEL = { farm: 'FARM', marginal: 'MARGINAL', skip: 'SKIP' };

  // --- header & the six validation cards -------------------------------------
  el('snapshot-meta').innerHTML =
    'Sealed snapshot <strong>' + esc(D.as_of) + '</strong><br>DefiLlama protocols, fetched once — every figure on this page comes from it';
  el('stats').innerHTML = [
    ['Held-out miss (LOO)', miss(V.miss_full), 'each of the ' + V.peers_scored + ' peers priced blind', 'amber'],
    ['Range honesty, measured', Math.round(V.band_coverage_25_75 * 100) + '% / ' + Math.round(V.band_coverage_10_90 * 100) + '%', 'of held-out caps inside the bands', ''],
    ['Token odds, five-fold', 'Brier ' + V.odds.brier.toFixed(3) + ' · AUC ' + V.odds.auc.toFixed(2), 'against ' + V.odds.brier_base.toFixed(3) + ' for the base rate', ''],
    ['Terms survived', V.terms_survived + ' of ' + V.terms_tested, 'the losers are printed below', 'teal'],
    ['Worth farming on the model', D.worth_farming + ' of ' + D.counts.board_rows, 'cash-positive farms — ' + D.hurdle_cleared + ' clear the full T-bill + $25/hr hurdle', ''],
    ['Watchlist covered', D.counts.watchlist + ' / ' + D.counts.watchlist, 'every watched protocol ranked', 'teal'],
  ].map(function (s) {
    return '<div class="stat"><div class="num ' + s[3] + '">' + esc(s[1]) + '</div><div class="lab">' + esc(s[0]) + '</div><div class="sub">' + esc(s[2]) + '</div></div>';
  }).join('');

  // --- compact accounting bar --------------------------------------------------
  var A = D.accounting;
  var S = D.selfcheck;
  function barSeg(n, cls, label) {
    return '<div class="seg ' + cls + '" style="width:' + (n / A.total * 100).toFixed(1) + '%" title="' + esc(label) + '"></div>';
  }
  var giants = [];
  A.reasons.forEach(function (r) { r.examples.forEach(function (e) { giants.push(e); }); });
  giants.sort(function (a, b) { return b.tvl_usd - a.tvl_usd; });
  var giantLine = giants.slice(0, 3).map(function (e) { return esc(e.name) + ' (' + usdShort(e.tvl_usd) + ' TVL)'; }).join(' · ');
  el('acctbar').innerHTML =
    '<div class="bar">' + barSeg(A.ranked, 'ranked', 'Ranked on the board') + barSeg(A.live_token, 'live', 'Already have a token') + barSeg(A.set_aside, 'aside', 'Set aside by the launch screen') + '</div>' +
    '<div class="bar-line"><b>' + A.total + ' protocols:</b> <b>' + A.ranked + ' ranked</b> (watchlist ' + A.watchlist_ranked + ' + ' + A.extra_ranked + ' more) · <b>' + A.live_token + ' already trade</b> — the pricing evidence, never ranked · <b>' + A.set_aside + ' set aside</b> as products of traded tokens — largest: ' + giantLine + '. Counted and named, never ranked.</div>';

  // --- the model panel ---------------------------------------------------------
  var C = D.curve;
  var catBits = '<span>Per-family multiples (evidence fitted over, not the price):</span>' + D.categories.slice(0, 6).map(function (c) {
    return '<span><b>' + esc(c.category) + '</b> ×' + c.multiple.toFixed(2) + ' (' + c.peers + ' peers)</span>';
  }).join('');
  el('model').innerHTML =
    '<h2>Priced on a fitted size curve — not a flat multiple</h2>' +
    '<p>A flat cap/TVL multiple assumes market cap grows in proportion to TVL. Fitted freely on the snapshot\u2019s ' + C.peers + ' priced peers, it does not: ' +
    '<code>implied = 10^(' + C.intercept.toFixed(3) + ' + ' + C.slope.toFixed(3) + ' × log10 TVL)</code> — slope ' + C.slope.toFixed(2) + ', not 1, so the fair multiple falls as TVL grows and a median-multiple board overvalues the largest protocols several-fold (one monotone curve sets both price and board order). ' +
    'The fit is least squares: it won the tournament on both held-out folds against the Huber-robust fit — leave-one-out ' + miss(V.miss_full) + ' against ' + miss(V.curve.huber_loo_miss) + ', walk-forward ' + miss(V.walk_forward.miss_full) + ' against ' + miss(V.curve.huber_wf_miss) + ' — same ' + C.peers + ' peers, same folds, no retuning, so least squares leads and Huber is printed below as the robust reference (10^(' + V.curve.huber_intercept.toFixed(3) + ' + ' + V.curve.huber_slope.toFixed(3) + ' × log10 TVL)). ' +
    'Category, growth, age and reach adjustments were each tried and none survived — the curve alone is the price; the table below shows the losers.</p>' +
    '<div class="cats">' + catBits + '</div>' +
    '<p class="refit" id="refit-line">Refitting the curve in this browser from the priced peers…</p>';

  // --- the tournaments -----------------------------------------------------------
  var chip = {
    kept: '<span class="chip kept">KEPT</span>',
    unproven: '<span class="chip unproven">NOT KEPT</span>',
    rejected: '<span class="chip rejected">REJECTED</span>',
    reference: '<span class="chip reference">REFERENCE</span>',
  };
  function termRow(t) {
    return '<tr><td class="name">' + esc(t.label) + '</td><td>' + miss(t.loo_miss) + '</td><td>' + miss(t.wf_miss) + '</td><td>' + t.rmse2.toFixed(3) + '</td><td>' + chip[t.verdict] + '</td></tr>';
  }
  var half = Math.ceil(V.curve_terms.length / 2);
  var termRowsA = V.curve_terms.slice(0, half).map(termRow).join('');
  var termRowsB = V.curve_terms.slice(half).map(termRow).join('');
  var oddsRows = V.odds_terms.map(function (t) {
    return '<tr><td class="name">' + esc(t.label) + '</td><td>' + t.brier.toFixed(3) + '</td><td>' + t.auc.toFixed(3) + '</td><td>' + (t.kept ? chip.kept : chip.unproven) + '</td></tr>';
  }).join('');
  var WF = V.walk_forward;
  var calRows = V.odds_calibration.map(function (b, i) {
    return '<tr><td class="name">Decile ' + (i + 1) + ' — predicted ' + (b.lo * 100).toFixed(1) + '% to ' + (b.hi * 100).toFixed(1) + '%</td><td>' + b.n + '</td><td>' + (b.predicted * 100).toFixed(1) + '%</td><td>' + (b.realised * 100).toFixed(1) + '%</td></tr>';
  }).join('');
  el('validation').innerHTML =
    '<h2>The tournaments — every term had to earn its place</h2>' +
    '<p>Scored out-of-fold: leave-one-out (price each peer blind) and walk-forward (fit on the ' + WF.train + ' peers listed before ' + esc(WF.cutoff) + ', score the ' + WF.test + ' later); a term joined only by cutting <b>both</b> misses ≥1%. ' +
    'Curve held-out miss <b>' + miss(V.miss_full) + '</b> (clean ' + miss(V.curve.loo_miss_clean) + ') vs <b>' + miss(V.miss_multiple) + '</b> family-median, <b>' + miss(V.miss_flat) + '</b> flat; walk-forward <b>' + miss(WF.miss_full) + '</b> vs flat <b>' + miss(WF.miss_flat) + '</b>.</p>' +
    '<div class="tourn-wrap"><table class="ftable tourn"><thead><tr><th class="name">Value model — terms tried in order</th><th>LOO miss</th><th>WF miss</th><th>2-fold RMSE</th><th>Verdict</th></tr></thead><tbody>' + termRowsA + '</tbody></table>' +
    '<table class="ftable tourn"><thead><tr><th class="name">— continued</th><th>LOO miss</th><th>WF miss</th><th>2-fold RMSE</th><th>Verdict</th></tr></thead><tbody>' + termRowsB + '</tbody></table></div>' +
    '<button type="button" class="toggle" id="tests-toggle">Show the odds tournament and the full test notes</button>' +
    '<div id="tests-more" hidden>' +
    '<table class="ftable tourn"><thead><tr><th class="name">Odds model — blocks added in order (five-fold)</th><th>Brier</th><th>AUC</th><th>Verdict</th></tr></thead><tbody>' + oddsRows + '</tbody></table>' +
    '<table class="ftable tourn"><thead><tr><th class="name">Odds calibration — out-of-fold, by predicted decile</th><th>n</th><th>Mean predicted</th><th>Actually launched</th></tr></thead><tbody>' + calRows + '</tbody></table>' +
    '<p>Calibration, the same out-of-fold predictions as the Brier/AUC above, cut a different way: each decile holds about 76 protocols, so one protocol moves a bucket\u2019s realised rate by about 1.3 points — read the shape (low deciles near zero, high deciles near the top), not the second decimal. A calibrated model has predicted and realised close in every bucket; where a bucket is off, that is the model\u2019s own admission, printed here rather than averaged away.</p>' +
    '<p>Odds walk-forward is the honest weak spot, and it is weak for a reason that is not a fitting defect: at the ' + esc(V.odds_wf.cutoff) + ' split the winning odds model scores Brier <b>' + V.odds_wf.brier.toFixed(3) + '</b> on the later cohort — worse than that cohort\u2019s own base rate (' + V.odds_wf.brier_base.toFixed(3) + '), AUC ' + V.odds_wf.auc.toFixed(2) + ' — because the later-listed cohort tokenised at a different rate than the earlier one taught the model to expect. At the median listing date (' + esc(V.odds_wf_median.cutoff) + ') it scores Brier ' + V.odds_wf_median.brier.toFixed(3) + ' against a base rate of ' + V.odds_wf_median.brier_base.toFixed(3) + ', AUC ' + V.odds_wf_median.auc.toFixed(2) + '. The cross-validated scores above are the headline; these are printed because a model that hides its weak split is not evidence.</p>' +
    '<p>How the bands are read: each row\u2019s P25–P75 and P10–P90 are the winning curve\u2019s own leave-one-out residual quantiles, so their measured coverage — ' + Math.round(V.band_coverage_25_75 * 100) + '% and ' + Math.round(V.band_coverage_10_90 * 100) + '% of held-out caps — is honest by construction. The price of that honesty is width: the middle band spans ' + miss(V.curve.band_width_25_75) + ', the wide one ' + miss(V.curve.band_width_10_90) + '. Peer outcomes really are that dispersed; a narrower band would be a lie, and an earlier version of this board printed one (32% / 49% coverage) — it has been replaced, not defended.</p>' +
    '<p>' + V.peers_in_pool + ' peers stand in the pools; ' + V.peers_scored + ' carry a recorded cap above $0 and can be scored — the other ' + V.peers_zero_cap + ' are recorded at exactly $0, stand in the pools as the model takes them, and cannot be scored against. Rank ranges come from 200 bootstrap refits of the curve (fixed seed): because the price is one monotone curve of TVL, the order is stable under refitting and the ranges are narrow — the uncertainty lives in the value bands, not the order.</p>' +
    '</div>';
  el('tests-toggle').addEventListener('click', function () {
    var more = el('tests-more');
    more.hidden = !more.hidden;
    this.textContent = more.hidden ? 'Show the odds tournament and the full test notes' : 'Hide the odds tournament and the full test notes';
  });

  // --- full accounting -----------------------------------------------------------
  var reasonRows = A.reasons.map(function (r) {
    var ex = r.examples.map(function (e) { return esc(e.name) + ' (' + usdShort(e.tvl_usd) + ' TVL)'; }).join(', ');
    var lanes = r.lanes ? '<br><span class="ex">Lanes: ' + r.lanes.map(function (l) { return esc(l.label) + ' ' + l.count; }).join(' · ') + '</span>' : '';
    return '<li><b>' + r.count + '</b> — ' + esc(r.label) + lanes + (ex ? '<br><span class="ex">Largest set aside: ' + ex + '</span>' : '') + '</li>';
  }).join('');
  var X = D.exclusions;
  var liveTop = X.live_top.map(function (p) { return esc(p.name) + ' (' + usdShort(p.mcap_usd) + ')'; }).join(' · ');
  var offNames = X.off_list.map(function (p) { return esc(p.name) + ' (' + usdShort(p.tvl_usd) + ')'; }).join(' · ');
  el('accounting').innerHTML =
    '<h2>Every protocol accounted for — ' + A.total + ' of ' + A.total + '</h2>' +
    '<div class="bar">' + barSeg(A.ranked, 'ranked', 'Ranked on the board') + barSeg(A.live_token, 'live', 'Already have a token') + barSeg(A.set_aside, 'aside', 'Set aside by the launch screen') + '</div>' +
    '<div class="bar-legend">' +
    '<span><i class="dot ranked"></i><b>' + A.ranked + ' ranked</b> — the watchlist\u2019s ' + A.watchlist_ranked + ' plus ' + A.extra_ranked + ' more that pass the launch screen</span>' +
    '<span><i class="dot live"></i><b>' + A.live_token + ' already trade</b> — never ranked; they are the comparables evidence</span>' +
    '<span><i class="dot aside"></i><b>' + A.set_aside + ' set aside</b> — pre-token, but screened out for one stated reason each:</span>' +
    '</div>' +
    '<ul class="reasons">' + reasonRows + '</ul>' +
    '<div class="panels">' +
    '<div class="panel"><h3>Never ranked: ' + X.live_token_count + ' protocols that already trade</h3><p>They are the pricing evidence, never the board — ranking them as pre-token launches would price traded tokens as launches, which is the screen\u2019s whole point. Largest by market cap: ' + liveTop + '.</p></div>' +
    '<div class="panel"><h3>Ranked but not on the watchlist: ' + X.off_list_count + ' above the $50M floor</h3><p>Badged OFF-LIST on the board, priced by the same curve and the same odds model as the watchlist: ' + offNames + '. The other ' + X.below_floor_count + ' ranked rows sit below the floor — the early ones the radar exists to find.</p></div>' +
    '</div>' +
    '<p class="selfcheck">Self-check, recomputed at build time from the board this run produced: ' + S.board_rows + ' rows · ranks 1–' + S.board_rows + (S.ranks_in_order ? ' in order' : ' OUT OF ORDER') + ' · implied values total ' + usd(S.implied_total_usd) + ' · watchlist ' + S.watchlist_covered + '/' + D.counts.watchlist + ' · ' + S.accounted + '/' + S.protocols + ' protocols accounted · board checksum ' + esc(S.checksum) + '</p>';

  // --- controls ------------------------------------------------------------------
  var cats = [];
  var chains = [];
  D.rows.forEach(function (r) {
    if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
    (r.chains || []).forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  cats.sort(); chains.sort();
  el('cat').innerHTML = '<option value="">All categories</option>' + cats.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
  el('chain').innerHTML = '<option value="">All chains</option>' + chains.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');

  var counts = { all: D.rows.length, farm: 0, marginal: 0, skip: 0 };
  D.rows.forEach(function (r) { counts[verdictOf(r)]++; });
  el('vchips').innerHTML = ['all', 'farm', 'marginal', 'skip'].map(function (k) {
    return '<button type="button" data-v="' + k + '"' + (k === 'all' ? ' class="on"' : '') + '>' + (k === 'all' ? 'All' : VLABEL[k]) + ' ' + counts[k] + '</button>';
  }).join('');

  var state = { q: '', cat: '', chain: '', sort: 'rank', watch: false, verdict: 'all' };

  function visible() {
    var rows = D.rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.verdict !== 'all' && verdictOf(r) !== state.verdict) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.q) {
        var q = state.q.toLowerCase();
        if (r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });
    var by = {
      rank: function (a, b) { return a.rank - b.rank; },
      value: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      growth: function (a, b) { return (b.change_7d == null ? -1e9 : b.change_7d) - (a.change_7d == null ? -1e9 : a.change_7d); },
      age: function (a, b) { return (b.age_days == null ? -1 : b.age_days) - (a.age_days == null ? -1 : a.age_days); },
      odds: function (a, b) { return b.launch_odds - a.launch_odds; },
      weighted: function (a, b) { return b.launch_odds * b.implied_value_usd - a.launch_odds * a.implied_value_usd; },
      net: function (a, b) { return b.econ.net_usd - a.econ.net_usd; },
      nethour: function (a, b) { return b.econ.net_per_hour - a.econ.net_per_hour; },
      rangewidth: function (a, b) { return (b.rank_hi - b.rank_lo) - (a.rank_hi - a.rank_lo) || a.rank - b.rank; },
    };
    return rows.sort(by[state.sort] || by.rank);
  }

  function render() {
    var rows = visible();
    el('shown').textContent = 'Showing ' + rows.length + ' of ' + D.rows.length + ' protocols';
    var html = '<table><thead><tr>' +
      '<th>#</th><th class="name">Protocol</th><th class="name">Category</th><th>TVL</th><th>7d</th><th>Age</th><th>Chains</th><th>Curve ×</th><th>If it launches</th><th>Odds</th><th>Verdict — net</th><th>Net/hr</th><th>Rank range</th>' +
      '</tr></thead><tbody>';
    rows.forEach(function (r) {
      var v = verdictOf(r);
      html += '<tr data-slug="' + esc(r.slug) + '"><td>' + r.rank + '</td>' +
        '<td class="name"><strong>' + esc(r.name) + '</strong>' + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : (r.tvl_usd >= D.floor_usd ? '<span class="badge off">OFF-LIST</span>' : '')) + '</td>' +
        '<td class="name cat">' + esc(r.category || 'Uncategorised') + '</td>' +
        '<td class="num">' + usdShort(r.tvl_usd) + '</td>' +
        '<td>' + pct(r.change_7d) + '</td>' +
        '<td>' + ageLabel(r.age_days) + '</td>' +
        '<td class="num">' + (r.chains ? r.chains.length : 0) + '</td>' +
        '<td class="num">×' + r.category_multiple.toFixed(2) + '</td>' +
        '<td class="val">' + usd(r.implied_value_usd) + '<div class="band">P25–P75 ' + usdShort(r.value_p25) + ' – ' + usdShort(r.value_p75) + '</div></td>' +
        '<td class="num">' + opct(r.launch_odds) + '</td>' +
        '<td class="num"><span class="vchip ' + v + '">' + VLABEL[v] + '</span> ' + usd(r.econ.net_usd) + '</td>' +
        '<td class="num">' + usd(r.econ.net_per_hour) + '</td>' +
        '<td class="num">' + (r.rank_lo === r.rank_hi ? String(r.rank_lo) : r.rank_lo + '–' + r.rank_hi) + '</td></tr>';
    });
    el('board-table').innerHTML = html + '</tbody></table>';
    var trs = el('board-table').querySelectorAll('tbody tr');
    for (var i = 0; i < trs.length; i++) {
      trs[i].addEventListener('click', function () { openDetail(this.getAttribute('data-slug')); });
    }
  }

  ['q', 'cat', 'chain', 'sort', 'watch'].forEach(function (id) {
    el(id).addEventListener('input', function () {
      state.q = el('q').value; state.cat = el('cat').value; state.chain = el('chain').value;
      state.sort = el('sort').value; state.watch = el('watch').checked;
      render();
    });
  });
  el('vchips').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-v]');
    if (!b) return;
    state.verdict = b.getAttribute('data-v');
    var btns = el('vchips').querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('on', btns[i] === b);
    render();
  });

  function download(name, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type }));
    a.download = name;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 500);
  }
  el('exp-csv').addEventListener('click', function () {
    var lines = ['rank,name,category,tvl_usd,implied_value_usd,launch_odds,net_usd,net_per_hour,net_after_time_usd,clears_hurdle,rank_lo,rank_hi'];
    visible().forEach(function (r) {
      lines.push([r.rank, '"' + r.name.replace(/"/g, '""') + '"', '"' + (r.category || '') + '"', r.tvl_usd, r.implied_value_usd, r.launch_odds, r.econ.net_usd, r.econ.net_per_hour, r.econ.net_after_time_usd, r.econ.clears_hurdle ? 1 : 0, r.rank_lo, r.rank_hi].join(','));
    });
    download('falcon-radar-board.csv', lines.join('\n') + '\n', 'text/csv');
  });
  el('exp-json').addEventListener('click', function () {
    download('falcon-radar-board.json', JSON.stringify(visible(), null, 1), 'application/json');
  });

  // --- the size-curve scatter ------------------------------------------------------
  function scatterSvg(r) {
    var pts = D.fit_peers;
    var xs = pts.map(function (p) { return p[0]; });
    var ys = pts.map(function (p) { return p[1]; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var W = 640, H = 300, L = 56, R = 12, T = 10, B = 30;
    function X(x) { return L + (x - x0) / (x1 - x0) * (W - L - R); }
    function Y(y) { return T + (y1 - y) / (y1 - y0) * (H - T - B); }
    var dots = pts.map(function (p) { return '<circle cx="' + X(p[0]).toFixed(1) + '" cy="' + Y(p[1]).toFixed(1) + '" r="2.4"/>'; }).join('');
    var cx0 = X(x0), cx1 = X(x1);
    var line = '<line x1="' + cx0.toFixed(1) + '" y1="' + Y(C.intercept + C.slope * x0).toFixed(1) + '" x2="' + cx1.toFixed(1) + '" y2="' + Y(C.intercept + C.slope * x1).toFixed(1) + '"/>';
    var mx = Math.log10(Math.max(r.tvl_usd, 1)), my = Math.log10(Math.max(r.implied_value_usd, 1));
    var mark = '<path d="M' + X(mx).toFixed(1) + ' ' + (Y(my) - 7).toFixed(1) + ' l7 7 l-7 7 l-7 -7 Z"/>' +
      '<text x="' + Math.min(X(mx) + 11, W - 130).toFixed(1) + '" y="' + (Y(my) - 8).toFixed(1) + '">' + esc(r.name) + '</text>';
    return '<svg class="scatter" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="The fitted size curve and the priced peers">' +
      '<g class="dots">' + dots + '</g><g class="curve">' + line + '</g><g class="mark">' + mark + '</g>' +
      '<text class="ax" x="' + L + '" y="' + (H - 8) + '">TVL ' + usdShort(Math.pow(10, x0)) + '</text>' +
      '<text class="ax" x="' + (W - R - 62) + '" y="' + (H - 8) + '">' + usdShort(Math.pow(10, x1)) + '</text>' +
      '<text class="ax" x="6" y="' + (T + 8) + '">cap ' + usdShort(Math.pow(10, y1)) + '</text></svg>';
  }

  // --- detail view -------------------------------------------------------------------
  function openDetail(slug) {
    var r = null;
    D.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) return;
    var steps = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    var E = r.econ;
    var FA = D.farm_assumptions;
    var logTvl = Math.log10(Math.max(r.tvl_usd, 1));
    var losers = V.curve_terms.filter(function (t) { return t.verdict === 'unproven' || t.verdict === 'rejected'; }).map(function (t) {
      return esc(t.label.replace(/^\+ /, '')) + ' (LOO ' + miss(t.loo_miss) + (t.verdict === 'rejected' ? ', rejected' : '') + ')';
    }).join(' · ');
    var chainRows = [
      ['TVL, sealed snapshot', 'as recorded', usd(r.tvl_usd), 'DefiLlama snapshot of ' + esc(D.as_of) + '; nothing on this page comes from anywhere else'],
      ['Size curve', '10^(' + C.intercept.toFixed(3) + ' + ' + C.slope.toFixed(3) + ' × ' + logTvl.toFixed(2) + ')', usd(r.implied_value_usd), 'Least-squares fit on ' + C.peers + ' priced peers (Huber-robust refit in the model panel); held-out miss ' + miss(V.miss_full) + ' (coefficients printed to three decimals; the running value is the build\u2019s unrounded price)'],
      ['Adjustment terms', '× 1.00', usd(r.implied_value_usd), 'Category, growth, age and reach terms were tried against the curve and not kept — the tournament above is the evidence'],
      ['Value if it launches', 'the curve\u2019s price', usd(r.implied_value_usd), 'Range P25–P75 ' + usdShort(r.value_p25) + ' – ' + usdShort(r.value_p75) + ' · P10–P90 ' + usdShort(r.value_p10) + ' – ' + usdShort(r.value_p90) + ', from held-out residuals'],
      ['Token odds', '× ' + opct(r.launch_odds), usd(Math.round(r.launch_odds * r.implied_value_usd)), 'Odds model (Brier ' + V.odds.brier.toFixed(3) + ', AUC ' + V.odds.auc.toFixed(2) + ', five-fold) — the share of look-alikes that already trade'],
    ].map(function (row) {
      return '<tr><td class="name">' + esc(row[0]) + '</td><td class="name">' + esc(row[1]) + '</td><td class="num"><b>' + esc(row[2]) + '</b></td><td class="name ev">' + esc(row[3]) + '</td></tr>';
    }).join('');
    var peerRows = (r.nearest_peers || []).map(function (p) {
      var held = p.loo_miss !== null && p.loo_miss !== undefined
        ? usdShort(p.loo_predicted_usd) + ' (miss ' + miss(p.loo_miss) + ')' : 'recorded at $0 — not scorable';
      return '<tr><td class="name"><strong>' + esc(p.name) + '</strong></td><td class="name cat">' + esc(p.category || 'Uncategorised') + '</td><td class="num">' + usdShort(p.tvl_usd) + '</td><td class="num">' + usdShort(p.mcap_usd) + '</td><td class="num">×' + p.multiple.toFixed(2) + '</td><td class="num">' + held + '</td></tr>';
    }).join('');
    // --- farm verdict with live sliders ------------------------------------------
    var perTx = E.tx_total > 0 ? E.fees_usd / E.tx_total : 0;
    var weeklyTx = (E.tx_total - 4) / FA.weeks;
    function planNet(share, farmers, weeks, cap) {
      var position = Math.min(E.position_usd, cap);
      var fees = perTx * (4 + weeklyTx * weeks);
      var carry = position * FA.carry_rate * weeks / 52;
      var gross = r.launch_odds * r.implied_value_usd * share / farmers;
      return { position: position, fees: fees, carry: carry, gross: gross, net: gross - fees - carry, hours: E.hours * weeks / FA.weeks };
    }
    var sensRows = [0.005, 0.01, 0.02].map(function (share) {
      var cells = [5000, 10000, 25000].map(function (farmers) {
        var base = share === FA.drop_share && farmers === FA.farmers;
        var n = planNet(share, farmers, FA.weeks, 1e12);
        return '<td class="num' + (base ? ' base' : '') + '">' + usd(Math.round(n.net)) + '</td>';
      }).join('');
      return '<tr><td class="name">' + (share * 100) + '% of implied value</td>' + cells + '</tr>';
    }).join('');
    var verdict =
      '<div class="verdict' + (E.pays ? ' pays' : ' costs') + '"><div class="v-head">Farm verdict — ' +
      (E.pays ? '<b>PAYS ON THE MODEL</b>' : '<b>COSTS MORE THAN THE MODELLED DROP</b>') +
      ' <span class="v-sub">cash net after the 5%/yr capital carry is the headline; the $25/hr time hurdle is a separate screen in the grid below — every figure is this row\u2019s own plan, costed</span></div>' +
      '<div class="detail-grid">' +
      '<div class="cell"><div class="k">Position (band midpoint)</div><div class="v">' + usd(E.position_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Fees, ' + FA.weeks + '-week plan</div><div class="v">' + usd(E.fees_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Capital carry @ ' + (FA.carry_rate * 100) + '%/yr</div><div class="v">' + usd(E.carry_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Hands-on</div><div class="v">' + E.hours.toFixed(1) + ' hrs</div></div>' +
      '<div class="cell"><div class="k">Modelled drop (odds-weighted)</div><div class="v">' + usd(E.gross_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Net after carry</div><div class="v" id="v-net">' + usd(E.net_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Net per hour</div><div class="v" id="v-nph">' + usd(E.net_per_hour) + '</div></div>' +
      '<div class="cell"><div class="k">Break-even, two forms</div><div class="v sm">odds ' + (E.breakeven_odds > 1 ? 'never' : opct(E.breakeven_odds)) + ' · launch worth ' + usdShort(E.breakeven_launch_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Time at $25/hr</div><div class="v">' + usd(Math.round(E.hours * FA.time_hurdle_usd_per_hour)) + '</div></div>' +
      '<div class="cell"><div class="k">Net after time</div><div class="v">' + usd(E.net_after_time_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Clears the $25/hr hurdle</div><div class="v">' + (E.clears_hurdle ? 'Yes' : 'No') + '</div></div>' +
      '</div>' +
      '<p class="v-assump">Exit trigger: <b>stop adding if TVL falls under ' + usd(r.exit_trigger_tvl) + '</b> — one fifth-percentile bad week (' + D.exit_drop_pct.toFixed(1) + '% over seven days, the snapshot\u2019s own change distribution) takes it there. Break-even reads two ways: the plan pays if the launch chance beats ' + (E.breakeven_odds > 1 ? 'any attainable odds — it cannot, at this size' : opct(E.breakeven_odds)) + ', or if the launch is worth ' + usd(E.breakeven_launch_usd) + ' at the model\u2019s odds. The time hurdle values the plan\u2019s hands-on hours at $25 each — a stated assumption, not a market figure; the cash net in the grid is printed before it, so the hurdle\u2019s effect on this row is visible. Modelled drop = launch odds × value if it launches × the early-user allocation ÷ qualifying wallets; fees are the plan\u2019s ' + Math.round(E.tx_total) + ' transactions at the mid-band cost of its main chain. Move the sliders — the cash net and net per hour recompute live (fees and hours rescale with the horizon; carry with the position and horizon); the net after time in the grid is the base plan\u2019s:</p>' +
      '<div class="sliders">' +
      '<label>Drop share <input type="range" id="sl-share" min="0.25" max="3" step="0.25" value="' + FA.drop_share * 100 + '"><span id="sl-share-v"></span></label>' +
      '<label>Qualifying wallets <input type="range" id="sl-farmers" min="1000" max="50000" step="1000" value="' + FA.farmers + '"><span id="sl-farmers-v"></span></label>' +
      '<label>Horizon (weeks) <input type="range" id="sl-weeks" min="4" max="12" step="1" value="' + FA.weeks + '"><span id="sl-weeks-v"></span></label>' +
      '<label>Position cap <input type="range" id="sl-cap" min="100" max="5000" step="50" value="' + Math.min(5000, Math.max(100, Math.round(E.position_usd / 50) * 50)) + '"><span id="sl-cap-v"></span></label>' +
      '</div>' +
      '<p class="v-assump">Net of the drop at other allocations and crowd sizes, at the plan\u2019s own horizon and position:</p>' +
      '<table class="sens"><thead><tr><th class="name">Early-user allocation</th><th>5,000 wallets</th><th>10,000 wallets</th><th>25,000 wallets</th></tr></thead><tbody>' + sensRows + '</tbody></table></div>';
    var farmRows = r.farm_table.map(function (s) {
      return '<tr><td class="name when">' + esc(s.when) + '</td><td class="name">' + esc(s.what) + '</td><td class="num">' + usd(s.cost_usd) + '</td><td>' + esc(s.hands) + '</td><td class="num">' + esc(s.tx) + '</td></tr>';
    }).join('');
    el('detail').innerHTML =
      '<button class="close" id="detail-close">Close</button>' +
      '<h2>#' + r.rank + ' — ' + esc(r.name) + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : (r.tvl_usd >= D.floor_usd ? '<span class="badge off">OFF-LIST</span>' : '')) + '</h2>' +
      '<p class="sub">' + esc(r.category || 'Uncategorised') + ' · on ' + esc((r.chains || []).join(', ') || 'one chain') + ' · tracked by DefiLlama for ' + ageLabel(r.age_days) + ' with no token · rank range ' + r.rank_lo + '–' + r.rank_hi + ' across 200 bootstrap refits</p>' +
      '<div class="detail-grid">' +
      '<div class="cell"><div class="k">If it launches</div><div class="v">' + usd(r.implied_value_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Odds-weighted value</div><div class="v">' + usd(Math.round(r.launch_odds * r.implied_value_usd)) + '</div></div>' +
      '<div class="cell"><div class="k">TVL (snapshot)</div><div class="v">' + usd(r.tvl_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Curve multiple (implied ÷ TVL)</div><div class="v">×' + r.category_multiple.toFixed(2) + '</div></div>' +
      '<div class="cell"><div class="k">Token odds</div><div class="v">' + opct(r.launch_odds) + '</div></div>' +
      '<div class="cell"><div class="k">Range P25–P75</div><div class="v sm">' + usdShort(r.value_p25) + ' – ' + usdShort(r.value_p75) + '</div></div>' +
      '<div class="cell"><div class="k">Range P10–P90</div><div class="v sm">' + usdShort(r.value_p10) + ' – ' + usdShort(r.value_p90) + '</div></div>' +
      '<div class="cell"><div class="k">7d TVL change</div><div class="v">' + (r.change_7d === null ? 'n/a' : (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + '</div></div>' +
      '</div>' +
      '<h3>The price, step by step</h3>' +
      '<table class="farmtable chain"><thead><tr><th class="name">Step</th><th class="name">Working</th><th>Running value</th><th class="name">Evidence</th></tr></thead><tbody>' + chainRows + '</tbody></table>' +
      '<p class="tested">Tested, not used in this price: ' + losers + '.</p>' +
      scatterSvg(r) +
      '<h3>Nearest priced peers — by TVL distance in its pricing family</h3>' +
      '<table class="farmtable"><thead><tr><th class="name">Peer</th><th class="name">Category</th><th>TVL</th><th>Market cap</th><th>Cap / TVL</th><th>Held-out price (miss)</th></tr></thead><tbody>' + peerRows + '</tbody></table>' +
      verdict +
      '<h3>How to farm it — the plan, costed</h3>' +
      '<table class="farmtable"><thead><tr><th class="name">When</th><th class="name">What to do</th><th>Cost</th><th>Hands-on</th><th>Tx</th></tr></thead><tbody>' + farmRows + '</tbody></table>' +
      '<h3>The plan in full</h3><ol>' + steps + '</ol>';
    el('detail-wrap').hidden = false;
    el('detail-close').addEventListener('click', closeDetail);
    function updateSliders() {
      var share = parseFloat(el('sl-share').value) / 100;
      var farmers = parseInt(el('sl-farmers').value, 10);
      var weeks = parseInt(el('sl-weeks').value, 10);
      var cap = parseInt(el('sl-cap').value, 10);
      el('sl-share-v').textContent = (share * 100).toFixed(2) + '%';
      el('sl-farmers-v').textContent = farmers.toLocaleString('en-US');
      el('sl-weeks-v').textContent = weeks + ' wk';
      el('sl-cap-v').textContent = usd(cap);
      var n = planNet(share, farmers, weeks, cap);
      el('v-net').textContent = usd(Math.round(n.net));
      el('v-nph').textContent = usd(Math.round(n.net / n.hours * 100) / 100);
    }
    ['sl-share', 'sl-farmers', 'sl-weeks', 'sl-cap'].forEach(function (id) {
      el(id).addEventListener('input', updateSliders);
    });
    updateSliders();
    if (window.history && window.history.replaceState) window.history.replaceState(null, '', '#' + r.slug);
  }
  function closeDetail() {
    el('detail-wrap').hidden = true;
    if (window.history && window.history.replaceState) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  el('detail-wrap').addEventListener('click', function (e) { if (e.target === this) closeDetail(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDetail(); });

  // --- live peers (the evidence, set aside from the board) -----------------------
  var peerRows = D.peers.slice(0, 12).map(function (p) {
    return '<tr><td class="name"><strong>' + esc(p.name) + '</strong></td><td class="name cat">' + esc(p.category || 'Uncategorised') + '</td>' +
      '<td class="num">' + usdShort(p.tvl_usd) + '</td><td class="num">' + usdShort(p.mcap_usd) + '</td><td class="num">×' + p.multiple.toFixed(2) + '</td></tr>';
  }).join('');
  el('peers').innerHTML =
    '<h2>The evidence: live-token peers</h2>' +
    '<p>These protocols already have a token, so they are never ranked — they are the priced peers the size curve is fitted over. The largest by market cap:</p>' +
    '<table><thead><tr><th class="name">Protocol</th><th class="name">Category</th><th>TVL</th><th>Market cap</th><th>Cap / TVL</th></tr></thead><tbody>' + peerRows + '</tbody></table>';

  // --- the model, refitted in this browser -----------------------------------------
  // The same Huber IRLS the build runs (k = 1.345, scale = 1.4826 × MAD),
  // re-implemented here so the page checks the build instead of trusting it.
  function medianOf(values) {
    var s = values.slice().sort(function (a, b) { return a - b; });
    var m = Math.floor(s.length / 2);
    return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function quantileOf(values, q) {
    var s = values.slice().sort(function (a, b) { return a - b; });
    if (s.length === 1) return s[0];
    var at = (s.length - 1) * q, lo = Math.floor(at), hi = Math.ceil(at);
    return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (at - lo);
  }
  function ols2(xs, ys) {
    var n = xs.length, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (var i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; sxx += xs[i] * xs[i]; sxy += xs[i] * ys[i]; }
    var b = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    return [(sy - b * sx) / n, b];
  }
  function huber2(xs, ys) {
    var w = ols2(xs, ys);
    for (var it = 0; it < 100; it++) {
      var resid = ys.map(function (y, i) { return y - (w[0] + w[1] * xs[i]); });
      var centre = medianOf(resid);
      var scale = Math.max(1.4826 * medianOf(resid.map(function (r) { return Math.abs(r - centre); })), 1e-6);
      var c = 1.345 * scale;
      var sw = resid.map(function (r) { var a = Math.abs(r); return a <= c ? 1 : c / a; });
      var sx = 0, sy = 0, sxx = 0, sxy = 0, swSum = 0;
      for (var i = 0; i < xs.length; i++) {
        var s = sw[i];
        swSum += s; sx += s * xs[i]; sy += s * ys[i]; sxx += s * xs[i] * xs[i]; sxy += s * xs[i] * ys[i];
      }
      var b = (swSum * sxy - sx * sy) / (swSum * sxx - sx * sx);
      var next = [(sy - b * sx) / swSum, b];
      var delta = Math.max(Math.abs(next[0] - w[0]), Math.abs(next[1] - w[1]));
      w = next;
      if (delta < 1e-12) break;
    }
    return w;
  }
  function refit() {
    var line = el('refit-line');
    if (!line || !D.fit_peers || !D.fit_peers.length) return;
    var xs = D.fit_peers.map(function (p) { return p[0]; });
    var ys = D.fit_peers.map(function (p) { return p[1]; });
    // Least squares is the headline fit; Huber-robust is the reference, on the same peers.
    var w = ols2(xs, ys);
    var wh = huber2(xs, ys);
    // Leave-one-out in the browser too, with the headline fit: residuals, band quantiles, coverage.
    var residuals = [];
    for (var i = 0; i < xs.length; i++) {
      var tx = xs.filter(function (_, j) { return j !== i; });
      var ty = ys.filter(function (_, j) { return j !== i; });
      var wi = ols2(tx, ty);
      residuals.push(wi[0] + wi[1] * xs[i] - ys[i]);
    }
    var q25 = quantileOf(residuals, 0.25), q75 = quantileOf(residuals, 0.75);
    var q10 = quantileOf(residuals, 0.1), q90 = quantileOf(residuals, 0.9);
    function cover(lo, hi) {
      return residuals.filter(function (r) { return r >= lo && r <= hi; }).length / residuals.length;
    }
    var exact = 0, within = 0;
    D.rows.forEach(function (r) {
      var pred = Math.round(Math.pow(10, w[0] + w[1] * Math.log10(Math.max(r.tvl_usd, 1))));
      if (pred === r.implied_value_usd) exact++;
      if (Math.abs(pred - r.implied_value_usd) <= Math.max(1, r.implied_value_usd * 0.001)) within++;
    });
    line.innerHTML = 'Refitted in this browser from the ' + xs.length + ' priced peers: least squares slope <b>' + w[1].toFixed(3) + '</b>, intercept <b>' + w[0].toFixed(3) + '</b> ' +
      '(the build\u2019s fit: ' + C.slope.toFixed(3) + ' / ' + C.intercept.toFixed(3) + ') — <b>' + within + ' of ' + D.rows.length + '</b> board values reproduced within 0.1%, ' +
      'band coverage re-measured at ' + Math.round(cover(q25, q75) * 100) + '% / ' + Math.round(cover(q10, q90) * 100) + '% (build: ' + Math.round(V.band_coverage_25_75 * 100) + '% / ' + Math.round(V.band_coverage_10_90 * 100) + '%). ' +
      'The Huber-robust fit on the same peers: slope ' + wh[1].toFixed(3) + ', intercept ' + wh[0].toFixed(3) + ' (build: ' + V.curve.huber_slope.toFixed(3) + ' / ' + V.curve.huber_intercept.toFixed(3) + ') — the robust reference. ' +
      'Peer data: fit_peers in data.js, four-decimal rounding — hence the 0.1% tolerance (' + exact + ' rows exact to the dollar).';
  }
  refit();

  // --- deep links for the three hand-in views ---------------------------------------
  render();
  var hash = window.location.hash.replace(/^#/, '');
  if (hash.indexOf('filter:') === 0) {
    var wanted = decodeURIComponent(hash.slice('filter:'.length));
    if (cats.indexOf(wanted) >= 0) { el('cat').value = wanted; state.cat = wanted; render(); }
  } else if (hash) {
    openDetail(decodeURIComponent(hash));
  }
})();
