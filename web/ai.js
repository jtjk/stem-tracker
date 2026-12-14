// AI-sample: lähettää raidan paikalliselle palvelimelle, kuuntelu ja vienti trackeriin
import { Engine, STRIDE, F, KEYNOTE } from './engine.js';
import { newInst, newSong, newPattern, wavEncode } from './formats.js';
import { S, ctx, hex, post, emit, clamp, dialog, btn, toast, setInst, selInst, setSong, freeSlot, touch } from './core.js';
import { fi } from './i18n.js';

const SR = 44100, C4 = 261.6256;

const unpack = r => {
  const i16 = new Int16Array(Uint8Array.from(atob(r.pcm), c => c.charCodeAt()).buffer), ch = r.channels, n = i16.length / ch;
  const get = c => Float32Array.from({ length: n }, (_, i) => i16[i * ch + c] / 32767);
  return [get(0), ch > 1 ? get(1) : null];
};
function instrument(r) {
  const tick = 2.5 / bpm(r);
  if (r.mode === 'hit') return newInst(r.name, ...unpack(r), r.sr);
  if (r.mode === 'kit') return { ...newInst(r.name, ...unpack(r), r.sr), slices: r.slices.map((x, k) => ({ ...x, label: r.labels[k] })) };
  if (r.mode === 'loops') return { ...newInst(r.name, ...unpack(r), r.sr), loop: 1, slices: r.slices.map((x, k) => ({ ...x, label: r.labels[k] })), env: { p: [[0, 64], [1, 64]], sus: 0, ls: null, le: null }, fade: clamp(Math.round(32768 * tick / 0.06), 1, 32767) };
  const i = newInst(r.name, ...unpack(r), r.sr * C4 / r.hz);
  if (r.le) {
    // sample looppaa tasaisena, ja verhokäyrä palauttaa soittimen oman vaimenemisen
    Object.assign(i, { loop: 1, ls: r.ls, le: r.le });
    const p = [[0, 64]]; for (const k of [0.25, 0.5, 0.8, 1.2, 1.8, 2.6, 4]) { const x = Math.round(k * r.decay / tick); if (x > p.at(-1)[0]) p.push([x, k === 4 ? 0 : Math.round(64 * Math.exp(-k))]); }
    p.at(-1)[1] = 0; if (p.length < 2) p.push([1, 0]);
    i.env = { p, sus: null, ls: null, le: null }; i.fade = clamp(Math.round(32768 * tick / r.release), 1, 32767);
  }
  return i;
}
const bpm = r => clamp(Math.round(15 / r.unit), 32, 255); // rivi = 6 tickiä

// Melodia patterneiksi. Nuotit vuorottelevat raidoilla, jotta edellisen häntä saa soida seuraavan alla.
function patterns(r, inst) {
  if (r.mode === 'loops') { // pätkä looppaa itse, joten nuotti tarvitaan vain, kun kuvio vaihtuu
    const out = []; for (let a = 0; a < r.rows; a += 64) out.push(newPattern(Math.min(64, r.rows - a)));
    for (const s of r.sequence) out[s.row >> 6].data.set([49 + KEYNOTE[s.key], inst, 0, 0, 0], (s.row & 63) * STRIDE * F);
    out[0].data.set([15, bpm(r)], F + 3);
    return { out, lanes: 1 };
  }
  if (r.mode === 'kit') { // joka rummulla oma raita, jotta ne eivät katkaise toisiaan
    const out = []; for (let a = 0; a < r.rows; a += 64) out.push(newPattern(Math.min(64, r.rows - a)));
    for (const s of r.sequence) out[s.row >> 6].data.set([49 + KEYNOTE[s.key], inst, 0x10 + Math.round(s.vel ** 0.6 * 64), 0, 0], ((s.row & 63) * STRIDE + s.key) * F);
    out[0].data.set([15, bpm(r)], r.slices.length * F + 3);
    return { out, lanes: r.slices.length };
  }
  const at = {}; for (const n of r.melody) (at[n.row] ??= []).push(n);
  const lanes = clamp(Math.max(1, ...Object.values(at).map(x => x.length)) + 1, 2, 6), used = Array(lanes).fill(-1), out = [];
  for (let a = 0; a < r.rows; a += 64) out.push(newPattern(Math.min(64, r.rows - a)));
  for (const row of Object.keys(at).map(Number).sort((a, b) => a - b)) for (const n of at[row].slice(0, lanes)) {
    const c = used.indexOf(Math.min(...used)); used[c] = row;
    out[row >> 6].data.set([n.midi - 11, inst, 0x10 + Math.round(n.vel ** 0.7 * 56), 0, 0], ((row & 63) * STRIDE + c) * F);
  }
  out[0].data.set([15, bpm(r)], lanes * F + 3);
  return { out, lanes };
}
function render(r) {
  const s = newSong(), e = new Engine(SR), { out } = patterns(r, 1); s.insts[1] = instrument(r); s.patterns = out; s.order = out.map((_, i) => i);
  e.setSong(s); e.play('song', 0, 0); const N = 4410, parts = []; let tail = 0;
  while (parts.length < 900) { const l = new Float32Array(N), q = new Float32Array(N); e.process(l, q); parts.push([l, q]); if (e.ended) { if (!tail++) e.mode = null; if (tail > 5) break; } }
  const b = ctx.createBuffer(2, parts.length * N, SR); parts.forEach(([l, q], i) => { b.copyToChannel(l, 0, i * N); b.copyToChannel(q, 1, i * N); });
  return b;
}

function plain(r) { const [L, R] = unpack(r), b = ctx.createBuffer(2, L.length, SR); b.copyToChannel(L, 0); b.copyToChannel(R || L, 1); return b; }
function looped(r, x, times) { // kuvio neljästi, jotta sauman kuulee, rumpu kerran
  const ch = unpack(r), n = x.le - x.ls, b = ctx.createBuffer(2, n * times, SR);
  [0, 1].forEach(c => { const A = (ch[c] || ch[0]).slice(x.ls, x.le); for (let k = 0; k < times; k++) b.copyToChannel(A, c, k * n); });
  return b;
}

export async function aiSample(label, L, R, before, wide, kind) {
  const mode = kind ? 'note' : await new Promise(ok => {
    const d = dialog(fi`<div>AI-sample: ${label}, ${(L.length / SR).toFixed(1)} s</div><div class="aiPick"></div><div class="end"><button data-x>Peru</button></div>`);
    for (const [m, t, x] of [['loops', fi('Kuviot loopeiksi'), fi('Ääni säilyy sellaisena kuin se on. Epäpuhtaudet pois, saumaton looppi, ja joka kirjain soittaa oman kuvionsa: Z ensimmäisen, X seuraavan.')], ['note', fi('Yksi ääni soittimeksi'), fi('Nuotista lyhyt soitin kaikille korkeuksille ja melodia. Rummusta puhdas isku, joka pysyy rumpuna. Koko rumpuraidasta jokainen rumpu omalle näppäimelleen.')]]) {
      const w = document.createElement('div'); w.append(btn(t, () => { ok(m); d.close(); }, '', m === 'loops' ? 'go' : '')); const s = document.createElement('p'); s.textContent = x; w.append(s); d.querySelector('.aiPick').append(w);
    }
    d.addEventListener('close', () => ok(null), { once: true });
  });
  if (!mode) return;
  await new Promise(r => setTimeout(r, 30)); // edellisen ikkunan sulkeutumistapahtuma ensin alta pois
  let shut = false, node = null; const hush = () => { if (node) { node.onended = null; node.stop(); node = null; } };
  const d = dialog(`<div>AI-sample: ${label}, ${(L.length / SR).toFixed(1)} s</div><div class="well aiLog"></div><div class="end"></div>`), log = d.querySelector('.aiLog'), end = d.querySelector('.end');
  d.addEventListener('close', () => { shut = true; hush(); }, { once: true });
  end.append(btn(fi('Peru'), () => d.close())); const say = t => { log.textContent = t; };
  let job;
  try {
    say(fi('Lähetetään raita paikalliselle palvelimelle…'));
    const call = async (p, o) => { const r = await fetch('/api/' + p, o), j = await r.json(); if (!r.ok) throw Error(j.error); return j; };
    const { job: id } = await call(`ai?mode=${mode}&kind=${kind || ''}&lane=${wide.lane}` + (mode === 'note' ? `&a=${wide.a}&b=${wide.b}` : ''), { method: 'POST', body: mode === 'note' ? wavEncode(wide.L, wide.R, SR) : wavEncode(L, R, SR) }), t0 = performance.now();
    while (!shut) {
      job = await call('ai/' + id); if (job.status === 'done') break; if (job.status === 'error') throw Error(job.error);
      say({ iskut: fi('Etsitään ja verrataan lyöntejä…'), analyysi: fi('Etsitään nuotteja raidasta…'), claude: fi`Löytyi ${job.found} ääntä. ${mode === 'loops' ? fi('Claude etsii kuviot ja niiden toistot…') : fi('Claude valitsee parhaan ja siivoaa melodian…')} ${Math.round((performance.now() - t0) / 1000)} s`, sample: fi('Rakennetaan sample…') }[job.status] || fi('Odotetaan…'));
      await new Promise(r => setTimeout(r, 400));
    }
  } catch (e) { if (shut) return toast('AI-sample: ' + e.message, true); say(e.message); end.replaceChildren(btn(fi('Sulje'), () => d.close())); return; }
  if (shut) return;
  const r = job.result, one = r.mode === 'hit', off = mode === 'note' && (one || r.mode === 'kit') ? wide : { L, R };
  const a = Math.round(r.start * SR), z = Math.min(off.L.length, one ? Math.round(r.end * SR) : a + Math.round(r.rows * r.unit * SR)), silent = !one && !(r.sequence || r.melody).length;
  const orig = ctx.createBuffer(2, Math.max(1, z - a), SR); orig.copyToChannel(off.L.slice(a, z), 0); orig.copyToChannel((off.R || off.L).slice(a, z), 1);
  const made = one ? plain(r) : silent ? null : render(r);
  const loops = !!r.slices, KEY = 'ZXCVBNM';
  if (loops) say(`${r.comment}\n\n${r.labels.map((t, k) => `${KEY[k]}: ${t} (${(r.info?.[k] || r.slices[k]).cleaned ? fi`puhdistettu ${(r.info?.[k] || r.slices[k]).cleaned} toiston avulla` : fi('liian vähän toistoja vertailuun')})`).join('\n')}\n${r.cycle ? fi`Looppi ${r.cycle.toFixed(2)} s, ` : ''}${bpm(r)} BPM`);
  else if (one) say(`${r.comment}\n\nSample "${r.name}": ${r.seconds.toFixed(2)} s`);
  else say(fi`${r.comment}\n\nSample "${r.name}": ${r.seconds.toFixed(2)} s${r.le ? fi(', looppaa') : ''}, lähde ${r.source}\nMelodia: ${r.melody.length} nuottia, ${r.rows} riviä, ${bpm(r)} BPM`);
  const listen = document.createElement('div'); listen.className = 'grid2';
  const play = (b, t, buf) => { const was = node?.b === b; hush(); listen.querySelectorAll('button').forEach(x => { x.textContent = x.dataset.t; }); if (was) return; ctx.resume(); node = ctx.createBufferSource(); node.b = b; node.buffer = buf; node.connect(ctx.destination); node.onended = () => { node = null; b.textContent = b.dataset.t; }; node.start(); b.textContent = fi('■ Seis'); };
  for (const [t, buf] of [[fi('▶ Alkuperäinen'), orig], ...(made ? [[fi('▶ AI-versio'), made]] : []), ...(loops ? r.slices.map((x, k) => [`▶ ${KEY[k]}`, looped(r, x, r.mode === 'loops' ? 4 : 1)]) : [])]) { const b = btn(t, () => play(b, t, buf)); b.dataset.t = t; listen.append(b); }
  if (loops) listen.className = 'aiKeys'; log.after(listen);
  const put = melody => {
    const slot = S.song.insts[S.inst] ? freeSlot(S.inst) || freeSlot() : S.inst; if (!slot) return toast(fi('Instrumenttipaikat täynnä'), true);
    setInst(slot, instrument(r)); selInst(slot);
    if (!melody) { d.close(); return toast(fi`Sample ${hex(slot)} "${r.name}" valmis. Soita näppäimillä ${loops ? [...KEY.slice(0, r.slices.length)].join(' ') : fi('Z–M ja Q–P')}.`); }
    const { out, lanes } = patterns(r, slot), base = S.song.patterns.length; if (base + out.length > 256) return toast(fi('Patternit loppuivat (256)'), true);
    out.forEach((pat, i) => { S.song.patterns.push(pat); post({ t: 'pat', i: base + i, pat }); });
    const o = [...S.song.order]; o.splice(S.ord + 1, 0, ...out.map((_, i) => base + i)); if (S.song.channels <= lanes) setSong({ channels: lanes + 1 });
    setSong({ order: o }); S.ord++; S.pat = base; S.row = 0; S.ch = 0; S.col = 0; S.sel = null; touch(); d.close(); emit('goto', 'pattern');
    toast(fi`${r.mode === 'kit' ? fi('Rytmi') : fi('Melodia')} on patternissa ${hex(base)}${out.length > 1 ? '–' + hex(base + out.length - 1) : ''}, sample ${hex(slot)}. ▶ Pattern soittaa.`);
  };
  before();
  end.replaceChildren(btn(fi('Hylkää'), () => d.close()), ...(mode === 'note' ? [btn(r.mode === 'note' ? fi('Tee iskuna') : fi('Tee nuottina'), () => { d.close(); setTimeout(() => aiSample(label, L, R, before, wide, r.mode === 'note' ? 'hit' : 'tone'), 50); }, fi('Jos tunnistus meni väärin, käsittele ääni toisella tavalla'))] : []),
    ...(made && !one ? [btn(fi('Vain sample'), () => put(false)), btn(r.mode === 'kit' ? fi('Rummut ja rytmi trackeriin') : fi('Sample ja melodia trackeriin'), () => put(true), '', 'go')] : [btn(fi('Sample trackeriin'), () => put(false), '', 'go')]));
}
