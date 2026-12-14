// AI-arvio: koko biisin arvio ja ehdotukset, joista jokaisen voi kuunnella ja ottaa käyttöön erikseen
import { Engine, STRIDE, F } from './engine.js';
import { applyTo } from './fx.js';
import { measureSong } from './measure.js';
import { ask, parse, toText, describe, buffer } from './assist.js';
import { S, ctx, hex, clamp, btn, dialog, toast, replaceSong, emit } from './core.js';
import { fi } from './i18n.js';

let last = null; // viimeisin arvio säilyy, vaikka ikkunan sulkee

export function data(song, wish, m) {
  const pats = [...new Set(song.order)], text = {}, skipped = [];
  let size = 0;
  for (const p of pats) {
    const q = song.patterns[p], ch = []; for (let c = 0; c < song.channels; c++) for (let r = 0; r < q.rows; r++) if (q.data[(r * STRIDE + c) * F] || q.data[(r * STRIDE + c) * F + 3] || q.data[(r * STRIDE + c) * F + 2]) { ch.push(c); break; }
    const rows = []; for (let r = 0; r < q.rows; r++) { const x = ch.map(c => { const t = toText(q.data, (r * STRIDE + c) * F); return t === '... .. .. ...' ? '' : `${c}:${t}`; }).filter(Boolean); if (x.length) rows.push(`${r} ${x.join(' | ')}`); }
    const s = rows.join('\n'); if (size + s.length > 110000) { skipped.push(p); continue; } size += s.length; text[p] = { rows: q.rows, empty_channels: Array.from({ length: song.channels }, (_, c) => c).filter(c => !ch.includes(c)), cells: s };
  }
  return { title: song.title, bpm: song.bpm, speed: song.speed, rows_per_beat: 4, channels: song.channels, order: song.order, patterns: text, patterns_not_shown: skipped, instruments: song.insts.map((i, k) => i && { ...describe(i, k), pan: i.pan }).filter(Boolean), measurements: m, user_wish: wish };
}

// Ehdotus biisin päälle. Ei muuta alkuperäistä. at() kertoo, missä arvion aikainen soittolistan rivi on nyt.
export function build(song, s, at) {
  const out = { ...song, patterns: song.patterns.slice(), insts: song.insts.slice(), order: song.order.slice() }, pid = [], sid = []; let n = 0;
  for (const x of (s.new_patterns || []).slice(0, 4)) { const q = song.patterns[x.copy_of]; if (!q || out.patterns.length > 255) { pid.push(null); continue; } pid.push(out.patterns.length); out.patterns.push({ rows: q.rows, data: q.data.slice() }); n++; }
  for (const x of (s.new_samples || []).slice(0, 3)) { const src = song.insts[x.from_inst]; let k = 0; for (let i = 1; i < 129 && !k; i++) if (!out.insts[i]) k = i; if (!src || !k) { sid.push(0); continue; } out.insts[k] = { ...applyTo(src, 0, src.L.length, x.chain, song.bpm), name: x.name.slice(0, 28) }; sid.push(k); n++; }
  for (const x of s.mix || []) { const i = out.insts[x.inst]; if (!i) continue; const j = x.chain?.length ? applyTo(i, 0, i.L.length, x.chain, song.bpm) : { ...i }; if (x.volume >= 0) j.vol = clamp(Math.round(x.volume), 0, 64); if (x.pan >= 0) j.pan = clamp(Math.round(x.pan), 0, 255); out.insts[x.inst] = { ...j, name: i.name }; n++; }
  const P = p => p > 900 ? pid[p - 901] : p, slot = k => k > 900 ? sid[k - 901] || 0 : out.insts[k] ? k : 0, fresh = new Set(pid);
  for (const c of s.cells || []) {
    const p = P(c.pattern), q = out.patterns[p]; if (!q || c.row < 0 || c.row >= q.rows || c.ch < 0 || c.ch >= song.channels) continue;
    if (!fresh.has(p)) { out.patterns[p] = { rows: q.rows, data: q.data.slice() }; fresh.add(p); } out.patterns[p].data.set(parse(c, slot), (c.row * STRIDE + c.ch) * F); n++;
  }
  const inserts = []; for (const x of s.order_changes || []) { const p = P(x.pattern), k = at(x.position); if (p == null || !out.patterns[p] || k == null || k >= out.order.length) continue; if (x.insert_after) inserts.push([k, p]); else out.order[k] = p; n++; }
  inserts.sort((a, b) => b[0] - a[0]).forEach(([k, p]) => out.order.splice(k + 1, 0, p));
  if (s.bpm >= 32 && s.bpm <= 255 && Math.abs(s.bpm - song.bpm) > 0.4) { out.bpm = s.bpm; n++; }
  return { song: out, n, inserts: inserts.map(x => x[0]) };
}

export function render(song, pos, rows, seconds = 14) {
  const e = new Engine(44100), P = [[], []], n = 882; e.setSong({ ...song, insts: song.insts.slice(), patterns: song.patterns.slice() }); e.amp = +(localStorage.amp ?? 0.5); pos = clamp(pos, 0, song.order.length - 1);
  let bpm = song.bpm, sp = song.speed; for (let k = 0; k < pos; k++) { const q = song.patterns[song.order[k]]; for (let r = 0; r < q.rows; r++) for (let c = 0; c < song.channels; c++) { const o = (r * STRIDE + c) * F; if (q.data[o + 3] === 15) q.data[o + 4] >= 32 ? bpm = q.data[o + 4] : sp = q.data[o + 4] || sp; } }
  e.play('song', pos, 0); e.bpm = bpm; e.speed = sp; let on = !rows; const pre = []; // kohdan alkua edeltävä tahti ajetaan äänettä läpi, jotta soivat äänet ovat mukana
  while (P[0].length < seconds * 50 && pre.length < 3000) { const l = new Float32Array(n), r = new Float32Array(n); e.process(l, r); if (!on) { pre.push(0); on = e.events.some(x => x.row >= rows); e.events = []; if (!on) continue; } P[0].push(l); P[1].push(r); if (e.ended) break; }
  const [L, R] = P.map(a => { const o = new Float32Array(a.length * n); a.forEach((x, i) => o.set(x, i * n)); const f = Math.min(4410, o.length); for (let i = 0; i < f; i++) o[o.length - 1 - i] *= i / f; return o; });
  return buffer(L, R, 44100);
}

export function openReview() {
  let shut = false, node = null, busy = false; const hush = () => { if (node) { node.onended = null; node.stop(); node.b.textContent = node.b.dataset.t; node = null; } };
  const d = dialog(fi('<div>AI-arvio koko biisistä</div><textarea class="well" rows="2" maxlength="600" placeholder="Vapaaehtoinen: mihin haluat arvion keskittyvän? Esim. basso, rytmi, tunnelma"></textarea><div class="well aiLog" hidden></div><div class="sugs"></div><div class="end"></div>')), q = s => d.querySelector(s), log = q('.aiLog'), box = q('.sugs'), end = q('.end'), inp = q('textarea');
  d.addEventListener('close', () => { shut = true; hush(); }, { once: true }); inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } };
  const say = t => { log.hidden = false; log.textContent = t; };
  const buttons = () => end.replaceChildren(btn(fi('Sulje'), () => d.close()), btn(last ? fi('Arvioi uudelleen') : fi('Arvioi biisi'), go, fi('Mittaa biisin nykyisen version'), last ? '' : 'go'));
  async function go() {
    if (busy) return; busy = true; hush(); box.replaceChildren(); end.replaceChildren(btn(fi('Peru'), () => d.close()));
    try {
      const alive = () => !shut, song = S.song, m = await measureSong(song, +(localStorage.amp ?? 0.5), say, alive); if (!m) return;
      const r = await ask('review', inp.value.trim(), data(song, inp.value.trim(), m), alive, say); if (!r) return;
      last = { r, song, used: new Set(), map: song.order.map((_, i) => i) }; show();
    } catch (e) { if (!shut) say(e.message); } finally { busy = false; if (!shut) buttons(); }
  }
  function show() {
    const { r, used } = last; say(fi`${r.summary}\n\nHyvää: ${r.strengths}`); const at = i => last.map[i];
    box.replaceChildren(...r.suggestions.slice(0, 6).map((s, i) => {
      const c = document.createElement('div'); c.className = 'panel sug'; const h = document.createElement('div'), p = document.createElement('p'), row = document.createElement('div'); h.textContent = `${i + 1}. ${s.title}`; h.className = 'sugT'; p.textContent = s.why; row.className = 'row'; c.append(h, p, row);
      if (used.has(i)) { row.textContent = fi('Otettu käyttöön'); c.classList.add('done'); return c; }
      const listen = (t, f) => { const b = btn(t, async () => { const was = node?.b === b; hush(); if (was) return; ctx.resume(); b.textContent = fi('Lasketaan…'); await new Promise(z => setTimeout(z, 20)); try { const k = at(s.listen_position) ?? 0, song = f(); node = ctx.createBufferSource(); node.b = b; node.buffer = render(song, k, Math.max(0, s.listen_row || 0)); node.connect(ctx.destination); node.onended = () => { node = null; b.textContent = t; }; node.start(); b.textContent = fi('■ Seis'); } catch (e) { b.textContent = t; toast(e.message, true); } }); b.dataset.t = t; return b; };
      const test = build(S.song, s, at); if (!test.n) { row.textContent = fi('Tämä on vinkki, jonka toteutat itse.'); return c; }
      row.append(listen(fi('▶ Ennen'), () => S.song), listen(fi('▶ Jälkeen'), () => build(S.song, s, at).song), btn(fi('Käytä tätä'), () => {
        hush(); const x = build(S.song, s, at); replaceSong(x.song); used.add(i); last.map = last.map.map(k => k + x.inserts.filter(z => z < k).length); last.song = S.song; toast(fi`Otettu käyttöön: ${s.title}. Cmd+Z peruu.`); show();
      }, '', 'go')); return c;
    }));
  }
  if (last && last.song === S.song) show(); else last = null;
  buttons(); inp.focus();
}
