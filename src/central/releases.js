import express from 'express';
import { HttpError } from '../shared/util.js';
import { VERSION, compareVersions, sha256, verifyRelease } from '../shared/release.js';

export function mountUpdates(sync, db) {
  const available = async (r) => (await db.query(
    `select version, sha256, signature, urgent, length(package) size from releases where stage = 'all' or (stage = 'pilot' and $1)`, [r.pilot])).rows
    .sort((a, b) => compareVersions(b.version, a.version))[0];
  sync.get('/update', async (req, res) => {
    const [release, key] = await Promise.all([available(req.restaurant), db.query(`select value from central_settings where key = 'update_public_key'`)]);
    res.json({ release: release ?? null, public_key: key.rows[0]?.value ?? null });
  });
  // Yarıda kalan indirme Range başlığıyla kaldığı yerden sürer.
  sync.get('/update/package', async (req, res) => {
    const r = await available(req.restaurant);
    if (!r || r.version !== req.query.version) throw new HttpError(404, 'Sürüm bulunamadı');
    const from = Number(/^bytes=(\d+)-$/.exec(req.get('range') ?? '')?.[1] ?? 0);
    if (from >= r.size) throw new HttpError(416, 'Geçersiz aralık');
    const { data } = (await db.query('select substr(package, $2::int + 1) data from releases where version = $1', [r.version, from])).rows[0];
    res.status(from ? 206 : 200).set('content-type', 'application/octet-stream');
    if (from) res.set('content-range', `bytes ${from}-${r.size - 1}/${r.size}`);
    res.end(data);
  });
}
export function mountReleaseAdmin(app, db) {
  app.get('/api/panel/releases', async (req, res) => res.json((await db.query('select version, stage, urgent, notes, length(package) size, created_at from releases order by created_at desc')).rows));
  app.post('/api/panel/releases', express.raw({ type: 'application/octet-stream', limit: '60mb' }), async (req, res) => {
    const version = req.get('x-version') ?? '';
    const signature = req.get('x-signature') ?? '';
    if (!VERSION.test(version) || !Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'Sürüm veya paket hatalı');
    // İlk yayında gelen anahtar kalıcı olur; sonradan başka anahtarla sürüm yayınlanamaz.
    const sent = Buffer.from(req.get('x-public-key') ?? '', 'base64').toString();
    const stored = (await db.query(`select value from central_settings where key = 'update_public_key'`)).rows[0]?.value;
    const hash = sha256(req.body);
    if (!verifyRelease(stored ?? sent, version, hash, signature)) throw new HttpError(403, 'Güncelleme imzası geçersiz');
    if (!stored) await db.query(`insert into central_settings values ('update_public_key', $1) on conflict do nothing`, [sent]);
    const r = await db.query('insert into releases(version, sha256, signature, package, notes) values ($1, $2, $3, $4, $5) on conflict do nothing',
      [version, hash, signature, req.body, Buffer.from(req.get('x-notes') ?? '', 'base64').toString().slice(0, 500)]);
    if (!r.rowCount) throw new HttpError(409, 'Bu sürüm zaten yayınlanmış; sürüm numarasını artırın');
    res.status(201).json({ version, stage: 'pilot' });
  });
  app.put('/api/panel/releases/:version', express.json(), async (req, res) => {
    const { stage, urgent } = req.body ?? {};
    if (!['pilot', 'all', 'stopped'].includes(stage)) throw new HttpError(400, 'Geçersiz aşama');
    const r = await db.query('update releases set stage = $2, urgent = $3 where version = $1', [req.params.version, stage, urgent === true]);
    if (!r.rowCount) throw new HttpError(404, 'Sürüm bulunamadı');
    res.json({ ok: true });
  });
}
