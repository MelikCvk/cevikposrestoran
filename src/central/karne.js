// Sabah özeti, menü kârlılık haritası ve şube karnesi: panel ve patron sayfası aynı hesabı kullanır.
const low = (s) => s.trim().toLocaleLowerCase('tr');
const money = (k) => `${Math.round(k / 100).toLocaleString('tr-TR')} TL`;
const clamp = (n) => Math.round(Math.max(0, Math.min(100, n)));
const pct = (a, b) => Math.round((a / b - 1) * 100);

// Dünün kısa özeti. ids: kişinin görebildiği şubeler.
export async function dailyBrief(db, ids, today) {
  const q = async (sql) => (await db.query(sql, [ids, today])).rows; const Y = '$2::date - 1';
  const [branches, products, scores] = await Promise.all([
    q(`select r.id, r.name, coalesce(r.last_seen_at < now() - interval '15 minutes', true) stale,
        (select coalesce(sum(amount), 0)::float8 from payments p where p.restaurant_id = r.id and p.business_day = ${Y}) total,
        (select coalesce(sum(amount), 0)::float8 / 4 from payments p where p.restaurant_id = r.id and p.business_day in ($2::date - 8, $2::date - 15, $2::date - 22, $2::date - 29)) usual,
        (select count(*)::int from orders o where o.restaurant_id = r.id and o.business_day = ${Y} and o.status = 'paid') orders,
        (select coalesce(sum((detail->>'amount')::float8), 0)::float8 from audit_log a where a.restaurant_id = r.id and a.business_day = ${Y} and a.action in ('item_void', 'item_comp')) lost,
        (select coalesce(sum(counted_cash - expected_cash), 0)::float8 from cash_shifts c where c.restaurant_id = r.id and c.business_day = ${Y} and c.closed_at is not null) cash_diff,
        (select count(*)::int from cash_shifts c where c.restaurant_id = r.id and c.business_day = ${Y} and c.closed_at is null) open_shifts,
        (select count(*)::int from ingredients g where g.restaurant_id = r.id and g.active and g.min_stock > 0 and g.stock <= g.min_stock) low_stock
      from restaurants r where r.id = any($1::uuid[]) and r.active order by r.name`),
    q(`select i.product_name name, sum(i.qty)::float8 qty from order_items i join orders o on o.restaurant_id = i.restaurant_id and o.id = i.order_id
       where o.restaurant_id = any($1::uuid[]) and o.business_day = ${Y} and o.status = 'paid' and i.status = 'active' group by 1 order by sum(i.qty * i.unit_price) desc limit 1`),
    q(`select count(*)::int n, avg(score)::float8 avg, count(*) filter (where score <= 2)::int bad from feedback where restaurant_id = any($1::uuid[]) and (created_at at time zone 'Europe/Istanbul')::date = ${Y}`)]);
  const sum = (k) => branches.reduce((a, b) => a + b[k], 0); const total = sum('total'); const orders = sum('orders'); const usual = sum('usual'); const many = branches.length > 1; const good = []; const watch = [];
  const day = new Date(Date.parse(today) - 864e5).toISOString().slice(0, 10); if (!total && !orders) return { day, total, orders, usual, good, watch };
  if (usual > 0 && Math.abs(pct(total, usual)) >= 5) (total > usual ? good : watch).push(`Ciro, aynı günün son 4 haftalık ortalamasından %${Math.abs(pct(total, usual))} ${total > usual ? 'yüksek' : 'düşük'}`);
  if (many) { const best = [...branches].sort((a, b) => b.total - a.total)[0]; good.push(`En yüksek ciro: ${best.name}, ${money(best.total)}`); }
  if (products[0]) good.push(`En çok ciro yapan ürün: ${products[0].name}, ${products[0].qty.toLocaleString('tr-TR')} adet`);
  if (scores[0].n) (scores[0].bad ? watch : good).push(`${scores[0].n} müşteri puan verdi, ortalama ${scores[0].avg.toLocaleString('tr-TR', { maximumFractionDigits: 1 })}${scores[0].bad ? `; ${scores[0].bad} tanesi 2 ve altı` : ''}`);
  for (const b of branches) {
    const at = many ? `${b.name}: ` : '';
    if (many && b.usual > 0 && b.total < b.usual * 0.8) watch.push(`${at}ciro alıştığının %${Math.abs(pct(b.total, b.usual))} altında`);
    if (b.lost > 0 && b.lost * 20 > b.total + b.lost) watch.push(`${at}iptal ve ikram ${money(b.lost)}`);
    if (Math.abs(b.cash_diff) >= 1000) watch.push(`${at}kasa ${money(Math.abs(b.cash_diff))} ${b.cash_diff < 0 ? 'eksik' : 'fazla'}`);
    if (b.open_shifts) watch.push(`${at}kasa kapanışı yapılmadı`); if (b.low_stock) watch.push(`${at}${b.low_stock} malzeme azaldı`); if (b.stale) watch.push(`${at}bağlantı yok, rakam eksik olabilir`);
  }
  return { day, total, orders, usual, good, watch };
}

// Çok satan ve çok kazandıran ürünler. Maliyet, şubenin reçetesi ve güncel ortalama alış fiyatıdır.
export async function menuMap(db, ids, from, to) {
  const [sold, recipes, costs] = await Promise.all([
    db.query(`select i.restaurant_id branch, i.product_name name, sum(i.qty)::float8 qty, sum(i.qty * i.unit_price * (1 - coalesce(o.discount_amount, 0)::numeric / nullif(o.subtotal, 0)) * 100 / (100 + i.vat_rate))::float8 net
      from order_items i join orders o on o.restaurant_id = i.restaurant_id and o.id = i.order_id where o.restaurant_id = any($1::uuid[]) and o.business_day between $2 and $3 and o.status = 'paid' and i.status = 'active' and i.unit_price > 0 and o.subtotal > 0 group by 1, 2`, [ids, from, to]),
    db.query('select id, recipes from restaurants where id = any($1::uuid[])', [ids]), db.query('select restaurant_id, name, avg_cost::float8 cost from ingredients where restaurant_id = any($1::uuid[]) and active', [ids])]);
  const price = new Map(costs.rows.map((c) => [`${c.restaurant_id}|${low(c.name)}`, c.cost])); const unit = new Map();
  for (const r of recipes.rows) for (const p of r.recipes ?? []) { const parts = p.items.map((i) => price.get(`${r.id}|${low(i.name)}`)); if (parts.length && parts.every((c) => c > 0)) unit.set(`${r.id}|${low(p.product)}`, p.items.reduce((a, i, n) => a + i.qty * parts[n], 0)); }
  const all = new Map(); const unknown = new Map();
  for (const s of sold.rows) {
    const cost = unit.get(`${s.branch}|${low(s.name)}`); const into = cost === undefined ? unknown : all; const x = into.get(low(s.name)) ?? { name: s.name, qty: 0, net: 0, cost: 0 }; x.qty += s.qty; x.net += s.net; x.cost += (cost ?? 0) * s.qty; into.set(low(s.name), x);
  }
  const list = [...all.values()].filter((p) => p.qty > 0).map((p) => ({ name: p.name, qty: p.qty, profit: Math.round(p.net - p.cost), each: Math.round((p.net - p.cost) / p.qty), cost_pct: p.net > 0 ? Math.round((p.cost / p.net) * 100) : null }));
  // Menü mühendisliğinin bilinen sınırı: eşit payın %70'i çok satan sayılır; kazanç, satılan adede göre ortalamayla karşılaştırılır.
  const qty = list.reduce((a, p) => a + p.qty, 0); const mid = qty ? list.reduce((a, p) => a + p.profit, 0) / qty : 0; const popular = list.length ? (qty / list.length) * 0.7 : 0;
  for (const p of list) p.group = p.qty >= popular ? (p.each >= mid ? 'star' : 'cheap') : p.each >= mid ? 'hidden' : 'weak';
  return { list: list.sort((a, b) => b.profit - a.profit), average: Math.round(mid), unknown: [...unknown.values()].filter((p) => !all.has(low(p.name))).sort((a, b) => b.net - a.net).map((p) => p.name) };
}

// Beş ölçü eşit ağırlıktadır; verisi olmayan ölçü ortalamaya girmez.
export async function branchScores(db, branches, from, to, today) {
  const ids = branches.map((b) => b.id); const q = async (sql, args) => new Map((await db.query(sql, args)).rows.map((r) => [r.id, r]));
  const [cash, stars, tasks] = await Promise.all([
    q('select restaurant_id id, sum(abs(counted_cash - expected_cash))::float8 diff from cash_shifts where restaurant_id = any($1::uuid[]) and business_day between $2 and $3 and closed_at is not null group by 1', [ids, from, to]),
    q(`select restaurant_id id, avg(score)::float8 avg, count(*)::int n from feedback where restaurant_id = any($1::uuid[]) and (created_at at time zone 'Europe/Istanbul')::date between $2 and $3 group by 1`, [ids, from, to]),
    q(`select restaurant_id id, count(*)::int n, count(*) filter (where status = 'done' and (done_at at time zone 'Europe/Istanbul')::date <= due_day)::int ok from tasks where restaurant_id = any($1::uuid[]) and due_day between $2 and $3 and (status = 'done' or (status = 'open' and due_day < $4::date)) group by 1`, [ids, from, to, today])]);
  return branches.map((b) => {
    const c = cash.get(b.id); const f = stars.get(b.id); const t = tasks.get(b.id); const gross = b.total + b.voids + b.comps; const lost = gross ? ((b.voids + b.comps) * 100) / gross : 0;
    const parts = { sales: b.prev > 0 ? clamp(70 + pct(b.total, b.prev) * 1.5) : null, lost: gross ? clamp(100 - (lost - 1) * 20) : null, cash: c && b.total ? clamp(100 - (c.diff / b.total) * 10_000) : null, guests: f?.n >= 3 ? clamp((f.avg - 1) * 25) : null, tasks: t ? clamp((t.ok * 100) / t.n) : null };
    const known = Object.values(parts).filter((v) => v !== null); return { id: b.id, name: b.name, company: b.company, parts, score: b.total > 0 && known.length > 1 ? Math.round(known.reduce((a, v) => a + v, 0) / known.length) : null };
  }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name, 'tr'));
}
