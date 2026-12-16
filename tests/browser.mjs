import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {once} from 'node:events';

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
const timeout = setTimeout(() => child.kill(), 30000);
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
      if (await evaluate('location.search === "?width='+width+'" && document.querySelectorAll(".open").length === 9')) break;
      await new Promise(done => setTimeout(done,50));
    }
    assert.equal(await evaluate('document.querySelectorAll(".open").length'),9);
    const check = await evaluate('('+smoke.toString()+')()');
    assert.equal(check,9);
    const saved = resolve(folder,'resized-copy.png');
    for (let n=0;n<100 && !existsSync(saved);n++) await new Promise(done => setTimeout(done,50));
    const bytes = readFileSync(saved);
    assert.equal(bytes.readUInt32BE(16),40);
    assert.equal(bytes.readUInt32BE(20),30);
    const pixels = await evaluate('('+inspectPNG.toString()+')("'+bytes.toString('base64')+'")');
    assert.deepEqual(pixels,[255,0,0,255,0]);
    console.log(width+'px offline browser checks passed');
  }
  assert.deepEqual(errors,[]);
} finally {
  clearTimeout(timeout);
  if (child.exitCode === null && !child.signalCode) {
    const exit = once(child,'exit');
    child.kill();
    await exit;
  }
  rmSync(profile,{recursive:true,force:true,maxRetries:6,retryDelay:150});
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
    ['Format JSON','[1]', '[\n  1\n]'],['Find and replace','hello','heXXo'],
    ['Count words','one two','Words: 2'],['Change case','hello','HELLO'],
    ['Base64','hi','aGk='],['URL component','a b','a%20b'],
    ['Hash text','abc','ba7816bf'],['Color contrast','','Normal text: AAA']
  ];
  for (const [name,input,expected] of cases) {
    [...document.querySelectorAll('.open')].find(b => b.querySelector('strong').textContent === name).click();
    set('input',input);
    if (get('find')) { set('find','l'); set('replacement','X'); }
    click('run');
    while (get('run').disabled) await new Promise(done => setTimeout(done,5));
    check(get('output').value.includes(expected) && fits(), name+' '+get('status').textContent);
    click('back');
  }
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
  return cases.length+1;
}

async function inspectPNG(encoded) {
  const bytes = Uint8Array.from(atob(encoded),c => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes],{type:'image/png'}));
  const context = new OffscreenCanvas(40,30).getContext('2d');
  context.drawImage(bitmap,0,0);
  bitmap.close();
  return [...context.getImageData(5,5,1,1).data,context.getImageData(35,5,1,1).data[3]];
}
