import { orderHistory } from './kayit.js';
import { h, tl, itemName, plain, parseTl, needTl, newId, clock, toast, guard, dialog, formDialog, field, select, api, can, state, check } from './core.js';
import { pickCustomer } from './modules.js';
import { fiscalOn, watchJob, sendReceipt } from './fiscal.js';

let category = null;
let table = null; // { id, area, name } | { orderId, name } | { takeaway: true, label, name }
let soldOutMode = false;
let query = '';
let times = 1; // sıradaki üründen kaç adet eklenecek
let portion = null; // sıradaki ürün yarım (0.5) veya bir buçuk (1.5)
let lastAdded = null; // Not düğmesi son eklenen ürüne yazar
let area = null; // masa ekranında seçili alan
let scan = null; // barkod okuyucudan gelen kodu işleyen açık adisyon
const screen = 'BroadcastChannel' in window ? new BroadcastChannel('musteri-ekrani') : null; // ikinci monitördeki müşteri ekranı
export const showCustomer = (data) => screen?.postMessage(data);
let station = localStorage.getItem('mutfak-istasyon') ?? '';
export const openOrder = (t) => { if (t) category = null; table = t; query = ''; times = 1; lastAdded = null; scan = null; showCustomer(null); };
// Barkod okuyucu klavye gibi çok hızlı yazar ve Enter'a basar.
let keys = ''; let lastKey = 0;
addEventListener('keydown', (e) => {
  if (!scan || document.querySelector('dialog[open]') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  const now = Date.now(); if (now - lastKey > 80) keys = ''; lastKey = now;
  if (e.key === 'Enter' && keys.length >= 4) { e.preventDefault(); const code = keys; keys = ''; scan(code); } else if (e.key.length === 1) keys += e.key;
});
// Tezgâhta al götür: hesap kapanınca sıradaki müşteri için aynı ekran boş açılır.
export const counter = () => ({ takeaway: true, type: 'takeaway', label: '', name: 'Al götür', counter: true });
// Hazır notlar: dokununca nota eklenir, yeniden dokununca çıkar.
const noteParts = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
const flip = (s, n) => { const p = noteParts(s); return (p.includes(n) ? p.filter((x) => x !== n) : [...p, n]).join(', '); };
const noteField = (input) => {
  const list = state.settings.quick_notes ?? []; if (!list.length) return field('Not', input);
  const row = h('div', { class: 'notlar' }, list.map((n) => h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => { const v = flip(input.value, n); input.value = v && `${v}, `.slice(0, 200); mark(); } }, n)));
  const mark = () => { for (const b of row.children) b.setAttribute('aria-pressed', String(noteParts(input.value).includes(b.textContent))); };
  if (input.value.trim()) input.value = `${input.value}, `; // üstüne yazılan not bitişik olmasın; sondaki virgülü sunucu atar
  input.addEventListener('input', mark); mark();
  return [field('Not', input), row];
};
export const age = (d) => { const m = Math.max(0, Math.floor((Date.now() - new Date(d)) / 60000)); return m < 60 ? `${m} dk` : `${Math.floor(m / 60)} sa ${m % 60} dk`; };
export const isOpen = () => !!table;

export async function load() {
  if (!table) return api('/tables');
  const [order, menu] = await Promise.all([
    table.id ? api(`/tables/${table.id}/order`) : table.orderId ? api(`/orders/${table.orderId}`) : null, api('/menu')]);
  return { order: order?.status === 'open' ? order : null, menu };
}
// Yeni al götür veya paket: kayıtlı müşteri seçilirse adı ve adresi hazır gelir.
export function newOrder(type, ui, initial = '') {
  const start = (c) => {
    const label = h('input', { maxlength: 60, autocomplete: 'off', value: c?.name ?? '', placeholder: type === 'delivery' ? '' : 'İsteğe bağlı', readonly: !!c });
    const saved = c?.addresses?.length ? select([...c.addresses.map((a) => [a.address, `${a.label}: ${a.address}`]), ['', 'Başka adres']]) : null;
    const address = h('textarea', { rows: 2, maxlength: 300 });
    const other = field('Adres', address);
    if (saved) { other.hidden = true; saved.addEventListener('change', () => { other.hidden = saved.value !== ''; }); }
    const note = h('input', { maxlength: 300, autocomplete: 'off', placeholder: 'Zil, kat, tarif' });
    formDialog(type === 'delivery' ? 'Yeni paket' : 'Yeni al götür', [field('Müşteri', label), type === 'delivery' ? [saved ? field('Kayıtlı adres', saved) : null, other, field('Teslimat notu', note)] : null], () => {
      const a = saved?.value || address.value.trim();
      if (type === 'delivery' && !a) throw new Error('Adres yazın');
      ui.openOrder({ takeaway: true, type, label: label.value, customer_id: c?.id, address: a, delivery_note: note.value, name: label.value || (type === 'delivery' ? 'Paket' : 'Al götür') });
    }, 'Ürün seç');
  };
  // Al götür doğrudan ürün ekranına açılır; isim ve müşteri orada istenirse eklenir.
  if (type === 'takeaway' && !initial) return ui.openOrder(counter());
  if (!can('customers')) return start(null);
  pickCustomer(start, initial, () => start(null));
}
export const render = (data, ui) => (table ? renderOrder(data, ui) : renderTables(data, ui));
// Al götür: açık adisyonlar ve yeni sipariş.
export function renderTakeaway({ takeaway }, ui) {
  scan = null; const list = takeaway.filter((t) => t.type !== 'delivery'); const flag = (t) => (t.unsent ? h('span', { class: 'unsent' }, 'Gönderilmedi') : t.billed ? h('span', { class: 'unsent istendi' }, 'Hesap istendi') : null);
  return [h('div', { class: 'spread head' }, h('h1', {}, 'Al Götür'), h('div', { class: 'row' }, h('span', { class: 'durum-cip dolu' }, 'Açık', h('b', {}, String(list.length))))), h('section', {}, h('div', { class: 'tables genis-kart' },
    can('order') ? h('button', { class: 'table yeni', onclick: () => newOrder('takeaway', ui) }, h('b', {}, '+'), h('span', {}, 'Yeni al götür')) : null,
    list.map((t) => h('button', { class: `table busy${t.billed ? ' billed' : ''}`, onclick: () => ui.openOrder({ orderId: t.order_id, name: t.name }) }, h('div', { class: 'ust' }, h('b', {}, t.name), h('span', { class: 'muted' }, age(t.opened_at))), flag(t) ?? h('span', { class: 'muted' }, `Adisyon ${t.order_no}`), h('span', { class: 'num' }, tl(t.due))))))];
}

function renderTables(data, ui) {
  const { tables } = data;
  scan = null;
  const open = (t) => () => {
    const go = (guests) => { openOrder({ ...t, guests }); ui.reload(); };
    if (!state.settings.ask_guests || !t.id || t.order_id || !can('order')) return go();
    const n = h('input', { type: 'number', min: 1, max: 500, required: true, value: 10 });
    dialog(`${t.area} ${t.name}`, (close) => h('form', { onsubmit: (e) => { e.preventDefault(); close(); go(Number(n.value)); } }, h('h2', {}, `${t.area} ${t.name}, kaç kişi?`),
      h('div', { class: 'keys' }, [1, 2, 3, 4, 5, 6, 7, 8, 9].map((x) => h('button', { type: 'button', 'aria-label': `${x} kişi`, onclick: () => { close(); go(x); } }, String(x)))),
      field('Kaç kişi? (9\'dan fazlaysa)', n), h('div', { class: 'actions' }, h('button', { type: 'button', onclick: close }, 'Vazgeç'), h('button', {}, 'Masayı aç'))));
  };
  const areas = tables.reduce((m, t) => m.set(t.area, [...(m.get(t.area) ?? []), t]), new Map());
  const unsent = h('span', { class: 'unsent' }, 'Gönderilmedi');
  const billed = h('span', { class: 'unsent istendi' }, 'Hesap istendi');
  const card = (name, due, busy, onclick, r, t = {}) => h('button', { class: `table${busy ? ' busy' : r ? ' reserved' : ''}${t.billed ? ' billed' : ''}`, onclick }, h('div', { class: 'ust' }, h('b', {}, name), busy ? h('span', { class: 'muted' }, age(t.opened_at)) : null), t.unsent ? unsent.cloneNode(true) : t.billed ? billed.cloneNode(true) : null,
    busy ? h('span', { class: 'num' }, tl(due)) : h('span', { class: 'muted' }, r ? `${clock(r.at)} ${r.name}, ${r.party} kişi` : 'Boş'));
  const n = { dolu: tables.filter((t) => t.order_id && !t.billed).length, istendi: tables.filter((t) => t.billed).length, rezerve: tables.filter((t) => !t.order_id && t.reservation).length };
  const chip = (cls, label, x) => h('span', { class: `durum-cip ${cls}` }, label, h('b', {}, String(x)));
  return [
    h('div', { class: 'spread wrap head' }, h('h1', {}, 'Masalar'), h('div', { class: 'row wrap' }, chip('bos', 'Boş', tables.filter((t) => !t.order_id && !t.reservation).length), chip('dolu', 'Dolu', n.dolu), chip('istendi', 'Hesap istendi', n.istendi), chip('rezerve', 'Rezerve', n.rezerve))),
    areas.size > 1 ? h('div', { class: 'alan-sec', role: 'group', 'aria-label': 'Alan' }, [null, ...areas.keys()].map((a) => h('button', { 'aria-pressed': String(a === (areas.has(area) ? area : null)), onclick: () => { area = a; ui.show(data, true); } },
      a ?? 'Hepsi', h('small', {}, `${tables.filter((t) => t.order_id && (!a || t.area === a)).length} dolu`)))) : null,
    ...[...areas].filter(([a]) => !areas.has(area) || a === area).map(([a, list]) => h('section', {},
      h('h2', {}, a, ' ', h('span', { class: 'muted' }, `${list.filter((t) => t.order_id).length}/${list.length} dolu`)),
      h('div', { class: 'tables' }, list.map((t) => card(t.name, t.due, t.order_id, open(t), t.reservation, t))))),
  ];
}

const once = (fn) => { let busy = false; return async () => { if (busy) return; busy = true; try { await fn(); } finally { busy = false; } }; }; // iki kez dokunuş tek işlem
const optionText = (i) => i.options.map((o) => o.name).join(', ');

function renderOrder({ order, menu }, ui) {
  const back = () => { times = 1; portion = null; openOrder(null); ui.reload(); };
  const update = (o) => {
    if (o.status !== 'open') {
      const p = o.payments.filter((x) => !x.refund_of && !x.refunded).pop(); const other = p?.method === 'cash' ? 'card' : 'cash';
      const fix = o.status === 'paid' && ['cash', 'card'].includes(p?.method) && !fiscalOn() && can('refund');
      toast(o.status === 'cancelled' ? 'Adisyon boşaldı' : `${o.type === 'takeaway' ? `Sipariş no ${o.order_no}. ` : ''}Hesap kapandı${p ? `: ${METHOD[p.method]} ${tl(p.amount)}` : ''}`, fix ? [`${METHOD[other]} olarak düzelt`, guard(async () => { await api(`/payments/${p.id}/refund`, { method: other }); toast(`${METHOD[other]} olarak düzeltildi`); })] : null);
      openOrder(table.counter ? counter() : null); ui.reload(); return;
    }
    if (!table.id) table = { orderId: o.id, name: o.customer_label || o.table_name, counter: table.counter };
    ui.show({ order: o, menu });
  };
  const act = (path, body) => guard(async () => update(await api(path, body)));
  const type = table.id ? 'table' : order?.type ?? table.type ?? 'takeaway';
  const products = menu.products.filter((p) => p.active && (p.channel === 'all' || (p.channel === 'table') === (type === 'table')));
  const priceOf = (p) => (type !== 'table' && p.takeaway_price != null ? p.takeaway_price : p.price);
  const cats = menu.categories.filter((c) => products.some((p) => p.category_id === c.id));
  // Son 30 günün en çok satanları ilk sırada: çoğu ürün kategori seçmeden tek dokunuşla eklenir.
  const top = (menu.top ?? []).map((id) => products.find((p) => p.id === id)).filter(Boolean);
  if (top.length >= 4) cats.unshift({ id: 'top', name: 'Sık satılan' });
  // Küçük menünün tamamı tek ekrana sığar.
  if (products.length <= 40 && cats.length > 1) cats.push({ id: 'all', name: 'Hepsi' });
  if (!cats.some((c) => c.id === category)) category = cats.at(-1)?.id === 'all' ? 'all' : cats[0]?.id;
  const items = order?.items ?? [];
  const waiting = items.some((i) => i.status !== 'void' && i.kitchen_status === 'new');
  const due = order ? order.total - order.paid : 0;

  const send = (p, extra = {}) => {
    const path = table.id ? `/tables/${table.id}/items` : table.orderId ? `/orders/${table.orderId}/items` : '/takeaway/items';
    return api(path, { product_id: p.id, qty: 1, ...(table.takeaway && { type: table.type, label: table.label, customer_id: table.customer_id, address: table.address, delivery_note: table.delivery_note }), ...extra });
  };
  const add = guard(async (p, extra, n = times) => {
    if (portion && p.half_price == null) { portion = null; throw new Error(`${p.name}: yarım porsiyon fiyatı girilmemiş (Menü)`); }
    let o = await send(p, { qty: extra?.weight ? 1 : n, ...(portion && { portion }), ...extra });
    times = 1; portion = null; lastAdded = p.id;
    if (table.guests && !o.guests) { const { guests } = table; delete table.guests; o = await api(`/orders/${o.id}/info`, { guests }); }
    update(o);
  });
  // Adisyondaki satırdan bir adet daha: aynı porsiyon ve notla.
  const again = (i) => {
    const p = products.find((x) => x.id === i.product_id);
    if (!p || p.sold_out) return toast(`${i.product_name} ${p ? 'tükendi' : 'satışta değil'}`);
    const size = { 'Yarım porsiyon': 0.5, 'Bir buçuk porsiyon': 1.5 }[i.options[0]?.name]; const at = []; let k = size ? 1 : 0;
    p.options.forEach((g, gi) => { for (let n = 0; k < i.options.length && (g.multi || !n); n++) { const ci = g.choices.findIndex((x) => x.name === i.options[k].name); if (ci < 0) break; at.push([gi, ci]); k++; } });
    return p.unit === 'kg' || k < i.options.length ? choose(p) : add(p, { note: i.note, options: at, portion: size }, 1);
  };
  const choose = (p, weight) => {
    if (soldOutMode) {
      const post = (path, body) => guard(async () => { await api(`/products/${p.id}/${path}`, body); ui.reload(); });
      if (p.sold_out || p.remaining !== null) return post('sold-out', { sold_out: false })();
      const n = h('input', { type: 'number', min: 0, max: 100000, value: 0, required: true });
      return formDialog(p.name, [field('Kalan porsiyon (0 = tükendi)', n), h('p', { class: 'muted' }, 'Satıldıkça azalır, bitince ürün kendiliğinden kapanır.')], () => post('remaining', { remaining: Number(n.value) })());
    }
    const grams = p.unit === 'kg' && !weight ? h('input', { type: 'number', min: 1, max: 100000, required: true, inputmode: 'numeric' }) : null;
    if (!p.options.length && !grams) return add(p, { weight });
    // Tek seçimlik tek grup (porsiyon gibi): seçeneğe dokununca eklenir.
    const [only] = p.options;
    if (!grams && p.options.length === 1 && only.required && !only.multi) {
      const memo = h('input', { maxlength: 200, autocomplete: 'off', placeholder: 'Örn. az pişmiş' });
      return dialog(p.name, (close) => h('div', { class: 'stack' }, h('h2', {}, p.name), noteField(memo), only.choices.map((c, ci) => {
        const out = c.product_id && menu.products.some((x) => x.id === c.product_id && (x.sold_out || !x.active));
        return h('button', { class: 'pick', disabled: out, onclick: () => { close(); add(p, { weight, note: memo.value, options: [[0, ci]] }); } }, h('span', {}, c.name, out ? ' (tükendi)' : ''), h('span', { class: 'num muted' }, tl(priceOf(p) + c.price)));
      }), h('button', { class: 'quiet', onclick: close }, 'Vazgeç')));
    }
    const inputs = p.options.map((g, gi) => g.choices.map((c, ci) => ({
      at: [gi, ci], price: c.price, out: c.product_id && menu.products.some((x) => x.id === c.product_id && (x.sold_out || !x.active)),
      input: h('input', { type: g.multi ? 'checkbox' : 'radio', name: `g${gi}`, checked: g.required && !g.multi && ci === 0 }), label: c.name,
    })));
    const note = h('input', { maxlength: 200, autocomplete: 'off', placeholder: 'Örn. az pişmiş' });
    inputs.forEach((g) => g.forEach((x) => { if (x.out) { x.input.disabled = true; x.input.checked = false; x.label += ' (tükendi)'; } }));
    formDialog(p.name, [
      grams ? field('Tartılan (gram)', grams) : null,
      p.options.map((g, gi) => h('fieldset', {}, h('legend', {}, g.name, g.count ? ` (${g.required ? '' : 'en çok '}${g.count} seçin)` : g.required ? '' : ' (isteğe bağlı)'),
        inputs[gi].map((x) => h('label', { class: 'check' }, x.input, x.label, x.price ? h('span', { class: 'muted' }, `+${tl(x.price)}`) : null)))),
      noteField(note),
    ], () => add(p, { weight: grams ? Number(grams.value) : weight, note: note.value, options: inputs.flat().filter((x) => x.input.checked).map((x) => x.at) }), 'Ekle');
  };

  scan = (code) => {
    const c = code.trim().toLowerCase();
    // Terazi barkodu: ön ek + 5 hane ürün + 5 hane gram + kontrol hanesi.
    if (/^\d{13}$/.test(c) && c.startsWith(state.settings.scale_prefix)) {
      const p = products.find((x) => x.unit === 'kg' && x.barcode && Number(x.barcode) === Number(c.slice(2, 7)));
      if (p) return choose(p, Number(c.slice(7, 12)));
    }
    const p = products.find((x) => x.barcode?.toLowerCase() === c);
    if (!p) return toast(`Barkod bulunamadı: ${code}`);
    if (p.sold_out) return toast(`${p.name} tükendi`);
    choose(p);
  };
  const withReason = (title, info, reasons, run) => dialog(title, (close) => h('div', { class: 'stack' }, h('h2', {}, title), h('p', { class: 'muted' }, info),
    reasons.map((reason) => h('button', { onclick: () => { close(); run(reason); } }, reason)), h('button', { class: 'quiet', onclick: close }, 'Vazgeç')));
  const voidItem = (i) => {
    if (i.kitchen_status === 'new') return act(`/items/${i.id}/void`, { qty: 1 })();
    withReason(`1 × ${i.product_name} iptal edilsin mi?`, 'Ürün mutfağa gönderilmiş. Sebep rapora işlenir.', state.settings.void_reasons,
      (reason) => act(`/items/${i.id}/void`, { qty: 1, reason })());
  };
  const writeNote = (i) => {
    const note = h('input', { value: i.note, maxlength: 200, autocomplete: 'off' });
    formDialog(`${i.product_name} notu`, [noteField(note)], async () => update(await api(`/items/${i.id}/note`, { note: note.value })));
  };
  const itemMenu = (i) => dialog(i.product_name, (close) => {
    const run = (fn) => () => { close(); fn(); };
    return h('div', { class: 'stack' }, h('h2', {}, `${i.qty} × ${i.product_name}`),
      i.kitchen_status === 'new' && i.status === 'active' ? h('button', { onclick: run(() => writeNote(i)) }, 'Not yaz') : null,
      i.kitchen_status === 'new' && i.status === 'active' && state.settings.quick_notes?.length ? h('div', { class: 'notlar' }, state.settings.quick_notes.map((n) => h('button', { 'aria-pressed': String(noteParts(i.note).includes(n)), onclick: run(act(`/items/${i.id}/note`, { note: flip(i.note, n).slice(0, 200) })) }, n))) : null,
      i.status === 'active' && i.kitchen_status === 'new' && table.id ? h('button', { onclick: run(() => {
        const c = select([1, 2, 3, 4, 5].map((n) => [String(n), `${n}. servis`]), String(i.course));
        formDialog('Servis sırası', [field('Ne zaman çıksın', c), h('p', { class: 'muted' }, 'İlk servis hemen hazırlanır, sonrakiler Marş ver deyince.')], async () => update(await api(`/items/${i.id}/course`, { course: Number(c.value) })));
      }) }, `Servis sırası: ${i.course}`) : null,
      i.status === 'active' && can('price') ? h('button', { onclick: run(() => {
        const price = h('input', { inputmode: 'decimal', value: plain(i.unit_price), autocomplete: 'off', required: true }); const reason = h('input', { maxlength: 200, autocomplete: 'off', required: true });
        formDialog('Fiyatı değiştir', [field('Birim fiyat (TL)', price), field('Sebep', reason)], async () => update(await api(`/items/${i.id}/price`, { price: needTl(price, 'Fiyat'), reason: reason.value })));
      }) }, 'Fiyatı değiştir') : null,
      i.status === 'active' && order.customer?.stamps?.free && menu.products.find((p) => p.id === i.product_id)?.category_id === order.customer.stamps.category_id
        ? h('button', { onclick: run(act(`/items/${i.id}/stamp`, {})) }, 'Damga hakkını kullan (1 adet)') : null,
      i.status === 'active' && can('comp') ? h('button', { onclick: run(() => withReason(`1 × ${i.product_name} ikram edilsin mi?`, 'Tutarı hesaptan düşer.',
        ['Misafir memnuniyeti', 'Gecikme', 'Müdavim'], (reason) => act(`/items/${i.id}/comp`, { qty: 1, reason })())) }, '1 adet ikram et') : null,
      h('button', { class: 'danger', onclick: run(() => voidItem(i)) }, '1 adet iptal et'),
      h('button', { class: 'quiet', onclick: close }, 'Kapat'));
  });

  const discount = () => {
    const kind = select([['percent', 'Yüzde (%)'], ['amount', 'Tutar (TL)']], order.discount_kind ?? 'percent');
    const value = h('input', { inputmode: 'decimal', autocomplete: 'off', value: order.discount_kind === 'amount' ? plain(order.discount_value) : order.discount_value || '' });
    const reason = h('input', { maxlength: 200, autocomplete: 'off', value: order.discount_reason ?? '' });
    formDialog('İndirim', [field('Tür', kind), field('Miktar (0 yazarsanız indirim kalkar)', value), field('Sebep', reason)], async () => {
      const v = kind.value === 'percent' ? Number(value.value || 0) : needTl(value);
      update(await api(`/orders/${order.id}/discount`, { kind: kind.value, value: v, reason: reason.value }));
    }, 'Uygula');
  };
  const staffMeal = guard(async () => { const list = await api('/staff-meals'); const set = (user_id) => act(`/orders/${order.id}/staff-meal`, { user_id })();
    dialog('Personel yemeği', (close) => h('div', { class: 'stack' }, h('h2', {}, 'Kimin yemeği?'), h('p', { class: 'muted' }, 'Günlük hakkı kadar hesaptan düşer, üstü normal ödenir.'), list.map((u) => h('button', { class: 'pick', disabled: u.remaining <= 0, onclick: () => { close(); set(u.id); } }, h('span', {}, u.name), h('span', { class: 'num muted' }, u.remaining > 0 ? `${tl(u.remaining)} hakkı var` : 'Bugün kullandı'))),
      /^Personel yemeği: /.test(order.discount_reason ?? '') ? h('button', { class: 'danger', onclick: () => { close(); set(null); } }, 'Personel yemeğini kaldır') : null, h('button', { class: 'quiet', onclick: close }, 'Vazgeç'))); });
  const exempt = () => {
    if (order.exempt) return formDialog('KDV istisnası kaldırılsın mı?', [h('p', {}, 'Fiyatlar eski hâline döner, sonra ürün ekleyip çıkarabilirsiniz.')], async () => update(await api(`/orders/${order.id}/exempt`, { on: false })), 'Kaldır');
    const name = h('input', { maxlength: 120, autocomplete: 'off', required: true }); const doc = h('input', { maxlength: 60, autocomplete: 'off', required: true });
    formDialog('KDV istisnası (diplomatik)', [h('p', { class: 'muted' }, 'Önce bütün ürünleri ekleyin. İstisna belgesinin aslını görün; faturayı istisna koduyla kesin.'), field('Ad veya temsilcilik', name), field('İstisna belgesi veya kimlik kartı no', doc)], async () => update(await api(`/orders/${order.id}/exempt`, { name: name.value, doc_no: doc.value })), 'KDV’siz yap');
  };
  // İndirim düğmesi: başka hesap işlemi açıksa önce seçtirir.
  const cuts = () => [can('discount') && ['İndirim yap', discount], can('comp') && state.settings.staff_meal > 0 && ['Personel yemeği', staffMeal], can('price') && (state.settings.exempt_sales || order?.exempt) && [order?.exempt ? 'KDV istisnasını kaldır' : 'KDV istisnası (diplomatik)', exempt]].filter(Boolean);
  const cut = () => { const list = cuts(); if (list.length === 1) return list[0][1](); dialog('Hesap işlemleri', (close) => h('div', { class: 'stack' }, h('h2', {}, 'Hesap işlemleri'), list.map(([label, fn]) => h('button', { onclick: () => { close(); fn(); } }, label)), h('button', { class: 'quiet', onclick: close }, 'Vazgeç'))); };
  // Masa seçimi: bütün hesap ya da yalnız seçilen ürünler (only: [{ id, qty }]) taşınır.
  const move = guard(async (only = null) => {
    const { tables } = await api('/tables');
    const targets = tables.filter((t) => t.id !== table.id);
    // Dolu masaya taşımak iki hesabı birleştirir; yanlış dokunuşa karşı sorulur.
    const run = guard(async (t) => {
      if (only) { const o = await api(`/orders/${order.id}/move-items`, { table_id: t.id, items: only }); toast(`${only.reduce((n, x) => n + x.qty, 0)} ürün ${t.area} ${t.name} masasına taşındı`); return update(o); }
      await api(`/orders/${order.id}/move`, { table_id: t.id, reason: '' });
      table = t; toast(`${t.area} ${t.name} masasına ${t.order_id ? 'birleştirildi' : 'taşındı'}`); ui.reload();
    });
    const areas = targets.reduce((m, t) => m.set(t.area, [...(m.get(t.area) ?? []), t]), new Map()); const live = items.filter((i) => i.status !== 'void');
    dialog('Masa taşı veya birleştir', (close) => h('div', { class: 'stack' }, h('h2', {}, only ? 'Ürünler hangi masaya?' : `${order.table_name}: hangi masaya?`),
      !only && live.reduce((n, i) => n + i.qty, 0) > 1 ? h('button', { onclick: () => { close(); pickItems(live); } }, 'Yalnız bazı ürünleri taşı') : null,
      [...areas].map(([a, list]) => [h('b', {}, a), h('div', { class: 'masalar' }, list.map((t) =>
        h('button', { class: t.order_id && 'dolu', 'aria-label': `${a} ${t.name}${t.order_id ? ', dolu' : ''}`, onclick: () => { close(); if (t.order_id && !only) formDialog(`${a} ${t.name} ile birleştirilsin mi?`, [h('p', {}, `Bu hesap, o masanın ${tl(t.due)} tutarındaki hesabına eklenir.`)], () => run(t), 'Birleştir'); else run(t); } }, t.name)))]),
      h('p', { class: 'muted' }, 'Renkli masalar dolu.'), h('button', { class: 'quiet', onclick: close }, 'Vazgeç')));
  });
  const pickItems = (live) => dialog('Hangi ürünler taşınsın?', (close) => {
    const n = new Map(live.map((i) => [i.id, 0])); const box = h('div', { class: 'stack' }); const next = h('button', { class: 'primary' }, 'Masa seç');
    const draw = () => { box.replaceChildren(...live.map((i) => h('div', { class: 'spread tasi' }, h('button', { class: 'pick', 'aria-pressed': String(n.get(i.id) > 0), onclick: () => { n.set(i.id, n.get(i.id) ? 0 : i.qty); draw(); } }, h('span', {}, itemName(i)), h('span', { class: 'num' }, `${n.get(i.id)} / ${i.qty}`)),
      i.qty > 1 ? [h('button', { 'aria-label': `${i.product_name} azalt`, disabled: !n.get(i.id), onclick: () => { n.set(i.id, n.get(i.id) - 1); draw(); } }, '−'), h('button', { 'aria-label': `${i.product_name} artır`, disabled: n.get(i.id) >= i.qty, onclick: () => { n.set(i.id, n.get(i.id) + 1); draw(); } }, '+')] : null)));
      next.disabled = ![...n.values()].some(Boolean); };
    next.addEventListener('click', () => { const list = [...n].filter(([, q]) => q).map(([id, qty]) => ({ id, qty })); close(); move(live.every((i) => n.get(i.id) === i.qty) ? null : list); });
    draw(); return h('div', { class: 'stack' }, h('h2', {}, 'Hangi ürünler taşınsın?'), h('p', { class: 'muted' }, 'Ürüne dokunun; adedi − ve + ile ayarlayın.'), box, h('div', { class: 'actions' }, h('button', { onclick: close }, 'Vazgeç'), next));
  });
  const voucher = () => { const code = h('input', { maxlength: 40, autocomplete: 'off', required: true, style: 'text-transform:uppercase' }); formDialog('Kupon', [field('Kupon kodu', code)], async () => update(await api(`/orders/${order.id}/voucher`, { code: code.value })), 'Uygula'); };
  const info = guard(async () => {
    const { users } = can('table_move') ? await api('/session') : { users: [] };
    const guests = h('input', { type: 'number', min: 1, max: 500, value: order.guests ?? '' }); const waiter = select([['', order.opened_by ?? 'Değiştirme'], ...users.filter((u) => u.name !== order.opened_by).map((u) => [u.id, u.name])]);
    formDialog('Kişi sayısı ve garson', [field('Kişi sayısı', guests), users.length ? field('Adisyonun garsonu', waiter) : null], async () => update(await api(`/orders/${order.id}/info`, { guests: guests.value ? Number(guests.value) : null, waiter_id: waiter.value || null })));
  });
  const print = guard(async () => {
    const r = await api(`/orders/${order.id}/receipt`, {});
    if (r.queued) toast('Hesap fişi yazıcıya gönderildi'); else printInBrowser(r.lines);
  });
  // Adisyon işlemleri hep aynı yerde durur; adisyon yokken soluk görünür.
  const fresh = items.filter((i) => i.status === 'active' && i.kitchen_status === 'new');
  const customer = () => pickCustomer((c) => (order ? guard(async () => update(await api(`/orders/${order.id}/customer`, { customer_id: c.id })))() : (table.customer_id = c.id, table.label = table.name = c.name, ui.reload())));
  const tool = (label, fn, on, cls = '') => h('button', { class: cls, disabled: !on, onclick: fn }, label);
  const tools = () => h('div', { class: 'islemler', role: 'group', 'aria-label': 'Adisyon işlemleri' },
    tool(table.id ? '‹ Masalar' : '‹ Geri', back, true, 'geri'),
    can('order') ? tool('Not', () => writeNote(fresh.find((i) => i.product_id === lastAdded) ?? fresh.at(-1)), fresh.length, 'not') : null,
    can('customers') ? tool(order?.customer?.name ?? 'Müşteri', customer, order || table.takeaway) : null,
    cuts().length ? tool(can('discount') || cuts().length > 1 ? 'İndirim' : cuts()[0][0], cut, order) : null, tool('Kupon', voucher, order && !order.discount_kind),
    table.id ? tool('Kişi, garson', info, order) : null,
    can('table_move') ? tool(table.id ? 'Taşı, birleştir' : 'Masaya aktar', () => move(), order) : null,
    can('refund') ? tool('Ödemeler', () => paymentsDialog(order, update), order?.payments.length) : null,
    can('order') ? h('button', { 'aria-pressed': String(soldOutMode), onclick: () => { soldOutMode = !soldOutMode; ui.show({ order, menu }, true); } }, soldOutMode ? 'Tükendi: ürüne dokun' : 'Tükendi') : null);
  const free = order && due === 0 && items.some((i) => i.status !== 'void');

  const search = h('input', { id: 'search', type: 'search', placeholder: 'Ürün ara veya barkod okut', 'aria-label': 'Ürün ara', autocomplete: 'off', value: query });
  const tone = (id) => { const i = menu.categories.findIndex((c) => c.id === id); return i < 0 ? 0 : (i % 7) + 1; }; // her kategorinin rengi sabittir
  const grid = h('div', { class: 'products' });
  const fill = () => {
    const q = query.trim().toLocaleLowerCase('tr');
    const list = products.filter((p) => (q ? p.name.toLocaleLowerCase('tr').includes(q) || p.barcode?.toLowerCase() === q : category === 'all' || p.category_id === category));
    if (!q && category === 'all') list.sort((a, b) => cats.findIndex((c) => c.id === a.category_id) - cats.findIndex((c) => c.id === b.category_id));
    if (!q && category === 'top') list.push(...top);
    grid.replaceChildren(...list.map((p) => h('button', { class: `renk-${tone(p.category_id)}${p.sold_out ? ' out' : ''}`, disabled: !can('order') || (p.sold_out && !soldOutMode), onclick: () => choose(p) }, h('span', {}, p.name),
      h('span', { class: 'num muted' }, p.sold_out ? 'Tükendi' : `${tl(priceOf(p))}${p.unit === 'kg' ? ' / kg' : ''}`, p.options.length ? ' +' : '', p.remaining !== null && !p.sold_out ? h('b', { class: 'bad' }, ` ${p.remaining} kaldı`) : null))),
    ...(list.length ? [] : [h('p', { class: 'muted' }, 'Ürün bulunamadı.')]));
    return list;
  };
  search.addEventListener('input', () => { query = search.value; fill(); });
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !query.trim()) return;
    e.preventDefault(); const q = query.trim(); const list = fill(); query = search.value = ''; fill();
    if (/^\d{4,}$/.test(q) || list.length !== 1) return scan(q);
    if (!list[0].sold_out) choose(list[0]);
  });
  // Ekran yenilenirken arama kutusundaki imleç kaybolmasın.
  if (document.activeElement?.id === 'search') queueMicrotask(() => search.focus());
  fill();
  showCustomer(order && { name: state.settings.restaurant_name, items: items.filter((i) => i.status !== 'void').map((i) => ({ name: itemName(i), qty: i.qty, total: i.status === 'comp' ? 0 : i.unit_price * i.qty })), discount: order.discount, paid: order.paid, due });
  // Masa ve paket siparişi gidince masalara dönülür, al götür ödeme için açık kalır; servis sırası bekleyen varsa adisyonda kalınır.
  const sendAll = once(guard(async () => {
    const o = await api(`/orders/${order.id}/send`, {});
    if (type === 'takeaway' || o.items.some((i) => i.status !== 'void' && i.kitchen_status === 'sent' && !i.fired)) return update(o);
    toast(`${table.id ? `${table.area} ` : ''}${table.name}: mutfağa gönderildi`); back();
  }));
  const attempt = {};
  const quick = (method) => once(guard(async () => { attempt[method] ??= newId(); update(await api(`/orders/${order.id}/payments`, { id: attempt[method], method, amount: due })); }));
  const quickPay = state.settings.quick_pay && !fiscalOn() && due > 0 && !(state.settings.invoice_limit > 0 && order.total > state.settings.invoice_limit);
  // Ödeme düğmeleri hep görünür: tek dokunuş ayarı açıksa hesap hemen kapanır, değilse tutar onaylanır.
  const payBy = (method) => (quickPay && method !== 'meal' ? quick(method) : () => payDialog(order, due, update, method));
  // Sıradaki ürünün adedi: 3'e dokun, ürüne dokun.
  const counts = h('div', { class: 'adetler', role: 'group', 'aria-label': 'Adet' });
  const setTimes = (n) => { times = n; drawCounts(); };
  const drawCounts = () => counts.replaceChildren(...[1, 2, 3, 4, 5, 6].map((n) => h('button', { 'aria-pressed': String(times === n), 'aria-label': `${n} adet`, onclick: () => setTimes(n) }, `${n}×`)),
    h('button', { 'aria-pressed': String(times > 6), onclick: () => {
      const n = h('input', { inputmode: 'numeric', value: String(times), maxlength: 3, autocomplete: 'off', class: 'buyuk-rakam' });
      formDialog('Kaç adet?', [h('div', { class: 'stack tuslu' }, n, numPad(() => n))], () => { const v = Number(n.value); if (!Number.isInteger(v) || v < 1) throw new Error('Adet yazın'); setTimes(v); }, 'Tamam');
    } }, times > 6 ? `${times}×` : 'Adet'),
    ...(products.some((p) => p.half_price != null) ? [[0.5, '½'], [1.5, '1½']].map(([v, label]) => h('button', { class: 'porsiyon', 'aria-pressed': String(portion === v), 'aria-label': v < 1 ? 'Yarım porsiyon' : 'Bir buçuk porsiyon', onclick: () => { portion = portion === v ? null : v; drawCounts(); } }, label)) : []));
  drawCounts();
  const held = items.filter((i) => i.status !== 'void' && i.kitchen_status === 'sent' && !i.fired);
  const c = order?.customer;
  return [h('div', { class: 'order' },
    h('div', { class: 'cats' }, h('button', { class: 'tel-geri', onclick: back }, '‹ Geri'), cats.map((c) => h('button', {
      class: `renk-${tone(c.id)}`,
      'aria-pressed': String(c.id === category), onclick: () => { category = c.id; query = ''; ui.show({ order, menu }, true); },
    }, c.name))),
    h('section', { class: 'menu' }, h('div', { class: 'ust-sira' }, can('order') ? counts : null, search), grid),
    tools(),
    h('section', { class: 'bill' },
      h('div', { class: 'spread' },
        h('div', {}, h('h1', {}, table.id ? `${table.area} ${table.name}` : table.name),
          h('span', { class: 'muted' }, order ? `Adisyon ${order.order_no}, ${clock(order.opened_at)}${order.opened_by ? `, ${order.opened_by}` : ''}${table.id && order.customer_label ? `, ${order.customer_label}` : ''}${order.guests ? `, ${order.guests} kişi` : ''}` : 'Ürün seçince adisyon açılır'),
          c && (c.tier || c.stamps || c.birthday_today) ? h('div', { class: 'muted' }, [c.tier && `${c.tier} müşteri`, c.stamps && (c.stamps.free ? `${c.stamps.free} ikram hakkı var` : `Damga ${c.stamps.count}/${c.stamps.every}`), c.birthday_today && 'Bugün doğum günü'].filter(Boolean).join(' · ')) : null),
        order ? h('button', { class: 'gecmis', onclick: () => orderHistory(order.id, order.order_no) }, 'Geçmiş') : null),
      table.takeaway && !order ? h('div', {}, h('input', { 'aria-label': 'İsim', placeholder: 'İsim (isteğe bağlı)', maxlength: 60, autocomplete: 'off', value: table.label, readonly: !!table.customer_id, oninput: (e) => { table.label = e.target.value; } })) : null,
      h('div', { class: 'lines' }, items.map((i) => h('div', { class: `line${i.status === 'void' ? ' void' : ''}` },
        i.status === 'void'
          ? h('div', {}, h('s', {}, `${i.qty} × ${itemName(i)}`), h('div', { class: 'muted' }, i.void_reason ? `İptal: ${i.void_reason}` : 'Silindi'))
          : h('button', { class: 'item', 'aria-label': `${i.product_name} işlemleri`, onclick: () => itemMenu(i) }, `${i.qty} × ${itemName(i)}`,
            h('span', { class: 'muted' }, [optionText(i), i.note, i.campaign, i.course > 1 && `${i.course}. servis`, i.served_at ? 'Teslim edildi' : i.kitchen_status === 'sent' && !i.fired ? 'Marş bekliyor' : { new: 'Gönderilmedi', sent: 'Mutfakta', ready: 'Hazır' }[i.kitchen_status]].filter(Boolean).join(' · '))),
        h('span', { class: 'num' }, i.status === 'comp' ? 'İkram' : i.deal_price != null ? 'Bedava' : tl(i.unit_price * i.qty)),
        i.status === 'active' ? h('button', { 'aria-label': `${i.product_name} 1 adet eksilt`, onclick: () => voidItem(i) }, '−') : h('span'),
        i.status === 'active' && can('order') ? h('button', { 'aria-label': `${i.product_name} 1 adet artır`, onclick: () => again(i) }, '+') : h('span')))),
      (order?.gifts ?? []).map((g) => h('button', { class: 'hediye', onclick: () => { const p = products.find((x) => x.id === g.product_id); if (!p || p.sold_out) return toast(`${g.name} ${p ? 'tükendi' : 'bu satışta yok'}`); if (p.options.length) choose(p); else add(p, {}, g.qty); } }, `Hediyeyi ekle: ${g.qty} × ${g.name}`, h('span', {}, g.campaign))),
      h('div', {},
        order?.exempt ? h('div', { class: 'spread muted' }, `KDV istisnası: ${order.exempt}`, h('span', {}, 'KDV’siz')) : null,
        order?.discount ? h('div', { class: 'spread muted' }, /^Personel yemeği: /.test(order.discount_reason ?? '') ? order.discount_reason : `İndirim${order.discount_kind === 'percent' ? ` %${order.discount_value}` : ''}`, h('span', { class: 'num' }, `−${tl(order.discount)}`)) : null,
        order?.paid ? h('div', { class: 'spread muted' }, 'Ödenen', h('span', { class: 'num' }, tl(order.paid))) : null,
        h('div', { class: 'spread total' }, order?.paid ? 'Kalan' : 'Toplam', h('span', { class: 'num' }, tl(due)))),
      h('div', { class: 'actions' },
        h('button', { class: 'big', disabled: !order, onclick: print }, 'Hesap yazdır'),
        h('button', { class: 'big onay', disabled: !waiting || !can('order'), onclick: sendAll }, 'Mutfağa gönder'),
        held.length && can('order') ? h('button', { class: 'wide onay', onclick: act(`/orders/${order.id}/fire`, {}) }, `Marş ver: ${Math.min(...held.map((i) => i.course))}. servis`) : null,
        !can('payment') ? null : free ? h('button', { class: 'wide big onay', onclick: act(`/orders/${order.id}/close`, {}) }, 'Hesabı kapat') : [
          h('button', { class: 'big tahsil', disabled: due <= 0, onclick: payBy('cash') }, 'Nakit'), h('button', { class: 'big tahsil', disabled: due <= 0, onclick: payBy('card') }, 'Kart'),
          state.settings.meal_cards.length ? h('button', { class: 'tahsil-acik', disabled: due <= 0, onclick: payBy('meal') }, 'Yemek kartı') : null,
          h('button', { class: `tahsil-acik${state.settings.meal_cards.length ? '' : ' wide'}`, disabled: due <= 0, onclick: () => payDialog(order, due, update) }, 'Böl, diğer')])),
    h('button', { class: 'ozet onay', onclick: () => document.querySelector('.bill').scrollIntoView({ behavior: 'smooth' }) }, h('span', {}, `${table.name}: ${items.filter((i) => i.status !== 'void').reduce((n, i) => n + i.qty, 0)} ürün`), h('b', { class: 'num' }, tl(due)))),
  ];
}

// Büyük rakam tuşları. İlk dokunuş hazır değerin üstüne yazar.
function numPad(target, extra = '') {
  let input = null;
  const put = (k) => () => {
    const el = target(); const first = input !== el; input = el;
    el.value = k === null ? (first ? '' : el.value.slice(0, -1)) : ((first ? '' : el.value) + k).slice(0, el.maxLength > 0 ? el.maxLength : 12);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const key = (label, k, name = label) => h('button', { type: 'button', 'aria-label': name, onclick: put(k) }, label);
  const box = h('div', { class: 'keys' }, [...'123456789'].map((k) => key(k, k)), extra ? key(extra, extra, 'Virgül') : key('00', '00'), key('0', '0'), key('⌫', null, 'Rakam sil'));
  box.restart = () => { input = null; };
  return box;
}

// only: adisyondaki Nakit, Kart veya Yemek kartı düğmesi; yalnız o yolla tam tutar sorulur.
function payDialog(order, due, update, only = null) {
  // Kimlik tutar/yönteme bağlı: aynı denemenin tekrarı çift ödeme olmaz.
  const attempts = new Map();
  dialog('Ödeme al', (close) => {
    const amount = h('input', { inputmode: 'decimal', value: plain(due), autocomplete: 'off', class: 'buyuk-rakam' });
    const received = h('input', { inputmode: 'decimal', autocomplete: 'off', placeholder: 'İsteğe bağlı' });
    const change = h('div', { class: 'spread para-ustu', 'aria-live': 'polite' });
    const calc = () => {
      const diff = (parseTl(received.value) ?? 0) - (parseTl(amount.value) ?? 0);
      change.replaceChildren(...(received.value.trim() && diff >= 0 ? ['Para üstü', h('b', { class: 'num' }, tl(diff))] : []));
      change.hidden = !change.children.length;
    };
    change.hidden = true;
    // Verilen banknota dokununca para üstü görünür.
    const notes = [...new Set([5000, 10000, 20000, 50000, 100000].map((n) => Math.ceil(due / n) * n))].filter((v) => v > due).slice(0, 4)
      .map((v) => h('button', { type: 'button', class: 'split banknot', 'aria-label': `${v / 100} TL verdi`, onclick: () => { received.value = plain(v); calc(); } }, `${(v / 100).toLocaleString('tr-TR')} verdi`));
    amount.addEventListener('input', calc);
    received.addEventListener('input', calc);
    // Fatura kesilecek satışa yazarkasa fişi kesilmez.
    const over = state.settings.invoice_limit > 0 && order.total > state.settings.invoice_limit;
    const bill = check('Fatura kesilecek (yazarkasaya fiş gönderme)', over);
    const c = order.customer;
    const meals = state.settings.meal_cards;
    const pay = guard(async (method, detail, label, extra = {}) => {
      const kurus = needTl(amount);
      if (!kurus || kurus > due) throw new Error(`En fazla ${tl(due)} tahsil edilebilir`);
      const device = fiscalOn() && !bill.value && ['cash', 'card', 'meal'].includes(method);
      const key = `${device}:${method}:${label}:${kurus}`;
      if (!attempts.has(key)) attempts.set(key, newId());
      buttons.forEach((b) => { b.disabled = true; });
      try {
        const body = { id: attempts.get(key), method, detail, amount: kurus, ...extra };
        if (device) {
          const send = guard(async () => watchJob(await api(`/orders/${order.id}/fiscal-payments`, { ...body, id: newId() }), handlers));
          const handlers = { done: (j) => update(j.order), again: send, bypass: guard(async () => update(await api(`/orders/${order.id}/payments`, { ...body, id: newId() }))) };
          const job = await api(`/orders/${order.id}/fiscal-payments`, body).catch((e) => { attempts.delete(key); throw e; });
          close(); return watchJob(job, handlers);
        }
        const o = await api(`/orders/${order.id}/payments`, body);
        close(); update(o);
        // Bölünen hesapta kalan kişi için ödeme penceresi yeniden açılır.
        if (o.status === 'open' && o.total > o.paid) { toast(`${tl(kurus)} alındı, kalan ${tl(o.total - o.paid)}`); payDialog(o, o.total - o.paid, update); return; }
        if (fiscalOn() && !bill.value) sendReceipt(order.id, (j) => update(j.order))();
      } finally { buttons.forEach((b) => { b.disabled = false; }); }
    });
    const buttons = [['cash', 'Nakit'], ['card', 'Kart'], ...meals.map((m) => ['meal', m]), ['online', 'Online ödendi'],
      ...(c && (c.balance < 0 || (c.credit_limit > 0 && can('account'))) ? [['account', c.balance < 0 ? `Karttan / kaporadan (${tl(-c.balance)})` : 'Veresiye']] : []), ...(c && c.points > 0 ? [['points', `Puan (${tl(c.points)})`]] : [])].map(([method, label], n) => h('button', { type: 'button', class: only && method === only ? 'onay big' : n < 2 ? 'tahsil big' : 'tahsil-acik', hidden: !!only && method !== only, onclick: () => pay(method, method === 'meal' ? label : undefined, label) }, only && only !== 'meal' ? `${tl(due)} ${label.toLocaleLowerCase('tr')} alındı` : label));
    // Döviz: kasaya TL karşılığı girer, para üstü TL verilir.
    const rates = state.settings.currencies ?? [];
    const cur = select(rates.map((x) => [x.code, `${x.code} (1 = ${tl(x.rate)})`])); const taken = h('input', { inputmode: 'decimal', autocomplete: 'off' }); const back = h('p', { class: 'muted', 'aria-live': 'polite' });
    const calcF = () => { const k = parseTl(taken.value); const r = rates.find((x) => x.code === cur.value); const v = k && Math.round((k * r.rate) / 100); const need = parseTl(amount.value) ?? 0; back.textContent = !v ? `${tl(need)} = ${plain(Math.ceil((need * 100) / r.rate))} ${r.code}` : v >= need ? `Karşılığı ${tl(v)}. Para üstü ${tl(v - need)}` : `Karşılığı ${tl(v)}: tahsil edilecek tutarı buna göre azaltın.`; };
    if (rates.length) { [cur, taken, amount].forEach((el) => el.addEventListener('input', calcF)); calcF(); }
    const foreign = rates.length ? h('details', {}, h('summary', {}, 'Dövizle öde'), h('div', { class: 'stack' }, field('Döviz', cur), field('Alınan döviz tutarı', taken), back, h('button', { type: 'button', onclick: guard(async () => pay('cash', undefined, `doviz${cur.value}${taken.value}`, { foreign: { code: cur.value, amount: needTl(taken, 'Döviz tutarı') } })) }, 'Döviz tahsil et'))) : null;
    // Ürün seçerek bölme: seçilenlerin indirim sonrası tutarı alana yazılır.
    const ratio = order.subtotal ? order.total / order.subtotal : 1;
    const units = order.items.filter((i) => i.status === 'active').flatMap((i) => Array.from({ length: Math.min(i.qty, 20) }, () => i));
    const boxes = units.map((i) => ({ i, input: h('input', { type: 'checkbox', onchange: () => {
      const sum = boxes.filter((b) => b.input.checked).reduce((a, b) => a + b.i.unit_price, 0);
      amount.value = plain(sum ? Math.min(due, Math.round(sum * ratio)) : due); calc();
    } }) }));
    const warn = [state.settings.invoice_limit && order.total > state.settings.invoice_limit ? h('p', { class: 'bad' }, `Hesap ${tl(state.settings.invoice_limit)} sınırını aşıyor: müşteriye fatura kesilmeli.`) : null, fiscalOn() ? bill.el : null];
    const head = h('div', { class: 'spread' }, h('h2', {}, only ? { cash: 'Nakit', card: 'Kart', meal: 'Yemek kartı' }[only] : 'Kalan'), h('span', { class: 'total num' }, tl(due)));
    if (only) return h('form', { class: 'hizli-odeme', onsubmit: (e) => e.preventDefault() }, head, warn, only === 'cash' ? [h('div', { class: 'notes' }, notes), change] : null,
      h('div', { class: only === 'meal' ? 'actions' : 'stack' }, buttons),
      h('div', { class: 'actions' }, h('button', { type: 'button', onclick: close }, 'Vazgeç'), h('button', { type: 'button', onclick: () => { close(); payDialog(order, due, update); } }, 'Tutarı değiştir')));
    // Rakam tuşları son dokunulan alana yazar.
    let active = amount; const pad = numPad(() => active, ',');
    for (const el of [amount, received]) el.addEventListener('focus', () => { if (active !== el) { active = el; pad.restart(); } });
    return h('form', { class: 'odeme-pencere', onsubmit: (e) => e.preventDefault() },
      h('div', { class: 'stack tuslu' }, head, field('Tahsil edilecek tutar', amount),
        h('div', { class: 'row' }, [['Tamamı', due], ['Yarısı', Math.ceil(due / 2)], ['Üçte biri', Math.ceil(due / 3)], order.guests > 1 ? [`Kişi başı (${order.guests})`, Math.min(due, Math.ceil(order.total / order.guests))] : ['Dörtte biri', Math.ceil(due / 4)]].map(([label, v]) =>
          h('button', { type: 'button', class: 'split', onclick: () => { amount.value = plain(v); pad.restart(); calc(); } }, label))),
        pad, field('Alınan nakit', received)),
      h('div', { class: 'stack' }, warn, h('div', { class: 'notes' }, notes), change, h('div', { class: 'actions' }, buttons),
        units.length > 1 ? h('details', {}, h('summary', {}, 'Ürün seçerek böl'), boxes.map((b) => h('label', { class: 'check' }, b.input, itemName(b.i), h('span', { class: 'muted num' }, tl(b.i.unit_price))))) : null,
        foreign, h('button', { type: 'button', onclick: close }, 'Vazgeç')));
  });
}

const METHOD = { cash: 'Nakit', card: 'Kart', meal: 'Yemek kartı', online: 'Online ödeme', account: 'Veresiye', points: 'Puan' };
export function paymentsDialog(order, done) {
  dialog('Ödemeler', (close) => {
    const run = (p, body) => guard(async () => { const o = await api(`/payments/${p.id}/refund`, body); close(); toast('Ödeme düzeltildi'); done(o); });
    return h('div', { class: 'stack' }, h('h2', {}, `${order.table_name}, adisyon ${order.order_no}`),
      order.payments.map((p) => {
        const other = p.method === 'cash' ? 'card' : 'cash';
        return h('div', { class: 'panel flat' },
          h('div', { class: 'spread' }, p.refund_of ? `${METHOD[p.method]} iadesi` : p.detail ?? METHOD[p.method], h('b', { class: 'num' }, tl(p.amount))),
          p.refund_of ? null : p.refunded ? h('span', { class: 'muted' }, 'İade edildi') : h('div', { class: 'actions' },
            ['cash', 'card'].includes(p.method) ? h('button', { onclick: run(p, { method: other }) }, `${METHOD[other]} olarak düzelt`) : null,
            h('button', { class: 'danger', onclick: () => {
              const reason = h('input', { maxlength: 200, autocomplete: 'off', required: true });
              formDialog(`${tl(p.amount)} iade edilsin mi?`, [field('Sebep', reason)], async () => {
                const o = await api(`/payments/${p.id}/refund`, { reason: reason.value }); close(); toast(fiscalOn() || order.fiscal_no ? 'Ödeme iade edildi. Fiş kesildiyse iadesini yazarkasadan, fatura kesildiyse iptalini Kasa ekranından yapın.' : 'Ödeme iade edildi'); done(o);
              }, 'İade et');
            } }, 'İade et')));
      }), h('button', { class: 'quiet', onclick: close }, 'Kapat'));
  });
}

// Ağ yazıcısı tanımlı değilse Windows'ta kurulu (USB dahil) yazıcıdan basar.
export function printInBrowser(lines) {
  const area = h('div', { id: 'print' }, lines.map((l) => (l.hr ? h('hr') : l.svg ? h('img', { alt: '', style: 'width:30mm;display:block;margin:2mm auto', src: `data:image/svg+xml,${encodeURIComponent(l.svg)}` }) : h('div', { class: `${l.center ? 'c ' : ''}${l.big ? 'b ' : ''}${l.bold ? 'w' : ''}` },
    h('span', {}, l.t || '\u00a0'), l.r ? h('span', {}, l.r) : null))));
  document.body.append(area);
  window.print();
  area.remove();
}

const ready = (list, ui) => once(guard(async () => {
  await Promise.all(list.map((i) => api(`/kitchen/${i.id}/ready`, {}))); ui.reload();
  toast(`${list[0].table_name}: ${list.length > 1 ? `${list.length} ürün` : list[0].product_name} hazır`, ['Geri al', guard(async () => { await Promise.all(list.map((i) => api(`/kitchen/${i.id}/undo`, {}))); ui.reload(); })]);
}));
export function renderKitchen(items, ui) {
  // Her mutfak ekranı kendi istasyonunu hatırlar (ızgara, bar...).
  const names = [...new Set([...items.map((i) => i.category), ...(station ? [station] : [])])].sort((a, b) => a.localeCompare(b, 'tr'));
  const filter = h('div', { class: 'cats head' }, [['', 'Tümü'], ...names.map((n) => [n, n])].map(([v, label]) => h('button', { 'aria-pressed': String(station === v), onclick: () => { station = v; localStorage.setItem('mutfak-istasyon', v); ui.reload(); } }, label)));
  items = items.filter((i) => !station || i.category === station);
  const orders = items.reduce((m, i) => m.set(i.order_id, [...(m.get(i.order_id) ?? []), i]), new Map());
  const title = h('div', { class: 'spread head' }, h('h1', {}, 'Mutfak'), h('span', { class: 'durum-cip dolu' }, 'Bekleyen', h('b', {}, String(orders.size))));
  if (!items.length) return [title, filter, h('p', { class: 'bos-ekran' }, 'Bekleyen sipariş yok.')];
  return [title, filter, h('div', { class: 'tickets' }, [...orders.values()].map((list) => {
    const min = Math.max(0, Math.floor((Date.now() - new Date((list.find((i) => i.fired) ?? list[0]).sent_at)) / 60000));
    return h('section', { class: `panel fis ${min >= 15 ? 'late' : min >= 8 ? 'orta' : 'taze'}` },
      h('div', { class: 'spread fis-bas' }, h('div', {}, h('h2', {}, list[0].table_name), list[0].customer_label ? h('small', {}, list[0].customer_label) : null), h('b', { class: 'num' }, `${min} dk`)),
      list.map((i) => h('div', { class: 'line' },
        h('div', {}, h('b', {}, `${i.qty} × `), itemName(i), i.course > 1 ? h('span', { class: 'muted' }, ` ${i.course}. servis`) : null, i.fired ? null : h('div', { class: 'note' }, 'Marş bekleyin'), i.options.length ? h('div', { class: 'muted' }, optionText(i)) : null, i.note ? h('div', { class: 'note' }, i.note) : null),
        h('button', { class: 'onay-acik', 'aria-label': `${i.product_name} hazır`, 'data-key': i.id, onclick: ready([i], ui) }, 'Hazır'))),
      list.filter((i) => i.fired).length > 1 ? h('button', { class: 'onay big all', 'data-key': `hepsi-${list[0].order_id}`, onclick: ready(list.filter((i) => i.fired), ui) }, 'Hepsi hazır') : null);
  }))];
}

// Mutfağın hazır dediği, garsonun henüz götürmediği ürünler.
export const showReady = guard(async (after) => {
  const list = await api('/kitchen?stage=ready');
  const groups = [...list.reduce((m, i) => m.set(i.order_id, [...(m.get(i.order_id) ?? []), i]), new Map()).values()];
  dialog('Servise hazır', (close) => {
    let left = groups.length;
    const served = (part, gone) => guard(async () => { await Promise.all(part.map((i) => api(`/kitchen/${i.id}/served`, {}))); gone(); after(); });
    return h('div', { class: 'stack' }, h('h2', {}, 'Servise hazır'), groups.length ? groups.map((g) => {
      const box = h('section', { class: 'panel flat' }); let rest = g;
      const drop = () => { box.remove(); if (!--left) close(); };
      box.append(h('div', { class: 'spread' }, h('b', {}, g[0].table_name), g.length > 1 ? h('button', { class: 'primary', 'data-key': `hepsi-${g[0].order_id}`, onclick: () => served(rest, drop)() }, 'Hepsi teslim edildi') : null),
        ...g.map((i) => { const row = h('div', { class: 'spread' }, h('span', {}, `${i.qty} × ${itemName(i)}`), h('button', { 'data-key': i.id, onclick: served([i], () => { row.remove(); rest = rest.filter((x) => x !== i); if (!rest.length) drop(); }) }, 'Teslim edildi')); return row; }));
      return box;
    }) : h('p', { class: 'muted' }, 'Bekleyen ürün yok.'), h('button', { class: 'quiet', onclick: close }, 'Kapat'));
  });
});
