import { createPool } from '../shared/util.js';
import { migrate, CENTRAL_MIGRATIONS } from '../shared/migrate.js';
import { createCentralApp, addRestaurant } from './app.js';
import { ensureDemoBranch } from './deneme.js';
import { createPlatforms } from './platform/index.js';
import { issueMonthly } from './satis.js';
import { dailyBackup } from '../shared/backup.js';

const host = process.env.CENTRAL_HOST || '127.0.0.1';
const port = Number(process.env.CENTRAL_PORT || 4000);
const db = createPool(process.env.CENTRAL_DATABASE_URL);
await migrate(db, CENTRAL_MIGRATIONS);
const platforms = createPlatforms(db);
platforms.start();
// Aylık faturalar ayın 1'inde kendiliğinden çıkar; sunucu o gün kapalıysa açılınca çıkar.
const bill = () => issueMonthly(db).catch((e) => console.error('Faturalar çıkarılamadı:', e.message));
bill(); setInterval(bill, 3600_000);
const demo = { url: process.env.DENEME_URL, secret: process.env.DENEME_ANAHTARI };
if (demo.secret) await ensureDemoBranch(db, demo.secret, addRestaurant);
createCentralApp(db, { panelPassword: process.env.PANEL_PASSWORD, platforms, demo })
  .listen(port, host, (err) => {
    if (err) throw err;
    console.log(`Merkez hazır: http://${host}:${port}`);
  });
// BACKUP_DIR verilirse her gün yedek alınır. Güncelleme paketleri ve şubelerin yeniden gönderdiği fotoğraflar yedeğe girmez.
if (process.env.BACKUP_DIR) {
  const run = () => dailyBackup(db, { dir: process.env.BACKUP_DIR, dir2: process.env.BACKUP_DIR2, app: 'merkez', exclude: ['releases', 'installers', 'owner_sessions', 'product_images'], keep: 30 })
    .catch((e) => console.error('Yedek alınamadı:', e.message));
  run();
  setInterval(run, 3600_000);
}
