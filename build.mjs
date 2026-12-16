import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {engines} from './src/engines.js';
const read = name => readFileSync(name, 'utf8');
const tools = JSON.parse(read('docs/registry/tools.json'));
const ids = new Set(tools.map(t => t.id));
if (ids.size !== tools.length || ids.size !== Object.keys(engines).length ||
    tools.some(t => !Object.hasOwn(engines, t.id) || t.connectivity !== 'offline')) {
  throw Error('Registry and offline engines must match.');
}
const page = read('src/index.html')
  .replace('/* styles */', () => read('src/style.css'))
  .replace('/* scripts */', () => [
    read('src/media.js'),
    read('src/tools.js'),
    read('src/utilities.js'),
    read('src/audio.js'),
    read('src/batch5.js'),
    read('src/batch6a.js'),
    read('src/batch6b.js'),
    read('src/batch7a.js'),
    read('src/batch7b.js'),
    read('src/batch8a.js'),
    read('src/batch8b.js'),
    read('src/batch9a.js'),
    read('src/batch9b.js'),
    read('src/batch10a.js'),
    read('src/batch10b.js'),
    read('src/batch11a.js'),
    read('src/batch11b.js'),
    read('src/batch12a.js'),
    read('src/batch12b.js'),
    read('src/batch13a.js'),
    read('src/batch13b.js'),
    read('src/batch14a.js'),
    read('src/batch14b.js'),
    read('src/batch15a.js'),
    read('src/batch15b.js'),
    read('src/batch15c.js'),
    read('src/batch15d.js'),
    read('src/batch15e.js'),
    read('src/photo.js'),
    read('src/print.js'),
    read('src/pdf-pages.js'),
    read('src/engines.js'),
    'const tools = ' + JSON.stringify(tools).replaceAll('<', '\\u003c') + ';',
    read('src/app.js')
  ].join('\n'));
mkdirSync('build', {recursive:true});
writeFileSync('build/Toolveris.html', page);
console.log('Built build/Toolveris.html with', tools.length, 'offline tools');
