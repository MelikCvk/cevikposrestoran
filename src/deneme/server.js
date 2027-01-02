// Merkez sunucusundaki deneme kasası: kasanın aynısı, ayrı veritabanında ve örnek verilerle. Kurucu panelinden açılır.
import express from 'express';
import { createPool, withTx } from '../shared/util.js';
import { hashPin } from '../shared/pin.js';
import { migrate, LOCAL_MIGRATIONS } from '../shared/migrate.js';
import { makeTicket, validTicket, demoApiKey } from '../shared/bilet.js';
import { createLocalApp } from '../local/app.js';
import { printLoop } from '../local/printing.js';
import { priceLoop } from '../local/fiyat.js';
import { plannedLoop } from '../local/ileri.js';
import { seedDemo } from '../../scripts/seed.js';

const DAY = 864e5;
export const PEOPLE = [['Sahip', 'Sahip', '1234'], ['Müdür', 'Müdür', '2222'], ['Kasiyer', 'Kasiyer', '3333'], ['Garson', 'Garson', '4444']];
export async function prepareDemo(db) {
  await migrate(db, LOCAL_MIGRATIONS); await seedDemo(db);
  const hashes = await Promise.all(PEOPLE.map(([, , pin]) => hashPin(pin)));
  await withTx(db, async (c) => {
    if ((await c.query('select 1 from users limit 1')).rowCount) return;
    for (const [i, [name, role]] of PEOPLE.entries()) {
      const u = (await c.query(`insert into users(name, role_id, is_courier) select $1, id, $3 from roles where case when $2 = 'Sahip' then is_owner else name = $2 end limit 1 returning id`, [name, role, role === 'Garson'])).rows[0];
      if (!u) throw new Error(`Rol bulunamadı: ${role}`);
      await c.query('insert into user_credentials(user_id, pin_hash) values ($1, $2)', [u.id, hashes[i]]);
    }
    await c.query(`insert into settings values ('restaurant_name', '"ÇevikPOS Deneme"') on conflict (key) do update set value = excluded.value`);
  });
}
// 4 haneli PIN ekranı internete açık durmaz: önce kurucu panelinden alınan bilet gerekir.
export function createDemoApp(db, { secret, home = '/' }) {
  const app = express(); app.disable('x-powered-by');
  app.use((req, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin', 'X-Robots-Tag': 'noindex' }); next(); });
  app.get('/healthz', async (req, res) => { await db.query('select 1'); res.json({ ok: true }); });
  app.get('/giris', (req, res, next) => {
    if (!validTicket(secret, 'giris', req.query.b)) return next();
    res.set('set-cookie', `deneme=${makeTicket(secret, 'oturum', 30 * DAY)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${30 * 86400}`).redirect('/');
  });
  app.use((req, res, next) => {
    if (validTicket(secret, 'oturum', /(?:^|; )deneme=([\w.-]+)/.exec(req.get('cookie') ?? '')?.[1])) return next();
    if (req.path.startsWith('/api')) return res.status(401).json({ error: 'Deneme kasasını kurucu panelinden açın' });
    res.status(401).type('html').send(`<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Deneme kasası</title><body style="font:18px/1.5 system-ui;display:grid;place-content:center;min-height:90vh;padding:20px;text-align:center"><h1 style="font-size:26px">Deneme kasası kapalı</h1><p>Bağlantının süresi doldu. Kurucu panelinde <b>Deneme ve kurulum</b> ekranından yeniden açın.</p><p><a href="${home}">Kurucu paneline git</a></p>`);
  });
  app.use(createLocalApp(db));
  return app;
}
export function startDemoLoops(db, { secret, url, central }) {
  printLoop(db); priceLoop(db); plannedLoop(db); if (!central) return;
  Object.assign(process.env, { LOCAL_DATABASE_URL: url, CENTRAL_URL: central, SYNC_API_KEY: demoApiKey(secret) }); process.env.SYNC_INTERVAL_SEC ||= '15';
  import('../local/sync-client.js').catch((e) => console.error('Merkez aktarımı başlamadı:', e.message));
}
if (process.argv[1] === import.meta.filename) {
  const { DENEME_ANAHTARI: secret, LOCAL_DATABASE_URL: url, CENTRAL_URL: central } = process.env;
  if (!secret || secret.length < 32) throw new Error('DENEME_ANAHTARI en az 32 karakter olmalı');
  const db = createPool(url); await prepareDemo(db);
  createDemoApp(db, { secret, home: central ? `${central}/kurucu/` : '/' }).listen(3000, process.env.POS_HOST || '127.0.0.1', (err) => { if (err) throw err; console.log('Deneme kasası hazır'); });
  startDemoLoops(db, { secret, url, central });
}
