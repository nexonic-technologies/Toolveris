'use strict';

const batch15b = (() => {
  const utf8 = new TextEncoder();
  const utf8Decode = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
  const b6a = typeof module !== 'undefined' ? require('./batch6a.js') : batch6a;

  const bytesToBase64 = bytes => {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 8192) {
      bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    return btoa(bin);
  };

  const base64ToBytes = b64 => {
    const raw = atob(b64.replace(/\s+/g, ''));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  };

  function detectMagicMime(b) {
    if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return ['image/png', 'png'];
    if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['image/jpeg', 'jpg'];
    if (b.length >= 12 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') return ['image/webp', 'webp'];
    if (b.length >= 6 && String.fromCharCode(...b.subarray(0, 3)) === 'GIF') return ['image/gif', 'gif'];
    if (b.length >= 12 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WAVE') return ['audio/wav', 'wav'];
    if (b.length >= 4 && String.fromCharCode(...b.subarray(0, 4)) === '%PDF') return ['application/pdf', 'pdf'];
    if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05)) return ['application/zip', 'zip'];
    if (b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b) return ['application/gzip', 'gz'];
    return ['', ''];
  }

  async function fileBase64Codec(input, o = {}) {
    const mode = o.mode || 'File → Data URI & Base64';
    if (mode === 'Base64 / Data URI → Download file') {
      const text = (typeof input === 'string' && input.trim()) ? input.trim() : (o.payload || '').trim();
      if (!text) throw Error('Paste a Base64 string or data:...;base64,... URI.');
      let mime = 'application/octet-stream', payload = text;
      const dm = text.match(/^data:([^;,\s]+)(?:;[^,]*)?;base64,(.+)$/s);
      if (dm) { mime = dm[1]; payload = dm[2]; }
      const bytes = base64ToBytes(payload);
      const [magicMime, magicExt] = detectMagicMime(bytes);
      const ext = magicExt || mime.split('/').pop().replace(/[^a-z0-9]/gi, '') || 'bin';
      const finalMime = magicMime || mime;
      const blob = new Blob([bytes], {type: finalMime});
      return {
        blob,
        name: 'decoded.' + ext,
        summary: `${bytes.length} bytes · ${finalMime}`,
        details: [`Detected MIME: ${finalMime}`, `Byte size: ${bytes.length}`]
      };
    }
    const file = input;
    if (!file || typeof file.arrayBuffer !== 'function') throw Error('Choose a file to encode to Base64.');
    if (file.size > 4194304) throw Error('File exceeds 4 MiB limit for Base64 Data URI output.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = file.type || detectMagicMime(bytes)[0] || 'application/octet-stream';
    const b64 = bytesToBase64(bytes);
    const dataUri = `data:${mime};base64,${b64}`;
    const snippet = mime.startsWith('image/') ? `\n\n<img src="${dataUri}" alt="">` : '';
    return [`File: ${file.name} (${bytes.length} bytes, ${mime})`, '', 'Data URI:', dataUri, '', 'Raw Base64:', b64, snippet].filter(Boolean).join('\n');
  }

  async function compressStreamCodec(s, o = {}) {
    const mode = o.mode || 'GZip compress → Base64';
    const fmt = mode.includes('Zlib') ? 'deflate' : mode.includes('Raw Deflate') ? 'deflate-raw' : 'gzip';
    if (typeof CompressionStream === 'undefined' || typeof DecompressionStream === 'undefined') {
      throw Error('CompressionStream API is not available in this runtime.');
    }
    if (mode.includes('decompress')) {
      const b64 = s.trim();
      if (!b64) throw Error('Paste Base64-encoded compressed bytes.');
      const bytes = base64ToBytes(b64);
      const ds = new DecompressionStream(fmt);
      const outBuf = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
      return utf8Decode.decode(new Uint8Array(outBuf));
    }
    const bytes = utf8.encode(s);
    const cs = new CompressionStream(fmt);
    const outBuf = await new Response(new Blob([bytes]).stream().pipeThrough(cs)).arrayBuffer();
    const outBytes = new Uint8Array(outBuf);
    const b64 = bytesToBase64(outBytes);
    const saved = bytes.length ? (((bytes.length - outBytes.length) / bytes.length) * 100).toFixed(1) : '0.0';
    return [`Format: ${fmt} | Raw: ${bytes.length} B → Compressed: ${outBytes.length} B (${saved}% delta)`, '', b64].join('\n');
  }

  async function extractBinaryStrings(file, o = {}) {
    if (!file || typeof file.arrayBuffer !== 'function') throw Error('Choose a binary file to inspect.');
    if (file.size > 16777216) throw Error('File exceeds 16 MiB limit for string extraction.');
    const minLen = Number.isFinite(o.minLen) ? Math.round(o.minLen) : 4;
    if (minLen < 3 || minLen > 64) throw Error('Minimum string length must be between 3 and 64.');
    const b = new Uint8Array(await file.arrayBuffer());
    const hits = [];
    let start = -1, cur = '';
    for (let i = 0; i < b.length; i++) {
      if ((i & 65535) === 0) o.check?.();
      const c = b[i];
      if ((c >= 32 && c <= 126) || c === 9) {
        if (start === -1) start = i;
        cur += String.fromCharCode(c);
      } else {
        if (cur.length >= minLen) hits.push(`0x${start.toString(16).padStart(6, '0')}: ${cur}`);
        start = -1; cur = '';
        if (hits.length >= 2000) break;
      }
    }
    if (cur.length >= minLen && hits.length < 2000) hits.push(`0x${start.toString(16).padStart(6, '0')}: ${cur}`);
    return [`File: ${file.name} (${b.length} bytes) · Matches: ${hits.length}${hits.length >= 2000 ? ' (capped)' : ''}`, '', ...hits].join('\n');
  }

  async function bulkRenameTool(input, o = {}) {
    let names = [];
    if (Array.isArray(input)) names = input.map(f => f.name);
    else if (typeof input === 'string') names = input.split(/\r\n?|\n/).map(x => x.trim()).filter(Boolean);
    else if (input?.name) names = [input.name];
    if (!names.length) throw Error('Choose files or paste filenames (one per line).');
    const find = o.find ?? '';
    const rep = o.replace ?? '';
    const useRegex = o.mode === 'Regex replace';
    const re = useRegex && find ? new RegExp(find, 'g') : null;
    const prefix = o.prefix || '', suffix = o.suffix || '';
    const startNum = Number.isFinite(o.startNum) ? Math.round(o.startNum) : 1;
    const seen = new Map();
    const mapping = [], shLines = [], psLines = [];
    for (let i = 0; i < names.length; i++) {
      const orig = names[i];
      const dot = orig.lastIndexOf('.');
      const stem = dot > 0 ? orig.slice(0, dot) : orig;
      const ext = dot > 0 ? orig.slice(dot) : '';
      let nextStem = stem;
      if (find) nextStem = re ? stem.replace(re, rep) : stem.split(find).join(rep);
      const seq = String(startNum + i).padStart(3, '0');
      const next = (prefix + nextStem + suffix + ext).replace(/\{n\}/g, seq);
      if (/[\/\\\0]/.test(next) || next === '.' || next === '..') throw Error('Unsafe renamed target generated: ' + next);
      seen.set(next, (seen.get(next) || 0) + 1);
      mapping.push({orig, next});
    }
    const conflicts = [...seen.entries()].filter(([, c]) => c > 1).map(([n, c]) => `${n} (${c}×)`);
    for (const {orig, next} of mapping) {
      if (orig === next) continue;
      const q = s => "'" + s.replace(/'/g, "'\\''") + "'";
      shLines.push(`mv -n -- ${q(orig)} ${q(next)}`);
      psLines.push(`Rename-Item -LiteralPath '${orig.replace(/'/g, "''")}' -NewName '${next.replace(/'/g, "''")}'`);
    }
    return [
      `Files evaluated: ${names.length} · Renames: ${shLines.length}`,
      conflicts.length ? `COLLISION WARNING: Duplicate target names: ${conflicts.join(', ')}` : 'Collisions: none',
      '',
      'Preview:',
      ...mapping.map(m => `  ${m.orig}  →  ${m.next}`),
      '',
      'POSIX shell script (non-clobbering):',
      ...(shLines.length ? shLines : ['  # No changes']),
      '',
      'PowerShell script:',
      ...(psLines.length ? psLines : ['  # No changes'])
    ].join('\n');
  }

  async function findDuplicateFiles(files, o = {}) {
    if (!Array.isArray(files) || !files.length) throw Error('Choose 2 or more local files to hash and compare.');
    const records = [];
    for (const f of files) {
      o.check?.();
      if (f.size > 67108864) throw Error(`File ${f.name} exceeds 64 MiB limit.`);
      const bytes = new Uint8Array(await f.arrayBuffer());
      const dig = await crypto.subtle.digest('SHA-256', bytes);
      const hash = Array.from(new Uint8Array(dig), x => x.toString(16).padStart(2, '0')).join('');
      const ext = f.name.includes('.') ? f.name.split('.').pop().toLowerCase() : '';
      const [, magicExt] = detectMagicMime(bytes);
      const mismatch = magicExt && ext && magicExt !== ext && !(magicExt === 'jpg' && ext === 'jpeg') ? `${ext} ≠ ${magicExt}` : '';
      records.push({name: f.name, size: f.size, hash, mismatch});
    }
    const groups = new Map();
    for (const r of records) {
      if (!groups.has(r.hash)) groups.set(r.hash, []);
      groups.get(r.hash).push(r);
    }
    const dupGroups = [...groups.values()].filter(g => g.length > 1);
    const mismatches = records.filter(r => r.mismatch);
    const zeros = records.filter(r => r.size === 0);
    return [
      `Files scanned: ${records.length} · Exact duplicate groups: ${dupGroups.length} · Extension/magic mismatches: ${mismatches.length} · Empty files: ${zeros.length}`,
      '',
      'Duplicate Groups (SHA-256 identical):',
      ...(dupGroups.length ? dupGroups.map((g, i) => `  Group ${i + 1} (${g[0].size} B, ${g[0].hash.slice(0, 12)}...): ${g.map(x => x.name).join(', ')}`) : ['  (none)']),
      ...(mismatches.length ? ['', 'Extension vs Magic-Byte Warnings:', ...mismatches.map(m => `  ${m.name}: extension looks like ${m.mismatch}`)] : []),
      '',
      'File Digests:',
      ...records.map(r => `  ${r.hash.slice(0, 16)}…  ${String(r.size).padStart(9)} B  ${r.name}`)
    ].join('\n');
  }

  function writeOctalField(buf, off, len, val) {
    const oct = val.toString(8).padStart(len - 1, '0') + '\0';
    for (let i = 0; i < len && i < oct.length; i++) buf[off + i] = oct.charCodeAt(i);
  }

  async function tarArchiveTool(input, o = {}) {
    const mode = o.mode || 'Create .tar.gz archive';
    if (mode === 'Inspect .tar / .tar.gz archive') {
      const file = Array.isArray(input) ? input[0] : input;
      if (!file || typeof file.arrayBuffer !== 'function') throw Error('Choose a .tar or .tar.gz file to inspect.');
      if (file.size > 50331648) throw Error('Archive exceeds 48 MiB limit.');
      let bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
        if (typeof DecompressionStream === 'undefined') throw Error('GZip decompression stream unavailable.');
        bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
      }
      const entries = [];
      for (let off = 0; off + 512 <= bytes.length;) {
        const hdr = bytes.subarray(off, off + 512);
        if (hdr.every(b => b === 0)) break;
        let chksum = 0;
        for (let i = 0; i < 512; i++) chksum += (i >= 148 && i < 156) ? 32 : hdr[i];
        const recorded = parseInt(String.fromCharCode(...hdr.subarray(148, 156)).replace(/\0.*/, '').trim(), 8);
        if (chksum !== recorded) throw Error('Invalid TAR header checksum at offset ' + off);
        const name = String.fromCharCode(...hdr.subarray(0, 100)).replace(/\0.*/, '');
        const size = parseInt(String.fromCharCode(...hdr.subarray(124, 136)).replace(/\0.*/, '').trim() || '0', 8);
        const typeFlag = String.fromCharCode(hdr[156]);
        const unsafe = name.startsWith('/') || name.split('/').includes('..') ? ' [UNSAFE PATH]' : '';
        entries.push(`${typeFlag === '5' ? 'DIR ' : 'FILE'}  ${String(size).padStart(10)} B  ${name}${unsafe}`);
        off += 512 + Math.ceil(size / 512) * 512;
      }
      return [`Archive entries: ${entries.length}`, '', ...entries].join('\n');
    }
    const files = Array.isArray(input) ? input : (input ? [input] : []);
    if (!files.length) throw Error('Choose up to 24 files to archive.');
    if (files.length > 24) throw Error('Choose up to 24 files.');
    const chunks = [];
    for (const f of files) {
      o.check?.();
      const data = new Uint8Array(await f.arrayBuffer());
      const safeName = f.name.replace(/^\/+/, '').slice(0, 99);
      const nameBytes = utf8.encode(safeName);
      if (nameBytes.length > 99) throw Error('Filename too long for POSIX ustar name field: ' + f.name);
      const hdr = new Uint8Array(512);
      hdr.set(nameBytes, 0);
      writeOctalField(hdr, 100, 8, 0o644);
      writeOctalField(hdr, 108, 8, 0);
      writeOctalField(hdr, 116, 8, 0);
      writeOctalField(hdr, 124, 12, data.length);
      writeOctalField(hdr, 136, 12, Math.floor((f.lastModified || Date.now()) / 1000));
      hdr.fill(32, 148, 156);
      hdr[156] = 48; // '0' regular file
      hdr.set(utf8.encode('ustar\0'), 257);
      hdr[263] = 48; hdr[264] = 48;
      let sum = 0; for (const b of hdr) sum += b;
      hdr.set(utf8.encode(sum.toString(8).padStart(6, '0') + '\0 '), 148);
      chunks.push(hdr, data);
      const rem = data.length % 512;
      if (rem) chunks.push(new Uint8Array(512 - rem));
    }
    chunks.push(new Uint8Array(1024));
    const tarBlob = new Blob(chunks, {type: 'application/x-tar'});
    if (mode === 'Create uncompressed .tar') {
      return {blob: tarBlob, name: 'archive.tar', summary: `${files.length} files · uncompressed TAR`, details: files.map(f => `${f.name} (${f.size} B)`)};
    }
    const gzBuf = await new Response(tarBlob.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    const gzBlob = new Blob([gzBuf], {type: 'application/gzip'});
    return {blob: gzBlob, name: 'archive.tar.gz', summary: `${files.length} files · tar.gz`, details: files.map(f => `${f.name} (${f.size} B)`)};
  }

  function md5Bytes(bytes) {
    const r = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
    const k = Array.from({length: 64}, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0);
    const bitLen = bytes.length * 8;
    const padLen = ((bytes.length + 8) >> 6) * 64 + 64;
    const buf = new Uint8Array(padLen);
    buf.set(bytes);
    buf[bytes.length] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(padLen - 8, bitLen >>> 0, true);
    dv.setUint32(padLen - 4, Math.floor(bitLen / 4294967296) >>> 0, true);
    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    const rotl = (x, c) => (x << c) | (x >>> (32 - c));
    for (let off = 0; off < padLen; off += 64) {
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * i) % 16; }
        const w = dv.getUint32(off + g * 4, true);
        const temp = D;
        D = C; C = B;
        B = (B + rotl((A + F + k[i] + w) | 0, r[i])) | 0;
        A = temp;
      }
      a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
    }
    const out = new Uint8Array(16), odv = new DataView(out.buffer);
    [a0, b0, c0, d0].forEach((v, i) => odv.setUint32(i * 4, v >>> 0, true));
    return Array.from(out, b => b.toString(16).padStart(2, '0')).join('');
  }

  async function legacyHashTool(s, o = {}) {
    const mode = o.mode || 'Both MD5 & SHA-1';
    const bytes = utf8.encode(s);
    const lines = ['Notice: MD5 and SHA-1 are cryptographically broken; use only for legacy checksum compatibility, not passwords or signatures.', ''];
    if (mode !== 'SHA-1 only') lines.push('MD5:   ' + md5Bytes(bytes));
    if (mode !== 'MD5 only') {
      const sha1 = new Uint8Array(await crypto.subtle.digest('SHA-1', bytes));
      lines.push('SHA-1: ' + Array.from(sha1, b => b.toString(16).padStart(2, '0')).join(''));
    }
    return lines.join('\n');
  }

  const KECCAK_RC = [
    0x0000000000000001n,0x0000000000008082n,0x800000000000808an,0x8000000080008000n,
    0x000000000000808bn,0x0000000080000001n,0x8000000080008081n,0x8000000000008009n,
    0x000000000000008an,0x0000000000000088n,0x0000000080008009n,0x000000008000000an,
    0x000000008000808bn,0x800000000000008bn,0x8000000000008089n,0x8000000000008003n,
    0x8000000000008002n,0x8000000000000080n,0x000000000000800an,0x800000008000000an,
    0x8000000080008081n,0x8000000000008080n,0x0000000080000001n,0x8000000080008008n
  ];
  const KECCAK_ROT = [0,1,62,28,27,36,44,6,55,20,3,10,43,25,39,41,45,15,21,8,18,2,61,56,14];

  function keccakF1600(state) {
    const M64 = 0xffffffffffffffffn;
    const rotl64 = (v, r) => r === 0 ? v : ((v << BigInt(r)) | (v >> BigInt(64 - r))) & M64;
    const C = new Array(5), D = new Array(5), B = new Array(25);
    for (let round = 0; round < 24; round++) {
      for (let x = 0; x < 5; x++) C[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
      for (let x = 0; x < 5; x++) {
        D[x] = C[(x + 4) % 5] ^ rotl64(C[(x + 1) % 5], 1);
        for (let y = 0; y < 5; y++) state[x + y * 5] ^= D[x];
      }
      for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 5; x++) B[y + ((2 * x + 3 * y) % 5) * 5] = rotl64(state[x + y * 5], KECCAK_ROT[x + y * 5]);
      }
      for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 5; x++) state[x + y * 5] = B[x + y * 5] ^ ((~B[(x + 1) % 5 + y * 5] & M64) & B[(x + 2) % 5 + y * 5]);
      }
      state[0] ^= KECCAK_RC[round];
    }
  }

  function sha3Tool(s, o = {}) {
    const mode = o.mode || 'SHA3-256';
    const [bits, padByte] = ({
      'SHA3-224': [224, 0x06],
      'SHA3-256': [256, 0x06],
      'SHA3-384': [384, 0x06],
      'SHA3-512': [512, 0x06],
      'Keccak-256 (original)': [256, 0x01]
    })[mode] || [256, 0x06];
    const rate = (1600 - bits * 2) / 8;
    const msg = utf8.encode(s);
    const padSize = rate - (msg.length % rate);
    const padded = new Uint8Array(msg.length + padSize);
    padded.set(msg);
    padded[msg.length] ^= padByte;
    padded[padded.length - 1] ^= 0x80;
    const state = new Array(25).fill(0n);
    for (let off = 0; off < padded.length; off += rate) {
      for (let l = 0; l < rate / 8; l++) {
        let w = 0n;
        for (let b = 0; b < 8; b++) w |= BigInt(padded[off + l * 8 + b]) << BigInt(b * 8);
        state[l] ^= w;
      }
      keccakF1600(state);
    }
    const outBytes = bits / 8;
    let hex = '';
    for (let l = 0; l < Math.ceil(outBytes / 8); l++) {
      let w = state[l];
      for (let b = 0; b < 8 && l * 8 + b < outBytes; b++) {
        hex += Number((w >> BigInt(b * 8)) & 0xffn).toString(16).padStart(2, '0');
      }
    }
    return hex;
  }

  async function encryptDecryptFile(file, o = {}) {
    if (!file || typeof file.arrayBuffer !== 'function') throw Error('Choose a file to encrypt or a .tve file to decrypt.');
    const pass = o.passphrase || '';
    if (!pass) throw Error('Enter a passphrase.');
    const mode = o.mode || 'Encrypt file → .tve (AES-256-GCM)';
    const deriveKey = async salt => {
      const base = await crypto.subtle.importKey('raw', utf8.encode(pass), 'PBKDF2', false, ['deriveKey']);
      return crypto.subtle.deriveKey({name: 'PBKDF2', salt, iterations: 210000, hash: 'SHA-256'}, base, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
    };
    if (file.size > 33554432) throw Error('File exceeds 32 MiB limit.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (mode.startsWith('Decrypt')) {
      if (bytes.length < 34 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'TVE1') throw Error('Not a valid TVE1 encrypted Toolveris file.');
      const salt = bytes.subarray(4, 20), iv = bytes.subarray(20, 32);
      const nameLen = (bytes[32] << 8) | bytes[33];
      if (34 + nameLen > bytes.length) throw Error('Truncated TVE1 encrypted file header.');
      const cipher = bytes.subarray(34 + nameLen);
      const origName = utf8Decode.decode(bytes.subarray(34, 34 + nameLen)) || 'decrypted.bin';
      const key = await deriveKey(salt);
      let plain;
      try { plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv, additionalData: bytes.subarray(0, 34 + nameLen)}, key, cipher); }
      catch { throw Error('Decryption failed (wrong passphrase or tampered file).'); }
      const blob = new Blob([plain], {type: 'application/octet-stream'});
      return {blob, name: origName, summary: `Decrypted ${plain.byteLength} bytes`, details: [`Restored filename: ${origName}`, `Key derivation: PBKDF2-SHA256 (210,000 rounds)`]};
    }
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const nameB = utf8.encode(file.name.slice(0, 255));
    const header = new Uint8Array(34 + nameB.length);
    header.set(utf8.encode('TVE1'), 0);
    header.set(salt, 4);
    header.set(iv, 20);
    header[32] = (nameB.length >> 8) & 0xff;
    header[33] = nameB.length & 0xff;
    header.set(nameB, 34);
    const key = await deriveKey(salt);
    const cipher = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: header}, key, bytes));
    const out = new Uint8Array(header.length + cipher.length);
    out.set(header, 0);
    out.set(cipher, header.length);
    const blob = new Blob([out], {type: 'application/octet-stream'});
    return {blob, name: file.name + '.tve', summary: `Encrypted ${bytes.length} B → ${out.length} B`, details: ['Cipher: AES-256-GCM + AAD header authentication', 'KDF: PBKDF2-SHA256 (210,000 iterations)']};
  }

  function basicAuthTool(s, o = {}) {
    const mode = o.mode || 'Encode header';
    if (mode === 'Decode header') {
      const clean = s.trim().replace(/^Authorization:\s*/i, '').replace(/^Basic\s+/i, '');
      if (!clean) throw Error('Paste a Basic auth token or Authorization: Basic ... header.');
      const decoded = utf8Decode.decode(base64ToBytes(clean));
      const colon = decoded.indexOf(':');
      if (colon === -1) throw Error('Decoded token does not contain ":" separator.');
      const user = decoded.slice(0, colon), pass = decoded.slice(colon + 1);
      return [`Username: ${user}`, `Password: ${pass}`, `Decoded length: ${decoded.length} chars`].join('\n');
    }
    const user = o.username ?? '';
    const pass = o.password ?? '';
    if (!user && !pass) throw Error('Enter a username or password to encode.');
    const token = bytesToBase64(utf8.encode(`${user}:${pass}`));
    return [`Authorization: Basic ${token}`, '', `Raw Base64 token:`, token].join('\n');
  }

  function secretBoxTool(s, o = {}) {
    const mode = o.mode || 'Seal secret envelope';
    const pass = o.passphrase || '';
    if (!pass) throw Error('Enter a passphrase.');
    const MAGIC = '-----BEGIN TOOLVERIS ENCRYPTED NOTE-----\n';
    const END = '\n-----END TOOLVERIS ENCRYPTED NOTE-----';
    return (async () => {
      const derive = async salt => {
        const k = await crypto.subtle.importKey('raw', utf8.encode(pass), 'PBKDF2', false, ['deriveKey']);
        return crypto.subtle.deriveKey({name: 'PBKDF2', salt, iterations: 210000, hash: 'SHA-256'}, k, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
      };
      if (mode.startsWith('Unseal')) {
        const body = s.trim().replace(/^-----BEGIN TOOLVERIS ENCRYPTED NOTE-----\s*/,'').replace(/\s*-----END TOOLVERIS ENCRYPTED NOTE-----$/,'');
        if (!body) throw Error('Paste a Toolveris encrypted note envelope.');
        const env = JSON.parse(utf8Decode.decode(base64ToBytes(body)));
        if (env.v !== 1) throw Error('Unsupported note envelope version.');
        const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: base64ToBytes(env.iv)}, await derive(base64ToBytes(env.salt)), base64ToBytes(env.ct));
        const rec = JSON.parse(utf8Decode.decode(new Uint8Array(plain)));
        return [`Created: ${rec.createdAt}`, ...(rec.title ? [`Label: ${rec.title}`] : []), '', rec.note].join('\n');
      }
      if (!s.trim()) throw Error('Enter note text to seal.');
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const payload = utf8.encode(JSON.stringify({title: (o.label || '').trim(), createdAt: new Date().toISOString(), note: s}));
      const ct = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, await derive(salt), payload));
      const env = {v: 1, alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA256-210k', salt: bytesToBase64(salt), iv: bytesToBase64(iv), ct: bytesToBase64(ct)};
      return MAGIC + bytesToBase64(utf8.encode(JSON.stringify(env))).replace(/(.{1,64})/g, '$1\n').trim() + END;
    })();
  }

  async function structuredQrTool(s, o = {}) {
    const mode = o.mode || 'Wi-Fi network (WPA/WPA2)';
    const escWifi = v => String(v || '').replace(/([\\;,:""])/g, '\\$1');
    let payload = '';
    if (mode.startsWith('Wi-Fi')) {
      const ssid = (o.ssid || '').trim();
      if (!ssid) throw Error('Enter the Wi-Fi network name (SSID).');
      const sec = o.security || 'WPA';
      const pass = o.wifiPass || '';
      if (sec !== 'nopass' && !pass) throw Error('Enter the Wi-Fi password or select Open (nopass).');
      const hidden = o.hidden === 'Hidden SSID' ? 'true' : 'false';
      payload = `WIFI:T:${sec};S:${escWifi(ssid)};P:${sec === 'nopass' ? '' : escWifi(pass)};H:${hidden};;`;
    } else if (mode === 'vCard contact') {
      const name = (o.ssid || '').trim();
      if (!name) throw Error('Enter contact name.');
      payload = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${name}`, o.contactTel ? `TEL:${o.contactTel}` : '', o.contactEmail ? `EMAIL:${o.contactEmail}` : '', 'END:VCARD'].filter(Boolean).join('\n');
    } else {
      payload = s.trim();
      if (!payload) throw Error('Enter calendar or structured payload text.');
    }
    if (typeof document === 'undefined') {
      const m = b6a.encodeQRMatrix(payload, 'M');
      const sz = m.size || m.length;
      return {matrixSize: sz, name: mode.startsWith('Wi-Fi') ? 'wifi-qr.png' : 'structured-qr.png', details: [`QR grid: ${sz}×${sz}`, `Payload: ${payload.replace(/\n/g, ' | ')}`]};
    }
    const qr = await b6a.handlers['design.qr'](payload, {mode: 'M'});
    return {
      ...qr,
      name: mode.startsWith('Wi-Fi') ? 'wifi-qr.png' : 'structured-qr.png',
      details: [...(qr.details || []), `Payload: ${payload.replace(/\n/g, ' | ')}`]
    };
  }

  return {
    handlers: {
      'codec.filebase64': fileBase64Codec,
      'codec.compress': compressStreamCodec,
      'files.strings': extractBinaryStrings,
      'files.bulkrename': bulkRenameTool,
      'files.duplicates': findDuplicateFiles,
      'archive.tar': tarArchiveTool,
      'security.legacyhash': legacyHashTool,
      'security.sha3': sha3Tool,
      'files.encrypt': encryptDecryptFile,
      'security.basicauth': basicAuthTool,
      'security.secretbox': secretBoxTool,
      'design.wifiqr': structuredQrTool
    }
  };
})();

if (typeof module !== 'undefined') module.exports = batch15b;
