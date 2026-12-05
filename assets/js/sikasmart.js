/* ==========================================================================
   SIKASMART — sikasmart.js
   Shell + shared UI for the budgeting screens:
   navigation state, account chip, quick-add actions and shortcuts,
   modal / drawer / confirm dialogs, and the forms that save to SikaStore.
   The screens themselves live in views.js.
   ========================================================================== */

(function (root) {
  'use strict';

  var S = root.SikaStore;
  var doc = document;

  /* ------------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------------ */
  var ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return ESCAPES[c]; }); }
  function $(selector, scope) { return (scope || doc).querySelector(selector); }
  function $$(selector, scope) { return Array.prototype.slice.call((scope || doc).querySelectorAll(selector)); }
  function toast(message) { if (root.SikaSmart && root.SikaSmart.toast) root.SikaSmart.toast(message); }
  function pageName() { var p = location.pathname.split('/').pop() || 'index.html'; return /\.html$/i.test(p) ? p : p + '.html'; }

  var ICON = {
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 20h16"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    dots: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m20 6-11 11-5-5"/></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8v5"/><path d="M12 17h.01"/><circle cx="12" cy="12" r="9"/></svg>',
    arrowUp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>',
    arrowDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"/><path d="m5 12 7 7 7-7"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'
  };

  /* "Today", "Yesterday", "3 Nov", or "3 Nov 2025" for another year. */
  function dayLabel(date) {
    var now = S.today();
    if (date === now) return 'Today';
    if (date === S.addDays(now, -1)) return 'Yesterday';
    var p = date.split('-');
    var text = (+p[2]) + ' ' + S.monthLabel(p[0] + '-' + p[1], true);
    return p[0] === now.slice(0, 4) ? text : text + ' ' + p[0];
  }

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: (mime || 'text/plain') + (typeof text === 'string' ? ';charset=utf-8' : '') });
    var url = URL.createObjectURL(blob);
    var link = doc.createElement('a');
    link.href = url; link.download = filename;
    doc.body.appendChild(link); link.click(); link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function readSession() {
    try { var s = JSON.parse(localStorage.getItem('sikasmart-session')); return s && s.email ? s : null; } catch (e) { return null; }
  }
  function signOut() {
    function leave() {
      try { localStorage.removeItem('sikasmart-session'); } catch (e) {}
      if (root.SikaAvatar) root.SikaAvatar.clearCache();
      location.href = 'login.html';
    }
    /* Save what is waiting first, then end the Supabase sign-in on the server too. */
    Promise.resolve(S.flush ? S.flush() : null).then(function () {
      if (S.hasPending && S.hasPending() && !root.confirm('Some of your latest changes are not saved yet. Sign out anyway?')) return;
      var sb = root.SikaSupabase;
      return (sb ? sb.auth.signOut() : Promise.resolve()).then(leave, leave);
    });
  }

  /* ------------------------------------------------------------------------
     Focus handling shared by dialogs
     ------------------------------------------------------------------------ */
  var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function trapTab(container, event) {
    if (event.key !== 'Tab') return;
    var nodes = $$(FOCUSABLE, container).filter(function (n) { return n.offsetParent !== null || n === doc.activeElement; });
    if (!nodes.length) return;
    var first = nodes[0], last = nodes[nodes.length - 1];
    if (event.shiftKey && doc.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && doc.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  /* Return focus to what opened the dialog; if a re-render replaced it,
     fall back to the page heading so keyboard users never get lost. */
  function restoreFocus(opener) {
    if (opener && doc.contains(opener) && opener.focus) { opener.focus(); return; }
    var heading = $('.pagehead h1');
    if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }); }
  }

  /* ------------------------------------------------------------------------
     Modal
     ------------------------------------------------------------------------ */
  var modalEl = null, modalOpener = null;

  function openModal(options) {
    closeModal(true);
    modalOpener = doc.activeElement;
    var modal = doc.createElement('div');
    modal.className = 'entry-modal'; modal.dataset.open = 'false';
    modal.innerHTML = '<div class="entry-modal__card panel" role="dialog" aria-modal="true" aria-labelledby="modal-title"' + (options.small ? ' style="width:min(440px,100%)"' : '') + '>' +
      '<div class="entry-modal__head"><div><h2 id="modal-title">' + esc(options.title) + '</h2>' + (options.sub ? '<p class="sechead__meta">' + esc(options.sub) + '</p>' : '') + '</div>' +
      '<button class="btn btn--icon" type="button" data-modal-close aria-label="Close">' + ICON.close + '</button></div>' +
      '<div data-modal-body>' + options.body + '</div></div>';
    doc.body.appendChild(modal);
    modalEl = modal;
    modal.addEventListener('click', function (event) { if (event.target === modal) closeModal(); });
    modal.addEventListener('keydown', function (event) { trapTab(modal, event); });
    $$('[data-modal-close]', modal).forEach(function (b) { b.addEventListener('click', function () { closeModal(); }); });
    requestAnimationFrame(function () {
      modal.dataset.open = 'true';
      var start = options.focus ? $(options.focus, modal) : $('input:not([disabled]), select:not([disabled]), textarea', modal);
      var target = start || $('button', modal);
      /* The form fades in, and a hidden element cannot take focus yet, so
         keep trying for a moment until it does. */
      var tries = 0;
      (function attempt() {
        target.focus();
        if (doc.activeElement !== target && modal.isConnected && tries++ < 8) setTimeout(attempt, 30);
      })();
    });
    return modal;
  }

  function closeModal(immediate) {
    var modal = modalEl;
    if (!modal) return;
    modalEl = null;
    modal.dataset.open = 'false';
    if (immediate) modal.remove(); else setTimeout(function () { modal.remove(); }, 180);
    if (!immediate) restoreFocus(modalOpener);
  }

  function confirmBox(options, onYes) {
    var modal = openModal({
      title: options.title, small: true, focus: '[data-modal-close].btn--ghost',
      body: '<p style="font-size:var(--text-sm);color:var(--fg-soft);line-height:1.6">' + esc(options.message) + '</p>' +
        '<div style="display:flex;justify-content:flex-end;gap:var(--s-2);margin-top:var(--s-5)"><button class="btn btn--ghost" type="button" data-modal-close>Cancel</button>' +
        '<button class="btn ' + (options.danger ? 'btn--danger' : 'btn--primary') + '" type="button" data-confirm>' + esc(options.confirm || 'Confirm') + '</button></div>'
    });
    $('[data-confirm]', modal).addEventListener('click', function () { closeModal(); onYes(); });
  }

  /* ------------------------------------------------------------------------
     Drawer (slide-over detail)
     ------------------------------------------------------------------------ */
  var drawerEl = null, drawerScrim = null, drawerOpener = null;

  function openDrawer(options) {
    closeDrawer(true);
    drawerOpener = doc.activeElement;
    var scrim = doc.createElement('div');
    scrim.className = 'scrim'; scrim.dataset.open = 'false'; scrim.setAttribute('aria-hidden', 'true');
    var drawer = doc.createElement('aside');
    drawer.className = 'drawer'; drawer.dataset.open = 'false';
    drawer.setAttribute('role', 'dialog'); drawer.setAttribute('aria-modal', 'true'); drawer.setAttribute('aria-label', options.label || options.title);
    drawer.innerHTML = '<div class="drawer__head"><div class="person__meta"><span class="person__name">' + esc(options.title) + '</span>' + (options.sub ? '<span class="person__sub">' + esc(options.sub) + '</span>' : '') + '</div>' +
      '<button class="btn btn--icon" type="button" data-drawer-close aria-label="Close panel">' + ICON.close + '</button></div>' +
      '<div class="drawer__body">' + options.body + '</div>' +
      (options.foot ? '<div class="drawer__foot">' + options.foot + '</div>' : '');
    doc.body.appendChild(scrim); doc.body.appendChild(drawer);
    drawerEl = drawer; drawerScrim = scrim;
    scrim.addEventListener('click', function () { closeDrawer(); });
    drawer.addEventListener('keydown', function (event) { trapTab(drawer, event); });
    $$('[data-drawer-close]', drawer).forEach(function (b) { b.addEventListener('click', function () { closeDrawer(); }); });
    if (options.onMount) options.onMount(drawer);
    requestAnimationFrame(function () {
      drawer.dataset.open = 'true'; scrim.dataset.open = 'true';
      var close = $('[data-drawer-close]', drawer); if (close) close.focus();
    });
    return drawer;
  }

  function closeDrawer(immediate) {
    var drawer = drawerEl, scrim = drawerScrim;
    if (!drawer) return;
    drawerEl = null; drawerScrim = null;
    drawer.dataset.open = 'false'; scrim.dataset.open = 'false';
    if (immediate) { drawer.remove(); scrim.remove(); }
    else { setTimeout(function () { drawer.remove(); scrim.remove(); }, 240); restoreFocus(drawerOpener); }
  }

  /* ------------------------------------------------------------------------
     Forms
     ------------------------------------------------------------------------ */
  function amountText(minor) { var t = S.decimal(minor); return t.replace(/\.00$/, ''); }

  function fieldHtml(f) {
    var id = 'f-' + f.name, errId = id + '-err';
    var hint = f.hint ? '<span class="hint" id="' + id + '-hint">' + esc(f.hint) + '</span>' : '';
    var describedby = (f.hint ? id + '-hint ' : '') + errId;
    var label = esc(f.label) + (f.optional ? ' <span class="muted">optional</span>' : '');
    var attrs = ' id="' + id + '" name="' + f.name + '" aria-describedby="' + describedby + '"' + (f.optional ? '' : ' aria-required="true"') + (f.disabled ? ' disabled' : '');
    var control;
    if (f.type === 'select') {
      control = '<select class="select"' + attrs + '>' + f.options.map(function (o) {
        return '<option value="' + esc(o.value) + '"' + (String(o.value) === String(f.value) ? ' selected' : '') + '>' + esc(o.label) + '</option>';
      }).join('') + '</select>';
    } else if (f.type === 'textarea') {
      control = '<textarea class="textarea" rows="2" maxlength="300"' + attrs + ' placeholder="' + esc(f.placeholder || '') + '">' + esc(f.value || '') + '</textarea>';
    } else {
      control = '<input class="input" type="' + (f.type === 'amount' ? 'text' : f.type) + '"' + (f.type === 'amount' ? ' inputmode="decimal" autocomplete="off"' : '') + attrs +
        ' value="' + esc(f.value || '') + '" placeholder="' + esc(f.placeholder || '') + '"' + (f.maxlength ? ' maxlength="' + f.maxlength + '"' : '') + ' />';
    }
    return '<div class="field"><label for="' + id + '">' + label + '</label>' + control + hint + '<span class="field__error" id="' + errId + '" role="alert"></span></div>';
  }

  function clearErrors(form) {
    $$('.field__error', form).forEach(function (n) { n.textContent = ''; });
    $$('[aria-invalid]', form).forEach(function (n) { n.removeAttribute('aria-invalid'); });
    var message = $('[data-form-message]', form);
    if (message) { message.hidden = true; message.textContent = ''; }
  }
  function showErrors(form, errors) {
    var first = null;
    Object.keys(errors).forEach(function (name) {
      var input = form.elements[name], slot = $('#f-' + name + '-err', form);
      if (input && slot) {
        slot.textContent = errors[name];
        input.setAttribute('aria-invalid', 'true');
        if (!first) first = input;
      } else {
        var message = $('[data-form-message]', form);
        message.hidden = false; message.textContent = errors[name];
      }
    });
    if (first) first.focus();
  }

  function currencyOptions(onlyMissing) {
    var have = {};
    S.accounts().forEach(function (a) { have[a.currency] = 1; });
    return S.currencyOrder.filter(function (c) { return onlyMissing ? !have[c] : have[c]; })
      .map(function (c) { return { value: c, label: c + ' — ' + S.currencies[c].name }; });
  }
  /* A select, not <input type="month">: Safari and Firefox on desktop do not render that one. */
  function monthOptions(selected) {
    var now = S.monthOf(S.today()), list = [];
    for (var i = -6; i <= 6; i++) list.push(S.addMonths(now, i));
    if (selected && list.indexOf(selected) === -1) { list.push(selected); list.sort(); }
    return list.map(function (m) { return { value: m, label: S.monthLabel(m) }; });
  }
  function categoryOptions(kind, current) {
    var list = S.categories(kind).slice();
    if (current && list.indexOf(current) === -1) list.push(current);
    return list.map(function (c) { return { value: c, label: c }; });
  }

  /* Each form is described once: its fields, how to save, and what to say afterwards. */
  function formSpec(kind, options) {
    options = options || {};
    var editing = !!options.id;
    var currency = options.currency || S.activeCurrency();
    var spec;

    if (kind === 'income' || kind === 'expense' || kind === 'transaction') {
      var rec = editing ? S.transaction(options.id) : null;
      if (editing && !rec) return null;
      var type = rec ? rec.type : (kind === 'transaction' ? 'expense' : kind);
      var isIncome = type === 'income';
      spec = {
        title: editing ? (isIncome ? 'Edit income' : 'Edit expense') : (kind === 'transaction' ? 'Add transaction' : isIncome ? 'Add income' : 'Add expense'),
        sub: 'Saved to your account. Each currency is kept separate.',
        submit: editing ? 'Save changes' : (kind === 'transaction' ? 'Save transaction' : isIncome ? 'Save income' : 'Save expense'),
        fields: [].concat(
          kind === 'transaction' && !editing ? [{ name: 'type', label: 'Type', type: 'select', value: 'expense', options: [{ value: 'expense', label: 'Expense — money you spent' }, { value: 'income', label: 'Income — money you received' }] }] : [],
          [
            { name: 'amount', label: 'Amount', type: 'amount', placeholder: '0.00', value: rec ? amountText(rec.amountMinor) : '' },
            { name: 'currency', label: 'Currency', type: 'select', value: rec ? rec.currency : currency, options: currencyOptions() },
            { name: 'name', label: isIncome ? 'Income source' : 'Merchant or description', type: 'text', maxlength: 80, placeholder: isIncome ? 'For example: Salary' : 'For example: Market Square', value: rec ? rec.name : '' },
            { name: 'category', label: 'Category', type: 'select', value: rec ? rec.category : (isIncome ? 'Salary' : 'Food & Groceries'), options: categoryOptions(isIncome ? 'income' : 'expense', rec && rec.category) },
            { name: 'date', label: 'Date', type: 'date', value: rec ? rec.date : S.today() },
            { name: 'note', label: 'Note', type: 'textarea', optional: true, placeholder: 'Add a note', value: rec ? rec.note : '' }
          ]),
        save: function (v) {
          v.type = v.type || type;
          return editing ? S.updateTransaction(options.id, v) : S.addTransaction(v);
        },
        done: function (res) { var t = res.record; return (editing ? 'Changes saved: ' : t.type === 'income' ? 'Income saved: ' : 'Expense saved: ') + t.name + ' · ' + S.money(t.amountMinor, t.currency); },
        mount: function (form) {
          var typeSelect = form.elements.type;
          if (!typeSelect) return;
          typeSelect.addEventListener('change', function () {
            var income = typeSelect.value === 'income';
            var select = form.elements.category;
            select.innerHTML = categoryOptions(income ? 'income' : 'expense').map(function (o) { return '<option>' + esc(o.label) + '</option>'; }).join('');
            $('label[for="f-name"]', form).textContent = income ? 'Income source' : 'Merchant or description';
            form.elements.name.placeholder = income ? 'For example: Salary' : 'For example: Market Square';
          });
        }
      };
    } else if (kind === 'budget') {
      var b = editing ? S.budget(options.id) : null;
      if (editing && !b) return null;
      spec = {
        title: editing ? 'Edit budget' : 'Add budget',
        sub: 'Plan how much to spend in a category for one month.',
        submit: editing ? 'Save changes' : 'Save budget',
        fields: [
          { name: 'amount', label: 'Planned amount', type: 'amount', placeholder: '0.00', value: b ? amountText(b.amountMinor) : '' },
          { name: 'currency', label: 'Currency', type: 'select', value: b ? b.currency : currency, options: currencyOptions(), disabled: editing },
          { name: 'category', label: 'Budget category', type: 'select', value: b ? b.category : (options.category || 'Food & Groceries'), options: categoryOptions('expense', b && b.category) },
          { name: 'month', label: 'Budget month', type: 'select', value: b ? b.month : (options.month || S.monthOf(S.today())), options: monthOptions(b ? b.month : options.month) },
          { name: 'note', label: 'Note', type: 'textarea', optional: true, placeholder: 'Add a note', value: b ? b.note : '' }
        ],
        save: function (v) { if (editing) v.currency = b.currency; return S.saveBudget(v, editing ? options.id : null); },
        done: function (res) { return (res.updated ? 'Budget updated: ' : 'Budget saved: ') + res.record.category + ' · ' + S.money(res.record.amountMinor, res.record.currency); }
      };
    } else if (kind === 'goal') {
      var g = editing ? S.goal(options.id) : null;
      if (editing && !g) return null;
      spec = {
        title: editing ? 'Edit savings goal' : 'Add savings goal',
        sub: 'Set a target, then add contributions whenever you save.',
        submit: editing ? 'Save changes' : 'Save goal',
        fields: [
          { name: 'name', label: 'Goal name', type: 'text', maxlength: 80, placeholder: 'For example: Emergency fund', value: g ? g.name : '' },
          { name: 'amount', label: 'Target amount', type: 'amount', placeholder: '0.00', value: g ? amountText(g.targetMinor) : '' },
          { name: 'currency', label: 'Currency', type: 'select', value: g ? g.currency : currency, options: currencyOptions(), disabled: editing, hint: editing ? 'A goal keeps the currency it was created in.' : '' },
          { name: 'date', label: 'Target date', type: 'date', optional: true, value: g ? g.targetDate : '' },
          { name: 'note', label: 'Note', type: 'textarea', optional: true, placeholder: 'Add a note', value: g ? g.note : '' }
        ],
        save: function (v) { return editing ? S.updateGoal(options.id, v) : S.addGoal(v); },
        done: function (res) { return (editing ? 'Goal updated: ' : 'Goal created: ') + res.record.name; }
      };
    } else if (kind === 'contribution') {
      var goals = S.goals();
      var pick = options.goalId && S.goal(options.goalId) ? options.goalId : (goals.filter(function (x) { return x.currency === currency; })[0] || goals[0] || {}).id;
      spec = {
        title: 'Contribute to a goal',
        sub: 'Money you set aside counts toward the goal, not your spending.',
        submit: 'Save contribution',
        fields: [
          { name: 'goalId', label: 'Savings goal', type: 'select', value: pick, options: goals.map(function (x) { return { value: x.id, label: x.name + ' (' + x.currency + ')' }; }) },
          { name: 'amount', label: 'Contribution amount', type: 'amount', placeholder: '0.00', value: '' },
          { name: 'date', label: 'Date', type: 'date', value: S.today() },
          { name: 'note', label: 'Note', type: 'textarea', optional: true, placeholder: 'Add a note', value: '' }
        ],
        save: function (v) { return S.addContribution(v); },
        done: function (res) { return S.money(res.record.amountMinor, res.goal.currency) + ' added to ' + res.goal.name; }
      };
    } else if (kind === 'account') {
      var a = editing ? S.accounts().filter(function (x) { return x.id === options.id; })[0] : null;
      if (editing && !a) return null;
      var missing = currencyOptions(true);
      if (!editing && !missing.length) return null;
      var chosen = options.currencyCode && missing.some(function (o) { return o.value === options.currencyCode; }) ? options.currencyCode : (missing[0] || {}).value;
      spec = {
        title: editing ? 'Manage ' + a.currency + ' account' : 'Add a currency account',
        sub: 'Each currency stays separate. No exchange-rate conversion is used.',
        submit: editing ? 'Save changes' : 'Add currency',
        fields: [
          editing ? { name: 'currency', label: 'Currency', type: 'select', value: a.currency, options: [{ value: a.currency, label: a.currency + ' — ' + S.currencies[a.currency].name }], disabled: true }
                  : { name: 'currency', label: 'Currency', type: 'select', value: chosen, options: missing },
          { name: 'name', label: 'Account name', type: 'text', maxlength: 60, placeholder: 'For example: USD savings', value: editing ? a.name : (chosen ? S.currencies[chosen].name : '') },
          { name: 'opening', label: 'Starting balance', type: 'amount', optional: true, placeholder: '0.00', value: editing && a.openingMinor ? amountText(a.openingMinor) : '', hint: 'Money you already have in this currency before using SikaSmart.' }
        ].concat(editing && !a.primary ? [{ name: 'primary', label: 'Make this my primary account', type: 'select', value: '', options: [{ value: '', label: 'Keep my current primary account' }, { value: '1', label: 'Yes, make ' + a.currency + ' my primary account' }] }] : []),
        save: function (v) { return editing ? S.updateAccount(options.id, { name: v.name, opening: v.opening, primary: v.primary === '1' }) : S.addAccount(v); },
        done: function (res) { return editing ? 'Account updated' : res.record.currency + ' account added'; }
      };
    } else if (kind === 'category') {
      spec = {
        title: 'Add a category',
        sub: 'Your own categories appear in every form and budget.',
        submit: 'Add category',
        fields: [
          { name: 'kind', label: 'Used for', type: 'select', value: options.kind || 'expense', options: [{ value: 'expense', label: 'Expenses and budgets' }, { value: 'income', label: 'Income' }] },
          { name: 'name', label: 'Category name', type: 'text', maxlength: 40, placeholder: 'For example: Church giving', value: '' }
        ],
        save: function (v) { var r = S.addCategory(v.kind, v.name); return r.ok ? r : { ok: false, errors: { name: r.error } }; },
        done: function (res) { return 'Category added: ' + res.name; }
      };
    } else if (kind === 'bulk-category') {
      spec = {
        title: 'Change category',
        sub: options.count + (options.count === 1 ? ' expense' : ' expenses') + ' will be moved to the category you choose.',
        submit: 'Change category',
        fields: [{ name: 'category', label: 'New category', type: 'select', value: 'Other', options: categoryOptions('expense') }],
        save: function (v) { var n = S.setTransactions(options.ids, { category: v.category }); return { ok: true, count: n, name: v.category }; },
        done: function (res) { return res.count + (res.count === 1 ? ' expense' : ' expenses') + ' moved to ' + res.name; }
      };
    } else if (kind === 'report') {
      spec = {
        title: 'Download report',
        sub: 'Choose the dates the report should cover.',
        submit: 'Create report',
        fields: [
          { name: 'from', label: 'From', type: 'date', value: options.from || S.today() },
          { name: 'to', label: 'To', type: 'date', value: options.to || S.today(), hint: 'You can cover up to 12 months in one report.' }
        ],
        save: function (v) {
          var errors = {};
          if (!S.isDate(v.from)) errors.from = 'Choose the first date.';
          if (!S.isDate(v.to)) errors.to = 'Choose the last date.';
          if (!Object.keys(errors).length) {
            var days = Math.round((Date.parse(v.to + 'T00:00:00Z') - Date.parse(v.from + 'T00:00:00Z')) / 86400000) + 1;
            if (days < 1) errors.to = 'The last date must be the same as or after the first date.';
            else if (days > 366) errors.to = 'Please choose 12 months or less.';
          }
          if (Object.keys(errors).length) return { ok: false, errors: errors };
          if (!root.SikaReport) return { ok: false, errors: { _: 'The report is not ready yet. Please try again.' } };
          return { ok: true, how: root.SikaReport.open({ currency: options.currency || currency, from: v.from, to: v.to }) };
        },
        done: function (res) { return res.how === 'downloaded' ? 'Report downloaded. Open the file to view it.' : 'Your report is open in a new tab'; }
      };
    }
    return spec;
  }

  function openForm(kind, options) {
    options = options || {};
    if (kind === 'contribution' && !S.goals().length) { toast('Create a savings goal first, then you can add contributions.'); openForm('goal', options); return null; }
    var spec = formSpec(kind, options);
    if (!spec) { toast(kind === 'account' ? 'You already have all four currency accounts.' : 'That entry no longer exists.'); return null; }
    var modal = openModal({
      title: spec.title, sub: spec.sub,
      body: '<form class="grid" style="gap:var(--s-4)" novalidate>' + layout(spec.fields) +
        '<p data-form-message hidden role="alert" style="font-size:var(--text-sm);margin:0;color:var(--err)"></p>' +
        '<div style="display:flex;justify-content:flex-end;gap:var(--s-2)"><button class="btn btn--ghost" type="button" data-modal-close>Cancel</button><button class="btn btn--primary" type="submit">' + esc(spec.submit) + '</button></div></form>'
    });
    var form = $('form', modal);
    if (spec.mount) spec.mount(form);
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      clearErrors(form);
      var values = {};
      spec.fields.forEach(function (f) { values[f.name] = form.elements[f.name] ? form.elements[f.name].value : ''; });
      var result = spec.save(values);
      if (!result.ok) { showErrors(form, result.errors || { _: result.error || 'That could not be saved.' }); return; }
      closeModal();
      toast(spec.done(result));
    });
    return modal;
  }

  /* Pairs of short fields sit side by side, like the original forms. */
  function layout(fields) {
    var out = '', i = 0;
    var wide = { name: 1, note: 1, goalId: 1, kind: 1, type: 1, category: 0 };
    while (i < fields.length) {
      var f = fields[i], next = fields[i + 1];
      var pair = next && !wide[f.name] && !wide[next.name] && f.type !== 'textarea' && next.type !== 'textarea';
      if (pair) { out += '<div class="grid grid--2" style="gap:var(--s-4)">' + fieldHtml(f) + fieldHtml(next) + '</div>'; i += 2; }
      else { out += fieldHtml(f); i += 1; }
    }
    return out;
  }

  /* ------------------------------------------------------------------------
     Shell: navigation state, account chip, quick actions, shortcuts
     ------------------------------------------------------------------------ */
  var ROUTES = {
    'dashboard.html': ['Dashboard', 'Dashboard', 0],
    'income.html': ['Income', 'Income', 1],
    'expenses.html': ['Expenses', 'Expenses', 2],
    'budgets.html': ['Budgets', 'Budgets', 3],
    'goals.html': ['Savings goals', 'Savings goals', 4],
    'reports.html': ['Reports', 'Reports', 5],
    'settings.html': ['Settings', 'Settings', 6]
  };

  /* Old bookmarks: income#reports and dashboard#goals now have their own pages. */
  (function () {
    var page = pageName(), hash = location.hash;
    try {
      if (page === 'income.html' && hash === '#reports') location.replace('reports.html');
      else if (page === 'dashboard.html' && hash === '#goals') location.replace('goals.html');
    } catch (e) {}
  })();

  function currentRoute() {
    var page = pageName();
    var r = ROUTES[page];
    if (!r) return null;
    /* Goals and Reports keep short names for the screens that draw them. */
    var key = page === 'goals.html' ? 'goals' : page === 'reports.html' ? 'reports' : page;
    return { key: key, title: r[0], nav: r[2] };
  }

  function setupNavigation() {
    var route = currentRoute();
    if (!route) return;
    $$('.rail .navlink').forEach(function (link, index) {
      if (index === route.nav) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
    });
    var crumb = $('.crumbs b'); if (crumb) crumb.textContent = route.title;
    doc.title = route.title + ' · SikaSmart';
    $$('.rail .usage').forEach(function (usage) {
      var label = $('.label', usage), value = $('.num', usage), code = S.activeCurrency();
      if (label) label.textContent = 'Active currency';
      if (value) value.textContent = S.symbol(code) + ' · ' + code;
    });
  }

  function setupAccountChip() {
    var session = readSession();
    $$('.userchip').forEach(function (chip) {
      var name = $('.userchip__name', chip), sub = $('.userchip__sub', chip);
      if (session) {
        if (name) name.textContent = session.name || 'Your account';
        if (sub) sub.textContent = 'Sign out';
        chip.setAttribute('aria-label', 'Sign out of SikaSmart');
        chip.addEventListener('click', signOut);
      } else {
        if (name) name.textContent = 'Sign in';
        if (sub) sub.textContent = 'or create an account';
        chip.setAttribute('aria-label', 'Sign in or create a SikaSmart account');
        chip.addEventListener('click', function () { location.href = 'login.html'; });
      }
    });
    $$('[data-action="sign-out"]').forEach(function (item) {
      item.addEventListener('click', function (event) { event.preventDefault(); signOut(); });
    });
  }

  var HOME = { income: 'income.html', expense: 'expenses.html', budget: 'budgets.html', goal: 'goals.html', transaction: 'dashboard.html' };

  function quickAdd(kind) {
    var palette = $('.palette'), scrim = $('#paletteScrim');
    if (palette) palette.dataset.open = 'false';
    if (scrim) scrim.dataset.open = 'false';
    var target = HOME[kind];
    if (pageName() === target) { openForm(kind, { currency: S.activeCurrency() }); return; }
    location.href = target + '?new=' + kind;
  }

  function setupQuickActions() {
    $$('[data-quick]').forEach(function (item) {
      item.addEventListener('click', function (event) { event.preventDefault(); quickAdd(item.dataset.quick); });
    });
    /* "g" then a letter jumps between pages, as the palette hints show. */
    var chord = null;
    var routes = { o: 'dashboard.html', i: 'income.html', e: 'expenses.html', b: 'budgets.html', s: 'settings.html', g: 'goals.html', r: 'reports.html' };
    doc.addEventListener('keydown', function (event) {
      if (event.ctrlKey || event.metaKey || event.altKey || modalEl || drawerEl) return;
      var t = event.target;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      var palette = $('.palette[data-open="true"]'); if (palette) return;
      var key = event.key.toLowerCase();
      if (chord) {
        clearTimeout(chord); chord = null;
        if (routes[key]) { event.preventDefault(); location.href = routes[key]; }
        return;
      }
      if (key === 'g') chord = setTimeout(function () { chord = null; }, 1200);
    });
  }

  /* Escape closes the top-most dialog (a confirm sits above a drawer). */
  doc.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || $('.palette[data-open="true"]')) return;
    if (modalEl) closeModal(); else if (drawerEl) closeDrawer();
  });

  doc.addEventListener('DOMContentLoaded', function () {
    setupNavigation(); setupAccountChip(); setupQuickActions();
    if (!S.persistent()) toast('Your browser is blocking storage, so you may be signed out when you leave this page.');
  });
  root.addEventListener('hashchange', setupNavigation);
  S.onChange(setupNavigation);

  /* Tell the person when saving to the database has a problem, and when it recovers. */
  var hadSaveError = false;
  S.onSync(function (next) {
    if (next === 'error') { if (!hadSaveError) toast('Your latest changes are not saved yet. Please keep this page open while we try again.'); hadSaveError = true; }
    else if (next === 'saved' && hadSaveError) { hadSaveError = false; toast('Your changes are saved.'); }
    else if (next === 'load-failed') toast('We could not load your data. Check your internet connection and reload the page.');
    else if (next === 'signed-out') { toast('Your session ended. Please sign in again.'); setTimeout(function () { location.href = 'login.html'; }, 2500); }
  });

  root.SikaUI = {
    esc: esc, $: $, $$: $$, toast: toast, icon: ICON, dayLabel: dayLabel, download: download, pageName: pageName, currentRoute: currentRoute,
    openModal: openModal, closeModal: closeModal, confirmBox: confirmBox, openDrawer: openDrawer, closeDrawer: closeDrawer,
    openForm: openForm, amountText: amountText, signOut: signOut, readSession: readSession
  };
})(window);
