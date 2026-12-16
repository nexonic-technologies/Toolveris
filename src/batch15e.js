'use strict';

const batch15e = (() => {
  const sharedMedia = typeof module !== 'undefined' ? require('./media.js') : media;

  function roundNumbersTool(s, o = {}) {
    const mode = o.mode || 'Half-Even (Banker\'s rounding)';
    const decimals = Number.isFinite(o.decimals) ? Math.round(o.decimals) : 2;
    if (decimals < -6 || decimals > 12) throw Error('Decimal places must be between -6 and 12.');
    const lines = s.split(/[\r\n,;]+/).map(x => x.trim()).filter(Boolean);
    if (!lines.length) throw Error('Enter one or more numbers to round.');
    const roundHalfEven = (val, dp) => {
      const f = 10 ** dp;
      const x = val * f;
      const floor = Math.floor(x);
      const frac = x - floor;
      let res;
      if (Math.abs(frac - 0.5) < 1e-12) res = (floor % 2 === 0) ? floor : floor + 1;
      else res = Math.round(x);
      return res / f;
    };
    const roundHalfUp = (val, dp) => {
      const f = 10 ** dp;
      const sign = val < 0 ? -1 : 1;
      return (sign * Math.floor(Math.abs(val) * f + 0.5 + 1e-12)) / f;
    };
    return lines.map(raw => {
      const n = Number(raw);
      if (!Number.isFinite(n)) throw Error('Invalid number: ' + raw);
      let r;
      if (mode === 'Significant figures') {
        const sig = Math.max(1, decimals);
        r = Number(n.toPrecision(sig));
      } else if (mode === 'Half-Up (standard)') r = roundHalfUp(n, decimals);
      else if (mode === 'Floor (toward -∞)') r = Math.floor(n * (10 ** decimals)) / (10 ** decimals);
      else if (mode === 'Ceil (toward +∞)') r = Math.ceil(n * (10 ** decimals)) / (10 ** decimals);
      else if (mode === 'Truncate (toward 0)') r = Math.trunc(n * (10 ** decimals)) / (10 ** decimals);
      else r = roundHalfEven(n, decimals);
      const disp = decimals >= 0 && mode !== 'Significant figures' ? r.toFixed(decimals) : String(r);
      return `${raw} → ${disp}`;
    }).join('\n');
  }

  const GRADE_POINTS = {
    'A+':4.0,'A':4.0,'A-':3.7,'B+':3.3,'B':3.0,'B-':2.7,
    'C+':2.3,'C':2.0,'C-':1.7,'D+':1.3,'D':1.0,'D-':0.7,'F':0.0
  };

  function calcGpa(s) {
    const lines = s.split(/\r\n?|\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) throw Error('Enter courses as "Course: credits, grade" (e.g. Math: 4, A- or Physics: 3, 88).');
    let totalCredits = 0, totalPoints = 0;
    const rows = [];
    for (const ln of lines) {
      const colon = ln.indexOf(':');
      const name = colon > 0 ? ln.slice(0, colon).trim() : 'Course';
      const rest = (colon > 0 ? ln.slice(colon + 1) : ln).split(/[\s,]+/).filter(Boolean);
      if (rest.length < 2) throw Error('Need credits and grade: ' + ln);
      const credits = Number(rest[0]);
      const gradeToken = rest[1].toUpperCase();
      if (!Number.isFinite(credits) || credits <= 0 || credits > 30) throw Error('Invalid credits on line: ' + ln);
      let pts;
      if (Object.hasOwn(GRADE_POINTS, gradeToken)) pts = GRADE_POINTS[gradeToken];
      else {
        const pct = Number(gradeToken.replace(/%$/, ''));
        if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw Error('Unknown grade: ' + rest[1]);
        pts = pct >= 93 ? 4.0 : pct >= 90 ? 3.7 : pct >= 87 ? 3.3 : pct >= 83 ? 3.0 : pct >= 80 ? 2.7 : pct >= 77 ? 2.3 : pct >= 73 ? 2.0 : pct >= 70 ? 1.7 : pct >= 60 ? 1.0 : 0.0;
      }
      totalCredits += credits;
      totalPoints += credits * pts;
      rows.push(`  ${name}: ${credits} cr × ${pts.toFixed(1)} (${gradeToken}) = ${(credits * pts).toFixed(2)}`);
    }
    const gpa = totalPoints / totalCredits;
    return [
      `Cumulative GPA: ${gpa.toFixed(3)} / 4.000`,
      `Total credits: ${totalCredits} · Total grade points: ${totalPoints.toFixed(2)}`,
      '',
      ...rows
    ].join('\n');
  }

  function calcMaterialCoverage(_, o = {}) {
    const mode = o.mode || 'Wall Paint (metric m²)';
    const length = Number.isFinite(o.length) ? o.length : 5;
    const width = Number.isFinite(o.width) ? o.width : 4;
    const height = Number.isFinite(o.height) ? o.height : 2.8;
    const waste = Number.isFinite(o.waste) ? o.waste : 10;
    if (length <= 0 || width <= 0 || height <= 0 || waste < 0 || waste > 50) throw Error('Dimensions must be > 0 and waste 0–50%.');
    const factor = 1 + waste / 100;
    if (mode.startsWith('Flooring Tile')) {
      const tileCm = Number.isFinite(o.tileCm) ? o.tileCm : 60;
      if (tileCm <= 1 || tileCm > 300) throw Error('Tile side length must be between 1 and 300 cm.');
      const floorArea = length * width;
      const tileAreaM2 = (tileCm / 100) ** 2;
      const exactTiles = floorArea / tileAreaM2;
      const withWaste = Math.ceil(exactTiles * factor);
      return [
        `Floor area: ${floorArea.toFixed(2)} m² (${length} × ${width} m)`,
        `Tile size: ${tileCm} × ${tileCm} cm (${tileAreaM2.toFixed(4)} m² each)`,
        `Exact tiles needed: ${exactTiles.toFixed(1)}`,
        `Recommended with ${waste}% waste: ${withWaste} tiles`
      ].join('\n');
    }
    const coats = Number.isFinite(o.coats) ? Math.round(o.coats) : 2;
    const openingsM2 = Number.isFinite(o.openings) ? o.openings : 3.5;
    const wallArea = Math.max(0, 2 * (length + width) * height - openingsM2);
    const totalCoatArea = wallArea * coats * factor;
    const liters = totalCoatArea / 10; // ~10 m² per liter typical coverage
    const gallons = liters / 3.785411784;
    return [
      `Perimeter: ${(2 * (length + width)).toFixed(2)} m × ${height} m − ${openingsM2} m² openings = ${wallArea.toFixed(2)} m² net wall`,
      `Total coverage (${coats} coats + ${waste}% margin): ${totalCoatArea.toFixed(2)} m²`,
      `Estimated paint (~10 m²/L): ${liters.toFixed(2)} L (${gallons.toFixed(2)} US gal)`
    ].join('\n');
  }

  function calcCagrSip(_, o = {}) {
    const mode = o.mode || 'CAGR (Compound Annual Growth Rate)';
    const years = Number.isFinite(o.years) ? o.years : 5;
    if (years <= 0 || years > 100) throw Error('Years must be between 0.1 and 100.');
    if (mode.startsWith('SIP')) {
      const monthly = Number.isFinite(o.startVal) ? o.startVal : 500;
      const annualPct = Number.isFinite(o.ratePct) ? o.ratePct : 8;
      if (monthly <= 0 || annualPct < -50 || annualPct > 100) throw Error('Monthly amount must be > 0 and return between -50% and +100%.');
      const months = Math.round(years * 12);
      const r = annualPct / 100 / 12;
      const fv = r === 0 ? monthly * months : monthly * (((1 + r) ** months - 1) / r) * (1 + r);
      const invested = monthly * months;
      return [
        `Monthly contribution: ${monthly.toFixed(2)} × ${months} months (${years} yrs @ ${annualPct}% p.a.)`,
        `Total invested: ${invested.toFixed(2)}`,
        `Illustrative future value: ${fv.toFixed(2)}`,
        `Estimated growth: ${(fv - invested).toFixed(2)}`,
        'Note: Hypothetical fixed-rate illustration only; not financial advice.'
      ].join('\n');
    }
    const startVal = Number.isFinite(o.startVal) ? o.startVal : 10000;
    const endVal = Number.isFinite(o.endVal) ? o.endVal : 18500;
    if (startVal <= 0 || endVal <= 0) throw Error('Starting and ending values must be positive for CAGR.');
    const cagr = ((endVal / startVal) ** (1 / years) - 1) * 100;
    const totalPct = ((endVal - startVal) / startVal) * 100;
    return [
      `Period: ${years} years (${startVal.toFixed(2)} → ${endVal.toFixed(2)})`,
      `CAGR: ${cagr.toFixed(4)}% per year`,
      `Cumulative return: ${totalPct.toFixed(2)}% (Multiple: ${(endVal / startVal).toFixed(3)}×)`,
      'Note: Historical/illustrative math only; not investment advice.'
    ].join('\n');
  }

  function calcFuelTrip(_, o = {}) {
    const mode = o.mode || 'Trip Fuel & Cost Split';
    if (mode === 'Convert economy (L/100km / MPG)') {
      const val = Number.isFinite(o.economy) ? o.economy : 7.5;
      const unit = o.econUnit || 'L/100km';
      if (val <= 0) throw Error('Fuel economy value must be > 0.');
      let l100;
      if (unit === 'L/100km') l100 = val;
      else if (unit === 'US MPG') l100 = 235.214583 / val;
      else if (unit === 'UK MPG') l100 = 282.480936 / val;
      else l100 = 100 / val;
      return [
        `L/100km: ${l100.toFixed(2)}`,
        `km/L:    ${(100 / l100).toFixed(2)}`,
        `US MPG:  ${(235.214583 / l100).toFixed(2)}`,
        `UK MPG:  ${(282.480936 / l100).toFixed(2)}`
      ].join('\n');
    }
    const km = Number.isFinite(o.distanceKm) ? o.distanceKm : 350;
    const l100 = Number.isFinite(o.economy) ? o.economy : 7.2;
    const price = Number.isFinite(o.pricePerL) ? o.pricePerL : 1.45;
    const riders = Number.isFinite(o.riders) ? Math.max(1, Math.round(o.riders)) : 2;
    if (km <= 0 || l100 <= 0 || price < 0) throw Error('Distance and L/100km must be > 0.');
    const liters = (km / 100) * l100;
    const cost = liters * price;
    return [
      `Distance: ${km} km (${(km * 0.621371).toFixed(1)} mi) @ ${l100} L/100km`,
      `Fuel required: ${liters.toFixed(2)} L (${(liters / 3.785411784).toFixed(2)} US gal)`,
      `Total fuel cost: ${cost.toFixed(2)} (${(cost / riders).toFixed(2)} each across ${riders})`
    ].join('\n');
  }

  function lintHostsFile(s, o = {}) {
    const text = s.trim();
    if (!text) throw Error('Paste /etc/hosts entries or "ip host1 host2" lines.');
    const mode = o.mode || 'Audit & normalize';
    const ipv4 = /^(\d{1,3}\.){3}\d{1,3}$/;
    const map = new Map();
    const warnings = [];
    let count = 0;
    for (const [idx, raw] of text.split(/\r\n?|\n/).entries()) {
      const clean = raw.replace(/#.*$/, '').trim();
      if (!clean) continue;
      const parts = clean.split(/\s+/);
      if (parts.length < 2) { warnings.push(`WARN L${idx + 1}: Missing hostname after IP: ${clean}`); continue; }
      const [ip, ...hosts] = parts;
      if (!ipv4.test(ip) && !ip.includes(':')) warnings.push(`WARN L${idx + 1}: Unrecognized IP syntax: ${ip}`);
      for (const h of hosts) {
        const lh = h.toLowerCase();
        count++;
        if (map.has(lh) && map.get(lh) !== ip) warnings.push(`CONFLICT L${idx + 1}: ${lh} mapped to both ${map.get(lh)} and ${ip}`);
        else if (map.has(lh)) warnings.push(`DUP L${idx + 1}: Duplicate entry for ${lh} (${ip})`);
        else map.set(lh, ip);
      }
    }
    const grouped = new Map();
    for (const [h, ip] of map.entries()) {
      if (!grouped.has(ip)) grouped.set(ip, []);
      grouped.get(ip).push(h);
    }
    const normalized = [...grouped.entries()].map(([ip, hs]) => `${ip}\t${hs.sort().join(' ')}`);
    if (mode === 'Normalize only') return normalized.join('\n');
    return [`Mappings processed: ${count} (${map.size} unique hostnames)`, ...(warnings.length ? ['', 'Warnings:', ...warnings] : ['', 'Status: Clean (no conflicts or duplicates)']), '', 'Normalized hosts:', ...normalized].join('\n');
  }

  function inspectShellPath(s, o = {}) {
    const text = s.trim();
    if (!text) throw Error('Paste a $PATH string (colon/semicolon separated) or newline-separated paths.');
    const sep = text.includes('\n') ? /\r\n?|\n/ : (text.includes(';') && !text.includes(':/') ? ';' : ':');
    const rawEntries = text.split(sep);
    const seen = new Set(), dupes = [], risks = [], clean = [];
    for (let i = 0; i < rawEntries.length; i++) {
      const entry = rawEntries[i];
      if (!entry.trim() || entry.trim() === '.') {
        risks.push(`HIGH (#${i + 1}): Relative or empty entry "${entry}" executes binaries from current working directory.`);
        continue;
      }
      const norm = entry.trim().replace(/[\\/]+$/, '') || '/';
      if (seen.has(norm)) dupes.push(`DUP (#${i + 1}): ${norm}`);
      else { seen.add(norm); clean.push(norm); }
    }
    const outSep = o.mode === 'Newline list' ? '\n' : o.mode === 'Windows (;)' ? ';' : ':';
    return [
      `Total segments: ${rawEntries.length} → Deduplicated safe entries: ${clean.length}`,
      ...(risks.length ? ['', 'Security Findings:', ...risks] : []),
      ...(dupes.length ? ['', 'Duplicates removed:', ...dupes] : []),
      '',
      'Cleaned PATH:',
      clean.join(outSep)
    ].join('\n');
  }

  async function renderTextCard(s, o = {}) {
    const quote = s.trim();
    if (!quote) throw Error('Enter text or a quote to render into a PNG card.');
    const theme = {
      'Ocean Blue': ['#1e3a8a', '#0284c7', '#ffffff'],
      'Emerald Slate': ['#064e3b', '#0f766e', '#ffffff'],
      'Paper Light': ['#f8fafc', '#e2e8f0', '#0f172a'],
      'Night Charcoal': ['#0f172a', '#1e293b', '#f8fafc']
    }[o.mode || 'Ocean Blue'] || ['#1e3a8a', '#0284c7', '#ffffff'];
    const w = Number.isFinite(o.width) ? Math.round(o.width) : 960;
    const h = Number.isFinite(o.height) ? Math.round(o.height) : 540;
    if (w < 320 || h < 200 || w > 2400 || h > 2400) throw Error('Card dimensions must be 320×200 to 2400×2400.');
    const ctx = sharedMedia.surface(w, h, false);
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, theme[0]);
    grad.addColorStop(1, theme[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = theme[2];
    const fontSize = Math.max(18, Math.round(Math.min(w, h) / 14));
    ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
    const maxW = w - 120;
    const words = quote.split(/\s+/);
    const lines = [];
    let cur = '';
    for (const wd of words) {
      const test = cur ? `${cur} ${wd}` : wd;
      if (ctx.measureText(test).width > maxW && cur) { lines.push(cur); cur = wd; }
      else cur = test;
    }
    if (cur) lines.push(cur);
    const lineH = fontSize * 1.4;
    let y = Math.max(90, (h - lines.length * lineH) / 2);
    for (const ln of lines.slice(0, 10)) {
      ctx.fillText(ln, 60, y);
      y += lineH;
    }
    if (o.subtitle?.trim()) {
      ctx.font = `500 ${Math.round(fontSize * 0.55)}px system-ui, sans-serif`;
      ctx.fillText('— ' + o.subtitle.trim(), 60, Math.min(h - 48, y + 20));
    }
    const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
    return {blob, canvas: ctx.canvas, name: 'text-card.png', summary: `${w}×${h} · ${lines.length} wrapped lines`};
  }

  const KEY_REF = [
    ['Enter', 'Enter', 13, 'Confirm / newline'],
    ['Escape', 'Escape', 27, 'Cancel / close dialog'],
    [' ', 'Space', 32, 'Spacebar / scroll / toggle'],
    ['Tab', 'Tab', 9, 'Focus next interactive element'],
    ['Backspace', 'Backspace', 8, 'Delete backward'],
    ['Delete', 'Delete', 46, 'Forward delete'],
    ['ArrowUp', 'ArrowUp', 38, 'Directional up'],
    ['ArrowDown', 'ArrowDown', 40, 'Directional down'],
    ['ArrowLeft', 'ArrowLeft', 37, 'Directional left'],
    ['ArrowRight', 'ArrowRight', 39, 'Directional right'],
    ['Home', 'Home', 36, 'Start of line'],
    ['End', 'End', 35, 'End of line']
  ];

  function inspectKeyCode(s) {
    const q = s.trim();
    if (!q) return KEY_REF.map(([k, code, kc, desc]) => `key="${k}" | code="${code}" | keyCode=${kc} | ${desc}`).join('\n');
    const hit = KEY_REF.filter(([k, code, kc, desc]) => k.toLowerCase() === q.toLowerCase() || code.toLowerCase().includes(q.toLowerCase()) || String(kc) === q || desc.toLowerCase().includes(q.toLowerCase()));
    if (hit.length) return hit.map(([k, code, kc, desc]) => `event.key: "${k}"\nevent.code: "${code}"\nlegacy keyCode / which: ${kc}\nNote: ${desc}`).join('\n\n');
    const ch = [...q][0];
    const cp = ch.codePointAt(0);
    const upper = ch.toUpperCase().charCodeAt(0);
    const codeHint = /^[A-Z]$/.test(ch.toUpperCase()) ? 'Key' + ch.toUpperCase() : /^\d$/.test(ch) ? 'Digit' + ch : 'Unmapped';
    return `event.key: "${ch}"\nevent.code (US QWERTY): "${codeHint}"\nUnicode: U+${cp.toString(16).toUpperCase().padStart(4, '0')} (${cp})\nLegacy keyCode hint: ${upper >= 65 && upper <= 90 ? upper : cp}`;
  }

  function browserCapabilitiesReport() {
    const hasNav = typeof navigator !== 'undefined';
    const hasWin = typeof window !== 'undefined';
    const intlTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const lines = [
      'Runtime Environment (offline local query; zero network calls):',
      `Locale / Language: ${hasNav ? navigator.language : 'C / Node'} (${hasNav ? (navigator.languages || []).join(', ') : 'en'})`,
      `Resolved Timezone: ${intlTz}`,
      `Hardware Concurrency: ${hasNav && navigator.hardwareConcurrency ? navigator.hardwareConcurrency + ' logical threads' : 'N/A'}`,
      `WebCrypto Subtle: ${typeof crypto?.subtle !== 'undefined' ? 'Available' : 'Unavailable'}`,
      `CompressionStream: ${typeof CompressionStream !== 'undefined' ? 'Available' : 'Unavailable'}`
    ];
    if (hasWin) {
      lines.push(
        `Viewport: ${window.innerWidth} × ${window.innerHeight} CSS px (DPR ${window.devicePixelRatio || 1})`,
        `Screen: ${window.screen?.width || '?'} × ${window.screen?.height || '?'}`,
        `Prefers Reduced Motion: ${window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'Yes' : 'No'}`,
        `Prefers Color Scheme: ${window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light'}`,
        `Color Gamut P3: ${window.matchMedia?.('(color-gamut: p3)')?.matches ? 'Supported' : 'sRGB'}`
      );
    }
    return lines.join('\n');
  }

  function bindSqlParams(s, o = {}) {
    const sql = s.trim();
    const rawParams = (o.other || '').trim();
    if (!sql) throw Error('Enter a parameterized SQL template using ?, $1, or :name placeholders.');
    if (!rawParams) throw Error('Enter parameters as a JSON array/object (e.g. ["ada", 42] or {"id": 42}).');
    const params = JSON.parse(rawParams);
    const fmt = v => {
      if (v === null || v === undefined) return 'NULL';
      if (typeof v === 'number' || typeof v === 'boolean') return String(v);
      return "'" + String(v).replace(/'/g, "''") + "'";
    };
    let bound;
    if (Array.isArray(params)) {
      let qi = 0;
      bound = sql.replace(/\$(\d+)|\?/g, (m, pos) => {
        const idx = pos ? Number(pos) - 1 : qi++;
        if (idx < 0 || idx >= params.length) throw Error('Missing positional parameter for ' + m);
        return fmt(params[idx]);
      });
    } else if (params && typeof params === 'object') {
      bound = sql.replace(/:([a-zA-Z_][\w]*)/g, (m, k) => {
        if (!Object.hasOwn(params, k)) throw Error('Missing named parameter :' + k);
        return fmt(params[k]);
      });
    } else {
      throw Error('Parameters must be a JSON array or object.');
    }
    return `-- Debugging preview only (keep parameterized queries in production code!)\n${bound}`;
  }

  function stripMarkdown(s) {
    const text = s;
    if (!text.trim()) throw Error('Paste Markdown text to convert to plain text.');
    return text
      .replace(/```[\w-]*\r?\n([\s\S]*?)```/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/^>\s?/gm, '')
      .replace(/^[-*_]{3,}\s*$/gm, '')
      .replace(/^(\s*)[*+-]\s+/gm, '$1• ')
      .replace(/(\*\*|__)(.*?)\1/g, '$2')
      .replace(/([*_~])(.*?)\1/g, '$2')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  return {
    handlers: {
      'math.round': roundNumbersTool,
      'everyday.gpa': calcGpa,
      'everyday.materials': calcMaterialCoverage,
      'business.cagr': calcCagrSip,
      'everyday.fuel': calcFuelTrip,
      'net.hosts': lintHostsFile,
      'dev.pathinspect': inspectShellPath,
      'image.textcard': renderTextCard,
      'dev.keycode': inspectKeyCode,
      'web.browsercaps': browserCapabilitiesReport,
      'dev.sqlparams': bindSqlParams,
      'text.mdstrip': stripMarkdown
    }
  };
})();

if (typeof module !== 'undefined') module.exports = batch15e;
