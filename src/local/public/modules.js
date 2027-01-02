import { requestDialog, requestsPanel, countsPanel } from './satinalma.js';
import { dealFields, dealText } from '/marka/kampanya.js';
import { h, tl, clock, plain, needTl, toast, guard, dialog, formDialog, field, select, check, api, can, state } from './core.js';
import { courierPart } from './invoices.js';
import { lines, qty, readQty } from './ofis.js';
import { depotPanel, scanDialog } from './depo.js';

const input = (value = '', props = {}) => h('input', { value, autocomplete: 'off', ...props });
const cell = (label, value) => h('div', {}, h('span', { class: 'muted' }, label), h('b', { class: 'num' }, value));
const table = (head, rows, empty = 'Kayıt yok.') => (rows.length ? h('table', {}, h('tr', {}, head.map(([t, n]) => h('th', { class: n && 'num' }, t))),
  rows.map((r) => h('tr', {}, r.map((v, i) => h('td', { class: head[i]?.[1] && 'num' }, v))))) : h('p', { class: 'muted' }, empty));
const panel = (title, ...body) => h('section', { class: 'panel scroll' }, h('h2', {}, title), body);
const page = (title, ...buttons) => h('div', { class: 'spread head' }, h('h1', {}, title), h('div', { class: 'row wrap' }, buttons));
const date = (d) => new Date(d).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const phone = (p) => (p ? `0${p.slice(0, 3)} ${p.slice(3, 6)} ${p.slice(6)}` : '');
export const SOURCES = { pos: 'Kasa', qr: 'QR menü', web: 'Web', kiosk: 'Kiosk', qrmenu: 'QR Menü sitesi', yemeksepeti: 'Yemeksepeti', getir: 'Getir', trendyol: 'Trendyol', migros: 'Migros' };
const number = (el, label) => { const v = Number(el.value.replace(',', '.')); if (!el.value.trim() || !Number.isFinite(v)) throw new Error(`${label} sayı olmalı`); return v; };

// Müşteri ----------------------------------------------------------------------------
export function editCustomer(c, done) {
  const name = input(c?.name, { required: true, maxlength: 60 });
  const tel = input(phone(c?.phone), { type: 'tel', maxlength: 20, placeholder: '05xx xxx xx xx' });
  const addresses = h('textarea', { rows: 3, placeholder: 'Ev: Lale Sk. No 5 Daire 2' }, (c?.addresses ?? []).map((a) => `${a.label}: ${a.address}`).join('\n'));
  const note = input(c?.note, { maxlength: 300 });
  const limit = input(plain(c?.credit_limit ?? 0), { inputmode: 'decimal' }); const card = input(c?.card_no ?? '', { maxlength: 40 }); const born = h('input', { type: 'date', value: c?.birthday ?? '' });
  formDialog(c?.id ? 'Müşteriyi düzenle' : 'Yeni müşteri', [field('Ad', name), field('Telefon', tel), field('Adresler (her satıra bir tane)', addresses), field('Not', note), field('Kart numarası (varsa)', card), field('Doğum günü', born),
    state.user.permissions.account === 'allow' ? field('Veresiye sınırı (TL, 0 = kapalı)', limit) : null], async () => {
    const list = addresses.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.indexOf(':'); return i > 0 && i <= 30 ? { label: l.slice(0, i).trim(), address: l.slice(i + 1).trim() } : { label: 'Adres', address: l }; });
    done(await api(c?.id ? `/customers/${c.id}` : '/customers', { name: name.value, phone: tel.value, note: note.value, card_no: card.value, birthday: born.value || null, credit_limit: needTl(limit, 'Sınır'), addresses: list }, c?.id ? 'PUT' : 'POST'));
  });
}
export function pickCustomer(done, initial = '', skip = null) {
  dialog('Müşteri seç', (close) => {
    const q = input(initial, { type: 'search', placeholder: 'Ad, telefon veya kart no', 'aria-label': 'Müşteri ara', autofocus: true });
    const list = h('div', { class: 'stack' });
    let last = 0;
    const search = guard(async () => {
      const n = ++last;
      const rows = await api(`/customers?q=${encodeURIComponent(q.value)}`);
      if (n !== last) return;
      list.replaceChildren(...rows.slice(0, 8).map((c) => h('button', { onclick: () => { close(); done(c); } }, `${c.name} ${phone(c.phone)}`)),
        ...(rows.length ? [] : [h('p', { class: 'muted' }, 'Kayıtlı müşteri bulunamadı.')]));
    });
    let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(search, 250); });
    search();
    return h('div', { class: 'stack' }, h('h2', {}, 'Müşteri seç'), q, list,
      h('button', { class: 'primary', onclick: () => { const digits = q.value.replace(/\D/g, ''); close(); editCustomer(digits.length >= 7 ? { name: '', phone: digits.replace(/^0/, ''), credit_limit: 0 } : { name: q.value, credit_limit: 0 }, done); } }, 'Yeni müşteri'),
      skip ? h('button', { onclick: () => { close(); skip(); } }, 'Müşterisiz devam et') : null,
      h('button', { class: 'quiet', onclick: close }, 'Vazgeç'));
  });
}
let customerQuery = '';
export const customers = {
  load: () => api(`/customers?q=${encodeURIComponent(customerQuery)}`),
  render(list, ui) {
    const q = input(customerQuery, { type: 'search', placeholder: 'Ad veya telefon ara', 'aria-label': 'Müşteri ara' });
    q.addEventListener('change', () => { customerQuery = q.value; ui.reload(); });
    const cards = () => { const area = h('textarea', { rows: 8, placeholder: 'KART001\tAyşe Yılmaz\t1.500' });
      formDialog('Excel\'den kart yükle', [h('p', {}, 'Sütun sırası: Kart no, Ad, Tutar. Excel\'de tabloyu kopyalayıp yapıştırın.'), field('Tablo', area), h('p', { class: 'muted' }, 'Kasaya para girmez; firmaya bedelini ayrıca faturalayın.')], async () => { const r = await api('/cards/import', { text: area.value }); toast(`${r.count} kart yüklendi`); ui.reload(); }, 'Yükle'); };
    const birthdays = guard(async () => { const b = await api('/customers/birthdays'); dialog('Doğum günleri', (close) => h('div', { class: 'stack' }, h('h2', {}, 'Bu haftaki doğum günleri'), table([['Gün'], ['Ad'], ['Telefon']], b.map((x) => [x.day, x.name, phone(x.phone)]), 'Bu hafta doğum günü yok.'), h('button', { class: 'quiet', onclick: close }, 'Kapat'))); });
    return [page('Müşteriler', h('button', { onclick: groups }, 'Müşteri grupları'), h('button', { onclick: birthdays }, 'Doğum günleri'), state.user.is_owner ? h('button', { onclick: cards }, 'Toplu kart yükle') : null, h('button', { class: 'primary', onclick: () => editCustomer(null, () => ui.reload()) }, 'Müşteri ekle')), h('div', { class: 'head' }, q),
      h('section', { class: 'panel scroll' }, table([['Ad'], ['Telefon'], ['Hesap', 1], ['Puan', 1], ['', 1]], list.map((c) => [c.name, phone(c.phone), c.balance < 0 ? `${tl(-c.balance)} kapora` : c.balance ? `${tl(c.balance)} borç` : '–', tl(c.points),
        h('button', { 'aria-label': `${c.name} ayrıntı`, onclick: () => detail(c.id, ui) }, 'Ayrıntı')]), 'Müşteri bulunamadı.'))];
  },
};
// Kim gelmez oldu, kim yeni, kim sık geliyor. Liste Excel'e alınabilir.
const groups = () => dialog('Müşteri grupları', (close) => {
  const KIND = [['lost', 'Gelmeyenler', 'En az 2 kez gelmiş, seçilen süredir uğramamış.'], ['fresh', 'Yeniler', 'Seçilen sürede ilk kez gelenler.'], ['loyal', 'Müdavimler', 'Seçilen sürede en az 4 kez gelenler.'], ['top', 'En çok harcayanlar', 'Seçilen süredeki harcamaya göre.']];
  let kind = 'lost'; let rows = []; const days = select([['30', 'Son 30 gün'], ['60', 'Son 60 gün'], ['90', 'Son 90 gün'], ['180', 'Son 180 gün']], '30'); const tabs = h('div', { class: 'cats' }); const body = h('div', { class: 'scroll', style: 'max-height:46vh;overflow:auto' }); const info = h('p', { class: 'muted' });
  const day = (d) => new Date(d).toLocaleDateString('tr-TR');
  const load = guard(async () => {
    tabs.replaceChildren(...KIND.map(([k, t]) => h('button', { 'aria-pressed': String(k === kind), onclick: () => { kind = k; load(); } }, t))); info.textContent = KIND.find(([k]) => k === kind)[2];
    const asked = kind; const got = await api(`/customers/groups/${kind}?days=${days.value}`); if (asked !== kind) return; rows = got;
    body.replaceChildren(table([['Ad'], ['Telefon'], ['Ziyaret', 1], ['Son geliş'], ['Toplam', 1]], rows.map((c) => [c.name, phone(c.phone), c.visits, day(c.last), tl(kind === 'top' ? c.spent : c.total)]), 'Bu gruba giren müşteri yok.')); save.disabled = !rows.length;
  });
  const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@\t]/, "'$&").replaceAll('"', '""')}"`;
  const save = h('button', { onclick: () => { const csv = [['Ad', 'Telefon', 'Ziyaret', 'Son geliş', 'Toplam'], ...rows.map((c) => [c.name, phone(c.phone), c.visits, day(c.last), plain(c.total)])].map((r) => r.map(cell).join(';')).join('\r\n'); const a = h('a', { href: URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv' })), download: `musteri-${kind}.csv` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); } }, 'Excel\'e aktar');
  days.addEventListener('change', load); load();
  return h('div', { class: 'stack' }, h('h2', {}, 'Müşteri grupları'), tabs, field('Süre', days), info, body, h('p', { class: 'muted' }, 'Tanıtım mesajı yalnız izin veren müşteriye gönderilebilir (İYS kaydı gerekir).'), h('div', { class: 'actions' }, save, h('button', { onclick: close }, 'Kapat')));
});
const balanceLink = guard(async (c, renew = false) => {
  const r = await api(`/customers/${c.id}/balance-link`, { renew }); const box = h('div', { style: 'width:220px;margin:auto' }); box.innerHTML = r.svg;
  dialog('Bakiye bağlantısı', (close) => h('div', { class: 'stack' }, h('h2', {}, `${c.name}: bakiye bağlantısı`), h('p', {}, 'Müşteri kodu telefonuyla okutur; bakiyesini ve puanını her yerden görür. İlk açılış bir dakika sürebilir.'), box, h('p', { class: 'muted', style: 'overflow-wrap:anywhere' }, r.url), h('p', { class: 'muted' }, 'Bağlantıyı bilen herkes bakiyeyi görür; ad ve telefon görünmez.'),
    h('button', { onclick: () => { close(); balanceLink(c, true); } }, 'Eski bağlantıyı kapat, yenisini ver'), h('button', { class: 'quiet', onclick: close }, 'Kapat')));
});
const detail = guard(async (id, ui) => {
  const c = await api(`/customers/${id}`);
  dialog(c.name, (close) => {
    const go = (fn) => () => { close(); fn(); };
    const collect = (deposit) => {
      const amount = input(deposit ? '' : plain(c.balance), { inputmode: 'decimal' });
      const method = select([['cash', 'Nakit'], ['card', 'Kart']]);
      formDialog(deposit ? 'Kapora al' : 'Veresiye tahsilatı', [field('Tutar (TL)', amount), field('Ödeme', method)], async () => { await api(`/customers/${id}/collect`, { amount: needTl(amount), method: method.value, deposit }); toast('Tahsilat kaydedildi'); ui.reload(); }, 'Tahsil et');
    };
    return h('div', { class: 'stack' }, h('h2', {}, c.name), h('p', { class: 'muted' }, [phone(c.phone), c.note].filter(Boolean).join(' · ')),
      h('div', { class: 'stats flat' }, cell(c.balance < 0 ? 'Kapora' : 'Borç', tl(Math.abs(c.balance))), cell('Veresiye sınırı', tl(c.spend_limit)), cell('Puan', tl(c.points)), c.tier ? cell('Seviye', c.tier) : null, c.stamps ? cell('Damga', c.stamps.free ? `${c.stamps.free} ikram hakkı` : `${c.stamps.count}/${c.stamps.every}`) : null),
      c.stale ? h('p', { class: 'muted' }, 'Merkeze ulaşılamıyor. Öbür şubelerdeki puanı ve kaporası bağlantı gelince kullanılır.')
        : c.other_points || c.other_balance ? h('p', { class: 'muted' }, 'Öbür şubelerden gelen: ', [c.other_points && `puan ${tl(c.other_points)}`, c.other_balance && (c.other_balance > 0 ? `borç ${tl(c.other_balance)}` : `kapora ${tl(-c.other_balance)}`)].filter(Boolean).join(', ')) : null,
      c.addresses.map((a) => h('p', {}, h('b', {}, `${a.label}: `), a.address)),
      c.ledger.length ? h('div', { class: 'scroll' }, table([['Tarih'], ['Hareket'], ['Tutar', 1]], c.ledger.slice(0, 15).map((l) => [date(l.created_at), l.note, tl(l.amount)]))) : null,
      c.orders.length ? h('div', { class: 'scroll' }, table([['Tarih'], ['Sipariş'], ['Tutar', 1]], c.orders.slice(0, 8).map((o) => [date(o.closed_at), o.items, tl(o.total)]))) : null,
      c.balance > 0 && can('payment') ? h('button', { class: 'primary', onclick: go(() => collect(false)) }, 'Tahsilat al') : null,
      can('payment') ? h('button', { onclick: go(() => collect(true)) }, 'Kapora al') : null,
      c.balance < 0 && can('refund') ? h('button', { onclick: go(() => {
        const amount = input(plain(-c.balance), { inputmode: 'decimal' }); const method = select([['cash', 'Nakit'], ['card', 'Kart']]);
        formDialog('Kapora iadesi', [field('Tutar (TL)', amount), field('Ödeme', method)], async () => { await api(`/customers/${id}/deposit-refund`, { amount: needTl(amount), method: method.value }); toast('Kapora iade edildi'); ui.reload(); }, 'İade et');
      }) }, 'Kapora iade et') : null,
      state.user.is_owner ? h('button', { class: 'danger', onclick: go(() => formDialog('Müşteriyi sil', [h('p', {}, `${c.name} için ad, telefon ve adresler kalıcı olarak silinir. Satış tutarları kalır.`)], async () => { await api(`/customers/${id}/erase`, {}); ui.reload(); }, 'Kalıcı olarak sil')) }, 'KVKK: müşteriyi sil') : null,
      h('button', { onclick: go(() => balanceLink(c)) }, 'Bakiyeyi telefondan göster'),
      h('button', { onclick: go(() => editCustomer(c, () => ui.reload())) }, 'Düzenle'), h('button', { class: 'quiet', onclick: close }, 'Kapat'));
  });
});

// Paket servis -------------------------------------------------------------------------
export const delivery = {
  load: async () => { const [d, courier] = await Promise.all([api('/delivery'), api('/courier')]); return { ...d, courier }; },
  render({ orders, couriers, summary, courier }, ui) {
    const set = (o, body) => guard(async () => { await api(`/orders/${o.id}/delivery`, body); ui.reload(); });
    const send = (o) => () => {
      if (!couriers.length) { toast('Ayarlar ekranında bir personeli kurye olarak işaretleyin'); return; }
      const c = select(couriers.map((x) => [x.id, x.name]), o.courier_id);
      formDialog('Kuryeye ver', [field('Kurye', c)], async () => { await api(`/orders/${o.id}/delivery`, { status: 'on_way', courier_id: c.value }); ui.reload(); }, 'Yola çıkar');
    };
    const card = (o) => { const ext = courierPart(o, courier, ui); return h('section', { class: 'panel' },
      h('div', { class: 'spread' }, h('h2', {}, o.customer_label || `Adisyon ${o.order_no}`), h('span', { class: 'muted' }, `${o.order_no} · ${clock(o.opened_at)}${o.source !== 'pos' ? ` · ${SOURCES[o.source] ?? o.source}` : ''}`)),
      h('p', {}, h('a', { href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.address)}`, target: '_blank', rel: 'noopener noreferrer' }, o.address)), h('p', { class: 'muted' }, [phone(o.phone), o.delivery_note, couriers.find((c) => c.id === o.courier_id)?.name].filter(Boolean).join(' · ')), h('p', { class: 'muted' }, o.items), ext.info,
      h('b', { class: `num tutar${o.due > 0 ? '' : ' odendi'}` }, o.due > 0 ? `${tl(o.due)} alınacak` : `${tl(o.total)} ödendi`), h('div', { class: 'paket-islem' },
        o.status === 'open' ? h('button', { onclick: () => ui.openOrder({ orderId: o.id, name: o.customer_label || 'Paket' }) }, 'Adisyon') : null,
        ext.buttons, o.delivery_status === 'preparing' && !ext.active ? h('button', { class: 'tahsil', onclick: send(o) }, 'Kuryeye ver') : null,
        o.delivery_status === 'on_way' ? h('button', { class: 'onay', onclick: set(o, { status: 'delivered' }) }, 'Teslim edildi') : null)); };
    const col = (title, status) => { const list = orders.filter((o) => o.delivery_status === status); return h('div', { class: `kolon ${status}` }, h('h2', {}, title, h('b', {}, String(list.length))), list.length ? list.map(card) : h('p', { class: 'muted' }, 'Paket yok.')); };
    return [page('Paket servis', h('button', { class: 'primary', onclick: () => ui.newOrder('delivery') }, 'Yeni paket')),
      h('div', { class: 'columns' }, col('Hazırlanıyor', 'preparing'), col('Yolda', 'on_way'), col('Teslim edildi', 'delivered')),
      summary.length ? panel('Kurye hesabı', table([['Kurye'], ['Paket', 1], ['Yolda', 1], ['Getireceği', 1], ['Nakit tahsilat', 1], ['Kart', 1], ['Ortalama süre', 1]], summary.map((c) => [c.name, c.packages, c.on_way, tl(c.to_collect), tl(c.cash), tl(c.card), c.minutes == null ? '–' : `${c.minutes} dk`]))) : null].filter(Boolean);
  },
};

// Rezervasyon ------------------------------------------------------------------------------
const STATUS = { requested: 'Onay bekliyor', booked: 'Bekleniyor', seated: 'Geldi', cancelled: 'İptal', no_show: 'Gelmedi' };
export const reservations = {
  load: async () => { const [list, t] = await Promise.all([api('/reservations'), api('/tables')]); return { list, tables: t.tables.map(({ id, area, name }) => ({ id, area, name })) }; },
  render({ list, tables }, ui) {
    const edit = (r, event = r?.kind === 'event') => {
      const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      const name = input(r?.name, { required: true, maxlength: 60 }); const tel = input(r?.phone, { type: 'tel', maxlength: 20 });
      const at = h('input', { type: 'datetime-local', required: true, value: r?.at ? local(new Date(r.at)) : '' });
      const party = h('input', { type: 'number', min: 1, max: 500, required: true, value: r?.party ?? 2 });
      const t = select([['', 'Sonra belirlenecek'], ...tables.map((x) => [x.id, `${x.area} ${x.name}`])], r?.table_id ?? '');
      const price = input(plain(r?.price ?? 0), { inputmode: 'decimal' }); const place = input(r?.place, { maxlength: 200, placeholder: 'Salon veya teslim adresi' }); const menu = h('textarea', { rows: 4, maxlength: 2000 }, r?.menu ?? '');
      const note = input(r?.note, { maxlength: 300 }); const status = select(Object.entries(STATUS), r?.status ?? 'booked'); const wait = r?.kind === 'wait';
      formDialog(event ? 'Etkinlik / catering' : wait ? 'Bekleyen misafir' : r ? 'Rezervasyonu düzenle' : 'Yeni rezervasyon', [field('Ad', name), field('Telefon', tel), field('Tarih ve saat', at), field('Kişi sayısı', party), event ? [field('Yer', place), field('Menü ve hizmetler', menu), field('Toplam teklif (TL)', price)] : field('Masa', t), field('Not', note), r ? field('Durum', status) : null], async () => {
        await api(r?.id ? `/reservations/${r.id}` : '/reservations', { name: name.value, phone: tel.value, at: new Date(at.value).toISOString(), party: Number(party.value), table_id: event ? null : t.value, kind: event ? 'event' : wait ? 'wait' : 'table', customer_id: r?.customer_id, price: event ? needTl(price, 'Teklif') : 0, menu: menu.value, place: place.value, note: note.value, status: status.value }, r?.id ? 'PUT' : 'POST');
        ui.reload();
      });
    };
    const quick = (r, status) => guard(async () => { await api(`/reservations/${r.id}`, { ...r, status }, 'PUT'); ui.reload(); });
    const quote = (r) => () => {
      const area = h('div', { id: 'print' }, h('h2', {}, state.settings.restaurant_name), h('p', {}, 'Etkinlik teklifi'), h('p', {}, `${r.name}, ${date(r.at)}, ${r.party} kişi`), h('p', {}, r.place),
        h('pre', { style: 'white-space:pre-wrap;font:inherit' }, r.menu), h('p', {}, h('b', {}, `Toplam: ${tl(r.price)}`)), r.credit > 0 ? h('p', {}, `Alınan kapora: ${tl(r.credit)}. Kalan: ${tl(Math.max(0, r.price - r.credit))}`) : null, h('p', {}, 'Mali değeri yoktur.'));
      document.body.append(area); window.print(); area.remove();
    };
    const toOrder = (r) => guard(async () => {
      const { products } = await api('/menu');
      const p = select(products.filter((x) => x.active).map((x) => [x.id, `${x.name} (KDV %${x.vat_rate})`]));
      formDialog('Adisyon aç', [h('p', {}, `${tl(r.price)} tutarında adisyon açılır.`), field('Raporda görüneceği ürün', p)], async () => { const o = await api(`/reservations/${r.id}/order`, { product_id: p.value }); ui.openOrder({ orderId: o.id, name: o.customer_label }); }, 'Adisyon aç');
    });
    const waitlist = () => { const name = input('', { required: true, maxlength: 60 }); const tel = input('', { type: 'tel', maxlength: 20 }); const party = h('input', { type: 'number', min: 1, max: 500, required: true, value: 2 });
      formDialog('Bekleme listesine ekle', [field('Ad', name), field('Telefon', tel), field('Kişi sayısı', party)], async () => { await api('/reservations', { name: name.value, phone: tel.value, party: Number(party.value), at: new Date().toISOString(), kind: 'wait', status: 'booked', price: 0, menu: '', place: '', note: '' }); ui.reload(); }, 'Ekle'); };
    const waiting = list.filter((r) => r.kind === 'wait' && r.status === 'booked'); const asked = list.filter((r) => r.status === 'requested'); list = list.filter((r) => !waiting.includes(r) && !asked.includes(r) && r.kind !== 'wait');
    const newEvent = () => pickCustomer((c) => edit({ name: c.name, phone: phone(c.phone), customer_id: c.id, kind: 'event', party: 50 }));
    return [page('Rezervasyonlar', can('customers') && can('menu') ? h('button', { onclick: newEvent }, 'Etkinlik / catering ekle') : null, h('button', { onclick: waitlist }, 'Bekleyen misafir'), h('button', { class: 'primary', onclick: () => edit() }, 'Rezervasyon ekle')),
      asked.length ? panel('Web\'den gelen talepler', table([['Zaman'], ['Ad'], ['Kişi', 1], ['Not'], ['', 1]], asked.map((r) => [date(r.at), `${r.name} ${r.phone}`, r.party, r.note, h('span', { class: 'row end' }, h('button', { class: 'danger', 'aria-label': `${r.name} reddet`, onclick: quick(r, 'cancelled') }, 'Reddet'), h('button', { class: 'primary', 'aria-label': `${r.name} onayla`, onclick: () => edit({ ...r, status: 'booked' }) }, 'Onayla'))])), h('p', { class: 'muted' }, 'Onaylayınca müşteriye kendiliğinden mesaj gitmez, telefonla haber verin.')) : null,
      waiting.length ? panel('Bekleme listesi', table([['Geldi'], ['Ad'], ['Kişi', 1], ['Bekleme', 1], ['', 1]], waiting.map((r) => [clock(r.at), `${r.name} ${r.phone}`, r.party, `${Math.max(0, Math.floor((Date.now() - new Date(r.at)) / 60000))} dk`, h('span', { class: 'row end' }, h('button', { 'aria-label': `${r.name} ayrıldı`, onclick: quick(r, 'cancelled') }, 'Ayrıldı'), h('button', { class: 'primary', 'aria-label': `${r.name} oturdu`, onclick: quick(r, 'seated') }, 'Masaya oturdu'))]))) : null,
      h('section', { class: 'panel scroll' }, table([['Zaman'], ['Ad'], ['Kişi', 1], ['Yer'], ['Not / tutar'], ['Durum'], ['', 1]], list.map((r) => [date(r.at), `${r.name} ${r.phone}`, r.party, r.kind === 'event' ? `Etkinlik: ${r.place || '–'}` : r.table_name ?? '–', r.kind === 'event' ? `${tl(r.price)}${r.credit > 0 ? `, kapora ${tl(r.credit)}` : ''}` : r.note, STATUS[r.status],
        h('span', { class: 'row end' }, r.status === 'booked' && r.kind === 'event' && can('menu') ? h('button', { onclick: toOrder(r) }, 'Adisyon aç') : null, r.status === 'booked' && r.kind !== 'event' ? h('button', { class: 'onay', 'aria-label': `${r.name} geldi`, onclick: quick(r, 'seated') }, 'Geldi') : null, r.kind === 'event' ? h('button', { onclick: quote(r) }, 'Teklif yazdır') : null, h('button', { 'aria-label': `${r.name} düzenle`, onclick: () => edit(r) }, 'Düzenle'))]), 'Yaklaşan rezervasyon yok.'))].filter(Boolean);
  },
};

// Stok -----------------------------------------------------------------------------------------
// Gram/ml başına maliyet çok küçük olduğundan kg/litre üzerinden gösterilir.
const unitCost = (i) => (i.unit === 'adet' ? `${tl(i.avg_cost)} / adet` : `${tl(i.avg_cost * 1000)} / ${i.unit === 'g' ? 'kg' : 'litre'}`);
const KIND = { purchase: 'Alış', waste: 'Fire', count: 'Sayım farkı', production: 'Üretim', transfer: 'Sevkiyat' };
export const stock = {
  load: async () => { const [s, t, p, d, requests, counts] = await Promise.all([api('/stock'), api('/transfers'), api('/production'), api('/depots'), api('/purchase-orders'), api('/stock/counts')]); return { ...s, ...t, parts: p, depot: d, requests, counts }; },
  render({ ingredients, recipes, products, moves, peers, transfers, parts, depot, requests, counts }, ui) {
    const active = ingredients.filter((i) => i.active);
    const editIngredient = (i) => {
      const name = input(i?.name, { required: true, maxlength: 60 }); const unit = select([['g', 'Gram'], ['ml', 'Mililitre'], ['adet', 'Adet']], i?.unit ?? 'g');
      const min = input(String(i?.min_stock ?? 0), { inputmode: 'decimal' }); const on = check('Kullanımda', i?.active ?? true); const target = input(String(i?.target_stock ?? 0), { inputmode: 'decimal' }); const code = input(i?.barcode ?? '', { maxlength: 60 }); const pack = input(String(i?.pack_qty ?? 1).replace('.', ','), { required: true });
      if (i) unit.disabled = true;
      formDialog(i ? 'Malzemeyi düzenle' : 'Yeni malzeme', [field('Ad', name), field('Birim', unit), field('Kritik seviye (altına inince uyarır)', min), i ? field('Hedef stok (sipariş önerisi bunu tamamlar)', target) : null, field('Barkod (koli veya paket)', code), field('Bir okutmada sayılan miktar (10 kg gibi)', pack), on.el], async () => {
        await api(i ? `/ingredients/${i.id}` : '/ingredients', { name: name.value, unit: unit.value, min_stock: number(min, 'Kritik seviye'), active: on.value, barcode: code.value, pack_qty: readQty(pack, unit.value, 'Koli miktarı') }, i ? 'PUT' : 'POST');
        if (i) await api(`/ingredients/${i.id}/ordering`, { target_stock: number(target, 'Hedef stok'), supplier_id: i.supplier_id }, 'PUT'); ui.reload();
      });
    };
    const done = () => ui.reload();
    // Üretim reçetesi olan yarı mamul: köfte harcı, sos, hamur.
    const recipeOf = (i) => parts.filter((p) => p.ingredient_id === i.id);
    const production = (i) => () => {
      const others = active.filter((x) => x.id !== i.id); if (!others.length) return toast('Önce diğer malzemeleri ekleyin');
      const batch = input(i.batch_qty ? String(i.batch_qty).replace('.', ',') : '', { required: true, placeholder: `Örn. 5 ${i.unit === 'g' ? 'kg' : i.unit === 'ml' ? 'lt' : 'adet'}` }); const list = lines(others, recipeOf(i).map((p) => [p.component_id, p.qty]));
      formDialog(`${i.name}: üretim reçetesi`, [field('Bir seferde çıkan miktar', batch), h('p', { class: 'muted' }, 'Bunun için kullanılan malzemeler:'), list.el], async () => { await api(`/ingredients/${i.id}/recipe`, { batch_qty: readQty(batch, i.unit), items: list.read().map(({ extra, ...x }) => x) }, 'PUT'); done(); });
    };
    const produce = (i) => () => {
      const n = input('1', { inputmode: 'decimal', required: true }); const got = input(String(i.batch_qty).replace('.', ','), { required: true });
      n.addEventListener('input', () => { const v = Number(n.value.replace(',', '.')); if (v > 0) got.value = String(Math.round(v * i.batch_qty * 1000) / 1000).replace('.', ','); });
      formDialog(`${i.name} üret`, [field('Kaç reçete yapıldı', n), field(`Gerçekten çıkan (${i.unit})`, got)], async () => { await api(`/ingredients/${i.id}/produce`, { batches: number(n, 'Reçete sayısı'), qty: readQty(got, i.unit) }); toast('Üretim stoğa işlendi'); done(); }, 'Üret');
    };
    const split = () => {
      if (active.length < 2) return toast('Önce malzemeleri ekleyin');
      const from = select(active.map((i) => [i.id, `${i.name} (${i.unit})`])); const q = input('', { required: true, placeholder: 'Örn. 20 kg' }); const list = lines(active, [], 'Değer payı');
      formDialog('Parçala', [field('Parçalanan malzeme', from), field('Miktar', q), h('p', { class: 'muted' }, 'Çıkan parçaları yazın. Değer payı maliyetin nasıl dağılacağını belirler: pirzola 3, kuşbaşı 2, kemik 0 gibi. Yazmadığınız ağırlık fire sayılır.'), list.el], async () => {
        await api(`/ingredients/${from.value}/split`, { qty: readQty(q, active.find((i) => i.id === from.value).unit), parts: list.read().map(({ extra, ...p }) => ({ ...p, value: number(extra, 'Değer payı') })) }); done();
      }, 'Parçala');
    };
    const countAll = () => {
      const rows = active.map((i) => ({ i, el: input('', { inputmode: 'decimal', 'aria-label': `${i.name} sayılan` }) }));
      formDialog('Toplu sayım', [h('p', { class: 'muted' }, 'Ana depoda saydıklarınızı yazın. Boş bıraktıklarınız değişmez.'), rows.map((r) => field(`${r.i.name} (${r.i.unit})`, r.el))], async () => {
        const items = rows.filter((r) => r.el.value.trim()).map((r) => ({ ingredient_id: r.i.id, qty: readQty(r.el, r.i.unit, r.i.name) })); if (!items.length) throw new Error('En az bir miktar yazın');
        const r = await api('/stock/count', { items }); toast(`Sayım kaydedildi. ${r.changed} malzemede fark var, tutarı ${tl(r.diff)}`); done();
      });
    };
    const need = active.filter((i) => i.target_stock > 0 && i.stock < i.target_stock && (i.stock <= i.min_stock || i.stock < i.target_stock * 0.5));
    const transfer = (kind, request = null) => () => {
      const to = select(peers.map((p) => [p.id, p.name]), request?.peer_id); if (request) to.disabled = true; const note = input('', { maxlength: 300 });
      const list = lines(active, request ? request.items.flatMap((x) => { const i = active.find((a) => a.name.toLocaleLowerCase('tr') === x.name.toLocaleLowerCase('tr')); return i ? [[i.id, x.qty]] : []; }) : kind === 'request' ? need.map((i) => [i.id, Math.round((i.target_stock - i.stock) * 1000) / 1000]) : []);
      formDialog(kind === 'request' ? 'Şubeden malzeme iste' : 'Şubeye malzeme gönder', [field('Şube', to), list.el, field('Not', note), kind === 'shipment' ? h('p', { class: 'muted' }, 'Gönderdiğiniz miktar stoğunuzdan hemen düşer.') : null], async () => { await api('/transfers', { kind, peer_id: to.value, request_id: request?.id, note: note.value, items: list.read().map(({ extra, ...x }) => x) }); toast(kind === 'request' ? 'İstek iletildi' : 'Sevkiyat iletildi'); done(); }, kind === 'request' ? 'İste' : 'Gönder');
    };
    const receive = (t) => () => { const rows = t.items.map((i) => ({ i, el: input(String(i.qty).replace('.', ','), { required: true }) })); formDialog(`${t.peer_name} sevkiyatı`, [h('p', { class: 'muted' }, 'Gelen malı sayın, eksikse miktarı düzeltin.'), rows.map((r) => field(`${r.i.name} (${r.i.unit})`, r.el))], async () => { await api(`/transfers/${t.id}/receive`, { qtys: rows.map((r) => readQty(r.el, r.i.unit, r.i.name)) }); toast('Stoğa eklendi'); done(); }, 'Teslim al'); };
    const itemsText = (l) => l.map((i) => `${i.name} ${qty(i.qty, i.unit)}`).join(', ');
    const move = (i, kind) => () => {
      const amount = input('', { inputmode: 'decimal', required: true }); const total = input('', { inputmode: 'decimal', required: true }); const note = input('', { maxlength: 200, required: kind === 'waste' });
      formDialog(`${i.name}: ${{ purchase: 'alış', waste: 'fire', count: 'sayım' }[kind]}`, [field(`${kind === 'count' ? 'Sayılan miktar' : 'Miktar'} (${i.unit}${i.unit === 'adet' ? '' : ` ya da 10 ${i.unit === 'g' ? 'kg' : 'lt'} gibi`})`, amount), kind === 'purchase' ? field('Ödenen toplam (TL)', total) : null,
        field(kind === 'purchase' ? 'Tedarikçi / fatura no' : kind === 'waste' ? 'Sebep' : 'Not', note)], async () => {
        await api(`/ingredients/${i.id}/moves`, { kind, qty: readQty(amount, i.unit), total: kind === 'purchase' ? needTl(total) : undefined, note: note.value }); ui.reload();
      });
    };
    const recipe = (p) => {
      const rows = h('div', { class: 'stack' });
      const addRow = (ing, q) => {
        const s = select(active.map((i) => [i.id, `${i.name} (${i.unit})`]), ing); s.setAttribute('aria-label', 'Malzeme');
        const row = h('div', { class: 'row recipe' }, s, input(q ? String(q) : '', { inputmode: 'decimal', 'aria-label': 'Miktar', required: true }), h('button', { type: 'button', 'aria-label': 'Malzemeyi çıkar', onclick: () => row.remove() }, '×'));
        rows.append(row);
      };
      recipes.filter((r) => r.product_id === p.id).forEach((r) => addRow(r.ingredient_id, r.qty));
      if (!rows.children.length) addRow();
      formDialog(`${p.name} reçetesi`, [h('p', { class: 'muted' }, 'Bir porsiyonda (tartılı üründe 1 kg için) kullanılan miktarları yazın.'), rows, h('button', { type: 'button', onclick: () => addRow() }, 'Malzeme ekle')], async () => {
        await api(`/products/${p.id}/recipe`, { items: [...rows.children].map((r) => ({ ingredient_id: r.children[0].value, qty: number(r.children[1], 'Miktar') })) }, 'PUT'); ui.reload();
      });
    };
    const transferPanel = peers.length || transfers.length ? h('section', { class: 'panel scroll' }, h('div', { class: 'spread head' }, h('h2', {}, 'Şubeler arası istek ve sevkiyat'), peers.length ? h('div', { class: 'row wrap' }, h('button', { onclick: transfer('request') }, 'Malzeme iste'), h('button', { onclick: transfer('shipment') }, 'Malzeme gönder')) : null),
      table([['Tarih'], ['Şube'], ['İşlem'], ['Malzeme'], ['Durum'], ['', 1]], transfers.slice(0, 20).map((t) => [date(t.created_at), t.peer_name, `${t.direction === 'in' ? 'Gelen' : 'Giden'} ${t.kind === 'request' ? 'istek' : 'sevkiyat'}`, itemsText(t.items), t.status === 'rejected' ? 'Karşılanamadı' : t.status === 'pending' ? 'Bekliyor' : t.received?.some((r) => r.qty !== r.sent) ? h('span', { class: 'bad' }, `Farklı geldi: ${t.received.filter((r) => r.qty !== r.sent).map((r) => `${r.name} ${qty(r.qty, r.unit)}`).join(', ')}`) : 'Tamam',
        t.direction === 'in' && t.status === 'pending' ? h('span', { class: 'row end' }, t.kind === 'shipment' ? h('button', { class: 'primary', onclick: receive(t) }, 'Teslim al') : [h('button', { onclick: guard(async () => { await api(`/transfers/${t.id}/reject`, {}); done(); }) }, 'Karşılanamaz'), h('button', { class: 'primary', onclick: transfer('shipment', t) }, 'Gönder')]) : null]), 'Henüz istek veya sevkiyat yok.')) : null;
    const made = active.filter((i) => recipeOf(i).length);
    return [page('Stok ve maliyet', h('button', { onclick: () => scanDialog(active, depot, done), disabled: !active.length }, 'Barkodlu işlem'), h('button', { onclick: countAll, class: counts.due ? 'onay' : '', disabled: !active.length }, 'Toplu sayım'), h('button', { onclick: () => requestDialog(active, need, done), disabled: !active.length }, 'Satın alma iste'), h('button', { onclick: split }, 'Parçala'), h('button', { class: 'primary', onclick: () => editIngredient() }, 'Malzeme ekle')),
      counts.due && active.length ? h('p', { class: 'bad', role: 'status' }, counts.counts.some((x) => x.complete) ? 'Dönemsel sayım zamanı geldi. Bütün malzemeleri “Toplu sayım” ile sayın.' : 'İlk tam sayım yapılmadı. Bütün malzemeleri “Toplu sayım” ile sayın.') : null,
      requests.length ? requestsPanel(requests) : null,
      panel('Malzemeler', table([['Malzeme'], ['Stok', 1], ['Ortalama maliyet', 1], ['', 1]], active.map((i) => [i.name, h('span', { class: i.min_stock > 0 && i.stock <= i.min_stock ? 'bad' : '' }, qty(i.stock, i.unit)), unitCost(i),
        h('span', { class: 'row end' }, h('button', { 'aria-label': `${i.name} alış`, onclick: move(i, 'purchase') }, 'Alış'), h('button', { 'aria-label': `${i.name} fire`, onclick: move(i, 'waste') }, 'Fire'), h('button', { 'aria-label': `${i.name} sayım`, onclick: move(i, 'count') }, 'Sayım'), h('button', { 'aria-label': `${i.name} üretim reçetesi`, onclick: production(i) }, 'Üretim'), h('button', { 'aria-label': `${i.name} düzenle`, onclick: () => editIngredient(i) }, 'Düzenle'))]), 'Önce malzeme ekleyin, sonra ürünlere reçete yazın.')),
      need.length ? panel('Sipariş önerisi', table([['Malzeme'], ['Stok', 1], ['Hedef', 1], ['Sipariş', 1]], need.map((i) => [i.name, qty(i.stock, i.unit), qty(i.target_stock, i.unit), qty(i.target_stock - i.stock, i.unit)]))) : null,
      made.length ? panel('Üretilen yarı mamuller', table([['Ad'], ['Bir reçete', 1], ['Stok', 1], ['', 1]], made.map((i) => [i.name, qty(i.batch_qty, i.unit), qty(i.stock, i.unit), h('button', { class: 'primary', 'aria-label': `${i.name} üret`, onclick: produce(i) }, 'Üret')]))) : null,
      active.length ? countsPanel(counts, done) : null,
      active.length ? depotPanel(active, depot, done) : null,
      transferPanel,
      active.length ? panel('Ürün maliyetleri', table([['Ürün'], ['Satış', 1], ['Maliyet', 1], ['Maliyet oranı', 1], ['', 1]], products.map((p) => {
        // Oran, KDV hariç satış üzerinden hesaplanır.
        const net = (p.price * 100) / (100 + p.vat_rate); const pct = net ? Math.round((p.cost / net) * 100) : 0;
        return [p.name, tl(p.price), p.cost ? tl(p.cost) : '–', p.cost ? h('span', { class: pct > 40 ? 'bad' : '' }, `%${pct}`) : '–', h('button', { 'aria-label': `${p.name} reçetesi`, onclick: () => recipe(p) }, 'Reçete')];
      }))) : null,
      panel('Son hareketler', table([['Tarih'], ['Malzeme'], ['İşlem'], ['Miktar', 1], ['Tutar', 1], ['Açıklama'], ['Personel']], moves.map((m) => [date(m.created_at), m.name, KIND[m.kind], qty(m.qty, m.unit), tl(m.qty * m.unit_cost), m.note, m.user_name ?? '–'])))].filter(Boolean);
  },
};

// Raporlar ----------------------------------------------------------------------------------------
const METHOD = { cash: 'Nakit', card: 'Kart', meal: 'Yemek kartı', online: 'Online ödeme', account: 'Veresiye', points: 'Puan' };
const bars = (rows, label) => { const max = Math.max(1, ...rows.map((r) => r.total)); return h('div', { class: 'bars' }, rows.map((r) => h('div', { class: 'bar' }, h('span', {}, label(r)), h('i', { style: `width:${Math.max(0, (r.total / max) * 100)}%` }), h('span', { class: 'num' }, tl(r.total))))); };
const ACCOUNTS = { cash: 'Nakit', card: 'Kart', meal: 'Yemek kartı', online: 'Online ödeme', account: 'Veresiye', points: 'Puanla ödenen', balance: 'Açık adisyon ve iade farkı' };
function editAccounts() {
  const codes = state.settings.account_codes;
  const inputs = Object.entries(codes).map(([k, v]) => [k, h('input', { required: true, maxlength: 30, autocomplete: 'off', value: v })]);
  const label = (k) => ACCOUNTS[k] ?? `%${k.split('_')[1]} ${k.startsWith('vat') ? 'KDV' : 'satış'}`;
  formDialog('Hesap kodları', [h('p', { class: 'muted' }, 'Yevmiye fişinde kullanılır. Muhasebecinizin hesap planındaki kodları yazın.'), ...inputs.map(([k, el]) => field(label(k), el))], async () => {
    state.settings = await api('/settings', { account_codes: Object.fromEntries(inputs.map(([k, el]) => [k, el.value])) }, 'PUT'); toast('Hesap kodları kaydedildi');
  });
}
export async function loadAnalysis(main, isCurrent, from, to) {
  const day = (n) => new Date(Date.now() - n * 864e5 - 5 * 36e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
  from ??= day(6); to ??= day(0);
  const tomorrow = day(-1);
  const [r, f0] = await Promise.all([api(`/reports/range?from=${from}&to=${to}`), api(`/reports/forecast?day=${tomorrow}`)]);
  if (!isCurrent()) return;
  const f = h('input', { type: 'date', value: from, class: 'auto', 'aria-label': 'Başlangıç' }); const t = h('input', { type: 'date', value: to, class: 'auto', 'aria-label': 'Bitiş' });
  const run = guard(() => loadAnalysis(main, isCurrent, f.value, t.value));
  const preset = (label, a, b) => h('button', { onclick: guard(() => loadAnalysis(main, isCurrent, a, b)) }, label);
  main.replaceChildren(page('Raporlar', preset('Bugün', day(0), day(0)), preset('7 gün', day(6), day(0)), preset('30 gün', day(29), day(0)), f, t, h('button', { class: 'primary', onclick: run }, 'Göster'),
    h('a', { class: 'button', href: `/api/reports/range?format=csv&from=${from}&to=${to}`, download: true }, 'Excel (CSV)'), h('a', { class: 'button', href: `/api/reports/accounting?from=${from}&to=${to}`, download: true }, 'Muhasebe dosyası'),
    h('a', { class: 'button', href: `/api/reports/journal?from=${from}&to=${to}`, download: true }, 'Yevmiye fişi'), state.user.is_owner ? h('button', { class: 'quiet', onclick: editAccounts }, 'Hesap kodları') : null),
  h('div', { class: 'panel stats' }, cell('Ciro', tl(r.revenue)), cell('Adisyon', r.orders), cell('Ortalama adisyon', tl(r.orders ? Math.round(r.revenue / r.orders) : 0)), cell('Malzeme maliyeti', tl(r.food)), cell('Fire', tl(r.waste)), cell('Mal alışı', tl(r.purchase)), cell('Hazırlama süresi', r.prep_minutes == null ? '–' : `${r.prep_minutes.toLocaleString('tr-TR')} dk`)),
  r.alerts.length ? panel('Dikkat edilecekler', h('ul', {}, r.alerts.map((a) => h('li', {}, a)))) : '',
  h('div', { class: 'columns two' }, panel('Günlere göre ciro', bars(r.days, (d) => d.day.slice(8) + '.' + d.day.slice(5, 7))), panel('Saatlere göre ciro', bars(r.hours, (x) => `${String(x.hour).padStart(2, '0')}:00`)),
    panel('Ödeme türleri', bars(r.methods, (m) => METHOD[m.method])), panel('Kategoriler', bars(r.categories, (c) => c.name))),
  panel('Yarın için hazırlık tahmini', f0.based_on ? h('p', { class: 'muted' }, `Son ${f0.based_on} aynı günün ortalaması. Bayram ve özel günleri bilmez.`) : '',
    table([['Ürün'], ['Beklenen adet', 1]], f0.products.slice(0, 10).map((p) => [p.name, p.qty]), 'Tahmin için geçen haftalarda aynı güne ait satış gerekiyor.'),
    f0.ingredients.length ? table([['Malzeme'], ['Gereken', 1], ['Stok', 1]], f0.ingredients.map((i) => [i.name, qty(i.need, i.unit), h('span', { class: i.stock < i.need ? 'bad' : '' }, qty(i.stock, i.unit))])) : ''),
  panel('Personel', table([['Ad'], ['Adisyon', 1], ['Satış', 1], ['İptal', 1], ['İkram', 1], ['Mesai', 1]], r.staff.map((s) => [s.name, s.orders, tl(s.total), tl(s.voids), tl(s.comps), r.worked.find((w) => w.name === s.name) ? `${r.worked.find((w) => w.name === s.name).hours.toLocaleString('tr-TR')} saat` : '–']), 'Satış yok.')),
  panel('Sipariş kanalları', table([['Kanal'], ['Tür'], ['Adisyon', 1], ['Ciro', 1]], r.types.map((x) => [SOURCES[x.source] ?? x.source, { table: 'Masa', takeaway: 'Al götür', delivery: 'Paket' }[x.type], x.orders, tl(x.total)]), 'Satış yok.')),
  r.exempt.length ? panel('KDV istisnalı satışlar', table([['Gün'], ['Adisyon', 1], ['Ad'], ['Belge no'], ['Tutar', 1], ['Alınmayan KDV', 1]], r.exempt.map((x) => [new Date(`${x.day}T12:00:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }), x.order_no, x.name, x.doc_no, tl(x.total), tl(x.vat)]))) : '',
  panel('Ürünler', table([['Ürün'], ['Adet', 1], ['Tutar', 1]], r.products.map((p) => [p.name, p.qty, tl(p.total)]), 'Satış yok.')));
}

// Gelen siparişler ------------------------------------------------------------------------------------
// Elde olmayan ürünü çıkarıp kalanıyla onaylar. Neyin çıkarılabileceğini platform belirler.
function missingDialog(o, done) {
  const lines = new Map();
  for (const i of o.items) { const l = lines.get(i.line) ?? { ...i, qty: 0 }; l.qty += i.qty; lines.set(i.line, l); }
  const rows = [...lines.values()].map((l) => {
    const max = l.removable === 'reduce' ? l.qty - 1 : l.qty;
    const options = !l.removable || max < 1 ? [] : l.removable === 'all' ? [l.qty] : Array.from({ length: max }, (_, n) => n + 1);
    return { line: l.line, el: options.length ? field(`${l.qty} × ${l.name}`, select([['0', 'Var'], ...options.map((n) => [String(n), n === l.qty ? 'Hiç yok' : `${n} adet eksik`])], '0')) : h('p', { class: 'muted' }, `${l.qty} × ${l.name}: çıkarılamaz`) };
  });
  formDialog('Eksik ürün', [h('p', { class: 'muted' }, `Kalan ürünlerle onaylanır, değişiklik ${SOURCES[o.source] ?? o.source} tarafına bildirilir.`), ...rows.map((r) => r.el)], async () => {
    const missing = rows.map((r) => ({ line: r.line, qty: Number(r.el.querySelector('select')?.value ?? 0) })).filter((m) => m.qty);
    await api(`/incoming/${o.id}/accept`, { missing }); done();
  }, 'Onayla ve mutfağa gönder');
}
export const showIncoming = guard(async (after) => {
  const [list, cancelled] = await Promise.all([api('/incoming'), api('/incoming/cancelled')]);
  if (!list.length && !cancelled.length) { toast('Bekleyen sipariş yok'); return; }
  dialog('Gelen siparişler', (close) => {
    const act = (fn) => guard(async () => { await fn(); close(); after(); });
    return h('div', { class: 'stack' }, h('h2', {}, 'Gelen siparişler'), cancelled.map((o) => h('section', { class: 'panel flat' }, h('b', { class: 'bad' }, `${SOURCES[o.source] ?? o.source} ${o.cancelled_at ? 'siparişi iptal etti' : 'uyarısı'}`),
      h('p', {}, o.cancelled_at ? `${o.name}${o.order_no ? `, adisyon ${o.order_no}` : ''}. Hazırlanıyorsa durdurun, ödemesini iade edip adisyonu iptal edin.` : `${o.name}${o.order_no ? `, adisyon ${o.order_no}` : ''}: ${o.notice}`), h('button', { onclick: act(() => api(`/incoming/${o.id}/seen`, {})) }, 'Gördüm'))), list.map((o) => h('section', { class: 'panel flat' },
      h('div', { class: 'spread' }, h('b', {}, o.table_name ?? `${o.type === 'delivery' ? 'Paket' : 'Al götür'}: ${o.name}`), h('span', { class: 'muted' }, `${SOURCES[o.source] ?? o.source}, ${clock(o.created_at)}`)),
      o.due_at ? h('b', { class: 'ileri' }, `${new Date(o.due_at).toDateString() === new Date().toDateString() ? 'Bugün' : new Date(o.due_at).toLocaleDateString('tr-TR', { weekday: 'long' })} ${clock(o.due_at)} için${o.status === 'planned' ? ', onaylandı' : ''}`) : null, o.status === 'pending' && o.reason ? h('p', { class: 'bad' }, `Mutfağa gönderilemedi: ${o.reason}. Müşteriyi arayın.`) : null,
      o.items.map((i) => h('div', {}, `${i.qty} × ${i.name ?? 'Silinmiş ürün'}`, h('span', { class: 'muted' }, [i.options?.filter(Boolean).join(', '), i.note].filter(Boolean).map((x) => ` · ${x}`).join('')))),
      h('p', { class: 'muted' }, [phone(o.phone), o.address, o.note].filter(Boolean).join(' · ')),
      h('div', { class: 'spread' }, h('span', {}, o.prepaid ? 'Ödendi' : 'Ödeme alınacak'), h('b', { class: 'num' }, tl(o.total))),
      o.items.some((i) => i.removable) && [...new Set(o.items.map((i) => i.line))].length + o.items.reduce((a, i) => a + i.qty, 0) > 2 ? h('button', { class: 'quiet', onclick: () => missingDialog(o, () => { close(); after(); }) }, 'Eksik ürün var') : null,
      h('div', { class: 'actions' }, h('button', { class: 'danger', onclick: () => { const reason = select(['Restoran yoğun', 'Ürün tükendi', 'Teslimat bölgesi dışında', 'Geçersiz sipariş'].map((x) => [x, x])); formDialog('Siparişi reddet', [field('Sebep', reason)], async () => { await api(`/incoming/${o.id}/reject`, { reason: reason.value }); close(); after(); }, 'Reddet'); } }, 'Reddet'),
        h('button', { class: 'primary', onclick: act(async () => { const r = await api(`/incoming/${o.id}/accept`, o.status === 'planned' ? { now: true } : {}); if (r.planned) toast('Onaylandı. Saati yaklaşınca mutfağa kendiliğinden düşer.'); }) }, o.status === 'planned' ? 'Şimdi mutfağa gönder' : o.due_at ? 'Onayla' : 'Onayla ve mutfağa gönder')))),
    h('button', { class: 'quiet', onclick: close }, 'Kapat'));
  });
});

// Kampanyalar ve QR ------------------------------------------------------------------------------------
const DAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const localDay = (d) => (d ? d.split('-').reverse().join('.') : 'Süresiz');
export function voucherPanel(vouchers, ui) {
  const add = () => {
    const name = input('', { maxlength: 60, placeholder: 'Yaz kampanyası' }); const code = input('', { maxlength: 40, placeholder: 'Boşsa rastgele üretilir' }); const count = h('input', { type: 'number', min: 1, max: 500, value: 1 });
    const kind = select([['percent', 'Yüzde (%)'], ['amount', 'Tutar (TL)']]); const value = input('', { inputmode: 'decimal', required: true }); const min = input('0', { inputmode: 'decimal' }); const uses = h('input', { type: 'number', min: 1, max: 100000, value: 1 }); const until = h('input', { type: 'date' });
    formDialog('Kupon oluştur', [field('Ad', name), field('Kod', code), field('Kaç kupon (kod boşsa)', count), field('İndirim türü', kind), field('İndirim', value), field('En az adisyon tutarı (TL)', min), field('Her kupon kaç kez kullanılabilir', uses), field('Son gün (boş = süresiz)', until)], async () => {
      const r = await api('/vouchers', { name: name.value, code: code.value || undefined, count: Number(count.value), kind: kind.value, value: kind.value === 'percent' ? Number(value.value) : needTl(value), min_total: needTl(min), max_uses: Number(uses.value), expires_on: until.value || null }); ui.reload();
      dialog('Kuponlar', (close) => h('div', { class: 'stack' }, h('h2', {}, `${r.codes.length} kupon hazır`), h('textarea', { rows: 8, readonly: true, 'aria-label': 'Kupon kodları' }, r.codes.join('\n')), h('button', { class: 'primary', onclick: close }, 'Tamam')));
    }, 'Oluştur');
  };
  return h('section', { class: 'panel scroll' }, h('div', { class: 'spread head' }, h('h2', {}, 'Kuponlar'), h('button', { onclick: add }, 'Kupon oluştur')), table([['Kod'], ['İndirim', 1], ['En az', 1], ['Son gün'], ['Kullanım', 1], ['', 1]], vouchers.slice(0, 50).map((v) => [`${v.code}${v.name ? ` (${v.name})` : ''}`, v.kind === 'percent' ? `%${v.value}` : tl(v.value), v.min_total ? tl(v.min_total) : '–', localDay(v.expires_on), `${v.used}/${v.max_uses}`,
    h('button', { 'aria-label': `${v.code} ${v.active ? 'kapat' : 'aç'}`, onclick: guard(async () => { await api(`/vouchers/${v.id}/active`, { active: !v.active }); ui.reload(); }) }, v.active ? 'Kapat' : 'Aç')]), 'Müşterilerinize kodla kullanılan indirim verin.'));
}
export function campaignPanel(campaigns, categories, ui, products = []) {
  const edit = (c) => {
    const name = input(c?.name, { required: true, maxlength: 60, placeholder: 'Mutlu saatler' }); const rule = dealFields({ h, field, pick: select }, c);
    const list = products.filter((p) => p.active || p.id === c?.product_id || p.id === c?.gift_product_id).map((p) => [p.id, p.name]); const prod = select([['', 'Kategorinin tamamı'], ...list], c?.product_id ?? ''); const gift = select([['', 'Seçin'], ...list], c?.gift_product_id ?? ''); const giftBox = field('Hediye ürün', gift); rule.onKind((k) => { giftBox.hidden = k !== 'gift'; });
    const cat = select([['', 'Tüm menü'], ...categories.map((x) => [x.id, x.name])], c?.category_id ?? ''); const days = DAYS.map((d, i) => check(d, c ? c.days.includes(i + 1) : true));
    const a = h('input', { type: 'time', required: true, value: c?.start_time ?? '14:00' }); const b = h('input', { type: 'time', required: true, value: c?.end_time ?? '17:00' }); const on = check('Etkin', c?.active ?? true);
    formDialog(c ? 'Kampanyayı düzenle' : 'Yeni kampanya', [field('Ad', name), rule.el, giftBox, field('Kategori', cat), field('Yalnız bu ürün', prod), h('div', { class: 'row wrap' }, days.map((d) => d.el)), field('Başlangıç', a), field('Bitiş', b), on.el], async () => {
      if (rule.value.kind === 'gift' && !gift.value) throw new Error('Hediye ürünü seçin');
      await api(c ? `/campaigns/${c.id}` : '/campaigns', { name: name.value, ...rule.value, category_id: cat.value, product_id: prod.value || null, gift_product_id: gift.value || null, days: days.flatMap((d, i) => (d.value ? [i + 1] : [])), start_time: a.value, end_time: b.value, active: on.value }, c ? 'PUT' : 'POST'); ui.reload();
    });
  };
  return h('section', { class: 'panel scroll' }, h('div', { class: 'spread head' }, h('h2', {}, 'Kampanyalar'), h('button', { onclick: () => edit() }, 'Kampanya ekle')),
    table([['Ad'], ['Kampanya'], ['Nerede'], ['Ne zaman'], ['', 1]], campaigns.map((c) => [c.name + (c.active ? '' : ' (kapalı)'), dealText(c, products.find((p) => p.id === c.gift_product_id)?.name), products.find((p) => p.id === c.product_id)?.name ?? categories.find((x) => x.id === c.category_id)?.name ?? 'Tüm menü',
      `${c.days.length === 7 ? 'Her gün' : c.days.map((d) => DAYS[d - 1]).join(', ')} ${c.start_time}-${c.end_time}`, h('button', { 'aria-label': `${c.name} düzenle`, onclick: () => edit(c) }, 'Düzenle')]), 'Yüzde indirim, “3 al 2 öde” veya hediye ürün. Belirli gün ve saatlerde kendiliğinden uygulanır.'));
}
export const printQrCodes = guard(async () => {
  const codes = await api('/qr-codes');
  const area = h('div', { id: 'print', class: 'qr' }, codes.map((c) => h('figure', {}, h('img', { alt: '', src: `data:image/svg+xml,${encodeURIComponent(c.svg)}` }), h('figcaption', {}, h('b', {}, c.label), h('br'), 'Menü için okutun'))));
  document.body.append(area);
  await Promise.all([...area.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
  window.print();
  area.remove();
});

// Yedek ve güncelleme ----------------------------------------------------------------------------------
export function backupPanel(sys, ui) {
  const wait = (text) => dialog(text, () => h('div', { class: 'stack' }, h('h2', {}, text), h('p', {}, 'Program birazdan kendiliğinden açılır. Bilgisayarı kapatmayın.')));
  const comeBack = () => { let seenDown = false; const t0 = Date.now(); const timer = setInterval(async () => { const ok = await fetch('/healthz').then((r) => r.ok, () => false); if (!ok) seenDown = true; else if (seenDown || Date.now() - t0 > 90_000) { clearInterval(timer); location.reload(); } }, 1500); };
  const restore = (b) => () => formDialog('Yedeğe dön', [h('p', {}, `${date(b.at)} tarihli yedeğe dönülecek. Bu andan sonraki kayıtlar ekrandan kalkar; şimdiki veritabanı bilgisayarda ayrıca saklanır.`)], async () => { await api('/system/restore', { file: b.file }); setTimeout(() => { wait('Yedek geri yükleniyor'); comeBack(); }); }, 'Yedeğe dön');
  const install = () => formDialog(`Sürüm ${sys.update.version}`, [h('p', {}, 'Önce yedek alınır, sonra program bir dakikadan kısa süre kapanır. Sorun çıkarsa eski sürüme dönülür.')], async () => { await api('/system/update', {}); setTimeout(() => { wait('Güncelleniyor'); comeBack(); }); }, 'Şimdi güncelle');
  return h('section', { class: 'panel scroll' }, h('div', { class: 'spread head' }, h('h2', {}, 'Yedek ve güncelleme'), h('button', { onclick: guard(async () => { await api('/system/backup', {}); toast('Yedek alındı'); ui.reload(); }) }, 'Şimdi yedekle')),
    h('p', { class: 'muted' }, `Sürüm ${sys.version}. Yedek klasörü: ${sys.dir}`), sys.error ? h('p', { class: 'bad' }, `Son yedek alınamadı: ${sys.error}`) : null,
    sys.failed ? h('p', { class: 'bad' }, `Sürüm ${sys.failed.version} kurulamadı, önceki sürüme dönüldü.`) : null,
    sys.update ? h('div', { class: 'spread head' }, h('p', {}, `Sürüm ${sys.update.version} hazır. Kasa kapanınca kendiliğinden kurulur.`), h('button', { class: 'primary', onclick: install }, 'Şimdi güncelle')) : null,
    table([['Yedek'], ['Boyut', 1], ['', 1]], sys.backups.map((b) => [date(b.at), `${(b.size / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 0 })} KB`, sys.managed ? h('button', { 'aria-label': `${date(b.at)} yedeğine dön`, onclick: restore(b) }, 'Geri dön') : null]), 'Henüz yedek yok.'));
}
