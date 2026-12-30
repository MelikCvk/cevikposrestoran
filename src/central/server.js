import { createPool } from '../shared/util.js';
import { migrate, CENTRAL_MIGRATIONS } from '../shared/migrate.js';
import { createCentralApp } from './app.js';

const host = process.env.CENTRAL_HOST || '127.0.0.1';
const port = Number(process.env.CENTRAL_PORT || 4000);
const db = createPool(process.env.CENTRAL_DATABASE_URL);
await migrate(db, CENTRAL_MIGRATIONS);
createCentralApp(db, { panelPassword: process.env.PANEL_PASSWORD })
  .listen(port, host, (err) => {
    if (err) throw err;
    console.log(`Merkez hazır: http://${host}:${port}`);
  });
