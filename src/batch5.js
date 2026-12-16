'use strict';

const batch5 = (() => {
  const utf8 = new TextEncoder();
  const util = typeof module !== 'undefined' ? require('./utilities.js') : utilities;

  function cleanSVG(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste SVG markup to inspect and clean.');
    if (utf8.encode(raw).length > 1048576) throw Error('SVG input exceeds 1 MiB.');
    if (!/<svg\b/i.test(raw)) throw Error('Enter valid SVG markup containing an <svg> element.');

    let removed = 0;
    const countReplace = (s, re, rep = '') => s.replace(re, () => { removed++; return rep; });
    let out = raw.replace(/<!--[\s\S]*?-->/g, '');
    out = countReplace(out, /<script\b[^>]*>[\s\S]*?<\/script>/gi);
    out = countReplace(out, /<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi);
    out = countReplace(out, /<metadata\b[^>]*>[\s\S]*?<\/metadata>/gi);
    out = countReplace(out, /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi);
    out = countReplace(out, /\s+(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript|vbscript|data:text\/html)[^"]*"|'\s*(?:javascript|vbscript|data:text\/html)[^']*')/gi);

    if (o.mode === 'Sanitize & minify') {
      out = out.replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
    }
    const vb = out.match(/\bviewBox\s*=\s*["']([^"']+)["']/i)?.[1] || 'none';
    return '<!-- Sanitized offline · Removed ' + removed + ' unsafe/metadata item(s) · viewBox: ' + vb + ' -->\n' + out;
  }

  function buildGradient(_input, o = {}) {
    const mode = o.mode || 'Linear';
    const angle = Number.isFinite(o.angle) ? o.angle : 135;
    if (angle < 0 || angle > 360) throw Error('Angle must be between 0 and 360 degrees.');
    const c1 = util.parseColor(o.color1 || '#315bdd');
    const c2 = util.parseColor(o.color2 || '#087360');
    const fmt = c => c.a < 1 ? `rgba(${c.r}, ${c.g}, ${c.b}, ${Number(c.a.toFixed(3))})`
      : '#' + [c.r, c.g, c.b].map(v => v.toString(16).padStart(2, '0')).join('');
    const stops = [fmt(c1), fmt(c2)];
    if (o.color3 && o.color3.trim()) stops.push(fmt(util.parseColor(o.color3)));
    const fn = mode === 'Radial' ? 'radial-gradient(circle, ' + stops.join(', ') + ')'
      : mode === 'Conic' ? 'conic-gradient(from ' + angle + 'deg, ' + stops.join(', ') + ')'
      : 'linear-gradient(' + angle + 'deg, ' + stops.join(', ') + ')';
    return ['background: ' + fn + ';', 'Stops: ' + stops.join(' → ')].join('\n');
  }

  const CRON_MACROS = {
    '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *',
    '@weekly': '0 0 * * 0', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *'
  };
  const MONTHS = {jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
  const DAYS = {sun:0,mon:1,tue:2,wed:3,thu:4,fri:5,sat:6};

  function parseCronField(expr, min, max, names) {
    const norm = expr.toLowerCase();
    const mapVal = v => {
      if (names && Object.hasOwn(names, v)) return names[v];
      if (!/^\d+$/.test(v)) throw Error('Invalid cron token: ' + expr);
      const n = Number(v);
      return (max === 7 && n === 7) ? 0 : n;
    };
    const set = new Set();
    for (const part of norm.split(',')) {
      const [rangePart, stepPart] = part.split('/');
      if (part.split('/').length > 2) throw Error('Invalid step syntax: ' + part);
      const step = stepPart === undefined ? 1 : Number(stepPart);
      if (!Number.isInteger(step) || step < 1 || step > max - min + 1) throw Error('Invalid cron step: ' + part);
      let start = min, end = max;
      if (rangePart !== '*') {
        if (rangePart.includes('-')) {
          const [a, b] = rangePart.split('-');
          if (!a || !b) throw Error('Invalid range: ' + part);
          start = mapVal(a); end = mapVal(b);
          if (max === 7 && end === 0) end = 7;
        } else {
          start = mapVal(rangePart);
          end = stepPart === undefined ? start : max;
        }
      }
      if (start < min || end > max || start > end) throw Error('Cron value out of range: ' + part);
      for (let v = start; v <= end; v += step) set.add(max === 7 && v === 7 ? 0 : v);
    }
    return set;
  }

  function explainCron(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter a 5-field cron expression (e.g. */15 9-17 * * 1-5).');
    const expanded = CRON_MACROS[raw.toLowerCase()] || raw;
    const fields = expanded.split(/\s+/);
    if (fields.length !== 5) throw Error('Use 5 cron fields: minute hour day-of-month month day-of-week.');
    const [mF, hF, domF, monF, dowF] = fields;
    const mins = parseCronField(mF, 0, 59);
    const hrs = parseCronField(hF, 0, 23);
    const doms = parseCronField(domF, 1, 31);
    const mons = parseCronField(monF, 1, 12, MONTHS);
    const dows = parseCronField(dowF, 0, 7, DAYS);
    const domWild = domF === '*', dowWild = dowF === '*';

    const ref = o.startDate && o.startDate.trim() ? new Date(o.startDate.trim()) : new Date();
    if (Number.isNaN(ref.getTime())) throw Error('Invalid reference start date.');
    const cursor = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate(), ref.getUTCHours(), ref.getUTCMinutes() + 1, 0, 0));
    const upcoming = [];
    for (let i = 0; i < 600000 && upcoming.length < 5; i++) {
      const m = cursor.getUTCMinutes(), h = cursor.getUTCHours(), d = cursor.getUTCDate();
      const mon = cursor.getUTCMonth() + 1, dow = cursor.getUTCDay();
      const dayMatch = (domWild && dowWild) || (domWild ? dows.has(dow) : dowWild ? doms.has(d) : (doms.has(d) || dows.has(dow)));
      if (mins.has(m) && hrs.has(h) && mons.has(mon) && dayMatch) upcoming.push(cursor.toISOString());
      cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
    }

    const describe = (f, unit) => f === '*' ? 'every ' + unit : f.startsWith('*/') ? 'every ' + f.slice(2) + ' ' + unit + '(s)' : unit + ' ' + f;
    return [
      'Expression: ' + expanded,
      'Schedule (UTC): ' + [describe(mF, 'minute'), describe(hF, 'hour'), describe(domF, 'day'), describe(monF, 'month'), describe(dowF, 'weekday')].join(' · '),
      'Next 5 UTC runs:',
      ...(upcoming.length ? upcoming : ['None within the next year'])
    ].join('\n');
  }

  const TRACKERS = new Set(['fbclid', 'gclid', 'dclid', 'gbraid', 'wbraid', 'mc_cid', 'mc_eid', 'igshid', 'mkt_tok']);

  function parseUrlTool(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste a full URL (e.g. https://example.com/path?a=1).');
    let u;
    try { u = new URL(raw); }
    catch { throw Error('Enter a valid absolute URL including scheme.'); }

    const params = [...u.searchParams.entries()];
    let cleanedUrl = u.href, stripped = 0;
    if (o.mode === 'Strip tracking params') {
      const copy = new URL(u.href);
      for (const [k] of params) {
        if (k.toLowerCase().startsWith('utm_') || TRACKERS.has(k.toLowerCase())) {
          copy.searchParams.delete(k);
          stripped++;
        }
      }
      cleanedUrl = copy.href;
    }

    const lines = [
      'Offline parse only (no network request made)',
      'URL: ' + cleanedUrl,
      'Protocol: ' + u.protocol.replace(/:$/, ''),
      'Host: ' + u.hostname + (u.port ? ' · Port: ' + u.port : ''),
      'Path: ' + u.pathname,
      'Hash: ' + (u.hash || '(none)')
    ];
    if (u.username || u.password) lines.push('Warning: URL contains embedded credentials!');
    if (o.mode === 'Strip tracking params') lines.push('Tracking parameters removed: ' + stripped);
    lines.push('Query parameters (' + params.length + '):');
    for (const [k, v] of params) lines.push('  ' + k + ' = ' + v);
    return lines.join('\n');
  }

  const SQL_KW = new Set(['SELECT','FROM','WHERE','AND','OR','NOT','IN','IS','NULL','AS','ON','JOIN','INNER','LEFT','RIGHT','FULL','OUTER','CROSS','GROUP','BY','ORDER','ASC','DESC','HAVING','LIMIT','OFFSET','INSERT','INTO','VALUES','UPDATE','SET','DELETE','CREATE','TABLE','ALTER','DROP','WITH','UNION','ALL','DISTINCT','CASE','WHEN','THEN','ELSE','END','EXISTS','BETWEEN','LIKE','ILIKE']);
  const SQL_NEWLINE = new Set(['SELECT','FROM','WHERE','GROUP BY','ORDER BY','HAVING','LIMIT','OFFSET','VALUES','SET','UNION','UNION ALL','LEFT JOIN','RIGHT JOIN','INNER JOIN','FULL JOIN','CROSS JOIN','JOIN','INSERT INTO','UPDATE','DELETE FROM','WITH']);

  function formatSQL(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste SQL statements to format.');
    const tokens = raw.match(/'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|--[^\r\n]*|\/\*[\s\S]*?\*\/|[(),;]|<=|>=|<>|!=|[=<>+\-*/%]+|[^\s(),;'"`]+/g) || [];
    const upperTokens = tokens.map(t => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(t) && SQL_KW.has(t.toUpperCase())) ? t.toUpperCase() : t);
    if (o.mode === 'Compact') return upperTokens.join(' ').replace(/\s+([,;)])/g, '$1').replace(/\(\s+/g, '(');

    const out = [];
    for (let i = 0; i < upperTokens.length; i++) {
      const t = upperTokens[i], next = upperTokens[i + 1];
      const pair = next ? t + ' ' + next : '';
      if (SQL_NEWLINE.has(pair)) {
        if (out.length) out.push('\n');
        out.push(pair);
        i++;
      } else if (SQL_NEWLINE.has(t)) {
        if (out.length) out.push('\n');
        out.push(t);
      } else if (t === 'AND' || t === 'OR') {
        out.push('\n  ' + t);
      } else if (t === ';') {
        out.push(';\n');
      } else if (t === ',') {
        out.push(',\n  ');
      } else {
        if (out.length && !/[\n (]$/.test(out[out.length - 1]) && t !== ')')
          out.push(' ');
        out.push(t);
      }
    }
    return out.join('').replace(/\n{3,}/g, '\n\n').trim();
  }

  function iniTool(input, o = {}) {
    const raw = String(input ?? '');
    const mode = o.mode || 'INI / ENV to JSON';
    if (!raw.trim()) throw Error('Paste INI, .env or JSON configuration.');

    if (mode === 'JSON to INI') {
      const obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw Error('Enter a JSON object.');
      const lines = [];
      for (const [k, v] of Object.entries(obj)) {
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          lines.push('[' + k + ']');
          for (const [sk, sv] of Object.entries(v)) lines.push(sk + '=' + String(sv ?? ''));
          lines.push('');
        } else {
          lines.push(k + '=' + String(v ?? ''));
        }
      }
      return lines.join('\n').trim();
    }

    const root = {}, warnings = [], redactedLines = [];
    let section = null;
    for (const [idx, line] of raw.split(/\r\n?|\n/).entries()) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';')) {
        redactedLines.push(line); continue;
      }
      const secMatch = trimmed.match(/^\[([^\]]+)\]$/);
      if (secMatch) {
        section = secMatch[1].trim();
        if (!Object.hasOwn(root, section)) root[section] = {};
        redactedLines.push(line); continue;
      }
      const cleaned = trimmed.replace(/^export\s+/, '');
      const eq = cleaned.indexOf('=');
      if (eq <= 0) throw Error('Invalid entry at line ' + (idx + 1) + '.');
      const key = cleaned.slice(0, eq).trim();
      let val = cleaned.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))
        val = val.slice(1, -1);
      const target = section ? root[section] : root;
      if (Object.hasOwn(target, key)) warnings.push('Duplicate key: ' + (section ? section + '.' : '') + key);
      target[key] = val;
      const isSecret = /(secret|token|password|passwd|api_?key|private_?key|auth|credential)/i.test(key);
      redactedLines.push(key + '=' + (isSecret ? '[REDACTED]' : val));
    }
    if (mode === 'Redact secrets') return redactedLines.join('\n');
    return JSON.stringify(warnings.length ? {data: root, warnings} : root, null, 2);
  }

  const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;

  function parseSemver(v) {
    const m = String(v ?? '').trim().replace(/^v/, '').match(SEMVER_RE);
    if (!m) throw Error('Invalid SemVer 2.0.0 version: ' + v);
    const pre = m[4] ? m[4].split('.') : [];
    if (pre.some(id => !id || (/^\d+$/.test(id) && id.length > 1 && id.startsWith('0'))))
      throw Error('Invalid SemVer prerelease identifier: ' + v);
    return {major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre, build: m[5] || ''};
  }

  function cmpSemver(a, b) {
    for (const k of ['major', 'minor', 'patch']) if (a[k] !== b[k]) return a[k] > b[k] ? 1 : -1;
    if (!a.pre.length && !b.pre.length) return 0;
    if (!a.pre.length) return 1;
    if (!b.pre.length) return -1;
    for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
      if (i >= a.pre.length) return -1;
      if (i >= b.pre.length) return 1;
      const x = a.pre[i], y = b.pre[i];
      if (x === y) continue;
      const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
      if (nx && ny) return Number(x) > Number(y) ? 1 : -1;
      if (nx !== ny) return nx ? -1 : 1;
      return x > y ? 1 : -1;
    }
    return 0;
  }

  function semverTool(input, o = {}) {
    const a = parseSemver(input);
    const lines = [
      `Version A: ${a.major}.${a.minor}.${a.patch}` + (a.pre.length ? '-' + a.pre.join('.') : '') + (a.build ? '+' + a.build : ''),
      `Next patch: ${a.major}.${a.minor}.${a.patch + 1}`,
      `Next minor: ${a.major}.${a.minor + 1}.0`,
      `Next major: ${a.major + 1}.0.0`
    ];
    const bRaw = o.compareWith || o.other;
    if (bRaw && bRaw.trim()) {
      const b = parseSemver(bRaw);
      const cmp = cmpSemver(a, b);
      lines.push('Comparison: A ' + (cmp > 0 ? '>' : cmp < 0 ? '<' : '=') + ' B');
    }
    return lines.join('\n');
  }

  function codecHex(input, o = {}) {
    const mode = o.mode || 'Text to Hex';
    const raw = String(input ?? '');
    if (mode === 'Text to Hex') {
      const bytes = utf8.encode(raw);
      return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join(' ');
    }
    if (mode === 'Text to Binary') {
      const bytes = utf8.encode(raw);
      return Array.from(bytes, b => b.toString(2).padStart(8, '0')).join(' ');
    }
    const clean = raw.replace(/\s+/g, '');
    if (mode === 'Hex to Text') {
      if (!/^[0-9a-f]*$/i.test(clean) || clean.length % 2 !== 0)
        throw Error('Enter an even number of hexadecimal digits.');
      const bytes = new Uint8Array(clean.length / 2);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
      return new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    }
    if (mode === 'Binary to Text') {
      if (!/^[01]*$/.test(clean) || clean.length % 8 !== 0)
        throw Error('Enter multiples of 8 binary bits (0/1).');
      const bytes = new Uint8Array(clean.length / 8);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.slice(i * 8, i * 8 + 8), 2);
      return new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    }
    throw Error('Unsupported codec mode.');
  }

  const WORDS = (
    'acorn amber anchor apple apron arch arrow atlas autumn badge bamboo basin beacon berry birch blade ' +
    'blanket blaze bloom board boat bolt border bottle boulder branch brass bread breeze brick bridge bright ' +
    'brook brush bucket cabin cable cactus cage camel camp canal candle canoe canyon canvas cape carbon ' +
    'carpet carrot cart castle cedar chain chalk charm chart chase cheese cherry chess chest chime chip ' +
    'chord cider cinder circle citrus clamp clay clean clear cliff climb clock cloth cloud clover coach ' +
    'coast cobra coffee coil coin collar comet compass copper coral cord core cork corner cotton couch ' +
    'county court cover craft crane crate crater cream creek crest cricket crisp cross crowd crown cruise ' +
    'crust crystal cube cup curve cushion cycle daisy dance dash dawn deal deck delta denim depth desert ' +
    'desk dial diary diesel digit dime dinner dipole direct disc dish diver dock dolphin dome donor door ' +
    'double dove dozen draft dragon drain drama drape draw dream dress drift drill drink drive drop drum ' +
    'duck dune dusk dust duty eagle earth easel east echo edge editor elbow elder elm ember emerald ' +
    'engine entry envy equal erase error essay event exact exit extra fable face fact fade falcon fall ' +
    'fame family fancy farm fast favor feast feather fence fern ferry fiber field fig file film filter ' +
    'final Finch finder fine finger finish fire firm fish flag flame flash flask flat flavor flax fleet ' +
    'flint float flock flood floor flora flour flow fluid flute foam focus fog foil fold folk follow ' +
    'font food foot force forest forge fork form fort forum fossil found fountain fox frame frank fresh ' +
    'friend frog frost fruit fuel full fume fun fund funnel fuse future'
  ).toLowerCase().split(' ');

  function passwordTool(_input, o = {}) {
    const mode = o.mode || 'Evaluate strength';
    if (mode === 'Generate passphrase') {
      const words = Number.isInteger(o.words) ? o.words : 5;
      if (words < 3 || words > 12) throw Error('Passphrase length must be 3 to 12 words.');
      const picked = Array.from({length: words}, () => WORDS[util.randomInt(WORDS.length)]);
      const bits = (words * Math.log2(WORDS.length)).toFixed(1);
      return picked.join('-') + '\nWords: ' + words + ' · Entropy: ~' + bits + ' bits';
    }
    const pw = o.password ?? '';
    if (!pw) throw Error('Enter a password to evaluate (never saved).');
    let pool = 0;
    if (/[a-z]/.test(pw)) pool += 26;
    if (/[A-Z]/.test(pw)) pool += 26;
    if (/\d/.test(pw)) pool += 10;
    if (/[^A-Za-z0-9]/.test(pw)) pool += 33;
    const entropy = pw.length * Math.log2(Math.max(1, pool));
    const notes = [];
    if (pw.length < 12) notes.push('Use at least 12 characters');
    if (/(.)\1{2,}/.test(pw)) notes.push('Avoid repeated characters');
    if (/(0123|1234|2345|3456|4567|5678|6789|abcd|bcde|qwer|asdf)/i.test(pw)) notes.push('Avoid sequential patterns');
    const rating = entropy >= 80 ? 'Strong' : entropy >= 55 ? 'Moderate' : entropy >= 36 ? 'Weak' : 'Very weak';
    return [
      'Strength: ' + rating,
      'Length: ' + pw.length + ' characters · Character pool: ' + pool,
      'Estimated combinatorial entropy: ' + entropy.toFixed(1) + ' bits',
      ...(notes.length ? ['Suggestions: ' + notes.join('; ')] : ['No common sequence/repeat warnings detected'])
    ].join('\n');
  }

  const OIDS = {
    '550403': 'CN', '550406': 'C', '550407': 'L', '550408': 'ST', '55040a': 'O', '55040b': 'OU',
    '2a864886f70d010101': 'RSA', '2a8648ce3d0201': 'ECDSA', '2b6570': 'Ed25519', '2b6571': 'Ed448'
  };

  function readTLV(bytes, offset, end) {
    if (offset >= end) throw Error('Truncated ASN.1 structure.');
    const tag = bytes[offset++];
    let len = bytes[offset++];
    if (len === undefined) throw Error('Missing ASN.1 length.');
    if (len & 0x80) {
      const octets = len & 0x7f;
      if (octets === 0 || octets > 4 || offset + octets > end) throw Error('Invalid ASN.1 length.');
      len = 0;
      for (let i = 0; i < octets; i++) len = (len << 8) | bytes[offset++];
    }
    if (offset + len > end) throw Error('ASN.1 element exceeds buffer.');
    return {tag, start: offset, len, next: offset + len};
  }

  function decodeOID(bytes) {
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  }

  function parseAsnDate(str, generalized) {
    const m = generalized
      ? str.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/)
      : str.match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/);
    if (!m) return str;
    const yr = generalized ? Number(m[1]) : (Number(m[1]) >= 50 ? 1900 + Number(m[1]) : 2000 + Number(m[1]));
    return new Date(Date.UTC(yr, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]))).toISOString();
  }

  async function inspectPEM(input) {
    const raw = String(input ?? '');
    const m = raw.match(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]+?)-----END \1-----/);
    if (!m) throw Error('Paste a valid PEM block (-----BEGIN ...-----).');
    const label = m[1];
    const b64 = m[2].replace(/\s+/g, '');
    if (!b64 || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/=]+$/.test(b64))
      throw Error('Invalid Base64 inside PEM block.');
    const bin = atob(b64);
    const der = Uint8Array.from(bin, c => c.charCodeAt(0));
    const hash = await crypto.subtle.digest('SHA-256', der);
    const fp = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join(':');
    const lines = [
      'PEM Type: ' + label + ' (' + der.length + ' bytes DER)',
      'SHA-256 Fingerprint: ' + fp
    ];
    if (label.includes('PRIVATE KEY')) lines.push('Warning: Private key detected. Keep offline and never share!');

    const strings = [], times = [], algos = [];
    const walk = (start, end, depth) => {
      if (depth > 16) return;
      let p = start;
      while (p < end) {
        const t = readTLV(der, p, end);
        const body = der.subarray(t.start, t.next);
        if ((t.tag & 0x20) === 0x20) walk(t.start, t.next, depth + 1);
        else if (t.tag === 0x06) {
          const hex = decodeOID(body);
          if (OIDS[hex]) algos.push(OIDS[hex]);
        } else if ([0x0c, 0x13, 0x16, 0x14].includes(t.tag)) {
          strings.push(new TextDecoder().decode(body));
        } else if (t.tag === 0x17 || t.tag === 0x18) {
          times.push(parseAsnDate(new TextDecoder().decode(body), t.tag === 0x18));
        }
        p = t.next;
      }
    };
    try {
      walk(0, der.length, 0);
    } catch (err) {
      throw Error('Malformed DER structure: ' + err.message);
    }
    const keyAlg = algos.find(a => ['RSA', 'ECDSA', 'Ed25519', 'Ed448'].includes(a));
    if (keyAlg) lines.push('Key algorithm: ' + keyAlg);
    if (times.length >= 2) lines.push('Validity: ' + times[0] + ' → ' + times[1]);
    if (strings.length) lines.push('Distinguished names / strings: ' + [...new Set(strings)].slice(0, 12).join(', '));
    return lines.join('\n');
  }

  function loanCalc(_input, o = {}) {
    const P = o.principal, rate = o.rate, years = o.years;
    if (!Number.isFinite(P) || P <= 0 || P > 1e12) throw Error('Principal must be positive and up to 1e12.');
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) throw Error('Annual interest rate must be 0% to 100%.');
    if (!Number.isInteger(years) || years < 1 || years > 50) throw Error('Term must be 1 to 50 years.');
    const n = years * 12, r = rate / 100 / 12;
    const monthly = r === 0 ? P / n : (P * r * (1 + r) ** n) / ((1 + r) ** n - 1);
    const total = monthly * n;
    const interest = total - P;
    let bal = P;
    const yearly = [];
    for (let y = 1; y <= years; y++) {
      let yInt = 0, yPrin = 0;
      for (let m = 0; m < 12; m++) {
        const mi = bal * r;
        const mp = monthly - mi;
        yInt += mi; yPrin += mp; bal = Math.max(0, bal - mp);
      }
      if (y <= 5 || y === years)
        yearly.push('Year ' + y + ': principal ' + yPrin.toFixed(2) + ' · interest ' + yInt.toFixed(2) + ' · balance ' + bal.toFixed(2));
    }
    return [
      'Monthly payment: ' + monthly.toFixed(2),
      'Total paid (' + n + ' months): ' + total.toFixed(2),
      'Total interest: ' + interest.toFixed(2),
      '',
      ...yearly
    ].join('\n');
  }

  const MATH_FUNCS = {
    sqrt: Math.sqrt, abs: Math.abs, sin: Math.sin, cos: Math.cos, tan: Math.tan,
    asin: Math.asin, acos: Math.acos, atan: Math.atan, log: Math.log10, ln: Math.log,
    exp: Math.exp, floor: Math.floor, ceil: Math.ceil, round: Math.round, min: Math.min, max: Math.max
  };
  const MATH_CONST = {pi: Math.PI, e: Math.E, tau: Math.PI * 2};

  function evalMathExpr(expr, env) {
    const tokens = [];
    let i = 0;
    while (i < expr.length) {
      if (/\s/.test(expr[i])) { i++; continue; }
      const num = expr.slice(i).match(/^(\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i);
      if (num) { tokens.push({t: 'num', v: Number(num[0])}); i += num[0].length; continue; }
      const id = expr.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
      if (id) { tokens.push({t: 'id', v: id[0]}); i += id[0].length; continue; }
      if ('+-*/%^(),'.includes(expr[i])) { tokens.push({t: expr[i]}); i++; continue; }
      throw Error('Unexpected character "' + expr[i] + '"');
    }
    let pos = 0;
    const peek = () => tokens[pos];
    const take = () => tokens[pos++];
    function parseAdd() {
      let left = parseMul();
      while (peek()?.t === '+' || peek()?.t === '-') {
        const op = take().t;
        const right = parseMul();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    }
    function parseMul() {
      let left = parsePow();
      while (peek()?.t === '*' || peek()?.t === '/' || peek()?.t === '%') {
        const op = take().t;
        const right = parsePow();
        if ((op === '/' || op === '%') && right === 0) throw Error('Division by zero.');
        left = op === '*' ? left * right : op === '/' ? left / right : left % right;
      }
      return left;
    }
    function parsePow() {
      const base = parseUnary();
      if (peek()?.t === '^') { take(); return base ** parsePow(); }
      return base;
    }
    function parseUnary() {
      if (peek()?.t === '-') { take(); return -parseUnary(); }
      if (peek()?.t === '+') { take(); return parseUnary(); }
      return parsePrimary();
    }
    function parsePrimary() {
      const tok = take();
      if (!tok) throw Error('Unexpected end of expression.');
      if (tok.t === 'num') return tok.v;
      if (tok.t === '(') {
        const v = parseAdd();
        if (take()?.t !== ')') throw Error('Missing closing parenthesis.');
        return v;
      }
      if (tok.t === 'id') {
        if (peek()?.t === '(') {
          take();
          const args = [];
          if (peek()?.t !== ')') {
            while (true) {
              args.push(parseAdd());
              if (peek()?.t === ',') { take(); continue; }
              break;
            }
          }
          if (take()?.t !== ')') throw Error('Missing closing parenthesis for ' + tok.v + '().');
          const fn = MATH_FUNCS[tok.v.toLowerCase()];
          if (!fn) throw Error('Unknown function: ' + tok.v);
          return fn(...args);
        }
        const key = tok.v.toLowerCase();
        if (Object.hasOwn(env, tok.v)) return env[tok.v];
        if (Object.hasOwn(MATH_CONST, key)) return MATH_CONST[key];
        throw Error('Unknown variable: ' + tok.v);
      }
      throw Error('Unexpected token.');
    }
    const result = parseAdd();
    if (pos < tokens.length) throw Error('Unexpected trailing expression.');
    if (!Number.isFinite(result)) throw Error('Result is undefined or infinite.');
    return result;
  }

  function mathCalculator(input) {
    const lines = String(input ?? '').split(/\r\n?|\n|;/).map(s => s.trim()).filter(Boolean);
    if (!lines.length) throw Error('Enter a mathematical expression (e.g. sqrt(3^2 + 4^2)).');
    const env = Object.create(null);
    const out = [];
    for (const line of lines) {
      const assign = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/);
      if (assign) {
        const val = evalMathExpr(assign[2], env);
        env[assign[1]] = val;
        out.push(assign[1] + ' = ' + Number(val.toPrecision(14)));
      } else {
        const val = evalMathExpr(line, env);
        out.push(line + ' = ' + Number(val.toPrecision(14)));
      }
    }
    return out.join('\n');
  }

  function baseConvert(input, o = {}) {
    const raw = String(input ?? '').trim().replace(/_/g, '');
    if (!raw) throw Error('Enter an integer (e.g. 255, 0xff, 0b11111111).');
    const neg = raw.startsWith('-');
    const body = neg ? raw.slice(1) : raw;
    const mode = o.mode || 'Auto';
    let val;
    if (mode === 'Auto') {
      if (/^(0x[0-9a-f]+|0b[01]+|0o[0-7]+|\d+)$/i.test(body)) val = BigInt(body);
      else throw Error('In Auto mode use decimal, 0x hex, 0b binary or 0o octal.');
    } else if (mode === 'Hex (16)') {
      if (!/^(0x)?[0-9a-f]+$/i.test(body)) throw Error('Invalid hexadecimal integer.');
      val = BigInt(body.startsWith('0x') || body.startsWith('0X') ? body : '0x' + body);
    } else if (mode === 'Binary (2)') {
      if (!/^(0b)?[01]+$/i.test(body)) throw Error('Invalid binary integer.');
      val = BigInt(body.startsWith('0b') || body.startsWith('0B') ? body : '0b' + body);
    } else if (mode === 'Octal (8)') {
      if (!/^(0o)?[0-7]+$/i.test(body)) throw Error('Invalid octal integer.');
      val = BigInt(body.startsWith('0o') || body.startsWith('0O') ? body : '0o' + body);
    } else {
      if (!/^\d+$/.test(body)) throw Error('Invalid decimal integer.');
      val = BigInt(body);
    }
    if (neg) val = -val;
    const bits = val === 0n ? 1 : (val < 0n ? (-val).toString(2).length + 1 : val.toString(2).length);
    return [
      'Decimal (10): ' + val.toString(10),
      'Hex (16): ' + (val < 0n ? '-' : '') + '0x' + (val < 0n ? -val : val).toString(16).toUpperCase(),
      'Binary (2): ' + (val < 0n ? '-' : '') + '0b' + (val < 0n ? -val : val).toString(2),
      'Octal (8): ' + (val < 0n ? '-' : '') + '0o' + (val < 0n ? -val : val).toString(8),
      'Bit width: ' + bits + ' bits · Uint32 low: ' + BigInt.asUintN(32, val).toString(10)
    ].join('\n');
  }

  function slugTool(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter text to format as a slug or identifier.');
    const words = raw.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    if (!words.length) throw Error('No alphanumeric characters found to format.');
    const mode = o.mode || 'kebab-case';
    if (mode === 'kebab-case') return words.join('-');
    if (mode === 'snake_case') return words.join('_');
    if (mode === 'CONSTANT_CASE') return words.join('_').toUpperCase();
    if (mode === 'PascalCase') return words.map(w => w[0].toUpperCase() + w.slice(1)).join('');
    if (mode === 'camelCase') return words[0] + words.slice(1).map(w => w[0].toUpperCase() + w.slice(1)).join('');
    throw Error('Unsupported identifier format.');
  }

  function markdownTool(input) {
    const raw = String(input ?? '');
    if (!raw.trim()) throw Error('Paste Markdown text to convert.');
    const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const inline = s => {
      let t = esc(s);
      t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
      t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      t = t.replace(/\*([^*]+)\*/g, '<em>$1</em>');
      t = t.replace(/~~([^~]+)~~/g, '<del>$1</del>');
      t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
        const clean = /^(https?:\/\/|\/|#)/i.test(href) ? href : '#blocked';
        return `<a href="${clean}">${label}</a>`;
      });
      return t;
    };

    const lines = raw.split(/\r\n?|\n/);
    const out = [];
    let inCode = false, listType = null;
    const closeList = () => { if (listType) { out.push('</' + listType + '>'); listType = null; } };
    for (const line of lines) {
      if (line.trim().startsWith('```')) {
        closeList();
        out.push(inCode ? '</code></pre>' : '<pre><code>');
        inCode = !inCode; continue;
      }
      if (inCode) { out.push(esc(line)); continue; }
      const h = line.match(/^(#{1,6})\s+(.+)$/);
      if (h) { closeList(); out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); continue; }
      if (/^[-*_]{3,}\s*$/.test(line.trim())) { closeList(); out.push('<hr>'); continue; }
      const bq = line.match(/^>\s?(.*)$/);
      if (bq) { closeList(); out.push('<blockquote>' + inline(bq[1]) + '</blockquote>'); continue; }
      const ul = line.match(/^\s*[-*+]\s+(.+)$/);
      if (ul) {
        if (listType !== 'ul') { closeList(); out.push('<ul>'); listType = 'ul'; }
        out.push('<li>' + inline(ul[1]) + '</li>'); continue;
      }
      const ol = line.match(/^\s*\d+\.\s+(.+)$/);
      if (ol) {
        if (listType !== 'ol') { closeList(); out.push('<ol>'); listType = 'ol'; }
        out.push('<li>' + inline(ol[1]) + '</li>'); continue;
      }
      closeList();
      if (line.trim()) out.push('<p>' + inline(line.trim()) + '</p>');
    }
    closeList();
    if (inCode) out.push('</code></pre>');
    return out.join('\n');
  }

  function wrapTool(input, o = {}) {
    const raw = String(input ?? '');
    const width = Number.isInteger(o.width) ? o.width : 80;
    if (width < 20 || width > 200) throw Error('Line width must be 20 to 200 characters.');
    const indent = ' '.repeat(Math.max(0, Math.min(16, Number.isInteger(o.indent) ? o.indent : 0)));
    const paragraphs = raw.split(/\r\n?|\n/);
    const out = [];
    for (const para of paragraphs) {
      const words = para.trim().split(/\s+/).filter(Boolean);
      if (!words.length) { out.push(''); continue; }
      let line = indent + words[0];
      for (let i = 1; i < words.length; i++) {
        if (line.length + 1 + words[i].length > width) {
          out.push(line);
          line = indent + words[i];
        } else line += ' ' + words[i];
      }
      out.push(line);
    }
    return out.join('\n');
  }

  function inspectSitemap(input) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste XML sitemap content.');
    if (utf8.encode(raw).length > 1048576) throw Error('Sitemap input exceeds 1 MiB.');
    const clean = raw.replace(/<!--[\s\S]*?-->/g, '');
    const isIndex = /<sitemapindex\b/i.test(clean);
    const isUrlset = /<urlset\b/i.test(clean);
    if (!isIndex && !isUrlset) throw Error('Expected <urlset> or <sitemapindex> XML root.');

    const blockRe = isIndex ? /<sitemap\b[^>]*>([\s\S]*?)<\/sitemap>/gi : /<url\b[^>]*>([\s\S]*?)<\/url>/gi;
    const tagVal = (block, tag) => block.match(new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)<\\/' + tag + '>', 'i'))?.[1].trim() || '';
    const locs = new Set(), errors = [], entries = [];
    const validFreq = new Set(['always','hourly','daily','weekly','monthly','yearly','never']);

    for (const m of clean.matchAll(blockRe)) {
      const b = m[1];
      const loc = tagVal(b, 'loc');
      const lastmod = tagVal(b, 'lastmod');
      const freq = tagVal(b, 'changefreq');
      const prio = tagVal(b, 'priority');
      if (!/^https?:\/\/\S+$/i.test(loc)) errors.push('Invalid <loc>: ' + (loc || '(empty)'));
      else if (locs.has(loc)) errors.push('Duplicate <loc>: ' + loc);
      else locs.add(loc);
      if (lastmod && Number.isNaN(Date.parse(lastmod))) errors.push('Invalid <lastmod> for ' + loc);
      if (freq && !validFreq.has(freq.toLowerCase())) errors.push('Invalid <changefreq> "' + freq + '" for ' + loc);
      if (prio && (Number.isNaN(Number(prio)) || Number(prio) < 0 || Number(prio) > 1))
        errors.push('Invalid <priority> "' + prio + '" for ' + loc);
      entries.push(loc + (lastmod ? ' (' + lastmod + ')' : ''));
    }

    return [
      'Type: ' + (isIndex ? 'Sitemap Index' : 'URL Set'),
      'Entries found: ' + entries.length + ' · Unique valid URLs: ' + locs.size,
      'Issues: ' + errors.length,
      ...(errors.length ? ['', 'Errors:', ...errors.slice(0, 20)] : []),
      '',
      'URLs (first 25):',
      ...entries.slice(0, 25)
    ].join('\n');
  }

  function inspectJsonLd(input) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste JSON-LD or HTML containing application/ld+json script blocks.');
    if (utf8.encode(raw).length > 1048576) throw Error('Input exceeds 1 MiB.');
    const blocks = [];
    if (raw.startsWith('{') || raw.startsWith('[')) blocks.push(raw);
    else {
      for (const m of raw.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi))
        blocks.push(m[1].trim());
    }
    if (!blocks.length) throw Error('No JSON-LD blocks found.');

    const parsed = [], warnings = [];
    blocks.forEach((b, idx) => {
      let data;
      try { data = JSON.parse(b); }
      catch (err) { throw Error('Invalid JSON in block #' + (idx + 1) + ': ' + err.message); }
      const nodes = Array.isArray(data) ? data : Array.isArray(data['@graph']) ? data['@graph'] : [data];
      if (!data['@context'] && !Array.isArray(data)) warnings.push('Block #' + (idx + 1) + ' missing @context.');
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        if (!node['@type']) warnings.push('Node in block #' + (idx + 1) + ' missing @type.');
      }
      parsed.push(data);
    });
    return [
      'JSON-LD blocks valid: ' + parsed.length,
      ...(warnings.length ? ['Warnings: ' + warnings.join('; ')] : ['Schema keys @context/@type present']),
      '',
      JSON.stringify(parsed.length === 1 ? parsed[0] : parsed, null, 2)
    ].join('\n');
  }

  return {
    handlers: {
      'design.svg': cleanSVG,
      'design.gradient': buildGradient,
      'dev.cron': explainCron,
      'dev.url': parseUrlTool,
      'dev.sql': formatSQL,
      'dev.ini': iniTool,
      'dev.semver': semverTool,
      'codec.hex': codecHex,
      'security.password': passwordTool,
      'security.pem': inspectPEM,
      'math.loan': loanCalc,
      'math.expression': mathCalculator,
      'math.base': baseConvert,
      'text.slug': slugTool,
      'text.markdown': markdownTool,
      'text.wrap': wrapTool,
      'web.sitemap': inspectSitemap,
      'web.jsonld': inspectJsonLd
    }
  };
})();
if (typeof module !== 'undefined') module.exports = batch5;
