// İşlem günlüğü: her değişiklik isteğini kim, ne zaman, hangi cihazdan, neyi neye çevirdi diye yazar ve "İşlem kayıtları" ekranına verir.
import { HttpError, BUSINESS_DAY_SQL } from '../shared/util.js';
import { uuid, dayParam, auditScope, DEFAULT_SETTINGS } from './lib.js';
import { needHere, PERMISSIONS } from './auth.js';
import { ROUTES, AREAS, actionOf, describe } from './public/islemler.js';
import { KINDS } from './cihaz.js';

const ID = '([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})'; const KEEP_DAYS = 400;
const tl = (k) => (k / 100).toLocaleString('tr-TR', { style: 'currency', currency: 'TRY' });
const TABLES = { products: 'products', categories: 'categories', 'dining-tables': 'dining_tables', printers: 'printers', ingredients: 'ingredients', depots: 'depots', suppliers: 'suppliers', customers: 'customers', campaigns: 'campaigns', vouchers: 'vouchers', reservations: 'reservations', assets: 'assets', checklists: 'checklists', tasks: 'tasks', devices: 'devices', staff: 'users', 'purchase-orders': 'purchase_orders', 'price-plans': 'price_plans', transfers: 'transfers', accounts: 'bank_accounts' };
const MONEY = ['price', 'takeaway_price', 'half_price', 'credit_limit', 'amount', 'min_total'];
const LABELS = { name: 'Ad', area: 'Bölüm', price: 'Fiyat', takeaway_price: 'Paket fiyatı', half_price: 'Yarım porsiyon', vat_rate: 'KDV', takeaway_vat_rate: 'Paket KDV', active: 'Kullanımda', category_id: 'Kategori', options: 'Seçenekler', sold_out: 'Tükendi', remaining: 'Kalan', description: 'Açıklama', contents: 'İçindekiler', allergens: 'Alerjen', kcal: 'Kalori', barcode: 'Barkod', channel: 'Satış yeri', sort: 'Sıra', printer_id: 'Yazıcı', course: 'Servis', depot_id: 'Depo', host: 'Adres', port: 'Port', width: 'Kâğıt', per_item: 'Ürün başına fiş', unit: 'Birim', min_stock: 'En az stok', target_stock: 'Hedef stok', pack_qty: 'Paket miktarı', supplier_id: 'Tedarikçi', tax_no: 'Vergi no', credit_limit: 'Veresiye sınırı', percent: 'Oran', days: 'Günler', start_time: 'Başlangıç', end_time: 'Bitiş', kind: 'Tür', buy_qty: 'Alınan', pay_qty: 'Ödenen', gift_qty: 'Hediye', at: 'Saat', party: 'Kişi', table_id: 'Masa', status: 'Durum', place: 'Yer', user_id: 'Kişi', items: 'Maddeler', per_day: 'Günde', iban: 'IBAN', main: 'Ana hesap', serial: 'Seri no', note: 'Not', phone: 'Telefon', address: 'Adres', birthday: 'Doğum günü', card_no: 'Kart no' };
const PRIVATE = ['phone', 'address', 'note', 'birthday', 'card_no', 'iban', 'tax_no']; // değeri yazılmaz, yalnız değiştiği yazılır
const METHOD = { cash: 'Nakit', card: 'Kart', meal: 'Yemek kartı', online: 'Online', account: 'Veresiye', points: 'Puan', bank: 'Havale' };
const STATUS = { preparing: 'Hazırlanıyor', on_way: 'Yolda', delivered: 'Teslim edildi', booked: 'Onaylı', requested: 'Talep', seated: 'Geldi', cancelled: 'İptal', no_show: 'Gelmedi' };
const ACTION = { paid: 'ödendi', endorse: 'ciro', bounce: 'karşılıksız', cancel: 'vazgeçildi', undo: 'geri alındı', approve: 'onaylandı', reject: 'reddedildi', apply: 'uygulandı', revert: 'geri alındı' };
const show = (k, v) => (v === null || v === '' ? 'boş' : v === true ? 'evet' : v === false ? 'hayır' : MONEY.includes(k) ? tl(v) : /rate$|^percent$/.test(k) ? `%${v}` : k === 'at' ? new Date(v).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }) : STATUS[v] ?? String(v).slice(0, 60));
const plain = (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
function changes(a, b) {
  return Object.keys(LABELS).filter((k) => a[k] !== undefined && JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => (PRIVATE.includes(k) || /_id$/.test(k) || !plain(a[k]) || !plain(b[k]) ? `${LABELS[k]} değişti` : `${LABELS[k]}: ${show(k, a[k])} → ${show(k, b[k])}`));
}
// Ayar ve yetki farkı: denetim kaydına bütün ayarlar yerine yalnız değişenler yazılır.
const SETTING = { restaurant_name: 'Restoran adı', receipt_footer: 'Fiş alt yazısı', auto_lock_minutes: 'Otomatik kilit', staff_meal: 'Personel yemeği hakkı', exempt_sales: 'KDV istisnalı satış', office_lock: 'Yönetim PIN’i', require_shift: 'Kasa açma zorunluluğu', void_reasons: 'İptal sebepleri', kitchen_printer_id: 'Mutfak yazıcısı', receipt_printer_id: 'Hesap yazıcısı', drawer_printer_id: 'Para çekmecesi', loyalty_percent: 'Puan oranı', meal_cards: 'Yemek kartları', backup_dir2: 'İkinci yedek klasörü', fiscal_tracking: 'Fiş takibi', caller_device: 'Arayan numara cihazı', fiscal_device: 'Yazarkasa', fiscal_sections: 'Yazarkasa kısımları', invoice_limit: 'Fatura sınırı', account_codes: 'Muhasebe kodları', privacy_text: 'KVKK metni', central_manage: 'Merkez yönetimi', crm_central: 'Ortak müşteri kartı', modules_off: 'Kapalı modüller', kiosk_enabled: 'Kiosk', qr_ordering: 'QR sipariş', web_ordering: 'Web sipariş', web_schedule: 'İleri saatli sipariş', schedule_lead_minutes: 'Hazırlık süresi', counter_start: 'Tezgâh satışı', suggest_category_ids: 'Öneri kategorileri', display_menus: 'Menü ekranı takvimi', quick_pay: 'Tek dokunuşla ödeme', quick_notes: 'Hazır notlar', ask_guests: 'Kişi sayısı sorma', serve_tracking: 'Servis bildirimi', display_enabled: 'Salon ekranları', online_reservations: 'Web rezervasyon', receipt_survey: 'Fişte değerlendirme', cancel_printer_id: 'İptal yazıcısı', auto_delivered_minutes: 'Otomatik teslim', scale_prefix: 'Terazi barkodu', currencies: 'Döviz', loyalty_tiers: 'Müşteri seviyeleri', stamp_every: 'Damga kartı', stamp_category_id: 'Damga kategorisi' };
export const settingLabels = SETTING;
export const settingChanges = (a, b) => Object.keys(DEFAULT_SETTINGS).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => { const n = SETTING[k] ?? k; const v = (x) => (k === 'staff_meal' || k === 'invoice_limit' ? tl(x) : show(k, x)); return /_id$/.test(k) || k === 'privacy_text' || !plain(a[k]) || !plain(b[k]) ? `${n} değişti` : `${n}: ${v(a[k])} → ${v(b[k])}`; }).join(', ') || 'Değişiklik yok';
const LEVEL = { allow: 'serbest', approve: 'onaylı', deny: 'kapalı' };
export const roleChanges = (a, b) => [a && a.name !== b.name && `Ad: ${a.name} → ${b.name}`, a && a.discount_limit !== b.discount_limit && `İndirim sınırı: %${a.discount_limit} → %${b.discount_limit}`, ...Object.keys(PERMISSIONS).filter((k) => (a?.permissions[k] ?? 'deny') !== b.permissions[k]).map((k) => `${PERMISSIONS[k].label}: ${LEVEL[a?.permissions[k] ?? 'deny']} → ${LEVEL[b.permissions[k]]}`)].filter(Boolean).join(', ');

export const writeLog = (db, { user = null, device = '', area, title, detail = '', order = null, customer = null }) => db.query(
  `insert into activity_log(business_day, user_id, user_name, device, area, title, detail, order_id, customer_id) values (${BUSINESS_DAY_SQL}, $1, $2, $3, $4, $5, $6, $7, $8)`,
  [user?.id ?? null, user?.name ?? 'Giriş yapılmadı', device, area, title, detail.slice(0, 600), order, customer]);

const ITEM = new RegExp(`^/api/(?:items|kitchen)/${ID}(?:/|$)`, 'i'); const ORDER = new RegExp(`^/api/orders/${ID}(?:/|$)`, 'i'); const ROW = new RegExp(`^/api/(?:bank/|license/)?([a-z-]+)/${ID}(?:/|$)`, 'i');
async function before(db, path) {
  let m = ITEM.exec(path); if (m) return { item: (await db.query('select i.product_name, i.qty, i.order_id, o.table_name from order_items i join orders o on o.id = i.order_id where i.id = $1', [m[1]])).rows[0] };
  m = ORDER.exec(path); if (m) return { order: (await db.query('select id, table_name, guests, delivery_status from orders where id = $1', [m[1]])).rows[0], sending: /\/send$/i.test(path) ? (await db.query(`select string_agg(qty || ' × ' || product_name, ', ' order by created_at) x from order_items where order_id = $1 and kitchen_status = 'new' and status in ('active', 'comp')`, [m[1]])).rows[0].x : null };
  m = ROW.exec(path); const t = m && TABLES[m[1].toLowerCase()]; if (!t) return {};
  return { table: t, id: m[2], row: (await db.query(`select to_jsonb(t) j from ${t} t where id = $1`, [m[2]])).rows[0]?.j };
}
async function compose(db, req, seen, out) {
  const b = req.body ?? {}; const name = async (t, id) => (typeof id === 'string' && new RegExp(`^${ID}$`, 'i').test(id) ? (await db.query(`select name from ${t} where id = $1`, [id])).rows[0]?.name : null);
  const list = []; let order = seen.order?.id ?? seen.item?.order_id ?? null; let customer = null; const where = req.route.path;
  if (seen.item) list.push(seen.item.table_name, `${Number.isInteger(b.qty) ? b.qty : seen.item.qty} × ${seen.item.product_name}`);
  else if (seen.order) list.push(seen.order.table_name, seen.sending);
  else if (/^\/api\/(tables\/:id|takeaway)\/items$/.test(where)) { order = out?.id ?? null; list.push(out?.table_name); }
  if (/\/items$/.test(where)) { const p = await name('products', b.product_id); const extra = (Array.isArray(b.options) ? b.options : []).map((x) => x?.name ?? x).filter((x) => typeof x === 'string' && x.length < 60); list.push(p && `${Number.isInteger(b.qty) ? b.qty : 1} × ${p}${b.half === true ? ' (yarım)' : ''}`, extra.join(', ')); }
  if (seen.table) {
    const now = (await db.query(`select to_jsonb(t) j from ${seen.table} t where id = $1`, [seen.id])).rows[0]?.j; const row = now ?? seen.row ?? {};
    if (seen.table === 'customers') customer = seen.id; else if (seen.table !== 'reservations') list.push(row.area ? `${row.area} ${row.name}` : row.name ?? row.title ?? row.peer_name);
    if (now && seen.row) list.push(...changes(seen.row, now));
  } else if (where === '/api/customers') customer = out?.id ?? null;
  else if (!seen.item && !seen.order && where !== '/api/reservations' && typeof b.name === 'string') list.push(b.name);
  if (typeof b.title === 'string') list.push(b.title); if (typeof b.area === 'string' && Number.isInteger(b.count)) list.push(`${b.area}, ${b.count} masa`);
  if (METHOD[b.method]) list.push(METHOD[b.method]); if (where !== '/api/customers' && Number.isInteger(b.amount)) list.push(tl(b.amount));
  if (Number.isInteger(b.guests)) list.push(`${b.guests} kişi`); if (Number.isInteger(b.party)) list.push(`${b.party} kişi`); if (/^\d{4}-\d\d-\d\dT/.test(b.at ?? '')) list.push(show('at', b.at));
  if (b.user_id && seen.table !== 'assets') list.push(await name('users', b.user_id)); if (b.courier_id) list.push(await name('users', b.courier_id)); if (typeof b.status === 'string' && STATUS[b.status] && !seen.table) list.push(STATUS[b.status]);
  if (/^\d{4}-\d\d-\d\d$/.test(b.day ?? '')) list.push(b.day.split('-').reverse().join('.')); if (ACTION[req.params.action]) list.push(ACTION[req.params.action]); if (where === '/api/clock') list.push(out?.working ? 'Başladı' : 'Bitti');
  if (typeof b.reason === 'string') list.push(b.reason); if (/\/items\/:id\/note$/.test(where)) list.push(`Not: ${String(b.note ?? '').slice(0, 100) || 'silindi'}`);
  return { detail: [...new Set(list.filter(Boolean))].join(', '), order, customer };
}

export const deviceName = (user) => (user?.device_kind === 'main' ? 'Kasa' : KINDS[user?.device_kind] ?? '');
export function watchChanges(app, db) {
  app.use('/api', async (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const scope = { audits: 0 }; const seen = await before(db, req.originalUrl.split('?')[0]); const send = res.json.bind(res);
    res.json = (out) => {
      const r = req.route && ROUTES[`${req.method} ${req.route.path}`];
      if (!r || res.statusCode >= 300 || scope.audits) return send(out);
      // Kayıt yazılamazsa işlem bozulmaz; hata sunucu günlüğüne düşer.
      compose(db, req, seen, out).then((x) => writeLog(db, { user: req.user, device: deviceName(req.user), area: r[0], title: r[1], ...x })).catch((e) => console.error('İşlem kaydı yazılamadı:', e.message)).finally(() => send(out));
      return res;
    };
    auditScope.run(scope, next);
  });
}
export const purgeLog = (db) => db.query(`delete from activity_log where at < now() - interval '${KEEP_DAYS + 1} days'`);

const UNION = `select id, at, user_name, approver_name, null::text device, action, detail, null::text area, null::text title, null::text note, order_id, null::uuid customer_id from audit_log
  union all select id, at, user_name, null, device, null, null, area, title, detail, order_id, customer_id from activity_log`;
const rowOf = (r) => { const [area, title] = r.action ? actionOf(r.action) : [r.area, r.title]; return { id: r.id, at: r.at, user: r.user_name, approver: r.approver_name, device: r.device || null, area, title, detail: [r.customer, r.action ? describe(r) : r.note].filter(Boolean).join(', '), order_id: r.order_id, order_no: r.order_no }; };
const SELECT = (where) => `select l.*, c.name customer, o.order_no::int from (${UNION}) l left join customers c on c.id = l.customer_id left join orders o on o.id = l.order_id where ${where}`;
const fold = (s) => s.toLocaleLowerCase('tr');
async function search(db, q, max) {
  const from = await dayParam(db, q.from); const to = await dayParam(db, q.to ?? q.from); if (from > to) throw new HttpError(400, 'Başlangıç günü bitişten sonra olamaz');
  const area = AREAS.includes(q.area) ? q.area : null; const text = typeof q.q === 'string' ? fold(q.q.trim()) : ''; const user = typeof q.user === 'string' && q.user ? q.user : null;
  let at = typeof q.before === 'string' && !Number.isNaN(Date.parse(q.before)) ? q.before : null; let skip = at && typeof q.before_id === 'string' ? uuid(q.before_id) : null; const rows = [];
  for (;;) {
    const part = (await db.query(`${SELECT(`l.at >= ($1::date + time '05:00') at time zone 'Europe/Istanbul' and l.at < ($2::date + 1 + time '05:00') at time zone 'Europe/Istanbul' and ($3::timestamptz is null or (l.at, l.id) < ($3::timestamptz, $4::uuid)) and ($5::text is null or l.user_name = $5)`)} order by l.at desc, l.id desc limit 1000`.replace('l.*', 'l.*, l.at::text at_exact'), [from, to, at, skip ?? '00000000-0000-0000-0000-000000000000', user])).rows;
    for (const r of part) { if (r.detail?.copy) continue; const x = rowOf(r); if ((!area || x.area === area) && (!text || fold(`${x.title} ${x.detail} ${x.user} ${x.order_no ?? ''}`).includes(text))) rows.push({ ...x, cursor: r.at_exact }); if (rows.length >= max) return { rows, more: true }; }
    if (part.length < 1000) return { rows, more: false };
    at = part.at(-1).at_exact; skip = part.at(-1).id;
  }
}
export function mountLog(app, db) {
  app.get('/api/log', needHere('reports'), async (req, res) => {
    const names = (await db.query(`select distinct user_name n from audit_log where at > now() - interval '90 days' union select distinct user_name from activity_log where at > now() - interval '90 days' order by 1`)).rows.map((x) => x.n);
    res.json({ ...(await search(db, req.query, 200)), users: names, areas: AREAS });
  });
  app.get('/api/log.csv', needHere('reports'), async (req, res) => {
    const { rows } = await search(db, req.query, 50_000); const cell = (v) => `"${String(v ?? '').replace(/^([=+\-@\t\r])/, "'$1").replaceAll('"', '""')}"`;
    const lines = [['Tarih', 'Personel', 'Onaylayan', 'Cihaz', 'Alan', 'İşlem', 'Ayrıntı', 'Adisyon'], ...rows.map((r) => [new Date(r.at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }), r.user, r.approver, r.device, r.area, r.title, r.detail, r.order_no])];
    res.set('content-type', 'text/csv; charset=utf-8').attachment('islem-kayitlari.csv').send(`\ufeff${lines.map((l) => l.map(cell).join(';')).join('\r\n')}`);
  });
  // Bir adisyonun başından geçen her şey.
  app.get('/api/orders/:id/log', needHere('order'), async (req, res) => res.json((await db.query(`${SELECT('l.order_id = $1')} order by l.at, l.id limit 1000`, [uuid(req.params.id)])).rows.map(rowOf)));
}
