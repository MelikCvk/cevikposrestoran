// Merkez personel: bütün şubelerin vardiyası, şu an çalışanlar, izin istekleri ve personelin kendi telefon sayfası (/personel/).
import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { HttpError, withTx } from '../shared/util.js';
import { rateLimit } from '../shared/incoming.js';
import { ownBranches, only } from './firma.js';
import { phoneTasks, finishByPhone } from './gorev.js';

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i; const DAY = /^\d{4}-\d{2}-\d{2}$/; const HEX = /^[0-9a-f]{64}$/;
const id = (v) => { if (typeof v !== 'string' || !UUID.test(v)) throw new HttpError(400, 'Geçersiz kayıt'); return v; };
const day = (v) => { if (typeof v !== 'string' || !DAY.test(v) || Number.isNaN(Date.parse(v))) throw new HttpError(400, 'Geçersiz tarih'); return v; };
const str = (v, max) => { const s = typeof v === 'string' ? v.trim() : ''; if (s.length > max) throw new HttpError(400, 'Yazı çok uzun'); return s; };
const sha = (s) => createHash('sha256').update(s).digest('hex');
const KINDS = ['off', 'annual', 'sick'];
const TODAY = `(now() at time zone 'Europe/Istanbul')::date`;

export function mountStaffSync(sync, db) {
  sync.post('/staff', async (req, res) => {
    const b = req.body ?? {}; const me = req.restaurant.id; const lists = ['plans', 'hours', 'working', 'links', 'leaves'].map((k) => b[k]);
    if (lists.some((x) => !Array.isArray(x) || x.length > 20_000) || lists.flat().some((x) => !UUID.test(x?.user_id ?? '')) || b.links.some((x) => !HEX.test(x.token_hash ?? ''))) throw new HttpError(400, 'Geçersiz personel özeti');
    await withTx(db, async (c) => {
      await c.query('insert into staff_snapshots values ($1, $2, now()) on conflict (restaurant_id) do update set data = excluded.data, updated_at = now()', [me, JSON.stringify({ plans: b.plans, hours: b.hours, working: b.working, checks: Array.isArray(b.checks) ? b.checks.slice(0, 200) : [] })]);
      await c.query('delete from staff_links where restaurant_id = $1', [me]);
      for (const l of b.links) await c.query('insert into staff_links values ($1, $2, $3) on conflict do nothing', [l.token_hash, me, l.user_id]);
      for (const l of b.leaves) await c.query(`insert into leave_requests(id, restaurant_id, user_id, kind, from_day, to_day, note, status, decided_by, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        on conflict (id) do update set status = excluded.status, decided_by = excluded.decided_by where leave_requests.restaurant_id = excluded.restaurant_id`, [id(l.id), me, l.user_id, l.kind, day(l.from_day), day(l.to_day), str(l.note, 200), l.status, l.decided_by ?? null, l.created_at]);
    });
    res.json({ ok: true });
  });
}

// Personelin telefondan açtığı sayfa. Anahtar adresin # kısmındadır; sunucu kayıtlarına düşmez.
export function mountStaffPage(app, db) {
  app.use('/personel', express.static(fileURLToPath(new URL('./personel', import.meta.url))));
  const api = express.Router(); const limit = rateLimit(30, 15 * 60_000, true); api.use(express.json({ limit: '10kb' }));
  api.use(limit, async (req, res, next) => {
    const token = /^Bearer ([\w-]{20,64})$/.exec(req.get('authorization') ?? '')?.[1];
    req.staff = token && (await db.query(`select l.user_id, l.restaurant_id, u.name, r.name restaurant, s.data, s.updated_at from staff_links l join restaurants r on r.id = l.restaurant_id and r.active join users u on u.restaurant_id = l.restaurant_id and u.id = l.user_id and u.active left join staff_snapshots s on s.restaurant_id = l.restaurant_id where l.token_hash = $1`, [sha(token)])).rows[0];
    if (!req.staff) { limit.hit(req.ip); throw new HttpError(401, 'Bu bağlantı geçersiz veya kapatılmış. Müdürünüzden yenisini isteyin.'); } next();
  });
  const lastClock = async (s) => (await db.query(`select payload->>'action' "action", created_at at, done_at is not null done, error from commands where restaurant_id = $1 and type = 'clock' and payload->>'user_id' = $2 and created_at > now() - interval '12 hours' order by created_at desc limit 1`, [s.restaurant_id, s.user_id])).rows[0] ?? null;
  // Kodun doğruluğunu şubenin kasası denetler; merkez yalnız iletir.
  api.post('/mesai', async (req, res) => {
    const s = req.staff; const { action, code } = req.body ?? {}; if (!['in', 'out'].includes(action) || typeof code !== 'string' || !/^[0-9a-z]{4,10}\.[\w-]{20}$/.test(code)) throw new HttpError(400, 'Karekod okunamadı, yeniden okutun');
    await withTx(db, async (c) => {
      await c.query('select pg_advisory_xact_lock(hashtext($1))', [s.user_id]);
      if (!(await c.query(`select 1 from restaurants where id = $1 and last_seen_at > now() - interval '3 minutes'`, [s.restaurant_id])).rowCount) throw new HttpError(409, 'Şubenin internet bağlantısı yok. Mesainizi kasadan başlatın veya bitirin.');
      if ((await lastClock(s))?.done === false) throw new HttpError(409, 'Önceki okutmanız işleniyor, birkaç saniye bekleyin');
      await c.query(`insert into commands(restaurant_id, type, payload) values ($1, 'clock', $2)`, [s.restaurant_id, JSON.stringify({ user_id: s.user_id, action, code, at: new Date().toISOString() })]);
    });
    res.status(201).json({ ok: true });
  });
  api.get('/', async (req, res) => {
    const s = req.staff; const own = (k) => (s.data?.[k] ?? []).filter((x) => x.user_id === s.user_id).map(({ user_id: _, ...x }) => x);
    const [{ d }, leaves] = [(await db.query(`select ${TODAY}::text d`)).rows[0], (await db.query('select id, kind, from_day::text, to_day::text, note, status, decided_by from leave_requests where restaurant_id = $1 and user_id = $2 order by created_at desc limit 20', [s.restaurant_id, s.user_id])).rows];
    res.json({ name: s.name, restaurant: s.restaurant, today: d, updated_at: s.updated_at, plans: own('plans').filter((p) => p.day >= d), hours: own('hours'), working: own('working')[0]?.in_at ?? null, clock: await lastClock(s), leaves, tasks: await phoneTasks(db, s) });
  });
  api.post('/gorev/:id', async (req, res) => { await finishByPhone(db, req.staff, req.params.id, req.body?.note); res.json({ ok: true }); });
  api.post('/izin', async (req, res) => {
    const b = req.body ?? {}; const s = req.staff; const [from, to] = [day(b.from_day), day(b.to_day || b.from_day)]; if (!KINDS.includes(b.kind)) throw new HttpError(400, 'İzin türünü seçin');
    if (to < from) throw new HttpError(400, 'Bitiş günü başlangıçtan önce olamaz'); if ((Date.parse(to) - Date.parse(from)) / 86400_000 >= 60) throw new HttpError(400, 'Tek istek en çok 60 gün olabilir');
    const l = { id: randomUUID(), user_id: s.user_id, kind: b.kind, from_day: from, to_day: to, note: str(b.note, 200) };
    await withTx(db, async (c) => {
      await c.query('select pg_advisory_xact_lock(hashtext($1))', [s.user_id]); // aynı anda iki istek
      if ((await c.query(`select 1 from leave_requests where restaurant_id = $1 and user_id = $2 and status <> 'rejected' and from_day <= $4 and to_day >= $3`, [s.restaurant_id, s.user_id, from, to])).rowCount) throw new HttpError(409, 'Bu günler için zaten bir izin isteğiniz var');
      if ((await c.query(`select count(*)::int n from leave_requests where restaurant_id = $1 and user_id = $2 and status = 'pending'`, [s.restaurant_id, s.user_id])).rows[0].n >= 10) throw new HttpError(409, 'Önce bekleyen isteklerinizin yanıtlanmasını bekleyin');
      await c.query('insert into leave_requests(id, restaurant_id, user_id, kind, from_day, to_day, note) values ($1, $2, $3, $4, $5, $6, $7)', [l.id, s.restaurant_id, s.user_id, l.kind, from, to, l.note]);
      await c.query(`insert into commands(restaurant_id, type, payload) values ($1, 'leave_request', $2)`, [s.restaurant_id, JSON.stringify(l)]);
    });
    res.status(201).json({ ok: true });
  });
  app.use('/api/personel', api);
}

export function mountStaffAdmin(app, db) {
  const json = express.json({ limit: '20kb' });
  app.get('/api/panel/staff', async (req, res) => {
    const start = req.query.start ? day(req.query.start) : (await db.query(`select (date_trunc('week', ${TODAY}))::date::text d`)).rows[0].d; const end = new Date(Date.parse(start) + 6 * 86400_000).toISOString().slice(0, 10);
    const [branches, users, leaves, waiting] = await Promise.all([
      db.query(`select r.id, r.name, s.data, s.updated_at from restaurants r left join staff_snapshots s on s.restaurant_id = r.id where r.active and ($1::uuid is null or r.company_id = $1)${only(req)} order by r.name`, [req.company]),
      db.query(`select u.id, u.restaurant_id, u.name, o.name role from users u join restaurants r on r.id = u.restaurant_id left join roles o on o.restaurant_id = u.restaurant_id and o.id = u.role_id where u.active and r.active and ($1::uuid is null or r.company_id = $1)${only(req)} order by u.name`, [req.company]),
      db.query(`select l.id, l.kind, l.from_day::text, l.to_day::text, (l.to_day - l.from_day + 1) days, l.note, l.status, l.decided_by, l.created_at, u.name, r.name branch, exists (select 1 from commands k where k.restaurant_id = r.id and k.type = 'leave_decision' and k.payload->>'id' = l.id::text and k.done_at is null) sending
        from leave_requests l join restaurants r on r.id = l.restaurant_id join users u on u.restaurant_id = l.restaurant_id and u.id = l.user_id where ($1::uuid is null or r.company_id = $1)${only(req)} and (l.status = 'pending' or l.created_at > now() - interval '60 days') order by l.status = 'pending' desc, l.created_at desc limit 200`, [req.company]),
      // Şubeye henüz ulaşmamış plan değişikliği tabloda gösterilir; şube reddettiyse sebebi yazılır.
      db.query(`select k.restaurant_id, k.payload, k.error from commands k join restaurants r on r.id = k.restaurant_id where k.type in ('shift_plan', 'leave_decision') and ($1::uuid is null or r.company_id = $1)${only(req)} and (k.done_at is null or k.done_at > now() - interval '1 minute' or (k.error is not null and k.done_at > now() - interval '1 day')) order by k.created_at`, [req.company])]);
    res.json({ start, branches: branches.rows.map((r) => {
      const mine = waiting.rows.filter((w) => w.restaurant_id === r.id); const plans = new Map((r.data?.plans ?? []).filter((p) => p.day >= start && p.day <= end).map((p) => [`${p.user_id}|${p.day}`, p]));
      for (const w of mine) if (!w.error && w.payload.day >= start && w.payload.day <= end) plans.set(`${w.payload.user_id}|${w.payload.day}`, { ...w.payload, pending: true });
      return { id: r.id, name: r.name, updated_at: r.updated_at, error: mine.filter((w) => w.error).at(-1)?.error ?? null, users: users.rows.filter((u) => u.restaurant_id === r.id).map(({ restaurant_id: _, ...u }) => u), plans: [...plans.values()].filter((p) => p.kind), working: r.data?.working ?? [], hours: (r.data?.hours ?? []).filter((x) => x.day >= start && x.day <= end) };
    }), leaves: leaves.rows });
  });
  app.put('/api/panel/staff/plan', json, async (req, res) => {
    const b = req.body ?? {}; const [branch] = await ownBranches(db, req, [id(b.restaurant_id)]); const time = (v) => { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v ?? '')) throw new HttpError(400, 'Saat 09:00 gibi olmalı'); return v; };
    if (b.kind && !['work', ...KINDS].includes(b.kind)) throw new HttpError(400, 'Geçersiz plan türü');
    if (!(await db.query('select 1 from users where restaurant_id = $1 and id = $2 and active', [branch, id(b.user_id)])).rowCount) throw new HttpError(404, 'Personel bulunamadı');
    const p = { user_id: b.user_id, day: day(b.day), kind: b.kind || null, start_time: b.kind === 'work' ? time(b.start_time) : null, end_time: b.kind === 'work' ? time(b.end_time) : null, note: str(b.note, 100) };
    await db.query(`insert into commands(restaurant_id, type, payload) values ($1, 'shift_plan', $2)`, [branch, JSON.stringify(p)]); res.json({ ok: true });
  });
  app.post('/api/panel/staff/leaves/:id/:action', json, async (req, res) => {
    const ok = req.params.action === 'approve'; if (!ok && req.params.action !== 'reject') throw new HttpError(404, 'Bulunamadı');
    const l = (await db.query(`select l.restaurant_id, l.status from leave_requests l join restaurants r on r.id = l.restaurant_id where l.id = $1 and ($2::uuid is null or r.company_id = $2)${only(req)}`, [id(req.params.id), req.company])).rows[0];
    if (!l) throw new HttpError(404, 'İstek bulunamadı'); if (l.status !== 'pending') throw new HttpError(409, 'Bu istek zaten yanıtlanmış');
    await db.query(`insert into commands(restaurant_id, type, payload) values ($1, 'leave_decision', $2)`, [l.restaurant_id, JSON.stringify({ id: req.params.id, approve: ok, by: `${req.panelUser?.name ?? 'Merkez'} (merkez)` })]); res.json({ ok: true });
  });
}
