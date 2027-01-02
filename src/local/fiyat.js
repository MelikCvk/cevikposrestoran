// Toplu ve ileri tarihli fiyat değişikliği.
import { HttpError, withTx } from '../shared/util.js';
import { uuid, int, audit } from './lib.js';
import { need } from './auth.js';

const MAX = 10_000_000;
// kind percent: yüzde (eksi olabilir), amount: kuruş. step: yuvarlama adımı (kuruş).
export function newPrice(price, { kind, value, step }) {
  const raw = kind === 'percent' ? (price * (100 + value)) / 100 : price + value;
  return Math.min(MAX, Math.max(0, Math.round(raw / step) * step));
}
async function build(db, b) {
  const kind = b?.kind === 'amount' ? 'amount' : 'percent';
  const value = kind === 'percent' ? Number(b?.value) : int(b?.value, -MAX, MAX, 'tutar');
  if (!Number.isFinite(value) || !value || (kind === 'percent' && (value < -90 || value > 500))) throw new HttpError(400, 'Yüzde -90 ile 500 arasında olmalı, 0 olamaz');
  const step = int(b.step ?? 100, 1, 10_000, 'yuvarlama');
  const cats = Array.isArray(b.category_ids) ? b.category_ids.map(uuid) : [];
  if (!cats.length) throw new HttpError(400, 'En az bir kategori seçin');
  const { rows } = await db.query('select id, name, price, takeaway_price from products where active and category_id = any($1::uuid[]) order by name', [cats]);
  const rule = { kind, value, step };
  const items = rows.map((p) => ({ id: p.id, name: p.name, from: p.price, to: p.price ? newPrice(p.price, rule) : 0, tfrom: p.takeaway_price, tto: p.takeaway_price ? newPrice(p.takeaway_price, rule) : p.takeaway_price }))
    .filter((i) => i.from !== i.to || i.tfrom !== i.tto);
  const bad = items.find((i) => (i.from && !i.to) || (i.tfrom && !i.tto));
  if (bad) throw new HttpError(400, `${bad.name} fiyatı sıfıra iniyor. Yuvarlamayı küçültün.`);
  if (!items.length) throw new HttpError(400, 'Bu ayarla değişen fiyat yok');
  return items;
}
// Planlandıktan sonra elle değişen fiyata dokunulmaz; atlananlar plana yazılır.
async function apply(c, plan, status, back = false) {
  const who = { user: { id: plan.user_id, name: plan.user_name } }; const skipped = [];
  for (const i of plan.items) {
    const [from, to, tfrom, tto] = back ? [i.to, i.from, i.tto, i.tfrom] : [i.from, i.to, i.tfrom, i.tto];
    const r = await c.query('update products set price = $2::int, takeaway_price = $3, half_price = round(half_price::numeric * $2::int / nullif(price, 0))::int where id = $1 and price = $4 and takeaway_price is not distinct from $5', [i.id, to, tto, from, tfrom]);
    if (!r.rowCount) { skipped.push(i.name); continue; }
    await audit(c, who, 'price_change', null, { product: i.name, from: from === to ? tfrom : from, to: from === to ? tto : to, reason: back ? `${plan.title} geri alındı` : plan.title });
  }
  await c.query('update price_plans set status = $2, skipped = $3, done_at = now() where id = $1', [plan.id, status, JSON.stringify(skipped)]);
  return skipped;
}
export async function applyDuePlans(db) {
  const { rows } = await db.query(`select id from price_plans where status = 'waiting' and run_at <= now() order by run_at`);
  for (const { id } of rows) {
    await withTx(db, async (c) => {
      const plan = (await c.query(`select * from price_plans where id = $1 and status = 'waiting' for update skip locked`, [id])).rows[0];
      if (plan) await apply(c, plan, 'done');
    });
  }
}
export function priceLoop(db) {
  const run = () => applyDuePlans(db).catch((e) => console.error('Fiyat planı uygulanamadı:', e.message));
  run(); setInterval(run, 30_000);
}

export function mountPrices(app, db) {
  app.get('/api/price-plans', need('menu'), async (req, res) => res.json((await db.query(
    `select id, title, run_at, items, status, skipped, user_name, done_at from price_plans where status = 'waiting' or created_at > now() - interval '60 days' order by status = 'waiting' desc, run_at desc limit 20`)).rows));
  app.post('/api/price-plans/preview', need('menu'), async (req, res) => res.json({ items: await build(db, req.body) }));
  app.post('/api/price-plans', need('menu'), async (req, res) => {
    const at = req.body?.run_at ? new Date(req.body.run_at) : null;
    if (at && (Number.isNaN(at.getTime()) || at < Date.now() || at > Date.now() + 366 * 86400_000)) throw new HttpError(400, 'İleri bir tarih seçin');
    const b = req.body; const items = await build(db, b);
    const title = `${b.value > 0 ? 'Zam' : 'İndirim'} ${b.kind === 'amount' ? `${(Math.abs(b.value) / 100).toLocaleString('tr-TR')} TL` : `%${Math.abs(b.value).toLocaleString('tr-TR')}`}`;
    res.status(201).json(await withTx(db, async (c) => {
      const plan = (await c.query('insert into price_plans(title, run_at, items, user_id, user_name) values ($1, coalesce($2, now()), $3, $4, $5) returning *', [title, at, JSON.stringify(items), req.user.id, req.user.name])).rows[0];
      return { id: plan.id, count: items.length, skipped: at ? [] : await apply(c, plan, 'done') };
    }));
  });
  app.post('/api/price-plans/:id/:action', need('menu'), async (req, res) => {
    const undo = req.params.action === 'undo';
    if (!undo && req.params.action !== 'cancel') throw new HttpError(404, 'Bulunamadı');
    res.json(await withTx(db, async (c) => {
      const plan = (await c.query('select * from price_plans where id = $1 for update', [uuid(req.params.id)])).rows[0];
      if (!plan) throw new HttpError(404, 'Plan bulunamadı');
      if (plan.status !== (undo ? 'done' : 'waiting')) throw new HttpError(409, undo ? 'Bu değişiklik geri alınamaz' : 'Plan zaten uygulanmış');
      if (undo) return { skipped: await apply(c, { ...plan, items: plan.items.filter((i) => !plan.skipped.includes(i.name)), user_id: req.user.id, user_name: req.user.name }, 'undone', true) };
      await c.query(`update price_plans set status = 'cancelled', done_at = now() where id = $1`, [plan.id]); return { skipped: [] };
    }));
  });
}
