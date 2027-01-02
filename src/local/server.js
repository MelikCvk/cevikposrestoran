import { createPool } from '../shared/util.js';
import { migrate, LOCAL_MIGRATIONS } from '../shared/migrate.js';
import { createLocalApp } from './app.js';
import { printLoop } from './printing.js';
import { priceLoop } from './fiyat.js';
import { plannedLoop } from './ileri.js';
import { backupLoop } from './system.js';
import { purgeLog } from './gunluk.js';
import { createFiscal } from './okc/index.js';
import { createInvoices } from './efatura/index.js';
import { createCourier } from './kurye/index.js';
import { createCaller } from './arayan/index.js';
import { createQrMenu } from './qrmenu/index.js';

const host = process.env.POS_HOST || '127.0.0.1';
const port = Number(process.env.POS_PORT || 3000);
const db = createPool(process.env.LOCAL_DATABASE_URL);
for (const m of await migrate(db, LOCAL_MIGRATIONS)) console.log(`Veritabanı güncellendi: ${m}`);
const [fiscal, invoices, courier, caller, qrmenu] = [createFiscal(db), createInvoices(db), createCourier(db), createCaller(db), createQrMenu(db)];
createLocalApp(db, { fiscal, invoices, courier, caller, qrmenu }).listen(port, host, (err) => {
  if (err) throw err;
  console.log(`POS hazır: http://${host}:${port}`);
});
// Güncelleme denemesinde yalnızca sağlık kontrolü yapılır.
if (!process.env.POS_PROBE) {
  setInterval(() => purgeLog(db).catch((e) => console.error('Eski işlem kayıtları silinemedi:', e.message)), 24 * 3600_000).unref();
  printLoop(db);
  backupLoop(db);
  priceLoop(db); plannedLoop(db);
  fiscal.start();
  invoices.start();
  courier.start();
  caller.start();
  qrmenu.start();
}
