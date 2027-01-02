// İleri saatli web siparişi: saat seçimi, beklemeye alma, saatinde mutfağa düşme ve hata durumu.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { syncOnce } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';
import { runPlanned } from '../src/local/ileri.js';
import { randomUUID } from 'node:crypto';
import { saveIncoming } from '../src/local/extras.js';
import { slots, slotOk } from '../src/shared/saat.js';

let s; let T; let slug; let phone = 5300000000; const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data).slice(0, 300)); return r.data; };
const order = (x = {}, p = 'Lahmacun') => s.web(`/api/public/${slug}/orders`, { body: { type: 'takeaway', name: 'Ali', phone: String(++phone), items: [{ product_id: s.products[p].id, qty: 1 }], ...x } });
before(async () => { s = await startSystem(); T = { db: s.local, url: s.hubUrl, apiKey: s.apiKey }; ok(await s.api('/settings', { web_ordering: true }, 'PUT')); await syncOnce(T); await pollInbox(T); slug = (await one(s.central, 'select slug from restaurants')).slug; }); after(() => s?.stop());

test('saatler: sipariş saatleri içinde, bugün ve yarın; gece yarısını geçen mesai', () => {
  const now = new Date('2027-01-04T09:10:00+03:00'); const list = slots('10:00', '22:00', 45, now); assert.equal(list[0], new Date('2027-01-04T10:00:00+03:00').toISOString()); assert.equal(list.length, 48); assert.equal(list.at(-1), new Date('2027-01-05T21:30:00+03:00').toISOString());
  assert.equal(slots('18:00', '02:00', 45, now)[0], new Date('2027-01-04T18:00:00+03:00').toISOString()); assert.ok(slotOk('2027-01-05T01:30:00+03:00', '18:00', '02:00', now));
  for (const v of ['2027-01-04T09:20:00+03:00', '2027-01-04T23:00:00+03:00', '2027-01-06T12:00:00+03:00', '2027-01-04T12:07:00+03:00', 'x']) assert.equal(slotOk(v, '10:00', '22:00', now), false, v);
});

test('onaylanan sipariş bekler, saati gelince mutfağa düşer, merkez numarayı öğrenir', async () => {
  assert.deepEqual(ok(await s.web(`/api/public/${slug}/menu`)).slots, []); const at = slots(null, null).at(-1); assert.equal((await order({ at })).status, 409); ok(await s.api('/settings', { web_schedule: true }, 'PUT')); await pollInbox(T);
  const m = ok(await s.web(`/api/public/${slug}/menu`)); assert.ok(m.slots.includes(at)); assert.equal((await order({ at: '2020-01-01' })).status, 409); const { id } = ok(await order({ at }), 201); await pollInbox(T);
  assert.equal(ok(await s.api(`/incoming/${id}/accept`, {})).planned, true); assert.equal(ok(await s.api('/status')).planned, 1); await pollInbox(T); let w = ok(await s.web(`/api/public/${slug}/orders/${id}`)); assert.deepEqual([w.status, w.order_no], ['accepted', null]);
  assert.equal(await runPlanned(s.local), 0); await s.local.query(`update incoming_orders set due_at = now() + interval '10 minutes' where id = $1`, [id]); assert.equal(await runPlanned(s.local), 1); assert.equal(await runPlanned(s.local), 0);
  const o = await one(s.local, 'select o.delivery_note, i.kitchen_status from incoming_orders n join orders o on o.id = n.order_id join order_items i on i.order_id = o.id where n.id = $1', [id]); assert.equal(o.kitchen_status, 'sent'); assert.match(o.delivery_note, /^\d\d:\d\d için\./);
  await pollInbox(T); w = ok(await s.web(`/api/public/${slug}/orders/${id}`)); assert.ok(w.order_no > 0);
});

test('bu arada tükenen ürün siparişi kaybettirmez; bekleyen sipariş reddedilebilir veya öne alınabilir', async () => {
  const at = slots(null, null).at(-1); const a = ok(await order({ at }), 201).id; const b = ok(await order({ at }, 'Su'), 201).id; await pollInbox(T); const c = randomUUID(); await saveIncoming(s.local, { id: c, source: 'web', type: 'takeaway', table_id: null, name: 'Veli', phone: '', address: '', note: '', items: [{ product_id: s.products['Su'].id, qty: 1, options: [], note: '' }], total: 0, at }); for (const id of [a, b, c]) ok(await s.api(`/incoming/${id}/accept`, {}));
  ok(await s.api(`/products/${s.products['Lahmacun'].id}/sold-out`, { sold_out: true })); await s.local.query(`update incoming_orders set due_at = now() where id = $1`, [a]); await runPlanned(s.local);
  const box = ok(await s.api('/incoming')); const x = box.find((i) => i.id === a); assert.equal(x.status, 'pending'); assert.match(x.reason, /tükendi/); ok(await s.api(`/incoming/${b}/reject`, { reason: 'Restoran yoğun' })); assert.ok(ok(await s.api(`/incoming/${c}/accept`, { now: true })).order_no);
  await pollInbox(T); assert.equal(ok(await s.web(`/api/public/${slug}/orders/${b}`)).status, 'rejected');
});

test('kapalıyken yalnız ileri saat için sipariş alınır', async () => {
  const at = (h) => new Date(Date.now() + 3 * 3600_000 + h * 3600_000).toISOString().slice(11, 16); await s.central.query('update restaurants set web_from = $1, web_to = $2', [at(2), at(5)]);
  const m = ok(await s.web(`/api/public/${slug}/menu`)); assert.equal(m.later, true); assert.ok(m.modes.length && m.slots.length); assert.equal((await order({}, 'Su')).status, 409); 
});
