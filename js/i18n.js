// Çok dillilik: metinler lang/<dil>.json dosyalarından gelir. Kodda metin yazılmaz.
const RTL = new Set(['fa']);
let dict = {};
let lang = 'tr';

export async function loadLang(code) {
  const res = await fetch(`lang/${code}.json`);
  dict = await res.json();
  lang = code;
  document.documentElement.lang = code;
  document.documentElement.dir = RTL.has(code) ? 'rtl' : 'ltr';
  document.title = t('app.name');
  try { localStorage.setItem('lang', code); } catch {}
}

export function savedLang() {
  try { return localStorage.getItem('lang') || 'tr'; } catch { return 'tr'; }
}

export const currentLang = () => lang;

/** t('game.turnOf', { name: 'X' }) */
export function t(path, vars = {}) {
  const raw = path.split('.').reduce((o, k) => (o ? o[k] : undefined), dict);
  if (typeof raw !== 'string') return path;
  return raw.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? `{${k}}`));
}

/** Kimlikten isim: name('s_red') */
export const name = id => t(`names.${id}`);

/** Sayılar: Farsçada istenirse Farsça rakam */
export function num(n) {
  if (lang !== 'fa') return String(n);
  return String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
}

/** Metin olmayan değerler (dizi, nesne) için: raw('rules.sections') */
export const raw = path => path.split('.').reduce((o, k) => (o ? o[k] : undefined), dict);
