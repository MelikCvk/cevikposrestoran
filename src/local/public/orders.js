import { h, tl, plain, parseTl, needTl, newId, clock, toast, guard, dialog, formDialog, field, select, api, can, state, check } from './core.js';
import { pickCustomer } from './modules.js';
import { fiscalOn, watchJob, sendReceipt } from './fiscal.js';

let category = null;
let table = null; // { id, area, name } | { orderId, name } | { takeaway: true, label, name }
let soldOutMode = false;
let station = localStorage.getItem('mutfak-istasyon') ?? '';
export const openOrder = (t) => { table = t; };
export const isOpen = () => !!table;

export async function load() {
  if (!table) return api('/tables');
  const [order, menu] = await Promise.all([
    table.id ? api(`/tables/${table.id}/order`) : table.orderId ? api(`/orders/${table.orderId}`) : null, api('/menu')]);
  return { order: order?.status === 'open' ? order : null, menu };
}
// Yeni gel-al veya paket: kayıtlı müşteri seçilirse adı ve adresi hazır gelir.
export function newOrder(type, ui, initial = '') {
  const start = (c) => {
    const label = h('input', { maxlength: 60, autocomplete: 'off', value: c?.name ?? '', placeholder: type === 'delivery' ? '' : 'İsteğe bağlı', readonly: !!c });
    const saved = c?.addresses?.length ? select([...c.addresses.map((a) => [a.address, `${a.label}: ${a.address}`]), ['', 'Başka adres']]) : null;
    const address = h('textarea', { rows: 2, maxlength: 300 });
    const other = field('Adres', address);
    if (saved) { other.hidden = true; saved.addEventListener('change', () => { other.hidden = saved.value !== ''; }); }
    const note = h('input', { maxlength: 300, autocomplete: 'off', placeholder: 'Zil, kat, tarif' });
    formDialog(type === 'delivery' ? 'Yeni paket' : 'Yeni gel-al', [field('Müşteri', label), type === 'delivery' ? [saved ? field('Kayıtlı adres', saved) : null, other, field('Teslimat notu', note)] : null], () => {
      const a = saved?.value || address.value.trim();
      if (type === 'delivery' && !a) throw new Error('Adres yazın');
      ui.openOrder({ takeaway: true, type, label: label.value, customer_id: c?.id, address: a, delivery_note: note.value, name: label.value || (type === 'delivery' ? 'Paket' : 'Gel-al') });
    }, 'Ürün seç');
  };
  if (!can('customers')) return start(null);
  if (initial) return pickCustomer(start, initial);
  dialog('Müşteri', (close) => h('div', { class: 'stack' }, h('h2', {}, type === 'delivery' ? 'Yeni paket' : 'Yeni gel-al'),
    h('button', { class: 'primary', onclick: () => { close(); pickCustomer(start); } }, 'Kayıtlı müşteri seç'), h('button', { onclick: () => { close(); start(null); } }, 'Müşterisiz devam et'), h('button', { class: 'quiet', onclick: close }, 'Vazgeç')));
}
export const render = (data, ui) => (table ? renderOrder(data, ui) : renderTables(data, ui));

function renderTables({ tables, takeaway }, ui) {
  const open = (t) => () => { table = t; ui.reload(); };
  const areas = tables.reduce((m, t) => m.set(t.area, [...(m.get(t.area) ?? []), t]), new Map());
  const card = (name, due, busy, onclick, r) => h('button', { class: `table${busy ? ' busy' : r ? ' reserved' : ''}`, onclick }, h('b', {}, name),
    busy ? h('span', { class: 'num' }, tl(due)) : h('span', { class: 'muted' }, r ? `${clock(r.at)} ${r.name}, ${r.party} kişi` : 'Boş'));
  return [
    ...[...areas].map(([area, list]) => h('section', {},
      h('h2', {}, area, ' ', h('span', { class: 'muted' }, `${list.filter((t) => t.order_id).length}/${list.length} dolu`)),
      h('div', { class: 'tables' }, list.map((t) => card(t.name, t.due, t.order_id, open(t), t.reservation))))),
    h('section', {}, h('h2', {}, 'Gel-al ve paket'), h('div', { class: 'tables' },
      takeaway.map((t) => h('button', { class: 'table busy', onclick: open({ orderId: t.order_id, name: t.name }) },
        h('span', {}, t.name), h('span', { class: 'muted' }, `${t.type === 'delivery' ? 'Paket' : 'Gel-al'} ${t.order_no}`), h('span', { class: 'num' }, tl(t.due)))),
      can('order') ? h('button', { class: 'table', onclick: () => newOrder('takeaway', ui) }, h('b', {}, '+'), h('span', {}, 'Yeni gel-al')) : null,
      can('order') ? h('button', { class: 'table', onclick: () => newOrder('delivery', ui) }, h('b', {}, '+'), h('span', {}, 'Yeni paket')) : null)),
  ];
}

const optionText = (i) => i.options.map((o) => o.name).join(', ');

function renderOrder({ order, menu }, ui) {
  const back = () => { table = null; ui.reload(); };
  const update = (o) => {
    if (o.status !== 'open') { toast(o.status === 'cancelled' ? 'Adisyon boşaldı' : 'Hesap kapandı'); back(); return; }
    if (!table.id) table = { orderId: o.id, name: o.customer_label || o.table_name };
    ui.show({ order: o, menu });
  };
  const act = (path, body) => guard(async () => update(await api(path, body)));
  const products = menu.products.filter((p) => p.active);
  const cats = menu.categories.filter((c) => products.some((p) => p.category_id === c.id));
  if (!cats.some((c) => c.id === category)) category = cats[0]?.id;
  const items = order?.items ?? [];
  const waiting = items.some((i) => i.status !== 'void' && i.kitchen_status === 'new');
  const due = order ? order.total - order.paid : 0;

  const add = (p, extra = {}) => {
    const path = table.id ? `/tables/${table.id}/items` : table.orderId ? `/orders/${table.orderId}/items` : '/takeaway/items';
    return act(path, { product_id: p.id, qty: 1, ...(table.takeaway && { type: table.type, label: table.label, customer_id: table.customer_id, address: table.address, delivery_note: table.delivery_note }), ...extra })();
  };
  const choose = (p) => {
    if (soldOutMode) return guard(async () => { await api(`/products/${p.id}/sold-out`, { sold_out: !p.sold_out }); ui.reload(); })();
    if (!p.options.length) return add(p);
    const inputs = p.options.map((g, gi) => g.choices.map((c, ci) => ({
      at: [gi, ci], price: c.price,
      input: h('input', { type: g.multi ? 'checkbox' : 'radio', name: `g${gi}`, checked: g.required && !g.multi && ci === 0 }), label: c.name,
    })));
    const note = h('input', { maxlength: 200, autocomplete: 'off', placeholder: 'Örn. az pişmiş' });
    formDialog(p.name, [
      p.options.map((g, gi) => h('fieldset', {}, h('legend', {}, g.name, g.required ? '' : ' (isteğe bağlı)'),
        inputs[gi].map((x) => h('label', { class: 'check' }, x.input, x.label, x.price ? h('span', { class: 'muted' }, `+${tl(x.price)}`) : null)))),
      field('Not', note),
    ], () => add(p, { note: note.value, options: inputs.flat().filter((x) => x.input.checked).map((x) => x.at) }), 'Ekle');
  };

  const withReason = (title, info, reasons, run) => dialog(title, (close) => h('div', { class: 'stack' }, h('h2', {}, title), h('p', { class: 'muted' }, info),
    reasons.map((reason) => h('button', { onclick: () => { close(); run(reason); } }, reason)), h('button', { class: 'quiet', onclick: close }, 'Vazgeç')));
  const voidItem = (i) => {
    if (i.kitchen_status === 'new') return act(`/items/${i.id}/void`, { qty: 1 })();
    withReason(`1 × ${i.product_name} iptal edilsin mi?`, 'Ürün mutfağa gönderilmiş. Sebep rapora işlenir.', state.settings.void_reasons,
      (reason) => act(`/items/${i.id}/void`, { qty: 1, reason })());
  };
  const itemMenu = (i) => dialog(i.product_name, (close) => {
    const run = (fn) => () => { close(); fn(); };
    return h('div', { class: 'stack' }, h('h2', {}, `${i.qty} × ${i.product_name}`),
      i.kitchen_status === 'new' && i.status === 'active' ? h('button', { onclick: run(() => {
        const note = h('input', { value: i.note, maxlength: 200, autocomplete: 'off' });
        formDialog('Ürün notu', [field('Mutfağa not', note)], async () => update(await api(`/items/${i.id}/note`, { note: note.value })));
      }) }, 'Not ekle') : null,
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
  const move = guard(async () => {
    const { tables } = await api('/tables');
    const targets = tables.filter((t) => t.id !== table.id);
    const target = select(targets.map((t) => [t.id, `${t.area} ${t.name}${t.order_id ? ' (dolu, birleştirilir)' : ''}`]));
    formDialog('Masa taşı veya birleştir', [field('Hedef masa', target)], async () => {
      await api(`/orders/${order.id}/move`, { table_id: target.value });
      table = targets.find((t) => t.id === target.value);
      ui.reload();
    }, 'Taşı');
  });
  const print = guard(async () => {
    const r = await api(`/orders/${order.id}/receipt`, {});
    if (r.queued) toast('Hesap fişi yazıcıya gönderildi'); else printInBrowser(r.lines);
  });
  const more = () => dialog('Adisyon işlemleri', (close) => {
    const b = (label, fn, ok = true) => (ok ? h('button', { onclick: () => { close(); fn(); } }, label) : null);
    return h('div', { class: 'stack' }, h('h2', {}, 'Adisyon işlemleri'), b('Hesap fişi yazdır', print), b(order.customer ? `Müşteri: ${order.customer.name}` : 'Müşteri ekle', () => pickCustomer(async (c) => guard(async () => update(await api(`/orders/${order.id}/customer`, { customer_id: c.id })))()), can('customers')),
      b('İndirim', discount, can('discount')),
      b('Masa taşı veya birleştir', move, can('table_move')), b('Ödemeleri gör', () => paymentsDialog(order, update), order.payments.length && can('refund')),
      h('button', { class: 'quiet', onclick: close }, 'Kapat'));
  });
  const free = order && due === 0 && items.some((i) => i.status !== 'void');

  return [h('div', { class: 'order' },
    h('section', { class: 'menu' },
      h('div', { class: 'cats' }, cats.map((c) => h('button', {
        'aria-pressed': String(c.id === category), onclick: () => { category = c.id; ui.show({ order, menu }, true); },
      }, c.name)), can('order') ? h('button', { class: 'quiet', 'aria-pressed': String(soldOutMode), onclick: () => { soldOutMode = !soldOutMode; ui.show({ order, menu }, true); } }, soldOutMode ? 'Tükendi: ürüne dokunun' : 'Tükendi işaretle') : null),
      h('div', { class: 'products' }, products.filter((p) => p.category_id === category).map((p) =>
        h('button', { class: p.sold_out && 'out', disabled: !can('order') || (p.sold_out && !soldOutMode), onclick: () => choose(p) }, h('span', {}, p.name),
          h('span', { class: 'num muted' }, p.sold_out ? 'Tükendi' : tl(p.price), p.options.length ? ' +' : ''))))),
    h('section', { class: 'bill' },
      h('div', { class: 'spread' },
        h('div', {}, h('h1', {}, table.id ? `${table.area} ${table.name}` : table.name),
          h('span', { class: 'muted' }, order ? `Adisyon ${order.order_no}, ${clock(order.opened_at)}${order.opened_by ? `, ${order.opened_by}` : ''}${table.id && order.customer_label ? `, ${order.customer_label}` : ''}` : 'Ürün seçince adisyon açılır')),
        h('button', { onclick: back }, 'Geri')),
      h('div', { class: 'lines' }, items.map((i) => h('div', { class: `line${i.status === 'void' ? ' void' : ''}` },
        i.status === 'void'
          ? h('div', {}, h('s', {}, `${i.qty} × ${i.product_name}`), h('div', { class: 'muted' }, i.void_reason ? `İptal: ${i.void_reason}` : 'Silindi'))
          : h('button', { class: 'item', 'aria-label': `${i.product_name} işlemleri`, onclick: () => itemMenu(i) }, `${i.qty} × ${i.product_name}`,
            h('span', { class: 'muted' }, [optionText(i), i.note, i.campaign, { new: 'Gönderilmedi', sent: 'Mutfakta', ready: 'Hazır' }[i.kitchen_status]].filter(Boolean).join(' · '))),
        h('span', { class: 'num' }, i.status === 'comp' ? 'İkram' : tl(i.unit_price * i.qty)),
        i.status === 'active' ? h('button', { 'aria-label': `${i.product_name} 1 adet eksilt`, onclick: () => voidItem(i) }, '−') : h('span')))),
      h('div', {},
        order?.discount ? h('div', { class: 'spread muted' }, `İndirim${order.discount_kind === 'percent' ? ` %${order.discount_value}` : ''}`, h('span', { class: 'num' }, `−${tl(order.discount)}`)) : null,
        order?.paid ? h('div', { class: 'spread muted' }, 'Ödenen', h('span', { class: 'num' }, tl(order.paid))) : null,
        h('div', { class: 'spread total' }, order?.paid ? 'Kalan' : 'Toplam', h('span', { class: 'num' }, tl(due)))),
      h('div', { class: 'actions' },
        h('button', { disabled: !waiting || !can('order'), onclick: () => act(`/orders/${order.id}/send`, {})() }, 'Mutfağa gönder'),
        h('button', { disabled: !order, onclick: more }, 'İşlemler'),
        can('payment') ? h('button', { class: 'primary wide', disabled: !free && due <= 0,
          onclick: () => (free ? act(`/orders/${order.id}/close`, {})() : payDialog(order, due, update)) }, free ? 'Hesabı kapat' : 'Ödeme al') : null))),
  ];
}

function payDialog(order, due, update) {
  // Kimlik tutar/yönteme bağlı: aynı denemenin tekrarı çift ödeme olmaz.
  const attempts = new Map();
  dialog('Ödeme al', (close) => {
    const amount = h('input', { inputmode: 'decimal', value: plain(due), autocomplete: 'off' });
    const received = h('input', { inputmode: 'decimal', autocomplete: 'off', placeholder: 'İsteğe bağlı' });
    const change = h('div', { class: 'spread', 'aria-live': 'polite' });
    const calc = () => {
      const diff = (parseTl(received.value) ?? 0) - (parseTl(amount.value) ?? 0);
      change.replaceChildren(...(received.value.trim() && diff >= 0 ? ['Para üstü', h('b', { class: 'num' }, tl(diff))] : []));
    };
    amount.addEventListener('input', calc);
    received.addEventListener('input', calc);
    // Fatura kesilecek satışa yazarkasa fişi kesilmez.
    const over = state.settings.invoice_limit > 0 && order.total > state.settings.invoice_limit;
    const bill = check('Fatura kesilecek (yazarkasaya fiş gönderme)', over);
    const c = order.customer;
    const meals = state.settings.meal_cards;
    const buttons = [['cash', 'Nakit'], ['card', 'Kart'], ...meals.map((m) => ['meal', m]), ['online', 'Online ödendi'],
      ...(c && (c.credit_limit > 0 || c.balance < 0) && can('account') ? [['account', c.balance < 0 ? `Kaporadan (${tl(-c.balance)})` : 'Veresiye']] : []), ...(c && c.points > 0 ? [['points', `Puan (${tl(c.points)})`]] : [])].map(([method, label], n) => h('button', {
      type: 'button', class: n < 2 ? 'primary' : '', onclick: guard(async () => {
        const kurus = needTl(amount);
        if (!kurus || kurus > due) throw new Error(`En fazla ${tl(due)} tahsil edilebilir`);
        const detail = method === 'meal' ? label : undefined;
        const device = fiscalOn() && !bill.value && ['cash', 'card', 'meal'].includes(method);
        const key = `${device}:${method}:${label}:${kurus}`;
        if (!attempts.has(key)) attempts.set(key, newId());
        buttons.forEach((b) => { b.disabled = true; });
        try {
          const body = { id: attempts.get(key), method, detail, amount: kurus };
          if (device) {
            const send = guard(async () => watchJob(await api(`/orders/${order.id}/fiscal-payments`, { ...body, id: newId() }), handlers));
            const handlers = { done: (j) => update(j.order), again: send, bypass: guard(async () => update(await api(`/orders/${order.id}/payments`, { ...body, id: newId() }))) };
            const job = await api(`/orders/${order.id}/fiscal-payments`, body).catch((e) => { attempts.delete(key); throw e; });
            close(); return watchJob(job, handlers);
          }
          const o = await api(`/orders/${order.id}/payments`, body);
          close(); update(o);
          if (fiscalOn() && !bill.value) sendReceipt(order.id, (j) => update(j.order))();
        } finally { buttons.forEach((b) => { b.disabled = false; }); }
      }),
    }, label));
    // Ürün seçerek bölme: seçilenlerin indirim sonrası tutarı alana yazılır.
    const ratio = order.subtotal ? order.total / order.subtotal : 1;
    const units = order.items.filter((i) => i.status === 'active').flatMap((i) => Array.from({ length: Math.min(i.qty, 20) }, () => i));
    const boxes = units.map((i) => ({ i, input: h('input', { type: 'checkbox', onchange: () => {
      const sum = boxes.filter((b) => b.input.checked).reduce((a, b) => a + b.i.unit_price, 0);
      amount.value = plain(sum ? Math.min(due, Math.round(sum * ratio)) : due); calc();
    } }) }));
    return h('form', { onsubmit: (e) => e.preventDefault() },
      h('div', { class: 'spread' }, h('h2', {}, 'Kalan'), h('span', { class: 'total num' }, tl(due))),
      state.settings.invoice_limit && order.total > state.settings.invoice_limit ? h('p', { class: 'bad' }, `Hesap ${tl(state.settings.invoice_limit)} sınırını aşıyor: müşteriye fatura kesilmeli.`) : null,
      fiscalOn() ? bill.el : null, field('Tahsil edilecek tutar', amount),
      h('div', { class: 'row' }, [['Tamamı', 1], ['Yarısı', 2], ['Üçte biri', 3], ['Dörtte biri', 4]].map(([label, n]) =>
        h('button', { type: 'button', class: 'split', onclick: () => { amount.value = plain(Math.ceil(due / n)); calc(); } }, label))),
      units.length > 1 ? h('details', {}, h('summary', {}, 'Ürün seçerek böl'), boxes.map((b) => h('label', { class: 'check' }, b.input, b.i.product_name, h('span', { class: 'muted num' }, tl(b.i.unit_price))))) : null,
      field('Alınan nakit', received), change, h('div', { class: 'actions' }, buttons),
      h('button', { type: 'button', class: 'quiet', onclick: close }, 'Vazgeç'));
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
  const area = h('div', { id: 'print' }, lines.map((l) => (l.hr ? h('hr') : h('div', { class: `${l.center ? 'c ' : ''}${l.big ? 'b ' : ''}${l.bold ? 'w' : ''}` },
    h('span', {}, l.t || '\u00a0'), l.r ? h('span', {}, l.r) : null))));
  document.body.append(area);
  window.print();
  area.remove();
}

export function renderKitchen(items, ui) {
  // Her mutfak ekranı kendi istasyonunu hatırlar (ızgara, bar...).
  const names = [...new Set([...items.map((i) => i.category), ...(station ? [station] : [])])].sort((a, b) => a.localeCompare(b, 'tr'));
  const filter = h('div', { class: 'cats head' }, [['', 'Tümü'], ...names.map((n) => [n, n])].map(([v, label]) => h('button', { 'aria-pressed': String(station === v), onclick: () => { station = v; localStorage.setItem('mutfak-istasyon', v); ui.reload(); } }, label)));
  items = items.filter((i) => !station || i.category === station);
  if (!items.length) return [filter, h('p', { class: 'muted' }, 'Bekleyen sipariş yok.')];
  const orders = items.reduce((m, i) => m.set(i.order_id, [...(m.get(i.order_id) ?? []), i]), new Map());
  return [filter, h('div', { class: 'tickets' }, [...orders.values()].map((list) => {
    const min = Math.max(0, Math.floor((Date.now() - new Date(list[0].sent_at)) / 60000));
    return h('section', { class: `panel${min >= 15 ? ' late' : ''}` },
      h('div', { class: 'spread' }, h('h1', {}, list[0].table_name), h('span', { class: 'muted' }, `${list[0].customer_label ? `${list[0].customer_label}, ` : ''}${min} dk`)),
      list.map((i) => h('div', { class: 'line' },
        h('div', {}, h('b', {}, `${i.qty} × `), i.product_name, i.options.length ? h('div', { class: 'muted' }, optionText(i)) : null, i.note ? h('div', { class: 'note' }, i.note) : null),
        h('button', { 'aria-label': `${i.product_name} hazır`, onclick: guard(async () => { await api(`/kitchen/${i.id}/ready`, {}); ui.reload(); }) }, 'Hazır'))));
  }))];
}
