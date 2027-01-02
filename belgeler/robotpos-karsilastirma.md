# RobotPOS karşılaştırması

RobotPOS'un herkese açık belgeleri ve tanıtım sayfalarıyla karşılaştırma. Ürünü kullanarak değil, belgeden yapıldı; sayfalarda yazmayan özellik burada görünmez.

Kaynak: [ürünler](https://docs.robotpos.com/urunler), [entegrasyonlar](https://docs.robotpos.com/entegrasyonlar), kılavuzlar ([Infinia](https://docs.robotpos.com/klavuz-infinia), [merkezi menü](https://docs.robotpos.com/klavuz-cpm), [ERP](https://docs.robotpos.com/klavuz-iqerp), [üretim](https://docs.robotpos.com/klavuz-iquretim), [sevkiyat](https://docs.robotpos.com/klavuz-iqsiparissevkiyat), [depo](https://docs.robotpos.com/klavuz-iqdys)), [denetim](https://docs.robotpos.com/urunler/denetim), [İK](https://www.robotpos.com/air-series/air-hr), [e-Adisyon](https://www.robotpos.com/e-adisyon), [menü ekranı](https://www.robotpos.com/air-series/air-menuboard), [franchise](https://www.robotpos.com/manager-series/franchise-manager).

## Bizde de var

| Alan | Neler |
|---|---|
| Satış | Masa, gel-al, paket, bölme, taşıma, birleştirme, not, indirim, ikram, iptal, arama*, barkod ve terazi etiketi*, kiloyla satış*, menü (kombo)*, servis sırası ve marş*, kalan porsiyon*, kişi sayısı*, garson değiştirme*, fiyat değiştirme*, kanala göre fiyat ve ürün* |
| Ödeme | Nakit, kart, yemek kartı, veresiye, puan, döviz*, önceden yüklenen kart* |
| Müşteri | Puan, kupon ve hediye çeki*, seviye*, damga kartı*, doğum günü listesi*, müşteri kartı* |
| Ekran | Mutfak, servise hazır bildirimi*, müşteri ekranı*, sipariş numarası ekranı*, menü ekranı*, kiosk, QR menü |
| Rezervasyon | Masa, etkinlik, web'den talep*, bekleme listesi* |
| Stok ve üretim | Reçete, alış, fire, sayım, toplu sayım*, yarı mamul üretimi*, parçalama*, sipariş önerisi*, şubeler arası istek ve sevkiyat* |
| Finans | Tedarikçi cari hesabı*, alış ve iade faturası*, gider*, kâr zarar özeti*, muhasebe dosyası |
| Personel | Giriş çıkış, vardiya planı*, puantaj ve hakediş*, avans*, demirbaş ve zimmet*, kontrol listesi* |
| Merkez | Toplu fiyat, menü kopyalama*, duyuru, kampanya ve kupon gönderme*, denetim formu*, müşteri değerlendirmesi*, destek talebi*, franchise bedeli*, satış verisi API'si* |
| Çağrı merkezi | Operatör şubenin web menüsünden paket siparişi girer, sipariş o şubenin kasasına düşer. Ayrı bir çağrı merkezi ekranı yoktur |
| Bağlantı (gerçek hesapla denenmedi) | Yemeksepeti, GetirYemek, Trendyol Go, Vigo, Beko yazarkasa, Nilvera e-Fatura, e-Arşiv ve e-Adisyon* |

\* 0.8.0 ile geldi.

## Firma anlaşması veya belgesi gerekiyor

- **Platform:** Migros Yemek, Fuudy, Getir Çarşı, Yemeksepeti Mahalle, Trendyol Market, Hepsi Ekspres
- **Yazarkasa:** Ingenico, Hugin, Profilo ve diğer markalar
- **Muhasebe:** Logo, e-Logo, SAP, Mikro, Oracle, Luca (bugün dosyayla aktarılır)
- **Ödeme ve sadakat:** Paycell, FastPay, Paye, N Kolay, Gastropay, Hopi, Zubizu, Trumore, Omerd
- **Kurye:** Paket Taxi, Hemen Yolda, Paketle, PackUpp
- **Diğer:** Restajet, Ticimax, Hazır Al, Bonobo, Nescafe QR, servis robotu, arabaya servis donanımı, havalimanı sistemleri, SMS ve e-posta (e-postayla rapor dahil)

## 0.22.0 - 0.33.0 ile eklendi

- Kiosk videosu ve önerileri, menü ekranı takvimi
- “3 al 2 öde” ve hediye ürün kampanyası, ileri saatli web siparişi
- Karekodla mesai (konum denetimi yok)
- Sabah özeti, menü kârlılık haritası, şube karnesi
- Masada ve pakette ayrı KDV, merkezde Excel ile toplu menü
- Bölge müdürü yetkisi
- Satın alma isteği, teklif ve onay; dönemsel sayım raporu; dönem kapanışı
- Personel yemeği hakkı, satış hedefi ödülü
- KDV istisnalı (diplomatik) satış
- Banka hesapları, karttan yatan karşılaştırması, çek ve senet

## 0.9.0 ile eklendi

- Bir şubede birden çok depo, depolar arası taşıma ve el terminaliyle barkodlu sayım/fire
- Merkezden personel, yetki, yazıcı ve ayar gönderme (şube izin verirse; sahip hesabına dokunulmaz)
- Merkez panelinde bölüm yetkili kullanıcılar ve işlem kaydı
- Müşterinin bakiyesini telefondan görmesi (merkeze ad ve telefon gitmez)
- Kontrol listesi ve denetimde fotoğraf
- Bordro: SGK, işsizlik, gelir ve damga vergisi, asgari ücret istisnası, pusula ve muhasebeci dosyası

Bordronun sınırları: emekli çalışan, engellilik indirimi, BES, icra ve yemek/yol istisnası hesaplanmaz. SGK bildirgesi ve muhtasar beyanı verilmez. Vergi dilimleri her yıl sahibi tarafından onaylanır.

## Bilerek eklenmedi

**Servis, kuver ve masa ücreti.** 30 Ocak 2026'dan beri yasak: [Ticaret Bakanlığı duyurusu](https://ticaret.gov.tr/haberler/ticaret-bakanligi-tarafindan-fiyat-etiketi-yonetmeliginde-degisiklik-yapildi).
