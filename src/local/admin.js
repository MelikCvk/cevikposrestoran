import { settingChanges, roleChanges } from './gunluk.js';
import { CLOSABLE } from './public/moduller.js';
import { parseImage } from '../shared/image.js';
import { isAbsolute } from 'node:path';
import { HttpError, withTx } from '../shared/util.js';
import { MAX_KURUS, uuid, optUuid, int, text, audit, getSettings, DEFAULT_SETTINGS } from './lib.js';
import { cleanAllergens } from '../shared/marka/alerjen.js';
import { PERMISSIONS, need, ownerOnly, hashPin } from './auth.js';
import { queuePrint } from './printing.js';

const backupDir = (v) => { const s = text(v, 200, 'yedek klasörü', false); if (s && !isAbsolute(s)) throw new HttpError(400, 'İkinci yedek klasörü D:\\\\Yedek gibi tam yol olmalı'); return s; };
// Stok çarpanı: bir buçuk porsiyon reçetenin 1,5 katını düşer.
const factor = (v) => { if (typeof v !== 'number' || !(v > 0 && v <= 20)) throw new HttpError(400, 'Geçersiz porsiyon çarpanı'); return v; };
function parseOptions(groups) {
  if (!Array.isArray(groups) || groups.length > 10) throw new HttpError(400, 'Geçersiz seçenekler');
  return groups.map((g) => {
    if (!Array.isArray(g?.choices) || !g.choices.length || g.choices.length > 30) throw new HttpError(400, 'Her seçenek grubunda en az bir seçenek olmalı');
    // count: zorunlu grupta tam bu kadar, isteğe bağlı grupta en çok bu kadar seçilir. product_id: kombo parçası, kendi reçetesiyle stoktan düşer.
    const count = g.multi === true && g.count ? int(g.count, 1, g.choices.length, 'seçim adedi') : null;
    return {
      name: text(g.name, 40, 'seçenek grubu adı'), required: g.required === true, multi: g.multi === true, ...(count && { count }),
      choices: g.choices.map((c) => ({ name: text(c?.name, 80, 'seçenek adı'), price: int(c.price, 0, 10_000_000, 'seçenek fiyatı'),
        ...(c.product_id && { product_id: uuid(c.product_id) }), ...(c.factor != null && c.factor !== 1 && { factor: factor(c.factor) }) })),
    };
  });
}
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const uniqueName = (message) => (err) => { throw err.code === '23505' ? new HttpError(409, message) : err; };
const mustExist = (r, what) => { if (!r.rows[0]) throw new HttpError(404, `${what} bulunamadı`); return r.rows[0]; };

export function mountAdmin(app, db) {
  // Menü --------------------------------------------------------------------
  let top = { at: 0, ids: [] }; // yeterli satış olunca 10 dakikada bir hesaplanır
  const popular = async () => {
    if (top.ids.length < 4 || Date.now() - top.at > 600_000) top = { at: Date.now(), ids: (await db.query(`select i.product_id id from order_items i join orders o on o.id = i.order_id
      where o.opened_at > now() - interval '30 days' and i.status = 'active' group by 1 order by sum(i.qty) desc, 1 limit 24`)).rows.map((r) => r.id) };
    return top.ids;
  };
  app.get('/api/menu', async (req, res) => {
    const [categories, products] = await Promise.all([
      db.query('select id, name, name_en, printer_id, course from categories order by sort, name'),
      db.query('select id, category_id, name, price, vat_rate, active, options, sold_out, name_en, description, description_en, barcode, unit, channel, takeaway_price, takeaway_vat_rate, half_price, contents, allergens, kcal, remaining, (select hash from product_images where product_id = products.id) image from products order by name'),
    ]);
    res.json({ categories: categories.rows, products: products.rows, top: await popular() });
  });
  const printerExists = async (id) => { if (id && !(await db.query('select 1 from printers where id = $1', [id])).rowCount) throw new HttpError(400, 'Yazıcı bulunamadı'); return id; };
  app.post('/api/categories', need('menu'), async (req, res) => {
    res.status(201).json((await db.query(
      'insert into categories(name, printer_id, name_en, course, sort) values ($1, $2, $3, $4, (select coalesce(max(sort), 0) + 1 from categories)) returning id',
      [text(req.body?.name, 60, 'kategori adı'), await printerExists(optUuid(req.body.printer_id)), text(req.body.name_en, 60, 'İngilizce ad', false), int(req.body.course ?? 1, 1, 5, 'servis sırası')])).rows[0]);
  });
  app.put('/api/categories/:id', need('menu'), async (req, res) => {
    res.json(mustExist(await db.query('update categories set name = $2, printer_id = $3, name_en = $4, course = $5 where id = $1 returning id',
      [uuid(req.params.id), text(req.body?.name, 60, 'kategori adı'), await printerExists(optUuid(req.body.printer_id)), text(req.body.name_en, 60, 'İngilizce ad', false), int(req.body.course ?? 1, 1, 5, 'servis sırası')]), 'Kategori'));
  });
  const saveProduct = async (req, id) => {
    const b = req.body ?? {};
    const f = [uuid(b.category_id), text(b.name, 80, 'ürün adı'), int(b.price, 0, 10_000_000, 'fiyat'), int(b.vat_rate, 0, 100, 'KDV oranı'),
      b.active !== false, JSON.stringify(parseOptions(b.options ?? [])), text(b.name_en, 80, 'İngilizce ad', false), text(b.description, 300, 'açıklama', false), text(b.description_en, 300, 'İngilizce açıklama', false),
      text(b.barcode, 30, 'barkod', false) || null, b.unit === 'kg' ? 'kg' : 'adet', ['table', 'takeaway'].includes(b.channel) ? b.channel : 'all', b.takeaway_price == null ? null : int(b.takeaway_price, 0, 10_000_000, 'paket fiyatı'),
      b.half_price == null || b.unit === 'kg' ? null : int(b.half_price, 0, 10_000_000, 'yarım porsiyon fiyatı'), text(b.contents, 1000, 'içindekiler', false), b.allergens == null ? null : JSON.stringify(cleanAllergens(b.allergens) ?? []), b.kcal == null ? null : int(b.kcal, 0, 20_000, 'kalori'), b.takeaway_vat_rate == null ? null : int(b.takeaway_vat_rate, 0, 100, 'paket KDV oranı')];
    for (const x of JSON.parse(f[5]).flatMap((g) => g.choices)) {
      if (!x.product_id) continue;
      if (x.product_id === id) throw new HttpError(400, 'Ürün kendi menüsünün parçası olamaz');
      if (!(await db.query('select 1 from products where id = $1', [x.product_id])).rowCount) throw new HttpError(400, `Menü parçası bulunamadı: ${x.name}`);
    }
    if (!(await db.query('select 1 from categories where id = $1', [f[0]])).rowCount) throw new HttpError(400, 'Kategori bulunamadı');
    return withTx(db, async (c) => {
      if (!id) return (await c.query('insert into products(category_id, name, price, vat_rate, active, options, name_en, description, description_en, barcode, unit, channel, takeaway_price, half_price, contents, allergens, kcal, takeaway_vat_rate) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) returning *', f)).rows[0];
      const old = mustExist(await c.query('select price from products where id = $1 for update', [id]), 'Ürün');
      if (old.price !== f[2]) await audit(c, req, 'price_change', null, { product: f[1], from: old.price, to: f[2] });
      return (await c.query('update products set category_id = $1, name = $2, price = $3, vat_rate = $4, active = $5, options = $6, name_en = $7, description = $8, description_en = $9, barcode = $10, unit = $11, channel = $12, takeaway_price = $13, half_price = $14, contents = $15, allergens = $16, kcal = $17, takeaway_vat_rate = $18 where id = $19 returning *', [...f, id])).rows[0];
    }).catch(uniqueName('Bu barkod başka bir üründe kayıtlı'));
  };
  app.post('/api/products', need('menu'), async (req, res) => res.status(201).json(await saveProduct(req)));
  app.put('/api/products/:id', need('menu'), async (req, res) => res.json(await saveProduct(req, uuid(req.params.id))));

  app.put('/api/products/:id/image', need('menu'), async (req, res) => {
    const id = uuid(req.params.id);
    if (!(await db.query('select 1 from products where id = $1', [id])).rowCount) throw new HttpError(404, 'Ürün bulunamadı');
    if (req.body?.data === null) await db.query('delete from product_images where product_id = $1', [id]);
    else { const { data, hash } = parseImage(req.body?.data); await db.query('insert into product_images values ($1, $2, $3) on conflict (product_id) do update set hash = excluded.hash, data = excluded.data', [id, hash, data]); }
    res.json({ ok: true });
  });
  app.post('/api/products/:id/sold-out', need('order'), async (req, res) => res.json(mustExist(
    await db.query('update products set sold_out = $2, remaining = null where id = $1 returning id', [uuid(req.params.id), req.body?.sold_out === true]), 'Ürün')));

  // Geri sayım: kalan porsiyon satıldıkça azalır, bitince ürün tükendi olur. null kapatır.
  app.post('/api/products/:id/remaining', need('order'), async (req, res) => {
    const n = req.body?.remaining == null ? null : int(req.body.remaining, 0, 100_000, 'kalan porsiyon');
    res.json(mustExist(await db.query('update products set remaining = $2::int, sold_out = coalesce($2::int = 0, false) where id = $1 returning id', [uuid(req.params.id), n]), 'Ürün'));
  });

  // Masalar -------------------------------------------------------------------
  app.post('/api/dining-tables', need('tables'), async (req, res) => {
    const area = text(req.body?.area, 40, 'salon adı');
    const count = int(req.body.count, 1, 100, 'masa sayısı');
    // Salondaki en büyük masa numarasından devam eder.
    await db.query(
      `insert into dining_tables(area, name, sort)
       select $1, (n.last + g)::text, s.last + g from generate_series(1, $2::int) g,
         (select coalesce(max(case when name ~ '^[0-9]{1,6}$' then name::int end), 0) last from dining_tables where area = $1 and active) n,
         (select coalesce(max(sort), 0) last from dining_tables) s`, [area, count]);
    res.status(201).json({ ok: true });
  });
  app.put('/api/dining-tables/:id', need('tables'), async (req, res) => {
    const id = uuid(req.params.id);
    const area = text(req.body?.area, 40, 'salon adı');
    const name = text(req.body.name, 20, 'masa adı');
    const active = req.body.active !== false;
    await withTx(db, async (c) => {
      mustExist(await c.query('select id from dining_tables where id = $1 for update', [id]), 'Masa');
      if (!active && (await c.query(`select 1 from orders where table_id = $1 and status = 'open'`, [id])).rowCount) throw new HttpError(409, 'Masada açık adisyon var');
      await c.query('update dining_tables set area = $2, name = $3, active = $4 where id = $1', [id, area, name, active]);
    });
    res.json({ ok: true });
  });

  // Personel, rol ve ayarlar (yalnızca sahip) -----------------------------------
  app.get('/api/admin', ownerOnly, async (req, res) => {
    const [users, roles, printers, settings] = await Promise.all([
      db.query('select id, name, role_id, active, is_courier from users order by active desc, name'),
      db.query('select id, name, is_owner, permissions, discount_limit from roles order by is_owner desc, name'),
      db.query('select id, name, host, port, width, active, per_item from printers order by name'), getSettings(db),
    ]);
    res.json({ users: users.rows, roles: roles.rows, printers: printers.rows, settings, permissions: PERMISSIONS });
  });
  const saveUser = async (req, id) => {
    const b = req.body ?? {};
    const name = text(b.name, 60, 'ad');
    const roleId = uuid(b.role_id);
    const active = b.active !== false;
    const courier = b.is_courier === true;
    const hash = b.pin || !id ? await hashPin(b.pin) : null;
    return withTx(db, async (c) => {
      await c.query('select pg_advisory_xact_lock(727402)');
      const role = mustExist(await c.query('select id, name from roles where id = $1', [roleId]), 'Rol');
      const old = id ? (await c.query('select u.name, u.active, r.name role from users u join roles r on r.id = u.role_id where u.id = $1', [id])).rows[0] : null;
      const user = id
        ? mustExist(await c.query('update users set name = $2, role_id = $3, active = $4, is_courier = $5 where id = $1 returning id', [id, name, roleId, active, courier]), 'Personel')
        : (await c.query('insert into users(name, role_id, active, is_courier) values ($1, $2, $3, $4) returning id', [name, roleId, active, courier])).rows[0];
      if (!(await c.query('select 1 from users u join roles r on r.id = u.role_id where u.active and r.is_owner')).rowCount) {
        throw new HttpError(409, 'En az bir aktif işletme sahibi kalmalı');
      }
      if (hash) {
        await c.query(`insert into user_credentials(user_id, pin_hash) values ($1, $2)
          on conflict (user_id) do update set pin_hash = excluded.pin_hash, failed_count = 0, locked_until = null`, [user.id, hash]);
      }
      // PIN değişen veya pasifleşen kişinin açık oturumları kapanır (kendi oturumu hariç).
      if (id !== req.user.id && (hash || !active)) await c.query('delete from sessions where user_id = $1', [user.id]);
      await audit(c, req, 'staff_save', null, { name, active, pin_changed: !!hash, changes: old ? [old.name !== name && `Ad: ${old.name} → ${name}`, old.role !== role.name && `Rol: ${old.role} → ${role.name}`, old.active !== active && (active ? 'Girişi açıldı' : 'Girişi kapatıldı'), hash && 'PIN değişti'].filter(Boolean).join(', ') || 'Değişiklik yok' : `Yeni kullanıcı, ${role.name}` });
      return user;
    }).catch(uniqueName('Bu isimde aktif bir personel var'));
  };
  app.post('/api/users', ownerOnly, async (req, res) => res.status(201).json(await saveUser(req)));
  app.put('/api/users/:id', ownerOnly, async (req, res) => res.json(await saveUser(req, uuid(req.params.id))));

  const saveRole = async (req, id) => {
    const name = text(req.body?.name, 40, 'rol adı');
    const limit = int(req.body.discount_limit, 0, 100, 'indirim sınırı');
    const permissions = {};
    for (const [key, p] of Object.entries(PERMISSIONS)) {
      const v = req.body.permissions?.[key] ?? 'deny';
      if (!['allow', 'deny', ...(p.approvable ? ['approve'] : [])].includes(v)) throw new HttpError(400, `Geçersiz yetki: ${p.label}`);
      permissions[key] = v;
    }
    return withTx(db, async (c) => {
      const f = [name, JSON.stringify(permissions), limit]; const old = id ? (await c.query('select name, permissions, discount_limit from roles where id = $1 for update', [id])).rows[0] : null;
      const r = id
        ? await c.query('update roles set name = $1, permissions = $2, discount_limit = $3 where id = $4 and not is_owner returning id', [...f, id])
        : await c.query('insert into roles(name, permissions, discount_limit) values ($1, $2, $3) returning id', f);
      if (!r.rows[0]) throw new HttpError(409, 'İşletme sahibi rolü değiştirilemez');
      await audit(c, req, 'role_save', null, { name, permissions, discount_limit: limit, changes: old ? roleChanges(old, { name, permissions, discount_limit: limit }) : 'Yeni rol' });
      return r.rows[0];
    }).catch(uniqueName('Bu isimde bir rol var'));
  };
  app.post('/api/roles', ownerOnly, async (req, res) => res.status(201).json(await saveRole(req)));
  app.put('/api/roles/:id', ownerOnly, async (req, res) => res.json(await saveRole(req, uuid(req.params.id))));

  // Açık işi olan modül kapatılamaz; kapatınca kayıtlar silinmez.
  const checkModules = async (next) => {
    const old = (await getSettings(db)).modules_off; const closing = (k) => next.modules_off.includes(k) && !old.includes(k);
    if (next.modules_off.includes('reservations')) next.online_reservations = false;
    if (next.modules_off.includes('delivery') && next.web_ordering) throw new HttpError(409, 'Web siparişi paket de alır. Paket Servis’i kapatmak için önce QR ve Online ekranından web siparişini kapatın');
    if (closing('delivery') && (await db.query(`select 1 from orders where type = 'delivery' and status = 'open' limit 1`)).rowCount) throw new HttpError(409, 'Açık paket siparişi var. Önce onları kapatın');
    if (closing('reservations') && (await db.query(`select 1 from reservations where status in ('requested', 'booked') and at > now() - interval '3 hours' limit 1`)).rowCount) throw new HttpError(409, 'Bekleyen rezervasyon var. Önce onları sonuçlandırın');
  };
  app.get('/api/settings', async (req, res) => res.json(await getSettings(db)));
  app.put('/api/settings', ownerOnly, async (req, res) => {
    const b = { ...(await getSettings(db)), ...req.body };
    if (!Array.isArray(b.void_reasons) || !b.void_reasons.length || b.void_reasons.length > 12) throw new HttpError(400, 'En az bir iptal sebebi girin');
    const next = {
      restaurant_name: text(b.restaurant_name, 80, 'restoran adı'),
      receipt_footer: text(b.receipt_footer, 120, 'fiş alt yazısı', false),
      auto_lock_minutes: int(b.auto_lock_minutes, 0, 240, 'otomatik kilit süresi'),
      require_shift: b.require_shift === true, office_lock: b.office_lock !== false,
      void_reasons: b.void_reasons.map((r) => text(r, 60, 'iptal sebebi')),
      kitchen_printer_id: await printerExists(optUuid(b.kitchen_printer_id)),
      receipt_printer_id: await printerExists(optUuid(b.receipt_printer_id)),
      drawer_printer_id: await printerExists(optUuid(b.drawer_printer_id)),
      loyalty_percent: int(b.loyalty_percent, 0, 50, 'puan oranı'),
      meal_cards: Array.isArray(b.meal_cards) ? b.meal_cards.slice(0, 20).map((m) => text(m, 30, 'yemek kartı')) : [],
      caller_device: b.caller_device === 'cidshow' ? 'cidshow' : '',
      fiscal_device: ['', 'token', 'deneme'].includes(b.fiscal_device) ? b.fiscal_device : '',
      fiscal_sections: Object.fromEntries(Object.entries(b.fiscal_sections ?? {}).filter(([r, n]) => /^\d{1,2}$/.test(r) && Number.isInteger(n) && n > 0 && n < 1000)),
      invoice_limit: int(b.invoice_limit, 0, MAX_KURUS, 'fatura sınırı'),
      account_codes: Object.fromEntries(Object.entries({ ...DEFAULT_SETTINGS.account_codes, ...b.account_codes }).filter(([k]) => /^(sale|vat)_\d{1,2}$/.test(k) || k in DEFAULT_SETTINGS.account_codes).map(([k, v]) => [k, text(v, 30, 'hesap kodu')])),
      fiscal_tracking: b.fiscal_tracking !== false, privacy_text: text(b.privacy_text, 5000, 'aydınlatma metni', false),
      backup_dir2: backupDir(b.backup_dir2),
      central_manage: b.central_manage === true, crm_central: b.crm_central !== false,
      modules_off: CLOSABLE.filter((k) => Array.isArray(b.modules_off) && b.modules_off.includes(k)),
      kiosk_enabled: b.kiosk_enabled === true, qr_ordering: b.qr_ordering === true, web_ordering: b.web_ordering === true, web_schedule: b.web_schedule === true, schedule_lead_minutes: int(b.schedule_lead_minutes, 5, 240, 'hazırlık süresi'),
      ask_guests: b.ask_guests === true, quick_pay: b.quick_pay === true, quick_notes: Array.isArray(b.quick_notes) ? [...new Set(b.quick_notes.slice(0, 20).map((x) => text(x, 30, 'hazır not')))] : [], serve_tracking: b.serve_tracking === true, display_enabled: b.display_enabled === true,
      counter_start: b.counter_start === true, suggest_category_ids: list(b.suggest_category_ids, 10).map(uuid),
      display_menus: list(b.display_menus, 30).map((m) => {
        const hour = (v) => { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v ?? '')) throw new HttpError(400, 'Saati 08:00 gibi yazın'); return v; }; const days = [...new Set(list(m?.days, 7).map((d) => int(d, 1, 7, 'gün')))].sort();
        const ids = list(m.category_ids, 60).map(uuid); if (!days.length || !ids.length) throw new HttpError(400, 'Gün ve kategori seçin'); return { name: text(m.name, 40, 'ad'), screen: int(m.screen, 1, 6, 'ekran'), days, start: hour(m.start), end: hour(m.end), category_ids: ids };
      }),
      online_reservations: b.online_reservations === true, receipt_survey: b.receipt_survey === true,
      cancel_printer_id: await printerExists(optUuid(b.cancel_printer_id)),
      auto_delivered_minutes: int(b.auto_delivered_minutes, 0, 600, 'otomatik teslim süresi'),
      scale_prefix: /^2\d$/.test(b.scale_prefix) ? b.scale_prefix : DEFAULT_SETTINGS.scale_prefix,
      currencies: list(b.currencies, 6).map((x) => { if (!/^[A-Z]{3}$/.test(x?.code ?? '') || x.code === 'TRY') throw new HttpError(400, 'Döviz kodu EUR gibi üç harf olmalı'); return { code: x.code, rate: int(x.rate, 1, 10_000_000, 'kur') }; }),
      loyalty_tiers: list(b.loyalty_tiers, 6).map((x) => ({ name: text(x?.name, 30, 'seviye adı'), min: int(x.min, 0, 2_000_000_000, 'seviye sınırı'), percent: int(x.percent, 0, 50, 'puan oranı') })).sort((x, y) => x.min - y.min),
      exempt_sales: b.exempt_sales === true, staff_meal: int(b.staff_meal, 0, 10_000_000, 'personel yemeği'),
      stamp_every: int(b.stamp_every, 0, 100, 'damga sayısı'), stamp_category_id: optUuid(b.stamp_category_id),
    };
    await checkModules(next);
    await withTx(db, async (c) => {
      const old = await getSettings(c);
      for (const key of Object.keys(DEFAULT_SETTINGS)) {
        await c.query('insert into settings values ($1, $2) on conflict (key) do update set value = excluded.value', [key, JSON.stringify(next[key])]);
      }
      if (next.crm_central && !old.crm_central) await c.query('update orders set id = id where customer_id is not null'); // kapalıyken müşterisiz giden adisyonlar yeniden gider
      await audit(c, req, 'settings_save', null, { changes: settingChanges(old, next) });
    });
    res.json(next);
  });

  // Yazıcılar -------------------------------------------------------------------
  const printerFields = (b = {}) => {
    const host = text(b.host, 100, 'yazıcı adresi');
    if (!/^[A-Za-z0-9.-]+$/.test(host)) throw new HttpError(400, 'Yazıcı adresi 192.168.1.50 gibi olmalı');
    if (![32, 42, 48].includes(b.width)) throw new HttpError(400, 'Geçersiz kağıt genişliği');
    return [text(b.name, 40, 'yazıcı adı'), host, int(b.port, 1, 65535, 'port'), b.width, b.active !== false, b.per_item === true];
  };
  app.post('/api/printers', ownerOnly, async (req, res) => res.status(201).json((await db.query(
    'insert into printers(name, host, port, width, active, per_item) values ($1, $2, $3, $4, $5, $6) returning id', printerFields(req.body))).rows[0]));
  app.put('/api/printers/:id', ownerOnly, async (req, res) => res.json(mustExist(await db.query(
    'update printers set name = $1, host = $2, port = $3, width = $4, active = $5, per_item = $6 where id = $7 returning id', [...printerFields(req.body), uuid(req.params.id)]), 'Yazıcı')));
  app.post('/api/printers/:id/test', ownerOnly, async (req, res) => {
    const p = mustExist(await db.query('select * from printers where id = $1', [uuid(req.params.id)]), 'Yazıcı');
    await queuePrint(db, p.id, 'Deneme fişi', [{ t: 'DENEME', big: true, center: true }, { t: p.name, center: true }, { hr: true }, { t: 'ığüşöç İĞÜŞÖÇ', r: '12,50 TL' }]);
    res.json({ ok: true });
  });
  app.post('/api/print-jobs/retry', async (req, res) => {
    await db.query(`update print_jobs set status = 'pending', created_at = now(), next_try_at = now() where status = 'failed'`);
    res.json({ ok: true });
  });
  app.post('/api/print-jobs/dismiss', async (req, res) => {
    await db.query(`update print_jobs set status = 'done' where status = 'failed'`);
    res.json({ ok: true });
  });
}
