// Kurucu paneli uçları: takip, lisanslar, şube kartı, anahtarlar. Firma kullanıcısı bunların hiçbirine ulaşamaz (kullanici.js).
import express from 'express';
import { randomBytes } from 'node:crypto';
import { HttpError, withTx } from '../shared/util.js';
import { OPEN_MODULES } from './satis.js';
import { readCode, hashOf } from '../shared/aktivasyon.js';

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const id = (v) => { if (typeof v !== 'string' || !UUID.test(v)) throw new HttpError(400, 'Geçersiz kayıt'); return v; };
const str = (v, max, required = false) => { const s = typeof v === 'string' ? v.trim() : ''; if ((required && !s) || s.length > max) throw new HttpError(400, 'Eksik veya hatalı bilgi'); return s; };
const NAME = 'r.id, r.name, c.name company'; const FROM = 'restaurants r join companies c on c.id = r.company_id';
const STATE = `case when a.used_at is not null then 'used' when a.expires_at < now() then 'expired' else 'waiting' end state`;

export function mountFounder(app, db) {
  const json = express.json({ limit: '20kb' }); const who = (req) => req.panelUser?.name ?? 'Kurucu';
  const note = (c, branch, by, body) => c.query('insert into branch_notes(restaurant_id, who, body) values ($1, $2, $3)', [branch, by, body]);

  // Ana ekran: bugün ilgilenilmesi gerekenler.
  app.get('/api/panel/home', async (req, res) => {
    const q = async (sql) => (await db.query(sql)).rows;
    const [[n], setup, offline, ending, tickets, failed, late] = await Promise.all([
      q(`select (select count(*)::int from companies where active) companies, count(*)::int branches, coalesce(sum(monthly_fee), 0)::float8 monthly, count(*) filter (where last_seen_at > now() - interval '15 minutes')::int online,
           (select coalesce(sum(amount), 0)::float8 from subscription_payments where created_at >= date_trunc('month', now() at time zone 'Europe/Istanbul') at time zone 'Europe/Istanbul') + (select coalesce(sum(total), 0)::float8 from invoices where cancelled_at is null and paid_at >= date_trunc('month', now() at time zone 'Europe/Istanbul') at time zone 'Europe/Istanbul') collected from restaurants where active`),
      q(`select ${NAME}, r.created_at, exists (select 1 from activations a where a.restaurant_id = r.id and a.used_at is null and a.expires_at > now()) has_code from ${FROM} where r.active and r.last_seen_at is null order by r.created_at limit 50`),
      q(`select ${NAME}, r.last_seen_at from ${FROM} where r.active and r.last_seen_at < now() - interval '24 hours' order by r.last_seen_at limit 50`),
      q(`select ${NAME}, r.paid_until - current_date days_left from ${FROM} where r.active and r.paid_until <= current_date + 7 order by r.paid_until limit 50`),
      q(`select ${NAME}, t.user_name, t.body, t.created_at from tickets t join ${FROM} on r.id = t.restaurant_id where t.closed_at is null order by t.created_at limit 50`),
      q(`select ${NAME}, r.update_error from ${FROM} where r.active and r.update_error is not null order by r.name limit 50`),
      q(`select ${NAME}, sum(i.total)::float8 total, max(current_date - i.due_date) days from invoices i join ${FROM} on r.id = i.restaurant_id where i.paid_at is null and i.cancelled_at is null and i.due_date < current_date group by r.id, r.name, c.name order by days desc limit 50`)]);
    res.json({ ...n, setup, offline, ending, tickets, failed, late });
  });

  // Kodun kendisi saklanmaz; yalnız durumu görünür.
  // Lisanslı şube: kapalı değil ve kasası merkeze bağlanmış. Kullanılan cihazları kasa bildirir.
  app.get('/api/panel/licenses', async (req, res) => {
    const q = async (sql) => (await db.query(sql, [req.company])).rows; const MINE = '($1::uuid is null or r.company_id = $1)';
    const right = (k) => `coalesce(sum(case when r.device_rights is null then 0 else ${k === 'main' ? '1' : `(r.device_rights->>'${k}')::int`} end), 0)::int`;
    const used = (k) => `coalesce(sum((select count(*) from jsonb_array_elements(r.devices) d where coalesce(d->>'kind', case when d->>'main' = 'true' then 'main' else 'till' end) = '${k}')), 0)::int`;
    const KINDS = ['main', 'till', 'mobile', 'kitchen']; const DEV = `json_build_object(${KINDS.map((k) => `'${k}', json_build_object('rights', ${right(k)}, 'used', ${used(k)})`).join(', ')}) devices`;
    const [codes, prices, companies, [total], sold, modules] = await Promise.all([
      q(`select a.restaurant_id, r.name, c.name company, r.device_rights, a.trial_days, a.created_at, a.expires_at, a.used_at, r.paid_until::text, ${STATE}, a.key_hash = r.api_key_hash linked
        from activations a join ${FROM} on r.id = a.restaurant_id where ${MINE} order by a.created_at desc limit 300`),
      q('select key, kind, name, price, base from price_items where $1::uuid is null or true order by sort'),
      q(`select c.id, c.name, count(r.id) filter (where r.last_seen_at is not null)::int branches, count(r.id) filter (where r.last_seen_at is null)::int pending, count(r.id) filter (where r.device_rights is null)::int unsold, ${DEV} from companies c join restaurants r on r.company_id = c.id and r.active where c.active and ${MINE} group by c.id order by c.name`),
      q(`select count(distinct r.company_id) filter (where r.last_seen_at is not null)::int companies, count(*) filter (where r.last_seen_at is not null)::int branches, count(*) filter (where r.last_seen_at is null)::int pending, ${DEV} from restaurants r where r.active and ${MINE}`),
      q(`select l->>'key' key, sum((l->>'qty')::int)::int qty from invoices i join restaurants r on r.id = i.restaurant_id, jsonb_array_elements(i.lines) l where i.kind = 'license' and i.cancelled_at is null and ${MINE} group by 1`),
      q(`select m.key, count(*)::int branches, count(distinct r.company_id)::int companies, sum(m.price)::float8 monthly from branch_modules m join restaurants r on r.id = m.restaurant_id and r.active where ${MINE} group by 1`)]);
    res.json({ codes, prices, companies, total, sold, modules });
  });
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
           coalesce(r.last_seen_at < now() - interval '15 minutes', true) stale, r.created_at, r.integration_key_hash is not null has_integration, r.integration_key_at, r.data_key_hash is not null has_data, r.data_key_at, r.device_rights, ${OPEN_MODULES} open_modules, (select coalesce(json_agg(json_build_object('key', m.key, 'name', i.name, 'price', m.price, 'bill_from', m.bill_from::text) order by i.sort), '[]') from branch_modules m join price_items i on i.key = m.key where m.restaurant_id = r.id) modules, r.devices, r.devices_at from ${FROM} where r.id = $1`),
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
      const r = (await c.query('update restaurants set paid_until = greatest(paid_until, current_date) + $2::int where id = $1 and paid_until is not null returning paid_until::text', [id(req.params.id), days])).rows[0]; if (!r) throw new HttpError(409, 'Bu şubenin süre sınırı yok');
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
