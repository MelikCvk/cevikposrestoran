# ÇevikPOS Restoran: sistem rehberi

Restoranda kendi veritabanıyla çalışan POS. İnternet kesilince satış sürer; kayıtlar sıraya girer ve bağlantı gelince merkeze akar.

```
Kasa bilgisayarı: POS (3000) → yerel PostgreSQL → sync client ──HTTPS──► Merkez API + panel → merkez PostgreSQL
Tablet, mutfak ekranı, kiosk ──yerel ağ──► kasa            Müşteri telefonu (QR, web) ──► merkez ──► kasa
```

**Bu belge "bunu nereden değiştiririm?" sorusuna dosya ve satırla cevap verir.** Aradığınız kelimeyi sayfada aratın (Ctrl+F), sağdaki bağlantıya basın; GitHub sizi o satıra götürür. Açılır listelerin içinde arama yapmak için önce listeyi açın.

> Satır numaralarını, adresleri, tabloları ve ayarları `npm run rehber` koddan kendisi yazar. Kod değişip rehber güncellenmezse `npm test` hata verir. Her yenilik [Son değişiklikler](#degisiklikler) bölümüne de yazılır.

## İçindekiler

1. [Nereyi değiştireceğim?](#nerede)
2. [Hata nerede?](#hata)
3. [Ekran haritası](#ekranlar)
4. [Bir siparişin yolu](#akis)
5. [Sık yapılan değişiklikler](#sik)
6. [Yetkiler](#yetkiler)
7. [Ayarlar](#ayarlar)
8. [Veritabanı tabloları](#tablolar)
9. [Bütün adresler](#adresler)
10. [Dosya haritası](#dosyalar)
11. [Arka plan işleri](#arka-plan)
12. [Ortam değişkenleri](#ortam)
13. [Restorana kurulum (Windows 10/11, 64 bit)](#kurulum)
14. [Merkez sunucu](#merkez-sunucu)
15. [Şubelere güncelleme gönderme](#guncelleme)
16. [Yedek](#yedek)
17. [Özellikler](#ozellikler)
18. [Geliştirme](#gelistirme)
19. [Temel kurallar](#kurallar)
20. [Canlı kullanımdan önce](#canli)
21. [Son değişiklikler](#degisiklikler)

<a id="nerede"></a>

## 1. Nereyi değiştireceğim?

### Görünüm

| Değiştirmek istediğim | Yeri |
|---|---|
| Bütün renkler (turuncu, koyu zemin, yazı rengi) | [marka/marka.css:7](src/shared/marka/marka.css#L7 "--main: #b94d0c") |
| Yazı tipi | [marka/marka.css:2](src/shared/marka/marka.css#L2 "@font-face") |
| Ana düğmelerin rengi | [marka/marka.css:13](src/shared/marka/marka.css#L13 "button.primary {") |
| Logo | `src/shared/marka/isaret.svg` (açık zemin), `src/shared/marka/isaret-koyu.svg` (koyu zemin), `src/shared/marka/ikon.svg` (sekme simgesi) |
| Menü simgeleri | [marka/simge.js:2](src/shared/marka/simge.js#L2 "const P = {") |
| Giriş ekranı görünümü | [marka/marka.css:28](src/shared/marka/marka.css#L28 "Giriş ve kurulum: solda") |
| Sol menünün görünümü | [marka/marka.css:20](src/shared/marka/marka.css#L20 "/* Koyu yan panel */") |
| Ana Sayfa kartlarının görünümü | [public/style.css:151](src/local/public/style.css#L151 "/* Ana Sayfa */") |
| Masa kutularının renkleri | [public/style.css:162](src/local/public/style.css#L162 "/* Masa durumları */") |
| Ürün ve kategori renkleri | [public/style.css:165](src/local/public/style.css#L165 "/* Ürün ve kategori renkleri */") |
| Dar ekran (küçük kasa, tablet) düzeni | [public/style.css:172](src/local/public/style.css#L172 "/* Dar kasa ekranı") |
| Panelin görünümü | `src/central/public/panel.css` |

### Menü ve Ana Sayfa (kasa)

| Değiştirmek istediğim | Yeri |
|---|---|
| Menüdeki bir ekranın adı | [public/app.js:13](src/local/public/app.js#L13 "const VIEWS = {") |
| Satış alanındaki ekranlar ve sırası | [public/app.js:33](src/local/public/app.js#L33 "const SALES =") |
| Arka Ofis’teki ekranlar ve sırası | [public/app.js:34](src/local/public/app.js#L34 "const OFFICE =") |
| Ekranın rengi ve bir satırlık açıklaması | [public/app.js:45](src/local/public/app.js#L45 "const LOOK =") |
| Ana Sayfa’nın içeriği | [public/app.js:55](src/local/public/app.js#L55 "VIEWS.home = {") |
| Ana Sayfa’daki sayı kutuları (tahsilat, dolu masa) | [public/app.js:65](src/local/public/app.js#L65 "'Bugünkü tahsilat'") |
| Arka Ofis sayfası | [public/app.js:79](src/local/public/app.js#L79 "VIEWS.back = {") |
| Arka Ofis PIN penceresi | [public/app.js:98](src/local/public/app.js#L98 "const askOffice") |
| Arka Ofis’e girebilen yetkiler | [local/auth.js:79](src/local/auth.js#L79 "OFFICE_KEYS =") |
| Arka Ofis kilidinin sunucudaki süresi | [local/auth.js:79](src/local/auth.js#L79 "OFFICE_MIN =") |
| Cihaz türünü soran pencere | [public/app.js:156](src/local/public/app.js#L156 "Bu cihaz ne için kullanılacak?") |

### Masa ve sipariş

| Değiştirmek istediğim | Yeri |
|---|---|
| Masalar ekranı | [public/orders.js:72](src/local/public/orders.js#L72 "function renderTables(") |
| Al Götür ekranı | [public/orders.js:65](src/local/public/orders.js#L65 "export function renderTakeaway(") |
| Adisyon ekranı (ürünler solda, hesap sağda) | [public/orders.js:100](src/local/public/orders.js#L100 "function renderOrder(") |
| Kişi sayısı penceresi | [public/orders.js:80](src/local/public/orders.js#L80 "Kaç kişi?") |
| Ürün notu penceresi | [public/orders.js:198](src/local/public/orders.js#L198 "formDialog('Ürün notu'") |
| “Mutfağa gönder” düğmesi | [public/orders.js:320](src/local/public/orders.js#L320 "'Mutfağa gönder'") |
| “Hesap yazdır” düğmesi | [public/orders.js:321](src/local/public/orders.js#L321 "'Hesap yazdır'") |
| “İşlemler” penceresi (taşı, indirim, kupon) | [public/orders.js:251](src/local/public/orders.js#L251 "h('h2', {}, 'Adisyon işlemleri'") |
| İndirim penceresi | [public/orders.js:221](src/local/public/orders.js#L221 "formDialog('İndirim'") |
| Masa taşıma ve birleştirme penceresi | [public/orders.js:235](src/local/public/orders.js#L235 "dialog('Masa taşı veya birleştir'") |
| Masaya ürün eklemenin kuralı (sunucu) | [local/orders.js:361](src/local/orders.js#L361 "app.post('/api/tables/:id/items'") |
| Ürün fiyatı ve seçenek hesabı (sunucu) | [local/orders.js:154](src/local/orders.js#L154 "async function addItem(") |
| Al götür ve paket fiyatı farkı (sunucu) | [local/orders.js:146](src/local/orders.js#L146 "export const channelPrice") |
| İndirim kuralı (sunucu) | [local/orders.js:585](src/local/orders.js#L585 "app.post('/api/orders/:id/discount'") |
| Masa taşıma kuralı (sunucu) | [local/orders.js:609](src/local/orders.js#L609 "app.post('/api/orders/:id/move'") |

### Mutfak, ödeme ve kasa

| Değiştirmek istediğim | Yeri |
|---|---|
| Mutfak ekranı | [public/orders.js:435](src/local/public/orders.js#L435 "export function renderKitchen(") |
| Mutfağa gönderme kuralı (sunucu) | [local/orders.js:51](src/local/orders.js#L51 "async function sendToKitchen(") |
| Ödeme penceresi | [public/orders.js:330](src/local/public/orders.js#L330 "function payDialog(") |
| Tek dokunuşla Nakit / Kart | [public/orders.js:289](src/local/public/orders.js#L289 "const quickPay =") |
| Ödemeler ve iade penceresi | [public/orders.js:402](src/local/public/orders.js#L402 "export function paymentsDialog(") |
| Ödeme kuralı (sunucu) | [local/orders.js:643](src/local/orders.js#L643 "app.post('/api/orders/:id/payments'") |
| Hesabın kapanması (sunucu) | [local/orders.js:72](src/local/orders.js#L72 "async function closeOrder(") |
| İade kuralı (sunucu) | [local/orders.js:689](src/local/orders.js#L689 "app.post('/api/payments/:id/refund'") |
| Kasa ekranı | [public/cash.js:11](src/local/public/cash.js#L11 "export function render(") |
| Kasa kapatma penceresi | [public/cash.js:26](src/local/public/cash.js#L26 "formDialog('Kasayı kapat'") |
| Kasa kapatma hesabı (sunucu) | [local/cash.js:55](src/local/cash.js#L55 "app.post('/api/cash/close'") |
| Gün Sonu ekranı | [public/cash.js:86](src/local/public/cash.js#L86 "export async function loadReport(") |

### Fiş ve yazıcı

| Değiştirmek istediğim | Yeri |
|---|---|
| Hesap fişinin içeriği | [local/printing.js:24](src/local/printing.js#L24 "export async function receipt(") |
| Mutfak fişinin içeriği | [local/printing.js:11](src/local/printing.js#L11 "export function kitchenTicket(") |
| Yazıcı komutları ve Türkçe karakterler | [local/printing.js:48](src/local/printing.js#L48 "export function toEscPos(") |
| Hangi fiş hangi yazıcıya gider | [local/printing.js:75](src/local/printing.js#L75 "export async function queueKitchen(") |
| Yazıcı ayar penceresi | [public/admin.js:213](src/local/public/admin.js#L213 "head('Fiş yazıcıları'") |

### Paket, müşteri, rezervasyon ve gelen sipariş

| Değiştirmek istediğim | Yeri |
|---|---|
| Paket Servis ekranı | [public/modules.js:111](src/local/public/modules.js#L111 "export const delivery = {") |
| Kuryeye verme penceresi | [public/modules.js:118](src/local/public/modules.js#L118 "formDialog('Kuryeye ver'") |
| Müşteriler ekranı | [public/modules.js:51](src/local/public/modules.js#L51 "export const customers = {") |
| Müşteri kayıt penceresi | [public/modules.js:18](src/local/public/modules.js#L18 "export function editCustomer(") |
| Rezervasyon ekranı | [public/modules.js:136](src/local/public/modules.js#L136 "export const reservations = {") |
| Gelen siparişler penceresi | [public/modules.js:318](src/local/public/modules.js#L318 "export const showIncoming") |
| Gelen siparişi onaylama kuralı (sunucu) | [local/orders.js:270](src/local/orders.js#L270 "export const acceptIncoming") |
| Sipariş kaynaklarının adları (Yemeksepeti, Getir...) | [public/modules.js:14](src/local/public/modules.js#L14 "export const SOURCES") |
| Arayan müşteri penceresi | [public/app.js:255](src/local/public/app.js#L255 "dialog('Gelen arama'") |

### Arka Ofis

| Değiştirmek istediğim | Yeri |
|---|---|
| Menü ekranı | [public/admin.js:70](src/local/public/admin.js#L70 "export function renderMenu(") |
| Excel’den menü yükleme | [public/admin.js:30](src/local/public/admin.js#L30 "function importMenu("), kuralı [local/menu-import.js:7](src/local/menu-import.js#L7 "export function parseTable") |
| Toplu fiyat değişikliği | [public/admin.js:43](src/local/public/admin.js#L43 "function bulkPrices("), hesabı [local/fiyat.js:8](src/local/fiyat.js#L8 "export function newPrice(") |
| Kampanyalar | [public/modules.js:351](src/local/public/modules.js#L351 "export function campaignPanel(") |
| Kuponlar | [public/modules.js:339](src/local/public/modules.js#L339 "export function voucherPanel(") |
| Stok ekranı | [public/modules.js:179](src/local/public/modules.js#L179 "export const stock = {") |
| Reçete penceresi | [public/modules.js:198](src/local/public/modules.js#L198 "reçetesi`") |
| Reçeteden stok düşme (sunucu) | [local/stock.js:12](src/local/stock.js#L12 "export async function consumeStock(") |
| Alış ve gider ekranı | `src/local/public/ofis.js`, sunucu `src/local/tedarik.js` |
| Vardiya, puantaj, zimmet | `src/local/public/personel.js`, sunucu `src/local/personel.js` |
| Bordro hesabı | `src/shared/bordro.js`, ekranı `src/local/public/bordro.js` |
| Ayrıntılı raporlar | [public/modules.js:279](src/local/public/modules.js#L279 "export async function loadAnalysis("), sunucu [local/reports.js:64](src/local/reports.js#L64 "app.get('/api/reports/range'") |
| Ayarlar sekmeleri | [public/admin.js:121](src/local/public/admin.js#L121 "export function renderSettings(") |
| Hangi ayar hangi sekmede | [public/admin.js:120](src/local/public/admin.js#L120 "const TAB_OF =") |
| Genel ayarlar penceresi | [public/admin.js:166](src/local/public/admin.js#L166 "formDialog('Genel ayarlar'") |
| Servis ayarları penceresi | [public/admin.js:179](src/local/public/admin.js#L179 "formDialog('Servis ayarları'") |
| Ayarların başlangıç değerleri | [local/lib.js:27](src/local/lib.js#L27 "export const DEFAULT_SETTINGS") |
| Lisans ekranı | `src/local/public/lisans.js` |
| Kasanın bağlanacağı merkez adresi | [local/lisans.js:12](src/local/lisans.js#L12 "export const CENTRAL") |
| Deneme ve ek süre (gün) | [local/lisans.js:13](src/local/lisans.js#L13 "export const TRIAL_DAYS") |

### Kurucu ve firma paneli

| Değiştirmek istediğim | Yeri |
|---|---|
| Panel menüsünün sırası ve başlıkları | [public/panel.js:174](src/central/public/panel.js#L174 "const GROUPS =") |
| Giriş ekranı | [public/panel.js:32](src/central/public/panel.js#L32 "function loginPage(") |
| Lisans fiyat listesi penceresi | [public/kurucu.js:109](src/central/public/kurucu.js#L109 "form('Fiyat listesi") |
| Lisans üretme penceresi | [public/kurucu.js:103](src/central/public/kurucu.js#L103 "form('Lisans üret'") |
| Satış, KDV ve vade kuralları (sunucu) | [central/satis.js:7](src/central/satis.js#L7 "VAT =") |
| Aylık fatura kesme (sunucu) | [central/satis.js:47](src/central/satis.js#L47 "export async function issueMonthly(") |
| Firma ekleme penceresi | [public/panel.js:79](src/central/public/panel.js#L79 "form('Yeni firma'") |
| Firmanın görebileceği bölümler | [central/kullanici.js:12](src/central/kullanici.js#L12 "export const COMPANY_SECTIONS") |
| Yeni panel adresinin hangi bölüme ait olduğu | [central/kullanici.js:10](src/central/kullanici.js#L10 "const PATHS =") |
| Raporlar ekranı | `src/central/ortak/rapor.js`, hesabı `src/central/rapor.js` |
| Patronun telefon sayfası | `src/central/patron/patron.js` |

### Müşterinin gördüğü sayfalar

| Değiştirmek istediğim | Yeri |
|---|---|
| QR menü, web sipariş ve kiosk sayfası | `src/shared/menu-page/menu.js`, görünümü `src/shared/menu-page/index.html` |
| Salon ekranları (sipariş numarası, menü) | `src/local/public/ekran/ekran.js` |
| Kasadaki Yardım sayfası | `src/local/public/kilavuz.html` |
| Tanıtım sayfası ve sosyal medya görselleri | `tanitim/` |

<a id="hata"></a>

## 2. Hata nerede?

| Belirti | İlk bakılacak yer | Sonra |
|---|---|---|
| Kasa hiç açılmıyor (Windows) | Windows hizmetlerinde ÇevikPOS çalışıyor mu? Günlükler `C:\ProgramData\CevikPOS` | `windows/baslatici.mjs` |
| “Veritabanı bağlantısı koptu” | PostgreSQL kapalı veya yeniden başlıyor | [shared/util.js:13](src/shared/util.js#L13 "export function createPool(") |
| PIN kabul edilmiyor | 5 hatalı denemede 1 dakika kilit: `user_credentials` | [local/auth.js:43](src/local/auth.js#L43 "async function verifyPin(") |
| Arka Ofis sürekli kilitleniyor | Süre: [local/auth.js:79](src/local/auth.js#L79 "OFFICE_MIN =") | [public/app.js:117](src/local/public/app.js#L117 "state.onOffice =") |
| Ekran menüde görünmüyor | Rolün yetkisi (bölüm 6), stokta ayrıca lisans modülü | [public/app.js:13](src/local/public/app.js#L13 "const VIEWS = {") |
| “Bu bölüm için yetkiniz yok” (panel) | Kullanıcının bölümleri | [central/kullanici.js:10](src/central/kullanici.js#L10 "const PATHS =") |
| Ödeme alınamıyor | Kasa açık mı? `require_shift` ayarı | [local/orders.js:643](src/local/orders.js#L643 "app.post('/api/orders/:id/payments'") |
| Ödeme yazarkasada takıldı | `fiscal_jobs` tablosu, Kasa ekranındaki yazarkasa bölümü | `src/local/okc/index.js` |
| Sipariş mutfakta görünmüyor | “Mutfağa gönder” basıldı mı? `order_items.sent_at` | [local/orders.js:51](src/local/orders.js#L51 "async function sendToKitchen(") |
| Fiş çıkmıyor | Yazıcının IP adresi ve portu, “Basılamayan fişler” penceresi, `print_jobs` | [local/printing.js:113](src/local/printing.js#L113 "export async function printOnce(") |
| Satışlar merkeze gitmiyor | Sağ üstteki “kayıt sırada” sayısı, `outbox` tablosu | [local/sync.js:85](src/local/sync.js#L85 "export async function syncOnce(") |
| Web veya platform siparişi kasaya düşmüyor | Merkezde `web_orders`, kasada `incoming_orders` | [local/inbox.js:87](src/local/inbox.js#L87 "export async function pollInbox(") |
| Yemeksepeti, Getir, Trendyol hatası | Panel > Yemek platformları | `src/central/platform/index.js` |
| QR Menü sitesine menü gitmiyor | Ayarlar > Bağlantılar > QR Menü sitesi | `src/local/qrmenu/index.js` |
| Kasa toplamı tutmuyor | `cash_shifts`, `cash_movements`, `payments` | [local/cash.js:5](src/local/cash.js#L5 "const summary =") |
| Stok eksiye düştü veya düşmedi | Ürünün reçetesi, `stock_moves` | [local/stock.js:12](src/local/stock.js#L12 "export async function consumeStock(") |
| Aktivasyon kodu çalışmıyor | Kod 14 gün ve tek kullanımlık: `activations` | `src/central/aktivasyon.js` |
| Menü ve fiyat düzenleme kapandı | Lisans veya ödeme süresi geçti | [local/lisans.js:17](src/local/lisans.js#L17 "export async function licenseState(") |
| Fatura çıkmadı | Modülün başlangıç ayı: `branch_modules.bill_from` | [central/satis.js:47](src/central/satis.js#L47 "export async function issueMonthly(") |
| Güncelleme gelmiyor | Şube pilot mu, sürüm herkese açıldı mı? Kasa kapalı ve açık adisyon yok mu? | `src/local/updater.js` |
| Plesk: “NPM install gerekiyor” veya “Merkez açılamadı” | Ekrandaki neden ve `App_Data/hata.txt` | `src/plesk/server.js` |
| Plesk: önizleme açılmıyor | Merkez kurulduysa kapanır, bu normaldir | `src/plesk/onizleme.js` |
| GitHub’daki işler başlamıyor | GitHub > Settings > Billing | `.github/workflows/` |

<a id="ekranlar"></a>

## 3. Ekran haritası

### Kasa (`http://KASA-IP:3000`)

| Ekran | Görünümü | Sunucusu | Yetki | Tabloları |
|---|---|---|---|---|
| Ana Sayfa | [public/app.js:55](src/local/public/app.js#L55 "VIEWS.home = {") | `src/local/orders.js` |  | `orders` |
| Satış > Masalar | [public/orders.js:72](src/local/public/orders.js#L72 "function renderTables(") | `src/local/orders.js` |  | `dining_tables`, `orders` |
| Satış > Al Götür | [public/orders.js:65](src/local/public/orders.js#L65 "export function renderTakeaway(") | `src/local/orders.js` | `order` | `orders` |
| Satış > Paket Servis | [public/modules.js:111](src/local/public/modules.js#L111 "export const delivery = {") | `src/local/orders.js` | `order` | `orders`, `courier_jobs` |
| Satış > Mutfak | [public/orders.js:435](src/local/public/orders.js#L435 "export function renderKitchen(") | `src/local/orders.js` |  | `order_items` |
| Satış > Kasa | [public/cash.js:11](src/local/public/cash.js#L11 "export function render(") | `src/local/cash.js` | `payment` | `cash_shifts`, `cash_movements` |
| Satış > Rezervasyon | [public/modules.js:136](src/local/public/modules.js#L136 "export const reservations = {") | `src/local/extras.js` | `order` | `reservations` |
| Satış > Müşteriler | [public/modules.js:51](src/local/public/modules.js#L51 "export const customers = {") | `src/local/customers.js` | `customers` | `customers`, `customer_ledger` |
| Satış > Vardiyam | [public/personel.js:13](src/local/public/personel.js#L13 "export const staff = {") | `src/local/personel.js` | Personel yetkisi olmayanlar | `shift_plans`, `time_entries` |
| Arka Ofis > Menü | [public/admin.js:70](src/local/public/admin.js#L70 "export function renderMenu(") | `src/local/admin.js` | `menu` | `products`, `categories`, `campaigns` |
| Arka Ofis > Stok | [public/modules.js:179](src/local/public/modules.js#L179 "export const stock = {") | `src/local/stock.js` | `stock` | `ingredients`, `recipe_items`, `stock_moves` |
| Arka Ofis > Alış ve gider | [public/ofis.js:37](src/local/public/ofis.js#L37 "export const office = {") | `src/local/tedarik.js` | `finance` | `suppliers`, `purchases`, `expenses` |
| Arka Ofis > Personel | [public/personel.js:13](src/local/public/personel.js#L13 "export const staff = {") | `src/local/personel.js` | `staff` | `shift_plans`, `payslips` |
| Arka Ofis > Gün Sonu | [public/cash.js:86](src/local/public/cash.js#L86 "export async function loadReport(") | `src/local/cash.js` | `reports` | `payments`, `orders` |
| Arka Ofis > Ayrıntılı raporlar | [public/modules.js:279](src/local/public/modules.js#L279 "export async function loadAnalysis(") | `src/local/reports.js` | `reports` | `payments`, `orders` |
| Arka Ofis > Ayarlar (6 sekme) | [public/admin.js:121](src/local/public/admin.js#L121 "export function renderSettings(") | `src/local/admin.js` | Sahip; “Masalar ve tablet” için `tables` | `settings`, `users`, `roles`, `printers` |
| Arka Ofis > Lisans | [public/lisans.js:22](src/local/public/lisans.js#L22 "export const license = {") | `src/local/lisans.js` | Sahip | `devices`, `settings` |
| Salon ekranları (`/ekran/`) | `src/local/public/ekran/ekran.js` | `src/local/ekran.js` | Giriş istemez | `orders` |
| Kiosk (`/kiosk/`) | `src/shared/menu-page/menu.js` | `src/local/extras.js` | Giriş istemez | `incoming_orders` |

### Kurucu paneli (`/kurucu/`) ve firma paneli (`/`)

İki panel aynı dosyaları kullanır; kimin neyi göreceğini [public/panel.js:174](src/central/public/panel.js#L174 "const GROUPS =") ve [central/kullanici.js:13](src/central/kullanici.js#L13 "const COMPANY_PATHS =") belirler. “Panel” sütunu ekranın hangi panelde durduğunu söyler.

| Ekran | Panel | Görünümü | Sunucusu |
|---|---|---|---|
| Takip | Kurucu | [public/kurucu.js:94](src/central/public/kurucu.js#L94 "h('h1', {}, 'Takip'") | `src/central/kurucu.js` |
| Deneme ve kurulum | Kurucu | [public/kurucu.js:81](src/central/public/kurucu.js#L81 "h('h1', {}, 'Deneme ve kurulum'") | `src/central/deneme.js` |
| Değerlendirme ve destek | Kurucu, Firma | [public/yonetim.js:74](src/central/public/yonetim.js#L74 "h('h1', {}, 'Değerlendirme ve destek'") | `src/central/yonetim.js` |
| Şubelere gönder | Kurucu, Firma | [public/yonetim.js:52](src/central/public/yonetim.js#L52 "h('h1', {}, 'Şubelere gönder'") | `src/central/yonetim.js` |
| Firmalar | Kurucu | [public/panel.js:74](src/central/public/panel.js#L74 "companies: ['Firmalar'") | `src/central/firma.js` |
| Şubeler | Kurucu | [public/panel.js:113](src/central/public/panel.js#L113 "branches: ['Şubeler'") | `src/central/app.js` |
| Lisanslar | Kurucu | [public/kurucu.js:114](src/central/public/kurucu.js#L114 "h('h1', {}, 'Lisanslar'") | `src/central/satis.js`, `src/central/kurucu.js` |
| Patronlar | Kurucu | [public/panel.js:151](src/central/public/panel.js#L151 "owners: ['Patronlar'") | `src/central/owner.js` |
| Faturalar | Kurucu | [public/kurucu.js:124](src/central/public/kurucu.js#L124 "h('h1', {}, 'Faturalar'") | `src/central/satis.js` |
| Özet | Kurucu, Firma | [public/panel.js:59](src/central/public/panel.js#L59 "summary: ['Özet'") | `src/central/app.js` |
| Raporlar | Kurucu, Firma | `src/central/ortak/rapor.js` | `src/central/rapor.js` |
| Menü ve fiyat | Firma | [public/panel.js:89](src/central/public/panel.js#L89 "menu: ['Menü ve fiyat'") | `src/central/app.js` |
| Denetim | Firma (firma kullanıcısına verilmez, biz görürüz) | [public/yonetim.js:66](src/central/public/yonetim.js#L66 "h('h1', {}, 'Denetim'") | `src/central/yonetim.js` |
| Franchise bedeli | Firma | [public/yonetim.js:82](src/central/public/yonetim.js#L82 "h('h1', {}, 'Franchise bedeli'") | `src/central/yonetim.js` |
| Yemek platformları | Kurucu | [public/panel.js:122](src/central/public/panel.js#L122 "platforms: ['Yemek platformları'") | `src/central/platform/index.js` |
| Güncellemeler | Kurucu | [public/panel.js:166](src/central/public/panel.js#L166 "releases: ['Güncellemeler'") | `src/central/releases.js` |
| Kullanıcılar | Kurucu | [public/yonetim.js:27](src/central/public/yonetim.js#L27 "h('h1', {}, 'Kullanıcılar'") | `src/central/kullanici.js` |
| Patron sayfası (`/patron/`) | Patron | `src/central/patron/patron.js` | `src/central/owner.js` |
| QR menü ve web sipariş (`/m/şube`) | Misafir | `src/shared/menu-page/menu.js` | `src/central/public-api.js` |

<a id="akis"></a>

## 4. Bir siparişin yolu

1. Garson masaya dokunur, ürünü seçer: [public/orders.js:100](src/local/public/orders.js#L100 "function renderOrder(") → [local/orders.js:361](src/local/orders.js#L361 "app.post('/api/tables/:id/items'"). Adisyon ilk üründe açılır.
2. **Mutfağa gönder**: [local/orders.js:491](src/local/orders.js#L491 "app.post('/api/orders/:id/send'") → [local/orders.js:51](src/local/orders.js#L51 "async function sendToKitchen("). Mutfak fişi sıraya girer, stok düşer.
3. Mutfak **Hazır** der: [local/orders.js:745](src/local/orders.js#L745 "app.post('/api/kitchen/:id/ready'").
4. Kasiyer ödemeyi alır: [public/orders.js:330](src/local/public/orders.js#L330 "function payDialog(") → [local/orders.js:643](src/local/orders.js#L643 "app.post('/api/orders/:id/payments'"). Borç sıfırlanınca [local/orders.js:110](src/local/orders.js#L110 "export async function settle(") hesabı kapatır.
5. Her adım aynı anda `outbox` tablosuna yazılır; [local/sync.js:85](src/local/sync.js#L85 "export async function syncOnce(") merkeze gönderir, merkez [central/app.js:88](src/central/app.js#L88 "sync.post('/events'") ile kaydeder.

Dışarıdan gelen sipariş ters yönden gelir: merkez `web_orders` → [local/inbox.js:87](src/local/inbox.js#L87 "export async function pollInbox(") → kasada `incoming_orders` → [local/orders.js:270](src/local/orders.js#L270 "export const acceptIncoming").

<a id="sik"></a>

## 5. Sık yapılan değişiklikler

| Ne | Adımlar |
|---|---|
| **Yeni ayar** | 1) [local/lib.js:27](src/local/lib.js#L27 "export const DEFAULT_SETTINGS") içine başlangıç değeri. 2) [local/admin.js:176](src/local/admin.js#L176 "app.put('/api/settings'") içine denetimi. 3) [public/admin.js:121](src/local/public/admin.js#L121 "export function renderSettings(") içine alanı. 4) `scripts/rehber.js` içinde `SETTINGS` açıklaması. |
| **Yeni ekran** | 1) Görünüm dosyası `src/local/public/` altında. 2) [public/app.js:13](src/local/public/app.js#L13 "const VIEWS = {"). 3) [public/app.js:33](src/local/public/app.js#L33 "const SALES =") veya [public/app.js:34](src/local/public/app.js#L34 "const OFFICE ="). 4) [public/app.js:45](src/local/public/app.js#L45 "const LOOK ="). |
| **Yeni tablo veya sütun** | Yayınlanmış migration dosyası değiştirilmez. Kasada `018_ad.sql`, merkezde `016_ad.sql` ile başlayan yeni dosya açın; `test/pos.test.js` içindeki dosya sayısını ve `scripts/rehber.js` içinde `TABLES` açıklamasını güncelleyin. |
| **Yeni yetki** | [local/auth.js:16](src/local/auth.js#L16 "export const PERMISSIONS"), Arka Ofis yetkisiyse [local/auth.js:79](src/local/auth.js#L79 "OFFICE_KEYS ="). |
| **Yeni panel adresi** | Ucu yazın, ilk parçasını [central/kullanici.js:10](src/central/kullanici.js#L10 "const PATHS =") içine ekleyin; firma da görecekse [central/kullanici.js:13](src/central/kullanici.js#L13 "const COMPANY_PATHS ="). |
| **Yeni yemek platformu** | `src/central/platform/` altına sürücü, [platform/index.js:10](src/central/platform/index.js#L10 "ADAPTERS") listesine kayıt, [public/modules.js:14](src/local/public/modules.js#L14 "export const SOURCES") içine adı. |
| **Yeni sürüm** | `package.json` sürümü → `npm test` → bölüm 15. |
| **Her değişiklikten sonra** | `npm run rehber` → `npm test` → [Son değişiklikler](#degisiklikler) tablosuna bir satır. |

<a id="yetkiler"></a>

## 6. Yetkiler

Roller **Ayarlar > Personel ve yetki** ekranından düzenlenir. Sahip her şeyi yapar.

<!-- otomatik:yetkiler -->

| Anahtar | Ekrandaki adı | “Onayla” seçilebilir | Yeri |
|---|---|---|---|
| `order` | Sipariş alma |  | [auth.js:17](src/local/auth.js#L17) |
| `void_new` | Mutfağa gitmemiş ürünü silme | Evet | [auth.js:18](src/local/auth.js#L18) |
| `void_sent` | Mutfağa gitmiş ürünü iptal | Evet | [auth.js:19](src/local/auth.js#L19) |
| `table_move` | Masa taşıma ve birleştirme | Evet | [auth.js:20](src/local/auth.js#L20) |
| `discount` | İndirim | Evet | [auth.js:21](src/local/auth.js#L21) |
| `comp` | İkram | Evet | [auth.js:22](src/local/auth.js#L22) |
| `price` | Adisyonda fiyat değiştirme | Evet | [auth.js:23](src/local/auth.js#L23) |
| `payment` | Ödeme alma |  | [auth.js:24](src/local/auth.js#L24) |
| `refund` | Ödeme iadesi ve düzeltme | Evet | [auth.js:25](src/local/auth.js#L25) |
| `shift` | Kasa açma ve kapama | Evet | [auth.js:26](src/local/auth.js#L26) |
| `cash_movement` | Kasaya para giriş/çıkışı | Evet | [auth.js:27](src/local/auth.js#L27) |
| `menu` | Menü ve fiyat değiştirme |  | [auth.js:28](src/local/auth.js#L28) |
| `tables` | Masa düzenini değiştirme |  | [auth.js:29](src/local/auth.js#L29) |
| `customers` | Müşteri kayıtları |  | [auth.js:30](src/local/auth.js#L30) |
| `account` | Veresiye yazma | Evet | [auth.js:31](src/local/auth.js#L31) |
| `stock` | Stok ve reçete |  | [auth.js:32](src/local/auth.js#L32) |
| `finance` | Tedarikçi, alış ve gider |  | [auth.js:33](src/local/auth.js#L33) |
| `staff` | Personel, vardiya ve hakediş |  | [auth.js:34](src/local/auth.js#L34) |
| `reports` | Raporları görme |  | [auth.js:35](src/local/auth.js#L35) |

<!-- /otomatik -->

<a id="ayarlar"></a>

## 7. Ayarlar

Hepsi kasadaki `settings` tablosundadır; **Arka Ofis > Ayarlar** içinden değişir.

<!-- otomatik:ayarlar -->

| Anahtar | Ayarlar içindeki yeri | Ne yapar | Başlangıç değeri | Yeri |
|---|---|---|---|---|
| `restaurant_name` | Genel > Genel | Restoran adı | Restoran | [lib.js:28](src/local/lib.js#L28) |
| `receipt_footer` | Genel > Genel | Fişin alt yazısı | Teşekkür ederiz | [lib.js:29](src/local/lib.js#L29) |
| `auto_lock_minutes` | Genel > Genel | Kaç dakika dokunulmazsa PIN istesin | 5 | [lib.js:30](src/local/lib.js#L30) |
| `office_lock` | Genel > Genel | Arka ofise girerken PIN sorulsun | açık | [lib.js:31](src/local/lib.js#L31) |
| `require_shift` | Genel > Genel | Kasa açılmadan ödeme alınmasın | açık | [lib.js:32](src/local/lib.js#L32) |
| `void_reasons` | Genel > Genel | İptal sebepleri | liste | [lib.js:33](src/local/lib.js#L33) |
| `kitchen_printer_id` | Genel > Genel | Genel mutfak yazıcısı | boş | [lib.js:34](src/local/lib.js#L34) |
| `receipt_printer_id` | Genel > Genel | Hesap fişi yazıcısı | boş | [lib.js:35](src/local/lib.js#L35) |
| `loyalty_percent` | Genel > Sadakat | Kazanılan puan oranı | 0 | [lib.js:36](src/local/lib.js#L36) |
| `meal_cards` | Genel > Genel | Yemek kartları | liste | [lib.js:37](src/local/lib.js#L37) |
| `backup_dir2` | Genel > Genel | İkinci yedek klasörü | boş | [lib.js:38](src/local/lib.js#L38) |
| `fiscal_tracking` | Genel > Genel | Fişi kesilmeyen adisyonlar gösterilsin | açık | [lib.js:39](src/local/lib.js#L39) |
| `caller_device` | Bağlantılar > Arayan numara | Arayan numara cihazı | boş | [lib.js:40](src/local/lib.js#L40) |
| `fiscal_device` | Bağlantılar > Yazarkasa | Yazarkasa türü | boş | [lib.js:41](src/local/lib.js#L41) |
| `fiscal_sections` | Bağlantılar > Yazarkasa | KDV oranına göre kısım no | boş | [lib.js:42](src/local/lib.js#L42) |
| `invoice_limit` | Bağlantılar > Yazarkasa | Fiş yerine fatura kesilecek tutar | 1200000 | [lib.js:43](src/local/lib.js#L43) |
| `account_codes` | Ayrıntılı raporlar > Hesap kodları | Yevmiye fişindeki hesap kodları | liste | [lib.js:44](src/local/lib.js#L44) |
| `privacy_text` | Genel > Genel | KVKK aydınlatma metni | boş | [lib.js:45](src/local/lib.js#L45) |
| `central_manage` | Genel > Genel | Merkez personel ve ayar gönderebilsin | kapalı | [lib.js:46](src/local/lib.js#L46) |
| `kiosk_enabled` | Genel > Genel | Kiosk ekranı açık | kapalı | [lib.js:47](src/local/lib.js#L47) |
| `qr_ordering` | Genel > Genel | Masadaki karekoddan sipariş | kapalı | [lib.js:48](src/local/lib.js#L48) |
| `web_ordering` | Genel > Genel | Web menüden sipariş | kapalı | [lib.js:49](src/local/lib.js#L49) |
| `quick_pay` | Genel > Servis | Adisyonda tek dokunuşla Nakit/Kart | kapalı | [lib.js:50](src/local/lib.js#L50) |
| `quick_notes` | Genel > Servis | Hazır ürün notları | liste | [lib.js:51](src/local/lib.js#L51) |
| `ask_guests` | Genel > Servis | Masa açılırken kişi sayısı sor | kapalı | [lib.js:52](src/local/lib.js#L52) |
| `serve_tracking` | Genel > Servis | Hazır ürünü garsona bildir | kapalı | [lib.js:53](src/local/lib.js#L53) |
| `display_enabled` | Genel > Servis | Salon ekranları açık | kapalı | [lib.js:54](src/local/lib.js#L54) |
| `online_reservations` | Genel > Servis | Web’den rezervasyon talebi | kapalı | [lib.js:55](src/local/lib.js#L55) |
| `receipt_survey` | Genel > Servis | Fişe değerlendirme karekodu | kapalı | [lib.js:56](src/local/lib.js#L56) |
| `cancel_printer_id` | Genel > Servis | İptal fişinin yazıcısı | boş | [lib.js:57](src/local/lib.js#L57) |
| `auto_delivered_minutes` | Genel > Servis | Paket kendiliğinden teslim sayılsın | 0 | [lib.js:58](src/local/lib.js#L58) |
| `scale_prefix` | Genel > Servis | Terazi barkodunun ön eki | 27 | [lib.js:59](src/local/lib.js#L59) |
| `currencies` | Genel > Servis | Döviz kurları | boş | [lib.js:60](src/local/lib.js#L60) |
| `loyalty_tiers` | Genel > Sadakat | Müşteri seviyeleri | boş | [lib.js:61](src/local/lib.js#L61) |
| `stamp_every` | Genel > Sadakat | Damga kartı: kaç üründe bir ikram | 0 | [lib.js:62](src/local/lib.js#L62) |
| `stamp_category_id` | Genel > Sadakat | Damganın geçtiği kategori | boş | [lib.js:62](src/local/lib.js#L62) |

<!-- /otomatik -->

<a id="tablolar"></a>

## 8. Veritabanı tabloları

“Kurulduğu yer” tablonun bütün sütunlarını gösterir; “Sonradan eklenen” sonraki değişikliklerin dosya numarasıdır.

<details>
<summary><b>Kasa tabloları</b></summary>

<!-- otomatik:tablolar-kasa -->

| Tablo | Ne tutar | Kurulduğu yer | Sonradan eklenen |
|---|---|---|---|
| `assets` | Demirbaş ve zimmet | [011_satis_arkaofis.sql:101](src/local/migrations/011_satis_arkaofis.sql#L101) |  |
| `audit_log` | İşlem kaydı: kim, ne zaman, ne yaptı | [002_personel_kasa_yazici.sql:30](src/local/migrations/002_personel_kasa_yazici.sql#L30) |  |
| `balance_links` | Müşteriye gönderilen bakiye bağlantıları | [012_depo_bordro.sql:38](src/local/migrations/012_depo_bordro.sql#L38) |  |
| `bill_prints` | Hesap yazdırma kayıtları | [014_fiyat_plani.sql:12](src/local/migrations/014_fiyat_plani.sql#L12) |  |
| `campaigns` | Kampanyalar | [003_moduller.sql:51](src/local/migrations/003_moduller.sql#L51) |  |
| `cash_movements` | Kasaya giren ve çıkan para | [002_personel_kasa_yazici.sql:79](src/local/migrations/002_personel_kasa_yazici.sql#L79) |  |
| `cash_shifts` | Kasa açılış ve kapanışları | [002_personel_kasa_yazici.sql:70](src/local/migrations/002_personel_kasa_yazici.sql#L70) |  |
| `categories` | Menü kategorileri | [001_ilk_surum.sql:3](src/local/migrations/001_ilk_surum.sql#L3) | [002](src/local/migrations/002_personel_kasa_yazici.sql#L90), [004](src/local/migrations/004_menu_dili.sql#L1), [011](src/local/migrations/011_satis_arkaofis.sql#L9), [012](src/local/migrations/012_depo_bordro.sql#L11) |
| `checklist_photos` | Kontrol fotoğrafları | [012_depo_bordro.sql:32](src/local/migrations/012_depo_bordro.sql#L32) |  |
| `checklist_runs` | Doldurulan listeler | [011_satis_arkaofis.sql:109](src/local/migrations/011_satis_arkaofis.sql#L109) |  |
| `checklists` | Kontrol listeleri | [011_satis_arkaofis.sql:105](src/local/migrations/011_satis_arkaofis.sql#L105) |  |
| `courier_jobs` | Kurye firması çağrıları | [009_efatura_kurye.sql:22](src/local/migrations/009_efatura_kurye.sql#L22) |  |
| `customer_addresses` | Müşteri adresleri | [003_moduller.sql:8](src/local/migrations/003_moduller.sql#L8) |  |
| `customer_ledger` | Veresiye, kapora ve kart bakiyesi hareketleri | [003_moduller.sql:14](src/local/migrations/003_moduller.sql#L14) |  |
| `customers` | Müşteriler | [003_moduller.sql:2](src/local/migrations/003_moduller.sql#L2) | [011](src/local/migrations/011_satis_arkaofis.sql#L31) |
| `depot_moves` | Depolar arası taşıma | [012_depo_bordro.sql:13](src/local/migrations/012_depo_bordro.sql#L13) |  |
| `depot_stock` | Depo bazında miktar | [012_depo_bordro.sql:6](src/local/migrations/012_depo_bordro.sql#L6) |  |
| `depots` | Depolar | [012_depo_bordro.sql:2](src/local/migrations/012_depo_bordro.sql#L2) |  |
| `devices` | Giriş yapılan cihazlar ve türleri | [015_cihazlar.sql:2](src/local/migrations/015_cihazlar.sql#L2) | [016](src/local/migrations/016_cihaz_turu.sql#L2) |
| `dining_tables` | Masalar ve alanlar (Salon, Bahçe) | [001_ilk_surum.sql:18](src/local/migrations/001_ilk_surum.sql#L18) | [002](src/local/migrations/002_personel_kasa_yazici.sql#L92) |
| `ebills` | e-Adisyon | [011_satis_arkaofis.sql:124](src/local/migrations/011_satis_arkaofis.sql#L124) |  |
| `expenses` | Giderler | [011_satis_arkaofis.sql:58](src/local/migrations/011_satis_arkaofis.sql#L58) |  |
| `fiscal_jobs` | Yazarkasaya giden işlemler | [007_yazarkasa.sql:3](src/local/migrations/007_yazarkasa.sql#L3) |  |
| `incoming_orders` | QR, web, kiosk ve platformdan gelen siparişler | [003_moduller.sql:72](src/local/migrations/003_moduller.sql#L72) | [008](src/local/migrations/008_platform.sql#L2), [010](src/local/migrations/010_eksik_urun.sql#L2) |
| `ingredient_recipes` | Yarı mamul reçeteleri | [011_satis_arkaofis.sql:69](src/local/migrations/011_satis_arkaofis.sql#L69) |  |
| `ingredients` | Stok malzemeleri | [003_moduller.sql:29](src/local/migrations/003_moduller.sql#L29) | [011](src/local/migrations/011_satis_arkaofis.sql#L67), [012](src/local/migrations/012_depo_bordro.sql#L18) |
| `integrations` | Dış servis anahtarları | [009_efatura_kurye.sql:2](src/local/migrations/009_efatura_kurye.sql#L2) |  |
| `invoices` | e-Fatura ve e-Arşiv | [009_efatura_kurye.sql:5](src/local/migrations/009_efatura_kurye.sql#L5) |  |
| `messages` | Merkezden gelen duyurular ve çağrılar | [011_satis_arkaofis.sql:116](src/local/migrations/011_satis_arkaofis.sql#L116) |  |
| `order_items` | Adisyondaki ürünler ve mutfak durumu | [001_ilk_surum.sql:39](src/local/migrations/001_ilk_surum.sql#L39) | [002](src/local/migrations/002_personel_kasa_yazici.sql#L107), [003](src/local/migrations/003_moduller.sql#L88), [010](src/local/migrations/010_eksik_urun.sql#L4), [011](src/local/migrations/011_satis_arkaofis.sql#L10) |
| `orders` | Adisyonlar: masa, al götür, paket | [001_ilk_surum.sql:25](src/local/migrations/001_ilk_surum.sql#L25) | [002](src/local/migrations/002_personel_kasa_yazici.sql#L94), [003](src/local/migrations/003_moduller.sql#L89), [005](src/local/migrations/005_mali_etkinlik.sql#L2), [011](src/local/migrations/011_satis_arkaofis.sql#L27) |
| `outbox` | Merkeze gönderilmeyi bekleyen kayıtlar | [001_ilk_surum.sql:70](src/local/migrations/001_ilk_surum.sql#L70) |  |
| `payments` | Ödemeler; iade eksi tutarlı satırdır | [001_ilk_surum.sql:57](src/local/migrations/001_ilk_surum.sql#L57) | [002](src/local/migrations/002_personel_kasa_yazici.sql#L114), [003](src/local/migrations/003_moduller.sql#L86) |
| `payroll_openings` | Devreden vergi matrahı | [013_bordro_duzeltme.sql:2](src/local/migrations/013_bordro_duzeltme.sql#L2) |  |
| `payroll_profiles` | Personelin bordro bilgisi | [012_depo_bordro.sql:23](src/local/migrations/012_depo_bordro.sql#L23) | [013](src/local/migrations/013_bordro_duzeltme.sql#L4) |
| `payroll_years` | Yıllık bordro oranları | [012_depo_bordro.sql:22](src/local/migrations/012_depo_bordro.sql#L22) |  |
| `payslips` | Bordrolar | [012_depo_bordro.sql:27](src/local/migrations/012_depo_bordro.sql#L27) |  |
| `points_ledger` | Puan hareketleri | [003_moduller.sql:21](src/local/migrations/003_moduller.sql#L21) |  |
| `price_plans` | Toplu ve ileri tarihli fiyat değişiklikleri | [014_fiyat_plani.sql:2](src/local/migrations/014_fiyat_plani.sql#L2) |  |
| `print_jobs` | Basılacak ve basılamayan fişler | [002_personel_kasa_yazici.sql:57](src/local/migrations/002_personel_kasa_yazici.sql#L57) |  |
| `printers` | Yazıcılar | [002_personel_kasa_yazici.sql:49](src/local/migrations/002_personel_kasa_yazici.sql#L49) | [011](src/local/migrations/011_satis_arkaofis.sql#L16) |
| `product_images` | Ürün fotoğrafları | [006_urun_gorseli.sql:1](src/local/migrations/006_urun_gorseli.sql#L1) |  |
| `products` | Ürünler: fiyat, KDV, seçenekler, tükendi | [001_ilk_surum.sql:9](src/local/migrations/001_ilk_surum.sql#L9) | [002](src/local/migrations/002_personel_kasa_yazici.sql#L91), [003](src/local/migrations/003_moduller.sql#L84), [004](src/local/migrations/004_menu_dili.sql#L2), [011](src/local/migrations/011_satis_arkaofis.sql#L2) |
| `purchases` | Alış faturaları | [011_satis_arkaofis.sql:44](src/local/migrations/011_satis_arkaofis.sql#L44) |  |
| `recipe_items` | Ürün reçeteleri | [003_moduller.sql:36](src/local/migrations/003_moduller.sql#L36) |  |
| `reservations` | Rezervasyonlar, bekleme listesi, etkinlik | [003_moduller.sql:57](src/local/migrations/003_moduller.sql#L57) | [005](src/local/migrations/005_mali_etkinlik.sql#L4), [011](src/local/migrations/011_satis_arkaofis.sql#L32) |
| `roles` | Roller, yetkiler ve indirim sınırı | [002_personel_kasa_yazici.sql:2](src/local/migrations/002_personel_kasa_yazici.sql#L2) |  |
| `sessions` | Açık oturumlar ve arka ofis kilidi | [002_personel_kasa_yazici.sql:23](src/local/migrations/002_personel_kasa_yazici.sql#L23) | [015](src/local/migrations/015_cihazlar.sql#L6), [017](src/local/migrations/017_arka_ofis.sql#L2) |
| `settings` | Ayarlar (bölüm 7) | [002_personel_kasa_yazici.sql:28](src/local/migrations/002_personel_kasa_yazici.sql#L28) |  |
| `shift_plans` | Vardiya planı | [011_satis_arkaofis.sql:96](src/local/migrations/011_satis_arkaofis.sql#L96) |  |
| `staff_payments` | Avans ve ödemeler | [011_satis_arkaofis.sql:90](src/local/migrations/011_satis_arkaofis.sql#L90) |  |
| `staff_terms` | Personel çalışma şartları | [011_satis_arkaofis.sql:86](src/local/migrations/011_satis_arkaofis.sql#L86) |  |
| `stock_moves` | Stok hareketleri | [003_moduller.sql:40](src/local/migrations/003_moduller.sql#L40) | [011](src/local/migrations/011_satis_arkaofis.sql#L73), [012](src/local/migrations/012_depo_bordro.sql#L12) |
| `supplier_ledger` | Tedarikçi borç hareketleri | [011_satis_arkaofis.sql:51](src/local/migrations/011_satis_arkaofis.sql#L51) |  |
| `suppliers` | Tedarikçiler | [011_satis_arkaofis.sql:38](src/local/migrations/011_satis_arkaofis.sql#L38) |  |
| `support_requests` | Destek talepleri | [011_satis_arkaofis.sql:119](src/local/migrations/011_satis_arkaofis.sql#L119) |  |
| `sync_state` | Merkez aktarımının kaldığı yer | [001_ilk_surum.sql:80](src/local/migrations/001_ilk_surum.sql#L80) |  |
| `time_entries` | Mesai giriş ve çıkışları | [003_moduller.sql:65](src/local/migrations/003_moduller.sql#L65) |  |
| `transfers` | Şubeler arası istek ve sevkiyat | [011_satis_arkaofis.sql:76](src/local/migrations/011_satis_arkaofis.sql#L76) |  |
| `user_credentials` | PIN özetleri ve hatalı deneme sayısı | [002_personel_kasa_yazici.sql:17](src/local/migrations/002_personel_kasa_yazici.sql#L17) |  |
| `users` | Personel | [002_personel_kasa_yazici.sql:9](src/local/migrations/002_personel_kasa_yazici.sql#L9) | [003](src/local/migrations/003_moduller.sql#L85) |
| `vouchers` | Kuponlar | [011_satis_arkaofis.sql:20](src/local/migrations/011_satis_arkaofis.sql#L20) |  |

<!-- /otomatik -->

</details>

<details>
<summary><b>Merkez tabloları</b></summary>

<!-- otomatik:tablolar-merkez -->

| Tablo | Ne tutar | Kurulduğu yer | Sonradan eklenen |
|---|---|---|---|
| `activations` | Aktivasyon kodları | [011_aktivasyon.sql:2](src/central/migrations/011_aktivasyon.sql#L2) |  |
| `audit_forms` | Denetim formları | [009_sube_yonetimi.sql:18](src/central/migrations/009_sube_yonetimi.sql#L18) |  |
| `audit_log` | Şube işlem kayıtları | [002_personel_kasa.sql:22](src/central/migrations/002_personel_kasa.sql#L22) |  |
| `audit_photos` | Denetim fotoğrafları | [010_panel_kullanici.sql:7](src/central/migrations/010_panel_kullanici.sql#L7) |  |
| `audits` | Yapılan denetimler | [009_sube_yonetimi.sql:21](src/central/migrations/009_sube_yonetimi.sql#L21) |  |
| `branch_modules` | Şubenin aylık modülleri | [014_satis.sql:9](src/central/migrations/014_satis.sql#L9) |  |
| `branch_notes` | Şubeye yazılan iç notlar | [013_kurucu.sql:4](src/central/migrations/013_kurucu.sql#L4) |  |
| `card_balances` | Müşterinin bakiye sayfası için özet | [010_panel_kullanici.sql:10](src/central/migrations/010_panel_kullanici.sql#L10) |  |
| `cash_movements` | Kasa hareketleri | [002_personel_kasa.sql:36](src/central/migrations/002_personel_kasa.sql#L36) |  |
| `cash_shifts` | Kasa açılış ve kapanışları | [002_personel_kasa.sql:29](src/central/migrations/002_personel_kasa.sql#L29) |  |
| `categories` | Şubelerden gelen kategoriler | [001_ilk_surum.sql:12](src/central/migrations/001_ilk_surum.sql#L12) | [004](src/central/migrations/004_menu_dili.sql#L1) |
| `central_settings` | Merkez ayarları | [003_siparis_guncelleme.sql:41](src/central/migrations/003_siparis_guncelleme.sql#L41) |  |
| `commands` | Şubeye gönderilen komutlar (fiyat, duyuru, ayar) | [003_siparis_guncelleme.sql:29](src/central/migrations/003_siparis_guncelleme.sql#L29) |  |
| `companies` | Firmalar (müşteriler) | [012_firma.sql:2](src/central/migrations/012_firma.sql#L2) |  |
| `dining_tables` | Şubelerden gelen masalar | [001_ilk_surum.sql:22](src/central/migrations/001_ilk_surum.sql#L22) | [002](src/central/migrations/002_personel_kasa.sql#L4) |
| `feedback` | Müşteri değerlendirmeleri | [009_sube_yonetimi.sql:6](src/central/migrations/009_sube_yonetimi.sql#L6) |  |
| `ingredients` | Stok durumu | [003_siparis_guncelleme.sql:13](src/central/migrations/003_siparis_guncelleme.sql#L13) |  |
| `installers` | Windows kurulum dosyaları | [015_kurulum.sql:2](src/central/migrations/015_kurulum.sql#L2) | [015](src/central/migrations/015_kurulum.sql#L3) |
| `invoices` | Lisans ve modül faturaları | [014_satis.sql:10](src/central/migrations/014_satis.sql#L10) |  |
| `license_plans` | Eski lisans paketleri | [013_kurucu.sql:9](src/central/migrations/013_kurucu.sql#L9) |  |
| `order_items` | Adisyon ürünleri | [001_ilk_surum.sql:34](src/central/migrations/001_ilk_surum.sql#L34) | [002](src/central/migrations/002_personel_kasa.sql#L9), [003](src/central/migrations/003_siparis_guncelleme.sql#L11), [009](src/central/migrations/009_sube_yonetimi.sql#L2) |
| `orders` | Şubelerden gelen adisyonlar | [001_ilk_surum.sql:27](src/central/migrations/001_ilk_surum.sql#L27) | [002](src/central/migrations/002_personel_kasa.sql#L5), [003](src/central/migrations/003_siparis_guncelleme.sql#L12), [009](src/central/migrations/009_sube_yonetimi.sql#L3) |
| `owner_companies` | Patronun firmaları | [012_firma.sql:12](src/central/migrations/012_firma.sql#L12) |  |
| `owner_restaurants` | Patronun şubeleri | [005_patron_abonelik.sql:7](src/central/migrations/005_patron_abonelik.sql#L7) |  |
| `owner_sessions` | Patron oturumları | [005_patron_abonelik.sql:8](src/central/migrations/005_patron_abonelik.sql#L8) |  |
| `owners` | Patron hesapları | [005_patron_abonelik.sql:6](src/central/migrations/005_patron_abonelik.sql#L6) |  |
| `panel_log` | Panelde kim ne değiştirdi | [010_panel_kullanici.sql:5](src/central/migrations/010_panel_kullanici.sql#L5) |  |
| `panel_sessions` | Panel oturumları | [013_kurucu.sql:7](src/central/migrations/013_kurucu.sql#L7) |  |
| `panel_users` | Panel kullanıcıları | [010_panel_kullanici.sql:1](src/central/migrations/010_panel_kullanici.sql#L1) | [012](src/central/migrations/012_firma.sql#L16) |
| `payments` | Ödemeler | [001_ilk_surum.sql:42](src/central/migrations/001_ilk_surum.sql#L42) | [002](src/central/migrations/002_personel_kasa.sql#L10), [003](src/central/migrations/003_siparis_guncelleme.sql#L10) |
| `platform_links` | Yemek platformu bağlantıları (anahtarlar şifreli) | [006_platform.sql:2](src/central/migrations/006_platform.sql#L2) | [007](src/central/migrations/007_platform_kimlik.sql#L2) |
| `platform_products` | Platformdaki ürün eşleşmeleri | [006_platform.sql:10](src/central/migrations/006_platform.sql#L10) |  |
| `price_items` | Fiyat listesi | [014_satis.sql:2](src/central/migrations/014_satis.sql#L2) |  |
| `product_images` | Ürün fotoğrafları | [005_patron_abonelik.sql:1](src/central/migrations/005_patron_abonelik.sql#L1) |  |
| `products` | Şubelerden gelen ürünler | [001_ilk_surum.sql:17](src/central/migrations/001_ilk_surum.sql#L17) | [002](src/central/migrations/002_personel_kasa.sql#L3), [003](src/central/migrations/003_siparis_guncelleme.sql#L8), [004](src/central/migrations/004_menu_dili.sql#L2), [009](src/central/migrations/009_sube_yonetimi.sql#L1) |
| `releases` | Şubelere gönderilen sürümler | [003_siparis_guncelleme.sql:36](src/central/migrations/003_siparis_guncelleme.sql#L36) |  |
| `restaurants` | Şubeler: anahtar, lisans, son bağlantı | [001_ilk_surum.sql:2](src/central/migrations/001_ilk_surum.sql#L2) | [002](src/central/migrations/002_personel_kasa.sql#L2), [003](src/central/migrations/003_siparis_guncelleme.sql#L6), [005](src/central/migrations/005_patron_abonelik.sql#L2), [009](src/central/migrations/009_sube_yonetimi.sql#L28), [012](src/central/migrations/012_firma.sql#L9), [013](src/central/migrations/013_kurucu.sql#L12), [014](src/central/migrations/014_satis.sql#L8) |
| `roles` | Şube rolleri | [002_personel_kasa.sql:12](src/central/migrations/002_personel_kasa.sql#L12) |  |
| `subscription_payments` | Abonelik ödemeleri | [005_patron_abonelik.sql:3](src/central/migrations/005_patron_abonelik.sql#L3) |  |
| `tickets` | Destek talepleri | [009_sube_yonetimi.sql:12](src/central/migrations/009_sube_yonetimi.sql#L12) |  |
| `users` | Şube personeli (PIN gelmez) | [002_personel_kasa.sql:17](src/central/migrations/002_personel_kasa.sql#L17) | [003](src/central/migrations/003_siparis_guncelleme.sql#L9) |
| `web_orders` | Şubeye iletilecek siparişler | [003_siparis_guncelleme.sql:20](src/central/migrations/003_siparis_guncelleme.sql#L20) | [006](src/central/migrations/006_platform.sql#L16), [008](src/central/migrations/008_eksik_urun.sql#L2) |

<!-- /otomatik -->

</details>

<a id="adresler"></a>

## 9. Bütün adresler

Ekranların sunucuya gönderdiği istekler. Yetki boşsa giriş yeterlidir ya da denetim ucun içindedir (ör. “Onayla” seviyeli işlemler).

<details>
<summary><b>Kasa adresleri</b></summary>

<!-- otomatik:adresler-kasa -->

| Adres | Yetki | Yeri |
|---|---|---|
| `GET /api/admin` | Sahip | [admin.js:116](src/local/admin.js#L116) |
| `GET /api/assets` | Personel, vardiya ve hakediş | [personel.js:92](src/local/personel.js#L92) |
| `POST /api/assets` | Personel, vardiya ve hakediş | [personel.js:93](src/local/personel.js#L93) |
| `PUT /api/assets/:id` | Personel, vardiya ve hakediş | [personel.js:94](src/local/personel.js#L94) |
| `GET /api/caller` |  | [extras.js:38](src/local/extras.js#L38) |
| `GET /api/caller-device` | Sahip | [index.js:58](src/local/arayan/index.js#L58) |
| `GET /api/campaigns` | Menü ve fiyat değiştirme | [extras.js:104](src/local/extras.js#L104) |
| `POST /api/campaigns` | Menü ve fiyat değiştirme | [extras.js:106](src/local/extras.js#L106) |
| `PUT /api/campaigns/:id` | Menü ve fiyat değiştirme | [extras.js:108](src/local/extras.js#L108) |
| `POST /api/cards` | Ödeme alma | [sadakat.js:63](src/local/sadakat.js#L63) |
| `POST /api/cards/import` | Sahip | [sadakat.js:77](src/local/sadakat.js#L77) |
| `GET /api/cash` | Ödeme alma | [cash.js:21](src/local/cash.js#L21) |
| `POST /api/cash/close` |  | [cash.js:55](src/local/cash.js#L55) |
| `POST /api/cash/movements` |  | [cash.js:42](src/local/cash.js#L42) |
| `POST /api/cash/open` |  | [cash.js:31](src/local/cash.js#L31) |
| `POST /api/categories` | Menü ve fiyat değiştirme | [admin.js:44](src/local/admin.js#L44) |
| `PUT /api/categories/:id` | Menü ve fiyat değiştirme | [admin.js:49](src/local/admin.js#L49) |
| `GET /api/checklist-photos/:id` |  | [personel.js:152](src/local/personel.js#L152) |
| `POST /api/checklist-runs/:id/photos` |  | [personel.js:142](src/local/personel.js#L142) |
| `GET /api/checklists` |  | [personel.js:111](src/local/personel.js#L111) |
| `POST /api/checklists` | Personel, vardiya ve hakediş | [personel.js:117](src/local/personel.js#L117) |
| `PUT /api/checklists/:id` | Personel, vardiya ve hakediş | [personel.js:118](src/local/personel.js#L118) |
| `POST /api/checklists/:id/runs` |  | [personel.js:124](src/local/personel.js#L124) |
| `POST /api/clock` |  | [extras.js:154](src/local/extras.js#L154) |
| `GET /api/courier` | Sipariş alma | [index.js:68](src/local/kurye/index.js#L68) |
| `GET /api/courier/settings` | Sahip | [index.js:73](src/local/kurye/index.js#L73) |
| `PUT /api/courier/settings` | Sahip | [index.js:74](src/local/kurye/index.js#L74) |
| `GET /api/customers` | Müşteri kayıtları | [customers.js:40](src/local/customers.js#L40) |
| `POST /api/customers` | Müşteri kayıtları | [customers.js:91](src/local/customers.js#L91) |
| `GET /api/customers/:id` | Müşteri kayıtları | [customers.js:57](src/local/customers.js#L57) |
| `PUT /api/customers/:id` | Müşteri kayıtları | [customers.js:92](src/local/customers.js#L92) |
| `POST /api/customers/:id/balance-link` | Müşteri kayıtları | [sadakat.js:99](src/local/sadakat.js#L99) |
| `POST /api/customers/:id/collect` | Ödeme alma | [customers.js:115](src/local/customers.js#L115) |
| `POST /api/customers/:id/deposit-refund` |  | [customers.js:23](src/local/customers.js#L23) |
| `POST /api/customers/:id/erase` | Sahip | [customers.js:95](src/local/customers.js#L95) |
| `GET /api/customers/birthdays` | Müşteri kayıtları | [sadakat.js:95](src/local/sadakat.js#L95) |
| `GET /api/customers/groups/:kind` | Müşteri kayıtları | [customers.js:49](src/local/customers.js#L49) |
| `GET /api/delivery` | Sipariş alma | [orders.js:410](src/local/orders.js#L410) |
| `GET /api/depots` | Stok ve reçete | [depo.js:8](src/local/depo.js#L8) |
| `POST /api/depots` | Stok ve reçete | [depo.js:24](src/local/depo.js#L24) |
| `PUT /api/depots/:id` | Stok ve reçete | [depo.js:25](src/local/depo.js#L25) |
| `GET /api/devices` | Sahip | [extras.js:65](src/local/extras.js#L65) |
| `POST /api/dining-tables` | Masa düzenini değiştirme | [admin.js:91](src/local/admin.js#L91) |
| `PUT /api/dining-tables/:id` | Masa düzenini değiştirme | [admin.js:102](src/local/admin.js#L102) |
| `GET /api/display/menu` |  | [ekran.js:14](src/local/ekran.js#L14) |
| `GET /api/display/orders` |  | [ekran.js:7](src/local/ekran.js#L7) |
| `POST /api/ebills/retry` | Ödeme alma | [index.js:131](src/local/efatura/index.js#L131) |
| `GET /api/efatura` | Sahip | [index.js:100](src/local/efatura/index.js#L100) |
| `PUT /api/efatura` | Sahip | [index.js:101](src/local/efatura/index.js#L101) |
| `POST /api/expenses` | Tedarikçi, alış ve gider | [tedarik.js:85](src/local/tedarik.js#L85) |
| `DELETE /api/expenses/:id` | Tedarikçi, alış ve gider | [tedarik.js:95](src/local/tedarik.js#L95) |
| `GET /api/finance` | Tedarikçi, alış ve gider | [tedarik.js:18](src/local/tedarik.js#L18) |
| `GET /api/fiscal` | Ödeme alma | [index.js:149](src/local/okc/index.js#L149) |
| `GET /api/fiscal-jobs/:id` | Ödeme alma | [index.js:167](src/local/okc/index.js#L167) |
| `POST /api/fiscal-jobs/:id/cancel` | Ödeme alma | [index.js:172](src/local/okc/index.js#L172) |
| `POST /api/fiscal-jobs/:id/resolve` | Ödeme iadesi ve düzeltme | [index.js:184](src/local/okc/index.js#L184) |
| `POST /api/fiscal/reload` | Sahip | [index.js:154](src/local/okc/index.js#L154) |
| `GET /api/incoming` | Sipariş alma | [extras.js:71](src/local/extras.js#L71) |
| `POST /api/incoming/:id/accept` | Sipariş alma | [extras.js:86](src/local/extras.js#L86) |
| `POST /api/incoming/:id/reject` | Sipariş alma | [extras.js:87](src/local/extras.js#L87) |
| `POST /api/incoming/:id/seen` | Sipariş alma | [extras.js:84](src/local/extras.js#L84) |
| `GET /api/incoming/cancelled` | Sipariş alma | [extras.js:81](src/local/extras.js#L81) |
| `POST /api/ingredients` | Stok ve reçete | [stock.js:72](src/local/stock.js#L72) |
| `PUT /api/ingredients/:id` | Stok ve reçete | [stock.js:74](src/local/stock.js#L74) |
| `POST /api/ingredients/:id/moves` | Stok ve reçete | [stock.js:92](src/local/stock.js#L92) |
| `PUT /api/ingredients/:id/ordering` | Stok ve reçete | [tedarik.js:184](src/local/tedarik.js#L184) |
| `POST /api/ingredients/:id/produce` | Stok ve reçete | [tedarik.js:137](src/local/tedarik.js#L137) |
| `PUT /api/ingredients/:id/recipe` | Stok ve reçete | [tedarik.js:124](src/local/tedarik.js#L124) |
| `POST /api/ingredients/:id/split` | Stok ve reçete | [tedarik.js:153](src/local/tedarik.js#L153) |
| `GET /api/invoices` | Ödeme alma | [index.js:124](src/local/efatura/index.js#L124) |
| `POST /api/invoices/:id/cancel` | Ödeme iadesi ve düzeltme | [index.js:162](src/local/efatura/index.js#L162) |
| `GET /api/invoices/:id/pdf` | Ödeme alma | [index.js:178](src/local/efatura/index.js#L178) |
| `POST /api/invoices/:id/retry` | Ödeme alma | [index.js:154](src/local/efatura/index.js#L154) |
| `POST /api/items/:id/${kind}` |  | [orders.js:459](src/local/orders.js#L459) |
| `POST /api/items/:id/course` | Sipariş alma | [orders.js:507](src/local/orders.js#L507) |
| `POST /api/items/:id/note` | Sipariş alma | [orders.js:446](src/local/orders.js#L446) |
| `POST /api/items/:id/price` |  | [orders.js:517](src/local/orders.js#L517) |
| `POST /api/items/:id/stamp` | Sipariş alma | [orders.js:567](src/local/orders.js#L567) |
| `GET /api/kitchen` |  | [orders.js:736](src/local/orders.js#L736) |
| `POST /api/kitchen/:id/ready` |  | [orders.js:745](src/local/orders.js#L745) |
| `POST /api/kitchen/:id/served` |  | [orders.js:755](src/local/orders.js#L755) |
| `POST /api/kitchen/:id/undo` |  | [orders.js:750](src/local/orders.js#L750) |
| `GET /api/license` | Sahip | [lisans.js:52](src/local/lisans.js#L52) |
| `POST /api/license/activate` | Sahip | [lisans.js:57](src/local/lisans.js#L57) |
| `GET /api/license/devices` | Sahip | [cihaz.js:55](src/local/cihaz.js#L55) |
| `DELETE /api/license/devices/:id` | Sahip | [cihaz.js:62](src/local/cihaz.js#L62) |
| `PUT /api/license/devices/:id` | Sahip | [cihaz.js:57](src/local/cihaz.js#L57) |
| `POST /api/login` |  | [auth.js:148](src/local/auth.js#L148) |
| `POST /api/logout` |  | [auth.js:151](src/local/auth.js#L151) |
| `GET /api/menu` |  | [admin.js:36](src/local/admin.js#L36) |
| `GET /api/menu/export` | Menü ve fiyat değiştirme | [menu-import.js:82](src/local/menu-import.js#L82) |
| `POST /api/menu/import` | Menü ve fiyat değiştirme | [menu-import.js:50](src/local/menu-import.js#L50) |
| `GET /api/messages` |  | [merkez.js:8](src/local/merkez.js#L8) |
| `POST /api/messages/seen` |  | [merkez.js:9](src/local/merkez.js#L9) |
| `GET /api/my-shifts` |  | [personel.js:14](src/local/personel.js#L14) |
| `GET /api/office` |  | [auth.js:172](src/local/auth.js#L172) |
| `POST /api/office` |  | [auth.js:176](src/local/auth.js#L176) |
| `POST /api/office/close` |  | [auth.js:182](src/local/auth.js#L182) |
| `GET /api/orders/:id` |  | [orders.js:358](src/local/orders.js#L358) |
| `POST /api/orders/:id/close` | Ödeme alma | [orders.js:676](src/local/orders.js#L676) |
| `POST /api/orders/:id/courier` | Sipariş alma | [index.js:84](src/local/kurye/index.js#L84) |
| `POST /api/orders/:id/courier/cancel` | Sipariş alma | [index.js:119](src/local/kurye/index.js#L119) |
| `POST /api/orders/:id/courier/ready` | Sipariş alma | [index.js:118](src/local/kurye/index.js#L118) |
| `POST /api/orders/:id/customer` | Müşteri kayıtları | [orders.js:396](src/local/orders.js#L396) |
| `POST /api/orders/:id/delivery` | Sipariş alma | [orders.js:428](src/local/orders.js#L428) |
| `POST /api/orders/:id/discount` |  | [orders.js:585](src/local/orders.js#L585) |
| `POST /api/orders/:id/fire` | Sipariş alma | [orders.js:499](src/local/orders.js#L499) |
| `POST /api/orders/:id/fiscal` | Ödeme alma | [orders.js:345](src/local/orders.js#L345) |
| `POST /api/orders/:id/fiscal-payments` | Ödeme alma | [index.js:155](src/local/okc/index.js#L155) |
| `POST /api/orders/:id/fiscal-receipt` | Ödeme alma | [index.js:162](src/local/okc/index.js#L162) |
| `POST /api/orders/:id/info` | Sipariş alma | [orders.js:535](src/local/orders.js#L535) |
| `POST /api/orders/:id/invoice` | Ödeme alma | [index.js:136](src/local/efatura/index.js#L136) |
| `POST /api/orders/:id/items` | Sipariş alma | [orders.js:387](src/local/orders.js#L387) |
| `POST /api/orders/:id/move` |  | [orders.js:609](src/local/orders.js#L609) |
| `POST /api/orders/:id/payments` | Ödeme alma | [orders.js:643](src/local/orders.js#L643) |
| `POST /api/orders/:id/receipt` |  | [orders.js:724](src/local/orders.js#L724) |
| `POST /api/orders/:id/send` | Sipariş alma | [orders.js:491](src/local/orders.js#L491) |
| `POST /api/orders/:id/voucher` | Sipariş alma | [orders.js:552](src/local/orders.js#L552) |
| `GET /api/orders/closed` | Ödeme alma | [orders.js:337](src/local/orders.js#L337) |
| `POST /api/payments/:id/refund` |  | [orders.js:689](src/local/orders.js#L689) |
| `GET /api/payroll` | Personel, vardiya ve hakediş | [personel.js:44](src/local/personel.js#L44) |
| `PUT /api/payroll-years/:year` | Sahip | [bordro.js:21](src/local/bordro.js#L21) |
| `GET /api/payslips` | Personel, vardiya ve hakediş | [bordro.js:14](src/local/bordro.js#L14) |
| `POST /api/payslips` | Personel, vardiya ve hakediş | [bordro.js:42](src/local/bordro.js#L42) |
| `DELETE /api/payslips/:id` | Personel, vardiya ve hakediş | [bordro.js:65](src/local/bordro.js#L65) |
| `GET /api/payslips/export` | Personel, vardiya ve hakediş | [bordro.js:75](src/local/bordro.js#L75) |
| `GET /api/price-plans` | Menü ve fiyat değiştirme | [fiyat.js:55](src/local/fiyat.js#L55) |
| `POST /api/price-plans` | Menü ve fiyat değiştirme | [fiyat.js:58](src/local/fiyat.js#L58) |
| `POST /api/price-plans/:id/:action` | Menü ve fiyat değiştirme | [fiyat.js:68](src/local/fiyat.js#L68) |
| `POST /api/price-plans/preview` | Menü ve fiyat değiştirme | [fiyat.js:57](src/local/fiyat.js#L57) |
| `POST /api/print-jobs/dismiss` |  | [admin.js:236](src/local/admin.js#L236) |
| `POST /api/print-jobs/retry` |  | [admin.js:232](src/local/admin.js#L232) |
| `POST /api/printers` | Sahip | [admin.js:223](src/local/admin.js#L223) |
| `PUT /api/printers/:id` | Sahip | [admin.js:225](src/local/admin.js#L225) |
| `POST /api/printers/:id/test` | Sahip | [admin.js:227](src/local/admin.js#L227) |
| `GET /api/production` | Stok ve reçete | [tedarik.js:123](src/local/tedarik.js#L123) |
| `POST /api/products` | Menü ve fiyat değiştirme | [admin.js:71](src/local/admin.js#L71) |
| `PUT /api/products/:id` | Menü ve fiyat değiştirme | [admin.js:72](src/local/admin.js#L72) |
| `PUT /api/products/:id/image` | Menü ve fiyat değiştirme | [admin.js:74](src/local/admin.js#L74) |
| `PUT /api/products/:id/recipe` | Stok ve reçete | [stock.js:79](src/local/stock.js#L79) |
| `POST /api/products/:id/remaining` | Sipariş alma | [admin.js:85](src/local/admin.js#L85) |
| `POST /api/products/:id/sold-out` | Sipariş alma | [admin.js:81](src/local/admin.js#L81) |
| `GET /api/public/images/:id` |  | [extras.js:27](src/local/extras.js#L27) |
| `GET /api/public/menu` |  | [extras.js:26](src/local/extras.js#L26) |
| `POST /api/public/orders` |  | [extras.js:28](src/local/extras.js#L28) |
| `GET /api/public/orders/:id` |  | [extras.js:35](src/local/extras.js#L35) |
| `POST /api/purchases` | Tedarikçi, alış ve gider | [tedarik.js:58](src/local/tedarik.js#L58) |
| `GET /api/qr-codes` | Sahip | [extras.js:161](src/local/extras.js#L161) |
| `POST /api/qrmenu/menu` | Sahip | [index.js:276](src/local/qrmenu/index.js#L276) |
| `GET /api/qrmenu/settings` | Sahip | [index.js:249](src/local/qrmenu/index.js#L249) |
| `PUT /api/qrmenu/settings` | Sahip | [index.js:259](src/local/qrmenu/index.js#L259) |
| `GET /api/reports/accounting` | Raporları görme | [reports.js:52](src/local/reports.js#L52) |
| `GET /api/reports/day` | Raporları görme | [cash.js:74](src/local/cash.js#L74) |
| `GET /api/reports/forecast` | Raporları görme | [reports.js:22](src/local/reports.js#L22) |
| `GET /api/reports/journal` | Raporları görme | [reports.js:34](src/local/reports.js#L34) |
| `GET /api/reports/profit` | Raporları görme | [tedarik.js:110](src/local/tedarik.js#L110) |
| `GET /api/reports/range` | Raporları görme | [reports.js:64](src/local/reports.js#L64) |
| `GET /api/reports/today` | Raporları görme | [cash.js:70](src/local/cash.js#L70) |
| `GET /api/reservations` | Sipariş alma | [extras.js:122](src/local/extras.js#L122) |
| `POST /api/reservations` | Sipariş alma | [extras.js:137](src/local/extras.js#L137) |
| `PUT /api/reservations/:id` | Sipariş alma | [extras.js:143](src/local/extras.js#L143) |
| `POST /api/reservations/:id/order` | Menü ve fiyat değiştirme | [extras.js:131](src/local/extras.js#L131) |
| `POST /api/roles` | Sahip | [admin.js:172](src/local/admin.js#L172) |
| `PUT /api/roles/:id` | Sahip | [admin.js:173](src/local/admin.js#L173) |
| `GET /api/session` |  | [auth.js:121](src/local/auth.js#L121) |
| `GET /api/settings` |  | [admin.js:175](src/local/admin.js#L175) |
| `PUT /api/settings` | Sahip | [admin.js:176](src/local/admin.js#L176) |
| `POST /api/setup` |  | [auth.js:131](src/local/auth.js#L131) |
| `GET /api/shifts` | Personel, vardiya ve hakediş | [personel.js:17](src/local/personel.js#L17) |
| `PUT /api/shifts` | Personel, vardiya ve hakediş | [personel.js:24](src/local/personel.js#L24) |
| `POST /api/shifts/copy` | Personel, vardiya ve hakediş | [personel.js:36](src/local/personel.js#L36) |
| `POST /api/staff/:id/payments` | Personel, vardiya ve hakediş | [personel.js:74](src/local/personel.js#L74) |
| `PUT /api/staff/:id/payroll` | Personel, vardiya ve hakediş | [bordro.js:27](src/local/bordro.js#L27) |
| `PUT /api/staff/:id/terms` | Personel, vardiya ve hakediş | [personel.js:63](src/local/personel.js#L63) |
| `GET /api/status` |  | [app.js:65](src/local/app.js#L65) |
| `GET /api/stock` | Stok ve reçete | [stock.js:56](src/local/stock.js#L56) |
| `POST /api/stock/batch` | Stok ve reçete | [depo.js:28](src/local/depo.js#L28) |
| `POST /api/stock/count` | Stok ve reçete | [tedarik.js:168](src/local/tedarik.js#L168) |
| `POST /api/suppliers` | Tedarikçi, alış ve gider | [tedarik.js:29](src/local/tedarik.js#L29) |
| `PUT /api/suppliers/:id` | Tedarikçi, alış ve gider | [tedarik.js:37](src/local/tedarik.js#L37) |
| `GET /api/suppliers/:id/ledger` | Tedarikçi, alış ve gider | [tedarik.js:42](src/local/tedarik.js#L42) |
| `POST /api/suppliers/:id/payments` | Tedarikçi, alış ve gider | [tedarik.js:45](src/local/tedarik.js#L45) |
| `GET /api/support` | Sahip | [merkez.js:10](src/local/merkez.js#L10) |
| `POST /api/support` | Sahip | [merkez.js:11](src/local/merkez.js#L11) |
| `GET /api/system` | Sahip | [system.js:47](src/local/system.js#L47) |
| `POST /api/system/backup` | Sahip | [system.js:51](src/local/system.js#L51) |
| `POST /api/system/restore` | Sahip | [system.js:59](src/local/system.js#L59) |
| `POST /api/system/update` | Sahip | [system.js:66](src/local/system.js#L66) |
| `GET /api/tables` |  | [orders.js:321](src/local/orders.js#L321) |
| `POST /api/tables/:id/items` | Sipariş alma | [orders.js:361](src/local/orders.js#L361) |
| `GET /api/tables/:id/order` |  | [orders.js:333](src/local/orders.js#L333) |
| `POST /api/takeaway/items` | Sipariş alma | [orders.js:373](src/local/orders.js#L373) |
| `GET /api/tax/:no` | Ödeme alma | [index.js:116](src/local/efatura/index.js#L116) |
| `GET /api/transfers` | Stok ve reçete | [merkez.js:16](src/local/merkez.js#L16) |
| `POST /api/transfers` | Stok ve reçete | [merkez.js:27](src/local/merkez.js#L27) |
| `POST /api/transfers/:id/receive` | Stok ve reçete | [merkez.js:46](src/local/merkez.js#L46) |
| `POST /api/transfers/:id/reject` | Stok ve reçete | [merkez.js:65](src/local/merkez.js#L65) |
| `POST /api/users` | Sahip | [admin.js:150](src/local/admin.js#L150) |
| `PUT /api/users/:id` | Sahip | [admin.js:151](src/local/admin.js#L151) |
| `GET /api/vouchers` | Menü ve fiyat değiştirme | [sadakat.js:49](src/local/sadakat.js#L49) |
| `POST /api/vouchers` | Menü ve fiyat değiştirme | [sadakat.js:51](src/local/sadakat.js#L51) |
| `POST /api/vouchers/:id/active` | Menü ve fiyat değiştirme | [sadakat.js:56](src/local/sadakat.js#L56) |
| `GET /healthz` |  | [app.js:38](src/local/app.js#L38) |

<!-- /otomatik -->

</details>

<details>
<summary><b>Merkez adresleri</b></summary>

<!-- otomatik:adresler-merkez -->

| Adres | Yeri |
|---|---|
| `POST /api/activate` | [aktivasyon.js:11](src/central/aktivasyon.js#L11) |
| `GET /api/data/sales` | [public-api.js:157](src/central/public-api.js#L157) |
| `GET /api/integration/menu` | [public-api.js:139](src/central/public-api.js#L139) |
| `POST /api/integration/orders` | [public-api.js:109](src/central/public-api.js#L109) |
| `GET /api/integration/orders/:id` | [public-api.js:150](src/central/public-api.js#L150) |
| `POST /api/integration/orders/:id/cancel` | [public-api.js:140](src/central/public-api.js#L140) |
| `POST /api/panel-cikis` | [oturum.js:35](src/central/oturum.js#L35) |
| `POST /api/panel-giris` | [oturum.js:24](src/central/oturum.js#L24) |
| `POST /api/panel/audit-forms` | [yonetim.js:85](src/central/yonetim.js#L85) |
| `PUT /api/panel/audit-forms/:id` | [yonetim.js:86](src/central/yonetim.js#L86) |
| `GET /api/panel/audit-photos/:id` | [yonetim.js:114](src/central/yonetim.js#L114) |
| `GET /api/panel/audits` | [yonetim.js:76](src/central/yonetim.js#L76) |
| `POST /api/panel/audits` | [yonetim.js:91](src/central/yonetim.js#L91) |
| `POST /api/panel/audits/:id/photos` | [yonetim.js:106](src/central/yonetim.js#L106) |
| `GET /api/panel/branches` | [app.js:187](src/central/app.js#L187) |
| `POST /api/panel/branches` | [app.js:190](src/central/app.js#L190) |
| `GET /api/panel/branches/:id` | [kurucu.js:62](src/central/kurucu.js#L62) |
| `PUT /api/panel/branches/:id` | [app.js:195](src/central/app.js#L195) |
| `POST /api/panel/branches/:id/activation` | [aktivasyon.js:32](src/central/aktivasyon.js#L32) |
| `POST /api/panel/branches/:id/extend` | [kurucu.js:84](src/central/kurucu.js#L84) |
| `PUT /api/panel/branches/:id/info` | [kurucu.js:75](src/central/kurucu.js#L75) |
| `DELETE /api/panel/branches/:id/keys/:kind` | [kurucu.js:92](src/central/kurucu.js#L92) |
| `POST /api/panel/branches/:id/keys/:kind` | [app.js:209](src/central/app.js#L209) |
| `POST /api/panel/branches/:id/notes` | [kurucu.js:79](src/central/kurucu.js#L79) |
| `PUT /api/panel/branches/:id/sale` | [satis.js:62](src/central/satis.js#L62) |
| `POST /api/panel/campaigns` | [yonetim.js:27](src/central/yonetim.js#L27) |
| `GET /api/panel/categories` | [app.js:235](src/central/app.js#L235) |
| `GET /api/panel/companies` | [firma.js:34](src/central/firma.js#L34) |
| `POST /api/panel/companies` | [firma.js:37](src/central/firma.js#L37) |
| `PUT /api/panel/companies/:id` | [firma.js:41](src/central/firma.js#L41) |
| `GET /api/panel/demo` | [deneme.js:35](src/central/deneme.js#L35) |
| `GET /api/panel/feedback` | [yonetim.js:116](src/central/yonetim.js#L116) |
| `GET /api/panel/home` | [kurucu.js:19](src/central/kurucu.js#L19) |
| `GET /api/panel/installers` | [deneme.js:41](src/central/deneme.js#L41) |
| `POST /api/panel/installers` | [deneme.js:49](src/central/deneme.js#L49) |
| `GET /api/panel/installers/:version/file` | [deneme.js:45](src/central/deneme.js#L45) |
| `POST /api/panel/installers/link` | [deneme.js:57](src/central/deneme.js#L57) |
| `GET /api/panel/invoices` | [satis.js:64](src/central/satis.js#L64) |
| `PUT /api/panel/invoices/:id` | [satis.js:78](src/central/satis.js#L78) |
| `POST /api/panel/invoices/:id/cancel` | [satis.js:77](src/central/satis.js#L77) |
| `POST /api/panel/invoices/:id/pay` | [satis.js:75](src/central/satis.js#L75) |
| `POST /api/panel/invoices/:id/unpay` | [satis.js:76](src/central/satis.js#L76) |
| `GET /api/panel/licenses` | [kurucu.js:35](src/central/kurucu.js#L35) |
| `DELETE /api/panel/licenses/:branch` | [kurucu.js:56](src/central/kurucu.js#L56) |
| `POST /api/panel/licenses/check` | [kurucu.js:51](src/central/kurucu.js#L51) |
| `GET /api/panel/me` | [kullanici.js:55](src/central/kullanici.js#L55) |
| `GET /api/panel/menu` | [app.js:217](src/central/app.js#L217) |
| `POST /api/panel/menu` | [app.js:224](src/central/app.js#L224) |
| `POST /api/panel/menu/copy` | [yonetim.js:64](src/central/yonetim.js#L64) |
| `POST /api/panel/messages` | [yonetim.js:26](src/central/yonetim.js#L26) |
| `GET /api/panel/owners` | [owner.js:94](src/central/owner.js#L94) |
| `POST /api/panel/owners` | [owner.js:103](src/central/owner.js#L103) |
| `PUT /api/panel/owners/:id` | [owner.js:116](src/central/owner.js#L116) |
| `POST /api/panel/owners/:id/password` | [owner.js:126](src/central/owner.js#L126) |
| `GET /api/panel/platforms` | [index.js:146](src/central/platform/index.js#L146) |
| `DELETE /api/panel/platforms/:branch/:platform` | [index.js:176](src/central/platform/index.js#L176) |
| `PUT /api/panel/platforms/:branch/:platform` | [index.js:155](src/central/platform/index.js#L155) |
| `GET /api/panel/platforms/:branch/:platform/products` | [index.js:177](src/central/platform/index.js#L177) |
| `PUT /api/panel/platforms/:branch/:platform/products` | [index.js:184](src/central/platform/index.js#L184) |
| `GET /api/panel/prices` | [satis.js:56](src/central/satis.js#L56) |
| `PUT /api/panel/prices` | [satis.js:58](src/central/satis.js#L58) |
| `POST /api/panel/products` | [app.js:236](src/central/app.js#L236) |
| `POST /api/panel/push/printer` | [yonetim.js:51](src/central/yonetim.js#L51) |
| `POST /api/panel/push/roles` | [yonetim.js:42](src/central/yonetim.js#L42) |
| `GET /api/panel/push/roles/:id` | [yonetim.js:41](src/central/yonetim.js#L41) |
| `POST /api/panel/push/settings` | [yonetim.js:56](src/central/yonetim.js#L56) |
| `POST /api/panel/push/staff` | [yonetim.js:47](src/central/yonetim.js#L47) |
| `GET /api/panel/releases` | [releases.js:26](src/central/releases.js#L26) |
| `POST /api/panel/releases` | [releases.js:27](src/central/releases.js#L27) |
| `PUT /api/panel/releases/:version` | [releases.js:42](src/central/releases.js#L42) |
| `GET /api/panel/reports` | [rapor.js:78](src/central/rapor.js#L78) |
| `GET /api/panel/royalty` | [yonetim.js:133](src/central/yonetim.js#L133) |
| `PUT /api/panel/royalty/:id` | [yonetim.js:140](src/central/yonetim.js#L140) |
| `GET /api/panel/sent` | [yonetim.js:24](src/central/yonetim.js#L24) |
| `GET /api/panel/subscriptions` | [owner.js:136](src/central/owner.js#L136) |
| `PUT /api/panel/subscriptions/:id` | [owner.js:142](src/central/owner.js#L142) |
| `POST /api/panel/subscriptions/:id/payments` | [owner.js:149](src/central/owner.js#L149) |
| `POST /api/panel/subscriptions/company/:id/payments` | [firma.js:51](src/central/firma.js#L51) |
| `GET /api/panel/summary` | [app.js:156](src/central/app.js#L156) |
| `GET /api/panel/tickets` | [yonetim.js:122](src/central/yonetim.js#L122) |
| `POST /api/panel/tickets/:id/reply` | [yonetim.js:123](src/central/yonetim.js#L123) |
| `GET /api/panel/users` | [kullanici.js:56](src/central/kullanici.js#L56) |
| `POST /api/panel/users` | [kullanici.js:61](src/central/kullanici.js#L61) |
| `PUT /api/panel/users/:id` | [kullanici.js:68](src/central/kullanici.js#L68) |
| `POST /api/panel/users/:id/password` | [kullanici.js:72](src/central/kullanici.js#L72) |
| `POST /api/panel/vouchers` | [yonetim.js:33](src/central/yonetim.js#L33) |
| `POST /api/patron/login` | [owner.js:28](src/central/owner.js#L28) |
| `POST /api/patron/logout` | [owner.js:48](src/central/owner.js#L48) |
| `GET /api/patron/report` | [owner.js:52](src/central/owner.js#L52) |
| `GET /api/patron/summary` | [owner.js:53](src/central/owner.js#L53) |
| `POST /api/platform/getir/iptal` | [kancalar.js:64](src/central/platform/kancalar.js#L64) |
| `POST /api/platform/getir/yeni` | [kancalar.js:59](src/central/platform/kancalar.js#L59) |
| `POST /api/platform/yemeksepeti/order/:remote` | [kancalar.js:32](src/central/platform/kancalar.js#L32) |
| `PUT /api/platform/yemeksepeti/remoteId/:remote/availability` | [kancalar.js:48](src/central/platform/kancalar.js#L48) |
| `PUT /api/platform/yemeksepeti/remoteId/:remote/remoteOrder/:order/posOrderStatus` | [kancalar.js:37](src/central/platform/kancalar.js#L37) |
| `POST /api/public/:slug/balance` | [public-api.js:87](src/central/public-api.js#L87) |
| `POST /api/public/:slug/feedback` | [public-api.js:93](src/central/public-api.js#L93) |
| `GET /api/public/:slug/images/:id` | [public-api.js:46](src/central/public-api.js#L46) |
| `GET /api/public/:slug/menu` | [public-api.js:40](src/central/public-api.js#L40) |
| `POST /api/public/:slug/orders` | [public-api.js:50](src/central/public-api.js#L50) |
| `GET /api/public/:slug/orders/:id` | [public-api.js:65](src/central/public-api.js#L65) |
| `POST /api/public/:slug/reservations` | [public-api.js:73](src/central/public-api.js#L73) |
| `POST /api/sync/balances` | [public-api.js:210](src/central/public-api.js#L210) |
| `GET /api/sync/daily` | [app.js:111](src/central/app.js#L111) |
| `POST /api/sync/events` | [app.js:88](src/central/app.js#L88) |
| `GET /api/sync/hello` | [app.js:83](src/central/app.js#L83) |
| `POST /api/sync/images` | [public-api.js:219](src/central/public-api.js#L219) |
| `GET /api/sync/inbox` | [public-api.js:225](src/central/public-api.js#L225) |
| `POST /api/sync/inbox/ack` | [public-api.js:234](src/central/public-api.js#L234) |
| `POST /api/sync/profile` | [public-api.js:175](src/central/public-api.js#L175) |
| `POST /api/sync/relay` | [public-api.js:201](src/central/public-api.js#L201) |
| `POST /api/sync/tickets` | [public-api.js:194](src/central/public-api.js#L194) |
| `GET /api/sync/update` | [releases.js:9](src/central/releases.js#L9) |
| `GET /api/sync/update/package` | [releases.js:14](src/central/releases.js#L14) |
| `GET /healthz` | [app.js:66](src/central/app.js#L66) |
| `GET /indir/:token` | [deneme.js:28](src/central/deneme.js#L28) |
| `GET /m/:slug` | [public-api.js:16](src/central/public-api.js#L16) |

<!-- /otomatik -->

</details>

<a id="dosyalar"></a>

## 10. Dosya haritası

<details>
<summary><b>Kasa: <code>src/local/</code></b></summary>

<!-- otomatik:dosya-kasa -->

| Dosya | Ne iş yapar | Satır |
|---|---|---|
| [admin.js](src/local/admin.js) | Menü, masa, personel, rol, ayar ve yazıcı kayıtları | 241 |
| [app.js](src/local/app.js) | Kasa sunucusu: bütün bölümleri birleştirir | 89 |
| [arayan/index.js](src/local/arayan/index.js) | CIDShow arayan numara cihazı. Üretici kitaplığını (cid.dll) ayrı bir köprü programı çalıştırır. | 61 |
| [auth.js](src/local/auth.js) | PIN ile giriş, yetkiler ve arka ofis kilidi | 190 |
| [bordro.js](src/local/bordro.js) | Bordro ekranı: yılın oranları, personelin ücreti ve aylık bordrolar. SGK ve vergi beyanı buradan verilmez. | 82 |
| [cash.js](src/local/cash.js) | Kasa açma, kapama, para hareketi ve gün sonu | 100 |
| [cihaz.js](src/local/cihaz.js) | Cihaz hakkı: lisansta sayı varsa yeni cihaz ancak yer varken eklenir. Kasa bilgisayarı ve kayıtlı cihazlar hiçbir zaman engellenmez. | 67 |
| [customers.js](src/local/customers.js) | Müşteri, adres, veresiye ve müşteri grupları | 132 |
| [depo.js](src/local/depo.js) | Şube içindeki depolar: tanım, depolar arası taşıma ve el terminaliyle barkodlu toplu işlem. | 55 |
| [efatura/index.js](src/local/efatura/index.js) | e-Fatura / e-Arşiv kuyruğu. İnternet yoksa fatura bekler, gelince gönderilir. | 187 |
| [efatura/nilvera.js](src/local/efatura/nilvera.js) | Nilvera e-Fatura / e-Arşiv. Alıcı e-Fatura mükellefiyse e-Fatura, değilse e-Arşiv kesilir. | 76 |
| [ekran.js](src/local/ekran.js) | Giriş istemeyen salon ekranları: /ekran/ (sipariş numaraları ve menü). Kişisel bilgi veya tutar göstermez. | 20 |
| [extras.js](src/local/extras.js) | Kiosk, gelen sipariş kutusu, kampanya, rezervasyon ve mesai | 169 |
| [fiyat.js](src/local/fiyat.js) | Toplu ve ileri tarihli fiyat değişikliği. | 80 |
| [inbox.js](src/local/inbox.js) | Merkezden gelen sipariş ve komutları alır | 120 |
| [integrations.js](src/local/integrations.js) | Dış servis anahtarları. Yalnız sunucu tarafında kullanılır; ekrana değer dönülmez. | 22 |
| [kurye/index.js](src/local/kurye/index.js) | Kurye firması (Vigo): paket için kurye çağırır, durumunu izler. Şubenin dışarıdan erişilen adresi olmadığı için durum sorularak alınır. | 129 |
| [lib.js](src/local/lib.js) | Ortak denetimler, varsayılan ayarlar ve işlem kaydı | 74 |
| [lisans.js](src/local/lisans.js) | Aktivasyon ve abonelik durumu. Satış, ödeme, kasa, rapor ve yedek hiçbir durumda durmaz. | 75 |
| [menu-import.js](src/local/menu-import.js) | Excel veya CSV menü tablosunu okur | 89 |
| [merkez.js](src/local/merkez.js) | Merkezle konuşan ekranlar: mesajlar, destek talebi, şubeler arası istek ve sevkiyat. | 83 |
| [okc/deneme.js](src/local/okc/deneme.js) | Cihaz gelmeden akışı görmek ve personeli eğitmek için. Gerçek fiş basmaz; numaralar DENEME ile başlar. | 12 |
| [okc/index.js](src/local/okc/index.js) | Yazarkasa kuyruğu. Kural: gönderilen sepetin sonucu bilinmeden adisyona dokunulmaz, ödeme iki kez alınmaz. | 195 |
| [okc/sepet.js](src/local/okc/sepet.js) | Adisyonu Token "TokenX Connect (Kablolu)" sepetine çevirir. Tutar kuruş, adet x1000, KDV x100. | 64 |
| [okc/token.js](src/local/okc/token.js) | Token (Beko X30TR ve 300TR) sürücüsü. Üretici kitaplığını ayrı bir köprü programı çalıştırır. | 85 |
| [orders.js](src/local/orders.js) | Adisyon: ürün ekleme, mutfak, indirim, taşıma, ödeme, iptal | 760 |
| [personel.js](src/local/personel.js) | Vardiya planı, izin, avans, puantaj, zimmet ve kontrol listeleri. | 156 |
| [printing.js](src/local/printing.js) | Fiş tasarımı ve ağ yazıcısına gönderme | 135 |
| [public/admin.js](src/local/public/admin.js) | Menü ekranı ve bütün Ayarlar sekmeleri | 246 |
| [public/app.js](src/local/public/app.js) | Menü, Ana Sayfa, Arka Ofis, giriş ve kilit | 279 |
| [public/bordro.js](src/local/public/bordro.js) | Bordro ekranı | 39 |
| [public/cash.js](src/local/public/cash.js) | Kasa ve Gün Sonu ekranları | 112 |
| [public/core.js](src/local/public/core.js) | Bütün ekranların ortak parçaları: pencere, PIN, sunucu isteği | 162 |
| [public/depo.js](src/local/public/depo.js) | Depolar ve barkodlu sayım | 39 |
| [public/ekran/ekran.js](src/local/public/ekran/ekran.js) | Salon ekranları | 42 |
| [public/fiscal.js](src/local/public/fiscal.js) | Yazarkasa pencereleri ve ayarı | 78 |
| [public/invoices.js](src/local/public/invoices.js) | e-Fatura, kurye, QR Menü ve arayan numara ayarları | 109 |
| [public/klavye.js](src/local/public/klavye.js) | Dokunmatik kasada fiziksel klavye yoksa kullanılan ekran klavyesi. Ayar cihaza özeldir. | 61 |
| [public/lisans.js](src/local/public/lisans.js) | Lisans ve cihazlar ekranı | 36 |
| [public/modules.js](src/local/public/modules.js) | Müşteri, paket, rezervasyon, stok, rapor, gelen sipariş, kampanya ve yedek ekranları | 385 |
| [public/ofis.js](src/local/public/ofis.js) | Alış, gider ve tedarikçi ekranı | 83 |
| [public/orders.js](src/local/public/orders.js) | Masalar, Al Götür, adisyon, ödeme penceresi ve mutfak ekranı | 469 |
| [public/personel.js](src/local/public/personel.js) | Vardiya, puantaj, zimmet ve kontrol listeleri | 79 |
| [qrmenu/index.js](src/local/qrmenu/index.js) | QR Menü sitesi (qrmenu.cevikpos.com) bağlantısı: menüyü oraya gönderir, masadan verilen siparişleri ve garson çağrılarını alır, | 280 |
| [reports.js](src/local/reports.js) | Raporlar, tahmin, yevmiye ve muhasebe dosyası | 113 |
| [sadakat.js](src/local/sadakat.js) | Puan, seviye, damga kartı, kupon ve bakiye bağlantısı | 121 |
| [server.js](src/local/server.js) | Kasanın başlangıç dosyası | 33 |
| [stock.js](src/local/stock.js) | Malzeme, reçete, stok düşümü ve sayım | 109 |
| [sync-client.js](src/local/sync-client.js) | Merkezle konuşan arka plan programı | 46 |
| [sync.js](src/local/sync.js) | Kayıtları merkeze gönderir ve tutarı karşılaştırır | 114 |
| [system.js](src/local/system.js) | Yedek, geri dönüş ve güncelleme ekranının sunucu tarafı | 73 |
| [tedarik.js](src/local/tedarik.js) | Tedarikçi, alış faturası, gider, üretim ve toplu sayım. | 190 |
| [updater.js](src/local/updater.js) | Yeni sürümü indirir ve imzasını doğrular | 50 |
| [uzaktan.js](src/local/uzaktan.js) | Merkezden gelen personel, rol, yazıcı ve ayar değişiklikleri. İşletme sahibi Ayarlar > Genel bölümünden izin vermedikçe uygulanmaz. | 60 |

<!-- /otomatik -->

</details>

<details>
<summary><b>Merkez: <code>src/central/</code></b></summary>

<!-- otomatik:dosya-merkez -->

| Dosya | Ne iş yapar | Satır |
|---|---|---|
| [aktivasyon.js](src/central/aktivasyon.js) | Şube aktivasyonu: panel kod üretir, kasa kendi anahtarını bu kodla kaydeder. Anahtar kimseye gösterilmez. | 48 |
| [app.js](src/central/app.js) | Merkez sunucusu: şubeden veri alma, özet, şube ve ürün uçları | 263 |
| [baslat.js](src/central/baslat.js) | Merkezin ortak açılışı: Docker (server.js) ve Plesk (src/plesk) aynı yolu kullanır. | 23 |
| [deneme.js](src/central/deneme.js) | Deneme kasası ve Windows kurulum dosyası (yalnız kurucu ekibi). | 64 |
| [firma.js](src/central/firma.js) | Firma: şubelerin üstündeki müşteri kaydı. Panel sorguları req.company ile süzülür. | 67 |
| [kullanici.js](src/central/kullanici.js) | Panel kullanıcıları: her biri yalnızca izin verilen bölümleri açar. Ana şifre (PANEL_PASSWORD) her şeyi yapar. | 78 |
| [kurucu.js](src/central/kurucu.js) | Kurucu paneli uçları: takip, lisanslar, şube kartı, anahtarlar. Firma kullanıcısı bunların hiçbirine ulaşamaz (kullanici.js). | 98 |
| [ortak/rapor.js](src/central/ortak/rapor.js) | Rapor ekranı: merkez paneli ve patron sayfası birlikte kullanır. | 89 |
| [oturum.js](src/central/oturum.js) | Panel girişi: kurucu (/kurucu/) ve firma (/) ayrı ekranlardan girer, oturum çerezde tutulur. | 42 |
| [owner.js](src/central/owner.js) | Patron girişi, abonelik ve ödeme kayıtları | 160 |
| [patron/patron.js](src/central/patron/patron.js) | Patronun telefondaki sayfası | 88 |
| [platform/getir.js](src/central/platform/getir.js) | GetirYemek. Yeni sipariş ve iptali Getir gönderir (x-api-key ile); onay ve durum onların servisine bildirilir. | 81 |
| [platform/index.js](src/central/platform/index.js) | Yemek platformu bağlantıları: sipariş alır, onayı ve teslimat durumunu bildirir, tükenen ürünü platformda kapatır. | 195 |
| [platform/kancalar.js](src/central/platform/kancalar.js) | Siparişi kendisi gönderen platformların çağırdığı adresler. | 70 |
| [platform/ortak.js](src/central/platform/ortak.js) | Platformların ortak hesapları | 26 |
| [platform/trendyol.js](src/central/platform/trendyol.js) | Uber Eats Trendyol Go - Yemek (developers.tgoapps.com). Sipariş yoklamayla alınır, istek sınırı uç başına 10 saniyede 50. | 74 |
| [platform/yemeksepeti.js](src/central/platform/yemeksepeti.js) | Yemeksepeti (Delivery Hero POS Middleware). Siparişi Yemeksepeti bizim adresimize gönderir; onay ve durum onların servisine bildirilir. | 104 |
| [public-api.js](src/central/public-api.js) | QR/web menü, sipariş API’si, satış verisi ve şube kutusu | 247 |
| [public/kurucu.js](src/central/public/kurucu.js) | Kurucu ekranları: Takip, Lisanslar, şube kartı. Ortak yardımcılar panel.js'ten gelir. | 131 |
| [public/panel.js](src/central/public/panel.js) | Panel menüsü, firma, şube, menü, platform, patron ve sürüm ekranları | 206 |
| [public/yonetim.js](src/central/public/yonetim.js) | Şube yönetimi ekranları. Ortak yardımcılar panel.js'ten gelir. | 88 |
| [rapor.js](src/central/rapor.js) | Web raporu: panel ve patron sayfası aynı hesabı kullanır. Tanımlar kasadaki Raporlar ekranıyla aynıdır. | 81 |
| [releases.js](src/central/releases.js) | Şubelere sürüm dağıtımı | 50 |
| [satis.js](src/central/satis.js) | Satış ve faturalama: cihaz lisansı bir kez, modüller her ayın 1'inde. Resmî e-fatura burada kesilmez; numarası kayda yazılır. | 80 |
| [server.js](src/central/server.js) | Merkezin başlangıç dosyası (Docker) | 7 |
| [yonetim.js](src/central/yonetim.js) | Şube yönetimi: duyuru, kampanya, kupon, menü kopyalama, denetim, değerlendirme, destek, franchise bedeli. | 159 |

<!-- /otomatik -->

</details>

<details>
<summary><b>Ortak: <code>src/shared/</code></b></summary>

<!-- otomatik:dosya-ortak -->

| Dosya | Ne iş yapar | Satır |
|---|---|---|
| [aktivasyon.js](src/shared/aktivasyon.js) | Aktivasyon kodu: karışan harf ve rakam (0/O, 1/I/L) yoktur. | 12 |
| [backup.js](src/shared/backup.js) | Yedek dosyası: gzip'li metin. "#" ile başlayan satırlar bilgi, diğerleri "tablo<TAB>[satırlar]". | 134 |
| [bilet.js](src/shared/bilet.js) | Deneme kasasına giriş bileti: merkez imzalar, deneme kasası doğrular. İçinde yalnız son kullanma zamanı vardır. | 12 |
| [bordro.js](src/shared/bordro.js) | Aylık ücret bordrosu hesabı. Tutarlar kuruştur. Yalnızca normal (4/a) çalışan içindir: | 53 |
| [http.js](src/shared/http.js) | Dış servislere giden isteklerin ortak kuralları. | 20 |
| [image.js](src/shared/image.js) | Fotoğraf denetimi | 15 |
| [incoming.js](src/shared/incoming.js) | Dışarıdan gelen siparişin denetimi | 65 |
| [marka/simge.js](src/shared/marka/simge.js) | İnce çizgi simgeler ve logo. Her ekran aynı seti kullanır. | 24 |
| [menu-page/menu.js](src/shared/menu-page/menu.js) | QR menü, web siparişi (/m/<şube>) ve kasadaki kiosk ekranı (/kiosk/) aynı sayfayı kullanır. | 209 |
| [migrate.js](src/shared/migrate.js) | Veritabanı değişikliklerini sırayla uygular | 26 |
| [package.js](src/shared/package.js) | Güncelleme paketi: { files: { "yol": base64 } } içeren gzip'li JSON. Harici arşiv programı gerekmez. | 35 |
| [pin.js](src/shared/pin.js) | PIN özeti | 11 |
| [release.js](src/shared/release.js) | Sürüm numarası ve imza denetimi | 17 |
| [util.js](src/shared/util.js) | Veritabanı bağlantısı, hata yanıtı ve iş günü | 48 |

<!-- /otomatik -->

</details>

<details>
<summary><b>Deneme kasası, Plesk, betikler ve Windows kurulumu</b></summary>

<!-- otomatik:dosya-diger -->

**`src/deneme/`**

| Dosya | Ne iş yapar | Satır |
|---|---|---|
| [server.js](src/deneme/server.js) | Merkez sunucusundaki deneme kasası: kasanın aynısı, ayrı veritabanında ve örnek verilerle. Kurucu panelinden açılır. | 56 |

**`src/plesk/`**

| Dosya | Ne iş yapar | Satır |
|---|---|---|
| [onizleme.js](src/plesk/onizleme.js) | Arayüz önizlemesi: kasa, kurucu ve firma ekranları, süreç içindeki geçici veritabanı ve örnek verilerle açılır. | 91 |
| [server.js](src/plesk/server.js) | Plesk'te merkez (ve istenirse deneme. ile başlayan adreste deneme kasası). İlk açılışta kurulum sayfası gelir. | 92 |

**`scripts/`**

| Dosya | Ne iş yapar | Satır |
|---|---|---|
| [add-restaurant.js](scripts/add-restaurant.js) | Komut satırından merkeze şube ekler | 10 |
| [dev.js](scripts/dev.js) | POS, merkez ve sync client'ı birlikte başlatır. | 11 |
| [rehber.js](scripts/rehber.js) | README'deki satır numaralarını ve otomatik tabloları günceller: npm run rehber   (denetim: npm run rehber -- --denetle) | 109 |
| [seed.js](scripts/seed.js) | Örnek menü ve masalar | 31 |
| [setup.js](scripts/setup.js) | Geliştirme kurulumu: veritabanlarını, tabloları, örnek menüyü ve .env dosyasını hazırlar. | 50 |
| [yayinla.js](scripts/yayinla.js) | Yeni sürümü imzalayıp merkeze yükler: npm run yayinla -- https://merkez-adresi "Sürüm notu" | 47 |
| [yedek.js](scripts/yedek.js) | node scripts/yedek.js hazirla \| al [klasör] \| geri <dosya>   (merkez için sonuna --merkez) | 30 |

**`windows/`**

| Dosya | Ne iş yapar | Satır |
|---|---|---|
| [baslatici.mjs](windows/baslatici.mjs) | Kasanın arka plan hizmeti. PostgreSQL'i, POS'u ve sync client'ı çalıştırır; güncelleme ve | 213 |
| [deneme.mjs](windows/deneme.mjs) | Kurulu kasayı uçtan uca dener: node windows/deneme.mjs <veri klasörü> | 137 |
| [hazirla.mjs](windows/hazirla.mjs) | Kurulum klasörünü toplar: node windows/hazirla.mjs <çıktı> [node.exe] [postgres paketinin native klasörü] [VC++ DLL klasörü] | 28 |
| [kur.mjs](windows/kur.mjs) | Kurulumun yönetici yetkisi isteyen adımları. Tekrar çalıştırmak ayarları ve veriyi korur. | 88 |

<!-- /otomatik -->

</details>

Diğer klasörler: `belgeler/` (sözleşme ve fiyat taslakları), `sunucu/` (Docker kurulumu), `tanitim/` (tanıtım sayfası, sosyal medya), `test/` (testler), `onizleme/` (Plesk önizlemesinin hazır parçaları, elle değiştirilmez).

<a id="arka-plan"></a>

## 11. Arka plan işleri

| İş | Ne sıklıkta | Yeri |
|---|---|---|
| Satışları merkeze gönderme | `SYNC_INTERVAL_SEC`, yoksa 120 sn | [local/sync-client.js:12](src/local/sync-client.js#L12 "const interval =") |
| Merkezden sipariş ve komut alma | 10 sn | [local/sync-client.js:30](src/local/sync-client.js#L30 "'Sipariş kutusu'") |
| Güncelleme arama | 5 dk | [local/sync-client.js:31](src/local/sync-client.js#L31 "'Güncelleme'") |
| Fiş basma | Sürekli | [local/printing.js:129](src/local/printing.js#L129 "export async function printLoop(") |
| Zamanı gelen fiyat değişikliği | 30 sn | [local/fiyat.js:49](src/local/fiyat.js#L49 "export function priceLoop(") |
| Kasa yedeği | 10 dakikada bir bakar, günde bir alır | [local/system.js:36](src/local/system.js#L36 "export function backupLoop(") |
| e-Fatura kuyruğu | 15 sn | [efatura/index.js:98](src/local/efatura/index.js#L98 "start(ms =") |
| Kurye durumu | 30 sn | [kurye/index.js:66](src/local/kurye/index.js#L66 "start(ms =") |
| Yemek platformları (merkez) | 10 sn | [platform/index.js:142](src/central/platform/index.js#L142 "start(ms =") |
| Aylık fatura (merkez) | Saatte bir bakar, ayda bir keser | [central/baslat.js:14](src/central/baslat.js#L14 "setInterval(bill") |
| Merkez yedeği | Saatte bir bakar, günde bir alır | [central/baslat.js:19](src/central/baslat.js#L19 "setInterval(run") |

<a id="ortam"></a>

## 12. Ortam değişkenleri

Gerçek değerler `.env` (Docker’da `sunucu/.env`, Plesk’te `App_Data/ayar.json`) içindedir ve depoya konmaz.

| Ad | Nerede | Ne işe yarar |
|---|---|---|
| `LOCAL_DATABASE_URL` | Kasa | Kasanın veritabanı adresi |
| `CENTRAL_URL`, `SYNC_API_KEY` | Kasa | Merkez adresi ve şubenin anahtarı |
| `SYNC_INTERVAL_SEC` | Kasa | Gönderme aralığı (sn) |
| `POS_HOST`, `POS_PORT` | Kasa | Dinlenen adres ve kapı |
| `POS_DATA_DIR` | Kasa | Windows’ta veri klasörü |
| `CENTRAL_DATABASE_URL` | Merkez | Merkezin veritabanı adresi |
| `CENTRAL_HOST`, `CENTRAL_PORT` | Merkez | Dinlenen adres ve kapı |
| `PANEL_PASSWORD` | Merkez | Kurucu paneli şifresi, en az 12 karakter |
| `PLATFORM_KEY` | Merkez | Platform anahtarlarını şifreler; değişirse hepsi yeniden girilir |
| `BACKUP_DIR`, `BACKUP_DIR2` | Merkez | Yedek klasörleri |
| `TRUST_PROXY` | Merkez | Ters vekil (Caddy, IIS) arkasında `1` |
| `DENEME_URL`, `DENEME_ANAHTARI` | Merkez, deneme kasası | Deneme kasasının adresi ve ortak anahtarı |

<a id="kurulum"></a>

## 13. Restorana kurulum (Windows 10/11, 64 bit)

1. GitHub'da **Releases** bölümünden `CevikPOS-Kurulum-x.y.z.exe` dosyasını indirin.
2. Merkez panelinde **Firmalar > Firma ekle** deyin (firma ve ilk şubesi birlikte açılır; sonraki şubeler **Şubeler > Şube ekle** ile eklenir) ve çıkan aktivasyon kodunu kopyalayın (tek kullanımlık, 14 gün geçerli).
3. Kurulumu çalıştırın, merkez alanlarını boş bırakın. Tablet bağlanacaksa ağ seçeneğini işaretleyin.
4. Masaüstündeki **CevikPOS Kasa** kısayolunu açın, işletme sahibini oluşturun, **Lisans** ekranına kodu yazın; menü, masa ve personeli girin.

**Lisans kuralı:** Satın alınan lisansın süresi yoktur. Deneme verildiyse, süre dolunca sahibi uyarılır. 15 gün sonra yalnız menü, fiyat, kampanya ve masa düzenleme kapanır; satış, ödeme, kasa, rapor ve yedek hiçbir zaman durmaz. Ödeme panele girilince kendiliğinden açılır. Merkez alan adı belli olunca `src/local/lisans.js` içindeki `CENTRAL` doldurulur: müşteri adres yazmaz, aktive edilmeyen kurulum da 30 gün deneme süresine tabi olur.

Node.js veya PostgreSQL kurmak gerekmez. Dosya dijital imzalı olmadığı için Windows "bilinmeyen yayıncı" uyarısı gösterir. Kod imzalama sertifikası alınınca uyarı kalkar.

- Program bilgisayar açılınca arka planda kendiliğinden başlar.
- Veri `C:\ProgramData\CevikPOS` altındadır; programı kaldırmak veriyi silmez.
- Tabletler `http://KASA-IP:3000`, kiosk `http://KASA-IP:3000/kiosk/` adresini açar. Trafik şifresizdir: misafir wifi'ından ayrı, parolalı ağ kullanın ve portu internete açmayın.
- QR Menü sitesi (qrmenu.cevikpos.com): QR Menü panelinde **ÇevikPos** sayfasından API anahtarı alınır, **Ayarlar > Bağlantılar > QR Menü sitesi** bölümüne yapıştırılır. Menü, fiyat ve tükendi bilgisi kasadan oraya gider (dakikada bir, değiştiyse); masadan verilen sipariş birkaç saniyede **Yeni sipariş** olarak gelir, onay/hazır/ödeme misafirin telefonunda görünür; garson çağrısı **Mesaj** olarak düşer. QR Menü'deki masa adları kasadakilerle aynı olmalıdır ("7" ya da "Bahçe 7").
- Arayan numara: CIDShow cihazında 64 bit `cid.dll` dosyasını `C:\ProgramData\CevikPOS\arayan` klasörüne kopyalayıp **Ayarlar > Bağlantılar > Arayan numara** bölümünden açın. Başka bir Caller ID programı gelen aramada `http://127.0.0.1:3000/api/caller?phone=05xxxxxxxxx` adresini çağırırsa ekranda arayan çıkar.

<a id="merkez-sunucu"></a>

## 14. Merkez sunucu

**Plesk (Windows):** Alan adının **Git** ekranından bu depoyu `main` dalıyla bağlayıp çekin ve site klasörüne dağıtın. **Node.js** ekranında başlangıç dosyası `app.cjs`, kök klasör site klasörü, sürüm 20 veya üstü olsun; **NPM install** deyin. Siteyi açınca kurulum sayfası gelir: kod `App_Data/kurulum-kodu.txt` içindedir, boş bir PostgreSQL veritabanının bağlantı adresi gerekir. Ayarlar ve yedekler `App_Data` klasöründedir, silmeyin. Deneme kasası için `deneme.alanadi.com` aynı siteye takma ad olarak eklenir.

**Yalnız ekranlara bakmak için (Plesk):** NPM install ve veritabanı gerekmez; depo dağıtılınca `/bak/ANAHTAR` adresi örnek verilerle açılır. Veriler bellektedir, site yeniden başlayınca sıfırlanır. Merkez kurulunca bu adres kapanır. Anahtarın yalnız özeti `src/plesk/onizleme.js` içindedir.

**Ubuntu sunucu, GitHub'dan:** Depoda **Settings > Secrets and variables > Actions** ekranına şunları girin, sonra **Actions > Sunucuya kur > Run workflow** deyin. İlk kurulum da güncelleme de aynı düğmedir.

| Ad | Değer |
| --- | --- |
| `SUNUCU_IP` | Sunucunun IP adresi |
| `ALAN_ADI` | `merkez.alanadi.com` (IP adresine yönlenmiş olmalı) |
| `SUNUCU_SIFRE` | Sunucunun SSH şifresi (veya `SUNUCU_ANAHTARI`: özel SSH anahtarı) |
| `PANEL_SIFRESI` | Kurucu paneli için seçtiğiniz şifre: en az 12 harf veya rakam |

Kullanıcı `root`, kapı `22` değilse `SUNUCU_KULLANICI` ve `SUNUCU_PORT` da eklenir. `SUNUCU_KIMLIGI` (`ssh-keyscan` çıktısı) yazılırsa yalnız o sunucuya bağlanılır.

**Elle kurulum:** Boş bir Ubuntu 24.04 sunucu (VPS) ve ona yönlenen bir alan adı gerekir. Depo gizliyse sunucuya önce salt okunur bir GitHub anahtarı (Deploy key) tanımlanır.

```
git clone git@github.com:MelikCvk/cevikposrestoran.git && cd cevikposrestoran
sudo bash sunucu/kur.sh merkez.alanadi.com
```

Betik Docker'ı kurar, şifreleri üretip `sunucu/.env` dosyasına yazar ve programı açar.

**Kurucu paneli** `https://alan-adı/kurucu/` adresindedir: firma, şube, lisans, anahtar, abonelik, destek ve sürüm (kullanıcı adı serbest, şifre `PANEL_SIFRE`). **Firma paneli** `https://alan-adı` adresidir; müşterinin ofisi, sizin **Kullanıcılar** ekranında firmasını seçerek açtığınız hesapla girer ve yalnız kendi şubelerini görür. Oturum 12 saat sürer. HTTPS sertifikası kendiliğinden alınır. Günlük yedekler `yedek` biriminde tutulur; sunucu bozulmasına karşı düzenli olarak başka yere kopyalayın.
Yedekten dönüş: `docker compose exec merkez node scripts/yedek.js geri /yedek/DOSYA --merkez`, ardından `docker compose restart merkez`.
**Deneme kasası ve Windows kurulumu:** Kurucu panelinde **Deneme ve kurulum** ekranındadır. Deneme kasası, kasanın aynısıdır; aynı sunucuda `https://ALAN_ADI:8443` adresinde, kendi veritabanında örnek verilerle çalışır ve yalnız panelden alınan bağlantıyla açılır. Sunucu sağlayıcınızın güvenlik duvarında 8443 numaralı kapı da açık olmalıdır. Windows kurulum dosyası (`.exe` veya `.zip`) aynı ekrandan yüklenir, müşteriye verilecek indirme bağlantısı orada görünür.

Güncelleme: `git pull && sudo bash sunucu/kur.sh`. **Önce merkez, sonra şubeler güncellenir.**

<a id="guncelleme"></a>

## 15. Şubelere güncelleme gönderme

1. `package.json` içindeki sürümü artırın.
2. `npm run yayinla -- https://merkez-adresi "Neler değişti"`
3. Sürüm önce **pilot** şubelere gider. Sorunsuzsa panelde **Güncellemeler > Tüm şubeler** seçin.

Şube internete bağlanınca sürümü indirir (yarım kalırsa devam eder), imzasını doğrular, kasa kapalıyken ve açık adisyon yokken kurar. Önce yedek alınır; yeni sürüm açılmazsa veri dahil eski hâline döner ve panelde görünür.

İlk yayında `~/.cevikpos/yayinci-ozel-anahtar.pem` oluşur. **Bu dosyayı USB belleğe yedekleyin, kimseyle paylaşmayın.** Kaybolursa şubelere uzaktan güncelleme gönderilemez, çalınırsa sizin adınıza sürüm imzalanabilir. Node.js, PostgreSQL ve başlatıcı uzaktan güncellenmez; bunlar için yeni kurulum dosyası üstüne kurulur.

<a id="yedek"></a>

## 16. Yedek

Kasa her gün ve her kasa kapanışından sonra yedek alır, son 21 yedeği saklar. **Ayarlar > Genel > İkinci yedek klasörü** ile USB diske de kopyalanır; disk arızasına karşı bunu mutlaka ayarlayın. Yedekler müşteri bilgisi içerir. Geri dönüş aynı ekrandadır ve önceki veritabanını silmez.

<a id="ozellikler"></a>

## 17. Özellikler

| Alan | Neler var |
|---|---|
| Satış | Masa, gel-al, paket; porsiyon/ekstra, not, tutarla veya ürün seçerek bölme, taşıma, birleştirme, indirim, ikram, iptal, tükendi, kalan porsiyon, arama, barkod, terazi etiketi, kiloyla satış, menü (kombo), servis sırası ve marş, kanala göre fiyat |
| Ödeme | Nakit, kart, yemek kartı, online, veresiye, puan, kupon, döviz, önceden yüklenen kart; iade ve düzeltme |
| Yasal belge | Beko X30TR/300TR yazarkasa, Nilvera üzerinden e-Fatura, e-Arşiv ve e-Adisyon |
| Mutfak | İstasyonlu mutfak ekranı, kategori bazında ağ yazıcısı, hazırlama süresi, garsona hazır bildirimi |
| Salon ekranları | `http://KASA-IP:3000/ekran/`: gel-al numaraları, menü, müşteri ekranı. **Ayarlar > Genel > Servis** bölümünden açılır |
| Paket | Müşteri ve adres kaydı, kurye ve kurye hesabı, teslimat durumu, haritada adres, arayan ekranı, Vigo kuryesi çağırma |
| Müşteri | Veresiye sınırı ve tahsilatı (otelde oda hesabı için "Oda 101" adıyla müşteri açın), puan, seviye, damga kartı, doğum günü listesi, geçmiş, rezervasyon (web talebi ve bekleme listesi dahil), etkinlik/catering teklifi ve kapora |
| Sipariş kanalı | Türkçe/İngilizce menü, masada QR, web'den gel-al/paket, kiosk, Yemeksepeti, GetirYemek, Trendyol Go, diğerleri için sipariş API'si |
| Stok | Reçeteden düşüm, alış, fire, sayım, ortalama maliyet, kritik stok, ürün maliyet oranı, yarı mamul üretimi, parçalama, sipariş önerisi, şubeler arası sevkiyat |
| Alış ve gider | Tedarikçi hesabı, alış ve iade faturası, gider, kâr zarar özeti |
| Personel | Vardiya planı, puantaj, avans, demirbaş ve zimmet, fotoğraflı kontrol listesi, bordro (SGK, gelir ve damga vergisi; beyan verilmez) |
| Yönetim | Rol bazında **Yapabilir / Onayla yapar / Yapamaz**, kasa açılış/kapanış, işlem kaydı, mesai, kampanya |
| Rapor | Gün sonu, tarih aralığı, saat, personel, kategori, kanal, KDV, uyarılar, ertesi gün tahmini, Excel (CSV), muhasebe dosyası, borç/alacak denk yevmiye fişi, yazarkasa fişi işlenmeyen adisyonlar |
| Merkez | Şube karşılaştırma, toplu fiyat değiştirme, şube/anahtar yönetimi, sürüm dağıtımı, duyuru, kampanya ve kupon gönderme, menü kopyalama, personel/yetki/yazıcı/ayar gönderme, fotoğraflı denetim, yetkili panel kullanıcıları, müşteri puanı, destek talebi, franchise bedeli |

RobotPOS ile karşılaştırma ve eksik kalanlar: `belgeler/robotpos-karsilastirma.md`

### Satış ve destek için

- **Firmalar:** Her şube bir firmaya bağlıdır. Soldaki firma seçimi bütün ekranları o firmaya süzer. Fiyat, kampanya, kupon, menü ve ayar gönderimi iki firmaya birden yapılamaz; duyuru yapılabilir. Çok şubeli firma aboneliğini tek seferde ödeyebilir. Firmanın kendi merkez ofisi için **Kullanıcılar** bölümünde firmaya bağlı kullanıcı açılır; kişi yalnız kendi şubelerini görür.
- **Raporlar:** Panelde **Raporlar**, patronun telefonunda **Rapor** sekmesi. Tarih aralığı ve şube seçilir; ciro, şube, saat, ürün, kategori, ödeme, kanal, personel, iptal ve KDV dökümü önceki dönemle karşılaştırılır (aynı haftanın günleri). Excel ve yazdır/PDF çıktısı vardır. Rakamlar kasadaki rapor ile aynı tanımı kullanır.
- **Patron sayfası (`/patron/`):** Patron firmaya bağlanırsa sonradan açılan şubeleri de görür. Restoran sahibi cirosunu telefondan görür, hiçbir şeyi değiştiremez. Hesap panelde **Patronlar** bölümünden açılır.
- **Kasada iki alan:** Satış herkese açıktır. Arka Ofis (menü, stok, personel, raporlar, ayarlar) yetkili PIN'i ister; sunucu da PIN girilmeden bu uçları açmaz ve işlemi PIN'i girenin adına yazar. **Ayarlar > Genel** ekranından kapatılabilir.
- **Lisanslar:** Önce **Lisanslar > Fiyatları düzenle** ile fiyatları yazın (fiyatı 0 olan satılamaz). **Lisans üret** firma, şube, cihaz sayıları (ana kasa, ek kasa, garson terminali, mutfak ekranı) ve aylık modülleri alır, kod verir ve lisans faturasını açar. Lisans tek seferliktir; deneme süresi verildiyse fatura ödenince kalkar. Aynı ekran neyin kaç firmada ve şubede olduğunu, kaç cihazın kullanıldığını gösterir.
- **Cihazlar:** Yeni cihaz ilk girişte türünü sorar ve o türde boş lisans ister. Mutfak ekranı lisansı yalnız mutfak ekranını açar; bilgisayar garson terminali olamaz. Kasa bilgisayarı ve kayıtlı cihazlar hiç durmaz; 30 gün girmeyen cihaz yerini boşaltır. Sahibi **Ayarlar > Lisans** ekranından cihaz kaldırabilir.
- **Şube kartı:** **Şubeler > Aç** lisans, cihaz, anahtar (yenile, iptal et), iç not, destek, ödeme ve yapılan işlemleri tek yerde gösterir.
- **Faturalar:** Modül faturaları her ayın 1'inde kendiliğinden çıkar, 10 gün içinde ödenir (KDV %20). 15 günden fazla gecikirse o şubenin QR menü, web sipariş, stok ve kiosk modülleri kapanır, ödeme girilince açılır. Satış, yemek platformları ve e-fatura hiç durmaz. Bu kayıt resmî fatura değildir: e-faturayı kendi programınızda kesip numarasını buraya yazın.
- **Menüyü Excel'den yükleme**, ürün fotoğrafı ve **Ayarlar > Masalar ve tablet** bağlantı kodu kasadadır.
- **Toplu ve ileri tarihli fiyat değişikliği** Menü ekranında, **müşteri grupları** Müşteriler ekranında, şubelere **yeni ürün** gönderme merkez panelinde Menü ve fiyat altındadır.
- **Kılavuz:** Kasada sağ üstteki **Yardım**. Kurulum günü için `belgeler/restorana-kurulum-listesi.md`, satış için `belgeler/fiyat-onerisi.md`, destek için `belgeler/destek-duzeni.md`, tanıtım sayfası için `tanitim/` (iletişim bilgisi eklenmeli).

### Yemek platformları

Bağlantı merkezdedir: panelde **Yemek platformları > Platform bağla**. Sipariş kasaya düşer; onay, hazır, yola çıktı, teslim ve ret bilgisi platforma kendiliğinden gider. Kasada tükendi denen ürün platformda kapanır. Sunucudaki `.env` dosyasında `PLATFORM_ANAHTARI` dolu olmalı; firma anahtarları bununla şifrelenir, değişirse yeniden girilir.

| Platform | Firmaya verilecek | Firmadan alınacak |
|---|---|---|
| Trendyol Go | – | Satıcı no, mağaza no, API anahtarı ve gizli anahtar |
| Yemeksepeti | Paneldeki Base URL ve Remote ID | Kullanıcı adı, şifre, gizli anahtar, zincir kodu, platform kodu, canlı servis adresi |
| GetirYemek | Paneldeki iki adres ve x-api-key | Uygulama anahtarı, restoran anahtarı |

Yemeksepeti ve Getir siparişi sizin sunucunuza gönderir: alan adı ve HTTPS şarttır. Önce **Test** ortamıyla bağlayın. Getir, durum bildirimleri arasında en az bir dakika ister; "hazır" bildirimi bu yüzden gecikebilir.

**Eksik ürün:** Gelen siparişte **Eksik ürün var** denirse ürün çıkarılır, kalanla onaylanır ve platforma bildirilir. Trendyol'da istenen adet çıkar; Yemeksepeti'nde müşterinin izin verdiği ürünler çıkar. Getir'de yoktur. Platform değişikliği kabul etmezse kasada uyarı çıkar. Migros Yemek'in açık geliştirici belgesi yoktur; firmadan belge alınınca eklenir.

### Yazarkasa, e-Fatura ve kurye firması

Hepsi kasada **Ayarlar** ekranındadır. Anahtarlar yalnız o bilgisayarda (ve yedeğinde) durur, ekrana geri gösterilmez, merkeze gitmez.

- **Yazarkasa:** [Token başvurusu](https://developer.tokeninc.com/token-developer-portal-1/partner-and-isyeri-basvuru-sureci/surec-bilgilendirmesi) ve [test onayı](https://developer.tokeninc.com/token-developer-portal-1/x-platform/token-x-connect-wire/test-and-onay/test-surecimiz) gerekir. Token'ın verdiği 64 bit dosyaları `C:\ProgramData\CevikPOS\yazarkasa` klasörüne kopyalayın, cihazda **TokenX Connect (Kablolu)** ekranını açın. "Deneme cihazı" gerçek fiş basmaz.
- **e-Fatura:** [Nilvera](https://developer.nilvera.com/) üyeliği ve API anahtarı gerekir. Hesap kapanınca **Kasa > Fatura kes**. Alıcı mükellefse e-Fatura, değilse e-Arşiv kesilir. İnternet yoksa sırada bekler. Aynı satışa hem fiş hem fatura kesilmez; yazarkasa bağlıysa ödeme alırken **Fatura kesilecek** işaretlenir.
- **e-Adisyon:** Nilvera ayarında adisyon serisi yazılınca masa hesabı kapandıkça gönderilir. Zorunluluk GİB bildirimiyle başlar; açmadan önce mali müşavire sorun.
- **Vigo:** [Vigo iş ortaklığı](https://developers.vigo.ist/docs) ve onaylı alım noktası gerekir. Paket ekranında **Vigo çağır**.
- **Yevmiye fişi:** Raporlar ekranından CSV iner; hesap kodlarını muhasebeciniz söyler (**Hesap kodları**). Muhasebe programına Excel aktarımıyla alınır. Veresiye tahsilatı ve kapora da dosyadadır; ikisi de Veresiye hesabına alacak yazılır, muhasebeci kaporayı isterse avans hesabına aktarır.

### Diğer platformlar için sipariş API'si

Panelde şubeye **Entegrasyon** anahtarı oluşturun. Köprü yazılımı siparişi şöyle gönderir (tutarlar kuruş):

```
POST /api/integration/orders      Authorization: Bearer ri_...
{ "source": "yemeksepeti", "external_ref": "12345", "type": "delivery", "name": "Ali", "phone": "05321234567",
  "address": "...", "prepaid": true, "items": [{ "name": "Lahmacun", "qty": 2, "price": 15500, "note": "" }] }
GET  /api/integration/orders/<id>         → status: pending | accepted | rejected, delivery_status
POST /api/integration/orders/<id>/cancel  → platform iptali; sonuç yukarıdaki durumdan okunur
GET  /api/integration/menu                → fiyat ve tükenen ürünler (sold_out)
```

Aynı `external_ref` ikinci kez sipariş açmaz. Ürünler menüdeki adla eşleşir; porsiyonu zorunlu üründe ilk seçenek alınır, seçim ayrıntısını `note` alanına yazın.

### Satış verisi API'si

Panelde şubeye **Satış verisi** anahtarı oluşturun. Muhasebe veya rapor yazılımı bir iş gününü okur; anahtar başka bir şeye izin vermez.

```
GET /api/data/sales?day=2026-01-31      Authorization: Bearer rd_...
```

<a id="gelistirme"></a>

## 18. Geliştirme

Node.js 20.11+ ve PostgreSQL 14+ gerekir (`docker compose up -d` PostgreSQL'i açar).

```
npm install
npm run setup     # veritabanları, örnek menü, .env
npm run dev       # POS http://127.0.0.1:3000, merkez http://127.0.0.1:4000
npm test
```

| Komut | İş |
|---|---|
| `npm run rehber` | README'deki satır numaralarını ve tabloları günceller |
| `npm run restoran:ekle -- "Ad"` | Merkeze şube ekler, anahtarı bir kez gösterir |
| `npm run yedekle` / `npm run geri-yukle -- dosya` | Elle yedek ve geri dönüş |
| `node windows/deneme.mjs` | Kurulu kasayı uçtan uca dener (GitHub Actions her gönderimde Windows'ta çalıştırır) |

`v0.3.0` gibi bir etiket gönderilince kurulum dosyası Releases bölümüne eklenir.

<a id="kurallar"></a>

## 19. Temel kurallar

- Tutarlar kuruş cinsinden tam sayıdır. İş günü saat 05:00'te döner.
- Satış kaydı silinmez. İade, eksi tutarlı ayrı bir satırdır.
- Her değişiklik satışla aynı işlemde `outbox` kuyruğuna yazılır. Merkez tekrar gelen kaydı çoğaltmaz, eskiyle yeniyi ezmez. Günde bir kez son 7 günün tahsilatı karşılaştırılır.
- Müşteri adı, telefonu, adresi ve PIN bilgisi satış aktarımıyla merkeze gitmez. Web ve platform siparişi ile web rezervasyonundaki müşteri bilgisi, kasa kaydı alınca merkezden silinir. Değerlendirmede yazılan iletişim bilgisi, 6 ay geçtikten sonra gelen ilk değerlendirmede silinir.
- `migrations/` altındaki yayınlanmış dosya **değiştirilmez**, yenisi eklenir.

<a id="canli"></a>

## 20. Canlı kullanımdan önce

- **Dış bağlantılar gerçek hesapla denenmedi.** Yazarkasa, Trendyol, Yemeksepeti, Getir, Nilvera, Vigo ve CIDShow firmaların belgelerine göre yazıldı ve taklit sunucularla sınandı. Her birini önce firmanın deneme ortamında, sonra tek restoranda deneyin. İlk faturaları mali müşavire gösterin.
- Fiş yazıcısı yalnızca yazılımla sınandı; gerçek cihazda deneyin.
- **Kurulum gerçek Windows 11'de yapıldı (0.9.1).** Sonraki sürümler Wine 11 altında uçtan uca denenir. Dokunmatik ekran, yazıcı ve Windows açılışında kendiliğinden başlama her müşteride ayrıca denenmelidir.
- Restoranla KVKK ve veri işleme sözleşmesi yapın. `belgeler/` altındaki metinler taslaktır, avukata gösterin. Müşterinin silme talebi Müşteriler ekranından yapılır; eski yedeklerdeki kopya, yedek süresi dolunca silinir. Yedeğe dönülürse silme yeniden yapılmalıdır.

<a id="degisiklikler"></a>

## 21. Son değişiklikler

En yenisi üstte. Her yenilikte bir satır eklenir.

| Tarih | Ne değişti | Nerede |
|---|---|---|
| 2 Ocak 2027 | README, yer gösteren sistem rehberine dönüştü; kodla birlikte kendini günceller | `scripts/rehber.js`, `test/rehber.test.js` |
| 2 Ocak 2027 | Sosyal medya görselleri ve paylaşım metinleri | `tanitim/sosyal/` |
| 31 Aralık 2026 | Plesk’te kurulumsuz önizleme | `src/plesk/onizleme.js`, `onizleme/` |
| 31 Aralık 2026 | Plesk kurulumu ve Node.js 20 desteği | `app.cjs`, `web.config`, `src/plesk/server.js`, `src/central/baslat.js` |
| 31 Aralık 2026 | QR Menü sitesi bağlantısı | `src/local/qrmenu/index.js` |
| 0.10.1 | Kasanın yeni tasarımı: Ana Sayfa, renkli kartlar, masa durumları | [public/app.js:55](src/local/public/app.js#L55 "VIEWS.home = {"), `src/local/public/style.css` |
| 0.10.0 | Satış ve Arka Ofis ayrıldı, Arka Ofis PIN’le açılır | `src/local/auth.js`, `src/local/migrations/017_arka_ofis.sql` |
