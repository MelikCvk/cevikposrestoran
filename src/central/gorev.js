// Merkezin şubelere ve personele verdiği görevler ile firmanın uyarı sınırları.
import express from 'express';
import { HttpError, withTx } from '../shared/util.js';
import { ownBranches, only } from './firma.js';

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i; const TODAY = `(now() at time zone 'Europe/Istanbul')::date`;
const str = (v, max, label) => { const s = typeof v === 'string' ? v.trim() : ''; if (s.length > max) throw new HttpError(400, `${label} en çok ${max} harf olabilir`); return s; };
const send = (c, branch, type, payload) => c.query('insert into commands(restaurant_id, type, payload) values ($1, $2, $3)', [branch, type, JSON.stringify(payload)]);

export function mountTaskSync(sync, db) {
  sync.post('/tasks', async (req, res) => {
    const items = req.body?.items; if (!Array.isArray(items) || items.length > 200 || items.some((x) => !UUID.test(x?.id ?? '') || Number.isNaN(Date.parse(x.done_at)))) throw new HttpError(400, 'Geçersiz görev listesi');
    for (const x of items) await db.query(`update tasks set status = 'done', done_by = $3, done_note = $4, done_at = $5 where id = $1 and restaurant_id = $2 and status <> 'done'`, [x.id, req.restaurant.id, str(x.done_by, 90, 'Ad'), str(x.done_note, 300, 'Not'), x.done_at]);
    res.json({ ok: true });
  });
}

// Personelin telefon sayfası: kendi görevleri ve şubenin ortak görevleri.
export const phoneTasks = async (db, s) => (await db.query(`select id, title, note, due_day::text, due_day < ${TODAY} late, status, done_by from tasks where restaurant_id = $1 and (user_id = $2 or user_id is null) and (status = 'open' or (status = 'done' and done_at > now() - interval '1 day')) order by status desc, due_day nulls last, created_at limit 50`, [s.restaurant_id, s.user_id])).rows;
export const finishByPhone = (db, s, id, note) => withTx(db, async (c) => {
  const r = UUID.test(id) && (await c.query(`update tasks set status = 'done', done_by = $4, done_note = $5, done_at = now() where id = $1 and restaurant_id = $2 and (user_id = $3 or user_id is null) and status = 'open' returning done_at`, [id, s.restaurant_id, s.user_id, s.name, str(note, 300, 'Not')])).rows[0];
  if (!r) throw new HttpError(409, 'Görev bitmiş veya kaldırılmış'); await send(c, s.restaurant_id, 'task_done', { id, by: s.name, note: str(note, 300, 'Not'), done_at: r.done_at });
});

const LIMITS = { void_pct: [8, 1, 100], cash_diff: [5_000, 100, 10_000_000], drop_pct: [40, 5, 95] };
export const alertRules = (r) => Object.fromEntries(Object.entries(LIMITS).map(([k, [d]]) => [k, r?.[k] ?? d]));

export function mountTaskAdmin(app, db) {
  const json = express.json({ limit: '20kb' });
  app.get('/api/panel/tasks', async (req, res) => {
    const [tasks, branches, users] = await Promise.all([
      db.query(`select t.id, t.title, t.note, t.due_day::text, t.status, t.status = 'open' and t.due_day < ${TODAY} late, t.created_by, t.done_by, t.done_note, t.done_at, t.created_at, r.name branch, u.name user_name, k.done_at is not null delivered, k.error
        from tasks t join restaurants r on r.id = t.restaurant_id left join users u on u.restaurant_id = t.restaurant_id and u.id = t.user_id left join lateral (select done_at, error from commands where restaurant_id = t.restaurant_id and type = 'task' and payload->>'id' = t.id::text limit 1) k on true
        where ($1::uuid is null or r.company_id = $1)${only(req)} and (t.status = 'open' or t.created_at > now() - interval '60 days') order by t.status = 'open' desc, t.due_day nulls last, t.created_at desc limit 300`, [req.company]),
      db.query(`select r.id, r.name, c.name company from restaurants r join companies c on c.id = r.company_id where r.active and ($1::uuid is null or r.company_id = $1)${only(req)} order by r.name`, [req.company]),
      db.query(`select u.id, u.restaurant_id, u.name from users u join restaurants r on r.id = u.restaurant_id where u.active and r.active and ($1::uuid is null or r.company_id = $1)${only(req)} order by u.name`, [req.company])]);
    res.json({ tasks: tasks.rows, branches: branches.rows, users: users.rows });
  });
  app.post('/api/panel/tasks', json, async (req, res) => {
    const b = req.body ?? {}; const title = str(b.title, 120, 'Görev'); if (!title) throw new HttpError(400, 'Görevi yazın'); const note = str(b.note, 500, 'Açıklama');
    if (b.due_day && (!/^\d{4}-\d{2}-\d{2}$/.test(b.due_day) || Number.isNaN(Date.parse(b.due_day)))) throw new HttpError(400, 'Geçersiz tarih'); if (!Array.isArray(b.restaurant_ids) || !b.restaurant_ids.length || b.restaurant_ids.length > 500) throw new HttpError(400, 'Şube seçin');
    const ids = await ownBranches(db, req, b.restaurant_ids); const user = b.user_id || null; if (user && (ids.length !== 1 || !UUID.test(user) || !(await db.query('select 1 from users where id = $1 and restaurant_id = $2 and active', [user, ids[0]])).rowCount)) throw new HttpError(404, 'Personel bu şubede bulunamadı');
    const by = `${req.panelUser?.name ?? 'Merkez'}${req.panelUser?.name ? ' (Merkez)' : ''}`.slice(0, 90);
    await withTx(db, async (c) => { for (const branch of ids) {
      const { id } = (await c.query('insert into tasks(restaurant_id, user_id, title, note, due_day, created_by) values ($1, $2, $3, $4, $5, $6) returning id', [branch, user, title, note, b.due_day || null, by])).rows[0]; await send(c, branch, 'task', { id, user_id: user, title, note, due_day: b.due_day || null, by });
    } });
    res.status(201).json({ ok: true, count: ids.length });
  });
  app.delete('/api/panel/tasks/:id', async (req, res) => {
    await withTx(db, async (c) => {
      const r = UUID.test(req.params.id) && (await c.query(`update tasks t set status = 'cancelled' from restaurants r where t.id = $1 and r.id = t.restaurant_id and t.status = 'open' and ($2::uuid is null or r.company_id = $2)${only(req)} returning t.restaurant_id`, [req.params.id, req.company])).rows[0];
      if (!r) throw new HttpError(409, 'Görev bitmiş veya kaldırılmış'); await send(c, r.restaurant_id, 'task_cancel', { id: req.params.id });
    });
    res.json({ ok: true });
  });
  app.put('/api/panel/summary/alerts', json, async (req, res) => {
    if (!req.company) throw new HttpError(400, 'Önce firma seçin'); const b = req.body ?? {};
    for (const [k, [, min, max]] of Object.entries(LIMITS)) if (!Number.isInteger(b[k]) || b[k] < min || b[k] > max) throw new HttpError(400, 'Uyarı sınırı hatalı');
    await db.query('update companies set alert_rules = $2 where id = $1', [req.company, JSON.stringify(Object.fromEntries(Object.keys(LIMITS).map((k) => [k, b[k]])))]); res.json({ ok: true });
  });
}
