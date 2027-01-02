// Modül listesi: kasadaki bütün bölümler burada tanımlıdır. Menü, sekmeler, aç/kapa ekranı ve sunucu kilidi buradan okur.
// views: modülün sekmeleri (app.js > VIEWS). core: kapatılamaz. license: ayrı satılan modülün fiyat listesindeki anahtarı.
export const MODULES = [
  { key: 'cash', label: 'Kasa', text: 'Gün sonu, yazarkasa ve e-Fatura.', tone: 'yesil', icon: 'cash', views: ['report', 'cashset'], core: true },
  { key: 'menu', label: 'Menü', text: 'Ürünler, fiyatlar ve kampanyalar.', tone: 'turuncu', icon: 'menu', views: ['menu'], core: true },
  { key: 'stock', label: 'Stok', text: 'Malzeme, reçete, depo ve sayım.', tone: 'mavi', icon: 'stock', views: ['stock'], license: true, closing: 'Satış sürer. Stok ekranı ve stok girişi kapanır.' },
  { key: 'crm', label: 'Müşteri (CRM)', text: 'Müşteri kaydı, puan, veresiye ve sadakat.', tone: 'mavi', icon: 'customers', views: ['crm', 'loyalty'], closing: 'Adisyona müşteri eklenemez; puan ve yeni veresiye durur.' },
  { key: 'staff', label: 'Personel', text: 'Yetkiler, vardiya, mesai ve bordro.', tone: 'mor', icon: 'staff', views: ['staff', 'people'], keep: ['people'], closing: 'Vardiya, puantaj ve bordro kapanır. Kullanıcı ve yetki ekranı açık kalır.' },
  { key: 'finance', label: 'Alış ve Gider', text: 'Alış, tedarikçi, gider, banka ve çek.', tone: 'yesil', icon: 'office', views: ['office', 'bank'], closing: 'Yeni alış ve gider girilemez.' },
  { key: 'delivery', label: 'Paket Servis', text: 'Kurye firması ve arayan numara.', tone: 'yesil', icon: 'delivery', views: ['delset'], closing: 'Kasadan yeni paket açılmaz. Platformdan paket gelirse ekran kendiliğinden görünür.' },
  { key: 'reservations', label: 'Rezervasyon', text: 'Masa ayırma ve bekleyen misafirler.', tone: 'mor', icon: 'reservations', views: ['bookings'], closing: 'Yeni rezervasyon alınmaz; web menüdeki talep formu da kapanır.' },
  { key: 'tables', label: 'Salon', text: 'Masalar, bölümler ve garson tabletleri.', tone: 'turuncu', icon: 'tables', views: ['layout'], core: true },
  { key: 'online', label: 'QR ve Online', text: 'QR menü, web sipariş ve kiosk.', tone: 'mavi', icon: 'link', views: ['online'], core: true },
  { key: 'reports', label: 'Raporlar', text: 'Tarih aralığına göre satışlar.', tone: 'mavi', icon: 'analysis', views: ['analysis'], core: true },
  { key: 'log', label: 'Kayıtlar', text: 'Kim, ne zaman, ne yaptı.', tone: 'gri', icon: 'report', views: ['log'], core: true },
  { key: 'system', label: 'Ayarlar', text: 'Genel, yazıcılar, modüller, yedek ve lisans.', tone: 'gri', icon: 'settings', views: ['general', 'modules', 'printers', 'backup', 'license'], core: true },
];
export const CLOSABLE = MODULES.filter((m) => !m.core).map((m) => m.key);
// Lisans: stok gibi satılanlar s.modules listesinde olmalı, temel modüller s.closed_modules listesinde olmamalı.
export const licensed = (s, key) => (CLOSABLE.includes(key) && !MODULES.find((m) => m.key === key).license ? !s?.closed_modules?.includes(key) : !Array.isArray(s?.modules) || s.modules.includes(key));
export const moduleOpen = (s, key) => MODULES.some((m) => m.key === key && m.core) || (licensed(s, key) && !s?.modules_off?.includes(key));
