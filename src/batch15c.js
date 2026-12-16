'use strict';

const batch15c = (() => {
  const utf8 = new TextEncoder();

  function batchLineTransform(s, o = {}) {
    const mode = o.mode || 'Add prefix & suffix';
    const lines = s.split(/\r\n?|\n/);
    if (mode === 'Repeat text N times') {
      const n = Number.isFinite(o.repeatCount) ? Math.round(o.repeatCount) : 3;
      if (n < 1 || n > 500) throw Error('Repeat count must be between 1 and 500.');
      const sep = o.joinSep ?? '\n';
      return Array.from({length: n}, () => s).join(sep);
    }
    if (mode === 'Reverse line order') return [...lines].reverse().join('\n');
    if (mode === 'Shuffle lines (random)') {
      const copy = [...lines];
      const rnd = new Uint32Array(copy.length);
      crypto.getRandomValues(rnd);
      for (let i = copy.length - 1; i > 0; i--) {
        const j = rnd[i] % (i + 1);
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy.join('\n');
    }
    if (mode === 'Trim edges & collapse spaces') {
      return lines.map(l => l.trim().replace(/[ \t]+/g, ' ')).join('\n');
    }
    if (mode === 'Number lines') {
      return lines.map((l, i) => `${i + 1}. ${l}`).join('\n');
    }
    if (mode === 'Truncate lines') {
      const maxLen = Number.isFinite(o.maxChars) ? Math.round(o.maxChars) : 80;
      if (maxLen < 4 || maxLen > 2000) throw Error('Max characters must be between 4 and 2000.');
      return lines.map(l => {
        const cps = [...l];
        return cps.length > maxLen ? cps.slice(0, maxLen - 1).join('') + '…' : l;
      }).join('\n');
    }
    const prefix = o.prefix || '', suffix = o.suffix || '';
    return lines.map(l => prefix + l + suffix).join('\n');
  }

  const LOREM_WORDS = (
    'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua ' +
    'ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat duis aute irure ' +
    'dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur excepteur sint occaecat cupidatat non ' +
    'proident sunt in culpa qui officia deserunt mollit anim id est laborum curabitur pretium tincidunt lacus nulla gravida orci ' +
    'a odio nullam varius turpis et commodo pharetra est eros bibendum elit nec luctus magna felis sollicitudin mauris'
  ).split(' ');

  function generateLorem(_, o = {}) {
    const mode = o.mode || 'Paragraphs (plain text)';
    const count = Number.isFinite(o.count) ? Math.round(o.count) : 3;
    if (count < 1 || count > 200) throw Error('Count must be between 1 and 200.');
    let wordIdx = 0;
    const nextWord = () => LOREM_WORDS[(wordIdx++) % LOREM_WORDS.length];
    const makeSentence = len => {
      const w = Array.from({length: len}, nextWord);
      w[0] = w[0][0].toUpperCase() + w[0].slice(1);
      return w.join(' ') + '.';
    };
    const makeParagraph = () => Array.from({length: 4}, (_, idx) => makeSentence(8 + ((idx * 3) % 7))).join(' ');
    if (mode === 'Words') return Array.from({length: count}, nextWord).join(' ');
    if (mode === 'Sentences') return Array.from({length: count}, (_, i) => makeSentence(9 + (i % 6))).join(' ');
    if (mode === 'Markdown bullets') return Array.from({length: count}, (_, i) => '- ' + makeSentence(8 + (i % 5))).join('\n');
    const paras = Array.from({length: count}, makeParagraph);
    if (mode === 'HTML <p> blocks') return paras.map(p => `<p>${p}</p>`).join('\n');
    return paras.join('\n\n');
  }

  function makeNumeronyms(s, o = {}) {
    const items = s.split(/\r\n?|\n/).map(x => x.trim()).filter(Boolean);
    if (!items.length) throw Error('Enter words or identifiers (one per line) to convert to numeronyms.');
    const keepWords = o.mode === 'Preserve multi-word spacing';
    const shorten = word => {
      const chars = [...word];
      if (chars.length <= 3) return word;
      return chars[0] + (chars.length - 2) + chars[chars.length - 1];
    };
    const out = [], seen = new Map();
    for (const line of items) {
      const res = keepWords ? line.split(/(\s+)/).map(t => /^\S+$/.test(t) ? shorten(t) : t).join('') : shorten(line.replace(/\s+/g, ''));
      seen.set(res.toLowerCase(), (seen.get(res.toLowerCase()) || 0) + 1);
      out.push(`${line} → ${res}`);
    }
    const dupes = [...seen.entries()].filter(([, c]) => c > 1).map(([k]) => k);
    return [...out, ...(dupes.length ? ['', `Note: Collisions detected for: ${dupes.join(', ')}`] : [])].join('\n');
  }

  function fancyUnicodeText(s, o = {}) {
    if (!s) throw Error('Enter text to style or normalize.');
    const mode = o.mode || 'Mathematical Bold';
    if (mode === 'Normalize styled Unicode → ASCII') return s.normalize('NFKD');
    if (mode === 'Upside down (flip)') {
      const flipMap = {a:'ɐ',b:'q',c:'ɔ',d:'p',e:'ǝ',f:'ɟ',g:'ƃ',h:'ɥ',i:'ᴉ',j:'ɾ',k:'ʞ',l:'l',m:'ɯ',n:'u',o:'o',p:'d',q:'b',r:'ɹ',s:'s',t:'ʇ',u:'n',v:'ʌ',w:'ʍ',x:'x',y:'ʎ',z:'z',A:'∀',B:'ᗺ',C:'Ɔ',D:'ᗡ',E:'Ǝ',F:'Ⅎ',G:'פ',H:'H',I:'I',J:'ſ',K:'ʞ',L:'˥',M:'W',N:'N',O:'O',P:'Ԁ',Q:'Q',R:'ɹ',S:'S',T:'┴',U:'∩',V:'Λ',W:'M',X:'X',Y:'⅄',Z:'Z','1':'Ɩ','2':'ᄅ','3':'Ɛ','4':'ㄣ','5':'ϛ','6':'9','7':'ㄥ','8':'8','9':'6','0':'0','.':'˙',',':'\'','!':'¡','?':'¿'};
      return [...s].reverse().map(c => flipMap[c] || c).join('');
    }
    const mapRange = (up, lo, num) => [...s].map(ch => {
      const c = ch.charCodeAt(0);
      if (up && c >= 65 && c <= 90) return String.fromCodePoint(up + c - 65);
      if (lo && c >= 97 && c <= 122) return String.fromCodePoint(lo + c - 97);
      if (num && c >= 48 && c <= 57) return String.fromCodePoint(num + c - 48);
      return ch;
    }).join('');
    if (mode === 'Mathematical Italic') {
      return [...s].map(ch => {
        if (ch === 'h') return '\u210E';
        const c = ch.charCodeAt(0);
        if (c >= 65 && c <= 90) return String.fromCodePoint(0x1D434 + c - 65);
        if (c >= 97 && c <= 122) return String.fromCodePoint(0x1D44E + c - 97);
        return ch;
      }).join('');
    }
    if (mode === 'Mathematical Monospace') return mapRange(0x1D670, 0x1D68A, 0x1D7F6);
    if (mode === 'Mathematical Sans Bold') return mapRange(0x1D5D4, 0x1D5EE, 0x1D7EC);
    if (mode === 'Fullwidth (ＡＢＣ)') return [...s].map(c => c === ' ' ? '\u3000' : (c.charCodeAt(0) >= 33 && c.charCodeAt(0) <= 126) ? String.fromCodePoint(c.charCodeAt(0) + 0xFEE0) : c).join('');
    if (mode === 'Circled (ⒶⒷⒸ)') return [...s].map(ch => {
      const c = ch.charCodeAt(0);
      if (c >= 65 && c <= 90) return String.fromCodePoint(0x24B6 + c - 65);
      if (c >= 97 && c <= 122) return String.fromCodePoint(0x24D0 + c - 97);
      if (c >= 49 && c <= 57) return String.fromCodePoint(0x2460 + c - 49);
      if (c === 48) return '⓪';
      return ch;
    }).join('');
    return mapRange(0x1D400, 0x1D41A, 0x1D7CE);
  }

  const SYMBOL_CATALOG = [
    ['✅','check mark done pass ok'],['❌','cross error fail wrong'],['⚠️','warning alert caution'],
    ['🔒','lock security encrypted private'],['🔑','key auth token password'],['🚀','rocket launch deploy'],
    ['✨','sparkle star clean new'],['📌','pin bookmark note'],['🔍','search inspect find'],
    ['📁','folder directory files'],['📄','document page file'],['🔗','link url chain'],
    ['→','right arrow next'],['←','left arrow back'],['↔','bidirectional left right arrow'],
    ['⌘','command mac key'],['⌥','option alt mac key'],['⇧','shift key'],['⏎','return enter key'],
    ['×','multiply cross times'],['÷','divide division'],['±','plus minus tolerance'],
    ['≈','approximately equal'],['≠','not equal'],['≤','less than or equal'],['≥','greater than or equal'],
    ['°','degree temperature angle'],['µ','micro prefix'],['Ω','ohm resistance'],
    ['π','pi circle math'],['∞','infinity'],['¯\\_(ツ)_/¯','shrug kaomoji'],['(╯°□°)╯︵ ┻━┻','table flip kaomoji']
  ];

  function emojiSymbolLookup(s, o = {}) {
    const mode = o.mode || 'Inspect pasted characters (code points & HTML)';
    if (mode.startsWith('Search offline')) {
      const q = s.trim().toLowerCase();
      const hits = SYMBOL_CATALOG.filter(([sym, tags]) => !q || tags.includes(q) || sym.includes(q));
      if (!hits.length) throw Error('No matching emoji/symbol in built-in catalog for: ' + q);
      return hits.map(([sym, tags]) => {
        const cps = [...sym].map(c => 'U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')).join(' ');
        return `${sym}   (${cps})   ${tags}`;
      }).join('\n');
    }
    if (!s) throw Error('Paste emoji or Unicode symbols to inspect.');
    return [...s].slice(0, 128).map(ch => {
      const cp = ch.codePointAt(0);
      const u = 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');
      const utf8Hex = Array.from(utf8.encode(ch), b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
      return `${ch}  |  ${u}  |  Dec: ${cp}  |  HTML: &#x${cp.toString(16)};  |  CSS: \\${cp.toString(16)}  |  UTF-8: ${utf8Hex}`;
    }).join('\n');
  }

  const ITU_COUNTRIES = [
    ['1','US / Canada / NANP'],['7','Russia / Kazakhstan'],['20','Egypt'],['27','South Africa'],
    ['30','Greece'],['31','Netherlands'],['32','Belgium'],['33','France'],['34','Spain'],['39','Italy'],
    ['41','Switzerland'],['44','United Kingdom'],['46','Sweden'],['47','Norway'],['49','Germany'],
    ['52','Mexico'],['55','Brazil'],['60','Malaysia'],['61','Australia'],['62','Indonesia'],
    ['63','Philippines'],['64','New Zealand'],['65','Singapore'],['66','Thailand'],['81','Japan'],
    ['82','South Korea'],['84','Vietnam'],['86','China'],['90','Turkey'],['91','India'],
    ['92','Pakistan'],['93','Afghanistan'],['94','Sri Lanka'],['95','Myanmar'],['98','Iran'],
    ['212','Morocco'],['234','Nigeria'],['254','Kenya'],['351','Portugal'],['353','Ireland'],
    ['358','Finland'],['380','Ukraine'],['420','Czechia'],['48','Poland'],['852','Hong Kong'],
    ['880','Bangladesh'],['886','Taiwan'],['966','Saudi Arabia'],['971','UAE'],['972','Israel']
  ].sort((a, b) => b[0].length - a[0].length);

  function parsePhoneNumbers(s, o = {}) {
    const lines = s.split(/\r\n?|\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) throw Error('Enter one or more phone numbers (with or without + country code).');
    const defCC = (o.defaultCountry || '1').replace(/\D/g, '');
    return lines.map(raw => {
      const hasPlus = raw.startsWith('+') || raw.startsWith('00');
      const digits = raw.replace(/\D/g, '');
      const clean = raw.startsWith('00') ? digits.slice(2) : (!hasPlus && defCC && !digits.startsWith(defCC) && digits.length <= 10 ? defCC + digits.replace(/^0+/, '') : digits);
      if (clean.length < 7 || clean.length > 15) return `${raw} → INVALID (ITU-T E.164 requires 7–15 digits, got ${clean.length})`;
      const ccMatch = ITU_COUNTRIES.find(([cc]) => clean.startsWith(cc));
      const country = ccMatch ? `${ccMatch[1]} (+${ccMatch[0]})` : 'Unknown / unlisted code';
      const e164 = '+' + clean;
      const masked = e164.slice(0, -4).replace(/\d/g, '•') + e164.slice(-4);
      return `${e164} | tel:${e164} | Country: ${country} | Digits: ${clean.length} | Masked: ${masked}`;
    }).join('\n');
  }

  function normalizeEmailList(s, o = {}) {
    const tokens = s.split(/[\s,;<>()"]+/).map(x => x.trim()).filter(x => x.includes('@'));
    if (!tokens.length) throw Error('Paste text or CSV containing email addresses.');
    const stripPlus = o.mode !== 'Keep +tags verbatim';
    const seen = new Set(), valid = [], invalid = [];
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    for (const raw of tokens) {
      if (!emailRe.test(raw)) { invalid.push(raw); continue; }
      const at = raw.lastIndexOf('@');
      let local = raw.slice(0, at), domain = raw.slice(at + 1).toLowerCase();
      if (stripPlus) {
        const plus = local.indexOf('+');
        if (plus > 0) local = local.slice(0, plus);
        if (domain === 'gmail.com' || domain === 'googlemail.com') {
          domain = 'gmail.com';
          local = local.replace(/\./g, '');
        }
      }
      const norm = `${local.toLowerCase()}@${domain}`;
      if (!seen.has(norm)) { seen.add(norm); valid.push(norm); }
    }
    valid.sort((a, b) => a.split('@')[1].localeCompare(b.split('@')[1]) || a.localeCompare(b));
    return [
      `Unique valid emails: ${valid.length} | Invalid syntax: ${invalid.length}`,
      '',
      ...valid,
      ...(invalid.length ? ['', 'Invalid entries:', ...invalid] : [])
    ].join('\n');
  }

  const parseIPv4 = ip => {
    const m = ip.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return null;
    const parts = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
    if (parts.some(n => n > 255)) return null;
    return (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0);
  };
  const intToIPv4 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');

  function ipRangeToCidrs(s) {
    const text = s.trim();
    if (!text) throw Error('Enter an IPv4 range (e.g. 192.168.1.10 - 192.168.1.75) or CIDR (192.168.1.0/24).');
    if (text.includes('/') && !text.includes('-')) {
      const [ipStr, pStr] = text.split('/');
      const base = parseIPv4(ipStr), p = Number(pStr);
      if (base === null || !Number.isInteger(p) || p < 0 || p > 32) throw Error('Invalid IPv4 CIDR.');
      const mask = p === 0 ? 0 : (~0 << (32 - p)) >>> 0;
      const start = (base & mask) >>> 0;
      const count = 2 ** (32 - p);
      return [`CIDR: ${intToIPv4(start)}/${p}`, `Start IP: ${intToIPv4(start)}`, `End IP:   ${intToIPv4(start + count - 1)}`, `Addresses: ${count}`, `Netmask:  ${intToIPv4(mask)}`].join('\n');
    }
    const parts = text.split(/\s*(?:-|to|–)\s*/i).filter(Boolean);
    if (parts.length !== 2) throw Error('Use "startIP - endIP" format (e.g. 10.0.0.5 - 10.0.0.20).');
    let start = parseIPv4(parts[0]), end = parseIPv4(parts[1]);
    if (start === null || end === null) throw Error('Invalid IPv4 address in range.');
    if (start > end) [start, end] = [end, start];
    const cidrs = [];
    let cur = start;
    while (cur <= end) {
      let maxBits = 32;
      if (cur !== 0) {
        let tz = 0, t = cur >>> 0;
        while ((t & 1) === 0 && tz < 32) { tz++; t >>>= 1; }
        maxBits = tz;
      }
      const spanBits = Math.floor(Math.log2(end - cur + 1));
      const bits = Math.min(maxBits, spanBits);
      cidrs.push(`${intToIPv4(cur)}/${32 - bits}`);
      cur += 2 ** bits;
    }
    return [`Range: ${intToIPv4(start)} – ${intToIPv4(end)} (${end - start + 1} addresses)`, `Minimal CIDRs (${cidrs.length}):`, '', ...cidrs].join('\n');
  }

  function convertIpNotation(s) {
    const t = s.trim();
    if (!t) throw Error('Enter IPv4 dotted quad (192.0.2.1), integer, 0x hex, 32-bit binary, or ::ffff: hex.');
    let n = parseIPv4(t);
    if (n === null) {
      if (/^0x[0-9a-f]{1,8}$/i.test(t)) n = Number.parseInt(t, 16) >>> 0;
      else if (/^\d+$/.test(t) && Number(t) <= 0xffffffff) n = Number(t) >>> 0;
      else if (/^[01]{8}(?:\.[01]{8}){3}$/.test(t)) n = Number.parseInt(t.replace(/\./g, ''), 2) >>> 0;
      else if (/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.test(t)) {
        const m = t.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
        n = (((parseInt(m[1], 16) << 16) | parseInt(m[2], 16)) >>> 0);
      }
    }
    if (n === null) throw Error('Unrecognized IPv4 notation.');
    const octs = [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    const hexStr = n.toString(16).padStart(8, '0');
    return [
      `Dotted decimal:    ${octs.join('.')}`,
      `32-bit integer:    ${n}`,
      `Hexadecimal:       0x${hexStr}`,
      `Binary (octets):   ${octs.map(x => x.toString(2).padStart(8, '0')).join('.')}`,
      `IPv4-mapped IPv6:  ::ffff:${hexStr.slice(0, 4)}:${hexStr.slice(4)}`
    ].join('\n');
  }

  function generateIpv6Ula(s, o = {}) {
    const mode = o.mode || 'Random RFC 4193 ULA prefix (fd00::/8)';
    if (mode.startsWith('MAC → Modified EUI-64')) {
      const hex = s.trim().replace(/[^0-9a-fA-F]/g, '').toLowerCase();
      if (hex.length !== 12) throw Error('Enter a 12-hex-digit MAC address (e.g. 00:1A:2B:3C:4D:5E).');
      const b = hex.match(/../g).map(x => parseInt(x, 16));
      b[0] ^= 0x02; // Flip universal/local U/L bit
      const iid = [
        ((b[0] << 8) | b[1]).toString(16).padStart(4, '0'),
        ((b[2] << 8) | 0xff).toString(16).padStart(4, '0'),
        ((0xfe << 8) | b[3]).toString(16).padStart(4, '0'),
        ((b[4] << 8) | b[5]).toString(16).padStart(4, '0')
      ].join(':');
      return [`Modified EUI-64 Interface ID: ${iid}`, `IPv6 Link-Local address:      fe80::${iid}`].join('\n');
    }
    const rnd = new Uint8Array(7);
    crypto.getRandomValues(rnd);
    const gid = Array.from(rnd.subarray(0, 5), x => x.toString(16).padStart(2, '0')).join('');
    const subnet = ((rnd[5] << 8) | rnd[6]).toString(16).padStart(4, '0');
    const prefix48 = `fd${gid.slice(0, 2)}:${gid.slice(2, 6)}:${gid.slice(6, 10)}::/48`;
    const net64 = `fd${gid.slice(0, 2)}:${gid.slice(2, 6)}:${gid.slice(6, 10)}:${subnet}::/64`;
    return [
      `RFC 4193 Random Global ID: ${gid}`,
      `Allocated /48 Prefix:      ${prefix48}`,
      `Sample /64 Subnet:         ${net64}`,
      `Host ::1 example:          ${net64.replace('::/64', '::1')}`
    ].join('\n');
  }

  function classifyIpAddresses(s) {
    const tokens = s.split(/[\s,;]+/).filter(Boolean);
    if (!tokens.length) throw Error('Enter one or more IPv4 or IPv6 addresses.');
    const classifyV4 = n => {
      const b1 = (n >>> 24) & 255, b2 = (n >>> 16) & 255, b3 = (n >>> 8) & 255;
      if (b1 === 10) return 'Private RFC 1918 (10.0.0.0/8)';
      if (b1 === 172 && b2 >= 16 && b2 <= 31) return 'Private RFC 1918 (172.16.0.0/12)';
      if (b1 === 192 && b2 === 168) return 'Private RFC 1918 (192.168.0.0/16)';
      if (b1 === 100 && b2 >= 64 && b2 <= 127) return 'Shared CGNAT RFC 6598 (100.64.0.0/10)';
      if (b1 === 127) return 'Loopback RFC 1122 (127.0.0.0/8)';
      if (b1 === 169 && b2 === 254) return 'Link-Local APIPA RFC 3927 (169.254.0.0/16)';
      if (b1 === 192 && b2 === 0 && b3 === 2) return 'TEST-NET-1 Documentation RFC 5737';
      if (b1 === 198 && b2 === 51 && b3 === 100) return 'TEST-NET-2 Documentation RFC 5737';
      if (b1 === 203 && b2 === 0 && b3 === 113) return 'TEST-NET-3 Documentation RFC 5737';
      if (b1 >= 224 && b1 <= 239) return 'Multicast (224.0.0.0/4)';
      if (b1 === 0) return 'This-host / Unspecified (0.0.0.0/8)';
      if (n === 0xffffffff) return 'Limited Broadcast (255.255.255.255/32)';
      if (b1 >= 240) return 'Reserved / Future use (240.0.0.0/4)';
      return 'Public / Globally Routable Unicast';
    };
    const classifyV6 = addr => {
      const lo = addr.toLowerCase();
      if (lo === '::1') return 'IPv6 Loopback (::1/128)';
      if (lo === '::') return 'IPv6 Unspecified (::/128)';
      if (lo.startsWith('fe80:') || /^fe[89ab]/.test(lo)) return 'IPv6 Link-Local (fe80::/10)';
      if (/^f[cd][0-9a-f]{2}:/.test(lo)) return 'IPv6 Unique Local ULA (fc00::/7 RFC 4193)';
      if (lo.startsWith('2001:db8:')) return 'IPv6 Documentation (2001:db8::/32 RFC 3849)';
      if (lo.startsWith('ff')) return 'IPv6 Multicast (ff00::/8)';
      if (lo.startsWith('2') || lo.startsWith('3')) return 'IPv6 Global Unicast (2000::/3)';
      return 'IPv6 Special / Reserved range';
    };
    return tokens.map(tok => {
      const ip = tok.split('/')[0];
      const n4 = parseIPv4(ip);
      if (n4 !== null) return `${tok} → IPv4: ${classifyV4(n4)}`;
      if (ip.includes(':')) return `${tok} → IPv6: ${classifyV6(ip)}`;
      return `${tok} → Invalid IP syntax`;
    }).join('\n');
  }

  const PORTS_DB = [
    [20,'TCP','FTP Data','Legacy plaintext'],[21,'TCP','FTP Control','Plaintext credentials'],
    [22,'TCP','SSH / SFTP / SCP','Encrypted remote shell & transfer'],[23,'TCP','Telnet','Deprecated plaintext'],
    [25,'TCP','SMTP','Mail relay (prefer STARTTLS / 465 / 587)'],[53,'UDP/TCP','DNS','Name resolution (DoT 853, DoH 443)'],
    [67,'UDP','DHCP Server','LAN address lease'],[80,'TCP','HTTP','Cleartext web (redirect to 443)'],
    [110,'TCP','POP3','Cleartext mail fetch'],[123,'UDP','NTP','Clock synchronization'],
    [143,'TCP','IMAP','Cleartext mail (use 993 IMAPS)'],[161,'UDP','SNMP','Network device monitoring (use v3)'],
    [389,'TCP','LDAP','Directory service (use 636 LDAPS)'],[443,'TCP/UDP','HTTPS / HTTP3 QUIC','TLS web traffic'],
    [445,'TCP','SMB / CIFS','Windows file sharing (restrict to LAN/VPN)'],[465,'TCP','SMTPS','Implicit TLS mail submission'],
    [514,'UDP','Syslog','System logging (prefer TLS 6514)'],[587,'TCP','SMTP Submission','Authenticated mail submission'],
    [636,'TCP','LDAPS','TLS directory queries'],[853,'TCP/UDP','DNS over TLS / QUIC','Encrypted DNS'],
    [873,'TCP','rsync','Delta file sync (tunnel over SSH 22)'],[993,'TCP','IMAPS','TLS IMAP'],
    [995,'TCP','POP3S','TLS POP3'],[1194,'UDP/TCP','OpenVPN','VPN tunnel'],
    [1433,'TCP','MS SQL Server','Database engine'],[1883,'TCP','MQTT','IoT broker (use 8883 TLS)'],
    [2049,'TCP/UDP','NFS','Network file system'],[2375,'TCP','Docker daemon (unencrypted)','CRITICAL: Never expose without TLS 2376'],
    [2376,'TCP','Docker daemon (mTLS)','Authenticated TLS container socket'],[3000,'TCP','Dev app server','Node / Grafana default'],
    [3306,'TCP','MySQL / MariaDB','Relational database'],[3389,'TCP/UDP','RDP','Remote Desktop'],
    [5432,'TCP','PostgreSQL','Relational database'],[5672,'TCP','AMQP / RabbitMQ','Message broker'],
    [6379,'TCP','Redis / Valkey','In-memory cache (bind localhost + ACL)'],[6443,'TCP','Kubernetes API','Control plane HTTPS'],
    [8000,'TCP','Alt HTTP / Dev','Development HTTP'],[8080,'TCP','HTTP Proxy / Alt Web','Reverse proxy / Tomcat'],
    [8443,'TCP','Alt HTTPS','TLS management / webhook'],[8883,'TCP','MQTTS','TLS MQTT'],
    [9000,'TCP','SonarQube / PHP-FPM / MinIO','Service port'],[9090,'TCP','Prometheus / Cockpit','Metrics / admin UI'],
    [9200,'TCP','Elasticsearch / OpenSearch','HTTP cluster API'],[27017,'TCP','MongoDB','Document database'],
    [51820,'UDP','WireGuard','Encrypted kernel VPN tunnel']
  ];

  function lookupPorts(s) {
    const q = s.trim().toLowerCase();
    if (!q) return PORTS_DB.map(([p, proto, svc, note]) => `${String(p).padStart(5)}/${proto.padEnd(7)}  ${svc.padEnd(28)}  ${note}`).join('\n');
    const hits = PORTS_DB.filter(([p, proto, svc, note]) =>
      String(p) === q || proto.toLowerCase().includes(q) || svc.toLowerCase().includes(q) || note.toLowerCase().includes(q)
    );
    if (!hits.length) throw Error('No built-in port entry matching: ' + s.trim());
    return hits.map(([p, proto, svc, note]) => `${String(p).padStart(5)}/${proto.padEnd(7)}  ${svc.padEnd(28)}  ${note}`).join('\n');
  }

  return {
    handlers: {
      'text.lines': batchLineTransform,
      'text.lorem': generateLorem,
      'text.numeronym': makeNumeronyms,
      'text.fancy': fancyUnicodeText,
      'text.emoji': emojiSymbolLookup,
      'text.phone': parsePhoneNumbers,
      'text.emaillist': normalizeEmailList,
      'net.iprange': ipRangeToCidrs,
      'net.ipconvert': convertIpNotation,
      'net.ipv6ula': generateIpv6Ula,
      'net.ipclassify': classifyIpAddresses,
      'net.ports': lookupPorts
    }
  };
})();

if (typeof module !== 'undefined') module.exports = batch15c;
