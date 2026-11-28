// Reading and writing mono WAV files, trimming silence, and measuring loudness per video frame.
import { readFileSync, writeFileSync } from 'node:fs';

export function readWav(path) {
  const b = readFileSync(path);
  let off = 12, fmt = null, data = null;
  while (off + 8 <= b.length) {
    const id = b.toString('ascii', off, off + 4), size = b.readUInt32LE(off + 4);
    if (id === 'fmt ') fmt = { code: b.readUInt16LE(off + 8), ch: b.readUInt16LE(off + 10), rate: b.readUInt32LE(off + 12), bits: b.readUInt16LE(off + 22) };
    if (id === 'data') { data = b.subarray(off + 8, off + 8 + Math.min(size, b.length - off - 8)); break; }
    off += 8 + size + (size % 2);
  }
  if (!fmt || !data) throw new Error(`${path} is not a readable WAV file`);
  const n = Math.floor(data.length / (fmt.bits / 8) / fmt.ch);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let c = 0; c < fmt.ch; c++) {
      const k = i * fmt.ch + c;
      sum += fmt.code === 3 ? data.readFloatLE(k * 4) : fmt.bits === 16 ? data.readInt16LE(k * 2) / 32768 : fmt.bits === 32 ? data.readInt32LE(k * 4) / 2147483648 : (data[k] - 128) / 128;
    }
    out[i] = sum / fmt.ch;
  }
  return { samples: out, rate: fmt.rate };
}

export function writeWav(path, samples, rate) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  writeFileSync(path, buf);
}

// cut silence off both ends, keeping a short natural margin
export function trim(samples, rate, { thresh = 0.012, margin = 0.06 } = {}) {
  let a = 0, z = samples.length - 1;
  while (a < z && Math.abs(samples[a]) < thresh) a++;
  while (z > a && Math.abs(samples[z]) < thresh) z--;
  const m = Math.round(margin * rate);
  return samples.slice(Math.max(0, a - m), Math.min(samples.length, z + m + 1));
}

// bring a clip to a steady loudness (measured only where someone is speaking), so a calm line is as clear as an excited one
export function level(samples, target = 0.125, { maxGain = 6 } = {}) {
  let sum = 0, n = 0, peak = 0;
  for (const v of samples) { const a = Math.abs(v); if (a > peak) peak = a; if (a > 0.02) { sum += v * v; n++; } }
  if (!n || !peak) return samples;
  const rms = Math.sqrt(sum / n);
  const gain = Math.min(target / rms, 0.92 / peak, maxGain);
  return samples.map(v => v * gain);
}

// how loud the voice is during each video frame, from 0 to 1 (smoothed), used to move Soomy's face
export function envelope(samples, rate, fps, frames) {
  const win = Math.round(rate / fps), out = new Array(frames).fill(0);
  for (let f = 0; f < frames; f++) {
    const a = f * win; if (a >= samples.length) break;
    let s = 0, n = 0;
    for (let i = a; i < Math.min(samples.length, a + win); i++) { s += samples[i] * samples[i]; n++; }
    out[f] = Math.sqrt(s / Math.max(1, n));
  }
  const peak = Math.max(0.05, ...out);
  const norm = out.map(v => Math.min(1, v / (peak * 0.8)));
  return norm.map((v, i) => +(0.55 * v + 0.25 * (norm[i - 1] ?? v) + 0.2 * (norm[i + 1] ?? v)).toFixed(3));
}
