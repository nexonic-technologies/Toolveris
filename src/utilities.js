'use strict';

const utilities = (() => {
  const utf8 = new TextEncoder();
  const utf8Decode = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});

  function randomInt(maxExclusive) {
    if (!Number.isInteger(maxExclusive) || maxExclusive <= 0 || maxExclusive > 0x100000000)
      throw Error('Invalid random range.');
    const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
    const buf = new Uint32Array(1);
    let v;
    do {
      crypto.getRandomValues(buf);
      v = buf[0];
    } while (v >= limit);
    return v % maxExclusive;
  }

  function diffLines(input, o = {}) {
    const textA = String(input ?? '');
    const textB = String(o.other ?? '');
    if (utf8.encode(textA).length > 262144 || utf8.encode(textB).length > 262144)
      throw Error('Each text input must be up to 256 KiB.');
    const rawA = textA.split(/\r\n?|\n/);
    const rawB = textB.split(/\r\n?|\n/);
    const norm = o.ignoreCase === 'Ignore case' ? s => s.toLocaleLowerCase() : s => s;

    let prefix = 0;
    while (prefix < rawA.length && prefix < rawB.length && norm(rawA[prefix]) === norm(rawB[prefix])) prefix++;
    let suffix = 0;
    while (suffix < rawA.length - prefix && suffix < rawB.length - prefix &&
      norm(rawA[rawA.length - 1 - suffix]) === norm(rawB[rawB.length - 1 - suffix])) suffix++;

    const midA = rawA.slice(prefix, rawA.length - suffix);
    const midB = rawB.slice(prefix, rawB.length - suffix);
    if (midA.length * midB.length > 2500000)
      throw Error('Changed section exceeds comparison limit. Compare smaller sections.');

    const m = midA.length, n = midB.length;
    const dp = Array.from({length: m + 1}, () => new Int32Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i][j] = norm(midA[i]) === norm(midB[j])
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }

    const ops = [];
    for (let i = 0; i < prefix; i++) ops.push([' ', rawA[i]]);
    let i = 0, j = 0;
    while (i < m && j < n) {
      if (norm(midA[i]) === norm(midB[j])) { ops.push([' ', midA[i]]); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push(['-', midA[i++]]); }
      else { ops.push(['+', midB[j++]]); }
    }
    while (i < m) ops.push(['-', midA[i++]]);
    while (j < n) ops.push(['+', midB[j++]]);
    for (let k = rawA.length - suffix; k < rawA.length; k++) ops.push([' ', rawA[k]]);

    const added = ops.filter(([t]) => t === '+').length;
    const removed = ops.filter(([t]) => t === '-').length;
    const same = ops.length - added - removed;
    const changesOnly = o.mode === 'Changes only';
    const body = ops.filter(([t]) => !changesOnly || t !== ' ').map(([t, line]) => t + ' ' + line);
    return ['+' + added + ' added · -' + removed + ' removed · ' + same + ' unchanged', ...body].join('\n');
  }

  function sortLines(input, o = {}) {
    let lines = String(input ?? '').split(/\r\n?|\n/);
    if (o.empty === 'Remove blank lines') lines = lines.filter(l => l.trim().length > 0);
    if (o.unique === 'Remove duplicates') lines = [...new Set(lines)];
    const mode = o.mode || 'A to Z';
    const collator = new Intl.Collator(undefined, {numeric: mode === 'Natural (1, 2, 10)'});
    lines.sort((a, b) => {
      if (mode === 'Z to A') return collator.compare(b, a);
      if (mode === 'Shortest first') return a.length - b.length || collator.compare(a, b);
      if (mode === 'Longest first') return b.length - a.length || collator.compare(a, b);
      return collator.compare(a, b);
    });
    return lines.join('\n');
  }

  function testRegex(input, o = {}) {
    const pattern = o.pattern || '';
    if (!pattern) throw Error('Enter a regular expression pattern.');
    if (pattern.length > 512) throw Error('Pattern exceeds 512 characters.');
    const flags = o.flags || 'g';
    if (!/^[gimsuy]*$/.test(flags) || new Set(flags).size !== flags.length)
      throw Error('Use valid unique regex flags (g, i, m, s, u, y).');
    let re;
    try { re = new RegExp(pattern, flags); }
    catch (err) { throw Error('Invalid regex: ' + err.message); }
    const text = String(input ?? '');
    const matches = [];
    const global = flags.includes('g') || flags.includes('y');
    const maxMatches = 1000;
    let truncated = false;
    while (true) {
      const m = re.exec(text);
      if (!m) break;
      matches.push({index: m.index, end: m.index + m[0].length, value: m[0], groups: m.slice(1)});
      if (matches.length >= maxMatches) { truncated = true; break; }
      if (!global) break;
      if (m[0].length === 0) {
        if (re.lastIndex >= text.length) break;
        re.lastIndex++;
      }
    }
    if (o.mode === 'Matched strings only') {
      return matches.map(m => m.value).join('\n');
    }
    const header = matches.length + (truncated ? '+ (capped at 1,000)' : '') +
      (matches.length === 1 ? ' match' : ' matches');
    if (!matches.length) return header;
    const lines = matches.map((m, idx) => {
      const g = m.groups.length ? ' · groups: ' + JSON.stringify(m.groups) : '';
      return '#' + (idx + 1) + ' [' + m.index + '..' + m.end + '] ' + JSON.stringify(m.value) + g;
    });
    return [header, ...lines].join('\n');
  }

  const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const TOKEN_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  function makeULID() {
    let ts = Date.now();
    let timePart = '';
    for (let i = 0; i < 10; i++) {
      timePart = CROCKFORD[ts % 32] + timePart;
      ts = Math.floor(ts / 32);
    }
    let randPart = '';
    for (let i = 0; i < 16; i++) randPart += CROCKFORD[randomInt(32)];
    return timePart + randPart;
  }

  function generateIDs(_input, o = {}) {
    const count = o.count ?? 5;
    if (!Number.isInteger(count) || count < 1 || count > 100)
      throw Error('Count must be a whole number from 1 to 100.');
    const mode = o.mode || 'UUID v4';
    const out = [];
    for (let i = 0; i < count; i++) {
      if (mode === 'UUID v4') out.push(crypto.randomUUID());
      else if (mode === 'ULID (sortable)') out.push(makeULID());
      else if (mode === 'URL-safe token (24 chars)') {
        let tok = '';
        for (let j = 0; j < 24; j++) tok += TOKEN_ALPHABET[randomInt(64)];
        out.push(tok);
      } else throw Error('Unknown ID format.');
    }
    return out.join('\n');
  }

  function decodeBase64Url(segment) {
    if (!/^[A-Za-z0-9_-]*$/.test(segment) || segment.length % 4 === 1)
      throw Error('Invalid Base64URL encoding in JWT.');
    const b64 = segment.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((segment.length + 3) % 4);
    const raw = atob(b64);
    return utf8Decode.decode(Uint8Array.from(raw, c => c.charCodeAt(0)));
  }

  function inspectJWT(input) {
    const token = String(input ?? '').trim();
    if (!token) throw Error('Paste a JWT token to inspect.');
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[0] || !parts[1])
      throw Error('Enter a three-part JWT (header.payload.signature).');
    let header, payload;
    try {
      header = JSON.parse(decodeBase64Url(parts[0]));
      payload = JSON.parse(decodeBase64Url(parts[1]));
    } catch (err) {
      throw Error('Could not decode JWT JSON: ' + err.message);
    }
    const sigLen = parts[2] ? Math.floor(parts[2].length * 3 / 4) : 0;
    const dates = {};
    for (const key of ['iat', 'nbf', 'exp']) {
      if (typeof payload?.[key] === 'number' && Number.isFinite(payload[key])) {
        dates[key] = new Date(payload[key] * 1000).toISOString();
      }
    }
    return [
      'Signature NOT verified (offline claim inspection only)',
      'Signature present: ' + (parts[2] ? 'Yes (~' + sigLen + ' bytes)' : 'No (unsecured)'),
      '',
      'Header:',
      JSON.stringify(header, null, 2),
      '',
      'Payload:',
      JSON.stringify(payload, null, 2),
      ...(Object.keys(dates).length ? ['', 'Timestamps (UTC):', JSON.stringify(dates, null, 2)] : [])
    ].join('\n');
  }

  function convertTimestamp(input, o = {}) {
    const raw = String(input ?? '').trim();
    let date;
    if (!raw) {
      date = new Date();
    } else if (/^-?\d+(\.\d+)?$/.test(raw)) {
      const n = Number(raw);
      if (!Number.isFinite(n)) throw Error('Timestamp number is out of range.');
      const unit = o.mode || 'Auto (sec / ms)';
      const ms = unit === 'Milliseconds' ? n : unit === 'Seconds' ? n * 1000 : (Math.abs(n) >= 1e11 ? n : n * 1000);
      date = new Date(ms);
    } else {
      date = new Date(raw);
    }
    if (Number.isNaN(date.getTime())) throw Error('Enter a Unix timestamp or valid ISO/RFC date string.');
    const zone = o.zone || 'UTC';
    const fmt = tz => new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, dateStyle: 'full', timeStyle: 'long', hour12: false
    }).format(date);
    let zoneFormatted;
    try { zoneFormatted = fmt(zone); }
    catch { throw Error('Unsupported IANA time zone: ' + zone); }
    return [
      'ISO 8601 (UTC): ' + date.toISOString(),
      'Unix seconds: ' + Math.floor(date.getTime() / 1000),
      'Unix milliseconds: ' + Math.trunc(date.getTime()),
      'UTC formatted: ' + fmt('UTC'),
      zone + ': ' + zoneFormatted
    ].join('\n');
  }

  const UNIT_TABLES = {
    Length: {m: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, yd: 0.9144, ft: 0.3048, in: 0.0254, nmi: 1852},
    Mass: {kg: 1, g: 0.001, mg: 1e-6, t: 1000, lb: 0.45359237, oz: 0.028349523125},
    Data: {B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, TiB: 1024 ** 4},
    Area: {'m²': 1, 'km²': 1e6, 'cm²': 1e-4, ha: 10000, acre: 4046.8564224, 'ft²': 0.09290304},
    Speed: {'m/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, kn: 1852 / 3600},
    Time: {ms: 0.001, s: 1, min: 60, h: 3600, d: 86400, wk: 604800}
  };

  function convertUnits(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw || !/^[+-]?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(raw))
      throw Error('Enter a finite numeric value.');
    const value = Number(raw);
    if (!Number.isFinite(value)) throw Error('Number is out of range.');
    const cat = o.mode || 'Length';
    const from = o.from || (cat === 'Temperature' ? '°C' : Object.keys(UNIT_TABLES[cat] || {})[0]);
    const to = o.to || (cat === 'Temperature' ? '°F' : Object.keys(UNIT_TABLES[cat] || {})[1]);

    let result;
    if (cat === 'Temperature') {
      const toK = {
        '°C': v => v + 273.15,
        '°F': v => (v - 32) * (5 / 9) + 273.15,
        'K': v => v
      };
      const fromK = {
        '°C': k => k - 273.15,
        '°F': k => (k - 273.15) * (9 / 5) + 32,
        'K': k => k
      };
      if (!toK[from] || !fromK[to]) throw Error('Select valid temperature units (°C, °F, K).');
      const kelvin = toK[from](value);
      if (kelvin < 0) throw Error('Temperature cannot be below absolute zero (0 K).');
      result = fromK[to](kelvin);
    } else {
      const table = UNIT_TABLES[cat];
      if (!table || !Object.hasOwn(table, from) || !Object.hasOwn(table, to))
        throw Error('Choose matching units for ' + cat + '.');
      result = (value * table[from]) / table[to];
    }
    const formatted = Number.isInteger(result) ? String(result) : Number(result.toPrecision(12)).toString();
    return value + ' ' + from + ' = ' + formatted + ' ' + to;
  }

  function medianOf(sorted) {
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function dataStats(input) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter numbers separated by spaces, commas or newlines.');
    const tokens = raw.split(/[\s,;]+/).filter(Boolean);
    if (tokens.length > 50000) throw Error('Limit is 50,000 numbers.');
    const nums = tokens.map(t => {
      if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) throw Error('Invalid number: ' + t);
      const n = Number(t);
      if (!Number.isFinite(n)) throw Error('Number out of range: ' + t);
      return n;
    });
    const sorted = [...nums].sort((a, b) => a - b);
    const n = nums.length;
    const sum = nums.reduce((a, b) => a + b, 0);
    const mean = sum / n;
    const median = medianOf(sorted);
    const freq = new Map();
    let maxFreq = 0;
    for (const v of nums) {
      const c = (freq.get(v) || 0) + 1;
      freq.set(v, c);
      if (c > maxFreq) maxFreq = c;
    }
    const modes = maxFreq > 1 ? [...freq.entries()].filter(([, c]) => c === maxFreq).map(([v]) => v) : [];
    const sqDiff = nums.reduce((acc, v) => acc + (v - mean) ** 2, 0);
    const popVar = sqDiff / n;
    const sampleVar = n > 1 ? sqDiff / (n - 1) : null;
    const half = Math.floor(n / 2);
    const q1 = n >= 2 ? medianOf(sorted.slice(0, half)) : sorted[0];
    const q3 = n >= 2 ? medianOf(sorted.slice(n % 2 ? half + 1 : half)) : sorted[0];
    const fmt = x => x === null ? 'n/a (need >= 2 values)' : Number(x.toPrecision(12)).toString();
    return [
      'Count: ' + n,
      'Sum: ' + fmt(sum),
      'Mean: ' + fmt(mean),
      'Median: ' + fmt(median),
      'Mode: ' + (modes.length ? modes.join(', ') + ' (' + maxFreq + '×)' : 'No repeated values'),
      'Min: ' + sorted[0] + ' · Max: ' + sorted[n - 1] + ' · Range: ' + fmt(sorted[n - 1] - sorted[0]),
      'Quartiles: Q1 = ' + fmt(q1) + ' · Q3 = ' + fmt(q3) + ' · IQR = ' + fmt(q3 - q1),
      'Std dev (population): ' + fmt(Math.sqrt(popVar)),
      'Std dev (sample): ' + (sampleVar === null ? 'n/a (need >= 2 values)' : fmt(Math.sqrt(sampleVar)))
    ].join('\n');
  }

  function parseIPv4(ip) {
    const parts = ip.trim().split('.');
    if (parts.length !== 4 || parts.some(p => !/^\d{1,3}$/.test(p) || Number(p) > 255))
      throw Error('Enter a valid IPv4 address (e.g. 192.168.1.10/24).');
    return ((Number(parts[0]) << 24) | (Number(parts[1]) << 16) | (Number(parts[2]) << 8) | Number(parts[3])) >>> 0;
  }

  function formatIPv4(num) {
    return [(num >>> 24) & 255, (num >>> 16) & 255, (num >>> 8) & 255, num & 255].join('.');
  }

  function cidrCalc(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter an IPv4 CIDR block (e.g. 192.168.1.42/24).');
    const [ipStr, prefixStr] = raw.split('/');
    if (raw.split('/').length > 2) throw Error('Use IPv4/prefix format (e.g. 10.0.0.0/8).');
    const ip = parseIPv4(ipStr);
    const prefix = prefixStr === undefined ? 32 : (/^\d{1,2}$/.test(prefixStr) ? Number(prefixStr) : -1);
    if (prefix < 0 || prefix > 32) throw Error('CIDR prefix must be between 0 and 32.');

    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    const wildcard = (~mask) >>> 0;
    const network = (ip & mask) >>> 0;
    const broadcast = (network | wildcard) >>> 0;
    const total = 2 ** (32 - prefix);
    const usable = prefix === 32 ? 1 : prefix === 31 ? 2 : Math.max(0, total - 2);
    const first = prefix >= 31 ? network : (network + 1) >>> 0;
    const last = prefix >= 31 ? broadcast : (broadcast - 1) >>> 0;

    const a = (ip >>> 24) & 255, b = (ip >>> 16) & 255;
    const scope = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ? 'Private (RFC 1918)'
      : a === 127 ? 'Loopback (127.0.0.0/8)'
      : a === 169 && b === 254 ? 'Link-local (169.254.0.0/16)'
      : a === 100 && b >= 64 && b <= 127 ? 'Shared CGNAT (RFC 6598)'
      : a >= 224 && a <= 239 ? 'Multicast'
      : a >= 240 ? 'Reserved' : 'Public / Routable';

    const lines = [
      'CIDR: ' + formatIPv4(network) + '/' + prefix,
      'Address scope: ' + scope,
      'Subnet mask: ' + formatIPv4(mask),
      'Wildcard mask: ' + formatIPv4(wildcard),
      'Network address: ' + formatIPv4(network),
      'Broadcast address: ' + formatIPv4(broadcast),
      'Host range: ' + formatIPv4(first) + ' – ' + formatIPv4(last),
      'Total addresses: ' + total.toLocaleString('en-US') + ' · Usable hosts: ' + usable.toLocaleString('en-US')
    ];
    if (o.checkIp && o.checkIp.trim()) {
      const target = parseIPv4(o.checkIp);
      const inside = ((target & mask) >>> 0) === network;
      lines.push('Target ' + formatIPv4(target) + ': ' + (inside ? 'Inside subnet' : 'Outside subnet'));
    }
    return lines.join('\n');
  }

  async function hmacSign(input, o = {}) {
    const algo = o.mode || 'SHA-256';
    if (!['SHA-256', 'SHA-384', 'SHA-512'].includes(algo)) throw Error('Select a SHA algorithm.');
    const secret = o.secret ?? '';
    if (!secret) throw Error('Enter a secret key.');
    if (utf8.encode(secret).length > 16384) throw Error('Secret key exceeds 16 KiB.');
    const key = await crypto.subtle.importKey('raw', utf8.encode(secret), {name: 'HMAC', hash: algo}, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', key, utf8.encode(String(input ?? '')));
    const hex = Array.from(new Uint8Array(sig), b => b.toString(16).padStart(2, '0')).join('');
    const lines = ['HMAC-' + algo + ': ' + hex];
    const expected = (o.expected || '').replace(/\s+/g, '').toLowerCase();
    if (expected) {
      const wantLen = algo === 'SHA-256' ? 64 : algo === 'SHA-384' ? 96 : 128;
      if (!new RegExp('^[0-9a-f]{' + wantLen + '}$').test(expected))
        throw Error('Expected HMAC-' + algo + ' must be ' + wantLen + ' hexadecimal characters.');
      lines.push('Verification: ' + (expected === hex ? 'Match' : 'Mismatch'));
    }
    return lines.join('\n');
  }

  function parseColor(raw) {
    const s = String(raw ?? '').trim();
    if (!s) throw Error('Enter a hex (#RRGGBB), rgb(...) or hsl(...) color.');
    let r, g, b, a = 1;
    let m;
    if ((m = s.match(/^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i))) {
      const h = m[1];
      if (h.length <= 4) {
        r = parseInt(h[0] + h[0], 16);
        g = parseInt(h[1] + h[1], 16);
        b = parseInt(h[2] + h[2], 16);
        if (h.length === 4) a = parseInt(h[3] + h[3], 16) / 255;
      } else {
        r = parseInt(h.slice(0, 2), 16);
        g = parseInt(h.slice(2, 4), 16);
        b = parseInt(h.slice(4, 6), 16);
        if (h.length === 8) a = parseInt(h.slice(6, 8), 16) / 255;
      }
    } else if ((m = s.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(0|1|0?\.\d+))?\s*\)$/i))) {
      [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
      if (r > 255 || g > 255 || b > 255) throw Error('RGB channels must be 0 to 255.');
      if (m[4] !== undefined) a = Number(m[4]);
    } else if ((m = s.match(/^hsla?\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)%\s*,\s*(\d+(?:\.\d+)?)%(?:\s*,\s*(0|1|0?\.\d+))?\s*\)$/i))) {
      const h = ((Number(m[1]) % 360) + 360) % 360;
      const sat = Number(m[2]) / 100, light = Number(m[3]) / 100;
      if (sat > 1 || light > 1) throw Error('HSL saturation and lightness must be 0% to 100%.');
      if (m[4] !== undefined) a = Number(m[4]);
      const c = (1 - Math.abs(2 * light - 1)) * sat;
      const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
      const m0 = light - c / 2;
      const [r1, g1, b1] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
        : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
      r = Math.round((r1 + m0) * 255);
      g = Math.round((g1 + m0) * 255);
      b = Math.round((b1 + m0) * 255);
    } else {
      throw Error('Use #RGB, #RRGGBB, #RRGGBBAA, rgb(r,g,b) or hsl(h,s%,l%).');
    }
    if (a < 0 || a > 1 || Number.isNaN(a)) throw Error('Alpha must be between 0 and 1.');
    return {r, g, b, a};
  }

  function convertColor(input) {
    const {r, g, b, a} = parseColor(input);
    const hex2 = n => n.toString(16).padStart(2, '0');
    const hex = '#' + hex2(r) + hex2(g) + hex2(b);
    const hexAlpha = hex + hex2(Math.round(a * 255));
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn), d = max - min;
    const l = (max + min) / 2;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    let h = 0;
    if (d !== 0) {
      h = max === rn ? ((gn - bn) / d + (gn < bn ? 6 : 0)) : max === gn ? ((bn - rn) / d + 2) : ((rn - gn) / d + 4);
      h *= 60;
    }
    const lin = x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    const lum = 0.2126 * lin(rn) + 0.7152 * lin(gn) + 0.0722 * lin(bn);
    const onWhite = (1 + 0.05) / (lum + 0.05);
    const onBlack = (lum + 0.05) / 0.05;
    const lines = [
      'HEX: ' + (a < 1 ? hexAlpha + ' (opaque ' + hex + ')' : hex),
      a < 1 ? 'RGBA: rgba(' + r + ', ' + g + ', ' + b + ', ' + Number(a.toFixed(3)) + ')' : 'RGB: rgb(' + r + ', ' + g + ', ' + b + ')',
      (a < 1 ? 'HSLA: hsla(' : 'HSL: hsl(') + Math.round(h) + ', ' + Math.round(s * 100) + '%, ' + Math.round(l * 100) + '%' +
        (a < 1 ? ', ' + Number(a.toFixed(3)) : '') + ')',
      'Relative luminance: ' + lum.toFixed(4),
      'Best text contrast: ' + (onBlack >= onWhite ? '#000000 (' + onBlack.toFixed(2) + ':1)' : '#ffffff (' + onWhite.toFixed(2) + ':1)')
    ];
    return lines.join('\n');
  }

  function randomPick(input, o = {}) {
    const mode = o.mode || 'Pick from list';
    const count = o.count ?? 1;
    if (!Number.isInteger(count) || count < 1 || count > 50)
      throw Error('Count must be a whole number from 1 to 50.');
    if (mode === 'Flip coins') {
      const flips = Array.from({length: count}, () => randomInt(2) === 0 ? 'Heads' : 'Tails');
      const heads = flips.filter(x => x === 'Heads').length;
      return 'Heads: ' + heads + ' · Tails: ' + (count - heads) + '\n' + flips.join(', ');
    }
    if (mode === 'Roll dice') {
      const sides = Number(o.sides || 6);
      if (!Number.isInteger(sides) || sides < 2 || sides > 1000) throw Error('Dice sides must be 2 to 1000.');
      const rolls = Array.from({length: count}, () => randomInt(sides) + 1);
      const total = rolls.reduce((a, b) => a + b, 0);
      return count + 'd' + sides + ' · Total: ' + total + '\n' + rolls.join(', ');
    }
    const items = String(input ?? '').split(/\r\n?|\n|,/).map(s => s.trim()).filter(Boolean);
    if (!items.length) throw Error('Enter items separated by newlines or commas.');
    const allowRepeats = o.repeats === 'Allow repeats';
    if (!allowRepeats && count > items.length)
      throw Error('Cannot pick ' + count + ' unique items from ' + items.length + ' entries.');
    const pool = [...items];
    const picked = [];
    for (let i = 0; i < count; i++) {
      const idx = randomInt(pool.length);
      picked.push(pool[idx]);
      if (!allowRepeats) pool.splice(idx, 1);
    }
    return picked.join('\n');
  }

  const handlers = {
    'text.diff': diffLines,
    'text.sort': sortLines,
    'dev.regex': testRegex,
    'dev.uuid': generateIDs,
    'dev.jwt': inspectJWT,
    'dev.timestamp': convertTimestamp,
    'math.units': convertUnits,
    'math.stats': dataStats,
    'net.cidr': cidrCalc,
    'security.hmac': hmacSign,
    'design.color': convertColor,
    'everyday.random': randomPick
  };
  return {handlers, UNIT_TABLES, parseColor, randomInt};
})();
if (typeof module !== 'undefined') module.exports = utilities;
