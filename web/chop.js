// Pilko: tracker-kopion tahdit jaetaan ruudukkoon, jossa joka merkintä soittaa oman kohtansa tahdista (Zxx = kohta xx/256)
import { STRIDE, F, OFF } from './engine.js';
import { S, ctx, btn, dialog, toast, replaceSong, emit } from './core.js';
import { render } from './review.js';
import { fi } from './i18n.js';

const TAIL = 1600, Z = 35;
const stem = n => n.replace(/ \d+$/, '');
// raitojen nimet voivat olla kummalla kielellä tahansa
const KIND = { drums: 'rummut', bass: 'basso', vocals: 'laulu', residual: 'jäännös', 'whole song': 'koko biisi' }, kind = n => KIND[n] || n;
// Pätkän todellinen pituus ilman saumahäntiä. Häntiä voi olla useita, jos versio on tiivistetty monta kertaa, joten verrataan tempoon.
export function sliceLen(i, s, song) {
  if (s.len) return s.len; const n = s.le - s.s; if (!i.soft) return n;
  const want = (i.bars?.beats || 4) * 60 / song.bpm * i.rate; let best = n - TAIL; for (let k = 0; k < 8; k++) if (Math.abs(n - k * TAIL - want) < Math.abs(best - want)) best = n - k * TAIL; return Math.abs(best - want) < 0.02 * want ? best : n - TAIL;
}

// Pätkän sointi: neljä kaistaa, kahdeksan hetkeä
function shape(i, a, n) { const o = new Float32Array(32), L = i.L, R = i.R || L; let p = 0, q = 0, r = 0; for (let k = 0; k < n; k++) { const x = ((L[a + k] || 0) + (R[a + k] || 0)) / 2; p += (x - p) * 0.015; q += (x - q) * 0.1; r += (x - r) * 0.45; const t = (k * 8 / n | 0) * 4; o[t] += p * p; o[t + 1] += (q - p) ** 2; o[t + 2] += (r - q) ** 2; o[t + 3] += (x - r) ** 2; } return o.map(Math.sqrt); }
const cosine = (a, b) => { let s = 0, p = 0, q = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; p += a[i] * a[i]; q += b[i] * b[i]; } return s / Math.sqrt(p * q + 1e-18); };

// opt: { step: riviä merkintää kohti, stems: Set raidoista, merge: yhdistä samat iskut }
export function buildChop(song, opt) {
  const out = { ...song, title: song.title.replace(/ pilkottu$/, '') + fi(' pilkottu'), patterns: song.patterns.map(p => ({ rows: p.rows, data: p.data.slice() })), order: song.order.slice(), insts: song.insts.map(i => {
    if (i?.keys !== 'all') return i; // joka pätkän perään jää hieman jatkoa, jotta saumat voi häivyttää
    return { ...i, soft: i.soft || 0.012, slices: i.slices.map(s => { const len = sliceLen(i, s, song); return { ...s, len, le: Math.max(s.le, Math.min(i.L.length, s.s + len + TAIL)) }; }) };
  }) }, pieces = new Map(), info = {}; let marks = 0;
  const at = (i, n, pos, rows, per) => { const s = out.insts[i].slices[n - 1]; return [s.s + Math.round(pos / 256 * s.len), Math.round(rows / per * s.len)]; };
  out.patterns.forEach((p, pi) => { const uses = song.order.filter(q => q === pi).length; if (!uses) return; for (let c = 0; c < song.channels; c++) for (let r = 0; r < p.rows; r++) {
    const o = (r * STRIDE + c) * F, d = p.data, i = d[o + 1], n = d[o], x = out.insts[i]; if (!n || n === OFF || x?.keys !== 'all' || !x.slices[n - 1] || !opt.stems.has(stem(x.name))) continue;
    const per = (x.bars?.beats || 4) * 4, from = d[o + 3] === Z ? d[o + 4] : 0; if ((d[o + 3] || d[o + 4]) && d[o + 3] !== Z) continue; // muilla efekteillä muokattuun merkintään ei kosketa
    const left = Math.ceil((256 - from) / 256 * per - 1e-6); let last = r, quiet = false;
    for (let k = 0; k < left; k += opt.step) {
      const rr = r + k; if (rr >= p.rows) break; const q = (rr * STRIDE + c) * F; if (k && d[q]) break; if (k) { let stop = false; for (let z = last + 1; z < rr; z++) if (d[(z * STRIDE + c) * F]) stop = true; if (stop) break; }
      last = rr; if (k && (d[q + 3] || d[q + 4])) continue; const pos = Math.round(from + k * 256 / per), [a, len] = at(i, n, pos, opt.step, per); let e = 0; const L = x.L, R = x.R || L; for (let z = a; z < a + len && z < L.length; z += 2) e += L[z] ** 2 + R[z] ** 2;
      if (e / len < 2e-8) { if (!quiet) { d[q] = OFF; d[q + 1] = 0; d[q + 3] = d[q + 4] = 0; } else if (!k) d[q] = d[q + 1] = 0; quiet = true; continue; } quiet = false;
      d[q] = n; d[q + 1] = i; d[q + 3] = pos ? Z : 0; d[q + 4] = pos; marks += uses; const key = i * 1e6 + n * 1000 + pos; if (!pieces.has(key)) pieces.set(key, { i, n, pos, a, len, e: e / len, name: stem(x.name), cells: [], uses: 0 }); const w = pieces.get(key); w.cells.push([pi, q]); w.uses += uses;
    }
  } });
  for (const name of new Set([...pieces.values()].map(p => p.name))) {
    const P = [...pieces.values()].filter(p => p.name === name), drum = kind(name) === 'rummut', can = opt.merge && (drum || kind(name) === 'basso'); let kept = P.length;
    if (can) { // sama isku saa aina saman merkinnän
      for (const p of P) { p.sh = shape(out.insts[p.i], p.a, p.len); p.rep = null; } P.sort((a, b) => b.uses - a.uses || b.e - a.e); const reps = [];
      for (const p of P) {
        const X = out.insts[p.i].L; let hit = null, top = drum ? 0.2 : 0.1;
        for (const q of reps) {
          const g = p.e / q.e; if (g > 1.8 || g < 0.55) continue; const c = cosine(p.sh, q.sh); if (c < 0.93) continue; const Y = out.insts[q.i].L; let best = -1, ex = 1e-12, ey = 1e-12; for (let z = 0; z < p.len; z += 3) { ex += X[p.a + z] ** 2; ey += Y[q.a + z] ** 2; }
          for (let l = -96; l <= 96; l += 4) { let s = 0; for (let z = Math.max(0, -l); z < p.len - Math.max(0, l); z += 6) s += X[p.a + z] * Y[q.a + z + l]; best = Math.max(best, 2 * s / Math.sqrt(ex * ey)); }
          const w = 1 - Math.min(1, Math.max(0, best)) ** 2; if (w < top) { top = w; hit = q; } else if (!hit && drum && c > 0.985 && best > 0.6) hit = q;
        }
        if (hit) p.rep = hit; else reps.push(p);
      }
      for (const p of P) if (p.rep) for (const [pi, q] of p.cells) { const d = out.patterns[pi].data; d[q] = p.rep.n; d[q + 1] = p.rep.i; d[q + 3] = p.rep.pos ? Z : 0; d[q + 4] = p.rep.pos; } kept = reps.length;
    }
    info[name] = [P.length, kept];
  }
  return { song: out, info, marks };
}

export function openChop() {
  const song = S.song, names = [...new Set(song.insts.filter(i => i?.keys === 'all').map(i => stem(i.name)))], on = new Set(names.filter(n => kind(n) !== 'jäännös')); let step = 1, merge = false, made = null, node = null, pos = 0;
  const d = dialog(fi('<div>Pilko tahdit pienempiin pätkiin</div><div class="well aiLog"></div><div class="copyCtl"></div><div class="aiKeys"></div><div class="end"></div>')), q = s => d.querySelector(s), log = q('.aiLog'), hush = () => { if (node) { node.onended = null; node.stop(); node.b.textContent = node.b.dataset.t; node = null; } }; d.addEventListener('close', hush, { once: true });
  const row = (t, ...x) => { const r = document.createElement('div'), s = document.createElement('span'); r.className = 'row'; s.textContent = t; s.style.width = '110px'; r.append(s, ...x); return r; };
  const sizes = [[fi('Joka rivi'), 1], [fi('Joka 2. rivi'), 2], [fi('Joka isku'), 4]].map(([t, v]) => btn(t, () => { step = v; show(); })), tracks = names.map(n => btn(n, () => { on.has(n) ? on.delete(n) : on.add(n); show(); }, fi('Pilkotaanko tämä raita'))), mb = btn(fi('Samat iskut samoiksi'), () => { merge = !merge; show(); }, fi('Sama rummunisku tai bassonuotti saa aina saman merkinnän. Pois päältä ääni pysyy täsmälleen ennallaan.'));
  function show() {
    hush(); sizes.forEach((b, i) => b.classList.toggle('on', [1, 2, 4][i] === step)); tracks.forEach((b, i) => b.classList.toggle('on', on.has(names[i]))); mb.classList.toggle('on', merge); log.textContent = fi('Lasketaan…');
    setTimeout(() => { made = buildChop(song, { step, stems: on, merge }); const L = Object.entries(made.info).map(([n, [a, b]]) => fi`${n}: ${a} pätkää${b < a ? fi`, joista erilaisia ${b}` : ''}`); log.textContent = fi`${L.join('\n') || fi('Valitse ainakin yksi raita.')}\n\nMerkintä kertoo tahdin ja kohdan siinä: esim. "A#1 01 Z40" on tahdin A#1 toinen isku. Voit siirtää, kopioida ja poistaa niitä vapaasti. Jos poistat merkinnän, edellinen pätkä jatkuu sen yli.`; }, 20);
  }
  q('.copyCtl').append(row(fi('Pituus'), ...sizes), row(fi('Raidat'), ...tracks), row('', mb)); show();
  const listen = (t, f) => { const b = btn(t, async () => { const was = node?.b === b; hush(); if (was || !made) return; ctx.resume(); b.textContent = fi('Lasketaan…'); await new Promise(z => setTimeout(z, 20)); node = ctx.createBufferSource(); node.b = b; node.buffer = render(f(), pos, 0, 30); node.connect(ctx.destination); node.onended = () => { node = null; b.textContent = t; }; node.start(); b.textContent = fi('■ Seis'); }); b.dataset.t = t; return b; };
  const pb = btn(fi('Kohta: alku'), () => { const n = song.order.length, st = [0, 0.25, 0.5, 0.75], k = (st.findIndex(x => Math.floor(x * n) === pos) + 1) % 4; pos = Math.floor(st[k] * n); hush(); pb.textContent = fi('Kohta: ') + [fi('alku'), '1/4', fi('puoliväli'), '3/4'][k]; });
  q('.aiKeys').append(pb, listen(fi('▶ Ennen'), () => song), listen(fi('▶ Pilkottu'), () => made.song)); q('.end').append(btn(fi('Peru'), () => d.close()), btn(fi('Avaa pilkottu versio'), () => { if (!made || !made.marks) return; const t = made; d.close(); replaceSong(t.song); emit('insts'); emit('goto', 'pattern'); toast(fi`Auki on nyt "${t.song.title}". Cmd+Z palauttaa edellisen.`); }, '', 'go'));
}
