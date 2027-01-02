import { HttpError, withTx } from '../shared/util.js';
import { normalizePhone } from '../shared/incoming.js';
import { MAX_KURUS, uuid, int, text, audit, dayParam } from './lib.js';
import { loyaltyOf } from './sadakat.js';
import { openDrawer } from './printing.js';
import { need, authorize, ownerHere } from './auth.js';

// Geçerli hesap: bu şube ve ortak hesap açıksa öbür şubeler. strict=false son bilinen toplamı verir, harcamada kullanılmaz.
export const balanceOf = async (c, id, strict = true) => (await c.query('select * from customer_money($1, $2)', [id, strict])).rows[0];

export function phoneField(v, required = false) {
  const p = normalizePhone(v);
  if ((p || required) && !/^\d{10}$/.test(p)) throw new HttpError(400, 'Telefon 10 haneli olmalı (5xx xxx xx xx)');
  return p || null;
}
const VIEW = `select c.id, c.name, c.phone, c.note, c.credit_limit, c.active, c.card_no, to_char(c.birthday, 'YYYY-MM-DD') birthday,
  m.balance, m.points, m.credit_limit spend_limit, m.other_balance, m.other_points, m.stale,
  (select coalesce(json_agg(json_build_object('id', a.id, 'label', a.label, 'address', a.address) order by a.label), '[]') from customer_addresses a where a.customer_id = c.id and a.active) addresses
  from customers c cross join lateral customer_money(c.id) m`;

// KVKK silme talebi: satış tutarları kalır, kişiyi tanıtan her alan temizlenir.
export const eraseCustomer = (db, who, id) => withTx(db, async (c) => {
  const cust = (await c.query('select name, phone from customers where id = $1 for update', [id])).rows[0];
  if (!cust) throw new HttpError(404, 'Müşteri bulunamadı');
  if ((await balanceOf(c, id, false)).balance !== 0) throw new HttpError(409, 'Borcu veya kaporası olan müşteri silinemez');
  if ((await c.query(`select 1 from orders where customer_id = $1 and status = 'open'`, [id])).rowCount) throw new HttpError(409, 'Müşterinin açık adisyonu var');
  if ((await c.query(`select 1 from reservations where customer_id = $1 and status = 'booked'`, [id])).rowCount) throw new HttpError(409, 'Müşterinin bekleyen rezervasyonu var');
  await c.query(`update incoming_orders set name = '', phone = '', address = '', note = '' where phone = $2 and $2 <> '' or order_id in (select id from orders where customer_id = $1)`, [id, cust.phone ?? '']);
  await c.query(`update orders set customer_label = '', phone = '', address = '', delivery_note = '' where customer_id = $1`, [id]);
  await c.query(`update reservations set name = 'Silindi', phone = '', note = '', place = '' where customer_id = $1`, [id]);
  await c.query('update balance_links set customer_id = null where customer_id = $1', [id]);
  await c.query('delete from customer_addresses where customer_id = $1', [id]);
  await c.query('delete from customer_pool where customer_id = $1', [id]);
  await c.query(`delete from messages where title like 'Müşteri kaydı:%' and starts_with(body, $1 || ' için')`, [cust.name]);
  await c.query(`update customers set name = 'Silinen müşteri', phone = null, note = '', card_no = null, birthday = null, credit_limit = 0, active = false where id = $1`, [id]);
  await c.query('insert into customer_sync(customer_id, erased) values ($1, true) on conflict (customer_id) do update set erased = true, erase_wanted = false, base = null', [id]);
  await audit(c, who, 'customer_erase');
});

export function mountCustomers(app, db) {
  app.post('/api/customers/:id/deposit-refund', async (req, res) => {
    const id = uuid(req.params.id);
    const amount = int(req.body?.amount, 1, MAX_KURUS, 'tutar');
    const { method } = req.body;
    if (!['cash', 'card'].includes(method)) throw new HttpError(400, 'Geçersiz ödeme türü');
    const who = await authorize(db, req, 'refund');
    await withTx(db, async (c) => {
      if (!(await c.query('select 1 from customers where id = $1 for update', [id])).rowCount) throw new HttpError(404, 'Müşteri bulunamadı');
      if (amount > -(await balanceOf(c, id)).balance) throw new HttpError(409, 'Tutar kaporadan fazla');
      const shift = (await c.query('select id from cash_shifts where closed_at is null for share')).rows[0];
      if (!shift) throw new HttpError(409, 'Önce kasayı açın (Kasa ekranı)');
      await c.query(`insert into customer_ledger(customer_id, amount, method, shift_id, note, user_id) values ($1, $2, $3, $4, 'Kapora iadesi', $5)`, [id, amount, method, shift.id, who.user.id]);
      if (method === 'cash') await openDrawer(c, req.user);
      await audit(c, who, 'deposit_refund', null, { amount, method });
    });
    res.json({ ok: true });
  });

  app.get('/api/customers', need('customers'), async (req, res) => {
    const q = text(req.query.q, 60, 'arama', false);
    const digits = normalizePhone(q);
    const { rows } = await db.query(
      `${VIEW} where c.active and ($1 = '' or c.name ilike '%' || $2 || '%' or c.card_no = upper($1) or ($3 <> '' and c.phone like '%' || $3 || '%')) order by c.name limit 100`,
      [q, q.replace(/[\\%_]/g, '\\$&'), digits]);
    res.json(rows);
  });
  // Müşteri grupları: ziyaret sayısı, son ziyaret ve harcama üzerinden.
  app.get('/api/customers/groups/:kind', need('customers'), async (req, res) => {
    const days = int(Number(req.query.days ?? 30), 1, 730, 'gün');
    const rule = { lost: `last < now() - make_interval(days => $1) and visits >= 2`, fresh: `first > now() - make_interval(days => $1)`, loyal: `recent >= 4`, top: `spent > 0` }[req.params.kind];
    if (!rule) throw new HttpError(404, 'Grup bulunamadı');
    res.json((await db.query(`select * from (select c.id, c.name, c.phone, count(o.id)::int visits, min(o.closed_at) first, max(o.closed_at) last, count(o.id) filter (where o.closed_at > now() - make_interval(days => $1))::int recent,
        coalesce(sum(o.total) filter (where o.closed_at > now() - make_interval(days => $1)), 0)::float8 spent, coalesce(sum(o.total), 0)::float8 total
      from customers c join orders o on o.customer_id = c.id and o.status = 'paid' where c.active group by c.id) x where ${rule} order by ${{ lost: 'total desc', fresh: 'first desc', loyal: 'recent desc, spent desc', top: 'spent desc' }[req.params.kind]} limit 200`, [days])).rows);
  });
  app.get('/api/customers/:id', need('customers'), async (req, res) => {
    const id = uuid(req.params.id);
    const customer = (await db.query(`${VIEW} where c.id = $1`, [id])).rows[0];
    if (!customer) throw new HttpError(404, 'Müşteri bulunamadı');
    const [ledger, orders] = await Promise.all([
      db.query('select amount, method, note, created_at from customer_ledger where customer_id = $1 order by created_at desc limit 100', [id]),
      db.query(`select o.id, o.order_no::int, o.table_name, o.total, o.closed_at,
          (select string_agg(qty || ' × ' || product_name, ', ') from order_items where order_id = o.id and status <> 'void') items
        from orders o where o.customer_id = $1 and o.status = 'paid' order by o.closed_at desc limit 20`, [id]),
    ]);
    res.json({ ...customer, ...(await loyaltyOf(db, id)), ledger: ledger.rows, orders: orders.rows });
  });
  const save = async (req, id) => {
    const b = req.body ?? {};
    const f = [text(b.name, 60, 'ad'), phoneField(b.phone), text(b.note, 300, 'not', false), int(b.credit_limit ?? 0, 0, MAX_KURUS, 'veresiye sınırı'), b.active !== false,
      text(b.card_no, 40, 'kart numarası', false).toUpperCase() || null, b.birthday ? await dayParam(db, b.birthday) : null];
    const addresses = Array.isArray(b.addresses) ? b.addresses.slice(0, 10).map((a) => [text(a?.label || 'Adres', 30, 'adres adı'), text(a?.address, 300, 'adres')]) : [];
    return withTx(db, async (c) => {
      const old = id && (await c.query('select credit_limit from customers where id = $1 for update', [id])).rows[0];
      if (id && (!old || (await c.query('select 1 from customer_sync where customer_id = $1 and erased', [id])).rowCount)) throw new HttpError(404, 'Müşteri bulunamadı');
      // Veresiye sınırı parasal bir karardır; yalnızca cari yetkisi olan değiştirir.
      if (f[3] !== (old?.credit_limit ?? 0)) {
        if (!req.user.is_owner && req.user.permissions.account !== 'allow') throw new HttpError(403, 'Veresiye sınırını değiştirme yetkiniz yok');
        await audit(c, req, 'credit_limit', null, { from: old?.credit_limit ?? 0, to: f[3] });
      }
      const r = id
        ? await c.query('update customers set name = $1, phone = $2, note = $3, credit_limit = $4, active = $5, card_no = $6, birthday = $7 where id = $8 returning id', [...f, id])
        : await c.query('insert into customers(name, phone, note, credit_limit, active, card_no, birthday) values ($1, $2, $3, $4, $5, $6, $7) returning id', f);
      const cid = r.rows[0].id;
      await c.query('update customer_addresses set active = false where customer_id = $1', [cid]);
      for (const a of addresses) await c.query('insert into customer_addresses(customer_id, label, address) values ($1, $2, $3)', [cid, ...a]);
      return (await c.query(`${VIEW} where c.id = $1`, [cid])).rows[0];
    }).catch((e) => { throw e.code === '23505' ? new HttpError(409, /card/.test(e.constraint) ? 'Bu kart numarası başka müşteride kayıtlı' : 'Bu telefonla kayıtlı bir müşteri var') : e; });
  };
  app.post('/api/customers', need('customers'), async (req, res) => res.status(201).json(await save(req)));
  app.put('/api/customers/:id', need('customers'), async (req, res) => res.json(await save(req, uuid(req.params.id))));

  app.post('/api/customers/:id/erase', ownerHere, async (req, res) => { await eraseCustomer(db, req, uuid(req.params.id)); res.json({ ok: true }); });

  // Veresiye tahsilatı: nakitse açık kasaya işlenir.
  app.post('/api/customers/:id/collect', need('payment'), async (req, res) => {
    const id = uuid(req.params.id);
    const amount = int(req.body?.amount, 1, MAX_KURUS, 'tutar');
    const { method } = req.body;
    const deposit = req.body.deposit === true; // kapora: müşteri alacaklı kalır, hesapta "Veresiye" ile düşülür
    if (!['cash', 'card'].includes(method)) throw new HttpError(400, 'Geçersiz ödeme türü');
    await withTx(db, async (c) => {
      if (!(await c.query('select 1 from customers where id = $1 for update', [id])).rowCount) throw new HttpError(404, 'Müşteri bulunamadı');
      if (!deposit && amount > (await balanceOf(c, id)).balance) throw new HttpError(409, 'Tutar borçtan fazla');
      const shift = (await c.query('select id from cash_shifts where closed_at is null for share')).rows[0];
      if (!shift) throw new HttpError(409, 'Önce kasayı açın (Kasa ekranı)');
      await c.query(`insert into customer_ledger(customer_id, amount, method, shift_id, note, user_id) values ($1, $2, $3, $4, $6, $5)`, [id, -amount, method, shift.id, req.user.id, deposit ? 'Kapora' : 'Tahsilat']);
      if (method === 'cash') await openDrawer(c, req.user);
      await audit(c, req, deposit ? 'deposit' : 'account_collect', null, { amount, method });
    });
    res.json({ ok: true });
  });
}
