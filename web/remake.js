// AI-versio: koko biisi sävelletään uusiksi, alkuperäinen on johtolankana
import { STRIDE, F, OFF } from './engine.js';
import { newPattern, stkEncode } from './formats.js';
import { applyTo } from './fx.js';
import { measureSong } from './measure.js';
import { ask, parse } from './assist.js';
import { data, build, render } from './review.js';
import { demoSong } from './demo.js';
import { listLibrary, fetchInst } from './library.js';
import { S, ctx, hex, clamp, btn, dialog, toast, replaceSong, setMutes, emit } from './core.js';
import { fi } from './i18n.js';

const STYLES = [fi('Kuin 90-luvun demoscene'), fi('Synthwave, yöajo'), fi('Rauhallinen ja unenomainen'), fi('Energinen tekno'), 'Drum and bass', fi('Pelimusiikki, seikkailu')];
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// Minkä sävelen sample soittaa nuotilla C-4? Ilman tätä eri sampleista ei voi tehdä yhteensopivia sointuja.
export function pitchAtC4(i) {
  const sr = i.rate, L = i.L, loop = i.loop && !i.slices; if (i.slices) return null;
  const at = k => loop && k >= i.le ? L[i.ls + (k - i.ls) % (i.le - i.ls)] : L[k] || 0, n = 4096, lo = Math.floor(sr / 1400), hi = Math.ceil(sr / 45), start = Math.round(Math.min(sr * 0.04, L.length * 0.15));
  if (!loop && L.length < start + n + hi) return null;
  const found = [];
  for (const o of [0, 0.35, 0.7]) {
    const s = start + Math.round((loop ? sr * 0.4 : Math.max(0, Math.min(L.length, sr) - start - n - hi)) * o), x = Float32Array.from({ length: n + hi }, (_, k) => at(s + k)); let e = 0; for (let k = 0; k < n; k++) e += x[k] * x[k]; if (e / n < 1e-6) continue;
    const c = new Float32Array(hi + 1); let top = 0; for (let t = lo; t <= hi; t++) { let a = 0, b = 0; for (let k = 0; k < n; k += 2) { a += x[k] * x[k + t]; b += x[k + t] * x[k + t]; } c[t] = 2 * a / Math.sqrt(e * 2 * b + 1e-12); top = Math.max(top, c[t]); }
    if (top < 0.8) continue; for (let t = lo + 1; t < hi; t++) if (c[t] > 0.93 * top && c[t] >= c[t - 1] && c[t] >= c[t + 1]) { found.push(sr / t); break; }
  }
  if (found.length < 2) return null; const m = found.map(f => 69 + 12 * Math.log2(f / 440)), a = m.reduce((p, q) => p + q) / m.length; if (Math.max(...m) - Math.min(...m) > 0.7) return null;
  const r = Math.round(a); return `${NAMES[(r % 12 + 12) % 12]}${Math.floor(r / 12) - 1}${Math.abs(a - r) > 0.12 ? ` (${a > r ? '+' : ''}${Math.round((a - r) * 100)} cents)` : ''}`;
}

const label = f => f.replace(/\.\w+$/, '');
async function palette() { // valittavat äänet: perussamplet ja oma samplekirjasto
  const out = new Map(); demoSong().insts.forEach((i, k) => { if (i) out.set(800 + k, i); });
  try { let k = 851; for (const x of (await listLibrary()).slice(0, 24)) { const n = label(x.file); if ([...out.values()].some(i => i.name === n)) continue; try { out.set(k, await fetchInst(x.file)); k++; } catch { /* ohitetaan rikkinäinen tiedosto */ } } } catch { /* kirjasto ei ole välttämätön */ }
  return out;
}

// Claude palauttaa leikkeitä (clips), joista patternit kootaan. Näin rakenne pysyy musiikillisena ja vastaus lyhyenä.
function assemble(r, song, pal) {
  const out = { title: (song.title.replace(/ \(AI.*\)$/, '').slice(0, 34) + ' (AI)'), channels: clamp(Math.round(r.channels) || 8, 4, 24), bpm: clamp(r.bpm, 40, 250), speed: clamp(Math.round(r.speed) || 6, 2, 12), amiga: false, chPan: null, restart: 0, order: [], patterns: [], insts: Array(129).fill(null) }, slot = {};
  let n = 1, notes = 0;
  for (const x of r.samples.slice(0, 40)) {
    const src = x.source >= 800 ? pal.get(x.source) : song.insts[x.source]; if (!src || slot[x.id]) continue;
    let i = { ...src }; if (x.chain?.length) { try { i = { ...applyTo(src, 0, src.L.length, x.chain, out.bpm) }; } catch (e) { console.warn(e); } }
    out.insts[n] = { ...i, name: (x.name || src.name).slice(0, 28), vol: clamp(Math.round(x.volume ?? src.vol), 0, 64), pan: clamp(Math.round(x.pan ?? src.pan), 0, 255) }; slot[x.id] = n++;
  }
  const clips = {};
  for (const c of r.clips) clips[c.id] = { rows: clamp(Math.round(c.rows), 1, 256), ev: c.events.split(';').map(e => e.trim().split(/\s+/)).filter(e => e.length > 1 && /^\d+$/.test(e[0])).map(([row, note, inst, vol, fx]) => ({ row: +row, cell: parse({ note: note === '.' ? '' : note, inst: +inst || 0, vol: vol === '.' ? '' : vol, fx: fx === '.' ? '' : fx }, k => slot[k] || 0) })) };
  for (const p of r.patterns.slice(0, 60)) {
    const q = newPattern(clamp(Math.round(p.rows), 16, 128));
    for (const t of p.tracks) {
      const c = clips[t.clip]; if (!c || t.ch < 0 || t.ch >= out.channels) continue; const times = clamp(Math.round(t.times || 1), 1, 64), tr = Math.round(t.transpose || 0);
      for (let k = 0; k < times; k++) for (const e of c.ev) {
        const row = (t.at || 0) + k * c.rows + e.row; if (e.row >= c.rows || row < 0 || row >= q.rows) continue; const x = e.cell.slice();
        if (x[0] && x[0] !== OFF) { if (tr && !out.insts[x[1]]?.slices) x[0] = clamp(x[0] + tr, 1, 96); notes++; } q.data.set(x, (row * STRIDE + t.ch) * F);
      }
    }
    out.patterns.push(q);
  }
  out.order = r.order.filter(o => out.patterns[o]).slice(0, 120); if (!out.order.length || notes < 20) throw Error(fi('Claude ei saanut aikaan kokonaista biisiä. Kokeile uudelleen.'));
  out.notes = notes; return out;
}
async function tame(song, m, amp) { // varmistaa, ettei tulos säry: hiljennetään kaikkea samassa suhteessa
  const g = Math.min(1, 1.0 / Math.max(0.01, m.mix.peak_before_limiter)); if (g > 0.97) return song;
  const patterns = song.patterns.map(p => { const d = p.data.slice(); for (let o = 0; o < d.length; o += F) { if (d[o + 2] >= 0x10 && d[o + 2] <= 0x50) d[o + 2] = 0x10 + Math.max(1, Math.round((d[o + 2] - 0x10) * g)); if (d[o + 3] === 12) d[o + 4] = Math.round(d[o + 4] * g); } return { rows: p.rows, data: d }; });
  return { ...song, patterns, insts: song.insts.map(i => i && { ...i, vol: Math.max(1, Math.round(i.vol * g)) }) };
}

let last = null;
export function openRemake() {
  let shut = false, node = null, busy = false; const hush = () => { if (node) { node.onended = null; node.stop(); node.b.textContent = node.b.dataset.t; node = null; } };
  const d = dialog(fi('<div>AI-versio: koko biisi uusiksi</div><textarea class="well" rows="3" maxlength="900" placeholder="Millaisen version haluat? Tyyli, tunnelma, mikä pitää säilyttää. Esim. synthwave, hidas alku, pidä melodia"></textarea><div class="exs"></div><div class="well aiLog" hidden></div><div class="aiKeys"></div><div class="end"></div>')), q = s => d.querySelector(s), log = q('.aiLog'), keys = q('.aiKeys'), end = q('.end'), inp = q('textarea');
  d.addEventListener('close', () => { shut = true; hush(); }, { once: true }); inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } };
  q('.exs').append(...STYLES.map(t => btn(t, () => { inp.value = t; inp.focus(); }))); const say = t => { log.hidden = false; log.textContent = t; };
  const buttons = () => end.replaceChildren(btn(fi('Sulje'), () => d.close()), btn(last ? fi('Tee uudelleen') : fi('Sävellä'), go, fi('Kestää muutaman minuutin'), last ? '' : 'go'), ...(last ? [btn(fi('Ota uusi versio käyttöön'), use, '', 'go')] : []));
  const amp = +(localStorage.amp ?? 0.5);
  async function go() {
    if (busy) return; busy = true; hush(); keys.replaceChildren(); end.replaceChildren(btn(fi('Peru'), () => d.close())); const alive = () => !shut, song = S.song, wish = inp.value.trim(); sessionStorage['ai-remake'] = wish;
    try {
      const m = await measureSong(song, amp, t => say(fi`1/4 Tutkitaan alkuperäistä: ${t}`), alive); if (!m) return; const pal = await palette();
      const info = data(song, wish, m); for (const x of info.instruments) { const i = song.insts[x.inst]; x.pitch_at_C4 = pitchAtC4(i) || 'unclear'; if (i.slices) x.phrase_seconds = i.slices.map(s => +((s.le - s.ls) / i.rate).toFixed(3)); }
      info.palette = [...pal].map(([k, i]) => ({ source: k, name: i.name, seconds: +(i.L.length / i.rate).toFixed(2), looping: !!i.loop, pitch_at_C4: pitchAtC4(i) || 'unclear', ...(i.slices ? { kuviot: i.slices.map(s => s.label || ''), phrase_seconds: i.slices.map(s => +((s.le - s.ls) / i.rate).toFixed(3)) } : {}) }));
      const r = await ask('remake', wish, info, alive, t => say(fi`2/4 Sävelletään uutta versiota, tämä vie muutaman minuutin… ${t.match(/\d+ s$/)?.[0] || ''}`)); if (!r) return;
      say(fi('3/4 Kootaan ja mitataan tulos…')); await new Promise(z => setTimeout(z, 20)); let made = assemble(r, song, pal), m2 = await measureSong(made, amp, t => say(`3/4 ${t}`), alive); if (!m2) return;
      let fixes = [];
      try { // toinen kierros: Claude näkee oman tuloksensa mittaukset ja korjaa sen
        const v = await ask('polish', wish, data(made, wish, m2), alive, t => say(fi`4/4 Viimeistellään: korjataan tasot ja virheet… ${t.match(/\d+ s$/)?.[0] || ''}`)); if (!v) return;
        for (const s of v.suggestions) { const b = build(made, { ...s, order_changes: [], new_patterns: [], new_samples: [] }, i => i); if (b.n) { made = { ...made, ...b.song, notes: made.notes }; fixes.push(s.title); } }
        m2 = await measureSong(made, amp, () => {}, alive); if (!m2) return;
      } catch (e) { console.warn('viimeistely', e); }
      made = await tame(made, m2, amp); last = { made, song, text: r.comment, fixes, secs: m2.seconds }; show();
    } catch (e) { if (!shut) say(e.message); } finally { busy = false; if (!shut) buttons(); }
  }
  function show() {
    const { made, text, fixes, secs, song } = last; say(fi`${text}\n\n${Math.floor(secs / 60)}:${String(Math.round(secs % 60)).padStart(2, '0')}, ${made.order.length} osaa, ${made.patterns.length} patternia, ${made.channels} raitaa, ${Math.round(made.bpm)} BPM, ${made.insts.filter(Boolean).length} samplea.${fixes.length ? fi`\nViimeistely: ${fixes.join('; ')}.` : ''}`);
    keys.replaceChildren(...[[fi('▶ Alkuperäinen'), song], [fi('▶ Uusi versio'), made]].map(([t, x]) => { const b = btn(t, async () => { const was = node?.b === b; hush(); if (was) return; ctx.resume(); b.textContent = fi('Lasketaan…'); await new Promise(z => setTimeout(z, 20)); node = ctx.createBufferSource(); node.b = b; node.buffer = render(x, 0, 0, 300); node.connect(ctx.destination); node.onended = () => { node = null; b.textContent = t; }; node.start(); b.textContent = fi('■ Seis'); }); b.dataset.t = t; return b; }));
  }
  async function use() {
    hush(); const { made, song } = last, name = fi`${song.title.slice(0, 34)} ennen AI-versiota`;
    try { const r = await fetch('/api/songs/' + encodeURIComponent(name), { method: 'PUT', body: stkEncode(song) }); if (!r.ok) throw 0; } catch { return toast(fi('Varmuuskopio alkuperäisestä ei onnistunut, joten en vaihtanut biisiä.'), true); }
    S.mute.fill(false); setMutes(); S.ord = 0; S.row = 0; S.ch = 0; S.col = 0; replaceSong(made); S.inst = 1; emit('insts'); emit('inst'); last = null; d.close(); emit('goto', 'pattern'); toast(fi`Uusi versio on auki. Cmd+Z palauttaa vanhan, ja kopio siitä on tallessa nimellä "${name}".`);
  }
  inp.value = sessionStorage['ai-remake'] || ''; if (last && last.song === S.song) show(); else last = null; buttons(); inp.focus();
}
