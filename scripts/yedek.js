// node scripts/yedek.js hazirla | al [klasör] | geri <dosya>   (merkez için sonuna --merkez)
import { createPool } from '../src/shared/util.js';
import { LOCAL_MIGRATIONS, CENTRAL_MIGRATIONS } from '../src/shared/migrate.js';
import { createBackup, restoreBackup } from '../src/shared/backup.js';

const args = process.argv.slice(2);
const central = args.includes('--merkez');
const [command, path] = args.filter((a) => a !== '--merkez');
const url = central ? process.env.CENTRAL_DATABASE_URL : process.env.LOCAL_DATABASE_URL;
const migrationsDir = central ? CENTRAL_MIGRATIONS : LOCAL_MIGRATIONS;
const app = central ? 'merkez' : 'kasa';
if (command === 'hazirla') { // veritabanı yoksa oluşturur
  const u = new URL(url);
  const name = u.pathname.slice(1);
  u.pathname = '/postgres';
  const admin = createPool(u.href);
  if (!(await admin.query('select 1 from pg_database where datname = $1', [name])).rowCount) await admin.query(`create database "${name}"`);
  await admin.end();
} else if (command === 'al') {
  const db = createPool(url);
  console.log(await createBackup(db, { dir: path || 'yedek', app, exclude: central ? ['releases', 'owner_sessions', 'product_images'] : ['sessions', 'print_jobs'], tag: process.env.POS_YEDEK_ETIKET || '' }));
  await db.end();
} else if (command === 'geri' && path) {
  const { old } = await restoreBackup({ url, file: path, migrationsDir, app });
  console.log(`Yedek yüklendi. Önceki veritabanı saklandı: ${old}`);
} else {
  console.error('Kullanım: npm run yedekle [-- klasör]  |  npm run geri-yukle -- dosya.yedek');
  process.exitCode = 1;
}
