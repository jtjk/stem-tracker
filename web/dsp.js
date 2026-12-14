// Hiljaisuuden rajaus ja voimakkuuden tasaus
const db = x => 10 * Math.log10(x + 1e-12);

function energy(L, R, hop) {
  const n = Math.ceil(L.length / hop), e = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const a = k * hop, b = Math.min(L.length, a + hop); let s = 0;
    for (let i = a; i < b; i++) s += R ? (L[i] * L[i] + R[i] * R[i]) / 2 : L[i] * L[i];
    e[k] = s / (b - a);
  }
  return e;
}
const pct = (a, p) => { const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };

// Palauttaa [alku, loppu] tai null, jos koko ääni on hiljaista. Kynnys mukautuu pohjakohinaan.
export function findSound(L, R, sr) {
  const hop = Math.max(1, Math.round(sr * 0.01)), e = energy(L, R, hop), top = db(pct(e, 0.98));
  if (top < -75) return null;
  const limit = Math.min(top - 30, Math.max(db(pct(e, 0.05)) + 10, top - 50)), need = Math.min(3, e.length);
  const loud = k => { for (let j = 0; j < need; j++) if (db(e[k + j]) < limit) return false; return true; }; // yksittäinen naksaus ei riitä
  let a = 0, b = e.length - need;
  while (a < b && !loud(a)) a++;
  while (b > a && !loud(b)) b--;
  return [Math.max(0, a * hop - Math.round(sr * 0.02)), Math.min(L.length, (b + need) * hop + Math.round(sr * 0.15))];
}

// Tasaa hitaan voimakkuuden vaihtelun (kamera kääntyy, soittaja liikkuu). Nuottien omat iskut ja hännät säilyvät,
// koska säätö seuraa noin sekunnin keskiarvoa. Taukojen aikana säätö liukuu naapurien välillä eikä nosta kohinaa.
export function level(L, R, sr) {
  const hop = Math.round(sr * 0.05), e = energy(L, R, hop), n = e.length, gate = db(pct(e, 0.95)) - 38;
  if (gate < -100) return { L, R };
  const on = Array.from(e, x => db(x) > gate), W = 24, w = Array.from({ length: 2 * W + 1 }, (_, i) => Math.exp(-(((i - W) / 9) ** 2) / 2));
  const loud = new Float64Array(n).fill(NaN);
  for (let k = 0; k < n; k++) if (on[k]) { let s = 0, t = 0; for (let j = Math.max(0, k - W); j <= Math.min(n - 1, k + W); j++) if (on[j]) { s += w[j - k + W] * e[j]; t += w[j - k + W]; } loud[k] = db(s / t); }
  const target = pct(loud.filter(x => !Number.isNaN(x)), 0.6), g = new Float64Array(n);
  let last = -1;
  for (let k = 0; k < n; k++) if (on[k]) {
    g[k] = Math.max(-12, Math.min(20, target - loud[k]));
    if (last < 0) g.fill(g[k], 0, k); else for (let j = last + 1; j < k; j++) g[j] = g[last] + (g[k] - g[last]) * (j - last) / (k - last);
    last = k;
  }
  if (last < 0) return { L, R };
  g.fill(g[last], last);
  const lin = g.map(x => 10 ** (x / 20)), run = A => { const o = new Float32Array(A.length); for (let i = 0; i < o.length; i++) { const p = Math.max(0, i / hop - 0.5), k = Math.min(n - 1, p | 0), k1 = Math.min(n - 1, k + 1); o[i] = A[i] * (lin[k] + (lin[k1] - lin[k]) * (p - k)); } return o; };
  const a = run(L), b = R && run(R); let m = 0;
  for (const A of [a, b]) if (A) for (const x of A) if (Math.abs(x) > m) m = Math.abs(x);
  if (m > 0.98) for (const A of [a, b]) if (A) for (let i = 0; i < A.length; i++) A[i] *= 0.98 / m;
  return { L: a, R: b };
}
