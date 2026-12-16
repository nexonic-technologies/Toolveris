'use strict';

const batch7b = (() => {
  function geometryCalc(_input, o = {}) {
    const shape = o.mode || 'Circle';
    const a = o.dimA, b = o.dimB, c = o.dimC;
    const pos = v => Number.isFinite(v) && v > 0;
    const fmt = x => Number(x.toPrecision(10)).toString();

    if (shape === 'Circle') {
      if (!pos(a)) throw Error('Radius must be positive.');
      return `Circle (r = ${a})\nDiameter: ${fmt(2 * a)}\nCircumference: ${fmt(2 * Math.PI * a)}\nArea: ${fmt(Math.PI * a * a)}`;
    }
    if (shape === 'Rectangle') {
      if (!pos(a) || !pos(b)) throw Error('Width and height must be positive.');
      return `Rectangle (${a} × ${b})\nArea: ${fmt(a * b)}\nPerimeter: ${fmt(2 * (a + b))}\nDiagonal: ${fmt(Math.hypot(a, b))}`;
    }
    if (shape === 'Triangle (3 sides)') {
      if (!pos(a) || !pos(b) || !pos(c)) throw Error('All three triangle sides must be positive.');
      if (a + b <= c || a + c <= b || b + c <= a) throw Error('Sides violate the triangle inequality.');
      const s = (a + b + c) / 2;
      return `Triangle (${a}, ${b}, ${c})\nPerimeter: ${fmt(a + b + c)}\nArea (Heron): ${fmt(Math.sqrt(s * (s - a) * (s - b) * (s - c)))}`;
    }
    if (shape === 'Sphere') {
      if (!pos(a)) throw Error('Radius must be positive.');
      return `Sphere (r = ${a})\nSurface area: ${fmt(4 * Math.PI * a * a)}\nVolume: ${fmt((4 / 3) * Math.PI * a ** 3)}`;
    }
    if (shape === 'Cylinder') {
      if (!pos(a) || !pos(b)) throw Error('Radius and height must be positive.');
      return `Cylinder (r = ${a}, h = ${b})\nSurface area: ${fmt(2 * Math.PI * a * (a + b))}\nVolume: ${fmt(Math.PI * a * a * b)}`;
    }
    if (shape === 'Cone') {
      if (!pos(a) || !pos(b)) throw Error('Radius and height must be positive.');
      const slant = Math.hypot(a, b);
      return `Cone (r = ${a}, h = ${b})\nSlant height: ${fmt(slant)}\nSurface area: ${fmt(Math.PI * a * (a + slant))}\nVolume: ${fmt((Math.PI * a * a * b) / 3)}`;
    }
    throw Error('Unsupported shape.');
  }

  function solveEquations(_input, o = {}) {
    const a = o.coefA, b = o.coefB, c = o.coefC;
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c))
      throw Error('Enter finite numeric coefficients.');
    const fmt = x => Number(x.toPrecision(10)).toString();
    if (a === 0) {
      if (b === 0) throw Error(c === 0 ? 'Identity: infinitely many solutions (0 = 0).' : 'No solution (' + c + ' = 0).');
      return `Linear equation (${b}x + ${c} = 0)\nx = ${fmt(-c / b)}`;
    }
    const disc = b * b - 4 * a * c;
    if (disc > 0) {
      const r1 = (-b + Math.sqrt(disc)) / (2 * a);
      const r2 = (-b - Math.sqrt(disc)) / (2 * a);
      return `Quadratic (${a}x² + ${b}x + ${c} = 0)\nDiscriminant: ${fmt(disc)} (2 real roots)\nx₁ = ${fmt(r1)}\nx₂ = ${fmt(r2)}`;
    }
    if (disc === 0) {
      return `Quadratic (${a}x² + ${b}x + ${c} = 0)\nDiscriminant: 0 (1 repeated root)\nx = ${fmt(-b / (2 * a))}`;
    }
    const real = -b / (2 * a), imag = Math.sqrt(-disc) / (2 * Math.abs(2 * a));
    return `Quadratic (${a}x² + ${b}x + ${c} = 0)\nDiscriminant: ${fmt(disc)} (2 complex roots)\nx₁ = ${fmt(real)} + ${fmt(imag)}i\nx₂ = ${fmt(real)} - ${fmt(imag)}i`;
  }

  const ROMAN_PAIRS = [
    [1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],
    [50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']
  ];
  const ROMAN_VAL = {I:1,V:5,X:10,L:50,C:100,D:500,M:1000};

  function romanTool(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter an integer (1–3999) or a Roman numeral.');
    const toRoman = n => {
      let rem = n, out = '';
      for (const [v, sym] of ROMAN_PAIRS) while (rem >= v) { out += sym; rem -= v; }
      return out;
    };
    const isNum = /^\d+$/.test(raw);
    if (o.mode === 'Number to Roman' || (o.mode !== 'Roman to Number' && isNum)) {
      if (!isNum) throw Error('Enter a whole number from 1 to 3999.');
      const n = Number(raw);
      if (n < 1 || n > 3999) throw Error('Roman numerals support 1 to 3999.');
      return toRoman(n);
    }
    const upper = raw.toUpperCase();
    if (!/^[IVXLCDM]+$/.test(upper)) throw Error('Invalid Roman numeral characters.');
    let total = 0;
    for (let i = 0; i < upper.length; i++) {
      const cur = ROMAN_VAL[upper[i]], next = ROMAN_VAL[upper[i + 1]] || 0;
      total += cur < next ? -cur : cur;
    }
    if (total < 1 || total > 3999 || toRoman(total) !== upper)
      throw Error('Non-canonical Roman numeral (expected ' + (total >= 1 && total <= 3999 ? toRoman(total) : 'valid numeral') + ').');
    return String(total);
  }

  function ohmsLaw(_input, o = {}) {
    const given = [
      ['V', o.volts], ['I', o.amps], ['R', o.ohms], ['P', o.watts]
    ].filter(([, v]) => Number.isFinite(v) && v > 0);
    if (given.length !== 2) throw Error('Enter exactly two positive values among V, I, R and P (leave others blank or 0).');
    const map = Object.fromEntries(given);
    let V, I, R, P;
    if (map.V && map.I) { V = map.V; I = map.I; R = V / I; P = V * I; }
    else if (map.V && map.R) { V = map.V; R = map.R; I = V / R; P = (V * V) / R; }
    else if (map.V && map.P) { V = map.V; P = map.P; I = P / V; R = (V * V) / P; }
    else if (map.I && map.R) { I = map.I; R = map.R; V = I * R; P = I * I * R; }
    else if (map.I && map.P) { I = map.I; P = map.P; V = P / I; R = P / (I * I); }
    else if (map.R && map.P) { R = map.R; P = map.P; V = Math.sqrt(P * R); I = Math.sqrt(P / R); }
    const f = x => Number(x.toPrecision(8)).toString();
    return [`Voltage (V): ${f(V)} V`, `Current (I): ${f(I)} A`, `Resistance (R): ${f(R)} Ω`, `Power (P): ${f(P)} W`].join('\n');
  }

  function roiBreakEven(_input, o = {}) {
    const mode = o.mode || 'ROI & CAGR';
    if (mode === 'ROI & CAGR') {
      const init = o.valA, finalV = o.valB, yrs = o.valC;
      if (!Number.isFinite(init) || init <= 0 || !Number.isFinite(finalV) || finalV < 0)
        throw Error('Initial investment must be positive and final value non-negative.');
      const gain = finalV - init;
      const roi = (gain / init) * 100;
      const lines = ['Net gain: ' + gain.toFixed(2), 'Total ROI: ' + roi.toFixed(2) + '%'];
      if (Number.isFinite(yrs) && yrs > 0) {
        const cagr = (Math.pow(finalV / init, 1 / yrs) - 1) * 100;
        lines.push(`Annualized CAGR (${yrs} yr): ${cagr.toFixed(2)}%`);
      }
      return lines.join('\n');
    }
    const fixed = o.valA, varCost = o.valB, price = o.valC;
    if (!Number.isFinite(fixed) || fixed < 0 || !Number.isFinite(varCost) || varCost < 0 || !Number.isFinite(price) || price <= varCost)
      throw Error('Unit price must exceed variable cost, with non-negative fixed cost.');
    const margin = price - varCost;
    const units = Math.ceil(fixed / margin);
    return [
      'Contribution margin per unit: ' + margin.toFixed(2),
      'Break-even units: ' + units.toLocaleString('en-US'),
      'Break-even revenue: ' + (units * price).toFixed(2)
    ].join('\n');
  }

  function salaryConvert(_input, o = {}) {
    const amount = o.amount, hoursWeek = Number.isFinite(o.hoursWeek) ? o.hoursWeek : 40, weeksYear = Number.isFinite(o.weeksYear) ? o.weeksYear : 52;
    if (!Number.isFinite(amount) || amount < 0) throw Error('Amount must be non-negative.');
    if (hoursWeek <= 0 || hoursWeek > 168 || weeksYear <= 0 || weeksYear > 52.2)
      throw Error('Hours/week (1–168) and weeks/year (1–52.2) must be valid.');
    const totalHours = hoursWeek * weeksYear;
    const period = o.mode || 'Annual';
    const annual = period === 'Hourly' ? amount * totalHours
      : period === 'Daily' ? amount * 5 * weeksYear
      : period === 'Weekly' ? amount * weeksYear
      : period === 'Bi-weekly' ? amount * (weeksYear / 2)
      : period === 'Monthly' ? amount * 12 : amount;
    const f = x => x.toFixed(2);
    return [
      `Pre-tax estimate (${hoursWeek} h/wk · ${weeksYear} wk/yr)`,
      'Hourly: ' + f(annual / totalHours),
      'Daily (5d/wk): ' + f(annual / (5 * weeksYear)),
      'Weekly: ' + f(annual / weeksYear),
      'Bi-weekly: ' + f(annual / (weeksYear / 2)),
      'Monthly: ' + f(annual / 12),
      'Annual: ' + f(annual)
    ].join('\n');
  }

  function isoCalendar(input) {
    const raw = String(input ?? '').trim();
    const d = raw ? new Date(raw + (/^\d{4}-\d{2}-\d{2}$/.test(raw) ? 'T00:00:00Z' : '')) : new Date();
    if (Number.isNaN(d.getTime())) throw Error('Enter a valid date (e.g. 2026-12-16).');
    const yr = d.getUTCFullYear(), mon = d.getUTCMonth(), day = d.getUTCDate();
    const isLeap = (yr % 4 === 0 && yr % 100 !== 0) || yr % 400 === 0;
    const startOfYear = Date.UTC(yr, 0, 1);
    const doy = Math.floor((Date.UTC(yr, mon, day) - startOfYear) / 86400000) + 1;
    // ISO week calculation
    const tmp = new Date(Date.UTC(yr, mon, day));
    tmp.setUTCDate(tmp.getUTCDate() + 4 - (tmp.getUTCDay() || 7));
    const isoYear = tmp.getUTCFullYear();
    const isoWeek = Math.ceil((((tmp - Date.UTC(isoYear, 0, 1)) / 86400000) + 1) / 7);

    const daysInMon = new Date(Date.UTC(yr, mon + 1, 0)).getUTCDate();
    const firstDow = (new Date(Date.UTC(yr, mon, 1)).getUTCDay() + 6) % 7; // Mon=0
    const grid = ['Mo Tu We Th Fr Sa Su'];
    let row = '   '.repeat(firstDow);
    for (let i = 1; i <= daysInMon; i++) {
      row += String(i).padStart(2, ' ') + (i === day ? '*' : ' ');
      if ((firstDow + i) % 7 === 0 || i === daysInMon) { grid.push(row.trimEnd()); row = ''; }
    }
    return [
      `Date (UTC): ${yr}-${String(mon + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      `ISO Week: ${isoYear}-W${String(isoWeek).padStart(2, '0')} · Day of year: ${doy}/${isLeap ? 366 : 365}`,
      `Leap year: ${isLeap ? 'Yes' : 'No'}`,
      '',
      ...grid
    ].join('\n');
  }

  function buildUTM(input, o = {}) {
    const raw = String(input ?? '').trim();
    let u;
    try { u = new URL(raw); }
    catch { throw Error('Enter a valid http/https base URL.'); }
    if (!['http:', 'https:'].includes(u.protocol)) throw Error('URL must start with http:// or https://.');
    const fields = [
      ['utm_source', o.source], ['utm_medium', o.medium], ['utm_campaign', o.campaign],
      ['utm_term', o.term], ['utm_content', o.content]
    ];
    if (!o.source?.trim() || !o.medium?.trim() || !o.campaign?.trim())
      throw Error('Source, medium and campaign are required.');
    for (const [k, v] of fields) if (v && v.trim()) u.searchParams.set(k, v.trim());
    return u.href;
  }

  function openGraphTags(input, o = {}) {
    const title = String(o.title || input || '').trim();
    const desc = String(o.desc || '').trim();
    const url = String(o.url || '').trim();
    const img = String(o.image || '').trim();
    if (!title) throw Error('Enter a page title (og:title).');
    const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const tags = [
      `<meta property="og:type" content="${esc(o.mode || 'website')}">`,
      `<meta property="og:title" content="${esc(title)}">`
    ];
    if (desc) tags.push(`<meta property="og:description" content="${esc(desc)}">`);
    if (url) tags.push(`<meta property="og:url" content="${esc(url)}">`);
    if (img) tags.push(`<meta property="og:image" content="${esc(img)}">`);
    tags.push(`<meta name="twitter:card" content="${img ? 'summary_large_image' : 'summary'}">`);
    tags.push(`<meta name="twitter:title" content="${esc(title)}">`);
    if (desc) tags.push(`<meta name="twitter:description" content="${esc(desc)}">`);
    return tags.join('\n');
  }

  function redactPatterns(input, o = {}) {
    let text = String(input ?? '');
    if (!text) throw Error('Enter text to scan and redact.');
    let count = 0;
    const sub = (re, rep) => { text = text.replace(re, () => { count++; return rep; }); };
    const mode = o.mode || 'All standard patterns';
    if (mode === 'All standard patterns' || mode === 'Emails')
      sub(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[EMAIL]');
    if (mode === 'All standard patterns' || mode === 'IPv4 addresses')
      sub(/\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g, '[IP]');
    if (mode === 'All standard patterns' || mode === 'Bearer / tokens')
      sub(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [TOKEN]');
    if (o.custom && o.custom.trim()) {
      const esc = o.custom.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      sub(new RegExp(esc, 'g'), '[REDACTED]');
    }
    return `Redacted ${count} match(es):\n\n` + text;
  }

  const NATO = {
    A:'Alfa',B:'Bravo',C:'Charlie',D:'Delta',E:'Echo',F:'Foxtrot',G:'Golf',H:'Hotel',I:'India',J:'Juliett',
    K:'Kilo',L:'Lima',M:'Mike',N:'November',O:'Oscar',P:'Papa',Q:'Quebec',R:'Romeo',S:'Sierra',T:'Tango',
    U:'Uniform',V:'Victor',W:'Whiskey',X:'X-ray',Y:'Yankee',Z:'Zulu',
    '0':'Zero','1':'One','2':'Two','3':'Three','4':'Four','5':'Five','6':'Six','7':'Seven','8':'Eight','9':'Nine'
  };
  const REV_NATO = Object.fromEntries(Object.entries(NATO).map(([k, v]) => [v.toLowerCase(), k]));

  function natoTool(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter text or NATO phonetic words.');
    if (o.mode === 'Decode') {
      return raw.split(/\s*\/\s*/).map(word =>
        word.trim().split(/\s+/).filter(Boolean).map(tok => {
          const k = tok.toLowerCase();
          return REV_NATO[k] || tok;
        }).join('')
      ).join(' ');
    }
    return raw.toUpperCase().split(/\s+/).map(word =>
      [...word].map(ch => NATO[ch] || ch).join(' ')
    ).join(' / ');
  }

  function ndjsonTool(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste NDJSON lines or a JSON array.');
    if (o.mode === 'JSON array to NDJSON') {
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) throw Error('Enter a JSON array.');
      return arr.map(item => JSON.stringify(item)).join('\n');
    }
    const items = [];
    for (const [idx, line] of raw.split(/\r\n?|\n/).entries()) {
      if (!line.trim()) continue;
      try { items.push(JSON.parse(line)); }
      catch (err) { throw Error('Invalid JSON on line ' + (idx + 1) + ': ' + err.message); }
    }
    if (o.mode === 'Validate lines') return `Valid NDJSON: ${items.length} record(s)`;
    return JSON.stringify(items, null, 2);
  }

  return {
    handlers: {
      'math.geometry': geometryCalc,
      'math.quadratic': solveEquations,
      'math.roman': romanTool,
      'eng.ohm': ohmsLaw,
      'business.roi': roiBreakEven,
      'business.salary': salaryConvert,
      'time.countdown': isoCalendar,
      'web.utm': buildUTM,
      'web.opengraph': openGraphTags,
      'text.redact': redactPatterns,
      'text.nato': natoTool,
      'data.ndjson': ndjsonTool
    }
  };
})();
if (typeof module !== 'undefined') module.exports = batch7b;
