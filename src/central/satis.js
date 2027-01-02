// Satış ve faturalama: cihaz lisansı bir kez, modüller her ayın 1'inde. Resmî e-fatura burada kesilmez; numarası kayda yazılır.
import express from 'express';
import { HttpError, withTx } from '../shared/util.js';

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const id = (v) => { if (!UUID.test(v ?? '')) throw new HttpError(400, 'Geçersiz kayıt'); return v; };
const VAT = 20; const DUE_DAYS = 10; export const CLOSE_DAYS = 15;
const TODAY = `(now() at time zone 'Europe/Istanbul')::date`;
// Ödeme gecikse de kapanmaz: platform siparişi düşmeye, resmî belge kesilmeye devam etmeli.
const ALWAYS = `('platform', 'invoice', 'support')`;
// Şubede açık modüller. null: satış kaydı yok, hepsi açık.
export const OPEN_MODULES = `case when r.device_rights is null then null else coalesce((select array_agg(m.key order by m.key) from branch_modules m where m.restaurant_id = r.id and (m.price = 0 or m.key in ${ALWAYS}
  or not exists (select 1 from invoices i where i.restaurant_id = r.id and i.kind = 'monthly' and i.paid_at is null and i.cancelled_at is null and i.due_date < ${TODAY} - ${CLOSE_DAYS}))), '{}') end`;
// Kapalı temel modüller ayrıca bildirilir: eski kasa sürümleri bunları listede beklemez.
export const closedBase = async (db, open) => (open ? (await db.query('select key from price_items where base and key <> all($1::text[]) order by sort', [open])).rows.map((r) => r.key) : []);
export const DUE = `(select json_build_object('total', sum(i.total)::float8, 'due_date', min(i.due_date)::text, 'days_left', min(i.due_date) - ${TODAY}) from invoices i where i.restaurant_id = r.id and i.paid_at is null and i.cancelled_at is null having count(*) > 0)`;

const DEVICES = ['till', 'mobile', 'kitchen'];
// b: şubenin istenen son hâli. Yalnız eklenen cihaz faturalanır; çıkarılan için iade kesilmez.
export async function setSale(c, branch, b) {
  const old = (await c.query('select device_rights from restaurants where id = $1 and active for update', [branch])).rows[0]; if (!old) throw new HttpError(404, 'Şube bulunamadı veya kapalı');
  const items = new Map((await c.query('select key, kind, name, price, base from price_items')).rows.map((p) => [p.key, p]));
  const sold = (k) => { const p = items.get(k); if (!p.price && !p.base) throw new HttpError(409, `Önce fiyat yazın: ${p.name}`); return p; };
  const rights = Object.fromEntries(DEVICES.map((k) => { const n = b?.devices?.[k] ?? 0; if (!Number.isInteger(n) || n < 0 || n > 200) throw new HttpError(400, 'Cihaz sayısı 0 ile 200 arasında olmalı'); return [k, n]; }));
  const modules = [...new Set(Array.isArray(b.modules) ? b.modules : [])]; if (modules.some((k) => items.get(k)?.kind !== 'module')) throw new HttpError(400, 'Geçersiz modül');
  const month = b.bill_from ?? null; if (month !== null && !/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) throw new HttpError(400, 'Fatura başlangıcı hatalı');
  const lines = [...(old.device_rights ? [] : [['main', 1]]), ...DEVICES.map((k) => [k, rights[k] - (old.device_rights?.[k] ?? 0)])].filter(([, n]) => n > 0).map(([k, qty]) => ({ key: k, name: sold(k).name, qty, price: sold(k).price }));
  const gross = lines.reduce((a, l) => a + l.qty * l.price, 0); const discount = b.discount ?? 0;
  if (!Number.isInteger(discount) || discount < 0 || discount > gross) throw new HttpError(400, 'İndirim lisans tutarından fazla olamaz');
  if (gross > 1_000_000_000) throw new HttpError(400, 'Tutar çok yüksek');
  await c.query('delete from branch_modules where restaurant_id = $1 and key <> all($2::text[])', [branch, modules]);
  // Yeni modülün faturası verilen ayda, verilmezse gelecek ayın 1'inde başlar. Eski modül eski fiyatıyla sürer.
  const has = new Set((await c.query('select key from branch_modules where restaurant_id = $1', [branch])).rows.map((m) => m.key));
  for (const k of modules) if (!has.has(k)) await c.query(`insert into branch_modules values ($1, $2, $3, greatest(coalesce($4::date, (date_trunc('month', ${TODAY}) + interval '1 month')::date), date_trunc('month', ${TODAY})::date))`, [branch, k, sold(k).price, month && `${month}-01`]);
  await c.query('update restaurants set device_rights = $2, plan_id = null, device_limit = null, monthly_fee = (select coalesce(sum(price), 0) from branch_modules where restaurant_id = $1) where id = $1', [branch, JSON.stringify(rights)]);
  if (!lines.length) return null;
  const net = gross - discount; const vat = Math.round((net * VAT) / 100);
  const inv = (await c.query(`insert into invoices(restaurant_id, kind, lines, discount, net, vat, total, due_date, paid_at, paid_note) values ($1, 'license', $2, $3, $4::int, $5, $6::int, ${TODAY} + ${DUE_DAYS}, case when $6::int = 0 then now() end, case when $6::int = 0 then 'Ücretsiz verildi' else '' end) returning id, total, paid_at`, [branch, JSON.stringify(lines), discount, net, vat, net + vat])).rows[0];
  if (inv.paid_at) await perpetual(c, branch);
  return { id: inv.id, total: inv.total };
}
// Lisans ödenince süre sınırı kalkar.
async function perpetual(c, branch) {
  if ((await c.query(`select 1 from invoices where restaurant_id = $1 and kind = 'license' and paid_at is null and cancelled_at is null`, [branch])).rowCount) return;
  await c.query('update restaurants set paid_until = null where id = $1', [branch]); await c.query('update activations set trial_days = null where restaurant_id = $1 and used_at is null', [branch]);
}

// Ayın faturaları. Kaç kez çalışırsa çalışsın bir şubeye bir ay için bir fatura çıkar.
export async function issueMonthly(db, day = null) {
  return (await db.query(`with d as (select coalesce($1::date, ${TODAY}) today), p as (select date_trunc('month', today)::date period, today from d),
      s as (select m.restaurant_id, jsonb_agg(jsonb_build_object('key', m.key, 'name', i.name, 'qty', 1, 'price', m.price) order by i.sort) lines, sum(m.price)::int net from branch_modules m join price_items i on i.key = m.key join restaurants r on r.id = m.restaurant_id and r.active, p where m.bill_from <= p.period and m.price > 0 group by 1)
    insert into invoices(restaurant_id, kind, period, lines, net, vat, total, due_date) select s.restaurant_id, 'monthly', p.period, s.lines, s.net, round(s.net * ${VAT} / 100.0), s.net + round(s.net * ${VAT} / 100.0), p.today + ${DUE_DAYS} from s, p
    on conflict (restaurant_id, period) where kind = 'monthly' do nothing`, [day])).rowCount;
}

export function mountSales(app, db) {
  const json = express.json({ limit: '10kb' }); const text = (v, max) => { const s = typeof v === 'string' ? v.trim() : ''; if (s.length > max) throw new HttpError(400, 'Yazı çok uzun'); return s; };
  app.get('/api/panel/prices', async (req, res) => res.json((await db.query('select key, kind, name, price, base from price_items order by sort')).rows));
  // Yeni fiyat yalnız bundan sonraki satışlara uygulanır.
  app.put('/api/panel/prices', json, async (req, res) => {
    const list = Object.entries(req.body ?? {}); if (!list.length || list.some(([, v]) => !Number.isInteger(v) || v < 0 || v > 100_000_000)) throw new HttpError(400, 'Fiyat hatalı');
    await withTx(db, async (c) => { for (const [k, v] of list) if (!(await c.query('update price_items set price = $2 where key = $1', [k, v])).rowCount) throw new HttpError(400, 'Geçersiz kalem'); }); res.json({ ok: true });
  });
  app.put('/api/panel/branches/:id/sale', json, async (req, res) => res.json({ invoice: await withTx(db, (c) => setSale(c, id(req.params.id), req.body ?? {})) }));

  app.get('/api/panel/invoices', async (req, res) => {
    await issueMonthly(db);
    const MINE = '($1::uuid is null or r.company_id = $1)';
    const [list, sums] = await Promise.all([
      db.query(`select i.id, i.restaurant_id, r.name, c.name company, i.kind, i.period::text, i.lines, i.discount, i.net, i.vat, i.total, i.due_date::text, i.invoice_no, i.paid_at, i.paid_note, i.cancelled_at, i.created_at, ${TODAY} - i.due_date late from invoices i join restaurants r on r.id = i.restaurant_id join companies c on c.id = r.company_id where ${MINE} and ($2::uuid is null or r.id = $2)
        order by (i.paid_at is null and i.cancelled_at is null) desc, i.created_at desc limit 500`, [req.company, req.query.branch ? id(req.query.branch) : null]),
      db.query(`select coalesce(sum(i.total) filter (where i.paid_at is null), 0)::float8 open, coalesce(sum(i.total) filter (where i.paid_at is null and i.due_date < ${TODAY}), 0)::float8 late, coalesce(sum(i.total) filter (where (i.paid_at at time zone 'Europe/Istanbul')::date >= date_trunc('month', ${TODAY})), 0)::float8 paid,
        (select coalesce(sum(m.price), 0)::float8 from branch_modules m join restaurants r on r.id = m.restaurant_id where r.active and ${MINE}) monthly from invoices i join restaurants r on r.id = i.restaurant_id where i.cancelled_at is null and ${MINE}`, [req.company])]);
    res.json({ list: list.rows, ...sums.rows[0] });
  });
  const change = async (req, set, where, params, error) => withTx(db, async (c) => { const r = (await c.query(`update invoices set ${set} where id = $1 and cancelled_at is null and ${where} returning restaurant_id, kind`, [id(req.params.id), ...params])).rows[0]; if (!r) throw new HttpError(409, error); if (r.kind === 'license') await perpetual(c, r.restaurant_id); return { ok: true }; });
  app.post('/api/panel/invoices/:id/pay', json, async (req, res) => res.json(await change(req, 'paid_at = now(), paid_note = $2', 'paid_at is null', [text(req.body?.note, 200)], 'Fatura zaten ödenmiş veya iptal edilmiş')));
  app.post('/api/panel/invoices/:id/unpay', json, async (req, res) => { const r = await db.query(`update invoices set paid_at = null, paid_note = '' where id = $1 and paid_at is not null and cancelled_at is null and total > 0`, [id(req.params.id)]); if (!r.rowCount) throw new HttpError(409, 'Bu faturanın ödemesi geri alınamaz'); res.json({ ok: true }); });
  app.post('/api/panel/invoices/:id/cancel', json, async (req, res) => { const r = await db.query('update invoices set cancelled_at = now() where id = $1 and paid_at is null and cancelled_at is null', [id(req.params.id)]); if (!r.rowCount) throw new HttpError(409, 'Yalnız ödenmemiş fatura iptal edilir. Önce ödemeyi geri alın.'); res.json({ ok: true }); });
  app.put('/api/panel/invoices/:id', json, async (req, res) => { const r = await db.query('update invoices set invoice_no = $2 where id = $1', [id(req.params.id), text(req.body?.invoice_no, 40)]); if (!r.rowCount) throw new HttpError(404, 'Fatura bulunamadı'); res.json({ ok: true }); });
}
