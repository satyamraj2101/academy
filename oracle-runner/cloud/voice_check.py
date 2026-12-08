"""Measures how steady a set of spoken lines is, so a change to the voice can be judged by numbers and not only by ear.

    modal run cloud/studio_tts.py --input items.json --outdir lines/        # speak the lines (items.json as in studio_tts.py; put the "soomy" reference in "refs")
    python cloud/voice_check.py lines/ items.json                           # spread of the speaking pace, the pitch and the brightness, and the longest pause
    python cloud/voice_check.py lines/ items.json all                       # the same, line by line

Needs numpy only. Reads the float or 16-bit WAV files the voice step writes. The spread is the coefficient of variation (standard deviation as a share of
the mean): the smaller, the more alike the lines sound. Pitch is a median per line from a simple autocorrelation; "energy above 4 kHz" depends on how many
s and sh sounds the words have, so it is only a rough guide and is not used to decide anything.
Results on 28 lines of a real lesson (2026-12-08): old voice pitch spread 11.3% (98 to 155 Hz), new voice 7.6% (106 to 146 Hz); longest pause inside a line 0.32 s -> 0.24 s;
hardest stretch of a line 0.78x -> 0.88x.
"""
import wave, json, sys, glob, os, numpy as np
d = sys.argv[1]; items = {i['id']: i for i in json.load(open(sys.argv[2]))['items']}
def load(p):
    b = open(p, 'rb').read(); off = 12; fmt = None
    while off + 8 <= len(b):
        cid = b[off:off + 4]; size = int.from_bytes(b[off + 4:off + 8], 'little')
        if cid == b'fmt ': fmt = (int.from_bytes(b[off + 8:off + 10], 'little'), int.from_bytes(b[off + 10:off + 12], 'little'), int.from_bytes(b[off + 12:off + 16], 'little'), int.from_bytes(b[off + 22:off + 24], 'little'))
        if cid == b'data':
            raw = b[off + 8:off + 8 + size]; code, ch, sr, bits = fmt
            x = np.frombuffer(raw, dtype=np.float32 if code == 3 else np.int16).astype(np.float32)
            if code != 3: x /= 32768
            return (x.reshape(-1, ch).mean(1) if ch > 1 else x), sr
        off += 8 + size + (size % 2)
    raise ValueError(p)
def f0(seg, sr):
    seg = seg - seg.mean()
    if np.sqrt(np.mean(seg ** 2)) < 0.01: return None
    ac = np.correlate(seg, seg, 'full')[len(seg) - 1:]; lo, hi = int(sr / 320), int(sr / 70)
    k = lo + int(np.argmax(ac[lo:hi])); return sr / k if ac[k] > 0.35 * ac[0] else None
rows = []
for p in sorted(glob.glob(d + '/*.wav')):
    id_ = os.path.basename(p)[:-4]
    if id_ not in items: continue
    x, sr = load(p); n = len(items[id_]['text'])
    hop = int(sr * 0.02); db = 20 * np.log10(np.array([np.sqrt(np.mean(x[i:i + hop] ** 2) + 1e-12) for i in range(0, len(x) - hop, hop)]) + 1e-9)
    act = db > db.max() - 32
    idx = np.nonzero(act)[0]
    if len(idx) < 5: continue
    a, b = idx[0], idx[-1]; core = act[a:b + 1]
    runs, cur = [], 0
    for v in core:
        if not v: cur += 1
        else:
            if cur: runs.append(cur * 0.02)
            cur = 0
    pause_total = sum(r for r in runs if r >= 0.14); longest = max(runs) if runs else 0
    speaking = core.sum() * 0.02
    seg = x[int(a * hop):int((b + 1) * hop)]
    pitches = [q for q in (f0(seg[i:i + int(sr * 0.04)], sr) for i in range(0, len(seg) - int(sr * 0.04), int(sr * 0.02))) if q]
    spec = np.abs(np.fft.rfft(seg * np.hanning(len(seg)))) ** 2; fr = np.fft.rfftfreq(len(seg), 1 / sr)
    rows.append(dict(id=id_, n=n, dur=(b - a + 1) * 0.02, speaking=speaking, art=n / speaking, cps=n / ((b - a + 1) * 0.02), pause=pause_total, longest=longest,
                     f0=float(np.median(pitches)) if pitches else 0, hf=float(spec[fr > 4000].sum() / (spec.sum() + 1e-9))))
rows = [r for r in rows if r['n'] >= 25]
def cv(k): v = np.array([r[k] for r in rows if r[k]]); return v.std() / v.mean()
def rng(k): v = np.array([r[k] for r in rows if r[k]]); return v.min(), np.median(v), v.max()
print(len(rows), 'lines (25+ characters)')
for k, name in [('art', 'chars/s while speaking'), ('cps', 'chars/s with pauses'), ('f0', 'pitch Hz (median per line)'), ('hf', 'energy above 4 kHz')]:
    lo, md, hi = rng(k); print('%-28s min %7.3f  median %7.3f  max %7.3f   spread(CV) %4.1f%%' % (name, lo, md, hi, 100 * cv(k)))
print('pauses inside lines: longest %.2f s, lines with a pause over 0.4 s: %d, over 0.25 s: %d' % (max(r['longest'] for r in rows), sum(r['longest'] > 0.4 for r in rows), sum(r['longest'] > 0.25 for r in rows)))
if len(sys.argv) > 3:
    for r in rows: print('%-12s n=%3d art=%5.1f cps=%5.1f longest=%.2f f0=%5.0f hf=%.3f' % (r['id'], r['n'], r['art'], r['cps'], r['longest'], r['f0'], r['hf']))
