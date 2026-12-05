/* ==========================================================================
   SIKASMART — notifications.js
   The bell. It works out real alerts from the person's budgets, spending and
   goals (nothing is stored for the alerts themselves), shows them in a small
   panel under the bell, and obeys the switches in Settings → Notifications.

   Alert types (and the Settings switch that controls each):
     budget   · a budget is 80% or more used, but not yet reached
     alerts   · spending in a category has reached or passed its budget
     goals    · a savings goal is due soon, past its date, or has had no savings for 30 days
     unusual  · a category is at least double its usual monthly spending
   The "weekly" switch is for the weekly summary email, so it is not used here.

   What has been read or dismissed is kept in the notification_log table
   (database/sikasmart-step6-notification-log.sql), so it follows the person
   to any device. If that table has not been created yet, it is kept in this
   browser instead.
   ========================================================================== */

(function (root) {
  'use strict';

  var S = root.SikaStore, U = root.SikaUI;
  if (!S || !U) return;
  var doc = root.document;
  var esc = U.esc;

  var WARN_AT = 80;          // % of a budget that counts as "nearly used up"
  var GOAL_SOON_DAYS = 30;   // a goal due within this many days is worth a look
  var GOAL_IDLE_DAYS = 30;   // no savings added for this long = review
  var UNUSUAL_FACTOR = 2;    // this month vs the usual monthly spending
  var UNUSUAL_FLOOR = { NGN: 500000, USD: 5000, GBP: 5000, EUR: 5000 }; // minor units: ignore small amounts
  var KEEP_DAYS = 120;       // old log rows are tidied away after this long

  var bell = null, panel = null, opener = null;
  var alerts = [];
  var known = {};            // alert_key -> { read: bool, dismissed: bool }
  var remote = false;        // true when the notification_log table is in use
  var sb = null, authId = null;
  var loaded = false;

  /* ------------------------------------------------------------------------
     Working out the alerts
     ------------------------------------------------------------------------ */
  function daysBetween(fromStr, toStr) {
    return Math.round((S.toDate(toStr) - S.toDate(fromStr)) / 86400000);
  }

  function computeAlerts() {
    var out = [];
    var on = S.settings().notify;
    var now = S.today(), month = S.monthOf(now);

    S.accounts().forEach(function (acct) {
      var cur = acct.currency;

      /* Budgets: nearly used up, and reached / over the limit. */
      if (on.budget || on.alerts) {
        S.budgetRows(cur, month).rows.forEach(function (r) {
          var b = r.budget, cat = b.category;
          if (b.amountMinor <= 0) return;
          if (r.spent >= b.amountMinor) {
            if (!on.alerts) return;
            var over = r.spent - b.amountMinor;
            out.push({
              key: 'b:' + month + ':' + cur + ':' + cat + ':over', kind: 'alerts', level: 'err', href: 'budgets.html',
              title: cat + (over > 0 ? ' is over budget' : ' has reached its budget'),
              text: over > 0
                ? S.money(r.spent, cur) + ' spent of ' + S.money(b.amountMinor, cur) + ' this month, ' + S.money(over, cur) + ' over.'
                : S.money(r.spent, cur) + ' spent of ' + S.money(b.amountMinor, cur) + ' this month. Nothing is left.'
            });
          } else if (r.pct >= WARN_AT) {
            if (!on.budget) return;
            out.push({
              key: 'b:' + month + ':' + cur + ':' + cat + ':warn', kind: 'budget', level: 'warn', href: 'budgets.html',
              title: cat + ' budget is ' + r.pct + '% used',
              text: S.money(r.remaining, cur) + ' left of ' + S.money(b.amountMinor, cur) + ' this month.'
            });
          }
        });
      }

      /* Unusual spending: this month is at least double the usual month. */
      if (on.unusual) {
        var prior = [1, 2, 3].map(function (k) {
          var m = S.addMonths(month, -k), map = {};
          S.byCategory(cur, 'expense', S.monthStart(m), S.monthEnd(m)).forEach(function (c) { map[c.category] = c.total; });
          return map;
        });
        S.byCategory(cur, 'expense', S.monthStart(month), S.monthEnd(month)).forEach(function (c) {
          var total = 0, withSpend = 0;
          prior.forEach(function (map) { if (map[c.category] > 0) { total += map[c.category]; withSpend++; } });
          if (withSpend < 2) return;                       // not enough history to call anything unusual
          var usual = Math.round(total / 3);
          if (c.total >= usual * UNUSUAL_FACTOR && c.total - usual >= (UNUSUAL_FLOOR[cur] || 5000)) {
            out.push({
              key: 'u:' + month + ':' + cur + ':' + c.category, kind: 'unusual', level: 'warn', href: 'expenses.html',
              title: c.category + ' spending is higher than usual',
              text: S.money(c.total, cur) + ' this month, against about ' + S.money(usual, cur) + ' in a usual month.'
            });
          }
        });
      }

      /* Savings goals worth a look. One alert per goal, most important first. */
      if (on.goals) {
        S.goals(cur).forEach(function (g) {
          var p = S.goalProgress(g);
          if (p.done) return;
          var left = S.money(p.remaining, cur) + ' still to save (' + p.pct + '% done).';
          var gap = g.targetDate ? daysBetween(now, g.targetDate) : null;
          if (gap !== null && gap < 0) {
            out.push({ key: 'g:' + g.id + ':late:' + g.targetDate, kind: 'goals', level: 'err', href: 'goals.html',
              title: g.name + ' is past its target date', text: left });
            return;
          }
          if (gap !== null && gap <= GOAL_SOON_DAYS) {
            out.push({ key: 'g:' + g.id + ':soon:' + g.targetDate, kind: 'goals', level: 'warn', href: 'goals.html',
              title: g.name + (gap === 0 ? ' is due today' : ' is due in ' + gap + (gap === 1 ? ' day' : ' days')), text: left });
            return;
          }
          var list = S.contributions(g.id), last = list.length ? list[0].date : '';
          var since = last ? daysBetween(last, now) : (g.createdAt ? Math.floor((Date.now() - g.createdAt) / 86400000) : 0);
          if (since >= GOAL_IDLE_DAYS) {
            out.push({ key: 'g:' + g.id + ':idle:' + (last || 'none'), kind: 'goals', level: 'info', href: 'goals.html',
              title: 'Time to review ' + g.name,
              text: (last ? 'Nothing saved for ' + since + ' days. ' : 'Nothing saved yet. ') + left });
          }
        });
      }
    });

    var rank = { err: 0, warn: 1, info: 2 };
    out.sort(function (a, b) { return (rank[a.level] - rank[b.level]) || (a.key < b.key ? -1 : 1); });
    return out;
  }

  /* ------------------------------------------------------------------------
     Remembering what was read or dismissed
     ------------------------------------------------------------------------ */
  function localKey() { return 'sikasmart:notif:' + (S.sessionEmail() || authId || 'guest'); }
  function readLocal() {
    try { var v = JSON.parse(localStorage.getItem(localKey()) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; }
  }
  function writeLocal() {
    try { localStorage.setItem(localKey(), JSON.stringify(known)); } catch (e) {}
  }
  function isMissingTable(e) {
    return !!e && (e.code === '42P01' || e.code === 'PGRST205' || e.code === 'PGRST200' || /schema cache|does not exist/i.test(String(e.message || '')));
  }

  function loadState() {
    sb = root.SikaSupabase;
    var done = function () { loaded = true; refresh(); };
    if (!sb) { known = readLocal(); done(); return; }
    sb.auth.getSession().then(function (res) {
      var session = res && res.data && res.data.session;
      authId = session ? session.user.id : null;
      return sb.from('notification_log').select('alert_key,read_at,dismissed_at').limit(2000);
    }).then(function (res) {
      if (res.error) {
        if (!isMissingTable(res.error) && root.console) console.error('notifications:', res.error.message);
        remote = false; known = readLocal();
      } else {
        remote = true; known = {};
        (res.data || []).forEach(function (r) { known[r.alert_key] = { read: !!r.read_at, dismissed: !!r.dismissed_at }; });
        tidy();
      }
      done();
    }, function () { remote = false; known = readLocal(); done(); });
  }

  /* Best effort: remove log rows older than KEEP_DAYS. Month-based keys mean old rows never matter again. */
  function tidy() {
    if (!remote || !authId) return;
    var cutoff = new Date(Date.now() - KEEP_DAYS * 86400000).toISOString();
    try { sb.from('notification_log').delete().lt('created_at', cutoff).then(function () {}, function () {}); } catch (e) {}
  }

  /* field: 'read_at' or 'dismissed_at'. Updates the screen at once, then saves. */
  function mark(list, field) {
    var flag = field === 'read_at' ? 'read' : 'dismissed';
    var rows = [];
    list.forEach(function (a) {
      var k = known[a.key] || (known[a.key] = { read: false, dismissed: false });
      if (k[flag]) return;
      k[flag] = true;
      var row = { user_id: authId, alert_key: a.key, kind: a.kind };
      row[field] = new Date().toISOString();
      rows.push(row);
    });
    if (!rows.length) return;
    if (!remote || !authId) { writeLocal(); return; }
    sb.from('notification_log').upsert(rows, { onConflict: 'user_id,alert_key' }).then(function (res) {
      if (res.error) {
        if (root.console) console.error('notifications:', res.error.message);
        /* Keep it on this browser so it does not pop back up. */
        remote = false; writeLocal();
      }
    }, function () { remote = false; writeLocal(); });
  }

  /* ------------------------------------------------------------------------
     The bell and its panel
     ------------------------------------------------------------------------ */
  function visible() { return alerts.filter(function (a) { return !(known[a.key] && known[a.key].dismissed); }); }
  function unread() { return visible().filter(function (a) { return !(known[a.key] && known[a.key].read); }); }

  function updateBell() {
    if (!bell) return;
    var n = unread().length;
    if (n) { bell.setAttribute('data-unread', String(n)); bell.setAttribute('data-badge', n > 9 ? '9+' : String(n)); }
    else { bell.removeAttribute('data-unread'); bell.removeAttribute('data-badge'); }
    bell.setAttribute('aria-label', n ? 'Notifications, ' + n + ' new' : 'Notifications');
  }

  var ICONS = {
    err: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5h.01"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9.5v4M12 17h.01"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>'
  };

  function allOff() {
    var n = S.settings().notify;
    return !(n.budget || n.alerts || n.goals || n.unusual);
  }

  function panelHtml() {
    var list = visible();
    var html = '<div class="notif__head"><h2 id="notif-title">Notifications</h2>' +
      (list.length ? '<button class="btn btn--quiet btn--sm" type="button" data-notif="clear">Clear all</button>' : '') + '</div>';
    if (!loaded) {
      html += '<p class="notif__empty">Loading…</p>';
    } else if (!list.length) {
      html += '<p class="notif__empty">' + (allOff()
        ? 'All alerts are switched off. You can turn them on in Settings.'
        : 'You are all caught up. Alerts show here when a budget is nearly used up, a category goes over its limit, or a goal needs a look.') + '</p>';
    } else {
      html += '<ul class="notif__list">' + list.map(function (a) {
        var fresh = !(known[a.key] && known[a.key].read) || a._fresh;
        return '<li class="notif__item notif__item--' + a.level + (fresh ? ' is-new' : '') + '">' +
          '<span class="notif__icon">' + ICONS[a.level] + '</span>' +
          '<div class="notif__body"><a class="notif__title" href="' + esc(a.href) + '">' + esc(a.title) + '</a><p class="notif__text">' + esc(a.text) + '</p></div>' +
          '<button class="notif__x" type="button" data-notif="dismiss" data-key="' + esc(a.key) + '" aria-label="Dismiss: ' + esc(a.title) + '">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></li>';
      }).join('') + '</ul>';
    }
    html += '<div class="notif__foot"><a href="settings.html">Notification settings</a></div>';
    return html;
  }

  function isOpen() { return !!panel && !panel.hidden; }

  function place() {
    if (!panel || !bell) return;
    var r = bell.getBoundingClientRect();
    panel.style.top = Math.round(r.bottom + 8) + 'px';
    panel.style.right = Math.max(12, Math.round(root.innerWidth - r.right)) + 'px';
  }

  function render() {
    if (isOpen()) {
      var focusKey = doc.activeElement && doc.activeElement.getAttribute && doc.activeElement.getAttribute('data-key');
      var hadFocusInside = panel.contains(doc.activeElement);
      panel.innerHTML = panelHtml();
      if (hadFocusInside) {
        var again = focusKey ? panel.querySelector('[data-key="' + focusKey.replace(/"/g, '\\"') + '"]') : null;
        (again || panel.querySelector('.notif__title') || panel).focus();
      }
    }
  }

  function openPanel() {
    if (!panel) return;
    opener = doc.activeElement;
    /* Show what is new now, then mark it as read. */
    visible().forEach(function (a) { a._fresh = !(known[a.key] && known[a.key].read); });
    panel.innerHTML = panelHtml();
    panel.hidden = false;
    place();
    bell.setAttribute('aria-expanded', 'true');
    panel.focus();
    mark(visible(), 'read_at');
    updateBell();
  }

  function closePanel(returnFocus) {
    if (!isOpen()) return;
    panel.hidden = true;
    bell.setAttribute('aria-expanded', 'false');
    alerts.forEach(function (a) { delete a._fresh; });
    if (returnFocus && bell) bell.focus();
  }

  function refresh() {
    var fresh = {};
    alerts.forEach(function (a) { if (a._fresh) fresh[a.key] = true; });
    alerts = computeAlerts();
    alerts.forEach(function (a) { if (fresh[a.key]) a._fresh = true; });
    /* Alerts that appear while the panel is open count as read straight away. */
    if (isOpen()) mark(visible(), 'read_at');
    updateBell();
    render();
  }

  function build() {
    bell = doc.querySelector('.bell');
    if (!bell) return;
    bell.removeAttribute('data-toast');
    bell.setAttribute('aria-haspopup', 'dialog');
    bell.setAttribute('aria-expanded', 'false');
    bell.setAttribute('aria-controls', 'notif-panel');

    panel = doc.createElement('div');
    panel.id = 'notif-panel';
    panel.className = 'notif panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-labelledby', 'notif-title');
    panel.tabIndex = -1;
    panel.hidden = true;
    doc.body.appendChild(panel);

    bell.addEventListener('click', function (e) {
      e.stopPropagation();
      if (isOpen()) closePanel(false); else openPanel();
    });
    panel.addEventListener('click', function (e) {
      var btn = e.target.closest && e.target.closest('[data-notif]');
      if (!btn) { if (e.target.closest && e.target.closest('a[href]')) closePanel(false); return; }
      if (btn.dataset.notif === 'dismiss') {
        mark(alerts.filter(function (a) { return a.key === btn.dataset.key; }), 'dismissed_at');
      } else if (btn.dataset.notif === 'clear') {
        mark(visible(), 'dismissed_at');
      }
      updateBell(); render();
    });
    doc.addEventListener('click', function (e) {
      /* A button inside the panel may already be gone (a dismissed alert is re-drawn), so ignore those. */
      if (isOpen() && doc.documentElement.contains(e.target) && !panel.contains(e.target) && !bell.contains(e.target)) closePanel(false);
    });
    doc.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !isOpen()) return;
      if (doc.querySelector('.entry-modal[data-open="true"], .palette[data-open="true"]')) return;
      e.preventDefault(); closePanel(true);
    });
    root.addEventListener('resize', place);
    root.addEventListener('scroll', function () { if (isOpen()) place(); }, { passive: true });
  }

  function init() {
    build();
    if (!bell) return;
    alerts = computeAlerts();
    updateBell();
    S.onChange(function () { if (loaded) refresh(); });
    loadState();
  }

  doc.addEventListener('DOMContentLoaded', function () { S.ready.then(function (ok) { if (ok) init(); }); });

  /* Handy for tests and for the email step later: the same calculation, on demand. */
  root.SikaNotifications = { compute: computeAlerts };
})(window);
