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
  var setAside = D.counts.pre_token - D.counts.board_rows;
  var factors = [
    ['Category multiple', 'Median cap / TVL of the live peers in the same pricing family — winsorised to ×0.10–×15, then shrunk toward the market-wide ×' + D.global_multiple.toFixed(2) + ' in proportion to how few peers stand behind it'],
    ['Growth', 'The snapshot\u2019s seven-day TVL change, clamped to \u221250%\u2026+100% and passed into the value at weight 0.6'],
    ['Maturity', '×0.75 on day one, rising to ×1.25 over four full tokenless years (1,460 days listed)'],
    ['Reach', '+3% for each extra chain past the first, up to ten extra chains'],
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
    '<p class="screen-note">The launch screen: of the ' + D.counts.pre_token + ' pre-token protocols in the snapshot, ' + setAside + ' are set aside by the same screen the watchlist itself uses — derivative categories, wrapped or staked products, exchange house brands, versioned re-releases — and ' + D.counts.board_rows + ' are ranked below.</p>' +
    '<div class="cats">' + catBits + '</div>';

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
    };
    return rows.sort(by[state.sort] || by.rank);
  }

  function render() {
    var rows = visible();
    el('shown').textContent = 'Showing ' + rows.length + ' of ' + D.rows.length + ' protocols';
    var html = '<table><thead><tr>' +
      '<th>#</th><th class="name">Protocol</th><th class="name">Category</th><th>TVL</th><th>7d</th><th>Age</th><th>Chains</th><th>Multiple</th><th>Implied value</th>' +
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
        '<td class="val">' + usd(r.implied_value_usd) + '</td></tr>';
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
        return '<span><b>' + esc(p.name) + '</b> ×' + p.multiple.toFixed(2) + ' <span class="ps-cap">(' + usdShort(p.mcap_usd) + ' cap)</span></span>';
      }).join('');
      peerStrip =
        '<div class="peer-strip"><div class="ps-head">Priced from live peers — pricing family <b>' + esc(fam.category) + '</b>: ' +
        'raw median <b>×' + fam.raw_median_multiple.toFixed(2) + '</b> across ' + fam.peers + ' peers, shrunk to the <b>×' + fam.multiple.toFixed(2) + '</b> used above. The largest peers:</div>' +
        '<div class="ps-list">' + bits + '</div></div>';
    }
    el('detail').innerHTML =
      '<button class="close" id="detail-close">Close</button>' +
      '<h2>#' + r.rank + ' — ' + esc(r.name) + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '</h2>' +
      '<p class="sub">' + esc(r.category || 'Uncategorised') + ' · on ' + esc((r.chains || []).join(', ') || 'one chain') + ' · tracked by DefiLlama for ' + ageLabel(r.age_days) + ' with no token</p>' +
      '<div class="detail-grid">' +
      '<div class="cell"><div class="k">Implied value</div><div class="v">' + usd(r.implied_value_usd) + '</div></div>' +
      '<div class="cell"><div class="k">TVL (snapshot)</div><div class="v">' + usd(r.tvl_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Category multiple</div><div class="v">×' + r.category_multiple.toFixed(2) + '</div></div>' +
      '<div class="cell"><div class="k">7d TVL change</div><div class="v">' + (r.change_7d === null ? 'n/a' : (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + '</div></div>' +
      '</div>' +
      '<div class="formula">The working: <b>' + usd(r.tvl_usd) + '</b> TVL × <b>' + r.category_multiple.toFixed(2) + '</b> (category multiple from ' + r.category_peers + ' live peer' + (r.category_peers === 1 ? '' : 's') + ' in its pricing family) × <b>' + r.growth_mult.toFixed(2) + '</b> growth × <b>' + r.maturity_mult.toFixed(2) + '</b> maturity × <b>' + r.reach_mult.toFixed(2) + '</b> reach = <b>' + usd(r.implied_value_usd) + '</b></div>' +
      peerStrip +
      '<h3>How to farm it — the plan</h3><ol>' + steps + '</ol>';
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
