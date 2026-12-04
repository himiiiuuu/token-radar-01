// Token Radar's dashboard (radar-2). It reads window.RADAR (written beside dashboard/
// by main.ts) and renders the ranked board, a filterable table, a per-protocol detail
// dialog with the model's own inputs and the protocol's farm plan, and the methodology.
// No network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  var money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function moneyShort(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return money.format(n);
  }
  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function ageLabel(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function mult(n) { return 'x' + n.toFixed(2); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // One function recomputes a row from the snapshot figures and checks the number
  // board.json carries, so the page's code and the board's data are visibly the same
  // arithmetic. implied = tvl x category multiple x growth x maturity.
  function impliedOf(row, model) {
    var g = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, g));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    return Math.max(1, Math.round(row.tvl_usd * row.category_multiple * growthMult * maturity));
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains,
  // TVL and age decide the action, the capital, the hold and every cost and time. No name
  // is special-cased. It is derived here in the page so the plan is visible source, not
  // just data.
  function firstChain(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalOf(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdOf(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function mainMove(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Put $' + capital + ' of USDC into ' + name + ' on ' + chain + ' as a supply position, then borrow a little against it and pay it back.';
    if (c.indexOf('dex') >= 0) return 'Add $' + capital + ' of liquidity to ' + name + "'s deepest pool on " + chain + ', then route a $10 swap through it every week.';
    if (c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('vault') >= 0) return 'Place $' + capital + ' in ' + name + "'s largest vault on " + chain + ' and leave the shares alone.';
    if (c.indexOf('bridge') >= 0) return 'Move $' + capital + ' of USDC to ' + chain + ' using ' + name + ', then put the bridged funds to work in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset via " + name + ' and hold on to the receipt token.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0) return 'Post $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge, closing it a day later.';
    if (c.indexOf('prediction') >= 0) return 'Back one market on ' + name + ' with $' + capital + ', then settle or exit the position.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('risk') >= 0) return 'Put $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares for the whole hold.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and keep holding it.';
    if (c.indexOf('rwa') >= 0) return 'Mint $' + capital + " of " + name + "'s yield-bearing asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy live.';
    if (c.indexOf('liquid') >= 0) return 'Deposit $' + capital + ' of the underlying asset into ' + name + ' on ' + chain + ' and hold the receipt.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and leave the position open.';
  }
  function secondMove(p, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0) return 'Take a $10 stablecoin loan from ' + name + ' on ' + chain + ' and pay it off within the week.';
    if (c.indexOf('dex') >= 0) return 'Swap $10 of USDC for another asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('yield') >= 0 || c.indexOf('vault') >= 0 || c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('risk') >= 0) return 'Claim or compound whatever rewards ' + name + ' shows for your vault on ' + chain + '.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0) return 'Close the hedge on ' + name + ' and open a new one at half the size.';
    if (c.indexOf('bridge') >= 0) return 'Send $10 back through ' + name + ' so the round trip is on the record.';
    if (c.indexOf('prediction') >= 0) return 'Open a second, smaller position on a different ' + name + ' market.';
    if (c.indexOf('rwa') >= 0 || c.indexOf('stable') >= 0) return 'Add $10 to the position and check what it has earned on ' + chain + '.';
    return "Vote or use one more feature of " + name + "'s app on " + chain + ' so the wallet shows a second kind of activity.';
  }
  function joinStep(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmPlan(p) {
    var chain = firstChain(p);
    var capital = capitalOf(p);
    var hold = holdOf(p.age_days);
    return [
      { text: 'Open a fresh wallet that holds only the funds you mean to farm, and store its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: mainMove(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas on ' + chain, time: '15 minutes to set up' },
      { text: secondMove(p, chain), cost: 'about $2 of gas', time: '10 minutes' },
      { text: 'Do one qualifying action every week, like a deposit, a borrow, a swap or a vote, for the whole hold.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Keep the position for at least ' + hold + ' days so the activity lands in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before withdrawing, open the protocol's own points or rewards page and claim only through the link it publishes, then log the wallet, the dates and every transaction.", cost: 'no fee to check, and never pay to claim', time: '15 minutes' }
    ].map(joinStep);
  }

  function loadHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('tab')) state.tab = params.get('tab');
  }
  function saveHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function orderedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'multiple') { av = a.category_multiple; bv = b.category_multiple; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function chainLabel(r) {
    return r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain';
  }
  function headCell(key, label) {
    var mark = state.sort === key ? '<span aria-hidden="true">' + (state.dir < 0 ? ' v' : ' ^') + '</span>' : '';
    return '<th scope="col"><button type="button" data-sort="' + key + '">' + label + mark + '</button></th>';
  }

  function topHtml() {
    return '<header class="top">' +
      '<div class="brand"><span class="mark"></span><span class="brand-name">TOKEN RADAR</span></div>' +
      '<div class="top-meta"><span>Snapshot ' + esc(DATA.as_of) + '</span><span>DefiLlama protocol index</span><span>' + esc(DATA.model_version) + ' model</span></div>' +
      '</header>';
  }

  function ledeHtml() {
    return '<section class="lede"><div>' +
      '<h1>' + DATA.watchlist_size + ' watchlist protocols, ranked by implied value</h1>' +
      '<p>The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor, each priced by its own category\u2019s comps. Implied value is a model, not a promise.</p>' +
      '</div><div class="facts">' +
      '<div class="fact"><span>Watchlist covered</span><b>' + DATA.watchlist_size + ' / ' + DATA.watchlist_size + '</b></div>' +
      '<div class="fact"><span>Pre-token rows scored</span><b>' + DATA.board_size + '</b></div>' +
      '<div class="fact"><span>Early rows below the floor</span><b>' + DATA.early_size + '</b></div>' +
      '<div class="fact"><span>Live-token set aside</span><b>' + DATA.live_size + '</b></div>' +
      '</div></section>';
  }

  function controlsHtml() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    function options(list, current, allLabel) {
      var out = '<option value="all"' + (current === 'all' ? ' selected' : '') + '>' + allLabel + '</option>';
      list.forEach(function (c) {
        out += '<option value="' + esc(c) + '"' + (c === current ? ' selected' : '') + '>' + esc(c) + '</option>';
      });
      return out;
    }
    return '<div class="controls">' +
      '<div class="field"><label for="q">Search</label><input type="search" id="q" placeholder="Search name, category or chain" value="' + esc(state.q) + '" aria-label="Search the board"></div>' +
      '<div class="field"><label for="category">Category</label><select id="category" aria-label="Filter by category">' + options(categories, state.category, 'All categories') + '</select></div>' +
      '<div class="field"><label for="chain">Chain</label><select id="chain" aria-label="Filter by chain">' + options(chains, state.chain, 'All chains') + '</select></div>' +
      '<div class="field"><span class="sub">Token status</span><div class="tabs">' +
      '<button type="button" data-tab="pre-token" aria-pressed="' + (state.tab === 'pre-token') + '">Pre-token</button>' +
      '<button type="button" data-tab="live" aria-pressed="' + (state.tab === 'live') + '">Live token</button>' +
      '</div></div>' +
      '<span class="count">' + (state.tab === 'pre-token' ? filteredRows().length + ' rows shown' : DATA.live.length + ' live-token protocols') + '</span>' +
      '</div>';
  }

  function boardHtml() {
    var list = orderedRows(filteredRows());
    if (list.length === 0) {
      return '<div class="panel"><div class="empty"><h2>No protocol matches that filter</h2>' +
        '<p>Clear the search or pick another category to see the board again.</p>' +
        '<button class="button primary" type="button" data-clear="1">Clear filters</button></div></div>';
    }
    var max = list[0].implied_value_usd || 1;
    var rowsHtml = list.map(function (r) {
      var growth = r.change_7d === null ? 'n/a' : pct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var width = Math.max(3, Math.round((r.implied_value_usd / max) * 100));
      return '<tr data-slug="' + esc(r.slug) + '" data-selected="' + (state.selected === r.slug) + '" tabindex="0">' +
        '<td class="num">' + r.rank + '</td>' +
        '<td><div class="name"><b>' + esc(r.name) + '</b><span class="sub">' + esc(r.category || 'Other') + ' on ' + esc(chainLabel(r)) + '</span></div></td>' +
        '<td class="num">' + moneyShort(r.tvl_usd) + '</td>' +
        '<td class="num ' + growthClass + '">' + growth + '</td>' +
        '<td class="num">' + ageLabel(r.age_days) + '</td>' +
        '<td class="num">' + mult(r.category_multiple) + '</td>' +
        '<td><div class="implied"><div class="bar" aria-hidden="true"><i style="width:' + width + '%"></i></div><span class="num">' + moneyShort(r.implied_value_usd) + '</span></div></td>' +
        '<td><span class="status hot">no token</span></td></tr>';
    }).join('');
    return '<div class="panel"><div class="table-wrap"><table>' +
      '<caption class="sub">Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.</caption>' +
      '<thead><tr>' + headCell('implied', 'Rank') + headCell('name', 'Protocol') + headCell('tvl', 'TVL') + headCell('growth', '7d') + headCell('age', 'Age') + headCell('multiple', 'Comp x') + headCell('implied', 'Implied value') + '<th scope="col">Token</th></tr></thead>' +
      '<tbody>' + rowsHtml + '</tbody></table></div></div>';
  }

  function liveHtml() {
    var rowsHtml = DATA.live.map(function (r) {
      return '<tr><td class="num">live</td>' +
        '<td><div class="name"><b>' + esc(r.name) + '</b><span class="sub">' + esc(r.category || 'Other') + ' on ' + esc(chainLabel(r)) + '</span></div></td>' +
        '<td class="num">' + moneyShort(r.tvl_usd) + '</td>' +
        '<td class="num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg') + '">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + moneyShort(r.mcap_usd) + '</td>' +
        '<td><span class="status live">already trades</span></td></tr>';
    }).join('');
    return '<div class="panel"><div class="table-wrap"><table>' +
      '<caption class="sub">Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.</caption>' +
      '<thead><tr><th scope="col">Status</th><th scope="col">Protocol</th><th scope="col">TVL</th><th scope="col">7d</th><th scope="col">Market cap</th><th scope="col">Token</th></tr></thead>' +
      '<tbody>' + rowsHtml + '</tbody></table></div></div>';
  }

  function modelHtml() {
    var m = DATA.model;
    var compRows = DATA.comps.slice(0, 12).map(function (c) {
      return '<tr><td>' + esc(c.category) + '</td><td class="num">' + mult(c.multiple) + '</td><td class="num">' + c.comps_n + '</td></tr>';
    }).join('');
    return '<section class="panel model"><h2>How implied value is computed</h2>' +
      '<p class="sub">Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked. A dollar of TVL is worth more in a category whose live tokens trade at a high multiple of TVL than in one whose tokens trade low.</p>' +
      '<div class="formula">implied = round( tvl_usd x category multiple x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') )</div>' +
      '<p class="sub">The category multiple is the median market-cap / TVL of the tokenized protocols in that category (at least ' + m.min_comps + ' comps, else the global median of ' + mult(DATA.global_multiple) + ', clamped to ' + mult(m.multiple_floor) + ' .. ' + mult(DATA.global_multiple * m.multiple_cap_factor) + '). Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. This is an estimate of what a token would be worth if the protocol\u2019s record stayed as it is, not a price and not a prediction that one launches.</p>' +
      '<table class="comps"><caption class="sub">Strongest category multiples in this snapshot</caption>' +
      '<thead><tr><th scope="col">Category</th><th scope="col">Multiple</th><th scope="col">Comps</th></tr></thead>' +
      '<tbody>' + compRows + '</tbody></table></section>';
  }

  var dialog = document.createElement('dialog');
  dialog.className = 'detail';
  dialog.id = 'detail';
  dialog.setAttribute('aria-labelledby', 'detail-title');
  dialog.addEventListener('close', function () { state.selected = null; saveHash(); });

  function openDetail(slug) {
    var row = null;
    DATA.rows.forEach(function (r) { if (r.slug === slug) row = r; });
    if (!row) return;
    state.selected = slug;
    saveHash();
    var steps = farmPlan(row);
    var check = impliedOf(row, DATA.model);
    var stepsHtml = steps.length > 0
      ? '<ol class="steps">' + steps.map(function (s) {
          var at = s.indexOf(' Cost: ');
          var action = at >= 0 ? s.slice(0, at) : s;
          var tail = at >= 0 ? s.slice(at + 1) : '';
          return '<li><b>' + esc(action) + '</b><span class="cost">' + esc(tail) + '</span></li>';
        }).join('') + '</ol>'
      : '<p class="sub">No farm plan in this dataset for this protocol.</p>';
    dialog.innerHTML =
      '<div class="detail-head"><div>' +
      '<span class="brand-name">Rank ' + row.rank + ' of ' + DATA.board_size + '  ·  no token on record</span>' +
      '<h2 id="detail-title">' + esc(row.name) + '</h2>' +
      '<p class="sub">' + esc(row.category || 'Other') + ' on ' + esc(row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') + '</p>' +
      '</div><button class="close" type="button" aria-label="Close details" data-close="1">Close</button></div>' +
      '<section class="detail-section"><h3>Implied value</h3><div class="equation">' +
      '<div><span>TVL</span><b class="num">' + moneyShort(row.tvl_usd) + '</b></div>' +
      '<div><span>Category multiple</span><b class="num">' + mult(row.category_multiple) + (row.comps_n > 0 ? ' (' + row.comps_n + ' comps)' : ' (global)') + '</b></div>' +
      '<div><span>Seven-day growth</span><b class="num">' + pct(row.change_7d) + '</b></div>' +
      '<div><span>Age with no token</span><b class="num">' + ageLabel(row.age_days) + '</b></div>' +
      '<div><span>Growth multiplier</span><b class="num">' + row.growth_multiplier + '</b></div>' +
      '<div><span>Maturity multiplier</span><b class="num">' + row.maturity_multiplier + '</b></div>' +
      '<div><span>Implied value</span><b class="num">' + moneyShort(row.implied_value_usd) + '</b></div>' +
      '<div><span>Check</span><b class="num">' + moneyShort(check) + '</b></div>' +
      '</div><p class="sub">Model ' + esc(DATA.model_version) + ': the same function scores every protocol. The page recomputes this row as ' + moneyShort(check) + (check === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.</p></section>' +
      '<section class="detail-section"><h3>Farm plan</h3>' + stepsHtml + '</section>';
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.innerHTML = '<div class="shell">' + topHtml() + ledeHtml() + controlsHtml() +
      (state.tab === 'pre-token' ? boardHtml() : liveHtml()) +
      (state.tab === 'pre-token' ? modelHtml() : '') +
      '<p class="note">Source: ' + esc(DATA.source) + '. A protocol that records no token may still have one its DefiLlama record does not carry; this board says a protocol records no token, never that it has none.</p></div>';
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  app.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'q') { state.q = e.target.value; saveHash(); render(); }
  });
  app.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'category') { state.category = e.target.value; saveHash(); render(); }
    if (e.target && e.target.id === 'chain') { state.chain = e.target.value; saveHash(); render(); }
  });
  app.addEventListener('click', function (e) {
    var t = e.target;
    while (t && t !== app) {
      if (t.dataset && t.dataset.sort) {
        var key = t.dataset.sort;
        if (state.sort === key) state.dir = -state.dir;
        else { state.sort = key; state.dir = -1; }
        render();
        return;
      }
      if (t.dataset && t.dataset.tab) { state.tab = t.dataset.tab; render(); return; }
      if (t.dataset && t.dataset.clear) { state.q = ''; state.category = 'all'; state.chain = 'all'; saveHash(); render(); return; }
      if (t.dataset && t.dataset.close) { dialog.close(); return; }
      if (t.dataset && t.dataset.slug) { openDetail(t.dataset.slug); return; }
      t = t.parentNode;
    }
  });
  app.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.dataset && e.target.dataset.slug) {
      e.preventDefault();
      openDetail(e.target.dataset.slug);
    }
  });

  loadHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
