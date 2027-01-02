// Karekodla mesai: ekrandaki kod 20 saniyede bir değişir; personel kendi telefonuyla okutur, giriş çıkış merkezden kasaya gelir.
import { createHmac, timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';
import { HttpError } from '../shared/util.js';
import { getSettings } from './lib.js';
import { moduleOpen } from './public/moduller.js';

const LIFE = 3 * 60; // okutma ile merkeze ulaşma arasındaki en uzun süre (saniye)
const sign = async (db, ts) => createHmac('sha256', (await db.query('select key from clock_keys')).rows[0].key).update(ts).digest('base64url').slice(0, 20);
export const clockCode = async (db, now = Date.now()) => { const ts = Math.floor(now / 1000).toString(36); return `${ts}.${await sign(db, ts)}`; };

export async function clockQr(db) {
  const s = await getSettings(db); if (!moduleOpen(s, 'staff')) throw new HttpError(409, 'Personel modülü kapalı');
  if (!s.public_url) throw new HttpError(409, 'Karekodla mesai için kasa merkeze bağlı olmalı');
  return { name: s.restaurant_name, svg: await QRCode.toString(`${new URL(s.public_url).origin}/personel/#k=${await clockCode(db)}`, { type: 'svg', margin: 1 }) };
}
export const mountClock = (app, db) => app.get('/api/clock-code', async (req, res) => res.json(await clockQr(db)));

// Merkezden gelen giriş veya çıkış. Komut yeniden gelirse ikinci kayıt açılmaz.
export async function clockFromPhone(db, { user_id: user, action, code, at }) {
  const [ts, mac] = String(code ?? '').split('.'); const want = Buffer.from(await sign(db, ts ?? '')); const got = Buffer.from(mac ?? '');
  if (want.length !== got.length || !timingSafeEqual(want, got)) throw new Error('Karekod bu şubenin değil');
  const when = new Date(at); if (!(Math.abs(when / 1000 - parseInt(ts, 36)) <= LIFE)) throw new Error('Karekodun süresi geçti, ekrandaki yeni kodu okutun');
  if (!moduleOpen(await getSettings(db), 'staff') || !(await db.query('select 1 from users where id = $1 and active', [user])).rowCount) throw new Error('Mesai kaydı kapalı');
  if (action === 'in') {
    const r = await db.query('insert into time_entries(user_id, in_at) values ($1, least($2::timestamptz, now())) on conflict do nothing returning id', [user, when]);
    if (!r.rowCount && !(await db.query(`select 1 from time_entries where user_id = $1 and out_at is null and in_at > $2::timestamptz - interval '1 minute'`, [user, when])).rowCount) throw new Error('Mesainiz zaten başlamış');
  } else {
    const r = await db.query('update time_entries set out_at = greatest(in_at, least($2::timestamptz, now())) where user_id = $1 and out_at is null returning id', [user, when]);
    if (!r.rowCount && !(await db.query(`select 1 from time_entries where user_id = $1 and out_at > $2::timestamptz - interval '1 minute'`, [user, when])).rowCount) throw new Error('Başlamış mesainiz yok');
  }
}
