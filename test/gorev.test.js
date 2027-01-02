// Görevler ve akıllı uyarılar: merkez verir, kasada veya telefonda biter, sonucu merkeze döner.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { addRestaurant } from '../src/central/app.js';
import { syncOnce } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';

let s; let T; let company;
const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data).slice(0, 300)); return r.data; };
const poll = () => pollInbox(T); const panel = (p = '', b, m) => s.panel(`/tasks${p}?company=${company}`, b, m); const give = (x) => panel('', { title: 'Buz makinesi', restaurant_ids: [s.branchId], ...x }); const find = async (t) => ok(await panel()).tasks.find((x) => x.title === t);
const d = (n) => new Date(Date.now() + 3 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);
before(async () => { s = await startSystem(); T = { db: s.local, url: s.hubUrl, apiKey: s.apiKey }; await syncOnce(T); await poll(); company = (await one(s.central, 'select company_id from restaurants')).company_id; });
after(() => s?.stop());

test('merkezin görevi kasaya düşer, yalnız ilgilisi görür, bitince merkez bilir', async () => {
  ok(await give({ user_id: s.ids.garson, due_day: d(1) }), 201); ok(await give({ title: 'Vitrin' }), 201); assert.equal((await find('Vitrin')).delivered, false); await poll(); assert.equal((await find('Vitrin')).delivered, true);
  assert.deepEqual(ok(await s.as('kasiyer', '/tasks')).map((t) => t.title), ['Vitrin']); const mine = ok(await s.as('garson', '/tasks')); assert.equal(mine.length, 2); assert.equal(ok(await s.as('garson', '/status')).tasks, 2);
  const t = mine.find((x) => x.title === 'Buz makinesi'); assert.equal((await s.as('kasiyer', `/tasks/${t.id}/done`, {})).status, 409); ok(await s.as('garson', `/tasks/${t.id}/done`, { note: 'Filtre değişti' })); assert.equal((await s.as('garson', `/tasks/${t.id}/done`, {})).status, 409);
  await poll(); const r = await find('Buz makinesi'); assert.deepEqual([r.status, r.done_by, r.done_note], ['done', 'garson', 'Filtre değişti']); assert.equal((await s.api(`/tasks/${mine.find((x) => x.title === 'Vitrin').id}`, undefined, 'DELETE')).status, 409); assert.equal((await panel(`/${t.id}`, undefined, 'DELETE')).status, 409);
});

test('telefondan bitirilen görev kasada da kapanır; kaldırılan görev silinir', async () => {
  const { url } = ok(await s.api(`/staff/${s.ids.garson}/phone`, {})); await poll(); const phone = (p, body) => s.web(`/api/personel${p}`, { body, method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${url.split('#')[1]}` } });
  const [t] = ok(await phone('/')).tasks.filter((x) => x.status === 'open'); assert.equal(t.title, 'Vitrin'); ok(await phone(`/gorev/${t.id}`, {})); assert.equal((await phone(`/gorev/${t.id}`, {})).status, 409); await poll(); assert.equal((await one(s.local, 'select status, done_by from tasks where id = $1', [t.id])).done_by, 'garson');
  ok(await give({ title: 'Yanlış', user_id: s.ids.kasiyer }), 201); await poll(); const w = await find('Yanlış'); assert.equal((await phone(`/gorev/${w.id}`, {})).status, 409); ok(await panel(`/${w.id}`, undefined, 'DELETE')); await poll(); assert.equal((await one(s.local, 'select count(*)::int n from tasks where id = $1', [w.id])).n, 0);
});

test('müdür kendi şubesinde görev verir ve kaldırır, merkeze gitmez', async () => {
  const { id } = ok(await s.api('/tasks', { title: 'Depo', user_id: null }), 201); assert.equal((await s.as('garson', '/tasks', { title: 'x' })).status, 403); await poll(); assert.equal(await find('Depo'), undefined); ok(await s.api(`/tasks/${id}`, undefined, 'DELETE'));
});

test('uyarılar: geciken görev, eksik kontrol listesi, bekleyen web siparişi; sınırı firma belirler', async () => {
  ok(await give({ title: 'Geç', due_day: d(-1) }), 201); const l = ok(await s.api('/checklists', { name: 'Açılış', items: [{ label: 'Ocak' }] }), 201); await s.local.query(`update checklists set created_at = now() - interval '5 days' where id = $1`, [l.id]);
  const o = ok(await s.add(0, Object.keys(s.products)[0]), 201); ok(await s.pay(o, ok(await s.api(`/orders/${o.id}`)).total)); await s.local.query('update orders set business_day = business_day - 1 where id = $1', [o.id]); ok(await s.api(`/checklists/${l.id}/runs`, { answers: [{ value: false, note: 'Arızalı' }] }), 201); await poll();
  await s.central.query(`insert into web_orders(restaurant_id, source, payload, created_at) values ($1, 'web', '{}', now() - interval '20 minutes')`, [s.branchId]);
  const sum = async () => ok(await s.panel(`/summary?company=${company}`)); const a = (await sum()).restaurants[0].alerts; for (const x of ['1 görev gecikti', 'Açılış dün yapılmadı', 'Açılış: 1 sorun yazıldı', /1 web siparişi/]) assert.ok(a.some((y) => (x.test ? x.test(y) : x === y)), `${x}: ${a}`);
  const put = (b) => s.panel(`/summary/alerts?company=${company}`, b, 'PUT'); assert.equal((await put({ void_pct: 0, cash_diff: 5000, drop_pct: 40 })).status, 400); ok(await put({ void_pct: 20, cash_diff: 100000, drop_pct: 30 })); assert.deepEqual((await sum()).rules, { void_pct: 20, cash_diff: 100000, drop_pct: 30 });
});

test('başka firmanın görevi görünmez ve kaldırılamaz', async () => {
  const o = await addRestaurant(s.central, 'Başka Firma'); const t = await find('Geç'); assert.equal(ok(await s.panel(`/tasks?company=${o.company_id}`)).tasks.length, 0); assert.equal((await s.panel(`/tasks/${t.id}?company=${o.company_id}`, undefined, 'DELETE')).status, 409); assert.equal((await give({ restaurant_ids: [o.id], user_id: s.ids.garson })).status, 404);
});
