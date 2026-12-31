// Deneme kasası ve Windows kurulum dosyası (yalnız kurucu ekibi).
import express from 'express';
import { randomBytes } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import QRCode from 'qrcode';
import { HttpError } from '../shared/util.js';
import { VERSION, compareVersions, sha256 } from '../shared/release.js';
import { makeTicket, demoApiKey } from '../shared/bilet.js';

const PART = 4 * 1024 * 1024; const KEEP = 3;
const latest = async (db) => (await db.query('select version, file_name, length(data) size from installers')).rows.sort((a, b) => compareVersions(b.version, a.version))[0];
async function send(db, req, res, r) {
  res.set({ 'content-type': 'application/octet-stream', 'content-length': String(r.size), 'content-disposition': `attachment; filename="${r.file_name}"`, 'cache-control': 'no-store' });
  if (req.method === 'HEAD') return res.end();
  // Dosya parça parça okunur; yarıda kesilen indirme sunucuyu etkilemez.
  await pipeline(async function* () {
    for (let at = 0; at < r.size; at += PART) {
      const { d } = (await db.query('select substr(data, $2::int + 1, $3::int) d from installers where version = $1', [r.version, at, PART])).rows[0] ?? {};
      if (!d) throw new Error('Kurulum dosyası indirme sürerken silindi');
      yield d;
    }
  }, res).catch(() => res.destroy());
}
const linkToken = async (db, renew = false) => (await db.query(`insert into central_settings values ('installer_link', $1) on conflict (key) do update set value = case when $2 then excluded.value else central_settings.value end returning value`, [randomBytes(16).toString('base64url'), renew])).rows[0].value;

// Müşterinin bilgisayarında giriş yapmadan indirilir; adresi tahmin edilemez ve panelden değiştirilebilir.
export function mountDownload(app, db) {
  app.get('/indir/:token', async (req, res) => {
    const stored = (await db.query(`select value from central_settings where key = 'installer_link'`)).rows[0]?.value; const r = stored === req.params.token && await latest(db);
    if (!r) return res.status(404).type('text/plain; charset=utf-8').send('Bu indirme bağlantısı geçerli değil. Yenisini satıcınızdan isteyin.');
    await send(db, req, res, r);
  });
}
export function mountDemo(app, db, demo = {}) {
  app.get('/api/panel/demo', async (req, res) => {
    const { url, secret } = demo; // önizlemede adres sonradan belli olur
    if (!url || !secret) return res.json({ ready: false });
    // Tableti de bağlamak için aynı bağlantı karekod olarak verilir.
    const link = `${url}/giris?b=${makeTicket(secret, 'giris', 10 * 60_000)}`; res.json({ ready: true, link, qr: await QRCode.toDataURL(link, { margin: 1, width: 240 }) });
  });
  app.get('/api/panel/installers', async (req, res) => {
    const { rows } = await db.query('select version, file_name, sha256, length(data) size, created_at from installers');
    res.json({ list: rows.sort((a, b) => compareVersions(b.version, a.version)), path: rows.length ? `/indir/${await linkToken(db)}` : null });
  });
  app.get('/api/panel/installers/:version/file', async (req, res) => {
    const r = (await db.query('select version, file_name, length(data) size from installers where version = $1', [req.params.version])).rows[0]; if (!r) throw new HttpError(404, 'Kurulum dosyası bulunamadı');
    await send(db, req, res, r);
  });
  app.post('/api/panel/installers', express.raw({ type: 'application/octet-stream', limit: '120mb' }), async (req, res) => {
    const name = String(req.get('x-file-name') ?? ''); const version = /^CevikPOS-Kurulum-(\d+\.\d+\.\d+)\.(exe|zip)$/.exec(name)?.[1];
    if (!version || !VERSION.test(version)) throw new HttpError(400, 'Dosya adı CevikPOS-Kurulum-1.2.3.exe veya .zip olmalı');
    if (!Buffer.isBuffer(req.body) || req.body.subarray(0, 2).toString('latin1') !== (name.endsWith('.zip') ? 'PK' : 'MZ')) throw new HttpError(400, 'Bu bir kurulum dosyası değil');
    await db.query('insert into installers(version, file_name, sha256, data) values ($1, $2, $3, $4) on conflict (version) do update set file_name = excluded.file_name, sha256 = excluded.sha256, data = excluded.data, created_at = now()', [version, name, sha256(req.body), req.body]);
    const old = (await db.query('select version from installers')).rows.map((r) => r.version).sort((a, b) => compareVersions(b, a)).slice(KEEP); if (old.length) await db.query('delete from installers where version = any($1)', [old]);
    res.status(201).json({ version });
  });
  app.post('/api/panel/installers/link', async (req, res) => res.json({ path: `/indir/${await linkToken(db, true)}` }));
}
// Deneme kasası merkeze "ÇevikPOS Deneme" şubesi olarak veri yollar. Şube bir kez açılır; kapatılırsa yeniden açılmaz.
export async function ensureDemoBranch(db, secret, addRestaurant) {
  const hash = sha256(demoApiKey(secret)); if ((await db.query('select 1 from restaurants where api_key_hash = $1', [hash])).rowCount) return;
  const { id } = await addRestaurant(db, 'ÇevikPOS Deneme'); await db.query('update restaurants set api_key_hash = $2, pilot = true where id = $1', [id, hash]);
}
