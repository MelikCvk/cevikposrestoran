import { moduleOpen } from './moduller.js';
export const $ = (s) => document.querySelector(s);

// Metinler her zaman textContent olarak eklenir; ürün adı HTML olarak yorumlanamaz.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(3).filter((c) => c != null && c !== false));
  return el;
}

export const tl = (kurus) => (kurus / 100).toLocaleString('tr-TR', { style: 'currency', currency: 'TRY' });
export const itemName = (i) => (i.weight ? `${i.product_name} ${(i.weight / 1000).toLocaleString('tr-TR', { minimumFractionDigits: 3 })} kg` : i.product_name);
export const plain = (kurus) => (kurus / 100).toFixed(2).replace('.', ',');
export const clock = (d) => new Date(d).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
// "12,50", "12.50", "1.250" ve "1.250,50" yazımlarını kuruşa çevirir; anlaşılmazsa null.
export function parseTl(s) {
  s = s.trim();
  if (s.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replaceAll('.', '').replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : null;
}
export function needTl(input, label = 'Tutar') {
  const v = parseTl(input.value);
  if (v === null) throw new Error(`${label} 120,50 gibi yazılmalı`);
  return v;
}
// crypto.randomUUID yalnızca https/localhost'ta var; yerel ağdaki cihazlarda bu çalışır.
export function newId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

// Liste kayınca hızlı ikinci dokunuş alttaki başka düğmeye gelmesin (ör. mutfakta yanlış ürün "hazır" olmasın).
// Aynı düğmeye art arda dokunmak (ürün eklemek, PIN yazmak) serbesttir.
const nameOf = (b) => b.dataset.key ?? b.getAttribute('aria-label') ?? b.textContent;
let tap = { at: 0 };
addEventListener('click', (e) => {
  const b = e.target.closest?.('button');
  if (!b || !e.clientX) return; // klavyeyle basma
  const now = performance.now(); const key = nameOf(b);
  if (now - tap.at < 400 && key !== tap.key && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 24) { e.preventDefault(); e.stopImmediatePropagation(); return; }
  tap = { at: now, key, x: e.clientX, y: e.clientY };
}, true);

let toastTimer;
// action: [yazı, işlem] verilirse mesajda tek dokunuşluk düğme çıkar (Geri al gibi).
export function toast(msg, action) {
  // Açık pencere varsa mesaj onun üstünde görünsün.
  ([...document.querySelectorAll('dialog[open]')].pop() ?? document.body).append($('#toast'));
  $('#toast').replaceChildren(msg, ...(action ? [h('button', { type: 'button', onclick: () => { $('#toast').hidden = true; action[1](); } }, action[0])] : []));
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, action ? 7000 : 4000);
}
const CANCELLED = Symbol('vazgeçildi');
export const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { if (e !== CANCELLED) toast(e.message); } };

export function dialog(title, build, onClose) {
  const d = h('dialog', { 'aria-label': title, onclose: () => { if (d.contains($('#toast'))) document.body.append($('#toast')); d.remove(); onClose?.(); } });
  d.append(build(() => d.close()));
  document.body.append(d);
  d.showModal();
}
export const field = (label, input) => h('label', {}, label, input);
export const select = (options, value) => h('select', {}, options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)));
export const check = (label, checked) => {
  const input = h('input', { type: 'checkbox', checked });
  const el = h('label', { class: 'check' }, input, label);
  return { el, get value() { return input.checked; } };
};
// Kaydet/Vazgeç düğmeli form penceresi.
export function formDialog(title, fields, onSave, saveLabel = 'Kaydet') {
  dialog(title, (close) => {
    const save = h('button', { class: 'primary' }, saveLabel);
    return h('form', { onsubmit: (e) => {
      e.preventDefault();
      save.disabled = true;
      guard(async () => { await onSave(); close(); })().finally(() => { save.disabled = false; });
    } }, h('h2', {}, title), fields,
    h('div', { class: 'actions' }, h('button', { type: 'button', onclick: close }, 'Vazgeç'), save));
  });
}

// Dokunmatik PIN tuşları; fiziksel klavye de çalışır.
// remember: PIN uzunluğu yalnız bu cihazda hatırlanır; son rakamda Tamam beklenmez.
export function pinPad(label, onSubmit, remember) {
  const len = Number(remember && localStorage.getItem(remember)) || 0;
  const input = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'off', maxlength: 8, 'aria-label': 'PIN', autofocus: true, class: 'pin' });
  const submit = guard(async () => {
    const pin = input.value;
    input.value = '';
    if (!pin) return;
    try { await onSubmit(pin); if (remember) localStorage.setItem(remember, pin.length); } catch (e) { if (remember) localStorage.removeItem(remember); throw e; }
  });
  const typed = () => { if (len && input.value.length === len) submit(); };
  input.addEventListener('input', typed);
  const press = (n) => () => { if (input.value.length < 8) { input.value += n; typed(); } };
  const key = (k, act, cls) => h('button', { type: 'button', class: cls, onclick: act }, k);
  return h('form', { onsubmit: (e) => { e.preventDefault(); submit(); } }, h('h2', {}, label), input,
    h('div', { class: 'keys' },
      [...'123456789'].map((n) => key(n, press(n))),
      key('Sil', () => { input.value = input.value.slice(0, -1); }),
      key('0', press('0')),
      h('button', { class: 'primary' }, 'Tamam')));
}

export const state = { office: false, onOffice: () => {}, user: null, settings: null, onLogout: () => {} };
// Modülü kapalı olan yetki de yok sayılır.
const MODULE_OF = { customers: 'crm', stock: 'stock', finance: 'finance', staff: 'staff' };
export const can = (key) => state.user?.permissions[key] !== 'deny' && (!MODULE_OF[key] || moduleOpen(state.settings, MODULE_OF[key]));

async function request(path, body, method) {
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers: { 'content-type': 'application/json', ...(state.office ? { 'x-ofis': '1' } : {}) }, body: body && JSON.stringify(body) });
  } catch {
    throw new Error('Kasa bilgisayarına ulaşılamıyor');
  }
  const data = await res.json().catch(() => null);
  if (res.ok) return data;
  if (res.status === 401 && state.user) state.onLogout();
  if (data?.office_locked && state.office) state.onOffice();
  throw Object.assign(new Error(data?.error ?? 'İşlem yapılamadı'), { data });
}
// Sunucu onay isterse yetkilinin PIN'ini sorar ve aynı isteği onayla tekrarlar.
export async function api(path, body, method = body ? 'POST' : 'GET') {
  try {
    return await request(path, body, method);
  } catch (err) {
    if (!err.data?.approval_required) throw err;
    if (!err.data.approvers.length) throw new Error(`${err.message}. Onaylayabilecek personel tanımlı değil.`);
    return new Promise((resolve, reject) => {
      let done = false;
      dialog('Onay', (close) => {
        const who = select(err.data.approvers.map((a) => [a.id, a.name]));
        return h('div', { class: 'stack' }, h('p', {}, err.message), field('Onaylayan', who),
          pinPad('Onaylayanın PIN\'i', async (pin) => {
            const result = await request(path, { ...body, approval: { user_id: who.value, pin } }, method);
            done = true; close(); resolve(result);
          }), h('button', { onclick: close }, 'Vazgeç'));
      }, () => { if (!done) reject(CANCELLED); });
    });
  }
}

// Fotoğraf tarayıcıda küçültülür; menü telefonda hızlı açılır.
export async function shrink(file) {
  const img = await createImageBitmap(file).catch(() => { throw new Error('Fotoğraf açılamadı. JPG veya PNG seçin.'); });
  for (const [side, quality] of [[640, 0.8], [520, 0.7], [400, 0.65], [320, 0.5]]) {
    const k = Math.min(1, side / Math.max(img.width, img.height));
    const c = h('canvas', { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) });
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    const data = c.toDataURL('image/jpeg', quality).split(',')[1];
    if (data.length < 90_000) return data;
  }
  throw new Error('Fotoğraf çok büyük');
}
