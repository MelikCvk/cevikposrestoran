// Merkezde Excel ile toplu menü: dosya okuma, önizleme, şablona yazma, şubeye gönderme.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startSystem, one } from './helpers.js';
import { pollInbox } from '../src/local/inbox.js';
import { readTable } from '../src/shared/marka/tablo.js';
import { parseMenu } from '../src/shared/menu-tablo.js';

let s; let T; let t; let text; const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data).slice(0, 300)); return r.data; }; const open = async () => { t = ok(await s.panel(`/templates/${t.id}`)); return t.categories.flatMap((k) => k.products); };
before(async () => { s = await startSystem(); T = { db: s.local, url: s.hubUrl, apiKey: s.apiKey }; text = await readTable(new Blob([await readFile(new URL('./ornek-menu.xlsx', import.meta.url))])); }); after(() => s?.stop());

test('xlsx dosyası okunur: sayı, yüzde, özel karakter ve boş satır', async () => {
  assert.deepEqual(parseMenu(text), [{ category: 'İçecekler', name: 'Ayran', price: 4250, rate: 10, description: '', takeaway: null }, { category: 'İçecekler', name: 'Şalgam & "acılı"', price: 6000, rate: 10, description: 'Büyük <boy>', takeaway: 1 }, { category: 'Yeni Kategori', name: 'Özel Tabak', price: 125000, rate: 20, description: '=1', takeaway: null }]);
  await assert.rejects(readTable(new Blob(['PK\u0003\u0004bozuk'])), /okunamadı/); await assert.rejects(readTable(new Blob([new Uint8Array([0xd0, 0xcf, 0x11])])), /xlsx/); assert.equal(await readTable(new Blob([new Uint8Array([0xde])])), 'Ş');
});

test('önizleme yazmaz, yükleme şablona yazar; seçenek ve reçete kalır, şubeye gider', async () => {
  const firm = (await one(s.central, 'select company_id id from restaurants')).id; t = ok(await s.panel(`/templates?company=${firm}`, { name: 'Ana' }), 201); await open();
  const cats = [{ name: 'Soğuk', products: [{ name: 'AYRAN', price: 4000, half_price: 2000, vat_rate: 10, options: [{ name: 'Boy', choices: [{ name: 'Büyük', price: 500 }] }], recipe: [{ name: 'Yoğurt', unit: 'g', qty: 100 }] }, { name: 'Kalan', price: 100, vat_rate: 10 }] }];
  ok(await s.panel(`/templates/${t.id}`, { categories: cats, updated_at: t.updated_at, restaurant_ids: [s.branchId] }, 'PUT')); await open();
  const look = ok(await s.panel(`/templates/${t.id}/import`, { text })); assert.deepEqual([look.added, look.changed, look.categories, look.prices.length], [2, 1, 2, 1]); assert.equal((await open()).length, 2);
  assert.equal((await s.panel(`/templates/${t.id}/import`, { text, preview: false, updated_at: '2020-01-01' })).status, 409); ok(await s.panel(`/templates/${t.id}/import`, { text, preview: false, updated_at: t.updated_at }));
  const list = await open(); assert.equal(list.length, 4); const a = list.find((p) => p.name === 'AYRAN'); assert.equal(a.price, 4250); assert.equal(a.half_price, 2125); assert.equal(a.options.length, 1); assert.equal(a.recipe.length, 1); assert.ok(t.categories.find((k) => k.name === 'İçecekler').products.some((p) => p.name === 'AYRAN'));
  const csv = ok(await s.panel(`/templates/${t.id}/export`)); assert.equal(ok(await s.panel(`/templates/${t.id}/import`, { text: csv })).same, 4); assert.equal((await s.panel(`/templates/${t.id}/import`, { text: 'A;B;10;7' })).status, 400, 'merkezde geçersiz KDV');
  ok(await s.panel(`/templates/${t.id}/publish`, {})); await pollInbox(T); assert.equal((await one(s.local, `select price, takeaway_vat_rate v from products where name like 'Şalgam%'`)).v, 1);
});
