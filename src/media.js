'use strict';

const media = (() => {
  const MAX_BYTES = 12 * 1024 * 1024;
  const MAX_PIXELS = 12000000;
  const MAX_SIDE = 8192;
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c;
  }

  function crc32(bytes, initial = 0xffffffff) {
    let c = initial >>> 0;
    for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function fitImage(w, h, maxWidth, maxHeight) {
    if (![w, h, maxWidth, maxHeight].every(n => Number.isInteger(n) && n >= 1 && n <= MAX_SIDE))
      throw Error('Use whole dimensions between 1 and 8192 pixels.');
    if (w * h > MAX_PIXELS) throw Error('Choose an image up to 12 megapixels.');
    const scale = Math.min(1, maxWidth / w, maxHeight / h);
    return [w, h].map(n => Math.max(1, Math.round(n * scale)));
  }

  function parseExifOrientation(raw) {
    if (!raw || raw.length < 14) return null;
    let start = 0;
    if (raw[0] === 0x45 && raw[1] === 0x78 && raw[2] === 0x69 && raw[3] === 0x66 && raw[4] === 0 && raw[5] === 0) start = 6;
    if (start + 8 > raw.length) return null;
    const view = new DataView(raw.buffer, raw.byteOffset + start, raw.byteLength - start);
    const bom = view.getUint16(0, false);
    const le = bom === 0x4949 ? true : bom === 0x4d4d ? false : null;
    if (le === null || view.getUint16(2, le) !== 42) return null;
    const ifd = view.getUint32(4, le);
    if (ifd < 8 || ifd + 2 > view.byteLength) return null;
    const entries = Math.min(256, view.getUint16(ifd, le));
    for (let i = 0; i < entries; i++) {
      const pos = ifd + 2 + i * 12;
      if (pos + 12 > view.byteLength) break;
      if (view.getUint16(pos, le) === 0x0112 && view.getUint16(pos + 2, le) === 3 && view.getUint32(pos + 4, le) === 1) {
        const val = view.getUint16(pos + 8, le);
        return val >= 1 && val <= 8 ? val : null;
      }
    }
    return null;
  }

  const ascii = (bytes, start, len) => String.fromCharCode(...bytes.subarray(start, start + len));
  const startsWith = (bytes, pos, text) => {
    if (pos + text.length > bytes.length) return false;
    for (let i = 0; i < text.length; i++) if (bytes[pos + i] !== text.charCodeAt(i)) return false;
    return true;
  };

  function inspectPNG(bytes, data) {
    if (data.byteLength < 33 || data.getUint32(8) !== 13 || data.getUint32(12) !== 0x49484452)
      throw Error('Choose a valid PNG image.');
    const width = data.getUint32(16), height = data.getUint32(20);
    fitImage(width, height, MAX_SIDE, MAX_SIDE);
    let complete = false, hasIDAT = false, orientation = null;
    const metadata = [];
    for (let pos = 8; pos + 12 <= data.byteLength;) {
      const length = data.getUint32(pos);
      if (length > data.byteLength - pos - 12) throw Error('Incomplete PNG or invalid chunk length.');
      const type = ascii(bytes, pos + 4, 4);
      const storedCrc = data.getUint32(pos + 8 + length);
      if (crc32(bytes.subarray(pos + 4, pos + 8 + length)) !== storedCrc)
        throw Error('Corrupt PNG chunk checksum (' + type + ').');
      if (type === 'acTL') throw Error('Animated PNGs are unsupported.');
      if (type === 'IDAT') hasIDAT = true;
      if (type === 'eXIf') {
        orientation = parseExifOrientation(bytes.subarray(pos + 8, pos + 8 + length));
        metadata.push('eXIf');
      } else if (['tEXt', 'iTXt', 'zTXt', 'pHYs', 'iCCP', 'tIME'].includes(type)) {
        metadata.push(type);
      }
      pos += 12 + length;
      if (type === 'IEND') {
        complete = length === 0 && pos === data.byteLength;
        break;
      }
    }
    if (!complete || !hasIDAT) throw Error('Incomplete PNG or unexpected trailing data.');
    return {format: 'PNG', mime: 'image/png', width, height, orientation, metadata};
  }

  function inspectJPEG(bytes, data) {
    let pos = 2, width = 0, height = 0, orientation = null, eoi = false, sos = false;
    const metadata = [];
    while (pos < bytes.length) {
      while (pos < bytes.length && bytes[pos] === 0xff) pos++;
      if (pos >= bytes.length) break;
      const marker = bytes[pos++];
      if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd8) || marker === 0x01) continue;
      if (marker === 0xd9) { eoi = true; break; }
      if (pos + 2 > bytes.length) throw Error('Truncated JPEG marker.');
      const segLen = data.getUint16(pos);
      if (segLen < 2 || pos + segLen > bytes.length) throw Error('Invalid JPEG segment length.');
      const bodyStart = pos + 2, bodyEnd = pos + segLen;
      if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
        if (segLen < 7) throw Error('Invalid JPEG frame header.');
        height = data.getUint16(bodyStart + 1);
        width = data.getUint16(bodyStart + 3);
        fitImage(width, height, MAX_SIDE, MAX_SIDE);
      } else if (marker === 0xe1) {
        if (startsWith(bytes, bodyStart, 'Exif\0\0')) {
          orientation = parseExifOrientation(bytes.subarray(bodyStart, bodyEnd));
          metadata.push('EXIF (APP1)');
        } else if (startsWith(bytes, bodyStart, 'http://ns.adobe.com/xap/')) {
          metadata.push('XMP (APP1)');
        } else {
          metadata.push('APP1');
        }
      } else if (marker === 0xe2 && startsWith(bytes, bodyStart, 'ICC_PROFILE')) metadata.push('ICC Profile');
      else if (marker === 0xed) metadata.push('IPTC (APP13)');
      else if (marker === 0xfe) metadata.push('Comment');
      pos = bodyEnd;
      if (marker === 0xda) {
        sos = true;
        while (pos + 1 < bytes.length) {
          if (bytes[pos] === 0xff) {
            const next = bytes[pos + 1];
            if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) { pos += 2; continue; }
            if (next === 0xff) { pos++; continue; }
            if (next === 0xd9) { eoi = true; pos += 2; break; }
            pos++; break;
          }
          pos++;
        }
        if (eoi) break;
      }
    }
    if (!width || !height || !sos || !eoi) throw Error('Choose a valid, complete JPEG image.');
    return {format: 'JPEG', mime: 'image/jpeg', width, height, orientation, metadata};
  }

  function inspectWebP(bytes, data) {
    if (bytes.length < 20 || data.getUint32(4, true) + 8 !== bytes.length)
      throw Error('Incomplete WebP container.');
    let pos = 12, width = 0, height = 0, hasFrame = false, orientation = null;
    const metadata = [];
    while (pos + 8 <= bytes.length) {
      const tag = ascii(bytes, pos, 4);
      const size = data.getUint32(pos + 4, true);
      const padded = size + (size & 1);
      if (pos + 8 + size > bytes.length) throw Error('Truncated WebP chunk.');
      const body = pos + 8;
      if (tag === 'ANIM' || tag === 'ANMF') throw Error('Animated WebP images are unsupported.');
      if (tag === 'VP8X') {
        if (size < 10) throw Error('Invalid WebP header.');
        if (bytes[body] & 0x02) throw Error('Animated WebP images are unsupported.');
        width = 1 + (bytes[body + 4] | (bytes[body + 5] << 8) | (bytes[body + 6] << 16));
        height = 1 + (bytes[body + 7] | (bytes[body + 8] << 8) | (bytes[body + 9] << 16));
      } else if (tag === 'VP8 ') {
        if (size < 10 || (bytes[body] & 1) !== 0 || bytes[body + 3] !== 0x9d || bytes[body + 4] !== 0x01 || bytes[body + 5] !== 0x2a)
          throw Error('Invalid WebP VP8 bitstream.');
        width = data.getUint16(body + 6, true) & 0x3fff;
        height = data.getUint16(body + 8, true) & 0x3fff;
        hasFrame = true;
      } else if (tag === 'VP8L') {
        if (size < 5 || bytes[body] !== 0x2f) throw Error('Invalid WebP VP8L bitstream.');
        const bits = data.getUint32(body + 1, true);
        width = (bits & 0x3fff) + 1;
        height = ((bits >> 14) & 0x3fff) + 1;
        hasFrame = true;
      } else if (tag === 'EXIF') {
        orientation = parseExifOrientation(bytes.subarray(body, body + size));
        metadata.push('EXIF');
      } else if (tag === 'XMP ') metadata.push('XMP');
      else if (tag === 'ICCP') metadata.push('ICC Profile');
      pos = Math.min(bytes.length, body + padded);
    }
    if (!hasFrame || !width || !height) throw Error('Choose a valid static WebP image.');
    fitImage(width, height, MAX_SIDE, MAX_SIDE);
    return {format: 'WebP', mime: 'image/webp', width, height, orientation, metadata};
  }

  function inspectImageBytes(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (!bytes.length || bytes.length > MAX_BYTES) throw Error('Choose a PNG, JPEG or WebP up to 12 MiB.');
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length >= 8 && data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a)
      return inspectPNG(bytes, data);
    if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8)
      return inspectJPEG(bytes, data);
    if (bytes.length >= 12 && data.getUint32(0) === 0x52494646 && data.getUint32(8) === 0x57454250)
      return inspectWebP(bytes, data);
    throw Error('Choose a valid static PNG, JPEG or WebP image.');
  }

  async function decode(file) {
    if (!file || !file.size || file.size > MAX_BYTES) throw Error('Choose a PNG, JPEG or WebP up to 12 MiB.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const info = inspectImageBytes(bytes);
    let bitmap;
    try {
      bitmap = await createImageBitmap(file, {imageOrientation: 'from-image'});
    } catch {
      throw Error('Could not decode ' + info.format + ' image data.');
    }
    try {
      fitImage(bitmap.width, bitmap.height, MAX_SIDE, MAX_SIDE);
    } catch (err) {
      bitmap.close();
      throw err;
    }
    return {bitmap, info};
  }

  function surface(w, h, white = false) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Insufficient memory for preview.');
    ctx.imageSmoothingQuality = 'high';
    if (white) {
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, w, h);
    }
    return ctx;
  }

  async function encode(canvas, type = 'image/png', quality = 0.93) {
    const blob = await new Promise(done => canvas.toBlob(done, type, quality));
    if (!blob || blob.type !== type) throw Error('Export failed. Try smaller dimensions.');
    return blob;
  }

  function palette(bitmap) {
    const ctx = surface(...fitImage(bitmap.width, bitmap.height, 256, 256));
    const {width, height} = ctx.canvas;
    ctx.drawImage(bitmap, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    const bins = new Map();
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      if (pixels[i + 3] < 128) continue;
      const key = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4);
      const bin = bins.get(key) || [0, 0, 0, 0];
      bin[0]++; bin[1] += r; bin[2] += g; bin[3] += b;
      bins.set(key, bin);
    }
    if (!bins.size) throw Error('No sufficiently opaque colors found.');
    const colors = [...bins.values()].sort((a, b) => b[0] - a[0]).slice(0, 6).map(([n, ...rgb]) =>
      '#' + rgb.map(v => Math.round(v / n).toString(16).padStart(2, '0')).join(''));
    return {colors, blob: new Blob([colors.join('\n')], {type: 'text/plain'}), name: 'palette.txt',
      summary: colors.length + ' dominant colors'};
  }

  const orientationNames = {
    1: '1 (Normal)', 2: '2 (Mirrored horizontal)', 3: '3 (Rotated 180°)',
    4: '4 (Mirrored vertical)', 5: '5 (Mirrored + 90° CCW)', 6: '6 (Rotated 90° CW)',
    7: '7 (Mirrored + 90° CW)', 8: '8 (Rotated 90° CCW)'
  };

  async function compressToTarget(canvas, mime, targetKiB, sourceBytes) {
    if (!Number.isInteger(targetKiB) || targetKiB < 1 || targetKiB > 12288)
      throw Error('Target size must be a whole number from 1 to 12,288 KiB.');
    const limit = targetKiB * 1024;
    let bestBlob = await encode(canvas, mime, 0.92);
    let bestQuality = 92;
    if (bestBlob.size > limit) {
      let lo = 0.08, hi = 0.92;
      let match = null, matchQ = 8;
      const lowBlob = await encode(canvas, mime, lo);
      if (lowBlob.size > limit)
        throw Error('Smallest full-size export is ' + Math.ceil(lowBlob.size / 1024) +
          ' KiB, above the ' + targetKiB + ' KiB target. Raise the target or resize first.');
      match = lowBlob;
      for (let step = 0; step < 8; step++) {
        const mid = (lo + hi) / 2;
        const probe = await encode(canvas, mime, mid);
        if (probe.size <= limit) {
          match = probe;
          matchQ = Math.round(mid * 100);
          lo = mid;
        } else hi = mid;
      }
      bestBlob = match;
      bestQuality = matchQ;
    }
    const delta = sourceBytes > 0 ? Math.round((1 - bestBlob.size / sourceBytes) * 100) : 0;
    const change = delta >= 0 ? delta + '% smaller' : Math.abs(delta) + '% larger';
    return {
      blob: bestBlob,
      quality: bestQuality,
      summary: Math.ceil(sourceBytes / 1024) + ' KiB → ' + Math.ceil(bestBlob.size / 1024) +
        ' KiB (' + change + ') · quality ' + bestQuality + '%'
    };
  }

  async function image(id, file, o) {
    const {bitmap, info} = await decode(file);
    try {
      const {width: w, height: h} = bitmap;
      if (id === 'image.palette') return palette(bitmap);
      const targetFormat = id === 'image.convert' ? (o.mode || 'JPEG')
        : id === 'image.compress' ? (o.mode || 'WebP')
        : id === 'image.metadata' ? info.format : 'PNG';
      const mime = targetFormat === 'JPEG' ? 'image/jpeg' : targetFormat === 'WebP' ? 'image/webp' : 'image/png';
      const ext = targetFormat === 'JPEG' ? 'jpg' : targetFormat === 'WebP' ? 'webp' : 'png';
      const jpeg = mime === 'image/jpeg';
      let W = w, H = h, x = 0, y = 0, sw = w, sh = h;
      if (id === 'image.resize') [W, H] = fitImage(w, h, o.width, o.height);
      if (id === 'image.crop') {
        const ratio = {'Square': 1, 'Landscape 16:9': 16 / 9, 'Portrait 4:5': 4 / 5}[o.mode];
        W = sw = Math.max(1, Math.min(w, Math.round(h * ratio)));
        H = sh = Math.max(1, Math.min(h, Math.round(w / ratio)));
        x = Math.floor((w - sw) / 2); y = Math.floor((h - sh) / 2);
      }
      const transform = id === 'image.transform';
      if (transform && ['Right 90°', 'Left 90°'].includes(o.mode)) [W, H] = [h, w];
      const ctx = surface(W, H, jpeg);
      if (transform) {
        ctx.translate(W / 2, H / 2);
        if (o.mode === 'Mirror horizontal') ctx.scale(-1, 1);
        else if (o.mode === 'Mirror vertical') ctx.scale(1, -1);
        else ctx.rotate(Math.PI * {'Right 90°': 0.5, 'Left 90°': -0.5, 'Turn 180°': 1}[o.mode]);
        ctx.translate(-w / 2, -h / 2);
      }
      if (id === 'image.adjust') {
        if (![o.light, o.contrast, o.saturation].every(n => Number.isInteger(n) && n >= 0 && n <= 200))
          throw Error('Adjustments must be whole percentages from 0 to 200.');
        ctx.filter = 'brightness(' + o.light + '%) contrast(' + o.contrast + '%) saturate(' + o.saturation + '%)';
      }
      ctx.drawImage(bitmap, x, y, sw, sh, 0, 0, transform ? w : W, transform ? h : H);
      if (id === 'image.compress') {
        const packed = await compressToTarget(ctx.canvas, mime, o.target, file.size);
        return {canvas: ctx.canvas, blob: packed.blob, name: 'compressed.' + ext, summary: packed.summary};
      }
      let quality = 0.94;
      if (id === 'image.convert') {
        const q = o.quality ?? 90;
        if (mime !== 'image/png' && (!Number.isInteger(q) || q < 10 || q > 100))
          throw Error('Quality must be a whole percentage from 10 to 100.');
        quality = q / 100;
      }
      const blob = await encode(ctx.canvas, mime, quality);
      if (id === 'image.metadata') {
        const uniqueMeta = [...new Set(info.metadata)];
        const details = [
          'Format: ' + info.format + ' (' + info.mime + ')',
          'Raw pixel dimensions: ' + info.width + ' × ' + info.height + ' px',
          'Displayed dimensions: ' + W + ' × ' + H + ' px',
          'EXIF orientation: ' + (info.orientation ? orientationNames[info.orientation] : 'None (normal)'),
          'Embedded metadata blocks: ' + (uniqueMeta.length ? uniqueMeta.join(', ') : 'None found'),
          'Original file: ' + Math.ceil(file.size / 1024) + ' KiB → Clean copy: ' + Math.ceil(blob.size / 1024) + ' KiB'
        ];
        return {
          canvas: ctx.canvas,
          blob,
          name: 'clean.' + ext,
          details,
          summary: uniqueMeta.length ? uniqueMeta.length + ' metadata types stripped' : 'No metadata found · clean copy ready'
        };
      }
      const name = {
        'image.resize': 'resized.png', 'image.crop': 'cropped.png', 'image.adjust': 'adjusted.png',
        'image.transform': 'transformed.png', 'image.convert': 'converted.' + ext
      }[id];
      return {canvas: ctx.canvas, blob, name, summary: w + ' × ' + h + ' → ' + W + ' × ' + H + ' px'};
    } finally { bitmap.close(); }
  }

  function filesFor(files, o) {
    if (!files?.length || files.length > 12) throw Error('Choose 1 to 12 images.');
    if (files.reduce((n, f) => n + f.size, 0) > 48 * 1024 * 1024) throw Error('Selection exceeds 48 MiB.');
    return o.order === 'Filename' ? [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true})) : files;
  }

  function drawInside(ctx, bitmap, x, y, w, h) {
    const scale = Math.min(w / bitmap.width, h / bitmap.height);
    const dw = bitmap.width * scale, dh = bitmap.height * scale;
    ctx.drawImage(bitmap, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  }

  async function contact(files, o) {
    const list = filesFor(files, o);
    const cols = Math.min(Number(o.mode), list.length);
    const ctx = surface(cols * 400, Math.ceil(list.length / cols) * 340, true);
    ctx.fillStyle = '#192643';
    ctx.font = '18px sans-serif';
    for (const [i, file] of list.entries()) {
      o.check?.();
      const {bitmap} = await decode(file);
      const x = (i % cols) * 400, y = Math.floor(i / cols) * 340;
      try { drawInside(ctx, bitmap, x + 16, y + 16, 368, 270); }
      finally { bitmap.close(); }
      ctx.fillText(file.name, x + 16, y + 316, 368);
    }
    return {canvas: ctx.canvas, blob: await encode(ctx.canvas), name: 'contact.png', summary: list.length + ' thumbnails'};
  }

  // Each page uses one JPEG stream. Only fixed ASCII syntax enters the PDF structure.
  function makePDF(pages, w, h) {
    const parts = [], offsets = [0];
    let size = 0;
    function add(chunk) {
      parts.push(chunk);
      size += typeof chunk === 'string' ? chunk.length : chunk.size;
    }
    function object(body) {
      offsets.push(size);
      add(offsets.length - 1 + ' 0 obj\n');
      for (const part of body) add(part);
      add('\nendobj\n');
    }
    add('%PDF-1.4\n');
    object(['<< /Type /Catalog /Pages 2 0 R >>']);
    const refs = pages.map((_, i) => (3 + i * 3) + ' 0 R').join(' ');
    object(['<< /Type /Pages /Count ' + pages.length + ' /Kids [' + refs + '] >>']);
    pages.forEach((jpeg, i) => {
      const id = 3 + i * 3;
      object(['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + w + ' ' + h + '] /Contents ' + (id + 1) +
        ' 0 R /Resources << /XObject << /Im ' + (id + 2) + ' 0 R >> >> >>']);
      const paint = 'q ' + w + ' 0 0 ' + h + ' 0 0 cm /Im Do Q';
      object(['<< /Length ' + paint.length + ' >>\nstream\n', paint, '\nendstream']);
      object(['<< /Type /XObject /Subtype /Image /Width ' + w * 2 + ' /Height ' + h * 2 +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.size +
        ' >>\nstream\n', jpeg, '\nendstream']);
    });
    const xref = size;
    add('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n');
    for (const pos of offsets.slice(1)) add(String(pos).padStart(10, '0') + ' 00000 n \n');
    add('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return new Blob(parts, {type: 'application/pdf'});
  }

  function wrapText(ctx, text, width) {
    const lines = [];
    const segments = new Intl.Segmenter(undefined, {granularity: 'grapheme'});
    for (const para of text.split(/\r\n?|\n/)) {
      let line = '';
      for (const {segment} of segments.segment(para)) {
        if (line && ctx.measureText(line + segment).width > width) {
          const space = line.lastIndexOf(' ');
          lines.push(space > 0 ? line.slice(0, space) : line);
          line = space > 0 ? line.slice(space + 1) : '';
          if (ctx.measureText(line + segment).width > width) {
            lines.push(line);
            line = '';
          }
        }
        line += segment;
      }
      lines.push(line);
      if (lines.length > 600) throw Error('Too many lines. Shorten the document.');
    }
    return lines;
  }

  async function pdf(input, o, images) {
    if (images) {
      if (!Array.isArray(input)) throw Error('Choose a list of images.');
      input = filesFor(input, o);
    } else {
      if (typeof input !== 'string' || input.length > 16000) throw Error('Use up to 16,000 UTF-16 units.');
      if (!input.trim()) throw Error('Enter text to create a PDF.');
    }
    const [w, h] = o.mode === 'Letter' ? [612, 792] : [595, 842];
    const pages = [], previews = [];
    const ctx = surface(2 * w, 2 * h, true);
    const advance = 38, rows = Math.floor((2 * h - 144) / advance);
    ctx.font = '26px sans-serif';
    const items = images ? input : wrapText(ctx, input, 2 * w - 144);
    const count = images ? items.length : Math.ceil(items.length / rows);
    if (count > 12) throw Error('A PDF may contain up to 12 pages.');
    for (let i = 0; i < count; i++) {
      o.check?.();
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 2 * w, 2 * h);
      if (images) {
        const {bitmap} = await decode(items[i]);
        try { drawInside(ctx, bitmap, 48, 48, 2 * w - 96, 2 * h - 96); }
        finally { bitmap.close(); }
      } else {
        ctx.fillStyle = '#172640';
        ctx.direction = o.direction === 'Right to left' ? 'rtl' : 'ltr';
        items.slice(i * rows, (i + 1) * rows).forEach((line, j) =>
          ctx.fillText(line, ctx.direction === 'rtl' ? 2 * w - 72 : 72, 100 + j * advance, 2 * w - 144));
      }
      const preview = surface(Math.round(w / 2), Math.round(h / 2));
      preview.drawImage(ctx.canvas, 0, 0, preview.canvas.width, preview.canvas.height);
      previews.push(preview.canvas);
      pages.push(await encode(ctx.canvas, 'image/jpeg'));
    }
    return {pages: previews, blob: makePDF(pages, w, h), name: images ? 'images.pdf' : 'text.pdf',
      summary: count + (count === 1 ? ' page' : ' pages') + ' · ' + o.mode};
  }

  const handlers = {
    'image.contact': contact,
    'pdf.images': (files, o) => pdf(files, o, true),
    'pdf.text': (text, o) => pdf(text, o, false)
  };
  for (const id of ['image.resize', 'image.crop', 'image.transform', 'image.convert',
    'image.adjust', 'image.palette', 'image.compress', 'image.metadata'])
    handlers[id] = (file, o) => image(id, file, o);
  return {handlers, filesFor, drawInside, makePDF, fitImage, inspectImageBytes, parseExifOrientation, crc32, decode, surface, encode};
})();
if (typeof module !== 'undefined') module.exports = media;
