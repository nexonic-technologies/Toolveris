'use strict';

const $ = id => document.getElementById(id);
const symbols = {
  image:'M3 3h18v18H3z M3 17l6-6 4 4 3-3 5 5 M15 7h1v1h-1z',
  grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  star:'M12 2l3 6.6 7 .9-5.2 5 1.4 7-6.2-3.6-6.2 3.6 1.4-7-5.2-5 7-.9z',
  clock:'M12 3a9 9 0 1 0 .01 0 M12 7v5l4 2',
  braces:'M9 3H7v6l-3 3 3 3v6h2 M15 3h2v6l3 3-3 3v6h-2',
  replace:'M3 7h17l-4-4 M21 17H4l4 4',
  lines:'M4 5h16 M4 10h12 M4 15h16 M4 20h8',
  case:'M2 19 8 5l6 14 M5 14h6 M16 12q6-3 6 2v5 M22 15q-7-1-6 3 1 3 6 0',
  code:'M7 6l-6 6 6 6 M17 6l6 6-6 6 M14 3l-4 18',
  link:'M9 15l6-6 M7 11l-3 3a4 4 0 0 0 6 6l3-3 M17 13l3-3a4 4 0 0 0-6-6l-3 3',
  hash:'M10 3 6 21 M18 3l-4 18 M4 9h17 M3 15h17',
  contrast:'M12 2a10 10 0 1 0 .01 0 M12 2v20 M16 6v12 M19 9v6'
};
const icon = name => '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + symbols[name] + '"/></svg>';
const modes = {
  'data.format':['2 spaces','4 spaces','Compact'],
  'text.case':['Uppercase','Lowercase'],
  'codec.base64':['Encode','Decode'],
  'codec.url':['Encode','Decode'],
  'security.digest':['SHA-256','SHA-384','SHA-512']
};
let group = 'All tools', current, lastButton, revision = 0;
let pins = [];
const recent = [];
const drafts = new Map();
try {
  const saved = JSON.parse(localStorage.getItem('toolveris.pins'));
  if (Array.isArray(saved)) pins = tools.filter(t => saved.includes(t.id)).map(t => t.id);
} catch { /* Session-only pins when storage is blocked. */ }

function catalog() {
  $('editor').hidden = true;
  $('catalog').hidden = false;
  const query = $('search').value.trim().toLowerCase();
  const score = t => {
    const names = [t.display_name, ...t.aliases].map(v => v.toLowerCase());
    if (names.includes(query)) return 2;
    return query.split(/\s+/).every(w => [...names,t.category,t.capability_definition].join(' ').toLowerCase().includes(w)) ? 1 : 0;
  };
  const visible = tools.filter(t => query ? score(t) : group === 'All tools' || group === t.category ||
    (group === 'Favorites' && pins.includes(t.id)) || (group === 'Recent' && recent.includes(t.id)));
  if (query) visible.sort((a,b) => score(b)-score(a));
  else if (group === 'Recent') visible.sort((a,b) => recent.indexOf(a.id)-recent.indexOf(b.id));
  $('heading').textContent = query ? 'Search results' : group;
  $('summary').textContent = visible.length ? visible.length + ' available offline · Your input stays on this device'
    : query ? 'No matches. Try another name or task.' : group === 'Recent' ? 'Tools you open this session will appear here.' : 'Use the star on a tool to save it here.';
  for (const b of $('nav').querySelectorAll('button')) b.setAttribute('aria-current', String(!query && b.textContent === group));
  $('grid').replaceChildren();
  for (const t of visible) {
    const card = document.createElement('article');
    const pin = document.createElement('button');
    const open = document.createElement('button');
    open.className = 'open';
    open.innerHTML = '<span class="symbol ' + t.category + '">' + icon(t.icon) + '</span><strong>' + t.display_name + '</strong><small>' + t.capability_definition + '</small>';
    open.onclick = () => { lastButton = open; edit(t); };
    pin.className = 'pin';
    pin.innerHTML = icon('star');
    pin.setAttribute('aria-label', 'Favorite ' + t.display_name);
    pin.setAttribute('aria-pressed', String(pins.includes(t.id)));
    pin.onclick = () => {
      pins = pins.includes(t.id) ? pins.filter(id => t.id !== id) : [...pins,t.id];
      let temporary = false;
      try { localStorage.setItem('toolveris.pins', JSON.stringify(pins)); } catch { temporary = true; }
      const index = visible.indexOf(t);
      catalog();
      if (temporary) $('summary').textContent = 'Favorites are available for this session only.';
      const buttons = $('grid').querySelectorAll('.pin');
      (buttons[index] || buttons[buttons.length-1] || $('search')).focus();
    };
    card.append(open,pin);
    $('grid').append(card);
  }
}

function invalidate() {
  revision++;
  if ($('save').hasAttribute('href')) URL.revokeObjectURL($('save').href);
  $('save').removeAttribute('href');
  $('save').hidden = true;
  $('imagePreview').replaceChildren();
  $('output').value = '';
  $('copy').disabled = true;
  $('status').textContent = '';
  $('status').className = '';
  $('run').disabled = false;
}

function edit(tool) {
  current = tool;
  invalidate();
  $('input').value = '';
  $('catalog').hidden = true;
  $('editor').hidden = false;
  $('title').textContent = tool.display_name;
  $('description').textContent = tool.capability_definition;
  $('limit').textContent = tool.limitations + ' Input limit 256 KiB · Output limit 2 MiB';
  $('options').replaceChildren();
  const field = (id, name, type, value) => {
    const label = document.createElement('label');
    label.textContent = name;
    const el = document.createElement(type === 'select' ? 'select' : 'input');
    el.id = id;
    if (type === 'select') for (const mode of value) el.add(new Option(mode, mode));
    else { el.type = type; el.value = value; el.maxLength = 2048; }
    label.append(el);
    $('options').append(label);
  };
  const id = tool.id;
  const image = id === 'image.resize';
  $('imagePreview').hidden = !image;
  $('panes').hidden = $('copy').hidden = image;
  if (image) {
    field('file','Choose a PNG','file','');
    $('file').accept = 'image/png';
    field('width','Max width (px)','number','1200');
    field('height','Max height (px)','number','1200');
    $('limit').textContent = tool.limitations + ' Up to 12 MiB, 12 MP and 8192 px per side.';
  }
  if (modes[id]) field('mode','Format','select',modes[id]);
  if (id === 'text.replace') {
    field('find','Find','text','');
    field('replacement','Replace with','text','');
  }
  const colors = id === 'design.contrast';
  $('source').hidden = colors;
  $('preview').hidden = !colors;
  if (colors) {
    field('foreground','Text color','color','#203052');
    field('background','Background','color','#ffffff');
  }
  const draft = drafts.get(id);
  if (draft) for (const [key,value] of Object.entries(draft)) $(key).value = value;
  if (colors) preview();
  $('run').textContent = id === 'text.replace' ? 'Preview replacements' : tool.display_name;
  $('title').focus();
}

function preview() {
  $('preview').style.color = $('foreground').value;
  $('preview').style.backgroundColor = $('background').value;
}

$('editor').oninput = e => {
  if (e.target === $('output')) return;
  invalidate();
  if ($('foreground')) preview();
};
$('run').onclick = async () => {
  invalidate();
  const version = revision;
  const options = Object.fromEntries([...$('options').querySelectorAll('select,input')].map(el => [el.id,el.value]));
  const input = $('file') ? $('file').files[0] : options.foreground || $('input').value;
  if ($('file')) {
    options.width = Number(options.width);
    options.height = Number(options.height);
  }
  $('run').disabled = true;
  try {
    const value = await processTool(current.id, input, options);
    if (version !== revision) return;
    if (current.id === 'image.resize') {
      const {canvas,blob,original} = value;
      $('imagePreview').append(canvas);
      $('save').href = URL.createObjectURL(blob);
      $('save').download = input.name.toLowerCase() === 'resized.png' ? 'resized-copy.png' : 'resized.png';
      $('save').hidden = false;
      $('status').textContent = original + ' → ' + canvas.width + ' × ' + canvas.height + ' px · ' + Math.ceil(blob.size/1024) + ' KiB';
      return;
    }
    $('output').value = value;
    $('copy').disabled = !value;
    $('status').textContent = options.find ? (input.split(options.find).length-1) + ' matches' : value ? 'Done' : 'Done · Empty result';
  } catch (err) {
    if (version !== revision) return;
    $('status').className = 'error';
    $('status').textContent = err.message;
  } finally {
    if (version === revision) $('run').disabled = false;
  }
};
$('copy').onclick = async () => {
  const version = revision;
  try {
    await navigator.clipboard.writeText($('output').value);
    if (version === revision) $('status').textContent = 'Copied';
  } catch {
    if (version !== revision) return;
    $('output').select();
    $('status').textContent = 'Result selected. Use your device’s Copy command.';
  }
};
$('clear').onclick = () => {
  drafts.delete(current.id);
  edit(current);
};
function leave() {
  if (!$('editor').hidden) {
    drafts.set(current.id, Object.fromEntries(
      [...$('editor').querySelectorAll('#input,select,input:not([type=file])')].map(el => [el.id,el.value])
    ));
    if (!recent.includes(current.id)) recent.push(current.id);
    recent.unshift(...recent.splice(recent.indexOf(current.id),1));
    invalidate();
    $('input').value = '';
    $('options').replaceChildren();
  }
  catalog();
}
$('back').onclick = () => {
  const index = [...$('grid').querySelectorAll('.open')].indexOf(lastButton);
  leave();
  ($('grid').querySelectorAll('.open')[index] || $('search')).focus();
};
$('search').oninput = leave;
if (navigator.platform.includes('Mac')) $('shortcut').textContent = '⌘ K';
document.onkeydown = e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    $('search').select();
    $('search').focus();
  } else if (e.key === 'Escape' && !$('editor').hidden) $('back').click();
  else if (e.target === $('search') && e.key === 'Enter') $('grid').querySelector('.open')?.click();
};
for (const [name, symbol] of Object.entries({'All tools':'grid',Favorites:'star',Recent:'clock',Text:'case',Developer:'code',Design:'contrast',Images:'image'})) {
  if (name === 'Text') $('nav').insertAdjacentHTML('beforeend','<small>Categories</small>');
  const btn = document.createElement('button');
  btn.innerHTML = icon(symbol) + name;
  btn.onclick = () => { group = name; $('search').value = ''; leave(); };
  $('nav').append(btn);
}
catalog();
