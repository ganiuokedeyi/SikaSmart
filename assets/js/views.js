/* ==========================================================================
   SIKASMART — views.js
   The screens. Every figure is calculated from SikaStore, so adding,
   editing or deleting an entry updates the whole page straight away.
   Uses the same components and classes as the original design.
   ========================================================================== */

(function (root) {
  'use strict';

  var S = root.SikaStore, U = root.SikaUI;
  var esc = U.esc, $ = U.$, $$ = U.$$, ICON = U.icon;

  var view = null, actions = null;
  var firstPaint = true;
  var reduceMotion = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* What the person has chosen on screen (kept while they move around). */
  var ui = {
    range: pref('sikasmart:range', 'month'),
    incomeTab: 'overview', incomeCat: '',
    budgetMonth: S.monthOf(S.today()),
    trend: 'available',
    lists: {
      expense: { q: '', chip: '', cat: '', sort: 'date', dir: 'desc', page: 1, selected: {} },
      income: { q: '', chip: '', cat: '', sort: 'date', dir: 'desc', page: 1, selected: {} }
    }
  };
  function pref(key, fallback) { try { return localStorage.getItem(key) || fallback; } catch (e) { return fallback; } }
  function setPref(key, value) { try { localStorage.setItem(key, value); } catch (e) {} }

  /* ------------------------------------------------------------------------
     Small building blocks
     ------------------------------------------------------------------------ */
  function money(minor, cur, opts) { return S.money(minor, cur, opts); }
  function major(minor) { return Math.round(minor) / 100; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  function delta(now, before, goodWhenUp) {
    if (!before) return '';
    var pct = Math.round((now - before) / Math.abs(before) * 100);
    if (pct === 0) return '<span class="delta delta--flat">0%</span>';
    var up = pct > 0;
    return '<span class="delta ' + (up === goodWhenUp ? 'delta--up' : 'delta--down') + '">' + (up ? ICON.arrowUp : ICON.arrowDown) + Math.abs(pct) + '%</span>';
  }

  function monogram(name) {
    var c = String(name).trim().charAt(0).toUpperCase() || '?';
    return '<span class="avatar avatar--sm monogram" aria-hidden="true">' + esc(c) + '</span>';
  }

  function btn(label, act, opts) {
    opts = opts || {};
    return '<button class="btn ' + (opts.cls || 'btn--ghost') + '" type="button" data-act="' + act + '"' + (opts.id ? ' data-id="' + esc(opts.id) + '"' : '') + (opts.label ? ' aria-label="' + esc(opts.label) + '"' : '') + '>' + (opts.icon || '') + esc(label) + '</button>';
  }
  function addBtn(label, kind) { return btn(label, 'add:' + kind, { cls: 'btn--primary', icon: ICON.plus }); }
  function exportBtn(label) { return btn(label || 'Export transactions (Excel)', 'export', { icon: ICON.download }); }

  function currencySelect() {
    var cur = S.activeCurrency(), list = S.accounts();
    if (list.length < 2) return '';
    return '<select class="select" style="width:auto" aria-label="Currency" data-currency>' + list.map(function (a) {
      return '<option value="' + esc(a.currency) + '"' + (a.currency === cur ? ' selected' : '') + '>' + esc(S.currencies[a.currency].name) + ' (' + S.symbol(a.currency) + ')</option>';
    }).join('') + '</select>';
  }
  function rangeSelect(keys) {
    return '<select class="select" style="width:auto" aria-label="Date range" data-range>' + S.ranges.filter(function (r) { return keys.indexOf(r[0]) > -1; }).map(function (r) {
      return '<option value="' + r[0] + '"' + (r[0] === ui.range ? ' selected' : '') + '>' + r[1] + '</option>';
    }).join('') + '</select>';
  }

  function setHead(title, sub) {
    var h1 = $('.pagehead h1'), p = $('.pagehead__sub');
    if (h1) h1.textContent = title;
    if (p) p.textContent = sub;
  }
  function setActions(html) { actions.innerHTML = html; }

  function emptyPanel(art, title, text, buttons) {
    return '<section class="panel empty"><span class="empty__art">' + art + '</span><h2>' + esc(title) + '</h2><p>' + esc(text) + '</p>' +
      (buttons ? '<div style="display:flex;gap:var(--s-2);flex-wrap:wrap;justify-content:center">' + buttons + '</div>' : '') + '</section>';
  }

  function stat(label, deltaHtml, value, foot, spark, tone) {
    return '<article class="stat" data-reveal><div class="stat__top"><span class="label">' + label + '</span>' + (deltaHtml || '') + '</div>' +
      '<p class="stat__value">' + value + '</p><div class="stat__foot"><span class="muted" style="font-size:var(--text-xs)">' + foot + '</span>' +
      (spark && spark.length > 1 ? '<span class="stat__spark chart__wrap" data-chart="spark"' + (tone ? ' data-tone="' + tone + '"' : '') + ' data-values="' + spark.join(',') + '"></span>' : '') + '</div></article>';
  }

  function rankRows(list, cur, limit) {
    list = list.slice(0, limit || 6);
    var max = list.length ? list[0].total : 1;
    return '<div class="rank">' + list.map(function (c) {
      return '<div class="rank__row"><div class="rank__meta"><span>' + esc(c.category) + '</span><span class="num">' + money(c.total, cur) + '</span></div>' +
        '<div class="rank__track"><div class="rank__fill" style="--w:' + Math.max(2, Math.round(c.total / max * 100)) + '%"></div></div></div>';
    }).join('') + '</div>';
  }

  function meterFill(state) { return state === 'over' ? ' meter__fill--err' : state === 'warn' ? ' meter__fill--warn' : ''; }

  function barChart(rows, key, cur, title, height) {
    return '<div class="chart__wrap" data-chart="bar" data-height="' + (height || 200) + '" data-prefix="' + esc(S.symbol(cur)) + '" data-title="' + esc(title) + '" data-values="' +
      rows.map(function (r) { return major(r[key]); }).join(',') + '" data-labels="' + rows.map(function (r) { return esc(r.label); }).join(',') + '"></div>';
  }

  var DONUT_COLORS = ['var(--accent)', 'var(--ok)', 'var(--warn)', 'var(--err)', 'var(--fg-faint)'];
  function donut(slices, cur, centerLabel, title) {
    slices = slices.filter(function (s) { return s.total > 0; });
    var total = slices.reduce(function (t, s) { return t + s.total; }, 0);
    var top = slices.slice(0, 4), rest = slices.slice(4).reduce(function (t, s) { return t + s.total; }, 0);
    if (rest) top.push({ category: 'Other', total: rest });
    var colors = DONUT_COLORS.slice(0, top.length);
    return '<div class="chart__wrap" data-chart="donut" data-center="' + esc(S.moneyShort(total, cur)) + '" data-center-label="' + esc(centerLabel) + '" data-title="' + esc(title) + '" data-values="' +
      top.map(function (s) { return major(s.total); }).join(',') + '" data-colors="' + colors.join(',') + '"></div>' +
      '<div class="legend" style="margin-top:var(--s-5)">' + top.map(function (s, i) {
        return '<div class="legend__row"><span class="legend__swatch" style="background:' + colors[i] + '"></span><span class="legend__name">' + esc(s.category) + '</span><span class="legend__val">' + S.percent(s.total, total) + '%</span></div>';
      }).join('') + '</div>';
  }

  /* Rows used by the "recent" tables. */
  function recentRows(list) {
    return list.map(function (t) {
      var income = t.type === 'income';
      return '<tr class="tx-row"><td class="tx-name"><div class="person">' + monogram(t.name) + '<span class="person__meta"><span class="person__name">' + esc(t.name) + '</span><span class="person__sub">' + esc(t.category) + '</span></div></td>' +
        '<td class="col-hide-sm"><span class="badge' + (income ? ' badge--ok' : '') + '">' + esc(income ? 'Income' : t.category) + '</span></td>' +
        '<td class="col-right num tx-amt">' + (income ? '+' : '') + money(t.amountMinor, t.currency) + '</td><td class="muted tx-date">' + esc(U.dayLabel(t.date)) + '</td>' +
        '<td class="col-right tx-act"><button class="btn btn--icon" type="button" data-act="tx" data-id="' + esc(t.id) + '" aria-label="Open ' + esc(t.name) + '">' + ICON.dots + '</button></td></tr>';
    }).join('');
  }

  function reveal() {
    var nodes = $$('[data-reveal]', view);
    if (!firstPaint || reduceMotion || !('IntersectionObserver' in root)) { nodes.forEach(function (n) { n.dataset.revealed = 'true'; }); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.dataset.revealed = 'true'; io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
    nodes.forEach(function (n) { io.observe(n); });
  }

  function paint(html) {
    view.innerHTML = html;
    reveal();
    if (root.SikaSmartCharts) root.SikaSmartCharts.render(view);
    firstPaint = false;
  }

  /* ------------------------------------------------------------------------
     Transaction detail drawer (income and expenses)
     ------------------------------------------------------------------------ */
  function longDate(date) {
    return S.toDate(date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
  }

  function openTxDrawer(id) {
    var t = S.transaction(id); if (!t) return;
    var income = t.type === 'income';
    var row = function (label, value) { return '<div class="substats__row"><span class="substats__label">' + label + '</span><span class="substats__value">' + value + '</span></div>'; };
    var body = '<div class="substats">' + row('Category', '<span class="badge">' + esc(t.category) + '</span>') +
      row('Amount', '<span class="num">' + (income ? '+' : '') + money(t.amountMinor, t.currency, { cents: false }) + '</span>') +
      row('Currency', '<span class="num">' + esc(t.currency) + '</span>') + row('Date', '<span class="num">' + esc(longDate(t.date)) + '</span>');
    if (!income) {
      var st = S.expenseBudgetState(t);
      body += row('Budget status', st === 'over' ? '<span class="badge badge--err"><span class="dot"></span>Over budget</span>' : st === 'within' ? '<span class="badge badge--ok"><span class="dot"></span>Within budget</span>' : '<span class="muted">No budget set</span>');
    }
    if (t.flagged) body += row('Review', '<span class="badge badge--warn">Needs review</span>');
    body += '</div>';
    if (t.note) body += '<div><p class="label" style="margin-bottom:var(--s-3)">Note</p><p style="font-size:var(--text-sm);color:var(--fg-soft);line-height:1.6;white-space:pre-wrap">' + esc(t.note) + '</p></div>';
    if (!income) {
      var month = S.monthOf(t.date), rows = S.budgetRows(t.currency, month).rows;
      var mine = rows.filter(function (r) { return r.budget.category === t.category; })[0];
      body += '<div><p class="label" style="margin-bottom:var(--s-3)">Budget progress · ' + esc(S.monthLabel(month)) + '</p>' + (mine
        ? '<div class="meter"><div class="meter__head"><span>' + esc(t.category) + '</span><span class="num muted">' + money(mine.spent, t.currency) + ' / ' + money(mine.budget.amountMinor, t.currency) + '</span></div><div class="meter__track"><div class="meter__fill' + meterFill(mine.state) + '" style="width:' + Math.min(100, mine.pct) + '%"></div></div></div>'
        : '<p style="font-size:var(--text-sm);color:var(--fg-mute)">You have not set a ' + esc(t.category) + ' budget for ' + esc(S.monthLabel(month)) + '.</p><button class="btn btn--ghost btn--sm" type="button" data-drawer-budget style="margin-top:var(--s-3)">Set a budget</button>') + '</div>';
    }
    var drawer = U.openDrawer({
      title: t.name, sub: t.category + ' · ' + (income ? 'Income' : 'Expense'), label: (income ? 'Income' : 'Expense') + ' detail', body: body,
      foot: '<button class="btn btn--danger" type="button" data-del style="margin-right:auto">Delete</button><button class="btn btn--ghost" type="button" data-drawer-close>Close</button><button class="btn btn--primary" type="button" data-edit>Edit ' + (income ? 'income' : 'expense') + '</button>'
    });
    $('[data-edit]', drawer).addEventListener('click', function () { U.closeDrawer(true); U.openForm('transaction', { id: id }); });
    $('[data-del]', drawer).addEventListener('click', function () {
      U.confirmBox({ title: 'Delete this ' + (income ? 'income' : 'expense') + '?', message: t.name + ' (' + money(t.amountMinor, t.currency) + ') will be removed from your totals. This cannot be undone.', confirm: 'Delete', danger: true }, function () {
        S.removeTransactions([id]); U.closeDrawer(); U.toast('Deleted ' + t.name);
      });
    });
    var setBudget = $('[data-drawer-budget]', drawer);
    if (setBudget) setBudget.addEventListener('click', function () { U.closeDrawer(true); U.openForm('budget', { currency: t.currency, category: t.category, month: S.monthOf(t.date) }); });
  }

  /* ------------------------------------------------------------------------
     Dashboard
     ------------------------------------------------------------------------ */
  function renderDashboard() {
    var cur = S.activeCurrency(), r = S.range(ui.range);
    setHead('Dashboard', 'A clear view of your money, spending, and savings this month.');
    setActions(currencySelect() + rangeSelect(['month', 'last', '7d', '3m', 'year']) + exportBtn('Export transactions (Excel)') + addBtn('Add transaction', 'transaction'));

    if (!S.hasData(cur)) {
      var others = S.accounts().length > 1;
      paint(emptyPanel(S.symbol(cur), others ? 'No ' + cur + ' entries yet' : 'Welcome to SikaSmart',
        'Add your first income or expense to see your money, spending, and savings here.',
        addBtn('Add transaction', 'transaction') + btn('Load demo data', 'demo')));
      return;
    }

    var sum = S.summary(cur, r.from, r.to), prev = S.summary(cur, r.prevFrom, r.prevTo);
    var bt = S.budgetTotals(cur, r.months);
    var series = S.monthlySeries(cur, S.monthOf(S.today()), 12);
    var thisPeriod = ui.range === 'month' ? 'this month' : r.period;
    var cats = S.byCategory(cur, 'expense', r.from, r.to);
    var goalsList = S.goals(cur);
    var goalsSaved = goalsList.reduce(function (t, g) { return t + S.goalProgress(g).saved; }, 0);
    var activeGoals = goalsList.filter(function (g) { return !S.goalProgress(g).done; }).length;
    var budgetMonth = S.monthOf(r.to < S.today() ? r.to : S.today());
    var plan = S.budgetRows(cur, budgetMonth).rows;
    var spark = function (key) { return series.slice(-8).map(function (x) { return major(x[key]); }); };
    var recent = S.transactions({ currency: cur, from: r.from, to: r.to }).slice(0, 6);
    var feed = S.activity(cur, 5);
    var budgetTone = !bt.has ? '' : bt.pct > 100 ? 'delta--down' : bt.pct >= 80 ? 'delta--flat' : 'delta--up';

    var html = '<section class="northstar" data-reveal aria-labelledby="ns-title"><div class="northstar__lead">' +
      '<p class="label" id="ns-title">Money available ' + esc(thisPeriod) + '</p>' +
      '<div class="northstar__value"><span class="num">' + money(sum.available, cur) + '</span>' + delta(sum.available, prev.available, true) + '</div>' +
      '<p class="soft" style="font-size:var(--text-sm);max-width:46ch">' + money(sum.income, cur) + ' received, minus ' + money(sum.spent, cur) + ' spent' + (sum.saved ? ' and ' + money(sum.saved, cur) + ' set aside for goals' : '') + '.</p>' +
      '<div class="northstar__spark chart__wrap" data-chart="spark" data-values="' + spark('available').join(',') + '"></div></div>' +
      '<div class="substats">' +
      subRow('Income received', money(sum.income, cur), delta(sum.income, prev.income, true)) +
      subRow('Money spent', money(sum.spent, cur), delta(sum.spent, prev.spent, false)) +
      subRow('Saved ' + (ui.range === 'month' ? 'this month' : 'in this period'), money(sum.saved, cur), delta(sum.saved, prev.saved, true)) +
      subRow('Budget remaining', bt.has ? money(bt.remaining, cur) : '<span class="muted">No budget set</span>', bt.has ? '<span class="delta ' + budgetTone + '">' + bt.pct + '% used</span>' : '') +
      '</div></section>';

    html += '<section class="grid grid--4" aria-label="More money summaries">' +
      stat('Budget used', bt.has ? '<span class="delta ' + budgetTone + '">' + (bt.pct > 100 ? 'over budget' : bt.pct >= 80 ? 'nearly used' : 'on track') + '</span>' : '', bt.has ? bt.pct + '%' : '—',
        bt.has ? money(bt.spent, cur) + ' of ' + money(bt.planned, cur) : 'Set a budget to track this', spark('spent'), bt.pct > 100 ? 'down' : '') +
      stat('Savings rate', '', sum.income ? S.percent(sum.saved, sum.income) + '%' : '—', sum.income ? money(sum.saved, cur) + ' of ' + money(sum.income, cur) + ' income' : 'Needs some income first', spark('saved'), 'flat') +
      stat('Expenses logged', '<span class="delta delta--flat">' + esc(ui.range === 'month' ? 'this month' : r.label.toLowerCase()) + '</span>', String(sum.expenseCount),
        sum.largestExpense ? 'Largest: ' + esc(sum.largestExpense.name) + ' ' + money(sum.largestExpense.amountMinor, cur) : 'Nothing spent yet') +
      stat('Savings goals', '<span class="delta delta--flat">' + plural(activeGoals, 'active', 'active') + '</span>', String(goalsList.length), money(goalsSaved, cur) + ' saved so far', null) +
      '</section>';

    html += '<section class="panel" data-reveal aria-labelledby="rev-title"><div class="sechead"><div><h2 id="rev-title">Money ' + (ui.trend === 'available' ? 'available' : ui.trend === 'income' ? 'received' : 'spent') + '</h2>' +
      '<p class="sechead__meta">Last 12 months in ' + esc(S.currencies[cur].name) + ' (' + S.symbol(cur) + ') · hover the chart for exact values</p></div>' +
      '<div class="chips" role="group" aria-label="Chart series">' + [['available', 'Available'], ['income', 'Income'], ['spent', 'Spent']].map(function (c) {
        return '<button class="chip" type="button" data-trend="' + c[0] + '" aria-pressed="' + (ui.trend === c[0]) + '">' + c[1] + '</button>';
      }).join('') + '</div></div><div data-trend-slot>' + trendChart(series, cur) + '</div></section>';

    html += '<section class="grid grid--2-1"><article class="panel" data-reveal aria-labelledby="ch-title" style="display:flex;flex-direction:column"><div class="sechead"><h2 id="ch-title">Spending by category</h2><span class="sechead__meta">' + esc(S.currencies[cur].name) + ' spent ' + esc(thisPeriod) + '</span></div>' +
      (cats.length ? rankRows(cats, cur, 6) +
        '<div class="substats" style="margin-top:auto;padding-top:var(--s-5);border-top:1px solid var(--hairline)">' +
        subRow('Top category', esc(cats[0].category), '<span class="delta delta--flat">' + S.percent(cats[0].total, sum.spent) + '%</span>') +
        (ui.range === 'month' ? subRow('Days left', daysLeft() + (daysLeft() === 1 ? ' day' : ' days'), '') : subRow('Expenses', String(sum.expenseCount), '')) +
        subRow('Categories used', String(cats.length), '') + '</div>'
        : '<p class="muted" style="font-size:var(--text-sm)">No spending ' + esc(thisPeriod) + '. Expenses you add will be grouped here.</p>') +
      '</article>' +
      '<article class="panel" data-reveal aria-labelledby="mix-title"><div class="sechead"><h2 id="mix-title">Budget allocation</h2><span class="sechead__meta">' + esc(S.monthLabel(budgetMonth)) + '</span></div>' +
      (plan.length ? donut(plan.map(function (p) { return { category: p.budget.category, total: p.budget.amountMinor }; }).sort(function (a, b) { return b.total - a.total; }), cur, 'Planned', 'Budget by category')
        : '<p class="muted" style="font-size:var(--text-sm);margin-bottom:var(--s-4)">No budget for ' + esc(S.monthLabel(budgetMonth)) + ' yet. A budget shows how you plan to split your money.</p>' + addBtn('Add budget', 'budget')) +
      '</article></section>';

    html += '<section class="grid grid--2-1"><article class="panel panel--flush" data-reveal aria-labelledby="acc-title"><div class="panel__head"><h2 id="acc-title">Recent transactions</h2><a class="btn btn--quiet btn--sm" href="expenses.html">View all →</a></div>' +
      (recent.length ? '<div class="tablewrap"><table class="table"><thead><tr><th>Transaction</th><th class="col-hide-sm">Category</th><th class="col-right">Amount</th><th>Date</th><th class="col-tight"><span class="sr-only">Actions</span></th></tr></thead><tbody>' + recentRows(recent) + '</tbody></table></div>'
        : '<div class="empty"><p>No transactions ' + esc(thisPeriod) + '.</p></div>') + '</article>' +
      '<article class="panel" data-reveal aria-labelledby="act-title"><div class="sechead"><h2 id="act-title">Recent activity</h2><span class="sechead__meta">Latest first</span></div><div class="feed">' +
      feed.map(function (a) { return feedItem(a, cur); }).join('') + '</div></article></section>';

    paint(html);
  }

  function subRow(label, value, extra) {
    return '<div class="substats__row"><span class="substats__label">' + label + '</span><span class="substats__value"><span class="num">' + value + '</span>' + (extra || '') + '</span></div>';
  }
  function daysLeft() {
    var t = S.today(), end = +S.monthEnd(S.monthOf(t)).slice(8), now = +t.slice(8);
    return end - now;
  }
  function trendChart(series, cur) {
    var key = ui.trend;
    return '<div class="chart__wrap" data-chart="area" data-height="260" data-prefix="' + esc(S.symbol(cur)) + '" data-title="Monthly ' + esc(key) + '" data-values="' +
      series.map(function (x) { return major(x[key]); }).join(',') + '" data-labels="' + series.map(function (x) { return esc(x.label); }).join(',') + '"></div>';
  }
  function feedItem(a, cur) {
    var icon = a.kind === 'income' ? ['ok', ICON.check, '<b>' + esc(a.title) + '</b> of ' + money(a.amountMinor, cur) + ' received']
      : a.kind === 'expense' ? ['warn', ICON.alert, '<b>' + esc(a.title) + '</b> · ' + money(a.amountMinor, cur) + ' spent']
        : ['info', ICON.plus, '<b>' + money(a.amountMinor, cur) + '</b> added to ' + esc(a.title)];
    return '<div class="feed__item"><span class="feed__icon feed__icon--' + icon[0] + '">' + icon[1] + '</span><div class="feed__body"><p class="feed__text">' + icon[2] + '</p><span class="feed__time">' + esc(U.dayLabel(a.date)) + '</span></div></div>';
  }

  /* ------------------------------------------------------------------------
     Savings goals (goals.html)
     ------------------------------------------------------------------------ */
  function monthsUntil(date) {
    var t = S.today();
    return (+date.slice(0, 4) * 12 + +date.slice(5, 7)) - (+t.slice(0, 4) * 12 + +t.slice(5, 7));
  }
  function goalPlan(g, p, cur) {
    if (p.done) return 'Goal reached';
    if (!g.targetDate) return money(p.remaining, cur) + ' still to save';
    if (g.targetDate < S.today()) return 'Target date has passed · ' + money(p.remaining, cur) + ' to go';
    var per = Math.ceil(p.remaining / Math.max(1, monthsUntil(g.targetDate)) / 100) * 100;
    return 'About ' + money(per, cur) + ' a month to reach it';
  }

  function goalCard(g) {
    var cur = g.currency, p = S.goalProgress(g);
    return '<article class="panel" data-reveal><div class="sechead"><div><h2>' + esc(g.name) + '</h2><p class="sechead__meta">' + (g.targetDate ? 'Target: ' + esc(U.dayLabel(g.targetDate)) : 'No deadline') + '</p></div>' +
      '<span class="badge ' + (p.done ? 'badge--ok' : p.pct >= 50 ? 'badge--ok' : 'badge--info') + '">' + (p.done ? 'Reached' : p.pct + '%') + '</span></div>' +
      '<div class="northstar__value" style="margin-bottom:var(--s-4)"><span class="num" style="font-size:var(--text-2xl)">' + money(p.saved, cur) + '</span><span class="muted" style="font-size:var(--text-sm)"> saved of ' + money(g.targetMinor, cur) + '</span></div>' +
      '<div class="meter"><div class="meter__head"><span>Progress</span><span class="num muted">' + p.pct + '%</span></div><div class="meter__track"><div class="meter__fill" style="width:' + p.pct + '%"></div></div></div>' +
      '<p class="muted" style="font-size:var(--text-xs);margin-top:var(--s-3)">' + esc(goalPlan(g, p, cur)) + '</p>' +
      '<div style="display:flex;justify-content:flex-end;gap:var(--s-2);margin-top:var(--s-5)">' + btn('Details', 'goal-open', { id: g.id, cls: 'btn--quiet btn--sm' }) + btn('Contribute', 'goal-contribute', { id: g.id, cls: 'btn--ghost btn--sm' }) + '</div></article>';
  }

  function renderGoals() {
    var cur = S.activeCurrency(), list = S.goals(cur);
    setHead('Savings goals', 'Set aside money for what matters most, and follow your progress.');
    setActions(currencySelect() + (list.length ? btn('Contribute', 'goal-contribute') : '') + addBtn('Add savings goal', 'goal'));
    if (!list.length) {
      paint(emptyPanel('+', 'No savings goals yet', 'Create a goal for something that matters to you, then track your progress here.', btn('Create your first goal', 'add:goal', { cls: 'btn--primary' })));
      return;
    }
    var saved = 0, remaining = 0, next = null;
    list.forEach(function (g) {
      var p = S.goalProgress(g); saved += p.saved; remaining += p.remaining;
      if (!p.done && g.targetDate && (!next || g.targetDate < next.targetDate)) next = g;
    });
    var active = list.filter(function (g) { return !S.goalProgress(g).done; }).length;
    paint('<section class="grid grid--2-1" aria-label="Savings goals overview"><article class="northstar" data-reveal><div class="northstar__lead"><p class="label">Total saved toward goals</p>' +
      '<div class="northstar__value"><span class="num">' + money(saved, cur) + '</span><span class="delta delta--up">' + plural(active, 'active goal', 'active goals') + '</span></div>' +
      '<p class="soft" style="font-size:var(--text-sm);max-width:46ch">Set aside small amounts consistently. Your goal balances are tracked separately from everyday spending.</p></div>' +
      '<div class="substats">' + subRow('Next target', next ? esc(next.name) : '<span class="muted">None set</span>', '') + subRow('Target date', next ? esc(U.dayLabel(next.targetDate)) : '<span class="muted">—</span>', '') + subRow('Still to save', money(remaining, cur), '') + '</div></article>' +
      '<article class="panel" data-reveal><div class="sechead"><div><h2>How goals work</h2><p class="sechead__meta">Each goal keeps its own target and progress.</p></div></div><div class="feed">' +
      [['info', '1', 'Choose a goal and set a target.'], ['info', '2', 'Add contributions whenever you save.'], ['ok', '3', 'Follow your progress over time.']].map(function (s) {
        return '<div class="feed__item"><span class="feed__icon feed__icon--' + s[0] + '">' + s[1] + '</span><div class="feed__body"><p class="feed__text">' + s[2] + '</p></div></div>';
      }).join('') + '</div></article></section>' +
      '<section class="grid grid--2" aria-label="Your savings goals">' + list.map(goalCard).join('') + '</section>');
  }

  function openGoalDrawer(id) {
    var g = S.goal(id); if (!g) return;
    var cur = g.currency, p = S.goalProgress(g), items = S.contributions(id);
    var row = function (label, value) { return '<div class="substats__row"><span class="substats__label">' + label + '</span><span class="substats__value">' + value + '</span></div>'; };
    var body = '<div class="substats">' + row('Target', '<span class="num">' + money(g.targetMinor, cur) + '</span>') + row('Saved', '<span class="num">' + money(p.saved, cur) + '</span>') +
      row('Still to save', '<span class="num">' + money(p.remaining, cur) + '</span>') + row('Target date', '<span class="num">' + (g.targetDate ? esc(longDate(g.targetDate)) : 'None') + '</span>') + '</div>' +
      '<div class="meter"><div class="meter__head"><span>Progress</span><span class="num muted">' + p.pct + '%</span></div><div class="meter__track"><div class="meter__fill" style="width:' + p.pct + '%"></div></div></div>' +
      '<p class="muted" style="font-size:var(--text-sm)">' + esc(goalPlan(g, p, cur)) + '</p>' +
      (g.note ? '<p style="font-size:var(--text-sm);color:var(--fg-soft);line-height:1.6;white-space:pre-wrap">' + esc(g.note) + '</p>' : '') +
      '<div><p class="label" style="margin-bottom:var(--s-3)">Contributions</p>' + (items.length ? '<div class="feed">' + items.map(function (c) {
        return '<div class="feed__item"><span class="feed__icon feed__icon--info">' + ICON.plus + '</span><div class="feed__body"><p class="feed__text"><b>' + money(c.amountMinor, cur) + '</b>' + (c.note ? ' · ' + esc(c.note) : '') + '</p><span class="feed__time">' + esc(U.dayLabel(c.date)) + '</span></div>' +
          '<button class="btn btn--icon" type="button" data-del-contrib="' + esc(c.id) + '" aria-label="Delete contribution of ' + esc(money(c.amountMinor, cur)) + ' on ' + esc(U.dayLabel(c.date)) + '" style="margin-left:auto">' + ICON.close + '</button></div>';
      }).join('') + '</div>' : '<p style="font-size:var(--text-sm);color:var(--fg-mute)">Nothing added yet. Use Contribute whenever you set money aside.</p>') + '</div>';
    var drawer = U.openDrawer({
      title: g.name, sub: 'Savings goal · ' + cur, label: 'Savings goal detail', body: body,
      foot: '<button class="btn btn--danger" type="button" data-del style="margin-right:auto">Delete goal</button><button class="btn btn--ghost" type="button" data-edit>Edit</button><button class="btn btn--primary" type="button" data-add>Contribute</button>'
    });
    $('[data-edit]', drawer).addEventListener('click', function () { U.closeDrawer(true); U.openForm('goal', { id: id }); });
    $('[data-add]', drawer).addEventListener('click', function () { U.closeDrawer(true); U.openForm('contribution', { goalId: id }); });
    $('[data-del]', drawer).addEventListener('click', function () {
      U.confirmBox({ title: 'Delete “' + g.name + '”?', message: 'The goal and its ' + plural(items.length, 'contribution', 'contributions') + ' will be removed. This cannot be undone.', confirm: 'Delete goal', danger: true }, function () {
        S.removeGoal(id); U.closeDrawer(); U.toast('Deleted ' + g.name);
      });
    });
    $$('[data-del-contrib]', drawer).forEach(function (b) {
      b.addEventListener('click', function () {
        U.confirmBox({ title: 'Delete this contribution?', message: 'It will no longer count toward ' + g.name + '.', confirm: 'Delete', danger: true }, function () {
          S.removeContribution(b.dataset.delContrib); U.closeDrawer(true); openGoalDrawer(id); U.toast('Contribution deleted');
        });
      });
    });
  }

  /* ------------------------------------------------------------------------
     Transaction list: search, filters, sort, pages, selection
     Used by Expenses and by Income → History.
     ------------------------------------------------------------------------ */
  var ARROW = '<svg class="arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';

  function listToolbar(type) {
    var st = ui.lists[type], expense = type === 'expense';
    var chips = expense ? [['', 'All'], ['month', 'This month'], ['review', 'Needs review'], ['over', 'Over budget']] : [['', 'All'], ['month', 'This month']];
    return '<div class="toolbar"><label class="toolbar__search"><span class="sr-only">Search ' + (expense ? 'expenses' : 'income') + '</span>' + ICON.search +
      '<input class="input" type="search" data-search value="' + esc(st.q) + '" placeholder="' + (expense ? 'Search expenses, merchants, categories…' : 'Search income, sources, categories…') + '" /></label>' +
      '<div class="chips" role="group" aria-label="Quick filters">' + chips.map(function (c) { return '<button class="chip" type="button" data-chip="' + c[0] + '" aria-pressed="' + (st.chip === c[0]) + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      '<select class="select" style="width:auto" aria-label="Category filter" data-cat><option value="">All categories</option>' + S.categories(type).map(function (c) { return '<option' + (st.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></div>' +
      (expense ? '<div class="bulkbar" data-bulk hidden><span class="bulkbar__count" aria-live="polite"></span>' +
        '<button class="btn btn--quiet btn--sm" type="button" data-bulk-act="category">Change category</button><button class="btn btn--quiet btn--sm" type="button" data-bulk-act="review">Mark for review</button>' +
        '<button class="btn btn--quiet btn--sm" type="button" data-bulk-act="export">Export</button><button class="btn btn--quiet btn--sm" type="button" data-bulk-act="delete">Delete</button>' +
        '<button class="btn btn--quiet btn--sm" type="button" data-bulk-act="clear" style="margin-left:auto">Clear</button></div>' : '');
  }

  function filteredList(type) {
    var st = ui.lists[type], cur = S.activeCurrency(), month = S.range('month');
    var list = S.transactions({ currency: cur, type: type, q: st.q, category: st.cat || undefined });
    if (st.chip === 'month') list = list.filter(function (t) { return t.date >= month.from && t.date <= month.to; });
    if (st.chip === 'review') list = list.filter(function (t) { return t.flagged; });
    if (st.chip === 'over') list = list.filter(function (t) { return S.expenseBudgetState(t) === 'over'; });
    var dir = st.dir === 'asc' ? 1 : -1;
    list.sort(function (a, b) {
      var av, bv;
      if (st.sort === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (st.sort === 'category') { av = a.category.toLowerCase(); bv = b.category.toLowerCase(); }
      else if (st.sort === 'amount') { av = a.amountMinor; bv = b.amountMinor; }
      else { av = a.date; bv = b.date; }
      if (av < bv) return -1 * dir; if (av > bv) return 1 * dir;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
    return list;
  }

  function pageSize() { return S.settings().compact ? 20 : 10; }

  function listBody(type) {
    var st = ui.lists[type], expense = type === 'expense', cur = S.activeCurrency();
    var list = filteredList(type), size = pageSize();
    var pages = Math.max(1, Math.ceil(list.length / size));
    if (st.page > pages) st.page = pages;
    var from = (st.page - 1) * size, rows = list.slice(from, from + size);
    var ids = {}; S.transactions({ currency: cur, type: type }).forEach(function (t) { ids[t.id] = 1; });
    Object.keys(st.selected).forEach(function (id) { if (!ids[id]) delete st.selected[id]; });

    var th = function (key, label, cls) {
      return '<th class="sortable' + (cls ? ' ' + cls : '') + '" tabindex="0" data-sort="' + key + '"' + (st.sort === key ? ' aria-sort="' + (st.dir === 'asc' ? 'ascending' : 'descending') + '"' : '') + '>' + label + ' ' + ARROW + '</th>';
    };
    if (!rows.length) {
      return '<div class="empty"><span class="empty__art">' + ICON.search + '</span><h2>No ' + (expense ? 'expenses' : 'income') + ' match that search</h2><p>Try a shorter query, or clear the filters above to see all ' + S.transactions({ currency: cur, type: type }).length + '.</p>' +
        '<button class="btn btn--ghost btn--sm" type="button" data-clear-filters>Clear filters</button></div>';
    }
    var allOnPage = rows.every(function (t) { return st.selected[t.id]; });
    var html = '<div class="tablewrap"><table class="table"><caption class="sr-only">' + (expense ? 'Expenses' : 'Income') + ', page ' + st.page + ' of ' + pages + '</caption><thead><tr>' +
      (expense ? '<th class="col-tight"><input class="check" type="checkbox" data-select-all aria-label="Select all rows on this page"' + (allOnPage ? ' checked' : '') + ' /></th>' : '') +
      th('name', expense ? 'Expense' : 'Source') + th('category', 'Category', 'col-hide-sm') + th('amount', 'Amount', 'col-right') + (expense ? '<th>Budget</th>' : '') + th('date', 'Date') +
      '<th class="col-tight"><span class="sr-only">Actions</span></th></tr></thead><tbody>';
    rows.forEach(function (t) {
      var bs = expense ? S.expenseBudgetState(t) : '';
      html += '<tr class="tx-row' + (expense ? ' tx-row--check' : '') + '" data-id="' + esc(t.id) + '"' + (st.selected[t.id] ? ' data-selected="true"' : '') + '>' +
        (expense ? '<td class="tx-check"><input class="check" type="checkbox" data-row-check="' + esc(t.id) + '" aria-label="Select ' + esc(t.name) + '"' + (st.selected[t.id] ? ' checked' : '') + ' /></td>' : '') +
        '<td class="tx-name"><div class="person">' + monogram(t.name) + '<span class="person__meta"><span class="person__name">' + esc(t.name) + (t.flagged ? ' <span class="badge badge--warn">Review</span>' : '') + '</span><span class="person__sub">' + esc(t.category) + '</span></span></div></td>' +
        '<td class="col-hide-sm"><span class="badge">' + esc(t.category) + '</span></td><td class="col-right num tx-amt">' + (expense ? '' : '+') + money(t.amountMinor, t.currency) + '</td>' +
        (expense ? '<td class="tx-budget">' + (bs === 'over' ? '<span class="badge badge--err"><span class="dot"></span>Over budget</span>' : bs === 'within' ? '<span class="badge badge--ok"><span class="dot"></span>Within budget</span>' : '<span class="muted">No budget</span>') + '</td>' : '') +
        '<td class="muted tx-date">' + esc(U.dayLabel(t.date)) + '</td>' +
        '<td class="col-right tx-act"><button class="btn btn--icon" type="button" data-act="tx" data-id="' + esc(t.id) + '" aria-label="Open ' + esc(t.name) + '">' + ICON.dots + '</button></td></tr>';
    });
    html += '</tbody></table></div><div class="pager"><span>Showing <b class="num">' + (from + 1) + '–' + (from + rows.length) + '</b> of <b class="num">' + list.length + '</b> ' + (expense ? 'expenses' : 'entries') + '</span><div class="pager__nav">' +
      '<button class="pager__btn" type="button" data-page="' + (st.page - 1) + '" aria-label="Previous page"' + (st.page === 1 ? ' disabled' : '') + '>←</button>';
    var start = Math.max(1, Math.min(st.page - 2, pages - 4)), end = Math.min(pages, start + 4);
    for (var i = start; i <= end; i++) html += '<button class="pager__btn" type="button" data-page="' + i + '"' + (i === st.page ? ' aria-current="true"' : '') + ' aria-label="Page ' + i + '">' + i + '</button>';
    html += '<button class="pager__btn" type="button" data-page="' + (st.page + 1) + '" aria-label="Next page"' + (st.page === pages ? ' disabled' : '') + '>→</button></div></div>';
    return html;
  }

  function mountList(host, type) {
    var st = ui.lists[type], expense = type === 'expense';
    var body = $('[data-list-body]', host), bulk = $('[data-bulk]', host);

    function refresh() { body.innerHTML = listBody(type); syncBulk(); }
    function syncBulk() {
      if (!bulk) return;
      var ids = Object.keys(st.selected);
      bulk.hidden = !ids.length;
      $('.bulkbar__count', bulk).textContent = plural(ids.length, 'row selected', 'rows selected');
      var anyUnflagged = ids.some(function (id) { var t = S.transaction(id); return t && !t.flagged; });
      $('[data-bulk-act="review"]', bulk).textContent = anyUnflagged ? 'Mark for review' : 'Clear review';
    }
    refresh();

    $('[data-search]', host).addEventListener('input', function (e) { st.q = e.target.value; st.page = 1; refresh(); });
    $('[data-cat]', host).addEventListener('change', function (e) { st.cat = e.target.value; st.page = 1; refresh(); });
    $$('[data-chip]', host).forEach(function (chip) {
      chip.addEventListener('click', function () {
        st.chip = chip.dataset.chip; st.page = 1;
        $$('[data-chip]', host).forEach(function (c) { c.setAttribute('aria-pressed', String(c === chip)); });
        refresh();
      });
    });

    body.addEventListener('click', function (e) {
      var sort = e.target.closest('[data-sort]');
      if (sort) { var key = sort.dataset.sort; st.dir = st.sort === key && st.dir === 'asc' ? 'desc' : (st.sort === key ? 'asc' : (key === 'amount' || key === 'date' ? 'desc' : 'asc')); st.sort = key; refresh(); var again = $('[data-sort="' + key + '"]', body); if (again) again.focus(); return; }
      var page = e.target.closest('[data-page]');
      if (page && !page.disabled) {
        var pageLabel = page.getAttribute('aria-label');
        st.page = +page.dataset.page; refresh();
        /* the table is redrawn, so put keyboard focus back on the same kind of pager button */
        var keep = pageLabel ? $('[data-page][aria-label="' + pageLabel + '"]:not([disabled])', body) : null;
        keep = keep || $('[data-page][aria-current]', body);
        if (keep) keep.focus();
        return;
      }
      if (e.target.closest('[data-clear-filters]')) {
        st.q = ''; st.chip = ''; st.cat = ''; st.page = 1;
        $('[data-search]', host).value = ''; $('[data-cat]', host).value = '';
        $$('[data-chip]', host).forEach(function (c) { c.setAttribute('aria-pressed', String(c.dataset.chip === '')); });
        refresh();
      }
    });
    body.addEventListener('keydown', function (e) {
      var sort = e.target.closest && e.target.closest('[data-sort]');
      if (sort && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); sort.click(); }
    });
    body.addEventListener('change', function (e) {
      var t = e.target;
      if (t.matches('[data-row-check]')) { if (t.checked) st.selected[t.dataset.rowCheck] = true; else delete st.selected[t.dataset.rowCheck]; refresh(); var again = $('[data-row-check="' + t.dataset.rowCheck + '"]', body); if (again) again.focus(); }
      else if (t.matches('[data-select-all]')) {
        $$('[data-row-check]', body).forEach(function (c) { if (t.checked) st.selected[c.dataset.rowCheck] = true; else delete st.selected[c.dataset.rowCheck]; });
        refresh(); var master = $('[data-select-all]', body); if (master) master.focus();
      }
    });

    if (bulk) bulk.addEventListener('click', function (e) {
      var b = e.target.closest('[data-bulk-act]'); if (!b) return;
      var ids = Object.keys(st.selected), act = b.dataset.bulkAct;
      if (act === 'clear') { st.selected = {}; refresh(); return; }
      if (act === 'category') U.openForm('bulk-category', { ids: ids, count: ids.length });
      else if (act === 'review') {
        var flag = ids.some(function (id) { var t = S.transaction(id); return t && !t.flagged; });
        S.setTransactions(ids, { flagged: flag }); U.toast(flag ? plural(ids.length, 'expense', 'expenses') + ' marked for review' : 'Review mark cleared');
      } else if (act === 'export') exportList(ids.map(S.transaction).filter(Boolean), 'expenses');
      else if (act === 'delete') U.confirmBox({ title: 'Delete ' + plural(ids.length, 'expense', 'expenses') + '?', message: 'They will be removed from your totals. This cannot be undone.', confirm: 'Delete', danger: true }, function () {
        var n = S.removeTransactions(ids); st.selected = {}; U.toast('Deleted ' + plural(n, 'expense', 'expenses'));
      });
    });
  }

  function exportList(list, name) {
    if (!list.length) { U.toast('There is nothing to export yet.'); return; }
    var symbols = {};
    S.currencyOrder.forEach(function (code) { symbols[code] = S.symbol(code); });
    U.download('sikasmart-' + name + '-' + S.today() + '.xlsx', root.SikaXlsx.transactions(list, symbols, 'Transactions'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    U.toast('Exported ' + plural(list.length, 'entry', 'entries') + ' to Excel');
  }

  function listPanel(type, heading) {
    return '<section class="panel panel--flush" data-reveal aria-labelledby="list-title-' + type + '"><h2 class="sr-only" id="list-title-' + type + '">' + heading + '</h2>' + listToolbar(type) + '<div data-list-body></div></section>';
  }

  /* ------------------------------------------------------------------------
     Expenses (expenses.html)
     ------------------------------------------------------------------------ */
  function renderExpenses() {
    var cur = S.activeCurrency(), month = S.range('month'), last = S.range('last');
    setHead('Expenses', 'Review every expense, spot patterns, and keep your spending on track.');
    setActions(currencySelect() + exportBtn('Export transactions (Excel)') + addBtn('Add expense', 'expense'));
    if (!S.transactions({ currency: cur, type: 'expense' }).length) {
      paint(emptyPanel(S.symbol(cur), 'No expenses yet', 'Add your first expense to start tracking where your money goes.', addBtn('Add expense', 'expense') + (S.hasData(cur) ? '' : btn('Load demo data', 'demo'))));
      return;
    }
    var sum = S.summary(cur, month.from, month.to), prev = S.summary(cur, last.from, last.to);
    var cats = S.byCategory(cur, 'expense', month.from, month.to), bt = S.budgetTotals(cur, month.months);
    var elapsed = +S.today().slice(8);
    paint('<section class="grid grid--4" aria-label="Expense metrics">' +
      stat('Spent this month', delta(sum.spent, prev.spent, false), money(sum.spent, cur), bt.has ? bt.pct + '% of ' + money(bt.planned, cur) + ' budget' : 'No budget set for this month') +
      stat('Largest category', cats.length ? '<span class="delta delta--flat">' + S.percent(cats[0].total, sum.spent) + '%</span>' : '', cats.length ? money(cats[0].total, cur) : '—', cats.length ? esc(cats[0].category) + ' · ' + S.percent(cats[0].total, sum.spent) + '% of spending' : 'Nothing spent this month') +
      stat('Transactions', '<span class="delta delta--flat">this month</span>', String(sum.expenseCount), 'Across ' + plural(cats.length, 'category', 'categories')) +
      stat('Daily average', '', money(Math.round(sum.spent / Math.max(1, elapsed)), cur), 'Over ' + plural(elapsed, 'day', 'days') + ' so far') +
      '</section>' + listPanel('expense', 'All expenses'));
    mountList(view, 'expense');
  }

  /* ------------------------------------------------------------------------
     Income (income.html) and Reports (reports.html)
     ------------------------------------------------------------------------ */
  function incomeByMonth(cur, cat) {
    var rows = S.monthlySeries(cur, S.monthOf(S.today()), 12);
    if (!cat) return rows.map(function (r) { return { label: r.label, v: r.income }; });
    var out = rows.map(function (r) { return { label: r.label, v: 0, month: r.month }; });
    S.transactions({ currency: cur, type: 'income', category: cat }).forEach(function (t) {
      out.forEach(function (o) { if (o.month === S.monthOf(t.date)) o.v += t.amountMinor; });
    });
    return out;
  }

  function renderIncome() {
    var cur = S.activeCurrency(), r = S.range(ui.range);
    setHead('Income', 'Track what you earn and see how your income changes month to month.');
    setActions(currencySelect() + rangeSelect(['month', 'last', '7d', '3m', 'year']) + exportBtn('Export transactions (Excel)') + addBtn('Add income', 'income'));
    var all = S.transactions({ currency: cur, type: 'income' });
    if (!all.length) {
      paint(emptyPanel('₦', 'No income yet', 'Record your salary, freelance work or any other money you receive, and your income reports will appear here.', addBtn('Add income', 'income') + (S.hasData(cur) ? '' : btn('Load demo data', 'demo'))));
      return;
    }
    var tabs = [['overview', 'Overview'], ['sources', 'Sources'], ['history', 'History']];
    var html = '<div class="tabs" role="tablist" aria-label="Income views">' + tabs.map(function (t) {
      return '<button class="tab" type="button" role="tab" id="t-' + t[0] + '" aria-selected="' + (ui.incomeTab === t[0]) + '" aria-controls="tab-panel" data-tab="' + t[0] + '" tabindex="' + (ui.incomeTab === t[0] ? '0' : '-1') + '">' + t[1] + '</button>';
    }).join('') + '</div><div id="tab-panel" role="tabpanel" aria-labelledby="t-' + ui.incomeTab + '" class="grid">';

    if (ui.incomeTab === 'overview') {
      var cat = ui.incomeCat, inRange = S.transactions({ currency: cur, type: 'income', from: r.from, to: r.to, category: cat || undefined });
      var before = S.transactions({ currency: cur, type: 'income', from: r.prevFrom, to: r.prevTo, category: cat || undefined });
      var total = inRange.reduce(function (t, x) { return t + x.amountMinor; }, 0), prevTotal = before.reduce(function (t, x) { return t + x.amountMinor; }, 0);
      var sources = {}; inRange.forEach(function (t) { sources[t.name.toLowerCase()] = 1; });
      var perMonth = incomeByMonth(cur, cat);
      var mix = S.byCategory(cur, 'income', r.from, r.to);
      var cats = {}; all.forEach(function (t) { cats[t.category] = 1; });
      html += '<section class="chips" role="group" aria-label="Income filters"><button class="chip" type="button" data-cat-chip="" aria-pressed="' + (cat === '') + '">All income</button>' +
        Object.keys(cats).sort().map(function (c) { return '<button class="chip" type="button" data-cat-chip="' + esc(c) + '" aria-pressed="' + (cat === c) + '">' + esc(c) + '</button>'; }).join('') + '</section>' +
        '<section class="grid grid--4" aria-label="Income metrics">' +
        stat('Income received', delta(total, prevTotal, true), money(total, cur), esc(r.label) + (cat ? ' · ' + esc(cat) : '')) +
        stat('Average payment', '', inRange.length ? money(Math.round(total / inRange.length), cur) : '—', 'Per payment received') +
        stat('Payments', '<span class="delta delta--flat">' + esc(r.label.toLowerCase()) + '</span>', String(inRange.length), 'Income entries in this period') +
        stat('Income sources', '', String(Object.keys(sources).length), 'Different people or places') + '</section>' +
        '<section class="panel" data-reveal><div class="sechead"><div><h2>Income by month</h2><p class="sechead__meta">Last 12 months' + (cat ? ' · ' + esc(cat) : '') + '</p></div></div>' +
        barChart(perMonth, 'v', cur, 'Income by month', 200) + '</section>' +
        '<section class="grid grid--2-1"><article class="panel" data-reveal><div class="sechead"><h2>Income sources</h2><span class="sechead__meta">' + esc(r.label) + '</span></div>' +
        (mix.length ? rankRows(mix, cur, 6) : '<p class="muted" style="font-size:var(--text-sm)">No income in this period.</p>') + '</article>' +
        '<article class="panel" data-reveal><div class="sechead"><h2>Income mix</h2></div>' + (mix.length ? donut(mix, cur, 'Income', 'Income by category') : '<p class="muted" style="font-size:var(--text-sm)">Nothing to show for this period.</p>') + '</article></section>' +
        '<section class="panel panel--flush" data-reveal><div class="panel__head"><h2>Recent income</h2><button class="btn btn--quiet btn--sm" type="button" data-tab="history">View all →</button></div>' +
        (inRange.length ? '<div class="tablewrap"><table class="table"><thead><tr><th>Source</th><th class="col-hide-sm">Category</th><th class="col-right">Amount</th><th>Date</th><th class="col-tight"><span class="sr-only">Actions</span></th></tr></thead><tbody>' + recentRows(inRange.slice(0, 8)) + '</tbody></table></div>' : '<div class="empty"><p>No income in this period.</p></div>') + '</section>';
    } else if (ui.incomeTab === 'sources') {
      var groups = {};
      S.transactions({ currency: cur, type: 'income', from: r.from, to: r.to }).forEach(function (t) {
        var key = t.name.toLowerCase();
        var g = groups[key] = groups[key] || { name: t.name, category: t.category, total: 0, count: 0, last: '' };
        g.total += t.amountMinor; g.count++; if (t.date > g.last) { g.last = t.date; g.category = t.category; }
      });
      var rows = Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) { return b.total - a.total; });
      var grand = rows.reduce(function (t, x) { return t + x.total; }, 0);
      html += rows.length ? '<section class="panel panel--flush" data-reveal><div class="panel__head"><div><h2>Income sources</h2><p class="sechead__meta">' + esc(r.label) + ' · grouped by source name</p></div></div><div class="tablewrap"><table class="table"><thead><tr><th>Source</th><th>Category</th><th class="col-right">Payments</th><th class="col-right">Total</th><th class="col-right">Share</th><th>Last received</th></tr></thead><tbody>' +
        rows.map(function (g) { return '<tr><td><div class="person">' + monogram(g.name) + '<span class="person__name">' + esc(g.name) + '</span></div></td><td><span class="badge">' + esc(g.category) + '</span></td><td class="col-right num">' + g.count + '</td><td class="col-right num">' + money(g.total, cur) + '</td><td class="col-right num">' + S.percent(g.total, grand) + '%</td><td class="muted">' + esc(U.dayLabel(g.last)) + '</td></tr>'; }).join('') +
        '</tbody></table></div></section>'
        : emptyPanel('₦', 'No income in this period', 'Choose a longer date range, or add income to see your sources here.', addBtn('Add income', 'income'));
    } else {
      html += listPanel('income', 'Income history');
    }
    html += '</div>';
    paint(html);
    if (ui.incomeTab === 'history') mountList(view, 'income');
  }

  function renderReports() {
    var cur = S.activeCurrency(), r = S.range(ui.range);
    setHead('Reports', 'Understand your cash flow, spending patterns, and progress over time.');
    setActions(currencySelect() + rangeSelect(['month', 'last', '7d', '3m', 'year']) + btn('Download report', 'report', { icon: ICON.download }));
    if (!S.hasData(cur)) {
      paint(emptyPanel('₦', 'No reports yet', 'Add income, expenses, and budgets to see your personal cash-flow reports here.', addBtn('Add transaction', 'transaction') + btn('Load demo data', 'demo')));
      return;
    }
    var sum = S.summary(cur, r.from, r.to), prev = S.summary(cur, r.prevFrom, r.prevTo), bt = S.budgetTotals(cur, r.months);
    var series = S.monthlySeries(cur, S.monthOf(S.today()), 12), cats = S.byCategory(cur, 'expense', r.from, r.to), goalsList = S.goals(cur);
    var net = sum.income - sum.spent, prevNet = prev.income - prev.spent;
    var over = bt.spent > bt.planned;
    var perfValues = over ? [1] : [major(bt.spent), major(bt.remaining)].filter(function (v) { return v > 0; });
    var perfColors = over ? ['var(--err)'] : (bt.spent > 0 ? ['var(--accent)', 'var(--surface-3)'] : ['var(--surface-3)']);
    paint('<section class="grid grid--4" aria-label="Report summary">' +
      stat('Income', delta(sum.income, prev.income, true), money(sum.income, cur), 'Across all ' + esc(S.currencies[cur].name) + ' income') +
      stat('Spent', delta(sum.spent, prev.spent, false), money(sum.spent, cur), 'Across all ' + esc(S.currencies[cur].name) + ' expenses') +
      stat('Net cash flow', delta(net, prevNet > 0 ? prevNet : 0, true), money(net, cur), 'Income minus spending') +
      stat('Budget used', '', bt.has ? bt.pct + '%' : '—', bt.has ? 'Of the plan for ' + esc(r.period) : 'No budget set for ' + esc(r.period)) + '</section>' +
      '<section class="grid grid--2"><article class="panel" data-reveal><div class="sechead"><div><h2>Income by month</h2><p class="sechead__meta">Last 12 months</p></div></div>' + barChart(series, 'income', cur, 'Monthly income', 200) + '</article>' +
      '<article class="panel" data-reveal><div class="sechead"><div><h2>Spending by month</h2><p class="sechead__meta">Last 12 months</p></div></div>' + barChart(series, 'spent', cur, 'Monthly spending', 200) + '</article></section>' +
      '<section class="grid grid--2-1"><article class="panel" data-reveal><div class="sechead"><h2>Spending by category</h2><span class="sechead__meta">' + esc(r.label) + '</span></div>' + (cats.length ? rankRows(cats, cur, 8) : '<p class="muted" style="font-size:var(--text-sm)">No spending in this period.</p>') + '</article>' +
      '<article class="panel" data-reveal><div class="sechead"><h2>Budget performance</h2></div>' + (bt.has
        ? '<div class="chart__wrap" data-chart="donut" data-center="' + Math.min(bt.pct, 999) + '%" data-center-label="' + (over ? 'over' : 'used') + '" data-title="Budget used" data-values="' + perfValues.join(',') + '" data-colors="' + perfColors.join(',') + '"></div>' +
          '<div class="legend" style="margin-top:var(--s-5)"><div class="legend__row"><span class="legend__swatch" style="background:' + (over ? 'var(--err)' : 'var(--accent)') + '"></span><span class="legend__name">Spent</span><span class="legend__val">' + money(bt.spent, cur) + '</span></div>' +
          '<div class="legend__row"><span class="legend__swatch" style="background:var(--surface-3)"></span><span class="legend__name">' + (over ? 'Over by' : 'Remaining') + '</span><span class="legend__val">' + money(Math.abs(bt.remaining), cur) + '</span></div></div>'
        : '<p class="muted" style="font-size:var(--text-sm);margin-bottom:var(--s-4)">Set a budget to see how your spending compares with your plan.</p>' + addBtn('Add budget', 'budget')) + '</article></section>' +
      '<section class="panel panel--flush" data-reveal><div class="panel__head"><div><h2>Savings goal progress</h2><p class="sechead__meta">' + esc(S.currencies[cur].name) + ' goals only</p></div><a class="btn btn--quiet btn--sm" href="goals.html">View goals →</a></div>' +
      (goalsList.length ? '<div class="tablewrap"><table class="table"><thead><tr><th>Goal</th><th class="col-right">Saved</th><th class="col-right">Target</th><th class="col-right">Progress</th></tr></thead><tbody>' + goalsList.map(function (g) {
        var p = S.goalProgress(g); return '<tr><td>' + esc(g.name) + '</td><td class="col-right num">' + money(p.saved, cur) + '</td><td class="col-right num">' + money(g.targetMinor, cur) + '</td><td class="col-right"><span class="badge ' + (p.pct >= 50 ? 'badge--ok' : 'badge--info') + '">' + p.pct + '%</span></td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="empty"><p>No savings goals yet.</p></div>') + '</section>');
  }

  /* ------------------------------------------------------------------------
     Budgets (budgets.html)
     ------------------------------------------------------------------------ */
  function renderBudgets() {
    var cur = S.activeCurrency(), month = ui.budgetMonth, prevMonth = S.addMonths(month, -1);
    setHead('Budgets', 'Plan how you want to spend, then compare your plan with your progress.');
    var nav = '<div style="display:flex;align-items:center;gap:var(--s-1)"><button class="btn btn--icon" type="button" data-month="-1" aria-label="Previous month">‹</button><span class="num" style="min-width:9.5rem;text-align:center;font-size:var(--text-sm)" aria-live="polite">' + esc(S.monthLabel(month)) + '</span><button class="btn btn--icon" type="button" data-month="1" aria-label="Next month">›</button></div>';
    setActions(currencySelect() + nav + addBtn('Add budget', 'budget'));
    var data = S.budgetRows(cur, month), rows = data.rows;
    var series = S.monthlySeries(cur, S.monthOf(S.today()), 12);
    var chart = '<section class="panel" data-reveal><div class="sechead"><div><h2>Spending over time</h2><p class="sechead__meta">' + esc(S.currencies[cur].name) + ' spending, last 12 months</p></div></div>' + barChart(series, 'spent', cur, 'Monthly spending', 180) + '</section>';

    if (!rows.length) {
      var copyable = S.budgets(cur, prevMonth).length;
      paint(emptyPanel('₦', 'No budget for ' + S.monthLabel(month), 'Set a monthly budget for each category, then compare it with what you spend.',
        addBtn('Add budget', 'budget') + (copyable ? btn('Copy from ' + S.monthLabel(prevMonth), 'copy-budget') : '')) +
        (data.unbudgeted.length ? unbudgetedPanel(data.unbudgeted, cur) : '') + chart);
      return;
    }
    var planned = 0, spentIn = 0, onTrack = 0, attention = [];
    rows.forEach(function (x) { planned += x.budget.amountMinor; spentIn += x.spent; if (x.state === 'ok') onTrack++; else attention.push(x); });
    var unSpent = data.unbudgeted.reduce(function (t, x) { return t + x.spent; }, 0);

    paint('<section class="grid grid--2-1"><article class="panel" data-reveal><div class="sechead"><div><h2>' + (month === S.monthOf(S.today()) ? 'This month’s budget' : esc(S.monthLabel(month)) + ' budget') + '</h2><p class="sechead__meta">' + esc(S.monthLabel(month)) + ' · ' + esc(S.currencies[cur].name) + '</p></div></div>' +
      '<div class="northstar__value" style="margin-bottom:var(--s-5)"><span class="num" style="font-size:var(--text-2xl)">' + money(planned, cur) + '</span><span class="muted" style="font-size:var(--text-sm)">planned</span></div>' +
      '<div class="grid" style="gap:var(--s-4)">' + rows.map(function (x) {
        return '<div style="display:flex;align-items:center;gap:var(--s-3)"><div class="meter" style="flex:1;min-width:0"><div class="meter__head"><span>' + esc(x.budget.category) + '</span><span class="num muted">' + money(x.spent, cur) + ' / ' + money(x.budget.amountMinor, cur) + '</span></div>' +
          '<div class="meter__track" role="img" aria-label="' + x.pct + '% of the ' + esc(x.budget.category) + ' budget used"><div class="meter__fill' + meterFill(x.state) + '" style="width:' + Math.min(100, x.pct) + '%"></div></div></div>' +
          '<div style="display:flex;gap:var(--s-1)">' + btn('Edit', 'budget-edit', { id: x.budget.id, cls: 'btn--quiet btn--sm', label: 'Edit ' + x.budget.category + ' budget' }) + btn('Delete', 'budget-delete', { id: x.budget.id, cls: 'btn--quiet btn--sm', label: 'Delete ' + x.budget.category + ' budget' }) + '</div></div>';
      }).join('') + '</div></article>' +
      '<article class="panel" data-reveal><div class="sechead"><h2>Budget health</h2></div><div class="substats">' +
      subRow('Spent so far', money(spentIn, cur), '') + subRow('Still available', money(planned - spentIn, cur), '') + subRow('Categories on track', onTrack + ' of ' + rows.length, '') +
      '<div class="substats__row"><span class="substats__label">Needs attention</span><span class="substats__value">' + (attention.length ? attention.map(function (x) { return '<span class="badge ' + (x.state === 'over' ? 'badge--err' : 'badge--warn') + '">' + esc(x.budget.category) + '</span>'; }).join(' ') : '<span class="badge badge--ok">All good</span>') + '</span></div>' +
      (unSpent ? subRow('Not budgeted', money(unSpent, cur), '') : '') + '</div></article></section>' +
      (data.unbudgeted.length ? unbudgetedPanel(data.unbudgeted, cur) : '') + chart);
  }

  function unbudgetedPanel(list, cur) {
    return '<section class="panel" data-reveal><div class="sechead"><div><h2>Spending without a budget</h2><p class="sechead__meta">Categories you spent in this month that have no budget</p></div></div><div class="feed">' +
      list.slice(0, 6).map(function (x) {
        return '<div class="feed__item"><span class="feed__icon feed__icon--warn">' + ICON.alert + '</span><div class="feed__body"><p class="feed__text"><b>' + esc(x.category) + '</b> · ' + money(x.spent, cur) + ' spent</p></div>' +
          '<button class="btn btn--quiet btn--sm" type="button" data-act="budget-for" data-id="' + esc(x.category) + '" style="margin-left:auto">Set a budget</button></div>';
      }).join('') + '</div></section>';
  }

  /* ------------------------------------------------------------------------
     Settings
     ------------------------------------------------------------------------ */
  function renderSettings() {
    var set = S.settings(), session = U.readSession();
    var form = $('#profile-form');
    if (form) {
      var name = (session && session.name || '').split(' ');
      form.elements.first.value = set.profile.first || name[0] || '';
      form.elements.last.value = set.profile.last || name.slice(1).join(' ') || '';
      form.elements.email.value = session ? session.email : '';
      form.elements.email.readOnly = !session;
      form.elements.email.placeholder = session ? '' : 'Sign in to see your email';
      form.elements.style.value = set.profile.style;
      form.elements.note.value = set.profile.note;
      form.elements.compact.checked = set.compact;
    }
    var notify = $('#notify-form');
    if (notify) Object.keys(set.notify).forEach(function (k) { if (notify.elements[k]) notify.elements[k].checked = set.notify[k]; });

    var have = {}, accts = S.accounts();
    accts.forEach(function (a) { have[a.currency] = 1; });
    $('[data-currencies]').innerHTML = '<section class="panel panel--flush"><div class="panel__head"><div><h2>Currency accounts</h2><p class="sechead__meta">Each currency has its own balance, income, expenses, budgets, and goals.</p></div>' +
      (accts.length < S.currencyOrder.length ? '<button class="btn btn--primary btn--sm" type="button" data-act="add:account">Add currency</button>' : '') + '</div>' +
      '<div class="tablewrap"><table class="table"><thead><tr><th>Currency account</th><th>Current balance</th><th>Status</th><th class="col-right"><span class="sr-only">Actions</span></th></tr></thead><tbody>' +
      accts.map(function (a) {
        return '<tr><td><span class="person__name">' + esc(a.name) + '</span> <span class="muted">· ' + esc(a.currency) + ' (' + S.symbol(a.currency) + ')</span></td><td class="num">' + money(S.accountBalance(a.currency), a.currency) + '</td><td>' +
          (a.primary ? '<span class="badge badge--ok"><span class="dot"></span>Primary</span>' : '<span class="badge badge--info">Active</span>') + '</td><td class="col-right"><button class="btn btn--quiet btn--sm" type="button" data-act="account-manage" data-id="' + esc(a.id) + '" aria-label="Manage ' + esc(a.name) + '">Manage</button></td></tr>';
      }).join('') +
      S.currencyOrder.filter(function (c) { return !have[c]; }).map(function (c) {
        return '<tr><td><span class="person__name">' + esc(S.currencies[c].name) + ' (' + S.symbol(c) + ')</span></td><td class="muted">Separate ' + c + ' account</td><td><span class="badge">Available to add</span></td><td class="col-right"><button class="btn btn--quiet btn--sm" type="button" data-act="account-add" data-id="' + c + '" aria-label="Add ' + esc(S.currencies[c].name) + ' account">Add</button></td></tr>';
      }).join('') + '</tbody></table></div></section>';

    var catList = function (kind, label) {
      var custom = S.customCategories(kind);
      return '<div><div class="meter__head" style="margin-bottom:var(--s-3)"><span style="font-weight:600;font-size:var(--text-sm)">' + label + '</span><span class="muted" style="font-size:var(--text-xs)">' + S.categories(kind).length + ' categories</span></div><div style="display:flex;flex-wrap:wrap;gap:var(--s-2)">' +
        S.categories(kind).map(function (c) {
          var isCustom = custom.indexOf(c) > -1;
          return isCustom ? '<span class="badge badge--info" style="gap:var(--s-2)">' + esc(c) + '<button type="button" data-act="category-remove" data-kind="' + kind + '" data-id="' + esc(c) + '" aria-label="Remove category ' + esc(c) + '" style="display:inline-grid;place-items:center;background:none;border:0;color:inherit;cursor:pointer;padding:0;width:14px;height:14px">' + ICON.close + '</button></span>' : '<span class="badge">' + esc(c) + '</span>';
        }).join('') + '</div></div>';
    };
    $('[data-categories]').innerHTML = '<section class="panel"><div class="sechead"><div><h2>Categories</h2><p class="sechead__meta">Categories organise income, expenses, and budgets. Add your own, or remove the ones you added.</p></div><button class="btn btn--primary btn--sm" type="button" data-act="add:category">Add category</button></div><div class="grid" style="gap:var(--s-5)">' +
      catList('expense', 'Expense categories') + catList('income', 'Income categories') + '</div></section>';

    var counts = S.counts();
    var row = function (title, text, button) { return '<div class="substats__row"><div><p style="font-weight:600;font-size:var(--text-sm)">' + title + '</p><p class="hint" style="font-size:var(--text-xs);color:var(--fg-mute)">' + text + '</p></div>' + button + '</div>'; };
    $('[data-data-controls]').innerHTML = '<section class="panel danger-zone"><div class="sechead"><div><h2>Data controls</h2><p class="sechead__meta">' + (S.settingsSynced() ? 'Your entries, budgets, goals, profile and custom categories are saved to your account and follow you to any device.' : 'Your entries, budgets and goals are saved to your account and follow you to any device. Your profile details and custom categories are saved in this browser only.') + '</p></div></div><div class="grid" style="gap:0">' +
      row('Export transactions', 'An Excel spreadsheet of every income and expense entry · ' + plural(counts.transactions, 'entry', 'entries') + '.', '<button class="btn btn--ghost btn--sm" type="button" data-act="export-all">Export Excel</button>') +
      row('Back up everything', 'Download all accounts, entries, budgets and goals as one file.', '<button class="btn btn--ghost btn--sm" type="button" data-act="backup">Download backup</button>') +
      row('Restore from a backup', 'Replaces what is saved in your account with the contents of a SikaSmart backup file.', '<button class="btn btn--ghost btn--sm" type="button" data-act="restore">Choose file</button><input type="file" accept="application/json,.json" data-restore-input hidden aria-label="Choose a SikaSmart backup file" />') +
      row('Sample data', S.hasDemo() ? 'Sample entries are loaded and clearly separate from yours. Removing them keeps everything you added.' : 'Fill SikaSmart with sample entries so you can explore every screen. You can remove them any time.', S.hasDemo() ? '<button class="btn btn--ghost btn--sm" type="button" data-act="demo-clear">Remove sample data</button>' : '<button class="btn btn--ghost btn--sm" type="button" data-act="demo">Load sample data</button>') +
      row('Clear all my entries', 'Deletes every entry, budget and goal. Your currency accounts and settings stay.', '<button class="btn btn--danger btn--sm" type="button" data-act="clear-all">Clear data</button>') +
      row('Delete account', 'Permanently deletes your sign-in account and every entry, budget, goal and currency account. This cannot be undone.', '<button class="btn btn--danger btn--sm" type="button" data-act="delete-account">Delete</button>') +
      '</div></section>';
  }


  /* ------------------------------------------------------------------------
     Account: name, email, password and deletion (Supabase Auth)
     ------------------------------------------------------------------------ */
  function normEmail(v) { return String(v || '').trim().toLowerCase(); }
  function pageUrl(file) { return new URL(file, root.location.href).href; }
  function fieldMessage(form, text, ok) {
    var box = form.querySelector('[data-form-message]'); if (!box) return;
    box.hidden = !text; box.textContent = text || '';
    box.style.color = ok ? 'var(--ok)' : 'var(--err)';
  }
  function accountError(error, fallback) {
    var code = (error && error.code) || '', status = error && error.status;
    var text = String((error && error.message) || '').toLowerCase();
    if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit' || status === 429) return 'Too many attempts. Please wait a few minutes and try again.';
    if (code === 'weak_password') return 'Choose a stronger password. A longer one with letters and numbers is best.';
    if (code === 'same_password') return 'Choose a password you have not used before.';
    if (code === 'email_exists' || code === 'user_already_exists' || text.indexOf('already been registered') > -1 || text.indexOf('already registered') > -1) return 'That email is already used by another account.';
    if (code === 'email_address_invalid' || code === 'validation_failed') return 'Enter a valid email address.';
    if (code === 'reauthentication_needed' || code === 'session_not_found' || code === 'refresh_token_not_found') return 'For your security, please sign out, sign in again and retry.';
    if ((error && error.name === 'AuthRetryableFetchError') || status === 0 || text.indexOf('fetch') > -1) return 'We could not reach the server. Check your connection and try again.';
    return fallback;
  }
  /* Confirms the password with Supabase before a sensitive change. */
  function checkPassword(sb, email, password) {
    return sb.auth.signInWithPassword({ email: email, password: password }).then(function (res) {
      if (res.error) {
        var bad = res.error.code === 'invalid_credentials' || /invalid login/i.test(res.error.message || '');
        return { ok: false, message: bad ? 'Your current password is not correct.' : accountError(res.error, 'We could not check your password. Please try again.') };
      }
      return { ok: true };
    }, function (err) { return { ok: false, message: accountError(err, 'We could not check your password. Please try again.') }; });
  }

  function saveProfile(form) {
    var session = U.readSession(), sb = root.SikaSupabase;
    var first = form.elements.first.value.trim(), last = form.elements.last.value.trim();
    var newEmail = normEmail(form.elements.email.value);
    var emailChanged = !!(session && newEmail && newEmail !== normEmail(session.email));
    if (emailChanged && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) { U.toast('Enter a valid email address.'); return; }

    S.saveSettings({ profile: { first: first, last: last, style: form.elements.style.value, note: form.elements.note.value }, compact: form.elements.compact.checked });

    var fullName = (first + ' ' + last).replace(/\s+/g, ' ').trim();
    var nameChanged = !!(session && fullName && fullName !== session.name);
    if (!sb || !session || (!nameChanged && !emailChanged)) { U.toast('Profile saved'); return; }

    var attrs = {};
    if (nameChanged) attrs.data = { name: fullName };
    if (emailChanged) attrs.email = newEmail;
    var button = form.querySelector('button[type="submit"]'); if (button) button.disabled = true;
    sb.auth.updateUser(attrs, emailChanged ? { emailRedirectTo: pageUrl('settings.html') } : undefined).then(function (res) {
      if (button) button.disabled = false;
      if (res.error) {
        U.toast(accountError(res.error, 'We could not update your sign-in details.') + ' Your other changes were saved.');
        renderSettings();
        return;
      }
      if (nameChanged) {
        try { localStorage.setItem('sikasmart-session', JSON.stringify({ name: fullName, email: session.email })); } catch (e) {}
        $$('.userchip__name').forEach(function (n) { n.textContent = fullName; });
      }
      if (emailChanged) {
        U.toast('Profile saved. We sent a confirmation link to ' + newEmail + '. Your sign-in email changes once you open it.');
        renderSettings(); // keeps showing the current email until the new one is confirmed
      } else U.toast('Profile saved');
    }, function (err) {
      if (button) button.disabled = false;
      U.toast(accountError(err, 'We could not update your sign-in details.') + ' Your other changes were saved.');
    });
  }

  function changePassword(form) {
    var session = U.readSession(), sb = root.SikaSupabase;
    var current = form.elements.current.value, next = form.elements.next.value, again = form.elements.confirm.value;
    if (!sb || !session) return fieldMessage(form, 'Sign in again to change your password.', false);
    if (!current) return fieldMessage(form, 'Enter your current password.', false);
    if (next.length < 8) return fieldMessage(form, 'Choose a new password with at least 8 characters.', false);
    if (next !== again) return fieldMessage(form, 'The new passwords do not match.', false);
    if (next === current) return fieldMessage(form, 'Choose a password different from your current one.', false);
    var button = form.querySelector('button[type="submit"]'); button.disabled = true;
    fieldMessage(form, '', true);
    checkPassword(sb, session.email, current).then(function (check) {
      if (!check.ok) { button.disabled = false; fieldMessage(form, check.message, false); return; }
      return sb.auth.updateUser({ password: next }).then(function (res) {
        button.disabled = false;
        if (res.error) return fieldMessage(form, accountError(res.error, 'We could not update your password. Please try again.'), false);
        form.reset();
        fieldMessage(form, 'Password updated.', true);
        U.toast('Password updated');
      }, function (err) { button.disabled = false; fieldMessage(form, accountError(err, 'We could not update your password. Please try again.'), false); });
    });
  }

  function openDeleteAccount() {
    var session = U.readSession(), sb = root.SikaSupabase;
    if (!sb || !session) { U.toast('Sign in again to delete your account.'); return; }
    var modal = U.openModal({
      title: 'Delete your account?', small: true, focus: '#del-confirm',
      body: '<form class="grid" style="gap:var(--s-4)" novalidate>' +
        '<p style="font-size:var(--text-sm);color:var(--fg-soft);line-height:1.6">This permanently deletes your sign-in account and every entry, budget, goal and currency account. It cannot be undone. Download a backup first if you might need your data.</p>' +
        '<div class="field"><label for="del-confirm">Type DELETE to confirm</label><input class="input" id="del-confirm" name="confirmText" type="text" autocomplete="off" autocapitalize="characters" /></div>' +
        '<div class="field"><label for="del-password">Your password</label><input class="input" id="del-password" name="password" type="password" autocomplete="current-password" /></div>' +
        '<p data-form-message hidden role="alert" style="font-size:var(--text-sm);margin:0"></p>' +
        '<div style="display:flex;justify-content:flex-end;gap:var(--s-2)"><button class="btn btn--ghost" type="button" data-modal-close>Cancel</button><button class="btn btn--danger" type="submit">Delete my account</button></div></form>'
    });
    var form = $('form', modal), button = form.querySelector('button[type="submit"]');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (form.elements.confirmText.value.trim() !== 'DELETE') return fieldMessage(form, 'Type DELETE in capital letters to continue.', false);
      if (!form.elements.password.value) return fieldMessage(form, 'Enter your password to continue.', false);
      button.disabled = true; fieldMessage(form, '', true);
      checkPassword(sb, session.email, form.elements.password.value).then(function (check) {
        if (!check.ok) { button.disabled = false; return fieldMessage(form, check.message, false); }
        return sb.functions.invoke('delete-account').then(function (res) {
          var status = res.error && res.error.context && res.error.context.status;
          if (res.error || !res.data || res.data.ok !== true) {
            button.disabled = false;
            if (status === 404) return fieldMessage(form, 'Account deletion has not been set up on the server yet. Nothing was deleted.', false);
            return fieldMessage(form, 'We could not delete your account. Nothing was deleted. Please try again.', false);
          }
          /* Gone on the server. Remove everything kept in this browser too. */
          try {
            Object.keys(localStorage).filter(function (k) { return k.indexOf('sikasmart') === 0 && k !== 'sikasmart-theme'; }).forEach(function (k) { localStorage.removeItem(k); });
          } catch (err) {}
          if (root.SikaAvatar) root.SikaAvatar.clearCache();
          sb.auth.signOut({ scope: 'local' }).then(done, done);
          function done() { root.location.href = 'login.html?deleted=1'; }
        }, function () { button.disabled = false; fieldMessage(form, 'We could not reach the server. Nothing was deleted.', false); });
      });
    });
  }

  function wireSettings() {
    var form = $('#profile-form');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        saveProfile(form);
      });
      form.addEventListener('reset', function () { setTimeout(renderSettings, 0); });
    }
    var photo = root.SikaAvatar;
    function photoUi() {
      var has = !!(photo && photo.has()), rm = $('[data-avatar-remove]'), pick = $('[data-avatar-choose]');
      if (rm) rm.hidden = !has;
      if (pick) pick.textContent = has ? 'Replace photo' : 'Upload photo';
    }
    if (photo) { photo.onChange(photoUi); photoUi(); }
    document.addEventListener('change', function (e) {
      var input = e.target;
      if (!input.matches || !input.matches('[data-avatar-input]')) return;
      var file = input.files && input.files[0]; input.value = '';
      if (!file || !photo) return;
      var pick = $('[data-avatar-choose]'); if (pick) pick.disabled = true;
      U.toast('Uploading photo…');
      photo.set(file).then(function (res) { if (pick) pick.disabled = false; U.toast(res.ok ? 'Photo updated' : res.error); });
    });
    var pw = $('#password-form');
    if (pw) pw.addEventListener('submit', function (e) { e.preventDefault(); changePassword(pw); });
    var notify = $('#notify-form');
    if (notify) notify.addEventListener('submit', function (e) {
      e.preventDefault();
      var patch = {}; ['weekly', 'budget', 'alerts', 'goals', 'unusual'].forEach(function (k) { patch[k] = notify.elements[k].checked; });
      S.saveSettings({ notify: patch });
      U.toast('Notification preferences saved');
    });
    document.addEventListener('change', function (e) {
      var input = e.target;
      if (!input.matches || !input.matches('[data-restore-input]') || !input.files || !input.files[0]) return;
      var file = input.files[0], reader = new FileReader();
      reader.onload = function () {
        U.confirmBox({ title: 'Restore this backup?', message: 'Everything currently saved in your account will be replaced by the contents of ' + file.name + '.', confirm: 'Restore', danger: true }, function () {
          var res = S.importJson(String(reader.result));
          U.toast(res.ok ? 'Backup restored: ' + plural(res.counts.transactions, 'entry', 'entries') + ', ' + plural(res.counts.goals, 'goal', 'goals') : res.error);
        });
      };
      reader.readAsText(file); input.value = '';
    });
  }

  /* ------------------------------------------------------------------------
     Actions: one handler for every button that carries data-act
     ------------------------------------------------------------------------ */
  function onAct(e) {
    var el = e.target.closest('[data-act]'); if (!el) return;
    var parts = el.dataset.act.split(':'), act = parts[0], arg = parts[1], id = el.dataset.id, cur = S.activeCurrency();
    var route = U.currentRoute();

    if (act === 'add') U.openForm(arg, { currency: cur, month: ui.budgetMonth });
    else if (act === 'tx') openTxDrawer(id);
    else if (act === 'demo') { S.loadDemo(); U.toast('Sample data loaded. You can remove it in Settings → Data controls.'); }
    else if (act === 'demo-clear') { S.clearDemo(); U.toast('Sample data removed'); }
    else if (act === 'goal-open') openGoalDrawer(id);
    else if (act === 'goal-contribute') U.openForm('contribution', { goalId: id, currency: cur });
    else if (act === 'budget-edit') U.openForm('budget', { id: id });
    else if (act === 'budget-for') U.openForm('budget', { currency: cur, category: id, month: ui.budgetMonth });
    else if (act === 'budget-delete') {
      var b = S.budget(id); if (!b) return;
      U.confirmBox({ title: 'Delete the ' + b.category + ' budget?', message: 'The ' + b.category + ' budget for ' + S.monthLabel(b.month) + ' (' + money(b.amountMinor, b.currency) + ') will be removed. Your expenses are not affected.', confirm: 'Delete budget', danger: true }, function () { S.removeBudget(id); U.toast('Budget deleted'); });
    }
    else if (act === 'copy-budget') { var n = S.copyBudgets(cur, S.addMonths(ui.budgetMonth, -1), ui.budgetMonth); U.toast(n ? 'Copied ' + plural(n, 'budget', 'budgets') + ' from ' + S.monthLabel(S.addMonths(ui.budgetMonth, -1)) : 'Nothing to copy'); }
    else if (act === 'account-add') U.openForm('account', { currencyCode: id });
    else if (act === 'account-manage') U.openForm('account', { id: id });
    else if (act === 'category-remove') {
      var kind = el.dataset.kind, uses = S.categoryUse(kind, id);
      U.confirmBox({ title: 'Remove “' + id + '”?', message: uses ? plural(uses, 'entry uses', 'entries use') + ' this category. They keep its name, but it will no longer appear in the category lists.' : 'It will no longer appear in the category lists.', confirm: 'Remove', danger: true }, function () { S.removeCategory(kind, id); U.toast('Category removed'); });
    }
    else if (act === 'export') {
      if (route && route.key === 'dashboard.html') exportList(S.transactions({ currency: cur }), 'transactions');
      else if (route && route.key === 'income.html') exportList(S.transactions({ currency: cur, type: 'income' }), 'income');
      else exportList(filteredList('expense'), 'expenses');
    }
    else if (act === 'report') {
      if (!root.SikaReport) { U.toast('The report is not ready yet. Please try again.'); return; }
      var rr = S.range(ui.range);
      U.openForm('report', { currency: cur, from: rr.from, to: rr.to });
    }
    else if (act === 'export-all') exportList(S.transactions({}), 'all-transactions');
    else if (act === 'backup') { U.download('sikasmart-backup-' + S.today() + '.json', S.exportJson(), 'application/json'); U.toast('Backup downloaded'); }
    else if (act === 'restore') { var f = $('[data-restore-input]'); if (f) f.click(); }
    else if (act === 'clear-all') U.confirmBox({ title: 'Clear all your entries?', message: 'Every income, expense, budget, goal and contribution will be deleted from your account. Your currency accounts and settings stay. Download a backup first if you might need them.', confirm: 'Clear everything', danger: true }, function () { S.clearAll(); U.toast('All entries cleared'); });
    else if (act === 'delete-account') openDeleteAccount();
    else if (act === 'avatar-choose') { var pick = $('[data-avatar-input]'); if (pick) pick.click(); }
    else if (act === 'avatar-remove') U.confirmBox({ title: 'Remove your photo?', message: 'Your profile picture will go back to the default one.', confirm: 'Remove photo', danger: true }, function () {
      if (root.SikaAvatar) root.SikaAvatar.remove().then(function (res) { U.toast(res.ok ? 'Photo removed' : res.error); });
    });
  }

  /* ------------------------------------------------------------------------
     Routing and wiring
     ------------------------------------------------------------------------ */
  function render() {
    var route = U.currentRoute(); if (!route) return;
    if (route.key === 'settings.html') { renderSettings(); return; }
    if (!view) return;
    /* Re-rendering replaces the header controls; give focus back to the one in use. */
    var active = document.activeElement, keep = '';
    if (active && actions && actions.contains(active)) keep = active.hasAttribute('data-currency') ? 'currency' : active.hasAttribute('data-range') ? 'range' : '';
    if (route.key === 'dashboard.html') renderDashboard();
    else if (route.key === 'goals') renderGoals();
    else if (route.key === 'income.html') renderIncome();
    else if (route.key === 'reports') renderReports();
    else if (route.key === 'expenses.html') renderExpenses();
    else if (route.key === 'budgets.html') renderBudgets();
    if (keep) { var again = $('[data-' + keep + ']', actions); if (again) again.focus(); }
  }

  function init() {
    view = $('[data-view]'); actions = $('[data-actions]');
    var route = U.currentRoute();
    if (route && route.key === 'settings.html') { wireSettings(); }
    if (view && actions) {
      actions.addEventListener('change', function (e) {
        if (e.target.matches('[data-currency]')) { S.setActiveCurrency(e.target.value); render(); }
        else if (e.target.matches('[data-range]')) { ui.range = e.target.value; setPref('sikasmart:range', ui.range); render(); }
      });
      actions.addEventListener('click', function (e) {
        var m = e.target.closest('[data-month]');
        if (m) { ui.budgetMonth = S.addMonths(ui.budgetMonth, +m.dataset.month); render(); var again = $('[data-month="' + m.dataset.month + '"]', actions); if (again) again.focus(); }
      });
    }
    document.addEventListener('click', function (e) {
      var tab = e.target.closest('[data-tab]');
      if (tab && view && view.contains(tab)) { ui.incomeTab = tab.dataset.tab; render(); var again = $('#t-' + ui.incomeTab, view); if (again && e.detail === 0) again.focus(); return; }
      var cc = e.target.closest('[data-cat-chip]');
      if (cc && view && view.contains(cc)) { ui.incomeCat = cc.dataset.catChip; render(); return; }
      var tr = e.target.closest('[data-trend]');
      if (tr && view && view.contains(tr)) {
        ui.trend = tr.dataset.trend;
        $$('[data-trend]', view).forEach(function (c) { c.setAttribute('aria-pressed', String(c === tr)); });
        var h = $('#rev-title', view); if (h) h.textContent = 'Money ' + (ui.trend === 'available' ? 'available' : ui.trend === 'income' ? 'received' : 'spent');
        var slot = $('[data-trend-slot]', view), cur = S.activeCurrency();
        slot.innerHTML = trendChart(S.monthlySeries(cur, S.monthOf(S.today()), 12), cur);
        if (root.SikaSmartCharts) root.SikaSmartCharts.render(slot);
        return;
      }
      onAct(e);
    });
    /* Arrow keys move between the Income tabs. */
    document.addEventListener('keydown', function (e) {
      var t = e.target.closest && e.target.closest('[role="tab"][data-tab]');
      if (!t || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
      var tabs = $$('[role="tab"][data-tab]', view), i = tabs.indexOf(t);
      var next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      ui.incomeTab = next.dataset.tab; render(); var again = $('#t-' + ui.incomeTab, view); if (again) again.focus();
    });

    render();
    S.onChange(render);
    root.addEventListener('hashchange', render);

    var want = new URLSearchParams(location.search).get('new');
    if (want && /^(income|expense|budget|goal|transaction|contribution)$/.test(want)) {
      try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}
      setTimeout(function () { U.openForm(want, { currency: S.activeCurrency(), month: ui.budgetMonth }); }, 60);
    }
  }

  /* Draw the screens once the saved data has arrived from the database. */
  document.addEventListener('DOMContentLoaded', function () { S.ready.then(function (ok) { if (ok) init(); }); });
})(window);
