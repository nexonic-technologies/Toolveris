import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engines, fitImage, inspectImageBytes, processTool as run} from '../src/engines.js';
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
  assert.equal(registry.length, 104);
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
  for (const id of Object.keys(engines).filter(id=>id.startsWith('image.') && id!=='image.contact')) {
    const opts = id === 'image.watermark' ? {text: 'x'} : {};
    await assert.rejects(run(id, new Blob([pngExif.subarray(0, 33)]), opts), /Incomplete/);
    await assert.rejects(run(id, new Blob([animatedPng]), opts), /Animated PNG/);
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
