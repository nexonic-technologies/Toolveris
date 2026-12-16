'use strict';

const batch9b = (() => {
  function auditOpenApi(input) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter an OpenAPI 3.x JSON document.');
    let doc;
    try { doc = JSON.parse(raw); } catch { throw Error('OpenAPI input must be valid JSON.'); }
    if (!doc || typeof doc !== 'object' || !String(doc.openapi || '').startsWith('3.'))
      throw Error('Document must include an "openapi": "3.x" field.');
    const methods = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
    const paths = doc.paths && typeof doc.paths === 'object' ? doc.paths : {};
    const ops = [], warnings = [];
    for (const [p, item] of Object.entries(paths)) {
      if (!item || typeof item !== 'object') continue;
      for (const m of methods) {
        if (!item[m]) continue;
        const op = item[m];
        ops.push(`${m.toUpperCase().padEnd(7)} ${p}${op.operationId ? '  (' + op.operationId + ')' : ''}`);
        if (!op.operationId) warnings.push(`WARN: Missing operationId on ${m.toUpperCase()} ${p}`);
        if (!op.responses || !Object.keys(op.responses).length)
          warnings.push(`WARN: Missing responses object on ${m.toUpperCase()} ${p}`);
      }
    }
    const sec = Object.keys(doc.components?.securitySchemes || {});
    return [
      `Spec: OpenAPI ${doc.openapi} · ${doc.info?.title || 'Untitled'} v${doc.info?.version || '?'}`,
      `Servers: ${Array.isArray(doc.servers) ? doc.servers.length : 0} · Paths: ${Object.keys(paths).length} · Operations: ${ops.length}`,
      `Security schemes: ${sec.length ? sec.join(', ') : '(none)'}`,
      '',
      'Endpoints:',
      ...(ops.length ? ops.slice(0, 200) : ['(none)']),
      ...(warnings.length ? ['', ...warnings.slice(0, 100)] : ['', 'No structural warnings found.'])
    ].join('\n');
  }

  function lintDockerfile(input) {
    const raw = String(input ?? '');
    if (!raw.trim()) throw Error('Paste Dockerfile instructions to analyze.');
    const lines = raw.split(/\r\n?|\n/);
    const stages = [], warnings = [];
    let hasUser = false, hasHealth = false, cmds = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith('#')) continue;
      cmds++;
      const mFrom = line.match(/^FROM\s+([^\s]+)(?:\s+AS\s+([^\s]+))?/i);
      if (mFrom) {
        stages.push({image: mFrom[1], alias: mFrom[2] || null, line: i + 1});
        if (mFrom[1].endsWith(':latest') || (!mFrom[1].includes(':') && !mFrom[1].includes('@') && mFrom[1] !== 'scratch'))
          warnings.push(`L${i + 1}: Pin ${mFrom[1]} to an explicit version or @sha256 digest instead of latest.`);
      }
      if (/^USER\s+/i.test(line)) hasUser = !/^USER\s+(root|0)\b/i.test(line);
      if (/^HEALTHCHECK\s+/i.test(line)) hasHealth = true;
      if (/^(ENV|ARG)\s+[A-Z0-9_]*(?:SECRET|PASSWORD|TOKEN|API_KEY|PRIVATE_KEY)\s*=/i.test(line))
        warnings.push(`L${i + 1}: Avoid hardcoding secrets in ENV/ARG layers (persists in image history).`);
      if (/^RUN\s+.*apt-get\s+install/i.test(line) && !/rm\s+-rf\s+\/var\/lib\/apt\/lists/i.test(line))
        warnings.push(`L${i + 1}: Clean /var/lib/apt/lists/* in the same RUN step to reduce image size.`);
      if (/^ADD\s+https?:\/\//i.test(line))
        warnings.push(`L${i + 1}: Prefer verified curl/checksum in RUN over ADD with remote URL.`);
    }
    if (!stages.length) throw Error('No FROM instruction found.');
    if (!hasUser) warnings.push('INFO: Final stage does not switch to a non-root USER.');
    if (!hasHealth) warnings.push('INFO: No HEALTHCHECK instruction defined.');
    return [
      `Stages: ${stages.length} · Non-empty instruction lines: ${cmds}`,
      ...stages.map((s, idx) => `Stage ${idx + 1} (L${s.line}): ${s.image}${s.alias ? ' AS ' + s.alias : ''}`),
      '',
      ...(warnings.length ? warnings : ['Dockerfile checks passed with no warnings.'])
    ].join('\n');
  }

  function cssTool(input, o = {}) {
    const raw = String(input ?? '');
    if (!raw.trim()) throw Error('Enter CSS rules to format or inspect.');
    const mode = o.mode || 'Format';
    if (mode === 'List CSS variables') {
      const vars = new Map();
      for (const m of raw.matchAll(/(--[A-Za-z0-9_-]+)\s*:\s*([^;{}]+);?/g)) vars.set(m[1], m[2].trim());
      if (!vars.size) return 'No --custom-properties found.';
      return `Found ${vars.size} custom property declaration(s):\n\n` +
        [...vars.entries()].map(([k, v]) => `${k}: ${v};`).join('\n');
    }
    const noComments = mode === 'Minify' ? raw.replace(/\/\*[\s\S]*?\*\//g, '') : raw;
    if (mode === 'Minify') {
      return noComments.replace(/\s+/g, ' ').replace(/\s*([{}:;,>+~])\s*/g, '$1').replace(/;}/g, '}').trim();
    }
    let out = '', depth = 0, inComment = false, inStr = '';
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i], next = raw[i + 1];
      if (inStr) {
        out += ch;
        if (ch === inStr && raw[i - 1] !== '\\') inStr = '';
        continue;
      }
      if (inComment) {
        out += ch;
        if (ch === '*' && next === '/') { out += '/\n' + '  '.repeat(depth); i++; inComment = false; }
        continue;
      }
      if (ch === '/' && next === '*') { inComment = true; out += '/*'; i++; continue; }
      if (ch === '"' || ch === "'") { inStr = ch; out += ch; continue; }
      if (/\s/.test(ch)) {
        if (!out.endsWith(' ') && !out.endsWith('\n') && !out.endsWith('(')) out += ' ';
        continue;
      }
      if (ch === '{') {
        out = out.trimEnd() + ' {\n' + '  '.repeat(++depth);
      } else if (ch === '}') {
        depth = Math.max(0, depth - 1);
        out = out.replace(/[ \t]+$/, '');
        if (!out.endsWith('\n')) out += '\n';
        out += '  '.repeat(depth) + '}\n' + (depth === 0 ? '\n' : '  '.repeat(depth));
      } else if (ch === ';') {
        out = out.trimEnd() + ';\n' + '  '.repeat(depth);
      } else if (ch === ':') {
        out = out.trimEnd() + (depth > 0 ? ': ' : ':');
      } else {
        out += ch;
      }
    }
    return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function jsonToTypes(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter sample JSON to infer types.');
    let data;
    try { data = JSON.parse(raw); } catch { throw Error('Input must be valid JSON.'); }
    const rootName = String(o.rootName || 'Root').replace(/[^A-Za-z0-9_$]/g, '') || 'Root';
    const jsdoc = o.mode === 'JSDoc typedefs';
    const defs = [], used = new Set();
    const pascal = s => {
      const clean = s.replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => c ? c.toUpperCase() : '').replace(/^./, c => c.toUpperCase());
      let candidate = /^[A-Za-z_]/.test(clean) ? clean : 'Type' + clean;
      while (used.has(candidate)) candidate += 'Item';
      used.add(candidate);
      return candidate;
    };
    const infer = (val, nameHint) => {
      if (val === null) return 'null';
      if (Array.isArray(val)) {
        if (!val.length) return 'unknown[]';
        const elemTypes = [];
        const objSamples = val.filter(x => x && typeof x === 'object' && !Array.isArray(x));
        if (objSamples.length === val.length) {
          const merged = new Map();
          for (const obj of objSamples) {
            for (const [k, v] of Object.entries(obj)) {
              if (!merged.has(k)) merged.set(k, []);
              merged.get(k).push(v);
            }
          }
          const ifName = pascal(nameHint + 'Item');
          const props = [...merged.entries()].map(([k, vals]) => {
            const opt = vals.length < objSamples.length ? '?' : '';
            const ts = [...new Set(vals.map(v => infer(v, k)))].join(' | ');
            return {k, opt, ts};
          });
          defs.push({name: ifName, props});
          return ifName + '[]';
        }
        for (const item of val) {
          const t = infer(item, nameHint);
          if (!elemTypes.includes(t)) elemTypes.push(t);
        }
        return (elemTypes.length > 1 ? `(${elemTypes.join(' | ')})` : elemTypes[0]) + '[]';
      }
      if (typeof val === 'object') {
        const ifName = pascal(nameHint);
        const props = Object.entries(val).map(([k, v]) => ({k, opt: '', ts: infer(v, k)}));
        defs.push({name: ifName, props});
        return ifName;
      }
      return typeof val;
    };
    const top = infer(data, rootName);
    if (!defs.length) return jsdoc ? `/** @typedef {${top}} ${rootName} */` : `export type ${rootName} = ${top};`;
    return defs.reverse().map(d => {
      if (jsdoc) {
        return ['/**', ` * @typedef {Object} ${d.name}`, ...d.props.map(p => ` * @property {${p.ts}} ${p.opt ? '[' + p.k + ']' : p.k}`), ' */'].join('\n');
      }
      return `export interface ${d.name} {\n` + d.props.map(p => `  ${/^[A-Za-z_$][\w$]*$/.test(p.k) ? p.k : JSON.stringify(p.k)}${p.opt}: ${p.ts};`).join('\n') + '\n}';
    }).join('\n\n');
  }

  function manifestTool(input, o = {}) {
    if (o.mode === 'Generate starter manifest') {
      return JSON.stringify({
        name: o.appName || 'Toolveris',
        short_name: o.shortName || 'Toolveris',
        start_url: '/',
        display: o.display || 'standalone',
        background_color: '#f4f7fb',
        theme_color: '#315bdd',
        icons: [
          {src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any'},
          {src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable'}
        ]
      }, null, 2);
    }
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste a manifest.webmanifest JSON object.');
    let m;
    try { m = JSON.parse(raw); } catch { throw Error('Manifest must be valid JSON.'); }
    const icons = Array.isArray(m.icons) ? m.icons : [];
    const sizes = new Set(icons.flatMap(ic => String(ic.sizes || '').split(/\s+/)));
    const warnings = [];
    if (!m.name && !m.short_name) warnings.push('WARN: Missing "name" or "short_name".');
    if (!m.start_url) warnings.push('WARN: Missing "start_url".');
    if (!['fullscreen', 'standalone', 'minimal-ui', 'browser'].includes(m.display))
      warnings.push('WARN: Non-standard or missing "display" mode (' + (m.display || 'none') + ').');
    if (!sizes.has('192x192')) warnings.push('WARN: Recommend including a 192x192 icon.');
    if (!sizes.has('512x512')) warnings.push('WARN: Recommend including a 512x512 icon.');
    return [
      `App: ${m.name || m.short_name || '(unnamed)'} · Display: ${m.display || 'browser'} · Start URL: ${m.start_url || '(missing)'}`,
      `Theme: ${m.theme_color || 'none'} · Background: ${m.background_color || 'none'} · Icons: ${icons.length}`,
      ...(warnings.length ? ['', ...warnings] : ['', 'PWA manifest checks passed.'])
    ].join('\n');
  }

  function corsTool(input, o = {}) {
    if (o.mode === 'Build CORS headers') {
      const origin = String(o.origin || '*').trim() || '*';
      const creds = o.credentials === 'Allow credentials';
      if (origin === '*' && creds)
        throw Error('Browser CORS rejects Access-Control-Allow-Origin: * when Access-Control-Allow-Credentials is true.');
      const lines = [
        `Access-Control-Allow-Origin: ${origin}`,
        `Access-Control-Allow-Methods: ${o.methods || 'GET, POST, OPTIONS'}`,
        `Access-Control-Allow-Headers: ${o.headers || 'Content-Type, Authorization'}`
      ];
      if (creds) lines.push('Access-Control-Allow-Credentials: true', 'Vary: Origin');
      if (o.maxAge) lines.push(`Access-Control-Max-Age: ${o.maxAge}`);
      return lines.join('\n');
    }
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste HTTP CORS response headers to inspect.');
    const map = {};
    for (const line of raw.split(/\r\n?|\n/)) {
      const idx = line.indexOf(':');
      if (idx > 0) map[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
    }
    const origin = map['access-control-allow-origin'];
    const creds = map['access-control-allow-credentials'];
    const findings = [];
    if (!origin) findings.push('WARN: Access-Control-Allow-Origin is missing.');
    if (origin === '*' && /^true$/i.test(creds || ''))
      findings.push('ERROR: Wildcard * Origin cannot be combined with Allow-Credentials: true.');
    if (origin && origin !== '*' && !String(map.vary || '').toLowerCase().includes('origin'))
      findings.push('WARN: Set "Vary: Origin" when reflecting a specific origin so caches do not mix responses.');
    return [
      `Allow-Origin: ${origin || '(missing)'}`,
      `Allow-Credentials: ${creds || 'false'}`,
      `Allow-Methods: ${map['access-control-allow-methods'] || '(default GET/HEAD/POST simple)'}`,
      `Allow-Headers: ${map['access-control-allow-headers'] || '(none)'}`,
      ...(findings.length ? ['', ...findings] : ['', 'CORS configuration looks valid.'])
    ].join('\n');
  }

  function parseComplex(str) {
    const s = str.replace(/\s+/g, '');
    let m;
    if ((m = s.match(/^([+-]?(?:\d+\.?\d*|\.\d+))?([+-])?(?:(\d+\.?\d*|\.\d+)?)i$/))) {
      const re = m[1] ? Number(m[1]) : 0;
      const sign = m[2] === '-' ? -1 : 1;
      const imMag = m[3] ? Number(m[3]) : 1;
      return [re, sign * imMag];
    }
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s)) return [Number(s), 0];
    throw Error('Invalid complex number syntax: ' + str + ' (use e.g. 3+4i).');
  }

  function complexCalc(input, o = {}) {
    const aStr = String(input ?? '').trim();
    if (!aStr) throw Error('Enter a complex number (e.g. 3 + 4i).');
    const [ar, ai] = parseComplex(aStr);
    let r = ar, i = ai, label = 'z';
    const mode = o.mode || 'Analyze single z';
    if (mode !== 'Analyze single z') {
      const bStr = String(o.other ?? '').trim();
      if (!bStr) throw Error('Enter complex number B in the second field.');
      const [br, bi] = parseComplex(bStr);
      if (mode === 'Add (A + B)') { r = ar + br; i = ai + bi; label = 'A + B'; }
      else if (mode === 'Subtract (A - B)') { r = ar - br; i = ai - bi; label = 'A - B'; }
      else if (mode === 'Multiply (A × B)') { r = ar * br - ai * bi; i = ar * bi + ai * br; label = 'A × B'; }
      else if (mode === 'Divide (A ÷ B)') {
        const d = br * br + bi * bi;
        if (d === 0) throw Error('Division by zero complex number.');
        r = (ar * br + ai * bi) / d;
        i = (ai * br - ar * bi) / d;
        label = 'A ÷ B';
      }
    }
    const mod = Math.hypot(r, i);
    const argRad = Math.atan2(i, r);
    const argDeg = (argRad * 180) / Math.PI;
    const fmt = n => Number(n.toFixed(8)).toString();
    return [
      `${label} = ${fmt(r)} ${i >= 0 ? '+ ' : '- '}${fmt(Math.abs(i))}i`,
      `Conjugate: ${fmt(r)} ${-i >= 0 ? '+ ' : '- '}${fmt(Math.abs(i))}i`,
      `Modulus |z|: ${fmt(mod)}`,
      `Argument (rad): ${argRad.toFixed(6)} rad`,
      `Argument (deg): ${argDeg.toFixed(4)}°`,
      `Polar form: ${fmt(mod)} ∠ ${argDeg.toFixed(2)}°`
    ].join('\n');
  }

  function decibelCalc(input, o = {}) {
    const val = Number(String(input ?? '').trim());
    if (!Number.isFinite(val)) throw Error('Enter a numeric measurement value.');
    const mode = o.mode || 'dB to Linear Ratios';
    const imp = Number.isFinite(o.impedance) && o.impedance > 0 ? o.impedance : 50;
    if (mode === 'dB to Linear Ratios') {
      const amp = Math.pow(10, val / 20);
      const pwr = Math.pow(10, val / 10);
      return [`Input: ${val} dB`, `Amplitude / Voltage gain: ${amp.toPrecision(6)}x`, `Power gain: ${pwr.toPrecision(6)}x`].join('\n');
    }
    if (mode === 'Amplitude ratio to dB') {
      if (val <= 0) throw Error('Linear amplitude ratio must be > 0.');
      return [`Amplitude ratio: ${val}x`, `dB (20·log10): ${(20 * Math.log10(val)).toFixed(4)} dB`, `Power ratio: ${(val * val).toPrecision(6)}x`].join('\n');
    }
    if (mode === 'Power ratio to dB') {
      if (val <= 0) throw Error('Linear power ratio must be > 0.');
      return [`Power ratio: ${val}x`, `dB (10·log10): ${(10 * Math.log10(val)).toFixed(4)} dB`, `Amplitude ratio: ${Math.sqrt(val).toPrecision(6)}x`].join('\n');
    }
    if (mode === 'dBm to Watts & Vrms') {
      const mw = Math.pow(10, val / 10);
      const watts = mw / 1000;
      const vrms = Math.sqrt(watts * imp);
      return [`Input: ${val} dBm (@ ${imp} Ω)`, `Power: ${mw.toPrecision(6)} mW (${watts.toPrecision(6)} W)`, `Voltage RMS: ${vrms.toPrecision(6)} Vrms`].join('\n');
    }
    if (val <= 0) throw Error('Power in Watts must be > 0.');
    const dbm = 10 * Math.log10(val * 1000);
    return [`Input: ${val} W (@ ${imp} Ω)`, `Level: ${dbm.toFixed(4)} dBm`, `Voltage RMS: ${Math.sqrt(val * imp).toPrecision(6)} Vrms`].join('\n');
  }

  function compoundInterest(_input, o = {}) {
    const P = Number(o.principal ?? 10000);
    const contrib = Number(o.monthly ?? 250);
    const ratePct = Number(o.rate ?? 7);
    const years = Number.isInteger(o.years) ? o.years : 10;
    if (!Number.isFinite(P) || P < 0 || !Number.isFinite(contrib) || contrib < 0 || !Number.isFinite(ratePct) || ratePct < 0 || ratePct > 100)
      throw Error('Principal, monthly deposit (>=0) and annual rate (0–100%) must be finite non-negative numbers.');
    if (years < 1 || years > 100) throw Error('Horizon must be 1 to 100 years.');
    const periods = {Monthly: 12, Quarterly: 4, Annually: 1, Daily: 365}[o.mode || 'Monthly'] || 12;
    const r = ratePct / 100;
    let bal = P, contributed = P;
    const milestones = [];
    for (let yr = 1; yr <= years; yr++) {
      for (let m = 0; m < 12; m++) {
        bal += contrib;
        contributed += contrib;
        if (periods === 12) bal *= 1 + r / 12;
        else if (periods === 365) bal *= Math.pow(1 + r / 365, 365 / 12);
        else if (periods === 4 && (m % 3 === 2)) bal *= 1 + r / 4;
        else if (periods === 1 && m === 11) bal *= 1 + r;
      }
      if (yr <= 5 || yr % 5 === 0 || yr === years)
        milestones.push(`Year ${String(yr).padStart(2)}: ${bal.toFixed(2)} (contributed ${contributed.toFixed(2)})`);
    }
    return [
      `Final balance: ${bal.toFixed(2)}`,
      `Total principal & deposits: ${contributed.toFixed(2)}`,
      `Total compound growth: ${(bal - contributed).toFixed(2)}`,
      `Compounding: ${o.mode || 'Monthly'} @ ${ratePct}% over ${years} yr`,
      '',
      ...milestones
    ].join('\n');
  }

  function timezoneOverlap(input, o = {}) {
    const zones = String(input ?? 'America/New_York\nEurope/London\nAsia/Dubai').split(/\r\n?|\n|,/).map(s => s.trim()).filter(Boolean);
    if (!zones.length || zones.length > 8) throw Error('Enter 1 to 8 IANA time zones (one per line or comma-separated).');
    const dateStr = String(o.date || '').trim() || new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) throw Error('Date must be YYYY-MM-DD.');
    const [yy, mm, dd] = dateStr.split('-').map(Number);
    const startH = Number.isInteger(o.startHour) ? o.startHour : 9;
    const endH = Number.isInteger(o.endHour) ? o.endHour : 17;
    if (startH < 0 || startH > 23 || endH <= startH || endH > 24) throw Error('Working hours must satisfy 0 <= start < end <= 24.');

    const formatters = zones.map(tz => {
      try {
        return {
          tz,
          fmt: new Intl.DateTimeFormat('en-GB', {timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'})
        };
      } catch {
        throw Error('Unsupported IANA time zone: ' + tz);
      }
    });

    const overlapSlots = [];
    for (let h = 0; h < 24; h++) {
      const utcDate = new Date(Date.UTC(yy, mm - 1, dd, h, 0, 0));
      const locals = formatters.map(({tz, fmt}) => {
        const hhmm = fmt.format(utcDate);
        const lh = Number(hhmm.slice(0, 2));
        return {tz, hhmm, ok: lh >= startH && lh < endH};
      });
      if (locals.every(l => l.ok)) overlapSlots.push({utc: `${String(h).padStart(2, '0')}:00`, locals});
    }
    return [
      `Date: ${dateStr} · Work window: ${String(startH).padStart(2, '0')}:00–${String(endH).padStart(2, '0')}:00 local`,
      `Zones (${zones.length}): ${zones.join(', ')}`,
      `Shared hourly slots: ${overlapSlots.length}`,
      '',
      ...(overlapSlots.length
        ? overlapSlots.map(s => `UTC ${s.utc}  |  ` + s.locals.map(l => `${l.tz.split('/').pop()} ${l.hhmm}`).join(' · '))
        : ['No overlapping working hours for all selected time zones on this date.'])
    ].join('\n');
  }

  function formatMdTable(input, o = {}) {
    const lines = String(input ?? '').split(/\r\n?|\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) throw Error('Enter a Markdown pipe table or delimited rows (at least header + 1 row).');
    const mode = o.mode || 'Align Markdown table';
    let rows;
    if (mode === 'CSV / TSV to Markdown table') {
      const delim = lines[0].includes('\t') ? '\t' : ',';
      rows = lines.map(l => l.split(delim).map(c => c.trim()));
    } else {
      rows = lines
        .filter(l => !/^\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(l) && !/^\|\s*:?-+:?\s*\|?$/.test(l))
        .map(l => l.replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim()));
    }
    const cols = Math.max(...rows.map(r => r.length));
    const norm = rows.map(r => Array.from({length: cols}, (_, i) => r[i] ?? ''));
    const widths = Array.from({length: cols}, (_, c) => Math.max(3, ...norm.map(r => r[c].length)));
    const padCell = (txt, w, align) => {
      const gap = Math.max(0, w - txt.length);
      if (align === 'Right') return ' '.repeat(gap) + txt;
      if (align === 'Center') return ' '.repeat(Math.floor(gap / 2)) + txt + ' '.repeat(Math.ceil(gap / 2));
      return txt + ' '.repeat(gap);
    };
    const align = o.align || 'Left';
    const sepCell = w => align === 'Right' ? '-'.repeat(w - 1) + ':' : align === 'Center' ? ':' + '-'.repeat(Math.max(1, w - 2)) + ':' : '-'.repeat(w);
    const fmtRow = r => '| ' + r.map((c, i) => padCell(c, widths[i], align)).join(' | ') + ' |';
    return [fmtRow(norm[0]), '| ' + widths.map(sepCell).join(' | ') + ' |', ...norm.slice(1).map(fmtRow)].join('\n');
  }

  function extractTokens(input, o = {}) {
    const s = String(input ?? '');
    if (!s.trim()) throw Error('Enter text to scan for matching tokens.');
    const mode = o.mode || 'Emails';
    const patterns = {
      'Emails': /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
      'URLs': /https?:\/\/[^\s<>"')\]}]+/gi,
      'IPv4 addresses': /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/g,
      'Numbers': /-?\d+(?:\.\d+)?/g
    };
    const rx = patterns[mode];
    if (!rx) throw Error('Select a token type to extract.');
    const rawMatches = s.match(rx) || [];
    const items = o.dedup === 'Keep duplicates' ? rawMatches : [...new Set(rawMatches)];
    return [
      `Matched ${rawMatches.length} ${mode} (${items.length} output item(s))`,
      '',
      ...(items.length ? items : ['(no matches)'])
    ].join('\n');
  }

  const handlers = {
    'dev.openapi': auditOpenApi,
    'dev.dockerfile': lintDockerfile,
    'dev.css': cssTool,
    'dev.json2ts': jsonToTypes,
    'web.manifest': manifestTool,
    'web.cors': corsTool,
    'math.complex': complexCalc,
    'eng.decibel': decibelCalc,
    'business.compound': compoundInterest,
    'time.overlap': timezoneOverlap,
    'text.mdtable': formatMdTable,
    'text.extract': extractTokens
  };
  return {handlers, parseComplex};
})();
if (typeof module !== 'undefined') module.exports = batch9b;
