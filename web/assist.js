// Valitun alueen toiminnot: volumen liuku ja AI-muokkaus omin sanoin
import { Engine, STRIDE, F, OFF } from './engine.js';
import { applyTo } from './fx.js';
import { S, ctx, hex, clamp, btn, dialog, toast, editPat, cellAt, curPat, curInst, setInst, freeSlot, undoGroup, emit } from './core.js';
import { fi } from './i18n.js';

// ---------- volumen liuku ----------
export function volumeSlide(a, up) {
  if (a.r1 <= a.r0) return toast(fi('Valitse vähintään kaksi riviä'));
  editPat(d => {
    for (let c = a.c0; c <= a.c1; c++) {
      let vol = 64; // lähtötaso: viimeisin volume tai samplen oma volume ennen valintaa
      const see = r => { const o = cellAt(r, c), i = d[o + 1] && S.song.insts[d[o + 1]], v = d[o + 2]; if (i) vol = i.vol; if (v >= 0x10 && v <= 0x50) vol = v - 0x10; };
      for (let r = 0; r <= a.r0; r++) see(r);
      let top = vol || 64;
      for (let r = a.r0; r <= a.r1; r++) {
        const o = cellAt(r, c), i = d[o + 1] && S.song.insts[d[o + 1]], t = (r - a.r0) / (a.r1 - a.r0); if (i && r > a.r0) top = i.vol;
        d[o + 2] = 0x10 + Math.round(top * (up ? t : 1 - t));
        if ([5, 6, 10, 12].includes(d[o + 3])) d[o + 3] = d[o + 4] = 0; // vanha volumekomento riitelisi liu'un kanssa
      }
    }
  });
  toast(up ? fi('Volume nousee valinnan matkalla') : fi('Volume laskee nollaan valinnan matkalla'));
}

// ---------- solut tekstinä ----------
const N = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'], VC = { D: 6, U: 7, '-': 8, '+': 9, S: 10, V: 11, P: 12, L: 13, R: 14, M: 15 };
export const toText = (d, o) => {
  const [n, i, v, f, p] = d.subarray(o, o + F), vt = !v ? '..' : v <= 0x50 ? hex(v - 0x10) : Object.keys(VC).find(k => VC[k] === v >> 4) + hex(v & 15, 1);
  return `${!n ? '...' : n === OFF ? '===' : N[(n - 1) % 12] + ((n - 1) / 12 | 0)} ${i || '..'} ${vt} ${f || p ? f.toString(36).toUpperCase() + hex(p) : '...'}`;
};
export function parse(c, slot) {
  const n = c.note?.trim().toUpperCase() || '', m = /^([A-G])([-#])([0-7])$/.exec(n), v = c.vol?.trim().toUpperCase() || '', f = c.fx?.trim().toUpperCase() || '';
  const note = n === '===' ? OFF : m ? N.indexOf(m[1] + m[2]) + 12 * +m[3] + 1 : 0;
  const vol = /^[0-4][0-9A-F]$/.test(v) ? 0x10 + Math.min(64, parseInt(v, 16)) : /^[DUSVPLRM+-][0-9A-F]$/.test(v) ? VC[v[0]] << 4 | parseInt(v[1], 16) : 0;
  const ok = /^[0-9A-Z][0-9A-F]{2}$/.test(f) && !/^[BDFGH]|^E[6E]/.test(f);
  return [note > 0 && (note <= 96 || note === OFF) ? note : 0, slot(c.inst), vol, ok ? parseInt(f[0], 36) : 0, ok ? parseInt(f.slice(1), 16) : 0];
}
export const describe = (i, k) => ({ inst: k, name: i.name, seconds: +(i.L.length / i.rate).toFixed(2), volume: i.vol, ...(i.keys === 'all' ? { original_recording: { slice_beats: i.bars.beats, slices: i.slices.length, levels: i.bars.levels, alike: i.bars.alike } } : i.slices ? { kuviot: i.slices.map(s => s.label || '') } : i.loop ? { looppi: true, loop_s: +((i.le - i.ls) / i.rate).toFixed(3) } : {}), ...(i.env ? { envelope_s: +(i.env.p.at(-1)[0] * 2.5 / S.song.bpm).toFixed(2) } : {}) });

export async function ask(kind, prompt, data, alive, say) {
  const call = async (p, o) => { const r = await fetch('/api/' + p, o), j = await r.json(); if (!r.ok) throw Error(j.error); return j; };
  const { job } = await call('assist', { method: 'POST', body: JSON.stringify({ kind, prompt, data }) }), t = performance.now();
  while (alive()) { const j = await call('ai/' + job); if (j.status === 'done') return j.result; if (j.status === 'error') throw Error(j.error); say(`${['review', 'remake', 'polish'].includes(kind) ? fi('Claude tutkii biisiä, tämä vie noin minuutin…') : fi('Claude miettii…')} ${Math.round((performance.now() - t) / 1000)} s`); await new Promise(r => setTimeout(r, 400)); }
}

// ---------- yhteinen ikkuna ----------
const EX = { pattern: [fi('Tee tälle joku ääniefekti'), fi('Lisää kaiku vapaille raidoille'), fi('Tee rytmistä elävämpi'), fi('Pätki tätä kuin rikkinäistä levyä')], sample: [fi('Tee tälle joku ääniefekti'), fi('Iso kaiku ja häntä'), fi('Kuin vanhasta radiosta'), fi('Nauha pysähtyy lopussa'), fi('Robottiääni')] };
function open(kind, title, work) { // work(prompt, alive, say) -> { comment, before, after, apply }
  let shut = false, node = null; const hush = () => { if (node) { node.onended = null; node.stop(); node = null; } };
  const d = dialog(fi('<div class="t"></div><textarea class="well" rows="3" maxlength="900" placeholder="Kirjoita omin sanoin, mitä tälle tehdään"></textarea><div class="exs"></div><div class="well aiLog" hidden></div><div class="aiKeys"></div><div class="end"></div>'));
  const q = s => d.querySelector(s), inp = q('textarea'), log = q('.aiLog'), keys = q('.aiKeys'), end = q('.end'); q('.t').textContent = title;
  d.addEventListener('close', () => { shut = true; hush(); }, { once: true });
  q('.exs').append(...EX[kind].map(t => btn(t, () => { inp.value = t; go(); }))); const say = t => { log.hidden = false; log.textContent = t; };
  let busy = false; inp.value = sessionStorage['ai-' + kind] || ''; inp.focus(); inp.select();
  inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } };
  const start = () => end.replaceChildren(btn(fi('Peru'), () => d.close()), btn(fi('Tee'), () => go(), 'Enter', 'go')); start();
  async function go() {
    const p = inp.value.trim(); if (!p || busy) return inp.focus(); busy = true; sessionStorage['ai-' + kind] = p; hush(); keys.replaceChildren(); end.replaceChildren(btn(fi('Peru'), () => d.close())); say(fi('Lähetetään pyyntö…'));
    try {
      const r = await work(p, () => !shut, say); if (shut) return; say(r.comment);
      const play = (b, buf, t) => { const was = node?.b === b; hush(); keys.querySelectorAll('button').forEach(x => { x.textContent = x.dataset.t; }); if (was) return; ctx.resume(); node = ctx.createBufferSource(); node.b = b; node.buffer = buf; node.connect(ctx.destination); node.onended = () => { node = null; b.textContent = t; }; node.start(); b.textContent = fi('■ Seis'); };
      for (const [t, f] of [[fi('▶ Ennen'), r.before], [fi('▶ Jälkeen'), r.after]]) { const b = btn(t, () => play(b, f, t)); b.dataset.t = t; keys.append(b); }
      end.replaceChildren(btn(fi('Hylkää'), () => d.close()), btn(fi('Tee uudelleen'), () => go(), fi('Sama tai muokattu pyyntö, alkuperäisestä lähtien')), btn(fi('Käytä tätä'), () => { d.close(); r.apply(); }, '', 'go'));
    } catch (e) { if (!shut) { say(e.message); start(); } } finally { busy = false; }
  }
}
export const buffer = (L, R, sr) => { const b = ctx.createBuffer(2, Math.max(1, L.length), clamp(Math.round(sr), 8000, 96000)); b.copyToChannel(L, 0); b.copyToChannel(R || L, 1); return b; };

// ---------- patternin valinta ----------
function listen(song, pat, r0, r1, chs) { // muokatut raidat yksin, valinnan alusta loppuun
  const e = new Engine(44100), P = [[], []], n = 441; e.setSong({ ...song, insts: song.insts.slice(), patterns: song.patterns.slice() }); e.v.forEach((v, c) => { v.mute = c < STRIDE && !chs.includes(c); });
  e.bpm = S.live?.bpm || song.bpm; e.play('pattern', 0, 0, pat); let on = false, left = -1;
  for (let k = 0; k < 100 * 90; k++) {
    const l = new Float32Array(n), q = new Float32Array(n); e.process(l, q); for (const x of e.events) { if (x.row === r0) on = true; if (on && left < 0 && (x.row === r1 + 1 || (r1 + 1 >= song.patterns[pat].rows && x.row === 0 && P[0].length))) { left = 60; e.mode = null; } } e.events = [];
    if (on) { P[0].push(l); P[1].push(q); } if (left >= 0 && --left < 0) break;
  }
  const cat = a => { const o = new Float32Array(a.length * n); a.forEach((x, i) => o.set(x, i * n)); return o; }, L = cat(P[0]), R = cat(P[1]), f = Math.min(8000, L.length); for (let i = 0; i < f; i++) { L[L.length - 1 - i] *= i / f; R[R.length - 1 - i] *= i / f; }
  return buffer(L, R, 44100);
}
export function assistPattern(a) {
  const pat = S.pat, p = curPat(), d = p.data, chs = [], free = [], n = S.song.channels;
  for (let c = 0; c < n; c++) { if (c >= a.c0 && c <= a.c1) { chs.push(c); continue; } let e = true; for (let r = a.r0; r <= a.r1 && e; r++) for (let j = 0; j < F; j++) if (d[cellAt(r, c) + j]) { e = false; break; } if (e) free.push(c); }
  const f0 = Math.max(0, a.r0 - 16), f1 = Math.min(p.rows - 1, a.r1 + 8), grid = []; for (let r = f0; r <= f1; r++) grid.push(`${r} | ` + Array.from({ length: n }, (_, c) => toText(d, cellAt(r, c))).join(' | '));
  open('pattern', fi`AI-muokkaus: pattern ${hex(pat)}, rivit ${hex(a.r0)}–${hex(a.r1)}, ${chs.length > 1 ? fi`raidat ${a.c0 + 1}–${a.c1 + 1}` : fi`raita ${a.c0 + 1}`}`, async (prompt, alive, say) => {
    const r = await ask('pattern', prompt, { rows: [a.r0, a.r1], channels: chs, free_channels: free, bpm: S.song.bpm, speed: S.song.speed, row_s: +(S.song.speed * 2.5 / S.song.bpm).toFixed(4), pattern_rows: p.rows, grid_columns: 'row | channel 0 | channel 1 | ...', grid, instruments: S.song.insts.map((i, k) => i && describe(i, k)).filter(Boolean) }, alive, say);
    if (!r) return;
    say(fi('Rakennetaan ääniä…')); await new Promise(q => setTimeout(q, 20));
    const song = { ...S.song, insts: S.song.insts.slice(), patterns: S.song.patterns.slice() }, made = [];
    for (const x of r.new_samples.slice(0, 3)) { const src = S.song.insts[x.from_inst]; let s = 0; for (let k = 1; k < 129 && !s; k++) if (!song.insts[k]) s = k; if (!src || !s) { made.push([0]); continue; } const i = { ...applyTo(src, 0, src.L.length, x.chain, S.song.bpm), name: x.name.slice(0, 28) }; song.insts[s] = i; made.push([s, i]); }
    const slot = k => k > 900 ? made[k - 901]?.[0] || 0 : S.song.insts[k] ? k : 0, nd = d.slice(), used = new Set(chs); let count = 0;
    for (const c of r.cells) if (c.row >= a.r0 && c.row <= a.r1 && (chs.includes(c.ch) || free.includes(c.ch))) { nd.set(parse(c, slot), cellAt(c.row, c.ch)); used.add(c.ch); count++; }
    if (!count) throw Error(fi('Claude ei muuttanut mitään. Kokeile kuvata toive toisin.'));
    song.patterns[pat] = { rows: p.rows, data: nd };
    const news = made.filter(x => x[0]);
    return { comment: fi`${r.comment}\n\n${count} riviä muuttui${news.length ? fi`, uusia sampleja: ${news.map(([s, i]) => `${hex(s)} ${i.name}`).join(', ')}` : ''}. Kuuntelussa soivat vain muokatut raidat.`, before: listen(S.song, pat, a.r0, a.r1, [...used]), after: listen(song, pat, a.r0, a.r1, [...used]),
      apply: () => { undoGroup(() => { for (const [s, i] of news) setInst(s, i); editPat(x => { for (let q = a.r0; q <= a.r1; q++) for (const c of used) x.set(nd.subarray(cellAt(q, c), cellAt(q, c) + F), cellAt(q, c)); }, pat); }); emit('cursor'); toast(fi('Muutos on patternissa. Cmd+Z peruu.')); } };
  });
}

// ---------- samplen valinta ----------
function measure(L, sr) {
  let s = 0, pk = 0, z = 0; for (let i = 0; i < L.length; i++) { s += L[i] * L[i]; pk = Math.max(pk, Math.abs(L[i])); if (i && L[i - 1] <= 0 && L[i] > 0) z++; }
  const n = 8, env = Array.from({ length: n }, (_, k) => { const a = L.length * k / n | 0, b = L.length * (k + 1) / n | 0; let e = 0; for (let i = a; i < b; i++) e += L[i] * L[i]; return +Math.sqrt(e / Math.max(1, b - a)).toFixed(3); });
  return { peak: +pk.toFixed(2), rms: +Math.sqrt(s / L.length).toFixed(3), zero_crossings_hz: Math.round(z / L.length * sr), level_over_time: env };
}
export function assistSample(a, b) {
  const i = curInst(), at = S.inst; if (!i) return toast(fi('Valitse ensin sample'));
  const whole = a <= 0 && b >= i.L.length, sec = n => n / i.rate;
  open('sample', fi`AI-muokkaus: ${i.name}, ${whole ? fi('koko sample') : `${sec(a).toFixed(2)}–${sec(b).toFixed(2)} s`}`, async (prompt, alive, say) => {
    const r = await ask('sample', prompt, { sample: describe(i, at), region: whole ? 'whole sample' : { start_s: +sec(a).toFixed(3), end_s: +sec(b).toFixed(3) }, region_seconds: +sec(b - a).toFixed(3), measurements: measure(i.L.subarray(a, b), i.rate), bpm: S.song.bpm, row_s: +(S.song.speed * 2.5 / S.song.bpm).toFixed(4) }, alive, say);
    if (!r) return; if (!r.chain.length) throw Error(fi('Claude ei löytänyt sopivaa efektiä. Kokeile kuvata toive toisin.'));
    say(fi('Lasketaan ääntä…')); await new Promise(q => setTimeout(q, 20));
    const x = { ...applyTo(i, a, b, r.chain, S.song.bpm), name: whole ? r.name.slice(0, 28) : i.name };
    const show = y => { const lp = y.loop && !y.slices, n = lp ? Math.min(y.rate * 2, y.L.length + (y.le - y.ls) * Math.ceil(y.rate / (y.le - y.ls))) | 0 : Math.min(y.L.length, y.rate * 12 | 0), g = A => A && Float32Array.from({ length: n }, (_, k) => A[lp && k >= y.le ? y.ls + (k - y.ls) % (y.le - y.ls) : Math.min(k, A.length - 1)]); return buffer(g(y.L), g(y.R), y.rate); };
    const put = (s, v) => { setInst(s, v); emit('select', s); };
    return { comment: fi`${r.comment}\n\nKäytetyt efektit: ${r.chain.map(c => c.op).join(', ')}`, before: show(i), after: show(x), apply: () => { const s = freeSlot(at) || freeSlot(); if (s) put(s, { ...x, name: x.name === i.name ? (i.name.slice(0, 24) + ' AI') : x.name }); else put(at, x); toast(s ? fi`Uusi sample paikassa ${hex(s)}, alkuperäinen on yhä paikassa ${hex(at)}` : fi('Sample korvattu, paikat täynnä. Cmd+Z peruu.')); } };
  });
}
