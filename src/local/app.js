import express from 'express';
import { mountLeaves } from './izin.js';
import { mountClock } from './mesai.js';
import { mountTasks, TASK_COUNT } from './gorev.js';
import { mountVideo, videoVersion } from './medya.js';
import { fileURLToPath } from 'node:url';
import { HttpError, errorHandler, APP_VERSION } from '../shared/util.js';
import { mountAuth } from './auth.js';
import { mountOrders } from './orders.js';
import { mountCash } from './cash.js';
import { mountAdmin } from './admin.js';
import { mountCustomers } from './customers.js';
import { mountStock } from './stock.js';
import { mountDevices } from './cihaz.js';
import { mountReports } from './reports.js';
import { mountSystem, systemStatus } from './system.js';
import { mountMenuImport } from './menu-import.js';
import { getSettings } from './lib.js';
import { createFiscal } from './okc/index.js';
import { createInvoices } from './efatura/index.js';
import { createCourier } from './kurye/index.js';
import { createCaller } from './arayan/index.js';
import { createQrMenu } from './qrmenu/index.js';
import { mountLoyalty } from './sadakat.js';
import { mountSupply } from './tedarik.js';
import { mountStaffMeals } from './personel-yemegi.js';
import { mountExempt } from './istisna.js';
import { watchChanges, mountLog } from './gunluk.js';
import { mountBank, CHEQUES_DUE } from './banka.js';
import { mountPurchasing } from './satinalma.js';
import { mountStaff } from './personel.js';
import { mountPayroll } from './bordro.js';
import { mountDepots } from './depo.js';
import { mountCentralLink } from './merkez.js';
import { mountDisplay } from './ekran.js';
import { mountLicense, licenseState } from './lisans.js';
import { mountPrices } from './fiyat.js';
import { mountPublic, mountExtras, recentCall } from './extras.js';

export function createLocalApp(db, { fiscal = createFiscal(db), invoices = createInvoices(db), courier = createCourier(db), caller = createCaller(db), qrmenu = createQrMenu(db), license = {} } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));
  app.use('/marka', express.static(fileURLToPath(new URL('../shared/marka', import.meta.url))));
  app.use('/kiosk', express.static(fileURLToPath(new URL('../shared/menu-page', import.meta.url))));
  app.get('/healthz', async (req, res) => { await db.query('select 1'); res.json({ ok: true, version: APP_VERSION }); });
  mountPublic(app, db);
  const video = mountVideo(app);
  mountDisplay(app, db);
  mountAuth(app, db); // bu satırdan sonraki her uç giriş ister
  watchChanges(app, db);
  mountLicense(app, db, license);
  mountDevices(app, db);
  mountOrders(app, db);
  mountCash(app, db);
  fiscal.mount(app);
  invoices.mount(app);
  courier.mount(app);
  caller.mount(app);
  qrmenu.mount(app);
  mountAdmin(app, db);
  mountMenuImport(app, db);
  mountPrices(app, db);
  mountLoyalty(app, db);
  mountCustomers(app, db);
  mountStock(app, db);
  mountSupply(app, db);
  mountPurchasing(app, db);
  mountStaffMeals(app, db);
  mountExempt(app, db);
  mountBank(app, db);
  mountStaff(app, db);
  mountPayroll(app, db);
  mountDepots(app, db);
  mountCentralLink(app, db);
  mountReports(app, db);
  mountLog(app, db);
  mountExtras(app, db);
  mountLeaves(app, db);
  mountClock(app, db);
  mountTasks(app, db);
  video.admin();
  app.get('/api/kiosk-info', (req, res) => res.json({ video: videoVersion() }));
  mountSystem(app, db);
  app.get('/api/status', async (req, res) => {
    const [sync, print, incoming, call, clock, conflicts] = await Promise.all([
      db.query('select last_success_at, last_error, (select count(*)::int from outbox where sent_at is null) pending from sync_state'),
      db.query(`select j.title, p.name printer, j.status, j.last_error from print_jobs j join printers p on p.id = j.printer_id
        where j.status = 'failed' or (j.status = 'pending' and j.last_error is not null) order by j.id limit 20`),
      db.query(`select count(*) filter (where status = 'pending')::int n, count(*) filter (where status = 'planned')::int planned, count(*) filter (where cancelled_at is not null and not cancel_seen)::int cancelled, count(*) filter (where cancelled_at is null and notice is not null and not cancel_seen)::int notices from incoming_orders where status in ('pending', 'planned') or cancelled_at is not null or notice is not null`), recentCall(db),
      db.query('select 1 from time_entries where user_id = $1 and out_at is null', [req.user.id]),
      db.query(`select count(*)::int n from fiscal_jobs where status = 'conflict'`),
    ]);
    const settings = await getSettings(db);
    // Yola çıkan paket, ayarlanan süre sonunda teslim edilmiş sayılır.
    if (settings.auto_delivered_minutes) await db.query(`update orders set delivery_status = 'delivered', delivered_at = now() where delivery_status = 'on_way' and on_way_at < now() - make_interval(mins => $1)`, [settings.auto_delivered_minutes]);
    const waiting = (await db.query(`select (select count(*)::int from messages where seen_at is null) messages, (select count(*)::int from transfers where direction = 'in' and status = 'pending') transfers,
      (select count(*)::int from leave_requests where status = 'pending') leaves, (select count(*)::int from purchase_orders where status = 'open') purchase_requests, ${CHEQUES_DUE} cheques_due, ${TASK_COUNT} tasks, (select count(*)::int from reservations where status = 'requested') reservation_requests, (select count(*)::int from orders where type = 'delivery' and status = 'open') open_deliveries,
      (select count(*)::int from order_items i join orders o on o.id = i.order_id where $1 and i.kitchen_status = 'ready' and i.served_at is null and i.status in ('active', 'comp') and i.ready_at > now() - interval '3 hours' and o.type = 'table' and o.status in ('open', 'paid')) ready`, [settings.serve_tracking, req.user.id])).rows[0];
    // Abonelik bitince satış durmaz; yalnızca sahibi uyarılır.
    const { days, locked, lock_in: lockIn } = req.user.is_owner ? await licenseState(db, settings, license.central) : { days: null };
    const { enabled, connected, id: device, error } = fiscal.status();
    res.json({ ...sync.rows[0], ...waiting, fiscal: enabled ? { connected, trial: device === 'DENEME', error, conflicts: conflicts.rows[0].n } : null, modules: settings.modules ?? null, closed_modules: settings.closed_modules ?? [], modules_off: settings.modules_off, license_due: req.user.is_owner && settings.license_due?.days_left <= 3 ? settings.license_due : null, subscription_days: days !== null && days <= 7 ? days : null, subscription_locked: locked === true, subscription_lock_in: lockIn ?? null, print_problems: print.rows, incoming: incoming.rows[0].n, planned: incoming.rows[0].planned, platform_cancels: incoming.rows[0].cancelled, platform_notices: incoming.rows[0].notices, call, working: !!clock.rowCount, ...systemStatus() });
  });
  app.use('/api', () => { throw new HttpError(404, 'Bulunamadı'); });
  app.use(errorHandler);
  return app;
}
