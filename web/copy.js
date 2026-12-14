// Tracker-kopio: äänite tahdeittain leikattuna patterneihin niin, että soitettuna se on sama kuin alkuperäinen
import { STRIDE, F } from './engine.js';
import { newSong, newInst, newPattern } from './formats.js';
import { ctx, btn, spin, dialog, toast, loadSong, emit, monoIfSame, clamp } from './core.js';
import { fi } from './i18n.js';

const SR = 44100, HOP = 256, SPEED = 6;
export const MAXBARS = 96; // yksi kosketin per tahti, C-0 on ensimmäinen

// ---------- tempo ----------
function flux(L, R) { // kolmen kaistan iskujen voimakkuus, basso erikseen ykkösen etsintään
  const n = Math.floor(L.length / HOP), low = new Float32Array(n), all = new Float32Array(n); let a = 0, b = 0, c = 0, p = [-9, -9, -9];
  for (let k = 0; k < n; k++) {
    let e0 = 0, e1 = 0, e2 = 0; for (let i = k * HOP; i < (k + 1) * HOP; i++) { const x = R ? (L[i] + R[i]) / 2 : L[i]; a += (x - a) * 0.02; b += (x - b) * 0.25; c = x - b; e0 += a * a; e1 += (b - a) ** 2; e2 += c * c; }
    const q = [e0, e1, e2].map(e => Math.log(1e-5 + e / HOP)), d = q.map((x, i) => Math.max(0, x - p[i])); p = q.map((x, i) => Math.max(x, p[i] - 0.12)); low[k] = d[0]; all[k] = d[0] + d[1] + d[2];
  }
  const w = 86, flat = A => { const o = new Float32Array(n); let s = 0; for (let i = 0; i < n + w; i++) { if (i < n) s += A[i]; if (i >= 2 * w) s -= A[i - 2 * w]; if (i >= w) o[i - w] = Math.max(0, A[i - w] - s / (2 * w)); } return o; };
  return { low: flat(low), all: flat(all) };
}
export function findBeat(L, R) {
  const { low, all } = flux(L, R), n = all.length, dt = HOP / SR; if (n < 300) return { bpm: 120, t0: 0 };
  const ac = [], hi = Math.min(n >> 1, Math.ceil(4.2 / dt)); for (let l = 0; l <= hi; l++) { let s = 0; for (let i = 0; i + l < n; i += 1) s += all[i] * all[i + l]; ac[l] = s / (n - l); }
  const at = x => { const i = x | 0; return i + 1 > hi ? 0 : ac[i] + (ac[i + 1] - ac[i]) * (x - i); };
  let best = [-1, 0.5]; for (let t = 0.27; t < 1.05; t *= 1.004) { let s = 0; for (const [k, w] of [[1, 1], [2, 0.8], [3, 0.4], [4, 0.7], [0.5, 0.35]]) s += w * at(k * t / dt); s *= Math.exp(-0.5 * (Math.log2(60 / t / 115) / 0.75) ** 2); if (s > best[0]) best = [s, t]; }
  // Tarkka pituus koko äänitteen yli: millä taajuudella iskut osuvat samaan vaiheeseen alusta loppuun
  const score = t => { let re = 0, im = 0, re2 = 0, im2 = 0; const w = 2 * Math.PI * dt / t; for (let i = 0; i < n; i++) if (all[i]) { const a = w * i; re += all[i] * Math.cos(a); im += all[i] * Math.sin(a); re2 += all[i] * Math.cos(2 * a); im2 += all[i] * Math.sin(2 * a); } return [Math.hypot(re, im) + 0.6 * Math.hypot(re2, im2), Math.atan2(im, re)]; };
  let T = best[1]; for (const [span, steps] of [[0.02, 160], [0.0005, 60]]) { let b = [-1, T]; for (let k = -steps; k <= steps; k++) { const t = T * (1 + span * k / steps), s = score(t)[0]; if (s > b[0]) b = [s, t]; } T = b[1]; }
  // Vaihe: se kohta, jossa iskuruudukko osuu eniten todellisiin iskuihin. Sen jälkeen suora sovitus iskujen huippuihin.
  const hit = x => { const i = Math.round(x / dt); return i < 1 || i >= n - 1 ? 0 : Math.max(all[i - 1], all[i], all[i + 1]) + 1.5 * Math.max(low[i - 1], low[i], low[i + 1]); };
  let ph = 0, top = -1; for (let p = 0; p < T; p += dt / 2) { let q = 0; for (let t = p; t < n * dt; t += T) q += hit(t); if (q > top) { top = q; ph = p; } }
  for (let pass = 0; pass < 3; pass++) {
    let w = 0, sx = 0, sy = 0, xx = 0, xy = 0; const r = Math.round((pass ? 0.025 : 0.045) / dt);
    for (let k = 0; ph + k * T < n * dt; k++) { const c = Math.round((ph + k * T) / dt); let j = -1, v = 0; for (let i = Math.max(1, c - r); i <= Math.min(n - 2, c + r); i++) { const q = all[i] + 1.5 * low[i]; if (q > v) { v = q; j = i; } } if (j < 0 || v < 0.5) continue; const u = v * v, y = j * dt; w += u; sx += u * k; sy += u * y; xx += u * k * k; xy += u * k * y; }
    const D = w * xx - sx * sx; if (w && D > 1e-6) { const t = (w * xy - sx * sy) / D; if (Math.abs(t / T - 1) < 0.004) { T = t; ph = (sy - T * sx) / w; } }
  }
  ph = ((ph % T) + T) % T; const beats = [0, 0, 0, 0]; for (let k = 0; ph + k * T < n * dt; k++) { const i = Math.round((ph + k * T) / dt); let m = 0; for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 4); j++) m = Math.max(m, low[j] + 0.3 * all[j]); beats[k % 4] += m; }
  return { bpm: 60 / T, t0: ((ph + beats.indexOf(Math.max(...beats)) * T) % (4 * T) + 4 * T) % (4 * T) };
}

// ---------- leikkaus ----------
const traits = (L, R, a, b) => { // tahdin karkea sointi, samankaltaisten tahtien löytämiseen
  const o = [], q = 8; for (let k = 0; k < q; k++) { const s = a + (b - a) * k / q | 0, e = a + (b - a) * (k + 1) / q | 0; let p = 0, z = 0, lo = 0, l = 0; for (let i = s; i < e; i += 2) { const x = R ? (L[i] + R[i]) / 2 : L[i]; l += (x - l) * 0.04; p += x * x; lo += l * l; z += (x - l) ** 2; } o.push(Math.sqrt(p), Math.sqrt(lo), Math.sqrt(z)); } return o;
};
function letters(T) { // samankaltaisille tahdeille sama kirjain
  const mean = [], out = []; for (const t of T) { const n = Math.hypot(...t); if (n < 0.05) { out.push('-'); continue; } let k = -1, top = 0.975; mean.forEach((m, i) => { const s = t.reduce((a, x, j) => a + x * m[j], 0) / n / Math.hypot(...m), r = n / Math.hypot(...m); if (s > top && r > 0.6 && r < 1.7) { top = s; k = i; } }); if (k < 0) { if (mean.length < 26) mean.push(t); k = mean.length - 1; } out.push(String.fromCharCode(65 + k)); } return out.join('');
}

// lanes: [{ name, L, R }], joiden summa on alkuperäinen. beats = pätkän pituus iskuina.
export function buildCopy(title, lanes, bpm, t0, beats) {
  const n = lanes[0].L.length, rows = beats * 4, tick = SR * 2.5 / bpm, unit = rows * SPEED * tick, lead = Math.round(((unit - (t0 * SR) % unit) % unit + unit) % unit) % Math.round(unit), count = Math.ceil((n + lead) / unit);
  const cut = k => Math.ceil(k * rows * SPEED * tick - 1e-6), s = newSong(), per = Math.max(1, Math.round(64 / rows)); // samat pyöristykset kuin soittomoottorissa, joten palat osuvat näytteelleen peräkkäin
  Object.assign(s, { title: title.slice(0, 34) + fi(' kopio'), bpm, speed: SPEED, channels: Math.max(8, lanes.length), order: [], patterns: [] });
  if (Math.ceil(count / MAXBARS) * lanes.length > 120) throw Error(fi('Äänite on liian pitkä näin lyhyiksi pätkiksi. Valitse tahti kerrallaan.'));
  for (let a = 0; a < count; a += per) { s.patterns.push(newPattern(Math.min(per, count - a) * rows)); s.order.push(s.order.length); }
  let slot = 1; lanes.forEach((l, c) => {
    for (let a = 0; a < count; a += MAXBARS) {
      const z = Math.min(count, a + MAXBARS), from = cut(a), len = cut(z) - from, take = A => { const o = new Float32Array(len); o.set(A.subarray(Math.max(0, from - lead), Math.max(0, Math.min(n, from - lead + len))), Math.max(0, lead - from)); return o; };
      const L = take(l.L), R = l.R && take(l.R), T = []; const slices = []; for (let k = a; k < z; k++) { const x = cut(k) - from, y = cut(k + 1) - from; slices.push({ s: x, ls: x, le: y, label: `${k + 1}` }); T.push(traits(L, R, x, y)); }
      const top = Math.max(1e-6, ...T.map(t => Math.hypot(...t)));
      s.insts[slot] = { ...newInst(count > MAXBARS ? `${l.name} ${a / MAXBARS + 1}` : l.name, L, R), slices, keys: 'all', bars: { beats, first: a + 1, levels: T.map(t => Math.min(9, Math.round(9 * Math.hypot(...t) / top))).join(''), alike: letters(T) } };
      for (let k = a; k < z; k++) s.patterns[Math.floor(k / per)].data.set([k - a + 1, slot, 0, 0, 0], ((k % per) * rows * STRIDE + c) * F);
      slot++;
    }
  });
  return { song: s, lead, count };
}
// Erottelussa hukkunut osuus omaksi raidakseen, jolloin summa on täsmälleen alkuperäinen
export function withRest(mix, stems) {
  if (!stems.length) return [{ name: fi('koko biisi'), ...mix }]; const rest = A => { const M = mix[A] || mix.L, o = M.slice(); for (const s of stems) { const X = s[A] || s.L; for (let i = 0; i < o.length; i++) o[i] -= X[i] || 0; } return o; };
  return [...stems, { name: fi('jäännös'), L: rest('L'), R: rest('R') }].map(l => ({ ...l, R: monoIfSame(l.L, l.R) }));
}

// ---------- ikkuna ----------
export function openCopy(title, mix, stems, part) { // mix ja stems: { name, L, R } valitulta alueelta
  let node = null, g = { bpm: 120, t0: 0 }, beats = 4; const hush = () => { if (node) { node.onended = null; node.stop(); node = null; } pb.textContent = fi('▶ Kuuntele klikin kanssa'); };
  const d = dialog(fi`<div>Tracker-kopio: ${part ? fi('valittu alue, ') : ''}${(mix.L.length / SR).toFixed(1)} s</div><div class="well aiLog" style="white-space:pre-wrap"></div><div class="copyCtl"></div><div class="end"></div>`), log = d.querySelector('.aiLog'), ctl = d.querySelector('.copyCtl'), end = d.querySelector('.end');
  const pb = btn(fi('▶ Kuuntele klikin kanssa'), () => {
    if (node) return hush(); ctx.resume(); const at = Math.floor(Math.max(0, Math.min(mix.L.length / SR - 20, mix.L.length / SR * 0.3)) * SR), n = Math.min(mix.L.length - at, SR * 20), b = ctx.createBuffer(2, n, SR), T = 60 / g.bpm, C = [mix.L, mix.R || mix.L].map(A => A.slice(at, at + n).map(x => x * 0.6));
    for (let k = Math.ceil((at / SR - g.t0) / T); ; k++) { const i = Math.round((g.t0 + k * T) * SR) - at; if (i >= n) break; const one = ((k % 4) + 4) % 4 === 0; for (let j = 0; j < 1400 && i + j < n; j++) if (i + j >= 0) { const v = Math.sin(j * (one ? 0.28 : 0.17)) * Math.exp(-j / 260) * (one ? 0.6 : 0.35); C[0][i + j] += v; C[1][i + j] += v; } }
    C.forEach((x, c) => b.copyToChannel(x, c)); node = ctx.createBufferSource(); node.buffer = b; node.connect(ctx.destination); node.onended = () => { node = null; hush(); }; node.start(); pb.textContent = fi('■ Seis');
  }, fi('Korkea piippaus on tahdin ensimmäinen isku'));
  d.addEventListener('close', hush, { once: true });
  const change = f => { f(); hush(); ctl.querySelectorAll('.spin').forEach(x => x.refresh()); };
  const sb = spin(fi('Tempo, BPM'), { get: () => g.bpm, set: v => change(() => { g.bpm = v; }), min: 40, max: 240, step: 0.01, fmt: v => v.toFixed(2), parse: v => parseFloat(v.replace(',', '.')) });
  const row = (...x) => { const r = document.createElement('div'); r.className = 'row'; r.append(...x); return r; };
  const size = [[fi('Tahti'), 4], [fi('Puolikas'), 2], [fi('Isku'), 1]].map(([t, v]) => btn(t, () => { beats = v; size.forEach((b, i) => b.classList.toggle('on', [4, 2, 1][i] === v)); }, fi('Lyhyempi pätkä antaa enemmän vapautta remixaamiseen'), v === 4 ? 'on' : ''));
  const label = t => Object.assign(document.createElement('span'), { textContent: t, className: 'grow' });
  log.textContent = fi('Etsitään tempoa ja tahtien alkua…'); end.append(btn(fi('Peru'), () => d.close()));
  setTimeout(() => {
    const drums = stems.find(s => s.key === 'drums'), e = A => { let s = 0; for (let i = 0; i < A.length; i += 16) s += A[i] * A[i]; return s; }, src = drums && e(drums.L) > 0.04 * e(mix.L) ? drums : mix; g = findBeat(src.L, src.R);
    log.textContent = fi`${stems.length ? fi`${stems.length} raitaa ja erottelun jäännös leikataan pätkiksi. Soitettuna ne ovat yhdessä sama kuin alkuperäinen.` : fi('Raitoja ei ole eroteltu, joten kopioon tulee vain yksi raita. Remixiä varten erottele raidat ensin.')}\n\nTarkista, että klikki osuu iskuihin ja korkea piippaus tahdin ykköseen. Se ei vaikuta ääneen, mutta tekee remixaamisesta helppoa.`;
    sb.refresh(); ctl.append(sb, row(btn('Tempo ½', () => change(() => { g.bpm /= 2; })), btn('Tempo ×2', () => change(() => { g.bpm *= 2; })), btn(fi('← Ykkönen'), () => change(() => { g.t0 -= 60 / g.bpm; }), fi('Siirrä tahdin alkua yhden iskun aikaisemmaksi')), btn(fi('Ykkönen →'), () => change(() => { g.t0 += 60 / g.bpm; }), fi('Siirrä tahdin alkua yhden iskun myöhemmäksi'))),
      row(btn('← 10 ms', () => change(() => { g.t0 -= 0.01; })), btn('10 ms →', () => change(() => { g.t0 += 0.01; })), pb), row(label(fi('Pätkän pituus')), ...size));
    end.append(btn(fi('Tee kopio'), () => { hush(); log.textContent = fi('Leikataan…'); setTimeout(() => { try { const { song, count } = buildCopy(title, withRest(mix, stems), g.bpm, g.t0, beats); if (localStorage.unsaved && !confirm(fi('Auki oleva biisi korvataan kopiolla. Tallenna se ensin, jos haluat säilyttää sen. Jatketaanko?'))) { log.textContent = fi('Kopiota ei avattu.'); return; } d.close(); loadSong(song); localStorage.unsaved = 1; emit('goto', 'pattern'); emit('copied'); toast(fi`Kopio valmis: ${count} pätkää, ${song.patterns.length} patternia. Enter soittaa.`); } catch (e) { log.textContent = e.message; } }, 30); }, '', 'go'));
  }, 30);
}
