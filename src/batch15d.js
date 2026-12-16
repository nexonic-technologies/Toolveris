'use strict';

const batch15d = (() => {
  const sharedMedia = typeof module !== 'undefined' ? require('./media.js') : media;
  const sharedAudio = typeof module !== 'undefined' ? require('./audio.js') : audioTools;
  const csv = typeof module !== 'undefined' ? require('./tools.js') : extraTools;
  const util = typeof module !== 'undefined' ? require('./utilities.js') : utilities;

  async function auditAlphaTransparency(file, o = {}) {
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const src = sharedMedia.surface(w, h, false);
      src.drawImage(bitmap, 0, 0);
      const s = src.getImageData(0, 0, w, h).data;
      const out = sharedMedia.surface(w, h, false);
      const dst = out.createImageData(w, h);
      const d = dst.data;
      let clear = 0, semi = 0, opaque = 0;
      const highlightHalo = o.mode === 'Highlight semi-transparent halo (magenta)';
      for (let y = 0; y < h; y++) {
        if (y % 64 === 0) o.check?.();
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4, a = s[i + 3];
          if (a === 0) clear++;
          else if (a === 255) opaque++;
          else semi++;
          const darkCheck = (((x >> 3) + (y >> 3)) & 1) === 0 ? 228 : 250;
          if (highlightHalo && a > 0 && a < 255) {
            d[i] = 225; d[i + 1] = 29; d[i + 2] = 148; d[i + 3] = 255;
          } else {
            const af = a / 255;
            d[i] = Math.round(s[i] * af + darkCheck * (1 - af));
            d[i + 1] = Math.round(s[i + 1] * af + darkCheck * (1 - af));
            d[i + 2] = Math.round(s[i + 2] * af + darkCheck * (1 - af));
            d[i + 3] = 255;
          }
        }
      }
      out.putImageData(dst, 0, 0);
      const total = w * h || 1;
      const blob = await sharedMedia.encode(out.canvas, 'image/png');
      return {
        blob, canvas: out.canvas, name: 'alpha-check.png',
        summary: `${w}×${h} · ${((clear / total) * 100).toFixed(1)}% transparent`,
        details: [`Opaque pixels (a=255): ${opaque}`, `Semi-transparent pixels (1..254): ${semi}`, `Fully transparent (a=0): ${clear}`]
      };
    } finally {
      bitmap.close();
    }
  }

  async function swapImageColor(file, o = {}) {
    const srcC = util.parseColor(o.fromColor || '#315bdd');
    const dstC = util.parseColor(o.toColor || '#087360');
    const tol = Number.isFinite(o.tolerance) ? o.tolerance : 45;
    if (tol < 0 || tol > 255) throw Error('Tolerance must be between 0 and 255.');
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const ctx = sharedMedia.surface(w, h, false);
      ctx.drawImage(bitmap, 0, 0);
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      const maxDist = tol * Math.sqrt(3);
      let changed = 0;
      for (let i = 0; i < d.length; i += 4) {
        if ((i & 16383) === 0) o.check?.();
        if (d[i + 3] === 0) continue;
        const dist = Math.hypot(d[i] - srcC.r, d[i + 1] - srcC.g, d[i + 2] - srcC.b);
        if (dist <= maxDist) {
          const blend = tol === 0 ? 1 : Math.min(1, 1 - (dist / (maxDist + 1)) * 0.35);
          d[i] = Math.round(d[i] + (dstC.r - d[i]) * blend);
          d[i + 1] = Math.round(d[i + 1] + (dstC.g - d[i + 1]) * blend);
          d[i + 2] = Math.round(d[i + 2] + (dstC.b - d[i + 2]) * blend);
          changed++;
        }
      }
      ctx.putImageData(img, 0, 0);
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {blob, canvas: ctx.canvas, name: 'color-swapped.png', summary: `${w}×${h} · ${changed} pixels shifted`};
    } finally {
      bitmap.close();
    }
  }

  async function toneMapImage(file, o = {}) {
    const gamma = Number.isFinite(o.gamma) ? o.gamma : 1.0;
    const shadows = Number.isFinite(o.shadows) ? o.shadows : 15;
    const highlights = Number.isFinite(o.highlights) ? o.highlights : -10;
    const warmth = Number.isFinite(o.warmth) ? o.warmth : 0;
    if (gamma < 0.2 || gamma > 4) throw Error('Gamma must be between 0.2 and 4.0.');
    if (shadows < -100 || shadows > 100 || highlights < -100 || highlights > 100) throw Error('Shadows/highlights must be between -100 and +100.');
    if (warmth < -100 || warmth > 100) throw Error('Warmth must be between -100 and +100.');
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const ctx = sharedMedia.surface(w, h, false);
      ctx.drawImage(bitmap, 0, 0);
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      const invGamma = 1 / gamma;
      const lut = new Uint8Array(256);
      for (let v = 0; v < 256; v++) {
        let n = Math.pow(v / 255, invGamma);
        const sMask = Math.pow(1 - n, 2);
        const hMask = Math.pow(n, 2);
        n = Math.max(0, Math.min(1, n + (shadows / 100) * 0.45 * sMask + (highlights / 100) * 0.45 * hMask));
        lut[v] = Math.round(n * 255);
      }
      const wShift = warmth * 0.45;
      const clamp = x => x < 0 ? 0 : x > 255 ? 255 : Math.round(x);
      for (let i = 0; i < d.length; i += 4) {
        if ((i & 16383) === 0) o.check?.();
        d[i] = clamp(lut[d[i]] + wShift);
        d[i + 1] = lut[d[i + 1]];
        d[i + 2] = clamp(lut[d[i + 2]] - wShift);
      }
      ctx.putImageData(img, 0, 0);
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {blob, canvas: ctx.canvas, name: 'tonemapped.png', summary: `${w}×${h} · γ=${gamma.toFixed(2)}`};
    } finally {
      bitmap.close();
    }
  }

  async function sharpenImage(file, o = {}) {
    const amount = Number.isFinite(o.amount) ? o.amount : 120;
    const threshold = Number.isFinite(o.threshold) ? Math.round(o.threshold) : 4;
    if (amount < 10 || amount > 400) throw Error('Sharpen amount must be between 10% and 400%.');
    if (threshold < 0 || threshold > 64) throw Error('Threshold must be between 0 and 64.');
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const ctx = sharedMedia.surface(w, h, false);
      ctx.drawImage(bitmap, 0, 0);
      const img = ctx.getImageData(0, 0, w, h);
      const s = img.data;
      const out = ctx.createImageData(w, h);
      const d = out.data;
      const k = amount / 100;
      const clamp = x => x < 0 ? 0 : x > 255 ? 255 : Math.round(x);
      for (let y = 0; y < h; y++) {
        if (y % 64 === 0) o.check?.();
        const ym = Math.max(0, y - 1), yp = Math.min(h - 1, y + 1);
        for (let x = 0; x < w; x++) {
          const xm = Math.max(0, x - 1), xp = Math.min(w - 1, x + 1);
          const idx = (y * w + x) * 4;
          for (let c = 0; c < 3; c++) {
            const blur = (s[(ym * w + x) * 4 + c] + s[(yp * w + x) * 4 + c] + s[(y * w + xm) * 4 + c] + s[(y * w + xp) * 4 + c] + 4 * s[idx + c]) / 8;
            const diff = s[idx + c] - blur;
            d[idx + c] = Math.abs(diff) >= threshold ? clamp(s[idx + c] + diff * k) : s[idx + c];
          }
          d[idx + 3] = s[idx + 3];
        }
      }
      ctx.putImageData(out, 0, 0);
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {blob, canvas: ctx.canvas, name: 'sharpened.png', summary: `${w}×${h} · Unsharp ${amount}%`};
    } finally {
      bitmap.close();
    }
  }

  async function roundCornersImage(file, o = {}) {
    const mode = o.mode || 'Rounded rectangle';
    const radiusPx = Number.isFinite(o.radius) ? o.radius : 32;
    if (radiusPx < 1 || radiusPx > 4096) throw Error('Corner radius must be between 1 and 4096 px.');
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const side = mode === 'Circle avatar (1:1)' ? Math.min(w, h) : 0;
      const cw = side || w, ch = side || h;
      const ctx = sharedMedia.surface(cw, ch, false);
      ctx.beginPath();
      if (mode === 'Circle avatar (1:1)') {
        ctx.arc(cw / 2, ch / 2, cw / 2, 0, Math.PI * 2);
      } else {
        const r = Math.min(radiusPx, cw / 2, ch / 2);
        ctx.moveTo(r, 0);
        ctx.lineTo(cw - r, 0); ctx.quadraticCurveTo(cw, 0, cw, r);
        ctx.lineTo(cw, ch - r); ctx.quadraticCurveTo(cw, ch, cw - r, ch);
        ctx.lineTo(r, ch); ctx.quadraticCurveTo(0, ch, 0, ch - r);
        ctx.lineTo(0, r); ctx.quadraticCurveTo(0, 0, r, 0);
      }
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(bitmap, (cw - w) / 2, (ch - h) / 2);
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {blob, canvas: ctx.canvas, name: 'rounded.png', summary: `${cw}×${ch} · ${mode}`};
    } finally {
      bitmap.close();
    }
  }

  async function passportIdPhoto(file, o = {}) {
    const mode = o.mode || '4×6 Print Sheet — US 2×2" (4 copies)';
    const specs = {
      'Single US Passport (2×2 in · 600×600)': {w: 600, h: 600, cols: 1, rows: 1},
      'Single Schengen / UK (35×45 mm · 413×531)': {w: 413, h: 531, cols: 1, rows: 1},
      '4×6 Print Sheet — US 2×2" (4 copies)': {w: 600, h: 600, cols: 2, rows: 2, sheetW: 1800, sheetH: 1200},
      '4×6 Print Sheet — 35×45mm (6 copies)': {w: 413, h: 531, cols: 3, rows: 2, sheetW: 1800, sheetH: 1200}
    }[mode];
    if (!specs) throw Error('Select a valid ID photo format.');
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const sw = bitmap.width, sh = bitmap.height;
      const targetRatio = specs.w / specs.h, srcRatio = sw / sh;
      let sx = 0, sy = 0, cropW = sw, cropH = sh;
      if (srcRatio > targetRatio) { cropW = sh * targetRatio; sx = (sw - cropW) / 2; }
      else { cropH = sw / targetRatio; sy = Math.max(0, (sh - cropH) * 0.35); }
      const outW = specs.sheetW || specs.w, outH = specs.sheetH || specs.h;
      const ctx = sharedMedia.surface(outW, outH, false);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, outW, outH);
      if (specs.cols === 1) {
        ctx.drawImage(bitmap, sx, sy, cropW, cropH, 0, 0, outW, outH);
      } else {
        const gap = 36;
        const blockW = specs.cols * specs.w + (specs.cols - 1) * gap;
        const blockH = specs.rows * specs.h + (specs.rows - 1) * gap;
        const startX = Math.floor((outW - blockW) / 2), startY = Math.floor((outH - blockH) / 2);
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2;
        for (let r = 0; r < specs.rows; r++) {
          for (let c = 0; c < specs.cols; c++) {
            const x = startX + c * (specs.w + gap), y = startY + r * (specs.h + gap);
            ctx.drawImage(bitmap, sx, sy, cropW, cropH, x, y, specs.w, specs.h);
            ctx.strokeRect(x, y, specs.w, specs.h);
          }
        }
      }
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {blob, canvas: ctx.canvas, name: 'id-photo.png', summary: `${outW}×${outH} (300 DPI) · ${specs.cols * specs.rows} photo(s)`};
    } finally {
      bitmap.close();
    }
  }

  const CVD_MATRICES = {
    'Protanopia (no L-cones)': [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
    'Deuteranopia (no M-cones)': [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.011820, 0.042940, 0.968881],
    'Tritanopia (no S-cones)': [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.303900],
    'Achromatopsia (monochrome)': [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722]
  };

  async function simulateColorBlindness(file, o = {}) {
    const mode = o.mode || 'Deuteranopia (no M-cones)';
    const m = CVD_MATRICES[mode];
    if (!m) throw Error('Select a valid vision deficiency model.');
    const toLin = c => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
    const toSrgb = l => {
      const c = Math.max(0, Math.min(1, l));
      const s = c <= 0.0031308 ? 12.92 * c : 1.055 * (c ** (1 / 2.4)) - 0.055;
      return Math.round(s * 255);
    };
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const ctx = sharedMedia.surface(w, h, false);
      ctx.drawImage(bitmap, 0, 0);
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        if ((i & 16383) === 0) o.check?.();
        const r = toLin(d[i]), g = toLin(d[i + 1]), b = toLin(d[i + 2]);
        d[i] = toSrgb(m[0] * r + m[1] * g + m[2] * b);
        d[i + 1] = toSrgb(m[3] * r + m[4] * g + m[5] * b);
        d[i + 2] = toSrgb(m[6] * r + m[7] * g + m[8] * b);
      }
      ctx.putImageData(img, 0, 0);
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {blob, canvas: ctx.canvas, name: 'cvd-sim.png', summary: `${w}×${h} · ${mode}`};
    } finally {
      bitmap.close();
    }
  }

  function lzwEncodeGif(indices, minCodeSize) {
    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    const out = [];
    let curByte = 0, curBits = 0;
    const emit = (code, bits) => {
      curByte |= code << curBits;
      curBits += bits;
      while (curBits >= 8) { out.push(curByte & 255); curByte >>= 8; curBits -= 8; }
    };
    let table = new Map();
    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;
    const reset = () => {
      table = new Map();
      codeSize = minCodeSize + 1;
      nextCode = eoiCode + 1;
      emit(clearCode, codeSize);
    };
    emit(clearCode, codeSize);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      if (table.has(key)) {
        prefix = table.get(key);
      } else {
        emit(prefix, codeSize);
        if (nextCode < 4096) {
          table.set(key, nextCode++);
          if (nextCode === (1 << codeSize) && codeSize < 12) codeSize++;
        } else {
          reset();
        }
        prefix = k;
      }
    }
    emit(prefix, codeSize);
    emit(eoiCode, codeSize);
    if (curBits > 0) out.push(curByte & 255);
    const subBlocks = [];
    for (let i = 0; i < out.length; i += 255) {
      const slice = out.slice(i, i + 255);
      subBlocks.push(slice.length, ...slice);
    }
    subBlocks.push(0);
    return subBlocks;
  }

  async function buildAnimatedGif(files, o = {}) {
    if (!Array.isArray(files) || files.length < 2) throw Error('Choose 2 to 12 images to animate into a GIF.');
    if (files.length > 12) throw Error('Choose up to 12 image frames.');
    const delayMs = Number.isFinite(o.delayMs) ? Math.round(o.delayMs) : 400;
    const loopCount = Number.isFinite(o.loopCount) ? Math.round(o.loopCount) : 0;
    if (delayMs < 20 || delayMs > 10000) throw Error('Frame delay must be between 20 and 10,000 ms.');
    if (loopCount < 0 || loopCount > 65535) throw Error('Loop count must be 0 (infinite) to 65535.');
    const ordered = o.order === 'Filename' ? [...files].sort((a, b) => a.name.localeCompare(b.name)) : files;
    const bitmaps = [];
    let gw = 0, gh = 0;
    try {
      for (const f of ordered) {
        const {bitmap} = await sharedMedia.decode(f);
        bitmaps.push(bitmap);
        gw = Math.max(gw, bitmap.width);
        gh = Math.max(gh, bitmap.height);
      }
      const maxDim = Math.max(gw, gh);
      if (maxDim > 800) { const s = 800 / maxDim; gw = Math.round(gw * s); gh = Math.round(gh * s); }
      const palette = [];
      for (let r = 0; r < 6; r++) for (let g = 0; g < 6; g++) for (let b = 0; b < 6; b++) {
        palette.push(Math.round(r * 51), Math.round(g * 51), Math.round(b * 51));
      }
      for (let gr = 0; gr < 40; gr++) {
        const v = Math.min(255, Math.round(gr * 6.5));
        palette.push(v, v, v);
      }
      const bytes = [
        0x47,0x49,0x46,0x38,0x39,0x61,
        gw & 255, (gw >> 8) & 255, gh & 255, (gh >> 8) & 255,
        0xf7, 0x00, 0x00,
        ...palette
      ];
      bytes.push(0x21, 0xff, 0x0b, 0x4e,0x45,0x54,0x53,0x43,0x41,0x50,0x45,0x32,0x2e,0x30, 0x03, 0x01, loopCount & 255, (loopCount >> 8) & 255, 0x00);
      const delayCs = Math.max(2, Math.round(delayMs / 10));
      const strip = sharedMedia.surface(gw * bitmaps.length, gh, false);
      const frameCtx = sharedMedia.surface(gw, gh, false);
      for (let fi = 0; fi < bitmaps.length; fi++) {
        o.check?.();
        frameCtx.fillStyle = '#ffffff';
        frameCtx.fillRect(0, 0, gw, gh);
        frameCtx.drawImage(bitmaps[fi], 0, 0, gw, gh);
        strip.drawImage(frameCtx.canvas, fi * gw, 0);
        const px = frameCtx.getImageData(0, 0, gw, gh).data;
        const idx = new Uint8Array(gw * gh);
        for (let p = 0; p < gw * gh; p++) {
          const r = px[p * 4], g = px[p * 4 + 1], b = px[p * 4 + 2];
          idx[p] = Math.round(r / 51) * 36 + Math.round(g / 51) * 6 + Math.round(b / 51);
        }
        bytes.push(0x21, 0xf9, 0x04, 0x04, delayCs & 255, (delayCs >> 8) & 255, 0x00, 0x00);
        bytes.push(0x2c, 0, 0, 0, 0, gw & 255, (gw >> 8) & 255, gh & 255, (gh >> 8) & 255, 0x00, 0x08);
        bytes.push(...lzwEncodeGif(idx, 8));
      }
      bytes.push(0x3b);
      const blob = new Blob([new Uint8Array(bytes)], {type: 'image/gif'});
      return {blob, canvas: strip.canvas, name: 'animated.gif', summary: `${gw}×${gh} · ${bitmaps.length} frames @ ${delayMs}ms`, details: [`Colors: 256-entry web-safe global table`, `Loop: ${loopCount === 0 ? 'Infinite' : loopCount + ' times'}`]};
    } finally {
      for (const b of bitmaps) b.close();
    }
  }

  async function fiveBandEqAudio(file, o = {}) {
    if (!file) throw Error('Choose a WAV file.');
    const presets = {
      'Custom slider gains': [o.g60 ?? 0, o.g250 ?? 0, o.g1k ?? 0, o.g4k ?? 0, o.g10k ?? 0],
      'Vocal Clarity': [-4, -1, 3, 5, 2],
      'Bass Boost': [6, 3, 0, 0, 1],
      'Podcast Warmth': [3, 2, 1, 3, -1],
      'Treble Air': [-1, 0, 1, 4, 6]
    };
    const gains = presets[o.mode || 'Vocal Clarity'] || presets['Custom slider gains'];
    for (const g of gains) if (!Number.isFinite(g) || g < -12 || g > 12) throw Error('Band gains must be between -12 dB and +12 dB.');
    if (!file || !file.size || file.size > 24 * 1024 * 1024) throw Error('Choose a WAV file up to 24 MiB.');
    o.check?.();
    const wav = sharedAudio.parseWavBytes(new Uint8Array(await file.arrayBuffer()));
    const {channels, sampleRate, samples, frames} = wav;
    const freqs = [60, 250, 1000, 4000, 10000].filter(f => f < sampleRate * 0.45);
    const coeffs = freqs.map((fc, idx) => {
      const db = gains[idx];
      const A = Math.pow(10, db / 40);
      const w0 = (2 * Math.PI * fc) / sampleRate;
      const alpha = Math.sin(w0) / (2 * 1.1);
      const cosW = Math.cos(w0);
      const b0 = 1 + alpha * A, b1 = -2 * cosW, b2 = 1 - alpha * A;
      const a0 = 1 + alpha / A, a1 = -2 * cosW, a2 = 1 - alpha / A;
      return {b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0};
    });
    const out = new Float32Array(samples.length);
    for (let c = 0; c < channels; c++) {
      const buf = new Float32Array(frames);
      for (let i = 0; i < frames; i++) buf[i] = samples[i * channels + c];
      for (const co of coeffs) {
        let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
        for (let i = 0; i < frames; i++) {
          const x = buf[i];
          const y = co.b0 * x + co.b1 * x1 + co.b2 * x2 - co.a1 * y1 - co.a2 * y2;
          x2 = x1; x1 = x; y2 = y1; y1 = y;
          buf[i] = y;
        }
      }
      for (let i = 0; i < frames; i++) out[i * channels + c] = Math.max(-1, Math.min(1, buf[i]));
    }
    const bytes = sharedAudio.encodeWav16(out, channels, sampleRate);
    return {
      blob: new Blob([bytes], {type: 'audio/wav'}),
      audio: true,
      name: 'equalized.wav',
      summary: `${channels === 1 ? 'Mono' : channels + ' ch'} ${sampleRate} Hz · ${o.mode || 'Vocal Clarity'}`,
      details: freqs.map((f, i) => `${f} Hz: ${gains[i] >= 0 ? '+' : ''}${gains[i]} dB`)
    };
  }

  function htmlTableTool(s, o = {}) {
    const mode = o.mode || 'HTML <table> → Markdown';
    const text = s.trim();
    if (!text) throw Error('Paste an HTML <table> or CSV data.');
    if (mode.startsWith('CSV → HTML')) {
      const rows = csv.parseCSV(text, ',').rows;
      if (!rows.length) throw Error('No CSV rows found.');
      const esc = x => String(x ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
      const th = '    <tr>' + rows[0].map(c => `<th>${esc(c)}</th>`).join('') + '</tr>';
      const body = rows.slice(1).map(r => '    <tr>' + rows[0].map((_, i) => `<td>${esc(r[i] ?? '')}</td>`).join('') + '</tr>');
      return ['<table>', '  <thead>', th, '  </thead>', '  <tbody>', ...body, '  </tbody>', '</table>'].join('\n');
    }
    const trMatches = [...text.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
    if (!trMatches.length) throw Error('No HTML <tr> rows found.');
    const stripTags = h => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    const matrix = trMatches.map(m => [...m[1].matchAll(/<(t[dh])\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(c => stripTags(c[2]))).filter(r => r.length);
    if (!matrix.length) throw Error('No <td> or <th> cells extracted.');
    if (mode === 'HTML <table> → CSV') {
      const escC = v => (v.includes(',') || v.includes('"') || v.includes('\n')) ? '"' + v.replace(/"/g, '""') + '"' : v;
      return matrix.map(r => r.map(escC).join(',')).join('\n');
    }
    if (mode === 'HTML <table> → JSON') {
      const [hdr, ...body] = matrix;
      return JSON.stringify(body.map(r => Object.fromEntries(hdr.map((k, i) => [k || `col_${i + 1}`, r[i] ?? '']))), null, 2);
    }
    const cols = Math.max(...matrix.map(r => r.length));
    const norm = matrix.map(r => Array.from({length: cols}, (_, i) => (r[i] ?? '').replace(/\|/g, '\\|')));
    return ['| ' + norm[0].join(' | ') + ' |', '| ' + norm[0].map(() => '---').join(' | ') + ' |', ...norm.slice(1).map(r => '| ' + r.join(' | ') + ' |')].join('\n');
  }

  const ONES = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
  const TENS = ['','','twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'];
  const SCALES = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion'];

  function intToWords(n) {
    if (n === 0n) return 'zero';
    let neg = '';
    if (n < 0n) { neg = 'minus '; n = -n; }
    const under1000 = x => {
      let out = [];
      if (x >= 100) { out.push(ONES[Math.floor(x / 100)], 'hundred'); x %= 100; }
      if (x >= 20) {
        const t = TENS[Math.floor(x / 10)], u = x % 10;
        out.push(u ? `${t}-${ONES[u]}` : t);
      } else if (x > 0) out.push(ONES[x]);
      return out.join(' ');
    };
    const parts = [];
    let sc = 0;
    while (n > 0n) {
      const chunk = Number(n % 1000n);
      if (chunk > 0) {
        if (sc >= SCALES.length) throw Error('Integer magnitude exceeds quadrillion scale.');
        parts.unshift(SCALES[sc] ? `${under1000(chunk)} ${SCALES[sc]}` : under1000(chunk));
      }
      n /= 1000n; sc++;
    }
    return neg + parts.join(' ');
  }

  function numberWordsCodec(s, o = {}) {
    const mode = o.mode || 'Number → English words';
    const text = s.trim();
    if (!text) throw Error('Enter a number or English number words.');
    if (mode === 'English words → Number') {
      const wordMap = {zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
      const scaleMap = {thousand:1e3,million:1e6,billion:1e9,trillion:1e12,quadrillion:1e15};
      const words = text.toLowerCase().replace(/-/g, ' ').replace(/\band\b/g, ' ').split(/\s+/).filter(Boolean);
      let sign = 1, total = 0, cur = 0;
      for (const w of words) {
        if (w === 'minus' || w === 'negative') { sign = -1; continue; }
        if (Object.hasOwn(wordMap, w)) cur += wordMap[w];
        else if (w === 'hundred') cur = (cur || 1) * 100;
        else if (Object.hasOwn(scaleMap, w)) { total += (cur || 1) * scaleMap[w]; cur = 0; }
        else throw Error('Unrecognized number word: ' + w);
      }
      return String(sign * (total + cur));
    }
    const clean = text.replace(/,/g, '');
    if (!/^-?\d+(?:\.\d+)?$/.test(clean)) throw Error('Enter a valid decimal or integer.');
    const [intPart, fracPart] = clean.split('.');
    const intWords = intToWords(BigInt(intPart));
    return fracPart ? `${intWords} point ${[...fracPart].map(d => ONES[Number(d)]).join(' ')}` : intWords;
  }

  function calcAgeAndDateDiff(s, o = {}) {
    const parseYMD = str => {
      const m = str.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) throw Error('Use YYYY-MM-DD date format: ' + str);
      const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
      const dt = new Date(Date.UTC(y, mo - 1, d));
      if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) throw Error('Invalid calendar date: ' + str);
      return dt;
    };
    const startStr = (s.trim() || o.birthDate || '').trim();
    if (!startStr) throw Error('Enter a start/birth date (YYYY-MM-DD).');
    const a = parseYMD(startStr);
    const endStr = (o.targetDate || '').trim();
    const b = endStr ? parseYMD(endStr) : new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()));
    const swap = a > b;
    const d1 = swap ? b : a, d2 = swap ? a : b;
    let years = d2.getUTCFullYear() - d1.getUTCFullYear();
    let months = d2.getUTCMonth() - d1.getUTCMonth();
    let days = d2.getUTCDate() - d1.getUTCDate();
    if (days < 0) {
      months--;
      const prevMonthDays = new Date(Date.UTC(d2.getUTCFullYear(), d2.getUTCMonth(), 0)).getUTCDate();
      days += prevMonthDays;
    }
    if (months < 0) { years--; months += 12; }
    const totalDays = Math.round((d2 - d1) / 86400000);
    const nextBday = new Date(Date.UTC(d2.getUTCFullYear(), d1.getUTCMonth(), d1.getUTCDate()));
    if (nextBday <= d2) nextBday.setUTCFullYear(d2.getUTCFullYear() + 1);
    const daysToAnniv = Math.round((nextBday - d2) / 86400000);
    const m10k = new Date(d1.getTime() + 10000 * 86400000).toISOString().slice(0, 10);
    return [
      `Span: ${d1.toISOString().slice(0, 10)} → ${d2.toISOString().slice(0, 10)}${swap ? ' (reversed)' : ''}`,
      `Calendar breakdown: ${years} years, ${months} months, ${days} days`,
      `Total days: ${totalDays} days (${(totalDays / 7).toFixed(1)} weeks · ${totalDays * 24} hours)`,
      `Next anniversary/birthday: in ${daysToAnniv} days (${nextBday.toISOString().slice(0, 10)})`,
      `10,000-day milestone: ${m10k}`
    ].join('\n');
  }

  return {
    handlers: {
      'image.alphacheck': auditAlphaTransparency,
      'image.colorswap': swapImageColor,
      'image.tonemap': toneMapImage,
      'image.sharpen': sharpenImage,
      'image.roundcorners': roundCornersImage,
      'image.idphoto': passportIdPhoto,
      'image.cvdsim': simulateColorBlindness,
      'image.gif': buildAnimatedGif,
      'audio.eq': fiveBandEqAudio,
      'data.htmltable': htmlTableTool,
      'math.numwords': numberWordsCodec,
      'time.age': calcAgeAndDateDiff
    }
  };
})();

if (typeof module !== 'undefined') module.exports = batch15d;
