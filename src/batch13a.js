'use strict';

const batch13a = (() => {
  const utf8 = new TextEncoder();
  const utf8Decode = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
  const sharedMedia = typeof module !== 'undefined' ? require('./media.js') : media;
  const sharedAudio = typeof module !== 'undefined' ? require('./audio.js') : audioTools;
  const util = typeof module !== 'undefined' ? require('./utilities.js') : utilities;

  async function edgeFilterImage(file, o = {}) {
    const mode = o.mode || 'Sobel edges';
    const gain = Number.isFinite(o.strength) ? o.strength : 1.5;
    if (gain < 0.2 || gain > 10) throw Error('Edge strength must be between 0.2 and 10.0.');
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const ctx = sharedMedia.surface(w, h, false);
      ctx.drawImage(bitmap, 0, 0);
      const img = ctx.getImageData(0, 0, w, h);
      const s = img.data, dst = ctx.createImageData(w, h);
      const out = dst.data;
      const luma = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) {
        luma[i] = 0.2126 * s[i * 4] + 0.7152 * s[i * 4 + 1] + 0.0722 * s[i * 4 + 2];
      }
      const at = (x, y) => luma[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))];
      for (let y = 0; y < h; y++) {
        if (y % 64 === 0) o.check?.();
        for (let x = 0; x < w; x++) {
          let val;
          if (mode === 'Emboss (3x3)') {
            val = 128 + (-2 * at(x - 1, y - 1) - at(x, y - 1) - at(x - 1, y) + at(x + 1, y) + at(x, y + 1) + 2 * at(x + 1, y + 1)) * gain * 0.5;
          } else {
            const gx = -at(x - 1, y - 1) + at(x + 1, y - 1) - 2 * at(x - 1, y) + 2 * at(x + 1, y) - at(x - 1, y + 1) + at(x + 1, y + 1);
            const gy = -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) + at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
            val = Math.hypot(gx, gy) * gain;
          }
          const c = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
          const idx = (y * w + x) * 4;
          out[idx] = out[idx + 1] = out[idx + 2] = c;
          out[idx + 3] = s[idx + 3];
        }
      }
      ctx.putImageData(dst, 0, 0);
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {blob, canvas: ctx.canvas, name: 'edges.png', summary: `${w}×${h} · ${mode}`};
    } finally {
      bitmap.close();
    }
  }

  function packStoreZip(entries) {
    const locals = [], centrals = [];
    let offset = 0;
    for (const e of entries) {
      const nameB = utf8.encode(e.name);
      const crc = sharedMedia.crc32(e.bytes);
      const lh = new Uint8Array(30 + nameB.length);
      const ldv = new DataView(lh.buffer);
      ldv.setUint32(0, 0x04034b50, true); ldv.setUint16(4, 20, true);
      ldv.setUint32(14, crc, true); ldv.setUint32(18, e.bytes.length, true); ldv.setUint32(22, e.bytes.length, true);
      ldv.setUint16(26, nameB.length, true);
      lh.set(nameB, 30);

      const ch = new Uint8Array(46 + nameB.length);
      const cdv = new DataView(ch.buffer);
      cdv.setUint32(0, 0x02014b50, true); cdv.setUint16(4, 20, true); cdv.setUint16(6, 20, true);
      cdv.setUint32(16, crc, true); cdv.setUint32(20, e.bytes.length, true); cdv.setUint32(24, e.bytes.length, true);
      cdv.setUint16(28, nameB.length, true); cdv.setUint32(42, offset, true);
      ch.set(nameB, 46);

      locals.push(lh, e.bytes);
      centrals.push(ch);
      offset += lh.length + e.bytes.length;
    }
    const cdSize = centrals.reduce((s, c) => s + c.length, 0);
    const eocd = new Uint8Array(22);
    const edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(8, entries.length, true); edv.setUint16(10, entries.length, true);
    edv.setUint32(12, cdSize, true); edv.setUint32(16, offset, true);
    return new Blob([...locals, ...centrals, eocd], {type: 'application/zip'});
  }

  async function splitImageTiles(file, o = {}) {
    const cols = Number.isInteger(o.cols) ? o.cols : 2;
    const rows = Number.isInteger(o.rows) ? o.rows : 2;
    if (cols < 1 || cols > 8 || rows < 1 || rows > 8 || (cols === 1 && rows === 1))
      throw Error('Choose 1–8 columns and 1–8 rows (at least 2 tiles total).');
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      if (w < cols || h < rows) throw Error('Image dimensions are smaller than the requested grid.');
      const preview = sharedMedia.surface(w, h, false);
      preview.drawImage(bitmap, 0, 0);
      preview.strokeStyle = 'rgba(49, 91, 221, 0.85)';
      preview.lineWidth = Math.max(1, Math.round(Math.min(w, h) / 250));
      preview.setLineDash([4, 4]);

      const tileEntries = [];
      for (let r = 0; r < rows; r++) {
        const y0 = Math.floor((r * h) / rows), y1 = Math.floor(((r + 1) * h) / rows);
        if (r > 0) { preview.beginPath(); preview.moveTo(0, y0); preview.lineTo(w, y0); preview.stroke(); }
        for (let c = 0; c < cols; c++) {
          o.check?.();
          const x0 = Math.floor((c * w) / cols), x1 = Math.floor(((c + 1) * w) / cols);
          if (r === 0 && c > 0) { preview.beginPath(); preview.moveTo(x0, 0); preview.lineTo(x0, h); preview.stroke(); }
          const tw = x1 - x0, th = y1 - y0;
          const tc = sharedMedia.surface(tw, th, true);
          tc.drawImage(bitmap, x0, y0, tw, th, 0, 0, tw, th);
          const pBlob = await sharedMedia.encode(tc.canvas, 'image/png');
          tileEntries.push({name: `tile-r${r + 1}-c${c + 1}.png`, bytes: new Uint8Array(await pBlob.arrayBuffer())});
        }
      }
      const zipBlob = packStoreZip(tileEntries);
      return {
        blob: zipBlob,
        canvas: preview.canvas,
        name: 'tiles.zip',
        details: [`Sliced ${w} × ${h} px into ${tileEntries.length} PNG tiles (${rows} rows × ${cols} cols)`],
        summary: `${tileEntries.length} PNG tiles (${cols}×${rows}) · ZIP`
      };
    } finally {
      bitmap.close();
    }
  }

  async function filterWav(file, o = {}) {
    if (!file || typeof file.arrayBuffer !== 'function') throw Error('Choose a WAV file.');
    const mode = o.mode || 'Low-pass filter';
    const parsed = sharedAudio.parseWavBytes(new Uint8Array(await file.arrayBuffer()));
    const {frames, channels: ch, sampleRate, samples} = parsed;
    const cutoff = Number.isFinite(o.cutoffHz) ? o.cutoffHz : 1200;
    if (cutoff < 20 || cutoff >= sampleRate * 0.45)
      throw Error(`Cutoff frequency must be between 20 Hz and ${Math.floor(sampleRate * 0.45)} Hz.`);

    const rc = 1 / (2 * Math.PI * cutoff);
    const dt = 1 / sampleRate;
    const out = new Float32Array(samples.length);
    if (mode === 'Low-pass filter') {
      const alpha = dt / (rc + dt);
      const yPrev = new Float32Array(ch);
      for (let f = 0; f < frames; f++) {
        for (let c = 0; c < ch; c++) {
          const idx = f * ch + c;
          const y = yPrev[c] + alpha * (samples[idx] - yPrev[c]);
          yPrev[c] = y;
          out[idx] = y;
        }
      }
    } else if (mode === 'High-pass filter') {
      const alpha = rc / (rc + dt);
      const xPrev = new Float32Array(ch), yPrev = new Float32Array(ch);
      for (let f = 0; f < frames; f++) {
        for (let c = 0; c < ch; c++) {
          const idx = f * ch + c;
          const x = samples[idx];
          const y = alpha * (yPrev[c] + x - xPrev[c]);
          xPrev[c] = x; yPrev[c] = y;
          out[idx] = Math.max(-1, Math.min(1, y));
        }
      }
    } else throw Error('Select Low-pass or High-pass filter.');

    const blob = sharedAudio.encodeWav16(out, ch, sampleRate);
    return {
      blob,
      audio: true,
      name: 'eq-filtered.wav',
      details: [`${mode} @ ${cutoff} Hz · 16-bit PCM WAV · ${ch} ch · ${sampleRate} Hz`],
      summary: `${mode} ${cutoff} Hz · ${parsed.duration.toFixed(2)} s`
    };
  }

  function sweepWav(_input, o = {}) {
    const startHz = Number(o.startHz ?? 100);
    const endHz = Number(o.endHz ?? 4000);
    const dur = Number(o.duration ?? 2);
    const sr = 44100;
    if (!Number.isFinite(startHz) || !Number.isFinite(endHz) || startHz < 20 || endHz < 20 || startHz > 20000 || endHz > 20000)
      throw Error('Start and end frequencies must be between 20 and 20,000 Hz.');
    if (!Number.isFinite(dur) || dur < 0.2 || dur > 15) throw Error('Duration must be between 0.2 and 15 seconds.');
    const frames = Math.round(dur * sr);
    const out = new Float32Array(frames);
    const log = o.mode !== 'Linear chirp' && startHz !== endHz;
    let phase = 0;
    for (let i = 0; i < frames; i++) {
      const t = i / frames;
      const f = log ? startHz * Math.pow(endHz / startHz, t) : startHz + (endHz - startHz) * t;
      phase += (2 * Math.PI * f) / sr;
      const env = Math.min(1, i / 400, (frames - 1 - i) / 400);
      out[i] = Math.sin(phase) * 0.5 * env;
    }
    const blob = sharedAudio.encodeWav16(out, 1, sr);
    return {
      blob,
      audio: true,
      name: 'sweep.wav',
      details: [`${o.mode || 'Logarithmic chirp'}: ${startHz} Hz → ${endHz} Hz (${dur} s @ ${sr} Hz)`],
      summary: `${startHz}→${endHz} Hz · ${dur} s WAV`
    };
  }

  function cssFilterGen(_input, o = {}) {
    const blur = Number(o.blur ?? 0), bright = Number(o.brightness ?? 100), cont = Number(o.contrast ?? 100);
    const sat = Number(o.saturate ?? 100), gray = Number(o.grayscale ?? 0), hue = Number(o.hueRotate ?? 0);
    const parts = [];
    if (blur > 0) parts.push(`blur(${blur}px)`);
    if (bright !== 100) parts.push(`brightness(${bright}%)`);
    if (cont !== 100) parts.push(`contrast(${cont}%)`);
    if (sat !== 100) parts.push(`saturate(${sat}%)`);
    if (gray > 0) parts.push(`grayscale(${gray}%)`);
    if (hue !== 0) parts.push(`hue-rotate(${hue}deg)`);
    const val = parts.length ? parts.join(' ') : 'none';
    const prop = o.mode === 'backdrop-filter' ? 'backdrop-filter' : 'filter';
    return `/* CSS ${prop} */\n${prop}: ${val};` + (prop === 'backdrop-filter' ? `\n-webkit-backdrop-filter: ${val};` : '');
  }

  function cssClipPath(_input, o = {}) {
    const mode = o.mode || 'Hexagon';
    const shapes = {
      'Hexagon': 'polygon(25% 5%, 75% 5%, 100% 50%, 75% 95%, 25% 95%, 0% 50%)',
      'Octagon': 'polygon(30% 0%, 70% 0%, 100% 30%, 100% 70%, 70% 100%, 30% 100%, 0% 70%, 0% 30%)',
      'Triangle': 'polygon(50% 0%, 100% 100%, 0% 100%)',
      'Chevron right': 'polygon(0% 0%, 75% 0%, 100% 50%, 75% 100%, 0% 100%, 25% 50%)',
      'Chamfer card': 'polygon(16px 0, 100% 0, 100% calc(100% - 16px), calc(100% - 16px) 100%, 0 100%, 0 16px)',
      'Inset rounded': 'inset(8% 8% 8% 8% round 16px)'
    };
    const cp = shapes[mode];
    if (!cp) throw Error('Select a clip-path shape.');
    return `/* CSS Clip Path (${mode}) */\nclip-path: ${cp};`;
  }

  function cssFocusRing(_input, o = {}) {
    const fg = util.parseColor(o.ringColor || '#315bdd');
    const gapColor = util.parseColor(o.haloColor || '#ffffff');
    const width = Number.isFinite(o.widthPx) && o.widthPx >= 1 && o.widthPx <= 8 ? o.widthPx : 3;
    const off = Number.isFinite(o.offsetPx) && o.offsetPx >= 0 && o.offsetPx <= 8 ? o.offsetPx : 2;
    const h = c => `rgb(${c.r}, ${c.g}, ${c.b})`;
    return [
      '/* WCAG 2.2 Accessible Dual-Ring Focus Style */',
      ':focus-visible {',
      `  outline: ${width}px solid ${h(fg)};`,
      `  outline-offset: ${off}px;`,
      `  box-shadow: 0 0 0 ${off}px ${h(gapColor)};`,
      '}'
    ].join('\n');
  }

  function expandUriTemplate(input, o = {}) {
    const tpl = String(input ?? '').trim();
    if (!tpl) throw Error('Enter an RFC 6570 URI template (e.g. https://example.com/users/{id}{?page,limit}).');
    let vars;
    try { vars = JSON.parse(String(o.other ?? '').trim() || '{}'); }
    catch { throw Error('Variables in the second box must be valid JSON.'); }
    const encR = s => encodeURIComponent(String(s)).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
    const encU = s => String(s).split(/([/:?#[\]@!$&'()*+,;=])/).map((p, i) => i % 2 ? p : encodeURI(p)).join('');

    return tpl.replace(/\{([+#./;?&]?)([^}]+)\}/g, (_, op, expr) => {
      const specs = expr.split(',').map(sp => {
        const explode = sp.endsWith('*');
        const name = explode ? sp.slice(0, -1) : sp;
        return {name, explode};
      });
      const out = [];
      const firstSep = op === '+' || op === '#' ? op : (op || '');
      const joiner = op === '.' ? '.' : op === '/' ? '/' : op === ';' ? ';' : (op === '?' || op === '&') ? '&' : ',';
      const named = Boolean(op) && ';?&'.includes(op);
      for (const {name, explode} of specs) {
        if (!Object.hasOwn(vars, name) || vars[name] === null || vars[name] === undefined) continue;
        const val = vars[name];
        const esc = (op === '+' || op === '#') ? encU : encR;
        if (Array.isArray(val)) {
          if (!val.length) continue;
          if (explode && named) out.push(val.map(v => `${name}=${esc(v)}`).join('&'));
          else if (explode) out.push(val.map(esc).join(joiner));
          else out.push((named ? `${name}=` : '') + val.map(esc).join(','));
        } else {
          out.push((named ? `${name}=` : '') + esc(val));
        }
      }
      if (!out.length) return '';
      const prefix = op === '+' ? '' : firstSep;
      return prefix + out.join(joiner);
    });
  }

  function lintMakefile(input) {
    const raw = String(input ?? '');
    if (!raw.trim()) throw Error('Paste a Makefile to inspect.');
    const lines = raw.split(/\r\n?|\n/);
    const targets = [], phony = new Set(), warnings = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim() || line.trim().startsWith('#')) continue;
      if (line.startsWith('.PHONY:')) {
        for (const p of line.slice(7).trim().split(/\s+/)) if (p) phony.add(p);
        continue;
      }
      if (/^ {2,}[^\s#]/.test(line) && targets.length) {
        warnings.push(`ERROR L${i + 1}: Recipe line starts with spaces instead of a literal TAB character.`);
      }
      const m = line.match(/^([A-Za-z0-9_./-]+)\s*:(?!=)/);
      if (m) targets.push({name: m[1], line: i + 1});
    }
    const commonPhony = ['all', 'clean', 'test', 'lint', 'build', 'install', 'help', 'check'];
    for (const t of targets) {
      if (commonPhony.includes(t.name) && !phony.has(t.name))
        warnings.push(`INFO L${t.line}: Target "${t.name}" is usually listed in .PHONY.`);
    }
    return [
      `Targets: ${targets.length} · .PHONY declared: ${[...phony].join(', ') || '(none)'}`,
      ...targets.map(t => `L${t.line}: ${t.name}`),
      '',
      ...(warnings.length ? warnings : ['Makefile target & tab-indentation checks passed.'])
    ].join('\n');
  }

  function identifyHashMcf(input) {
    const s = String(input ?? '').trim();
    if (!s) throw Error('Enter a Modular Crypt Format string ($2b$..., $argon2id$...) or hex digest.');
    if (/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(s)) {
      const cost = s.split('$')[2];
      return `Format: bcrypt (MCF)\nCost factor: 2^${cost} (${Math.pow(2, Number(cost))} rounds)\nSalt: 22 Base64 chars · Digest: 31 Base64 chars`;
    }
    if (s.startsWith('$argon2')) {
      const parts = s.split('$').filter(Boolean);
      return `Format: ${parts[0]} (${parts[1] || 'v?'})\nParameters: ${parts[2] || 'unspecified'}\nSalt present: ${Boolean(parts[3])} · Hash present: ${Boolean(parts[4])}`;
    }
    if (/^\$(?:1|5|6)\$/.test(s)) {
      const id = s.split('$')[1];
      const names = {'1': 'MD5-crypt (legacy weak)', '5': 'SHA-256-crypt', '6': 'SHA-512-crypt'};
      return `Format: ${names[id]} (Unix crypt MCF)`;
    }
    if (/^[0-9a-f]+$/i.test(s)) {
      const map = {32: 'MD5 / MD4 (128-bit)', 40: 'SHA-1 / RIPEMD-160 (160-bit)', 56: 'SHA-224 / SHA3-224 (224-bit)', 64: 'SHA-256 / SHA3-256 / BLAKE2s-256 (256-bit)', 96: 'SHA-384 / SHA3-384 (384-bit)', 128: 'SHA-512 / SHA3-512 / BLAKE2b-512 (512-bit)'};
      return `Hex string (${s.length} chars / ${s.length * 4} bits)\nCandidates: ${map[s.length] || 'Non-standard fixed digest width'}`;
    }
    throw Error('Unrecognized MCF or hexadecimal digest format.');
  }

  function htmlToPlainText(input) {
    let s = String(input ?? '');
    if (!s.trim()) throw Error('Paste HTML markup to extract readable text.');
    s = s.replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, '');
    s = s.replace(/<!--[\s\S]*?-->/g, '');
    s = s.replace(/<(?:br|hr)\s*\/?>/gi, '\n');
    s = s.replace(/<\/(?:p|div|li|tr|h[1-6]|section|article|blockquote|pre)>/gi, '\n');
    s = s.replace(/<[^>]+>/g, '');
    const ent = {'&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&nbsp;': ' '};
    s = s.replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39);/g, m => ent[m] || m)
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
    return s.split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).filter((l, i, arr) => l || (i > 0 && arr[i - 1])).join('\n').trim();
  }

  function uuencodeCodec(input, o = {}) {
    const raw = String(input ?? '');
    const encChar = v => String.fromCharCode((v & 63) ? (v & 63) + 32 : 96);
    if (o.mode === 'UUdecode') {
      const lines = raw.split(/\r\n?|\n/).filter(l => l && !l.startsWith('begin ') && l !== 'end' && l !== '`');
      const out = [];
      for (const l of lines) {
        const len = (l.charCodeAt(0) - 32) & 63;
        if (len === 0) break;
        const body = l.slice(1);
        for (let i = 0, pushed = 0; pushed < len && i + 3 < body.length; i += 4) {
          const c = [0, 1, 2, 3].map(k => (body.charCodeAt(i + k) === 96 ? 0 : (body.charCodeAt(i + k) - 32) & 63));
          const b0 = (c[0] << 2) | (c[1] >> 4);
          const b1 = ((c[1] & 15) << 4) | (c[2] >> 2);
          const b2 = ((c[2] & 3) << 6) | c[3];
          if (pushed < len) { out.push(b0); pushed++; }
          if (pushed < len) { out.push(b1); pushed++; }
          if (pushed < len) { out.push(b2); pushed++; }
        }
      }
      return utf8Decode.decode(new Uint8Array(out));
    }
    const bytes = utf8.encode(raw);
    const out = [`begin 644 ${o.filename || 'data.txt'}`];
    for (let off = 0; off < bytes.length; off += 45) {
      const chunk = bytes.subarray(off, off + 45);
      let line = encChar(chunk.length);
      for (let i = 0; i < chunk.length; i += 3) {
        const a = chunk[i], b = chunk[i + 1] || 0, c = chunk[i + 2] || 0;
        line += encChar(a >> 2) + encChar(((a & 3) << 4) | (b >> 4)) + encChar(((b & 15) << 2) | (c >> 6)) + encChar(c & 63);
      }
      out.push(line);
    }
    out.push('`', 'end');
    return out.join('\n');
  }

  const handlers = {
    'image.edges': edgeFilterImage,
    'image.split': splitImageTiles,
    'audio.filter': filterWav,
    'audio.sweep': sweepWav,
    'design.filters': cssFilterGen,
    'design.clippath': cssClipPath,
    'design.focusring': cssFocusRing,
    'dev.uritemplate': expandUriTemplate,
    'dev.makefile': lintMakefile,
    'security.mcf': identifyHashMcf,
    'codec.htmltext': htmlToPlainText,
    'codec.uuencode': uuencodeCodec
  };
  return {handlers, packStoreZip};
})();
if (typeof module !== 'undefined') module.exports = batch13a;
