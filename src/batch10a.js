'use strict';

const batch10a = (() => {
  const utf8 = new TextEncoder();
  const utf8Decode = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
  const sharedMedia = typeof module !== 'undefined' ? require('./media.js') : media;
  const sharedAudio = typeof module !== 'undefined' ? require('./audio.js') : audioTools;
  const util = typeof module !== 'undefined' ? require('./utilities.js') : utilities;

  async function buildSpriteSheet(files, o = {}) {
    const list = Array.isArray(files) ? files.filter(Boolean) : [files].filter(Boolean);
    if (list.length < 2) throw Error('Choose 2 to 24 PNG, JPEG, or WebP frames.');
    if (list.length > 24) throw Error('Select up to 24 sprite frames.');
    const ordered = o.order === 'Filename' ? [...list].sort((a, b) => a.name.localeCompare(b.name)) : list;
    const cols = Number.isInteger(o.cols) && o.cols > 0 ? o.cols : Math.ceil(Math.sqrt(ordered.length));
    const gap = Number.isInteger(o.gap) ? o.gap : 4;
    if (cols < 1 || cols > 24) throw Error('Columns must be between 1 and 24.');
    if (gap < 0 || gap > 64) throw Error('Cell gap must be between 0 and 64 px.');

    const decoded = [];
    try {
      for (const f of ordered) { o.check?.(); decoded.push(await sharedMedia.decode(f)); }
      const cellW = Math.max(...decoded.map(d => d.bitmap.width));
      const cellH = Math.max(...decoded.map(d => d.bitmap.height));
      const rows = Math.ceil(decoded.length / cols);
      const outW = cols * cellW + Math.max(0, cols - 1) * gap;
      const outH = rows * cellH + Math.max(0, rows - 1) * gap;
      if (outW > 8192 || outH > 8192 || outW * outH > 12000000)
        throw Error('Sprite sheet dimensions exceed 8192 px per side or 12 MP limit.');

      const ctx = sharedMedia.surface(outW, outH, true);
      const atlas = {};
      decoded.forEach((d, idx) => {
        const c = idx % cols, r = Math.floor(idx / cols);
        const x = c * (cellW + gap), y = r * (cellH + gap);
        const dx = x + Math.floor((cellW - d.bitmap.width) / 2);
        const dy = y + Math.floor((cellH - d.bitmap.height) / 2);
        ctx.drawImage(d.bitmap, dx, dy);
        atlas[ordered[idx].name || ('frame_' + idx)] = {x, y, w: d.bitmap.width, h: d.bitmap.height};
      });
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {
        blob,
        canvas: ctx.canvas,
        name: 'spritesheet.png',
        details: [
          `Sheet: ${outW} × ${outH} px (${cols} cols × ${rows} rows, cell ${cellW} × ${cellH}, gap ${gap} px)`,
          'Atlas JSON: ' + JSON.stringify(atlas)
        ],
        summary: `${decoded.length} sprites · ${outW}×${outH} PNG`
      };
    } finally {
      for (const d of decoded) d.bitmap.close();
    }
  }

  async function posterizeImage(file, o = {}) {
    const mode = o.mode || 'Posterize RGB';
    const levels = Number.isInteger(o.levels) ? o.levels : 4;
    const threshold = Number.isInteger(o.threshold) ? o.threshold : 128;
    if (levels < 2 || levels > 16) throw Error('Posterize levels must be between 2 and 16.');
    if (threshold < 0 || threshold > 255) throw Error('Binary threshold must be between 0 and 255.');

    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const ctx = sharedMedia.surface(w, h, false);
      ctx.drawImage(bitmap, 0, 0);
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      const step = 255 / (levels - 1);
      for (let i = 0; i < d.length; i += 4) {
        if ((i & 16383) === 0) o.check?.();
        if (mode === 'Binary Threshold') {
          const lum = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          const v = lum >= threshold ? 255 : 0;
          d[i] = d[i + 1] = d[i + 2] = v;
        } else {
          d[i] = Math.round(Math.round((d[i] / 255) * (levels - 1)) * step);
          d[i + 1] = Math.round(Math.round((d[i + 1] / 255) * (levels - 1)) * step);
          d[i + 2] = Math.round(Math.round((d[i + 2] / 255) * (levels - 1)) * step);
        }
      }
      ctx.putImageData(img, 0, 0);
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {
        blob,
        canvas: ctx.canvas,
        name: 'posterized.png',
        summary: `${w}×${h} · ${mode === 'Binary Threshold' ? 'Threshold ' + threshold : levels + ' levels'}`
      };
    } finally {
      bitmap.close();
    }
  }

  async function gainWav(file, o = {}) {
    if (!file || typeof file.arrayBuffer !== 'function') throw Error('Choose a WAV file.');
    const mode = o.mode || 'Gain + soft limiter';
    const gainDb = Number.isFinite(o.gainDb) ? o.gainDb : 3;
    if (gainDb < -40 || gainDb > 24) throw Error('Gain must be between -40 and +24 dB.');
    const parsed = sharedAudio.parseWavBytes(new Uint8Array(await file.arrayBuffer()));
    const {frames, channels: ch, sampleRate, samples} = parsed;
    const out = new Float32Array(samples.length);
    const lin = Math.pow(10, gainDb / 20);
    if (mode === 'Swap L/R channels') {
      if (ch < 2) throw Error('Swap L/R channels requires stereo (>= 2 channel) WAV audio.');
      for (let f = 0; f < frames; f++) {
        const base = f * ch;
        out[base] = samples[base + 1];
        out[base + 1] = samples[base];
        for (let c = 2; c < ch; c++) out[base + c] = samples[base + c];
      }
    } else if (mode === 'Invert phase (-1)') {
      for (let i = 0; i < samples.length; i++) out[i] = -samples[i];
    } else {
      const soft = mode !== 'Gain (hard clip)';
      for (let i = 0; i < samples.length; i++) {
        const v = samples[i] * lin;
        out[i] = soft ? (Math.abs(v) <= 0.9 ? v : Math.tanh(v)) : Math.max(-1, Math.min(1, v));
      }
    }
    const blob = sharedAudio.encodeWav16(out, ch, sampleRate);
    return {
      blob,
      audio: true,
      name: 'gain.wav',
      details: [`Action: ${mode}${mode.startsWith('Gain') ? ' (' + gainDb + ' dB)' : ''}`, `16-bit PCM WAV · ${ch} ch · ${sampleRate} Hz`],
      summary: `${mode} · ${parsed.duration.toFixed(2)} s`
    };
  }

  async function normalizeWav(file, o = {}) {
    if (!file || typeof file.arrayBuffer !== 'function') throw Error('Choose a WAV file.');
    const mode = o.mode || 'Peak normalize';
    const targetDb = Number.isFinite(o.targetDb) ? o.targetDb : (mode === 'RMS loudness' ? -14 : -1);
    if (targetDb < -36 || targetDb > -0.1) throw Error('Target level must be between -36 and -0.1 dBFS.');
    const parsed = sharedAudio.parseWavBytes(new Uint8Array(await file.arrayBuffer()));
    const {frames, channels: ch, sampleRate, samples} = parsed;
    const out = new Float32Array(samples.length);

    // Always subtract per-channel DC offset cleanly before scaling.
    for (let c = 0; c < ch; c++) {
      let sum = 0;
      for (let f = 0; f < frames; f++) sum += samples[f * ch + c];
      const mean = frames ? sum / frames : 0;
      for (let f = 0; f < frames; f++) out[f * ch + c] = samples[f * ch + c] - mean;
    }

    let gain = 1;
    if (mode === 'Peak normalize') {
      let peak = 0;
      for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
      if (peak > 1e-7) gain = Math.pow(10, targetDb / 20) / peak;
    } else if (mode === 'RMS loudness') {
      let sumSq = 0;
      for (let i = 0; i < out.length; i++) sumSq += out[i] * out[i];
      const rms = out.length ? Math.sqrt(sumSq / out.length) : 0;
      if (rms > 1e-7) gain = Math.pow(10, targetDb / 20) / rms;
    }
    if (gain !== 1) {
      for (let i = 0; i < out.length; i++) {
        const s = out[i] * gain;
        out[i] = Math.abs(s) > 0.99 ? Math.tanh(s) : s;
      }
    }
    const blob = sharedAudio.encodeWav16(out, ch, sampleRate);
    return {
      blob,
      audio: true,
      name: 'normalized.wav',
      details: [`Mode: ${mode} (target ${targetDb} dBFS, gain ${gain.toFixed(2)}x)`, `16-bit PCM WAV · ${ch} ch · ${sampleRate} Hz`],
      summary: `${mode} · ${parsed.duration.toFixed(2)} s`
    };
  }

  function cssClampCalc(_input, o = {}) {
    const minPx = Number(o.minPx ?? 16);
    const maxPx = Number(o.maxPx ?? 32);
    const minVw = Number(o.minVw ?? 375);
    const maxVw = Number(o.maxVw ?? 1440);
    const rootPx = Number(o.rootPx ?? 16);
    if (![minPx, maxPx, minVw, maxVw, rootPx].every(Number.isFinite) || minVw <= 0 || maxVw <= minVw || rootPx <= 0 || minPx <= 0 || maxPx < minPx)
      throw Error('Require 0 < minPx <= maxPx, 0 < minVw < maxVw, and rootPx > 0.');
    const slope = (maxPx - minPx) / (maxVw - minVw);
    const interceptRem = (minPx - slope * minVw) / rootPx;
    const minRem = (minPx / rootPx).toFixed(4).replace(/\.?0+$/, '');
    const maxRem = (maxPx / rootPx).toFixed(4).replace(/\.?0+$/, '');
    const vwTerm = (slope * 100).toFixed(4).replace(/\.?0+$/, '') + 'vw';
    const preferred = `${interceptRem >= 0 ? interceptRem.toFixed(4).replace(/\.?0+$/, '') + 'rem + ' : ''}${vwTerm}` +
      (interceptRem < 0 ? ` - ${Math.abs(interceptRem).toFixed(4).replace(/\.?0+$/, '')}rem` : '');
    const clampStr = `clamp(${minRem}rem, ${preferred}, ${maxRem}rem)`;
    const samples = [375, 768, 1024, 1440].map(vw => {
      const val = Math.min(maxPx, Math.max(minPx, slope * vw + (minPx - slope * minVw)));
      return `${vw}px viewport → ${val.toFixed(2)}px`;
    });
    return ['/* CSS Fluid Clamp */', `font-size: ${clampStr};`, '', 'Evaluated sizes:', ...samples].join('\n');
  }

  function cssPatternGen(_input, o = {}) {
    const mode = o.mode || 'Dots';
    const fg = util.parseColor(o.fgColor || '#315bdd');
    const bg = util.parseColor(o.bgColor || '#f4f7fb');
    const sz = Number.isInteger(o.sizePx) ? o.sizePx : 20;
    if (sz < 4 || sz > 200) throw Error('Pattern tile size must be between 4 and 200 px.');
    const fgS = `rgb(${fg.r}, ${fg.g}, ${fg.b})`;
    const bgS = `rgb(${bg.r}, ${bg.g}, ${bg.b})`;
    let img = '', extra = '';
    if (mode === 'Dots') {
      img = `radial-gradient(${fgS} 1.5px, transparent 1.5px)`;
      extra = `background-size: ${sz}px ${sz}px;`;
    } else if (mode === 'Grid') {
      img = `linear-gradient(to right, ${fgS} 1px, transparent 1px), linear-gradient(to bottom, ${fgS} 1px, transparent 1px)`;
      extra = `background-size: ${sz}px ${sz}px;`;
    } else if (mode === 'Diagonal stripes') {
      img = `repeating-linear-gradient(45deg, ${fgS} 0, ${fgS} 2px, transparent 2px, transparent ${sz}px)`;
    } else if (mode === 'Checkerboard') {
      img = `conic-gradient(${fgS} 90deg, ${bgS} 90deg 180deg, ${fgS} 180deg 270deg, ${bgS} 270deg)`;
      extra = `background-size: ${sz}px ${sz}px;`;
    } else throw Error('Select a valid pattern preset.');
    return [
      '/* Toolveris Pure CSS Background Pattern */',
      `background-color: ${bgS};`,
      `background-image: ${img};`,
      ...(extra ? [extra] : [])
    ].join('\n');
  }

  function cssKeyframesGen(_input, o = {}) {
    const mode = o.mode || 'Fade slide up';
    const dur = Number.isInteger(o.durationMs) ? o.durationMs : 450;
    if (dur < 50 || dur > 20000) throw Error('Duration must be between 50 and 20,000 ms.');
    const defs = {
      'Fade slide up': {name: 'tvFadeSlideUp', iter: '1 both', body: '  from { opacity: 0; transform: translateY(12px); }\n  to   { opacity: 1; transform: translateY(0); }'},
      'Pulse glow': {name: 'tvPulse', iter: 'infinite ease-in-out', body: '  0%, 100% { transform: scale(1); opacity: 1; }\n  50%      { transform: scale(1.04); opacity: 0.85; }'},
      'Bounce': {name: 'tvBounce', iter: 'infinite ease-in-out', body: '  0%, 100% { transform: translateY(0); }\n  50%      { transform: translateY(-10px); }'},
      'Spin': {name: 'tvSpin', iter: 'infinite linear', body: '  from { transform: rotate(0deg); }\n  to   { transform: rotate(360deg); }'},
      'Shimmer': {name: 'tvShimmer', iter: 'infinite linear', body: '  0%   { background-position: -200% 0; }\n  100% { background-position: 200% 0; }'}
    };
    const spec = defs[mode];
    if (!spec) throw Error('Select a valid animation preset.');
    return [
      `@keyframes ${spec.name} {\n${spec.body}\n}`,
      '',
      `.animate {\n  animation: ${spec.name} ${dur}ms ${spec.iter};\n}`,
      '',
      '@media (prefers-reduced-motion: reduce) {\n  .animate { animation: none; }\n}'
    ].join('\n');
  }

  function readSshChunk(bytes, state) {
    if (state.pos + 4 > bytes.length) throw Error('Truncated OpenSSH key length field.');
    const len = new DataView(bytes.buffer, bytes.byteOffset + state.pos, 4).getUint32(0);
    state.pos += 4;
    if (state.pos + len > bytes.length) throw Error('Truncated OpenSSH key payload chunk.');
    const slice = bytes.subarray(state.pos, state.pos + len);
    state.pos += len;
    return slice;
  }

  async function inspectSshKey(input) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste a single-line OpenSSH public key (e.g. ssh-ed25519 AAAA...).');
    const parts = raw.split(/\s+/);
    if (parts.length < 2) throw Error('Expected "<algorithm> <base64> [comment]".');
    const [alg, b64, ...rest] = parts;
    let bytes;
    try { bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); }
    catch { throw Error('Invalid Base64 in OpenSSH public key.'); }
    const st = {pos: 0};
    const wireAlg = utf8Decode.decode(readSshChunk(bytes, st));
    if (wireAlg !== alg) throw Error(`Key header "${alg}" does not match wire algorithm "${wireAlg}".`);

    let detail = 'Type: ' + wireAlg;
    if (wireAlg === 'ssh-ed25519') {
      const pk = readSshChunk(bytes, st);
      if (pk.length !== 32) throw Error('Ed25519 public key must be 32 bytes.');
      detail += ' · 256-bit Ed25519 key';
    } else if (wireAlg === 'ssh-rsa') {
      const exp = readSshChunk(bytes, st);
      const mod = readSshChunk(bytes, st);
      const modBits = (mod[0] === 0 ? mod.length - 1 : mod.length) * 8;
      detail += ` · RSA modulus ~${modBits} bits · exponent bytes: ${exp.length}`;
    } else if (wireAlg.startsWith('ecdsa-sha2-')) {
      const curve = utf8Decode.decode(readSshChunk(bytes, st));
      const point = readSshChunk(bytes, st);
      detail += ` · Curve ${curve} · Q point ${point.length} bytes`;
    } else {
      detail += ` · Wire bytes: ${bytes.length}`;
    }
    const sha = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    let bin = '';
    for (const b of sha) bin += String.fromCharCode(b);
    return [
      detail,
      'Comment: ' + (rest.length ? rest.join(' ') : '(none)'),
      'Wire blob size: ' + bytes.length + ' bytes',
      'SHA256 fingerprint: SHA256:' + btoa(bin).replace(/=+$/, '')
    ].join('\n');
  }

  function readDerTLV(bytes, pos) {
    if (pos >= bytes.length) throw Error('Truncated ASN.1 DER structure.');
    const tag = bytes[pos++];
    let len = bytes[pos++];
    if (len & 0x80) {
      const count = len & 0x7f;
      if (count === 0 || count > 4 || pos + count > bytes.length) throw Error('Unsupported DER length encoding.');
      len = 0;
      for (let i = 0; i < count; i++) len = (len << 8) | bytes[pos++];
    }
    if (pos + len > bytes.length) throw Error('DER length exceeds input buffer.');
    return {tag, headerLen: pos, valStart: pos, valEnd: pos + len, next: pos + len};
  }

  function parseDerOid(bytes) {
    if (!bytes.length) return '';
    const first = bytes[0];
    const parts = [Math.floor(first / 40), first % 40];
    let val = 0;
    for (let i = 1; i < bytes.length; i++) {
      val = (val << 7) | (bytes[i] & 0x7f);
      if ((bytes[i] & 0x80) === 0) { parts.push(val); val = 0; }
    }
    return parts.join('.');
  }

  const OIDS = {
    '2.5.4.3': 'CN', '2.5.4.6': 'C', '2.5.4.10': 'O', '2.5.4.11': 'OU',
    '1.2.840.113549.1.1.1': 'rsaEncryption', '1.2.840.113549.1.1.11': 'sha256WithRSAEncryption',
    '1.2.840.10045.2.1': 'ecPublicKey', '1.2.840.10045.4.3.2': 'ecdsa-with-SHA256',
    '1.3.101.112': 'Ed25519'
  };

  function parseRdnName(bytes, start, end) {
    const pairs = [];
    let p = start;
    while (p < end) {
      const set = readDerTLV(bytes, p);
      if (set.tag === 0x31) {
        const attr = readDerTLV(bytes, set.valStart);
        const oidTlv = readDerTLV(bytes, attr.valStart);
        const valTlv = readDerTLV(bytes, oidTlv.next);
        const oid = parseDerOid(bytes.subarray(oidTlv.valStart, oidTlv.valEnd));
        const val = new TextDecoder().decode(bytes.subarray(valTlv.valStart, valTlv.valEnd));
        pairs.push((OIDS[oid] || oid) + '=' + val);
      }
      p = set.next;
    }
    return pairs.join(', ') || '(empty)';
  }

  function formatDerTime(tag, slice) {
    const s = String.fromCharCode(...slice);
    if (tag === 0x17 && s.length >= 13) {
      const yr = Number(s.slice(0, 2));
      return `${yr >= 50 ? 1900 + yr : 2000 + yr}-${s.slice(2, 4)}-${s.slice(4, 6)} ${s.slice(6, 8)}:${s.slice(8, 10)}:${s.slice(10, 12)} UTC`;
    }
    if (tag === 0x18 && s.length >= 15) {
      return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)} UTC`;
    }
    return s;
  }

  async function inspectX509(input) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste a PEM certificate or raw Base64 X.509 DER.');
    const body = raw.replace(/-----BEGIN [A-Z0-9 ]+-----/g, '').replace(/-----END [A-Z0-9 ]+-----/g, '').replace(/\s+/g, '');
    let bytes;
    try { bytes = Uint8Array.from(atob(body), c => c.charCodeAt(0)); }
    catch { throw Error('Invalid Base64 certificate data.'); }

    const cert = readDerTLV(bytes, 0);
    if (cert.tag !== 0x30) throw Error('Expected X.509 outer ASN.1 SEQUENCE.');
    const tbs = readDerTLV(bytes, cert.valStart);
    if (tbs.tag !== 0x30) throw Error('Expected TBSCertificate SEQUENCE.');
    let p = tbs.valStart;
    let first = readDerTLV(bytes, p);
    let version = 1;
    if (first.tag === 0xa0) {
      const verInt = readDerTLV(bytes, first.valStart);
      version = (bytes[verInt.valStart] || 0) + 1;
      p = first.next;
    }
    const serialTlv = readDerTLV(bytes, p);
    const serial = Array.from(bytes.subarray(serialTlv.valStart, serialTlv.valEnd), b => b.toString(16).padStart(2, '0')).join(':');
    const sigAlgTlv = readDerTLV(bytes, serialTlv.next);
    const sigOidTlv = readDerTLV(bytes, sigAlgTlv.valStart);
    const sigOid = parseDerOid(bytes.subarray(sigOidTlv.valStart, sigOidTlv.valEnd));
    const issuerTlv = readDerTLV(bytes, sigAlgTlv.next);
    const validityTlv = readDerTLV(bytes, issuerTlv.next);
    const notBefore = readDerTLV(bytes, validityTlv.valStart);
    const notAfter = readDerTLV(bytes, notBefore.next);
    const subjectTlv = readDerTLV(bytes, validityTlv.next);
    const spkiTlv = readDerTLV(bytes, subjectTlv.next);
    const spkiAlgSeq = readDerTLV(bytes, spkiTlv.valStart);
    const spkiOidTlv = readDerTLV(bytes, spkiAlgSeq.valStart);
    const keyOid = parseDerOid(bytes.subarray(spkiOidTlv.valStart, spkiOidTlv.valEnd));

    const sha = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const fp = Array.from(sha, b => b.toString(16).padStart(2, '0').toUpperCase()).join(':');
    return [
      `X.509 v${version} Certificate (${bytes.length} bytes DER)`,
      'Serial: ' + (serial || '00'),
      'Issuer: ' + parseRdnName(bytes, issuerTlv.valStart, issuerTlv.valEnd),
      'Subject: ' + parseRdnName(bytes, subjectTlv.valStart, subjectTlv.valEnd),
      'Valid from: ' + formatDerTime(notBefore.tag, bytes.subarray(notBefore.valStart, notBefore.valEnd)),
      'Valid until: ' + formatDerTime(notAfter.tag, bytes.subarray(notAfter.valStart, notAfter.valEnd)),
      'Signature alg: ' + (OIDS[sigOid] || sigOid),
      'Public key alg: ' + (OIDS[keyOid] || keyOid),
      'SHA-256 fingerprint: ' + fp
    ].join('\n');
  }

  function unicodeNormalizer(input, o = {}) {
    const s = String(input ?? '');
    if (!s) throw Error('Enter Unicode text to normalize and inspect.');
    const form = o.mode || 'NFC';
    if (!['NFC', 'NFD', 'NFKC', 'NFKD'].includes(form)) throw Error('Select NFC, NFD, NFKC, or NFKD.');
    const normalized = s.normalize(form);
    const cps = Array.from(normalized, ch => 'U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'));
    const marks = (normalized.match(/\p{M}/gu) || []).length;
    return [
      normalized,
      '',
      `Form: ${form} · Equal to input: ${normalized === s ? 'Yes' : 'No'}`,
      `Code points: ${cps.length} · UTF-16 units: ${normalized.length} · UTF-8 bytes: ${utf8.encode(normalized).length} · Combining marks: ${marks}`,
      `Hex points: ${cps.slice(0, 64).join(' ')}${cps.length > 64 ? ' ...' : ''}`
    ].join('\n');
  }

  function quotedPrintable(input, o = {}) {
    const mode = o.mode || 'Encode';
    const raw = String(input ?? '');
    if (mode === 'Encode') {
      const bytes = utf8.encode(raw);
      let line = '', out = [];
      const flushPush = tok => {
        if (line.length + tok.length > 75) { out.push(line + '='); line = ''; }
        line += tok;
      };
      for (const b of bytes) {
        if (b === 10) { out.push(line); line = ''; continue; }
        if (b === 13) continue;
        if ((b >= 33 && b <= 60) || (b >= 62 && b <= 126) || b === 32 || b === 9) flushPush(String.fromCharCode(b));
        else flushPush('=' + b.toString(16).toUpperCase().padStart(2, '0'));
      }
      out.push(line);
      return out.join('\n');
    }
    const unwrapped = raw.replace(/=\r?\n/g, '');
    const bytes = [];
    for (let i = 0; i < unwrapped.length; i++) {
      if (unwrapped[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(unwrapped.slice(i + 1, i + 3))) {
        bytes.push(parseInt(unwrapped.slice(i + 1, i + 3), 16));
        i += 2;
      } else {
        for (const b of utf8.encode(unwrapped[i])) bytes.push(b);
      }
    }
    return utf8Decode.decode(new Uint8Array(bytes));
  }

  const Z85 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?&<>()[]{}@%$#';
  function ascii85Codec(input, o = {}) {
    const mode = o.mode || 'Ascii85 Encode';
    const raw = String(input ?? '');
    if (mode === 'Z85 Encode') {
      const b = utf8.encode(raw);
      if (b.length % 4 !== 0) throw Error('Z85 encoding requires byte length to be a multiple of 4 (got ' + b.length + ').');
      let out = '';
      for (let i = 0; i < b.length; i += 4) {
        let v = (((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3]) >>> 0;
        let grp = '';
        for (let k = 0; k < 5; k++) { grp = Z85[v % 85] + grp; v = Math.floor(v / 85); }
        out += grp;
      }
      return out;
    }
    if (mode === 'Z85 Decode') {
      const s = raw.trim();
      if (s.length % 5 !== 0) throw Error('Z85 input length must be a multiple of 5 characters.');
      const out = [];
      for (let i = 0; i < s.length; i += 5) {
        let v = 0;
        for (let k = 0; k < 5; k++) {
          const d = Z85.indexOf(s[i + k]);
          if (d < 0) throw Error('Invalid Z85 character.');
          v = v * 85 + d;
        }
        if (v > 0xffffffff) throw Error('Z85 block overflows 32-bit unsigned integer.');
        out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
      }
      return utf8Decode.decode(new Uint8Array(out));
    }
    if (mode === 'Ascii85 Encode') {
      const b = utf8.encode(raw);
      let out = '<~';
      for (let i = 0; i < b.length; i += 4) {
        const rem = Math.min(4, b.length - i);
        const pad = [b[i] || 0, b[i + 1] || 0, b[i + 2] || 0, b[i + 3] || 0];
        let v = (((pad[0] << 24) >>> 0) + (pad[1] << 16) + (pad[2] << 8) + pad[3]) >>> 0;
        if (v === 0 && rem === 4) { out += 'z'; continue; }
        const chars = [];
        for (let k = 0; k < 5; k++) { chars.unshift(String.fromCharCode(33 + (v % 85))); v = Math.floor(v / 85); }
        out += chars.slice(0, rem + 1).join('');
      }
      return out + '~>';
    }
    if (mode === 'Ascii85 Decode') {
      const clean = raw.trim().replace(/^<~/, '').replace(/~>$/, '').replace(/\s+/g, '');
      const out = [];
      let grp = [];
      for (const ch of clean) {
        if (ch === 'z') {
          if (grp.length) throw Error('Ascii85 "z" shorthand cannot appear inside a partial tuple.');
          out.push(0, 0, 0, 0);
          continue;
        }
        const code = ch.charCodeAt(0) - 33;
        if (code < 0 || code > 84) throw Error('Invalid Ascii85 character: ' + JSON.stringify(ch));
        grp.push(code);
        if (grp.length === 5) {
          let v = 0;
          for (const d of grp) v = v * 85 + d;
          if (v > 0xffffffff) throw Error('Ascii85 tuple overflow.');
          out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
          grp = [];
        }
      }
      if (grp.length === 1) throw Error('Invalid trailing Ascii85 group of length 1.');
      if (grp.length > 1) {
        const keep = grp.length - 1;
        while (grp.length < 5) grp.push(84);
        let v = 0;
        for (const d of grp) v = v * 85 + d;
        const tail = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
        out.push(...tail.slice(0, keep));
      }
      return utf8Decode.decode(new Uint8Array(out));
    }
    throw Error('Select a valid Ascii85 / Z85 mode.');
  }

  const handlers = {
    'image.sprite': buildSpriteSheet,
    'image.posterize': posterizeImage,
    'audio.gain': gainWav,
    'audio.normalize': normalizeWav,
    'design.clamp': cssClampCalc,
    'design.pattern': cssPatternGen,
    'design.keyframes': cssKeyframesGen,
    'security.sshkey': inspectSshKey,
    'security.x509': inspectX509,
    'codec.unicode': unicodeNormalizer,
    'codec.qp': quotedPrintable,
    'codec.ascii85': ascii85Codec
  };
  return {handlers, ascii85Codec, readDerTLV};
})();
if (typeof module !== 'undefined') module.exports = batch10a;
