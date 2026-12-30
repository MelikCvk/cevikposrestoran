import express from 'express';
import { fileURLToPath } from 'node:url';
import { HttpError, errorHandler, APP_VERSION } from '../shared/util.js';
import { mountAuth } from './auth.js';
import { mountOrders } from './orders.js';
import { mountCash } from './cash.js';
import { mountAdmin } from './admin.js';
import { mountCustomers } from './customers.js';
import { mountStock } from './stock.js';
import { mountReports } from './reports.js';
import { mountSystem, systemStatus } from './system.js';
import { mountMenuImport } from './menu-import.js';
import { getSettings } from './lib.js';
import { createFiscal } from './okc/index.js';
import { createInvoices } from './efatura/index.js';
import { createCourier } from './kurye/index.js';
import { createCaller } from './arayan/index.js';
import { mountPublic, mountExtras, recentCall } from './extras.js';

export function createLocalApp(db, { fiscal = createFiscal(db), invoices = createInvoices(db), courier = createCourier(db), caller = createCaller(db) } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));
  app.use('/kiosk', express.static(fileURLToPath(new URL('../shared/menu-page', import.meta.url))));
  app.get('/healthz', async (req, res) => { await db.query('select 1'); res.json({ ok: true, version: APP_VERSION }); });
  mountPublic(app, db);
  mountAuth(app, db); // bu satırdan sonraki her uç giriş ister
  mountOrders(app, db);
  mountCash(app, db);
  fiscal.mount(app);
  invoices.mount(app);
  courier.mount(app);
  caller.mount(app);
  mountAdmin(app, db);
  mountMenuImport(app, db);
  mountCustomers(app, db);
  mountStock(app, db);
  mountReports(app, db);
  mountExtras(app, db);
  mountSystem(app, db);
  app.get('/api/status', async (req, res) => {
    const [sync, print, incoming, call, clock, conflicts] = await Promise.all([
      db.query('select last_success_at, last_error, (select count(*)::int from outbox where sent_at is null) pending from sync_state'),
      db.query(`select j.title, p.name printer, j.status, j.last_error from print_jobs j join printers p on p.id = j.printer_id
        where j.status = 'failed' or (j.status = 'pending' and j.last_error is not null) order by j.id limit 20`),
      db.query(`select count(*) filter (where status = 'pending')::int n, count(*) filter (where cancelled_at is not null and not cancel_seen)::int cancelled, count(*) filter (where cancelled_at is null and notice is not null and not cancel_seen)::int notices from incoming_orders where status = 'pending' or cancelled_at is not null or notice is not null`), recentCall(db),
      db.query('select 1 from time_entries where user_id = $1 and out_at is null', [req.user.id]),
      db.query(`select count(*)::int n from fiscal_jobs where status = 'conflict'`),
    ]);
    // Abonelik bitince satış durmaz; yalnızca sahibi uyarılır.
    const until = req.user.is_owner ? (await getSettings(db)).paid_until : null;
    const days = until ? Math.ceil((Date.parse(`${until}T23:59:59+03:00`) - Date.now()) / 864e5) - 1 : null;
    const { enabled, connected, id: device, error } = fiscal.status();
    res.json({ ...sync.rows[0], fiscal: enabled ? { connected, trial: device === 'DENEME', error, conflicts: conflicts.rows[0].n } : null, subscription_days: days !== null && days <= 7 ? days : null, print_problems: print.rows, incoming: incoming.rows[0].n, platform_cancels: incoming.rows[0].cancelled, platform_notices: incoming.rows[0].notices, call, working: !!clock.rowCount, ...systemStatus() });
  });
  app.use('/api', () => { throw new HttpError(404, 'Bulunamadı'); });
  app.use(errorHandler);
  return app;
}
