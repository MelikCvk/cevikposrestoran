// CIDShow arayan numara cihazı. Üretici kitaplığını (cid.dll) ayrı bir köprü programı çalıştırır.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSettings } from '../lib.js';
import { ownerOnly } from '../auth.js';
import { DATA_DIR } from '../system.js';
import { incomingCall } from '../extras.js';

const BRIDGE = fileURLToPath(new URL('./arayan-koprusu.exe', import.meta.url));
export const CALLER_DIR = DATA_DIR ? join(DATA_DIR, 'arayan') : resolve('arayan');

export function cidshowDriver({ dir = CALLER_DIR, onCall, command = null, retryMs = 5000 }) {
  const st = { connected: false, model: '', error: '' };
  let child = null; let closed = false; let timer = null; let noted = '';
  function line(text) {
    const [kind, a = '', b = ''] = text.split('\t');
    if (kind === 'C') onCall(b);
    else if (kind === 'D') Object.assign(st, { connected: (a + b).trim().length >= 5, model: a.trim(), error: '' }); // cihaz yoksa ikisi de boş gelir
    else if (kind === 'H') st.error = a;
  }
  function start() {
    if (closed) return;
    const again = (error) => { Object.assign(st, { connected: false, error }); if (noted !== error) { noted = error; console.error('Arayan numara:', error); } if (!closed) timer = setTimeout(start, retryMs); };
    const dll = join(dir, 'cid.dll');
    if (!command) {
      if (process.platform !== 'win32') return again('Arayan numara cihazı yalnızca Windows kasada çalışır');
      if (!existsSync(dll)) return again(`cid.dll bulunamadı. CIDShow'un 64 bit cid.dll dosyasını ${dir} klasörüne kopyalayın.`);
    }
    const [file, ...args] = command ?? [BRIDGE, dll];
    st.error = '';
    child = spawn(file, args, { cwd: command ? undefined : dir, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    child.stdin.on('error', () => {});
    createInterface({ input: child.stdout }).on('line', line);
    let over = false;
    const end = (message) => { if (over) return; over = true; child = null; again(st.error || message); };
    child.on('error', (e) => end(`Arayan numara programı başlatılamadı: ${e.message}`));
    child.on('close', (code) => end(`Arayan numara programı kapandı (${code})`));
  }
  start();
  return { status: () => ({ ...st }), close() { closed = true; clearTimeout(timer); child?.stdin.end(); const c = child; if (c) setTimeout(() => c.kill(), 3000).unref(); } };
}

export function createCaller(db, { driver: make = cidshowDriver } = {}) {
  let kind = ''; let driver = null;
  const status = () => (driver ? { enabled: true, ...driver.status() } : { enabled: false });
  async function refresh() {
    const want = (await getSettings(db)).caller_device;
    if (want === kind) return;
    driver?.close(); kind = want;
    driver = want ? make({ onCall: incomingCall }) : null;
  }
  return {
    refresh,
    start() { const t = setInterval(() => refresh().catch(() => {}), 3000); t.unref(); refresh().catch(() => {}); return () => { clearInterval(t); driver?.close(); }; },
    mount(app) { app.get('/api/caller-device', ownerOnly, (req, res) => res.json({ ...status(), dir: CALLER_DIR })); },
  };
}
