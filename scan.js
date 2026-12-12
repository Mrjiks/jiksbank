/* JiksBank scanner: reads QR codes and barcodes with the camera or from a photo, entirely on the
 * device, and turns what they contain into transaction details.
 * The decoding library (vendor/zxing.min.js) is loaded only the first time you scan. */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  function num(s) {
    var t = String(s == null ? '' : s).trim().replace(/[^\d.,-]/g, '');
    if (!t) return NaN;
    var m = t.match(/^(-?)(.*?)([.,])(\d{1,2})$/);
    if (m) return parseFloat(m[1] + m[2].replace(/[.,]/g, '') + '.' + m[4]);
    return parseFloat(t.replace(/[.,]/g, ''));
  }

  function utcDay(y, mo, d) {
    if (!(y > 1990 && y < 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
    var ts = Date.UTC(y, mo - 1, d);
    return new Date(ts).getUTCDate() === d ? ts : null;
  }

  /** ISO timestamp ("2026-12-14T08:56:10.000Z" or without zone) -> local calendar day + time. */
  function fromIso(s) {
    var d = new Date(String(s || '').trim());
    if (isNaN(d.getTime())) return null;
    return {
      ts: Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()),
      time: ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2)
    };
  }

  function findDate(text) {
    var m = text.match(/\b(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})\b/);
    if (m) {
      var y = Number(m[3]);
      if (y < 100) y += 2000;
      var ts = utcDay(y, Number(m[2]), Number(m[1]));
      if (ts) return ts;
    }
    m = text.match(/\b(\d{4})-(\d{2})-(\d{2})/);
    if (m) return utcDay(Number(m[1]), Number(m[2]), Number(m[3]));
    return null;
  }

  function findAmount(text) {
    var patterns = [
      /(?:summe|gesamt|total|betrag|amount|zu zahlen|brutto)\D{0,12}?(-?\d{1,6}(?:[.,]\d{3})*[.,]\d{2})\b/i,
      /(?:EUR|€|CHF|USD|\$|£)\s*(-?\d{1,6}(?:[.,]\d{3})*[.,]\d{2})\b/i,
      /(-?\d{1,6}(?:[.,]\d{3})*[.,]\d{2})\s*(?:EUR|€|CHF|USD|£)/i
    ];
    for (var i = 0; i < patterns.length; i++) {
      var m = text.match(patterns[i]);
      if (m) {
        var n = num(m[1]);
        if (isFinite(n) && n !== 0) return n;
      }
    }
    return NaN;
  }

  function lastFour(iban) {
    var s = String(iban || '').replace(/\s+/g, '');
    return s.length > 4 ? '…' + s.slice(-4) : s;
  }

  // ---------------------------------------------------------------------------
  // Recognising what a code contains
  // ---------------------------------------------------------------------------
  /** EPC / GiroCode (SEPA payment QR on invoices). */
  function parseEpc(lines) {
    var name = (lines[5] || '').trim();
    var iban = (lines[6] || '').trim();
    var amtRaw = (lines[7] || '').trim();
    var currency = (amtRaw.match(/^[A-Z]{3}/) || ['EUR'])[0];
    var amount = num(amtRaw.replace(/^[A-Z]{3}/, ''));
    var ref = (lines[9] || '').trim();
    var text = (lines[10] || '').trim();
    var info = (lines[11] || '').trim();
    var noteParts = [text || ref, iban ? 'IBAN ' + lastFour(iban) : '', info].filter(Boolean);
    return {
      kind: 'girocode',
      label: 'GiroCode payment',
      merchant: name,
      amount: isFinite(amount) ? amount : NaN,
      direction: 'debit',
      currency: currency,
      ts: null,
      note: noteParts.join(' • ')
    };
  }

  /** Swiss QR-bill. */
  function parseSpc(lines) {
    var amount = num(lines[18]);
    var msg = (lines[29] || '').trim() || (lines[28] || '').trim();
    return {
      kind: 'qrbill',
      label: 'Swiss QR-bill',
      merchant: (lines[5] || '').trim(),
      amount: isFinite(amount) ? amount : NaN,
      direction: 'debit',
      currency: (lines[19] || 'CHF').trim(),
      ts: null,
      note: [msg, lines[3] ? 'IBAN ' + lastFour(lines[3]) : ''].filter(Boolean).join(' • ')
    };
  }

  /** German cash-register receipt QR (KassenSichV / TSE):
   *  V0;<register>;Kassenbeleg-V1;Beleg^<gross per VAT rate _-separated>^<payments>;<tx no>;<sig counter>;<start>;<end>;... */
  function parseTse(text) {
    var f = text.split(';');
    var processType = f[2] || '';
    var data = f[3] || '';
    var parts = data.split('^');
    var amount = NaN;
    if (parts.length >= 2) {
      var gross = parts[1].split('_').map(num).filter(isFinite);
      if (gross.length) amount = gross.reduce(function (a, b) { return a + b; }, 0);
    }
    if ((!isFinite(amount) || amount === 0) && parts.length >= 3) {
      var paid = parts[2].split('_').map(function (p) { return num(p.split(':')[0]); }).filter(isFinite);
      if (paid.length) amount = paid.reduce(function (a, b) { return a + b; }, 0);
    }
    amount = Math.round(amount * 100) / 100;
    var when = fromIso(f[7]) || fromIso(f[6]);
    var payments = parts.length >= 3 ? parts[2].split('_').map(function (p) { return p.split(':')[1] || ''; }).filter(Boolean) : [];
    var payNote = payments.length ? (payments.indexOf('Bar') >= 0 && payments.length === 1 ? 'Paid cash' : 'Paid by card') : '';
    var note = ['Receipt' + (f[4] ? ' #' + f[4] : ''), payNote].filter(Boolean).join(' • ');
    return {
      kind: 'receipt',
      label: 'Shop receipt' + (/beleg/i.test(processType) ? '' : ' (' + processType + ')'),
      merchant: '',
      amount: isFinite(amount) ? Math.abs(amount) : NaN,
      direction: isFinite(amount) && amount < 0 ? 'credit' : 'debit',
      currency: 'EUR',
      ts: when ? when.ts : null,
      time: when ? when.time : '',
      note: note
    };
  }

  var ONE_D = /^(CODE_128|CODE_39|CODE_93|CODABAR|ITF|EAN_13|EAN_8|UPC_A|UPC_E|RSS_14|RSS_EXPANDED)$/;

  /** Turns the decoded text of any code into suggested transaction details. */
  function interpret(text, format) {
    var raw = String(text || '').replace(/\r\n?/g, '\n');
    var trimmed = raw.trim();
    var lines = raw.split('\n');

    if (lines[0] && lines[0].trim() === 'BCD' && lines.length >= 7) return parseEpc(lines);
    if (lines[0] && lines[0].trim() === 'SPC' && lines.length >= 20) return parseSpc(lines);
    if (/^V0;/.test(trimmed) && trimmed.split(';').length >= 8) return parseTse(trimmed);

    var amount = findAmount(trimmed);
    var ts = findDate(trimmed);

    if (ONE_D.test(format || '')) {
      var isProduct = /^(EAN_13|EAN_8|UPC_A|UPC_E)$/.test(format);
      return {
        kind: 'barcode',
        label: isProduct ? 'Product barcode' : 'Receipt barcode',
        merchant: '',
        amount: amount,
        direction: 'debit',
        currency: '',
        ts: ts,
        note: (isProduct ? 'Product ' : 'Receipt code ') + trimmed.slice(0, 60),
        sparse: true
      };
    }

    var isUrl = /^https?:\/\//i.test(trimmed);
    var host = '';
    if (isUrl) {
      try { host = new URL(trimmed).hostname.replace(/^www\./, ''); } catch (e) { host = ''; }
    }
    return {
      kind: isUrl ? 'link' : 'text',
      label: isUrl ? 'Link QR code' : 'QR code',
      merchant: '',
      amount: amount,
      direction: 'debit',
      currency: '',
      ts: ts,
      note: isUrl ? 'E-receipt link: ' + host : trimmed.replace(/\s+/g, ' ').slice(0, 120),
      sparse: !isFinite(amount)
    };
  }

  // ---------------------------------------------------------------------------
  // Decoding (ZXing, loaded on demand)
  // ---------------------------------------------------------------------------
  var libPromise = null;
  function loadLib() {
    if (root.ZXing) return Promise.resolve(root.ZXing);
    if (libPromise) return libPromise;
    libPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'vendor/zxing.min.js';
      s.onload = function () { root.ZXing ? resolve(root.ZXing) : reject(new Error('Scanner failed to load.')); };
      s.onerror = function () { libPromise = null; reject(new Error('Scanner failed to load.')); };
      document.head.appendChild(s);
    });
    return libPromise;
  }

  var reader = null;
  function getReader(Z) {
    if (reader) return reader;
    var F = Z.BarcodeFormat;
    var hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [
      F.QR_CODE, F.DATA_MATRIX, F.PDF_417, F.AZTEC,
      F.CODE_128, F.CODE_39, F.CODE_93, F.ITF, F.CODABAR, F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E
    ]);
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    reader = new Z.MultiFormatReader();
    reader.setHints(hints);
    return reader;
  }

  function decodeCanvas(Z, canvas) {
    var r = getReader(Z);
    try {
      var bitmap = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(canvas)));
      var res = r.decodeWithState(bitmap);
      return { text: res.getText(), format: Z.BarcodeFormat[res.getBarcodeFormat()] || '' };
    } catch (e) {
      return null; // nothing found in this frame
    } finally {
      try { r.reset(); } catch (e2) { /* ignore */ }
    }
  }

  function drawScaled(source, w, h, maxSide, rotate) {
    var scale = Math.min(1, maxSide / Math.max(w, h));
    var cw = Math.round(w * scale);
    var ch = Math.round(h * scale);
    var c = document.createElement('canvas');
    c.width = rotate ? ch : cw;
    c.height = rotate ? cw : ch;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    if (rotate) {
      ctx.translate(ch, 0);
      ctx.rotate(Math.PI / 2);
    }
    ctx.drawImage(source, 0, 0, cw, ch);
    return c;
  }

  /** Decodes a photo/screenshot file. Resolves {text, format} or null. */
  function decodeFile(file) {
    return loadLib().then(function (Z) {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () {
          var w = img.naturalWidth;
          var h = img.naturalHeight;
          var found = null;
          var attempts = [[1600, false], [900, false], [2400, false], [1600, true]];
          for (var i = 0; i < attempts.length && !found; i++) {
            found = decodeCanvas(Z, drawScaled(img, w, h, attempts[i][0], attempts[i][1]));
          }
          URL.revokeObjectURL(url);
          resolve(found);
        };
        img.onerror = function () {
          URL.revokeObjectURL(url);
          reject(new Error('This image could not be opened.'));
        };
        img.src = url;
      });
    });
  }

  /** Starts the camera in the given <video>. Calls onFound({text, format}) once, then stops.
   *  Returns a promise of a stop() function. */
  function startCamera(video, onFound, onError) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return Promise.reject(new Error('Camera is not available here. Use "From photo" instead.'));
    }
    var stream = null;
    var timer = null;
    var stopped = false;
    var busy = false;

    function stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      video.srcObject = null;
    }

    return loadLib().then(function (Z) {
      return navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
      }).then(function (s) {
        stream = s;
        if (stopped) { stop(); return stop; }
        video.setAttribute('playsinline', '');
        video.muted = true;
        video.srcObject = s;
        return video.play().catch(function () { /* iOS may need a tap; frames still arrive */ }).then(function () {
          var frame = 0;
          function tick() {
            if (stopped) return;
            if (!busy && video.videoWidth) {
              busy = true;
              frame++;
              // Alternate between the full frame and a sharper centre crop, which helps small receipt codes.
              var vw = video.videoWidth;
              var vh = video.videoHeight;
              var c;
              if (frame % 2) {
                c = drawScaled(video, vw, vh, 1280, false);
              } else {
                var cw = Math.round(vw * 0.6);
                var chh = Math.round(vh * 0.6);
                c = document.createElement('canvas');
                c.width = cw;
                c.height = chh;
                c.getContext('2d', { willReadFrequently: true }).drawImage(video, (vw - cw) / 2, (vh - chh) / 2, cw, chh, 0, 0, cw, chh);
              }
              var res = decodeCanvas(Z, c);
              busy = false;
              if (res && res.text) {
                stop();
                onFound(res);
                return;
              }
            }
            timer = setTimeout(tick, 180);
          }
          tick();
          return stop;
        });
      });
    }).catch(function (err) {
      stop();
      var msg = err && err.name === 'NotAllowedError'
        ? 'Camera access was blocked. Allow it in iPhone Settings → Safari → Camera (or use "From photo").'
        : (err && err.message) || 'The camera could not be started.';
      if (onError) onError(new Error(msg));
      throw new Error(msg);
    });
  }

  var api = { interpret: interpret, decodeFile: decodeFile, startCamera: startCamera, loadLib: loadLib };
  root.JBScan = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
