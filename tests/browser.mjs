import pageTools from '../src/pdf-pages.js';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,existsSync,copyFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {inspectImageBytes, processTool} from '../src/engines.js';

const profile = mkdtempSync(resolve('build/browser-'));
const chrome = process.env.CHROME_BIN || (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const child = spawn(chrome, ['--headless','--no-first-run','--disable-background-networking',
  '--user-data-dir='+profile,'--remote-debugging-pipe','about:blank'],
  {stdio:['ignore','ignore','ignore','pipe','pipe']});
const pending = new Map(), errors = [];
let sequence = 0, buffer = '', sessionId;
child.stdio[4].setEncoding('utf8').on('data', chunk => {
  buffer += chunk;
  while (buffer.includes('\0')) {
    const end = buffer.indexOf('\0');
    const event = JSON.parse(buffer.slice(0,end));
    buffer = buffer.slice(end+1);
    if (event.id) {
      pending.get(event.id)(event);
      pending.delete(event.id);
    }
    if (event.method === 'Runtime.exceptionThrown') errors.push(event.params.exceptionDetails.text);
    if (event.method === 'Network.requestWillBeSent' && /^https?:/.test(event.params.request.url)) errors.push('Unexpected network request');
  }
});
function send(method,params={}) {
  return new Promise((done,fail) => {
    const id = ++sequence;
    pending.set(id, msg => msg.error ? fail(Error(msg.error.message)) : done(msg.result));
    child.stdio[3].write(JSON.stringify({method,params,id,sessionId})+'\0');
  });
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
const waitForFile = async path => {
  for (let n=0;n<100;n++) {
    if (existsSync(path)) {
      const data = readFileSync(path);
      if (data.length > 0) return data;
    }
    await new Promise(done => setTimeout(done,50));
  }
  assert.ok(existsSync(path), 'Missing download: ' + path);
  return readFileSync(path);
};
const timeout = setTimeout(() => child.kill(), 240000);
try {
  const {targetId} = await send('Target.createTarget',{url:'about:blank'});
  ({sessionId} = await send('Target.attachToTarget',{targetId,flatten:true}));
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  const url = pathToFileURL(resolve('build/Toolveris.html')).href;
  for (const width of [1280,375]) {
    const folder = mkdtempSync(resolve(profile,'output-'));
    await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:folder});
    await send('Emulation.setDeviceMetricsOverride',{width,height:820,deviceScaleFactor:1,mobile:width<500});
    await send('Page.navigate',{url:url+'?width='+width});
    for (let n=0;n<100;n++) {
      if (await evaluate('location.search === "?width='+width+'" && document.querySelectorAll(".open").length === 356')) break;
      await new Promise(done => setTimeout(done,50));
    }
    assert.equal(await evaluate('document.querySelectorAll(".open").length'),356);
    const check1 = await evaluate('('+smoke.toString()+')()');
    assert.equal(check1,274);
    await send('Page.navigate',{url:url+'?width='+width+'&phase=media'});
    for (let n=0;n<100;n++) {
      if (await evaluate('location.search === "?width='+width+'&phase=media" && document.querySelectorAll(".open").length === 356')) break;
      await new Promise(done => setTimeout(done,50));
    }
    const check2 = await evaluate('('+smokeMedia.toString()+')()');
    assert.equal(check2,14);
    await send('Page.navigate',{url:url+'?width='+width+'&phase=extra'});
    for (let n=0;n<100;n++) {
      if (await evaluate('location.search === "?width='+width+'&phase=extra" && document.querySelectorAll(".open").length === 356')) break;
      await new Promise(done => setTimeout(done,50));
    }
    const check3 = await evaluate('('+smokeExtra.toString()+')()');
    assert.equal(check3,8);
    await send('Page.navigate',{url:url+'?width='+width+'&phase=extra2'});
    for (let n=0;n<100;n++) {
      if (await evaluate('location.search === "?width='+width+'&phase=extra2" && document.querySelectorAll(".open").length === 356')) break;
      await new Promise(done => setTimeout(done,50));
    }
    const check4 = await evaluate('('+smokeExtra2.toString()+')()');
    assert.equal(check4,9);
    await send('Page.navigate',{url:url+'?width='+width+'&phase=extra3'});
    for (let n=0;n<100;n++) {
      if (await evaluate('location.search === "?width='+width+'&phase=extra3" && document.querySelectorAll(".open").length === 356')) break;
      await new Promise(done => setTimeout(done,50));
    }
    const check5 = await evaluate('('+smokeExtra3.toString()+')()');
    assert.equal(check5,8);
    await send('Page.navigate',{url:url+'?width='+width+'&phase=extra4'});
    for (let n=0;n<100;n++) {
      if (await evaluate('location.search === "?width='+width+'&phase=extra4" && document.querySelectorAll(".open").length === 356')) break;
      await new Promise(done => setTimeout(done,50));
    }
    const check6 = await evaluate('('+smokeExtra4.toString()+')()');
    assert.equal(check6,8);
    for (const [phase,count] of [['photo',10],['print',6]]) {
      const query='?width='+width+'&phase='+phase;
      await send('Page.navigate',{url:url+query});
      for (let n=0;n<100;n++) {
        if (await evaluate('location.search === "'+query+'" && document.querySelectorAll(".open").length === 356')) break;
        await new Promise(done => setTimeout(done,50));
      }
      assert.equal(await evaluate('('+smokeExtra4.toString()+')("'+phase+'")'),count);
    }
    for (const [phase, count] of [['b15a', 7], ['b15b', 6]]) {
      const query='?width='+width+'&phase='+phase;
      await send('Page.navigate',{url:url+query});
      for (let n=0;n<100;n++) {
        if (await evaluate('location.search === "'+query+'" && document.querySelectorAll(".open").length === 356')) break;
        await new Promise(done => setTimeout(done,50));
      }
      assert.equal(await evaluate('('+smokeBatch15.toString()+')("'+phase+'")'), count);
    }
    for (const pngName of ['alpha-check.png','color-swapped.png','tonemapped.png','sharpened.png','rounded.png','id-photo.png','cvd-sim.png','text-card.png','wifi-qr.png']) {
      const p = await waitForFile(resolve(folder, pngName));
      assert.equal(p.readUInt32BE(0), 0x89504e47);
    }
    const gifFile = await waitForFile(resolve(folder, 'animated.gif'));
    assert.equal(gifFile.toString('ascii', 0, 6), 'GIF89a');
    const eqWav = await waitForFile(resolve(folder, 'equalized.wav'));
    assert.equal(eqWav.toString('ascii', 0, 4), 'RIFF');
    assert.equal(eqWav.toString('ascii', 8, 12), 'WAVE');
    const tarGzFile = await waitForFile(resolve(folder, 'archive.tar.gz'));
    assert.equal(tarGzFile[0], 0x1f);
    assert.equal(tarGzFile[1], 0x8b);
    const tveFile = await waitForFile(resolve(folder, 'abc.txt.tve'));
    assert.equal(tveFile.toString('ascii', 0, 4), 'TVE1');
    for (const kind of ['trim','key','matte','dither','levels','balance','median','reflection','repeat','splash']) {
      const png = await waitForFile(resolve(folder,kind+'.png'));
      assert.equal(png.readUInt32BE(0),0x89504e47);
      assert.equal(png.readUInt32BE(16),kind==='repeat'?72:kind==='trim'?22:24);
      assert.equal(png.readUInt32BE(20),kind==='repeat'?54:kind==='reflection'?27:18);
    }

    for (const name of ['channel.png','halftone.png']) {
      const png = await waitForFile(resolve(folder,name));
      assert.equal(png.readUInt32BE(0),0x89504e47);
      assert.equal(png.readUInt32BE(16),24);
      assert.equal(png.readUInt32BE(20),18);
    }
    const bytes = await waitForFile(resolve(folder,'resized-copy.png'));
    assert.equal(bytes.readUInt32BE(16),40);
    assert.equal(bytes.readUInt32BE(20),30);
    const pixels = await evaluate('('+inspectPNG.toString()+')("'+bytes.toString('base64')+'")');
    assert.deepEqual(pixels,[255,0,0,255,0]);

    const jpg = await waitForFile(resolve(folder,'converted.jpg'));
    assert.equal(jpg.readUInt16BE(0),0xffd8);
    const webp = await waitForFile(resolve(folder,'converted.webp'));
    assert.equal(webp.toString('ascii',0,4),'RIFF');
    assert.equal(webp.toString('ascii',8,12),'WEBP');

    const compressed = await waitForFile(resolve(folder,'compressed.webp'));
    assert.ok(compressed.length <= 2 * 1024, 'Compressed output exceeded 2 KiB');

    const cleanJpg = await waitForFile(resolve(folder,'clean.jpg'));
    const cleanInfo = inspectImageBytes(cleanJpg);
    assert.equal(cleanInfo.width, 6);
    assert.equal(cleanInfo.height, 8);
    assert.equal(cleanInfo.orientation, null);
    assert.deepEqual(cleanInfo.metadata.filter(m => m !== 'ICC Profile'), []);

    const cleanPng = await waitForFile(resolve(folder,'clean.png'));
    const cleanPngInfo = inspectImageBytes(cleanPng);
    assert.equal(cleanPngInfo.width, 6);
    assert.equal(cleanPngInfo.height, 8);
    assert.equal(cleanPngInfo.orientation, null);
    assert.deepEqual(cleanPngInfo.metadata.filter(m => m !== 'iCCP'), []);

    const zipBytes = await waitForFile(resolve(folder,'archive.zip'));
    assert.equal(zipBytes.readUInt32LE(0),0x04034b50);
    const zipReport = await processTool('archive.inspect', new File([zipBytes], 'archive.zip'));
    assert.match(zipReport, /abc\.txt .* CRC OK/);
    assert.match(zipReport, /long\.txt .* CRC OK/);

    const wavBytes = await waitForFile(resolve(folder,'trimmed.wav'));
    assert.equal(wavBytes.toString('ascii',0,4),'RIFF');
    assert.equal(wavBytes.toString('ascii',8,12),'WAVE');

    const toneBytes = await waitForFile(resolve(folder,'tone.wav'));
    assert.equal(toneBytes.toString('ascii',0,4),'RIFF');
    const wavePng = await waitForFile(resolve(folder,'waveform.png'));
    assert.equal(wavePng.readUInt32BE(0),0x89504e47);
    const qrPng = await waitForFile(resolve(folder,'qrcode.png'));
    assert.equal(qrPng.readUInt32BE(0),0x89504e47);
    const barPng = await waitForFile(resolve(folder,'barcode.png'));
    assert.equal(barPng.readUInt32BE(0),0x89504e47);
    const wmPng = await waitForFile(resolve(folder,'watermarked.png'));
    assert.equal(wmPng.readUInt32BE(0),0x89504e47);
    const frmPng = await waitForFile(resolve(folder,'framed.png'));
    assert.equal(frmPng.readUInt32BE(0),0x89504e47);
    const filtPng = await waitForFile(resolve(folder,'filtered.png'));
    assert.equal(filtPng.readUInt32BE(0),0x89504e47);
    const pixPng = await waitForFile(resolve(folder,'pixelated.png'));
    assert.equal(pixPng.readUInt32BE(0),0x89504e47);
    const icoBytes = await waitForFile(resolve(folder,'favicon.ico'));
    assert.equal(icoBytes.readUInt16LE(0),0);
    assert.equal(icoBytes.readUInt16LE(2),1);
    assert.equal(icoBytes.readUInt16LE(4),3);
    const revWav = await waitForFile(resolve(folder,'reversed.wav'));
    assert.equal(revWav.toString('ascii',0,4),'RIFF');
    assert.equal(revWav.toString('ascii',8,12),'WAVE');
    const spdWav = await waitForFile(resolve(folder,'resampled.wav'));
    assert.equal(spdWav.toString('ascii',0,4),'RIFF');
    assert.equal(spdWav.toString('ascii',8,12),'WAVE');
    for (const pngName of ['diff.png','stitched.png','histogram.png','spritesheet.png','posterized.png','tilted.png','duotone.png','noisy.png','vignette.png','edges.png']) {
      const p = await waitForFile(resolve(folder,pngName));
      assert.equal(p.readUInt32BE(0),0x89504e47);
    }
    const tileZip = await waitForFile(resolve(folder,'tiles.zip'));
    assert.equal(tileZip.readUInt32LE(0),0x04034b50);
    assert.match(await processTool('archive.inspect', new File([tileZip], 'tiles.zip')), /tile-r1-c1\.png .* CRC OK/);
    for (const wavName of ['joined.wav','trimmed-silence.wav','gain.wav','normalized.wav','dithered.wav','dtmf.wav','bitcrushed.wav','delayed.wav','eq-filtered.wav','sweep.wav','panned.wav','tremolo.wav']) {
      const w = await waitForFile(resolve(folder,wavName));
      assert.equal(w.toString('ascii',0,4),'RIFF');
      assert.equal(w.toString('ascii',8,12),'WAVE');
    }

    for (const [name,count] of [['images.pdf',2],['text.pdf',3],['poster.pdf',4],['proof.pdf',2],
      ['checklist.pdf',2],['labels.pdf',1],['cards.pdf',1],['calendar.pdf',1]]) {
      const path = resolve(folder,name);
      const pdf = (await waitForFile(path)).toString('latin1');
      assert.ok(pdf.startsWith('%PDF-1.4'));
      if (name==='poster.pdf') assert.ok(pdf.includes('/MediaBox [0 0 842 595]'));
      assert.equal(pdf.split('/Type /Page ').length-1,count);
      const offset = Number(pdf.split('startxref\n').pop().split('\n')[0]);
      assert.equal(pdf.slice(offset,offset+4),'xref');
      const table = pdf.slice(offset).split('\n');
      for (let i=1;i<3+3*count;i++) {
        const pos = Number(table[i+2].slice(0,10));
        assert.ok(pdf.slice(pos).startsWith(i+' 0 obj\n'));
      }
      if (process.env.KEEP_PDF_FIXTURES === '1') copyFileSync(path,resolve('build',name));
    }
    // Print two real, text-bearing Chrome pages, then reopen the app offline.
    await evaluate(`document.body.style.display='block';
      document.body.replaceChildren(...['First page','Second page'].map((line,i)=>{
        const p=document.createElement('p');
        if (i) p.style.breakBefore='page';
        p.textContent=line;
        return p;
      })); true`);
    const pdfSource=(await send('Page.printToPDF',{generateTaggedPDF:false})).data;
    const pdfQuery='?width='+width+'&phase=pdf';
    await send('Page.navigate',{url:url+pdfQuery});
    for (let n=0;n<100;n++) {
      if (await evaluate('location.search === "'+pdfQuery+'" && document.querySelectorAll(".open").length === 356')) break;
      await new Promise(done=>setTimeout(done,50));
    }
    assert.equal(await evaluate('('+smokePages.toString()+')("'+pdfSource+'")'),8);
    for (const [kind,count] of Object.entries({merge:4,rotate:2,extract:1,blank:3,crop:2,number:2})) {
      const path=resolve(folder,kind+'.pdf');
      const pages=await pageTools.parse(await waitForFile(path));
      assert.equal(pages.length,count,kind);
      if (kind==='rotate') assert.deepEqual(pages.map(p=>p.angle),[0,90]);
      if (kind==='blank') assert.equal(pages[0].streams.length,0);
      if (kind==='crop') assert.equal(pages[0].crop[0],18);
      if (kind==='number') assert.ok(pages[1].streams.length>=3);
      if (process.env.KEEP_PDF_FIXTURES==='1') copyFileSync(path,resolve('build','chrome-'+kind+'.pdf'));
    }
    const parts=await waitForFile(resolve(folder,'split.zip'));
    const splitReport=await processTool('archive.inspect',new File([parts],'split.zip'));
    assert.equal((splitReport.match(/CRC OK/g)||[]).length,2);
    assert.match((await waitForFile(resolve(folder,'page-report.txt'))).toString(),/Page 2/);
    console.log(width+'px offline browser checks passed');
  }
  assert.deepEqual(errors,[]);
} finally {
  clearTimeout(timeout);
  if (child.exitCode === null && !child.signalCode) {
    const exit = once(child,'close');
    await Promise.race([send('Browser.close').catch(() => {}), new Promise(d => setTimeout(d, 1000))]);
    if (child.exitCode === null && !child.signalCode) child.kill();
    await Promise.race([exit, new Promise(d => setTimeout(d, 2000))]);
  }
  for (let i = 0; i < 20; i++) {
    try { rmSync(profile, {recursive: true, force: true}); break; }
    catch (err) { if (i === 19) throw err; await new Promise(d => setTimeout(d, 150)); }
  }
}

async function smoke() {
  const get = id => document.getElementById(id);
  const click = id => get(id).click();
  const set = (id,value) => {
    get(id).value = value;
    get(id).dispatchEvent(new Event('input',{bubbles:true}));
  };
  function check(value,name) { if (!value) throw Error(name); }
  const fits = () => document.documentElement.scrollWidth <= innerWidth;
  check(!navigator.onLine && fits(),'Offline catalog');
  set('search','pretty print');
  check(document.querySelectorAll('.open').length === 1,'Search');
  document.querySelector('.pin').click();
  document.querySelector('.open').click();
  set('input','{');
  click('run');
  await new Promise(done => setTimeout(done,10));
  check(get('status').classList.contains('error'),'Invalid JSON');
  click('back');
  document.querySelectorAll('nav button')[1].click();
  check(document.querySelectorAll('.open').length === 1,'Favorites');
  document.querySelector('.open').click();
  check(get('input').value === '{','Draft');
  click('clear');
  check(!get('input').value,'Reset');
  click('back');
  document.querySelector('.pin').click();
  document.querySelector('nav button').click();
  const cases = [
    ['Format JSON','[1]', '[\n  1\n]'],['CSV and JSON','a,b\n1,2','"a": "1"'],
    ['Find and replace','hello','heXXo'],['Count words','one two','Words: 2'],
    ['Change case','hello','HELLO'],['Base64','hi','aGk='],['URL component','a b','a%20b'],
    ['Hash text','abc','ba7816bf'],['Color contrast','','Normal text: AAA'],
    ['Inspect saved HTML','<html lang="en"><title>Demo</title><link rel="canonical" href="/x">','https://example.com/x'],
    ['Compare text','a\nb','+1 added'],
    ['Sort lines','b\na','a\nb'],
    ['Test regex','foo12 bar3','2 matches'],
    ['Generate IDs','','-'],
    ['Inspect JWT','eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig','"sub": "1"'],
    ['Time and zones','1700000000','2023-11-14T22:13:20.000Z'],
    ['Convert units','10','10 m = 0.01 km'],
    ['Data statistics','1 2 3','Mean: 2'],
    ['IPv4 and CIDR','10.0.0.5/24','Usable hosts: 254'],
    ['HMAC signature','hello','HMAC-SHA-256:'],
    ['Color converter','#315bdd','rgb(49, 91, 221)'],
    ['Random picker','one\ntwo','one'],
    ['Clean SVG','<svg viewBox="0 0 10 10"><script>x()</script></svg>','Removed 1 unsafe'],
    ['CSS gradient','','linear-gradient('],
    ['Explain cron','0 12 * * *','Next 5 UTC runs:'],
    ['Parse URL','https://example.com/?utm_source=a&b=1','URL: https://example.com/?b=1'],
    ['Format SQL','select a from t where a=1','FROM t'],
    ['INI and ENV','KEY=val\nSECRET=abc','SECRET=[REDACTED]'],
    ['Compare SemVer','1.2.3','Next patch: 1.2.4'],
    ['Hex and binary','hi','68 69'],
    ['Password audit','','Strength: Strong'],
    ['Inspect PEM','-----BEGIN CERTIFICATE-----\nMCkMCVRvb2x2ZXJpcxcNMjYwMTAxMDAwMDAwWhcNMjcwMTAxMDAwMDAwWg==\n-----END CERTIFICATE-----','PEM Type: CERTIFICATE'],
    ['Loan calculator','','Monthly payment:'],
    ['Scientific calculator','2^5','= 32'],
    ['Number bases','255','0xFF'],
    ['Slug and case IDs','Hello World','hello-world'],
    ['Markdown to HTML','# Hi','<h1>Hi</h1>'],
    ['Wrap and indent','a b c','a b c'],
    ['Inspect sitemap XML','<urlset><url><loc>https://example.com/</loc></url></urlset>','Unique valid URLs: 1'],
    ['Check JSON-LD','{"@context":"https://schema.org","@type":"Thing"}','JSON-LD blocks valid: 1'],
    ['Type scale','','--text-base: 1.000rem'],
    ['Format XML','<a><b>x</b></a>','  <b>'],
    ['YAML and JSON','a: 1\nb:\n  - two','"b": [\n    "two"\n  ]'],
    ['TOML to JSON','name = "Toolveris"','"name": "Toolveris"'],
    ['Query JSONPath','{"items":[{"n":7}]}','"n": 7'],
    ['HTTP headers and status','200','200 OK'],
    ['Audit CSP',"default-src 'self'",'Directives: 1'],
    ['Audit robots.txt','User-agent: *\nDisallow: /private','Disallowed'],
    ['Email headers','From: a@b.com\nSubject: Test','Subject: Test'],
    ['Verify TOTP','','Current TOTP'],
    ['SRI hash','console.log(1);','sha384-'],
    ['IPv6 and CIDR','2001:db8::1/64','2001:db8::1/64'],
    ['Inspect MAC address','00:1a:2b:3c:4d:5e','Unicast'],
    ['Primes and GCD/LCM','12','2^2 × 3'],
    ['Matrix calculator','1 2\n3 4','Transpose'],
    ['Percent and margin','','25% of 200 = 50'],
    ['Invoice calculator','Service, 2, 50','Subtotal: $100.00'],
    ['Date duration','2026-12-01T00:00:00Z','Delta: 30d'],
    ['Morse code','SOS','... --- ...'],
    ['Inspect Unicode','Hi','U+0048'],
    ['Compare CSV','id,v\n1,a','~ 1: v: "a" → "b"'],
    ['CSS box-shadow','','box-shadow:'],
    ['HTML entities','<a>','&lt;a&gt;'],
    ['JSON Schema','{"x":1}','"type": "integer"'],
    ['Parse cURL','curl https://example.com/','Method: GET'],
    ['Unix chmod','755','rwxr-xr-x'],
    ['Test gitignore','*.log','IGNORED | a.log'],
    ['Text cipher (ROT)','Hello','Uryyb'],
    ['UUID v5','python.org','886313e1-3b8a-5372-9b90-0c9aee199e5d'],
    ['Encrypt text (AES-GCM)','hello','"alg":"AES-256-GCM"'],
    ['Geometry calculator','','Area:'],
    ['Equation solver','','x₁ = 3'],
    ['Roman numerals','2026','MMXXVI'],
    ["Ohm's law",'','Resistance (R): 100'],
    ['ROI and break-even','','Total ROI:'],
    ['Pay period converter','','Annual: 60000.00'],
    ['Calendar and ISO week','2026-12-16','2026-W51'],
    ['UTM campaign URL','https://example.com/','utm_source=newsletter'],
    ['Open Graph tags','','og:title'],
    ['Redact patterns','a@b.com','[EMAIL]'],
    ['NATO phonetic','AB','Alfa Bravo'],
    ['NDJSON and JSON','{"a":1}','[\n  {\n    "a": 1\n  }\n]'],
    ['Color palette generator','#315bdd','Harmony: Complementary'],
    ['Aspect ratio calculator','','Exact ratio: 16:9'],
    ['Glassmorphism CSS','','backdrop-filter: blur(14px)'],
    ['PBKDF2 key derivation','','Algorithm: PBKDF2-HMAC-SHA-256'],
    ['ECDSA P-256 keys and sign','','"curve": "P-256"'],
    ['Base32 and Base32hex','foobar','MZXW6YTBOI======'],
    ['Punycode (IDNA)','münchen.de','xn--mnchen-3ya.de'],
    ['GraphQL format and minify','query { me { id } }','me {'],
    ['Structural JSON diff','{"a":1}','~ $.a: 1 → 2'],
    ['Compare .env files','A=1','~ A: "1" → "2"'],
    ['User-Agent parser','Mozilla/5.0 Chrome/120.0.0.0','Chrome 120.0.0.0'],
    ['SPF and DMARC inspector','v=spf1 mx -all','DNS lookups: 1 / 10 max'],
    ['HTTP Cookie inspector','sid=1; Secure; HttpOnly','Name: sid'],
    ['Combinatorics and factorial','','Combinations nCr = 120'],
    ['Linear regression','1,2\n2,4','R² (coefficient of determination): 1.000000'],
    ['Fraction arithmetic and simplify','3/4 + 5/6','19/12'],
    ['Transfer time and bandwidth','','Estimated transfer time:'],
    ['Readability and reading time','Simple short text for test readers.','Flesch Reading Ease:'],
    ['Token frequency and entropy','alpha beta alpha','Shannon entropy:'],
    ['CSS cubic-bezier','','cubic-bezier('],
    ['CSS Grid generator','','grid-template-columns:'],
    ['SVG path inspector','M 0 0 L 10 10 Z','Estimated point bounds:'],
    ['HKDF key derivation','','Algorithm: HKDF-SHA-256'],
    ['RSA-OAEP 2048 encrypt','','"alg": "RSA-OAEP-256"'],
    ['JWT HS256 signer','{"sub":"1"}','eyJ'],
    ['Base58 and Base58Check','Toolveris','25LToKBMBdD7g'],
    ['OpenAPI spec auditor','{"openapi":"3.0.0","info":{"title":"T","version":"1"},"paths":{}}','Spec: OpenAPI 3.0.0'],
    ['Dockerfile linter','FROM node:22-alpine\nCMD ["node"]','Stages: 1'],
    ['CSS format and variables','body { color: red; }','color: red;'],
    ['JSON to TypeScript','{"id":1}','export interface Root'],
    ['PWA webmanifest tool','{"name":"Toolveris","start_url":"/","display":"standalone","icons":[{"sizes":"192x192"},{"sizes":"512x512"}]}','PWA manifest checks passed'],
    ['CORS header inspector','Access-Control-Allow-Origin: *','Allow-Origin: *'],
    ['Complex number calculator','3+4i','Modulus |z|: 5'],
    ['Decibel and dBm converter','20','Amplitude / Voltage gain:'],
    ['Compound savings planner','','Final balance:'],
    ['Timezone meeting overlap','UTC\nEurope/London','Shared hourly slots:'],
    ['Markdown table formatter','|a|b|\n|---|---|\n|1|2|','| a   | b   |'],
    ['Extract emails, URLs, IPs','hi a@b.com','a@b.com'],
    ['CSS fluid clamp','','clamp('],
    ['CSS background patterns','','background-image:'],
    ['CSS keyframes builder','','@keyframes tvFadeSlideUp'],
    ['OpenSSH public key inspector','ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDAxMjM0NTY3ODkwMTIzNDU2Nzg5MDEyMzQ1Njc4OTAx','256-bit Ed25519 key'],
    ['X.509 certificate inspector','MGMwYQIBATALBgkqhkiG9w0BAQswDzENMAsGA1UEAwwEUm9vdDAeFw0yNjAxMDEwMDAwMDBaFw0yNzAxMDEwMDAwMDBaMA8xDTALBgNVBAMMBEhvc3QwDTALBgkqhkiG9w0BAQE=','Subject: CN=Host'],
    ['Unicode normalizer (NFC/NFKD)','e\u0301','Code points: 1'],
    ['Quoted-Printable codec','Hello = World','=3D'],
    ['Ascii85 and Z85','Man ','<~9jqo^~>'],
    ['SemVer range matcher','1.4.0','MATCH'],
    ['JSON to SQL INSERT & DDL','[{"id":1}]','CREATE TABLE "records"'],
    ['HAR HTTP archive analyzer','{"log":{"entries":[]}}','Requests: 0'],
    ['Flatten and unflatten JSON','{"a":{"b":1}}','"a.b": 1'],
    ['SEO hreflang validator','en https://example.com/','hreflang="en"'],
    ['RSS and Atom feed inspector','<rss version="2.0"><channel><title>T</title></channel></rss>','Feed format: RSS 2.0'],
    ['Bitwise 32-bit calculator','','Decimal (unsigned):'],
    ['Interpolation and range map','','Linear lerp:'],
    ['CRC-32 and CRC-16 checksums','123456789','0xCBF43926'],
    ['Billing proration calculator','','Cycle proration fraction:'],
    ['Clean and normalize text','“Hi\u200B”','"Hi"'],
    ['Offline template renderer','Hi {{name}}','Hi Ada'],
    ['CSS text-shadow builder','','text-shadow:'],
    ['Brand color tint scale (50–950)','#315bdd','--tint-500: #315bdd;'],
    ['SPDX license classifier','Permission is hereby granted, free of charge and without warranty The software is provided "AS IS"','MIT'],
    ['EditorConfig inspect & build','root = true\n[*]\nindent_size = 2','Root declared: Yes'],
    ['MurmurHash3 & FNV-1a (32-bit)','hello','0x248BFA47'],
    ['JWKS key set auditor','{"keys":[{"kid":"a","kty":"EC"}]}','Keys in JWKS: 1'],
    ['LEB128 Varint & ZigZag codec','300','AC 02'],
    ['Gray code and 8421 BCD','13','Gray code: 1011'],
    ['JSON Schema sample generator','{"type":"object","properties":{"id":{"type":"integer"}}}','"id": 1'],
    ['RegExp explainer & risk lint','^\\d+$','digit [0-9]'],
    ['HTTP redirect rule converter','/a /b 301','return 301 /b;'],
    ['CSV group-by aggregator','k,v\nx,5','x: count=1, sum=5'],
    ['Meta robots & X-Robots-Tag','noindex, nofollow','Allow indexing: No'],
    ['Bind DNS zone inspector','www IN A 192.0.2.1','Parsed records: 1'],
    ['Polynomial calculus evaluator','1, -5, 6','P(2) = 0'],
    ['Set operations & Jaccard','a\nb','Intersection (1):'],
    ['Luhn, EAN-13, ISBN & IBAN check','7992739871','79927398713'],
    ['Business days & holiday counter','2026-12-25','Business days:'],
    ['Text similarity & edit distance','kitten','Levenshtein edit distance:'],
    ['List to SQL IN / JSON / CSV','a\nb',"('a', 'b')"],
    ['CSS organic border-radius','','border-radius:'],
    ['CSS spacing token scale','','--space-0'],
    ['CSS gradient text','Heading','background-clip: text;'],
    ['Inspect UUID and ULID','01937698-7c00-7000-8000-000000000001','Version: v7'],
    ['Systemd .service inspect & build','[Unit]\n[Service]\nExecStart=/bin/app','ExecStart: /bin/app'],
    ['OTPAuth TOTP URI tool','otpauth://totp/App:user?secret=GEZDGNBVGY3TQOJQ','Algorithm: SHA1'],
    ['Netstring encoder & decoder','hi','2:hi,'],
    ['basE91 encoder & decoder','Man','8D$J'],
    ['package.json health auditor','{"name":"x","version":"1.0.0"}','Package: x@1.0.0'],
    ['tsconfig.json audit & presets','{"compilerOptions":{"strict":true}}','Strict: true'],
    ['CSV and TSV matrix transpose','a,b\n1,2','a,1\nb,2'],
    ['Deduplicate & sort JSON array','[{"id":1},{"id":1}]','"id": 1'],
    ['RFC 9116 security.txt tool','Contact: mailto:a@b\nExpires: 2027-01-01T00:00:00Z','RFC 9116 required fields present'],
    ['Resource hints & Early Hints','/a.css','as="style"'],
    ['NPV and IRR cash-flow calculator','-1000, 600, 600','Net Present Value (NPV):'],
    ['Probability CDF & PMF (Z, Binom, Poisson)','','Cumulative P(Z <= 1.96)'],
    ['Resistor color code & network','brown black red gold','1000 Ω'],
    ['ISO 8601 duration (PnDTnH)','P1DT2H','93,600 s'],
    ['Wrap prose to code docblock','Hello world','* Hello world'],
    ['Filter lines (offline grep)','ok\nerr','err'],
    ['CSS filter & backdrop builder','','filter: blur(4px)'],
    ['CSS clip-path shapes','','clip-path: polygon('],
    ['WCAG 2.2 focus ring builder','',':focus-visible'],
    ['RFC 6570 URI template expander','https://a.test/{id}','https://a.test/42'],
    ['Makefile target & tab linter','all:\n\techo ok','Targets: 1'],
    ['Crypt hash & MCF identifier','$2b$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW','bcrypt (MCF)'],
    ['HTML to plain text extractor','<p>Hi</p>','Hi'],
    ['UUencode & UUdecode','Man','begin 644'],
    ['RFC 7396 JSON Merge Patch','{"a":1}','{\n  "a": 1,\n  "b": 2\n}'],
    ['Filter & sort CSV rows','k,v\na,1\nb,2','b,2'],
    ['XML to JSON & JSON to XML','<a>1</a>','"a": "1"'],
    ['Regex capture find & replace','a1','X1'],
    ['Cache-Control header tool','public, max-age=60','Directives (2):'],
    ['Mobile viewport meta auditor','width=device-width, user-scalable=no','ERROR (a11y)'],
    ['3D vector dot & cross product','1,0,0','Cross product (A × B): <0, 0, 1>'],
    ['Linear system solver (Ax = b)','2 1 5\n1 -1 1','x = 2\ny = 1'],
    ['Kinematics SUVAT & projectile','','Final velocity'],
    ['Running pace & race splits','','Pace: 5:00 /km'],
    ['Smart Title Case & Sentence case','hello from the API','Hello from the API'],
    ["CSS custom scrollbar generator", "", "scrollbar-color: rgb(148, 163, 184)"],
    ["CSS shimmer skeleton loader", "", "@keyframes toolveris-shimmer"],
    ["Design Tokens JSON <-> CSS vars", "{\"space\":4}", "--space: 4;"],
    ["POSIX glob pattern matcher", "*.js", "Matched: 1 / 2"],
    ["SQL CREATE TABLE to TypeScript", "CREATE TABLE users (id INT);", "interface Users"],
    ["Markdown Table of Contents builder", "# Start", "[Start](#start)"],
    ["Canonical hex dump encoder / parser", "Hi", "48 69"],
    ["Encoded Polyline GPS codec", "????", "Points decoded: 2"],
    ["Third-party notices generator", "[{\"name\":\"pkg\",\"version\":\"1\",\"license\":\"MIT\"}]", "Packages audited: 1"],
    ["JSON leaf path inventory", "{\"a\":1}", "$.a : number = 1"],
    ["CSV column profiler & summary", "a,b\n1,2", "Rows: 1 · Columns: 2"],
    ["NDJSON filter & field projector", "{\"status\":\"ok\"}", "\"status\":\"ok\""],
    ["Permissions-Policy builder & auditor", "camera=()", "camera=()"],
    ["MIME type & compressibility lookup", "png", "image/png"],
    ["IPv4 CIDR aggregator & overlap check", "10.0.0.0/24", "10.0.0.0/24"],
    ["GPS Haversine distance & bearing", "0,0\n0,1", "111.1951 km"],
    ["Arithmetic, geometric & Fibonacci series", "", "Sum S_10: 155"],
    ["Battery Wh & runtime estimator", "", "18.50 Wh"],
    ["Group bill & debt settlement splitter", "A: 12\nB: 0", "B pays A: 6.00"],
    ["Unicode ASCII box frame generator", "Hi", "│ Hi │"],
    ['Delimited column & field slicer','a,b\n1,2','a\n1'],
    ["JSON string escape / unescape", "a\nb", "\"a\\nb\""],
    ["CSV column reorder & insert", "a,b\n1,2", "a,b\n1,2"],
    ["HTML beautifier & safe minifier", "<div><p>hi</p></div>", "  <p>\n    hi\n  </p>"],
    ["Git command reference & safety guide", "status", "git status -sb"],
    ["SafeLinks unwrap & tracker stripper", "https://example.com/?utm_source=x&ok=1", "https://example.com/?ok=1"],
    ["Docker run to Compose converter", "docker run -p 80:80 nginx", "image: nginx"],
    ["Compose YAML security & reliability linter", "services:\n  a:\n    image: alpine:latest", "Unpinned image tag"],
    ["Structured log & stack trace analyzer", "ERROR fail", "ERROR=1"],
    ["SVG placeholder image builder", "", "viewBox=\"0 0 640 360\""],
    ["Code & shell string escape / unescape", "a\nb", "a\\nb"],
    ["Caesar, Atbash & Vigenère ciphers", "ABC", "DEF"],
    ["Composable transform recipe runner", " HI ", "aGk="],
    ["GZip, Zlib & Raw Deflate codec", "Toolveris", "Format: gzip"],
    ["Legacy MD5 & SHA-1 checksums", "abc", "900150983cd24fb0d6963f7d28e17f72"],
    ["SHA-3 & Keccak-256 FIPS 202 hasher", "", "a7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a"],
    ["HTTP Basic Auth header codec", "", "Basic dXNlcjo="],
    ["Passphrase-sealed encrypted note", "hi", "BEGIN TOOLVERIS ENCRYPTED NOTE"],
    ["Batch line prefix, shuffle & truncate", "a", "a"],
    ["Offline Lorem Ipsum generator", "", "Lorem"],
    ["Numeronym abbreviation generator", "internationalization", "i18n"],
    ["Unicode typographic text styler", "A", "𝐀"],
    ["Emoji, technical symbol & codepoint guide", "A", "U+0041"],
    ["International E.164 phone parser", "+92 300 1234567", "Pakistan"],
    ["Email list normalizer & deduplicator", "A+1@gmail.com", "a@gmail.com"],
    ["IPv4 range <-> CIDR block splitter", "192.168.1.0/24", "Addresses: 256"],
    ["IPv4 multi-notation converter", "192.0.2.1", "0xc0000201"],
    ["IPv6 ULA & EUI-64 address builder", "", "fd"],
    ["IPv4 & IPv6 special-use RFC classifier", "10.0.0.1", "Private RFC 1918"],
    ["Well-known TCP/UDP ports reference", "443", "HTTPS"],
    ["HTML <table> <-> Markdown / CSV / JSON", "<table><tr><th>A</th></tr><tr><td>1</td></tr></table>", "| A |"],
    ["Numbers <-> English words converter", "42", "forty-two"],
    ["Exact calendar age & date difference", "2000-01-01", "Total days:"],
    ["Batch precision & Banker's rounding", "2.5", "2.50"],
    ["Weighted GPA & grade point calculator", "Math: 3, A", "4.000"],
    ["Paint & flooring tile coverage estimator", "", "Estimated paint"],
    ["CAGR & monthly SIP growth estimator", "", "CAGR:"],
    ["Trip fuel cost & economy converter", "", "Fuel required:"],
    ["/etc/hosts linter, deduplicator & builder", "127.0.0.1 localhost", "Status: Clean"],
    ["Shell PATH deduplicator & safety check", "/bin:/usr/bin", "/bin:/usr/bin"],
    ["Keyboard event, keyCode & code lookup", "Enter", "13"],
    ["Offline runtime & media capabilities report", "", "WebCrypto Subtle: Available"],
    ["SQL ? / $1 / :name parameter binder", "SELECT $1", "SELECT 7"],
    ["Markdown to clean plain text stripper", "# H", "H"]
  ];
  for (const [name,input,expected] of cases) {
    [...document.querySelectorAll('.open')].find(b => b.querySelector('strong').textContent === name).click();
    if (!get('source').hidden) set('input',input);
    if (get('otherWrap') && !get('otherWrap').hidden) {
      set('other', name === 'POSIX glob pattern matcher' ? 'a.js\nb.md' : name === 'Compare CSV' ? 'id,v\n1,b' : name === 'Primes and GCD/LCM' ? '18' : name === 'Test gitignore' ? 'a.log'
        : name === 'Structural JSON diff' ? '{"a":2}' : name === 'Compare .env files' ? 'A=2'
        : name === 'SemVer range matcher' ? '^1.0.0' : name === 'Offline template renderer' ? '{"name":"Ada"}'
        : name === 'Set operations & Jaccard' ? 'b\nc' : name === 'Text similarity & edit distance' ? 'sitting'
        : name === 'RFC 6570 URI template expander' ? '{"id":42}' : name === 'RFC 7396 JSON Merge Patch' ? '{"b":2}'
        : name === '3D vector dot & cross product' ? '0,1,0' : name === 'SQL ? / $1 / :name parameter binder' ? '[7]' : 'a\nc');
    }
    if (get('find')) { set('find','l'); set('replacement','X'); }
    if (get('pattern')) { set('pattern', name === 'Regex capture find & replace' ? 'a(\\d)' : '\\d+'); if (get('replacement')) set('replacement','X$1'); }
    if (get('val') && name === 'Filter & sort CSV rows') set('val','b');
    if (get('query')) set('query','err');
    if (get('secret')) set('secret', name === 'Verify TOTP' ? 'GEZDGNBVGY3TQOJQ' : 'my-secret');
    if (get('password')) set('password', name === 'HTTP Basic Auth header codec' ? '' : 'correct-horse-battery');
    if (get('passphrase')) set('passphrase','secret-box');
    if (get('ikm')) set('ikm','ikm-secret');
    if (get('baseUrl')) set('baseUrl','https://example.com/');
    if (get('testPath')) set('testPath','/private');
    if (name === 'Parse URL') set('mode','Strip tracking params');
    if (name === 'INI and ENV') set('mode','Redact secrets');
    if (name === 'Random picker') { set('mode','Roll dice'); set('count','2'); }
    click('run');
    while (get('run').disabled) await new Promise(done => setTimeout(done,5));
    const checkOut = name === 'Random picker' ? get('output').value.includes('2d6') : get('output').value.includes(expected);
    check(checkOut && fits(), name+' '+get('status').textContent);
    click('back');
  }

  // Test File checksum and ZIP round-trip
  const textFile = new File([new TextEncoder().encode('abc')],'abc.txt',{type:'text/plain'});
  const openTool = name => {
    set('search',name);
    const item = [...document.querySelectorAll('.open')].find(b => b.querySelector('strong').textContent === name);
    check(item,name+' missing');
    item.click();
  };
  const setFiles = files => {
    const batch = new DataTransfer();
    for (const f of files) batch.items.add(f);
    get('file').files = batch.files;
  };
  openTool('File checksum');
  setFiles([textFile]);
  set('expected','ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  click('run');
  while (get('run').disabled) await new Promise(done => setTimeout(done,5));
  check(get('output').value.includes('Verification: Match') && fits(),'File checksum');
  click('back');

  openTool('Create ZIP');
  const zipInputs = [textFile, new File([new TextEncoder().encode('xyz'.repeat(30))],'long.txt')];
  setFiles(zipInputs);
  click('run');
  while (get('run').disabled) await new Promise(done => setTimeout(done,5));
  check(!get('save').hidden && get('imagePreview').textContent.includes('abc.txt') && fits(),'Create ZIP');
  click('save');
  const {blob: zipBlob} = await processTool('archive.zip', zipInputs, {mode: 'Deflate'});
  click('back');

  openTool('Inspect ZIP');
  setFiles([new File([zipBlob],'archive.zip',{type:'application/zip'})]);
  click('run');
  while (get('run').disabled) await new Promise(done => setTimeout(done,5));
  check(get('output').value.includes('abc.txt') && get('output').value.includes('CRC OK') && fits(),'Inspect ZIP');
  click('back');

  const wavBlob = audioTools.encodeWav16(new Float32Array(4000), 1, 8000);
  const wavFile = new File([wavBlob], 'tone.wav', {type: 'audio/wav'});
  openTool('Inspect WAV audio');
  setFiles([wavFile]);
  click('run');
  while (get('run').disabled) await new Promise(done => setTimeout(done,5));
  check(get('output').value.includes('Sample rate: 8,000 Hz') && fits(), 'Inspect WAV audio');
  click('back');

  openTool('Trim and fade WAV');
  setFiles([wavFile]);
  set('end','0.25');
  click('run');
  while (get('run').disabled) await new Promise(done => setTimeout(done,5));
  check(!get('save').hidden && document.querySelector('#imagePreview audio') && fits(), 'Trim and fade WAV');
  click('save');
  click('back');

  openTool('Generate test tone');
  click('run');
  while (get('run').disabled) await new Promise(done => setTimeout(done,5));
  check(!get('save').hidden && document.querySelector('#imagePreview audio') && fits(), 'Generate test tone');
  click('save');
  click('back');

  openTool('WAV waveform');
  setFiles([wavFile]);
  click('run');
  while (get('run').disabled) await new Promise(done => setTimeout(done,5));
  check(!get('save').hidden && document.querySelector('#imagePreview canvas') && fits(), 'WAV waveform');
  click('save');
  click('back');

  openTool('QR code');
  set('input','https://github.com/nexonic-technologies/Toolveris');
  click('run');
  while (get('run').disabled) await new Promise(done => setTimeout(done,5));
  check(!get('save').hidden && document.querySelector('#imagePreview canvas') && fits(), 'QR code');
  click('save');
  click('back');

  for (const [name, setupFn, expected] of [
    ['File <-> Base64 & Data URI codec', () => setFiles([textFile]), 'data:text/plain;base64,YWJj'],
    ['Extract readable strings from binary', () => { setFiles([textFile]); set('minLen', '3'); }, '0x000000: abc'],
    ['Bulk file rename preview & scripts', () => { setFiles([textFile]); set('find', 'a'); set('replace', 'z'); }, 'zbc.txt'],
    ['Exact SHA-256 duplicate & magic finder', () => setFiles([textFile, new File([new TextEncoder().encode('abc')], 'copy.txt')]), 'Exact duplicate groups: 1']
  ]) {
    openTool(name);
    setupFn();
    click('run');
    while (get('run').disabled) await new Promise(done => setTimeout(done, 5));
    check(get('output').value.includes(expected) && fits(), name);
    click('back');
  }
  return cases.length + 11;
}

async function smokeMedia() {
  const get = id => document.getElementById(id);
  const click = id => get(id).click();
  const set = (id,value) => {
    get(id).value = value;
    get(id).dispatchEvent(new Event('input',{bubbles:true}));
  };
  function check(value,name) { if (!value) throw Error(name); }
  const fits = () => document.documentElement.scrollWidth <= innerWidth;
  const openTool = name => {
    set('search',name);
    const item = [...document.querySelectorAll('.open')].find(b => b.querySelector('strong').textContent === name);
    check(item,name+' missing');
    item.click();
  };
  const setFiles = files => {
    const batch = new DataTransfer();
    for (const f of files) batch.items.add(f);
    get('file').files = batch.files;
  };

  set('search','resize image');
  document.querySelector('.open').click();
  const canvas = document.createElement('canvas');
  canvas.width = 80;
  canvas.height = 60;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'red';
  ctx.fillRect(0,0,40,60);
  const png = await new Promise(done => canvas.toBlob(done));
  const data = new DataTransfer();
  data.items.add(new File([png],'resized.png',{type:'image/png'}));
  get('file').files = data.files;
  set('width','40');
  click('run');
  while (get('run').disabled) await new Promise(done => setTimeout(done,5));
  check(!get('save').hidden && fits(),'PNG preview');
  click('save');
  click('back');
  const file = data.files[0];
  ctx.fillStyle = 'blue';
  ctx.fillRect(0,0,80,60);
  const blue = new File([await new Promise(done => canvas.toBlob(done))],'blue.png',{type:'image/png'});
  const webpBlob = await new Promise(done => canvas.toBlob(done,'image/webp',0.9));
  const webpFile = new File([webpBlob],'sample.webp',{type:'image/webp'});

  const run = async (name,options={},files=[file]) => {
    openTool(name);
    if (get('file')) setFiles(files);
    for (const [key,value] of Object.entries(options)) set(key,value);
    click('run');
    while (get('run').disabled) await new Promise(done => setTimeout(done,5));
    check(!get('save').hidden && fits(),name+' '+get('status').textContent);
    return document.querySelector('#imagePreview canvas');
  };
  const pixel = (c,x,y) => [...c.getContext('2d').getImageData(x,y,1,1).data].join(',');
  let result = await run('Crop image');
  check(result.width===60 && result.height===60 && pixel(result,50,5)==='0,0,0,0','Crop');
  click('back');
  result = await run('Rotate and flip');
  check(result.width===60 && result.height===80 && pixel(result,55,5)==='255,0,0,255' &&
        pixel(result,55,75)==='0,0,0,0','Rotation');
  click('back');
  result = await run('Rotate and flip',{mode:'Mirror horizontal'});
  check(pixel(result,70,5)==='255,0,0,255','Mirror');
  click('back');
  result = await run('Convert image',{mode:'JPEG'});
  check(pixel(result,70,5)==='255,255,255,255' && get('save').download.endsWith('.jpg'),'White matte');
  click('save');
  click('back');
  result = await run('Convert image',{mode:'WebP'});
  check(get('save').download.endsWith('.webp'),'WebP convert');
  click('save');
  click('back');
  result = await run('Reduce image size',{mode:'WebP',target:'2'},[webpFile]);
  check(fits(),'Compress WebP');
  click('save');
  click('back');

  // Craft an 8x6 JPEG and an 8x6 PNG both with EXIF Orientation=6 (must display as 6x8 and strip metadata)
  const oriCanvas = document.createElement('canvas');
  oriCanvas.width = 8; oriCanvas.height = 6;
  const octx = oriCanvas.getContext('2d');
  octx.fillStyle = '#128833';
  octx.fillRect(0,0,8,6);
  const rawJpg = new Uint8Array(await (await new Promise(d => oriCanvas.toBlob(d,'image/jpeg',0.95))).arrayBuffer());
  const exifSeg = new Uint8Array([
    0xff,0xe1, 0x00,0x22, 0x45,0x78,0x69,0x66,0x00,0x00,
    0x4d,0x4d, 0x00,0x2a, 0x00,0x00,0x00,0x08,
    0x00,0x01, 0x01,0x12, 0x00,0x03, 0x00,0x00,0x00,0x01, 0x00,0x06, 0x00,0x00,
    0x00,0x00,0x00,0x00
  ]);
  const oriJpg = new Uint8Array(rawJpg.length + exifSeg.length);
  oriJpg.set(rawJpg.subarray(0,2),0); oriJpg.set(exifSeg,2); oriJpg.set(rawJpg.subarray(2),2+exifSeg.length);
  result = await run('Image metadata',{},[new File([oriJpg],'rotated.jpg',{type:'image/jpeg'})]);
  check(result.width===6 && result.height===8 && get('imagePreview').textContent.includes('Rotated 90° CW'),'JPEG EXIF orientation');
  click('save');
  click('back');

  const rawPng = new Uint8Array(await (await new Promise(d => oriCanvas.toBlob(d,'image/png'))).arrayBuffer());
  const tiff = exifSeg.subarray(10);
  const exifChunk = new Uint8Array(12 + tiff.length);
  const dv = new DataView(exifChunk.buffer);
  dv.setUint32(0, tiff.length);
  exifChunk.set([0x65,0x58,0x49,0x66],4);
  exifChunk.set(tiff,8);
  dv.setUint32(8+tiff.length, media.crc32(exifChunk.subarray(4,8+tiff.length)));
  const oriPng = new Uint8Array(rawPng.length + exifChunk.length);
  oriPng.set(rawPng.subarray(0,33),0); oriPng.set(exifChunk,33); oriPng.set(rawPng.subarray(33),33+exifChunk.length);
  result = await run('Image metadata',{},[new File([oriPng],'rotated.png',{type:'image/png'})]);
  check(result.width===6 && result.height===8 && get('imagePreview').textContent.includes('eXIf'),'PNG eXIf orientation');
  click('save');
  click('back');

  result = await run('Adjust image',{light:'0'});
  check(pixel(result,10,5)==='0,0,0,255','Brightness');
  click('back');
  await run('Extract palette');
  check(get('imagePreview').textContent==='#ff0000','Palette');
  click('back');
  result = await run('Contact sheet',{order:'Filename'},[file,blue]);
  check(result.width===800 && pixel(result,200,150)==='0,0,255,255','Contact sheet order');
  click('back');
  await run('Images to PDF',{order:'Filename'},[file,blue]);
  const pages = document.querySelectorAll('figure canvas');
  check(pages.length===2 && pixel(pages[0],100,200)==='0,0,255,255' &&
        pixel(pages[1],100,200)==='255,0,0,255','PDF page order');
  click('save');
  click('back');
  await run('Text to PDF',{mode:'Letter',documentText:Array(90).fill('Hello 世界 · مرحبا').join('\n')});
  check(document.querySelectorAll('figure').length===3,'Pagination');
  click('save');
  return 14;
}

async function smokeExtra() {
  const get = id => document.getElementById(id);
  const click = id => get(id).click();
  const set = (id,value) => {
    get(id).value = value;
    get(id).dispatchEvent(new Event('input',{bubbles:true}));
  };
  function check(value,name) { if (!value) throw Error(name); }
  const fits = () => document.documentElement.scrollWidth <= innerWidth;
  const openTool = name => {
    set('search',name);
    const item = [...document.querySelectorAll('.open')].find(b => b.querySelector('strong').textContent === name);
    check(item,name+' missing');
    item.click();
  };
  const canvas = document.createElement('canvas');
  canvas.width = 40; canvas.height = 30;
  canvas.getContext('2d').fillRect(0,0,40,30);
  const pngFile = new File([await new Promise(d => canvas.toBlob(d))],'sample.png',{type:'image/png'});
  const setFile = f => {
    const dt = new DataTransfer();
    dt.items.add(f);
    get('file').files = dt.files;
  };

  openTool('Watermark image');
  setFile(pngFile);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && fits(),'Watermark image');
  click('save'); click('back');

  openTool('Frame and pad image');
  setFile(pngFile);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && fits(),'Frame and pad image');
  click('save'); click('back');

  openTool('Code 128 barcode');
  set('input','TOOLVERIS-104');
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && fits(),'Code 128 barcode');
  click('save'); click('back');

  openTool('Filter image');
  setFile(pngFile);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && fits(),'Filter image');
  click('save'); click('back');

  openTool('Pixelate image');
  setFile(pngFile);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && fits(),'Pixelate image');
  click('save'); click('back');

  openTool('Favicon ICO builder');
  setFile(pngFile);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && get('save').download === 'favicon.ico' && fits(),'Favicon ICO builder');
  click('save'); click('back');

  const wavFile = new File([audioTools.encodeWav16(new Float32Array(2000), 1, 8000)], 'sample.wav', {type: 'audio/wav'});
  openTool('Reverse WAV audio');
  setFile(wavFile);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview audio') && fits(),'Reverse WAV audio');
  click('save'); click('back');

  openTool('Audio speed and mono');
  setFile(wavFile);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview audio') && fits(),'Audio speed and mono');
  click('save');
  return 8;
}

async function smokeExtra2() {
  const get = id => document.getElementById(id);
  const click = id => get(id).click();
  const set = (id,value) => {
    get(id).value = value;
    get(id).dispatchEvent(new Event('input',{bubbles:true}));
  };
  function check(value,name) { if (!value) throw Error(name); }
  const fits = () => document.documentElement.scrollWidth <= innerWidth;
  const openTool = name => {
    set('search',name);
    const item = [...document.querySelectorAll('.open')].find(b => b.querySelector('strong').textContent === name);
    check(item,name+' missing');
    item.click();
  };
  const mkPng = async (color, fname) => {
    const c = document.createElement('canvas');
    c.width = 24; c.height = 18;
    const x = c.getContext('2d');
    x.fillStyle = color; x.fillRect(0,0,24,18);
    return new File([await new Promise(d => c.toBlob(d))], fname, {type:'image/png'});
  };
  const p1 = await mkPng('#ff0000','p1.png'), p2 = await mkPng('#00ff00','p2.png');
  const setFiles = files => {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    get('file').files = dt.files;
  };

  openTool('Compare images');
  setFiles([p1,p2]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && get('imagePreview').textContent.includes('100.00%') && fits(),'Compare images');
  click('save'); click('back');

  openTool('Stitch images');
  setFiles([p1,p2]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview canvas').width === 56 && fits(),'Stitch images');
  click('save'); click('back');

  openTool('Image histogram');
  setFiles([p1]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview canvas').width === 512 && fits(),'Image histogram');
  click('save'); click('back');

  const toneBuf = Float32Array.from({length: 1600}, (_, i) => i >= 200 && i < 1400 ? Math.sin(i * 0.2) * 0.6 : 0);
  const w1 = new File([audioTools.encodeWav16(toneBuf, 1, 8000)], 'w1.wav', {type: 'audio/wav'});
  const w2 = new File([audioTools.encodeWav16(toneBuf, 1, 8000)], 'w2.wav', {type: 'audio/wav'});

  openTool('Join WAV audio');
  setFiles([w1,w2]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview audio') && fits(),'Join WAV audio');
  click('save'); click('back');

  openTool('Trim WAV silence');
  setFiles([w1]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview audio') && fits(),'Trim WAV silence');
  click('save'); click('back');

  openTool('Sprite sheet packer');
  setFiles([p1,p2]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview canvas').width === 52 && fits(),'Sprite sheet packer');
  click('save'); click('back');

  openTool('Posterize and threshold');
  setFiles([p1]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview canvas').width === 24 && fits(),'Posterize and threshold');
  click('save'); click('back');

  openTool('WAV gain and swap');
  setFiles([w1]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview audio') && fits(),'WAV gain and swap');
  click('save'); click('back');

  openTool('Normalize and DC offset');
  setFiles([w1]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview audio') && fits(),'Normalize and DC offset');
  click('save');
  return 9;
}

async function smokeExtra3() {
  const get = id => document.getElementById(id);
  const click = id => get(id).click();
  const set = (id,value) => {
    get(id).value = value;
    get(id).dispatchEvent(new Event('input',{bubbles:true}));
  };
  function check(value,name) { if (!value) throw Error(name); }
  const fits = () => document.documentElement.scrollWidth <= innerWidth;
  const openTool = name => {
    set('search',name);
    const item = [...document.querySelectorAll('.open')].find(b => b.querySelector('strong').textContent === name);
    check(item,name+' missing');
    item.click();
  };
  const c = document.createElement('canvas');
  c.width = 24; c.height = 18;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#315bdd'; ctx.fillRect(0,0,24,18);
  const imgFile = new File([await new Promise(d => c.toBlob(d))], 'img.png', {type:'image/png'});
  const setFiles = files => {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    get('file').files = dt.files;
  };

  openTool('Tilt and skew image');
  setFiles([imgFile]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview canvas') && fits(),'Tilt and skew image');
  click('save'); click('back');

  openTool('Duotone color tint');
  setFiles([imgFile]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview canvas') && fits(),'Duotone color tint');
  click('save'); click('back');

  const wavFile = new File([audioTools.encodeWav16(new Float32Array([0.1,-0.1,0.4,-0.4]), 1, 8000)], 'a.wav', {type:'audio/wav'});
  openTool('TPDF audio dither (8/16-bit)');
  setFiles([wavFile]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview audio') && fits(),'TPDF audio dither (8/16-bit)');
  click('save'); click('back');

  openTool('DTMF dial tone generator');
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview audio') && fits(),'DTMF dial tone generator');
  click('save'); click('back');

  openTool('Add film grain & noise');
  setFiles([imgFile]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview canvas') && fits(),'Add film grain & noise');
  click('save'); click('back');

  openTool('Image vignette border');
  setFiles([imgFile]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview canvas') && fits(),'Image vignette border');
  click('save'); click('back');

  openTool('Audio bitcrush & downsample');
  setFiles([wavFile]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview audio') && fits(),'Audio bitcrush & downsample');
  click('save'); click('back');

  openTool('Audio echo and delay');
  setFiles([wavFile]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview audio') && fits(),'Audio echo and delay');
  click('save');
  return 8;
}

async function smokeExtra4(phase) {
  const get = id => document.getElementById(id);
  const click = id => get(id).click();
  const set = (id,value) => {
    get(id).value = value;
    get(id).dispatchEvent(new Event('input',{bubbles:true}));
  };
  function check(value,name) { if (!value) throw Error(name); }
  const fits = () => document.documentElement.scrollWidth <= innerWidth;
  const openTool = name => {
    set('search',name);
    const item = [...document.querySelectorAll('.open')].find(b => b.querySelector('strong').textContent === name);
    check(item,name+' missing');
    item.click();
  };
  const c = document.createElement('canvas');
  c.width = 24; c.height = 18;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#315bdd'; ctx.fillRect(0,0,12,18);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(12,0,12,18);
  const imgFile = new File([await new Promise(d => c.toBlob(d))], 'split.png', {type:'image/png'});
  const setFiles = files => {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    get('file').files = dt.files;
  };

  if (phase) {
    ctx.clearRect(0,0,2,18);
    ctx.fillStyle='#ff0000'; ctx.fillRect(18,8,1,1);
    const padded = new File([await new Promise(d => c.toBlob(d))], 'padded.png', {type:'image/png'});
    const documents = {
      checklist:Array.from({length:21},(_,i)=>'Review print sample '+(i+1)).join('\n'),
      labels:'Design studio | Box 12\nWorkshop | Shelf 4',
      cards:'Capital of Japan | Tokyo\nSix times seven | 42', calendar:'2024-02'
    };
    const jobs = Object.keys(phase==='photo'?photoTools.handlers:printTools.handlers);
    for (const id of jobs) {
      const kind=id.split('.')[1], name=tools.find(t=>t.id===id).display_name;
      openTool(name);
      if (documents[kind]) set('documentText',documents[kind]);
      else setFiles(kind==='proof'?Array.from({length:7},(_,i)=>new File([imgFile],'sample'+i+'.png',{type:'image/png'})):[padded]);
      if (kind==='calendar') set('mode','Letter');
      click('run');
      while (get('run').disabled) await new Promise(d=>setTimeout(d,5));
      const images=document.querySelectorAll('#imagePreview canvas');
      check(!get('save').hidden && images.length && fits(),name+' '+get('status').textContent);
      if (id.startsWith('image.')) {
        const at=(x,y)=>images[0].getContext('2d').getImageData(x,y,1,1).data;
        if (kind==='matte') check(at(0,0).every(v=>v===255),kind);
        if (kind==='key') check(at(20,0)[3]===0 && at(6,0)[3]===255,kind);
        if (kind==='trim') check(at(0,0)[3]===255,kind);
        if (kind==='median') check(at(18,8)[1]===255,kind);
        if (kind==='reflection') check(at(8,18)[3]>at(8,26)[3] && at(8,18)[3]<150,kind);
        if (kind==='repeat') check(at(32,19)[0]===49,kind);
        if (kind==='splash') check(at(18,8)[0]===54 && at(6,0)[0]===49,kind);
        if (kind==='dither') check(at(6,0)[0]===0 || at(6,0)[0]===255,kind);
        if (kind==='levels') check(at(6,0)[0]===0,kind);
        if (kind==='balance') check(at(6,0)[0]>49,kind);
      } else {
        check(images.length===({poster:4,proof:2,checklist:2}[kind] || 1),name);
        check(images[0].width===(kind==='calendar'?306:kind==='poster'?421:298),name+' paper');
      }
      click('save'); click('back');
    }
    return jobs.length;
  }
  openTool('Sobel edges & emboss');
  setFiles([imgFile]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview canvas') && fits(),'Sobel edges & emboss');
  click('save'); click('back');

  openTool('Slice image into tile ZIP');
  setFiles([imgFile]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && get('save').download === 'tiles.zip' && fits(),'Slice image into tile ZIP');
  click('save'); click('back');

  const wavFile = new File([audioTools.encodeWav16(Float32Array.from({length: 1600}, (_, i) => Math.sin(i * 0.3) * 0.5), 1, 8000)], 'a.wav', {type:'audio/wav'});
  for (const [name,file] of [
    ['Extract RGB / Alpha / Luma channel',imgFile],
    ['Halftone dot screen effect',imgFile],
    ['Stereo balance & M/S width',wavFile],
    ['WAV LFO tremolo modulator',wavFile]
  ]) {
    openTool(name);
    setFiles([file]);
    click('run');
    while (get('run').disabled) await new Promise(d => setTimeout(d,5));
    check(!get('save').hidden && fits(),name+' '+get('status').textContent);
    if (file === imgFile) {
      const canvas = document.querySelector('#imagePreview canvas');
      const pixel = canvas.getContext('2d').getImageData(0,0,1,1).data;
      if (name.startsWith('Extract')) check(pixel[0]===49 && pixel[1]===49 && pixel[2]===49,name);
    } else check(document.querySelector('#imagePreview audio'),name);
    click('save');
    click('back');
  }
  openTool('WAV low-pass / high-pass filter');
  setFiles([wavFile]);
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview audio') && fits(),'WAV low-pass / high-pass filter');
  click('save'); click('back');

  openTool('Frequency sweep chirp generator');
  click('run');
  while (get('run').disabled) await new Promise(d => setTimeout(d,5));
  check(!get('save').hidden && document.querySelector('#imagePreview audio') && fits(),'Frequency sweep chirp generator');
  click('save');
  return 8;
}

async function inspectPNG(encoded) {
  const bytes = Uint8Array.from(atob(encoded),c => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes],{type:'image/png'}));
  const context = new OffscreenCanvas(40,30).getContext('2d');
  context.drawImage(bitmap,0,0);
  bitmap.close();
  return [...context.getImageData(5,5,1,1).data,context.getImageData(35,5,1,1).data[3]];
}

async function smokePages(encoded) {
  const get=id=>document.getElementById(id);
  const check=(ok,label)=>{if(!ok) throw Error(label+' '+get('status').textContent);};
  const data=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  let tested=0;
  for (const id of Object.keys(pageTools.handlers)) {
    const title=tools.find(t=>t.id===id).display_name;
    get('search').value=title;
    get('search').dispatchEvent(new Event('input',{bubbles:true}));
    document.querySelector('.open').click();
    check(get('title').textContent===title && get('file').accept.includes('application/pdf'),title);
    const dt=new DataTransfer();
    dt.items.add(new File([data],'first.pdf',{type:'application/pdf'}));
    if (id==='pdf.merge') dt.items.add(new File([data],'second.pdf',{type:'application/pdf'}));
    get('file').files=dt.files;
    get('file').dispatchEvent(new Event('change',{bubbles:true}));
    if (id==='pdf.merge') {
      document.querySelector('.pdfOrder button:not(:disabled)').click();
      check(get('file').files[0].name==='second.pdf','Reorder PDF files');
    }
    if (id==='pdf.split') {
      get('splitAfter').value='1';
      get('splitAfter').dispatchEvent(new Event('input',{bubbles:true}));
      check(get('groupSize').disabled,'Split method');
    }
    if (id==='pdf.rotate') get('pageRange').value='2';
    if (id==='pdf.extract') {
      get('pageRange').value='3';
      get('run').click();
      while (get('run').disabled) await new Promise(done=>setTimeout(done,5));
      check(get('save').hidden && get('status').textContent.includes('between 1 and 2'),'Invalid page');
      get('pageRange').value='2';
    }
    get('run').click();
    while (get('run').disabled) await new Promise(done=>setTimeout(done,5));
    check(!get('save').hidden && document.documentElement.scrollWidth<=innerWidth,title);
    get('save').click();
    get('back').click();
    tested++;
  }
  return tested;
}

async function smokeBatch15(phase) {
  const get = id => document.getElementById(id);
  const click = id => get(id).click();
  const set = (id, value) => {
    get(id).value = value;
    get(id).dispatchEvent(new Event('input', {bubbles: true}));
  };
  const check = (ok, name) => { if (!ok) throw Error(name + ' ' + get('status').textContent); };
  const fits = () => document.documentElement.scrollWidth <= innerWidth;
  const openTool = name => {
    set('search', name);
    const item = [...document.querySelectorAll('.open')].find(b => b.querySelector('strong').textContent === name);
    check(item, name + ' missing');
    item.click();
  };
  const setFiles = files => {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    get('file').files = dt.files;
  };
  const c = document.createElement('canvas');
  c.width = 24; c.height = 18;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#315bdd'; ctx.fillRect(0, 0, 12, 18);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(12, 0, 12, 18);
  const imgFile = new File([await new Promise(d => c.toBlob(d))], 'sample.png', {type: 'image/png'});
  ctx.fillStyle = '#087360'; ctx.fillRect(0, 0, 24, 18);
  const imgFile2 = new File([await new Promise(d => c.toBlob(d))], 'sample2.png', {type: 'image/png'});
  const wavFile = new File([audioTools.encodeWav16(Float32Array.from({length: 1600}, (_, i) => Math.sin(i * 0.25) * 0.4), 1, 8000)], 'a.wav', {type: 'audio/wav'});
  const textFile = new File([new TextEncoder().encode('abc')], 'abc.txt', {type: 'text/plain'});

  const list = phase === 'b15a' ? [
    ['Alpha transparency & halo auditor', () => setFiles([imgFile]), () => document.querySelector('#imagePreview canvas')],
    ['Color replacement by tolerance', () => setFiles([imgFile]), () => document.querySelector('#imagePreview canvas')],
    ['Gamma, shadows & warmth tone curve', () => setFiles([imgFile]), () => document.querySelector('#imagePreview canvas')],
    ['Unsharp mask image sharpener', () => setFiles([imgFile]), () => document.querySelector('#imagePreview canvas')],
    ['Rounded corners & circle avatar crop', () => setFiles([imgFile]), () => document.querySelector('#imagePreview canvas')],
    ['Passport / ID photo & 4×6 sheet', () => setFiles([imgFile]), () => document.querySelector('#imagePreview canvas')],
    ['Color blindness vision simulator', () => setFiles([imgFile]), () => document.querySelector('#imagePreview canvas')]
  ] : [
    ['Animated GIF89a maker', () => setFiles([imgFile, imgFile2]), () => get('save').download === 'animated.gif' && document.querySelector('#imagePreview canvas')],
    ['5-band WAV graphic equalizer', () => setFiles([wavFile]), () => document.querySelector('#imagePreview audio')],
    ['Styled quote & snippet PNG card maker', () => set('input', 'Toolveris offline works everywhere'), () => document.querySelector('#imagePreview canvas')],
    ['Wi-Fi, vCard & event QR code builder', () => set('wifiPass', 'secretwifi'), () => document.querySelector('#imagePreview canvas')],
    ['TAR & .tar.gz builder / inspector', () => setFiles([textFile]), () => get('save').download === 'archive.tar.gz'],
    ['Authenticated file AES-256-GCM lock', () => { setFiles([textFile]); set('passphrase', 'lock-123'); }, () => get('save').download === 'abc.txt.tve']
  ];

  for (const [name, setupFn, verifyFn] of list) {
    openTool(name);
    setupFn();
    click('run');
    while (get('run').disabled) await new Promise(d => setTimeout(d, 5));
    check(!get('save').hidden && verifyFn() && fits(), name);
    click('save');
    click('back');
  }
  return list.length;
}
