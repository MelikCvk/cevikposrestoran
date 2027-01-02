import { randomUUID } from 'node:crypto';
import { HttpError, withTx, BUSINESS_DAY_SQL } from '../shared/util.js';
import { MAX_KURUS, uuid, optUuid, int, text, audit, getSettings } from './lib.js';
import { authorize, need } from './auth.js';
import { balanceOf } from './customers.js';
import { consumeStock } from './stock.js';
import { queueKitchen, queuePrint, openDrawer, receipt, kitchenTicket } from './printing.js';
import { applyDeals, pendingGifts, RUNNING } from './kampanya.js';
import { loyaltyOf, checkVoucher } from './sadakat.js';
import { assertTaxed } from './istisna.js';

export const totals = async (c, id) => (await c.query('select * from order_totals($1)', [id])).rows[0];

export async function orderView(c, id) {
  const order = (await c.query(
    `select o.id, o.order_no::int, o.type, o.table_id, o.table_name, o.status, o.opened_at, o.discount_kind, o.discount_value, o.discount_reason,
       o.customer_id, o.customer_label, o.phone, o.address, o.delivery_note, o.source, o.delivery_status, o.courier_id, o.guests, o.voucher_id, (select name from tax_exempt where order_id = o.id) exempt,
       u.name opened_by from orders o left join users u on u.id = o.opened_by where o.id = $1`, [id])).rows[0];
  if (!order) throw new HttpError(404, 'Adisyon bulunamadı');
  const items = (await c.query(
    `select id, product_id, product_name, unit_price, list_price, campaign, deal_price, qty, note, options, status, void_reason, kitchen_status, weight, course, fired, served_at
     from order_items where order_id = $1 order by created_at, id`, [id])).rows;
  const payments = (await c.query(
    `select p.id, p.method, p.detail, p.amount, p.refund_of, p.created_at, exists(select 1 from payments r where r.refund_of = p.id) refunded
     from payments p where p.order_id = $1 order by p.created_at`, [id])).rows;
  const customer = order.customer_id && {
    ...(await c.query('select id, name, credit_limit from customers where id = $1', [order.customer_id])).rows[0], ...(await balanceOf(c, order.customer_id)), ...(await loyaltyOf(c, order.customer_id)),
  };
  return { ...order, customer, items, payments, gifts: order.status === 'open' ? await pendingGifts(c, id) : [], ...(await totals(c, id)) };
}

// Adisyonu kilitler; iki cihaz aynı anda ödeme alıp iptal yapamaz.
// Yazarkasada bekleyen tahsilat varken adisyonun tutarı değişemez.
async function assertNoFiscalJob(c, orderId) {
  if ((await c.query(`select 1 from fiscal_jobs where order_id = $1 and status in ('queued', 'sent')`, [orderId])).rowCount) {
    throw new HttpError(409, 'Bu adisyonun ödemesi yazarkasada bekliyor');
  }
}
// Kapanan adisyonun tamamının fişi kesildiyse numaralar adisyona yazılır.
export const refreshFiscal = (c, id) => c.query(`update orders o set fiscal_no = x.no, fiscal_at = now()
  from (select string_agg('Z' || z_no || '/' || receipt_no, ', ' order by done_at) no, sum(amount) n from fiscal_jobs where order_id = $1 and status = 'done') x
  where o.id = $1 and o.status = 'paid' and o.fiscal_no is null and x.n >= o.total`, [id]);

export async function lockOpenOrder(c, id) {
  const { rows } = await c.query('select *, order_no::int from orders where id = $1 for update', [id]);
  if (!rows[0]) throw new HttpError(404, 'Adisyon bulunamadı');
  if (rows[0].status !== 'open') throw new HttpError(409, 'Bu adisyon kapatılmış');
  await assertNoFiscalJob(c, id);
  return rows[0];
}

// Servis sırası (marş): ilk servis hemen hazırlanır, sonrakiler "marş ver" denene kadar mutfakta bekler.
async function sendToKitchen(c, order, user) {
  const { rows } = await c.query(
    `update order_items i set kitchen_status = 'sent', sent_at = now(), fired = $2 <> 'table' or course <= greatest(
       (select min(course) from order_items where order_id = $1 and status in ('active', 'comp')),
       (select max(course) from order_items where order_id = $1 and status in ('active', 'comp') and kitchen_status <> 'new' and fired))
     where order_id = $1 and status in ('active', 'comp') and kitchen_status = 'new'
     returning product_id, product_name, qty, note, options, weight, course, fired`, [order.id, order.type]);
  await consumeStock(c, rows, user.id);
  await queueKitchen(c, { title: 'SİPARİŞ', order, items: rows, user: user.name, settings: await getSettings(c) });
}

// Bekleyen servislerin en küçüğünü (all: hepsini) mutfağa bildirir.
async function fireCourse(c, order, user, all = false) {
  const { rows } = await c.query(
    `update order_items set fired = true, sent_at = now() where order_id = $1 and not fired and kitchen_status = 'sent' and status in ('active', 'comp')
       and ($2 or course = (select min(course) from order_items where order_id = $1 and not fired and kitchen_status = 'sent' and status in ('active', 'comp')))
     returning product_id, product_name, qty, note, options, weight, course, fired`, [order.id, all]);
  if (rows.length) await queueKitchen(c, { title: 'MARŞ', order, items: rows, user: user.name, settings: await getSettings(c) });
  return rows.length;
}

async function closeOrder(c, order, status, user) {
  if (status === 'paid') { await sendToKitchen(c, order, user); await fireCourse(c, order, user, true); } // gönderilmesi unutulan ürünler
  const t = await totals(c, order.id);
  await c.query(
    `update orders set status = $2, closed_at = now(), closed_by = $3, business_day = ${BUSINESS_DAY_SQL},
       subtotal = $4, discount_amount = $5, total = $6 where id = $1`,
    [order.id, status, user.id, t.subtotal, t.discount, t.total]);
  if (status === 'paid') await refreshFiscal(c, order.id);
  if (status === 'paid' && order.customer_id) {
    const pct = (await loyaltyOf(c, order.customer_id)).percent;
    // Puanla ödenen kısım yeniden puan kazandırmaz.
    await c.query(`insert into points_ledger(customer_id, order_id, kind, amount)
      select $1, $2, 'earn', x from (select floor(coalesce(sum(amount), 0) * $3::int / 100.0)::int x from payments where order_id = $2 and method <> 'points') s where x > 0`,
    [order.customer_id, order.id, pct]);
  }
}
// Veresiye ve puan hareketleri ödeme satırıyla aynı işlemde yazılır; iade eksi tutarla geri alır.
async function applyCustomer(c, order, { method, amount, creditOnly }, user) {
  if (!['account', 'points'].includes(method)) return;
  if (!order.customer_id) throw new HttpError(409, 'Önce adisyona müşteri ekleyin');
  const customer = (await c.query('select * from customers where id = $1 for update', [order.customer_id])).rows[0];
  const { balance, points, credit_limit: limit } = await balanceOf(c, customer.id);
  if (method === 'account') {
    if (creditOnly && balance + amount > 0) throw new HttpError(409, 'Müşterinin hesabındaki tutar yetersiz');
    if (amount > 0 && balance + amount > Math.max(0, limit)) throw new HttpError(409, 'Müşterinin veresiye sınırı yetersiz');
    await c.query(`insert into customer_ledger(customer_id, amount, order_id, method, note, user_id) values ($1, $2, $3, 'account', $4, $5)`,
      [customer.id, amount, order.id, amount > 0 ? 'Veresiye' : 'Veresiye iadesi', user.id]);
  } else {
    if (amount > points) throw new HttpError(409, 'Müşterinin puanı yetersiz');
    await c.query(`insert into points_ledger(customer_id, order_id, kind, amount) values ($1, $2, 'spend', $3)`, [customer.id, order.id, -amount]);
  }
}
async function assertVoucher(c, order, subtotal) {
  if (!order.voucher_id) return;
  const { min_total: min } = (await c.query('select min_total from vouchers where id = $1', [order.voucher_id])).rows[0];
  if (subtotal < min) throw new HttpError(409, `Kupon için adisyon en az ${(min / 100).toLocaleString('tr-TR')} TL olmalı. Ürün ekleyin veya indirimi kaldırın.`);
}
// Borç bittiyse adisyonu kapatır; ürün kalmadıysa iptal eder.
export async function settle(c, order, user) {
  const { total, paid } = await totals(c, order.id);
  if (paid > 0 && paid === total) return closeOrder(c, order, 'paid', user);
  if (paid === 0 && total === 0
    && !(await c.query(`select 1 from order_items where order_id = $1 and status <> 'void' limit 1`, [order.id])).rowCount) {
    return closeOrder(c, order, 'cancelled', user);
  }
}
async function assertNotBelowPaid(c, orderId) {
  const { total, paid } = await totals(c, orderId);
  if (total < paid) throw new HttpError(409, 'Tutar, ödenmiş miktarın altına inemez');
}

// Seçilen porsiyon/ekstraları ürün tanımıyla doğrular; fiyatı istemciden almaz.
function resolveOptions(product, selected = []) {
  if (!Array.isArray(selected) || selected.length > 30) throw new HttpError(400, 'Geçersiz seçenek');
  const chosen = [];
  product.options.forEach((group, g) => {
    const picks = [...new Set(selected.filter((s) => s?.[0] === g).map((s) => s[1]))].sort((a, b) => a - b);
    if (picks.some((i) => !group.choices[i])) throw new HttpError(400, 'Menü değişmiş, tekrar seçin');
    if (!group.multi && picks.length > 1) throw new HttpError(400, `${group.name}: tek seçim yapın`);
    if (group.count && (group.required ? picks.length !== group.count : picks.length > group.count)) throw new HttpError(400, `${group.name}: ${group.required ? '' : 'en çok '}${group.count} seçim yapın`);
    if (group.required && !picks.length) throw new HttpError(400, `${group.name} seçin`);
    picks.forEach((i) => chosen.push(group.choices[i]));
  });
  if (chosen.length !== selected.length) throw new HttpError(400, 'Menü değişmiş, tekrar seçin');
  return chosen.map(({ name, price, factor, product_id: part }) => ({ name, price, ...(factor && { factor }), ...(part && { product_id: part }) }));
}

// Kombo parçalarından biri tükendiyse menü de satılamaz.
async function assertParts(c, options) {
  const parts = options.map((o) => o.product_id).filter(Boolean);
  if (!parts.length) return;
  const out = (await c.query('select name from products where id = any($1::uuid[]) and (sold_out or not active) limit 1', [parts])).rows[0];
  if (out) throw new HttpError(409, `${out.name} tükendi, başka seçim yapın`);
}
export const channelPrice = (p, type) => (type !== 'table' && p.takeaway_price != null ? p.takeaway_price : p.price);
export const channelVat = (p, type) => (type !== 'table' && p.takeaway_vat_rate != null ? p.takeaway_vat_rate : p.vat_rate);
async function activeCampaign(c, categoryId, productId) {
  return (await c.query(
    `select name, percent from campaigns, (select now() at time zone 'Europe/Istanbul' t) x
     where kind = 'percent' and (category_id is null or category_id = $1) and (product_id is null or product_id = $2) and ${RUNNING}
     order by percent desc limit 1`, [categoryId, productId])).rows[0];
}
async function addItem(c, orderId, body, user, fixedPrice = null) {
  const productId = uuid(body?.product_id);
  const qty = int(body.qty ?? 1, 1, 999, 'adet');
  await assertNoFiscalJob(c, orderId); await assertTaxed(c, orderId);
  const note = text(body.note, 200, 'not', false).replace(/[\s,]+$/, '');
  const product = (await c.query('select p.*, k.course from products p join categories k on k.id = p.category_id where p.id = $1 and p.active', [productId])).rows[0];
  if (!product) throw new HttpError(404, 'Ürün satışta değil');
  if (product.sold_out) throw new HttpError(409, `${product.name} tükendi`);
  const { type } = (await c.query('select type from orders where id = $1', [orderId])).rows[0];
  if (fixedPrice === null && product.channel !== 'all' && (product.channel === 'table') !== (type === 'table')) throw new HttpError(409, `${product.name} ${type === 'table' ? 'yalnızca paket ve al götür' : 'yalnızca masa'} siparişinde satılır`);
  // Yarım ve bir buçuk porsiyon: fiyatı ürünün yarım porsiyon fiyatından gelir, reçete aynı oranda düşer.
  const { portion } = body;
  if (portion != null && (![0.5, 1.5].includes(portion) || product.half_price === null || product.unit === 'kg')) throw new HttpError(400, `${product.name} yarım porsiyon satılmıyor`);
  const options = [...(portion ? [{ name: portion < 1 ? 'Yarım porsiyon' : 'Bir buçuk porsiyon', price: 0, factor: portion }] : []), ...resolveOptions(product, body.options)];
  await assertParts(c, options);
  const weight = product.unit === 'kg' ? int(body.weight, 1, 100_000, 'gram') : null;
  if (weight && qty !== 1) throw new HttpError(400, 'Tartılı ürün tek tek eklenir');
  if (product.remaining !== null) {
    const r = await c.query('update products set remaining = remaining - $2, sold_out = remaining = $2 where id = $1 and remaining >= $2', [productId, qty]);
    if (!r.rowCount) throw new HttpError(409, `${product.name}: ${product.remaining} porsiyon kaldı`);
  }
  const full = channelPrice(product, type); const base = !portion ? full : portion < 1 ? product.half_price : full + product.half_price;
  const listPrice = (weight ? Math.round((base * weight) / 1000) : base) + options.reduce((a, o) => a + o.price, 0);
  const campaign = fixedPrice === null ? await activeCampaign(c, product.category_id, productId) : null;
  const price = fixedPrice ?? (campaign ? Math.round((listPrice * (100 - campaign.percent)) / 100) : listPrice);
  // Aynı ürün henüz mutfağa gitmediyse adedi artır.
  const merged = weight ? { rowCount: 0 } : await c.query(
    `update order_items set qty = qty + $1 where id = (
       select id from order_items where order_id = $2 and product_id = $3 and unit_price = $4 and note = $5 and options = $6::jsonb
         and status = 'active' and kitchen_status = 'new' and price_by is null and deal_id is null limit 1)`,
    [qty, orderId, productId, price, note, JSON.stringify(options)]);
  if (!merged.rowCount) {
    await c.query(
      `insert into order_items(order_id, product_id, product_name, unit_price, vat_rate, qty, note, options, created_by, list_price, campaign, weight, course, price_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [orderId, productId, product.name, price, channelVat(product, type), qty, note, JSON.stringify(options), user.id, listPrice, campaign?.name, weight, product.course, fixedPrice === null ? null : user.id]);
  }
  await applyDeals(c, orderId);
  if ((await totals(c, orderId)).subtotal > MAX_KURUS) throw new HttpError(400, 'Adisyon tutarı çok yüksek');
}

// Platformda satılmış ürün: fiyatı ve seçenekleri platformdan gelir. Menüde karşılığı yoksa adıyla yazılır, sipariş kaybolmaz.
const UNMATCHED = 'Eşleşmemiş platform ürünü';
async function addPlatformItem(c, orderId, i, user) {
  let p = i.product_id && (await c.query('select id, name, price, coalesce(takeaway_vat_rate, vat_rate) vat_rate from products where id = $1', [uuid(i.product_id)])).rows[0];
  if (!p) {
    await c.query(`insert into products(category_id, name, price, vat_rate, active) select (select id from categories order by sort, name limit 1), $1, 0, 10, false where not exists (select 1 from products where name = $1)`, [UNMATCHED]);
    p = { ...(await c.query('select id, vat_rate from products where name = $1 limit 1', [UNMATCHED])).rows[0], name: text(i.name, 200, 'ürün adı') };
  }
  const price = int(i.unit_price, 0, MAX_KURUS, 'fiyat');
  await c.query(
    `insert into order_items(order_id, product_id, product_name, unit_price, vat_rate, qty, note, options, created_by, list_price) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $4)`,
    [orderId, p.id, p.name, price, p.vat_rate, int(i.qty, 1, 999, 'adet'), text(i.note, 200, 'not', false), JSON.stringify(i.extras.slice(0, 50).map((name) => ({ name: String(name).slice(0, 100), price: 0 }))), user.id]);
}

// Ürünün tamamını veya bir kısmını iptal/ikram yapar; kısmıysa satırı böler.
async function markItem(c, item, qty, status, reason) {
  if (qty === item.qty) return c.query('update order_items set status = $2, void_reason = $3 where id = $1', [item.id, status, reason || null]);
  await c.query('update order_items set qty = qty - $2 where id = $1', [item.id, qty]);
  return c.query(
    `insert into order_items(order_id, product_id, product_name, unit_price, vat_rate, qty, note, options, status, void_reason, kitchen_status, created_at, sent_at, created_by, list_price, campaign, ready_at, weight, course, fired, served_at, price_by, deal_id, deal_price)
     select order_id, product_id, product_name, unit_price, vat_rate, $2, note, options, $3, $4, kitchen_status, created_at, sent_at, created_by, list_price, campaign, ready_at, weight, course, fired, served_at, price_by, deal_id, deal_price
     from order_items where id = $1 returning id`, [item.id, qty, status, reason || null]);
}

// Kasa açıksa kaydını kilitler: ödeme işlenirken kasa kapanamaz.
export async function currentShift(c) {
  const shift = (await c.query('select id from cash_shifts where closed_at is null for share')).rows[0];
  if (!shift && (await getSettings(c)).require_shift) throw new HttpError(409, 'Önce kasayı açın (Kasa ekranı)');
  return shift?.id ?? null;
}
export const insertPayment = (c, p) => c.query(
  `insert into payments(id, order_id, method, amount, business_day, shift_id, created_by, refund_of, reason, detail)
   values (coalesce($1, gen_random_uuid()), $2, $3, $4, ${BUSINESS_DAY_SQL}, $5, $6, $7, $8, $9)`,
  [p.id, p.order_id, p.method, p.amount, p.shift_id, p.user.id, p.refund_of, p.reason, p.detail]);
// Dövizle ödeme: kasaya TL karşılığı yazılır, alınan döviz ayrıntıda durur. Para üstü TL verilir.
export async function foreignDetail(c, foreign, amount) {
  if (!foreign) return null;
  const cur = (await getSettings(c)).currencies.find((x) => x.code === foreign.code);
  if (!cur) throw new HttpError(400, 'Bu döviz tanımlı değil');
  const taken = int(foreign.amount, 1, MAX_KURUS, 'döviz tutarı');
  if (Math.round((taken * cur.rate) / 100) < amount) throw new HttpError(409, `${cur.code} tutarı yetersiz`);
  return `${cur.code} ${(taken / 100).toFixed(2).replace('.', ',')}`;
}
// Hesap fişi basıldıktan sonra tutar değişmediyse masa hesap bekliyor demektir.
const BILLED = `exists(select 1 from bill_prints b where b.order_id = o.id and b.total = x.total) billed`;
const UNSENT = `exists(select 1 from order_items where order_id = o.id and status in ('active', 'comp') and kitchen_status = 'new') unsent`;
const METHODS = ['cash', 'card', 'meal', 'online', 'account', 'points'];

async function createOrder(c, { type, customer, label, phone, address = '', note = '', source = 'pos', user }) {
  return (await c.query(
    `insert into orders(type, table_name, customer_id, customer_label, phone, address, delivery_note, source, delivery_status, opened_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
    [type, type === 'delivery' ? 'Paket' : 'Al götür', customer?.id, label ?? '', phone ?? '', address, note, source, type === 'delivery' ? 'preparing' : null, user.id])).rows[0].id;
}

// Onaylanırken elde olmadığı söylenen ürünleri siparişten çıkarır. Neyin çıkarılabileceğini platform belirler:
// 'any' istenen adet, 'reduce' en az bir adet kalmalı, 'all' satırın tamamı.
export function withoutMissing(o, missing) {
  if (!Array.isArray(missing) || !missing.length) return { ...o, missing: null };
  const want = new Map(missing.map((m) => [m?.line, int(m?.qty, 1, 999, 'adet')]));
  if (want.size !== missing.length || missing.length > 100) throw new HttpError(400, 'Eksik ürün listesi hatalı');
  const left = new Map(want); const items = []; let cut = 0; const removed = [];
  for (const [line, qty] of want) {
    const group = o.items.filter((i) => Number.isInteger(line) && i.line === line); const total = group.reduce((a, i) => a + i.qty, 0); const kind = group[0]?.removable;
    if (!kind) throw new HttpError(409, 'Bu ürün siparişten çıkarılamaz. Müşteriyi arayın veya siparişi reddedin.');
    if (qty > total || (kind === 'all' && qty !== total) || (kind === 'reduce' && qty === total)) throw new HttpError(409, kind === 'reduce' ? 'Bu ürünün adedi azaltılabilir ama tamamı çıkarılamaz' : kind === 'all' ? 'Bu ürünün ancak tamamı çıkarılabilir' : 'Adet siparişten fazla');
  }
  for (const i of [...o.items].reverse()) {
    const n = Math.min(i.qty, left.get(i.line) ?? 0);
    if (n) { left.set(i.line, left.get(i.line) - n); removed.push(`${n} × ${i.name}`); cut += (i.unit_discounts ?? []).slice(-n).reduce((a, d) => a + d, 0); }
    if (i.qty > n) items.unshift({ ...i, qty: i.qty - n });
  }
  if (!items.length) throw new HttpError(409, 'Siparişte ürün kalmıyor. Siparişi reddedin.');
  const sum = (list) => list.reduce((a, i) => a + i.qty * i.unit_price, 0);
  const discount = o.items.some((i) => i.unit_discounts) ? Math.max(0, o.discount - cut) : Math.round((o.discount * sum(items)) / Math.max(1, sum(o.items)));
  return { ...o, items, discount, missing: missing.map(({ line, qty }) => ({ line, qty })), note: `Çıkarıldı: ${removed.reverse().join(', ')}\n${o.note}`.slice(0, 600), removed };
}

// QR, kiosk, web veya platform siparişini adisyona çevirip mutfağa gönderir.
export const acceptIncoming = (db, id, user, missing) => withTx(db, async (c) => {
  const row = (await c.query('select * from incoming_orders where id = $1 for update', [id])).rows[0];
  if (!row) throw new HttpError(404, 'Sipariş bulunamadı');
  if (!['pending', 'planned'].includes(row.status)) throw new HttpError(409, 'Sipariş zaten işlenmiş');
  if (row.due_at) row.note = `${new Date(row.due_at).toLocaleTimeString('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' })} için. ${row.note}`.trim().slice(0, 600);
  const o = withoutMissing(row, missing);
  let orderId;
  if (o.type === 'table') {
    const table = (await c.query('select * from dining_tables where id = $1 and active for update', [o.table_id])).rows[0];
    if (!table) throw new HttpError(404, 'Masa bulunamadı');
    orderId = (await c.query(`select id from orders where table_id = $1 and status = 'open' for update`, [table.id])).rows[0]?.id
      ?? (await c.query('insert into orders(table_id, table_name, source, opened_by) values ($1, $2, $3, $4) returning id', [table.id, `${table.area} ${table.name}`, o.source, user.id])).rows[0].id;
  } else {
    // Telefonu olan müşteri kayda alınır; sonraki siparişinde adresi hazır gelir.
    const customer = /^\d{10}$/.test(o.phone) && (await c.query(
      `insert into customers(name, phone) values ($1, $2) on conflict (phone) do update set active = true returning *`, [o.name || 'Müşteri', o.phone])).rows[0];
    if (customer && o.address) {
      await c.query(`insert into customer_addresses(customer_id, label, address) select $1, 'Adres', $2
        where not exists (select 1 from customer_addresses where customer_id = $1 and address = $2 and active)`, [customer.id, o.address]);
    }
    orderId = await createOrder(c, { type: o.type, customer: customer || null, label: o.name, phone: o.phone, address: o.address, note: o.note, source: o.source, user });
  }
  for (const i of o.items) await (Array.isArray(i.extras) ? addPlatformItem(c, orderId, i, user) : addItem(c, orderId, i, user, i.unit_price ?? null));
  if (o.discount) await c.query(`update orders set discount_kind = 'amount', discount_value = $2, discount_reason = 'Platform kampanyası' where id = $1`, [orderId, Math.min(o.discount, (await totals(c, orderId)).subtotal)]);
  const order = await lockOpenOrder(c, orderId);
  await sendToKitchen(c, order, user);
  if (o.prepaid) {
    const { total, paid } = await totals(c, orderId);
    if (total > paid) await insertPayment(c, { order_id: orderId, method: 'online', detail: o.source, amount: total - paid, shift_id: (await c.query('select id from cash_shifts where closed_at is null for share')).rows[0]?.id, user });
    await settle(c, order, user);
  }
  await c.query(`update incoming_orders set status = 'accepted', reported = false, reason = null, order_id = $2, missing = $3 where id = $1`, [id, orderId, o.missing && JSON.stringify(o.missing)]);
  if (o.missing) await audit(c, { user }, 'incoming_missing', orderId, { table: o.name, reason: o.removed.join(', ') });
  return orderView(c, orderId);
});

// Etkinliği anlaşılan tutarla adisyona çevirir. KDV ve rapor için menüden bir ürün seçilir.
export const eventToOrder = (db, id, productId, req) => withTx(db, async (c) => {
  const e = (await c.query(`select * from reservations where id = $1 and kind = 'event' for update`, [id])).rows[0];
  if (!e) throw new HttpError(404, 'Etkinlik bulunamadı');
  if (e.status !== 'booked') throw new HttpError(409, 'Etkinlik zaten işlenmiş');
  if (!e.price) throw new HttpError(409, 'Önce teklif tutarını yazın');
  const customer = (await c.query('select * from customers where id = $1', [e.customer_id])).rows[0];
  const orderId = await createOrder(c, { type: 'takeaway', customer, label: customer.name, phone: customer.phone ?? '', user: req.user });
  const { options } = (await c.query('select options from products where id = $1', [productId])).rows[0] ?? { options: [] };
  await addItem(c, orderId, { product_id: productId, qty: 1, options: options.flatMap((g, n) => (g.required ? [[n, 0]] : [])), note: `Etkinlik, ${e.party} kişi` }, req.user, e.price);
  await c.query(`update reservations set status = 'seated' where id = $1`, [id]);
  await audit(c, req, 'event_order', orderId, { amount: e.price });
  return orderView(c, orderId);
});

export function mountOrders(app, db) {
  app.get('/api/tables', async (req, res) => {
    const [tables, takeaway] = await Promise.all([
      db.query(`select t.id, t.area, t.name, o.id order_id, o.opened_at, coalesce(x.total - x.paid, 0) due, ${UNSENT}, ${BILLED},
          (select json_build_object('name', r.name, 'at', r.at, 'party', r.party) from reservations r where r.table_id = t.id and r.status = 'booked'
             and r.at between now() - interval '30 minutes' and now() + interval '2 hours' order by r.at limit 1) reservation
        from dining_tables t left join orders o on o.table_id = t.id and o.status = 'open'
        left join lateral order_totals(o.id) x on true where t.active or o.id is not null order by t.sort, t.name`),
      db.query(`select o.id order_id, coalesce(nullif(o.customer_label, ''), o.table_name) name, o.type, o.order_no::int, x.total - x.paid due, o.opened_at, ${UNSENT}, ${BILLED}
        from orders o, lateral order_totals(o.id) x where o.status = 'open' and o.type <> 'table' order by o.opened_at`),
    ]);
    res.json({ tables: tables.rows, takeaway: takeaway.rows });
  });
  app.get('/api/tables/:id/order', async (req, res) => {
    const { rows } = await db.query(`select id from orders where table_id = $1 and status = 'open'`, [uuid(req.params.id)]);
    res.json(rows[0] ? await orderView(db, rows[0].id) : null);
  });
  app.get('/api/orders/closed', need('payment'), async (req, res) => {
    const { rows } = await db.query(
      `select o.id, o.order_no::int, o.table_name, o.customer_label, o.status, o.total, o.closed_at, o.fiscal_no,
         (select coalesce(json_agg(json_build_object('id', p.id, 'method', p.method, 'detail', p.detail, 'amount', p.amount, 'refund_of', p.refund_of,
            'refunded', exists(select 1 from payments r where r.refund_of = p.id)) order by p.created_at), '[]') from payments p where p.order_id = o.id) payments
       from orders o where o.business_day = ${BUSINESS_DAY_SQL} and o.status in ('paid', 'refunded') order by o.closed_at desc`);
    res.json(rows);
  });
  app.post('/api/orders/:id/fiscal', need('payment'), async (req, res) => {
    const no = text(req.body?.fiscal_no, 40, 'fiş numarası');
    const id = uuid(req.params.id);
    await withTx(db, async (c) => {
      const o = (await c.query(`select fiscal_no, table_name from orders where id = $1 and status in ('paid', 'refunded') for update`, [id])).rows[0];
      if (!o) throw new HttpError(404, 'Kapanmış adisyon bulunamadı');
      if (o.fiscal_no === no) return;
      if ((await c.query(`select 1 from invoices where order_id = $1 and status <> 'cancelled'`, [id])).rowCount) throw new HttpError(409, 'Bu adisyona fatura kesilmiş veya kesiliyor');
      await c.query('update orders set fiscal_no = $2, fiscal_at = now() where id = $1', [id, no]);
      await audit(c, req, 'fiscal_no', id, { table: o.table_name, reason: o.fiscal_no ? `${o.fiscal_no} → ${no}` : no });
    });
    res.json({ ok: true });
  });
  app.get('/api/orders/:id', async (req, res) => res.json(await orderView(db, uuid(req.params.id))));

  // Masaya ürün ekler; açık adisyon yoksa açar.
  app.post('/api/tables/:id/items', need('order'), async (req, res) => {
    const tableId = uuid(req.params.id);
    res.status(201).json(await withTx(db, async (c) => {
      const table = (await c.query('select * from dining_tables where id = $1 and active for update', [tableId])).rows[0];
      if (!table) throw new HttpError(404, 'Masa bulunamadı');
      let order = (await c.query(`select id from orders where table_id = $1 and status = 'open' for update`, [tableId])).rows[0];
      order ??= (await c.query('insert into orders(table_id, table_name, opened_by) values ($1, $2, $3) returning id',
        [tableId, `${table.area} ${table.name}`, req.user.id])).rows[0];
      await addItem(c, order.id, req.body, req.user);
      return orderView(c, order.id);
    }));
  });
  app.post('/api/takeaway/items', need('order'), async (req, res) => {
    const label = text(req.body?.label, 60, 'müşteri adı', false);
    const customerId = optUuid(req.body.customer_id);
    const delivery = req.body.type === 'delivery';
    const address = text(req.body.address, 300, 'adres', delivery);
    const note = text(req.body.delivery_note, 300, 'teslimat notu', false);
    res.status(201).json(await withTx(db, async (c) => {
      const customer = customerId && (await c.query('select * from customers where id = $1', [customerId])).rows[0];
      if (customerId && !customer) throw new HttpError(404, 'Müşteri bulunamadı');
      const id = await createOrder(c, { type: delivery ? 'delivery' : 'takeaway', customer, label: customer?.name ?? label, phone: customer?.phone ?? '', address, note, user: req.user });
      await addItem(c, id, req.body, req.user);
      return orderView(c, id);
    }));
  });
  app.post('/api/orders/:id/items', need('order'), async (req, res) => {
    const id = uuid(req.params.id);
    res.status(201).json(await withTx(db, async (c) => {
      await lockOpenOrder(c, id);
      await addItem(c, id, req.body, req.user);
      return orderView(c, id);
    }));
  });

  app.post('/api/orders/:id/customer', need('customers'), async (req, res) => {
    const id = uuid(req.params.id);
    const customerId = optUuid(req.body?.customer_id);
    res.json(await withTx(db, async (c) => {
      const order = await lockOpenOrder(c, id);
      if ((await c.query(`select 1 from payments where order_id = $1 and method in ('account', 'points') limit 1`, [id])).rowCount) throw new HttpError(409, 'Veresiye veya puan ödemesi alınmış adisyonun müşterisi değişmez');
      const customer = customerId && (await c.query('select * from customers where id = $1 and active', [customerId])).rows[0];
      if (customerId && !customer) throw new HttpError(404, 'Müşteri bulunamadı');
      await c.query('update orders set customer_id = $2, customer_label = $3 where id = $1', [id, customerId, customer ? customer.name : order.type === 'table' ? '' : order.customer_label]);
      return orderView(c, id);
    }));
  });

  // Paket servis ---------------------------------------------------------------
  app.get('/api/delivery', need('order'), async (req, res) => {
    const [orders, couriers, summary] = await Promise.all([
      db.query(`select o.id, o.order_no::int, o.customer_label, o.phone, o.address, o.delivery_note, o.source, o.status, o.delivery_status, o.courier_id, o.opened_at, o.delivered_at,
          x.total, x.total - x.paid due, (select string_agg(qty || ' × ' || product_name, ', ' order by created_at) from order_items where order_id = o.id and status <> 'void') items
        from orders o, lateral order_totals(o.id) x where o.type = 'delivery' and o.status in ('open', 'paid')
          and (o.status = 'open' or o.delivery_status <> 'delivered' or o.business_day = ${BUSINESS_DAY_SQL}) order by o.opened_at`),
      db.query('select id, name from users where active and is_courier order by name'),
      // Kuryeyle hesaplaşma: yoldaki alınacak tutar ve bugün tahsil edilenler.
      db.query(`select u.name, count(*)::int packages, count(*) filter (where o.delivery_status = 'on_way')::int on_way,
          coalesce(sum(x.total - x.paid) filter (where o.status = 'open'), 0)::int to_collect,
          coalesce(sum((select sum(amount) from payments where order_id = o.id and method = 'cash')), 0)::int cash,
          coalesce(sum((select sum(amount) from payments where order_id = o.id and method in ('card', 'meal'))), 0)::int card,
          round(avg(extract(epoch from o.delivered_at - o.opened_at)) / 60)::int minutes
        from orders o join users u on u.id = o.courier_id, lateral order_totals(o.id) x
        where o.type = 'delivery' and (o.status = 'open' or o.status = 'paid' and o.business_day = ${BUSINESS_DAY_SQL}) group by u.name order by u.name`),
    ]);
    res.json({ orders: orders.rows, couriers: couriers.rows, summary: summary.rows });
  });
  app.post('/api/orders/:id/delivery', need('order'), async (req, res) => {
    const id = uuid(req.params.id);
    const { status } = req.body ?? {};
    if (!['preparing', 'on_way', 'delivered'].includes(status)) throw new HttpError(400, 'Geçersiz teslimat durumu');
    const courier = optUuid(req.body.courier_id);
    if (status === 'on_way' && !courier) throw new HttpError(400, 'Kurye seçin');
    if (courier && !(await db.query('select 1 from users where id = $1 and is_courier and active', [courier])).rowCount) throw new HttpError(400, 'Kurye bulunamadı');
    const r = await db.query(`update orders set delivery_status = $2, courier_id = coalesce($3, courier_id), on_way_at = case when $2 = 'on_way' then now() end, delivered_at = case when $2 = 'delivered' then now() end
      where id = $1 and type = 'delivery' and status in ('open', 'paid')`, [id, status, courier]);
    if (!r.rowCount) throw new HttpError(404, 'Paket siparişi bulunamadı');
    res.json({ ok: true });
  });

  const findItem = async (id) => {
    const item = (await db.query('select * from order_items where id = $1', [uuid(id)])).rows[0];
    if (!item) throw new HttpError(404, 'Ürün bulunamadı');
    return item;
  };
  app.post('/api/items/:id/note', need('order'), async (req, res) => {
    const seen = await findItem(req.params.id);
    const note = text(req.body?.note, 200, 'not', false).replace(/[\s,]+$/, '');
    res.json(await withTx(db, async (c) => {
      await lockOpenOrder(c, seen.order_id);
      const r = await c.query(`update order_items set note = $2 where id = $1 and kitchen_status = 'new' and status = 'active'`, [seen.id, note]);
      if (!r.rowCount) throw new HttpError(409, 'Mutfağa giden ürünün notu değişmez');
      return orderView(c, seen.order_id);
    }));
  });

  // İptal ve ikram: kayıt silinmez. Yetki, ürünün mutfağa gidip gitmediğine göre değişir.
  for (const kind of ['void', 'comp']) {
    app.post(`/api/items/:id/${kind}`, async (req, res) => {
      const seen = await findItem(req.params.id);
      const isNew = seen.kitchen_status === 'new';
      const qty = int(req.body?.qty ?? 1, 1, 999, 'adet');
      const reason = text(req.body?.reason, 200, 'sebep', kind === 'comp' || !isNew);
      const who = await authorize(db, req, kind === 'comp' ? 'comp' : isNew ? 'void_new' : 'void_sent');
      res.json(await withTx(db, async (c) => {
        const order = await lockOpenOrder(c, seen.order_id); await assertTaxed(c, order.id);
        const item = (await c.query('select * from order_items where id = $1 for update', [seen.id])).rows[0];
        const allowed = kind === 'comp' ? ['active'] : ['active', 'comp'];
        if (!allowed.includes(item.status) || qty > item.qty || item.order_id !== order.id || (item.kitchen_status === 'new') !== isNew) {
          throw new HttpError(409, 'Adisyon değişmiş, tekrar deneyin');
        }
        await markItem(c, item, qty, kind, reason); await applyDeals(c, order.id);
        await assertNotBelowPaid(c, order.id);
        if (kind === 'comp' || !isNew) {
          await audit(c, who, `item_${kind}`, order.id, { table: order.table_name, product: item.product_name, qty, amount: qty * item.unit_price, reason });
        }
        if (kind === 'void' && isNew) await c.query('update products set remaining = remaining + $2, sold_out = false where id = $1 and remaining is not null', [item.product_id, qty]);
        if (kind === 'void' && item.kitchen_status === 'sent') {
          const settings = await getSettings(c); const list = [{ ...item, qty }];
          await queueKitchen(c, { title: 'İPTAL', order, items: list, user: who.user.name, settings });
          if (settings.cancel_printer_id && (await c.query('select 1 from printers where id = $1 and active', [settings.cancel_printer_id])).rowCount) {
            await queuePrint(c, settings.cancel_printer_id, `İPTAL ${order.table_name}`, kitchenTicket({ title: `İPTAL: ${reason}`, order, items: list, user: who.user.name }));
          }
        }
        await settle(c, order, who.user);
        return orderView(c, order.id);
      }));
    });
  }

  app.post('/api/orders/:id/send', need('order'), async (req, res) => {
    const id = uuid(req.params.id);
    res.json(await withTx(db, async (c) => {
      await sendToKitchen(c, await lockOpenOrder(c, id), req.user);
      return orderView(c, id);
    }));
  });

  app.post('/api/orders/:id/fire', need('order'), async (req, res) => {
    const id = uuid(req.params.id);
    res.json(await withTx(db, async (c) => {
      const order = await lockOpenOrder(c, id);
      if (!(await fireCourse(c, order, req.user))) throw new HttpError(409, 'Marş bekleyen servis yok');
      return orderView(c, id);
    }));
  });
  app.post('/api/items/:id/course', need('order'), async (req, res) => {
    const seen = await findItem(req.params.id);
    const course = int(req.body?.course, 1, 5, 'servis sırası');
    res.json(await withTx(db, async (c) => {
      await lockOpenOrder(c, seen.order_id);
      const r = await c.query(`update order_items set course = $2 where id = $1 and kitchen_status = 'new' and status = 'active'`, [seen.id, course]);
      if (!r.rowCount) throw new HttpError(409, 'Mutfağa giden ürünün servis sırası değişmez');
      return orderView(c, seen.order_id);
    }));
  });
  app.post('/api/items/:id/price', async (req, res) => {
    const seen = await findItem(req.params.id);
    const price = int(req.body?.price, 0, 10_000_000, 'fiyat');
    const reason = text(req.body.reason, 200, 'sebep');
    const who = await authorize(db, req, 'price');
    res.json(await withTx(db, async (c) => {
      const order = await lockOpenOrder(c, seen.order_id); await assertTaxed(c, order.id);
      const old = (await c.query(`select unit_price from order_items where id = $1 and status = 'active'`, [seen.id])).rows[0];
      if (!old) throw new HttpError(409, 'Adisyon değişmiş, tekrar deneyin');
      await c.query('update order_items set unit_price = $2, price_by = $3, deal_id = null, deal_price = null where id = $1', [seen.id, price, (who.approver ?? who.user).id]); await applyDeals(c, order.id);
      await assertNotBelowPaid(c, order.id);
      if ((await totals(c, order.id)).subtotal > MAX_KURUS) throw new HttpError(400, 'Adisyon tutarı çok yüksek');
      await audit(c, who, 'item_price', order.id, { table: order.table_name, product: seen.product_name, from: old.unit_price, to: price, reason });
      await settle(c, order, who.user);
      return orderView(c, order.id);
    }));
  });
  // Kişi sayısı ve adisyonun garsonu.
  app.post('/api/orders/:id/info', need('order'), async (req, res) => {
    const id = uuid(req.params.id);
    const guests = req.body?.guests == null ? null : int(req.body.guests, 1, 500, 'kişi sayısı');
    const waiter = optUuid(req.body?.waiter_id);
    const who = waiter ? await authorize(db, req, 'table_move') : null;
    res.json(await withTx(db, async (c) => {
      const order = await lockOpenOrder(c, id);
      if (guests) await c.query('update orders set guests = $2 where id = $1', [id, guests]);
      if (waiter && waiter !== order.opened_by) {
        const u = (await c.query('select name from users where id = $1 and active', [waiter])).rows[0];
        if (!u) throw new HttpError(404, 'Personel bulunamadı');
        await c.query('update orders set opened_by = $2 where id = $1', [id, waiter]);
        await audit(c, who, 'waiter_change', id, { table: order.table_name, to: u.name });
      }
      return orderView(c, id);
    }));
  });
  app.post('/api/orders/:id/voucher', need('order'), async (req, res) => {
    const id = uuid(req.params.id);
    const code = text(req.body?.code, 40, 'kupon kodu').toUpperCase();
    res.json(await withTx(db, async (c) => {
      const order = await lockOpenOrder(c, id);
      if (order.discount_kind) throw new HttpError(409, 'Önce adisyondaki indirimi kaldırın');
      const v = (await c.query('select * from vouchers where code = $1 for update', [code])).rows[0];
      await checkVoucher(c, v, id, (await totals(c, id)).subtotal);
      await c.query('update orders set discount_kind = $2, discount_value = $3, discount_reason = $4, voucher_id = $5 where id = $1', [id, v.kind, v.value, `Kupon ${v.code}${v.name ? `: ${v.name}` : ''}`, v.id]);
      await assertNotBelowPaid(c, id);
      await audit(c, req, 'voucher', id, { table: order.table_name, reason: v.code, amount: (await totals(c, id)).discount });
      return orderView(c, id);
    }));
  });
  // Damga kartı hakkı: ürünün bir adedi ikram edilir.
  app.post('/api/items/:id/stamp', need('order'), async (req, res) => {
    const seen = await findItem(req.params.id);
    res.json(await withTx(db, async (c) => {
      const order = await lockOpenOrder(c, seen.order_id); await assertTaxed(c, order.id);
      if (!order.customer_id) throw new HttpError(409, 'Önce adisyona müşteri ekleyin');
      await c.query('select 1 from customers where id = $1 for update', [order.customer_id]);
      const { stamps } = await loyaltyOf(c, order.customer_id);
      const item = (await c.query(`select i.*, p.category_id from order_items i join products p on p.id = i.product_id where i.id = $1 and i.status = 'active'`, [seen.id])).rows[0];
      if (!item || !stamps?.free) throw new HttpError(409, 'Kullanılabilir damga hakkı yok');
      if (item.category_id !== stamps.category_id) throw new HttpError(409, 'Damga hakkı bu ürüne uygulanmaz');
      await markItem(c, item, 1, 'comp', 'Damga kartı'); await applyDeals(c, order.id);
      await assertNotBelowPaid(c, order.id);
      await audit(c, req, 'item_comp', order.id, { table: order.table_name, product: item.product_name, qty: 1, amount: item.unit_price, reason: 'Damga kartı' });
      return orderView(c, order.id);
    }));
  });

  // value = 0 indirimi kaldırır.
  app.post('/api/orders/:id/discount', async (req, res) => {
    const id = uuid(req.params.id);
    const kind = req.body?.kind;
    if (!['percent', 'amount'].includes(kind)) throw new HttpError(400, 'Geçersiz indirim türü');
    const value = int(req.body.value, 0, kind === 'percent' ? 100 : MAX_KURUS, 'indirim');
    const reason = text(req.body.reason, 200, 'indirim sebebi', value > 0);
    const pctOf = (subtotal) => (kind === 'percent' ? value : subtotal ? Math.ceil((Math.min(value, subtotal) * 100) / subtotal) : 100);
    const before = await totals(db, id);
    if (!before) throw new HttpError(404, 'Adisyon bulunamadı');
    const pct = pctOf(before.subtotal);
    const who = await authorize(db, req, 'discount', { pct: value ? pct : 0 });
    res.json(await withTx(db, async (c) => {
      const order = await lockOpenOrder(c, id);
      if (value && pctOf((await totals(c, id)).subtotal) > pct) throw new HttpError(409, 'Adisyon değişmiş, tekrar deneyin');
      await c.query('delete from staff_meals where order_id = $1', [id]);
      await c.query('update orders set discount_kind = $2, discount_value = $3, discount_reason = $4, voucher_id = null where id = $1',
        [id, value ? kind : null, value, value ? reason : null]);
      await assertNotBelowPaid(c, id);
      await audit(c, who, 'discount', id, { table: order.table_name, kind, value, amount: (await totals(c, id)).discount, reason });
      await settle(c, order, who.user);
      return orderView(c, id);
    }));
  });

  // Hedef masa boşsa taşır, doluysa iki adisyonu birleştirir.
  app.post('/api/orders/:id/move', async (req, res) => {
    const id = uuid(req.params.id);
    const target = uuid(req.body?.table_id);
    const why = text(req.body.reason, 200, 'sebep', false);
    const who = await authorize(db, req, 'table_move');
    res.json(await withTx(db, async (c) => {
      const table = (await c.query('select * from dining_tables where id = $1 and active for update', [target])).rows[0];
      if (!table) throw new HttpError(404, 'Masa bulunamadı');
      const locked = (await c.query(
        `select *, order_no::int from orders where status = 'open' and (id = $1 or table_id = $2) order by id for update`, [id, target])).rows;
      const source = locked.find((o) => o.id === id);
      const other = locked.find((o) => o.id !== id);
      if (!source) throw new HttpError(409, 'Bu adisyon kapatılmış');
      for (const o of locked) await assertNoFiscalJob(c, o.id);
      await assertTaxed(c, ...locked.map((o) => o.id));
      if (source.table_id === target) throw new HttpError(400, 'Adisyon zaten bu masada');
      const name = `${table.area} ${table.name}`;
      const moved = (await c.query(`select string_agg(qty || ' × ' || product_name, ', ' order by created_at) x from order_items where order_id = $1 and status in ('active', 'comp')`, [id])).rows[0].x ?? '';
      const detail = { from: source.table_name, to: name, items: moved.slice(0, 500), ...(why && { reason: why }) };
      // Paket oranıyla yazılan ürün masaya geçince masa oranına döner; ödeme alındıysa kesilen fişle uyuşsun diye dokunulmaz.
      await c.query(`update order_items i set vat_rate = p.vat_rate from products p where i.order_id = $1 and p.id = i.product_id and p.takeaway_vat_rate is not null and i.vat_rate = p.takeaway_vat_rate and not exists (select 1 from payments where order_id = $1)`, [id]);
      if (!other) {
        await c.query(`update orders set table_id = $2, table_name = $3, type = 'table', delivery_status = null where id = $1`, [id, target, name]);
        await audit(c, who, 'table_move', id, detail);
        return orderView(c, id);
      }
      if (source.customer_id && (await c.query(`select 1 from payments where order_id = $1 and method in ('account', 'points') limit 1`, [id])).rowCount) throw new HttpError(409, 'Veresiye veya puanla ödeme alınmış adisyon birleştirilemez');
      if (source.discount_kind) throw new HttpError(409, 'Birleştirmeden önce bu adisyonun indirimini kaldırın');
      await c.query('update order_items set order_id = $2 where order_id = $1', [id, other.id]);
      await c.query('update payments set order_id = $2 where order_id = $1', [id, other.id]);
      await c.query('update fiscal_jobs set order_id = $2 where order_id = $1', [id, other.id]);
      await applyDeals(c, other.id);
      await closeOrder(c, source, 'merged', who.user);
      await audit(c, who, 'table_merge', other.id, detail);
      return orderView(c, other.id);
    }));
  });

  // Seçilen ürünleri başka masaya taşır; masa boşsa orada adisyon açılır.
  app.post('/api/orders/:id/move-items', async (req, res) => {
    const id = uuid(req.params.id); const target = uuid(req.body?.table_id); const list = req.body.items;
    if (!Array.isArray(list) || !list.length || list.length > 200) throw new HttpError(400, 'Taşınacak ürünü seçin');
    const want = new Map(list.map((x) => [uuid(x?.id), int(x.qty, 1, 999, 'adet')]));
    const who = await authorize(db, req, 'table_move');
    res.json(await withTx(db, async (c) => {
      const table = (await c.query('select * from dining_tables where id = $1 and active for update', [target])).rows[0]; if (!table) throw new HttpError(404, 'Masa bulunamadı');
      const locked = (await c.query(`select *, order_no::int from orders where status = 'open' and (id = $1 or table_id = $2) order by id for update`, [id, target])).rows;
      const source = locked.find((o) => o.id === id); let other = locked.find((o) => o.id !== id); if (!source) throw new HttpError(409, 'Bu adisyon kapatılmış');
      if (source.table_id === target) throw new HttpError(400, 'Ürünler zaten bu masada');
      for (const o of locked) await assertNoFiscalJob(c, o.id);
      await assertTaxed(c, ...locked.map((o) => o.id));
      if (source.discount_kind) throw new HttpError(409, 'Ürün taşımadan önce bu adisyonun indirimini kaldırın');
      const rows = (await c.query(`select * from order_items where order_id = $1 and status in ('active', 'comp') order by created_at, id for update`, [id])).rows; const picked = rows.filter((r) => want.has(r.id));
      if (picked.length !== want.size || picked.some((r) => want.get(r.id) > r.qty)) throw new HttpError(409, 'Adisyon değişmiş, tekrar deneyin');
      if (rows.every((r) => want.get(r.id) === r.qty)) throw new HttpError(409, 'Bütün ürünler seçildi. Masanın tamamını taşıyın');
      const name = `${table.area} ${table.name}`;
      other ??= (await c.query('insert into orders(table_id, table_name, opened_by) values ($1, $2, $3) returning id, table_name', [target, name, who.user.id])).rows[0];
      for (const r of picked) {
        const qty = want.get(r.id);
        if (qty === r.qty) await c.query('update order_items set order_id = $2 where id = $1', [r.id, other.id]);
        else { const part = (await markItem(c, r, qty, r.status, r.void_reason)).rows[0].id; await c.query('update order_items set order_id = $2 where id = $1', [part, other.id]); }
      }
      // Paket oranıyla yazılan ürün masaya geçince masa oranına döner.
      if (source.type !== 'table') await c.query(`update order_items i set vat_rate = p.vat_rate from products p where i.order_id = $1 and p.id = i.product_id and p.takeaway_vat_rate is not null and i.vat_rate = p.takeaway_vat_rate and not exists (select 1 from payments where order_id = $1)`, [other.id]);
      await applyDeals(c, id); await applyDeals(c, other.id); await assertNotBelowPaid(c, id);
      const detail = { from: source.table_name, to: name, items: picked.map((r) => `${want.get(r.id)} × ${r.product_name}`).join(', ').slice(0, 500) };
      await audit(c, who, 'item_move', id, detail); await audit(c, who, 'item_move', other.id, { ...detail, copy: true }); // iki masanın geçmişinde de görünür, genel listede bir kez
      await settle(c, source, who.user);
      return orderView(c, id);
    }));
  });

  // Ödeme kimliğini ekran üretir: çift tıklama veya tekrar deneme ikinci ödeme oluşturmaz.
  app.post('/api/orders/:id/payments', need('payment'), async (req, res) => {
    const orderId = uuid(req.params.id);
    const id = uuid(req.body?.id);
    const amount = int(req.body.amount, 1, MAX_KURUS, 'tutar');
    const { method } = req.body;
    if (!METHODS.includes(method)) throw new HttpError(400, 'Geçersiz ödeme türü');
    const detail = (method === 'cash' ? await foreignDetail(db, req.body.foreign, amount) : text(req.body.detail, 40, 'kart türü', false)) || null;
    // Hesaptaki parayı (kapora, ön ödemeli kart) harcamak veresiye değildir, onay istemez.
    const owner = method === 'account' && (await db.query('select customer_id from orders where id = $1', [orderId])).rows[0]?.customer_id;
    const creditOnly = !!owner && (await balanceOf(db, owner)).balance + amount <= 0;
    const who = method === 'account' && !creditOnly ? await authorize(db, req, 'account') : { user: req.user };
    res.json(await withTx(db, async (c) => {
      if (!(await c.query('select 1 from orders where id = $1 for update', [orderId])).rowCount) throw new HttpError(404, 'Adisyon bulunamadı');
      const previous = (await c.query('select * from payments where id = $1', [id])).rows[0];
      if (previous) {
        if (previous.order_id !== orderId || previous.amount !== amount || previous.method !== method) {
          throw new HttpError(409, 'Bu ödeme farklı bilgilerle zaten kaydedilmiş');
        }
        return orderView(c, orderId);
      }
      const order = await lockOpenOrder(c, orderId);
      const { total, paid, subtotal } = await totals(c, orderId);
      await assertVoucher(c, order, subtotal);
      if (amount > total - paid) throw new HttpError(409, 'Tutar kalan borçtan fazla');
      await insertPayment(c, { id, order_id: orderId, method, amount, detail, shift_id: await currentShift(c), user: req.user });
      await applyCustomer(c, order, { method, amount, creditOnly }, req.user);
      if (method === 'cash') await openDrawer(c, req.user);
      if (method === 'account') await audit(c, who, 'account_charge', orderId, { table: order.table_name, amount });
      if (['cash', 'card', 'meal'].includes(method) && (await getSettings(c)).fiscal_device) await audit(c, req, 'fiscal_bypass', orderId, { table: order.table_name, amount });
      await settle(c, order, req.user);
      return orderView(c, orderId);
    }));
  });
  // Tamamı ikram veya indirim olan hesap ödeme almadan kapatılır.
  app.post('/api/orders/:id/close', need('payment'), async (req, res) => {
    const id = uuid(req.params.id);
    res.json(await withTx(db, async (c) => {
      const order = await lockOpenOrder(c, id);
      const { total, paid, subtotal } = await totals(c, id);
      await assertVoucher(c, order, subtotal);
      if (total !== paid) throw new HttpError(409, 'Adisyonun ödenmemiş borcu var');
      await closeOrder(c, order, 'paid', req.user);
      return orderView(c, id);
    }));
  });

  // İade veya ödeme türü düzeltme (nakit <-> kart). method verilirse düzeltmedir.
  app.post('/api/payments/:id/refund', async (req, res) => {
    const id = uuid(req.params.id);
    const method = req.body?.method ?? null;
    if (method !== null && !['cash', 'card'].includes(method)) throw new HttpError(400, 'Geçersiz ödeme türü');
    const reason = method ? 'Ödeme türü düzeltme' : text(req.body?.reason, 200, 'iade sebebi');
    const who = await authorize(db, req, 'refund');
    res.json(await withTx(db, async (c) => {
      const seen = (await c.query('select order_id from payments where id = $1', [id])).rows[0];
      if (!seen) throw new HttpError(404, 'Ödeme bulunamadı');
      const order = (await c.query('select * from orders where id = $1 for update', [seen.order_id])).rows[0];
      const p = (await c.query('select * from payments where id = $1', [id])).rows[0];
      if (p.order_id !== order.id) throw new HttpError(409, 'Adisyon değişmiş, tekrar deneyin');
      if (p.refund_of || (await c.query('select 1 from payments where refund_of = $1', [id])).rowCount) throw new HttpError(409, 'Bu ödeme zaten iade edilmiş');
      if (method === p.method) throw new HttpError(400, 'Ödeme zaten bu türde');
      await assertNoFiscalJob(c, order.id);
      const base = { order_id: order.id, shift_id: await currentShift(c), user: who.user, reason };
      if (method && !['cash', 'card'].includes(p.method)) throw new HttpError(409, 'Yalnızca nakit ve kart ödemesi düzeltilebilir');
      await insertPayment(c, { ...base, method: p.method, detail: p.detail, amount: -p.amount, refund_of: id });
      await applyCustomer(c, order, { method: p.method, amount: -p.amount }, who.user);
      if (!method && p.method === 'cash') await openDrawer(c, req.user);
      if (method) {
        const fixed = randomUUID();
        await insertPayment(c, { ...base, id: fixed, method, amount: p.amount });
        await c.query('update fiscal_jobs set payment_ids = payment_ids || $2::uuid where $1 = any(payment_ids)', [id, fixed]);
      } else await c.query(`update fiscal_jobs set status = 'refunded' where $1 = any(payment_ids) and status = 'done'`, [id]);
      if (order.status === 'paid' && (await totals(c, order.id)).paid === 0) {
        await c.query(`update orders set status = 'refunded' where id = $1`, [order.id]);
        await c.query(`insert into points_ledger(customer_id, order_id, kind, amount) select customer_id, order_id, 'earn', -sum(amount) from points_ledger
          where order_id = $1 and kind = 'earn' group by 1, 2 having sum(amount) > 0`, [order.id]);
      }
      await audit(c, who, method ? 'payment_method' : 'refund', order.id, { table: order.table_name, amount: p.amount, from: p.method, to: method, reason });
      return orderView(c, order.id);
    }));
  });

  // Hesap fişi: tanımlı yazıcı varsa oraya, yoksa tarayıcıdan yazdırılmak üzere ekrana döner.
  app.post('/api/orders/:id/receipt', async (req, res) => {
    const order = await orderView(db, uuid(req.params.id));
    const settings = await getSettings(db);
    const lines = await receipt({ settings, order });
    const printer = settings.receipt_printer_id
      && (await db.query('select id from printers where id = $1 and active', [settings.receipt_printer_id])).rows[0];
    if (printer) await queuePrint(db, printer.id, `Hesap ${order.table_name}`, lines);
    if (order.status === 'open') await db.query('insert into bill_prints(order_id, total) values ($1, $2) on conflict (order_id) do update set total = excluded.total, at = now()', [order.id, order.total]);
    res.json({ queued: !!printer, lines });
  });

  // stage=ready: mutfağın hazırladığı, garsonun henüz götürmediği ürünler.
  app.get('/api/kitchen', async (req, res) => {
    const ready = req.query.stage === 'ready';
    const { rows } = await db.query(
      `select i.id, i.product_name, i.qty, i.note, i.options, i.weight, i.course, i.fired, i.sent_at, i.ready_at, o.id order_id, o.order_no::int, o.type, o.table_name, o.customer_label, k.name category
       from order_items i join orders o on o.id = i.order_id join products p on p.id = i.product_id join categories k on k.id = p.category_id
       where i.status in ('active', 'comp') and ${ready ? `i.kitchen_status = 'ready' and i.served_at is null and i.ready_at > now() - interval '3 hours' and o.type = 'table' and o.status in ('open', 'paid')` : `i.kitchen_status = 'sent'`}
       order by ${ready ? 'i.ready_at' : 'i.fired desc, i.sent_at'}, i.created_at`);
    res.json(rows);
  });
  app.post('/api/kitchen/:id/ready', async (req, res) => {
    await db.query(`update order_items set kitchen_status = 'ready', ready_at = now(), fired = true where id = $1 and kitchen_status = 'sent'`, [uuid(req.params.id)]);
    res.json({ ok: true });
  });
  // Yanlış dokunuş: az önce hazır denen ürün mutfak ekranına döner.
  app.post('/api/kitchen/:id/undo', async (req, res) => {
    const r = await db.query(`update order_items set kitchen_status = 'sent', ready_at = null where id = $1 and kitchen_status = 'ready' and served_at is null and ready_at > now() - interval '2 minutes'`, [uuid(req.params.id)]);
    if (!r.rowCount) throw new HttpError(409, 'Ürün servis edilmiş veya süre geçmiş');
    res.json({ ok: true });
  });
  app.post('/api/kitchen/:id/served', async (req, res) => {
    await db.query(`update order_items set served_at = now() where id = $1 and kitchen_status = 'ready' and served_at is null`, [uuid(req.params.id)]);
    res.json({ ok: true });
  });
}
