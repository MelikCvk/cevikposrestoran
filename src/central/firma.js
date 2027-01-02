// Firma: şubelerin üstündeki müşteri kaydı. Panel sorguları req.company ile süzülür.
import express from 'express';
import { HttpError, withTx } from '../shared/util.js';

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const id = (v) => { if (typeof v !== 'string' || !UUID.test(v)) throw new HttpError(400, 'Geçersiz kayıt'); return v; };
const str = (v, max, required = false) => { const s = typeof v === 'string' ? v.trim() : ''; if ((required && !s) || s.length > max) throw new HttpError(400, 'Eksik veya hatalı bilgi'); return s; };

// Firma kullanıcısı her zaman kendi firmasını görür; adresteki süzgeç onu değiştiremez.
export function companyScope(req, res, next) {
  req.branches = req.panelUser?.branch_ids ?? null; req.company = req.panelUser?.company_id ?? (req.query.company ? id(req.query.company) : null);
  next();
}
// Bölge müdürünün sorgularına eklenir. Numaralar veritabanındaki uuid sütunundan gelir; yine de denetlenir.
export const only = (req, column = 'r.id') => (req.branches ? ` and ${column} in (${[...req.branches.map(id), '00000000-0000-0000-0000-000000000000'].map((x) => `'${x}'`).join(', ')})` : '');
// Gönderim tek firmaya yapılır; bir müşterinin fiyatı başkasına gitmesin. mixed: duyuru gibi herkese gidebilen işler.
export async function ownBranches(db, req, ids, mixed = false) {
  const list = [...new Set(ids.map(id))];
  const { rows } = await db.query('select id, company_id from restaurants where id = any($1::uuid[])', [list]);
  const own = req.panelUser?.company_id;
  if (own && (rows.length !== list.length || rows.some((r) => r.company_id !== own))) throw new HttpError(403, 'Bu şube firmanıza ait değil');
  if (req.branches && list.some((x) => !req.branches.includes(x))) throw new HttpError(403, 'Bu şube sizin sorumluluğunuzda değil');
  if (!mixed && new Set(rows.map((r) => r.company_id)).size > 1) throw new HttpError(409, 'Seçtiğiniz şubeler farklı firmalara ait. Tek firma seçin.');
  return list;
}

export function mountCompanies(app, db) {
  const json = express.json({ limit: '20kb' });
  const fields = (b = {}) => {
    const tax = str(b.tax_no, 11).replace(/\s/g, ''); if (tax && !/^\d{10,11}$/.test(tax)) throw new HttpError(400, 'Vergi no 10, TC kimlik no 11 haneli olmalı');
    return [str(b.name, 80, true), str(b.legal_name, 200), tax, str(b.tax_office, 80), str(b.contact, 80), str(b.phone, 30), str(b.address, 300)];
  };
  const unique = async (c, name, except = null) => {
    await c.query('select pg_advisory_xact_lock(727403)');
    if ((await c.query('select 1 from companies where lower(name) = lower($1) and id is distinct from $2::uuid and not exists (select 1 from companies where id = $2 and name = $1)', [name, except])).rowCount) throw new HttpError(409, 'Bu adda bir firma var');
  };
  app.get('/api/panel/companies', async (req, res) => res.json((await db.query(`select c.*, count(r.id) filter (where r.active)::int branches, coalesce(sum(r.monthly_fee) filter (where r.active), 0)::float8 monthly,
      min(r.paid_until - current_date) filter (where r.active) days_left, count(r.id) filter (where r.active and r.last_seen_at < now() - interval '15 minutes')::int offline
    from companies c left join restaurants r on r.company_id = c.id where $1::uuid is null or c.id = $1 group by c.id order by c.active desc, c.name`, [req.company])).rows));
  app.post('/api/panel/companies', json, async (req, res) => {
    const f = fields(req.body);
    res.status(201).json(await withTx(db, async (c) => { await unique(c, f[0]); return (await c.query('insert into companies(name, legal_name, tax_no, tax_office, contact, phone, address) values ($1, $2, $3, $4, $5, $6, $7) returning id', f)).rows[0]; }));
  });
  app.put('/api/panel/companies/:id', json, async (req, res) => {
    const f = fields(req.body); const active = req.body.active !== false; const cid = id(req.params.id);
    await withTx(db, async (c) => {
      await unique(c, f[0], cid);
      if (!(await c.query('update companies set name = $1, legal_name = $2, tax_no = $3, tax_office = $4, contact = $5, phone = $6, address = $7, active = $8 where id = $9', [...f, active, cid])).rowCount) throw new HttpError(404, 'Firma bulunamadı');
      if (!active) await c.query('update restaurants set active = false where company_id = $1', [cid]);
    });
    res.json({ ok: true });
  });
  // Firma tek seferde öder; tutar şubelere aylık ücretleri oranında yazılır.
  app.post('/api/panel/subscriptions/company/:id/payments', json, async (req, res) => {
    const { amount, months } = req.body ?? {}; const note = str(req.body?.note, 200); const cid = id(req.params.id);
    if (!Number.isInteger(amount) || amount < 0 || amount > 1_000_000_000 || !Number.isInteger(months) || months < 1 || months > 36) throw new HttpError(400, 'Tutar veya süre hatalı');
    res.status(201).json(await withTx(db, async (c) => {
      const list = (await c.query('select id, monthly_fee from restaurants where company_id = $1 and active order by id for update', [cid])).rows;
      if (!list.length) throw new HttpError(404, 'Firmanın açık şubesi yok');
      const total = list.reduce((a, r) => a + r.monthly_fee, 0); let left = amount;
      for (const [n, r] of list.entries()) {
        const share = n === list.length - 1 ? left : Math.floor(total ? (amount * r.monthly_fee) / total : amount / list.length); left -= share;
        const { paid_until: until } = (await c.query(`update restaurants set paid_until = (greatest(coalesce(paid_until, current_date), current_date) + make_interval(months => $2))::date where id = $1 returning paid_until::text`, [r.id, months])).rows[0];
        await c.query('insert into subscription_payments(restaurant_id, amount, months, paid_until, note) values ($1, $2, $3, $4, $5)', [r.id, share, months, until, note]);
      }
      return { branches: list.length };
    }));
  });
}
