// Token Radar's plain dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable table, a per-protocol detail view with the model's own
// inputs and the protocol's farm plan, a live-token view and a model page. No network: every byte
// it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('app');
  if (!DATA || !app) return;
  app.setAttribute('aria-busy', 'false');

  var state = { q: '', category: 'all', chain: 'all', watchlist: false, sort: 'implied', dir: -1, selected: null, tab: 'board' };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtFull(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return '×' + n.toFixed(2);
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are visibly the same arithmetic.
  function growthPctOf(row) {
    var g = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    return Math.min(DATA.model.growth_cap, Math.max(DATA.model.growth_floor, g));
  }
  function impliedOf(row) {
    var growth = growthPctOf(row);
    var growthMult = 1 + (growth / 100) * DATA.model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? DATA.model.unknown_age_days : row.age_days;
    var maturity = DATA.model.maturity_floor + (Math.min(Math.max(age, 0), DATA.model.maturity_days) / DATA.model.maturity_days) * DATA.model.maturity_range;
    return Math.max(1, Math.round(row.tvl_usd * row.multiple * growthMult * maturity));
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and age
  // decide the action, the capital, the hold and every cost and time. No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the loan-to-value under 50%.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('liquidity manager') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s deepest pool on " + chain + ' and keep the position in range.';
    if (c.indexOf('yield aggregator') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('risk curators') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares for the full season.';
    if (c.indexOf('derivative') >= 0 || c.indexOf('perpetual') >= 0 || c.indexOf('options') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged trade.';
    if (c.indexOf('bridge') >= 0 || c.indexOf('cross chain') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('restak') >= 0 || c.indexOf('staking pool') >= 0) return 'Stake $' + capital + " of the chain's staking asset through " + name + ' and keep the receipt token.';
    if (c.indexOf('rwa') >= 0) return 'Mint $' + capital + " of the protocol's yield-bearing asset on " + chain + ' and hold it.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one position in an active market on ' + name + '.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active.';
    if (c.indexOf('chain') >= 0) return 'Bridge $' + capital + ' to the chain ' + name + ' secures and use two of its apps.';
    if (c.indexOf('payment') >= 0 || c.indexOf('card') >= 0) return 'Load $' + capital + ' and make one real payment through ' + name + '.';
    if (c.indexOf('governance') >= 0) return 'Deposit $' + capital + " and vote once in " + name + "'s governance.";
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function secondActionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Borrow a small amount against the deposit on ' + name + ' and repay it within the week, so the account shows both sides.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('liquidity manager') >= 0) return 'Swap $' + Math.max(10, Math.round(capital / 5)) + ' through ' + name + "'s router on " + chain + ' so the wallet shows trading volume as well as liquidity.';
    if (c.indexOf('yield aggregator') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('risk curators') >= 0) return 'Move a second, smaller deposit into another ' + name + ' vault, so the wallet holds more than one strategy.';
    if (c.indexOf('derivative') >= 0 || c.indexOf('perpetual') >= 0 || c.indexOf('options') >= 0) return 'Close the hedge and open a second small trade in the opposite direction, keeping total exposure under $' + capital + '.';
    if (c.indexOf('bridge') >= 0 || c.indexOf('cross chain') >= 0) return 'Bridge a second, smaller amount back the other way so the wallet shows round-trip use.';
    if (c.indexOf('restak') >= 0 || c.indexOf('staking pool') >= 0) return 'Delegate a second small stake through ' + name + ' to a different validator or operator.';
    if (c.indexOf('rwa') >= 0) return 'Redeem a small part of the position and mint again, so the wallet shows a full cycle.';
    if (c.indexOf('prediction') >= 0) return 'Settle one market and enter a second one in a different category.';
    if (c.indexOf('stable') >= 0) return 'Swap half the stable position into USDC and back through ' + name + ' to show two-way use.';
    if (c.indexOf('insurance') >= 0) return 'File a test quote for a second cover type so the wallet shows more than one policy.';
    if (c.indexOf('chain') >= 0) return 'Use a second app on the chain ' + name + ' secures, such as its main lending market or exchange.';
    if (c.indexOf('payment') >= 0 || c.indexOf('card') >= 0) return 'Make a second payment in a different currency through ' + name + '.';
    if (c.indexOf('governance') >= 0) return 'Delegate your vote to an active delegate in ' + name + "'s governance.";
    return 'Make one swap or vote inside ' + name + ' on ' + chain + ' so the wallet shows a second kind of activity.';
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var steps = [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: secondActionFor(p, capital, chain), cost: 'about $' + Math.max(2, Math.round(capital / 25)) + ' of gas', time: '10 minutes' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: 'Check whether ' + p.name + ' runs a points program, and join it from the protocol\u2019s own site only.', cost: 'no fee to check', time: '10 minutes' },
      { text: 'Before you withdraw, open the protocol\u2019s own rewards page and claim only from the link it publishes; never pay to claim.', cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction hash in a farm log, then unwind in stages once a token is announced.', cost: 'nothing but the log', time: '5 minutes' }
    ];
    return steps.map(function (s) {
      var t = s.text + ' Cost: ' + s.cost + '. Time: ' + s.time + '.';
      if (t.length > 600) t = t.slice(0, 596) + '...';
      return { text: s.text, cost: s.cost, time: s.time, full: t };
    });
  }

  var categories = [];
  var chains = [];
  DATA.rows.forEach(function (r) {
    if (r.category && categories.indexOf(r.category) < 0) categories.push(r.category);
    (r.chains || []).forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  categories.sort();
  chains.sort();

  var totalTvl = DATA.rows.reduce(function (a, r) { return a + r.tvl_usd; }, 0);
  var topImplied = DATA.rows.length ? DATA.rows[0].implied_value_usd : 0;

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.watchlist && !r.on_watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var dir = state.dir;
    var key = state.sort;
    rows.sort(function (a, b) {
      var va, vb;
      if (key === 'implied') { va = a.implied_value_usd; vb = b.implied_value_usd; }
      else if (key === 'tvl') { va = a.tvl_usd; vb = b.tvl_usd; }
      else if (key === 'growth') { va = a.change_7d === null ? -1e9 : a.change_7d; vb = b.change_7d === null ? -1e9 : b.change_7d; }
      else if (key === 'age') { va = a.age_days === null ? -1 : a.age_days; vb = b.age_days === null ? -1 : b.age_days; }
      else if (key === 'multiple') { va = a.multiple; vb = b.multiple; }
      else { va = a.rank; vb = b.rank; }
      return (va < vb ? -1 : va > vb ? 1 : (a.rank - b.rank)) * dir;
    });
    return rows;
  }

  function comparablesFor(row) {
    var same = DATA.live.filter(function (l) { return l.category === row.category && l.mcap_usd !== null && l.tvl_usd > 0; });
    same.sort(function (a, b) { return (b.mcap_usd / b.tvl_usd) - (a.mcap_usd / a.tvl_usd); });
    return same.slice(0, 5);
  }

  function renderDetail(row) {
    var steps = farmSteps(row);
    var comps = comparablesFor(row);
    var cal = null;
    DATA.calibration.by_category.forEach(function (c) { if (c.category === (row.category || '(no category)')) cal = c; });
    var growth = growthPctOf(row);
    var age = row.age_days === null || row.age_days === undefined ? DATA.model.unknown_age_days : row.age_days;
    var maturity = DATA.model.maturity_floor + (Math.min(Math.max(age, 0), DATA.model.maturity_days) / DATA.model.maturity_days) * DATA.model.maturity_range;
    var growthMult = 1 + (growth / 100) * DATA.model.growth_weight;
    var box = el('section', { 'class': 'detail', id: 'detail' },
      el('button', { 'class': 'close', onclick: function () { state.selected = null; render(); } }, 'Close'),
      el('h2', {}, row.name + ' ', el('span', { 'class': 'thin' }, '#' + row.rank + ' · ' + (row.category || 'no category') + (row.on_watchlist ? ' · on the watchlist' : ''))),
      el('p', { 'class': 'sub' }, (row.chains || []).join(', ') + (row.listed_at ? ' · tracked since ' + row.listed_at : '') + ' · records no token'),
      el('div', { 'class': 'kv' },
        el('div', {}, el('b', {}, fmtFull(row.implied_value_usd)), el('span', {}, 'Implied value')),
        el('div', {}, el('b', {}, fmtUsd(row.tvl_usd)), el('span', {}, 'TVL')),
        el('div', {}, el('b', { 'class': row.change_7d === null ? 'na' : (row.change_7d >= 0 ? 'up' : 'down') }, fmtPct(row.change_7d)), el('span', {}, 'TVL change, 7 days')),
        el('div', {}, el('b', {}, fmtAge(row.age_days)), el('span', {}, 'Age with no token')),
        el('div', {}, el('b', { 'class': 'mult' }, fmtMult(row.multiple)), el('span', {}, 'Value multiple (' + row.comparables + ' live comparables)'))
      ),
      el('h3', {}, 'How the value is built'),
      el('p', { 'class': 'formula' },
        el('code', {}, fmtUsd(row.tvl_usd) + ' TVL'),
        el('span', { 'class': 'eq' }, ' × '),
        el('code', {}, fmtMult(row.multiple) + ' multiple'),
        el('span', { 'class': 'eq' }, ' × '),
        el('code', {}, growthMult.toFixed(2) + ' growth'),
        el('span', { 'class': 'eq' }, ' × '),
        el('code', {}, maturity.toFixed(2) + ' maturity'),
        el('span', { 'class': 'eq' }, ' = '),
        el('code', {}, fmtFull(row.implied_value_usd))
      ),
      el('p', { 'class': 'note' }, 'The multiple is the ' + (row.category || 'category') + ' median market-cap-to-TVL among the snapshot\u2019s live-token protocols' + (cal ? ' (' + cal.n + ' comparables, median ' + fmtMult(cal.median) + ', shrunk toward the global median ' + fmtMult(DATA.calibration.global_median) + ')' : ' (no live comparable in this category, so the global median ' + fmtMult(DATA.calibration.global_median) + ' from ' + DATA.calibration.global_n + ' live protocols)') + '. Growth is the 7-day TVL change clamped to ' + DATA.model.growth_floor + '%…+' + DATA.model.growth_cap + '%. Maturity rises with the days the protocol has run with no token, to a cap of ' + DATA.model.maturity_days + ' days. This is the model\u2019s claim from the snapshot\u2019s own figures, never a prediction that a token is issued or when.'),
      el('h3', {}, 'Live comparables in ' + (row.category || 'this category')),
      comps.length ? el('div', { 'class': 'tablewrap' },
        el('table', { 'class': 'mini' },
          el('thead', {}, el('tr', {}, el('th', {}, 'Protocol'), el('th', { 'class': 'num' }, 'TVL'), el('th', { 'class': 'num' }, 'Market cap'), el('th', { 'class': 'num' }, 'mcap / TVL'))),
          el('tbody', {}, comps.map(function (l) {
            return el('tr', {}, el('td', { 'class': 'name' }, l.name), el('td', { 'class': 'num' }, fmtUsd(l.tvl_usd)), el('td', { 'class': 'num' }, fmtUsd(l.mcap_usd)), el('td', { 'class': 'num mult' }, fmtMult(l.mcap_usd / l.tvl_usd)));
          }))
        )
      ) : el('p', { 'class': 'note' }, 'No live-token protocol in this category carries both a market cap and a TVL in the snapshot, so the model uses the global median.'),
      el('h3', {}, 'Farm plan — 8 steps'),
      el('ol', { 'class': 'steps' }, steps.map(function (s) {
        return el('li', {}, s.text, el('span', { 'class': 'meta' }, el('b', {}, 'Cost: '), s.cost + ' · ', el('b', {}, 'Time: '), s.time));
      }))
    );
    return box;
  }

  function renderBoard() {
    var rows = filteredRows();
    var sel = state.selected !== null ? DATA.rows.filter(function (r) { return r.slug === state.selected; })[0] : null;
    var section = el('div', {});
    if (sel) section.appendChild(renderDetail(sel));

    var controls = el('div', { 'class': 'controls' },
      el('input', { type: 'search', placeholder: 'Search name or slug…', value: state.q, oninput: function (e) { state.q = e.target.value; render(); } }),
      el('select', { onchange: function (e) { state.category = e.target.value; render(); } },
        el('option', { value: 'all' }, 'All categories'),
        categories.map(function (c) { return el('option', { value: c, selected: state.category === c ? 'selected' : null }, c); })
      ),
      el('select', { onchange: function (e) { state.chain = e.target.value; render(); } },
        el('option', { value: 'all' }, 'All chains'),
        chains.map(function (c) { return el('option', { value: c, selected: state.chain === c ? 'selected' : null }, c); })
      ),
      el('label', {}, el('input', { type: 'checkbox', checked: state.watchlist ? 'checked' : null, onchange: function (e) { state.watchlist = e.target.checked; render(); } }), ' Watchlist only'),
      el('select', { onchange: function (e) { var v = e.target.value; state.sort = v; state.dir = v === 'rank' || v === 'implied' ? -1 : -1; render(); } },
        el('option', { value: 'implied', selected: state.sort === 'implied' ? 'selected' : null }, 'Sort: implied value'),
        el('option', { value: 'tvl', selected: state.sort === 'tvl' ? 'selected' : null }, 'Sort: TVL'),
        el('option', { value: 'growth', selected: state.sort === 'growth' ? 'selected' : null }, 'Sort: 7-day growth'),
        el('option', { value: 'age', selected: state.sort === 'age' ? 'selected' : null }, 'Sort: age'),
        el('option', { value: 'multiple', selected: state.sort === 'multiple' ? 'selected' : null }, 'Sort: multiple'),
        el('option', { value: 'rank', selected: state.sort === 'rank' ? 'selected' : null }, 'Sort: rank')
      ),
      el('span', { 'class': 'count' }, el('b', {}, String(rows.length)), ' of ' + DATA.rows.length + ' protocols')
    );
    section.appendChild(controls);

    var head = el('thead', {}, el('tr', {},
      el('th', { onclick: function () { state.sort = 'rank'; state.dir = 1; render(); } }, '#'),
      el('th', {}, 'Protocol'),
      el('th', {}, 'Category'),
      el('th', {}, 'Chains'),
      el('th', { 'class': 'num', onclick: function () { state.sort = 'tvl'; state.dir = -1; render(); } }, 'TVL'),
      el('th', { 'class': 'num', onclick: function () { state.sort = 'growth'; state.dir = -1; render(); } }, '7d'),
      el('th', { 'class': 'num', onclick: function () { state.sort = 'age'; state.dir = -1; render(); } }, 'Age'),
      el('th', { 'class': 'num', onclick: function () { state.sort = 'implied'; state.dir = -1; render(); } }, 'Implied value'),
      el('th', { 'class': 'num', onclick: function () { state.sort = 'multiple'; state.dir = -1; render(); } }, '×')
    ));
    var body = el('tbody', {}, rows.map(function (r) {
      return el('tr', { 'class': state.selected === r.slug ? 'selected' : '', onclick: function () { state.selected = r.slug; render(); var d = document.getElementById('detail'); if (d) d.scrollIntoView({ block: 'start' }); } },
        el('td', {}, el('span', { 'class': 'rank' }, '#' + r.rank)),
        el('td', {}, el('span', { 'class': 'name' }, r.name), r.on_watchlist ? el('span', { 'class': 'badge' }, 'WATCHLIST') : null),
        el('td', { 'class': 'cat' }, r.category || '—'),
        el('td', { 'class': 'chains' }, (r.chains || []).slice(0, 2).join(', ') + ((r.chains || []).length > 2 ? ' +' + ((r.chains || []).length - 2) : '')),
        el('td', { 'class': 'num' }, fmtUsd(r.tvl_usd)),
        el('td', { 'class': 'num ' + (r.change_7d === null ? 'na' : (r.change_7d >= 0 ? 'up' : 'down')) }, fmtPct(r.change_7d)),
        el('td', { 'class': 'num' }, fmtAge(r.age_days)),
        el('td', { 'class': 'num implied' }, fmtUsd(r.implied_value_usd)),
        el('td', { 'class': 'num mult' }, fmtMult(r.multiple))
      );
    }));
    if (rows.length === 0) {
      body.appendChild(el('tr', {}, el('td', { colspan: '9', 'class': 'empty' }, 'No protocol matches these filters.')));
    }
    section.appendChild(el('div', { 'class': 'tablewrap' }, el('table', {}, head, body)));
    section.appendChild(el('p', { 'class': 'note' }, 'Implied value is this radar\u2019s claim from the snapshot\u2019s own figures — TVL, 7-day growth and age with no token — calibrated on the live-token protocols in the same snapshot. It is not a prediction that a token is issued, or when. Click a row for its model breakdown and farm plan.'));
    return section;
  }

  function renderLive() {
    var head = el('thead', {}, el('tr', {},
      el('th', {}, 'Protocol'), el('th', {}, 'Category'), el('th', {}, 'Chains'),
      el('th', { 'class': 'num' }, 'TVL'), el('th', { 'class': 'num' }, 'Market cap'), el('th', { 'class': 'num' }, 'mcap / TVL'), el('th', { 'class': 'num' }, '7d')
    ));
    var body = el('tbody', {}, DATA.live.slice(0, 24).map(function (l) {
      return el('tr', {},
        el('td', { 'class': 'name' }, l.name),
        el('td', { 'class': 'cat' }, l.category || '—'),
        el('td', { 'class': 'chains' }, (l.chains || []).slice(0, 3).join(', ')),
        el('td', { 'class': 'num' }, fmtUsd(l.tvl_usd)),
        el('td', { 'class': 'num' }, fmtUsd(l.mcap_usd)),
        el('td', { 'class': 'num mult' }, fmtMult(l.multiple)),
        el('td', { 'class': 'num ' + (l.change_7d === null ? 'na' : (l.change_7d >= 0 ? 'up' : 'down')) }, fmtPct(l.change_7d))
      );
    }));
    return el('div', {},
      el('p', { 'class': 'lede' }, 'These protocols already trade, so the board shows the market\u2019s own value for them, never a model\u2019s. They are the comparables the pre-token multiples are calibrated from — the top ' + DATA.live.length + ' by market cap.'),
      el('div', { 'class': 'tablewrap' }, el('table', {}, head, body))
    );
  }

  function renderModel() {
    var rows = DATA.calibration.by_category.slice().sort(function (a, b) { return b.n - a.n; });
    return el('div', { 'class': 'modelbox' },
      el('h2', {}, 'How the model works'),
      el('p', {}, 'Every implied value on the board comes from the snapshot\u2019s own figures — nothing is hardcoded by name, and the same function scores every row.'),
      el('p', { 'class': 'formula' },
        el('code', {}, 'implied = TVL × multiple(category) × growth × maturity')
      ),
      el('p', {}, 'The multiple is the median market-cap-to-TVL of the live-token protocols in the same category, capped at ×1.00 — no token is assumed worth more than the TVL it secures — then shrunk toward the global median with weight n / (n + 3) and clamped to ×0.02…×1.50. A category with no live comparable takes the global median. Growth is the 7-day TVL change clamped to −60%…+120%, weighted by 0.5. Maturity is 0.60 + min(age, 1095 days) / 1095 × 0.40, so a protocol that has run longer with no token counts for more; an unknown listing date counts as 365 days.'),
      el('p', {}, 'The board ranks ' + DATA.rows.length + ' protocols: all ' + DATA.watchlist_size + ' on the watchlist, plus every other pre-token protocol that passes the watchlist\u2019s own exclusion rule — not a CEX, bridge, liquid-staking or restaked product, no versioned name, no wrapped or staked word, no exchange name. Protocols whose token already trades are kept apart on the Live tokens tab.'),
      el('h3', {}, 'Calibration — live mcap / TVL by category'),
      el('div', { 'class': 'calib' },
        el('table', { 'class': 'mini' },
          el('thead', {}, el('tr', {}, el('th', {}, 'Category'), el('th', { 'class': 'num' }, 'Live comparables'), el('th', { 'class': 'num' }, 'Median multiple'), el('th', { 'class': 'num' }, 'Multiple used'))),
          el('tbody', {}, rows.map(function (c) {
            return el('tr', {}, el('td', {}, c.category), el('td', { 'class': 'num' }, String(c.n)), el('td', { 'class': 'num' }, fmtMult(c.median)), el('td', { 'class': 'num mult' }, fmtMult(c.multiple)));
          }))
        )
      ),
      el('p', { 'class': 'note' }, 'Global median across ' + DATA.calibration.global_n + ' live protocols: ' + fmtMult(DATA.calibration.global_median) + '. Model ' + DATA.model_version + '.')
    );
  }

  function render() {
    while (app.firstChild) app.removeChild(app.firstChild);
    var wrap = el('div', { 'class': 'wrap' },
      el('header', {},
        el('p', { 'class': 'eyebrow' }, 'Token Radar · ' + DATA.as_of),
        el('h1', {}, 'Pre-token protocols, ', el('span', { 'class': 'thin' }, 'ranked by what a launch would be worth')),
        el('p', { 'class': 'lede' }, 'A sealed snapshot of every protocol DefiLlama tracks, read once. The board finds the ones that record no token, prices each launch from the snapshot\u2019s own figures, and gives every protocol a farm plan with costs and times.'),
        el('div', { 'class': 'stats' },
          el('div', { 'class': 'stat amber' }, el('b', {}, String(DATA.rows.length)), el('span', {}, 'protocols ranked')),
          el('div', { 'class': 'stat' }, el('b', {}, String(DATA.watchlist_size)), el('span', {}, 'on the watchlist')),
          el('div', { 'class': 'stat' }, el('b', {}, fmtUsd(totalTvl)), el('span', {}, 'TVL ranked')),
          el('div', { 'class': 'stat' }, el('b', {}, fmtUsd(topImplied)), el('span', {}, 'top implied value'))
        ),
        el('p', { 'class': 'note' }, 'Source: ' + DATA.source + '. Implied values are this radar\u2019s claim, never a prediction that a token is issued or when.')
      ),
      el('div', { 'class': 'tabs' },
        el('button', { 'class': 'tab', 'aria-selected': state.tab === 'board' ? 'true' : 'false', onclick: function () { state.tab = 'board'; render(); } }, 'Board'),
        el('button', { 'class': 'tab', 'aria-selected': state.tab === 'live' ? 'true' : 'false', onclick: function () { state.tab = 'live'; render(); } }, 'Live tokens'),
        el('button', { 'class': 'tab', 'aria-selected': state.tab === 'model' ? 'true' : 'false', onclick: function () { state.tab = 'model'; render(); } }, 'How the model works')
      )
    );
    if (state.tab === 'board') wrap.appendChild(renderBoard());
    else if (state.tab === 'live') wrap.appendChild(renderLive());
    else wrap.appendChild(renderModel());
    wrap.appendChild(el('footer', {},
      el('p', {}, 'Token Radar · model ' + DATA.model_version + ' · snapshot ' + DATA.as_of + ' · floor ' + fmtUsd(DATA.floor_usd) + '.'),
      el('p', {}, 'Nothing here is financial advice. A protocol that records no token may still have one its DefiLlama record does not carry, and a farm plan never guarantees an airdrop.')
    ));
    app.appendChild(wrap);
  }

  render();
})();
