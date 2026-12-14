import { Engine, STRIDE } from './engine.js';

class Tracker extends AudioWorkletProcessor {
  constructor() {
    super();
    this.e = new Engine(sampleRate); this.n = 0;
    this.port.onmessage = ({ data: m }) => {
      const e = this.e, s = e.song;
      switch (m.t) {
        case 'song': e.setSong(m.song); break;
        case 'inst': s.insts[m.i] = m.inst;
          for (const v of e.v) if (v.instNo === m.i) {
            if (!m.inst || (v.on && m.inst.L.length !== v.L.length)) e.kill(v);
            v.inst = m.inst;
            if (v.on && v.key !== 'range' && m.inst) { v.L = m.inst.L; v.R = m.inst.R || v.L; if (m.inst.slices) { if (!m.inst.loop) v.loop = 0; continue; } v.loop = m.inst.le - m.inst.ls > 1 ? m.inst.loop : 0; v.ls = m.inst.ls; v.le = m.inst.le; if (v.loop && v.pos >= v.le) v.pos = v.ls; }
          } break;
        case 'instMeta': { const i = s.insts[m.i]; if (i) { Object.assign(i, m.meta); this.port.onmessage({ data: { t: 'inst', i: m.i, inst: i } }); if (m.meta.vol != null) for (const v of e.v.slice(STRIDE)) if (v.instNo === m.i) { v.vol = i.vol; v.pan = i.pan; } } break; }
        case 'pat': s.patterns[m.i] = m.pat; break;
        case 'set': Object.assign(s, m.v); if (m.v.bpm) e.bpm = m.v.bpm; if (m.v.speed) e.speed = m.v.speed;
          if (e.mode === 'song' && e.ord >= s.order.length) e.ord = 0; break;
        case 'play': e.play(m.mode, m.ord, m.row, m.pat); break;
        case 'stop': e.stop(); break;
        case 'on': e.noteOn(m.key, m.note, m.inst, m.vol, m.range); break;
        case 'off': e.noteOff(m.key); break;
        case 'mute': e.v.forEach((v, i) => { v.mute = i < STRIDE && m.m[i]; }); break;
        case 'voices': e.v = [...m.idx.map(i => e.v[i]), ...e.v.slice(STRIDE)]; break;
        case 'moved': { const i = e.ord, { from, to } = m; e.ord = i === from ? to : from < i && i <= to ? i - 1 : to <= i && i < from ? i + 1 : i; break; }
        case 'cfg': Object.assign(e, m.v); break;
      }
    };
  }
  process(_, [[l, r]]) {
    const e = this.e;
    if (!e.song) return true;
    const off = currentFrame - e.frame;
    e.process(l, r);
    for (const x of e.events) if (!x.abs) { x.t += off; x.abs = true; }
    this.n += l.length;
    if (this.n >= 700) {
      this.n = 0;
      const ch = e.song.channels, sc = new Float32Array(ch * 256);
      for (let c = 0; c < ch; c++) { const v = e.v[c]; for (let k = 0; k < 256; k++) sc[c * 256 + k] = v.scope[(v.sp + 256 + k) % 512]; }
      const pos = e.v.filter(v => v.on).map(v => [v.instNo, v.pos]);
      this.port.postMessage({ ev: e.events, sc, pos, bpm: e.bpm, speed: e.speed, playing: e.mode }, [sc.buffer]);
      e.events = [];
    }
    return true;
  }
}
registerProcessor('tracker', Tracker);

class Recorder extends AudioWorkletProcessor {
  constructor() { super(); this.b = [new Float32Array(2048), new Float32Array(2048)]; this.n = 0; this.live = true; this.port.onmessage = () => { this.flush(); this.live = false; this.port.postMessage(null); }; }
  flush() { if (this.n) this.port.postMessage(this.b.map(x => x.slice(0, this.n))); this.n = 0; }
  process([inp]) {
    if (!this.live) return false;
    if (!inp.length) return true;
    this.b[0].set(inp[0], this.n); this.b[1].set(inp[1] || inp[0], this.n); this.n += 128;
    if (this.n >= 2048) this.flush();
    return true;
  }
}
registerProcessor('recorder', Recorder);
