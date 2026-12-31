// Şube aktivasyonu: panel kod üretir, kasa kendi anahtarını bu kodla kaydeder. Anahtar kimseye gösterilmez.
import express from 'express';
import { HttpError, withTx } from '../shared/util.js';
import { rateLimit } from '../shared/incoming.js';
import { setSale } from './satis.js';
import { newCode, readCode, hashOf } from '../shared/aktivasyon.js';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function mountActivation(app, db) {
  app.post('/api/activate', rateLimit(10, 60_000), express.json({ limit: '2kb' }), async (req, res) => {
    const code = readCode(req.body?.code); const key = req.body?.api_key;
    if (typeof key !== 'string' || !/^rp_[A-Za-z0-9_-]{43}$/.test(key)) throw new HttpError(400, 'Geçersiz istek');
    if (!code) throw new HttpError(400, 'Kod 12 karakter olmalı');
    const hash = hashOf(key);
    res.json(await withTx(db, async (c) => {
      const a = (await c.query(`select a.*, r.active, a.expires_at < now() expired from activations a join restaurants r on r.id = a.restaurant_id where a.code_hash = $1 for update of a`, [hashOf(code)])).rows[0];
      if (!a || !a.active || (a.expired && !a.used_at)) throw new HttpError(404, 'Kod geçersiz veya süresi dolmuş');
      // Yanıt yolda kaybolduysa aynı kasa aynı anahtarla yeniden sorar; başka kasa kullanamaz.
      if (a.used_at && a.key_hash !== hash) throw new HttpError(409, 'Bu kod daha önce kullanılmış. Yeni kod isteyin.');
      if (!a.used_at) {
        await c.query('update activations set used_at = now(), key_hash = $2 where code_hash = $1', [a.code_hash, hash]);
        await c.query('update restaurants set api_key_hash = $2, paid_until = coalesce(paid_until, current_date + $3::int) where id = $1', [a.restaurant_id, hash, a.trial_days]);
      }
      const r = (await c.query('select r.name, c.name company, r.paid_until::text from restaurants r join companies c on c.id = r.company_id where r.id = $1', [a.restaurant_id])).rows[0];
      return { restaurant: r.name, company: r.company, paid_until: r.paid_until };
    }));
  });
}

export function mountActivationAdmin(app, db) {
  app.post('/api/panel/branches/:id/activation', express.json({ limit: '2kb' }), async (req, res) => {
    const id = req.params.id; const days = req.body?.trial_days ?? null;
    if (!UUID.test(id)) throw new HttpError(400, 'Geçersiz şube');
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 365)) throw new HttpError(400, 'Deneme süresi 1 ile 365 gün arasında olmalı');
    const code = newCode();
    const expires = await withTx(db, async (c) => {
      if (!(await c.query('select 1 from restaurants where id = $1 and active for update', [id])).rowCount) throw new HttpError(404, 'Şube bulunamadı veya kapalı');
      if (req.body?.sale) await setSale(c, id, req.body.sale);
      // Lisansı ödenmiş şubeye deneme süresi konmaz.
      const paid = (await c.query(`select 1 from invoices i join restaurants r on r.id = i.restaurant_id where r.id = $1 and r.device_rights is not null and i.kind = 'license' and i.cancelled_at is null having bool_and(i.paid_at is not null)`, [id])).rowCount > 0;
      await c.query('delete from activations where restaurant_id = $1 and used_at is null', [id]); // tek geçerli kod kalsın
      return (await c.query('insert into activations(code_hash, restaurant_id, trial_days) values ($1, $2, $3) returning expires_at', [hashOf(code), id, paid ? null : days])).rows[0].expires_at;
    });
    res.status(201).json({ code, expires_at: expires });
  });
}
