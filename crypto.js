/* JiksBank vault crypto: AES-GCM-256 with a key derived from the user's passcode (PBKDF2-SHA256).
 * The key lives only in memory while the app is unlocked and cannot be exported. */
(function () {
  'use strict';

  var PBKDF2_ITERATIONS = 600000;
  var FORMAT = 'jiksbank-vault';
  var FORMAT_VERSION = 1;

  var enc = new TextEncoder();
  var dec = new TextDecoder();

  function toB64(bytes) {
    var bin = '';
    var arr = new Uint8Array(bytes);
    for (var i = 0; i < arr.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, arr.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }

  function fromB64(str) {
    var bin = atob(str);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function randomBytes(n) {
    var b = new Uint8Array(n);
    crypto.getRandomValues(b);
    return b;
  }

  function isAvailable() {
    return Boolean(window.crypto && crypto.subtle && window.TextEncoder);
  }

  function deriveKey(passcode, saltBytes, iterations) {
    return crypto.subtle.importKey('raw', enc.encode(String(passcode)), 'PBKDF2', false, ['deriveKey'])
      .then(function (baseKey) {
        return crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt: saltBytes, iterations: iterations, hash: 'SHA-256' },
          baseKey,
          { name: 'AES-GCM', length: 256 },
          false,
          ['encrypt', 'decrypt']
        );
      });
  }

  /** Creates a fresh key + salt for a new passcode. Resolves { key, salt, iterations }. */
  function createKey(passcode) {
    var salt = randomBytes(16);
    return deriveKey(passcode, salt, PBKDF2_ITERATIONS).then(function (key) {
      return { key: key, salt: toB64(salt), iterations: PBKDF2_ITERATIONS };
    });
  }

  /** Encrypts a JS value. Returns the envelope object (safe to store or share). */
  function seal(keyInfo, value) {
    var iv = randomBytes(12);
    var plain = enc.encode(JSON.stringify(value));
    return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, keyInfo.key, plain).then(function (ct) {
      return {
        format: FORMAT,
        v: FORMAT_VERSION,
        kdf: 'PBKDF2-SHA256',
        iterations: keyInfo.iterations,
        salt: keyInfo.salt,
        iv: toB64(iv),
        ct: toB64(ct)
      };
    });
  }

  function isEnvelope(obj) {
    return Boolean(obj && typeof obj === 'object' && obj.format === FORMAT && obj.ct && obj.iv && obj.salt);
  }

  /** Derives the key for an envelope from a passcode and decrypts it.
   *  Resolves { value, keyInfo } or rejects with Error('WRONG_PASSCODE'). */
  function open(envelope, passcode) {
    if (!isEnvelope(envelope)) return Promise.reject(new Error('NOT_A_VAULT'));
    var iterations = Number(envelope.iterations) || PBKDF2_ITERATIONS;
    var saltBytes = fromB64(envelope.salt);
    return deriveKey(passcode, saltBytes, iterations).then(function (key) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(envelope.iv) }, key, fromB64(envelope.ct))
        .then(function (plain) {
          return {
            value: JSON.parse(dec.decode(plain)),
            keyInfo: { key: key, salt: envelope.salt, iterations: iterations }
          };
        }, function () {
          throw new Error('WRONG_PASSCODE');
        });
    });
  }

  window.JBVault = {
    isAvailable: isAvailable,
    createKey: createKey,
    seal: seal,
    open: open,
    isEnvelope: isEnvelope
  };
})();
