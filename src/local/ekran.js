// Giriş istemeyen salon ekranları: /ekran/ (sipariş numaraları ve menü). Kişisel bilgi veya tutar göstermez.
import { HttpError } from '../shared/util.js';
import { getSettings } from './lib.js';

export function mountDisplay(app, db) {
  const on = async (req, res, next) => { req.settings = await getSettings(db); if (!req.settings.display_enabled) throw new HttpError(404, 'Salon ekranları kapalı (Ayarlar > Servis)'); next(); };
  app.get('/api/display/orders', on, async (req, res) => {
    // Hazır olan numara 20 dakika ekranda kalır.
    const { rows } = await db.query(`select o.order_no::int no, bool_and(i.kitchen_status = 'ready') ready, max(i.ready_at) ready_at from orders o join order_items i on i.order_id = o.id and i.status in ('active', 'comp') and i.kitchen_status <> 'new'
      where o.type = 'takeaway' and o.status in ('open', 'paid') and o.opened_at > now() - interval '6 hours' group by o.id
      having not bool_and(i.kitchen_status = 'ready') or max(i.ready_at) > now() - interval '20 minutes' order by o.order_no`);
    res.json({ name: req.settings.restaurant_name, preparing: rows.filter((r) => !r.ready).map((r) => r.no), ready: rows.filter((r) => r.ready).sort((a, b) => b.ready_at - a.ready_at).map((r) => r.no) });
  });
  app.get('/api/display/menu', on, async (req, res) => {
    const [categories, products] = await Promise.all([db.query('select id, name from categories order by sort, name'),
      db.query(`select id, category_id, name, description, price, unit, sold_out, (select hash from product_images where product_id = products.id) image from products where active and channel <> 'takeaway' order by name`)]);
    res.json({ name: req.settings.restaurant_name, categories: categories.rows, products: products.rows });
  });
}
