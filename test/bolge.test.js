// Bölge müdürü: yalnız kendi şubelerini görür, firma geneline dokunamaz.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';

let s; let firm; let far; let pass; const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data).slice(0, 300)); return r.data; };
const as = (path, body, method) => s.web(`/api/panel${path}`, { body, method: method ?? (body ? 'POST' : 'GET'), headers: { authorization: `Basic ${Buffer.from(`bolge:${pass}`).toString('base64')}`, 'x-panel': '1' } });
const SECTIONS = ['summary', 'reports', 'staff', 'feedback'];
before(async () => {
  s = await startSystem(); firm = (await one(s.central, 'select company_id id from restaurants')).id; far = ok(await s.panel('/branches', { name: 'Uzak', company_id: firm }), 201).id;
  const body = { username: 'bolge', name: 'Bölge', company_id: firm, sections: SECTIONS, branch_ids: [s.branchId] };
  for (const x of [{ branch_ids: [] }, { company_id: null }, { sections: ['menu'] }, { branch_ids: [s.ids.garson] }]) assert.equal((await s.panel('/users', { ...body, ...x })).status, 400);
  pass = ok(await s.panel('/users', body), 201).password;
  for (const b of [s.branchId, far]) { await s.central.query(`insert into feedback(restaurant_id, score, comment) values ($1, 3, $2)`, [b, b]); await s.central.query(`insert into tasks(restaurant_id, title, created_by) values ($1, $2, 'm')`, [b, b]); await s.central.query(`insert into staff_snapshots(restaurant_id, data) values ($1, '{}') on conflict do nothing`, [b]);
await s.central.query(`insert into users(restaurant_id, id, version, name, role_id, active) values ($1, $1, 1, 'Kişi', $1, true)`, [b]);
    await s.central.query(`insert into leave_requests(id, restaurant_id, user_id, kind, from_day, to_day) values ($1, $1, $1, 'off', current_date, current_date)`, [b]); }
});
after(() => s?.stop());

test('her ekranda yalnız kendi şubesi görünür', async () => {
  assert.equal(ok(await as('/me')).region, true);
  for (const path of ['/summary', '/reports', '/branches', '/feedback', '/staff', '/tasks', `/summary?company=${firm}`]) { const r = ok(await as(path)); const text = JSON.stringify(r); assert.ok(!text.includes(far) && !text.includes('Uzak'), path); assert.ok(text.includes(s.branchId), path); }
  assert.equal((await as(`/reports?branch=${far}`)).status, 404); assert.equal(ok(await as('/summary')).rules, null);
});

test('başka şubeye yazamaz, firma geneline dokunan uçlar kapalıdır', async () => {
  const task = (ids) => as('/tasks', { title: 'Temizlik', restaurant_ids: ids }); ok(await task([s.branchId]), 201); assert.equal((await task([far])).status, 403); assert.equal((await task([s.branchId, far])).status, 403);
  const other = (await one(s.central, 'select id from tasks where restaurant_id = $1', [far])).id; assert.equal((await as(`/tasks/${other}`, undefined, 'DELETE')).status, 409); assert.equal((await as(`/staff/leaves/${far}/approve`, {})).status, 404); ok(await as(`/staff/leaves/${s.branchId}/approve`, {}));
  assert.equal((await as('/staff/plan', { restaurant_id: far, user_id: far, day: '2027-01-04', kind: 'off' }, 'PUT')).status, 403);
  for (const [path, body, m] of [['/menu'], ['/stock'], ['/templates'], ['/crm'], ['/royalty'], ['/sent'], ['/categories'], ['/users'], ['/companies'], ['/owners'], ['/messages', {}], ['/summary/alerts', {}, 'PUT'], ['/products', {}], [`/branches/${s.branchId}`, {}, 'PUT']]) assert.equal((await as(path, body, m)).status, 403, path);
});

test('bütün firmaya çevrilince öbür şubeler açılır', async () => {
  const u = ok(await s.panel('/users')).users.find((x) => x.username === 'bolge'); assert.deepEqual(u.branch_ids, [s.branchId]); ok(await s.panel(`/users/${u.id}`, { name: u.name, company_id: firm, sections: SECTIONS, branch_ids: null }, 'PUT')); assert.ok(JSON.stringify(ok(await as('/branches'))).includes(far)); assert.equal(ok(await as('/me')).region, false);
});
