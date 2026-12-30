import express from 'express';
import { fileURLToPath } from 'node:url';
import { HttpError, errorHandler } from '../shared/util.js';
import { mountAuth } from './auth.js';
import { mountOrders } from './orders.js';
import { mountCash } from './cash.js';
import { mountAdmin } from './admin.js';

export function createLocalApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));
  mountAuth(app, db); // bu satırdan sonraki her uç giriş ister
  mountOrders(app, db);
  mountCash(app, db);
  mountAdmin(app, db);
  app.get('/api/status', async (req, res) => {
    const [sync, print] = await Promise.all([
      db.query('select last_success_at, last_error, (select count(*)::int from outbox where sent_at is null) pending from sync_state'),
      db.query(`select j.title, p.name printer, j.status, j.last_error from print_jobs j join printers p on p.id = j.printer_id
        where j.status = 'failed' or (j.status = 'pending' and j.last_error is not null) order by j.id limit 20`),
    ]);
    res.json({ ...sync.rows[0], print_problems: print.rows });
  });
  app.use('/api', () => { throw new HttpError(404, 'Bulunamadı'); });
  app.use(errorHandler);
  return app;
}
