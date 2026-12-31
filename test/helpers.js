import { randomUUID, randomBytes } from 'node:crypto';
import { createPool } from '../src/shared/util.js';
import { migrate, LOCAL_MIGRATIONS, CENTRAL_MIGRATIONS } from '../src/shared/migrate.js';
import { createLocalApp } from '../src/local/app.js';
import { createCentralApp, addRestaurant } from '../src/central/app.js';
import { seedDemo } from '../scripts/seed.js';

export const adminUrl = process.env.PG_ADMIN_URL || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
export const PANEL = 'test-panel-sifresi';
export const dbUrl = (name) => { const u = new URL(adminUrl); u.pathname = `/${name}`; return u.href; };
const listen = (app) => new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
export const one = async (db, sql, args) => (await db.query(sql, args)).rows[0];

// İki veritabanı, kasa ve merkez sunucusu, sahip + müdür + kasiyer + garson ile hazır ortam.
export async function startSystem({ local: localOptions = () => ({}), central: centralOptions = () => ({}) } = {}) {
  const suffix = randomBytes(4).toString('hex');
  const names = [`postest_l_${suffix}`, `postest_c_${suffix}`];
  const admin = createPool(adminUrl);
  for (const n of names) await admin.query(`create database ${n}`);
  const [local, central] = names.map((n) => createPool(dbUrl(n)));
  await Promise.all([migrate(local, LOCAL_MIGRATIONS), migrate(central, CENTRAL_MIGRATIONS)]);
  await seedDemo(local);
  const { apiKey, id: branchId } = await addRestaurant(central, 'Çiğ Köfteci');
  const pos = await listen(createLocalApp(local, localOptions(local)));
  const hub = await listen(createCentralApp(central, { panelPassword: PANEL, ...centralOptions(central) }));
  const urlOf = (s) => `http://127.0.0.1:${s.address().port}`;
  const cookies = {}; const ids = {}; const PINS = { sahip: '1111', mudur: '2222', kasiyer: '3333', garson: '4444' };
  const call = async (base, path, { body, method = body ? 'POST' : 'GET', headers = {} } = {}) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
    const raw = await res.text();
    let data = raw; try { data = JSON.parse(raw); } catch { /* metin yanıt */ }
    return { status: res.status, data, cookie: res.headers.get('set-cookie')?.split(';')[0] };
  };
  const as = (who, path, body, method) => call(urlOf(pos), `/api${path}`, { body, method, headers: { cookie: cookies[who] ?? '' } });
  const api = (path, body, method) => as('sahip', path, body, method);
  const panel = (path, body, method) => call(urlOf(hub), `/api/panel${path}`, { body, method, headers: { 'x-panel': '1', authorization: `Basic ${Buffer.from(`a:${PANEL}`).toString('base64')}` } });
  const web = (path, opt) => call(urlOf(hub), path, opt);

  const s = await as(null, '/setup', { restaurant_name: 'Test', name: 'Sahip', pin: PINS.sahip });
  // Arka ofis kilidi ofis.test.js'te denenir; diğer testler yetkileri doğrudan sınar.
  await local.query(`insert into settings values ('office_lock', 'false') on conflict (key) do update set value = excluded.value`);
  cookies.sahip = s.cookie; ids.sahip = s.data.user.id;
  const roles = Object.fromEntries((await api('/admin')).data.roles.map((r) => [r.name, r]));
  for (const [who, role] of [['mudur', 'Müdür'], ['kasiyer', 'Kasiyer'], ['garson', 'Garson']]) {
    ids[who] = (await api('/users', { name: who, role_id: roles[role].id, pin: PINS[who], is_courier: who === 'garson' })).data.id;
    cookies[who] = (await as(null, '/login', { user_id: ids[who], pin: PINS[who] })).cookie;
  }
  await api('/cash/open', { amount: 0 });
  const { tables } = (await api('/tables')).data;
  const menu = (await api('/menu')).data;
  const products = Object.fromEntries(menu.products.map((p) => [p.name, p]));
  return {
    local, central, apiKey, branchId, posUrl: urlOf(pos), hubUrl: urlOf(hub), as, api, panel, web, call, ids, roles, tables, products, menu, names,
    approve: (who) => ({ approval: { user_id: ids[who], pin: PINS[who] } }),
    add: (t, p, extra = {}) => api(`/tables/${tables[t].id}/items`, { product_id: products[p].id, ...extra }),
    pay: (o, amount, method = 'cash', extra = {}) => api(`/orders/${o.id}/payments`, { id: randomUUID(), amount, method, ...extra }),
    async stop() {
      pos.close(); hub.close(); pos.closeAllConnections(); hub.closeAllConnections();
      await Promise.all([local.end(), central.end()]);
      for (const n of names) await admin.query(`drop database if exists ${n} with (force)`);
      await admin.end();
    },
  };
}
