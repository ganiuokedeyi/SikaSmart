/* SikaSmart - welcome.js
   1. Light / dark switch, the same as the rest of the website (the choice is remembered).
   2. If this browser is already signed in, go straight to the Dashboard. Not when the Dashboard just sent the person here
      (?s=out), so there is never a loop. */
(function () {
  'use strict';
  var root = document.documentElement;
  var btn = document.querySelector('[data-action="toggle-theme"]');
  function sync() {
    if (!btn) return;
    var isLight = root.dataset.theme === 'light';
    btn.setAttribute('aria-label', isLight ? 'Switch to dark theme' : 'Switch to light theme');
    var sun = btn.querySelector('.icon-sun'), moon = btn.querySelector('.icon-moon');
    if (sun) sun.style.display = isLight ? 'none' : '';
    if (moon) moon.style.display = isLight ? '' : 'none';
  }
  if (btn) btn.addEventListener('click', function () {
    var next = root.dataset.theme === 'light' ? 'dark' : 'light';
    root.dataset.theme = next;
    try { localStorage.setItem('sikasmart-theme', next); } catch (e) {}
    sync();
  });
  sync();
  try {
    if (localStorage.getItem('sikasmart-session') && !/[?&]s=out\b/.test(location.search)) location.replace('dashboard.html');
  } catch (e) {}
})();
