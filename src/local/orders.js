import { HttpError, withTx, BUSINESS_DAY_SQL } from '../shared/util.js';
import { MAX_KURUS, uuid, int, text, audit, getSettings } from './lib.js';
import { authorize, need } from './auth.js';
import { queueKitchen, queuePrint, receipt } from './printing.js';

const totals = async (c, id) => (await c.query('select * from order_totals($1)', [id])).rows[0];

export async function orderView(c, id) {
  const order = (await c.query(
    `select o.id, o.order_no::int, o.type, o.table_id, o.table_name, o.status, o.opened_at, o.discount_kind, o.discount_value, o.discount_reason,
       u.name opened_by from orders o left join users u on u.id = o.opened_by where o.id = $1`, [id])).rows[0];
  if (!order) throw new HttpError(404, 'Adisyon bulunamadı');
  const items = (await c.query(
    `select id, product_id, product_name, unit_price, qty, note, options, status, void_reason, kitchen_status
     from order_items where order_id = $1 order by created_at, id`, [id])).rows;
  const payments = (await c.query(
    `select p.id, p.method, p.amount, p.refund_of, p.created_at, exists(select 1 from payments r where r.refund_of = p.id) refunded
     from payments p where p.order_id = $1 order by p.created_at`, [id])).rows;
  return { ...order, items, payments, ...(await totals(c, id)) };
}

// Adisyonu kilitler; iki cihaz aynı anda ödeme alıp iptal yapamaz.
async function lockOpenOrder(c, id) {
  const { rows } = await c.query('select *, order_no::int from orders where id = $1 for update', [id]);
  if (!rows[0]) throw new HttpError(404, 'Adisyon bulunamadı');
  if (rows[0].status !== 'open') throw new HttpError(409, 'Bu adisyon kapatılmış');
  return rows[0];
}

async function sendToKitchen(c, order, user) {
  const { rows } = await c.query(
    `update order_items set kitchen_status = 'sent', sent_at = now()
     where order_id = $1 and status in ('active', 'comp') and kitchen_status = 'new'
     returning product_id, product_name, qty, note, options`, [order.id]);
  await queueKitchen(c, { title: 'SİPARİŞ', order, items: rows, user: user.name, settings: await getSettings(c) });
}

async function closeOrder(c, order, status, user) {
  if (status === 'paid') await sendToKitchen(c, order, user); // gönderilmesi unutulan ürünler
  const t = await totals(c, order.id);
  await c.query(
    `update orders set status = $2, closed_at = now(), closed_by = $3, business_day = ${BUSINESS_DAY_SQL},
       subtotal = $4, discount_amount = $5, total = $6 where id = $1`,
    [order.id, status, user.id, t.subtotal, t.discount, t.total]);
}
// Borç bittiyse adisyonu kapatır; ürün kalmadıysa iptal eder.
async function settle(c, order, user) {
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
    if (group.required && !picks.length) throw new HttpError(400, `${group.name} seçin`);
    picks.forEach((i) => chosen.push(group.choices[i]));
  });
  if (chosen.length !== selected.length) throw new HttpError(400, 'Menü değişmiş, tekrar seçin');
  return chosen.map(({ name, price }) => ({ name, price }));
}

async function addItem(c, orderId, body, user) {
  const productId = uuid(body?.product_id);
  const qty = int(body.qty ?? 1, 1, 999, 'adet');
  const note = text(body.note, 200, 'not', false);
  const product = (await c.query('select * from products where id = $1 and active', [productId])).rows[0];
  if (!product) throw new HttpError(404, 'Ürün satışta değil');
  const options = resolveOptions(product, body.options);
  const price = product.price + options.reduce((a, o) => a + o.price, 0);
  // Aynı ürün henüz mutfağa gitmediyse adedi artır.
  const merged = await c.query(
    `update order_items set qty = qty + $1 where id = (
       select id from order_items where order_id = $2 and product_id = $3 and unit_price = $4 and note = $5 and options = $6::jsonb
         and status = 'active' and kitchen_status = 'new' limit 1)`,
    [qty, orderId, productId, price, note, JSON.stringify(options)]);
  if (!merged.rowCount) {
    await c.query(
      `insert into order_items(order_id, product_id, product_name, unit_price, vat_rate, qty, note, options, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [orderId, productId, product.name, price, product.vat_rate, qty, note, JSON.stringify(options), user.id]);
  }
  if ((await totals(c, orderId)).subtotal > MAX_KURUS) throw new HttpError(400, 'Adisyon tutarı çok yüksek');
}

// Ürünün tamamını veya bir kısmını iptal/ikram yapar; kısmıysa satırı böler.
async function markItem(c, item, qty, status, reason) {
  if (qty === item.qty) return c.query('update order_items set status = $2, void_reason = $3 where id = $1', [item.id, status, reason || null]);
  await c.query('update order_items set qty = qty - $2 where id = $1', [item.id, qty]);
  return c.query(
    `insert into order_items(order_id, product_id, product_name, unit_price, vat_rate, qty, note, options, status, void_reason, kitchen_status, created_at, sent_at, created_by)
     select order_id, product_id, product_name, unit_price, vat_rate, $2, note, options, $3, $4, kitchen_status, created_at, sent_at, created_by
     from order_items where id = $1`, [item.id, qty, status, reason || null]);
}

// Kasa açıksa kaydını kilitler: ödeme işlenirken kasa kapanamaz.
async function currentShift(c) {
  const shift = (await c.query('select id from cash_shifts where closed_at is null for share')).rows[0];
  if (!shift && (await getSettings(c)).require_shift) throw new HttpError(409, 'Önce kasayı açın (Kasa ekranı)');
  return shift?.id ?? null;
}
const insertPayment = (c, p) => c.query(
  `insert into payments(id, order_id, method, amount, business_day, shift_id, created_by, refund_of, reason)
   values (coalesce($1, gen_random_uuid()), $2, $3, $4, ${BUSINESS_DAY_SQL}, $5, $6, $7, $8)`,
  [p.id, p.order_id, p.method, p.amount, p.shift_id, p.user.id, p.refund_of, p.reason]);

export function mountOrders(app, db) {
  app.get('/api/tables', async (req, res) => {
    const [tables, takeaway] = await Promise.all([
      db.query(`select t.id, t.area, t.name, o.id order_id, o.opened_at, coalesce(x.total - x.paid, 0) due
        from dining_tables t left join orders o on o.table_id = t.id and o.status = 'open'
        left join lateral order_totals(o.id) x on true where t.active or o.id is not null order by t.sort, t.name`),
      db.query(`select o.id order_id, o.table_name name, o.order_no::int, x.total - x.paid due
        from orders o, lateral order_totals(o.id) x where o.status = 'open' and o.type = 'takeaway' order by o.opened_at`),
    ]);
    res.json({ tables: tables.rows, takeaway: takeaway.rows });
  });
  app.get('/api/tables/:id/order', async (req, res) => {
    const { rows } = await db.query(`select id from orders where table_id = $1 and status = 'open'`, [uuid(req.params.id)]);
    res.json(rows[0] ? await orderView(db, rows[0].id) : null);
  });
  app.get('/api/orders/closed', need('payment'), async (req, res) => {
    const { rows } = await db.query(
      `select o.id, o.order_no::int, o.table_name, o.status, o.total, o.closed_at,
         (select coalesce(json_agg(json_build_object('id', p.id, 'method', p.method, 'amount', p.amount, 'refund_of', p.refund_of,
            'refunded', exists(select 1 from payments r where r.refund_of = p.id)) order by p.created_at), '[]') from payments p where p.order_id = o.id) payments
       from orders o where o.business_day = ${BUSINESS_DAY_SQL} and o.status in ('paid', 'refunded') order by o.closed_at desc`);
    res.json(rows);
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
    const label = text(req.body?.label, 40, 'müşteri adı', false);
    res.status(201).json(await withTx(db, async (c) => {
      const { id } = (await c.query(`insert into orders(type, table_name, opened_by) values ('takeaway', $1, $2) returning id`,
        [label ? `Gel-al: ${label}` : 'Gel-al', req.user.id])).rows[0];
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

  const findItem = async (id) => {
    const item = (await db.query('select * from order_items where id = $1', [uuid(id)])).rows[0];
    if (!item) throw new HttpError(404, 'Ürün bulunamadı');
    return item;
  };
  app.post('/api/items/:id/note', need('order'), async (req, res) => {
    const seen = await findItem(req.params.id);
    const note = text(req.body?.note, 200, 'not', false);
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
        const order = await lockOpenOrder(c, seen.order_id);
        const item = (await c.query('select * from order_items where id = $1 for update', [seen.id])).rows[0];
        const allowed = kind === 'comp' ? ['active'] : ['active', 'comp'];
        if (!allowed.includes(item.status) || qty > item.qty || item.order_id !== order.id || (item.kitchen_status === 'new') !== isNew) {
          throw new HttpError(409, 'Adisyon değişmiş, tekrar deneyin');
        }
        await markItem(c, item, qty, kind, reason);
        await assertNotBelowPaid(c, order.id);
        if (kind === 'comp' || !isNew) {
          await audit(c, who, `item_${kind}`, order.id, { table: order.table_name, product: item.product_name, qty, amount: qty * item.unit_price, reason });
        }
        if (kind === 'void' && item.kitchen_status === 'sent') {
          await queueKitchen(c, { title: 'İPTAL', order, items: [{ ...item, qty }], user: who.user.name, settings: await getSettings(c) });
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
      await c.query('update orders set discount_kind = $2, discount_value = $3, discount_reason = $4 where id = $1',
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
    const who = await authorize(db, req, 'table_move');
    res.json(await withTx(db, async (c) => {
      const table = (await c.query('select * from dining_tables where id = $1 and active for update', [target])).rows[0];
      if (!table) throw new HttpError(404, 'Masa bulunamadı');
      const locked = (await c.query(
        `select *, order_no::int from orders where status = 'open' and (id = $1 or table_id = $2) order by id for update`, [id, target])).rows;
      const source = locked.find((o) => o.id === id);
      const other = locked.find((o) => o.id !== id);
      if (!source) throw new HttpError(409, 'Bu adisyon kapatılmış');
      if (source.table_id === target) throw new HttpError(400, 'Adisyon zaten bu masada');
      const name = `${table.area} ${table.name}`;
      const detail = { from: source.table_name, to: name };
      if (!other) {
        await c.query(`update orders set table_id = $2, table_name = $3, type = 'table' where id = $1`, [id, target, name]);
        await audit(c, who, 'table_move', id, detail);
        return orderView(c, id);
      }
      if (source.discount_kind) throw new HttpError(409, 'Birleştirmeden önce bu adisyonun indirimini kaldırın');
      await c.query('update order_items set order_id = $2 where order_id = $1', [id, other.id]);
      await c.query('update payments set order_id = $2 where order_id = $1', [id, other.id]);
      await closeOrder(c, source, 'merged', who.user);
      await audit(c, who, 'table_merge', other.id, detail);
      return orderView(c, other.id);
    }));
  });

  // Ödeme kimliğini ekran üretir: çift tıklama veya tekrar deneme ikinci ödeme oluşturmaz.
  app.post('/api/orders/:id/payments', need('payment'), async (req, res) => {
    const orderId = uuid(req.params.id);
    const id = uuid(req.body?.id);
    const amount = int(req.body.amount, 1, MAX_KURUS, 'tutar');
    const { method } = req.body;
    if (!['cash', 'card'].includes(method)) throw new HttpError(400, 'Geçersiz ödeme türü');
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
      const { total, paid } = await totals(c, orderId);
      if (amount > total - paid) throw new HttpError(409, 'Tutar kalan borçtan fazla');
      await insertPayment(c, { id, order_id: orderId, method, amount, shift_id: await currentShift(c), user: req.user });
      await settle(c, order, req.user);
      return orderView(c, orderId);
    }));
  });
  // Tamamı ikram veya indirim olan hesap ödeme almadan kapatılır.
  app.post('/api/orders/:id/close', need('payment'), async (req, res) => {
    const id = uuid(req.params.id);
    res.json(await withTx(db, async (c) => {
      const order = await lockOpenOrder(c, id);
      const { total, paid } = await totals(c, id);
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
      const base = { order_id: order.id, shift_id: await currentShift(c), user: who.user, reason };
      await insertPayment(c, { ...base, method: p.method, amount: -p.amount, refund_of: id });
      if (method) await insertPayment(c, { ...base, method, amount: p.amount });
      if (order.status === 'paid' && (await totals(c, order.id)).paid === 0) await c.query(`update orders set status = 'refunded' where id = $1`, [order.id]);
      await audit(c, who, method ? 'payment_method' : 'refund', order.id, { table: order.table_name, amount: p.amount, from: p.method, to: method, reason });
      return orderView(c, order.id);
    }));
  });

  // Hesap fişi: tanımlı yazıcı varsa oraya, yoksa tarayıcıdan yazdırılmak üzere ekrana döner.
  app.post('/api/orders/:id/receipt', async (req, res) => {
    const order = await orderView(db, uuid(req.params.id));
    const settings = await getSettings(db);
    const lines = receipt({ settings, order });
    const printer = settings.receipt_printer_id
      && (await db.query('select id from printers where id = $1 and active', [settings.receipt_printer_id])).rows[0];
    if (printer) await queuePrint(db, printer.id, `Hesap ${order.table_name}`, lines);
    res.json({ queued: !!printer, lines });
  });

  app.get('/api/kitchen', async (req, res) => {
    const { rows } = await db.query(
      `select i.id, i.product_name, i.qty, i.note, i.options, i.sent_at, o.id order_id, o.order_no::int, o.table_name
       from order_items i join orders o on o.id = i.order_id
       where i.status in ('active', 'comp') and i.kitchen_status = 'sent' order by i.sent_at, i.created_at`);
    res.json(rows);
  });
  app.post('/api/kitchen/:id/ready', async (req, res) => {
    await db.query(`update order_items set kitchen_status = 'ready' where id = $1 and kitchen_status = 'sent'`, [uuid(req.params.id)]);
    res.json({ ok: true });
  });
}
