/* ==========================================================================
   SIKASMART — avatar.js
   The profile photo. It is kept in a PRIVATE Supabase Storage bucket called
   "avatars", as one file per person: <user id>/avatar.jpg.

   - A chosen photo is cropped to a square and shrunk to 256x256 JPEG in the
     browser first, so uploads are small (about 20 KB).
   - The photo is shown in the sidebar, the top bar and Settings. Pages without a
     photo keep the grey default picture.
   - To avoid downloading it on every page, it is remembered for this browser
     tab only (sessionStorage) and forgotten when the person signs out.
   - If the bucket has not been created yet, nothing breaks: the default
     picture stays and the upload says it is not set up.
   ========================================================================== */
(function (root) {
  'use strict';

  var BUCKET = 'avatars', FILE = 'avatar.jpg';
  var SIZE = 256;                    // saved picture is SIZE x SIZE
  var MIN_SIDE = 128;                // smaller photos would look blurry
  var MAX_BYTES = 15 * 1024 * 1024;  // refuse enormous files before even reading them
  var SELECTOR = '.userchip img.avatar, .cmdbar img.avatar, img[data-profile-avatar]';
  var CACHE_PREFIX = 'sikasmart-avatar:';

  var doc = root.document;
  var current = null;                // data: URL of the photo, or null for none
  var listeners = [];

  function client() { return root.SikaSupabase || null; }
  function bucket() { var c = client(); return c && c.storage ? c.storage.from(BUCKET) : null; }
  function userId() {
    var c = client();
    if (!c) return Promise.resolve(null);
    return c.auth.getSession().then(function (res) {
      return res && res.data && res.data.session ? res.data.session.user.id : null;
    }, function () { return null; });
  }

  function readCache(uid) { try { var raw = root.sessionStorage.getItem(CACHE_PREFIX + uid); return raw ? JSON.parse(raw) : null; } catch (e) { return null; } }
  function writeCache(uid, value) { try { root.sessionStorage.setItem(CACHE_PREFIX + uid, JSON.stringify(value)); } catch (e) {} }
  function clearCache() {
    try {
      Object.keys(root.sessionStorage).filter(function (k) { return k.indexOf(CACHE_PREFIX) === 0; })
        .forEach(function (k) { root.sessionStorage.removeItem(k); });
    } catch (e) {}
    current = null;
  }

  function paint() {
    if (!doc) return;
    Array.prototype.forEach.call(doc.querySelectorAll(SELECTOR), function (img) {
      if (!img.hasAttribute('data-default-src')) img.setAttribute('data-default-src', img.getAttribute('src') || '');
      img.src = current || img.getAttribute('data-default-src');
    });
  }
  function changed() {
    paint();
    listeners.slice().forEach(function (fn) { try { fn(); } catch (e) { if (root.console) console.error(e); } });
  }

  function toDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new root.FileReader();
      reader.onload = function () { resolve(String(reader.result)); };
      reader.onerror = function () { reject(reader.error); };
      reader.readAsDataURL(blob);
    });
  }

  /* The square, taken from the middle of the picture. */
  function cropBox(width, height) {
    var side = Math.min(width, height);
    return { sx: (width - side) / 2, sy: (height - side) / 2, side: side };
  }

  function viaImage(file) {
    return toDataUrl(file).then(function (url) {
      return new Promise(function (resolve, reject) {
        var img = new root.Image();
        img.onload = function () { resolve(img); };
        img.onerror = function () { reject(new Error('decode')); };
        img.src = url;
      });
    });
  }
  function decode(file) {
    if (typeof root.createImageBitmap === 'function') {
      return root.createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return viaImage(file); });
    }
    return viaImage(file);
  }
  function squareJpeg(file) {
    return decode(file).then(function (src) {
      var width = src.naturalWidth || src.width, height = src.naturalHeight || src.height;
      var box = cropBox(width, height);
      if (box.side < MIN_SIDE) throw new Error('small');
      var canvas = doc.createElement('canvas');
      canvas.width = SIZE; canvas.height = SIZE;
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, SIZE, SIZE); // PNGs with see-through areas
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, box.sx, box.sy, box.side, box.side, 0, 0, SIZE, SIZE);
      if (typeof src.close === 'function') src.close();
      return new Promise(function (resolve, reject) {
        canvas.toBlob(function (blob) { blob ? resolve(blob) : reject(new Error('encode')); }, 'image/jpeg', 0.85);
      });
    });
  }

  function friendly(error) {
    var text = String((error && error.message) || '').toLowerCase();
    var status = Number((error && (error.statusCode || error.status)) || 0);
    if (status === 404 || text.indexOf('bucket not found') > -1) return 'Photo upload has not been set up on the server yet.';
    if (status === 401 || status === 403 || text.indexOf('row-level security') > -1 || text.indexOf('unauthorized') > -1) return 'You are not allowed to change this photo. Sign out, sign in again and retry.';
    if (status === 413 || text.indexOf('too large') > -1 || text.indexOf('exceeded') > -1) return 'That photo is too large. Choose a smaller one.';
    if (text.indexOf('fetch') > -1 || status === 0) return 'We could not reach the server. Check your connection and try again.';
    return 'We could not save your photo. Please try again.';
  }

  /* Look for this person's photo (once per tab) and show it. */
  function load() {
    return userId().then(function (uid) {
      var files = bucket();
      if (!uid || !files) return;
      var cached = readCache(uid);
      if (cached) { current = cached.url || null; changed(); return; }
      return files.list(uid, { limit: 5, search: 'avatar' }).then(function (res) {
        if (res.error) return; // bucket not created yet: keep the default picture and try again next visit
        var found = (res.data || []).some(function (o) { return o.name === FILE; });
        if (!found) { writeCache(uid, { url: null }); current = null; changed(); return; }
        return files.download(uid + '/' + FILE).then(function (file) {
          if (file.error || !file.data) return;
          return toDataUrl(file.data).then(function (url) { current = url; writeCache(uid, { url: url }); changed(); });
        });
      });
    }).catch(function (e) { if (root.console) console.error('SikaSmart could not load your photo:', e); });
  }

  function set(file) {
    if (!file) return Promise.resolve({ ok: false, error: 'Choose a photo first.' });
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return Promise.resolve({ ok: false, error: 'Choose a JPG, PNG or WebP image.' });
    if (file.size > MAX_BYTES) return Promise.resolve({ ok: false, error: 'That file is too large. Choose a photo under 15 MB.' });
    return userId().then(function (uid) {
      var files = bucket();
      if (!uid || !files) return { ok: false, error: 'Sign in again to change your photo.' };
      return squareJpeg(file).then(function (blob) {
        return files.upload(uid + '/' + FILE, blob, { contentType: 'image/jpeg', upsert: true, cacheControl: '0' }).then(function (res) {
          if (res.error) return { ok: false, error: friendly(res.error) };
          return toDataUrl(blob).then(function (url) { current = url; writeCache(uid, { url: url }); changed(); return { ok: true }; });
        });
      }, function (err) {
        return { ok: false, error: err && err.message === 'small' ? 'That photo is too small. Choose one at least ' + MIN_SIDE + '×' + MIN_SIDE + ' pixels.' : 'We could not read that image. Try a different photo.' };
      });
    }).catch(function (err) { return { ok: false, error: friendly(err) }; });
  }

  function remove() {
    return userId().then(function (uid) {
      var files = bucket();
      if (!uid || !files) return { ok: false, error: 'Sign in again to change your photo.' };
      return files.remove([uid + '/' + FILE]).then(function (res) {
        if (res.error) return { ok: false, error: friendly(res.error) };
        current = null; writeCache(uid, { url: null }); changed();
        return { ok: true };
      });
    }).catch(function (err) { return { ok: false, error: friendly(err) }; });
  }

  if (doc) {
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', load); else load();
  }

  root.SikaAvatar = {
    load: load, set: set, remove: remove, clearCache: clearCache, cropBox: cropBox,
    has: function () { return !!current; },
    onChange: function (fn) { listeners.push(fn); }
  };
})(window);
