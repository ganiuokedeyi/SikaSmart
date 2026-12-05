/* SikaSmart - auth.js
   Sign-up, sign-in and password reset, using Supabase Auth.
   Passwords are never stored in this browser. Supabase checks them on its server
   and sends the confirmation and reset emails.
   The small "sikasmart-session" note (name + email, no password) is still written so the
   rest of the app keeps working until the data moves to the database (step 4). */
(function () {
  'use strict';
  var SESSION = 'sikasmart-session';
  var PROFILE = 'sikasmart-profile';
  var INITIAL_HASH = window.SikaInitialHash || '';

  /* Old prototype data: remove any plain-text passwords left in this browser. */
  try { localStorage.removeItem('sikasmart-users'); localStorage.removeItem('sikasmart-reset-email'); } catch (e) {}

  function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (e) { return fallback; } }
  function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }
  function message(form, text, error) {
    var box = form.querySelector('[data-form-message]');
    if (!box) return;
    box.hidden = false; box.textContent = text;
    box.style.color = error ? 'var(--err)' : 'var(--ok)';
  }
  function normalise(email) { return String(email || '').trim().toLowerCase(); }
  function pageUrl(file) { return new URL(file, location.href).href; }
  function busy(form, on) { var b = form.querySelector('button[type="submit"]'); if (b) b.disabled = on; }
  function displayName(user, email) {
    var n = user && user.user_metadata && user.user_metadata.name;
    return n ? String(n).trim() : String(email || '').split('@')[0];
  }
  function client(form) {
    if (window.SikaSupabase) return window.SikaSupabase;
    message(form, 'Sign-in is not available right now. Check your internet connection and try again.', true);
    return null;
  }
  function friendly(error, fallback) {
    var code = (error && error.code) || '', status = error && error.status;
    var text = String((error && error.message) || '').toLowerCase();
    if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit' || status === 429) return 'Too many attempts. Please wait a few minutes and try again.';
    if (code === 'weak_password') return 'Choose a stronger password. A longer one with letters and numbers is best.';
    if (code === 'same_password') return 'Choose a password you have not used before.';
    if (code === 'user_already_exists' || text.indexOf('already registered') > -1) return 'An account already exists for that email. Try signing in.';
    if (code === 'email_not_confirmed' || text.indexOf('not confirmed') > -1) return 'Please confirm your email first. Check your inbox for our link.';
    if (code === 'invalid_credentials' || text.indexOf('invalid login') > -1) return 'Email or password is incorrect. You can create an account or reset your password.';
    if ((error && error.name === 'AuthRetryableFetchError') || status === 0 || text.indexOf('fetch') > -1) return 'We could not reach the server. Check your connection and try again.';
    return fallback;
  }

  function bindSignup() {
    var form = document.querySelector('[data-auth="signup"]'); if (!form) return;
    form.addEventListener('submit', function (event) {
      event.preventDefault(); var data = new FormData(form);
      var name = String(data.get('name') || '').trim(), email = normalise(data.get('email'));
      var password = String(data.get('password') || ''), confirm = String(data.get('confirmPassword') || '');
      if (name.length < 2) return message(form, 'Enter your name to continue.', true);
      if (password.length < 8) return message(form, 'Choose a password with at least 8 characters.', true);
      if (password !== confirm) return message(form, 'Those passwords do not match.', true);
      var sb = client(form); if (!sb) return;
      busy(form, true);
      sb.auth.signUp({ email: email, password: password, options: { data: { name: name }, emailRedirectTo: pageUrl('onboarding.html') } })
        .then(function (result) {
          busy(form, false);
          if (result.error) return message(form, friendly(result.error, 'We could not create your account. Please try again.'), true);
          var user = result.data && result.data.user;
          /* An email that already has an account comes back with no identities. */
          if (user && user.identities && user.identities.length === 0) return message(form, 'An account already exists for that email. Try signing in.', true);
          if (result.data && result.data.session) { write(SESSION, { name: name, email: email }); location.href = 'onboarding.html'; return; }
          message(form, 'Account created. We sent a link to ' + email + '. Open it to confirm your email, then continue.', false);
        })
        .catch(function (error) { busy(form, false); message(form, friendly(error, 'We could not create your account. Please try again.'), true); });
    });
  }

  function bindLogin() {
    var form = document.querySelector('[data-auth="login"]'); if (!form) return;
    if (/[?&]deleted=1(&|$)/.test(location.search)) message(form, 'Your account and all its data have been deleted.', false);
    form.addEventListener('submit', function (event) {
      event.preventDefault(); var data = new FormData(form), email = normalise(data.get('email')), password = String(data.get('password') || '');
      var sb = client(form); if (!sb) return;
      busy(form, true);
      sb.auth.signInWithPassword({ email: email, password: password })
        .then(function (result) {
          busy(form, false);
          if (result.error) return message(form, friendly(result.error, 'We could not sign you in. Please try again.'), true);
          write(SESSION, { name: displayName(result.data && result.data.user, email), email: email });
          /* Setup counts as done only if the saved setup in this browser belongs to the person signing in. */
          var saved = read(PROFILE, null);
          location.href = saved && normalise(saved.email) === email ? 'dashboard.html' : 'onboarding.html';
        })
        .catch(function (error) { busy(form, false); message(form, friendly(error, 'We could not sign you in. Please try again.'), true); });
    });
  }

  function bindRecovery() {
    var request = document.querySelector('[data-auth="recovery-request"]');
    var reset = document.querySelector('[data-auth="recovery-reset"]');
    if (request) request.addEventListener('submit', function (event) {
      event.preventDefault(); var email = normalise(new FormData(request).get('email'));
      var sb = client(request); if (!sb) return;
      busy(request, true);
      sb.auth.resetPasswordForEmail(email, { redirectTo: pageUrl('forgot-password.html') })
        .then(function (result) {
          busy(request, false);
          if (result.error) return message(request, friendly(result.error, 'We could not send the reset email. Please try again.'), true);
          message(request, 'If an account exists for that email, we have sent a reset link. Check your inbox.', false);
        })
        .catch(function (error) { busy(request, false); message(request, friendly(error, 'We could not send the reset email. Please try again.'), true); });
    });

    /* The person came back from the reset email. */
    var failed = /(^|[#&])error(_code)?=/.test(INITIAL_HASH);
    var recovering = /(^|[#&])type=recovery(&|$)/.test(INITIAL_HASH);
    if (request && failed) message(request, 'That reset link has expired or was already used. Request a new one below.', true);
    if (reset && recovering && !failed) {
      var sb2 = window.SikaSupabase;
      if (!sb2) { if (request) message(request, 'Sign-in is not available right now. Check your internet connection and try again.', true); }
      else sb2.auth.getSession().then(function (result) {
        if (result.data && result.data.session) {
          reset.hidden = false;
          if (request) message(request, 'Link confirmed. Choose a new password below.', false);
          var field = reset.querySelector('input'); if (field) field.focus();
        } else if (request) message(request, 'That reset link has expired or was already used. Request a new one below.', true);
      });
    }

    if (reset) reset.addEventListener('submit', function (event) {
      event.preventDefault(); var password = String(new FormData(reset).get('password') || '');
      if (password.length < 8) return message(reset, 'Choose a password with at least 8 characters.', true);
      var sb = client(reset); if (!sb) return;
      busy(reset, true);
      sb.auth.updateUser({ password: password })
        .then(function (result) {
          if (result.error) { busy(reset, false); return message(reset, friendly(result.error, 'We could not update your password. Request a new reset link and try again.'), true); }
          message(reset, 'Password updated. Taking you to sign in…', false);
          try { localStorage.removeItem(SESSION); } catch (e) {}
          sb.auth.signOut().catch(function () {});
          setTimeout(function () { location.href = 'login.html'; }, 900);
        })
        .catch(function (error) { busy(reset, false); message(reset, friendly(error, 'We could not update your password. Request a new reset link and try again.'), true); });
    });
  }

  function bindOnboarding() {
    var form = document.querySelector('[data-auth="onboarding"]'); if (!form) return;
    var who = null;
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (!who) return message(form, 'Still checking your account. Please try again in a moment.', true);
      var data = new FormData(form); var currencies = Array.prototype.slice.call(form.querySelectorAll('input[name="currencies"]:checked')).map(function (input) { return input.value; });
      var base = String(data.get('baseCurrency') || '');
      if (!currencies.length) return message(form, 'Choose at least one currency.', true);
      if (currencies.indexOf(base) === -1) currencies.unshift(base);
      write(PROFILE, { name: who.name, email: who.email, baseCurrency: base, currencies: currencies, onboardingCompletedAt: new Date().toISOString() }); location.href = 'dashboard.html';
    });
    var sb = window.SikaSupabase;
    if (!sb) { message(form, 'Setup is not available right now. Check your internet connection and try again.', true); return; }
    sb.auth.getSession().then(function (result) {
      var session = result.data && result.data.session;
      if (!session) { location.href = 'login.html'; return; }
      var email = normalise(session.user.email);
      who = { name: displayName(session.user, email), email: email };
      write(SESSION, who);
      var welcome = document.querySelector('[data-user-name]'); if (welcome) welcome.textContent = who.name.split(' ')[0];
    }).catch(function () { location.href = 'login.html'; });
  }

  document.addEventListener('DOMContentLoaded', function () { bindSignup(); bindLogin(); bindRecovery(); bindOnboarding(); });
}());
