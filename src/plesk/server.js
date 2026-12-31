// Plesk'te merkez (ve istenirse deneme. ile başlayan adreste deneme kasası). İlk açılışta kurulum sayfası gelir.
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createPool } from '../shared/util.js';
import { rateLimit } from '../shared/incoming.js';
import { startCentral } from '../central/baslat.js';
import { previewHandler } from './onizleme.js';

// App_Data klasörünü IIS dışarıya kapatır; ayrıca web.config her isteği programa yollar.
const DIR = process.env.CEVIKPOS_AYAR || fileURLToPath(new URL('../../App_Data', import.meta.url)); const FILE = join(DIR, 'ayar.json'); const CODE = join(DIR, 'kurulum-kodu.txt');
process.env.TRUST_PROXY ||= '1';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (body) => `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ÇevikPOS Merkez</title><style>body{font:17px/1.5 system-ui;background:#f7f7f8;color:#1b2129;margin:0;padding:24px}main{max-width:560px;margin:auto;background:#fff;border:1px solid #e3e5e9;border-radius:16px;padding:24px}h1{font-size:25px;margin:0 0 8px}label{display:block;font-weight:600;margin-top:18px}small{display:block;font-weight:400;color:#5d6673}input{width:100%;box-sizing:border-box;font:inherit;padding:12px;margin-top:6px;border:1px solid #a9b0ba;border-radius:10px}button{margin-top:22px;width:100%;font:inherit;font-weight:700;padding:14px;border:0;border-radius:10px;background:#b94d0c;color:#fff}.hata{background:#fde6e4;color:#8c1d18;padding:12px;border-radius:10px}</style><main>${body}</main></html>`;
const send = (res, status, body) => res.status(status).set('cache-control', 'no-store').type('html').send(page(body));
let main = null; let demo = null; let failed = '';

async function open(conf) {
  process.env.PLATFORM_KEY = conf.platform_key;
  const db = createPool(conf.database_url);
  const secret = conf.demo_key; const url = `https://deneme.${conf.host.replace(/^[^.]+\./, '')}`;
  const app = await startCentral(db, { panelPassword: conf.panel_password, demo: { url, secret }, backupDir: join(DIR, 'yedek') });
  main = app;
  startDemo(conf, app).catch((e) => console.error('Deneme kasası açılamadı:', e.message)); // merkez bundan etkilenmez
}
// Deneme kasası kendi veritabanında durur, merkeze aynı bilgisayar içinden bağlanır.
async function startDemo(conf, central) {
  const { prepareDemo, createDemoApp, startDemoLoops } = await import('../deneme/server.js');
  const u = new URL(conf.database_url); const name = `${u.pathname.slice(1)}_deneme`; const admin = createPool(conf.database_url);
  try { if (!(await admin.query('select 1 from pg_database where datname = $1', [name])).rowCount) await admin.query(`create database "${name.replace(/"/g, '')}"`); } finally { await admin.end(); }
  u.pathname = `/${name}`; const db = createPool(u.href); await prepareDemo(db);
  const inner = await new Promise((ok, no) => { const s = createServer(central).listen(0, '127.0.0.1', () => ok(s)); s.on('error', no); });
  startDemoLoops(db, { secret: conf.demo_key, url: u.href, central: `http://127.0.0.1:${inner.address().port}` });
  demo = createDemoApp(db, { secret: conf.demo_key, home: `https://${conf.host}/kurucu/` });
}

const setup = express(); setup.disable('x-powered-by'); setup.set('trust proxy', 1); const tries = rateLimit(10, 15 * 60_000, true); let busy = false;
const form = (b = {}, error = '') => `<h1>Merkez kurulumu</h1><p>Bir kez doldurulur.</p>${error ? `<p class="hata" role="alert">${esc(error)}</p>` : ''}<form method="post" action="/">
<label>Kurulum kodu<small>Plesk &gt; Dosyalar &gt; App_Data &gt; kurulum-kodu.txt içinde yazar.</small><input name="code" required autocomplete="off" autocapitalize="none" value="${esc(b.code)}"></label>
<label>PostgreSQL bağlantı adresi<small>postgresql:// ile başlar.</small><input name="database_url" type="password" required autocomplete="off"></label>
<label>Kurucu paneli şifresi<small>Siz seçin, en az 12 karakter.</small><input name="panel_password" type="password" required minlength="12" maxlength="100" autocomplete="new-password"></label>
<button>Kur</button></form>`;
function setupCode() {
  if (existsSync(CODE)) return readFileSync(CODE, 'utf8').trim();
  mkdirSync(DIR, { recursive: true }); const code = randomBytes(6).toString('hex'); writeFileSync(CODE, code, { mode: 0o600, flag: 'wx' }); return code;
}
const same = (a, b) => { const [x, y] = [a, b].map((v) => Buffer.from(String(v ?? '').trim())); return x.length === y.length && timingSafeEqual(x, y); };
setup.use((req, res, next) => {
  if (failed) return send(res, 503, `<h1>Merkez açılamadı</h1><p class="hata">${esc(failed)}</p><p>Program her dakika yeniden dener.</p>`);
  try { req.code = setupCode(); } catch { return send(res, 503, '<h1>Yazma izni gerekiyor</h1><p>Program site klasörüne ayar dosyası yazamıyor. Plesk’te bu alan adının <b>Barındırma ayarları</b> ekranında ek yazma/değiştirme iznini açıp sayfayı yenileyin.</p>'); }
  next();
});
setup.post('/', express.urlencoded({ extended: false, limit: '10kb' }), async (req, res) => {
  const b = req.body ?? {}; const fail = (m, s = 400) => send(res, s, form(b, m));
  try { tries.check(req.ip); } catch { return fail('Çok fazla deneme yapıldı. 15 dakika bekleyin.', 429); }
  if (!same(b.code, req.code)) { tries.hit(req.ip); return fail('Kurulum kodu hatalı.', 403); }
  const url = String(b.database_url ?? '').trim(); const pass = String(b.panel_password ?? '');
  if (!/^postgres(ql)?:\/\//.test(url) || !URL.canParse(url) || new URL(url).pathname.length < 2) return fail('Bağlantı adresi postgresql:// ile başlamalı ve sonunda veritabanı adı olmalı.');
  if (pass.length < 12 || pass.length > 100) return fail('Panel şifresi en az 12 karakter olmalı.');
  if (busy) return fail('Kurulum sürüyor, biraz bekleyip sayfayı yenileyin.', 409);
  busy = true; const db = createPool(url);
  try {
    const wait = new Promise((_, no) => { setTimeout(() => no(new Error('15 saniyede yanıt gelmedi. Sunucu dışarıya 5432 kapısından çıkamıyor olabilir.')), 15_000).unref(); });
    const q = db.query(`select current_setting('server_version_num')::int v, (select count(*)::int from information_schema.tables where table_schema = 'public' and table_name = 'orders' and not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'restaurants')) other`); q.catch(() => {});
    const r = (await Promise.race([q, wait])).rows[0];
    if (r.v < 140000) throw new Error('PostgreSQL 14 veya yenisi gerekir.'); if (r.other) throw new Error('Bu veritabanında başka bir programın tabloları var. Boş bir veritabanı seçin.');
    const conf = { host: req.hostname, database_url: url, panel_password: pass, platform_key: randomBytes(24).toString('hex'), demo_key: randomBytes(24).toString('hex') };
    writeFileSync(`${FILE}.yeni`, JSON.stringify(conf, null, 2), { mode: 0o600 }); await open(conf); renameSync(`${FILE}.yeni`, FILE); rmSync(CODE, { force: true });
    res.redirect(303, '/kurucu/');
  } catch (e) { main = null; fail(`Kurulamadı: ${e.message}`); } finally { busy = false; db.end().catch(() => {}); }
});
setup.use((req, res) => send(res, req.path.startsWith('/api') ? 503 : 200, form()));

const preview = previewHandler({ send: (res, status, body) => send(Object.setPrototypeOf(res, setup.response), status, body) });
const server = createServer((req, res) => {
  // iisnode https bilgisini kendi başlığında verir; dışarıdan gelen x-forwarded-proto'ya güvenilmez.
  const https = req.headers['x-iisnode-https']; if (https) req.headers['x-forwarded-proto'] = https === 'on' ? 'https' : 'http';
  if (main && /^deneme\./i.test(req.headers.host ?? '')) return demo ? demo(req, res) : send(Object.setPrototypeOf(res, setup.response), 503, '<h1>Deneme kasası hazırlanıyor</h1><p>Birazdan yenileyin.</p>');
  // Kurulum yapılana kadar, bağlantıyı bilen kişi ekranları örnek verilerle gezebilir.
  if (!main && !failed && preview(req, res)) return;
  (main ?? setup)(req, res);
});
const boot = async () => {
  if (!existsSync(FILE)) return;
  try { await open(JSON.parse(readFileSync(FILE, 'utf8'))); failed = ''; } catch (e) { main = null; failed = `Veritabanına bağlanılamadı veya açılış hatası: ${e.code ?? e.message}`; console.error(e.message); setTimeout(boot, 60_000); }
};
await boot();
server.listen(process.env.PORT || 3000, () => console.log('Merkez (Plesk) hazır')); // iisnode PORT olarak adlandırılmış kanal verir
