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

const library = typeof module !== 'undefined' ? require('./media.js') : media;
const extra = typeof module !== 'undefined' ? require('./tools.js') : extraTools;
const util = typeof module !== 'undefined' ? require('./utilities.js') : utilities;
const audio = typeof module !== 'undefined' ? require('./audio.js') : audioTools;
const b5 = typeof module !== 'undefined' ? require('./batch5.js') : batch5;
const b6a = typeof module !== 'undefined' ? require('./batch6a.js') : batch6a;
const b6b = typeof module !== 'undefined' ? require('./batch6b.js') : batch6b;
const b7a = typeof module !== 'undefined' ? require('./batch7a.js') : batch7a;
const b7b = typeof module !== 'undefined' ? require('./batch7b.js') : batch7b;
const b8a = typeof module !== 'undefined' ? require('./batch8a.js') : batch8a;
const b8b = typeof module !== 'undefined' ? require('./batch8b.js') : batch8b;
const b9a = typeof module !== 'undefined' ? require('./batch9a.js') : batch9a;
const b9b = typeof module !== 'undefined' ? require('./batch9b.js') : batch9b;
const b10a = typeof module !== 'undefined' ? require('./batch10a.js') : batch10a;
const b10b = typeof module !== 'undefined' ? require('./batch10b.js') : batch10b;
const b11a = typeof module !== 'undefined' ? require('./batch11a.js') : batch11a;
const b11b = typeof module !== 'undefined' ? require('./batch11b.js') : batch11b;
const b12a = typeof module !== 'undefined' ? require('./batch12a.js') : batch12a;
const b12b = typeof module !== 'undefined' ? require('./batch12b.js') : batch12b;
const b13a = typeof module !== 'undefined' ? require('./batch13a.js') : batch13a;
const b13b = typeof module !== 'undefined' ? require('./batch13b.js') : batch13b;
const b14a = typeof module !== 'undefined' ? require('./batch14a.js') : batch14a;
const b14b = typeof module !== 'undefined' ? require('./batch14b.js') : batch14b;
const b15a = typeof module !== 'undefined' ? require('./batch15a.js') : batch15a;
const b15b = typeof module !== 'undefined' ? require('./batch15b.js') : batch15b;
const b15c = typeof module !== 'undefined' ? require('./batch15c.js') : batch15c;
const b15d = typeof module !== 'undefined' ? require('./batch15d.js') : batch15d;
const b15e = typeof module !== 'undefined' ? require('./batch15e.js') : batch15e;
const {fitImage, inspectImageBytes} = library;
const photo = typeof module === 'undefined' ? photoTools : require('./photo.js');
const printLayouts = typeof module === 'undefined' ? printTools : require('./print.js');
const pdfPages = typeof module === 'undefined' ? pageTools : require('./pdf-pages.js');
const engines = {
  ...pdfPages.handlers,
  ...photo.handlers,
  ...printLayouts.handlers,
  ...library.handlers,
  ...extra.handlers,
  ...util.handlers,
  ...audio.handlers,
  ...b5.handlers,
  ...b6a.handlers,
  ...b6b.handlers,
  ...b7a.handlers,
  ...b7b.handlers,
  ...b8a.handlers,
  ...b8b.handlers,
  ...b9a.handlers,
  ...b9b.handlers,
  ...b10a.handlers,
  ...b10b.handlers,
  ...b11a.handlers,
  ...b11b.handlers,
  ...b12a.handlers,
  ...b12b.handlers,
  ...b13a.handlers,
  ...b13b.handlers,
  ...b14a.handlers,
  ...b14b.handlers,
  ...b15a.handlers,
  ...b15b.handlers,
  ...b15c.handlers,
  ...b15d.handlers,
  ...b15e.handlers,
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
  if (Object.hasOwn(pdfPages.handlers,id) || Object.hasOwn(photo.handlers,id) || Object.hasOwn(printLayouts.handlers,id) ||
      Object.hasOwn(library.handlers, id) || Object.hasOwn(extra.handlers, id) ||
      Object.hasOwn(audio.handlers, id) || id === 'audio.waveform' || id === 'audio.tone' ||
      id === 'image.watermark' || id === 'image.border' || id === 'security.sri' ||
      ['image.filter', 'image.pixelate', 'image.ico', 'audio.reverse', 'audio.speed',
       'image.compare', 'image.stitch', 'image.histogram', 'audio.join', 'audio.silence',
       'image.sprite', 'image.posterize', 'audio.gain', 'audio.normalize',
       'image.tilt', 'image.duotone', 'audio.dither', 'audio.dtmf',
       'image.noise', 'image.vignette', 'audio.bitcrush', 'audio.delay',
       'image.edges', 'image.split', 'audio.filter', 'audio.sweep',
       'image.channel', 'image.halftone', 'audio.pan', 'audio.tremolo',
       'codec.filebase64', 'files.strings', 'files.bulkrename', 'files.duplicates', 'archive.tar', 'files.encrypt', 'design.wifiqr',
       'image.alphacheck', 'image.colorswap', 'image.tonemap', 'image.sharpen', 'image.roundcorners', 'image.idphoto', 'image.cvdsim', 'image.gif', 'audio.eq', 'image.textcard',
       'design.svg', 'web.sitemap', 'web.jsonld', 'dev.xml', 'dev.graphql', 'dev.css', 'dev.har'].includes(id))
    return engines[id](s, options);
  if (utf8.encode(s).length > 262144) throw Error('Input exceeds 256 KiB.');
  const output = await engines[id](s, options);
  if (utf8.encode(output).length > 2097152) throw Error('Output exceeds 2 MiB.');
  return output;
}

if (typeof module !== 'undefined') module.exports = {processTool, engines, fitImage, inspectImageBytes, extra, util, audio, b6a, b6b, b7a, b7b, b8a, b8b, b9a, b9b, b10a, b10b, b11a, b11b, b12a, b12b, b13a, b13b, b14a, b14b, b15a, b15b, b15c, b15d, b15e};
