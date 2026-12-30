// Bordro ekranı: yılın oranları, personelin ücreti ve aylık bordrolar. SGK ve vergi beyanı buradan verilmez.
import { HttpError, withTx } from '../shared/util.js';
import { MAX_KURUS, uuid, int, text, audit } from './lib.js';
import { need, ownerOnly } from './auth.js';
import { KNOWN, DRAFT, checkParams, monthly } from '../shared/bordro.js';

const monthOf = (v) => { if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(v ?? '')) throw new HttpError(400, 'Geçersiz ay'); return { first: `${v}-01`, year: Number(v.slice(0, 4)), month: Number(v.slice(5)) }; };
const cell = (v) => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) && typeof v !== 'number' ? `'${s}` : s).replace(/"/g, '""')}"`; };
const plain = (k) => (k / 100).toFixed(2).replace('.', ',');
const COLUMNS = [['Brüt kazanç', 'total'], ['SGK matrahı', 'sgk_base'], ['SGK işçi', 'sgk'], ['İşsizlik işçi', 'unemployment'], ['Vergi matrahı', 'tax_base'], ['Kümülatif matrah', 'cumulative'], ['Gelir vergisi', 'tax'], ['Gelir vergisi istisnası', 'tax_exempt'], ['Damga vergisi', 'stamp'], ['Damga istisnası', 'stamp_exempt'], ['Net', 'net'], ['SGK işveren', 'employer_sgk'], ['İşsizlik işveren', 'employer_unemployment'], ['İşverene maliyet', 'cost']];

export function mountPayroll(app, db) {
  const paramsOf = async (c, year) => (await c.query('select params from payroll_years where year = $1', [year])).rows[0]?.params ?? KNOWN[year] ?? null;
  app.get('/api/payslips', need('staff'), async (req, res) => {
    const m = monthOf(req.query.month);
    const [params, staff] = await Promise.all([paramsOf(db, m.year),
      db.query(`select u.id, u.name, p.wage_kind, p.wage, coalesce((select base from payroll_openings o where o.user_id = u.id and o.year = $2), 0)::float8 opening_base, s.id slip_id, s.input, s.result
        from users u left join payroll_profiles p on p.user_id = u.id left join payslips s on s.user_id = u.id and s.month = $1 where u.active or s.id is not null order by u.name`, [m.first, m.year])]);
    res.json({ month: req.query.month, params, draft: params ?? DRAFT[m.year] ?? { ...KNOWN[2026], min_gross: null, brackets: [null, null, null, null] }, staff: staff.rows });
  });
  app.put('/api/payroll-years/:year', ownerOnly, async (req, res) => {
    const year = int(Number(req.params.year), 2026, 2100, 'yıl'); const params = checkParams(req.body);
    await db.query('insert into payroll_years(year, params) values ($1, $2) on conflict (year) do update set params = excluded.params, updated_at = now()', [year, JSON.stringify(params)]);
    await audit(db, req, 'payroll_params', null, { name: String(year) });
    res.json({ ok: true });
  });
  app.put('/api/staff/:id/payroll', need('staff'), async (req, res) => {
    const id = uuid(req.params.id); const b = req.body ?? {};
    if (!['gross', 'net'].includes(b.wage_kind)) throw new HttpError(400, 'Ücret brüt mü net mi seçin');
    const f = [id, b.wage_kind, int(b.wage, 1, MAX_KURUS, 'ücret'), int(b.opening_year, 2026, 2100, 'yıl'), int(b.opening_base ?? 0, 0, 100_000_000_000, 'devreden matrah')];
    const u = (await db.query('select name from users where id = $1', [id])).rows[0]; if (!u) throw new HttpError(404, 'Personel bulunamadı');
    const old = (await db.query(`select coalesce((select base from payroll_openings where user_id = $1 and year = $2), 0)::float8 base, exists (select 1 from payslips where user_id = $1 and extract(year from month) = $2) used`, [id, f[3]])).rows[0];
    if (old.used && old.base !== f[4]) throw new HttpError(409, 'Bu yıl bordro kesilmiş; devreden matrah değiştirilemez');
    await withTx(db, async (c) => {
      await c.query('insert into payroll_profiles(user_id, wage_kind, wage) values ($1, $2, $3) on conflict (user_id) do update set wage_kind = excluded.wage_kind, wage = excluded.wage', f.slice(0, 3));
      await c.query('insert into payroll_openings(user_id, year, base) values ($1, $2, $3) on conflict (user_id, year) do update set base = excluded.base', [id, f[3], f[4]]);
    });
    await audit(db, req, 'staff_terms', null, { name: u.name });
    res.json({ ok: true });
  });
  // preview: true yalnızca hesaplar. Kayıt sırayla yapılır; sonraki ayı kesilmiş bordro değiştirilemez, çünkü vergi dilimi birikerek ilerler.
  app.post('/api/payslips', need('staff'), async (req, res) => {
    const b = req.body ?? {}; const user = uuid(b.user_id); const m = monthOf(b.month);
    const input = { days: int(b.days ?? 30, 0, 30, 'gün'), overtime_hours: b.overtime_hours ?? 0, extra: int(b.extra ?? 0, 0, MAX_KURUS, 'ek ödeme'), note: text(b.note, 200, 'not', false) };
    if (typeof input.overtime_hours !== 'number' || !(input.overtime_hours >= 0 && input.overtime_hours <= 200)) throw new HttpError(400, 'Geçersiz fazla mesai saati');
    const out = await withTx(db, async (c) => {
      const p = await paramsOf(c, m.year); if (!p) throw new HttpError(409, `${m.year} vergi dilimlerini ve asgari ücreti önce onaylayın`);
      const prof = (await c.query('select * from payroll_profiles where user_id = $1 for update', [user])).rows[0]; if (!prof) throw new HttpError(409, 'Önce personelin ücretini yazın');
      if ((await c.query(`select 1 from payslips where user_id = $1 and month > $2 and extract(year from month) = $3`, [user, m.first, m.year])).rowCount) throw new HttpError(409, 'Bu yıl daha sonraki bir ayın bordrosu var; önce onu silin');
      const { before } = (await c.query(`select coalesce(sum((result->>'tax_base')::bigint), 0)::float8 before from payslips where user_id = $1 and month < $2 and extract(year from month) = $3`, [user, m.first, m.year])).rows[0];
      const opening = (await c.query('select base::float8 from payroll_openings where user_id = $1 and year = $2', [user, m.year])).rows[0]?.base ?? 0;
      const cumulative = before + opening;
      // Ücret sonradan artmış olabilir: ekran o ayın ücretini gönderir, göndermezse güncel ücret kullanılır.
      const kind = b.wage_kind ?? prof.wage_kind; if (!['gross', 'net'].includes(kind)) throw new HttpError(400, 'Ücret brüt mü net mi seçin');
      const wage = int(b.wage ?? prof.wage, 1, MAX_KURUS, 'ücret');
      const result = monthly({ wage_kind: kind, wage, ...input, cumulative, month: m.month }, p);
      if (b.preview !== true) {
        await c.query(`insert into payslips(user_id, month, input, result, created_by) values ($1, $2, $3, $4, $5) on conflict (user_id, month) do update set input = excluded.input, result = excluded.result, created_by = excluded.created_by, created_at = now()`, [user, m.first, JSON.stringify({ ...input, wage_kind: kind, wage }), JSON.stringify(result), req.user.id]);
        await audit(c, req, 'payslip', null, { name: b.month });
      }
      return result;
    });
    res.status(b.preview === true ? 200 : 201).json(out);
  });
  app.delete('/api/payslips/:id', need('staff'), async (req, res) => {
    await withTx(db, async (c) => {
      const s = (await c.query(`select user_id, month::text from payslips where id = $1`, [uuid(req.params.id)])).rows[0]; if (!s) throw new HttpError(404, 'Bordro bulunamadı');
      await c.query('select 1 from payroll_profiles where user_id = $1 for update', [s.user_id]);
      if ((await c.query(`select 1 from payslips where user_id = $1 and month > $2::date and extract(year from month) = extract(year from $2::date)`, [s.user_id, s.month])).rowCount) throw new HttpError(409, 'Önce sonraki ayın bordrosunu silin');
      await c.query('delete from payslips where id = $1', [req.params.id]);
      await audit(c, req, 'payslip_delete', null, { name: s.month.slice(0, 7) });
    });
    res.json({ ok: true });
  });
  app.get('/api/payslips/export', need('staff'), async (req, res) => {
    const m = monthOf(req.query.month);
    const { rows } = await db.query('select u.name, s.input, s.result from payslips s join users u on u.id = s.user_id where s.month = $1 order by u.name', [m.first]);
    const lines = [['Ad', 'Gün', 'Fazla mesai saati', ...COLUMNS.map((x) => x[0])], ...rows.map((s) => [s.name, s.input.days, String(s.input.overtime_hours).replace('.', ','), ...COLUMNS.map(([, k]) => plain(s.result[k]))])];
    res.set('content-type', 'text/csv; charset=utf-8').attachment(`bordro-${req.query.month}.csv`).send(`\ufeff${lines.map((l) => l.map(cell).join(';')).join('\r\n')}`);
  });
}
