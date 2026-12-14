// Studio: äänitys, levykirjasto, raitojen erottelu ja pätkien poiminta sampleiksi
import { newInst, wavEncode } from './formats.js';
import { findSound, level } from './dsp.js';
import { aiSample } from './ai.js';
import { openCopy } from './copy.js';
import { $, S, on, emit, ctx, hex, clamp, fit, esc, setInst, selInst, setSong, freeSlot, monoIfSame, toast, btn, spin, peaks, drawWave, snapZero, pickFiles } from './core.js';
import { fi } from './i18n.js';

const NAMES = { mix: fi('Koko biisi'), drums: fi('Rummut'), bass: fi('Basso'), vocals: fi('Laulu'), guitar: fi('Kitara'), piano: 'Piano', other: fi('Muut') };
const COLORS = { mix: '#b9ad92', drums: '#e0784a', bass: '#f0a43a', vocals: '#6fc3b2', guitar: '#9bcb5c', piano: '#8fa8dc', other: '#c48bb4' };
const SR = 44100;
let src = null, start = 0, spp = 100, sel = null, cur = 0, raf = true, beats = 4;
let refit = false, playing = null, rec = null, takes = [], count = {}, poll = null;
const api = async (p, o) => { const r = await fetch('/api/' + p, o); const j = await r.json(); if (!r.ok) throw Error(j.error); return j; };
const enc = encodeURIComponent, len = () => src?.lanes[0].buf.length || 0;
const hasSel = () => sel && sel[1] - sel[0] > 64;
const time = s => { const t = s / SR, m = t / 60 | 0; return `${m}:${(t - m * 60).toFixed(2).padStart(5, '0')}`; };

// ---------- lähde ja raidat ----------
function setSource(name, id, bufs) {
  stopPlay();
  const keep = src && src.id === id && id && !refit; refit = false;
  src = { name, id, lanes: bufs.map(([key, buf]) => { const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null; return { key, buf, L, R, pk: peaks(L, R), mute: key === 'mix' && bufs.length > 1, solo: false }; }) };
  const lv = levels(); for (const l of src.lanes) if (id && lv.includes(l.key)) setLevel(l, true);
  if (!keep) { sel = null; cur = 0; requestAnimationFrame(full); }
  build(); buttons(); raf = true;
}
// Tasaus on vain päällä/pois: alkuperäinen ääni pysyy levyllä koskemattomana, ja valinta muistetaan äänitteittäin
const levels = () => JSON.parse(localStorage['tasaus:' + src?.id] || '[]');
function setLevel(l, on) {
  l.orig ??= { buf: l.buf, L: l.L, R: l.R, pk: l.pk }; l.lev = on;
  if (on && !l.even) { const { L, R } = level(l.orig.L, l.orig.R, SR), buf = ctx.createBuffer(R ? 2 : 1, L.length, SR); buf.copyToChannel(L, 0); if (R) buf.copyToChannel(R, 1); l.even = { buf, L, R, pk: peaks(L, R) }; }
  Object.assign(l, on ? l.even : l.orig); l.lb?.classList.toggle('on', on); raf = true;
}
function toggleLevel(l) {
  const h = head(); setLevel(l, !l.lev);
  if (src.id) localStorage['tasaus:' + src.id] = JSON.stringify(src.lanes.filter(x => x.lev).map(x => x.key));
  if (h != null) startPlay(h);
}
const full = () => { const c = $('#lanes canvas'); spp = Math.max(0.05, len() / Math.max(1, (c?.clientWidth || 800) - 4)); start = 0; raf = true; };
function build() {
  const box = $('#lanes'); box.innerHTML = '';
  if (!src) { box.innerHTML = fi('<p class="empty">Äänitä koneen ääntä tai mikrofonia, tai pudota tähän äänitiedosto.<br><br>Erottele biisi raidoiksi, vedä hiirellä alue ja paina + Luo sample. Pätkä menee suoraan trackeriin.</p>'); return; }
  for (const l of src.lanes) {
    const row = document.createElement('div'); row.className = 'lane';
    const p = document.createElement('div'); p.className = 'panel'; p.innerHTML = `<div class="row"><span class="grow">${NAMES[l.key]}</span></div>`;
    l.lb = btn(fi('Tasaa'), () => toggleLevel(l), fi('Tasaa voimakkuuden hitaan vaihtelun, esim. kun kamera on kääntynyt. Uusi painallus palauttaa alkuperäisen.'), l.lev ? 'on' : ''); p.firstChild.append(l.lb);
    const b = document.createElement('div'); b.className = 'row';
    l.mb = btn('M', () => { l.mute = !l.mute; gains(); }, fi('Mykistä')); l.sb = btn('S', () => { l.solo = !l.solo; gains(); }, fi('Soolo'));
    const ab = btn('AI-sample', () => {
      const [a, z] = hasSel() ? sel : [0, len()]; if (z - a > SR * 120) return toast(fi('Valitse enintään kahden minuutin alue'), true);
      // Rummun puhdistus vertaa lyöntiä saman raidan muihin, joten valinnan mukana lähtee ympäristöä enintään minuutti suuntaansa
      const c0 = Math.max(0, a - SR * 60), c1 = Math.min(len(), z + SR * 60), cutR = (x, y) => l.R?.slice(x, y) || null;
      stopPlay(); aiSample(NAMES[l.key] + (hasSel() ? fi(', valittu alue') : ''), l.L.slice(a, z), cutR(a, z), stopPlay, { L: l.L.slice(c0, c1), R: cutR(c0, c1), a: a - c0, b: z - c0, lane: l.key });
    }, fi('Claude tekee raidasta tai valitusta alueesta lyhyen soitettavan samplen ja kirjoittaa melodian patterniin'));
    p.append(ab); b.append(l.mb, l.sb, btn(fi('Luo sample'), () => grab(l), fi('Tekee valitusta alueesta uuden samplen trackeriin. Valitse alue vetämällä hiirellä aaltomuodon päällä.'), 'go')); p.append(b);
    l.cv = document.createElement('canvas'); l.cv.className = 'well'; bind(l.cv, l); row.append(p, l.cv); box.append(row);
  }
  gains();
}
function gains() {
  const solo = src.lanes.some(l => l.solo);
  for (const l of src.lanes) { l.on = solo ? l.solo : !l.mute; l.mb.classList.toggle('on', l.mute); l.sb.classList.toggle('on', l.solo); l.gain?.gain.setTargetAtTime(l.on ? 1 : 0, ctx.currentTime, 0.01); }
  raf = true;
}
function grab(l) {
  if (!hasSel()) return toast(fi('Valitse ensin alue vetämällä hiirellä aaltomuodon päällä'));
  const [a, b] = sel.map(s => snapZero(l.L, s));
  if (b - a > SR * 60) return toast(fi('Valinta on yli minuutin. Rajaa lyhyempi pätkä.'), true);
  const slot = S.song.insts[S.inst] ? freeSlot(S.inst) || freeSlot() : S.inst;
  if (!slot) return toast(fi('Instrumenttipaikat täynnä'), true);
  const L = l.L.slice(a, b), R = monoIfSame(L, l.R?.slice(a, b) || null), n = count[l.key] = (count[l.key] || 0) + 1;
  setInst(slot, newInst(`${NAMES[l.key].toLowerCase()} ${n}`, L, R)); selInst(slot);
  toast(fi`Sample ${hex(slot)}: ${((b - a) / SR).toFixed(2)} s. Soita näppäimillä Z–M, muokkaa Sample-välilehdellä.`); return true;
}

// ---------- toisto ----------
function startPlay(from) {
  if (!src) return; ctx.resume(); stopPlay();
  const a = from ?? (hasSel() ? sel[0] : cur >= len() - 100 ? 0 : cur), t = ctx.currentTime + 0.03, nodes = [];
  for (const l of src.lanes) {
    const n = ctx.createBufferSource(); n.buffer = l.buf; l.gain = ctx.createGain(); l.gain.gain.value = l.on ? 1 : 0;
    n.connect(l.gain).connect(ctx.destination);
    if (hasSel()) { n.loop = true; n.loopStart = sel[0] / SR; n.loopEnd = sel[1] / SR; }
    n.start(t, a / SR); nodes.push(n);
  }
  playing = { nodes, t, a, loop: hasSel() ? [...sel] : null }; buttons();
}
export function stopPlay() { if (!playing) return; for (const n of playing.nodes) n.stop(); playing = null; raf = true; buttons(); }
function head() {
  if (!playing) return null;
  const p = playing.a + Math.max(0, ctx.currentTime - (ctx.outputLatency || 0) - playing.t) * SR, l = playing.loop;
  if (l) return p < l[1] ? p : l[0] + (p - l[0]) % (l[1] - l[0]);
  if (p >= len()) { stopPlay(); cur = 0; return null; }
  return p;
}

// ---------- piirto ----------
const px = s => (s - start) / spp;
export function drawStudio() {
  if (rec) drawMeter();
  if (!src || (!raf && !playing)) return;
  const h0 = head(); raf = false; placeHere();
  for (const l of src.lanes) {
    const [g, w, h] = fit(l.cv); g.fillStyle = '#131210'; g.fillRect(0, 0, w, h);
    if (sel) { g.fillStyle = '#2f5a66'; g.fillRect(px(sel[0]), 0, Math.max(1, (sel[1] - sel[0]) / spp), h); }
    if (hasSel() && beats > 1 && (sel[1] - sel[0]) / beats / spp > 6) { g.fillStyle = '#5d93a1'; for (let k = 1; k < beats; k++) g.fillRect(px(sel[0] + (sel[1] - sel[0]) * k / beats), 0, 1, h); }
    g.fillStyle = '#35312a'; g.fillRect(0, h / 2, w, 1);
    drawWave(g, l.L, l.R, l.pk, start, spp, w, 2, h - 4, l.on ? COLORS[l.key] : '#4b4538');
    g.fillStyle = '#f1e7cd'; g.fillRect(px(h0 ?? cur), 0, 1.5, h);
  }
  const [g, w, h] = fit($('#over')), k = len() / w, m = src.lanes.find(l => l.key === 'mix') || src.lanes[0];
  g.fillStyle = '#131210'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#3d372b'; g.fillRect(start / k, 0, Math.max(3, src.lanes[0].cv.clientWidth * spp / k), h);
  if (sel) { g.fillStyle = '#2f5a66'; g.fillRect(sel[0] / k, 0, Math.max(1.5, (sel[1] - sel[0]) / k), h); }
  drawWave(g, m.L, m.R, m.pk, 0, k, w, 2, h - 4, '#8a8069');
  g.fillStyle = '#f1e7cd'; g.fillRect((h0 ?? cur) / k, 0, 1.5, h);
  if (S.view === 'studio') emit('status', `${time(h0 ?? cur)} / ${time(len())}${hasSel() ? fi`  ·  valinta ${time(sel[0])}–${time(sel[1])}, ${((sel[1] - sel[0]) / SR).toFixed(3)} s` : fi('  ·  vedä raidan päällä hiirellä alue, josta haluat samplen. Rulla zoomaa, välilyönti soittaa.')}`);
}
// Nappi valinnan vieressä, sillä raidalla jolta alue valittiin
const here = btn(fi('+ Luo sample'), () => grab(here.lane), fi('Uusi sample valitusta alueesta'), 'go'); here.id = 'here'; here.hidden = true;
const more = btn(fi('AI-muokkaa…'), () => { if (grab(here.lane)) emit('aiedit'); }, fi('Tekee valinnasta samplen ja kysyy, mitä sille tehdään'), 'go'); more.id = 'more2'; more.hidden = true;
function placeHere() {
  more.hidden = true;
  const l = src?.lanes.includes(here.lane) && here.lane; here.hidden = !l || !hasSel() || here.drag; if (here.hidden) return;
  if (here.parentNode !== l.cv.parentNode) l.cv.parentNode.append(here, more); more.hidden = false;
  const w = l.cv.clientWidth, a = px(sel[0]), b = px(sel[1]), bw = Math.max(here.offsetWidth, more.offsetWidth); here.hidden = more.hidden = b < 0 || a > w;
  here.style.left = l.cv.offsetLeft + clamp(b + 6 + bw < w ? b + 6 : b - bw - 6, 4, w - bw - 4) + 'px'; more.style.left = here.style.left;
}
function bind(cv, lane) {
  let drag = null; const at = e => clamp(Math.round(start + (e.clientX - cv.getBoundingClientRect().left) * spp), 0, len());
  cv.onpointerdown = e => {
    cv.setPointerCapture(e.pointerId); const s = at(e); here.lane = lane; here.drag = true;
    if (hasSel() && (e.shiftKey || sel.some(x => Math.abs(x - s) / spp < 6))) { drag = Math.abs(s - sel[0]) < Math.abs(s - sel[1]) ? sel[1] : sel[0]; sel = [Math.min(drag, s), Math.max(drag, s)]; }
    else { drag = s; sel = null; cur = s; } raf = true;
  };
  cv.onpointermove = e => { const s = at(e); if (drag == null) { cv.style.cursor = hasSel() && sel.some(x => Math.abs(x - s) / spp < 6) ? 'ew-resize' : ''; return; } if (Math.abs(s - drag) / spp > 2) sel = [Math.min(drag, s), Math.max(drag, s)]; raf = true; refreshBpm(); };
  cv.onpointerup = () => { if (drag == null) return; drag = null; here.drag = false; if (sel) cur = sel[0]; if (playing) startPlay(); raf = true; refreshBpm(); };
  cv.onwheel = e => {
    e.preventDefault();
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) start += e.deltaX * spp;
    else { const x = e.clientX - cv.getBoundingClientRect().left, s = start + x * spp; spp = clamp(spp * Math.exp(e.deltaY * 0.004), 0.05, len() / (cv.clientWidth - 4)); start = s - x * spp; }
    start = clamp(start, 0, Math.max(0, len() - (cv.clientWidth - 4) * spp)); raf = true;
  };
}
{ const o = $('#over'); const go = e => { if (!src || !(e.buttons & 1)) return; const w = src.lanes[0].cv.clientWidth * spp; start = clamp((e.clientX - o.getBoundingClientRect().left) / o.clientWidth * len() - w / 2, 0, Math.max(0, len() - w)); raf = true; }; o.onpointerdown = e => { o.setPointerCapture(e.pointerId); go(e); }; o.onpointermove = go; }

// ---------- ohjausrivi ----------
const pb = btn(fi('▶ Soita'), () => playing ? stopPlay() : startPlay(), fi('Välilyönti. Valittu alue soi silmukkana.'));
const bpmOf = () => hasSel() ? beats * 60 * SR / (sel[1] - sel[0]) : 0;
const bpmB = btn('', () => { const b = Math.round(bpmOf() * 100) / 100; setSong({ bpm: b }); toast(fi`Biisin tempo on nyt ${b} BPM`); }, fi('Asettaa trackerin tempon niin, että valittu alue osuu tasan iskuihin'));
const bs = spin(fi('Valinnassa iskuja'), { get: () => beats, set: v => { beats = Math.round(v); raf = true; refreshBpm(); }, min: 1, max: 64 }); bs.style.gap = '3px';
const zs = btn(fi('Zoomaa valintaan'), () => { if (!hasSel()) return; const w = src.lanes[0].cv.clientWidth; spp = (sel[1] - sel[0]) / (w * 0.9); start = Math.max(0, sel[0] - w * 0.05 * spp); raf = true; });
const sp = () => Object.assign(document.createElement('span'), { className: 'sp' });
const title = Object.assign(document.createElement('span'), { className: 'grow' }); title.style.cssText = 'overflow:hidden;white-space:nowrap;text-overflow:ellipsis;text-align:right';
const tb = btn(fi('Poista hiljaisuus'), async () => {
  const t = takes.find(x => x.id === src?.id); if (!t) return;
  if (t.trimmed && t.stems.length && !t.origStems && !confirm(fi('Raidat on eroteltu rajatusta versiosta. Palautus poistaa ne, ja erottelu pitää ajaa uudelleen. Jatketaanko?'))) return;
  let q = ''; const n = len();
  if (!t.trimmed) {
    const m = src.lanes.find(l => l.key === 'mix'), o = m.orig || m, r = findSound(o.L, o.R, SR);
    if (!r) return toast(fi('Koko äänite on hiljainen'));
    if (r[0] + n - r[1] < SR * 0.05) return toast(fi('Alussa ja lopussa ei ole hiljaisuutta'));
    q = `?a=${r[0]}&b=${r[1]}`; toast(fi`Poistetaan alusta ${(r[0] / SR).toFixed(1)} s ja lopusta ${((n - r[1]) / SR).toFixed(1)} s`);
  }
  tb.disabled = true; stopPlay();
  try { await api(`${t.trimmed ? 'untrim' : 'trim'}/${enc(t.id)}${q}`, { method: 'POST' }); refit = true; await openTake(t.id, true); } catch (e) { toast(e.message, true); buttons(); }
}, fi('Rajaa hiljaisen alun ja lopun pois koko biisistä ja kaikista raidoista. Saman napin saa palauttamaan ne.'));
const cb = btn(fi('Tracker-kopio…'), () => {
  if (!src) return; stopPlay(); const [a, z] = hasSel() ? sel : [0, len()]; if (z - a > SR * 600) return toast(fi('Kopioon mahtuu enintään 10 minuuttia. Valitse lyhyempi alue.'), true);
  const pick = l => { const o = l.orig || l; return { key: l.key, name: NAMES[l.key].toLowerCase(), L: o.L.slice(a, z), R: o.R?.slice(a, z) || null }; }; // aina alkuperäinen ääni, ei tasattua
  const mix = src.lanes.find(l => l.key === 'mix'); openCopy(src.name, pick(mix), src.lanes.filter(l => l !== mix).map(pick), hasSel());
}, fi('Tekee koko biisistä tai valitusta alueesta tracker-biisin, joka kuulostaa samalta kuin alkuperäinen ja jonka tahteja voi järjestellä'), 'go');
$('#deckCtl').append(pb, zs, btn(fi('Näytä kaikki'), () => src && full()), tb, cb, sp(), bs, bpmB, title);
function refreshBpm() { const b = bpmOf(); bpmB.disabled = !(b >= 32 && b <= 300); bpmB.textContent = b ? fi`${b.toFixed(2)} BPM → biisin tempoksi` : fi('Tempo valinnasta'); zs.disabled = !hasSel(); }
function buttons() { pb.textContent = playing ? fi('■ Seis') : fi('▶ Soita'); pb.disabled = !src; title.textContent = src?.name || ''; refreshBpm(); const j = takes.find(t => t.id === src?.id), busy = ['queued', 'loading', 'running'].includes(j?.status); $('#sep').disabled = !src?.id || busy; tb.disabled = !j || busy; tb.textContent = j?.trimmed ? fi('Palauta hiljaisuus') : fi('Poista hiljaisuus'); $('#sep').textContent = j?.stems.length ? fi('Erottele uudelleen') : fi('Erottele'); }

// ---------- kirjasto ja erottelu ----------
async function refreshTakes() {
  try { takes = await api('library'); } catch { $('#takes').textContent = fi('Palvelin ei vastaa'); return; }
  const box = $('#takes'); box.innerHTML = takes.length ? '' : fi('<div><i>Tyhjä</i></div>');
  for (const t of takes) {
    const d = document.createElement('div'); d.className = t.id === src?.id ? 'cur' : ''; d.title = t.id;
    d.innerHTML = `<b>${t.stems.length || '·'}</b> ${esc(t.id)}`; d.onclick = () => openTake(t.id);
    box.append(d);
  }
  buttons(); track();
}
async function del(id) {
  if (!confirm(fi`Poistetaanko "${id}" ja sen raidat levyltä? Tätä ei voi perua.`)) return;
  try { await api('library/' + enc(id), { method: 'DELETE' }); if (sessionStorage.take === id) delete sessionStorage.take; if (src?.id === id) { stopPlay(); src = null; build(); const [g, w, h] = fit($('#over')); g.clearRect(0, 0, w, h); } } catch (e) { toast(e.message, true); }
  refreshTakes();
}
const fetchBuf = async (id, f) => { const r = await fetch(`/api/library/${enc(id)}/${f}.flac`); if (!r.ok) throw Error(fi('Tiedosto puuttuu: ') + f); return ctx.decodeAudioData(await r.arrayBuffer()); };
let opening = 0;
async function openTake(id, quiet) {
  if (rec) return toast(fi('Lopeta ensin äänitys'));
  const my = ++opening; if (!quiet) toast(fi('Avataan ') + id);
  try {
    const t = await api('library/' + enc(id)), keys = [...t.stems, 'mix'];
    const bufs = await Promise.all(keys.map(async k => [k, await fetchBuf(id, k)]));
    if (my !== opening) return; setSource(id, id, bufs); sessionStorage.take = id; refreshTakes();
  } catch (e) { toast(fi('Avaus ei onnistunut: ') + e.message, true); }
}
async function adopt(name, buf, saver) { // uusi äänite tai tuotu tiedosto: näkyviin heti, levylle taustalla
  opening++; setSource(name, null, [['mix', buf]]);
  saving++;
  try {
    let t = null; if (saver) t = await saver().catch(() => null); // varatienä koko äänite kerralla muistista
    t ??= await api('library?name=' + enc(name), { method: 'POST', body: wavEncode(buf.getChannelData(0), buf.numberOfChannels > 1 ? buf.getChannelData(1) : null, SR) });
    if (src?.name === name && !src.id) { src.id = src.name = sessionStorage.take = t.id; }
    refreshTakes(); return t.id;
  } catch (e) { toast(fi('Tallennus kirjastoon ei onnistunut: ') + e.message, true); } finally { saving--; }
}
export async function importFile(f) {
  if (rec) return toast(fi('Lopeta ensin äänitys'));
  toast(fi('Luetaan ') + f.name);
  try { await adopt(f.name.replace(/\.\w+$/, ''), await ctx.decodeAudioData(await f.arrayBuffer())); } catch { toast(f.name + fi(': en saanut ääntä auki'), true); }
}
$('#imp').onclick = () => pickFiles('audio/*,video/mp4', fs => importFile(fs[0]), false);
$('#sep').onclick = async () => {
  if (!src?.id) return;
  try { await api(`separate/${enc(src.id)}?model=${$('#model').value}`, { method: 'POST' }); refreshTakes(); } catch (e) { toast(e.message, true); }
};
function track() {
  const job = takes.find(t => ['queued', 'loading', 'running'].includes(t.status)), p = $('#prog'); p.hidden = !job;
  if (!job || poll) return;
  let id = job.id;
  poll = setInterval(async () => {
    let t; try { t = await api('library/' + enc(id)); } catch { return; }
    p.firstElementChild.style.width = t.progress * 100 + '%';
    p.lastElementChild.textContent = { queued: fi('Jonossa…'), loading: fi('Ladataan mallia…'), running: fi`Erotellaan ${Math.round(t.progress * 100)} %` }[t.status] || '';
    if (t.status === 'done' || t.status === 'error' || t.status === 'idle') {
      clearInterval(poll); poll = null;
      if (t.status === 'error') toast(fi('Erottelu epäonnistui: ') + t.error, true);
      else { toast(fi`${id}: raidat valmiina`); if (src?.id === id) await openTake(id); }
      refreshTakes();
    }
  }, 400);
}

// ---------- äänitys ----------
async function devices() {
  const s = $('#recSrc'), v = s.value; let ds = [];
  try { ds = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'); } catch { /* ei lupaa vielä */ }
  s.innerHTML = fi('<option value="sys">Koneen ääni (ruudunjako)</option>') + (ds.length ? ds : [{ deviceId: '', label: '' }]).map((d, i) => `<option value="mic:${esc(d.deviceId)}">${esc(d.label || fi('Mikrofoni / linjatulo') + (i ? ' ' + (i + 1) : ''))}</option>`).join('');
  if ([...s.options].some(o => o.value === v)) s.value = v;
}
navigator.mediaDevices?.addEventListener('devicechange', devices);
// Äänite kulkee palvelimelle sekunnin paloissa jo äänityksen aikana, joten sivun sulkeutuminen ei hävitä sitä.
navigator.mediaDevices?.setCaptureHandleConfig?.({ handle: 'stemtracker', permittedOrigins: [location.origin] });
function sendRec(r) {
  if (!r.out.length) return;
  const n = r.out.reduce((s, c) => s + c[0].length, 0), b = new Float32Array(n * 2); let i = 0;
  for (const [L, R] of r.out) for (let k = 0; k < L.length; k++) { b[i++] = L[k]; b[i++] = R[k]; }
  r.out = []; r.outN = 0; const at = r.bytes; r.bytes += b.byteLength;
  r.queue = r.queue.then(() => r.lost || api(`rec/${enc(r.name)}/append?at=${at}`, { method: 'POST', body: b })).catch(() => { r.lost = true; });
}
async function startRec() {
  ctx.resume(); // ei awaitia: jakopyyntö on tehtävä suoraan klikkauksesta
  const v = $('#recSrc').value, raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }; let stream;
  if (v === 'sys' && !navigator.userAgentData) return toast(fi('Tämä selain ei anna koneen ääntä. Avaa localhost:8303 Chromessa, tai käytä mikrofonia tai tuo tiedosto.'), true);
  try {
    stream = v === 'sys'
      ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { ...raw, suppressLocalAudioPlayback: false, restrictOwnAudio: true }, systemAudio: 'include', windowAudio: 'system', selfBrowserSurface: 'exclude' })
      : await navigator.mediaDevices.getUserMedia({ audio: { ...raw, channelCount: { ideal: 2 }, ...(v.length > 4 ? { deviceId: { exact: v.slice(4) } } : {}) } });
  } catch (e) { if (e.name !== 'NotAllowedError' || v !== 'sys') toast(e.name === 'NotAllowedError' ? fi('Selain ei saanut lupaa mikrofoniin') : fi('Äänitys ei käynnisty: ') + e.message, true); return; }
  const drop = m => { stream.getTracks().forEach(t => t.stop()); toast(m, true); };
  if (stream.getVideoTracks()[0]?.getCaptureHandle?.()?.handle === 'stemtracker') return drop(fi('Valitsit toisen Stem Tracker -välilehden. Valitse se välilehti, jossa biisi soi, ja sulje ylimääräinen.'));
  if (!stream.getAudioTracks().length) return drop(fi('Jako tuli ilman ääntä. Valitse välilehti tai koko näyttö ja laita jakoikkunassa äänen jako päälle.'));
  stopPlay(); devices();
  const d = new Date(), z = x => String(x).padStart(2, '0');
  const inp = ctx.createMediaStreamSource(stream), node = new AudioWorkletNode(ctx, 'recorder', { numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
  const r = rec = { stream, node, inp, sys: v === 'sys', chunks: [], pk: [], n: 0, max: 0, out: [], outN: 0, bytes: 0, queue: Promise.resolve(), lost: false, sec: -1,
    name: fi`äänitys ${d.getDate()}.${d.getMonth() + 1}. ${z(d.getHours())}.${z(d.getMinutes())}.${z(d.getSeconds())}` };
  node.port.onmessage = ({ data }) => {
    if (!data) return finish(r);
    r.chunks.push(data); r.n += data[0].length; let m = 0; for (const c of data) for (const x of c) m = Math.max(m, Math.abs(x)); r.pk.push(m); r.max = Math.max(r.max, m);
    r.out.push(data); if ((r.outN += data[0].length) >= SR) sendRec(r);
    const s = r.n / SR | 0; if (s !== r.sec) { r.sec = s; recUi(); } // tästä eikä ruudunpäivityksestä: välilehti on yleensä taustalla
  };
  inp.connect(node); stream.getAudioTracks()[0].onended = stopRec; recUi();
}
export function stopRec() { if (rec && !rec.ending) { rec.ending = true; rec.node.port.postMessage('stop'); } }
function recUi() {
  const b = $('#rec'), t = rec && `${rec.sec / 60 | 0}:${String(Math.max(0, rec.sec) % 60).padStart(2, '0')}`;
  b.textContent = rec ? fi('■ Lopeta') : fi('● Äänitä'); b.classList.toggle('on', !!rec);
  $('#recNow').hidden = !rec; $('#deck').hidden = !!rec; $('#recBadge').hidden = !rec;
  document.title = rec ? fi`● ${t} äänittää` : 'Stem Tracker';
  if (!rec) return;
  $('#recBadge').textContent = fi`■ Äänittää ${t}, lopeta`;
  $('#recMsg').textContent = (rec.max > 1e-3 ? fi('Ääni tulee perille.') : rec.sys ? fi('Ääntä ei vielä kuulu. Käynnistä biisi jakamassasi välilehdessä tai ohjelmassa.') : fi('Ääntä ei vielä kuulu.')) + (rec.lost ? fi('\nPalvelin ei vastaa. Älä sulje tätä sivua ennen lopetusta.') : fi(' Äänite tallentuu levylle koko ajan.'));
}
async function finish(r) {
  rec = null; r.inp.disconnect(); r.stream.getTracks().forEach(t => t.stop()); recUi();
  if (!r.n) return toast(fi('Äänitys jäi tyhjäksi'), true);
  sendRec(r);
  const buf = ctx.createBuffer(2, r.n, SR); let at = 0;
  for (const c of r.chunks) { buf.copyToChannel(c[0], 0, at); buf.copyToChannel(c[1], 1, at); at += c[0].length; }
  const id = await adopt(r.name, buf, async () => { await r.queue; if (r.lost) throw Error(); return api(`rec/${enc(r.name)}/finish`, { method: 'POST' }); });
  if (r.max < 1e-4) toast(fi('Äänitys on täysin hiljainen. Tarkista macOS: Järjestelmäasetukset → Tietosuoja → Näytön ja järjestelmä-äänen tallennus.'), true);
  else if (id) toast(fi`Tallessa levykirjastossa: ${id}`);
}
function drawMeter() {
  $('#recTime').textContent = time(rec.n);
  const [g, w, h] = fit($('#recMeter')); g.fillStyle = '#131210'; g.fillRect(0, 0, w, h); if (!w) return;
  const p = rec.pk.slice(-Math.floor(w / 3)); p.forEach((m, i) => { const y = Math.max(1, Math.min(1, m) * (h - 4)); g.fillStyle = m > 0.98 ? '#cf3a26' : '#9bcb5c'; g.fillRect(i * 3, (h - y) / 2, 2, y); });
}
$('#takeDel').onclick = () => src?.id ? del(src.id) : toast(fi('Avaa ensin poistettava äänite'));
$('#rec').onclick = () => rec ? stopRec() : startRec();
$('#recStop').onclick = $('#recBadge').onclick = stopRec;
let saving = 0;
addEventListener('beforeunload', e => { if (rec || saving) e.preventDefault(); });

export function studioKey(e) {
  if (e.metaKey || e.ctrlKey) return false;
  if (e.code === 'Space') { e.preventDefault(); if (src && !rec) playing ? stopPlay() : startPlay(); return true; }
  if (e.key === 'Escape') { sel = null; raf = true; refreshBpm(); return true; }
  return false;
}
on('view', () => { if (S.view === 'studio') { raf = true; if (!src && sessionStorage.take && !opening) openTake(sessionStorage.take); if (!src) emit('status', fi('Studio: äänitä tai tuo biisi, erottele raidat, poimi pätkät')); refreshTakes(); if (src && !start) requestAnimationFrame(() => { if (len() / spp < 50) full(); }); } else stopPlay(); });
export const redrawStudio = () => { raf = true; };
build(); buttons(); devices();
