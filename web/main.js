import { Engine } from './engine.js';
import { stkEncode, stkDecode, modDecode, xmDecode, wavEncode } from './formats.js';
import { $, S, on, emit, ctx, hex, clamp, esc, fit, post, initAudio, syncPlay, play, stop, undo, loadSong, setSong, resizePat, addPattern, setInst, selInst, pushUndo, loadSamples, toggleMute, touch, toast, btn, spin, pickFiles, dialog, download, curPat } from './core.js';
import { draw, typeKey, patternActions, noteKey, hint, selArea, pickInst, following, FX } from './pattern.js';
import { drawSample, sampleKey, redrawSample, sampleInfo, aiEdit } from './sample.js';
import { drawStudio, studioKey, importFile, stopPlay, stopRec, redrawStudio } from './studio.js';
import { demoSong } from './demo.js';
import { openLibrary, freshSong } from './library.js';
import { volumeSlide, assistPattern } from './assist.js';
import { openReview } from './review.js';
import { openRemake } from './remake.js';
import { openCompact, isCopy } from './compact.js';
import { openChop } from './chop.js';
import { fi, LANG, setLang, translatePage } from './i18n.js';
import { ACTIONS, PRESETS, preset, labels, dispatch, openKeys } from './keys.js';
translatePage();

// ---------- näkymät ----------
function view(v) {
  S.view = sessionStorage.view = v;
  for (const k of ['pattern', 'sample', 'studio']) $('#v-' + k).hidden = k !== v;
  document.querySelectorAll('nav [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  S.dirty = true; emit('view'); emit('cursor'); if (v === 'sample') emit('inst');
}
document.querySelectorAll('nav [data-view]').forEach(b => b.onclick = () => view(b.dataset.view));
const followB = btn(fi('Seuraa'), () => { S.follow = !S.follow; followB.classList.toggle('on', S.follow); if (S.playing && !S.follow) S.row = S.play.row; S.dirty = true; }, fi('Pattern-näkymä seuraa soittoa. Pois päältä voit editoida muualla soiton aikana.'));
followB.id = 'follow'; followB.className = 'on'; $('#hint').before(followB);
const revB = btn(fi('AI-arvio'), () => { stop(); stopPlay(); openReview(); }, fi('Claude arvioi koko biisin ja ehdottaa parannuksia, jotka voit kuunnella')); revB.id = 'review'; $('#hint').before(revB);
const remB = btn(fi('AI-versio'), () => { stop(); stopPlay(); openRemake(); }, fi('Claude säveltää koko biisin uusiksi toivomassasi tyylissä, oma biisisi johtolankana')); remB.id = 'remake'; $('#hint').before(remB);
const comB = btn(fi('Tiivistä…'), () => { stop(); stopPlay(); openCompact(); }, fi('Yhdistää tracker-kopion samanlaiset tahdit uudelleenkäytettäviksi pätkiksi')); comB.id = 'compact'; comB.hidden = true; $('#hint').before(comB);
const chopB = btn(fi('Pilko…'), () => { stop(); stopPlay(); openChop(); }, fi('Jakaa tahdit rivin tai iskun mittaisiksi pätkiksi, joita voi siirrellä vapaasti')); chopB.id = 'chop'; chopB.hidden = true; $('#hint').before(chopB);
on('insts', () => { comB.hidden = chopB.hidden = !isCopy(S.song); });
on('goto', view);
$('#selBar').append(btn(fi('Volume alas'), () => volumeSlide(selArea(), false), fi('Volume laskee tasaisesti nollaan valinnan matkalla')), btn(fi('Volume ylös'), () => volumeSlide(selArea(), true), fi('Volume nousee nollasta valinnan matkalla')),
  btn(fi('AI-muokkaa…'), () => assistPattern(selArea()), fi('Kerro omin sanoin, mitä valitulle alueelle tehdään'), 'go'));
on('select', i => { selInst(i); }); on('aiedit', () => { view('sample'); aiEdit(); });
on('status', t => { $('#status').textContent = t; });
on('cursor', () => { if (S.view === 'pattern') $('#status').textContent = hint(); });

// ---------- parametrit ----------
const song = (k, label, o) => spin(label, { get: () => S.song?.[k], set: v => setSong({ [k]: v }), ...o });
const dec = v => String(Math.round(v * 100) / 100);
const params = [
  song('bpm', 'BPM', { min: 32, max: 300, fmt: dec, parse: v => parseFloat(v.replace(',', '.')) }),
  song('speed', fi('Nopeus'), { min: 1, max: 31, title: fi('Tickiä per rivi. 6 = neljä riviä iskussa.') }),
  song('channels', fi('Raitoja'), { min: 1, max: 32 }),
  spin('Pattern', { get: () => S.song && S.pat, set: v => goPat(v), min: 0, max: () => S.song.patterns.length - 1, fmt: hex, parse: v => parseInt(v, 16), title: fi('Vaihtaa soittolistan nykyisen rivin patternin') }),
  spin(fi('Rivejä'), { get: () => S.song && curPat().rows, set: v => resizePat(Math.round(v)), min: 1, max: 256, step: 16 }),
  spin(fi('Oktaavi'), { get: () => S.oct, set: v => { S.oct = v; }, min: 0, max: 7, title: fi('+ ja –') }),
  spin(fi('Askel'), { get: () => S.step, set: v => { S.step = v; }, min: 0, max: 16, title: fi('Montako riviä kursori siirtyy nuotin jälkeen') }),
];
$('#params').append(...params);
const refresh = () => params.forEach(p => p.refresh());
function goPat(i) { i = clamp(i, 0, S.song.patterns.length - 1); S.pat = i; S.song.order[S.ord] = i; setSong({ order: S.song.order }); S.row = Math.min(S.row, curPat().rows - 1); order(); refresh(); }
function goOrd(i) { S.ord = clamp(i, 0, S.song.order.length - 1); S.pat = S.song.order[S.ord]; S.row = Math.min(S.row, curPat().rows - 1); S.sel = null; S.dirty = true; if (S.playing) play(S.playing); order(); refresh(); }
const orders = o => { setSong({ order: o }); order(); refresh(); };
$('#oIns').onclick = () => { const o = [...S.song.order]; if (o.length > 254) return; o.splice(S.ord + 1, 0, S.pat); S.ord++; orders(o); };
$('#oDel').onclick = () => { if (S.song.order.length < 2) return toast(fi('Soittolistassa pitää olla yksi rivi')); const o = [...S.song.order]; o.splice(S.ord, 1); S.ord = Math.min(S.ord, o.length - 1); S.pat = o[S.ord]; orders(o); };
const insertNew = src => { const i = addPattern(src), o = [...S.song.order]; o.splice(S.ord + 1, 0, i); S.ord++; S.pat = i; orders(o); };
$('#oNew').onclick = () => insertNew(); $('#oDup').onclick = () => insertNew(S.pat);
function order() {
  const b = $('#order'); b.innerHTML = S.song.order.map((p, i) => `<div data-i="${i}" class="${i === S.ord ? 'cur' : ''}"><i>${hex(i)}</i>  ${hex(p)}</div>`).join('');
  b.children[S.ord]?.scrollIntoView({ block: 'nearest' });
}
// Rivin siirto. Valinta ja soittokohta seuraavat omaa riviään, vaikka sen numero muuttuu.
function moveOrd(from, to, undoable = true) {
  const o = [...S.song.order]; if (from === to || to < 0 || to >= o.length) return;
  o.splice(to, 0, o.splice(from, 1)[0]);
  const at = i => i === from ? to : from < i && i <= to ? i - 1 : to <= i && i < from ? i + 1 : i;
  if (S.playing === 'song') { S.play.ord = at(S.play.ord); post({ t: 'moved', from, to }); }
  S.ord = at(S.ord); S.song.restart = at(S.song.restart || 0); setSong({ order: o, restart: S.song.restart }); order(); refresh();
  if (undoable) pushUndo(() => moveOrd(to, from, false), () => moveOrd(from, to, false));
}
{
  const box = $('#order'); let d = null, moved = false;
  const gap = e => { const r = [...box.children], y = e.clientY; let k = r.findIndex(x => { const b = x.getBoundingClientRect(); return y < b.top + b.height / 2; }); return k < 0 ? r.length : k; };
  const mark = k => { [...box.children].forEach((x, i) => { x.classList.toggle('lift', d?.on && i === d.i); x.classList.toggle('above', d?.on && i === k); x.classList.toggle('below', d?.on && k === box.children.length && i === k - 1); }); };
  box.onpointerdown = e => { const x = e.target.closest('[data-i]'); moved = false; if (x && e.button === 0) d = { i: +x.dataset.i, y: e.clientY, on: false }; };
  box.onpointermove = e => {
    if (!d) return;
    if (!d.on && Math.abs(e.clientY - d.y) > 5) { d.on = moved = true; box.setPointerCapture(e.pointerId); }
    if (!d.on) return;
    const b = box.getBoundingClientRect(); if (e.clientY < b.top + 14) box.scrollTop -= 8; else if (e.clientY > b.bottom - 14) box.scrollTop += 8;
    mark(gap(e));
  };
  box.onpointerup = e => { if (d?.on) { const k = gap(e), i = d.i; d = null; mark(-1); moveOrd(i, k > i ? k - 1 : k); } d = null; };
  box.onpointercancel = () => { d = null; mark(-1); };
  box.onclick = e => { if (moved) { moved = false; return; } const x = e.target.closest('[data-i]'); if (x) goOrd(+x.dataset.i); };
}

// ---------- instrumenttilista ----------
let moving = 0;
function insts() {
  const b = $('#insts');
  if (!b.children.length) b.innerHTML = Array.from({ length: 128 }, (_, i) => `<div data-i="${i + 1}"></div>`).join('');
  for (let i = 1; i < 129; i++) { const d = b.children[i - 1], x = S.song.insts[i]; d.innerHTML = `<b>${hex(i)}</b> ${x ? esc(x.name) : ''}`; d.classList.toggle('cur', i === S.inst); }
  b.children[S.inst - 1].scrollIntoView({ block: 'nearest' });
}
$('#insts').onclick = e => {
  if (e.target.matches('input')) return;
  const d = e.target.closest('[data-i]'); if (!d) return; const i = +d.dataset.i;
  if (moving && moving !== i) { const a = S.song.insts[moving], c = S.song.insts[i]; setInst(i, a); setInst(moving, c); toast(fi`Vaihdettu ${hex(moving)} ja ${hex(i)}. Patternien numerot pysyivät ennallaan.`); }
  moving = 0; selInst(i);
};
$('#insts').ondblclick = e => { if (!e.target.matches('input')) view('sample'); };
function rename(i = S.inst) { // nimi muokataan suoraan listassa
  const x = S.song.insts[i]; if (!x) return toast(fi('Valitse ensin sample'));
  if (i !== S.inst) selInst(i);
  const d = $('#insts').children[i - 1], inp = document.createElement('input'), old = x.name; let done = false;
  inp.className = 'rename'; inp.maxLength = 28; inp.value = old; inp.spellcheck = false; inp.setAttribute('aria-label', fi('Samplen nimi'));
  d.innerHTML = `<b>${hex(i)}</b> `; d.append(inp); inp.focus(); inp.select();
  const end = keep => {
    if (done) return; done = true; const name = inp.value.trim();
    if (keep && name && name !== old) { const put = n => { const y = S.song.insts[i]; if (y) { y.name = n; post({ t: 'instMeta', i, meta: { name: n } }); } touch(); emit('insts'); emit('meta'); }; put(name); pushUndo(() => put(old), () => put(name)); }
    else insts();
  };
  inp.onblur = () => end(true);
  inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); };
}
$('#iLib').onclick = openLibrary;
$('#iName').onclick = () => rename();
$('#insts').oncontextmenu = e => { e.preventDefault(); const d = e.target.closest('[data-i]'); if (d) rename(+d.dataset.i); };
$('#iLoad').onclick = () => pickFiles('audio/*', loadSamples);
$('#iClr').onclick = () => S.song.insts[S.inst] && setInst(S.inst, null);
$('#iSwap').onclick = () => { if (!S.song.insts[S.inst]) return; moving = S.inst; toast(fi('Klikkaa listasta uusi paikka')); };
on('insts', insts); on('song', () => { $('#title').value = S.song.title; order(); refresh(); }); on('pattern', refresh);
$('#title').onchange = e => { setSong({ title: e.target.value || 'nimeton' }); e.target.blur(); };

// ---------- transport ----------
$('#playSong').onclick = () => { stopPlay(); play('song'); };
$('#playPat').onclick = () => { stopPlay(); play('pattern'); };
$('#stop').onclick = () => { stop(); stopPlay(); stopRec(); };
const setEdit = v => { S.edit = v; $('#edit').classList.toggle('on', v); S.dirty = true; };
$('#edit').onclick = () => { setEdit(!S.edit); if (S.edit && S.view !== 'pattern') view('pattern'); };
on('transport', () => { $('#playSong').classList.toggle('on', S.playing === 'song'); $('#playPat').classList.toggle('on', S.playing === 'pattern'); });

// ---------- tallennus ----------
const server = (p, o) => fetch('/api/songs' + p, o).then(async r => { if (!r.ok) throw Error((await r.json()).error); return r; });
async function save() {
  toast(fi('Tallennetaan…'));
  try { const r = await (await server('/' + encodeURIComponent(S.song.title), { method: 'PUT', body: stkEncode(S.song) })).json(); delete localStorage.unsaved; toast(fi`Biisi tallennettu: songs/${r.name}.stk${r.bytes > 1e6 ? `, ${(r.bytes / 1e6).toFixed(r.bytes > 1e7 ? 0 : 1)} Mt` : ''}` + (S.view === 'studio' ? fi('. Äänitteet tallentuvat levykirjastoon itsestään.') : '')); }
  catch (e) { toast(fi('Tallennus ei onnistunut: ') + e.message, true); }
}
async function saveSmall() { // oma nimi, jotta pieni versio ei koskaan korvaa täyttä
  const title = S.song.title.replace(/ pieni$/, '') + fi(' pieni'); toast(fi('Pakataan…'));
  try { const r = await (await server('/' + encodeURIComponent(title) + '?small=1', { method: 'PUT', body: stkEncode({ ...S.song, title }) })).json(); toast(fi`Pieni versio tallennettu: songs/${r.name}.stk, ${(r.bytes / 1e6).toFixed(1)} Mt. Auki oleva biisi ei muuttunut.`); }
  catch (e) { toast(fi('Tallennus ei onnistunut: ') + e.message, true); }
}
async function openFile(f) {
  try {
    let b = await f.arrayBuffer(); if (new TextDecoder('latin1').decode(b.slice(0, 4)) === 'STKF') b = await (await fetch('/api/unpack', { method: 'POST', body: b })).arrayBuffer(); // pakattu tiedosto suoraan songs-kansiosta
    const x = f.name.split('.').pop().toLowerCase();
    const s = x === 'stk' ? stkDecode(b) : x === 'xm' ? xmDecode(b) : modDecode(b);
    stopPlay(); loadSong(s); view('pattern'); S.changed = true; delete localStorage.unsaved; toast(fi`${s.title}: ${s.channels} raitaa, ${s.patterns.length} patternia`);
  } catch (e) { toast(`${f.name}: ${e.message}`, true); }
}
async function openDialog() {
  let names = []; try { names = await (await server('')).json(); } catch { toast(fi('Palvelin ei vastaa'), true); }
  const d = dialog(fi`<div>Avaa biisi</div><div class="well list">${names.map(n => `<div data-n="${esc(n)}">${esc(n)}</div>`).join('') || fi('<div><i>Ei tallennettuja biisejä</i></div>')}</div><div class="end"><button data-f>Tiedosto (.mod .xm .stk)…</button><button data-x>Peru</button></div>`);
  d.querySelector('[data-f]').onclick = () => { d.close(); pickFiles('.mod,.xm,.stk', fs => openFile(fs[0]), false); };
  d.querySelectorAll('[data-n]').forEach(el => el.onclick = async () => { d.close(); try { const r = await server('/' + encodeURIComponent(el.dataset.n)); openFile(new File([await r.blob()], el.dataset.n + '.stk')); } catch (e) { toast(e.message, true); } });
}
async function exportWav() {
  stop(); const e = new Engine(44100); e.setSong(structuredClone(S.song)); e.play('song', 0, 0); e.v.forEach((v, i) => { v.mute = S.mute[i] || false; });
  const Ls = [], Rs = []; let tail = -1, n = 0; const N = 4410;
  while (n < 44100 * 60 * 20) {
    const l = new Float32Array(N), r = new Float32Array(N); e.process(l, r); Ls.push(l); Rs.push(r); n += N;
    if (e.ended && tail < 0) { tail = 0; e.stop(); } if (tail >= 0 && ++tail > 3) break;
    if (Ls.length % 100 === 0) { toast(`WAV: ${Math.round(n / 44100)} s`); await new Promise(r => setTimeout(r)); }
  }
  const cat = a => { const o = new Float32Array(n); a.forEach((x, i) => o.set(x, i * N)); return o; };
  download(new Blob([wavEncode(cat(Ls), cat(Rs), 44100)], { type: 'audio/wav' }), S.song.title + '.wav'); toast(fi`WAV valmis, ${Math.round(n / 44100)} s`);
}
$('#save').onclick = save; $('#open').onclick = openDialog;
let interp = +(localStorage.interp ?? 2), amp = +(localStorage.amp ?? 0.5);
const cfg = () => { post({ t: 'cfg', v: { interp, amp } }); localStorage.interp = interp; localStorage.amp = amp; };
$('#more').onclick = () => {
  const d = dialog(fi`<div class="grid2" style="gap:4px"><button data-a="new">Uusi tyhjä biisi</button><button data-a="demo">Lataa demobiisi</button><button data-a="wav">Vie biisi WAV-tiedostoksi</button><button data-a="stk">Lataa .stk-tiedosto koneelle</button><button data-a="small" title="Häviöllinen Ogg-pakkaus omalla nimellään, noin 1/8 täydestä koosta">Tallenna pieni versio</button><button data-a="interp"></button><button data-a="help">Ohje</button></div><div class="amp"></div><div class="end"><button data-x>Sulje</button></div>`);
  d.querySelector('.grid2').append(btn(fi('Näppäimet…'), () => openKeys(), fi('FastTracker II, Impulse Tracker tai omat näppäimet')));
  d.querySelector('.grid2').append(btn(LANG === 'fi' ? 'In English' : 'Suomeksi', () => setLang(LANG === 'fi' ? 'en' : 'fi'), LANG === 'fi' ? 'Switch the user interface to English' : 'Vaihda käyttöliittymä suomeksi'));
  const ib = d.querySelector('[data-a=interp]'), lab = () => { ib.textContent = fi('Sampleäänet: ') + [fi('karhea (Amiga)'), fi('lineaarinen'), fi('pehmeä')][interp]; }; lab();
  d.querySelector('.amp').append(spin(fi('Päävolume, %'), { get: () => Math.round(amp * 100), set: v => { amp = v / 100; cfg(); }, min: 5, max: 200, step: 5 }));
  const act = { new: async () => { if (ask()) { loadSong(await freshSong()); view('pattern'); S.changed = true; delete localStorage.unsaved; } }, demo: () => { if (ask()) { loadSong(demoSong()); view('pattern'); S.changed = true; delete localStorage.unsaved; } }, wav: exportWav, small: saveSmall, stk: () => download(stkEncode(S.song), S.song.title + '.stk'), help };
  ib.onclick = () => { interp = (interp + 1) % 3; cfg(); lab(); };
  for (const k in act) d.querySelector(`[data-a=${k}]`).onclick = () => { d.close(); act[k](); };
};
const ask = () => !localStorage.unsaved || confirm(fi('Nykyinen biisi korvataan. Jatketaanko?'));
function help() {
  const t = r => `<table>${r.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;
  const bound = ACTIONS.filter(([id]) => labels(id)).map(([id, , , name]) => [esc(labels(id)), esc(name())]);
  const fixed = [['Z–M, Q–P', fi('Nuotit kahdessa oktaavissa, mustat koskettimet rivin yläpuolella')], [fi('Raahaus'), fi('Valitsee alueen. Rulla ja reunat vierittävät samalla, Shift+klikkaus jatkaa valintaa, Esc poistaa sen.')], [fi('Alt+raahaus'), fi('Kopioi ruudun tai valinnan toiseen kohtaan. Alt+Shift+raahaus siirtää sen.')]];
  const d = dialog(fi`<div class="scroll"><div>Näppäimet</div>${fi`Näppäinkartta: ${PRESETS[preset()].name}. Muuta: Lisää… → Näppäimet…`}<br><br>${t([...fixed, ...bound])}<br><div>Efektit</div>${t(Object.entries(FX).map(([k, v]) => [k + 'xx', v]))}</div><div class="end"><button data-x>Sulje</button></div>`);
  d.querySelector('.end').prepend(btn(fi('Näppäimet…'), () => openKeys(help)));
}

// ---------- näppäimistö ----------
addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); else if (!e.target.closest('input,select,textarea')) document.activeElement?.blur?.(); });
$('#recSrc').addEventListener('change', e => e.target.blur()); $('#model').addEventListener('change', e => e.target.blur());
const volCol = () => S.view === 'pattern' && S.edit && (S.col === 3 || S.col === 4); // + ja - ovat volume-sarakkeessa arvoja
const octave = n => { S.oct = clamp(n, 0, 7); refresh(); };
const actions = {
  ...patternActions,
  playToggle: () => S.playing ? stop() : $('#playSong').click(), patternToggle: () => S.playing ? stop() : $('#playPat').click(),
  playSong: () => $('#playSong').click(), playPattern: () => $('#playPat').click(), stop: () => $('#stop').click(),
  playRow: () => { stopPlay(); play('song', S.row); },
  recPattern: () => { setEdit(true); $('#playPat').click(); },
  stopOrEdit: e => { if (e.repeat) return; if (S.playing || S.edit) { if (S.playing) $('#stop').click(); setEdit(false); } else setEdit(true); },
  editToggle: e => { if (!e.repeat) setEdit(!S.edit); },
  ...Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`jumpPlay${i}`, () => { stopPlay(); S.row = Math.min(i * 16, curPat().rows - 1); play('pattern', S.row); }])),
  save, undo: () => undo(true), redo: () => undo(false),
  viewPattern: () => view('pattern'), viewSample: () => view('sample'), viewStudio: () => view('studio'),
  rename: () => rename(), pickInst, prevInst: () => selInst(S.inst - 1), nextInst: () => selInst(S.inst + 1),
  octDown: () => volCol() ? false : octave(S.oct - 1), octUp: () => volCol() ? false : octave(S.oct + 1),
  ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`oct${i}`, () => octave(i)])),
  stepDown: () => { S.step = (S.step + 16) % 17; refresh(); }, stepUp: () => { S.step = (S.step + 1) % 17; refresh(); },
  prevOrder: () => goOrd(S.ord - 1), nextOrder: () => goOrd(S.ord + 1),
  orderUp: () => moveOrd(S.ord, S.ord - 1), orderDown: () => moveOrd(S.ord, S.ord + 1),
  prevPattern: () => goPat(S.pat - 1), nextPattern: () => goPat(S.pat + 1),
};
addEventListener('keydown', e => {
  if ($('#dlg').open || e.target.matches('input,select,textarea')) return;
  if (e.target.matches('button') && e.target.matches(':focus-visible') && (e.key === 'Enter' || e.code === 'Space')) return;
  if (dispatch(e, actions)) return;
  if (S.view === 'pattern') { typeKey(e); return; }
  if ((S.view === 'sample' ? sampleKey : studioKey)(e)) return;
  if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat && noteKey(e)) e.preventDefault();
});

// ---------- raahaus ----------
let depth = 0;
addEventListener('dragenter', e => { e.preventDefault(); depth++; document.body.classList.add('droptarget'); });
addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; document.body.classList.remove('droptarget'); } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  e.preventDefault(); depth = 0; document.body.classList.remove('droptarget');
  const fs = [...e.dataTransfer.files]; if (!fs.length) return;
  const mod = fs.find(f => /\.(mod|xm|stk)$/i.test(f.name)); if (mod) { if (ask()) openFile(mod); return; }
  const slot = e.target.closest?.('#insts [data-i]');
  if (S.view === 'studio' && !slot) importFile(fs[0]); else loadSamples(fs, slot ? +slot.dataset.i : S.inst);
});

// ---------- oskilloskoopit ----------
const sc = $('#scopes'); let grid = [1, 1];
function scopes() {
  const [g, w, h] = fit(sc), n = S.song.channels, cols = n <= 4 ? Math.min(n, 2) : n <= 8 ? 4 : n <= 16 ? 4 : 8, rows = Math.ceil(n / cols), cw = w / cols, ch = h / rows; grid = [cols, rows];
  g.fillStyle = '#131210'; g.fillRect(0, 0, w, h);
  for (let c = 0; c < n; c++) {
    const x = (c % cols) * cw, y = (c / cols | 0) * ch, m = S.mute[c], A = S.scopes;
    g.fillStyle = '#35312a'; if (c % cols) g.fillRect(x, y, 1, ch); if (c >= cols) g.fillRect(x, y, cw, 1);
    g.fillStyle = m ? '#6b6352' : c === S.ch ? '#f0a43a' : '#8a8069'; g.fillText(m ? fi`${c + 1} mykkä` : `${c + 1}`, x + 5, y + 14);
    g.strokeStyle = m ? '#4b4538' : '#9bcb5c'; g.lineWidth = 1; g.beginPath();
    let z = 0; // liipaisu nollan ylityksestä pitää aallon paikallaan
    if (A && A.length >= (c + 1) * 256) { for (let k = 1; k < 100; k++) if (A[c * 256 + k - 1] <= 0 && A[c * 256 + k] > 0) { z = k; break; } for (let k = 0; k < 156; k++) g.lineTo(x + 2 + k / 155 * (cw - 4), y + ch / 2 - clamp(A[c * 256 + z + k] * 0.8, -1, 1) * (ch / 2 - 2)); }
    else { g.moveTo(x + 2, y + ch / 2); g.lineTo(x + cw - 2, y + ch / 2); }
    g.stroke();
  }
}
sc.onclick = e => { const c = (e.offsetX / sc.clientWidth * grid[0] | 0) + (e.offsetY / sc.clientHeight * grid[1] | 0) * grid[0]; if (c < S.song.channels) toggleMute(c, e.altKey); };

// ---------- ruudunpäivitys ----------
let liveKey = '';
function frame() {
  requestAnimationFrame(frame);
  const moved = syncPlay(); if (moved) S.dirty = true;
  if (moved && following()) {
    if (S.play.ord !== S.ord && S.playing === 'song') { S.ord = S.play.ord; order(); }
    if (S.pat !== S.play.pat) { S.pat = S.play.pat; S.sel = null; refresh(); }
    S.row = S.play.row; S.dirty = true;
  }
  $('#selBar').hidden = !(S.sel && S.view === 'pattern' && !S.hold);
  scopes();
  const lk = S.voices.map(v => v[0]).sort().join(); if (lk !== liveKey) { liveKey = lk; const on = new Set(S.voices.map(v => v[0])); [...$('#insts').children].forEach((d, i) => d.classList.toggle('live', on.has(i + 1))); }
  if (S.view === 'pattern') { if (S.dirty) { S.dirty = false; draw(); } } else if (S.view === 'sample') drawSample(); else drawStudio();
}
addEventListener('resize', () => { S.dirty = true; redrawSample(); redrawStudio(); });

// ---------- automaattitallennus selaimeen ----------
const db = new Promise((ok, no) => { const r = indexedDB.open('stemtracker', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const kv = async (mode, fn) => { const s = (await db).transaction('kv', mode).objectStore('kv'), r = fn(s); return new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
let saving = false;
async function autosave() { if (!S.changed || saving) return; saving = true; S.changed = false; try { await kv('readwrite', s => s.put(stkEncode(S.song), 'auto')); } catch (e) { console.warn(e); } saving = false; }
// Tracker-kopio voi olla satoja megatavuja, joten iso biisi tallennetaan automaattisesti harvemmin
let autoAt = 0; setInterval(() => { const big = S.song?.insts.reduce((n, i) => n + (i ? i.L.length * (i.R ? 2 : 1) : 0), 0) > 2e7; if (!S.playing && performance.now() - autoAt > (big ? 60000 : 3000)) { if (S.changed) autoAt = performance.now(); autosave(); } }, 4000); addEventListener('visibilitychange', autosave);

await Promise.all([initAudio(), document.fonts.load('12px Tracker')]);
cfg();
let first = null; try { const b = await kv('readonly', s => s.get('auto')); if (b) first = stkDecode(await b.arrayBuffer()); } catch (e) { console.warn(e); }
loadSong(first || demoSong()); view(sessionStorage.view || 'pattern'); S.changed = false; frame();
