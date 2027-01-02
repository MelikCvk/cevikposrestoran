// Satın alma isteği, teklif karşılaştırma ve onay; sayım raporu ve dönem kapanışı.
import { HttpError, withTx, BUSINESS_DAY_SQL } from '../shared/util.js';
import { MAX_KURUS, uuid, int, text, audit, dayParam, getSettings } from './lib.js';
import { need } from './auth.js';
import { num } from './stock.js';

const ORDERS = `select o.id, o.status, o.items, o.note, o.need_by::text, o.created_at, o.prices, o.total, o.supplier_id, s.name supplier, s.phone, o.decided_by, o.reason, u.name user_name,
  (select coalesce(json_agg(json_build_object('supplier_id', f.supplier_id, 'supplier', x.name, 'prices', f.prices, 'total', f.total, 'note', f.note) order by f.total), '[]') from purchase_offers f join suppliers x on x.id = f.supplier_id where f.order_id = o.id) offers,
  (select p.total from purchases p where p.id = o.purchase_id) received_total
  from purchase_orders o left join suppliers s on s.id = o.supplier_id left join users u on u.id = o.user_id where o.status in ('open', 'approved') or o.created_at > now() - interval '60 days' order by o.status = 'open' desc, o.status = 'approved' desc, o.created_at desc limit 100`;

// Kapanan döneme kayıt girilmez; kâr zarar özeti sonradan değişmesin.
export async function assertOpenDay(c, day) {
  const until = (await c.query(`select value from settings where key = 'closed_until' for share`)).rows[0]?.value;
  if (until && day <= until) throw new HttpError(409, `${until.split('-').reverse().join('.')} tarihine kadar dönem kapalı. Gerekirse Alış ve gider ekranından dönemi açın.`);
}
// Onaylı istek mal gelince faturaya bağlanır.
export async function receiveOrder(c, orderId, supplier, purchase) {
  const r = await c.query(`update purchase_orders set status = 'received', purchase_id = $3 where id = $1 and supplier_id = $2 and status = 'approved'`, [orderId, supplier, purchase]);
  if (!r.rowCount) throw new HttpError(409, 'Bu satın alma isteği onaylı değil veya malı zaten alındı');
}
export const saveCount = (c, items, diff, user) => c.query(`insert into stock_counts(day, items, complete, diff, user_id) select ${BUSINESS_DAY_SQL}, $1, not exists (select 1 from ingredients where active and not (id = any($2::uuid[]))), $3, $4`, [JSON.stringify(items), items.map((i) => i.id), diff, user]);

export function mountPurchasing(app, db) {
  const lock = async (c, id, status) => { const o = (await c.query('select * from purchase_orders where id = $1 for update', [uuid(id)])).rows[0]; if (!o) throw new HttpError(404, 'Satın alma isteği bulunamadı'); if (!status.includes(o.status)) throw new HttpError(409, 'Bu istek için karar verilmiş'); return o; };
  const list = async (req, res) => res.json((await db.query(ORDERS)).rows);
  app.get('/api/purchase-orders', need('stock'), list); app.get('/api/purchase-orders/manage', need('finance'), list);

  app.post('/api/purchase-orders', need('stock'), async (req, res) => {
    const b = req.body ?? {}; if (!Array.isArray(b.items) || !b.items.length || b.items.length > 200) throw new HttpError(400, 'En az bir malzeme yazın');
    const items = b.items.map((i) => ({ id: uuid(i?.ingredient_id), qty: num(i.qty, 0.001, 'miktar') })); if (new Set(items.map((i) => i.id)).size !== items.length) throw new HttpError(400, 'Aynı malzeme iki kez yazılmış');
    const known = new Map((await db.query('select id, name, unit from ingredients where id = any($1::uuid[]) and active', [items.map((i) => i.id)])).rows.map((i) => [i.id, i])); if (known.size !== items.length) throw new HttpError(404, 'Malzeme bulunamadı');
    const day = b.need_by ? await dayParam(db, b.need_by) : null; const note = text(b.note, 300, 'not', false);
    res.status(201).json((await db.query('insert into purchase_orders(items, note, need_by, user_id) values ($1, $2, $3, $4) returning id', [JSON.stringify(items.map((i) => ({ ...known.get(i.id), qty: i.qty }))), note, day, req.user.id])).rows[0]);
  });
  // Aynı tedarikçinin yeni teklifi eskisinin yerine geçer.
  app.put('/api/purchase-orders/:id/offers', need('finance'), async (req, res) => {
    const b = req.body ?? {}; const supplier = uuid(b.supplier_id); const note = text(b.note, 200, 'not', false); if (!b.prices || typeof b.prices !== 'object') throw new HttpError(400, 'Fiyatları yazın');
    await withTx(db, async (c) => {
      const o = await lock(c, req.params.id, ['open']); if (!(await c.query('select 1 from suppliers where id = $1 and active', [supplier])).rowCount) throw new HttpError(404, 'Tedarikçi bulunamadı');
      const prices = {}; for (const i of o.items) if (b.prices[i.id] != null) prices[i.id] = int(b.prices[i.id], 1, MAX_KURUS, `${i.name} tutarı`);
      if (!Object.keys(prices).length) throw new HttpError(400, 'En az bir malzemenin fiyatını yazın'); const total = Object.values(prices).reduce((a, x) => a + x, 0); if (total > MAX_KURUS) throw new HttpError(400, 'Tutar çok yüksek');
      await c.query('insert into purchase_offers(order_id, supplier_id, prices, total, note) values ($1, $2, $3, $4, $5) on conflict (order_id, supplier_id) do update set prices = excluded.prices, total = excluded.total, note = excluded.note, created_at = now()', [o.id, supplier, JSON.stringify(prices), total, note]);
    });
    res.json({ ok: true });
  });
  app.post('/api/purchase-orders/:id/approve', need('finance'), async (req, res) => {
    const supplier = uuid(req.body?.supplier_id);
    await withTx(db, async (c) => {
      const o = await lock(c, req.params.id, ['open']); const f = (await c.query('select f.*, s.name from purchase_offers f join suppliers s on s.id = f.supplier_id where f.order_id = $1 and f.supplier_id = $2', [o.id, supplier])).rows[0]; if (!f) throw new HttpError(404, 'Bu tedarikçinin teklifi yok');
      await c.query(`update purchase_orders set status = 'approved', supplier_id = $2, prices = $3, total = $4, decided_by = $5, decided_at = now() where id = $1`, [o.id, supplier, JSON.stringify(f.prices), f.total, req.user.name]); await audit(c, req, 'purchase_approve', null, { name: f.name, amount: f.total });
    });
    res.json({ ok: true });
  });
  app.post('/api/purchase-orders/:id/reject', need('finance'), async (req, res) => {
    const reason = text(req.body?.reason, 200, 'sebep'); await withTx(db, async (c) => { const o = await lock(c, req.params.id, ['open', 'approved']); await c.query(`update purchase_orders set status = 'rejected', reason = $2, decided_by = $3, decided_at = now() where id = $1`, [o.id, reason, req.user.name]); await audit(c, req, 'purchase_reject', null, { reason }); });
    res.json({ ok: true });
  });

  // Dönemsel sayım ---------------------------------------------------------------------
  app.get('/api/stock/counts', need('stock'), async (req, res) => {
    const [counts, s] = await Promise.all([db.query('select c.id, c.day::text, c.complete, c.diff, jsonb_array_length(c.items) n, u.name user_name, c.created_at from stock_counts c left join users u on u.id = c.user_id order by c.created_at desc limit 24'), getSettings(db)]);
    const last = counts.rows.find((x) => x.complete); const today = await dayParam(db); const every = s.count_every_days ?? 0; const next = every ? (last ? new Date(Date.parse(last.day) + every * 864e5).toISOString().slice(0, 10) : today) : null;
    res.json({ counts: counts.rows, every, next, due: !!next && next <= today });
  });
  app.put('/api/stock/count-plan', need('stock'), async (req, res) => {
    const every = int(req.body?.every, 0, 365, 'sayım aralığı'); await db.query(`insert into settings values ('count_every_days', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify(every)]); res.json({ ok: true });
  });
  // Önceki sayımdan bu sayıma: açılış + giren - satılan - fire = olması gereken. Üretim, sevkiyat ve depoya geçen miktar kalan farktan bulunur.
  app.get('/api/stock/counts/:id', need('stock'), async (req, res) => {
    const n = (await db.query('select id, day::text, items, complete, diff, created_at from stock_counts where id = $1', [uuid(req.params.id)])).rows[0]; if (!n) throw new HttpError(404, 'Sayım bulunamadı');
    const { rows } = await db.query(`select x.id, p.day::text, p.counted::float8 opening, coalesce(m.bought, 0)::float8 bought, coalesce(m.sold, 0)::float8 sold, coalesce(m.waste, 0)::float8 waste from unnest($1::uuid[]) x(id)
      left join lateral (select c.day, c.created_at, (i->>'counted')::numeric counted from stock_counts c, jsonb_array_elements(c.items) i where c.created_at < $2 and i->>'id' = x.id::text order by c.created_at desc limit 1) p on true
      left join lateral (select sum(qty) filter (where kind = 'purchase') bought, -sum(qty) filter (where kind = 'sale') sold, -sum(qty) filter (where kind = 'waste') waste
        from stock_moves where ingredient_id = x.id and depot_id is null and created_at > p.created_at and created_at < $2) m on true`, [n.items.map((i) => i.id), n.created_at]);
    const by = new Map(rows.map((r) => [r.id, r]));
    res.json({ ...n, items: n.items.map((i) => { const { id: _, ...r } = by.get(i.id); const diff = i.counted - i.expected; return { ...i, ...r, other: r.opening === null ? 0 : Math.round((i.expected - r.opening - r.bought + r.sold + r.waste) * 1000) / 1000, diff, diff_cost: Math.round(diff * i.cost) }; }).sort((a, b) => a.diff_cost - b.diff_cost) });
  });

  // Dönem kapanışı: kapanan güne fatura, gider, ödeme ve hakediş yazılmaz. Yeniden açmak denetim kaydına geçer.
  app.put('/api/finance/period', need('finance'), async (req, res) => {
    const until = req.body?.until ? await dayParam(db, req.body.until) : null; if (until && until >= await dayParam(db)) throw new HttpError(400, 'Yalnız geçmiş günler kapatılabilir');
    await withTx(db, async (c) => { await c.query(`insert into settings values ('closed_until', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify(until)]); await audit(c, req, 'period_close', null, { name: until ? until.split('-').reverse().join('.') : 'Dönem açıldı' }); });
    res.json({ ok: true });
  });
}
