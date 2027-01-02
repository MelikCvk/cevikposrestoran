// Karekodla mesai: telefondan giriş çıkış, sahte ve süresi geçmiş kod, şube kapalıyken uyarı.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { syncOnce } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';
import { clockCode, clockFromPhone } from '../src/local/mesai.js';

let s; let T; let token; const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data).slice(0, 300)); return r.data; };
const phone = (path, body) => s.web(`/api/personel${path}`, { body, method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${token}` } }); const sync = async () => { await syncOnce(T); await pollInbox(T); };
before(async () => { s = await startSystem(); T = { db: s.local, url: s.hubUrl, apiKey: s.apiKey }; await sync(); token = ok(await s.api(`/staff/${s.ids.garson}/phone`, {})).url.split('#')[1]; await sync(); }); after(() => s?.stop());

test('telefonla giriş ve çıkış kasaya işlenir', async () => {
  assert.match(ok(await s.as('garson', '/clock-code')).svg, /<svg/); assert.equal((await s.web('/api/personel/mesai', { body: { action: 'in', code: 'x' } })).status, 401); assert.equal((await phone('/mesai', { action: 'in', code: 'x' })).status, 400);
  ok(await phone('/mesai', { action: 'in', code: await clockCode(s.local) }), 201); assert.equal((await phone('/mesai', { action: 'in', code: await clockCode(s.local) })).status, 409, 'önceki işlenmeden ikincisi alınmaz'); assert.equal(ok(await phone('/')).clock.done, false); await pollInbox(T); await pollInbox(T);
  let d = ok(await phone('/')); assert.equal(d.clock.error, null); assert.ok(d.working); ok(await phone('/mesai', { action: 'out', code: await clockCode(s.local) }), 201); await pollInbox(T); await pollInbox(T); d = ok(await phone('/')); assert.equal(d.working, null);
  assert.equal((await one(s.local, 'select count(*)::int n from time_entries where user_id = $1 and out_at is not null', [s.ids.garson])).n, 1);
});

test('uydurma, eski ve başka şubenin kodu reddedilir; tekrar gelen komut ikinci kayıt açmaz', async () => {
  const good = await clockCode(s.local); const run = (x) => clockFromPhone(s.local, { user_id: s.ids.kasiyer, action: 'in', code: good, at: new Date().toISOString(), ...x });
  await assert.rejects(run({ code: `${good.split('.')[0]}.${'a'.repeat(20)}` }), /bu şubenin değil/); await assert.rejects(run({ code: await clockCode(s.local, Date.now() - 600_000) }), /süresi geçti/); await assert.rejects(run({ action: 'out' }), /Başlamış mesainiz yok/);
  const at = new Date().toISOString(); await run({ at }); await run({ at }); assert.equal((await one(s.local, 'select count(*)::int n from time_entries where user_id = $1', [s.ids.kasiyer])).n, 1); await s.local.query(`update time_entries set in_at = now() - interval '1 hour' where user_id = $1`, [s.ids.kasiyer]); await assert.rejects(run({}), /zaten başlamış/);
  ok(await phone('/mesai', { action: 'in', code: `${good.split('.')[0]}.${'b'.repeat(20)}` }), 201); await pollInbox(T); assert.match(ok(await phone('/')).clock.error, /bu şubenin değil/);
  await s.central.query(`update restaurants set last_seen_at = now() - interval '10 minutes'`); assert.match((await phone('/mesai', { action: 'in', code: good })).data.error, /internet bağlantısı yok/);
});
