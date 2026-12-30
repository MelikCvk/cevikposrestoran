import { setTimeout as sleep } from 'node:timers/promises';
import { createPool } from '../shared/util.js';
import { migrate, LOCAL_MIGRATIONS } from '../shared/migrate.js';
import { syncOnce, checkCentralUrl } from './sync.js';

const { LOCAL_DATABASE_URL, CENTRAL_URL, SYNC_API_KEY } = process.env;
if (!CENTRAL_URL || !SYNC_API_KEY) throw new Error('CENTRAL_URL ve SYNC_API_KEY tanımlı olmalı');
checkCentralUrl(CENTRAL_URL);
const interval = Math.max(5, Number(process.env.SYNC_INTERVAL_SEC) || 120) * 1000;
const db = createPool(LOCAL_DATABASE_URL);
await migrate(db, LOCAL_MIGRATIONS);

console.log(`Sync client çalışıyor (${interval / 1000} sn arayla)`);
for (;;) {
  let wait = interval;
  try {
    const { sent, recovered, mismatched } = await syncOnce({ db, url: CENTRAL_URL, apiKey: SYNC_API_KEY });
    if (recovered) console.warn('Yedekten dönüş algılandı, tüm kayıtlar yeniden gönderildi');
    if (mismatched.length) console.warn('Mutabakat farkı düzeltildi:', mismatched.join(', '));
    if (sent) console.log(`${new Date().toISOString()} ${sent} kayıt gönderildi`);
  } catch (err) {
    console.error(`${new Date().toISOString()} ${err.message}; kayıtlar sırada bekliyor`);
    wait = Math.min(interval, 15_000); // bağlantı gelince uzun süre beklenmesin
  }
  await sleep(wait);
}
