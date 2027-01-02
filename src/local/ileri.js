// İleri saatli web siparişi: onaylanınca bekler, saatine hazırlık süresi kala kendiliğinden adisyona ve mutfağa düşer.
import { withTx } from '../shared/util.js';
import { audit, getSettings } from './lib.js';
import { acceptIncoming } from './orders.js';

// Saati henüz gelmediyse siparişi beklemeye alır; sırası geldiyse null döner ve normal onay sürer.
export const planIncoming = (db, id, user) => withTx(db, async (c) => {
  const { schedule_lead_minutes: lead } = await getSettings(c);
  const r = (await c.query(`update incoming_orders set status = 'planned', planned_by = $2, reason = null where id = $1 and status = 'pending' and due_at > now() + make_interval(mins => $3) returning due_at, total, source`, [id, user.id, lead])).rows[0];
  if (r) await audit(c, { user }, 'incoming_plan', null, { name: r.source, amount: r.total, reason: new Date(r.due_at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }) });
  return r ? { planned: true, due_at: r.due_at } : null;
});

export async function runPlanned(db) {
  const { schedule_lead_minutes: lead } = await getSettings(db);
  const { rows } = await db.query(`select i.id, u.id user_id, u.name from incoming_orders i join users u on u.id = i.planned_by where i.status = 'planned' and i.due_at <= now() + make_interval(mins => $1) order by i.due_at`, [lead]);
  for (const r of rows) {
    await acceptIncoming(db, r.id, { id: r.user_id, name: r.name }).catch(async (e) => {
      // Ürün bu arada tükendiyse sipariş kaybolmaz: kutuya sebebiyle geri döner, personel müşteriyi arar.
      await db.query(`update incoming_orders set status = 'pending', reason = $2 where id = $1 and status = 'planned'`, [r.id, String(e.message).slice(0, 200)]);
    });
  }
  return rows.length;
}
export function plannedLoop(db) {
  const run = () => runPlanned(db).catch((e) => console.error('İleri saatli sipariş:', e.message));
  run(); setInterval(run, 20_000);
}
