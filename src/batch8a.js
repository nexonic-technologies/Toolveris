'use strict';

const batch8a = (() => {
  const utf8 = new TextEncoder();
  const utf8Decode = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
  const sharedMedia = typeof module !== 'undefined' ? require('./media.js') : media;
  const sharedAudio = typeof module !== 'undefined' ? require('./audio.js') : audioTools;
  const util = typeof module !== 'undefined' ? require('./utilities.js') : utilities;

  const clampByte = v => v < 0 ? 0 : v > 255 ? 255 : Math.round(v);

  async function filterImage(file, o = {}) {
    const mode = o.mode || 'Grayscale';
    const amount = Number.isFinite(o.amount) ? o.amount : 100;
    if (amount < 0 || amount > 100) throw Error('Intensity must be between 0% and 100%.');
    const factor = amount / 100;
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const ctx = sharedMedia.surface(w, h, false);
      ctx.drawImage(bitmap, 0, 0);
      const img = ctx.getImageData(0, 0, w, h);
      const src = new Uint8ClampedArray(img.data);
      const dst = img.data;
      const k = mode === 'Sharpen' ? [0, -1, 0, -1, 5, -1, 0, -1, 0] : [1, 1, 1, 1, 1, 1, 1, 1, 1];
      const div = mode === 'Sharpen' ? 1 : 9;

      for (let y = 0; y < h; y++) {
        if (y % 64 === 0) o.check?.();
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const r = src[i], g = src[i + 1], b = src[i + 2];
          let tr = r, tg = g, tb = b;
          if (mode === 'Grayscale') {
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            tr = tg = tb = lum;
          } else if (mode === 'Sepia') {
            tr = 0.393 * r + 0.769 * g + 0.189 * b;
            tg = 0.349 * r + 0.686 * g + 0.168 * b;
            tb = 0.272 * r + 0.534 * g + 0.131 * b;
          } else if (mode === 'Invert') {
            tr = 255 - r; tg = 255 - g; tb = 255 - b;
          } else if (mode === 'Blur (Box 3x3)' || mode === 'Sharpen') {
            let sr = 0, sg = 0, sb = 0, idx = 0;
            for (let ky = -1; ky <= 1; ky++) {
              const py = y + ky < 0 ? 0 : y + ky >= h ? h - 1 : y + ky;
              for (let kx = -1; kx <= 1; kx++) {
                const px = x + kx < 0 ? 0 : x + kx >= w ? w - 1 : x + kx;
                const p = (py * w + px) * 4;
                const wgt = k[idx++];
                sr += src[p] * wgt;
                sg += src[p + 1] * wgt;
                sb += src[p + 2] * wgt;
              }
            }
            tr = sr / div; tg = sg / div; tb = sb / div;
          } else {
            throw Error('Select a supported filter preset.');
          }
          dst[i] = clampByte(r + (tr - r) * factor);
          dst[i + 1] = clampByte(g + (tg - g) * factor);
          dst[i + 2] = clampByte(b + (tb - b) * factor);
        }
      }
      ctx.putImageData(img, 0, 0);
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {blob, canvas: ctx.canvas, name: 'filtered.png', summary: w + 'x' + h + ' · ' + mode + ' (' + amount + '%)'};
    } finally {
      bitmap.close();
    }
  }

  async function pixelateImage(file, o = {}) {
    const blockSize = Number.isInteger(o.blockSize) ? o.blockSize : 12;
    if (blockSize < 2 || blockSize > 128) throw Error('Block size must be between 2 and 128 px.');
    const region = o.mode || 'Full image';
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const ctx = sharedMedia.surface(w, h, false);
      ctx.drawImage(bitmap, 0, 0);
      let rx = 0, ry = 0, rw = w, rh = h;
      if (region === 'Center 50%') {
        rx = Math.floor(w * 0.25); ry = Math.floor(h * 0.25);
        rw = Math.max(1, Math.floor(w * 0.5)); rh = Math.max(1, Math.floor(h * 0.5));
      } else if (region === 'Top strip') {
        rh = Math.max(1, Math.floor(h * 0.35));
      } else if (region === 'Bottom strip') {
        ry = Math.floor(h * 0.65); rh = Math.max(1, h - ry);
      } else if (region !== 'Full image') {
        throw Error('Select a valid target region.');
      }

      const img = ctx.getImageData(0, 0, w, h);
      const data = img.data;
      for (let by = ry; by < ry + rh; by += blockSize) {
        o.check?.();
        const yEnd = Math.min(ry + rh, by + blockSize);
        for (let bx = rx; bx < rx + rw; bx += blockSize) {
          const xEnd = Math.min(rx + rw, bx + blockSize);
          let sr = 0, sg = 0, sb = 0, sa = 0, count = 0;
          for (let y = by; y < yEnd; y++) {
            for (let x = bx; x < xEnd; x++) {
              const p = (y * w + x) * 4;
              sr += data[p]; sg += data[p + 1]; sb += data[p + 2]; sa += data[p + 3];
              count++;
            }
          }
          const ar = Math.round(sr / count), ag = Math.round(sg / count), ab = Math.round(sb / count), aa = Math.round(sa / count);
          for (let y = by; y < yEnd; y++) {
            for (let x = bx; x < xEnd; x++) {
              const p = (y * w + x) * 4;
              data[p] = ar; data[p + 1] = ag; data[p + 2] = ab; data[p + 3] = aa;
            }
          }
        }
      }
      ctx.putImageData(img, 0, 0);
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {blob, canvas: ctx.canvas, name: 'pixelated.png', summary: w + 'x' + h + ' · ' + blockSize + ' px · ' + region};
    } finally {
      bitmap.close();
    }
  }

  function buildIcoBytes(entries) {
    const headerSize = 6 + entries.length * 16;
    const total = headerSize + entries.reduce((sum, e) => sum + e.bytes.length, 0);
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    dv.setUint16(0, 0, true);
    dv.setUint16(2, 1, true);
    dv.setUint16(4, entries.length, true);
    let dataOff = headerSize;
    entries.forEach((e, i) => {
      const base = 6 + i * 16;
      out[base] = e.size >= 256 ? 0 : e.size;
      out[base + 1] = e.size >= 256 ? 0 : e.size;
      out[base + 2] = 0;
      out[base + 3] = 0;
      dv.setUint16(base + 4, 1, true);
      dv.setUint16(base + 6, 32, true);
      dv.setUint32(base + 8, e.bytes.length, true);
      dv.setUint32(base + 12, dataOff, true);
      out.set(e.bytes, dataOff);
      dataOff += e.bytes.length;
    });
    return out;
  }

  async function buildFaviconIco(file, o = {}) {
    const sizes = o.mode === 'Single 32 px' ? [32] : o.mode === 'Desktop suite (16, 32, 48, 64 px)' ? [16, 32, 48, 64] : [16, 32, 48];
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const entries = [];
      let previewCanvas = null;
      for (const sz of sizes) {
        o.check?.();
        const ctx = sharedMedia.surface(sz, sz, true);
        const scale = Math.min(sz / bitmap.width, sz / bitmap.height);
        const dw = Math.max(1, Math.round(bitmap.width * scale));
        const dh = Math.max(1, Math.round(bitmap.height * scale));
        const dx = Math.floor((sz - dw) / 2);
        const dy = Math.floor((sz - dh) / 2);
        ctx.drawImage(bitmap, dx, dy, dw, dh);
        const pngBlob = await sharedMedia.encode(ctx.canvas, 'image/png');
        entries.push({size: sz, bytes: new Uint8Array(await pngBlob.arrayBuffer())});
        previewCanvas = ctx.canvas;
      }
      const ico = buildIcoBytes(entries);
      return {
        blob: new Blob([ico], {type: 'image/x-icon'}),
        canvas: previewCanvas,
        name: 'favicon.ico',
        details: entries.map(e => e.size + 'x' + e.size + ' px PNG entry · ' + e.bytes.length + ' bytes'),
        summary: entries.length + ' icon sizes (' + sizes.join(', ') + ' px) · ICO'
      };
    } finally {
      bitmap.close();
    }
  }

  async function reverseWav(file) {
    if (!file || typeof file.arrayBuffer !== 'function') throw Error('Choose a WAV file.');
    const parsed = sharedAudio.parseWavBytes(new Uint8Array(await file.arrayBuffer()));
    const {frames, channels: ch, sampleRate, samples} = parsed;
    const out = new Float32Array(samples.length);
    for (let f = 0; f < frames; f++) {
      const src = (frames - 1 - f) * ch;
      const dst = f * ch;
      for (let c = 0; c < ch; c++) out[dst + c] = samples[src + c];
    }
    const blob = sharedAudio.encodeWav16(out, ch, sampleRate);
    return {
      blob,
      audio: true,
      name: 'reversed.wav',
      details: [
        'Frames reversed: ' + frames.toLocaleString('en-US'),
        'Format: 16-bit PCM WAV · ' + ch + ' ch · ' + sampleRate + ' Hz · ' + parsed.duration.toFixed(3) + ' s'
      ],
      summary: parsed.duration.toFixed(2) + ' s reversed · ' + ch + ' ch WAV'
    };
  }

  async function speedWav(file, o = {}) {
    if (!file || typeof file.arrayBuffer !== 'function') throw Error('Choose a WAV file.');
    const speed = Number.isFinite(o.speed) ? o.speed : 1.25;
    if (speed < 0.25 || speed > 4) throw Error('Speed factor must be between 0.25 and 4.00.');
    const parsed = sharedAudio.parseWavBytes(new Uint8Array(await file.arrayBuffer()));
    const {frames, channels: inCh, sampleRate, samples} = parsed;
    const mono = o.mode === 'Mix to mono' && inCh > 1;
    const outCh = mono ? 1 : inCh;
    const outFrames = Math.max(1, Math.round(frames / speed));
    if (outFrames > 192000 * 300) throw Error('Resampled audio exceeds 5 minute buffer limit.');
    const out = new Float32Array(outFrames * outCh);
    for (let f = 0; f < outFrames; f++) {
      const pos = Math.min(frames - 1, f * speed);
      const i0 = Math.floor(pos);
      const i1 = Math.min(frames - 1, i0 + 1);
      const frac = pos - i0;
      if (mono) {
        let sum = 0;
        for (let c = 0; c < inCh; c++) sum += samples[i0 * inCh + c] * (1 - frac) + samples[i1 * inCh + c] * frac;
        out[f] = sum / inCh;
      } else {
        for (let c = 0; c < inCh; c++) {
          out[f * inCh + c] = samples[i0 * inCh + c] * (1 - frac) + samples[i1 * inCh + c] * frac;
        }
      }
    }
    const blob = sharedAudio.encodeWav16(out, outCh, sampleRate);
    const outDur = outFrames / sampleRate;
    return {
      blob,
      audio: true,
      name: 'resampled.wav',
      details: [
        'Speed factor: ' + speed.toFixed(2) + 'x (' + parsed.duration.toFixed(3) + ' s → ' + outDur.toFixed(3) + ' s)',
        'Channels: ' + inCh + ' → ' + outCh + ' · Sample rate: ' + sampleRate + ' Hz'
      ],
      summary: speed.toFixed(2) + 'x · ' + outDur.toFixed(2) + ' s · ' + outCh + ' ch WAV'
    };
  }

  function rgbToHsl(r, g, b) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn), d = max - min;
    const l = (max + min) / 2;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    let h = 0;
    if (d !== 0) {
      h = max === rn ? ((gn - bn) / d + (gn < bn ? 6 : 0)) : max === gn ? ((bn - rn) / d + 2) : ((rn - gn) / d + 4);
      h *= 60;
    }
    return [h, s * 100, l * 100];
  }

  function hslToHex(h, s, l) {
    const hue = ((h % 360) + 360) % 360;
    const sat = Math.max(0, Math.min(100, s)) / 100;
    const light = Math.max(0, Math.min(100, l)) / 100;
    const c = (1 - Math.abs(2 * light - 1)) * sat;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m0 = light - c / 2;
    const [r1, g1, b1] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x]
      : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
    const hex2 = n => clampByte((n + m0) * 255).toString(16).padStart(2, '0');
    return '#' + hex2(r1) + hex2(g1) + hex2(b1);
  }

  function contrastVs(hex, targetLum) {
    const [r, g, b] = hex.slice(1).match(/../g).map(p => {
      const v = parseInt(p, 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return (Math.max(lum, targetLum) + 0.05) / (Math.min(lum, targetLum) + 0.05);
  }

  function generatePalette(input, o = {}) {
    const raw = String(input ?? '').trim() || '#315bdd';
    const {r, g, b} = util.parseColor(raw);
    const [h, s, l] = rgbToHsl(r, g, b);
    const mode = o.mode || 'Complementary';
    let swatches = [];
    if (mode === 'Complementary') swatches = [[h, s, l], [h + 180, s, l], [h, Math.max(15, s * 0.7), Math.min(92, l + 28)], [h + 180, Math.max(15, s * 0.7), Math.max(14, l - 22)]];
    else if (mode === 'Analogous') swatches = [[h - 30, s, l], [h, s, l], [h + 30, s, l], [h + 60, s * 0.85, l]];
    else if (mode === 'Triadic') swatches = [[h, s, l], [h + 120, s, l], [h + 240, s, l]];
    else if (mode === 'Split-complementary') swatches = [[h, s, l], [h + 150, s, l], [h + 210, s, l]];
    else if (mode === 'Tetradic') swatches = [[h, s, l], [h + 90, s, l], [h + 180, s, l], [h + 270, s, l]];
    else if (mode === 'Monochromatic') swatches = [[h, s, 90], [h, s, 72], [h, s, l], [h, s, 32], [h, s, 16]];
    else throw Error('Select a palette harmony.');

    const lines = ['Harmony: ' + mode + ' (base ' + hslToHex(h, s, l) + ' · hsl(' + Math.round(h) + ', ' + Math.round(s) + '%, ' + Math.round(l) + '%))', ''];
    const css = [':root {'];
    swatches.forEach((sw, idx) => {
      const hex = hslToHex(sw[0], sw[1], sw[2]);
      const vsWhite = contrastVs(hex, 1);
      const vsDark = contrastVs(hex, 0.0176);
      lines.push((idx + 1) + '. ' + hex + '  |  on #ffffff: ' + vsWhite.toFixed(2) + ':1  |  on #172640: ' + vsDark.toFixed(2) + ':1');
      css.push('  --color-' + (idx + 1) + ': ' + hex + ';');
    });
    css.push('}');
    return lines.join('\n') + '\n\n' + css.join('\n');
  }

  function gcd(a, b) {
    let x = Math.abs(a), y = Math.abs(b);
    while (y) [x, y] = [y, x % y];
    return x || 1;
  }

  function aspectCalculator(_input, o = {}) {
    const w = Math.round(Number(o.width || 1920));
    const h = Math.round(Number(o.height || 1080));
    if (!Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1 || w > 1000000 || h > 1000000)
      throw Error('Width and height must be positive integers up to 1,000,000.');
    const d = gcd(w, h);
    const rw = w / d, rh = h / d;
    const dec = w / h;
    const presets = [['16:9', 16 / 9], ['16:10', 16 / 10], ['4:3', 4 / 3], ['3:2', 3 / 2], ['21:9', 21 / 9], ['1:1', 1], ['9:16', 9 / 16], ['4:5', 0.8]];
    presets.sort((a, b) => Math.abs(a[1] - dec) - Math.abs(b[1] - dec));
    const lines = [
      'Dimensions: ' + w + ' × ' + h + ' px',
      'Exact ratio: ' + rw + ':' + rh + ' (' + dec.toFixed(4) + ':1)',
      'Orientation: ' + (w > h ? 'Landscape' : w < h ? 'Portrait' : 'Square'),
      'Total pixels: ' + (w * h).toLocaleString('en-US') + ' (' + ((w * h) / 1e6).toFixed(2) + ' MP)',
      'Nearest standard preset: ' + presets[0][0] + ' (' + presets[0][1].toFixed(4) + ':1)'
    ];
    const tw = Number(o.targetWidth || 0), th = Number(o.targetHeight || 0);
    if (tw > 0) lines.push('Scaled to width ' + Math.round(tw) + ' px → ' + Math.round(tw) + ' × ' + Math.max(1, Math.round((tw * h) / w)) + ' px');
    if (th > 0) lines.push('Scaled to height ' + Math.round(th) + ' px → ' + Math.max(1, Math.round((th * w) / h)) + ' × ' + Math.round(th) + ' px');
    return lines.join('\n');
  }

  function glassCss(_input, o = {}) {
    const tint = util.parseColor(o.tintColor || '#ffffff');
    const opacity = Number.isFinite(o.opacity) ? o.opacity : 72;
    const blur = Number.isFinite(o.blur) ? o.blur : 14;
    const borderOpacity = Number.isFinite(o.borderOpacity) ? o.borderOpacity : 35;
    if (opacity < 0 || opacity > 100 || borderOpacity < 0 || borderOpacity > 100)
      throw Error('Opacity percentages must be between 0 and 100.');
    if (blur < 0 || blur > 80) throw Error('Blur radius must be between 0 and 80 px.');
    const a = (opacity / 100).toFixed(2).replace(/\.?0+$/, '');
    const ba = (borderOpacity / 100).toFixed(2).replace(/\.?0+$/, '');
    const bg = `rgba(${tint.r}, ${tint.g}, ${tint.b}, ${a})`;
    const border = `1px solid rgba(${tint.r}, ${tint.g}, ${tint.b}, ${ba})`;
    return [
      '/* Toolveris Glass Surface CSS */',
      `background: ${bg};`,
      `backdrop-filter: blur(${blur}px) saturate(140%);`,
      `-webkit-backdrop-filter: blur(${blur}px) saturate(140%);`,
      `border: ${border};`,
      'border-radius: 16px;',
      'box-shadow: 0 12px 32px rgba(23, 38, 64, 0.12);',
      '',
      'Note: Ensure underlying page backgrounds preserve >= 4.5:1 text contrast.'
    ].join('\n');
  }

  async function pbkdf2Derive(input, o = {}) {
    const algo = o.mode || 'SHA-256';
    if (!['SHA-256', 'SHA-512'].includes(algo)) throw Error('Select SHA-256 or SHA-512.');
    const password = o.password || String(input ?? '');
    if (!password) throw Error('Enter a password or secret input.');
    const saltStr = String(o.salt ?? 'toolveris-salt');
    const iterations = Number.isInteger(o.iterations) ? o.iterations : 210000;
    const bits = Number(o.bits || 256);
    if (iterations < 1000 || iterations > 1000000) throw Error('Iterations must be between 1,000 and 1,000,000.');
    if (![128, 256, 512].includes(bits)) throw Error('Key length must be 128, 256, or 512 bits.');
    const keyMat = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveBits']);
    const derived = new Uint8Array(await crypto.subtle.deriveBits({
      name: 'PBKDF2',
      hash: algo,
      salt: utf8.encode(saltStr),
      iterations
    }, keyMat, bits));
    const hex = Array.from(derived, b => b.toString(16).padStart(2, '0')).join('');
    let bin = '';
    for (const b of derived) bin += String.fromCharCode(b);
    return [
      'Algorithm: PBKDF2-HMAC-' + algo,
      'Iterations: ' + iterations.toLocaleString('en-US'),
      'Salt: ' + JSON.stringify(saltStr),
      'Length: ' + bits + ' bits (' + derived.length + ' bytes)',
      'Hex: ' + hex,
      'Base64: ' + btoa(bin)
    ].join('\n');
  }

  const b64uToBytes = s => {
    const norm = String(s ?? '').trim().replace(/-/g, '+').replace(/_/g, '/');
    const pad = norm + '='.repeat((4 - (norm.length % 4)) % 4);
    const bin = atob(pad);
    return Uint8Array.from(bin, c => c.charCodeAt(0));
  };
  const bytesToB64u = bytes => {
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };

  async function ecdsaTool(input, o = {}) {
    const mode = o.mode || 'Generate keypair';
    if (mode === 'Generate keypair') {
      const kp = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, true, ['sign', 'verify']);
      const pubJwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
      const privJwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
      return JSON.stringify({curve: 'P-256', publicJwk: pubJwk, privateJwk: privJwk}, null, 2);
    }
    const msg = String(input ?? '');
    if (!msg) throw Error('Enter message text to sign or verify.');
    let rawKey = String(o.other ?? '').trim();
    if (!rawKey) throw Error('Paste a P-256 JWK object in the second field.');
    let jwk;
    try {
      const parsed = JSON.parse(rawKey);
      jwk = mode === 'Sign text' ? (parsed.privateJwk || parsed) : (parsed.publicJwk || parsed);
    } catch {
      throw Error('Key must be valid JWK JSON.');
    }
    if (mode === 'Sign text') {
      const key = await crypto.subtle.importKey('jwk', jwk, {name: 'ECDSA', namedCurve: 'P-256'}, false, ['sign']);
      const sig = new Uint8Array(await crypto.subtle.sign({name: 'ECDSA', hash: 'SHA-256'}, key, utf8.encode(msg)));
      return 'Signature (base64url): ' + bytesToB64u(sig) + '\nBytes: ' + sig.length;
    }
    if (mode === 'Verify signature') {
      const sigStr = String(o.signature || '').trim();
      if (!sigStr) throw Error('Enter the base64url signature to verify.');
      const sigBytes = b64uToBytes(sigStr);
      const pubOnly = {kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, ext: true};
      const key = await crypto.subtle.importKey('jwk', pubOnly, {name: 'ECDSA', namedCurve: 'P-256'}, false, ['verify']);
      const ok = await crypto.subtle.verify({name: 'ECDSA', hash: 'SHA-256'}, key, sigBytes, utf8.encode(msg));
      return 'ECDSA P-256 / SHA-256: ' + (ok ? 'Valid signature' : 'Invalid signature');
    }
    throw Error('Select a valid ECDSA action.');
  }

  function base32Codec(input, o = {}) {
    const mode = o.mode || 'Encode (RFC 4648)';
    const hexAlpha = mode.includes('Base32hex');
    const alpha = hexAlpha ? '0123456789ABCDEFGHIJKLMNOPQRSTUV' : 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    if (mode.includes('Encode')) {
      const bytes = utf8.encode(String(input ?? ''));
      let out = '', bits = 0, val = 0;
      for (const b of bytes) {
        val = (val << 8) | b;
        bits += 8;
        while (bits >= 5) {
          bits -= 5;
          out += alpha[(val >>> bits) & 31];
        }
      }
      if (bits > 0) out += alpha[(val << (5 - bits)) & 31];
      while (out.length % 8 !== 0) out += '=';
      return out;
    }
    const clean = String(input ?? '').trim().toUpperCase();
    if (!clean) return '';
    if (clean.length % 8 !== 0 || !new RegExp(`^[${alpha}]+={0,6}$`).test(clean))
      throw Error('Use padded ' + (hexAlpha ? 'Base32hex' : 'Base32') + ' (length multiple of 8).');
    const pad = (clean.match(/=+$/) || [''])[0].length;
    if (![0, 1, 3, 4, 6].includes(pad)) throw Error('Invalid Base32 padding length.');
    let bits = 0, val = 0;
    const out = [];
    for (let i = 0; i < clean.length - pad; i++) {
      val = (val << 5) | alpha.indexOf(clean[i]);
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        out.push((val >>> bits) & 255);
      }
    }
    if (bits >= 5 || (val & ((1 << bits) - 1)) !== 0) throw Error('Invalid non-zero trailing Base32 bits.');
    return utf8Decode.decode(new Uint8Array(out));
  }

  function encodePunyLabel(input) {
    if (/^[\x00-\x7f]*$/.test(input)) return input;
    const cps = Array.from(input, ch => ch.codePointAt(0));
    const basic = cps.filter(cp => cp < 128);
    let output = basic.map(cp => String.fromCodePoint(cp)).join('');
    let h = basic.length, b = basic.length;
    if (b > 0) output += '-';
    let n = 128, delta = 0, bias = 72;
    const adapt = (d, numPoints, firstTime) => {
      let k = 0;
      d = firstTime ? Math.floor(d / 700) : d >> 1;
      d += Math.floor(d / numPoints);
      for (; d > 455; k += 36) d = Math.floor(d / 35);
      return k + Math.floor((36 * d) / (d + 38));
    };
    const digit = d => String.fromCharCode(d < 26 ? d + 97 : d + 22);
    while (h < cps.length) {
      let m = 0x10ffff;
      for (const cp of cps) if (cp >= n && cp < m) m = cp;
      delta += (m - n) * (h + 1);
      n = m;
      for (const cp of cps) {
        if (cp < n) delta++;
        if (cp === n) {
          let q = delta;
          for (let k = 36; ; k += 36) {
            const t = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias;
            if (q < t) break;
            output += digit(t + ((q - t) % (36 - t)));
            q = Math.floor((q - t) / (36 - t));
          }
          output += digit(q);
          bias = adapt(delta, h + 1, h === b);
          delta = 0;
          h++;
        }
      }
      delta++;
      n++;
    }
    return 'xn--' + output;
  }

  function decodePunyLabel(label) {
    if (!label.toLowerCase().startsWith('xn--')) return label;
    const encoded = label.slice(4);
    const delim = encoded.lastIndexOf('-');
    const out = delim >= 0 ? Array.from(encoded.slice(0, delim), c => {
      const cp = c.codePointAt(0);
      if (cp >= 128) throw Error('Invalid non-ASCII character in Punycode.');
      return cp;
    }) : [];
    let n = 128, i = 0, bias = 72, idx = delim >= 0 ? delim + 1 : 0;
    const adapt = (d, numPoints, firstTime) => {
      let k = 0;
      d = firstTime ? Math.floor(d / 700) : d >> 1;
      d += Math.floor(d / numPoints);
      for (; d > 455; k += 36) d = Math.floor(d / 35);
      return k + Math.floor((36 * d) / (d + 38));
    };
    while (idx < encoded.length) {
      const oldi = i;
      let w = 1;
      for (let k = 36; ; k += 36) {
        if (idx >= encoded.length) throw Error('Truncated Punycode input.');
        const c = encoded.charCodeAt(idx++);
        const d = c >= 48 && c <= 57 ? c - 22 : c >= 65 && c <= 90 ? c - 65 : c >= 97 && c <= 122 ? c - 97 : 36;
        if (d >= 36) throw Error('Invalid Punycode digit.');
        i += d * w;
        const t = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias;
        if (d < t) break;
        w *= 36 - t;
      }
      bias = adapt(i - oldi, out.length + 1, oldi === 0);
      n += Math.floor(i / (out.length + 1));
      i %= out.length + 1;
      if (n > 0x10ffff) throw Error('Punycode code point out of Unicode range.');
      out.splice(i++, 0, n);
    }
    return String.fromCodePoint(...out);
  }

  function punycodeCodec(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter a domain name or Unicode label.');
    const mode = o.mode || 'Unicode to Punycode (IDNA)';
    return raw.split('.').map(part => {
      if (!part) return '';
      if (mode.startsWith('Punycode')) return decodePunyLabel(part);
      return encodePunyLabel(part.toLowerCase());
    }).join('.');
  }

  const handlers = {
    'image.filter': filterImage,
    'image.pixelate': pixelateImage,
    'image.ico': buildFaviconIco,
    'audio.reverse': reverseWav,
    'audio.speed': speedWav,
    'design.palette': generatePalette,
    'design.aspect': aspectCalculator,
    'design.glass': glassCss,
    'security.pbkdf2': pbkdf2Derive,
    'security.ecdsa': ecdsaTool,
    'codec.base32': base32Codec,
    'codec.punycode': punycodeCodec
  };
  return {handlers, buildIcoBytes, encodePunyLabel, decodePunyLabel};
})();
if (typeof module !== 'undefined') module.exports = batch8a;
