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
  assert.equal(registry.length, 36);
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
  for (const id of Object.keys(engines).filter(id => id.startsWith('image.') && id !== 'image.contact')) {
    await assert.rejects(run(id, new Blob([pngExif.subarray(0, 33)])), /Incomplete/);
    await assert.rejects(run(id, new Blob([animatedPng])), /Animated PNG/);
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
