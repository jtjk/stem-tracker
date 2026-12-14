// Samplekirjasto: kaikille biiseille yhteiset samplet palvelimen samples-kansiossa
import { newSong, newInst, stkEncode, stkDecode } from './formats.js';
import { S, ctx, hex, esc, btn, toast, dialog, curInst, setInst, selInst, freeSlot, monoIfSame, pushUndo } from './core.js';
import { demoSong } from './demo.js';
import EN from './en.js';
import { fi } from './i18n.js';

const api = async (p = '', o) => { const r = await fetch('/api/samples' + p, o); if (!r.ok) throw Error((await r.json()).error); return r; };
const url = f => '/' + encodeURIComponent(f);
const list = async () => (await api()).json();
export { list as listLibrary };
const label = f => f.replace(/\.\w+$/, '');

export async function fetchInst(f) { // .stk säilyttää loopin, verhokäyrän ja kuviot, muut ovat tavallisia äänitiedostoja
  const b = await (await api(url(f))).arrayBuffer();
  if (f.endsWith('.stk')) return stkDecode(b).insts[1];
  const a = await ctx.decodeAudioData(b), L = a.getChannelData(0).slice();
  return newInst(label(f).slice(0, 28), L, a.numberOfChannels > 1 ? monoIfSame(L, a.getChannelData(1).slice()) : null);
}
const store = inst => api(url((inst.name.trim() || 'sample') + '.stk'), { method: 'PUT', body: (() => { const s = newSong(); s.insts[1] = inst; return stkEncode(s); })() });

async function addToSong(files) {
  const made = [];
  for (const f of files) {
    const slot = made.length || S.song.insts[S.inst] ? freeSlot() : S.inst; if (!slot) { toast(fi('Instrumenttipaikat täynnä'), true); break; }
    try { const x = await fetchInst(f); setInst(slot, x, false); made.push([slot, x]); } catch (e) { toast(`${label(f)}: ${e.message}`, true); }
  }
  if (made.length) { pushUndo(() => made.forEach(([i]) => setInst(i, null, false)), () => made.forEach(([i, x]) => setInst(i, x, false))); selInst(made[0][0]); }
  return made;
}

// Uusi biisi, jossa "joka biisiin" -samplet ovat valmiina paikoissa 01, 02, …
export async function freshSong() {
  const s = newSong();
  try { let i = 1; for (const f of (await list()).filter(x => x.every)) if (i < 129) s.insts[i++] = await fetchInst(f.file); } catch (e) { toast(fi('Samplekirjasto ei auennut: ') + e.message, true); }
  return s;
}

export async function openLibrary() {
  let items = [], node = null;
  const hush = () => { if (node) { node.stop(); node = null; } };
  const d = dialog(fi('<div class="row"><span class="grow">Samplekirjasto, yhteinen kaikille biiseille</span></div><div class="well list libList"></div><div class="libAct"></div><div class="end"></div>'));
  d.addEventListener('close', hush, { once: true });
  const box = d.querySelector('.libList'), act = d.querySelector('.libAct'), run = f => async () => { try { await f(); } catch (e) { toast(e.message, true); } };
  const listen = async f => {
    hush(); ctx.resume(); const i = await fetchInst(f), b = ctx.createBuffer(i.R ? 2 : 1, i.L.length, 44100), g = ctx.createGain(); b.copyToChannel(i.L, 0); if (i.R) b.copyToChannel(i.R, 1);
    const n = ctx.createBufferSource(), sl = i.slices?.[0], t = ctx.currentTime; n.buffer = b; n.playbackRate.value = i.rate / 44100;
    if (i.loop) { n.loop = true; n.loopStart = (sl ? sl.ls : i.ls) / 44100; n.loopEnd = (sl ? sl.le : i.le) / 44100; g.gain.setValueAtTime(0.5, t + (sl ? 2.8 : 0.3)); g.gain.linearRampToValueAtTime(0, t + (sl ? 3 : 1.2)); n.stop(t + (sl ? 3 : 1.2)); } else g.gain.value = 0.7;
    n.connect(g).connect(ctx.destination); n.start(t, (sl ? sl.s : 0) / 44100); node = n;
  };
  const draw = async () => {
    items = await list(); box.innerHTML = items.length ? '' : fi('<div><i>Kirjasto on tyhjä</i></div>');
    for (const x of items) {
      const r = document.createElement('div'); r.className = 'libRow'; r.innerHTML = `<span class="grow" title="${esc(x.file)}">${esc(label(x.file))}</span>`;
      r.prepend(btn('▶', run(() => listen(x.file)), fi('Kuuntele')));
      r.append(btn(fi('Joka biisiin'), run(async () => { await api(`${url(x.file)}/every?on=${x.every ? 0 : 1}`, { method: 'POST' }); await draw(); }), fi('Tulee automaattisesti jokaiseen uuteen biisiin'), x.every ? 'on' : ''),
        btn(fi('Lisää'), run(async () => { const m = await addToSong([x.file]); if (m.length) toast(fi`${label(x.file)} on paikassa ${hex(m[0][0])}`); }), fi('Lisää tähän biisiin'), 'go'),
        btn(fi('Poista'), run(async () => { if (confirm(fi`Poistetaanko "${label(x.file)}" kirjastosta? Biiseihin jo lisätyt kopiot säilyvät.`)) { await api(url(x.file), { method: 'DELETE' }); await draw(); } }), fi('Poista kirjastosta')));
      box.append(r);
    }
    const i = curInst(), every = items.filter(x => x.every); act.replaceChildren();
    if (i) act.append(btn(fi`Tallenna kirjastoon: ${hex(S.inst)} ${i.name}`, run(async () => {
      const n = (i.name.trim() || 'sample') + '.stk'; if (items.some(x => x.file.toLowerCase() === n.toLowerCase()) && !confirm(fi`Kirjastossa on jo "${label(n)}". Korvataanko se?`)) return;
      await store(i); await draw(); toast(fi`"${i.name}" on nyt kirjastossa`);
    }), fi('Listassa valittuna oleva sample')));
    if (every.length) act.append(btn(fi`Lisää kaikki ${every.length} "joka biisiin" -samplea tähän biisiin`, run(async () => { const have = new Set(S.song.insts.filter(Boolean).map(x => x.name)), m = await addToSong(every.filter(x => !have.has(label(x.file))).map(x => x.file)); toast(m.length ? fi`${m.length} samplea lisätty` : fi('Ne ovat jo tässä biisissä')); })));
    const have = new Set(items.map(x => x.file)), basics = demoSong().insts.filter(x => x && !have.has(x.name + '.stk') && !Object.keys(EN).some(k => EN[k] === x.name && have.has(k + '.stk')));
    if (basics.length) act.append(btn(fi('Lisää kirjastoon perussamplet: ') + basics.map(x => x.name).join(', '), run(async () => { for (const x of basics) await store(x); await draw(); }), fi('Samat samplet kuin demobiisissä')));
  };
  d.querySelector('.end').append(btn(fi('Sulje'), () => d.close()));
  run(draw)();
}
