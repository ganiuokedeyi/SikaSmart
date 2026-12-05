/* SikaSmart - supabase-client.js
   Makes the one Supabase connection that the whole app shares.
   The project URL and the public (anon) key are meant to be visible in front-end code.
   Row-level security in the database is what keeps each person's data private.
   NEVER put the secret service key in this file. */
(function (root) {
  'use strict';
  var SUPABASE_URL = 'https://khesfnfxnqpgrnmwhegh.supabase.co';
  var SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtoZXNmbmZ4bnFwZ3JubXdoZWdoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM1NjYzNjIsImV4cCI6MjEwOTE0MjM2Mn0.U_ROa734TWC1GnaTV5ktWk4i0rNbwFuGLkka2VexrF0';

  /* Email links (confirm account, reset password) bring the person back with details in the
     address bar. Supabase removes them quickly, so keep a copy for auth.js to read. */
  root.SikaInitialHash = (root.location && root.location.hash) || '';

  root.SikaSupabase = null;
  if (!root.supabase || typeof root.supabase.createClient !== 'function') return; // library did not load
  try {
    root.SikaSupabase = root.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
  } catch (e) { root.SikaSupabase = null; }
})(window);
