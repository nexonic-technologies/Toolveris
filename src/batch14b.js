'use strict';

const batch14b = (() => {
  const csv = typeof module !== 'undefined' ? require('./tools.js') : extraTools;

  function generateNotices(s, o = {}) {
    const text = s.trim();
    if (!text) throw Error('Paste dependency JSON array or package-lock.json.');
    let data;
    try { data = JSON.parse(text); } catch { throw Error('Invalid JSON input.'); }
    const entries = [];
    if (Array.isArray(data)) {
      for (const item of data) {
        if (!item || !item.name) continue;
        entries.push({name: String(item.name), version: String(item.version || '*'), license: String(item.license || 'UNKNOWN'), url: item.repository?.url || item.homepage || ''});
      }
    } else if (data && typeof data === 'object' && data.packages && typeof data.packages === 'object') {
      for (const [pkgPath, meta] of Object.entries(data.packages)) {
        if (!pkgPath || !meta || typeof meta !== 'object') continue;
        const name = meta.name || pkgPath.replace(/^.*node_modules\//, '');
        entries.push({name, version: String(meta.version || '*'), license: String(meta.license || 'UNKNOWN'), url: ''});
      }
    } else if (data && typeof data === 'object' && (data.dependencies || data.devDependencies)) {
      for (const [n, v] of Object.entries({...data.dependencies, ...data.devDependencies})) {
        entries.push({name: n, version: String(v), license: 'UNSPECIFIED', url: ''});
      }
    } else {
      throw Error('Provide a JSON array of {name, version, license} or a package-lock.json object.');
    }
    if (!entries.length) throw Error('No third-party dependency entries found.');
    const copyleft = /\b(GPL|AGPL|LGPL|MPL|SSPL)\b/i;
    const unknown = /^(UNKNOWN|UNSPECIFIED|UNLICENSED|NONE)$/i;
    const summary = new Map();
    const alerts = [];
    for (const e of entries) {
      summary.set(e.license, (summary.get(e.license) || 0) + 1);
      if (copyleft.test(e.license)) alerts.push(`REVIEW (copyleft): ${e.name}@${e.version} (${e.license})`);
      else if (unknown.test(e.license)) alerts.push(`WARN (missing license): ${e.name}@${e.version}`);
    }
    const mode = o.mode || 'Markdown (THIRD_PARTY_NOTICES.md)';
    const lines = [
      mode === 'Plain text summary' ? 'THIRD-PARTY SOFTWARE NOTICES' : '# Third-Party Software Notices',
      '',
      `Packages audited: ${entries.length}`,
      'License distribution: ' + [...summary.entries()].map(([k, v]) => `${k} (${v})`).join(', '),
      ''
    ];
    if (alerts.length) {
      lines.push(mode === 'Plain text summary' ? 'Flags:' : '## License Review Flags', ...alerts.map(a => '- ' + a), '');
    }
    lines.push(mode === 'Plain text summary' ? 'Dependencies:' : '## Components');
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      lines.push(`- ${e.name} ${e.version} — ${e.license}${e.url ? ' (' + e.url + ')' : ''}`);
    }
    return lines.join('\n');
  }

  function listJsonPaths(s, o = {}) {
    const text = s.trim();
    if (!text) throw Error('Enter JSON to inspect leaf paths.');
    let data;
    try { data = JSON.parse(text); } catch { throw Error('Invalid JSON input.'); }
    const includeNulls = o.mode !== 'Non-null leaves only';
    const out = [];
    const walk = (val, path, depth = 0) => {
      if (depth > 128 || path.length > 1024) throw Error('Use JSON paths up to 128 levels and 1024 characters.');
      if (out.length >= 2000) return;
      if (val === null) { if (includeNulls) out.push(`${path} : null = null`); return; }
      if (Array.isArray(val)) {
        if (!val.length) { out.push(`${path} : array(0) = []`); return; }
        for (let i = 0; i < val.length; i++) walk(val[i], `${path}[${i}]`, depth + 1);
        return;
      }
      if (typeof val === 'object') {
        const keys = Object.keys(val);
        if (!keys.length) { out.push(`${path} : object(0) = {}`); return; }
        for (const k of keys) {
          const seg = /^[a-zA-Z_$][\w$]*$/.test(k) ? `.${k}` : `[${JSON.stringify(k)}]`;
          walk(val[k], `${path}${seg}`, depth + 1);
        }
        return;
      }
      const preview = JSON.stringify(val);
      out.push(`${path} : ${typeof val} = ${preview.length > 80 ? preview.slice(0, 77) + '...' : preview}`);
    };
    walk(data, '$');
    return [`Leaf entries: ${out.length}${out.length >= 2000 ? ' (truncated at 2000)' : ''}`, '', ...out].join('\n');
  }

  function profileCsv(s, o = {}) {
    const text = s.trim();
    if (!text) throw Error('Paste CSV or TSV data with a header row.');
    const sep = o.mode === 'Tab (TSV)' ? '\t' : o.mode === 'Semicolon (;)' ? ';' : ',';
    const {rows} = csv.parseCSV(text, sep);
    if (rows.length < 2) throw Error('Provide a header row and at least one data row.');
    const headers = rows[0], dataRows = rows.slice(1);
    if (headers.length > 512 || dataRows.some(row => row.length !== headers.length))
      throw Error('Use up to 512 columns and a consistent row width.');
    const reports = [];
    for (let c = 0; c < headers.length; c++) {
      const colName = headers[c] || `col_${c + 1}`;
      let nulls = 0;
      const vals = [], nums = [], uniq = new Set();
      let ints = 0, floats = 0, bools = 0, dates = 0;
      for (const r of dataRows) {
        const raw = (r[c] ?? '').trim();
        if (!raw || /^(null|na|n\/a|nan)$/i.test(raw)) { nulls++; continue; }
        vals.push(raw);
        uniq.add(raw);
        if (/^-?\d+$/.test(raw)) { ints++; nums.push(Number(raw)); }
        else if (/^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) { floats++; nums.push(Number(raw)); }
        else if (/^(true|false|yes|no)$/i.test(raw)) bools++;
        else if (/^\d{4}-\d{2}-\d{2}/.test(raw)) dates++;
      }
      const nonNull = vals.length;
      let kind = 'empty';
      if (nonNull) {
        if (ints === nonNull) kind = 'integer';
        else if (ints + floats === nonNull) kind = 'number';
        else if (bools === nonNull) kind = 'boolean';
        else if (dates === nonNull) kind = 'date';
        else kind = 'string';
      }
      let extra = '';
      if (nums.length === nonNull && nonNull > 0) {
        const sorted = [...nums].sort((a, b) => a - b);
        const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
        const mid = Math.floor(sorted.length / 2);
        const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
        extra = ` · min=${sorted[0]}, max=${sorted[sorted.length - 1]}, mean=${Number(mean.toFixed(4))}, median=${Number(median.toFixed(4))}`;
      }
      reports.push(`${c + 1}. ${colName} [${kind}] · non-null=${nonNull}, null=${nulls}, unique=${uniq.size}${extra}`);
    }
    return [`Rows: ${dataRows.length} · Columns: ${headers.length}`, '', ...reports].join('\n');
  }

  function filterNdjson(s, o = {}) {
    const field = (o.field || '').trim();
    const op = o.mode || 'Equals (=)';
    const target = o.val ?? '';
    const project = (o.fields || '').split(',').map(f => f.trim()).filter(Boolean);
    if (!field) throw Error('Enter a property path/name to evaluate (e.g. status or user.role).');
    const getPath = (obj, path) => path.split('.').reduce((acc, k) => (acc && typeof acc === 'object' && Object.hasOwn(acc,k) ? acc[k] : undefined), obj);
    const lines = s.split(/\r\n?|\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) throw Error('Paste NDJSON lines.');
    const kept = [];
    for (let i = 0; i < lines.length; i++) {
      let obj;
      try { obj = JSON.parse(lines[i]); } catch { throw Error(`Line ${i + 1} is not valid JSON.`); }
      const v = getPath(obj, field);
      const vs = v === undefined || v === null ? '' : String(v);
      let ok = false;
      if (op === 'Exists (non-null)') ok = v !== undefined && v !== null;
      else if (op === 'Equals (=)') ok = vs === target;
      else if (op === 'Not equals (!=)') ok = vs !== target;
      else if (op === 'Contains') ok = vs.includes(target);
      else if (op === 'Greater than (>)') ok = Number(v) > Number(target) && v !== '' && !Number.isNaN(Number(v)) && !Number.isNaN(Number(target));
      else if (op === 'Less than (<)') ok = Number(v) < Number(target) && v !== '' && !Number.isNaN(Number(v)) && !Number.isNaN(Number(target));
      if (!ok) continue;
      if (project.length && obj && typeof obj === 'object' && !Array.isArray(obj)) {
        const sub = Object.create(null);
        for (const p of project) sub[p] = getPath(obj, p);
        kept.push(JSON.stringify(sub));
      } else {
        kept.push(JSON.stringify(obj));
      }
    }
    return kept.join('\n');
  }

  function permissionsPolicyTool(s, o = {}) {
    const mode = o.mode || 'Build Permissions-Policy header';
    if (mode === 'Audit header') {
      const text = s.trim();
      if (!text) throw Error('Paste a Permissions-Policy header value to audit.');
      const parts = text.split(',').map(p => p.trim()).filter(Boolean);
      const findings = [];
      const seen = new Set();
      for (const part of parts) {
        const eq = part.indexOf('=');
        if (eq === -1) { findings.push(`WARN: Missing '=' in directive: ${part}`); continue; }
        const feat = part.slice(0, eq).trim().toLowerCase();
        const allow = part.slice(eq + 1).trim();
        seen.add(feat);
        if (allow === '*') findings.push(`HIGH: ${feat}=* grants access to any embedded cross-origin frame.`);
        else if (allow === '()') findings.push(`OK: ${feat}=() disabled everywhere.`);
        else findings.push(`INFO: ${feat}=${allow}`);
      }
      for (const req of ['camera', 'microphone', 'geolocation', 'browsing-topics']) {
        if (!seen.has(req)) findings.push(`SUGGEST: Consider explicitly setting ${req}=() if unused.`);
      }
      return findings.join('\n');
    }
    const fmt = v => v === 'Disabled ()' ? '()' : v === 'Self only (self)' ? '(self)' : '*';
    const dirs = [
      `camera=${fmt(o.camera || 'Disabled ()')}`,
      `microphone=${fmt(o.microphone || 'Disabled ()')}`,
      `geolocation=${fmt(o.geolocation || 'Disabled ()')}`,
      `payment=${fmt(o.payment || 'Self only (self)')}`,
      `usb=${fmt(o.usb || 'Disabled ()')}`,
      `browsing-topics=()`
    ];
    return `Permissions-Policy: ${dirs.join(', ')}`;
  }

  const MIME_DB = [
    ['json', 'application/json', true, 'utf-8', 'JSON data'],
    ['js', 'text/javascript', true, 'utf-8', 'JavaScript module / script'],
    ['mjs', 'text/javascript', true, 'utf-8', 'ES JavaScript module'],
    ['css', 'text/css', true, 'utf-8', 'Cascading Style Sheet'],
    ['html', 'text/html', true, 'utf-8', 'HTML document'],
    ['htm', 'text/html', true, 'utf-8', 'HTML document'],
    ['svg', 'image/svg+xml', true, 'utf-8', 'Scalable Vector Graphics'],
    ['xml', 'application/xml', true, 'utf-8', 'XML document'],
    ['txt', 'text/plain', true, 'utf-8', 'Plain text'],
    ['csv', 'text/csv', true, 'utf-8', 'Comma-separated values'],
    ['md', 'text/markdown', true, 'utf-8', 'Markdown document'],
    ['wasm', 'application/wasm', true, '', 'WebAssembly binary'],
    ['png', 'image/png', false, '', 'PNG raster image'],
    ['jpg', 'image/jpeg', false, '', 'JPEG raster image'],
    ['jpeg', 'image/jpeg', false, '', 'JPEG raster image'],
    ['webp', 'image/webp', false, '', 'WebP raster image'],
    ['avif', 'image/avif', false, '', 'AVIF raster image'],
    ['gif', 'image/gif', false, '', 'GIF image'],
    ['ico', 'image/x-icon', true, '', 'ICO favicon'],
    ['woff2', 'font/woff2', false, '', 'WOFF2 compressed webfont'],
    ['woff', 'font/woff', false, '', 'WOFF webfont'],
    ['ttf', 'font/ttf', true, '', 'TrueType font'],
    ['otf', 'font/otf', true, '', 'OpenType font'],
    ['mp3', 'audio/mpeg', false, '', 'MP3 audio'],
    ['wav', 'audio/wav', true, '', 'PCM WAV audio'],
    ['ogg', 'audio/ogg', false, '', 'Ogg Vorbis/Opus audio'],
    ['flac', 'audio/flac', false, '', 'FLAC lossless audio'],
    ['mp4', 'video/mp4', false, '', 'MPEG-4 video'],
    ['webm', 'video/webm', false, '', 'WebM video'],
    ['pdf', 'application/pdf', false, '', 'PDF document'],
    ['zip', 'application/zip', false, '', 'ZIP archive'],
    ['gz', 'application/gzip', false, '', 'Gzip compressed stream'],
    ['tar', 'application/x-tar', true, '', 'TAR archive'],
    ['yaml', 'application/yaml', true, 'utf-8', 'YAML document'],
    ['yml', 'application/yaml', true, 'utf-8', 'YAML document'],
    ['toml', 'application/toml', true, 'utf-8', 'TOML configuration'],
    ['ics', 'text/calendar', true, 'utf-8', 'iCalendar event feed'],
    ['webmanifest', 'application/manifest+json', true, 'utf-8', 'PWA Web App Manifest'],
    ['ndjson', 'application/x-ndjson', true, 'utf-8', 'Newline-delimited JSON']
  ];

  function lookupMime(s) {
    const q = s.trim().toLowerCase().replace(/^\./, '');
    if (!q) throw Error('Enter a file extension (e.g. woff2) or MIME type (e.g. application/wasm).');
    const hits = MIME_DB.filter(([ext, mime, , , desc]) =>
      ext === q || mime === q || ext.includes(q) || mime.includes(q) || desc.toLowerCase().includes(q)
    );
    if (!hits.length) throw Error('No matching MIME entry for: ' + q);
    return hits.map(([ext, mime, comp, cs, desc]) =>
      `.${ext} → ${mime}${cs ? '; charset=' + cs : ''} | compressible: ${comp ? 'yes (gzip/brotli)' : 'no (precompressed/binary)'} | ${desc}`
    ).join('\n');
  }

  function parseIPv4Cidr(token) {
    const m = token.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/);
    if (!m) throw Error('Invalid IPv4 CIDR: ' + token);
    const oct = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
    const prefix = Number(m[5]);
    if (oct.some(o => o > 255) || prefix > 32) throw Error('IPv4/prefix out of range: ' + token);
    const ip = (((oct[0] << 24) | (oct[1] << 16) | (oct[2] << 8) | oct[3]) >>> 0);
    const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
    const start = (ip & mask) >>> 0;
    const size = 2 ** (32 - prefix);
    return {start, end: start + size - 1, prefix, raw: token.trim()};
  }

  function ipIntToStr(n) {
    return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
  }

  function mergeIpv4Cidrs(s) {
    const tokens = s.split(/[\s,;]+/).filter(Boolean);
    if (!tokens.length) throw Error('Enter IPv4 CIDR blocks (one per line or comma-separated).');
    const parsed = tokens.map(parseIPv4Cidr).sort((a, b) => a.start - b.start || b.end - a.end);
    const overlaps = [];
    let covering = parsed[0];
    for (let i = 1; i < parsed.length; i++) {
      if (parsed[i].start <= covering.end) {
        overlaps.push(`${covering.raw} overlaps ${parsed[i].raw}`);
      }
      if (parsed[i].end > covering.end) covering = parsed[i];
    }
    const mergedRanges = [];
    for (const r of parsed) {
      const last = mergedRanges[mergedRanges.length - 1];
      if (!last || r.start > last.end + 1) mergedRanges.push({start: r.start, end: r.end});
      else if (r.end > last.end) last.end = r.end;
    }
    const minimalCidrs = [];
    for (const range of mergedRanges) {
      let cur = range.start;
      while (cur <= range.end) {
        const remaining = range.end - cur + 1;
        let maxBit = 32;
        if (cur !== 0) {
          let tz = 0, tmp = cur >>> 0;
          while ((tmp & 1) === 0 && tz < 32) { tz++; tmp >>>= 1; }
          maxBit = Math.min(maxBit, tz);
        }
        const sizeBit = Math.floor(Math.log2(remaining));
        const blockBits = Math.min(maxBit, sizeBit);
        const prefix = 32 - blockBits;
        minimalCidrs.push(`${ipIntToStr(cur)}/${prefix}`);
        cur += 2 ** blockBits;
      }
    }
    return [
      `Input CIDRs: ${parsed.length} → Aggregated minimal CIDRs: ${minimalCidrs.length}`,
      overlaps.length ? `Overlaps detected (${overlaps.length}): ${overlaps.join('; ')}` : 'Overlaps detected: none',
      '',
      ...minimalCidrs
    ].join('\n');
  }

  function calcHaversine(s, o = {}) {
    const lines = s.split(/\r\n?|\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) throw Error('Enter two lat, lon pairs (two lines or comma/semicolon-separated).');
    const parsePt = str => {
      const m = str.match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
      if (!m) throw Error('Invalid point (use lat, lon): ' + str);
      const lat = Number(m[1]), lon = Number(m[2]);
      if (lat < -90 || lat > 90 || lon < -180 || lon > 180) throw Error('Coordinate out of bounds: ' + str);
      return [lat, lon];
    };
    let p1, p2;
    if (lines.length >= 2) { p1 = parsePt(lines[0]); p2 = parsePt(lines[1]); }
    else if (o.other?.trim()) { p1 = parsePt(lines[0]); p2 = parsePt(o.other.trim()); }
    else throw Error('Provide Point A on line 1 and Point B on line 2.');
    const rad = d => d * Math.PI / 180;
    const deg = r => r * 180 / Math.PI;
    const [la1, lo1] = p1, [la2, lo2] = p2;
    const phi1 = rad(la1), phi2 = rad(la2), dPhi = rad(la2 - la1), dLam = rad(lo2 - lo1);
    const a = Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLam / 2) ** 2;
    const km = 6371.0088 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0,1 - a)));
    const y = Math.sin(dLam) * Math.cos(phi2);
    const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLam);
    const brg = (deg(Math.atan2(y, x)) + 360) % 360;
    const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
    const cardinal = dirs[Math.round(brg / 22.5) % 16];
    const Bx = Math.cos(phi2) * Math.cos(dLam), By = Math.cos(phi2) * Math.sin(dLam);
    const midLat = deg(Math.atan2(Math.sin(phi1) + Math.sin(phi2), Math.hypot(Math.cos(phi1) + Bx, By)));
    const midLon = lo1 + deg(Math.atan2(By, Math.cos(phi1) + Bx));
    return [
      `Great-circle distance: ${km.toFixed(4)} km`,
      `Miles: ${(km * 0.62137119).toFixed(4)} mi`,
      `Nautical miles: ${(km / 1.852).toFixed(4)} nmi`,
      `Initial bearing: ${brg.toFixed(2)}° (${cardinal})`,
      `Midpoint: ${midLat.toFixed(6)}, ${(((midLon + 540) % 360) - 180).toFixed(6)}`
    ].join('\n');
  }

  function calcSequence(_, o = {}) {
    const mode = o.mode || 'Arithmetic (a + (n-1)d)';
    const a1 = Number.isFinite(o.a1) ? o.a1 : 2;
    const step = Number.isFinite(o.step) ? o.step : 3;
    const n = Number.isFinite(o.n) ? Math.round(o.n) : 10;
    if (n < 1 || n > 100) throw Error('Term count n must be between 1 and 100.');
    const terms = [];
    if (mode.startsWith('Fibonacci')) {
      let x = Math.trunc(a1), y = Math.trunc(step);
      for (let i = 0; i < n; i++) { terms.push(x); [x, y] = [y, x + y]; }
      const sum = terms.reduce((p, q) => p + q, 0);
      return [`Fibonacci-like seed (${Math.trunc(a1)}, ${Math.trunc(step)}), n = ${n}`, `Term a_${n}: ${terms[n - 1]}`, `Partial sum S_${n}: ${sum}`, `Terms: ${terms.join(', ')}`].join('\n');
    }
    if (mode.startsWith('Geometric')) {
      for (let i = 0; i < n; i++) terms.push(Number((a1 * (step ** i)).toPrecision(12)));
      const an = terms[n - 1];
      const sn = step === 1 ? a1 * n : a1 * (1 - (step ** n)) / (1 - step);
      const sInf = Math.abs(step) < 1 ? (a1 / (1 - step)).toPrecision(10) : 'diverges (|r| >= 1)';
      return [`Geometric progression: a1 = ${a1}, r = ${step}, n = ${n}`, `Term a_${n}: ${an}`, `Sum S_${n}: ${Number(sn.toPrecision(12))}`, `Infinite sum S_∞: ${sInf}`, `Terms: ${terms.slice(0, 20).join(', ')}${n > 20 ? ', ...' : ''}`].join('\n');
    }
    for (let i = 0; i < n; i++) terms.push(Number((a1 + i * step).toPrecision(12)));
    const an = a1 + (n - 1) * step;
    const sn = (n / 2) * (a1 + an);
    return [`Arithmetic progression: a1 = ${a1}, d = ${step}, n = ${n}`, `Term a_${n}: ${an}`, `Sum S_${n}: ${Number(sn.toPrecision(12))}`, `Terms: ${terms.slice(0, 20).join(', ')}${n > 20 ? ', ...' : ''}`].join('\n');
  }

  function calcBattery(_, o = {}) {
    const mAh = Number.isFinite(o.mah) ? o.mah : 5000;
    const volts = Number.isFinite(o.volts) ? o.volts : 3.7;
    const loadMa = Number.isFinite(o.loadMa) ? o.loadMa : 450;
    const effPct = Number.isFinite(o.eff) ? o.eff : 85;
    if (mAh <= 0 || volts <= 0 || loadMa <= 0 || effPct <= 0 || effPct > 100) {
      throw Error('Capacity, voltage, load must be > 0 and efficiency must be 1–100%.');
    }
    const wh = (mAh * volts) / 1000;
    const usableHours = (mAh * (effPct / 100)) / loadMa;
    const minutes = Math.round(usableHours * 60);
    const hrs = Math.floor(minutes / 60), mins = minutes % 60;
    const loadW = (loadMa / 1000) * volts;
    const cRate = loadMa / mAh;
    return [
      `Energy capacity: ${wh.toFixed(2)} Wh (${(wh * 3.6).toFixed(2)} kJ)`,
      `Discharge load: ${loadMa} mA (${loadW.toFixed(2)} W · ${cRate.toFixed(2)}C)`,
      `Usable runtime (${effPct}% efficiency): ${usableHours.toFixed(2)} h (${hrs}h ${mins}m)`
    ].join('\n');
  }

  function splitExpenseBill(s, o = {}) {
    const tipPct = Number.isFinite(o.tipPct) ? o.tipPct : 0;
    const lines = s.split(/\r\n?|\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) throw Error('Enter at least two participants (e.g. "Alice: 60").');
    if (tipPct < 0 || tipPct > 100) throw Error('Tip / service charge must be between 0% and 100%.');
    const people = [];
    for (const line of lines) {
      const m = line.match(/^([^:]+):\s*(-?\d+(?:\.\d+)?)(?:\s*\|\s*(\d+(?:\.\d+)?))?$/);
      if (!m) throw Error('Use "Name: amount" (or "Name: amount | weight"): ' + line);
      const paid = Number(m[2]), weight = m[3] ? Number(m[3]) : 1;
      if (m[2].split('.')[1]?.length > 2) throw Error('Use at most two decimal places for amounts.');
      if (paid < 0 || weight <= 0) throw Error('Paid amount must be >= 0 and weight > 0.');
      people.push({name: m[1].trim(), paid, weight});
    }
    if (new Set(people.map(p => p.name)).size !== people.length)
      throw Error('Use distinct participant names.');
    const rawTotal = people.reduce((a,p) => a + Math.round(p.paid*100),0);
    const total = Math.round(rawTotal*(1+tipPct/100));
    if (!Number.isSafeInteger(total) || !Number.isFinite(people.reduce((a,p)=>a+p.weight,0)))
      throw Error('Amounts or weights are too large.');
    // Allocate residual cents by largest remainder so both sides reconcile.
    function allocate(weights) {
      const sum = weights.reduce((a,b)=>a+b,0);
      if (!sum) return weights.map(()=>0);
      const exact = weights.map(w => total*(w/sum));
      const cents = exact.map(Math.floor);
      const left = total - cents.reduce((a,b)=>a+b,0);
      const order = exact.map((x,i)=>({i,f:x-cents[i]})).sort((a,b)=>b.f-a.f);
      for (const {i} of order.slice(0,left)) cents[i]++;
      return cents;
    }
    const shares = allocate(people.map(p=>p.weight));
    const contributions = allocate(people.map(p=>Math.round(p.paid*100)));
    const creditors = [], debtors = [], balances = [];
    for (const [i,p] of people.entries()) {
      const net = contributions[i]-shares[i];
      balances.push(p.name+': paid '+(contributions[i]/100).toFixed(2)+', share '+(shares[i]/100).toFixed(2)+
        (net >= 0 ? ' → gets back +' : ' → owes ')+(Math.abs(net)/100).toFixed(2));
      if (net>0) creditors.push({name:p.name,amt:net});
      if (net<0) debtors.push({name:p.name,amt:-net});
    }
    const grandTotal = total/100;
    creditors.sort((a, b) => b.amt - a.amt);
    debtors.sort((a, b) => b.amt - a.amt);
    const transfers = [];
    let ci = 0, di = 0;
    while (ci < creditors.length && di < debtors.length) {
      const pay = Math.min(creditors[ci].amt, debtors[di].amt);
      transfers.push(`${debtors[di].name} pays ${creditors[ci].name}: ${(pay/100).toFixed(2)}`);
      creditors[ci].amt -= pay;
      debtors[di].amt -= pay;
      if (creditors[ci].amt === 0) ci++;
      if (debtors[di].amt === 0) di++;
    }
    return [
      `Total bill: ${grandTotal.toFixed(2)} (${people.length} people${tipPct ? `, incl. ${tipPct}% adjustment` : ''})`,
      '',
      'Balances:',
      ...balances.map(b => '  ' + b),
      '',
      'Settlement transfers:',
      ...(transfers.length ? transfers.map(t => '  ' + t) : ['  All settled!'])
    ].join('\n');
  }

  function frameTextBox(s, o = {}) {
    const mode = o.mode || 'Single line (┌─┐)';
    const align = o.align || 'Left';
    const pad = Number.isFinite(o.pad) ? Math.round(o.pad) : 1;
    if (pad < 0 || pad > 8) throw Error('Padding must be between 0 and 8 spaces.');
    const chars = {
      'Single line (┌─┐)': ['┌', '─', '┐', '│', '└', '┘'],
      'Double line (╔═╗)': ['╔', '═', '╗', '║', '╚', '╝'],
      'Rounded (╭─╮)': ['╭', '─', '╮', '│', '╰', '╯'],
      'Heavy (┏━┓)': ['┏', '━', '┓', '┃', '┗', '┛'],
      'ASCII (+-+)': ['+', '-', '+', '|', '+', '+']
    }[mode];
    if (!chars) throw Error('Select a valid box style.');
    const [tl, h, tr, v, bl, br] = chars;
    const rawLines = s.split(/\r\n?|\n/);
    const maxW = rawLines.reduce((max,l)=>Math.max(max,[...l].length),0);
    const inner = maxW + pad * 2;
    if ((inner+3)*(rawLines.length+2)>2097152) throw Error('Framed output exceeds 2 MiB.');
    const hLine = h.repeat(inner);
    const padLine = line => {
      const len = [...line].length;
      const diff = maxW - len;
      let left = pad, right = pad + diff;
      if (align === 'Right') { left = pad + diff; right = pad; }
      else if (align === 'Center') { left = pad + Math.floor(diff / 2); right = pad + Math.ceil(diff / 2); }
      return `${v}${' '.repeat(left)}${line}${' '.repeat(right)}${v}`;
    };
    return [`${tl}${hLine}${tr}`, ...rawLines.map(padLine), `${bl}${hLine}${br}`].join('\n');
  }

  return {
    handlers: {
      'dev.notices': generateNotices,
      'dev.jsonpaths': listJsonPaths,
      'data.csvprofile': profileCsv,
      'data.ndjsonfilter': filterNdjson,
      'web.permissions': permissionsPolicyTool,
      'web.mime': lookupMime,
      'net.cidr_merge': mergeIpv4Cidrs,
      'math.haversine': calcHaversine,
      'math.sequences': calcSequence,
      'eng.battery': calcBattery,
      'everyday.splitbill': splitExpenseBill,
      'text.box': frameTextBox
    }
  };
})();

if (typeof module !== 'undefined') module.exports = batch14b;
