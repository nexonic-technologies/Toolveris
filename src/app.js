'use strict';

const $ = id => document.getElementById(id);
const symbols = {
  pdf:'M5 2h9l5 5v15H5z M14 2v6h5 M8 13h8 M8 17h6',
  crop:'M6 2v16h16 M2 6h16v16',
  turn:'M3 10a9 9 0 1 1 2 8 M3 3v7h7',
  adjust:'M3 6h18 M3 12h18 M3 18h18 M8 4v4 M17 10v4 M6 16v4',
  sheet:'M2 3h20v18H2z M12 3v18 M2 12h20',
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
  contrast:'M12 2a10 10 0 1 0 .01 0 M12 2v20 M16 6v12 M19 9v6',
  file:'M6 2h8l5 5v15H6z M14 2v5h5',
  archive:'M4 4h16v4H4z M5 8h14v12H5z M10 12h4',
  globe:'M12 2a10 10 0 1 0 .01 0 M2 12h20 M12 2a15 15 0 0 1 0 20 M12 2a15 15 0 0 0 0 20',
  table:'M3 4h18v16H3z M3 9h18 M3 14h18 M9 4v16 M15 4v16',
  diff:'M12 3v18 M4 8h5 M6.5 5.5v5 M15 16h5',
  sort:'M4 6h10 M4 12h7 M4 18h4 M17 4v16 M14 17l3 3 3-3',
  calc:'M5 3h14v18H5z M8 7h8 M8 12h2 M12 12h2 M16 12h0 M8 16h2 M12 16h2',
  net:'M12 3a9 9 0 1 0 .01 0 M6 12h12 M12 3v18',
  key:'M7 14a4 4 0 1 1 3-3l9 0v4h-3v-2h-2v2h-3',
  dice:'M4 4h16v16H4z M9 9h.01 M15 9h.01 M12 12h.01 M9 15h.01 M15 15h.01',
  audio:'M9 18V5l12-2v13 M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  shield:'M12 2l8 4v6c0 5-3.5 9-8 10-4.5-1-8-5-8-10V6z'
};
const icon = name => '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + symbols[name] + '"/></svg>';
const modes = {
  ...Object.fromEntries(Object.keys(printTools.handlers).map(id=>[id,['A4','Letter']])),
  'image.crop':['Square','Landscape 16:9','Portrait 4:5'],
  'image.convert':['JPEG','WebP','PNG'],
  'image.compress':['WebP','JPEG'],
  'image.transform':['Right 90°','Left 90°','Turn 180°','Mirror horizontal','Mirror vertical'],
  'image.contact':['3','2','4'],
  'pdf.images':['A4','Letter'],
  'pdf.text':['A4','Letter'],
  'data.format':['2 spaces','4 spaces','Compact'],
  'data.csv':['CSV to JSON','JSON to CSV','Inspect & format CSV'],
  'text.case':['Uppercase','Lowercase'],
  'text.diff':['Unified diff','Changes only'],
  'text.sort':['A to Z','Z to A','Natural (1, 2, 10)','Shortest first','Longest first'],
  'dev.regex':['Match details','Matched strings only'],
  'dev.uuid':['UUID v4','ULID (sortable)','URL-safe token (24 chars)'],
  'dev.timestamp':['Auto (sec / ms)','Seconds','Milliseconds'],
  'math.units':['Length','Mass','Temperature','Data','Area','Speed','Time'],
  'codec.base64':['Encode','Decode'],
  'codec.url':['Encode','Decode'],
  'security.digest':['SHA-256','SHA-384','SHA-512'],
  'security.hmac':['SHA-256','SHA-384','SHA-512'],
  'files.checksum':['SHA-256','SHA-384','SHA-512'],
  'archive.zip':['Deflate','Store'],
  'archive.inspect':['Inspect & verify CRC','Headers only'],
  'web.inspect':['Summary report','JSON report'],
  'everyday.random':['Pick from list','Roll dice','Flip coins'],
  'audio.trim':['Keep gain','Normalize to -1 dBFS'],
  'design.svg':['Sanitize & format','Sanitize & minify'],
  'design.gradient':['Linear','Radial','Conic'],
  'dev.url':['Inspect URL','Strip tracking params'],
  'dev.sql':['Format','Compact'],
  'dev.ini':['INI / ENV to JSON','JSON to INI','Redact secrets'],
  'codec.hex':['Text to Hex','Hex to Text','Text to Binary','Binary to Text'],
  'security.password':['Evaluate strength','Generate passphrase'],
  'math.base':['Auto','Decimal (10)','Hex (16)','Binary (2)','Octal (8)'],
  'text.slug':['kebab-case','snake_case','camelCase','PascalCase','CONSTANT_CASE'],
  'audio.tone':['Sine','Square','Triangle','Sawtooth'],
  'design.qr':['M','L'],
  'design.typography':['Major Third (1.250)','Minor Second (1.067)','Major Second (1.125)','Minor Third (1.200)','Perfect Fourth (1.333)','Golden Ratio (1.618)'],
  'dev.xml':['Format','Minify'],
  'dev.yaml':['YAML to JSON','JSON to YAML'],
  'security.totp':['SHA-1','SHA-256','SHA-512'],
  'security.sri':['SHA-384','SHA-256','SHA-512'],
  'math.matrix':['Transpose','Determinant & Trace','Inverse','Multiply (A × B)'],
  'math.percent':['Percent of','Percent change','What % is A of B','Markup & margin'],
  'time.duration':['Difference (A to B)','Add / subtract offset'],
  'text.morse':['Encode','Decode'],
  'image.watermark':['Bottom right','Center','Tiled'],
  'image.border':['Solid color','Transparent'],
  'design.boxshadow':['Drop shadow','Inset'],
  'dev.htmlentities':['Encode reserved','Encode non-ASCII','Decode'],
  'dev.jsonschema':['Infer schema','Validate against schema'],
  'codec.rot':['ROT13','Caesar shift','ROT47'],
  'security.uuidv5':['DNS','URL','OID','X500','Custom UUID'],
  'security.aes':['Encrypt','Decrypt'],
  'math.geometry':['Circle','Rectangle','Triangle (3 sides)','Sphere','Cylinder','Cone'],
  'math.roman':['Auto','Number to Roman','Roman to Number'],
  'business.roi':['ROI & CAGR','Break-even'],
  'business.salary':['Annual','Monthly','Bi-weekly','Weekly','Daily','Hourly'],
  'web.opengraph':['website','article','product'],
  'text.redact':['All standard patterns','Emails','IPv4 addresses','Bearer / tokens'],
  'text.nato':['Encode','Decode'],
  'data.ndjson':['NDJSON to JSON array','JSON array to NDJSON','Validate lines'],
  'image.filter':['Grayscale','Sepia','Invert','Blur (Box 3x3)','Sharpen'],
  'image.pixelate':['Full image','Center 50%','Top strip','Bottom strip'],
  'image.ico':['Standard (16, 32, 48 px)','Single 32 px','Desktop suite (16, 32, 48, 64 px)'],
  'audio.speed':['Keep channels','Mix to mono'],
  'design.palette':['Complementary','Analogous','Triadic','Split-complementary','Tetradic','Monochromatic'],
  'security.pbkdf2':['SHA-256','SHA-512'],
  'security.ecdsa':['Generate keypair','Sign text','Verify signature'],
  'codec.base32':['Encode (RFC 4648)','Decode (RFC 4648)','Base32hex Encode','Base32hex Decode'],
  'codec.punycode':['Unicode to Punycode (IDNA)','Punycode to Unicode'],
  'dev.graphql':['Format','Minify'],
  'dev.envdiff':['Show values','Mask values'],
  'web.cookies':['Parse Set-Cookie / Cookie header','Build Set-Cookie header'],
  'eng.bandwidth':['Mbps (megabits/s)','Gbps (gigabits/s)','Kbps (kilobits/s)','MB/s (megabytes/s)','MiB/s (mebibytes/s)'],
  'text.frequency':['Words','Characters','Lines','Bigrams'],
  'image.stitch':['Horizontal strip','Vertical stack'],
  'design.bezier':['easeOutCubic','easeInOutSine','easeOutExpo','easeInBack','springOvershoot','Custom input'],
  'design.grid':['Auto-fit cards','Fixed columns'],
  'security.hkdf':['SHA-256','SHA-512'],
  'security.rsa':['Generate RSA-OAEP 2048','Encrypt','Decrypt'],
  'security.jwtsign':['Sign HS256','Sign HS384','Sign HS512','Verify HMAC JWT'],
  'codec.base58':['Encode','Decode','Base58Check Encode','Base58Check Decode'],
  'dev.css':['Format','Minify','List CSS variables'],
  'dev.json2ts':['TypeScript interfaces','JSDoc typedefs'],
  'web.manifest':['Inspect manifest','Generate starter manifest'],
  'web.cors':['Inspect CORS headers','Build CORS headers'],
  'math.complex':['Analyze single z','Add (A + B)','Subtract (A - B)','Multiply (A × B)','Divide (A ÷ B)'],
  'eng.decibel':['dB to Linear Ratios','Amplitude ratio to dB','Power ratio to dB','dBm to Watts & Vrms','Watts to dBm & Vrms'],
  'business.compound':['Monthly','Quarterly','Annually','Daily'],
  'text.mdtable':['Align Markdown table','CSV / TSV to Markdown table'],
  'text.extract':['Emails','URLs','IPv4 addresses','Numbers'],
  'image.posterize':['Posterize RGB','Binary Threshold'],
  'audio.gain':['Gain + soft limiter','Gain (hard clip)','Invert phase (-1)','Swap L/R channels'],
  'audio.normalize':['Peak normalize','RMS loudness','Remove DC offset'],
  'design.pattern':['Dots','Grid','Diagonal stripes','Checkerboard'],
  'design.keyframes':['Fade slide up','Pulse glow','Bounce','Spin','Shimmer'],
  'codec.unicode':['NFC','NFD','NFKC','NFKD'],
  'codec.qp':['Encode','Decode'],
  'codec.ascii85':['Ascii85 Encode','Ascii85 Decode','Z85 Encode','Z85 Decode'],
  'dev.json_flatten':['Flatten dot paths','Unflatten to nested JSON'],
  'web.hreflang':['Check x-default','Skip x-default check'],
  'web.rss':['Audit RSS/Atom XML','Generate starter RSS 2.0 XML'],
  'math.bitwise':['AND (A & B)','OR (A | B)','XOR (A ^ B)','NOT (~A)','Left shift (A << B)','Right shift (A >>> B)'],
  'math.interpolate':['Linear & Smoothstep','Map range [inMin, inMax] → [a, b]'],
  'eng.crc':['UTF-8 text','Hex bytes'],
  'text.sanitize':['All safe normalizations','Strip zero-width & control chars','Straighten smart quotes & dashes','Strip accents / diacritics','Collapse spaces & blank lines'],
  'text.template':['Raw values','HTML-escape values'],
  'image.tilt':['Transparent background','Solid white matte'],
  'audio.dither':['16-bit PCM (TPDF dither)','8-bit unsigned (TPDF dither)'],
  'design.shadowtext':['Soft drop','Crisp 3D extrude','Neon glow','Letterpress'],
  'dev.editorconfig':['Inspect .editorconfig','Generate .editorconfig'],
  'codec.varint':['Encode Unsigned LEB128','Decode Unsigned LEB128','Encode ZigZag Signed LEB128','Decode ZigZag Signed LEB128'],
  'codec.bcd':['Decimal to Gray & BCD','Gray code binary to Decimal','8421 Packed BCD to Decimal'],
  'dev.redirects':['Nginx return/rewrite','Apache .htaccess','Netlify _redirects','JSON redirects'],
  'data.pivot':['Summary table','JSON summary'],
  'web.meta_robots':['Inspect meta / X-Robots-Tag','Build meta & header'],
  'math.sets':['All summaries & sets','Intersection (A ∩ B)','Union (A ∪ B)','Difference (A \\ B)','Symmetric diff (A Δ B)'],
  'eng.checkdigit':['Luhn Mod-10','EAN-13 / ISBN-13','ISBN-10','IBAN Mod-97'],
  'time.workdays':['Count business days (A to B)','Add business days to start'],
  'data.listjoin':["SQL IN ('a', 'b')",'JSON string array','Quoted CSV line','Markdown checklist','Custom wrapper'],
  'image.noise':['Film grain (luma)','Color speckle','Salt & pepper'],
  'design.radius':['Organic Blob','Squircle','Leaf','Pill','Custom radii'],
  'design.spacing':['4px UI Grid (12 stops)','Geometric 1.5x'],
  'dev.systemd':['Inspect .service unit','Generate hardened .service'],
  'security.otpuri':['Parse otpauth:// URI','Build otpauth:// URI'],
  'codec.netstring':['Encode Netstring','Decode Netstring'],
  'codec.base91':['Encode','Decode'],
  'dev.tsconfig':['Audit pasted tsconfig','Strict Node 22 ESM','Strict Browser / Bundler'],
  'data.transpose':['Comma-delimited (CSV)','Tab-delimited (TSV)'],
  'data.jsondedup':['Keep first duplicate','Keep last duplicate'],
  'web.securitytxt':['Inspect security.txt','Generate security.txt'],
  'web.preload':['preload','prefetch','preconnect','dns-prefetch','modulepreload'],
  'math.distribution':['Normal Z-score & CDF','Binomial (k, n, p)','Poisson (k, lambda)'],
  'eng.resistor':['4-band color code → Ω','Series & Parallel network'],
  'time.iso_interval':['Parse ISO 8601 duration','Build ISO 8601 duration'],
  'text.doccomment':['JSDoc /** ... */','CSS / C /* ... */','Line // ...','Python / Shell #','SQL --','HTML <!-- ... -->'],
  'text.grep':['Keep matches (contains)','Invert (exclude matches)','Match regex','Invert regex'],
  'image.edges':['Sobel edges','Emboss (3x3)'],
  'audio.filter':['Low-pass filter','High-pass filter'],
  'audio.sweep':['Logarithmic chirp','Linear chirp'],
  'design.filters':['filter','backdrop-filter'],
  'design.clippath':['Hexagon','Octagon','Triangle','Chevron right','Chamfer card','Inset rounded'],
  'codec.uuencode':['UUencode','UUdecode'],
  'data.csvfilter':['Contains','Equals','Greater than (>)','Less than (<)'],
  'data.xmljson':['XML to JSON','JSON to XML'],
  'web.cachecontrol':['Inspect Cache-Control','Build Cache-Control header'],
  'web.viewport':['Audit viewport meta','Generate accessible viewport meta'],
  'eng.kinematics':['SUVAT 1D motion (u, a, t)','Projectile trajectory (v, angle)'],
  'everyday.pace':['5K','10K','1 mile','Half marathon (21.0975 km)','Marathon (42.195 km)','Custom km'],
  'text.titlecase':['Title Case (AP / Chicago)','Sentence case'],
  'text.cut':['Comma (,)','Tab','Whitespace','Colon (:)','Pipe (|)'],
  'image.channel':['Red grayscale','Green grayscale','Blue grayscale','Alpha mask','Luminance (Rec.709)','Red tinted','Green tinted','Blue tinted'],
  'image.halftone':['Ink dots on light','Light dots on dark'],
  'audio.tremolo':['Sine LFO','Triangle LFO','Square LFO'],
  'design.scrollbar':['Custom element (.scroll)','Root scrollbar (:root)'],
  'design.skeleton':['Card placeholder','Text lines','Avatar circle'],
  'design.tokens':['Design Tokens JSON → CSS vars','CSS vars → Design Tokens JSON'],
  'dev.ddl2ts':['TypeScript interfaces','JSON Schema (Draft 2020-12)'],
  'dev.mdtoc':['Bullet list','Numbered list'],
  'codec.hexdump':['Text → Hex dump','Hex dump → UTF-8 text'],
  'codec.polyline':['Decode Polyline → Coords','Encode Coords → Polyline'],
  'dev.notices':['Markdown (THIRD_PARTY_NOTICES.md)','Plain text summary'],
  'dev.jsonpaths':['All leaf paths','Non-null leaves only'],
  'data.csvprofile':['Comma (CSV)','Semicolon (;)','Tab (TSV)'],
  'data.ndjsonfilter':['Equals (=)','Not equals (!=)','Contains','Greater than (>)','Less than (<)','Exists (non-null)'],
  'web.permissions':['Build Permissions-Policy header','Audit header'],
  'math.sequences':['Arithmetic (a + (n-1)d)','Geometric (a × r^(n-1))','Fibonacci-like (f0, f1)'],
  'text.box':['Single line (┌─┐)','Double line (╔═╗)','Rounded (╭─╮)','Heavy (┏━┓)','ASCII (+-+)'],
  'dev.jsonstring':['Stringify (Escape text → JSON string)','Unstringify (Decode JSON string → raw text)'],
  'dev.htmlformat':['Format (2 spaces)','Format (4 spaces)','Minify HTML'],
  'dev.gitref':['All commands','Read-only / Safe only'],
  'design.placeholder':['Minimal solid','Crosshair & border'],
  'codec.escape':['Escape (JS / C / Python)','Escape Shell POSIX ($\'...\')','Unescape string literal'],
  'codec.cipher':['Caesar cipher','Atbash (A ↔ Z)','Vigenère Encode','Vigenère Decode','Caesar brute-force (all 25 shifts)'],
  'codec.pipeline':['Run recipe steps','Final output only','Export recipe JSON'],
  'codec.filebase64':['File → Data URI & Base64','Base64 / Data URI → Download file'],
  'codec.compress':['GZip compress → Base64','GZip decompress (Base64)','Zlib compress → Base64','Zlib decompress (Base64)','Raw Deflate compress → Base64','Raw Deflate decompress (Base64)'],
  'files.bulkrename':['Literal replace','Regex replace'],
  'archive.tar':['Create .tar.gz archive','Create uncompressed .tar','Inspect .tar / .tar.gz archive'],
  'security.legacyhash':['Both MD5 & SHA-1','MD5 only','SHA-1 only'],
  'security.sha3':['SHA3-256','SHA3-224','SHA3-384','SHA3-512','Keccak-256 (original)'],
  'files.encrypt':['Encrypt file → .tve (AES-256-GCM)','Decrypt .tve file → Original'],
  'security.basicauth':['Encode header','Decode header'],
  'security.secretbox':['Seal secret envelope','Unseal encrypted note'],
  'design.wifiqr':['Wi-Fi network (WPA/WPA2)','vCard contact','Custom structured QR'],
  'text.lines':['Add prefix & suffix','Reverse line order','Shuffle lines (random)','Trim edges & collapse spaces','Number lines','Repeat text N times','Truncate lines'],
  'text.lorem':['Paragraphs (plain text)','HTML <p> blocks','Sentences','Words','Markdown bullets'],
  'text.numeronym':['Single token per line','Preserve multi-word spacing'],
  'text.fancy':['Mathematical Bold','Mathematical Italic','Mathematical Monospace','Mathematical Sans Bold','Fullwidth (ＡＢＣ)','Circled (ⒶⒷⒸ)','Upside down (flip)','Normalize styled Unicode → ASCII'],
  'text.emoji':['Inspect pasted characters (code points & HTML)','Search offline emoji & symbol catalog'],
  'text.emaillist':['Strip Gmail dots & +tags','Keep +tags verbatim'],
  'net.ipv6ula':['Random RFC 4193 ULA prefix (fd00::/8)','MAC → Modified EUI-64 Link-Local'],
  'image.alphacheck':['Checkerboard alpha preview','Highlight semi-transparent halo (magenta)'],
  'image.roundcorners':['Rounded rectangle','Circle avatar (1:1)'],
  'image.idphoto':['4×6 Print Sheet — US 2×2" (4 copies)','Single US Passport (2×2 in · 600×600)','Single Schengen / UK (35×45 mm · 413×531)','4×6 Print Sheet — 35×45mm (6 copies)'],
  'image.cvdsim':['Deuteranopia (no M-cones)','Protanopia (no L-cones)','Tritanopia (no S-cones)','Achromatopsia (monochrome)'],
  'audio.eq':['Vocal Clarity','Bass Boost','Podcast Warmth','Treble Air','Custom slider gains'],
  'data.htmltable':['HTML <table> → Markdown','HTML <table> → CSV','HTML <table> → JSON','CSV → HTML <table>'],
  'math.numwords':['Number → English words','English words → Number'],
  'math.round':['Half-Even (Banker\'s rounding)','Half-Up (standard)','Floor (toward -∞)','Ceil (toward +∞)','Truncate (toward 0)','Significant figures'],
  'everyday.materials':['Wall Paint (metric m²)','Flooring Tile (cm)'],
  'business.cagr':['CAGR (Compound Annual Growth Rate)','SIP Monthly Plan'],
  'everyday.fuel':['Trip Fuel & Cost Split','Convert economy (L/100km / MPG)'],
  'net.hosts':['Audit & normalize','Normalize only'],
  'dev.pathinspect':['POSIX (:)','Windows (;)','Newline list'],
  'image.textcard':['Ocean Blue','Emerald Slate','Paper Light','Night Charcoal']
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
    const badge = document.createElement('span');
    badge.className = 'symbol ' + t.category;
    badge.innerHTML = icon(t.icon);
    const titleEl = document.createElement('strong');
    titleEl.textContent = t.display_name;
    const descEl = document.createElement('small');
    descEl.textContent = t.capability_definition;
    open.append(badge, titleEl, descEl);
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
  pageTools.cancel();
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

function syncUnitOptions(cat) {
  const list = cat === 'Temperature' ? ['°C','°F','K'] : Object.keys(utilities.UNIT_TABLES[cat] || {});
  for (const [el, def] of [[$('from'), list[0]], [$('to'), list[1] || list[0]]]) {
    if (!el) continue;
    el.replaceChildren();
    for (const u of list) el.add(new Option(u, u));
    el.value = def;
  }
}

function edit(tool) {
  current = tool;
  invalidate();
  $('input').value = '';
  $('other').value = '';
  const dualInput = ['text.diff','files.csvdiff','math.prime','math.matrix','dev.jsonschema','dev.gitignore','security.ecdsa','dev.diffjson','dev.envdiff','security.rsa','math.complex','dev.semver_range','text.template','math.sets','text.similarity','dev.uritemplate','dev.jsonmerge','math.vector','dev.glob','math.haversine','dev.sqlparams'].includes(tool.id);
  $('otherWrap').hidden = !dualInput;
  const dualLabels = {
    'text.diff':['Original text','Modified text'],
    'files.csvdiff':['Original CSV','Modified CSV'],
    'math.prime':['Integer A','Integer B (optional for GCD/LCM)'],
    'math.matrix':['Matrix A','Matrix B (for A × B)'],
    'dev.jsonschema':['JSON data','JSON Schema (for validation)'],
    'dev.gitignore':['.gitignore rules','File paths (one per line)'],
    'security.ecdsa':['Message text','P-256 JWK key (for sign / verify)'],
    'dev.diffjson':['Original JSON (A)','Modified JSON (B)'],
    'dev.envdiff':['Original .env (A)','Modified .env (B)'],
    'security.rsa':['Plaintext or ciphertext (base64url)','RSA JWK key (public / private)'],
    'math.complex':['Complex number A (e.g. 3 + 4i)','Complex number B (for binary op)'],
    'dev.semver_range':['Versions (one per line or comma)','SemVer range (e.g. ^1.2.0 || >=2.0.0)'],
    'text.template':['Template ({{var|default}})','JSON variables object'],
    'math.sets':['Set A (one item per line or comma)','Set B (one item per line or comma)'],
    'text.similarity':['String A','String B'],
    'dev.uritemplate':['RFC 6570 URI template','JSON variables object'],
    'dev.jsonmerge':['Target JSON (A)','JSON Merge Patch (B)'],
    'math.vector':['Vector A (x, y, z)','Vector B (x, y, z)'],
    'dev.glob':['Glob patterns (one per line)','File paths (one per line)'],
    'math.haversine':['Point A (lat, lon) or 2 lines','Point B (lat, lon, optional)'],
    'dev.sqlparams':['Parameterized SQL (use ?, $1, or :name)','Parameters JSON array or object']
  };
  $('inputLabel').textContent = dualInput ? dualLabels[tool.id][0] : 'Input';
  $('otherWrap').querySelector('label').textContent = dualInput ? dualLabels[tool.id][1] : 'Modified text';
  $('output').parentElement.hidden = false;
  $('catalog').hidden = true;
  $('editor').hidden = false;
  $('title').textContent = tool.display_name;
  $('description').textContent = tool.capability_definition;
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
    return el;
  };
  const id = tool.id;
  const printPrompt = id.startsWith('pdf.') && printTools.prompts[id.slice(4)];
  const mediaTool = Object.hasOwn(photoTools.handlers,id) || Object.hasOwn(printTools.handlers,id) || Object.hasOwn(media.handlers,id) || ['image.watermark','image.border','image.filter','image.pixelate','image.ico','image.compare','image.stitch','image.histogram','image.sprite','image.posterize','image.tilt','image.duotone','image.noise','image.vignette','image.edges','image.split','image.channel','image.halftone','image.alphacheck','image.colorswap','image.tonemap','image.sharpen','image.roundcorners','image.idphoto','image.cvdsim','image.gif'].includes(id);
  const audioFileTool = ['audio.inspect','audio.trim','audio.waveform','audio.reverse','audio.speed','audio.join','audio.silence','audio.gain','audio.normalize','audio.dither','audio.bitcrush','audio.delay','audio.filter','audio.pan','audio.tremolo','audio.eq'].includes(id);
  const fileTool = id === 'files.checksum' || id === 'archive.zip' || id === 'archive.inspect' || id === 'security.sri' || ['codec.filebase64','files.strings','files.bulkrename','files.duplicates','archive.tar','files.encrypt'].includes(id) || audioFileTool;
  const multi = ['pdf.proof','pdf.images','image.contact','archive.zip','image.compare','image.stitch','audio.join','image.sprite','files.bulkrename','files.duplicates','archive.tar','image.gif'].includes(id);
  const pageTool=Object.hasOwn(pageTools.handlers,id);
  const previewOnly = pageTool || mediaTool || id === 'archive.zip' || ['audio.trim','audio.tone','audio.waveform','audio.reverse','audio.speed','audio.join','audio.silence','audio.gain','audio.normalize','audio.dither','audio.dtmf','audio.bitcrush','audio.delay','audio.filter','audio.sweep','audio.pan','audio.tremolo','audio.eq','files.encrypt'].includes(id);
  const hideSource = previewOnly || id === 'design.contrast' || id === 'design.gradient' || id === 'design.typography' ||
    id === 'design.boxshadow' || id === 'design.aspect' || id === 'design.glass' || id === 'design.grid' ||
    id === 'design.clamp' || id === 'design.pattern' || id === 'design.keyframes' || id === 'design.shadowtext' || id === 'design.radius' || id === 'design.spacing' ||
    id === 'design.filters' || id === 'design.clippath' || id === 'design.focusring' || id === 'design.scrollbar' || id === 'design.skeleton' || id === 'design.placeholder' ||
    id === 'files.checksum' || id === 'archive.inspect' || id === 'audio.inspect' || id === 'files.strings' || id === 'files.duplicates' || id === 'archive.tar' ||
    id === 'security.totp' || id === 'security.pbkdf2' || id === 'security.hkdf' || id === 'security.basicauth' || id === 'dev.uuid' || id === 'math.loan' || id === 'math.percent' ||
    id === 'security.password' || id === 'math.geometry' || id === 'math.quadratic' || id === 'math.combinatorics' || id === 'math.bitwise' || id === 'math.interpolate' || id === 'math.distribution' || id === 'math.sequences' ||
    id === 'eng.ohm' || id === 'eng.bandwidth' || id === 'eng.kinematics' || id === 'eng.battery' || id === 'everyday.pace' || id === 'everyday.materials' || id === 'everyday.fuel' || id === 'business.roi' || id === 'business.salary' || id === 'business.compound' || id === 'business.prorate' || id === 'business.cagr' || id === 'web.opengraph' || id === 'web.browsercaps' || id === 'text.lorem';
  $('imagePreview').hidden = !(previewOnly || id === 'design.qr' || id === 'design.barcode' || id === 'design.wifiqr' || id === 'image.textcard');
  $('panes').hidden = $('copy').hidden = previewOnly || id === 'design.qr' || id === 'design.barcode' || id === 'design.wifiqr' || id === 'image.textcard';
  if (id === 'design.qr' || id === 'design.barcode' || id === 'design.wifiqr' || id === 'image.textcard') { $('panes').hidden = false; $('output').parentElement.hidden = true; }
  if (pageTool) {
    const picker=field('file',id==='pdf.merge'?'Choose 2–12 PDFs':'Choose a PDF','file','');
    picker.accept='.pdf,application/pdf';
    if (id==='pdf.merge') {
      picker.multiple=true;
      field('layout','Combine pages','select',['Append','Interleave']);
      const list=document.createElement('ol');
      list.className='pdfOrder';
      $('options').append(list);
      picker.onchange=()=>{
        const files=Array.from(picker.files);
        list.replaceChildren();
        if (files.length>12) {
          $('status').textContent='Choose up to 12 files.';
          return;
        }
        function move(i,step) {
          const dt=new DataTransfer();
          [files[i],files[i+step]]=[files[i+step],files[i]];
          for (const file of files) dt.items.add(file);
          picker.files=dt.files;
          invalidate();
          picker.onchange();
          list.children[i+step].focus();
        }
        files.forEach((file,i)=>{
          const row=document.createElement('li');
          row.tabIndex=-1;
          const name=document.createElement('b');
          name.textContent=(i+1)+'. '+file.name;
          row.append(name);
          for (const step of [-1,1]) {
            const button=document.createElement('button');
            button.textContent=step<0?'Up':'Down';
            button.setAttribute('aria-label','Move '+file.name+' '+button.textContent.toLowerCase());
            button.disabled=!files[i+step];
            button.onclick=()=>move(i,step);
            row.append(button);
          }
          list.append(row);
        });
      };
    }
    if (id==='pdf.split') {
      const size=field('groupSize','Pages per PDF','number','1');
      const cuts=field('splitAfter','Or split after pages','text','');
      cuts.placeholder='Example: 3, 7, 10';
      cuts.oninput=()=>{ size.disabled=!!cuts.value.trim(); };
    }
    if (id==='pdf.extract') field('action','Selection','select',['Keep in order','Exclude']);
    if (['pdf.extract','pdf.rotate','pdf.crop'].includes(id)) {
      const range=field('pageRange','Pages · all or 1, 3-5, 8','text',id==='pdf.extract'?'1':'all');
      range.autocomplete='off';
    }
    if (id==='pdf.rotate') field('turn','Clockwise degrees','select',['90','180','270']);
    if (id==='pdf.crop') field('inset','Inset all edges (points)','number','18');
    if (id==='pdf.number') field('firstNumber','First number','number','1');
    if (id==='pdf.blank') field('insertAfter','After page (0 for start)','number','0');
  } else if (mediaTool) {
    if (id === 'pdf.text' || printPrompt) {
      if (id === 'pdf.checklist') field('sheetTitle','Heading','text','Checklist');
      if (id === 'pdf.calendar') field('weekStart','Week starts on','select',['Monday','Sunday']);
      if (!printPrompt) field('direction','Writing direction','select',['Left to right','Right to left']);
      const label = document.createElement('label');
      label.className = 'document';
      label.textContent = printPrompt || 'Document text';
      const area = document.createElement('textarea');
      area.id = 'documentText';
      area.dir = 'auto';
      area.placeholder = ({
        'pdf.calendar':'2027-02', 'pdf.cards':'Capital of Japan | Tokyo', 'pdf.labels':'Studio | Box 12',
        'pdf.checklist':'Review draft\nSend final copy'
      })[id] || 'Paste or type your document…';
      label.append(area);
      $('options').append(label);
    } else {
      const picker = field('file',multi?'Choose images':'Choose an image','file','');
      picker.accept = 'image/png,image/jpeg,image/webp';
      picker.multiple = multi;
      if (multi) field('order','Order','select',['Selection','Filename']);
    }
    if (id === 'image.resize') {
      field('width','Max width (px)','number','1200');
      field('height','Max height (px)','number','1200');
    }
    if (id === 'image.adjust') {
      field('light','Brightness (%)','number','110');
      field('contrast','Contrast (%)','number','100');
      field('saturation','Saturation (%)','number','100');
    }
    if (id === 'image.convert') field('quality','Quality (%)','number','90');
    if (id === 'image.compress') field('target','Target size (KiB)','number','150');
  } else if (fileTool) {
    const picker = field('file',multi?'Choose files':audioFileTool?'Choose a WAV file':id==='security.sri'?'Optional file':'Choose a file','file','');
    picker.multiple = multi;
    if (id === 'archive.inspect') picker.accept = '.zip,application/zip';
    if (id === 'archive.tar') picker.accept = '.tar,.tar.gz,.tgz,application/x-tar,application/gzip';
    if (audioFileTool) picker.accept = '.wav,audio/wav,audio/x-wav';
  }
  const labels = {
    'image.transform':'Transform','image.convert':'Format','image.compress':'Format',
    'image.crop':'Center crop','image.contact':'Columns','pdf.images':'Paper','pdf.text':'Paper',
    'files.checksum':'Algorithm','security.digest':'Algorithm','security.hmac':'Algorithm',
    'security.totp':'Algorithm','security.sri':'Algorithm',
    'archive.zip':'Compression','archive.inspect':'Mode','web.inspect':'Output',
    'math.units':'Category','dev.timestamp':'Input unit','everyday.random':'Mode',
    'audio.trim':'Gain','audio.tone':'Waveform','design.qr':'ECC level',
    'design.typography':'Scale ratio','design.gradient':'Type','math.base':'Input base',
    'math.matrix':'Operation','math.percent':'Mode','time.duration':'Mode',
    'image.watermark':'Position','image.border':'Background','design.boxshadow':'Style',
    'security.uuidv5':'Namespace','security.aes':'Action','math.geometry':'Shape',
    'business.roi':'Calculation','business.salary':'Input period','web.opengraph':'og:type',
    'image.filter':'Filter','image.pixelate':'Region','image.ico':'Icon sizes',
    'audio.speed':'Channels','design.palette':'Harmony','security.pbkdf2':'Hash',
    'security.ecdsa':'Action','codec.punycode':'Direction','dev.envdiff':'Secret display',
    'web.cookies':'Action','eng.bandwidth':'Speed unit','text.frequency':'Token unit',
    'image.stitch':'Layout','design.bezier':'Preset','design.grid':'Layout',
    'security.hkdf':'Hash','security.rsa':'Action','security.jwtsign':'Action',
    'dev.json2ts':'Output','web.manifest':'Action','web.cors':'Action',
    'math.complex':'Operation','eng.decibel':'Conversion','business.compound':'Compounding',
    'text.mdtable':'Mode','text.extract':'Token type',
    'image.posterize':'Mode','audio.gain':'Effect','audio.normalize':'Method',
    'design.pattern':'Pattern','design.keyframes':'Animation','codec.unicode':'Normalization form',
    'dev.json_flatten':'Direction','web.hreflang':'Fallback rule','web.rss':'Action',
    'math.bitwise':'Operator','math.interpolate':'Mode','eng.crc':'Input format',
    'text.sanitize':'Cleanup mode','text.template':'Escaping',
    'image.tilt':'Canvas edge','audio.dither':'Bit depth','design.shadowtext':'Preset',
    'dev.editorconfig':'Action','codec.varint':'Operation','codec.bcd':'Conversion',
    'dev.redirects':'Target format','data.pivot':'Output','web.meta_robots':'Action',
    'math.sets':'Operation','eng.checkdigit':'Algorithm','time.workdays':'Mode','data.listjoin':'Output format',
    'image.noise':'Grain style','design.radius':'Shape preset','design.spacing':'Scale system',
    'dev.systemd':'Action','security.otpuri':'Action','codec.netstring':'Action','dev.tsconfig':'Action / preset',
    'data.transpose':'Delimiter','data.jsondedup':'Duplicate rule','web.securitytxt':'Action',
    'web.preload':'Resource hint rel','math.distribution':'Distribution','eng.resistor':'Calculation',
    'time.iso_interval':'Action','text.doccomment':'Comment style','text.grep':'Match rule',
    'image.edges':'Edge kernel','audio.filter':'Filter type','audio.sweep':'Sweep curve',
    'design.filters':'CSS property','design.clippath':'Polygon shape','codec.uuencode':'Action',
    'data.csvfilter':'Filter rule','data.xmljson':'Direction','web.cachecontrol':'Action',
    'web.viewport':'Action','eng.kinematics':'Physics model','everyday.pace':'Distance preset',
    'text.titlecase':'Casing rule','text.cut':'Delimiter',
    'image.channel':'Channel','image.halftone':'Polarity','audio.tremolo':'LFO wave',
    'design.scrollbar':'Selector scope','design.skeleton':'Variant','design.tokens':'Direction',
    'dev.ddl2ts':'Output','dev.mdtoc':'List style','codec.hexdump':'Direction',
    'codec.polyline':'Direction','dev.notices':'Output','dev.jsonpaths':'Null handling',
    'data.csvprofile':'Delimiter','data.ndjsonfilter':'Predicate','web.permissions':'Action',
    'math.sequences':'Sequence type','text.box':'Frame style',
    'dev.jsonstring':'Action','dev.htmlformat':'Formatting','dev.gitref':'Filter',
    'design.placeholder':'Style','codec.escape':'Mode','codec.cipher':'Cipher',
    'codec.pipeline':'Run mode','codec.filebase64':'Action','codec.compress':'Algorithm & action',
    'files.bulkrename':'Match mode','archive.tar':'Action','security.legacyhash':'Algorithms',
    'security.sha3':'Digest variant','files.encrypt':'Action','security.basicauth':'Action',
    'security.secretbox':'Action','design.wifiqr':'Payload type','text.lines':'Line operation',
    'text.lorem':'Output format','text.numeronym':'Grouping','text.fancy':'Style',
    'text.emoji':'Mode','text.emaillist':'Gmail & +tag handling','net.ipv6ula':'Generator',
    'image.alphacheck':'Inspection view','image.roundcorners':'Shape','image.idphoto':'Print format',
    'image.cvdsim':'Vision simulation','audio.eq':'Preset / gains','data.htmltable':'Conversion',
    'math.numwords':'Direction','math.round':'Rounding mode','everyday.materials':'Project type',
    'business.cagr':'Calculation','everyday.fuel':'Mode','net.hosts':'Mode',
    'dev.pathinspect':'Output separator','image.textcard':'Card theme'
  };
  if (modes[id]) field('mode',id.startsWith('pdf.') ? 'Paper' : labels[id] || 'Format','select',modes[id]);
  if (id === 'data.csvcolumns') {
    field('columns','Column list (name/# or header=value)','text','1, 2');
    field('sep','Delimiter','select',['Comma (,)','Semicolon (;)','Tab (TSV)']);
  }
  if (id === 'design.placeholder') {
    field('width','Width (px)','number','640');
    field('height','Height (px)','number','360');
    field('bgColor','Background color','color','#e2e8f0');
    field('fgColor','Text color','color','#334155');
    field('label','Custom caption (optional)','text','');
  }
  if (id === 'codec.cipher') {
    field('shift','Caesar shift (-25 to +25)','number','3');
    field('key','Vigenère keyword (A–Z)','text','KEY');
  }
  if (id === 'codec.pipeline') field('recipe','Pipeline steps (comma-separated)','text','trim, lowercase, base64_encode');
  if (id === 'files.strings') field('minLen','Minimum characters (3–64)','number','4');
  if (id === 'files.bulkrename') {
    field('find','Find text / regex','text','');
    field('replace','Replace with ({n} = seq)','text','');
    field('prefix','Filename prefix','text','');
    field('suffix','Stem suffix','text','');
    field('startNum','Start sequence #','number','1');
  }
  if (id === 'files.encrypt' || id === 'security.secretbox') {
    field('passphrase','Passphrase (not saved)','password','');
    if (id === 'security.secretbox') field('label','Optional unencrypted label','text','');
  }
  if (id === 'security.basicauth') {
    field('username','Username (encode)','text','user');
    field('password','Password (not saved)','password','');
  }
  if (id === 'design.wifiqr') {
    field('ssid','Network SSID or Contact Name','text','Toolveris-Guest');
    field('security','Security (Wi-Fi)','select',['WPA','WEP','nopass']);
    field('wifiPass','Wi-Fi password (not saved)','password','');
    field('hidden','SSID visibility','select',['Visible SSID','Hidden SSID']);
    field('contactTel','Phone (vCard)','text','');
    field('contactEmail','Email (vCard)','text','');
  }
  if (id === 'text.lines') {
    field('prefix','Line prefix','text','');
    field('suffix','Line suffix','text','');
    field('repeatCount','Repeat N times','number','3');
    field('maxChars','Truncate length','number','80');
  }
  if (id === 'text.lorem') field('count','Count (1–200)','number','3');
  if (id === 'text.phone') field('defaultCountry','Default country dialing code','text','1');
  if (id === 'image.colorswap') {
    field('fromColor','Target color','color','#315bdd');
    field('toColor','Replacement color','color','#087360');
    field('tolerance','Color tolerance (0–255)','number','45');
  }
  if (id === 'image.tonemap') {
    field('gamma','Gamma (0.2–4.0)','number','1.0');
    field('shadows','Shadows (-100 to +100)','number','15');
    field('highlights','Highlights (-100 to +100)','number','-10');
    field('warmth','Warmth (-100 to +100)','number','0');
  }
  if (id === 'image.sharpen') {
    field('amount','Sharpen amount (10–400%)','number','120');
    field('threshold','Noise threshold (0–64)','number','4');
  }
  if (id === 'image.roundcorners') field('radius','Corner radius (px)','number','32');
  if (id === 'image.gif') {
    field('delayMs','Frame delay (ms)','number','400');
    field('loopCount','Loop count (0 = forever)','number','0');
  }
  if (id === 'audio.eq') {
    field('g60','60 Hz gain (dB)','number','0');
    field('g250','250 Hz gain (dB)','number','0');
    field('g1k','1 kHz gain (dB)','number','0');
    field('g4k','4 kHz gain (dB)','number','0');
    field('g10k','10 kHz gain (dB)','number','0');
  }
  if (id === 'time.age') field('targetDate','Target date YYYY-MM-DD (blank=today)','text','');
  if (id === 'math.round') field('decimals','Decimal places / sigfigs','number','2');
  if (id === 'everyday.materials') {
    field('length','Room length (m)','number','5');
    field('width','Room width (m)','number','4');
    field('height','Wall height (m)','number','2.8');
    field('openings','Doors & windows area (m²)','number','3.5');
    field('coats','Paint coats','number','2');
    field('tileCm','Tile side (cm)','number','60');
    field('waste','Waste margin (%)','number','10');
  }
  if (id === 'business.cagr') {
    field('startVal','Start value / Monthly SIP','number','10000');
    field('endVal','End value (CAGR)','number','18500');
    field('ratePct','Annual return % (SIP)','number','8');
    field('years','Years','number','5');
  }
  if (id === 'everyday.fuel') {
    field('distanceKm','Trip distance (km)','number','350');
    field('economy','Fuel consumption / economy','number','7.2');
    field('econUnit','Input economy unit','select',['L/100km','km/L','US MPG','UK MPG']);
    field('pricePerL','Fuel price per liter','number','1.45');
    field('riders','Split between (people)','number','2');
  }
  if (id === 'image.textcard') {
    field('width','Width (px)','number','960');
    field('height','Height (px)','number','540');
    field('subtitle','Attribution / footer (optional)','text','');
  }
  if (id==='pdf.poster') {
    const span=field('span','Poster span (2–3 sheets)','number','2');
    span.min='2'; span.max='3';
  }
  if (id==='image.trim') field('cutoff','Ignore opacity up to (0–254)','number','0');
  if (id==='image.repeat') field('tiles','Tiles per side (2–6)','number','3');
  if (id==='image.reflection') field('reflectPct','Reflection height (10–100%)','number','50');
  if (['image.key','image.splash','image.matte'].includes(id)) {
    field('pickColor',id==='image.matte'?'Background':id==='image.key'?'Remove color':'Keep color','color',id==='image.splash'?'#315bdd':'#ffffff');
    if (id!=='image.matte') field('tolerance','Channel tolerance (0–255)','number','30');
  }
  if (id === 'image.halftone') {
    field('cellSize','Dot cell size (px)','number','8');
    field('dotColor','Ink / dot color','color','#172640');
    field('bgColor','Paper / background color','color','#ffffff');
  }
  if (id === 'audio.pan') {
    field('pan','Stereo pan (-100 L to +100 R)','number','-35');
    field('width','Stereo width (0–200%)','number','100');
  }
  if (id === 'audio.tremolo') {
    field('rateHz','LFO rate (Hz)','number','5');
    field('depth','Depth (%)','number','65');
  }
  if (id === 'design.scrollbar') {
    field('thumbColor','Thumb color','color','#94a3b8');
    field('trackColor','Track color','color','#f1f5f9');
    field('widthPx','Width (px)','number','10');
    field('radiusPx','Thumb radius (px)','number','999');
  }
  if (id === 'design.skeleton') {
    field('baseColor','Base color','color','#e2e8f0');
    field('sheenColor','Shimmer color','color','#f8fafc');
    field('durationMs','Duration (ms)','number','1400');
  }
  if (id === 'design.tokens') field('prefix','CSS var prefix (optional)','text','');
  if (id === 'dev.mdtoc') field('maxDepth','Max heading level (1–6)','number','4');
  if (id === 'codec.hexdump') field('width','Bytes per line (8 or 16)','number','16');
  if (id === 'codec.polyline') field('precision','Precision','select',['5 decimals (Google 1e5)','6 decimals (OSRM / 1e6)']);
  if (id === 'data.ndjsonfilter') {
    field('field','Property path (e.g. user.role)','text','status');
    field('val','Comparison value','text','ok');
    field('fields','Keep fields (comma-sep, optional)','text','');
  }
  if (id === 'web.permissions') {
    field('camera','camera (build)','select',['Disabled ()','Self only (self)','Any (*)']);
    field('microphone','microphone (build)','select',['Disabled ()','Self only (self)','Any (*)']);
    field('geolocation','geolocation (build)','select',['Disabled ()','Self only (self)','Any (*)']);
    field('payment','payment (build)','select',['Self only (self)','Disabled ()','Any (*)']);
    field('usb','usb (build)','select',['Disabled ()','Self only (self)','Any (*)']);
  }
  if (id === 'math.sequences') {
    field('a1','First term a1 (or f0)','number','2');
    field('step','Difference d / ratio r (or f1)','number','3');
    field('n','Term count n (1–100)','number','10');
  }
  if (id === 'eng.battery') {
    field('mah','Capacity (mAh)','number','5000');
    field('volts','Nominal voltage (V)','number','3.7');
    field('loadMa','Average load (mA)','number','450');
    field('eff','Usable efficiency (%)','number','85');
  }
  if (id === 'everyday.splitbill') field('tipPct','Tip / tax surcharge (%)','number','0');
  if (id === 'text.box') {
    field('align','Alignment','select',['Left','Center','Right']);
    field('pad','Horizontal padding (spaces)','number','1');
  }
  if (id === 'image.edges') field('strength','Edge strength (0.2–10)','number','1.5');
  if (id === 'image.split') {
    field('cols','Columns (1–8)','number','2');
    field('rows','Rows (1–8)','number','2');
  }
  if (id === 'audio.filter') field('cutoffHz','Cutoff frequency (Hz)','number','1200');
  if (id === 'audio.sweep') {
    field('startHz','Start frequency (Hz)','number','100');
    field('endHz','End frequency (Hz)','number','4000');
    field('duration','Duration (s)','number','2');
  }
  if (id === 'design.filters') {
    field('blur','Blur (px)','number','4');
    field('brightness','Brightness (%)','number','100');
    field('contrast','Contrast (%)','number','100');
    field('saturate','Saturate (%)','number','100');
    field('grayscale','Grayscale (%)','number','0');
    field('hueRotate','Hue rotate (deg)','number','0');
  }
  if (id === 'design.focusring') {
    field('ringColor','Outline color','color','#315bdd');
    field('haloColor','Offset halo color','color','#ffffff');
    field('widthPx','Outline width (px)','number','3');
    field('offsetPx','Outline offset (px)','number','2');
  }
  if (id === 'data.csvfilter') {
    field('col','Column (# or name)','text','1');
    field('val','Match value','text','');
    field('sortDir','Sort rows','select',['Original order','Ascending','Descending']);
  }
  if (id === 'dev.regexreplace') {
    field('pattern','Regex pattern','text','');
    field('replacement','Replacement ($1, $2)','text','');
    field('flags','Flags (gimsuy)','text','g');
  }
  if (id === 'web.cachecontrol') {
    field('visibility','Visibility (build)','select',['public','private','no-store']);
    field('maxAge','max-age seconds (build)','number','3600');
    field('sMaxAge','s-maxage seconds (CDN)','number','0');
    field('immutable','immutable (build)','select',['No','Yes']);
  }
  if (id === 'eng.kinematics') {
    field('u','Initial speed u (m/s)','number','0');
    field('a','Acceleration / gravity (m/s²)','number','9.80665');
    field('t','Time t (s, 1D mode)','number','3');
    field('angleDeg','Launch angle (°, projectile)','number','45');
  }
  if (id === 'everyday.pace') {
    field('customKm','Custom distance (km)','number','5');
    field('hours','Hours','number','0');
    field('minutes','Minutes','number','25');
    field('seconds','Seconds','number','0');
  }
  if (id === 'text.cut') field('fieldNum','Field number (1-based)','number','1');
  if (id === 'image.noise') field('intensity','Grain intensity (1–80)','number','18');
  if (id === 'image.vignette') {
    field('strength','Edge darkening (%)','number','60');
    field('radius','Inner radius (%)','number','55');
    field('tintColor','Vignette color','color','#172640');
  }
  if (id === 'audio.bitcrush') {
    field('bits','Bit depth (2–16)','number','6');
    field('holdFrames','Sample hold (1–64 frames)','number','4');
  }
  if (id === 'audio.delay') {
    field('delayMs','Delay time (ms)','number','180');
    field('feedback','Feedback (%)','number','35');
    field('mix','Wet mix (%)','number','40');
  }
  if (id === 'design.spacing') field('basePx','Base unit (px)','number','4');
  if (id === 'design.gradtext') {
    field('angle','Angle (deg)','number','135');
    field('color1','Start color','color','#315bdd');
    field('color2','End color','color','#087360');
  }
  if (id === 'dev.systemd') {
    field('desc','Description (build)','text','Toolveris Worker');
    field('execStart','ExecStart path (build)','text','/usr/local/bin/toolveris-worker');
    field('user','Run as user (build)','text','toolveris');
  }
  if (id === 'security.otpuri') {
    field('issuer','Issuer (build)','text','Toolveris');
    field('account','Account label (build)','text','user@example.com');
  }
  if (id === 'data.jsondedup') {
    field('keyField','Unique key property','text','id');
    field('sortOrder','Sort output','select',['Preserve order','Ascending','Descending']);
  }
  if (id === 'web.securitytxt') {
    field('contact','Contact URI (build)','text','mailto:security@example.com');
    field('expires','Expires ISO (build)','text','2027-12-31T23:59:59.000Z');
  }
  if (id === 'web.preload') field('asType','Resource "as" attribute','select',['auto','script','style','font','image','fetch']);
  if (id === 'math.npv') field('rate','Discount rate (%)','number','8');
  if (id === 'math.distribution') {
    field('valA','x / k / Z-score','number','1.96');
    field('valB','n (trials) or λ (rate)','number','10');
    field('valC','p (Binomial probability)','number','0.5');
  }
  if (id === 'time.iso_interval') {
    field('days','Days (build)','number','1');
    field('hours','Hours (build)','number','2');
    field('minutes','Minutes (build)','number','30');
    field('seconds','Seconds (build)','number','0');
  }
  if (id === 'text.doccomment') field('width','Line width (30–160)','number','72');
  if (id === 'text.grep') {
    field('query','Filter query / pattern','text','');
    field('caseMode','Case sensitivity','select',['Case sensitive','Ignore case']);
    field('lineNums','Line numbers','select',['Plain lines','Show line #']);
  }
  if (id === 'image.tilt') {
    field('skewX','Horizontal skew (°)','number','12');
    field('skewY','Vertical skew (°)','number','0');
    field('scale','Scale factor','number','1');
  }
  if (id === 'image.duotone') {
    field('shadowColor','Shadow tint','color','#172640');
    field('highlightColor','Highlight tint','color','#96eddf');
  }
  if (id === 'audio.dtmf') {
    field('digits','Dial digits (0–9, *, #, A–D)','text','1234#');
    field('toneMs','Tone duration (ms)','number','120');
    field('pauseMs','Pause duration (ms)','number','60');
  }
  if (id === 'design.shadowtext') {
    field('offsetX','Offset X (px)','number','0');
    field('offsetY','Offset Y (px)','number','4');
    field('blur','Blur (px)','number','12');
    field('color','Shadow color','text','rgba(23, 38, 64, 0.28)');
  }
  if (id === 'dev.editorconfig') {
    field('indentStyle','Indent style (generate)','select',['space','tab']);
    field('indentSize','Indent size','number','2');
    field('eol','End of line','select',['lf','crlf']);
  }
  if (id === 'dev.murmurhash') field('seed','32-bit unsigned seed','number','0');
  if (id === 'dev.schemamock') field('count','Sample items (1–20)','number','1');
  if (id === 'data.pivot') {
    field('groupCol','Group by column (# or name)','text','1');
    field('valueCol','Aggregate column (# or name)','text','2');
  }
  if (id === 'web.meta_robots') {
    field('indexing','Indexing (build)','select',['index','noindex']);
    field('links','Link following (build)','select',['follow','nofollow']);
    field('preview','Max image preview','select',['large','standard','none','default']);
  }
  if (id === 'math.polynomial') field('xVal','Evaluate at x =','number','2');
  if (id === 'time.workdays') {
    field('startDate','Start date (YYYY-MM-DD)','text','2026-12-16');
    field('endDate','End date (count mode)','text','2026-12-31');
    field('daysToAdd','Business days to add','number','10');
  }
  if (id === 'data.listjoin') {
    field('dedup','Duplicates','select',['Keep order','Unique only']);
    field('prefix','Custom prefix','text','');
    field('suffix','Custom suffix','text','');
    field('sep','Custom separator','text',', ');
  }
  if (id === 'image.sprite') {
    field('cols','Columns (0=auto)','number','0');
    field('gap','Cell gap (px)','number','4');
  }
  if (id === 'image.posterize') {
    field('levels','Color levels (2–16)','number','4');
    field('threshold','Threshold (0–255)','number','128');
  }
  if (id === 'audio.gain') field('gainDb','Gain (dB, -40 to +24)','number','3');
  if (id === 'audio.normalize') field('targetDb','Target level (dBFS)','number','-1');
  if (id === 'design.clamp') {
    field('minPx','Min size (px)','number','16');
    field('maxPx','Max size (px)','number','32');
    field('minVw','Min viewport (px)','number','375');
    field('maxVw','Max viewport (px)','number','1440');
    field('rootPx','Root font (px)','number','16');
  }
  if (id === 'design.pattern') {
    field('fgColor','Foreground color','color','#315bdd');
    field('bgColor','Background color','color','#f4f7fb');
    field('sizePx','Tile size (px)','number','20');
  }
  if (id === 'design.keyframes') field('durationMs','Duration (ms)','number','450');
  if (id === 'dev.sql_insert') field('tableName','Table name','text','records');
  if (id === 'dev.json_flatten') field('sep','Key separator','text','.');
  if (id === 'web.rss') {
    field('feedTitle','Feed title (starter)','text','Toolveris Updates');
    field('feedUrl','Site URL (starter)','text','https://example.com/');
  }
  if (id === 'math.bitwise') {
    field('valA','Integer A (dec/0x/0b)','text','42');
    field('valB','Integer B / shift','text','15');
  }
  if (id === 'math.interpolate') {
    field('a','Start / target min (a)','number','0');
    field('b','End / target max (b)','number','100');
    field('t','Fraction t (lerp)','number','0.5');
    field('inMin','Input min (remap)','number','0');
    field('inMax','Input max (remap)','number','10');
    field('val','Value (remap)','number','5');
  }
  if (id === 'business.prorate') {
    field('oldPrice','Current plan price','number','29');
    field('newPrice','New plan price','number','99');
    field('totalDays','Billing cycle days','number','30');
    field('remDays','Days remaining','number','18');
  }
  if (id === 'image.compare') field('threshold','Channel tolerance (0–100)','number','8');
  if (id === 'image.stitch') {
    field('gap','Gap (px)','number','8');
    field('bgColor','Background color','color','#ffffff');
  }
  if (id === 'audio.join') field('crossfadeMs','Crossfade (ms)','number','0');
  if (id === 'audio.silence') {
    field('thresholdDb','Threshold (dBFS)','number','-40');
    field('padMs','Edge padding (ms)','number','20');
  }
  if (id === 'design.bezier') field('durationMs','Transition duration (ms)','number','280');
  if (id === 'design.grid') {
    field('columns','Fixed columns','number','3');
    field('minWidth','Auto-fit min card width (px)','number','240');
    field('gap','Gap (px)','number','16');
    field('maxWidth','Max container width (px)','number','1200');
  }
  if (id === 'design.svgpath') {
    field('scale','Scale factor','number','1');
    field('dx','Translate X','number','0');
    field('dy','Translate Y','number','0');
  }
  if (id === 'security.hkdf') {
    field('ikm','Input keying material (IKM)','password','');
    field('salt','Salt (optional)','text','');
    field('info','Context info','text','toolveris-context');
    field('bits','Key bits','select',['256','128','512']);
  }
  if (id === 'security.jwtsign') {
    field('secret','HMAC secret (not saved)','password','');
    field('ttlSeconds','Expiration TTL seconds (0=none)','number','3600');
  }
  if (id === 'dev.json2ts') field('rootName','Root type name','text','Root');
  if (id === 'web.manifest') {
    field('appName','App name (starter)','text','Toolveris');
    field('shortName','Short name (starter)','text','Toolveris');
    field('display','Display mode (starter)','select',['standalone','minimal-ui','fullscreen','browser']);
  }
  if (id === 'web.cors') {
    field('origin','Allowed origin (build)','text','https://example.com');
    field('credentials','Credentials (build)','select',['No credentials','Allow credentials']);
    field('methods','Allowed methods','text','GET, POST, OPTIONS');
    field('maxAge','Max-Age s (optional)','text','86400');
  }
  if (id === 'eng.decibel') field('impedance','Impedance Ω (for dBm/Vrms)','number','50');
  if (id === 'business.compound') {
    field('principal','Starting principal','number','10000');
    field('monthly','Monthly contribution','number','250');
    field('rate','Annual rate (%)','number','7');
    field('years','Years (1–100)','number','10');
  }
  if (id === 'time.overlap') {
    field('date','Date (YYYY-MM-DD, optional)','text','');
    field('startHour','Workday start hour (0–23)','number','9');
    field('endHour','Workday end hour (1–24)','number','17');
  }
  if (id === 'text.mdtable') field('align','Column alignment','select',['Left','Center','Right']);
  if (id === 'text.extract') field('dedup','Duplicates','select',['Unique only','Keep duplicates']);
  if (id === 'image.filter') field('amount','Intensity (%)','number','100');
  if (id === 'image.pixelate') field('blockSize','Block size (px)','number','12');
  if (id === 'audio.speed') field('speed','Speed factor (0.25–4.0)','number','1.25');
  if (id === 'design.aspect') {
    field('width','Width (px)','number','1920');
    field('height','Height (px)','number','1080');
    field('targetWidth','Scale to width (optional)','number','0');
    field('targetHeight','Scale to height (optional)','number','0');
  }
  if (id === 'design.glass') {
    field('tintColor','Tint color','color','#ffffff');
    field('opacity','Surface opacity (%)','number','72');
    field('blur','Backdrop blur (px)','number','14');
    field('borderOpacity','Border opacity (%)','number','35');
  }
  if (id === 'security.pbkdf2') {
    field('password','Password (not saved)','password','');
    field('salt','Salt','text','toolveris-salt');
    field('iterations','Iterations','number','210000');
    field('bits','Key bits','select',['256','128','512']);
  }
  if (id === 'security.ecdsa') field('signature','Base64url signature (verify)','text','');
  if (id === 'web.cookies') {
    field('cookieName','Cookie name (build)','text','session');
    field('path','Path (build)','text','/');
    field('maxAge','Max-Age s (build)','text','3600');
    field('sameSite','SameSite (build)','select',['Lax','Strict','None','None (omit)']);
  }
  if (id === 'math.combinatorics') {
    field('n','n (0–500)','number','10');
    field('r','r (0–n)','number','3');
  }
  if (id === 'math.regression') field('predictX','Predict y for x (optional)','number','');
  if (id === 'eng.bandwidth') {
    field('size','File / data size','number','10');
    field('sizeUnit','Size unit','select',['GB (decimal 10^9)','GiB (binary 2^30)','MB (10^6 B)','MiB (2^20 B)','TB (10^12 B)']);
    field('rate','Transfer speed','number','100');
    field('overhead','Protocol overhead (%)','number','5');
  }
  if (id === 'text.readability') field('wpm','Reading speed (WPM)','number','200');
  if (id === 'image.watermark') {
    field('text','Watermark text','text','Toolveris');
    field('fontSize','Font size (px)','number','32');
    field('opacity','Opacity (%)','number','35');
    field('color','Color','color','#172640');
  }
  if (id === 'image.border') {
    field('padding','Padding (px)','number','24');
    field('radius','Corner radius (px)','number','0');
    field('bgColor','Frame color','color','#ffffff');
  }
  if (id === 'design.boxshadow') {
    field('x','Offset X (px)','number','0');
    field('y','Offset Y (px)','number','12');
    field('blur','Blur (px)','number','28');
    field('spread','Spread (px)','number','-4');
    field('shadowColor','Shadow color','text','rgba(23, 38, 64, 0.18)');
  }
  if (id === 'codec.rot') field('shift','Caesar shift','number','3');
  if (id === 'security.uuidv5') field('customNs','Custom namespace UUID','text','');
  if (id === 'security.aes') field('password','Passphrase (not saved)','password','');
  if (id === 'math.geometry') {
    field('dimA','Radius / Side A / Width','number','5');
    field('dimB','Height / Side B','number','10');
    field('dimC','Side C (triangle)','number','6');
  }
  if (id === 'math.quadratic') {
    field('coefA','a (x²)','number','1');
    field('coefB','b (x)','number','-5');
    field('coefC','c','number','6');
  }
  if (id === 'eng.ohm') {
    field('volts','Voltage V (0=solve)','number','12');
    field('amps','Current A (0=solve)','number','0');
    field('ohms','Resistance Ω (0=solve)','number','100');
    field('watts','Power W (0=solve)','number','0');
  }
  if (id === 'business.roi') {
    field('valA','Initial / Fixed cost','number','1000');
    field('valB','Final / Variable cost','number','1500');
    field('valC','Years / Unit price','number','3');
  }
  if (id === 'business.salary') {
    field('amount','Amount','number','60000');
    field('hoursWeek','Hours / week','number','40');
    field('weeksYear','Weeks / year','number','52');
  }
  if (id === 'web.utm') {
    field('source','utm_source','text','newsletter');
    field('medium','utm_medium','text','email');
    field('campaign','utm_campaign','text','launch');
    field('term','utm_term (optional)','text','');
    field('content','utm_content (optional)','text','');
  }
  if (id === 'web.opengraph') {
    field('title','og:title','text','Toolveris');
    field('desc','og:description','text','');
    field('url','og:url','text','');
    field('image','og:image','text','');
  }
  if (id === 'text.redact') field('custom','Extra phrase to redact (optional)','text','');
  if (id === 'audio.tone') {
    field('frequency','Frequency (Hz)','number','440');
    field('duration','Duration (s)','number','1');
    field('sampleRate','Sample rate (Hz)','select',['44100','48000','22050','8000']);
    field('gainDb','Gain (dBFS)','number','-6');
  }
  if (id === 'design.typography') {
    field('base','Base size (px)','number','16');
    field('steps','Steps','number','6');
  }
  if (id === 'dev.jsonpath') field('path','JSONPath','text','$.items[*]');
  if (id === 'web.robots') {
    field('agent','User-agent','text','*');
    field('testPath','Test path','text','/');
  }
  if (id === 'security.totp') {
    field('secret','Base32 secret (not saved)','password','');
    field('period','Period (s)','number','30');
    field('digits','Digits','select',['6','8']);
    field('timestamp','Unix/ISO time (optional)','text','');
    field('code','Verify code (optional)','text','');
  }
  if (id === 'math.percent') {
    field('valA','Value A (%)','number','25');
    field('valB','Value B','number','200');
  }
  if (id === 'business.invoice') {
    field('currency','Currency','select',['USD','EUR','GBP','PKR','AED','SAR','CAD','AUD','JPY','INR']);
    field('discount','Discount (%)','number','0');
    field('tax','Tax (%)','number','0');
  }
  if (id === 'time.duration') {
    field('endDate','End date/time','text','2026-12-31T00:00:00Z');
    field('days','Offset days','number','0');
    field('hours','Offset hours','number','0');
    field('minutes','Offset minutes','number','0');
  }
  if (id === 'files.csvdiff') field('keyCol','Key column (# or name)','text','1');
  if (id === 'audio.trim') {
    field('start','Start (s)','number','0');
    field('end','End (s, 0=full)','number','0');
    field('fadeIn','Fade in (ms)','number','0');
    field('fadeOut','Fade out (ms)','number','0');
  }
  if (id === 'text.replace') {
    field('find','Find','text','');
    field('replacement','Replace with','text','');
  }
  if (id === 'text.diff') field('ignoreCase','Comparison','select',['Exact','Ignore case']);
  if (id === 'text.wrap') {
    field('width','Width (chars)','number','80');
    field('indent','Indent (spaces)','number','0');
  }
  if (id === 'text.sort') {
    field('unique','Duplicates','select',['Keep duplicates','Remove duplicates']);
    field('empty','Blank lines','select',['Keep blank lines','Remove blank lines']);
  }
  if (id === 'dev.regex') {
    field('pattern','Pattern','text','');
    field('flags','Flags','text','g');
  }
  if (id === 'dev.uuid') field('count','Count','number','5');
  if (id === 'dev.cron') field('startDate','Reference UTC ISO (optional)','text','');
  if (id === 'dev.semver') field('compareWith','Compare with version B (optional)','text','');
  if (id === 'math.loan') {
    field('principal','Principal','number','100000');
    field('rate','Annual rate (%)','number','6.5');
    field('years','Years','number','30');
  }
  if (id === 'security.password') {
    field('password','Password (not saved)','password','');
    field('words','Passphrase words','number','5');
  }
  if (id === 'dev.timestamp') {
    const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const zones = [...new Set(['UTC', localTz, 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin', 'Asia/Dubai', 'Asia/Karachi', 'Asia/Tokyo', 'Australia/Sydney'])];
    field('zone','Time zone','select',zones);
  }
  if (id === 'math.units') {
    field('from','From','select',[]);
    field('to','To','select',[]);
    syncUnitOptions($('mode').value);
    $('mode').onchange = () => { syncUnitOptions($('mode').value); invalidate(); };
  }
  if (id === 'net.cidr') field('checkIp','Test IP in subnet (optional)','text','');
  if (id === 'files.checksum') field('expected','Expected digest (optional)','text','');
  if (id === 'security.hmac') {
    field('secret','Secret key (not saved)','password','');
    field('expected','Expected HMAC (optional)','text','');
  }
  if (id === 'everyday.random') {
    field('count','Count','number','1');
    field('repeats','List repeats','select',['No repeats','Allow repeats']);
    field('sides','Dice sides','select',['6','4','8','10','12','20','100']);
    const toggleRandom = () => { $('source').hidden = $('mode').value !== 'Pick from list'; };
    $('mode').onchange = () => { toggleRandom(); invalidate(); };
    toggleRandom();
  }
  if (id === 'web.inspect') {
    field('baseUrl','Base URL (optional, never fetched)','text','');
    const htmlFile = field('htmlFile','Load saved HTML (optional)','file','');
    htmlFile.accept = '.html,.htm,text/html';
    htmlFile.onchange = async () => {
      const chosen = htmlFile.files[0];
      if (!chosen) return;
      if (chosen.size > 1048576) {
        $('status').className = 'error';
        $('status').textContent = 'HTML file exceeds 1 MiB.';
        return;
      }
      $('input').value = await chosen.text();
      invalidate();
    };
  }
  if (id === 'data.csv') {
    field('delimiter','Delimiter','select',['Auto','Comma (,)','Semicolon (;)','Tab']);
    field('formulas','Spreadsheet formulas','select',['Keep values','Escape leading =+-@']);
  }
  const colors = id === 'design.contrast';
  if (id !== 'everyday.random') $('source').hidden = hideSource;
  $('preview').hidden = !(colors || id === 'design.color' || id === 'design.gradient' || id === 'design.boxshadow');
  $('preview').style.backgroundImage = '';
  $('preview').style.boxShadow = '';
  $('preview').style.backgroundColor = '';
  $('preview').style.color = '';
  if (colors) {
    field('foreground','Text color','color','#203052');
    field('background','Background','color','#ffffff');
  }
  if (id === 'design.gradient') {
    field('color1','Color 1','color','#315bdd');
    field('color2','Color 2','color','#087360');
    field('color3','Color 3 (optional hex)','text','');
    field('angle','Angle (deg)','number','135');
  }
  const limitHint = pageTool
    ? ' Static PDFs only. 16 MiB per file, 32 MiB and 200 pages total. Encrypted, incremental and form PDFs are unsupported.' +
      (id==='pdf.inspect'?'':' Copies omit annotations, links, bookmarks and document tags. Keep your original.')
    : mediaTool
    ? (printPrompt ? ' Raster PDF · A4 or Letter.' : id === 'pdf.text' ? ' 16,000 UTF-16 units, 12 pages.'
      : ' PNG, JPEG or WebP up to 12 MiB, 12 MP and 8192 px per side.' + (multi ? ' Up to 12 files, 48 MiB combined.' : ''))
    : (audioFileTool || id === 'audio.tone') ? ' Uncompressed PCM or IEEE-float WAV up to 24 MiB. Runs locally.'
    : id === 'files.checksum' ? ' Up to 64 MiB per file. Runs locally.'
    : id === 'archive.zip' ? ' Up to 24 files, 48 MiB combined. Runs locally.'
    : id === 'archive.inspect' ? ' Up to 48 MiB ZIP archive. Runs locally.'
    : ['web.inspect','design.svg','web.sitemap','web.jsonld','dev.xml'].includes(id) ? ' Up to 1 MiB. No network requests or scripts run.'
    : id === 'data.csv' ? ' Input limit 512 KiB.'
    : ' Input limit 256 KiB · Output limit 2 MiB';
  $('limit').textContent = tool.limitations + limitHint;
  const draft = drafts.get(id);
  if (draft) {
    for (const [key,value] of Object.entries(draft)) {
      if (key === 'mode' && id === 'math.units') { $('mode').value = value; syncUnitOptions(value); }
      else if ($(key)) $(key).value = value;
    }
  }
  if (id === 'everyday.random') $('source').hidden = $('mode').value !== 'Pick from list';
  if (colors || id === 'design.color' || id === 'design.gradient' || id === 'design.boxshadow') preview();
  $('run').textContent = id === 'text.replace' ? 'Preview replacements' : tool.display_name;
  if (id==='pdf.split') $('splitAfter').oninput();
  $('title').focus();
}

function preview() {
  $('preview').style.backgroundImage = '';
  $('preview').style.boxShadow = '';
  if (current?.id === 'design.boxshadow') {
    $('preview').style.backgroundColor = '#ffffff';
    $('preview').style.color = '#172640';
    const inset = $('mode')?.value === 'Inset' ? 'inset ' : '';
    $('preview').style.boxShadow = `${inset}${$('x')?.value || 0}px ${$('y')?.value || 12}px ${$('blur')?.value || 28}px ${$('spread')?.value || -4}px ${$('shadowColor')?.value || 'rgba(23,38,64,0.18)'}`;
    return;
  }
  if (current?.id === 'design.gradient') {
    const mode = $('mode')?.value || 'Linear';
    const angle = Number($('angle')?.value || 135);
    const stops = [$('color1')?.value || '#315bdd', $('color2')?.value || '#087360'];
    if ($('color3')?.value.trim()) stops.push($('color3').value.trim());
    $('preview').style.backgroundImage = mode === 'Radial' ? 'radial-gradient(circle,' + stops.join(',') + ')'
      : mode === 'Conic' ? 'conic-gradient(from ' + angle + 'deg,' + stops.join(',') + ')'
      : 'linear-gradient(' + angle + 'deg,' + stops.join(',') + ')';
    $('preview').style.color = '#ffffff';
    return;
  }
  if (current?.id === 'design.color') {
    $('preview').style.backgroundColor = '';
    $('preview').style.color = '';
    try {
      const c = utilities.parseColor($('input').value);
      const lum = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
      $('preview').style.backgroundColor = 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + c.a + ')';
      $('preview').style.color = lum > 0.55 || c.a < 0.4 ? '#172640' : '#ffffff';
    } catch { /* Wait for valid color syntax. */ }
    return;
  }
  $('preview').style.color = $('foreground').value;
  $('preview').style.backgroundColor = $('background').value;
}

$('editor').oninput = e => {
  if (e.target === $('output')) return;
  invalidate();
  if ($('foreground') || current?.id === 'design.color' || current?.id === 'design.gradient' || current?.id === 'design.boxshadow') preview();
};
$('run').onclick = async () => {
  invalidate();
  const version = revision;
  const fields = [...$('options').querySelectorAll('select,input:not([type=file])')];
  const options = Object.fromEntries(fields.map(el => [el.id,el.type==='number'?el.valueAsNumber:el.value]));
  if (!$('otherWrap').hidden) options.other = $('other').value;
  const picker = $('file');
  let input = options.foreground || $('input').value;
  if (picker && (!['security.sri','codec.filebase64','files.bulkrename'].includes(current.id) || picker.files.length))
    input = picker.multiple ? Array.from(picker.files) : picker.files[0];
  if ($('documentText')) input = $('documentText').value;
  options.check = () => { if (revision !== version) throw Error('Canceled'); };
  $('status').textContent = 'Processing…';
  $('run').disabled = true;
  try {
    const value = await processTool(current.id, input, options);
    if (version !== revision) return;
    if (value && typeof value === 'object' && value.blob) {
      $('imagePreview').hidden = false;
      const {canvas,blob,name,summary} = value;
      if (canvas) $('imagePreview').append(canvas);
      if (value.audio) {
        const player = document.createElement('audio');
        player.controls = true;
        player.src = URL.createObjectURL(blob);
        $('save').href = player.src;
        $('imagePreview').append(player);
      } else {
        $('save').href = URL.createObjectURL(blob);
      }
      for (const [i,page] of (value.pages || []).entries()) {
        const figure = document.createElement('figure');
        const label = document.createElement('figcaption');
        label.textContent = 'Page ' + (i+1);
        figure.append(page,label);
        $('imagePreview').append(figure);
      }
      for (const color of value.colors || []) {
        const chip = document.createElement('span');
        chip.textContent = color;
        chip.style.borderColor = color;
        $('imagePreview').append(chip);
      }
      if (value.details?.length) {
        const list = document.createElement('ul');
        list.className = 'details';
        for (const item of value.details) {
          const li = document.createElement('li');
          li.textContent = item;
          list.append(li);
        }
        $('imagePreview').append(list);
      }
      const conflict = Array.from(picker?.files || []).some(f => f.name.toLowerCase() === name);
      $('save').download = conflict ? name.replace('.', '-copy.') : name;
      $('save').textContent = 'Save ' + name.split('.').pop().toUpperCase() + ' copy';
      $('save').hidden = false;
      $('status').textContent = summary+' · '+Math.ceil(blob.size/1024)+' KiB';
      return;
    }
    $('output').value = value;
    $('copy').disabled = !value;
    $('status').textContent = current.id === 'text.replace' && options.find ? (input.split(options.find).length-1) + ' matches' : value ? 'Done' : 'Done · Empty result';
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
      [...$('editor').querySelectorAll('#input,#documentText,#other,select,input:not([type=file]):not([type=password])')].map(el => [el.id,el.value])
    ));
    if (!recent.includes(current.id)) recent.push(current.id);
    recent.unshift(...recent.splice(recent.indexOf(current.id),1));
    invalidate();
    $('input').value = '';
    $('other').value = '';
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
for (const [name, symbol] of Object.entries({'All tools':'grid',Favorites:'star',Recent:'clock',Text:'case',Developer:'code',Design:'contrast',Images:'image',Audio:'audio',PDF:'pdf',Files:'file',Web:'globe',Math:'calc',Everyday:'dice'})) {
  if (name === 'Text') $('nav').insertAdjacentHTML('beforeend','<small>Categories</small>');
  const btn = document.createElement('button');
  btn.innerHTML = icon(symbol) + name;
  btn.onclick = () => { group = name; $('search').value = ''; leave(); };
  $('nav').append(btn);
}
catalog();
