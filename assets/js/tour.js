/* SikaSmart - tour.js
   The first-visit guided tour on the Dashboard: a short walk through the main parts of the app,
   with Back, Next and Skip. It is remembered in this browser, so it shows once per sign-in email.
   "Take the tour" in the menu runs it again.
   On phones and tablets the tour opens the menu drawer itself for the menu steps. */
(function (root) {
  'use strict';
  var doc = root.document;
  if (!doc) return;

  function $(selector, scope) { return (scope || doc).querySelector(selector); }
  function seenKey() {
    var email = '';
    try { email = (root.SikaStore && root.SikaStore.sessionEmail && root.SikaStore.sessionEmail()) || ''; } catch (e) {}
    return 'sikasmart-tour-seen' + (email ? ':' + email : '');
  }
  function isSeen() { try { return root.localStorage.getItem(seenKey()) === '1'; } catch (e) { return false; } }
  function markSeen() { try { root.localStorage.setItem(seenKey(), '1'); } catch (e) {} }
  function isMobile() { return root.matchMedia('(max-width: 1023px)').matches; }
  function isDashboard() { var c = $('.crumbs b'); return !!(c && c.textContent.trim() === 'Dashboard' && $('[data-view]')); }

  /* "Take the tour" (menu): go to the Dashboard and start the tour. */
  doc.addEventListener('click', function (event) {
    var again = event.target.closest && event.target.closest('[data-tour-restart]');
    if (!again) return;
    event.preventDefault();
    root.location.href = 'dashboard.html?tour=1';
  });

  var STEPS = [
    { title: 'Welcome to SikaSmart', text: 'Here is a one-minute tour of where things are. You can skip it at any time.', target: null },
    { title: 'Your menu', text: 'Move between Dashboard, Income, Expenses, Budgets, Goals, Reports and Settings from here.', target: '.rail', menu: true },
    { title: 'Add a transaction', text: 'Use this button to record money you received or spent. Everything else on the Dashboard is built from what you add.', target: '[data-actions] [data-act="add:transaction"]' },
    { title: 'Your money at a glance', text: 'See what is available, what came in, what went out and how your budget is doing, for the period you choose.', target: '.northstar',
      fallback: '[data-view] > *', fallbackText: 'Once you add your first income or expense, your money, spending and savings show up here.' },
    { title: 'Search and jump', text: 'Search for a page or an action. On a computer you can also press Ctrl+K (⌘K on a Mac).', target: '.searchtrigger' },
    { title: 'Alerts', text: 'The bell shows alerts, such as a budget that is nearly used up or a goal that needs a look.', target: '.bell' },
    { title: 'Settings', text: 'Change your name and photo, add currencies and categories, and choose your alerts. You can take this tour again from the menu.', target: '.rail .navlink[href="settings.html"]', menu: true }
  ];

  var state = null;

  function visible(el) { if (!el) return false; var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }

  function buildSteps() {
    var out = [];
    STEPS.forEach(function (s) {
      if (!s.target) { out.push(s); return; }
      if (visible($(s.target))) { out.push(s); return; }
      if (s.fallback && visible($(s.fallback))) { out.push({ title: s.title, text: s.fallbackText || s.text, target: s.fallback, menu: s.menu }); }
    });
    return out;
  }

  function setDrawer(open) {
    if (!isMobile()) return;
    var app = $('.app');
    if (!app || (app.dataset.mobilenav === 'open') === open) return;
    var toggle = $('[data-action="toggle-rail"]');
    if (toggle) toggle.click();
  }

  function place() {
    if (!state) return;
    var step = state.steps[state.index], card = state.card, spot = state.spot, root$ = state.root;
    var el = step.target ? $(step.target) : null;
    if (el && !visible(el)) el = null;
    var vw = root.innerWidth, vh = root.innerHeight, m = 12, gap = 14, pad = 6;
    var small = vw <= 640;
    card.classList.remove('tour__card--top', 'tour__card--bottom');

    if (!el) {
      root$.classList.add('tour--nospot');
      var cw0 = card.offsetWidth, ch0 = card.offsetHeight;
      if (small) { card.style.left = ''; card.style.top = ''; card.classList.add('tour__card--bottom'); }
      else { card.style.left = Math.max(m, Math.round((vw - cw0) / 2)) + 'px'; card.style.top = Math.max(m, Math.round((vh - ch0) / 2)) + 'px'; }
      return;
    }

    root$.classList.remove('tour--nospot');
    var r = el.getBoundingClientRect();
    spot.style.left = Math.round(r.left - pad) + 'px';
    spot.style.top = Math.round(r.top - pad) + 'px';
    spot.style.width = Math.round(r.width + pad * 2) + 'px';
    spot.style.height = Math.round(r.height + pad * 2) + 'px';

    if (small) {
      card.style.left = ''; card.style.top = '';
      card.classList.add((r.top + r.bottom) / 2 > vh / 2 ? 'tour__card--top' : 'tour__card--bottom');
      return;
    }
    var cw = card.offsetWidth, ch = card.offsetHeight;
    function clamp(v, lo, hi) { return Math.max(lo, Math.min(v, hi)); }
    var x, y;
    if (r.right + gap + cw <= vw - m) { x = r.right + gap; y = clamp(r.top, m, vh - ch - m); }
    else if (r.bottom + gap + ch <= vh - m) { y = r.bottom + gap; x = clamp(r.left, m, vw - cw - m); }
    else if (r.top - gap - ch >= m) { y = r.top - gap - ch; x = clamp(r.left, m, vw - cw - m); }
    else if (r.left - gap - cw >= m) { x = r.left - gap - cw; y = clamp(r.top, m, vh - ch - m); }
    else { x = Math.round((vw - cw) / 2); y = vh - ch - m; }
    card.style.left = Math.round(x) + 'px';
    card.style.top = Math.round(y) + 'px';
  }

  var raf = 0;
  function queuePlace() { if (raf) return; raf = root.requestAnimationFrame(function () { raf = 0; place(); }); }

  function show(index) {
    var step = state.steps[index];
    state.index = index;
    setDrawer(!!step.menu);
    var el = step.target ? $(step.target) : null;
    if (el && !step.menu) { try { el.scrollIntoView({ block: 'nearest', behavior: 'auto' }); } catch (e) {} }

    $('.tour__count', state.root).textContent = (index + 1) + ' of ' + state.steps.length;
    $('.tour__title', state.root).textContent = step.title;
    $('.tour__text', state.root).textContent = step.text;
    var last = index === state.steps.length - 1;
    state.back.hidden = index === 0;
    state.skip.hidden = last;
    state.next.textContent = last ? 'Done' : (index === 0 ? 'Start' : 'Next');

    place();
    /* The menu drawer slides in, so measure again once it has settled. */
    root.setTimeout(queuePlace, 80);
    root.setTimeout(queuePlace, 380);
    state.next.focus();
  }

  function finish() {
    if (!state) return;
    markSeen();
    var s = state; state = null;
    root.removeEventListener('resize', queuePlace);
    root.removeEventListener('scroll', queuePlace, true);
    doc.removeEventListener('keydown', onKey, true);
    if (s.root.parentNode) s.root.parentNode.removeChild(s.root);
    if (s.openedDrawer || ($('.app') && $('.app').dataset.mobilenav === 'open' && isMobile())) setDrawer(false);
    if (s.opener && s.opener.focus && doc.contains(s.opener)) { try { s.opener.focus(); } catch (e) {} }
  }

  function go(delta) {
    var i = state.index + delta;
    if (i < 0) return;
    if (i >= state.steps.length) { finish(); return; }
    show(i);
  }

  function onKey(event) {
    if (!state) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(); return; }
    if (event.key === 'ArrowRight') { event.preventDefault(); event.stopPropagation(); go(1); return; }
    if (event.key === 'ArrowLeft') { event.preventDefault(); event.stopPropagation(); go(-1); return; }
    if (event.key === 'Tab') {
      /* Keep Tab inside the tour card (and stop the menu drawer's own Tab handling from stealing focus). */
      event.stopPropagation();
      var nodes = [state.skip, state.back, state.next].filter(function (b) { return !b.hidden; });
      var first = nodes[0], lastNode = nodes[nodes.length - 1], active = doc.activeElement;
      if (nodes.indexOf(active) === -1) { event.preventDefault(); first.focus(); }
      else if (event.shiftKey && active === first) { event.preventDefault(); lastNode.focus(); }
      else if (!event.shiftKey && active === lastNode) { event.preventDefault(); first.focus(); }
    }
  }

  function start() {
    if (state || !isDashboard()) return;
    var steps = buildSteps();
    if (!steps.length) return;

    var wrap = doc.createElement('div');
    wrap.className = 'tour';
    wrap.innerHTML =
      '<div class="tour__shield"></div>' +
      '<div class="tour__spot" aria-hidden="true"></div>' +
      '<div class="tour__card" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text" tabindex="-1">' +
        '<p class="tour__count label"></p>' +
        '<h2 class="tour__title" id="tour-title"></h2>' +
        '<p class="tour__text" id="tour-text"></p>' +
        '<div class="tour__actions">' +
          '<button class="btn btn--quiet btn--sm" type="button" data-tour="skip">Skip tour</button>' +
          '<span class="tour__spacer"></span>' +
          '<button class="btn btn--ghost btn--sm" type="button" data-tour="back">Back</button>' +
          '<button class="btn btn--primary btn--sm" type="button" data-tour="next">Next</button>' +
        '</div>' +
      '</div>';
    doc.body.appendChild(wrap);

    state = {
      root: wrap, steps: steps, index: 0,
      card: $('.tour__card', wrap), spot: $('.tour__spot', wrap),
      skip: $('[data-tour="skip"]', wrap), back: $('[data-tour="back"]', wrap), next: $('[data-tour="next"]', wrap),
      opener: doc.activeElement, openedDrawer: false
    };
    state.skip.addEventListener('click', finish);
    state.back.addEventListener('click', function () { go(-1); });
    state.next.addEventListener('click', function () { go(1); });
    root.addEventListener('resize', queuePlace);
    root.addEventListener('scroll', queuePlace, true);
    doc.addEventListener('keydown', onKey, true);
    state.openedDrawer = steps.some(function (s) { return s.menu; }) && isMobile();
    show(0);
  }

  /* Wait until the Dashboard has drawn, then start (first visit, or "Take the tour again"). */
  function whenReady(callback) {
    var tries = 0;
    function check() {
      var view = $('[data-view]');
      var painted = view && view.children.length && (view.querySelector('.northstar') || view.querySelector('.panel') || view.querySelector('.empty'));
      if (painted) { root.setTimeout(callback, 700); return; }
      if (++tries > 40) return;
      root.setTimeout(check, 300);
    }
    var ready = root.SikaStore && root.SikaStore.ready;
    if (ready && ready.then) ready.then(check, function () {}); else check();
  }

  function init() {
    if (!isDashboard()) return;
    var forced = /[?&]tour=1(&|$)/.test(root.location.search);
    if (forced) { try { root.history.replaceState(null, '', root.location.pathname + root.location.hash); } catch (e) {} }
    whenReady(function () {
      if (!forced && (isSeen() || /[?&]new=/.test(root.location.search) || $('.entry-modal'))) return;
      start();
    });
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init); else init();
})(window);
