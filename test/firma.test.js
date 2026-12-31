import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { syncOnce } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';

let s; let a; let b1; let b2; let other;
const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data)); return r.data; };
before(async () => {
  s = await startSystem(); await syncOnce({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });
  a = ok(await s.panel('/companies', { name: 'Lezzet Grubu', contact: 'Ali', tax_no: '1234567890' }), 201).id;
  b1 = ok(await s.panel('/branches', { name: 'Kadıköy', company_id: a }), 201); b2 = ok(await s.panel('/branches', { name: 'Beşiktaş', company_id: a }), 201);
  other = s.branchId;
});
after(() => s?.stop());

test('firma kaydı: şube sayısı, aynı ad ve hatalı vergi no', async () => {
  const c = ok(await s.panel('/companies')).find((x) => x.id === a); assert.equal(c.branches, 2); assert.equal(c.contact, 'Ali');
  assert.equal((await s.panel('/companies', { name: 'lezzet grubu' })).status, 409); assert.equal((await s.panel('/companies', { name: 'X', tax_no: '12' })).status, 400);
  assert.equal((await s.panel('/branches', { name: 'Y', company_id: '00000000-0000-4000-8000-000000000000' })).status, 404);
});

test('firma süzgeci listeleri ayırır, gönderim iki firmaya birden yapılamaz', async () => {
  assert.deepEqual(ok(await s.panel(`/branches?company=${a}`)).map((x) => x.name), ['Beşiktaş', 'Kadıköy']);
  assert.equal(ok(await s.panel(`/summary?company=${a}`)).restaurants.length, 2); assert.equal(ok(await s.panel(`/menu?company=${a}`)).products.length, 0); assert.ok(ok(await s.panel('/menu')).products.length);
  assert.equal((await s.panel('/branches?company=x')).status, 400);
  const both = [b1.id, other]; const camp = { name: 'K', percent: 5, days: [1], start_time: '10:00', end_time: '11:00' };
  assert.equal((await s.panel('/campaigns', { ...camp, restaurant_ids: both })).status, 409); assert.equal((await s.panel('/products', { name: 'P', category: 'C', price: 1, vat_rate: 10, restaurant_ids: both })).status, 409);
  assert.equal((await s.panel('/menu', { name: 'Çay', price: 1, active: true, restaurant_ids: both })).status, 409); assert.equal((await s.panel('/push/roles', { from: other, restaurant_ids: [b1.id] })).status, 409);
  assert.equal(ok(await s.panel('/campaigns', { ...camp, restaurant_ids: [b1.id, b2.id] })).sent, 2); assert.equal(ok(await s.panel('/messages', { title: 'Bakım', restaurant_ids: both })).sent, 2, 'duyuru herkese gidebilir');
});

test('firma ödemesi bütün şubelere ücret oranında dağılır', async () => {
  await s.panel(`/subscriptions/${b1.id}`, { contact: '', monthly_fee: 100000, paid_until: null }, 'PUT'); await s.panel(`/subscriptions/${b2.id}`, { contact: '', monthly_fee: 200000, paid_until: null }, 'PUT');
  assert.equal(ok(await s.panel(`/subscriptions/company/${a}/payments`, { amount: 299999, months: 1 }), 201).branches, 2);
  const { list, payments } = ok(await s.panel(`/subscriptions?company=${a}`)); assert.equal(payments.reduce((x, p) => x + p.amount, 0), 299999, 'kuruş kaybolmaz'); assert.ok(list.every((x) => x.days_left >= 28));
  assert.ok(Math.abs(payments.find((p) => p.name === 'Kadıköy').amount - 100000) <= 1);
  assert.equal((await one(s.central, 'select paid_until from restaurants where id = $1', [other])).paid_until, null);
});

test('patron firmaya bağlanınca sonradan açılan şubeyi de görür', async () => {
  const { password } = ok(await s.panel('/owners', { username: 'lezzet', name: 'Ali', company_ids: [a] }), 201);
  const cookie = (await s.web('/api/patron/login', { body: { username: 'lezzet', password } })).cookie; const seen = async () => ok(await s.web('/api/patron/summary', { headers: { cookie } })).branches.map((x) => x.name);
  assert.deepEqual(await seen(), ['Beşiktaş', 'Kadıköy']);
  ok(await s.panel('/branches', { name: 'Şişli', company_id: a }), 201); assert.deepEqual(await seen(), ['Beşiktaş', 'Kadıköy', 'Şişli']);
  assert.equal((await s.panel('/owners', { username: 'bos', name: 'X' })).status, 400);
});

test('firma kullanıcısı yalnız kendi firmasını görür ve yönetir', async () => {
  assert.equal((await s.panel('/users', { username: 'ofis', name: 'Ofis', company_id: a, sections: ['summary', 'subscriptions'] })).status, 400);
  const { password } = ok(await s.panel('/users', { username: 'ofis', name: 'Ofis', company_id: a, sections: ['summary', 'menu', 'send', 'feedback', 'royalty'] }), 201);
  const as = (path, body, method) => s.call(s.hubUrl, `/api/panel${path}`, { body, method, headers: { 'x-panel': '1', authorization: `Basic ${Buffer.from(`ofis:${password}`).toString('base64')}` } });
  assert.equal(ok(await as('/me')).company, 'Lezzet Grubu');
  const mine = await one(s.central, 'select company_id from restaurants where id = $1', [other]);
  assert.ok(ok(await as(`/branches?company=${mine.company_id}`)).every((x) => x.company_id === a), 'adresteki süzgeç kendi firmasını aşamaz');
  assert.equal(ok(await as('/menu')).products.length, 0); assert.ok(ok(await as('/sent')).every((x) => x.restaurant !== 'Çiğ Köfteci'));
  const msg = (ids) => as('/messages', { title: 'M', restaurant_ids: ids }); assert.equal((await msg([other])).status, 403); assert.equal((await msg([b1.id, other])).status, 403); assert.equal(ok(await msg([b1.id])).sent, 1);
  assert.equal((await as(`/push/roles/${other}`)).status, 403); assert.equal((await as('/menu/copy', { from: other, restaurant_ids: [b1.id] })).status, 403);
  for (const [p, b, m] of [['/companies'], ['/tickets'], ['/users'], ['/owners'], ['/subscriptions'], ['/releases'], ['/platforms'], ['/audits'], [`/royalty/${b1.id}`, { royalty_percent: 0, ad_percent: 0 }, 'PUT'], [`/branches/${b1.id}`, { name: 'x' }, 'PUT'], [`/branches/${b1.id}/keys/sync`, {}], [`/branches/${b1.id}/activation`, {}], ['/branches', { name: 'x' }]]) assert.equal((await as(p, b, m)).status, 403, p);
  ok(await s.panel(`/companies/${a}`, { name: 'Lezzet Grubu', active: false }, 'PUT')); assert.equal((await as('/me')).status, 401, 'firma kapanınca giriş de kapanır');
  assert.equal(ok(await s.panel('/branches')).filter((x) => x.company_id === a && x.active).length, 0);
});

test('şube başka firmaya geçince eski firmanın şubeleri görünmez', async () => {
  const n = ok(await s.panel('/companies', { name: 'Yeni Firma' }), 201).id; const x = ok(await s.panel('/branches', { name: 'Ek', company_id: n }), 201);
  const target = { db: s.local, url: s.hubUrl, apiKey: s.apiKey }; const peers = async () => { await pollInbox(target); return (await s.api('/transfers')).data.peers.map((p) => p.name); };
  assert.deepEqual(await peers(), []); ok(await s.panel(`/branches/${other}`, { name: 'Çiğ Köfteci', company_id: n }, 'PUT')); assert.deepEqual(await peers(), ['Ek']);
  assert.ok(x.id);
});
