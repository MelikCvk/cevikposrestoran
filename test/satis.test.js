import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startSystem, one, dbUrl } from './helpers.js';
import { createBackup, restoreBackup } from '../src/shared/backup.js';
import { createPool } from '../src/shared/util.js';
import { LOCAL_MIGRATIONS } from '../src/shared/migrate.js';
import { syncOnce } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';
import { parseTable } from '../src/local/menu-import.js';

let s;
before(async () => { s = await startSystem(); });
after(() => s?.stop());
const target = () => ({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });
const jpeg = (n) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(500, n)]).toString('base64');

test('Excel tablosu: önizleme, yükleme, hata ve geri okuma', async () => {
  assert.deepEqual(parseTable('a;"b;""c""\nd";e\r\n\r\nf;g;h'), [['a', 'b;"c"\nd', 'e'], ['f', 'g', 'h']]);
  const text = 'Kategori\tÜrün\tFiyat\tKDV\tAçıklama\nİçecekler\tAyran\t1.045,50\t\t\nTatlılar\tFırın Sütlaç\t₺120\t%10\tSüt içerir\nTatlılar\tKazandibi\t130.5\t10\t';
  const p = (await s.api('/menu/import', { text })).data;
  assert.equal(p.added, 2);
  assert.deepEqual(p.prices.map((x) => [x.name, x.to]), [['Ayran', 104550]]);
  assert.equal((await s.api('/menu')).data.products.some((x) => x.name === 'Kazandibi'), false, 'önizleme yazmaz');
  assert.equal((await s.as('garson', '/menu/import', { text, preview: false })).status, 403);
  assert.equal((await s.api('/menu/import', { text, preview: false })).status, 200);
  const { products } = (await s.api('/menu')).data;
  assert.equal(products.find((x) => x.name === 'Kazandibi').price, 13050);
  assert.equal(products.find((x) => x.name === 'Ayran').price, 104550);
  assert.equal(products.length, s.menu.products.length + 2, 'var olanlar silinmez');
  const bad = await s.api('/menu/import', { text: 'A;B;abc\nA;C;10\nA;c;11', preview: false });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /1\. ürün \(B\).*\n3\. ürün.*iki kez/);
  const again = (await s.api('/menu/import', { text: (await s.api('/menu/export')).data })).data;
  assert.deepEqual([again.added, again.changed, again.categories], [0, 0, 0], 'dışa aktarılan dosya aynen geri okunur');
});

test('ürün fotoğrafı merkezdeki menüye ulaşır, değişir ve silinir', async () => {
  const { id } = s.products.Kola;
  assert.equal((await s.as('garson', `/products/${id}/image`, { data: jpeg(1) }, 'PUT')).status, 403);
  assert.equal((await s.api(`/products/${id}/image`, { data: Buffer.from('<svg onload=alert(1)>'.repeat(20)).toString('base64') }, 'PUT')).status, 400);
  const { slug } = await one(s.central, 'select slug from restaurants');
  const central = async () => { await syncOnce(target()); await pollInbox(target()); return (await s.web(`/api/public/${slug}/menu`)).data.products.find((p) => p.id === id).image; };
  assert.equal((await s.api(`/products/${id}/image`, { data: jpeg(1) }, 'PUT')).status, 200);
  const first = await central();
  assert.ok(first);
  assert.equal((await fetch(`${s.hubUrl}/api/public/${slug}/images/${id}`)).headers.get('content-type'), 'image/jpeg');
  await s.api(`/products/${id}/image`, { data: jpeg(2) }, 'PUT');
  assert.notEqual(await central(), first);
  await s.api('/settings', { kitchen_printer_id: null }, 'PUT'); // boş ayar da yedekten dönebilmeli
  const dir = await mkdtemp(join(tmpdir(), 'foto-')); const name = `${s.names[0]}_f`;
  await restoreBackup({ url: dbUrl(name), file: await createBackup(s.local, { dir }), migrationsDir: LOCAL_MIGRATIONS });
  const copy = createPool(dbUrl(name));
  assert.equal((await one(copy, 'select data from product_images')).data.toString('base64'), jpeg(2), 'fotoğraf yedekten aynen döner');
  assert.deepEqual((await copy.query('select * from settings order by key')).rows, (await s.local.query('select * from settings order by key')).rows);
  await copy.end(); await s.local.query(`drop database ${name} with (force)`); await rm(dir, { recursive: true });
  await s.api(`/products/${id}/image`, { data: null }, 'PUT');
  assert.equal(await central(), null);
});

test('abonelik: ödeme süreyi uzatır, süre dolunca satış durmaz', async () => {
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const set = (d) => s.panel(`/subscriptions/${s.branchId}`, { contact: 'Ali', monthly_fee: 150000, paid_until: d }, 'PUT');
  const days = async (who = 'sahip') => { await pollInbox(target()); return (await s.as(who, '/status')).data.subscription_days; };
  assert.equal((await set(day(30))).status, 200);
  assert.equal(await days(), null, 'uzun süre varken uyarı yok');
  await set(day(-5));
  assert.ok(await days() < 0);
  assert.equal(await days('garson'), null, 'personel görmez');
  assert.equal((await s.add(3, 'Çay')).status, 201);
  const r = await s.panel(`/subscriptions/${s.branchId}/payments`, { amount: 150000, months: 1, note: '' });
  assert.ok(r.data.paid_until > day(26), 'gecikmiş ödeme bugünden başlar');
  const r2 = await s.panel(`/subscriptions/${s.branchId}/payments`, { amount: 300000, months: 2, note: '' });
  assert.ok(r2.data.paid_until > day(85), 'erken ödeme üstüne eklenir');
  assert.equal(await days(), null);
  assert.equal((await s.panel('/subscriptions')).data.payments.length, 2);
});

test('patron yalnızca kendi şubesini görür', async () => {
  const { data: o } = await s.add(0, 'Lahmacun'); await s.pay(o, o.total);
  const { data: v } = await s.add(1, 'Lahmacun'); await s.api(`/orders/${v.id}/send`, {});
  await syncOnce(target());
  const other = (await s.panel('/branches', { name: 'Başka Restoran' })).data.id;
  assert.equal((await s.panel('/owners', { username: 'Ali.Usta', name: 'Ali', restaurant_ids: [] })).status, 400);
  const { password } = (await s.panel('/owners', { username: 'Ali.Usta', name: 'Ali', restaurant_ids: [s.branchId] })).data;
  assert.equal((await s.panel('/owners', { username: 'ali.usta', name: 'X', restaurant_ids: [s.branchId] })).status, 409);
  const p = (path, body, cookie) => s.web(`/api/patron${path}`, { body, headers: { cookie: cookie ?? '' } });
  assert.equal((await p('/summary')).status, 401);
  assert.equal((await p('/login', { username: 'ali.usta', password: 'yanlis' })).status, 403);
  const { cookie } = await p('/login', { username: 'ALI.usta', password });
  const d = (await p('/summary', null, cookie)).data;
  assert.equal(d.total, o.total);
  assert.equal(d.days.length, 30);
  assert.equal(d.branches.length, 1);
  assert.ok(d.open.n >= 1 && d.open.total >= o.total);
  assert.equal((await p(`/summary?branch=${other}`, null, cookie)).status, 404);
  assert.equal((await s.web('/api/panel/summary', { headers: { cookie } })).status, 401, 'panele geçemez');
  assert.equal((await fetch(`${s.hubUrl}/patron/`)).status, 200);
  const id = (await s.panel('/owners')).data[0].id;
  await s.panel(`/owners/${id}`, { name: 'Ali', active: false, restaurant_ids: [s.branchId] }, 'PUT');
  assert.equal((await p('/summary', null, cookie)).status, 401, 'kapatılan hesap hemen düşer');
  await s.panel(`/owners/${id}`, { name: 'Ali', active: true, restaurant_ids: [s.branchId] }, 'PUT');
  await s.panel(`/owners/${id}/password`, {});
  assert.equal((await p('/summary', null, cookie)).status, 401, 'şifre yenilenince eski oturum düşer');
  for (let i = 0; i < 10; i++) await p('/login', { username: 'ali.usta', password: 'x' });
  assert.equal((await p('/login', { username: 'ali.usta', password: 'x' })).status, 429);
});
