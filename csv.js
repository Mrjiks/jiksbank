/* JiksBank bank-CSV parsing helpers (pure functions, no DOM).
 * Handles comma / semicolon / tab files, preamble lines before the header,
 * European (1.234,56) and US (1,234.56) numbers, and common EN/DE/FR/ES/NL column names. */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------------------
  // Text decoding & CSV tokenising
  // ---------------------------------------------------------------------------
  function decode(buffer) {
    var bytes = new Uint8Array(buffer);
    var text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (_) {
      // Many German/European banks still export Windows-1252 / ISO-8859-1.
      text = new TextDecoder('windows-1252').decode(bytes);
    }
    return text.replace(/^﻿/, '');
  }

  function detectDelimiter(text) {
    var lines = text.split(/\r?\n/).filter(function (l) { return l.trim(); }).slice(0, 40);
    var best = ',';
    var bestScore = -1;
    [';', ',', '\t', '|'].forEach(function (d) {
      var counts = {};
      lines.forEach(function (line) {
        var n = 0;
        var inQ = false;
        for (var i = 0; i < line.length; i++) {
          var ch = line[i];
          if (ch === '"') inQ = !inQ;
          else if (ch === d && !inQ) n++;
        }
        if (n > 0) counts[n] = (counts[n] || 0) + 1;
      });
      Object.keys(counts).forEach(function (k) {
        var score = counts[k] * 100 + Number(k);
        if (score > bestScore) {
          bestScore = score;
          best = d;
        }
      });
    });
    return best;
  }

  function parse(text, delimiter) {
    var d = delimiter || detectDelimiter(text);
    var rows = [];
    var row = [];
    var field = '';
    var inQ = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (inQ) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQ = false;
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQ = true;
      } else if (ch === d) {
        row.push(field);
        field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
    if (field !== '' || row.length) {
      row.push(field);
      rows.push(row);
    }
    rows = rows.map(function (r) { return r.map(function (c) { return c.trim(); }); })
      .filter(function (r) { return r.some(function (c) { return c !== ''; }); });
    return { delimiter: d, rows: rows };
  }

  // ---------------------------------------------------------------------------
  // Header recognition
  // ---------------------------------------------------------------------------
  function norm(s) {
    return String(s || '').toLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .replace(/[éèê]/g, 'e').replace(/[áà]/g, 'a').replace(/ó/g, 'o')
      .replace(/\s+/g, ' ').trim();
  }

  // Keywords in priority order. Short generic words only match the whole header (exact: true).
  var FIELD_KEYWORDS = {
    date: ['buchungstag', 'buchungsdatum', { k: 'buchung', exact: true }, 'booking date', 'booking day', 'transaction date',
      'completed date', 'posting date', 'posting day', 'entry date', 'day of entry', 'post date', 'date', 'datum', 'fecha',
      'date operation', 'boekingsdatum', 'started date', 'valutadatum', 'wertstellung', 'value date', { k: 'data', exact: true }],
    amount: ['betrag', 'amount', 'umsatz', 'montant', 'importe', 'bedrag', 'importo', 'transaction amount',
      { k: 'value', exact: true }, { k: 'sum', exact: true }],
    debit: ['money out', 'paid out', 'withdrawal', 'debit', 'soll', 'ausgang', 'belastung', { k: 'out', exact: true }],
    credit: ['money in', 'paid in', 'deposit', 'credit', 'haben', 'eingang', { k: 'in', exact: true }],
    desc: ['beguenstigter/zahlungspflichtiger', 'beneficiary/payer', 'payee/payer', 'zahlungsempfaenger', 'auftraggeber',
      'beneficiary', 'payee', 'payer', 'recipient', 'merchant', 'partner name', 'counterparty', 'empfaenger', 'beguenstigter',
      { k: 'name', exact: true }, 'description', 'beschreibung', 'libelle', 'concepto', 'omschrijving', 'details',
      'buchungstext', 'verwendungszweck', 'purpose', 'payment reference', { k: 'reference', exact: true }, 'memo'],
    descCredit: ['zahlungspflichtig'],
    desc2: ['verwendungszweck', 'purpose', 'payment reference', { k: 'reference', exact: true }, 'remittance', 'memo',
      'description', 'buchungstext', 'posting text', 'booking text', 'details', 'mitteilung', 'communication'],
    balance: ['saldo', 'kontostand', 'balance', 'solde'],
    currency: ['waehrung', 'currency', 'devise', 'moneda', 'valuta'],
    category: ['category', 'kategorie', 'categorie']
  };

  // Columns that contain these words are identifiers or side amounts, never the main
  // description or amount (e.g. "Mandate reference", "Creditor ID", "Original amount").
  var NEVER_MAIN = /mandat|glaeubiger|creditor|kundenreferenz|customer ref|end-to-end|sammler|collective|ursprung|original|auslagen|charge|fee|gebuehr|iban|bic|konto|account|kontonummer|blz|sort code|exchange|rate|kurs|id$/;

  function scoreHeader(header, keywords, field) {
    var h = norm(header);
    if (!h) return 0;
    if ((field === 'desc' || field === 'desc2' || field === 'amount' || field === 'descCredit') && NEVER_MAIN.test(h)) return 0;
    for (var i = 0; i < keywords.length; i++) {
      var kw = keywords[i];
      var k = typeof kw === 'string' ? kw : kw.k;
      var exact = typeof kw === 'object' && kw.exact;
      // Keyword priority dominates; match quality (exact > prefix > contains) breaks ties.
      var base = (keywords.length - i) * 10;
      if (h === k) return base + 3;
      if (exact) continue;
      if (h.indexOf(k) === 0) return base + 2;
      if (h.indexOf(k) > 0) return base + 1;
    }
    return 0;
  }

  function guessColumns(headers) {
    var used = {};
    var guess = {};
    var order = ['date', 'amount', 'debit', 'credit', 'balance', 'currency', 'category', 'desc', 'descCredit', 'desc2'];
    order.forEach(function (field) {
      var bestIdx = -1;
      var bestScore = 0;
      headers.forEach(function (h, idx) {
        if (used[idx]) return;
        var s = scoreHeader(h, FIELD_KEYWORDS[field], field);
        if (s > bestScore) {
          bestScore = s;
          bestIdx = idx;
        }
      });
      guess[field] = bestIdx;
      if (bestIdx >= 0) used[bestIdx] = true;
    });
    // A single signed amount column wins over separate debit/credit columns.
    if (guess.amount >= 0) {
      guess.debit = -1;
      guess.credit = -1;
    } else if (guess.debit < 0 || guess.credit < 0) {
      guess.debit = -1;
      guess.credit = -1;
    }
    // A payer column alone is still the best description we have.
    if (guess.descCredit >= 0 && guess.desc < 0) {
      guess.desc = guess.descCredit;
      guess.descCredit = -1;
    }
    if (guess.date === guess.balance) guess.balance = -1;
    return guess;
  }

  function looksLikeDate(s) {
    return /^\s*(\d{1,4})[.\/-](\d{1,2})[.\/-](\d{1,4})/.test(String(s || ''));
  }

  function findHeaderIndex(rows) {
    var limit = Math.min(rows.length, 40);
    for (var i = 0; i < limit; i++) {
      var r = rows[i];
      if (r.length < 2) continue;
      var hits = 0;
      var hasDate = false;
      var hasMoney = false;
      r.forEach(function (c) {
        if (scoreHeader(c, FIELD_KEYWORDS.date)) { hits++; hasDate = true; }
        if (scoreHeader(c, FIELD_KEYWORDS.amount) || scoreHeader(c, FIELD_KEYWORDS.debit) || scoreHeader(c, FIELD_KEYWORDS.credit)) { hits++; hasMoney = true; }
        else if (scoreHeader(c, FIELD_KEYWORDS.desc)) hits++;
      });
      if (hasDate && hasMoney && hits >= 2 && !r.some(looksLikeDate)) return i;
    }
    // No recognisable header: if the first row already holds data, the file has no header.
    if (rows[0] && rows[0].some(looksLikeDate)) return -1;
    // Otherwise take the first row that has the most common column count.
    var counts = {};
    rows.forEach(function (r) { counts[r.length] = (counts[r.length] || 0) + 1; });
    var mode = Number(Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })[0]);
    for (var j = 0; j < rows.length; j++) if (rows[j].length === mode) return j;
    return 0;
  }

  // ---------------------------------------------------------------------------
  // Numbers & dates
  // ---------------------------------------------------------------------------
  function detectDecimal(samples, delimiter) {
    var comma = 0;
    var dot = 0;
    samples.forEach(function (s) {
      var t = String(s || '').replace(/[^\d.,]/g, '');
      if (/,\d{1,2}$/.test(t)) comma++;
      else if (/\.\d{1,2}$/.test(t)) dot++;
      else if (/\.\d{3}$/.test(t) && t.indexOf(',') < 0) comma += 0.5; // "1.234" = thousands
      else if (/,\d{3}$/.test(t) && t.indexOf('.') < 0) dot += 0.5;
    });
    if (comma === dot) return delimiter === ';' ? ',' : '.';
    return comma > dot ? ',' : '.';
  }

  /** Parses a money value. The separator before the last 1-2 digits is always the decimal point,
   *  whatever the file-wide setting says ("-630.00" and "-630,00" both give -630). The setting only
   *  decides genuinely ambiguous values such as "1.234" (= 1234 with ',' decimals, 1.234 with '.'). */
  function parseAmount(raw, decimal) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s || !/\d/.test(s)) return NaN;
    var neg = /^[-−–]/.test(s) || /[-−–]\s*$/.test(s) || /^\(.*\)$/.test(s) || /-\s*\d/.test(s);
    var t = s.replace(/[^\d.,]/g, '');
    var m = t.match(/^(.*?)([.,])(\d{1,2})$/);
    var n;
    if (m) {
      n = parseFloat(m[1].replace(/[.,]/g, '') + '.' + m[3]);
    } else {
      var both = t.indexOf('.') >= 0 && t.indexOf(',') >= 0;
      var last = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
      if (both && last >= 0) {
        n = parseFloat(t.slice(0, last).replace(/[.,]/g, '') + '.' + t.slice(last + 1));
      } else if (decimal === ',') {
        n = parseFloat(t.replace(/\./g, '').replace(',', '.'));
      } else {
        n = parseFloat(t.replace(/,/g, ''));
      }
    }
    if (!isFinite(n)) return NaN;
    return neg ? -n : n;
  }

  var MONTHS = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
    mrz: 3, maer: 3, mai: 5, okt: 10, dez: 12, janv: 1, fevr: 2, mars: 3, avr: 4, juin: 6, juil: 7, aout: 8,
    ene: 1, abr: 4, ago: 8, dic: 12, mei: 5
  };

  function ymdToTs(y, m, d) {
    if (y < 100) y += 2000;
    if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null;
    var ts = Date.UTC(y, m - 1, d);
    var check = new Date(ts);
    if (check.getUTCDate() !== d) return null;
    return ts;
  }

  /** fmt: 'DMY' | 'MDY' | 'YMD' | 'TEXT'. Returns UTC ms at midnight or null. */
  function parseDate(raw, fmt) {
    var s = String(raw || '').trim();
    if (!s) return null;
    if (fmt === 'TEXT' || /[a-z]{3}/i.test(s)) {
      var mName = norm(s).match(/[a-z]{3,4}/);
      var nums = s.match(/\d+/g);
      if (!mName || !nums || nums.length < 2) return null;
      var mon = MONTHS[mName[0]] || MONTHS[mName[0].slice(0, 3)];
      if (!mon) return null;
      var yr = nums.find(function (n) { return n.length === 4; }) || nums[nums.length - 1];
      var dy = nums.find(function (n) { return n !== yr && n.length <= 2; });
      return dy ? ymdToTs(Number(yr), mon, Number(dy)) : null;
    }
    var m = s.match(/(\d{1,4})[.\/\-\s](\d{1,2})[.\/\-\s](\d{1,4})/);
    if (!m) return null;
    var a = Number(m[1]);
    var b = Number(m[2]);
    var c = Number(m[3]);
    if (m[1].length === 4) return ymdToTs(a, b, c);
    if (fmt === 'YMD') return null;
    if (fmt === 'MDY') return ymdToTs(c, a, b);
    return ymdToTs(c, b, a);
  }

  /** True when every sample reads as a valid date both day-first and month-first. */
  function isDateAmbiguous(samples) {
    var clean = samples.filter(function (s) { return String(s || '').trim(); });
    if (!clean.length) return false;
    return clean.every(function (s) {
      return !/^\s*\d{4}/.test(s) && !/[a-z]{3}/i.test(s) && parseDate(s, 'DMY') !== null && parseDate(s, 'MDY') !== null;
    });
  }

  function detectDateFormat(samples, preferMonthFirst) {
    var clean = samples.filter(function (s) { return String(s || '').trim(); });
    if (preferMonthFirst && isDateAmbiguous(clean)) return 'MDY';
    if (!clean.length) return 'DMY';
    if (clean.every(function (s) { return /^\s*\d{4}[.\/-]/.test(s); })) return 'YMD';
    if (clean.some(function (s) { return /[a-z]{3}/i.test(s); })) return 'TEXT';
    var dmyOk = 0;
    var mdyOk = 0;
    clean.forEach(function (s) {
      if (parseDate(s, 'DMY') !== null) dmyOk++;
      if (parseDate(s, 'MDY') !== null) mdyOk++;
    });
    if (dmyOk !== mdyOk) return dmyOk > mdyOk ? 'DMY' : 'MDY';
    // Ambiguous (all days <= 12): bank exports are sorted, so pick the reading that is more monotonic.
    function breaks(fmt) {
      var ts = clean.map(function (s) { return parseDate(s, fmt); });
      var asc = 0;
      var desc = 0;
      for (var i = 1; i < ts.length; i++) {
        if (ts[i] < ts[i - 1]) asc++;
        if (ts[i] > ts[i - 1]) desc++;
      }
      return Math.min(asc, desc);
    }
    var dBreaks = breaks('DMY');
    var mBreaks = breaks('MDY');
    if (dBreaks !== mBreaks) return dBreaks < mBreaks ? 'DMY' : 'MDY';
    return 'DMY';
  }

  // ---------------------------------------------------------------------------
  // Analysis & row building
  // ---------------------------------------------------------------------------
  function analyze(text) {
    var parsed = parse(text);
    var rows = parsed.rows;
    var headerIndex = findHeaderIndex(rows);
    var width = 0;
    rows.forEach(function (r) { if (r.length > width) width = r.length; });
    var headers;
    if (headerIndex >= 0) {
      headers = rows[headerIndex].slice();
    } else {
      headers = [];
    }
    for (var i = headers.length; i < width; i++) headers.push('');
    headers = headers.map(function (h, idx) { return h || ('Column ' + (idx + 1)); });
    var dataRows = rows.slice(headerIndex + 1).filter(function (r) { return r.length >= 2; });
    var guess = headerIndex >= 0 ? guessColumns(headers) : { date: -1, amount: -1, debit: -1, credit: -1, desc: -1, desc2: -1, descCredit: -1, balance: -1, currency: -1, category: -1 };

    if (headerIndex < 0 && dataRows[0]) {
      dataRows[0].forEach(function (c, idx) {
        if (guess.date < 0 && looksLikeDate(c)) guess.date = idx;
        else if (guess.amount < 0 && /^[-+(]?\s*[\d.,]+\s*[-)]?$/.test(c) && /\d[.,]\d{2}\b/.test(c)) guess.amount = idx;
        else if (guess.desc < 0 && /[a-z]{3}/i.test(c)) guess.desc = idx;
      });
    }

    var paypal = headerIndex >= 0 ? paypalTransform(headers, dataRows) : null;
    if (paypal) {
      headers = paypal.headers;
      dataRows = paypal.rows;
      guess = paypal.guess;
    }

    var sample = dataRows.slice(0, 60);
    var dateSamples = guess.date >= 0 ? sample.map(function (r) { return r[guess.date]; }) : [];
    var moneyCols = [guess.amount, guess.debit, guess.credit, guess.balance].filter(function (x) { return x >= 0; });
    var moneySamples = [];
    sample.forEach(function (r) { moneyCols.forEach(function (c) { if (r[c]) moneySamples.push(r[c]); }); });

    return {
      delimiter: parsed.delimiter,
      headerIndex: headerIndex,
      headers: headers,
      dataRows: dataRows,
      guess: guess,
      dateFormat: detectDateFormat(dateSamples),
      decimal: detectDecimal(moneySamples, parsed.delimiter),
      centsLikely: looksLikeCents(dataRows, moneyCols),
      signature: (paypal ? 'paypal|' : '') + headers.map(norm).join('|'),
      paypal: paypal ? paypal.info : null
    };
  }

  /**
   * PayPal activity exports list every internal step of a payment: the purchase itself, the bank or
   * card top-up that paid for it, currency conversions, and withdrawals to the bank. Only rows with a
   * counterparty (Name) are real money events; the rest would double-count. This keeps those, uses
   * the Net amount (after fees), takes the home-currency amount from the matching conversion row for
   * foreign-currency payments, and gives each row PayPal's Transaction ID for exact re-import matching.
   */
  function paypalTransform(headers, rows) {
    var h = {};
    headers.forEach(function (name, idx) { h[norm(name)] = idx; });
    var need = ['date', 'name', 'description', 'currency', 'gross', 'net', 'balance', 'transaction id', 'reference txn id'];
    for (var i = 0; i < need.length; i++) if (h[need[i]] === undefined) return null;
    function get(r, key) { var idx = h[key]; return idx !== undefined && idx < r.length ? String(r[idx]).trim() : ''; }
    function num(v) { var n = parseAmount(v, v.indexOf(',') > v.indexOf('.') ? ',' : '.'); return isFinite(n) ? n : 0; }

    // Home currency = the one most rows are in.
    var curCount = {};
    rows.forEach(function (r) { var c = get(r, 'currency').toUpperCase(); if (c) curCount[c] = (curCount[c] || 0) + 1; });
    var home = Object.keys(curCount).sort(function (a, b) { return curCount[b] - curCount[a]; })[0] || '';

    // Rows that belong to each payment (its own row plus funding/conversion rows that reference it).
    var groups = {};
    rows.forEach(function (r, idx) {
      [get(r, 'transaction id'), get(r, 'reference txn id')].forEach(function (id) {
        if (!id) return;
        (groups[id] = groups[id] || []).push(idx);
      });
    });

    var out = [];
    var info = { home: home, kept: 0, internal: 0, converted: 0, foreignLeft: 0 };
    rows.forEach(function (r) {
      var name = get(r, 'name');
      if (!name) { info.internal++; return; }
      var id = get(r, 'transaction id');
      var cur = get(r, 'currency').toUpperCase();
      var amount = num(get(r, 'net'));
      var related = (groups[id] || []).map(function (k) { return rows[k]; });
      if (cur && home && cur !== home) {
        var conv = related.filter(function (x) {
          return x !== r && get(x, 'currency').toUpperCase() === home && /conversion/i.test(get(x, 'description'));
        });
        if (conv.length) {
          amount = conv.reduce(function (s, x) { return s + num(get(x, 'net') || get(x, 'gross')); }, 0);
          cur = home;
          info.converted++;
        } else {
          info.foreignLeft++;
        }
      }
      // PayPal balance once this payment's funding has settled (last related row in the home currency).
      var bal = '';
      for (var k = related.length - 1; k >= 0; k--) {
        if (get(related[k], 'currency').toUpperCase() === home) { bal = get(related[k], 'balance'); break; }
      }
      info.kept++;
      out.push([
        get(r, 'date'),
        name,
        get(r, 'description') + (h['invoice id'] !== undefined && get(r, 'invoice id') ? ' · Invoice ' + get(r, 'invoice id') : ''),
        (Math.round(amount * 100) / 100).toFixed(2),
        cur,
        bal,
        id,
        h.time !== undefined ? get(r, 'time') : ''
      ]);
    });
    return {
      headers: ['Date', 'Name', 'Type', 'Amount', 'Currency', 'Balance', 'Transaction ID', 'Time'],
      rows: out,
      guess: { date: 0, desc: 1, desc2: 2, amount: 3, currency: 4, balance: 5, uid: 6, time: 7, debit: -1, credit: -1, descCredit: -1, category: -1 },
      info: info
    };
  }

  /** Bank exports virtually always write cents ("-630.00" / "-630,00"). If no amount in the whole
   *  file has a decimal separator and several have 3+ digits, the file stores cents ("-63000"). */
  function looksLikeCents(rows, cols) {
    var total = 0;
    var big = 0;
    for (var i = 0; i < rows.length; i++) {
      for (var j = 0; j < cols.length; j++) {
        var v = String(rows[i][cols[j]] || '').trim();
        if (!v) continue;
        if (/[.,]/.test(v)) return false;
        if (!/\d/.test(v)) continue;
        total++;
        if (/\d{3,}/.test(v)) big++;
      }
    }
    return total >= 3 && big / total >= 0.5;
  }

  function cell(r, idx) {
    return idx >= 0 && idx < r.length ? r[idx] : '';
  }

  /** mapping: { date, amount, debit, credit, desc, desc2, descCredit, balance, currency, category,
   *             dateFormat, decimal, flipSign } (column indexes, -1 = none) */
  function buildRows(analysis, mapping) {
    var items = [];
    var skipped = 0;
    var useSplit = mapping.amount < 0 && (mapping.debit >= 0 || mapping.credit >= 0);
    analysis.dataRows.forEach(function (r, rowNo) {
      var ts = parseDate(cell(r, mapping.date), mapping.dateFormat);
      var amount;
      if (useSplit) {
        var deb = parseAmount(cell(r, mapping.debit), mapping.decimal);
        var cred = parseAmount(cell(r, mapping.credit), mapping.decimal);
        if (!isFinite(deb) && !isFinite(cred)) amount = NaN;
        else amount = (isFinite(cred) ? Math.abs(cred) : 0) - (isFinite(deb) ? Math.abs(deb) : 0);
      } else {
        amount = parseAmount(cell(r, mapping.amount), mapping.decimal);
      }
      if (ts === null || !isFinite(amount)) {
        skipped++;
        return;
      }
      if (mapping.flipSign) amount = -amount;
      if (mapping.cents) amount = amount / 100;
      amount = Math.round(amount * 100) / 100;
      if (amount === 0) {
        skipped++;
        return;
      }
      var desc = cell(r, mapping.desc);
      if (amount > 0 && mapping.descCredit >= 0 && cell(r, mapping.descCredit)) desc = cell(r, mapping.descCredit);
      var desc2 = mapping.desc2 >= 0 && mapping.desc2 !== mapping.desc ? cell(r, mapping.desc2) : '';
      if (!desc) desc = desc2 || (amount < 0 ? 'Card / bank debit' : 'Bank credit');
      var bal = mapping.balance >= 0 ? parseAmount(cell(r, mapping.balance), mapping.decimal) : NaN;
      if (mapping.cents && isFinite(bal)) bal = bal / 100;
      items.push({
        rowNo: rowNo,
        ts: ts,
        iso: new Date(ts).toISOString().slice(0, 10),
        amount: amount,
        desc: desc.replace(/\s+/g, ' ').trim(),
        desc2: desc2.replace(/\s+/g, ' ').trim(),
        balance: isFinite(bal) ? bal : null,
        currency: mapping.currency >= 0 ? String(cell(r, mapping.currency)).toUpperCase().trim() : '',
        bankCategory: mapping.category >= 0 ? cell(r, mapping.category) : '',
        uid: mapping.uid >= 0 ? String(cell(r, mapping.uid)).trim() : '',
        time: mapping.time >= 0 ? String(cell(r, mapping.time)).trim().slice(0, 5) : ''
      });
    });
    return { items: items, skipped: skipped };
  }

  var api = {
    build: '13.8.1', // bump when this file changes; app.js checks it (FILE_MIN_BUILDS)
    decode: decode,
    parse: parse,
    analyze: analyze,
    buildRows: buildRows,
    parseAmount: parseAmount,
    parseDate: parseDate,
    detectDateFormat: detectDateFormat,
    isDateAmbiguous: isDateAmbiguous,
    norm: norm
  };

  root.JBCsv = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
