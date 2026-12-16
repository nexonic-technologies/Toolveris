'use strict';

const batch14a = (() => {
  const utf8 = new TextEncoder();
  const utf8Decode = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
  const sharedMedia = typeof module !== 'undefined' ? require('./media.js') : media;
  const sharedAudio = typeof module !== 'undefined' ? require('./audio.js') : audioTools;
  const util = typeof module !== 'undefined' ? require('./utilities.js') : utilities;

  async function extractChannelImage(file, o = {}) {
    const mode = o.mode || 'Red grayscale';
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const ctx = sharedMedia.surface(w, h, false);
      ctx.drawImage(bitmap, 0, 0);
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        if ((i & 16383) === 0) o.check?.();
        const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
        if (mode === 'Red tinted') { d[i + 1] = 0; d[i + 2] = 0; }
        else if (mode === 'Green tinted') { d[i] = 0; d[i + 2] = 0; }
        else if (mode === 'Blue tinted') { d[i] = 0; d[i + 1] = 0; }
        else if (mode === 'Green grayscale') { d[i] = d[i + 1] = d[i + 2] = g; }
        else if (mode === 'Blue grayscale') { d[i] = d[i + 1] = d[i + 2] = b; }
        else if (mode === 'Alpha mask') { d[i] = d[i + 1] = d[i + 2] = a; d[i + 3] = 255; }
        else if (mode === 'Luminance (Rec.709)') {
          const y = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
          d[i] = d[i + 1] = d[i + 2] = y;
        } else {
          d[i] = d[i + 1] = d[i + 2] = r;
        }
      }
      ctx.putImageData(img, 0, 0);
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {blob, canvas: ctx.canvas, name: 'channel.png', summary: `${w}×${h} · ${mode}`};
    } finally {
      bitmap.close();
    }
  }

  async function halftoneImage(file, o = {}) {
    const mode = o.mode || 'Ink dots on light';
    const cell = Number.isFinite(o.cellSize) ? Math.round(o.cellSize) : 8;
    if (cell < 3 || cell > 48) throw Error('Dot cell size must be between 3 and 48 px.');
    const dotC = util.parseColor(o.dotColor || '#172640');
    const bgC = util.parseColor(o.bgColor || '#ffffff');
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const srcCtx = sharedMedia.surface(w, h, false);
      srcCtx.drawImage(bitmap, 0, 0);
      const s = srcCtx.getImageData(0, 0, w, h).data;
      const outCtx = sharedMedia.surface(w, h, false);
      const inverted = mode === 'Light dots on dark';
      const fillBg = inverted ? `rgb(${dotC.r},${dotC.g},${dotC.b})` : `rgb(${bgC.r},${bgC.g},${bgC.b})`;
      const fillDot = inverted ? `rgb(${bgC.r},${bgC.g},${bgC.b})` : `rgb(${dotC.r},${dotC.g},${dotC.b})`;
      outCtx.fillStyle = fillBg;
      outCtx.fillRect(0, 0, w, h);
      outCtx.fillStyle = fillDot;
      let dots = 0;
      for (let cy = 0; cy < h; cy += cell) {
        if (cy % (cell * 8) === 0) o.check?.();
        const yEnd = Math.min(h, cy + cell);
        for (let cx = 0; cx < w; cx += cell) {
          const xEnd = Math.min(w, cx + cell);
          let sum = 0, count = 0;
          for (let y = cy; y < yEnd; y++) {
            for (let x = cx; x < xEnd; x++) {
              const i = (y * w + x) * 4;
              const a = s[i + 3] / 255;
              const l = (0.2126 * s[i] + 0.7152 * s[i + 1] + 0.0722 * s[i + 2]) / 255;
              sum += 1 - (1 - l) * a;
              count++;
            }
          }
          const avg = count ? sum / count : 1;
          const weight = inverted ? avg : 1 - avg;
          const radius = Math.sqrt(Math.max(0, Math.min(1, weight))) * cell * 0.52;
          if (radius >= 0.35) {
            outCtx.beginPath();
            outCtx.arc(cx + cell / 2, cy + cell / 2, radius, 0, Math.PI * 2);
            outCtx.fill();
            dots++;
          }
        }
      }
      const blob = await sharedMedia.encode(outCtx.canvas, 'image/png');
      return {blob, canvas: outCtx.canvas, name: 'halftone.png', summary: `${w}×${h} · ${cell}px grid (${dots} dots)`};
    } finally {
      bitmap.close();
    }
  }

  async function readAudio(file, check) {
    if (!file.size || file.size > 24 * 1024 * 1024) throw Error('Choose a WAV file up to 24 MiB.');
    check?.();
    return sharedAudio.parseWavBytes(new Uint8Array(await file.arrayBuffer()));
  }

  async function panWavAudio(file, o = {}) {
    if (!file) throw Error('Choose a WAV file.');
    const panPct = Number.isFinite(o.pan) ? o.pan : -35;
    const widthPct = Number.isFinite(o.width) ? o.width : 100;
    if (panPct < -100 || panPct > 100) throw Error('Stereo pan must be between -100 (L) and +100 (R).');
    if (widthPct < 0 || widthPct > 200) throw Error('Stereo width must be between 0% and 200%.');
    const wav = await readAudio(file, o.check);
    const {channels, sampleRate, samples, frames} = wav;
    if (channels > 2) throw Error('Choose a mono or stereo WAV for panning.');
    const out = new Float32Array(frames * 2);
    const theta = ((panPct + 100) / 200) * (Math.PI / 2);
    const gL = Math.cos(theta), gR = Math.sin(theta);
    const width = widthPct / 100;
    const norm = Math.max(1, width);
    let peak = 0;
    for (let i = 0; i < frames; i++) {
      if ((i & 32767) === 0) o.check?.();
      let l = channels === 1 ? samples[i] : samples[i * channels];
      let r = channels === 1 ? samples[i] : samples[i * channels + 1];
      const mid = (l + r) * 0.5;
      const side = (l - r) * 0.5 * width;
      l = ((mid + side) / norm) * gL;
      r = ((mid - side) / norm) * gR;
      const clampedL = Math.max(-1, Math.min(1, l));
      const clampedR = Math.max(-1, Math.min(1, r));
      out[i * 2] = clampedL;
      out[i * 2 + 1] = clampedR;
      peak = Math.max(peak, Math.abs(clampedL), Math.abs(clampedR));
    }
    const bytes = sharedAudio.encodeWav16(out, 2, sampleRate);
    const blob = new Blob([bytes], {type: 'audio/wav'});
    return {
      blob, audio: true, name: 'panned.wav',
      summary: `Stereo ${sampleRate} Hz · Pan ${panPct > 0 ? '+' : ''}${panPct}% · Width ${widthPct}%`,
      details: [`Frames: ${frames}`, `Output channels: 2 (stereo)`, `Peak level: ${(20 * Math.log10(Math.max(peak, 1e-6))).toFixed(1)} dBFS`]
    };
  }

  async function tremoloWavAudio(file, o = {}) {
    if (!file) throw Error('Choose a WAV file.');
    const rateHz = Number.isFinite(o.rateHz) ? o.rateHz : 5;
    const depthPct = Number.isFinite(o.depth) ? o.depth : 65;
    const shape = o.mode || 'Sine LFO';
    if (rateHz < 0.2 || rateHz > 40) throw Error('LFO rate must be between 0.2 and 40 Hz.');
    if (depthPct < 1 || depthPct > 100) throw Error('Tremolo depth must be between 1% and 100%.');
    const wav = await readAudio(file, o.check);
    const {channels, sampleRate, samples, frames} = wav;
    const out = new Float32Array(frames * channels);
    const depth = depthPct / 100;
    for (let i = 0; i < frames; i++) {
      if ((i & 32767) === 0) o.check?.();
      const phase = ((i / sampleRate) * rateHz) % 1;
      let unipolar;
      if (shape === 'Triangle LFO') unipolar = phase < 0.5 ? phase * 2 : 2 - phase * 2;
      else if (shape === 'Square LFO') unipolar = phase < 0.5 ? 1 : 0;
      else unipolar = 0.5 + 0.5 * Math.sin(2 * Math.PI * phase);
      const gain = (1 - depth) + depth * unipolar;
      for (let c = 0; c < channels; c++) out[i * channels + c] = samples[i * channels + c] * gain;
    }
    const bytes = sharedAudio.encodeWav16(out, channels, sampleRate);
    const blob = new Blob([bytes], {type: 'audio/wav'});
    return {
      blob, audio: true, name: 'tremolo.wav',
      summary: `${channels === 1 ? 'Mono' : channels + ' ch'} ${sampleRate} Hz · ${shape} @ ${rateHz} Hz (${depthPct}%)`,
      details: [`Duration: ${(frames / sampleRate).toFixed(2)} s`, `Minimum gain: ${((1 - depth) * 100).toFixed(0)}%`]
    };
  }

  function buildScrollbarCss(_, o = {}) {
    const thumb = util.parseColor(o.thumbColor || '#94a3b8');
    const track = util.parseColor(o.trackColor || '#f1f5f9');
    const widthPx = Number.isFinite(o.widthPx) ? Math.round(o.widthPx) : 10;
    const radiusPx = Number.isFinite(o.radiusPx) ? Math.round(o.radiusPx) : 999;
    const target = (o.mode || 'Custom element (.scroll)').includes('Root') ? ':root' : '.scroll';
    if (widthPx < 2 || widthPx > 32) throw Error('Scrollbar width must be between 2 and 32 px.');
    if (radiusPx < 0 || radiusPx > 999) throw Error('Border radius must be between 0 and 999 px.');
    const tRgb = `rgb(${thumb.r}, ${thumb.g}, ${thumb.b})`;
    const bRgb = `rgb(${track.r}, ${track.g}, ${track.b})`;
    const hRgb = `rgb(${Math.max(0, thumb.r - 30)}, ${Math.max(0, thumb.g - 30)}, ${Math.max(0, thumb.b - 30)})`;
    return [
      `/* Standard CSS Scrollbars + WebKit/Blink fallback */`,
      `${target} {`,
      `  scrollbar-width: ${widthPx <= 8 ? 'thin' : 'auto'};`,
      `  scrollbar-color: ${tRgb} ${bRgb};`,
      `}`,
      ``,
      `${target === ':root' ? '' : target}::-webkit-scrollbar {`,
      `  width: ${widthPx}px;`,
      `  height: ${widthPx}px;`,
      `}`,
      `${target === ':root' ? '' : target}::-webkit-scrollbar-track {`,
      `  background: ${bRgb};`,
      `  border-radius: ${radiusPx}px;`,
      `}`,
      `${target === ':root' ? '' : target}::-webkit-scrollbar-thumb {`,
      `  background: ${tRgb};`,
      `  border-radius: ${radiusPx}px;`,
      `  border: 2px solid ${bRgb};`,
      `}`,
      `${target === ':root' ? '' : target}::-webkit-scrollbar-thumb:hover {`,
      `  background: ${hRgb};`,
      `}`
    ].join('\n');
  }

  function buildSkeletonCss(_, o = {}) {
    const mode = o.mode || 'Card placeholder';
    const base = util.parseColor(o.baseColor || '#e2e8f0');
    const sheen = util.parseColor(o.sheenColor || '#f8fafc');
    const sec = Number.isFinite(o.durationMs) ? Math.round(o.durationMs) : 1400;
    if (sec < 300 || sec > 5000) throw Error('Duration must be between 300 and 5000 ms.');
    const bStr = `rgb(${base.r}, ${base.g}, ${base.b})`;
    const sStr = `rgb(${sheen.r}, ${sheen.g}, ${sheen.b})`;
    const variant = mode === 'Avatar circle'
      ? `.skeleton-avatar {\n  width: 48px;\n  height: 48px;\n  border-radius: 9999px;\n}`
      : mode === 'Text lines'
      ? `.skeleton-line {\n  height: 14px;\n  border-radius: 6px;\n  margin-bottom: 10px;\n}\n.skeleton-line--short {\n  width: 62%;\n}`
      : `.skeleton-card {\n  width: 100%;\n  height: 160px;\n  border-radius: 12px;\n}`;
    return [
      `@keyframes toolveris-shimmer {`,
      `  0% { background-position: 200% 0; }`,
      `  100% { background-position: -200% 0; }`,
      `}`,
      ``,
      `.skeleton {`,
      `  background: linear-gradient(90deg, ${bStr} 25%, ${sStr} 50%, ${bStr} 75%);`,
      `  background-size: 200% 100%;`,
      `  animation: toolveris-shimmer ${sec}ms ease-in-out infinite;`,
      `}`,
      ``,
      variant,
      ``,
      `@media (prefers-reduced-motion: reduce) {`,
      `  .skeleton { animation: none; }`,
      `}`
    ].join('\n');
  }

  function convertDesignTokens(s, o = {}) {
    const mode = o.mode || 'Design Tokens JSON → CSS vars';
    const text = s.trim();
    if (!text) throw Error('Paste Design Tokens JSON or CSS :root variables.');
    if (mode === 'CSS vars → Design Tokens JSON') {
      const root = Object.create(null);
      const lines = text.match(/--([a-zA-Z0-9_-]+)\s*:\s*([^;]+);/g) || [];
      if (!lines.length) throw Error('No CSS custom properties (--name: value;) found.');
      for (const decl of lines) {
        const [, rawName, rawVal] = decl.match(/^--([a-zA-Z0-9_-]+)\s*:\s*([^;]+);$/);
        const parts = rawName.split(/[-.]/).filter(Boolean);
        if (!parts.length || parts.length > 16) throw Error('Invalid token path.');
        let cur = root;
        for (let i = 0; i < parts.length - 1; i++) {
          if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = Object.create(null);
          cur = cur[parts[i]];
        }
        const val = rawVal.trim();
        const type = /^#|^rgb|^hsl/i.test(val) ? 'color' : /^-?\d+(\.\d+)?(px|rem|em|ms|s)$/.test(val) ? 'dimension' : 'string';
        cur[parts[parts.length - 1]] = {$value: val, $type: type};
      }
      return JSON.stringify(root, null, 2);
    }
    let data;
    try { data = JSON.parse(text); } catch { throw Error('Invalid Design Tokens JSON.'); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Root must be a JSON object.');
    const prefix = (o.prefix || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
    const vars = [];
    const walk = (node, path) => {
      if (path.length > 16) throw Error('Token nesting exceeds 16 levels.');
      if (node && typeof node === 'object' && !Array.isArray(node)) {
        if (Object.hasOwn(node, '$value') || Object.hasOwn(node, 'value')) {
          const val = Object.hasOwn(node, '$value') ? node.$value : node.value;
          const key = (prefix ? [prefix, ...path] : path).join('-').toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
          vars.push(`  --${key}: ${typeof val === 'object' ? JSON.stringify(val) : String(val)};`);
          return;
        }
        for (const [k, v] of Object.entries(node)) {
          if (k.startsWith('$')) continue;
          walk(v, [...path, k]);
        }
      } else {
        const key = (prefix ? [prefix, ...path] : path).join('-').toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
        vars.push(`  --${key}: ${String(node)};`);
      }
    };
    walk(data, []);
    if (!vars.length) throw Error('No tokens extracted.');
    return `:root {\n${vars.join('\n')}\n}`;
  }

  function expandBraces(pattern) {
    const m = pattern.match(/\{([^{}]+)\}/);
    if (!m) return [pattern];
    const parts = m[1].split(',');
    const res = [];
    for (const part of parts) {
      for (const tail of expandBraces(pattern.slice(0, m.index) + part + pattern.slice(m.index + m[0].length))) {
        res.push(tail);
        if (res.length > 64) throw Error('Brace expansion exceeds 64 patterns.');
      }
    }
    return res;
  }

  // Advance a bounded set of positions instead of backtracking over wildcards.
  function compileGlob(glob) {
    const tokens = glob.match(/\*\*\/|\*\*|\*|\?|\[[^\]]+\]|./gu) || [];
    const steps = tokens.map(token => {
      if (token.length > 2 && token.startsWith('[')) {
        const cls = token.slice(1,-1).replace(/^!/, '^').replace(/\\/g,'\\\\');
        const pattern = new RegExp('^['+cls+']$', 'u');
        return c => c !== '/' && pattern.test(c);
      }
      return token;
    });
    return path => {
      const chars = [...path];
      let hits = new Uint8Array(chars.length+1);
      hits[0] = 1;
      for (const step of steps) {
        const next = new Uint8Array(hits.length);
        if (step === '**/' || step === '**' || step === '*') {
          let active = false;
          for (let j=0;j<hits.length;j++) {
            if (step==='*' && chars[j-1]==='/') active=false;
            active ||= Boolean(hits[j]);
            next[j] = hits[j] || (active && (step!=='**/' || chars[j-1]==='/'));
          }
        } else {
          for (let j=0;j<chars.length;j++) if (hits[j]) {
            const c = chars[j];
            next[j+1] = typeof step==='function' ? step(c) : step==='?' ? c!=='/' : c===step;
          }
        }
        hits=next;
      }
      return Boolean(hits[chars.length]);
    };
  }

  function testGlobPatterns(s, o = {}) {
    const patterns = s.split(/\r\n?|\n/).map(l => l.trim()).filter(Boolean);
    const paths = (o.other || '').split(/\r\n?|\n/).map(l => l.trim()).filter(Boolean);
    if (!patterns.length) throw Error('Enter one or more glob patterns (e.g. src/**/*.js).');
    if (!paths.length) throw Error('Enter file paths to test (one per line).');
    const matchers = [];
    let cost = 0;
    for (const pat of patterns) {
      if (pat.length>256) throw Error('Limit each pattern to 256 characters.');
      for (const exp of expandBraces(pat)) {
        cost += exp.length+1;
        if (cost * o.other.length > 8000000 || matchers.length >= 128) throw Error('Reduce pattern or path count.');
        matchers.push(compileGlob(exp));
      }
    }
    const matched = [], unmatched = [];
    for (const p of paths) {
      const norm = p.replace(/^\.\//, '');
      if (matchers.some(matches => matches(norm))) matched.push(norm);
      else unmatched.push(norm);
    }
    return [
      `Patterns (${patterns.length}): ${patterns.join(', ')}`,
      `Matched: ${matched.length} / ${paths.length}`,
      '',
      'Matched paths:',
      ...(matched.length ? matched.map(p => '  [MATCH] ' + p) : ['  (none)']),
      '',
      'Unmatched paths:',
      ...(unmatched.length ? unmatched.map(p => '  [MISS]  ' + p) : ['  (none)'])
    ].join('\n');
  }

  function ddlToTs(s, o = {}) {
    const mode = o.mode || 'TypeScript interfaces';
    const text = s.trim();
    if (!text) throw Error('Paste SQL CREATE TABLE DDL statements.');
    const tableRe = /CREATE\s+(?:TEMP(?:ORARY)?\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([`"\[]?[\w.]+[`"\]]?)\s*\(([\s\S]*?)\)\s*;/gi;
    const matches = [...text.matchAll(tableRe)];
    if (!matches.length) throw Error('No complete CREATE TABLE (...) statements found (end tables with a semicolon).');
    const splitTopLevel = body => {
      const parts = [];
      let cur = '', depth = 0, quote = '';
      for (let i = 0; i < body.length; i++) {
        const ch = body[i];
        if (quote) { cur += ch; if (ch === quote && body[i - 1] !== '\\') quote = ''; continue; }
        if (ch === "'" || ch === '"' || ch === '`') { quote = ch; cur += ch; continue; }
        if (ch === '(') depth++;
        else if (ch === ')' && depth > 0) depth--;
        if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; }
        else cur += ch;
      }
      if (cur.trim()) parts.push(cur.trim());
      return parts;
    };
    const sqlTypeToTs = rawType => {
      const t = rawType.toUpperCase();
      if (/BOOL/.test(t)) return {ts: 'boolean', js: 'boolean'};
      if (/INT|SERIAL|NUMERIC|DECIMAL|FLOAT|DOUBLE|REAL/.test(t)) return {ts: 'number', js: /INT|SERIAL/.test(t) ? 'integer' : 'number'};
      if (/JSONB?/.test(t)) return {ts: 'Record<string, unknown>', js: 'object'};
      if (/BYTEA|BLOB|BINARY/.test(t)) return {ts: 'Uint8Array', js: 'string'};
      return {ts: 'string', js: 'string'};
    };
    const pascal = name => name.split('.').pop().replace(/[`"[\]]/g, '').replace(/(^|_)([a-zA-Z0-9])/g, (_, __, c) => c.toUpperCase());
    const outputs = [];
    for (const m of matches) {
      const ifaceName = pascal(m[1]);
      const cols = [];
      for (const raw of splitTopLevel(m[2])) {
        const clean = raw.replace(/--.*$/gm, '').trim();
        if (!clean || /^(PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE|CHECK|CONSTRAINT|INDEX|KEY)\b/i.test(clean)) continue;
        const cm = clean.match(/^[`"\[]?([a-zA-Z_][\w$]*)[`"\]]?\s+([a-zA-Z0-9_]+(?:\s*\([^)]*\))?)(.*)$/is);
        if (!cm) continue;
        const name = cm[1];
        const sqlType = cm[2].trim();
        const rest = cm[3] || '';
        const required = /\bNOT\s+NULL\b/i.test(rest) || /\bPRIMARY\s+KEY\b/i.test(rest);
        cols.push({name, sqlType, required, ...sqlTypeToTs(sqlType)});
      }
      if (mode === 'JSON Schema (Draft 2020-12)') {
        const props = {}, req = [];
        for (const c of cols) {
          props[c.name] = {type: c.required ? c.js : [c.js, 'null']};
          if (c.required) req.push(c.name);
        }
        outputs.push(JSON.stringify({$schema: 'https://json-schema.org/draft/2020-12/schema', title: ifaceName, type: 'object', properties: props, required: req}, null, 2));
      } else {
        const lines = [`export interface ${ifaceName} {`];
        for (const c of cols) lines.push(`  ${c.name}${c.required ? '' : '?'}: ${c.required ? c.ts : c.ts + ' | null'};`);
        lines.push('}');
        outputs.push(lines.join('\n'));
      }
    }
    return outputs.join('\n\n');
  }

  function generateMarkdownToc(s, o = {}) {
    const maxDepth = Number.isFinite(o.maxDepth) ? Math.round(o.maxDepth) : 4;
    if (maxDepth < 1 || maxDepth > 6) throw Error('Max heading level must be between 1 and 6.');
    const lines = s.split(/\r\n?|\n/);
    const seen = new Map();
    const items = [];
    let fence = '';
    for (const line of lines) {
      const f = line.match(/^\s*(```+|~~~+)/);
      if (f) {
        if (!fence) fence = f[1][0];
        else if (f[1][0] === fence) fence = '';
        continue;
      }
      if (fence) continue;
      const hm = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (!hm) continue;
      const level = hm[1].length;
      if (level > maxDepth) continue;
      const title = hm[2].replace(/`([^`]*)`/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
      const baseSlug = title.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-');
      const count = seen.get(baseSlug) || 0;
      seen.set(baseSlug, count + 1);
      const slug = count ? `${baseSlug}-${count}` : baseSlug;
      items.push({level, title, slug});
    }
    if (!items.length) throw Error('No Markdown headings found within max depth.');
    const minLevel = Math.min(...items.map(i => i.level));
    const ordered = o.mode === 'Numbered list';
    return items.map(i => `${'  '.repeat(i.level - minLevel)}${ordered ? '1.' : '-'} [${i.title}](#${i.slug})`).join('\n');
  }

  function hexDumpCodec(s, o = {}) {
    const mode = o.mode || 'Text → Hex dump';
    const width = Number.isFinite(o.width) ? Math.round(o.width) : 16;
    if (width !== 8 && width !== 16) throw Error('Bytes per line must be 8 or 16.');
    if (mode === 'Hex dump → UTF-8 text') {
      const bytes = [];
      for (const rawLine of s.split(/\r\n?|\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        const hex = line.replace(/^[0-9a-fA-F]{1,8}:\s*/, '').replace(/\s+\|.*\|$/, '').trim();
        if (!/^[a-f\d]{2}(?:\s+[a-f\d]{2})*$/i.test(hex)) throw Error('Unrecognized hex dump line.');
        for (const pair of hex.split(/\s+/)) bytes.push(parseInt(pair,16));
      }
      if (!bytes.length) throw Error('No hex bytes found in dump.');
      try { return utf8Decode.decode(new Uint8Array(bytes)); }
      catch { throw Error('Decoded bytes are not valid UTF-8.'); }
    }
    const bytes = utf8.encode(s);
    const lines = [];
    for (let off = 0; off < bytes.length; off += width) {
      const slice = bytes.subarray(off, off + width);
      const hex = Array.from(slice, b => b.toString(16).padStart(2, '0')).join(' ');
      const ascii = Array.from(slice, b => (b >= 32 && b <= 126) ? String.fromCharCode(b) : '.').join('');
      lines.push(`${off.toString(16).padStart(8, '0')}: ${hex.padEnd(width * 3 - 1, ' ')}  |${ascii}|`);
    }
    return lines.join('\n') || '00000000:  (empty)';
  }

  function encodePolylineValue(v) {
    let val = v < 0 ? ~(v << 1) : (v << 1);
    let out = '';
    while (val >= 0x20) {
      out += String.fromCharCode((0x20 | (val & 0x1f)) + 63);
      val >>>= 5;
    }
    return out + String.fromCharCode(val + 63);
  }

  function polylineCodec(s, o = {}) {
    const mode = o.mode || 'Decode Polyline → Coords';
    const scale = o.precision === '6 decimals (OSRM / 1e6)' ? 1e6 : 1e5;
    const text = s.trim();
    if (!text) throw Error('Enter coordinates or an encoded polyline string.');
    if (mode === 'Encode Coords → Polyline') {
      const coords = [];
      for (const line of text.split(/\r\n?|\n/)) {
        const clean = line.trim();
        if (!clean) continue;
        const m = clean.match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
        if (!m) throw Error('Invalid coordinate pair (use lat, lon): ' + clean);
        const lat = Number(m[1]), lon = Number(m[2]);
        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) throw Error('Coordinate out of bounds: ' + clean);
        coords.push([lat, lon]);
      }
      if (!coords.length) throw Error('Enter at least one lat, lon coordinate pair.');
      let prevLat = 0, prevLon = 0, out = '';
      for (const [lat, lon] of coords) {
        const iLat = Math.round(lat * scale), iLon = Math.round(lon * scale);
        out += encodePolylineValue(iLat - prevLat) + encodePolylineValue(iLon - prevLon);
        prevLat = iLat; prevLon = iLon;
      }
      return out;
    }
    let idx = 0, lat = 0, lon = 0;
    const coords = [];
    while (idx < text.length) {
      let b, shift = 0, res = 0;
      do {
        if (shift > 25) throw Error('Polyline value too long.');
        if (idx >= text.length) throw Error('Truncated encoded polyline.');
        b = text.charCodeAt(idx++) - 63;
        if (b < 0 || b > 63) throw Error('Invalid polyline character.');
        res |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      lat += (res & 1) ? ~(res >> 1) : (res >> 1);
      shift = 0; res = 0;
      do {
        if (shift > 25) throw Error('Polyline value too long.');
        if (idx >= text.length) throw Error('Truncated encoded polyline.');
        b = text.charCodeAt(idx++) - 63;
        if (b < 0 || b > 63) throw Error('Invalid polyline character.');
        res |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      lon += (res & 1) ? ~(res >> 1) : (res >> 1);
      if (Math.abs(lat)>90*scale || Math.abs(lon)>180*scale) throw Error('Coordinate out of bounds.');
      coords.push([Number((lat / scale).toFixed(6)), Number((lon / scale).toFixed(6))]);
    }
    return [
      `Points decoded: ${coords.length} (scale 1:${scale})`,
      ...coords.map(([la, lo], i) => `${i + 1}. ${la}, ${lo}`),
      '',
      'GeoJSON LineString:',
      JSON.stringify({type: 'LineString', coordinates: coords.map(([la, lo]) => [lo, la])})
    ].join('\n');
  }

  return {
    handlers: {
      'image.channel': extractChannelImage,
      'image.halftone': halftoneImage,
      'audio.pan': panWavAudio,
      'audio.tremolo': tremoloWavAudio,
      'design.scrollbar': buildScrollbarCss,
      'design.skeleton': buildSkeletonCss,
      'design.tokens': convertDesignTokens,
      'dev.glob': testGlobPatterns,
      'dev.ddl2ts': ddlToTs,
      'dev.mdtoc': generateMarkdownToc,
      'codec.hexdump': hexDumpCodec,
      'codec.polyline': polylineCodec
    }
  };
})();

if (typeof module !== 'undefined') module.exports = batch14a;
