import { withTx, BUSINESS_DAY_SQL } from '../shared/util.js';
import { centralClient, checkCentralUrl } from './sync.js';
import { getSettings } from './lib.js';
import { saveIncoming } from './extras.js';

const CENTRAL_USER = '00000000-0000-0000-0000-000000000000';

async function runCommand(db, { type, payload }) {
  if (type === 'incoming_cancel') {
    const r = await db.query(`update incoming_orders set status = 'rejected', reason = 'Platform iptal etti' where id = $1 and status = 'pending'`, [payload.id]);
    // Mutfağa gitmiş sipariş kendiliğinden silinmez; kasada uyarı çıkar, kararı kasiyer verir.
    if (!r.rowCount) await db.query(`update incoming_orders set cancelled_at = now(), cancel_seen = false where id = $1 and status = 'accepted' and cancelled_at is null`, [payload.id]);
    return;
  }
  if (type === 'incoming_notice') {
    await db.query('update incoming_orders set notice = $2, cancel_seen = false where id = $1 and cancelled_at is null', [payload.id, String(payload.text).slice(0, 300)]);
    return;
  }
  if (type !== 'product_update') throw new Error('Bilinmeyen komut, şubeyi güncelleyin');
  await withTx(db, async (c) => {
    const p = (await c.query('select name, price from products where id = $1 for update', [payload.product_id])).rows[0];
    if (!p) throw new Error('Ürün bulunamadı');
    await c.query('update products set price = $2, active = $3 where id = $1', [payload.product_id, payload.price, payload.active]);
    if (p.price !== payload.price) {
      await c.query(`insert into audit_log(business_day, user_id, user_name, action, detail) values (${BUSINESS_DAY_SQL}, $1, 'Merkez', 'price_change', $2)`,
        [CENTRAL_USER, JSON.stringify({ product: p.name, from: p.price, to: payload.price })]);
    }
  });
}

// Merkezdeki QR/web/platform siparişlerini ve menü değişikliklerini çeker, sonuçları bildirir.
export async function pollInbox({ db, url, apiKey }) {
  const call = centralClient(url, apiKey);
  const s = await getSettings(db);
  const images = (await db.query('select product_id id, hash from product_images')).rows;
  const { slug, paid_until: paidUntil = null, missing_images: missing = [] } = await call('/api/sync/profile', { images, name: s.restaurant_name, qr_ordering: s.qr_ordering, web_ordering: s.web_ordering, privacy_text: s.privacy_text });
  await db.query(`insert into settings values ('public_url', $1) on conflict (key) do update set value = excluded.value where settings.value <> excluded.value`,
    [JSON.stringify(`${checkCentralUrl(url)}/m/${slug}`)]);
  await db.query(`insert into settings values ('paid_until', $1) on conflict (key) do update set value = excluded.value where settings.value <> excluded.value`, [JSON.stringify(paidUntil)]);
  for (const id of missing) {
    const r = (await db.query('select data from product_images where product_id = $1', [id])).rows[0];
    // Tek bir fotoğraf yüzünden sipariş alımı durmasın.
    if (r) await call('/api/sync/images', { id, data: r.data.toString('base64') }).catch((e) => console.error('Fotoğraf gönderilemedi:', e.message));
  }
  const { orders, commands } = await call('/api/sync/inbox');
  const commandResults = [];
  for (const o of orders) await saveIncoming(db, { ...o.payload, id: o.id, source: o.source, external_ref: o.external_ref });
  for (const c of commands) {
    const error = await runCommand(db, c).then(() => null, (e) => e.message);
    commandResults.push({ id: c.id, error });
  }
  const done = (await db.query(`select i.id, i.status, i.reason, i.missing, o.order_no::int from incoming_orders i left join orders o on o.id = i.order_id
    where i.status <> 'pending' and not i.reported and i.source <> 'kiosk' limit 200`)).rows;
  if (orders.length || commands.length || done.length) {
    await call('/api/sync/inbox/ack', { pulled: orders.map((o) => o.id), statuses: done, commands: commandResults });
    await db.query('update incoming_orders set reported = true where id = any($1::uuid[])', [done.map((d) => d.id)]);
  }
  return { orders: orders.length, commands: commands.length, reported: done.length };
}
