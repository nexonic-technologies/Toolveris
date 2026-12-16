'use strict';

const batch6a = (() => {
  const utf8 = new TextEncoder();
  const audio = typeof module !== 'undefined' ? require('./audio.js') : audioTools;
  const extra = typeof module !== 'undefined' ? require('./tools.js') : extraTools;

  async function generateTone(_input, o = {}) {
    const freq = Number.isFinite(o.frequency) ? o.frequency : 440;
    const dur = Number.isFinite(o.duration) ? o.duration : 1.0;
    const sr = Number(o.sampleRate || 44100);
    const gainDb = Number.isFinite(o.gainDb) ? o.gainDb : -6;
    const wave = o.mode || 'Sine';
    if (freq < 20 || freq > 20000) throw Error('Frequency must be 20 to 20,000 Hz.');
    if (dur < 0.1 || dur > 10) throw Error('Duration must be 0.1 to 10 seconds.');
    if (![8000, 22050, 44100, 48000].includes(sr)) throw Error('Unsupported sample rate.');
    if (gainDb < -40 || gainDb > 0) throw Error('Gain must be -40 to 0 dBFS.');

    const frames = Math.round(dur * sr);
    const samples = new Float32Array(frames);
    const amp = Math.pow(10, gainDb / 20);
    const fade = Math.min(Math.floor(frames / 2), Math.round(0.005 * sr));
    for (let i = 0; i < frames; i++) {
      const phase = (i * freq / sr) % 1;
      let val = 0;
      if (wave === 'Sine') val = Math.sin(2 * Math.PI * phase);
      else if (wave === 'Square') val = phase < 0.5 ? 1 : -1;
      else if (wave === 'Triangle') val = 4 * Math.abs(phase - 0.5) - 1;
      else if (wave === 'Sawtooth') val = 2 * phase - 1;
      else throw Error('Unsupported waveform type.');
      let env = 1;
      if (i < fade) env = i / fade;
      else if (i >= frames - fade) env = (frames - i - 1) / fade;
      samples[i] = val * amp * env;
    }
    const blob = audio.encodeWav16(samples, 1, sr);
    return {
      blob,
      audio: true,
      name: 'tone.wav',
      details: [
        'Waveform: ' + wave + ' · ' + freq + ' Hz · ' + gainDb + ' dBFS',
        'Duration: ' + dur.toFixed(2) + ' s · ' + sr + ' Hz · 16-bit mono PCM'
      ],
      summary: wave + ' ' + freq + ' Hz · ' + dur.toFixed(2) + ' s'
    };
  }

  async function wavWaveform(file, o = {}) {
    if (!file || !file.size || file.size > 24 * 1024 * 1024)
      throw Error('Choose a WAV audio file up to 24 MiB.');
    o.check?.();
    const parsed = audio.parseWavBytes(new Uint8Array(await file.arrayBuffer()));
    const w = 960, h = 300;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Insufficient memory for waveform.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#e1e7f0';
    ctx.beginPath();
    ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2);
    ctx.stroke();

    const ch = parsed.channels;
    const step = Math.max(1, Math.floor(parsed.frames / w));
    const mid = h / 2, ampH = h * 0.42;
    ctx.fillStyle = '#315bdd';
    for (let x = 0; x < w; x++) {
      const f0 = Math.floor((x / w) * parsed.frames);
      const f1 = Math.min(parsed.frames, f0 + step);
      let minV = 0, maxV = 0;
      for (let f = f0; f < f1; f++) {
        let mix = 0;
        for (let c = 0; c < ch; c++) mix += parsed.samples[f * ch + c];
        mix /= ch;
        if (mix < minV) minV = mix;
        if (mix > maxV) maxV = mix;
      }
      const yTop = mid - maxV * ampH;
      const barH = Math.max(1, (maxV - minV) * ampH);
      ctx.fillRect(x, yTop, 1, barH);
    }
    ctx.fillStyle = '#172640';
    ctx.font = '13px sans-serif';
    ctx.fillText((file.name || 'audio.wav') + ' · ' + parsed.duration.toFixed(2) + 's · Peak ' + parsed.peakDb, 12, 22);
    const blob = await new Promise(done => canvas.toBlob(done, 'image/png'));
    return {
      canvas,
      blob,
      name: 'waveform.png',
      summary: parsed.duration.toFixed(2) + ' s · Peak ' + parsed.peakDb
    };
  }

  // ISO/IEC 18004 QR Code Byte-mode encoder (Versions 1..10, ECC L/M)
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) {
    GF_EXP[i] = x; GF_EXP[i + 255] = x; GF_LOG[x] = i;
    x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
  }
  const gfMul = (a, b) => (a === 0 || b === 0) ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
  function rsDiv(data, ecLen) {
    let gen = [1];
    for (let i = 0; i < ecLen; i++) {
      const next = new Array(gen.length + 1).fill(0);
      for (let j = 0; j < gen.length; j++) {
        next[j] ^= gen[j];
        next[j + 1] ^= gfMul(gen[j], GF_EXP[i]);
      }
      gen = next;
    }
    const res = new Uint8Array(data.length + ecLen);
    res.set(data);
    for (let i = 0; i < data.length; i++) {
      const factor = res[i];
      if (factor !== 0) for (let j = 0; j < gen.length; j++) res[i + j] ^= gfMul(gen[j], factor);
    }
    return res.subarray(data.length);
  }

  // [dataCodewords, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data]
  const QR_SPEC = {
    L: [
      null,
      [19, 7, 1, 19, 0, 0], [34, 10, 1, 34, 0, 0], [55, 15, 1, 55, 0, 0],
      [80, 20, 1, 80, 0, 0], [108, 26, 1, 108, 0, 0], [136, 18, 2, 68, 0, 0],
      [156, 20, 2, 78, 0, 0], [194, 24, 2, 97, 0, 0], [232, 30, 2, 116, 0, 0],
      [274, 18, 2, 68, 2, 69]
    ],
    M: [
      null,
      [16, 10, 1, 16, 0, 0], [28, 16, 1, 28, 0, 0], [44, 26, 1, 44, 0, 0],
      [64, 18, 2, 32, 0, 0], [86, 24, 2, 43, 0, 0], [108, 16, 4, 27, 0, 0],
      [124, 18, 4, 31, 0, 0], [154, 22, 2, 38, 2, 39], [182, 22, 3, 36, 2, 37],
      [216, 26, 4, 43, 1, 44]
    ]
  };
  const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

  function encodeQRMatrix(text, ecc = 'M') {
    const raw = utf8.encode(text);
    if (!raw.length || raw.length > 271) throw Error('Enter 1 to 271 UTF-8 bytes for QR code.');
    const table = QR_SPEC[ecc] || QR_SPEC.M;
    let ver = 0;
    for (let v = 1; v <= 10; v++) {
      const cap = table[v][0] - (v >= 10 ? 3 : 2);
      if (raw.length <= cap) { ver = v; break; }
    }
    if (!ver) throw Error('Text exceeds Version 10 capacity (' + (ecc === 'M' ? '213' : '271') + ' bytes).');

    const [totalData, ecLen, g1B, g1D, g2B, g2D] = table[ver];
    const bits = [];
    const pushBits = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    pushBits(4, 4); // Byte mode
    pushBits(raw.length, ver >= 10 ? 16 : 8);
    for (const b of raw) pushBits(b, 8);
    pushBits(0, Math.min(4, totalData * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    for (let pad = 0; bits.length < totalData * 8; pad++) pushBits(pad % 2 === 0 ? 0xec : 0x11, 8);

    const dataBytes = new Uint8Array(totalData);
    for (let i = 0; i < totalData; i++) {
      let byte = 0;
      for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i * 8 + b];
      dataBytes[i] = byte;
    }

    const blocks = [], ecs = [];
    let off = 0;
    for (let i = 0; i < g1B; i++) { blocks.push(dataBytes.subarray(off, off + g1D)); off += g1D; }
    for (let i = 0; i < g2B; i++) { blocks.push(dataBytes.subarray(off, off + g2D)); off += g2D; }
    for (const blk of blocks) ecs.push(rsDiv(blk, ecLen));

    const stream = [];
    const maxDataLen = Math.max(g1D, g2D);
    for (let i = 0; i < maxDataLen; i++) for (const blk of blocks) if (i < blk.length) stream.push(blk[i]);
    for (let i = 0; i < ecLen; i++) for (const ec of ecs) stream.push(ec[i]);

    const size = 17 + 4 * ver;
    const grid = Array.from({length: size}, () => new Int8Array(size).fill(-1));
    const fixed = Array.from({length: size}, () => new Uint8Array(size));
    const setMod = (r, c, v) => { grid[r][c] = v; fixed[r][c] = 1; };

    const drawFinder = (r0, c0) => {
      for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
        const rr = r0 + r, cc = c0 + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const on = r >= 0 && r <= 6 && c >= 0 && c <= 6 &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setMod(rr, cc, on ? 1 : 0);
      }
    };
    drawFinder(0, 0); drawFinder(0, size - 7); drawFinder(size - 7, 0);

    for (const r0 of ALIGN[ver]) for (const c0 of ALIGN[ver]) {
      if (fixed[r0][c0]) continue;
      for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++)
        setMod(r0 + r, c0 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1 ? 1 : 0);
    }
    for (let i = 8; i < size - 8; i++) {
      if (!fixed[6][i]) setMod(6, i, i % 2 === 0 ? 1 : 0);
      if (!fixed[i][6]) setMod(i, 6, i % 2 === 0 ? 1 : 0);
    }
    setMod(size - 8, 8, 1);

    // Reserve format & version info cells
    for (let i = 0; i < 9; i++) {
      if (!fixed[8][i]) setMod(8, i, 0);
      if (!fixed[i][8]) setMod(i, 8, 0);
    }
    for (let i = size - 8; i < size; i++) { setMod(8, i, 0); setMod(i, 8, 0); }
    if (ver >= 7) {
      let rem = ver;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
      const vBits = (ver << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const bit = (vBits >> i) & 1;
        const a = Math.floor(i / 3), b = size - 11 + (i % 3);
        setMod(a, b, bit); setMod(b, a, bit);
      }
    }

    // Place data bits
    let bitIdx = 0;
    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      const up = ((size - 1 - col - (col < 6 ? 1 : 0)) / 2) % 2 === 0;
      for (let step = 0; step < size; step++) {
        const r = up ? size - 1 - step : step;
        for (const dc of [0, -1]) {
          const c = col + dc;
          if (!fixed[r][c]) {
            const b = bitIdx < stream.length * 8 ? (stream[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1 : 0;
            grid[r][c] = b;
            bitIdx++;
          }
        }
      }
    }

    const maskFn = [
      (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (_r, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0, (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    ];

    let bestMask = 0, bestScore = Infinity, bestGrid = null;
    for (let m = 0; m < 8; m++) {
      const test = grid.map((row, r) => row.map((v, c) => fixed[r][c] ? v : (v ^ (maskFn[m](r, c) ? 1 : 0))));
      const fmtData = ((ecc === 'L' ? 1 : 0) << 3) | m;
      let rem = fmtData << 10;
      for (let i = 4; i >= 0; i--) if ((rem >> (i + 10)) & 1) rem ^= 0x537 << i;
      const fmtBits = ((fmtData << 10) | rem) ^ 0x5412;
      for (let i = 0; i <= 5; i++) test[8][i] = (fmtBits >> (14 - i)) & 1;
      test[8][7] = (fmtBits >> 8) & 1; test[8][8] = (fmtBits >> 7) & 1; test[7][8] = (fmtBits >> 6) & 1;
      for (let i = 0; i <= 5; i++) test[5 - i][8] = (fmtBits >> (5 - i)) & 1;
      for (let i = 0; i <= 7; i++) test[8][size - 1 - i] = (fmtBits >> i) & 1;
      for (let i = 0; i <= 6; i++) test[size - 1 - i][8] = (fmtBits >> (14 - i)) & 1;

      let score = 0, dark = 0;
      for (let r = 0; r < size; r++) {
        let runR = 1, runC = 1;
        for (let c = 0; c < size; c++) {
          if (test[r][c]) dark++;
          if (c > 0) {
            if (test[r][c] === test[r][c - 1]) runR++; else { if (runR >= 5) score += 3 + (runR - 5); runR = 1; }
            if (test[c][r] === test[c - 1][r]) runC++; else { if (runC >= 5) score += 3 + (runC - 5); runC = 1; }
          }
          if (r < size - 1 && c < size - 1 && test[r][c] === test[r + 1][c] && test[r][c] === test[r][c + 1] && test[r][c] === test[r + 1][c + 1])
            score += 3;
        }
        if (runR >= 5) score += 3 + (runR - 5);
        if (runC >= 5) score += 3 + (runC - 5);
      }
      score += Math.floor(Math.abs(dark * 100 / (size * size) - 50) / 5) * 10;
      if (score < bestScore) { bestScore = score; bestMask = m; bestGrid = test; }
    }
    return {version: ver, size, mask: bestMask, ecc, matrix: bestGrid};
  }

  async function generateQR(input, o = {}) {
    const text = String(input ?? '');
    if (!text) throw Error('Enter text or a URL to encode as a QR code.');
    const qr = encodeQRMatrix(text, o.mode || 'M');
    const scale = 8, margin = 4;
    const px = (qr.size + margin * 2) * scale;
    const canvas = document.createElement('canvas');
    canvas.width = px; canvas.height = px;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = '#172640';
    for (let r = 0; r < qr.size; r++) for (let c = 0; c < qr.size; c++)
      if (qr.matrix[r][c]) ctx.fillRect((c + margin) * scale, (r + margin) * scale, scale, scale);
    const blob = await new Promise(done => canvas.toBlob(done, 'image/png'));
    return {
      canvas,
      blob,
      name: 'qrcode.png',
      details: ['QR Version ' + qr.version + ' (' + qr.size + '×' + qr.size + ' modules) · ECC ' + qr.ecc + ' · Mask ' + qr.mask],
      summary: 'QR v' + qr.version + ' · ' + px + '×' + px + ' px'
    };
  }

  const SCALES = {
    'Minor Second (1.067)': 1.067, 'Major Second (1.125)': 1.125, 'Minor Third (1.200)': 1.2,
    'Major Third (1.250)': 1.25, 'Perfect Fourth (1.333)': 1.333, 'Golden Ratio (1.618)': 1.618
  };

  function typeScale(_input, o = {}) {
    const base = Number.isFinite(o.base) ? o.base : 16;
    const steps = Number.isInteger(o.steps) ? o.steps : 6;
    const ratio = SCALES[o.mode || 'Major Third (1.250)'];
    if (base < 10 || base > 32) throw Error('Base font size must be 10 to 32 px.');
    if (steps < 3 || steps > 12) throw Error('Steps must be 3 to 12.');
    if (!ratio) throw Error('Select a valid scale ratio.');

    const names = ['xs', 'sm', 'base', 'md', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl'];
    const css = [':root {'];
    const table = [];
    for (let i = -2; i < steps - 2; i++) {
      const px = base * Math.pow(ratio, i);
      const rem = px / 16;
      const lh = px >= 28 ? 1.15 : px >= 20 ? 1.3 : 1.5;
      const label = names[i + 2] || 'step-' + i;
      css.push(`  --text-${label}: ${rem.toFixed(3)}rem; /* ${px.toFixed(1)}px · line-height ${lh} */`);
      table.push(`${label.padEnd(6)} ${px.toFixed(1).padStart(6)} px · ${rem.toFixed(3)} rem · line-height ${lh}`);
    }
    css.push('}');
    return [...css, '', 'Scale breakdown:', ...table].join('\n');
  }

  function formatXML(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste XML markup to format and validate.');
    if (utf8.encode(raw).length > 1048576) throw Error('XML input exceeds 1 MiB.');
    const tokens = raw.match(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[\s\S]*?>|<\/?[A-Za-z_][\w:.-]*(?:\s+[^<>]*)?\/?>|[^<]+/g);
    if (!tokens || tokens.join('') !== raw) throw Error('Invalid XML syntax near markup delimiter.');

    const stack = [], out = [];
    for (const tok of tokens) {
      if (tok.startsWith('</')) {
        const name = tok.slice(2, -1).trim();
        const top = stack.pop();
        if (top !== name) throw Error('Mismatched closing tag </' + name + '>' + (top ? ' (expected </' + top + '>)' : '') + '.');
        out.push('  '.repeat(stack.length) + '</' + name + '>');
      } else if (tok.startsWith('<?') || tok.startsWith('<!--') || tok.startsWith('<!')) {
        out.push('  '.repeat(stack.length) + tok.trim());
      } else if (tok.startsWith('<')) {
        const selfClose = tok.endsWith('/>');
        const name = tok.slice(1).match(/^[A-Za-z_][\w:.-]*/)?.[0];
        if (!name) throw Error('Invalid XML tag: ' + tok);
        out.push('  '.repeat(stack.length) + tok.trim());
        if (!selfClose) stack.push(name);
      } else {
        const trimmed = tok.trim();
        if (trimmed) out.push('  '.repeat(stack.length) + trimmed);
      }
    }
    if (stack.length) throw Error('Unclosed XML tag <' + stack[stack.length - 1] + '>.');
    return o.mode === 'Minify' ? out.map(l => l.trim()).join('') : out.join('\n');
  }

  function yamlScalar(raw) {
    if (raw === '' || raw === 'null' || raw === '~') return null;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(raw)) return Number(raw);
    if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'")))
      return raw.slice(1, -1);
    if (raw.startsWith('[') && raw.endsWith(']')) return JSON.parse(raw);
    if (raw.startsWith('{') && raw.endsWith('}')) return JSON.parse(raw);
    return raw;
  }

  function yamlTool(input, o = {}) {
    const raw = String(input ?? '');
    if (!raw.trim()) throw Error('Paste YAML or JSON to convert.');
    if (o.mode === 'JSON to YAML') {
      const obj = JSON.parse(raw);
      const dump = (v, indent = 0) => {
        const pad = '  '.repeat(indent);
        if (v === null) return 'null';
        if (typeof v !== 'object') return typeof v === 'string' && /[:#\n"']|^$/.test(v) ? JSON.stringify(v) : String(v);
        if (Array.isArray(v)) {
          if (!v.length) return '[]';
          return v.map(item => typeof item === 'object' && item !== null
            ? pad + '-\n' + dump(item, indent + 1) : pad + '- ' + dump(item, 0)).join('\n');
        }
        const entries = Object.entries(v);
        if (!entries.length) return '{}';
        return entries.map(([k, val]) => typeof val === 'object' && val !== null && (Array.isArray(val) ? val.length : Object.keys(val).length)
          ? pad + k + ':\n' + dump(val, indent + 1)
          : pad + k + ': ' + dump(val, 0)).join('\n');
      };
      return dump(obj);
    }

    const lines = raw.split(/\r\n?|\n/)
      .map(l => l.replace(/\s+#.*$/, ''))
      .filter(l => l.trim() && !l.trim().startsWith('#') && l.trim() !== '---');
    if (lines.some(l => /[&*][A-Za-z0-9_-]+/.test(l.trim()) && l.trim().startsWith('&')))
      throw Error('YAML anchors and aliases are unsupported.');

    const parseBlock = (idx, minIndent) => {
      const first = lines[idx];
      const isArr = first.trim().startsWith('-');
      const container = isArr ? [] : {};
      while (idx < lines.length) {
        const line = lines[idx];
        const indent = line.search(/\S/);
        if (indent < minIndent) break;
        const trimmed = line.trim();
        if (isArr) {
          if (!trimmed.startsWith('-')) break;
          const rest = trimmed.slice(1).trim();
          if (!rest) {
            const [child, next] = parseBlock(idx + 1, indent + 1);
            container.push(child); idx = next;
          } else if (rest.includes(': ') || rest.endsWith(':')) {
            const sub = {};
            const col = rest.indexOf(':');
            const k = rest.slice(0, col).trim(), v = rest.slice(col + 1).trim();
            sub[k] = v ? yamlScalar(v) : null;
            idx++;
            while (idx < lines.length && lines[idx].search(/\S/) > indent) {
              const sLine = lines[idx].trim();
              const sc = sLine.indexOf(':');
              if (sc < 0) break;
              sub[sLine.slice(0, sc).trim()] = yamlScalar(sLine.slice(sc + 1).trim());
              idx++;
            }
            container.push(sub);
          } else {
            container.push(yamlScalar(rest)); idx++;
          }
        } else {
          if (trimmed.startsWith('-')) break;
          const col = trimmed.indexOf(':');
          if (col <= 0) throw Error('Expected key: value at line "' + trimmed + '".');
          const key = trimmed.slice(0, col).trim();
          const val = trimmed.slice(col + 1).trim();
          if (!val && idx + 1 < lines.length && lines[idx + 1].search(/\S/) > indent) {
            const [child, next] = parseBlock(idx + 1, indent + 1);
            container[key] = child; idx = next;
          } else {
            container[key] = yamlScalar(val); idx++;
          }
        }
      }
      return [container, idx];
    };
    const [parsed] = parseBlock(0, 0);
    return JSON.stringify(parsed, null, 2);
  }

  function tomlToJson(input) {
    const raw = String(input ?? '');
    if (!raw.trim()) throw Error('Paste TOML configuration to convert.');
    const root = {};
    let current = root;

    const parseVal = v => {
      if (v === 'true') return true;
      if (v === 'false') return false;
      if (/^[+-]?\d[\d_]*$/.test(v)) return Number(v.replace(/_/g, ''));
      if (/^[+-]?\d[\d_]*\.\d[\d_]*$/.test(v)) return Number(v.replace(/_/g, ''));
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))
        return v.slice(1, -1);
      if (v.startsWith('[') && v.endsWith(']')) {
        const inner = v.slice(1, -1).trim();
        return inner ? inner.split(',').map(s => parseVal(s.trim())) : [];
      }
      if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2}))?$/.test(v)) return v;
      throw Error('Unsupported TOML value: ' + v);
    };

    const setPath = (obj, parts, val) => {
      let cur = obj;
      for (let i = 0; i < parts.length - 1; i++) {
        if (!Object.hasOwn(cur, parts[i])) cur[parts[i]] = {};
        cur = cur[parts[i]];
      }
      cur[parts[parts.length - 1]] = val;
    };

    for (const [idx, line] of raw.split(/\r\n?|\n/).entries()) {
      const clean = line.replace(/\s+#(?=(?:[^"']*["'][^"']*["'])*[^"']*$).*$/, '').trim();
      if (!clean || clean.startsWith('#')) continue;
      if (clean.startsWith('[[') && clean.endsWith(']]')) {
        const parts = clean.slice(2, -2).split('.').map(s => s.trim());
        let cur = root;
        for (let i = 0; i < parts.length - 1; i++) {
          if (!Object.hasOwn(cur, parts[i])) cur[parts[i]] = {};
          cur = cur[parts[i]];
        }
        const leaf = parts[parts.length - 1];
        if (!Array.isArray(cur[leaf])) cur[leaf] = [];
        const item = {};
        cur[leaf].push(item);
        current = item;
      } else if (clean.startsWith('[') && clean.endsWith(']')) {
        const parts = clean.slice(1, -1).split('.').map(s => s.trim());
        let cur = root;
        for (const p of parts) {
          if (!Object.hasOwn(cur, p)) cur[p] = {};
          cur = cur[p];
        }
        current = cur;
      } else {
        const eq = clean.indexOf('=');
        if (eq <= 0) throw Error('Invalid TOML syntax at line ' + (idx + 1) + '.');
        const parts = clean.slice(0, eq).split('.').map(s => s.trim().replace(/^["']|["']$/g, ''));
        setPath(current, parts, parseVal(clean.slice(eq + 1).trim()));
      }
    }
    return JSON.stringify(root, null, 2);
  }

  function queryJsonPath(input, o = {}) {
    const path = (o.path || '$').trim();
    if (!path.startsWith('$')) throw Error('JSONPath must start with $ (e.g. $.items[*].name).');
    const data = JSON.parse(input);
    const segments = [];
    let rest = path.slice(1);
    while (rest.length) {
      if (rest.startsWith('..')) {
        const m = rest.slice(2).match(/^([A-Za-z0-9_$-]+)/);
        if (!m) throw Error('Invalid recursive descent path.');
        segments.push({type: 'desc', key: m[1]});
        rest = rest.slice(2 + m[1].length);
      } else if (rest.startsWith('.')) {
        const m = rest.slice(1).match(/^(\*|[A-Za-z0-9_$-]+)/);
        if (!m) throw Error('Invalid dot property in JSONPath.');
        segments.push(m[1] === '*' ? {type: 'wild'} : {type: 'key', key: m[1]});
        rest = rest.slice(1 + m[1].length);
      } else if (rest.startsWith('[')) {
        const m = rest.match(/^\[(\*|\d+|'[^']*'|"[^"]*")\]/);
        if (!m) throw Error('Invalid bracket selector in JSONPath.');
        const inner = m[1];
        if (inner === '*') segments.push({type: 'wild'});
        else if (/^\d+$/.test(inner)) segments.push({type: 'idx', idx: Number(inner)});
        else segments.push({type: 'key', key: inner.slice(1, -1)});
        rest = rest.slice(m[0].length);
      } else throw Error('Unexpected JSONPath token near: ' + rest);
    }

    let current = [data];
    for (const seg of segments) {
      const next = [];
      for (const node of current) {
        if (node === null || typeof node !== 'object') continue;
        if (seg.type === 'key' && !Array.isArray(node) && Object.hasOwn(node, seg.key)) next.push(node[seg.key]);
        else if (seg.type === 'idx' && Array.isArray(node) && seg.idx < node.length) next.push(node[seg.idx]);
        else if (seg.type === 'wild') next.push(...(Array.isArray(node) ? node : Object.values(node)));
        else if (seg.type === 'desc') {
          const walk = n => {
            if (n && typeof n === 'object') {
              if (!Array.isArray(n) && Object.hasOwn(n, seg.key)) next.push(n[seg.key]);
              for (const child of (Array.isArray(n) ? n : Object.values(n))) walk(child);
            }
          };
          walk(node);
        }
      }
      current = next;
    }
    return JSON.stringify(current, null, 2);
  }

  const HTTP_CODES = {
    200: 'OK', 201: 'Created', 204: 'No Content', 301: 'Moved Permanently', 302: 'Found',
    304: 'Not Modified', 307: 'Temporary Redirect', 308: 'Permanent Redirect',
    400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found',
    405: 'Method Not Allowed', 409: 'Conflict', 429: 'Too Many Requests',
    500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Timeout'
  };

  function inspectHTTP(input) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste HTTP headers or a status code (e.g. 429).');
    if (/^\d{3}$/.test(raw)) {
      const code = Number(raw);
      if (code < 100 || code > 599) throw Error('HTTP status codes range from 100 to 599.');
      const cls = code < 200 ? 'Informational' : code < 300 ? 'Success' : code < 400 ? 'Redirection' : code < 500 ? 'Client Error' : 'Server Error';
      return 'Status: ' + code + ' ' + (HTTP_CODES[code] || 'Standard/Custom') + '\nClass: ' + cls;
    }
    const lines = raw.split(/\r\n?|\n/);
    const headers = new Map();
    const startLine = lines[0];
    for (const line of lines.slice(startLine.includes(':') ? 0 : 1)) {
      const col = line.indexOf(':');
      if (col <= 0) continue;
      const k = line.slice(0, col).trim().toLowerCase();
      const v = line.slice(col + 1).trim();
      headers.set(k, headers.has(k) ? headers.get(k) + ', ' + v : v);
    }
    if (!headers.size) throw Error('No valid Name: Value headers found.');
    const notes = [];
    if (!headers.has('content-security-policy')) notes.push('Missing Content-Security-Policy');
    if (!headers.has('x-content-type-options')) notes.push('Missing X-Content-Type-Options: nosniff');
    if (!headers.has('strict-transport-security')) notes.push('Missing Strict-Transport-Security (HSTS)');
    if (headers.has('set-cookie') && !/httponly/i.test(headers.get('set-cookie'))) notes.push('Set-Cookie without HttpOnly');
    return [
      'Parsed ' + headers.size + ' header(s)' + (startLine.includes(':') ? '' : ' · ' + startLine),
      ...(notes.length ? ['Security notes: ' + notes.join('; ')] : ['Core security headers present']),
      '',
      ...[...headers.entries()].map(([k, v]) => k + ': ' + v)
    ].join('\n');
  }

  function auditCSP(input) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste a Content-Security-Policy header value.');
    const directives = raw.split(';').map(s => s.trim()).filter(Boolean);
    if (!directives.length) throw Error('No CSP directives found.');
    const map = new Map(), warnings = [];
    for (const d of directives) {
      const parts = d.split(/\s+/);
      const name = parts[0].toLowerCase();
      const vals = parts.slice(1);
      if (map.has(name)) warnings.push('Duplicate directive "' + name + '" (browsers ignore subsequent ones)');
      else map.set(name, vals);
      if (vals.includes("'unsafe-inline'")) warnings.push(name + " allows 'unsafe-inline'");
      if (vals.includes("'unsafe-eval'")) warnings.push(name + " allows 'unsafe-eval'");
      if (vals.includes('*')) warnings.push(name + ' uses wildcard *');
      if (vals.some(v => v.startsWith('http:'))) warnings.push(name + ' allows insecure http: source');
    }
    if (!map.has('default-src') && !map.has('script-src')) warnings.push('Neither default-src nor script-src is set');
    if (!map.has('object-src')) warnings.push("Consider setting object-src 'none'");
    if (!map.has('base-uri')) warnings.push("Consider setting base-uri 'none' or 'self'");
    return [
      'Directives: ' + map.size + ' · Warnings: ' + warnings.length,
      ...(warnings.length ? ['', 'Findings:', ...warnings.map(w => '- ' + w)] : ['No common CSP weaknesses detected']),
      '',
      'Formatted policy:',
      ...[...map.entries()].map(([k, v]) => k + (v.length ? ' ' + v.join(' ') : '') + ';')
    ].join('\n');
  }

  function auditRobots(input, o = {}) {
    const raw = String(input ?? '');
    if (!raw.trim()) throw Error('Paste robots.txt content to inspect.');
    const rules = [];
    let agents = [];
    const sitemaps = [];
    for (const line of raw.split(/\r\n?|\n/)) {
      const clean = line.replace(/#.*$/, '').trim();
      if (!clean) { agents = []; continue; }
      const col = clean.indexOf(':');
      if (col <= 0) continue;
      const key = clean.slice(0, col).trim().toLowerCase();
      const val = clean.slice(col + 1).trim();
      if (key === 'user-agent') agents.push(val.toLowerCase());
      else if (key === 'allow' || key === 'disallow') {
        for (const ua of (agents.length ? agents : ['*'])) rules.push({ua, allow: key === 'allow', path: val});
      } else if (key === 'sitemap') sitemaps.push(val);
    }

    const testAgent = (o.agent || '*').trim().toLowerCase();
    const testPath = (o.testPath || '/').trim() || '/';
    const matchingAgents = rules.some(r => r.ua === testAgent) ? testAgent : '*';
    const applicable = rules.filter(r => r.ua === matchingAgents && r.path && testPath.startsWith(r.path.replace(/\*.*$/, '')));
    applicable.sort((a, b) => b.path.length - a.path.length || (a.allow ? -1 : 1));
    const decision = applicable.length ? (applicable[0].allow ? 'Allowed' : 'Disallowed') : 'Allowed (no matching rule)';

    return [
      'Rules parsed: ' + rules.length + ' · Sitemaps: ' + sitemaps.length,
      'Test path "' + testPath + '" for agent "' + testAgent + '": ' + decision,
      ...(applicable.length ? ['Matched rule: ' + (applicable[0].allow ? 'Allow: ' : 'Disallow: ') + applicable[0].path] : [])
    ].join('\n');
  }

  function inspectEmailHeaders(input) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste raw RFC 5322 email headers.');
    const unfolded = raw.replace(/\r\n?|\n(?=[ \t])/g, ' ');
    const headers = [], received = [];
    for (const line of unfolded.split(/\r\n?|\n/)) {
      if (!line.trim()) break;
      const col = line.indexOf(':');
      if (col <= 0) continue;
      const name = line.slice(0, col).trim();
      const val = line.slice(col + 1).trim();
      headers.push([name.toLowerCase(), val]);
      if (name.toLowerCase() === 'received') received.push(val);
    }
    if (!headers.length) throw Error('No valid email headers found.');
    const get = k => headers.find(([name]) => name === k)?.[1] || '(missing)';
    const auth = headers.filter(([name]) => name === 'authentication-results').map(([, v]) => v);
    return [
      'From: ' + get('from'),
      'To: ' + get('to'),
      'Subject: ' + get('subject'),
      'Date: ' + get('date'),
      'Message-ID: ' + get('message-id'),
      'Return-Path: ' + get('return-path'),
      'Received hops: ' + received.length,
      ...(auth.length ? ['Authentication-Results: ' + auth.join(' | ')] : ['Authentication-Results: (none)']),
      ...(received.length ? ['', 'Hop trace (newest first):', ...received.slice(0, 10).map((r, i) => (i + 1) + '. ' + r)] : [])
    ].join('\n');
  }

  return {
    handlers: {
      'audio.tone': generateTone,
      'audio.waveform': wavWaveform,
      'design.qr': generateQR,
      'design.typography': typeScale,
      'dev.xml': formatXML,
      'dev.yaml': yamlTool,
      'dev.toml': tomlToJson,
      'dev.jsonpath': queryJsonPath,
      'dev.http': inspectHTTP,
      'dev.csp': auditCSP,
      'web.robots': auditRobots,
      'web.email': inspectEmailHeaders
    },
    encodeQRMatrix
  };
})();
if (typeof module !== 'undefined') module.exports = batch6a;
