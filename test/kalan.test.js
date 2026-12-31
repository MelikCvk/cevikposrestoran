import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { pollInbox } from '../src/local/inbox.js';
import { syncOnce } from '../src/local/sync.js';
import { addRestaurant } from '../src/central/app.js';
import { monthly, incomeTax, checkParams, KNOWN } from '../src/shared/bordro.js';

let s; let et; let bar;
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(500, 7)]).toString('base64');
const conn = () => ({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });
const main = async (id) => (await s.api('/stock')).data.ingredients.find((i) => i.id === id);
const inDepot = async (id, d) => (await one(s.local, 'select qty::float from depot_stock where ingredient_id = $1 and depot_id = $2', [id, d]))?.qty ?? 0;
const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data)); return r.data; };
before(async () => { s = await startSystem(); });
after(() => s?.stop());

test('depolar: taşıma toplamı değiştirmez, bar satışı bar deposundan düşer', async () => {
  const icecek = s.menu.categories.find((c) => c.id === s.products.Ayran.category_id).id;
  et = ok(await s.api('/ingredients', { name: 'Ayran şişe', unit: 'adet', min_stock: 0, barcode: '869001', pack_qty: 12 }), 201).id;
  assert.equal((await s.api('/ingredients', { name: 'Başka', unit: 'adet', min_stock: 0, barcode: '869001' })).status, 409);
  bar = ok(await s.api('/depots', { name: 'Bar', category_ids: [icecek] }), 201).id;
  assert.equal((await s.api('/depots', { name: 'bar' })).status, 409); assert.equal((await s.api('/depots', { name: 'Ana Depo' })).status, 409);
  const batch = (b) => s.api('/stock/batch', b);
  ok(await batch({ op: 'count', items: [{ ingredient_id: et, qty: 48 }] }), 201); assert.deepEqual([(await main(et)).stock, (await main(et)).main_stock], [48, 48]);
  assert.equal((await batch({ op: 'move', depot_id: null, to_depot_id: bar, items: [{ ingredient_id: et, qty: 60 }] })).status, 409);
  assert.equal((await batch({ op: 'move', depot_id: bar, to_depot_id: bar, items: [{ ingredient_id: et, qty: 1 }] })).status, 400);
  ok(await batch({ op: 'move', to_depot_id: bar, items: [{ ingredient_id: et, qty: 24 }] }), 201);
  assert.deepEqual([(await main(et)).stock, (await main(et)).main_stock, await inDepot(et, bar)], [48, 24, 24]);
  ok(await s.api(`/products/${s.products.Ayran.id}/recipe`, { items: [{ ingredient_id: et, qty: 1 }] }, 'PUT'));
  const o = ok(await s.add(0, 'Ayran', { qty: 3 }), 201); ok(await s.api(`/orders/${o.id}/send`, {}));
  assert.deepEqual([(await main(et)).stock, (await main(et)).main_stock, await inDepot(et, bar)], [45, 24, 21]);
  // Depo sayımı yalnız o depoyu düzeltir; fire sebep ister.
  ok(await batch({ op: 'count', depot_id: bar, items: [{ ingredient_id: et, qty: 20 }] }), 201); assert.deepEqual([(await main(et)).stock, (await main(et)).main_stock], [44, 24]);
  assert.equal((await batch({ op: 'waste', depot_id: bar, items: [{ ingredient_id: et, qty: 1 }] })).status, 400);
  ok(await batch({ op: 'waste', depot_id: bar, note: 'Kırıldı', items: [{ ingredient_id: et, qty: 2 }] }), 201); assert.deepEqual([(await main(et)).stock, await inDepot(et, bar)], [42, 18]);
  // Ana depo sayımı bardakini etkilemez.
  ok(await s.api('/stock/count', { items: [{ ingredient_id: et, qty: 20 }] }), 201); assert.deepEqual([(await main(et)).stock, (await main(et)).main_stock, await inDepot(et, bar)], [38, 20, 18]);
  const sup = ok(await s.api('/suppliers', { name: 'Sütçü', opening: 0 }), 201).id;
  ok(await s.api('/purchases', { supplier_id: sup, depot_id: bar, invoice_no: 'S1', lines: [{ ingredient_id: et, qty: 12, total: 12000 }], paid: 0, method: 'bank' }), 201); assert.deepEqual([(await main(et)).stock, await inDepot(et, bar)], [50, 30]);
  assert.equal((await s.api(`/depots/${bar}`, { name: 'Bar', active: false }, 'PUT')).status, 409, 'dolu depo kapanmaz');
  assert.equal((await s.as('garson', '/depots')).status, 403); assert.equal(ok(await s.api('/depots')).depot_moves.length, 1);
});

test('bordro hesabı: yayımlanan 2026 tutarları', () => {
  const p = KNOWN[2026]; const m = (o) => monthly({ wage_kind: 'gross', days: 30, month: 1, ...o }, p);
  const min = m({ wage: 3303000 }); assert.deepEqual([min.net, min.tax - min.tax_exempt, min.cost], [2807550, 0, 4021403]);
  const x = m({ wage: 10000000 }); assert.equal(x.net, 7595303); assert.equal(m({ wage: 7595303, wage_kind: 'net' }).total, 10000000, 'netten brüte dönüş');
  assert.equal(incomeTax(530000000, p.brackets), 169750000, 'tebliğdeki 5.300.000 TL için 1.697.500 TL');
  // Asgari ücretli yıl boyunca vergi ödemez; dilim değişen ay dahil.
  let cumulative = 0; for (let month = 1; month <= 12; month++) { const r = m({ wage: 3303000, month, cumulative }); assert.equal(r.net, 2807550); ({ cumulative } = r); }
  assert.equal(m({ wage: 40000000 }).sgk_base, 29727000, 'SGK tavanı'); assert.equal(m({ wage: 3303000, days: 15 }).total, 1651500);
  assert.equal(m({ wage: 4500000, overtime_hours: 10 }).overtime, 300000); assert.throws(() => m({ wage: 3000000 }), /asgari/); assert.throws(() => checkParams({ ...p, brackets: [2, 1, 3, 4] }), /dilim/);
});

test('bordro kaydı: sıra, kümülatif matrah, onaysız yıl ve yetki', async () => {
  const id = s.ids.garson; const slip = (month, x = {}) => s.api('/payslips', { user_id: id, month, days: 30, ...x });
  assert.equal((await slip('2026-01')).status, 409, 'ücret yazılmadan olmaz');
  ok(await s.api(`/staff/${id}/payroll`, { wage_kind: 'gross', wage: 10000000, opening_year: 2026, opening_base: 1000000 }, 'PUT'));
  assert.equal(ok(await slip('2026-03', { preview: true })).cumulative, 9500000); assert.equal((await one(s.local, 'select count(*)::int n from payslips')).n, 0);
  ok(await slip('2026-03'), 201); assert.equal(ok(await slip('2026-04'), 201).cumulative, 18000000); assert.equal((await slip('2026-03')).status, 409, 'sonraki ay varken değişmez');
  assert.equal((await s.api(`/staff/${id}/payroll`, { wage_kind: 'gross', wage: 10000000, opening_year: 2026, opening_base: 0 }, 'PUT')).status, 409);
  assert.equal((await slip('2027-01')).status, 409, '2027 dilimleri onaylanmadı'); assert.equal(ok(await s.api('/payslips?month=2027-01')).params, null);
  assert.equal((await s.as('mudur', '/payroll-years/2027', KNOWN[2026], 'PUT')).status, 403);
  ok(await s.api('/payroll-years/2027', { ...KNOWN[2026], min_gross: 4296600 }, 'PUT')); assert.equal(ok(await slip('2027-01'), 201).cumulative, 8500000, 'yeni yıl sıfırdan başlar');
  // Yeni yılın ücreti yazılınca eski yılın devreden matrahı ve kesilmiş ayın ücreti korunur.
  ok(await s.api(`/staff/${id}/payroll`, { wage_kind: 'gross', wage: 12000000, opening_year: 2027, opening_base: 0 }, 'PUT'));
  const april = ok(await slip('2026-04', { preview: true, wage: 10000000 })); assert.deepEqual([april.cumulative, april.base_pay], [18000000, 10000000]);
  const list = ok(await s.api('/payslips?month=2026-04')); const mine = list.staff.find((u) => u.id === id); assert.equal(mine.result.total, 10000000);
  assert.match(ok(await s.api('/payslips/export?month=2026-04')), /garson.*100000,00/); assert.equal((await s.as('garson', '/payslips?month=2026-04')).status, 403);
  ok(await s.api(`/payslips/${mine.slip_id}`, undefined, 'DELETE')); assert.equal(ok(await slip('2026-03', { wage: 10000000 }), 201).cumulative, 9500000);
});

test('kontrol listesi ve denetim fotoğrafı', async () => {
  const l = ok(await s.api('/checklists', { name: 'Kapanış', items: [{ label: 'Ocak kapalı', photo: true }, { label: 'Kapı' }] }), 201);
  const r = ok(await s.api(`/checklists/${l.id}/runs`, { answers: [{ value: true }, { value: true }] }), 201);
  assert.equal((await s.as('garson', `/checklist-runs/${r.id}/photos`, { item: 0, data: jpeg })).status, 403);
  assert.equal((await s.api(`/checklist-runs/${r.id}/photos`, { item: 5, data: jpeg })).status, 400); assert.equal((await s.api(`/checklist-runs/${r.id}/photos`, { item: 0, data: 'aa' })).status, 400);
  ok(await s.api(`/checklist-runs/${r.id}/photos`, { item: 0, data: jpeg }), 201); assert.equal((await s.api(`/checklist-runs/${r.id}/photos`, { item: 0, data: jpeg })).status, 409);
  const lists = ok(await s.api('/checklists')); const ph = lists.runs.find((x) => x.id === r.id).photos[0]; assert.equal(ph.item, 0); assert.equal(lists.lists.find((x) => x.id === l.id).items[0].photo, true);
  ok(await s.api(`/checklist-photos/${ph.id}`));
  const f = ok(await s.panel('/audit-forms', { name: 'Hijyen', items: [{ label: 'Mutfak', weight: 1 }] }), 201);
  const a = ok(await s.panel('/audits', { form_id: f.id, restaurant_id: s.branchId, auditor: 'Can', answers: [{ value: 1 }] }), 201);
  ok(await s.panel(`/audits/${a.id}/photos`, { item: 0, data: jpeg }), 201); assert.equal((await s.panel(`/audits/${a.id}/photos`, { item: 1, data: jpeg })).status, 400);
  const got = ok(await s.panel('/audits')).audits.find((x) => x.id === a.id); assert.equal(got.photos.length, 1); ok(await s.panel(`/audit-photos/${got.photos[0].id}`));
  assert.equal((await fetch(`${s.hubUrl}/api/panel/audit-photos/${got.photos[0].id}`)).status, 401);
});

test('merkezden personel, yetki, yazıcı ve ayar: izin, sahip koruması, PIN gizliliği', async () => {
  const to = [s.branchId]; const staff = (b) => s.panel('/push/staff', { restaurant_ids: to, role: 'Kasiyer', ...b });
  const last = async () => ok(await s.panel('/sent'))[0];
  ok(await staff({ name: 'Zeynep', pin: '5678' })); await pollInbox(conn()); assert.match((await last()).error, /kapalı/); assert.equal(await one(s.local, `select 1 from users where name = 'Zeynep'`), undefined);
  assert.equal((await s.as('mudur', '/settings', { central_manage: true }, 'PUT')).status, 403);
  ok(await s.api('/settings', { central_manage: true }, 'PUT')); assert.equal((await staff({ name: 'Zeynep', pin: '12' })).status, 400);
  ok(await staff({ name: 'Zeynep', pin: '5678' })); await pollInbox(conn()); assert.equal((await last()).error, null);
  const z = await one(s.local, `select id from users where name = 'Zeynep'`); const login = await s.as(null, '/login', { user_id: z.id, pin: '5678' }); assert.equal(login.status, 200);
  assert.equal((await one(s.central, `select count(*)::int n from commands where payload ? 'pin_hash'`)).n, 0, 'PIN özeti uygulandıktan sonra merkezde kalmaz');
  assert.equal(JSON.stringify(ok(await s.panel('/sent'))).includes('pin_hash'), false);
  ok(await staff({ name: 'zeynep', active: false })); await pollInbox(conn()); assert.equal((await one(s.local, 'select active from users where id = $1', [z.id])).active, false);
  assert.equal((await fetch(`${s.posUrl}/api/tables`, { headers: { cookie: login.cookie } })).status, 401, 'açık oturumu kapanır');
  const ownerRole = Object.values(s.roles).find((r) => r.is_owner).name;
  for (const b of [{ name: 'Sahip', pin: '9999' }, { name: 'Yeni', role: ownerRole, pin: '9999' }]) { ok(await staff(b)); await pollInbox(conn()); assert.match((await last()).error, /[Ss]ahi[pb]/); }
  assert.equal((await s.as(null, '/login', { user_id: s.ids.sahip, pin: '1111' })).status, 200);
  // Yetkiler: başka şubenin rolleri; sahip rolü değişmez, bilinmeyen yetki düşer.
  const src = await addRestaurant(s.central, 'Kaynak', (await one(s.central, 'select company_id from restaurants where id = $1', [s.branchId])).company_id);
  {
    for (const [n, own, perms] of [['Barmen', false, { payment: 'allow', uydurma: 'allow' }], [ownerRole, false, {}]]) await s.central.query('insert into roles(restaurant_id, id, version, name, is_owner, permissions, discount_limit) values ($1, gen_random_uuid(), 1, $2, $3, $4, 7)', [src.id, n, own, JSON.stringify(perms)]);
    ok(await s.panel('/push/roles', { from: src.id, restaurant_ids: to })); await pollInbox(conn()); assert.equal((await last()).error, null);
    const r = await one(s.local, `select permissions, discount_limit from roles where name = 'Barmen'`); assert.deepEqual([r.permissions.payment, r.permissions.refund, r.permissions.uydurma, r.discount_limit], ['allow', 'deny', undefined, 7]);
    assert.equal((await one(s.local, 'select is_owner from roles where name = $1', [ownerRole])).is_owner, true);
  }
  const kat = s.menu.categories[0].name;
  ok(await s.panel('/push/printer', { restaurant_ids: to, name: 'Bar yazıcısı', host: '10.0.0.9', port: 9100, width: 42, receipt: true, categories: [kat] })); ok(await s.panel('/push/settings', { restaurant_ids: to, receipt_footer: 'Yine bekleriz', ask_guests: true })); await pollInbox(conn());
  const p = await one(s.local, `select id from printers where name = 'Bar yazıcısı'`); const st = ok(await s.api('/admin')).settings; assert.deepEqual([st.receipt_printer_id, st.receipt_footer, st.ask_guests], [p.id, 'Yine bekleriz', true]);
  assert.equal((await one(s.local, 'select printer_id from categories where name = $1', [kat])).printer_id, p.id);
});

test('panel kullanıcısı yalnız kendi bölümünü açar', async () => {
  const { password } = ok(await s.panel('/users', { username: 'Ayse', name: 'Ayşe', sections: ['menu', 'feedback'] }), 201);
  assert.equal((await s.panel('/users', { username: 'ayse', name: 'x', sections: ['menu'] })).status, 409); assert.equal((await s.panel('/users', { username: 'ali', name: 'x', sections: ['users'] })).status, 400);
  const as = (path, opt = {}, pw = password) => s.call(s.hubUrl, path, { ...opt, headers: { 'x-panel': '1', authorization: `Basic ${Buffer.from(`ayse:${pw}`).toString('base64')}` } });
  assert.deepEqual(ok(await as('/api/panel/me')).sections, ['menu', 'feedback']); ok(await as('/api/panel/menu')); ok(await as('/api/panel/branches')); ok(await as('/'));
  for (const [p, method] of [['/users'], ['/summary'], ['/royalty'], ['/releases'], ['/sent'], ['/push/staff', 'POST'], ['/menu/copy', 'POST'], ['/Menu/COPY', 'POST'], ['/branches', 'POST'], [`/branches/${s.branchId}`], ['/audits'], ['/USERS'], ['//users'], ['/menu/../users']]) { const r = await as(`/api/panel${p}`, { method, ...(method && { body: {} }) }); assert.ok([403, 404].includes(r.status), `${p}: ${r.status}`); }
  assert.equal((await as('/api/panel/me', {}, 'yanlis')).status, 401);
  const u = ok(await s.panel('/users')).users[0]; ok(await s.panel(`/users/${u.id}`, { name: 'Ayşe', sections: ['summary'], active: true }, 'PUT')); assert.equal((await as('/api/panel/menu')).status, 403); ok(await as('/api/panel/summary'));
  const again = ok(await s.panel(`/users/${u.id}/password`, {})).password; assert.equal((await as('/api/panel/me')).status, 401, 'eski şifre hemen geçersiz'); ok(await as('/api/panel/me', {}, again));
  ok(await s.panel(`/users/${u.id}`, { name: 'Ayşe', sections: ['summary'], active: false }, 'PUT')); assert.equal((await as('/api/panel/me', {}, again)).status, 401);
  const { log } = ok(await s.panel('/users')); assert.ok(log.some((l) => l.who === 'Ana hesap' && l.path === '/api/panel/users')); assert.equal(JSON.stringify(log).includes(again), false);
});

test('telefondan bakiye: kişisel veri merkeze gitmez, silinince kapanır', async () => {
  await syncOnce(conn()); await pollInbox(conn());
  const c = ok(await s.api('/customers', { name: 'Gizli Kişi', phone: '05321112233', credit_limit: 0 }), 201);
  const link = ok(await s.api(`/customers/${c.id}/balance-link`, {})); const [, slug, token] = /\/m\/([\w-]+)#bakiye=([\w-]+)$/.exec(link.url); assert.equal(ok(await s.api(`/customers/${c.id}/balance-link`, {})).url, link.url);
  ok(await s.api(`/customers/${c.id}/collect`, { amount: 25000, method: 'cash', deposit: true })); await pollInbox(conn());
  const see = (t) => s.web(`/api/public/${slug}/balance`, { body: { token: t } }); const b = ok(await see(token)); assert.deepEqual([b.balance, b.points], [-25000, 0]); assert.equal((await see('yanlis')).status, 404);
  assert.equal(JSON.stringify((await s.central.query('select * from card_balances')).rows).includes(token), false);
  const fresh = ok(await s.api(`/customers/${c.id}/balance-link`, { renew: true })).url.split('=')[1]; await pollInbox(conn()); assert.equal((await see(token)).status, 404); ok(await see(fresh));
  ok(await s.api(`/customers/${c.id}/deposit-refund`, { amount: 25000, method: 'cash' })); ok(await s.api(`/customers/${c.id}/erase`, {})); await pollInbox(conn()); assert.equal((await see(fresh)).status, 404); assert.equal((await one(s.local, 'select count(*)::int n from balance_links')).n, 0);
});
