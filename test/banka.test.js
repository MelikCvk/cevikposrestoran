// Banka hesabı, hareketler ve çek/senet.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';

let s; let main; let side; let sup; const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data).slice(0, 300)); return r.data; };
before(async () => { s = await startSystem(); sup = ok(await s.api('/suppliers', { name: 'A Gıda', opening: 100_000 }), 201).id; });
after(() => s?.stop());
const bank = async () => ok(await s.api('/bank?from=2020-01-01')); const balance = async (id) => (await bank()).accounts.find((a) => a.id === id).balance; const debt = async () => ok(await s.api('/finance')).suppliers.find((x) => x.id === sup).balance;
const expected = async () => ok(await s.api('/cash')).summary.expected; const day = async (n = 0) => { const d = (await one(s.local, `select (((now() at time zone 'Europe/Istanbul') - interval '5 hours')::date)::text d`)).d; return new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10); };

test('hesap ve havale: ana hesaptan düşer, gider silinince geri gelir', async () => {
  const spend = (method = 'bank') => s.api('/expenses', { category: 'Kira', amount: 5000, method }); ok(await spend(), 201); assert.equal((await bank()).moves.length, 0, 'hesap yokken hareket yazılmaz');
  assert.equal((await s.as('garson', '/bank')).status, 403); assert.equal((await s.api('/bank/accounts', { name: 'X', iban: 'TR12' })).status, 400); main = ok(await s.api('/bank/accounts', { name: 'Ziraat', opening: 50_000 }), 201).id; side = ok(await s.api('/bank/accounts', { name: 'Garanti', opening: -1000 }), 201).id; assert.equal((await s.api('/bank/accounts', { name: 'ziraat' })).status, 409);
  let b = await bank(); assert.deepEqual(b.accounts.map((a) => [a.name, a.main, a.balance]), [['Ziraat', true, 50_000], ['Garanti', false, -1000]]); assert.equal((await s.api(`/bank/accounts/${main}`, { name: 'Ziraat', active: false }, 'PUT')).status, 409, 'başka hesap varken ana hesap kapanmaz');
  ok(await spend(), 201); ok(await spend('cash'), 201); ok(await spend('card'), 201); ok(await s.api(`/suppliers/${sup}/payments`, { amount: 2000, method: 'bank' }), 201); ok(await s.api(`/staff/${s.ids.garson}/payments`, { kind: 'advance', amount: 3000, method: 'bank' }), 201); assert.equal(await balance(main), 40_000);
  const e = (await one(s.local, `select ref from bank_moves where ref is not null`)).ref; ok(await s.api(`/expenses/${e}`, undefined, 'DELETE')); assert.equal(await balance(main), 45_000);
  ok(await s.api(`/bank/accounts/${side}`, { name: 'Garanti', main: true }, 'PUT')); b = await bank(); assert.deepEqual(b.accounts.filter((a) => a.main).map((a) => a.id), [side]); ok(await s.api(`/bank/accounts/${main}`, { name: 'Ziraat', main: true }, 'PUT'));
});

test('elle hareket: kasa, aktarım, kart karşılaştırması ve silme', async () => {
  const mv = (body) => s.api('/bank/moves', { account_id: main, ...body }); const cash = await expected(); const start = await balance(main); assert.equal((await mv({ kind: 'transfer', to_id: main, amount: 1 })).status, 400); assert.equal((await mv({ kind: 'cash_in', amount: 1, day: await day(-1) })).status, 400); assert.equal((await mv({ kind: 'in', amount: 1, day: await day(1) })).status, 400);
  ok(await mv({ kind: 'cash_out', amount: 10_000 }), 201); assert.equal(await expected(), cash + 10_000); ok(await mv({ kind: 'cash_in', amount: 4000 }), 201); assert.equal(await expected(), cash + 6000); assert.equal(await balance(main), start - 6000); const other = await balance(side); ok(await mv({ kind: 'transfer', to_id: side, amount: 1500 }), 201); assert.equal(await balance(side), other + 1500);
  const o = ok(await s.add(0, 'Lahmacun'), 201); ok(await s.pay(o, o.total, 'card')); ok(await mv({ kind: 'pos', amount: o.total - 300 }), 201); let b = await bank(); assert.deepEqual(b.card, { sold: o.total, received: o.total - 300 });
  const t = b.moves.find((m) => m.kind === 'transfer'); ok(await s.api(`/bank/moves/${t.id}`, undefined, 'DELETE')); assert.equal(await balance(side), other); const c = b.moves.find((m) => m.kind === 'cash_in'); assert.equal((await s.api(`/bank/moves/${c.id}`, undefined, 'DELETE')).status, 409);
});

test('verilen çek: borç hemen düşer, para vadesinde çıkar; geri alınabilir', async () => {
  const before = await debt(); const start = await balance(main); const give = { kind: 'given', type: 'cheque', no: '101', supplier_id: sup, amount: 20_000, due: await day(2) }; assert.equal((await s.api('/cheques', { ...give, due: await day(-1) })).status, 400); assert.equal((await s.api('/cheques', { ...give, supplier_id: null })).status, 400); assert.equal((await s.api('/cheques', { ...give, due: undefined })).status, 400);
  const id = ok(await s.api('/cheques', give), 201).id; const act = (a, body = {}) => s.api(`/cheques/${id}/${a}`, body); assert.equal(await debt(), before - 20_000); assert.equal(await balance(main), start); assert.equal(ok(await s.api('/status')).cheques_due, 1);
  assert.equal((await act('bounce')).status, 409); assert.equal((await act('undo')).status, 409); const r = await Promise.all([act('paid', { account_id: main }), act('paid', { account_id: main })]); assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]); assert.equal(await balance(main), start - 20_000); ok(await act('undo')); assert.equal(await balance(main), start); ok(await act('cancel')); assert.equal(await debt(), before); assert.equal((await act('paid', { account_id: main })).status, 409); assert.equal(ok(await s.api('/status')).cheques_due, 0);
});

test('alınan çek: veresiyeden düşer, ciro edilir, karşılıksızda iki borç da geri gelir', async () => {
  const c = ok(await s.api('/customers', { name: 'Veli', phone: '5321112299', credit_limit: 100_000 }), 201); const o = ok(await s.add(1, 'Lahmacun', { qty: 3 }), 201); ok(await s.api(`/orders/${o.id}/customer`, { customer_id: c.id })); ok(await s.pay(o, o.total, 'account')); const owes = async () => ok(await s.api(`/customers/${c.id}`)).balance;
  const take = { kind: 'received', type: 'note', no: '7', customer_id: c.id, amount: o.total, due: await day(30) }; assert.equal((await s.api('/cheques', { ...take, amount: o.total + 1 })).status, 409); const before = await debt(); const id = ok(await s.api('/cheques', take), 201).id; assert.equal(await owes(), 0); const act = (a, body = {}) => s.api(`/cheques/${id}/${a}`, body);
  ok(await act('endorse', { supplier_id: sup })); assert.equal(await debt(), before - o.total); ok(await act('undo')); assert.equal(await debt(), before); ok(await act('endorse', { supplier_id: sup })); ok(await act('bounce')); assert.equal(await debt(), before); assert.equal(await owes(), o.total); assert.equal((await act('undo')).status, 409);
  const two = ok(await s.api('/cheques', { ...take, customer_id: null, party: 'Ali' }), 201).id; const start = await balance(main); ok(await s.api(`/cheques/${two}/paid`, { account_id: main })); assert.equal(await balance(main), start + o.total); assert.equal(await owes(), o.total);
});

test('kapalı dönem ve kapalı modül', async () => {
  const until = await day(-1); ok(await s.api('/finance/period', { until }, 'PUT')); assert.equal((await s.api('/bank/moves', { kind: 'in', account_id: main, amount: 1, day: until })).status, 409); assert.equal((await s.api('/cheques', { kind: 'given', type: 'cheque', party: 'X', amount: 1, day: until, due: until })).status, 409); ok(await s.api('/finance/period', { until: null }, 'PUT'));
  ok(await s.api('/settings', { modules_off: ['finance'] }, 'PUT')); assert.equal((await s.api('/bank/moves', { kind: 'in', account_id: main, amount: 1 })).status, 409); assert.equal((await s.api('/purchase-orders', { items: [] })).status, 409); ok(await s.api('/settings', { modules_off: [] }, 'PUT'));
});
