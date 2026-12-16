'use strict';

const extraTools = (() => {
  const utf8 = new TextEncoder();
  const utf8Decode = new TextDecoder('utf-8', {fatal: false});
  const shared = typeof module !== 'undefined' ? require('./media.js') : media;
  const {crc32} = shared;

  const MAX_FILE_BYTES = 64 * 1024 * 1024;
  const MAX_ZIP_BYTES = 48 * 1024 * 1024;
  const MAX_ZIP_ENTRIES = 2000;
  const MAX_ZIP_UNCOMPRESSED = 256 * 1024 * 1024;

  function toDosDateTime(ms) {
    const d = new Date(Number.isFinite(ms) ? ms : 0);
    const year = Math.max(1980, Math.min(2107, d.getFullYear()));
    const dosTime = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() >> 1) & 31);
    const dosDate = (((year - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
    return {dosTime, dosDate};
  }

  function safeZipPath(name, seen) {
    const cleaned = String(name || 'file')
      .replace(/[\x00-\x1f\x7f]/g, '')
      .replace(/\\/g, '/')
      .split('/')
      .filter(seg => seg && seg !== '.' && seg !== '..')
      .join('/') || 'file';
    let candidate = cleaned, n = 2;
    while (seen.has(candidate)) {
      const dot = cleaned.lastIndexOf('.');
      const slash = cleaned.lastIndexOf('/');
      candidate = dot > slash ? cleaned.slice(0, dot) + ' (' + n + ')' + cleaned.slice(dot) : cleaned + ' (' + n + ')';
      n++;
    }
    seen.add(candidate);
    return candidate;
  }

  async function deflateRaw(bytes) {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    writer.write(bytes);
    writer.close();
    return new Uint8Array(await new Response(cs.readable).arrayBuffer());
  }

  async function inflateRawBounded(bytes, maxOut) {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close().catch(() => {});
    const reader = ds.readable.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxOut) {
        await reader.cancel().catch(() => {});
        throw Error('Decompressed entry exceeds safe memory limit.');
      }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) { out.set(c, offset); offset += c.length; }
    return out;
  }

  async function checksum(file, o = {}) {
    if (!file || typeof file.size !== 'number' || typeof file.arrayBuffer !== 'function')
      throw Error('Choose a file to hash.');
    if (file.size > MAX_FILE_BYTES) throw Error('Choose a file up to 64 MiB.');
    const algo = o.mode || 'SHA-256';
    if (!['SHA-256', 'SHA-384', 'SHA-512'].includes(algo)) throw Error('Select a SHA algorithm.');
    o.check?.();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const digest = await crypto.subtle.digest(algo, bytes);
    const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    const lines = [
      'File: ' + (file.name || '(unnamed)'),
      'Size: ' + bytes.length.toLocaleString('en-US') + ' bytes',
      'Algorithm: ' + algo,
      algo + ': ' + hex
    ];
    const expectedRaw = (o.expected || '').replace(/\s+/g, '').toLowerCase();
    if (expectedRaw) {
      const wantLen = algo === 'SHA-256' ? 64 : algo === 'SHA-384' ? 96 : 128;
      if (!new RegExp('^[0-9a-f]{' + wantLen + '}$').test(expectedRaw))
        throw Error('Expected ' + algo + ' digest must be ' + wantLen + ' hexadecimal characters.');
      lines.push('Verification: ' + (expectedRaw === hex ? 'Match' : 'Mismatch'));
    }
    return lines.join('\n');
  }

  async function createZip(files, o = {}) {
    if (!Array.isArray(files) || !files.length || files.length > 24)
      throw Error('Choose 1 to 24 files.');
    const totalInput = files.reduce((sum, f) => sum + (f?.size || 0), 0);
    if (totalInput > MAX_ZIP_BYTES) throw Error('Selection exceeds 48 MiB.');
    const useDeflate = (o.mode || 'Deflate') === 'Deflate';
    const seen = new Set();
    const localParts = [], centralParts = [], details = [];
    let offset = 0, centralSize = 0, totalOut = 0;

    for (const file of files) {
      o.check?.();
      const raw = new Uint8Array(await file.arrayBuffer());
      const crc = crc32(raw);
      const name = safeZipPath(file.name, seen);
      const nameBytes = utf8.encode(name);
      let payload = raw, method = 0;
      if (useDeflate && raw.length > 0) {
        const deflated = await deflateRaw(raw);
        if (deflated.length < raw.length) { payload = deflated; method = 8; }
      }
      totalOut += payload.length;
      const {dosTime, dosDate} = toDosDateTime(file.lastModified);

      const local = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, method, true);
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, payload.length, true);
      lv.setUint32(22, raw.length, true);
      lv.setUint16(26, nameBytes.length, true);
      local.set(nameBytes, 30);

      const central = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, method, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, payload.length, true);
      cv.setUint32(24, raw.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      central.set(nameBytes, 46);

      localParts.push(local, payload);
      centralParts.push(central);
      offset += local.length + payload.length;
      centralSize += central.length;
      details.push(name + ' · ' + raw.length.toLocaleString('en-US') + ' B → ' +
        payload.length.toLocaleString('en-US') + ' B (' + (method === 8 ? 'Deflate' : 'Store') + ')');
    }

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);

    const blob = new Blob([...localParts, ...centralParts, eocd], {type: 'application/zip'});
    return {
      blob,
      name: 'archive.zip',
      details,
      summary: files.length + (files.length === 1 ? ' file' : ' files') + ' · ' +
        Math.ceil(totalInput / 1024) + ' KiB → ' + Math.ceil(blob.size / 1024) + ' KiB'
    };
  }

  function hasUnsafeZipPath(name) {
    if (/[\x00-\x1f\x7f]/.test(name) || name.startsWith('/') || name.includes('\\') || /^[A-Za-z]:/.test(name))
      return true;
    return name.split('/').some(seg => seg === '..');
  }

  async function inspectZip(file, o = {}) {
    if (!file || !file.size || file.size > MAX_ZIP_BYTES) throw Error('Choose a ZIP archive up to 48 MiB.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocdPos = -1;
    const minPos = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minPos; i--) {
      if (dv.getUint32(i, true) === 0x06054b50 && i + 22 + dv.getUint16(i + 20, true) === bytes.length) {
        eocdPos = i; break;
      }
    }
    if (eocdPos < 0) throw Error('Choose a valid ZIP archive (End of Central Directory not found).');
    const disk = dv.getUint16(eocdPos + 4, true);
    const cdDisk = dv.getUint16(eocdPos + 6, true);
    const entries = dv.getUint16(eocdPos + 10, true);
    const cdSize = dv.getUint32(eocdPos + 12, true);
    const cdOffset = dv.getUint32(eocdPos + 16, true);
    if (disk !== 0 || cdDisk !== 0 || entries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff)
      throw Error('Multi-disk and Zip64 archives are unsupported.');
    if (entries > MAX_ZIP_ENTRIES) throw Error('Archive exceeds 2,000 entries.');
    if (cdOffset + cdSize > eocdPos) throw Error('Corrupt ZIP central directory bounds.');

    const verifyCrc = (o.mode || 'Inspect & verify CRC') === 'Inspect & verify CRC';
    const report = [];
    const warnings = [];
    let pos = cdOffset, totalRaw = 0, totalComp = 0;

    for (let i = 0; i < entries; i++) {
      o.check?.();
      if (pos + 46 > cdOffset + cdSize || dv.getUint32(pos, true) !== 0x02014b50)
        throw Error('Corrupt ZIP central directory entry.');
      const flags = dv.getUint16(pos + 8, true);
      const method = dv.getUint16(pos + 10, true);
      const crc = dv.getUint32(pos + 16, true);
      const compSize = dv.getUint32(pos + 20, true);
      const rawSize = dv.getUint32(pos + 24, true);
      const nameLen = dv.getUint16(pos + 28, true);
      const extraLen = dv.getUint16(pos + 30, true);
      const commentLen = dv.getUint16(pos + 32, true);
      const localOffset = dv.getUint32(pos + 42, true);
      if (pos + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize)
        throw Error('Truncated ZIP directory metadata.');
      const nameBytes = bytes.subarray(pos + 46, pos + 46 + nameLen);
      const name = utf8Decode.decode(nameBytes);
      pos += 46 + nameLen + extraLen + commentLen;

      totalRaw += rawSize;
      totalComp += compSize;
      if (totalRaw > MAX_ZIP_UNCOMPRESSED)
        throw Error('Uncompressed archive size exceeds 256 MiB safety limit.');
      const unsafe = hasUnsafeZipPath(name);
      if (unsafe) warnings.push('Unsafe path: ' + name);
      if (compSize > 0 && rawSize / compSize > 100 && rawSize > 1048576)
        warnings.push('High expansion ratio (>100:1): ' + name);

      let status = unsafe ? 'UNSAFE PATH' : 'Listed';
      if (flags & 0x01) {
        status = 'Encrypted (not verified)';
      } else if (verifyCrc && !name.endsWith('/')) {
        if (localOffset + 30 > cdOffset || dv.getUint32(localOffset, true) !== 0x04034b50)
          throw Error('Corrupt local file header for ' + name);
        const lNameLen = dv.getUint16(localOffset + 26, true);
        const lExtraLen = dv.getUint16(localOffset + 28, true);
        const dataStart = localOffset + 30 + lNameLen + lExtraLen;
        if (dataStart + compSize > cdOffset) throw Error('Truncated entry payload for ' + name);
        const payload = bytes.subarray(dataStart, dataStart + compSize);
        if (method === 0) {
          if (payload.length !== rawSize) status = 'Size mismatch';
          else status = crc32(payload) === crc ? 'CRC OK' : 'CRC MISMATCH';
        } else if (method === 8) {
          try {
            const out = await inflateRawBounded(payload, Math.min(MAX_ZIP_UNCOMPRESSED, rawSize + 65536));
            if (out.length !== rawSize) status = 'Size mismatch';
            else status = crc32(out) === crc ? 'CRC OK' : 'CRC MISMATCH';
          } catch (err) {
            status = 'Decompress error: ' + err.message;
          }
        } else {
          status = 'Unsupported method ' + method;
        }
      }
      report.push(name + ' | ' + rawSize + ' B (compressed ' + compSize + ' B) | ' + status);
    }

    const head = [
      'Archive: ' + (file.name || 'archive.zip') + ' (' + bytes.length.toLocaleString('en-US') + ' bytes)',
      'Entries: ' + entries + ' · Total uncompressed: ' + totalRaw.toLocaleString('en-US') +
        ' B · Compressed: ' + totalComp.toLocaleString('en-US') + ' B'
    ];
    if (warnings.length) head.push('Warnings: ' + warnings.join('; '));
    return [...head, '', ...report].join('\n');
  }

  const entities = {amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' '};
  const decodeEntities = s => s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (m, code) => {
    const lower = code.toLowerCase();
    if (entities[lower]) return entities[lower];
    if (lower.startsWith('#x')) {
      const cp = parseInt(lower.slice(2), 16);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    if (lower.startsWith('#')) {
      const cp = parseInt(lower.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return m;
  });

  function parseAttrs(raw) {
    const attrs = {};
    const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m;
    while ((m = re.exec(raw))) {
      const key = m[1].toLowerCase();
      if (!Object.hasOwn(attrs, key)) attrs[key] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
    }
    return attrs;
  }

  function inspectHTML(html, o = {}) {
    if (typeof html !== 'string' || !html.trim()) throw Error('Paste or load HTML to inspect.');
    if (utf8.encode(html).length > 1048576) throw Error('HTML input exceeds 1 MiB.');
    let base = null;
    if (o.baseUrl && o.baseUrl.trim()) {
      try {
        base = new URL(o.baseUrl.trim());
      } catch {
        throw Error('Enter a valid base URL (e.g. https://example.com/page).');
      }
      if (!['http:', 'https:'].includes(base.protocol)) throw Error('Base URL must use http or https.');
    }
    const clean = html
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');

    let lang = '';
    const titles = [], headings = [], canonicals = [], images = [], links = [], warnings = [];
    let description = '', robots = '';

    const htmlTag = clean.match(/<html\b([^>]*)>/i);
    if (htmlTag) lang = parseAttrs(htmlTag[1]).lang || '';

    for (const m of clean.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi))
      titles.push(decodeEntities(m[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim());

    for (const m of clean.matchAll(/<meta\b([^>]*)>/gi)) {
      const a = parseAttrs(m[1]);
      const name = (a.name || a.property || '').toLowerCase();
      if (name === 'description' && !description) description = a.content || '';
      if (name === 'robots' && !robots) robots = a.content || '';
    }

    for (const m of clean.matchAll(/<link\b([^>]*)>/gi)) {
      const a = parseAttrs(m[1]);
      const rels = (a.rel || '').toLowerCase().split(/\s+/);
      if (rels.includes('canonical')) canonicals.push(a.href ?? '');
    }

    for (const m of clean.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi))
      headings.push({level: m[1].toUpperCase(), text: decodeEntities(m[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()});

    let missingAlt = 0, emptyAlt = 0;
    for (const m of clean.matchAll(/<img\b([^>]*)>/gi)) {
      const a = parseAttrs(m[1]);
      if (!Object.hasOwn(a, 'alt')) missingAlt++;
      else if (a.alt === '') emptyAlt++;
      images.push({src: a.src || '', hasAlt: Object.hasOwn(a, 'alt'), alt: a.alt ?? null});
    }

    let jsLinks = 0, emptyLinks = 0;
    for (const m of clean.matchAll(/<a\b([^>]*)>/gi)) {
      const a = parseAttrs(m[1]);
      const href = (a.href ?? '').trim();
      if (!href) emptyLinks++;
      else if (/^javascript:/i.test(href)) jsLinks++;
      let resolved = href;
      if (base && href && !/^javascript:/i.test(href)) {
        try { resolved = new URL(href, base).href; } catch { /* keep raw */ }
      }
      links.push({href, resolved});
    }

    if (!titles.length) warnings.push('Missing <title> element.');
    else if (titles.length > 1) warnings.push('Multiple <title> elements (' + titles.length + ').');
    if (!description) warnings.push('Missing meta description.');
    if (!lang) warnings.push('Missing <html lang> attribute.');
    const h1Count = headings.filter(h => h.level === 'H1').length;
    if (h1Count === 0) warnings.push('Missing <h1> heading.');
    else if (h1Count > 1) warnings.push('Multiple <h1> headings (' + h1Count + ').');
    if (missingAlt) warnings.push(missingAlt + ' <img> element(s) missing alt attribute.');
    if (canonicals.length > 1) warnings.push('Multiple canonical links (' + canonicals.length + ').');
    if (jsLinks) warnings.push(jsLinks + ' javascript: link(s) found.');

    const resolvedCanonicals = canonicals.map(raw => {
      if (!raw) return {raw, resolved: null, note: 'Empty canonical href'};
      if (/^https?:\/\//i.test(raw)) return {raw, resolved: raw};
      if (!base) {
        warnings.push('Relative canonical "' + raw + '" requires a base URL to resolve.');
        return {raw, resolved: null, note: 'Relative canonical without base URL'};
      }
      try { return {raw, resolved: new URL(raw, base).href}; }
      catch { return {raw, resolved: null, note: 'Invalid canonical URL'}; }
    });

    if (o.mode === 'JSON report') {
      return JSON.stringify({
        offlineAnalysisOnly: true,
        baseUrl: base ? base.href : null,
        lang: lang || null,
        titles,
        description: description || null,
        robots: robots || null,
        canonicals: resolvedCanonicals,
        headings,
        images: {total: images.length, missingAlt, emptyAlt},
        links: {total: links.length, emptyLinks, javascriptLinks: jsLinks, sample: links.slice(0, 25)},
        warnings
      }, null, 2);
    }

    const lines = [
      'Offline HTML audit (no network requests, scripts ignored)',
      'Language: ' + (lang || '(none)'),
      'Title (' + titles.length + '): ' + (titles[0] || '(missing)'),
      'Meta description: ' + (description || '(missing)'),
      'Robots directive: ' + (robots || '(none)'),
      'Canonical: ' + (resolvedCanonicals.length ? resolvedCanonicals.map(c => c.resolved || c.raw + ' (' + c.note + ')').join(', ') : '(none)'),
      'Headings (' + headings.length + '): ' + (headings.slice(0, 12).map(h => h.level + ': ' + (h.text || '(empty)')).join(' | ') || '(none)'),
      'Images: ' + images.length + ' total (' + missingAlt + ' missing alt, ' + emptyAlt + ' empty alt="")',
      'Links: ' + links.length + ' total (' + emptyLinks + ' empty, ' + jsLinks + ' javascript:)'
    ];
    if (warnings.length) lines.push('', 'Findings:', ...warnings.map(w => '- ' + w));
    return lines.join('\n');
  }

  function detectDelimiter(text) {
    let firstLine = '', inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if ((ch === '\n' || ch === '\r') && !inQuotes) break;
      else if (!inQuotes) firstLine += ch;
    }
    const candidates = [',', ';', '\t'];
    let best = ',', bestCount = -1;
    for (const d of candidates) {
      const count = firstLine.split(d).length - 1;
      if (count > bestCount) { bestCount = count; best = d; }
    }
    return best;
  }

  function parseCSV(text, delimiter) {
    const clean = text.replace(/^\uFEFF/, '');
    const sep = delimiter || detectDelimiter(clean);
    const rows = [];
    let row = [], cell = '', inQuotes = false;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"') {
          if (clean[i + 1] === '"') { cell += '"'; i++; }
          else inQuotes = false;
        } else cell += ch;
      } else if (ch === '"') {
        if (cell.length) throw Error('Unexpected quote inside unquoted CSV field.');
        inQuotes = true;
      } else if (ch === sep) {
        row.push(cell); cell = '';
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && clean[i + 1] === '\n') i++;
        row.push(cell); rows.push(row);
        row = []; cell = '';
      } else cell += ch;
    }
    if (inQuotes) throw Error('Unclosed quoted field in CSV input.');
    if (cell.length || row.length) { row.push(cell); rows.push(row); }
    return {rows, sep};
  }

  function csvTool(input, o = {}) {
    if (typeof input !== 'string' || !input.trim()) throw Error('Paste CSV or JSON data.');
    if (utf8.encode(input).length > 524288) throw Error('Input exceeds 512 KiB.');
    const mode = o.mode || 'CSV to JSON';
    const delimMap = {'Comma (,)': ',', 'Semicolon (;)': ';', 'Tab': '\t'};
    const sepChoice = delimMap[o.delimiter] || null;
    const escapeFormulas = o.formulas === 'Escape leading =+-@';

    const formatCell = (value, sep) => {
      let s = value == null ? '' : String(value);
      if (escapeFormulas && /^[=+\-@]/.test(s)) s = "'" + s;
      return (s.includes(sep) || s.includes('"') || s.includes('\n') || s.includes('\r'))
        ? '"' + s.replace(/"/g, '""') + '"' : s;
    };

    if (mode === 'JSON to CSV') {
      const parsed = JSON.parse(input);
      if (!Array.isArray(parsed) || !parsed.length) throw Error('Enter a non-empty JSON array of objects or rows.');
      const sep = sepChoice || ',';
      if (Array.isArray(parsed[0])) {
        return parsed.map(r => {
          if (!Array.isArray(r)) throw Error('Mixed array rows are unsupported.');
          return r.map(v => formatCell(v, sep)).join(sep);
        }).join('\n');
      }
      const headers = [], seen = new Set();
      for (const item of parsed) {
        if (!item || typeof item !== 'object' || Array.isArray(item))
          throw Error('JSON array must contain plain objects.');
        for (const k of Object.keys(item)) if (!seen.has(k)) { seen.add(k); headers.push(k); }
      }
      return [
        headers.map(h => formatCell(h, sep)).join(sep),
        ...parsed.map(obj => headers.map(h => formatCell(obj[h], sep)).join(sep))
      ].join('\n');
    }

    const {rows, sep} = parseCSV(input, sepChoice);
    if (!rows.length) throw Error('No CSV rows found.');
    const headerRow = rows[0];
    const used = new Map();
    const headers = headerRow.map((h, idx) => {
      const base = h.trim() || 'column_' + (idx + 1);
      const count = (used.get(base) || 0) + 1;
      used.set(base, count);
      return count === 1 ? base : base + ' (' + count + ')';
    });

    if (mode === 'Inspect & format CSV') {
      const ragged = rows.filter(r => r.length !== headerRow.length).length;
      const outSep = sepChoice || sep;
      return [
        '# Rows: ' + (rows.length - 1) + ' data (' + rows.length + ' total) · Columns: ' +
          headerRow.length + (ragged ? ' · Ragged rows: ' + ragged : ''),
        ...rows.map(r => r.map(c => formatCell(c, outSep)).join(outSep))
      ].join('\n');
    }

    const records = rows.slice(1).map(r => {
      const obj = {};
      for (let i = 0; i < headers.length; i++) obj[headers[i]] = r[i] ?? '';
      return obj;
    });
    return JSON.stringify(records, null, 2);
  }

  const handlers = {
    'files.checksum': checksum,
    'archive.zip': createZip,
    'archive.inspect': inspectZip,
    'web.inspect': inspectHTML,
    'data.csv': csvTool
  };
  return {handlers, inspectHTML, parseCSV, safeZipPath};
})();
if (typeof module !== 'undefined') module.exports = extraTools;
