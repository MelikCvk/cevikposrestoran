import { HttpError, withTx, BUSINESS_DAY_SQL } from '../shared/util.js';
import { openDrawer } from './printing.js';
import { MAX_KURUS, int, text, audit, dayParam, getSettings } from './lib.js';
import { authorize, need, needHere, levelOf } from './auth.js';

const summary = async (c, id) => (await c.query(
  `select s.opening_amount, p.cash, p.card, m.cash_in, m.cash_out, l.collected, s.opening_amount + p.cash + m.cash_in - m.cash_out + l.collected expected, p.card + p.meal + l.by_card expected_card
   from cash_shifts s,
     lateral (select coalesce(sum(amount) filter (where method = 'cash'), 0)::float8 cash,
       coalesce(sum(amount) filter (where method = 'card'), 0)::float8 card, coalesce(sum(amount) filter (where method = 'meal'), 0)::float8 meal from payments where shift_id = s.id) p,
     lateral (select coalesce(sum(amount) filter (where kind = 'in'), 0)::float8 cash_in,
       coalesce(sum(amount) filter (where kind = 'out'), 0)::float8 cash_out from cash_movements where shift_id = s.id) m,
     lateral (select coalesce(-sum(amount) filter (where method = 'cash'), 0)::float8 collected, coalesce(-sum(amount) filter (where method = 'card'), 0)::float8 by_card from customer_ledger where shift_id = s.id) l
   where s.id = $1`, [id])).rows[0];
async function lockShift(c) {
  const s = (await c.query('select * from cash_shifts where closed_at is null for update')).rows[0];
  if (!s) throw new HttpError(409, 'Açık kasa yok');
  return s;
}

export function mountCash(app, db) {
  app.get('/api/cash', need('payment'), async (req, res) => {
    const shift = (await db.query(
      `select s.id, s.opened_at, u.name opened_by, s.opening_amount from cash_shifts s join users u on u.id = s.opened_by where s.closed_at is null`)).rows[0];
    if (!shift) return res.json({ shift: null });
    const movements = (await db.query('select kind, amount, reason, created_at from cash_movements where shift_id = $1 order by created_at', [shift.id])).rows;
    // Beklenen tutarı yalnızca rapor yetkilisi görür: kasiyer parayı sayıp yazar, rakama uydurmaz.
    const visible = levelOf(req.user, 'reports') === 'allow';
    const foreign = (await db.query(`select split_part(detail, ' ', 1) code, sum(replace(split_part(detail, ' ', 2), ',', '.')::numeric * sign(amount))::float total from payments where shift_id = $1 and method = 'cash' and detail ~ '^[A-Z]{3} [0-9]+,[0-9]{2}$' group by 1 order by 1`, [shift.id])).rows;
    res.json({ shift, foreign, movements, summary: visible ? await summary(db, shift.id) : null });
  });
  // Kasa kapatmadan önce bakılacaklar. Hiçbiri kapatmayı engellemez.
  app.get('/api/cash/checklist', need('payment'), async (req, res) => {
    const track = (await getSettings(db)).fiscal_tracking;
    res.json((await db.query(`select (select count(*)::int from orders where status = 'open' and type <> 'delivery') open_orders, (select count(*)::int from orders where status = 'open' and type = 'delivery') open_deliveries,
      (select count(*)::int from orders where $1 and business_day = ${BUSINESS_DAY_SQL} and status = 'paid' and total > 0 and fiscal_no is null) no_fiscal, (select count(*)::int from fiscal_jobs where status in ('queued', 'sent', 'conflict')) fiscal_waiting,
      (select count(*)::int from print_jobs where status = 'failed') failed_prints, (select coalesce(json_agg(u.name order by u.name), '[]') from time_entries t join users u on u.id = t.user_id where t.out_at is null) working`, [track])).rows[0]);
  });
  // Satış olmadan çekmece açma: kim, neden açtı kayda geçer.
  app.post('/api/cash/drawer', async (req, res) => {
    const reason = text(req.body?.reason, 200, 'sebep');
    const who = await authorize(db, req, 'cash_movement');
    await withTx(db, async (c) => {
      if (!(await getSettings(c)).drawer_printer_id) throw new HttpError(409, 'Para çekmecesi tanımlı değil (Ayarlar > Yazıcılar)');
      await openDrawer(c); await audit(c, who, 'drawer_open', null, { reason });
    });
    res.json({ ok: true });
  });
  app.post('/api/cash/open', async (req, res) => {
    const amount = int(req.body?.amount, 0, MAX_KURUS, 'açılış tutarı');
    const who = await authorize(db, req, 'shift');
    await withTx(db, async (c) => {
      const r = await c.query(
        `insert into cash_shifts(business_day, opened_by, opening_amount) values (${BUSINESS_DAY_SQL}, $1, $2) on conflict do nothing`, [who.user.id, amount]);
      if (!r.rowCount) throw new HttpError(409, 'Kasa zaten açık');
      await audit(c, who, 'shift_open', null, { amount }); await openDrawer(c, req.user);
    });
    res.status(201).json({ ok: true });
  });
  app.post('/api/cash/movements', async (req, res) => {
    const { kind } = req.body ?? {};
    if (!['in', 'out'].includes(kind)) throw new HttpError(400, 'Geçersiz işlem');
    const amount = int(req.body.amount, 1, MAX_KURUS, 'tutar');
    const reason = text(req.body.reason, 200, 'açıklama');
    const who = await authorize(db, req, 'cash_movement');
    await withTx(db, async (c) => {
      const s = await lockShift(c);
      await c.query('insert into cash_movements(shift_id, kind, amount, reason, user_id) values ($1, $2, $3, $4, $5)', [s.id, kind, amount, reason, who.user.id]);
      await audit(c, who, `cash_${kind}`, null, { amount, reason }); await openDrawer(c, req.user);
    });
    res.status(201).json({ ok: true });
  });
  app.post('/api/cash/close', async (req, res) => {
    const counted = int(req.body?.counted, 0, MAX_KURUS, 'sayılan tutar');
    const card = req.body.counted_card == null ? null : int(req.body.counted_card, 0, MAX_KURUS, 'kart toplamı');
    const note = text(req.body.note, 300, 'not', false);
    const who = await authorize(db, req, 'shift');
    res.json(await withTx(db, async (c) => {
      const s = await lockShift(c);
      const { expected, expected_card: expectedCard } = await summary(c, s.id);
      await c.query('update cash_shifts set closed_at = now(), closed_by = $2, expected_cash = $3, counted_cash = $4, note = $5, expected_card = $6, counted_card = $7 where id = $1',
        [s.id, who.user.id, expected, counted, note, expectedCard, card]);
      await audit(c, who, 'shift_close', null, { expected, counted, amount: counted - expected, ...(card !== null && { card_difference: card - expectedCard }), reason: note });
      return { expected, counted, difference: counted - expected, ...(card !== null && { expected_card: expectedCard, counted_card: card, card_difference: card - expectedCard }) };
    }));
  });

  // Ana Sayfa: bugünkü tahsilat ve geçen hafta aynı günün bu saate kadarki tahsilatı.
  app.get('/api/reports/today', needHere('reports'), async (req, res) => {
    res.json((await db.query(`select coalesce(sum(amount) filter (where business_day = d), 0)::float8 total, coalesce(sum(amount) filter (where business_day = d - 7 and created_at <= now() - interval '7 days'), 0)::float8 last_week,
      (select count(*)::int from orders where business_day = d and status = 'paid') orders from (select ${BUSINESS_DAY_SQL} d) x left join payments on business_day in (d, d - 7) group by d`)).rows[0]);
  });
  app.get('/api/reports/day', need('reports'), async (req, res) => {
    const day = await dayParam(db, req.query.day);
    const q = (sql) => db.query(sql, [day]).then((r) => r.rows);
    const [[pay], [ord], products, vat, shifts, log, [open]] = await Promise.all([
      q(`select coalesce(sum(amount), 0)::float8 total, coalesce(sum(amount) filter (where method = 'cash'), 0)::float8 cash,
           coalesce(sum(amount) filter (where method = 'card'), 0)::float8 card,
           coalesce(-sum(amount) filter (where refund_of is not null and reason <> 'Ödeme türü düzeltme'), 0)::float8 refunds from payments where business_day = $1`),
      q(`select count(*)::float8 orders, coalesce(sum(discount_amount), 0)::float8 discounts,
           count(*) filter (where fiscal_no is null and total > 0)::float8 no_fiscal, coalesce(sum(total) filter (where fiscal_no is null), 0)::float8 no_fiscal_total from orders where business_day = $1 and status = 'paid'`),
      q(`select i.product_name name, sum(i.qty) filter (where i.status = 'active')::float8 qty,
           coalesce(sum(i.qty) filter (where i.status = 'comp'), 0)::float8 comp, coalesce(sum(i.qty * i.unit_price) filter (where i.status = 'active'), 0)::float8 total
         from order_items i join orders o on o.id = i.order_id
         where o.business_day = $1 and o.status = 'paid' and i.status <> 'void' group by 1 order by total desc`),
      // Adisyon indirimi KDV oranlarına satış payına göre dağıtılır.
      q(`select rate, round(sum(gross))::float8 gross, round(sum(gross) * rate / (100 + rate))::float8 vat from (
           select i.vat_rate rate, i.qty * i.unit_price * (1 - coalesce(o.discount_amount, 0)::numeric / nullif(o.subtotal, 0)) gross
           from order_items i join orders o on o.id = i.order_id where o.business_day = $1 and o.status = 'paid' and i.status = 'active' and o.subtotal > 0
         ) x group by rate order by rate`),
      q(`select s.opened_at, s.closed_at, a.name opened_by, b.name closed_by, s.opening_amount, s.expected_cash, s.counted_cash, s.expected_card, s.counted_card, s.note
         from cash_shifts s join users a on a.id = s.opened_by left join users b on b.id = s.closed_by where s.business_day = $1 order by s.opened_at`),
      q(`select at, user_name, approver_name, action, detail from audit_log where business_day = $1 order by at desc limit 500`),
      db.query(`select count(*)::int n from orders where status = 'open'`).then((r) => r.rows),
    ]);
    res.json({ day, ...pay, ...ord, products, vat, shifts, log, open_orders: open.n });
  });
}
