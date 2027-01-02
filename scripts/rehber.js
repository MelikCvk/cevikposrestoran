// README'deki satır numaralarını ve otomatik tabloları günceller: npm run rehber   (denetim: npm run rehber -- --denetle)
// Bağlantı yazımı: [[dosya|aranan metin]]. Araç bunu dosya ve satır bağlantısına çevirir, sonraki çalışmalarda satırı tazeler.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SETTINGS } from '../src/local/lib.js';
import { PERMISSIONS } from '../src/local/auth.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url)); const README = `${ROOT}README.md`;
const cache = new Map(); const errors = [];
const read = (f) => { if (!cache.has(f)) cache.set(f, readFileSync(ROOT + f, 'utf8').replace(/\r\n/g, '\n').split('\n')); return cache.get(f); };
const at = (f, n) => `[${f.split('/').pop()}:${n}](${f}#L${n})`;
const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');
const list = (dir, ok = /\.(js|mjs|cjs)$/) => readdirSync(ROOT + dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (['node_modules', 'migrations'].includes(e.name) ? [] : list(`${dir}/${e.name}`, ok)) : ok.test(e.name) ? [`${dir}/${e.name}`] : [])).sort();
function anchor(file, text) {
  if (!existsSync(ROOT + file)) { errors.push(`Dosya yok: ${file}`); return at(file, 1); }
  const n = read(file).findIndex((l) => l.includes(text)) + 1; if (!n) errors.push(`Bulunamadı: ${file} içinde "${text}"`);
  return `[${file.split('/').slice(-2).join('/')}:${n || 1}](${file}#L${n || 1} "${text}")`;
}

// --- Açıklamalar. Yeni tablo, ayar veya dosya eklenince buraya bir satır yazılır; yazılmazsa test uyarır. ---
const TABLES = {
  local: {
    categories: 'Menü kategorileri', products: 'Ürünler: fiyat, KDV, seçenekler, tükendi', product_images: 'Ürün fotoğrafları', dining_tables: 'Masalar ve alanlar (Salon, Bahçe)',
    orders: 'Adisyonlar: masa, al götür, paket', order_items: 'Adisyondaki ürünler ve mutfak durumu', payments: 'Ödemeler; iade eksi tutarlı satırdır', bill_prints: 'Hesap yazdırma kayıtları',
    tasks: 'Merkezin veya müdürün verdiği görevler', outbox: 'Merkeze gönderilmeyi bekleyen kayıtlar', sync_state: 'Merkez aktarımının kaldığı yer', roles: 'Roller, yetkiler ve indirim sınırı', users: 'Personel', user_credentials: 'PIN özetleri ve hatalı deneme sayısı', sessions: 'Açık oturumlar ve arka ofis kilidi', staff_links: 'Personelin telefon sayfası anahtarı (özet)', leave_requests: 'İzin istekleri', devices: 'Giriş yapılan cihazlar ve türleri',
    settings: 'Ayarlar (bölüm 7)', audit_log: 'İşlem kaydı: kim, ne zaman, ne yaptı', printers: 'Yazıcılar', print_jobs: 'Basılacak ve basılamayan fişler',
    cash_shifts: 'Kasa açılış ve kapanışları', cash_movements: 'Kasaya giren ve çıkan para', customers: 'Müşteriler', customer_addresses: 'Müşteri adresleri', customer_pool: 'Müşterinin öbür şubelerdeki puanı ve veresiyesi (ortak hesap açıksa)', customer_pool_seen: 'Öbür şubelerin hesabı en son ne zaman alındı', customer_sync: 'Müşterinin merkezdeki karşılığı ve son eşitlenen hali', customer_changes: 'Merkeze gönderilmeyi bekleyen müşteri değişiklikleri', customer_ledger: 'Veresiye, kapora ve kart bakiyesi hareketleri', points_ledger: 'Puan hareketleri', balance_links: 'Müşteriye gönderilen bakiye bağlantıları', vouchers: 'Kuponlar', campaigns: 'Kampanyalar: yüzde indirim, 3 al 2 öde, hediye ürün',
    reservations: 'Rezervasyonlar, bekleme listesi, etkinlik', incoming_orders: 'QR, web, kiosk ve platformdan gelen siparişler', messages: 'Merkezden gelen duyurular ve çağrılar', support_requests: 'Destek talepleri',
    ingredients: 'Stok malzemeleri', recipe_items: 'Ürün reçeteleri', ingredient_recipes: 'Yarı mamul reçeteleri', stock_moves: 'Stok hareketleri', depots: 'Depolar', depot_stock: 'Depo bazında miktar', depot_moves: 'Depolar arası taşıma', transfers: 'Şubeler arası istek ve sevkiyat',
    tax_exempt: 'KDV istisnalı adisyonlar ve eski fiyatları', staff_meals: 'Personel yemeği: hangi adisyon kimin hakkından', activity_log: 'İşlem günlüğü: her değişiklik, 400 gün (yalnız şubede)', bank_accounts: 'Banka hesapları', bank_moves: 'Banka hareketleri', cheques: 'Çek ve senetler', purchase_orders: 'Satın alma istekleri ve onay', purchase_offers: 'Tedarikçi teklifleri', stock_counts: 'Sayım kayıtları: kayıtta görünen ve sayılan', suppliers: 'Tedarikçiler', purchases: 'Alış faturaları', supplier_ledger: 'Tedarikçi borç hareketleri', expenses: 'Giderler', time_entries: 'Mesai giriş ve çıkışları', clock_keys: 'Karekodla mesainin imza anahtarı', staff_terms: 'Personel çalışma şartları', staff_payments: 'Avans ve ödemeler', shift_plans: 'Vardiya planı', assets: 'Demirbaş ve zimmet', checklists: 'Kontrol listeleri', checklist_runs: 'Doldurulan listeler', checklist_photos: 'Kontrol fotoğrafları',
    payroll_years: 'Yıllık bordro oranları', payroll_profiles: 'Personelin bordro bilgisi', payroll_openings: 'Devreden vergi matrahı', payslips: 'Bordrolar', fiscal_jobs: 'Yazarkasaya giden işlemler', integrations: 'Dış servis anahtarları', invoices: 'e-Fatura ve e-Arşiv', ebills: 'e-Adisyon', courier_jobs: 'Kurye firması çağrıları', price_plans: 'Toplu ve ileri tarihli fiyat değişiklikleri',
  },
  central: {
    companies: 'Firmalar (müşteriler)', tasks: 'Merkezin şubelere verdiği görevler ve sonucu', supply_orders: 'Şubeler arası istek ve sevkiyatların merkezdeki izi', stock_items: 'Firmanın ortak malzeme listesi', staff_snapshots: 'Şubelerin vardiya ve mesai özeti', staff_links: 'Personelin telefon sayfası anahtarları (özet)', leave_requests: 'İzin istekleri', menu_templates: 'Menü şablonları: firmanın ana menüsü ve reçeteleri', customers: 'Restoranların müşterileri (CRM), firmada ortak', customer_branches: 'Müşterinin şubedeki numarası, veresiye ve puan özeti', restaurants: 'Şubeler: anahtar, lisans, son bağlantı', activations: 'Aktivasyon kodları', license_plans: 'Eski lisans paketleri', price_items: 'Fiyat listesi', branch_modules: 'Şubenin aylık modülleri', invoices: 'Lisans ve modül faturaları', subscription_payments: 'Abonelik ödemeleri', branch_notes: 'Şubeye yazılan iç notlar',
    owners: 'Patron hesapları', owner_companies: 'Patronun firmaları', owner_restaurants: 'Patronun şubeleri', owner_sessions: 'Patron oturumları', panel_users: 'Panel kullanıcıları', panel_sessions: 'Panel oturumları', panel_log: 'Panelde kim ne değiştirdi', central_settings: 'Merkez ayarları',
    categories: 'Şubelerden gelen kategoriler', products: 'Şubelerden gelen ürünler', product_images: 'Ürün fotoğrafları', dining_tables: 'Şubelerden gelen masalar', orders: 'Şubelerden gelen adisyonlar', order_items: 'Adisyon ürünleri', payments: 'Ödemeler', roles: 'Şube rolleri', users: 'Şube personeli (PIN gelmez)', audit_log: 'Şube işlem kayıtları', cash_shifts: 'Kasa açılış ve kapanışları', cash_movements: 'Kasa hareketleri', ingredients: 'Stok durumu',
    web_orders: 'Şubeye iletilecek siparişler', commands: 'Şubeye gönderilen komutlar (fiyat, duyuru, ayar)', card_balances: 'Müşterinin bakiye sayfası için özet', platform_links: 'Yemek platformu bağlantıları (anahtarlar şifreli)', platform_products: 'Platformdaki ürün eşleşmeleri', releases: 'Şubelere gönderilen sürümler', installers: 'Windows kurulum dosyaları', feedback: 'Müşteri değerlendirmeleri', tickets: 'Destek talepleri', audit_forms: 'Denetim formları', audits: 'Yapılan denetimler', audit_photos: 'Denetim fotoğrafları',
  },
};
// Ayar anahtarı -> [ekrandaki yeri, ne yapar]
const G = 'Ayarlar > Genel'; const V = 'Ayarlar > Genel > Servis'; const L = 'Müşteri (CRM) > Sadakat'; const Y = 'Kasa > Yazarkasa ve e-Fatura'; const O = 'QR ve Online';
const SETTINGS = {
  exempt_sales: ['Ayarlar > Servis', 'KDV istisnalı (diplomatik) satış açık'], staff_meal: ['Ayarlar > Servis', 'Personelin günlük yemek hakkı'],
  count_every_days: ['Stok > Sayımlar', 'Kaç günde bir sayım hatırlatılsın'], closed_until: ['Alış ve gider > Dönemi kapat', 'Bu güne kadar fatura, gider ve ödeme girilemez'],
  restaurant_name: [G, 'Restoran adı'], receipt_footer: [G, 'Fişin alt yazısı'], drawer_printer_id: [G, 'Para çekmecesinin bağlı olduğu yazıcı'], auto_lock_minutes: [G, 'Kaç dakika dokunulmazsa PIN istesin'], office_lock: [G, 'Arka ofise girerken PIN sorulsun'], require_shift: [G, 'Kasa açılmadan ödeme alınmasın'], void_reasons: [G, 'İptal sebepleri'], kitchen_printer_id: [G, 'Genel mutfak yazıcısı'], receipt_printer_id: [G, 'Hesap fişi yazıcısı'], meal_cards: [G, 'Yemek kartları'], backup_dir2: [G, 'İkinci yedek klasörü'], fiscal_tracking: [G, 'Fişi kesilmeyen adisyonlar gösterilsin'], privacy_text: [G, 'KVKK aydınlatma metni'], central_manage: [G, 'Merkez personel ve ayar gönderebilsin'], modules_off: ['Ayarlar > Modüller', 'Sahibin kapattığı modüller'], kiosk_enabled: [O, 'Kiosk ekranı açık'], qr_ordering: [O, 'Masadaki karekoddan sipariş'], web_ordering: [O, 'Web menüden sipariş'],
  web_schedule: [O, 'Web siparişinde ileri saat seçilsin'], schedule_lead_minutes: [O, 'İleri saatli sipariş kaç dakika önce mutfağa düşsün'],
  counter_start: [V, 'Satış boş al götür adisyonuyla başlar'], suggest_category_ids: [`${O} > Kiosk ve öneri`, '“Yanına ister misiniz?” önerilerinin kategorileri'], display_menus: ['Ayarlar > Genel > Menü ekranı takvimi', 'Salondaki menü ekranında saate göre görünen kategoriler'],
  quick_pay: [V, 'Adisyonda tek dokunuşla Nakit/Kart'], quick_notes: [V, 'Hazır ürün notları'], ask_guests: [V, 'Masa açılırken kişi sayısı sor'], serve_tracking: [V, 'Hazır ürünü garsona bildir'], display_enabled: [V, 'Salon ekranları açık'], online_reservations: [O, 'Web’den rezervasyon talebi'], receipt_survey: [V, 'Fişe değerlendirme karekodu'], cancel_printer_id: [V, 'İptal fişinin yazıcısı'], auto_delivered_minutes: [V, 'Paket kendiliğinden teslim sayılsın'], scale_prefix: [V, 'Terazi barkodunun ön eki'], currencies: [V, 'Döviz kurları'],
  crm_central: [G, 'Müşteri kartları merkezle ve diğer şubelerle ortak'],
  loyalty_percent: [L, 'Kazanılan puan oranı'], loyalty_tiers: [L, 'Müşteri seviyeleri'], stamp_every: [L, 'Damga kartı: kaç üründe bir ikram'], stamp_category_id: [L, 'Damganın geçtiği kategori'],
  fiscal_device: [Y, 'Yazarkasa türü'], fiscal_sections: [Y, 'KDV oranına göre kısım no'], invoice_limit: [Y, 'Fiş yerine fatura kesilecek tutar'], caller_device: ['Paket Servis > Arayan numara', 'Arayan numara cihazı'], account_codes: ['Raporlar > Hesap kodları', 'Yevmiye fişindeki hesap kodları'],
};
// İlk satırında açıklaması olmayan veya açıklaması dosyayı anlatmayan dosyalar.
const FILES = {
  'src/local/admin.js': 'Menü, masa, personel, rol, ayar ve yazıcı kayıtları', 'src/local/app.js': 'Kasa sunucusu: bütün bölümleri birleştirir', 'src/local/auth.js': 'PIN ile giriş, yetkiler ve arka ofis kilidi', 'src/local/cash.js': 'Kasa açma, kapama, para hareketi ve gün sonu', 'src/local/customers.js': 'Müşteri, adres, veresiye ve müşteri grupları', 'src/local/extras.js': 'Kiosk, gelen sipariş kutusu, kampanya, rezervasyon ve mesai', 'src/local/inbox.js': 'Merkezden gelen sipariş ve komutları alır', 'src/local/lib.js': 'Ortak denetimler, varsayılan ayarlar ve işlem kaydı', 'src/local/orders.js': 'Adisyon: ürün ekleme, mutfak, indirim, taşıma, ödeme, iptal', 'src/local/printing.js': 'Fiş tasarımı ve ağ yazıcısına gönderme', 'src/local/reports.js': 'Raporlar, tahmin, yevmiye ve muhasebe dosyası', 'src/local/server.js': 'Kasanın başlangıç dosyası', 'src/local/stock.js': 'Malzeme, reçete, stok düşümü ve sayım', 'src/local/sync.js': 'Kayıtları merkeze gönderir ve tutarı karşılaştırır', 'src/local/sync-client.js': 'Merkezle konuşan arka plan programı', 'src/local/system.js': 'Yedek, geri dönüş ve güncelleme ekranının sunucu tarafı',
  'src/local/public/admin.js': 'Menü ekranı ve bütün Ayarlar sekmeleri', 'src/local/public/app.js': 'Menü, Ana Sayfa, Arka Ofis, giriş ve kilit', 'src/local/public/cash.js': 'Kasa ve Gün Sonu ekranları', 'src/local/public/core.js': 'Bütün ekranların ortak parçaları: pencere, PIN, sunucu isteği', 'src/local/public/bordro.js': 'Bordro ekranı', 'src/local/public/depo.js': 'Depolar ve barkodlu sayım', 'src/local/public/ekran/ekran.js': 'Salon ekranları', 'src/local/public/fiscal.js': 'Yazarkasa pencereleri ve ayarı', 'src/local/public/invoices.js': 'e-Fatura, kurye, QR Menü ve arayan numara ayarları', 'src/local/public/lisans.js': 'Lisans ve cihazlar ekranı', 'src/local/public/modules.js': 'Müşteri, paket, rezervasyon, stok, rapor, gelen sipariş, kampanya ve yedek ekranları', 'src/local/public/ofis.js': 'Alış, gider ve tedarikçi ekranı', 'src/local/public/orders.js': 'Masalar, Al Götür, adisyon, ödeme penceresi ve mutfak ekranı', 'src/local/public/personel.js': 'Vardiya, puantaj, zimmet ve kontrol listeleri',
  'src/central/app.js': 'Merkez sunucusu: şubeden veri alma, özet, şube ve ürün uçları', 'src/central/owner.js': 'Patron girişi, abonelik ve ödeme kayıtları', 'src/central/public-api.js': 'QR/web menü, sipariş API’si, satış verisi ve şube kutusu', 'src/central/releases.js': 'Şubelere sürüm dağıtımı', 'src/central/server.js': 'Merkezin başlangıç dosyası (Docker)', 'src/central/patron/patron.js': 'Patronun telefondaki sayfası', 'src/central/platform/ortak.js': 'Platformların ortak hesapları', 'src/central/public/panel.js': 'Panel menüsü, firma, şube, menü, platform, patron ve sürüm ekranları', 'src/local/menu-import.js': 'Excel veya CSV menü tablosunu okur', 'src/local/sadakat.js': 'Puan, seviye, damga kartı, kupon ve bakiye bağlantısı', 'src/local/updater.js': 'Yeni sürümü indirir ve imzasını doğrular', 'src/shared/image.js': 'Fotoğraf denetimi', 'src/shared/incoming.js': 'Dışarıdan gelen siparişin denetimi', 'src/shared/migrate.js': 'Veritabanı değişikliklerini sırayla uygular', 'src/shared/pin.js': 'PIN özeti', 'src/shared/release.js': 'Sürüm numarası ve imza denetimi', 'src/shared/util.js': 'Veritabanı bağlantısı, hata yanıtı ve iş günü',
  'scripts/add-restaurant.js': 'Komut satırından merkeze şube ekler', 'scripts/seed.js': 'Örnek menü ve masalar',
};

const routePrefix = { 'src/central/app.js': { sync: '/api/sync' }, 'src/central/releases.js': { sync: '/api/sync' }, 'src/central/crm.js': { sync: '/api/sync' }, 'src/central/gorev.js': { sync: '/api/sync' }, 'src/central/sablon.js': { sync: '/api/sync' }, 'src/central/personel.js': { sync: '/api/sync', api: '/api/personel' }, 'src/central/public-api.js': { sync: '/api/sync' }, 'src/central/owner.js': { api: '/api/patron' }, 'src/central/platform/kancalar.js': { ys: '/api/platform/yemeksepeti', gt: '/api/platform/getir' } };
function routes(dir) {
  const out = [];
  for (const f of list(dir).filter((x) => !x.includes('/public/'))) read(f).forEach((line, i) => {
    for (const m of line.matchAll(/(?<![\w.])(app|sync|api|ys|gt)\.(get|post|put|delete)\((['`])(\/[^'`]*)\3(.{0,80})/g)) {
      const prefix = m[1] === 'app' ? '' : routePrefix[f]?.[m[1]]; if (prefix === undefined) { errors.push(`Adres ön eki bilinmiyor: ${f}:${i + 1}`); continue; }
      const right = /^, (?:\w+, )?(need|needHere)\('(\w+)'\)/.exec(m[5]); const owner = /^, owner(Only|Here)/.test(m[5]);
      out.push([`${m[2].toUpperCase()} ${prefix}${m[4]}`, owner ? 'Sahip' : right ? PERMISSIONS[right[2]].label : '', f, i + 1]);
    }
  });
  return out.sort((a, b) => a[0].split(' ')[1].localeCompare(b[0].split(' ')[1]) || a[0].localeCompare(b[0]));
}
function tables(side) {
  const dir = `src/${side}/migrations`; const made = new Map(); const later = new Map();
  for (const name of readdirSync(ROOT + dir).sort()) { const f = `${dir}/${name}`; read(f).forEach((l, i) => {
    const c = /^\s*create table (?:if not exists )?(\w+)/i.exec(l); const a = /^\s*alter table (?:if exists |only )?(\w+)/i.exec(l);
    if (c) made.set(c[1], at(f, i + 1)); else if (a) later.set(a[1], (later.get(a[1]) ?? new Map()).set(name.slice(0, 3), `[${name.slice(0, 3)}](${f}#L${i + 1})`));
  }); }
  for (const k of made.keys()) if (!TABLES[side][k]) errors.push(`Açıklaması yok: ${side} tablosu ${k}`);
  return table(['Tablo', 'Ne tutar', 'Kurulduğu yer', 'Sonradan eklenen'], [...made].sort(([a], [b]) => a.localeCompare(b)).map(([k, where]) => [`\`${k}\``, TABLES[side][k] ?? '', where, [...(later.get(k)?.values() ?? [])].join(', ')]));
}
const files = (dir) => table(['Dosya', 'Ne iş yapar', 'Satır'], list(dir).map((f) => {
  const first = read(f).find((l) => l.trim()); const note = FILES[f] ?? (/^(\/\/|\/\*)/.test(first ?? '') ? first.replace(/^\/[/*]\s*|\s*\*\/$/g, '') : '');
  if (!note) errors.push(`Açıklaması yok: ${f}`); return [`[${f.slice(dir.length + 1)}](${f})`, note, read(f).length];
}));
// Ekranda görünen yazılar: büyük harfle başlayan metinler, ilk geçtiği satırla.
const texts = (...dirs) => table(['Dosya', 'Ekrandaki yazılar'], dirs.flatMap((d) => list(d)).map((f) => {
  const seen = new Map();
  read(f).forEach((l, i) => { if (!/^\s*\/\//.test(l)) for (const m of l.matchAll(/'([^'\\]{3,90})'|`([^`]{3,90})`/g)) {
    const t = (m[1] ?? m[2]).replace(/\$\{[^}]*\}/g, '…').replace(/\s+/g, ' ').trim();
    if (/^[A-ZÇĞİÖŞÜ0-9…]/.test(t) && /[a-zçğıöşü]{2}/.test(t) && !/[;{}=<>[\]*]/.test(t) && !seen.has(t)) seen.set(t, i + 1);
  } });
  return [at(f, 1), [...seen].map(([t, n]) => `[${t.length > 60 ? `${t.slice(0, 57)}…` : t}](${f}#L${n})`).join(' · ')];
}).filter((r) => r[1]));
const BLOCKS = {
  'yazilar-kasa': () => texts('src/local/public'), 'yazilar-merkez': () => texts('src/central/public', 'src/central/patron', 'src/central/ortak', 'src/shared/menu-page'),
  yetkiler: () => table(['Anahtar', 'Ekrandaki adı', '“Onayla” seçilebilir', 'Yeri'], Object.entries(PERMISSIONS).map(([k, p]) => [`\`${k}\``, p.label, p.approvable ? 'Evet' : '', at('src/local/auth.js', read('src/local/auth.js').findIndex((l) => l.startsWith(`  ${k}: {`)) + 1)])),
  ayarlar: () => table(['Anahtar', 'Ayarlar içindeki yeri', 'Ne yapar', 'Başlangıç değeri', 'Yeri'], Object.entries(DEFAULT_SETTINGS).map(([k, v]) => {
    if (!SETTINGS[k]) errors.push(`Açıklaması yok: ayar ${k}`); const s = JSON.stringify(v);
    return [`\`${k}\``, ...(SETTINGS[k] ?? ['', '']), v === '' || v === null || s === '[]' || s === '{}' ? 'boş' : v === true ? 'açık' : v === false ? 'kapalı' : s.length > 40 ? 'liste' : s.replace(/"/g, ''), at('src/local/lib.js', read('src/local/lib.js').findIndex((l) => new RegExp(`(^|[ ,])${k}:`).test(l)) + 1)];
  })),
  'tablolar-kasa': () => tables('local'), 'tablolar-merkez': () => tables('central'),
  'adresler-kasa': () => table(['Adres', 'Yetki', 'Yeri'], routes('src/local').map(([p, r, f, n]) => [`\`${p}\``, r, at(f, n)])),
  'adresler-merkez': () => table(['Adres', 'Yeri'], routes('src/central').map(([p, , f, n]) => [`\`${p}\``, at(f, n)])),
  'dosya-kasa': () => files('src/local'), 'dosya-merkez': () => files('src/central'), 'dosya-ortak': () => files('src/shared'), 'dosya-diger': () => ['src/deneme', 'src/plesk', 'scripts', 'windows'].map((d) => `**\`${d}/\`**\n\n${files(d)}`).join('\n\n'),
};

export function build(source) {
  errors.length = 0; const code = '`';
  let text = source.replace(/\[\[([\w./-]+)\|([^\]\n]+)\]\]/g, (_, f, t) => anchor(f, t.trim()));
  text = text.replace(/\[[\w./-]+:\d+\]\(([\w./-]+)#L\d+ "([^"\n]+)"\)/g, (_, f, t) => anchor(f, t));
  text = text.replace(/<!-- otomatik:([\w-]+) -->[\s\S]*?<!-- \/otomatik -->/g, (_, k) => { if (!BLOCKS[k]) { errors.push(`Bilinmeyen bölüm: ${k}`); return _; } return `<!-- otomatik:${k} -->\n\n${BLOCKS[k]()}\n\n<!-- /otomatik -->`; });
  const ids = new Set([...text.matchAll(/<a id="([\w-]+)">/g)].map((m) => m[1])); for (const m of text.matchAll(/\]\(#([\w-]+)\)/g)) if (!ids.has(m[1])) errors.push(`İçindekiler bağlantısı boşta: #${m[1]}`);
  for (const m of text.matchAll(new RegExp(`${code}((?:src|scripts|windows|sunucu|belgeler|test)/[\\w./-]+)${code}`, 'g'))) if (!m[1].endsWith('.env') && !existsSync(ROOT + m[1])) errors.push(`Dosya yok: ${m[1]}`);
  return { text, errors: [...new Set(errors)] };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const now = readFileSync(README, 'utf8'); const r = build(now); r.errors.forEach((e) => console.error(e));
  const check = process.argv.includes('--denetle'); if (!check && !r.errors.length) writeFileSync(README, r.text);
  if (r.errors.length || (check && r.text !== now)) { if (!r.errors.length) console.error('README eski. Çalıştırın: npm run rehber'); process.exit(1); }
  console.log('README güncel');
}
