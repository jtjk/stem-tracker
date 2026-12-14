// Trackerin äänimoottori. Ei riippuvuuksia: sama luokka pyörii AudioWorkletissa ja offline-renderöinnissä.
// Semantiikka seuraa FastTracker II:ta: rivi = speed × tick, tick = 2.5/BPM s.
export const STRIDE = 32, F = 5, OFF = 97;   // pattern-solu: nuotti, instrumentti, vol-sarake, efekti, parametri
const PREVIEW = 8, SCOPE = 512;

// Kuvioinstrumentti (inst.slices): valkoiset koskettimet C D E… soittavat kukin oman pätkänsä alkuperäisellä korkeudella
const WHITE = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
export const KEYNOTE = [0, 2, 4, 5, 7, 9, 11];

const newVoice = () => ({
  on: false, inst: null, L: null, R: null, pos: 0, dir: 1, step: 0, loop: 0, ls: 0, le: 0, end: 0,
  n: 48, target: 48, arp: 0, bend: 0, trem: 0, vol: 64, pan: 128, env: 0, held: false, fade: 1,
  gl: 0, gr: 0, tl: 0, tr: 0, ghost: null, instNo: 0, mute: false,
  fx: 0, p: 0, vc: 0, dly: null, mem: new Uint8Array(40), vibS: 0, vibD: 0, vibP: 0, treS: 0, treD: 0, treP: 0,
  loopRow: 0, loopN: 0, rt: 0, key: null, scope: new Float32Array(SCOPE), sp: 0,
});

export class Engine {
  constructor(sr) {
    this.sr = sr;
    this.song = null;
    this.v = Array.from({ length: STRIDE + PREVIEW }, newVoice);
    this.mode = null; this.ord = 0; this.row = 0; this.pat = 0;
    this.tick = 0; this.left = 0; this.bpm = 125; this.speed = 6; this.gvol = 64;
    this.amp = 0.5; this.interp = 2; this.repeat = 0; this.inRepeat = false;
    this.frame = 0; this.events = []; this.ended = false; this.age = 0;
  }

  setSong(s) {
    this.stop(); this.song = s; this.bpm = s.bpm; this.speed = s.speed; this.gvol = 64;
    for (const v of this.v) { v.on = false; v.ghost = null; v.inst = null; }
  }

  play(mode, ord, row, pat) {
    this.stop();
    const s = this.song;
    this.mode = mode; this.ord = ord; this.row = row;
    this.pat = mode === 'song' ? s.order[ord] : pat;
    if (mode === 'pattern' || ord + row === 0) { this.bpm = s.bpm; this.speed = s.speed; this.gvol = 64; }
    this.tick = 0; this.left = 0; this.repeat = 0; this.inRepeat = false; this.brk = this.jmp = null; this.ended = false;
    for (let c = 0; c < STRIDE; c++) {
      const v = this.v[c];
      v.mem.fill(0); v.vibS = v.vibD = v.treS = v.treD = 0; v.loopRow = v.loopN = 0; v.vol = 64; v.inst = null; v.instNo = 0;
      v.pan = s.chPan ? s.chPan[c] : 128;
    }
  }
  stop() {
    this.mode = null;
    for (const v of this.v) { this.kill(v); v.fx = v.p = v.vc = 0; v.arp = v.bend = v.trem = 0; v.dly = null; }
  }
  kill(v) { if (v.on) this.toGhost(v); v.on = false; }
  toGhost(v) {
    if (!v.on || v.gl + v.gr < 1e-4) return;
    const { L, R, pos, dir, step, loop, ls, le, end, gl, gr, k } = v;
    v.ghost = { k, on: true, L, R, pos, dir, step, loop, ls, le, end, gl, gr, tl: 0, tr: 0 };
  }

  // --- esikuuntelu (näppäimistö, sample-editori) ---
  noteOn(key, note, instNo, vol = 64, range = null) {
    const inst = this.song?.insts[instNo];
    if (!inst) return;
    const pv = this.v.slice(STRIDE);
    const v = pv.find(x => x.key === key && x.on) || pv.find(x => !x.on) || pv.reduce((a, b) => a.age < b.age ? a : b);
    v.key = key; v.age = ++this.age; v.inst = inst; v.instNo = instNo; v.fx = v.vc = 0; v.arp = v.bend = v.trem = 0;
    this.start(v, note - 1, range?.start || 0);
    v.vol = vol * inst.vol / 64; v.pan = inst.pan;
    if (range) { v.pos = range.start; v.on = true; v.loop = range.loop ? 1 : 0; v.ls = range.start; v.le = range.end; v.end = range.end; }
    this.refresh(v, true);
  }
  noteOff(key) {
    for (const v of this.v.slice(STRIDE)) if (v.on && v.key === key) {
      if (key !== 'range' && !v.inst.env && !v.loop && (v.end - v.from) / v.inst.rate < 1.5) continue; // lyhyet iskut soivat loppuun
      this.release(v);
    }
  }

  // --- äänen peruslogiikka ---
  start(v, n, offset = 0) {
    this.toGhost(v);
    const i = v.inst, sl = i.slices?.[i.keys === 'all' ? n : WHITE[((n % 12) + 12) % 12 | 0]]; // keys 'all': tracker-kopio, jossa joka kosketin on oma tahtinsa
    if (offset >= i.L.length || (i.slices && !sl)) { v.on = false; return; }
    v.note = n;
    v.k = i.soft || 0.012; v.soft = !!i.soft; if (i.soft) v.gl = v.gr = 0; // soft: uusi pätkä nousee samaa tahtia kuin edellinen häipyy, jolloin sauma ei naksahda
    v.L = i.L; v.R = i.R || i.L; v.pos = offset; v.dir = 1; v.n = v.target = n;
    v.loop = i.le - i.ls > 1 ? i.loop : 0; v.ls = i.ls; v.le = i.le; v.end = i.L.length; v.from = sl ? sl.s : 0;
    if (sl) { v.pos = Math.min(sl.le - 1, sl.s + offset); v.n = v.target = 48; v.ls = sl.ls; v.le = v.end = sl.le; }
    v.on = true; v.held = true; v.env = 0; v.fade = 1; v.vibP = v.treP = 0; v.fresh = true;
  }
  release(v) {
    v.held = false;
    if (!v.inst?.env) this.kill(v);
  }
  trig(v, note, ins, vc, fx, p) {
    const s = this.song, porta = fx === 3 || fx === 5 || (vc >> 4) === 15;
    if (ins) {
      v.instNo = ins;
      const i = s.insts[ins];
      if (i && (!porta || !v.on)) v.inst = i;
      if (!i) v.inst = null;
      if (v.inst) { v.vol = v.inst.vol; if (!s.chPan) v.pan = v.inst.pan; v.env = 0; v.fade = 1; v.held = true; }
    }
    if (note === OFF) this.release(v);
    else if (note) {
      if (porta && v.on && !v.inst?.slices) v.target = note - 1;
      else if (v.inst) {
        let off = 0;
        if (fx === 9) { if (p) v.mem[9] = p; off = v.mem[9] * 256; }
        if (fx === 35) { const i = v.inst, s = i.slices?.[i.keys === 'all' ? note - 1 : WHITE[(note - 1) % 12]]; off = Math.round(p / 256 * (s ? s.len ?? s.le - s.s : i.L.length)); } // Zxx: kohta xx/256 pätkästä
        if (!this.glue(v, note, off)) this.start(v, note - 1, off);
      } else this.kill(v);
    }
  }
  // Pilkottu tahti: jos merkintä jatkaa täsmälleen siitä, missä ääni on, soitto jatkuu saumatta eikä ala uudelleen
  glue(v, note, off) {
    const i = v.inst, s = i.keys === 'all' && v.on && v.L === i.L && i.slices[note - 1]; if (!s || !v.soft || Math.abs(s.s + off - v.pos) > 3 || v.n !== 48) return false;
    v.note = note - 1; v.ls = s.ls; v.le = v.end = s.le; v.from = s.s; return true;
  }
  // Liu'utus: Amiga-periodeina tai lineaarisesti (1 yksikkö = 1/16 puolisävelaskelta)
  bent(n, amt) {
    if (!this.song.amiga) return n + amt / 16;
    const per = Math.max(14, 428 * 2 ** ((48 - n) / 12) - amt);
    return 48 + 12 * Math.log2(428 / per);
  }
  slide(v, amt) { v.n = Math.max(0, Math.min(119, this.bent(v.n, amt))); }
  porta(v) {
    const sp = v.mem[3];
    if (v.n < v.target) v.n = Math.min(v.target, this.bent(v.n, sp));
    else if (v.n > v.target) v.n = Math.max(v.target, this.bent(v.n, -sp));
  }
  volsl(v, p) { const up = p >> 4; v.vol = Math.max(0, Math.min(64, v.vol + (up ? up : -(p & 15)))); }
  vib(v) { v.bend = this.bent(v.n, Math.sin(v.vibP / 32 * Math.PI) * v.vibD * 2) - v.n; v.vibP = (v.vibP + v.vibS) & 63; }

  readRow() {
    const s = this.song, pat = s.patterns[this.pat];
    if (!pat) return;
    if (this.row >= pat.rows) this.row = 0;
    this.events.push({ t: this.frame, ord: this.ord, pat: this.pat, row: this.row });
    for (let c = 0; c < s.channels; c++) {
      const v = this.v[c], o = (this.row * STRIDE + c) * F, d = pat.data;
      const note = d[o], ins = d[o + 1], vc = d[o + 2], fx = d[o + 3], p = d[o + 4];
      v.fx = fx; v.p = p; v.vc = vc; v.arp = v.bend = v.trem = 0; v.dly = null;
      if (fx === 14 && p >> 4 === 13 && p & 15) v.dly = [note, ins, vc];
      else { this.trig(v, note, ins, vc, fx, p); this.volCol0(v, vc); }
      this.fx0(v, fx, p, c);
    }
  }
  volCol0(v, vc) {
    const x = vc & 15;
    if (vc >= 0x10 && vc <= 0x50) v.vol = vc - 0x10;
    else switch (vc >> 4) {
      case 8: v.vol = Math.max(0, v.vol - x); break;
      case 9: v.vol = Math.min(64, v.vol + x); break;
      case 10: if (x) v.vibS = x; break;
      case 11: if (x) v.vibD = x; break;
      case 12: v.pan = x * 17; break;
      case 15: if (x) v.mem[3] = x * 16; break;
    }
  }
  fx0(v, fx, p, c) {
    const m = v.mem, hi = p >> 4, lo = p & 15;
    switch (fx) {
      case 1: case 2: case 3: if (p) m[fx] = p; break;
      case 4: if (hi) v.vibS = hi; if (lo) v.vibD = lo; break;
      case 5: case 6: case 10: if (p) m[10] = p; break;
      case 7: if (hi) v.treS = hi; if (lo) v.treD = lo; break;
      case 8: v.pan = p; break;
      case 11: this.jmp = p; break;
      case 12: v.vol = Math.min(64, p); break;
      case 13: this.brk = hi * 10 + lo; break;
      case 14: switch (hi) {
        case 1: if (lo) m[34] = lo; this.slide(v, m[34]); break;
        case 2: if (lo) m[35] = lo; this.slide(v, -m[35]); break;
        case 6:
          if (!lo) v.loopRow = this.row;
          else if (v.loopN < lo) { v.loopN++; this.loopTo = v.loopRow; }
          else v.loopN = 0;
          break;
        case 8: v.pan = lo * 17; break;
        case 10: if (lo) m[36] = lo; v.vol = Math.min(64, v.vol + m[36]); break;
        case 11: if (lo) m[37] = lo; v.vol = Math.max(0, v.vol - m[37]); break;
        case 12: if (!lo) v.vol = 0; break;
        case 14: this.repeat = lo; break;
      } break;
      case 15: if (p >= 32) this.bpm = p; else if (p) this.speed = p; break;
      case 16: this.gvol = Math.min(64, p); break;
      case 17: if (p) m[17] = p; break;
      case 20: if (!p) this.release(v); break;
      case 21: v.env = p; break;
      case 25: if (p) m[25] = p; break;
      case 27: if (lo) m[27] = (m[27] & 240) | lo; if (hi) m[27] = (m[27] & 15) | (p & 240); break;
      case 33:
        if (hi === 1) this.slide(v, (lo || 0) / 4);
        if (hi === 2) this.slide(v, -(lo || 0) / 4);
        break;
    }
  }
  fxN(v, t) {
    const { fx, p, vc, mem: m } = v, hi = p >> 4, lo = p & 15, x = vc & 15;
    switch (vc >> 4) {
      case 6: v.vol = Math.max(0, v.vol - x); break;
      case 7: v.vol = Math.min(64, v.vol + x); break;
      case 11: this.vib(v); break;
      case 13: v.pan = Math.max(0, v.pan - x); break;
      case 14: v.pan = Math.min(255, v.pan + x); break;
      case 15: this.porta(v); break;
    }
    switch (fx) {
      case 0: if (p) v.arp = [0, hi, lo][t % 3]; break;
      case 1: this.slide(v, m[1]); break;
      case 2: this.slide(v, -m[2]); break;
      case 3: this.porta(v); break;
      case 4: this.vib(v); break;
      case 5: this.porta(v); this.volsl(v, m[10]); break;
      case 6: this.vib(v); this.volsl(v, m[10]); break;
      case 7: v.trem = Math.sin(v.treP / 32 * Math.PI) * v.treD * 4; v.treP = (v.treP + v.treS) & 63; break;
      case 10: this.volsl(v, m[10]); break;
      case 14:
        if (hi === 9 && lo && t % lo === 0 && v.inst) this.start(v, v.inst.slices ? v.note : v.n);
        if (hi === 12 && t === lo) v.vol = 0;
        if (hi === 13 && t === lo && v.dly) { this.trig(v, ...v.dly, 0, 0); this.volCol0(v, v.dly[2]); v.dly = null; }
        break;
      case 17: { const u = m[17] >> 4; this.gvol = Math.max(0, Math.min(64, this.gvol + (u || -(m[17] & 15)))); break; }
      case 20: if (t === p) this.release(v); break;
      case 25: { const u = m[25] >> 4; v.pan = Math.max(0, Math.min(255, v.pan + (u || -(m[25] & 15)))); break; }
      case 27: {
        const n = m[27] & 15, o = m[27] >> 4;
        if (n && ++v.rt >= n) {
          v.rt = 0;
          if (v.inst && v.on) this.start(v, v.inst.slices ? v.note : v.n);
          const a = v.vol;
          v.vol = Math.max(0, Math.min(64, [a, a - 1, a - 2, a - 4, a - 8, a - 16, a * 2 / 3, a / 2, a, a + 1, a + 2, a + 4, a + 8, a + 16, a * 1.5, a * 2][o]));
        }
      }
    }
  }

  nextRow() {
    const s = this.song;
    if (this.loopTo != null) { this.row = this.loopTo; this.loopTo = null; return; }
    const rows = s.patterns[this.pat].rows;
    if (this.jmp == null && this.brk == null && this.row + 1 < rows) { this.row++; return; }
    this.row = this.brk || 0;
    for (let c = 0; c < STRIDE; c++) this.v[c].loopRow = this.v[c].loopN = 0;
    if (this.mode === 'song') {
      const from = this.ord;
      this.ord = this.jmp ?? this.ord + 1;
      if (this.ord >= s.order.length) { this.ord = Math.min(s.restart || 0, s.order.length - 1); this.ended = true; }
      else if (this.ord <= from && this.jmp != null) this.ended = true;
      this.pat = s.order[this.ord];
    }
    this.jmp = this.brk = null;
  }

  doTick() {
    if (this.mode) {
      if (this.tick === 0 && !this.inRepeat) this.readRow();
      else for (let c = 0; c < this.song.channels; c++) this.fxN(this.v[c], this.tick);
    }
    for (const v of this.v) if (v.on) this.refresh(v);
    if (this.mode && ++this.tick >= this.speed) {
      this.tick = 0;
      if (this.repeat > 0) { this.repeat--; this.inRepeat = true; } else { this.inRepeat = false; this.nextRow(); }
    }
  }

  refresh(v) {
    const i = v.inst;
    if (!i) { this.kill(v); return; }
    let e = 1;
    if (i.env) {
      const { p, sus, ls, le } = i.env;
      let k = 0;
      while (k < p.length - 2 && p[k + 1][0] <= v.env) k++;
      const [x0, y0] = p[k], [x1, y1] = p[k + 1] || p[k];
      e = (x1 > x0 ? y0 + (y1 - y0) * Math.min(1, (v.env - x0) / (x1 - x0)) : y1) / 64;
      if (!(v.held && sus != null && v.env >= p[sus][0])) {
        v.env++;
        if (le != null && v.env >= p[le][0]) v.env = p[ls][0];
      }
      if (!v.held) {
        v.fade = Math.max(0, v.fade - (i.fade || 0) / 32768);
        if (v.fade === 0 || (e === 0 && le == null && v.env > p[p.length - 1][0])) { this.kill(v); return; }
      }
    }
    v.step = i.rate * 2 ** ((v.n + v.arp + v.bend - 48) / 12) / this.sr;
    const a = Math.max(0, Math.min(64, v.vol + v.trem)) / 64 * e * v.fade * this.gvol / 64 * (v.mute ? 0 : 1);
    v.tl = a * Math.sqrt((256 - v.pan) / 256); v.tr = a * Math.sqrt(v.pan / 256);
    if (v.fresh) { if (!i.soft) { v.gl = v.tl; v.gr = v.tr; } v.fresh = false; }
  }

  mix(v, oL, oR, from, n, scope) {
    const { L, R, loop, ls, le, step } = v, end = loop ? le : v.end, len = le - ls, hq = this.interp;
    let { pos, dir, gl, gr } = v;
    const { tl, tr } = v, last = end - 1, kk = v.k || 0.012;
    for (let k = from; k < from + n; k++) {
      const i = pos | 0, f = pos - i;
      let a = L[i], b = R === L ? a : R[i];
      if (hq) {
        const i1 = i < last ? i + 1 : loop === 1 ? ls : last;
        if (hq === 1 || i < 1 || i + 2 > last) { a += (L[i1] - a) * f; b = R === L ? a : b + (R[i1] - b) * f; }
        else {
          a = herm(L, i, f); b = R === L ? a : herm(R, i, f);
        }
      }
      gl += (tl - gl) * kk; gr += (tr - gr) * kk;
      a *= gl; b *= gr;
      oL[k] += a; oR[k] += b;
      if (scope) { scope[v.sp] = a + b; v.sp = (v.sp + 1) % SCOPE; }
      pos += step * dir;
      if (loop === 1) { if (pos >= le) pos = ls + (pos - ls) % len; }
      else if (loop === 2) {
        if (dir > 0 && pos >= le) { pos = Math.max(ls, 2 * le - pos - 1e-6); dir = -1; }
        else if (dir < 0 && pos < ls) { pos = Math.min(le - 1e-6, 2 * ls - pos); dir = 1; }
      } else if (pos >= end) { v.on = false; break; }
    }
    v.pos = pos; v.dir = dir; v.gl = gl; v.gr = gr;
    if (tl + tr === 0 && gl + gr < 1e-4 && v.ghost === undefined) v.on = false;
  }

  process(oL, oR) {
    const N = oL.length;
    let at = 0;
    while (at < N) {
      if (this.left <= 0) { if (this.song) this.doTick(); this.left += this.sr * 2.5 / this.bpm; }
      const n = Math.min(N - at, Math.ceil(this.left));
      for (const v of this.v) {
        if (v.on) this.mix(v, oL, oR, at, n, v.scope);
        else for (let k = 0; k < Math.min(n, SCOPE); k++) { v.scope[v.sp] = 0; v.sp = (v.sp + 1) % SCOPE; }
        if (v.ghost) { this.mix(v.ghost, oL, oR, at, n, null); if (!v.ghost.on) v.ghost = null; }
      }
      at += n; this.left -= n; this.frame += n;
    }
    for (let k = 0; k < N; k++) { oL[k] = clip(oL[k] * this.amp); oR[k] = clip(oR[k] * this.amp); }
  }
}
// Lineaarinen 0.75:een asti, siitä pehmeä katto
const clip = x => { const a = Math.abs(x); return a < 0.75 ? x : Math.sign(x) * (0.75 + 0.25 * Math.tanh((a - 0.75) * 4)); };
function herm(S, i, f) {
  const y0 = S[i - 1], y1 = S[i], y2 = S[i + 1], y3 = S[i + 2], c1 = (y2 - y0) / 2, c3 = (y3 - y0) / 2 + 1.5 * (y1 - y2);
  return ((c3 * f + (y0 - 2.5 * y1 + 2 * y2 - y3 / 2)) * f + c1) * f + y1;
}
