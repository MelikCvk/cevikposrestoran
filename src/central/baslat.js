// Merkezin ortak açılışı: Docker (server.js) ve Plesk (src/plesk) aynı yolu kullanır.
import { migrate, CENTRAL_MIGRATIONS } from '../shared/migrate.js';
import { createCentralApp, addRestaurant } from './app.js';
import { ensureDemoBranch } from './deneme.js';
import { createPlatforms } from './platform/index.js';
import { issueMonthly } from './satis.js';
import { dailyBackup } from '../shared/backup.js';

export async function startCentral(db, { panelPassword, demo = {}, backupDir, backupDir2 }) {
  await migrate(db, CENTRAL_MIGRATIONS);
  const platforms = createPlatforms(db); platforms.start();
  // Aylık faturalar ayın 1'inde kendiliğinden çıkar; sunucu o gün kapalıysa açılınca çıkar.
  const bill = () => issueMonthly(db).catch((e) => console.error('Faturalar çıkarılamadı:', e.message));
  bill(); setInterval(bill, 3600_000);
  if (demo.secret) await ensureDemoBranch(db, demo.secret, addRestaurant);
  // Her gün yedek alınır. Güncelleme paketleri ve şubelerin yeniden gönderdiği fotoğraflar yedeğe girmez.
  if (backupDir) {
    const run = () => dailyBackup(db, { dir: backupDir, dir2: backupDir2, app: 'merkez', exclude: ['releases', 'installers', 'owner_sessions', 'product_images'], keep: 30 }).catch((e) => console.error('Yedek alınamadı:', e.message));
    run(); setInterval(run, 3600_000);
  }
  return createCentralApp(db, { panelPassword, platforms, demo });
}
