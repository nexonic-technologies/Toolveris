'use strict';

const batch9a = (() => {
  const utf8 = new TextEncoder();
  const utf8Decode = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
  const sharedMedia = typeof module !== 'undefined' ? require('./media.js') : media;
  const sharedAudio = typeof module !== 'undefined' ? require('./audio.js') : audioTools;
  const util = typeof module !== 'undefined' ? require('./utilities.js') : utilities;

  const b64uFromBytes = bytes => {
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const b64uToBytes = s => {
    const clean = String(s ?? '').trim().replace(/-/g, '+').replace(/_/g, '/');
    const pad = clean + '='.repeat((4 - (clean.length % 4)) % 4);
    const bin = atob(pad);
    return Uint8Array.from(bin, c => c.charCodeAt(0));
  };

  async function compareImages(files, o = {}) {
    const list = Array.isArray(files) ? files.filter(Boolean) : [files].filter(Boolean);
    if (list.length < 2) throw Error('Choose two static PNG, JPEG, or WebP images to compare.');
    if (list.length > 2) throw Error('Select exactly two images to compare.');
    const thr = Number.isInteger(o.threshold) ? o.threshold : 8;
    if (thr < 0 || thr > 100) throw Error('Channel tolerance must be 0 to 100.');

    const a = await sharedMedia.decode(list[0]);
    let b = null;
    try {
      b = await sharedMedia.decode(list[1]);
      const w = a.bitmap.width, h = a.bitmap.height;
      const ctxA = sharedMedia.surface(w, h, false);
      const ctxB = sharedMedia.surface(w, h, false);
      ctxA.drawImage(a.bitmap, 0, 0, w, h);
      ctxB.drawImage(b.bitmap, 0, 0, w, h);
      const imgA = ctxA.getImageData(0, 0, w, h).data;
      const imgB = ctxB.getImageData(0, 0, w, h).data;
      const outCtx = sharedMedia.surface(w, h, false);
      const outImg = outCtx.createImageData(w, h);
      const out = outImg.data;
      let changed = 0, sumSq = 0, sumAbs = 0;
      const totalPx = w * h;
      for (let p = 0; p < totalPx; p++) {
        if ((p & 4095) === 0) o.check?.();
        const i = p * 4;
        const dr = Math.abs(imgA[i] - imgB[i]);
        const dg = Math.abs(imgA[i + 1] - imgB[i + 1]);
        const db = Math.abs(imgA[i + 2] - imgB[i + 2]);
        const da = Math.abs(imgA[i + 3] - imgB[i + 3]);
        const maxD = Math.max(dr, dg, db, da);
        sumAbs += dr + dg + db;
        sumSq += dr * dr + dg * dg + db * db;
        if (maxD > thr) {
          changed++;
          const boost = Math.min(255, 110 + maxD * 2);
          out[i] = boost; out[i + 1] = 28; out[i + 2] = 56; out[i + 3] = 255;
        } else {
          const lum = Math.round((imgA[i] + imgA[i + 1] + imgA[i + 2]) / 3);
          const muted = 175 + Math.round(lum * 0.25);
          out[i] = muted; out[i + 1] = muted; out[i + 2] = muted; out[i + 3] = 255;
        }
      }
      outCtx.putImageData(outImg, 0, 0);
      const mse = sumSq / (totalPx * 3);
      const rmse = Math.sqrt(mse);
      const psnr = mse === 0 ? '∞ dB (exact match)' : (20 * Math.log10(255 / rmse)).toFixed(2) + ' dB';
      const pct = ((changed / totalPx) * 100).toFixed(2);
      const blob = await sharedMedia.encode(outCtx.canvas, 'image/png');
      return {
        blob,
        canvas: outCtx.canvas,
        name: 'diff.png',
        details: [
          `Changed pixels (tolerance > ${thr}): ${changed.toLocaleString('en-US')} / ${totalPx.toLocaleString('en-US')} (${pct}%)`,
          `RMSE: ${rmse.toFixed(3)} · MAE: ${(sumAbs / (totalPx * 3)).toFixed(3)} · PSNR: ${psnr}`,
          `Sizes: A ${a.bitmap.width}×${a.bitmap.height}, B ${b.bitmap.width}×${b.bitmap.height}`
        ],
        summary: pct + '% diff · PSNR ' + psnr
      };
    } finally {
      a.bitmap.close();
      b?.bitmap.close();
    }
  }

  async function stitchImages(files, o = {}) {
    const list = Array.isArray(files) ? files.filter(Boolean) : [files].filter(Boolean);
    if (list.length < 2) throw Error('Choose 2 to 12 PNG, JPEG, or WebP images.');
    if (list.length > 12) throw Error('Select at most 12 images to stitch.');
    const ordered = o.order === 'Filename' ? [...list].sort((x, y) => x.name.localeCompare(y.name)) : list;
    const vertical = o.mode === 'Vertical stack';
    const gap = Number.isInteger(o.gap) ? o.gap : 8;
    if (gap < 0 || gap > 100) throw Error('Gap must be between 0 and 100 px.');
    const bg = util.parseColor(o.bgColor || '#ffffff');

    const decoded = [];
    try {
      for (const f of ordered) {
        o.check?.();
        decoded.push(await sharedMedia.decode(f));
      }
      const refSize = vertical ? decoded[0].bitmap.width : decoded[0].bitmap.height;
      const rects = decoded.map(d => {
        const scale = vertical ? refSize / d.bitmap.width : refSize / d.bitmap.height;
        const w = Math.max(1, Math.round(d.bitmap.width * scale));
        const h = Math.max(1, Math.round(d.bitmap.height * scale));
        return {bitmap: d.bitmap, w, h};
      });
      const totalW = vertical ? refSize : rects.reduce((s, r) => s + r.w, 0) + gap * (rects.length - 1);
      const totalH = vertical ? rects.reduce((s, r) => s + r.h, 0) + gap * (rects.length - 1) : refSize;
      if (totalW > 8192 || totalH > 8192 || totalW * totalH > 12000000)
        throw Error('Combined dimensions exceed 8192 px per side or 12 MP limit.');

      const ctx = sharedMedia.surface(totalW, totalH, false);
      ctx.fillStyle = `rgb(${bg.r},${bg.g},${bg.b})`;
      ctx.fillRect(0, 0, totalW, totalH);
      let cursor = 0;
      for (const r of rects) {
        if (vertical) { ctx.drawImage(r.bitmap, 0, cursor, r.w, r.h); cursor += r.h + gap; }
        else { ctx.drawImage(r.bitmap, cursor, 0, r.w, r.h); cursor += r.w + gap; }
      }
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {
        blob,
        canvas: ctx.canvas,
        name: 'stitched.png',
        details: [`Joined ${rects.length} images (${o.mode || 'Horizontal strip'})`, `Output: ${totalW} × ${totalH} px · Gap ${gap} px`],
        summary: `${totalW}×${totalH} · ${rects.length} images`
      };
    } finally {
      for (const d of decoded) d.bitmap.close();
    }
  }

  async function imageHistogram(file, o = {}) {
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const ctx = sharedMedia.surface(w, h, false);
      ctx.drawImage(bitmap, 0, 0);
      const data = ctx.getImageData(0, 0, w, h).data;
      const rB = new Uint32Array(256), gB = new Uint32Array(256), bB = new Uint32Array(256), lB = new Uint32Array(256);
      const total = w * h;
      let lumSum = 0;
      for (let i = 0; i < data.length; i += 4) {
        if ((i & 16383) === 0) o.check?.();
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const lum = Math.min(255, Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b));
        rB[r]++; gB[g]++; bB[b]++; lB[lum]++;
        lumSum += lum;
      }
      let median = 0, seen = 0;
      for (let k = 0; k < 256; k++) { seen += lB[k]; if (seen >= total / 2) { median = k; break; } }
      const peak = Math.max(1, ...rB, ...gB, ...bB, ...lB);

      const cw = 512, ch = 220;
      const chart = sharedMedia.surface(cw, ch, false);
      chart.fillStyle = '#ffffff';
      chart.fillRect(0, 0, cw, ch);
      chart.strokeStyle = '#dde4ef';
      chart.lineWidth = 1;
      for (const y of [44, 88, 132, 176]) {
        chart.beginPath(); chart.moveTo(0, y); chart.lineTo(cw, y); chart.stroke();
      }
      const drawSeries = (bins, color, fill) => {
        chart.beginPath();
        chart.moveTo(0, ch - 12);
        for (let i = 0; i < 256; i++) {
          const x = i * 2 + 1;
          const y = ch - 12 - (bins[i] / peak) * (ch - 28);
          chart.lineTo(x, y);
        }
        chart.lineTo(cw, ch - 12);
        chart.closePath();
        chart.fillStyle = fill;
        chart.fill();
        chart.strokeStyle = color;
        chart.lineWidth = 1.5;
        chart.stroke();
      };
      drawSeries(rB, 'rgba(201,42,42,0.85)', 'rgba(201,42,42,0.12)');
      drawSeries(gB, 'rgba(13,122,95,0.85)', 'rgba(13,122,95,0.12)');
      drawSeries(bB, 'rgba(49,91,221,0.85)', 'rgba(49,91,221,0.12)');
      drawSeries(lB, '#172640', 'rgba(23,38,64,0.08)');

      const blob = await sharedMedia.encode(chart.canvas, 'image/png');
      return {
        blob,
        canvas: chart.canvas,
        name: 'histogram.png',
        details: [
          `Resolution: ${w} × ${h} px (${total.toLocaleString('en-US')} pixels)`,
          `Luma mean: ${(lumSum / total).toFixed(1)} / 255 · Median: ${median}`,
          `Clipped blacks (0): ${((lB[0] / total) * 100).toFixed(2)}% · Clipped whites (255): ${((lB[255] / total) * 100).toFixed(2)}%`
        ],
        summary: `Mean luma ${(lumSum / total).toFixed(1)} · Median ${median}`
      };
    } finally {
      bitmap.close();
    }
  }

  async function joinWav(files, o = {}) {
    const list = Array.isArray(files) ? files.filter(Boolean) : [files].filter(Boolean);
    if (list.length < 2) throw Error('Choose 2 to 8 WAV files to concatenate.');
    if (list.length > 8) throw Error('Select up to 8 WAV files.');
    const crossMs = Number.isFinite(o.crossfadeMs) ? o.crossfadeMs : 0;
    if (crossMs < 0 || crossMs > 2000) throw Error('Crossfade must be between 0 and 2,000 ms.');

    const clips = [];
    for (const f of list) clips.push(sharedAudio.parseWavBytes(new Uint8Array(await f.arrayBuffer())));
    const targetSr = clips[0].sampleRate;
    const targetCh = Math.max(...clips.map(c => c.channels));
    const converted = clips.map(c => {
      const ratio = c.sampleRate / targetSr;
      const outFrames = Math.max(1, Math.round(c.frames / ratio));
      const buf = new Float32Array(outFrames * targetCh);
      for (let f = 0; f < outFrames; f++) {
        const pos = Math.min(c.frames - 1, f * ratio);
        const i0 = Math.floor(pos), i1 = Math.min(c.frames - 1, i0 + 1), fr = pos - i0;
        for (let ch = 0; ch < targetCh; ch++) {
          const srcCh = ch < c.channels ? ch : 0;
          buf[f * targetCh + ch] = c.samples[i0 * c.channels + srcCh] * (1 - fr) + c.samples[i1 * c.channels + srcCh] * fr;
        }
      }
      return {frames: outFrames, samples: buf};
    });

    const fadeFrames = Math.round((crossMs / 1000) * targetSr);
    let totalFrames = converted[0].frames;
    for (let i = 1; i < converted.length; i++) {
      const ov = Math.min(fadeFrames, converted[i - 1].frames, converted[i].frames);
      totalFrames += converted[i].frames - ov;
    }
    if (totalFrames > 192000 * 300) throw Error('Joined WAV exceeds 5 minute buffer limit.');
    const out = new Float32Array(totalFrames * targetCh);
    out.set(converted[0].samples, 0);
    let cursor = converted[0].frames;
    for (let i = 1; i < converted.length; i++) {
      const cur = converted[i];
      const ov = Math.min(fadeFrames, cursor, cur.frames);
      const start = cursor - ov;
      for (let f = 0; f < ov; f++) {
        const alpha = (f + 1) / (ov + 1);
        for (let ch = 0; ch < targetCh; ch++) {
          const idx = (start + f) * targetCh + ch;
          out[idx] = out[idx] * (1 - alpha) + cur.samples[f * targetCh + ch] * alpha;
        }
      }
      if (cur.frames > ov) out.set(cur.samples.subarray(ov * targetCh), cursor * targetCh);
      cursor = start + cur.frames;
    }
    const blob = sharedAudio.encodeWav16(out, targetCh, targetSr);
    const dur = totalFrames / targetSr;
    return {
      blob,
      audio: true,
      name: 'joined.wav',
      details: [
        `Concatenated ${clips.length} WAV clips · Crossfade ${crossMs} ms`,
        `Output: 16-bit PCM WAV · ${targetCh} ch · ${targetSr} Hz · ${dur.toFixed(3)} s`
      ],
      summary: `${clips.length} clips · ${dur.toFixed(2)} s WAV`
    };
  }

  async function trimSilenceWav(file, o = {}) {
    if (!file || typeof file.arrayBuffer !== 'function') throw Error('Choose a WAV file.');
    const thresholdDb = Number.isFinite(o.thresholdDb) ? o.thresholdDb : -40;
    const padMs = Number.isFinite(o.padMs) ? o.padMs : 20;
    if (thresholdDb < -80 || thresholdDb > -6) throw Error('Silence threshold must be between -80 and -6 dBFS.');
    if (padMs < 0 || padMs > 2000) throw Error('Edge padding must be between 0 and 2,000 ms.');

    const parsed = sharedAudio.parseWavBytes(new Uint8Array(await file.arrayBuffer()));
    const {frames, channels: ch, sampleRate, samples} = parsed;
    const ampThr = Math.pow(10, thresholdDb / 20);
    const framePeak = f => {
      let m = 0;
      for (let c = 0; c < ch; c++) m = Math.max(m, Math.abs(samples[f * ch + c]));
      return m;
    };
    let first = 0, last = frames - 1;
    while (first < frames && framePeak(first) < ampThr) first++;
    if (first >= frames) throw Error('Entire recording is below the ' + thresholdDb + ' dBFS threshold.');
    while (last > first && framePeak(last) < ampThr) last--;
    const padFrames = Math.round((padMs / 1000) * sampleRate);
    const startF = Math.max(0, first - padFrames);
    const endF = Math.min(frames, last + 1 + padFrames);
    const out = samples.subarray(startF * ch, endF * ch);
    const blob = sharedAudio.encodeWav16(out, ch, sampleRate);
    const trimmedDur = (endF - startF) / sampleRate;
    const removedMs = Math.round(((frames - (endF - startF)) / sampleRate) * 1000);
    return {
      blob,
      audio: true,
      name: 'trimmed-silence.wav',
      details: [
        `Removed ${removedMs} ms of silence below ${thresholdDb} dBFS (kept ${padMs} ms padding)`,
        `Duration: ${parsed.duration.toFixed(3)} s → ${trimmedDur.toFixed(3)} s · ${ch} ch · ${sampleRate} Hz`
      ],
      summary: `${trimmedDur.toFixed(2)} s · -${removedMs} ms silence`
    };
  }

  function bezierEasing(input, o = {}) {
    const presets = {
      easeInOutSine: [0.37, 0, 0.63, 1],
      easeOutCubic: [0.33, 1, 0.68, 1],
      easeOutExpo: [0.16, 1, 0.3, 1],
      easeInBack: [0.36, 0, 0.66, -0.56],
      springOvershoot: [0.34, 1.56, 0.64, 1]
    };
    let coords;
    if (o.mode && o.mode !== 'Custom input') {
      coords = presets[o.mode];
      if (!coords) throw Error('Unknown easing preset.');
    } else {
      const m = String(input ?? '').replace(/cubic-bezier|\(|\)/gi, '').split(/[\s,;]+/).filter(Boolean).map(Number);
      if (m.length !== 4 || m.some(n => !Number.isFinite(n)))
        throw Error('Enter 4 numbers: x1, y1, x2, y2 (e.g. 0.34, 1.56, 0.64, 1).');
      if (m[0] < 0 || m[0] > 1 || m[2] < 0 || m[2] > 1) throw Error('Control points x1 and x2 must be between 0 and 1.');
      coords = m;
    }
    const [x1, y1, x2, y2] = coords;
    const dur = Number.isFinite(o.durationMs) && o.durationMs >= 10 && o.durationMs <= 10000 ? o.durationMs : 280;
    const sample = t => {
      const mt = 1 - t;
      const x = 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t;
      const y = 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t;
      return [x, y];
    };
    const pts = [0, 0.25, 0.5, 0.75, 1].map(t => {
      const [x, y] = sample(t);
      return `t=${t.toFixed(2)} → time ${(x * 100).toFixed(1)}%, value ${(y * 100).toFixed(1)}%`;
    });
    return [
      `cubic-bezier(${x1}, ${y1}, ${x2}, ${y2})`,
      '',
      '/* CSS transition */',
      `transition: transform ${dur}ms cubic-bezier(${x1}, ${y1}, ${x2}, ${y2});`,
      '',
      'Curve samples:',
      ...pts
    ].join('\n');
  }

  function cssGridGen(_input, o = {}) {
    const mode = o.mode || 'Auto-fit cards';
    const cols = Number.isInteger(o.columns) ? o.columns : 3;
    const minW = Number.isInteger(o.minWidth) ? o.minWidth : 240;
    const gap = Number.isInteger(o.gap) ? o.gap : 16;
    const maxW = Number.isInteger(o.maxWidth) ? o.maxWidth : 1200;
    if (cols < 1 || cols > 24) throw Error('Columns must be between 1 and 24.');
    if (minW < 60 || minW > 800) throw Error('Min card width must be 60 to 800 px.');
    if (gap < 0 || gap > 96) throw Error('Gap must be 0 to 96 px.');
    if (maxW < 320 || maxW > 4000) throw Error('Max container width must be 320 to 4,000 px.');

    const template = mode === 'Auto-fit cards'
      ? `repeat(auto-fit, minmax(min(100%, ${minW}px), 1fr))`
      : `repeat(${cols}, minmax(0, 1fr))`;
    return [
      '/* Toolveris Responsive Grid CSS */',
      '.grid-container {',
      '  display: grid;',
      `  grid-template-columns: ${template};`,
      `  gap: ${gap}px;`,
      `  max-width: ${maxW}px;`,
      '  margin-inline: auto;',
      '}'
    ].join('\n');
  }

  function svgPathTool(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter an SVG path d string (e.g. M 0 0 L 24 0 L 12 20 Z).');
    const scale = Number.isFinite(o.scale) && o.scale > 0 && o.scale <= 1000 ? o.scale : 1;
    const dx = Number.isFinite(o.dx) ? o.dx : 0;
    const dy = Number.isFinite(o.dy) ? o.dy : 0;

    const tokens = raw.match(/[MLHVCSQTAZmlhvcsqtaz]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/g);
    if (!tokens || !/^[Mm]/.test(tokens[0])) throw Error('SVG path must start with M or m.');
    const argCounts = {m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0};
    const counts = {};
    let idx = 0, out = [], minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let cx = 0, cy = 0;
    const track = (x, y) => { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); };
    const fmtN = n => Number(n.toFixed(4)).toString();

    while (idx < tokens.length) {
      if (!/^[A-Za-z]$/.test(tokens[idx])) throw Error('Unexpected number outside command near token ' + idx + '.');
      const cmd = tokens[idx++], lower = cmd.toLowerCase(), arity = argCounts[lower];
      counts[cmd] = (counts[cmd] || 0) + 1;
      if (arity === 0) { out.push(cmd); continue; }
      const segs = [];
      do {
        if (idx + arity > tokens.length) throw Error('Missing coordinates for SVG command ' + cmd + '.');
        const nums = [];
        for (let k = 0; k < arity; k++) {
          const v = Number(tokens[idx++]);
          if (!Number.isFinite(v)) throw Error('Invalid number in SVG command ' + cmd + '.');
          nums.push(v);
        }
        const abs = cmd === cmd.toUpperCase();
        if (lower === 'a') {
          const nx = nums[5] * scale + (abs ? dx : 0);
          const ny = nums[6] * scale + (abs ? dy : 0);
          cx = abs ? nx : cx + nx; cy = abs ? ny : cy + ny;
          track(cx, cy);
          segs.push([fmtN(nums[0] * scale), fmtN(nums[1] * scale), fmtN(nums[2]), nums[3] ? '1' : '0', nums[4] ? '1' : '0', fmtN(nx), fmtN(ny)].join(' '));
        } else if (lower === 'h') {
          const nx = nums[0] * scale + (abs ? dx : 0);
          cx = abs ? nx : cx + nx;
          track(cx, cy);
          segs.push(fmtN(nx));
        } else if (lower === 'v') {
          const ny = nums[0] * scale + (abs ? dy : 0);
          cy = abs ? ny : cy + ny;
          track(cx, cy);
          segs.push(fmtN(ny));
        } else {
          const transformed = [];
          for (let k = 0; k < arity; k += 2) {
            const nx = nums[k] * scale + (abs ? dx : 0);
            const ny = nums[k + 1] * scale + (abs ? dy : 0);
            const ax = abs ? nx : cx + nx, ay = abs ? ny : cy + ny;
            track(ax, ay);
            if (k === arity - 2) { cx = ax; cy = ay; }
            transformed.push(fmtN(nx), fmtN(ny));
          }
          segs.push(transformed.join(' '));
        }
      } while (idx < tokens.length && !/^[A-Za-z]$/.test(tokens[idx]));
      out.push(cmd + ' ' + segs.join(' '));
    }
    const bbox = Number.isFinite(minX) ? `[${fmtN(minX)}, ${fmtN(minY)}] → [${fmtN(maxX)}, ${fmtN(maxY)}] (${fmtN(maxX - minX)} × ${fmtN(maxY - minY)})` : 'Empty';
    return [
      'Transformed path:',
      out.join(' '),
      '',
      'Estimated point bounds: ' + bbox,
      'Command histogram: ' + JSON.stringify(counts)
    ].join('\n');
  }

  async function hkdfDerive(input, o = {}) {
    const algo = o.mode || 'SHA-256';
    if (!['SHA-256', 'SHA-512'].includes(algo)) throw Error('Select SHA-256 or SHA-512.');
    const ikm = o.ikm || String(input ?? '');
    if (!ikm) throw Error('Enter input keying material (IKM).');
    const saltStr = String(o.salt ?? '');
    const infoStr = String(o.info ?? 'toolveris-context');
    const bits = Number(o.bits || 256);
    if (![128, 256, 512].includes(bits)) throw Error('Key length must be 128, 256, or 512 bits.');
    const key = await crypto.subtle.importKey('raw', utf8.encode(ikm), 'HKDF', false, ['deriveBits']);
    const derived = new Uint8Array(await crypto.subtle.deriveBits({
      name: 'HKDF',
      hash: algo,
      salt: utf8.encode(saltStr),
      info: utf8.encode(infoStr)
    }, key, bits));
    const hex = Array.from(derived, b => b.toString(16).padStart(2, '0')).join('');
    return [
      `Algorithm: HKDF-${algo} (RFC 5869)`,
      `Salt: ${JSON.stringify(saltStr)} · Info: ${JSON.stringify(infoStr)}`,
      `Length: ${bits} bits (${derived.length} bytes)`,
      `Hex: ${hex}`,
      `Base64: ${b64uFromBytes(derived).replace(/-/g, '+').replace(/_/g, '/')}`
    ].join('\n');
  }

  async function rsaTool(input, o = {}) {
    const mode = o.mode || 'Generate RSA-OAEP 2048';
    if (mode === 'Generate RSA-OAEP 2048') {
      const kp = await crypto.subtle.generateKey({
        name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256'
      }, true, ['encrypt', 'decrypt']);
      return JSON.stringify({
        alg: 'RSA-OAEP-256',
        publicJwk: await crypto.subtle.exportKey('jwk', kp.publicKey),
        privateJwk: await crypto.subtle.exportKey('jwk', kp.privateKey)
      }, null, 2);
    }
    const text = String(input ?? '');
    if (!text) throw Error('Enter plaintext (Encrypt) or base64url ciphertext (Decrypt).');
    let jwk;
    try {
      const parsed = JSON.parse(String(o.other ?? '').trim());
      jwk = mode === 'Encrypt' ? (parsed.publicJwk || parsed) : (parsed.privateJwk || parsed);
    } catch {
      throw Error('Paste valid RSA JWK JSON in the second input.');
    }
    if (mode === 'Encrypt') {
      const bytes = utf8.encode(text);
      if (bytes.length > 190) throw Error('RSA-OAEP-256 (2048-bit) encrypts up to 190 UTF-8 bytes.');
      const pubOnly = {kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RSA-OAEP-256', ext: true};
      const key = await crypto.subtle.importKey('jwk', pubOnly, {name: 'RSA-OAEP', hash: 'SHA-256'}, false, ['encrypt']);
      const ct = new Uint8Array(await crypto.subtle.encrypt({name: 'RSA-OAEP'}, key, bytes));
      return b64uFromBytes(ct);
    }
    if (mode === 'Decrypt') {
      const key = await crypto.subtle.importKey('jwk', jwk, {name: 'RSA-OAEP', hash: 'SHA-256'}, false, ['decrypt']);
      const pt = await crypto.subtle.decrypt({name: 'RSA-OAEP'}, key, b64uToBytes(text));
      return utf8Decode.decode(new Uint8Array(pt));
    }
    throw Error('Select a valid RSA-OAEP action.');
  }

  async function jwtSignTool(input, o = {}) {
    const mode = o.mode || 'Sign HS256';
    const secret = String(o.secret ?? '');
    if (!secret) throw Error('Enter an HMAC secret key.');
    if (mode === 'Verify HMAC JWT') {
      const parts = String(input ?? '').trim().split('.');
      if (parts.length !== 3) throw Error('JWT must have three dot-separated segments.');
      const hdr = JSON.parse(utf8Decode.decode(b64uToBytes(parts[0])));
      const sha = hdr.alg === 'HS256' ? 'SHA-256' : hdr.alg === 'HS384' ? 'SHA-384' : hdr.alg === 'HS512' ? 'SHA-512' : null;
      if (!sha) throw Error('Unsupported HMAC algorithm: ' + hdr.alg);
      const key = await crypto.subtle.importKey('raw', utf8.encode(secret), {name: 'HMAC', hash: sha}, false, ['verify']);
      const ok = await crypto.subtle.verify('HMAC', key, b64uToBytes(parts[2]), utf8.encode(parts[0] + '.' + parts[1]));
      return `JWT ${hdr.alg}: ${ok ? 'Valid signature' : 'Invalid signature'}\nPayload:\n${JSON.stringify(JSON.parse(utf8Decode.decode(b64uToBytes(parts[1]))), null, 2)}`;
    }
    const alg = mode.replace('Sign ', '');
    const sha = alg === 'HS256' ? 'SHA-256' : alg === 'HS384' ? 'SHA-384' : alg === 'HS512' ? 'SHA-512' : null;
    if (!sha) throw Error('Select Sign HS256, HS384, HS512, or Verify.');
    let payload;
    try { payload = JSON.parse(String(input ?? '').trim() || '{}'); } catch { throw Error('Payload must be valid JSON.'); }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw Error('Payload must be a JSON object.');
    const ttl = Number(o.ttlSeconds || 0);
    if (!Object.hasOwn(payload, 'iat')) payload.iat = Math.floor(Date.now() / 1000);
    if (Number.isFinite(ttl) && ttl > 0 && !Object.hasOwn(payload, 'exp')) payload.exp = payload.iat + Math.round(ttl);
    const headerB64 = b64uFromBytes(utf8.encode(JSON.stringify({alg, typ: 'JWT'})));
    const payloadB64 = b64uFromBytes(utf8.encode(JSON.stringify(payload)));
    const signingInput = headerB64 + '.' + payloadB64;
    const key = await crypto.subtle.importKey('raw', utf8.encode(secret), {name: 'HMAC', hash: sha}, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8.encode(signingInput)));
    return signingInput + '.' + b64uFromBytes(sig);
  }

  const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  function encodeB58(bytes) {
    let val = 0n;
    for (const b of bytes) val = (val << 8n) | BigInt(b);
    let out = '';
    while (val > 0n) { out = B58[Number(val % 58n)] + out; val /= 58n; }
    for (const b of bytes) { if (b === 0) out = '1' + out; else break; }
    return out || '1';
  }
  function decodeB58(str) {
    let val = 0n;
    for (const ch of str) {
      const idx = B58.indexOf(ch);
      if (idx < 0) throw Error('Invalid Base58 character: ' + JSON.stringify(ch));
      val = val * 58n + BigInt(idx);
    }
    const bytes = [];
    while (val > 0n) { bytes.unshift(Number(val & 255n)); val >>= 8n; }
    for (const ch of str) { if (ch === '1') bytes.unshift(0); else break; }
    return new Uint8Array(bytes);
  }

  async function base58Codec(input, o = {}) {
    const mode = o.mode || 'Encode';
    const raw = String(input ?? '');
    if (mode === 'Encode') return encodeB58(utf8.encode(raw));
    if (mode === 'Decode') return utf8Decode.decode(decodeB58(raw.trim()));
    if (mode === 'Base58Check Encode') {
      const payload = utf8.encode(raw);
      const h1 = await crypto.subtle.digest('SHA-256', payload);
      const h2 = new Uint8Array(await crypto.subtle.digest('SHA-256', h1));
      const full = new Uint8Array(payload.length + 4);
      full.set(payload, 0);
      full.set(h2.subarray(0, 4), payload.length);
      return encodeB58(full);
    }
    if (mode === 'Base58Check Decode') {
      const full = decodeB58(raw.trim());
      if (full.length < 5) throw Error('Base58Check input is too short.');
      const payload = full.subarray(0, full.length - 4);
      const sum = full.subarray(full.length - 4);
      const h1 = await crypto.subtle.digest('SHA-256', payload);
      const h2 = new Uint8Array(await crypto.subtle.digest('SHA-256', h1));
      for (let i = 0; i < 4; i++) if (sum[i] !== h2[i]) throw Error('Base58Check checksum mismatch.');
      return utf8Decode.decode(payload);
    }
    throw Error('Select a valid Base58 mode.');
  }

  const handlers = {
    'image.compare': compareImages,
    'image.stitch': stitchImages,
    'image.histogram': imageHistogram,
    'audio.join': joinWav,
    'audio.silence': trimSilenceWav,
    'design.bezier': bezierEasing,
    'design.grid': cssGridGen,
    'design.svgpath': svgPathTool,
    'security.hkdf': hkdfDerive,
    'security.rsa': rsaTool,
    'security.jwtsign': jwtSignTool,
    'codec.base58': base58Codec
  };
  return {handlers, encodeB58, decodeB58};
})();
if (typeof module !== 'undefined') module.exports = batch9a;
