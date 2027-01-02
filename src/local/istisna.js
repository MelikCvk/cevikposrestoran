// KDV istisnalı (diplomatik) satış: ürünler KDV'siz fiyata çevrilir, istisna kaldırılınca eski hâline döner.
import { HttpError, withTx } from '../shared/util.js';
import { MAX_KURUS, uuid, text, audit, getSettings } from './lib.js';
import { authorize } from './auth.js';
import { lockOpenOrder, orderView, totals } from './orders.js';

// İstisna ürünler tamamlanınca, ödemeden hemen önce uygulanır; sonra satır değişirse fiyatlar karışır.
export async function assertTaxed(c, ...ids) {
  if ((await c.query('select 1 from tax_exempt t join orders o on o.id = t.order_id where t.order_id = any($1::uuid[]) and o.status = $2 limit 1', [ids, 'open'])).rowCount) throw new HttpError(409, 'Adisyonda KDV istisnası var. Ürünleri değiştirmek için önce istisnayı kaldırın');
}

export function mountExempt(app, db) {
  app.post('/api/orders/:id/exempt', async (req, res) => {
    const id = uuid(req.params.id); const on = req.body?.on !== false; const name = on && text(req.body?.name, 120, 'ad veya temsilcilik'); const doc = on && text(req.body.doc_no, 60, 'belge no');
    const who = await authorize(db, req, 'price');
    res.json(await withTx(db, async (c) => {
      const order = await lockOpenOrder(c, id); const old = (await c.query('select * from tax_exempt where order_id = $1', [id])).rows[0];
      if (on && !(await getSettings(c)).exempt_sales) throw new HttpError(409, 'KDV istisnalı satış kapalı. Ayarlar > Servis bölümünden açın'); if (on && old) throw new HttpError(409, 'Bu adisyonda istisna zaten uygulanmış'); if (!on && !old) return orderView(c, id);
      if ((await c.query('select 1 from payments where order_id = $1 limit 1', [id])).rowCount) throw new HttpError(409, 'Ödeme alınmış adisyonda KDV istisnası değiştirilemez');
      if (on) {
        const items = (await c.query(`select id, unit_price, vat_rate, qty, status from order_items where order_id = $1 and status <> 'void' and vat_rate > 0 for update`, [id])).rows; if (!items.some((i) => i.status === 'active')) throw new HttpError(409, "Adisyonda KDV'li ürün yok");
        const net = (i) => Math.round((i.unit_price * 100) / (100 + i.vat_rate)); const vat = items.filter((i) => i.status === 'active').reduce((a, i) => a + (i.unit_price - net(i)) * i.qty, 0);
        for (const i of items) await c.query('update order_items set unit_price = $2, vat_rate = 0 where id = $1', [i.id, net(i)]);
        await c.query('insert into tax_exempt(order_id, name, doc_no, saved, vat, user_id) values ($1, $2, $3, $4, $5, $6)', [id, name, doc, JSON.stringify(Object.fromEntries(items.map((i) => [i.id, [i.unit_price, i.vat_rate]]))), vat, who.user.id]);
      } else {
        for (const [item, [price, rate]] of Object.entries(old.saved)) await c.query('update order_items set unit_price = $2, vat_rate = $3 where id = $1 and order_id = $4', [item, price, rate, id]);
        await c.query('delete from tax_exempt where order_id = $1', [id]); if ((await totals(c, id)).subtotal > MAX_KURUS) throw new HttpError(400, 'Adisyon tutarı çok yüksek');
      }
      await audit(c, who, 'vat_exempt', id, { table: order.table_name, reason: on ? 'Uygulandı' : 'Kaldırıldı', amount: (await totals(c, id)).total });
      return orderView(c, id);
    }));
  });
}
