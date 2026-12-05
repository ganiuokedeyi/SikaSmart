/* ==========================================================================
   SIKASMART — store.js
   The data layer. No DOM in here.

   Everything the app saves goes through this file: accounts (one per
   currency), transactions (income + expense), budgets, savings goals and
   goal contributions.

   - Money is stored as whole minor units (kobo, cents, pence): 48,500.50
     is saved as 4850050. No floating-point rounding errors.
   - Every record carries its currency. Currencies are never mixed or
     converted: every total is calculated for one currency at a time.
   - The data lives in the Supabase database (tables: accounts, transactions,
     budgets, goals, goal_contributions). The screens still call this file
     the same way as before: changes show on screen at once, and are then
     saved to the database in the background (see "Saving to the database").
   - The profile, display settings, notification switches and custom
     categories are in the database too (tables: profiles, categories), so
     they follow a person to any device. If those two tables have not been
     created yet, they fall back to this browser and everything else works.
   - The rest of the app only talks to window.SikaStore.
   ========================================================================== */

(function (root) {
  'use strict';

  var VERSION = 1;
  var MAX_MINOR = 99999999999999; // 999,999,999,999.99

  var CURRENCIES = {
    NGN: { code: 'NGN', symbol: '₦', name: 'Nigerian Naira' },
    USD: { code: 'USD', symbol: '$', name: 'US Dollar' },
    GBP: { code: 'GBP', symbol: '£', name: 'British Pound' },
    EUR: { code: 'EUR', symbol: '€', name: 'Euro' }
  };
  var CURRENCY_ORDER = ['NGN', 'USD', 'GBP', 'EUR'];

  var DEFAULT_CATEGORIES = {
    expense: ['Food & Groceries', 'Housing & Rent', 'Transportation', 'Utilities & Bills', 'Airtime & Data', 'Health & Medical', 'Education', 'Family Support', 'Giving & Donations', 'Personal Care', 'Entertainment & Leisure', 'Gifts & Celebrations', 'Subscriptions', 'Childcare & Domestic Help', 'Debt Repayment', 'Other'],
    income: ['Salary', 'Freelance', 'Business', 'Gift', 'Other']
  };

  var MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  /* ------------------------------------------------------------------------
     Storage access. If the browser blocks localStorage (private mode,
     blocked site data) we keep working in memory and report it.
     ------------------------------------------------------------------------ */
  var memory = {};
  var persistent = true;

  function lsGet(key) {
    try { return localStorage.getItem(key); } catch (e) { persistent = false; return memory[key] || null; }
  }
  function lsSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch (e) { persistent = false; memory[key] = value; return false; }
  }
  function lsRemove(key) {
    try { localStorage.removeItem(key); } catch (e) { persistent = false; }
    delete memory[key];
  }
  function readJson(key) {
    var raw = lsGet(key);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return undefined; }
  }

  function sessionEmail() {
    var session = readJson('sikasmart-session');
    return session && session.email ? String(session.email).toLowerCase() : null;
  }
  var userId = null; // set once the Supabase sign-in is confirmed
  function prefsKey() { return 'sikasmart:prefs:' + (userId || sessionEmail() || 'guest'); }
  function legacyKey() { return 'sikasmart:data:' + (sessionEmail() || 'guest'); } // old browser-only copy

  /* ------------------------------------------------------------------------
     Small helpers
     ------------------------------------------------------------------------ */
  function uid() {
    try { if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID(); } catch (e) {}
    /* The database needs real UUIDs, so build one even where randomUUID is missing. */
    var b = new Uint8Array(16);
    try { root.crypto.getRandomValues(b); } catch (e) { for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256); }
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.prototype.map.call(b, function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function clip(value, max) { return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max); }
  function isSafeMinor(n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n && n >= 0 && n <= MAX_MINOR; }

  /* Dates are plain "YYYY-MM-DD" strings in the user's local time. Never use
     toISOString() for "today": it is UTC and shifts the day for anyone ahead
     of or behind Greenwich. */
  function fmtDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function today() { return fmtDate(new Date()); }
  function toDate(str) {
    var p = String(str).split('-');
    return new Date(+p[0], +p[1] - 1, +p[2] || 1, 12, 0, 0);
  }
  function isDate(str) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
    var d = toDate(str);
    return fmtDate(d) === str;
  }
  function isMonth(str) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(str); }
  function monthOf(date) { return String(date).slice(0, 7); }
  function addMonths(month, n) {
    var p = month.split('-');
    var d = new Date(+p[0], +p[1] - 1 + n, 1, 12, 0, 0);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }
  function addDays(date, n) { var d = toDate(date); d.setDate(d.getDate() + n); return fmtDate(d); }
  function monthStart(month) { return month + '-01'; }
  function monthEnd(month) {
    var p = month.split('-');
    var d = new Date(+p[0], +p[1], 0, 12, 0, 0);
    return fmtDate(d);
  }
  function monthLabel(month, short) {
    var p = month.split('-');
    return short ? MONTHS_SHORT[+p[1] - 1] : MONTHS_LONG[+p[1] - 1] + ' ' + p[0];
  }
  function monthsBetween(fromMonth, toMonth) {
    var out = [], m = fromMonth, guard = 0;
    while (m <= toMonth && guard++ < 600) { out.push(m); m = addMonths(m, 1); }
    return out;
  }

  /* ------------------------------------------------------------------------
     Money
     ------------------------------------------------------------------------ */
  function symbol(code) { return CURRENCIES[code] ? CURRENCIES[code].symbol : ''; }

  /* "48,500" / "1250.5" / "₦ 48,500.00" -> {minor} or {error} */
  function parseAmount(raw, options) {
    options = options || {};
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return options.optional ? { minor: 0 } : { error: 'Enter an amount.' };
    s = s.replace(/[₦$£€]/g, '').replace(/[\s,]/g, '');
    if (!/^\d+(\.\d*)?$/.test(s)) return { error: 'Use numbers only, for example 48,500 or 1250.50.' };
    var parts = s.split('.');
    var whole = parts[0], dec = parts[1] || '';
    if (dec.length > 2) return { error: 'Use at most 2 decimal places.' };
    if (whole.replace(/^0+/, '').length > 12) return { error: 'That amount is too large.' };
    var minor = parseInt(whole || '0', 10) * 100 + parseInt((dec + '00').slice(0, 2), 10);
    if (minor > MAX_MINOR) return { error: 'That amount is too large.' };
    if (minor === 0 && !options.allowZero) return { error: 'The amount must be greater than zero.' };
    return { minor: minor };
  }

  function groupDigits(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  /* Format minor units for display: ₦48,500 (cents shown only when present). */
  function money(minor, code, options) {
    options = options || {};
    var negative = minor < 0;
    var abs = Math.abs(minor);
    var whole = Math.floor(abs / 100), cents = abs % 100;
    var text = groupDigits(whole);
    if (cents || options.cents) text += '.' + pad(cents);
    var sign = negative ? '−' : (options.plus && minor > 0 ? '+' : '');
    return sign + symbol(code) + text;
  }
  /* "₦540k" style, for the centre of a donut. */
  function moneyShort(minor, code) {
    var v = Math.abs(minor) / 100, out;
    if (v >= 1000000) out = (v / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    else if (v >= 1000) out = (v / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    else out = String(Math.round(v));
    return (minor < 0 ? '−' : '') + symbol(code) + out;
  }
  /* Plain decimal for inputs and CSV: 4850050 -> "48500.50" */
  function decimal(minor) {
    var whole = Math.floor(minor / 100), cents = minor % 100;
    return whole + '.' + pad(cents);
  }
  function percent(part, total) { return total > 0 ? Math.round(part / total * 100) : 0; }

  /* ------------------------------------------------------------------------
     State
     ------------------------------------------------------------------------ */
  var state = null;
  var listeners = [];

  function emptyState() {
    return {
      v: VERSION,
      accounts: [],
      transactions: [],
      budgets: [],
      goals: [],
      contributions: [],
      categories: { income: [], expense: [] },
      settings: {
        activeCurrency: null,
        compact: false,
        profile: { first: '', last: '', style: 'Personal', note: '' },
        notify: { weekly: true, budget: true, alerts: true, goals: false, unusual: true }
      }
    };
  }

  /* Drop anything malformed rather than let one bad record break every page. */
  function clean(raw) {
    var out = emptyState();
    if (!raw || typeof raw !== 'object') return out;
    var seen = {};
    function fresh(rec) { if (!rec || typeof rec.id !== 'string' || !rec.id || seen[rec.id]) return false; seen[rec.id] = 1; return true; }
    function arr(v) { return Array.isArray(v) ? v : []; }

    arr(raw.accounts).forEach(function (a) {
      if (!fresh(a) || !CURRENCIES[a.currency] || !isSafeMinor(a.openingMinor || 0)) return;
      if (out.accounts.some(function (x) { return x.currency === a.currency; })) return;
      out.accounts.push({ id: a.id, currency: a.currency, name: clip(a.name, 60) || CURRENCIES[a.currency].name, openingMinor: a.openingMinor || 0, primary: !!a.primary });
    });
    arr(raw.transactions).forEach(function (t) {
      if (!fresh(t) || (t.type !== 'income' && t.type !== 'expense') || !CURRENCIES[t.currency] || !isSafeMinor(t.amountMinor) || t.amountMinor <= 0 || !isDate(String(t.date))) return;
      out.transactions.push({ id: t.id, type: t.type, currency: t.currency, amountMinor: t.amountMinor, name: clip(t.name, 80) || 'Untitled', category: clip(t.category, 40) || 'Other', date: t.date, note: clip(t.note, 300), flagged: !!t.flagged, demo: !!t.demo, createdAt: Number(t.createdAt) || 0 });
    });
    arr(raw.budgets).forEach(function (b) {
      if (!fresh(b) || !CURRENCIES[b.currency] || !isMonth(String(b.month)) || !isSafeMinor(b.amountMinor) || b.amountMinor <= 0) return;
      if (out.budgets.some(function (x) { return x.currency === b.currency && x.month === b.month && x.category === b.category; })) return;
      out.budgets.push({ id: b.id, currency: b.currency, month: b.month, category: clip(b.category, 40) || 'Other', amountMinor: b.amountMinor, note: clip(b.note, 300), demo: !!b.demo });
    });
    arr(raw.goals).forEach(function (g) {
      if (!fresh(g) || !CURRENCIES[g.currency] || !isSafeMinor(g.targetMinor) || g.targetMinor <= 0) return;
      out.goals.push({ id: g.id, currency: g.currency, name: clip(g.name, 80) || 'Savings goal', targetMinor: g.targetMinor, targetDate: isDate(String(g.targetDate || '')) ? g.targetDate : '', note: clip(g.note, 300), demo: !!g.demo, createdAt: Number(g.createdAt) || 0 });
    });
    var goalIds = {};
    out.goals.forEach(function (g) { goalIds[g.id] = 1; });
    arr(raw.contributions).forEach(function (c) {
      if (!fresh(c) || !goalIds[c.goalId] || !isSafeMinor(c.amountMinor) || c.amountMinor <= 0 || !isDate(String(c.date))) return;
      out.contributions.push({ id: c.id, goalId: c.goalId, amountMinor: c.amountMinor, date: c.date, note: clip(c.note, 300), demo: !!c.demo, createdAt: Number(c.createdAt) || 0 });
    });
    ['income', 'expense'].forEach(function (kind) {
      arr(raw.categories && raw.categories[kind]).forEach(function (name) {
        name = clip(name, 40);
        if (name && out.categories[kind].indexOf(name) === -1 && DEFAULT_CATEGORIES[kind].indexOf(name) === -1) out.categories[kind].push(name);
      });
    });
    var s = raw.settings || {};
    out.settings.activeCurrency = CURRENCIES[s.activeCurrency] ? s.activeCurrency : null;
    out.settings.compact = !!s.compact;
    if (s.profile) {
      out.settings.profile = { first: clip(s.profile.first, 60), last: clip(s.profile.last, 60), style: ['Personal', 'Household', 'Business'].indexOf(s.profile.style) > -1 ? s.profile.style : 'Personal', note: clip(s.profile.note, 500) };
    }
    if (s.notify) Object.keys(out.settings.notify).forEach(function (k) { if (typeof s.notify[k] === 'boolean') out.settings.notify[k] = s.notify[k]; });
    return out;
  }

  /* A signed-in user's onboarding choices decide which currency accounts they start with. */
  function ensureAccounts() {
    var changed = false;
    if (!state.accounts.length) {
      var profile = readJson('sikasmart-profile');
      var email = sessionEmail();
      var list = ['NGN'], base = 'NGN';
      if (profile && profile.currencies && (!email || String(profile.email || '').toLowerCase() === email)) {
        list = profile.currencies.filter(function (c) { return CURRENCIES[c]; });
        base = CURRENCIES[profile.baseCurrency] ? profile.baseCurrency : (list[0] || 'NGN');
        if (list.indexOf(base) === -1) list.unshift(base);
        if (!list.length) list = ['NGN'];
      }
      list.forEach(function (code) {
        state.accounts.push({ id: uid(), currency: code, name: CURRENCIES[code].name, openingMinor: 0, primary: code === base });
      });
      changed = true;
    }
    if (!state.accounts.some(function (a) { return a.primary; })) { state.accounts[0].primary = true; changed = true; }
    return changed;
  }

  function onChange(fn) { listeners.push(fn); }

  /* ------------------------------------------------------------------------
     Saving to the database (Supabase)

     The screens change `state` in memory, then call persist(). persist()
     shows the change on screen at once, saves the browser-only settings,
     and asks the sync engine to save the changed rows to the database.

     The engine keeps a picture of what the database is known to hold
     (`synced`). Each time it runs it compares that picture with `state`,
     then sends only the rows that were added or changed, and deletes the
     rows that were removed. If a save fails, the picture is left alone,
     so the same change is tried again later.
     Row-level security in the database makes sure every row belongs to the
     signed-in person.
     ------------------------------------------------------------------------ */
  var loaded = false;
  var synced = null;       // { tableKey: { id: row as JSON text } }
  var syncState = 'saved'; // saved | saving | error | load-failed | signed-out
  var syncListeners = [];
  var syncing = false, current = null, timer = null, failures = 0, lastError = null;
  var BACKOFF = [2000, 5000, 15000, 30000];
  var DATA = ['accounts', 'goals', 'transactions', 'budgets', 'contributions']; // parents before children
  var ORDER = DATA.concat(['categories', 'profile']);   // everything the sync engine looks after
  var remoteSettings = false; // true once the profiles + categories tables are known to exist
  var PAGE = 1000; // the database returns at most 1000 rows per request

  /* The app keeps money as whole minor units. The database keeps normal amounts
     with 2 decimals (100000.00 naira). These two convert at the database door. */
  function toAmount(minor) { return Math.round(minor || 0) / 100; }
  function fromAmount(value) { return Math.round(Number(value || 0) * 100); }

  function iso(ms) { return new Date(ms || 0).toISOString(); }
  function toMs(text) { return Date.parse(text) || 0; }

  /* How each kind of record is written to, and read from, its table. */
  var DB = {
    accounts: {
      table: 'accounts',
      list: function () { return state.accounts; },
      toRow: function (a) { return { id: a.id, currency: a.currency, name: a.name, opening_amount: toAmount(a.openingMinor), is_primary: !!a.primary }; },
      fromRow: function (r) { return { id: r.id, currency: r.currency, name: r.name, openingMinor: fromAmount(r.opening_amount), primary: !!r.is_primary }; }
    },
    goals: {
      table: 'goals',
      list: function () { return state.goals; },
      toRow: function (g) { return { id: g.id, currency: g.currency, name: g.name, target_amount: toAmount(g.targetMinor), target_date: g.targetDate || null, note: g.note || '', demo: !!g.demo, created_at: iso(g.createdAt) }; },
      fromRow: function (r) { return { id: r.id, currency: r.currency, name: r.name, targetMinor: fromAmount(r.target_amount), targetDate: r.target_date || '', note: r.note, demo: !!r.demo, createdAt: toMs(r.created_at) }; }
    },
    transactions: {
      table: 'transactions',
      list: function () { return state.transactions; },
      toRow: function (t) { return { id: t.id, type: t.type, currency: t.currency, amount: toAmount(t.amountMinor), name: t.name, category: t.category, date: t.date, note: t.note || '', flagged: !!t.flagged, demo: !!t.demo, created_at: iso(t.createdAt) }; },
      fromRow: function (r) { return { id: r.id, type: r.type, currency: r.currency, amountMinor: fromAmount(r.amount), name: r.name, category: r.category, date: r.date, note: r.note, flagged: !!r.flagged, demo: !!r.demo, createdAt: toMs(r.created_at) }; }
    },
    budgets: {
      table: 'budgets',
      list: function () { return state.budgets; },
      toRow: function (b) { return { id: b.id, currency: b.currency, month: b.month, category: b.category, amount: toAmount(b.amountMinor), note: b.note || '', demo: !!b.demo }; },
      fromRow: function (r) { return { id: r.id, currency: r.currency, month: r.month, category: r.category, amountMinor: fromAmount(r.amount), note: r.note, demo: !!r.demo }; }
    },
    contributions: {
      table: 'goal_contributions',
      list: function () { return state.contributions; },
      toRow: function (c) { return { id: c.id, goal_id: c.goalId, amount: toAmount(c.amountMinor), date: c.date, note: c.note || '', demo: !!c.demo, created_at: iso(c.createdAt) }; },
      fromRow: function (r) { return { id: r.id, goalId: r.goal_id, amountMinor: fromAmount(r.amount), date: r.date, note: r.note, demo: !!r.demo, createdAt: toMs(r.created_at) }; }
    }
  };

  /* Custom categories: one row per (kind, name). The app keeps plain name lists,
     so each name gets the id "kind|name" for the sync engine. */
  function catId(kind, name) { return kind + '|' + name; }
  DB.categories = {
    table: 'categories',
    upsert: { onConflict: 'user_id,kind,name', ignoreDuplicates: true },
    list: function () {
      var out = [];
      if (!remoteSettings) return out;
      ['income', 'expense'].forEach(function (kind) {
        state.categories[kind].forEach(function (name) { out.push({ id: catId(kind, name), kind: kind, name: name }); });
      });
      return out;
    },
    toRow: function (c) { return { user_id: userId, kind: c.kind, name: c.name }; },
    remove: function (sb, ids) {
      var by = { income: [], expense: [] };
      ids.forEach(function (id) { var cut = id.indexOf('|'); var kind = id.slice(0, cut); if (by[kind]) by[kind].push(id.slice(cut + 1)); });
      return Promise.all(['income', 'expense'].filter(function (k) { return by[k].length; }).map(function (k) {
        return sb.from('categories').delete().eq('kind', k).in('name', by[k]);
      })).then(function (results) {
        var bad = results.filter(function (r) { return r && r.error; })[0];
        return { error: bad ? bad.error : null };
      });
    }
  };
  /* Profile and settings: a single row per person. */
  DB.profile = {
    table: 'profiles',
    upsert: { onConflict: 'user_id' },
    list: function () { return remoteSettings && state ? [{ id: 'me' }] : []; },
    toRow: function () {
      var st = state.settings, p = st.profile, n = st.notify;
      return {
        user_id: userId, first_name: p.first, last_name: p.last, budgeting_style: p.style, note: p.note,
        compact: !!st.compact, active_currency: st.activeCurrency || null,
        notify: { weekly: !!n.weekly, budget: !!n.budget, alerts: !!n.alerts, goals: !!n.goals, unusual: !!n.unusual }
      };
    }
  };
  function settingsFromRow(r) {
    var n = r.notify && typeof r.notify === 'object' ? r.notify : {};
    return {
      activeCurrency: r.active_currency || null, compact: !!r.compact,
      profile: { first: r.first_name, last: r.last_name, style: r.budgeting_style, note: r.note },
      notify: n
    };
  }
  function isMissingTable(e) {
    return !!e && (e.code === '42P01' || e.code === 'PGRST205' || e.code === 'PGRST200' || /schema cache|does not exist/i.test(String(e.message || '')));
  }

  function setSyncState(next) {
    if (syncState === next) return;
    syncState = next;
    syncListeners.slice().forEach(function (fn) { try { fn(next); } catch (e) { if (root.console) console.error(e); } });
  }
  function onSync(fn) { syncListeners.push(fn); }

  function snapshot() {
    synced = {};
    ORDER.forEach(function (key) {
      var d = DB[key]; synced[key] = {};
      d.list().forEach(function (rec) { synced[key][rec.id] = JSON.stringify(d.toRow(rec)); });
    });
  }

  function chunk(list, size) {
    var out = [];
    for (var i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
    return out;
  }

  /* Work out what the database still needs: deletes (children first), then saves (parents first). */
  function computeWork() {
    var changes = {};
    ORDER.forEach(function (key) {
      var d = DB[key], present = {}, up = [];
      d.list().forEach(function (rec) {
        var row = d.toRow(rec), json = JSON.stringify(row);
        present[rec.id] = 1;
        if (synced[key][rec.id] !== json) up.push({ id: rec.id, row: row, json: json });
      });
      changes[key] = { up: up, gone: Object.keys(synced[key]).filter(function (id) { return !present[id]; }) };
    });
    var steps = [];
    ORDER.slice().reverse().forEach(function (key) {
      chunk(changes[key].gone, 100).forEach(function (ids) { steps.push({ kind: 'del', key: key, items: ids }); });
    });
    ORDER.forEach(function (key) {
      var up = changes[key].up;
      /* Only one account may be primary: save the ones losing it before the one gaining it. */
      var groups = key === 'accounts'
        ? [up.filter(function (x) { return !x.row.is_primary; }), up.filter(function (x) { return x.row.is_primary; })]
        : [up];
      groups.forEach(function (group) {
        chunk(group, 500).forEach(function (items) { steps.push({ kind: 'up', key: key, items: items }); });
      });
    });
    return steps;
  }
  function hasPending() { return loaded && computeWork().length > 0; }

  function runStep(step) {
    var sb = root.SikaSupabase, d = DB[step.key];
    var request = step.kind === 'del'
      ? (d.remove ? d.remove(sb, step.items) : sb.from(d.table).delete().in('id', step.items))
      : sb.from(d.table).upsert(step.items.map(function (x) { return x.row; }), d.upsert || { onConflict: 'id' });
    return request.then(function (res) {
      if (res && res.error) { lastError = res.error; if (root.console) console.error('SikaSmart save failed (' + d.table + '):', res.error); return false; }
      if (step.kind === 'del') step.items.forEach(function (id) { delete synced[step.key][id]; });
      else step.items.forEach(function (x) { synced[step.key][x.id] = x.json; });
      return true;
    }, function (err) { lastError = err; if (root.console) console.error('SikaSmart save failed (' + d.table + '):', err); return false; });
  }
  function runSteps(steps) {
    var ok = true, chain = Promise.resolve();
    steps.forEach(function (step) {
      chain = chain.then(function () { return runStep(step); }).then(function (done) { if (!done) ok = false; });
    });
    return chain.then(function () { return ok; });
  }
  function isAuthError(e) {
    return !!e && (e.status === 401 || e.code === 'PGRST301' || /jwt/i.test(String(e.message || '')));
  }
  function schedule(delay) {
    clearTimeout(timer);
    timer = setTimeout(flush, delay);
  }
  /* The sign-in may have run out: Supabase renews it when it can. */
  function checkSession() {
    return root.SikaSupabase.auth.getSession().then(function (res) {
      if (res && res.data && res.data.session) { setSyncState('error'); schedule(BACKOFF[0]); }
      else setSyncState('signed-out');
    }, function () { setSyncState('error'); schedule(BACKOFF[1]); });
  }

  /* Save whatever is waiting. Returns a promise that finishes when this round is done. */
  function flush() {
    clearTimeout(timer); timer = null;
    if (!loaded) return Promise.resolve();
    if (syncing) return current;
    var steps = computeWork();
    if (!steps.length) { setSyncState('saved'); return Promise.resolve(); }
    syncing = true; setSyncState('saving');
    current = runSteps(steps).then(function (ok) {
      syncing = false;
      if (ok) {
        failures = 0;
        if (computeWork().length) return flush();   // more changes arrived while saving
        setSyncState('saved');
        return null;
      }
      failures++;
      if (isAuthError(lastError)) return checkSession();
      setSyncState('error');
      schedule(BACKOFF[Math.min(failures - 1, BACKOFF.length - 1)]);
      return null;
    });
    return current;
  }

  function persist(silent) {
    if (!loaded) return false;
    state.v = VERSION;
    /* Everything goes to the database. Only if the profiles + categories tables do not
       exist yet are the categories and settings kept in this browser instead. */
    var ok = true;
    if (!remoteSettings) ok = lsSet(prefsKey(), JSON.stringify({ v: VERSION, categories: state.categories, settings: state.settings }));
    if (!silent) listeners.slice().forEach(function (fn) { try { fn(); } catch (e) { if (root.console) console.error(e); } });
    schedule(50);
    return ok;
  }

  /* Do not let someone leave the page while changes are still unsaved. */
  root.addEventListener('beforeunload', function (event) {
    if (hasPending() || syncing) { event.preventDefault(); event.returnValue = ''; }
  });
  if (root.document) root.document.addEventListener('visibilitychange', function () {
    if (root.document.visibilityState === 'hidden') flush();
  });

  /* ------------------------------------------------------------------------
     Loading from the database
     ------------------------------------------------------------------------ */
  function fetchAll(sb, table) {
    var out = [];
    function page(from) {
      return sb.from(table).select('*').order('id', { ascending: true }).range(from, from + PAGE - 1).then(function (res) {
        if (res.error) throw res.error;
        var rows = res.data || [];
        out = out.concat(rows);
        return rows.length === PAGE ? page(from + PAGE) : out;
      });
    }
    return page(0);
  }
  function readPrefs() {
    var p = readJson(prefsKey());
    if (!p || typeof p !== 'object') {
      var old = readJson(legacyKey()); // settings from the old browser-only copy
      p = old && typeof old === 'object' ? { categories: old.categories, settings: old.settings } : {};
    }
    return p;
  }
  /* The profile row and custom categories. If their tables have not been created,
     say so (available: false) instead of failing, so the rest of the app still loads. */
  function fetchRemoteSettings(sb) {
    return sb.from('profiles').select('*').limit(1).then(function (res) {
      if (res.error) { if (isMissingTable(res.error)) return { available: false }; throw res.error; }
      var profile = (res.data || [])[0] || null;
      return fetchAll(sb, 'categories').then(function (rows) {
        return { available: true, profile: profile, categories: rows };
      }, function (err) {
        if (isMissingTable(err)) return { available: false };
        throw err;
      });
    });
  }
  function loadAll() {
    var sb = root.SikaSupabase;
    return Promise.all(DATA.map(function (key) { return fetchAll(sb, DB[key].table); })).then(function (results) {
      return fetchRemoteSettings(sb).then(function (remote) { return { results: results, remote: remote }; });
    }).then(function (both) {
      var results = both.results, remote = both.remote;
      var prefs = readPrefs(), cats = prefs.categories, sets = prefs.settings;
      var migrating = false;
      remoteSettings = !!remote.available;
      if (remote.available && remote.profile) {
        /* The database is the source of truth from now on. */
        cats = { income: [], expense: [] };
        remote.categories.forEach(function (r) { if (cats[r.kind]) cats[r.kind].push(r.name); });
        sets = settingsFromRow(remote.profile);
        lsRemove(prefsKey()); // the old browser copy is no longer needed
      } else if (remote.available) {
        migrating = true; /* first time: upload what this browser already had */
      }
      var raw = { categories: cats, settings: sets };
      DATA.forEach(function (key, i) { raw[key] = results[i].map(DB[key].fromRow); });
      state = clean(raw);
      snapshot();        // what the database holds right now
      if (migrating) { synced.categories = {}; synced.profile = {}; } // so the next save uploads them
      ensureAccounts();  // a brand-new person gets their currency accounts here
      loaded = true;
      persist();         // saves any new accounts and tells the screens
    });
  }
  function start() {
    state = emptyState(); // so early calls never fail while the data loads
    var sb = root.SikaSupabase;
    if (!sb) { lastError = { message: 'Supabase did not load' }; setSyncState('load-failed'); return Promise.resolve(false); }
    return sb.auth.getSession().then(function (res) {
      var session = res && res.data && res.data.session;
      if (!session) { root.location.replace(/(^|\/)(index\.html|dashboard(\.html)?|goals(\.html)?)?$/.test(root.location.pathname) ? 'welcome.html?s=out' : 'login.html'); return false; }
      userId = session.user.id;
      var email = String(session.user.email || '').toLowerCase();
      var mark = readJson('sikasmart-session');
      if (!mark || String(mark.email || '').toLowerCase() !== email) {
        var meta = session.user.user_metadata || {};
        lsSet('sikasmart-session', JSON.stringify({ name: meta.name || email.split('@')[0], email: email }));
      }
      return loadAll().then(function () { return true; });
    }).catch(function (err) {
      lastError = err; if (root.console) console.error('SikaSmart could not load your data:', err);
      setSyncState('load-failed');
      return false;
    });
  }
  function reloadFromServer() {
    return flush().then(function () { return hasPending() ? false : loadAll().then(function () { return true; }); });
  }

  /* ------------------------------------------------------------------------
     Accounts (one per currency)
     ------------------------------------------------------------------------ */
  function accounts() {
    return state.accounts.slice().sort(function (a, b) { return CURRENCY_ORDER.indexOf(a.currency) - CURRENCY_ORDER.indexOf(b.currency); });
  }
  function hasAccount(code) { return state.accounts.some(function (a) { return a.currency === code; }); }
  function account(code) { return state.accounts.filter(function (a) { return a.currency === code; })[0] || null; }
  function primaryCurrency() { var p = state.accounts.filter(function (a) { return a.primary; })[0]; return p ? p.currency : 'NGN'; }
  function activeCurrency() {
    var c = state.settings.activeCurrency;
    return c && hasAccount(c) ? c : primaryCurrency();
  }
  function setActiveCurrency(code) {
    if (!hasAccount(code)) return;
    state.settings.activeCurrency = code;
    persist(true);
  }

  function addAccount(input) {
    var errors = {};
    var code = String(input.currency || '').toUpperCase();
    if (!CURRENCIES[code]) errors.currency = 'Choose a currency.';
    else if (hasAccount(code)) errors.currency = 'You already have a ' + code + ' account.';
    var name = clip(input.name, 60);
    if (!name) errors.name = 'Give the account a name, for example “USD savings”.';
    var opening = parseAmount(input.opening, { optional: true, allowZero: true });
    if (opening.error) errors.opening = opening.error;
    if (Object.keys(errors).length) return { ok: false, errors: errors };
    var rec = { id: uid(), currency: code, name: name, openingMinor: opening.minor, primary: !state.accounts.length };
    state.accounts.push(rec);
    persist();
    return { ok: true, record: rec };
  }
  function updateAccount(id, input) {
    var rec = state.accounts.filter(function (a) { return a.id === id; })[0];
    if (!rec) return { ok: false, errors: { _: 'That account no longer exists.' } };
    var errors = {};
    var name = clip(input.name, 60);
    if (!name) errors.name = 'Give the account a name.';
    var opening = parseAmount(input.opening, { optional: true, allowZero: true });
    if (opening.error) errors.opening = opening.error;
    if (Object.keys(errors).length) return { ok: false, errors: errors };
    rec.name = name;
    rec.openingMinor = opening.minor;
    if (input.primary) state.accounts.forEach(function (a) { a.primary = a.id === id; });
    persist();
    return { ok: true, record: rec };
  }
  function currencyInUse(code) {
    return state.transactions.some(function (t) { return t.currency === code; }) ||
      state.budgets.some(function (b) { return b.currency === code; }) ||
      state.goals.some(function (g) { return g.currency === code; });
  }
  function removeAccount(id) {
    var rec = state.accounts.filter(function (a) { return a.id === id; })[0];
    if (!rec) return { ok: false, error: 'That account no longer exists.' };
    if (rec.primary) return { ok: false, error: 'Your primary account cannot be removed. Make another account primary first.' };
    if (currencyInUse(rec.currency)) return { ok: false, error: 'This account still has income, expenses, budgets or goals. Delete those first.' };
    state.accounts = state.accounts.filter(function (a) { return a.id !== id; });
    if (state.settings.activeCurrency === rec.currency) state.settings.activeCurrency = null;
    persist();
    return { ok: true };
  }

  /* ------------------------------------------------------------------------
     Categories
     ------------------------------------------------------------------------ */
  function categories(kind) { return DEFAULT_CATEGORIES[kind].concat(state.categories[kind]); }
  function customCategories(kind) { return state.categories[kind].slice(); }
  function addCategory(kind, rawName) {
    if (!DEFAULT_CATEGORIES[kind]) return { ok: false, error: 'Unknown category type.' };
    var name = clip(rawName, 40);
    if (!name) return { ok: false, error: 'Enter a category name.' };
    var lower = name.toLowerCase();
    if (categories(kind).some(function (c) { return c.toLowerCase() === lower; })) return { ok: false, error: 'That category already exists.' };
    state.categories[kind].push(name);
    persist();
    return { ok: true, name: name };
  }
  function removeCategory(kind, name) {
    var i = state.categories[kind] ? state.categories[kind].indexOf(name) : -1;
    if (i === -1) return { ok: false, error: 'Built-in categories cannot be removed.' };
    state.categories[kind].splice(i, 1);
    persist();
    return { ok: true };
  }
  function categoryUse(kind, name) {
    var type = kind;
    var n = state.transactions.filter(function (t) { return t.type === type && t.category === name; }).length;
    if (kind === 'expense') n += state.budgets.filter(function (b) { return b.category === name; }).length;
    return n;
  }

  /* ------------------------------------------------------------------------
     Transactions
     ------------------------------------------------------------------------ */
  function parseTx(input) {
    var errors = {};
    var type = input.type === 'income' ? 'income' : input.type === 'expense' ? 'expense' : '';
    if (!type) errors.type = 'Choose income or expense.';
    var currency = String(input.currency || '').toUpperCase();
    if (!hasAccount(currency)) errors.currency = 'Choose one of your currency accounts.';
    var amount = parseAmount(input.amount);
    if (amount.error) errors.amount = amount.error;
    var name = clip(input.name, 80);
    if (!name) errors.name = type === 'income' ? 'Enter where this income came from.' : 'Enter a merchant or short description.';
    var date = String(input.date || '').trim();
    if (!isDate(date)) errors.date = 'Choose a valid date.';
    if (Object.keys(errors).length) return { errors: errors };
    return { value: { type: type, currency: currency, amountMinor: amount.minor, name: name, category: clip(input.category, 40) || 'Other', date: date, note: clip(input.note, 300) } };
  }
  function addTransaction(input) {
    var parsed = parseTx(input);
    if (parsed.errors) return { ok: false, errors: parsed.errors };
    var rec = parsed.value;
    rec.id = uid(); rec.flagged = false; rec.demo = false; rec.createdAt = Date.now();
    state.transactions.push(rec);
    persist();
    return { ok: true, record: rec };
  }
  function updateTransaction(id, input) {
    var rec = state.transactions.filter(function (t) { return t.id === id; })[0];
    if (!rec) return { ok: false, errors: { _: 'That entry no longer exists.' } };
    var parsed = parseTx(Object.assign({ type: rec.type }, input));
    if (parsed.errors) return { ok: false, errors: parsed.errors };
    Object.keys(parsed.value).forEach(function (k) { rec[k] = parsed.value[k]; });
    rec.demo = false;
    persist();
    return { ok: true, record: rec };
  }
  function removeTransactions(ids) {
    var set = {};
    ids.forEach(function (id) { set[id] = 1; });
    var before = state.transactions.length;
    state.transactions = state.transactions.filter(function (t) { return !set[t.id]; });
    if (state.transactions.length !== before) persist();
    return before - state.transactions.length;
  }
  function setTransactions(ids, patch) {
    var set = {}, n = 0;
    ids.forEach(function (id) { set[id] = 1; });
    state.transactions.forEach(function (t) {
      if (!set[t.id]) return;
      if (typeof patch.flagged === 'boolean') t.flagged = patch.flagged;
      if (patch.category) t.category = clip(patch.category, 40) || t.category;
      n++;
    });
    if (n) persist();
    return n;
  }
  function transaction(id) { return state.transactions.filter(function (t) { return t.id === id; })[0] || null; }

  function byNewest(a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || 0) - (a.createdAt || 0); }

  /* filter: {currency, type, from, to, category, q, flagged} */
  function transactions(filter) {
    filter = filter || {};
    var q = filter.q ? String(filter.q).toLowerCase().trim() : '';
    return state.transactions.filter(function (t) {
      if (filter.currency && t.currency !== filter.currency) return false;
      if (filter.type && t.type !== filter.type) return false;
      if (filter.from && t.date < filter.from) return false;
      if (filter.to && t.date > filter.to) return false;
      if (filter.category && t.category !== filter.category) return false;
      if (filter.flagged && !t.flagged) return false;
      if (q && (t.name + ' ' + t.category + ' ' + t.note + ' ' + t.date).toLowerCase().indexOf(q) === -1) return false;
      return true;
    }).sort(byNewest);
  }

  /* ------------------------------------------------------------------------
     Budgets (one per currency + month + category)
     ------------------------------------------------------------------------ */
  function parseBudget(input) {
    var errors = {};
    var currency = String(input.currency || '').toUpperCase();
    if (!hasAccount(currency)) errors.currency = 'Choose one of your currency accounts.';
    var amount = parseAmount(input.amount);
    if (amount.error) errors.amount = amount.error;
    var category = clip(input.category, 40);
    if (!category) errors.category = 'Choose a category.';
    var month = String(input.month || '').trim();
    if (!isMonth(month)) errors.month = 'Choose a month.';
    if (Object.keys(errors).length) return { errors: errors };
    return { value: { currency: currency, month: month, category: category, amountMinor: amount.minor, note: clip(input.note, 300) } };
  }
  function findBudget(currency, month, category) {
    return state.budgets.filter(function (b) { return b.currency === currency && b.month === month && b.category === category; })[0] || null;
  }
  /* Saving a budget for a category that already has one for that month updates it. */
  function saveBudget(input, editingId) {
    var parsed = parseBudget(input);
    if (parsed.errors) return { ok: false, errors: parsed.errors };
    var v = parsed.value;
    var existing = findBudget(v.currency, v.month, v.category);
    var rec = editingId ? state.budgets.filter(function (b) { return b.id === editingId; })[0] : null;
    if (editingId && !rec) return { ok: false, errors: { _: 'That budget no longer exists.' } };
    if (existing && (!rec || existing.id !== rec.id)) {
      if (rec) return { ok: false, errors: { category: 'You already have a ' + v.category + ' budget for ' + monthLabel(v.month) + '.' } };
      rec = existing;
    }
    var updated = !!rec;
    if (!rec) { rec = { id: uid(), demo: false }; state.budgets.push(rec); }
    Object.keys(v).forEach(function (k) { rec[k] = v[k]; });
    rec.demo = false;
    persist();
    return { ok: true, record: rec, updated: updated };
  }
  function removeBudget(id) {
    var before = state.budgets.length;
    state.budgets = state.budgets.filter(function (b) { return b.id !== id; });
    if (state.budgets.length !== before) persist();
    return before !== state.budgets.length;
  }
  function budgets(currency, month) {
    return state.budgets.filter(function (b) { return b.currency === currency && (!month || b.month === month); })
      .sort(function (a, b) { return a.category < b.category ? -1 : 1; });
  }
  function budget(id) { return state.budgets.filter(function (b) { return b.id === id; })[0] || null; }
  function copyBudgets(currency, fromMonth, toMonth) {
    var n = 0;
    budgets(currency, fromMonth).forEach(function (b) {
      if (findBudget(currency, toMonth, b.category)) return;
      state.budgets.push({ id: uid(), currency: currency, month: toMonth, category: b.category, amountMinor: b.amountMinor, note: b.note, demo: false });
      n++;
    });
    if (n) persist();
    return n;
  }

  /* ------------------------------------------------------------------------
     Savings goals + contributions
     ------------------------------------------------------------------------ */
  function parseGoal(input) {
    var errors = {};
    var currency = String(input.currency || '').toUpperCase();
    if (!hasAccount(currency)) errors.currency = 'Choose one of your currency accounts.';
    var amount = parseAmount(input.amount);
    if (amount.error) errors.amount = amount.error;
    var name = clip(input.name, 80);
    if (!name) errors.name = 'Give your goal a name, for example “Emergency fund”.';
    var date = String(input.date || '').trim();
    if (date && !isDate(date)) errors.date = 'Choose a valid date, or leave it empty.';
    if (Object.keys(errors).length) return { errors: errors };
    return { value: { currency: currency, name: name, targetMinor: amount.minor, targetDate: date, note: clip(input.note, 300) } };
  }
  function addGoal(input) {
    var parsed = parseGoal(input);
    if (parsed.errors) return { ok: false, errors: parsed.errors };
    var rec = parsed.value;
    rec.id = uid(); rec.demo = false; rec.createdAt = Date.now();
    state.goals.push(rec);
    persist();
    return { ok: true, record: rec };
  }
  function updateGoal(id, input) {
    var rec = state.goals.filter(function (g) { return g.id === id; })[0];
    if (!rec) return { ok: false, errors: { _: 'That goal no longer exists.' } };
    var parsed = parseGoal(Object.assign({}, input, { currency: rec.currency })); // a goal keeps its currency
    if (parsed.errors) return { ok: false, errors: parsed.errors };
    Object.keys(parsed.value).forEach(function (k) { rec[k] = parsed.value[k]; });
    rec.demo = false;
    persist();
    return { ok: true, record: rec };
  }
  function removeGoal(id) {
    var before = state.goals.length;
    state.goals = state.goals.filter(function (g) { return g.id !== id; });
    state.contributions = state.contributions.filter(function (c) { return c.goalId !== id; });
    if (state.goals.length !== before) persist();
    return before !== state.goals.length;
  }
  function goal(id) { return state.goals.filter(function (g) { return g.id === id; })[0] || null; }
  function goals(currency) {
    return state.goals.filter(function (g) { return !currency || g.currency === currency; })
      .sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
  }
  function contributions(goalId) {
    return state.contributions.filter(function (c) { return !goalId || c.goalId === goalId; }).sort(byNewest);
  }
  function addContribution(input) {
    var errors = {};
    var g = goal(String(input.goalId || ''));
    if (!g) errors.goalId = 'Choose a savings goal.';
    var amount = parseAmount(input.amount);
    if (amount.error) errors.amount = amount.error;
    var date = String(input.date || '').trim();
    if (!isDate(date)) errors.date = 'Choose a valid date.';
    if (Object.keys(errors).length) return { ok: false, errors: errors };
    var rec = { id: uid(), goalId: g.id, amountMinor: amount.minor, date: date, note: clip(input.note, 300), demo: false, createdAt: Date.now() };
    state.contributions.push(rec);
    persist();
    return { ok: true, record: rec, goal: g };
  }
  function removeContribution(id) {
    var before = state.contributions.length;
    state.contributions = state.contributions.filter(function (c) { return c.id !== id; });
    if (state.contributions.length !== before) persist();
    return before !== state.contributions.length;
  }
  function goalProgress(g) {
    var saved = 0;
    state.contributions.forEach(function (c) { if (c.goalId === g.id) saved += c.amountMinor; });
    return { saved: saved, remaining: Math.max(0, g.targetMinor - saved), pct: Math.min(100, percent(saved, g.targetMinor)), done: saved >= g.targetMinor };
  }

  /* ------------------------------------------------------------------------
     Calculations: every figure the pages show comes from here.
     ------------------------------------------------------------------------ */
  function sum(list) { var t = 0; list.forEach(function (x) { t += x.amountMinor; }); return t; }

  function contributionsIn(currency, from, to) {
    var ids = {};
    state.goals.forEach(function (g) { if (g.currency === currency) ids[g.id] = 1; });
    return state.contributions.filter(function (c) { return ids[c.goalId] && (!from || c.date >= from) && (!to || c.date <= to); });
  }

  function summary(currency, from, to) {
    var inc = transactions({ currency: currency, type: 'income', from: from, to: to });
    var exp = transactions({ currency: currency, type: 'expense', from: from, to: to });
    var income = sum(inc), spent = sum(exp), saved = sum(contributionsIn(currency, from, to));
    var largest = null;
    exp.forEach(function (t) { if (!largest || t.amountMinor > largest.amountMinor) largest = t; });
    return { income: income, spent: spent, saved: saved, available: income - spent - saved, incomeCount: inc.length, expenseCount: exp.length, largestExpense: largest };
  }

  /* Totals per category, biggest first. */
  function byCategory(currency, type, from, to) {
    var map = {};
    transactions({ currency: currency, type: type, from: from, to: to }).forEach(function (t) {
      map[t.category] = map[t.category] || { category: t.category, total: 0, count: 0 };
      map[t.category].total += t.amountMinor; map[t.category].count++;
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.total - a.total; });
  }

  /* One entry per month, oldest first. */
  function monthlySeries(currency, endMonth, count) {
    var months = [];
    for (var i = count - 1; i >= 0; i--) months.push(addMonths(endMonth, -i));
    var idx = {};
    var rows = months.map(function (m, i) { idx[m] = i; return { month: m, label: monthLabel(m, true), income: 0, spent: 0, saved: 0 }; });
    state.transactions.forEach(function (t) {
      if (t.currency !== currency) return;
      var r = rows[idx[monthOf(t.date)]];
      if (!r) return;
      if (t.type === 'income') r.income += t.amountMinor; else r.spent += t.amountMinor;
    });
    contributionsIn(currency).forEach(function (c) {
      var r = rows[idx[monthOf(c.date)]];
      if (r) r.saved += c.amountMinor;
    });
    rows.forEach(function (r) { r.available = r.income - r.spent - r.saved; });
    return rows;
  }

  /* Date ranges the pages can choose from, with the matching earlier period. */
  var RANGES = [
    ['month', 'This month'], ['last', 'Last month'], ['7d', 'Last 7 days'], ['3m', 'Last 3 months'], ['year', 'This year']
  ];
  function range(key) {
    var now = today(), month = monthOf(now), r = { key: key };
    if (key === 'last') {
      var lm = addMonths(month, -1);
      r.from = monthStart(lm); r.to = monthEnd(lm); r.prevFrom = monthStart(addMonths(lm, -1)); r.prevTo = monthEnd(addMonths(lm, -1));
      r.months = [lm]; r.label = 'Last month'; r.period = monthLabel(lm);
    } else if (key === '7d') {
      r.from = addDays(now, -6); r.to = now; r.prevFrom = addDays(now, -13); r.prevTo = addDays(now, -7);
      r.months = [month]; r.label = 'Last 7 days'; r.period = 'the last 7 days';
    } else if (key === '3m') {
      var m0 = addMonths(month, -2);
      r.from = monthStart(m0); r.to = monthEnd(month); r.prevFrom = monthStart(addMonths(m0, -3)); r.prevTo = monthEnd(addMonths(m0, -1));
      r.months = [m0, addMonths(month, -1), month]; r.label = 'Last 3 months'; r.period = 'the last 3 months';
    } else if (key === 'year') {
      var y = month.slice(0, 4);
      r.from = y + '-01-01'; r.to = y + '-12-31'; r.prevFrom = (+y - 1) + '-01-01'; r.prevTo = (+y - 1) + '-12-31';
      r.months = monthsBetween(y + '-01', month); r.label = 'This year'; r.period = 'this year';
    } else {
      r.key = 'month';
      r.from = monthStart(month); r.to = monthEnd(month); r.prevFrom = monthStart(addMonths(month, -1)); r.prevTo = monthEnd(addMonths(month, -1));
      r.months = [month]; r.label = 'This month'; r.period = 'this month';
    }
    return r;
  }

  /* Planned vs spent across a list of months. Spending counts whole months,
     so a budget is always compared with what was spent in the same month. */
  function budgetTotals(currency, months) {
    var planned = 0, spent = 0;
    months.forEach(function (m) {
      budgets(currency, m).forEach(function (b) { planned += b.amountMinor; });
      spent += sum(transactions({ currency: currency, type: 'expense', from: monthStart(m), to: monthEnd(m) }));
    });
    return { planned: planned, spent: spent, remaining: planned - spent, pct: percent(spent, planned), has: planned > 0 };
  }

  /* One row per budget for a month, with how much of it has been used. */
  function budgetRows(currency, month) {
    var from = monthStart(month), to = monthEnd(month);
    var spentBy = {};
    byCategory(currency, 'expense', from, to).forEach(function (c) { spentBy[c.category] = c.total; });
    var list = budgets(currency, month).map(function (b) {
      var spent = spentBy[b.category] || 0;
      var pct = percent(spent, b.amountMinor);
      return { budget: b, spent: spent, remaining: b.amountMinor - spent, pct: pct, state: spent > b.amountMinor ? 'over' : pct >= 80 ? 'warn' : 'ok' };
    });
    var budgeted = {};
    list.forEach(function (r) { budgeted[r.budget.category] = 1; });
    var unbudgeted = Object.keys(spentBy).filter(function (c) { return !budgeted[c]; }).map(function (c) { return { category: c, spent: spentBy[c] }; })
      .sort(function (a, b) { return b.spent - a.spent; });
    return { rows: list, unbudgeted: unbudgeted };
  }

  /* "Within budget" / "Over budget" / "No budget" for an expense, judged on its own month. */
  function expenseBudgetState(t) {
    var b = findBudget(t.currency, monthOf(t.date), t.category);
    if (!b) return 'none';
    var spent = sum(transactions({ currency: t.currency, type: 'expense', category: t.category, from: monthStart(monthOf(t.date)), to: monthEnd(monthOf(t.date)) }));
    return spent > b.amountMinor ? 'over' : 'within';
  }

  function accountBalance(code) {
    var a = account(code);
    if (!a) return 0;
    var s = summary(code);
    return a.openingMinor + s.available;
  }

  /* Latest happenings (transactions and goal contributions), newest first. */
  function activity(currency, limit) {
    var items = transactions({ currency: currency }).map(function (t) {
      return { kind: t.type, date: t.date, createdAt: t.createdAt || 0, title: t.name, amountMinor: t.amountMinor, category: t.category };
    });
    contributionsIn(currency).forEach(function (c) {
      var g = goal(c.goalId);
      items.push({ kind: 'contribution', date: c.date, createdAt: c.createdAt || 0, title: g ? g.name : 'Savings goal', amountMinor: c.amountMinor });
    });
    items.sort(byNewest);
    return items.slice(0, limit || 6);
  }

  function counts() {
    return { transactions: state.transactions.length, budgets: state.budgets.length, goals: state.goals.length, contributions: state.contributions.length };
  }
  function hasData(currency) {
    return state.transactions.some(function (t) { return t.currency === currency; }) ||
      state.budgets.some(function (b) { return b.currency === currency; }) ||
      state.goals.some(function (g) { return g.currency === currency; });
  }
  function hasDemo() {
    return state.transactions.some(function (t) { return t.demo; }) || state.budgets.some(function (b) { return b.demo; }) || state.goals.some(function (g) { return g.demo; });
  }

  /* ------------------------------------------------------------------------
     Settings
     ------------------------------------------------------------------------ */
  function settings() { return JSON.parse(JSON.stringify(state.settings)); }
  function saveSettings(patch) {
    if (patch.profile) {
      var p = patch.profile, cur = state.settings.profile;
      state.settings.profile = {
        first: clip(p.first != null ? p.first : cur.first, 60),
        last: clip(p.last != null ? p.last : cur.last, 60),
        style: ['Personal', 'Household', 'Business'].indexOf(p.style) > -1 ? p.style : cur.style,
        note: clip(p.note != null ? p.note : cur.note, 500)
      };
    }
    if (typeof patch.compact === 'boolean') state.settings.compact = patch.compact;
    if (patch.notify) Object.keys(state.settings.notify).forEach(function (k) { if (typeof patch.notify[k] === 'boolean') state.settings.notify[k] = patch.notify[k]; });
    persist();
  }

  /* ------------------------------------------------------------------------
     Demo data: clearly tagged so it can be removed without touching real entries.
     Dates are relative to today, so it always looks current.
     ------------------------------------------------------------------------ */
  function loadDemo() {
    var now = today(), month = monthOf(now), nowDay = +now.slice(8);
    function on(monthsAgo, day) {
      var m = addMonths(month, -monthsAgo);
      var last = +monthEnd(m).slice(8);
      var d = Math.min(day, last);
      if (monthsAgo === 0) d = Math.min(d, nowDay);
      return m + '-' + pad(d);
    }
    function tx(code, type, minor, name, category, date) {
      state.transactions.push({ id: uid(), type: type, currency: code, amountMinor: minor, name: name, category: category, date: date, note: '', flagged: false, demo: true, createdAt: Date.now() + state.transactions.length });
    }
    function bud(code, m, category, major) {
      if (findBudget(code, m, category)) return;
      state.budgets.push({ id: uid(), currency: code, month: m, category: category, amountMinor: major * 100, note: '', demo: true });
    }
    function mkGoal(code, name, targetMajor, date) {
      var g = { id: uid(), currency: code, name: name, targetMinor: targetMajor * 100, targetDate: date, note: '', demo: true, createdAt: Date.now() + state.goals.length };
      state.goals.push(g);
      return g;
    }
    function contrib(g, major, date) {
      state.contributions.push({ id: uid(), goalId: g.id, amountMinor: major * 100, date: date, note: '', demo: true, createdAt: Date.now() + state.contributions.length });
    }

    if (hasAccount('NGN')) {
      for (var m = 0; m < 6; m++) {
        var wob = function (i, step) { return ((m * 7 + i * 13) % 5) * step; };
        tx('NGN', 'income', 450000 * 100, 'Monthly salary', 'Salary', on(m, 1));
        if (m % 3 !== 2) tx('NGN', 'income', (90000 + wob(1, 5000)) * 100, 'Brand design project', 'Freelance', on(m, 12));
        tx('NGN', 'income', (38000 + wob(2, 4000)) * 100, 'Shop sales', 'Business', on(m, 20));
        if (m === 0 || m === 3) tx('NGN', 'income', 20000 * 100, 'Birthday gift', 'Gift', on(m, 6));
        tx('NGN', 'expense', 180000 * 100, 'Rent', 'Housing & Rent', on(m, 1));
        tx('NGN', 'expense', (21000 + wob(3, 900)) * 100, 'Ikeja Electric', 'Utilities & Bills', on(m, 3));
        tx('NGN', 'expense', (7500 + wob(4, 250)) * 100, 'Mobile data', 'Airtime & Data', on(m, 8));
        tx('NGN', 'expense', (14500 + wob(5, 1200)) * 100, 'Market Square', 'Food & Groceries', on(m, 2));
        tx('NGN', 'expense', (17500 + wob(6, 1500)) * 100, 'Market Square', 'Food & Groceries', on(m, 9));
        tx('NGN', 'expense', (12000 + wob(7, 1100)) * 100, 'Shoprite', 'Food & Groceries', on(m, 16));
        tx('NGN', 'expense', (15500 + wob(8, 1300)) * 100, 'Market Square', 'Food & Groceries', on(m, 23));
        tx('NGN', 'expense', (9000 + wob(9, 800)) * 100, 'Uber', 'Transportation', on(m, 5));
        tx('NGN', 'expense', (14200 + wob(10, 700)) * 100, 'Uber', 'Transportation', on(m, 14));
        tx('NGN', 'expense', (8000 + wob(11, 600)) * 100, 'Fuel', 'Transportation', on(m, 21));
        tx('NGN', 'expense', (11000 + wob(12, 900)) * 100, 'Pharmacy', 'Health & Medical', on(m, 11));
        tx('NGN', 'expense', (16000 + wob(13, 1400)) * 100, 'Weekend dinner', 'Entertainment & Leisure', on(m, 18));
        tx('NGN', 'expense', (9500 + wob(14, 500)) * 100, 'Streaming and music', 'Subscriptions', on(m, 24));
        if (m % 2 === 0) tx('NGN', 'expense', 30000 * 100, 'Online course', 'Education', on(m, 13));
      }
      [month, addMonths(month, -1)].forEach(function (mm) {
        bud('NGN', mm, 'Housing & Rent', 180000); bud('NGN', mm, 'Food & Groceries', 80000); bud('NGN', mm, 'Transportation', 45000);
        bud('NGN', mm, 'Utilities & Bills', 55000); bud('NGN', mm, 'Entertainment & Leisure', 40000); bud('NGN', mm, 'Health & Medical', 15000);
      });
      var emergency = mkGoal('NGN', 'Emergency fund', 500000, '');
      var school = mkGoal('NGN', 'School fees', 350000, addMonths(month, 2) + '-15');
      var rent = mkGoal('NGN', 'Rent', 300000, addMonths(month, 3) + '-01');
      mkGoal('NGN', 'Travel', 150000, addMonths(month, 6) + '-30');
      for (var k = 5; k >= 0; k--) {
        contrib(emergency, 25000 + (k % 3) * 5000, on(k, 4));
        if (k < 4) contrib(school, 30000, on(k, 7));
        if (k < 3) contrib(rent, 25000, on(k, 10));
      }
    }
    var small = { USD: [['Freelance project', 'Freelance', 2400], ['Cloud storage', 'Subscriptions', 20], ['Online course', 'Education', 65], ['Groceries', 'Food & Groceries', 140], ['Rideshare', 'Transportation', 38]],
                  GBP: [['Remote contract', 'Freelance', 1200], ['Mobile plan', 'Airtime & Data', 28], ['Book purchase', 'Education', 18], ['Groceries', 'Food & Groceries', 64], ['Train ticket', 'Transportation', 22]],
                  EUR: [['Design work', 'Freelance', 1500], ['Travel pass', 'Transportation', 45], ['Groceries', 'Food & Groceries', 92], ['Internet', 'Airtime & Data', 30], ['Cinema', 'Entertainment & Leisure', 14]] };
    Object.keys(small).forEach(function (code) {
      if (!hasAccount(code)) return;
      small[code].forEach(function (row, i) {
        for (var mm = 0; mm < 3; mm++) tx(code, i === 0 ? 'income' : 'expense', Math.round(row[2] * (1 + ((mm + i) % 3) * 0.05)) * 100, row[0], row[1], on(mm, 3 + i * 5));
      });
      bud(code, month, 'Food & Groceries', 300); bud(code, month, 'Transportation', 120);
      var g = mkGoal(code, 'Savings pot', 2000, '');
      contrib(g, 150, on(1, 5)); contrib(g, 200, on(0, 3));
    });
    persist();
  }
  function clearDemo() {
    state.transactions = state.transactions.filter(function (t) { return !t.demo; });
    state.budgets = state.budgets.filter(function (b) { return !b.demo; });
    var gone = {};
    state.goals.forEach(function (g) { if (g.demo) gone[g.id] = 1; });
    state.goals = state.goals.filter(function (g) { return !g.demo; });
    state.contributions = state.contributions.filter(function (c) { return !c.demo && !gone[c.goalId]; });
    persist();
  }
  function clearAll() {
    var keep = state.accounts, s = state.settings;
    state = emptyState();
    state.accounts = keep; state.settings = s;
    persist();
  }

  /* ------------------------------------------------------------------------
     Export / import
     ------------------------------------------------------------------------ */
  /* CSV that opens cleanly in Excel, and cannot run formulas: cells that
     start with = + - @ are prefixed with an apostrophe. */
  function csv(columns, rows) {
    function cell(v) {
      var s = v == null ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    var lines = [columns.map(function (c) { return cell(c.label); }).join(',')];
    rows.forEach(function (r) { lines.push(columns.map(function (c) { return cell(c.value(r)); }).join(',')); });
    return '﻿' + lines.join('\r\n');
  }
  function transactionsCsv(list) {
    return csv([
      { label: 'Date', value: function (t) { return t.date; } },
      { label: 'Type', value: function (t) { return t.type; } },
      { label: 'Description', value: function (t) { return t.name; } },
      { label: 'Category', value: function (t) { return t.category; } },
      { label: 'Currency', value: function (t) { return t.currency; } },
      { label: 'Amount', value: function (t) { return decimal(t.amountMinor); } },
      { label: 'Note', value: function (t) { return t.note; } }
    ], list);
  }
  function exportJson() { return JSON.stringify({ app: 'SikaSmart', exportedAt: new Date().toISOString(), data: state }, null, 2); }
  function importJson(text) {
    var parsed;
    try { parsed = JSON.parse(text); } catch (e) { return { ok: false, error: 'That file is not a valid SikaSmart backup.' }; }
    var data = parsed && parsed.app === 'SikaSmart' && parsed.data ? parsed.data : null;
    if (!data) return { ok: false, error: 'That file is not a SikaSmart backup.' };
    var next = clean(data);
    /* Give every record a new id: a backup can then never clash with rows already in the database. */
    var idMap = {};
    next.goals.forEach(function (g) { var n = uid(); idMap[g.id] = n; g.id = n; });
    next.accounts.forEach(function (r) { r.id = uid(); });
    next.transactions.forEach(function (r) { r.id = uid(); });
    next.budgets.forEach(function (r) { r.id = uid(); });
    next.contributions.forEach(function (c) { c.id = uid(); c.goalId = idMap[c.goalId]; });
    state = next;
    ensureAccounts();
    /* Records in a currency without an account would be invisible: add the account. */
    var codes = {};
    state.transactions.forEach(function (t) { codes[t.currency] = 1; });
    state.budgets.forEach(function (b) { codes[b.currency] = 1; });
    state.goals.forEach(function (g) { codes[g.currency] = 1; });
    Object.keys(codes).forEach(function (code) {
      if (!hasAccount(code)) state.accounts.push({ id: uid(), currency: code, name: CURRENCIES[code].name, openingMinor: 0, primary: false });
    });
    persist();
    return { ok: true, counts: counts() };
  }

  var ready = start();

  root.SikaStore = {
    currencies: CURRENCIES, currencyOrder: CURRENCY_ORDER, ranges: RANGES,
    persistent: function () { return persistent; }, settingsSynced: function () { return remoteSettings; },
    onChange: onChange, reload: reloadFromServer, sessionEmail: sessionEmail,
    /* saving to the database */
    ready: ready, flush: flush, hasPending: hasPending, onSync: onSync, syncStatus: function () { return syncState; },
    /* formatting + dates */
    money: money, moneyShort: moneyShort, decimal: decimal, parseAmount: parseAmount, percent: percent, symbol: symbol,
    today: today, monthOf: monthOf, addMonths: addMonths, addDays: addDays, monthLabel: monthLabel, monthStart: monthStart, monthEnd: monthEnd, isDate: isDate, isMonth: isMonth, toDate: toDate, range: range,
    /* accounts */
    accounts: accounts, account: account, hasAccount: hasAccount, primaryCurrency: primaryCurrency, activeCurrency: activeCurrency, setActiveCurrency: setActiveCurrency,
    addAccount: addAccount, updateAccount: updateAccount, removeAccount: removeAccount, accountBalance: accountBalance,
    /* categories */
    categories: categories, customCategories: customCategories, addCategory: addCategory, removeCategory: removeCategory, categoryUse: categoryUse,
    /* transactions */
    transactions: transactions, transaction: transaction, addTransaction: addTransaction, updateTransaction: updateTransaction, removeTransactions: removeTransactions, setTransactions: setTransactions,
    /* budgets */
    budgets: budgets, budget: budget, saveBudget: saveBudget, removeBudget: removeBudget, copyBudgets: copyBudgets, budgetRows: budgetRows, budgetTotals: budgetTotals, expenseBudgetState: expenseBudgetState,
    /* goals */
    goals: goals, goal: goal, addGoal: addGoal, updateGoal: updateGoal, removeGoal: removeGoal, contributions: contributions, addContribution: addContribution, removeContribution: removeContribution, goalProgress: goalProgress,
    /* calculations */
    summary: summary, byCategory: byCategory, monthlySeries: monthlySeries, activity: activity, hasData: hasData, hasDemo: hasDemo, counts: counts,
    /* settings, demo, export */
    settings: settings, saveSettings: saveSettings, loadDemo: loadDemo, clearDemo: clearDemo, clearAll: clearAll,
    transactionsCsv: transactionsCsv, exportJson: exportJson, importJson: importJson
  };
})(window);
