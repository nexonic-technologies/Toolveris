'use strict';

const batch7a = (() => {
  const utf8 = new TextEncoder();
  const utf8Decode = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
  const sharedMedia = typeof module !== 'undefined' ? require('./media.js') : media;
  const util = typeof module !== 'undefined' ? require('./utilities.js') : utilities;

  async function watermarkImage(file, o = {}) {
    const label = String(o.text || '').trim();
    if (!label) throw Error('Enter watermark text.');
    if (label.length > 120) throw Error('Watermark text must be up to 120 characters.');
    const opacity = Number.isInteger(o.opacity) ? o.opacity : 35;
    const fontSize = Number.isInteger(o.fontSize) ? o.fontSize : 32;
    if (opacity < 5 || opacity > 100) throw Error('Opacity must be 5% to 100%.');
    if (fontSize < 10 || fontSize > 200) throw Error('Font size must be 10 to 200 px.');

    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const ctx = sharedMedia.surface(w, h, false);
      ctx.drawImage(bitmap, 0, 0);
      ctx.save();
      ctx.globalAlpha = opacity / 100;
      ctx.fillStyle = o.color || '#172640';
      ctx.font = 'bold ' + fontSize + 'px sans-serif';
      const pos = o.mode || 'Bottom right';
      if (pos === 'Tiled') {
        const stepX = Math.max(120, Math.ceil(ctx.measureText(label).width) + 80);
        const stepY = Math.max(90, fontSize * 3);
        ctx.translate(w / 2, h / 2);
        ctx.rotate(-Math.PI / 6);
        const diag = Math.hypot(w, h);
        for (let y = -diag; y <= diag; y += stepY) {
          for (let x = -diag; x <= diag; x += stepX) ctx.fillText(label, x, y);
        }
      } else if (pos === 'Center') {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, w / 2, h / 2, w - 32);
      } else {
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText(label, w - 20, h - 18, w - 40);
      }
      ctx.restore();
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {canvas: ctx.canvas, blob, name: 'watermarked.png', summary: w + ' × ' + h + ' px · ' + pos};
    } finally { bitmap.close(); }
  }

  async function borderImage(file, o = {}) {
    const pad = Number.isInteger(o.padding) ? o.padding : 24;
    const radius = Number.isInteger(o.radius) ? o.radius : 0;
    if (pad < 0 || pad > 512) throw Error('Padding must be 0 to 512 px.');
    if (radius < 0 || radius > 512) throw Error('Corner radius must be 0 to 512 px.');

    const {bitmap} = await sharedMedia.decode(file);
    try {
      const W = bitmap.width + pad * 2, H = bitmap.height + pad * 2;
      sharedMedia.fitImage(W, H, 8192, 8192);
      const ctx = sharedMedia.surface(W, H, false);
      if (o.mode !== 'Transparent') {
        ctx.fillStyle = o.bgColor || '#ffffff';
        ctx.fillRect(0, 0, W, H);
      }
      if (radius > 0) {
        const r = Math.min(radius, bitmap.width / 2, bitmap.height / 2);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pad + r, pad);
        ctx.arcTo(pad + bitmap.width, pad, pad + bitmap.width, pad + bitmap.height, r);
        ctx.arcTo(pad + bitmap.width, pad + bitmap.height, pad, pad + bitmap.height, r);
        ctx.arcTo(pad, pad + bitmap.height, pad, pad, r);
        ctx.arcTo(pad, pad, pad + bitmap.width, pad, r);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(bitmap, pad, pad);
        ctx.restore();
      } else {
        ctx.drawImage(bitmap, pad, pad);
      }
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {canvas: ctx.canvas, blob, name: 'framed.png', summary: bitmap.width + '×' + bitmap.height + ' → ' + W + '×' + H + ' px'};
    } finally { bitmap.close(); }
  }

  // ISO/IEC 15417 Code 128 patterns (codes 0..106)
  const C128 = [
    '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
    '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
    '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
    '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
    '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
    '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
    '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
    '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
    '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
    '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
    '114131','311141','411131','211412','211214','211232','2331112'
  ];

  function encodeCode128(text) {
    const str = String(text ?? '');
    if (!str.length || str.length > 64) throw Error('Enter 1 to 64 printable ASCII characters.');
    const codes = [104]; // Start B
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c < 32 || c > 126) throw Error('Code 128B supports printable ASCII characters (32–126) only.');
      codes.push(c - 32);
    }
    let checksum = codes[0];
    for (let i = 1; i < codes.length; i++) checksum += codes[i] * i;
    codes.push(checksum % 103, 106); // Check digit + Stop
    const bars = [];
    for (const code of codes) {
      const pat = C128[code];
      for (let i = 0; i < pat.length; i++) bars.push({on: i % 2 === 0, w: Number(pat[i])});
    }
    return {bars, checkDigit: checksum % 103, totalModules: bars.reduce((s, b) => s + b.w, 0)};
  }

  async function generateBarcode(input) {
    const str = String(input ?? '').trim();
    const {bars, checkDigit, totalModules} = encodeCode128(str);
    const scale = 3, quiet = 10, barH = 90, padY = 14;
    const width = (totalModules + quiet * 2) * scale;
    const height = barH + padY * 2 + 24;
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#172640';
    let x = quiet * scale;
    for (const b of bars) {
      if (b.on) ctx.fillRect(x, padY, b.w * scale, barH);
      x += b.w * scale;
    }
    ctx.font = '15px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(str, width / 2, padY + barH + 18);
    const blob = await new Promise(done => canvas.toBlob(done, 'image/png'));
    return {
      canvas,
      blob,
      name: 'barcode.png',
      details: ['Code 128B · ' + totalModules + ' modules · Check digit: ' + checkDigit],
      summary: 'Code 128B · ' + width + '×' + height + ' px'
    };
  }

  function boxShadow(_input, o = {}) {
    const x = Number.isFinite(o.x) ? o.x : 0;
    const y = Number.isFinite(o.y) ? o.y : 12;
    const blur = Number.isFinite(o.blur) ? o.blur : 28;
    const spread = Number.isFinite(o.spread) ? o.spread : -4;
    if (blur < 0 || blur > 200 || Math.abs(x) > 200 || Math.abs(y) > 200 || Math.abs(spread) > 200)
      throw Error('Shadow values must stay within ±200 px (blur 0–200).');
    const c = util.parseColor(o.shadowColor || 'rgba(23, 38, 64, 0.18)');
    const rgba = `rgba(${c.r}, ${c.g}, ${c.b}, ${Number(c.a.toFixed(3))})`;
    const inset = o.mode === 'Inset' ? 'inset ' : '';
    return `box-shadow: ${inset}${x}px ${y}px ${blur}px ${spread}px ${rgba};`;
  }

  const NAMED_ESC = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};
  const NAMED_UNESC = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0'};

  function htmlEntities(input, o = {}) {
    const raw = String(input ?? '');
    const mode = o.mode || 'Encode reserved';
    if (mode === 'Encode reserved') return raw.replace(/[&<>"']/g, ch => NAMED_ESC[ch]);
    if (mode === 'Encode non-ASCII') {
      return [...raw].map(ch => NAMED_ESC[ch] || (ch.codePointAt(0) > 127 ? '&#' + ch.codePointAt(0) + ';' : ch)).join('');
    }
    return raw.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (m, code) => {
      const l = code.toLowerCase();
      if (NAMED_UNESC[l]) return NAMED_UNESC[l];
      const cp = l.startsWith('#x') ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    });
  }

  function jsonSchemaTool(input, o = {}) {
    const mode = o.mode || 'Infer schema';
    const data = JSON.parse(String(input ?? ''));
    const typeOf = v => v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v;

    if (mode === 'Infer schema') {
      const infer = v => {
        const t = typeOf(v);
        if (t === 'array') {
          return v.length ? {type: 'array', items: infer(v[0])} : {type: 'array'};
        }
        if (t === 'object') {
          const props = {};
          const keys = Object.keys(v);
          for (const k of keys) props[k] = infer(v[k]);
          return {type: 'object', properties: props, required: keys};
        }
        return {type: t};
      };
      return JSON.stringify({$schema: 'https://json-schema.org/draft/2020-12/schema', ...infer(data)}, null, 2);
    }

    const schema = JSON.parse(String(o.other || ''));
    const errors = [];
    const validate = (val, sch, path) => {
      if (!sch || typeof sch !== 'object') return;
      const actual = typeOf(val);
      if (sch.type) {
        const allowed = Array.isArray(sch.type) ? sch.type : [sch.type];
        const ok = allowed.includes(actual) || (allowed.includes('number') && actual === 'integer');
        if (!ok) { errors.push(`${path}: expected ${allowed.join('|')}, got ${actual}`); return; }
      }
      if (Array.isArray(sch.enum) && !sch.enum.some(e => JSON.stringify(e) === JSON.stringify(val)))
        errors.push(`${path}: value not in enum`);
      if (typeof val === 'number') {
        if (sch.minimum !== undefined && val < sch.minimum) errors.push(`${path}: < minimum ${sch.minimum}`);
        if (sch.maximum !== undefined && val > sch.maximum) errors.push(`${path}: > maximum ${sch.maximum}`);
      }
      if (typeof val === 'string') {
        if (sch.minLength !== undefined && val.length < sch.minLength) errors.push(`${path}: length < ${sch.minLength}`);
        if (sch.maxLength !== undefined && val.length > sch.maxLength) errors.push(`${path}: length > ${sch.maxLength}`);
        if (sch.pattern && !new RegExp(sch.pattern).test(val)) errors.push(`${path}: fails pattern ${sch.pattern}`);
      }
      if (Array.isArray(val) && sch.items) val.forEach((el, idx) => validate(el, sch.items, `${path}[${idx}]`));
      if (actual === 'object') {
        for (const req of (sch.required || [])) {
          if (!Object.hasOwn(val, req)) errors.push(`${path}: missing required "${req}"`);
        }
        for (const [k, propSch] of Object.entries(sch.properties || {})) {
          if (Object.hasOwn(val, k)) validate(val[k], propSch, `${path}.${k}`);
        }
      }
    };
    validate(data, schema, '$');
    return errors.length ? 'Validation failed (' + errors.length + '):\n' + errors.join('\n') : 'Valid: matches schema';
  }

  function parseCurl(input) {
    const raw = String(input ?? '').replace(/\\\r?\n/g, ' ').trim();
    if (!raw) throw Error('Paste a curl command to inspect.');
    const args = [];
    const re = /'([^']*)'|"((?:\\.|[^"\\])*)"|(\S+)/g;
    let m;
    while ((m = re.exec(raw))) args.push(m[1] ?? (m[2] !== undefined ? m[2].replace(/\\(.)/g, '$1') : m[3]));
    if (!args.length || args[0] !== 'curl') throw Error('Command must start with curl.');

    let method = 'GET', url = '', data = null;
    const headers = {};
    for (let i = 1; i < args.length; i++) {
      const a = args[i];
      if ((a === '-X' || a === '--request') && args[i + 1]) method = args[++i].toUpperCase();
      else if ((a === '-H' || a === '--header') && args[i + 1]) {
        const hdr = args[++i];
        const col = hdr.indexOf(':');
        if (col > 0) headers[hdr.slice(0, col).trim()] = hdr.slice(col + 1).trim();
      } else if ((a === '-d' || a === '--data' || a === '--data-raw') && args[i + 1]) {
        data = args[++i];
        if (method === 'GET') method = 'POST';
      } else if ((a === '-u' || a === '--user') && args[i + 1]) {
        i++;
        headers['Authorization'] = '[REDACTED Basic auth]';
      } else if (/^https?:\/\//i.test(a) && !url) url = a;
    }
    if (!url) throw Error('No http/https URL found in curl command.');
    const opts = {method, headers};
    if (data !== null) opts.body = data;
    return [
      'Offline parse only (command not executed)',
      'Method: ' + method,
      'URL: ' + url,
      '',
      'fetch(' + JSON.stringify(url) + ', ' + JSON.stringify(opts, null, 2) + ');'
    ].join('\n');
  }

  function chmodTool(input) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter octal (e.g. 755 or 0644) or symbolic (e.g. rwxr-xr-x) mode.');
    let val;
    if (/^0?[0-7]{3,4}$/.test(raw)) {
      val = parseInt(raw, 8);
    } else if (/^[rwxstST-]{9}$/.test(raw)) {
      const bits = [256, 128, 64, 32, 16, 8, 4, 2, 1];
      val = 0;
      for (let i = 0; i < 9; i++) {
        const ch = raw[i];
        if (ch !== '-' && ch !== 'S' && ch !== 'T') val |= bits[i];
        if (i === 2 && (ch === 's' || ch === 'S')) val |= 2048;
        if (i === 5 && (ch === 's' || ch === 'S')) val |= 1024;
        if (i === 8 && (ch === 't' || ch === 'T')) val |= 512;
      }
    } else {
      throw Error('Use 3/4 octal digits (e.g. 755) or 9 symbolic chars (e.g. rwxr-xr-x).');
    }
    const oct = val.toString(8).padStart(4, '0');
    const triad = (shift, specBit, specChar) => {
      const r = (val & (4 << shift)) ? 'r' : '-';
      const w = (val & (2 << shift)) ? 'w' : '-';
      const x = (val & (1 << shift)) ? ((val & specBit) ? specChar : 'x') : ((val & specBit) ? specChar.toUpperCase() : '-');
      return r + w + x;
    };
    const sym = triad(6, 2048, 's') + triad(3, 1024, 's') + triad(0, 512, 't');
    const desc = (shift, who) => who + ': ' + ([
      (val & (4 << shift)) && 'read', (val & (2 << shift)) && 'write', (val & (1 << shift)) && 'execute'
    ].filter(Boolean).join(', ') || 'none');
    return ['Octal: ' + oct + ' (short ' + oct.slice(1) + ')', 'Symbolic: ' + sym, desc(6, 'Owner'), desc(3, 'Group'), desc(0, 'Other')].join('\n');
  }

  function testGitignore(input, o = {}) {
    const rules = String(input ?? '').split(/\r\n?|\n/)
      .map(l => l.trim()).filter(l => l && !l.startsWith('#'));
    if (!rules.length) throw Error('Enter at least one .gitignore pattern.');
    const paths = String(o.other ?? '').split(/\r\n?|\n/).map(p => p.trim()).filter(Boolean);
    if (!paths.length) throw Error('Enter one or more file paths to test.');

    const compileRule = raw => {
      const neg = raw.startsWith('!');
      let pat = neg ? raw.slice(1) : raw;
      const dirOnly = pat.endsWith('/');
      if (dirOnly) pat = pat.slice(0, -1);
      const anchored = pat.startsWith('/');
      if (anchored) pat = pat.slice(1);
      const hasSlash = pat.includes('/');
      const esc = pat.replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*\*\//g, '(?:.*/)?')
        .replace(/\*\*/g, '.*')
        .replace(/\*/g, '[^/]*')
        .replace(/\?/g, '[^/]');
      const re = anchored || hasSlash ? new RegExp('^' + esc + (dirOnly ? '(?:/|$)' : '$'))
        : new RegExp('(?:^|/)' + esc + (dirOnly ? '(?:/|$)' : '$'));
      return {raw, neg, dirOnly, re};
    };
    const compiled = rules.map(compileRule);
    return paths.map(p => {
      const cleanP = p.replace(/^\/+/, '');
      let ignored = false, matched = '(none)';
      for (const r of compiled) {
        const target = r.dirOnly && !cleanP.endsWith('/') ? cleanP : cleanP;
        if (r.re.test(target) || (r.dirOnly && cleanP.includes('/') && r.re.test(cleanP))) {
          ignored = !r.neg;
          matched = r.raw;
        }
      }
      return (ignored ? 'IGNORED' : 'KEPT') + ' | ' + p + ' (rule: ' + matched + ')';
    }).join('\n');
  }

  function rotCipher(input, o = {}) {
    const raw = String(input ?? '');
    const mode = o.mode || 'ROT13';
    if (mode === 'ROT47') {
      return [...raw].map(ch => {
        const c = ch.charCodeAt(0);
        return c >= 33 && c <= 126 ? String.fromCharCode(33 + ((c - 33 + 47) % 94)) : ch;
      }).join('');
    }
    const shift = mode === 'ROT13' ? 13 : (Number.isInteger(o.shift) ? ((o.shift % 26) + 26) % 26 : 3);
    return raw.replace(/[A-Za-z]/g, ch => {
      const base = ch <= 'Z' ? 65 : 97;
      return String.fromCharCode(base + ((ch.charCodeAt(0) - base + shift) % 26));
    });
  }

  const NS_UUIDS = {
    DNS: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
    URL: '6ba7b811-9dad-11d1-80b4-00c04fd430c8',
    OID: '6ba7b812-9dad-11d1-80b4-00c04fd430c8',
    X500: '6ba7b814-9dad-11d1-80b4-00c04fd430c8'
  };

  async function uuidv5(input, o = {}) {
    const name = String(input ?? '');
    if (!name) throw Error('Enter a name string to hash into a deterministic UUID v5.');
    const nsStr = NS_UUIDS[o.mode || 'DNS'] || (o.customNs || '').trim();
    const cleanHex = nsStr.replace(/-/g, '').toLowerCase();
    if (!/^[0-9a-f]{32}$/.test(cleanHex)) throw Error('Enter a valid 32-hex-digit namespace UUID.');
    const nsBytes = Uint8Array.from({length: 16}, (_, i) => parseInt(cleanHex.slice(i * 2, i * 2 + 2), 16));
    const nameBytes = utf8.encode(name);
    const buf = new Uint8Array(16 + nameBytes.length);
    buf.set(nsBytes, 0); buf.set(nameBytes, 16);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', buf)).subarray(0, 16);
    hash[6] = (hash[6] & 0x0f) | 0x50;
    hash[8] = (hash[8] & 0x3f) | 0x80;
    const hex = Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }

  const b64Of = u8 => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s); };
  const u8Of = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

  async function aesTool(input, o = {}) {
    const pw = o.password ?? '';
    if (!pw) throw Error('Enter a passphrase (never saved in drafts).');
    const mode = o.mode || 'Encrypt';
    const baseKey = await crypto.subtle.importKey('raw', utf8.encode(pw), 'PBKDF2', false, ['deriveKey']);
    const derive = (salt, usage) => crypto.subtle.deriveKey(
      {name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256'},
      baseKey,
      {name: 'AES-GCM', length: 256},
      false,
      [usage]
    );

    if (mode === 'Encrypt') {
      const plain = utf8.encode(String(input ?? ''));
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await derive(salt, 'encrypt');
      const ct = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, key, plain));
      return JSON.stringify({alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA256-100k', salt: b64Of(salt), iv: b64Of(iv), data: b64Of(ct)});
    }
    let env;
    try { env = JSON.parse(String(input ?? '')); }
    catch { throw Error('Paste valid JSON ciphertext produced by this tool.'); }
    if (env?.alg !== 'AES-256-GCM' || !env.salt || !env.iv || !env.data)
      throw Error('Invalid encrypted envelope format.');
    try {
      const key = await derive(u8Of(env.salt), 'decrypt');
      const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: u8Of(env.iv)}, key, u8Of(env.data));
      return utf8Decode.decode(new Uint8Array(plain));
    } catch {
      throw Error('Decryption failed. Check the passphrase and ciphertext.');
    }
  }

  return {
    handlers: {
      'image.watermark': watermarkImage,
      'image.border': borderImage,
      'design.barcode': generateBarcode,
      'design.boxshadow': boxShadow,
      'dev.htmlentities': htmlEntities,
      'dev.jsonschema': jsonSchemaTool,
      'dev.curl': parseCurl,
      'dev.chmod': chmodTool,
      'dev.gitignore': testGitignore,
      'codec.rot': rotCipher,
      'security.uuidv5': uuidv5,
      'security.aes': aesTool
    },
    C128,
    encodeCode128
  };
})();
if (typeof module !== 'undefined') module.exports = batch7a;
