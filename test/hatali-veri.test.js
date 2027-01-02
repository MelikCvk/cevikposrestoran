// Bozuk karakter, aşırı büyük sayı ve olmayan kayıt: program hatası yerine anlaşılır uyarı dönmeli.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem } from './helpers.js';
let s; before(async () => { s = await startSystem(); }); after(() => s.stop());

test('boş karakter içeren yazı temizlenir, kayıt açılır', async () => {
  const r = await s.api('/suppliers', { name: 'Anadolu\u0000 Gıda' }); assert.equal(r.status, 201);
  assert.equal((await s.local.query(`select count(*)::int n from suppliers where name = 'Anadolu Gıda'`)).rows[0].n, 1);
});
test('arama kutusundaki geçersiz karakter 500 vermez', async () => {
  const r = await s.api('/customers?q=%00'); assert.ok(r.status < 500, String(r.status)); assert.doesNotMatch(r.data?.error ?? '', /Beklenmeyen/);
});
test('firma adındaki geçersiz karakter merkezde de uyarı olur', async () => {
  const r = await s.panel('/companies', { name: 'A\u0000B' }); assert.ok(r.status < 500, String(r.status));
});
