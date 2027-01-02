// Görevler: müdür veya merkez verir, personel bitirir. user_id boşsa görev bütün şubenindir.
import { HttpError, BUSINESS_DAY_SQL } from '../shared/util.js';
import { uuid, text, dayParam } from './lib.js';
import { need } from './auth.js';

const boss = (req) => req.user.is_owner || req.user.permissions.staff === 'allow';
export const TASK_COUNT = `(select count(*)::int from tasks where status = 'open' and (user_id is null or user_id = $2))`;

export async function addTask(c, t) {
  if (t.user_id && !(await c.query('select 1 from users where id = $1 and active', [t.user_id])).rowCount) throw new HttpError(404, 'Personel bulunamadı');
  return (await c.query('insert into tasks(id, title, note, user_id, due_day, central, created_by) values (coalesce($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6, $7) on conflict (id) do nothing returning id', [t.id ?? null, text(t.title, 120, 'görev'), text(t.note, 500, 'açıklama', false), t.user_id || null, t.due_day || null, t.central === true, t.by])).rows[0];
}
// Telefondan bitirilen görev: merkez zaten bilir, yeniden bildirilmez.
export const finishFromCentral = (db, t) => db.query(`update tasks set status = 'done', done_by = $2, done_note = $3, done_at = $4, reported = true where id = $1 and status = 'open'`, [t.id, t.by, t.note ?? '', t.done_at]);

export function mountTasks(app, db) {
  app.get('/api/tasks', async (req, res) => res.json((await db.query(
    `select t.id, t.title, t.note, t.user_id, u.name user_name, t.due_day::text, t.due_day < ${BUSINESS_DAY_SQL} late, t.central, t.created_by, t.status, t.done_by, t.done_note, t.done_at from tasks t left join users u on u.id = t.user_id
     where (t.status = 'open' or t.done_at > now() - interval '3 days') and ($1 or t.user_id is null or t.user_id = $2) order by t.status desc, t.due_day nulls last, t.created_at limit 200`, [boss(req), req.user.id])).rows));
  app.post('/api/tasks', need('staff'), async (req, res) => {
    const b = req.body ?? {}; res.status(201).json(await addTask(db, { title: b.title, note: b.note, user_id: b.user_id ? uuid(b.user_id) : null, due_day: b.due_day ? await dayParam(db, b.due_day) : null, by: req.user.name }));
  });
  app.post('/api/tasks/:id/done', async (req, res) => {
    const r = await db.query(`update tasks set status = 'done', done_by = $2, done_note = $3, done_at = now() where id = $1 and status = 'open' and ($4 or user_id is null or user_id = $5)`, [uuid(req.params.id), req.user.name, text(req.body?.note, 300, 'not', false), boss(req), req.user.id]);
    if (!r.rowCount) throw new HttpError(409, 'Görev bitmiş veya kaldırılmış'); res.json({ ok: true });
  });
  app.delete('/api/tasks/:id', need('staff'), async (req, res) => {
    const r = await db.query(`delete from tasks where id = $1 and not central and status = 'open'`, [uuid(req.params.id)]); if (!r.rowCount) throw new HttpError(409, 'Merkezin verdiği görevi yalnız merkez kaldırır'); res.json({ ok: true });
  });
}

// Biten merkez görevlerini bildirir.
export async function pushTasks(db, call) {
  const { rows } = await db.query(`select id, done_by, done_note, done_at from tasks where central and status = 'done' and not reported order by done_at limit 200`); if (!rows.length) return;
  await call('/api/sync/tasks', { items: rows }); await db.query('update tasks set reported = true where id = any($1::uuid[])', [rows.map((r) => r.id)]);
}
// Dünün ve bugünün kontrol listeleri; dün satış yoksa şube kapalıydı, eksik sayılmaz.
export const CHECKS = `select d.day::text, l.name, l.per_day, count(r.id)::int done, coalesce(sum(r.problems), 0)::int problems from (values (${BUSINESS_DAY_SQL}), (${BUSINESS_DAY_SQL} - 1)) d(day) join checklists l on l.active and (d.day = ${BUSINESS_DAY_SQL} or (l.created_at at time zone 'Europe/Istanbul')::date <= d.day and exists (select 1 from orders o where o.business_day = d.day))
  left join checklist_runs r on r.checklist_id = l.id and r.business_day = d.day group by d.day, l.id order by 1, 2`;
