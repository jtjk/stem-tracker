// Käyttöliittymän kieli. Lähdeteksti on suomeksi; en.js kääntää sen englanniksi.
// fi('teksti') tai fi`teksti ${x}`: palauttaa tekstin valitulla kielellä.
import EN from './en.js';

const pick = () => { try { return localStorage.lang; } catch { return null; } };
export const LANG = (pick() || (navigator.language || '').slice(0, 2)) === 'fi' ? 'fi' : 'en';
document.documentElement.lang = LANG;
document.cookie = `lang=${LANG}; path=/; SameSite=Strict`; // palvelin ja Claude vastaavat samalla kielellä

const look = k => (LANG === 'en' && EN[k] !== undefined ? EN[k] : k);

export function fi(s, ...v) {
  if (!Array.isArray(s)) return look(s);
  const out = look(s.join('{}')).split('{}');
  return out.reduce((a, p, i) => a + (i <= v.length ? v[i - 1] : '') + p);
}

export function setLang(l) { localStorage.lang = l; location.reload(); }

// index.html:n kiinteät tekstit ja vihjeet
export function translatePage(root = document.body) {
  if (LANG === 'fi') return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) {
    const k = n.nodeValue.trim(); if (k && EN[k] !== undefined) n.nodeValue = n.nodeValue.replace(k, EN[k]);
  }
  for (const el of root.querySelectorAll('[title],[placeholder],[aria-label]'))
    for (const a of ['title', 'placeholder', 'aria-label']) { const k = el.getAttribute(a); if (k && EN[k] !== undefined) el.setAttribute(a, EN[k]); }
}
