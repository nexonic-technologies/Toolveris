'use strict';

const batch13b = (() => {
  function mergePatch(target, patch) {
    if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return patch;
    const base = target && typeof target === 'object' && !Array.isArray(target) ? {...target} : {};
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete base[k];
      else base[k] = mergePatch(base[k], v);
    }
    return base;
  }

  function jsonMergePatch(input, o = {}) {
    let target, patch;
    try { target = JSON.parse(String(input ?? '').trim()); } catch { throw Error('First input must be valid target JSON.'); }
    try { patch = JSON.parse(String(o.other ?? '').trim()); } catch { throw Error('Second input must be valid JSON Merge Patch.'); }
    return JSON.stringify(mergePatch(target, patch), null, 2);
  }

  function parseCsvGrid(raw) {
    const lines = String(raw ?? '').trim().split(/\r\n?|\n/).filter(Boolean);
    if (lines.length < 2) throw Error('Enter CSV with a header row and at least 1 data row.');
    return lines.map(line => {
      const cells = []; let cur = '', q = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
        else if (c === '"') q = true;
        else if (c === ',') { cells.push(cur); cur = ''; }
        else cur += c;
      }
      cells.push(cur);
      return cells;
    });
  }

  function csvFilterSort(input, o = {}) {
    const grid = parseCsvGrid(input);
    const headers = grid[0], rows = grid.slice(1);
    const colSpec = String(o.col || '1').trim();
    const ci = /^\d+$/.test(colSpec) ? Number(colSpec) - 1 : headers.indexOf(colSpec);
    if (ci < 0 || ci >= headers.length) throw Error('Specify a valid column name or 1-based index.');

    const op = o.mode || 'Contains';
    const val = String(o.val ?? '').trim();
    const filtered = !val && op !== 'Equals' ? rows : rows.filter(r => {
      const cell = String(r[ci] ?? '');
      if (op === 'Equals') return cell === val;
      if (op === 'Contains') return cell.toLowerCase().includes(val.toLowerCase());
      const na = Number(cell), nb = Number(val);
      if (!Number.isFinite(na) || !Number.isFinite(nb)) return false;
      return op === 'Greater than (>)' ? na > nb : na < nb;
    });

    if (o.sortDir && o.sortDir !== 'Original order') {
      const dir = o.sortDir === 'Descending' ? -1 : 1;
      filtered.sort((a, b) => String(a[ci] ?? '').localeCompare(String(b[ci] ?? ''), undefined, {numeric: true}) * dir);
    }
    const esc = v => (String(v).includes(',') || String(v).includes('"')) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
    return [headers.map(esc).join(','), ...filtered.map(r => r.map(esc).join(','))].join('\n');
  }

  function xmlJsonTool(input, o = {}) {
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Enter XML or JSON to convert.');
    if (o.mode === 'JSON to XML') {
      let obj;
      try { obj = JSON.parse(raw); } catch { throw Error('Input must be valid JSON.'); }
      const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const toXml = (key, val, depth) => {
        const pad = '  '.repeat(depth);
        if (Array.isArray(val)) return val.map(item => toXml(key, item, depth)).join('\n');
        if (val && typeof val === 'object') {
          const attrs = val['@attributes'] ? Object.entries(val['@attributes']).map(([ak, av]) => ` ${ak}="${esc(av).replace(/"/g, '&quot;')}"`).join('') : '';
          const children = Object.entries(val).filter(([k]) => k !== '@attributes' && k !== '#text');
          if (!children.length) return `${pad}<${key}${attrs}>${esc(val['#text'] ?? '')}</${key}>`;
          return `${pad}<${key}${attrs}>\n${children.map(([ck, cv]) => toXml(ck, cv, depth + 1)).join('\n')}\n${pad}</${key}>`;
        }
        return `${pad}<${key}>${esc(val ?? '')}</${key}>`;
      };
      const entries = Object.entries(obj);
      if (entries.length !== 1) return toXml('root', obj, 0);
      return toXml(entries[0][0], entries[0][1], 0);
    }

    const clean = raw.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '').trim();
    let pos = 0;
    const parseNode = () => {
      while (pos < clean.length && /\s/.test(clean[pos])) pos++;
      if (clean[pos] !== '<') throw Error('Expected "<" starting XML element.');
      const closeBracket = clean.indexOf('>', pos);
      if (closeBracket < 0) throw Error('Unterminated XML tag.');
      const tagContent = clean.slice(pos + 1, closeBracket).trim();
      pos = closeBracket + 1;
      const selfClosing = tagContent.endsWith('/');
      const innerHeader = (selfClosing ? tagContent.slice(0, -1) : tagContent).trim();
      const nameM = innerHeader.match(/^([A-Za-z_][\w:.-]*)/);
      if (!nameM) throw Error('Invalid XML tag name near: ' + innerHeader.slice(0, 20));
      const tagName = nameM[1];
      const attrs = {};
      for (const am of innerHeader.slice(tagName.length).matchAll(/([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        attrs[am[1]] = am[2] ?? am[3] ?? '';
      }
      if (selfClosing) return {name: tagName, value: Object.keys(attrs).length ? {'@attributes': attrs} : ''};

      const obj = {};
      if (Object.keys(attrs).length) obj['@attributes'] = attrs;
      let text = '';
      while (pos < clean.length) {
        if (clean.startsWith(`</${tagName}>`, pos)) {
          pos += tagName.length + 3;
          break;
        }
        if (clean[pos] === '<') {
          if (clean.startsWith('</', pos)) throw Error(`Mismatched closing tag before </${tagName}>.`);
          const child = parseNode();
          if (Object.hasOwn(obj, child.name)) {
            if (!Array.isArray(obj[child.name])) obj[child.name] = [obj[child.name]];
            obj[child.name].push(child.value);
          } else {
            obj[child.name] = child.value;
          }
        } else {
          const nextLt = clean.indexOf('<', pos);
          if (nextLt < 0) throw Error(`Unclosed XML element <${tagName}>.`);
          text += clean.slice(pos, nextLt);
          pos = nextLt;
        }
      }
      const trimmed = text.trim();
      const hasChildren = Object.keys(obj).some(k => k !== '@attributes');
      if (!hasChildren && !obj['@attributes']) return {name: tagName, value: trimmed};
      if (trimmed) obj['#text'] = trimmed;
      return {name: tagName, value: obj};
    };
    const root = parseNode();
    return JSON.stringify({[root.name]: root.value}, null, 2);
  }

  function regexReplaceTool(input, o = {}) {
    const s = String(input ?? '');
    const pat = String(o.pattern || '');
    const repl = String(o.replacement ?? '');
    const flags = String(o.flags ?? 'g');
    if (!pat) throw Error('Enter a regular expression pattern.');
    if (/[^gimsuy]/.test(flags)) throw Error('Supported RegExp flags: g, i, m, s, u, y.');
    let rx;
    try { rx = new RegExp(pat, flags); } catch (e) { throw Error('Invalid RegExp: ' + e.message); }
    const out = s.replace(rx, repl);
    if (out.length > 2097152) throw Error('Replaced text exceeds 2 MiB output limit.');
    return out;
  }

  function cacheControlTool(input, o = {}) {
    if (o.mode === 'Build Cache-Control header') {
      const parts = [o.visibility || 'public'];
      if (Number.isFinite(o.maxAge) && o.maxAge >= 0) parts.push(`max-age=${Math.round(o.maxAge)}`);
      if (Number.isFinite(o.sMaxAge) && o.sMaxAge > 0) parts.push(`s-maxage=${Math.round(o.sMaxAge)}`);
      if (o.swr) parts.push(`stale-while-revalidate=${o.swr}`);
      if (o.immutable === 'Yes') parts.push('immutable');
      return 'Cache-Control: ' + parts.join(', ');
    }
    const raw = String(input ?? '').trim().replace(/^cache-control:\s*/i, '');
    if (!raw) throw Error('Enter an HTTP Cache-Control header value.');
    const directives = raw.split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
    const notes = [];
    if (directives.includes('no-store') && directives.some(d => d.startsWith('max-age=')))
      notes.push('WARN: no-store overrides max-age caches cleanly; remove max-age if uncacheable.');
    if (directives.includes('immutable') && !directives.some(d => d.startsWith('max-age=')))
      notes.push('WARN: immutable has little effect without a positive max-age.');
    if (directives.includes('public') && directives.includes('private'))
      notes.push('ERROR: Conflicting public and private visibility directives.');
    return [`Directives (${directives.length}): ${directives.join(', ')}`, ...(notes.length ? ['', ...notes] : ['', 'Cache-Control directives look consistent.'])].join('\n');
  }

  function viewportMetaTool(input, o = {}) {
    if (o.mode === 'Generate accessible viewport meta') {
      return '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />';
    }
    const raw = String(input ?? '').trim();
    if (!raw) throw Error('Paste a <meta name="viewport"> tag or content string.');
    const m = raw.match(/content=["']([^"']+)["']/i);
    const content = (m ? m[1] : raw).toLowerCase();
    const pairs = Object.fromEntries(content.split(',').map(p => p.trim().split('=').map(x => x.trim())));
    const warnings = [];
    if (pairs['user-scalable'] === 'no' || pairs['user-scalable'] === '0')
      warnings.push('ERROR (a11y): user-scalable=no blocks pinch-to-zoom (fails WCAG 1.4.4 Resize text).');
    if (pairs['maximum-scale'] && Number(pairs['maximum-scale']) < 2)
      warnings.push(`WARN (a11y): maximum-scale=${pairs['maximum-scale']} restricts zooming below 200%.`);
    if (pairs.width !== 'device-width')
      warnings.push('WARN: width=device-width is recommended for responsive mobile layout.');
    return [`Parsed properties: ${JSON.stringify(pairs)}`, ...(warnings.length ? ['', ...warnings] : ['', 'Viewport configuration allows user zoom cleanly.'])].join('\n');
  }

  function vector3dTool(input, o = {}) {
    const parseVec = (raw, label) => {
      const nums = String(raw ?? '').split(/[\s,;]+/).filter(Boolean).map(Number);
      if (nums.length !== 3 || nums.some(n => !Number.isFinite(n)))
        throw Error(`Enter 3 numeric components (x, y, z) for ${label}.`);
      return nums;
    };
    const [ax, ay, az] = parseVec(input, 'Vector A');
    const [bx, by, bz] = parseVec(o.other, 'Vector B');
    const dot = ax * bx + ay * by + az * bz;
    const cross = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    const magA = Math.hypot(ax, ay, az), magB = Math.hypot(bx, by, bz);
    const cosT = magA > 0 && magB > 0 ? Math.max(-1, Math.min(1, dot / (magA * magB))) : 1;
    const angleDeg = (Math.acos(cosT) * 180) / Math.PI;
    return [
      `Vector A: <${ax}, ${ay}, ${az}>  (|A| = ${magA.toFixed(6)})`,
      `Vector B: <${bx}, ${by}, ${bz}>  (|B| = ${magB.toFixed(6)})`,
      `Dot product (A · B): ${dot.toFixed(6)}`,
      `Cross product (A × B): <${cross.map(v => Number(v.toFixed(6))).join(', ')}>`,
      `Angle between A and B: ${angleDeg.toFixed(4)}° (${cosT === 0 ? 'Orthogonal' : Math.abs(Math.abs(cosT) - 1) < 1e-9 ? 'Parallel' : 'Oblique'})`
    ].join('\n');
  }

  function linearSolver(input) {
    const rows = String(input ?? '').trim().split(/\r\n?|\n/).map(l => l.trim()).filter(Boolean).map(l => l.split(/[\s,;]+/).map(Number));
    const n = rows.length;
    if (n < 2 || n > 4 || rows.some(r => r.length !== n + 1 || r.some(v => !Number.isFinite(v))))
      throw Error('Enter an n × (n+1) augmented matrix (2, 3, or 4 rows; e.g. "2 1 5\\n1 -1 1").');
    const A = rows.map(r => [...r]);
    for (let i = 0; i < n; i++) {
      let piv = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[piv][i])) piv = r;
      if (Math.abs(A[piv][i]) < 1e-12) throw Error('System is singular (zero pivot): no unique solution.');
      [A[i], A[piv]] = [A[piv], A[i]];
      for (let r = 0; r < n; r++) {
        if (r === i) continue;
        const f = A[r][i] / A[i][i];
        for (let c = i; c <= n; c++) A[r][c] -= f * A[i][c];
      }
    }
    const vars = ['x', 'y', 'z', 'w'];
    return A.map((r, i) => `${vars[i]} = ${Number((r[n] / r[i]).toFixed(8))}`).join('\n');
  }

  function kinematicsTool(_input, o = {}) {
    if (o.mode === 'Projectile trajectory (v, angle)') {
      const v0 = Number(o.u ?? 25), deg = Number(o.angleDeg ?? 45), g = Number(o.a ?? 9.80665);
      if (![v0, deg, g].every(Number.isFinite) || v0 < 0 || deg < 0 || deg > 90 || g <= 0)
        throw Error('Require speed >= 0, angle 0–90°, and gravity > 0.');
      const rad = (deg * Math.PI) / 180;
      const vx = v0 * Math.cos(rad), vy = v0 * Math.sin(rad);
      const tFlight = (2 * vy) / g;
      const maxH = (vy * vy) / (2 * g);
      const range = vx * tFlight;
      return [
        `Launch speed: ${v0} m/s @ ${deg}° (g = ${g} m/s²)`,
        `Horizontal range: ${range.toFixed(3)} m`,
        `Peak height: ${maxH.toFixed(3)} m`,
        `Time of flight (level ground): ${tFlight.toFixed(3)} s`
      ].join('\n');
    }
    const u = Number(o.u ?? 0), a = Number(o.a ?? 9.80665), t = Number(o.t ?? 3);
    if (![u, a, t].every(Number.isFinite) || t < 0) throw Error('Require finite u, a, and time t >= 0.');
    const v = u + a * t;
    const s = u * t + 0.5 * a * t * t;
    return [
      `Inputs: u = ${u} m/s, a = ${a} m/s², t = ${t} s`,
      `Final velocity (v = u + at): ${v.toFixed(4)} m/s`,
      `Displacement (s = ut + ½at²): ${s.toFixed(4)} m`,
      `Average velocity: ${((u + v) / 2).toFixed(4)} m/s`
    ].join('\n');
  }

  function runningPace(_input, o = {}) {
    const distKm = o.mode === '1 mile' ? 1.609344 : o.mode === '5K' ? 5 : o.mode === '10K' ? 10 : o.mode === 'Half marathon (21.0975 km)' ? 21.0975 : o.mode === 'Marathon (42.195 km)' ? 42.195 : Number(o.customKm ?? 5);
    const totalSec = (Number(o.hours ?? 0) * 3600) + (Number(o.minutes ?? 25) * 60) + Number(o.seconds ?? 0);
    if (!Number.isFinite(distKm) || distKm <= 0 || !Number.isFinite(totalSec) || totalSec <= 0)
      throw Error('Distance and elapsed duration must both be positive.');
    const fmtPace = sec => {
      const m = Math.floor(sec / 60), s = Math.round(sec % 60);
      return `${m}:${String(s === 60 ? 0 : s).padStart(2, '0')}`;
    };
    const fmtDur = sec => {
      const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round(sec % 60);
      return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
    };
    const secPerKm = totalSec / distKm;
    const secPerMi = totalSec / (distKm / 1.609344);
    const kmh = (distKm / (totalSec / 3600));
    return [
      `Distance: ${distKm.toFixed(3)} km · Time: ${fmtDur(totalSec)}`,
      `Pace: ${fmtPace(secPerKm)} /km  ·  ${fmtPace(secPerMi)} /mi`,
      `Speed: ${kmh.toFixed(2)} km/h  ·  ${(kmh / 1.609344).toFixed(2)} mph`,
      '',
      `Projected splits at current pace: 5K ${fmtDur(secPerKm * 5)} · 10K ${fmtDur(secPerKm * 10)} · Half ${fmtDur(secPerKm * 21.0975)} · Full ${fmtDur(secPerKm * 42.195)}`
    ].join('\n');
  }

  function smartTitleCase(input, o = {}) {
    const s = String(input ?? '');
    if (!s.trim()) throw Error('Enter text to apply Title Case or Sentence case.');
    if (o.mode === 'Sentence case') {
      return s.toLowerCase().replace(/(^\s*|[.!?]\s+)(\p{Ll})/gu, (_, pre, ch) => pre + ch.toLocaleUpperCase());
    }
    const minor = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'nor', 'of', 'on', 'or', 'so', 'the', 'to', 'up', 'yet', 'with', 'from', 'into', 'over']);
    const words = s.split(/(\s+)/);
    const wordIndices = words.map((w, i) => /\S/.test(w) ? i : -1).filter(i => i >= 0);
    const firstIdx = wordIndices[0], lastIdx = wordIndices[wordIndices.length - 1];
    return words.map((tok, idx) => {
      if (/^\s+$/.test(tok)) return tok;
      if (/^[A-Z0-9]{2,}$/.test(tok)) return tok; // Preserve acronyms (NASA, HTTP, API)
      const low = tok.toLocaleLowerCase();
      if (idx !== firstIdx && idx !== lastIdx && minor.has(low)) return low;
      return tok.split('-').map((p, pi) => {
        const pl = p.toLocaleLowerCase();
        if (pi > 0 && minor.has(pl)) return pl;
        return pl.replace(/^\p{L}/u, c => c.toLocaleUpperCase());
      }).join('-');
    }).join('');
  }

  function cutColumns(input, o = {}) {
    const lines = String(input ?? '').split(/\r\n?|\n/);
    const fieldIdx = Number.isInteger(o.fieldNum) ? o.fieldNum : 1;
    if (fieldIdx < 1 || fieldIdx > 500) throw Error('Column number must be between 1 and 500.');
    const delim = o.mode === 'Tab' ? '\t' : o.mode === 'Whitespace' ? /\s+/ : o.mode === 'Colon (:)' ? ':' : o.mode === 'Pipe (|)' ? '|' : ',';
    return lines.map(l => {
      if (!l.trim()) return '';
      const cols = typeof delim === 'string' ? l.split(delim) : l.trim().split(delim);
      return (cols[fieldIdx - 1] ?? '').trim();
    }).join('\n');
  }

  const handlers = {
    'dev.jsonmerge': jsonMergePatch,
    'data.csvfilter': csvFilterSort,
    'data.xmljson': xmlJsonTool,
    'dev.regexreplace': regexReplaceTool,
    'web.cachecontrol': cacheControlTool,
    'web.viewport': viewportMetaTool,
    'math.vector': vector3dTool,
    'math.linsolve': linearSolver,
    'eng.kinematics': kinematicsTool,
    'everyday.pace': runningPace,
    'text.titlecase': smartTitleCase,
    'text.cut': cutColumns
  };
  return {handlers, mergePatch};
})();
if (typeof module !== 'undefined') module.exports = batch13b;
