// Demobiisi: kaikki samplet syntetisoidaan lennossa
import { STRIDE, F } from './engine.js';
import { newSong, newInst, newPattern } from './formats.js';
import { fi } from './i18n.js';

const SR = 44100, C4 = 261.63;
const gen = (sec, fn) => Float32Array.from({ length: sec * SR | 0 }, (_, i) => fn(i / SR, i));
const noise = (s => () => (s = s * 16807 % 2147483647) / 1073741823.5 - 1)(4711);
const cyc = (n, fn) => Float32Array.from({ length: n }, (_, i) => fn(i / n));
const looped = (name, L, hz, env, vol, fade = 0) => { const i = newInst(name, L, null, hz * L.length); i.loop = 1; i.vol = vol; i.env = env; i.fade = fade; return i; };
const env = (...p) => ({ p, sus: p.length - 2, ls: null, le: null });

// Matala bassojyrinä, C-4 soi C1:nä (33 Hz). Kaikki osaäänet mahtuvat looppiin tasan, joten saumaa ei ole.
function rumble() {
  const sr = 11025, n = sr * 4, x = new Float32Array(n), w = 2 * Math.PI / n; let seed = 99; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const add = (cycles, a, ph) => { for (let i = 0; i < n; i++) x[i] += a * Math.sin(w * cycles * i + ph); };
  for (let h = 1; h <= 9; h++) for (const d of [-1, 0, 1]) add(131 * h + d * Math.min(h, 3), (h === 1 ? 1 : 0.85 / h ** 0.8) * (d ? 0.4 : 0.75), rnd() * 6.28);   // kolme lähes samaa säveltä huojuu keskenään
  for (let k = 0; k < 70; k++) { const f = 24 + rnd() ** 1.4 * 110; add(Math.round(f * 4), 0.13, rnd() * 6.28); }                                        // epäsäännöllinen murina
  for (let i = 0; i < n; i++) x[i] = Math.tanh(x[i] * (0.62 + 0.16 * Math.sin(w * 2 * i) + 0.09 * Math.sin(w * 5 * i + 1)));                                 // hidas kumpuilu ja lämmin särö
  let m = 0; for (const v of x) m = Math.max(m, Math.abs(v));
  const i = newInst(fi('bassojyrinä'), x.map(v => v / m * 0.95), null, sr); i.loop = 1; i.vol = 52; i.adsr = { a: 5, d: 0, s: 64, r: 25 }; i.env = { p: [[0, 0], [5, 64], [30, 0]], sus: 1, ls: null, le: null }; return i;
}

export function demoSong() {
  const s = newSong(); s.title = fi('Saariston yö'); s.bpm = 124; s.channels = 8;
  let ph = 0, lp = 0, hp = 0;
  const kick = newInst(fi('basari'), gen(0.32, t => { ph += (46 + 190 * Math.exp(-t * 38)) / SR; return Math.sin(ph * 2 * Math.PI) * Math.exp(-t * 9) * Math.min(1, (0.32 - t) * 60); }));
  const snare = newInst(fi('virveli'), gen(0.22, t => { const n = noise(); lp += (n - lp) * 0.6; return (lp * 0.75 * Math.exp(-t * 19) + Math.sin(t * 2 * Math.PI * 190) * 0.5 * Math.exp(-t * 28)); })); snare.vol = 52;
  const hat = newInst(fi('haitsu'), gen(0.07, t => { const n = noise(); hp = 0.2 * hp + n - (hat0.p || 0); hat0.p = n; return hp * 0.4 * Math.exp(-t * 60); })); hat.vol = 34; hat.pan = 150;
  const open = newInst(fi('avohaitsu'), gen(0.28, t => { const n = noise(), x = n - (hat0.p || 0); hat0.p = n; return x * 0.35 * Math.exp(-t * 14); })); open.vol = 30; open.pan = 110;
  const bass = looped(fi('basso'), cyc(168, x => { let y = 0; for (let k = 1; k < 9; k++) y += Math.sin(2 * Math.PI * k * x) / k * Math.exp(-k * 0.22); return y * 0.6; }), C4, env([0, 64], [12, 40], [16, 0]), 58);
  const chip = looped(fi('pulssi'), cyc(96, x => x < 0.25 ? 0.55 : -0.18), C4, env([0, 64], [4, 34], [22, 12], [30, 0]), 26); chip.pan = 84;
  const lead = looped(fi('liidi'), cyc(168, x => { let y = 0; for (let k = 1; k < 16; k += 2) y += Math.sin(2 * Math.PI * k * x) / k * Math.exp(-k * 0.08); return y * 0.6; }), C4, env([0, 0], [1, 64], [10, 46], [34, 0]), 34); lead.pan = 160;
  const N = 168 * 64, padW = cyc(N, x => { let y = 0; for (const [m, a] of [[64, 1], [63, 0.8], [65, 0.8], [128, 0.4], [127, 0.3], [192, 0.2], [193, 0.15]]) y += Math.sin(2 * Math.PI * m * x + m) * a; return y * 0.22; });
  const pad = looped(fi('matto'), padW, C4 / 64, env([0, 0], [24, 64], [60, 0]), 30); pad.pan = 128;
  [null, kick, snare, hat, open, bass, chip, lead, pad].forEach((x, i) => { s.insts[i] = x; });

  s.insts[9] = rumble();

  const Cn = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const note = t => Cn[t[0]] + (t[1] === '#' ? 1 : 0) + 12 * +t.at(-1) + 1;
  const put = (p, r, c, n, i, v = 0, fx = 0, a = 0) => p.data.set([typeof n === 'string' ? note(n) : n, i, v ? 0x10 + v : 0, fx, a], (r * STRIDE + c) * F);
  const chords = [['A-2', 0x37, 'A-3'], ['F-2', 0x47, 'F-3'], ['C-3', 0x47, 'C-4'], ['G-2', 0x47, 'G-3']];
  const mel = ['A-4:0 C-5:4 B-4:6 A-4:8 E-4:12', 'F-4:0 A-4:4 G-4:6 F-4:8 C-5:12', 'E-4:0 G-4:4 C-5:6 D-5:8 E-5:12', 'D-5:0 B-4:4 G-4:8 A-4:11 B-4:14'];
  const make = ({ drums, bs, arp, ld, pd }) => {
    const p = newPattern(64);
    chords.forEach(([root, tri, hi], b) => {
      const o = b * 16, n = note(root);
      if (pd) { const k = tri === 0x37 ? 3 : 4; put(p, o, 6, n + 12, 8); put(p, o, 7, n + 12 + k, 8, 24); }
      for (let r = 0; r < 16; r++) {
        if (drums) {
          if (r % 4 === 0) put(p, o + r, 0, 49, 1);
          if (drums > 1 && r % 8 === 4) put(p, o + r, 1, 49, 2);
          if (drums > 1 && b === 3 && r > 12) put(p, o + r, 1, 49, 2, 18 + (r - 12) * 10);
          if (r % 4 === 2) put(p, o + r, 2, 49, 4); else put(p, o + r, 2, 49, 3, r % 2 ? 14 : 28);
        }
        if (bs && r % 4) put(p, o + r, 3, r % 8 === 7 ? n + 12 : n, 5, r % 4 === 2 ? 58 : 36);
        if (arp && [0, 3, 6, 8, 11, 14].includes(r)) put(p, o + r, 4, note(hi) + (r > 7 ? 12 : 0), 6, 0, 0, tri);
        else if (arp && p.data[((o + r - 1) * STRIDE + 4) * F + 4] && r) put(p, o + r, 4, 0, 0, 0, 0, tri);
      }
      if (ld) for (const x of mel[b].split(' ')) { const [m, r] = x.split(':'); put(p, o + +r, 5, m, 7, 0, 4, 0x53); if (+r + 2 < 16 && !p.data[((o + +r + 2) * STRIDE + 5) * F]) put(p, o + +r + 2, 5, 0, 0, 0, 4, 0x64); }
    });
    return p;
  };
  s.patterns = [make({ arp: 1, pd: 1 }), make({ drums: 1, bs: 1, arp: 1, pd: 1 }), make({ drums: 2, bs: 1, arp: 1, pd: 1, ld: 1 }), make({ drums: 2, bs: 1, pd: 1, ld: 1 })];
  s.order = [0, 1, 2, 2, 3, 2];
  s.restart = 1;
  return s;
}
const hat0 = {};
