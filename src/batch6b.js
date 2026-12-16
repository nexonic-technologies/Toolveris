'use strict';

const batch6b = (() => {
  const utf8 = new TextEncoder();
  const extra = typeof module !== 'undefined' ? require('./tools.js') : extraTools;

  function decodeBase32(secret) {
    const clean = String(secret ?? '').toUpperCase().replace(/[\s=-]+/g, '');
    if (!clean || !/^[A-Z2-7]+$/.test(clean)) throw Error('Enter a valid Base32 secret (A-Z, 2-7).');
    const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = 0, value = 0;
    const out = [];
    for (const ch of clean) {
      value = (value << 5) | alpha.indexOf(ch);
      bits += 5;
      if (bits >= 8) {
        out.push((value >> (bits - 8)) & 0xff);
        bits -= 8;
      }
    }
    return new Uint8Array(out);
  }

  async function totpCode(keyBytes, algo, counter, digits) {
    const msg = new Uint8Array(8);
    let c = BigInt(counter);
    for (let i = 7; i >= 0; i--) { msg[i] = Number(c & 0xffn); c >>= 8n; }
    const key = await crypto.subtle.importKey('raw', keyBytes, {name: 'HMAC', hash: algo}, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
    const offset = mac[mac.length - 1] & 0x0f;
    const bin = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
    return String(bin % (10 ** digits)).padStart(digits, '0');
  }

  async function totpTool(_input, o = {}) {
    const keyBytes = decodeBase32(o.secret);
    const algo = o.mode || 'SHA-1';
    if (!['SHA-1', 'SHA-256', 'SHA-512'].includes(algo)) throw Error('Select SHA-1, SHA-256 or SHA-512.');
    const period = Number.isInteger(o.period) ? o.period : 30;
    const digits = Number(o.digits || 6);
    if (period < 5 || period > 300) throw Error('Period must be 5 to 300 seconds.');
    if (![6, 8].includes(digits)) throw Error('Digits must be 6 or 8.');

    let nowSec = Math.floor(Date.now() / 1000);
    if (o.timestamp && o.timestamp.trim()) {
      const t = /^\d+$/.test(o.timestamp.trim()) ? Number(o.timestamp.trim()) : Math.floor(Date.parse(o.timestamp.trim()) / 1000);
      if (!Number.isFinite(t) || t < 0) throw Error('Enter a valid Unix second timestamp or ISO date.');
      nowSec = t;
    }
    const counter = Math.floor(nowSec / period);
    const prev = await totpCode(keyBytes, algo, counter - 1, digits);
    const curr = await totpCode(keyBytes, algo, counter, digits);
    const next = await totpCode(keyBytes, algo, counter + 1, digits);
    const rem = period - (nowSec % period);
    const lines = [
      'Current TOTP (' + algo + ', ' + digits + ' digits, ' + period + 's): ' + curr,
      'Valid remaining in window: ' + rem + 's · Counter: ' + counter,
      'Adjacent windows: prev=' + prev + ' · next=' + next
    ];
    const check = (o.code || '').replace(/\s+/g, '');
    if (check) {
      if (!new RegExp('^\\d{' + digits + '}$').test(check))
        throw Error('Verification code must be ' + digits + ' digits.');
      const win = check === curr ? 'Match (current window)' : check === prev ? 'Match (-1 step skew)' : check === next ? 'Match (+1 step skew)' : 'Mismatch';
      lines.push('Verification: ' + win);
    }
    return lines.join('\n');
  }

  async function sriHash(input, o = {}) {
    let bytes, label = 'Pasted text';
    if (input && typeof input === 'object' && typeof input.arrayBuffer === 'function') {
      if (input.size > 24 * 1024 * 1024) throw Error('File exceeds 24 MiB limit.');
      bytes = new Uint8Array(await input.arrayBuffer());
      label = input.name || 'Selected file';
    } else {
      const text = String(input ?? '');
      if (!text) throw Error('Paste script/CSS content or choose a file.');
      bytes = utf8.encode(text);
    }
    const algo = o.mode || 'SHA-384';
    if (!['SHA-256', 'SHA-384', 'SHA-512'].includes(algo)) throw Error('Select SHA-256, SHA-384 or SHA-512.');
    const digest = new Uint8Array(await crypto.subtle.digest(algo, bytes));
    let bin = '';
    for (const b of digest) bin += String.fromCharCode(b);
    const integrity = algo.toLowerCase().replace('-', '') + '-' + btoa(bin);
    return [
      'Source: ' + label + ' (' + bytes.length.toLocaleString('en-US') + ' bytes)',
      'Integrity: ' + integrity,
      'HTML attribute: integrity="' + integrity + '" crossorigin="anonymous"'
    ].join('\n');
  }

  function parseIPv6BigInt(addr) {
    const raw = addr.trim();
    if (!raw || raw.includes('%')) throw Error('Zone IDs are unsupported; enter a standard IPv6 address.');
    const halves = raw.split('::');
    if (halves.length > 2) throw Error('IPv6 address can contain at most one :: compression.');
    const parseSide = s => s ? s.split(':').map(g => {
      if (!/^[0-9a-f]{1,4}$/i.test(g)) throw Error('Invalid IPv6 hextet: ' + g);
      return parseInt(g, 16);
    }) : [];
    const left = parseSide(halves[0]);
    const right = halves.length === 2 ? parseSide(halves[1]) : [];
    let groups;
    if (halves.length === 2) {
      const fill = 8 - left.length - right.length;
      if (fill < 1) throw Error('Too many groups in compressed IPv6 address.');
      groups = [...left, ...new Array(fill).fill(0), ...right];
    } else {
      if (left.length !== 8) throw Error('IPv6 address must have 8 groups or :: compression.');
      groups = left;
    }
    let val = 0n;
    for (const g of groups) val = (val << 16n) | BigInt(g);
    return val;
  }

  function formatIPv6Expanded(val) {
    const parts = [];
    for (let i = 7; i >= 0; i--) parts.push(((val >> BigInt(i * 16)) & 0xffffn).toString(16).padStart(4, '0'));
    return parts.join(':');
  }

  function formatIPv6Compressed(val) {
    const parts = [];
    for (let i = 7; i >= 0; i--) parts.push(((val >> BigInt(i * 16)) & 0xffffn).toString(16));
    let bestStart = -1, bestLen = 0, curStart = -1, curLen = 0;
    for (let i = 0; i < 8; i++) {
      if (parts[i] === '0') {
        if (curStart < 0) { curStart = i; curLen = 1; } else curLen++;
        if (curLen > bestLen) { bestStart = curStart; bestLen = curLen; }
      } else { curStart = -1; curLen = 0; }
    }
    if (bestLen < 2) return parts.join(':');
    return parts.slice(0, bestStart).join(':') + '::' + parts.slice(bestStart + bestLen).join(':');
  }

  function ipv6Calc(input) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter an IPv6 address or CIDR (e.g. 2001:db8::1/64).');
    const [addrPart, prefixPart] = raw.split('/');
    if (raw.split('/').length > 2) throw Error('Invalid IPv6 CIDR syntax.');
    const ip = parseIPv6BigInt(addrPart);
    const prefix = prefixPart === undefined ? 64 : (/^\d{1,3}$/.test(prefixPart) ? Number(prefixPart) : -1);
    if (prefix < 0 || prefix > 128) throw Error('IPv6 prefix must be 0 to 128.');

    const allOnes = (1n << 128n) - 1n;
    const hostBits = BigInt(128 - prefix);
    const mask = prefix === 0 ? 0n : (allOnes ^ ((1n << hostBits) - 1n));
    const network = ip & mask;
    const last = network | ((1n << hostBits) - 1n);

    const top8 = Number((ip >> 120n) & 0xffn);
    const top16 = Number((ip >> 112n) & 0xffffn);
    const scope = ip === 1n ? 'Loopback (::1)'
      : ip === 0n ? 'Unspecified (::)'
      : top8 === 0xff ? 'Multicast (ff00::/8)'
      : (top16 & 0xffc0) === 0xfe80 ? 'Link-local (fe80::/10)'
      : (top8 & 0xfe) === 0xfc ? 'Unique Local ULA (fc00::/7)'
      : (top16 >= 0x2000 && top16 <= 0x3fff) ? 'Global Unicast (2000::/3)'
      : 'Reserved / Special';

    return [
      'Canonical (RFC 5952): ' + formatIPv6Compressed(ip) + '/' + prefix,
      'Expanded: ' + formatIPv6Expanded(ip),
      'Scope: ' + scope,
      'Network start: ' + formatIPv6Compressed(network),
      'Network end: ' + formatIPv6Compressed(last),
      'Total addresses: ' + (1n << hostBits).toLocaleString('en-US')
    ].join('\n');
  }

  function inspectMAC(input) {
    const raw = String(input ?? '').trim();
    const hex = raw.replace(/[:.\-\s]/g, '').toLowerCase();
    if (!/^[0-9a-f]{12}$/.test(hex))
      throw Error('Enter a 12-hex-digit MAC-48 address (e.g. 00:1A:2B:3C:4D:5E).');
    const bytes = Array.from({length: 6}, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
    const multicast = (bytes[0] & 0x01) === 1;
    const local = (bytes[0] & 0x02) === 2;
    const eui64 = [bytes[0] ^ 0x02, bytes[1], bytes[2], 0xff, 0xfe, bytes[3], bytes[4], bytes[5]]
      .map(b => b.toString(16).padStart(2, '0'));
    const euiAddr = [0, 2, 4, 6].map(i => parseInt(eui64[i] + eui64[i + 1], 16).toString(16)).join(':');
    return [
      'Colon format: ' + bytes.map(b => b.toString(16).padStart(2, '0')).join(':').toUpperCase(),
      'Hyphen format: ' + bytes.map(b => b.toString(16).padStart(2, '0')).join('-').toUpperCase(),
      'Dot format: ' + [0, 2, 4].map(i => hex.slice(i * 2, i * 2 + 4)).join('.'),
      'OUI prefix: ' + bytes.slice(0, 3).map(b => b.toString(16).padStart(2, '0')).join(':').toUpperCase(),
      'Transmission: ' + (multicast ? 'Multicast / Broadcast' : 'Unicast'),
      'Administration: ' + (local ? 'Locally administered (U/L=1)' : 'Universally administered / OUI (U/L=0)'),
      'IPv6 EUI-64 link-local: fe80::' + euiAddr
    ].join('\n');
  }

  function primeTool(input, o = {}) {
    const rawA = String(input ?? '').trim();
    if (!/^\d+$/.test(rawA)) throw Error('Enter a positive integer up to 1,000,000,000,000.');
    const n = Number(rawA);
    if (!Number.isSafeInteger(n) || n < 1 || n > 1e12)
      throw Error('Enter an integer from 1 to 1,000,000,000,000.');

    const factors = new Map();
    let rem = n;
    for (let d = 2; d * d <= rem; d += d === 2 ? 1 : 2) {
      while (rem % d === 0) {
        factors.set(d, (factors.get(d) || 0) + 1);
        rem /= d;
      }
    }
    if (rem > 1) factors.set(rem, (factors.get(rem) || 0) + 1);
    const isPrime = n > 1 && factors.size === 1 && factors.get(n) === 1;
    const expr = n === 1 ? '1 (unit)' : [...factors.entries()].map(([p, e]) => e > 1 ? p + '^' + e : String(p)).join(' × ');
    const lines = [
      'Number A: ' + n.toLocaleString('en-US'),
      'Primality: ' + (isPrime ? 'Prime' : n === 1 ? 'Neither prime nor composite' : 'Composite'),
      'Prime factorization: ' + expr
    ];
    const rawB = (o.other || '').trim();
    if (rawB) {
      if (!/^\d+$/.test(rawB) || Number(rawB) < 1 || Number(rawB) > 1e12)
        throw Error('Second integer must be 1 to 1,000,000,000,000.');
      const gcd = (a, b) => b === 0n ? a : gcd(b, a % b);
      const a = BigInt(n), b = BigInt(rawB);
      const g = gcd(a, b);
      lines.push('GCD(' + a + ', ' + b + '): ' + g.toString());
      lines.push('LCM(' + a + ', ' + b + '): ' + ((a * b) / g).toString());
    }
    return lines.join('\n');
  }

  function parseMatrix(text, name = 'Matrix') {
    const rows = String(text ?? '').trim().split(/\r\n?|\n/).filter(r => r.trim());
    if (!rows.length || rows.length > 10) throw Error(name + ' must have 1 to 10 rows.');
    const mat = rows.map(r => r.trim().split(/[\s,;]+/).map(x => {
      const v = Number(x);
      if (!Number.isFinite(v)) throw Error('Invalid number in ' + name + ': ' + x);
      return v;
    }));
    const cols = mat[0].length;
    if (cols < 1 || cols > 10 || mat.some(r => r.length !== cols))
      throw Error(name + ' rows must have equal length (1 to 10 columns).');
    return mat;
  }

  function matrixTool(input, o = {}) {
    const A = parseMatrix(input, 'Matrix A');
    const R = A.length, C = A[0].length;
    const mode = o.mode || 'Transpose';
    const fmtMat = M => M.map(r => r.map(v => Number(v.toPrecision(10))).join('\t')).join('\n');

    if (mode === 'Transpose') {
      const T = Array.from({length: C}, (_, j) => Array.from({length: R}, (__, i) => A[i][j]));
      return 'Transpose (' + C + '×' + R + '):\n' + fmtMat(T);
    }
    if (mode === 'Multiply (A × B)') {
      const B = parseMatrix(o.other, 'Matrix B');
      if (C !== B.length) throw Error('Cannot multiply ' + R + '×' + C + ' by ' + B.length + '×' + B[0].length + '.');
      const P = Array.from({length: R}, (_, i) => Array.from({length: B[0].length}, (__, j) => {
        let sum = 0;
        for (let k = 0; k < C; k++) sum += A[i][k] * B[k][j];
        return sum;
      }));
      return 'Product (' + R + '×' + B[0].length + '):\n' + fmtMat(P);
    }
    if (R !== C) throw Error(mode + ' requires a square matrix.');
    const trace = A.reduce((s, r, i) => s + r[i], 0);
    // Gauss-Jordan for det & inverse
    const aug = A.map((r, i) => [...r, ...Array.from({length: R}, (__, j) => i === j ? 1 : 0)]);
    let det = 1;
    for (let col = 0; col < R; col++) {
      let pivot = col;
      for (let r = col + 1; r < R; r++) if (Math.abs(aug[r][col]) > Math.abs(aug[pivot][col])) pivot = r;
      if (Math.abs(aug[pivot][col]) < 1e-12) {
        if (mode === 'Inverse') throw Error('Matrix is singular (determinant is 0) and has no inverse.');
        det = 0; break;
      }
      if (pivot !== col) { [aug[pivot], aug[col]] = [aug[col], aug[pivot]]; det = -det; }
      const pVal = aug[col][col];
      det *= pVal;
      for (let j = 0; j < 2 * R; j++) aug[col][j] /= pVal;
      for (let r = 0; r < R; r++) {
        if (r === col) continue;
        const factor = aug[r][col];
        for (let j = 0; j < 2 * R; j++) aug[r][j] -= factor * aug[col][j];
      }
    }
    if (mode === 'Determinant & Trace') {
      return 'Dimensions: ' + R + '×' + C + '\nTrace: ' + Number(trace.toPrecision(10)) + '\nDeterminant: ' + Number(det.toPrecision(10));
    }
    const inv = aug.map(r => r.slice(R));
    return 'Inverse (' + R + '×' + R + '):\n' + fmtMat(inv);
  }

  function percentCalc(_input, o = {}) {
    const a = o.valA, b = o.valB;
    if (!Number.isFinite(a) || !Number.isFinite(b)) throw Error('Enter two finite numbers.');
    const mode = o.mode || 'Percent of';
    if (mode === 'Percent of') return `${a}% of ${b} = ${Number(((a / 100) * b).toPrecision(12))}`;
    if (mode === 'Percent change') {
      if (a === 0) throw Error('Starting value A cannot be zero for percent change.');
      const pct = ((b - a) / Math.abs(a)) * 100;
      return `Change from ${a} to ${b}: ${(pct >= 0 ? '+' : '') + Number(pct.toPrecision(10))}% (delta ${Number((b - a).toPrecision(12))})`;
    }
    if (mode === 'What % is A of B') {
      if (b === 0) throw Error('Total value B cannot be zero.');
      return `${a} is ${Number(((a / b) * 100).toPrecision(10))}% of ${b}`;
    }
    if (a <= 0 || b <= 0) throw Error('Cost and selling price must be positive.');
    const profit = b - a;
    return [
      'Profit: ' + Number(profit.toPrecision(12)),
      'Markup: ' + Number(((profit / a) * 100).toPrecision(6)) + '%',
      'Gross margin: ' + Number(((profit / b) * 100).toPrecision(6)) + '%'
    ].join('\n');
  }

  function invoiceMath(input, o = {}) {
    const lines = String(input ?? '').trim().split(/\r\n?|\n/).filter(l => l.trim());
    if (!lines.length) throw Error('Enter line items as: Description, Qty, Unit price');
    const taxRate = Number.isFinite(o.tax) ? o.tax : 0;
    const discountRate = Number.isFinite(o.discount) ? o.discount : 0;
    if (taxRate < 0 || taxRate > 100 || discountRate < 0 || discountRate > 100)
      throw Error('Discount and tax rates must be 0% to 100%.');
    const currency = (o.currency || 'USD').toUpperCase();
    let fmt;
    try { fmt = new Intl.NumberFormat('en-US', {style: 'currency', currency}); }
    catch { throw Error('Unsupported ISO currency code: ' + currency); }

    let subtotal = 0;
    const items = lines.map((line, idx) => {
      const parts = line.split(',').map(s => s.trim());
      if (parts.length < 3) throw Error('Line ' + (idx + 1) + ' must be: Description, Qty, UnitPrice');
      const qty = Number(parts[parts.length - 2]), price = Number(parts[parts.length - 1]);
      if (!Number.isFinite(qty) || !Number.isFinite(price) || qty < 0 || price < 0)
        throw Error('Invalid quantity or price at line ' + (idx + 1) + '.');
      const name = parts.slice(0, -2).join(', ') || 'Item ' + (idx + 1);
      const total = qty * price;
      subtotal += total;
      return `${name}: ${qty} × ${fmt.format(price)} = ${fmt.format(total)}`;
    });

    const discount = subtotal * (discountRate / 100);
    const taxable = subtotal - discount;
    const tax = taxable * (taxRate / 100);
    const grand = taxable + tax;
    return [
      ...items,
      '',
      'Subtotal: ' + fmt.format(subtotal),
      ...(discountRate ? ['Discount (' + discountRate + '%): -' + fmt.format(discount)] : []),
      'Tax (' + taxRate + '%): ' + fmt.format(tax),
      'Total (' + currency + '): ' + fmt.format(grand)
    ].join('\n');
  }

  function durationMath(input, o = {}) {
    const start = new Date(String(input ?? '').trim());
    if (Number.isNaN(start.getTime())) throw Error('Enter a valid start date/time (e.g. 2026-12-01T09:00Z).');
    if (o.mode === 'Add / subtract offset') {
      const days = Number.isFinite(o.days) ? o.days : 0;
      const hours = Number.isFinite(o.hours) ? o.hours : 0;
      const mins = Number.isFinite(o.minutes) ? o.minutes : 0;
      const target = new Date(start.getTime() + ((days * 24 + hours) * 60 + mins) * 60000);
      return [
        'Start (UTC): ' + start.toISOString(),
        'Offset: ' + days + 'd ' + hours + 'h ' + mins + 'm',
        'Result (UTC): ' + target.toISOString()
      ].join('\n');
    }
    const end = new Date(String(o.endDate ?? '').trim());
    if (Number.isNaN(end.getTime())) throw Error('Enter a valid end date/time.');
    const diffMs = end.getTime() - start.getTime();
    const absSec = Math.floor(Math.abs(diffMs) / 1000);
    const d = Math.floor(absSec / 86400);
    const h = Math.floor((absSec % 86400) / 3600);
    const m = Math.floor((absSec % 3600) / 60);
    const s = absSec % 60;
    // Count Mon-Fri days inclusive of start, exclusive of end (capped safely at 100 years)
    let weekdays = 0;
    const step = diffMs >= 0 ? 1 : -1;
    const totalWholeDays = Math.floor(Math.abs(diffMs) / 86400000);
    if (totalWholeDays <= 36600) {
      const cur = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
      for (let i = 0; i < totalWholeDays; i++) {
        const dow = cur.getUTCDay();
        if (dow !== 0 && dow !== 6) weekdays++;
        cur.setUTCDate(cur.getUTCDate() + step);
      }
    }
    return [
      'Delta: ' + (diffMs < 0 ? '-' : '') + d + 'd ' + h + 'h ' + m + 'm ' + s + 's',
      'Total hours: ' + (diffMs / 3600000).toFixed(2) + ' h',
      'Total seconds: ' + (diffMs / 1000),
      ...(totalWholeDays <= 36600 ? ['Weekdays (Mon–Fri): ' + weekdays] : [])
    ].join('\n');
  }

  const MORSE = {
    A:'.-',B:'-...',C:'-.-.',D:'-..',E:'.',F:'..-.',G:'--.',H:'....',I:'..',J:'.---',K:'-.-',L:'.-..',
    M:'--',N:'-.',O:'---',P:'.--.',Q:'--.-',R:'.-.',S:'...',T:'-',U:'..-',V:'...-',W:'.--',X:'-..-',
    Y:'-.--',Z:'--..',0:'-----',1:'.----',2:'..---',3:'...--',4:'....-',5:'.....',6:'-....',7:'--...',
    8:'---..',9:'----.', '.':'.-.-.-', ',':'--..--', '?':'..--..', "'":'.----.', '!':'-.-.--', '/':'-..-.',
    '(':'-.--.', ')':'-.--.-', '&':'.-...', ':':'---...', ';':'-.-.-.', '=':'-...-', '+':'.-.-.', '-':'-....-',
    '_':'..--.-', '"':'.-..-.', '$':'...-..-', '@':'.--.-.'
  };
  const REV_MORSE = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));

  function morseTool(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter text or Morse code.');
    if (o.mode === 'Decode') {
      return raw.split(/\s*\/\s*|\s{3,}/).map(word =>
        word.trim().split(/\s+/).filter(Boolean).map(tok => {
          if (!Object.hasOwn(REV_MORSE, tok)) throw Error('Unknown Morse sequence: ' + tok);
          return REV_MORSE[tok];
        }).join('')
      ).join(' ');
    }
    return raw.toUpperCase().split(/\s+/).map(word =>
      [...word].map(ch => {
        if (!Object.hasOwn(MORSE, ch)) throw Error('Unsupported Morse character: ' + ch);
        return MORSE[ch];
      }).join(' ')
    ).join(' / ');
  }

  function inspectUnicode(input) {
    const chars = Array.from(String(input ?? ''));
    if (!chars.length) throw Error('Enter text to inspect Unicode code points.');
    if (chars.length > 2000) throw Error('Inspect up to 2,000 code points at a time.');
    const lines = chars.map((ch, idx) => {
      const cp = ch.codePointAt(0);
      const hex = cp.toString(16).toUpperCase().padStart(4, '0');
      const u8 = Array.from(utf8.encode(ch), b => b.toString(16).padStart(2, '0')).join(' ');
      const shown = cp < 32 ? '\\x' + cp.toString(16).padStart(2, '0') : ch;
      return `${idx + 1}. "${shown}" | U+${hex} | dec ${cp} | UTF-8 [${u8}] | &#${cp};`;
    });
    return ['Code points: ' + chars.length + ' · UTF-8 bytes: ' + utf8.encode(chars.join('')).length, '', ...lines].join('\n');
  }

  function diffCSV(input, o = {}) {
    const aText = String(input ?? '').trim(), bText = String(o.other ?? '').trim();
    if (!aText || !bText) throw Error('Provide both Original CSV and Modified CSV.');
    const a = extra.parseCSV(aText).rows;
    const b = extra.parseCSV(bText).rows;
    if (!a.length || !b.length) throw Error('Both CSV tables must contain a header row.');
    const headers = a[0];
    const keySpec = (o.keyCol || '1').trim();
    let keyIdx = /^\d+$/.test(keySpec) ? Number(keySpec) - 1 : headers.indexOf(keySpec);
    if (keyIdx < 0 || keyIdx >= headers.length) throw Error('Key column not found: ' + keySpec);

    const mapRows = rows => {
      const m = new Map();
      for (const r of rows.slice(1)) {
        const k = r[keyIdx] ?? '';
        if (!m.has(k)) m.set(k, r);
      }
      return m;
    };
    const mapA = mapRows(a), mapB = mapRows(b);
    const added = [], removed = [], changed = [];
    for (const [k, rowB] of mapB) {
      if (!mapA.has(k)) added.push(k);
      else {
        const rowA = mapA.get(k);
        const diffs = [];
        for (let i = 0; i < Math.max(rowA.length, rowB.length); i++) {
          if ((rowA[i] ?? '') !== (rowB[i] ?? ''))
            diffs.push((headers[i] || 'col' + (i + 1)) + ': "' + (rowA[i] ?? '') + '" → "' + (rowB[i] ?? '') + '"');
        }
        if (diffs.length) changed.push(k + ': ' + diffs.join(', '));
      }
    }
    for (const k of mapA.keys()) if (!mapB.has(k)) removed.push(k);

    return [
      `Key column: ${headers[keyIdx] || '#' + (keyIdx + 1)}`,
      `+${added.length} added · -${removed.length} removed · ~${changed.length} modified`,
      ...(added.length ? ['', 'Added keys:', ...added.map(k => '+ ' + k)] : []),
      ...(removed.length ? ['', 'Removed keys:', ...removed.map(k => '- ' + k)] : []),
      ...(changed.length ? ['', 'Modified rows:', ...changed.map(c => '~ ' + c)] : [])
    ].join('\n');
  }

  return {
    handlers: {
      'security.totp': totpTool,
      'security.sri': sriHash,
      'net.ipv6': ipv6Calc,
      'net.mac': inspectMAC,
      'math.prime': primeTool,
      'math.matrix': matrixTool,
      'math.percent': percentCalc,
      'business.invoice': invoiceMath,
      'time.duration': durationMath,
      'text.morse': morseTool,
      'text.ascii': inspectUnicode,
      'files.csvdiff': diffCSV
    }
  };
})();
if (typeof module !== 'undefined') module.exports = batch6b;
