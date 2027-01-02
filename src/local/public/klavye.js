// Dokunmatik kasada fiziksel klavye yoksa kullanılan ekran klavyesi. Ayar cihaza özeldir.
import { h } from './core.js';

const KEY = 'ekran-klavyesi';
export const keyboardMode = () => localStorage.getItem(KEY) ?? 'auto';
export const setKeyboardMode = (v) => { localStorage.setItem(KEY, v); if (v === 'off') hide(); };
const TEXT = ['text', 'search', 'tel', 'number', 'password', 'email', 'url'];
const ROWS = { abc: ['1234567890', 'qwertyuıopğü', 'asdfghjklşi', 'zxcvbnmöç.,'], sym: ['1234567890', '@#%&*()-_+', '/:;!?\'"=₺', '<>[]{}\\|'], num: ['123', '456', '789', ',0.'] };
let pad = null; let field = null; let page = 'abc'; let upper = false; let touched = false;

// Tabletin ve telefonun kendi klavyesi vardır; "auto" yalnız Windows/Linux kasada dokununca açar.
const wanted = () => { const m = keyboardMode(); return m === 'on' || (m === 'auto' && touched && !/Android|iPhone|iPad/i.test(navigator.userAgent)); };
const typable = (el) => el && !el.readOnly && !el.disabled && !el.classList.contains('pin') && !el.closest('.tuslu') && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && TEXT.includes(el.type)));
const numeric = (el) => el.type === 'number' || el.type === 'tel' || ['numeric', 'decimal'].includes(el.dataset.mode ?? el.inputMode);

function put(text) {
  if (!field?.isConnected) return hide();
  const room = field.maxLength > 0 ? field.maxLength - field.value.length : Infinity;
  if (field.type === 'number') { if (text === null) field.value = field.value.slice(0, -1); else if (/\d/.test(text)) field.value += text; }
  else {
    let [a, b] = [field.selectionStart, field.selectionEnd];
    if (text === null) { if (a === b) a = Math.max(0, a - 1); field.setRangeText('', a, b, 'end'); } else if (room > 0 || a !== b) field.setRangeText(text, a, b, 'end');
  }
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
function enter() {
  if (field.tagName === 'TEXTAREA') return put('\n');
  const go = field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  const el = field; hide(); if (go && el.form) el.form.requestSubmit(); else if (go) el.dispatchEvent(new Event('change', { bubbles: true }));
}
function draw() {
  const key = (label, act, cls = '', name = label) => h('button', { type: 'button', tabindex: -1, class: cls, 'aria-label': name, onclick: act }, label);
  const show = (c) => (upper ? c.toLocaleUpperCase('tr') : c);
  pad.className = `klavye ${page}`;
  pad.replaceChildren(...ROWS[page].map((r) => h('div', {}, [...r].map((c) => key(show(c), () => { put(show(c)); if (upper) { upper = false; draw(); } })))),
    h('div', {}, page === 'num' ? null : [key('⇧', () => { upper = !upper; draw(); }, upper ? 'genis secili' : 'genis', 'Büyük harf'), key(page === 'abc' ? '#+=' : 'abc', () => { page = page === 'abc' ? 'sym' : 'abc'; draw(); }, 'genis', 'Simgeler'), key('Boşluk', () => put(' '), 'bosluk')],
      key('⌫', () => put(null), 'genis', 'Harf sil'), key('Kapat', hide, 'genis', 'Klavyeyi kapat'), key(field.tagName === 'TEXTAREA' ? 'Alt satır' : 'Tamam', enter, 'genis primary', 'Klavye tamam')));
}
function hide() { pad?.remove(); pad = null; field = null; document.body.classList.remove('klavyeli'); }
function open(el) {
  field = el; upper = false; page = numeric(el) ? 'num' : 'abc';
  const host = el.closest('dialog') ?? document.body;
  if (pad?.parentElement !== host) { pad?.remove(); pad = h('div', { role: 'group', 'aria-label': 'Ekran klavyesi', onpointerdown: (e) => e.preventDefault(), onmousedown: (e) => e.preventDefault() }); host.append(pad); }
  draw(); document.body.classList.add('klavyeli'); el.scrollIntoView({ block: 'center' });
}
// Yalnız kutuya dokununca açılır; pencerenin kendiliğinden odakladığı kutu klavyeyi getirmez.
let asked = null; let pressing = false;
addEventListener('pointerdown', (e) => {
  touched = e.pointerType === 'touch'; pressing = true;
  const el = e.target.closest?.('input, textarea') ?? e.target.closest?.('label')?.control;
  asked = typable(el) && wanted() ? el : null;
  if (!asked) return;
  el.dataset.mode ??= el.inputMode; el.inputMode = 'none'; // Windows'un kendi klavyesi üst üste binmesin
  if (el === document.activeElement && field !== el) open(el);
}, true);
// Klavye kapanınca ekran kayar; dokunulan düğme parmağın altından kaçmasın diye dokunuş bitene kadar beklenir.
const settle = () => { if (pad && !pressing && (!field?.isConnected || document.activeElement !== field)) hide(); };
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => setTimeout(() => { pressing = false; settle(); }, 60), true);
addEventListener('focusin', (e) => { if (e.target === asked) open(asked); });
addEventListener('focusout', () => setTimeout(settle, 0));
