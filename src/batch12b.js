'use strict';

const batch12b = (() => {
  function auditPackageJson(input) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste a package.json document.');
    let pkg;
    try { pkg = JSON.parse(raw); } catch { throw Error('package.json must be valid JSON.'); }
    const deps = Object.entries(pkg.dependencies || {});
    const devDeps = Object.entries(pkg.devDependencies || {});
    const peerDeps = Object.entries(pkg.peerDependencies || {});
    const warnings = [];
    if (!pkg.name) warnings.push('WARN: Missing "name" field.');
    if (!pkg.version) warnings.push('WARN: Missing "version" field.');
    if (!pkg.license) warnings.push('WARN: Missing SPDX "license" declaration.');
    if (!pkg.engines?.node) warnings.push('INFO: Consider pinning "engines.node" for reproducible builds.');
    for (const [n, spec] of [...deps, ...devDeps]) {
      const s = String(spec);
      if (s === '*' || s === 'latest' || s.startsWith('http://') || s.startsWith('git+'))
        warnings.push(`WARN: Unpinned or remote dependency spec "${n}": "${s}".`);
    }
    return [
      `Package: ${pkg.name || '(unnamed)'}@${pkg.version || '?'} · Module: ${pkg.type || 'commonjs'} · License: ${pkg.license || 'UNLICENSED'}`,
      `Scripts: ${Object.keys(pkg.scripts || {}).length} · Runtime deps: ${deps.length} · Dev deps: ${devDeps.length} · Peer deps: ${peerDeps.length}`,
      ...(warnings.length ? ['', ...warnings] : ['', 'package.json checks passed cleanly.'])
    ].join('\n');
  }

  function stripJsonComments(src) {
    return src.replace(/"(?:\\.|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g, m => m.startsWith('"') ? m : '')
      .replace(/,\s*([}\]])/g, '$1');
  }

  function tsconfigTool(input, o = {}) {
    const mode = o.mode || 'Audit pasted tsconfig';
    if (mode !== 'Audit pasted tsconfig') {
      const targetMap = {
        'Strict Node 22 ESM': {compilerOptions: {target: 'ES2023', module: 'NodeNext', moduleResolution: 'NodeNext', strict: true, noUncheckedIndexedAccess: true, isolatedModules: true, skipLibCheck: true}},
        'Strict Browser / Bundler': {compilerOptions: {target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', lib: ['ES2022', 'DOM', 'DOM.Iterable'], strict: true, noUncheckedIndexedAccess: true, isolatedModules: true, noEmit: true}}
      };
      return JSON.stringify(targetMap[mode] || targetMap['Strict Node 22 ESM'], null, 2);
    }
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste tsconfig.json (comments allowed).');
    let ts;
    try { ts = JSON.parse(stripJsonComments(raw)); } catch { throw Error('Could not parse tsconfig JSON/JSONC.'); }
    const co = ts.compilerOptions || {};
    const notes = [];
    if (!co.strict) notes.push('WARN: Enable "strict": true for full type safety.');
    if (!co.noUncheckedIndexedAccess) notes.push('INFO: Consider "noUncheckedIndexedAccess": true to catch undefined array/map lookups.');
    if (!co.isolatedModules) notes.push('INFO: Enable "isolatedModules": true for fast single-file transpilers.');
    return [
      `Target: ${co.target || 'default'} · Module: ${co.module || 'default'} · Strict: ${Boolean(co.strict)}`,
      `SkipLibCheck: ${Boolean(co.skipLibCheck)} · Composite: ${Boolean(co.composite)}`,
      ...(notes.length ? ['', ...notes] : ['', 'tsconfig.json uses strict recommended defaults.'])
    ].join('\n');
  }

  function transposeTable(input, o = {}) {
    const lines = String(input ?? '').trim().split(/\r\n?|\n/).filter(Boolean);
    if (!lines.length) throw Error('Enter CSV or TSV rows to transpose.');
    const delim = o.mode === 'Tab-delimited (TSV)' ? '\t' : ',';
    const parseLine = line => {
      const cells = []; let cur = '', q = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
        else if (c === '"') q = true;
        else if (c === delim) { cells.push(cur); cur = ''; }
        else cur += c;
      }
      cells.push(cur);
      return cells;
    };
    const grid = lines.map(parseLine);
    const cols = Math.max(...grid.map(r => r.length));
    const esc = v => (v.includes(delim) || v.includes('"') || v.includes('\n')) ? '"' + v.replace(/"/g, '""') + '"' : v;
    const out = [];
    for (let c = 0; c < cols; c++) out.push(grid.map(r => esc(r[c] ?? '')).join(delim));
    return out.join('\n');
  }

  function dedupSortJson(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter a JSON array of objects.');
    let arr;
    try { arr = JSON.parse(raw); } catch { throw Error('Input must be valid JSON.'); }
    if (!Array.isArray(arr)) throw Error('Expected a JSON array.');
    const key = String(o.keyField || 'id').trim();
    const map = new Map();
    for (const item of arr) {
      const kVal = item && typeof item === 'object' ? JSON.stringify(item[key]) : JSON.stringify(item);
      if (o.mode === 'Keep last duplicate' || !map.has(kVal)) map.set(kVal, item);
    }
    const out = [...map.values()];
    if (o.sortOrder && o.sortOrder !== 'Preserve order') {
      const dir = o.sortOrder === 'Descending' ? -1 : 1;
      out.sort((a, b) => String(a?.[key] ?? a).localeCompare(String(b?.[key] ?? b), undefined, {numeric: true}) * dir);
    }
    return JSON.stringify(out, null, 2);
  }

  function securityTxtTool(input, o = {}) {
    if (o.mode === 'Generate security.txt') {
      const contact = String(o.contact || 'mailto:security@example.com').trim();
      const exp = String(o.expires || '2027-12-31T23:59:59.000Z').trim();
      return [
        `Contact: ${contact}`,
        `Expires: ${exp}`,
        'Preferred-Languages: en',
        ...(o.canonical ? [`Canonical: ${o.canonical}`] : []),
        ...(o.policy ? [`Policy: ${o.policy}`] : [])
      ].join('\n');
    }
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste /.well-known/security.txt content.');
    const fields = [];
    for (const l of raw.split(/\r\n?|\n/)) {
      const t = l.trim();
      if (!t || t.startsWith('#')) continue;
      const idx = t.indexOf(':');
      if (idx > 0) fields.push([t.slice(0, idx).trim().toLowerCase(), t.slice(idx + 1).trim()]);
    }
    const contacts = fields.filter(([k]) => k === 'contact');
    const exp = fields.find(([k]) => k === 'expires');
    const warnings = [];
    if (!contacts.length) warnings.push('ERROR: RFC 9116 requires at least one Contact field.');
    if (!exp) warnings.push('ERROR: RFC 9116 requires an Expires ISO 8601 timestamp field.');
    else if (Number.isNaN(Date.parse(exp[1]))) warnings.push('ERROR: Expires timestamp is not valid ISO 8601.');
    return [`Contacts: ${contacts.length} · Expires: ${exp ? exp[1] : '(missing)'}`, ...(warnings.length ? ['', ...warnings] : ['', 'RFC 9116 required fields present.'])].join('\n');
  }

  function preloadHintsTool(input, o = {}) {
    const urls = String(input ?? '').split(/\r\n?|\n/).map(s => s.trim()).filter(Boolean);
    if (!urls.length) throw Error('Enter one asset URL per line (e.g. /assets/app.js or https://cdn.example).');
    const rel = o.mode || 'preload';
    const asType = o.asType || 'auto';
    const inferAs = u => {
      if (asType !== 'auto') return asType;
      if (/\.css(\?|$)/i.test(u)) return 'style';
      if (/\.(?:woff2?|ttf|otf)(\?|$)/i.test(u)) return 'font';
      if (/\.(?:js|mjs)(\?|$)/i.test(u)) return 'script';
      if (/\.(?:png|jpe?g|webp|avif|svg)(\?|$)/i.test(u)) return 'image';
      return 'fetch';
    };
    const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const html = urls.map(u => {
      if (rel === 'preconnect' || rel === 'dns-prefetch') return `<link rel="${rel}" href="${esc(u)}" crossorigin />`;
      const as = inferAs(u);
      const extra = as === 'font' ? ' crossorigin' : '';
      return `<link rel="${rel}" href="${esc(u)}" as="${as}"${extra} />`;
    });
    const httpLink = urls.map(u => `<${u}>; rel=${rel}${rel === 'preload' ? '; as=' + inferAs(u) : ''}`).join(', ');
    return html.join('\n') + '\n\nHTTP Early-Hints Header:\nLink: ' + httpLink;
  }

  function npvIrrCalc(input, o = {}) {
    const flows = String(input ?? '').split(/[\s,;]+/).filter(Boolean).map(Number);
    if (flows.length < 2 || flows.some(n => !Number.isFinite(n)))
      throw Error('Enter initial and subsequent cash flows (e.g. -1000, 400, 450, 500).');
    const rate = Number(o.rate ?? 8) / 100;
    if (!Number.isFinite(rate) || rate <= -1) throw Error('Discount rate must be > -100%.');
    const npvAt = r => flows.reduce((sum, cf, t) => sum + cf / Math.pow(1 + r, t), 0);
    const npv = npvAt(rate);
    const undiscounted = flows.reduce((a, b) => a + b, 0);
    let irrStr = 'Undefined (no sign change or root outside -99%..+500%)';
    let lo = -0.99, hi = 5.0, fLo = npvAt(lo), fHi = npvAt(hi);
    if (fLo * fHi <= 0) {
      for (let i = 0; i < 60; i++) {
        const mid = (lo + hi) / 2, fMid = npvAt(mid);
        if (fLo * fMid <= 0) { hi = mid; fHi = fMid; } else { lo = mid; fLo = fMid; }
      }
      irrStr = (((lo + hi) / 2) * 100).toFixed(4) + '%';
    }
    return [
      `Periods: ${flows.length - 1} · Discount rate: ${(rate * 100).toFixed(2)}%`,
      `Net Present Value (NPV): ${npv.toFixed(2)}`,
      `Internal Rate of Return (IRR): ${irrStr}`,
      `Total net cash flow (undiscounted): ${undiscounted.toFixed(2)}`
    ].join('\n');
  }

  function erf(x) {
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) * Math.exp(-ax * ax);
    return sign * y;
  }

  function comb(n, k) {
    if (k < 0 || k > n) return 0;
    let res = 1;
    for (let i = 1; i <= Math.min(k, n - k); i++) res = (res * (n - i + 1)) / i;
    return res;
  }

  function probabilityDist(_input, o = {}) {
    const mode = o.mode || 'Normal Z-score & CDF';
    const x = Number(o.valA ?? 1.96), p2 = Number(o.valB ?? 10), p3 = Number(o.valC ?? 0.5);
    if (mode === 'Normal Z-score & CDF') {
      if (!Number.isFinite(x)) throw Error('Enter a finite Z-score.');
      const cdf = 0.5 * (1 + erf(x / Math.SQRT2));
      const pdf = Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
      return [`Z = ${x}`, `Cumulative P(Z <= ${x}) = ${cdf.toFixed(6)}`, `Upper tail P(Z > ${x}) = ${(1 - cdf).toFixed(6)}`, `Two-tailed P(|Z| >= |${x}|) = ${(2 * (1 - Math.max(cdf, 1 - cdf))).toFixed(6)}`, `PDF φ(${x}) = ${pdf.toFixed(6)}`].join('\n');
    }
    if (mode === 'Binomial (k, n, p)') {
      const k = Math.round(x), n = Math.round(p2), p = p3;
      if (n < 1 || n > 1000 || k < 0 || k > n || p < 0 || p > 1) throw Error('Require 0 <= k <= n <= 1000 and 0 <= p <= 1.');
      const pmf = comb(n, k) * Math.pow(p, k) * Math.pow(1 - p, n - k);
      let cdf = 0;
      for (let i = 0; i <= k; i++) cdf += comb(n, i) * Math.pow(p, i) * Math.pow(1 - p, n - i);
      return [`Binomial(n=${n}, p=${p}, k=${k})`, `Exact P(X = ${k}) = ${pmf.toFixed(6)}`, `Cumulative P(X <= ${k}) = ${cdf.toFixed(6)}`, `Mean = ${(n * p).toFixed(4)} · SD = ${Math.sqrt(n * p * (1 - p)).toFixed(4)}`].join('\n');
    }
    // Poisson (k, lambda)
    const k = Math.round(x), lam = p2;
    if (k < 0 || k > 170 || lam <= 0) throw Error('Require 0 <= k <= 170 and lambda > 0.');
    const pmf = (k, l) => { let f = 1; for (let i = 2; i <= k; i++) f *= i; return Math.exp(-l) * Math.pow(l, k) / f; };
    const exact = pmf(k, lam);
    let cdf = 0; for (let i = 0; i <= k; i++) cdf += pmf(i, lam);
    return [`Poisson(λ=${lam}, k=${k})`, `Exact P(X = ${k}) = ${exact.toFixed(6)}`, `Cumulative P(X <= ${k}) = ${cdf.toFixed(6)}`].join('\n');
  }

  const RES_COLORS = {black: 0, brown: 1, red: 2, orange: 3, yellow: 4, green: 5, blue: 6, violet: 7, grey: 8, white: 9};
  const RES_MULT = {black: 1, brown: 10, red: 100, orange: 1e3, yellow: 1e4, green: 1e5, blue: 1e6, violet: 1e7, gold: 0.1, silver: 0.01};
  const RES_TOL = {brown: '±1%', red: '±2%', green: '±0.5%', blue: '±0.25%', violet: '±0.1%', gold: '±5%', silver: '±10%'};

  function resistorTool(input, o = {}) {
    if (o.mode === 'Series & Parallel network') {
      const vals = String(input ?? '').split(/[\s,;]+/).filter(Boolean).map(Number);
      if (vals.length < 2 || vals.some(v => !Number.isFinite(v) || v <= 0)) throw Error('Enter >= 2 positive resistor values (Ω).');
      const ser = vals.reduce((a, b) => a + b, 0);
      const par = 1 / vals.reduce((a, b) => a + 1 / b, 0);
      return [`Resistors (Ω): ${vals.join(', ')}`, `Series total: ${ser.toPrecision(6)} Ω`, `Parallel equivalent: ${par.toPrecision(6)} Ω`].join('\n');
    }
    const bands = String(input ?? '').trim().toLowerCase().split(/[\s,;]+/).filter(Boolean);
    if (bands.length !== 4 || RES_COLORS[bands[0]] === undefined || RES_COLORS[bands[1]] === undefined || RES_MULT[bands[2]] === undefined)
      throw Error('Enter 4 band colors (e.g. "brown black red gold").');
    const base = RES_COLORS[bands[0]] * 10 + RES_COLORS[bands[1]];
    const ohms = base * RES_MULT[bands[2]];
    const tol = RES_TOL[bands[3]] || '±20% (custom)';
    const fmt = ohms >= 1e6 ? (ohms / 1e6) + ' MΩ' : ohms >= 1e3 ? (ohms / 1e3) + ' kΩ' : ohms + ' Ω';
    return [`Bands: ${bands.join(' - ')}`, `Resistance: ${fmt} (${ohms} Ω)`, `Tolerance: ${tol}`].join('\n');
  }

  function isoIntervalTool(input, o = {}) {
    if (o.mode === 'Build ISO 8601 duration') {
      const parts = [];
      if (o.days) parts.push(`${Math.round(o.days)}D`);
      const t = [];
      if (o.hours) t.push(`${Math.round(o.hours)}H`);
      if (o.minutes) t.push(`${Math.round(o.minutes)}M`);
      if (o.seconds) t.push(`${Math.round(o.seconds)}S`);
      return 'P' + (parts.join('') || (t.length ? '' : '0D')) + (t.length ? 'T' + t.join('') : '');
    }
    const raw = String(input ?? '').trim().toUpperCase();
    const m = raw.match(/^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/);
    if (!m || raw === 'P' || raw === 'PT') throw Error('Enter a valid ISO 8601 duration (e.g. P2DT4H30M).');
    const [y, mo, w, d, h, mi, s] = m.slice(1).map(v => Number(v || 0));
    const approxSec = (((y * 365 + mo * 30 + w * 7 + d) * 86400) + h * 3600 + mi * 60 + s);
    return [
      `ISO 8601: ${raw}`,
      `Components: ${y}y ${mo}mo ${w}w ${d}d ${h}h ${mi}m ${s}s`,
      `Approximate total seconds (365d/y, 30d/mo): ${approxSec.toLocaleString('en-US')} s (${(approxSec / 3600).toFixed(2)} hours)`
    ].join('\n');
  }

  function wrapDocComment(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter comment prose to wrap and format.');
    const width = Number.isInteger(o.width) && o.width >= 30 && o.width <= 160 ? o.width : 72;
    const mode = o.mode || 'JSDoc /** ... */';
    const prefix = mode === 'Python / Shell #' ? '# ' : mode === 'SQL --' ? '-- ' : mode === 'Line // ...' ? '// ' : ' * ';
    const innerW = Math.max(20, width - prefix.length);
    const wrapped = [];
    for (const para of raw.split(/\r\n?|\n/)) {
      const words = para.trim().split(/\s+/).filter(Boolean);
      if (!words.length) { wrapped.push(prefix.trimEnd()); continue; }
      let line = '';
      for (const w of words) {
        if (line && line.length + 1 + w.length > innerW) { wrapped.push(prefix + line); line = w; }
        else line = line ? line + ' ' + w : w;
      }
      if (line) wrapped.push(prefix + line);
    }
    if (mode === 'JSDoc /** ... */') return ['/**', ...wrapped, ' */'].join('\n');
    if (mode === 'CSS / C /* ... */') return ['/*', ...wrapped, ' */'].join('\n');
    if (mode === 'HTML <!-- ... -->') return ['<!--', ...wrapped.map(l => '  ' + l.slice(prefix.length)), '-->'].join('\n');
    return wrapped.join('\n');
  }

  function filterLines(input, o = {}) {
    const pat = String(o.query || '');
    if (!pat) throw Error('Enter a substring or pattern to filter lines.');
    const lines = String(input ?? '').split(/\r\n?|\n/);
    const invert = o.mode === 'Invert (exclude matches)' || o.mode === 'Invert regex';
    const useRegex = o.mode?.includes('regex');
    let rx = null;
    if (useRegex) {
      try { rx = new RegExp(pat, o.caseMode === 'Ignore case' ? 'i' : ''); }
      catch (e) { throw Error('Invalid filter regex: ' + e.message); }
    }
    const needle = o.caseMode === 'Ignore case' ? pat.toLowerCase() : pat;
    const out = [];
    lines.forEach((line, idx) => {
      const match = rx ? rx.test(line) : (o.caseMode === 'Ignore case' ? line.toLowerCase() : line).includes(needle);
      if (match !== invert) out.push(o.lineNums === 'Show line #' ? `${idx + 1}: ${line}` : line);
    });
    return `Matched ${out.length} of ${lines.length} line(s):\n\n` + out.join('\n');
  }

  const handlers = {
    'dev.packagejson': auditPackageJson,
    'dev.tsconfig': tsconfigTool,
    'data.transpose': transposeTable,
    'data.jsondedup': dedupSortJson,
    'web.securitytxt': securityTxtTool,
    'web.preload': preloadHintsTool,
    'math.npv': npvIrrCalc,
    'math.distribution': probabilityDist,
    'eng.resistor': resistorTool,
    'time.iso_interval': isoIntervalTool,
    'text.doccomment': wrapDocComment,
    'text.grep': filterLines
  };
  return {handlers, erf};
})();
if (typeof module !== 'undefined') module.exports = batch12b;
