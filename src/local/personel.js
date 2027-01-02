// Vardiya planı, izin, avans, puantaj, zimmet ve kontrol listeleri.
import { HttpError, withTx, BUSINESS_DAY_SQL } from '../shared/util.js';
import { MAX_KURUS, uuid, optUuid, int, text, audit, dayParam } from './lib.js';
import { assertOpenDay } from './satinalma.js';
import { need } from './auth.js';
import { takeCash } from './tedarik.js';
import { parseImage, sendImage } from '../shared/image.js';

const IST = `at time zone 'Europe/Istanbul'`;
const time = (v) => { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v ?? '')) throw new HttpError(400, 'Saat 09:00 gibi olmalı'); return v; };
const month = async (db, v) => { const m = v || (await db.query(`select to_char(${BUSINESS_DAY_SQL}, 'YYYY-MM') m`)).rows[0].m; if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new HttpError(400, 'Geçersiz ay'); return `${m}-01`; };

// Personelin girdiği ürünlerin, adisyon indirimi düşülmüş satışı.
const SALES = (user, from, to) => `(select coalesce(round(sum(i.qty * i.unit_price * (1 - coalesce(o.discount_amount, 0)::numeric / nullif(o.subtotal, 0)))), 0)::float8 from order_items i join orders o on o.id = i.order_id${from === 'd.a' ? ', d' : ''} where i.created_by = ${user} and i.status = 'active' and o.status = 'paid' and o.business_day >= ${from} and o.business_day < ${to})`;

export function mountStaff(app, db) {
  // Herkes kendi planını ve bugünkü listeleri görür.
  app.get('/api/my-shifts', async (req, res) => res.json((await db.query(
    `select day::text, kind, to_char(start_time, 'HH24:MI') start_time, to_char(end_time, 'HH24:MI') end_time, note from shift_plans where user_id = $1 and day between ${BUSINESS_DAY_SQL} and ${BUSINESS_DAY_SQL} + 13 order by day`, [req.user.id])).rows));

  // Kendi satış hedefi: hedef verilmemişse boş döner.
  app.get('/api/my-target', async (req, res) => {
    const first = await month(db); res.json((await db.query(`select t.sales_target target, t.target_bonus bonus, ${SALES('t.user_id', '$2::date', "($2::date + interval '1 month')")} sales from staff_terms t where t.user_id = $1 and t.sales_target > 0`, [req.user.id, first])).rows[0] ?? null);
  });
  app.get('/api/shifts', need('staff'), async (req, res) => {
    const start = await dayParam(db, req.query.start);
    const [plans, users] = await Promise.all([
      db.query(`select user_id, day::text, kind, to_char(start_time, 'HH24:MI') start_time, to_char(end_time, 'HH24:MI') end_time, note from shift_plans where day between $1::date and $1::date + 6`, [start]),
      db.query('select id, name from users where active order by name')]);
    res.json({ start, plans: plans.rows, users: users.rows });
  });
  app.put('/api/shifts', need('staff'), async (req, res) => {
    const b = req.body ?? {}; const user = uuid(b.user_id); const day = await dayParam(db, b.day);
    if (!b.kind) { await db.query('delete from shift_plans where user_id = $1 and day = $2', [user, day]); return res.json({ ok: true }); }
    if (!['work', 'off', 'annual', 'sick'].includes(b.kind)) throw new HttpError(400, 'Geçersiz plan türü');
    const work = b.kind === 'work';
    if (!(await db.query('select 1 from users where id = $1', [user])).rowCount) throw new HttpError(404, 'Personel bulunamadı');
    await db.query(`insert into shift_plans(user_id, day, kind, start_time, end_time, note) values ($1, $2, $3, $4, $5, $6)
      on conflict (user_id, day) do update set kind = excluded.kind, start_time = excluded.start_time, end_time = excluded.end_time, note = excluded.note`,
    [user, day, b.kind, work ? time(b.start_time) : null, work ? time(b.end_time) : null, text(b.note, 100, 'not', false)]);
    res.json({ ok: true });
  });
  // Haftayı bir sonraki haftaya kopyalar; dolu günlere dokunmaz.
  app.post('/api/shifts/copy', need('staff'), async (req, res) => {
    const start = await dayParam(db, req.body?.start);
    const r = await db.query(`insert into shift_plans(user_id, day, kind, start_time, end_time, note) select user_id, day + 7, kind, start_time, end_time, note from shift_plans
      where day between $1::date and $1::date + 6 and kind in ('work', 'off') on conflict (user_id, day) do nothing`, [start]);
    res.json({ copied: r.rowCount });
  });

  // Aylık puantaj ve hakediş özeti. Bordro değildir: vergi, SGK ve fazla mesai hesabı içermez.
  app.get('/api/payroll', need('staff'), async (req, res) => {
    const first = await month(db, req.query.month);
    const { rows } = await db.query(`with d as (select $1::date a, ($1::date + interval '1 month')::date b)
      select u.id, u.name, t.pay_type, t.amount, coalesce(t.sales_target, 0) sales_target, coalesce(t.target_bonus, 0) target_bonus,
        exists (select 1 from staff_payments s, d where s.user_id = u.id and s.target_month = d.a) bonus_given,
        (select coalesce(sum(o.discount_amount), 0)::float8 from staff_meals m join orders o on o.id = m.order_id, d where m.user_id = u.id and o.status in ('paid', 'refunded') and o.business_day >= d.a and o.business_day < d.b) meals,
        (select coalesce(round((sum(extract(epoch from coalesce(e.out_at, now()) - e.in_at)) / 3600)::numeric, 2), 0)::float from time_entries e, d where e.user_id = u.id and (e.in_at ${IST})::date >= d.a and (e.in_at ${IST})::date < d.b) hours,
        (select count(distinct (e.in_at ${IST})::date)::int from time_entries e, d where e.user_id = u.id and (e.in_at ${IST})::date >= d.a and (e.in_at ${IST})::date < d.b) days,
        (select count(*) filter (where kind = 'annual')::int from shift_plans p, d where p.user_id = u.id and p.day >= d.a and p.day < d.b) annual,
        (select count(*) filter (where kind = 'sick')::int from shift_plans p, d where p.user_id = u.id and p.day >= d.a and p.day < d.b) sick,
        -- Planlandığı gün, başlangıçtan 15 dakikadan geç giriş yapan veya hiç gelmeyen.
        (select count(*)::int from shift_plans p, d where p.user_id = u.id and p.kind = 'work' and p.day >= d.a and p.day < d.b and (p.day + p.start_time) ${IST} < now() - interval '15 minutes'
          and not exists (select 1 from time_entries e where e.user_id = u.id and e.in_at between ((p.day + p.start_time) ${IST}) - interval '3 hours' and ((p.day + p.start_time) ${IST}) + interval '15 minutes')) late,
        (select coalesce(json_object_agg(kind, total), '{}') from (select kind, sum(amount)::float8 total from staff_payments s, d where s.user_id = u.id and s.day >= d.a and s.day < d.b group by 1) x) paid,
        ${SALES('u.id', 'd.a', 'd.b')} sales
      from users u left join staff_terms t on t.user_id = u.id where u.active or exists (select 1 from staff_payments s, d where s.user_id = u.id and s.day >= d.a and s.day < d.b) order by u.name`, [first]);
    res.json({ month: first.slice(0, 7), staff: rows.map((r) => {
      const earned = r.pay_type === 'hourly' ? Math.round(r.hours * r.amount) : r.pay_type === 'monthly' ? r.amount : 0; const p = r.paid;
      return { ...r, earned, due: earned + (p.bonus ?? 0) - (p.deduction ?? 0) - (p.advance ?? 0) - (p.salary ?? 0) };
    }) });
  });
  app.put('/api/staff/:id/terms', need('staff'), async (req, res) => {
    const id = uuid(req.params.id); const { pay_type: type } = req.body ?? {};
    if (!['monthly', 'hourly'].includes(type)) throw new HttpError(400, 'Geçersiz ücret türü');
    const f = [id, type, int(req.body.amount, 0, MAX_KURUS, 'ücret'), int(req.body.sales_target ?? 0, 0, 2_000_000_000, 'satış hedefi'), int(req.body.target_bonus ?? 0, 0, MAX_KURUS, 'ödül')];
    await withTx(db, async (c) => {
      const u = (await c.query('select name from users where id = $1', [id])).rows[0]; if (!u) throw new HttpError(404, 'Personel bulunamadı');
      await c.query('insert into staff_terms(user_id, pay_type, amount, sales_target, target_bonus) values ($1, $2, $3, $4, $5) on conflict (user_id) do update set pay_type = excluded.pay_type, amount = excluded.amount, sales_target = excluded.sales_target, target_bonus = excluded.target_bonus', f);
      await audit(c, req, 'staff_terms', null, { name: u.name });
    });
    res.json({ ok: true });
  });
  // Hedefini tutturana ödül: prim olarak o aya yazılır, aynı aya ikinci kez yazılmaz.
  app.post('/api/staff/:id/target-bonus', need('staff'), async (req, res) => {
    const id = uuid(req.params.id); const first = await month(db, req.body?.month);
    await withTx(db, async (c) => {
      const t = (await c.query(`select u.name, t.sales_target, t.target_bonus, ${SALES('u.id', '$2::date', "($2::date + interval '1 month')")} sales, least(${BUSINESS_DAY_SQL}, ($2::date + interval '1 month - 1 day')::date)::text as day, $2::date > ${BUSINESS_DAY_SQL} future from users u join staff_terms t on t.user_id = u.id where u.id = $1 for update of t`, [id, first])).rows[0];
      if (!t?.sales_target || !t.target_bonus) throw new HttpError(409, 'Önce satış hedefi ve ödül tutarını yazın'); if (t.future || t.sales < t.sales_target) throw new HttpError(409, 'Satış hedefi henüz tutmadı'); await assertOpenDay(c, t.day);
      const r = await c.query(`insert into staff_payments(user_id, kind, amount, day, note, by_user, target_month) values ($1, 'bonus', $2, $3, 'Satış hedefi ödülü', $4, $5) on conflict (user_id, target_month) where target_month is not null do nothing`, [id, t.target_bonus, t.day, req.user.id, first]);
      if (!r.rowCount) throw new HttpError(409, 'Bu ayın ödülü zaten yazılmış'); await audit(c, req, 'target_bonus', null, { name: t.name });
    });
    res.status(201).json({ ok: true });
  });
  app.post('/api/staff/:id/payments', need('staff'), async (req, res) => {
    const id = uuid(req.params.id); const b = req.body ?? {};
    if (!['advance', 'salary', 'bonus', 'deduction'].includes(b.kind)) throw new HttpError(400, 'Geçersiz kayıt türü');
    const amount = int(b.amount, 1, MAX_KURUS, 'tutar'); const money = ['advance', 'salary'].includes(b.kind);
    if (money && !['cash', 'bank'].includes(b.method)) throw new HttpError(400, 'Geçersiz ödeme türü');
    const day = await dayParam(db, b.day); const note = text(b.note, 200, 'not', false);
    await withTx(db, async (c) => {
      const u = (await c.query('select name from users where id = $1', [id])).rows[0]; if (!u) throw new HttpError(404, 'Personel bulunamadı');
      await assertOpenDay(c, day); if (money) await takeCash(c, b.method, amount, `${b.kind === 'advance' ? 'Avans' : 'Maaş'}: ${u.name}`, req.user.id, day);
      await c.query('insert into staff_payments(user_id, kind, amount, day, method, note, by_user) values ($1, $2, $3, $4, $5, $6, $7)', [id, b.kind, amount, day, money ? b.method : null, note, req.user.id]);
      // Kasa hareketi görünür; kime ne kadar ödendiği merkeze giden işlem kaydında yer almaz.
      await audit(c, req, 'staff_payment', null, { kind: b.kind });
    });
    res.status(201).json({ ok: true });
  });

  // Demirbaş ve zimmet -----------------------------------------------------------------
  const asset = (b = {}) => { const user = optUuid(b.user_id); return [text(b.name, 80, 'demirbaş adı'), text(b.serial, 60, 'seri no', false), text(b.place, 60, 'yer', false), user, text(b.note, 200, 'not', false), b.active !== false]; };
  app.get('/api/assets', need('staff'), async (req, res) => res.json((await db.query(`select a.id, a.name, a.serial, a.place, a.user_id, a.given_on::text, a.note, a.active, u.name user_name from assets a left join users u on u.id = a.user_id order by a.active desc, a.name limit 1000`)).rows));
  app.post('/api/assets', need('staff'), async (req, res) => res.status(201).json((await db.query(`insert into assets(name, serial, place, user_id, note, active, given_on) values ($1, $2, $3, $4, $5, $6, case when $4::uuid is not null then ${BUSINESS_DAY_SQL} end) returning id`, asset(req.body))).rows[0]));
  app.put('/api/assets/:id', need('staff'), async (req, res) => {
    const r = await db.query(`update assets set given_on = case when $4::uuid is null then null when user_id is distinct from $4 then ${BUSINESS_DAY_SQL} else given_on end, name = $1, serial = $2, place = $3, user_id = $4, note = $5, active = $6 where id = $7 returning id`, [...asset(req.body), uuid(req.params.id)]);
    if (!r.rowCount) throw new HttpError(404, 'Demirbaş bulunamadı');
    res.json(r.rows[0]);
  });

  // Kontrol listeleri (açılış, kapanış, dolap sıcaklığı) ---------------------------------
  const checklist = (b = {}) => {
    if (!Array.isArray(b.items) || !b.items.length || b.items.length > 60) throw new HttpError(400, 'Listeye en az bir madde yazın');
    const items = b.items.map((i) => {
      if (i?.kind !== 'number') return { label: text(i?.label, 120, 'madde'), kind: 'check', ...(i.photo === true && { photo: true }) };
      const [min, max] = [i.min, i.max].map((v) => { if (v != null && (typeof v !== 'number' || !Number.isFinite(v))) throw new HttpError(400, 'Sınır sayı olmalı'); return v ?? null; });
      if (min !== null && max !== null && min > max) throw new HttpError(400, `${i.label}: alt sınır üst sınırdan büyük`);
      return { label: text(i.label, 120, 'madde'), kind: 'number', min, max, ...(i.photo === true && { photo: true }) };
    });
    return [text(b.name, 60, 'liste adı'), JSON.stringify(items), int(b.per_day ?? 1, 1, 24, 'günlük sayı'), b.active !== false];
  };
  app.get('/api/checklists', async (req, res) => {
    const day = await dayParam(db, req.query.day);
    const [lists, runs] = await Promise.all([db.query('select id, name, items, per_day, active from checklists order by active desc, name'),
      db.query(`select r.id, r.checklist_id, (select coalesce(json_agg(json_build_object('id', f.id, 'item', f.item) order by f.item), '[]') from checklist_photos f where f.run_id = r.id) photos, r.answers, r.problems, r.created_at, u.name user_name from checklist_runs r join users u on u.id = r.user_id where r.business_day = $1 order by r.created_at desc`, [day])]);
    res.json({ day, lists: lists.rows, runs: runs.rows });
  });
  app.post('/api/checklists', need('staff'), async (req, res) => res.status(201).json((await db.query('insert into checklists(name, items, per_day, active) values ($1, $2, $3, $4) returning id', checklist(req.body))).rows[0]));
  app.put('/api/checklists/:id', need('staff'), async (req, res) => {
    const r = await db.query('update checklists set name = $1, items = $2, per_day = $3, active = $4 where id = $5 returning id', [...checklist(req.body), uuid(req.params.id)]);
    if (!r.rowCount) throw new HttpError(404, 'Liste bulunamadı');
    res.json(r.rows[0]);
  });
  // Yanıtlar o günkü maddelerle birlikte saklanır; liste sonradan değişse de kayıt bozulmaz.
  app.post('/api/checklists/:id/runs', async (req, res) => {
    const l = (await db.query('select * from checklists where id = $1 and active', [uuid(req.params.id)])).rows[0];
    if (!l) throw new HttpError(404, 'Liste bulunamadı');
    if (!Array.isArray(req.body?.answers) || req.body.answers.length !== l.items.length) throw new HttpError(409, 'Liste değişmiş, yeniden açın');
    const answers = l.items.map((i, n) => {
      const a = req.body.answers[n] ?? {}; const note = text(a.note, 200, 'açıklama', false);
      if (i.kind === 'check') return { ...i, value: a.value === true, ok: a.value === true, note };
      if (typeof a.value !== 'number' || !Number.isFinite(a.value)) throw new HttpError(400, `${i.label}: değeri yazın`);
      return { ...i, value: a.value, ok: (i.min === null || a.value >= i.min) && (i.max === null || a.value <= i.max), note };
    });
    const bad = answers.find((a) => !a.ok && !a.note);
    if (bad) throw new HttpError(400, `${bad.label}: ${bad.kind === 'check' ? 'yapılmadıysa' : 'değer sınır dışında,'} açıklama yazın`);
    const problems = answers.filter((a) => !a.ok).length;
    const r = await db.query(`insert into checklist_runs(checklist_id, business_day, user_id, answers, problems) values ($1, ${BUSINESS_DAY_SQL}, $2, $3, $4) returning id`, [l.id, req.user.id, JSON.stringify(answers), problems]);
    res.status(201).json({ ...r.rows[0], problems });
  });

  // Fotoğraf, listeyi dolduran kişi tarafından kayıttan hemen sonra eklenir. 90 günden eskisi silinir; yedek şişmez.
  app.post('/api/checklist-runs/:id/photos', async (req, res) => {
    const r = (await db.query(`select user_id, answers, created_at > now() - interval '30 minutes' fresh from checklist_runs where id = $1`, [uuid(req.params.id)])).rows[0];
    if (!r) throw new HttpError(404, 'Kayıt bulunamadı');
    if (r.user_id !== req.user.id || !r.fresh) throw new HttpError(403, 'Fotoğraf yalnızca listeyi dolduran kişi tarafından hemen eklenebilir');
    const item = int(req.body?.item, 0, r.answers.length - 1, 'madde'); const { data } = parseImage(req.body.data);
    if ((await db.query('select 1 from checklist_photos where run_id = $1 and item = $2', [req.params.id, item])).rowCount) throw new HttpError(409, 'Bu maddenin fotoğrafı var');
    await db.query(`delete from checklist_photos where created_at < now() - interval '90 days'`);
    await db.query('insert into checklist_photos(run_id, item, data) values ($1, $2, $3)', [req.params.id, item, data]);
    res.status(201).json({ ok: true });
  });
  app.get('/api/checklist-photos/:id', async (req, res) => {
    sendImage(res, (await db.query('select data from checklist_photos where id = $1', [uuid(req.params.id)])).rows[0], 'private');
  });
}
