/* ==========================================================================
   SIKASMART — report.js
   Builds the designed financial report (replaces the Excel export on the
   Reports page). The report is one self-contained page with inline SVG
   charts: no library, no network requests. It opens in a new tab where the
   person can print it or save it as a PDF, or download it as a file.

   SikaReport.open({ currency, rangeKey }) or ({ currency, from, to }) -> 'opened' or 'downloaded'
   ========================================================================== */

(function (root) {
  'use strict';

  var S = root.SikaStore, U = root.SikaUI;
  var esc = U.esc;

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var INK = '#0D1520', SOFT = '#45566C', MUTE = '#55667D', LINE = '#E3EAF2';
  var C_IN = '#0E9F6E', C_OUT = '#F0603A', C_SAVE = '#7C5CFC', C_BAL = '#0F8FD6';
  /* The SikaSmart mark: three rising bars, the same as in the app. */
  var LOGO = '<svg viewBox="0 0 18 20" aria-hidden="true"><rect x="0" y="12" width="4" height="8" rx="1.5" fill="#1FB6FF" fill-opacity=".45"/><rect x="7" y="6" width="4" height="14" rx="1.5" fill="#1FB6FF" fill-opacity=".72"/><rect x="14" y="0" width="4" height="20" rx="1.5" fill="#1FB6FF"/></svg>';
  var PALETTE = ['#0F8FD6', '#0E9F6E', '#F0A020', '#F0603A', '#7C5CFC', '#E0488B', '#14B8A6', '#8896A9'];

  function dmy(date) {
    var p = String(date).split('-');
    return (+p[2]) + ' ' + MONTHS[+p[1] - 1] + ' ' + p[0];
  }
  function dm(date) { var p = String(date).split('-'); return (+p[2]) + ' ' + MONTHS[+p[1] - 1]; }
  function major(minor) { return (minor || 0) / 100; }
  function axisNum(v) {
    var a = Math.abs(v), out;
    if (a >= 1000000) out = (a / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    else if (a >= 1000) out = (a / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    else out = String(Math.round(a));
    return (v < 0 ? '−' : '') + out;
  }
  function niceMax(v) {
    if (v <= 0) return 1;
    var pow = Math.pow(10, Math.floor(Math.log(v) / Math.LN10)), n = v / pow;
    var step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 4 ? 4 : n <= 8 ? 8 : 10;
    return step * pow;
  }
  function clipText(text, n) { text = String(text || ''); return text.length > n ? text.slice(0, n - 1) + '…' : text; }

  /* ---------------------------------------------------------------- charts */

  /* One long bar showing where the money from this period went. */
  function flowBar(parts, total, cur) {
    if (total <= 0) return '';
    var x = 0, w = 720, segs = '', legend = '';
    parts.forEach(function (p) {
      if (p.value <= 0) return;
      var width = Math.max(2, p.value / total * w);
      segs += '<rect x="' + x.toFixed(1) + '" y="0" width="' + width.toFixed(1) + '" height="26" fill="' + p.color + '"/>';
      var pct = Math.round(p.value / total * 100);
      if (width > 46) segs += '<text x="' + (x + width / 2).toFixed(1) + '" y="17" text-anchor="middle" fill="#fff" font-size="11" font-weight="700">' + pct + '%</text>';
      x += width;
    });
    parts.forEach(function (p) {
      legend += '<span class="key"><i style="background:' + p.color + '"></i>' + esc(p.label) + ' <b>' + esc(S.money(p.value, cur)) + '</b></span>';
    });
    return '<svg viewBox="0 0 720 26" class="flow" role="img" aria-label="Where your income went"><defs><clipPath id="flowclip"><rect width="720" height="26" rx="13"/></clipPath></defs><g clip-path="url(#flowclip)">' + segs + '</g></svg><div class="keys">' + legend + '</div>';
  }

  /* Grouped bars: money in and money out for each month. */
  function monthBars(series, cur) {
    var W = 720, H = 250, L = 52, R = 10, T = 14, B = 30, pw = W - L - R, ph = H - T - B;
    var max = niceMax(Math.max.apply(null, series.map(function (r) { return Math.max(major(r.income), major(r.spent)); }).concat([1])));
    var y = function (v) { return T + ph - v / max * ph; };
    var out = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart" role="img" aria-label="Income and spending by month">';
    for (var i = 0; i <= 4; i++) {
      var gv = max / 4 * i, gy = y(gv);
      out += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy + '" y2="' + gy + '" stroke="' + LINE + '"/><text x="' + (L - 8) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="10" fill="' + MUTE + '">' + esc(S.symbol(cur) + axisNum(gv)) + '</text>';
    }
    var slot = pw / series.length, bw = Math.min(18, slot * 0.34);
    series.forEach(function (r, k) {
      var cx = L + slot * k + slot / 2, hi = major(r.income), ho = major(r.spent);
      out += '<rect x="' + (cx - bw - 1.5) + '" y="' + y(hi) + '" width="' + bw + '" height="' + Math.max(0, T + ph - y(hi)) + '" rx="3" fill="' + C_IN + '"/>';
      out += '<rect x="' + (cx + 1.5) + '" y="' + y(ho) + '" width="' + bw + '" height="' + Math.max(0, T + ph - y(ho)) + '" rx="3" fill="' + C_OUT + '"/>';
      out += '<text x="' + cx + '" y="' + (H - 10) + '" text-anchor="middle" font-size="10.5" fill="' + SOFT + '">' + esc(r.label) + '</text>';
    });
    return out + '</svg><div class="keys"><span class="key"><i style="background:' + C_IN + '"></i>Money in</span><span class="key"><i style="background:' + C_OUT + '"></i>Money out</span></div>';
  }

  /* Running totals through the period: how money enters and leaves day by day. */
  function runningChart(days, cur) {
    if (days.length < 2) return '';
    var W = 720, H = 230, L = 52, R = 12, T = 14, B = 28, pw = W - L - R, ph = H - T - B;
    var max = niceMax(Math.max.apply(null, days.map(function (d) { return Math.max(d.inCum, d.outCum); }).concat([1])));
    var x = function (i) { return L + i / (days.length - 1) * pw; };
    var y = function (v) { return T + ph - v / max * ph; };
    var out = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart" role="img" aria-label="Running total of money in and money out">';
    for (var i = 0; i <= 4; i++) {
      var gv = max / 4 * i, gy = y(gv);
      out += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy + '" y2="' + gy + '" stroke="' + LINE + '"/><text x="' + (L - 8) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="10" fill="' + MUTE + '">' + esc(S.symbol(cur) + axisNum(gv)) + '</text>';
    }
    function path(key) { return days.map(function (d, k) { return (k ? 'L' : 'M') + x(k).toFixed(1) + ',' + y(d[key]).toFixed(1); }).join(' '); }
    out += '<defs><linearGradient id="gin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + C_IN + '" stop-opacity=".22"/><stop offset="1" stop-color="' + C_IN + '" stop-opacity="0"/></linearGradient>' +
      '<linearGradient id="gout" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + C_OUT + '" stop-opacity=".22"/><stop offset="1" stop-color="' + C_OUT + '" stop-opacity="0"/></linearGradient></defs>';
    out += '<path d="' + path('inCum') + ' L' + x(days.length - 1) + ',' + y(0) + ' L' + x(0) + ',' + y(0) + ' Z" fill="url(#gin)"/>';
    out += '<path d="' + path('outCum') + ' L' + x(days.length - 1) + ',' + y(0) + ' L' + x(0) + ',' + y(0) + ' Z" fill="url(#gout)"/>';
    out += '<path d="' + path('inCum') + '" fill="none" stroke="' + C_IN + '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>';
    out += '<path d="' + path('outCum') + '" fill="none" stroke="' + C_OUT + '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>';
    var ticks = Math.min(6, days.length);
    for (var t = 0; t < ticks; t++) {
      var idx = Math.round(t / (ticks - 1) * (days.length - 1));
      out += '<text x="' + x(idx) + '" y="' + (H - 8) + '" text-anchor="' + (t === 0 ? 'start' : t === ticks - 1 ? 'end' : 'middle') + '" font-size="10.5" fill="' + SOFT + '">' + esc(dm(days[idx].date)) + '</text>';
    }
    var last = days[days.length - 1];
    out += '<circle cx="' + x(days.length - 1) + '" cy="' + y(last.inCum) + '" r="4" fill="' + C_IN + '"/><circle cx="' + x(days.length - 1) + '" cy="' + y(last.outCum) + '" r="4" fill="' + C_OUT + '"/>';
    return out + '</svg><div class="keys"><span class="key"><i style="background:' + C_IN + '"></i>Money in so far</span><span class="key"><i style="background:' + C_OUT + '"></i>Money out so far</span></div>';
  }

  /* Donut with a total in the middle and a legend beside it. */
  function donut(items, cur, centreLabel) {
    var total = items.reduce(function (t, i) { return t + i.total; }, 0);
    if (!total) return '<p class="none">Nothing recorded in this period.</p>';
    var shown = items.slice(0, 6), rest = items.slice(6);
    if (rest.length) shown.push({ category: 'Everything else', total: rest.reduce(function (t, i) { return t + i.total; }, 0) });
    var R = 70, r = 46, cx = 90, cy = 90, a0 = -Math.PI / 2, svg = '';
    if (shown.length === 1) {
      svg += '<circle cx="' + cx + '" cy="' + cy + '" r="' + ((R + r) / 2) + '" fill="none" stroke="' + PALETTE[0] + '" stroke-width="' + (R - r) + '"/>';
    } else {
      shown.forEach(function (it, k) {
        var a1 = a0 + it.total / total * Math.PI * 2, large = a1 - a0 > Math.PI ? 1 : 0;
        var p = function (rad, a) { return (cx + rad * Math.cos(a)).toFixed(2) + ',' + (cy + rad * Math.sin(a)).toFixed(2); };
        svg += '<path d="M' + p(R, a0) + ' A' + R + ',' + R + ' 0 ' + large + ' 1 ' + p(R, a1) + ' L' + p(r, a1) + ' A' + r + ',' + r + ' 0 ' + large + ' 0 ' + p(r, a0) + ' Z" fill="' + PALETTE[k % PALETTE.length] + '" stroke="#fff" stroke-width="2"/>';
        a0 = a1;
      });
    }
    svg += '<text x="' + cx + '" y="' + (cy - 1) + '" text-anchor="middle" font-size="15" font-weight="800" fill="' + INK + '">' + esc(S.moneyShort(total, cur)) + '</text><text x="' + cx + '" y="' + (cy + 15) + '" text-anchor="middle" font-size="10" fill="' + MUTE + '">' + esc(centreLabel) + '</text>';
    var rows = shown.map(function (it, k) {
      return '<tr><td><i style="background:' + PALETTE[k % PALETTE.length] + '"></i>' + esc(it.category) + '</td><td class="r">' + esc(S.money(it.total, cur)) + '</td><td class="r pct">' + S.percent(it.total, total) + '%</td></tr>';
    }).join('');
    return '<div class="donut"><svg viewBox="0 0 180 180" role="img" aria-label="' + esc(centreLabel) + ' by category">' + svg + '</svg><table class="legend">' + rows + '</table></div>';
  }

  /* Progress bar row. */
  function meter(label, right, pct, color) {
    return '<div class="meter"><div class="meter__top"><span>' + esc(label) + '</span><span class="num">' + right + '</span></div><div class="track"><div class="fill" style="width:' + Math.max(0, Math.min(100, pct)) + '%;background:' + color + '"></div></div></div>';
  }

  /* A range the person picked by hand: from one date to another (up to 366 days). */
  function dayCount(from, to) {
    var a = from.split('-'), b = to.split('-');
    return Math.round((Date.UTC(+b[0], +b[1] - 1, +b[2]) - Date.UTC(+a[0], +a[1] - 1, +a[2])) / 86400000) + 1;
  }
  function customRange(from, to) {
    var n = dayCount(from, to), prevTo = S.addDays(from, -1);
    var months = [], m = S.monthOf(from), lastMonth = S.monthOf(to), guard = 0;
    while (m <= lastMonth && guard++ < 14) { months.push(m); m = S.addMonths(m, 1); }
    return { key: from + '-to-' + to, custom: true, from: from, to: to, prevFrom: S.addDays(prevTo, -(n - 1)), prevTo: prevTo, months: months, label: 'Selected dates', period: 'the selected dates' };
  }

  /* ----------------------------------------------------------------- build */

  function build(opts) {
    var cur = opts.currency, r = opts.from && opts.to ? customRange(opts.from, opts.to) : S.range(opts.rangeKey), money = function (m, o) { return S.money(m, cur, o); };
    var account = S.account(cur), settings = S.settings(), session = U.readSession();
    var today = S.today(), end = r.to > today ? today : r.to;
    var sum = S.summary(cur, r.from, r.to), prev = S.summary(cur, r.prevFrom, r.prevTo);
    var net = sum.income - sum.spent, balance = S.accountBalance(cur);
    var series = S.monthlySeries(cur, S.monthOf(r.custom ? end : today), 12);
    var spendCats = S.byCategory(cur, 'expense', r.from, r.to), incCats = S.byCategory(cur, 'income', r.from, r.to);
    var list = S.transactions({ currency: cur, from: r.from, to: r.to });
    var goals = S.goals(cur);

    var first = (settings.profile && settings.profile.first) || '', last = (settings.profile && settings.profile.last) || '';
    var owner = (first + ' ' + last).trim() || (session && session.name) || 'SikaSmart user';
    var email = (session && session.email) || '';

    /* Day-by-day running totals. */
    var byDay = {};
    list.forEach(function (t) { var d = byDay[t.date] = byDay[t.date] || { i: 0, o: 0 }; if (t.type === 'income') d.i += t.amountMinor; else d.o += t.amountMinor; });
    var days = [], inCum = 0, outCum = 0, cursor = r.from, guard = 0;
    while (cursor <= end && guard++ < 400) {
      var d = byDay[cursor];
      if (d) { inCum += d.i; outCum += d.o; }
      days.push({ date: cursor, inCum: major(inCum), outCum: major(outCum) });
      cursor = S.addDays(cursor, 1);
    }

    /* Budget rows (one per budget across the months in the range). */
    var budgetRows = [];
    var seen = {};
    r.months.forEach(function (m) {
      S.budgetRows(cur, m).rows.forEach(function (x) {
        var k = seen[x.budget.category] = seen[x.budget.category] || { category: x.budget.category, planned: 0, spent: 0 };
        k.planned += x.budget.amountMinor; k.spent += x.spent;
      });
    });
    Object.keys(seen).forEach(function (k) { budgetRows.push(seen[k]); });
    budgetRows.sort(function (a, b) { return b.planned - a.planned; });

    var bPlanned = 0, bSpent = 0;
    budgetRows.forEach(function (b) { bPlanned += b.planned; bSpent += b.spent; });
    var hasBudget = bPlanned > 0;

    /* Plain-language highlights. */
    var notes = [];
    var rate = sum.income > 0 ? Math.round(net / sum.income * 100) : null;
    if (sum.income > 0) notes.push('You received <b>' + esc(money(sum.income)) + '</b> and spent <b>' + esc(money(sum.spent)) + '</b>, which is <b>' + S.percent(sum.spent, sum.income) + '%</b> of your income.');
    else if (sum.spent > 0) notes.push('You spent <b>' + esc(money(sum.spent)) + '</b> and recorded no income in this period.');
    if (rate !== null) notes.push(net >= 0 ? 'You kept <b>' + esc(money(net)) + '</b> (<b>' + rate + '%</b> of income) after spending, before anything you put into goals.' : 'You spent <b>' + esc(money(-net)) + '</b> more than you received in this period.');
    if (spendCats.length) notes.push('Your biggest spending area was <b>' + esc(spendCats[0].category) + '</b> at <b>' + esc(money(spendCats[0].total)) + '</b> (' + S.percent(spendCats[0].total, sum.spent) + '% of spending).');
    if (sum.largestExpense) notes.push('Your single largest expense was <b>' + esc(sum.largestExpense.name) + '</b> for <b>' + esc(money(sum.largestExpense.amountMinor)) + '</b> on ' + esc(dmy(sum.largestExpense.date)) + '.');
    if (prev.spent > 0) { var dp = Math.round((sum.spent - prev.spent) / prev.spent * 100); notes.push('Spending is ' + (dp === 0 ? 'the same as' : '<b>' + Math.abs(dp) + '% ' + (dp > 0 ? 'higher' : 'lower') + '</b> than') + ' the previous period (' + esc(money(prev.spent)) + ').'); }
    if (hasBudget) notes.push(bSpent > bPlanned ? 'In the categories you budgeted for, you are <b>' + esc(money(bSpent - bPlanned)) + '</b> over your plan of ' + esc(money(bPlanned)) + '.' : 'In the categories you budgeted for, you used <b>' + S.percent(bSpent, bPlanned) + '%</b> of your ' + esc(money(bPlanned)) + ' plan, with <b>' + esc(money(bPlanned - bSpent)) + '</b> left.');

    /* Pieces of the page. */
    var kpi = function (cls, label, value, sub) { return '<div class="kpi ' + cls + '"><span class="kpi__label">' + label + '</span><span class="kpi__value">' + esc(value) + '</span><span class="kpi__sub">' + sub + '</span></div>'; };
    var deltaTxt = function (now, before) { if (!before) return 'No earlier period to compare'; var p = Math.round((now - before) / Math.abs(before) * 100); return (p > 0 ? '▲ ' : p < 0 ? '▼ ' : '') + Math.abs(p) + '% vs previous period'; };

    var spentSavedRemain = [
      { label: 'Spent', value: sum.spent, color: C_OUT },
      { label: 'Saved to goals', value: sum.saved, color: C_SAVE },
      { label: 'Remaining', value: Math.max(0, sum.income - sum.spent - sum.saved), color: C_IN }
    ];
    var flowTotal = Math.max(sum.income, sum.spent + sum.saved);

    var rowsHtml = list.slice(0, 400).map(function (t) {
      var inc = t.type === 'income';
      return '<tr><td class="nowrap">' + esc(dmy(t.date)) + '</td><td>' + esc(clipText(t.name, 40)) + '</td><td><span class="chip">' + esc(t.category) + '</span></td><td class="' + (inc ? 'in' : 'out') + '">' + (inc ? 'Money in' : 'Money out') + '</td><td class="r num ' + (inc ? 'in' : 'out') + '">' + (inc ? '+' : '−') + esc(money(t.amountMinor)) + '</td></tr>';
    }).join('');

    var title = 'SikaSmart report — ' + r.label + ' — ' + owner;
    var generated = dmy(today);

    var css = [
      '*{box-sizing:border-box}html{-webkit-print-color-adjust:exact;print-color-adjust:exact}',
      'body{margin:0;background:#EEF3F9;color:' + INK + ';font-family:"Schibsted Grotesk",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:14px;line-height:1.5}',
      'h1,h2,h3,.brand,.kpi__value{font-family:"Host Grotesk","Schibsted Grotesk",ui-sans-serif,system-ui,sans-serif}',
      '.toolbar{position:sticky;top:0;z-index:5;display:flex;gap:10px;justify-content:flex-end;align-items:center;padding:10px 20px;background:rgba(13,21,32,.92);color:#fff;font-size:13px}',
      '.toolbar span{margin-right:auto;opacity:.8}.toolbar button{font:inherit;font-weight:600;border:0;border-radius:8px;padding:8px 14px;cursor:pointer;background:#1FB6FF;color:#04121E}.toolbar button.alt{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.35)}',
      '.toolbar button:focus-visible{outline:2px solid #fff;outline-offset:2px}',
      '.page{max-width:860px;margin:24px auto;background:#fff;border-radius:18px;box-shadow:0 12px 40px rgba(13,21,32,.12);overflow:hidden}',
      '.hero{padding:34px 40px 30px;color:#fff;background:linear-gradient(135deg,#071A2E 0%,#0A4A7A 55%,#0F8FD6 100%);position:relative}',
      '.hero:after{content:"";position:absolute;right:-60px;top:-60px;width:260px;height:260px;border-radius:50%;background:rgba(255,255,255,.07)}',
      '.brand{display:flex;align-items:center;gap:10px;font-weight:800;font-size:18px;letter-spacing:.2px}.brand svg{width:22px;height:24px;flex:none}',
      '.hero h1{margin:26px 0 4px;font-size:34px;line-height:1.1;letter-spacing:-.5px}.hero p{margin:0;opacity:.85}',
      '.owner{display:grid;grid-template-columns:repeat(4,1fr);gap:0;border-bottom:1px solid ' + LINE + '}.owner div{padding:16px 22px;border-right:1px solid ' + LINE + '}.owner div:last-child{border-right:0}',
      '.owner small{display:block;color:' + MUTE + ';font-size:11px;text-transform:uppercase;letter-spacing:.7px;font-weight:600}.owner b{display:block;margin-top:2px;font-size:14px;overflow-wrap:anywhere}',
      '.body{padding:30px 40px 12px}',
      '.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:26px}',
      '.kpi{border-radius:14px;padding:16px;border:1px solid ' + LINE + ';border-top:4px solid ' + C_BAL + ';display:flex;flex-direction:column;gap:2px}',
      '.kpi.in{border-top-color:' + C_IN + '}.kpi.out{border-top-color:' + C_OUT + '}.kpi.save{border-top-color:' + C_SAVE + '}',
      '.kpi__label{font-size:11px;text-transform:uppercase;letter-spacing:.7px;color:' + MUTE + ';font-weight:700}.kpi__value{font-size:21px;font-weight:800;letter-spacing:-.3px;overflow-wrap:anywhere}.kpi__sub{font-size:11.5px;color:' + MUTE + '}',
      'section{margin:0 0 28px;break-inside:avoid;page-break-inside:avoid}',
      'h2{font-size:17px;margin:0 0 2px;letter-spacing:-.2px}.sub{margin:0 0 14px;color:' + MUTE + ';font-size:12.5px}',
      '.card{border:1px solid ' + LINE + ';border-radius:14px;padding:18px}',
      '.cols{display:grid;grid-template-columns:1fr 1fr;gap:18px}',
      '.chart,.flow{width:100%;height:auto;display:block}.flow{margin:6px 0 10px}',
      '.keys{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:12px;color:' + SOFT + ';margin-top:8px}.key i,.legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px}',
      '.donut{display:flex;flex-direction:column;align-items:center;gap:12px}.donut svg{width:160px;flex:none}.legend{border-collapse:collapse;width:100%;font-size:12.5px}.legend td{padding:6px 0;border-bottom:1px solid #F0F4F9;vertical-align:middle}.legend td:first-child{padding-right:8px}.legend i{vertical-align:middle;margin-top:-2px}.legend .r{text-align:right;white-space:nowrap}.legend .pct{color:' + MUTE + ';width:44px;padding-left:8px}',
      '.insights{margin:0;padding:0;list-style:none;display:grid;gap:8px}.insights li{padding:11px 14px 11px 16px;border-radius:10px;background:#F4F8FC;border-left:4px solid ' + C_BAL + ';font-size:13.5px}',
      '.meter{margin:0 0 13px}.meter__top{display:flex;justify-content:space-between;gap:10px;font-size:12.5px;margin-bottom:5px}.track{height:9px;background:#EAF0F6;border-radius:99px;overflow:hidden}.fill{height:100%;border-radius:99px}',
      'table.tx{width:100%;border-collapse:collapse;font-size:12.5px}.tx th{text-align:left;font-size:10.5px;text-transform:uppercase;letter-spacing:.6px;color:' + MUTE + ';padding:9px 8px;border-bottom:2px solid ' + LINE + ';background:#F8FAFD}.tx td{padding:8px;border-bottom:1px solid #EEF2F7}.tx tr{break-inside:avoid}.tx thead{display:table-header-group}',
      '.r{text-align:right}.nowrap{white-space:nowrap}.num{font-variant-numeric:tabular-nums}.in{color:#0A7C56}.out{color:#C2410C}',
      '.chip{display:inline-block;padding:2px 9px;border-radius:99px;background:#EEF3F9;font-size:11.5px;color:' + SOFT + '}',
      '.none,.empty{color:' + MUTE + ';font-size:13px;margin:6px 0}.foot{padding:18px 40px 26px;border-top:1px solid ' + LINE + ';color:' + MUTE + ';font-size:11.5px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}',
      '@media (max-width:720px){.hero,.body{padding-left:20px;padding-right:20px}.owner,.kpis{grid-template-columns:1fr 1fr}.cols{grid-template-columns:1fr}.owner div{border-bottom:1px solid ' + LINE + '}.foot{padding:16px 20px}}',
      '@media print{@page{size:A4;margin:10mm}body{background:#fff}.toolbar{display:none}.page{margin:0;max-width:none;box-shadow:none;border-radius:0}.body{padding:22px 6px 0}.hero{padding:26px 28px}.owner div{padding:12px 14px}section{margin-bottom:20px}}'
    ].join('\n');

    var html = '<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>' + esc(title) + '</title>' +
      '<link href="https://fonts.googleapis.com/css2?family=Host+Grotesk:wght@600;700;800&family=Schibsted+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet"/>' +
      '<style>' + css + '</style></head><body>' +
      '<div class="toolbar"><span>Your SikaSmart report</span><button type="button" id="sk-pdf">Print / Save as PDF</button><button type="button" class="alt" id="sk-save">Download file</button></div>' +
      '<main class="page">' +
      '<header class="hero"><div class="brand">' + LOGO + 'SikaSmart</div><h1>Financial report</h1><p>' + esc(r.label) + ' · ' + esc(dmy(r.from)) + ' to ' + esc(dmy(end)) + '</p></header>' +
      '<div class="owner"><div><small>Account owner</small><b>' + esc(owner) + '</b></div><div><small>Email</small><b>' + esc(email || '—') + '</b></div><div><small>Account</small><b>' + esc(account ? account.name : S.currencies[cur].name) + ' (' + esc(cur) + ')</b></div><div><small>Prepared on</small><b>' + esc(generated) + '</b></div></div>' +
      '<div class="body">' +
      '<section class="kpis" aria-label="Summary">' +
        kpi('in', 'Money in', money(sum.income), esc(deltaTxt(sum.income, prev.income))) +
        kpi('out', 'Money out', money(sum.spent), esc(deltaTxt(sum.spent, prev.spent))) +
        kpi('save', 'Saved to goals', money(sum.saved), sum.incomeCount + ' income · ' + sum.expenseCount + ' expense entries') +
        kpi('', 'Left over', money(net - sum.saved), 'Account balance now: ' + esc(money(balance))) +
      '</section>' +
      '<section><h2>Where your money went</h2><p class="sub">Every ' + esc(S.symbol(cur)) + ' of income this period, split into spending, savings and what remains.</p><div class="card">' +
        (flowTotal > 0 ? flowBar(spentSavedRemain, flowTotal, cur) : '<p class="none">No money moved in this period.</p>') + '</div></section>' +
      (notes.length ? '<section><h2>Highlights</h2><p class="sub">The story of this period in plain words.</p><ul class="insights">' + notes.map(function (n) { return '<li>' + n + '</li>'; }).join('') + '</ul></section>' : '') +
      '<section><h2>Money in and money out</h2><p class="sub">Running totals through ' + esc(r.label.toLowerCase()) + '.</p><div class="card">' + (runningChart(days, cur) || '<p class="none">Not enough days to draw a trend.</p>') + '</div></section>' +
      '<section><h2>Month by month</h2><p class="sub">' + (r.custom ? 'Income and spending for the 12 months up to ' + esc(S.monthLabel(S.monthOf(end))) + '.' : 'Income and spending for the last 12 months.') + '</p><div class="card">' + monthBars(series, cur) + '</div></section>' +
      '<section class="cols"><div class="card"><h2>Where it went</h2><p class="sub">Spending by category</p>' + donut(spendCats, cur, 'spent') + '</div>' +
      '<div class="card"><h2>Where it came from</h2><p class="sub">Income by category</p>' + donut(incCats, cur, 'received') + '</div></section>' +
      '<section><h2>Budget check</h2><p class="sub">' + (hasBudget ? 'Planned: ' + esc(money(bPlanned)) + ' · Spent: ' + esc(money(bSpent)) + ' · ' + (bPlanned >= bSpent ? 'Remaining: ' + esc(money(bPlanned - bSpent)) : 'Over by ' + esc(money(bSpent - bPlanned))) : 'No budgets were set for this period.') + '</p>' +
        (budgetRows.length ? '<div class="card">' + budgetRows.map(function (b) {
          var pct = S.percent(b.spent, b.planned), color = b.spent > b.planned ? '#DC2626' : pct >= 80 ? '#D97706' : C_IN;
          return meter(b.category, esc(money(b.spent)) + ' of ' + esc(money(b.planned)) + ' · ' + pct + '%', pct, color);
        }).join('') + '</div>' : '') + '</section>' +
      '<section><h2>Savings goals</h2><p class="sub">' + esc(S.currencies[cur].name) + ' goals</p>' +
        (goals.length ? '<div class="card">' + goals.map(function (g) { var p = S.goalProgress(g); return meter(g.name, esc(money(p.saved)) + ' of ' + esc(money(g.targetMinor)) + ' · ' + p.pct + '%', p.pct, C_SAVE); }).join('') + '</div>' : '<p class="empty">No savings goals yet.</p>') + '</section>' +
      '<section style="break-inside:auto;page-break-inside:auto"><h2>All transactions</h2><p class="sub">' + list.length + (list.length === 1 ? ' entry' : ' entries') + ' in this period' + (list.length > 400 ? ' (showing the latest 400)' : '') + '</p>' +
        (list.length ? '<table class="tx"><thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Type</th><th class="r">Amount</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>' : '<p class="empty">No transactions in this period.</p>') + '</section>' +
      '</div><footer class="foot"><span>Prepared by SikaSmart for ' + esc(owner) + ' · ' + esc(generated) + '</span><span>Amounts are in ' + esc(S.currencies[cur].name) + ' (' + esc(cur) + ') and are not converted.</span></footer>' +
      '</main></body></html>';

    return { html: html, filename: 'sikasmart-report-' + r.key + '-' + today + '.html' };
  }

  /* Open the report in a new tab; if the browser blocks the tab, download it. */
  function open(opts) {
    var built = build(opts);
    var blob = new Blob([built.html], { type: 'text/html;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var w = null;
    try { w = root.open(url, '_blank'); } catch (e) { w = null; }
    if (!w) { U.download(built.filename, built.html, 'text/html'); setTimeout(function () { URL.revokeObjectURL(url); }, 2000); return 'downloaded'; }
    /* The new page may not run scripts of its own, so the buttons are wired from here. */
    var tries = 0, timer = setInterval(function () {
      tries++;
      try {
        var d = w.document, pdf = d && d.getElementById('sk-pdf');
        if (pdf) {
          clearInterval(timer);
          pdf.addEventListener('click', function () { w.print(); });
          d.getElementById('sk-save').addEventListener('click', function () { U.download(built.filename, built.html, 'text/html'); });
        } else if (tries > 60 || w.closed) clearInterval(timer);
      } catch (e) { clearInterval(timer); }
    }, 100);
    setTimeout(function () { URL.revokeObjectURL(url); }, 120000);
    return 'opened';
  }

  root.SikaReport = { open: open, build: build };
})(window);
