// İzin istekleri, personelin telefon sayfası bağlantısı ve vardiya özetinin merkeze gönderilmesi.
import { createHash, randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { HttpError, withTx, BUSINESS_DAY_SQL } from '../shared/util.js';
import { uuid, text, audit, getSettings, dayParam } from './lib.js';
import { need } from './auth.js';
import { CHECKS } from './gorev.js';
import { moduleOpen } from './public/moduller.js';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const KINDS = ['off', 'annual', 'sick']; const MAX_DAYS = 60;
const LEAVES = `select l.id, l.user_id, u.name user_name, l.kind, l.from_day::text, l.to_day::text, (l.to_day - l.from_day + 1) days, l.note, l.status, l.decided_by, l.created_at from leave_requests l join users u on u.id = l.user_id`;

// Onaylanan izin vardiya planına işlenir; o günlerdeki çalışma planının yerine geçer. İlk karar geçerlidir.
export async function decideLeave(c, id, approve, by) {
  const l = (await c.query(`update leave_requests set status = $2, decided_by = $3, decided_at = now() where id = $1 and status = 'pending' returning user_id, kind, from_day, to_day`, [id, approve ? 'approved' : 'rejected', by])).rows[0]; if (!l) return null;
  if (approve) await c.query(`insert into shift_plans(user_id, day, kind, note) select $1, d::date, $2, 'İzin isteği' from generate_series($3::date, $4::date, interval '1 day') d
    on conflict (user_id, day) do update set kind = excluded.kind, start_time = null, end_time = null, note = excluded.note`, [l.user_id, l.kind, l.from_day, l.to_day]);
  return l;
}
export async function addLeave(c, { id = null, user_id: user, kind, from_day: from, to_day: to, note = '' }) {
  if (!KINDS.includes(kind)) throw new HttpError(400, 'İzin türünü seçin');
  if ((Date.parse(to) - Date.parse(from)) / 86400_000 + 1 > MAX_DAYS) throw new HttpError(400, `Tek istek en çok ${MAX_DAYS} gün olabilir`); if (to < from) throw new HttpError(400, 'Bitiş günü başlangıçtan önce olamaz');
  if (!(await c.query('select 1 from users where id = $1 and active for update', [user])).rowCount) throw new HttpError(404, 'Personel bulunamadı');
  if ((await c.query(`select 1 from leave_requests where user_id = $1 and status <> 'rejected' and id is distinct from $4 and from_day <= $3 and to_day >= $2`, [user, from, to, id])).rowCount) throw new HttpError(409, 'Bu günler için zaten bir izin isteği var');
  return (await c.query('insert into leave_requests(id, user_id, kind, from_day, to_day, note) values (coalesce($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6) on conflict (id) do nothing returning id', [id, user, kind, from, to, note])).rows[0];
}

export function mountLeaves(app, db) {
  app.get('/api/my-leaves', async (req, res) => res.json((await db.query(`${LEAVES} where l.user_id = $1 order by l.created_at desc limit 20`, [req.user.id])).rows));
  app.post('/api/my-leaves', async (req, res) => {
    const b = req.body ?? {}; const from = await dayParam(db, b.from_day); const to = await dayParam(db, b.to_day || from);
    res.status(201).json(await withTx(db, (c) => addLeave(c, { user_id: req.user.id, kind: b.kind, from_day: from, to_day: to, note: text(b.note, 200, 'not', false) })));
  });
  app.get('/api/leaves', need('staff'), async (req, res) => {
    const [list, links, used] = await Promise.all([db.query(`${LEAVES} where l.status = 'pending' or l.created_at > now() - interval '90 days' order by l.status = 'pending' desc, l.created_at desc limit 100`), db.query('select user_id from staff_links'),
      db.query(`select user_id, count(*)::int days from shift_plans where kind = 'annual' and day >= date_trunc('year', ${BUSINESS_DAY_SQL}) and day < date_trunc('year', ${BUSINESS_DAY_SQL}) + interval '1 year' group by 1`)]);
    res.json({ list: list.rows, phones: links.rows.map((r) => r.user_id), annual: Object.fromEntries(used.rows.map((r) => [r.user_id, r.days])) });
  });
  app.post('/api/leaves/:id/:action', need('staff'), async (req, res) => {
    const ok = req.params.action === 'approve'; if (!ok && req.params.action !== 'reject') throw new HttpError(404, 'Bulunamadı');
    await withTx(db, async (c) => { const l = await decideLeave(c, uuid(req.params.id), ok, req.user.name); if (!l) throw new HttpError(409, 'Bu istek zaten yanıtlanmış'); const u = (await c.query('select name from users where id = $1', [l.user_id])).rows[0]; await audit(c, req, 'leave_decision', null, { name: u.name, reason: ok ? 'Onaylandı' : 'Reddedildi' }); });
    res.json({ ok: true });
  });
  // Bağlantı yalnız bu yanıtta görünür; yeniden oluşturulunca eskisi kapanır.
  app.post('/api/staff/:id/phone', need('staff'), async (req, res) => {
    const id = uuid(req.params.id); const base = (await getSettings(db)).public_url; if (!base) throw new HttpError(409, 'Bunun için merkeze bağlı olmak gerekir');
    if (!(await db.query('select 1 from users where id = $1 and active', [id])).rowCount) throw new HttpError(404, 'Personel bulunamadı');
    const token = randomBytes(24).toString('base64url'); await db.query('insert into staff_links(user_id, token_hash) values ($1, $2) on conflict (user_id) do update set token_hash = excluded.token_hash, created_at = now()', [id, sha(token)]);
    const url = `${new URL(base).origin}/personel/#${token}`; res.json({ url, svg: await QRCode.toString(url, { type: 'svg', margin: 1 }) });
  });
  app.delete('/api/staff/:id/phone', need('staff'), async (req, res) => { await db.query('delete from staff_links where user_id = $1', [uuid(req.params.id)]); res.json({ ok: true }); });
}

// Değiştikçe merkeze gider. Ücret, avans ve bordro gönderilmez.
export async function pushStaff(db, call, s) {
  const open = moduleOpen(s, 'staff'); const q = async (sql) => (open ? (await db.query(sql)).rows : []);
  const [plans, hours, working, links, leaves, checks] = await Promise.all([
    q(`select p.user_id, p.day::text, p.kind, to_char(p.start_time, 'HH24:MI') start_time, to_char(p.end_time, 'HH24:MI') end_time, p.note from shift_plans p join users u on u.id = p.user_id and u.active where p.day between ${BUSINESS_DAY_SQL} - 14 and ${BUSINESS_DAY_SQL} + 60 order by p.day, p.user_id`),
    q(`select user_id, (in_at at time zone 'Europe/Istanbul')::date::text as day, round((sum(extract(epoch from out_at - in_at)) / 3600)::numeric, 2)::float hours from time_entries where out_at is not null and in_at > now() - interval '62 days' group by 1, 2 order by 2, 1`),
    q('select user_id, in_at from time_entries where out_at is null order by in_at'), q('select l.user_id, l.token_hash from staff_links l join users u on u.id = l.user_id and u.active order by 1'),
    q(`select id, user_id, kind, from_day::text, to_day::text, note, status, decided_by, created_at from leave_requests where created_at > now() - interval '180 days' order by created_at`), q(CHECKS)]);
  const data = { plans, hours, working, links, leaves, checks }; const hash = sha(JSON.stringify(data)); if (hash === s.staff_sent || (!s.staff_sent && !Object.values(data).some((x) => x.length))) return;
  await call('/api/sync/staff', data);
  await db.query(`insert into settings values ('staff_sent', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify(hash)]);
}
