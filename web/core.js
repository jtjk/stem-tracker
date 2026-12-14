// Yhteinen tila, ääni-ikkuna moottoriin, undo ja pienet UI-apurit
import { STRIDE, F } from './engine.js';
import { newPattern, newInst } from './formats.js';
import { fi } from './i18n.js';

export const $ = s => document.querySelector(s);
export const S = {
  song: null, view: 'pattern', ord: 0, pat: 0, row: 0, ch: 0, col: 0, inst: 1, oct: 4, step: 1, edit: false, follow: true,
  playing: null, play: { ord: 0, pat: 0, row: 0 }, sel: null, mute: Array(STRIDE).fill(false), scopes: null, voices: [], changed: false, dirty: true,
};
const subs = {};
export const on = (ev, fn) => (subs[ev] ??= []).push(fn);
export const emit = (ev, x) => subs[ev]?.forEach(f => f(x));
export const hex = (n, w = 2) => n.toString(16).toUpperCase().padStart(w, '0');
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const esc = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt()};`);

// ---------- ääni ----------
export const ctx = new AudioContext({ sampleRate: 44100, latencyHint: 'interactive' });
let node, queue = [];
export async function initAudio() {
  await ctx.audioWorklet.addModule('worklet.js');
  node = new AudioWorkletNode(ctx, 'tracker', { numberOfInputs: 0, outputChannelCount: [2] });
  node.connect(ctx.destination);
  node.onprocessorerror = () => toast(fi('Äänimoottori kaatui. Tallenna biisi ja lataa sivu uudelleen.'), true);
  node.port.onmessage = ({ data }) => {
    queue.push(...data.ev); S.scopes = data.sc; S.voices = data.pos; S.live = data;
  };
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => ctx.state === 'suspended' && ctx.resume(), true);
}
export const post = m => node?.port.postMessage(m);
export function syncPlay() {
  // näytä rivi vasta kun se oikeasti kuuluu
  const now = ctx.currentTime - (ctx.outputLatency || 0);
  let hit = null;
  while (queue.length && queue[0].t / ctx.sampleRate <= now) hit = queue.shift();
  if (hit && S.playing) { S.play = hit; return true; }
  return false;
}

export function play(mode, fromRow = 0) {
  ctx.resume(); queue = [];
  S.playing = mode; S.play = { ord: S.ord, pat: S.pat, row: fromRow };
  post({ t: 'play', mode, ord: S.ord, row: fromRow, pat: S.pat });
  emit('transport');
}
export function stop() {
  if (S.playing && S.follow && !S.sel && S.play.pat === S.pat) S.row = Math.min(S.play.row, curPat().rows - 1);
  S.playing = null; queue = []; post({ t: 'stop' }); emit('transport'); S.dirty = true;
}
export const setMutes = () => { post({ t: 'mute', m: S.mute }); S.dirty = true; };
export function toggleMute(c, solo) {
  if (solo) { const n = S.song.channels, only = S.mute.every((m, i) => i >= n || m === (i !== c)); S.mute = S.mute.map((_, i) => only ? false : i !== c); }
  else S.mute[c] = !S.mute[c];
  setMutes();
}

// ---------- biisi ----------
export const curPat = () => S.song.patterns[S.pat];
export const curInst = () => S.song?.insts[S.inst];
export function touch() { S.changed = true; S.dirty = true; localStorage.unsaved = 1; }   // changed = automaattitallennukselle, unsaved = varmistuskysymykselle
const undos = [], redos = [];
export function pushUndo(undo, redo) { undos.push([undo, redo]); if (undos.length > 200) undos.shift(); redos.length = 0; }
export function replaceSong(next) { // vaihtaa patternit, samplet, järjestyksen ja tempon yhdellä kertaa, yksi Cmd+Z peruu
  const pick = s => ({ patterns: s.patterns.slice(), insts: s.insts.map(i => i && { ...i }), order: s.order.slice(), bpm: s.bpm, speed: s.speed, channels: s.channels, amiga: s.amiga, chPan: s.chPan, restart: s.restart, title: s.title }), a = pick(S.song), b = pick(next);
  const put = x => {
    const was = S.song.patterns; S.song.patterns = x.patterns.slice(); x.patterns.forEach((p, i) => { if (p !== was[i]) post({ t: 'pat', i, pat: p }); });
    x.insts.forEach((n, i) => { if (n || S.song.insts[i]) { S.song.insts[i] = n && { ...n }; post({ t: 'inst', i, inst: S.song.insts[i] }); } });
    S.ord = Math.min(S.ord, x.order.length - 1); S.pat = x.order[S.ord]; S.sel = null; const { patterns: _p, insts: _i, ...rest } = x; S.ch = Math.min(S.ch, x.channels - 1); setSong({ ...rest, order: x.order.slice() }); S.row = Math.min(S.row, curPat().rows - 1); emit('insts'); emit('inst'); emit('pattern');
  };
  put(b); pushUndo(() => put(a), () => put(b));
}
export function undoGroup(fn) { // kaikki muutokset yhdellä Cmd+Z:lla
  const old = undos.splice(0); fn(); const mine = undos.splice(0); undos.push(...old);
  if (mine.length) pushUndo(() => mine.slice().reverse().forEach(a => a[0]()), () => mine.forEach(a => a[1]()));
}
export function undo(back = true) {
  const a = (back ? undos : redos).pop();
  if (!a) return toast(back ? fi('Ei kumottavaa') : fi('Ei palautettavaa'));
  (back ? redos : undos).push(a); a[back ? 0 : 1](); touch();
}
export function loadSong(song) {
  S.song = song; S.ord = 0; S.pat = song.order[0] ?? 0; S.row = S.ch = S.col = 0; S.sel = null; S.playing = null;
  S.inst = Math.max(1, song.insts.findIndex(Boolean)); S.mute.fill(false);
  undos.length = redos.length = 0;
  post({ t: 'song', song }); setMutes(); emit('song'); emit('insts'); emit('inst'); emit('transport'); S.dirty = true;
}
export const setSong = v => { Object.assign(S.song, v); post({ t: 'set', v }); touch(); emit('song'); };
const putPat = (i, rows, data) => { S.song.patterns[i] = { rows, data }; post({ t: 'pat', i, pat: S.song.patterns[i] }); S.dirty = true; emit('pattern'); };
export function editPat(fn, i = S.pat) {
  const p = S.song.patterns[i], old = { rows: p.rows, data: p.data.slice() };
  const np = fn(p.data, p) || p;
  const neu = { rows: np.rows, data: np.data.slice() };
  if (neu.rows === old.rows && neu.data.every((x, k) => x === old.data[k])) return;
  putPat(i, neu.rows, np.data); touch();
  pushUndo(() => putPat(i, old.rows, old.data.slice()), () => putPat(i, neu.rows, neu.data.slice()));
}
// Raidan siirto: koko biisissä (soiva ääni, mykistys ja panorointi mukana) tai vain yhdessä patternissa
export function moveChannel(from, to, only = null, undoable = true) {
  const n = S.song.channels; if (from === to || from < 0 || to < 0 || from >= n || to >= n) return;
  const shift = a => { a.splice(to, 0, a.splice(from, 1)[0]); return a; }, idx = shift(Array.from({ length: STRIDE }, (_, i) => i));
  (only == null ? S.song.patterns.map((_, i) => i) : [only]).forEach(i => {
    const p = S.song.patterns[i], d = new Uint8Array(p.data.length);
    for (let r = 0; r < p.rows; r++) for (let c = 0; c < STRIDE; c++) { const o = (r * STRIDE + idx[c]) * F; d.set(p.data.subarray(o, o + F), (r * STRIDE + c) * F); }
    S.song.patterns[i] = { rows: p.rows, data: d }; post({ t: 'pat', i, pat: S.song.patterns[i] });
  });
  if (only == null) { if (S.song.chPan) { shift(S.song.chPan); post({ t: 'set', v: { chPan: S.song.chPan } }); } post({ t: 'voices', idx }); shift(S.mute); setMutes(); }
  S.ch = idx.indexOf(S.ch); S.sel = null; touch(); emit('pattern'); emit('cursor');
  if (undoable) pushUndo(() => moveChannel(to, from, only, false), () => moveChannel(from, to, only, false));
}
export const cellAt = (r, c) => (r * STRIDE + c) * F;
export function resizePat(rows) { editPat((d) => { const p = newPattern(rows); p.data.set(d.subarray(0, p.data.length)); return p; }); S.row = Math.min(S.row, rows - 1); }
export function addPattern(copyOf) {
  const src = S.song.patterns[copyOf], i = S.song.patterns.length;
  if (i > 255) { toast(fi('Patternit loppuivat (256)'), true); return S.pat; }
  const p = newPattern(src ? src.rows : curPat().rows); if (src) p.data.set(src.data);
  S.song.patterns.push(p); post({ t: 'pat', i, pat: p }); touch();
  return i;
}

// ---------- instrumentit ----------
export function setInst(i, inst, withUndo = true) {
  const old = S.song.insts[i];
  const put = x => { S.song.insts[i] = x; post({ t: 'inst', i, inst: x }); emit('insts'); if (i === S.inst) emit('inst'); };
  put(inst); touch();
  if (withUndo) pushUndo(() => put(old), () => put(inst));
}
export function setMeta(meta) {
  const i = curInst(); if (!i) return;
  Object.assign(i, meta); post({ t: 'instMeta', i: S.inst, meta }); touch(); emit('meta');
  if (meta.name != null) emit('insts');
}
export const freeSlot = (from = 1) => { for (let i = from; i < 129; i++) if (!S.song.insts[i]) return i; return 0; };
export function selInst(i) { S.inst = clamp(i, 1, 128); emit('insts'); emit('inst'); }
export async function decode(file) {
  const b = await ctx.decodeAudioData(await file.arrayBuffer());
  return { L: b.getChannelData(0).slice(), R: b.numberOfChannels > 1 ? b.getChannelData(1).slice() : null };
}
export const monoIfSame = (L, R) => R && R.every((x, i) => Math.abs(x - L[i]) < 1e-5) ? null : R;
export async function loadSamples(files, at = S.inst) {
  let n = 0;
  for (const f of files) {
    try {
      const { L, R } = await decode(f);
      const slot = n === 0 ? at : freeSlot(at + 1) || freeSlot();
      if (!slot) { toast(fi('Instrumenttipaikat täynnä'), true); break; }
      setInst(slot, newInst(f.name.replace(/\.\w+$/, '').slice(0, 28), L, monoIfSame(L, R))); n++;
      if (n === 1) selInst(slot);
    } catch { toast(fi`${f.name}: en saanut ääntä auki`, true); }
  }
  if (n) toast(n === 1 ? fi`Sample paikassa ${hex(at)}` : fi`${n} samplea tuotu`);
}

// ---------- UI-apurit ----------
let tt;
export function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = err ? 'on err' : 'on'; clearTimeout(tt); tt = setTimeout(() => t.className = '', err ? 6000 : 2200); }
export function btn(label, fn, title = '', cls = '') { const b = document.createElement('button'); b.textContent = label; b.title = title; b.className = cls; b.onclick = fn; return b; }
export function spin(label, { get, set, min, max, step = 1, fmt = String, parse = parseFloat, title = '' }) {
  const el = document.createElement('div'); el.className = 'spin'; el.title = title;
  el.innerHTML = fi`<span>${label}</span><input class="well" spellcheck="false" aria-label="${label}"><button tabindex="-1" aria-label="${label} pienemmäksi">–</button><button tabindex="-1" aria-label="${label} suuremmaksi">+</button>`;
  const [, inp, dn, up] = el.children;
  el.refresh = () => { const v = get(); if (document.activeElement !== inp) inp.value = v == null ? '' : fmt(v); };
  const put = v => { if (!Number.isNaN(v) && get() != null) set(clamp(v, min, typeof max === 'function' ? max() : max)); el.refresh(); };
  const by = d => put(get() + d * (typeof step === 'function' ? step() : step));
  inp.onfocus = () => setTimeout(() => inp.select());
  inp.onchange = () => { const v = parse(inp.value); inp.blur(); put(v); };
  inp.onkeydown = e => { if (e.key === 'Escape') { inp.value = fmt(get()); inp.blur(); } if (e.key === 'Enter') inp.blur(); if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); by(e.key === 'ArrowUp' ? 1 : -1); const v = get(); if (v != null) inp.value = fmt(v); } };
  for (const [b, d] of [[dn, -1], [up, 1]]) {
    let t;
    b.onpointerdown = () => { by(d); t = setTimeout(function rep() { by(d); t = setTimeout(rep, 50); }, 350); addEventListener('pointerup', () => clearTimeout(t), { once: true }); };
  }
  el.refresh();
  return el;
}
export function fit(cv) { // canvas laitepikseleihin, palauttaa [ctx, w, h]
  const r = devicePixelRatio, w = cv.clientWidth, h = cv.clientHeight, W = Math.round(w * r), H = Math.round(h * r);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.font = '12px Tracker'; g.textBaseline = 'alphabetic';
  return [g, w, h];
}
export function pickFiles(accept, fn, multiple = true) { const f = $('#file'); f.accept = accept; f.multiple = multiple; f.value = ''; f.onchange = () => f.files.length && fn([...f.files]); f.click(); }
export function dialog(html) { const d = $('#dlg'); d.innerHTML = html; d.showModal(); d.onclick = e => { if (e.target === d || e.target.closest('[data-x]')) d.close(); }; return d; }
export function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); }

// ---------- aaltomuodot ----------
export const BLK = 256;
export function peaks(L, R) {
  const n = Math.ceil(L.length / BLK), lo = new Float32Array(n), hi = new Float32Array(n);
  for (let b = 0; b < n; b++) {
    let a = 1, z = -1;
    for (let i = b * BLK, e = Math.min(L.length, i + BLK); i < e; i++) { const x = R ? (L[i] + R[i]) / 2 : L[i]; if (x < a) a = x; if (x > z) z = x; }
    lo[b] = a; hi[b] = z;
  }
  return { lo, hi };
}
export function drawWave(g, L, R, pk, start, spp, w, y, h, color) {
  g.fillStyle = color; const mid = y + h / 2, dx = 1 / devicePixelRatio;
  let py = null;
  for (let x = 0; x < w; x += dx) {
    const a = start + x * spp, b = a + spp * dx;
    if (a >= L.length) break; if (b <= 0) continue;
    let lo = 1, hi = -1;
    if (spp * dx > BLK) for (let k = Math.max(0, a / BLK | 0), e = Math.min(pk.lo.length, Math.ceil(b / BLK)); k < e; k++) { if (pk.lo[k] < lo) lo = pk.lo[k]; if (pk.hi[k] > hi) hi = pk.hi[k]; }
    else for (let i = Math.max(0, a | 0), e = Math.min(L.length, Math.max((a | 0) + 1, Math.ceil(b))); i < e; i++) { const v = R ? (L[i] + R[i]) / 2 : L[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    let t = mid - clamp(hi, -1, 1) * h / 2, u = mid - clamp(lo, -1, 1) * h / 2;
    if (spp < 4 && py != null) { const c = (t + u) / 2; t = Math.min(t, py); u = Math.max(u, py); py = c; } else py = (t + u) / 2;
    g.fillRect(x, t, dx, Math.max(1, u - t));
  }
}
export function snapZero(L, i, range = 500) {
  i = clamp(Math.round(i), 0, L.length);
  if (i === 0 || i === L.length) return i;
  for (let d = 0; d < range; d++) for (const k of [i - d, i + d]) if (k > 0 && k < L.length && L[k - 1] <= 0 && L[k] > 0) return k;
  return i;
}
