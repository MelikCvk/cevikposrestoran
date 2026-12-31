// Arayüz önizlemesi: kasa, kurucu ve firma ekranları, süreç içindeki geçici veritabanı ve örnek verilerle açılır.
// Kurulum gerektirmez; yalnız bağlantıyı bilen görür. Merkez kurulunca kapanır.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createPool } from '../shared/util.js';
import { migrate, CENTRAL_MIGRATIONS } from '../shared/migrate.js';
import { makeTicket, demoApiKey } from '../shared/bilet.js';

const KEY_HASH = process.env.CEVIKPOS_BAK_OZET || '84babbf0c54a7c579dbda8a47a5f6e125308a738a503c65ef1f70f03ab9561bb';
const VIEWS = { kasa: 'Kasa', kurucu: 'Kurucu paneli', firma: 'Firma paneli' };
const sha = (s) => createHash('sha256').update(s).digest('hex');
const rnd = () => randomBytes(24).toString('hex');

async function memoryDb() {
  const [{ PGlite }, { PGLiteSocketServer }] = await Promise.all([import('@electric-sql/pglite'), import('@electric-sql/pglite-socket')]);
  // Hazır boş veritabanı ve küçük tampon belleği üçte birine indirir.
  const db = await PGlite.create({ loadDataDir: new Blob([await readFile(new URL('../../onizleme/bos-veritabani.tgz', import.meta.url))]), startParams: [...PGlite.defaultStartParams, '-c', 'shared_buffers=8MB', '-c', 'wal_buffers=256kB'] });
  const s = new PGLiteSocketServer({ db, port: 0, host: '127.0.0.1', maxConnections: 2 }); await s.start();
  return createPool(`postgresql://postgres:postgres@${s.getServerConn()}/postgres?sslmode=disable`, 1); // tek oturumlu veritabanı
}
const listen = (app) => new Promise((ok, no) => { const s = createServer(app).listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${s.address().port}`)); s.on('error', no); });
async function call(base, path, body, headers, method = body ? 'POST' : 'GET') {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  const data = await r.json(); if (!r.ok) throw new Error(`${method} ${path}: ${data.error}`); return { data, cookie: r.headers.get('set-cookie')?.split(';')[0] };
}
async function build() {
  const [{ createCentralApp, addRestaurant }, { createPlatforms }, { ensureDemoBranch }, { prepareDemo, createDemoApp }, { syncOnce }] = await Promise.all([import('../central/app.js'), import('../central/platform/index.js'), import('../central/deneme.js'), import('../deneme/server.js'), import('../local/sync.js')]);
  const secret = rnd(); const panelPassword = rnd(); const local = await memoryDb(); const central = await memoryDb();
  await prepareDemo(local); await migrate(central, CENTRAL_MIGRATIONS); await ensureDemoBranch(central, secret, addRestaurant);
  const demo = { url: '', secret }; // adres ilk istekte bilinir
  const pos = createDemoApp(local, { secret }); const hub = createCentralApp(central, { panelPassword, platforms: createPlatforms(central, { key: rnd() }), demo });
  const [posUrl, hubUrl] = await Promise.all([listen(pos), listen(hub)]);
  const ticket = `deneme=${makeTicket(secret, 'oturum', 30 * 864e5)}`; const basic = (u, p) => `Basic ${Buffer.from(`${u}:${p}`).toString('base64')}`; const founder = basic('yonetici', panelPassword);
  await samplePos(posUrl, local, ticket);
  const firm = await sampleCentral(hubUrl, founder);
  const sync = () => syncOnce({ db: local, url: hubUrl, apiKey: demoApiKey(secret) }).catch((e) => console.error('Önizleme aktarımı:', e.message));
  await sync(); setInterval(sync, 15_000).unref();
  return { pos, hub, demo, ticket, auth: { kurucu: founder, firma: basic('firma', firm) } };
}
// Boş ekran yerine dolu masalar, ödenmiş satışlar ve paket siparişler.
async function samplePos(url, db, ticket) {
  const who = (await db.query(`select id from users where name = 'Sahip'`)).rows[0].id;
  const login = await call(url, '/api/login', { user_id: who, pin: '1234' }, { cookie: ticket }); const headers = { cookie: `${ticket}; ${login.cookie}` };
  const api = async (path, body) => (await call(url, `/api${path}`, body, headers)).data;
  await api('/cash/open', { amount: 100000 }); const [{ tables }, { products }] = [await api('/tables'), await api('/menu')]; const p = (n) => products.find((x) => x.name === n).id;
  const sale = async (path, names, method, extra = {}) => {
    let o; for (const n of names) o = await api(o ? `/orders/${o.id}/items` : path, { product_id: p(n), ...(o ? {} : extra) });
    await api(`/orders/${o.id}/send`, {}); if (method) await api(`/orders/${o.id}/payments`, { id: randomUUID(), amount: o.total, method });
  };
  const at = (i) => `/tables/${tables[i].id}/items`;
  await sale(at(0), ['Mercimek Çorbası', 'Adana Kebap', 'Künefe', 'Ayran'], 'card'); await sale(at(4), ['Lahmacun', 'Lahmacun', 'Kola'], 'cash'); await sale(at(6), ['Izgara Köfte', 'Çoban Salata', 'Çay'], 'card'); await sale('/takeaway/items', ['Kaşarlı Pide', 'Ayran'], 'cash', { label: 'Ayşe' });
  await sale(at(1), ['Adana Kebap', 'Tavuk Şiş', 'Haydari', 'Kola', 'Ayran']); await sale(at(3), ['Mercimek Çorbası', 'Lahmacun', 'Çay']); await sale(at(11), ['Türk Kahvesi', 'Sütlaç']);
  await sale('/takeaway/items', ['Lahmacun', 'Lahmacun', 'Ayran'], null, { label: 'Mehmet' }); await sale('/takeaway/items', ['Tavuk Şiş', 'Kola'], null, { type: 'delivery', label: 'Zeynep', address: 'Örnek Mah. Deneme Sok. No: 5' });
}
async function sampleCentral(url, authorization) {
  const api = async (path, body, method) => (await call(url, `/api/panel${path}`, body, { authorization, 'x-panel': '1' }, method)).data;
  const [own] = await api('/branches'); const { id: company } = await api('/companies', { name: 'Örnek Lezzet Grubu', contact: 'Örnek Kişi' });
  await api(`/branches/${own.id}`, { name: 'Örnek Merkez Şube', active: true, pilot: true, company_id: company }, 'PUT');
  await api('/branches', { name: 'Örnek Sahil Şube', company_id: company }); await api('/branches', { name: 'Örnek Pideci', company_id: (await api('/companies', { name: 'Örnek Pide' })).id });
  const { company_sections } = await api('/users'); return (await api('/users', { username: 'firma', name: 'Firma yetkilisi', sections: company_sections, company_id: company })).password;
}

const home = (key) => `<h1>ÇevikPOS önizleme</h1><p>Veriler örnektir, istediğinizi deneyin. Site yeniden başlayınca sıfırlanır.</p><style>.sec a{display:block;padding:16px;margin-top:12px;border-radius:12px;background:#b94d0c;color:#fff;font-weight:700;text-decoration:none}</style>
<div class="sec">${Object.entries(VIEWS).map(([k, n]) => `<a href="/bak/${key}/${k}">${n}</a>`).join('')}</div>
<p><b>Kasa PIN’leri:</b> Sahip 1234, Müdür 2222, Kasiyer 3333, Garson 4444. Paneller şifresiz açılır.</p><p>Aynı anda tek ekran açık olur. Başka ekrana geçmek için bu sayfaya dönün.</p>`;

export function previewHandler({ send }) {
  let ready; let tries = 0; let since = 0;
  const ok = (key) => {
    if (Date.now() - since > 60_000) { since = Date.now(); tries = 0; }
    if (tries >= 60) return false; if (sha(key) === KEY_HASH) return true; tries++; return false;
  };
  // İsteği üstlenirse true döner.
  return (req, res) => {
    const path = req.url.split('?')[0]; const link = /^\/bak\/([\w-]{8,64})(?:\/(\w+))?\/?$/.exec(path); const jar = /(?:^|; )bak=([\w-]{8,64})\.(\w+)/.exec(req.headers.cookie ?? '');
    const [, key, view] = link ?? jar ?? []; if (!key || !ok(key)) return false;
    ready ??= build().catch((e) => { console.error(e); ready = undefined; throw e; });
    const go = (v) => { res.writeHead(302, { location: v === 'kurucu' ? '/kurucu/' : '/', 'cache-control': 'no-store', 'set-cookie': `bak=${key}.${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}` }); res.end(); };
    ready.then((s) => {
      if (link) return view && Object.hasOwn(VIEWS, view) ? go(view) : send(res, 200, home(key));
      if (path === '/giris') return go('kasa'); // paneldeki "Deneme kasasını aç"
      s.demo.url = `https://${req.headers.host}`;
      if (view === 'kasa') { req.headers.cookie += `; ${s.ticket}`; return s.pos(req, res); }
      if (!Object.hasOwn(s.auth, view)) return send(res, 404, '<h1>Sayfa bulunamadı</h1>');
      req.headers.authorization ??= s.auth[view]; s.hub(req, res);
    }).catch((e) => { if (!res.headersSent) send(res, 503, `<h1>Önizleme açılamadı</h1><p class="hata">${String(e.message).replace(/[<>&]/g, '')}</p>`); });
    return true;
  };
}
