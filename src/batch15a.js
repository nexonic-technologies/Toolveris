'use strict';

const batch15a = (() => {
  const csv = typeof module !== 'undefined' ? require('./tools.js') : extraTools;
  const util = typeof module !== 'undefined' ? require('./utilities.js') : utilities;

  function jsonStringCodec(s, o = {}) {
    const mode = o.mode || 'Stringify (Escape text → JSON string)';
    if (mode.startsWith('Unstringify')) {
      const t = s.trim();
      if (!t) throw Error('Paste a quoted JSON string literal (e.g. "line 1\\nline 2").');
      const v = JSON.parse(t);
      if (typeof v !== 'string') throw Error('Expected a JSON string literal, got ' + typeof v + '.');
      return v;
    }
    return JSON.stringify(s);
  }

  function csvColumnsTool(s, o = {}) {
    const text = s.trim();
    if (!text) throw Error('Paste CSV or TSV data with a header row.');
    const sep = o.sep === 'Tab (TSV)' ? '\t' : o.sep === 'Semicolon (;)' ? ';' : ',';
    const rows = csv.parseCSV(text, sep).rows;
    if (!rows.length || !rows[0].length) throw Error('No columns found.');
    const headers = rows[0];
    const spec = (o.columns || '').trim();
    if (!spec) throw Error('Enter target column names/1-based numbers or insert specs (e.g. email, name, env=prod).');
    const specs = spec.split(',').map(x => x.trim()).filter(Boolean);
    const plan = specs.map(token => {
      const eq = token.indexOf('=');
      if (eq > 0) return {kind: 'const', header: token.slice(0, eq).trim(), val: token.slice(eq + 1)};
      const byName = headers.indexOf(token);
      if (byName !== -1) return {kind: 'col', idx: byName};
      if (/^\d+$/.test(token)) {
        const idx = Number(token) - 1;
        if (idx >= 0 && idx < headers.length) return {kind: 'col', idx};
      }
      throw Error('Unknown column selector: ' + token);
    });
    const esc = val => {
      const str = String(val ?? '');
      if (str.includes(sep) || str.includes('"') || str.includes('\n') || str.includes('\r')) {
        return '"' + str.replace(/"/g, '""') + '"';
      }
      return str;
    };
    const out = [plan.map(p => esc(p.kind === 'const' ? p.header : headers[p.idx])).join(sep)];
    for (let r = 1; r < rows.length; r++) {
      out.push(plan.map(p => esc(p.kind === 'const' ? p.val : (rows[r][p.idx] ?? ''))).join(sep));
    }
    return out.join('\n');
  }

  function formatHtmlTool(s, o = {}) {
    const text = s.trim();
    if (!text) throw Error('Paste HTML markup to format or minify.');
    const mode = o.mode || 'Format (2 spaces)';
    if (mode === 'Minify HTML') {
      const stash = [];
      const held = text.replace(/<(pre|script|style|textarea)\b[^>]*>[\s\S]*?<\/\1>/gi, m => {
        stash.push(m);
        return `<x-tv-stash-${stash.length - 1}/>`;
      });
      const collapsed = held.replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
      return collapsed.replace(/<x-tv-stash-(\d+)\/>/g, (_, i) => stash[Number(i)]);
    }
    const indentUnit = mode === 'Format (4 spaces)' ? '    ' : '  ';
    const voids = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
    const tokens = text.match(/<!--[\s\S]*?-->|<![^>]+>|<\/?[a-zA-Z][^>]*>|[^<]+/g) || [];
    const lines = [];
    let depth = 0, rawTag = '';
    for (const tok of tokens) {
      if (rawTag) {
        lines.push((indentUnit.repeat(depth)) + tok.trimEnd());
        if (new RegExp(`^</${rawTag}\\s*>`, 'i').test(tok.trim())) {
          depth = Math.max(0, depth - 1);
          rawTag = '';
        }
        continue;
      }
      if (tok.startsWith('</')) {
        depth = Math.max(0, depth - 1);
        lines.push(indentUnit.repeat(depth) + tok.trim());
      } else if (tok.startsWith('<!--') || tok.startsWith('<!')) {
        lines.push(indentUnit.repeat(depth) + tok.trim());
      } else if (tok.startsWith('<')) {
        const tagMatch = tok.match(/^<([a-zA-Z0-9:-]+)/);
        const tag = tagMatch ? tagMatch[1].toLowerCase() : '';
        const trimmed = tok.trim();
        lines.push(indentUnit.repeat(depth) + trimmed);
        const selfClose = trimmed.endsWith('/>') || voids.has(tag);
        if (!selfClose) {
          depth++;
          if (tag === 'pre' || tag === 'script' || tag === 'style' || tag === 'textarea') rawTag = tag;
        }
      } else {
        const trimmed = tok.trim();
        if (trimmed) lines.push(indentUnit.repeat(depth) + trimmed.replace(/\s+/g, ' '));
      }
    }
    return lines.join('\n');
  }

  const GIT_REF = [
    ['git switch -c <branch>', 'Safe', 'Create and check out a new branch'],
    ['git status -sb', 'Read-only', 'Compact branch and working tree summary'],
    ['git fetch --prune origin', 'Read-only', 'Update remote-tracking refs and drop deleted upstream branches'],
    ['git pull --ff-only origin main', 'Safe', 'Update local main only if fast-forward (never auto-merges)'],
    ['git stash push -u -m "wip"', 'Safe', 'Temporarily shelve modified + untracked files'],
    ['git worktree add ../wt-fix -b fix/bug main', 'Safe', 'Check out a second branch in an isolated directory'],
    ['git cherry-pick <sha>', 'Mutates HEAD', 'Copy one specific commit onto the current branch'],
    ['git bisect start && git bisect bad && git bisect good <tag>', 'Read-only', 'Binary-search commit history to find the regression commit'],
    ['git revert <sha>', 'Safe (history preserved)', 'Create a new inverse commit instead of rewriting shared history'],
    ['git reset --soft HEAD~1', 'Local rewrite', 'Undo last commit while keeping all edits staged'],
    ['git reset --hard HEAD', 'DESTRUCTIVE', 'Discard all uncommitted tracked edits permanently'],
    ['git push --force-with-lease origin <branch>', 'DESTRUCTIVE (shared)', 'Force push only if remote tip still matches local tracking ref']
  ];

  function gitCommandRef(s, o = {}) {
    const q = s.trim().toLowerCase();
    const filter = o.mode || 'All commands';
    const hits = GIT_REF.filter(([cmd, risk, desc]) => {
      if (filter === 'Read-only / Safe only' && /DESTRUCTIVE|rewrite/i.test(risk)) return false;
      if (!q) return true;
      return cmd.toLowerCase().includes(q) || risk.toLowerCase().includes(q) || desc.toLowerCase().includes(q);
    });
    if (!hits.length) throw Error('No matching Git reference entry for: ' + q);
    return hits.map(([cmd, risk, desc]) => `[${risk}] ${cmd}\n  → ${desc}`).join('\n\n');
  }

  const TRACKING_PARAMS = new Set([
    'fbclid','gclid','dclid','gbraid','wbraid','msclkid','twclid','ttclid','li_fat_id',
    'igshid','mc_cid','mc_eid','_hsenc','_hsmi','mkt_tok','vero_id','wickedid',
    'yclid','_openstat','ref_src','ref_url','si','spm','feature'
  ]);

  function cleanTrackingUrl(s) {
    const lines = s.split(/\r\n?|\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) throw Error('Paste one or more wrapped or tracking URLs.');
    const unwrapOne = raw => {
      let current = raw;
      const steps = [];
      for (let hop = 0; hop < 4; hop++) {
        let u;
        try { u = new URL(current); } catch { break; }
        const host = u.hostname.toLowerCase();
        if (host.endsWith('safelinks.protection.outlook.com') && u.searchParams.has('url')) {
          current = u.searchParams.get('url');
          steps.push('Unwrapped Outlook SafeLinks');
          continue;
        }
        if ((host === 'www.google.com' || host === 'google.com') && u.pathname === '/url' && (u.searchParams.has('q') || u.searchParams.has('url'))) {
          current = u.searchParams.get('q') || u.searchParams.get('url');
          steps.push('Unwrapped Google /url redirect');
          continue;
        }
        if (host.includes('urldefense.com') && u.pathname.startsWith('/v3/__')) {
          const m = u.pathname.match(/^\/v3\/__(.+?)__/);
          if (m) { current = decodeURIComponent(m[1]); steps.push('Unwrapped Proofpoint v3'); continue; }
        }
        if (host.includes('urldefense.proofpoint.com') && u.searchParams.has('u')) {
          current = decodeURIComponent(u.searchParams.get('u').replace(/-/g, '%').replace(/_/g, '/'));
          steps.push('Unwrapped Proofpoint v2');
          continue;
        }
        break;
      }
      let finalUrl;
      try { finalUrl = new URL(current); } catch { throw Error('Invalid URL: ' + raw); }
      const removed = [];
      for (const k of [...finalUrl.searchParams.keys()]) {
        if (k.toLowerCase().startsWith('utm_') || TRACKING_PARAMS.has(k.toLowerCase())) {
          finalUrl.searchParams.delete(k);
          removed.push(k);
        }
      }
      return {clean: finalUrl.toString(), notes: [...steps, ...(removed.length ? [`Removed ${removed.length} tracking params (${removed.join(', ')})`] : [])]};
    };
    return lines.map(l => {
      const r = unwrapOne(l);
      return r.notes.length ? `${r.clean}\n  (${r.notes.join(' · ')})` : r.clean;
    }).join('\n\n');
  }

  function tokenizeShellArgs(cmd) {
    const args = [];
    let cur = '', quote = '';
    for (let i = 0; i < cmd.length; i++) {
      const ch = cmd[i];
      if (quote) {
        if (ch === '\\' && quote === '"' && i + 1 < cmd.length) { cur += cmd[++i]; }
        else if (ch === quote) quote = '';
        else cur += ch;
      } else if (ch === "'" || ch === '"') {
        quote = ch;
      } else if (/\s/.test(ch)) {
        if (cur) { args.push(cur); cur = ''; }
      } else if (ch === '\\' && (cmd[i + 1] === '\n' || cmd[i + 1] === '\r')) {
        i++;
      } else {
        cur += ch;
      }
    }
    if (cur) args.push(cur);
    return args;
  }

  function dockerRunToCompose(s) {
    const args = tokenizeShellArgs(s.trim());
    if (!args.length) throw Error('Paste a "docker run ..." command.');
    let idx = 0;
    if (args[0] === 'docker') idx++;
    if (args[idx] === 'container') idx++;
    if (args[idx] !== 'run') throw Error('Expected "docker run ..." command.');
    idx++;
    let name = '', restart = '', network = '', workdir = '', user = '', privileged = false;
    const ports = [], volumes = [], env = [], cmd = [];
    let image = '';
    const needVal = (flag, i) => {
      if (flag.includes('=')) return [flag.slice(flag.indexOf('=') + 1), i];
      if (i + 1 >= args.length) throw Error('Missing value for flag: ' + flag);
      return [args[i + 1], i + 1];
    };
    for (let i = idx; i < args.length; i++) {
      const a = args[i];
      if (image) { cmd.push(a); continue; }
      if (!a.startsWith('-')) { image = a; continue; }
      if (a === '-d' || a === '--detach' || a === '--rm' || a === '-it' || a === '-i' || a === '-t') continue;
      if (a === '--privileged') { privileged = true; continue; }
      if (a === '--name' || a.startsWith('--name=')) { [name, i] = needVal(a, i); continue; }
      if (a === '--restart' || a.startsWith('--restart=')) { [restart, i] = needVal(a, i); continue; }
      if (a === '--network' || a === '--net' || a.startsWith('--network=')) { [network, i] = needVal(a, i); continue; }
      if (a === '-w' || a === '--workdir' || a.startsWith('--workdir=')) { [workdir, i] = needVal(a, i); continue; }
      if (a === '-u' || a === '--user' || a.startsWith('--user=')) { [user, i] = needVal(a, i); continue; }
      if (a === '-p' || a === '--publish' || a.startsWith('--publish=')) { let v; [v, i] = needVal(a, i); ports.push(v); continue; }
      if (a === '-v' || a === '--volume' || a.startsWith('--volume=')) { let v; [v, i] = needVal(a, i); volumes.push(v); continue; }
      if (a === '-e' || a === '--env' || a.startsWith('--env=')) { let v; [v, i] = needVal(a, i); env.push(v); continue; }
    }
    if (!image) throw Error('No container image specified in docker run command.');
    const svc = (name || image.split('/').pop().split(':')[0]).replace(/[^a-zA-Z0-9_-]/g, '-');
    const yaml = ['services:', `  ${svc}:`, `    image: ${image}`];
    if (name) yaml.push(`    container_name: ${name}`);
    if (restart) yaml.push(`    restart: ${restart}`);
    if (privileged) yaml.push(`    privileged: true`);
    if (workdir) yaml.push(`    working_dir: ${workdir}`);
    if (user) yaml.push(`    user: "${user}"`);
    if (network) yaml.push(`    networks:\n      - ${network}`);
    if (ports.length) yaml.push('    ports:', ...ports.map(p => `      - "${p}"`));
    if (volumes.length) yaml.push('    volumes:', ...volumes.map(v => `      - ${v}`));
    if (env.length) yaml.push('    environment:', ...env.map(e => `      - ${e}`));
    if (cmd.length) yaml.push(`    command: ${JSON.stringify(cmd)}`);
    if (network) yaml.push('networks:', `  ${network}:`, '    external: true');
    return yaml.join('\n');
  }

  function auditComposeFile(s) {
    const lines = s.split(/\r\n?|\n/);
    if (!lines.some(l => l.trim())) throw Error('Paste a compose.yaml / docker-compose.yml file.');
    const findings = [];
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i], n = i + 1;
      if (/privileged:\s*true/i.test(ln)) findings.push(`HIGH L${n}: privileged: true grants near-root host device access.`);
      if (/docker\.sock/i.test(ln)) findings.push(`HIGH L${n}: Mounting docker.sock exposes full host Docker daemon control.`);
      if (/network_mode:\s*["']?host/i.test(ln)) findings.push(`WARN L${n}: network_mode: host bypasses bridge port isolation.`);
      if (/image:\s*\S+:latest\b/i.test(ln) || (/image:\s*[^:\s#]+\s*$/.test(ln) && !ln.includes('@sha256:'))) {
        findings.push(`WARN L${n}: Unpinned image tag (${ln.trim()}) can drift unexpectedly.`);
      }
      if (/(PASSWORD|SECRET|API_KEY|TOKEN)\s*[:=]\s*[^\s$]/i.test(ln) && !/\$\{/.test(ln)) {
        findings.push(`HIGH L${n}: Hardcoded secret literal in environment; use secrets or \${ENV_VAR} interpolation.`);
      }
    }
    const text = s.toLowerCase();
    if (!text.includes('healthcheck:')) findings.push('INFO: No healthcheck defined for readiness verification.');
    if (!text.includes('read_only:')) findings.push('INFO: Consider read_only: true on stateless application containers.');
    return findings.length ? findings.join('\n') : 'OK: No common Compose reliability or security warnings found.';
  }

  function analyzeLogs(s) {
    const lines = s.split(/\r\n?|\n/).filter(l => l.trim());
    if (!lines.length) throw Error('Paste JSON lines, logfmt, or server log lines.');
    const grouped = [];
    for (const raw of lines) {
      if (grouped.length && /^\s+(at\s|Caused by:|Traceback|\.{3}\s+\d+\s+more)/.test(raw)) {
        grouped[grouped.length - 1] += '\n' + raw;
      } else {
        grouped.push(raw);
      }
    }
    const levels = new Map(), statuses = new Map(), signatures = new Map();
    let jsonCount = 0;
    for (const entry of grouped) {
      const firstLine = entry.split('\n')[0].trim();
      let lvl = 'OTHER', msg = firstLine;
      if (firstLine.startsWith('{')) {
        try {
          const obj = JSON.parse(firstLine);
          jsonCount++;
          lvl = String(obj.level || obj.severity || obj.lvl || 'INFO').toUpperCase();
          msg = String(obj.msg || obj.message || obj.error || firstLine);
        } catch { /* fallback to regex */ }
      } else {
        const lm = firstLine.match(/\b(FATAL|ERROR|WARN(?:ING)?|INFO|DEBUG|TRACE)\b/i);
        if (lm) lvl = lm[1].toUpperCase().replace('WARNING', 'WARN');
        const sm = firstLine.match(/"\s+([1-5]\d{2})\s+\d+/);
        if (sm) statuses.set(sm[1][0] + 'xx (' + sm[1] + ')', (statuses.get(sm[1][0] + 'xx (' + sm[1] + ')') || 0) + 1);
      }
      levels.set(lvl, (levels.get(lvl) || 0) + 1);
      if (lvl === 'ERROR' || lvl === 'FATAL') {
        const sig = msg.replace(/\b\d{2,}\b/g, '#').slice(0, 90);
        signatures.set(sig, (signatures.get(sig) || 0) + 1);
      }
    }
    const topErr = [...signatures.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
    return [
      `Events grouped: ${grouped.length} (from ${lines.length} raw lines · ${jsonCount} JSON events)`,
      'Severity counts: ' + [...levels.entries()].map(([k, v]) => `${k}=${v}`).join(', '),
      ...(statuses.size ? ['HTTP statuses: ' + [...statuses.entries()].map(([k, v]) => `${k}=${v}`).join(', ')] : []),
      '',
      'Top Error Signatures:',
      ...(topErr.length ? topErr.map(([sig, n]) => `  (${n}×) ${sig}`) : ['  (none)'])
    ].join('\n');
  }

  function buildPlaceholderSvg(_, o = {}) {
    const w = Number.isFinite(o.width) ? Math.round(o.width) : 640;
    const h = Number.isFinite(o.height) ? Math.round(o.height) : 360;
    if (w < 16 || h < 16 || w > 4096 || h > 4096) throw Error('Dimensions must be between 16 and 4096 px.');
    const bg = util.parseColor(o.bgColor || '#e2e8f0');
    const fg = util.parseColor(o.fgColor || '#334155');
    const bgHex = `rgb(${bg.r},${bg.g},${bg.b})`, fgHex = `rgb(${fg.r},${fg.g},${fg.b})`;
    const label = (o.label || `${w} × ${h}`).replace(/[<>&"]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));
    const fontSize = Math.max(12, Math.min(72, Math.round(Math.min(w, h) / 7)));
    const guide = o.mode === 'Crosshair & border'
      ? `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" fill="none" stroke="${fgHex}" stroke-opacity="0.22" stroke-width="2"/><line x1="0" y1="0" x2="${w}" y2="${h}" stroke="${fgHex}" stroke-opacity="0.12"/><line x1="${w}" y1="0" x2="0" y2="${h}" stroke="${fgHex}" stroke-opacity="0.12"/>`
      : '';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${bgHex}"/>${guide}<text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" fill="${fgHex}" font-family="system-ui, -apple-system, sans-serif" font-weight="600" font-size="${fontSize}">${label}</text></svg>`;
    const dataUri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    return `${svg}\n\n<!-- Data URI (${svg.length} bytes) -->\n${dataUri}`;
  }

  function stringEscapeCodec(s, o = {}) {
    const mode = o.mode || 'Escape (JS / C / Python)';
    if (mode === 'Escape Shell POSIX ($...)') {
      return "$'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t') + "'";
    }
    if (mode === 'Unescape string literal') {
      let clean = s.trim();
      if ((clean.startsWith('"') && clean.endsWith('"')) || (clean.startsWith("'") && clean.endsWith("'"))) {
        clean = clean.slice(1, -1);
      }
      return clean.replace(/\\(u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|n|r|t|b|f|v|\\|"|')/g, (m, full, uVar, u4, x2) => {
        if (uVar) return String.fromCodePoint(parseInt(uVar, 16));
        if (u4) return String.fromCharCode(parseInt(u4, 16));
        if (x2) return String.fromCharCode(parseInt(x2, 16));
        return ({n:'\n',r:'\r',t:'\t',b:'\b',f:'\f',v:'\v','\\':'\\','"':'"',"'":"'"}[full]) ?? m;
      });
    }
    return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t');
  }

  function classicCipher(s, o = {}) {
    const mode = o.mode || 'Caesar cipher';
    const shiftChar = (ch, delta) => {
      const code = ch.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCharCode(65 + ((code - 65 + delta) % 26 + 26) % 26);
      if (code >= 97 && code <= 122) return String.fromCharCode(97 + ((code - 97 + delta) % 26 + 26) % 26);
      return ch;
    };
    if (mode === 'Atbash (A ↔ Z)') {
      return [...s].map(ch => {
        const c = ch.charCodeAt(0);
        if (c >= 65 && c <= 90) return String.fromCharCode(90 - (c - 65));
        if (c >= 97 && c <= 122) return String.fromCharCode(122 - (c - 97));
        return ch;
      }).join('');
    }
    if (mode === 'Caesar brute-force (all 25 shifts)') {
      return Array.from({length: 25}, (_, i) => `Shift +${String(i + 1).padStart(2, '0')}: ${[...s].map(c => shiftChar(c, i + 1)).join('')}`).join('\n');
    }
    if (mode.startsWith('Vigenère')) {
      const key = (o.key || '').toUpperCase().replace(/[^A-Z]/g, '');
      if (!key) throw Error('Enter an alphabetic Vigenère key (A-Z).');
      const sign = mode.includes('Decode') ? -1 : 1;
      let ki = 0;
      return [...s].map(ch => {
        if (!/[A-Za-z]/.test(ch)) return ch;
        const kShift = key.charCodeAt(ki++ % key.length) - 65;
        return shiftChar(ch, sign * kShift);
      }).join('');
    }
    const shift = Number.isFinite(o.shift) ? Math.round(o.shift) : 3;
    return [...s].map(c => shiftChar(c, shift)).join('');
  }

  const PIPELINE_OPS = {
    trim: x => x.trim(),
    lowercase: x => x.toLowerCase(),
    uppercase: x => x.toUpperCase(),
    sort_lines: x => x.split(/\r\n?|\n/).sort().join('\n'),
    unique_lines: x => [...new Set(x.split(/\r\n?|\n/))].join('\n'),
    url_encode: x => encodeURIComponent(x),
    url_decode: x => decodeURIComponent(x),
    hex_encode: x => Array.from(new TextEncoder().encode(x), b => b.toString(16).padStart(2, '0')).join(''),
    hex_decode: x => {
      const h = x.replace(/\s+/g, '');
      if (h.length % 2 || !/^[0-9a-fA-F]*$/.test(h)) throw Error('Invalid hex string in pipeline.');
      return new TextDecoder('utf-8', {fatal: true}).decode(Uint8Array.from({length: h.length / 2}, (_, i) => parseInt(h.slice(i * 2, i * 2 + 2), 16)));
    },
    base64_encode: x => {
      let raw = ''; for (const b of new TextEncoder().encode(x)) raw += String.fromCharCode(b);
      return btoa(raw);
    },
    base64_decode: x => new TextDecoder('utf-8', {fatal: true}).decode(Uint8Array.from(atob(x.trim()), c => c.charCodeAt(0))),
    json_minify: x => JSON.stringify(JSON.parse(x)),
    json_pretty: x => JSON.stringify(JSON.parse(x), null, 2),
    rot13: x => x.replace(/[A-Za-z]/g, c => String.fromCharCode((c <= 'Z' ? 90 : 122) >= (c = c.charCodeAt(0) + 13) ? c : c - 26)),
    sha256: async x => {
      const dig = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(x));
      return Array.from(new Uint8Array(dig), b => b.toString(16).padStart(2, '0')).join('');
    }
  };

  async function runTransformPipeline(s, o = {}) {
    const mode = o.mode || 'Run recipe steps';
    const rawRecipe = (o.recipe || '').trim();
    if (!rawRecipe) throw Error('Enter comma-separated operations (e.g. trim, lowercase, base64_encode) or a JSON array.');
    let steps;
    if (rawRecipe.startsWith('[')) {
      const parsed = JSON.parse(rawRecipe);
      if (!Array.isArray(parsed)) throw Error('JSON recipe must be an array of operation names.');
      steps = parsed.map(x => String(x).trim());
    } else {
      steps = rawRecipe.split(/[,\n>|]+/).map(x => x.trim()).filter(Boolean);
    }
    if (!steps.length || steps.length > 20) throw Error('Recipe must contain 1 to 20 operations.');
    for (const op of steps) {
      if (!Object.hasOwn(PIPELINE_OPS, op)) {
        throw Error(`Unknown operation "${op}". Available: ${Object.keys(PIPELINE_OPS).join(', ')}`);
      }
    }
    if (mode === 'Export recipe JSON') {
      return JSON.stringify({toolverisRecipe: 1, steps}, null, 2);
    }
    let val = s;
    const trace = [];
    for (let i = 0; i < steps.length; i++) {
      o.check?.();
      val = await PIPELINE_OPS[steps[i]](val);
      trace.push(`Step ${i + 1} (${steps[i]}): ${val.length} chars`);
    }
    if (mode === 'Final output only') return val;
    return [trace.join('\n'), '', 'Output:', val].join('\n');
  }

  return {
    handlers: {
      'dev.jsonstring': jsonStringCodec,
      'data.csvcolumns': csvColumnsTool,
      'dev.htmlformat': formatHtmlTool,
      'dev.gitref': gitCommandRef,
      'web.urlclean': cleanTrackingUrl,
      'dev.docker2compose': dockerRunToCompose,
      'dev.composeaudit': auditComposeFile,
      'dev.logparse': analyzeLogs,
      'design.placeholder': buildPlaceholderSvg,
      'codec.escape': stringEscapeCodec,
      'codec.cipher': classicCipher,
      'codec.pipeline': runTransformPipeline
    }
  };
})();

if (typeof module !== 'undefined') module.exports = batch15a;
