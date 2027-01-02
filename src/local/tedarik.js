// Tedarikçi, alış faturası, gider, üretim ve toplu sayım.
import { HttpError, withTx, BUSINESS_DAY_SQL } from '../shared/util.js';
import { MAX_KURUS, uuid, optUuid, int, text, audit, dayParam, getSettings } from './lib.js';
import { need } from './auth.js';
import { bankPayment, dropMoves } from './banka.js';
import { moveStock, depotQty, num } from './stock.js';
import { assertOpenDay, receiveOrder, saveCount } from './satinalma.js';

const METHODS = ['cash', 'card', 'bank'];
const method = (v) => { if (!METHODS.includes(v)) throw new HttpError(400, 'Geçersiz ödeme türü'); return v; };
// Nakit ödenen gider ve tedarikçi parası açık kasadan, havale ana banka hesabından çıkar.
export async function takeCash(c, how, amount, reason, userId, day, ref) {
  if (how === 'bank') return bankPayment(c, amount, reason, userId, day, ref);
  if (how !== 'cash') return;
  const s = (await c.query('select id from cash_shifts where closed_at is null for share')).rows[0];
  if (!s) throw new HttpError(409, 'Nakit ödeme için önce kasayı açın (Kasa ekranı)');
  await c.query(`insert into cash_movements(shift_id, kind, amount, reason, user_id) values ($1, 'out', $2, $3, $4)`, [s.id, amount, reason.slice(0, 200), userId]);
}

export function mountSupply(app, db) {
  app.get('/api/finance', need('finance'), async (req, res) => {
    const from = await dayParam(db, req.query.from); const to = await dayParam(db, req.query.to);
    const [suppliers, purchases, expenses, ingredients, depots] = await Promise.all([
      db.query(`select s.*, coalesce((select sum(amount) from supplier_ledger where supplier_id = s.id), 0)::float8 balance from suppliers s order by s.active desc, s.name`),
      db.query(`select p.id, p.kind, p.invoice_no, p.day::text, p.total, p.lines, p.note, s.name supplier from purchases p join suppliers s on s.id = p.supplier_id where p.day between $1 and $2 order by p.day desc, p.created_at desc limit 200`, [from, to]),
      db.query(`select id, category, amount, day::text, method, note from expenses where day between $1 and $2 order by day desc, created_at desc limit 500`, [from, to]),
      db.query('select id, name, unit from ingredients where active order by name'), db.query('select id, name from depots where active order by name')]);
    res.json({ from, to, closed_until: (await getSettings(db)).closed_until ?? null, depots: depots.rows, suppliers: suppliers.rows, purchases: purchases.rows, expenses: expenses.rows, ingredients: ingredients.rows });
  });
  const supplier = (b = {}) => [text(b.name, 80, 'tedarikçi adı'), text(b.phone, 30, 'telefon', false), text(b.tax_no, 20, 'vergi no', false), text(b.note, 300, 'not', false), b.active !== false];
  const taken = (e) => { throw e.code === '23505' ? new HttpError(409, 'Bu adla tedarikçi var') : e; };
  app.post('/api/suppliers', need('finance'), async (req, res) => {
    const opening = int(req.body?.opening ?? 0, 0, MAX_KURUS * 10, 'açılış borcu');
    res.status(201).json(await withTx(db, async (c) => {
      const s = (await c.query('insert into suppliers(name, phone, tax_no, note, active) values ($1, $2, $3, $4, $5) returning id', supplier(req.body))).rows[0];
      if (opening) await c.query(`insert into supplier_ledger(supplier_id, amount, day, note, user_id) values ($1, $2, ${BUSINESS_DAY_SQL}, 'Açılış borcu', $3)`, [s.id, opening, req.user.id]);
      return s;
    }).catch(taken));
  });
  app.put('/api/suppliers/:id', need('finance'), async (req, res) => {
    const r = await db.query('update suppliers set name = $1, phone = $2, tax_no = $3, note = $4, active = $5 where id = $6 returning id', [...supplier(req.body), uuid(req.params.id)]).catch(taken);
    if (!r.rowCount) throw new HttpError(404, 'Tedarikçi bulunamadı');
    res.json(r.rows[0]);
  });
  app.get('/api/suppliers/:id/ledger', need('finance'), async (req, res) => res.json((await db.query(
    `select l.day::text, l.amount, l.method, l.note, p.invoice_no from supplier_ledger l left join purchases p on p.id = l.purchase_id where l.supplier_id = $1 order by l.day desc, l.created_at desc limit 300`, [uuid(req.params.id)])).rows));
  const lockSupplier = async (c, id) => { const s = (await c.query('select * from suppliers where id = $1 for update', [id])).rows[0]; if (!s) throw new HttpError(404, 'Tedarikçi bulunamadı'); return s; };
  app.post('/api/suppliers/:id/payments', need('finance'), async (req, res) => {
    const id = uuid(req.params.id); const amount = int(req.body?.amount, 1, MAX_KURUS * 10, 'tutar'); const how = method(req.body.method); const note = text(req.body.note, 200, 'not', false);
    const day = await dayParam(db, req.body.day);
    await withTx(db, async (c) => {
      await assertOpenDay(c, day); const s = await lockSupplier(c, id);
      await takeCash(c, how, amount, `Tedarikçi: ${s.name}`, req.user.id, day);
      await c.query('insert into supplier_ledger(supplier_id, amount, day, method, note, user_id) values ($1, $2, $3, $4, $5, $6)', [id, -amount, day, how, note || 'Ödeme', req.user.id]);
      await audit(c, req, 'supplier_payment', null, { name: s.name, amount, method: how });
    });
    res.status(201).json({ ok: true });
  });

  // Alış faturası: stok girer, tedarikçiye borç yazılır; paid varsa aynı anda ödenir. return: stoktan çıkar, borcu azaltır.
  app.post('/api/purchases', need('finance'), async (req, res) => {
    const b = req.body ?? {}; const id = uuid(b.supplier_id); const kind = b.kind === 'return' ? 'return' : 'purchase';
    if (!Array.isArray(b.lines) || !b.lines.length || b.lines.length > 200) throw new HttpError(400, 'En az bir malzeme yazın');
    const lines = b.lines.map((l) => ({ ingredient_id: uuid(l?.ingredient_id), qty: num(l.qty, 0.001, 'miktar'), total: int(l.total, 0, MAX_KURUS, 'tutar') }));
    if (new Set(lines.map((l) => l.ingredient_id)).size !== lines.length) throw new HttpError(400, 'Aynı malzeme iki kez yazılmış');
    const total = lines.reduce((a, l) => a + l.total, 0); const paid = int(b.paid ?? 0, 0, total, 'ödenen'); const how = paid ? method(b.method) : null;
    const no = text(b.invoice_no, 40, 'fatura no', false); const day = await dayParam(db, b.day); const note = text(b.note, 300, 'not', false); const depot = optUuid(b.depot_id);
    res.status(201).json(await withTx(db, async (c) => {
      await assertOpenDay(c, day); const s = await lockSupplier(c, id);
      if (no && (await c.query('select 1 from purchases where supplier_id = $1 and invoice_no = $2 and kind = $3', [id, no, kind])).rowCount) throw new HttpError(409, 'Bu fatura zaten girilmiş');
      if (depot && !(await c.query('select 1 from depots where id = $1 and active for share', [depot])).rowCount) throw new HttpError(404, 'Depo bulunamadı');
      const named = [];
      for (const l of [...lines].sort((x, y) => (x.ingredient_id < y.ingredient_id ? -1 : 1))) {
        const i = await moveStock(c, l.ingredient_id, { kind: 'purchase', qty: kind === 'return' ? -l.qty : l.qty, total: kind === 'return' ? null : l.total, note: [s.name, no].filter(Boolean).join(', '), user: req.user.id, depot });
        named.push({ ...l, name: i.name, unit: i.unit });
      }
      const p = (await c.query('insert into purchases(supplier_id, kind, invoice_no, day, total, lines, note, user_id) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id', [id, kind, no, day, total, JSON.stringify(named), note, req.user.id])).rows[0];
      if (total) await c.query('insert into supplier_ledger(supplier_id, amount, day, purchase_id, note, user_id) values ($1, $2, $3, $4, $5, $6)', [id, kind === 'return' ? -total : total, day, p.id, kind === 'return' ? 'İade' : 'Alış faturası', req.user.id]);
      if (paid && kind === 'purchase') {
        await takeCash(c, how, paid, `Tedarikçi: ${s.name}`, req.user.id, day);
        await c.query(`insert into supplier_ledger(supplier_id, amount, day, method, purchase_id, note, user_id) values ($1, $2, $3, $4, $5, 'Ödeme', $6)`, [id, -paid, day, how, p.id, req.user.id]);
      }
      if (b.order_id && kind === 'purchase') await receiveOrder(c, uuid(b.order_id), id, p.id);
      await audit(c, req, `purchase_${kind}`, null, { name: s.name, amount: total, reason: no });
      return p;
    }));
  });

  app.post('/api/expenses', need('finance'), async (req, res) => {
    const b = req.body ?? {}; const f = [text(b.category, 40, 'gider türü'), int(b.amount, 1, MAX_KURUS * 10, 'tutar'), await dayParam(db, b.day), method(b.method), text(b.note, 200, 'not', false)];
    await withTx(db, async (c) => {
      await assertOpenDay(c, f[2]); const e = (await c.query('insert into expenses(category, amount, day, method, note, user_id) values ($1, $2, $3, $4, $5, $6) returning id', [...f, req.user.id])).rows[0];
      await takeCash(c, f[3], f[1], `Gider: ${f[0]}${f[4] ? `, ${f[4]}` : ''}`, req.user.id, f[2], e.id);
      await audit(c, req, 'expense', null, { amount: f[1], method: f[3], reason: f[0] });
    });
    res.status(201).json({ ok: true });
  });
  // Yanlış girilen gider silinir; nakitse para kasaya geri yazılır.
  app.delete('/api/expenses/:id', need('finance'), async (req, res) => {
    await withTx(db, async (c) => {
      const e = (await c.query('delete from expenses where id = $1 returning *, day::text as day_text', [uuid(req.params.id)])).rows[0];
      if (!e) throw new HttpError(404, 'Gider bulunamadı'); await assertOpenDay(c, e.day_text); await dropMoves(c, e.id);
      if (e.method === 'cash') {
        const s = (await c.query('select id from cash_shifts where closed_at is null for share')).rows[0];
        if (!s) throw new HttpError(409, 'Nakit gideri silmek için kasa açık olmalı');
        await c.query(`insert into cash_movements(shift_id, kind, amount, reason, user_id) values ($1, 'in', $2, $3, $4)`, [s.id, e.amount, `Gider silindi: ${e.category}`, req.user.id]);
      }
      await audit(c, req, 'expense_delete', null, { amount: e.amount, reason: e.category });
    });
    res.json({ ok: true });
  });

  // Basit kâr zarar: KDV hariç satış, malzeme, gider ve personel. Muhasebe kaydı değildir.
  app.get('/api/reports/profit', need('reports'), async (req, res) => {
    const from = await dayParam(db, req.query.from); const to = await dayParam(db, req.query.to); const q = (sql) => db.query(sql, [from, to]).then((r) => r.rows);
    const [[sale], [stock], expenses, [staff]] = await Promise.all([
      q(`select coalesce(sum(i.qty * i.unit_price * (1 - coalesce(o.discount_amount, 0)::numeric / nullif(o.subtotal, 0)) * 100 / (100 + i.vat_rate)), 0)::float8 net from order_items i join orders o on o.id = i.order_id
         where o.business_day between $1 and $2 and o.status = 'paid' and i.status = 'active' and o.subtotal > 0`),
      q(`select coalesce(-sum(qty * unit_cost) filter (where kind = 'sale'), 0)::float8 food, coalesce(-sum(qty * unit_cost) filter (where kind in ('waste', 'count')), 0)::float8 loss from stock_moves where business_day between $1 and $2`),
      q(`select category, sum(amount)::float8 total from expenses where day between $1 and $2 group by 1 order by total desc`),
      q(`select coalesce(sum(case when kind = 'deduction' then -amount else amount end), 0)::float8 total from staff_payments where day between $1 and $2`)]);
    const spent = expenses.reduce((a, e) => a + e.total, 0);
    res.json({ from, to, sales: sale.net, food: stock.food, loss: stock.loss, expenses, staff: staff.total, profit: sale.net - stock.food - stock.loss - spent - staff.total });
  });

  // Üretim ---------------------------------------------------------------------------
  app.get('/api/production', need('stock'), async (req, res) => res.json((await db.query('select ingredient_id, component_id, qty::float from ingredient_recipes')).rows));
  app.put('/api/ingredients/:id/recipe', need('stock'), async (req, res) => {
    const id = uuid(req.params.id); const batch = num(req.body?.batch_qty, 0.001, 'çıkan miktar');
    if (!Array.isArray(req.body.items) || req.body.items.length > 50) throw new HttpError(400, 'Geçersiz reçete');
    const items = req.body.items.map((i) => [uuid(i?.ingredient_id), num(i.qty, 0.001, 'miktar')]);
    if (items.some((i) => i[0] === id) || new Set(items.map((i) => i[0])).size !== items.length) throw new HttpError(400, 'Malzeme kendisiyle üretilemez ve iki kez yazılamaz');
    await withTx(db, async (c) => {
      if (!(await c.query('update ingredients set batch_qty = $2 where id = $1', [id, batch])).rowCount) throw new HttpError(404, 'Malzeme bulunamadı');
      await c.query('delete from ingredient_recipes where ingredient_id = $1', [id]);
      for (const i of items) await c.query('insert into ingredient_recipes values ($1, $2, $3)', [id, ...i]);
    });
    res.json({ ok: true });
  });
  // qty: gerçekten çıkan miktar; batches: kaç reçete yapıldığı. Fark, birim maliyete yansır.
  app.post('/api/ingredients/:id/produce', need('stock'), async (req, res) => {
    const id = uuid(req.params.id); const batches = num(req.body?.batches, 0.001, 'reçete sayısı'); const qty = num(req.body.qty, 0.001, 'çıkan miktar');
    res.status(201).json(await withTx(db, async (c) => {
      const parts = (await c.query('select component_id id, qty::float from ingredient_recipes where ingredient_id = $1', [id])).rows;
      if (!parts.length) throw new HttpError(409, 'Önce üretim reçetesini yazın');
      const name = (await c.query('select name from ingredients where id = $1', [id])).rows[0].name;
      // Kilit sırası: bütün malzemeler numara sırasıyla.
      await c.query('select 1 from ingredients where id = any($1::uuid[]) order by id for update', [[id, ...parts.map((p) => p.id)]]);
      let cost = 0;
      for (const p of parts) { const used = Math.round(p.qty * batches * 1000) / 1000; const i = await moveStock(c, p.id, { kind: 'production', qty: -used, note: `Üretim: ${name}`, user: req.user.id }); cost += used * i.cost; }
      await moveStock(c, id, { kind: 'production', qty, total: cost, note: 'Üretim', user: req.user.id });
      await audit(c, req, 'production', null, { name, qty, amount: Math.round(cost) });
      return { cost };
    }));
  });
  // Parçalama: karkastan pirzola, kuşbaşı ve kemik gibi. Maliyet, parçaların miktar × değer payına göre dağılır.
  app.post('/api/ingredients/:id/split', need('stock'), async (req, res) => {
    const id = uuid(req.params.id); const qty = num(req.body?.qty, 0.001, 'miktar');
    if (!Array.isArray(req.body.parts) || !req.body.parts.length || req.body.parts.length > 30) throw new HttpError(400, 'En az bir parça yazın');
    const parts = req.body.parts.map((p) => ({ id: uuid(p?.ingredient_id), qty: num(p.qty, 0.001, 'miktar'), value: num(p.value ?? 1, 0, 'değer payı') }));
    const weight = parts.reduce((a, p) => a + p.qty * p.value, 0);
    if (!weight || parts.some((p) => p.id === id) || new Set(parts.map((p) => p.id)).size !== parts.length) throw new HttpError(400, 'Parça listesi hatalı');
    await withTx(db, async (c) => {
      await c.query('select 1 from ingredients where id = any($1::uuid[]) order by id for update', [[id, ...parts.map((p) => p.id)]]);
      const from = await moveStock(c, id, { kind: 'production', qty: -qty, note: 'Parçalama', user: req.user.id });
      for (const p of parts) await moveStock(c, p.id, { kind: 'production', qty: p.qty, total: (qty * from.cost * p.qty * p.value) / weight, note: `Parçalama: ${from.name}`, user: req.user.id });
      await audit(c, req, 'split', null, { name: from.name, qty, unit: from.unit, amount: Math.round(qty * from.cost) });
    });
    res.status(201).json({ ok: true });
  });
  // Toplu sayım: yazılan bütün malzemeler tek işlemde düzeltilir.
  app.post('/api/stock/count', need('stock'), async (req, res) => {
    if (!Array.isArray(req.body?.items) || !req.body.items.length || req.body.items.length > 2000) throw new HttpError(400, 'Sayım listesi boş');
    const items = req.body.items.map((i) => ({ id: uuid(i?.ingredient_id), qty: num(i.qty, 0, 'miktar') })).sort((a, b) => (a.id < b.id ? -1 : 1));
    res.status(201).json(await withTx(db, async (c) => {
      let diff = 0; let changed = 0; const saved = [];
      for (const i of items) {
        const x = (await c.query('select name, unit, avg_cost::float8 cost from ingredients where id = $1 for update', [i.id])).rows[0]; if (!x) throw new HttpError(404, 'Malzeme bulunamadı');
        const old = { stock: await depotQty(c, i.id) }; // ana depo sayılır
        saved.push({ id: i.id, ...x, expected: old.stock, counted: i.qty }); if (Math.abs(i.qty - old.stock) < 0.0005) continue;
        const r = await moveStock(c, i.id, { kind: 'count', qty: i.qty - old.stock, note: 'Toplu sayım', user: req.user.id });
        diff += (i.qty - old.stock) * r.cost; changed++;
      }
      await saveCount(c, saved, Math.round(diff), req.user.id);
      await audit(c, req, 'stock_count', null, { name: `${items.length} malzeme`, amount: Math.round(diff) });
      return { changed, diff: Math.round(diff) };
    }));
  });
  app.put('/api/ingredients/:id/ordering', need('stock'), async (req, res) => {
    const r = await db.query('update ingredients set target_stock = $2, supplier_id = $3 where id = $1', [uuid(req.params.id), num(req.body?.target_stock ?? 0, 0, 'hedef stok'), optUuid(req.body.supplier_id)]);
    if (!r.rowCount) throw new HttpError(404, 'Malzeme bulunamadı');
    res.json({ ok: true });
  });
}
