'use strict';

const utf8 = new TextEncoder();

function formatJSON(input, mode) {
  JSON.parse(input); // Validate without serializing parsed numbers or collapsing duplicate keys.
  const tokens = input.match(/"(?:\\.|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:"]+/g);
  if (mode === 'Compact') return tokens.join('');
  let depth = 0, result = '';
  const line = () => '\n' + ' '.repeat(depth * (mode === '4 spaces' ? 4 : 2));
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === '[' || t === '{') {
      if (++depth > 128) throw Error('Maximum indentation depth is 128.');
      result += t;
      if (!['}', ']'].includes(tokens[i + 1])) result += line();
    } else if (t === ']' || t === '}') {
      depth--;
      if (!['{', '['].includes(tokens[i - 1])) result += line();
      result += t;
    } else if (t === ',') result += ',' + line();
    else result += t === ':' ? ': ' : t;
    if (result.length > 2097152) throw Error('Indented output exceeds 2 MiB.');
  }
  return result;
}

function luminance(hex) {
  if (!/^#[\da-f]{6}$/i.test(hex)) throw Error('Enter a six-digit hex color.');
  const [r,g,b] = hex.slice(1).match(/../g).map(pair => {
    const x = parseInt(pair, 16) / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

function fitImage(w, h, maxWidth, maxHeight) {
  if (![w,h,maxWidth,maxHeight].every(n => Number.isInteger(n) && n >= 1 && n <= 8192))
    throw Error('Use whole dimensions between 1 and 8192 pixels.');
  if (w*h > 12000000) throw Error('Choose an image up to 12 megapixels.');
  const scale = Math.min(1,maxWidth/w,maxHeight/h);
  return [w,h].map(n => Math.max(1,Math.round(n*scale)));
}

async function resizePNG(file, {width,height}) {
  if (!file || !file.size || file.size > 12*1024*1024) throw Error('Choose a PNG up to 12 MiB.');
  const data = new DataView(await file.arrayBuffer());
  if (data.byteLength < 33 || data.getUint32(0) !== 0x89504e47 ||
      data.getUint32(4) !== 0x0d0a1a0a || data.getUint32(8) !== 13 || data.getUint32(12) !== 0x49484452)
    throw Error('Choose a valid PNG image.');
  fitImage(data.getUint32(16), data.getUint32(20), width, height);
  for (let pos = 8; pos < data.byteLength;) {
    if (pos+12 > data.byteLength) throw Error('Incomplete PNG.');
    const type = data.getUint32(pos+4);
    if (type === 0x6163544c) throw Error('Animated PNGs are unsupported.');
    pos += 12 + data.getUint32(pos);
    if (pos > data.byteLength) throw Error('Incomplete PNG.');
    if (type === 0x49454e44) break;
  }
  const bitmap = await createImageBitmap(file);
  try {
    const [w,h] = fitImage(bitmap.width,bitmap.height,width,height);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Insufficient memory for preview.');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap,0,0,w,h);
    const blob = await new Promise(done => canvas.toBlob(done,'image/png'));
    if (!blob) throw Error('PNG export failed. Try smaller dimensions.');
    return {canvas, blob, original: bitmap.width + ' × ' + bitmap.height};
  } finally {
    bitmap.close();
  }
}

const engines = {
  'image.resize': resizePNG,
  'data.format': (s, o) => formatJSON(s, o.mode),
  'text.replace': (s, {find, replacement = ''}) => {
    if (!find) throw Error('Enter text to find.');
    const parts = s.split(find);
    if ((parts.length - 1) * replacement.length > 2097152) throw Error('Replacement exceeds 2 MiB.');
    return parts.join(replacement);
  },
  'text.stats': s => {
    const count = (granularity) => {
      let total = 0;
      for (const item of new Intl.Segmenter(undefined, {granularity}).segment(s)) {
        if (item.isWordLike !== false) total++;
      }
      return total;
    };
    return ['Words: ' + count('word'), 'Characters: ' + count('grapheme'),
      'Lines: ' + (s ? s.split(/\r\n?|\n/).length : 0), 'UTF-8 bytes: ' + utf8.encode(s).length].join('\n');
  },
  'text.case': (s, o) => o.mode === 'Lowercase' ? s.toLocaleLowerCase() : s.toLocaleUpperCase(),
  'codec.base64': (s, o) => {
    if (o.mode === 'Decode') {
      const raw = atob(s);
      if (btoa(raw) !== s) throw Error('Use standard padded Base64.');
      return new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(Uint8Array.from(raw, c => c.charCodeAt(0)));
    }
    let raw = '';
    for (const b of utf8.encode(s)) raw += String.fromCharCode(b);
    return btoa(raw);
  },
  'codec.url': (s, o) => o.mode === 'Decode' ? decodeURIComponent(s) : encodeURIComponent(s),
  'security.digest': async (s, o) => {
    if (!['SHA-256','SHA-384','SHA-512'].includes(o.mode)) throw Error('Select a SHA algorithm.');
    const digest = await crypto.subtle.digest(o.mode, utf8.encode(s));
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
  },
  'design.contrast': (s, o) => {
    const a = luminance(s), b = luminance(o.background);
    const ratio = (Math.max(a,b) + 0.05) / (Math.min(a,b) + 0.05);
    const grade = (aa, aaa) => ratio >= aaa ? 'AAA' : ratio >= aa ? 'AA' : 'Below AA';
    return ratio.toFixed(2) + ':1\nNormal text: ' + grade(4.5,7) + '\nLarge text: ' + grade(3,4.5);
  }
};

async function processTool(id, s, options = {}) {
  if (!Object.hasOwn(engines, id)) throw Error('Unknown tool.');
  if (id === 'image.resize') return resizePNG(s,options);
  if (utf8.encode(s).length > 262144) throw Error('Input exceeds 256 KiB.');
  const output = await engines[id](s, options);
  if (utf8.encode(output).length > 2097152) throw Error('Output exceeds 2 MiB.');
  return output;
}

if (typeof module !== 'undefined') module.exports = {processTool, engines, fitImage};
