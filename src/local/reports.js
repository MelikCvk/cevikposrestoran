import { HttpError } from '../shared/util.js';
import { dayParam, getSettings } from './lib.js';
import { need } from './auth.js';

// Gün bazında KDV oranına göre satış ve ödeme türüne göre tahsilat.
const dailyTotals = (db, from, to) => Promise.all([
  db.query(`select day::text, rate, round(sum(gross))::float8 gross, round(sum(gross))::float8 - round(sum(gross) * 100 / (100 + rate))::float8 vat from (
      select o.business_day as day, i.vat_rate rate, i.qty * i.unit_price * (1 - coalesce(o.discount_amount, 0)::numeric / nullif(o.subtotal, 0)) gross
      from order_items i join orders o on o.id = i.order_id where o.business_day between $1 and $2 and o.status = 'paid' and i.status = 'active' and o.subtotal > 0) x
    group by 1, 2 order by 1, 2`, [from, to]),
  db.query(`select business_day::text as day, method, case when method = 'cash' then '' else coalesce(detail, '') end detail, sum(amount)::float8 total from payments where business_day between $1 and $2 group by 1, 2, 3 having sum(amount) <> 0 order by 1, 2, 3`, [from, to])]);
// Veresiye tahsilatı ve kapora: satış değildir, müşteri hesabına alacak yazılır.
const dailyLedger = (db, from, to) => db.query(`select day::text, method, note, -sum(amount)::float8 total from (
    select ((created_at at time zone 'Europe/Istanbul') - interval '5 hours')::date as day, method, case when note in ('Kapora', 'Kapora iadesi') then note else 'Veresiye tahsilatı' end note, amount
    from customer_ledger where method in ('cash', 'card')) x where day between $1 and $2 group by 1, 2, 3 order by 1, 3, 2`, [from, to]);
const METHOD = { cash: 'Nakit', card: 'Kart', meal: 'Yemek kartı', online: 'Online ödeme', account: 'Veresiye', points: 'Puan' };
const tl = (k) => (k / 100).toFixed(2).replace('.', ',');
const cell = (v) => `"${String(v).replace(/^[=+\-@\t]/, "'$&").replaceAll('"', '""')}"`;
const IST = `at time zone 'Europe/Istanbul'`;
export function mountReports(app, db) {
  // Seçilen gün için tahmin: son 8 haftada aynı güne denk gelen, satış yapılmış en çok 4 günün ortalaması.
  app.get('/api/reports/forecast', need('reports'), async (req, res) => {
    const day = await dayParam(db, req.query.day);
    const DAYS = `select distinct business_day from orders where status = 'paid' and business_day < $1::date and business_day >= $1::date - 56
      and extract(isodow from business_day) = extract(isodow from $1::date) order by 1 desc limit 4`;
    const products = (await db.query(`with g as (${DAYS}) select i.product_id, i.product_name name, ceil(sum(i.qty)::numeric / (select count(*) from g))::float8 qty
      from order_items i join orders o on o.id = i.order_id join g on g.business_day = o.business_day where o.status = 'paid' and i.status <> 'void' group by 1, 2 order by qty desc limit 50`, [day])).rows;
    const ingredients = (await db.query(`select g.name, g.unit, g.stock::float, sum(r.qty * x.qty)::float need from jsonb_to_recordset($1::jsonb) x(product_id uuid, qty int)
      join recipe_items r on r.product_id = x.product_id join ingredients g on g.id = r.ingredient_id group by g.id order by g.name`, [JSON.stringify(products)])).rows;
    const based = (await db.query(`select count(*)::int n from (${DAYS}) g`, [day])).rows[0].n;
    res.json({ day, based_on: based, products: products.map(({ name, qty }) => ({ name, qty })), ingredients });
  });
  // Günlük yevmiye fişi: tahsilat borç, KDV hariç satış ve KDV alacak. Aradaki fark (açık adisyonda alınan ödeme, sonraki güne kalan iade) denge hesabına yazılır.
  app.get('/api/reports/journal', need('reports'), async (req, res) => {
    const from = await dayParam(db, req.query.from); const to = await dayParam(db, req.query.to);
    if (from > to || (Date.parse(to) - Date.parse(from)) / 864e5 > 366) throw new HttpError(400, 'Tarih aralığı en fazla bir yıl olabilir');
    const [[vat, pay], ledger, { account_codes: code }] = await Promise.all([dailyTotals(db, from, to), dailyLedger(db, from, to), getSettings(db)]);
    const lines = [['Tarih', 'Fiş no', 'Hesap kodu', 'Açıklama', 'Borç', 'Alacak']];
    for (const day of [...new Set([...vat.rows, ...pay.rows, ...ledger.rows].map((r) => r.day))].sort()) {
      const rows = []; const add = (c, text, k) => { if (k) rows.push([c, text, k]); };
      for (const p of pay.rows.filter((x) => x.day === day)) add(code[p.method], [METHOD[p.method], p.detail].filter(Boolean).join(' '), p.total);
      for (const v of vat.rows.filter((x) => x.day === day)) {
        const s = code[`sale_${v.rate}`] ?? '600'; add(s, `%${v.rate} KDV'li satış`, -(v.gross - v.vat)); add(code[`vat_${v.rate}`] ?? '391', `Hesaplanan KDV %${v.rate}`, -v.vat);
      }
      add(code.balance, 'Açık adisyon ve iade farkı', -rows.reduce((a, r) => a + r[2], 0));
      for (const l of ledger.rows.filter((x) => x.day === day)) { add(code[l.method], `${l.note} (${METHOD[l.method]})`, l.total); add(code.account, l.note, -l.total); }
      for (const [c, text, k] of rows) lines.push([day.split('-').reverse().join('.'), day.replaceAll('-', ''), c, text, k > 0 ? tl(k) : '', k < 0 ? tl(-k) : '']);
    }
    res.set('content-type', 'text/csv; charset=utf-8').attachment(`yevmiye-${from}-${to}.csv`).send(`\ufeff${lines.map((l) => l.map(cell).join(';')).join('\r\n')}`);
  });
  // Muhasebe programına aktarım: gün, KDV oranı ve ödeme türü bazında özet.
  app.get('/api/reports/accounting', need('reports'), async (req, res) => {
    const from = await dayParam(db, req.query.from);
    const to = await dayParam(db, req.query.to);
    if (from > to || (Date.parse(to) - Date.parse(from)) / 864e5 > 366) throw new HttpError(400, 'Tarih aralığı en fazla bir yıl olabilir');
    const [[vat, pay], ledger] = await Promise.all([dailyTotals(db, from, to), dailyLedger(db, from, to)]);
    const num = (v) => `"${v}"`;
    const lines = [['Tarih', 'Kayıt', 'Açıklama', 'KDV hariç', 'KDV', 'Toplam'].map(cell),
      ...vat.rows.map((v) => [cell(v.day), cell('Satış'), cell(`KDV %${v.rate}`), num(tl(v.gross - v.vat)), num(tl(v.vat)), num(tl(v.gross))]),
      ...pay.rows.map((p) => [cell(p.day), cell('Tahsilat'), cell(p.detail || METHOD[p.method]), '""', '""', num(tl(p.total))]),
      ...ledger.rows.map((l) => [cell(l.day), cell(l.note), cell(METHOD[l.method]), '""', '""', num(tl(l.total))])];
    res.set('content-type', 'text/csv; charset=utf-8').attachment(`muhasebe-${from}-${to}.csv`).send(`\ufeff${lines.map((l) => l.join(';')).join('\r\n')}`);
  });
  app.get('/api/reports/range', need('reports'), async (req, res) => {
    const from = await dayParam(db, req.query.from);
    const to = await dayParam(db, req.query.to);
    if (from > to || (Date.parse(to) - Date.parse(from)) / 864e5 > 366) throw new HttpError(400, 'Tarih aralığı en fazla bir yıl olabilir');
    const q = (sql) => db.query(sql, [from, to]).then((r) => r.rows);
    const paid = `o.business_day between $1 and $2 and o.status = 'paid'`;
    const [days, hours, methods, staff, categories, products, types, cost, prep, hoursWorked, shifts, exempt, low] = await Promise.all([
      q(`select business_day::text as day, count(*)::float8 orders, coalesce(sum(total), 0)::float8 total from orders o where ${paid} group by 1 order by 1`),
      q(`select extract(hour from closed_at ${IST})::float8 as hour, count(*)::float8 orders, coalesce(sum(total), 0)::float8 total from orders o where ${paid} group by 1 order by 1`),
      q(`select method, sum(amount)::float8 total from payments where business_day between $1 and $2 group by 1 order by total desc`),
      q(`select u.name, coalesce(sum(i.qty * i.unit_price) filter (where i.status = 'active'), 0)::float8 total,
           coalesce(sum(i.qty * i.unit_price) filter (where i.status = 'void' and i.kitchen_status <> 'new'), 0)::float8 voids,
           coalesce(sum(i.qty * i.unit_price) filter (where i.status = 'comp'), 0)::float8 comps, count(distinct o.id)::float8 orders
         from order_items i join orders o on o.id = i.order_id join users u on u.id = i.created_by
         where o.business_day between $1 and $2 and o.status in ('paid', 'cancelled') group by 1 order by total desc`),
      q(`select k.name, sum(i.qty)::float8 qty, sum(i.qty * i.unit_price)::float8 total from order_items i join orders o on o.id = i.order_id join products p on p.id = i.product_id
         join categories k on k.id = p.category_id where ${paid} and i.status = 'active' group by 1 order by total desc`),
      q(`select i.product_name name, sum(i.qty)::float8 qty, sum(i.qty * i.unit_price)::float8 total from order_items i join orders o on o.id = i.order_id
         where ${paid} and i.status = 'active' group by 1 order by total desc limit 100`),
      q(`select type, source, count(*)::float8 orders, coalesce(sum(total), 0)::float8 total from orders o where ${paid} group by 1, 2 order by total desc`),
      q(`select coalesce(-sum(qty * unit_cost) filter (where kind = 'sale'), 0)::float8 food, coalesce(-sum(qty * unit_cost) filter (where kind = 'waste'), 0)::float8 waste,
           coalesce(sum(qty * unit_cost) filter (where kind = 'purchase'), 0)::float8 purchase from stock_moves where business_day between $1 and $2`),
      q(`select round(avg(extract(epoch from i.ready_at - i.sent_at)) / 60, 1)::float minutes from order_items i join orders o on o.id = i.order_id where ${paid} and i.ready_at is not null`),
      q(`select u.name, round((sum(extract(epoch from coalesce(t.out_at, now()) - t.in_at)) / 3600)::numeric, 1)::float hours from time_entries t join users u on u.id = t.user_id
         where (t.in_at ${IST})::date between $1 and $2 group by 1 order by 1`),
      q(`select coalesce(sum(counted_cash - expected_cash), 0)::float8 diff from cash_shifts where business_day between $1 and $2 and closed_at is not null`),
      q(`select o.business_day::text as day, o.order_no::int, t.name, t.doc_no, o.total, coalesce(round(t.vat * o.total::numeric / nullif(o.subtotal, 0)), 0)::int vat from tax_exempt t join orders o on o.id = t.order_id where ${paid} order by o.closed_at`),
      db.query('select name, stock::float, unit from ingredients where active and min_stock > 0 and stock <= min_stock order by name').then((r) => r.rows),
    ]);
    const revenue = days.reduce((a, d) => a + d.total, 0);
    // Kural tabanlı uyarılar: gözden kaçabilecek kayıp ve sapmalar.
    const alerts = [];
    for (const s of staff) {
      const gross = s.total + s.voids + s.comps;
      if (gross > 50_000 && (s.voids + s.comps) / gross > 0.08) alerts.push(`${s.name}: iptal ve ikram oranı yüksek (%${Math.round(((s.voids + s.comps) / gross) * 100)})`);
    }
    if (Math.abs(shifts[0].diff) >= 5_000) alerts.push(`Kasa farkı: ${(shifts[0].diff / 100).toFixed(2)} TL`);
    if (revenue && cost[0].food / revenue > 0.4) alerts.push(`Malzeme maliyeti cironun %${Math.round((cost[0].food / revenue) * 100)}'i`);
    if (days.length >= 4) {
      const last = days.at(-1); const avg = days.slice(0, -1).reduce((a, d) => a + d.total, 0) / (days.length - 1);
      if (last.total < avg * 0.6) alerts.push(`${last.day} cirosu dönem ortalamasının %${Math.round((last.total / avg) * 100)}'i`);
    }
    for (const i of low) alerts.push(`Kritik stok: ${i.name} (${i.stock} ${i.unit})`);
    const report = { from, to, revenue, orders: days.reduce((a, d) => a + d.orders, 0), days, hours, methods, staff, categories, products, types, ...cost[0], prep_minutes: prep[0].minutes, worked: hoursWorked, exempt, alerts };
    if (req.query.format !== 'csv') return res.json(report);
    // Excel Türkçe ayarlarıyla açar: noktalı virgül, virgüllü ondalık. Formül enjeksiyonuna karşı kaçış.
    const lines = [['Gün', 'Adisyon', 'Ciro'], ...days.map((d) => [d.day, d.orders, tl(d.total)]), [], ['Ürün', 'Adet', 'Tutar'], ...products.map((p) => [p.name, p.qty, tl(p.total)]),
      ...(exempt.length ? [[], ['KDV istisnalı satış', 'Adisyon', 'Ad', 'Belge no', 'Tutar', 'Alınmayan KDV'], ...exempt.map((x) => [x.day, x.order_no, x.name, x.doc_no, tl(x.total), tl(x.vat)])] : [])];
    res.set('content-type', 'text/csv; charset=utf-8').attachment(`rapor-${from}-${to}.csv`).send(`\ufeff${lines.map((l) => l.map(cell).join(';')).join('\r\n')}`);
  });
}
