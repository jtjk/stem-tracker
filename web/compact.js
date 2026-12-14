// Tiivis remix-versio: tracker-kopion samanlaiset tahdit yhdistetään yhdeksi uudelleenkäytettäväksi pätkäksi
import { STRIDE, F, OFF } from './engine.js';
import { S, ctx, btn, dialog, toast, replaceSong, emit } from './core.js';
import { render } from './review.js';
import { sliceLen } from './chop.js';
import { fi } from './i18n.js';

const DS = 8, TAIL = 1600; // vertailu ensin harvennetulla äänellä; häntä ristihäivytystä varten
export const LEVELS = [[fi('Varovainen'), { wave: 0.06, spec: 0.985, tone: 0.985, lag: 130 }, fi('Vain lähes samat tahdit yhdistetään, eroa tuskin kuulee')], [fi('Reipas'), { wave: 0.2, spec: 0.96, tone: 0.96, lag: 260 }, fi('Sama komppi yhdistetään, vaikka lyönneissä olisi pieniä eroja')], [fi('Rohkea'), { wave: 0.45, spec: 0.92, tone: 0.92, lag: 500 }, fi('Myös samantapaiset tahdit yhdistetään, pienet täytteet voivat kadota')]];
const stem = n => n.replace(/ \d+$/, '');
// raitojen nimet voivat olla kummalla kielellä tahansa
const KIND = { drums: 'rummut', bass: 'basso', vocals: 'laulu', residual: 'jäännös', 'whole song': 'koko biisi' }, kind = n => KIND[n] || n;
export const isCopy = song => !!song?.insts.some(i => i?.keys === 'all');

function bandsOf(L, R, a, n) { // karkea spektrogrammi: 4 kaistaa × 32 ajanhetkeä
  const o = new Float32Array(128); let x1 = 0, x2 = 0, x3 = 0; for (let i = 0; i < n; i++) { const x = R ? (L[a + i] + R[a + i]) / 2 : L[a + i]; x1 += (x - x1) * 0.015; x2 += (x - x2) * 0.1; x3 += (x - x3) * 0.45; const t = (i * 32 / n | 0) * 4; o[t] += x1 * x1; o[t + 1] += (x2 - x1) ** 2; o[t + 2] += (x3 - x2) ** 2; o[t + 3] += (x - x3) ** 2; }
  for (let k = 0; k < 4; k++) { let m = 1e-9; for (let t = 0; t < 32; t++) m = Math.max(m, o[t * 4 + k]); } return o.map(v => Math.sqrt(v));
}
// Sävelet: 62 puolisävelaskelta × 8 kohtaa tahdissa. Ilman tätä kaksi eri melodiaa samalla soittimella näyttäisi samalta.
const NW = 2048, SEMI = 62, tab = []; for (let k = 0; k < SEMI; k++) { const f = 440 * 2 ** ((k + 28 - 69) / 12), c = new Float32Array(NW), d = new Float32Array(NW); for (let i = 0; i < NW; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / NW), a = 2 * Math.PI * f * i * DS / 44100; c[i] = w * Math.cos(a); d[i] = w * Math.sin(a); } tab.push([c, d]); }
function tones(lo) {
  const o = new Float32Array(8 * SEMI); for (let t = 0; t < 8; t++) { const at = Math.round(Math.max(0, lo.length - NW) * t / 7); for (let k = 0; k < SEMI; k++) { const [c, d] = tab[k]; let a = 0, b = 0; for (let i = 0; i < NW; i += 1) { const x = lo[at + i] || 0; a += x * c[i]; b += x * d[i]; } o[t * SEMI + k] = Math.hypot(a, b); } } return o;
}
export const sameNotes = (a, b) => { let n = 0, ok = 0; for (let t = 0; t < 8; t++) { const top = x => { let m = 0, q = 0; for (let k = 0; k < SEMI; k++) if (x[t * SEMI + k] > m) { m = x[t * SEMI + k]; q = k; } return [q, m]; }, [p, v] = top(a), [r, w] = top(b); if (v > 0.1 * Math.max(...a) && w > 0.1 * Math.max(...b)) { n++; if (p === r) ok++; } } return n ? ok / n : 1; };
const cosine = (a, b) => { let s = 0, p = 0, q = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; p += a[i] * a[i]; q += b[i] * b[i]; } return s / Math.sqrt(p * q + 1e-18); };

// Kerää biisissä oikeasti käytetyt tahdit ja vertaa niitä pareittain. Tulos kelpaa kaikille kolmelle voimakkuudelle.
export async function compare(song, say = () => {}, alive = () => true) {
  const stems = new Map(), used = new Map(); // avain: samplen numero ja nuotti
  for (const p of new Set(song.order)) { const d = song.patterns[p].data; for (let o = 0; o < d.length; o += F) { const n = d[o], i = d[o + 1], x = song.insts[i]; if (n && n !== OFF && x?.keys === 'all' && x.slices[n - 1]) used.set(i * 100 + n, (used.get(i * 100 + n) || 0) + song.order.filter(q => q === p).length); } }
  for (const [key, times] of [...used].sort((a, b) => a[0] - b[0])) {
    const i = song.insts[Math.floor(key / 100)], s = i.slices[key % 100 - 1], name = stem(i.name), n = sliceLen(i, s, song); if (!stems.has(name)) stems.set(name, []);
    const lo = new Float32Array(Math.floor(n / DS)); let e = 0; for (let k = 0; k < lo.length; k++) { let v = 0; for (let j = 0; j < DS; j++) { const q = s.ls + k * DS + j; v += i.L[q] + (i.R ? i.R[q] : i.L[q]); } lo[k] = v / DS / 2; } for (let k = s.ls; k < s.ls + n; k++) e += i.L[k] ** 2 + (i.R ? i.R[k] ** 2 : i.L[k] ** 2); let le = 0; for (const v of lo) le += v * v;
    stems.get(name).push({ key, inst: i, s, n, times, e: e / n / 2, lo, le, spec: bandsOf(i.L, i.R, s.ls, n), tone: kind(name) === 'rummut' ? null : tones(lo), near: [] });
  }
  for (const [name, B] of stems) {
    for (let a = 0; a < B.length; a++) {
      if (a % 6 === 0) { if (!alive()) return null; say(fi`Verrataan tahteja: ${name} ${a}/${B.length}`); await new Promise(r => setTimeout(r)); }
      const x = B[a]; if (x.e < 1e-8) continue;
      for (let b = 0; b < a; b++) {
        const y = B[b], r = x.e / (y.e + 1e-12); if (y.e < 1e-8 || r > 2 || r < 0.5 || Math.abs(x.n - y.n) > 64) continue; const sp = cosine(x.spec, y.spec); if (sp < 0.85) continue; const tn = x.tone ? cosine(x.tone, y.tone) : 1;
        const m = Math.min(x.lo.length, y.lo.length); let best = -1, lag = 0; for (let l = -44; l <= 44; l += 2) { let s = 0; for (let i = Math.max(0, -l), z = Math.min(m, m - l); i < z; i += 2) s += x.lo[i] * y.lo[i + l]; if (s > best) { best = s; lag = l; } }
        let w = 1; const q = 2 * best / Math.sqrt(x.le * y.le + 1e-18);
        if (q > 0.6) { // tarkka ero täydellä äänellä ja samassa kohdassa, jotta diskantti ja ajoitus ovat mukana
          const N = Math.min(x.n, y.n); let c = -1; for (let l = lag * DS - 16; l <= lag * DS + 16; l += 2) { let s = 0; for (let i = Math.max(0, -l), z = Math.min(N, N - l); i < z; i += 3) s += x.inst.L[x.s.ls + i] * y.inst.L[y.s.ls + i + l]; c = Math.max(c, s); }
          let ex = 0, ey = 0; for (let i = 0; i < N; i += 3) { ex += x.inst.L[x.s.ls + i] ** 2; ey += y.inst.L[y.s.ls + i] ** 2; } w = 1 - Math.min(1, Math.max(0, c / Math.sqrt(ex * ey + 1e-18))) ** 2;
        }
        x.near.push([b, w, sp, lag, tn]); y.near.push([a, w, sp, lag, tn]);
      }
    }
  }
  return stems;
}

export function buildCompact(song, stems, level, keepRest) {
  const out = { ...song, title: song.title.replace(/ (pakattu|tiivis)$/g, '').slice(0, 60) + fi(' tiivis'), patterns: song.patterns.map(p => ({ rows: p.rows, data: p.data.slice() })), insts: song.insts.map(i => i?.keys === 'all' ? null : i), order: song.order.slice() }, to = new Map(), info = [], groups = {}; let slot = 1, before = 0, after = 0;
  const free = () => { while (out.insts[slot]) slot++; return slot; };
  for (const [name, B] of stems) {
    before += B.reduce((s, b) => s + b.n, 0); if (kind(name) === 'jäännös' && !keepRest) { for (const b of B) to.set(b.key, [0, 0]); info.push(fi`${name}: jätetty pois`); continue; }
    const rep = Array(B.length).fill(-1), strict = kind(name) === 'laulu' || kind(name) === 'jäännös' || kind(name) === 'koko biisi', drum = kind(name) === 'rummut', // sanat ja miksaus yhdistetään vain, jos itse ääni on sama
      ok = B.map((b, i) => b.near.filter(([j, w, sp, lag, tn]) => Math.abs(lag) * DS < level.lag && (w < (strict ? Math.min(0.15, level.wave) : level.wave) || (!strict && sp > level.spec && (drum || (tn > level.tone && sameNotes(b.tone, B[j].tone) > 0.85)))))), live = B.map(b => b.e >= 1e-8);
    while (true) { // eniten samanlaisia keräävä tahti edustaa ryhmäänsä
      let top = -1, pick = -1; for (let i = 0; i < B.length; i++) if (live[i] && rep[i] < 0) { let n = 1; for (const [j] of ok[i]) if (live[j] && rep[j] < 0) n++; if (n > top) { top = n; pick = i; } } if (pick < 0) break; rep[pick] = pick; for (const [j] of ok[pick]) if (live[j] && rep[j] < 0) rep[j] = pick;
    }
    const keep = [...new Set(rep.filter(r => r >= 0))].sort((a, b) => a - b); for (let i = 0; i < B.length; i++) if (!live[i]) to.set(B[i].key, [OFF, 0]);
    const soft = kind(name) === 'rummut' ? 0.012 : 0.004, parts = Math.ceil(keep.length / 96);
    for (let part = 0; part < parts; part++) {
      const K = keep.slice(part * 96, part * 96 + 96), len = K.reduce((s, k) => s + B[k].n + TAIL, 0), st = K.some(k => B[k].inst.R), L = new Float32Array(len), R = st ? new Float32Array(len) : null, slices = [], id = free(); let at = 0;
      K.forEach((k, q) => {
        const b = B[k], n = b.n + TAIL, cut = A => { const o = A.subarray(b.s.ls, Math.min(A.length, b.s.ls + n)); return o; }, l = cut(b.inst.L), r = cut(b.inst.R || b.inst.L); L.set(l, at); R?.set(r, at);
        if (l.length < n) for (const [A, src] of [[L, b.inst.L], [R, b.inst.R || b.inst.L]]) if (A) { const e = src[b.s.ls + l.length - 1] || 0; for (let i = l.length; i < n; i++) A[at + i] = e * Math.exp(-(i - l.length) / 200); } // äänitteen loppu: ei jyrkkää katkosta
        const uses = rep.reduce((s, x, i) => s + (x === k ? B[i].times : 0), 0); slices.push({ s: at, ls: at, le: at + n, len: b.n, label: `${part * 96 + q + 1}${uses > 1 ? ` ×${uses}` : ''}` }); rep.forEach((x, i) => { if (x === k) to.set(B[i].key, [q + 1, id]); }); at += n;
      });
      const src = B[K[0]].inst; out.insts[id] = { ...src, name: parts > 1 ? `${name} ${part + 1}` : name, L, R, slices, ls: 0, le: len, soft, bars: { beats: src.bars?.beats || 4, first: 1, levels: '', alike: '' } }; after += len;
    }
    groups[name] = rep; info.push(fi`${name}: ${B.length} tahtia → ${keep.length} pätkää`);
  }
  for (const p of out.patterns) for (let o = 0; o < p.data.length; o += F) { const i = p.data[o + 1], t = to.get(i * 100 + p.data[o]); if (t) { p.data[o] = t[0]; p.data[o + 1] = t[1]; } else if (song.insts[i]?.keys === 'all') { p.data[o] = p.data[o + 1] = 0; } }
  const seen = new Map(), pats = []; out.order = out.order.map(q => { const k = out.patterns[q].rows + ':' + out.patterns[q].data.join(); if (!seen.has(k)) { seen.set(k, pats.length); pats.push(out.patterns[q]); } return seen.get(k); }); out.patterns = pats;
  return { song: out, info, before, after, groups };
}

export function openCompact() {
  let shut = false, node = null, stems = null, level = 1, rest = false, made = null; const song = S.song, hush = () => { if (node) { node.onended = null; node.stop(); node.b.textContent = node.b.dataset.t; node = null; } };
  const d = dialog(fi('<div>Tiivis remix-versio</div><div class="well aiLog"></div><div class="copyCtl"></div><div class="aiKeys"></div><div class="end"></div>')), q = s => d.querySelector(s), log = q('.aiLog'), end = q('.end'), keys = q('.aiKeys'), mb = n => (n * 4 / 1e6 * 0.34).toFixed(0); d.addEventListener('close', () => { shut = true; hush(); }, { once: true });
  const row = (t, ...x) => { const r = document.createElement('div'), s = document.createElement('span'); r.className = 'row'; s.textContent = t; s.className = 'grow'; r.append(s, ...x); return r; }, lv = LEVELS.map(([t, , tip], i) => btn(t, () => { level = i; show(); }, tip)), rb = btn(fi('Jäännös pois'), () => { rest = !rest; show(); }, fi('Jäännös on se, mikä raitojen erottelussa hukkui. Remixissä sitä harvoin tarvitaan.'));
  function show() {
    hush(); lv.forEach((b, i) => b.classList.toggle('on', i === level)); rb.classList.toggle('on', !rest); made = buildCompact(song, stems, LEVELS[level][1], rest);
    log.textContent = fi`${LEVELS[level][2]}.\n\n${made.info.join('\n')}\npatterneja: ${song.patterns.length} → ${made.song.patterns.length}\n\nKoko levyllä arviolta ${mb(made.before)} Mt → ${mb(made.after)} Mt`;
  }
  end.append(btn(fi('Peru'), () => d.close()));
  compare(song, t => { log.textContent = t; }, () => !shut).then(r => {
    if (!r || shut) return; stems = r; q('.copyCtl').append(row(fi('Yhdistäminen'), ...lv), row('', rb)); show(); let pos = 0;
    const listen = (t, f) => { const b = btn(t, async () => { const was = node?.b === b; hush(); if (was) return; ctx.resume(); b.textContent = fi('Lasketaan…'); await new Promise(z => setTimeout(z, 20)); node = ctx.createBufferSource(); node.b = b; node.buffer = render(f(), pos, 0, 30); node.connect(ctx.destination); node.onended = () => { node = null; b.textContent = t; }; node.start(); b.textContent = fi('■ Seis'); }); b.dataset.t = t; return b; };
    const pb = btn(fi('Kohta: alku'), () => { const n = song.order.length, st = [0, 0.25, 0.5, 0.75], k = (st.findIndex(x => Math.floor(x * n) === pos) + 1) % 4; pos = Math.floor(st[k] * n); hush(); pb.textContent = fi('Kohta: ') + [fi('alku'), '1/4', fi('puoliväli'), '3/4'][k]; }, fi('Vaihda kuunneltavaa kohtaa'));
    keys.append(pb, listen(fi('▶ Alkuperäinen'), () => song), listen(fi('▶ Tiivis'), () => made.song)); end.append(btn(fi('Avaa tiivis versio'), () => { hush(); const t = made; d.close(); replaceSong(t.song); emit('insts'); emit('goto', 'pattern'); toast(fi`Auki on nyt "${t.song.title}". Cmd+Z palauttaa täyden kopion.`); }, '', 'go'));
  }).catch(e => { log.textContent = e.message; });
}
