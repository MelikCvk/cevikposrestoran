import { createPool } from '../shared/util.js';
import { startCentral } from './baslat.js';

const e = process.env; const host = e.CENTRAL_HOST || '127.0.0.1'; const port = Number(e.CENTRAL_PORT || 4000);
const app = await startCentral(createPool(e.CENTRAL_DATABASE_URL), { panelPassword: e.PANEL_PASSWORD, demo: { url: e.DENEME_URL, secret: e.DENEME_ANAHTARI }, backupDir: e.BACKUP_DIR, backupDir2: e.BACKUP_DIR2 });
app.listen(port, host, (err) => { if (err) throw err; console.log(`Merkez hazır: http://${host}:${port}`); });
