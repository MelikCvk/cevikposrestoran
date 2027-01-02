// CRM: müşteri kartları firmada ortaktır. Kasalar değişikliklerini buraya yollar, buradakini kendi kopyalarına alır.
import express from 'express';
import { HttpError, withTx } from '../shared/util.js';
import { normalizePhone } from '../shared/incoming.js';
import { FIELDS, clean, same } from '../shared/musteri.js';

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const COLS = `c.id, c.name, c.phone, c.note, c.card_no, to_char(c.birthday, 'YYYY-MM-DD') birthday, c.active, c.addresses, c.erased`;
// Sürüm numaraları firma içinde sırayla kesinleşmeli; yoksa kasa aradaki değişikliği atlar.
const lock = (c, company) => c.query('select pg_advisory_xact_lock(727405, hashtext($1::text))', [company]);
const one = async (c, sql, args) => (await c.query(sql, args)).rows[0];
const taken = async (c, company, k, v, except = null) => !!v && !!(await one(c, `select 1 from customers where company_id = $1 and ${k === 'phone' ? 'phone' : 'card_no'} = $2 and id is distinct from $3::uuid`, [company, v, except]));
// Müşterinin, soran şube dışındaki şubelerdeki hesabı ve firmanın ortak hesap seçimi.
const SHARED = (cid, branch) => `(select json_build_object('balance', greatest(-2000000000, least(2000000000, coalesce(sum(b.balance), 0))), 'points', greatest(-2000000000, least(2000000000, coalesce(sum(b.points), 0))), 'credit_limit', coalesce(max(b.credit_limit), 0), 'share_points', k.share_points, 'share_credit', k.share_credit)
  from companies k left join (restaurants r join customer_branches b on b.restaurant_id = r.id and b.customer_id = ${cid} and r.id <> ${branch}) on r.company_id = k.id where k.id = $1 group by k.id)`;
const bump = (c, company, branch = null) => c.query(`update customers set rev = nextval('customer_rev') where company_id = $1 and not erased and exists (select 1 from customer_branches b where b.customer_id = id and ($2::uuid is null or b.restaurant_id = $2))`, [company, branch]);
// Şube firmadan ayrılınca kalan şubelerin ortak hesabı yeniden hesaplanır.
export const leaveCompany = async (c, company, branch) => { await lock(c, company); await bump(c, company, branch); };
const values = (r) => FIELDS.map((k) => (k === 'addresses' ? JSON.stringify(r[k]) : r[k]));
const insert = async (c, company, r) => one(c, `insert into customers as c (company_id, name, phone, note, card_no, birthday, active, addresses) values ($1, $2, $3, $4, $5, $6, $7, $8) returning ${COLS}`, [company, ...values(r)]);
const update = async (c, id, r) => one(c, `update customers c set name = $2, phone = $3, note = $4, card_no = $5, birthday = $6, active = $7, addresses = $8, rev = nextval('customer_rev') where id = $1 returning ${COLS}`, [id, ...values(r)]);
async function erase(c, company, cust) {
  // Değerlendirmeye yazılmış telefon da aynı kişiyi tanıtır.
  if (cust.phone) await c.query(`update feedback set contact = '' where restaurant_id in (select id from restaurants where company_id = $1) and right(regexp_replace(contact, '\\D', '', 'g'), 10) = $2`, [company, cust.phone]);
  await c.query(`update customers set name = 'Silinen müşteri', phone = null, note = '', card_no = null, birthday = null, active = false, addresses = '[]', erased = true, rev = nextval('customer_rev') where id = $1 and not erased`, [cust.id]);
}

// Kasanın tek müşterisini işler; kasa yalnız kendisinde değişen alanları yollar.
async function receive(c, branch, company, x) {
  await c.query('delete from customer_branches b using customers c where c.id = b.customer_id and b.restaurant_id = $1 and b.local_id = $2 and c.company_id <> $3', [branch, x.local_id, company]);
  const find = (where, v) => one(c, `select ${COLS} from customers c where c.company_id = $1 and ${where}`, [company, v].concat(where.includes('$3') ? [branch] : []));
  let cur = await find('c.id = (select customer_id from customer_branches where local_id = $2 and restaurant_id = $3)', x.local_id);
  if (!cur && x.central_id) { cur = UUID.test(x.central_id) ? await find('c.id = $2', x.central_id) : null; if (!cur) return { unknown: true }; }
  if (x.erased) { if (cur) await erase(c, company, cur); return { erased: true }; }
  if (cur?.erased) return { erased: true };
  const f = clean(x.fields); const conflicts = [];
  if (!cur) {
    const free = 'and not c.erased and not exists (select 1 from customer_branches b where b.customer_id = c.id and b.restaurant_id = $3)';
    const known = (f.phone && await find(`c.phone = $2 ${free}`, f.phone)) || (f.card_no && await find(`c.card_no = $2 ${free}`, f.card_no));
    if (known) {
      // Başka şubede kayıtlı aynı kişi: oradaki bilgi kalır, boşlar doldurulur, adresler birleşir.
      cur = known; const all = [...known.addresses, ...(f.addresses ?? []).filter((a) => !known.addresses.some((b) => b.address === a.address))];
      for (const k of ['name', 'phone', 'note', 'card_no', 'birthday']) if (known[k] && known[k] !== 'Müşteri') delete f[k];
      f.active = true; f.addresses = clean({ addresses: all }).addresses;
    }
  }
  for (const k of ['phone', 'card_no']) if (await taken(c, company, k, f[k], cur?.id)) { conflicts.push(k); delete f[k]; }
  if (!cur) cur = await insert(c, company, { name: 'Müşteri', phone: null, note: '', card_no: null, birthday: null, active: true, addresses: [], ...f });
  else if (Object.keys(f).some((k) => !same(f[k], cur[k]))) cur = await update(c, cur.id, { ...cur, ...f });
  const n = (v) => (Number.isInteger(v) && Math.abs(v) < 2_000_000_000 ? v : 0);
  await c.query('delete from customer_branches where restaurant_id = $1 and customer_id = $2 and local_id <> $3', [branch, cur.id, x.local_id]);
  const was = await one(c, 'select balance, points, credit_limit from customer_branches where restaurant_id = $1 and customer_id = $2', [branch, cur.id]) ?? { balance: 0, points: 0, credit_limit: 0 };
  await c.query(`insert into customer_branches(restaurant_id, local_id, customer_id, balance, points, credit_limit) values ($1, $2, $3, $4, $5, $6)
    on conflict (restaurant_id, local_id) do update set customer_id = excluded.customer_id, balance = excluded.balance, points = excluded.points, credit_limit = excluded.credit_limit, updated_at = now()`, [branch, x.local_id, cur.id, n(x.balance), n(x.points), n(x.credit_limit)]);
  const shared = (await one(c, `select ${SHARED('$2', '$3')} s`, [company, cur.id, branch])).s;
  // Hesap değiştiyse öbür şubeler yeni toplamı alsın.
  if ((shared.share_points && was.points !== n(x.points)) || (shared.share_credit && (was.balance !== n(x.balance) || was.credit_limit !== n(x.credit_limit)))) await c.query(`update customers set rev = nextval('customer_rev') where id = $1`, [cur.id]);
  return { record: { ...cur, shared }, conflicts };
}

export function mountCrmSync(sync, db) {
  const companyOf = async (c, req) => (await one(c, 'select company_id from restaurants where id = $1', [req.restaurant.id])).company_id;
  sync.post('/customers', async (req, res) => {
    const items = req.body?.items;
    if (!Array.isArray(items) || items.length > 200 || items.some((x) => !UUID.test(x?.local_id ?? ''))) throw new HttpError(400, 'Geçersiz müşteri listesi');
    res.json(await withTx(db, async (c) => {
      const company = await companyOf(c, req); await lock(c, company); const results = [];
      for (const x of items) results.push({ local_id: x.local_id, ...(await receive(c, req.restaurant.id, company, x)) });
      return { company, results };
    }));
  });
  // max, kasanın kaldığı yerden küçükse merkez yedekten dönmüştür; kasa baştan alır.
  sync.get('/customers', async (req, res) => {
    const since = Number(req.query.since ?? 0); if (!Number.isSafeInteger(since) || since < 0) throw new HttpError(400, 'Geçersiz sıra');
    const company = await companyOf(db, req);
    const { rows } = await db.query(`select ${COLS}, c.rev::float8 rev, coalesce(b.local_id, c.id) local_id, ${SHARED('c.id', '$2')} shared from customers c left join customer_branches b on b.customer_id = c.id and b.restaurant_id = $2 where c.company_id = $1 and c.rev > $3 order by c.rev limit 500`, [company, req.restaurant.id, since]);
    res.json({ company, max: (await one(db, 'select coalesce(max(rev), 0)::float8 m from customers where company_id = $1', [company])).m, customers: rows });
  });
}

// Ziyaret ve harcama, şubelerin gönderdiği kapanmış adisyonlardan hesaplanır.
const STATS = `select b.customer_id, count(o.id)::int visits, min(o.closed_at) first, max(o.closed_at) last, coalesce(sum(o.total), 0)::float8 total,
    count(o.id) filter (where o.closed_at > now() - make_interval(days => $2))::int recent, coalesce(sum(o.total) filter (where o.closed_at > now() - make_interval(days => $2)), 0)::float8 spent
  from customer_branches b join restaurants r on r.id = b.restaurant_id and r.company_id = $1 join orders o on o.restaurant_id = b.restaurant_id and o.customer_id = b.local_id and o.status = 'paid' group by b.customer_id`;
const MONEY = `select b.customer_id, sum(b.balance)::float8 balance, sum(b.points)::float8 points from customer_branches b join restaurants r on r.id = b.restaurant_id and r.company_id = $1 group by b.customer_id`;
const GROUPS = { all: ['true', 'lower(c.name), c.id'], lost: ['s.visits >= 2 and s.last < now() - make_interval(days => $2)', 's.total desc'], fresh: ['s.first > now() - make_interval(days => $2)', 's.first desc'],
  loyal: ['s.recent >= 4', 's.recent desc, s.spent desc'], top: ['s.spent > 0', 's.spent desc'], debt: ['m.balance > 0', 'm.balance desc'],
  birthday: [`to_char(c.birthday, 'MMDD') in (select to_char(d, 'MMDD') from generate_series((now() at time zone 'Europe/Istanbul')::date, (now() at time zone 'Europe/Istanbul')::date + 6, interval '1 day') d)`, 'c.name'] };

export function mountCrm(app, db) {
  const json = express.json({ limit: '50kb' });
  // Bütün firmaların müşterileri tek listede gösterilmez.
  const firm = (req) => { if (!req.company) throw new HttpError(400, 'Önce firma seçin'); return req.company; };
  const own = async (c, req) => { const r = UUID.test(req.params.id) && await one(c, `select ${COLS}, c.created_at from customers c where c.id = $1 and c.company_id = $2 and not c.erased`, [req.params.id, firm(req)]); if (!r) throw new HttpError(404, 'Müşteri bulunamadı'); return r; };
  app.get('/api/panel/crm', async (req, res) => {
    const company = firm(req); const q = String(req.query.q ?? '').trim().slice(0, 60); const days = Number(req.query.days ?? 30); const page = Number(req.query.page ?? 0); const group = GROUPS[req.query.group ?? 'all'];
    if (!group || !Number.isInteger(days) || days < 1 || days > 730 || !Number.isInteger(page) || page < 0 || page > 10_000) throw new HttpError(400, 'Geçersiz süzgeç');
    const { rows } = await db.query(`with s as (${STATS}), m as (${MONEY}) select c.id, c.name, c.phone, c.card_no, c.active, to_char(c.birthday, 'YYYY-MM-DD') birthday, coalesce(s.visits, 0) visits, s.last, coalesce(s.total, 0) total, coalesce(s.spent, 0) spent, coalesce(m.balance, 0) balance, coalesce(m.points, 0) points, count(*) over ()::int n
      from customers c left join s on s.customer_id = c.id left join m on m.customer_id = c.id where c.company_id = $1 and not c.erased and c.active and ($3 = '' or c.name ilike '%' || $4 || '%' or c.card_no = upper($3) or ($5 <> '' and c.phone like '%' || $5 || '%')) and ${group[0]} order by ${group[1]} limit 100 offset $6`,
    [company, days, q, q.replace(/[\\%_]/g, '\\$&'), normalizePhone(q), page * 100]);
    res.json({ total: rows[0]?.n ?? 0, customers: rows.map(({ n, ...r }) => r) });
  });
  // Ortak puan ve veresiye. Eski sürüm kasa öbür şubede harcananı bilmez, aynı puan iki kez harcanır; hepsi güncellenmeden açılmaz.
  const behind = async (company) => (await db.query('select name, app_version v from restaurants where company_id = $1 and active and app_version is not null order by name', [company])).rows.filter(({ v }) => { const [a, b] = v.split('.').map(Number); return !(a > 0 || b >= 19); }).map((r) => r.name);
  app.get('/api/panel/crm/share', async (req, res) => {
    const company = firm(req); const [k, old, rows] = await Promise.all([one(db, 'select share_points points, share_credit credit from companies where id = $1', [company]), behind(company),
      db.query('select r.name, coalesce(sum(b.balance), 0)::float8 balance, coalesce(sum(b.points), 0)::float8 points from restaurants r left join customer_branches b on b.restaurant_id = r.id where r.company_id = $1 and (r.active or b.customer_id is not null) group by r.id order by r.name', [company])]);
    res.json({ ...k, old, branches: rows.rows });
  });
  app.post('/api/panel/crm/share', json, async (req, res) => {
    const company = firm(req); const points = req.body?.points === true; const credit = req.body?.credit === true; const old = points || credit ? await behind(company) : [];
    if (old.length) throw new HttpError(409, `Önce bu şubelerin kasasını güncelleyin: ${old.join(', ')}`);
    await withTx(db, async (c) => { await lock(c, company); await c.query('update companies set share_points = $2, share_credit = $3 where id = $1', [company, points, credit]); await bump(c, company); });
    res.json({ ok: true });
  });
  app.get('/api/panel/crm/:id', async (req, res) => {
    const cust = await own(db, req); const args = [cust.id, req.company];
    const MINE = `from customer_branches b join restaurants r on r.id = b.restaurant_id and r.company_id = $2 join orders o on o.restaurant_id = b.restaurant_id and o.customer_id = b.local_id and o.status = 'paid'`;
    const [branches, orders, favorites, sum] = await Promise.all([
      db.query('select r.id, r.name, b.balance, b.points, b.credit_limit, b.updated_at from customer_branches b join restaurants r on r.id = b.restaurant_id where b.customer_id = $1 and r.company_id = $2 order by r.name', args),
      db.query(`select r.name branch, o.order_no::int, o.type, o.total, o.closed_at, (select string_agg(i.qty || ' × ' || i.product_name, ', ') from order_items i where i.restaurant_id = o.restaurant_id and i.order_id = o.id and i.status <> 'void') items ${MINE} where b.customer_id = $1 order by o.closed_at desc limit 20`, args),
      db.query(`select i.product_name name, sum(i.qty)::int qty ${MINE} join order_items i on i.restaurant_id = o.restaurant_id and i.order_id = o.id and i.status = 'active' where b.customer_id = $1 group by 1 order by 2 desc, 1 limit 5`, args),
      db.query(`select count(*)::int visits, coalesce(sum(o.total), 0)::float8 total, max(o.closed_at) last ${MINE} where b.customer_id = $1`, args)]);
    const share = await one(db, 'select share_points points, share_credit credit from companies where id = $1', [req.company]);
    res.json({ ...cust, ...sum.rows[0], share, branches: branches.rows, orders: orders.rows, favorites: favorites.rows });
  });
  const save = async (req, res) => {
    const b = req.body ?? {}; const company = firm(req); const phone = normalizePhone(b.phone);
    if (typeof b.name !== 'string' || !b.name.trim() || b.name.trim().length > 60) throw new HttpError(400, 'Ad yazın (en çok 60 harf)');
    if (phone && !/^\d{10}$/.test(phone)) throw new HttpError(400, 'Telefon 10 haneli olmalı (5xx xxx xx xx)');
    const f = clean(Object.fromEntries(FIELDS.map((k) => [k, b[k]])));
    if (b.birthday && !f.birthday) throw new HttpError(400, 'Geçersiz doğum günü');
    const r = await withTx(db, async (c) => {
      await lock(c, company); const old = req.params.id ? await own(c, req) : null;
      if (await taken(c, company, 'phone', f.phone, old?.id)) throw new HttpError(409, 'Bu telefonla kayıtlı bir müşteri var');
      if (await taken(c, company, 'card_no', f.card_no, old?.id)) throw new HttpError(409, 'Bu kart numarası başka müşteride kayıtlı');
      return old ? update(c, old.id, f) : insert(c, company, f);
    });
    res.status(req.params.id ? 200 : 201).json(r);
  };
  app.post('/api/panel/crm', json, save);
  app.put('/api/panel/crm/:id', json, save);
  // Veresiye sınırı şubenin parasıdır; şube merkeze yönetim izni verdiyse değişir.
  app.post('/api/panel/crm/:id/limit', json, async (req, res) => {
    const cust = await own(db, req); const { restaurant_id: branch, credit_limit: limit } = req.body ?? {};
    if (!Number.isInteger(limit) || limit < 0 || limit > 100_000_000) throw new HttpError(400, 'Geçersiz veresiye sınırı');
    const b = UUID.test(branch ?? '') && await one(db, 'select b.local_id from customer_branches b join restaurants r on r.id = b.restaurant_id where b.customer_id = $1 and b.restaurant_id = $2 and r.company_id = $3', [cust.id, branch, req.company]);
    if (!b) throw new HttpError(404, 'Müşterinin bu şubede kaydı yok');
    await db.query(`insert into commands(restaurant_id, type, payload) values ($1, 'customer_limit', $2)`, [branch, JSON.stringify({ customer_id: b.local_id, credit_limit: limit, title: 'Veresiye sınırı' })]);
    res.json({ ok: true });
  });
  // KVKK silme talebi: kart burada hemen, şubelerde bağlandıkça silinir. Satış tutarları kalır.
  app.post('/api/panel/crm/:id/erase', json, async (req, res) => {
    await withTx(db, async (c) => {
      await lock(c, firm(req)); const cust = await own(c, req);
      const open = await one(c, `select min(r.name) name from customer_branches b join restaurants r on r.id = b.restaurant_id join companies k on k.id = r.company_id where b.customer_id = $1 and k.id = $2 and b.balance <> 0
        having count(*) > 0 and (not bool_or(k.share_credit) or sum(b.balance) <> 0)`, [cust.id, req.company]);
      if (open) throw new HttpError(409, `Müşterinin ${open.name} şubesinde borcu veya kaporası var. Önce hesabı kapatın.`);
      await erase(c, req.company, cust);
    });
    res.json({ ok: true });
  });
}
