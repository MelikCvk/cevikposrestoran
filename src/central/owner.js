import express from 'express';
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { dailyBrief } from './karne.js';
import { HttpError, withTx, BUSINESS_DAY_SQL } from '../shared/util.js';
import { ownerBranches, sendReport } from './rapor.js';
import { rateLimit } from '../shared/incoming.js';

const scrypt = promisify(scryptCb);
const sha = (s) => createHash('sha256').update(s).digest('hex');
const COOKIE = 'patron';
const DAYS = 30;
const page = fileURLToPath(new URL('./patron', import.meta.url));
const makeHash = async (password) => { const salt = randomBytes(16); return `${salt.toString('hex')}:${(await scrypt(password, salt, 32)).toString('hex')}`; };
// Kullanıcı yoksa da aynı süre harcanır; hangi adların kayıtlı olduğu anlaşılmaz.
const DUMMY = `${'00'.repeat(16)}:${'00'.repeat(32)}`;

// Restoran sahibinin telefondan baktığı sayfa: /patron/
export function mountOwner(app, db) {
  app.use('/patron', express.static(page));
  const api = express.Router();
  api.use(express.json({ limit: '10kb' }));
  const cookie = (req, value, maxAge) => `${COOKIE}=${value}; Path=/api/patron; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${req.secure ? '; Secure' : ''}`;
  const tokenOf = (req) => new RegExp(`(?:^|; )${COOKIE}=([\\w-]+)`).exec(req.get('cookie') ?? '')?.[1];
  const byIp = rateLimit(20, 15 * 60_000, true);
  const byName = rateLimit(10, 15 * 60_000, true);

  api.post('/login', byIp, async (req, res) => {
    const username = String(req.body?.username ?? '').trim().toLowerCase().slice(0, 40);
    const password = String(req.body?.password ?? '').slice(0, 200);
    byName.check(username);
    // Hak, kontrolden önce düşülür: paralel denemeler sınırı aşamaz.
    byIp.hit(req.ip); byName.hit(username);
    const o = (await db.query('select id, name, password_hash from owners where username = $1 and active', [username])).rows[0];
    const [salt, hash] = (o?.password_hash ?? DUMMY).split(':').map((x) => Buffer.from(x, 'hex'));
    if (!timingSafeEqual(await scrypt(password, salt, 32), hash) || !o) throw new HttpError(403, 'Kullanıcı adı veya şifre hatalı');
    const token = randomBytes(32).toString('base64url');
    await db.query('delete from owner_sessions where expires_at < now()');
    await db.query(`insert into owner_sessions values ($1, $2, now() + interval '${DAYS} days')`, [sha(token), o.id]);
    res.set('set-cookie', cookie(req, token, DAYS * 86400)).json({ name: o.name });
  });
  api.use(async (req, res, next) => {
    const token = tokenOf(req);
    req.owner = token && (await db.query(`select o.id, o.name from owner_sessions s join owners o on o.id = s.owner_id where s.token_hash = $1 and s.expires_at > now() and o.active`, [sha(token)])).rows[0];
    if (!req.owner) throw new HttpError(401, 'Giriş yapın');
    next();
  });
  api.post('/logout', async (req, res) => {
    await db.query('delete from owner_sessions where token_hash = $1', [sha(tokenOf(req))]);
    res.set('set-cookie', cookie(req, '', 0)).json({ ok: true });
  });
  api.get('/report', async (req, res) => sendReport(db, req, res, await ownerBranches(db, req.owner.id)));
  api.get('/summary', async (req, res) => {
    const today = (await db.query(`select ${BUSINESS_DAY_SQL}::text d`)).rows[0].d;
    const day = req.query.day || today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw new HttpError(400, 'Geçersiz tarih');
    const mine = (await db.query('select r.id, r.name, r.last_seen_at, coalesce(r.last_seen_at < now() - interval \'15 minutes\', true) stale from restaurants r join owner_branches x on x.restaurant_id = r.id where x.owner_id = $1 and r.active order by r.name', [req.owner.id])).rows;
    const ids = mine.map((r) => r.id);
    if (req.query.branch && !ids.includes(req.query.branch)) throw new HttpError(404, 'Şube bulunamadı');
    const scope = req.query.branch ? [req.query.branch] : ids;
    const q = async (sql, args = [scope, day]) => (await db.query(sql, args)).rows;
    const ACTIVE = `i.status = 'active'`;
    const [branches, days, products, methods, events, staff, open] = await Promise.all([
      q(`select restaurant_id id, sum(amount)::float8 total from payments where restaurant_id = any($1::uuid[]) and business_day = $2 group by 1`, [ids, day]),
      q(`select d::date::text as day, coalesce(sum(p.amount), 0)::float8 total from generate_series($2::date - 29, $2::date, interval '1 day') d
         left join payments p on p.business_day = d::date and p.restaurant_id = any($1::uuid[]) group by 1 order by 1`),
      q(`select i.product_name name, sum(i.qty)::float8 qty, sum(i.qty * i.unit_price)::float8 total from order_items i join orders o on o.restaurant_id = i.restaurant_id and o.id = i.order_id
         where o.restaurant_id = any($1::uuid[]) and o.business_day = $2 and o.status = 'paid' and ${ACTIVE} group by 1 order by total desc limit 10`),
      q(`select method, sum(amount)::float8 total from payments where restaurant_id = any($1::uuid[]) and business_day = $2 group by 1 having sum(amount) <> 0 order by total desc`),
      q(`select a.at, a.action, a.user_name, a.approver_name, a.detail, r.name branch from audit_log a join restaurants r on r.id = a.restaurant_id
         where a.restaurant_id = any($1::uuid[]) and a.business_day = $2 and a.action in ('item_void', 'item_comp', 'discount', 'refund', 'price_change', 'item_price') order by a.at desc limit 30`),
      q(`select u.name, sum(i.qty * i.unit_price)::float8 total from order_items i join orders o on o.restaurant_id = i.restaurant_id and o.id = i.order_id join users u on u.restaurant_id = i.restaurant_id and u.id = i.created_by
         where o.restaurant_id = any($1::uuid[]) and o.business_day = $2 and o.status = 'paid' and ${ACTIVE} group by u.id, u.name order by total desc limit 10`),
      q(`select count(distinct o.id)::int n, coalesce(sum(i.qty * i.unit_price), 0)::float8 total from orders o join order_items i on i.restaurant_id = o.restaurant_id and i.order_id = o.id and ${ACTIVE}
         where o.restaurant_id = any($1::uuid[]) and o.status = 'open'`, [scope]),
    ]);
    const feedback = await q(`select f.score, f.comment, f.created_at, r.name branch from feedback f join restaurants r on r.id = f.restaurant_id where f.restaurant_id = any($1::uuid[]) and f.created_at > now() - interval '30 days' order by f.created_at desc limit 20`, [scope]);
    const total = days.at(-1).total; const lastWeek = days.at(-8).total;
    const count = (await q(`select count(*)::int n from orders where restaurant_id = any($1::uuid[]) and business_day = $2 and status = 'paid'`))[0].n;
    res.json({ name: req.owner.name, brief: day === today ? await dailyBrief(db, scope, today) : null, day, today, total, last_week: lastWeek, orders: count, open: open[0], days, products, methods, events, staff, feedback,
      branches: mine.map((r) => ({ ...r, total: branches.find((b) => b.id === r.id)?.total ?? 0 })) });
  });
  app.use('/api/patron', api);
}

// Merkez panelindeki abonelik ve patron hesabı uçları (panel şifresinin arkasında).
export function mountOwnerAdmin(app, db) {
  const json = express.json({ limit: '50kb' });
  const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  const id = (v) => { if (!UUID.test(v ?? '')) throw new HttpError(400, 'Geçersiz kayıt'); return v; };
  const str = (v, max, required = true) => { const s = typeof v === 'string' ? v.trim() : ''; if ((required && !s) || s.length > max) throw new HttpError(400, 'Eksik veya hatalı bilgi'); return s; };
  const num = (v, min, max) => { if (!Number.isInteger(v) || v < min || v > max) throw new HttpError(400, 'Tutar veya süre hatalı'); return v; };

  app.get('/api/panel/owners', async (req, res) => res.json((await db.query(`select o.id, o.username, o.name, o.active, array(select restaurant_id from owner_restaurants where owner_id = o.id) restaurant_ids, array(select company_id from owner_companies where owner_id = o.id) company_ids
    from owners o where $1::uuid is null or exists (select 1 from owner_companies x where x.owner_id = o.id and x.company_id = $1) or exists (select 1 from owner_branches x join restaurants r on r.id = x.restaurant_id where x.owner_id = o.id and r.company_id = $1) order by o.active desc, o.name`, [req.company])).rows));
  const link = async (c, owner, { ids, companies }) => {
    await c.query('delete from owner_companies where owner_id = $1', [owner]);
    await c.query('insert into owner_companies select $1, id from companies where id = any($2::uuid[])', [owner, companies]);
    await c.query('delete from owner_restaurants where owner_id = $1', [owner]);
    await c.query('insert into owner_restaurants select $1, id from restaurants where id = any($2::uuid[])', [owner, ids]);
  };
  const branches = (b) => { const list = (v) => (Array.isArray(v) ? v.map(id) : []); const r = { ids: list(b?.restaurant_ids), companies: list(b?.company_ids) }; if (!r.ids.length && !r.companies.length) throw new HttpError(400, 'Firma veya şube seçin'); return r; };
  app.post('/api/panel/owners', json, async (req, res) => {
    const username = str(req.body?.username, 40).toLowerCase();
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw new HttpError(400, 'Kullanıcı adı en az 3 karakter olmalı; harf (Türkçe karaktersiz), rakam, nokta ve tire kullanın');
    const ids = branches(req.body); const name = str(req.body.name, 60);
    const password = randomBytes(9).toString('base64url');
    const hash = await makeHash(password);
    await withTx(db, async (c) => {
      const o = (await c.query('insert into owners(username, name, password_hash) values ($1, $2, $3) on conflict (username) do nothing returning id', [username, name, hash])).rows[0];
      if (!o) throw new HttpError(409, 'Bu kullanıcı adı alınmış');
      await link(c, o.id, ids);
    });
    res.status(201).json({ password });
  });
  app.put('/api/panel/owners/:id', json, async (req, res) => {
    const ids = branches(req.body);
    await withTx(db, async (c) => {
      const r = await c.query('update owners set name = $2, active = $3 where id = $1', [id(req.params.id), str(req.body.name, 60), req.body.active !== false]);
      if (!r.rowCount) throw new HttpError(404, 'Patron bulunamadı');
      await link(c, req.params.id, ids);
    });
    res.json({ ok: true });
  });
  // Yeni şifre açık oturumları da kapatır.
  app.post('/api/panel/owners/:id/password', async (req, res) => {
    const password = randomBytes(9).toString('base64url');
    const hash = await makeHash(password);
    await withTx(db, async (c) => {
      if (!(await c.query('update owners set password_hash = $2 where id = $1', [id(req.params.id), hash])).rowCount) throw new HttpError(404, 'Patron bulunamadı');
      await c.query('delete from owner_sessions where owner_id = $1', [req.params.id]);
    });
    res.json({ password });
  });

  app.get('/api/panel/subscriptions', async (req, res) => {
    const [list, payments] = await Promise.all([
      db.query(`select r.id, r.name, r.company_id, c.name company, r.active, r.contact, r.monthly_fee, r.paid_until::text, r.paid_until - current_date as days_left from restaurants r join companies c on c.id = r.company_id where $1::uuid is null or r.company_id = $1 order by r.active desc, r.paid_until nulls last, r.name`, [req.company]),
      db.query(`select p.created_at, r.name, p.amount, p.months, p.paid_until::text, p.note from subscription_payments p join restaurants r on r.id = p.restaurant_id where $1::uuid is null or r.company_id = $1 order by p.created_at desc limit 50`, [req.company])]);
    res.json({ list: list.rows, payments: payments.rows });
  });
  app.put('/api/panel/subscriptions/:id', json, async (req, res) => {
    const until = req.body?.paid_until || null;
    if (until && (!/^\d{4}-\d{2}-\d{2}$/.test(until) || Number.isNaN(Date.parse(until)))) throw new HttpError(400, 'Geçersiz tarih');
    const r = await db.query('update restaurants set contact = $2, monthly_fee = $3, paid_until = $4 where id = $1', [id(req.params.id), str(req.body.contact, 200, false), num(req.body.monthly_fee, 0, 100_000_000), until]);
    if (!r.rowCount) throw new HttpError(404, 'Şube bulunamadı');
    res.json({ ok: true });
  });
  app.post('/api/panel/subscriptions/:id/payments', json, async (req, res) => {
    const amount = num(req.body?.amount, 0, 1_000_000_000); const months = num(req.body.months, 1, 36); const note = str(req.body.note, 200, false);
    res.status(201).json(await withTx(db, async (c) => {
      // Erken ödeme kalan günü yakmaz; gecikmişse bugünden başlar.
      const r = (await c.query(`update restaurants set paid_until = (greatest(coalesce(paid_until, current_date), current_date) + make_interval(months => $2))::date where id = $1 returning paid_until::text`, [id(req.params.id), months])).rows[0];
      if (!r) throw new HttpError(404, 'Şube bulunamadı');
      await c.query('insert into subscription_payments(restaurant_id, amount, months, paid_until, note) values ($1, $2, $3, $4, $5)', [req.params.id, amount, months, r.paid_until, note]);
      return r;
    }));
  });
}
