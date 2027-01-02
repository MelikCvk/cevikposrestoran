import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { syncOnce, centralClient } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';
import { readAmount, amount } from '../src/central/public/stok.js';

let s; let T; let b; let company; let un; let other;
const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data)); return r.data; };
const depot = (path, body) => centralClient(s.hubUrl, b.apiKey)(path, body); // ikinci şube
const box = async () => { const { commands } = await depot('/api/sync/inbox'); if (commands.length) await depot('/api/sync/inbox/ack', { pulled: [], statuses: [], commands: commands.map((c) => ({ id: c.id, error: null })) }); return commands; };
const mine = async (kind) => (await s.local.query('select * from transfers where kind = $1 order by created_at desc limit 1', [kind])).rows[0];
before(async () => {
  s = await startSystem(); T = { db: s.local, url: s.hubUrl, apiKey: s.apiKey }; un = ok(await s.api('/ingredients', { name: 'Un', unit: 'g', min_stock: 5000 }), 201).id; await syncOnce(T);
  company = (await one(s.central, 'select company_id from restaurants')).company_id; b = ok(await s.panel('/branches', { name: 'Depo', company_id: company }), 201); await pollInbox(T);
  other = ok(await s.panel('/companies', { name: 'Başka' }), 201).id;
});
after(() => s?.stop());
const ask = async (qty) => { const t = ok(await s.api('/transfers', { kind: 'request', peer_id: b.id, items: [{ ingredient_id: un, qty }] }), 201); await pollInbox(T); return t.id; };

test('miktar yazımı', () => { assert.equal(readAmount('20 kg', 'g', 'x'), 20000); assert.equal(readAmount('1,5 lt', 'ml', 'x'), 1500); assert.equal(readAmount('1.500', 'g', 'x'), 1500); assert.equal(readAmount('1.500 g', 'g', 'x'), 1500); assert.throws(() => readAmount('3 lt', 'g', 'x')); assert.throws(() => readAmount('', 'g', 'x')); assert.equal(amount(20000, 'g'), '20 kg'); });

test('onay kapalıyken istek doğrudan gider, merkez izler', async () => {
  const id = await ask(1000); const [c] = await box(); assert.equal(c.payload.id, id); assert.equal(ok(await s.panel('/supply')).find((x) => x.id === id).status, 'sent');
  await depot('/api/sync/relay', { to: s.branchId, type: 'transfer_result', payload: { id, status: 'done' } }); await pollInbox(T); assert.equal((await mine('request')).status, 'done'); assert.equal(ok(await s.panel('/supply')).find((x) => x.id === id).status, 'done');
});

test('onay açıkken istek bekler; miktar değişerek bir kez gider', async () => {
  ok(await s.panel(`/supply/settings?company=${company}`, { approve: true }, 'PUT')); const id = await ask(9000); assert.equal((await box()).length, 0);
  await depot('/api/sync/relay', { to: s.branchId, type: 'transfer', payload: { id, kind: 'request', items: [] } }).then(() => assert.fail(), (e) => assert.match(e.message, /409/));
  assert.equal((await s.panel(`/supply/${id}/approve?company=${other}`, { qtys: [1] })).status, 404); assert.equal((await s.panel(`/supply/${id}/approve`, { qtys: [] })).status, 400); assert.equal((await s.panel(`/supply/${id}/approve`, { qtys: [0] })).status, 400);
  ok(await s.panel(`/supply/${id}/approve`, { qtys: [6000], note: 'Yarına' })); assert.equal((await s.panel(`/supply/${id}/approve`, { qtys: [6000] })).status, 409);
  const got = await box(); assert.equal(got.length, 1); assert.equal(got[0].payload.items[0].qty, 6000); assert.match(got[0].payload.note, /Yarına/); await pollInbox(T);
  assert.match((await one(s.local, 'select body from messages order by created_at desc limit 1')).body, /6 kg/);
});

test('ret şubeye ulaşır', async () => { const id = await ask(100); ok(await s.panel(`/supply/${id}/reject`, { note: 'Stok yok' })); await pollInbox(T); assert.equal((await one(s.local, 'select status from transfers where id = $1', [id])).status, 'rejected'); assert.equal((await box()).length, 0); });

test('sevkiyat onay beklemez; eksik teslim merkezde görünür', async () => {
  const id = '11111111-1111-4111-8111-111111111111'; await depot('/api/sync/relay', { to: s.branchId, type: 'transfer', payload: { id, kind: 'shipment', items: [{ name: 'Un', unit: 'g', qty: 6000, cost: 2 }] } }); await pollInbox(T);
  ok(await s.api(`/transfers/${id}/receive`, { qtys: [5500] })); await pollInbox(T); const x = ok(await s.panel('/supply')).find((y) => y.id === id); assert.equal(x.status, 'done'); assert.equal(x.received[0].qty, 5500); assert.equal(Number((await one(s.local, 'select stock from ingredients where id = $1', [un])).stock), 5500);
});

test('merkezin siparişi gönderecek şubeye düşer, yanıtlanınca kapanır', async () => {
  const { id } = ok(await s.panel('/supply', { from: s.branchId, to: b.id, items: [{ name: 'Un', unit: 'g', qty: 500 }] }), 201); await pollInbox(T); const t = await mine('request'); assert.equal(t.id, id); assert.equal(t.peer_name, 'Depo');
  ok(await s.api('/transfers', { kind: 'shipment', peer_id: b.id, request_id: id, items: [{ ingredient_id: un, qty: 500 }] }), 201); await pollInbox(T); const list = ok(await s.panel('/supply')); assert.equal(list.find((x) => x.id === id).status, 'done'); assert.ok(list.some((x) => x.kind === 'shipment' && x.to_id === b.id && x.status === 'sent'));
  assert.equal((await s.panel('/supply', { from: b.id, to: b.id, items: [] })).status, 400);
});

test('stok görünümü ve malzeme listesi', async () => {
  await syncOnce(T); const d = ok(await s.panel(`/stock?company=${company}`)); assert.equal(d.rows.find((r) => r.name === 'Un').branches[0].stock, 5000); assert.equal(d.approve, true);
  const url = `/stock/items?company=${company}`; ok(await s.panel(url, { fill: true }, 'PUT')); ok(await s.panel(url, { fill: true }, 'PUT')); const { items } = ok(await s.panel(`/stock?company=${company}`)); assert.equal(items.filter((i) => i.name === 'Un').length, 1);
  ok(await s.panel(url, { items: [{ name: 'un', unit: 'g', min_stock: null, target_stock: 20000, pack_qty: 25000 }, { name: 'Şeker', unit: 'g', min_stock: 1000 }] }, 'PUT')); assert.equal((await s.panel(url, { items: [{ name: 'A', unit: 'g' }, { name: 'a', unit: 'g' }] }, 'PUT')).status, 409);
  assert.equal(ok(await s.panel(`/stock/send?company=${company}`, { restaurant_ids: [s.branchId] })).sent, 1); await pollInbox(T);
  const g = await one(s.local, 'select name, min_stock::float, target_stock::float, pack_qty::float, stock::float from ingredients where id = $1', [un]); assert.deepEqual(g, { name: 'Un', min_stock: 5000, target_stock: 20000, pack_qty: 25000, stock: 5000 }); assert.equal(Number((await one(s.local, `select min_stock from ingredients where name = 'Şeker'`)).min_stock), 1000);
  ok(await s.panel(url, { items: [{ name: 'Un', unit: 'adet' }, { name: 'Tuz', unit: 'g' }] }, 'PUT')); ok(await s.panel(`/stock/send?company=${company}`, { restaurant_ids: [s.branchId] })); await pollInbox(T);
  assert.match((await one(s.central, `select error from commands where type = 'stock_items' order by created_at desc limit 1`)).error, /birimi/); assert.equal((await s.local.query(`select 1 from ingredients where name = 'Tuz'`)).rowCount, 0);
  const { password } = ok(await s.panel('/users', { username: 'depocu', name: 'D', company_id: other, sections: ['stock'] }), 201); const h = { 'x-panel': '1', authorization: `Basic ${Buffer.from(`depocu:${password}`).toString('base64')}` };
  const get = (p) => s.call(s.hubUrl, `/api/panel${p}`, { headers: h }); assert.equal(ok(await get('/stock')).rows.length, 0); assert.equal(ok(await get('/supply')).length, 0); assert.equal((await get('/templates')).status, 403);
});
