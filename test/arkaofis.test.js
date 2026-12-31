import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { syncOnce } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';
import { addRestaurant } from '../src/central/app.js';

let s; let b; let keyB; let idB; let keyC; let supplier; let et; let un;
const conn = (sys, apiKey) => ({ db: sys.local, url: s.hubUrl, apiKey });
const poll = async () => { await pollInbox(conn(s, s.apiKey)); await pollInbox(conn(b, keyB)); };
const today = async () => (await one(s.local, `select (((now() at time zone 'Europe/Istanbul') - interval '5 hours')::date)::text d`)).d;
const stock = async (sys, name) => one(sys.local, 'select id, stock::float, avg_cost::float cost from ingredients where name = $1', [name]);
before(async () => {
  [s, b] = await Promise.all([startSystem(), startSystem()]);
  ({ apiKey: keyB, id: idB } = await addRestaurant(s.central, 'B Şubesi')); ({ apiKey: keyC } = await addRestaurant(s.central, 'Yabancı'));
  const ing = async (name, unit) => (await s.api('/ingredients', { name, unit, min_stock: 0 })).data.id;
  et = await ing('Et', 'adet'); un = await ing('Un', 'adet');
});
after(() => Promise.all([s?.stop(), b?.stop()]));

test('alış faturası: stok, borç, nakit ödeme, iade ve tekrar engeli', async () => {
  await s.api('/cash/movements', { kind: 'in', amount: 500000, reason: 'Sermaye' });
  supplier = (await s.api('/suppliers', { name: 'Kasap Ali', opening: 1000 })).data.id;
  assert.equal((await s.api('/suppliers', { name: 'kasap ali' })).status, 409); assert.equal((await s.as('kasiyer', '/finance')).status, 403);
  const body = { supplier_id: supplier, invoice_no: 'F1', lines: [{ ingredient_id: et, qty: 10, total: 500000 }, { ingredient_id: un, qty: 5, total: 10000 }], paid: 100000, method: 'cash' };
  const cash = async () => (await s.api('/cash')).data.summary.expected; const c0 = await cash();
  assert.equal((await s.api('/purchases', body)).status, 201); assert.equal((await s.api('/purchases', body)).status, 409);
  assert.equal(await cash(), c0 - 100000); assert.deepEqual([(await stock(s, 'Et')).stock, (await stock(s, 'Et')).cost], [10, 50000]);
  const bal = async () => (await s.api('/finance')).data.suppliers[0].balance; assert.equal(await bal(), 411000);
  assert.equal((await s.api('/purchases', { ...body, kind: 'return', invoice_no: 'I1', lines: [{ ingredient_id: et, qty: 1, total: 50000 }], paid: 0 })).status, 201);
  assert.equal(await bal(), 361000); await s.api(`/suppliers/${supplier}/payments`, { amount: 61000, method: 'bank' }); assert.equal(await bal(), 300000); assert.equal(await cash(), c0 - 100000);
});

test('gider, silme ve kâr zarar', async () => {
  assert.equal((await s.api('/expenses', { category: 'Kira', amount: 20000, method: 'cash' })).status, 201);
  const o = (await s.add(0, 'Tavuk Şiş')).data; await s.pay(o, o.total);
  const p = (await s.api('/reports/profit')).data; assert.equal(Math.round(p.sales), Math.round(32000 * 100 / 110)); assert.equal(p.expenses[0].total, 20000);
  assert.equal(Math.round(p.profit), Math.round(p.sales - p.food - p.loss - 20000 - p.staff));
  const e = (await s.api('/finance')).data.expenses[0]; assert.equal((await s.api(`/expenses/${e.id}`, undefined, 'DELETE')).status, 200); assert.equal((await s.api('/finance')).data.expenses.length, 0);
});

test('üretim, parçalama ve toplu sayım', async () => {
  const mk = async (name) => (await s.api('/ingredients', { name, unit: 'adet', min_stock: 0 })).data.id; const kofte = await mk('Köfte harcı');
  assert.equal((await s.api(`/ingredients/${kofte}/produce`, { batches: 1, qty: 1 })).status, 409);
  await s.api(`/ingredients/${kofte}/recipe`, { batch_qty: 5, items: [{ ingredient_id: et, qty: 4 }, { ingredient_id: un, qty: 1 }] }, 'PUT');
  assert.equal((await s.api(`/ingredients/${kofte}/produce`, { batches: 1, qty: 4 })).status, 201);
  const k = await stock(s, 'Köfte harcı'); assert.deepEqual([k.stock, k.cost], [4, (4 * 50000 + 2000) / 4]);
  const [kus, kemik] = [await mk('Kuşbaşı'), await mk('Kemik')];
  await s.api(`/ingredients/${et}/split`, { qty: 2, parts: [{ ingredient_id: kus, qty: 1.5, value: 1 }, { ingredient_id: kemik, qty: 0.5, value: 0 }] });
  assert.equal(Math.round((await stock(s, 'Kuşbaşı')).cost), Math.round(100000 / 1.5)); assert.equal((await stock(s, 'Kemik')).cost, 0); assert.equal((await stock(s, 'Et')).stock, 3);
  const r = (await s.api('/stock/count', { items: [{ ingredient_id: et, qty: 2.5 }, { ingredient_id: un, qty: 4 }] })).data; assert.deepEqual([r.changed, r.diff], [1, -25000]);
});

test('şubeler arası istek ve sevkiyat; başka işletmeye kapalı', async () => {
  await poll(); assert.deepEqual((await s.api('/transfers')).data.peers, [], 'ortak patron yoksa şube görünmez');
  const owner = await s.panel('/owners', { name: 'Patron', username: 'patron1', password: 'uzun-bir-sifre-1', restaurant_ids: [s.branchId, idB] }); assert.ok(owner.status < 300, JSON.stringify(owner.data));
  await poll(); const peers = (await s.api('/transfers')).data.peers; assert.deepEqual(peers.map((p) => p.name), ['B Şubesi']);
  await b.api('/transfers', { kind: 'request', peer_id: s.branchId, items: [{ ingredient_id: (await b.api('/ingredients', { name: 'Et', unit: 'adet', min_stock: 0 })).data.id, qty: 2 }] });
  await poll(); await poll(); const ask = (await s.api('/transfers')).data.transfers.find((t) => t.direction === 'in'); assert.equal(ask.items[0].qty, 2);
  assert.equal((await s.api('/transfers', { peer_id: idB, request_id: ask.id, items: [{ ingredient_id: et, qty: 2 }] })).status, 201); assert.equal((await stock(s, 'Et')).stock, 0.5);
  await poll(); await poll(); const got = (await b.api('/transfers')).data.transfers.find((t) => t.kind === 'shipment');
  assert.equal((await b.api(`/transfers/${got.id}/receive`, { qtys: [1.8] })).status, 200); assert.equal((await b.api(`/transfers/${got.id}/receive`, { qtys: [1.8] })).status, 409);
  assert.deepEqual([(await stock(b, 'Et')).stock, (await stock(b, 'Et')).cost], [1.8, 50000]);
  await poll(); await poll(); const back = (await s.api('/transfers')).data.transfers.find((t) => t.id === got.id); assert.deepEqual([back.status, back.received[0].qty], ['done', 1.8]);
  const bad = await s.web('/api/sync/relay', { headers: { authorization: `Bearer ${keyC}` }, body: { to: s.branchId, type: 'transfer', payload: { id: crypto.randomUUID(), kind: 'shipment', items: [] } } }); assert.equal(bad.status, 403, JSON.stringify(bad.data));
});

test('personel: plan, avans, hakediş, zimmet, kontrol listesi', async () => {
  const d = await today(); const g = s.ids.garson; assert.equal((await s.as('garson', '/payroll')).status, 403);
  assert.equal((await s.api('/shifts', { user_id: g, day: d, kind: 'work', start_time: '25:00', end_time: '18:00' }, 'PUT')).status, 400);
  await s.api('/shifts', { user_id: g, day: d, kind: 'work', start_time: '09:00', end_time: '18:00' }, 'PUT'); assert.equal((await s.as('garson', '/my-shifts')).data[0].start_time, '09:00');
  assert.equal((await s.api('/shifts/copy', { start: d })).data.copied, 1); assert.equal((await s.api('/shifts/copy', { start: d })).data.copied, 0);
  await s.api(`/staff/${g}/terms`, { pay_type: 'monthly', amount: 3000000, sales_target: 100 }, 'PUT'); await s.api(`/staff/${g}/payments`, { kind: 'advance', amount: 50000, method: 'cash' }); await s.api(`/staff/${g}/payments`, { kind: 'bonus', amount: 10000 });
  const row = (await s.api('/payroll')).data.staff.find((x) => x.id === g); assert.equal(row.due, 2960000);
  assert.ok(!(await s.local.query(`select payload::text p from outbox where payload::text like '%staff_payment%'`)).rows.some((r) => r.p.includes('garson')), 'avans kişisi merkeze gitmez');
  await s.api('/assets', { name: 'Tablet', user_id: g }); assert.equal((await s.api('/assets')).data[0].user_name, 'garson');
  const l = (await s.api('/checklists', { name: 'Açılış', items: [{ label: 'Dolap', kind: 'number', min: 0, max: 5 }, { label: 'Ocak' }] })).data;
  const run = (answers) => s.as('garson', `/checklists/${l.id}/runs`, { answers }); assert.equal((await run([{ value: 9 }, { value: true }])).status, 400);
  assert.equal((await run([{ value: 9, note: 'Servis çağrıldı' }, { value: true }])).data.problems, 1); assert.equal((await s.api('/checklists')).data.runs.length, 1);
});

test('merkez: duyuru, kampanya, kupon, menü kopyası', async () => {
  assert.equal((await s.panel('/menu/copy', { from: s.branchId, restaurant_ids: [idB], prices: true })).status, 409, 'başka firmaya menü kopyalanmaz');
  const { company_id: firm } = await one(s.central, 'select company_id from restaurants where id = $1', [s.branchId]); assert.equal((await s.panel(`/branches/${idB}`, { name: 'B Şubesi', company_id: firm }, 'PUT')).status, 200);
  const to = [idB]; assert.equal((await s.panel('/messages', { restaurant_ids: to, title: 'Duyuru', body: 'Yarın denetim' })).data.sent, 1);
  await s.panel('/campaigns', { restaurant_ids: to, name: 'Öğle', percent: 10, category: 'içecekler', days: [1, 2], start_time: '11:00', end_time: '14:00' });
  await s.panel('/vouchers', { restaurant_ids: to, code: 'merkez5', kind: 'percent', value: 5 });
  const l = await s.api('/menu'); const p = l.data.products.find((x) => x.name === 'Lahmacun'); const ay = l.data.products.find((x) => x.name === 'Ayran');
  await s.api(`/products/${p.id}`, { ...p, price: 19900, options: [{ name: 'İçecek', required: true, choices: [{ name: 'Ayran', price: 0, product_id: ay.id }] }] }, 'PUT');
  await s.api('/products', { category_id: p.category_id, name: 'Beyti', price: 45000, vat_rate: 10 });
  for (let i = 0; i < 5; i++) await syncOnce(conn(s, s.apiKey));
  const r = await s.panel('/menu/copy', { from: s.branchId, restaurant_ids: to, prices: true }); assert.equal(r.status, 200, JSON.stringify(r.data));
  await poll(); await poll(); assert.equal((await b.api('/status')).data.messages, 1);
  const m = (await b.api('/menu')).data; const lb = m.products.find((x) => x.name === 'Lahmacun'); assert.equal(lb.price, 19900); assert.equal(lb.options[0].choices[0].product_id, m.products.find((x) => x.name === 'Ayran').id, 'parça şubenin kendi ürününe bağlanır');
  assert.ok(m.products.some((x) => x.name === 'Beyti')); assert.equal(m.products.filter((x) => x.name === 'Lahmacun').length, 1);
  assert.equal((await b.api('/campaigns')).data.length, 1); assert.ok((await b.api('/vouchers')).data.some((v) => v.code === 'MERKEZ5'));
  assert.ok((await s.panel('/sent')).data.every((c) => !c.error));
});

test('merkez: denetim, destek, değerlendirme, rezervasyon, franchise bedeli', async () => {
  const f = (await s.panel('/audit-forms', { name: 'Hijyen', items: [{ label: 'Mutfak temiz', weight: 3 }, { label: 'Tabela' }] })).data;
  const { id: _, ...score } = (await s.panel('/audits', { form_id: f.id, restaurant_id: idB, auditor: 'Can', answers: [{ value: 1 }, { value: 0, note: 'Işık yanmıyor' }] })).data; assert.deepEqual(score, { score: 75, grade: 'B' });
  await b.api('/support', { body: 'Yazıcı çalışmıyor' }); await poll(); const t = (await s.panel('/tickets')).data[0]; await s.panel(`/tickets/${t.id}/reply`, { reply: 'Kabloyu kontrol edin' }); await poll();
  assert.ok((await b.api('/messages')).data.some((m) => m.title.startsWith('Destek yanıtı')) && (await b.api('/messages')).data.some((m) => /Işık/.test(m.body)));
  const st = (await s.api('/admin')).data.settings; await s.api('/settings', { ...st, online_reservations: true }, 'PUT'); await syncOnce(conn(s, s.apiKey)); await poll();
  const slug = (await one(s.central, 'select slug from restaurants where id = $1', [s.branchId])).slug; const at = new Date(Date.now() + 864e5).toISOString(); const url = `/api/public/${slug}`;
  assert.equal((await s.web(`${url}/reservations`, { body: { name: 'A', phone: '12', at, party: 2 } })).status, 400);
  const rez = await s.web(`${url}/reservations`, { body: { name: 'Ayşe', phone: '0532 111 22 33', at, party: 2 } }); assert.equal(rez.status, 201, JSON.stringify(rez.data));
  await poll(); await poll(); assert.equal((await s.api('/status')).data.reservation_requests, 1); assert.equal((await one(s.central, `select payload::text p from commands where type = 'reservation'`)).p, '{}', 'kişisel bilgi merkezde kalmaz');
  assert.equal((await s.web(`${url}/feedback`, { body: { score: 9 } })).status, 400); await s.web(`${url}/feedback`, { body: { score: 5, comment: 'Harika' } }); assert.equal((await s.panel('/feedback')).data.list[0].comment, 'Harika');
  await s.panel(`/royalty/${s.branchId}`, { royalty_percent: 5, ad_percent: 1.5 }, 'PUT'); const roy = (await s.panel('/royalty')).data.list.find((x) => x.id === s.branchId); assert.ok(roy.net > 0); assert.equal(roy.royalty, Math.round(roy.net * 0.05));
  assert.ok(Array.isArray((await s.panel('/summary')).data.restaurants[0].alerts));
  const rd = (await s.panel(`/branches/${s.branchId}/keys/data`, {})).data.key, ri = (await s.panel(`/branches/${s.branchId}/keys/integration`, {})).data.key;
  const day = (await one(s.central, 'select max(business_day)::text d from payments where restaurant_id = $1', [s.branchId])).d;
  const get = (key, d = day) => fetch(`${s.hubUrl}/api/data/sales?day=${d}`, { headers: { authorization: `Bearer ${key}` } });
  assert.equal((await get(ri)).status, 401, 'sipariş köprüsü satışları göremez'); assert.equal((await get(rd, 'x')).status, 400);
  const sales = await (await get(rd)).json(); assert.ok(sales.orders[0].items.length && sales.orders[0].payments.length); assert.ok(!/phone|address|customer/.test(JSON.stringify(sales)));
  for (const u of ['sent', 'audits', 'feedback', 'tickets', 'royalty']) assert.equal((await fetch(`${s.hubUrl}/api/panel/${u}`)).status, 401, u);
});
