// Pattern-editori: piirto canvasille ja FT2-tyylinen näppäimistö
import { STRIDE, F, OFF } from './engine.js';
import { $, S, on, emit, hex, clamp, fit, post, editPat, cellAt, curPat, toggleMute, toast, selInst, touch, play, stop, undo, moveChannel } from './core.js';
import { fi } from './i18n.js';
import { labels } from './keys.js';

const CW = 118, RH = 14, GUT = 36, HEAD = 22;
const COLX = [6, 38, 47, 61, 70, 84, 93, 102];       // nuotti, inst×2, vol×2, fx, param×2
const NOTES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
export const noteName = n => !n ? '···' : n === OFF ? '≡≡≡' : NOTES[(n - 1) % 12] + ((n - 1) / 12 | 0);
const VC = { 6: 'D', 7: 'U', 8: '-', 9: '+', 10: 'S', 11: 'V', 12: 'P', 13: 'L', 14: 'R', 15: 'M' };
const volText = v => !v ? '··' : v >= 0x10 && v <= 0x50 ? hex(v - 0x10) : (VC[v >> 4] || '?') + hex(v & 15, 1);
const KEYS = {}; 'KeyZ KeyS KeyX KeyD KeyC KeyV KeyG KeyB KeyH KeyN KeyJ KeyM Comma KeyL Period Semicolon Slash'.split(' ').forEach((k, i) => KEYS[k] = i);
'KeyQ Digit2 KeyW Digit3 KeyE KeyR Digit5 KeyT Digit6 KeyY Digit7 KeyU KeyI Digit9 KeyO Digit0 KeyP BracketLeft Equal BracketRight'.split(' ').forEach((k, i) => KEYS[k] = i + 12);

export const FX = {
  0: fi('Arpeggio: 0xy soittaa vuorotellen nuottia, +x ja +y puolisävelaskelta'), 1: fi('Liuku ylös nopeudella xx'), 2: fi('Liuku alas nopeudella xx'),
  3: fi('Liuku kohti rivin nuottia nopeudella xx (nuotti ei ala alusta)'), 4: fi('Vibrato: x nopeus, y syvyys'), 5: fi('Liuku nuottiin jatkuu + volume: x ylös, y alas'),
  6: fi('Vibrato jatkuu + volume: x ylös, y alas'), 7: fi('Tremolo: x nopeus, y syvyys'), 8: fi('Panorointi: 00 vasen, 80 keski, FF oikea'), 9: fi('Aloita sample kohdasta xx × 256 näytettä'),
  A: fi('Volumen liuku: x ylös tai y alas'), B: fi('Hyppää soittolistan riville xx'), C: 'Volume 00–40', D: fi('Katkaise pattern, jatka seuraavan riviltä xx (desimaali)'),
  E: fi('E1/E2 hieno liuku · E6x looppi · E9x retrigger · EAx/EBx volume ± · ECx katkaise · EDx viivästä · EEx toista rivi'), F: fi('01–1F nopeus (tickiä/rivi), 20–FF tempo (BPM)'),
  G: fi('Kokonaisvolume 00–40'), H: fi('Kokonaisvolumen liuku: x ylös, y alas'), K: fi('Nuotin päästö tickillä xx'), L: fi('Verhokäyrän kohta xx'), P: fi('Panoroinnin liuku: x oikealle, y vasemmalle'), R: fi('Multi-retrigger: x volumen muutos, y tickiväli'), X: fi('X1y / X2y erittäin hieno liuku'), Z: fi('Aloita kohdasta xx/256: tahdissa Z00 1. isku, Z40 2. isku, Z80 3. isku, ZC0 4. isku, rivi kerrallaan +10'),
};
const HINTS = [fi('Nuotti: näppäimet Z–M ja Q–P, 1 tai < = nuotin lopetus, +/– oktaavi'), fi('Instrumentin numero (heksana)'), null,
  fi('Volume 00–40, tai kirjain + arvo: D/U liuku, -/+ hieno, V/S vibrato, P pan, L/R pan-liuku, M liuku nuottiin')];
export function hint() {
  const c = S.col, d = curPat().data, o = cellAt(S.row, S.ch);
  if (c === 0) return fi`Nuotti: näppäimet Z–M ja Q–P, ${labels('noteOff') || '–'} = nuotin lopetus, ${[labels('octDown'), labels('octUp')].filter(Boolean).join(' / ') || '–'} = oktaavi`; if (c < 3) return HINTS[1]; if (c < 5) return HINTS[3];
  const k = d[o + 3].toString(36).toUpperCase();
  return d[o + 3] || d[o + 4] ? `${k}: ${FX[k] || fi('ei käytössä')}` : fi('Efekti: 0–9, A–Z. Kirjoita tunnus, niin selitys tulee tähän. Koko lista: Lisää… → Ohje');
}

const cv = $('#pat');
// Näkymä on erillään kursorista: top = ylin näkyvä rivi (voi olla murtoluku), first = vasemmanpuoleisin raita
let first = 0, top = 0, seen = {};
const shown = () => (cv.clientHeight - HEAD) / RH, limitTop = () => { top = clamp(top, 0, Math.max(0, curPat().rows - shown())); };
// Seurataanko soittoa juuri nyt? Valinnan tekeminen ja olemassa oleva valinta pysäyttävät näkymän.
export const following = () => S.playing && S.follow && !S.sel && !S.hold;
function settle() { // pitää kursorin näkyvissä, kun se on liikkunut
  if (following()) top = S.row - shown() / 2 + 1;
  else if (seen.row !== S.row) { const m = Math.min(2, shown() / 3); if (S.row < top + m) top = S.row - m; else if (S.row + 1 > top + shown() - m) top = S.row + 1 - shown() + m; }
  const vis = visCh(); if (seen.ch !== S.ch) { if (S.ch < first) first = S.ch; if (S.ch >= first + vis) first = S.ch - vis + 1; }
  first = clamp(first, 0, Math.max(0, S.song.channels - vis)); limitTop(); seen = { row: S.row, ch: S.ch };
}
const visCh = () => Math.max(1, Math.floor((cv.clientWidth - GUT) / CW));
// Raidalla kursorin kohdalla soiva sample: viimeisin numero ylöspäin, muuten seuraava alaspäin
export function instAt(c, r = S.row) {
  const d = curPat().data, R = curPat().rows; for (let k = r; k >= 0; k--) { const i = d[cellAt(k, c) + 1]; if (i) return i; } for (let k = r + 1; k < R; k++) { const i = d[cellAt(k, c) + 1]; if (i) return i; } return 0;
}
export function pickInst() { const i = instAt(S.ch); if (!i) return toast(fi('Tällä raidalla ei ole sampleja tässä patternissa')); selInst(i); toast(`${hex(i)} ${S.song.insts[i]?.name || fi('tyhjä paikka')}`); }
export function draw() {
  const [g, w, h] = fit(cv), s = S.song, p = curPat(), d = p.data, vis = visCh();
  settle();
  const last = Math.min(s.channels, first + vis + 1);
  g.fillStyle = '#131210'; g.fillRect(0, 0, w, h);
  const right = Math.min(w, GUT + (last - first) * CW);
  const y0 = r => Math.round((HEAD + (r - top) * RH) * devicePixelRatio) / devicePixelRatio;
  const r0 = Math.max(0, Math.floor(top)), r1 = Math.min(p.rows, Math.ceil(top + shown()) + 1);
  for (let r = r0; r < r1; r++) {
    const y = y0(r);
    if (r === S.row) { g.fillStyle = S.edit ? '#5a2018' : '#3d372b'; g.fillRect(0, y, right, RH); }
    else if (r % 4 === 0) { g.fillStyle = r % 16 === 0 ? '#2c281f' : '#1e1b16'; g.fillRect(0, y, right, RH); }
  }
  if (S.playing && !following() && S.play.pat === S.pat) { g.fillStyle = '#6fc3b2'; g.fillRect(0, y0(S.play.row), right, 1.5); } // soittokohta, kun näkymä ei seuraa sitä
  if (S.sel) {
    const { r0: a, r1: b, c0, c1 } = norm(S.sel);
    g.fillStyle = '#2f5a66aa'; g.fillRect(GUT + (c0 - first) * CW + 2, y0(a), (c1 - c0 + 1) * CW - 4, (b - a + 1) * RH);
  }
  const cx = GUT + (S.ch - first) * CW + COLX[S.col];
  g.fillStyle = S.edit ? '#e2492f' : '#8f7f55'; g.fillRect(cx - 1.5, y0(S.row), S.col ? 10.5 : 28.5, RH);
  for (let r = r0; r < r1; r++) {
    const y = y0(r) + 12;
    g.fillStyle = r % 4 ? '#8a8069' : '#d9c48c'; g.fillText(hex(r), 8, y);
    for (let c = first; c < last; c++) {
      const x = GUT + (c - first) * CW, o = cellAt(r, c), n = d[o], i = d[o + 1], v = d[o + 2], fx = d[o + 3], a = d[o + 4], m = S.mute[c], dim = '#4b4538', col = k => m ? '#6b6352' : k;
      g.fillStyle = n ? col(n === OFF ? '#cf6a4a' : '#f1e7cd') : dim; g.fillText(noteName(n), x + 6, y);
      g.fillStyle = i ? col('#6fc3b2') : dim; g.fillText(i ? hex(i) : '··', x + 38, y);
      g.fillStyle = v ? col('#9bcb5c') : dim; g.fillText(volText(v), x + 61, y);
      g.fillStyle = fx || a ? col('#f0a43a') : dim; g.fillText(fx || a ? fx.toString(36).toUpperCase() + hex(a) : '···', x + 84, y);
    }
  }
  g.fillStyle = '#b3a995'; g.fillRect(0, 0, w, HEAD);
  g.fillStyle = '#1c1914'; g.fillText(hex(S.pat), 8, 15);
  for (let c = first; c < last; c++) {
    const x = GUT + (c - first) * CW;
    g.fillStyle = '#35312a'; g.fillRect(x, HEAD, 1, h);
    g.fillStyle = '#6d6454'; g.fillRect(x, 0, 2, HEAD); g.fillStyle = '#ded6c5'; g.fillRect(x + 2, 0, 2, HEAD);
    g.fillStyle = S.mute[c] ? '#857b68' : '#1c1914'; const k = instAt(c), nm = S.mute[c] ? fi('mykkä') : k ? S.song.insts[k]?.name || hex(k) : ''; g.fillText(nm ? `${c + 1} ${nm}`.slice(0, 12) : fi`Raita ${c + 1}`, x + 8, 15);
  }
  g.fillStyle = '#6d6454'; g.fillRect(0, HEAD - 2, w, 2); g.fillRect(right, HEAD, 1, h);
  if (carry?.on) {
    const t = dropAt(), x0 = Math.max(first, t.c0), x1 = Math.min(last - 1, t.c1), top = Math.max(HEAD, y0(t.r0)), hh = y0(t.r1) + RH - top; if (x1 >= x0 && hh > 0) { const x = GUT + (x0 - first) * CW + 2, ww = (x1 - x0 + 1) * CW - 4; g.fillStyle = carry.dup ? '#6fc3b244' : '#f0a43a44'; g.fillRect(x, top, ww, hh); g.strokeStyle = carry.dup ? '#6fc3b2' : '#f0a43a'; g.lineWidth = 2; g.strokeRect(x, top, ww, hh); }
  }
  if (head?.to >= 0) {
    g.fillStyle = '#f0a43a22'; if (head.c >= first && head.c < last) g.fillRect(GUT + (head.c - first) * CW, 0, CW, h);
    g.fillStyle = '#f0a43a'; g.fillRect(GUT + (head.to - first) * CW - 1, 0, 3, h);
  }
}

const norm = s => ({ r0: Math.min(s.a.r, s.b.r), r1: Math.min(curPat().rows - 1, Math.max(s.a.r, s.b.r)), c0: Math.min(s.a.c, s.b.c), c1: Math.max(s.a.c, s.b.c) });
function at(e) {
  const b = cv.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, h = b.height;
  const c = first + Math.floor((x - GUT) / CW), lx = (x - GUT) - (c - first) * CW;
  let col = 0; COLX.forEach((k, i) => { if (lx >= k - 2) col = i; });
  return { head: y < HEAD, r: clamp(Math.floor(top + (y - HEAD) / RH), 0, curPat().rows - 1), c: clamp(c, 0, S.song.channels - 1), col, out: c >= S.song.channels };
}
// Merkintöjen raahaus: Alt+raahaus kopioi ruudun tai valinnan, Alt+Shift+raahaus siirtää
let carry = null;
const inside = p => { if (!S.sel) return false; const a = norm(S.sel); return p.r >= a.r0 && p.r <= a.r1 && p.c >= a.c0 && p.c <= a.c1; };
function dropAt() { const { a, dr, dc } = carry; return { r0: a.r0 + dr, r1: a.r1 + dr, c0: a.c0 + dc, c1: a.c1 + dc }; }
function carryDrop(dup) {
  const { a, dr, dc } = carry, n = S.song.channels; if (!dr && !dc) return;
  editPat((d, p) => {
    const cells = []; for (let r = a.r0; r <= a.r1; r++) for (let c = a.c0; c <= a.c1; c++) cells.push([r, c, d.slice(cellAt(r, c), cellAt(r, c) + F)]);
    if (!dup) for (const [r, c] of cells) d.fill(0, cellAt(r, c), cellAt(r, c) + F);
    for (const [r, c, x] of cells) if (r + dr >= 0 && r + dr < p.rows && c + dc >= 0 && c + dc < n) d.set(x, cellAt(r + dr, c + dc));
  });
  const t = dropAt(), one = a.r0 === a.r1 && a.c0 === a.c1; S.ch = clamp(t.c0, 0, n - 1); if (!(S.playing && S.follow)) S.row = clamp(t.r0, 0, curPat().rows - 1); seen = { row: S.row, ch: S.ch };
  S.sel = one ? null : { a: { r: clamp(t.r0, 0, curPat().rows - 1), c: S.ch }, b: { r: clamp(t.r1, 0, curPat().rows - 1), c: clamp(t.c1, 0, n - 1) } }; toast(dup ? fi('Kopioitu') : fi('Siirretty'));
}
let drag = null, head = null, ptr = null; // head: raidan raahaus otsikosta, pelkkä klikkaus mykistää
const gapAt = e => clamp(first + Math.round((e.clientX - cv.getBoundingClientRect().left - GUT) / CW), 0, S.song.channels);
cv.onpointerdown = e => {
  if (e.button !== 0) return; const p = at(e);
  if (p.head) { if (!p.out && e.button === 0) { head = { c: p.c, x: e.clientX, to: -1 }; cv.setPointerCapture(e.pointerId); } return; }
  cv.setPointerCapture(e.pointerId);
  S.hold = true; ptr = e; S.dirty = true; requestAnimationFrame(edge);
  if (e.altKey && !p.out) { carry = { a: inside(p) ? norm(S.sel) : { r0: p.r, r1: p.r, c0: p.c, c1: p.c }, from: p, dr: 0, dc: 0, on: false, dup: !e.shiftKey }; return; } // ruutu tai valinta tarttuu hiireen
  if (e.shiftKey) { drag = { a: S.sel ? S.sel.a : { r: S.row, c: S.ch }, moved: true }; S.sel = { a: drag.a, b: p }; return; } // jatkaa edellistä valintaa
  drag = { a: p, moved: false }; S.sel = null; if (!(S.playing && S.follow)) S.row = p.r; S.ch = p.c; S.col = p.col; seen = { row: S.row, ch: S.ch }; emit('cursor');
};
// Päivittää valinnan tai raahauksen hiiren nykyiseen kohtaan, myös silloin kun vain näkymä liikkuu hiiren alla
function track() {
  const p = at(ptr); S.dirty = true;
  if (carry) {
    carry.dr = p.r - carry.from.r; carry.dc = p.c - carry.from.c; if (carry.dr || carry.dc) carry.on = true; carry.dup = !ptr.shiftKey; cv.style.cursor = carry.on ? (carry.dup ? 'copy' : 'move') : '';
    if (carry.on) emit('status', carry.dup ? fi('Pudota kopio tähän. Pidä myös Shift pohjassa, niin merkinnät siirtyvät.') : fi('Pudota tähän: merkinnät siirtyvät'));
  } else if (drag && (drag.moved || p.r !== drag.a.r || p.c !== drag.a.c)) {
    drag.moved = true; S.sel = { a: drag.a, b: p }; const n = norm(S.sel); emit('status', fi`Valittu ${n.r1 - n.r0 + 1} riviä, ${n.c1 - n.c0 + 1} ${n.c1 > n.c0 ? fi('raitaa') : fi('raita')}`);
  }
}
let edgeAt = 0, sideAt = 0;
function edge(t) { // reunalla rullaa itsestään, sitä nopeammin mitä pidemmälle hiiri viedään
  if (!drag && !carry) return; const dt = Math.min(0.05, (t - edgeAt) / 1000 || 0); edgeAt = t;
  if (drag?.moved || carry?.on) {
    const b = cv.getBoundingClientRect(), y = ptr.clientY - b.top, x = ptr.clientX - b.left, z = 18, v = y > b.height - z ? y - (b.height - z) : y < HEAD + z ? y - (HEAD + z) : 0, t0 = top, f0 = first;
    if (v) { top += Math.sign(v) * (4 + Math.min(60, Math.abs(v)) * 0.6) * dt; limitTop(); }
    if (t - sideAt > 220) { if (x > b.width - 24 && first + visCh() < S.song.channels) first++; else if (x < GUT && first > 0) first--; if (first !== f0) sideAt = t; }
    if (top !== t0 || first !== f0) track();
  }
  requestAnimationFrame(edge);
}
cv.onpointermove = e => {
  if (drag || carry) { ptr = e; return track(); }
  if (head) {
    if (head.to >= 0 || Math.abs(e.clientX - head.x) > 6) {
      const b = cv.getBoundingClientRect(), n = S.song.channels - visCh();
      if (e.clientX > b.right - 24 && first < n) first++; else if (e.clientX < b.left + GUT && first > 0) first--;
      head.to = gapAt(e); head.only = e.shiftKey; S.dirty = true;
      emit('status', head.only ? fi`Raita ${head.c + 1} siirtyy vain patternissa ${hex(S.pat)}` : fi`Raita ${head.c + 1} siirtyy koko biisissä. Pidä Shift pohjassa, jos haluat siirtää sen vain tässä patternissa.`);
    }
    return;
  }
};
const letGo = () => { head = drag = carry = null; S.hold = false; cv.style.cursor = ''; S.dirty = true; };
cv.onpointercancel = letGo;
cv.onpointerup = e => {
  if (carry) { const on = carry.on; if (on) { ptr = e; track(); carryDrop(!e.shiftKey); } letGo(); if (on) emit('cursor'); return; }
  if (head) {
    const h = head; head = null; S.dirty = true;
    if (h.to < 0) toggleMute(h.c, e.altKey); else { moveChannel(h.c, h.to > h.c ? h.to - 1 : h.to, e.shiftKey ? S.pat : null); emit('cursor'); }
    return;
  }
  letGo();
};
cv.ondblclick = e => { if (!at(e).head) pickInst(); };
let axis = '', axisAt = 0, side = 0;
cv.onwheel = e => {
  e.preventDefault(); const k = e.deltaMode === 1 ? RH : e.deltaMode === 2 ? cv.clientHeight : 1, dx = e.deltaX * k, dy = e.deltaY * k, t = performance.now();
  if (t - axisAt > 160) { axis = Math.abs(dx) > Math.abs(dy) * 1.5 ? 'x' : 'y'; side = 0; } axisAt = t; // sama ele pysyy samassa suunnassa, vaikka sormi ei kulje suoraan
  if (axis === 'x') { side += dx; const n = Math.trunc(side / (CW * 0.6)); if (n) { side -= n * CW * 0.6; first = clamp(first + n, 0, Math.max(0, S.song.channels - visCh())); } }
  else { if (following()) return; top += dy / RH; limitTop(); }
  S.dirty = true; if (drag || carry) track();
};
function move(n, wrap = true) { const R = curPat().rows; S.row = wrap ? (S.row + n + R) % R : clamp(S.row + n, 0, R - 1); S.dirty = true; emit('cursor'); }

// ---------- leikepöytä ----------
let clip = null;
const area = () => S.sel ? norm(S.sel) : { r0: S.row, r1: S.row, c0: S.ch, c1: S.ch };
function copy() {
  const a = area(), d = curPat().data, w = a.c1 - a.c0 + 1;
  clip = { w, h: a.r1 - a.r0 + 1, rows: [] };
  for (let r = a.r0; r <= a.r1; r++) clip.rows.push(d.slice(cellAt(r, a.c0), cellAt(r, a.c0) + w * F));
}
const clear = () => { const a = area(); editPat(d => { for (let r = a.r0; r <= a.r1; r++) d.fill(0, cellAt(r, a.c0), cellAt(r, a.c1) + F); }); };
function paste() {
  if (!clip) return toast(fi('Leikepöytä on tyhjä'));
  editPat((d, p) => clip.rows.forEach((row, i) => { if (S.row + i < p.rows) d.set(row.subarray(0, Math.min(clip.w, STRIDE - S.ch) * F), cellAt(S.row + i, S.ch)); }));
  move(clip.h * 1 % curPat().rows);
}
export const selArea = () => S.sel && norm(S.sel);
export function transpose(n) {
  const a = area();
  editPat(d => { for (let r = a.r0; r <= a.r1; r++) for (let c = a.c0; c <= a.c1; c++) { const o = cellAt(r, c); if (d[o] && d[o] !== OFF) d[o] = clamp(d[o] + n, 1, 96); } });
}

// ---------- näppäimistö ----------
const held = new Map();
export function noteKey(e) { // soitto toimii kaikissa näkymissä; palauttaa nuotin
  const k = KEYS[e.code]; if (k == null) return 0;
  const n = clamp(S.oct * 12 + k + 1, 1, 96);
  if (!held.has(e.code)) { held.set(e.code, n); post({ t: 'on', key: e.code, note: n, inst: S.inst }); }
  return n;
}
addEventListener('keyup', e => { if (held.delete(e.code)) post({ t: 'off', key: e.code }); });
addEventListener('blur', () => { for (const k of held.keys()) post({ t: 'off', key: k }); held.clear(); });

const step = () => { if (!following()) move(S.step); };
const write = fn => editPat(d => { fn(d, cellAt(S.row, S.ch)); });
// ---------- näppäintoiminnot (keys.js sitoo ne näppäimiin) ----------
function nav(dr, dc, sh = false) {
  if (sh && S.sel) { S.row = S.sel.b.r; S.ch = S.sel.b.c; } const from = { r: S.row, c: S.ch };
  if (sh) S.sel ??= { a: from, b: from }; else S.sel = null;
  if (dr) move(dr, Math.abs(dr) === 1 && !sh);
  if (dc) {
    if (sh) S.ch = clamp(S.ch + dc, 0, S.song.channels - 1);
    else { S.col += dc; if (S.col < 0) { S.col = 7; S.ch--; } if (S.col > 7) { S.col = 0; S.ch++; } S.ch = (S.ch + S.song.channels) % S.song.channels; }
  }
  if (sh) S.sel = { a: S.sel.a, b: { r: S.row, c: S.ch } };
  S.dirty = true; emit('cursor');
}
const cur = () => ({ r: S.row, c: S.ch }), rows = () => curPat().rows;
const trackSel = () => ({ a: { r: 0, c: S.ch }, b: { r: rows() - 1, c: S.ch } }), whole = () => ({ a: { r: 0, c: 0 }, b: { r: rows() - 1, c: S.song.channels - 1 } });
const using = (sel, f) => { const keep = S.sel; S.sel = sel; f(); S.sel = keep; S.dirty = true; };
const pasteAt = (r, c) => { const keep = [S.row, S.ch]; S.row = r; S.ch = c; paste(); [S.row, S.ch] = keep; S.dirty = true; emit('cursor'); };
const shiftRows = (c0, c1, from, up) => editPat(d => {
  const R = rows();
  for (let c = c0; c <= c1; c++) {
    if (up) for (let r = from; r < R; r++) for (let j = 0; j < F; j++) d[cellAt(r, c) + j] = r + 1 < R ? d[cellAt(r + 1, c) + j] : 0;
    else for (let r = R - 1; r >= from; r--) for (let j = 0; j < F; j++) d[cellAt(r, c) + j] = r > from ? d[cellAt(r - 1, c) + j] : 0;
  }
});
const cellEdit = f => { if (!S.edit) return; write(f); step(); };
export const patternActions = {
  up: () => nav(-1, 0), down: () => nav(1, 0), left: () => nav(0, -1), right: () => nav(0, 1),
  pageUp: () => nav(-16, 0), pageDown: () => nav(16, 0), top: () => nav(-S.row, 0), bottom: () => nav(rows() - 1 - S.row, 0),
  selUp: () => nav(-1, 0, true), selDown: () => nav(1, 0, true), selLeft: () => nav(0, -1, true), selRight: () => nav(0, 1, true),
  nextCh: () => { S.ch = (S.ch + 1) % S.song.channels; S.col = 0; S.dirty = true; emit('cursor'); },
  prevCh: () => { S.ch = (S.ch - 1 + S.song.channels) % S.song.channels; S.col = 0; S.dirty = true; emit('cursor'); },
  ...Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`jump${i}`, () => { S.row = Math.min(i * 16, rows() - 1); S.dirty = true; emit('cursor'); }])),
  ...Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`ch${i}`, () => { if (i >= S.song.channels) return; S.ch = i; S.col = 0; S.dirty = true; emit('cursor'); }])),
  selChannel: () => { const a = S.sel && norm(S.sel), col = a && a.c0 === a.c1 && a.r0 === 0 && a.r1 === rows() - 1; S.sel = col ? whole() : trackSel(); S.dirty = true; },
  markBegin: () => { S.sel = { a: cur(), b: S.sel?.b ?? cur() }; S.dirty = true; },
  markEnd: () => { S.sel = { a: S.sel?.a ?? cur(), b: cur() }; S.dirty = true; },
  selClear: () => { S.sel = null; S.dirty = true; },
  copy: () => { copy(); toast(fi('Kopioitu')); }, cut: () => { copy(); clear(); }, paste: () => paste(),
  copyTrack: () => using(trackSel(), () => { copy(); toast(fi('Kopioitu')); }), cutTrack: () => using(trackSel(), () => { copy(); clear(); }), pasteTrack: () => pasteAt(0, S.ch),
  copyPat: () => using(whole(), () => { copy(); toast(fi('Kopioitu')); }), cutPat: () => using(whole(), () => { copy(); clear(); }), pastePat: () => pasteAt(0, 0),
  transUp: () => transpose(1), transDown: () => transpose(-1), transOctUp: () => transpose(12), transOctDown: () => transpose(-12),
  transTrackUp: () => using(trackSel(), () => transpose(1)), transTrackDown: () => using(trackSel(), () => transpose(-1)),
  transPatUp: () => using(whole(), () => transpose(1)), transPatDown: () => using(whole(), () => transpose(-1)),
  chLeft: () => moveChannel(S.ch, S.ch - 1), chRight: () => moveChannel(S.ch, S.ch + 1),
  noteOff: e => {
    if (S.col !== 0 && S.edit) return false; // heksakentässä numero on numero
    if (S.edit && !e.repeat) { write((d, o) => { d[o] = OFF; d[o + 1] = 0; }); step(); }
  },
  clear: () => {
    if (S.sel) return clear();
    cellEdit((d, o) => { if (S.col === 0) d[o] = d[o + 1] = 0; else if (S.col < 3) d[o + 1] = 0; else if (S.col < 5) d[o + 2] = 0; else d[o + 3] = d[o + 4] = 0; });
  },
  clearCell: () => cellEdit((d, o) => { for (let j = 0; j < F; j++) d[o + j] = 0; }),
  clearVolFx: () => cellEdit((d, o) => { d[o + 2] = d[o + 3] = d[o + 4] = 0; }),
  clearFx: () => cellEdit((d, o) => { d[o + 3] = d[o + 4] = 0; }),
  insRow: () => { if (S.edit) shiftRows(S.ch, S.ch, S.row, false); },
  delRow: () => { if (S.edit) shiftRows(S.ch, S.ch, S.row, true); },
  insRowAll: () => { if (S.edit) shiftRows(0, S.song.channels - 1, S.row, false); },
  delRowAll: () => { if (S.edit) shiftRows(0, S.song.channels - 1, S.row, true); },
  delPrev: () => { if (!S.edit || S.row === 0) return; S.row--; shiftRows(S.ch, S.ch, S.row, true); S.dirty = true; emit('cursor'); },
};

// nuotit ja heksaluvut: ne eivät ole sidottavia toimintoja vaan kirjoittamista
export function typeKey(e) {
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const k = e.key, done = () => { e.preventDefault(); return true; };
  if (S.col === 0 || !S.edit) {
    if (e.repeat && KEYS[e.code] != null) return done();
    const n = noteKey(e);
    if (n) { if (S.edit) { write((d, o) => { d[o] = n; d[o + 1] = S.inst; }); step(); } return done(); }
    return false;
  }
  if (k.length !== 1) return false;
  const h = /^[0-9a-f]$/i.test(k) ? parseInt(k, 16) : -1, K = k.toUpperCase();
  const put = (off, c) => { write((d, o) => { const hi = (S.col === c); d[o + off] = hi ? (h << 4) | (d[o + off] & 15) : (d[o + off] & 240) | h; }); if (S.col === c) { S.col++; } else { S.col = c === 6 ? 5 : c; step(); } };
  if (S.col < 3) { if (h >= 0) { if (S.col === 1 && h > 7) return done(); put(1, 1); } }
  else if (S.col === 3) {
    const v = Object.entries(VC).find(([, x]) => x === K);
    if (h >= 0 && h <= 4 && k <= '9') write((d, o) => { const lo = d[o + 2] >= 0x10 && d[o + 2] <= 0x50 ? d[o + 2] & 15 : 0; d[o + 2] = Math.min(0x50, 0x10 + h * 16 + lo); });
    else if (v) write((d, o) => { d[o + 2] = v[0] << 4 | (d[o + 2] >= 0x60 ? d[o + 2] & 15 : 0); });
    else return done();
    S.col = 4;
  } else if (S.col === 4) { if (h >= 0) { write((d, o) => { const x = d[o + 2] || 0x10; d[o + 2] = x >= 0x50 && x < 0x60 ? 0x50 : (x & 240) | h; }); S.col = 3; step(); } }
  else if (S.col === 5) { if (FX[K]) { write((d, o) => { d[o + 3] = parseInt(K, 36); }); S.col = 6; } }
  else if (h >= 0) put(4, 6);
  S.dirty = true; emit('cursor');
  return done();
}
on('pattern', () => { S.row = Math.min(S.row, curPat().rows - 1); });
