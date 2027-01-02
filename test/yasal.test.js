// Gizlilik sayfası: koddaki çerezlerle aynı olmalı, yalnız kurucu düzenlemeli.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { startSystem } from './helpers.js';
import { COOKIES } from '../src/central/yasal.js';

let s; before(async () => { s = await startSystem(); }); after(() => s?.stop());
const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data).slice(0, 300)); return r.data; };

test('koddaki her çerez ve tarayıcı kaydı sayfada yazar', () => {
  const src = readdirSync('src', { recursive: true }).filter((f) => /\.(js|html)$/.test(f) && !f.includes('onizleme')).map((f) => readFileSync(`src/${f}`, 'utf8')).join('\n');
  assert.equal(src.match(/set-cookie'|\.cookie\(/gi).length, 7, 'çerez yazan yer eklendi veya silindi: src/central/yasal.js listesini kontrol edin'); assert.equal(src.match(/localStorage\.setItem\(/g).length, 5, 'tarayıcı kaydı eklendi: src/central/yasal.js listesini kontrol edin');
  for (const [name] of COOKIES) for (const k of name.split(', ')) assert.ok(src.includes(k.replace('…', '')), k);
  assert.equal(/googletagmanager|google-analytics|connect\.facebook|doubleclick/i.test(src), false, 'takip kodu onay penceresi olmadan eklenemez');
});

test('bilgiyi yalnız kurucu yazar; sayfa herkese açıktır ve yazılanı zararsız gösterir', async () => {
  assert.match(ok(await s.web('/gizlilik')), /henüz girilmedi/); assert.equal((await s.web('/api/panel/legal')).status, 401);
  const d = { title: 'Örnek <b>Yazılım</b>', address: 'İstanbul', email: 'kvkk@ornek.com', host: 'Örnek Sunucu, Türkiye' };
  assert.equal((await s.panel('/legal', { ...d, email: 'yok' }, 'PUT')).status, 400); assert.equal((await s.panel('/legal', { ...d, title: '' }, 'PUT')).status, 400); ok(await s.panel('/legal', d, 'PUT'));
  let page = ok(await s.web('/gizlilik')); assert.ok(page.includes('&#60;b&#62;Yazılım') && page.includes('kvkk@ornek.com')); assert.equal(page.includes('<b>Yazılım'), false); assert.equal(page.includes('Türkiye dışındadır'), false);
  ok(await s.panel('/legal', { ...d, abroad: true }, 'PUT')); assert.ok(ok(await s.web('/gizlilik')).includes('Türkiye dışındadır'));
  const u = ok(await s.panel('/users', { username: 'ekip', name: 'Ekip', sections: ['summary', 'releases', 'branches'] }), 201); const enter = await s.web('/api/panel-giris', { body: { username: 'ekip', password: u.password }, headers: { 'x-panel': '1' } });
  assert.equal((await s.call(s.hubUrl, '/api/panel/legal', { headers: { cookie: enter.cookie, 'x-panel': '1' } })).status, 403);
});
