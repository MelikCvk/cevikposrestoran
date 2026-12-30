import { HttpError, withTx, BUSINESS_DAY_SQL } from '../shared/util.js';
import { uuid, text, audit } from './lib.js';
import { need } from './auth.js';

export const num = (v, min, label) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > 1e9) throw new HttpError(400, `Geçersiz ${label}`);
  return Math.round(v * 1000) / 1000;
};

// Mutfağa giden ürünlerin reçetesini stoktan düşer. Malzemeler hep aynı sırayla
// kilitlenir; iki masa aynı anda gönderilince kilitlenme olmaz.
export async function consumeStock(c, items, userId) {
  if (!items.length) return;
  // Kombo menünün seçilen parçaları kendi reçeteleriyle düşer. Tartılı ürünün reçetesi 1 kg içindir.
  items = items.flatMap((i) => [i.weight ? { ...i, factor: i.weight / 1000 } : i, ...i.options.filter((o) => o.product_id).map((o) => ({ product_id: o.product_id, qty: i.qty, options: [] }))]);
  const { rows } = await c.query('select * from recipe_items where product_id = any($1::uuid[])', [items.map((i) => i.product_id)]);
  if (!rows.length) return;
  // Barın içeceği bar deposundan düşebilir: depo, ürünün kategorisinden gelir.
  const depots = new Map((await c.query('select p.id, k.depot_id from products p join categories k on k.id = p.category_id where p.id = any($1::uuid[]) and k.depot_id is not null', [items.map((i) => i.product_id)])).rows.map((r) => [r.id, r.depot_id]));
  const use = new Map();
  for (const i of items) {
    const factor = i.options.reduce((a, o) => a * (o.factor ?? 1), i.factor ?? 1);
    for (const r of rows.filter((x) => x.product_id === i.product_id)) {
      const key = `${r.ingredient_id}|${r.product_id}`;
      use.set(key, (use.get(key) ?? 0) + Number(r.qty) * i.qty * factor);
    }
  }
  for (const key of [...use.keys()].sort()) {
    const [ingredient, product] = key.split('|');
    const qty = use.get(key).toFixed(3);
    const { avg_cost } = (await c.query('update ingredients set stock = stock - $2 where id = $1 returning avg_cost', [ingredient, qty])).rows[0];
    await c.query(`insert into stock_moves(ingredient_id, kind, qty, unit_cost, product_id, user_id, depot_id, business_day) values ($1, 'sale', -$2::numeric, $3, $4, $5, $6, ${BUSINESS_DAY_SQL})`,
      [ingredient, qty, avg_cost, product, userId, depots.get(product) ?? null]);
    if (depots.has(product)) await addDepot(c, depots.get(product), ingredient, `-${qty}`);
  }
}

const addDepot = (c, depot, ingredient, qty) => c.query('insert into depot_stock values ($1, $2, $3) on conflict (depot_id, ingredient_id) do update set qty = depot_stock.qty + excluded.qty', [depot, ingredient, qty]);
// Depodaki miktar; depot boşsa ana depo (toplamdan diğer depolar çıkar). Malzeme satırı önceden kilitlenmiş olmalı.
export const depotQty = async (c, id, depot = null) => (await c.query(depot ? 'select coalesce((select qty from depot_stock where ingredient_id = $1 and depot_id = $2), 0)::float q'
  : 'select (stock - coalesce((select sum(qty) from depot_stock where ingredient_id = $1), 0))::float q from ingredients where id = $1', depot ? [id, depot] : [id])).rows[0].q;

// Tek malzemenin stok hareketi. total verilirse (giriş) ağırlıklı ortalama maliyet güncellenir.
export async function moveStock(c, id, { kind, qty, total = null, note = '', user, depot = null }) {
  const i = (await c.query('select name, unit, stock::float s, avg_cost::float a from ingredients where id = $1 for update', [id])).rows[0];
  if (!i) throw new HttpError(404, 'Malzeme bulunamadı');
  const avg = total === null || qty <= 0 ? i.a : i.s > 0 ? (i.s * i.a + total) / (i.s + qty) : total / qty;
  const cost = total === null || qty <= 0 ? i.a : total / qty;
  await c.query('update ingredients set stock = stock + $2::numeric, avg_cost = $3 where id = $1', [id, qty.toFixed(3), avg.toFixed(4)]);
  await c.query(`insert into stock_moves(ingredient_id, kind, qty, unit_cost, note, user_id, depot_id, business_day) values ($1, $2, $3, $4, $5, $6, $7, ${BUSINESS_DAY_SQL})`, [id, kind, qty.toFixed(3), cost.toFixed(4), note.slice(0, 200), user, depot]);
  if (depot) await addDepot(c, depot, id, qty.toFixed(3));
  return { name: i.name, unit: i.unit, cost };
}

export function mountStock(app, db) {
  app.get('/api/stock', need('stock'), async (req, res) => {
    const [ingredients, recipes, products, moves] = await Promise.all([
      db.query('select id, name, unit, stock::float, min_stock::float, avg_cost::float, active, target_stock::float, batch_qty::float, supplier_id, barcode, pack_qty::float, (stock - coalesce((select sum(qty) from depot_stock where ingredient_id = ingredients.id), 0))::float main_stock from ingredients order by active desc, name'),
      db.query('select product_id, ingredient_id, qty::float from recipe_items'),
      db.query(`select p.id, p.name, p.price, p.vat_rate, coalesce((select sum(r.qty * i.avg_cost) from recipe_items r join ingredients i on i.id = r.ingredient_id where r.product_id = p.id), 0)::float cost
        from products p where p.active order by p.name`),
      db.query(`select m.created_at, m.kind, m.qty::float, m.unit_cost::float, m.note, i.name, i.unit, u.name user_name from stock_moves m
        join ingredients i on i.id = m.ingredient_id left join users u on u.id = m.user_id where m.kind <> 'sale' order by m.created_at desc limit 50`),
    ]);
    res.json({ ingredients: ingredients.rows, recipes: recipes.rows, products: products.rows, moves: moves.rows });
  });
  const fields = (b = {}) => {
    if (!['g', 'ml', 'adet'].includes(b.unit)) throw new HttpError(400, 'Geçersiz birim');
    return [text(b.name, 60, 'malzeme adı'), b.unit, num(b.min_stock ?? 0, 0, 'kritik seviye'), b.active !== false, text(b.barcode, 60, 'barkod', false) || null, num(b.pack_qty ?? 1, 0.001, 'koli miktarı')];
  };
  const taken = (e) => { throw e.code === '23505' ? new HttpError(409, 'Bu barkod başka malzemede kayıtlı') : e; };
  app.post('/api/ingredients', need('stock'), async (req, res) => res.status(201).json(
    (await db.query('insert into ingredients(name, unit, min_stock, active, barcode, pack_qty) values ($1, $2, $3, $4, $5, $6) returning id', fields(req.body)).catch(taken)).rows[0]));
  app.put('/api/ingredients/:id', need('stock'), async (req, res) => {
    const r = await db.query('update ingredients set name = $1, unit = $2, min_stock = $3, active = $4, barcode = $5, pack_qty = $6 where id = $7 returning id', [...fields(req.body), uuid(req.params.id)]).catch(taken);
    if (!r.rowCount) throw new HttpError(404, 'Malzeme bulunamadı');
    res.json(r.rows[0]);
  });
  app.put('/api/products/:id/recipe', need('stock'), async (req, res) => {
    const id = uuid(req.params.id);
    if (!Array.isArray(req.body?.items) || req.body.items.length > 50) throw new HttpError(400, 'Geçersiz reçete');
    const items = req.body.items.map((i) => [uuid(i?.ingredient_id), num(i.qty, 0.001, 'miktar')]);
    if (new Set(items.map((i) => i[0])).size !== items.length) throw new HttpError(400, 'Aynı malzeme iki kez yazılmış');
    await withTx(db, async (c) => {
      if (!(await c.query('select 1 from products where id = $1 for update', [id])).rowCount) throw new HttpError(404, 'Ürün bulunamadı');
      await c.query('delete from recipe_items where product_id = $1', [id]);
      for (const i of items) await c.query('insert into recipe_items values ($1, $2, $3)', [id, ...i]);
    });
    res.json({ ok: true });
  });
  // purchase: miktar + toplam tutar; waste: fire miktarı; count: sayımda bulunan miktar
  app.post('/api/ingredients/:id/moves', need('stock'), async (req, res) => {
    const id = uuid(req.params.id);
    const { kind } = req.body ?? {};
    if (!['purchase', 'waste', 'count'].includes(kind)) throw new HttpError(400, 'Geçersiz işlem');
    const qty = num(req.body.qty, kind === 'count' ? 0 : 0.001, 'miktar');
    const total = kind === 'purchase' ? num(req.body.total, 0, 'tutar') : 0;
    const note = text(req.body.note, 200, 'açıklama', kind === 'waste');
    await withTx(db, async (c) => {
      const i = (await c.query('select *, stock::float s, avg_cost::float a from ingredients where id = $1 for update', [id])).rows[0];
      if (!i) throw new HttpError(404, 'Malzeme bulunamadı');
      const delta = kind === 'purchase' ? qty : kind === 'waste' ? -qty : qty - await depotQty(c, id);
      const { cost } = await moveStock(c, id, { kind, qty: delta, total: kind === 'purchase' ? total : null, note, user: req.user.id });
      if (kind !== 'purchase') await audit(c, req, `stock_${kind}`, null, { name: i.name, qty: delta, unit: i.unit, amount: Math.round(delta * cost), reason: note });
    });
    res.status(201).json({ ok: true });
  });
}
