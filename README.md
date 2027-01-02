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
| Dar ekran (küçük kasa, tablet) düzeni | [public/style.css:177](src/local/public/style.css#L177 "/* Dar kasa ekranı") |
| Panelin görünümü | `src/central/public/panel.css` |

### Menü ve Ana Sayfa (kasa)

| Değiştirmek istediğim | Yeri |
|---|---|
| Menüdeki bir ekranın adı | [public/app.js:16](src/local/public/app.js#L16 "const VIEWS = {") |
| Satış alanındaki ekranlar ve sırası | [public/app.js:41](src/local/public/app.js#L41 "const SALES =") |
| **Modüllerin adı, sırası, sekmeleri** | [public/moduller.js:3](src/local/public/moduller.js#L3 "export const MODULES") |
| Modül aç/kapat ekranı | [public/app.js:113](src/local/public/app.js#L113 "function renderModules(") |
| Modül kapalıyken hangi kayıt engellenir (sunucu) | [local/cihaz.js:44](src/local/cihaz.js#L44 "const LOCKS =") |
| Sekme çubuğu | [public/app.js:109](src/local/public/app.js#L109 "const tabs = now"), görünümü [public/style.css:171](src/local/public/style.css#L171 "#sekmeler { display: flex") |
| Ekranın rengi ve bir satırlık açıklaması | [public/app.js:55](src/local/public/app.js#L55 "const LOOK =") |
| Ana Sayfa’nın içeriği | [public/app.js:65](src/local/public/app.js#L65 "VIEWS.home = {") |
| Ana Sayfa’daki sayı kutuları (tahsilat, dolu masa) | [public/app.js:75](src/local/public/app.js#L75 "'Bugünkü tahsilat'") |
| Arka Ofis sayfası | [public/app.js:89](src/local/public/app.js#L89 "VIEWS.back = {") |
| Arka Ofis PIN penceresi | [public/app.js:123](src/local/public/app.js#L123 "const askOffice") |
| Arka Ofis’e girebilen yetkiler | [local/auth.js:82](src/local/auth.js#L82 "OFFICE_KEYS =") |
| Arka Ofis kilidinin sunucudaki süresi | [local/auth.js:82](src/local/auth.js#L82 "OFFICE_MIN =") |
| Cihaz türünü soran pencere | [public/app.js:183](src/local/public/app.js#L183 "Bu cihaz ne için kullanılacak?") |

### Masa ve sipariş

| Değiştirmek istediğim | Yeri |
|---|---|
| Masalar ekranı | [public/orders.js:77](src/local/public/orders.js#L77 "function renderTables(") |
| Al Götür ekranı | [public/orders.js:70](src/local/public/orders.js#L70 "export function renderTakeaway(") |
| Satış ekranı (kategori solda, ürün ortada, hesap ve ödeme sağda) | [public/orders.js:108](src/local/public/orders.js#L108 "function renderOrder(") |
| Kişi sayısı penceresi | [public/orders.js:86](src/local/public/orders.js#L86 "Kaç kişi?") |
| Ürün notu penceresi | [public/orders.js:205](src/local/public/orders.js#L205 "const writeNote =") |
| “Mutfağa gönder” düğmesi | [public/orders.js:377](src/local/public/orders.js#L377 "'Mutfağa gönder'") |
| “Hesap yazdır” düğmesi | [public/orders.js:376](src/local/public/orders.js#L376 "'Hesap yazdır'") |
| Alttaki işlem sırası (not, müşteri, indirim, kupon, taşı) | [public/orders.js:289](src/local/public/orders.js#L289 "const tools =") |
| Adet düğmeleri (1×–6×) | [public/orders.js:338](src/local/public/orders.js#L338 "const drawCounts =") |
| Yarım ve bir buçuk porsiyonun fiyatı (sunucu) | [local/orders.js:166](src/local/orders.js#L166 "// Yarım ve bir buçuk porsiyon") |
| Masa alanı düğmeleri (Salon, Bahçe) | [public/orders.js:97](src/local/public/orders.js#L97 "class: 'alan-sec'") |
| Satış ekranının renkleri ve ölçüleri | [public/style.css:209](src/local/public/style.css#L209 "/* Satış ekranı:") |
| Ortak renkler (yeşil onay, mavi ödeme, kırmızı silme) | [public/style.css:233](src/local/public/style.css#L233 "/* Ortak renk dili:") |
| Ana sayfadaki büyük kutular | [public/style.css:240](src/local/public/style.css#L240 ".satis .kisayol { flex") |
| Mutfak fişinin renk değiştirme süresi (8 ve 15 dakika) | [public/orders.js:525](src/local/public/orders.js#L525 "min >= 15 ? 'late'") |
| Paket aşamalarının renkleri | [public/style.css:250](src/local/public/style.css#L250 "/* Paket: her aşamanın") |
| Menü düzenlemedeki ürün tuşları | [public/admin.js:101](src/local/public/admin.js#L101 "class: 'urunler'") |
| Alerjen listesi (14 alerjen) | [marka/alerjen.js:2](src/shared/marka/alerjen.js#L2 "export const ALLERGENS") |
| QR menü ve kioskta alerjen, kalori yazısı | [menu-page/menu.js:57](src/shared/menu-page/menu.js#L57 "const facts =") |
| Kiosk görünümü | [menu-page/index.html:38](src/shared/menu-page/index.html#L38 "/* Kiosk:") |
| Firma ve kurucu panelinin renkleri | [public/panel.css:25](src/central/public/panel.css#L25 "/* Başlık simgesi") |
| İndirim penceresi | [public/orders.js:234](src/local/public/orders.js#L234 "formDialog('İndirim'") |
| Masa taşıma ve birleştirme penceresi | [public/orders.js:261](src/local/public/orders.js#L261 "dialog('Masa taşı veya birleştir'") |
| Masaya ürün eklemenin kuralı (sunucu) | [local/orders.js:368](src/local/orders.js#L368 "app.post('/api/tables/:id/items'") |
| Ürün fiyatı ve seçenek hesabı (sunucu) | [local/orders.js:156](src/local/orders.js#L156 "async function addItem(") |
| Al götür ve paket fiyatı farkı (sunucu) | [local/orders.js:148](src/local/orders.js#L148 "export const channelPrice") |
| İndirim kuralı (sunucu) | [local/orders.js:592](src/local/orders.js#L592 "app.post('/api/orders/:id/discount'") |
| Masa taşıma kuralı (sunucu) | [local/orders.js:617](src/local/orders.js#L617 "app.post('/api/orders/:id/move'") |

### Mutfak, ödeme ve kasa

| Değiştirmek istediğim | Yeri |
|---|---|
| Mutfak ekranı | [public/orders.js:515](src/local/public/orders.js#L515 "export function renderKitchen(") |
| Mutfağa gönderme kuralı (sunucu) | [local/orders.js:53](src/local/orders.js#L53 "async function sendToKitchen(") |
| Ödeme penceresi | [public/orders.js:402](src/local/public/orders.js#L402 "function payDialog(") |
| Tek dokunuşla Nakit / Kart | [public/orders.js:332](src/local/public/orders.js#L332 "const quickPay =") |
| Adisyondaki Nakit, Kart, Yemek kartı düğmeleri | [public/orders.js:334](src/local/public/orders.js#L334 "const payBy =") |
| Rakam tuşları | [public/orders.js:388](src/local/public/orders.js#L388 "function numPad(") |
| Ödemeler ve iade penceresi | [public/orders.js:482](src/local/public/orders.js#L482 "export function paymentsDialog(") |
| Ödeme kuralı (sunucu) | [local/orders.js:690](src/local/orders.js#L690 "app.post('/api/orders/:id/payments'") |
| Hesabın kapanması (sunucu) | [local/orders.js:74](src/local/orders.js#L74 "async function closeOrder(") |
| İade kuralı (sunucu) | [local/orders.js:737](src/local/orders.js#L737 "app.post('/api/payments/:id/refund'") |
| Kasa ekranı | [public/cash.js:12](src/local/public/cash.js#L12 "export function render(") |
| Kasa kapatma penceresi | [public/cash.js:34](src/local/public/cash.js#L34 "const countCash =") |
| Gün sonu kontrol listesi | [public/cash.js:31](src/local/public/cash.js#L31 "dialog('Gün sonu kontrolü'") |
| Para çekmecesi ne zaman açılır | [local/printing.js:79](src/local/printing.js#L79 "export async function openDrawer(") |
| Çekmeceyi elle açma (sebep sorar) | [public/cash.js:25](src/local/public/cash.js#L25 "const openDrawer =") |
| Kasa kapatma hesabı (sunucu) | [local/cash.js:73](src/local/cash.js#L73 "app.post('/api/cash/close'") |
| Gün Sonu ekranı | [public/cash.js:86](src/local/public/cash.js#L86 "export async function loadReport(") |

### Fiş ve yazıcı

| Değiştirmek istediğim | Yeri |
|---|---|
| Hesap fişinin içeriği | [local/printing.js:24](src/local/printing.js#L24 "export async function receipt(") |
| Mutfak fişinin içeriği | [local/printing.js:11](src/local/printing.js#L11 "export function kitchenTicket(") |
| Yazıcı komutları ve Türkçe karakterler | [local/printing.js:51](src/local/printing.js#L51 "export function toEscPos(") |
| Hangi fiş hangi yazıcıya gider | [local/printing.js:86](src/local/printing.js#L86 "export async function queueKitchen(") |
| Yazıcı ayar penceresi | [public/admin.js:233](src/local/public/admin.js#L233 "head('Fiş yazıcıları'") |

### Paket, müşteri, rezervasyon ve gelen sipariş

| Değiştirmek istediğim | Yeri |
|---|---|
| Paket Servis ekranı | [public/modules.js:115](src/local/public/modules.js#L115 "export const delivery = {") |
| Kuryeye verme penceresi | [public/modules.js:122](src/local/public/modules.js#L122 "formDialog('Kuryeye ver'") |
| Müşteriler ekranı | [public/modules.js:53](src/local/public/modules.js#L53 "export const customers = {") |
| Müşteri kayıt penceresi | [public/modules.js:20](src/local/public/modules.js#L20 "export function editCustomer(") |
| Rezervasyon ekranı | [public/modules.js:140](src/local/public/modules.js#L140 "export const reservations = {") |
| Gelen siparişler penceresi | [public/modules.js:326](src/local/public/modules.js#L326 "export const showIncoming") |
| Gelen siparişi onaylama kuralı (sunucu) | [local/orders.js:276](src/local/orders.js#L276 "export const acceptIncoming") |
| Sipariş kaynaklarının adları (Yemeksepeti, Getir...) | [public/modules.js:16](src/local/public/modules.js#L16 "export const SOURCES") |
| Arayan müşteri penceresi | [public/app.js:284](src/local/public/app.js#L284 "dialog('Gelen arama'") |

### Arka Ofis

| Değiştirmek istediğim | Yeri |
|---|---|
| Menü ekranı | [public/admin.js:58](src/local/public/admin.js#L58 "export function renderMenu(") |
| Excel’den menü yükleme | [public/admin.js:18](src/local/public/admin.js#L18 "function importMenu("), kuralı [shared/menu-tablo.js:6](src/shared/menu-tablo.js#L6 "export function parseTable") |
| Toplu fiyat değişikliği | [public/admin.js:31](src/local/public/admin.js#L31 "function bulkPrices("), hesabı [local/fiyat.js:8](src/local/fiyat.js#L8 "export function newPrice(") |
| Kampanyalar | [public/modules.js:360](src/local/public/modules.js#L360 "export function campaignPanel(") |
| Kuponlar | [public/modules.js:348](src/local/public/modules.js#L348 "export function voucherPanel(") |
| Stok ekranı | [public/modules.js:183](src/local/public/modules.js#L183 "export const stock = {") |
| Reçete penceresi | [public/modules.js:202](src/local/public/modules.js#L202 "reçetesi`") |
| Reçeteden stok düşme (sunucu) | [local/stock.js:12](src/local/stock.js#L12 "export async function consumeStock(") |
| Alış ve gider ekranı | `src/local/public/ofis.js`, sunucu `src/local/tedarik.js` |
| Vardiya, puantaj, zimmet | `src/local/public/personel.js`, sunucu `src/local/personel.js` |
| Bordro hesabı | `src/shared/bordro.js`, ekranı `src/local/public/bordro.js` |
| Ayrıntılı raporlar | [public/modules.js:286](src/local/public/modules.js#L286 "export async function loadAnalysis("), sunucu [local/reports.js:64](src/local/reports.js#L64 "app.get('/api/reports/range'") |
| Ayarlar sekmeleri | [public/admin.js:130](src/local/public/admin.js#L130 "export function renderSettings(") |
| Hangi ayar hangi sekmede | [public/admin.js:129](src/local/public/admin.js#L129 "const TAB_OF =") |
| Genel ayarlar penceresi | [public/admin.js:175](src/local/public/admin.js#L175 "formDialog('Genel ayarlar'") |
| Restoranın hazır KVKK metni | [public/admin.js:116](src/local/public/admin.js#L116 "const privacySample =") |
| Servis ayarları penceresi | [public/admin.js:196](src/local/public/admin.js#L196 "formDialog('Servis ayarları'") |
| Ayarların başlangıç değerleri | [local/lib.js:28](src/local/lib.js#L28 "export const DEFAULT_SETTINGS") |
| Lisans ekranı | `src/local/public/lisans.js` |
| Kasanın bağlanacağı merkez adresi | [local/lisans.js:12](src/local/lisans.js#L12 "export const CENTRAL") |
| Deneme ve ek süre (gün) | [local/lisans.js:13](src/local/lisans.js#L13 "export const TRIAL_DAYS") |

### Kurucu ve firma paneli

| Değiştirmek istediğim | Yeri |
|---|---|
| Panel menüsünün sırası ve başlıkları | [public/panel.js:181](src/central/public/panel.js#L181 "const GROUPS =") |
| Giriş ekranı | [public/panel.js:39](src/central/public/panel.js#L39 "function loginPage(") |
| Lisans fiyat listesi penceresi | [public/kurucu.js:111](src/central/public/kurucu.js#L111 "form('Fiyat listesi") |
| Lisans üretme penceresi | [public/kurucu.js:105](src/central/public/kurucu.js#L105 "form('Lisans üret'") |
| Hangi modül ücretsiz verilebilir | `src/central/migrations/016_moduller.sql` (`base`), kuralı [central/satis.js:15](src/central/satis.js#L15 "export const closedBase") |
| Satış, KDV ve vade kuralları (sunucu) | [central/satis.js:7](src/central/satis.js#L7 "VAT =") |
| Aylık fatura kesme (sunucu) | [central/satis.js:49](src/central/satis.js#L49 "export async function issueMonthly(") |
| Firma ekleme penceresi | [public/panel.js:86](src/central/public/panel.js#L86 "form('Yeni firma'") |
| Firmanın görebileceği bölümler | [central/kullanici.js:12](src/central/kullanici.js#L12 "export const COMPANY_SECTIONS") |
| Yeni panel adresinin hangi bölüme ait olduğu | [central/kullanici.js:10](src/central/kullanici.js#L10 "const PATHS =") |
| Raporlar ekranı | `src/central/ortak/rapor.js`, hesabı `src/central/rapor.js` |
| Gizlilik ve çerez sayfasının yazıları (`/gizlilik`) | [central/yasal.js:22](src/central/yasal.js#L22 "function page(d)"), çerez listesi [central/yasal.js:6](src/central/yasal.js#L6 "export const COOKIES") |
| Sayfadaki unvan, adres, e-posta | Kurucu paneli > Gizlilik metni, ekranı [public/kurucu.js:130](src/central/public/kurucu.js#L130 "legal: ['Gizlilik metni'") |
| CRM listesi, grupları ve müşteri kartı | [public/crm.js:2](src/central/public/crm.js#L2 "const LIST ="), grup kuralları [central/crm.js:86](src/central/crm.js#L86 "const GROUPS =") |
| Firmanın tek sipariş sayfası (`/s/…`) | şube kartı [siparis/siparis.js:4](src/central/siparis/siparis.js#L4 "const card ="), hangi bilgi görünür [central/siparis.js:15](src/central/siparis.js#L15 "export function mountOrderPage(") |
| Web sipariş saati ve pakette en az tutar | kural [central/siparis.js:11](src/central/siparis.js#L11 "export const WEB_CLOSED"), düzenleme penceresi [public/siparis.js:5](src/central/public/siparis.js#L5 "const edit = (b)") |
| Ortak puan ve veresiye | açma ve şubeler arası hesap [public/crm.js:21](src/central/public/crm.js#L21 "const share = guard"), öbür şubelerin toplamı [central/crm.js:14](src/central/crm.js#L14 "const SHARED ="), kasadaki kural (internet kesikken ne sayılır) [migrations/021_ortak_hesap.sql:10](src/local/migrations/021_ortak_hesap.sql#L10 "create function customer_money") |
| Menü şablonu ekranı: ürün listesi, ürün penceresi, toplu fiyat, gönderme | [public/sablon.js:33](src/central/public/sablon.js#L33 "const product = (p, k)"), toplu fiyat [public/sablon.js:58](src/central/public/sablon.js#L58 "const raise ="), gönderme [public/sablon.js:67](src/central/public/sablon.js#L67 "const publish =") |
| Merkezde stok tablosu, malzeme listesi, sipariş onay penceresi | [public/stok.js:35](src/central/public/stok.js#L35 "function levels(data)"), liste [public/stok.js:43](src/central/public/stok.js#L43 "function items(data)"), onay [public/stok.js:18](src/central/public/stok.js#L18 "const decide =") |
| İzin isteği kuralları ve onaylanınca plana işlenmesi | [local/izin.js:21](src/local/izin.js#L21 "export async function addLeave"), karar [local/izin.js:15](src/local/izin.js#L15 "export async function decideLeave"), kasa ekranı [public/personel.js:57](src/local/public/personel.js#L57 "const ask = () =>") |
| Görev verme ve bitirme | kasa kuralı [local/gorev.js:9](src/local/gorev.js#L9 "export async function addTask"), kasa penceresi [public/personel.js:48](src/local/public/personel.js#L48 "const addTask = () =>"), merkez penceresi [public/gorev.js:5](src/central/public/gorev.js#L5 "const add = async (branch"), telefonda [central/gorev.js:19](src/central/gorev.js#L19 "export const phoneTasks") |
| Özet ekranındaki uyarılar ve sınırları | uyarı cümleleri [central/yonetim.js:147](src/central/yonetim.js#L147 "export function branchAlerts"), varsayılan sınırlar [central/gorev.js:25](src/central/gorev.js#L25 "const LIMITS =") |
| Personelin telefonundaki sayfa | görünümü [personel/personel.js:18](src/central/personel/personel.js#L18 "async function load()"), verisi [central/personel.js:34](src/central/personel.js#L34 "export function mountStaffPage"), QR kodu [public/personel.js:71](src/local/public/personel.js#L71 "const phones = () =>") |
| Merkezde haftalık vardiya tablosu | [public/personel.js:12](src/central/public/personel.js#L12 "const views = { staff:"), merkeze hangi bilgi gider [local/izin.js:56](src/local/izin.js#L56 "export async function pushStaff") |
| Şubenin isteği ne zaman merkezin onayını bekler | [central/stok.js:21](src/central/stok.js#L21 "export const relay ="), onay ve ret [central/stok.js:67](src/central/stok.js#L67 "/api/panel/supply/:id/:action") |
| Şablondaki ürünün hangi bilgileri tutulur ve kontrol edilir | [central/sablon.js:27](src/central/sablon.js#L27 "function product(p)"), şubede işlenmesi [local/inbox.js:38](src/local/inbox.js#L38 "const copyMenu ="), reçetesi [local/inbox.js:21](src/local/inbox.js#L21 "async function setRecipe") |
| Seçeneklerin yazı biçimi (`Porsiyon*: Tam, Bir buçuk +150`) | [marka/secenek.js:5](src/shared/marka/secenek.js#L5 "export function textToOptions") |
| Kasa ile merkez arasında müşterinin hangi alanları gider | [shared/musteri.js:3](src/shared/musteri.js#L3 "export const FIELDS"), kasa tarafı [local/crm.js:109](src/local/crm.js#L109 "export async function syncCustomers(") |
| Patronun telefon sayfası | `src/central/patron/patron.js` |

### Müşterinin gördüğü sayfalar

| Değiştirmek istediğim | Yeri |
|---|---|
| QR menü, web sipariş ve kiosk sayfası | `src/shared/menu-page/menu.js`, görünümü `src/shared/menu-page/index.html` |
| Salon ekranları (sipariş numarası, menü) | `src/local/public/ekran/ekran.js` |
| Kasadaki Yardım sayfası | `src/local/public/kilavuz.html` |
| Tanıtım sayfası ve sosyal medya görselleri | `tanitim/` |

### Ekranda gördüğüm yazı hangi satırda?

Yazıyı burada aratın, üstüne basın; o satır açılır.

<details>
<summary><b>Kasa ekranlarındaki yazılar</b></summary>

<!-- otomatik:yazilar-kasa -->

| Dosya | Ekrandaki yazılar |
|---|---|
| [admin.js:1](src/local/public/admin.js#L1) | [… düzenle](src/local/public/admin.js#L13) · [Düzenle](src/local/public/admin.js#L13) · [Yükleme özeti](src/local/public/admin.js#L24) · [Menü yüklendi](src/local/public/admin.js#L26) · [Yükle](src/local/public/admin.js#L26) · [Kontrol et](src/local/public/admin.js#L27) · [Yüzde (%)](src/local/public/admin.js#L32) · [Tutar (TL)](src/local/public/admin.js#L32) · [Zam](src/local/public/admin.js#L32) · [İndirim](src/local/public/admin.js#L32) · [50 kuruş](src/local/public/admin.js#L33) · [Hepsini seç / kaldır](src/local/public/admin.js#L34) · [Toplu fiyat değişikliği](src/local/public/admin.js#L35) · [Yön](src/local/public/admin.js#L35) · [Tür](src/local/public/admin.js#L35) · [Miktar](src/local/public/admin.js#L35) · [Şuna yuvarla](src/local/public/admin.js#L35) · [… ürünün fiyatı değişecek](src/local/public/admin.js#L39) · [… ürün için plan kaydedildi](src/local/public/admin.js#L42) · [… fiyat değişti](src/local/public/admin.js#L42) · [Geri al](src/local/public/admin.js#L42) · [Eski fiyatlara dönüldü](src/local/public/admin.js#L42) · [Uygula](src/local/public/admin.js#L43) · [Listeyi gör](src/local/public/admin.js#L44) · […. Sonradan değişen … ürüne dokunulmadı.](src/local/public/admin.js#L49) · [Fiyat değişiklikleri](src/local/public/admin.js#L50) · [Plan iptal edildi](src/local/public/admin.js#L51) · [İptal et](src/local/public/admin.js#L51) · [… geri al](src/local/public/admin.js#L51) · [Satışta](src/local/public/admin.js#L66) · [Adet / porsiyon](src/local/public/admin.js#L66) · [Tartılı (fiyat 1 kg için)](src/local/public/admin.js#L66) · [Her yerde](src/local/public/admin.js#L67) · [Yalnızca masada](src/local/public/admin.js#L67) · [Yalnızca paket ve al götür](src/local/public/admin.js#L67) · [Aynı oran](src/local/public/admin.js#L68) · [Örn. dana kıyma, soğan, maydanoz, pul biber](src/local/public/admin.js#L70) · [Alerjen bilgisi girildi](src/local/public/admin.js#L71) · [Fotoğrafı kaldır](src/local/public/admin.js#L72) · [Ürünü düzenle](src/local/public/admin.js#L73) · [Yeni ürün](src/local/public/admin.js#L73) · [Barkod, tartı, satış kanalı](src/local/public/admin.js#L74) · [Satış birimi](src/local/public/admin.js#L74) · [Barkod (tartılı üründe terazideki ürün kodu)](src/local/public/admin.js#L74) · [Nerede satılır](src/local/public/admin.js#L74) · [Paket ve al götür fiyatı (TL)](src/local/public/admin.js#L74) · [Paket ve al götürde KDV (mali müşavirinize sorun)](src/local/public/admin.js#L74) · [Yarım porsiyon fiyatı (TL): satışta ½ ve 1½ tuşları çıkar](src/local/public/admin.js#L74) · [İçindekiler](src/local/public/admin.js#L75) · [İçindeki alerjenler](src/local/public/admin.js#L75) · [Porsiyon ve ekstralar](src/local/public/admin.js#L76) · [Açıklama (QR menüde görünür)](src/local/public/admin.js#L77) · [İngilizce ad](src/local/public/admin.js#L77) · [İngilizce açıklama](src/local/public/admin.js#L77) · [Fiyat](src/local/public/admin.js#L80) · [Paket fiyatı](src/local/public/admin.js#L80) · [Yarım porsiyon fiyatı](src/local/public/admin.js#L80) · [Genel mutfak yazıcısı](src/local/public/admin.js#L88) · [1 (hemen)](src/local/public/admin.js#L89) · [Kategoriyi düzenle](src/local/public/admin.js#L90) · [Yeni kategori](src/local/public/admin.js#L90) · [Toplu fiyat](src/local/public/admin.js#L96) · [Kategori ekle](src/local/public/admin.js#L96) · [Ürün ekle](src/local/public/admin.js#L97) · [Satışta değil](src/local/public/admin.js#L103) · [Tükendi](src/local/public/admin.js#L103) · […: ürün ekle](src/local/public/admin.js#L104) · [Personel](src/local/public/admin.js#L129) · [Roller ve yetkiler](src/local/public/admin.js#L129) · [Masalar](src/local/public/admin.js#L129) · [Garson tableti ve telefonu](src/local/public/admin.js#L129) · [Fiş yazıcıları](src/local/public/admin.js#L129) · [Yazarkasa](src/local/public/admin.js#L129) · [Sadakat](src/local/public/admin.js#L129) · [Kurye firması](src/local/public/admin.js#L129) · [Arayan numara](src/local/public/admin.js#L129) · [QR, web ve kiosk](src/local/public/admin.js#L129) · [Kiosk ve öneri](src/local/public/admin.js#L129) · [QR Menü sitesi](src/local/public/admin.js#L129) · [Değişmeyecekse boş bırakın](src/local/public/admin.js#L139) · [Çalışıyor](src/local/public/admin.js#L140) · [Kurye olarak paket taşır](src/local/public/admin.js#L141) · [Personeli düzenle](src/local/public/admin.js#L142) · [Yeni personel](src/local/public/admin.js#L142) · [Yapabilir](src/local/public/admin.js#L148) · [Onayla yapar](src/local/public/admin.js#L148) · [Yapamaz](src/local/public/admin.js#L148) · [Rolü düzenle](src/local/public/admin.js#L149) · [Yeni rol](src/local/public/admin.js#L149) · [Rol adı](src/local/public/admin.js#L149) · [Onaysız yapabileceği en yüksek indirim (%)](src/local/public/admin.js#L150) · [Mutfak](src/local/public/admin.js#L154) · [80 mm (42 karakter)](src/local/public/admin.js#L157) · [80 mm (48 karakter)](src/local/public/admin.js#L157) · [58 mm (32 karakter)](src/local/public/admin.js#L157) · [Kullanımda](src/local/public/admin.js#L158) · [Her ürünü ayrı bas (etiket yazıcısı)](src/local/public/admin.js#L158) · [Yazıcıyı düzenle](src/local/public/admin.js#L159) · [Yeni yazıcı](src/local/public/admin.js#L159) · [Yok](src/local/public/admin.js#L167) · [Bilgisayarın kendi yazıcısı](src/local/public/admin.js#L169) · [Çekmece yok](src/local/public/admin.js#L170) · [Yazarkasa fişi kesilmeyen adisyonları göster](src/local/public/admin.js#L172) · [Yazdığınız metnin yerine hazır metin konsun mu?](src/local/public/admin.js#L172) · [Hazır metni koy](src/local/public/admin.js#L172) · [Kasa açılmadan ödeme alınmasın](src/local/public/admin.js#L174) · [Arka ofise girerken yetkili PIN’i sorulsun](src/local/public/admin.js#L174) · [Müşteri kartları merkezle ve diğer şubelerle ortak olsun](src/local/public/admin.js#L174) · [Genel ayarlar](src/local/public/admin.js#L175) · [Restoran adı](src/local/public/admin.js#L175) · [Fiş alt yazısı](src/local/public/admin.js#L175) · [İptal sebepleri (her satıra bir tane)](src/local/public/admin.js#L176) · [Hesap fişi yazıcısı](src/local/public/admin.js#L176) · [Para çekmecesi hangi yazıcıya bağlı](src/local/public/admin.js#L176) · [Yemek kartları (her satıra bir tane)](src/local/public/admin.js#L176) · [İkinci yedek klasörü (USB disk veya başka bilgisayar)](src/local/public/admin.js#L176) · [KVKK aydınlatma metni (web siparişinde gösterilir)](src/local/public/admin.js#L176) · [KVKK metninde doldurulmamış yer var: …](src/local/public/admin.js#L177) · [Masadaki QR koddan sipariş alınsın](src/local/public/admin.js#L186) · [Web menüden al götür ve paket siparişi alınsın](src/local/public/admin.js#L186) · [Web siparişinde müşteri ileri saat seçebilsin (bugün ve y…](src/local/public/admin.js#L186) · [Kiosk ekranı açık (/kiosk/)](src/local/public/admin.js#L186) · [Web menüden rezervasyon talebi alınsın](src/local/public/admin.js#L186) · [QR, web ve kiosk ayarları](src/local/public/admin.js#L187) · [İleri saatli sipariş kaç dakika önce mutfağa düşsün](src/local/public/admin.js#L187) · [Masa açılırken kişi sayısı sor](src/local/public/admin.js#L191) · [Tezgâh satışı: giriş yapınca ve Al Götür’e dokununca boş …](src/local/public/admin.js#L191) · [Tek dokunuşla ödeme (Nakit ve Kart adisyonda durur, hesap…](src/local/public/admin.js#L191) · [Hazır ürünü garsona bildir](src/local/public/admin.js#L191) · [Salon ekranları açık (/ekran/)](src/local/public/admin.js#L191) · [Hesap fişine değerlendirme karekodu bas](src/local/public/admin.js#L191) · [Basılmasın](src/local/public/admin.js#L192) · [KDV istisnalı (diplomatik) satış yapılsın](src/local/public/admin.js#L193) · [Servis ayarları](src/local/public/admin.js#L196) · [Yemek hakkı](src/local/public/admin.js#L197) · [Kur anlaşılamadı: …](src/local/public/admin.js#L198) · [Seçin](src/local/public/admin.js#L204) · [Seviyeler (her satıra: ad, yıllık harcama TL, puan %)](src/local/public/admin.js#L205) · [Damga hangi kategoride](src/local/public/admin.js#L205) · [Damga için kategori seçin](src/local/public/admin.js#L206) · [Seviye anlaşılamadı: …](src/local/public/admin.js#L207) · [Destek](src/local/public/admin.js#L211) · [Sorununuzu yazın](src/local/public/admin.js#L211) · [Genel](src/local/public/admin.js#L215) · [Servis](src/local/public/admin.js#L217) · [Menü ekranı takvimi](src/local/public/admin.js#L218) · [Salondaki ekran her saat bütün menüyü gösterir.](src/local/public/admin.js#L218) · [Sadakat ayarları](src/local/public/admin.js#L219) · [Destek iste](src/local/public/admin.js#L220) · [Yazarkasa ayarları](src/local/public/admin.js#L221) · [Kurye firması ayarları](src/local/public/admin.js#L223) · [QR Menü sitesi ayarları](src/local/public/admin.js#L226) · [Arayan numara ayarları](src/local/public/admin.js#L227) · [Personel ekle](src/local/public/admin.js#L228) · [Rol ekle](src/local/public/admin.js#L230) · [Yazıcı ekle](src/local/public/admin.js#L233) · [Otomatik: dokununca açılır](src/local/public/admin.js#L240) · [Her zaman açık](src/local/public/admin.js#L240) · [Kapalı](src/local/public/admin.js#L240) · [Bu cihaz için kaydedildi](src/local/public/admin.js#L241) · [Ekran klavyesi](src/local/public/admin.js#L242) · [Bu cihazda](src/local/public/admin.js#L242) · [Salon](src/local/public/admin.js#L246) · [Masa ekle](src/local/public/admin.js#L248) · [Bölüm (Salon, Bahçe, Teras...)](src/local/public/admin.js#L248) · [Kaç masa](src/local/public/admin.js#L248) · [Ekle](src/local/public/admin.js#L248) · [Masayı düzenle](src/local/public/admin.js#L252) · [Bölüm](src/local/public/admin.js#L252) · [Masa adı](src/local/public/admin.js#L252) · [QR kodları yazdır](src/local/public/admin.js#L255) · [… … düzenle](src/local/public/admin.js#L256) · [Tableti bağla](src/local/public/admin.js#L259) |
| [app.js:1](src/local/public/app.js#L1) | [Masalar](src/local/public/app.js#L17) · [Al Götür](src/local/public/app.js#L18) · [Paket Servis](src/local/public/app.js#L19) · [Mutfak](src/local/public/app.js#L20) · [Kasa](src/local/public/app.js#L21) · [Müşteriler](src/local/public/app.js#L22) · [Rezervasyon](src/local/public/app.js#L23) · [Stok](src/local/public/app.js#L24) · [Alış ve gider](src/local/public/app.js#L25) · [Banka ve çek](src/local/public/app.js#L25) · [Personel](src/local/public/app.js#L26) · [Vardiyam](src/local/public/app.js#L27) · [Rezervasyonlar](src/local/public/app.js#L29) · [Modüller](src/local/public/app.js#L30) · [Menü](src/local/public/app.js#L31) · [Lisans](src/local/public/app.js#L32) · [Gün Sonu](src/local/public/app.js#L33) · [Ayrıntılı raporlar](src/local/public/app.js#L34) · [İşlem kayıtları](src/local/public/app.js#L34) · [Genel](src/local/public/app.js#L35) · [Personel ve yetki](src/local/public/app.js#L35) · [Masalar ve tablet](src/local/public/app.js#L35) · [Yazıcılar](src/local/public/app.js#L35) · [Yazarkasa ve e-Fatura](src/local/public/app.js#L35) · [Sadakat](src/local/public/app.js#L35) · [Paket ayarları](src/local/public/app.js#L35) · [QR ve online sipariş](src/local/public/app.js#L35) · [Yedek ve güncelleme](src/local/public/app.js#L35) · [Satış](src/local/public/app.js#L41) · [Masaya dokunun, siparişi girin.](src/local/public/app.js#L55) · [Tezgâhtan verilen siparişler.](src/local/public/app.js#L55) · [Paketler, kuryeler ve yol durumu.](src/local/public/app.js#L55) · [Hazırlanacak ürünler.](src/local/public/app.js#L55) · [Kasa açma, kapama ve para hareketleri.](src/local/public/app.js#L55) · [Masa ayırma ve bekleyen misafirler.](src/local/public/app.js#L55) · [Müşteri kaydı, puan ve veresiye.](src/local/public/app.js#L55) · [Vardiya ve mesai saatleriniz.](src/local/public/app.js#L55) · [Ürünler, fiyatlar ve kampanyalar.](src/local/public/app.js#L56) · [Malzeme, depo ve sayım.](src/local/public/app.js#L56) · [Alış faturaları, tedarikçiler ve giderler.](src/local/public/app.js#L56) · [Hesaplar, karttan yatanlar, çek ve senetler.](src/local/public/app.js#L56) · [Vardiya, mesai ve bordro.](src/local/public/app.js#L56) · [Günün satışı ve kasa durumu.](src/local/public/app.js#L56) · [Tarih aralığına göre satışlar.](src/local/public/app.js#L56) · [Kim, ne zaman, ne yaptı.](src/local/public/app.js#L57) · [Restoran bilgileri ve çalışma ayarları.](src/local/public/app.js#L57) · [Kim neyi yapabilir.](src/local/public/app.js#L57) · [Masa düzeni ve garson tabletleri.](src/local/public/app.js#L57) · [Mutfak ve hesap yazıcıları.](src/local/public/app.js#L57) · [Fiş ve fatura bağlantıları.](src/local/public/app.js#L57) · [Puan, seviye ve damga kartı.](src/local/public/app.js#L57) · [Kurye firması ve arayan numara.](src/local/public/app.js#L57) · [QR menü, web sipariş ve kiosk.](src/local/public/app.js#L57) · [Kullanmadığınız bölümü kapatın, gerekince açın.](src/local/public/app.js#L57) · [Yedekler ve program sürümü.](src/local/public/app.js#L57) · [Lisans süresi ve cihazlar.](src/local/public/app.js#L57) · [Ana Sayfa](src/local/public/app.js#L66) · [… / … dolu](src/local/public/app.js#L71) · [… açık](src/local/public/app.js#L71) · [Siparişler](src/local/public/app.js#L71) · [Aç, kapat](src/local/public/app.js#L71) · [Masa ayır](src/local/public/app.js#L71) · [Kayıt, puan](src/local/public/app.js#L71) · [Mesai](src/local/public/app.js#L71) · [Bugünkü tahsilat](src/local/public/app.js#L75) · [Geçen hafta bu saatte …](src/local/public/app.js#L75) · [Dolu masa](src/local/public/app.js#L76) · [Doluluk %…](src/local/public/app.js#L76) · [Açık hesap](src/local/public/app.js#L76) · [… adisyon](src/local/public/app.js#L76) · [Hesap bekleyen](src/local/public/app.js#L77) · [… adisyon mutfağa gitmedi](src/local/public/app.js#L77) · [Mutfağa gitmeyen yok](src/local/public/app.js#L77) · [… aç](src/local/public/app.js#L80) · [Arka Ofis](src/local/public/app.js#L81) · [… kapatılsın mı?](src/local/public/app.js#L115) · [Vazgeç](src/local/public/app.js#L116) · [Kapat](src/local/public/app.js#L116) · [Her zaman açık](src/local/public/app.js#L119) · [Lisansta yok. Satıcınızı arayın.](src/local/public/app.js#L119) · [… modülünü kapat](src/local/public/app.js#L119) · [… modülünü aç](src/local/public/app.js#L119) · […, PIN girin](src/local/public/app.js#L127) · [… (Arka Ofis)](src/local/public/app.js#L131) · [Arka ofis kilitlendi](src/local/public/app.js#L143) · [Bu cihaz ne için kullanılacak?](src/local/public/app.js#L183) · [… (… boş)](src/local/public/app.js#L184) · [… (dolu)](src/local/public/app.js#L184) · [Yetkili](src/local/public/app.js#L188) · [Kesintisiz](src/local/public/app.js#L188) · [İnternet gitse de satış sürer.](src/local/public/app.js#L188) · [Tek ekranda](src/local/public/app.js#L188) · [Masa, mutfak, kasa ve rapor bir arada.](src/local/public/app.js#L188) · [Örn. Lezzet Lokantası](src/local/public/app.js#L196) · [Kasa açılmadan ödeme alınmasın](src/local/public/app.js#L197) · [Masa açılırken kişi sayısı sor](src/local/public/app.js#L197) · [Hazır ürünü garsona bildir](src/local/public/app.js#L197) · [İşletme](src/local/public/app.js#L198) · [İşletmenizin adı](src/local/public/app.js#L198) · [Sahip Hesabı](src/local/public/app.js#L198) · [Yönetici adı ve PIN](src/local/public/app.js#L198) · [Çalışma Ayarları](src/local/public/app.js#L198) · [Sonra değiştirilebilir](src/local/public/app.js#L198) · [Restoran adı](src/local/public/app.js#L206) · [Adınız](src/local/public/app.js#L206) · [PIN (4-8 rakam)](src/local/public/app.js#L206) · [PIN tekrar](src/local/public/app.js#L206) · [Geri](src/local/public/app.js#L209) · [Kurulumu bitir](src/local/public/app.js#L209) · [İleri](src/local/public/app.js#L209) · [Mesajlar](src/local/public/app.js#L251) · [Mesai başladı](src/local/public/app.js#L254) · [Mesai bitti](src/local/public/app.js#L254) · [Merkeze aktarılamıyor, … kayıt sırada](src/local/public/app.js#L262) · [… kayıt sırada](src/local/public/app.js#L262) · [Merkezle eşit, …](src/local/public/app.js#L262) · [Henüz aktarım yok](src/local/public/app.js#L262) · [Son ödeme günü geçti.](src/local/public/app.js#L268) · [Son ödeme günü yaklaşıyor.](src/local/public/app.js#L268) · [Mesai bitir](src/local/public/app.js#L270) · [Mesai başlat](src/local/public/app.js#L270) · [Platform iptal etti: …](src/local/public/app.js#L273) · [Platform uyarısı: …](src/local/public/app.js#L273) · [Yeni sipariş: …](src/local/public/app.js#L273) · [İleri saatli: …](src/local/public/app.js#L273) · [Servise hazır: …](src/local/public/app.js#L276) · [Mesaj: …](src/local/public/app.js#L279) · [Gelen arama](src/local/public/app.js#L284) · [Paket siparişi aç](src/local/public/app.js#L285) · [Basılamayan fiş: …](src/local/public/app.js#L293) · [Basılamayan fişler](src/local/public/app.js#L294) · [Tekrar yazdır](src/local/public/app.js#L298) · [Zaman aşımına uğrayanları kaldır](src/local/public/app.js#L298) · [Kasa bağlantısı yok](src/local/public/app.js#L301) · [Düzenle](src/local/public/app.js#L308) · [Ayrıntı](src/local/public/app.js#L308) |
| [banka.js:1](src/local/public/banka.js#L1) | [Açılış](src/local/public/banka.js#L6) · [Karttan yatan](src/local/public/banka.js#L6) · [Gelen para](src/local/public/banka.js#L6) · [Giden para](src/local/public/banka.js#L6) · [Kasadan yatırılan](src/local/public/banka.js#L6) · [Kasaya çekilen](src/local/public/banka.js#L6) · [Hesaplar arası](src/local/public/banka.js#L6) · [Ödeme](src/local/public/banka.js#L6) · [Çek/senet](src/local/public/banka.js#L6) · [Çek](src/local/public/banka.js#L7) · [Senet](src/local/public/banka.js#L7) · [Ziraat TL](src/local/public/banka.js#L15) · [Hesabı düzenle](src/local/public/banka.js#L16) · [Banka hesabı ekle](src/local/public/banka.js#L16) · [Hesap adı](src/local/public/banka.js#L16) · [IBAN (isteğe bağlı)](src/local/public/banka.js#L16) · [Bugünkü bakiye (TL)](src/local/public/banka.js#L16) · [Karttan yatan (POS)](src/local/public/banka.js#L19) · [Kasadan bankaya yatır](src/local/public/banka.js#L19) · [Bankadan kasaya çek](src/local/public/banka.js#L19) · [Hesaplar arası aktar](src/local/public/banka.js#L19) · [Hangi hesaba](src/local/public/banka.js#L21) · [Tarih](src/local/public/banka.js#L21) · [Banka hareketi](src/local/public/banka.js#L22) · [İşlem](src/local/public/banka.js#L22) · [Hesap](src/local/public/banka.js#L22) · [Tutar (TL)](src/local/public/banka.js#L22) · [Not](src/local/public/banka.js#L22) · [… (borcu …)](src/local/public/banka.js#L23) · [Verilen çek veya senet](src/local/public/banka.js#L25) · [Alınan çek veya senet](src/local/public/banka.js#L25) · […, …, vade …](src/local/public/banka.js#L27) · [Önce banka hesabı ekleyin](src/local/public/banka.js#L28) · [Önce tedarikçi ekleyin](src/local/public/banka.js#L29) · […: tedarikçiye ver](src/local/public/banka.js#L29) · [Tedarikçi](src/local/public/banka.js#L29) · [Düşülen borç geri yazılır.](src/local/public/banka.js#L30) · [Karşılıksız yaz](src/local/public/banka.js#L30) · [Geri al](src/local/public/banka.js#L30) · [Banka hareketi silinir, kayıt yeniden bekleyene döner.](src/local/public/banka.js#L30) · [Tedarikçi borcu geri yazılır, kayıt yeniden bekleyene döner.](src/local/public/banka.js#L30) · [Karşılıksız](src/local/public/banka.js#L34) · [Tedarikçiye ver](src/local/public/banka.js#L34) · [Ödendi](src/local/public/banka.js#L34) · [Tahsil edildi](src/local/public/banka.js#L34) · [İşlemi geri al](src/local/public/banka.js#L34) · [Vade](src/local/public/banka.js#L35) · [Kime](src/local/public/banka.js#L35) · [Kimden](src/local/public/banka.js#L35) · [Durum](src/local/public/banka.js#L35) · [Tutar](src/local/public/banka.js#L35) · [Başlangıç](src/local/public/banka.js#L36) · [Bitiş](src/local/public/banka.js#L36) · [Bankadaki para](src/local/public/banka.js#L38) · [Ödenecek çek/senet](src/local/public/banka.js#L38) · [Alınacak çek/senet](src/local/public/banka.js#L38) · [Hesaplar](src/local/public/banka.js#L39) · [Bakiye](src/local/public/banka.js#L39) · [Verdiğimiz çek ve senetler](src/local/public/banka.js#L40) · [Çek/senet ver](src/local/public/banka.js#L40) · [Verdiğiniz çek veya senet yok.](src/local/public/banka.js#L40) · [Aldığımız çek ve senetler](src/local/public/banka.js#L40) · [Çek/senet al](src/local/public/banka.js#L40) · [Aldığınız çek veya senet yok.](src/local/public/banka.js#L40) · [Hareketler](src/local/public/banka.js#L41) · [… … hareketini sil](src/local/public/banka.js#L41) · [Hareket silinsin mi?](src/local/public/banka.js#L41) |
| [bordro.js:1](src/local/public/bordro.js#L1) | [… sayı olmalı](src/local/public/bordro.js#L5) · [Ücret](src/local/public/bordro.js#L7) · [Fazla mesai](src/local/public/bordro.js#L7) · [Prim ve ek ödeme](src/local/public/bordro.js#L7) · [Brüt kazanç](src/local/public/bordro.js#L7) · [SGK işçi payı](src/local/public/bordro.js#L7) · [İşsizlik işçi payı](src/local/public/bordro.js#L7) · [Gelir vergisi matrahı](src/local/public/bordro.js#L7) · [Yıllık kümülatif matrah](src/local/public/bordro.js#L7) · [Hesaplanan gelir vergisi](src/local/public/bordro.js#L7) · [Asgari ücret istisnası (gelir vergisi)](src/local/public/bordro.js#L7) · [Damga vergisi](src/local/public/bordro.js#L7) · [Asgari ücret istisnası (damga)](src/local/public/bordro.js#L7) · [Net ödenecek](src/local/public/bordro.js#L7) · [SGK işveren payı](src/local/public/bordro.js#L7) · [İşsizlik işveren payı](src/local/public/bordro.js#L7) · [İşverene toplam maliyet](src/local/public/bordro.js#L7) · [Kalem](src/local/public/bordro.js#L9) · [Tutar](src/local/public/bordro.js#L9) · [SGK tavanı (asgari ücretin katı)](src/local/public/bordro.js#L15) · [SGK işçi payı (%)](src/local/public/bordro.js#L15) · [İşsizlik işçi payı (%)](src/local/public/bordro.js#L15) · [SGK işveren payı (%)](src/local/public/bordro.js#L15) · [İşveren teşviki (puan, yoksa 0)](src/local/public/bordro.js#L15) · [İşsizlik işveren payı (%)](src/local/public/bordro.js#L15) · [Damga vergisi (%)](src/local/public/bordro.js#L15) · [… bordro oranları](src/local/public/bordro.js#L16) · [Brüt asgari ücret (TL)](src/local/public/bordro.js#L16) · [Ücret vergi dilimi …: %… üst sınırı (TL)](src/local/public/bordro.js#L17) · [Asgari ücret](src/local/public/bordro.js#L17) · [Vergi dilimi](src/local/public/bordro.js#L17) · [Onayla ve kaydet](src/local/public/bordro.js#L17) · [Net](src/local/public/bordro.js#L20) · [Brüt](src/local/public/bordro.js#L20) · […: bordro ücreti](src/local/public/bordro.js#L21) · [Anlaşılan ücret](src/local/public/bordro.js#L21) · [Aylık tutar (TL)](src/local/public/bordro.js#L21) · [… içinde bu programdan önce biriken vergi matrahı (TL)](src/local/public/bordro.js#L21) · [Matrah](src/local/public/bordro.js#L21) · [Saat](src/local/public/bordro.js#L26) · [Ek ödeme](src/local/public/bordro.js#L26) · [Bu ayın ücreti](src/local/public/bordro.js#L27) · [SGK günü (tam ay 30)](src/local/public/bordro.js#L27) · [Fazla mesai (saat, %50 zamlı)](src/local/public/bordro.js#L27) · [Prim ve ek ödeme (ücret gibi net veya brüt, TL)](src/local/public/bordro.js#L27) · [Not](src/local/public/bordro.js#L27) · [Hesapla](src/local/public/bordro.js#L27) · [Bordro kaydedildi](src/local/public/bordro.js#L27) · [Bordro](src/local/public/bordro.js#L30) · [Sil](src/local/public/bordro.js#L30) · [Kapat](src/local/public/bordro.js#L30) · [Bordro, …](src/local/public/bordro.js#L32) · [… oranlarını onayla](src/local/public/bordro.js#L32) · [… vergi dilimleri onaylanmadan bordro hesaplanmaz.](src/local/public/bordro.js#L33) · [… bordrosunu aç](src/local/public/bordro.js#L35) · [… bordro hazırla](src/local/public/bordro.js#L35) · [Yeniden hesapla](src/local/public/bordro.js#L35) · [Bordro hazırla](src/local/public/bordro.js#L35) · [… bordro ücreti](src/local/public/bordro.js#L35) |
| [cash.js:1](src/local/public/cash.js#L1) | [Kasayı aç](src/local/public/cash.js#L15) · [Kasadaki başlangıç parası (TL)](src/local/public/cash.js#L15) · [Nakit](src/local/public/cash.js#L17) · [Kart](src/local/public/cash.js#L17) · [Hediye / ön ödemeli kart yükle](src/local/public/cash.js#L18) · [Kart numarası (okutun veya yazın)](src/local/public/cash.js#L18) · [Ad (isteğe bağlı)](src/local/public/cash.js#L18) · [Yüklenen tutar (TL)](src/local/public/cash.js#L18) · [Ödeme](src/local/public/cash.js#L18) · [Para bozdurma](src/local/public/cash.js#L25) · [Çekmeceyi aç](src/local/public/cash.js#L25) · [Sebep](src/local/public/cash.js#L25) · [Açık adisyon yok](src/local/public/cash.js#L29) · [Açık paket yok](src/local/public/cash.js#L29) · [Yazarkasada bekleyen yok](src/local/public/cash.js#L29) · [Bütün fişler işlenmiş](src/local/public/cash.js#L30) · [Basılamayan fiş yok](src/local/public/cash.js#L30) · [Açık mesai yok](src/local/public/cash.js#L30) · [Gün sonu kontrolü](src/local/public/cash.js#L31) · [Vazgeç](src/local/public/cash.js#L32) · [Yine de saymaya geç](src/local/public/cash.js#L32) · [Saymaya geç](src/local/public/cash.js#L32) · [Saymadıysanız boş bırakın](src/local/public/cash.js#L35) · [… TL adedi](src/local/public/cash.js#L37) · [Gün sonu: 2. Sayım](src/local/public/cash.js#L38) · [Banknotları adetle say](src/local/public/cash.js#L38) · [Kasa kapandı](src/local/public/cash.js#L42) · [Olması gereken nakit](src/local/public/cash.js#L43) · [Nakit farkı](src/local/public/cash.js#L44) · [Kasadaki kart toplamı](src/local/public/cash.js#L45) · [Tamam](src/local/public/cash.js#L46) · [Kasayı kapat](src/local/public/cash.js#L47) · [Adisyon …: yazarkasa fişi](src/local/public/cash.js#L51) · [Fiş numarası](src/local/public/cash.js#L51) · [Çekmecede olmalı](src/local/public/cash.js#L57) · [Kart yükle](src/local/public/cash.js#L60) · [Açılış](src/local/public/cash.js#L64) · [Nakit satış](src/local/public/cash.js#L64) · [Kart satış](src/local/public/cash.js#L64) · [Giren / çıkan](src/local/public/cash.js#L65) · [Veresiye tahsilatı](src/local/public/cash.js#L65) · [Adisyon … fişini yazarkasaya gönder](src/local/public/cash.js#L75) · [Fişini kes](src/local/public/cash.js#L75) · [Adisyon … yazarkasa fişi](src/local/public/cash.js#L75) · [Fiş no gir](src/local/public/cash.js#L75) · [Adisyon … ödemeleri](src/local/public/cash.js#L77) · [Ödemeler](src/local/public/cash.js#L77) · [Tahsilat](src/local/public/cash.js#L94) · [Diğer](src/local/public/cash.js#L94) · [Kapanan adisyon](src/local/public/cash.js#L94) · [İndirim](src/local/public/cash.js#L94) · [İade](src/local/public/cash.js#L94) · [Kasalar](src/local/public/cash.js#L96) · [Fark](src/local/public/cash.js#L96) · [Kart farkı](src/local/public/cash.js#L96) · [Açık](src/local/public/cash.js#L96) · [Ürünler](src/local/public/cash.js#L97) · [Gün](src/local/public/cash.js#L101) · [Diğer ödemeler](src/local/public/cash.js#L103) · [Satılan ürünler](src/local/public/cash.js#L106) · [Ürün](src/local/public/cash.js#L106) · [Adet](src/local/public/cash.js#L106) · [İkram](src/local/public/cash.js#L106) · [Tutar](src/local/public/cash.js#L106) · [KDV dökümü (bilgi amaçlı)](src/local/public/cash.js#L107) · [Oran](src/local/public/cash.js#L107) · [KDV dahil satış](src/local/public/cash.js#L107) · [Bu gün satış yok.](src/local/public/cash.js#L107) · [Açan](src/local/public/cash.js#L108) · [Kapatan](src/local/public/cash.js#L108) · [Olması gereken](src/local/public/cash.js#L108) · [Sayılan](src/local/public/cash.js#L108) · [Sayılmadı](src/local/public/cash.js#L109) · [İşlem kaydı](src/local/public/cash.js#L110) · [Saat](src/local/public/cash.js#L110) · [Personel](src/local/public/cash.js#L110) · [Onaylayan](src/local/public/cash.js#L110) · [İşlem](src/local/public/cash.js#L110) · [Ayrıntı](src/local/public/cash.js#L110) |
| [core.js:1](src/local/public/core.js#L1) | [2-digit](src/local/public/core.js#L21) · [Tutar](src/local/public/core.js#L28) · [… 120,50 gibi yazılmalı](src/local/public/core.js#L30) · [Kaydet](src/local/public/core.js#L79) · [Vazgeç](src/local/public/core.js#L87) · [Sil](src/local/public/core.js#L109) · [Tamam](src/local/public/core.js#L111) · [Kasa bilgisayarına ulaşılamıyor](src/local/public/core.js#L124) · [İşlem yapılamadı](src/local/public/core.js#L130) · […. Onaylayabilecek personel tanımlı değil.](src/local/public/core.js#L138) · [Onay](src/local/public/core.js#L141) · [Fotoğraf açılamadı. JPG veya PNG seçin.](src/local/public/core.js#L155) · [Fotoğraf çok büyük](src/local/public/core.js#L163) |
| [depo.js:1](src/local/public/depo.js#L1) | [Ana depo](src/local/public/depo.js#L5) · [2-digit](src/local/public/depo.js#L6) · [Sayım](src/local/public/depo.js#L11) · [Depodan depoya taşı](src/local/public/depo.js#L11) · [Fire](src/local/public/depo.js#L11) · [Barkod](src/local/public/depo.js#L12) · [Nereye](src/local/public/depo.js#L13) · [Fire sebebi](src/local/public/depo.js#L13) · [… miktarı](src/local/public/depo.js#L16) · [… çıkar](src/local/public/depo.js#L16) · [Enter](src/local/public/depo.js#L20) · [Bulunamadı: …. Barkodu malzemenin Düzenle ekranından yazın.](src/local/public/depo.js#L22) · [Barkodlu işlem](src/local/public/depo.js#L25) · [İşlem](src/local/public/depo.js#L25) · [Depo](src/local/public/depo.js#L25) · [En az bir malzeme okutun](src/local/public/depo.js#L26) · [… malzeme taşındı](src/local/public/depo.js#L28) · [Kaydedildi, tutar farkı …](src/local/public/depo.js#L28) · [Bar](src/local/public/depo.js#L32) · [Kullanımda](src/local/public/depo.js#L32) · [Depoyu düzenle](src/local/public/depo.js#L33) · [Yeni depo](src/local/public/depo.js#L33) · [Depolar](src/local/public/depo.js#L35) · [… deposunu düzenle](src/local/public/depo.js#L35) · [Malzeme](src/local/public/depo.js#L36) · [Toplam](src/local/public/depo.js#L36) |
| [ekran.js:1](src/local/public/ekran/ekran.js#L1) | [Ekran açılamadı](src/local/public/ekran/ekran.js#L4) · [İndirim](src/local/public/ekran/ekran.js#L31) · [Ödenen](src/local/public/ekran/ekran.js#L31) · [Kalan](src/local/public/ekran/ekran.js#L31) · [Toplam](src/local/public/ekran/ekran.js#L31) · [Sipariş durumu](src/local/public/ekran/ekran.js#L43) · [Al götür numaraları: hazırlanan ve teslime hazır olanlar](src/local/public/ekran/ekran.js#L43) · [Menü ekranı](src/local/public/ekran/ekran.js#L43) · [Güncel fiyatlar ve tükenen ürünler](src/local/public/ekran/ekran.js#L43) · [Mesai karekodu](src/local/public/ekran/ekran.js#L43) · [Personel telefonuyla okutup giriş çıkış yapar](src/local/public/ekran/ekran.js#L43) · [Müşteri ekranı](src/local/public/ekran/ekran.js#L43) · [Kasa bilgisayarının ikinci monitöründe açık adisyon](src/local/public/ekran/ekran.js#L43) |
| [ekranayar.js:1](src/local/public/ekranayar.js#L1) | [Pzt](src/local/public/ekranayar.js#L4) · [Sal](src/local/public/ekranayar.js#L4) · [Çar](src/local/public/ekranayar.js#L4) · [Per](src/local/public/ekranayar.js#L4) · [Cum](src/local/public/ekranayar.js#L4) · [Cmt](src/local/public/ekranayar.js#L4) · [Paz](src/local/public/ekranayar.js#L4) · [Yüklü videoyu kaldır](src/local/public/ekranayar.js#L8) · [Kiosk ve öneri](src/local/public/ekranayar.js#L9) · [Video 40 MB’tan büyük](src/local/public/ekranayar.js#L11) · [Video yüklenemedi](src/local/public/ekranayar.js#L12) · [Kaydedildi](src/local/public/ekranayar.js#L17) · [Ekran …](src/local/public/ekranayar.js#L18) · [Takvimi düzenle](src/local/public/ekranayar.js#L19) · [Takvime ekle](src/local/public/ekranayar.js#L19) · [En az bir gün seçin](src/local/public/ekranayar.js#L20) · [En az bir kategori seçin](src/local/public/ekranayar.js#L20) · [Menü ekranı takvimi](src/local/public/ekranayar.js#L22) · [… sil](src/local/public/ekranayar.js#L23) · [Sil](src/local/public/ekranayar.js#L23) · [Kapat](src/local/public/ekranayar.js#L24) |
| [fiscal.js:1](src/local/public/fiscal.js#L1) | [Nakit](src/local/public/fiscal.js#L3) · [Kart](src/local/public/fiscal.js#L3) · [Yemek kartı](src/local/public/fiscal.js#L3) · [Online ödeme](src/local/public/fiscal.js#L3) · [Veresiye](src/local/public/fiscal.js#L3) · [Puan](src/local/public/fiscal.js#L3) · [Yazarkasa](src/local/public/fiscal.js#L10) · [Yazarkasa sırası bekleniyor.](src/local/public/fiscal.js#L12) · [Yazarkasaya gönderildi. Ödemeyi cihazdan tamamlayın.](src/local/public/fiscal.js#L12) · […. Cihaz yeniden bağlanınca sonuç kendiliğinden gelir.](src/local/public/fiscal.js#L13) · [Fiş çıktı mı?](src/local/public/fiscal.js#L16) · [Beklemeye devam et](src/local/public/fiscal.js#L18) · [Fiş çıkmadı, vazgeç](src/local/public/fiscal.js#L19) · [Vazgeç](src/local/public/fiscal.js#L20) · [Bu pencereyi kapat, arkada beklesin](src/local/public/fiscal.js#L20) · [Tekrar dene](src/local/public/fiscal.js#L22) · [Yazarkasasız kaydet](src/local/public/fiscal.js#L23) · [Kapat](src/local/public/fiscal.js#L24) · [Fiş kesildi: Z…/…](src/local/public/fiscal.js#L27) · [Örneğin: fiş cihazdan iptal edildi](src/local/public/fiscal.js#L50) · [Fiş Z…/…](src/local/public/fiscal.js#L51) · [Sırada](src/local/public/fiscal.js#L56) · [Cihazda bekliyor](src/local/public/fiscal.js#L56) · […, fiş Z…/…](src/local/public/fiscal.js#L57) · [Bağlı değil, fişi elle keseceğim](src/local/public/fiscal.js#L64) · [Beko X30TR veya 300TR (Token, kablolu)](src/local/public/fiscal.js#L64) · [Deneme cihazı (gerçek fiş basmaz)](src/local/public/fiscal.js#L64) · [Kendiliğinden](src/local/public/fiscal.js#L68) · [Cihaz](src/local/public/fiscal.js#L69) |
| [invoices.js:1](src/local/public/invoices.js#L1) | [Gönderiliyor](src/local/public/invoices.js#L4) · [Kesildi](src/local/public/invoices.js#L4) · [Kesilemedi](src/local/public/invoices.js#L4) · [İptal edildi](src/local/public/invoices.js#L4) · [… kesildi: …](src/local/public/invoices.js#L5) · [Fatura sırada, internet gelince gönderilecek](src/local/public/invoices.js#L5) · [Mükellef listesinde yok, e-Arşiv kesilecek. Bilgileri ell…](src/local/public/invoices.js#L13) · [Bilgileri getir](src/local/public/invoices.js#L17) · [Kimlik numarası vermiyor](src/local/public/invoices.js#L17) · [Ad soyad veya ünvan](src/local/public/invoices.js#L18) · [Vergi dairesi (şirketse)](src/local/public/invoices.js#L18) · [Adres](src/local/public/invoices.js#L18) · [İlçe](src/local/public/invoices.js#L18) · [Faturayı kes](src/local/public/invoices.js#L19) · [Adisyon …: …](src/local/public/invoices.js#L21) · [… adisyon gönderilmeyi bekliyor.](src/local/public/invoices.js#L24) · [… iptal edilsin mi?](src/local/public/invoices.js#L29) · [Fatura iptal edilsin mi?](src/local/public/invoices.js#L29) · [Sebep](src/local/public/invoices.js#L29) · [Fatura iptal edildi](src/local/public/invoices.js#L29) · [Faturayı iptal et](src/local/public/invoices.js#L29) · [Düzelt](src/local/public/invoices.js#L34) · [İptal](src/local/public/invoices.js#L35) · [Deneme (geçersiz fatura)](src/local/public/invoices.js#L40) · [Canlı](src/local/public/invoices.js#L40) · [Değişmeyecekse boş bırakın](src/local/public/invoices.js#L41) · [Ortam](src/local/public/invoices.js#L44) · [API anahtarı](src/local/public/invoices.js#L44) · [Bağlantıyı kaldır](src/local/public/invoices.js#L45) · [… bağlandı](src/local/public/invoices.js#L47) · [Deneme](src/local/public/invoices.js#L53) · [Seçin](src/local/public/invoices.js#L55) · [Kurye firması (Vigo)](src/local/public/invoices.js#L56) · [Alım noktası (bu şube)](src/local/public/invoices.js#L57) · [Kurye firması bağlandı](src/local/public/invoices.js#L60) · [Bağlandı. Yeniden açıp bu şubenin alım noktasını seçin.](src/local/public/invoices.js#L60) · [Bağlandı ama Vigo’da onaylı alım noktası yok](src/local/public/invoices.js#L60) · [Kasada olmayan ürünleri QR menüde gizle](src/local/public/invoices.js#L68) · [Menü gönderilemedi: …](src/local/public/invoices.js#L73) · [Menü henüz gönderilmedi.](src/local/public/invoices.js#L73) · [Menü gönderildi: … ürün](src/local/public/invoices.js#L76) · [Menüyü şimdi gönder](src/local/public/invoices.js#L76) · [QR Menü bağlantısı kaldırıldı](src/local/public/invoices.js#L77) · [QR Menü sitesi](src/local/public/invoices.js#L79) · [Bağlandı (…) ama menü gönderilemedi: …](src/local/public/invoices.js#L83) · [Bağlandı: …. Menü gönderildi.](src/local/public/invoices.js#L83) · [Bağlı değil](src/local/public/invoices.js#L88) · [CIDShow (USB)](src/local/public/invoices.js#L88) · [Arayan numara cihazı](src/local/public/invoices.js#L89) · [Cihaz](src/local/public/invoices.js#L89) · [Kaydedildi](src/local/public/invoices.js#L91) · [Nakit](src/local/public/invoices.js#L98) · [Kart](src/local/public/invoices.js#L98) · [Vigo kuryesi çağır](src/local/public/invoices.js#L99) · [Kapıda … nasıl ödenecek](src/local/public/invoices.js#L99) · [Kapıda nasıl ödeneceğini seçin](src/local/public/invoices.js#L100) · [Kurye çağrıldı](src/local/public/invoices.js#L100) · [Çağır](src/local/public/invoices.js#L100) · [Kurye iptal edilsin mi?](src/local/public/invoices.js#L102) · [Kuryeyi iptal et](src/local/public/invoices.js#L102) · [Yeniden dene](src/local/public/invoices.js#L105) · [Vigo çağır](src/local/public/invoices.js#L105) · [Kuryeye hazır olduğu bildirildi](src/local/public/invoices.js#L106) · [Hazır](src/local/public/invoices.js#L106) |
| [islemler.js:1](src/local/public/islemler.js#L1) | [Adisyon](src/local/public/islemler.js#L3) · [Ödeme](src/local/public/islemler.js#L3) · [Mutfak](src/local/public/islemler.js#L3) · [Kasa](src/local/public/islemler.js#L3) · [Paket](src/local/public/islemler.js#L3) · [Menü](src/local/public/islemler.js#L3) · [Stok](src/local/public/islemler.js#L3) · [Müşteri](src/local/public/islemler.js#L3) · [Personel](src/local/public/islemler.js#L3) · [Alış ve gider](src/local/public/islemler.js#L3) · [Rezervasyon](src/local/public/islemler.js#L3) · [Ayarlar](src/local/public/islemler.js#L3) · [Giriş](src/local/public/islemler.js#L3) · [Ürün iptali](src/local/public/islemler.js#L6) · [İkram](src/local/public/islemler.js#L6) · [Adisyonda fiyat değişikliği](src/local/public/islemler.js#L6) · [Ürün taşıma](src/local/public/islemler.js#L6) · [İndirim](src/local/public/islemler.js#L6) · [Kupon](src/local/public/islemler.js#L6) · [Masa taşıma](src/local/public/islemler.js#L6) · [Masa birleştirme](src/local/public/islemler.js#L6) · [Garson değişikliği](src/local/public/islemler.js#L7) · [Personel yemeği](src/local/public/islemler.js#L7) · [KDV istisnası](src/local/public/islemler.js#L7) · [Etkinlik adisyonu](src/local/public/islemler.js#L7) · [Siparişten çıkarılan ürün](src/local/public/islemler.js#L7) · [Ödeme iadesi](src/local/public/islemler.js#L8) · [Ödeme türü düzeltme](src/local/public/islemler.js#L8) · [Veresiye](src/local/public/islemler.js#L8) · [Yazarkasa fişi](src/local/public/islemler.js#L8) · [Yazarkasasız tahsilat](src/local/public/islemler.js#L8) · [Yazarkasa işleminden vazgeçme](src/local/public/islemler.js#L8) · [Karşılıksız fiş incelemesi](src/local/public/islemler.js#L8) · [Fatura](src/local/public/islemler.js#L8) · [Fatura iptali](src/local/public/islemler.js#L8) · [Kasa açılışı](src/local/public/islemler.js#L9) · [Kasa kapanışı](src/local/public/islemler.js#L9) · [Çekmece açma](src/local/public/islemler.js#L9) · [Kasaya giriş](src/local/public/islemler.js#L9) · [Kasadan çıkış](src/local/public/islemler.js#L9) · [Kurye çağırma](src/local/public/islemler.js#L10) · [Kurye iptali](src/local/public/islemler.js#L10) · [İleri saatli sipariş onayı](src/local/public/islemler.js#L10) · [Sipariş reddi](src/local/public/islemler.js#L10) · [Fiyat değişikliği](src/local/public/islemler.js#L11) · [Kupon oluşturma](src/local/public/islemler.js#L11) · [Stok sayımı](src/local/public/islemler.js#L12) · [Fire](src/local/public/islemler.js#L12) · [Stok girişi](src/local/public/islemler.js#L12) · [Stok çıkışı](src/local/public/islemler.js#L12) · [Üretim](src/local/public/islemler.js#L12) · [Parçalama](src/local/public/islemler.js#L12) · [Depodan depoya taşıma](src/local/public/islemler.js#L12) · [Şubeden istek](src/local/public/islemler.js#L12) · [Şubeye sevkiyat](src/local/public/islemler.js#L12) · [Sevkiyat kabulü](src/local/public/islemler.js#L12) · [Veresiye tahsilatı](src/local/public/islemler.js#L13) · [Veresiye sınırı](src/local/public/islemler.js#L13) · [Kapora](src/local/public/islemler.js#L13) · [Kapora iadesi](src/local/public/islemler.js#L13) · [Müşteri silme](src/local/public/islemler.js#L13) · [Kart yükleme](src/local/public/islemler.js#L13) · [Toplu kart yükleme](src/local/public/islemler.js#L13) · [İzin kararı](src/local/public/islemler.js#L14) · [Ücret tanımı](src/local/public/islemler.js#L14) · [Personel ödemesi](src/local/public/islemler.js#L14) · [Hedef ödülü](src/local/public/islemler.js#L14) · [Bordro](src/local/public/islemler.js#L14) · [Bordro silme](src/local/public/islemler.js#L14) · [Bordro oranları](src/local/public/islemler.js#L14) · [Tedarikçi ödemesi](src/local/public/islemler.js#L15) · [Alış faturası](src/local/public/islemler.js#L15) · [Alış iadesi](src/local/public/islemler.js#L15) · [Gider](src/local/public/islemler.js#L15) · [Gider silme](src/local/public/islemler.js#L15) · [Satın alma onayı](src/local/public/islemler.js#L15) · [Satın alma reddi](src/local/public/islemler.js#L15) · [Dönem kapanışı](src/local/public/islemler.js#L15) · [Banka hesabı](src/local/public/islemler.js#L16) · [Banka hareketi](src/local/public/islemler.js#L16) · [Banka hareketi silindi](src/local/public/islemler.js#L16) · [Çek/senet verildi](src/local/public/islemler.js#L16) · [Çek/senet alındı](src/local/public/islemler.js#L16) · [Çek/senet ödendi](src/local/public/islemler.js#L16) · [Çek/senet cirosu](src/local/public/islemler.js#L16) · [Karşılıksız çek/senet](src/local/public/islemler.js#L16) · [Çek/senet geri alındı](src/local/public/islemler.js#L16) · [Çek/senet işlemi geri alındı](src/local/public/islemler.js#L16) · [Kullanıcı kaydı](src/local/public/islemler.js#L17) · [Rol ve yetki](src/local/public/islemler.js#L17) · [Ayar değişikliği](src/local/public/islemler.js#L17) · [Yedeğe dönüş](src/local/public/islemler.js#L17) · [İlk kurulum](src/local/public/islemler.js#L17) · [Yönetime giriş](src/local/public/islemler.js#L18) · [Teknik destek girişi](src/local/public/islemler.js#L18) · [PIN değişti](src/local/public/islemler.js#L29) · [POST /api/tables/:id/items](src/local/public/islemler.js#L34) · [Ürün eklendi](src/local/public/islemler.js#L34) · [POST /api/takeaway/items](src/local/public/islemler.js#L34) · [Yeni sipariş](src/local/public/islemler.js#L34) · [POST /api/orders/:id/items](src/local/public/islemler.js#L34) · [POST /api/orders/:id/customer](src/local/public/islemler.js#L34) · [Müşteri bağlandı](src/local/public/islemler.js#L34) · [POST /api/orders/:id/info](src/local/public/islemler.js#L34) · [Kişi veya garson değişti](src/local/public/islemler.js#L34) · [POST /api/items/:id/note](src/local/public/islemler.js#L35) · [Ürün notu](src/local/public/islemler.js#L35) · [POST /api/items/:id/void](src/local/public/islemler.js#L35) · [Gönderilmemiş ürün silindi](src/local/public/islemler.js#L35) · [POST /api/items/:id/comp](src/local/public/islemler.js#L35) · [POST /api/items/:id/course](src/local/public/islemler.js#L35) · [Servis sırası](src/local/public/islemler.js#L35) · [POST /api/items/:id/price](src/local/public/islemler.js#L35) · [POST /api/items/:id/stamp](src/local/public/islemler.js#L35) · [Damga ikramı](src/local/public/islemler.js#L35) · [POST /api/orders/:id/voucher](src/local/public/islemler.js#L36) · [POST /api/orders/:id/discount](src/local/public/islemler.js#L36) · [POST /api/orders/:id/move](src/local/public/islemler.js#L36) · [POST /api/orders/:id/move-items](src/local/public/islemler.js#L36) · [POST /api/orders/:id/close](src/local/public/islemler.js#L36) · [Hesap kapatıldı](src/local/public/islemler.js#L36) · [POST /api/orders/:id/receipt](src/local/public/islemler.js#L36) · [Hesap yazdırıldı](src/local/public/islemler.js#L36) · [POST /api/orders/:id/staff-meal](src/local/public/islemler.js#L36) · [POST /api/orders/:id/exempt](src/local/public/islemler.js#L36) · [POST /api/orders/:id/send](src/local/public/islemler.js#L37) · [Mutfağa gönderildi](src/local/public/islemler.js#L37) · [POST /api/orders/:id/fire](src/local/public/islemler.js#L37) · [Marş verildi](src/local/public/islemler.js#L37) · [POST /api/kitchen/:id/ready](src/local/public/islemler.js#L37) · [Hazır](src/local/public/islemler.js#L37) · [POST /api/kitchen/:id/undo](src/local/public/islemler.js#L37) · [Hazır geri alındı](src/local/public/islemler.js#L37) · [POST /api/kitchen/:id/served](src/local/public/islemler.js#L37) · [Servis edildi](src/local/public/islemler.js#L37) · [POST /api/orders/:id/payments](src/local/public/islemler.js#L38) · [Ödeme alındı](src/local/public/islemler.js#L38) · [POST /api/payments/:id/refund](src/local/public/islemler.js#L38) · [POST /api/orders/:id/fiscal](src/local/public/islemler.js#L38) · [POST /api/orders/:id/fiscal-payments](src/local/public/islemler.js#L38) · [Yazarkasaya ödeme gönderildi](src/local/public/islemler.js#L38) · [POST /api/orders/:id/fiscal-receipt](src/local/public/islemler.js#L38) · [Yazarkasa fişi istendi](src/local/public/islemler.js#L38) · [POST /api/fiscal-jobs/:id/cancel](src/local/public/islemler.js#L38) · [POST /api/fiscal-jobs/:id/resolve](src/local/public/islemler.js#L38) · [POST /api/ebills/retry](src/local/public/islemler.js#L38) · [POST /api/orders/:id/invoice](src/local/public/islemler.js#L38) · [POST /api/invoices/:id/retry](src/local/public/islemler.js#L38) · [Fatura yeniden gönderildi](src/local/public/islemler.js#L38) · [POST /api/invoices/:id/cancel](src/local/public/islemler.js#L38) · [POST /api/cash/drawer](src/local/public/islemler.js#L39) · [POST /api/cash/open](src/local/public/islemler.js#L39) · [POST /api/cash/movements](src/local/public/islemler.js#L39) · [Kasa hareketi](src/local/public/islemler.js#L39) · [POST /api/cash/close](src/local/public/islemler.js#L39) · [POST /api/orders/:id/delivery](src/local/public/islemler.js#L40) · [Teslimat bilgisi](src/local/public/islemler.js#L40) · [POST /api/orders/:id/courier](src/local/public/islemler.js#L40) · [POST /api/orders/:id/courier/ready](src/local/public/islemler.js#L40) · [Kuryeye hazır dendi](src/local/public/islemler.js#L40) · [POST /api/orders/:id/courier/cancel](src/local/public/islemler.js#L40) · [POST /api/incoming/:id/seen](src/local/public/islemler.js#L40) · [Platform uyarısı görüldü](src/local/public/islemler.js#L40) · [POST /api/incoming/:id/accept](src/local/public/islemler.js#L40) · [Sipariş kabul edildi](src/local/public/islemler.js#L40) · [POST /api/incoming/:id/reject](src/local/public/islemler.js#L40) · [POST /api/categories](src/local/public/islemler.js#L41) · [Kategori eklendi](src/local/public/islemler.js#L41) · [PUT /api/categories/:id](src/local/public/islemler.js#L41) · [Kategori değişti](src/local/public/islemler.js#L41) · [POST /api/products](src/local/public/islemler.js#L41) · [Ürün tanımlandı](src/local/public/islemler.js#L41) · [PUT /api/products/:id](src/local/public/islemler.js#L41) · [Ürün değişti](src/local/public/islemler.js#L41) · [PUT /api/products/:id/image](src/local/public/islemler.js#L41) · [Ürün fotoğrafı](src/local/public/islemler.js#L41) · [POST /api/products/:id/sold-out](src/local/public/islemler.js#L41) · [Tükendi işareti](src/local/public/islemler.js#L41) · [POST /api/products/:id/remaining](src/local/public/islemler.js#L41) · [Kalan adet](src/local/public/islemler.js#L41) · [POST /api/menu/import](src/local/public/islemler.js#L41) · [Excel’den menü yükleme](src/local/public/islemler.js#L41) · [POST /api/price-plans](src/local/public/islemler.js#L41) · [Toplu fiyat](src/local/public/islemler.js#L41) · [POST /api/price-plans/:id/:action](src/local/public/islemler.js#L41) · [Toplu fiyat işlemi](src/local/public/islemler.js#L41) · [POST /api/vouchers](src/local/public/islemler.js#L41) · [POST /api/vouchers/:id/active](src/local/public/islemler.js#L41) · [Kupon açıldı veya kapatıldı](src/local/public/islemler.js#L41) · [POST /api/campaigns](src/local/public/islemler.js#L41) · [Kampanya eklendi](src/local/public/islemler.js#L41) · [PUT /api/campaigns/:id](src/local/public/islemler.js#L41) · [Kampanya değişti](src/local/public/islemler.js#L41) · [PUT /api/products/:id/recipe](src/local/public/islemler.js#L42) · [Ürün reçetesi](src/local/public/islemler.js#L42) · [POST /api/ingredients](src/local/public/islemler.js#L42) · [Malzeme eklendi](src/local/public/islemler.js#L42) · [PUT /api/ingredients/:id](src/local/public/islemler.js#L42) · [Malzeme değişti](src/local/public/islemler.js#L42) · [POST /api/ingredients/:id/moves](src/local/public/islemler.js#L42) · [Stok hareketi](src/local/public/islemler.js#L42) · [PUT /api/ingredients/:id/recipe](src/local/public/islemler.js#L42) · [Üretim reçetesi](src/local/public/islemler.js#L42) · [POST /api/ingredients/:id/produce](src/local/public/islemler.js#L42) · [POST /api/ingredients/:id/split](src/local/public/islemler.js#L42) · [PUT /api/ingredients/:id/ordering](src/local/public/islemler.js#L42) · [Sipariş düzeyi](src/local/public/islemler.js#L42) · [POST /api/stock/count](src/local/public/islemler.js#L42) · [PUT /api/stock/count-plan](src/local/public/islemler.js#L42) · [Sayım sıklığı](src/local/public/islemler.js#L42) · [POST /api/stock/batch](src/local/public/islemler.js#L42) · [Toplu stok işlemi](src/local/public/islemler.js#L42) · [POST /api/depots](src/local/public/islemler.js#L42) · [Depo eklendi](src/local/public/islemler.js#L42) · [PUT /api/depots/:id](src/local/public/islemler.js#L42) · [Depo değişti](src/local/public/islemler.js#L42) · [POST /api/transfers](src/local/public/islemler.js#L42) · [Şubeler arası istek](src/local/public/islemler.js#L42) · [POST /api/transfers/:id/receive](src/local/public/islemler.js#L42) · [POST /api/transfers/:id/reject](src/local/public/islemler.js#L42) · [Şube isteği reddedildi](src/local/public/islemler.js#L42) · [POST /api/customers](src/local/public/islemler.js#L43) · [Müşteri eklendi](src/local/public/islemler.js#L43) · [PUT /api/customers/:id](src/local/public/islemler.js#L43) · [Müşteri değişti](src/local/public/islemler.js#L43) · [POST /api/customers/:id/erase](src/local/public/islemler.js#L43) · [POST /api/customers/:id/collect](src/local/public/islemler.js#L43) · [POST /api/customers/:id/deposit-refund](src/local/public/islemler.js#L43) · [POST /api/customers/:id/balance-link](src/local/public/islemler.js#L43) · [Bakiye karekodu](src/local/public/islemler.js#L43) · [POST /api/cards](src/local/public/islemler.js#L43) · [POST /api/cards/import](src/local/public/islemler.js#L43) · [PUT /api/shifts](src/local/public/islemler.js#L44) · [Vardiya planı](src/local/public/islemler.js#L44) · [POST /api/shifts/copy](src/local/public/islemler.js#L44) · [Vardiya kopyalandı](src/local/public/islemler.js#L44) · [PUT /api/staff/:id/terms](src/local/public/islemler.js#L44) · [POST /api/staff/:id/target-bonus](src/local/public/islemler.js#L44) · [POST /api/staff/:id/payments](src/local/public/islemler.js#L44) · [POST /api/assets](src/local/public/islemler.js#L44) · [Demirbaş eklendi](src/local/public/islemler.js#L44) · [PUT /api/assets/:id](src/local/public/islemler.js#L44) · [Demirbaş değişti](src/local/public/islemler.js#L44) · [POST /api/checklists](src/local/public/islemler.js#L44) · [Kontrol listesi eklendi](src/local/public/islemler.js#L44) · [PUT /api/checklists/:id](src/local/public/islemler.js#L44) · [Kontrol listesi değişti](src/local/public/islemler.js#L44) · [POST /api/checklists/:id/runs](src/local/public/islemler.js#L44) · [Kontrol listesi dolduruldu](src/local/public/islemler.js#L44) · [POST /api/checklist-runs/:id/photos](src/local/public/islemler.js#L44) · [Kontrol fotoğrafı](src/local/public/islemler.js#L44) · [PUT /api/payroll-years/:year](src/local/public/islemler.js#L44) · [PUT /api/staff/:id/payroll](src/local/public/islemler.js#L44) · [Bordro bilgisi](src/local/public/islemler.js#L44) · [POST /api/payslips](src/local/public/islemler.js#L44) · [DELETE /api/payslips/:id](src/local/public/islemler.js#L44) · [POST /api/clock](src/local/public/islemler.js#L44) · [Mesai başladı veya bitti](src/local/public/islemler.js#L44) · [POST /api/my-leaves](src/local/public/islemler.js#L44) · [İzin istendi](src/local/public/islemler.js#L44) · [POST /api/leaves/:id/:action](src/local/public/islemler.js#L44) · [POST /api/staff/:id/phone](src/local/public/islemler.js#L44) · [Telefondan mesai izni](src/local/public/islemler.js#L44) · [DELETE /api/staff/:id/phone](src/local/public/islemler.js#L44) · [Telefon izni kaldırıldı](src/local/public/islemler.js#L44) · [POST /api/tasks](src/local/public/islemler.js#L44) · [Görev verildi](src/local/public/islemler.js#L44) · [POST /api/tasks/:id/done](src/local/public/islemler.js#L44) · [Görev tamamlandı](src/local/public/islemler.js#L44) · [DELETE /api/tasks/:id](src/local/public/islemler.js#L44) · [Görev silindi](src/local/public/islemler.js#L44) · [POST /api/suppliers](src/local/public/islemler.js#L45) · [Tedarikçi eklendi](src/local/public/islemler.js#L45) · [PUT /api/suppliers/:id](src/local/public/islemler.js#L45) · [Tedarikçi değişti](src/local/public/islemler.js#L45) · [POST /api/suppliers/:id/payments](src/local/public/islemler.js#L45) · [POST /api/purchases](src/local/public/islemler.js#L45) · [POST /api/expenses](src/local/public/islemler.js#L45) · [DELETE /api/expenses/:id](src/local/public/islemler.js#L45) · [POST /api/purchase-orders](src/local/public/islemler.js#L45) · [Satın alma isteği](src/local/public/islemler.js#L45) · [PUT /api/purchase-orders/:id/offers](src/local/public/islemler.js#L45) · [Tedarikçi teklifi](src/local/public/islemler.js#L45) · [POST /api/purchase-orders/:id/approve](src/local/public/islemler.js#L45) · [POST /api/purchase-orders/:id/reject](src/local/public/islemler.js#L45) · [PUT /api/finance/period](src/local/public/islemler.js#L45) · [POST /api/bank/accounts](src/local/public/islemler.js#L45) · [PUT /api/bank/accounts/:id](src/local/public/islemler.js#L45) · [Banka hesabı değişti](src/local/public/islemler.js#L45) · [POST /api/bank/moves](src/local/public/islemler.js#L45) · [DELETE /api/bank/moves/:id](src/local/public/islemler.js#L45) · [POST /api/cheques](src/local/public/islemler.js#L45) · [Çek/senet](src/local/public/islemler.js#L45) · [POST /api/cheques/:id/:action](src/local/public/islemler.js#L45) · [Çek/senet işlemi](src/local/public/islemler.js#L45) · [POST /api/reservations](src/local/public/islemler.js#L46) · [Rezervasyon eklendi](src/local/public/islemler.js#L46) · [PUT /api/reservations/:id](src/local/public/islemler.js#L46) · [Rezervasyon değişti](src/local/public/islemler.js#L46) · [POST /api/reservations/:id/order](src/local/public/islemler.js#L46) · [Rezervasyon adisyona döndü](src/local/public/islemler.js#L46) · [PUT /api/settings](src/local/public/islemler.js#L47) · [POST /api/users](src/local/public/islemler.js#L47) · [PUT /api/users/:id](src/local/public/islemler.js#L47) · [POST /api/roles](src/local/public/islemler.js#L47) · [PUT /api/roles/:id](src/local/public/islemler.js#L47) · [POST /api/dining-tables](src/local/public/islemler.js#L47) · [Masa eklendi](src/local/public/islemler.js#L47) · [PUT /api/dining-tables/:id](src/local/public/islemler.js#L47) · [Masa değişti](src/local/public/islemler.js#L47) · [POST /api/printers](src/local/public/islemler.js#L47) · [Yazıcı eklendi](src/local/public/islemler.js#L47) · [PUT /api/printers/:id](src/local/public/islemler.js#L47) · [Yazıcı değişti](src/local/public/islemler.js#L47) · [POST /api/printers/:id/test](src/local/public/islemler.js#L47) · [Deneme fişi](src/local/public/islemler.js#L47) · [POST /api/print-jobs/retry](src/local/public/islemler.js#L47) · [Basılamayan fiş yeniden yazdırıldı](src/local/public/islemler.js#L47) · [POST /api/print-jobs/dismiss](src/local/public/islemler.js#L47) · [Basılamayan fiş kaldırıldı](src/local/public/islemler.js#L47) · [POST /api/license/activate](src/local/public/islemler.js#L48) · [Aktivasyon](src/local/public/islemler.js#L48) · [PUT /api/license/devices/:id](src/local/public/islemler.js#L48) · [Cihaz adı](src/local/public/islemler.js#L48) · [DELETE /api/license/devices/:id](src/local/public/islemler.js#L48) · [Cihaz kaldırıldı](src/local/public/islemler.js#L48) · [POST /api/fiscal/reload](src/local/public/islemler.js#L48) · [Yazarkasa yeniden bağlandı](src/local/public/islemler.js#L48) · [PUT /api/efatura](src/local/public/islemler.js#L48) · [PUT /api/courier/settings](src/local/public/islemler.js#L48) · [Kurye ayarı](src/local/public/islemler.js#L48) · [PUT /api/qrmenu/settings](src/local/public/islemler.js#L48) · [QR Menü ayarı](src/local/public/islemler.js#L48) · [POST /api/qrmenu/menu](src/local/public/islemler.js#L48) · [QR Menü sitesine menü gönderildi](src/local/public/islemler.js#L48) · [PUT /api/kiosk-video](src/local/public/islemler.js#L48) · [Kiosk videosu yüklendi](src/local/public/islemler.js#L48) · [DELETE /api/kiosk-video](src/local/public/islemler.js#L48) · [Kiosk videosu silindi](src/local/public/islemler.js#L48) · [POST /api/system/backup](src/local/public/islemler.js#L48) · [Yedek alındı](src/local/public/islemler.js#L48) · [POST /api/system/restore](src/local/public/islemler.js#L48) · [POST /api/system/update](src/local/public/islemler.js#L48) · [Güncelleme başlatıldı](src/local/public/islemler.js#L48) · [POST /api/support](src/local/public/islemler.js#L48) · [Destek talebi](src/local/public/islemler.js#L48) · [POST /api/public/orders](src/local/public/islemler.js#L51) · [POST /api/setup](src/local/public/islemler.js#L51) · [POST /api/login](src/local/public/islemler.js#L51) · [POST /api/logout](src/local/public/islemler.js#L51) · [POST /api/office](src/local/public/islemler.js#L51) · [POST /api/office/close](src/local/public/islemler.js#L51) · [POST /api/messages/seen](src/local/public/islemler.js#L51) · [POST /api/price-plans/preview](src/local/public/islemler.js#L51) |
| [kayit.js:1](src/local/public/kayit.js#L1) | [Alış ve gider](src/local/public/kayit.js#L5) · [Adisyon … geçmişi](src/local/public/kayit.js#L10) · [Adisyon …](src/local/public/kayit.js#L10) · [Adisyon geçmişi](src/local/public/kayit.js#L13) · [İlk gün](src/local/public/kayit.js#L19) · [Son gün](src/local/public/kayit.js#L19) · [Daha eskiler](src/local/public/kayit.js#L20) · [Masa, ürün veya kişi ara](src/local/public/kayit.js#L20) · [Kayıtlarda ara](src/local/public/kayit.js#L20) · [Alan](src/local/public/kayit.js#L21) · [Herkes](src/local/public/kayit.js#L28) · [Personel](src/local/public/kayit.js#L28) |
| [klavye.js:1](src/local/public/klavye.js#L1) | [Enter](src/local/public/klavye.js#L28) · [Büyük harf](src/local/public/klavye.js#L36) · [Simgeler](src/local/public/klavye.js#L36) · [Boşluk](src/local/public/klavye.js#L36) · [Harf sil](src/local/public/klavye.js#L37) · [Kapat](src/local/public/klavye.js#L37) · [Klavyeyi kapat](src/local/public/klavye.js#L37) · [Alt satır](src/local/public/klavye.js#L37) · [Tamam](src/local/public/klavye.js#L37) · [Klavye tamam](src/local/public/klavye.js#L37) · [Ekran klavyesi](src/local/public/klavye.js#L43) |
| [lisans.js:1](src/local/public/lisans.js#L1) | [Deneme süresi doldu](src/local/public/lisans.js#L6) · [Satış sürer. Menü ve masa düzenlemek için aktivasyon kodu…](src/local/public/lisans.js#L6) · [Aktive edilmedi](src/local/public/lisans.js#L6) · [Program çalışır. Otomatik güncelleme, patron ekranı ve QR…](src/local/public/lisans.js#L6) · [Deneme sürümü, … gün kaldı](src/local/public/lisans.js#L6) · [… gün sonra menü ve masa düzenleme kapanır. Satış sürer.](src/local/public/lisans.js#L6) · [Süre dolmadan aktivasyon kodunuzu girin.](src/local/public/lisans.js#L6) · [Abonelik süresi doldu](src/local/public/lisans.js#L7) · [Aktif](src/local/public/lisans.js#L9) · [… tarihine kadar geçerli.](src/local/public/lisans.js#L9) · [Süre sınırı yok.](src/local/public/lisans.js#L9) · [Müşteri (CRM) ve sadakat](src/local/public/lisans.js#L12) · [Paket servis](src/local/public/lisans.js#L12) · [Rezervasyon](src/local/public/lisans.js#L12) · [Alış ve gider](src/local/public/lisans.js#L12) · [Personel, vardiya ve bordro](src/local/public/lisans.js#L12) · [QR menü ve masadan sipariş](src/local/public/lisans.js#L12) · [Web sipariş ve online rezervasyon](src/local/public/lisans.js#L12) · [Stok, reçete ve alış](src/local/public/lisans.js#L12) · [Self servis kiosk](src/local/public/lisans.js#L12) · [Yemek platformları](src/local/public/lisans.js#L12) · [Bakım ve destek](src/local/public/lisans.js#L12) · [Ana kasa](src/local/public/lisans.js#L14) · [Cihaz adı](src/local/public/lisans.js#L15) · [… kaldırılsın mı?](src/local/public/lisans.js#L16) · [O cihazdaki oturum hemen kapanır ve bir … lisansı boşalır.](src/local/public/lisans.js#L16) · [Cihaz kaldırıldı](src/local/public/lisans.js#L16) · [Kaldır](src/local/public/lisans.js#L16) · [Cihaz](src/local/public/lisans.js#L20) · [Türü](src/local/public/lisans.js#L20) · [Son giriş](src/local/public/lisans.js#L20) · [… kaldır](src/local/public/lisans.js#L20) · [Henüz giriş yapılmadı.](src/local/public/lisans.js#L20) · [Aktive et](src/local/public/lisans.js#L27) · [… aktive edildi](src/local/public/lisans.js#L28) · [Aktivasyon kodu](src/local/public/lisans.js#L29) · [Yeni kod gir](src/local/public/lisans.js#L33) |
| [modules.js:1](src/local/public/modules.js#L1) | [Kayıt yok.](src/local/public/modules.js#L10) · [2-digit](src/local/public/modules.js#L14) · [Kasa](src/local/public/modules.js#L16) · [QR menü](src/local/public/modules.js#L16) · [Web](src/local/public/modules.js#L16) · [Kiosk](src/local/public/modules.js#L16) · [QR Menü sitesi](src/local/public/modules.js#L16) · [Yemeksepeti](src/local/public/modules.js#L16) · [Getir](src/local/public/modules.js#L16) · [Trendyol](src/local/public/modules.js#L16) · [Migros](src/local/public/modules.js#L16) · [… sayı olmalı](src/local/public/modules.js#L17) · [05xx xxx xx xx](src/local/public/modules.js#L22) · [Ev: Lale Sk. No 5 Daire 2](src/local/public/modules.js#L23) · [Müşteriyi düzenle](src/local/public/modules.js#L26) · [Yeni müşteri](src/local/public/modules.js#L26) · [Adres](src/local/public/modules.js#L28) · [Sınır](src/local/public/modules.js#L29) · [Müşteri seç](src/local/public/modules.js#L33) · [Ad, telefon veya kart no](src/local/public/modules.js#L34) · [Müşteri ara](src/local/public/modules.js#L34) · [Müşterisiz devam et](src/local/public/modules.js#L48) · [Vazgeç](src/local/public/modules.js#L49) · [Ad veya telefon ara](src/local/public/modules.js#L56) · [Tablo](src/local/public/modules.js#L59) · [Doğum günleri](src/local/public/modules.js#L60) · [Müşteriler](src/local/public/modules.js#L61) · [Müşteri grupları](src/local/public/modules.js#L61) · [Toplu kart yükle](src/local/public/modules.js#L61) · [Müşteri ekle](src/local/public/modules.js#L61) · [… kapora](src/local/public/modules.js#L62) · [… borç](src/local/public/modules.js#L62) · [… ayrıntı](src/local/public/modules.js#L63) · [Ayrıntı](src/local/public/modules.js#L63) · [Müşteri bulunamadı.](src/local/public/modules.js#L63) · [Gelmeyenler](src/local/public/modules.js#L68) · [En az 2 kez gelmiş, seçilen süredir uğramamış.](src/local/public/modules.js#L68) · [Yeniler](src/local/public/modules.js#L68) · [Seçilen sürede ilk kez gelenler.](src/local/public/modules.js#L68) · [Müdavimler](src/local/public/modules.js#L68) · [Seçilen sürede en az 4 kez gelenler.](src/local/public/modules.js#L68) · [En çok harcayanlar](src/local/public/modules.js#L68) · [Seçilen süredeki harcamaya göre.](src/local/public/modules.js#L68) · [Son 30 gün](src/local/public/modules.js#L69) · [Son 60 gün](src/local/public/modules.js#L69) · [Son 90 gün](src/local/public/modules.js#L69) · [Son 180 gün](src/local/public/modules.js#L69) · [Telefon](src/local/public/modules.js#L77) · [Ziyaret](src/local/public/modules.js#L77) · [Son geliş](src/local/public/modules.js#L77) · [Toplam](src/local/public/modules.js#L77) · [Bakiye bağlantısı](src/local/public/modules.js#L83) · [Eski bağlantıyı kapat, yenisini ver](src/local/public/modules.js#L84) · [Kapat](src/local/public/modules.js#L84) · [Nakit](src/local/public/modules.js#L92) · [Kart](src/local/public/modules.js#L92) · [Kapora al](src/local/public/modules.js#L93) · [Veresiye tahsilatı](src/local/public/modules.js#L93) · [Tutar (TL)](src/local/public/modules.js#L93) · [Ödeme](src/local/public/modules.js#L93) · [Tahsilat kaydedildi](src/local/public/modules.js#L93) · [Tahsil et](src/local/public/modules.js#L93) · [Kapora](src/local/public/modules.js#L96) · [Borç](src/local/public/modules.js#L96) · [Veresiye sınırı](src/local/public/modules.js#L96) · [Puan](src/local/public/modules.js#L96) · [Seviye](src/local/public/modules.js#L96) · [Damga](src/local/public/modules.js#L96) · [… ikram hakkı](src/local/public/modules.js#L96) · [Tarih](src/local/public/modules.js#L100) · [Hareket](src/local/public/modules.js#L100) · [Tutar](src/local/public/modules.js#L100) · [Sipariş](src/local/public/modules.js#L101) · [Tahsilat al](src/local/public/modules.js#L102) · [Kapora iadesi](src/local/public/modules.js#L106) · [Kapora iade edildi](src/local/public/modules.js#L106) · [İade et](src/local/public/modules.js#L106) · [Kapora iade et](src/local/public/modules.js#L107) · [Müşteriyi sil](src/local/public/modules.js#L108) · [… için ad, telefon ve adresler kalıcı olarak silinir. Sat…](src/local/public/modules.js#L108) · [Kalıcı olarak sil](src/local/public/modules.js#L108) · [KVKK: müşteriyi sil](src/local/public/modules.js#L108) · [Bakiyeyi telefondan göster](src/local/public/modules.js#L109) · [Düzenle](src/local/public/modules.js#L110) · [Ayarlar ekranında bir personeli kurye olarak işaretleyin](src/local/public/modules.js#L120) · [Kuryeye ver](src/local/public/modules.js#L122) · [Kurye](src/local/public/modules.js#L122) · [Yola çıkar](src/local/public/modules.js#L122) · [Paket](src/local/public/modules.js#L128) · [Adisyon](src/local/public/modules.js#L128) · [Teslim edildi](src/local/public/modules.js#L130) · [Paket servis](src/local/public/modules.js#L132) · [Yeni paket](src/local/public/modules.js#L132) · [Hazırlanıyor](src/local/public/modules.js#L133) · [Yolda](src/local/public/modules.js#L133) · [Kurye hesabı](src/local/public/modules.js#L134) · [Getireceği](src/local/public/modules.js#L134) · [Nakit tahsilat](src/local/public/modules.js#L134) · [Ortalama süre](src/local/public/modules.js#L134) · [… dk](src/local/public/modules.js#L134) · [Onay bekliyor](src/local/public/modules.js#L139) · [Bekleniyor](src/local/public/modules.js#L139) · [Geldi](src/local/public/modules.js#L139) · [İptal](src/local/public/modules.js#L139) · [Gelmedi](src/local/public/modules.js#L139) · [Sonra belirlenecek](src/local/public/modules.js#L148) · [Salon veya teslim adresi](src/local/public/modules.js#L149) · [Etkinlik / catering](src/local/public/modules.js#L151) · [Bekleyen misafir](src/local/public/modules.js#L151) · [Rezervasyonu düzenle](src/local/public/modules.js#L151) · [Yeni rezervasyon](src/local/public/modules.js#L151) · [Teklif](src/local/public/modules.js#L152) · [Alınan kapora: …. Kalan: …](src/local/public/modules.js#L159) · [Adisyon aç](src/local/public/modules.js#L165) · [Bekleme listesine ekle](src/local/public/modules.js#L168) · [Rezervasyonlar](src/local/public/modules.js#L171) · [Etkinlik / catering ekle](src/local/public/modules.js#L171) · [Rezervasyon ekle](src/local/public/modules.js#L171) · [Zaman](src/local/public/modules.js#L172) · [… reddet](src/local/public/modules.js#L172) · [Reddet](src/local/public/modules.js#L172) · [… onayla](src/local/public/modules.js#L172) · [Onayla](src/local/public/modules.js#L172) · [Bekleme listesi](src/local/public/modules.js#L173) · [… ayrıldı](src/local/public/modules.js#L173) · [Ayrıldı](src/local/public/modules.js#L173) · [… oturdu](src/local/public/modules.js#L173) · [Masaya oturdu](src/local/public/modules.js#L173) · [… geldi](src/local/public/modules.js#L175) · [Teklif yazdır](src/local/public/modules.js#L175) · [… düzenle](src/local/public/modules.js#L175) · [Yaklaşan rezervasyon yok.](src/local/public/modules.js#L175) · [… / adet](src/local/public/modules.js#L181) · [Alış](src/local/public/modules.js#L182) · [Fire](src/local/public/modules.js#L182) · [Sayım farkı](src/local/public/modules.js#L182) · [Üretim](src/local/public/modules.js#L182) · [Sevkiyat](src/local/public/modules.js#L182) · [Gram](src/local/public/modules.js#L188) · [Mililitre](src/local/public/modules.js#L188) · [Adet](src/local/public/modules.js#L188) · [Kullanımda](src/local/public/modules.js#L189) · [Malzemeyi düzenle](src/local/public/modules.js#L191) · [Yeni malzeme](src/local/public/modules.js#L191) · [Kritik seviye](src/local/public/modules.js#L192) · [Koli miktarı](src/local/public/modules.js#L192) · [Hedef stok](src/local/public/modules.js#L193) · [Önce diğer malzemeleri ekleyin](src/local/public/modules.js#L200) · […: üretim reçetesi](src/local/public/modules.js#L202) · [Bir seferde çıkan miktar](src/local/public/modules.js#L202) · [… üret](src/local/public/modules.js#L207) · [Kaç reçete yapıldı](src/local/public/modules.js#L207) · [Gerçekten çıkan (…)](src/local/public/modules.js#L207) · [Reçete sayısı](src/local/public/modules.js#L207) · [Üretim stoğa işlendi](src/local/public/modules.js#L207) · [Üret](src/local/public/modules.js#L207) · [Önce malzemeleri ekleyin](src/local/public/modules.js#L210) · [Parçala](src/local/public/modules.js#L212) · [Parçalanan malzeme](src/local/public/modules.js#L212) · [Miktar](src/local/public/modules.js#L212) · [Değer payı](src/local/public/modules.js#L213) · [… sayılan](src/local/public/modules.js#L217) · [Toplu sayım](src/local/public/modules.js#L218) · [En az bir miktar yazın](src/local/public/modules.js#L219) · [Sayım kaydedildi. … malzemede fark var, tutarı …](src/local/public/modules.js#L220) · [Şubeden malzeme iste](src/local/public/modules.js#L227) · [Şubeye malzeme gönder](src/local/public/modules.js#L227) · [Şube](src/local/public/modules.js#L227) · [Not](src/local/public/modules.js#L227) · [İstek iletildi](src/local/public/modules.js#L227) · [Sevkiyat iletildi](src/local/public/modules.js#L227) · [İste](src/local/public/modules.js#L227) · [Gönder](src/local/public/modules.js#L227) · [Stoğa eklendi](src/local/public/modules.js#L229) · [Teslim al](src/local/public/modules.js#L229) · [Tedarikçi / fatura no](src/local/public/modules.js#L234) · [Sebep](src/local/public/modules.js#L234) · [Malzeme](src/local/public/modules.js#L241) · [Malzemeyi çıkar](src/local/public/modules.js#L242) · [… reçetesi](src/local/public/modules.js#L247) · [İşlem](src/local/public/modules.js#L252) · [Durum](src/local/public/modules.js#L252) · [Karşılanamadı](src/local/public/modules.js#L252) · [Bekliyor](src/local/public/modules.js#L252) · [Tamam](src/local/public/modules.js#L252) · [Karşılanamaz](src/local/public/modules.js#L253) · [Henüz istek veya sevkiyat yok.](src/local/public/modules.js#L253) · [Stok ve maliyet](src/local/public/modules.js#L255) · [Barkodlu işlem](src/local/public/modules.js#L255) · [Malzemeler](src/local/public/modules.js#L258) · [Stok](src/local/public/modules.js#L258) · [Ortalama maliyet](src/local/public/modules.js#L258) · [… alış](src/local/public/modules.js#L259) · [… fire](src/local/public/modules.js#L259) · [… sayım](src/local/public/modules.js#L259) · [Sayım](src/local/public/modules.js#L259) · [… üretim reçetesi](src/local/public/modules.js#L259) · [Önce malzeme ekleyin, sonra ürünlere reçete yazın.](src/local/public/modules.js#L259) · [Sipariş önerisi](src/local/public/modules.js#L260) · [Hedef](src/local/public/modules.js#L260) · [Üretilen yarı mamuller](src/local/public/modules.js#L261) · [Ürün maliyetleri](src/local/public/modules.js#L265) · [Ürün](src/local/public/modules.js#L265) · [Satış](src/local/public/modules.js#L265) · [Maliyet](src/local/public/modules.js#L265) · [Maliyet oranı](src/local/public/modules.js#L265) · [Son hareketler](src/local/public/modules.js#L270) · [Açıklama](src/local/public/modules.js#L270) · [Personel](src/local/public/modules.js#L270) · [Yemek kartı](src/local/public/modules.js#L275) · [Online ödeme](src/local/public/modules.js#L275) · [Veresiye](src/local/public/modules.js#L275) · [Puanla ödenen](src/local/public/modules.js#L277) · [Açık adisyon ve iade farkı](src/local/public/modules.js#L277) · [Hesap kodları](src/local/public/modules.js#L282) · [Hesap kodları kaydedildi](src/local/public/modules.js#L283) · [Europe/Istanbul](src/local/public/modules.js#L287) · [Başlangıç](src/local/public/modules.js#L292) · [Bitiş](src/local/public/modules.js#L292) · [Raporlar](src/local/public/modules.js#L295) · [Bugün](src/local/public/modules.js#L295) · [7 gün](src/local/public/modules.js#L295) · [30 gün](src/local/public/modules.js#L295) · [Göster](src/local/public/modules.js#L295) · [Ciro](src/local/public/modules.js#L298) · [Ortalama adisyon](src/local/public/modules.js#L298) · [Malzeme maliyeti](src/local/public/modules.js#L298) · [Mal alışı](src/local/public/modules.js#L298) · [Hazırlama süresi](src/local/public/modules.js#L298) · [Dikkat edilecekler](src/local/public/modules.js#L299) · [Günlere göre ciro](src/local/public/modules.js#L300) · [Ödeme türleri](src/local/public/modules.js#L301) · [Kategoriler](src/local/public/modules.js#L301) · [Yarın için hazırlık tahmini](src/local/public/modules.js#L302) · [Beklenen adet](src/local/public/modules.js#L303) · [Tahmin için geçen haftalarda aynı güne ait satış gerekiyor.](src/local/public/modules.js#L303) · [Gereken](src/local/public/modules.js#L304) · [… saat](src/local/public/modules.js#L305) · [Sipariş kanalları](src/local/public/modules.js#L306) · [Kanal](src/local/public/modules.js#L306) · [Tür](src/local/public/modules.js#L306) · [Masa](src/local/public/modules.js#L306) · [Al götür](src/local/public/modules.js#L306) · [Satış yok.](src/local/public/modules.js#L306) · [KDV istisnalı satışlar](src/local/public/modules.js#L307) · [Gün](src/local/public/modules.js#L307) · [Ürünler](src/local/public/modules.js#L308) · [Var](src/local/public/modules.js#L319) · [Hiç yok](src/local/public/modules.js#L319) · [… adet eksik](src/local/public/modules.js#L319) · [… × …: çıkarılamaz](src/local/public/modules.js#L319) · [Eksik ürün](src/local/public/modules.js#L321) · [Onayla ve mutfağa gönder](src/local/public/modules.js#L324) · [Bekleyen sipariş yok](src/local/public/modules.js#L328) · [Gelen siparişler](src/local/public/modules.js#L329) · [Mutfağa gönderilemedi: …. Müşteriyi arayın.](src/local/public/modules.js#L334) · [Ödendi](src/local/public/modules.js#L337) · [Ödeme alınacak](src/local/public/modules.js#L337) · [Eksik ürün var](src/local/public/modules.js#L338) · [Restoran yoğun](src/local/public/modules.js#L339) · [Ürün tükendi](src/local/public/modules.js#L339) · [Teslimat bölgesi dışında](src/local/public/modules.js#L339) · [Geçersiz sipariş](src/local/public/modules.js#L339) · [Siparişi reddet](src/local/public/modules.js#L339) · [Onaylandı. Saati yaklaşınca mutfağa kendiliğinden düşer.](src/local/public/modules.js#L340) · [Şimdi mutfağa gönder](src/local/public/modules.js#L340) · [Pzt](src/local/public/modules.js#L346) · [Sal](src/local/public/modules.js#L346) · [Çar](src/local/public/modules.js#L346) · [Per](src/local/public/modules.js#L346) · [Cum](src/local/public/modules.js#L346) · [Cmt](src/local/public/modules.js#L346) · [Paz](src/local/public/modules.js#L346) · [Yüzde (%)](src/local/public/modules.js#L351) · [Kupon oluştur](src/local/public/modules.js#L352) · [Kuponlar](src/local/public/modules.js#L354) · [Kupon kodları](src/local/public/modules.js#L354) · [Oluştur](src/local/public/modules.js#L355) · [Mutlu saatler](src/local/public/modules.js#L362) · [Kategorinin tamamı](src/local/public/modules.js#L363) · [Seçin](src/local/public/modules.js#L363) · [Tüm menü](src/local/public/modules.js#L364) · [Etkin](src/local/public/modules.js#L365) · [Kampanyayı düzenle](src/local/public/modules.js#L366) · [Yeni kampanya](src/local/public/modules.js#L366) · [Hediye ürünü seçin](src/local/public/modules.js#L367) · [Her gün](src/local/public/modules.js#L373) · [Yedeğe dön](src/local/public/modules.js#L388) · [Yedek geri yükleniyor](src/local/public/modules.js#L388) · [Sürüm …](src/local/public/modules.js#L389) · [Son yedek alınamadı: …](src/local/public/modules.js#L391) · [Sürüm … kurulamadı, önceki sürüme dönüldü.](src/local/public/modules.js#L392) · [Yedek](src/local/public/modules.js#L394) · [Boyut](src/local/public/modules.js#L394) |
| [moduller.js:1](src/local/public/moduller.js#L1) | [Kasa](src/local/public/moduller.js#L4) · [Gün sonu, yazarkasa ve e-Fatura.](src/local/public/moduller.js#L4) · [Menü](src/local/public/moduller.js#L5) · [Ürünler, fiyatlar ve kampanyalar.](src/local/public/moduller.js#L5) · [Stok](src/local/public/moduller.js#L6) · [Malzeme, reçete, depo ve sayım.](src/local/public/moduller.js#L6) · [Satış sürer. Stok ekranı ve stok girişi kapanır.](src/local/public/moduller.js#L6) · [Müşteri (CRM)](src/local/public/moduller.js#L7) · [Müşteri kaydı, puan, veresiye ve sadakat.](src/local/public/moduller.js#L7) · [Personel](src/local/public/moduller.js#L8) · [Yetkiler, vardiya, mesai ve bordro.](src/local/public/moduller.js#L8) · [Vardiya, puantaj ve bordro kapanır. Kullanıcı ve yetki ek…](src/local/public/moduller.js#L8) · [Alış ve Gider](src/local/public/moduller.js#L9) · [Alış, tedarikçi, gider, banka ve çek.](src/local/public/moduller.js#L9) · [Yeni alış ve gider girilemez.](src/local/public/moduller.js#L9) · [Paket Servis](src/local/public/moduller.js#L10) · [Kurye firması ve arayan numara.](src/local/public/moduller.js#L10) · [Kasadan yeni paket açılmaz. Platformdan paket gelirse ekr…](src/local/public/moduller.js#L10) · [Rezervasyon](src/local/public/moduller.js#L11) · [Masa ayırma ve bekleyen misafirler.](src/local/public/moduller.js#L11) · [Salon](src/local/public/moduller.js#L12) · [Masalar, bölümler ve garson tabletleri.](src/local/public/moduller.js#L12) · [QR ve Online](src/local/public/moduller.js#L13) · [QR menü, web sipariş ve kiosk.](src/local/public/moduller.js#L13) · [Raporlar](src/local/public/moduller.js#L14) · [Tarih aralığına göre satışlar.](src/local/public/moduller.js#L14) · [Kayıtlar](src/local/public/moduller.js#L15) · [Kim, ne zaman, ne yaptı.](src/local/public/moduller.js#L15) · [Ayarlar](src/local/public/moduller.js#L16) · [Genel, yazıcılar, modüller, yedek ve lisans.](src/local/public/moduller.js#L16) |
| [ofis.js:1](src/local/public/ofis.js#L1) | [Kayıt yok.](src/local/public/ofis.js#L6) · [Europe/Istanbul](src/local/public/ofis.js#L10) · [Nakit (kasadan)](src/local/public/ofis.js#L12) · [Kart](src/local/public/ofis.js#L12) · [Havale](src/local/public/ofis.js#L12) · [Miktar](src/local/public/ofis.js#L17) · [… 10 veya 10 kg gibi yazılmalı](src/local/public/ofis.js#L19) · […: malzemenin birimi …](src/local/public/ofis.js#L21) · [Malzeme](src/local/public/ofis.js#L28) · [Satırı çıkar](src/local/public/ofis.js#L29) · [Satır ekle](src/local/public/ofis.js#L33) · [Tedarikçiyi düzenle](src/local/public/ofis.js#L49) · [Yeni tedarikçi](src/local/public/ofis.js#L49) · [Önce tedarikçi ekleyin](src/local/public/ofis.js#L55) · [Önce Stok ekranında malzeme ekleyin](src/local/public/ofis.js#L55) · [Ana depo](src/local/public/ofis.js#L56) · [Tutar (TL)](src/local/public/ofis.js#L56) · [Tedarikçiye iade](src/local/public/ofis.js#L59) · […: gelen mal](src/local/public/ofis.js#L59) · [Alış faturası](src/local/public/ofis.js#L59) · [Tedarikçi](src/local/public/ofis.js#L59) · [Fatura no](src/local/public/ofis.js#L59) · [Tarih](src/local/public/ofis.js#L59) · [Depo](src/local/public/ofis.js#L59) · [Şimdi ödenen (TL)](src/local/public/ofis.js#L60) · [Ödeme](src/local/public/ofis.js#L60) · [Ödenen](src/local/public/ofis.js#L61) · [İade kaydedildi, stoktan düşüldü](src/local/public/ofis.js#L62) · [Fatura kaydedildi, stok güncellendi](src/local/public/ofis.js#L62) · […: ödeme](src/local/public/ofis.js#L66) · [Not](src/local/public/ofis.js#L66) · [Gider ekle](src/local/public/ofis.js#L70) · [Tür](src/local/public/ofis.js#L70) · [Kira](src/local/public/ofis.js#L70) · [Elektrik](src/local/public/ofis.js#L70) · [Doğalgaz](src/local/public/ofis.js#L70) · [Temizlik](src/local/public/ofis.js#L70) · [Bakım](src/local/public/ofis.js#L70) · [Vergi](src/local/public/ofis.js#L70) · [Reklam](src/local/public/ofis.js#L70) · [Fatura](src/local/public/ofis.js#L72) · [Başlangıç](src/local/public/ofis.js#L73) · [Bitiş](src/local/public/ofis.js#L73) · [Tedarikçiler](src/local/public/ofis.js#L80) · [İade gir](src/local/public/ofis.js#L80) · [Tedarikçi ekle](src/local/public/ofis.js#L80) · [… alacak](src/local/public/ofis.js#L80) · [… ödeme](src/local/public/ofis.js#L81) · [Ödeme yap](src/local/public/ofis.js#L81) · [… hareketleri](src/local/public/ofis.js#L81) · [Hareketler](src/local/public/ofis.js#L81) · [… düzenle](src/local/public/ofis.js#L81) · [Düzenle](src/local/public/ofis.js#L81) · [Mal aldığınız firmaları ekleyin.](src/local/public/ofis.js#L81) · [Faturalar](src/local/public/ofis.js#L82) · [Tutar](src/local/public/ofis.js#L82) · [Giderler](src/local/public/ofis.js#L83) · [… giderini sil](src/local/public/ofis.js#L83) · [Gider silinsin mi?](src/local/public/ofis.js#L83) |
| [orders.js:1](src/local/public/orders.js#L1) | [BroadcastChannel](src/local/public/orders.js#L15) · [Enter](src/local/public/orders.js#L24) · [Not](src/local/public/orders.js#L32) · [… dk](src/local/public/orders.js#L39) · [… sa … dk](src/local/public/orders.js#L39) · [Başka adres](src/local/public/orders.js#L52) · [Adres](src/local/public/orders.js#L54) · [Zil, kat, tarif](src/local/public/orders.js#L56) · [Yeni paket](src/local/public/orders.js#L57) · [Yeni al götür](src/local/public/orders.js#L57) · [Müşteri](src/local/public/orders.js#L57) · [Kayıtlı adres](src/local/public/orders.js#L57) · [Teslimat notu](src/local/public/orders.js#L57) · [Adres yazın](src/local/public/orders.js#L59) · [Paket](src/local/public/orders.js#L60) · [Al götür](src/local/public/orders.js#L60) · [Ürün seç](src/local/public/orders.js#L61) · [Gönderilmedi](src/local/public/orders.js#L71) · [Hesap istendi](src/local/public/orders.js#L71) · [… …, kaç kişi?](src/local/public/orders.js#L84) · [… kişi](src/local/public/orders.js#L85) · [Vazgeç](src/local/public/orders.js#L86) · [Masayı aç](src/local/public/orders.js#L86) · [… …, … kişi](src/local/public/orders.js#L92) · [Boş](src/local/public/orders.js#L92) · [Dolu](src/local/public/orders.js#L96) · [Rezerve](src/local/public/orders.js#L96) · [Alan](src/local/public/orders.js#L97) · [Hepsi](src/local/public/orders.js#L98) · [… dolu](src/local/public/orders.js#L98) · […/… dolu](src/local/public/orders.js#L100) · [Adisyon boşaldı](src/local/public/orders.js#L114) · [… olarak düzelt](src/local/public/orders.js#L114) · [… olarak düzeltildi](src/local/public/orders.js#L114) · [Sık satılan](src/local/public/orders.js#L127) · […: yarım porsiyon fiyatı girilmemiş (Menü)](src/local/public/orders.js#L140) · [Yarım porsiyon](src/local/public/orders.js#L150) · [Bir buçuk porsiyon](src/local/public/orders.js#L150) · [Örn. az pişmiş](src/local/public/orders.js#L166) · [Tartılan (gram)](src/local/public/orders.js#L179) · [Ekle](src/local/public/orders.js#L183) · [Barkod bulunamadı: …](src/local/public/orders.js#L194) · [… tükendi](src/local/public/orders.js#L195) · [1 × … iptal edilsin mi?](src/local/public/orders.js#L202) · [Ürün mutfağa gönderilmiş. Sebep rapora işlenir.](src/local/public/orders.js#L202) · [… notu](src/local/public/orders.js#L207) · [Not yaz](src/local/public/orders.js#L212) · […. servis](src/local/public/orders.js#L215) · [Servis sırası](src/local/public/orders.js#L216) · [Ne zaman çıksın](src/local/public/orders.js#L216) · [Servis sırası: …](src/local/public/orders.js#L217) · [Fiyatı değiştir](src/local/public/orders.js#L220) · [Birim fiyat (TL)](src/local/public/orders.js#L220) · [Sebep](src/local/public/orders.js#L220) · [Fiyat](src/local/public/orders.js#L220) · [Damga hakkını kullan (1 adet)](src/local/public/orders.js#L223) · [1 × … ikram edilsin mi?](src/local/public/orders.js#L224) · [Tutarı hesaptan düşer.](src/local/public/orders.js#L224) · [Misafir memnuniyeti](src/local/public/orders.js#L225) · [Gecikme](src/local/public/orders.js#L225) · [Müdavim](src/local/public/orders.js#L225) · [1 adet ikram et](src/local/public/orders.js#L225) · [1 adet iptal et](src/local/public/orders.js#L226) · [Kapat](src/local/public/orders.js#L227) · [Yüzde (%)](src/local/public/orders.js#L231) · [Tutar (TL)](src/local/public/orders.js#L231) · [İndirim](src/local/public/orders.js#L234) · [Tür](src/local/public/orders.js#L234) · [Miktar (0 yazarsanız indirim kalkar)](src/local/public/orders.js#L234) · [Uygula](src/local/public/orders.js#L237) · [Personel yemeği](src/local/public/orders.js#L240) · [KDV istisnası kaldırılsın mı?](src/local/public/orders.js#L243) · [KDV istisnası (diplomatik)](src/local/public/orders.js#L245) · [KDV’siz yap](src/local/public/orders.js#L245) · [İndirim yap](src/local/public/orders.js#L248) · [KDV istisnasını kaldır](src/local/public/orders.js#L248) · [Hesap işlemleri](src/local/public/orders.js#L249) · [… ürün … … masasına taşındı](src/local/public/orders.js#L256) · [… … masasına …](src/local/public/orders.js#L258) · [Masa taşı veya birleştir](src/local/public/orders.js#L261) · […: hangi masaya?](src/local/public/orders.js#L261) · [Yalnız bazı ürünleri taşı](src/local/public/orders.js#L262) · [… … ile birleştirilsin mi?](src/local/public/orders.js#L264) · [Hangi ürünler taşınsın?](src/local/public/orders.js#L267) · [Masa seç](src/local/public/orders.js#L268) · [… azalt](src/local/public/orders.js#L270) · [… artır](src/local/public/orders.js#L270) · [Kupon](src/local/public/orders.js#L275) · [Kupon kodu](src/local/public/orders.js#L275) · [Kişi sayısı ve garson](src/local/public/orders.js#L279) · [Kişi sayısı](src/local/public/orders.js#L279) · [Adisyonun garsonu](src/local/public/orders.js#L279) · [Hesap fişi yazıcıya gönderildi](src/local/public/orders.js#L283) · [Adisyon işlemleri](src/local/public/orders.js#L289) · [Kişi, garson](src/local/public/orders.js#L294) · [Taşı, birleştir](src/local/public/orders.js#L295) · [Masaya aktar](src/local/public/orders.js#L295) · [Ödemeler](src/local/public/orders.js#L296) · [Tükendi: ürüne dokun](src/local/public/orders.js#L297) · [Tükendi](src/local/public/orders.js#L297) · [Ürün ara veya barkod okut](src/local/public/orders.js#L300) · [Ürün ara](src/local/public/orders.js#L300) · [… kaldı](src/local/public/orders.js#L309) · [Adet](src/local/public/orders.js#L336) · [… adet](src/local/public/orders.js#L338) · [Kaç adet?](src/local/public/orders.js#L341) · [Adet yazın](src/local/public/orders.js#L341) · [Tamam](src/local/public/orders.js#L341) · [Ürün seçince adisyon açılır](src/local/public/orders.js#L357) · [… müşteri](src/local/public/orders.js#L358) · [… ikram hakkı var](src/local/public/orders.js#L358) · [Damga …/…](src/local/public/orders.js#L358) · [Bugün doğum günü](src/local/public/orders.js#L358) · [Geçmiş](src/local/public/orders.js#L359) · [İsim](src/local/public/orders.js#L360) · [İsim (isteğe bağlı)](src/local/public/orders.js#L360) · [… işlemleri](src/local/public/orders.js#L364) · [Teslim edildi](src/local/public/orders.js#L365) · [Marş bekliyor](src/local/public/orders.js#L365) · [Mutfakta](src/local/public/orders.js#L365) · [Hazır](src/local/public/orders.js#L365) · [İkram](src/local/public/orders.js#L366) · [Bedava](src/local/public/orders.js#L366) · [… 1 adet eksilt](src/local/public/orders.js#L367) · [… 1 adet artır](src/local/public/orders.js#L368) · [Hediyeyi ekle: … × …](src/local/public/orders.js#L369) · [KDV istisnası: …](src/local/public/orders.js#L371) · [KDV’siz](src/local/public/orders.js#L371) · [Ödenen](src/local/public/orders.js#L373) · [Kalan](src/local/public/orders.js#L374) · [Toplam](src/local/public/orders.js#L374) · [Hesap yazdır](src/local/public/orders.js#L376) · [Mutfağa gönder](src/local/public/orders.js#L377) · [Marş ver: …. servis](src/local/public/orders.js#L378) · [Hesabı kapat](src/local/public/orders.js#L379) · [Nakit](src/local/public/orders.js#L380) · [Kart](src/local/public/orders.js#L380) · [Yemek kartı](src/local/public/orders.js#L381) · [Böl, diğer](src/local/public/orders.js#L382) · [Virgül](src/local/public/orders.js#L396) · [Ödeme al](src/local/public/orders.js#L405) · [İsteğe bağlı](src/local/public/orders.js#L407) · [Para üstü](src/local/public/orders.js#L411) · [… TL verdi](src/local/public/orders.js#L417) · [… verdi](src/local/public/orders.js#L417) · [Fatura kesilecek (yazarkasaya fiş gönderme)](src/local/public/orders.js#L422) · [En fazla … tahsil edilebilir](src/local/public/orders.js#L427) · [… alındı, kalan …](src/local/public/orders.js#L443) · [Online ödendi](src/local/public/orders.js#L447) · [Karttan / kaporadan (…)](src/local/public/orders.js#L448) · [Veresiye](src/local/public/orders.js#L448) · [Puan (…)](src/local/public/orders.js#L448) · [… … alındı](src/local/public/orders.js#L448) · [Karşılığı …. Para üstü …](src/local/public/orders.js#L452) · [Karşılığı …: tahsil edilecek tutarı buna göre azaltın.](src/local/public/orders.js#L452) · [Dövizle öde](src/local/public/orders.js#L454) · [Döviz](src/local/public/orders.js#L454) · [Alınan döviz tutarı](src/local/public/orders.js#L454) · [Döviz tutarı](src/local/public/orders.js#L454) · [Döviz tahsil et](src/local/public/orders.js#L454) · [Hesap … sınırını aşıyor: müşteriye fatura kesilmeli.](src/local/public/orders.js#L462) · [Tutarı değiştir](src/local/public/orders.js#L466) · [Tahsil edilecek tutar](src/local/public/orders.js#L471) · [Tamamı](src/local/public/orders.js#L472) · [Yarısı](src/local/public/orders.js#L472) · [Üçte biri](src/local/public/orders.js#L472) · [Kişi başı (…)](src/local/public/orders.js#L472) · [Dörtte biri](src/local/public/orders.js#L472) · [Alınan nakit](src/local/public/orders.js#L474) · [Ürün seçerek böl](src/local/public/orders.js#L476) · [Online ödeme](src/local/public/orders.js#L481) · [Puan](src/local/public/orders.js#L481) · [Ödeme düzeltildi](src/local/public/orders.js#L484) · […, adisyon …](src/local/public/orders.js#L485) · [… iadesi](src/local/public/orders.js#L489) · [İade edildi](src/local/public/orders.js#L490) · [… iade edilsin mi?](src/local/public/orders.js#L494) · [İade et](src/local/public/orders.js#L496) · [Geri al](src/local/public/orders.js#L513) · [Tümü](src/local/public/orders.js#L518) · [… hazır](src/local/public/orders.js#L529) · [Hepsi hazır](src/local/public/orders.js#L530) · [Servise hazır](src/local/public/orders.js#L538) · [Hepsi teslim edildi](src/local/public/orders.js#L544) |
| [personel.js:1](src/local/public/personel.js#L1) | [Çalışıyor](src/local/public/personel.js#L6) · [İzinli](src/local/public/personel.js#L6) · [Yıllık izin](src/local/public/personel.js#L6) · [Raporlu](src/local/public/personel.js#L6) · [Avans](src/local/public/personel.js#L7) · [Maaş ödemesi](src/local/public/personel.js#L7) · [Prim](src/local/public/personel.js#L7) · [Kesinti](src/local/public/personel.js#L7) · [… açıklama](src/local/public/personel.js#L22) · [… fotoğrafı](src/local/public/personel.js#L23) · [Liste kaydedildi ama … fotoğraf yüklenemedi](src/local/public/personel.js#L28) · [Kaydedildi, … sorun var](src/local/public/personel.js#L29) · [Kaydedildi](src/local/public/personel.js#L29) · [Listeyi tamamla](src/local/public/personel.js#L30) · [Kontrol kaydı](src/local/public/personel.js#L32) · [Açılış kontrolü](src/local/public/personel.js#L35) · [Kullanımda](src/local/public/personel.js#L35) · [Listeyi düzenle](src/local/public/personel.js#L37) · [Yeni kontrol listesi](src/local/public/personel.js#L37) · [Mesai karekodu](src/local/public/personel.js#L43) · [Bu ayki satış hedefim](src/local/public/personel.js#L47) · [Hedefe ulaşma](src/local/public/personel.js#L47) · [Herkes](src/local/public/personel.js#L48) · [Görev ver](src/local/public/personel.js#L49) · [Görev](src/local/public/personel.js#L49) · [Kime](src/local/public/personel.js#L49) · [Son gün (isteğe bağlı)](src/local/public/personel.js#L49) · [Açıklama](src/local/public/personel.js#L49) · [Görev verildi](src/local/public/personel.js#L49) · [Görevi ver](src/local/public/personel.js#L49) · [Görevler](src/local/public/personel.js#L51) · [Son gün](src/local/public/personel.js#L51) · [… bitirdi](src/local/public/personel.js#L52) · [… görevini kaldır](src/local/public/personel.js#L52) · [Görevi kaldır](src/local/public/personel.js#L52) · [… bitti](src/local/public/personel.js#L52) · [Bitti](src/local/public/personel.js#L52) · [Açık görev yok.](src/local/public/personel.js#L52) · [Bugünkü kontrol listeleri](src/local/public/personel.js#L53) · [Liste ekle](src/local/public/personel.js#L53) · [Liste](src/local/public/personel.js#L53) · [Durum](src/local/public/personel.js#L53) · [… doldur](src/local/public/personel.js#L54) · [Doldur](src/local/public/personel.js#L54) · [… düzenle](src/local/public/personel.js#L54) · [Düzenle](src/local/public/personel.js#L54) · [Açılış, kapanış ve hijyen kontrolleri için liste ekleyin.](src/local/public/personel.js#L54) · [Benim vardiyam](src/local/public/personel.js#L55) · [Gün](src/local/public/personel.js#L55) · [Plan](src/local/public/personel.js#L55) · [Not](src/local/public/personel.js#L55) · [Bekliyor](src/local/public/personel.js#L56) · [Onaylandı](src/local/public/personel.js#L56) · [Reddedildi](src/local/public/personel.js#L56) · [İzin](src/local/public/personel.js#L57) · [Rapor](src/local/public/personel.js#L57) · [İzin iste](src/local/public/personel.js#L58) · [Tür](src/local/public/personel.js#L58) · [İlk gün](src/local/public/personel.js#L58) · [İstek müdüre iletildi](src/local/public/personel.js#L58) · [İste](src/local/public/personel.js#L58) · [İzinlerim](src/local/public/personel.js#L59) · [Onaylandı, vardiya planına işlendi](src/local/public/personel.js#L61) · [Bekleyen izin istekleri](src/local/public/personel.js#L62) · [… iznini reddet](src/local/public/personel.js#L62) · [Reddet](src/local/public/personel.js#L62) · [… iznini onayla](src/local/public/personel.js#L62) · [Onayla](src/local/public/personel.js#L62) · [Plan yok](src/local/public/personel.js#L66) · [Başlangıç](src/local/public/personel.js#L68) · [Bitiş](src/local/public/personel.js#L68) · […: telefon sayfası](src/local/public/personel.js#L72) · [Telefon sayfaları](src/local/public/personel.js#L73) · [… sayfasını kapat](src/local/public/personel.js#L73) · [Kapat](src/local/public/personel.js#L73) · [… kodunu göster](src/local/public/personel.js#L73) · [Yeni kod](src/local/public/personel.js#L73) · [Kodu göster](src/local/public/personel.js#L73) · [Vardiya planı](src/local/public/personel.js#L75) · [Önceki hafta](src/local/public/personel.js#L75) · [Sonraki hafta](src/local/public/personel.js#L75) · [Telefondan görsünler](src/local/public/personel.js#L76) · [… plan sonraki haftaya kopyalandı](src/local/public/personel.js#L76) · [Sonraki haftaya kopyala](src/local/public/personel.js#L76) · [Aylık](src/local/public/personel.js#L80) · [Saatlik](src/local/public/personel.js#L80) · […: ücret](src/local/public/personel.js#L81) · [Ücret türü](src/local/public/personel.js#L81) · [Tutar (TL)](src/local/public/personel.js#L81) · [Hedef tutarsa ödül (TL)](src/local/public/personel.js#L81) · [Hedef](src/local/public/personel.js#L81) · [Ödül](src/local/public/personel.js#L81) · [Nakit (kasadan)](src/local/public/personel.js#L82) · [Havale](src/local/public/personel.js#L82) · [Kayıt](src/local/public/personel.js#L83) · [Tarih](src/local/public/personel.js#L83) · […: hedef ödülü](src/local/public/personel.js#L84) · [Satış …, hedef …. … prim yazılsın mı?](src/local/public/personel.js#L84) · [Ödül hakedişe eklendi](src/local/public/personel.js#L84) · [Ödülü ekle](src/local/public/personel.js#L84) · [Puantaj ve hakediş](src/local/public/personel.js#L87) · [Ödül yazıldı](src/local/public/personel.js#L88) · [… hedef ödülünü ekle](src/local/public/personel.js#L88) · [… avans ve ödeme](src/local/public/personel.js#L88) · [Avans / ödeme](src/local/public/personel.js#L88) · [… ücreti](src/local/public/personel.js#L88) · [Ücret](src/local/public/personel.js#L88) · [Kimsede değil](src/local/public/personel.js#L93) · [Demirbaşı düzenle](src/local/public/personel.js#L94) · [Yeni demirbaş](src/local/public/personel.js#L94) · [Demirbaş ve zimmet](src/local/public/personel.js#L96) · [Demirbaş ekle](src/local/public/personel.js#L96) |
| [satinalma.js:1](src/local/public/satinalma.js#L1) | [Karar bekliyor](src/local/public/satinalma.js#L6) · [Onaylandı, mal bekleniyor](src/local/public/satinalma.js#L6) · [Mal alındı](src/local/public/satinalma.js#L6) · [Reddedildi](src/local/public/satinalma.js#L6) · [Satın alma iste](src/local/public/satinalma.js#L16) · [İstek iletildi. Teklif ve onay Alış ve gider ekranında.](src/local/public/satinalma.js#L17) · [İste](src/local/public/satinalma.js#L17) · [Satın alma isteklerim](src/local/public/satinalma.js#L19) · [Tarih](src/local/public/satinalma.js#L19) · [Malzeme](src/local/public/satinalma.js#L19) · [İsteyen](src/local/public/satinalma.js#L19) · [Durum](src/local/public/satinalma.js#L19) · [Teklifler](src/local/public/satinalma.js#L24) · [… onaylansın mı?](src/local/public/satinalma.js#L26) · [Onaylandı. Mal gelince “Mal geldi” deyin.](src/local/public/satinalma.js#L26) · [Onayla](src/local/public/satinalma.js#L26) · [Teklif gir](src/local/public/satinalma.js#L28) · [Tedarikçi](src/local/public/satinalma.js#L28) · [Yok](src/local/public/satinalma.js#L30) · [… teklifini onayla](src/local/public/satinalma.js#L31) · [Kapat](src/local/public/satinalma.js#L33) · [Önce tedarikçi ekleyin](src/local/public/satinalma.js#L33) · [Sipariş yazısı kopyalandı, tedarikçiye gönderebilirsiniz](src/local/public/satinalma.js#L37) · [Reddet](src/local/public/satinalma.js#L38) · [Satın alma istekleri](src/local/public/satinalma.js#L39) · [Teklif yok](src/local/public/satinalma.js#L40) · [İsteği reddet](src/local/public/satinalma.js#L41) · [Siparişi kopyala](src/local/public/satinalma.js#L41) · [Mal geldi](src/local/public/satinalma.js#L41) · [Sayım raporu](src/local/public/satinalma.js#L46) · [Fark](src/local/public/satinalma.js#L47) · [Tutar](src/local/public/satinalma.js#L47) · [Açılış](src/local/public/satinalma.js#L47) · [Giren](src/local/public/satinalma.js#L47) · [Satılan](src/local/public/satinalma.js#L47) · [Fire](src/local/public/satinalma.js#L47) · [Üretim, sevk, depo](src/local/public/satinalma.js#L47) · [Olması gereken](src/local/public/satinalma.js#L47) · [Sayılan](src/local/public/satinalma.js#L47) · [Hatırlatma yok](src/local/public/satinalma.js#L49) · [Haftada bir](src/local/public/satinalma.js#L49) · [İki haftada bir](src/local/public/satinalma.js#L49) · [Ayda bir](src/local/public/satinalma.js#L49) · [… günde bir](src/local/public/satinalma.js#L49) · [Sayım aralığı](src/local/public/satinalma.js#L49) · [Sayımlar](src/local/public/satinalma.js#L50) · [Dönemi kapat](src/local/public/satinalma.js#L53) |

<!-- /otomatik -->

</details>

<details>
<summary><b>Kurucu, firma ve patron panelleri ile QR menüdeki yazılar</b></summary>

<!-- otomatik:yazilar-merkez -->

| Dosya | Ekrandaki yazılar |
|---|---|
| [crm.js:1](src/central/public/crm.js#L1) | [Hepsi](src/central/public/crm.js#L2) · [Müdavimler](src/central/public/crm.js#L2) · [En çok harcayan](src/central/public/crm.js#L2) · [Yeni gelen](src/central/public/crm.js#L2) · [Gelmeyen](src/central/public/crm.js#L2) · [Doğum günü yakın](src/central/public/crm.js#L2) · [Borcu olan](src/central/public/crm.js#L2) · [Son 30 günde en az 4 kez gelenler.](src/central/public/crm.js#L3) · [Son 30 günde en çok harcayanlar.](src/central/public/crm.js#L3) · [İlk kez son 30 günde gelenler.](src/central/public/crm.js#L3) · [En az 2 kez gelip son 30 gündür gelmeyenler.](src/central/public/crm.js#L3) · [Bugün ve önümüzdeki 6 gün.](src/central/public/crm.js#L3) · [Veresiye borcu olanlar.](src/central/public/crm.js#L3) · [05xx xxx xx xx](src/central/public/crm.js#L10) · [Adres adı](src/central/public/crm.js#L13) · [Adres](src/central/public/crm.js#L13) · [Sil](src/central/public/crm.js#L14) · [Müşteriyi düzenle](src/central/public/crm.js#L16) · [Yeni müşteri](src/central/public/crm.js#L16) · [Ortak puan ve veresiye](src/central/public/crm.js#L23) · [Kazanılan puan bütün şubelerde kullanılsın](src/central/public/crm.js#L23) · [Veresiye ve kapora bütün şubelerde ortak olsun](src/central/public/crm.js#L23) · […: veresiye sınırı](src/central/public/crm.js#L31) · [Şubeye gönder](src/central/public/crm.js#L33) · [KVKK: müşteriyi sil](src/central/public/crm.js#L35) · [Kalıcı olarak sil](src/central/public/crm.js#L35) · [KVKK: sil](src/central/public/crm.js#L35) · [Telefon kayıtlı değil](src/central/public/crm.js#L36) · [… ziyaret, toplam …](src/central/public/crm.js#L37) · [Ortak puan …](src/central/public/crm.js#L40) · [… alacaklı](src/central/public/crm.js#L40) · [Sınırı değiştir](src/central/public/crm.js#L40) · [Henüz hiçbir şubede işlemi yok.](src/central/public/crm.js#L40) · [Müşteriler (CRM)](src/central/public/crm.js#L44) · [Ad, telefon veya kart numarası](src/central/public/crm.js#L47) · [Müşteri ara](src/central/public/crm.js#L47) · [Ara](src/central/public/crm.js#L49) · [Müşteri grubu](src/central/public/crm.js#L50) · [Bu ölçüye uyan müşteri yok.](src/central/public/crm.js#L53) · [Henüz müşteri yok. Kasada kaydedilen müşteriler birkaç sa…](src/central/public/crm.js#L53) · [… müşteri](src/central/public/crm.js#L54) · [Önceki](src/central/public/crm.js#L54) · [Sonraki](src/central/public/crm.js#L54) |
| [gorev.js:1](src/central/public/gorev.js#L1) | [Bütün şubeler](src/central/public/gorev.js#L6) · [Görev ver](src/central/public/gorev.js#L7) · [Görev](src/central/public/gorev.js#L7) · [Şube](src/central/public/gorev.js#L7) · [Kime](src/central/public/gorev.js#L7) · [Son gün (isteğe bağlı)](src/central/public/gorev.js#L7) · [Açıklama](src/central/public/gorev.js#L7) · [Görevi ver](src/central/public/gorev.js#L7) · [Görevi kaldır](src/central/public/gorev.js#L8) · [Kaldır](src/central/public/gorev.js#L8) · [Uyarı sınırları](src/central/public/gorev.js#L11) · [İptal ve ikram, satışın yüzde kaçını geçince](src/central/public/gorev.js#L11) · [Kasa farkı kaç TL olunca](src/central/public/gorev.js#L11) · [Ciro, geçmiş haftalara göre yüzde kaç düşünce](src/central/public/gorev.js#L11) · [Görevler](src/central/public/gorev.js#L12) · [Görev durumu](src/central/public/gorev.js#L15) · [Açık (…)](src/central/public/gorev.js#L15) · [Bitenler](src/central/public/gorev.js#L15) · [Kim bitirdi](src/central/public/gorev.js#L16) · [Ne zaman](src/central/public/gorev.js#L16) · [Kaldırıldı](src/central/public/gorev.js#L16) · [Son gün](src/central/public/gorev.js#L17) · [Durum](src/central/public/gorev.js#L17) |
| [kurucu.js:1](src/central/public/kurucu.js#L1) | [Bekliyor](src/central/public/kurucu.js#L5) · [Kullanıldı](src/central/public/kurucu.js#L5) · [Süresi doldu](src/central/public/kurucu.js#L5) · [Trendyol Go](src/central/public/kurucu.js#L5) · [GetirYemek](src/central/public/kurucu.js#L5) · [Yemeksepeti](src/central/public/kurucu.js#L5) · [Süre sınırı yok](src/central/public/kurucu.js#L6) · [… gün önce bitti](src/central/public/kurucu.js#L6) · [… gün kaldı](src/central/public/kurucu.js#L6) · [… kartını aç](src/central/public/kurucu.js#L8) · [Ana kasa](src/central/public/kurucu.js#L9) · [Ek kasa](src/central/public/kurucu.js#L9) · [Garson terminali](src/central/public/kurucu.js#L9) · [Mutfak ekranı](src/central/public/kurucu.js#L9) · [1 ana kasa](src/central/public/kurucu.js#L10) · [Lisansı şimdi sat ve faturala](src/central/public/kurucu.js#L20) · […: yeni aktivasyon kodu](src/central/public/kurucu.js#L30) · [Kod oluştur](src/central/public/kurucu.js#L30) · […: kodu iptal et](src/central/public/kurucu.js#L31) · [Havale, kart](src/central/public/kurucu.js#L36) · [… ödendi mi?](src/central/public/kurucu.js#L36) · [Not](src/central/public/kurucu.js#L36) · [Ödendi](src/central/public/kurucu.js#L36) · [Resmî fatura numarası](src/central/public/kurucu.js#L37) · [İptal](src/central/public/kurucu.js#L39) · [… gün gecikti](src/central/public/kurucu.js#L39) · [Son gün …](src/central/public/kurucu.js#L39) · [Şube](src/central/public/kurucu.js#L41) · [Ne için](src/central/public/kurucu.js#L41) · [Toplam](src/central/public/kurucu.js#L41) · [Durum](src/central/public/kurucu.js#L41) · [Fatura no](src/central/public/kurucu.js#L41) · [… … … ödendi](src/central/public/kurucu.js#L42) · [No yaz](src/central/public/kurucu.js#L42) · [Ödeme geri alınsın mı?](src/central/public/kurucu.js#L43) · [Fatura yeniden ödenmemiş görünür.](src/central/public/kurucu.js#L43) · [Geri al](src/central/public/kurucu.js#L43) · [Fatura iptal edilsin mi?](src/central/public/kurucu.js#L43) · [Bu ay için yeniden fatura çıkmaz.](src/central/public/kurucu.js#L43) · [İptal et](src/central/public/kurucu.js#L43) · [Henüz fatura yok.](src/central/public/kurucu.js#L43) · [Pilot şube (yeni sürümü önce alır)](src/central/public/kurucu.js#L49) · [Etkin](src/central/public/kurucu.js#L49) · [Şubeyi düzenle](src/central/public/kurucu.js#L50) · [Firma](src/central/public/kurucu.js#L50) · [Şube adı](src/central/public/kurucu.js#L50) · [Yetkili](src/central/public/kurucu.js#L50) · [Telefon](src/central/public/kurucu.js#L50) · [Adres](src/central/public/kurucu.js#L50) · [Kurulum gecikti](src/central/public/kurucu.js#L51) · [Ücretsiz süre ver](src/central/public/kurucu.js#L51) · [Gün](src/central/public/kurucu.js#L51) · [Sebep](src/central/public/kurucu.js#L51) · [Cihaz veya modül değiştir](src/central/public/kurucu.js#L52) · [Lisans sat](src/central/public/kurucu.js#L52) · [Not ekle](src/central/public/kurucu.js#L53) · [Not (müşteri görmez)](src/central/public/kurucu.js#L53) · [Kasa bağlantısı](src/central/public/kurucu.js#L54) · [Son bağlantı …](src/central/public/kurucu.js#L54) · [Kasa henüz bağlanmadı](src/central/public/kurucu.js#L54) · [Sipariş entegrasyonu](src/central/public/kurucu.js#L54) · [Yok](src/central/public/kurucu.js#L54) · [Yemek platformu köprüsü bu anahtarla sipariş gönderir.](src/central/public/kurucu.js#L54) · [Satış verisi](src/central/public/kurucu.js#L54) · [Muhasebe veya rapor yazılımı bu anahtarla yalnız günlük s…](src/central/public/kurucu.js#L54) · […: anahtarı iptal et](src/central/public/kurucu.js#L56) · [Ekledi / gönderdi](src/central/public/kurucu.js#L58) · [Değiştirdi](src/central/public/kurucu.js#L58) · [Sildi / iptal etti](src/central/public/kurucu.js#L58) · [Şubelere dön](src/central/public/kurucu.js#L60) · [Kod tarihi](src/central/public/kurucu.js#L64) · [Son gün](src/central/public/kurucu.js#L64) · [… kullanıldı](src/central/public/kurucu.js#L64) · [Henüz kod çıkarılmadı.](src/central/public/kurucu.js#L64) · [… anahtarını iptal et](src/central/public/kurucu.js#L66) · [Platform anahtarı gir](src/central/public/kurucu.js#L66) · [Kayıt yok.](src/central/public/kurucu.js#L70) · [Deneme ve kurulum](src/central/public/kurucu.js#L75) · [Kurulum dosyası](src/central/public/kurucu.js#L77) · [Önce dosyayı seçin](src/central/public/kurucu.js#L79) · [Yükleniyor, sayfayı kapatmayın...](src/central/public/kurucu.js#L79) · [Dosya yüklenemedi](src/central/public/kurucu.js#L80) · [Yükle](src/central/public/kurucu.js#L82) · [Kopyalandı](src/central/public/kurucu.js#L82) · [Bağlantıyı kopyala](src/central/public/kurucu.js#L82) · [Deneme kasasını aç](src/central/public/kurucu.js#L85) · [Kişi](src/central/public/kurucu.js#L85) · [Sahip](src/central/public/kurucu.js#L85) · [Müdür](src/central/public/kurucu.js#L85) · [Kasiyer](src/central/public/kurucu.js#L85) · [Garson](src/central/public/kurucu.js#L85) · [Deneme kasası karekodu](src/central/public/kurucu.js#L86) · [Windows için indir (…)](src/central/public/kurucu.js#L87) · [Sürüm](src/central/public/kurucu.js#L89) · [Boyut](src/central/public/kurucu.js#L89) · [Yüklendi](src/central/public/kurucu.js#L89) · [Takip](src/central/public/kurucu.js#L92) · [Yanıt bekleyen destek](src/central/public/kurucu.js#L95) · [Ödemesi geciken](src/central/public/kurucu.js#L95) · […, … gün gecikti](src/central/public/kurucu.js#L95) · [Denemesi biten veya bitecek](src/central/public/kurucu.js#L95) · [Kurulumu tamamlanmamış](src/central/public/kurucu.js#L95) · [Kod verildi, kasada kullanılmadı](src/central/public/kurucu.js#L95) · [Geçerli kodu yok, yeni kod çıkarın](src/central/public/kurucu.js#L95) · [24 saattir bağlanmayan](src/central/public/kurucu.js#L95) · [Güncelleme sorunu](src/central/public/kurucu.js#L95) · [Şu an bağlı](src/central/public/kurucu.js#L97) · [Aylık modül geliri](src/central/public/kurucu.js#L97) · [Bu ay tahsil edilen](src/central/public/kurucu.js#L97) · [Lisanslar](src/central/public/kurucu.js#L99) · [Yeni şubenin adı](src/central/public/kurucu.js#L102) · [Bu şube zaten bağlı. Yeni kod kullanılınca eski bilgisaya…](src/central/public/kurucu.js#L103) · [Lisans üret](src/central/public/kurucu.js#L105) · [Deneme süresi (gün, lisans ödenince kalkar)](src/central/public/kurucu.js#L105) · [Kod üret](src/central/public/kurucu.js#L107) · [Fiyat listesi (TL, KDV hariç)](src/central/public/kurucu.js#L111) · [Ücretsiz](src/central/public/kurucu.js#L113) · [Fiyat yazılmadı](src/central/public/kurucu.js#L113) · [Müşterinin okuduğu kod](src/central/public/kurucu.js#L114) · [Lisanslı firma](src/central/public/kurucu.js#L117) · [Lisanslı şube](src/central/public/kurucu.js#L117) · [Kullanılan cihaz](src/central/public/kurucu.js#L117) · [Satılan cihaz hakkı](src/central/public/kurucu.js#L117) · [Kurulum bekleyen](src/central/public/kurucu.js#L117) · [Modül (her ay)](src/central/public/kurucu.js#L119) · [Fiyat](src/central/public/kurucu.js#L119) · [Aylık gelir](src/central/public/kurucu.js#L119) · [… kodunu iptal et](src/central/public/kurucu.js#L122) · [Faturalar](src/central/public/kurucu.js#L124) · [Gizlilik metni](src/central/public/kurucu.js#L130) · [Sunucu veya veritabanı Türkiye dışında](src/central/public/kurucu.js#L132) · [Kaydedildi, sayfa güncellendi.](src/central/public/kurucu.js#L135) · [Ticari unvanınız (şahıs firmasında ad soyad ve vergi unvanı)](src/central/public/kurucu.js#L136) · [KVKK başvuru e-postası](src/central/public/kurucu.js#L136) · [KEP adresi (varsa)](src/central/public/kurucu.js#L136) · [Sunucu sağlayıcı ve ülkesi](src/central/public/kurucu.js#L136) |
| [panel.js:1](src/central/public/panel.js#L1) | [Hiç bağlanmadı](src/central/public/panel.js#L15) · [İşlem yapılamadı](src/central/public/panel.js#L35) · [Bağlantı kurulamadı](src/central/public/panel.js#L42) · [Kaydet](src/central/public/panel.js#L48) · […: aktivasyon kodu](src/central/public/panel.js#L59) · [Kopyalandı](src/central/public/panel.js#L59) · [Kopyala](src/central/public/panel.js#L59) · [Tamam](src/central/public/panel.js#L59) · [Özet](src/central/public/panel.js#L66) · [Gün](src/central/public/panel.js#L68) · [Görevleri aç](src/central/public/panel.js#L70) · […: …, görev ver](src/central/public/panel.js#L70) · [Görev ver](src/central/public/panel.js#L70) · [Raporlar](src/central/public/panel.js#L76) · [Firmalar](src/central/public/panel.js#L81) · [Firma adı](src/central/public/panel.js#L83) · [Yetkili](src/central/public/panel.js#L83) · [Telefon](src/central/public/panel.js#L83) · [Fatura unvanı](src/central/public/panel.js#L83) · [Vergi dairesi](src/central/public/panel.js#L83) · [Vergi veya TC kimlik no](src/central/public/panel.js#L83) · [Adres](src/central/public/panel.js#L83) · [Fatura bilgileri](src/central/public/panel.js#L84) · [Merkez](src/central/public/panel.js#L85) · [Yeni firma](src/central/public/panel.js#L86) · [İlk şubenin adı](src/central/public/panel.js#L86) · [Ücretsiz süre (gün)](src/central/public/panel.js#L86) · [Ekle](src/central/public/panel.js#L88) · [Müşterimiz](src/central/public/panel.js#L89) · [Süre sınırı yok](src/central/public/panel.js#L92) · [… gün önce bitti](src/central/public/panel.js#L92) · [… gün kaldı](src/central/public/panel.js#L92) · [Menü ve fiyat](src/central/public/panel.js#L96) · [Satışta](src/central/public/panel.js#L100) · [Yeni fiyat (TL)](src/central/public/panel.js#L102) · [Fiyatı 120,50 gibi yazın](src/central/public/panel.js#L104) · [Şubelere gönder](src/central/public/panel.js#L106) · [Yeni ürün](src/central/public/panel.js#L112) · [Ürün adı](src/central/public/panel.js#L112) · [Kategori (yoksa açılır)](src/central/public/panel.js#L112) · [Fiyat (KDV dahil, TL)](src/central/public/panel.js#L112) · [Açıklama ve alerjenler](src/central/public/panel.js#L112) · [… değişiklik şubeye ulaşmayı bekliyor](src/central/public/panel.js#L117) · [… fiyatını değiştir](src/central/public/panel.js#L118) · [Değiştir](src/central/public/panel.js#L118) · [Şubelerden menü geldiğinde burada görünür.](src/central/public/panel.js#L118) · [Şubeler](src/central/public/panel.js#L120) · [Yeni şube](src/central/public/panel.js#L124) · [Firma](src/central/public/panel.js#L124) · [Şube adı](src/central/public/panel.js#L124) · [… kartını aç](src/central/public/panel.js#L127) · [Yemek platformları](src/central/public/panel.js#L129) · [Değiştirme](src/central/public/panel.js#L135) · [Canlı](src/central/public/panel.js#L135) · [Test](src/central/public/panel.js#L135) · [Mutfak ekranı yoksa süre dolunca "hazır" bildir](src/central/public/panel.js#L137) · [Etkin](src/central/public/panel.js#L137) · [Bağlantıyı dene ve kaydet](src/central/public/panel.js#L140) · [Platform bağla](src/central/public/panel.js#L143) · [Şube](src/central/public/panel.js#L143) · [Platform](src/central/public/panel.js#L143) · [Bu şube zaten bağlı. Listeden düzenleyin.](src/central/public/panel.js#L143) · [Devam](src/central/public/panel.js#L143) · [… bağlantısını kaldır](src/central/public/panel.js#L144) · [… bu platformdan sipariş almayı bırakır, ürün eşleştirmel…](src/central/public/panel.js#L144) · [Kaldır](src/central/public/panel.js#L144) · [Eşleşmedi](src/central/public/panel.js#L147) · […: … ürünleri](src/central/public/panel.js#L148) · [Durum](src/central/public/panel.js#L154) · [Son 24 saat](src/central/public/panel.js#L154) · [Ürün](src/central/public/panel.js#L154) · [Sipariş bildirimi: …](src/central/public/panel.js#L155) · [Çalışıyor, …](src/central/public/panel.js#L155) · [İlk bağlantı bekleniyor](src/central/public/panel.js#L155) · [… sipariş](src/central/public/panel.js#L155) · [… eşleşmedi](src/central/public/panel.js#L155) · [… … ürünleri](src/central/public/panel.js#L156) · [Ürünler](src/central/public/panel.js#L156) · [… … düzenle](src/central/public/panel.js#L156) · [Düzenle](src/central/public/panel.js#L156) · [… … kaldır](src/central/public/panel.js#L156) · [Bağlı platform yok.](src/central/public/panel.js#L156) · [Patronlar](src/central/public/panel.js#L158) · [Giriş bilgileri](src/central/public/panel.js#L160) · [Patron: …](src/central/public/panel.js#L165) · [Patron hesabı](src/central/public/panel.js#L165) · [Kullanıcı adı](src/central/public/panel.js#L165) · [Yeni şifre](src/central/public/panel.js#L169) · [… için yeni şifre oluşturulur, açık oturumları kapanır.](src/central/public/panel.js#L169) · [Şifre oluştur](src/central/public/panel.js#L169) · [… (bütün şubeler)](src/central/public/panel.js#L171) · [Güncellemeler](src/central/public/panel.js#L173) · [Yalnızca pilot şubeler](src/central/public/panel.js#L175) · [Tüm şubeler](src/central/public/panel.js#L175) · [Durduruldu](src/central/public/panel.js#L175) · [Öncelikli (kasada uyarı gösterir)](src/central/public/panel.js#L176) · [Sürüm …](src/central/public/panel.js#L177) · [Kime gitsin](src/central/public/panel.js#L177) · [Takip](src/central/public/panel.js#L181) · [Müşteriler](src/central/public/panel.js#L181) · [Gelir](src/central/public/panel.js#L181) · [Satışlar](src/central/public/panel.js#L181) · [Sistem](src/central/public/panel.js#L181) · [Günlük](src/central/public/panel.js#L182) · [Bütün firmalar](src/central/public/panel.js#L190) |
| [personel.js:1](src/central/public/personel.js#L1) | [Çalışıyor](src/central/public/personel.js#L2) · [İzinli](src/central/public/personel.js#L2) · [Yıllık izin](src/central/public/personel.js#L2) · [Raporlu](src/central/public/personel.js#L2) · [Plan yok](src/central/public/personel.js#L9) · [Durum](src/central/public/personel.js#L10) · [Not](src/central/public/personel.js#L10) · [Şubeye gönder](src/central/public/personel.js#L10) · [Personel](src/central/public/personel.js#L12) · [Europe/Istanbul](src/central/public/personel.js#L13) · [Şube](src/central/public/personel.js#L15) · [Önceki hafta](src/central/public/personel.js#L15) · [Sonraki hafta](src/central/public/personel.js#L15) · [Son değişiklik uygulanamadı: …](src/central/public/personel.js#L18) |
| [sablon.js:1](src/central/public/sablon.js#L1) | […: 120 veya 120,50 gibi yazın](src/central/public/sablon.js#L9) · [… menüsünden başla](src/central/public/sablon.js#L17) · [Yeni menü şablonu](src/central/public/sablon.js#L18) · [Oluştur](src/central/public/sablon.js#L18) · [Kategori](src/central/public/sablon.js#L29) · [Yeni kategori](src/central/public/sablon.js#L29) · [Önce içindeki ürünleri başka kategoriye taşıyın.](src/central/public/sablon.js#L30) · [Kategoriyi sil](src/central/public/sablon.js#L30) · [Un, süt, tereyağı](src/central/public/sablon.js#L37) · [Reçeteyi merkez belirlesin](src/central/public/sablon.js#L41) · [Malzeme](src/central/public/sablon.js#L42) · [Miktar](src/central/public/sablon.js#L42) · [Birim](src/central/public/sablon.js#L42) · [Malzemeyi çıkar](src/central/public/sablon.js#L43) · [Çıkar](src/central/public/sablon.js#L43) · [Yeni ürün](src/central/public/sablon.js#L45) · [Ürün adı](src/central/public/sablon.js#L45) · [Fiyat (KDV dahil, TL)](src/central/public/sablon.js#L45) · [Yarım porsiyon (TL)](src/central/public/sablon.js#L45) · [Paket ve al götürde KDV](src/central/public/sablon.js#L45) · [Açıklama](src/central/public/sablon.js#L45) · [İçindekiler](src/central/public/sablon.js#L47) · [İngilizce](src/central/public/sablon.js#L48) · [İngilizce ad](src/central/public/sablon.js#L48) · [İngilizce açıklama](src/central/public/sablon.js#L48) · [Şablondan çıkar](src/central/public/sablon.js#L49) · […: miktarı yazın](src/central/public/sablon.js#L50) · [Fiyat](src/central/public/sablon.js#L52) · [Yarım porsiyon](src/central/public/sablon.js#L52) · [Toplu fiyat değişikliği](src/central/public/sablon.js#L59) · [Yüzde (indirim için eksi yazın)](src/central/public/sablon.js#L59) · [Nereye](src/central/public/sablon.js#L59) · [Yuvarlama](src/central/public/sablon.js#L59) · [Uygula](src/central/public/sablon.js#L60) · [Excel ile toplu menü](src/central/public/sablon.js#L62) · [Yükleme özeti](src/central/public/sablon.js#L64) · [Yükle](src/central/public/sablon.js#L64) · [Kontrol et](src/central/public/sablon.js#L64) · [Bu şablonu kullanan şubeler](src/central/public/sablon.js#L66) · [Fiyatlar da gitsin](src/central/public/sablon.js#L67) · [Şubelere gönder](src/central/public/sablon.js#L68) · [Gönder](src/central/public/sablon.js#L68) · [Şablon](src/central/public/sablon.js#L69) · [Emin misiniz? Silmek için bir daha dokunun](src/central/public/sablon.js#L69) · [Şablonu sil](src/central/public/sablon.js#L69) · [… fiyatı](src/central/public/sablon.js#L72) · [Enter](src/central/public/sablon.js#L72) · [Gönderilmemiş değişiklik var. Son gönderim: …](src/central/public/sablon.js#L73) · [Şubelerle aynı. Son gönderim: …](src/central/public/sablon.js#L73) · [… düzenle](src/central/public/sablon.js#L80) · [Yarım …](src/central/public/sablon.js#L80) · [… seçenek grubu](src/central/public/sablon.js#L80) · [… malzemeli reçete](src/central/public/sablon.js#L80) · [Reçetesiz](src/central/public/sablon.js#L80) · [Alerjen girilmedi](src/central/public/sablon.js#L80) · [Alerjen yok](src/central/public/sablon.js#L80) · [Ürün ara](src/central/public/sablon.js#L82) · [Menü şablonu](src/central/public/sablon.js#L87) · [Şubelerle aynı, …](src/central/public/sablon.js#L91) |
| [siparis.js:1](src/central/public/siparis.js#L1) | [Moda, Fenerbahçe, Göztepe](src/central/public/siparis.js#L5) · [Adres](src/central/public/siparis.js#L6) · [Telefon](src/central/public/siparis.js#L6) · [Teslimat bölgeleri (müşteri semtini yazıp arar)](src/central/public/siparis.js#L6) · [Sipariş açılış](src/central/public/siparis.js#L6) · [Sipariş kapanış](src/central/public/siparis.js#L6) · [Sayfa yayında](src/central/public/siparis.js#L9) · [Sipariş sayfası](src/central/public/siparis.js#L10) · [Sayfada yazan ad](src/central/public/siparis.js#L10) · [Kısa açıklama](src/central/public/siparis.js#L10) · [Adres: …/s/](src/central/public/siparis.js#L10) · [Kopyalandı](src/central/public/siparis.js#L16) · [Adresi kopyala](src/central/public/siparis.js#L16) |
| [stok.js:1](src/central/public/stok.js#L1) | [Onay bekliyor](src/central/public/stok.js#L2) · [Reddedildi](src/central/public/stok.js#L2) · [… istiyor](src/central/public/stok.js#L19) · [Not](src/central/public/stok.js#L19) · [Onayla](src/central/public/stok.js#L20) · [Reddet](src/central/public/stok.js#L21) · [Malzeme](src/central/public/stok.js#L23) · [Miktar](src/central/public/stok.js#L23) · [Satırı çıkar](src/central/public/stok.js#L23) · [Çıkar](src/central/public/stok.js#L23) · [Merkezden sipariş](src/central/public/stok.js#L24) · [Malı gönderecek şube](src/central/public/stok.js#L24) · [Malı alacak şube](src/central/public/stok.js#L24) · [Malzeme ekle](src/central/public/stok.js#L24) · […: bu malzeme hiçbir şubede yok. Listeden seçin.](src/central/public/stok.js#L25) · [Sipariş ver](src/central/public/stok.js#L26) · [Gönderildi](src/central/public/stok.js#L28) · [Hazırlanıyor](src/central/public/stok.js#L28) · [Teslim alındı](src/central/public/stok.js#L28) · [Yolda](src/central/public/stok.js#L28) · [Şubelerin malzeme isteği önce merkezin onayına gelsin](src/central/public/stok.js#L29) · [Malzeme ara](src/central/public/stok.js#L36) · [Yalnız azalanlar](src/central/public/stok.js#L36) · [Toplam](src/central/public/stok.js#L39) · [Malzeme listesi firmaya özeldir. Sol üstten firma seçin.](src/central/public/stok.js#L44) · [Koli veya çuval yoksa boş](src/central/public/stok.js#L46) · [Yeni malzeme](src/central/public/stok.js#L47) · [Listeden çıkar](src/central/public/stok.js#L47) · [Kritik seviye](src/central/public/stok.js#L48) · [Hedef stok](src/central/public/stok.js#L48) · [Koli](src/central/public/stok.js#L48) · [Malzeme listesini gönder](src/central/public/stok.js#L49) · [Gönder](src/central/public/stok.js#L49) · [Birim](src/central/public/stok.js#L51) · [Kritik](src/central/public/stok.js#L51) · [Hedef](src/central/public/stok.js#L51) · [Stok ve sevkiyat](src/central/public/stok.js#L53) · [Siparişler (…)](src/central/public/stok.js#L55) · [Siparişler](src/central/public/stok.js#L55) · [Stok durumu](src/central/public/stok.js#L55) · [Malzeme listesi](src/central/public/stok.js#L55) · [Görünüm](src/central/public/stok.js#L56) |
| [yonetim.js:1](src/central/public/yonetim.js#L1) | [Duyuru](src/central/public/yonetim.js#L10) · [Kampanya](src/central/public/yonetim.js#L10) · [Kupon](src/central/public/yonetim.js#L10) · [Menü kopyası](src/central/public/yonetim.js#L10) · [Yetkiler](src/central/public/yonetim.js#L10) · [Personel](src/central/public/yonetim.js#L10) · [Yazıcı](src/central/public/yonetim.js#L10) · [Ayar](src/central/public/yonetim.js#L10) · [Müşteri](src/central/public/yonetim.js#L10) · [Malzeme listesi](src/central/public/yonetim.js#L10) · [Pzt](src/central/public/yonetim.js#L11) · [Sal](src/central/public/yonetim.js#L11) · [Çar](src/central/public/yonetim.js#L11) · [Per](src/central/public/yonetim.js#L11) · [Cum](src/central/public/yonetim.js#L11) · [Cmt](src/central/public/yonetim.js#L11) · [Paz](src/central/public/yonetim.js#L11) · [Fotoğraf açılamadı. JPG veya PNG seçin.](src/central/public/yonetim.js#L13) · [Fotoğraf çok büyük](src/central/public/yonetim.js#L19) · [Kullanıcılar](src/central/public/yonetim.js#L22) · [Denetim formu](src/central/public/yonetim.js#L23) · [Destek](src/central/public/yonetim.js#L23) · [Etkin](src/central/public/yonetim.js#L24) · [Hepsi (bizim çalışanımız)](src/central/public/yonetim.js#L24) · [Bölge müdürü: yalnız seçtiğim şubeleri görsün](src/central/public/yonetim.js#L25) · [Yeni kullanıcı](src/central/public/yonetim.js#L27) · [Kullanıcı adı](src/central/public/yonetim.js#L27) · […: şifre](src/central/public/yonetim.js#L27) · […: yeni şifre](src/central/public/yonetim.js#L28) · [Şifre oluştur](src/central/public/yonetim.js#L28) · [Son değişiklikler](src/central/public/yonetim.js#L31) · [Tarih](src/central/public/yonetim.js#L31) · [Kim](src/central/public/yonetim.js#L31) · [İşlem](src/central/public/yonetim.js#L31) · [Sonuç](src/central/public/yonetim.js#L31) · [Ekleme / gönderme](src/central/public/yonetim.js#L31) · [Değiştirme](src/central/public/yonetim.js#L31) · [Silme](src/central/public/yonetim.js#L31) · [Şubelere gönder](src/central/public/yonetim.js#L33) · [Başlık](src/central/public/yonetim.js#L35) · [Mesaj](src/central/public/yonetim.js#L35) · [Gönder](src/central/public/yonetim.js#L35) · [Hediye ürünün adı](src/central/public/yonetim.js#L37) · [Boşsa rastgele](src/central/public/yonetim.js#L41) · [Yüzde (%)](src/central/public/yonetim.js#L41) · [Tutar (TL)](src/central/public/yonetim.js#L41) · [Kupon gönderildi](src/central/public/yonetim.js#L42) · [Tamam](src/central/public/yonetim.js#L42) · [Fiyatları da kopyala](src/central/public/yonetim.js#L44) · [Menüyü kopyala](src/central/public/yonetim.js#L45) · [Kaynak şube](src/central/public/yonetim.js#L45) · [Yetkileri kopyala](src/central/public/yonetim.js#L47) · [Garson](src/central/public/yonetim.js#L48) · [Yeni personelde zorunlu](src/central/public/yonetim.js#L48) · [Kurye](src/central/public/yonetim.js#L48) · [Çalışıyor](src/central/public/yonetim.js#L48) · [Mutfak](src/central/public/yonetim.js#L50) · [80 mm (42 karakter)](src/central/public/yonetim.js#L50) · [80 mm (48 karakter)](src/central/public/yonetim.js#L50) · [58 mm (32 karakter)](src/central/public/yonetim.js#L50) · [İçecekler, Tatlılar](src/central/public/yonetim.js#L50) · [Genel mutfak yazıcısı](src/central/public/yonetim.js#L50) · [Hesap fişi yazıcısı](src/central/public/yonetim.js#L50) · [Her ürünü ayrı bas](src/central/public/yonetim.js#L50) · [Kullanımda](src/central/public/yonetim.js#L50) · [Değişmesin](src/central/public/yonetim.js#L52) · [Açık](src/central/public/yonetim.js#L52) · [Kapalı](src/central/public/yonetim.js#L52) · [Kasa açılmadan ödeme alınmasın](src/central/public/yonetim.js#L52) · [Masa açılırken kişi sayısı sor](src/central/public/yonetim.js#L52) · [Hazır ürünü garsona bildir](src/central/public/yonetim.js#L52) · [Fiş alt yazısı](src/central/public/yonetim.js#L53) · [İptal sebepleri (her satıra bir tane)](src/central/public/yonetim.js#L53) · [Tür](src/central/public/yonetim.js#L55) · [Şube](src/central/public/yonetim.js#L55) · [Durum](src/central/public/yonetim.js#L55) · [Denetim](src/central/public/yonetim.js#L57) · [Formu düzenle](src/central/public/yonetim.js#L60) · [Yeni denetim formu](src/central/public/yonetim.js#L60) · [Seçin](src/central/public/yonetim.js#L62) · [Evet](src/central/public/yonetim.js#L62) · [Kısmen](src/central/public/yonetim.js#L62) · [Hayır](src/central/public/yonetim.js#L62) · [Kapsam dışı](src/central/public/yonetim.js#L62) · [Not](src/central/public/yonetim.js#L62) · [… notu](src/central/public/yonetim.js#L62) · [… fotoğrafı](src/central/public/yonetim.js#L62) · [Denetleyen](src/central/public/yonetim.js#L63) · [Yanıt eksik: …](src/central/public/yonetim.js#L64) · [Denetim kaydedildi](src/central/public/yonetim.js#L66) · [… puan (…)](src/central/public/yonetim.js#L66) · [Formlar](src/central/public/yonetim.js#L69) · [… ile denetle](src/central/public/yonetim.js#L69) · [Denetle](src/central/public/yonetim.js#L69) · [… düzenle](src/central/public/yonetim.js#L69) · [Düzenle](src/central/public/yonetim.js#L69) · [Şube ziyaretlerinde doldurulacak formu ekleyin.](src/central/public/yonetim.js#L69) · [Yapılan denetimler](src/central/public/yonetim.js#L70) · [Form](src/central/public/yonetim.js#L70) · [Puan](src/central/public/yonetim.js#L70) · [Değerlendirme ve destek](src/central/public/yonetim.js#L72) · [Yanıtlandı](src/central/public/yonetim.js#L77) · [… talebini yanıtla](src/central/public/yonetim.js#L77) · [Yanıtla](src/central/public/yonetim.js#L77) · [Talep yok.](src/central/public/yonetim.js#L77) · [Müşteri puanları (30 gün)](src/central/public/yonetim.js#L78) · [Ortalama](src/central/public/yonetim.js#L78) · [Değerlendirme](src/central/public/yonetim.js#L78) · [Henüz değerlendirme yok.](src/central/public/yonetim.js#L78) · [Yorumlar](src/central/public/yonetim.js#L79) · [Yorum](src/central/public/yonetim.js#L79) · [İletişim](src/central/public/yonetim.js#L79) · [Franchise bedeli](src/central/public/yonetim.js#L81) · [KDV hariç satış](src/central/public/yonetim.js#L85) · [Bedel oranı](src/central/public/yonetim.js#L85) · [Bedel](src/central/public/yonetim.js#L85) · [Reklam oranı](src/central/public/yonetim.js#L85) · [Reklam payı](src/central/public/yonetim.js#L85) |
| [patron.js:1](src/central/patron/patron.js#L1) | [2-digit](src/central/patron/patron.js#L5) · [Nakit](src/central/patron/patron.js#L6) · [Kart](src/central/patron/patron.js#L6) · [Yemek kartı](src/central/patron/patron.js#L6) · [Online ödeme](src/central/patron/patron.js#L6) · [Veresiye](src/central/patron/patron.js#L6) · [Puan](src/central/patron/patron.js#L6) · [İptal](src/central/patron/patron.js#L7) · [İkram](src/central/patron/patron.js#L7) · [İndirim](src/central/patron/patron.js#L7) · [İade](src/central/patron/patron.js#L7) · [Fiyat değişti](src/central/patron/patron.js#L7) · [Adisyonda fiyat değişti](src/central/patron/patron.js#L7) · [İnternet bağlantısı yok](src/central/patron/patron.js#L18) · [İşlem yapılamadı](src/central/patron/patron.js#L20) · […: …. Günü aç](src/central/patron/patron.js#L39) · [Tablo olarak göster](src/central/patron/patron.js#L41) · [Görünüm](src/central/patron/patron.js#L49) · [Günlük](src/central/patron/patron.js#L49) · [Rapor](src/central/patron/patron.js#L49) · [Şube](src/central/patron/patron.js#L67) · [Gün](src/central/patron/patron.js#L68) · [… açık adisyonda](src/central/patron/patron.js#L75) · [Şubeler](src/central/patron/patron.js#L78) · [Ödeme türü](src/central/patron/patron.js#L79) · [Ödeme yok.](src/central/patron/patron.js#L79) · [Personel satışı](src/central/patron/patron.js#L79) · [Satış yok.](src/central/patron/patron.js#L79) · [En çok satanlar](src/central/patron/patron.js#L80) · [Müşteri değerlendirmeleri (30 gün)](src/central/patron/patron.js#L81) · [Yorum yok](src/central/patron/patron.js#L81) · [İptal, ikram, indirim ve iadeler](src/central/patron/patron.js#L82) · [Bu gün kayıt yok.](src/central/patron/patron.js#L82) |
| [rapor.js:1](src/central/ortak/rapor.js#L1) | [Nakit](src/central/ortak/rapor.js#L9) · [Kart](src/central/ortak/rapor.js#L9) · [Yemek kartı](src/central/ortak/rapor.js#L9) · [Online ödeme](src/central/ortak/rapor.js#L9) · [Veresiye](src/central/ortak/rapor.js#L9) · [Puan](src/central/ortak/rapor.js#L9) · [Masa](src/central/ortak/rapor.js#L10) · [Al götür](src/central/ortak/rapor.js#L10) · [Paket](src/central/ortak/rapor.js#L10) · [Kasa](src/central/ortak/rapor.js#L11) · [QR menü](src/central/ortak/rapor.js#L11) · [Web sipariş](src/central/ortak/rapor.js#L11) · [Kiosk](src/central/ortak/rapor.js#L11) · [Telefon](src/central/ortak/rapor.js#L11) · [Trendyol Go](src/central/ortak/rapor.js#L11) · [GetirYemek](src/central/ortak/rapor.js#L11) · [Yemeksepeti](src/central/ortak/rapor.js#L11) · [Pzt](src/central/ortak/rapor.js#L12) · [Sal](src/central/ortak/rapor.js#L12) · [Çar](src/central/ortak/rapor.js#L12) · [Per](src/central/ortak/rapor.js#L12) · [Cum](src/central/ortak/rapor.js#L12) · [Cmt](src/central/ortak/rapor.js#L12) · [Paz](src/central/ortak/rapor.js#L12) · [Bu dönemde kayıt yok.](src/central/ortak/rapor.js#L28) · [Önceki dönemde yok](src/central/ortak/rapor.js#L31) · [Değişmedi](src/central/ortak/rapor.js#L32) · [10 kattan fazla](src/central/ortak/rapor.js#L33) · [… adisyon](src/central/ortak/rapor.js#L43) · [Önceki dönem: …](src/central/ortak/rapor.js#L43) · [Tablo olarak göster](src/central/ortak/rapor.js#L45) · [Gün](src/central/ortak/rapor.js#L45) · [Ciro](src/central/ortak/rapor.js#L45) · [Önceki dönem](src/central/ortak/rapor.js#L45) · [Adisyon](src/central/ortak/rapor.js#L45) · [Payı %…](src/central/ortak/rapor.js#L47) · [Diğer (…)](src/central/ortak/rapor.js#L48) · [Satış yok](src/central/ortak/rapor.js#L55) · [Günde … adisyon](src/central/ortak/rapor.js#L56) · […: satış kaydı yok.](src/central/ortak/rapor.js#L63) · […: …, … adisyon](src/central/ortak/rapor.js#L64) · [Dikkat:](src/central/ortak/rapor.js#L64) · [Kopyalandı](src/central/ortak/rapor.js#L65) · [Paylaş](src/central/ortak/rapor.js#L65) · [Kopyala](src/central/ortak/rapor.js#L65) · [Yıldızlar](src/central/ortak/rapor.js#L68) · [Çok satıyor, çok kazandırıyor. Menüde öne koyun, kalitesi…](src/central/ortak/rapor.js#L68) · [Kârı düşük](src/central/ortak/rapor.js#L68) · [Çok satıyor, az kazandırıyor. Fiyatını veya porsiyon mali…](src/central/ortak/rapor.js#L68) · [Gizli kazanç](src/central/ortak/rapor.js#L68) · [Az satıyor, çok kazandırıyor. Garson önersin, menüde görü…](src/central/ortak/rapor.js#L68) · [Zayıflar](src/central/ortak/rapor.js#L68) · [Az satıyor, az kazandırıyor. Yenileyin veya menüden çıkarın.](src/central/ortak/rapor.js#L68) · [Menü kârlılık haritası](src/central/ortak/rapor.js#L70) · [İptal, ikram](src/central/ortak/rapor.js#L75) · [Müşteri](src/central/ortak/rapor.js#L75) · [Görev](src/central/ortak/rapor.js#L75) · [Şube karnesi](src/central/ortak/rapor.js#L77) · [Şube](src/central/ortak/rapor.js#L77) · [Puan nasıl hesaplanır?](src/central/ortak/rapor.js#L78) · [Müşteri: 5 yıldız 100, 1 yıldız 0. En az 3 değerlendirme …](src/central/ortak/rapor.js#L78) · [Görev: süresinde biten görevlerin oranı.](src/central/ortak/rapor.js#L78) · [Raporlar](src/central/ortak/rapor.js#L81) · [Bugün](src/central/ortak/rapor.js#L87) · [Dün](src/central/ortak/rapor.js#L87) · [7 gün](src/central/ortak/rapor.js#L87) · [30 gün](src/central/ortak/rapor.js#L87) · [Bu ay](src/central/ortak/rapor.js#L87) · [Geçen ay](src/central/ortak/rapor.js#L87) · [Başlangıç](src/central/ortak/rapor.js#L88) · [Bitiş](src/central/ortak/rapor.js#L88) · [Göster](src/central/ortak/rapor.js#L97) · [Adisyon başına](src/central/ortak/rapor.js#L100) · [Misafir](src/central/ortak/rapor.js#L100) · [İndirim](src/central/ortak/rapor.js#L100) · [İptal](src/central/ortak/rapor.js#L100) · [İkram](src/central/ortak/rapor.js#L100) · [İade](src/central/ortak/rapor.js#L100) · [Kasa farkı](src/central/ortak/rapor.js#L100) · [Haftalara göre ciro](src/central/ortak/rapor.js#L101) · [Günlere göre ciro](src/central/ortak/rapor.js#L101) · [Şubeler](src/central/ortak/rapor.js#L102) · [Pay](src/central/ortak/rapor.js#L102) · [Değişim](src/central/ortak/rapor.js#L102) · [Yoğun saatler](src/central/ortak/rapor.js#L104) · [O gün ve saatteki ortalama ciro. Vardiyayı buna göre plan…](src/central/ortak/rapor.js#L104) · [Kategoriler](src/central/ortak/rapor.js#L105) · [İndirimden önceki tutar](src/central/ortak/rapor.js#L105) · [… adet](src/central/ortak/rapor.js#L105) · [Ödeme türleri](src/central/ortak/rapor.js#L105) · [Tahsil edilen tutar, iadeler düşülmüştür](src/central/ortak/rapor.js#L105) · [Sipariş kanalları](src/central/ortak/rapor.js#L106) · [İptal ve ikram sebepleri](src/central/ortak/rapor.js#L106) · [Sebep](src/central/ortak/rapor.js#L106) · [Tür](src/central/ortak/rapor.js#L106) · [Kez](src/central/ortak/rapor.js#L106) · [Tutar](src/central/ortak/rapor.js#L106) · [Ürünler](src/central/ortak/rapor.js#L107) · [Ürün](src/central/ortak/rapor.js#L107) · [Adet](src/central/ortak/rapor.js#L107) · [Personel](src/central/ortak/rapor.js#L109) · [Girdiği siparişler, indirimden önceki tutar](src/central/ortak/rapor.js#L109) · [İndirim düşülmüş satış. Resmi beyan için mali müşaviriniz…](src/central/ortak/rapor.js#L110) · [Oran](src/central/ortak/rapor.js#L110) · [KDV dahil satış](src/central/ortak/rapor.js#L110) · [KDV hariç](src/central/ortak/rapor.js#L110) |
| [menu.js:1](src/shared/menu-page/menu.js#L1) | [… kcal](src/shared/menu-page/menu.js#L57) · [Bildirilen alerjen yok](src/shared/menu-page/menu.js#L57) · [Bağlantı kurulamadı](src/shared/menu-page/menu.js#L73) · [İşlem yapılamadı](src/shared/menu-page/menu.js#L75) · [Türkçe](src/shared/menu-page/menu.js#L93) · [English](src/shared/menu-page/menu.js#L93) · [Gizlilik ve çerezler](src/shared/menu-page/menu.js#L95) · [Şu an kapalıyız, ileri saat için sipariş verebilirsiniz. …](src/shared/menu-page/menu.js#L97) · [Şu an kapalıyız. Sipariş saatlerimiz](src/shared/menu-page/menu.js#L97) · [Şu an çevrimiçi sipariş alınamıyor.](src/shared/menu-page/menu.js#L97) · [Ürüne dokunarak sepete ekleyin.](src/shared/menu-page/menu.js#L97) · [Hayır, devam et](src/shared/menu-page/menu.js#L118) · [Devam et](src/shared/menu-page/menu.js#L120) · [Sipariş vermek için dokunun](src/shared/menu-page/menu.js#L128) · [Örn. soğansız](src/shared/menu-page/menu.js#L136) · [Choose: …](src/shared/menu-page/menu.js#L142) · [… seçin](src/shared/menu-page/menu.js#L142) · […: choose …](src/shared/menu-page/menu.js#L144) · […: … seçim yapın](src/shared/menu-page/menu.js#L144) · [Not](src/shared/menu-page/menu.js#L152) · [Sepete ekle](src/shared/menu-page/menu.js#L152) · [Vazgeç](src/shared/menu-page/menu.js#L152) · [Adrese gelsin](src/shared/menu-page/menu.js#L167) · [Gelip alacağım](src/shared/menu-page/menu.js#L167) · [Europe/Istanbul](src/shared/menu-page/menu.js#L169) · [2-digit](src/shared/menu-page/menu.js#L169) · [5xx xxx xx xx](src/shared/menu-page/menu.js#L172) · [Adres](src/shared/menu-page/menu.js#L176) · [Siparişi gönder](src/shared/menu-page/menu.js#L180) · [Ne zaman](src/shared/menu-page/menu.js#L188) · [Adınız](src/shared/menu-page/menu.js#L188) · [Telefon](src/shared/menu-page/menu.js#L188) · [Sipariş notu](src/shared/menu-page/menu.js#L188) · [Kişisel verilerin korunması](src/shared/menu-page/menu.js#L190) · [Menüye dön](src/shared/menu-page/menu.js#L191) · [Siparişiniz onaylandı, hazırlanıyor.](src/shared/menu-page/menu.js#L202) · [Rezervasyon](src/shared/menu-page/menu.js#L222) · [Tarih ve saat](src/shared/menu-page/menu.js#L222) · [Kişi sayısı](src/shared/menu-page/menu.js#L222) · [Talep gönder](src/shared/menu-page/menu.js#L222) · [Talebiniz iletildi. Restoran onaylamak için sizi arayacak.](src/shared/menu-page/menu.js#L223) · [Çok iyi](src/shared/menu-page/menu.js#L226) · [İyi](src/shared/menu-page/menu.js#L226) · [Orta](src/shared/menu-page/menu.js#L226) · [Kötü](src/shared/menu-page/menu.js#L226) · [Çok kötü](src/shared/menu-page/menu.js#L226) · [Bizi değerlendirin](src/shared/menu-page/menu.js#L227) · [Puanınız](src/shared/menu-page/menu.js#L227) · [Yorumunuz](src/shared/menu-page/menu.js#L227) · [İletişim (isteğe bağlı)](src/shared/menu-page/menu.js#L227) · [Gönder](src/shared/menu-page/menu.js#L227) · [Teşekkür ederiz.](src/shared/menu-page/menu.js#L227) · [Yenile](src/shared/menu-page/menu.js#L233) |

<!-- /otomatik -->

</details>

<a id="hata"></a>

## 2. Hata nerede?

| Belirti | İlk bakılacak yer | Sonra |
|---|---|---|
| Kasa hiç açılmıyor (Windows) | Windows hizmetlerinde ÇevikPOS çalışıyor mu? Günlükler `C:\ProgramData\CevikPOS` | `windows/baslatici.mjs` |
| “Veritabanı bağlantısı koptu” | PostgreSQL kapalı veya yeniden başlıyor | [shared/util.js:13](src/shared/util.js#L13 "export function createPool(") |
| PIN kabul edilmiyor | 5 hatalı denemede 1 dakika kilit: `user_credentials` | [local/auth.js:46](src/local/auth.js#L46 "async function verifyPin(") |
| Arka Ofis sürekli kilitleniyor | Süre: [local/auth.js:82](src/local/auth.js#L82 "OFFICE_MIN =") | [public/app.js:143](src/local/public/app.js#L143 "state.onOffice =") |
| Ekran veya düğme kayboldu, “modülü kapalı” diyor | Ayarlar > Modüller; lisansta yoksa kurucu paneli > Şubeler > Cihaz veya modül değiştir | [public/moduller.js:21](src/local/public/moduller.js#L21 "export const moduleOpen") |
| Ekran menüde görünmüyor | Rolün yetkisi (bölüm 6), stokta ayrıca lisans modülü | [public/app.js:16](src/local/public/app.js#L16 "const VIEWS = {") |
| “Bu bölüm için yetkiniz yok” (panel) | Kullanıcının bölümleri | [central/kullanici.js:10](src/central/kullanici.js#L10 "const PATHS =") |
| Ödeme alınamıyor | Kasa açık mı? `require_shift` ayarı | [local/orders.js:690](src/local/orders.js#L690 "app.post('/api/orders/:id/payments'") |
| Ödeme yazarkasada takıldı | `fiscal_jobs` tablosu, Kasa ekranındaki yazarkasa bölümü | `src/local/okc/index.js` |
| Sipariş mutfakta görünmüyor | “Mutfağa gönder” basıldı mı? `order_items.sent_at` | [local/orders.js:53](src/local/orders.js#L53 "async function sendToKitchen(") |
| Fiş çıkmıyor | Yazıcının IP adresi ve portu, “Basılamayan fişler” penceresi, `print_jobs` | [local/printing.js:124](src/local/printing.js#L124 "export async function printOnce(") |
| Satışlar merkeze gitmiyor | Sağ üstteki “kayıt sırada” sayısı, `outbox` tablosu | [local/sync.js:85](src/local/sync.js#L85 "export async function syncOnce(") |
| Web veya platform siparişi kasaya düşmüyor | Merkezde `web_orders`, kasada `incoming_orders` | [local/inbox.js:135](src/local/inbox.js#L135 "export async function pollInbox(") |
| Yemeksepeti, Getir, Trendyol hatası | Panel > Yemek platformları | `src/central/platform/index.js` |
| QR Menü sitesine menü gitmiyor | Arka Ofis > QR ve Online > QR Menü sitesi | `src/local/qrmenu/index.js` |
| Kasa toplamı tutmuyor | `cash_shifts`, `cash_movements`, `payments` | [local/cash.js:6](src/local/cash.js#L6 "const summary =") |
| Stok eksiye düştü veya düşmedi | Ürünün reçetesi, `stock_moves` | [local/stock.js:12](src/local/stock.js#L12 "export async function consumeStock(") |
| Aktivasyon kodu çalışmıyor | Kod 14 gün ve tek kullanımlık: `activations` | `src/central/aktivasyon.js` |
| Menü ve fiyat düzenleme kapandı | Lisans veya ödeme süresi geçti | [local/lisans.js:17](src/local/lisans.js#L17 "export async function licenseState(") |
| Fatura çıkmadı | Modülün başlangıç ayı: `branch_modules.bill_from` | [central/satis.js:49](src/central/satis.js#L49 "export async function issueMonthly(") |
| Güncelleme gelmiyor | Şube pilot mu, sürüm herkese açıldı mı? Kasa kapalı ve açık adisyon yok mu? | `src/local/updater.js` |
| Plesk: “NPM install gerekiyor” veya “Merkez açılamadı” | Ekrandaki neden ve `App_Data/hata.txt` | `src/plesk/server.js` |
| Plesk: önizleme açılmıyor | Merkez kurulduysa kapanır, bu normaldir | `src/plesk/onizleme.js` |
| GitHub’daki işler başlamıyor | GitHub > Settings > Billing | `.github/workflows/` |

<a id="ekranlar"></a>

## 3. Ekran haritası

### Kasa (`http://KASA-IP:3000`)

| Ekran | Görünümü | Sunucusu | Yetki | Tabloları |
|---|---|---|---|---|
| Ana Sayfa | [public/app.js:65](src/local/public/app.js#L65 "VIEWS.home = {") | `src/local/orders.js` |  | `orders` |
| Satış > Masalar | [public/orders.js:77](src/local/public/orders.js#L77 "function renderTables(") | `src/local/orders.js` |  | `dining_tables`, `orders` |
| Satış > Al Götür | [public/orders.js:70](src/local/public/orders.js#L70 "export function renderTakeaway(") | `src/local/orders.js` | `order` | `orders` |
| Satış > Paket Servis | [public/modules.js:115](src/local/public/modules.js#L115 "export const delivery = {") | `src/local/orders.js` | `order` | `orders`, `courier_jobs` |
| Satış > Mutfak | [public/orders.js:515](src/local/public/orders.js#L515 "export function renderKitchen(") | `src/local/orders.js` |  | `order_items` |
| Satış > Kasa | [public/cash.js:12](src/local/public/cash.js#L12 "export function render(") | `src/local/cash.js` | `payment` | `cash_shifts`, `cash_movements` |
| Satış > Rezervasyon | [public/modules.js:140](src/local/public/modules.js#L140 "export const reservations = {") | `src/local/extras.js` | `order` | `reservations` |
| Satış > Müşteriler | [public/modules.js:53](src/local/public/modules.js#L53 "export const customers = {") | `src/local/customers.js` | `customers` | `customers`, `customer_ledger` |
| Satış > Vardiyam | [public/personel.js:13](src/local/public/personel.js#L13 "export const staff = {") | `src/local/personel.js` | Personel yetkisi olmayanlar | `shift_plans`, `time_entries` |
| Arka Ofis > Menü | [public/admin.js:58](src/local/public/admin.js#L58 "export function renderMenu(") | `src/local/admin.js` | `menu` | `products`, `categories`, `campaigns` |
| Arka Ofis > Stok | [public/modules.js:183](src/local/public/modules.js#L183 "export const stock = {") | `src/local/stock.js` | `stock` | `ingredients`, `recipe_items`, `stock_moves` |
| Arka Ofis > Alış ve gider | [public/ofis.js:38](src/local/public/ofis.js#L38 "export const office = {") | `src/local/tedarik.js` | `finance` | `suppliers`, `purchases`, `expenses` |
| Arka Ofis > Personel | [public/personel.js:13](src/local/public/personel.js#L13 "export const staff = {") | `src/local/personel.js` | `staff` | `shift_plans`, `payslips` |
| Arka Ofis > Kasa > Gün Sonu | [public/cash.js:86](src/local/public/cash.js#L86 "export async function loadReport(") | `src/local/cash.js` | `reports` | `payments`, `orders` |
| Arka Ofis > Raporlar | [public/modules.js:286](src/local/public/modules.js#L286 "export async function loadAnalysis(") | `src/local/reports.js` | `reports` | `payments`, `orders` |
| Arka Ofis > Ayarlar; Salon; Kasa, CRM, Paket ve QR ayar sekmeleri | [public/admin.js:130](src/local/public/admin.js#L130 "export function renderSettings(") | `src/local/admin.js` | Sahip; “Salon” için `tables` | `settings`, `users`, `roles`, `printers` |
| Arka Ofis > Ayarlar > Modüller | [public/app.js:113](src/local/public/app.js#L113 "function renderModules(") | `src/local/cihaz.js`, `src/local/admin.js` | Sahip | `settings` |
| Arka Ofis > Müşteri (CRM) | [public/modules.js:53](src/local/public/modules.js#L53 "export const customers = {") | `src/local/customers.js` | `customers` | `customers` |
| Arka Ofis > Rezervasyon | [public/modules.js:140](src/local/public/modules.js#L140 "export const reservations = {") | `src/local/extras.js` | `order` | `reservations` |
| Arka Ofis > Ayarlar > Lisans | [public/lisans.js:22](src/local/public/lisans.js#L22 "export const license = {") | `src/local/lisans.js` | Sahip | `devices`, `settings` |
| Salon ekranları (`/ekran/`) | `src/local/public/ekran/ekran.js` | `src/local/ekran.js` | Giriş istemez | `orders` |
| Kiosk (`/kiosk/`) | `src/shared/menu-page/menu.js` | `src/local/extras.js` | Giriş istemez | `incoming_orders` |

### Kurucu paneli (`/kurucu/`) ve firma paneli (`/`)

İki panel aynı dosyaları kullanır; kimin neyi göreceğini [public/panel.js:181](src/central/public/panel.js#L181 "const GROUPS =") ve [central/kullanici.js:13](src/central/kullanici.js#L13 "const COMPANY_PATHS =") belirler. “Panel” sütunu ekranın hangi panelde durduğunu söyler.

| Ekran | Panel | Görünümü | Sunucusu |
|---|---|---|---|
| Takip | Kurucu | [public/kurucu.js:96](src/central/public/kurucu.js#L96 "h('h1', {}, 'Takip'") | `src/central/kurucu.js` |
| Deneme ve kurulum | Kurucu | [public/kurucu.js:83](src/central/public/kurucu.js#L83 "h('h1', {}, 'Deneme ve kurulum'") | `src/central/deneme.js` |
| Değerlendirme ve destek | Kurucu, Firma | [public/yonetim.js:76](src/central/public/yonetim.js#L76 "h('h1', {}, 'Değerlendirme ve destek'") | `src/central/yonetim.js` |
| Şubelere gönder | Kurucu, Firma | [public/yonetim.js:54](src/central/public/yonetim.js#L54 "h('h1', {}, 'Şubelere gönder'") | `src/central/yonetim.js` |
| Firmalar | Kurucu | [public/panel.js:81](src/central/public/panel.js#L81 "companies: ['Firmalar'") | `src/central/firma.js` |
| Şubeler | Kurucu | [public/panel.js:120](src/central/public/panel.js#L120 "branches: ['Şubeler'") | `src/central/app.js` |
| Lisanslar | Kurucu | [public/kurucu.js:116](src/central/public/kurucu.js#L116 "h('h1', {}, 'Lisanslar'") | `src/central/satis.js`, `src/central/kurucu.js` |
| Patronlar | Kurucu | [public/panel.js:158](src/central/public/panel.js#L158 "owners: ['Patronlar'") | `src/central/owner.js` |
| Faturalar | Kurucu | [public/kurucu.js:126](src/central/public/kurucu.js#L126 "h('h1', {}, 'Faturalar'") | `src/central/satis.js` |
| Müşteriler (CRM) | Firma | [public/crm.js:44](src/central/public/crm.js#L44 "const views = { crm:") | `src/central/crm.js` |
| Menü şablonu | Firma | [public/sablon.js:87](src/central/public/sablon.js#L87 "const views = { templates:") | `src/central/sablon.js` |
| Stok ve sevkiyat | Firma | [public/stok.js:53](src/central/public/stok.js#L53 "const views = { stock:") | `src/central/stok.js`, kasa tarafı `src/local/merkez.js` |
| Görevler | Firma | [public/gorev.js:12](src/central/public/gorev.js#L12 "const views = { tasks:") | `src/central/gorev.js`, kasa tarafı `src/local/gorev.js` |
| Sipariş sayfası | Firma | [public/siparis.js:11](src/central/public/siparis.js#L11 "const views = { orderpage:") | `src/central/siparis.js` |
| Şube seçme (`/s/…`) | Müşteri | [siparis/siparis.js:7](src/central/siparis/siparis.js#L7 "async function load()") | `src/central/siparis.js` |
| Personel | Firma | [public/personel.js:12](src/central/public/personel.js#L12 "const views = { staff:") | `src/central/personel.js`, kasa tarafı `src/local/izin.js` |
| Vardiyam (`/personel/`) | Personelin telefonu | [personel/personel.js:18](src/central/personel/personel.js#L18 "async function load()") | `src/central/personel.js` |
| Özet | Kurucu, Firma | [public/panel.js:66](src/central/public/panel.js#L66 "summary: ['Özet'") | `src/central/app.js` |
| Raporlar | Kurucu, Firma | `src/central/ortak/rapor.js` | `src/central/rapor.js` |
| Menü ve fiyat | Firma | [public/panel.js:96](src/central/public/panel.js#L96 "menu: ['Menü ve fiyat'") | `src/central/app.js` |
| Denetim | Firma (firma kullanıcısına verilmez, biz görürüz) | [public/yonetim.js:68](src/central/public/yonetim.js#L68 "h('h1', {}, 'Denetim'") | `src/central/yonetim.js` |
| Franchise bedeli | Firma | [public/yonetim.js:84](src/central/public/yonetim.js#L84 "h('h1', {}, 'Franchise bedeli'") | `src/central/yonetim.js` |
| Yemek platformları | Kurucu | [public/panel.js:129](src/central/public/panel.js#L129 "platforms: ['Yemek platformları'") | `src/central/platform/index.js` |
| Güncellemeler | Kurucu | [public/panel.js:173](src/central/public/panel.js#L173 "releases: ['Güncellemeler'") | `src/central/releases.js` |
| Kullanıcılar | Kurucu | [public/yonetim.js:29](src/central/public/yonetim.js#L29 "h('h1', {}, 'Kullanıcılar'") | `src/central/kullanici.js` |
| Patron sayfası (`/patron/`) | Patron | `src/central/patron/patron.js` | `src/central/owner.js` |
| QR menü ve web sipariş (`/m/şube`) | Misafir | `src/shared/menu-page/menu.js` | `src/central/public-api.js` |

<a id="akis"></a>

## 4. Bir siparişin yolu

1. Garson masaya dokunur, ürünü seçer: [public/orders.js:108](src/local/public/orders.js#L108 "function renderOrder(") → [local/orders.js:368](src/local/orders.js#L368 "app.post('/api/tables/:id/items'"). Adisyon ilk üründe açılır.
2. **Mutfağa gönder**: [local/orders.js:498](src/local/orders.js#L498 "app.post('/api/orders/:id/send'") → [local/orders.js:53](src/local/orders.js#L53 "async function sendToKitchen("). Mutfak fişi sıraya girer, stok düşer.
3. Mutfak **Hazır** der: [local/orders.js:794](src/local/orders.js#L794 "app.post('/api/kitchen/:id/ready'").
4. Kasiyer ödemeyi alır: [public/orders.js:402](src/local/public/orders.js#L402 "function payDialog(") → [local/orders.js:690](src/local/orders.js#L690 "app.post('/api/orders/:id/payments'"). Borç sıfırlanınca [local/orders.js:112](src/local/orders.js#L112 "export async function settle(") hesabı kapatır.
5. Her adım aynı anda `outbox` tablosuna yazılır; [local/sync.js:85](src/local/sync.js#L85 "export async function syncOnce(") merkeze gönderir, merkez [central/app.js:96](src/central/app.js#L96 "sync.post('/events'") ile kaydeder.

Dışarıdan gelen sipariş ters yönden gelir: merkez `web_orders` → [local/inbox.js:135](src/local/inbox.js#L135 "export async function pollInbox(") → kasada `incoming_orders` → [local/orders.js:276](src/local/orders.js#L276 "export const acceptIncoming").

<a id="sik"></a>

## 5. Sık yapılan değişiklikler

| Ne | Adımlar |
|---|---|
| **Yeni ayar** | 1) [local/lib.js:28](src/local/lib.js#L28 "export const DEFAULT_SETTINGS") içine başlangıç değeri. 2) [local/admin.js:189](src/local/admin.js#L189 "app.put('/api/settings'") içine denetimi. 3) [public/admin.js:130](src/local/public/admin.js#L130 "export function renderSettings(") içine alanı. 4) `scripts/rehber.js` içinde `SETTINGS` açıklaması. |
| **Yeni ekran** | 1) Görünüm dosyası `src/local/public/` altında. 2) [public/app.js:16](src/local/public/app.js#L16 "const VIEWS = {"). 3) [public/app.js:41](src/local/public/app.js#L41 "const SALES =") veya [public/moduller.js:3](src/local/public/moduller.js#L3 "export const MODULES"). 4) [public/app.js:55](src/local/public/app.js#L55 "const LOOK ="). |
| **Yeni tablo veya sütun** | Yayınlanmış migration dosyası değiştirilmez. Kasada `018_ad.sql`, merkezde `016_ad.sql` ile başlayan yeni dosya açın; `test/pos.test.js` içindeki dosya sayısını ve `scripts/rehber.js` içinde `TABLES` açıklamasını güncelleyin. |
| **Yeni yetki** | [local/auth.js:16](src/local/auth.js#L16 "export const PERMISSIONS"), Arka Ofis yetkisiyse [local/auth.js:82](src/local/auth.js#L82 "OFFICE_KEYS ="). |
| **Yeni modül** | [public/moduller.js:3](src/local/public/moduller.js#L3 "export const MODULES") listesine satır, ekranı [public/app.js:16](src/local/public/app.js#L16 "const VIEWS ="), kilidi [local/cihaz.js:44](src/local/cihaz.js#L44 "const LOCKS ="). Ayrı satılacaksa merkezde yeni migration ile `price_items`. |
| **Yeni panel adresi** | Ucu yazın, ilk parçasını [central/kullanici.js:10](src/central/kullanici.js#L10 "const PATHS =") içine ekleyin; firma da görecekse [central/kullanici.js:13](src/central/kullanici.js#L13 "const COMPANY_PATHS ="). |
| **Yeni yemek platformu** | `src/central/platform/` altına sürücü, [platform/index.js:10](src/central/platform/index.js#L10 "ADAPTERS") listesine kayıt, [public/modules.js:16](src/local/public/modules.js#L16 "export const SOURCES") içine adı. |
| **Yeni sürüm** | `package.json` sürümü → `npm test` → bölüm 15. |
| **Her değişiklikten sonra** | `npm run rehber` → `npm test` → [Son değişiklikler](#degisiklikler) tablosuna bir satır. |

<a id="yetkiler"></a>

## 6. Yetkiler

Roller **Arka Ofis > Personel > Personel ve yetki** ekranından düzenlenir. Sahip her şeyi yapar.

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

Hepsi kasadaki `settings` tablosundadır; Arka Ofis’te kendi modülünün ekranından değişir.

<!-- otomatik:ayarlar -->

| Anahtar | Ayarlar içindeki yeri | Ne yapar | Başlangıç değeri | Yeri |
|---|---|---|---|---|
| `restaurant_name` | Ayarlar > Genel | Restoran adı | Restoran | [lib.js:29](src/local/lib.js#L29) |
| `receipt_footer` | Ayarlar > Genel | Fişin alt yazısı | Teşekkür ederiz | [lib.js:30](src/local/lib.js#L30) |
| `auto_lock_minutes` | Ayarlar > Genel | Kaç dakika dokunulmazsa PIN istesin | 5 | [lib.js:31](src/local/lib.js#L31) |
| `staff_meal` | Ayarlar > Servis | Personelin günlük yemek hakkı | 0 | [lib.js:32](src/local/lib.js#L32) |
| `exempt_sales` | Ayarlar > Servis | KDV istisnalı (diplomatik) satış açık | kapalı | [lib.js:33](src/local/lib.js#L33) |
| `office_lock` | Ayarlar > Genel | Arka ofise girerken PIN sorulsun | açık | [lib.js:34](src/local/lib.js#L34) |
| `require_shift` | Ayarlar > Genel | Kasa açılmadan ödeme alınmasın | açık | [lib.js:35](src/local/lib.js#L35) |
| `void_reasons` | Ayarlar > Genel | İptal sebepleri | liste | [lib.js:36](src/local/lib.js#L36) |
| `kitchen_printer_id` | Ayarlar > Genel | Genel mutfak yazıcısı | boş | [lib.js:37](src/local/lib.js#L37) |
| `receipt_printer_id` | Ayarlar > Genel | Hesap fişi yazıcısı | boş | [lib.js:38](src/local/lib.js#L38) |
| `drawer_printer_id` | Ayarlar > Genel | Para çekmecesinin bağlı olduğu yazıcı | boş | [lib.js:39](src/local/lib.js#L39) |
| `loyalty_percent` | Müşteri (CRM) > Sadakat | Kazanılan puan oranı | 0 | [lib.js:40](src/local/lib.js#L40) |
| `meal_cards` | Ayarlar > Genel | Yemek kartları | liste | [lib.js:41](src/local/lib.js#L41) |
| `backup_dir2` | Ayarlar > Genel | İkinci yedek klasörü | boş | [lib.js:42](src/local/lib.js#L42) |
| `fiscal_tracking` | Ayarlar > Genel | Fişi kesilmeyen adisyonlar gösterilsin | açık | [lib.js:43](src/local/lib.js#L43) |
| `caller_device` | Paket Servis > Arayan numara | Arayan numara cihazı | boş | [lib.js:44](src/local/lib.js#L44) |
| `fiscal_device` | Kasa > Yazarkasa ve e-Fatura | Yazarkasa türü | boş | [lib.js:45](src/local/lib.js#L45) |
| `fiscal_sections` | Kasa > Yazarkasa ve e-Fatura | KDV oranına göre kısım no | boş | [lib.js:46](src/local/lib.js#L46) |
| `invoice_limit` | Kasa > Yazarkasa ve e-Fatura | Fiş yerine fatura kesilecek tutar | 1200000 | [lib.js:47](src/local/lib.js#L47) |
| `account_codes` | Raporlar > Hesap kodları | Yevmiye fişindeki hesap kodları | liste | [lib.js:48](src/local/lib.js#L48) |
| `privacy_text` | Ayarlar > Genel | KVKK aydınlatma metni | boş | [lib.js:49](src/local/lib.js#L49) |
| `central_manage` | Ayarlar > Genel | Merkez personel ve ayar gönderebilsin | kapalı | [lib.js:50](src/local/lib.js#L50) |
| `crm_central` | Ayarlar > Genel | Müşteri kartları merkezle ve diğer şubelerle ortak | açık | [lib.js:51](src/local/lib.js#L51) |
| `modules_off` | Ayarlar > Modüller | Sahibin kapattığı modüller | boş | [lib.js:52](src/local/lib.js#L52) |
| `kiosk_enabled` | QR ve Online | Kiosk ekranı açık | kapalı | [lib.js:53](src/local/lib.js#L53) |
| `qr_ordering` | QR ve Online | Masadaki karekoddan sipariş | kapalı | [lib.js:54](src/local/lib.js#L54) |
| `web_ordering` | QR ve Online | Web menüden sipariş | kapalı | [lib.js:55](src/local/lib.js#L55) |
| `web_schedule` | QR ve Online | Web siparişinde ileri saat seçilsin | kapalı | [lib.js:56](src/local/lib.js#L56) |
| `schedule_lead_minutes` | QR ve Online | İleri saatli sipariş kaç dakika önce mutfağa düşsün | 30 | [lib.js:56](src/local/lib.js#L56) |
| `counter_start` | Ayarlar > Genel > Servis | Satış boş al götür adisyonuyla başlar | kapalı | [lib.js:57](src/local/lib.js#L57) |
| `suggest_category_ids` | QR ve Online > Kiosk ve öneri | “Yanına ister misiniz?” önerilerinin kategorileri | boş | [lib.js:58](src/local/lib.js#L58) |
| `display_menus` | Ayarlar > Genel > Menü ekranı takvimi | Salondaki menü ekranında saate göre görünen kategoriler | boş | [lib.js:59](src/local/lib.js#L59) |
| `quick_pay` | Ayarlar > Genel > Servis | Adisyonda tek dokunuşla Nakit/Kart | kapalı | [lib.js:60](src/local/lib.js#L60) |
| `quick_notes` | Ayarlar > Genel > Servis | Hazır ürün notları | liste | [lib.js:61](src/local/lib.js#L61) |
| `ask_guests` | Ayarlar > Genel > Servis | Masa açılırken kişi sayısı sor | kapalı | [lib.js:62](src/local/lib.js#L62) |
| `serve_tracking` | Ayarlar > Genel > Servis | Hazır ürünü garsona bildir | kapalı | [lib.js:63](src/local/lib.js#L63) |
| `display_enabled` | Ayarlar > Genel > Servis | Salon ekranları açık | kapalı | [lib.js:64](src/local/lib.js#L64) |
| `online_reservations` | QR ve Online | Web’den rezervasyon talebi | kapalı | [lib.js:65](src/local/lib.js#L65) |
| `receipt_survey` | Ayarlar > Genel > Servis | Fişe değerlendirme karekodu | kapalı | [lib.js:66](src/local/lib.js#L66) |
| `cancel_printer_id` | Ayarlar > Genel > Servis | İptal fişinin yazıcısı | boş | [lib.js:67](src/local/lib.js#L67) |
| `auto_delivered_minutes` | Ayarlar > Genel > Servis | Paket kendiliğinden teslim sayılsın | 0 | [lib.js:68](src/local/lib.js#L68) |
| `scale_prefix` | Ayarlar > Genel > Servis | Terazi barkodunun ön eki | 27 | [lib.js:69](src/local/lib.js#L69) |
| `currencies` | Ayarlar > Genel > Servis | Döviz kurları | boş | [lib.js:70](src/local/lib.js#L70) |
| `loyalty_tiers` | Müşteri (CRM) > Sadakat | Müşteri seviyeleri | boş | [lib.js:71](src/local/lib.js#L71) |
| `stamp_every` | Müşteri (CRM) > Sadakat | Damga kartı: kaç üründe bir ikram | 0 | [lib.js:72](src/local/lib.js#L72) |
| `stamp_category_id` | Müşteri (CRM) > Sadakat | Damganın geçtiği kategori | boş | [lib.js:72](src/local/lib.js#L72) |

<!-- /otomatik -->

<a id="tablolar"></a>

## 8. Veritabanı tabloları

“Kurulduğu yer” tablonun bütün sütunlarını gösterir; “Sonradan eklenen” sonraki değişikliklerin dosya numarasıdır.

<details>
<summary><b>Kasa tabloları</b></summary>

<!-- otomatik:tablolar-kasa -->

| Tablo | Ne tutar | Kurulduğu yer | Sonradan eklenen |
|---|---|---|---|
| `activity_log` | İşlem günlüğü: her değişiklik, 400 gün (yalnız şubede) | [031_islem_gunlugu.sql:2](src/local/migrations/031_islem_gunlugu.sql#L2) |  |
| `assets` | Demirbaş ve zimmet | [011_satis_arkaofis.sql:101](src/local/migrations/011_satis_arkaofis.sql#L101) |  |
| `audit_log` | İşlem kaydı: kim, ne zaman, ne yaptı | [002_personel_kasa_yazici.sql:30](src/local/migrations/002_personel_kasa_yazici.sql#L30) |  |
| `balance_links` | Müşteriye gönderilen bakiye bağlantıları | [012_depo_bordro.sql:38](src/local/migrations/012_depo_bordro.sql#L38) |  |
| `bank_accounts` | Banka hesapları | [030_banka_cek.sql:2](src/local/migrations/030_banka_cek.sql#L2) |  |
| `bank_moves` | Banka hareketleri | [030_banka_cek.sql:6](src/local/migrations/030_banka_cek.sql#L6) |  |
| `bill_prints` | Hesap yazdırma kayıtları | [014_fiyat_plani.sql:12](src/local/migrations/014_fiyat_plani.sql#L12) |  |
| `campaigns` | Kampanyalar: yüzde indirim, 3 al 2 öde, hediye ürün | [003_moduller.sql:51](src/local/migrations/003_moduller.sql#L51) | [023](src/local/migrations/023_kampanya.sql#L3) |
| `cash_movements` | Kasaya giren ve çıkan para | [002_personel_kasa_yazici.sql:79](src/local/migrations/002_personel_kasa_yazici.sql#L79) |  |
| `cash_shifts` | Kasa açılış ve kapanışları | [002_personel_kasa_yazici.sql:70](src/local/migrations/002_personel_kasa_yazici.sql#L70) | [019](src/local/migrations/019_cekmece_besin.sql#L2) |
| `categories` | Menü kategorileri | [001_ilk_surum.sql:3](src/local/migrations/001_ilk_surum.sql#L3) | [002](src/local/migrations/002_personel_kasa_yazici.sql#L90), [004](src/local/migrations/004_menu_dili.sql#L1), [011](src/local/migrations/011_satis_arkaofis.sql#L9), [012](src/local/migrations/012_depo_bordro.sql#L11) |
| `checklist_photos` | Kontrol fotoğrafları | [012_depo_bordro.sql:32](src/local/migrations/012_depo_bordro.sql#L32) |  |
| `checklist_runs` | Doldurulan listeler | [011_satis_arkaofis.sql:109](src/local/migrations/011_satis_arkaofis.sql#L109) |  |
| `checklists` | Kontrol listeleri | [011_satis_arkaofis.sql:105](src/local/migrations/011_satis_arkaofis.sql#L105) | [022](src/local/migrations/022_gorevler.sql#L8) |
| `cheques` | Çek ve senetler | [030_banka_cek.sql:14](src/local/migrations/030_banka_cek.sql#L14) |  |
| `clock_keys` | Karekodla mesainin imza anahtarı | [025_mesai_kodu.sql:2](src/local/migrations/025_mesai_kodu.sql#L2) |  |
| `courier_jobs` | Kurye firması çağrıları | [009_efatura_kurye.sql:22](src/local/migrations/009_efatura_kurye.sql#L22) |  |
| `customer_addresses` | Müşteri adresleri | [003_moduller.sql:8](src/local/migrations/003_moduller.sql#L8) |  |
| `customer_changes` | Merkeze gönderilmeyi bekleyen müşteri değişiklikleri | [018_crm.sql:7](src/local/migrations/018_crm.sql#L7) |  |
| `customer_ledger` | Veresiye, kapora ve kart bakiyesi hareketleri | [003_moduller.sql:14](src/local/migrations/003_moduller.sql#L14) |  |
| `customer_pool` | Müşterinin öbür şubelerdeki puanı ve veresiyesi (ortak hesap açıksa) | [021_ortak_hesap.sql:2](src/local/migrations/021_ortak_hesap.sql#L2) |  |
| `customer_pool_seen` | Öbür şubelerin hesabı en son ne zaman alındı | [021_ortak_hesap.sql:7](src/local/migrations/021_ortak_hesap.sql#L7) |  |
| `customer_sync` | Müşterinin merkezdeki karşılığı ve son eşitlenen hali | [018_crm.sql:2](src/local/migrations/018_crm.sql#L2) |  |
| `customers` | Müşteriler | [003_moduller.sql:2](src/local/migrations/003_moduller.sql#L2) | [011](src/local/migrations/011_satis_arkaofis.sql#L31) |
| `depot_moves` | Depolar arası taşıma | [012_depo_bordro.sql:13](src/local/migrations/012_depo_bordro.sql#L13) |  |
| `depot_stock` | Depo bazında miktar | [012_depo_bordro.sql:6](src/local/migrations/012_depo_bordro.sql#L6) |  |
| `depots` | Depolar | [012_depo_bordro.sql:2](src/local/migrations/012_depo_bordro.sql#L2) |  |
| `devices` | Giriş yapılan cihazlar ve türleri | [015_cihazlar.sql:2](src/local/migrations/015_cihazlar.sql#L2) | [016](src/local/migrations/016_cihaz_turu.sql#L2) |
| `dining_tables` | Masalar ve alanlar (Salon, Bahçe) | [001_ilk_surum.sql:18](src/local/migrations/001_ilk_surum.sql#L18) | [002](src/local/migrations/002_personel_kasa_yazici.sql#L92) |
| `ebills` | e-Adisyon | [011_satis_arkaofis.sql:124](src/local/migrations/011_satis_arkaofis.sql#L124) |  |
| `expenses` | Giderler | [011_satis_arkaofis.sql:58](src/local/migrations/011_satis_arkaofis.sql#L58) |  |
| `fiscal_jobs` | Yazarkasaya giden işlemler | [007_yazarkasa.sql:3](src/local/migrations/007_yazarkasa.sql#L3) | [019](src/local/migrations/019_cekmece_besin.sql#L7) |
| `incoming_orders` | QR, web, kiosk ve platformdan gelen siparişler | [003_moduller.sql:72](src/local/migrations/003_moduller.sql#L72) | [008](src/local/migrations/008_platform.sql#L2), [010](src/local/migrations/010_eksik_urun.sql#L2), [024](src/local/migrations/024_ileri_siparis.sql#L3) |
| `ingredient_recipes` | Yarı mamul reçeteleri | [011_satis_arkaofis.sql:69](src/local/migrations/011_satis_arkaofis.sql#L69) |  |
| `ingredients` | Stok malzemeleri | [003_moduller.sql:29](src/local/migrations/003_moduller.sql#L29) | [011](src/local/migrations/011_satis_arkaofis.sql#L67), [012](src/local/migrations/012_depo_bordro.sql#L18) |
| `integrations` | Dış servis anahtarları | [009_efatura_kurye.sql:2](src/local/migrations/009_efatura_kurye.sql#L2) |  |
| `invoices` | e-Fatura ve e-Arşiv | [009_efatura_kurye.sql:5](src/local/migrations/009_efatura_kurye.sql#L5) |  |
| `leave_requests` | İzin istekleri | [020_izin_telefon.sql:2](src/local/migrations/020_izin_telefon.sql#L2) |  |
| `messages` | Merkezden gelen duyurular ve çağrılar | [011_satis_arkaofis.sql:116](src/local/migrations/011_satis_arkaofis.sql#L116) |  |
| `order_items` | Adisyondaki ürünler ve mutfak durumu | [001_ilk_surum.sql:39](src/local/migrations/001_ilk_surum.sql#L39) | [002](src/local/migrations/002_personel_kasa_yazici.sql#L107), [003](src/local/migrations/003_moduller.sql#L88), [010](src/local/migrations/010_eksik_urun.sql#L4), [011](src/local/migrations/011_satis_arkaofis.sql#L10), [023](src/local/migrations/023_kampanya.sql#L7) |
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
| `products` | Ürünler: fiyat, KDV, seçenekler, tükendi | [001_ilk_surum.sql:9](src/local/migrations/001_ilk_surum.sql#L9) | [002](src/local/migrations/002_personel_kasa_yazici.sql#L91), [003](src/local/migrations/003_moduller.sql#L84), [004](src/local/migrations/004_menu_dili.sql#L2), [011](src/local/migrations/011_satis_arkaofis.sql#L2), [019](src/local/migrations/019_cekmece_besin.sql#L4), [026](src/local/migrations/026_paket_kdv.sql#L2) |
| `purchase_offers` | Tedarikçi teklifleri | [027_satinalma.sql:9](src/local/migrations/027_satinalma.sql#L9) |  |
| `purchase_orders` | Satın alma istekleri ve onay | [027_satinalma.sql:2](src/local/migrations/027_satinalma.sql#L2) |  |
| `purchases` | Alış faturaları | [011_satis_arkaofis.sql:44](src/local/migrations/011_satis_arkaofis.sql#L44) |  |
| `recipe_items` | Ürün reçeteleri | [003_moduller.sql:36](src/local/migrations/003_moduller.sql#L36) |  |
| `reservations` | Rezervasyonlar, bekleme listesi, etkinlik | [003_moduller.sql:57](src/local/migrations/003_moduller.sql#L57) | [005](src/local/migrations/005_mali_etkinlik.sql#L4), [011](src/local/migrations/011_satis_arkaofis.sql#L32) |
| `roles` | Roller, yetkiler ve indirim sınırı | [002_personel_kasa_yazici.sql:2](src/local/migrations/002_personel_kasa_yazici.sql#L2) |  |
| `sessions` | Açık oturumlar ve arka ofis kilidi | [002_personel_kasa_yazici.sql:23](src/local/migrations/002_personel_kasa_yazici.sql#L23) | [015](src/local/migrations/015_cihazlar.sql#L6), [017](src/local/migrations/017_arka_ofis.sql#L2) |
| `settings` | Ayarlar (bölüm 7) | [002_personel_kasa_yazici.sql:28](src/local/migrations/002_personel_kasa_yazici.sql#L28) |  |
| `shift_plans` | Vardiya planı | [011_satis_arkaofis.sql:96](src/local/migrations/011_satis_arkaofis.sql#L96) |  |
| `staff_links` | Personelin telefon sayfası anahtarı (özet) | [020_izin_telefon.sql:8](src/local/migrations/020_izin_telefon.sql#L8) |  |
| `staff_meals` | Personel yemeği: hangi adisyon kimin hakkından | [028_personel_yemegi.sql:2](src/local/migrations/028_personel_yemegi.sql#L2) |  |
| `staff_payments` | Avans ve ödemeler | [011_satis_arkaofis.sql:90](src/local/migrations/011_satis_arkaofis.sql#L90) | [028](src/local/migrations/028_personel_yemegi.sql#L6) |
| `staff_terms` | Personel çalışma şartları | [011_satis_arkaofis.sql:86](src/local/migrations/011_satis_arkaofis.sql#L86) | [028](src/local/migrations/028_personel_yemegi.sql#L5) |
| `stock_counts` | Sayım kayıtları: kayıtta görünen ve sayılan | [027_satinalma.sql:14](src/local/migrations/027_satinalma.sql#L14) |  |
| `stock_moves` | Stok hareketleri | [003_moduller.sql:40](src/local/migrations/003_moduller.sql#L40) | [011](src/local/migrations/011_satis_arkaofis.sql#L73), [012](src/local/migrations/012_depo_bordro.sql#L12) |
| `supplier_ledger` | Tedarikçi borç hareketleri | [011_satis_arkaofis.sql:51](src/local/migrations/011_satis_arkaofis.sql#L51) |  |
| `suppliers` | Tedarikçiler | [011_satis_arkaofis.sql:38](src/local/migrations/011_satis_arkaofis.sql#L38) |  |
| `support_requests` | Destek talepleri | [011_satis_arkaofis.sql:119](src/local/migrations/011_satis_arkaofis.sql#L119) |  |
| `sync_state` | Merkez aktarımının kaldığı yer | [001_ilk_surum.sql:80](src/local/migrations/001_ilk_surum.sql#L80) |  |
| `tasks` | Merkezin veya müdürün verdiği görevler | [022_gorevler.sql:2](src/local/migrations/022_gorevler.sql#L2) |  |
| `tax_exempt` | KDV istisnalı adisyonlar ve eski fiyatları | [029_kdv_istisnasi.sql:2](src/local/migrations/029_kdv_istisnasi.sql#L2) |  |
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
| `branch_modules` | Şubenin aylık modülleri | [014_satis.sql:9](src/central/migrations/014_satis.sql#L9) | [016](src/central/migrations/016_moduller.sql#L6) |
| `branch_notes` | Şubeye yazılan iç notlar | [013_kurucu.sql:4](src/central/migrations/013_kurucu.sql#L4) |  |
| `card_balances` | Müşterinin bakiye sayfası için özet | [010_panel_kullanici.sql:10](src/central/migrations/010_panel_kullanici.sql#L10) |  |
| `cash_movements` | Kasa hareketleri | [002_personel_kasa.sql:36](src/central/migrations/002_personel_kasa.sql#L36) |  |
| `cash_shifts` | Kasa açılış ve kapanışları | [002_personel_kasa.sql:29](src/central/migrations/002_personel_kasa.sql#L29) | [018](src/central/migrations/018_urun_besin.sql#L2) |
| `categories` | Şubelerden gelen kategoriler | [001_ilk_surum.sql:12](src/central/migrations/001_ilk_surum.sql#L12) | [004](src/central/migrations/004_menu_dili.sql#L1) |
| `central_settings` | Merkez ayarları | [003_siparis_guncelleme.sql:41](src/central/migrations/003_siparis_guncelleme.sql#L41) |  |
| `commands` | Şubeye gönderilen komutlar (fiyat, duyuru, ayar) | [003_siparis_guncelleme.sql:29](src/central/migrations/003_siparis_guncelleme.sql#L29) |  |
| `companies` | Firmalar (müşteriler) | [012_firma.sql:2](src/central/migrations/012_firma.sql#L2) | [020](src/central/migrations/020_sevkiyat.sql#L2), [022](src/central/migrations/022_ortak_hesap.sql#L2), [023](src/central/migrations/023_siparis_sayfasi.sql#L2), [024](src/central/migrations/024_gorevler.sql#L7) |
| `customer_branches` | Müşterinin şubedeki numarası, veresiye ve puan özeti | [017_crm.sql:13](src/central/migrations/017_crm.sql#L13) |  |
| `customers` | Restoranların müşterileri (CRM), firmada ortak | [017_crm.sql:3](src/central/migrations/017_crm.sql#L3) |  |
| `dining_tables` | Şubelerden gelen masalar | [001_ilk_surum.sql:22](src/central/migrations/001_ilk_surum.sql#L22) | [002](src/central/migrations/002_personel_kasa.sql#L4) |
| `feedback` | Müşteri değerlendirmeleri | [009_sube_yonetimi.sql:6](src/central/migrations/009_sube_yonetimi.sql#L6) |  |
| `ingredients` | Stok durumu | [003_siparis_guncelleme.sql:13](src/central/migrations/003_siparis_guncelleme.sql#L13) |  |
| `installers` | Windows kurulum dosyaları | [015_kurulum.sql:2](src/central/migrations/015_kurulum.sql#L2) | [015](src/central/migrations/015_kurulum.sql#L3) |
| `invoices` | Lisans ve modül faturaları | [014_satis.sql:10](src/central/migrations/014_satis.sql#L10) |  |
| `leave_requests` | İzin istekleri | [021_personel.sql:5](src/central/migrations/021_personel.sql#L5) |  |
| `license_plans` | Eski lisans paketleri | [013_kurucu.sql:9](src/central/migrations/013_kurucu.sql#L9) |  |
| `menu_templates` | Menü şablonları: firmanın ana menüsü ve reçeteleri | [019_sablon.sql:2](src/central/migrations/019_sablon.sql#L2) |  |
| `order_items` | Adisyon ürünleri | [001_ilk_surum.sql:34](src/central/migrations/001_ilk_surum.sql#L34) | [002](src/central/migrations/002_personel_kasa.sql#L9), [003](src/central/migrations/003_siparis_guncelleme.sql#L11), [009](src/central/migrations/009_sube_yonetimi.sql#L2) |
| `orders` | Şubelerden gelen adisyonlar | [001_ilk_surum.sql:27](src/central/migrations/001_ilk_surum.sql#L27) | [002](src/central/migrations/002_personel_kasa.sql#L5), [003](src/central/migrations/003_siparis_guncelleme.sql#L12), [009](src/central/migrations/009_sube_yonetimi.sql#L3), [017](src/central/migrations/017_crm.sql#L19) |
| `owner_companies` | Patronun firmaları | [012_firma.sql:12](src/central/migrations/012_firma.sql#L12) |  |
| `owner_restaurants` | Patronun şubeleri | [005_patron_abonelik.sql:7](src/central/migrations/005_patron_abonelik.sql#L7) |  |
| `owner_sessions` | Patron oturumları | [005_patron_abonelik.sql:8](src/central/migrations/005_patron_abonelik.sql#L8) |  |
| `owners` | Patron hesapları | [005_patron_abonelik.sql:6](src/central/migrations/005_patron_abonelik.sql#L6) |  |
| `panel_log` | Panelde kim ne değiştirdi | [010_panel_kullanici.sql:5](src/central/migrations/010_panel_kullanici.sql#L5) |  |
| `panel_sessions` | Panel oturumları | [013_kurucu.sql:7](src/central/migrations/013_kurucu.sql#L7) |  |
| `panel_users` | Panel kullanıcıları | [010_panel_kullanici.sql:1](src/central/migrations/010_panel_kullanici.sql#L1) | [012](src/central/migrations/012_firma.sql#L16), [026](src/central/migrations/026_bolge_muduru.sql#L2) |
| `payments` | Ödemeler | [001_ilk_surum.sql:42](src/central/migrations/001_ilk_surum.sql#L42) | [002](src/central/migrations/002_personel_kasa.sql#L10), [003](src/central/migrations/003_siparis_guncelleme.sql#L10) |
| `platform_links` | Yemek platformu bağlantıları (anahtarlar şifreli) | [006_platform.sql:2](src/central/migrations/006_platform.sql#L2) | [007](src/central/migrations/007_platform_kimlik.sql#L2) |
| `platform_products` | Platformdaki ürün eşleşmeleri | [006_platform.sql:10](src/central/migrations/006_platform.sql#L10) |  |
| `price_items` | Fiyat listesi | [014_satis.sql:2](src/central/migrations/014_satis.sql#L2) | [016](src/central/migrations/016_moduller.sql#L2) |
| `product_images` | Ürün fotoğrafları | [005_patron_abonelik.sql:1](src/central/migrations/005_patron_abonelik.sql#L1) |  |
| `products` | Şubelerden gelen ürünler | [001_ilk_surum.sql:17](src/central/migrations/001_ilk_surum.sql#L17) | [002](src/central/migrations/002_personel_kasa.sql#L3), [003](src/central/migrations/003_siparis_guncelleme.sql#L8), [004](src/central/migrations/004_menu_dili.sql#L2), [009](src/central/migrations/009_sube_yonetimi.sql#L1), [018](src/central/migrations/018_urun_besin.sql#L1), [025](src/central/migrations/025_paket_kdv.sql#L1) |
| `releases` | Şubelere gönderilen sürümler | [003_siparis_guncelleme.sql:36](src/central/migrations/003_siparis_guncelleme.sql#L36) |  |
| `restaurants` | Şubeler: anahtar, lisans, son bağlantı | [001_ilk_surum.sql:2](src/central/migrations/001_ilk_surum.sql#L2) | [002](src/central/migrations/002_personel_kasa.sql#L2), [003](src/central/migrations/003_siparis_guncelleme.sql#L6), [005](src/central/migrations/005_patron_abonelik.sql#L2), [009](src/central/migrations/009_sube_yonetimi.sql#L28), [012](src/central/migrations/012_firma.sql#L9), [013](src/central/migrations/013_kurucu.sql#L12), [014](src/central/migrations/014_satis.sql#L8), [019](src/central/migrations/019_sablon.sql#L7), [023](src/central/migrations/023_siparis_sayfasi.sql#L4) |
| `roles` | Şube rolleri | [002_personel_kasa.sql:12](src/central/migrations/002_personel_kasa.sql#L12) |  |
| `staff_links` | Personelin telefon sayfası anahtarları (özet) | [021_personel.sql:3](src/central/migrations/021_personel.sql#L3) |  |
| `staff_snapshots` | Şubelerin vardiya ve mesai özeti | [021_personel.sql:2](src/central/migrations/021_personel.sql#L2) |  |
| `stock_items` | Firmanın ortak malzeme listesi | [020_sevkiyat.sql:11](src/central/migrations/020_sevkiyat.sql#L11) |  |
| `subscription_payments` | Abonelik ödemeleri | [005_patron_abonelik.sql:3](src/central/migrations/005_patron_abonelik.sql#L3) |  |
| `supply_orders` | Şubeler arası istek ve sevkiyatların merkezdeki izi | [020_sevkiyat.sql:3](src/central/migrations/020_sevkiyat.sql#L3) |  |
| `tasks` | Merkezin şubelere verdiği görevler ve sonucu | [024_gorevler.sql:1](src/central/migrations/024_gorevler.sql#L1) |  |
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
| `GET /api/admin` | Sahip | [admin.js:120](src/local/admin.js#L120) |
| `GET /api/assets` | Personel, vardiya ve hakediş | [personel.js:113](src/local/personel.js#L113) |
| `POST /api/assets` | Personel, vardiya ve hakediş | [personel.js:114](src/local/personel.js#L114) |
| `PUT /api/assets/:id` | Personel, vardiya ve hakediş | [personel.js:115](src/local/personel.js#L115) |
| `GET /api/bank` | Tedarikçi, alış ve gider | [banka.js:21](src/local/banka.js#L21) |
| `POST /api/bank/accounts` | Tedarikçi, alış ve gider | [banka.js:50](src/local/banka.js#L50) |
| `POST /api/bank/moves` | Tedarikçi, alış ve gider | [banka.js:53](src/local/banka.js#L53) |
| `DELETE /api/bank/moves/:id` | Tedarikçi, alış ve gider | [banka.js:69](src/local/banka.js#L69) |
| `GET /api/caller` |  | [extras.js:41](src/local/extras.js#L41) |
| `GET /api/caller-device` | Sahip | [index.js:58](src/local/arayan/index.js#L58) |
| `GET /api/campaigns` | Menü ve fiyat değiştirme | [extras.js:111](src/local/extras.js#L111) |
| `POST /api/campaigns` | Menü ve fiyat değiştirme | [extras.js:113](src/local/extras.js#L113) |
| `PUT /api/campaigns/:id` | Menü ve fiyat değiştirme | [extras.js:115](src/local/extras.js#L115) |
| `POST /api/cards` | Ödeme alma | [sadakat.js:64](src/local/sadakat.js#L64) |
| `POST /api/cards/import` | Sahip | [sadakat.js:79](src/local/sadakat.js#L79) |
| `GET /api/cash` | Ödeme alma | [cash.js:22](src/local/cash.js#L22) |
| `GET /api/cash/checklist` | Ödeme alma | [cash.js:33](src/local/cash.js#L33) |
| `POST /api/cash/close` |  | [cash.js:73](src/local/cash.js#L73) |
| `POST /api/cash/drawer` |  | [cash.js:40](src/local/cash.js#L40) |
| `POST /api/cash/movements` |  | [cash.js:60](src/local/cash.js#L60) |
| `POST /api/cash/open` |  | [cash.js:49](src/local/cash.js#L49) |
| `POST /api/categories` | Menü ve fiyat değiştirme | [admin.js:47](src/local/admin.js#L47) |
| `PUT /api/categories/:id` | Menü ve fiyat değiştirme | [admin.js:52](src/local/admin.js#L52) |
| `GET /api/checklist-photos/:id` |  | [personel.js:173](src/local/personel.js#L173) |
| `POST /api/checklist-runs/:id/photos` |  | [personel.js:163](src/local/personel.js#L163) |
| `GET /api/checklists` |  | [personel.js:132](src/local/personel.js#L132) |
| `POST /api/checklists` | Personel, vardiya ve hakediş | [personel.js:138](src/local/personel.js#L138) |
| `PUT /api/checklists/:id` | Personel, vardiya ve hakediş | [personel.js:139](src/local/personel.js#L139) |
| `POST /api/checklists/:id/runs` |  | [personel.js:145](src/local/personel.js#L145) |
| `POST /api/cheques` | Tedarikçi, alış ve gider | [banka.js:83](src/local/banka.js#L83) |
| `POST /api/cheques/:id/:action` | Tedarikçi, alış ve gider | [banka.js:100](src/local/banka.js#L100) |
| `POST /api/clock` |  | [extras.js:161](src/local/extras.js#L161) |
| `GET /api/clock-code` |  | [mesai.js:17](src/local/mesai.js#L17) |
| `GET /api/courier` | Sipariş alma | [index.js:68](src/local/kurye/index.js#L68) |
| `GET /api/courier/settings` | Sahip | [index.js:73](src/local/kurye/index.js#L73) |
| `PUT /api/courier/settings` | Sahip | [index.js:74](src/local/kurye/index.js#L74) |
| `GET /api/customers` | Müşteri kayıtları | [customers.js:59](src/local/customers.js#L59) |
| `POST /api/customers` | Müşteri kayıtları | [customers.js:110](src/local/customers.js#L110) |
| `GET /api/customers/:id` | Müşteri kayıtları | [customers.js:76](src/local/customers.js#L76) |
| `PUT /api/customers/:id` | Müşteri kayıtları | [customers.js:111](src/local/customers.js#L111) |
| `POST /api/customers/:id/balance-link` | Müşteri kayıtları | [sadakat.js:101](src/local/sadakat.js#L101) |
| `POST /api/customers/:id/collect` | Ödeme alma | [customers.js:116](src/local/customers.js#L116) |
| `POST /api/customers/:id/deposit-refund` |  | [customers.js:41](src/local/customers.js#L41) |
| `POST /api/customers/:id/erase` | Sahip | [customers.js:113](src/local/customers.js#L113) |
| `GET /api/customers/birthdays` | Müşteri kayıtları | [sadakat.js:97](src/local/sadakat.js#L97) |
| `GET /api/customers/groups/:kind` | Müşteri kayıtları | [customers.js:68](src/local/customers.js#L68) |
| `GET /api/delivery` | Sipariş alma | [orders.js:417](src/local/orders.js#L417) |
| `GET /api/depots` | Stok ve reçete | [depo.js:8](src/local/depo.js#L8) |
| `POST /api/depots` | Stok ve reçete | [depo.js:24](src/local/depo.js#L24) |
| `PUT /api/depots/:id` | Stok ve reçete | [depo.js:25](src/local/depo.js#L25) |
| `GET /api/devices` | Sahip | [extras.js:68](src/local/extras.js#L68) |
| `POST /api/dining-tables` | Masa düzenini değiştirme | [admin.js:95](src/local/admin.js#L95) |
| `PUT /api/dining-tables/:id` | Masa düzenini değiştirme | [admin.js:106](src/local/admin.js#L106) |
| `GET /api/display/clock` |  | [ekran.js:22](src/local/ekran.js#L22) |
| `GET /api/display/menu` |  | [ekran.js:23](src/local/ekran.js#L23) |
| `GET /api/display/orders` |  | [ekran.js:15](src/local/ekran.js#L15) |
| `POST /api/ebills/retry` | Ödeme alma | [index.js:131](src/local/efatura/index.js#L131) |
| `GET /api/efatura` | Sahip | [index.js:100](src/local/efatura/index.js#L100) |
| `PUT /api/efatura` | Sahip | [index.js:101](src/local/efatura/index.js#L101) |
| `POST /api/expenses` | Tedarikçi, alış ve gider | [tedarik.js:89](src/local/tedarik.js#L89) |
| `DELETE /api/expenses/:id` | Tedarikçi, alış ve gider | [tedarik.js:99](src/local/tedarik.js#L99) |
| `GET /api/finance` | Tedarikçi, alış ve gider | [tedarik.js:21](src/local/tedarik.js#L21) |
| `PUT /api/finance/period` | Tedarikçi, alış ve gider | [satinalma.js:81](src/local/satinalma.js#L81) |
| `GET /api/fiscal` | Ödeme alma | [index.js:150](src/local/okc/index.js#L150) |
| `GET /api/fiscal-jobs/:id` | Ödeme alma | [index.js:168](src/local/okc/index.js#L168) |
| `POST /api/fiscal-jobs/:id/cancel` | Ödeme alma | [index.js:173](src/local/okc/index.js#L173) |
| `POST /api/fiscal-jobs/:id/resolve` | Ödeme iadesi ve düzeltme | [index.js:185](src/local/okc/index.js#L185) |
| `POST /api/fiscal/reload` | Sahip | [index.js:155](src/local/okc/index.js#L155) |
| `GET /api/incoming` | Sipariş alma | [extras.js:74](src/local/extras.js#L74) |
| `POST /api/incoming/:id/accept` | Sipariş alma | [extras.js:89](src/local/extras.js#L89) |
| `POST /api/incoming/:id/reject` | Sipariş alma | [extras.js:92](src/local/extras.js#L92) |
| `POST /api/incoming/:id/seen` | Sipariş alma | [extras.js:87](src/local/extras.js#L87) |
| `GET /api/incoming/cancelled` | Sipariş alma | [extras.js:84](src/local/extras.js#L84) |
| `POST /api/ingredients` | Stok ve reçete | [stock.js:72](src/local/stock.js#L72) |
| `PUT /api/ingredients/:id` | Stok ve reçete | [stock.js:74](src/local/stock.js#L74) |
| `POST /api/ingredients/:id/moves` | Stok ve reçete | [stock.js:92](src/local/stock.js#L92) |
| `PUT /api/ingredients/:id/ordering` | Stok ve reçete | [tedarik.js:189](src/local/tedarik.js#L189) |
| `POST /api/ingredients/:id/produce` | Stok ve reçete | [tedarik.js:141](src/local/tedarik.js#L141) |
| `PUT /api/ingredients/:id/recipe` | Stok ve reçete | [tedarik.js:128](src/local/tedarik.js#L128) |
| `POST /api/ingredients/:id/split` | Stok ve reçete | [tedarik.js:157](src/local/tedarik.js#L157) |
| `GET /api/invoices` | Ödeme alma | [index.js:124](src/local/efatura/index.js#L124) |
| `POST /api/invoices/:id/cancel` | Ödeme iadesi ve düzeltme | [index.js:162](src/local/efatura/index.js#L162) |
| `GET /api/invoices/:id/pdf` | Ödeme alma | [index.js:178](src/local/efatura/index.js#L178) |
| `POST /api/invoices/:id/retry` | Ödeme alma | [index.js:154](src/local/efatura/index.js#L154) |
| `POST /api/items/:id/${kind}` |  | [orders.js:466](src/local/orders.js#L466) |
| `POST /api/items/:id/course` | Sipariş alma | [orders.js:514](src/local/orders.js#L514) |
| `POST /api/items/:id/note` | Sipariş alma | [orders.js:453](src/local/orders.js#L453) |
| `POST /api/items/:id/price` |  | [orders.js:524](src/local/orders.js#L524) |
| `POST /api/items/:id/stamp` | Sipariş alma | [orders.js:574](src/local/orders.js#L574) |
| `GET /api/kiosk-info` |  | [app.js:84](src/local/app.js#L84) |
| `DELETE /api/kiosk-video` | Sahip | [medya.js:21](src/local/medya.js#L21) |
| `PUT /api/kiosk-video` | Sahip | [medya.js:18](src/local/medya.js#L18) |
| `GET /api/kitchen` |  | [orders.js:785](src/local/orders.js#L785) |
| `POST /api/kitchen/:id/ready` |  | [orders.js:794](src/local/orders.js#L794) |
| `POST /api/kitchen/:id/served` |  | [orders.js:804](src/local/orders.js#L804) |
| `POST /api/kitchen/:id/undo` |  | [orders.js:799](src/local/orders.js#L799) |
| `GET /api/leaves` | Personel, vardiya ve hakediş | [izin.js:35](src/local/izin.js#L35) |
| `POST /api/leaves/:id/:action` | Personel, vardiya ve hakediş | [izin.js:40](src/local/izin.js#L40) |
| `GET /api/license` | Sahip | [lisans.js:52](src/local/lisans.js#L52) |
| `POST /api/license/activate` | Sahip | [lisans.js:57](src/local/lisans.js#L57) |
| `GET /api/license/devices` | Sahip | [cihaz.js:67](src/local/cihaz.js#L67) |
| `DELETE /api/license/devices/:id` | Sahip | [cihaz.js:74](src/local/cihaz.js#L74) |
| `PUT /api/license/devices/:id` | Sahip | [cihaz.js:69](src/local/cihaz.js#L69) |
| `GET /api/log` | Raporları görme | [gunluk.js:96](src/local/gunluk.js#L96) |
| `GET /api/log.csv` | Raporları görme | [gunluk.js:100](src/local/gunluk.js#L100) |
| `POST /api/login` |  | [auth.js:151](src/local/auth.js#L151) |
| `POST /api/logout` |  | [auth.js:154](src/local/auth.js#L154) |
| `GET /api/menu` |  | [admin.js:39](src/local/admin.js#L39) |
| `GET /api/menu/export` | Menü ve fiyat değiştirme | [menu-import.js:41](src/local/menu-import.js#L41) |
| `POST /api/menu/import` | Menü ve fiyat değiştirme | [menu-import.js:9](src/local/menu-import.js#L9) |
| `GET /api/messages` |  | [merkez.js:8](src/local/merkez.js#L8) |
| `POST /api/messages/seen` |  | [merkez.js:9](src/local/merkez.js#L9) |
| `GET /api/my-leaves` |  | [izin.js:30](src/local/izin.js#L30) |
| `POST /api/my-leaves` |  | [izin.js:31](src/local/izin.js#L31) |
| `GET /api/my-shifts` |  | [personel.js:18](src/local/personel.js#L18) |
| `GET /api/my-target` |  | [personel.js:22](src/local/personel.js#L22) |
| `GET /api/office` |  | [auth.js:175](src/local/auth.js#L175) |
| `POST /api/office` |  | [auth.js:179](src/local/auth.js#L179) |
| `POST /api/office/close` |  | [auth.js:185](src/local/auth.js#L185) |
| `GET /api/orders/:id` |  | [orders.js:365](src/local/orders.js#L365) |
| `POST /api/orders/:id/close` | Ödeme alma | [orders.js:724](src/local/orders.js#L724) |
| `POST /api/orders/:id/courier` | Sipariş alma | [index.js:84](src/local/kurye/index.js#L84) |
| `POST /api/orders/:id/courier/cancel` | Sipariş alma | [index.js:119](src/local/kurye/index.js#L119) |
| `POST /api/orders/:id/courier/ready` | Sipariş alma | [index.js:118](src/local/kurye/index.js#L118) |
| `POST /api/orders/:id/customer` | Müşteri kayıtları | [orders.js:403](src/local/orders.js#L403) |
| `POST /api/orders/:id/delivery` | Sipariş alma | [orders.js:435](src/local/orders.js#L435) |
| `POST /api/orders/:id/discount` |  | [orders.js:592](src/local/orders.js#L592) |
| `POST /api/orders/:id/exempt` |  | [istisna.js:13](src/local/istisna.js#L13) |
| `POST /api/orders/:id/fire` | Sipariş alma | [orders.js:506](src/local/orders.js#L506) |
| `POST /api/orders/:id/fiscal` | Ödeme alma | [orders.js:352](src/local/orders.js#L352) |
| `POST /api/orders/:id/fiscal-payments` | Ödeme alma | [index.js:156](src/local/okc/index.js#L156) |
| `POST /api/orders/:id/fiscal-receipt` | Ödeme alma | [index.js:163](src/local/okc/index.js#L163) |
| `POST /api/orders/:id/info` | Sipariş alma | [orders.js:542](src/local/orders.js#L542) |
| `POST /api/orders/:id/invoice` | Ödeme alma | [index.js:136](src/local/efatura/index.js#L136) |
| `POST /api/orders/:id/items` | Sipariş alma | [orders.js:394](src/local/orders.js#L394) |
| `GET /api/orders/:id/log` | Sipariş alma | [gunluk.js:106](src/local/gunluk.js#L106) |
| `POST /api/orders/:id/move` |  | [orders.js:617](src/local/orders.js#L617) |
| `POST /api/orders/:id/move-items` |  | [orders.js:656](src/local/orders.js#L656) |
| `POST /api/orders/:id/payments` | Ödeme alma | [orders.js:690](src/local/orders.js#L690) |
| `POST /api/orders/:id/receipt` |  | [orders.js:773](src/local/orders.js#L773) |
| `POST /api/orders/:id/send` | Sipariş alma | [orders.js:498](src/local/orders.js#L498) |
| `POST /api/orders/:id/staff-meal` |  | [personel-yemegi.js:16](src/local/personel-yemegi.js#L16) |
| `POST /api/orders/:id/voucher` | Sipariş alma | [orders.js:559](src/local/orders.js#L559) |
| `GET /api/orders/closed` | Ödeme alma | [orders.js:344](src/local/orders.js#L344) |
| `POST /api/payments/:id/refund` |  | [orders.js:737](src/local/orders.js#L737) |
| `GET /api/payroll` | Personel, vardiya ve hakediş | [personel.js:52](src/local/personel.js#L52) |
| `PUT /api/payroll-years/:year` | Sahip | [bordro.js:21](src/local/bordro.js#L21) |
| `GET /api/payslips` | Personel, vardiya ve hakediş | [bordro.js:14](src/local/bordro.js#L14) |
| `POST /api/payslips` | Personel, vardiya ve hakediş | [bordro.js:42](src/local/bordro.js#L42) |
| `DELETE /api/payslips/:id` | Personel, vardiya ve hakediş | [bordro.js:65](src/local/bordro.js#L65) |
| `GET /api/payslips/export` | Personel, vardiya ve hakediş | [bordro.js:75](src/local/bordro.js#L75) |
| `GET /api/price-plans` | Menü ve fiyat değiştirme | [fiyat.js:55](src/local/fiyat.js#L55) |
| `POST /api/price-plans` | Menü ve fiyat değiştirme | [fiyat.js:58](src/local/fiyat.js#L58) |
| `POST /api/price-plans/:id/:action` | Menü ve fiyat değiştirme | [fiyat.js:68](src/local/fiyat.js#L68) |
| `POST /api/price-plans/preview` | Menü ve fiyat değiştirme | [fiyat.js:57](src/local/fiyat.js#L57) |
| `POST /api/print-jobs/dismiss` |  | [admin.js:260](src/local/admin.js#L260) |
| `POST /api/print-jobs/retry` |  | [admin.js:256](src/local/admin.js#L256) |
| `POST /api/printers` | Sahip | [admin.js:247](src/local/admin.js#L247) |
| `PUT /api/printers/:id` | Sahip | [admin.js:249](src/local/admin.js#L249) |
| `POST /api/printers/:id/test` | Sahip | [admin.js:251](src/local/admin.js#L251) |
| `GET /api/production` | Stok ve reçete | [tedarik.js:127](src/local/tedarik.js#L127) |
| `POST /api/products` | Menü ve fiyat değiştirme | [admin.js:75](src/local/admin.js#L75) |
| `PUT /api/products/:id` | Menü ve fiyat değiştirme | [admin.js:76](src/local/admin.js#L76) |
| `PUT /api/products/:id/image` | Menü ve fiyat değiştirme | [admin.js:78](src/local/admin.js#L78) |
| `PUT /api/products/:id/recipe` | Stok ve reçete | [stock.js:79](src/local/stock.js#L79) |
| `POST /api/products/:id/remaining` | Sipariş alma | [admin.js:89](src/local/admin.js#L89) |
| `POST /api/products/:id/sold-out` | Sipariş alma | [admin.js:85](src/local/admin.js#L85) |
| `GET /api/public/images/:id` |  | [extras.js:30](src/local/extras.js#L30) |
| `GET /api/public/kiosk-video` |  | [medya.js:15](src/local/medya.js#L15) |
| `GET /api/public/menu` |  | [extras.js:29](src/local/extras.js#L29) |
| `POST /api/public/orders` |  | [extras.js:31](src/local/extras.js#L31) |
| `GET /api/public/orders/:id` |  | [extras.js:38](src/local/extras.js#L38) |
| `GET /api/purchase-orders` | Stok ve reçete | [satinalma.js:27](src/local/satinalma.js#L27) |
| `POST /api/purchase-orders` | Stok ve reçete | [satinalma.js:29](src/local/satinalma.js#L29) |
| `POST /api/purchase-orders/:id/approve` | Tedarikçi, alış ve gider | [satinalma.js:47](src/local/satinalma.js#L47) |
| `PUT /api/purchase-orders/:id/offers` | Tedarikçi, alış ve gider | [satinalma.js:37](src/local/satinalma.js#L37) |
| `POST /api/purchase-orders/:id/reject` | Tedarikçi, alış ve gider | [satinalma.js:55](src/local/satinalma.js#L55) |
| `POST /api/purchases` | Tedarikçi, alış ve gider | [tedarik.js:61](src/local/tedarik.js#L61) |
| `GET /api/qr-codes` | Sahip | [extras.js:168](src/local/extras.js#L168) |
| `POST /api/qrmenu/menu` | Sahip | [index.js:276](src/local/qrmenu/index.js#L276) |
| `GET /api/qrmenu/settings` | Sahip | [index.js:249](src/local/qrmenu/index.js#L249) |
| `PUT /api/qrmenu/settings` | Sahip | [index.js:259](src/local/qrmenu/index.js#L259) |
| `GET /api/reports/accounting` | Raporları görme | [reports.js:52](src/local/reports.js#L52) |
| `GET /api/reports/day` | Raporları görme | [cash.js:93](src/local/cash.js#L93) |
| `GET /api/reports/forecast` | Raporları görme | [reports.js:22](src/local/reports.js#L22) |
| `GET /api/reports/journal` | Raporları görme | [reports.js:34](src/local/reports.js#L34) |
| `GET /api/reports/profit` | Raporları görme | [tedarik.js:114](src/local/tedarik.js#L114) |
| `GET /api/reports/range` | Raporları görme | [reports.js:64](src/local/reports.js#L64) |
| `GET /api/reports/today` | Raporları görme | [cash.js:89](src/local/cash.js#L89) |
| `GET /api/reservations` | Sipariş alma | [extras.js:129](src/local/extras.js#L129) |
| `POST /api/reservations` | Sipariş alma | [extras.js:144](src/local/extras.js#L144) |
| `PUT /api/reservations/:id` | Sipariş alma | [extras.js:150](src/local/extras.js#L150) |
| `POST /api/reservations/:id/order` | Menü ve fiyat değiştirme | [extras.js:138](src/local/extras.js#L138) |
| `POST /api/roles` | Sahip | [admin.js:177](src/local/admin.js#L177) |
| `PUT /api/roles/:id` | Sahip | [admin.js:178](src/local/admin.js#L178) |
| `GET /api/session` |  | [auth.js:124](src/local/auth.js#L124) |
| `GET /api/settings` |  | [admin.js:188](src/local/admin.js#L188) |
| `PUT /api/settings` | Sahip | [admin.js:189](src/local/admin.js#L189) |
| `POST /api/setup` |  | [auth.js:134](src/local/auth.js#L134) |
| `GET /api/shifts` | Personel, vardiya ve hakediş | [personel.js:25](src/local/personel.js#L25) |
| `PUT /api/shifts` | Personel, vardiya ve hakediş | [personel.js:32](src/local/personel.js#L32) |
| `POST /api/shifts/copy` | Personel, vardiya ve hakediş | [personel.js:44](src/local/personel.js#L44) |
| `GET /api/staff-meals` | İkram | [personel-yemegi.js:11](src/local/personel-yemegi.js#L11) |
| `POST /api/staff/:id/payments` | Personel, vardiya ve hakediş | [personel.js:95](src/local/personel.js#L95) |
| `PUT /api/staff/:id/payroll` | Personel, vardiya ve hakediş | [bordro.js:27](src/local/bordro.js#L27) |
| `DELETE /api/staff/:id/phone` | Personel, vardiya ve hakediş | [izin.js:52](src/local/izin.js#L52) |
| `POST /api/staff/:id/phone` | Personel, vardiya ve hakediş | [izin.js:46](src/local/izin.js#L46) |
| `POST /api/staff/:id/target-bonus` | Personel, vardiya ve hakediş | [personel.js:85](src/local/personel.js#L85) |
| `PUT /api/staff/:id/terms` | Personel, vardiya ve hakediş | [personel.js:73](src/local/personel.js#L73) |
| `GET /api/status` |  | [app.js:86](src/local/app.js#L86) |
| `GET /api/stock` | Stok ve reçete | [stock.js:56](src/local/stock.js#L56) |
| `POST /api/stock/batch` | Stok ve reçete | [depo.js:28](src/local/depo.js#L28) |
| `POST /api/stock/count` | Stok ve reçete | [tedarik.js:172](src/local/tedarik.js#L172) |
| `PUT /api/stock/count-plan` | Stok ve reçete | [satinalma.js:66](src/local/satinalma.js#L66) |
| `GET /api/stock/counts` | Stok ve reçete | [satinalma.js:61](src/local/satinalma.js#L61) |
| `GET /api/stock/counts/:id` | Stok ve reçete | [satinalma.js:70](src/local/satinalma.js#L70) |
| `POST /api/suppliers` | Tedarikçi, alış ve gider | [tedarik.js:32](src/local/tedarik.js#L32) |
| `PUT /api/suppliers/:id` | Tedarikçi, alış ve gider | [tedarik.js:40](src/local/tedarik.js#L40) |
| `GET /api/suppliers/:id/ledger` | Tedarikçi, alış ve gider | [tedarik.js:45](src/local/tedarik.js#L45) |
| `POST /api/suppliers/:id/payments` | Tedarikçi, alış ve gider | [tedarik.js:48](src/local/tedarik.js#L48) |
| `GET /api/support` | Sahip | [merkez.js:10](src/local/merkez.js#L10) |
| `POST /api/support` | Sahip | [merkez.js:11](src/local/merkez.js#L11) |
| `GET /api/system` | Sahip | [system.js:47](src/local/system.js#L47) |
| `POST /api/system/backup` | Sahip | [system.js:51](src/local/system.js#L51) |
| `POST /api/system/restore` | Sahip | [system.js:59](src/local/system.js#L59) |
| `POST /api/system/update` | Sahip | [system.js:66](src/local/system.js#L66) |
| `GET /api/tables` |  | [orders.js:328](src/local/orders.js#L328) |
| `POST /api/tables/:id/items` | Sipariş alma | [orders.js:368](src/local/orders.js#L368) |
| `GET /api/tables/:id/order` |  | [orders.js:340](src/local/orders.js#L340) |
| `POST /api/takeaway/items` | Sipariş alma | [orders.js:380](src/local/orders.js#L380) |
| `GET /api/tasks` |  | [gorev.js:17](src/local/gorev.js#L17) |
| `POST /api/tasks` | Personel, vardiya ve hakediş | [gorev.js:20](src/local/gorev.js#L20) |
| `DELETE /api/tasks/:id` | Personel, vardiya ve hakediş | [gorev.js:27](src/local/gorev.js#L27) |
| `POST /api/tasks/:id/done` |  | [gorev.js:23](src/local/gorev.js#L23) |
| `GET /api/tax/:no` | Ödeme alma | [index.js:116](src/local/efatura/index.js#L116) |
| `GET /api/transfers` | Stok ve reçete | [merkez.js:16](src/local/merkez.js#L16) |
| `POST /api/transfers` | Stok ve reçete | [merkez.js:27](src/local/merkez.js#L27) |
| `POST /api/transfers/:id/receive` | Stok ve reçete | [merkez.js:46](src/local/merkez.js#L46) |
| `POST /api/transfers/:id/reject` | Stok ve reçete | [merkez.js:65](src/local/merkez.js#L65) |
| `POST /api/users` | Sahip | [admin.js:155](src/local/admin.js#L155) |
| `PUT /api/users/:id` | Sahip | [admin.js:156](src/local/admin.js#L156) |
| `GET /api/vouchers` | Menü ve fiyat değiştirme | [sadakat.js:50](src/local/sadakat.js#L50) |
| `POST /api/vouchers` | Menü ve fiyat değiştirme | [sadakat.js:52](src/local/sadakat.js#L52) |
| `POST /api/vouchers/:id/active` | Menü ve fiyat değiştirme | [sadakat.js:57](src/local/sadakat.js#L57) |
| `GET /healthz` |  | [app.js:47](src/local/app.js#L47) |

<!-- /otomatik -->

</details>

<details>
<summary><b>Merkez adresleri</b></summary>

<!-- otomatik:adresler-merkez -->

| Adres | Yeri |
|---|---|
| `POST /api/activate` | [aktivasyon.js:11](src/central/aktivasyon.js#L11) |
| `GET /api/data/sales` | [public-api.js:167](src/central/public-api.js#L167) |
| `GET /api/integration/menu` | [public-api.js:149](src/central/public-api.js#L149) |
| `POST /api/integration/orders` | [public-api.js:119](src/central/public-api.js#L119) |
| `GET /api/integration/orders/:id` | [public-api.js:160](src/central/public-api.js#L160) |
| `POST /api/integration/orders/:id/cancel` | [public-api.js:150](src/central/public-api.js#L150) |
| `POST /api/panel-cikis` | [oturum.js:35](src/central/oturum.js#L35) |
| `POST /api/panel-giris` | [oturum.js:24](src/central/oturum.js#L24) |
| `POST /api/panel/audit-forms` | [yonetim.js:84](src/central/yonetim.js#L84) |
| `PUT /api/panel/audit-forms/:id` | [yonetim.js:85](src/central/yonetim.js#L85) |
| `GET /api/panel/audit-photos/:id` | [yonetim.js:113](src/central/yonetim.js#L113) |
| `GET /api/panel/audits` | [yonetim.js:75](src/central/yonetim.js#L75) |
| `POST /api/panel/audits` | [yonetim.js:90](src/central/yonetim.js#L90) |
| `POST /api/panel/audits/:id/photos` | [yonetim.js:105](src/central/yonetim.js#L105) |
| `GET /api/panel/branches` | [app.js:207](src/central/app.js#L207) |
| `POST /api/panel/branches` | [app.js:210](src/central/app.js#L210) |
| `GET /api/panel/branches/:id` | [kurucu.js:62](src/central/kurucu.js#L62) |
| `PUT /api/panel/branches/:id` | [app.js:215](src/central/app.js#L215) |
| `POST /api/panel/branches/:id/activation` | [aktivasyon.js:32](src/central/aktivasyon.js#L32) |
| `POST /api/panel/branches/:id/extend` | [kurucu.js:84](src/central/kurucu.js#L84) |
| `PUT /api/panel/branches/:id/info` | [kurucu.js:75](src/central/kurucu.js#L75) |
| `DELETE /api/panel/branches/:id/keys/:kind` | [kurucu.js:92](src/central/kurucu.js#L92) |
| `POST /api/panel/branches/:id/keys/:kind` | [app.js:229](src/central/app.js#L229) |
| `POST /api/panel/branches/:id/notes` | [kurucu.js:79](src/central/kurucu.js#L79) |
| `PUT /api/panel/branches/:id/sale` | [satis.js:64](src/central/satis.js#L64) |
| `POST /api/panel/campaigns` | [yonetim.js:29](src/central/yonetim.js#L29) |
| `GET /api/panel/categories` | [app.js:255](src/central/app.js#L255) |
| `GET /api/panel/companies` | [firma.js:37](src/central/firma.js#L37) |
| `POST /api/panel/companies` | [firma.js:40](src/central/firma.js#L40) |
| `PUT /api/panel/companies/:id` | [firma.js:44](src/central/firma.js#L44) |
| `GET /api/panel/crm` | [crm.js:95](src/central/crm.js#L95) |
| `POST /api/panel/crm` | [crm.js:141](src/central/crm.js#L141) |
| `GET /api/panel/crm/:id` | [crm.js:116](src/central/crm.js#L116) |
| `PUT /api/panel/crm/:id` | [crm.js:142](src/central/crm.js#L142) |
| `POST /api/panel/crm/:id/erase` | [crm.js:153](src/central/crm.js#L153) |
| `POST /api/panel/crm/:id/limit` | [crm.js:144](src/central/crm.js#L144) |
| `GET /api/panel/crm/share` | [crm.js:105](src/central/crm.js#L105) |
| `POST /api/panel/crm/share` | [crm.js:110](src/central/crm.js#L110) |
| `GET /api/panel/demo` | [deneme.js:35](src/central/deneme.js#L35) |
| `GET /api/panel/feedback` | [yonetim.js:115](src/central/yonetim.js#L115) |
| `GET /api/panel/home` | [kurucu.js:19](src/central/kurucu.js#L19) |
| `GET /api/panel/installers` | [deneme.js:41](src/central/deneme.js#L41) |
| `POST /api/panel/installers` | [deneme.js:49](src/central/deneme.js#L49) |
| `GET /api/panel/installers/:version/file` | [deneme.js:45](src/central/deneme.js#L45) |
| `POST /api/panel/installers/link` | [deneme.js:57](src/central/deneme.js#L57) |
| `GET /api/panel/invoices` | [satis.js:66](src/central/satis.js#L66) |
| `PUT /api/panel/invoices/:id` | [satis.js:80](src/central/satis.js#L80) |
| `POST /api/panel/invoices/:id/cancel` | [satis.js:79](src/central/satis.js#L79) |
| `POST /api/panel/invoices/:id/pay` | [satis.js:77](src/central/satis.js#L77) |
| `POST /api/panel/invoices/:id/unpay` | [satis.js:78](src/central/satis.js#L78) |
| `GET /api/panel/legal` | [yasal.js:50](src/central/yasal.js#L50) |
| `PUT /api/panel/legal` | [yasal.js:51](src/central/yasal.js#L51) |
| `GET /api/panel/licenses` | [kurucu.js:35](src/central/kurucu.js#L35) |
| `DELETE /api/panel/licenses/:branch` | [kurucu.js:56](src/central/kurucu.js#L56) |
| `POST /api/panel/licenses/check` | [kurucu.js:51](src/central/kurucu.js#L51) |
| `GET /api/panel/me` | [kullanici.js:65](src/central/kullanici.js#L65) |
| `GET /api/panel/menu` | [app.js:237](src/central/app.js#L237) |
| `POST /api/panel/menu` | [app.js:244](src/central/app.js#L244) |
| `POST /api/panel/menu/copy` | [yonetim.js:66](src/central/yonetim.js#L66) |
| `POST /api/panel/messages` | [yonetim.js:28](src/central/yonetim.js#L28) |
| `GET /api/panel/orderpage` | [siparis.js:32](src/central/siparis.js#L32) |
| `PUT /api/panel/orderpage` | [siparis.js:38](src/central/siparis.js#L38) |
| `PUT /api/panel/orderpage/:id` | [siparis.js:44](src/central/siparis.js#L44) |
| `GET /api/panel/owners` | [owner.js:95](src/central/owner.js#L95) |
| `POST /api/panel/owners` | [owner.js:104](src/central/owner.js#L104) |
| `PUT /api/panel/owners/:id` | [owner.js:117](src/central/owner.js#L117) |
| `POST /api/panel/owners/:id/password` | [owner.js:127](src/central/owner.js#L127) |
| `GET /api/panel/platforms` | [index.js:146](src/central/platform/index.js#L146) |
| `DELETE /api/panel/platforms/:branch/:platform` | [index.js:176](src/central/platform/index.js#L176) |
| `PUT /api/panel/platforms/:branch/:platform` | [index.js:155](src/central/platform/index.js#L155) |
| `GET /api/panel/platforms/:branch/:platform/products` | [index.js:177](src/central/platform/index.js#L177) |
| `PUT /api/panel/platforms/:branch/:platform/products` | [index.js:184](src/central/platform/index.js#L184) |
| `GET /api/panel/prices` | [satis.js:58](src/central/satis.js#L58) |
| `PUT /api/panel/prices` | [satis.js:60](src/central/satis.js#L60) |
| `POST /api/panel/products` | [app.js:256](src/central/app.js#L256) |
| `POST /api/panel/push/printer` | [yonetim.js:53](src/central/yonetim.js#L53) |
| `POST /api/panel/push/roles` | [yonetim.js:44](src/central/yonetim.js#L44) |
| `GET /api/panel/push/roles/:id` | [yonetim.js:43](src/central/yonetim.js#L43) |
| `POST /api/panel/push/settings` | [yonetim.js:58](src/central/yonetim.js#L58) |
| `POST /api/panel/push/staff` | [yonetim.js:49](src/central/yonetim.js#L49) |
| `GET /api/panel/releases` | [releases.js:26](src/central/releases.js#L26) |
| `POST /api/panel/releases` | [releases.js:27](src/central/releases.js#L27) |
| `PUT /api/panel/releases/:version` | [releases.js:42](src/central/releases.js#L42) |
| `GET /api/panel/reports` | [rapor.js:83](src/central/rapor.js#L83) |
| `GET /api/panel/royalty` | [yonetim.js:132](src/central/yonetim.js#L132) |
| `PUT /api/panel/royalty/:id` | [yonetim.js:139](src/central/yonetim.js#L139) |
| `GET /api/panel/sent` | [yonetim.js:26](src/central/yonetim.js#L26) |
| `GET /api/panel/staff` | [personel.js:78](src/central/personel.js#L78) |
| `POST /api/panel/staff/leaves/:id/:action` | [personel.js:100](src/central/personel.js#L100) |
| `PUT /api/panel/staff/plan` | [personel.js:93](src/central/personel.js#L93) |
| `GET /api/panel/stock` | [stok.js:36](src/central/stok.js#L36) |
| `PUT /api/panel/stock/items` | [stok.js:45](src/central/stok.js#L45) |
| `POST /api/panel/stock/send` | [stok.js:56](src/central/stok.js#L56) |
| `GET /api/panel/subscriptions` | [owner.js:137](src/central/owner.js#L137) |
| `PUT /api/panel/subscriptions/:id` | [owner.js:143](src/central/owner.js#L143) |
| `POST /api/panel/subscriptions/:id/payments` | [owner.js:150](src/central/owner.js#L150) |
| `POST /api/panel/subscriptions/company/:id/payments` | [firma.js:54](src/central/firma.js#L54) |
| `GET /api/panel/summary` | [app.js:172](src/central/app.js#L172) |
| `PUT /api/panel/summary/alerts` | [gorev.js:56](src/central/gorev.js#L56) |
| `GET /api/panel/supply` | [stok.js:64](src/central/stok.js#L64) |
| `POST /api/panel/supply` | [stok.js:87](src/central/stok.js#L87) |
| `POST /api/panel/supply/:id/:action` | [stok.js:67](src/central/stok.js#L67) |
| `PUT /api/panel/supply/settings` | [stok.js:61](src/central/stok.js#L61) |
| `GET /api/panel/tasks` | [gorev.js:30](src/central/gorev.js#L30) |
| `POST /api/panel/tasks` | [gorev.js:39](src/central/gorev.js#L39) |
| `DELETE /api/panel/tasks/:id` | [gorev.js:49](src/central/gorev.js#L49) |
| `GET /api/panel/templates` | [sablon.js:66](src/central/sablon.js#L66) |
| `POST /api/panel/templates` | [sablon.js:73](src/central/sablon.js#L73) |
| `DELETE /api/panel/templates/:id` | [sablon.js:114](src/central/sablon.js#L114) |
| `GET /api/panel/templates/:id` | [sablon.js:68](src/central/sablon.js#L68) |
| `PUT /api/panel/templates/:id` | [sablon.js:80](src/central/sablon.js#L80) |
| `GET /api/panel/templates/:id/export` | [sablon.js:93](src/central/sablon.js#L93) |
| `POST /api/panel/templates/:id/import` | [sablon.js:95](src/central/sablon.js#L95) |
| `POST /api/panel/templates/:id/publish` | [sablon.js:115](src/central/sablon.js#L115) |
| `GET /api/panel/tickets` | [yonetim.js:121](src/central/yonetim.js#L121) |
| `POST /api/panel/tickets/:id/reply` | [yonetim.js:122](src/central/yonetim.js#L122) |
| `GET /api/panel/users` | [kullanici.js:66](src/central/kullanici.js#L66) |
| `POST /api/panel/users` | [kullanici.js:71](src/central/kullanici.js#L71) |
| `PUT /api/panel/users/:id` | [kullanici.js:78](src/central/kullanici.js#L78) |
| `POST /api/panel/users/:id/password` | [kullanici.js:82](src/central/kullanici.js#L82) |
| `POST /api/panel/vouchers` | [yonetim.js:35](src/central/yonetim.js#L35) |
| `POST /api/patron/login` | [owner.js:29](src/central/owner.js#L29) |
| `POST /api/patron/logout` | [owner.js:49](src/central/owner.js#L49) |
| `GET /api/patron/report` | [owner.js:53](src/central/owner.js#L53) |
| `GET /api/patron/summary` | [owner.js:54](src/central/owner.js#L54) |
| `GET /api/personel/` | [personel.js:54](src/central/personel.js#L54) |
| `POST /api/personel/gorev/:id` | [personel.js:59](src/central/personel.js#L59) |
| `POST /api/personel/izin` | [personel.js:60](src/central/personel.js#L60) |
| `POST /api/personel/mesai` | [personel.js:44](src/central/personel.js#L44) |
| `POST /api/platform/getir/iptal` | [kancalar.js:64](src/central/platform/kancalar.js#L64) |
| `POST /api/platform/getir/yeni` | [kancalar.js:59](src/central/platform/kancalar.js#L59) |
| `POST /api/platform/yemeksepeti/order/:remote` | [kancalar.js:32](src/central/platform/kancalar.js#L32) |
| `PUT /api/platform/yemeksepeti/remoteId/:remote/availability` | [kancalar.js:48](src/central/platform/kancalar.js#L48) |
| `PUT /api/platform/yemeksepeti/remoteId/:remote/remoteOrder/:order/posOrderStatus` | [kancalar.js:37](src/central/platform/kancalar.js#L37) |
| `POST /api/public/:slug/balance` | [public-api.js:97](src/central/public-api.js#L97) |
| `POST /api/public/:slug/feedback` | [public-api.js:103](src/central/public-api.js#L103) |
| `GET /api/public/:slug/images/:id` | [public-api.js:51](src/central/public-api.js#L51) |
| `GET /api/public/:slug/menu` | [public-api.js:45](src/central/public-api.js#L45) |
| `POST /api/public/:slug/orders` | [public-api.js:55](src/central/public-api.js#L55) |
| `GET /api/public/:slug/orders/:id` | [public-api.js:75](src/central/public-api.js#L75) |
| `POST /api/public/:slug/reservations` | [public-api.js:83](src/central/public-api.js#L83) |
| `GET /api/siparis/:slug` | [siparis.js:18](src/central/siparis.js#L18) |
| `POST /api/sync/balances` | [public-api.js:219](src/central/public-api.js#L219) |
| `GET /api/sync/customers` | [crm.js:73](src/central/crm.js#L73) |
| `POST /api/sync/customers` | [crm.js:63](src/central/crm.js#L63) |
| `GET /api/sync/daily` | [app.js:119](src/central/app.js#L119) |
| `POST /api/sync/events` | [app.js:96](src/central/app.js#L96) |
| `GET /api/sync/hello` | [app.js:91](src/central/app.js#L91) |
| `POST /api/sync/images` | [public-api.js:228](src/central/public-api.js#L228) |
| `GET /api/sync/inbox` | [public-api.js:234](src/central/public-api.js#L234) |
| `POST /api/sync/inbox/ack` | [public-api.js:243](src/central/public-api.js#L243) |
| `POST /api/sync/profile` | [public-api.js:185](src/central/public-api.js#L185) |
| `POST /api/sync/recipes` | [sablon.js:56](src/central/sablon.js#L56) |
| `POST /api/sync/relay` | [public-api.js:211](src/central/public-api.js#L211) |
| `POST /api/sync/staff` | [personel.js:19](src/central/personel.js#L19) |
| `POST /api/sync/tasks` | [gorev.js:11](src/central/gorev.js#L11) |
| `POST /api/sync/tickets` | [public-api.js:204](src/central/public-api.js#L204) |
| `GET /api/sync/update` | [releases.js:9](src/central/releases.js#L9) |
| `GET /api/sync/update/package` | [releases.js:14](src/central/releases.js#L14) |
| `GET /gizlilik` | [yasal.js:47](src/central/yasal.js#L47) |
| `GET /healthz` | [app.js:74](src/central/app.js#L74) |
| `GET /indir/:token` | [deneme.js:28](src/central/deneme.js#L28) |
| `GET /m/:slug` | [public-api.js:19](src/central/public-api.js#L19) |
| `GET /s/:slug` | [siparis.js:17](src/central/siparis.js#L17) |

<!-- /otomatik -->

</details>

<a id="dosyalar"></a>

## 10. Dosya haritası

<details>
<summary><b>Kasa: <code>src/local/</code></b></summary>

<!-- otomatik:dosya-kasa -->

| Dosya | Ne iş yapar | Satır |
|---|---|---|
| [admin.js](src/local/admin.js) | Menü, masa, personel, rol, ayar ve yazıcı kayıtları | 265 |
| [app.js](src/local/app.js) | Kasa sunucusu: bütün bölümleri birleştirir | 110 |
| [arayan/index.js](src/local/arayan/index.js) | CIDShow arayan numara cihazı. Üretici kitaplığını (cid.dll) ayrı bir köprü programı çalıştırır. | 61 |
| [auth.js](src/local/auth.js) | PIN ile giriş, yetkiler ve arka ofis kilidi | 193 |
| [banka.js](src/local/banka.js) | Banka hesapları, hareketleri ve çek/senet takibi. | 118 |
| [bordro.js](src/local/bordro.js) | Bordro ekranı: yılın oranları, personelin ücreti ve aylık bordrolar. SGK ve vergi beyanı buradan verilmez. | 82 |
| [cash.js](src/local/cash.js) | Kasa açma, kapama, para hareketi ve gün sonu | 119 |
| [cihaz.js](src/local/cihaz.js) | Cihaz hakkı: lisansta sayı varsa yeni cihaz ancak yer varken eklenir. Kasa bilgisayarı ve kayıtlı cihazlar hiçbir zaman engellenmez. | 79 |
| [crm.js](src/local/crm.js) | Müşteri kartlarını merkezdeki ortak CRM ile eşitler. Merkez yokken kasa kendi kopyasıyla çalışır, değişiklikler birikir. | 122 |
| [customers.js](src/local/customers.js) | Müşteri, adres, veresiye ve müşteri grupları | 134 |
| [depo.js](src/local/depo.js) | Şube içindeki depolar: tanım, depolar arası taşıma ve el terminaliyle barkodlu toplu işlem. | 55 |
| [efatura/index.js](src/local/efatura/index.js) | e-Fatura / e-Arşiv kuyruğu. İnternet yoksa fatura bekler, gelince gönderilir. | 187 |
| [efatura/nilvera.js](src/local/efatura/nilvera.js) | Nilvera e-Fatura / e-Arşiv. Alıcı e-Fatura mükellefiyse e-Fatura, değilse e-Arşiv kesilir. | 76 |
| [ekran.js](src/local/ekran.js) | Giriş istemeyen salon ekranları: /ekran/ (sipariş numaraları ve menü). Kişisel bilgi veya tutar göstermez. | 30 |
| [extras.js](src/local/extras.js) | Kiosk, gelen sipariş kutusu, kampanya, rezervasyon ve mesai | 176 |
| [fiyat.js](src/local/fiyat.js) | Toplu ve ileri tarihli fiyat değişikliği. | 80 |
| [gorev.js](src/local/gorev.js) | Görevler: müdür veya merkez verir, personel bitirir. user_id boşsa görev bütün şubenindir. | 40 |
| [gunluk.js](src/local/gunluk.js) | İşlem günlüğü: her değişiklik isteğini kim, ne zaman, hangi cihazdan, neyi neye çevirdi diye yazar ve "İşlem kayıtları" ekranına verir. | 108 |
| [ileri.js](src/local/ileri.js) | İleri saatli web siparişi: onaylanınca bekler, saatine hazırlık süresi kala kendiliğinden adisyona ve mutfağa düşer. | 29 |
| [inbox.js](src/local/inbox.js) | Merkezden gelen sipariş ve komutları alır | 170 |
| [integrations.js](src/local/integrations.js) | Dış servis anahtarları. Yalnız sunucu tarafında kullanılır; ekrana değer dönülmez. | 22 |
| [istisna.js](src/local/istisna.js) | KDV istisnalı (diplomatik) satış: ürünler KDV'siz fiyata çevrilir, istisna kaldırılınca eski hâline döner. | 34 |
| [izin.js](src/local/izin.js) | İzin istekleri, personelin telefon sayfası bağlantısı ve vardiya özetinin merkeze gönderilmesi. | 67 |
| [kampanya.js](src/local/kampanya.js) | "3 al 2 öde" ve "alana hediye": adisyon her değiştiğinde hangi adetlerin bedava olduğunu yeniden hesaplar. | 59 |
| [kurye/index.js](src/local/kurye/index.js) | Kurye firması (Vigo): paket için kurye çağırır, durumunu izler. Şubenin dışarıdan erişilen adresi olmadığı için durum sorularak alınır. | 129 |
| [lib.js](src/local/lib.js) | Ortak denetimler, varsayılan ayarlar ve işlem kaydı | 86 |
| [lisans.js](src/local/lisans.js) | Aktivasyon ve abonelik durumu. Satış, ödeme, kasa, rapor ve yedek hiçbir durumda durmaz. | 75 |
| [medya.js](src/local/medya.js) | Kioskun bekleme ekranında dönen tanıtım videosu. Veritabanını ve yedeği büyütmesin diye dosyada durur. | 25 |
| [menu-import.js](src/local/menu-import.js) | Excel veya CSV menü tablosunu okur | 46 |
| [merkez.js](src/local/merkez.js) | Merkezle konuşan ekranlar: mesajlar, destek talebi, şubeler arası istek ve sevkiyat. | 83 |
| [mesai.js](src/local/mesai.js) | Karekodla mesai: ekrandaki kod 20 saniyede bir değişir; personel kendi telefonuyla okutur, giriş çıkış merkezden kasaya gelir. | 33 |
| [okc/deneme.js](src/local/okc/deneme.js) | Cihaz gelmeden akışı görmek ve personeli eğitmek için. Gerçek fiş basmaz; numaralar DENEME ile başlar. | 12 |
| [okc/index.js](src/local/okc/index.js) | Yazarkasa kuyruğu. Kural: gönderilen sepetin sonucu bilinmeden adisyona dokunulmaz, ödeme iki kez alınmaz. | 196 |
| [okc/sepet.js](src/local/okc/sepet.js) | Adisyonu Token "TokenX Connect (Kablolu)" sepetine çevirir. Tutar kuruş, adet x1000, KDV x100. | 64 |
| [okc/token.js](src/local/okc/token.js) | Token (Beko X30TR ve 300TR) sürücüsü. Üretici kitaplığını ayrı bir köprü programı çalıştırır. | 85 |
| [orders.js](src/local/orders.js) | Adisyon: ürün ekleme, mutfak, indirim, taşıma, ödeme, iptal | 809 |
| [personel-yemegi.js](src/local/personel-yemegi.js) | Personel yemeği hakkı: günlük tutara kadar adisyona indirim yazılır, üstü normal ödenir. | 35 |
| [personel.js](src/local/personel.js) | Vardiya planı, izin, avans, puantaj, zimmet ve kontrol listeleri. | 177 |
| [printing.js](src/local/printing.js) | Fiş tasarımı ve ağ yazıcısına gönderme | 148 |
| [public/admin.js](src/local/public/admin.js) | Menü ekranı ve bütün Ayarlar sekmeleri | 266 |
| [public/app.js](src/local/public/app.js) | Menü, Ana Sayfa, Arka Ofis, giriş ve kilit | 314 |
| [public/banka.js](src/local/public/banka.js) | Banka hesapları, hareketler ve çek/senet ekranı. | 45 |
| [public/bordro.js](src/local/public/bordro.js) | Bordro ekranı | 39 |
| [public/cash.js](src/local/public/cash.js) | Kasa ve Gün Sonu ekranları | 112 |
| [public/core.js](src/local/public/core.js) | Bütün ekranların ortak parçaları: pencere, PIN, sunucu isteği | 165 |
| [public/depo.js](src/local/public/depo.js) | Depolar ve barkodlu sayım | 39 |
| [public/ekran/ekran.js](src/local/public/ekran/ekran.js) | Salon ekranları | 45 |
| [public/ekranayar.js](src/local/public/ekranayar.js) | Kiosk önerileri ve videosu ile menü ekranı takvimi pencereleri (Ayarlar > QR ve Online, Servis). | 26 |
| [public/fiscal.js](src/local/public/fiscal.js) | Yazarkasa pencereleri ve ayarı | 78 |
| [public/invoices.js](src/local/public/invoices.js) | e-Fatura, kurye, QR Menü ve arayan numara ayarları | 109 |
| [public/islemler.js](src/local/public/islemler.js) | İşlem kayıtlarının adları: sunucu (gunluk.js) ve kayıt ekranı aynı listeyi kullanır. Yeni işlem eklenince adı buraya yazılır. | 52 |
| [public/kayit.js](src/local/public/kayit.js) | İşlem kayıtları ekranı ve adisyon geçmişi: kim, ne zaman, hangi cihazdan ne yaptı. | 36 |
| [public/klavye.js](src/local/public/klavye.js) | Dokunmatik kasada fiziksel klavye yoksa kullanılan ekran klavyesi. Ayar cihaza özeldir. | 61 |
| [public/lisans.js](src/local/public/lisans.js) | Lisans ve cihazlar ekranı | 36 |
| [public/modules.js](src/local/public/modules.js) | Müşteri, paket, rezervasyon, stok, rapor, gelen sipariş, kampanya ve yedek ekranları | 396 |
| [public/moduller.js](src/local/public/moduller.js) | Modül listesi: kasadaki bütün bölümler burada tanımlıdır. Menü, sekmeler, aç/kapa ekranı ve sunucu kilidi buradan okur. | 22 |
| [public/ofis.js](src/local/public/ofis.js) | Alış, gider ve tedarikçi ekranı | 87 |
| [public/orders.js](src/local/public/orders.js) | Masalar, Al Götür, adisyon, ödeme penceresi ve mutfak ekranı | 550 |
| [public/personel.js](src/local/public/personel.js) | Vardiya, puantaj, zimmet ve kontrol listeleri | 101 |
| [public/satinalma.js](src/local/public/satinalma.js) | Satın alma istekleri, teklif karşılaştırma, sayım raporu ve dönem kapanışı ekranları. | 54 |
| [qrmenu/index.js](src/local/qrmenu/index.js) | QR Menü sitesi (qrmenu.cevikpos.com) bağlantısı: menüyü oraya gönderir, masadan verilen siparişleri ve garson çağrılarını alır, | 280 |
| [reports.js](src/local/reports.js) | Raporlar, tahmin, yevmiye ve muhasebe dosyası | 115 |
| [sadakat.js](src/local/sadakat.js) | Puan, seviye, damga kartı, kupon ve bakiye bağlantısı | 123 |
| [satinalma.js](src/local/satinalma.js) | Satın alma isteği, teklif karşılaştırma ve onay; sayım raporu ve dönem kapanışı. | 87 |
| [server.js](src/local/server.js) | Kasanın başlangıç dosyası | 36 |
| [stock.js](src/local/stock.js) | Malzeme, reçete, stok düşümü ve sayım | 109 |
| [sync-client.js](src/local/sync-client.js) | Merkezle konuşan arka plan programı | 46 |
| [sync.js](src/local/sync.js) | Kayıtları merkeze gönderir ve tutarı karşılaştırır | 114 |
| [system.js](src/local/system.js) | Yedek, geri dönüş ve güncelleme ekranının sunucu tarafı | 73 |
| [tedarik.js](src/local/tedarik.js) | Tedarikçi, alış faturası, gider, üretim ve toplu sayım. | 195 |
| [updater.js](src/local/updater.js) | Yeni sürümü indirir ve imzasını doğrular | 50 |
| [uzaktan.js](src/local/uzaktan.js) | Merkezden gelen personel, rol, yazıcı ve ayar değişiklikleri. İşletme sahibi Ayarlar > Genel bölümünden izin vermedikçe uygulanmaz. | 75 |

<!-- /otomatik -->

</details>

<details>
<summary><b>Merkez: <code>src/central/</code></b></summary>

<!-- otomatik:dosya-merkez -->

| Dosya | Ne iş yapar | Satır |
|---|---|---|
| [aktivasyon.js](src/central/aktivasyon.js) | Şube aktivasyonu: panel kod üretir, kasa kendi anahtarını bu kodla kaydeder. Anahtar kimseye gösterilmez. | 48 |
| [app.js](src/central/app.js) | Merkez sunucusu: şubeden veri alma, özet, şube ve ürün uçları | 288 |
| [baslat.js](src/central/baslat.js) | Merkezin ortak açılışı: Docker (server.js) ve Plesk (src/plesk) aynı yolu kullanır. | 23 |
| [crm.js](src/central/crm.js) | CRM: müşteri kartları firmada ortaktır. Kasalar değişikliklerini buraya yollar, buradakini kendi kopyalarına alır. | 164 |
| [deneme.js](src/central/deneme.js) | Deneme kasası ve Windows kurulum dosyası (yalnız kurucu ekibi). | 64 |
| [firma.js](src/central/firma.js) | Firma: şubelerin üstündeki müşteri kaydı. Panel sorguları req.company ile süzülür. | 70 |
| [gorev.js](src/central/gorev.js) | Merkezin şubelere ve personele verdiği görevler ile firmanın uyarı sınırları. | 62 |
| [karne.js](src/central/karne.js) | Sabah özeti, menü kârlılık haritası ve şube karnesi: panel ve patron sayfası aynı hesabı kullanır. | 71 |
| [kullanici.js](src/central/kullanici.js) | Panel kullanıcıları: her biri yalnızca izin verilen bölümleri açar. Ana şifre (PANEL_PASSWORD) her şeyi yapar. | 88 |
| [kurucu.js](src/central/kurucu.js) | Kurucu paneli uçları: takip, lisanslar, şube kartı, anahtarlar. Firma kullanıcısı bunların hiçbirine ulaşamaz (kullanici.js). | 98 |
| [ortak/rapor.js](src/central/ortak/rapor.js) | Rapor ekranı: merkez paneli ve patron sayfası birlikte kullanır. | 112 |
| [oturum.js](src/central/oturum.js) | Panel girişi: kurucu (/kurucu/) ve firma (/) ayrı ekranlardan girer, oturum çerezde tutulur. | 42 |
| [owner.js](src/central/owner.js) | Patron girişi, abonelik ve ödeme kayıtları | 161 |
| [patron/patron.js](src/central/patron/patron.js) | Patronun telefondaki sayfası | 88 |
| [personel.js](src/central/personel.js) | Merkez personel: bütün şubelerin vardiyası, şu an çalışanlar, izin istekleri ve personelin kendi telefon sayfası (/personel/). | 107 |
| [personel/personel.js](src/central/personel/personel.js) | Personelin kendi telefonundaki sayfası: vardiya, mesai ve izin isteği. Anahtar QR koddan gelir, telefonda saklanır. | 39 |
| [platform/getir.js](src/central/platform/getir.js) | GetirYemek. Yeni sipariş ve iptali Getir gönderir (x-api-key ile); onay ve durum onların servisine bildirilir. | 81 |
| [platform/index.js](src/central/platform/index.js) | Yemek platformu bağlantıları: sipariş alır, onayı ve teslimat durumunu bildirir, tükenen ürünü platformda kapatır. | 195 |
| [platform/kancalar.js](src/central/platform/kancalar.js) | Siparişi kendisi gönderen platformların çağırdığı adresler. | 70 |
| [platform/ortak.js](src/central/platform/ortak.js) | Platformların ortak hesapları | 26 |
| [platform/trendyol.js](src/central/platform/trendyol.js) | Uber Eats Trendyol Go - Yemek (developers.tgoapps.com). Sipariş yoklamayla alınır, istek sınırı uç başına 10 saniyede 50. | 74 |
| [platform/yemeksepeti.js](src/central/platform/yemeksepeti.js) | Yemeksepeti (Delivery Hero POS Middleware). Siparişi Yemeksepeti bizim adresimize gönderir; onay ve durum onların servisine bildirilir. | 104 |
| [public-api.js](src/central/public-api.js) | QR/web menü, sipariş API’si, satış verisi ve şube kutusu | 256 |
| [public/crm.js](src/central/public/crm.js) | Firma panelindeki Müşteriler (CRM) ekranı. Buradaki değişiklik bütün kasalara gider. | 59 |
| [public/gorev.js](src/central/public/gorev.js) | Firma panelindeki Görevler ekranı ve Özet'teki uyarıdan görev açma. | 21 |
| [public/kurucu.js](src/central/public/kurucu.js) | Kurucu ekranları: Takip, Lisanslar, şube kartı. Ortak yardımcılar panel.js'ten gelir. | 142 |
| [public/panel.js](src/central/public/panel.js) | Panel menüsü, firma, şube, menü, platform, patron ve sürüm ekranları | 223 |
| [public/personel.js](src/central/public/personel.js) | Firma panelindeki Personel ekranı: haftalık vardiya, şu an çalışanlar ve izin istekleri. | 24 |
| [public/sablon.js](src/central/public/sablon.js) | Firma panelindeki Menü şablonu ekranı: ana menü burada düzenlenir, bağlı şubelere tek tuşla gider. | 96 |
| [public/siparis.js](src/central/public/siparis.js) | Firma panelindeki Sipariş sayfası ekranı: tek adres, QR kodu ve şubelerin orada görünen bilgileri. | 21 |
| [public/stok.js](src/central/public/stok.js) | Firma panelindeki Stok ve sevkiyat ekranı: şube siparişleri, bütün şubelerin stoğu, ortak malzeme listesi. | 60 |
| [public/yonetim.js](src/central/public/yonetim.js) | Şube yönetimi ekranları. Ortak yardımcılar panel.js'ten gelir. | 90 |
| [rapor.js](src/central/rapor.js) | Web raporu: panel ve patron sayfası aynı hesabı kullanır. Tanımlar kasadaki Raporlar ekranıyla aynıdır. | 86 |
| [releases.js](src/central/releases.js) | Şubelere sürüm dağıtımı | 50 |
| [sablon.js](src/central/sablon.js) | Menü şablonu: firmanın ana menüsü (fiyat, seçenek, alerjen, reçete) burada tutulur, bağlı şubelere tek tuşla gider. | 129 |
| [satis.js](src/central/satis.js) | Satış ve faturalama: cihaz lisansı bir kez, modüller her ayın 1'inde. Resmî e-fatura burada kesilmez; numarası kayda yazılır. | 82 |
| [server.js](src/central/server.js) | Merkezin başlangıç dosyası (Docker) | 7 |
| [siparis.js](src/central/siparis.js) | Firmanın tek sipariş sayfası (/s/<adres>): müşteri şubesini seçer, o şubenin menüsünde sipariş verir. | 52 |
| [siparis/siparis.js](src/central/siparis/siparis.js) | Firmanın sipariş sayfası: semt veya şube adıyla arama, açık şubeler üstte. | 16 |
| [stok.js](src/central/stok.js) | Merkez stok: bütün şubelerin stoğu, ortak malzeme listesi, şube siparişlerinin onayı ve sevkiyat takibi. | 101 |
| [yasal.js](src/central/yasal.js) | Gizlilik ve çerez sayfası (/gizlilik). Unvan ve adres kurucu panelinden gelir; çerez listesi koddaki gerçek çerezlerdir. | 58 |
| [yonetim.js](src/central/yonetim.js) | Şube yönetimi: duyuru, kampanya, kupon, menü kopyalama, denetim, değerlendirme, destek, franchise bedeli. | 165 |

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
| [kampanya.js](src/shared/kampanya.js) | Kampanya tanımı: yüzde indirim, "3 al 2 öde" ve "alana hediye". Kasa ve merkez aynı kuralla doğrular. | 12 |
| [marka/alerjen.js](src/shared/marka/alerjen.js) | Bildirilmesi gereken 14 alerjen. Kasa, kiosk, QR menü ve merkez aynı listeyi kullanır: [anahtar, Türkçe, İngilizce]. | 12 |
| [marka/kampanya.js](src/shared/marka/kampanya.js) | Kampanya türü alanları: kasa menüsü ve merkez paneli aynı formu kullanır. | 11 |
| [marka/kopyala.js](src/shared/marka/kopyala.js) | Yazıyı panoya kopyalar. Yerel ağ adresinde (http) tarayıcı pano iznini kapatır; o zaman eski yöntemle dener. | 10 |
| [marka/secenek.js](src/shared/marka/secenek.js) | Ürün seçeneklerinin yazı hali. Kasa ve merkez aynı biçimi kullanır: "Porsiyon*: Tam, Bir buçuk +150" (* zorunlu, + birden çok seçim, +2 iki seçim). @Ayran: menü parçası, kendi stoğundan düşer. | 19 |
| [marka/simge.js](src/shared/marka/simge.js) | İnce çizgi simgeler ve logo. Her ekran aynı seti kullanır. | 24 |
| [marka/tablo.js](src/shared/marka/tablo.js) | Excel (.xlsx) veya CSV dosyasını tarayıcıda okuyup tablo yazısına çevirir. Kasa ve merkez aynı dosyayı kullanır; ek paket gerekmez. | 47 |
| [menu-page/menu.js](src/shared/menu-page/menu.js) | QR menü, web siparişi (/m/<şube>) ve kasadaki kiosk ekranı (/kiosk/) aynı sayfayı kullanır. | 246 |
| [menu-tablo.js](src/shared/menu-tablo.js) | Menü tablosunu okur ve yazar: kasadaki Excel yüklemesi ile merkezdeki menü şablonu aynı kuralı kullanır. | 51 |
| [migrate.js](src/shared/migrate.js) | Veritabanı değişikliklerini sırayla uygular | 26 |
| [musteri.js](src/shared/musteri.js) | Müşteri kartının kasa ile merkez arasında gidip gelen alanları. | 15 |
| [package.js](src/shared/package.js) | Güncelleme paketi: { files: { "yol": base64 } } içeren gzip'li JSON. Harici arşiv programı gerekmez. | 35 |
| [pin.js](src/shared/pin.js) | PIN özeti | 11 |
| [release.js](src/shared/release.js) | Sürüm numarası ve imza denetimi | 17 |
| [saat.js](src/shared/saat.js) | İleri saatli web siparişinde seçilebilecek saatler: bugün ve yarın, yarım saat arayla, şubenin sipariş saatleri içinde. | 12 |
| [util.js](src/shared/util.js) | Veritabanı bağlantısı, hata yanıtı ve iş günü | 51 |

<!-- /otomatik -->

</details>

<details>
<summary><b>Deneme kasası, Plesk, betikler ve Windows kurulumu</b></summary>

<!-- otomatik:dosya-diger -->

**`src/deneme/`**

| Dosya | Ne iş yapar | Satır |
|---|---|---|
| [server.js](src/deneme/server.js) | Merkez sunucusundaki deneme kasası: kasanın aynısı, ayrı veritabanında ve örnek verilerle. Kurucu panelinden açılır. | 57 |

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
| [rehber.js](scripts/rehber.js) | README'deki satır numaralarını ve otomatik tabloları günceller: npm run rehber   (denetim: npm run rehber -- --denetle) | 124 |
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
| Fiş basma | Sürekli | [local/printing.js:142](src/local/printing.js#L142 "export async function printLoop(") |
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
- QR Menü sitesi (qrmenu.cevikpos.com): QR Menü panelinde **ÇevikPos** sayfasından API anahtarı alınır, **Arka Ofis > QR ve Online > QR Menü sitesi** bölümüne yapıştırılır. Menü, fiyat ve tükendi bilgisi kasadan oraya gider (dakikada bir, değiştiyse); masadan verilen sipariş birkaç saniyede **Yeni sipariş** olarak gelir, onay/hazır/ödeme misafirin telefonunda görünür; garson çağrısı **Mesaj** olarak düşer. QR Menü'deki masa adları kasadakilerle aynı olmalıdır ("7" ya da "Bahçe 7").
- Arayan numara: CIDShow cihazında 64 bit `cid.dll` dosyasını `C:\ProgramData\CevikPOS\arayan` klasörüne kopyalayıp **Arka Ofis > Paket Servis > Arayan numara** bölümünden açın. Başka bir Caller ID programı gelen aramada `http://127.0.0.1:3000/api/caller?phone=05xxxxxxxxx` adresini çağırırsa ekranda arayan çıkar.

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
| Kiosk videosu | Veri klasöründe `kiosk-video` dosyası (geliştirmede proje klasöründe). Yedeğe girmez; **QR ve Online > Kiosk ve öneri** bölümünden yüklenir, kaldırılır |
| Menü ekranı takvimi | `http://KASA-IP:3000/ekran/?m=menu&e=2` ikinci ekranı açar (1-6). Saatler **Ayarlar > Genel > Menü ekranı takvimi** bölümünde |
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
- **Modüller:** Arka Ofis 12 modüle ayrılır. Stok, CRM, Personel, Alış ve Gider, Paket Servis ve Rezervasyon kapatılabilir; işletme sahibi kasadan, kurucu da şube lisansından kapatır. Kayıt silinmez; satış, alacak tahsilatı ve açık paketler sürer. Açık paketi veya bekleyen rezervasyonu olan modülü sahip kapatamaz.
- **CRM:** Müşteri kartı firmanın bütün şubelerinde ortaktır ve firma panelinden yönetilir. Kasa internetsiz de çalışır; iki yerde değişen farklı alanların ikisi de kalır, aynı alanda son ulaşan geçerlidir. Aynı telefon tek karttır. Puan ve veresiye şubenin kendi hesabıdır. Veresiye sınırı, şube merkeze izin verdiyse panelden değişir. Panel kullanıcısına **Müşteriler (CRM)** bölümünü vermek gerekir.
- **Lisanslar:** Önce **Lisanslar > Fiyatları düzenle** ile fiyatları yazın (fiyatı 0 olan satılamaz). **Lisans üret** firma, şube, cihaz sayıları (ana kasa, ek kasa, garson terminali, mutfak ekranı) ve aylık modülleri alır, kod verir ve lisans faturasını açar. Lisans tek seferliktir; deneme süresi verildiyse fatura ödenince kalkar. Aynı ekran neyin kaç firmada ve şubede olduğunu, kaç cihazın kullanıldığını gösterir.
- **Cihazlar:** Yeni cihaz ilk girişte türünü sorar ve o türde boş lisans ister. Mutfak ekranı lisansı yalnız mutfak ekranını açar; bilgisayar garson terminali olamaz. Kasa bilgisayarı ve kayıtlı cihazlar hiç durmaz; 30 gün girmeyen cihaz yerini boşaltır. Sahibi **Ayarlar > Lisans** ekranından cihaz kaldırabilir.
- **Şube kartı:** **Şubeler > Aç** lisans, cihaz, anahtar (yenile, iptal et), iç not, destek, ödeme ve yapılan işlemleri tek yerde gösterir.
- **Faturalar:** Modül faturaları her ayın 1'inde kendiliğinden çıkar, 10 gün içinde ödenir (KDV %20). 15 günden fazla gecikirse o şubenin QR menü, web sipariş, stok ve kiosk modülleri kapanır, ödeme girilince açılır. Satış, yemek platformları ve e-fatura hiç durmaz. Bu kayıt resmî fatura değildir: e-faturayı kendi programınızda kesip numarasını buraya yazın.
- **Menüyü Excel'den yükleme**, ürün fotoğrafı ve **Arka Ofis > Salon** bağlantı kodu kasadadır.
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
- Müşteri adı, telefonu, adresi ve PIN bilgisi satış aktarımıyla merkeze gitmez; adisyonda yalnız müşteri numarası vardır. Müşteri kartları ayrı kanaldan (`/api/sync/customers`) merkezdeki CRM’e gider, **Ayarlar > Genel** ekranından kapatılabilir. Web ve platform siparişi ile web rezervasyonundaki müşteri bilgisi, kasa kaydı alınca merkezden silinir. Değerlendirmede yazılan iletişim bilgisi, 6 ay geçtikten sonra gelen ilk değerlendirmede silinir.
- `migrations/` altındaki yayınlanmış dosya **değiştirilmez**, yenisi eklenir.

<a id="canli"></a>

## 20. Canlı kullanımdan önce

- **Dış bağlantılar gerçek hesapla denenmedi.** Yazarkasa, Trendyol, Yemeksepeti, Getir, Nilvera, Vigo ve CIDShow firmaların belgelerine göre yazıldı ve taklit sunucularla sınandı. Her birini önce firmanın deneme ortamında, sonra tek restoranda deneyin. İlk faturaları mali müşavire gösterin.
- Fiş yazıcısı yalnızca yazılımla sınandı; gerçek cihazda deneyin.
- **Kurulum gerçek Windows 11'de yapıldı (0.9.1).** Sonraki sürümler Wine 11 altında uçtan uca denenir. Dokunmatik ekran, yazıcı ve Windows açılışında kendiliğinden başlama her müşteride ayrıca denenmelidir.
- Restoranla KVKK ve veri işleme sözleşmesi yapın. `belgeler/` altındaki metinler taslaktır, avukata gösterin. Müşterinin silme talebi Müşteriler ekranından yapılır; eski yedeklerdeki kopya, yedek süresi dolunca silinir. Yedeğe dönülürse silme yeniden yapılmalıdır.
- **Veritabanı yurt dışındaysa (ör. Neon)** yalnız örnek veriyle deneyin. Gerçek müşteri verisi için Türkiye’de sunucu kullanın; yurt dışına aktarım KVKK 9. maddeye göre ayrıca işlem ister. Bkz. `belgeler/kvkk-aydinlatma-taslak.md`.

<a id="degisiklikler"></a>

## 21. Son değişiklikler

En yenisi üstte. Her yenilikte bir satır eklenir.

| Tarih | Ne değişti | Nerede |
|---|---|---|
| 2 Ocak 2027 (0.34.0) | İşlem kayıtları: her alandaki değişiklik kişi, saat, cihaz ve eski/yeni değeriyle yazılır; adisyonda Geçmiş düğmesi; seçilen ürünleri başka masaya taşıma | `src/local/gunluk.js`, `src/local/public/islemler.js`, `src/local/public/kayit.js`, `src/local/orders.js`, `src/local/migrations/031_islem_gunlugu.sql` |
| 2 Ocak 2027 (0.33.1) | Bütün ekranlar tarandı: kopyalama yerel ağda da çalışır, bozuk veri anlaşılır uyarı verir, telefonda alış faturası sığar; test listesi eklendi | `src/shared/marka/kopyala.js`, `src/shared/util.js`, `src/local/public/style.css`, `belgeler/test-listesi.html` |
| 2 Ocak 2027 (0.33.0) | Banka hesapları, karttan yatan karşılaştırması, çek ve senet takibi | `src/local/banka.js`, `src/local/public/banka.js`, `src/local/tedarik.js`, `src/local/migrations/030_banka_cek.sql` |
| 2 Ocak 2027 (0.32.0) | KDV istisnalı (diplomatik) satış | `src/local/istisna.js`, `src/local/public/orders.js`, `src/local/reports.js`, `src/local/migrations/029_kdv_istisnasi.sql` |
| 2 Ocak 2027 (0.31.0) | Personel yemeği hakkı; satış hedefini tutturana ödül ve personelin kendi hedefini görmesi | `src/local/personel-yemegi.js`, `src/local/personel.js`, `src/local/public/personel.js`, `src/local/public/orders.js`, `src/local/migrations/028_personel_yemegi.sql` |
| 2 Ocak 2027 (0.30.0) | Satın alma isteği, teklif karşılaştırma ve onay; dönemsel sayım raporu ve hatırlatması; dönem kapanışı | `src/local/satinalma.js`, `src/local/public/satinalma.js`, `src/local/tedarik.js`, `src/local/migrations/027_satinalma.sql` |
| 2 Ocak 2027 (0.29.0) | Bölge müdürü yetkisi: panel kullanıcısı yalnız seçilen şubelerin özetini, raporunu, personelini, görevlerini ve değerlendirmelerini görür | `src/central/firma.js` (`only`), `src/central/kullanici.js` (`REGION_PATHS`), `src/central/public/yonetim.js`, `src/central/migrations/026_bolge_muduru.sql` |
| 2 Ocak 2027 (0.28.0) | Merkezde Excel ile toplu menü: .xlsx dosyası doğrudan okunur, önce özet gösterilir, menü şablonuna yazılır; kasadaki yükleme de .xlsx açar | `src/shared/marka/tablo.js`, `src/shared/menu-tablo.js`, `src/central/sablon.js`, `src/central/public/sablon.js`, `src/local/menu-import.js` |
| 2 Ocak 2027 (0.27.0) | Masada ve pakette ayrı KDV oranı; fiş, e-fatura ve raporlar doğru oranla yazılır | `src/local/orders.js` (`channelVat`), `src/local/admin.js`, `src/local/menu-import.js`, `src/local/migrations/026_paket_kdv.sql`, `src/central/migrations/025_paket_kdv.sql` |
| 2 Ocak 2027 (0.26.0) | Sabah özeti (dün ne oldu, bugün neye bakılacak), menü kârlılık haritası ve şube karnesi | `src/central/karne.js`, `src/central/rapor.js`, `src/central/ortak/rapor.js` |
| 2 Ocak 2027 (0.25.0) | Karekodla mesai: personel şubedeki değişen kodu kendi telefonuyla okutup giriş çıkış yapar; kod 20 saniyede bir yenilenir | `src/local/mesai.js`, `src/central/personel.js`, `src/central/personel/personel.js`, `src/local/public/ekran/ekran.js`, `src/local/migrations/025_mesai_kodu.sql` |
| 2 Ocak 2027 (0.24.0) | İleri saatli web siparişi: müşteri bugün veya yarın için saat seçer, onaylanan sipariş bekler ve saatinden önce mutfağa kendiliğinden düşer; kapalıyken de alınır | `src/local/ileri.js`, `src/shared/saat.js`, `src/central/public-api.js`, `src/local/migrations/024_ileri_siparis.sql` |
| 2 Ocak 2027 (0.23.0) | Kampanya türleri: “3 al 2 öde” ve alana hediye ürün; adisyonda “Hediyeyi ekle” düğmesi, merkezden şubelere gönderme | `src/local/kampanya.js`, `src/shared/kampanya.js`, `src/shared/marka/kampanya.js`, `src/local/migrations/023_kampanya.sql` |
| 2 Ocak 2027 (0.22.0) | Satış kolaylıkları: tezgâh satışı (ödeme alınınca yeni boş adisyon), sepette “Yanına ister misiniz?” önerisi, kiosk bekleme ekranı ve videosu, salondaki menü ekranında saate göre kategori | `src/local/medya.js`, `src/local/public/ekranayar.js`, `src/local/ekran.js`, `src/shared/menu-page/menu.js` |
| 2 Ocak 2027 (0.21.0) | Görevler ve akıllı uyarılar: merkez görev verir, kasada veya telefonda biter; uyarıdan tek dokunuşla görev açılır, sınırları firma belirler | `src/local/gorev.js`, `src/central/gorev.js`, `src/central/public/gorev.js` |
| 2 Ocak 2027 (0.20.0) | Firmanın tek sipariş sayfası, web sipariş saatleri, pakette en az tutar | `src/central/siparis.js`, `src/central/siparis/`, `src/central/public/siparis.js` |
| 2 Ocak 2027 (0.19.0) | Ortak puan ve veresiye: bir şubede kazanılan puan öbüründe harcanır, borç istenen şubede ödenir; firma isterse açar | `src/central/crm.js`, `src/local/crm.js`, `src/local/migrations/021_ortak_hesap.sql` |
| 2 Ocak 2027 (0.18.0) | İzin isteği ve onayı, personelin telefondan vardiya sayfası, merkezden bütün şubelerin vardiyası | `src/local/izin.js`, `src/central/personel.js`, `src/central/personel/`, `src/central/public/personel.js` |
| 2 Ocak 2027 (0.17.0) | Merkez stok: bütün şubelerin stoğu tek tabloda, ortak malzeme listesi, şube siparişine merkez onayı, sevkiyat ve eksik teslim takibi | `src/central/stok.js`, `src/central/public/stok.js`, `src/local/merkez.js` |
| 2 Ocak 2027 (0.16.0) | Menü şablonu: firmanın menüsü, fiyatı, alerjeni ve reçetesi tek yerden yönetilir, bağlı şubelere tek tuşla gider | `src/central/sablon.js`, `src/central/public/sablon.js`, `src/local/inbox.js`, `src/shared/marka/secenek.js` |
| 2 Ocak 2027 (0.15.0) | Nakit alınca para çekmecesi açılır; gün sonu üç adımlı sihirbaz ve kart toplamı sayımı; yarım ve bir buçuk porsiyon tuşu; ürüne içindekiler, 14 alerjen ve kalori | `src/local/printing.js`, `src/local/cash.js`, `src/local/public/cash.js`, `src/local/public/orders.js`, `src/shared/marka/alerjen.js` |
| 2 Ocak 2027 (0.14.0) | Bütün ekranlar aynı tasarıma geçti: ana sayfa, mutfak, paket, kasa, menü, ayarlar, giriş; firma ve kurucu paneli, patron, kiosk, QR menü, salon ekranı | `src/local/public/`, `src/shared/menu-page/`, `src/central/public/panel.css`, `src/central/public/panel.js`, `src/central/public/yonetim.js`, `src/central/patron/index.html` |
| 2 Ocak 2027 (0.13.0) | Satış ekranı yenilendi: renkli kategori ve ürün tuşları, adet düğmeleri, hep görünen ödeme ve işlem düğmeleri, rakam tuşlu ödeme, masa alanı düğmeleri | `src/local/public/orders.js`, `src/local/public/style.css`, `src/local/public/app.js`, `src/local/public/klavye.js`, `src/local/public/kilavuz.html` |
| 2 Ocak 2027 (0.12.0) | CRM merkeze taşındı: müşteri kartı bütün şubelerde ortak, firma panelinden yönetilir | `src/central/crm.js`, `src/central/public/crm.js`, `src/local/crm.js`, `src/shared/musteri.js`, `src/local/migrations/018_crm.sql`, `src/central/migrations/017_crm.sql`, `test/crm.test.js` |
| 2 Ocak 2027 | Gizlilik ve çerez sayfası, kasada hazır KVKK metni; etkinlik siparişindeki müşteri adı artık merkeze gitmiyor | `src/central/yasal.js`, `src/local/public/admin.js`, `src/local/orders.js`, `test/yasal.test.js` |
| 2 Ocak 2027 | Arka Ofis modüllere ayrıldı; modüller kasadan ve kurucu panelinden açılıp kapanır | `src/local/public/moduller.js`, `src/local/cihaz.js`, `src/central/migrations/016_moduller.sql`, `test/modul.test.js` |
| 2 Ocak 2027 | README, yer gösteren sistem rehberine dönüştü; kodla birlikte kendini günceller | `scripts/rehber.js`, `test/rehber.test.js` |
| 2 Ocak 2027 | Sosyal medya görselleri ve paylaşım metinleri | `tanitim/sosyal/` |
| 31 Aralık 2026 | Plesk’te kurulumsuz önizleme | `src/plesk/onizleme.js`, `onizleme/` |
| 31 Aralık 2026 | Plesk kurulumu ve Node.js 20 desteği | `app.cjs`, `web.config`, `src/plesk/server.js`, `src/central/baslat.js` |
| 31 Aralık 2026 | QR Menü sitesi bağlantısı | `src/local/qrmenu/index.js` |
| 0.10.1 | Kasanın yeni tasarımı: Ana Sayfa, renkli kartlar, masa durumları | [public/app.js:65](src/local/public/app.js#L65 "VIEWS.home = {"), `src/local/public/style.css` |
| 0.10.0 | Satış ve Arka Ofis ayrıldı, Arka Ofis PIN’le açılır | `src/local/auth.js`, `src/local/migrations/017_arka_ofis.sql` |
