// Kasanın arka plan hizmeti. PostgreSQL'i, POS'u ve sync client'ı çalıştırır; güncelleme ve
// geri dönüşü yönetir. Uzaktan güncellenmediği için küçük tutulur ve paket kullanmaz.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const data = resolve(process.argv[2] ?? join(process.env.ProgramData ?? '.', 'CevikPOS'));
const home = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pgBin = process.env.POS_PG_BIN ?? join(home, 'pgsql', 'bin');
const exe = process.platform === 'win32' ? '.exe' : '';
const p = (...x) => join(data, ...x);
for (const d of ['gunluk', 'istek', 'yedek', 'surumler']) mkdirSync(p(d), { recursive: true });

const logFile = p('gunluk', 'cevikpos.log');
function log(text) {
  try {
    if (existsSync(logFile) && statSync(logFile).size > 5_000_000) renameSync(logFile, p('gunluk', 'cevikpos-onceki.log'));
    appendFileSync(logFile, `${new Date().toISOString()} ${String(text).trimEnd()}\n`);
  } catch { /* disk doluysa satış yine sürsün */ }
}
const readJson = (file, fallback) => { try { return JSON.parse(readFileSync(file, 'utf8').replace(/^\ufeff/, '')); } catch { return fallback; } };
const writeJson = (file, value) => { writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2), { flush: true }); renameSync(`${file}.tmp`, file); };

let config = readJson(p('ayar.json'));
if (!config) { log('ayar.json okunamadı'); process.exit(1); }
const dbUrl = `postgres://cevikpos:${config.db_password}@127.0.0.1:${config.db_port}/cevikpos`;
const env = (extra) => ({ ...process.env, LOCAL_DATABASE_URL: dbUrl, POS_DATA_DIR: data, POS_HOST: config.lan ? '0.0.0.0' : '127.0.0.1', POS_PORT: String(config.port),
  POS_BAGLAN: '1', CENTRAL_URL: config.central_url ?? '', SYNC_API_KEY: config.api_key ?? '', SYNC_INTERVAL_SEC: String(config.sync_sec ?? 60), ...extra });

let stopping = false;
const children = new Map();
const appDir = (version) => (version ? p('surumler', version) : join(home, 'app'));
// durum.json tek doğru kaynaktır: kurulu sürüm, yarıda kalan güncelleme, başarısız sürüm.
let state = readJson(p('durum.json'), {});
const saveState = (next) => { state = next; writeJson(p('durum.json'), state); };
const baseVersion = readJson(join(home, 'app', 'package.json')).version;
const newer = (a, b) => { const [x, y] = [a, b].map((v) => v.split('.').map(Number)); return (x[0] - y[0] || x[1] - y[1] || x[2] - y[2]) > 0; };
// Yeni kurulum dosyası daha yeni bir sürüm getirdiyse o kullanılır.
if (state.version && (!existsSync(join(appDir(state.version), 'package.json')) || newer(baseVersion, state.version))) saveState({ ...state, version: null, pending: state.pending });

function run(file, args, options = {}) {
  return new Promise((done, fail) => {
    const c = spawn(file, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...options });
    let out = '';
    for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { out += d; });
    c.on('error', fail);
    c.on('close', (code) => (code === 0 ? done(out.trim()) : fail(new Error(out.trim().slice(-800) || `Çıkış kodu ${code}`))));
  });
}
const tool = (version, args, extra) => run(process.execPath, [join(appDir(version), 'scripts', 'yedek.js'), ...args], { env: env(extra), cwd: data });

function start(name, command, args, options) {
  const entry = { alive: true };
  children.set(name, entry);
  const launch = () => {
    const at = Date.now();
    entry.child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...options });
    for (const s of [entry.child.stdout, entry.child.stderr]) s.on('data', (d) => log(`[${name}] ${d}`));
    entry.child.on('error', (e) => log(`[${name}] ${e.message}`));
    entry.done = new Promise((r) => entry.child.once('close', (code) => {
      r();
      if (!entry.alive || stopping) return;
      log(`[${name}] kapandı (${code}), yeniden başlatılıyor`);
      setTimeout(() => { if (entry.alive && !stopping) launch(); }, Date.now() - at < 10_000 ? 5000 : 500);
    }));
  };
  launch();
}
async function stop(name) {
  const entry = children.get(name);
  if (!entry) return;
  entry.alive = false;
  children.delete(name);
  if (entry.child.exitCode === null) { entry.child.kill(); await Promise.race([entry.done, sleep(10_000)]); }
}

async function startPostgres() {
  const cluster = p('veri');
  const clusterReady = existsSync(join(cluster, 'PG_VERSION'));
  if (!clusterReady) {
    log('Veritabanı ilk kez hazırlanıyor');
    // Yarım kalmış bir ilk kurulumun kalıntısı; PG_VERSION yoksa içinde kayıt olamaz.
    rmSync(p('veri-hazirlaniyor'), { recursive: true, force: true });
    const pw = p('ilk-sifre.tmp');
    writeFileSync(pw, config.db_password, { mode: 0o600 });
    try { await run(join(pgBin, `initdb${exe}`), ['-D', p('veri-hazirlaniyor'), '-U', 'cevikpos', '-E', 'UTF8', '--locale=C', '-A', 'scram-sha-256', `--pwfile=${pw}`]); } finally { rmSync(pw, { force: true }); }
    renameSync(p('veri-hazirlaniyor'), cluster);
  }
  const args = ['-D', cluster, '-h', '127.0.0.1', '-p', String(config.db_port), ...(exe ? [] : ['-k', data])];
  const ready = () => run(join(pgBin, `pg_isready${exe}`), ['-h', '127.0.0.1', '-p', String(config.db_port)]).then(() => true, () => false);
  const hasReady = existsSync(join(pgBin, `pg_isready${exe}`));
  if (!children.has('veritabani')) start('veritabani', join(pgBin, `postgres${exe}`), args, { cwd: data });
  for (let i = 0; i < 180; i++) {
    if (!hasReady || await ready()) { try { await tool(state.version, ['hazirla']); return; } catch (e) { if (i % 20 === 19) log(`Veritabanı bekleniyor: ${e.message}`); } }
    await sleep(1000);
  }
  throw new Error('Veritabanı açılmadı');
}
async function stopPostgres() {
  const entry = children.get('veritabani');
  if (!entry) return;
  entry.alive = false;
  // pg_ctl Windows'ta da düzgün kapatır; kill() verileri diske yazdırmadan sonlandırırdı.
  await run(join(pgBin, `pg_ctl${exe}`), ['-D', p('veri'), '-m', 'fast', '-w', '-t', '60', 'stop']).catch((e) => log(e.message));
  children.delete('veritabani');
}

function startApp() {
  const dir = appDir(state.version);
  start('pos', process.execPath, [join(dir, 'src', 'local', 'server.js')], { env: env(), cwd: data });
  startSync();
}
function startSync() {
  if (config.central_url && config.api_key) start('sync', process.execPath, [join(appDir(state.version), 'src', 'local', 'sync-client.js')], { env: env(), cwd: data });
}
// Aktivasyon: kasa çalışırken merkez bağlantısı değişir, satış kesilmez.
async function connect({ central_url: url, api_key: key }) {
  if (!/^https?:\/\/[^\s"]+$/.test(url ?? '') || !/^rp_[A-Za-z0-9_-]+$/.test(key ?? '')) return log('Bağlantı isteği geçersiz');
  const next = { ...config, central_url: url, api_key: key };
  writeJson(p('ayar.json'), next);
  config = next;
  await stop('sync');
  startSync();
  log(`Merkeze bağlandı: ${url}`);
}
const stopApp = () => Promise.all([stop('sync'), stop('pos')]);
const freePort = () => new Promise((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });

// Yeni sürümü müşterilere açmadan, ayrı portta dener.
async function probe(version) {
  const port = await freePort();
  let out = '';
  let closed = false;
  const c = spawn(process.execPath, [join(appDir(version), 'src', 'local', 'server.js')], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], cwd: data, env: env({ POS_HOST: '127.0.0.1', POS_PORT: String(port), POS_PROBE: '1' }) });
  const done = new Promise((r) => { c.on('close', () => { closed = true; r(); }); c.on('error', (e) => { out += e.message; closed = true; r(); }); });
  for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { out += d; });
  try {
    for (let i = 0; i < 90 && !closed; i++) {
      const h = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(2000) }).then((r) => r.json(), () => null);
      if (h?.ok && h.version === version) return;
      await sleep(1000);
    }
    throw new Error(out.trim().slice(-600) || 'Yeni sürüm yanıt vermedi');
  } finally { if (!closed) c.kill(); await Promise.race([done, sleep(5000)]); }
}
async function rollBack(error) {
  const { pending } = state;
  log(`Güncelleme geri alınıyor (${pending.version}): ${error}`);
  if (pending.backup) await tool(state.version, ['geri', pending.backup]);
  saveState({ version: state.version ?? null, previous: state.previous ?? null, failed: { version: pending.version, error: String(error).slice(0, 500), at: new Date().toISOString() } });
}
async function update(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '') || !existsSync(join(appDir(version), 'package.json')) || version === (state.version ?? baseVersion)) return log(`Güncelleme isteği geçersiz: ${version}`);
  log(`Güncelleme başladı: ${state.version ?? baseVersion} -> ${version}`);
  await stopApp();
  try {
    const backup = (await tool(state.version, ['al', p('yedek')], { POS_YEDEK_ETIKET: 'guncelleme' })).split(/\r?\n/).at(-1);
    saveState({ ...state, pending: { version, backup } });
    try {
      await probe(version);
      const old = state.version ?? null;
      saveState({ version, previous: old, failed: null });
      log(`Güncelleme tamam: ${version}`);
      for (const d of readdirSync(p('surumler'))) if (d !== version && d !== old) rmSync(p('surumler', d), { recursive: true, force: true });
    } catch (e) { await rollBack(e.message); }
  } catch (e) { log(`Güncelleme yapılamadı: ${e.message}`); }
  startApp();
}
async function restore(file) {
  log(`Yedeğe dönülüyor: ${file}`);
  await stopApp();
  await tool(state.version, ['geri', file]).then(log, (e) => log(`Yedeğe dönülemedi: ${e.message}`));
  startApp();
}
async function shutdown() {
  if (stopping) return;
  stopping = true;
  log('Kapatılıyor');
  await stopApp();
  await stopPostgres();
  writeFileSync(p('kapandi'), '');
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

log(`Başlatıcı açıldı, sürüm ${state.version ?? baseVersion}`);
rmSync(p('kapandi'), { force: true });
rmSync(p('istek', 'kapat.json'), { force: true });
try {
  await startPostgres();
  // Güncelleme sırasında elektrik kesildiyse güncelleme öncesine dönülür.
  if (state.pending) await rollBack('Güncelleme yarıda kesildi');
  startApp();
} catch (e) { log(`Başlatılamadı: ${e.stack}`); await stopPostgres(); process.exit(1); }

for (;;) {
  for (const name of ['kapat', 'guncelle', 'geri-yukle', 'baglan']) {
    const file = p('istek', `${name}.json`);
    if (!existsSync(file)) continue;
    const body = readJson(file, {});
    rmSync(file, { force: true });
    if (name === 'kapat') await shutdown();
    else if (name === 'guncelle') await update(body.version).catch((e) => log(e.stack));
    else if (name === 'baglan') await connect(body).catch((e) => log(e.stack));
    else await restore(body.file).catch((e) => log(e.stack));
  }
  await sleep(1000);
}
