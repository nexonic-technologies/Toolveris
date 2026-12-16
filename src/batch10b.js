'use strict';

const batch10b = (() => {
  const utf8 = new TextEncoder();

  function parseSv(raw) {
    const m = String(raw ?? '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
    if (!m) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] || ''];
  }
  function cmpSv(a, b) {
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
    if (!a[3] && !b[3]) return 0;
    if (!a[3]) return 1;
    if (!b[3]) return -1;
    const pa = a[3].split('.'), pb = b[3].split('.');
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      if (pa[i] === undefined) return -1;
      if (pb[i] === undefined) return 1;
      const na = /^\d+$/.test(pa[i]) ? Number(pa[i]) : pa[i];
      const nb = /^\d+$/.test(pb[i]) ? Number(pb[i]) : pb[i];
      if (na !== nb) {
        if (typeof na === 'number' && typeof nb === 'number') return na - nb;
        return typeof na === 'number' ? -1 : typeof nb === 'number' ? 1 : na < nb ? -1 : 1;
      }
    }
    return 0;
  }

  function expandComparator(tok) {
    const s = tok.trim();
    if (!s || s === '*' || /^x$/i.test(s)) return [{op: '>=', v: [0, 0, 0, '']}];
    if (s.startsWith('^')) {
      const m = s.slice(1).match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
      if (!m) throw Error('Invalid caret range: ' + s);
      const [maj, min, pat] = [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)];
      const low = parseSv(`${maj}.${min}.${pat}`) || [maj, min, pat, ''];
      let upper;
      if (maj > 0) upper = [maj + 1, 0, 0, '0'];
      else if (min > 0) upper = [0, min + 1, 0, '0'];
      else upper = [0, 0, pat + 1, '0'];
      return [{op: '>=', v: low}, {op: '<', v: upper}];
    }
    if (s.startsWith('~')) {
      const m = s.slice(1).match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
      if (!m) throw Error('Invalid tilde range: ' + s);
      const maj = Number(m[1]), hasMin = m[2] !== undefined, min = Number(m[2] ?? 0), pat = Number(m[3] ?? 0);
      const upper = hasMin ? [maj, min + 1, 0, '0'] : [maj + 1, 0, 0, '0'];
      return [{op: '>=', v: [maj, min, pat, '']}, {op: '<', v: upper}];
    }
    const opM = s.match(/^(>=|<=|>|<|=)?\s*(.+)$/);
    const op = opM[1] || '=';
    const rhs = opM[2].trim();
    if (/^\d+(?:\.[\dx*]+){0,2}$/i.test(rhs) && /[*x]/i.test(rhs) && op === '=') {
      const parts = rhs.split('.');
      const maj = Number(parts[0]);
      if (/^[x*]$/i.test(parts[1] || 'x')) return [{op: '>=', v: [maj, 0, 0, '']}, {op: '<', v: [maj + 1, 0, 0, '0']}];
      const min = Number(parts[1]);
      return [{op: '>=', v: [maj, min, 0, '']}, {op: '<', v: [maj, min + 1, 0, '0']}];
    }
    const v = parseSv(rhs);
    if (!v) throw Error('Invalid version in range comparator: ' + s);
    return [{op, v}];
  }

  function satisfiesRange(ver, rangeStr) {
    const clauses = rangeStr.split('||').map(c => c.trim()).filter(Boolean);
    if (!clauses.length) throw Error('Enter a SemVer range (e.g. ^1.2.0 || >=2.0.0 <3.0.0).');
    return clauses.some(clause => {
      const hyp = clause.match(/^([^\s]+)\s+-\s+([^\s]+)$/);
      const comps = hyp ? [{op: '>=', v: parseSv(hyp[1])}, {op: '<=', v: parseSv(hyp[2])}]
        : clause.split(/\s+/).flatMap(expandComparator);
      if (comps.some(c => !c.v)) throw Error('Invalid SemVer hyphen range: ' + clause);
      return comps.every(({op, v}) => {
        const c = cmpSv(ver, v);
        if (op === '=') return c === 0;
        if (op === '>') return c > 0;
        if (op === '>=') return c >= 0;
        if (op === '<') return c < 0;
        if (op === '<=') return c <= 0;
        return false;
      });
    });
  }

  function evalSemverRange(input, o = {}) {
    const rangeStr = String(o.other ?? '').trim() || String(o.range ?? '').trim();
    const candidates = String(input ?? '').split(/\r\n?|\n|,/).map(s => s.trim()).filter(Boolean);
    if (!candidates.length || !rangeStr) throw Error('Enter version(s) in Input and a SemVer range in the second box.');
    const matched = [], lines = [`Range: ${rangeStr}`, ''];
    for (const raw of candidates) {
      const v = parseSv(raw);
      if (!v) { lines.push(`INVALID  ${raw}`); continue; }
      const ok = satisfiesRange(v, rangeStr);
      if (ok) matched.push(raw);
      lines.push(`${ok ? 'MATCH  ' : 'NO     '}  ${raw}`);
    }
    const maxMatch = matched.length ? matched.sort((a, b) => cmpSv(parseSv(b), parseSv(a)))[0] : '(none)';
    lines.push('', `Matched: ${matched.length} / ${candidates.length} · Highest match: ${maxMatch}`);
    return lines.join('\n');
  }

  function jsonToSqlInsert(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter a JSON array of objects (or single JSON object).');
    let parsed;
    try { parsed = JSON.parse(raw); } catch { throw Error('Input must be valid JSON.'); }
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    if (!rows.length || rows.some(r => !r || typeof r !== 'object' || Array.isArray(r)))
      throw Error('Expected a non-empty JSON array of objects.');
    const tbl = (String(o.tableName || 'records').replace(/[^A-Za-z0-9_]/g, '') || 'records');
    const cols = [...new Set(rows.flatMap(r => Object.keys(r)))];
    if (!cols.length) throw Error('Objects contain no columns.');
    const safeId = c => '"' + c.replace(/"/g, '""') + '"';
    const sqlLit = v => {
      if (v === null || v === undefined) return 'NULL';
      if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
      if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
      const str = typeof v === 'object' ? JSON.stringify(v) : String(v);
      return "'" + str.replace(/'/g, "''") + "'";
    };
    const inferColType = col => {
      const vals = rows.map(r => r[col]).filter(v => v !== null && v !== undefined);
      if (!vals.length) return 'TEXT';
      if (vals.every(v => typeof v === 'boolean')) return 'BOOLEAN';
      if (vals.every(v => typeof v === 'number' && Number.isInteger(v))) return 'INTEGER';
      if (vals.every(v => typeof v === 'number')) return 'DOUBLE PRECISION';
      return 'TEXT';
    };
    const ddl = `CREATE TABLE ${safeId(tbl)} (\n` + cols.map(c => `  ${safeId(c)} ${inferColType(c)}`).join(',\n') + '\n);';
    const inserts = rows.slice(0, 1000).map(r =>
      `INSERT INTO ${safeId(tbl)} (${cols.map(safeId).join(', ')}) VALUES (${cols.map(c => sqlLit(r[c])).join(', ')});`
    );
    return ddl + '\n\n' + inserts.join('\n');
  }

  function inspectHar(input) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste a HTTP Archive (.har) JSON file.');
    let har;
    try { har = JSON.parse(raw); } catch { throw Error('HAR file must be valid JSON.'); }
    const entries = har?.log?.entries;
    if (!Array.isArray(entries)) throw Error('Missing log.entries array in HAR JSON.');
    let bytes = 0, insecure = 0, errors = 0;
    const statusBuckets = {}, mimeBuckets = {};
    const slow = [];
    for (const e of entries) {
      const st = Number(e.response?.status || 0);
      const bucket = st ? Math.floor(st / 100) + 'xx' : 'failed';
      statusBuckets[bucket] = (statusBuckets[bucket] || 0) + 1;
      if (st >= 400 || st === 0) errors++;
      const mime = String(e.response?.content?.mimeType || 'other').split(';')[0].trim() || 'other';
      mimeBuckets[mime] = (mimeBuckets[mime] || 0) + 1;
      const sz = Math.max(0, Number(e.response?.bodySize > 0 ? e.response.bodySize : e.response?.content?.size || 0));
      bytes += sz;
      const url = String(e.request?.url || '');
      if (url.startsWith('http://')) insecure++;
      slow.push({ms: Number(e.time || 0), method: e.request?.method || 'GET', st, url: url.slice(0, 100)});
    }
    slow.sort((a, b) => b.ms - a.ms);
    return [
      `Creator: ${har.log.creator?.name || 'unknown'} · Requests: ${entries.length} · Total size: ${(bytes / 1024).toFixed(1)} KiB`,
      `Status summary: ${JSON.stringify(statusBuckets)} · 4xx/5xx/failed: ${errors} · Plaintext http:// calls: ${insecure}`,
      `MIME types: ${JSON.stringify(mimeBuckets)}`,
      '',
      'Slowest requests (top 10):',
      ...slow.slice(0, 10).map((s, i) => `${i + 1}. ${s.ms.toFixed(0)} ms  [${s.st}] ${s.method} ${s.url}`)
    ].join('\n');
  }

  function flattenJson(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter JSON to flatten or unflatten.');
    let data;
    try { data = JSON.parse(raw); } catch { throw Error('Input must be valid JSON.'); }
    const sep = o.sep || '.';
    if (o.mode === 'Unflatten to nested JSON') {
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Unflatten expects a flat JSON object.');
      const root = {};
      for (const [flatKey, val] of Object.entries(data)) {
        const parts = [];
        for (const seg of flatKey.split(sep)) {
          const m = seg.match(/^([^\[]*)((?:\[\d+\])+)?$/);
          if (m && m[1]) parts.push(m[1]);
          if (m && m[2]) for (const idx of m[2].matchAll(/\[(\d+)\]/g)) parts.push(Number(idx[1]));
          else if (!m) parts.push(seg);
        }
        let cur = root;
        for (let i = 0; i < parts.length - 1; i++) {
          const k = parts[i], nextIsNum = typeof parts[i + 1] === 'number';
          if (cur[k] === undefined || typeof cur[k] !== 'object' || cur[k] === null) cur[k] = nextIsNum ? [] : {};
          cur = cur[k];
        }
        cur[parts[parts.length - 1]] = val;
      }
      return JSON.stringify(root, null, 2);
    }
    const out = {};
    const walk = (v, prefix) => {
      if (v === null || typeof v !== 'object') { out[prefix] = v; return; }
      if (Array.isArray(v)) {
        if (!v.length) { out[prefix] = []; return; }
        v.forEach((item, idx) => walk(item, `${prefix}[${idx}]`));
        return;
      }
      const keys = Object.keys(v);
      if (!keys.length) { out[prefix] = {}; return; }
      for (const k of keys) walk(v[k], prefix ? `${prefix}${sep}${k}` : k);
    };
    walk(data, '');
    return JSON.stringify(out, null, 2);
  }

  function hreflangTool(input, o = {}) {
    const lines = String(input ?? '').split(/\r\n?|\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) throw Error('Enter lines like "en https://example.com/" or "fr-CA https://example.com/fr-ca/".');
    const tags = [], warnings = [];
    const seen = new Set();
    let hasDefault = false;
    for (const line of lines) {
      const m = line.match(/^([A-Za-z0-9-]+)[\s,;]+(https?:\/\/\S+)$/);
      if (!m) throw Error('Each line must be "<hreflang> <https://url>": ' + line);
      const code = m[1], url = m[2];
      if (code.toLowerCase() === 'x-default') hasDefault = true;
      else if (!/^[a-z]{2,3}(?:-[A-Za-z]{4})?(?:-(?:[A-Z]{2}|\d{3}))?$/i.test(code))
        warnings.push(`WARN: Questionable hreflang BCP-47 code "${code}".`);
      if (seen.has(code.toLowerCase())) warnings.push(`WARN: Duplicate hreflang "${code}".`);
      seen.add(code.toLowerCase());
      const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      tags.push(`<link rel="alternate" hreflang="${esc(code)}" href="${esc(url)}" />`);
    }
    if (!hasDefault && o.mode !== 'Skip x-default check')
      warnings.push('INFO: Consider adding an "x-default" alternate fallback URL.');
    return tags.join('\n') + (warnings.length ? '\n\n' + warnings.join('\n') : '\n\nHreflang annotations valid (' + tags.length + ' tags).');
  }

  function rssTool(input, o = {}) {
    if (o.mode === 'Generate starter RSS 2.0 XML') {
      const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const title = esc(o.feedTitle || 'Toolveris Updates');
      const link = esc(o.feedUrl || 'https://example.com/');
      return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0">',
        '  <channel>',
        `    <title>${title}</title>`,
        `    <link>${link}</link>`,
        '    <description>Updates feed</description>',
        '    <item>',
        '      <title>First entry</title>',
        `      <link>${link}posts/1</link>`,
        `      <guid>${link}posts/1</guid>`,
        `      <pubDate>${new Date().toUTCString()}</pubDate>`,
        '    </item>',
        '  </channel>',
        '</rss>'
      ].join('\n');
    }
    const xml = String(input ?? '').trim();
    if (!xml) throw Error('Paste RSS 2.0 or Atom XML.');
    const isAtom = /<feed\b/i.test(xml);
    const items = xml.match(isAtom ? /<entry\b[\s\S]*?<\/entry>/gi : /<item\b[\s\S]*?<\/item>/gi) || [];
    const getTag = (block, tag) => {
      const m = block.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
      return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim() : '';
    };
    const chTitle = getTag(xml, 'title') || '(missing title)';
    const warnings = [];
    if (!items.length) warnings.push('INFO: Feed contains 0 <item> or <entry> records.');
    if (!isAtom && items.some(it => !getTag(it, 'guid'))) warnings.push('WARN: One or more RSS items are missing <guid>.');
    return [
      `Feed format: ${isAtom ? 'Atom 1.0' : /<rss\b/i.test(xml) ? 'RSS 2.0' : 'Unknown XML feed'}`,
      `Feed title: ${chTitle} · Items: ${items.length}`,
      ...items.slice(0, 15).map((it, idx) => `${idx + 1}. ${getTag(it, 'title') || '(untitled)'} — ${getTag(it, 'pubDate') || getTag(it, 'updated') || 'no date'}`),
      ...(warnings.length ? ['', ...warnings] : ['', 'Feed structure checks passed.'])
    ].join('\n');
  }

  function bitwiseCalc(_input, o = {}) {
    const parseIntVal = raw => {
      const s = String(raw ?? '0').trim();
      if (/^0x[0-9a-f]+$/i.test(s) || /^0b[01]+$/i.test(s) || /^0o[0-7]+$/i.test(s) || /^-?\d+$/.test(s))
        return Number(BigInt.asUintN(32, BigInt(s)));
      throw Error('Enter decimal, 0x hex, 0b binary, or 0o octal integer: ' + s);
    };
    const a = parseIntVal(o.valA ?? '42');
    const b = parseIntVal(o.valB ?? '15');
    const op = o.mode || 'AND (A & B)';
    let res;
    if (op === 'AND (A & B)') res = (a & b) >>> 0;
    else if (op === 'OR (A | B)') res = (a | b) >>> 0;
    else if (op === 'XOR (A ^ B)') res = (a ^ b) >>> 0;
    else if (op === 'NOT (~A)') res = (~a) >>> 0;
    else if (op === 'Left shift (A << B)') res = (a << (b & 31)) >>> 0;
    else if (op === 'Right shift (A >>> B)') res = (a >>> (b & 31)) >>> 0;
    else throw Error('Select a bitwise operator.');
    const pop = res.toString(2).replace(/0/g, '').length;
    const bin = res.toString(2).padStart(32, '0').replace(/(.{4})/g, '$1 ').trim();
    return [
      `Operation: ${op} (32-bit unsigned)`,
      `Decimal (unsigned): ${res} (signed 32-bit: ${res | 0})`,
      `Hexadecimal: 0x${res.toString(16).toUpperCase().padStart(8, '0')}`,
      `Octal: 0o${res.toString(8)}`,
      `Binary: ${bin}`,
      `Set bits (popcount): ${pop}`
    ].join('\n');
  }

  function interpolateCalc(_input, o = {}) {
    const mode = o.mode || 'Linear & Smoothstep';
    const a = Number(o.a ?? 0), b = Number(o.b ?? 100), t = Number(o.t ?? 0.5);
    const inMin = Number(o.inMin ?? 0), inMax = Number(o.inMax ?? 10), val = Number(o.val ?? 5);
    if (![a, b, t, inMin, inMax, val].every(Number.isFinite)) throw Error('All numeric parameters must be finite.');
    if (mode === 'Map range [inMin, inMax] → [a, b]') {
      if (inMax === inMin) throw Error('Input min and max cannot be equal.');
      const frac = (val - inMin) / (inMax - inMin);
      const cFrac = Math.max(0, Math.min(1, frac));
      return [
        `Normalized t: ${frac.toFixed(6)} (clamped: ${cFrac.toFixed(6)})`,
        `Mapped value (unclamped): ${(a + (b - a) * frac).toFixed(6)}`,
        `Mapped value (clamped): ${(a + (b - a) * cFrac).toFixed(6)}`
      ].join('\n');
    }
    const ct = Math.max(0, Math.min(1, t));
    const lerp = a + (b - a) * t;
    const smooth = a + (b - a) * (ct * ct * (3 - 2 * ct));
    const smoother = a + (b - a) * (ct * ct * ct * (ct * (ct * 6 - 15) + 10));
    return [
      `Range: [${a}, ${b}] at t = ${t}`,
      `Linear lerp: ${lerp.toFixed(6)}`,
      `Clamped smoothstep: ${smooth.toFixed(6)}`,
      `Clamped smootherstep (quintic): ${smoother.toFixed(6)}`
    ].join('\n');
  }

  function crc32WithPoly(bytes, poly) {
    let crc = 0xffffffff;
    for (const b of bytes) {
      crc ^= b;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? poly : 0);
    }
    return (~crc) >>> 0;
  }

  function crcCalc(input, o = {}) {
    const raw = String(input ?? '');
    if (!raw) throw Error('Enter UTF-8 text or hexadecimal byte string.');
    let bytes;
    if (o.mode === 'Hex bytes') {
      const clean = raw.replace(/\s+/g, '');
      if (clean.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(clean)) throw Error('Enter even-length hex bytes (e.g. 31323334).');
      bytes = new Uint8Array(clean.length / 2);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    } else {
      bytes = utf8.encode(raw);
    }
    const crc32 = crc32WithPoly(bytes, 0xedb88320);
    const crc32c = crc32WithPoly(bytes, 0x82f63b78);
    let modbus = 0xffff;
    for (const b of bytes) {
      modbus ^= b;
      for (let i = 0; i < 8; i++) modbus = (modbus >>> 1) ^ (modbus & 1 ? 0xa001 : 0);
    }
    let ccitt = 0xffff;
    for (const b of bytes) {
      ccitt ^= b << 8;
      for (let i = 0; i < 8; i++) ccitt = ccitt & 0x8000 ? ((ccitt << 1) ^ 0x1021) & 0xffff : (ccitt << 1) & 0xffff;
    }
    return [
      `Bytes hashed: ${bytes.length}`,
      `CRC-32 (IEEE 802.3):   0x${crc32.toString(16).toUpperCase().padStart(8, '0')} (${crc32})`,
      `CRC-32C (Castagnoli):  0x${crc32c.toString(16).toUpperCase().padStart(8, '0')} (${crc32c})`,
      `CRC-16/MODBUS:         0x${modbus.toString(16).toUpperCase().padStart(4, '0')} (${modbus})`,
      `CRC-16/CCITT-FALSE:    0x${ccitt.toString(16).toUpperCase().padStart(4, '0')} (${ccitt})`
    ].join('\n');
  }

  function prorateBilling(_input, o = {}) {
    const oldPrice = Number(o.oldPrice ?? 29);
    const newPrice = Number(o.newPrice ?? 99);
    const totalDays = Number(o.totalDays ?? 30);
    const remDays = Number(o.remDays ?? 18);
    if (![oldPrice, newPrice, totalDays, remDays].every(Number.isFinite) || oldPrice < 0 || newPrice < 0 || totalDays <= 0 || remDays < 0 || remDays > totalDays)
      throw Error('Require prices >= 0, totalDays > 0, and 0 <= remDays <= totalDays.');
    const ratio = remDays / totalDays;
    const credit = oldPrice * ratio;
    const newCharge = newPrice * ratio;
    const net = newCharge - credit;
    return [
      `Cycle proration fraction: ${(ratio * 100).toFixed(2)}% (${remDays} / ${totalDays} days left)`,
      `Unused current-plan credit: -${credit.toFixed(2)}`,
      `New-plan prorated charge:   +${newCharge.toFixed(2)}`,
      `Net invoice adjustment:     ${net >= 0 ? '+' : ''}${net.toFixed(2)} (${net >= 0 ? 'charge due' : 'account credit'})`,
      `Annualized change:          ${((newPrice - oldPrice) * (365 / totalDays)).toFixed(2)} / year equiv`
    ].join('\n');
  }

  function sanitizeText(input, o = {}) {
    const s = String(input ?? '');
    if (!s) throw Error('Enter text to clean and sanitize.');
    const mode = o.mode || 'All safe normalizations';
    let out = s;
    const stripZeroWidth = x => x.replace(/[\u200B-\u200D\uFEFF\u00AD\u2060]/g, '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
    const straighten = x => x.replace(/[\u2018\u2019\u201A]/g, "'").replace(/[\u201C\u201D\u201E]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u00A0/g, ' ');
    if (mode === 'Strip zero-width & control chars') out = stripZeroWidth(out);
    else if (mode === 'Straighten smart quotes & dashes') out = straighten(out);
    else if (mode === 'Strip accents / diacritics') out = out.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
    else if (mode === 'Collapse spaces & blank lines') out = out.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').split('\n').map(l => l.trim()).join('\n').trim();
    else {
      out = straighten(stripZeroWidth(out)).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').split('\n').map(l => l.trim()).join('\n').trim();
    }
    return out;
  }

  function renderTemplate(input, o = {}) {
    const tpl = String(input ?? '');
    if (!tpl) throw Error('Enter a template with {{variable}} placeholders.');
    let ctx;
    try { ctx = JSON.parse(String(o.other ?? '').trim() || '{}'); }
    catch { throw Error('Template context (second field) must be valid JSON.'); }
    const esc = v => o.mode === 'HTML-escape values'
      ? String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      : String(v);
    const lookup = path => {
      let cur = ctx;
      for (const p of path.split('.')) {
        if (cur === null || cur === undefined || typeof cur !== 'object' || !Object.hasOwn(cur, p)) return undefined;
        cur = cur[p];
      }
      return cur;
    };
    return tpl.replace(/\{\{\s*([A-Za-z0-9_.]+)(?:\|([^}]*))?\s*\}\}/g, (_, key, defVal) => {
      const val = lookup(key);
      if (val === undefined || val === null) {
        if (defVal !== undefined) return esc(defVal);
        throw Error('Missing template variable: ' + key);
      }
      return esc(typeof val === 'object' ? JSON.stringify(val) : val);
    });
  }

  const handlers = {
    'dev.semver_range': evalSemverRange,
    'dev.sql_insert': jsonToSqlInsert,
    'dev.har': inspectHar,
    'dev.json_flatten': flattenJson,
    'web.hreflang': hreflangTool,
    'web.rss': rssTool,
    'math.bitwise': bitwiseCalc,
    'math.interpolate': interpolateCalc,
    'eng.crc': crcCalc,
    'business.prorate': prorateBilling,
    'text.sanitize': sanitizeText,
    'text.template': renderTemplate
  };
  return {handlers, satisfiesRange, parseSv};
})();
if (typeof module !== 'undefined') module.exports = batch10b;
