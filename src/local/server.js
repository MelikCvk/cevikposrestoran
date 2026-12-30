import { createPool } from '../shared/util.js';
import { migrate, LOCAL_MIGRATIONS } from '../shared/migrate.js';
import { createLocalApp } from './app.js';
import { printLoop } from './printing.js';
import { backupLoop } from './system.js';
import { createFiscal } from './okc/index.js';

const host = process.env.POS_HOST || '127.0.0.1';
const port = Number(process.env.POS_PORT || 3000);
const db = createPool(process.env.LOCAL_DATABASE_URL);
for (const m of await migrate(db, LOCAL_MIGRATIONS)) console.log(`Veritabanı güncellendi: ${m}`);
const fiscal = createFiscal(db);
createLocalApp(db, { fiscal }).listen(port, host, (err) => {
  if (err) throw err;
  console.log(`POS hazır: http://${host}:${port}`);
});
// Güncelleme denemesinde yalnızca sağlık kontrolü yapılır.
if (!process.env.POS_PROBE) {
  printLoop(db);
  backupLoop(db);
  fiscal.start();
}
