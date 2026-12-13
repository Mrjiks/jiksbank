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
    m = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/);
    if (m) {
      var yy = Number(m[3]);
      if (yy < 100) yy += 2000;
      return utcDay(yy, Number(m[2]), Number(m[1]));
    }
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
      // Many register barcodes end with the purchase date as DDMMYY (e.g. Lidl: ...121226 = 12.12.26).
      // Use it only if it is a real date within the last two years.
      if (!isProduct && !ts && /^\d{12,}$/.test(trimmed)) {
        var tail = trimmed.slice(-6);
        var cand = utcDay(2000 + Number(tail.slice(4, 6)), Number(tail.slice(2, 4)), Number(tail.slice(0, 2)));
        var now = Date.now();
        if (cand && cand <= now + 86400000 && cand >= now - 730 * 86400000) ts = cand;
      }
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
  // Receipt text (copied from a photo with iPhone Live Text)
  // ---------------------------------------------------------------------------
  var CHAINS = ['REWE', 'EDEKA', 'E center', 'Marktkauf', 'LIDL', 'ALDI SÜD', 'ALDI SUED', 'ALDI Nord', 'ALDI', 'NETTO',
    'PENNY', 'KAUFLAND', 'NORMA', 'Globus', 'real', 'tegut', 'famila', 'combi', 'nahkauf', 'Denns', 'Alnatura',
    'BioCompany', 'dm-drogerie markt', 'dm drogerie', 'ROSSMANN', 'MÜLLER', 'Budni', 'IKEA', 'OBI', 'Bauhaus',
    'Hornbach', 'toom', 'Hagebau', 'MediaMarkt', 'Media Markt', 'Saturn', 'Decathlon', 'H&M', 'Primark', 'C&A',
    'TK Maxx', 'Deichmann', 'Thalia', 'Tchibo', 'Action', 'Woolworth', 'TEDi', 'KiK', 'NKD', 'Apotheke', 'Aral',
    'Shell', 'ESSO', 'JET', 'TotalEnergies', 'Agip', 'Star Tankstelle', 'HEM', 'OMV', 'Deutsche Bahn', 'DB Fernverkehr',
    'BVG', 'MVG', 'HVV', 'Starbucks', "McDonald's", 'McDonalds', 'Burger King', 'KFC', 'Subway', 'Vapiano',
    'Nordsee', 'Backwerk', 'Kamps', 'Ditsch', 'Bäckerei', 'Baeckerei', 'Fressnapf', 'Rewe To Go', 'Mix Markt'];

  var SKIP_LINE = /(str(\.|aße|asse)|weg\b|platz\b|allee\b|\b\d{5}\b|tel\.?|telefon|fax|www\.|\.de\b|\.com\b|ust|steuer|st\.?-?nr|uid|kasse|bon\b|beleg|filiale|markt\s*nr|datum|uhrzeit|danke|willkommen|betrag|summe|gesamt|total|\beur\b|kartenzahlung|girocard|terminal|händler|haendler|kundenbeleg|zahlung|^\W*$|^\d)/i;

  function moneyIn(line) {
    var out = [];
    var re = /(-?\d{1,5}(?:[.\s]\d{3})*[.,]\d{2})(?!\d)/g;
    var m;
    while ((m = re.exec(line))) out.push(num(m[1].replace(/\s/g, '')));
    return out.filter(function (n) { return isFinite(n); });
  }

  /** Finds shop, total, date, time and payment method in receipt text. Live Text often lists the
   *  left column (labels) and the right column (prices) separately, so several strategies are tried. */
  function parseReceiptText(text) {
    var lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
      .map(function (l) { return l.replace(/\s+/g, ' ').trim(); })
      .filter(Boolean);
    var all = lines.join('\n');

    // --- shop name
    var merchant = '';
    var lower = all.toLowerCase();
    var bestPos = Infinity;
    // Names that are also ordinary receipt words ("Netto" in the VAT table, "Total", "real") only
    // count near the top of the receipt, where the shop's name is printed.
    var AMBIGUOUS = /^(netto|real|combi|action|jet|hem|total|totalenergies|shell|norma|globus|famila|omv|star tankstelle)$/i;
    var top = lines.slice(0, 6).join('\n').toLowerCase();
    CHAINS.forEach(function (c) {
      var re = new RegExp('(^|[^a-zäöüß])' + c.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-zäöüß])');
      if (!(c.length > 3 || /^[A-ZÄÖÜ&]+$/.test(c))) return;
      var mt = top.match(re);
      var m = mt || (AMBIGUOUS.test(c) ? null : lower.match(re));
      if (!m) return;
      var pos = mt ? m.index : 100000 + m.index; // a match in the header beats one further down
      if (pos < bestPos) {
        bestPos = pos;
        merchant = c;
      }
    });
    if (/^(Bäckerei|Baeckerei|Apotheke)$/.test(merchant)) {
      var gl = lines.find(function (l) { return l.toLowerCase().indexOf(merchant.toLowerCase()) >= 0; }) || merchant;
      merchant = gl.replace(/-?\d{1,5}[.,]\d{2}.*$/, '').trim().slice(0, 40) || merchant;
    } else if (merchant && merchant.length > 3 && merchant.indexOf(' ') < 0 && merchant === merchant.toUpperCase()) {
      merchant = merchant.charAt(0) + merchant.slice(1).toLowerCase();
    }
    if (!merchant) {
      for (var i = 0; i < Math.min(lines.length, 6); i++) {
        var l = lines[i];
        if (/\b\d{5}\b/.test(l) || /^(eur|€)$/i.test(l)) break; // past the address: products follow
        if (l.length >= 3 && l.length <= 40 && /[a-zäöü]{2,}/i.test(l) && !SKIP_LINE.test(l) && !moneyIn(l).length) {
          merchant = l.replace(/[*#=_]+/g, ' ').replace(/\s+/g, ' ').trim();
          break;
        }
      }
    }

    // --- total
    var TOTAL_KW = /(zu zahlen|gesamtbetrag|endbetrag|summe|gesamt|total|zahlbetrag|betrag\b)/i;
    var NOT_TOTAL = /(zwischensumme|netto|mwst|ust|steuer|rückgeld|rueckgeld|zurück|zurueck|gegeben|geg\.|wechselgeld|rabatt|pfand|bonus|punkte|payback|stk|x\s*\d)/i;
    var amount = NaN;
    var how = '';
    for (var a = 0; a < lines.length && !isFinite(amount); a++) {
      if (TOTAL_KW.test(lines[a]) && !NOT_TOTAL.test(lines[a])) {
        var here = moneyIn(lines[a]);
        if (here.length) {
          amount = here[here.length - 1];
          how = 'line';
        } else if (lines[a + 1] && moneyIn(lines[a + 1]).length && !/[a-zäöü]{4,}/i.test(lines[a + 1])) {
          amount = moneyIn(lines[a + 1])[0];
          how = 'next';
        }
      }
    }
    // Live Text sometimes lists all labels, then all prices. Line the two lists up from the end.
    var PRICE_ONLY = /^-?\d{1,5}(?:\.\d{3})*[.,]\d{2}\s*(?:€|EUR|[A-D]|\*)?$/i;
    var firstPrice = -1;
    for (var p = 0; p < lines.length; p++) {
      if (PRICE_ONLY.test(lines[p])) { firstPrice = p; break; }
    }
    if (!isFinite(amount) && firstPrice > 0) {
      var prices = [];
      for (var q = firstPrice; q < lines.length && PRICE_ONLY.test(lines[q]); q++) prices.push(moneyIn(lines[q])[0]);
      var labels = [];
      for (var r = firstPrice - 1; r >= 0 && !moneyIn(lines[r]).length; r--) labels.unshift(lines[r]);
      for (var k = labels.length - 1; k >= 0; k--) {
        if (TOTAL_KW.test(labels[k]) && !NOT_TOTAL.test(labels[k])) {
          var idx = prices.length - 1 - (labels.length - 1 - k);
          if (idx >= 0) {
            amount = prices[idx];
            how = 'columns';
          }
          break;
        }
      }
    }
    // A price that equals the sum of all prices before it is almost certainly the total.
    if (!isFinite(amount)) {
      var seq = [];
      lines.forEach(function (l) {
        if (NOT_TOTAL.test(l) && !PRICE_ONLY.test(l)) return;
        moneyIn(l).forEach(function (n) { seq.push(n); });
      });
      var run = 0;
      for (var t = 0; t < seq.length; t++) {
        if (t >= 2 && seq[t] > 0 && Math.abs(run - seq[t]) < 0.005) {
          amount = seq[t];
          how = 'sum';
          break;
        }
        run += seq[t];
      }
    }
    // Card slips repeat the paid amount: "Betrag EUR 23,45" / "EUR 23,45".
    if (!isFinite(amount)) {
      var eur = all.match(/(?:EUR|€)\s*(-?\d{1,5}(?:\.\d{3})*,\d{2})/i);
      if (eur) {
        amount = num(eur[1]);
        how = 'eur';
      }
    }
    // Last resort: the largest price that is not on a change/cash-given/tax line.
    if (!isFinite(amount)) {
      var cands = [];
      lines.forEach(function (l) {
        if (NOT_TOTAL.test(l) || /\b(bar|cash)\b/i.test(l)) return;
        moneyIn(l).forEach(function (n) { if (n > 0) cands.push(n); });
      });
      if (cands.length) {
        amount = Math.max.apply(null, cands);
        how = 'largest';
      }
    }

    // --- date & time
    var ts = findDate(all);
    // Prefer a time printed next to a date; ignore machine timestamps such as "2026-12-12T14:09:26Z"
    // (they are in UTC and their digits would otherwise be misread).
    var tm = null;
    var dt = all.match(/\d{1,2}[.\/]\d{1,2}[.\/]\d{2,4}\s+(?:um\s+)?([01]?\d|2[0-3]):([0-5]\d)/);
    if (dt) {
      tm = [dt[0], dt[1], dt[2]];
    } else {
      var plain = all.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z?/g, ' ');
      tm = plain.match(/(?:^|[^\d:])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?![\d])/);
    }

    // --- payment
    var pay = '';
    if (/(girocard|ec[- ]?karte|\bkarte\b|kartenzahlung|visa|mastercard|maestro|amex|kontaktlos|apple pay|google pay|debit)/i.test(all)) pay = 'Paid by card';
    else if (/\b(bar|barzahlung|cash)\b/i.test(all)) pay = 'Paid cash';

    return {
      kind: 'receipt-text',
      label: 'Receipt text',
      merchant: merchant,
      amount: isFinite(amount) ? Math.abs(amount) : NaN,
      direction: isFinite(amount) && amount < 0 ? 'credit' : 'debit',
      currency: /€|EUR/i.test(all) ? 'EUR' : '',
      ts: ts,
      time: tm ? ('0' + tm[1]).slice(-2) + ':' + tm[2] : '',
      note: pay,
      unsure: how === 'largest'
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

  var readers = {};
  /** quick = fewer rows checked (fast, for live camera frames); otherwise thorough. */
  function getReader(Z, quick) {
    var key = quick ? 'quick' : 'hard';
    if (readers[key]) return readers[key];
    var F = Z.BarcodeFormat;
    var hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [
      F.QR_CODE, F.DATA_MATRIX, F.PDF_417, F.AZTEC,
      F.CODE_128, F.CODE_39, F.CODE_93, F.ITF, F.CODABAR, F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E
    ]);
    if (!quick) hints.set(Z.DecodeHintType.TRY_HARDER, true);
    var reader = new Z.MultiFormatReader();
    reader.setHints(hints);
    readers[key] = reader;
    return reader;
  }

  /** Grey-scale pixels straight from our work canvas. Unlike ZXing's canvas source, this never
   *  creates extra (full-size) canvases, which matters for iPhone's canvas memory limit. */
  var grayBuf = null;
  function luminanceFrom(Z, canvas) {
    var w = canvas.width;
    var h = canvas.height;
    var data = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    if (!grayBuf || grayBuf.length !== w * h) grayBuf = new Uint8ClampedArray(w * h);
    for (var i = 0, j = 0; i < grayBuf.length; i++, j += 4) {
      grayBuf[i] = (data[j] * 306 + data[j + 1] * 601 + data[j + 2] * 117) >> 10;
    }
    return new Z.RGBLuminanceSource(grayBuf, w, h);
  }

  var lastDecodeError = '';
  function decodeCanvas(Z, canvas, globalBinarizer, quick) {
    var r = getReader(Z, quick);
    try {
      var lum = luminanceFrom(Z, canvas);
      var bin = globalBinarizer && Z.GlobalHistogramBinarizer ? new Z.GlobalHistogramBinarizer(lum) : new Z.HybridBinarizer(lum);
      var bitmap = new Z.BinaryBitmap(bin);
      var res = r.decodeWithState(bitmap);
      return { text: res.getText(), format: Z.BarcodeFormat[res.getBarcodeFormat()] || '' };
    } catch (e) {
      // "Not found" style errors just mean no code in this picture; anything else is a real problem.
      var kind = (e && typeof e.getKind === 'function') ? e.getKind() : '';
      var expected = (Z.NotFoundException && e instanceof Z.NotFoundException) ||
        (Z.FormatException && e instanceof Z.FormatException) ||
        (Z.ChecksumException && e instanceof Z.ChecksumException) ||
        /NotFound|Format|Checksum/.test(kind);
      if (!expected) lastDecodeError = (e && e.message) || kind || String(e);
      return null; // nothing found in this frame
    } finally {
      try { r.reset(); } catch (e2) { /* ignore */ }
    }
  }

  // iPhone Safari caps the total memory of drawing surfaces and frees it slowly. Creating a new
  // canvas for every camera frame exhausts it, after which drawing silently fails. So one work
  // canvas is reused for all decoding and shrunk to nothing when scanning ends.
  var workCanvas = null;
  var workCtx = null;
  function getWork(width, height) {
    if (!workCanvas) {
      workCanvas = document.createElement('canvas');
      workCtx = null;
    }
    workCanvas.width = width;   // resizing also clears it and resets rotation
    workCanvas.height = height;
    if (!workCtx) workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
    if (!workCtx) throw new Error('The phone refused to draw the picture (memory).');
    workCtx.setTransform(1, 0, 0, 1, 0, 0);
    return workCtx;
  }
  function releaseWork() {
    if (workCanvas) {
      workCanvas.width = 0;
      workCanvas.height = 0;
    }
  }

  function drawScaled(source, w, h, maxSide, rotate) {
    var scale = Math.min(1, maxSide / Math.max(w, h));
    var cw = Math.round(w * scale);
    var ch = Math.round(h * scale);
    var ctx = getWork(rotate ? ch : cw, rotate ? cw : ch);
    if (rotate) {
      ctx.translate(ch, 0);
      ctx.rotate(Math.PI / 2);
    }
    ctx.drawImage(source, 0, 0, cw, ch);
    return workCanvas;
  }

  /** Decodes a photo/screenshot file. Resolves {text, format} or null. */
  function decodeFile(file) {
    return loadLib().then(function (Z) {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.style.imageOrientation = 'from-image'; // respect the photo's rotation info
        img.onload = function () {
          var w = img.naturalWidth;
          var h = img.naturalHeight;
          var found = null;
          var problem = '';
          lastDecodeError = '';
          try {
            var attempts = [[1600, false, false], [2400, false, false], [1600, true, false], [1600, false, true]];
            for (var i = 0; i < attempts.length && !found; i++) {
              found = decodeCanvas(Z, drawScaled(img, w, h, attempts[i][0], attempts[i][1]), attempts[i][2]);
            }
            // Still nothing: read overlapping tiles at full sharpness (both ways round).
            // A code that is small in a large photo loses its thin bars when the whole photo is shrunk.
            if (!found && Math.max(w, h) > 1800) {
              var tw = Math.min(w, 1800);
              var th = Math.min(h, 1800);
              var xs = [];
              var ys = [];
              for (var x0 = 0; ; x0 += Math.round(tw / 2)) { xs.push(Math.min(x0, w - tw)); if (x0 + tw >= w) break; }
              for (var y0 = 0; ; y0 += Math.round(th / 2)) { ys.push(Math.min(y0, h - th)); if (y0 + th >= h) break; }
              for (var yi = 0; yi < ys.length && !found; yi++) {
                for (var xi = 0; xi < xs.length && !found; xi++) {
                  var crop = { x: xs[xi], y: ys[yi], w: tw, h: th };
                  var tile = cropCanvas(img, crop, 1800, false);
                  // Quick reads: tiles overlap by half, so every spot lands near the middle of some tile.
                  found = decodeCanvas(Z, tile, false, true) || decodeCanvas(Z, tile, true, true) ||
                    decodeCanvas(Z, cropCanvas(img, crop, 1800, true), false, true);
                }
              }
            }
          } catch (e) {
            found = null;
            problem = (e && e.message) || String(e);
          }
          URL.revokeObjectURL(url);
          releaseWork();
          if (!found) {
            problem = problem || lastDecodeError;
            var err = new Error('No QR code or barcode found in this ' + w + '×' + h + ' picture. ' +
              'Take it closer so the code fills about half the width, in good light and without glare.' +
              (problem ? ' [Details: ' + problem + ']' : ''));
            err.notFound = true;
            reject(err);
            return;
          }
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
  /** Maps the on-screen frame (over a video shown with object-fit: cover) to video pixels. */
  function frameCrop(video, frameEl, vw, vh) {
    var full = { x: 0, y: 0, w: vw, h: vh };
    if (!frameEl) return full;
    var vr = video.getBoundingClientRect();
    var fr = frameEl.getBoundingClientRect();
    if (!vr.width || !fr.width) return full;
    var scale = Math.max(vr.width / vw, vr.height / vh);
    var ox = (vr.width - vw * scale) / 2;
    var oy = (vr.height - vh * scale) / 2;
    // Read a little beyond the drawn frame so codes touching its edge still work.
    var padX = fr.width * 0.08;
    var padY = fr.height * 0.08;
    var x = Math.max(0, (fr.left - vr.left - padX - ox) / scale);
    var y = Math.max(0, (fr.top - vr.top - padY - oy) / scale);
    var w = Math.min(vw - x, (fr.width + padX * 2) / scale);
    var h = Math.min(vh - y, (fr.height + padY * 2) / scale);
    if (w < 50 || h < 50) return full;
    return { x: x, y: y, w: w, h: h };
  }

  function cropCanvas(video, crop, maxSide, rotate) {
    var scale = Math.min(1, maxSide / Math.max(crop.w, crop.h));
    var cw = Math.round(crop.w * scale);
    var ch = Math.round(crop.h * scale);
    var ctx = getWork(rotate ? ch : cw, rotate ? cw : ch);
    if (rotate) {
      ctx.translate(ch, 0);
      ctx.rotate(Math.PI / 2);
    }
    ctx.drawImage(video, crop.x, crop.y, crop.w, crop.h, 0, 0, cw, ch);
    return workCanvas;
  }

  function startCamera(video, onFound, onError, frameEl, onProgress) {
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
      releaseWork();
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
          // Ask for continuous focus where the browser supports it (ignored elsewhere).
          try {
            var track = s.getVideoTracks()[0];
            var caps = track.getCapabilities ? track.getCapabilities() : {};
            if (caps.focusMode && caps.focusMode.indexOf('continuous') >= 0) {
              track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(function () {});
            }
          } catch (e) { /* not supported */ }

          var frame = 0;
          var lastError = '';
          var brightness = -1;
          var startedAt = Date.now();
          function report() {
            if (!onProgress) return;
            onProgress({
              checks: frame,
              width: video.videoWidth || 0,
              height: video.videoHeight || 0,
              brightness: brightness,
              seconds: Math.round((Date.now() - startedAt) / 1000),
              error: lastError
            });
          }
          function measureBrightness() {
            try {
              var tc = getWork(32, 32);
              tc.drawImage(video, 0, 0, 32, 32);
              var d = tc.getImageData(0, 0, 32, 32).data;
              var sum = 0;
              for (var i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
              brightness = Math.round(sum / (d.length / 4) / 3);
            } catch (e) {
              lastError = 'picture: ' + (e && e.message ? e.message : e);
            }
          }
          function tick() {
            if (stopped) return;
            try {
              tickInner();
            } catch (e) {
              busy = false;
              lastError = (e && e.message) ? e.message : String(e);
            }
            if (frame % 10 === 0) report();
            if (!stopped) timer = setTimeout(tick, 60);
          }
          function tickInner() {
            if (!video.videoWidth) {
              // No picture yet: nudge playback (iOS sometimes pauses the preview) and report.
              if (video.paused) video.play().catch(function () {});
              report();
              return;
            }
            if (!busy) {
              busy = true;
              frame++;
              if (frame % 15 === 1) measureBrightness();
              var vw = video.videoWidth;
              var vh = video.videoHeight;
              var crop = frameCrop(video, frameEl, vw, vh);
              // Cycle through several ways of looking at the picture (quick reads most of the time,
              // a thorough read every few frames):
              // 0, 2, 4) the area inside the on-screen frame, full sharpness, quick
              // 1) the same area turned 90° (barcodes held sideways), quick
              // 3) the same area with a different black/white method (faint thermal prints), thorough
              // 5) the same area, thorough
              var pass = frame % 6;
              var c = cropCanvas(video, crop, 1600, pass === 1);
              var res = decodeCanvas(Z, c, pass === 3, !(pass === 3 || pass === 5));
              busy = false;
              if (res && res.text) {
                stop();
                onFound(res);
              }
            }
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

  var api = { build: '13.8.1', interpret: interpret, parseReceiptText: parseReceiptText, decodeFile: decodeFile, startCamera: startCamera, loadLib: loadLib };
  root.JBScan = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
