import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engines, fitImage, inspectImageBytes, processTool as run, b8a, b13a, audio} from '../src/engines.js';
import media from '../src/media.js';

function pngChunk(type, payload) {
  const buf = Buffer.alloc(12 + payload.length);
  buf.writeUInt32BE(payload.length, 0);
  buf.write(type, 4, 4, 'ascii');
  payload.copy(buf, 8);
  buf.writeUInt32BE(media.crc32(buf.subarray(4, 8 + payload.length)), 8 + payload.length);
  return buf;
}

function makeMinimalPNG(w, h, extraChunks = []) {
  const sig = Buffer.from('89504e470d0a1a0a', 'hex');
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  const idat = Buffer.from([0x78, 0x9c, 0x63, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01]);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), ...extraChunks, pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function exifTiff(orientation) {
  return Buffer.from([
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08,
    0x00, 0x01,
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00
  ]);
}

function makeMinimalJPEG(w, h, orientation = 0) {
  const soi = Buffer.from([0xff, 0xd8]);
  const app1 = orientation ? Buffer.concat([
    Buffer.from([0xff, 0xe1, 0x00, 2 + 6 + 26]),
    Buffer.from('Exif\0\0', 'ascii'),
    exifTiff(orientation)
  ]) : Buffer.alloc(0);
  const sof0 = Buffer.from([0xff, 0xc0, 0x00, 0x0b, 8, h >> 8, h & 0xff, w >> 8, w & 0xff, 1, 1, 0x11, 0]);
  const sos = Buffer.from([0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0, 0x00, 0xff, 0xd9]);
  return Buffer.concat([soi, app1, sof0, sos]);
}

function webpChunk(tag, body) {
  const pad = body.length & 1;
  const out = Buffer.alloc(8 + body.length + pad);
  out.write(tag, 0, 4, 'ascii');
  out.writeUInt32LE(body.length, 4);
  body.copy(out, 8);
  return out;
}

function makeMinimalWebP(w, h, extra = []) {
  const bits = ((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14);
  const vp8l = Buffer.alloc(5);
  vp8l[0] = 0x2f;
  vp8l.writeUInt32LE(bits >>> 0, 1);
  const chunks = Buffer.concat([webpChunk('VP8L', vp8l), ...extra]);
  const hdr = Buffer.alloc(12);
  hdr.write('RIFF', 0, 4, 'ascii');
  hdr.writeUInt32LE(4 + chunks.length, 4);
  hdr.write('WEBP', 8, 4, 'ascii');
  return Buffer.concat([hdr, chunks]);
}

test('resize fits both axes without upscaling and rejects unsafe inputs', async () => {
  assert.deepEqual(fitImage(4000, 3000, 1200, 1200), [1200, 900]);
  assert.deepEqual(fitImage(3, 7, 1200, 1200), [3, 7]);
  assert.deepEqual(fitImage(1, 8000, 1, 1), [1, 1]);
  for (const w of [0, -1, 1.1, NaN, 8193]) assert.throws(() => fitImage(4, 3, w, 2));
  assert.throws(() => fitImage(4000, 3001, 100, 100), /megapixels/);
  await assert.rejects(run('image.resize', {size: 12582913}), /12 MiB/);
  await assert.rejects(run('image.resize', new Blob(['bad'])), /valid static PNG, JPEG or WebP/);
});

test('registry covers each engine once with valid offline metadata', () => {
  const registry = JSON.parse(readFileSync('docs/registry/tools.json'));
  assert.equal(registry.length, 356);
  assert.deepEqual(registry.map(t => t.id).sort(), Object.keys(engines).sort());
  for (const t of registry) {
    assert.ok(t.limitations && t.input_schema && t.output_schema);
    assert.equal(t.connectivity, 'offline');
    assert.equal(t.license_review, 'No external packages');
  }
});

test('JSON retains repeated keys, escaped punctuation and exact numbers', async () => {
  const text = '{"a":90071992547409931234,"a":[1e-07,"a,\\" b",{}]}';
  const pretty = await run('data.format', text);
  assert.match(pretty, /\n  "a": 90071992547409931234,/);
  assert.equal(await run('data.format', pretty, {mode: 'Compact'}), text);
  await assert.rejects(run('data.format', '{]'), SyntaxError);
  await assert.rejects(run('data.format', '['.repeat(129) + ']'.repeat(129)), /depth/);
});

test('literal replacement and expansion limit', async () => {
  assert.equal(await run('text.replace', '..x', {find: '.', replacement: '$&'}), '$&$&x');
  await assert.rejects(run('text.replace', 'a', {find: ''}), /find/);
  await assert.rejects(run('text.replace', 'a'.repeat(200000), {find: 'a', replacement: 'x'.repeat(20)}), /2 MiB/);
});

test('counts graphemes independently of UTF-8 bytes', async () => {
  assert.equal(await run('text.stats', 'Hi\n👋🏽'), 'Words: 1\nCharacters: 4\nLines: 2\nUTF-8 bytes: 11');
  assert.match(await run('text.stats', ''), /Lines: 0/);
});

test('case expansion and lowercasing', async () => {
  assert.equal(await run('text.case', 'straße'), 'STRASSE');
  assert.equal(await run('text.case', 'ABC', {mode: 'Lowercase'}), 'abc');
});

for (const id of ['codec.url', 'codec.base64']) {
  test(id + ' multilingual round trip and invalid data', async () => {
    const text = '\uFEFFمرحبا 🎨 +%/';
    const decode = s => run(id, s, {mode: 'Decode'});
    assert.equal(await decode(await run(id, text)), text);
    await assert.rejects(decode('%!'));
    if (id === 'codec.base64') await assert.rejects(decode('/w=='));
    else assert.equal(await decode('a+b'), 'a+b');
  });
}

test('SHA-256 known vector and algorithm validation', async () => {
  assert.equal(await run('security.digest', 'abc', {mode: 'SHA-256'}), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  await assert.rejects(run('security.digest', 'abc', {mode: 'invalid'}));
});

test('contrast uses unrounded WCAG thresholds', async () => {
  const contrast = color => run('design.contrast', color, {background: '#ffffff'});
  assert.match(await contrast('#000000'), /^21.00:1\nNormal text: AAA/);
  assert.match(await contrast('#777777'), /Normal text: Below AA\nLarge text: AA/);
  await assert.rejects(contrast('none'));
});

test('reject invalid IDs and enforce byte limits', async () => {
  await assert.rejects(run('constructor', ''), /Unknown/);
  assert.equal((await run('text.case', 'a'.repeat(262144))).length, 262144);
  await assert.rejects(run('text.case', 'é'.repeat(131073)), /256 KiB/);
});

test('image batch limits reject before decoding', async () => {
  for (const id of ['image.contact', 'pdf.images']) {
    await assert.rejects(run(id, []), /1 to 12/);
    await assert.rejects(run(id, Array(13).fill({size: 1})), /1 to 12/);
    await assert.rejects(run(id, Array(5).fill({size: 12 * 1024 * 1024})), /48 MiB/);
  }
});

test('PDF text limits apply before page allocation', async () => {
  await assert.rejects(run('pdf.text', '   '), /Enter text/);
  await assert.rejects(run('pdf.text', 'x'.repeat(16001)), /16,000/);
  await assert.rejects(run('pdf.images', 'bad'), /list of images/);
});

test('image containers parse EXIF orientation and reject corrupt or animated inputs', async () => {
  const pngExif = makeMinimalPNG(8, 4, [pngChunk('eXIf', exifTiff(6))]);
  assert.deepEqual(inspectImageBytes(pngExif), {
    format: 'PNG', mime: 'image/png', width: 8, height: 4, orientation: 6, metadata: ['eXIf']
  });

  const corruptPng = Buffer.from(pngExif);
  corruptPng[corruptPng.length - 1] ^= 0xff;
  assert.throws(() => inspectImageBytes(corruptPng), /checksum/);

  const acTL = Buffer.alloc(8);
  const animatedPng = makeMinimalPNG(4, 4, [pngChunk('acTL', acTL)]);
  for (const id of Object.keys(engines).filter(id=>id.startsWith('image.') && !['image.contact','image.compare','image.stitch','image.sprite','image.gif','image.textcard'].includes(id))) {
    const opts = id === 'image.watermark' ? {text: 'x'} : {};
    await assert.rejects(run(id, new Blob([pngExif.subarray(0, 33)]), opts), /Incomplete/);
    await assert.rejects(run(id, new Blob([animatedPng]), opts), /Animated PNG/);
  }
  for (const id of ['image.compare', 'image.stitch', 'image.sprite', 'image.gif']) {
    await assert.rejects(run(id, [new Blob([pngExif.subarray(0, 33)]), new Blob([pngExif.subarray(0, 33)])]), /Incomplete/);
    await assert.rejects(run(id, [new Blob([animatedPng]), new Blob([animatedPng])]), /Animated PNG/);
  }

  const jpgExif = makeMinimalJPEG(16, 8, 6);
  assert.deepEqual(inspectImageBytes(jpgExif), {
    format: 'JPEG', mime: 'image/jpeg', width: 16, height: 8, orientation: 6, metadata: ['EXIF (APP1)']
  });
  assert.throws(() => inspectImageBytes(jpgExif.subarray(0, jpgExif.length - 2)), /valid, complete JPEG/);
  assert.throws(() => inspectImageBytes(makeMinimalJPEG(8193, 4)), /8192 pixels/);

  const webpExif = makeMinimalWebP(10, 6, [webpChunk('EXIF', exifTiff(3))]);
  assert.deepEqual(inspectImageBytes(webpExif), {
    format: 'WebP', mime: 'image/webp', width: 10, height: 6, orientation: 3, metadata: ['EXIF']
  });
  const animWebP = makeMinimalWebP(10, 6, [webpChunk('ANIM', Buffer.alloc(6))]);
  assert.throws(() => inspectImageBytes(animWebP), /Animated WebP/);
  assert.throws(() => inspectImageBytes(webpExif.subarray(0, 20)), /Incomplete WebP/);
});

test('files.checksum computes SHA digests and verifies expected hashes', async () => {
  const file = new File([Buffer.from('abc')], 'sample.bin');
  const out = await run('files.checksum', file, {mode: 'SHA-256', expected: ' BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD '});
  assert.match(out, /SHA-256: ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad/);
  assert.match(out, /Verification: Match/);
  const bad = await run('files.checksum', file, {mode: 'SHA-256', expected: '0'.repeat(64)});
  assert.match(bad, /Verification: Mismatch/);
  await assert.rejects(run('files.checksum', file, {mode: 'SHA-256', expected: 'xyz'}), /64 hexadecimal/);
  await assert.rejects(run('files.checksum', {size: 64 * 1024 * 1024 + 1, arrayBuffer: async () => new ArrayBuffer(0)}), /64 MiB/);
});

test('archive.zip packs files safely and archive.inspect verifies CRC and path safety', async () => {
  const files = [
    new File([Buffer.from('hello '.repeat(100))], 'notes/café.txt'),
    new File([Buffer.from('first')], '../dup.txt'),
    new File([Buffer.from('second')], 'dup.txt')
  ];
  const packed = await run('archive.zip', files, {mode: 'Deflate'});
  assert.equal(packed.name, 'archive.zip');
  assert.equal(packed.details.length, 3);
  const zipFile = new File([await packed.blob.arrayBuffer()], 'archive.zip', {type: 'application/zip'});
  const report = await run('archive.inspect', zipFile, {mode: 'Inspect & verify CRC'});
  assert.match(report, /Entries: 3/);
  assert.match(report, /notes\/café\.txt .* CRC OK/);
  assert.match(report, /dup\.txt .* CRC OK/);
  assert.match(report, /dup \(2\)\.txt .* CRC OK/);

  // Flip a byte inside the first compressed entry payload to verify CRC mismatch detection
  const raw = Buffer.from(await packed.blob.arrayBuffer());
  const localNameLen = raw.readUInt16LE(26);
  raw[30 + localNameLen + 1] ^= 0xff;
  const tampered = await run('archive.inspect', new File([raw], 'bad.zip'), {mode: 'Inspect & verify CRC'});
  assert.match(tampered, /(CRC MISMATCH|Decompress error)/);

  // Craft an archive with a path-traversal entry name in Central Directory
  const cleanPacked = await run('archive.zip', [new File([Buffer.from('ok')], 'safe.txt')], {mode: 'Store'});
  const travBytes = Buffer.from(await cleanPacked.blob.arrayBuffer());
  const travText = Buffer.from('../../xx');
  travText.copy(travBytes, 30);
  const cdPos = travBytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  travText.copy(travBytes, cdPos + 46);
  const travReport = await run('archive.inspect', new File([travBytes], 'trav.zip'), {mode: 'Headers only'});
  assert.match(travReport, /Warnings: Unsafe path: \.\.\/\.\.\/xx/);
  assert.match(travReport, /UNSAFE PATH/);
});

test('web.inspect audits HTML offline without executing scripts', async () => {
  const html = `<!doctype html><html lang="en"><head>
    <title>First</title><title>Second</title>
    <meta name="description" content="Summary &amp; copy">
    <meta name="robots" content="noindex">
    <link rel="canonical" href="/docs/guide">
    <script>const decoy = "<title>Injected</title>";</script>
  </head><body>
    <h1>Main</h1>
    <img src="a.png"><img src="b.png" alt="">
    <a href="/about">About</a><a href="javascript:void(0)">Void</a>
  </body></html>`;
  const noBase = await run('web.inspect', html, {mode: 'Summary report'});
  assert.match(noBase, /Title \(2\): First/);
  assert.match(noBase, /Summary & copy/);
  assert.match(noBase, /Multiple <title> elements/);
  assert.match(noBase, /Relative canonical "\/docs\/guide" requires a base URL/);
  assert.match(noBase, /1 <img> element\(s\) missing alt/);

  const jsonReport = JSON.parse(await run('web.inspect', html, {mode: 'JSON report', baseUrl: 'https://example.com/start'}));
  assert.equal(jsonReport.offlineAnalysisOnly, true);
  assert.equal(jsonReport.canonicals[0].resolved, 'https://example.com/docs/guide');
  assert.equal(jsonReport.images.emptyAlt, 1);
  assert.equal(jsonReport.images.missingAlt, 1);
  assert.equal(jsonReport.links.javascriptLinks, 1);
  await assert.rejects(run('web.inspect', html, {baseUrl: 'ftp://example.com'}), /http or https/);
});

test('data.csv converts RFC 4180 CSV and protects spreadsheet formulas', async () => {
  const csv = '\uFEFFname,note,name\n"Ada, L.","line 1\n""quoted""",extra\n';
  const json = JSON.parse(await run('data.csv', csv, {mode: 'CSV to JSON'}));
  assert.deepEqual(json, [{name: 'Ada, L.', note: 'line 1\n"quoted"', 'name (2)': 'extra'}]);

  const back = await run('data.csv', JSON.stringify([{item: '=1+1', qty: 2}]), {
    mode: 'JSON to CSV',
    formulas: 'Escape leading =+-@'
  });
  assert.equal(back, "item,qty\n'=1+1,2");

  const inspected = await run('data.csv', 'a;b\n1;2\n3', {mode: 'Inspect & format CSV'});
  assert.match(inspected, /^# Rows: 2 data \(3 total\) · Columns: 2 · Ragged rows: 1/);
  await assert.rejects(run('data.csv', '"unclosed'), /Unclosed quoted/);
});

test('text.diff and text.sort handle line comparisons and natural sorting', async () => {
  const diff = await run('text.diff', 'a\nb\nc', {other: 'a\nx\nc\nd'});
  assert.match(diff, /^\+2 added · -1 removed · 2 unchanged/);
  assert.match(diff, /- b\n\+ x/);
  const sorted = await run('text.sort', 'item10\nitem2\n\nitem2\nitem1', {
    mode: 'Natural (1, 2, 10)',
    unique: 'Remove duplicates',
    empty: 'Remove blank lines'
  });
  assert.equal(sorted, 'item1\nitem2\nitem10');
});

test('dev.regex, dev.uuid, dev.jwt and dev.timestamp work offline with bounds', async () => {
  const rx = await run('dev.regex', 'a1 b22', {pattern: '([a-z])(\\d+)', flags: 'g'});
  assert.match(rx, /^2 matches/);
  assert.match(rx, /groups: \["a","1"\]/);
  await assert.rejects(run('dev.regex', 'abc', {pattern: '['}), /Invalid regex/);

  const uuids = (await run('dev.uuid', '', {mode: 'UUID v4', count: 3})).split('\n');
  assert.equal(uuids.length, 3);
  for (const id of uuids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const ulids = (await run('dev.uuid', '', {mode: 'ULID (sortable)', count: 2})).split('\n');
  for (const u of ulids) assert.match(u, /^[0-9A-HJKMNP-TV-Z]{26}$/);

  const b64u = s => Buffer.from(s).toString('base64url');
  const jwt = b64u('{"alg":"HS256","typ":"JWT"}') + '.' + b64u('{"sub":"u1","iat":1700000000}') + '.sig';
  const jwtOut = await run('dev.jwt', jwt);
  assert.match(jwtOut, /Signature NOT verified/);
  assert.match(jwtOut, /"sub": "u1"/);
  assert.match(jwtOut, /2023-11-14T22:13:20\.000Z/);
  await assert.rejects(run('dev.jwt', 'bad.token'), /three-part JWT/);

  const tsOut = await run('dev.timestamp', '1700000000', {zone: 'Asia/Karachi'});
  assert.match(tsOut, /2023-11-14T22:13:20\.000Z/);
  assert.match(tsOut, /Asia\/Karachi:/);
});

test('math.units, math.stats, net.cidr, security.hmac, design.color and everyday.random', async () => {
  assert.equal(await run('math.units', '100', {mode: 'Temperature', from: '°C', to: '°F'}), '100 °C = 212 °F');
  assert.equal(await run('math.units', '1', {mode: 'Data', from: 'KiB', to: 'B'}), '1 KiB = 1024 B');
  await assert.rejects(run('math.units', '-300', {mode: 'Temperature', from: '°C', to: 'K'}), /absolute zero/);

  const stats = await run('math.stats', '2, 4, 4, 4, 5, 5, 7, 9');
  assert.match(stats, /Count: 8\nSum: 40\nMean: 5\nMedian: 4\.5\nMode: 4 \(3×\)/);
  assert.match(stats, /Std dev \(population\): 2/);

  const cidr = await run('net.cidr', '192.168.1.42/24', {checkIp: '192.168.1.250'});
  assert.match(cidr, /Network address: 192\.168\.1\.0/);
  assert.match(cidr, /Private \(RFC 1918\)/);
  assert.match(cidr, /Usable hosts: 254/);
  assert.match(cidr, /Inside subnet/);

  // RFC 4231 Test Case 2 ("Jefe" / "what do ya want for nothing?")
  const hmac = await run('security.hmac', 'what do ya want for nothing?', {
    mode: 'SHA-256',
    secret: 'Jefe',
    expected: '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843'
  });
  assert.match(hmac, /Verification: Match/);

  const color = await run('design.color', '#315bdd');
  assert.match(color, /RGB: rgb\(49, 91, 221\)/);
  assert.match(color, /Best text contrast: #ffffff/);

  const picks = (await run('everyday.random', 'alpha\nbeta\ngamma', {mode: 'Pick from list', count: 2, repeats: 'No repeats'})).split('\n');
  assert.equal(picks.length, 2);
  assert.equal(new Set(picks).size, 2);
  const dice = await run('everyday.random', '', {mode: 'Roll dice', count: 3, sides: '6'});
  assert.match(dice, /^3d6 · Total: \d+/);
});

test('audio.inspect and audio.trim parse, trim, fade and normalize PCM WAV files', async () => {
  const {audio} = await import('../src/engines.js');
  const sr = 8000;
  const samples = new Float32Array(sr); // 1.0 s mono 8kHz
  for (let i = 0; i < sr; i++) samples[i] = 0.25 * Math.sin(2 * Math.PI * 440 * i / sr);
  const wavBlob = audio.encodeWav16(samples, 1, sr);
  const wavFile = new File([await wavBlob.arrayBuffer()], 'tone.wav', {type: 'audio/wav'});

  const info = await run('audio.inspect', wavFile);
  assert.match(info, /Format: PCM · 16-bit/);
  assert.match(info, /Channels: 1 \(Mono\)/);
  assert.match(info, /Sample rate: 8,000 Hz/);
  assert.match(info, /Duration: 1\.000 s/);

  const trimmed = await run('audio.trim', wavFile, {start: 0.2, end: 0.7, fadeIn: 50, fadeOut: 50, mode: 'Normalize to -1 dBFS'});
  assert.equal(trimmed.name, 'trimmed.wav');
  const parsedTrim = audio.parseWavBytes(new Uint8Array(await trimmed.blob.arrayBuffer()));
  assert.equal(parsedTrim.frames, 4000);
  assert.ok(Math.abs(parsedTrim.peak - Math.pow(10, -1 / 20)) < 0.01);
  await assert.rejects(run('audio.inspect', new File([Buffer.from('not wav')], 'bad.wav')), /valid RIFF\/WAVE/);
});

test('design.svg, design.gradient, dev.cron, dev.url, dev.sql, dev.ini, dev.semver and codec.hex', async () => {
  const svg = await run('design.svg', '<svg viewBox="0 0 10 10"><script>alert(1)</script><rect onclick="evil()" width="5" height="5"/><a href="javascript:x"></a></svg>', {mode: 'Sanitize & minify'});
  assert.doesNotMatch(svg, /<script|onclick|javascript:/i);
  assert.match(svg, /Removed 3 unsafe/);

  const grad = await run('design.gradient', '', {mode: 'Linear', angle: 90, color1: '#112233', color2: '#445566'});
  assert.equal(grad, 'background: linear-gradient(90deg, #112233, #445566);\nStops: #112233 → #445566');

  const cron = await run('dev.cron', '0 12 * * 1-5', {startDate: '2026-12-16T00:00:00Z'});
  assert.match(cron, /2026-12-16T12:00:00\.000Z/);

  const url = await run('dev.url', 'https://example.com/p?utm_source=x&id=42#top', {mode: 'Strip tracking params'});
  assert.match(url, /URL: https:\/\/example\.com\/p\?id=42#top/);
  assert.match(url, /Tracking parameters removed: 1/);

  const sql = await run('dev.sql', "select a, b from users where name = 'select' order by a");
  assert.match(sql, /^SELECT a,\n  b\nFROM users\nWHERE name = 'select'\nORDER BY a$/);

  const ini = await run('dev.ini', 'PORT=8080\nAPI_SECRET=topsecret', {mode: 'Redact secrets'});
  assert.equal(ini, 'PORT=8080\nAPI_SECRET=[REDACTED]');
  const iniJson = JSON.parse(await run('dev.ini', '[db]\nhost=localhost', {mode: 'INI / ENV to JSON'}));
  assert.deepEqual(iniJson, {db: {host: 'localhost'}});

  const sv = await run('dev.semver', '1.2.3-alpha.1', {other: '1.2.3-alpha.beta'});
  assert.match(sv, /Next patch: 1\.2\.4/);
  assert.match(sv, /Comparison: A < B/);

  const hex = await run('codec.hex', 'Hi 🎨', {mode: 'Text to Hex'});
  assert.equal(hex, '48 69 20 f0 9f 8e a8');
  assert.equal(await run('codec.hex', hex, {mode: 'Hex to Text'}), 'Hi 🎨');
});

test('security.password, security.pem, math.loan, math.expression, math.base, text.slug, text.markdown, text.wrap, web.sitemap and web.jsonld', async () => {
  const pw = await run('security.password', '', {mode: 'Evaluate strength', password: 'correct-horse-battery-staple'});
  assert.match(pw, /Strength: Strong/);
  const phrase = await run('security.password', '', {mode: 'Generate passphrase', words: 4});
  assert.match(phrase, /Words: 4/);

  // Minimal DER SEQUENCE { UTF8String "Toolveris", UTCTime "260101000000Z", UTCTime "270101000000Z" }
  const der = Buffer.from([
    0x30, 0x29,
    0x0c, 0x09, ...Buffer.from('Toolveris'),
    0x17, 0x0d, ...Buffer.from('260101000000Z'),
    0x17, 0x0d, ...Buffer.from('270101000000Z')
  ]);
  const pem = '-----BEGIN CERTIFICATE-----\n' + der.toString('base64') + '\n-----END CERTIFICATE-----';
  const pemOut = await run('security.pem', pem);
  assert.match(pemOut, /PEM Type: CERTIFICATE/);
  assert.match(pemOut, /2026-01-01T00:00:00\.000Z → 2027-01-01T00:00:00\.000Z/);
  assert.match(pemOut, /Toolveris/);

  const loan = await run('math.loan', '', {principal: 12000, rate: 0, years: 1});
  assert.match(loan, /Monthly payment: 1000\.00/);

  const calc = await run('math.expression', 'x = 3\nsqrt(x^2 + 4^2)');
  assert.equal(calc, 'x = 3\nsqrt(x^2 + 4^2) = 5');
  await assert.rejects(run('math.expression', '1 / 0'), /Division by zero/);

  const base = await run('math.base', '0xff', {mode: 'Auto'});
  assert.match(base, /Decimal \(10\): 255\nHex \(16\): 0xFF\nBinary \(2\): 0b11111111\nOctal \(8\): 0o377/);

  assert.equal(await run('text.slug', 'Café Crème — 2026!', {mode: 'kebab-case'}), 'cafe-creme-2026');
  assert.equal(await run('text.slug', 'hello_world test', {mode: 'camelCase'}), 'helloWorldTest');

  const md = await run('text.markdown', '# Title\n\n- **Bold** [bad](javascript:alert(1))');
  assert.match(md, /<h1>Title<\/h1>/);
  assert.match(md, /<a href="#blocked">bad<\/a>/);

  assert.equal(await run('text.wrap', 'one two three four five', {width: 20, indent: 2}), '  one two three four\n  five');

  const sitemap = await run('web.sitemap', '<urlset><url><loc>https://example.com/</loc><priority>0.8</priority></url><url><loc>https://example.com/</loc></url></urlset>');
  assert.match(sitemap, /Entries found: 2 · Unique valid URLs: 1/);
  assert.match(sitemap, /Duplicate <loc>/);

  const jsonld = await run('web.jsonld', '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Toolveris"}</script>');
  assert.match(jsonld, /JSON-LD blocks valid: 1/);
  assert.match(jsonld, /"name": "Toolveris"/);
});

test('audio.tone, design.qr, design.typography, dev.xml, dev.yaml, dev.toml, dev.jsonpath, dev.http, dev.csp, web.robots and web.email', async () => {
  const {audio, b6a} = await import('../src/engines.js');
  const tone = await run('audio.tone', '', {mode: 'Sine', frequency: 1000, duration: 0.5, sampleRate: '8000', gainDb: -6});
  assert.equal(tone.name, 'tone.wav');
  const parsedTone = audio.parseWavBytes(new Uint8Array(await tone.blob.arrayBuffer()));
  assert.equal(parsedTone.frames, 4000);
  assert.equal(parsedTone.sampleRate, 8000);

  const qr = b6a.encodeQRMatrix('https://toolveris.example/', 'M');
  assert.equal(qr.matrix[0][0], 1);
  assert.equal(qr.matrix[qr.size - 1][0], 1);
  assert.equal(qr.matrix[0][qr.size - 1], 1);
  assert.throws(() => b6a.encodeQRMatrix('x'.repeat(272), 'L'), /271/);

  const type = await run('design.typography', '', {mode: 'Major Third (1.250)', base: 16, steps: 5});
  assert.match(type, /--text-base: 1\.000rem/);

  assert.equal(await run('dev.xml', '<root><item id="1">hi</item></root>', {mode: 'Format'}), '<root>\n  <item id="1">\n    hi\n  </item>\n</root>');
  await assert.rejects(run('dev.xml', '<root></other>'), /Mismatched closing tag/);

  const y2j = JSON.parse(await run('dev.yaml', 'app: Toolveris\ntags:\n  - offline\n  - tools', {mode: 'YAML to JSON'}));
  assert.deepEqual(y2j, {app: 'Toolveris', tags: ['offline', 'tools']});
  assert.match(await run('dev.yaml', '{"a":1}', {mode: 'JSON to YAML'}), /^a: 1$/);

  const toml = JSON.parse(await run('dev.toml', 'title = "Toolveris"\n[server]\nport = 8080\n[[items]]\nname = "a"'));
  assert.deepEqual(toml, {title: 'Toolveris', server: {port: 8080}, items: [{name: 'a'}]});

  const jp = JSON.parse(await run('dev.jsonpath', '{"items":[{"id":1},{"id":2}]}', {path: '$.items[*].id'}));
  assert.deepEqual(jp, [1, 2]);

  const http = await run('dev.http', 'HTTP/1.1 200 OK\nContent-Type: text/html\nSet-Cookie: sid=1; Secure');
  assert.match(http, /Set-Cookie without HttpOnly/);
  assert.match(await run('dev.http', '429'), /429 Too Many Requests/);

  const csp = await run('dev.csp', "default-src 'self'; script-src 'unsafe-inline' *");
  assert.match(csp, /allows 'unsafe-inline'/);
  assert.match(csp, /uses wildcard \*/);

  const robots = await run('web.robots', 'User-agent: *\nDisallow: /admin/\nAllow: /admin/public', {agent: 'Googlebot', testPath: '/admin/public'});
  assert.match(robots, /Decision|Allowed/);
  assert.match(robots, /Allowed/);

  const mail = await run('web.email', 'From: a@example.com\nTo: b@example.com\nSubject: Hi\nReceived: from mx1\nAuthentication-Results: spf=pass dkim=pass');
  assert.match(mail, /Received hops: 1/);
  assert.match(mail, /spf=pass dkim=pass/);
});

test('security.totp, security.sri, net.ipv6, net.mac, math.prime, math.matrix, math.percent, business.invoice, time.duration, text.morse, text.ascii and files.csvdiff', async () => {
  // RFC 6238 SHA-1 test vector: secret "12345678901234567890" (Base32 GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ) at t=59 -> 94287082 (8 digits)
  const totp = await run('security.totp', '', {
    mode: 'SHA-1', secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', period: 30, digits: '8', timestamp: '59', code: '94287082'
  });
  assert.match(totp, /: 94287082/);
  assert.match(totp, /Match \(current window\)/);

  const sri = await run('security.sri', 'console.log(1);', {mode: 'SHA-256'});
  assert.match(sri, /Integrity: sha256-[A-Za-z0-9+/=]+/);

  const v6 = await run('net.ipv6', '2001:0db8:0000:0000:0000:ff00:0042:8329/64');
  assert.match(v6, /Canonical \(RFC 5952\): 2001:db8::ff00:42:8329\/64/);
  assert.match(v6, /Global Unicast/);

  const mac = await run('net.mac', '00-1A-2B-3C-4D-5E');
  assert.match(mac, /Colon format: 00:1A:2B:3C:4D:5E/);
  assert.match(mac, /Unicast/);
  assert.match(mac, /fe80::21a:2bff:fe3c:4d5e/);

  const prime = await run('math.prime', '360', {other: '48'});
  assert.match(prime, /Prime factorization: 2\^3 × 3\^2 × 5/);
  assert.match(prime, /GCD\(360, 48\): 24\nLCM\(360, 48\): 720/);

  const inv = await run('math.matrix', '4 7\n2 6', {mode: 'Inverse'});
  assert.match(inv, /0\.6\t-0\.7\n-0\.2\t0\.4/);
  await assert.rejects(run('math.matrix', '1 2\n2 4', {mode: 'Inverse'}), /singular/);

  const pct = await run('math.percent', '', {mode: 'Markup & margin', valA: 50, valB: 100});
  assert.match(pct, /Markup: 100%\nGross margin: 50%/);

  const invc = await run('business.invoice', 'Design, 2, 100\nHosting, 1, 50', {currency: 'USD', discount: 10, tax: 10});
  assert.match(invc, /Subtotal: \$250\.00/);
  assert.match(invc, /Total \(USD\): \$247\.50/);

  const dur = await run('time.duration', '2026-12-14T00:00:00Z', {mode: 'Difference (A to B)', endDate: '2026-12-18T12:00:00Z'});
  assert.match(dur, /Delta: 4d 12h 0m 0s/);
  assert.match(dur, /Weekdays \(Mon–Fri\): 4/);

  const morse = await run('text.morse', 'SOS 2026', {mode: 'Encode'});
  assert.equal(morse, '... --- ... / ..--- ----- ..--- -....');
  assert.equal(await run('text.morse', morse, {mode: 'Decode'}), 'SOS 2026');

  const uni = await run('text.ascii', 'A🎨');
  assert.match(uni, /U\+0041/);
  assert.match(uni, /U\+1F3A8/);

  const cdiff = await run('files.csvdiff', 'id,val\n1,a\n2,b', {other: 'id,val\n1,a\n2,c\n3,d', keyCol: 'id'});
  assert.match(cdiff, /\+1 added · -0 removed · ~1 modified/);
});

test('batch 7a: barcode, boxshadow, htmlentities, jsonschema, curl, chmod, gitignore, rot, uuidv5 and aes', async () => {
  const {b7a} = await import('../src/engines.js');
  const bc = b7a.encodeCode128('TV-104');
  assert.ok(bc.totalModules > 50);
  await assert.rejects(run('design.barcode', 'bad\nchar'), /printable ASCII/);

  assert.equal(await run('design.boxshadow', '', {mode: 'Inset', x: 1, y: 2, blur: 4, spread: 0, shadowColor: '#000000'}),
    'box-shadow: inset 1px 2px 4px 0px rgba(0, 0, 0, 1);');

  const esc = await run('dev.htmlentities', '<a title="x&y">', {mode: 'Encode reserved'});
  assert.equal(esc, '&lt;a title=&quot;x&amp;y&quot;&gt;');
  assert.equal(await run('dev.htmlentities', esc, {mode: 'Decode'}), '<a title="x&y">');

  const inferred = JSON.parse(await run('dev.jsonschema', '{"name":"Toolveris","count":10}', {mode: 'Infer schema'}));
  assert.equal(inferred.properties.count.type, 'integer');
  assert.equal(await run('dev.jsonschema', '{"name":"Toolveris","count":10}', {
    mode: 'Validate against schema',
    other: JSON.stringify(inferred)
  }), 'Valid: matches schema');
  assert.match(await run('dev.jsonschema', '{"name":123}', {
    mode: 'Validate against schema',
    other: JSON.stringify(inferred)
  }), /Validation failed/);

  const curl = await run('dev.curl', "curl -X POST -H 'Content-Type: application/json' -d '{\"a\":1}' https://example.com/api");
  assert.match(curl, /Method: POST/);
  assert.match(curl, /fetch\("https:\/\/example\.com\/api"/);

  assert.match(await run('dev.chmod', '755'), /Symbolic: rwxr-xr-x/);
  assert.match(await run('dev.chmod', 'rwxr-x---'), /Octal: 0750/);

  const gi = await run('dev.gitignore', '*.log\n!keep.log\nbuild/', {other: 'app.log\nkeep.log\nbuild/out.js\nsrc/app.js'});
  assert.match(gi, /IGNORED \| app\.log/);
  assert.match(gi, /KEPT \| keep\.log/);
  assert.match(gi, /IGNORED \| build\/out\.js/);
  assert.match(gi, /KEPT \| src\/app\.js/);

  assert.equal(await run('codec.rot', 'Hello!', {mode: 'ROT13'}), 'Uryyb!');
  assert.equal(await run('codec.rot', 'Uryyb!', {mode: 'ROT13'}), 'Hello!');

  // RFC 4122 / 9562 Appendix B / standard UUID v5 for DNS + "python.org" -> 886313e1-3b8a-5372-9b90-0c9aee199e5d
  assert.equal(await run('security.uuidv5', 'python.org', {mode: 'DNS'}), '886313e1-3b8a-5372-9b90-0c9aee199e5d');

  const cipher = await run('security.aes', 'Secret Toolveris Note 🔐', {mode: 'Encrypt', password: 'strong-passphrase'});
  assert.equal(await run('security.aes', cipher, {mode: 'Decrypt', password: 'strong-passphrase'}), 'Secret Toolveris Note 🔐');
  await assert.rejects(run('security.aes', cipher, {mode: 'Decrypt', password: 'wrong'}), /Decryption failed/);
});

test('batch 7b: geometry, quadratic, roman, ohm, roi, salary, calendar, utm, opengraph, redact, nato and ndjson', async () => {
  assert.match(await run('math.geometry', '', {mode: 'Triangle (3 sides)', dimA: 3, dimB: 4, dimC: 5}), /Area \(Heron\): 6/);
  await assert.rejects(run('math.geometry', '', {mode: 'Triangle (3 sides)', dimA: 1, dimB: 2, dimC: 10}), /triangle inequality/);

  assert.match(await run('math.quadratic', '', {coefA: 1, coefB: -5, coefC: 6}), /x₁ = 3\nx₂ = 2/);
  assert.match(await run('math.quadratic', '', {coefA: 1, coefB: 0, coefC: 4}), /2 complex roots/);

  assert.equal(await run('math.roman', '2026', {mode: 'Auto'}), 'MMXXVI');
  assert.equal(await run('math.roman', 'MMXXVI', {mode: 'Auto'}), '2026');
  await assert.rejects(run('math.roman', 'IIII'), /Non-canonical/);

  assert.match(await run('eng.ohm', '', {volts: 12, amps: 0, ohms: 4, watts: 0}), /Current \(I\): 3 A\nResistance \(R\): 4 Ω\nPower \(P\): 36 W/);

  assert.match(await run('business.roi', '', {mode: 'ROI & CAGR', valA: 1000, valB: 2000, valC: 2}), /Total ROI: 100\.00%/);
  assert.match(await run('business.roi', '', {mode: 'Break-even', valA: 500, valB: 10, valC: 35}), /Break-even units: 20/);

  assert.match(await run('business.salary', '', {mode: 'Hourly', amount: 50, hoursWeek: 40, weeksYear: 52}), /Annual: 104000\.00/);

  assert.match(await run('time.countdown', '2026-12-16'), /ISO Week: 2026-W51 · Day of year: 350\/365/);

  assert.equal(await run('web.utm', 'https://example.com/blog?ref=1', {source: 'news', medium: 'email', campaign: 'beta'}),
    'https://example.com/blog?ref=1&utm_source=news&utm_medium=email&utm_campaign=beta');

  assert.match(await run('web.opengraph', '', {mode: 'article', title: 'Toolveris', desc: 'Offline'}), /og:type" content="article"/);

  const red = await run('text.redact', 'Contact a@b.com from 10.0.0.1 Bearer abcdef12345678', {mode: 'All standard patterns'});
  assert.match(red, /Redacted 3 match/);
  assert.match(red, /\[EMAIL\] from \[IP\] Bearer \[TOKEN\]/);

  const nato = await run('text.nato', 'A1 Z', {mode: 'Encode'});
  assert.equal(nato, 'Alfa One / Zulu');
  assert.equal(await run('text.nato', nato, {mode: 'Decode'}), 'A1 Z');

  const nd = await run('data.ndjson', '{"a":1}\n{"a":2}', {mode: 'NDJSON to JSON array'});
  assert.deepEqual(JSON.parse(nd), [{a: 1}, {a: 2}]);
  assert.equal(await run('data.ndjson', nd, {mode: 'JSON array to NDJSON'}), '{"a":1}\n{"a":2}');
});

test('batch 8a: ico container, wav reverse/speed, palette, aspect, glass, pbkdf2, ecdsa, base32 and punycode', async () => {
  const ico = b8a.buildIcoBytes([{size: 16, bytes: new Uint8Array([1, 2, 3])}, {size: 32, bytes: new Uint8Array([4, 5])}]);
  assert.equal(ico[0], 0);
  assert.equal(ico[2], 1);
  assert.equal(ico[4], 2);
  assert.equal(ico[6], 16);
  assert.equal(ico[22], 32);

  const wavBlob = audio.encodeWav16(new Float32Array([0.1, -0.1, 0.4, -0.4, 0.8, -0.8]), 2, 8000);
  const wavFile = new File([wavBlob], 'stereo.wav', {type: 'audio/wav'});
  const rev = await run('audio.reverse', wavFile);
  assert.ok(rev.blob.size > 44);
  const revParsed = audio.parseWavBytes(new Uint8Array(await rev.blob.arrayBuffer()));
  assert.ok(revParsed.samples[0] > 0.7 && revParsed.samples[1] < -0.7);

  const monoSlow = await run('audio.speed', wavFile, {speed: 0.5, mode: 'Mix to mono'});
  const slowParsed = audio.parseWavBytes(new Uint8Array(await monoSlow.blob.arrayBuffer()));
  assert.equal(slowParsed.channels, 1);
  assert.equal(slowParsed.frames, 6);

  assert.match(await run('design.palette', '#315bdd', {mode: 'Triadic'}), /#315bdd/);
  assert.match(await run('design.aspect', '', {width: 1920, height: 1080, targetWidth: 1280}), /16:9[\s\S]*1280 × 720 px/);
  assert.match(await run('design.glass', '', {tintColor: '#ffffff', opacity: 70, blur: 12, borderOpacity: 30}), /backdrop-filter: blur\(12px\)/);

  const dk = await run('security.pbkdf2', 'secret', {mode: 'SHA-256', salt: 's1', iterations: 1000, bits: 256});
  assert.match(dk, /Length: 256 bits \(32 bytes\)/);
  assert.match(dk, /Hex: [0-9a-f]{64}/);

  const kpJson = await run('security.ecdsa', '', {mode: 'Generate keypair'});
  const kp = JSON.parse(kpJson);
  assert.equal(kp.curve, 'P-256');
  const sigOut = await run('security.ecdsa', 'Verify Toolveris', {mode: 'Sign text', other: JSON.stringify(kp.privateJwk)});
  const sigB64u = sigOut.match(/Signature \(base64url\): ([A-Za-z0-9_-]+)/)[1];
  assert.match(await run('security.ecdsa', 'Verify Toolveris', {mode: 'Verify signature', other: JSON.stringify(kp.publicJwk), signature: sigB64u}), /Valid signature/);
  assert.match(await run('security.ecdsa', 'Tampered', {mode: 'Verify signature', other: JSON.stringify(kp.publicJwk), signature: sigB64u}), /Invalid signature/);

  assert.equal(await run('codec.base32', 'foobar', {mode: 'Encode (RFC 4648)'}), 'MZXW6YTBOI======');
  assert.equal(await run('codec.base32', 'MZXW6YTBOI======', {mode: 'Decode (RFC 4648)'}), 'foobar');
  await assert.rejects(run('codec.base32', 'MZXW6YTBOJ======', {mode: 'Decode (RFC 4648)'}), /trailing/);

  assert.equal(await run('codec.punycode', 'münchen.de', {mode: 'Unicode to Punycode (IDNA)'}), 'xn--mnchen-3ya.de');
  assert.equal(await run('codec.punycode', 'xn--mnchen-3ya.de', {mode: 'Punycode to Unicode'}), 'münchen.de');
});

test('batch 8b: graphql, diffjson, envdiff, useragent, spf, cookies, combinatorics, regression, fraction, bandwidth, readability and frequency', async () => {
  const gql = await run('dev.graphql', 'query Get($id:ID!){user(id:$id){name email}}', {mode: 'Format'});
  assert.match(gql, /query Get\(\$id: ID!\) \{[\s\S]*name[\s\S]*email/);
  assert.equal(await run('dev.graphql', gql, {mode: 'Minify'}), 'query Get($id:ID!){user(id:$id){name email}}');

  const jdiff = await run('dev.diffjson', '{"a":1,"b":[1,2]}', {other: '{"a":2,"b":[1,2,3],"c":true}'});
  assert.match(jdiff, /\+ \$\.c: true/);
  assert.match(jdiff, /~ \$\.a: 1 → 2/);
  assert.match(jdiff, /\+ \$\.b\[2\]: 3/);

  const ediff = await run('dev.envdiff', 'A=1\nSECRET=abc', {other: 'A=1\nSECRET=xyz\nB=2', mode: 'Mask values'});
  assert.match(ediff, /Added: 1/);
  assert.match(ediff, /~ SECRET: \[redacted:3 chars\] → \[redacted:3 chars\]/);

  const ua = await run('dev.useragent', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36');
  assert.match(ua, /Chrome 120\.0\.0\.0[\s\S]*Blink[\s\S]*macOS 10\.15\.7[\s\S]*Desktop/);

  const spf = await run('web.spf', 'v=spf1 include:_spf.example.com mx a +all');
  assert.match(spf, /DNS lookups: 3 \/ 10 max/);
  assert.match(spf, /WARN: \+all/);
  assert.match(await run('web.spf', 'v=DMARC1; p=reject; adkim=s;'), /Strong \(reject\)/);

  assert.match(await run('web.cookies', '__Host-sid=abc; Secure; Path=/; HttpOnly; SameSite=Strict'), /Security flags look healthy/);
  assert.match(await run('web.cookies', 'tok123', {mode: 'Build Set-Cookie header', cookieName: 'sid', path: '/', maxAge: '600', sameSite: 'Lax'}), /Set-Cookie: sid=tok123; Path=\/; Max-Age=600; SameSite=Lax; Secure; HttpOnly/);

  assert.match(await run('math.combinatorics', '', {n: 10, r: 3}), /Combinations nCr = 120[\s\S]*Fibonacci F\(10\) = 55/);

  const reg = await run('math.regression', '1,2\n2,4\n3,6', {predictX: 5});
  assert.match(reg, /R² \(coefficient of determination\): 1\.000000/);
  assert.match(reg, /Predicted y at x = 5: 10\.000000/);

  assert.match(await run('math.fraction', '3/4 + 5/6'), /Simplified fraction: 19\/12[\s\S]*Mixed number: 1 7\/12/);
  assert.match(await run('math.fraction', '0.375'), /Simplified fraction: 3\/8/);

  assert.match(await run('eng.bandwidth', '', {size: 1, sizeUnit: 'GB (decimal 10^9)', rate: 100, mode: 'Mbps (megabits/s)', overhead: 0}), /80\.00 s total/);

  assert.match(await run('text.readability', 'The cat sat on the mat. The dog ran fast.', {wpm: 200}), /Words: 10 · Sentences: 2/);
  assert.match(await run('text.frequency', 'red blue red green red', {mode: 'Words'}), /3 \( 60\.0%\)  red/);
});

test('batch 9a: wav join/silence, bezier, grid, svgpath, hkdf, rsa, jwtsign and base58', async () => {
  const w1 = new File([audio.encodeWav16(new Float32Array([0.5, 0.5, 0.5, 0.5]), 1, 8000)], 'a.wav', {type: 'audio/wav'});
  const w2 = new File([audio.encodeWav16(new Float32Array([0, 0, 0.7, 0.7, 0]), 1, 8000)], 'b.wav', {type: 'audio/wav'});
  const joined = await run('audio.join', [w1, w2], {crossfadeMs: 0});
  const jp = audio.parseWavBytes(new Uint8Array(await joined.blob.arrayBuffer()));
  assert.equal(jp.frames, 9);

  const trimmed = await run('audio.silence', w2, {thresholdDb: -20, padMs: 0});
  const tp = audio.parseWavBytes(new Uint8Array(await trimmed.blob.arrayBuffer()));
  assert.equal(tp.frames, 2);

  assert.match(await run('design.bezier', '', {mode: 'springOvershoot', durationMs: 320}), /cubic-bezier\(0\.34, 1\.56, 0\.64, 1\)/);
  assert.match(await run('design.grid', '', {mode: 'Auto-fit cards', minWidth: 260, gap: 20}), /minmax\(min\(100%, 260px\), 1fr\)/);

  const sp = await run('design.svgpath', 'M 0 0 L 10 0 L 10 20 Z', {scale: 2, dx: 5, dy: 3});
  assert.match(sp, /M 5 3 L 25 3 L 25 43 Z/);
  assert.match(sp, /\[5, 3\] → \[25, 43\] \(20 × 40\)/);

  const hk = await run('security.hkdf', '', {ikm: 'master-key', salt: 'salt1', info: 'ctx1', bits: 256, mode: 'SHA-256'});
  assert.match(hk, /Algorithm: HKDF-SHA-256[\s\S]*Hex: [0-9a-f]{64}/);

  const rsaKeys = JSON.parse(await run('security.rsa', '', {mode: 'Generate RSA-OAEP 2048'}));
  assert.equal(rsaKeys.alg, 'RSA-OAEP-256');
  const ct = await run('security.rsa', 'Toolveris RSA message', {mode: 'Encrypt', other: JSON.stringify(rsaKeys.publicJwk)});
  const pt = await run('security.rsa', ct, {mode: 'Decrypt', other: JSON.stringify(rsaKeys.privateJwk)});
  assert.equal(pt, 'Toolveris RSA message');

  const tok = await run('security.jwtsign', '{"sub":"u1"}', {mode: 'Sign HS256', secret: 'topsecret', ttlSeconds: 600});
  assert.equal(tok.split('.').length, 3);
  assert.match(await run('security.jwtsign', tok, {mode: 'Verify HMAC JWT', secret: 'topsecret'}), /JWT HS256: Valid signature/);
  assert.match(await run('security.jwtsign', tok, {mode: 'Verify HMAC JWT', secret: 'wrong'}), /Invalid signature/);

  const b58 = await run('codec.base58', 'Hello Toolveris', {mode: 'Encode'});
  assert.equal(await run('codec.base58', b58, {mode: 'Decode'}), 'Hello Toolveris');
  const b58c = await run('codec.base58', 'Checked', {mode: 'Base58Check Encode'});
  assert.equal(await run('codec.base58', b58c, {mode: 'Base58Check Decode'}), 'Checked');
  await assert.rejects(run('codec.base58', b58c.slice(0, -1) + (b58c.endsWith('1') ? '2' : '1'), {mode: 'Base58Check Decode'}), /checksum/);
});

test('batch 9b: openapi, dockerfile, css, json2ts, manifest, cors, complex, decibel, compound, overlap, mdtable and extract', async () => {
  const oa = await run('dev.openapi', JSON.stringify({
    openapi: '3.0.3', info: {title: 'API', version: '1.0'}, paths: {'/health': {get: {operationId: 'healthCheck', responses: {'200': {description: 'OK'}}}}}
  }));
  assert.match(oa, /GET\s+\/health\s+\(healthCheck\)[\s\S]*No structural warnings/);

  const df = await run('dev.dockerfile', 'FROM node:22-alpine\nRUN apt-get update\nUSER node\nCMD ["node"]');
  assert.match(df, /Stages: 1[\s\S]*INFO: No HEALTHCHECK/);

  const minCss = await run('dev.css', ':root { --brand: #315bdd; } .a { color: var(--brand); }', {mode: 'Minify'});
  assert.equal(minCss, ':root{--brand:#315bdd}.a{color:var(--brand)}');
  assert.match(await run('dev.css', ':root { --brand: #315bdd; }', {mode: 'List CSS variables'}), /--brand: #315bdd;/);

  const ts = await run('dev.json2ts', '{"id":1,"items":[{"name":"a"},{"name":"b","extra":true}]}', {mode: 'TypeScript interfaces', rootName: 'Order'});
  assert.match(ts, /export interface Order/);
  assert.match(ts, /extra\?: boolean;/);

  assert.match(await run('web.manifest', '{"name":"App","start_url":"/","display":"standalone","icons":[{"sizes":"192x192"},{"sizes":"512x512"}]}'), /PWA manifest checks passed/);
  assert.match(await run('web.cors', 'Access-Control-Allow-Origin: *\nAccess-Control-Allow-Credentials: true'), /ERROR: Wildcard/);

  assert.match(await run('math.complex', '3 + 4i', {mode: 'Analyze single z'}), /Modulus \|z\|: 5/);
  assert.match(await run('math.complex', '1 + 2i', {mode: 'Multiply (A × B)', other: '3 - 4i'}), /A × B = 11 \+ 2i/);

  assert.match(await run('eng.decibel', '20', {mode: 'dB to Linear Ratios'}), /Amplitude \/ Voltage gain: 10\.0+x[\s\S]*Power gain: 100\.0+x/);
  assert.match(await run('eng.decibel', '30', {mode: 'dBm to Watts & Vrms', impedance: 50}), /1\.00000 W/);

  assert.match(await run('business.compound', '', {principal: 1000, monthly: 0, rate: 10, years: 1, mode: 'Annually'}), /Final balance: 1100\.00/);
  assert.match(await run('time.overlap', 'Europe/London\nUTC', {date: '2026-01-15', startHour: 9, endHour: 17}), /Shared hourly slots: 8/);
  assert.match(await run('text.mdtable', 'a,b\n1,2', {mode: 'CSV / TSV to Markdown table', align: 'Right'}), /\|   a \|   b \|\n\| --: \| --: \|\n\|   1 \|   2 \|/);
  assert.match(await run('text.extract', 'Mail u1@x.com u2@y.org u1@x.com', {mode: 'Emails', dedup: 'Unique only'}), /Matched 3 Emails \(2 output item/);
});

test('batch 10a: wav gain/normalize, clamp, pattern, keyframes, sshkey, x509, unicode, qp and ascii85', async () => {
  const st = new File([audio.encodeWav16(new Float32Array([0.4, -0.4, 0.4, -0.4]), 2, 8000)], 'st.wav', {type: 'audio/wav'});
  const swapped = await run('audio.gain', st, {mode: 'Swap L/R channels'});
  const sp = audio.parseWavBytes(new Uint8Array(await swapped.blob.arrayBuffer()));
  assert.ok(sp.samples[0] < -0.3 && sp.samples[1] > 0.3);

  const biased = new File([audio.encodeWav16(new Float32Array([0.5, 0.5, 0.7, 0.7]), 1, 8000)], 'dc.wav', {type: 'audio/wav'});
  const norm = await run('audio.normalize', biased, {mode: 'Remove DC offset'});
  const np = audio.parseWavBytes(new Uint8Array(await norm.blob.arrayBuffer()));
  assert.ok(Math.abs(np.samples.reduce((a, b) => a + b, 0)) < 0.01);

  assert.match(await run('design.clamp', '', {minPx: 16, maxPx: 32, minVw: 400, maxVw: 1200, rootPx: 16}), /clamp\(1rem, 0\.5rem \+ 2vw, 2rem\)/);
  assert.match(await run('design.pattern', '', {mode: 'Grid', sizePx: 24}), /background-size: 24px 24px/);
  assert.match(await run('design.keyframes', '', {mode: 'Spin', durationMs: 800}), /@keyframes tvSpin[\s\S]*prefers-reduced-motion/);

  const sshStr = (s => {
    const b = Buffer.from(s);
    const out = Buffer.alloc(4 + b.length);
    out.writeUInt32BE(b.length, 0);
    b.copy(out, 4);
    return out;
  });
  const sshBlob = Buffer.concat([sshStr('ssh-ed25519'), sshStr('01234567890123456789012345678901')]);
  const sshOut = await run('security.sshkey', `ssh-ed25519 ${sshBlob.toString('base64')} dev@toolveris`);
  assert.match(sshOut, /256-bit Ed25519 key[\s\S]*Comment: dev@toolveris[\s\S]*SHA256:/);

  const der = (tag, body) => Buffer.concat([Buffer.from([tag, body.length]), body]);
  const oidRsa = Buffer.from([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01]);
  const oidShaRsa = Buffer.from([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b]);
  const cnAttr = s => der(0x31, der(0x30, Buffer.concat([Buffer.from([0x06, 0x03, 0x55, 0x04, 0x03]), der(0x0c, Buffer.from(s))])));
  const nameSeq = s => der(0x30, cnAttr(s));
  const validity = der(0x30, Buffer.concat([der(0x17, Buffer.from('260101000000Z')), der(0x17, Buffer.from('270101000000Z'))]));
  const tbs = der(0x30, Buffer.concat([
    der(0x02, Buffer.from([0x01, 0x02])),
    der(0x30, oidShaRsa),
    nameSeq('Toolveris CA'),
    validity,
    nameSeq('toolveris.example'),
    der(0x30, der(0x30, oidRsa))
  ]));
  const certDer = der(0x30, tbs);
  const certInfo = await run('security.x509', certDer.toString('base64'));
  assert.match(certInfo, /Serial: 01:02[\s\S]*Issuer: CN=Toolveris CA[\s\S]*Subject: CN=toolveris\.example[\s\S]*sha256WithRSAEncryption/);

  assert.match(await run('codec.unicode', 'e\u0301', {mode: 'NFC'}), /^é[\s\S]*Code points: 1/);
  const qp = await run('codec.qp', 'Hello = Toolveris ✓', {mode: 'Encode'});
  assert.match(qp, /=3D/);
  assert.equal(await run('codec.qp', qp, {mode: 'Decode'}), 'Hello = Toolveris ✓');

  const a85 = await run('codec.ascii85', 'Man ', {mode: 'Ascii85 Encode'});
  assert.equal(a85, '<~9jqo^~>');
  assert.equal(await run('codec.ascii85', a85, {mode: 'Ascii85 Decode'}), 'Man ');
  const z85 = await run('codec.ascii85', 'Test', {mode: 'Z85 Encode'});
  assert.equal(await run('codec.ascii85', z85, {mode: 'Z85 Decode'}), 'Test');
});

test('batch 10b: semver_range, sql_insert, har, json_flatten, hreflang, rss, bitwise, interpolate, crc, prorate, sanitize and template', async () => {
  const sr = await run('dev.semver_range', '1.0.0\n1.4.2\n2.0.0', {other: '^1.2.0'});
  assert.match(sr, /MATCH\s+1\.4\.2[\s\S]*Highest match: 1\.4\.2/);

  const sql = await run('dev.sql_insert', '[{"id":1,"name":"O\'Reilly","ok":true}]', {tableName: 'users'});
  assert.match(sql, /CREATE TABLE "users"[\s\S]*INSERT INTO "users" \("id", "name", "ok"\) VALUES \(1, 'O''Reilly', TRUE\);/);

  const har = await run('dev.har', JSON.stringify({log: {creator: {name: 'Test'}, entries: [{time: 42, request: {method: 'GET', url: 'https://a.test/'}, response: {status: 200, content: {mimeType: 'text/html', size: 2048}}}]}}));
  assert.match(har, /Requests: 1[\s\S]*42 ms\s+\[200\] GET/);

  const flat = await run('dev.json_flatten', '{"a":{"b":[10,20]}}', {mode: 'Flatten dot paths'});
  assert.deepEqual(JSON.parse(flat), {'a.b[0]': 10, 'a.b[1]': 20});
  assert.deepEqual(JSON.parse(await run('dev.json_flatten', flat, {mode: 'Unflatten to nested JSON'})), {a: {b: [10, 20]}});

  assert.match(await run('web.hreflang', 'en https://example.com/\nx-default https://example.com/'), /Hreflang annotations valid \(2 tags\)/);
  assert.match(await run('web.rss', '<rss version="2.0"><channel><title>News</title><item><title>Post</title><guid>1</guid></item></channel></rss>'), /Feed format: RSS 2\.0[\s\S]*Items: 1/);

  assert.match(await run('math.bitwise', '', {mode: 'XOR (A ^ B)', valA: '0x0F', valB: '0x03'}), /Decimal \(unsigned\): 12[\s\S]*0x0000000C/);
  assert.match(await run('math.interpolate', '', {mode: 'Linear & Smoothstep', a: 10, b: 20, t: 0.25}), /Linear lerp: 12\.500000/);

  assert.match(await run('eng.crc', '123456789', {mode: 'UTF-8 text'}), /CRC-32 \(IEEE 802\.3\):\s+0xCBF43926/);
  assert.match(await run('business.prorate', '', {oldPrice: 20, newPrice: 60, totalDays: 30, remDays: 15}), /Net invoice adjustment:\s+\+20\.00/);
  assert.equal(await run('text.sanitize', '“Hello\u200B  world!”', {mode: 'All safe normalizations'}), '"Hello world!"');
  assert.equal(await run('text.template', 'Hi {{user.name}}, role={{role|guest}}', {other: '{"user":{"name":"<b>Ada</b>"}}', mode: 'HTML-escape values'}), 'Hi &lt;b&gt;Ada&lt;/b&gt;, role=guest');
});

test('batch 11a: wav dither/dtmf, text-shadow, tint, spdx, editorconfig, murmur3, jwks, varint and bcd/gray', async () => {
  const wf = new File([audio.encodeWav16(new Float32Array([0.1, -0.2, 0.3, -0.4]), 1, 8000)], 'a.wav', {type: 'audio/wav'});
  const d8 = await run('audio.dither', wf, {mode: '8-bit unsigned (TPDF dither)'});
  const p8 = audio.parseWavBytes(new Uint8Array(await d8.blob.arrayBuffer()));
  assert.equal(p8.bitsPerSample, 8);
  assert.equal(p8.frames, 4);

  const dtmf = await run('audio.dtmf', '19*#', {toneMs: 100, pauseMs: 50});
  const dp = audio.parseWavBytes(new Uint8Array(await dtmf.blob.arrayBuffer()));
  assert.equal(dp.sampleRate, 8000);
  assert.equal(dp.frames, 4 * 1200);

  assert.match(await run('design.shadowtext', '', {mode: 'Crisp 3D extrude'}), /text-shadow: 1px 1px 0/);
  assert.match(await run('design.tint', '#315bdd'), /--tint-500: #315bdd;/);
  assert.match(await run('dev.spdx', 'Permission is hereby granted, free of charge... The software is provided "AS IS"'), /Detected SPDX match: MIT/);
  assert.match(await run('dev.editorconfig', '', {mode: 'Generate .editorconfig', indentStyle: 'space', indentSize: 4}), /indent_size = 4/);
  assert.match(await run('dev.murmurhash', 'hello', {seed: 0}), /MurmurHash3 \(32-bit\): 0x248BFA47/);
  assert.match(await run('security.jwks', '{"keys":[{"kid":"k1","kty":"EC","alg":"ES256","use":"sig"}]}'), /No public-JWKS issues detected/);

  const zig = await run('codec.varint', '-1000', {mode: 'Encode ZigZag Signed LEB128'});
  assert.equal(await run('codec.varint', zig, {mode: 'Decode ZigZag Signed LEB128'}), '-1000');

  assert.match(await run('codec.bcd', '13', {mode: 'Decimal to Gray & BCD'}), /Binary: 1101[\s\S]*Gray code: 1011[\s\S]*0001 0011/);
  assert.match(await run('codec.bcd', '1011', {mode: 'Gray code binary to Decimal'}), /Decimal: 13/);
});

test('batch 11b: schemamock, regex_explain, redirects, pivot, meta_robots, zone, polynomial, sets, checkdigit, workdays, similarity and listjoin', async () => {
  const mock = JSON.parse(await run('dev.schemamock', '{"type":"object","properties":{"email":{"type":"string","format":"email"},"n":{"type":"integer","minimum":5}}}'));
  assert.equal(mock.email, 'user@toolveris.example');
  assert.equal(mock.n, 5);

  assert.match(await run('dev.regex_explain', '(a+)+$'), /WARN: Nested quantifiers/);
  assert.match(await run('dev.redirects', '/old /new 301', {mode: 'Nginx return/rewrite'}), /location = \/old \{ return 301 \/new; \}/);
  assert.match(await run('data.pivot', 'team,pts\na,10\na,20\nb,5', {groupCol: 'team', valueCol: 'pts'}), /a: count=2, sum=30, avg=15\.00/);
  assert.match(await run('web.meta_robots', 'noindex, nofollow'), /Allow indexing: No[\s\S]*Follow links: No/);
  assert.match(await run('web.zone', 'www IN A 192.0.2.1\nwww IN CNAME a.example.'), /ERROR: www has CNAME/);
  assert.match(await run('math.polynomial', '1, -5, 6', {xVal: 4}), /Derivative P'\(x\) = 2x - 5[\s\S]*P\(4\) = 2,\s+P'\(4\) = 3/);
  assert.match(await run('math.sets', 'a\nb', {other: 'b\nc'}), /Intersection \(1\): b/);
  assert.match(await run('eng.checkdigit', '7992739871', {mode: 'Luhn Mod-10'}), /Appended Luhn check digit: 79927398713/);
  assert.match(await run('eng.checkdigit', 'DE89370400440532013000', {mode: 'IBAN Mod-97'}), /Valid check digits/);
  assert.match(await run('time.workdays', '2026-12-25', {mode: 'Count business days (A to B)', startDate: '2026-12-21', endDate: '2026-12-25'}), /Business days: 4 · Weekday holidays skipped: 1/);
  assert.match(await run('text.similarity', 'kitten', {other: 'sitting'}), /Levenshtein edit distance: 3/);
  assert.equal(await run('data.listjoin', "a\nO'Brien", {mode: "SQL IN ('a', 'b')"}), "('a', 'O''Brien')");
});

test('batch 12a: wav bitcrush/delay, radius, spacing, gradtext, uuid_inspect, systemd, otpuri, netstring and base91', async () => {
  const wf = new File([audio.encodeWav16(new Float32Array(800).fill(0.5), 1, 8000)], 'a.wav', {type: 'audio/wav'});
  const bc = await run('audio.bitcrush', wf, {bits: 4, holdFrames: 2});
  assert.ok(bc.blob.size > 44);
  const dl = await run('audio.delay', wf, {delayMs: 50, feedback: 20, mix: 50});
  assert.ok(dl.blob.size > 44);

  assert.match(await run('design.radius', '', {mode: 'Organic Blob'}), /42% 58% 70% 30%/);
  assert.match(await run('design.spacing', '', {mode: 'Geometric 1.5x', basePx: 8}), /--space-2:/);
  assert.match(await run('design.gradtext', 'Hello'), /background-clip: text;/);
  assert.match(await run('dev.uuid_inspect', '01937698-7c00-7000-8000-000000000001'), /Version: v7[\s\S]*Embedded v7 Timestamp/);
  assert.match(await run('dev.systemd', '', {mode: 'Generate hardened .service', user: 'appuser'}), /User=appuser[\s\S]*NoNewPrivileges=true/);

  const uri = await run('security.otpuri', 'GEZDGNBVGY3TQOJQ', {mode: 'Build otpauth:// URI', issuer: 'Toolveris', account: 'ada@test'});
  assert.match(uri, /^otpauth:\/\/totp\/Toolveris:ada%40test\?/);
  assert.match(await run('security.otpuri', uri, {mode: 'Parse otpauth:// URI'}), /Base32 secret length: 16 chars \(10 bytes\)/);

  const ns = await run('codec.netstring', 'hello ✓', {mode: 'Encode Netstring'});
  assert.equal(ns, '9:hello ✓,');
  assert.equal(await run('codec.netstring', ns, {mode: 'Decode Netstring'}), 'hello ✓');

  const b91 = await run('codec.base91', 'Toolveris basE91 test!', {mode: 'Encode'});
  assert.equal(await run('codec.base91', b91, {mode: 'Decode'}), 'Toolveris basE91 test!');
});

test('batch 12b: packagejson, tsconfig, transpose, jsondedup, securitytxt, preload, npv, distribution, resistor, iso_interval, doccomment and grep', async () => {
  assert.match(await run('dev.packagejson', '{"name":"app","version":"1.0.0","license":"MIT","dependencies":{"a":"*"}}'), /Unpinned or remote dependency spec "a": "\*"/);
  assert.match(await run('dev.tsconfig', '// comment\n{"compilerOptions":{"target":"ES2022","strict":false}}', {mode: 'Audit pasted tsconfig'}), /Enable "strict": true/);
  assert.equal(await run('data.transpose', 'a,b\n1,2', {mode: 'Comma-delimited (CSV)'}), 'a,1\nb,2');

  const deduped = JSON.parse(await run('data.jsondedup', '[{"id":2,"v":"b"},{"id":1,"v":"a"},{"id":2,"v":"new"}]', {keyField: 'id', mode: 'Keep last duplicate', sortOrder: 'Ascending'}));
  assert.deepEqual(deduped, [{id: 1, v: 'a'}, {id: 2, v: 'new'}]);

  assert.match(await run('web.securitytxt', 'Contact: mailto:sec@a.test\nExpires: 2027-01-01T00:00:00Z'), /RFC 9116 required fields present/);
  assert.match(await run('web.preload', '/app.css', {mode: 'preload', asType: 'auto'}), /as="style"[\s\S]*Link: <\/app\.css>; rel=preload; as=style/);
  assert.match(await run('math.npv', '-1000, 600, 600', {rate: 10}), /Net Present Value \(NPV\): 41\.32/);
  assert.match(await run('math.distribution', '', {mode: 'Normal Z-score & CDF', valA: 0}), /Cumulative P\(Z <= 0\) = 0\.500000/);
  assert.match(await run('eng.resistor', 'brown black red gold', {mode: '4-band color code → Ω'}), /Resistance: 1 kΩ \(1000 Ω\)[\s\S]*±5%/);
  assert.match(await run('time.iso_interval', 'P1DT2H30M', {mode: 'Parse ISO 8601 duration'}), /95,400 s/);
  assert.match(await run('text.doccomment', 'Hello Toolveris docs', {mode: 'JSDoc /** ... */', width: 40}), /\/\*\*\n \* Hello Toolveris docs\n \*\//);
  assert.match(await run('text.grep', 'ok 1\nerr 2\nok 3', {query: 'err', mode: 'Keep matches (contains)', lineNums: 'Show line #'}), /Matched 1 of 3[\s\S]*2: err 2/);
});

test('batch 13a: tile store zip, audio filter/sweep, css filters/clippath/focusring, uritemplate, makefile, mcf, htmltext and uuencode', async () => {
  const tz = b13a.packStoreZip([{name: 't1.txt', bytes: new TextEncoder().encode('hello')}, {name: 't2.txt', bytes: new TextEncoder().encode('world')}]);
  const tzReport = await run('archive.inspect', new File([tz], 'tiles.zip', {type: 'application/zip'}));
  assert.match(tzReport, /t1\.txt .* CRC OK[\s\S]*t2\.txt .* CRC OK/);

  const wf = new File([audio.encodeWav16(Float32Array.from({length: 4000}, (_, i) => Math.sin(i * 0.4) * 0.6), 1, 8000)], 'a.wav', {type: 'audio/wav'});
  const lp = await run('audio.filter', wf, {mode: 'Low-pass filter', cutoffHz: 400});
  assert.ok(lp.blob.size > 44);
  const sw = await run('audio.sweep', '', {mode: 'Logarithmic chirp', startHz: 100, endHz: 2000, duration: 0.5});
  const swp = audio.parseWavBytes(new Uint8Array(await sw.blob.arrayBuffer()));
  assert.equal(swp.frames, 22050);

  assert.match(await run('design.filters', '', {mode: 'filter', blur: 6, brightness: 110}), /filter: blur\(6px\) brightness\(110%\);/);
  assert.match(await run('design.clippath', '', {mode: 'Hexagon'}), /clip-path: polygon\(25% 5%/);
  assert.match(await run('design.focusring', '', {ringColor: '#315bdd', widthPx: 3, offsetPx: 2}), /outline: 3px solid rgb\(49, 91, 221\)/);

  assert.equal(await run('dev.uritemplate', 'https://example.com/u/{id}{?q,page}', {other: '{"id":"ada","q":"toolveris"}'}),
    'https://example.com/u/ada?q=toolveris');

  assert.match(await run('dev.makefile', 'clean:\n  rm -rf build'), /ERROR L2: Recipe line starts with spaces/);
  assert.match(await run('security.mcf', '$2b$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW'), /Format: bcrypt \(MCF\)[\s\S]*Cost factor: 2\^12/);
  assert.equal(await run('codec.htmltext', '<script>evil()</script><p>Hello <b>Toolveris &amp; Co</b>!</p><div>Line 2</div>'), 'Hello Toolveris & Co!\nLine 2');

  const uu = await run('codec.uuencode', 'Hello Unix 🌍', {mode: 'UUencode', filename: 'hi.txt'});
  assert.match(uu, /^begin 644 hi\.txt/);
  assert.equal(await run('codec.uuencode', uu, {mode: 'UUdecode'}), 'Hello Unix 🌍');
});

test('batch 13b: jsonmerge, csvfilter, xmljson, regexreplace, cachecontrol, viewport, vector, linsolve, kinematics, pace, titlecase and cut', async () => {
  const merged = JSON.parse(await run('dev.jsonmerge', '{"a":1,"b":{"x":1,"y":2}}', {other: '{"b":{"y":null,"z":3}}'}));
  assert.deepEqual(merged, {a: 1, b: {x: 1, z: 3}});

  assert.equal(await run('data.csvfilter', 'k,v\na,5\nb,20\nc,10', {col: 'v', mode: 'Greater than (>)', val: '6', sortDir: 'Descending'}), 'k,v\nb,20\nc,10');

  const x2j = JSON.parse(await run('data.xmljson', '<book id="9"><title>Rust</title></book>', {mode: 'XML to JSON'}));
  assert.deepEqual(x2j, {book: {'@attributes': {id: '9'}, title: 'Rust'}});
  assert.match(await run('data.xmljson', JSON.stringify(x2j), {mode: 'JSON to XML'}), /<book id="9">\s*<title>Rust<\/title>\s*<\/book>/);

  assert.equal(await run('dev.regexreplace', 'a-10 b-20', {pattern: '([a-z])-(\\d+)', replacement: '$1:$2', flags: 'g'}), 'a:10 b:20');
  assert.match(await run('web.cachecontrol', 'public, immutable', {mode: 'Inspect Cache-Control'}), /WARN: immutable/);
  assert.match(await run('web.viewport', '<meta name="viewport" content="width=device-width, user-scalable=no">', {mode: 'Audit viewport meta'}), /ERROR \(a11y\)/);

  assert.match(await run('math.vector', '1, 0, 0', {other: '0, 1, 0'}), /Dot product \(A · B\): 0\.000000[\s\S]*Cross product \(A × B\): <0, 0, 1>[\s\S]*Angle between A and B: 90\.0000°/);
  assert.equal(await run('math.linsolve', '2 1 5\n1 -1 1'), 'x = 2\ny = 1');
  assert.match(await run('eng.kinematics', '', {mode: 'SUVAT 1D motion (u, a, t)', u: 0, a: 10, t: 4}), /Final velocity .* 40\.0000[\s\S]*Displacement .* 80\.0000/);
  assert.match(await run('everyday.pace', '', {mode: '5K', hours: 0, minutes: 25, seconds: 0}), /Pace: 5:00 \/km[\s\S]*Speed: 12\.00 km\/h/);
  assert.equal(await run('text.titlecase', 'getting started with the API in practice', {mode: 'Title Case (AP / Chicago)'}), 'Getting Started with the API in Practice');
  assert.equal(await run('text.cut', 'alice:1001:/bin/zsh\nbob:1002:/bin/sh', {mode: 'Colon (:)', fieldNum: 3}), '/bin/zsh\n/bin/sh');
});

test('batch 14 audio keeps frame count and applies channel gains', async () => {
  const file = new File([audio.encodeWav16(new Float32Array(1600).fill(0.5),1,8000)],'tone.wav');
  const decode = async (id,options) => audio.parseWavBytes(new Uint8Array(await (await run(id,file,options)).blob.arrayBuffer()));
  const left = await decode('audio.pan',{pan:-100});
  assert.equal(left.frames,1600);
  assert.equal(left.channels,2);
  assert.ok(Math.abs(left.samples[0]-0.5)<0.001 && left.samples[1]===0);
  const pulse = await decode('audio.tremolo',{mode:'Square LFO',rateHz:5,depth:100});
  assert.ok(pulse.samples[0]>0.49 && pulse.samples[1000]===0);
  await assert.rejects(run('audio.pan',{size:25165825}),/24 MiB/);
  await assert.rejects(run('audio.tremolo',file,{depth:0}),/Tremolo depth/);
});

test('batch 14 design and developer transforms preserve user data', async () => {
  assert.match(await run('design.scrollbar','',{widthPx:12}),/width: 12px/);
  assert.match(await run('design.skeleton','',{mode:'Avatar circle'}),/skeleton-avatar/);
  assert.match(await run('design.tokens','{"theme":{"accent":{"$value":"#abc"}}}'),/--theme-accent: #abc/);
  assert.match(await run('dev.glob','src/**/item?.{js,ts}',{other:'src/item1.ts\nsrc/a/item2.js\nsrc/item.png'}),/Matched: 2 \/ 3/);
  assert.match(await run('dev.ddl2ts','CREATE TABLE notes (id INT NOT NULL);'),/id: number/);
  assert.match(await run('dev.mdtoc','# One\n## Two'),/\[Two\]\(#two\)/);
  assert.match(await run('dev.notices','[{"name":"sample","license":"MIT"}]'),/MIT/);
  await assert.rejects(run('dev.jsonpaths','['.repeat(129)+'0'+']'.repeat(129)),/128 levels/);
  await assert.rejects(run('dev.jsonpaths',JSON.stringify({['x'.repeat(1024)]:1})),/1024 characters/);
  assert.match(await run('dev.jsonpaths','{"a":[true]}'),/a\[0\]/);
});

test('batch 14 codecs round trip and reject malformed data', async () => {
  const text = '🌎 | 你好';
  const dump = await run('codec.hexdump',text);
  assert.equal(await run('codec.hexdump',dump,{mode:'Hex dump → UTF-8 text'}),text);
  await assert.rejects(run('codec.hexdump','41 zz',{mode:'Hex dump → UTF-8 text'}),/Unrecognized/);
  const encoded = await run('codec.polyline','38.5,-120.2\n40.7,-120.95',{mode:'Encode Coords → Polyline'});
  assert.equal(encoded,'_p~iF~ps|U_ulLnnqC');
  assert.match(await run('codec.polyline',encoded),/40.7, -120.95/);
  await assert.rejects(run('codec.polyline','_'),/Truncated/);
});

test('batch 14 tabular data and network calculations', async () => {
  assert.match(await run('data.csvprofile','item,price\n"a,b",2\nb,4'),/mean=3, median=3/);
  await assert.rejects(run('data.csvprofile','x,y\n1'),/row width/);
  assert.equal(await run('data.ndjsonfilter','{"x":1}\n{"x":2}',{field:'x',val:'2'}),'{"x":2}');
  assert.match(await run('web.mime','woff2'),/font\/woff2/);
  assert.match(await run('web.permissions','',{camera:'Self only (self)'}),/camera=\(self\)/);
  assert.match(await run('net.cidr_merge','10.0.0.0/8 10.1.0.0/16 10.2.0.0/16'),/Overlaps detected \(2\)/);
  assert.match(await run('net.cidr_merge','0.0.0.0/1 128.0.0.0/1'),/0\.0\.0\.0\/0$/);
});

test('batch 14 distances, sequences, runtime, settlements and framing', async () => {
  assert.match(await run('math.haversine','0,0\n0,1'),/111.1951 km/);
  assert.match(await run('math.sequences','',{a1:1,step:1,n:5}),/Sum S_5: 15/);
  assert.match(await run('eng.battery','',{mah:999,loadMa:1000,eff:100}),/1h 0m/);
  const split = await run('everyday.splitbill','A: 10\nB: 0\nC: 0');
  assert.match(split,/share 3.34/);
  assert.equal(split.match(/pays A: 3.33/g).length,2);
  await assert.rejects(run('everyday.splitbill','A: 1\nA: 2'),/distinct/);
  assert.match(await run('text.box','Hi'),/│ Hi │/);
  await assert.rejects(run('text.box','a'.repeat(5000)+'\n'.repeat(5000)),/2 MiB/);
});

import photos from '../src/photo.js';
import sheets from '../src/print.js';

test('photo workflows reject invalid files and enforce opacity boundaries',async()=>{
  for (const id of Object.keys(photos.handlers)) await assert.rejects(run(id,{size:12582913}),/12 MiB/);
  const data=new Uint8ClampedArray(4*4*3);
  data[3]=1; data[4*5+3]=2; data[4*10+3]=255;
  assert.deepEqual(photos.bounds(data,4,3,1),[1,1,2,2]);
  assert.deepEqual(photos.bounds(data,4,3,254),[2,2,1,1]);
  assert.throws(()=>photos.bounds(new Uint8ClampedArray(4),1,1,0),/No pixels/);
});

test('key and splash respect tolerance and retain partial alpha',async()=>{
  const source=[225,230,230,123,255,0,0,120];
  const key=new Uint8ClampedArray(source), splash=key.slice();
  await photos.pixels('key',key,2,1,{});
  assert.deepEqual([...key],[225,230,230,0,255,0,0,120]);
  await photos.pixels('splash',splash,2,1,{});
  assert.deepEqual([...splash],[225,230,230,123,54,54,54,120]);
  await assert.rejects(photos.pixels('key',key,2,1,{tolerance:NaN}),/whole number/);
});

test('levels, gray world balance and diffusion preserve alpha',async()=>{
  const levels=new Uint8ClampedArray([20,100,10,255,40,100,20,255,255,255,255,0]);
  await photos.pixels('levels',levels,3,1,{});
  assert.deepEqual([...levels],[0,100,0,255,255,100,255,255,255,255,255,0]);
  const cast=new Uint8ClampedArray([100,150,50,128]);
  await photos.pixels('balance',cast,1,1,{});
  assert.deepEqual([...cast],[100,100,100,128]);
  const gray=new Uint8ClampedArray([100,100,100,255,100,100,100,255]);
  await photos.pixels('dither',gray,2,1,{});
  assert.deepEqual([...gray],[0,0,0,255,255,255,255,255]);
});

test('median eliminates a single impulse and yields to cancellation',async()=>{
  const dots=new Uint8ClampedArray(36).fill(255);
  dots.fill(0,16,19);
  await photos.pixels('median',dots,3,3,{});
  assert.ok(dots.every(v=>v===255));
  await assert.rejects(photos.pixels('median',new Uint8ClampedArray(516),1,129,{check(){throw Error('Canceled');}}),/Canceled/);
});

test('monthly calendars handle both week starts and century leap rules',()=>{
  assert.equal(sheets.monthGrid('2024-02',false).offset,3);
  assert.equal(sheets.monthGrid('2024-02',true).offset,4);
  assert.equal(sheets.monthGrid('2000-02',true).days,29);
  assert.equal(sheets.monthGrid('2100-02',true).days,28);
  assert.throws(()=>sheets.monthGrid('2026-13'),/YYYY-MM/);
});

test('print sheets validate row shape, page limits and image selections',async()=>{
  assert.deepEqual(sheets.rowsFor('labels','Name | Address\r\nBox 2'),[['Name','Address'],['Box 2']]);
  assert.deepEqual(sheets.rowsFor('cards','One | Two'),[['One','Two']]);
  await assert.rejects(run('pdf.cards','Missing answer |'),/entry 1/);
  await assert.rejects(run('pdf.labels','a|b|c|d|e'),/entry 1/);
  await assert.rejects(run('pdf.checklist','Task\n'.repeat(241)),/240/);
  await assert.rejects(run('pdf.proof',Array(13).fill({size:1})),/12 images/);
  await assert.rejects(run('pdf.poster',null,{span:4}),/span/);
  assert.deepEqual(sheets.posterGrid(200,100,100,100,2),{cols:2,rows:1,scale:1});
});

import pageTools from '../src/pdf-pages.js';
import {deflateSync} from 'node:zlib';

function staticPdf(packed=false,extra='') {
  let file='%PDF-1.7\n';
  const offsets=[0];
  function add(n,s) {
    offsets[n]=file.length;
    file+=n+' 0 obj\n'+s+'\nendobj\n';
  }
  const stream=(d,data)=>'<< '+d+' /Length '+data.length+' >>\nstream\n'+data+'\nendstream';
  add(1,'<< /Type /Catalog /Pages 2 0 R '+extra+' >>');
  add(2,'<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] /Rotate 90 /MediaBox [0 0 400 600] /Resources << >> >>');
  const page=n=>'<< /Type /Page /Parent 2 0 R /Contents '+n+' 0 R >>';
  if (!packed) {
    add(3,page(5));add(4,page(6));
  }
  add(5,stream('','% alpha endstream (ref) 2 0 R\n'));
  add(6,stream('','% beta\n'));
  if (packed) {
    const header='3 0 4 '+(page(5).length+1)+' ';
    const zip=s=>deflateSync(Buffer.from(s,'latin1')).toString('latin1');
    add(7,stream('/Type /ObjStm /N 2 /First '+header.length+' /Filter /FlateDecode',zip(header+page(5)+' '+page(6))));
    offsets[8]=file.length;
    const raw=Buffer.alloc(9*6);
    for (let i=1;i<=8;i++) {
      const compressed=i===3 || i===4;
      raw[i*6]=compressed?2:1;
      raw.writeUInt32BE(compressed?7:offsets[i],i*6+1);
      raw[i*6+5]=i===4?1:0;
    }
    add(8,stream('/Type /XRef /Size 9 /Root 1 0 R /W [1 4 1] /Filter /FlateDecode',zip(raw.toString('latin1'))));
    file+='startxref\n'+offsets[8];
  } else {
    const at=file.length;
    file+='xref\n0 7\n0000000000 65535 f \n';
    for (const off of offsets.slice(1)) file+=String(off).padStart(10,'0')+' 00000 n \n';
    file+='trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n'+at;
  }
  return new File([Buffer.from(file+'\n%%EOF\n','latin1')],'source.pdf');
}

const readPages=async blob=>pageTools.parse(new Uint8Array(await blob.arrayBuffer()));
test('page ranges preserve order and bound output',()=>{
  assert.deepEqual(pageTools.select('3-1, 2',3),[2,1,0,1]);
  for (const bad of ['0','1,,2','-1','2-4','2.0','1-99999999','']) assert.throws(()=>pageTools.select(bad,3));
  assert.throws(()=>pageTools.select('1-200,1',200),/200/);
});

test('classic and packed PDF objects preserve inherited page attributes and stream bytes',async()=>{
  for (const packed of [false,true]) {
    const source=staticPdf(packed);
    const {blob}=await run('pdf.extract',source,{pageRange:'1,1'});
    const pages=await readPages(blob);
    assert.deepEqual(pages.map(p=>p.angle),[90,90]);
    assert.deepEqual(pages[0].media,[0,0,400,600]);
    const text=await blob.text();
    assert.ok(text.includes('% alpha endstream (ref) 2 0 R') && !text.includes('beta'));
    const excluded=await run('pdf.extract',source,{pageRange:'1',action:'Exclude'});
    assert.ok(!(await excluded.blob.text()).includes('alpha'));
  }
});

test('PDF merge interleaves sources, split produces checked ZIP, rotation is relative',async()=>{
  const f=staticPdf(), r=await run('pdf.rotate',f,{pageRange:'2',turn:270});
  assert.deepEqual((await readPages(r.blob)).map(p=>p.angle),[90,0]);
  const m=await run('pdf.merge',[new File([r.blob],'a.pdf'),staticPdf(true)],{layout:'Interleave'});
  assert.deepEqual((await readPages(m.blob)).map(p=>p.angle),[90,90,0,90]);
  const zip=await run('pdf.split',m.blob,{groupSize:3});
  const report=await run('archive.inspect',new File([zip.blob],'parts.zip'));
  assert.equal((report.match(/CRC OK/g)||[]).length,2);
  assert.match(report,/pages-004-004.pdf/);
});

test('PDF crop, insert, report and numbering create separate copies',async()=>{
  const f=staticPdf(true);
  const cropped=await readPages((await run('pdf.crop',f,{inset:10,pageRange:'1'})).blob);
  assert.deepEqual(cropped.map(p=>p.crop),[[10,10,390,590],[0,0,400,600]]);
  const inserted=await readPages((await run('pdf.blank',f,{insertAfter:1})).blob);
  assert.deepEqual(inserted.map(p=>p.streams.length),[1,0,1]);
  assert.match(await (await run('pdf.inspect',f)).blob.text(),/Page 2 · 400 × 600 pt · 90°/);
  const stamped=await readPages((await run('pdf.number',f)).blob);
  assert.equal(stamped[0].streams.length,3);
  assert.equal((await readPages(f))[0].streams.length,1);
});

test('reject unsupported PDFs, invalid operations and invalid sizes before output',async()=>{
  const f=staticPdf();
  await assert.rejects(run('pdf.inspect',new Blob(['%PDF-1.7\ntruncated'])),/unsupported/);
  await assert.rejects(run('pdf.inspect',staticPdf(false,'/AcroForm << >>')),/Forms/);
  await assert.rejects(run('pdf.inspect',new Blob([(await f.text()).replace('trailer\n<<','trailer\n<< /Encrypt 7 0 R')])),/Encrypted/);
  await assert.rejects(run('pdf.merge',[f]),/2 to 12/);
  await assert.rejects(run('pdf.split',f,{groupSize:2}),/group size/);
  await assert.rejects(run('pdf.rotate',f,{turn:45}),/quarter/);
  await assert.rejects(run('pdf.crop',f,{inset:200}),/inset/);
  await assert.rejects(run('pdf.blank',f,{insertAfter:3}),/insertion/);
  await assert.rejects(run('pdf.number',f,{firstNumber:-1}),/numbering/);
  await assert.rejects(run('pdf.extract',f,{action:'Exclude',pageRange:'all'}),/at least one/);
  await assert.rejects(run('pdf.inspect',{size:16777217}),/16 MiB/);
});

test('custom PDF split points take precedence and reject duplicate or unordered cuts',async()=>{
  const f=staticPdf();
  const {blob}=await run('pdf.merge',[f,f,f]);
  const zip=await run('pdf.split',blob,{splitAfter:'1, 4',groupSize:2});
  const report=await run('archive.inspect',new File([zip.blob],'parts.zip'));
  for (const part of ['001-001','002-004','005-006']) assert.ok(report.includes('pages-'+part+'.pdf'));
  for (const splitAfter of ['2,2','4,3','0','6','1,']) await assert.rejects(run('pdf.split',blob,{splitAfter}),/increasing/);
});

test('batch 15a: dev.jsonstring, csvcolumns, htmlformat, gitref, urlclean, docker2compose, composeaudit, logparse, placeholder, escape, cipher, pipeline', async () => {
  const esc = await run('dev.jsonstring', 'Line 1\n"quote"');
  assert.equal(esc, '"Line 1\\n\\"quote\\""');
  assert.equal(await run('dev.jsonstring', esc, {mode: 'Unstringify (Decode JSON string → raw text)'}), 'Line 1\n"quote"');
  await assert.rejects(run('dev.jsonstring', '123', {mode: 'Unstringify (Decode JSON string → raw text)'}), /JSON string/);

  assert.equal(await run('data.csvcolumns', 'a,b\n1,2', {columns: '2, 1, env=prod'}), 'b,a,env\n2,1,prod');
  const minHtml = await run('dev.htmlformat', '<div> <p>hi</p> <pre>keep  spaces</pre> </div>', {mode: 'Minify HTML'});
  assert.equal(minHtml, '<div><p>hi</p><pre>keep  spaces</pre></div>');
  assert.match(await run('dev.gitref', 'bisect', {mode: 'Read-only / Safe only'}), /git bisect start/);
  const cleaned = await run('web.urlclean', 'https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexample.com%2Fdocs%3Futm_source%3Dmail%26id%3D9');
  assert.match(cleaned, /^https:\/\/example\.com\/docs\?id=9/m);
  const yaml = await run('dev.docker2compose', 'docker run -d --name api -p 8080:80 -e MODE=prod nginx:alpine');
  assert.match(yaml, /container_name: api[\s\S]*8080:80/);
  assert.match(await run('dev.composeaudit', 'services:\n  a:\n    image: alpine:latest\n    privileged: true'), /HIGH L4: privileged: true/);
  assert.match(await run('dev.logparse', '{"level":"error","msg":"Timeout 99"}\n{"level":"info","msg":"Ready"}'), /ERROR=1, INFO=1[\s\S]*Timeout #/);
  assert.match(await run('design.placeholder', '', {width: 200, height: 100, label: 'Hero'}), /viewBox="0 0 200 100"[\s\S]*>Hero</);
  assert.equal(await run('codec.escape', 'a\nb', {mode: 'Unescape string literal'}), 'a\nb');
  assert.equal(await run('codec.escape', await run('codec.escape', 'a\nb"c'), {mode: 'Unescape string literal'}), 'a\nb"c');
  assert.equal(await run('codec.cipher', 'Hello', {mode: 'Caesar cipher', shift: 3}), 'Khoor');
  assert.equal(await run('codec.cipher', 'Abc', {mode: 'Atbash (A ↔ Z)'}), 'Zyx');
  const pipe = await run('codec.pipeline', '  Hi  ', {recipe: 'trim, uppercase, base64_encode', mode: 'Final output only'});
  assert.equal(pipe, 'SEk=');
});

test('batch 15b: filebase64, compress, strings, bulkrename, duplicates, tar, legacyhash, sha3, encrypt, basicauth, secretbox, wifiqr', async () => {
  const f1 = new File([Buffer.from('hello world')], 'a-1.txt', {type: 'text/plain'});
  const f2 = new File([Buffer.from('hello world')], 'b-2.txt', {type: 'text/plain'});
  const b64Out = await run('codec.filebase64', f1);
  assert.match(b64Out, /data:text\/plain;base64,aGVsbG8gd29ybGQ=/);
  const backBlob = await run('codec.filebase64', '', {mode: 'Base64 / Data URI → Download file', payload: 'data:text/plain;base64,aGVsbG8gd29ybGQ='});
  assert.equal(await backBlob.blob.text(), 'hello world');

  const gz = await run('codec.compress', 'Toolveris compress test '.repeat(5));
  const gzPayload = gz.split('\n\n')[1];
  assert.equal(await run('codec.compress', gzPayload, {mode: 'GZip decompress (Base64)'}), 'Toolveris compress test '.repeat(5));

  assert.match(await run('files.strings', f1, {minLen: 4}), /0x000000: hello world/);
  assert.match(await run('files.bulkrename', [f1, f2], {find: 'a-', replace: 'x-'}), /x-1\.txt/);
  assert.match(await run('files.duplicates', [f1, f2]), /Exact duplicate groups: 1/);

  const tgz = await run('archive.tar', [f1, f2], {mode: 'Create .tar.gz archive'});
  const tarReport = await run('archive.tar', new File([tgz.blob], 'archive.tar.gz'), {mode: 'Inspect .tar / .tar.gz archive'});
  assert.match(tarReport, /a-1\.txt[\s\S]*b-2\.txt/);

  assert.match(await run('security.legacyhash', 'abc'), /900150983cd24fb0d6963f7d28e17f72/);
  assert.equal(await run('security.sha3', '', {mode: 'SHA3-256'}), 'a7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a');

  const enc = await run('files.encrypt', f1, {passphrase: 'pass-123'});
  const dec = await run('files.encrypt', new File([enc.blob], enc.name), {mode: 'Decrypt .tve file → Original', passphrase: 'pass-123'});
  assert.equal(await dec.blob.text(), 'hello world');
  await assert.rejects(run('files.encrypt', new File([enc.blob], enc.name), {mode: 'Decrypt .tve file → Original', passphrase: 'wrong'}), /wrong passphrase/);

  const auth = await run('security.basicauth', '', {username: 'ada', password: 'secret'});
  assert.match(auth, /Basic YWRhOnNlY3JldA==/);
  assert.match(await run('security.basicauth', 'Authorization: Basic YWRhOnNlY3JldA==', {mode: 'Decode header'}), /Username: ada/);

  const sealed = await run('security.secretbox', 'top secret', {passphrase: 'vault-pass', label: 'k1'});
  assert.match(await run('security.secretbox', sealed, {mode: 'Unseal encrypted note', passphrase: 'vault-pass'}), /top secret/);
  const wqr = await run('design.wifiqr', '', {ssid: 'Office;Net', wifiPass: 'p:a,ss', security: 'WPA'});
  assert.ok(wqr.matrixSize >= 21);
  assert.ok(wqr.details.some(d => d.includes('WIFI:T:WPA;S:Office\\;Net;')));
});

test('batch 15c: text lines, lorem, numeronym, fancy, emoji, phone, emaillist and net ip tools', async () => {
  assert.equal(await run('text.lines', 'a\nb', {prefix: '- ', suffix: '!'}), '- a!\n- b!');
  assert.equal((await run('text.lorem', '', {mode: 'Words', count: 5})).split(/\s+/).length, 5);
  assert.match(await run('text.numeronym', 'internationalization\nkubernetes'), /i18n[\s\S]*k8s/);
  assert.equal(await run('text.fancy', await run('text.fancy', 'Tool1', {mode: 'Mathematical Bold'}), {mode: 'Normalize styled Unicode → ASCII'}), 'Tool1');
  assert.match(await run('text.emoji', 'check', {mode: 'Search offline emoji & symbol catalog'}), /U\+2705/);
  assert.match(await run('text.phone', '+92 300 1234567'), /tel:\+923001234567 \| Country: Pakistan/);
  assert.equal((await run('text.emaillist', 'A.B+tag@gmail.com, ab@gmail.com; bad@')).split('\n')[2], 'ab@gmail.com');
  assert.match(await run('net.iprange', '192.168.1.0 - 192.168.1.3'), /192\.168\.1\.0\/30/);
  assert.match(await run('net.ipconvert', '192.0.2.1'), /3221225985[\s\S]*0xc0000201/);
  assert.match(await run('net.ipv6ula', '00:1a:2b:3c:4d:5e', {mode: 'MAC → Modified EUI-64 Link-Local'}), /fe80::021a:2bff:fe3c:4d5e/);
  assert.match(await run('net.ipclassify', '10.0.0.1 100.64.0.5 2001:db8::1'), /RFC 1918[\s\S]*CGNAT[\s\S]*Documentation/);
  assert.match(await run('net.ports', '5432'), /PostgreSQL/);
});

test('batch 15d & 15e: media errors, htmltable, numwords, age, round, gpa, materials, cagr, fuel, hosts, pathinspect, keycode, browsercaps, sqlparams, mdstrip', async () => {
  for (const id of ['image.alphacheck','image.colorswap','image.tonemap','image.sharpen','image.roundcorners','image.idphoto','image.cvdsim']) {
    await assert.rejects(run(id, {size: 12582913}), /12 MiB/);
  }
  await assert.rejects(run('image.gif', []), /2 to 12/);
  await assert.rejects(run('image.textcard', ''), /Enter text/);
  const wav = new File([audio.encodeWav16(Float32Array.from({length: 1600}, (_, i) => Math.sin(i * 0.2) * 0.4), 1, 8000)], 'a.wav', {type: 'audio/wav'});
  const eqOut = await run('audio.eq', wav, {mode: 'Bass Boost'});
  assert.equal(audio.parseWavBytes(new Uint8Array(await eqOut.blob.arrayBuffer())).frames, 1600);

  assert.match(await run('data.htmltable', '<table><tr><th>K</th><th>V</th></tr><tr><td>x</td><td>1</td></tr></table>'), /\| K \| V \|/);
  assert.equal(await run('math.numwords', '42195'), 'forty-two thousand one hundred ninety-five');
  assert.equal(await run('math.numwords', 'minus two hundred and five', {mode: 'English words → Number'}), '-205');
  assert.match(await run('time.age', '2000-02-29', {targetDate: '2024-02-29'}), /24 years, 0 months, 0 days/);
  assert.equal(await run('math.round', '2.5, 3.5', {decimals: 0}), '2.5 → 2\n3.5 → 4');
  assert.match(await run('everyday.gpa', 'Math: 4, A\nArt: 2, B'), /3\.667 \/ 4\.000/);
  assert.match(await run('everyday.materials', '', {mode: 'Flooring Tile (cm)', length: 3, width: 2, tileCm: 50, waste: 0}), /24 tiles/);
  assert.match(await run('business.cagr', '', {startVal: 100, endVal: 400, years: 2}), /100\.0000% per year/);
  assert.match(await run('everyday.fuel', '', {mode: 'Convert economy (L/100km / MPG)', economy: 10, econUnit: 'L/100km'}), /US MPG:\s+23\.52/);
  assert.match(await run('net.hosts', '127.0.0.1 a.test\n127.0.0.2 a.test'), /CONFLICT L2/);
  assert.match(await run('dev.pathinspect', '/usr/bin:.:/usr/bin'), /HIGH \(#2\)[\s\S]*\/usr\/bin$/);
  assert.match(await run('dev.keycode', 'Enter'), /keyCode \/ which: 13/);
  assert.match(await run('web.browsercaps', ''), /WebCrypto Subtle: Available/);
  assert.equal((await run('dev.sqlparams', 'SELECT * FROM u WHERE id=$1 AND name=$2', {other: '[42, "O\'Reilly"]'})).split('\n')[1], "SELECT * FROM u WHERE id=42 AND name='O''Reilly'");
  assert.equal(await run('text.mdstrip', '# Title\nSee [Toolveris](https://example.com) and **bold**.'), 'Title\nSee Toolveris and bold.');
});
