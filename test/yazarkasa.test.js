import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { startSystem, one } from './helpers.js';
import { createFiscal } from '../src/local/okc/index.js';
import { share, buildBasket, paidWith } from '../src/local/okc/sepet.js';
import { tokenDriver } from '../src/local/okc/token.js';

const until = async (what, fn) => { for (let i = 0; i < 200; i++) { const v = await fn(); if (v) return v; await sleep(25); } throw new Error(`Olmadı: ${what}`); };
// Testin elle yönettiği cihaz.
const device = { sent: [], accept: true, st: { connected: true, id: 'AV1', model: 'Test', error: '', sections: [{ sectionNo: 1, name: 'Yemek', taxPercent: 1000 }, { sectionNo: 4, name: 'İçki', taxPercent: 2000 }, { sectionNo: 5, name: 'Bar', taxPercent: 2000 }] } };
let no = 0;
const drivers = { token: (h) => { Object.assign(device, h); return { status: () => ({ ...device.st }), send: async (b) => { if (device.accept instanceof Error) throw device.accept; if (device.accept) device.sent.push(b); return device.accept; }, cancel: async () => false, close() {} }; } };
const answer = (b, extra = {}) => device.onResult({ basketID: b.basketID, status: 0, receiptNo: ++no, zNo: 9, paymentItems: b.paymentItems, ...extra });

let s; let fiscal;
before(async () => {
  s = await startSystem({ local: (db) => ({ fiscal: (fiscal = createFiscal(db, { drivers })) }) });
  assert.equal((await s.api('/settings', { fiscal_device: 'token', fiscal_sections: { 20: 5 } }, 'PUT')).status, 200);
  assert.equal((await s.api('/fiscal/reload', {})).data.connected, true);
  await s.local.query(`update products set vat_rate = 20 where name = 'Çay'`);
});
after(() => s?.stop());
const start = (o, amount, method = 'cash', extra = {}) => s.as('kasiyer', `/orders/${o.id}/fiscal-payments`, { id: randomUUID(), amount, method, ...extra });
const job = async (id, status) => until(`iş ${status}`, async () => { const j = (await s.api(`/fiscal-jobs/${id}`)).data; return j.status === status && j; });
const basket = (id) => until('sepet', () => device.sent.find((b) => b.basketID === id));
const sum = (b) => b.items.reduce((a, i) => a + i.price * i.quantity / 1000 - (i.adjust?.totalValue ?? 0), 0) - (b.adjust?.value ?? 0);
const open = async (t, ...names) => { let o; for (const n of names) o = (await s.add(t, n)).data; return o; };

test('kuruş dağıtımı kayıpsızdır; cihazda değiştirilen ödeme türü okunur', () => {
  assert.deepEqual(share(100, [1, 1, 1]), [34, 33, 33]);
  for (let i = 0; i < 200; i++) { const w = [1, 2, 3].map(() => Math.floor(Math.random() * 1e6) + 1); const a = Math.floor(Math.random() * 1e7); assert.equal(share(a, w).reduce((x, y) => x + y), a); }
  const j = { method: 'card', detail: null, amount: 300 };
  assert.deepEqual(paidWith({ paymentItems: [{ type: 1, amount: 100 }, { type: 7, amount: 200 }] }, j).map((p) => [p.method, p.amount]), [['cash', 100], ['meal', 200]]);
  assert.deepEqual(paidWith({ paymentItems: [{ type: 1, amount: 100 }] }, j), [{ method: 'card', detail: null, amount: 300 }], 'tutmayan döküm yerine istenen ödeme');
  assert.throws(() => buildBasket({ id: 'x', order: {}, items: [{ status: 'active', unit_price: 5, qty: 1, vat_rate: 8, options: [], product_name: 'A' }], subtotal: 5, discount: 0, total: 5, amount: 5, method: 'cash', receipted: {}, sections: [], map: {} }), /%8 KDV/);
});

test('kart ödemesi fiş basılınca kaydedilir, adisyon kapanır, numara kendiliğinden yazılır', async () => {
  let o = await open(0, 'Çay', 'Çay', 'Künefe', 'Lahmacun');
  const comp = o.items.find((i) => i.product_name === 'Lahmacun');
  await s.api(`/items/${comp.id}/comp`, { qty: 1, reason: 'İkram' });
  o = (await s.api(`/orders/${o.id}/discount`, { kind: 'percent', value: 10, reason: 'Hatır' })).data;
  const j = (await start(o, o.total, 'card')).data;
  const b = await basket(j.id);
  assert.equal(sum(b), o.total, 'sepet toplamı hesapla aynı');
  assert.deepEqual(b.paymentItems, [{ amount: o.total, type: 3 }]);
  assert.equal(b.adjust.value, o.discount);
  assert.equal(b.items.find((i) => i.name === 'Lahmacun').adjust.totalValue, comp.unit_price, 'ikram gerçek fiyat ve tam indirimle');
  assert.equal(b.items.find((i) => i.name === 'Çay').sectionNo, 5, 'ayardaki kısım');
  // Sonuç gelmeden adisyon değişmez ve ödeme görünmez.
  assert.equal((await s.api(`/orders/${o.id}`)).data.paid, 0);
  for (const r of [await s.add(0, 'Çay'), await s.pay(o, 100), await start(o, 100), await s.api(`/orders/${o.id}/discount`, { kind: 'percent', value: 0 })]) assert.equal(r.status, 409);
  answer(b); answer(b);
  const done = await job(j.id, 'done');
  assert.equal(done.order.status, 'paid');
  assert.deepEqual(done.order.payments.map((p) => [p.method, p.amount]), [['card', o.total]], 'aynı yanıt iki kez gelse de tek ödeme');
  const closed = (await s.api('/orders/closed')).data.find((x) => x.id === o.id);
  assert.equal(closed.fiscal_no, `Z9/${no - 1}`);
  assert.equal((await s.api('/reports/day')).data.no_fiscal, 0);
});

test('bölünen hesapta her tahsilatın fişi ayrı; KDV toplamı hesabı tutar', async () => {
  const o = await open(1, 'Çay', 'Çay', 'Künefe', 'Lahmacun');
  const parts = [Math.floor(o.total / 3), Math.floor(o.total / 3)]; parts.push(o.total - parts[0] - parts[1]);
  for (const [n, amount] of parts.entries()) {
    const j = (await start(o, amount, n ? 'cash' : 'meal', n ? {} : { detail: 'Multinet' })).data;
    const b = await basket(j.id);
    assert.equal(sum(b), amount);
    answer(b); await job(j.id, 'done');
  }
  const { rows } = await s.local.query(`select v.key, sum(v.value::int)::int n from fiscal_jobs, jsonb_each_text(vat) v where order_id = $1 group by 1 order by 1`, [o.id]);
  const by = (r) => o.items.filter((i) => (i.product_name === 'Çay') === (r === 20)).reduce((a, i) => a + i.unit_price * i.qty, 0);
  assert.deepEqual(rows, [{ key: '10', n: by(10) }, { key: '20', n: by(20) }]);
  assert.match((await s.api('/orders/closed')).data.find((x) => x.id === o.id).fiscal_no, /^Z9\/\d+, Z9\/\d+, Z9\/\d+$/);
});

test('cihaz reddederse, meşgulse veya fiş iptal edilirse ödeme kaydedilmez', async () => {
  const o = await open(2, 'Çay');
  device.accept = false;
  const a = (await start(o, o.total)).data;
  assert.match((await job(a.id, 'failed')).error, /almadı/);
  device.accept = true;
  const b = (await start(o, o.total)).data; await basket(b.id);
  await job(b.id, 'sent'); device.onBusy();
  assert.match((await job(b.id, 'failed')).error, /satış ekranında/);
  const c = (await start(o, o.total)).data; answer(await basket(c.id), { status: 99 });
  assert.match((await job(c.id, 'failed')).error, /iptal/);
  assert.equal((await s.api(`/orders/${o.id}`)).data.paid, 0);
  device.st.connected = false;
  assert.match((await start(o, o.total)).data.error, /bağlı değil/);
  device.st.connected = true;
  assert.equal((await s.as('garson', `/orders/${o.id}/fiscal-payments`, { id: randomUUID(), amount: 1, method: 'cash' })).status, 403);
  assert.equal((await start(o, o.total + 1)).status, 409);
  assert.equal((await start(o, o.total, 'account')).status, 400);
});

test('bağlantı koparsa sonuç sonradan işlenir; vazgeçilen işin fişi kaybolmaz', async () => {
  const o = await open(2);
  const order = (await s.api(`/tables/${s.tables[2].id}/order`)).data;
  assert.equal(o, undefined);
  device.accept = new Error('Yazarkasa programı kapandı');
  const a = (await start(order, order.total, 'card')).data;
  await until('belirsiz', async () => (await s.api(`/fiscal-jobs/${a.id}`)).data.error);
  assert.equal((await s.api(`/fiscal-jobs/${a.id}`)).data.status, 'sent', 'belirsiz iş yeniden gönderilmez');
  device.accept = true;
  // Kasiyer "fiş çıkmadı" deyip nakit alıyor; cihaz sonra fişin basıldığını bildiriyor.
  assert.equal((await s.api(`/fiscal-jobs/${a.id}/cancel`, {})).data.status, 'sent', 'cihazdaki iş onaysız bırakılmaz');
  await s.api(`/fiscal-jobs/${a.id}/cancel`, { no_receipt: true });
  await s.pay(order, order.total);
  answer({ basketID: a.id, paymentItems: [] });
  const j = await job(a.id, 'conflict');
  assert.match(j.error, /kapanmış/);
  assert.equal((await s.api('/status')).data.fiscal.conflicts, 1);
  assert.equal((await s.as('garson', `/fiscal-jobs/${a.id}/resolve`, { reason: 'x' })).status, 403);
  assert.equal((await s.api(`/fiscal-jobs/${a.id}/resolve`, { reason: 'Cihazdan iptal edildi' })).status, 200);
  assert.equal((await one(s.local, `select count(*)::int n from payments where order_id = $1`, [order.id])).n, 1);
  const log = (await s.api('/reports/day')).data.log.map((l) => l.action);
  for (const x of ['fiscal_bypass', 'fiscal_cancel', 'fiscal_resolve']) assert.ok(log.includes(x), x);
});

test('vazgeçilen iş yine de basıldıysa ve hesap açıksa ödeme olarak işlenir', async () => {
  const o = await open(3, 'Çay');
  const a = (await start(o, o.total)).data; const b = await basket(a.id); await job(a.id, 'sent');
  await s.api(`/fiscal-jobs/${a.id}/cancel`, { no_receipt: true });
  answer(b);
  assert.equal((await job(a.id, 'done')).order.status, 'paid');
});

test('cihaz yokken alınan nakdin fişi sonradan kesilir, kart yeniden çekilmez', async () => {
  const o = await open(0, 'Künefe', 'Çay');
  await s.pay(o, 100, 'online'); await s.pay(o, o.total - 100);
  const first = (await s.api(`/orders/${o.id}/fiscal-receipt`, {})).data;
  answer(await basket(first.id)); await job(first.id, 'done');
  // İkinci ödemenin fişi kendiliğinden sıraya girer.
  const next = await until('ikinci fiş', () => one(s.local, `select id from fiscal_jobs where order_id = $1 and status = 'sent'`, [o.id]));
  answer(await basket(next.id)); await job(next.id, 'done');
  assert.ok((await s.api('/orders/closed')).data.find((x) => x.id === o.id).fiscal_no);
  assert.equal((await one(s.local, 'select count(*)::int n from payments where order_id = $1', [o.id])).n, 2);
  const k = await open(1, 'Çay'); await s.pay(k, k.total, 'card');
  assert.match((await s.api(`/orders/${k.id}/fiscal-receipt`, {})).data.error, /ikinci kez/);
});

test('aynı anda iki masa: cihaza sırayla gider; birleşen masanın fişleri taşınır', async () => {
  const [x, y] = [await open(4, 'Çay'), await open(5, 'Künefe')];
  const [a, b] = [(await start(x, x.total - 1)).data, (await start(y, y.total)).data];
  await basket(a.id); await sleep(150);
  assert.equal((await s.api(`/fiscal-jobs/${b.id}`)).data.status, 'queued');
  assert.equal((await s.api(`/orders/${x.id}/move`, { table_id: s.tables[5].id })).status, 409, 'cihazdayken birleştirilmez');
  answer(await basket(a.id)); answer(await basket(b.id));
  await job(b.id, 'done');
  const z = await open(5, 'Künefe');
  assert.equal((await s.api(`/orders/${x.id}/move`, { table_id: s.tables[5].id })).status, 200);
  const c = (await start(z, z.total + 1)).data; answer(await basket(c.id)); 
  assert.equal((await job(c.id, 'done')).order.status, 'paid');
  assert.match((await s.api('/orders/closed')).data.find((o) => o.id === z.id).fiscal_no, /, /);
});

test('iade edilen ödemenin fişi düşer, tür düzeltme fişi bozmaz', async () => {
  const o = await open(0, 'Çay');
  const a = (await start(o, o.total)).data; answer(await basket(a.id));
  const p = (await job(a.id, 'done')).order.payments[0];
  const fixed = (await s.api(`/payments/${p.id}/refund`, { method: 'card' })).data.payments.at(-1);
  assert.equal((await s.api(`/fiscal-jobs/${a.id}`)).data.status, 'done');
  await s.api(`/payments/${fixed.id}/refund`, { reason: 'Şikayet' });
  assert.equal((await s.api(`/fiscal-jobs/${a.id}`)).data.status, 'refunded');
});

test('Token sürücüsü: bağlantı, satış, ret, meşgul, köprü çökmesi', async () => {
  const got = []; let busy = 0;
  const d = tokenDriver({ dir: tmpdir(), onResult: (r) => got.push(r), onBusy: () => busy++, retryMs: 200, command: [process.execPath, fileURLToPath(new URL('./okc/kopru.mjs', import.meta.url))] });
  try {
    const ready = () => until('bağlantı', () => d.status().connected);
    await ready();
    assert.deepEqual(d.status().sections, [{ sectionNo: 3, name: 'Yemek', taxPercent: 1000 }]);
    assert.equal(d.status().model, 'Beko X30TR');
    assert.equal(await d.send({ basketID: 'a', note: 'ok' }), true);
    await until('sonuç', () => got[0]?.receiptNo === 7);
    assert.equal(await d.send({ note: 'red' }), false);
    await d.send({ note: 'mesgul' }); await until('meşgul', () => busy === 1);
    await assert.rejects(d.send({ note: 'dus' }), /kapandı/);
    await until('koptu', () => !d.status().connected); await ready();
  } finally { d.close(); }
});
