import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { syncOnce } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';

let s; let T; let token;
const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data)); return r.data; };
const d = (n) => new Date(Date.now() + 3 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);
const phone = (path, body, t = token) => s.web(`/api/personel${path}`, { body, method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${t}` } });
const plans = async () => (await s.local.query('select day::text, kind, start_time from shift_plans where user_id = $1 order by day', [s.ids.garson])).rows;
before(async () => { s = await startSystem(); T = { db: s.local, url: s.hubUrl, apiKey: s.apiKey }; await syncOnce(T); await pollInbox(T); });
after(() => s?.stop());

test('kasadan istenen izin onaylanınca plana işlenir, ikinci karar geçmez', async () => {
  ok(await s.api('/shifts', { user_id: s.ids.garson, day: d(3), kind: 'work', start_time: '09:00', end_time: '17:00' }, 'PUT'));
  const { id } = ok(await s.as('garson', '/my-leaves', { kind: 'annual', from_day: d(3), to_day: d(4) }), 201); assert.equal((await s.as('garson', '/my-leaves', { kind: 'off', from_day: d(4), to_day: d(5) })).status, 409);
  assert.equal((await s.as('garson', '/my-leaves', { kind: 'off', from_day: d(9), to_day: d(8) })).status, 400); assert.equal((await s.as('garson', `/leaves/${id}/approve`, {})).status, 403); assert.equal(ok(await s.api('/status')).leaves, 1);
  ok(await s.api(`/leaves/${id}/approve`, {})); assert.equal((await s.api(`/leaves/${id}/reject`, {})).status, 409); assert.deepEqual(await plans(), [{ day: d(3), kind: 'annual', start_time: null }, { day: d(4), kind: 'annual', start_time: null }]);
});

test('telefon sayfası yalnız kendi bilgisini gösterir, kapatılınca açılmaz', async () => {
  assert.equal((await s.as('garson', `/staff/${s.ids.garson}/phone`, {})).status, 403); const { url, svg } = ok(await s.api(`/staff/${s.ids.garson}/phone`, {})); assert.match(svg, /<svg/); token = url.split('#')[1]; assert.match(url, /\/personel\/#/);
  ok(await s.api('/shifts', { user_id: s.ids.kasiyer, day: d(1), kind: 'work', start_time: '10:00', end_time: '18:00', note: 'gizli' }, 'PUT')); ok(await s.as('garson', '/clock', {})); await pollInbox(T);
  const r = ok(await phone('/')); assert.equal(r.name, 'garson'); assert.deepEqual(r.plans.map((p) => p.day), [d(3), d(4)]); assert.ok(r.working); assert.ok(!JSON.stringify(r).includes('gizli')); assert.equal((await phone('/', undefined, 'a'.repeat(32))).status, 401);
  assert.equal(JSON.stringify((await one(s.central, 'select * from staff_links'))).includes(token), false, 'anahtarın kendisi saklanmaz');
});

test('telefondan istenen izin şubeye düşer, merkez onaylar', async () => {
  ok(await phone('/izin', { kind: 'off', from_day: d(10), to_day: d(10), note: 'Düğün' }), 201); assert.equal((await phone('/izin', { kind: 'off', from_day: d(10) })).status, 409); assert.equal((await phone('/izin', { kind: 'x', from_day: d(12) })).status, 400); await pollInbox(T);
  const l = ok(await s.api('/leaves')).list.find((x) => x.status === 'pending'); assert.equal(l.note, 'Düğün');
  ok(await s.panel(`/staff/leaves/${l.id}/approve`, {})); await pollInbox(T); let p = ok(await s.panel('/staff')); assert.match(p.branches[0].error, /merkez yönetimi kapalı/); assert.equal((await plans()).length, 2);
  ok(await s.api('/settings', { central_manage: true }, 'PUT')); ok(await s.panel(`/staff/leaves/${l.id}/approve`, {})); await pollInbox(T); await pollInbox(T); assert.equal((await plans()).at(-1).day, d(10));
  assert.equal(ok(await phone('/')).leaves[0].status, 'approved'); assert.equal((await s.panel(`/staff/leaves/${l.id}/reject`, {})).status, 409);
});

test('merkez vardiya yazar; ulaşana kadar bekliyor görünür', async () => {
  const body = { restaurant_id: s.branchId, user_id: s.ids.garson, day: d(0), kind: 'work', start_time: '08:00', end_time: '16:00' }; assert.equal((await s.panel('/staff/plan', { ...body, start_time: '8' }, 'PUT')).status, 400); assert.equal((await s.panel('/staff/plan', { ...body, user_id: s.branchId }, 'PUT')).status, 404);
  ok(await s.panel('/staff/plan', body, 'PUT')); const at = async () => ok(await s.panel(`/staff?start=${d(0)}`)).branches[0]; assert.equal((await at()).plans.find((p) => p.day === d(0)).pending, true); await pollInbox(T); assert.equal((await plans())[0].start_time, '08:00:00');
  await s.central.query(`update commands set done_at = now() - interval '5 minutes' where done_at is not null`); await pollInbox(T); const b = await at(); assert.equal(b.plans.find((p) => p.day === d(0)).pending, undefined); assert.equal(b.working.length, 1); assert.equal(b.users.length, 4);
  ok(await s.api(`/staff/${s.ids.garson}/phone`, undefined, 'DELETE')); await pollInbox(T); assert.equal((await phone('/')).status, 401);
});
