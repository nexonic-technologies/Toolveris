'use strict';

const batch11b = (() => {
  function sampleFromSchema(schema, depth = 0) {
    if (!schema || typeof schema !== 'object' || depth > 8) return null;
    if (Object.hasOwn(schema, 'const')) return schema.const;
    if (Object.hasOwn(schema, 'default')) return schema.default;
    if (Array.isArray(schema.examples) && schema.examples.length) return schema.examples[0];
    if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];
    const t = Array.isArray(schema.type) ? schema.type[0] : schema.type || (schema.properties ? 'object' : schema.items ? 'array' : 'string');
    if (t === 'null') return null;
    if (t === 'boolean') return true;
    if (t === 'integer' || t === 'number') {
      const min = Number.isFinite(schema.minimum) ? schema.minimum : Number.isFinite(schema.exclusiveMinimum) ? schema.exclusiveMinimum + 1 : 1;
      const max = Number.isFinite(schema.maximum) ? schema.maximum : min + 100;
      const mid = min > max ? min : (t === 'integer' ? Math.ceil(min) : Number(((min + max) / 2).toFixed(2)));
      return mid;
    }
    if (t === 'string') {
      if (schema.format === 'email') return 'user@toolveris.example';
      if (schema.format === 'uuid') return '550e8400-e29b-41d4-a716-446655440000';
      if (schema.format === 'date') return '2026-12-16';
      if (schema.format === 'date-time') return '2026-12-16T12:00:00Z';
      if (schema.format === 'uri' || schema.format === 'url') return 'https://example.com/';
      if (schema.format === 'ipv4') return '192.0.2.10';
      return 'sample';
    }
    if (t === 'array') {
      const count = Math.max(1, Math.min(3, Number(schema.minItems || 1)));
      const itemSchema = Array.isArray(schema.items) ? schema.items[0] : (schema.items || {type: 'string'});
      return Array.from({length: count}, () => sampleFromSchema(itemSchema, depth + 1));
    }
    if (t === 'object') {
      const obj = {};
      for (const [k, v] of Object.entries(schema.properties || {})) obj[k] = sampleFromSchema(v, depth + 1);
      return obj;
    }
    return 'sample';
  }

  function jsonSchemaMock(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste a JSON Schema object.');
    let schema;
    try { schema = JSON.parse(raw); } catch { throw Error('Schema must be valid JSON.'); }
    const count = Number.isInteger(o.count) ? Math.max(1, Math.min(20, o.count)) : 1;
    const out = count === 1 ? sampleFromSchema(schema) : Array.from({length: count}, () => sampleFromSchema(schema));
    return JSON.stringify(out, null, 2);
  }

  function explainRegex(input) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter a regular expression pattern to analyze.');
    let pat = raw, flags = '';
    const lit = raw.match(/^\/(.+)\/([dgimsuvy]*)$/s);
    if (lit) { pat = lit[1]; flags = lit[2]; }
    try { new RegExp(pat, flags); } catch (e) { throw Error('Invalid RegExp syntax: ' + e.message); }

    const steps = [];
    let nestedQuantRisk = false, groupDepth = 0;
    const groupHasQuantStack = [];
    for (let i = 0; i < pat.length; i++) {
      const ch = pat[i];
      if (ch === '\\' && i + 1 < pat.length) {
        const esc = pat[i + 1]; i++;
        const map = {d: 'digit [0-9]', D: 'non-digit', w: 'word char', W: 'non-word char', s: 'whitespace', S: 'non-whitespace', b: 'word boundary', n: 'newline', t: 'tab'};
        steps.push(`\\${esc}  →  ${map[esc] || 'escaped literal ' + JSON.stringify(esc)}`);
      } else if (ch === '[') {
        let j = i + 1;
        while (j < pat.length && pat[j] !== ']') { if (pat[j] === '\\') j++; j++; }
        const cls = pat.slice(i, j + 1);
        steps.push(`${cls}  →  character class ${cls.startsWith('[^') ? '(negated)' : ''}`);
        i = j;
      } else if (ch === '(') {
        groupDepth++;
        let desc = 'capturing group start';
        if (pat.startsWith('(?:', i)) desc = 'non-capturing group start';
        else if (pat.startsWith('(?=', i)) desc = 'positive lookahead start';
        else if (pat.startsWith('(?!', i)) desc = 'negative lookahead start';
        else if (pat.startsWith('(?<=', i)) desc = 'positive lookbehind start';
        else if (pat.startsWith('(?<!', i)) desc = 'negative lookbehind start';
        else if (pat.startsWith('(?<', i)) desc = 'named capturing group start';
        groupHasQuantStack.push(false);
        steps.push(`(  →  ${desc} (depth ${groupDepth})`);
      } else if (ch === ')') {
        const innerHadQuant = groupHasQuantStack.pop() || false;
        const next = pat[i + 1] || '';
        if (innerHadQuant && '*+{'.includes(next)) nestedQuantRisk = true;
        groupDepth = Math.max(0, groupDepth - 1);
        steps.push(')  →  group end');
      } else if (ch === '^') steps.push('^  →  start of string / line');
      else if (ch === '$') steps.push('$  →  end of string / line');
      else if (ch === '.') steps.push('.  →  any character' + (flags.includes('s') ? ' (including newline)' : ' (except newline)'));
      else if (ch === '|') steps.push('|  →  alternation OR');
      else if ('*+?{'.includes(ch)) {
        if (groupHasQuantStack.length) groupHasQuantStack[groupHasQuantStack.length - 1] = true;
        let q = ch;
        if (ch === '{') { const close = pat.indexOf('}', i); if (close > i) { q = pat.slice(i, close + 1); i = close; } }
        const lazy = pat[i + 1] === '?' ? (i++, ' (lazy)') : '';
        steps.push(`${q}${lazy}  →  quantifier`);
      } else {
        steps.push(`${JSON.stringify(ch)}  →  literal character`);
      }
    }
    return [
      `Pattern: /${pat}/${flags}`,
      `Tokens summarized: ${steps.length} · Max group nesting: ${nestedQuantRisk ? 'Nested quantifiers detected!' : 'Normal'}`,
      ...(nestedQuantRisk ? ['WARN: Nested quantifiers (e.g. (a+)+) may cause exponential backtracking on long inputs.'] : ['No nested-quantifier backtracking hazard detected.']),
      '',
      ...steps.slice(0, 120)
    ].join('\n');
  }

  function convertRedirects(input, o = {}) {
    const lines = String(input ?? '').split(/\r\n?|\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
    if (!lines.length) throw Error('Enter redirect lines: <from_path> <to_url_or_path> [301|302].');
    const rules = lines.map(l => {
      const parts = l.split(/[\s,;]+/).filter(Boolean);
      if (parts.length < 2) throw Error('Need <from> <to> on line: ' + l);
      const code = /^(301|302|307|308|200)$/.test(parts[2] || '') ? Number(parts[2]) : 301;
      return {from: parts[0], to: parts[1], code};
    });
    const mode = o.mode || 'Nginx return/rewrite';
    if (mode === 'Nginx return/rewrite') {
      return rules.map(r => `location = ${r.from} { return ${r.code} ${r.to}; }`).join('\n');
    }
    if (mode === 'Apache .htaccess') {
      return ['RewriteEngine On', ...rules.map(r => `Redirect ${r.code} ${r.from} ${r.to}`)].join('\n');
    }
    if (mode === 'Netlify _redirects') {
      return rules.map(r => `${r.from}  ${r.to}  ${r.code}`).join('\n');
    }
    return JSON.stringify(rules.map(r => ({source: r.from, destination: r.to, permanent: r.code === 301 || r.code === 308})), null, 2);
  }

  function pivotCsv(input, o = {}) {
    const lines = String(input ?? '').trim().split(/\r\n?|\n/).filter(Boolean);
    if (lines.length < 2) throw Error('Enter CSV with a header row and at least 1 data row.');
    const splitRow = line => {
      const out = []; let cur = '', q = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
        else if (c === '"') q = true;
        else if (c === ',') { out.push(cur.trim()); cur = ''; }
        else cur += c;
      }
      out.push(cur.trim());
      return out;
    };
    const headers = splitRow(lines[0]);
    const gSpec = String(o.groupCol || '1').trim();
    const vSpec = String(o.valueCol || String(headers.length)).trim();
    const resolveCol = spec => /^\d+$/.test(spec) ? Number(spec) - 1 : headers.indexOf(spec);
    const gi = resolveCol(gSpec), vi = resolveCol(vSpec);
    if (gi < 0 || gi >= headers.length || vi < 0 || vi >= headers.length)
      throw Error('Specify valid group/value column names or 1-based indices.');

    const groups = new Map();
    for (let i = 1; i < lines.length; i++) {
      const r = splitRow(lines[i]);
      const key = r[gi] || '(empty)';
      const num = Number(r[vi]);
      if (!groups.has(key)) groups.set(key, {count: 0, numeric: 0, sum: 0, min: Infinity, max: -Infinity});
      const g = groups.get(key);
      g.count++;
      if (r[vi] !== '' && Number.isFinite(num)) {
        g.numeric++; g.sum += num; g.min = Math.min(g.min, num); g.max = Math.max(g.max, num);
      }
    }
    const mode = o.mode || 'Summary table';
    const outLines = [`Grouped by "${headers[gi]}" · Aggregating "${headers[vi]}" (${groups.size} groups)`, ''];
    for (const [k, g] of [...groups.entries()].sort((a, b) => b[1].sum - a[1].sum || a[0].localeCompare(b[0]))) {
      const avg = g.numeric ? (g.sum / g.numeric).toFixed(2) : 'N/A';
      if (mode === 'JSON summary') continue;
      outLines.push(`${k}: count=${g.count}, sum=${g.sum}, avg=${avg}, min=${g.numeric ? g.min : 'N/A'}, max=${g.numeric ? g.max : 'N/A'}`);
    }
    if (mode === 'JSON summary') return JSON.stringify(Object.fromEntries(groups), null, 2);
    return outLines.join('\n');
  }

  function metaRobotsTool(input, o = {}) {
    if (o.mode === 'Build meta & header') {
      const tokens = [];
      if (o.indexing === 'noindex') tokens.push('noindex'); else tokens.push('index');
      if (o.links === 'nofollow') tokens.push('nofollow'); else tokens.push('follow');
      if (o.preview && o.preview !== 'default') tokens.push(`max-image-preview:${o.preview}`);
      const content = tokens.join(', ');
      return [`<meta name="robots" content="${content}" />`, `X-Robots-Tag: ${content}`].join('\n');
    }
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter a meta robots content string or X-Robots-Tag value.');
    const m = raw.match(/content=["']([^"']+)["']/i);
    const body = (m ? m[1] : raw.replace(/^x-robots-tag:\s*/i, '')).toLowerCase();
    const parts = body.split(/[\s,]+/).filter(Boolean);
    const notes = [];
    if (parts.includes('noindex') && parts.includes('index')) notes.push('WARN: Conflicting index and noindex directives.');
    if (parts.includes('none')) notes.push('Note: "none" equals "noindex, nofollow".');
    return [`Directives (${parts.length}): ${parts.join(', ')}`, `Allow indexing: ${!parts.includes('noindex') && !parts.includes('none') ? 'Yes' : 'No'}`, `Follow links: ${!parts.includes('nofollow') && !parts.includes('none') ? 'Yes' : 'No'}`, ...(notes.length ? ['', ...notes] : [])].join('\n');
  }

  function auditDnsZone(input) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste Bind DNS zone lines ($ORIGIN, $TTL, A, AAAA, CNAME, MX, TXT, CAA).');
    const records = [], warnings = [], owners = new Map();
    let origin = '@', ttl = 'default';
    for (const rawLine of raw.split(/\r\n?|\n/)) {
      const line = rawLine.replace(/;.*$/, '').trim();
      if (!line) continue;
      if (line.startsWith('$ORIGIN')) { origin = line.split(/\s+/)[1] || origin; continue; }
      if (line.startsWith('$TTL')) { ttl = line.split(/\s+/)[1] || ttl; continue; }
      const toks = line.split(/\s+/);
      let idx = 1;
      if (toks[idx] && /^\d+[smhdw]?$/i.test(toks[idx])) idx++;
      if (toks[idx] && ['IN', 'CH', 'HS'].includes(toks[idx].toUpperCase())) idx++;
      const owner = toks[0], type = (toks[idx] || '').toUpperCase(), rdata = toks.slice(idx + 1).join(' ');
      if (!type || !rdata) continue;
      records.push({owner, type, rdata});
      if (!owners.has(owner)) owners.set(owner, new Set());
      owners.get(owner).add(type);
    }
    for (const [owner, types] of owners.entries()) {
      if (types.has('CNAME') && types.size > 1)
        warnings.push(`ERROR: ${owner} has CNAME alongside ${[...types].filter(t => t !== 'CNAME').join(', ')} (violates RFC 1034/1912).`);
    }
    const counts = {};
    for (const r of records) counts[r.type] = (counts[r.type] || 0) + 1;
    return [
      `Origin: ${origin} · Default TTL: ${ttl} · Parsed records: ${records.length}`,
      'Type counts: ' + JSON.stringify(counts),
      '',
      ...(warnings.length ? warnings : ['No CNAME/owner conflict issues detected.'])
    ].join('\n');
  }

  function polynomialTool(input, o = {}) {
    const coeffs = String(input ?? '').split(/[\s,;]+/).filter(Boolean).map(Number);
    if (!coeffs.length || coeffs.some(n => !Number.isFinite(n)))
      throw Error('Enter polynomial coefficients highest power first (e.g. "1, -5, 6" for x² - 5x + 6).');
    if (coeffs.length > 15) throw Error('Maximum polynomial degree is 14.');
    const x = Number.isFinite(o.xVal) ? o.xVal : 2;
    const n = coeffs.length - 1;
    const fmtPoly = cList => {
      const terms = [];
      const deg = cList.length - 1;
      cList.forEach((c, idx) => {
        if (c === 0) return;
        const p = deg - idx;
        const mag = Number(Math.abs(c).toFixed(6));
        const sign = c < 0 ? ' - ' : (terms.length ? ' + ' : '');
        const varPart = p === 0 ? '' : p === 1 ? 'x' : 'x^' + p;
        terms.push(`${terms.length === 0 && c < 0 ? '-' : sign}${mag === 1 && p > 0 ? '' : mag}${varPart}`);
      });
      return terms.join('') || '0';
    };
    let val = 0;
    for (const c of coeffs) val = val * x + c;
    const deriv = coeffs.slice(0, -1).map((c, idx) => c * (n - idx));
    let dVal = 0;
    for (const c of deriv) dVal = dVal * x + c;
    const integ = coeffs.map((c, idx) => c / (n - idx + 1));
    integ.push(0);
    return [
      `P(x) = ${fmtPoly(coeffs)} (degree ${n})`,
      `Derivative P'(x) = ${fmtPoly(deriv.length ? deriv : [0])}`,
      `Antiderivative ∫P(x)dx = ${fmtPoly(integ)} + C`,
      `At x = ${x}:  P(${x}) = ${Number(val.toFixed(8))},  P'(${x}) = ${Number(dVal.toFixed(8))}`
    ].join('\n');
  }

  function setOps(input, o = {}) {
    const parseSet = raw => [...new Set(String(raw ?? '').split(/\r\n?|\n|,/).map(s => s.trim()).filter(Boolean))];
    const aList = parseSet(input), bList = parseSet(o.other ?? '');
    if (!aList.length && !bList.length) throw Error('Enter items in Sets A and B.');
    const setA = new Set(aList), setB = new Set(bList);
    const union = [...new Set([...aList, ...bList])];
    const inter = aList.filter(x => setB.has(x));
    const diffAB = aList.filter(x => !setB.has(x));
    const diffBA = bList.filter(x => !setA.has(x));
    const sym = [...diffAB, ...diffBA];
    const mode = o.mode || 'All summaries & sets';
    if (mode === 'Intersection (A ∩ B)') return inter.join('\n');
    if (mode === 'Union (A ∪ B)') return union.join('\n');
    if (mode === 'Difference (A \\ B)') return diffAB.join('\n');
    if (mode === 'Symmetric diff (A Δ B)') return sym.join('\n');
    const jacc = union.length ? ((inter.length / union.length) * 100).toFixed(2) : '100.00';
    return [
      `|A| = ${aList.length} · |B| = ${bList.length} · Jaccard similarity: ${jacc}%`,
      `A ⊆ B: ${diffAB.length === 0 ? 'Yes' : 'No'} · B ⊆ A: ${diffBA.length === 0 ? 'Yes' : 'No'}`,
      '',
      `Intersection (${inter.length}): ${inter.join(', ') || '(none)'}`,
      `Only in A (${diffAB.length}): ${diffAB.join(', ') || '(none)'}`,
      `Only in B (${diffBA.length}): ${diffBA.join(', ') || '(none)'}`,
      `Union (${union.length}): ${union.join(', ')}`
    ].join('\n');
  }

  function checkDigitCalc(input, o = {}) {
    const s = String(input ?? '').replace(/[\s-]+/g, '').toUpperCase();
    if (!s) throw Error('Enter digits (Luhn / EAN-13 / ISBN) or an IBAN string.');
    const mode = o.mode || 'Luhn Mod-10';
    if (mode === 'Luhn Mod-10') {
      if (!/^\d+$/.test(s)) throw Error('Luhn input must contain digits 0–9 only.');
      const sumWith = (digits, doubleSecondFromRight) => {
        let sum = 0;
        for (let i = digits.length - 1, parity = 0; i >= 0; i--, parity++) {
          let d = Number(digits[i]);
          if ((parity % 2 === 1) === !doubleSecondFromRight) { d *= 2; if (d > 9) d -= 9; }
          sum += d;
        }
        return sum;
      };
      const valid = sumWith(s, false) % 10 === 0;
      const checkDigit = (10 - (sumWith(s, true) % 10)) % 10;
      return [`Input: ${s} (${s.length} digits)`, `Luhn validity (as complete code): ${valid ? 'Valid' : 'Invalid'}`, `Appended Luhn check digit: ${s}${checkDigit} (digit = ${checkDigit})`].join('\n');
    }
    if (mode === 'EAN-13 / ISBN-13') {
      if (!/^\d{12,13}$/.test(s)) throw Error('Enter 12 digits (compute check) or 13 digits (validate).');
      const d12 = s.slice(0, 12);
      const sum = Array.from(d12, (c, i) => Number(c) * (i % 2 === 0 ? 1 : 3)).reduce((a, b) => a + b, 0);
      const chk = (10 - (sum % 10)) % 10;
      return [`12-digit payload: ${d12}`, `Expected check digit: ${chk}`, `Complete EAN-13 / ISBN-13: ${d12}${chk}`, ...(s.length === 13 ? [`Verification: ${Number(s[12]) === chk ? 'Valid' : 'Invalid'}`] : [])].join('\n');
    }
    if (mode === 'ISBN-10') {
      if (!/^\d{9}[\dX]?$/.test(s)) throw Error('Enter 9 digits or 10-char ISBN-10.');
      const d9 = s.slice(0, 9);
      const sum = Array.from(d9, (c, i) => Number(c) * (10 - i)).reduce((a, b) => a + b, 0);
      const r = (11 - (sum % 11)) % 11;
      const chk = r === 10 ? 'X' : String(r);
      return [`9-digit payload: ${d9}`, `Check char: ${chk}`, `Complete ISBN-10: ${d9}${chk}`, ...(s.length === 10 ? [`Verification: ${s[9] === chk ? 'Valid' : 'Invalid'}`] : [])].join('\n');
    }
    // IBAN Mod-97
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/.test(s)) throw Error('Enter valid IBAN structure (country + 2 check digits + BBAN).');
    const rearranged = s.slice(4) + s.slice(0, 4);
    const expanded = Array.from(rearranged, c => /[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c).join('');
    let rem = 0;
    for (const ch of expanded) rem = (rem * 10 + Number(ch)) % 97;
    return [`IBAN (${s.slice(0, 2)}): ${s}`, `Mod-97 remainder: ${rem}`, `Verification: ${rem === 1 ? 'Valid check digits' : 'Invalid IBAN checksum'}`].join('\n');
  }

  function workdaysCalc(input, o = {}) {
    const parseIso = s => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || '').trim())) return null;
      const [y, m, d] = String(s).trim().split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt : null;
    };
    const start = parseIso(o.startDate || '2026-12-16');
    if (!start) throw Error('Start date must be valid YYYY-MM-DD.');
    const holidays = new Set(String(input ?? '').split(/\r\n?|\n|,/).map(x => x.trim()).filter(Boolean));
    for (const h of holidays) if (!parseIso(h)) throw Error('Invalid holiday ISO date: ' + h);
    const isBiz = dt => {
      const dow = dt.getUTCDay();
      return dow !== 0 && dow !== 6 && !holidays.has(dt.toISOString().slice(0, 10));
    };

    if (o.mode === 'Add business days to start') {
      const add = Number.isInteger(o.daysToAdd) ? o.daysToAdd : 10;
      if (add < -2000 || add > 2000) throw Error('Days to add must be between -2,000 and 2,000.');
      let cur = new Date(start.getTime()), left = Math.abs(add), dir = add >= 0 ? 1 : -1;
      while (left > 0) {
        cur.setUTCDate(cur.getUTCDate() + dir);
        if (isBiz(cur)) left--;
      }
      return `Start: ${o.startDate || '2026-12-16'}\nAdded: ${add} business days (excluding ${holidays.size} holiday(s))\nTarget business date: ${cur.toISOString().slice(0, 10)}`;
    }
    const end = parseIso(o.endDate || '2026-12-31');
    if (!end || end < start) throw Error('End date must be valid YYYY-MM-DD >= start date.');
    let biz = 0, cal = 0, holSkipped = 0;
    for (let cur = new Date(start.getTime()); cur <= end; cur.setUTCDate(cur.getUTCDate() + 1)) {
      cal++;
      const iso = cur.toISOString().slice(0, 10);
      const dow = cur.getUTCDay();
      if (dow !== 0 && dow !== 6) {
        if (holidays.has(iso)) holSkipped++;
        else biz++;
      }
    }
    return [`Range (inclusive): ${start.toISOString().slice(0, 10)} to ${end.toISOString().slice(0, 10)}`, `Calendar days: ${cal} · Business days: ${biz} · Weekday holidays skipped: ${holSkipped}`].join('\n');
  }

  function stringSimilarity(input, o = {}) {
    const a = String(input ?? ''), b = String(o.other ?? '');
    if (!a && !b) throw Error('Enter strings in both inputs to compare similarity.');
    if (a.length > 2000 || b.length > 2000) throw Error('Strings must be <= 2,000 characters each.');
    const m = a.length, n = b.length;
    let prev = Array.from({length: n + 1}, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
      }
      prev = cur;
    }
    const lev = prev[n];
    const maxL = Math.max(m, n) || 1;
    const levSim = ((1 - lev / maxL) * 100).toFixed(2);
    const bigrams = s => {
      const map = new Map();
      for (let i = 0; i < s.length - 1; i++) { const bg = s.slice(i, i + 2); map.set(bg, (map.get(bg) || 0) + 1); }
      return map;
    };
    const bA = bigrams(a), bB = bigrams(b);
    let overlap = 0;
    for (const [k, c] of bA.entries()) overlap += Math.min(c, bB.get(k) || 0);
    const dice = a.length > 1 && b.length > 1 ? ((2 * overlap) / (a.length - 1 + b.length - 1) * 100).toFixed(2) : (a === b ? '100.00' : '0.00');
    const lines = [
      `Lengths: |A|=${m}, |B|=${n}`,
      `Levenshtein edit distance: ${lev} (${levSim}% similarity)`,
      `Sørensen–Dice bigram similarity: ${dice}%`
    ];
    if (m === n) {
      let ham = 0;
      for (let i = 0; i < m; i++) if (a[i] !== b[i]) ham++;
      lines.push(`Hamming distance: ${ham}`);
    }
    return lines.join('\n');
  }

  function listJoinTool(input, o = {}) {
    let items = String(input ?? '').split(/\r\n?|\n/).map(s => s.trim()).filter(Boolean);
    if (!items.length) throw Error('Enter one or more items (one per line).');
    if (o.dedup === 'Unique only') items = [...new Set(items)];
    const mode = o.mode || "SQL IN ('a', 'b')";
    if (mode === "SQL IN ('a', 'b')") return '(' + items.map(s => "'" + s.replace(/'/g, "''") + "'").join(', ') + ')';
    if (mode === 'JSON string array') return JSON.stringify(items, null, 2);
    if (mode === 'Quoted CSV line') return items.map(s => '"' + s.replace(/"/g, '""') + '"').join(', ');
    if (mode === 'Markdown checklist') return items.map(s => `- [ ] ${s}`).join('\n');
    return items.map(s => (o.prefix || '') + s + (o.suffix || '')).join(o.sep || ', ');
  }

  const handlers = {
    'dev.schemamock': jsonSchemaMock,
    'dev.regex_explain': explainRegex,
    'dev.redirects': convertRedirects,
    'data.pivot': pivotCsv,
    'web.meta_robots': metaRobotsTool,
    'web.zone': auditDnsZone,
    'math.polynomial': polynomialTool,
    'math.sets': setOps,
    'eng.checkdigit': checkDigitCalc,
    'time.workdays': workdaysCalc,
    'text.similarity': stringSimilarity,
    'data.listjoin': listJoinTool
  };
  return {handlers, sampleFromSchema};
})();
if (typeof module !== 'undefined') module.exports = batch11b;
