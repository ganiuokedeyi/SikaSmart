/* SikaSmart - feedback.js
   The "Send feedback" form in Settings. The message is saved in the feedback table
   (see database/sikasmart-step8-feedback.sql) and the owner reads it in Supabase. */
(function (root) {
  'use strict';
  var doc = root.document;

  doc.addEventListener('DOMContentLoaded', function () {
    var form = doc.getElementById('feedback-form');
    var open = doc.querySelector('[data-feedback-open]');
    if (!form || !open) return;

    var box = form.querySelector('[data-form-message]');
    var text = form.querySelector('#fb-message');
    var kind = form.querySelector('#fb-category');
    var send = form.querySelector('button[type="submit"]');
    var busy = false;

    function say(message, ok) {
      box.hidden = !message; box.textContent = message || '';
      box.style.color = ok ? 'var(--ok)' : 'var(--err)';
    }
    function show(on) {
      form.hidden = !on;
      open.setAttribute('aria-expanded', String(on));
      if (on) { say(''); text.focus(); form.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    }

    open.addEventListener('click', function () { show(form.hidden); });
    form.querySelector('[data-feedback-cancel]').addEventListener('click', function () { show(false); open.focus(); });

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (busy) return;
      var message = text.value.trim();
      if (message.length < 3) { text.setAttribute('aria-invalid', 'true'); say('Please write a little more before you send.'); text.focus(); return; }
      text.removeAttribute('aria-invalid');
      var db = root.SikaSupabase;
      if (!db) { say('We could not reach the database. Check your internet connection and try again.'); return; }

      busy = true; send.disabled = true; send.textContent = 'Sending…'; say('');
      db.from('feedback').insert({ category: kind.value, message: message.slice(0, 2000), page: String(root.location.pathname).slice(0, 200) })
        .then(function (res) {
          if (res && res.error) {
            var code = res.error.code || '';
            if (code === '42P01' || code === 'PGRST205') say('Feedback is not switched on yet. Please try again later.');
            else if (res.error.status === 401 || code === '42501') say('Please sign in again, then send your feedback.');
            else say('Your feedback was not sent. Please try again.');
            return;
          }
          text.value = ''; kind.value = 'idea';
          say('Thank you. Your feedback was sent.', true);
        })
        .catch(function () { say('Your feedback was not sent. Check your internet connection and try again.'); })
        .then(function () { busy = false; send.disabled = false; send.textContent = 'Send'; });
    });
  });
})(window);
