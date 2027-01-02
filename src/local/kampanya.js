// "3 al 2 öde" ve "alana hediye": adisyon her değiştiğinde hangi adetlerin bedava olduğunu yeniden hesaplar.
const NOW = `(select now() at time zone 'Europe/Istanbul' t) x`;
// Kampanya şu an geçerli mi (gün ve saat; gece yarısını geçen aralık dahil).
export const RUNNING = `active and extract(isodow from x.t)::int = any(days) and case when start_time < end_time then x.t::time >= start_time and x.t::time < end_time else x.t::time >= start_time or x.t::time < end_time end`;

// Her kampanya için bedava olacak adetleri seçer. Ucuz ürün bedava olur; aynı adet iki kampanyada sayılmaz.
// rows: { id, product_id, category_id, qty, price, deal_id }; dönen free: satır -> kampanya -> adet
export function plan(deals, rows) {
  const units = rows.flatMap((r) => Array.from({ length: r.qty }, () => ({ r, free: null, used: false }))); const gifts = [];
  for (const d of deals) {
    const fits = (u) => !u.used && (u.r.deal_id === null || u.r.deal_id === d.id || !deals.some((x) => x.id === u.r.deal_id)) && (d.product_id ? u.r.product_id === d.product_id : !d.category_id || u.r.category_id === d.category_id);
    const cheap = (a, b) => a.r.price - b.r.price || (b.r.deal_id === d.id) - (a.r.deal_id === d.id); const had = rows.filter((r) => r.deal_id === d.id).reduce((a, r) => a + r.qty, 0);
    const limit = (n) => (d.running ? n : Math.min(n, had)); // süresi biten kampanya yeni hak vermez, verdiğini geri almaz
    if (d.kind === 'deal') {
      const pool = units.filter(fits).sort(cheap); const each = d.buy_qty - d.pay_qty; const free = limit(Math.floor(pool.length / d.buy_qty) * each);
      pool.slice(0, free).forEach((u) => { u.free = d; u.used = true; }); pool.slice(pool.length - Math.ceil(free / each) * d.pay_qty).forEach((u) => { if (free) u.used = true; });
    } else {
      const bought = units.filter((u) => fits(u) && u.r.product_id !== d.gift_product_id); const right = Math.floor(bought.length / d.buy_qty) * d.gift_qty;
      const pool = units.filter((u) => !u.used && u.r.product_id === d.gift_product_id && (u.r.deal_id === null || u.r.deal_id === d.id)).sort(cheap); const free = Math.min(pool.length, limit(right));
      pool.slice(0, free).forEach((u) => { u.free = d; u.used = true; }); bought.slice(0, Math.ceil(free / d.gift_qty) * d.buy_qty).forEach((u) => { u.used = true; });
      if (d.running && right > free) gifts.push({ campaign: d.name, product_id: d.gift_product_id, name: d.gift_name, qty: right - free });
    }
  }
  const out = new Map(); for (const u of units) { const m = out.get(u.r) ?? out.set(u.r, new Map()).get(u.r); m.set(u.free, (m.get(u.free) ?? 0) + 1); }
  return { split: out, gifts };
}

async function load(c, orderId) {
  const deals = (await c.query(`select d.*, (select name from products where id = d.gift_product_id) gift_name, (${RUNNING}) running from campaigns d cross join ${NOW}
    where kind <> 'percent' and ((${RUNNING}) or d.id in (select deal_id from order_items where order_id = $1)) order by d.name, d.id`, [orderId])).rows;
  if (!deals.length) return null;
  const rows = (await c.query(`select i.*, p.category_id, coalesce(i.deal_price, i.unit_price) price from order_items i join products p on p.id = i.product_id join orders o on o.id = i.order_id
    where i.order_id = $1 and i.status = 'active' and i.price_by is null and i.weight is null and o.source in ('pos', 'qr', 'web', 'kiosk') order by i.created_at, i.id`, [orderId])).rows;
  return { deals, rows };
}
// Alınmayı bekleyen hediyeler: adisyonda düğme olarak çıkar.
export const pendingGifts = async (c, orderId) => { const d = await load(c, orderId); return d ? plan(d.deals, d.rows).gifts : []; };

const COPY = 'order_id, product_id, product_name, vat_rate, note, options, status, kitchen_status, created_at, sent_at, created_by, list_price, ready_at, course, fired, served_at';
export async function applyDeals(c, orderId) {
  const d = await load(c, orderId); if (!d) return;
  await c.query('savepoint kampanya');
  for (const [r, parts] of plan(d.deals, d.rows).split) {
    const same = [...parts.keys()].find((k) => (k?.id ?? null) === r.deal_id); let keep = same !== undefined;
    for (const [deal, qty] of parts) {
      if (keep && deal === same) { if (qty !== r.qty) await c.query('update order_items set qty = $2 where id = $1', [r.id, qty]); continue; }
      const next = [deal ? 0 : r.price, deal?.id ?? null, deal ? r.price : null, deal?.name ?? (r.deal_id ? null : r.campaign)];
      if (!keep) { keep = true; await c.query('update order_items set qty = $2, unit_price = $3, deal_id = $4, deal_price = $5, campaign = $6 where id = $1', [r.id, qty, ...next]); continue; }
      const merged = await c.query(`update order_items t set qty = t.qty + $2 from order_items r where r.id = $1 and t.id = (select i.id from order_items i where i.order_id = r.order_id and i.id <> r.id and i.product_id = r.product_id and i.note = r.note and i.options = r.options
        and i.status = 'active' and i.price_by is null and i.weight is null and i.kitchen_status = r.kitchen_status and i.course = r.course and i.fired = r.fired and i.served_at is not distinct from r.served_at and i.ready_at is not distinct from r.ready_at and i.sent_at is not distinct from r.sent_at
        and i.unit_price = $3 and i.deal_id is not distinct from $4::uuid and i.deal_price is not distinct from $5::int limit 1)`, [r.id, qty, ...next.slice(0, 3)]);
      if (!merged.rowCount) await c.query(`insert into order_items(${COPY}, qty, unit_price, deal_id, deal_price, campaign) select ${COPY}, $2, $3, $4, $5, $6 from order_items where id = $1`, [r.id, qty, ...next]);
    }
  }
  // Ödemesi alınmış tutarın altına inecekse bedava hakkı verilmez.
  const t = (await c.query('select * from order_totals($1)', [orderId])).rows[0];
  await c.query(t.total < t.paid ? 'rollback to savepoint kampanya' : 'release savepoint kampanya');
}
