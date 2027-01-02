// Ortak müşteri kartları: iki şube ve merkez aynı kişiyi görür, çevrimdışı değişiklik kaybolmaz.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { startSystem, one, adminUrl, dbUrl } from './helpers.js';
import { createPool } from '../src/shared/util.js';
import { migrate, LOCAL_MIGRATIONS } from '../src/shared/migrate.js';
import { addRestaurant } from '../src/central/app.js';
import { pollInbox } from '../src/local/inbox.js';
import { syncOnce } from '../src/local/sync.js';

let s; let b; let admin; let name; let company; let key2; let id2;
const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data).slice(0, 300)); return r.data; };
const poll1 = () => pollInbox({ db: s.local, url: s.hubUrl, apiKey: s.apiKey }); const poll2 = () => pollInbox({ db: b, url: s.hubUrl, apiKey: key2 });
const crm = (path = '', body, method) => s.panel(`/crm${path}${path.includes('?') ? '&' : '?'}company=${company}`, body, method);
const byPhone = (db, p) => one(db, `select c.*, to_char(c.birthday, 'YYYY-MM-DD') as day, (select count(*)::int from customer_changes x where x.customer_id = c.id) waiting from customers c where phone = $1`, [p]);
const list = async (q = '') => ok(await crm(`?q=${encodeURIComponent(q)}`)).customers;
before(async () => {
  s = await startSystem(); company = (await one(s.central, 'select company_id from restaurants')).company_id;
  ({ apiKey: key2, id: id2 } = await addRestaurant(s.central, 'İkinci Şube', company));
  admin = createPool(adminUrl); name = `postest_b_${randomBytes(4).toString('hex')}`; await admin.query(`create database ${name}`); b = createPool(dbUrl(name)); await migrate(b, LOCAL_MIGRATIONS);
});
after(async () => { await b?.end(); await admin?.query(`drop database if exists ${name} with (force)`); await admin?.end(); await s?.stop(); });

test('kasadaki müşteri merkeze ve öbür şubeye gider, adisyonuyla ziyareti sayılır', async () => {
  const ayse = ok(await s.api('/customers', { name: 'Ayşe Demir', phone: '05321112233', note: 'Acısız', birthday: '1990-05-04', addresses: [{ label: 'Ev', address: 'Çınar Sok. 3' }] }), 201);
  const o = ok(await s.add(0, Object.keys(s.products)[0]), 201); ok(await s.api(`/orders/${o.id}/customer`, { customer_id: ayse.id })); const a = ok(await s.api(`/orders/${o.id}`)); ok(await s.pay(o, a.total));
  await poll1(); await syncOnce({ db: s.local, url: s.hubUrl, apiKey: s.apiKey }); await poll2();
  const [c] = await list('532 111'); assert.equal(c.name, 'Ayşe Demir'); assert.equal(c.visits, 1); assert.ok(c.total > 0);
  const d = ok(await crm(`/${c.id}`)); assert.equal(d.addresses[0].address, 'Çınar Sok. 3'); assert.equal(d.orders.length, 1); assert.ok(d.orders[0].items && d.favorites.length); assert.equal(d.branches.length, 1);
  const far = await byPhone(b, '5321112233'); assert.equal(far.note, 'Acısız'); assert.equal(far.day, '1990-05-04'); assert.equal(far.waiting, 0, 'gelen kayıt geri gönderilmez');
  const sent = (await s.central.query(`select to_jsonb(o) d from orders o where customer_id is not null`)).rows; assert.equal(sent.length, 1); assert.equal(/Ayşe|532111/.test(JSON.stringify(sent)), false, 'adisyonda kişi bilgisi yok');
});

test('iki şube çevrimdışıyken farklı alanları değiştirir, ikisi de kalır; merkezdeki değişiklik kasalara iner', async () => {
  await s.local.query(`update customers set note = 'Az tuzlu' where phone = '5321112233'`); await b.query(`update customers set name = 'Ayşe Kaya' where phone = '5321112233'`);
  await poll1(); await poll2(); await poll1();
  for (const db of [s.local, b]) { const c = await byPhone(db, '5321112233'); assert.deepEqual([c.name, c.note, c.waiting], ['Ayşe Kaya', 'Az tuzlu', 0]); }
  const [c] = await list('Ayşe'); const full = ok(await crm(`/${c.id}`)); ok(await crm(`/${c.id}`, { ...full, phone: '0 532 999 88 77', addresses: [{ label: 'İş', address: 'Liman Cad. 9' }] }, 'PUT'));
  await poll1(); await poll2();
  for (const db of [s.local, b]) { assert.equal((await byPhone(db, '5329998877')).name, 'Ayşe Kaya'); assert.deepEqual((await db.query('select address from customer_addresses where active')).rows, [{ address: 'Liman Cad. 9' }]); }
  const yeni = ok(await crm('', { name: 'Merkezden', phone: '5300000001' }), 201); await poll1(); assert.equal((await byPhone(s.local, '5300000001')).id, yeni.id);
  assert.equal((await crm('', { name: 'Aynı', phone: '5300000001' })).status, 409); assert.equal((await crm('', { name: '' })).status, 400);
});

test('aynı telefon iki şubede ayrı kaydedilmişse tek kartta birleşir; başkasının telefonu geri alınır', async () => {
  await s.local.query(`insert into customers(name, phone) values ('Can', '5401112233')`); await b.query(`insert into customers(name, phone, note) values ('Can Bey', '5401112233', 'Cam kenarı')`);
  await poll1(); await poll2(); await poll1();
  assert.equal((await list('540111')).length, 1); for (const db of [s.local, b]) { const c = await byPhone(db, '5401112233'); assert.deepEqual([c.name, c.note, c.waiting], ['Can', 'Cam kenarı', 0]); }
  // İki şube çevrimdışıyken aynı yeni telefonu farklı kişilere yazar: ilk gelen kalır.
  await s.local.query(`update customers set phone = '5550000000' where phone = '5401112233'`); await b.query(`update customers set phone = '5550000000' where phone = '5329998877'`);
  await poll1(); await poll2(); await poll2(); await poll1();
  for (const db of [s.local, b]) { assert.equal((await byPhone(db, '5550000000')).name, 'Can'); assert.equal((await byPhone(db, '5329998877')).name, 'Ayşe Kaya'); assert.equal((await one(db, 'select count(*)::int n from customer_changes')).n, 0); }
  assert.match((await one(b, 'select title from messages')).title, /telefon/);
  // Merkezde iki kişinin telefonu yer değiştirir.
  const ids = Object.fromEntries((await list()).map((c) => [c.name, c.id])); const set = async (n, phone) => ok(await crm(`/${ids[n]}`, { ...ok(await crm(`/${ids[n]}`)), phone }, 'PUT'));
  await set('Can', ''); await set('Ayşe Kaya', '5550000000'); await set('Can', '5329998877'); await poll1(); await poll2();
  for (const db of [s.local, b]) { assert.equal((await byPhone(db, '5550000000')).name, 'Ayşe Kaya'); assert.equal((await byPhone(db, '5329998877')).name, 'Can'); }
});

test('veresiye şubede kalır, sınırı izinle merkezden değişir; adsız kart gitmez', async () => {
  const can = await byPhone(s.local, '5329998877'); await s.local.query(`insert into customer_ledger(customer_id, amount, note) values ($1, 7500, 'Test')`, [can.id]); await s.local.query(`insert into customers(name, card_no) values ('Kart ABC123', 'ABC123')`); await poll1();
  const [c] = await list('Can'); assert.equal(c.balance, 7500); assert.equal((await list('ABC123')).length, 0); assert.equal(ok(await crm('?group=debt')).customers.length, 1);
  const limit = async () => { ok(await crm(`/${c.id}/limit`, { restaurant_id: s.branchId, credit_limit: 50000 })); await poll1(); return (await byPhone(s.local, '5329998877')).credit_limit; };
  assert.equal(await limit(), 0, 'izin yokken değişmez'); await s.local.query(`insert into settings values ('central_manage', 'true') on conflict (key) do update set value = excluded.value`); assert.equal(await limit(), 50000);
  assert.equal((await crm(`/${c.id}/limit`, { restaurant_id: id2, credit_limit: 5.5 })).status, 400); assert.equal((await crm(`/${c.id}/erase`, {})).status, 409, 'borcu olan silinemez');
});

test('kasa veya merkez yedekten dönünce kayıtlar yeniden bağlanır, çiftlenmez', async () => {
  const before = (await list()).length; await s.local.query('update customer_sync set central_id = null, base = null'); await s.local.query(`update settings set value = jsonb_set(value, '{rev}', '0') where key = 'crm_state'`);
  await poll1(); await poll1(); assert.equal((await list()).length, before); assert.equal((await one(s.local, `select count(*)::int n from customer_sync where central_id is null and not erased`)).n, 0);
  await b.query(`update settings set value = jsonb_set(value, '{rev}', '900000000') where key = 'crm_state'`); await b.query(`update customer_sync set central_id = gen_random_uuid() where customer_id = (select id from customers where phone = '5329998877')`); await b.query(`update customers set note = 'Dönüş' where phone = '5329998877'`);
  await poll2(); await poll2(); assert.equal((await list()).length, before); assert.equal((await list('Can'))[0].name, 'Can');
});

test('KVKK silme her yerde uygulanır; açık işi olan şube sonra siler', async () => {
  const [c] = await list('Ayşe'); const local = await byPhone(b, '5550000000'); await b.query(`insert into reservations(name, phone, at, party, customer_id) values ('Ayşe', '05550000000', now(), 2, $1)`, [local.id]);
  ok(await crm(`/${c.id}/erase`, {})); await poll1(); await poll2();
  assert.equal((await crm(`/${c.id}`)).status, 404); assert.equal(await byPhone(s.local, '5550000000'), undefined); assert.ok(await byPhone(b, '5550000000'), 'bekleyen rezervasyon varken durur');
  await b.query(`update reservations set status = 'seated'`).catch(() => b.query('delete from reservations')); await poll2(); assert.equal(await byPhone(b, '5550000000'), undefined);
  const gone = await one(b, 'select name, active from customers where id = $1', [local.id]); assert.deepEqual(gone, { name: 'Silinen müşteri', active: false });
  // Kasadan silme de yayılır.
  const m = await byPhone(s.local, '5300000001'); ok(await s.api(`/customers/${m.id}/erase`, {})); await poll1(); await poll2(); assert.equal(await byPhone(b, '5300000001'), undefined); assert.equal((await list('Merkezden')).length, 0);
  assert.equal((await one(s.central, `select count(*)::int n from customers where erased and (phone is not null or name <> 'Silinen müşteri')`)).n, 0);
});

test('firmalar birbirinin müşterisini görmez; bölüm yetkisi ve ayar geçerlidir', async () => {
  const other = await addRestaurant(s.central, 'Başka Firma'); const mine = (await list('Can'))[0];
  assert.equal((await s.panel(`/crm/${mine.id}?company=${other.company_id}`)).status, 404); assert.equal((await s.panel('/crm')).status, 400, 'bütün firmalar birden listelenmez');
  const enter = async (sections, company_id) => { const username = `u${randomBytes(3).toString('hex')}`; const u = ok(await s.panel('/users', { username, name: 'Ofis', company_id, sections }), 201); const { cookie } = await s.web('/api/panel-giris', { body: { username, password: u.password }, headers: { 'x-panel': '1' } }); return (p, body, method) => s.call(s.hubUrl, `/api/panel${p}`, { body, method, headers: { cookie, 'x-panel': '1' } }); };
  const own = await enter(['crm'], company); assert.ok(ok(await own('/crm')).total > 0); ok(await own(`/crm/${mine.id}`)); ok(await own('/crm', { name: 'Ofisten' }), 201); assert.equal((await (await enter(['summary'], company))('/crm')).status, 403);
  const foe = await enter(['crm'], other.company_id); assert.equal(ok(await foe(`/crm?company=${company}`)).total, 0); assert.equal((await foe(`/crm/${mine.id}`, { name: 'x' }, 'PUT')).status, 404);
  // Şube başka firmaya geçince eski firmanın ortak kartları taşınmaz.
  await s.central.query('update restaurants set company_id = $2 where id = $1', [id2, other.company_id]); await b.query(`insert into customers(name, phone) values ('Yeni firma müşterisi', '5440000000')`); await poll2(); await poll2();
  assert.deepEqual(ok(await foe('/crm')).customers.map((c) => c.name), ['Yeni firma müşterisi']);
  // Ayar kapalıyken yeni müşteri gitmez, silme talebi yine gider.
  await s.local.query(`insert into settings values ('crm_central', 'false') on conflict (key) do update set value = excluded.value`); await s.local.query(`insert into customers(name, phone) values ('Gizli', '5450000000')`); await poll1(); assert.equal((await list('Gizli')).length, 0);
  await s.local.query(`delete from customer_ledger`); const can = await byPhone(s.local, '5329998877'); ok(await s.api(`/customers/${can.id}/erase`, {})); await poll1(); assert.equal((await list('Can')).length, 0);
});
