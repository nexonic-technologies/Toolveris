'use strict';

const batch11a = (() => {
  const utf8 = new TextEncoder();
  const sharedMedia = typeof module !== 'undefined' ? require('./media.js') : media;
  const sharedAudio = typeof module !== 'undefined' ? require('./audio.js') : audioTools;
  const util = typeof module !== 'undefined' ? require('./utilities.js') : utilities;

  async function tiltImage(file, o = {}) {
    const skewX = Number.isFinite(o.skewX) ? o.skewX : 12;
    const skewY = Number.isFinite(o.skewY) ? o.skewY : 0;
    const scale = Number.isFinite(o.scale) ? o.scale : 1;
    if (skewX < -45 || skewX > 45 || skewY < -45 || skewY > 45)
      throw Error('Skew angles must be between -45° and +45°.');
    if (scale < 0.25 || scale > 2) throw Error('Scale factor must be between 0.25 and 2.0.');

    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const kx = Math.tan((skewX * Math.PI) / 180);
      const ky = Math.tan((skewY * Math.PI) / 180);
      const sw = w * scale, sh = h * scale;
      const corners = [[0, 0], [sw, 0], [0, sh], [sw, sh]].map(([x, y]) => [x + y * kx, y + x * ky]);
      const minX = Math.min(...corners.map(c => c[0])), maxX = Math.max(...corners.map(c => c[0]));
      const minY = Math.min(...corners.map(c => c[1])), maxY = Math.max(...corners.map(c => c[1]));
      const outW = Math.max(1, Math.ceil(maxX - minX));
      const outH = Math.max(1, Math.ceil(maxY - minY));
      if (outW > 8192 || outH > 8192 || outW * outH > 12000000)
        throw Error('Transformed dimensions exceed 8192 px per side or 12 MP limit.');

      const ctx = sharedMedia.surface(outW, outH, o.mode !== 'Solid white matte');
      if (o.mode === 'Solid white matte') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, outW, outH); }
      ctx.save();
      ctx.translate(-minX, -minY);
      ctx.transform(scale, ky * scale, kx * scale, scale, 0, 0);
      ctx.drawImage(bitmap, 0, 0);
      ctx.restore();
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {blob, canvas: ctx.canvas, name: 'tilted.png', summary: `${outW}×${outH} · skew (${skewX}°, ${skewY}°)`};
    } finally {
      bitmap.close();
    }
  }

  async function duotoneImage(file, o = {}) {
    const sh = util.parseColor(o.shadowColor || '#172640');
    const hi = util.parseColor(o.highlightColor || '#96eddf');
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const ctx = sharedMedia.surface(w, h, false);
      ctx.drawImage(bitmap, 0, 0);
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        if ((i & 16383) === 0) o.check?.();
        const t = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
        d[i] = Math.round(sh.r + (hi.r - sh.r) * t);
        d[i + 1] = Math.round(sh.g + (hi.g - sh.g) * t);
        d[i + 2] = Math.round(sh.b + (hi.b - sh.b) * t);
      }
      ctx.putImageData(img, 0, 0);
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {blob, canvas: ctx.canvas, name: 'duotone.png', summary: `${w}×${h} · duotone PNG`};
    } finally {
      bitmap.close();
    }
  }

  function encodeWav8(samples, channels, sampleRate) {
    const dataSize = samples.length;
    const out = new Uint8Array(44 + dataSize);
    const dv = new DataView(out.buffer);
    const wStr = (off, str) => { for (let i = 0; i < str.length; i++) out[off + i] = str.charCodeAt(i); };
    wStr(0, 'RIFF'); dv.setUint32(4, 36 + dataSize, true); wStr(8, 'WAVE');
    wStr(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true);
    dv.setUint16(22, channels, true); dv.setUint32(24, sampleRate, true);
    dv.setUint32(28, sampleRate * channels, true); dv.setUint16(32, channels, true); dv.setUint16(34, 8, true);
    wStr(36, 'data'); dv.setUint32(40, dataSize, true);
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      out[44 + i] = Math.max(0, Math.min(255, Math.round((s * 127.5) + 128)));
    }
    return new Blob([out], {type: 'audio/wav'});
  }

  async function ditherWav(file, o = {}) {
    if (!file || typeof file.arrayBuffer !== 'function') throw Error('Choose a WAV file.');
    const parsed = sharedAudio.parseWavBytes(new Uint8Array(await file.arrayBuffer()));
    const is8 = o.mode === '8-bit unsigned (TPDF dither)';
    const step = is8 ? 1 / 127.5 : 1 / 32768;
    const out = new Float32Array(parsed.samples.length);
    let seed = 0x9e3779b9;
    const nextRand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < parsed.samples.length; i++) {
      const tpdf = (nextRand() + nextRand() - 1) * step;
      out[i] = Math.max(-1, Math.min(1, parsed.samples[i] + tpdf));
    }
    const blob = is8 ? encodeWav8(out, parsed.channels, parsed.sampleRate) : sharedAudio.encodeWav16(out, parsed.channels, parsed.sampleRate);
    return {
      blob,
      audio: true,
      name: 'dithered.wav',
      details: [`TPDF dither applied · Output: ${is8 ? '8-bit unsigned' : '16-bit PCM'} WAV · ${parsed.channels} ch · ${parsed.sampleRate} Hz`],
      summary: `${is8 ? '8-bit' : '16-bit'} TPDF dithered · ${parsed.duration.toFixed(2)} s`
    };
  }

  const DTMF_FREQS = {
    '1': [697, 1209], '2': [697, 1336], '3': [697, 1477], 'A': [697, 1633],
    '4': [770, 1209], '5': [770, 1336], '6': [770, 1477], 'B': [770, 1633],
    '7': [852, 1209], '8': [852, 1336], '9': [852, 1477], 'C': [852, 1633],
    '*': [941, 1209], '0': [941, 1336], '#': [941, 1477], 'D': [941, 1633]
  };

  function generateDtmf(input, o = {}) {
    const seq = String(o.digits || input || '1234').trim().toUpperCase().replace(/\s+/g, '');
    if (!seq || seq.length > 64) throw Error('Enter 1 to 64 dial symbols (0–9, *, #, A–D).');
    for (const ch of seq) if (!Object.hasOwn(DTMF_FREQS, ch)) throw Error('Unsupported DTMF symbol: ' + ch);
    const toneMs = Number.isInteger(o.toneMs) ? o.toneMs : 120;
    const pauseMs = Number.isInteger(o.pauseMs) ? o.pauseMs : 60;
    if (toneMs < 30 || toneMs > 1000 || pauseMs < 10 || pauseMs > 1000)
      throw Error('Tone and pause durations must be within 30–1000 ms and 10–1000 ms.');
    const sr = 8000;
    const tF = Math.round((toneMs / 1000) * sr), pF = Math.round((pauseMs / 1000) * sr);
    const stepF = tF + pF;
    const buf = new Float32Array(seq.length * stepF);
    for (let idx = 0; idx < seq.length; idx++) {
      const [f1, f2] = DTMF_FREQS[seq[idx]];
      const off = idx * stepF;
      for (let n = 0; n < tF; n++) {
        const env = Math.min(1, n / 32, (tF - 1 - n) / 32);
        buf[off + n] = env * 0.38 * (Math.sin(2 * Math.PI * f1 * n / sr) + Math.sin(2 * Math.PI * f2 * n / sr));
      }
    }
    const blob = sharedAudio.encodeWav16(buf, 1, sr);
    return {
      blob,
      audio: true,
      name: 'dtmf.wav',
      details: [`Digits: ${seq} (${seq.length} tones @ ${toneMs} ms + ${pauseMs} ms pause)`, `Format: 16-bit PCM WAV · Mono · ${sr} Hz`],
      summary: `DTMF (${seq.length} tones) · ${(buf.length / sr).toFixed(2)} s WAV`
    };
  }

  function cssTextShadow(_input, o = {}) {
    const mode = o.mode || 'Soft drop';
    const ox = Number.isFinite(o.offsetX) ? o.offsetX : 0;
    const oy = Number.isFinite(o.offsetY) ? o.offsetY : 4;
    const blur = Number.isFinite(o.blur) ? o.blur : 12;
    const col = o.color || 'rgba(23, 38, 64, 0.28)';
    let val;
    if (mode === 'Soft drop') val = `${ox}px ${oy}px ${blur}px ${col}`;
    else if (mode === 'Crisp 3D extrude') val = `1px 1px 0 ${col}, 2px 2px 0 ${col}, 3px 3px 0 ${col}`;
    else if (mode === 'Neon glow') val = `0 0 ${Math.max(4, blur)}px ${col}, 0 0 ${Math.max(8, blur * 2)}px ${col}`;
    else if (mode === 'Letterpress') val = `0 1px 0 rgba(255, 255, 255, 0.8), 0 -1px 0 ${col}`;
    else throw Error('Select a text-shadow style.');
    return `/* CSS Text Shadow (${mode}) */\ntext-shadow: ${val};`;
  }

  function colorTintRamp(input) {
    const raw = String(input ?? '').trim() || '#315bdd';
    const {r, g, b} = util.parseColor(raw);
    const hex2 = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    const mix = (tr, tg, tb, t) => '#' + hex2(r + (tr - r) * t) + hex2(g + (tg - g) * t) + hex2(b + (tb - b) * t);
    const stops = [
      ['50', mix(255, 255, 255, 0.92)], ['100', mix(255, 255, 255, 0.82)], ['200', mix(255, 255, 255, 0.64)],
      ['300', mix(255, 255, 255, 0.42)], ['400', mix(255, 255, 255, 0.20)], ['500', '#' + hex2(r) + hex2(g) + hex2(b)],
      ['600', mix(15, 23, 42, 0.16)], ['700', mix(15, 23, 42, 0.34)], ['800', mix(15, 23, 42, 0.54)],
      ['900', mix(15, 23, 42, 0.72)], ['950', mix(15, 23, 42, 0.85)]
    ];
    const lum = hex => {
      const [cr, cg, cb] = hex.slice(1).match(/../g).map(p => { const x = parseInt(p, 16) / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
    };
    const cr = (l1, l2) => ((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2);
    const lines = stops.map(([k, h]) => {
      const l = lum(h);
      return `${k.padStart(3)}: ${h}  |  vs white: ${cr(l, 1)}:1  |  vs dark: ${cr(l, 0.017)}:1`;
    });
    const css = [':root {', ...stops.map(([k, h]) => `  --tint-${k}: ${h};`), '}'];
    return lines.join('\n') + '\n\n' + css.join('\n');
  }

  function classifySpdxLicense(input) {
    const s = String(input ?? '').trim();
    if (!s) throw Error('Paste a LICENSE text or SPDX header to classify.');
    const low = s.toLowerCase();
    let spdx = 'Unknown / Custom', category = 'Custom / Review required', notes = [];
    if (low.includes('permission is hereby granted, free of charge') && low.includes('the software is provided "as is"')) {
      spdx = 'MIT'; category = 'Permissive (attribution required)';
    } else if (low.includes('apache license') && low.includes('version 2.0')) {
      spdx = 'Apache-2.0'; category = 'Permissive with explicit patent grant + NOTICE preservation';
    } else if (low.includes('redistribution and use in source and binary forms') && low.includes('neither the name of')) {
      spdx = 'BSD-3-Clause'; category = 'Permissive (3-clause non-endorsement)';
    } else if (low.includes('redistribution and use in source and binary forms')) {
      spdx = 'BSD-2-Clause'; category = 'Permissive (2-clause attribution)';
    } else if (low.includes('permission to use, copy, modify, and/or distribute this software for any purpose')) {
      spdx = 'ISC'; category = 'Permissive (equivalent to simplified MIT)';
    } else if (low.includes('mozilla public license') && low.includes('2.0')) {
      spdx = 'MPL-2.0'; category = 'Weak file-level copyleft';
    } else if (low.includes('gnu lesser general public license')) {
      spdx = 'LGPL'; category = 'Library copyleft (dynamic linking / relinking obligation)';
    } else if (low.includes('gnu general public license')) {
      spdx = low.includes('version 3') ? 'GPL-3.0' : low.includes('version 2') ? 'GPL-2.0' : 'GPL';
      category = 'Strong copyleft (derived distribution must be GPL-compatible)';
    }
    if (low.includes('without warranty') || low.includes('without any warranty') || low.includes('"as is"')) notes.push('Includes standard AS-IS disclaimer.');
    if (/spdx-license-identifier:\s*([A-Za-z0-9.+-]+)/i.test(s)) notes.push('Explicit SPDX tag: ' + s.match(/spdx-license-identifier:\s*([A-Za-z0-9.+-]+)/i)[1]);
    return [`Detected SPDX match: ${spdx}`, `Classification: ${category}`, ...(notes.length ? notes : []), '', 'Note: Informational static pattern check only; not legal advice.'].join('\n');
  }

  function editorConfigTool(input, o = {}) {
    if (o.mode === 'Generate .editorconfig') {
      const style = o.indentStyle || 'space';
      const size = Number.isInteger(o.indentSize) ? o.indentSize : 2;
      const eol = o.eol || 'lf';
      return [
        'root = true',
        '',
        '[*]',
        'charset = utf-8',
        `end_of_line = ${eol}`,
        `indent_style = ${style}`,
        `indent_size = ${size}`,
        'trim_trailing_whitespace = true',
        'insert_final_newline = true',
        '',
        '[*.md]',
        'trim_trailing_whitespace = false'
      ].join('\n');
    }
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste an .editorconfig file to inspect.');
    const sections = [];
    for (const line of raw.split(/\r\n?|\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#') || t.startsWith(';')) continue;
      if (t.startsWith('[') && t.endsWith(']')) sections.push({glob: t, props: {}});
      else if (t.includes('=') && sections.length) {
        const [k, ...v] = t.split('=');
        sections[sections.length - 1].props[k.trim().toLowerCase()] = v.join('=').trim();
      }
    }
    return `Root declared: ${/^\s*root\s*=\s*true\b/im.test(raw) ? 'Yes' : 'No'}\nSections: ${sections.length}\n\n` +
      sections.map(s => `${s.glob} -> ${JSON.stringify(s.props)}`).join('\n');
  }

  function murmurHashTool(input, o = {}) {
    const bytes = utf8.encode(String(input ?? ''));
    const seed = Number.isInteger(o.seed) ? (o.seed >>> 0) : 0;
    // MurmurHash3_x86_32
    let h1 = seed, c1 = 0xcc9e2d51, c2 = 0x1b873593;
    const imul = Math.imul;
    const blocks = Math.floor(bytes.length / 4);
    for (let i = 0; i < blocks; i++) {
      const idx = i * 4;
      let k1 = (bytes[idx] | (bytes[idx + 1] << 8) | (bytes[idx + 2] << 16) | (bytes[idx + 3] << 24)) >>> 0;
      k1 = imul(k1, c1); k1 = (k1 << 15) | (k1 >>> 17); k1 = imul(k1, c2);
      h1 ^= k1; h1 = (h1 << 13) | (h1 >>> 19); h1 = (imul(h1, 5) + 0xe6546b64) >>> 0;
    }
    let k1 = 0;
    const tail = blocks * 4;
    if ((bytes.length & 3) >= 3) k1 ^= bytes[tail + 2] << 16;
    if ((bytes.length & 3) >= 2) k1 ^= bytes[tail + 1] << 8;
    if ((bytes.length & 3) >= 1) {
      k1 ^= bytes[tail];
      k1 = imul(k1, c1); k1 = (k1 << 15) | (k1 >>> 17); k1 = imul(k1, c2); h1 ^= k1;
    }
    h1 ^= bytes.length;
    h1 ^= h1 >>> 16; h1 = imul(h1, 0x85ebca6b) >>> 0;
    h1 ^= h1 >>> 13; h1 = imul(h1, 0xc2b2ae35) >>> 0;
    h1 ^= h1 >>> 16;

    // FNV-1a 32-bit
    let fnv = 0x811c9dc5;
    for (const b of bytes) { fnv ^= b; fnv = imul(fnv, 0x01000193) >>> 0; }

    return [
      `Input bytes: ${bytes.length} · Seed: ${seed}`,
      `MurmurHash3 (32-bit): 0x${h1.toString(16).toUpperCase().padStart(8, '0')} (${h1})`,
      `FNV-1a (32-bit):      0x${fnv.toString(16).toUpperCase().padStart(8, '0')} (${fnv})`
    ].join('\n');
  }

  function inspectJwks(input) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste a JSON Web Key Set ({"keys":[...]}) document.');
    let jwks;
    try { jwks = JSON.parse(raw); } catch { throw Error('JWKS must be valid JSON.'); }
    if (!jwks || !Array.isArray(jwks.keys)) throw Error('JWKS object must contain a "keys" array.');
    const kids = new Set(), warnings = [], rows = [];
    for (let i = 0; i < jwks.keys.length; i++) {
      const k = jwks.keys[i];
      if (k.kid) {
        if (kids.has(k.kid)) warnings.push(`WARN: Duplicate kid "${k.kid}".`);
        kids.add(k.kid);
      } else warnings.push(`WARN: Key #${i + 1} has no "kid".`);
      if (k.kty === 'oct' || k.d) warnings.push(`ERROR: Key "${k.kid || '#' + (i + 1)}" contains private/symmetric material!`);
      if (k.kty === 'RSA' && k.n) {
        const bits = Math.floor((k.n.replace(/=+$/, '').length * 3) / 4) * 8;
        if (bits < 2048) warnings.push(`WARN: RSA key "${k.kid}" appears under 2048 bits (~${bits} bits).`);
      }
      rows.push(`${i + 1}. kid=${k.kid || '(none)'} · kty=${k.kty} · alg=${k.alg || 'any'} · use=${k.use || 'any'}`);
    }
    return [`Keys in JWKS: ${jwks.keys.length}`, ...rows, '', ...(warnings.length ? warnings : ['No public-JWKS issues detected.'])].join('\n');
  }

  function varintCodec(input, o = {}) {
    const mode = o.mode || 'Encode Unsigned LEB128';
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter a non-negative/signed integer or hex byte sequence.');
    if (mode.includes('Encode')) {
      let val = BigInt(raw);
      if (mode === 'Encode ZigZag Signed LEB128') {
        val = val >= 0n ? val * 2n : (-val) * 2n - 1n;
      } else if (val < 0n) throw Error('Unsigned LEB128 requires integer >= 0.');
      const out = [];
      do {
        let byte = Number(val & 0x7fn);
        val >>= 7n;
        if (val > 0n) byte |= 0x80;
        out.push(byte.toString(16).toUpperCase().padStart(2, '0'));
      } while (val > 0n);
      return out.join(' ');
    }
    const parts = raw.replace(/0x/gi, '').split(/[\s,;]+/).filter(Boolean);
    if (!parts.length || parts.some(p => !/^[0-9a-f]{2}$/i.test(p))) throw Error('Enter space-separated hex bytes (e.g. AC 02).');
    let result = 0n, shift = 0n;
    for (let i = 0; i < parts.length; i++) {
      const b = BigInt(parseInt(parts[i], 16));
      result |= (b & 0x7fn) << shift;
      shift += 7n;
      if ((b & 0x80n) === 0n) {
        if (i !== parts.length - 1) throw Error('Extra trailing bytes after varint terminator.');
        const signed = (result & 1n) ? -((result >> 1n) + 1n) : (result >> 1n);
        return mode.includes('ZigZag') ? signed.toString() : result.toString();
      }
      if (shift > 70n) throw Error('Varint exceeds 64-bit integer limit.');
    }
    throw Error('Unterminated varint (MSB 0x80 remains set).');
  }

  function bcdGrayCodec(input, o = {}) {
    const s = String(input ?? '').trim();
    if (!s) throw Error('Enter a non-negative integer, 4-bit grouped BCD, or binary Gray code.');
    const mode = o.mode || 'Decimal to Gray & BCD';
    if (mode === 'Decimal to Gray & BCD') {
      if (!/^\d+$/.test(s) || s.length > 15) throw Error('Enter a non-negative integer up to 15 digits.');
      const n = BigInt(s);
      const bin = n.toString(2);
      const gray = (n ^ (n >> 1n)).toString(2).padStart(bin.length, '0');
      const bcd = Array.from(s, d => Number(d).toString(2).padStart(4, '0')).join(' ');
      return [`Decimal: ${s}`, `Binary: ${bin}`, `Gray code: ${gray}`, `8421 Packed BCD: ${bcd}`].join('\n');
    }
    if (mode === 'Gray code binary to Decimal') {
      if (!/^[01]+$/.test(s)) throw Error('Enter binary 0/1 Gray code digits.');
      let g = BigInt('0b' + s), n = 0n;
      for (; g > 0n; g >>= 1n) n ^= g;
      return `Gray: ${s}\nBinary: ${n.toString(2)}\nDecimal: ${n.toString()}`;
    }
    const nibbles = s.replace(/\s+/g, '').match(/.{1,4}/g) || [];
    if (!nibbles.length || s.replace(/\s+/g, '').length % 4 !== 0 || nibbles.some(n => !/^[01]{4}$/.test(n) || parseInt(n, 2) > 9))
      throw Error('Enter valid 4-bit 8421 BCD nibbles (0000–1001).');
    return 'Decimal: ' + nibbles.map(n => parseInt(n, 2)).join('');
  }

  const handlers = {
    'image.tilt': tiltImage,
    'image.duotone': duotoneImage,
    'audio.dither': ditherWav,
    'audio.dtmf': generateDtmf,
    'design.shadowtext': cssTextShadow,
    'design.tint': colorTintRamp,
    'dev.spdx': classifySpdxLicense,
    'dev.editorconfig': editorConfigTool,
    'dev.murmurhash': murmurHashTool,
    'security.jwks': inspectJwks,
    'codec.varint': varintCodec,
    'codec.bcd': bcdGrayCodec
  };
  return {handlers, encodeWav8};
})();
if (typeof module !== 'undefined') module.exports = batch11a;
