import { h, tl, plain, parseTl, clock, needTl, toast, guard, dialog, formDialog, field, select, api, can, state } from './core.js';
import { paymentsDialog } from './orders.js';
import { fiscalOn, fiscalPanel, sendReceipt } from './fiscal.js';
import { invoicePanel, makeInvoice } from './invoices.js';

export const load = async () => { const [cash, closed, fiscal, invoices] = await Promise.all([api('/cash'), api('/orders/closed'), fiscalOn() ? api('/fiscal') : null, can('payment') ? api('/invoices') : null]); return { cash, closed, fiscal, invoices }; };

const money = (props = {}) => h('input', { inputmode: 'decimal', autocomplete: 'off', required: true, ...props });
const cell = (label, value) => h('div', {}, h('span', { class: 'muted' }, label), h('b', { class: 'num' }, value));

export function render({ cash, closed, fiscal: device, invoices }, ui) {
  const invoiced = new Set((invoices?.rows ?? []).filter((i) => i.status !== 'cancelled').map((i) => i.order_id));
  const { shift, movements, foreign, summary: s } = cash;
  const openShift = () => { const a = money(); formDialog('Kasayı aç', [field('Kasadaki başlangıç parası (TL)', a)], async () => { await api('/cash/open', { amount: needTl(a) }); ui.reload(); }, 'Kasayı aç'); };
  const card = () => {
    const no = h('input', { required: true, maxlength: 40, autocomplete: 'off', autofocus: true }); const name = h('input', { maxlength: 60, autocomplete: 'off' }); const a = money(); const m = select([['cash', 'Nakit'], ['card', 'Kart']]);
    formDialog('Hediye / ön ödemeli kart yükle', [field('Kart numarası (okutun veya yazın)', no), field('Ad (isteğe bağlı)', name), field('Yüklenen tutar (TL)', a), field('Ödeme', m), h('p', { class: 'muted' }, 'Harcarken adisyona müşteri olarak kart numarasını ekleyin, sonra “Karttan” ile ödeyin.')], async () => { await api('/cards', { card_no: no.value, name: name.value, amount: needTl(a), method: m.value }); toast('Kart yüklendi'); ui.reload(); }, 'Yükle');
  };
  const movement = (kind) => () => {
    const a = money(); const r = h('input', { required: true, maxlength: 200, autocomplete: 'off' });
    formDialog(kind === 'in' ? 'Kasaya para ekle' : 'Kasadan para çıkar', [field('Tutar (TL)', a), field('Açıklama', r)],
      async () => { await api('/cash/movements', { kind, amount: needTl(a), reason: r.value }); ui.reload(); });
  };
  const openDrawer = () => { const r = h('input', { required: true, maxlength: 200, autocomplete: 'off', value: 'Para bozdurma' }); formDialog('Çekmeceyi aç', [field('Sebep', r), h('p', { class: 'muted' }, 'Açan kişi ve sebep işlem kaydına yazılır.')], async () => { await api('/cash/drawer', { reason: r.value }); toast('Çekmece açılıyor'); }, 'Aç'); };
  // Gün sonu üç adımdır: kontrol, sayım, sonuç. Kontroldeki uyarılar kapatmayı engellemez.
  const closeShift = guard(async () => {
    const c = await api('/cash/checklist');
    const rows = [[c.open_orders, 'açık adisyon var', 'Açık adisyon yok'], [c.open_deliveries, 'açık paket var', 'Açık paket yok'], [c.fiscal_waiting, 'yazarkasa işlemi sonuçlanmadı', 'Yazarkasada bekleyen yok'],
      ...(state.settings.fiscal_tracking ? [[c.no_fiscal, 'adisyonun fişi işlenmemiş', 'Bütün fişler işlenmiş']] : []), [c.failed_prints, 'fiş basılamamış', 'Basılamayan fiş yok'], [c.working.length, `kişinin mesaisi açık: ${c.working.join(', ')}`, 'Açık mesai yok']];
    dialog('Gün sonu kontrolü', (close) => h('div', { class: 'stack' }, h('h2', {}, 'Gün sonu: 1. Kontrol'), h('ul', { class: 'kontrol' }, rows.map(([n, bad, ok]) => h('li', { class: n ? 'eksik' : '' }, n ? `${n} ${bad}` : ok))),
      h('div', { class: 'actions' }, h('button', { onclick: close }, 'Vazgeç'), h('button', { class: 'onay', onclick: () => { close(); countCash(); } }, rows.some(([n]) => n) ? 'Yine de saymaya geç' : 'Saymaya geç'))));
  });
  const countCash = () => {
    const a = money(); const n = h('input', { maxlength: 300, autocomplete: 'off' }); const cardTotal = money({ required: false, placeholder: 'Saymadıysanız boş bırakın' });
    // Banknot adetlerini yazınca toplam kendiliğinden çıkar.
    const notes = [200, 100, 50, 20, 10, 5, 1].map((v) => [v, h('input', { inputmode: 'numeric', maxlength: 4, autocomplete: 'off', 'aria-label': `${v} TL adedi`, oninput: () => { a.value = plain(notes.reduce((t, [x, el]) => t + x * 100 * (Number(el.value.replace(/\D/g, '')) || 0), 0)); } })]);
    formDialog('Gün sonu: 2. Sayım', [h('details', {}, h('summary', {}, 'Banknotları adetle say'), h('div', { class: 'banknotlar' }, notes.map(([v, el]) => h('label', {}, `${v} TL`, el)), h('p', { class: 'muted' }, '1 TL: bütün bozuklukların TL toplamı'))), foreign?.length ? h('p', {}, `Çekmecedeki döviz: ${foreign.map((f) => `${f.total.toLocaleString('tr-TR')} ${f.code}`).join(', ')}. TL karşılığını sayılan nakde ekleyin.`) : null, field('Çekmecedeki nakit (TL)', a), field('POS cihazlarının gün sonu toplamı: kart ve yemek kartı (TL)', cardTotal), field('Not', n)], async () => {
      const r = await api('/cash/close', { counted: needTl(a), counted_card: cardTotal.value.trim() ? parseTl(cardTotal.value) ?? needTl(cardTotal) : null, note: n.value });
      ui.reload();
      const diff = (label, v) => h('div', { class: `spread total ${v ? 'bad' : ''}` }, label, h('span', { class: 'num' }, v > 0 ? `+${tl(v)}` : tl(v)));
      dialog('Kasa kapandı', (close) => h('div', { class: 'stack' }, h('h2', {}, 'Gün sonu: 3. Kasa kapandı'),
        h('div', { class: 'spread' }, 'Olması gereken nakit', h('b', { class: 'num' }, tl(r.expected))), h('div', { class: 'spread' }, 'Sayılan', h('b', { class: 'num' }, tl(r.counted))),
        diff('Nakit farkı', r.difference),
        r.card_difference != null ? [h('div', { class: 'spread' }, 'Kasadaki kart toplamı', h('b', { class: 'num' }, tl(r.expected_card))), h('div', { class: 'spread' }, 'POS cihazları', h('b', { class: 'num' }, tl(r.counted_card))), diff('Kart farkı', r.card_difference)] : null,
        h('button', { class: 'primary', onclick: close }, 'Tamam')));
    }, 'Kasayı kapat');
  };
  const fiscal = (o) => () => {
    const no = h('input', { required: true, maxlength: 40, autocomplete: 'off', value: o.fiscal_no ?? '' });
    formDialog(`Adisyon ${o.order_no}: yazarkasa fişi`, [field('Fiş numarası', no)], async () => { await api(`/orders/${o.id}/fiscal`, { fiscal_no: no.value }); ui.reload(); });
  };
  const track = state.settings.fiscal_tracking;
  const missing = closed.filter((o) => o.status === 'paid' && o.total > 0 && !o.fiscal_no);
  return [
    h('div', { class: 'spread head' }, h('div', {}, h('h1', {}, 'Kasa'), h('span', { class: 'muted' }, shift ? `${shift.opened_by} açtı, ${clock(shift.opened_at)}` : 'Kasa kapalı')),
      s ? h('div', { class: 'cekmece' }, h('span', {}, 'Çekmecede olmalı'), h('b', { class: 'num' }, tl(s.expected))) : null),
    h('div', { class: 'tuslar' }, shift ? [
      can('cash_movement') ? [h('button', { class: 'yesil', onclick: movement('in') }, 'Para ekle'), h('button', { class: 'kirmizi', onclick: movement('out') }, 'Para çıkar')] : null,
      h('button', { class: 'mavi', onclick: card }, 'Kart yükle'),
      state.settings.drawer_printer_id && can('cash_movement') ? h('button', { class: 'mavi', onclick: openDrawer }, 'Çekmeceyi aç') : null,
      can('shift') ? h('button', { class: 'siyah', onclick: closeShift }, 'Kasayı kapat') : null,
    ] : can('shift') ? h('button', { class: 'yesil', onclick: openShift }, 'Kasayı aç') : null),
    s ? h('div', { class: 'panel stats' }, cell('Açılış', tl(s.opening_amount)), cell('Nakit satış', tl(s.cash)), cell('Kart satış', tl(s.card)),
      cell('Giren / çıkan', `${tl(s.cash_in)} / ${tl(s.cash_out)}`), cell('Veresiye tahsilatı', tl(s.collected))) : null,
    foreign?.length ? h('p', { class: 'panel' }, `Dövizle alınan: ${foreign.map((f) => `${f.total.toLocaleString('tr-TR')} ${f.code}`).join(', ')} (TL karşılığı nakit satışın içinde)`) : null,
    movements?.length ? h('section', { class: 'panel scroll' }, h('h2', {}, 'Para hareketleri'), h('table', {}, movements.map((m) => h('tr', {},
      h('td', {}, clock(m.created_at)), h('td', {}, m.reason), h('td', { class: 'num' }, `${m.kind === 'in' ? '+' : '−'}${tl(m.amount)}`))))) : null,
    fiscalPanel(device, ui),
    invoicePanel(invoices, ui),
    h('section', { class: 'panel scroll' }, h('h2', {}, 'Bugün kapanan adisyonlar'),
      track && missing.length ? h('p', { class: 'bad' }, `${missing.length} adisyonun yazarkasa fişi işlenmemiş.`) : null, closed.length ? h('table', {}, closed.map((o) => h('tr', {},
      h('td', {}, clock(o.closed_at)), h('td', {}, `${o.customer_label ? `${o.table_name}: ${o.customer_label}` : o.table_name} (${o.order_no})`, o.status === 'refunded' ? h('span', { class: 'muted' }, ' iade edildi') : null),
      h('td', { class: 'num' }, tl(o.total)),
      track ? h('td', { class: 'num' }, device?.connected && o.status === 'paid' && o.total > 0 && !o.fiscal_no ? [h('button', { 'aria-label': `Adisyon ${o.order_no} fişini yazarkasaya gönder`, onclick: sendReceipt(o.id, () => ui.reload()) }, 'Fişini kes'), ' '] : null, h('button', { 'aria-label': `Adisyon ${o.order_no} yazarkasa fişi`, onclick: fiscal(o) }, o.fiscal_no ? `${/^[A-Z0-9]{3}20\d{11}$/.test(o.fiscal_no) ? 'Fatura' : 'Fiş'} ${o.fiscal_no}` : 'Fiş no gir')) : null,
      invoices?.enabled ? h('td', { class: 'num' }, o.status === 'paid' && o.total > 0 && !o.fiscal_no && !invoiced.has(o.id) ? h('button', { 'aria-label': `Adisyon ${o.order_no} için fatura kes`, onclick: makeInvoice(o, ui) }, 'Fatura kes') : null) : null,
      h('td', { class: 'num' }, can('refund') && o.payments.length ? h('button', { 'aria-label': `Adisyon ${o.order_no} ödemeleri`, onclick: () => paymentsDialog(o, () => ui.reload()) }, 'Ödemeler') : null))))
      : h('p', { class: 'muted' }, 'Henüz kapanan adisyon yok.')),
  ].filter(Boolean);
}

const ACTIONS = { depot_move: 'Depodan depoya taşıma', payslip: 'Bordro', payslip_delete: 'Bordro silme', payroll_params: 'Bordro oranları',
  setup: 'İlk kurulum', office_open: 'Arka ofise giriş', item_void: 'Ürün iptali', item_comp: 'İkram', staff_meal: 'Personel yemeği', vat_exempt: 'KDV istisnası', target_bonus: 'Hedef ödülü', discount: 'İndirim', table_move: 'Masa taşıma', table_merge: 'Masa birleştirme',
  refund: 'Ödeme iadesi', payment_method: 'Ödeme türü düzeltme', shift_open: 'Kasa açılışı', shift_close: 'Kasa kapanışı', drawer_open: 'Çekmece açma', cash_in: 'Kasaya giriş', cash_out: 'Kasadan çıkış',
  item_price: 'Adisyonda fiyat değişikliği', waiter_change: 'Garson değişikliği', leave_decision: 'İzin kararı', voucher: 'Kupon', voucher_create: 'Kupon oluşturma', card_load: 'Kart yükleme', card_import: 'Toplu kart yükleme', supplier_payment: 'Tedarikçi ödemesi', purchase_purchase: 'Alış faturası', purchase_return: 'Alış iadesi', expense: 'Gider', expense_delete: 'Gider silme', production: 'Üretim', split: 'Parçalama', transfer_request: 'Şubeden istek', transfer_shipment: 'Şubeye sevkiyat', transfer_receive: 'Sevkiyat kabulü', staff_terms: 'Ücret tanımı', staff_payment: 'Personel ödemesi',
  price_change: 'Fiyat değişikliği', staff_save: 'Personel kaydı', role_save: 'Rol kaydı', settings_save: 'Ayar değişikliği', account_charge: 'Veresiye', account_collect: 'Veresiye tahsilatı', credit_limit: 'Veresiye sınırı',
  bank_account: 'Banka hesabı', bank_move: 'Banka hareketi', bank_move_delete: 'Banka hareketi silindi', cheque_given: 'Çek/senet verildi', cheque_received: 'Çek/senet alındı', cheque_paid: 'Çek/senet ödendi', cheque_endorse: 'Çek/senet cirosu', cheque_bounce: 'Karşılıksız çek/senet', cheque_cancel: 'Çek/senet geri alındı', cheque_undo: 'Çek/senet işlemi geri alındı',
  purchase_approve: 'Satın alma onayı', purchase_reject: 'Satın alma reddi', period_close: 'Dönem kapanışı', incoming_plan: 'İleri saatli sipariş onayı', fiscal_no: 'Yazarkasa fişi', invoice: 'Fatura', invoice_cancel: 'Fatura iptali', courier_call: 'Kurye çağırma', courier_cancel: 'Kurye iptali', fiscal_bypass: 'Yazarkasasız tahsilat', fiscal_cancel: 'Yazarkasa işleminden vazgeçme', fiscal_resolve: 'Karşılıksız fiş incelemesi', customer_erase: 'Müşteri silme', deposit: 'Kapora', deposit_refund: 'Kapora iadesi', event_order: 'Etkinlik adisyonu', backup_restore: 'Yedeğe dönüş', stock_waste: 'Fire', stock_count: 'Stok sayımı', incoming_reject: 'Sipariş reddi', incoming_missing: 'Siparişten çıkarılan ürün',
};
function describe({ action, detail: d }) {
  if (action === 'credit_limit') return `${tl(d.from)} → ${tl(d.to)}`;
  if (action === 'item_price') return `${d.table}, ${d.product}: ${tl(d.from)} → ${tl(d.to)}, ${d.reason}`;
  if (action === 'waiter_change') return `${d.table} → ${d.to}`;
  if (action === 'staff_payment') return '';
  if (action === 'price_change') return `${d.product}: ${tl(d.from)} → ${tl(d.to)}`;
  if (action.startsWith('table_')) return `${d.from} → ${d.to}`;
  if (action === 'shift_close') return `Fark ${tl(d.amount)}${d.card_difference != null ? `, kart farkı ${tl(d.card_difference)}` : ''}${d.reason ? `, ${d.reason}` : ''}`;
  return [d.table, d.product && `${d.qty} × ${d.product}`, d.amount != null && tl(d.amount), d.reason, d.name].filter(Boolean).join(', ');
}
const list = (title, head, rows, empty) => h('section', { class: 'panel scroll' }, h('h2', {}, title), rows.length
  ? h('table', {}, h('tr', {}, head.map(([t, n]) => h('th', { class: n && 'num' }, t))), rows.map((r) => h('tr', {}, r.map((v, i) => h('td', { class: head[i][1] && 'num' }, v)))))
  : h('p', { class: 'muted' }, empty));

export async function loadReport(main, isCurrent, day = '') {
  const r = await api(`/reports/day${day && `?day=${day}`}`);
  if (!isCurrent()) return;
  // 72 mm fiş yazıcısına da normal yazıcıya da sığar.
  const print = () => {
    const line = (a, b) => h('div', {}, h('span', {}, a), h('span', {}, String(b)));
    const title = (t) => h('div', { class: 'w', style: 'margin-top:3mm;border-top:1px dashed #000' }, t);
    const area = h('div', { id: 'print' }, h('div', { class: 'c b' }, state.settings.restaurant_name), h('div', { class: 'c' }, `Gün sonu ${r.day.split('-').reverse().join('.')}`), title('Özet'),
      line('Tahsilat', tl(r.total)), line('Nakit', tl(r.cash)), line('Kart', tl(r.card)), line('Diğer', tl(r.total - r.cash - r.card)), line('Kapanan adisyon', r.orders), line('İndirim', tl(r.discounts)), line('İade', tl(r.refunds)),
      title('KDV'), ...r.vat.map((v) => line(`%${v.rate} (${tl(v.gross)})`, tl(v.vat))),
      title('Kasalar'), ...r.shifts.flatMap((s) => (s.closed_at ? [line(`${s.opened_by} ${clock(s.opened_at)}-${clock(s.closed_at)}`, tl(s.counted_cash)), line('  Fark', tl(s.counted_cash - s.expected_cash)), ...(s.counted_card == null ? [] : [line('  Kart farkı', tl(s.counted_card - s.expected_card))])] : [line(`${s.opened_by} ${clock(s.opened_at)}`, 'Açık')])),
      title('Ürünler'), ...r.products.filter((p) => p.qty).map((p) => line(`${p.qty} ${p.name}`, tl(p.total))), h('div', { class: 'c', style: 'margin-top:4mm' }, 'Mali değeri yoktur'));
    document.body.append(area); window.print(); area.remove();
  };
  main.replaceChildren(
    h('div', { class: 'spread head' }, h('h1', {}, 'Gün Sonu'), h('button', { onclick: print }, 'Yazdır'), h('input', { type: 'date', 'aria-label': 'Gün', class: 'auto', value: r.day,
      onchange: guard((e) => e.target.value && loadReport(main, isCurrent, e.target.value)) })),
    h('div', { class: 'panel stats' }, cell('Tahsilat', tl(r.total)), cell('Nakit', tl(r.cash)), cell('Kart', tl(r.card)), cell('Diğer ödemeler', tl(r.total - r.cash - r.card)), cell('Kapanan adisyon', r.orders), cell('İndirim', tl(r.discounts)), cell('İade', tl(r.refunds))),
    state.settings.fiscal_tracking && r.no_fiscal ? h('p', { class: 'bad' }, `${r.no_fiscal} adisyonun (${tl(r.no_fiscal_total)}) yazarkasa fişi işlenmemiş.`) : '',
    r.open_orders ? h('p', { class: 'muted' }, `Şu an ${r.open_orders} açık adisyon var; günü kapatmadan kontrol edin.`) : '',
    list('Satılan ürünler', [['Ürün'], ['Adet', 1], ['İkram', 1], ['Tutar', 1]], r.products.map((p) => [p.name, p.qty ?? 0, p.comp || '–', tl(p.total)]), 'Bu gün satış yok.'),
    list('KDV dökümü (bilgi amaçlı)', [['Oran'], ['KDV dahil satış', 1], ['KDV', 1]], r.vat.map((v) => [`%${v.rate}`, tl(v.gross), tl(v.vat)]), 'Bu gün satış yok.'),
    list('Kasalar', [['Açan'], ['Kapatan'], ['Olması gereken', 1], ['Sayılan', 1], ['Fark', 1], ['Kart farkı', 1]], r.shifts.map((s) => [`${s.opened_by} ${clock(s.opened_at)}`,
      s.closed_at ? `${s.closed_by} ${clock(s.closed_at)}` : 'Açık', ...(s.closed_at ? [tl(s.expected_cash), tl(s.counted_cash), tl(s.counted_cash - s.expected_cash), s.counted_card == null ? 'Sayılmadı' : tl(s.counted_card - s.expected_card)] : ['–', '–', '–', '–'])]), 'Bu gün kasa açılmadı.'),
    list('İşlem kaydı', [['Saat'], ['Personel'], ['Onaylayan'], ['İşlem'], ['Ayrıntı']], r.log.map((l) => [clock(l.at), l.user_name, l.approver_name ?? '–', ACTIONS[l.action] ?? l.action, describe(l)]), 'Kayıt yok.'));
}
