'use strict';

const audioTools = (() => {
  const MAX_WAV_BYTES = 24 * 1024 * 1024;
  const ascii = (bytes, start, len) => String.fromCharCode(...bytes.subarray(start, start + len));

  function parseWavBytes(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (!bytes.length || bytes.length > MAX_WAV_BYTES)
      throw Error('Choose a WAV file up to 24 MiB.');
    if (bytes.length < 44 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WAVE')
      throw Error('Choose a valid RIFF/WAVE audio file.');
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const riffSize = dv.getUint32(4, true);
    if (riffSize < 36 || riffSize + 8 > bytes.length)
      throw Error('Incomplete or corrupt WAVE container.');

    let fmt = null, dataOffset = -1, dataSize = 0;
    const infoTags = {};
    let pos = 12;
    const endLimit = riffSize + 8;
    while (pos + 8 <= endLimit) {
      const id = ascii(bytes, pos, 4);
      const size = dv.getUint32(pos + 4, true);
      const body = pos + 8;
      if (body + size > endLimit) throw Error('Truncated WAV chunk (' + id + ').');
      if (id === 'fmt ') {
        if (size < 16) throw Error('Invalid WAV fmt chunk.');
        const audioFormat = dv.getUint16(body, true);
        const channels = dv.getUint16(body + 2, true);
        const sampleRate = dv.getUint32(body + 4, true);
        const byteRate = dv.getUint32(body + 8, true);
        const blockAlign = dv.getUint16(body + 12, true);
        const bitsPerSample = dv.getUint16(body + 14, true);
        let effectiveFormat = audioFormat;
        if (audioFormat === 0xfffe && size >= 40) effectiveFormat = dv.getUint16(body + 24, true);
        fmt = {audioFormat: effectiveFormat, channels, sampleRate, byteRate, blockAlign, bitsPerSample};
      } else if (id === 'data') {
        dataOffset = body;
        dataSize = size;
      } else if (id === 'LIST' && size >= 4 && ascii(bytes, body, 4) === 'INFO') {
        let p = body + 4;
        while (p + 8 <= body + size) {
          const tag = ascii(bytes, p, 4);
          const tlen = dv.getUint32(p + 4, true);
          if (p + 8 + tlen > body + size) break;
          const val = new TextDecoder().decode(bytes.subarray(p + 8, p + 8 + tlen)).replace(/\0+$/, '').trim();
          if (val) infoTags[tag] = val;
          p += 8 + tlen + (tlen & 1);
        }
      }
      pos = body + size + (size & 1);
    }

    if (!fmt || dataOffset < 0) throw Error('WAV file is missing fmt or data chunk.');
    if (![1, 3].includes(fmt.audioFormat))
      throw Error('Only uncompressed PCM or IEEE-float WAV files are supported.');
    if (fmt.channels < 1 || fmt.channels > 8) throw Error('Supported channel count is 1 to 8.');
    if (fmt.sampleRate < 8000 || fmt.sampleRate > 192000) throw Error('Sample rate must be 8,000 to 192,000 Hz.');
    if (![8, 16, 24, 32].includes(fmt.bitsPerSample) || (fmt.audioFormat === 3 && fmt.bitsPerSample !== 32))
      throw Error('Unsupported WAV bit depth.');
    const bytesPerSample = fmt.bitsPerSample / 8;
    const expectedAlign = fmt.channels * bytesPerSample;
    if (fmt.blockAlign !== expectedAlign) throw Error('Invalid WAV block alignment.');

    const frames = Math.floor(dataSize / fmt.blockAlign);
    const duration = frames / fmt.sampleRate;
    const samples = new Float32Array(frames * fmt.channels);
    let peak = 0, sumSq = 0, clipped = 0;

    for (let i = 0; i < samples.length; i++) {
      const off = dataOffset + i * bytesPerSample;
      let s;
      if (fmt.audioFormat === 3) {
        s = dv.getFloat32(off, true);
        if (!Number.isFinite(s)) s = 0;
      } else if (fmt.bitsPerSample === 8) {
        s = (bytes[off] - 128) / 128;
      } else if (fmt.bitsPerSample === 16) {
        s = dv.getInt16(off, true) / 32768;
      } else if (fmt.bitsPerSample === 24) {
        let v = bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16);
        if (v & 0x800000) v |= 0xff000000;
        s = v / 8388608;
      } else {
        s = dv.getInt32(off, true) / 2147483648;
      }
      samples[i] = s;
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
      if (abs >= 0.9999) clipped++;
      sumSq += s * s;
    }

    const rms = samples.length ? Math.sqrt(sumSq / samples.length) : 0;
    const toDb = x => x > 1e-10 ? (20 * Math.log10(x)).toFixed(2) + ' dBFS' : '-∞ dBFS';
    return {
      ...fmt,
      frames,
      duration,
      peak,
      rms,
      peakDb: toDb(peak),
      rmsDb: toDb(rms),
      clipped,
      infoTags,
      samples
    };
  }

  function encodeWav16(samples, channels, sampleRate) {
    const dataBytes = samples.length * 2;
    const buf = new ArrayBuffer(44 + dataBytes);
    const dv = new DataView(buf);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };
    writeStr(0, 'RIFF');
    dv.setUint32(4, 36 + dataBytes, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true);
    dv.setUint16(22, channels, true);
    dv.setUint32(24, sampleRate, true);
    dv.setUint32(28, sampleRate * channels * 2, true);
    dv.setUint16(32, channels * 2, true);
    dv.setUint16(34, 16, true);
    writeStr(36, 'data');
    dv.setUint32(40, dataBytes, true);
    for (let i = 0; i < samples.length; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      dv.setInt16(44 + i * 2, clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767), true);
    }
    return new Blob([buf], {type: 'audio/wav'});
  }

  async function inspectWav(file, o = {}) {
    if (!file || !file.size || file.size > MAX_WAV_BYTES)
      throw Error('Choose a WAV audio file up to 24 MiB.');
    o.check?.();
    const parsed = parseWavBytes(new Uint8Array(await file.arrayBuffer()));
    const lines = [
      'File: ' + (file.name || 'audio.wav') + ' (' + file.size.toLocaleString('en-US') + ' bytes)',
      'Format: ' + (parsed.audioFormat === 3 ? 'IEEE Float' : 'PCM') + ' · ' + parsed.bitsPerSample + '-bit',
      'Channels: ' + parsed.channels + (parsed.channels === 1 ? ' (Mono)' : parsed.channels === 2 ? ' (Stereo)' : ''),
      'Sample rate: ' + parsed.sampleRate.toLocaleString('en-US') + ' Hz',
      'Frames: ' + parsed.frames.toLocaleString('en-US') + ' · Duration: ' + parsed.duration.toFixed(3) + ' s',
      'Bitrate: ' + Math.round((parsed.sampleRate * parsed.channels * parsed.bitsPerSample) / 1000) + ' kbps',
      'Peak level: ' + parsed.peakDb + ' · RMS level: ' + parsed.rmsDb,
      'Clipped samples (>= 0 dBFS): ' + parsed.clipped
    ];
    const tags = Object.entries(parsed.infoTags);
    if (tags.length) lines.push('Metadata tags: ' + tags.map(([k, v]) => k + '=' + v).join(', '));
    return lines.join('\n');
  }

  async function trimWav(file, o = {}) {
    if (!file || !file.size || file.size > MAX_WAV_BYTES)
      throw Error('Choose a WAV audio file up to 24 MiB.');
    o.check?.();
    const parsed = parseWavBytes(new Uint8Array(await file.arrayBuffer()));
    const startSec = Number.isFinite(o.start) ? o.start : 0;
    const endSec = Number.isFinite(o.end) && o.end > 0 ? o.end : parsed.duration;
    const fadeInMs = Number.isFinite(o.fadeIn) ? o.fadeIn : 0;
    const fadeOutMs = Number.isFinite(o.fadeOut) ? o.fadeOut : 0;
    if (startSec < 0 || endSec > parsed.duration + 0.001 || startSec >= endSec)
      throw Error('Trim range must satisfy 0 <= start < end <= ' + parsed.duration.toFixed(3) + ' s.');
    if (fadeInMs < 0 || fadeOutMs < 0 || fadeInMs > 30000 || fadeOutMs > 30000)
      throw Error('Fade durations must be between 0 and 30,000 ms.');

    const startFrame = Math.min(parsed.frames, Math.max(0, Math.round(startSec * parsed.sampleRate)));
    const endFrame = Math.min(parsed.frames, Math.max(startFrame + 1, Math.round(endSec * parsed.sampleRate)));
    const outFrames = endFrame - startFrame;
    const ch = parsed.channels;
    const out = new Float32Array(outFrames * ch);
    out.set(parsed.samples.subarray(startFrame * ch, endFrame * ch));

    const fadeInFrames = Math.min(outFrames, Math.round((fadeInMs / 1000) * parsed.sampleRate));
    const fadeOutFrames = Math.min(outFrames, Math.round((fadeOutMs / 1000) * parsed.sampleRate));
    for (let f = 0; f < fadeInFrames; f++) {
      const g = f / fadeInFrames;
      for (let c = 0; c < ch; c++) out[f * ch + c] *= g;
    }
    for (let f = 0; f < fadeOutFrames; f++) {
      const g = (fadeOutFrames - f - 1) / fadeOutFrames;
      const idx = (outFrames - fadeOutFrames + f) * ch;
      for (let c = 0; c < ch; c++) out[idx + c] *= g;
    }

    if (o.mode === 'Normalize to -1 dBFS') {
      let peak = 0;
      for (let i = 0; i < out.length; i++) {
        const a = Math.abs(out[i]);
        if (a > peak) peak = a;
      }
      if (peak > 1e-6) {
        const gain = Math.pow(10, -1 / 20) / peak;
        for (let i = 0; i < out.length; i++) out[i] *= gain;
      }
    }

    const blob = encodeWav16(out, ch, parsed.sampleRate);
    const outDur = outFrames / parsed.sampleRate;
    return {
      blob,
      audio: true,
      name: 'trimmed.wav',
      details: [
        'Original duration: ' + parsed.duration.toFixed(3) + ' s → Trimmed: ' + outDur.toFixed(3) + ' s',
        'Output format: 16-bit PCM WAV · ' + ch + ' ch · ' + parsed.sampleRate + ' Hz',
        'Fades: ' + fadeInMs + ' ms in, ' + fadeOutMs + ' ms out · Gain: ' + (o.mode || 'Keep gain')
      ],
      summary: outDur.toFixed(2) + ' s · 16-bit PCM WAV'
    };
  }

  return {
    handlers: {'audio.inspect': inspectWav, 'audio.trim': trimWav},
    parseWavBytes,
    encodeWav16
  };
})();
if (typeof module !== 'undefined') module.exports = audioTools;
