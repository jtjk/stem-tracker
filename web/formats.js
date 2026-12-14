// Tiedostomuodot: WAV, MOD, XM ja oma .stk
import { STRIDE, F, OFF } from './engine.js';
import { fi } from './i18n.js';

export const newPattern = (rows = 64) => ({ rows, data: new Uint8Array(rows * STRIDE * F) });
export const newSong = () => ({
  title: 'nimeton', channels: 8, bpm: 125, speed: 6, amiga: false, chPan: null, restart: 0,
  order: [0], patterns: [newPattern()], insts: Array(129).fill(null),
});
export const newInst = (name, L, R = null, rate = 44100) =>
  ({ name, L, R, rate, vol: 64, pan: 128, loop: 0, ls: 0, le: L.length, env: null, fade: 0 });

// ---------- WAV ----------
export function wavEncode(L, R, sr) {
  const ch = R ? 2 : 1, n = L.length, b = new ArrayBuffer(44 + n * ch * 2), d = new DataView(b), o = new Int16Array(b, 44);
  const str = (p, s) => [...s].forEach((c, i) => d.setUint8(p + i, c.charCodeAt(0)));
  str(0, 'RIFF'); d.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true);
  d.setUint16(22, ch, true); d.setUint32(24, sr, true); d.setUint32(28, sr * ch * 2, true); d.setUint16(32, ch * 2, true); d.setUint16(34, 16, true);
  str(36, 'data'); d.setUint32(40, n * ch * 2, true);
  const q = x => Math.max(-32768, Math.min(32767, Math.round(x * 32767)));
  if (R) for (let i = 0; i < n; i++) { o[2 * i] = q(L[i]); o[2 * i + 1] = q(R[i]); }
  else for (let i = 0; i < n; i++) o[i] = q(L[i]);
  return b;
}

// ---------- STK ----------
export function stkEncode(song) {
  const chunks = [], put = u8 => { chunks.push(u8); return u8.length; };
  const pcm = A => {
    let g = 1; for (const x of A) if (Math.abs(x) > g) g = Math.abs(x);
    const o = new Int16Array(A.length); for (let i = 0; i < A.length; i++) o[i] = Math.round(A[i] / g * 32767);
    return { n: put(new Uint8Array(o.buffer)), g };
  };
  const head = {
    ...song,
    patterns: song.patterns.map(p => ({ rows: p.rows, n: put(p.data) })),
    insts: song.insts.map(i => i && { ...i, L: pcm(i.L), R: i.R && pcm(i.R) }),
  };
  const j = new TextEncoder().encode(JSON.stringify(head));
  return new Blob(['STK1', new Uint32Array([j.length]), j, ...chunks]);
}
export function stkDecode(buf) {
  const d = new DataView(buf), jl = d.getUint32(4, true), s = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, jl)));
  let at = 8 + jl;
  const take = n => buf.slice(at, at += n);
  const pcm = ({ n, g }) => Float32Array.from(new Int16Array(take(n)), x => x / 32767 * g);
  for (const p of s.patterns) { p.data = new Uint8Array(take(p.n)); delete p.n; }
  for (const i of s.insts) if (i) { i.L = pcm(i.L); i.R = i.R && pcm(i.R); }
  return s;
}

const text = (u, o, n) => String.fromCharCode(...u.subarray(o, o + n)).replace(/\0.*$/s, '').replace(/[^\x20-\x7e]/g, ' ').trimEnd();

// ---------- MOD ----------
export function modDecode(buf) {
  const u = new Uint8Array(buf), d = new DataView(buf), tag = text(u, 1080, 4);
  const ch = /^(M.K.|M!K!|FLT4|4CHN)$/.test(tag) ? 4 : /^(\d+)CHN?$/.test(tag) ? parseInt(tag) : /^\d\dCH$/.test(tag) ? parseInt(tag) : /^(OCTA|CD81|FLT8)$/.test(tag) ? 8 : 0;
  if (!ch || ch > STRIDE) throw Error(fi('Tuntematon MOD-tyyppi: ') + tag);
  const s = newSong();
  s.title = text(u, 0, 20) || 'mod'; s.channels = ch; s.amiga = true;
  s.chPan = Array.from({ length: STRIDE }, (_, i) => [1, 2].includes(i % 4) ? 192 : 64);
  const len = u[950], all = [...u.subarray(952, 1080)];
  s.order = all.slice(0, len);
  const np = Math.max(...all) + 1;
  let o = 1084;
  s.patterns = Array.from({ length: np }, () => {
    const p = newPattern(64);
    for (let r = 0; r < 64; r++) for (let c = 0; c < ch; c++, o += 4) {
      const per = (u[o] & 15) << 8 | u[o + 1], q = (r * STRIDE + c) * F;
      p.data.set([per ? Math.max(1, Math.min(96, Math.round(48 + 12 * Math.log2(428 / per)) + 1)) : 0, (u[o] & 240) | u[o + 2] >> 4, 0, u[o + 2] & 15, u[o + 3]], q);
    }
    return p;
  });
  for (let i = 0; i < 31; i++) {
    const h = 20 + i * 30, n = d.getUint16(h + 22) * 2;
    if (n > 2) {
      const L = Float32Array.from(new Int8Array(buf.slice(o, o + n)), x => x / 128), ft = (u[h + 24] & 15) << 28 >> 28;
      if (L.length) {
        const a = newInst(text(u, h, 22), L, null, 8363 * 2 ** (ft / 96)), ls = d.getUint16(h + 26) * 2, ll = d.getUint16(h + 28) * 2;
        a.vol = Math.min(64, u[h + 25]);
        if (ll > 2 && ls < L.length) { a.loop = 1; a.ls = ls; a.le = Math.min(L.length, ls + ll); }
        s.insts[i + 1] = a;
      }
    }
    o += n;
  }
  return s;
}

// ---------- XM ----------
export function xmDecode(buf) {
  const u = new Uint8Array(buf), d = new DataView(buf), u16 = o => d.getUint16(o, true), u32 = o => d.getUint32(o, true);
  if (text(u, 0, 15) !== 'Extended Module') throw Error(fi('Ei ole XM-tiedosto'));
  const s = newSong(), hs = u32(60), ni = u16(72);
  s.title = text(u, 17, 20) || 'xm'; s.restart = u16(66); s.channels = Math.min(STRIDE, u16(68)); const ch = u16(68), np = u16(70);
  s.amiga = !(u16(74) & 1); s.speed = u16(76) || 6; s.bpm = u16(78) || 125; s.order = [...u.subarray(80, 80 + u16(64))];
  let o = 60 + hs;
  s.patterns = [];
  for (let i = 0; i < np; i++) {
    const hl = u32(o), rows = u16(o + 5) || 64, size = u16(o + 7), p = newPattern(rows);
    o += hl;
    const end = o + size;
    if (size) for (let r = 0; r < rows; r++) for (let c = 0; c < ch; c++) {
      const f = u[o] & 128 ? u[o++] : 31, cell = [0, 0, 0, 0, 0];
      for (let k = 0; k < 5; k++) if (f >> k & 1) cell[k] = u[o++];
      if (c < STRIDE) p.data.set(cell, (r * STRIDE + c) * F);
    }
    o = end; s.patterns.push(p);
  }
  for (const x of s.order) while (s.patterns.length <= x) s.patterns.push(newPattern());
  const extra = [];       // monisampleiset instrumentit: lisäsamplet omiin paikkoihinsa, nuotit ohjataan sinne
  const remap = {};
  for (let i = 1; i <= ni; i++) {
    const iname = text(u, o + 4, 22), ns = u16(o + 27), at = o;
    o += u32(o);
    if (!ns) continue;
    const sh = u32(at + 29) || 40, heads = [];
    for (let k = 0; k < ns; k++, o += sh) heads.push(o);
    let env = null;
    if (u[at + 233] & 1 && u[at + 225] > 0) {
      const t = u[at + 233], n = u[at + 225];
      env = { p: Array.from({ length: n }, (_, k) => [u16(at + 129 + k * 4), u16(at + 131 + k * 4)]), sus: t & 2 ? Math.min(n - 1, u[at + 227]) : null, ls: t & 4 ? Math.min(n - 1, u[at + 228]) : null, le: t & 4 ? Math.min(n - 1, u[at + 229]) : null };
    }
    const smp = heads.map(h => {
      const len = u32(h), t = u[h + 14], w = t & 16 ? 2 : 1, n = len / w | 0, L = new Float32Array(n);
      let acc = 0;
      if (w === 2) for (let k = 0; k < n; k++) { acc = (acc + d.getInt16(o + k * 2, true)) << 16 >> 16; L[k] = acc / 32768; }
      else for (let k = 0; k < n; k++) { acc = (acc + d.getInt8(o + k)) << 24 >> 24; L[k] = acc / 128; }
      o += len;
      if (!n) return null;
      const a = newInst(text(u, h + 18, 22) || iname, L, null, 8363 * 2 ** ((d.getInt8(h + 16) + d.getInt8(h + 13) / 128) / 12));
      a.vol = Math.min(64, u[h + 12]); a.pan = u[h + 15]; a.loop = t & 3; a.ls = Math.min(n, u32(h + 4) / w | 0); a.le = Math.min(n, a.ls + (u32(h + 8) / w | 0));
      if (a.loop === 3) a.loop = 2;
      if (a.le - a.ls < 2) { a.loop = 0; a.ls = 0; a.le = n; }
      a.env = env && structuredClone(env); a.fade = u16(at + 239);
      return a;
    });
    const map = u.subarray(at + 33, at + 129), first = smp.findIndex(Boolean);
    if (first < 0) continue;
    s.insts[i] = smp[first];
    const slots = { [first]: i };
    smp.forEach((a, k) => { if (a && k !== first && map.includes(k)) { extra.push(a); slots[k] = -extra.length; } });
    remap[i] = { map, slots };
  }
  let free = ni + 1; const where = extra.map(a => { while (free < 128 && s.insts[free]) free++; if (free > 127) return 0; s.insts[free] = a; return free++; });
  if (extra.length) for (const p of s.patterns) for (let r = 0; r < p.rows; r++) for (let c = 0; c < s.channels; c++) {
    const q = (r * STRIDE + c) * F, n = p.data[q], ins = p.data[q + 1];
    const m = n && n !== OFF && ins && remap[ins]; if (!m) continue;
    const t = m.slots[m.map[n - 1]]; if (t) p.data[q + 1] = t > 0 ? t : where[-t - 1] || ins;
  }
  return s;
}
