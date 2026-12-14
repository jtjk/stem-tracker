// Sample-editori: aaltomuoto, leikkely, looppi, verhokäyrä, viipalointi
import { newInst, wavEncode } from './formats.js';
import { findSound, level } from './dsp.js';
import { assistSample } from './assist.js';
import { $, S, on, emit, ctx, hex, clamp, fit, post, curInst, setInst, setMeta, freeSlot, toast, btn, spin, peaks, drawWave, snapZero, download, pushUndo, editPat, cellAt } from './core.js';
import { fi, LANG } from './i18n.js';

const cv = $('#wave'), RUL = 14;
let pk = null, start = 0, spp = 1, sel = null, clip = null, drag = null, raf = true, shown = null;
let rows = 16, parts = 8, toPat = false;
const len = () => curInst()?.L.length || 0;
const full = () => { spp = Math.max(0.02, len() / Math.max(1, cv.clientWidth - 4)); start = 0; raf = true; };
const range = () => sel && sel[1] - sel[0] > 1 ? sel : [0, len()];
export const redrawSample = () => { raf = true; };

on('inst', () => {
  const i = curInst();
  if (!i || i.L !== shown) { const same = shown && i && i.L.length === shown.length && shown.slot === S.inst; pk = i && peaks(i.L, i.R); shown = i?.L || null; if (shown) shown.slot = S.inst; if (!same) { sel = null; full(); } }
  refresh(); raf = true;
});
on('meta', () => { refresh(); raf = true; });
on('view', () => { if (S.view === 'sample') requestAnimationFrame(full); });

const px = s => (s - start) / spp, smp = x => clamp(start + x * spp, 0, len());
let hadHead = false;
export function drawSample() {
  const heads = S.voices.filter(v => v[0] === S.inst);
  if (!raf && !heads.length && !hadHead) return;
  raf = false; hadHead = heads.length > 0;
  const [g, w, h] = fit(cv), i = curInst();
  g.fillStyle = '#131210'; g.fillRect(0, 0, w, h);
  if (!i) {
    g.fillStyle = '#8a8069'; g.textAlign = 'center';
    g.fillText(fi`Paikka ${hex(S.inst)} on tyhjä.`, w / 2, h / 2 - 12); g.fillText(fi('Pudota tähän äänitiedosto tai poimi pätkä Studiosta.'), w / 2, h / 2 + 10); g.textAlign = 'left'; return;
  }
  if (sel) { g.fillStyle = '#2f5a66'; g.fillRect(px(sel[0]), RUL, Math.max(1, px(sel[1]) - px(sel[0])), h); }
  const sr = i.rate, stepS = [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 5, 10, 30, 60].find(x => x * sr / spp > 70) || 120;
  for (let t = Math.ceil(start / sr / stepS) * stepS; px(t * sr) < w; t += stepS) { const x = px(t * sr); g.fillStyle = '#35312a'; g.fillRect(x, 0, 1, h); g.fillStyle = '#8a8069'; g.fillText(t.toFixed(stepS < 0.01 ? 3 : stepS < 1 ? 2 : 0) + 's', x + 4, 11); }
  g.fillStyle = '#35312a';
  const H = h - RUL;
  if (i.R) { const a = H / 2; g.fillRect(0, RUL + a / 2, w, 1); g.fillRect(0, RUL + a * 1.5, w, 1); drawWave(g, i.L, null, pkCh(i.L), start, spp, w, RUL + 2, a - 4, '#6fc3b2'); drawWave(g, i.R, null, pkCh(i.R), start, spp, w, RUL + a + 2, a - 4, '#6fc3b2'); }
  else { g.fillRect(0, RUL + H / 2, w, 1); drawWave(g, i.L, null, pk, start, spp, w, RUL + 2, H - 4, '#6fc3b2'); }
  if (i.slices) i.slices.forEach((s, k) => { const x = px(s.s); g.fillStyle = '#f0a43a'; g.fillRect(x, RUL, 1.5, h); if (i.keys !== 'all') g.fillText(`${'ZXCVBNM'[k]}  ${s.label || ''}`, x + 6, RUL + 14); else if ((s.le - s.s) / spp > 30) g.fillText(s.label, x + 4, RUL + 14); });
  else if (i.loop) for (const [p, d] of [[i.ls, 1], [i.le, -1]]) { const x = px(p); g.fillStyle = '#f0a43a'; g.fillRect(x - (d < 0 ? 1.5 : 0), RUL, 1.5, h); g.fillRect(d > 0 ? x : x - 12, RUL, 12, 10); }
  g.fillStyle = '#f1e7cd'; for (const [, p] of heads) g.fillRect(px(p), RUL, 1.5, h);
}
const pkc = new WeakMap(), pkCh = A => { if (!pkc.has(A)) pkc.set(A, peaks(A)); return pkc.get(A); };

const X = e => e.clientX - cv.getBoundingClientRect().left;
cv.onpointerdown = e => {
  const i = curInst(); if (!i) return; cv.setPointerCapture(e.pointerId);
  const x = X(e), y = e.offsetY;
  if (i.loop && !i.slices && y < RUL + 26) for (const k of ['ls', 'le']) if (Math.abs(x - px(i[k])) < 14) { drag = k; return; }
  const s = Math.round(smp(x));
  if (e.shiftKey && sel) { const far = Math.abs(s - sel[0]) > Math.abs(s - sel[1]) ? sel[0] : sel[1]; drag = far; sel = [Math.min(far, s), Math.max(far, s)]; } else { drag = s; sel = [s, s]; }
  raf = true;
};
cv.onpointermove = e => {
  if (drag == null) return; const s = Math.round(smp(X(e))), i = curInst();
  if (drag === 'ls') setMeta({ ls: clamp(s, 0, i.le - 2) }); else if (drag === 'le') setMeta({ le: clamp(s, i.ls + 2, len()) }); else sel = [Math.min(drag, s), Math.max(drag, s)];
  raf = true; info();
};
cv.onpointerup = () => {
  const i = curInst();
  if (drag === 'ls') setMeta({ ls: Math.min(snapZero(i.L, i.ls), i.le - 2) }); else if (drag === 'le') setMeta({ le: Math.max(snapZero(i.L, i.le), i.ls + 2) });
  else if (sel && sel[1] - sel[0] > 1) sel = sel.map(s => snapZero(i.L, s, Math.min(500, spp * 6)));
  drag = null; raf = true; info();
};
cv.ondblclick = () => { sel = null; raf = true; info(); };
cv.onwheel = e => {
  e.preventDefault(); if (!len()) return; const w = cv.clientWidth;
  if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) start += e.deltaX * spp;
  else { const x = X(e), s = start + x * spp; spp = clamp(spp * Math.exp(e.deltaY * 0.004), 0.02, len() / (w - 4)); start = s - x * spp; }
  start = clamp(start, 0, Math.max(0, len() - w * spp + 4 * spp)); raf = true;
};

// ---------- muokkaukset ----------
function edit(fn, keepLoop = true) {
  const i = curInst(); if (!i) return toast(fi('Valitse ensin sample'));
  const [a, b] = range(), L = fn(i.L, a, b), R = i.R && fn(i.R, a, b);
  if (!L.length) return toast(fi('Samplesta ei jäisi mitään'));
  const n = { ...i, L, R };
  if (L.length !== i.L.length && i.slices) { n.slices = null; toast(fi('Pituus muuttui, joten kuviot eivät ole enää omilla näppäimillään. Cmd+Z palauttaa.')); }
  if (L.length !== i.L.length && !keepLoop) { n.ls = 0; n.le = L.length; n.loop = 0; } else { n.ls = Math.min(i.ls, L.length - 2); n.le = Math.min(i.le, L.length); }
  if (n.le - n.ls < 2) { n.ls = 0; n.le = L.length; }
  setInst(S.inst, n);
}
const map = f => edit((A, a, b) => { const o = A.slice(), n = b - a; for (let k = a; k < b; k++) o[k] = f(A[k], (k - a) / n, k); return o; });
const cat = (...x) => { const o = new Float32Array(x.reduce((s, y) => s + y.length, 0)); let p = 0; for (const y of x) { o.set(y, p); p += y.length; } return o; };
const ops = {
  crop: () => { if (!sel || sel[1] - sel[0] < 2) return toast(fi('Valitse ensin alue hiirellä')); edit((A, a, b) => A.slice(a, b), false); },
  copy: () => { const i = curInst(); if (!i) return; const [a, b] = range(); clip = { L: i.L.slice(a, b), R: i.R?.slice(a, b), rate: i.rate }; toast(fi('Kopioitu')); },
  cut: () => { if (!sel || sel[1] - sel[0] < 2) return toast(fi('Valitse ensin alue hiirellä')); ops.copy(); const p = sel[0]; edit((A, a, b) => cat(A.subarray(0, a), A.subarray(b)), false); sel = [p, p]; },
  paste: () => {
    if (!clip) return toast(fi('Leikepöytä on tyhjä'));
    const i = curInst(); if (!i) return setInst(S.inst, newInst(fi('leike'), clip.L.slice(), clip.R?.slice() || null, clip.rate));
    const L0 = i.L; edit(A => { const [a, b] = sel || [len(), len()]; return cat(A.subarray(0, a), A === L0 ? clip.L : clip.R || clip.L, A.subarray(b)); }, false);
  },
  rev: () => edit((A, a, b) => { const o = A.slice(); o.subarray(a, b).reverse(); return o; }),
  mute: () => map(() => 0), fin: () => map((x, t) => x * t), fout: () => map((x, t) => x * (1 - t)),
  norm: () => { const i = curInst(); if (!i) return; const [a, b] = range(); let m = 0; for (const A of [i.L, i.R]) if (A) for (let k = a; k < b; k++) m = Math.max(m, Math.abs(A[k])); if (m) map(x => x / m); },
  mono: () => { const i = curInst(); if (!i?.R) return toast(fi('On jo mono')); setInst(S.inst, { ...i, L: i.L.map((x, k) => (x + i.R[k]) / 2), R: null }); },
  amiga: () => { // 8 bittiä ja noin 16 kHz ilman suodatusta: se tuttu rahina
    const i = curInst(); if (!i) return; const q = Math.max(1, i.rate / 16574);
    edit((A, a, b) => { const o = A.slice(); for (let k = a; k < b; k++) o[k] = Math.round(A[a + Math.floor(Math.floor((k - a) / q) * q)] * 127) / 127; return o; });
  },
  trim: () => {
    const i = curInst(); if (!i) return; const r = findSound(i.L, i.R, i.rate);
    if (!r) return toast(fi('Koko sample on hiljainen')); if (r[0] + len() - r[1] < 2) return toast(fi('Alussa ja lopussa ei ole hiljaisuutta'));
    edit(A => A.slice(r[0], r[1]), false); sel = null; toast(fi('Hiljaisuus poistettu. Cmd+Z palauttaa.'));
  },
  level: () => { const i = curInst(); if (!i) return; setInst(S.inst, { ...i, ...level(i.L, i.R, i.rate) }); toast(fi('Voimakkuus tasattu. Cmd+Z palauttaa.')); },
  wav: () => { const i = curInst(); if (i) download(new Blob([wavEncode(i.L, i.R, Math.round(i.rate))], { type: 'audio/wav' }), (i.name || 'sample') + '.wav'); },
};
const rowLen = () => S.song.speed * 2.5 / S.song.bpm;
function fitTempo() {
  const i = curInst(); if (!i) return; const [a, b] = range(), r = (b - a) / (rows * rowLen());
  setMeta({ rate: clamp(r, 200, 400000) }); toast(fi`${sel && sel[1] - sel[0] > 1 ? fi('Valinta') : 'Sample'} kestää nyt ${rows} riviä nuotilla C-4`);
}
function onsets(A, a, b, rate) {
  const H = 256, n = Math.floor((b - a) / H), e = new Float32Array(n), f = new Float32Array(n);
  for (let k = 0; k < n; k++) { let s = 0; for (let i = 0; i < H; i++) { const x = A[a + k * H + i] - (A[a + k * H + i - 1] || 0) * 0.9; s += x * x; } e[k] = Math.log(1e-5 + s / H); }
  for (let k = 2; k < n; k++) f[k] = Math.max(0, e[k] - Math.max(e[k - 1], e[k - 2]) + Math.max(0, e[k - 1] - e[k - 2]) / 2);
  const m = f.reduce((s, x) => s + x, 0) / n, sd = Math.sqrt(f.reduce((s, x) => s + (x - m) ** 2, 0) / n), gap = rate * 0.06 / H, out = [a];
  for (let k = 1; k < n - 1; k++) if (f[k] > m + 1.6 * sd && f[k] >= f[k - 1] && f[k] >= f[k + 1]) { const p = a + k * H; if ((p - out.at(-1)) / H > gap) out.push(p); }
  return out;
}
function slice(byHits) {
  const i = curInst(); if (!i) return toast(fi('Valitse ensin sample'));
  const [a, b] = range(), orig = S.inst;
  let cuts = byHits ? onsets(i.L, a, b, i.rate).slice(0, 64) : Array.from({ length: parts }, (_, k) => Math.round(a + (b - a) * k / parts));
  if (cuts.length < 2) return toast(fi('En löytänyt iskuja. Kokeile tasavälein.'));
  const snapped = cuts.map((c, k) => k ? snapZero(i.L, c, 150) : c), made = [];
  snapped.forEach((c, k) => {
    const slot = freeSlot(orig + 1) || freeSlot(); if (!slot) return;
    const e = snapped[k + 1] ?? b, n = { ...newInst(`${i.name.slice(0, 22)} ${k + 1}`, i.L.slice(c, e), i.R?.slice(c, e) || null, i.rate), vol: i.vol, pan: i.pan };
    setInst(slot, n, false); made.push([slot, n, c]);
  });
  pushUndo(() => made.forEach(([s]) => setInst(s, null, false)), () => made.forEach(([s, n]) => setInst(s, n, false)));
  if (toPat) editPat((d, p) => {
    for (let r = 0; r < Math.min(p.rows, rows); r++) d.fill(0, cellAt(r, S.ch), cellAt(r, S.ch) + 5);
    for (const [s, , c] of made) { const sp = S.song.speed, T = Math.round((c - a) / (b - a) * rows * sp), r = Math.floor(T / sp), dl = Math.min(15, T % sp); if (r < p.rows && r < rows) d.set([49, s, 0, dl ? 14 : 0, dl ? 0xD0 | dl : 0], cellAt(r, S.ch)); }
  });
  toast(fi`${made.length} viipaletta paikkoihin ${hex(made[0][0])}–${hex(made.at(-1)[0])}${toPat ? fi`, kirjoitettu raidalle ${S.ch + 1}` : ''}`);
}

// ---------- ohjaimet ----------
const ctl = $('#smpCtl');
const panel = (cap, w, ...els) => { const p = document.createElement('div'); p.className = 'panel'; p.style.width = w; p.innerHTML = `<div class="cap">${cap}</div>`; p.append(...els.filter(Boolean)); ctl.append(p); return p; };
const grid = (cls, ...b) => { const d = document.createElement('div'); d.className = cls; d.append(...b); return d; };
const meta = (k, label, o) => spin(label, { get: () => curInst()?.[k], set: v => setMeta({ [k]: v }), ...o });
const name = document.createElement('input'); name.className = 'well'; name.maxLength = 28; name.spellcheck = false; name.setAttribute('aria-label', fi('Samplen nimi'));
name.onchange = () => setMeta({ name: name.value }); name.onkeydown = e => e.key === 'Enter' && name.blur();
const st = () => 12 * Math.log2(curInst().rate / 44100);
const spins = [
  spin(fi('Puolisävel'), { get: () => curInst() && Math.round(st()), set: v => setMeta({ rate: curInst().rate * 2 ** ((v - Math.round(st())) / 12) }), min: -72, max: 48, title: fi('Samplen viritys. 0 = nuotti C-4 soittaa alkuperäisellä nopeudella.') }),
  spin(fi('Sentit'), { get: () => curInst() && Math.round((st() - Math.round(st())) * 100), set: v => setMeta({ rate: 44100 * 2 ** ((Math.round(st()) + clamp(v, -49, 49) / 100) / 12) }), min: -49, max: 49, title: fi('Hienoviritys sentteinä') }),
  meta('rate', 'C-4 Hz', { min: 200, max: 400000, step: 100, fmt: v => v.toFixed(0) }),
  meta('vol', 'Volume', { min: 0, max: 64 }), meta('pan', fi('Panorointi'), { min: 0, max: 255, step: 8, title: fi('0 vasen, 128 keski, 255 oikea') }),
];
panel('Sample', '226px', name, ...spins);
const lp = [fi('Ei'), fi('Eteen'), fi('Edestakaisin')].map((t, k) => btn(t, () => setMeta({ loop: k })));
const lspins = [meta('ls', fi('Alku'), { min: 0, max: () => curInst().le - 2 }), meta('le', fi('Loppu'), { min: 2, max: () => len() })];
const fitSpin = spin(fi('Rivejä'), { get: () => rows, set: v => { rows = Math.round(v); }, min: 1, max: 256, title: fi('Montako pattern-riviä sample (tai valinta) kestää') });
panel(fi('Looppi'), '236px', grid('row loopy', ...lp), ...lspins, btn(fi('Looppi valinnasta'), () => { if (!sel || sel[1] - sel[0] < 2) return toast(fi('Valitse ensin alue hiirellä')); setMeta({ ls: sel[0], le: sel[1], loop: curInst().loop || 1 }); }), fitSpin, btn(fi('Sovita tempoon'), fitTempo, fi('Muuttaa soittonopeutta (ja sävelkorkeutta) niin, että pituus osuu riveihin')));
panel(fi('Muokkaa valintaa'), '326px', grid('grid3',
  btn(fi('Rajaa'), ops.crop, fi('Jätä vain valinta')), btn(fi('Leikkaa'), ops.cut, fi('Cmd+X tai Delete')), btn(fi('Kopioi'), ops.copy, 'Cmd+C'),
  btn(fi('Liitä'), ops.paste, 'Cmd+V'), btn(fi('Käännä'), ops.rev, fi('Takaperin')), btn(fi('Hiljennä'), ops.mute),
  btn('Fade in', ops.fin), btn('Fade out', ops.fout), btn(fi('Normalisoi'), ops.norm),
  btn('Mono', ops.mono), btn('8-bit', ops.amiga, fi('8 bittiä, 16 kHz: Amiga-rahina')), btn('WAV…', ops.wav, fi('Tallenna sample WAV-tiedostoksi'))),
  grid('grid2', btn(fi('Poista hiljaisuus'), ops.trim, fi('Samplen alusta ja lopusta')), btn(fi('Tasaa volume'), ops.level, fi('Tasaa hitaan voimakkuuden vaihtelun koko samplesta'))),
  grid('grid2', btn(fi('▶ Soita valinta'), () => playRange(), fi('Välilyönti')), btn(fi('Näytä kaikki'), full)));
const patBtn = btn(fi('Myös patterniin'), () => { toPat = !toPat; patBtn.classList.toggle('on', toPat); }, fi('Kirjoittaa viipaleet nykyiselle raidalle, jaettuna Looppi-paneelin rivimäärälle'));
panel(fi('Viipaloi'), '226px', spin(fi('Osia'), { get: () => parts, set: v => { parts = Math.round(v); }, min: 2, max: 64 }), btn(fi('Tasavälein'), () => slice(false)), btn(fi('Iskujen kohdalta'), () => slice(true)), patBtn, btn(fi('AI-muokkaa…'), () => aiEdit(), fi('Kerro omin sanoin, mitä valitulle alueelle tai koko samplelle tehdään'), 'go'));
export const aiEdit = () => { const [a, b] = range(); assistSample(a, b); };
const envCv = document.createElement('canvas'); envCv.id = 'envCv'; envCv.className = 'well';
const adsr = (k, label, max, title) => spin(label, { get: () => curInst()?.adsr?.[k] ?? (curInst() ? { a: 0, d: 0, s: 64, r: 0 }[k] : null), set: v => setAdsr({ [k]: v }), min: 0, max, title });
const es = [adsr('a', fi('Nousu'), 500, fi('Tickejä (125 BPM: 1 tick = 20 ms)')), adsr('d', fi('Lasku'), 500), adsr('s', fi('Pito'), 64), adsr('r', LANG === 'en' ? 'Release' : 'Loppu', 500, fi('Häntä nuotin lopetuksen jälkeen'))];
const envP = panel(fi('Verhokäyrä'), '1px', envCv, ...es); envP.style.flex = '1'; envP.style.minWidth = '190px';
function setAdsr(c) {
  const q = { a: 0, d: 0, s: 64, r: 0, ...curInst().adsr, ...c };
  if (!q.a && !q.d && q.s === 64 && !q.r) return setMeta({ adsr: null, env: null, fade: 0 });
  const p = [[0, q.a ? 0 : q.d ? 64 : q.s]]; let t = 0;
  if (q.a) p.push([t += q.a, 64]); if (q.d || (q.a && q.s < 64)) p.push([t += Math.max(1, q.d), q.s]);
  const sus = p.length - 1; p.push([t + Math.max(1, q.r), 0]);
  setMeta({ adsr: q, env: { p, sus, ls: null, le: null }, fade: 0 });
}
function refresh() {
  const i = curInst(); name.value = i?.name || ''; name.disabled = !i;
  for (const s of ctl.querySelectorAll('.spin')) s.refresh();
  lp.forEach((b, k) => b.classList.toggle('on', i?.loop === k));
  if (S.view !== 'sample') return; info();
  const [g, w, h] = fit(envCv); g.fillStyle = '#131210'; g.fillRect(0, 0, w, h);
  const e = i?.env?.p || [[0, 64], [1, 64]], m = Math.max(1, e.at(-1)[0]);
  g.strokeStyle = i?.env ? '#f0a43a' : '#6b6352'; g.lineWidth = 1.5; g.beginPath(); e.forEach(([x, y], k) => g[k ? 'lineTo' : 'moveTo'](4 + x / m * (w - 8), h - 4 - y / 64 * (h - 8))); g.stroke();
}
function info() {
  const i = curInst(); if (!i || S.view !== 'sample') return;
  const f = n => (n / i.rate).toFixed(3) + ' s', r = sel && sel[1] - sel[0] > 1;
  emit('status', fi`${i.L.length} näytettä, ${f(i.L.length)}, ${i.R ? 'stereo' : 'mono'}${r ? fi`  ·  valinta ${sel[0]}–${sel[1]}, ${f(sel[1] - sel[0])}` : fi('  ·  vedä hiirellä valinta, rulla zoomaa, näppäimet soittavat')}`);
}
export const sampleInfo = info;
let ranging = false;
function playRange() {
  if (ranging && S.voices.some(v => v[0] === S.inst)) { ranging = false; return post({ t: 'off', key: 'range' }); }
  if (!curInst()) return; const [a, b] = range(), c = sel && sel[1] - sel[0] < 2 ? [sel[0], len()] : [a, b];
  ctx.resume(); ranging = true; post({ t: 'on', key: 'range', note: 49, inst: S.inst, range: { start: c[0], end: c[1], loop: false } });
}
export function sampleKey(e) {
  const mod = e.metaKey || e.ctrlKey, go = f => { e.preventDefault(); f(); return true; };
  if (mod) { const f = { KeyC: ops.copy, KeyX: ops.cut, KeyV: ops.paste, KeyA: () => { sel = [0, len()]; raf = true; info(); } }[e.code]; return f ? go(f) : false; }
  if (e.code === 'Space') return go(playRange);
  if (e.key === 'Delete' || e.key === 'Backspace') return go(ops.cut);
  if (e.key === 'Escape') return go(() => { sel = null; raf = true; info(); });
  return false;
}
