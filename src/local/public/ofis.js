import { h, tl, plain, parseTl, needTl, toast, guard, dialog, formDialog, field, select, check, api } from './core.js';
import { ordersPanel, periodDialog } from './satinalma.js';

const input = (value = '', props = {}) => h('input', { value, autocomplete: 'off', ...props });
const cell = (label, value, cls) => h('div', {}, h('span', { class: 'muted' }, label), h('b', { class: `num ${cls ?? ''}` }, value));
export const table = (head, rows, empty = 'Kayıt yok.') => (rows.length ? h('table', {}, h('tr', {}, head.map(([t, n]) => h('th', { class: n && 'num' }, t))),
  rows.map((r) => h('tr', {}, r.map((v, i) => h('td', { class: head[i]?.[1] && 'num' }, v))))) : h('p', { class: 'muted' }, empty));
export const panel = (title, ...body) => h('section', { class: 'panel scroll' }, h('h2', {}, title), body);
export const head = (title, ...buttons) => h('div', { class: 'spread head' }, h('h2', {}, title), h('div', { class: 'row wrap' }, buttons));
export const today = () => new Date(Date.now() - 5 * 36e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
export const shortDay = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
const METHOD = { cash: 'Nakit (kasadan)', card: 'Kart', bank: 'Havale' };
export const methods = () => select(Object.entries(METHOD), 'cash');
export const dateInput = (value = today()) => h('input', { type: 'date', required: true, value });
export const qty = (v, unit) => (unit !== 'adet' && Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 3 })} ${unit === 'g' ? 'kg' : 'lt'}` : `${v.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} ${unit}`);
// Miktar "10 kg", "1,5 lt" veya malzemenin kendi birimiyle yazılabilir.
export function readQty(el, unit, label = 'Miktar') {
  const m = /^([\d.,]+)\s*(kg|lt|l|litre|g|gr|ml|adet)?$/i.exec(el.value.trim()); const v = m && Number(m[1].replace(',', '.')); const u = m?.[2]?.toLowerCase();
  if (!m || !Number.isFinite(v)) throw new Error(`${label} 10 veya 10 kg gibi yazılmalı`);
  const family = { kg: 'g', g: 'g', gr: 'g', lt: 'ml', l: 'ml', litre: 'ml', ml: 'ml', adet: 'adet' }[u];
  if (family && family !== unit) throw new Error(`${label}: malzemenin birimi ${unit}`);
  return Math.round(v * (['kg', 'lt', 'l', 'litre'].includes(u) ? 1000 : 1) * 1000) / 1000;
}
// Malzeme + miktar satırları olan liste. extra: satıra eklenecek üçüncü kutu.
export function lines(ingredients, start = [], extra = null) {
  const box = h('div', { class: 'stack' });
  const add = (id, q = '', x = '') => {
    const s = select(ingredients.map((i) => [i.id, `${i.name} (${i.unit})`]), id); s.setAttribute('aria-label', 'Malzeme');
    const row = h('div', { class: 'row recipe' }, s, input(q === '' ? '' : String(q).replace('.', ','), { 'aria-label': 'Miktar', placeholder: 'Miktar', required: true }), extra ? input(x, { 'aria-label': extra, placeholder: extra, inputmode: 'decimal', required: true }) : null, h('button', { type: 'button', 'aria-label': 'Satırı çıkar', onclick: () => { row.remove(); box.dispatchEvent(new Event('input')); } }, '×'));
    box.append(row);
  };
  start.forEach((r) => add(...r)); if (!start.length) add();
  return { el: h('div', { class: 'stack' }, box, h('button', { type: 'button', onclick: () => add() }, 'Satır ekle')), box,
    read: () => [...box.children].map((r) => { const i = ingredients.find((x) => x.id === r.children[0].value); return { ingredient_id: i.id, qty: readQty(r.children[1], i.unit, i.name), extra: extra ? r.children[2] : null }; }) };
}

let range = null;
export const office = {
  load: async () => {
    const t = today(); range ??= { from: `${t.slice(0, 8)}01`, to: t }; const q = `?from=${range.from}&to=${range.to}`;
    const [data, profit, orders] = await Promise.all([api(`/finance${q}`), api(`/reports/profit${q}`).catch(() => null), api('/purchase-orders/manage')]);
    return { ...data, profit, orders };
  },
  render({ from, to, depots, suppliers, purchases, expenses, ingredients, profit, orders, closed_until: closed }, ui) {
    const active = suppliers.filter((s) => s.active); const done = () => ui.reload();
    const editSupplier = (s) => {
      const name = input(s?.name, { required: true, maxlength: 80 }); const phone = input(s?.phone, { maxlength: 30, type: 'tel' }); const tax = input(s?.tax_no, { maxlength: 20 }); const note = input(s?.note, { maxlength: 300 });
      const opening = input('0', { inputmode: 'decimal' }); const on = check('Çalışıyoruz', s?.active ?? true);
      formDialog(s ? 'Tedarikçiyi düzenle' : 'Yeni tedarikçi', [field('Ad', name), field('Telefon', phone), field('Vergi no', tax), field('Not', note), s ? on.el : field('Bugüne kadarki borcunuz (TL)', opening)], async () => {
        await api(s ? `/suppliers/${s.id}` : '/suppliers', { name: name.value, phone: phone.value, tax_no: tax.value, note: note.value, active: on.value, opening: s ? undefined : needTl(opening) }, s ? 'PUT' : 'POST'); done();
      });
    };
    // order: onaylı satın alma isteği; malzeme ve fiyatlar hazır gelir, gelen miktar düzeltilebilir.
    const purchase = (kind = 'purchase', order = null) => () => {
      if (!order && !active.length) return toast('Önce tedarikçi ekleyin'); if (!ingredients.length) return toast('Önce Stok ekranında malzeme ekleyin');
      const back = kind === 'return'; const s = select(suppliers.filter((x) => x.active || x.id === order?.supplier_id).map((x) => [x.id, x.name]), order?.supplier_id); s.disabled = !!order; const no = input('', { maxlength: 40 }); const day = dateInput(); const depot = select([['', 'Ana depo'], ...depots.map((d) => [d.id, d.name])], ''); const list = lines(ingredients, order ? order.items.filter((i) => order.prices[i.id] != null).map((i) => [i.id, i.qty, plain(order.prices[i.id])]) : [], 'Tutar (TL)');
      const paid = input('0', { inputmode: 'decimal' }); const method = methods(); const sum = h('b', { class: 'num' }, tl(order?.total ?? 0));
      list.box.addEventListener('input', () => { sum.textContent = tl([...list.box.children].reduce((a, r) => a + (parseTl(r.children[2].value) ?? 0), 0)); });
      formDialog(back ? 'Tedarikçiye iade' : order ? `${order.supplier}: gelen mal` : 'Alış faturası', [field('Tedarikçi', s), field('Fatura no', no), field('Tarih', day), depots.length ? field('Depo', depot) : null, h('p', { class: 'muted' }, 'Miktarı 10 kg, 5 lt veya 24 adet gibi yazabilirsiniz. Tutar o satırın toplamıdır.'), list.el, h('div', { class: 'spread' }, 'Toplam', sum),
        back ? null : [field('Şimdi ödenen (TL)', paid), field('Ödeme', method)]], async () => {
        await api('/purchases', { order_id: order?.id, supplier_id: s.value, depot_id: depot.value || null, kind, invoice_no: no.value, day: day.value, lines: list.read().map(({ extra, ...l }) => ({ ...l, total: needTl(extra) })), paid: back ? 0 : needTl(paid, 'Ödenen'), method: method.value });
        toast(back ? 'İade kaydedildi, stoktan düşüldü' : 'Fatura kaydedildi, stok güncellendi'); done();
      });
    };
    const pay = (s) => () => { const a = input(s.balance > 0 ? plain(s.balance) : '', { inputmode: 'decimal', required: true }); const m = methods(); const day = dateInput(); const note = input('', { maxlength: 200 });
      formDialog(`${s.name}: ödeme`, [field('Tutar (TL)', a), field('Ödeme', m), field('Tarih', day), field('Not', note)], async () => { await api(`/suppliers/${s.id}/payments`, { amount: needTl(a), method: m.value, day: day.value, note: note.value }); done(); }); };
    const ledger = (s) => guard(async () => { const list = await api(`/suppliers/${s.id}/ledger`); dialog(s.name, (close) => h('div', { class: 'stack' }, h('h2', {}, `${s.name}: hesap hareketleri`), h('div', { class: 'scroll' }, table([['Tarih'], ['İşlem'], ['Tutar', 1]], list.map((l) => [shortDay(l.day), [l.note, l.invoice_no, l.method && METHOD[l.method]].filter(Boolean).join(', '), tl(l.amount)]))), h('button', { class: 'quiet', onclick: close }, 'Kapat'))); });
    const expense = () => {
      const c = input('', { required: true, maxlength: 40, list: 'gider' }); const a = input('', { inputmode: 'decimal', required: true }); const m = methods(); const day = dateInput(); const note = input('', { maxlength: 200 });
      formDialog('Gider ekle', [field('Tür', c), h('datalist', { id: 'gider' }, [...new Set([...expenses.map((e) => e.category), 'Kira', 'Elektrik', 'Su', 'Doğalgaz', 'Temizlik', 'Bakım', 'Vergi', 'Reklam'])].map((x) => h('option', { value: x }))), field('Tutar (TL)', a), field('Ödeme', m), field('Tarih', day), field('Not', note)], async () => { await api('/expenses', { category: c.value, amount: needTl(a), method: m.value, day: day.value, note: note.value }); done(); });
    };
    const show = (p) => dialog('Fatura', (close) => h('div', { class: 'stack' }, h('h2', {}, `${p.supplier} ${p.invoice_no}`), table([['Malzeme'], ['Miktar', 1], ['Tutar', 1]], p.lines.map((l) => [l.name, qty(l.qty, l.unit), tl(l.total)])), h('button', { class: 'quiet', onclick: close }, 'Kapat')));
    const f = dateInput(from); const t = dateInput(to); for (const x of [f, t]) { x.classList.add('auto'); x.addEventListener('change', () => { if (f.value && t.value) { range = { from: f.value, to: t.value }; done(); } }); } f.setAttribute('aria-label', 'Başlangıç'); t.setAttribute('aria-label', 'Bitiş');
    const p = profit;
    return [h('div', { class: 'spread head' }, h('h1', {}, 'Alış ve gider'), h('div', { class: 'row wrap' }, f, t, h('button', { class: 'primary', onclick: purchase() }, 'Alış faturası gir'), h('button', { onclick: expense }, 'Gider ekle'), h('button', { onclick: () => periodDialog(closed, done) }, 'Dönemi kapat'))),
      closed ? h('p', { class: 'muted' }, `${new Date(`${closed}T12:00:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })} ve öncesi kapalı; o günlere kayıt girilmez.`) : null,
      orders.length ? ordersPanel(orders, active, (o) => purchase('purchase', o)(), done) : null,
      p ? h('section', { class: 'panel' }, h('h2', {}, 'Kâr zarar özeti'), h('div', { class: 'stats' }, cell('Satış (KDV hariç)', tl(p.sales)), cell('Malzeme', tl(p.food)), cell('Fire ve sayım farkı', tl(p.loss)), cell('Giderler', tl(p.expenses.reduce((a, e) => a + e.total, 0))), cell('Personel ödemesi', tl(p.staff)), cell(p.profit < 0 ? 'Zarar' : 'Kalan', tl(Math.abs(p.profit)), p.profit < 0 ? 'bad' : '')),
        h('p', { class: 'muted' }, 'İşletme takibi içindir, muhasebe kaydı değildir. Malzeme tutarı, reçetesi yazılan ürünlerden hesaplanır.')) : null,
      h('section', { class: 'panel scroll' }, head('Tedarikçiler', h('button', { onclick: purchase('return') }, 'İade gir'), h('button', { onclick: () => editSupplier() }, 'Tedarikçi ekle')), table([['Ad'], ['Telefon'], ['Borcunuz', 1], ['', 1]], suppliers.map((s) => [s.name + (s.active ? '' : ' (kapalı)'), s.phone || '–', s.balance < 0 ? `${tl(-s.balance)} alacak` : tl(s.balance),
        h('span', { class: 'row end' }, h('button', { 'aria-label': `${s.name} ödeme`, onclick: pay(s) }, 'Ödeme yap'), h('button', { 'aria-label': `${s.name} hareketleri`, onclick: ledger(s) }, 'Hareketler'), h('button', { 'aria-label': `${s.name} düzenle`, onclick: () => editSupplier(s) }, 'Düzenle'))]), 'Mal aldığınız firmaları ekleyin.')),
      panel('Faturalar', table([['Tarih'], ['Tedarikçi'], ['Fatura no'], ['Tutar', 1], ['', 1]], purchases.map((x) => [shortDay(x.day), x.supplier, `${x.invoice_no || '–'}${x.kind === 'return' ? ' (iade)' : ''}`, tl(x.kind === 'return' ? -x.total : x.total), h('button', { 'aria-label': `${x.supplier} ${x.invoice_no} faturası`, onclick: () => show(x) }, 'Aç')]), 'Bu tarihlerde fatura yok.')),
      panel('Giderler', table([['Tarih'], ['Tür'], ['Ödeme'], ['Not'], ['Tutar', 1], ['', 1]], expenses.map((e) => [shortDay(e.day), e.category, METHOD[e.method], e.note, tl(e.amount), h('button', { class: 'danger', 'aria-label': `${e.category} giderini sil`, onclick: () => formDialog('Gider silinsin mi?', [h('p', {}, `${e.category}, ${tl(e.amount)}${e.method === 'cash' ? '. Tutar kasaya geri yazılır.' : ''}`)], async () => { await api(`/expenses/${e.id}`, undefined, 'DELETE'); done(); }, 'Sil') }, 'Sil')]), 'Bu tarihlerde gider yok.')),
    ].filter(Boolean);
  },
};
