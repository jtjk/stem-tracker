// Ääniefektit sampleille. Kaikki arvot rajataan, joten mikään ketju ei voi räjäyttää ääntä.
import { Engine } from './engine.js';
import { newSong, newInst } from './formats.js';

const lim = (x, a, b, d) => { x = Number(x); return Number.isFinite(x) ? Math.max(a, Math.min(b, x)) : d; };
// Arvo voi liukua alusta loppuun: from -> to. Taajuudet ja nopeudet liukuvat suhteessa, muut suoraan.
const glide = (p, a, b, d, exp) => { const x = lim(p.from, a, b, d), y = lim(p.to, a, b, x); return exp ? t => x * (y / x) ** t : t => x + (y - x) * t; };
const read = (A, p) => { if (p < 0 || p >= A.length - 1) return 0; const i = p | 0; return A[i] + (A[i + 1] - A[i]) * (p - i); };
const each = (C, f) => C.map((A, c) => f(A, c));
const wet = (A, W, m) => A.map((x, i) => x * (1 - m) + W[i] * m);
const tail = (C, n) => each(C, A => { const o = new Float32Array(A.length + Math.round(n)); o.set(A); return o; });

function filter(C, sr, p) {
  const n = C[0].length, f = glide(p, 20, 18000, 1000, true), q = 1 / lim(p.q, 0.5, 12, 0.9), m = p.mode || 'lowpass', rate = lim(p.rate_hz, 0, 30, 0), dep = lim(p.depth, 0, 4, 0);
  return each(C, A => {
    const o = new Float32Array(n); let a = 0, b = 0, g = 0;
    for (let i = 0; i < n; i++) {
      if (i % 16 === 0) g = Math.tan(Math.PI * Math.min(0.45, f(i / n) * 2 ** (rate ? Math.sin(2 * Math.PI * rate * i / sr) * dep : 0) / sr));
      const h = (A[i] - (g + q) * a - b) / (1 + g * (g + q)), bp = g * h + a, lp = g * bp + b; a = g * h + bp; b = g * bp + lp;
      o[i] = m === 'highpass' ? h : m === 'bandpass' ? bp * q : m === 'notch' ? h + lp : lp;
    }
    return o;
  });
}
function reverb(C, sr, p) {
  const t = lim(p.time_s, 0.1, 8, 1.5), mix = lim(p.mix, 0, 1, 0.35), X = tail(C.length > 1 ? C : [C[0], C[0]], sr * Math.min(t, 5)), n = X[0].length, mono = X[0].map((x, i) => (x + X[1][i]) / 2);
  return X.map((A, c) => {
    const w = new Float32Array(n);
    for (const d of [0.0297, 0.0371, 0.0411, 0.0437, 0.0313, 0.0389]) { const N = Math.round((d + c * 0.0007) * sr), g = 10 ** (-3 * d / t), buf = new Float32Array(N); let k = 0, lp = 0; for (let i = 0; i < n; i++) { const y = buf[k]; lp = y * 0.72 + lp * 0.28; buf[k] = mono[i] + lp * g; w[i] += y / 3; k = (k + 1) % N; } }
    for (const d of [0.005, 0.0017, 0.0089]) { const N = Math.round((d + c * 0.0003) * sr) || 1, buf = new Float32Array(N); let k = 0; for (let i = 0; i < n; i++) { const y = buf[k], x = w[i]; buf[k] = x + y * 0.6; w[i] = y - 0.6 * buf[k]; k = (k + 1) % N; } }
    return A.map((x, i) => x * (1 - mix * 0.5) + w[i] * mix);
  });
}
function delay(C, sr, p) {
  const t = lim(p.time_s, 0.01, 2, 0.25), fb = lim(p.feedback, 0, 0.9, 0.45), mix = lim(p.mix, 0, 1, 0.4), pp = p.mode === 'pingpong', X = tail(pp && C.length < 2 ? [C[0], C[0]] : C, sr * Math.min(6, t * Math.max(1, Math.log(0.01) / Math.log(Math.max(fb, 0.02))))), n = X[0].length, N = Math.round(t * sr), B = X.map(() => new Float32Array(n)), O = X.map(() => new Float32Array(n)), lp = [0, 0];
  for (let i = 0; i < n; i++) for (let c = 0; c < X.length; c++) {
    const src = pp ? 1 - c : c, y = i >= N ? B[src][i - N] : 0; lp[c] += (y - lp[c]) * 0.7;
    B[c][i] = (pp ? (c === 0 ? (X[0][i] + X[1][i]) / 2 : 0) : X[c][i]) + lp[c] * fb; O[c][i] = X[c][i] + (i >= N ? B[c][i - N] : 0) * mix;
  }
  return O;
}
function pitch(C, sr, p) { // sävelkorkeus muuttuu, kesto ei
  const s = glide(p, -36, 36, 0), n = C[0].length, N = Math.round(sr * 0.06), mix = lim(p.mix, 0, 1, 1);
  return each(C, A => { const o = new Float32Array(n); let ph = 0; for (let i = 0; i < n; i++) { ph = ((ph + (1 - 2 ** (s(i / n) / 12)) / N) % 1 + 1) % 1; let y = 0; for (const h of [0, 0.5]) { const q = (ph + h) % 1; y += read(A, i - q * N) * Math.sin(Math.PI * q) ** 2; } o[i] = y; } return wet(A, o, mix); });
}
function speed(C, sr, p) { // nauhan nopeus: sävelkorkeus ja kesto muuttuvat yhdessä
  const n = C[0].length, r = glide(p, 0.04, 4, 1, true), at = []; let x = 0; const most = n * (lim(p.to, 0.04, 4, 1) < lim(p.from, 0.04, 4, 1) ? 2.5 : 8); while (x < n - 1 && at.length < most) { at.push(x); x += r(x / n); }
  const f = Math.min(at.length >> 3, sr * 0.15); return each(C, A => Float32Array.from(at, (q, i) => read(A, q) * Math.min(1, (at.length - 1 - i) / f)));
}
function mod(C, sr, p) { // chorus, flanger, vibrato
  const r = lim(p.rate_hz, 0.05, 15, 0.8), d = lim(p.depth, 0.1, 12, 3) / 1000 * sr, mix = lim(p.mix, 0, 1, 0.5), fb = lim(p.feedback, 0, 0.85, 0);
  return (C.length > 1 ? C : [C[0], C[0]]).map((A, c) => { const n = A.length, B = new Float32Array(n), w = new Float32Array(n); for (let i = 0; i < n; i++) { const y = read(B, Math.min(i - 2, i - 2 - d * (1 + Math.sin(2 * Math.PI * r * i / sr + c * 1.6)))); B[i] = A[i] + y * fb; w[i] = y; } return wet(A, w, mix); });
}
const OPS = {
  filter, reverb, delay, pitch, speed, modulate: mod,
  drive: (C, sr, p) => { const g = glide(p, 1, 60, 6), mix = lim(p.mix, 0, 1, 1), n = C[0].length; return each(C, A => wet(A, A.map((x, i) => { const k = g(i / n); return Math.tanh(x * k) / Math.tanh(Math.max(1, k * 0.6)) * 0.8; }), mix)); },
  crush: (C, sr, p) => { const bits = glide(p, 1, 16, 6), hold = Math.max(1, sr / lim(p.rate_hz, 200, 48000, 11025)), mix = lim(p.mix, 0, 1, 1), n = C[0].length; return each(C, A => wet(A, A.map((_, i) => { const q = 2 ** (bits(i / n) - 1); return Math.round(A[Math.floor(Math.floor(i / hold) * hold)] * q) / q; }), mix)); },
  reverse: C => each(C, A => A.slice().reverse()),
  volume: (C, sr, p) => { const g = glide(p, 0, 4, 1), n = C[0].length; return each(C, A => A.map((x, i) => x * g(i / n))); },
  tremolo: (C, sr, p) => { const r = glide(p, 0.1, 60, 6, true), d = lim(p.depth, 0, 1, 0.8), sq = p.mode === 'square', n = C[0].length; let ph = 0, s = 1; const g = new Float32Array(n); for (let i = 0; i < n; i++) { ph += r(i / n) / sr; const w = sq ? (ph % 1 < 0.5 ? 1 : 0) : 0.5 + 0.5 * Math.cos(2 * Math.PI * ph); s += (w - s) * Math.min(1, 400 / sr); g[i] = 1 - d + d * s; } return each(C, A => A.map((x, i) => x * g[i])); },
  ring: (C, sr, p) => { const f = glide(p, 1, 8000, 220, true), mix = lim(p.mix, 0, 1, 0.7), n = C[0].length, w = new Float32Array(n); let ph = 0; for (let i = 0; i < n; i++) { ph += f(i / n) / sr; w[i] = Math.sin(2 * Math.PI * ph); } return each(C, A => wet(A, A.map((x, i) => x * w[i]), mix)); },
  stutter: (C, sr, p) => { const n = C[0].length, a = lim(p.from, 0.01, 1, 0.1), b = lim(p.to, 0.01, 1, a), off = Math.round(lim(p.time_s, 0, 60, 0) * sr), map = new Int32Array(n), g = new Float32Array(n).fill(1); let i = 0; while (i < n) { if (i < off) { map[i] = i; i++; continue; } const L = Math.max(64, Math.round(a * (b / a) ** (i / n) * sr)); for (let k = 0; k < L && i < n; k++, i++) { map[i] = Math.min(n - 1, off + k); g[i] = Math.min(1, k / 60, (L - k) / 60); } } return each(C, A => g.map((x, j) => A[map[j]] * x)); },
  compress: (C, sr, p) => { const th = 10 ** (lim(p.from, -50, 0, -22) / 20), r = 1 - 1 / lim(p.depth, 1, 20, 4), n = C[0].length, g = new Float32Array(n); let e = 0; for (let i = 0; i < n; i++) { const x = Math.max(...C.map(A => Math.abs(A[i]))); e += (x - e) * (x > e ? 0.01 : 0.0004); g[i] = e > th ? (th / e) ** r : 1; } const up = th ** -r * 0.8 + 0.2; return each(C, A => A.map((x, i) => x * g[i] * Math.min(up, 6))); },
  width: (C, sr, p) => { const [L, R] = C.length > 1 ? C : [C[0], C[0].map((x, i, A) => A[Math.max(0, i - Math.round(sr * 0.011))])], w = lim(p.from, 0, 3, 1.6); return [L.map((x, i) => (x + R[i]) / 2 + (x - R[i]) / 2 * w), R.map((x, i) => (x + L[i]) / 2 + (x - L[i]) / 2 * w)]; },
  noise: (C, sr, p) => { const g = glide(p, 0, 1, 0.1), n = C[0].length; let s = 22222, e = 0; const follow = p.mode === 'follow'; return each(C, A => { e = 0; return A.map((x, i) => { s = (s * 16807) % 2147483647; e += (Math.abs(x) - e) * 0.002; return x + (s / 1073741823.5 - 1) * g(i / n) * (follow ? e * 3 : 0.5); }); }); },
};

// Ajaa ketjun pätkälle. Palauttaa kanavat, jotka voivat olla pidempiä kuin alkuperäinen (kaiun häntä).
export function chain(C, sr, ops) {
  const peak = X => { let m = 0; for (const A of X) for (const x of A) if (Math.abs(x) > m) m = Math.abs(x); return m; }, p0 = peak(C) || 0.5;
  let X = C.map(A => A.slice());
  for (const p of (ops || []).slice(0, 8)) if (OPS[p.op]) { X = OPS[p.op](X, sr, p); for (const A of X) for (let i = 0; i < A.length; i++) if (!Number.isFinite(A[i])) A[i] = 0; if (X[0].length > sr * 60) X = X.map(A => A.slice(0, sr * 60)); }
  const m = peak(X), cap = Math.max(p0, 0.6); if (m > cap) X = X.map(A => A.map(x => x * cap / m));
  return X;
}

// Lyhyt looppi ei kestä aikaan perustuvia efektejä: soitetaan nuotti auki tavalliseksi pätkäksi
export function bake(inst, seconds, bpm = 125) {
  const s = newSong(), e = new Engine(inst.rate), n = Math.round(lim(seconds, 0.1, 12, 2) * inst.rate); s.bpm = bpm; s.insts[1] = { ...inst, vol: 64, pan: 128 }; e.amp = Math.SQRT2; e.setSong(s); e.noteOn('b', 49, 1);
  const L = new Float32Array(n), R = new Float32Array(n); for (let i = 0; i < n; i += 512) { const a = new Float32Array(Math.min(512, n - i)), b = a.slice(); e.process(a, b); L.set(a, i); R.set(b, i); }
  const f = Math.min(n >> 2, inst.rate * 0.03 | 0); for (let i = 0; i < f; i++) { L[n - 1 - i] *= i / f; R[n - 1 - i] *= i / f; }
  return { ...newInst(inst.name, L, inst.R ? R : null, inst.rate), vol: inst.vol, pan: inst.pan };
}

// Efektit samplen alueelle [a, b). Häntä soi jäljelle jäävän äänen päälle, loopissa se kiertää loopin alkuun.
export function applyTo(inst, a, b, ops, bpm) {
  const bk = ops.find(p => p.op === 'bake'); ops = ops.filter(p => p.op !== 'bake');
  if (bk && !inst.slices) { inst = bake(inst, bk.time_s, bpm); a = 0; b = inst.L.length; }
  const ch = inst.R ? [inst.L, inst.R] : [inst.L], whole = a <= 0 && b >= inst.L.length;
  const wrap = (X, n) => { const o = X.map(A => A.slice(0, n)); X.forEach((A, c) => { for (let i = n; i < A.length; i++) o[c][(i - n) % n] += A[i]; }); return o; };
  if (inst.slices && whole) { // jokainen kuvio omana looppinaan, pituudet säilyvät
    const parts = inst.slices.map(s => { const n = s.le - s.ls, X = chain(ch.map(A => A.slice(s.ls, s.le)), inst.rate, ops); return [s, X[0].length < n ? X.map(A => { const o = new Float32Array(n); o.set(A); return o; }) : inst.loop ? wrap(X, n) : X.map(A => A.slice(0, n))]; });
    const st = inst.R || parts.some(([, X]) => X.length > 1), L = inst.L.slice(), R = st ? (inst.R || inst.L).slice() : null;
    for (const [s, X] of parts) { L.set(X[0], s.ls); R?.set(X[1] || X[0], s.ls); }
    return { ...inst, L, R };
  }
  let X = chain(ch.map(A => A.slice(a, b)), inst.rate, ops); const n = b - a, src = [inst.L, inst.R || inst.L], timed = ops.some(p => p.op === 'speed');
  if (whole && inst.loop && !timed) { X = wrap(X, n); return { ...inst, L: X[0], R: X[1] || null }; }
  const mid = timed || whole ? X[0].length : n, len = Math.max(a + mid + (inst.L.length - b), whole ? 0 : inst.loop || inst.slices ? 0 : a + X[0].length);
  const out = (X.length > 1 || inst.R ? [0, 1] : [0]).map(c => { const o = new Float32Array(len), Y = X[c] || X[0]; o.set(src[c].subarray(0, a)); o.set(src[c].subarray(b), a + mid); for (let i = 0; i < Y.length && a + i < len; i++) o[a + i] = (i < mid ? 0 : o[a + i]) + Y[i]; return o; });
  if (!whole) for (const o of out) for (const e of [a, a + mid]) if (e > 40 && e < len - 40) { const d = (o[e] - o[e - 1]) / 2; for (let i = 0; i < 40; i++) { o[e - 1 - i] += d * (1 - i / 40); o[e + i] -= d * (1 - i / 40); } }
  const same = len === inst.L.length, r = { ...inst, L: out[0], R: out[1] || null, slices: same ? inst.slices : null };
  if (!same) { r.le = inst.loop && inst.ls < len - 2 ? Math.min(len, inst.le + len - inst.L.length) : len; if (!inst.loop) r.ls = 0; if (r.le - r.ls < 2) { r.loop = 0; r.ls = 0; r.le = len; } }
  return r;
}
