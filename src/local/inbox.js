import { campaignRule } from '../shared/kampanya.js';
import { createHash } from 'node:crypto';
import { moduleOpen } from './public/moduller.js';
import { withTx, BUSINESS_DAY_SQL } from '../shared/util.js';
import { activeDevices } from './cihaz.js';
import { centralClient, checkCentralUrl } from './sync.js';
import { getSettings } from './lib.js';
import { saveIncoming } from './extras.js';
import { pushOutgoing } from './merkez.js';
import { saveVouchers, pushBalances } from './sadakat.js';
import { REMOTE, applyRemote } from './uzaktan.js';
import { cleanAllergens } from '../shared/marka/alerjen.js';
import { pushStaff, addLeave } from './izin.js';
import { clockFromPhone } from './mesai.js';
import { addTask, finishFromCentral, pushTasks } from './gorev.js';
import { syncCustomers } from './crm.js';

const CENTRAL_USER = '00000000-0000-0000-0000-000000000000';

// Reçetedeki malzeme şubede yoksa açılır. Birimi farklıysa miktar yanlış düşeceği için gönderim bütünüyle geri alınır.
async function setRecipe(c, product, { name, recipe }) {
  await c.query('delete from recipe_items where product_id = $1', [product]);
  for (const i of recipe) {
    const own = (await c.query('select id, unit from ingredients where lower(name) = lower($1) order by active desc, id limit 1', [i.name])).rows[0] ?? (await c.query('insert into ingredients(name, unit) values ($1, $2) returning id, unit', [i.name, i.unit])).rows[0];
    if (own.unit !== i.unit) throw new Error(`${name}: ${i.name} birimi şubede ${own.unit}, merkezde ${i.unit}`);
    await c.query('insert into recipe_items(product_id, ingredient_id, qty) values ($1, $2, $3)', [product, own.id, i.qty]);
  }
}
// Şubenin reçeteleri değiştikçe merkeze gider: merkez, şablonu bu şubeden başlatabilsin.
async function pushRecipes(db, call, s) {
  const recipes = (await db.query(`select p.name product, json_agg(json_build_object('name', i.name, 'unit', i.unit, 'qty', r.qty::float) order by i.name) items from recipe_items r join products p on p.id = r.product_id join ingredients i on i.id = r.ingredient_id where p.active group by p.id order by p.name`)).rows;
  const hash = createHash('sha256').update(JSON.stringify(recipes)).digest('hex'); if (hash === s.recipes_sent || (!recipes.length && !s.recipes_sent)) return;
  await call('/api/sync/recipes', { recipes });
  await db.query(`insert into settings values ('recipes_sent', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify(hash)]);
}

// Merkezden gelen menü: adla eşleşen ürün güncellenir, olmayan eklenir. Şubede fazladan olan ürüne dokunulmaz.
const copyMenu = (db, { categories, prices, only_new: onlyNew, closed = [] }) => withTx(db, async (c) => {
  await c.query('lock table categories, products in share row exclusive mode');
  const later = [];
  for (const k of categories) {
    const cat = (await c.query('select id from categories where lower(name) = lower($1) limit 1', [k.name])).rows[0]
      ?? (await c.query('insert into categories(name, name_en, sort) values ($1, $2, (select coalesce(max(sort), 0) + 1 from categories)) returning id', [k.name, k.name_en ?? ''])).rows[0];
    for (const p of k.products) {
      // was: ürünün merkezdeki eski adları. Adı değişen ürün yeni ürün sanılmaz.
      let old; for (const name of [p.name, ...(p.was ?? [])]) old ??= (await c.query('select id, price from products where lower(name) = lower($1) order by active desc limit 1', [name])).rows[0];
      if (old && onlyNew) continue; // merkezden yeni ürün, şubedekinin üstüne yazmaz
      const f = [cat.id, p.name, old && !prices ? old.price : p.price, p.vat_rate, p.name_en ?? '', p.description ?? '', p.description_en ?? ''];
      const id = old ? (await c.query('update products set category_id = $1, name = $2, price = $3, vat_rate = $4, name_en = $5, description = $6, description_en = $7, active = true where id = $8 returning id', [...f, old.id])).rows[0].id
        : (await c.query('insert into products(category_id, name, price, vat_rate, name_en, description, description_en) values ($1, $2, $3, $4, $5, $6, $7) returning id', f)).rows[0].id;
      // Eski sürümdeki merkez bu alanları göndermez; o zaman şubedeki bilgi korunur.
      if (p.contents !== undefined) await c.query('update products set contents = $2, allergens = $3, kcal = $4, half_price = case when $5 then $6::int else half_price end where id = $1', [id, String(p.contents ?? '').slice(0, 1000), p.allergens ? JSON.stringify(cleanAllergens(p.allergens)) : null, p.kcal ?? null, !old || !!prices, p.half_price ?? null]);
      if (p.takeaway_vat_rate !== undefined) await c.query('update products set takeaway_vat_rate = $2 where id = $1', [id, p.takeaway_vat_rate]);
      if (Array.isArray(p.recipe)) await setRecipe(c, id, p);
      later.push([id, p.options ?? []]);
      if (old && prices && old.price !== p.price) await c.query(`insert into audit_log(business_day, user_id, user_name, action, detail) values (${BUSINESS_DAY_SQL}, $1, 'Merkez', 'price_change', $2)`, [CENTRAL_USER, JSON.stringify({ product: p.name, from: old.price, to: p.price })]);
    }
  }
  // Kombo parçaları şubedeki ürün numarasına adla bağlanır.
  const ids = new Map((await c.query('select id, name from products order by active')).rows.map((p) => [p.name.toLocaleLowerCase('tr'), p.id]));
  for (const [id, options] of later) {
    const own = options.map((g) => ({ ...g, choices: g.choices.map(({ part, product_id: _, ...x }) => { const pid = part && ids.get(part.toLocaleLowerCase('tr')); return pid ? { ...x, product_id: pid } : x; }) }));
    await c.query('update products set options = $2 where id = $1', [id, JSON.stringify(own)]);
  }
  // Merkezde satıştan kaldırılan ürün şubede de kapanır; silinmez.
  if (closed.length) await c.query('update products set active = false where active and lower(name) = any(select lower(x) from unnest($1::text[]) x)', [closed]);
});

async function runCommand(db, { id, type, payload }) {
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
  if (type === 'reservation') {
    await db.query(`insert into reservations(id, name, phone, at, party, note, status, source) values ($1, $2, $3, $4, $5, $6, 'requested', 'web') on conflict (id) do nothing`,
      [id, payload.name, `0${payload.phone}`, payload.at, payload.party, payload.note ?? '']);
    return;
  }
  if (type === 'message') { await db.query('insert into messages(id, title, body) values ($1, $2, $3) on conflict (id) do nothing', [id, String(payload.title).slice(0, 200), String(payload.body ?? '').slice(0, 4000)]); return; }
  if (type === 'transfer') {
    await db.query(`insert into transfers(id, direction, kind, peer_id, peer_name, items, note, user_name) values ($1, 'in', $2, $3, $4, $5, $6, $7) on conflict (id) do nothing`,
      [payload.id, payload.kind, payload.from.id, payload.from.name, JSON.stringify(payload.items), payload.note ?? '', payload.user_name ?? '']);
    return;
  }
  if (type === 'transfer_result') { await db.query(`update transfers set status = $2, received = $3, done_at = now() where id = $1 and direction = 'out' and peer_id = $4`, [payload.id, payload.status, payload.received && JSON.stringify(payload.received), payload.from.id]); return; }
  // Aynı komut yeniden gelirse kuponlar ikinci kez açılmaz: kodu merkez belirler.
  if (type === 'voucher') { await withTx(db, (c) => saveVouchers(c, payload)).catch((e) => { if (e.code !== '23505') throw e; }); return; }
  if (type === 'campaign') {
    const rule = campaignRule(payload); const f = [payload.name, rule.percent, payload.days, payload.start_time, payload.end_time, payload.active !== false];
    await withTx(db, async (c) => {
      const cat = payload.category ? (await c.query('select id from categories where lower(name) = lower($1) limit 1', [payload.category])).rows[0]?.id : null;
      if (payload.category && !cat) throw new Error(`Kategori yok: ${payload.category}`);
      const find = async (name) => { if (!name) return null; const p = (await c.query('select id from products where lower(name) = lower($1) and active order by id limit 1', [name])).rows[0]; if (!p) throw new Error(`Ürün yok: ${name}`); return p.id; };
      const more = [cat, rule.kind, rule.buy_qty, rule.pay_qty, rule.gift_qty, await find(payload.product), rule.kind === 'gift' ? await find(payload.gift_product) : null];
      const r = await c.query('update campaigns set percent = $2, days = $3, start_time = $4, end_time = $5, active = $6, category_id = $7, kind = $8, buy_qty = $9, pay_qty = $10, gift_qty = $11, product_id = $12, gift_product_id = $13 where name = $1', [...f, ...more]);
      if (!r.rowCount) await c.query('insert into campaigns(name, percent, days, start_time, end_time, active, category_id, kind, buy_qty, pay_qty, gift_qty, product_id, gift_product_id) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)', [...f, ...more]);
    });
    return;
  }
  if (type === 'task') { if (!moduleOpen(await getSettings(db), 'staff')) throw new Error('Şubede Personel modülü kapalı'); await addTask(db, { ...payload, central: true }); return; }
  if (type === 'task_done') { await finishFromCentral(db, payload); return; }
  if (type === 'task_cancel') { await db.query(`delete from tasks where id = $1 and central and status = 'open'`, [payload.id]); return; }
  if (type === 'clock') { await clockFromPhone(db, payload); return; }
  if (type === 'leave_request') { await withTx(db, (c) => addLeave(c, payload)); return; }
  if (type === 'stock_items') {
    // Merkez boş bıraktıysa şubenin kendi kritik ve hedef seviyesi kalır.
    await withTx(db, async (c) => { for (const i of payload.items) {
      const own = (await c.query('select id, unit from ingredients where lower(name) = lower($1) order by active desc, id limit 1', [i.name])).rows[0];
      if (own && own.unit !== i.unit) throw new Error(`${i.name}: birimi şubede ${own.unit}, merkezde ${i.unit}`);
      if (own) await c.query('update ingredients set active = true, min_stock = coalesce($2, min_stock), target_stock = coalesce($3, target_stock), pack_qty = case when $4::numeric = 1 then pack_qty else $4 end where id = $1', [own.id, i.min_stock, i.target_stock, i.pack_qty]);
      else await c.query('insert into ingredients(name, unit, min_stock, target_stock, pack_qty) values ($1, $2, coalesce($3, 0), coalesce($4, 0), $5)', [i.name, i.unit, i.min_stock, i.target_stock, i.pack_qty]);
    } }); return;
  }
  if (type === 'menu_copy') { await copyMenu(db, payload); return; }
  if (REMOTE.includes(type)) { await applyRemote(db, type, payload); return; }
  if (type !== 'product_update') throw new Error('Bilinmeyen komut, şubeyi güncelleyin');
  await withTx(db, async (c) => {
    const p = (await c.query('select name, price from products where id = $1 for update', [payload.product_id])).rows[0];
    if (!p) throw new Error('Ürün bulunamadı');
    await c.query('update products set price = $2::int, active = $3, half_price = round(half_price::numeric * $2::int / nullif(price, 0))::int where id = $1', [payload.product_id, payload.price, payload.active]);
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
  const { slug, paid_until: paidUntil = null, missing_images: missing = [], peers, device_rights: rights, modules, closed_modules: closed, due } = await call('/api/sync/profile', { devices: (await activeDevices(db)).map(({ name, main, kind, last_seen_at }) => ({ name, main, kind, last_seen_at })), images, name: s.restaurant_name, qr_ordering: s.qr_ordering, online_reservations: s.online_reservations && moduleOpen(s, 'reservations'), web_ordering: s.web_ordering, web_schedule: s.web_schedule, suggest: s.suggest_category_ids, privacy_text: s.privacy_text });
  await db.query(`insert into settings values ('public_url', $1) on conflict (key) do update set value = excluded.value where settings.value <> excluded.value`,
    [JSON.stringify(`${checkCentralUrl(url)}/m/${slug}`)]);
  await db.query(`insert into settings values ('paid_until', $1) on conflict (key) do update set value = excluded.value where settings.value <> excluded.value`, [JSON.stringify(paidUntil)]);
  // Eski sürümdeki merkez bunları göndermez.
  if (rights !== undefined) for (const [k, v] of [['device_rights', rights], ['modules', modules ?? null], ['closed_modules', closed ?? []], ['license_due', due ?? null]]) await db.query(`insert into settings values ($1, $2) on conflict (key) do update set value = excluded.value where settings.value <> excluded.value`, [k, JSON.stringify(v)]);
  if (peers) await db.query(`insert into settings values ('peers', $1) on conflict (key) do update set value = excluded.value where settings.value <> excluded.value`, [JSON.stringify(peers)]);
  // Eski sürümdeki merkez bu uçları tanımaz; sipariş alımı aksamasın.
  if (peers) for (const push of [pushOutgoing, pushBalances, pushRecipes, pushStaff, pushTasks]) await push(db, call, s).catch((e) => console.error('Merkeze iletilemedi:', e.message));
  if (peers) await syncCustomers(db, call, await getSettings(db)).catch((e) => console.error('Müşteriler eşitlenemedi:', e.message));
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
  // Bekleyen ileri saatli sipariş merkezde onaylı görünür; adisyon açılınca numarası ayrıca gider.
  const done = (await db.query(`select i.id, case when i.status = 'planned' then 'accepted' else i.status end status, i.reason, i.missing, o.order_no::int from incoming_orders i left join orders o on o.id = i.order_id
    where i.status <> 'pending' and not i.reported and i.source not in ('kiosk', 'qrmenu') limit 200`)).rows;
  if (orders.length || commands.length || done.length) {
    await call('/api/sync/inbox/ack', { pulled: orders.map((o) => o.id), statuses: done, commands: commandResults });
    await db.query('update incoming_orders set reported = true where id = any($1::uuid[])', [done.map((d) => d.id)]);
  }
  return { orders: orders.length, commands: commands.length, reported: done.length };
}
