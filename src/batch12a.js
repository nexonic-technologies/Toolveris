'use strict';

const batch12a = (() => {
  const utf8 = new TextEncoder();
  const utf8Decode = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
  const sharedMedia = typeof module !== 'undefined' ? require('./media.js') : media;
  const sharedAudio = typeof module !== 'undefined' ? require('./audio.js') : audioTools;
  const util = typeof module !== 'undefined' ? require('./utilities.js') : utilities;

  async function addImageNoise(file, o = {}) {
    const mode = o.mode || 'Film grain (luma)';
    const intensity = Number.isInteger(o.intensity) ? o.intensity : 18;
    if (intensity < 1 || intensity > 80) throw Error('Noise intensity must be between 1 and 80.');
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const ctx = sharedMedia.surface(w, h, false);
      ctx.drawImage(bitmap, 0, 0);
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      let seed = 0x12345678;
      const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      const clamp = v => v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
      for (let i = 0; i < d.length; i += 4) {
        if ((i & 16383) === 0) o.check?.();
        if (mode === 'Salt & pepper') {
          const p = rnd();
          if (p < intensity / 400) d[i] = d[i + 1] = d[i + 2] = 0;
          else if (p > 1 - intensity / 400) d[i] = d[i + 1] = d[i + 2] = 255;
        } else if (mode === 'Color speckle') {
          const amp = intensity * 1.6;
          d[i] = clamp(d[i] + (rnd() - 0.5) * amp * 2);
          d[i + 1] = clamp(d[i + 1] + (rnd() - 0.5) * amp * 2);
          d[i + 2] = clamp(d[i + 2] + (rnd() - 0.5) * amp * 2);
        } else {
          const delta = (rnd() - 0.5) * intensity * 2.4;
          d[i] = clamp(d[i] + delta);
          d[i + 1] = clamp(d[i + 1] + delta);
          d[i + 2] = clamp(d[i + 2] + delta);
        }
      }
      ctx.putImageData(img, 0, 0);
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {blob, canvas: ctx.canvas, name: 'noisy.png', summary: `${w}×${h} · ${mode} (${intensity})`};
    } finally {
      bitmap.close();
    }
  }

  async function addVignette(file, o = {}) {
    const strength = Number.isFinite(o.strength) ? o.strength : 60;
    const radius = Number.isFinite(o.radius) ? o.radius : 55;
    if (strength < 5 || strength > 100 || radius < 10 || radius > 100)
      throw Error('Strength must be 5–100% and inner radius must be 10–100%.');
    const c = util.parseColor(o.tintColor || '#172640');
    const {bitmap} = await sharedMedia.decode(file);
    try {
      const {width: w, height: h} = bitmap;
      const ctx = sharedMedia.surface(w, h, false);
      ctx.drawImage(bitmap, 0, 0);
      const cx = w / 2, cy = h / 2;
      const maxR = Math.hypot(cx, cy);
      const grad = ctx.createRadialGradient(cx, cy, maxR * (radius / 100) * 0.6, cx, cy, maxR);
      grad.addColorStop(0, `rgba(${c.r},${c.g},${c.b},0)`);
      grad.addColorStop(1, `rgba(${c.r},${c.g},${c.b},${(strength / 100).toFixed(2)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      const blob = await sharedMedia.encode(ctx.canvas, 'image/png');
      return {blob, canvas: ctx.canvas, name: 'vignette.png', summary: `${w}×${h} · strength ${strength}%`};
    } finally {
      bitmap.close();
    }
  }

  async function bitcrushWav(file, o = {}) {
    if (!file || typeof file.arrayBuffer !== 'function') throw Error('Choose a WAV file.');
    const bits = Number.isInteger(o.bits) ? o.bits : 6;
    const hold = Number.isInteger(o.holdFrames) ? o.holdFrames : 4;
    if (bits < 2 || bits > 16 || hold < 1 || hold > 64)
      throw Error('Bit depth must be 2–16 and sample hold must be 1–64 frames.');
    const parsed = sharedAudio.parseWavBytes(new Uint8Array(await file.arrayBuffer()));
    const {frames, channels: ch, sampleRate, samples} = parsed;
    const out = new Float32Array(samples.length);
    const levels = Math.pow(2, bits - 1);
    const held = new Float32Array(ch);
    for (let f = 0; f < frames; f++) {
      const update = (f % hold) === 0;
      for (let c = 0; c < ch; c++) {
        if (update) {
          const s = samples[f * ch + c];
          held[c] = Math.round(s * levels) / levels;
        }
        out[f * ch + c] = held[c];
      }
    }
    const blob = sharedAudio.encodeWav16(out, ch, sampleRate);
    return {
      blob,
      audio: true,
      name: 'bitcrushed.wav',
      details: [`Quantized to ${bits}-bit · Sample-hold ${hold}x`, `16-bit PCM WAV · ${ch} ch · ${sampleRate} Hz`],
      summary: `${bits}-bit / ${hold}x hold · ${parsed.duration.toFixed(2)} s`
    };
  }

  async function delayWav(file, o = {}) {
    if (!file || typeof file.arrayBuffer !== 'function') throw Error('Choose a WAV file.');
    const delayMs = Number.isFinite(o.delayMs) ? o.delayMs : 180;
    const feedbackPct = Number.isFinite(o.feedback) ? o.feedback : 35;
    const mixPct = Number.isFinite(o.mix) ? o.mix : 40;
    if (delayMs < 20 || delayMs > 1000 || feedbackPct < 0 || feedbackPct > 80 || mixPct < 5 || mixPct > 95)
      throw Error('Delay 20–1000 ms, feedback 0–80%, mix 5–95%.');
    const parsed = sharedAudio.parseWavBytes(new Uint8Array(await file.arrayBuffer()));
    const {frames, channels: ch, sampleRate, samples} = parsed;
    const dFrames = Math.max(1, Math.round((delayMs / 1000) * sampleRate));
    const fb = feedbackPct / 100, wet = mixPct / 100, dry = 1 - wet * 0.5;
    const out = new Float32Array(samples.length);
    const ring = new Float32Array(dFrames * ch);
    for (let f = 0; f < frames; f++) {
      const rPos = (f % dFrames) * ch;
      for (let c = 0; c < ch; c++) {
        const inp = samples[f * ch + c];
        const delayed = ring[rPos + c];
        ring[rPos + c] = Math.max(-1, Math.min(1, inp + delayed * fb));
        out[f * ch + c] = Math.max(-1, Math.min(1, inp * dry + delayed * wet));
      }
    }
    const blob = sharedAudio.encodeWav16(out, ch, sampleRate);
    return {
      blob,
      audio: true,
      name: 'delayed.wav',
      details: [`Echo: ${delayMs} ms · Feedback: ${feedbackPct}% · Mix: ${mixPct}%`, `16-bit PCM WAV · ${ch} ch · ${sampleRate} Hz`],
      summary: `${delayMs} ms delay (${feedbackPct}% fb) · ${parsed.duration.toFixed(2)} s`
    };
  }

  function cssBorderRadius(_input, o = {}) {
    const mode = o.mode || 'Organic Blob';
    const presets = {
      'Organic Blob': '42% 58% 70% 30% / 45% 45% 55% 55%',
      'Squircle': '28% 28% 28% 28% / 28% 28% 28% 28%',
      'Leaf': '4px 64px 4px 64px',
      'Pill': '9999px',
      'Custom radii': `${o.tl ?? 24}px ${o.tr ?? 12}px ${o.br ?? 24}px ${o.bl ?? 12}px`
    };
    const val = presets[mode];
    if (!val) throw Error('Select a border-radius preset.');
    return `/* CSS Border Radius (${mode}) */\nborder-radius: ${val};\noverflow: hidden;`;
  }

  function cssSpacingScale(_input, o = {}) {
    const base = Number.isFinite(o.basePx) && o.basePx >= 2 && o.basePx <= 32 ? o.basePx : 4;
    const mode = o.mode || '4px UI Grid (12 stops)';
    const stops = mode === 'Geometric 1.5x'
      ? [0, 1, 2, 3, 4, 5, 6, 7].map(i => [i, i === 0 ? 0 : Math.round(base * Math.pow(1.5, i))])
      : [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20].map(m => [m, m * base]);
    const css = [':root {'];
    const table = [];
    for (const [k, px] of stops) {
      const rem = (px / 16).toFixed(3).replace(/\.?0+$/, '');
      css.push(`  --space-${k}: ${px === 0 ? '0' : rem + 'rem'}; /* ${px}px */`);
      table.push(`--space-${String(k).padEnd(2)} = ${String(px).padStart(3)}px (${px === 0 ? '0' : rem + 'rem'})`);
    }
    css.push('}');
    return table.join('\n') + '\n\n' + css.join('\n');
  }

  function cssGradientText(input, o = {}) {
    const angle = Number.isFinite(o.angle) ? o.angle : 135;
    const c1 = util.parseColor(o.color1 || '#315bdd');
    const c2 = util.parseColor(o.color2 || '#087360');
    const hex2 = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    const h1 = '#' + hex2(c1.r) + hex2(c1.g) + hex2(c1.b);
    const h2 = '#' + hex2(c2.r) + hex2(c2.g) + hex2(c2.b);
    const sample = String(input ?? '').trim() || 'Heading';
    return [
      `/* CSS Gradient Text (${sample.slice(0, 40)}) */`,
      `color: ${h1}; /* Fallback solid color */`,
      `background-image: linear-gradient(${angle}deg, ${h1}, ${h2});`,
      '-webkit-background-clip: text;',
      'background-clip: text;',
      '-webkit-text-fill-color: transparent;'
    ].join('\n');
  }

  const CROCK = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  function inspectUuidUlid(input) {
    const raw = String(input ?? '').trim().replace(/^urn:uuid:/i, '');
    if (!raw) throw Error('Enter a UUID (36-char hyphenated) or ULID (26-char Crockford Base32).');
    if (/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(raw)) {
      const s = raw.toUpperCase();
      let ts = 0n;
      for (let i = 0; i < 10; i++) ts = ts * 32n + BigInt(CROCK.indexOf(s[i]));
      return [
        'Format: ULID (26 chars, Crockford Base32)',
        'Canonical: ' + s,
        'Timestamp (UTC): ' + new Date(Number(ts)).toISOString(),
        'Unix ms: ' + ts.toString()
      ].join('\n');
    }
    const clean = raw.replace(/[{}]/g, '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean))
      throw Error('Invalid UUID or ULID format.');
    const hex = clean.replace(/-/g, '').toLowerCase();
    const ver = parseInt(hex[12], 16);
    const varNib = parseInt(hex[16], 16);
    const variant = (varNib & 8) === 0 ? 'NCS backward compatible'
      : (varNib & 0xc) === 8 ? 'RFC 4122 / RFC 9562'
      : (varNib & 0xe) === 0xc ? 'Microsoft COM' : 'Reserved future';
    const lines = [
      'Format: UUID (' + clean.toLowerCase() + ')',
      `Version: ${clean === '00000000-0000-0000-0000-000000000000' ? 'Nil (all zeros)' : clean.toLowerCase() === 'ffffffff-ffff-ffff-ffff-ffffffffffff' ? 'Max (all ones)' : 'v' + ver}`,
      'Variant: ' + variant,
      'URN: urn:uuid:' + clean.toLowerCase()
    ];
    if (ver === 7) {
      const tsMs = parseInt(hex.slice(0, 12), 16);
      lines.push('Embedded v7 Timestamp (UTC): ' + new Date(tsMs).toISOString());
    }
    return lines.join('\n');
  }

  function systemdUnitTool(input, o = {}) {
    if (o.mode === 'Generate hardened .service') {
      const desc = String(o.desc || 'Toolveris Worker').trim();
      const exec = String(o.execStart || '/usr/local/bin/toolveris-worker').trim();
      const user = String(o.user || 'toolveris').trim();
      return [
        '[Unit]',
        `Description=${desc}`,
        'After=network-online.target',
        'Wants=network-online.target',
        '',
        '[Service]',
        'Type=simple',
        `User=${user}`,
        `ExecStart=${exec}`,
        'Restart=on-failure',
        'RestartSec=5s',
        'NoNewPrivileges=true',
        'ProtectSystem=strict',
        'PrivateTmp=true',
        '',
        '[Install]',
        'WantedBy=multi-user.target'
      ].join('\n');
    }
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste a systemd .service unit file.');
    const lines = raw.split(/\r\n?|\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#') && !l.startsWith(';'));
    const hasSection = sec => lines.some(l => l.toLowerCase() === `[${sec}]`);
    const getVal = key => (lines.find(l => l.toLowerCase().startsWith(key.toLowerCase() + '=')) || '').split('=').slice(1).join('=').trim();
    const warnings = [];
    if (!hasSection('unit') || !hasSection('service')) warnings.push('WARN: Unit should contain [Unit] and [Service] sections.');
    if (!getVal('ExecStart')) warnings.push('ERROR: Missing ExecStart= inside [Service].');
    if (!getVal('User')) warnings.push('WARN: Consider specifying non-root User=.');
    if (getVal('NoNewPrivileges') !== 'true') warnings.push('INFO: Consider adding NoNewPrivileges=true.');
    return [
      `Description: ${getVal('Description') || '(missing)'}`,
      `Type: ${getVal('Type') || 'simple'} · User: ${getVal('User') || 'root (default)'} · Restart: ${getVal('Restart') || 'no'}`,
      `ExecStart: ${getVal('ExecStart') || '(missing)'}`,
      '',
      ...(warnings.length ? warnings : ['Systemd unit checks passed with hardening flags present.'])
    ].join('\n');
  }

  function otpauthUriTool(input, o = {}) {
    if (o.mode === 'Build otpauth:// URI') {
      const issuer = encodeURIComponent(String(o.issuer || 'Toolveris').trim());
      const account = encodeURIComponent(String(o.account || 'user@example.com').trim());
      const secret = String(input ?? '').replace(/[\s=]+/g, '').toUpperCase() || 'GEZDGNBVGY3TQOJQ';
      if (!/^[A-Z2-7]{8,}$/.test(secret)) throw Error('Secret must be >= 8 Base32 characters.');
      return `otpauth://totp/${issuer}:${account}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
    }
    const raw = String(input ?? '').trim();
    let u;
    try { u = new URL(raw); } catch { throw Error('Enter a valid otpauth://totp/... URI.'); }
    if (u.protocol !== 'otpauth:') throw Error('URI must start with otpauth://.');
    const sec = u.searchParams.get('secret') || '';
    return [
      `Type: ${u.hostname.toUpperCase()} · Label: ${decodeURIComponent(u.pathname.replace(/^\/+/, ''))}`,
      `Issuer: ${u.searchParams.get('issuer') || '(none)'}`,
      `Algorithm: ${u.searchParams.get('algorithm') || 'SHA1'} · Digits: ${u.searchParams.get('digits') || '6'} · Period: ${u.searchParams.get('period') || '30'}s`,
      `Base32 secret length: ${sec.length} chars (${sec ? Math.floor((sec.length * 5) / 8) + ' bytes' : 'missing'})`
    ].join('\n');
  }

  function netstringCodec(input, o = {}) {
    const raw = String(input ?? '');
    if (o.mode === 'Decode Netstring') {
      const trimmed = raw.trim();
      const items = [];
      let pos = 0;
      const bytes = utf8.encode(trimmed);
      while (pos < bytes.length) {
        const colon = bytes.indexOf(58, pos);
        if (colon <= pos) throw Error('Missing netstring length prefix before ":".');
        const lenStr = utf8Decode.decode(bytes.subarray(pos, colon));
        if (!/^\d+$/.test(lenStr)) throw Error('Invalid netstring length: ' + lenStr);
        const len = Number(lenStr);
        const end = colon + 1 + len;
        if (end >= bytes.length || bytes[end] !== 44) throw Error('Missing trailing "," after netstring payload.');
        items.push(utf8Decode.decode(bytes.subarray(colon + 1, end)));
        pos = end + 1;
        while (pos < bytes.length && (bytes[pos] === 10 || bytes[pos] === 13 || bytes[pos] === 32)) pos++;
      }
      return items.join('\n');
    }
    const bytes = utf8.encode(raw);
    return `${bytes.length}:${raw},`;
  }

  const B91 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!#$%&()*+,./:;<=>?@[]^_`{|}~"';
  function base91Codec(input, o = {}) {
    const raw = String(input ?? '');
    if (o.mode === 'Decode') {
      const dec = new Map(Array.from(B91, (c, i) => [c, i]));
      let b = 0, n = 0, v = -1;
      const out = [];
      for (const ch of raw.replace(/\s+/g, '')) {
        const d = dec.get(ch);
        if (d === undefined) throw Error('Invalid basE91 character: ' + JSON.stringify(ch));
        if (v < 0) v = d;
        else {
          v += d * 91;
          b |= v << n;
          n += (v & 8191) > 88 ? 13 : 14;
          do { out.push(b & 255); b >>= 8; n -= 8; } while (n > 7);
          v = -1;
        }
      }
      if (v >= 0) out.push((b | (v << n)) & 255);
      return utf8Decode.decode(new Uint8Array(out));
    }
    const bytes = utf8.encode(raw);
    let b = 0, n = 0, out = '';
    for (const byte of bytes) {
      b |= byte << n;
      n += 8;
      if (n > 13) {
        let v = b & 8191;
        if (v > 88) { b >>= 13; n -= 13; }
        else { v = b & 16383; b >>= 14; n -= 14; }
        out += B91[v % 91] + B91[Math.floor(v / 91)];
      }
    }
    if (n) {
      out += B91[b % 91];
      if (n > 7 || b > 90) out += B91[Math.floor(b / 91)];
    }
    return out;
  }

  const handlers = {
    'image.noise': addImageNoise,
    'image.vignette': addVignette,
    'audio.bitcrush': bitcrushWav,
    'audio.delay': delayWav,
    'design.radius': cssBorderRadius,
    'design.spacing': cssSpacingScale,
    'design.gradtext': cssGradientText,
    'dev.uuid_inspect': inspectUuidUlid,
    'dev.systemd': systemdUnitTool,
    'security.otpuri': otpauthUriTool,
    'codec.netstring': netstringCodec,
    'codec.base91': base91Codec
  };
  return {handlers, base91Codec};
})();
if (typeof module !== 'undefined') module.exports = batch12a;
