# ÇevikPOS Restoran

Restoranda kendi veritabanıyla çalışan POS. İnternet kesilince satış sürer; kayıtlar sıraya girer ve bağlantı gelince merkeze akar.

```
Kasa bilgisayarı: POS (3000) → yerel PostgreSQL → sync client ──HTTPS──► Merkez API + panel → merkez PostgreSQL
Tablet, mutfak ekranı, kiosk ──yerel ağ──► kasa            Müşteri telefonu (QR, web) ──► merkez ──► kasa
```

## Restorana kurulum (Windows 10/11, 64 bit)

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

## Merkez sunucu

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

**Elle kurulum:** Boş bir Ubuntu 24.04 sunucu (VPS) ve ona yönlenen bir alan adı gerekir. Depo gizli olduğu için sunucuya önce salt okunur bir GitHub anahtarı (Deploy key) tanımlanır.

```
git clone git@github.com:MelikCvk/cevikposrestoran.git && cd cevikposrestoran
sudo bash sunucu/kur.sh merkez.alanadi.com
```

Betik Docker'ı kurar, şifreleri üretip `sunucu/.env` dosyasına yazar ve programı açar.

**Kurucu paneli** `https://alan-adı/kurucu/` adresindedir: firma, şube, lisans, anahtar, abonelik, destek ve sürüm (kullanıcı adı serbest, şifre `PANEL_SIFRE`). **Firma paneli** `https://alan-adı` adresidir; müşterinin ofisi, sizin **Kullanıcılar** ekranında firmasını seçerek açtığınız hesapla girer ve yalnız kendi şubelerini görür. Oturum 12 saat sürer. HTTPS sertifikası kendiliğinden alınır. Günlük yedekler `yedek` biriminde tutulur; sunucu bozulmasına karşı düzenli olarak başka yere kopyalayın.
Yedekten dönüş: `docker compose exec merkez node scripts/yedek.js geri /yedek/DOSYA --merkez`, ardından `docker compose restart merkez`.
**Deneme kasası ve Windows kurulumu:** Kurucu panelinde **Deneme ve kurulum** ekranındadır. Deneme kasası, kasanın aynısıdır; aynı sunucuda `https://ALAN_ADI:8443` adresinde, kendi veritabanında örnek verilerle çalışır ve yalnız panelden alınan bağlantıyla açılır. Sunucu sağlayıcınızın güvenlik duvarında 8443 numaralı kapı da açık olmalıdır. Windows kurulum dosyası (`.exe` veya `.zip`) aynı ekrandan yüklenir, müşteriye verilecek indirme bağlantısı orada görünür.

Güncelleme: `git pull && sudo bash sunucu/kur.sh`. **Önce merkez, sonra şubeler güncellenir.**

## Şubelere güncelleme gönderme

1. `package.json` içindeki sürümü artırın.
2. `npm run yayinla -- https://merkez-adresi "Neler değişti"`
3. Sürüm önce **pilot** şubelere gider. Sorunsuzsa panelde **Güncellemeler > Tüm şubeler** seçin.

Şube internete bağlanınca sürümü indirir (yarım kalırsa devam eder), imzasını doğrular, kasa kapalıyken ve açık adisyon yokken kurar. Önce yedek alınır; yeni sürüm açılmazsa veri dahil eski hâline döner ve panelde görünür.

İlk yayında `~/.cevikpos/yayinci-ozel-anahtar.pem` oluşur. **Bu dosyayı USB belleğe yedekleyin, kimseyle paylaşmayın.** Kaybolursa şubelere uzaktan güncelleme gönderilemez, çalınırsa sizin adınıza sürüm imzalanabilir. Node.js, PostgreSQL ve başlatıcı uzaktan güncellenmez; bunlar için yeni kurulum dosyası üstüne kurulur.

## Yedek

Kasa her gün ve her kasa kapanışından sonra yedek alır, son 21 yedeği saklar. **Ayarlar > Genel > İkinci yedek klasörü** ile USB diske de kopyalanır; disk arızasına karşı bunu mutlaka ayarlayın. Yedekler müşteri bilgisi içerir. Geri dönüş aynı ekrandadır ve önceki veritabanını silmez.

## Özellikler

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

## Geliştirme

Node.js 22.9+ ve PostgreSQL 14+ gerekir (`docker compose up -d` PostgreSQL'i açar).

```
npm install
npm run setup     # veritabanları, örnek menü, .env
npm run dev       # POS http://127.0.0.1:3000, merkez http://127.0.0.1:4000
npm test
```

| Komut | İş |
|---|---|
| `npm run restoran:ekle -- "Ad"` | Merkeze şube ekler, anahtarı bir kez gösterir |
| `npm run yedekle` / `npm run geri-yukle -- dosya` | Elle yedek ve geri dönüş |
| `node windows/deneme.mjs` | Kurulu kasayı uçtan uca dener (GitHub Actions her gönderimde Windows'ta çalıştırır) |

`v0.3.0` gibi bir etiket gönderilince kurulum dosyası Releases bölümüne eklenir.

## Temel kurallar

- Tutarlar kuruş cinsinden tam sayıdır. İş günü saat 05:00'te döner.
- Satış kaydı silinmez. İade, eksi tutarlı ayrı bir satırdır.
- Her değişiklik satışla aynı işlemde `outbox` kuyruğuna yazılır. Merkez tekrar gelen kaydı çoğaltmaz, eskiyle yeniyi ezmez. Günde bir kez son 7 günün tahsilatı karşılaştırılır.
- Müşteri adı, telefonu, adresi ve PIN bilgisi satış aktarımıyla merkeze gitmez. Web ve platform siparişi ile web rezervasyonundaki müşteri bilgisi, kasa kaydı alınca merkezden silinir. Değerlendirmede yazılan iletişim bilgisi, 6 ay geçtikten sonra gelen ilk değerlendirmede silinir.
- `migrations/` altındaki yayınlanmış dosya **değiştirilmez**, yenisi eklenir.

## Canlı kullanımdan önce

- **Dış bağlantılar gerçek hesapla denenmedi.** Yazarkasa, Trendyol, Yemeksepeti, Getir, Nilvera, Vigo ve CIDShow firmaların belgelerine göre yazıldı ve taklit sunucularla sınandı. Her birini önce firmanın deneme ortamında, sonra tek restoranda deneyin. İlk faturaları mali müşavire gösterin.
- Fiş yazıcısı yalnızca yazılımla sınandı; gerçek cihazda deneyin.
- **Kurulum gerçek Windows 11'de yapıldı (0.9.1).** Sonraki sürümler Wine 11 altında uçtan uca denenir. Dokunmatik ekran, yazıcı ve Windows açılışında kendiliğinden başlama her müşteride ayrıca denenmelidir.
- Restoranla KVKK ve veri işleme sözleşmesi yapın. `belgeler/` altındaki metinler taslaktır, avukata gösterin. Müşterinin silme talebi Müşteriler ekranından yapılır; eski yedeklerdeki kopya, yedek süresi dolunca silinir. Yedeğe dönülürse silme yeniden yapılmalıdır.
