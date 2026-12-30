import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { startSystem } from './helpers.js';
import { createCaller, cidshowDriver } from '../src/local/arayan/index.js';

test('Arayan numara cihazı: arama kasaya düşer, tekrar eden sinyal yeni arama sayılmaz', async () => {
  const fake = `const w=(s)=>process.stdout.write(s+'\\n'); w('A'); w('D\\tCID602\\tA12345'); w('C\\t1\\t'); w('C\\t1\\tPRIVATE'); w('C\\t2\\t05321112233'); setTimeout(()=>w('C\\t2\\t05321112233'),150); process.stdin.on('data',()=>{}).on('end',()=>process.exit())`;
  let caller; let stop;
  const s = await startSystem({ local: (db) => ({ caller: (caller = createCaller(db, { driver: (h) => cidshowDriver({ ...h, command: [process.execPath, '-e', fake], retryMs: 50 }) })) }) });
  try {
    assert.equal((await s.api('/caller-device')).data.enabled, false);
    await s.api('/customers', { name: 'Ahmet', phone: '05321112233' });
    assert.equal((await s.api('/settings', { caller_device: 'cidshow' }, 'PUT')).data.caller_device, 'cidshow');
    stop = caller.start();
    let call; for (let i = 0; i < 100 && !call; i++) { await sleep(50); call = (await s.api('/status')).data.call; }
    assert.equal(call.phone, '5321112233'); assert.equal(call.customer.name, 'Ahmet');
    const d = (await s.api('/caller-device')).data; assert.equal(d.connected, true); assert.equal(d.model, 'CID602');
    await sleep(400);
    assert.equal((await s.api('/status')).data.call.id, call.id);
    await s.api('/settings', { caller_device: '' }, 'PUT'); await caller.refresh();
    assert.equal((await s.api('/caller-device')).data.enabled, false);
  } finally { stop?.(); await s.stop(); }
});

test('Arayan numara cihazı: program kapanırsa yeniden açılır ve hata görünür', async () => {
  let calls = 0;
  const d = cidshowDriver({ onCall: () => calls++, retryMs: 50, command: [process.execPath, '-e', `console.log('C\\t1\\t05321112233');console.log('H\\tcid.dll yüklenemedi')`] });
  for (let i = 0; i < 100 && calls < 2; i++) await sleep(50);
  assert.ok(calls >= 2); assert.match(d.status().error, /cid\.dll/);
  d.close();
});
