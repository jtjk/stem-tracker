// Näppäinkartta: toiminnot, valmiit asetukset (Stem Tracker, FastTracker II, Impulse/Scream Tracker 3) ja omat sidonnat.
// Sidonta: [Mod+][Alt+][Shift+]koodi. Koodi on KeyboardEvent.code (fyysinen näppäin) tai [merkki] (e.key, Shift ei vaikuta).
// Mod = Cmd macOS:ssä, Ctrl muualla (kumpi tahansa käy).
import { S, dialog, btn, toast } from './core.js';
import { fi } from './i18n.js';

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const CH_FT2 = ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK'];

// [tunnus, ryhmä, näkymä ('all' tai 'pattern'), nimi]
export const ACTIONS = [
  ['playToggle', 'play', 'all', () => fi('Soita biisi tai seis')],
  ['playSong', 'play', 'all', () => fi('Soita biisi')],
  ['patternToggle', 'play', 'all', () => fi('Soita pattern tai seis')],
  ['playPattern', 'play', 'all', () => fi('Soita pattern')],
  ['playRow', 'play', 'all', () => fi('Soita kursorin riviltä')],
  ['recPattern', 'play', 'all', () => fi('Soita pattern editointi päällä')],
  ['stop', 'play', 'all', () => fi('Seis')],
  ['stopOrEdit', 'play', 'pattern', () => fi('Seis, tai editointi päälle')],
  ['editToggle', 'play', 'pattern', () => fi('Editointi päälle/pois')],
  ...range(4, i => [`jumpPlay${i}`, 'play', 'pattern', () => fi`Soita pattern riviltä ${(i * 16).toString(16).toUpperCase().padStart(2, '0')}`]),
  ['save', 'file', 'all', () => fi('Tallenna biisi')],
  ['undo', 'file', 'all', () => fi('Kumoa')],
  ['redo', 'file', 'all', () => fi('Palauta')],
  ['viewPattern', 'file', 'all', () => fi('Pattern-näkymä')],
  ['viewSample', 'file', 'all', () => fi('Sample-näkymä')],
  ['viewStudio', 'file', 'all', () => fi('Studio-näkymä')],
  ['rename', 'inst', 'all', () => fi('Nimeä sample')],
  ['pickInst', 'inst', 'all', () => fi('Valitse kursorin raidalla soiva sample listasta')],
  ['prevInst', 'inst', 'all', () => fi('Edellinen sample')],
  ['nextInst', 'inst', 'all', () => fi('Seuraava sample')],
  ['octDown', 'inst', 'all', () => fi('Oktaavi alas')],
  ['octUp', 'inst', 'all', () => fi('Oktaavi ylös')],
  ...range(8, i => [`oct${i}`, 'inst', 'all', () => fi`Oktaavi ${i}`]),
  ['stepDown', 'inst', 'all', () => fi('Askel pienemmäksi')],
  ['stepUp', 'inst', 'all', () => fi('Askel suuremmaksi')],
  ['prevOrder', 'order', 'all', () => fi('Edellinen soittolistan rivi')],
  ['nextOrder', 'order', 'all', () => fi('Seuraava soittolistan rivi')],
  ['orderUp', 'order', 'all', () => fi('Siirrä soittolistan riviä ylös')],
  ['orderDown', 'order', 'all', () => fi('Siirrä soittolistan riviä alas')],
  ['prevPattern', 'order', 'all', () => fi('Edellinen pattern tälle soittolistan riville')],
  ['nextPattern', 'order', 'all', () => fi('Seuraava pattern tälle soittolistan riville')],
  ['up', 'move', 'pattern', () => fi('Kursori ylös')],
  ['down', 'move', 'pattern', () => fi('Kursori alas')],
  ['left', 'move', 'pattern', () => fi('Kursori vasemmalle')],
  ['right', 'move', 'pattern', () => fi('Kursori oikealle')],
  ['pageUp', 'move', 'pattern', () => fi('16 riviä ylös')],
  ['pageDown', 'move', 'pattern', () => fi('16 riviä alas')],
  ['top', 'move', 'pattern', () => fi('Patternin alkuun')],
  ['bottom', 'move', 'pattern', () => fi('Patternin loppuun')],
  ['prevCh', 'move', 'pattern', () => fi('Edellinen raita')],
  ['nextCh', 'move', 'pattern', () => fi('Seuraava raita')],
  ...range(4, i => [`jump${i}`, 'move', 'pattern', () => fi`Hyppää riville ${(i * 16).toString(16).toUpperCase().padStart(2, '0')}`]),
  ...range(16, i => [`ch${i}`, 'move', 'pattern', () => fi`Hyppää raidalle ${i + 1}`]),
  ['selUp', 'sel', 'pattern', () => fi('Valinta ylös')],
  ['selDown', 'sel', 'pattern', () => fi('Valinta alas')],
  ['selLeft', 'sel', 'pattern', () => fi('Valinta vasemmalle')],
  ['selRight', 'sel', 'pattern', () => fi('Valinta oikealle')],
  ['selChannel', 'sel', 'pattern', () => fi('Valitse raita, uudestaan koko pattern')],
  ['markBegin', 'sel', 'pattern', () => fi('Valinnan alku tähän')],
  ['markEnd', 'sel', 'pattern', () => fi('Valinnan loppu tähän')],
  ['selClear', 'sel', 'pattern', () => fi('Poista valinta')],
  ['copy', 'sel', 'pattern', () => fi('Kopioi valinta')],
  ['cut', 'sel', 'pattern', () => fi('Leikkaa valinta')],
  ['paste', 'sel', 'pattern', () => fi('Liitä')],
  ['copyTrack', 'sel', 'pattern', () => fi('Kopioi koko raita')],
  ['cutTrack', 'sel', 'pattern', () => fi('Leikkaa koko raita')],
  ['pasteTrack', 'sel', 'pattern', () => fi('Liitä raidan alkuun')],
  ['copyPat', 'sel', 'pattern', () => fi('Kopioi koko pattern')],
  ['cutPat', 'sel', 'pattern', () => fi('Leikkaa koko pattern')],
  ['pastePat', 'sel', 'pattern', () => fi('Liitä patternin alkuun')],
  ['transUp', 'edit', 'pattern', () => fi('Transponoi valinta ylös')],
  ['transDown', 'edit', 'pattern', () => fi('Transponoi valinta alas')],
  ['transOctUp', 'edit', 'pattern', () => fi('Transponoi valinta oktaavin ylös')],
  ['transOctDown', 'edit', 'pattern', () => fi('Transponoi valinta oktaavin alas')],
  ['transTrackUp', 'edit', 'pattern', () => fi('Transponoi raita ylös')],
  ['transTrackDown', 'edit', 'pattern', () => fi('Transponoi raita alas')],
  ['transPatUp', 'edit', 'pattern', () => fi('Transponoi pattern ylös')],
  ['transPatDown', 'edit', 'pattern', () => fi('Transponoi pattern alas')],
  ['noteOff', 'edit', 'pattern', () => fi('Nuotin lopetus')],
  ['clear', 'edit', 'pattern', () => fi('Tyhjennä kenttä tai valinta')],
  ['clearCell', 'edit', 'pattern', () => fi('Tyhjennä koko solu')],
  ['clearVolFx', 'edit', 'pattern', () => fi('Tyhjennä volume ja efekti')],
  ['clearFx', 'edit', 'pattern', () => fi('Tyhjennä efekti')],
  ['insRow', 'edit', 'pattern', () => fi('Lisää rivi raidalle')],
  ['delRow', 'edit', 'pattern', () => fi('Poista rivi raidalta')],
  ['delPrev', 'edit', 'pattern', () => fi('Poista edellinen rivi raidalta')],
  ['insRowAll', 'edit', 'pattern', () => fi('Lisää rivi kaikille raidoille')],
  ['delRowAll', 'edit', 'pattern', () => fi('Poista rivi kaikilta raidoilta')],
  ['chLeft', 'edit', 'pattern', () => fi('Siirrä raitaa vasemmalle')],
  ['chRight', 'edit', 'pattern', () => fi('Siirrä raitaa oikealle')],
];
export const GROUPS = { play: () => fi('Soitto'), file: () => fi('Biisi ja näkymät'), inst: () => fi('Sample, oktaavi ja askel'), order: () => fi('Soittolista'), move: () => fi('Liikkuminen'), sel: () => fi('Valinta ja leikepöytä'), edit: () => fi('Muokkaus') };

const COMMON = {
  save: ['Mod+KeyS'], undo: ['Mod+KeyZ'], redo: ['Mod+Shift+KeyZ'], viewPattern: ['Alt+Digit1'], viewSample: ['Alt+Digit2'], viewStudio: ['Alt+Digit3'],
  octDown: ['[-]'], octUp: ['[+]'], up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], pageUp: ['PageUp'], pageDown: ['PageDown'],
  top: ['Home'], bottom: ['End'], prevCh: ['Shift+Tab'], nextCh: ['Tab'], selClear: ['Escape'], copy: ['Mod+KeyC'], cut: ['Mod+KeyX'], paste: ['Mod+KeyV'],
  selChannel: ['Mod+KeyA'], chLeft: ['Mod+Shift+ArrowLeft'], chRight: ['Mod+Shift+ArrowRight'],
};
export const PRESETS = {
  st: { name: 'Stem Tracker', keys: { ...COMMON,
    playToggle: ['Enter'], playSong: ['F5'], patternToggle: ['Shift+Enter'], playPattern: ['F6'], playRow: ['F7'], stop: ['F8'], editToggle: ['Space'],
    rename: ['F2'], pickInst: ['F3'], prevInst: ['Mod+ArrowUp'], nextInst: ['Mod+ArrowDown'],
    prevOrder: ['Alt+ArrowLeft'], nextOrder: ['Alt+ArrowRight'], orderUp: ['Alt+Shift+ArrowLeft'], orderDown: ['Alt+Shift+ArrowRight'],
    selUp: ['Shift+ArrowUp'], selDown: ['Shift+ArrowDown'], selLeft: ['Shift+ArrowLeft'], selRight: ['Shift+ArrowRight'],
    transUp: ['Alt+ArrowUp'], transDown: ['Alt+ArrowDown'], transOctUp: ['Alt+Shift+ArrowUp'], transOctDown: ['Alt+Shift+ArrowDown'],
    noteOff: ['Digit1', 'IntlBackslash', 'Backquote'], clear: ['Delete', 'Backspace'], delRow: ['Shift+Backspace'], insRow: ['Insert', 'Alt+Enter'] } },
  ft2: { name: 'FastTracker II', keys: { ...COMMON,
    playSong: ['ControlRight', 'MetaRight'], playPattern: ['AltRight'], recPattern: ['ShiftRight'], stopOrEdit: ['Space'],
    ...Object.fromEntries(range(7, i => [`oct${i}`, [`F${i + 1}`]])),
    ...Object.fromEntries(range(4, i => [`jump${i}`, [`F${i + 9}`]])), ...Object.fromEntries(range(4, i => [`jumpPlay${i}`, [`Mod+F${i + 9}`]])),
    ...Object.fromEntries(range(16, i => [`ch${i}`, [`Alt+${CH_FT2[i]}`]])),
    viewPattern: ['Alt+Digit1', 'Mod+KeyP'], prevInst: ['Shift+ArrowUp'], nextInst: ['Shift+ArrowDown'], stepUp: ['Backquote'], stepDown: ['Shift+Backquote'],
    prevOrder: ['Shift+ArrowLeft'], nextOrder: ['Shift+ArrowRight'], prevPattern: ['Mod+ArrowLeft'], nextPattern: ['Mod+ArrowRight'],
    selUp: ['Alt+ArrowUp'], selDown: ['Alt+ArrowDown'], selLeft: ['Alt+ArrowLeft'], selRight: ['Alt+ArrowRight'], selChannel: ['Mod+KeyA', 'Alt+KeyC'],
    cut: ['Mod+KeyX', 'Alt+F3'], copy: ['Mod+KeyC', 'Alt+F4'], paste: ['Mod+KeyV', 'Alt+F5'],
    cutTrack: ['Shift+F3'], copyTrack: ['Shift+F4'], pasteTrack: ['Shift+F5'], cutPat: ['Mod+F3'], copyPat: ['Mod+F4'], pastePat: ['Mod+F5'],
    transDown: ['Alt+F1'], transUp: ['Alt+F2'], transTrackDown: ['Shift+F1'], transTrackUp: ['Shift+F2'], transPatDown: ['Mod+F1'], transPatUp: ['Mod+F2'],
    noteOff: ['CapsLock', 'IntlBackslash'], clear: ['Delete'], clearCell: ['Shift+Delete'], clearVolFx: ['Mod+Delete'], clearFx: ['Alt+Delete'],
    delPrev: ['Backspace'], delRowAll: ['Shift+Backspace'], insRow: ['Insert', 'Mod+Enter'], insRowAll: ['Shift+Insert', 'Mod+Shift+Enter'] } },
  it: { name: 'Impulse Tracker / Scream Tracker 3', keys: { ...COMMON,
    playSong: ['F5'], playPattern: ['F6'], playRow: ['F7'], stop: ['F8'], editToggle: ['Space'],
    viewPattern: ['F2', 'Alt+Digit1'], viewSample: ['F3', 'Alt+Digit2'], prevInst: ['[<]'], nextInst: ['[>]'],
    octDown: ['NumpadDivide', '[-]'], octUp: ['NumpadMultiply', '[+]'], prevPattern: ['NumpadSubtract'], nextPattern: ['NumpadAdd'],
    prevOrder: ['Alt+ArrowLeft'], nextOrder: ['Alt+ArrowRight'],
    selUp: ['Shift+ArrowUp'], selDown: ['Shift+ArrowDown'], selLeft: ['Shift+ArrowLeft'], selRight: ['Shift+ArrowRight'],
    markBegin: ['Alt+KeyB'], markEnd: ['Alt+KeyE'], selChannel: ['Alt+KeyL', 'Mod+KeyA'], selClear: ['Alt+KeyU', 'Escape'],
    copy: ['Alt+KeyC', 'Mod+KeyC'], cut: ['Alt+KeyZ', 'Mod+KeyX'], paste: ['Alt+KeyP', 'Mod+KeyV'], transUp: ['Alt+KeyQ'], transDown: ['Alt+KeyA'],
    noteOff: ['Digit1', 'Backquote'], clear: ['Period'], delRow: ['Delete'], insRow: ['Insert'], delRowAll: ['Alt+Delete'], insRowAll: ['Alt+Insert'] } },
};

// ---------- tallennettu kartta ----------
const load = () => { try { return JSON.parse(localStorage.keymap || '{}'); } catch { return {}; } };
let conf = load(), index = null;
export const preset = () => (PRESETS[conf.preset] ? conf.preset : 'st');
export const custom = () => conf.custom || {};
export const bindings = id => custom()[id] ?? PRESETS[preset()].keys[id] ?? [];
function save(c) { conf = c; localStorage.keymap = JSON.stringify(c); index = null; }
export function setPreset(p) { save({ preset: p, custom: {} }); }
export function setBinding(id, list) { const c = { ...custom(), [id]: list }; if (JSON.stringify(list) === JSON.stringify(PRESETS[preset()].keys[id] ?? [])) delete c[id]; save({ preset: preset(), custom: c }); }
function build() { index = new Map(); for (const [id] of ACTIONS) for (const k of bindings(id)) { if (!index.has(k)) index.set(k, []); index.get(k).push(id); } }
export const whoHas = k => { if (!index) build(); return index.get(k) || []; };

// ---------- näppäinpainallus → sidonta ----------
const MODKEY = /^(Control|Alt|Shift|Meta)(Left|Right)$/;
export function combos(e) {
  if (MODKEY.test(e.code)) return [e.code];
  const m = (e.metaKey || e.ctrlKey ? 'Mod+' : '') + (e.altKey ? 'Alt+' : '');
  const out = [m + (e.shiftKey ? 'Shift+' : '') + e.code];
  if (e.key.length === 1 && e.key !== ' ' && !e.altKey) out.push(m + `[${e.key.toLowerCase()}]`);
  return out;
}
export function dispatch(e, run) {
  if (!index) build();
  for (const k of combos(e)) for (const id of index.get(k) || []) {
    const a = ACTIONS.find(x => x[0] === id); if (a[2] === 'pattern' && S.view !== 'pattern') continue;
    const f = run[id]; if (f && f(e) !== false) { e.preventDefault(); return true; }
  }
  return false;
}

// ---------- näyttö ----------
const NAMES = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backquote: '`', IntlBackslash: '<', Minus: '-', Equal: '=', Period: '.', Comma: ',', Slash: '/',
  BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Backslash: '\\', PageUp: 'PgUp', PageDown: 'PgDn', Escape: 'Esc', Delete: 'Del', Insert: 'Ins', CapsLock: 'Caps Lock',
  NumpadDivide: 'Num /', NumpadMultiply: 'Num *', NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadEnter: 'Num Enter' };
export function label(k) {
  const m = k.match(/^((?:(?:Mod|Alt|Shift)\+)*)(.+)$/), mods = m[1].split('+').filter(Boolean), key = m[2];
  const side = key.match(MODKEY);
  const name = side ? `${fi(side[2] === 'Right' ? 'oikea' : 'vasen')} ${({ Control: 'Ctrl', Alt: MAC ? 'Option' : 'Alt', Shift: 'Shift', Meta: MAC ? 'Cmd' : 'Win' })[side[1]]}`
    : key.startsWith('[') ? key.slice(1, -1) : NAMES[key] || key.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');
  return [...mods.map(x => x === 'Mod' ? (MAC ? 'Cmd' : 'Ctrl') : x === 'Alt' && MAC ? 'Option' : x), name].join('+');
}
export const labels = id => bindings(id).map(label).join(', ');

// ---------- asetusdialogi ----------
export function openKeys(onClose) {
  const d = dialog(`<div>${fi('Näppäimet')}</div><div class="kbPre"></div><div class="well list kbList"></div><div class="kbInfo"></div><div class="end"></div>`);
  const pre = d.querySelector('.kbPre'), list = d.querySelector('.kbList'), info = d.querySelector('.kbInfo'); let wait = null;
  info.textContent = fi('Klikkaa näppäintä poistaaksesi sen, tai + lisätäksesi uuden. Mod = Cmd macOS:ssä, muualla Ctrl.');
  const draw = () => {
    pre.replaceChildren(...Object.entries(PRESETS).map(([k, p]) => btn(p.name, () => {
      if (Object.keys(custom()).length && !confirm(fi('Omat muutokset poistuvat. Jatketaanko?'))) return; setPreset(k); draw();
    }, '', k === preset() ? 'on' : '')));
    const top = list.scrollTop; list.replaceChildren();
    for (const [g, name] of Object.entries(GROUPS)) {
      const h = document.createElement('div'); h.className = 'kbHead'; h.textContent = name(); list.append(h);
      for (const [id, grp, , text] of ACTIONS) {
        if (grp !== g) continue;
        const r = document.createElement('div'), t = document.createElement('span'), ks = document.createElement('span'); r.className = 'kbRow'; t.textContent = text(); t.className = 'grow';
        ks.append(...bindings(id).map(k => btn(label(k), () => { setBinding(id, bindings(id).filter(x => x !== k)); draw(); }, fi('Poista tämä näppäin'), 'kb')));
        const add = btn(wait === id ? fi('Paina näppäintä…') : '+', () => { wait = wait === id ? null : id; draw(); }, fi('Lisää näppäin'), 'kb' + (wait === id ? ' on' : ''));
        ks.append(add); if (id in custom()) ks.append(btn('↺', () => { const c = { ...custom() }; delete c[id]; setBinding(id, PRESETS[preset()].keys[id] ?? []); draw(); }, fi('Palauta valmis asetus'), 'kb'));
        r.append(t, ks); list.append(r);
      }
    }
    list.scrollTop = top;
  };
  const onKey = e => {
    if (!wait || !d.open) return;
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Escape') { wait = null; return draw(); }
    if (/^(Meta|Control|Alt|Shift)(Left)$/.test(e.code)) return; // vasen muokkausnäppäin aloittaa yhdistelmän
    const k = combos(e)[0], id = wait, A = ACTIONS.find(x => x[0] === id);
    const clash = whoHas(k).filter(o => o !== id && (ACTIONS.find(x => x[0] === o)[2] === A[2] || A[2] === 'all' || ACTIONS.find(x => x[0] === o)[2] === 'all'));
    for (const o of clash) setBinding(o, bindings(o).filter(x => x !== k));
    if (!bindings(id).includes(k)) setBinding(id, [...bindings(id), k]);
    if (clash.length) toast(fi`${label(k)} poistettiin toiminnolta: ${clash.map(o => ACTIONS.find(x => x[0] === o)[3]()).join(', ')}`);
    wait = null; draw();
  };
  addEventListener('keydown', onKey, true); // kohdistus voi olla dialogin ulkopuolella, kun napit piirretään uudelleen
  d.oncancel = e => { if (wait) e.preventDefault(); };
  d.onclose = () => { removeEventListener('keydown', onKey, true); d.oncancel = d.onclose = null; onClose?.(); };
  d.querySelector('.end').append(btn(fi('Sulje'), () => d.close()));
  draw();
}
