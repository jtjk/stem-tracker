// Biisin mittaus: soitetaan jokainen raita erikseen taustalla ja lasketaan tasot, taajuudet ja päällekkäisyydet
import { Engine, STRIDE, F } from './engine.js';
import { fi } from './i18n.js';

const SR = 44100, N = 2048, HOP = 4096;
export const BANDS = [['alabasso', 20, 60], ['basso', 60, 150], ['alakeski', 150, 500], ['keski', 500, 2000], ['ylakeski', 2000, 6000], ['diskantti', 6000, 18000]];
const db = x => Math.round(10 * Math.log10(x + 1e-12) * 10) / 10;

const rev = new Uint16Array(N), win = new Float32Array(N), cos = new Float32Array(N / 2), sin = new Float32Array(N / 2);
for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < 11; b++) r |= (i >> b & 1) << (10 - b); rev[i] = r; win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N); }
for (let i = 0; i < N / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / N); sin[i] = -Math.sin(2 * Math.PI * i / N); }
function bands(x, at) {
  const re = new Float32Array(N), im = new Float32Array(N); for (let i = 0; i < N; i++) re[rev[i]] = (x[at + i] || 0) * win[i];
  for (let s = 2; s <= N; s *= 2) for (let k = 0, h = s / 2, st = N / s; k < N; k += s) for (let j = 0; j < h; j++) { const a = k + j, b = a + h, c = cos[j * st], d = sin[j * st], tr = re[b] * c - im[b] * d, ti = re[b] * d + im[b] * c; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; }
  return BANDS.map(([, lo, hi]) => { let e = 0; for (let i = Math.max(1, Math.round(lo * N / SR)); i < Math.min(N / 2, Math.round(hi * N / SR)); i++) e += re[i] * re[i] + im[i] * im[i]; return e / N / N * 5.3; });
}

// Soittaa biisin alusta loppuun. Palauttaa monoäänen, leveyden ja soittolistan rivien alkuajat.
function render(song, only) {
  const e = new Engine(SR), parts = [], marks = []; e.setSong({ ...song, insts: song.insts.slice(), patterns: song.patterns.slice() }); e.amp = 0.02; // hiljaa, jotta pehmeä katto ei vääristä mittausta
  e.v.forEach((v, c) => { v.mute = c < STRIDE && only != null && c !== only; }); e.play('song', 0, 0); let mid = 0, side = 0, n = 0, peak = 0;
  while (!e.ended && n < SR * 360) {
    const l = new Float32Array(2205), r = new Float32Array(2205), m = new Float32Array(2205); e.process(l, r);
    for (let i = 0; i < 2205; i++) { const a = l[i] * 50, b = r[i] * 50; peak = Math.max(peak, Math.abs(a), Math.abs(b)); m[i] = (a + b) / 2; mid += m[i] * m[i]; side += (a - b) ** 2 / 4; }
    for (const x of e.events) if (x.row === 0 || !marks.length) if (marks.at(-1)?.ord !== x.ord || x.row === 0) marks.push({ ord: x.ord, pat: x.pat, t: x.t }); e.events = [];
    parts.push(m); n += 2205;
  }
  const x = new Float32Array(n); parts.forEach((p, i) => x.set(p, i * 2205)); return { x, marks, peak, width: side / (mid + side + 1e-12), n };
}

export async function measureSong(song, amp, say, alive) {
  const used = []; for (let c = 0; c < song.channels; c++) if (song.order.some(p => { const q = song.patterns[p]; for (let r = 0; r < q.rows; r++) if (q.data[(r * STRIDE + c) * F]) return true; return false; })) used.push(c);
  if (!used.length) throw Error(fi('Biisissä ei ole vielä nuotteja arvioitavaksi.'));
  const wait = () => new Promise(r => setTimeout(r)); say(fi('Soitetaan biisi läpi…')); await wait();
  const mix = render(song, null), frames = Math.floor((mix.n - N) / HOP), B = {}, secs = mix.marks.map((m, i) => [m.t, mix.marks[i + 1]?.t ?? mix.n]);
  const rms = (x, a, b) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return s / Math.max(1, b - a); };
  const M = Array.from({ length: frames }, (_, k) => bands(mix.x, k * HOP)), chans = [];
  for (const [k, c] of used.entries()) {
    if (!alive()) return null; say(fi`Mitataan raitaa ${c + 1} (${k + 1}/${used.length})…`); await wait();
    const r = render(song, c), fr = Array.from({ length: frames }, (_, q) => bands(r.x, q * HOP)), tot = BANDS.map((_, b) => fr.reduce((s, f) => s + f[b], 0)), sum = tot.reduce((a, b) => a + b, 0) + 1e-15, on = fr.filter(f => f.reduce((a, b) => a + b) > 1e-7);
    B[c] = fr; chans.push({ ch: c, active_share: +(on.length / frames).toFixed(2), level_db_when_active: db(on.reduce((s, f) => s + f.reduce((a, b) => a + b), 0) / Math.max(1, on.length) * 2), band_share_pct: tot.map(t => Math.round(100 * t / sum)), level_db_by_order_position: secs.map(([a, b]) => db(rms(r.x, a, b))) });
  }
  const mask = []; // sama taajuusalue, yhtä kova ja yhtä aikaa
  for (let i = 0; i < used.length; i++) for (let j = i + 1; j < used.length; j++) BANDS.forEach(([name], b) => {
    let both = 0, any = 0; for (let k = 0; k < frames; k++) { const x = B[used[i]][k][b], y = B[used[j]][k][b], m = M[k][b] + 1e-12; if (Math.max(x, y) < 1e-7) continue; any++; if (x > 0.25 * m && y > 0.25 * m && x < 4 * y && y < 4 * x) both++; }
    if (both > frames * 0.04) mask.push({ channels: [used[i], used[j]], band: name, share_of_time: +(both / frames).toFixed(2) });
  });
  const bt = BANDS.map((_, b) => M.reduce((s, f) => s + f[b], 0)), bs = bt.reduce((a, b) => a + b, 0) + 1e-15, pk = mix.peak * amp;
  return { seconds: +(mix.n / SR).toFixed(1), mix: { peak_before_limiter: +pk.toFixed(2), limiter_note: 'above 0.75 the soft limiter starts to colour the sound, above 1.2 it distorts audibly', rms_db: db(rms(mix.x, 0, mix.n) * amp * amp), stereo_width: +mix.width.toFixed(3), band_share_pct: bt.map(t => Math.round(100 * t / bs)), level_db_by_order_position: secs.map(([a, b]) => db(rms(mix.x, a, b))) },
    bands: BANDS.map(([n, a, b]) => `${n} ${a}-${b} Hz`), played_positions: mix.marks.map(m => m.ord), channels: chans, masking: mask.sort((a, b) => b.share_of_time - a.share_of_time).slice(0, 12) };
}
