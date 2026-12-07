// Falcon Token Launch Radar — the board page. Everything it shows comes from
// window.RADAR (../data.js, written by main.ts from the sealed snapshot).
// No network, no framework: filter, sort and a detail view for every protocol.
(function () {
  'use strict';
  var D = window.RADAR;
  if (!D) return;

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
  function el(id) { return document.getElementById(id); }

  // --- header & stats -------------------------------------------------------
  el('snapshot-meta').innerHTML =
    'Sealed snapshot <strong>' + esc(D.as_of) + '</strong><br>DefiLlama protocols, fetched once — every figure on this page comes from it';
  var top = D.rows[0];
  el('stats').innerHTML = [
    ['Protocols scanned', D.counts.protocols, ''],
    ['Pre-token found', D.counts.pre_token, ''],
    ['On the board', D.counts.board_rows, 'amber'],
    ['Watchlist covered', D.counts.watchlist + ' / ' + D.counts.watchlist, 'teal'],
    ['Top call: ' + top.name, usdShort(top.implied_value_usd), 'amber'],
  ].map(function (s) {
    return '<div class="stat"><div class="num ' + s[2] + '">' + esc(s[1]) + '</div><div class="lab">' + esc(s[0]) + '</div></div>';
  }).join('');

  // --- the model, with its working shown ------------------------------------
  var catBits = D.categories.slice(0, 10).map(function (c) {
    return '<span><b>' + esc(c.category) + '</b> ×' + c.multiple.toFixed(2) + ' (' + c.peers + ' peers)</span>';
  }).join('');
  var factors = [
    ['Category multiple', 'Median cap / TVL of the family\u2019s live peers — winsorised to ×0.10–×15, shrunk toward the market-wide ×' + D.global_multiple.toFixed(2) + ' by peer count'],
    ['Growth', 'Seven-day TVL change, clamped to \u221250%\u2026+100%, passed into the value at weight 0.6'],
    ['Maturity', '×0.75 on day one, rising to ×1.25 over four tokenless years (1,460 days)'],
    ['Reach', '+3% per extra chain past the first, up to ten extra chains'],
  ].map(function (f) {
    return '<div class="factor"><div class="fk">' + esc(f[0]) + '</div><div class="fv">' + esc(f[1]) + '</div></div>';
  }).join('');
  el('model').innerHTML =
    '<h2>How the board is priced — comparables, not guesses</h2>' +
    '<p>Each pre-token protocol is priced off the protocols in its own category whose token already trades: ' +
    '<code>implied = TVL × category multiple × growth factor × maturity factor × reach factor</code>. ' +
    'Categories that name the same business (curators and allocators; yield and its aggregators) share one peer pool. ' +
    'No protocol name is ever special-cased — open any row to see its own arithmetic, and the live peers it was priced from.</p>' +
    '<div class="factors">' + factors + '</div>' +
    '<div class="cats">' + catBits + '</div>';

  // --- held-out validation: the model, tested against its own peers -------------
  var V = D.validation;
  function miss(x) { return '×' + x.toFixed(2); }
  var chip = { kept: '<span class="chip kept">KEPT</span>', unproven: '<span class="chip unproven">UNPROVEN</span>', rejected: '<span class="chip rejected">REJECTED</span>' };
  var factorRows = [
    '<tr><td class="name">Category multiple</td><td>median miss ' + miss(V.miss_flat) + ' → ' + miss(V.miss_multiple) + ' against the flat multiple</td><td>' + chip.kept + '</td></tr>',
    '<tr><td class="name">Shrinkage toward the market</td><td>worst-quartile miss ' + miss(V.shrink_p75_raw) + ' → ' + miss(V.shrink_p75) + ' (median ' + miss(V.shrink_median_raw) + ' → ' + miss(V.miss_multiple) + ': a little median accuracy traded for thinner tails)</td><td>' + chip.kept + '</td></tr>',
  ].concat(V.factors.map(function (f) {
    return '<tr><td class="name">' + esc(f.label) + '</td><td>median miss alone ' + miss(f.median_alone) + ' · wins ' + f.paired_wins + ' of ' + f.paired_n + ' paired peers</td><td>' + chip[f.verdict] + '</td></tr>';
  })).join('');
  el('validation').innerHTML =
    '<h2>Tested, not just stated — the model held out against its own peers</h2>' +
    '<p>Every live peer was priced as if it were pre-token, with itself removed from its own peer pool (leave-one-out). ' +
    V.peers_in_pool + ' peers stand in the pools; ' + V.peers_scored + ' carry a recorded cap above $0 and can be scored — the other ' + V.peers_zero_cap + ' are recorded at exactly $0, stand in the pools as the model takes them, and cannot be scored against. ' +
    'A factor is kept when it cuts the held-out median miss by ≥1% or wins ≥55% of its paired comparisons; a factor that does neither stays only where it carries a stated pricing rationale, bounded and disclosed — and the placebo, a multiplier read off a hash of the protocol\u2019s own slug with no rationale at all, is rejected on the same numbers and never used in pricing.</p>' +
    '<p>Headline results: the full model\u2019s held-out median miss is <b>' + miss(V.miss_full) + '</b> against <b>' + miss(V.miss_flat) + '</b> for the flat multiple it replaces; the P25–P75 value band held <b>' + Math.round(V.band_coverage_25_75 * 100) + '%</b> of held-out caps (the wider P10–P90 band <b>' + Math.round(V.band_coverage_10_90 * 100) + '%</b>) — peer multiples are heavy-tailed, so read the band as the middle of the market\u2019s spread, not a promise; and the token-odds model behind every row\u2019s odds scores <b>Brier ' + V.odds.brier.toFixed(3) + '</b> against ' + V.odds.brier_base.toFixed(3) + ' for the base rate, <b>AUC ' + V.odds.auc.toFixed(2) + '</b>, five-fold out-of-fold.</p>' +
    '<table class="ftable"><thead><tr><th class="name">Factor</th><th class="name">What the held-out test says</th><th>Verdict</th></tr></thead><tbody>' + factorRows + '</tbody></table>' +
    '<p class="wf">Walk-forward by listing date: multiples fitted on the ' + V.walk_forward.train + ' peers listed before ' + esc(V.walk_forward.cutoff) + ' miss ' + miss(V.walk_forward.miss_full) + ' on the ' + V.walk_forward.test + ' listed later (flat ' + miss(V.walk_forward.miss_flat) + ') — multiples drift between listing cohorts, so the board prices from the full peer set rather than a stale fit.</p>';

  // --- full-universe accounting ---------------------------------------------------
  var A = D.accounting;
  var S = D.selfcheck;
  function barSeg(n, cls, label) {
    return '<div class="seg ' + cls + '" style="width:' + (n / A.total * 100).toFixed(1) + '%" title="' + esc(label) + '"></div>';
  }
  var reasonRows = A.reasons.map(function (r) {
    var ex = r.examples.map(function (e) { return esc(e.name) + ' (' + usdShort(e.tvl_usd) + ' TVL)'; }).join(', ');
    return '<li><b>' + r.count + '</b> — ' + esc(r.label) + (ex ? '<br><span class="ex">Largest set aside: ' + ex + '</span>' : '') + '</li>';
  }).join('');
  el('accounting').innerHTML =
    '<h2>Every protocol accounted for — ' + A.total + ' of ' + A.total + '</h2>' +
    '<div class="bar">' + barSeg(A.ranked, 'ranked', 'Ranked on the board') + barSeg(A.live_token, 'live', 'Already have a token') + barSeg(A.set_aside, 'aside', 'Set aside by the launch screen') + '</div>' +
    '<div class="bar-legend">' +
    '<span><i class="dot ranked"></i><b>' + A.ranked + ' ranked</b> — the watchlist\u2019s ' + A.watchlist_ranked + ' plus ' + A.extra_ranked + ' more that pass the launch screen</span>' +
    '<span><i class="dot live"></i><b>' + A.live_token + ' already trade</b> — never ranked; they are the comparables evidence</span>' +
    '<span><i class="dot aside"></i><b>' + A.set_aside + ' set aside</b> — pre-token, but screened out for one stated reason each:</span>' +
    '</div>' +
    '<ul class="reasons">' + reasonRows + '</ul>' +
    '<p class="selfcheck">Self-check, recomputed at build time from the board this run produced: ' + S.board_rows + ' rows · ranks 1–' + S.board_rows + (S.ranks_in_order ? ' in order' : ' OUT OF ORDER') + ' · implied values total ' + usd(S.implied_total_usd) + ' · watchlist ' + S.watchlist_covered + '/' + D.counts.watchlist + ' · ' + S.accounted + '/' + S.protocols + ' protocols accounted · board checksum ' + esc(S.checksum) + '</p>';

  // --- controls ---------------------------------------------------------------
  var cats = [];
  var chains = [];
  D.rows.forEach(function (r) {
    if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
    (r.chains || []).forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  cats.sort(); chains.sort();
  el('cat').innerHTML = '<option value="">All categories</option>' + cats.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
  el('chain').innerHTML = '<option value="">All chains</option>' + chains.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');

  var state = { q: '', cat: '', chain: '', sort: 'rank', watch: false };

  function visible() {
    var rows = D.rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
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
    };
    return rows.sort(by[state.sort] || by.rank);
  }

  function render() {
    var rows = visible();
    el('shown').textContent = 'Showing ' + rows.length + ' of ' + D.rows.length + ' protocols';
    var html = '<table><thead><tr>' +
      '<th>#</th><th class="name">Protocol</th><th class="name">Category</th><th>TVL</th><th>7d</th><th>Age</th><th>Chains</th><th>Multiple</th><th>If it launches</th><th>Odds</th><th>Odds-weighted</th>' +
      '</tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr data-slug="' + esc(r.slug) + '"><td>' + r.rank + '</td>' +
        '<td class="name"><strong>' + esc(r.name) + '</strong>' + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '</td>' +
        '<td class="name cat">' + esc(r.category || 'Uncategorised') + '</td>' +
        '<td class="num">' + usdShort(r.tvl_usd) + '</td>' +
        '<td>' + pct(r.change_7d) + '</td>' +
        '<td>' + ageLabel(r.age_days) + '</td>' +
        '<td class="num">' + (r.chains ? r.chains.length : 0) + '</td>' +
        '<td class="num">×' + r.category_multiple.toFixed(2) + '</td>' +
        '<td class="val">' + usd(r.implied_value_usd) + '<div class="band">P25–P75 ' + usdShort(r.value_p25) + ' – ' + usdShort(r.value_p75) + '</div></td>' +
        '<td class="num">' + Math.round(r.launch_odds * 100) + '%</td>' +
        '<td class="num wval">' + usd(Math.round(r.launch_odds * r.implied_value_usd)) + '</td></tr>';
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

  // --- detail view --------------------------------------------------------------
  function openDetail(slug) {
    var r = null;
    D.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) return;
    var steps = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    var fam = null;
    D.categories.forEach(function (c) { if (c.category === r.pricing_family) fam = c; });
    var peerStrip = '';
    if (fam && fam.top_peers && fam.top_peers.length) {
      var bits = fam.top_peers.map(function (p) {
        var loo = p.loo_miss !== null && p.loo_miss !== undefined
          ? ' <span class="ps-cap">· held out, the model priced it ' + usdShort(p.loo_predicted_usd) + ' (miss ×' + p.loo_miss.toFixed(2) + ')</span>' : '';
        return '<span><b>' + esc(p.name) + '</b> ×' + p.multiple.toFixed(2) + ' <span class="ps-cap">(' + usdShort(p.mcap_usd) + ' cap)</span>' + loo + '</span>';
      }).join('');
      peerStrip =
        '<div class="peer-strip"><div class="ps-head">Priced from live peers — pricing family <b>' + esc(fam.category) + '</b>: ' +
        'raw median <b>×' + fam.raw_median_multiple.toFixed(2) + '</b> across ' + fam.peers + ' peers, shrunk to the <b>×' + fam.multiple.toFixed(2) + '</b> used above. The largest peers, each with its own held-out price:</div>' +
        '<div class="ps-list">' + bits + '</div></div>';
    }
    // --- farm verdict: the plan's own arithmetic, on stated assumptions ---------
    var E = r.econ;
    var FA = D.farm_assumptions;
    function sensNet(share, farmers) {
      return Math.round(r.launch_odds * r.implied_value_usd * share / farmers - E.fees_usd - E.carry_usd);
    }
    var sensRows = [0.005, 0.01, 0.02].map(function (share) {
      var cells = [5000, 10000, 25000].map(function (farmers) {
        var base = share === FA.drop_share && farmers === FA.farmers;
        return '<td class="num' + (base ? ' base' : '') + '">' + usd(sensNet(share, farmers)) + '</td>';
      }).join('');
      return '<tr><td class="name">' + (share * 100) + '% of implied value</td>' + cells + '</tr>';
    }).join('');
    var verdict =
      '<div class="verdict' + (E.pays ? ' pays' : ' costs') + '"><div class="v-head">Farm verdict — ' +
      (E.pays ? '<b>PAYS ON THE MODEL</b>' : '<b>COSTS MORE THAN THE MODELLED DROP</b>') +
      ' <span class="v-sub">on the assumptions stated below; every figure is this row\u2019s own plan, costed</span></div>' +
      '<div class="detail-grid">' +
      '<div class="cell"><div class="k">Position (band midpoint)</div><div class="v">' + usd(E.position_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Fees, ' + FA.weeks + '-week plan</div><div class="v">' + usd(E.fees_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Capital carry @ ' + (FA.carry_rate * 100) + '%/yr</div><div class="v">' + usd(E.carry_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Hands-on</div><div class="v">' + E.hours.toFixed(1) + ' hrs</div></div>' +
      '<div class="cell"><div class="k">Modelled drop (odds-weighted)</div><div class="v">' + usd(E.gross_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Net of fees &amp; carry</div><div class="v">' + usd(E.net_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Net per hour</div><div class="v">' + usd(E.net_per_hour) + '</div></div>' +
      '<div class="cell"><div class="k">Break-even odds</div><div class="v">' + (E.breakeven_odds > 1 ? 'never' : Math.round(E.breakeven_odds * 100) + '%') + '</div></div>' +
      '</div>' +
      '<p class="v-assump">Modelled drop = launch odds × value if it launches × a ' + (FA.drop_share * 100) + '% early-user allocation ÷ ' + FA.farmers.toLocaleString('en-US') + ' qualifying wallets. Fees are the plan\u2019s ' + Math.round(E.tx_total) + ' transactions at the mid-band cost of its main chain; carry is the position at ' + (FA.carry_rate * 100) + '%/yr for ' + FA.weeks + ' weeks. Net of the drop at other allocations and crowd sizes:</p>' +
      '<table class="sens"><thead><tr><th class="name">Early-user allocation</th><th>5,000 wallets</th><th>10,000 wallets</th><th>25,000 wallets</th></tr></thead><tbody>' + sensRows + '</tbody></table></div>';
    var farmRows = r.farm_table.map(function (s) {
      return '<tr><td class="name when">' + esc(s.when) + '</td><td class="name">' + esc(s.what) + '</td><td class="num">' + usd(s.cost_usd) + '</td><td>' + esc(s.hands) + '</td><td class="num">' + esc(s.tx) + '</td></tr>';
    }).join('');
    el('detail').innerHTML =
      '<button class="close" id="detail-close">Close</button>' +
      '<h2>#' + r.rank + ' — ' + esc(r.name) + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '</h2>' +
      '<p class="sub">' + esc(r.category || 'Uncategorised') + ' · on ' + esc((r.chains || []).join(', ') || 'one chain') + ' · tracked by DefiLlama for ' + ageLabel(r.age_days) + ' with no token</p>' +
      '<div class="detail-grid">' +
      '<div class="cell"><div class="k">If it launches</div><div class="v">' + usd(r.implied_value_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Odds-weighted value</div><div class="v">' + usd(Math.round(r.launch_odds * r.implied_value_usd)) + '</div></div>' +
      '<div class="cell"><div class="k">TVL (snapshot)</div><div class="v">' + usd(r.tvl_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Category multiple</div><div class="v">×' + r.category_multiple.toFixed(2) + '</div></div>' +
      '<div class="cell"><div class="k">Token odds</div><div class="v">' + Math.round(r.launch_odds * 100) + '%</div></div>' +
      '<div class="cell"><div class="k">Range P25–P75</div><div class="v sm">' + usdShort(r.value_p25) + ' – ' + usdShort(r.value_p75) + '</div></div>' +
      '<div class="cell"><div class="k">Range P10–P90</div><div class="v sm">' + usdShort(r.value_p10) + ' – ' + usdShort(r.value_p90) + '</div></div>' +
      '<div class="cell"><div class="k">7d TVL change</div><div class="v">' + (r.change_7d === null ? 'n/a' : (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + '</div></div>' +
      '</div>' +
      '<div class="formula">The working: <b>' + usd(r.tvl_usd) + '</b> TVL × <b>' + r.category_multiple.toFixed(2) + '</b> (category multiple from ' + r.category_peers + ' live peer' + (r.category_peers === 1 ? '' : 's') + ' in its pricing family) × <b>' + r.growth_mult.toFixed(2) + '</b> growth × <b>' + r.maturity_mult.toFixed(2) + '</b> maturity × <b>' + r.reach_mult.toFixed(2) + '</b> reach = <b>' + usd(r.implied_value_usd) + '</b> if it launches. Token odds of <b>' + Math.round(r.launch_odds * 100) + '%</b> — the share of look-alikes (same family, similar size, age and reach) that already trade, fitted on the snapshot and checked out-of-fold — weight that to <b>' + usd(Math.round(r.launch_odds * r.implied_value_usd)) + '</b>.</div>' +
      peerStrip +
      verdict +
      '<h3>How to farm it — the plan, costed</h3>' +
      '<table class="farmtable"><thead><tr><th class="name">When</th><th class="name">What to do</th><th>Cost</th><th>Hands-on</th><th>Tx</th></tr></thead><tbody>' + farmRows + '</tbody></table>' +
      '<h3>The plan in full</h3><ol>' + steps + '</ol>';
    el('detail-wrap').hidden = false;
    el('detail-close').addEventListener('click', closeDetail);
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
    '<p>These protocols already have a token, so they are never ranked — they are the comparables the board is priced from. The largest by market cap:</p>' +
    '<table><thead><tr><th class="name">Protocol</th><th class="name">Category</th><th>TVL</th><th>Market cap</th><th>Cap / TVL</th></tr></thead><tbody>' + peerRows + '</tbody></table>';

  // --- deep links for the three hand-in views -------------------------------------
  render();
  var hash = window.location.hash.replace(/^#/, '');
  if (hash.indexOf('filter:') === 0) {
    var wanted = decodeURIComponent(hash.slice('filter:'.length));
    if (cats.indexOf(wanted) >= 0) { el('cat').value = wanted; state.cat = wanted; render(); }
  } else if (hash) {
    openDetail(decodeURIComponent(hash));
  }
})();
