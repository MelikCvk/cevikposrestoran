import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startSystem, one } from './helpers.js';
import { createQrMenu, buildMenu, idFor } from '../src/local/qrmenu/index.js';

// Sahte QR Menü sunucusu: qrmenu.cevikpos.com /api/v1 uçlarının kasanın kullandığı kadarı.
const KEY = 'qrm_dogruAnahtar1234567890';
const qr = { siparisler: [], cagrilar: [], menus: [], durumlar: [], kapanan: [], surum: 1 };
let s; let server; let q; let base;
const siparis = (id, masa, kalemler, extra = {}) => { const o = { id, masa, durum: 'yeni', not: '', toplam: kalemler.reduce((a, k) => a + k.tutar, 0), olusturma: Date.now(), guncelleme: Date.now(), kalemler, ...extra }; qr.siparisler.push(o); qr.surum++; return o; };
const kalem = (urunKod, ad, adet, birimFiyat, secenek = '') => ({ urunId: 1, urunKod, ad, secenek, adet, birimFiyat, tutar: adet * birimFiyat });

before(async () => {
  server = http.createServer((req, res) => { let raw = ''; req.on('data', (d) => { raw += d; }).on('end', () => {
    const reply = (c, b) => res.writeHead(c, { 'content-type': 'application/json' }).end(JSON.stringify(b));
    const u = new URL(req.url, 'http://x'); const body = raw ? JSON.parse(raw) : null; const n = (k) => Number(u.searchParams.get(k) ?? 0);
    if (req.headers.authorization !== `Bearer ${KEY}`) return reply(401, { hata: 'API anahtarı geçersiz.' });
    const p = u.pathname.replace('/api/v1', '');
    if (p === '/isletme') return reply(200, { id: 7, ad: 'Deneme Lokanta', slug: 'deneme', siparisAcik: true, cagriAcik: true, masalar: ['Salon 1', '3', 'Teras 9'], surum: qr.surum });
    if (p === '/menu' && req.method === 'PUT') {
      if (body.urunler.some((x) => x.fiyat < 0)) return reply(400, { hata: 'Menü uygulanmadı; hiçbir değişiklik yapılmadı.', hatalar: ['urunler[0]: fiyat hatalı.'] });
      qr.menus.push(body); return reply(200, { eklenen: body.urunler.length, guncellenen: 0, gizlenen: 0, yeniKategori: body.kategoriler.length });
    }
    if (p === '/siparisler' && u.searchParams.has('degisen')) {
      const l = qr.siparisler.filter((x) => x.guncelleme > n('degisen')).sort((a, b) => a.guncelleme - b.guncelleme);
      return reply(200, { siparisler: l, sonra: 0, degisen: l.length ? l.at(-1).guncelleme : n('degisen') });
    }
    if (p === '/siparisler') { const l = qr.siparisler.filter((x) => x.id > n('sonra')); return reply(200, { siparisler: l, sonra: l.length ? l.at(-1).id : n('sonra') }); }
    let m = p.match(/^\/siparisler\/(\d+)\/durum$/);
    if (m) {
      const o = qr.siparisler.find((x) => x.id === Number(m[1])); if (!o) return reply(404, { hata: 'Sipariş bulunamadı.' });
      if (['teslim', 'iptal'].includes(o.durum) && o.durum !== body.durum) return reply(409, { hata: 'Sipariş kapanmış.' });
      qr.durumlar.push([o.id, body.durum]); o.durum = body.durum; return reply(200, o);
    }
    if (p === '/cagrilar') { const l = qr.cagrilar.filter((x) => x.id > n('sonra')); return reply(200, { cagrilar: l, sonra: l.length ? l.at(-1).id : n('sonra') }); }
    m = p.match(/^\/cagrilar\/(\d+)\/kapat$/);
    if (m) { qr.kapanan.push(Number(m[1])); return reply(200, {}); }
    if (p === '/bekle') return reply(200, { surum: qr.surum });
    reply(404, { hata: 'yok' });
  }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}/api/v1`;
  s = await startSystem({ local: (db) => ({ qrmenu: (q = createQrMenu(db, { wait: 50, every: 0 })) }) });
});
after(async () => { await s?.stop(); server.close(); });
const incoming = async () => (await s.api('/incoming')).data.filter((i) => i.source === 'qrmenu');

test('kurulum: yanlış anahtar reddedilir, eski siparişler aktarılmaz, menü TL olarak gider', async () => {
  siparis(1, '3', [kalem('', 'Çay', 1, 25)]); // kurulumdan önce
  assert.equal((await s.api('/qrmenu/settings', { key: 'qrm_yanlisAnahtar12345', url: base }, 'PUT')).status, 422);
  assert.equal((await s.api('/qrmenu/settings', { key: 'yanlis', url: base }, 'PUT')).status, 400);
  assert.equal((await s.api('/qrmenu/settings', { key: KEY, url: 'http://qrmenu.example/api/v1' }, 'PUT')).status, 400, 'https olmayan uzak adres');
  const r = await s.api('/qrmenu/settings', { key: KEY, url: base }, 'PUT');
  assert.equal(r.status, 200); assert.equal(r.data.name, 'Deneme Lokanta'); assert.ok(!r.data.menu.error);
  const menu = qr.menus.at(-1); const ayran = menu.urunler.find((x) => x.ad === 'Ayran');
  assert.deepEqual([ayran.kod, ayran.fiyat, ayran.tukendi, menu.eksikleriGizle], [s.products.Ayran.id, 45, false, true]);
  assert.equal(menu.kategoriler.length, 5);
  const g = (await s.api('/qrmenu/settings')).data;
  assert.equal(g.enabled, true); assert.ok(!JSON.stringify(g).includes(KEY), 'anahtar ekrana dönmez');
  assert.deepEqual(g.missing_tables, ['3', 'Teras 9'], '"3" iki bölümde var, Teras yok');
  await q.cycle(); assert.equal((await incoming()).length, 0, 'eski sipariş gelmez');
});

test('masadan sipariş kasaya düşer, onay/hazır/ödeme misafire bildirilir, tekrar gelmez', async () => {
  siparis(2, 'Salon 1', [kalem(s.products.Ayran.id, 'Ayran', 2, 45), kalem('', 'Künefe', 1, 210, 'Kaymaklı'), kalem('', 'Olmayan Ürün', 1, 50)], { not: 'Acısız' });
  await q.cycle(); await q.cycle(); await q.cycle();
  const l = await incoming(); assert.equal(l.length, 1, 'tekrar eden turda kopya açılmaz');
  const i = l[0]; assert.equal(i.table_name, 'Salon 1'); assert.equal(i.total, 35000); assert.match(i.note, /Masa Salon 1/); assert.match(i.note, /Acısız/);
  assert.deepEqual(i.items.map((x) => [x.name, x.qty]), [['Ayran', 2], ['Künefe', 1], ['Olmayan Ürün', 1]]);
  assert.deepEqual(i.items[1].options, ['Kaymaklı']);
  const o = (await s.api(`/incoming/${i.id}/accept`, {})).data;
  const lines = (await s.local.query('select product_id, product_name, unit_price, qty from order_items where order_id = $1 order by created_at, product_name', [o.id])).rows;
  assert.ok(lines.some((x) => x.product_id === s.products['Künefe'].id && x.unit_price === 21000), 'kodsuz ürün adla eşlenir');
  await q.cycle(); assert.deepEqual(qr.durumlar.at(-1), [2, 'hazirlaniyor']);
  const n = qr.durumlar.length; await q.cycle(); assert.equal(qr.durumlar.length, n, 'aynı durum tekrar gönderilmez');
  await s.local.query(`update order_items set kitchen_status = 'ready' where order_id = $1`, [o.id]);
  await q.cycle(); assert.deepEqual(qr.durumlar.at(-1), [2, 'hazir']);
  const view = (await s.api(`/tables/${s.tables[0].id}/order`)).data;
  await s.pay(view, view.total);
  await q.cycle(); assert.deepEqual(qr.durumlar.at(-1), [2, 'teslim']);
  assert.equal((await one(s.local, 'select reported from incoming_orders where id = $1', [i.id])).reported, true);
});

test('eşleşmeyen masa paket olarak gelir; reddedilen sipariş iptal bildirilir', async () => {
  siparis(3, 'Teras 9', [kalem(s.products.Su.id, 'Su', 1, 20)]);
  await q.cycle();
  const i = (await incoming())[0]; assert.equal(i.type, 'takeaway'); assert.equal(i.name, 'QR masa Teras 9'); assert.match(i.note, /kasada bu adla masa yok/);
  await s.api(`/incoming/${i.id}/reject`, { reason: 'Kapandık' });
  await q.cycle(); assert.deepEqual(qr.durumlar.at(-1), [3, 'iptal']);
});

test('QR Menü\'de iptal edilen sipariş kasada düşer ve geri bildirilmez', async () => {
  const o = siparis(4, 'Salon 1', [kalem(s.products.Kola.id, 'Kola', 1, 70)]);
  await q.cycle(); assert.equal((await incoming()).length, 1);
  o.durum = 'iptal'; o.guncelleme = Date.now() + 5; qr.surum++;
  const n = qr.durumlar.length; await q.cycle(); await q.cycle();
  assert.equal((await incoming()).length, 0);
  const r = await one(s.local, 'select status, reason from incoming_orders where id = $1', [idFor('siparis', 7, 4)]);
  assert.deepEqual([r.status, r.reason], ['rejected', "QR Menü'de iptal edildi"]); assert.equal(qr.durumlar.length, n);
});

test('garson çağrısı Mesajlar\'a düşer, okununca QR Menü\'de kapanır', async () => {
  qr.cagrilar.push({ id: 11, masa: '5', tur: 'hesap', durum: 'bekliyor', olusturma: Date.now(), guncelleme: Date.now() }); qr.surum++;
  await q.cycle(); await q.cycle();
  const msgs = (await s.api('/messages')).data.filter((x) => x.title === 'Masa 5 hesap istiyor'); assert.equal(msgs.length, 1);
  assert.deepEqual(qr.kapanan, []);
  await s.api('/messages/seen', {}); await q.cycle(); assert.deepEqual(qr.kapanan, [11]);
  await q.cycle(); assert.deepEqual(qr.kapanan, [11], 'bir kez kapatılır');
});

test('menü: tükendi ve porsiyon gider, hata ekranda görünür, değişmeyen menü yeniden gönderilmez', async () => {
  await s.local.query(`update products set sold_out = true where id = $1`, [s.products.Lahmacun.id]);
  await s.local.query(`update products set options = $2 where id = $1`, [s.products['Adana Kebap'].id, JSON.stringify([{ name: 'Porsiyon', required: true, multi: false, choices: [{ name: 'Tam', price: 0 }, { name: 'Bir buçuk', price: 15000 }] }])]);
  await s.local.query(`update products set active = false where id = $1`, [s.products.Su.id]);
  const n = qr.menus.length; await q.cycle(); assert.equal(qr.menus.length, n + 1);
  const m = qr.menus.at(-1);
  assert.equal(m.urunler.find((x) => x.ad === 'Lahmacun').tukendi, true);
  assert.deepEqual(m.urunler.find((x) => x.ad === 'Adana Kebap').secenekler, [{ ad: 'Tam', fiyat: 380 }, { ad: 'Bir buçuk', fiyat: 530 }]);
  assert.ok(!m.urunler.some((x) => x.ad === 'Su'), 'pasif ürün gönderilmez (QR Menü\'de gizlenir)');
  await q.cycle(); assert.equal(qr.menus.length, n + 1, 'değişmeyen menü tekrar gitmez');
  assert.equal((await s.api('/qrmenu/menu', {})).status, 200); assert.equal(qr.menus.length, n + 2, 'elle gönderme her zaman gider');
  const { body } = await buildMenu(s.local, false); assert.equal(body.eksikleriGizle, false);
});

test('bağlantı kaldırılınca hiçbir şey çekilmez; QR siparişleri merkeze bildirilmez', async () => {
  const sent = (await s.local.query(`select count(*)::int n from incoming_orders i where i.status <> 'pending' and not i.reported and i.source not in ('kiosk', 'qrmenu')`)).rows[0].n;
  assert.equal(sent, 0);
  assert.equal((await s.api('/qrmenu/settings', { enabled: false }, 'PUT')).status, 200);
  siparis(5, 'Salon 1', [kalem(s.products.Ayran.id, 'Ayran', 1, 45)]);
  assert.equal(await q.cycle(), false); assert.equal((await incoming()).length, 0);
  assert.equal((await s.api('/qrmenu/settings')).data.enabled, false);
  assert.equal((await s.as('garson', '/qrmenu/settings')).status, 403, 'yalnız sahip');
});
