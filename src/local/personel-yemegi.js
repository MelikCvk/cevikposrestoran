// Personel yemeği hakkı: günlük tutara kadar adisyona indirim yazılır, üstü normal ödenir.
import { HttpError, withTx, BUSINESS_DAY_SQL } from '../shared/util.js';
import { optUuid, uuid, audit, getSettings } from './lib.js';
import { authorize, need } from './auth.js';
import { lockOpenOrder, orderView, totals } from './orders.js';

const USED = `(select coalesce(sum(o.discount_amount), 0)::int from staff_meals m join orders o on o.id = m.order_id where m.user_id = u.id and o.status in ('paid', 'refunded') and o.business_day = ${BUSINESS_DAY_SQL})`;
export const clearMeal = (c, orderId) => c.query('delete from staff_meals where order_id = $1', [orderId]);

export function mountStaffMeals(app, db) {
  app.get('/api/staff-meals', need('comp'), async (req, res) => {
    const limit = (await getSettings(db)).staff_meal;
    res.json((await db.query(`select u.id, u.name, greatest(0, $1::int - ${USED})::int remaining from users u where u.active order by u.name`, [limit])).rows);
  });
  // user_id boşsa kaldırır. Aynı kişinin aynı anda tek açık personel yemeği olur; hak iki adisyonda birden harcanamaz.
  app.post('/api/orders/:id/staff-meal', async (req, res) => {
    const id = uuid(req.params.id); const userId = optUuid(req.body?.user_id); const who = await authorize(db, req, 'comp');
    res.json(await withTx(db, async (c) => {
      const order = await lockOpenOrder(c, id); const limit = (await getSettings(c)).staff_meal; const old = (await c.query('select user_id from staff_meals where order_id = $1', [id])).rows[0];
      if (userId && !limit) throw new HttpError(409, 'Personel yemeği kapalı. Ayarlar > Servis bölümünden günlük tutarı yazın'); if (order.discount_kind && !old) throw new HttpError(409, 'Önce adisyondaki indirimi kaldırın'); if (!userId && !old) return orderView(c, id);
      if ((await totals(c, id)).paid) throw new HttpError(409, 'Ödeme alınmış adisyonda personel yemeği değiştirilemez');
      await clearMeal(c, id); await c.query('update orders set discount_kind = null, discount_value = 0, discount_reason = null where id = $1', [id]); let amount = 0; let name = null;
      if (userId) {
        const u = (await c.query('select id, name from users where id = $1 and active for update', [userId])).rows[0]; if (!u) throw new HttpError(404, 'Personel bulunamadı'); name = u.name;
        const other = (await c.query(`select o.table_name from staff_meals m join orders o on o.id = m.order_id where m.user_id = $1 and o.status = 'open' limit 1`, [userId])).rows[0]; if (other) throw new HttpError(409, `${u.name} için açık bir personel yemeği var: ${other.table_name}`);
        const left = limit - (await c.query(`select ${USED} used from users u where u.id = $1`, [userId])).rows[0].used; if (left <= 0) throw new HttpError(409, `${u.name} bugünkü yemek hakkını kullandı`);
        await c.query('insert into staff_meals values ($1, $2)', [id, userId]); await c.query(`update orders set discount_kind = 'amount', discount_value = $2, discount_reason = $3, voucher_id = null where id = $1`, [id, left, `Personel yemeği: ${u.name}`.slice(0, 200)]);
        amount = (await totals(c, id)).discount;
      }
      await audit(c, who, 'staff_meal', id, { table: order.table_name, name: name ?? 'Kaldırıldı', amount });
      return orderView(c, id);
    }));
  });
}
