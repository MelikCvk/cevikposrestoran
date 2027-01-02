// Web raporu: panel ve patron sayfası aynı hesabı kullanır. Tanımlar kasadaki Raporlar ekranıyla aynıdır.
import express from 'express';
import { fileURLToPath } from 'node:url';
import { HttpError, BUSINESS_DAY_SQL } from '../shared/util.js';
import { only } from './firma.js';
import { menuMap, branchScores } from './karne.js';

const IST = `at time zone 'Europe/Istanbul'`;
const METHOD = { cash: 'Nakit', card: 'Kart', meal: 'Yemek kartı', online: 'Online ödeme', account: 'Veresiye', points: 'Puan' };
const TYPE = { table: 'Masa', takeaway: 'Al götür', delivery: 'Paket' };
const GROUP = { star: 'Yıldız', cheap: 'Çok satıyor, az kazandırıyor', hidden: 'Az satıyor, çok kazandırıyor', weak: 'Zayıf' };
const tl = (k) => (k / 100).toFixed(2).replace('.', ',');
const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, (c, _, s) => (/^-?\d+(,\d+)?$/.test(s) ? c : `'${c}`)).replaceAll('"', '""')}"`;
const isDay = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d);
const plus = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

export function mountReportFiles(app) { app.use('/ortak', express.static(fileURLToPath(new URL('./ortak', import.meta.url)))); }

// list: kişinin görebildiği şubeler. Süzgeç yalnız bunların içinden seçer.
export async function sendReport(db, req, res, list) {
  const today = (await db.query(`select ${BUSINESS_DAY_SQL}::text d`)).rows[0].d;
  const from = req.query.from ?? plus(today, -6); const to = req.query.to ?? today;
  if (!isDay(from) || !isDay(to)) throw new HttpError(400, 'Geçersiz tarih');
  const days = (Date.parse(to) - Date.parse(from)) / 864e5 + 1;
  if (days < 1 || days > 366) throw new HttpError(400, 'Tarih aralığı en fazla bir yıl olabilir');
  if (req.query.branch && !list.some((b) => b.id === req.query.branch)) throw new HttpError(404, 'Şube bulunamadı');
  // Tam hafta geri gidilir: cumartesi cumartesiyle karşılaşır.
  const shift = Math.ceil(days / 7) * 7; const prevFrom = plus(from, -shift); const prevTo = plus(to, -shift);
  const ids = req.query.branch ? [req.query.branch] : list.map((b) => b.id);
  const q = async (sql, args = [ids, from, to]) => (await db.query(sql, args)).rows;
  const RANGE = 'o.restaurant_id = any($1::uuid[]) and o.business_day between $2 and $3'; const PAID = `${RANGE} and o.status = 'paid'`;
  const ITEMS = 'order_items i join orders o on o.restaurant_id = i.restaurant_id and o.id = i.order_id';
  const byDay = `select o.business_day::text as day, count(*)::float8 orders, coalesce(sum(o.total), 0)::float8 total from orders o where ${PAID} group by 1`;
  const branchSql = `select r.id, coalesce(x.orders, 0)::float8 orders, coalesce(x.total, 0)::float8 total, coalesce(x.discounts, 0)::float8 discounts, coalesce(x.guests, 0)::float8 guests, coalesce(a.voids, 0)::float8 voids, coalesce(a.comps, 0)::float8 comps, coalesce(p.refunds, 0)::float8 refunds, coalesce(s.diff, 0)::float8 cash_diff
    from unnest($1::uuid[]) r(id)
    left join (select o.restaurant_id, count(*) orders, sum(o.total) total, sum(o.discount_amount) discounts, sum(o.guests) guests from orders o where ${PAID} group by 1) x on x.restaurant_id = r.id
    left join (select o.restaurant_id, sum((detail->>'amount')::float8) filter (where action = 'item_void') voids, sum((detail->>'amount')::float8) filter (where action = 'item_comp') comps from audit_log o where ${RANGE} and action in ('item_void', 'item_comp') group by 1) a on a.restaurant_id = r.id
    left join (select o.restaurant_id, -sum(amount) refunds from payments o where ${RANGE} and refund_of is not null group by 1) p on p.restaurant_id = r.id
    left join (select o.restaurant_id, sum(counted_cash - expected_cash) diff from cash_shifts o where ${RANGE} and closed_at is not null group by 1) s on s.restaurant_id = r.id`;
  const productSql = `select i.product_name name, sum(i.qty)::float8 qty, sum(i.qty * i.unit_price)::float8 total from ${ITEMS} where ${PAID} and i.status = 'active' group by 1`;
  const before = [ids, prevFrom, prevTo];
  const [now, old, bNow, bOld, heat, categories, methods, channels, staff, reasons, vat, pNow, pOld] = await Promise.all([
    q(byDay), q(byDay, before), q(branchSql), q(branchSql, before),
    q(`select extract(isodow from o.business_day)::int dow, extract(hour from o.closed_at ${IST})::int as hour, count(*)::float8 orders, coalesce(sum(o.total), 0)::float8 total from orders o where ${PAID} and o.closed_at is not null group by 1, 2`),
    q(`select coalesce(k.name, 'Diğer') name, sum(i.qty)::float8 qty, sum(i.qty * i.unit_price)::float8 total from ${ITEMS} left join products p on p.restaurant_id = i.restaurant_id and p.id = i.product_id
       left join categories k on k.restaurant_id = p.restaurant_id and k.id = p.category_id where ${PAID} and i.status = 'active' group by 1 order by total desc`),
    q(`select o.method, sum(o.amount)::float8 total from payments o where ${RANGE} group by 1 having sum(o.amount) <> 0 order by total desc`),
    q(`select coalesce(o.source, 'pos') source, coalesce(o.type, 'table') "type", count(*)::float8 orders, coalesce(sum(o.total), 0)::float8 total from orders o where ${PAID} group by 1, 2 order by total desc`),
    q(`select u.id, u.name, i.restaurant_id branch, coalesce(sum(i.qty * i.unit_price) filter (where i.status = 'active' and o.status = 'paid'), 0)::float8 total, coalesce(sum(i.qty * i.unit_price) filter (where i.status = 'void' and i.kitchen_status <> 'new'), 0)::float8 voids,
         coalesce(sum(i.qty * i.unit_price) filter (where i.status = 'comp'), 0)::float8 comps, count(distinct o.id) filter (where o.status = 'paid')::float8 orders
       from ${ITEMS} join users u on u.restaurant_id = i.restaurant_id and u.id = i.created_by where ${RANGE} and o.status in ('paid', 'cancelled') group by 1, 2, 3 order by total desc limit 200`),
    q(`select o.action, coalesce(nullif(trim(o.detail->>'reason'), ''), 'Sebep yazılmamış') reason, count(*)::float8 n, coalesce(sum((o.detail->>'amount')::float8), 0)::float8 total from audit_log o
       where ${RANGE} and o.action in ('item_void', 'item_comp') group by 1, 2 order by total desc limit 30`),
    q(`select rate, round(sum(gross))::float8 gross, round(sum(gross))::float8 - round(sum(gross) * 100 / (100 + rate))::float8 vat from (
         select i.vat_rate rate, i.qty * i.unit_price * (1 - coalesce(o.discount_amount, 0)::numeric / nullif(o.subtotal, 0)) gross from ${ITEMS} where ${PAID} and i.status = 'active' and o.subtotal > 0) x group by 1 order by 1`),
    q(`${productSql} order by total desc limit 500`), q(productSql, before),
  ]);
  const KEYS = ['orders', 'total', 'discounts', 'guests', 'voids', 'comps', 'refunds', 'cash_diff']; const sum = (rows) => Object.fromEntries(KEYS.map((k) => [k, rows.reduce((a, r) => a + r[k], 0)]));
  const nowDay = new Map(now.map((d) => [d.day, d])); const oldDay = new Map(old.map((d) => [d.day, d])); const oldBranch = new Map(bOld.map((b) => [b.id, b])); const oldProduct = new Map(pOld.map((p) => [p.name, p])); const byId = new Map(list.map((b) => [b.id, b]));
  const branches = bNow.map((b) => ({ ...b, name: byId.get(b.id).name, company: byId.get(b.id).company, prev: oldBranch.get(b.id).total, stale: byId.get(b.id).stale, last_seen_at: byId.get(b.id).last_seen_at }))
    .filter((b) => byId.get(b.id).active || b.total || b.prev).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'tr'));
  const [menu, scores] = await Promise.all([menuMap(db, ids, from, to), branches.length > 1 ? branchScores(db, branches, from, to, today) : []]);
  const report = { today, menu, scores, from, to, prev_from: prevFrom, prev_to: prevTo, options: list.filter((b) => b.active).map(({ id, name, company }) => ({ id, name, company })), now: sum(bNow), prev: sum(bOld),
    days: Array.from({ length: days }, (_, n) => { const day = plus(from, n); return { day, total: nowDay.get(day)?.total ?? 0, orders: nowDay.get(day)?.orders ?? 0, prev: oldDay.get(plus(day, -shift))?.total ?? 0 }; }),
    branches, heat, categories, methods, channels, staff: staff.map(({ id: _, ...s }) => ({ ...s, branch: byId.get(s.branch).name })), reasons, vat, products: pNow.map((p) => ({ ...p, prev: oldProduct.get(p.name)?.total ?? 0 })) };
  if (req.query.format !== 'csv') return res.json(report);
  // Excel Türkçe ayarlarıyla açar: noktalı virgül, virgüllü ondalık. Formül enjeksiyonuna karşı kaçış.
  const lines = [['Rapor', `${from} - ${to}`], ['Karşılaştırma', `${prevFrom} - ${prevTo}`], [],
    ['Şube', 'Ciro', 'Önceki dönem', 'Adisyon', 'İndirim', 'İptal', 'İkram', 'İade', 'Kasa farkı'], ...branches.map((b) => [b.company && b.company !== b.name ? `${b.company}: ${b.name}` : b.name, tl(b.total), tl(b.prev), b.orders, tl(b.discounts), tl(b.voids), tl(b.comps), tl(b.refunds), tl(b.cash_diff)]), [],
    ['Gün', 'Ciro', 'Önceki dönem', 'Adisyon'], ...report.days.map((d) => [d.day, tl(d.total), tl(d.prev), d.orders]), [],
    ['Ödeme türü', 'Tahsilat'], ...methods.map((m) => [METHOD[m.method] ?? m.method, tl(m.total)]), [],
    ['KDV oranı', 'KDV dahil satış', 'KDV'], ...vat.map((v) => [`%${v.rate}`, tl(v.gross), tl(v.vat)]), [],
    ['Kanal', 'Tür', 'Adisyon', 'Ciro'], ...channels.map((c) => [c.source === 'pos' ? 'Kasa' : c.source, TYPE[c.type] ?? c.type, c.orders, tl(c.total)]), [],
    ['Kategori', 'Adet', 'Tutar (indirimden önce)'], ...categories.map((c) => [c.name, c.qty, tl(c.total)]), [],
    ['Ürün', 'Adet', 'Tutar (indirimden önce)', 'Önceki dönem'], ...report.products.map((p) => [p.name, p.qty, tl(p.total), tl(p.prev)]), [],
    ['Ürün kârlılığı', 'Adet', 'Brüt kâr (KDV hariç)', 'Porsiyon kârı', 'Maliyet oranı', 'Grup'], ...menu.list.map((p) => [p.name, p.qty, tl(p.profit), tl(p.each), p.cost_pct === null ? '' : `%${p.cost_pct}`, GROUP[p.group]]), [],
    ['Personel', 'Şube', 'Adisyon', 'Satış', 'İptal', 'İkram'], ...report.staff.map((s) => [s.name, s.branch, s.orders, tl(s.total), tl(s.voids), tl(s.comps)])];
  res.set('content-type', 'text/csv; charset=utf-8').attachment(`rapor-${from}-${to}.csv`).send(`\ufeff${lines.map((l) => l.map(cell).join(';')).join('\r\n')}`);
}

const BRANCH = `r.id, r.name, r.active, r.last_seen_at, coalesce(r.last_seen_at < now() - interval '15 minutes', true) stale, c.name company from restaurants r join companies c on c.id = r.company_id`;
export function mountPanelReport(app, db) {
  app.get('/api/panel/reports', async (req, res) => sendReport(db, req, res, (await db.query(`select ${BRANCH} where ($1::uuid is null or r.company_id = $1)${only(req)} order by c.name, r.name`, [req.company])).rows));
}
export const ownerBranches = async (db, owner) => (await db.query(`select ${BRANCH} join owner_branches x on x.restaurant_id = r.id where x.owner_id = $1 and r.active order by c.name, r.name`, [owner])).rows;
