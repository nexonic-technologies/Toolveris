import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engines, fitImage, processTool as run} from '../src/engines.js';

test('resize fits both axes without upscaling and rejects unsafe inputs',async () => {
  assert.deepEqual(fitImage(4000,3000,1200,1200),[1200,900]);
  assert.deepEqual(fitImage(3,7,1200,1200),[3,7]);
  assert.deepEqual(fitImage(1,8000,1,1),[1,1]);
  for (const w of [0,-1,1.1,NaN,8193]) assert.throws(() => fitImage(4,3,w,2));
  assert.throws(() => fitImage(4000,3001,100,100),/megapixels/);
  await assert.rejects(run('image.resize',{size:12582913}),/12 MiB/);
  await assert.rejects(run('image.resize',new Blob(['bad'])),/valid PNG/);
});

test('registry covers each engine once', () => {
  const registry = JSON.parse(readFileSync('docs/registry/tools.json'));
  assert.deepEqual(registry.map(t => t.id).sort(), Object.keys(engines).sort());
  for (const t of registry) {
    assert.ok(t.limitations && t.input_schema && t.output_schema);
    assert.equal(t.connectivity,'offline');
  }
});
test('JSON retains repeated keys, escaped punctuation and exact numbers', async () => {
  const text = '{"a":90071992547409931234,"a":[1e-07,"a,\\" b",{}]}';
  const pretty = await run('data.format',text);
  assert.match(pretty,/\n  "a": 90071992547409931234,/);
  assert.equal(await run('data.format',pretty,{mode:'Compact'}),text);
  await assert.rejects(run('data.format','{]'),SyntaxError);
  await assert.rejects(run('data.format','['.repeat(129)+']'.repeat(129)),/depth/);
});
test('literal replacement and expansion limit', async () => {
  assert.equal(await run('text.replace','..x',{find:'.',replacement:'$&'}),'$&$&x');
  await assert.rejects(run('text.replace','a',{find:''}),/find/);
  await assert.rejects(run('text.replace','a'.repeat(200000),{find:'a',replacement:'x'.repeat(20)}),/2 MiB/);
});
test('counts graphemes independently of UTF-8 bytes', async () => {
  assert.equal(await run('text.stats','Hi\n👋🏽'),'Words: 1\nCharacters: 4\nLines: 2\nUTF-8 bytes: 11');
  assert.match(await run('text.stats',''),/Lines: 0/);
});
test('case expansion and lowercasing', async () => {
  assert.equal(await run('text.case','straße'),'STRASSE');
  assert.equal(await run('text.case','ABC',{mode:'Lowercase'}),'abc');
});
for (const id of ['codec.url','codec.base64']) {
  test(id + ' multilingual round trip and invalid data', async () => {
    const text = '\uFEFFمرحبا 🎨 +%/';
    const decode = s => run(id,s,{mode:'Decode'});
    assert.equal(await decode(await run(id,text)),text);
    await assert.rejects(decode('%!'));
    if (id === 'codec.base64') await assert.rejects(decode('/w=='));
    else assert.equal(await decode('a+b'),'a+b');
  });
}
test('SHA-256 known vector and algorithm validation',async () => {
  assert.equal(await run('security.digest','abc',{mode:'SHA-256'}),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  await assert.rejects(run('security.digest','abc',{mode:'invalid'}));
});
test('contrast uses unrounded WCAG thresholds',async () => {
  const contrast = color => run('design.contrast',color,{background:'#ffffff'});
  assert.match(await contrast('#000000'),/^21.00:1\nNormal text: AAA/);
  assert.match(await contrast('#777777'),/Normal text: Below AA\nLarge text: AA/);
  await assert.rejects(contrast('none'));
});
test('reject invalid IDs and enforce byte limits', async () => {
  await assert.rejects(run('constructor',''),/Unknown/);
  assert.equal((await run('text.case','a'.repeat(262144))).length,262144);
  await assert.rejects(run('text.case','é'.repeat(131073)),/256 KiB/);
});

test('image batch limits reject before decoding', async () => {
  for (const id of ['image.contact','pdf.images']) {
    await assert.rejects(run(id,[]),/1 to 12/);
    await assert.rejects(run(id,Array(13).fill({size:1})),/1 to 12/);
    await assert.rejects(run(id,Array(5).fill({size:12*1024*1024})),/48 MiB/);
  }
});

test('PDF text limits apply before page allocation', async () => {
  await assert.rejects(run('pdf.text','   '),/Enter text/);
  await assert.rejects(run('pdf.text','x'.repeat(16001)),/16,000/);
  await assert.rejects(run('pdf.images','bad'),/list of PNGs/);
});

test('static PNG tools reject truncated and animated data before rendering',async () => {
  const bytes = Buffer.alloc(45);
  Buffer.from('89504e470d0a1a0a0000000d494844520000000100000001','hex').copy(bytes);
  for (const id of Object.keys(engines).filter(id=>id.startsWith('image.') && id!=='image.contact')) {
    await assert.rejects(run(id,new Blob([bytes.subarray(0,33)])),/Incomplete/);
    bytes.write('acTL',37);
    await assert.rejects(run(id,new Blob([bytes])),/Animated/);
  }
});
