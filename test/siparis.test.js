// Firmanın tek sipariş sayfası: şubeler, sipariş saati, en az tutar ve firma sınırı.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { addRestaurant } from '../src/central/app.js';
import { syncOnce } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';

let s; let company; let slug; let urun;
const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data).slice(0, 300)); return r.data; };
const panel = (p, body, c = company) => s.panel(`/orderpage${p}?company=${c}`, body, body && 'PUT'); const info = (x = {}) => ({ address: 'Moda Cad. 5', phone: '0216 555 11 22', areas: 'Moda, Göztepe', from: '', to: '', min: 0, listed: true, ...x });
const order = (type = 'delivery') => s.web(`/api/public/${slug}/orders`, { body: { type, name: 'Ali', phone: `53${Math.floor(1e7 + Math.random() * 8e7)}`, address: 'Moda', items: [{ product_id: urun, qty: 1 }] } });
before(async () => { s = await startSystem(); const T = { db: s.local, url: s.hubUrl, apiKey: s.apiKey }; ok(await s.api('/settings', { web_ordering: true, online_reservations: true }, 'PUT')); await syncOnce(T); await pollInbox(T); ({ company_id: company, slug } = await one(s.central, 'select company_id, slug from restaurants')); urun = ok(await s.web(`/api/public/${slug}/menu`)).products[0].id; });
after(() => s?.stop());

test('sayfa açılınca şubeler görünür, kapalıyken ve gizliyken görünmez', async () => {
  const d = ok(await panel('')); assert.equal(d.url, null); assert.equal((await s.web(`/api/siparis/${d.slug}`)).status, 404); assert.equal((await panel('', { slug: 'a' })).status, 400); ok(await panel('', { slug: 'Lezzet Köşesi', title: 'Lezzet', note: '', open: true }));
  const p = ok(await panel('')); assert.match(p.url, /\/s\/lezzet-kosesi$/); assert.match(p.svg, /<svg/); ok(await panel(`/${s.branchId}`, info())); await addRestaurant(s.central, 'Boş Şube', company);
  const w = ok(await s.web('/api/siparis/lezzet-kosesi')); assert.equal(w.name, 'Lezzet'); const b = w.branches.find((x) => x.slug === slug); assert.deepEqual([b.open, b.ordering, b.reservations, b.areas], [true, true, true, 'Moda, Göztepe']); assert.equal(w.branches.find((x) => x.slug !== slug).open, false);
  assert.equal(JSON.stringify(w).includes(s.branchId), false); assert.equal(ok(await s.web(`/api/public/${slug}/menu`)).firm, 'lezzet-kosesi'); ok(await panel(`/${s.branchId}`, info({ listed: false }))); assert.equal(ok(await s.web('/api/siparis/lezzet-kosesi')).branches.length, 1); ok(await panel(`/${s.branchId}`, info()));
});

test('sipariş saati dışında web siparişi alınmaz; en az tutar yalnız pakette geçerli', async () => {
  const at = (h) => new Date(Date.now() + 3 * 3600_000 + h * 3600_000).toISOString().slice(11, 16); ok(await panel(`/${s.branchId}`, info({ from: at(1), to: at(2) })));
  const m = ok(await s.web(`/api/public/${slug}/menu`)); assert.deepEqual(m.modes, []); assert.equal(m.closed, `${at(1)} - ${at(2)}`); assert.match((await order()).data.error, /Sipariş saatlerimiz/);
  ok(await panel(`/${s.branchId}`, info({ from: at(-1), to: at(1), min: 9_000_000 }))); assert.match((await order()).data.error, /en az 90.000 TL/); ok(await order('takeaway'), 201); ok(await panel(`/${s.branchId}`, info({ from: at(2), to: at(1) }))); ok(await order(), 201);
  for (const x of [{ from: '10:00' }, { from: '10:00', to: '10:00' }, { from: '25:00', to: '10:00' }, { min: -1 }, { phone: 'abc' }]) assert.equal((await panel(`/${s.branchId}`, info(x))).status, 400);
});

test('başka firma bu şubeyi düzenleyemez, aynı adresi alamaz', async () => {
  const o = await addRestaurant(s.central, 'Başka Firma'); assert.equal((await panel(`/${s.branchId}`, info(), o.company_id)).status, 404); assert.equal((await panel('', { slug: 'lezzet-kosesi', open: true }, o.company_id)).status, 409); assert.equal((await s.panel('/orderpage')).status, 400);
});
