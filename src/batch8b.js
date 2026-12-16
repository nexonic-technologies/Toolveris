'use strict';

const batch8b = (() => {
  function tokenizeGraphQL(src) {
    const tokens = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === ',') { i++; continue; }
      if (ch === '#') {
        let j = i;
        while (j < src.length && src[j] !== '\n') j++;
        tokens.push({t: 'comment', v: src.slice(i, j).trimEnd()});
        i = j;
        continue;
      }
      if (src.startsWith('"""', i)) {
        let j = i + 3;
        while (j < src.length && !(src.startsWith('"""', j) && src[j - 1] !== '\\')) j++;
        if (j >= src.length) throw Error('Unterminated GraphQL block string.');
        tokens.push({t: 'str', v: src.slice(i, j + 3)});
        i = j + 3;
        continue;
      }
      if (ch === '"') {
        let j = i + 1;
        while (j < src.length && src[j] !== '"') {
          if (src[j] === '\\') j++;
          j++;
        }
        if (j >= src.length) throw Error('Unterminated GraphQL string literal.');
        tokens.push({t: 'str', v: src.slice(i, j + 1)});
        i = j + 1;
        continue;
      }
      if (src.startsWith('...', i)) { tokens.push({t: 'punct', v: '...'}); i += 3; continue; }
      if ('{}()[]!:=@$&|'.includes(ch)) { tokens.push({t: 'punct', v: ch}); i++; continue; }
      let j = i;
      while (j < src.length && /[\w.\-+]/.test(src[j])) j++;
      if (j === i) throw Error('Unexpected character in GraphQL input: ' + JSON.stringify(ch));
      tokens.push({t: 'word', v: src.slice(i, j)});
      i = j;
    }
    return tokens;
  }

  function formatGraphQL(input, o = {}) {
    const s = String(input ?? '').trim();
    if (!s) throw Error('Enter a GraphQL query or SDL schema.');
    const tokens = tokenizeGraphQL(s);
    if (o.mode === 'Minify') {
      const noComments = tokens.filter(tk => tk.t !== 'comment');
      let out = '';
      for (let i = 0; i < noComments.length; i++) {
        const cur = noComments[i], prev = noComments[i - 1];
        const needSpace = prev && (
          ((prev.t === 'word' || prev.t === 'str') && (cur.t === 'word' || cur.t === 'str' || cur.v === '...' || cur.v === '$')) ||
          (prev.v === '}' && cur.t === 'word') ||
          (prev.v === ')' && (cur.t === 'word' || cur.v === '@'))
        );
        out += (needSpace ? ' ' : '') + cur.v;
      }
      return out.trim();
    }
    let out = '', depth = 0, parens = 0, needNl = false;
    const indent = () => '  '.repeat(depth);
    for (let i = 0; i < tokens.length; i++) {
      const tk = tokens[i], prev = tokens[i - 1], next = tokens[i + 1];
      if (tk.t === 'comment') {
        if (out && !out.endsWith('\n')) out += ' ';
        out += tk.v + '\n';
        needNl = true;
        continue;
      }
      if (tk.v === '}') {
        depth = Math.max(0, depth - 1);
        out = out.replace(/[ \t]+$/, '');
        if (!out.endsWith('\n')) out += '\n';
        out += indent() + '}';
        needNl = true;
        continue;
      }
      if (needNl) {
        out += '\n' + indent();
        needNl = false;
      }
      if (tk.v === '{') {
        if (out && !out.endsWith(' ') && !out.endsWith('\n')) out += ' ';
        out += '{';
        depth++;
        if (next && next.v !== '}') needNl = true;
        continue;
      }
      if (tk.v === '(') { parens++; out += '('; continue; }
      if (tk.v === ')') { parens = Math.max(0, parens - 1); out += ')'; continue; }
      if (tk.v === ':' || tk.v === '!') { out += tk.v === ':' ? ': ' : '!'; continue; }
      if (tk.v === '=') { out += ' = '; continue; }
      if (tk.v === '|' || tk.v === '&') { out += ' ' + tk.v + ' '; continue; }
      if (tk.v === '@' || tk.v === '$' || tk.v === '...') {
        if (prev && (prev.t === 'word' || prev.v === ')' || prev.v === '!') && (tk.v === '@' || tk.v === '...')) out += ' ';
        out += tk.v;
        continue;
      }
      if (tk.v === '[' || tk.v === ']') {
        if (tk.v === '[' && prev && (prev.v === ':' || prev.v === '=')) { /* keep space after : or = */ }
        out += tk.v;
        continue;
      }
      const sameLineField = parens > 0 && prev && prev.v !== '(' && prev.v !== ':' && prev.v !== '=' && prev.v !== '[' && prev.v !== '$' && prev.v !== '@' && prev.v !== '...';
      if (parens === 0 && prev && prev.t === 'word' && !['query', 'mutation', 'subscription', 'fragment', 'on', 'type', 'input', 'interface', 'union', 'enum', 'scalar', 'implements', 'extend', 'schema', 'directive'].includes(prev.v) &&
          prev.v !== ':' && prev.v !== '=' && prev.v !== '$' && prev.v !== '@' && prev.v !== '...') {
        out += '\n' + indent();
      } else if (sameLineField) {
        out += ', ';
      } else if (prev && ((prev.t === 'word' && !'$@'.includes(prev.v)) || prev.t === 'str' || prev.v === ']' || prev.v === '!')) {
        if (!out.endsWith(' ') && !out.endsWith('\n')) out += ' ';
      }
      out += tk.v;
    }
    return out.trim();
  }

  function diffJsonValues(a, b, path, diffs) {
    if (Object.is(a, b)) return;
    if (typeof a !== typeof b || a === null || b === null || Array.isArray(a) !== Array.isArray(b) || typeof a !== 'object') {
      diffs.push({op: '~', path: path || '$', oldVal: a, newVal: b});
      return;
    }
    if (Array.isArray(a)) {
      const maxLen = Math.max(a.length, b.length);
      for (let i = 0; i < maxLen; i++) {
        const p = path + '[' + i + ']';
        if (i >= a.length) diffs.push({op: '+', path: p, newVal: b[i]});
        else if (i >= b.length) diffs.push({op: '-', path: p, oldVal: a[i]});
        else diffJsonValues(a[i], b[i], p, diffs);
      }
      return;
    }
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    for (const k of keys) {
      const p = path ? path + '.' + k : '$.' + k;
      if (!Object.hasOwn(a, k)) diffs.push({op: '+', path: p, newVal: b[k]});
      else if (!Object.hasOwn(b, k)) diffs.push({op: '-', path: p, oldVal: a[k]});
      else diffJsonValues(a[k], b[k], p, diffs);
    }
  }

  function diffJson(input, o = {}) {
    const rawA = String(input ?? '').trim();
    const rawB = String(o.other ?? '').trim();
    if (!rawA || !rawB) throw Error('Enter JSON documents in both input fields.');
    let a, b;
    try { a = JSON.parse(rawA); } catch { throw Error('First input is not valid JSON.'); }
    try { b = JSON.parse(rawB); } catch { throw Error('Second input is not valid JSON.'); }
    const diffs = [];
    diffJsonValues(a, b, '$', diffs);
    if (!diffs.length) return 'No structural differences. Documents are equal.';
    const added = diffs.filter(d => d.op === '+').length;
    const removed = diffs.filter(d => d.op === '-').length;
    const changed = diffs.filter(d => d.op === '~').length;
    const lines = [
      `Summary: ${diffs.length} difference(s) (${added} added, ${removed} removed, ${changed} changed)`,
      ''
    ];
    for (const d of diffs.slice(0, 500)) {
      if (d.op === '+') lines.push(`+ ${d.path}: ${JSON.stringify(d.newVal)}`);
      else if (d.op === '-') lines.push(`- ${d.path}: ${JSON.stringify(d.oldVal)}`);
      else lines.push(`~ ${d.path}: ${JSON.stringify(d.oldVal)} → ${JSON.stringify(d.newVal)}`);
    }
    if (diffs.length > 500) lines.push(`... (${diffs.length - 500} more differences truncated)`);
    return lines.join('\n');
  }

  function parseEnvMap(raw) {
    const map = new Map();
    for (const line of String(raw ?? '').split(/\r\n?|\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const body = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
      const eq = body.indexOf('=');
      if (eq < 1) throw Error('Invalid .env line: ' + trimmed.slice(0, 40));
      const key = body.slice(0, eq).trim();
      let val = body.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      map.set(key, val);
    }
    return map;
  }

  function diffEnv(input, o = {}) {
    const a = parseEnvMap(input);
    const b = parseEnvMap(o.other ?? '');
    if (!a.size && !b.size) throw Error('Enter .env key-value lines in at least one input.');
    const mask = o.mode === 'Mask values';
    const show = v => mask ? (v ? '[redacted:' + v.length + ' chars]' : '[empty]') : JSON.stringify(v);
    const keys = [...new Set([...a.keys(), ...b.keys()])].sort();
    const added = [], removed = [], changed = [];
    let same = 0;
    for (const k of keys) {
      if (!a.has(k)) added.push(`+ ${k} = ${show(b.get(k))}`);
      else if (!b.has(k)) removed.push(`- ${k} = ${show(a.get(k))}`);
      else if (a.get(k) !== b.get(k)) changed.push(`~ ${k}: ${show(a.get(k))} → ${show(b.get(k))}`);
      else same++;
    }
    return [
      `Keys: A=${a.size}, B=${b.size} · Added: ${added.length} · Removed: ${removed.length} · Changed: ${changed.length} · Unchanged: ${same}`,
      '',
      ...removed, ...added, ...changed,
      ...(added.length + removed.length + changed.length === 0 ? ['Environment files have identical keys and values.'] : [])
    ].join('\n');
  }

  function parseUserAgent(input) {
    const ua = String(input ?? '').trim();
    if (!ua) throw Error('Enter a HTTP User-Agent string.');
    if (ua.length > 2048) throw Error('User-Agent exceeds 2,048 characters.');
    let browser = 'Unknown';
    const bRules = [
      ['Edge', /Edg(?:A|iOS)?\/([\d.]+)/],
      ['Opera', /(?:OPR|Opera)\/([\d.]+)/],
      ['Samsung Internet', /SamsungBrowser\/([\d.]+)/],
      ['Firefox', /(?:Firefox|FxiOS)\/([\d.]+)/],
      ['Chrome', /(?:Chrome|CriOS)\/([\d.]+)/],
      ['Safari', /Version\/([\d.]+).*Safari\//],
      ['curl', /curl\/([\d.]+)/i],
      ['Node/undici', /Node\.js|undici/i],
      ['Python requests', /python-requests\/([\d.]+)/i]
    ];
    for (const [name, rx] of bRules) {
      const m = ua.match(rx);
      if (m) { browser = m[1] ? `${name} ${m[1]}` : name; break; }
    }
    let engine = 'Unknown';
    if (/AppleWebKit\/([\d.]+)/.test(ua)) engine = /Chrome|Edg|OPR/.test(ua) ? 'Blink (WebKit-derived)' : 'WebKit';
    else if (/Gecko\/[\d]+/.test(ua)) engine = 'Gecko';
    else if (/Trident\/([\d.]+)/.test(ua)) engine = 'Trident';

    let os = 'Unknown';
    if (/Windows NT 10\.0/.test(ua)) os = 'Windows 10/11';
    else if (/Windows NT 6\.\d/.test(ua)) os = 'Windows (Legacy)';
    else if (/Android ([\d.]+)/.test(ua)) os = 'Android ' + ua.match(/Android ([\d.]+)/)[1];
    else if (/(?:iPhone|iPad|iPod).*OS ([\d_]+)/.test(ua)) os = 'iOS/iPadOS ' + ua.match(/OS ([\d_]+)/)[1].replace(/_/g, '.');
    else if (/Mac OS X ([\d_]+)/.test(ua)) os = 'macOS ' + ua.match(/Mac OS X ([\d_]+)/)[1].replace(/_/g, '.');
    else if (/Linux/.test(ua)) os = 'Linux';

    const isBot = /bot|crawler|spider|slurp|curl|wget|python|headless/i.test(ua);
    const device = isBot ? 'Bot / CLI client' : /iPad|Tablet/i.test(ua) ? 'Tablet' : /Mobi|iPhone|Android.*Mobile/i.test(ua) ? 'Mobile' : 'Desktop';
    const arch = /arm64|aarch64/i.test(ua) ? 'ARM64' : /x86_64|Win64|x64|WOW64/i.test(ua) ? 'x86_64' : 'Unspecified';

    return [
      'Client / Browser: ' + browser,
      'Engine: ' + engine,
      'Operating system: ' + os,
      'Device class: ' + device,
      'CPU hint: ' + arch,
      'Automated / crawler flag: ' + (isBot ? 'Yes' : 'No')
    ].join('\n');
  }

  function inspectSpfDmarc(input) {
    const raw = String(input ?? '').trim().replace(/^"|"$/g, '');
    if (!raw) throw Error('Enter a DNS TXT record (v=spf1 ... or v=DMARC1 ...).');
    if (/^v=spf1\b/i.test(raw)) {
      const terms = raw.split(/\s+/).slice(1);
      let lookups = 0;
      const lines = ['Record type: SPF (RFC 7208)', 'Terms: ' + terms.length, ''];
      const warnings = [];
      for (const term of terms) {
        const qual = '+-~?'.includes(term[0]) ? term[0] : '+';
        const qLabel = {'+': 'Pass (+)', '-': 'Fail (-)', '~': 'SoftFail (~)', '?': 'Neutral (?)'}[qual];
        const body = '+-~?'.includes(term[0]) ? term.slice(1) : term;
        const mech = body.split(/[:=]/)[0].toLowerCase();
        const countsLookup = ['include', 'a', 'mx', 'ptr', 'exists', 'redirect'].includes(mech);
        if (countsLookup) lookups++;
        lines.push(`${qLabel.padEnd(13)} ${body}${countsLookup ? '  [+1 DNS lookup]' : ''}`);
        if (mech === 'ptr') warnings.push('WARN: ptr mechanism is deprecated by RFC 7208.');
        if (mech === 'all' && (qual === '+' || qual === '?'))
          warnings.push('WARN: ' + qual + 'all permits unauthorized senders.');
      }
      if (lookups > 10) warnings.push('ERROR: ' + lookups + ' DNS lookups exceed RFC 7208 limit of 10.');
      lines.unshift(`DNS lookups: ${lookups} / 10 max`, '');
      if (warnings.length) lines.push('', ...warnings);
      return lines.join('\n');
    }
    if (/^v=DMARC1\b/i.test(raw)) {
      const tags = raw.split(';').map(x => x.trim()).filter(Boolean);
      const map = {};
      for (const t of tags) {
        const eq = t.indexOf('=');
        if (eq > 0) map[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
      }
      const lines = ['Record type: DMARC (RFC 7489)', ''];
      for (const [k, v] of Object.entries(map)) lines.push(`${k} = ${v}`);
      lines.push('');
      lines.push('Policy enforcement: ' + (map.p === 'reject' ? 'Strong (reject)' : map.p === 'quarantine' ? 'Moderate (quarantine)' : 'Monitor-only (' + (map.p || 'missing') + ')'));
      lines.push('DKIM alignment: ' + (map.adkim === 's' ? 'Strict (s)' : 'Relaxed (r)'));
      lines.push('SPF alignment: ' + (map.aspf === 's' ? 'Strict (s)' : 'Relaxed (r)'));
      return lines.join('\n');
    }
    throw Error('Record must start with v=spf1 or v=DMARC1.');
  }

  function cookiesTool(input, o = {}) {
    const mode = o.mode || 'Parse Set-Cookie / Cookie header';
    if (mode === 'Build Set-Cookie header') {
      const name = String(o.cookieName || 'session').trim();
      const val = String(input ?? '').trim();
      if (!name || /[;=,\s]/.test(name)) throw Error('Enter a valid RFC 6265 cookie name.');
      const parts = [`${name}=${val}`];
      if (o.path) parts.push(`Path=${o.path}`);
      if (o.maxAge !== undefined && o.maxAge !== '' && Number.isFinite(Number(o.maxAge))) parts.push(`Max-Age=${Math.round(Number(o.maxAge))}`);
      if (o.sameSite && o.sameSite !== 'None (omit)') parts.push(`SameSite=${o.sameSite}`);
      parts.push('Secure', 'HttpOnly');
      return 'Set-Cookie: ' + parts.join('; ');
    }
    const raw = String(input ?? '').trim().replace(/^set-cookie:\s*/i, '').replace(/^cookie:\s*/i, '');
    if (!raw) throw Error('Enter a Set-Cookie or Cookie header value.');
    const parts = raw.split(';').map(x => x.trim()).filter(Boolean);
    const [first, ...attrs] = parts;
    const eq = first.indexOf('=');
    if (eq < 1) throw Error('Cookie must start with name=value.');
    const cname = first.slice(0, eq).trim(), cval = first.slice(eq + 1).trim();
    const attrMap = {};
    for (const a of attrs) {
      const ae = a.indexOf('=');
      if (ae < 0) attrMap[a.toLowerCase()] = true;
      else attrMap[a.slice(0, ae).trim().toLowerCase()] = a.slice(ae + 1).trim();
    }
    const notes = [];
    if (!attrMap.secure) notes.push('Note: Secure flag missing (readable over HTTP).');
    if (!attrMap.httponly) notes.push('Note: HttpOnly missing (accessible to document.cookie).');
    if (!attrMap.samesite) notes.push('Note: SameSite missing (defaults to Lax in modern browsers).');
    if (cname.startsWith('__Host-') && (!attrMap.secure || attrMap.domain || attrMap.path !== '/'))
      notes.push('WARN: __Host- prefix requires Secure, Path=/, and no Domain attribute.');
    return [
      `Name: ${cname}`,
      `Value: ${cval} (${cval.length} chars)`,
      'Attributes: ' + (Object.keys(attrMap).length ? JSON.stringify(attrMap) : '(none)'),
      ...(notes.length ? ['', ...notes] : ['', 'Security flags look healthy.'])
    ].join('\n');
  }

  function factorialBig(n) {
    let r = 1n;
    for (let i = 2n; i <= BigInt(n); i++) r *= i;
    return r;
  }

  function combinatoricsCalc(_input, o = {}) {
    const n = Number.isInteger(o.n) ? o.n : 10;
    const r = Number.isInteger(o.r) ? o.r : 3;
    if (n < 0 || n > 500 || r < 0 || r > n) throw Error('Require integers with 0 <= r <= n <= 500.');
    const nFact = factorialBig(n);
    const perm = nFact / factorialBig(n - r);
    const comb = perm / factorialBig(r);
    let a = 0n, b = 1n;
    for (let i = 0; i < n; i++) [a, b] = [b, a + b];
    const lines = [
      `n = ${n}, r = ${r}`,
      `Factorial n! = ${nFact.toString()}`,
      `Permutations nPr = ${perm.toString()}`,
      `Combinations nCr = ${comb.toString()}`,
      `Combinations with repetition C(n+r-1, r) = ${(factorialBig(n + r - 1) / (factorialBig(r) * factorialBig(n - 1))).toString()}`,
      `Fibonacci F(${n}) = ${a.toString()}`
    ];
    if (n <= 200) lines.push(`Catalan C(${n}) = ${(factorialBig(2 * n) / (factorialBig(n + 1) * factorialBig(n))).toString()}`);
    return lines.join('\n');
  }

  function linearRegression(input, o = {}) {
    const lines = String(input ?? '').split(/\r\n?|\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) throw Error('Enter at least two x,y coordinate pairs (one per line).');
    if (lines.length > 10000) throw Error('Maximum 10,000 coordinate pairs.');
    const pts = lines.map((line, i) => {
      const m = line.split(/[\s,;]+/).filter(Boolean).map(Number);
      if (m.length !== 2 || !Number.isFinite(m[0]) || !Number.isFinite(m[1]))
        throw Error('Invalid x,y pair on line ' + (i + 1) + '.');
      return m;
    });
    const n = pts.length;
    const mx = pts.reduce((s, p) => s + p[0], 0) / n;
    const my = pts.reduce((s, p) => s + p[1], 0) / n;
    let sxx = 0, syy = 0, sxy = 0;
    for (const [x, y] of pts) {
      sxx += (x - mx) ** 2;
      syy += (y - my) ** 2;
      sxy += (x - mx) * (y - my);
    }
    if (sxx === 0) throw Error('All x values are identical; slope is undefined.');
    const slope = sxy / sxx;
    const intercept = my - slope * mx;
    const r = syy === 0 ? 1 : sxy / Math.sqrt(sxx * syy);
    const r2 = r * r;
    const sse = pts.reduce((s, [x, y]) => s + (y - (slope * x + intercept)) ** 2, 0);
    const rmse = Math.sqrt(sse / n);
    const out = [
      `Points: ${n}`,
      `Equation: y = ${slope.toPrecision(6)}x ${intercept >= 0 ? '+ ' : '- '}${Math.abs(intercept).toPrecision(6)}`,
      `Pearson r: ${r.toFixed(6)}`,
      `R² (coefficient of determination): ${r2.toFixed(6)}`,
      `RMSE: ${rmse.toFixed(6)}`
    ];
    if (Number.isFinite(o.predictX)) out.push(`Predicted y at x = ${o.predictX}: ${(slope * o.predictX + intercept).toFixed(6)}`);
    return out.join('\n');
  }

  function gcdBig(a, b) {
    let x = a < 0n ? -a : a, y = b < 0n ? -b : b;
    while (y !== 0n) [x, y] = [y, x % y];
    return x || 1n;
  }

  function parseTerm(tok) {
    const s = tok.trim();
    let m;
    if ((m = s.match(/^([+-]?\d+)\s*\/\s*(\d+)$/))) {
      const den = BigInt(m[2]);
      if (den === 0n) throw Error('Division by zero in fraction.');
      return [BigInt(m[1]), den];
    }
    if ((m = s.match(/^([+-]?)(\d+)(?:\.(\d+))?$/))) {
      const sign = m[1] === '-' ? -1n : 1n;
      const whole = m[2], frac = m[3] || '';
      const scale = 10n ** BigInt(frac.length);
      return [sign * BigInt(whole + frac), scale];
    }
    throw Error('Enter a fraction (a/b), decimal (0.375), or binary expression (3/4 + 5/6).');
  }

  function fractionCalc(input) {
    const s = String(input ?? '').trim();
    if (!s) throw Error('Enter a decimal (0.375) or fraction expression (3/4 + 5/6).');
    let num, den;
    const expr = s.match(/^([^\s]+(?:\s*\/\s*\d+)?)\s*([+\-*])\s*([^\s]+(?:\s*\/\s*\d+)?)$/);
    if (expr) {
      const [n1, d1] = parseTerm(expr[1]);
      const [n2, d2] = parseTerm(expr[3]);
      if (expr[2] === '+') { num = n1 * d2 + n2 * d1; den = d1 * d2; }
      else if (expr[2] === '-') { num = n1 * d2 - n2 * d1; den = d1 * d2; }
      else { num = n1 * n2; den = d1 * d2; }
    } else {
      [num, den] = parseTerm(s);
    }
    const g = gcdBig(num, den);
    const rn = num / g, rd = den / g;
    const dec = Number(rn) / Number(rd);
    const whole = rn / rd, rem = (rn < 0n ? -rn : rn) % rd;
    const mixed = whole !== 0n && rem !== 0n ? `${whole} ${rem}/${rd}` : rem === 0n ? `${whole}` : `${rn}/${rd}`;
    return [
      `Simplified fraction: ${rn}/${rd}`,
      `Mixed number: ${mixed}`,
      `Decimal: ${Number.isFinite(dec) ? dec.toPrecision(12).replace(/\.?0+$/, '') : 'Out of IEEE float range'}`,
      `Percentage: ${Number.isFinite(dec) ? (dec * 100).toFixed(4).replace(/\.?0+$/, '') + '%' : 'N/A'}`
    ].join('\n');
  }

  function bandwidthCalc(_input, o = {}) {
    const size = Number(o.size ?? 10);
    const sizeUnit = o.sizeUnit || 'GB (decimal 10^9)';
    const rate = Number(o.rate ?? 100);
    const rateUnit = o.mode || 'Mbps (megabits/s)';
    const overhead = Number.isFinite(o.overhead) ? o.overhead : 5;
    if (!Number.isFinite(size) || size <= 0 || !Number.isFinite(rate) || rate <= 0)
      throw Error('File size and link speed must be positive numbers.');
    if (overhead < 0 || overhead >= 95) throw Error('Overhead must be between 0% and 94%.');
    const sizeBytes = {
      'MB (10^6 B)': 1e6, 'MiB (2^20 B)': 1048576,
      'GB (decimal 10^9)': 1e9, 'GiB (binary 2^30)': 1073741824, 'TB (10^12 B)': 1e12
    }[sizeUnit] * size;
    const bps = {
      'Kbps (kilobits/s)': 1e3, 'Mbps (megabits/s)': 1e6, 'Gbps (gigabits/s)': 1e9,
      'MB/s (megabytes/s)': 8e6, 'MiB/s (mebibytes/s)': 8 * 1048576
    }[rateUnit] * rate;
    const effectiveBps = bps * (1 - overhead / 100);
    const totalBits = sizeBytes * 8;
    const secs = totalBits / effectiveBps;
    const hrs = Math.floor(secs / 3600);
    const mins = Math.floor((secs % 3600) / 60);
    const remS = secs % 60;
    return [
      `Data size: ${(sizeBytes / 1e9).toFixed(3)} GB (${(sizeBytes / 1073741824).toFixed(3)} GiB)`,
      `Raw speed: ${(bps / 1e6).toFixed(2)} Mbps (${(bps / 8e6).toFixed(2)} MB/s)`,
      `Effective speed (${overhead}% overhead): ${(effectiveBps / 1e6).toFixed(2)} Mbps (${(effectiveBps / 8 / 1048576).toFixed(2)} MiB/s)`,
      `Estimated transfer time: ${hrs}h ${mins}m ${remS.toFixed(1)}s (${secs.toFixed(2)} s total)`
    ].join('\n');
  }

  function countSyllables(word) {
    const clean = word.toLowerCase().replace(/[^a-z]/g, '');
    if (!clean) return 0;
    if (clean.length <= 3) return 1;
    const trimmed = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
    const groups = trimmed.match(/[aeiouy]{1,2}/g);
    return Math.max(1, groups ? groups.length : 1);
  }

  function readabilityAnalysis(input, o = {}) {
    const s = String(input ?? '').trim();
    if (!s) throw Error('Enter text to analyze readability.');
    const wpm = Number.isFinite(o.wpm) && o.wpm >= 50 && o.wpm <= 600 ? o.wpm : 200;
    const words = s.match(/[\p{L}\p{N}'-]+/gu) || [];
    if (!words.length) throw Error('No words detected in input.');
    const sentences = Math.max(1, s.split(/[.!?]+(?:\s|$)/).filter(x => x.trim()).length);
    const letters = (s.match(/[\p{L}\p{N}]/gu) || []).length;
    let syllables = 0, complex = 0;
    for (const w of words) {
      const sy = countSyllables(w);
      syllables += sy;
      if (sy >= 3) complex++;
    }
    const wCount = words.length;
    const fleschEase = 206.835 - 1.015 * (wCount / sentences) - 84.6 * (syllables / wCount);
    const fkGrade = 0.39 * (wCount / sentences) + 11.8 * (syllables / wCount) - 15.59;
    const ari = 4.71 * (letters / wCount) + 0.5 * (wCount / sentences) - 21.43;
    const fog = 0.4 * ((wCount / sentences) + 100 * (complex / wCount));
    const readMin = wCount / wpm;
    return [
      `Words: ${wCount} · Sentences: ${sentences} · Estimated syllables: ${syllables}`,
      `Avg words/sentence: ${(wCount / sentences).toFixed(1)} · Complex words (>=3 syllables): ${complex}`,
      `Flesch Reading Ease: ${fleschEase.toFixed(1)} (${fleschEase >= 60 ? 'Plain / accessible' : fleschEase >= 30 ? 'Technical / college' : 'Dense academic'})`,
      `Flesch-Kincaid Grade Level: ${fkGrade.toFixed(1)}`,
      `Automated Readability Index (ARI): ${ari.toFixed(1)}`,
      `Gunning Fog Index: ${fog.toFixed(1)}`,
      `Estimated reading time (@ ${wpm} WPM): ${Math.max(1, Math.round(readMin * 60))} sec (${readMin.toFixed(2)} min)`
    ].join('\n');
  }

  function frequencyAnalysis(input, o = {}) {
    const s = String(input ?? '');
    if (!s.trim()) throw Error('Enter text to analyze token frequency.');
    const mode = o.mode || 'Words';
    let tokens = [];
    if (mode === 'Words') tokens = s.toLocaleLowerCase().match(/[\p{L}\p{N}'-]+/gu) || [];
    else if (mode === 'Characters') {
      for (const seg of new Intl.Segmenter(undefined, {granularity: 'grapheme'}).segment(s.replace(/\s+/g, ''))) tokens.push(seg.segment);
    } else if (mode === 'Lines') tokens = s.split(/\r\n?|\n/).map(x => x.trim()).filter(Boolean);
    else if (mode === 'Bigrams') {
      const w = s.toLocaleLowerCase().match(/[\p{L}\p{N}'-]+/gu) || [];
      for (let i = 0; i < w.length - 1; i++) tokens.push(w[i] + ' ' + w[i + 1]);
    } else throw Error('Select a frequency unit.');
    if (!tokens.length) throw Error('No tokens found for ' + mode + '.');
    const counts = new Map();
    for (const t of tokens) counts.set(t, (counts.get(t) || 0) + 1);
    const total = tokens.length;
    let entropy = 0;
    for (const c of counts.values()) {
      const p = c / total;
      entropy -= p * Math.log2(p);
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const lines = [
      `Mode: ${mode} · Total: ${total} · Unique: ${counts.size} · Type-token ratio: ${((counts.size / total) * 100).toFixed(1)}%`,
      `Shannon entropy: ${entropy.toFixed(4)} bits/${mode === 'Characters' ? 'char' : 'token'}`,
      ''
    ];
    for (const [tok, c] of sorted.slice(0, 30)) {
      const pct = ((c / total) * 100).toFixed(1).padStart(5);
      lines.push(`${String(c).padStart(5)} (${pct}%)  ${tok}`);
    }
    if (sorted.length > 30) lines.push(`... (${sorted.length - 30} more unique items)`);
    return lines.join('\n');
  }

  const handlers = {
    'dev.graphql': formatGraphQL,
    'dev.diffjson': diffJson,
    'dev.envdiff': diffEnv,
    'dev.useragent': parseUserAgent,
    'web.spf': inspectSpfDmarc,
    'web.cookies': cookiesTool,
    'math.combinatorics': combinatoricsCalc,
    'math.regression': linearRegression,
    'math.fraction': fractionCalc,
    'eng.bandwidth': bandwidthCalc,
    'text.readability': readabilityAnalysis,
    'text.frequency': frequencyAnalysis
  };
  return {handlers, countSyllables};
})();
if (typeof module !== 'undefined') module.exports = batch8b;
