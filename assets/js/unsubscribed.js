/* SikaSmart - unsubscribed.js: shows the right message after an email "Turn it off" link (?r=ok or ?r=bad). */
(function () {
  'use strict';
  var ok = /[?&]r=ok\b/.test(location.search);
  var show = document.querySelector('[data-result="' + (ok ? 'ok' : 'bad') + '"]');
  if (show) show.hidden = false;
})();
