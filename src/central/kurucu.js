// Kurucu paneli uçları: takip, lisanslar, şube kartı, anahtarlar. Firma kullanıcısı bunların hiçbirine ulaşamaz (kullanici.js).
import express from 'express';
import { randomBytes } from 'node:crypto';
import { HttpError, withTx } from '../shared/util.js';
import { readCode, hashOf } from '../shared/aktivasyon.js';

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const id = (v) => { if (typeof v !== 'string' || !UUID.test(v)) throw new HttpError(400, 'Geçersiz kayıt'); return v; };
const str = (v, max, required = false) => { const s = typeof v === 'string' ? v.trim() : ''; if ((required && !s) || s.length > max) throw new HttpError(400, 'Eksik veya hatalı bilgi'); return s; };
const NAME = 'r.id, r.name, c.name company'; const FROM = 'restaurants r join companies c on c.id = r.company_id';
const STATE = `case when a.used_at is not null then 'used' when a.expires_at < now() then 'expired' else 'waiting' end state`;

// Türün ücreti yazılmışsa şubenin aylık ücreti de o olur. device_limit null = sınırsız.
export async function setLicense(c, branch, b) {
  const limit = b.device_limit ?? null; if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 500)) throw new HttpError(400, 'Cihaz sayısı 1 ile 500 arasında olmalı');
  const p = (await c.query('select id, monthly_fee from license_plans where id = $1', [id(b.plan_id)])).rows[0]; if (!p) throw new HttpError(404, 'Lisans türü bulunamadı');
  if (!(await c.query('update restaurants set monthly_fee = case when plan_id is distinct from $2 and $4::int > 0 then $4 else monthly_fee end, plan_id = $2, device_limit = $3 where id = $1', [branch, p.id, limit, p.monthly_fee])).rowCount) throw new HttpError(404, 'Şube bulunamadı');
}

export function mountFounder(app, db) {
  const json = express.json({ limit: '20kb' }); const who = (req) => req.panelUser?.name ?? 'Kurucu';
  const note = (c, branch, by, body) => c.query('insert into branch_notes(restaurant_id, who, body) values ($1, $2, $3)', [branch, by, body]);

  // Ana ekran: bugün ilgilenilmesi gerekenler.
  app.get('/api/panel/home', async (req, res) => {
    const q = async (sql) => (await db.query(sql)).rows;
    const [[n], setup, offline, ending, tickets, failed] = await Promise.all([
      q(`select (select count(*)::int from companies where active) companies, count(*)::int branches, coalesce(sum(monthly_fee), 0)::float8 monthly, count(*) filter (where last_seen_at > now() - interval '15 minutes')::int online,
           (select coalesce(sum(amount), 0)::float8 from subscription_payments where created_at >= date_trunc('month', now() at time zone 'Europe/Istanbul') at time zone 'Europe/Istanbul') collected from restaurants where active`),
      q(`select ${NAME}, r.created_at, exists (select 1 from activations a where a.restaurant_id = r.id and a.used_at is null and a.expires_at > now()) has_code from ${FROM} where r.active and r.last_seen_at is null order by r.created_at limit 50`),
      q(`select ${NAME}, r.last_seen_at from ${FROM} where r.active and r.last_seen_at < now() - interval '24 hours' order by r.last_seen_at limit 50`),
      q(`select ${NAME}, r.paid_until - current_date days_left from ${FROM} where r.active and r.paid_until <= current_date + 7 order by r.paid_until limit 50`),
      q(`select ${NAME}, t.user_name, t.body, t.created_at from tickets t join ${FROM} on r.id = t.restaurant_id where t.closed_at is null order by t.created_at limit 50`),
      q(`select ${NAME}, r.update_error from ${FROM} where r.active and r.update_error is not null order by r.name limit 50`)]);
    res.json({ ...n, setup, offline, ending, tickets, failed });
  });

  // Kodun kendisi saklanmaz; yalnız durumu görünür.
  // Lisanslı şube: kapalı değil ve kasası merkeze bağlanmış. Kullanılan cihaz sayısını kasa bildirir.
  app.get('/api/panel/licenses', async (req, res) => {
    const q = async (sql) => (await db.query(sql, [req.company])).rows; const MINE = '($1::uuid is null or r.company_id = $1)'; const LIVE = 'r.active and r.last_seen_at is not null';
    const COUNTS = `count(r.id) filter (where ${LIVE})::int branches, count(r.id) filter (where r.active and r.last_seen_at is null)::int pending, coalesce(sum(r.device_limit) filter (where ${LIVE}), 0)::int rights, count(r.id) filter (where ${LIVE} and r.device_limit is null)::int unlimited, coalesce(sum(jsonb_array_length(r.devices)) filter (where ${LIVE}), 0)::int devices`;
    const [codes, plans, companies, [none]] = await Promise.all([
      q(`select a.restaurant_id, r.name, c.name company, p.name plan, r.device_limit, a.trial_days, a.created_at, a.expires_at, a.used_at, r.paid_until::text, ${STATE}, a.key_hash = r.api_key_hash linked
        from activations a join ${FROM} on r.id = a.restaurant_id left join license_plans p on p.id = r.plan_id where ${MINE} order by a.created_at desc limit 300`),
      q(`select p.id, p.name, p.device_limit, p.monthly_fee, p.active, count(distinct r.company_id) filter (where ${LIVE})::int companies, ${COUNTS} from license_plans p left join restaurants r on r.plan_id = p.id and ${MINE} group by p.id order by p.active desc, p.device_limit nulls last, p.name`),
      q(`select c.id, c.name, ${COUNTS}, count(r.id) filter (where ${LIVE} and jsonb_array_length(r.devices) > r.device_limit)::int as "over", coalesce(json_agg(distinct p.name) filter (where p.name is not null and r.active), '[]') plans from companies c join restaurants r on r.company_id = c.id left join license_plans p on p.id = r.plan_id where c.active and ${MINE} group by c.id order by c.name`),
      q(`select count(distinct r.company_id) filter (where ${LIVE})::int companies, ${COUNTS} from restaurants r where r.plan_id is null and ${MINE}`)]);
    res.json({ codes, plans, companies, none });
  });
  const plan = (b = {}) => { const limit = b.device_limit ?? null; if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 500)) throw new HttpError(400, 'Cihaz sayısı 1 ile 500 arasında olmalı'); if (!Number.isInteger(b.monthly_fee) || b.monthly_fee < 0 || b.monthly_fee > 100_000_000) throw new HttpError(400, 'Ücret hatalı'); return [str(b.name, 40, true), limit, b.monthly_fee]; };
  const taken = (e) => { throw e.code === '23505' ? new HttpError(409, 'Bu adda bir lisans türü var') : e; };
  app.get('/api/panel/plans', async (req, res) => res.json((await db.query('select id, name, device_limit, monthly_fee from license_plans where active order by device_limit nulls last, name')).rows));
  app.post('/api/panel/plans', json, async (req, res) => res.status(201).json((await db.query('insert into license_plans(name, device_limit, monthly_fee) values ($1, $2, $3) returning id', plan(req.body)).catch(taken)).rows[0]));
  // apply: türün cihaz hakkı ve ücreti onu kullanan şubelere de yazılır; işaretlenmezse eski müşteriler eski şartla sürer.
  app.put('/api/panel/plans/:id', json, async (req, res) => {
    const f = plan(req.body); const pid = id(req.params.id);
    res.json(await withTx(db, async (c) => {
      if (!(await c.query('update license_plans set name = $1, device_limit = $2, monthly_fee = $3, active = $4 where id = $5', [...f, req.body.active !== false, pid]).catch(taken)).rowCount) throw new HttpError(404, 'Lisans türü bulunamadı');
      return { updated: req.body.apply === true ? (await c.query('update restaurants set device_limit = $2, monthly_fee = case when $3::int > 0 then $3 else monthly_fee end where plan_id = $1', [pid, f[1], f[2]])).rowCount : 0 };
    }));
  });
  app.put('/api/panel/branches/:id/license', json, async (req, res) => { await withTx(db, (c) => setLicense(c, id(req.params.id), req.body ?? {})); res.json({ ok: true }); });
  // Müşteri telefonda kodu okuduğunda hangi şubenin olduğunu gösterir.
  app.post('/api/panel/licenses/check', json, async (req, res) => {
    const code = readCode(req.body?.code?.split?.('/').at(-1)); if (!code) throw new HttpError(400, 'Kod 12 karakter olmalı');
    const a = (await db.query(`select r.id, r.name, c.name company, a.expires_at, a.used_at, r.active, ${STATE} from activations a join ${FROM} on r.id = a.restaurant_id where a.code_hash = $1`, [hashOf(code)])).rows[0];
    if (!a) throw new HttpError(404, 'Böyle bir kod yok. Yanlış okunmuş veya yerine yeni kod üretilmiş olabilir.'); res.json(a);
  });
  app.delete('/api/panel/licenses/:branch', async (req, res) => {
    if (!(await db.query('delete from activations where restaurant_id = $1 and used_at is null', [id(req.params.branch)])).rowCount) throw new HttpError(404, 'Bekleyen kod yok');
    res.json({ ok: true });
  });

  // Şube kartı
  app.get('/api/panel/branches/:id', async (req, res) => {
    const b = id(req.params.id); const q = async (sql) => (await db.query(sql, [b])).rows;
    const [[r], codes, notes, payments, tickets, platforms, log, [n]] = await Promise.all([
      q(`select r.id, r.name, r.slug, r.company_id, c.name company, c.contact company_contact, c.phone company_phone, r.active, r.pilot, r.phone, r.address, r.contact, r.monthly_fee, r.paid_until::text, r.paid_until - current_date days_left, r.app_version, r.update_error, r.last_seen_at,
           coalesce(r.last_seen_at < now() - interval '15 minutes', true) stale, r.created_at, r.integration_key_hash is not null has_integration, r.integration_key_at, r.data_key_hash is not null has_data, r.data_key_at, r.plan_id, (select p.name from license_plans p where p.id = r.plan_id) plan, r.device_limit, r.devices, r.devices_at from ${FROM} where r.id = $1`),
      q(`select a.trial_days, a.created_at, a.expires_at, a.used_at, ${STATE} from activations a where a.restaurant_id = $1 order by a.created_at desc limit 20`),
      q('select who, body, created_at from branch_notes where restaurant_id = $1 order by created_at desc limit 100'), q('select created_at, amount, months, paid_until::text, note from subscription_payments where restaurant_id = $1 order by created_at desc limit 24'),
      q('select user_name, body, reply, closed_at, created_at from tickets where restaurant_id = $1 order by created_at desc limit 10'), q('select platform, active, last_ok_at, last_error from platform_links where restaurant_id = $1 order by platform'),
      q(`select at, who, method, path, status from panel_log where path like '/api/panel/%' || $1::text || '%' order by id desc limit 30`),
      q(`select (select count(*)::int from commands where restaurant_id = $1 and done_at is null) waiting, (select count(*)::int from products where restaurant_id = $1 and active) products, (select count(*)::int from users where restaurant_id = $1 and active) staff, (select max(closed_at) from orders where restaurant_id = $1) last_sale`)]);
    if (!r) throw new HttpError(404, 'Şube bulunamadı');
    res.json({ ...r, ...n, codes, notes, payments, tickets, platforms, log });
  });
  app.put('/api/panel/branches/:id/info', json, async (req, res) => {
    if (!(await db.query('update restaurants set phone = $2, address = $3, contact = $4 where id = $1', [id(req.params.id), str(req.body?.phone, 30), str(req.body?.address, 300), str(req.body?.contact, 200)])).rowCount) throw new HttpError(404, 'Şube bulunamadı');
    res.json({ ok: true });
  });
  app.post('/api/panel/branches/:id/notes', json, async (req, res) => {
    const b = id(req.params.id); if (!(await db.query('select 1 from restaurants where id = $1', [b])).rowCount) throw new HttpError(404, 'Şube bulunamadı');
    await note(db, b, who(req), str(req.body?.body, 2000, true)); res.status(201).json({ ok: true });
  });
  // Ödemesiz süre: iyi niyet, kurulum gecikmesi. Tahsilata yazılmaz, notlara düşer.
  app.post('/api/panel/branches/:id/extend', json, async (req, res) => {
    const days = req.body?.days; if (!Number.isInteger(days) || days < 1 || days > 90) throw new HttpError(400, 'Süre 1 ile 90 gün arasında olmalı'); const why = str(req.body.note, 200, true);
    res.json(await withTx(db, async (c) => {
      const r = (await c.query('update restaurants set paid_until = greatest(coalesce(paid_until, current_date), current_date) + $2::int where id = $1 returning paid_until::text', [id(req.params.id), days])).rows[0]; if (!r) throw new HttpError(404, 'Şube bulunamadı');
      await note(c, req.params.id, who(req), `${days} gün ücretsiz süre verildi. ${why}`); return r;
    }));
  });
  // Kasa anahtarı iptal edilince kasa satışa devam eder, merkezle bağlantısı kesilir.
  app.delete('/api/panel/branches/:id/keys/:kind', async (req, res) => {
    const b = id(req.params.id); const sql = { integration: 'integration_key_hash = null, integration_key_at = null', data: 'data_key_hash = null, data_key_at = null', sync: 'api_key_hash = $2' }[req.params.kind]; if (!sql) throw new HttpError(404, 'Bulunamadı');
    const r = await db.query(`update restaurants set ${sql} where id = $1`, req.params.kind === 'sync' ? [b, hashOf(randomBytes(32).toString('hex'))] : [b]); if (!r.rowCount) throw new HttpError(404, 'Şube bulunamadı');
    res.json({ ok: true });
  });
}
