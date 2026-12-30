# ÇevikPOS Restoran

Restoranda kendi veritabanıyla çalışan POS. İnternet kesilince satış sürer; kayıtlar sıraya girer ve bağlantı gelince merkeze akar.

```
Kasa bilgisayarı: POS (3000) → yerel PostgreSQL → sync client ──HTTPS──► Merkez API + panel → merkez PostgreSQL
Tablet, mutfak ekranı, kiosk ──yerel ağ──► kasa            Müşteri telefonu (QR, web) ──► merkez ──► kasa
```

## Restorana kurulum (Windows 10/11, 64 bit)

1. GitHub'da **Releases** bölümünden `CevikPOS-Kurulum-x.y.z.exe` dosyasını indirin.
2. Merkez panelinde **Şubeler > Şube ekle** deyin ve çıkan şube anahtarını kopyalayın.
3. Kurulumu çalıştırın, merkez adresini ve şube anahtarını girin. Tablet bağlanacaksa ağ seçeneğini işaretleyin.
4. Masaüstündeki **CevikPOS Kasa** kısayolunu açın, işletme sahibini oluşturun; menü, masa ve personeli girin.

Node.js veya PostgreSQL kurmak gerekmez. Dosya dijital imzalı olmadığı için Windows "bilinmeyen yayıncı" uyarısı gösterir. Kod imzalama sertifikası alınınca uyarı kalkar.

- Program bilgisayar açılınca arka planda kendiliğinden başlar.
- Veri `C:\ProgramData\CevikPOS` altındadır; programı kaldırmak veriyi silmez.
- Tabletler `http://KASA-IP:3000`, kiosk `http://KASA-IP:3000/kiosk/` adresini açar. Trafik şifresizdir: misafir wifi'ından ayrı, parolalı ağ kullanın ve portu internete açmayın.
- Caller ID programı gelen aramada `http://127.0.0.1:3000/api/caller?phone=05xxxxxxxxx` adresini çağırırsa ekranda arayan çıkar.

## Merkez sunucu

Docker kurulu bir Linux sunucu ve ona yönlenen bir alan adı gerekir.

```
git clone https://github.com/MelikCvk/cevikposrestoran && cd cevikposrestoran/sunucu
cp .env.ornek .env      # alan adını ve iki şifreyi yazın
docker compose up -d --build
```

Panel `https://alan-adı` adresinde açılır (kullanıcı adı serbest, şifre `PANEL_SIFRE`). HTTPS sertifikası kendiliğinden alınır. Günlük yedekler `yedek` biriminde tutulur; sunucu bozulmasına karşı düzenli olarak başka yere kopyalayın.
Yedekten dönüş: `docker compose exec merkez node scripts/yedek.js geri /yedek/DOSYA --merkez`, ardından `docker compose restart merkez`.
Güncelleme: `git pull && docker compose up -d --build`. **Önce merkez, sonra şubeler güncellenir.**

## Şubelere güncelleme gönderme

1. `package.json` içindeki sürümü artırın.
2. `npm run yayinla -- https://merkez-adresi "Neler değişti"`
3. Sürüm önce **pilot** şubelere gider. Sorunsuzsa panelde **Güncellemeler > Tüm şubeler** seçin.

Şube internete bağlanınca sürümü indirir (yarım kalırsa devam eder), imzasını doğrular, kasa kapalıyken ve açık adisyon yokken kurar. Önce yedek alınır; yeni sürüm açılmazsa veri dahil eski hâline döner ve panelde görünür.

İlk yayında `~/.cevikpos/yayinci-ozel-anahtar.pem` oluşur. **Bu dosyayı USB belleğe yedekleyin, kimseyle paylaşmayın.** Kaybolursa şubelere uzaktan güncelleme gönderilemez, çalınırsa sizin adınıza sürüm imzalanabilir. Node.js, PostgreSQL ve başlatıcı uzaktan güncellenmez; bunlar için yeni kurulum dosyası üstüne kurulur.

## Yedek

Kasa her gün ve her kasa kapanışından sonra yedek alır, son 21 yedeği saklar. **Ayarlar > İkinci yedek klasörü** ile USB diske de kopyalanır; disk arızasına karşı bunu mutlaka ayarlayın. Yedekler müşteri bilgisi içerir. Geri dönüş aynı ekrandadır ve önceki veritabanını silmez.

## Özellikler

| Alan | Neler var |
|---|---|
| Satış | Masa, gel-al, paket; porsiyon/ekstra, not, tutarla veya ürün seçerek bölme, taşıma, birleştirme, indirim, ikram, iptal, tükendi |
| Ödeme | Nakit, kart, yemek kartı, online, veresiye, puan; iade ve düzeltme |
| Mutfak | İstasyonlu mutfak ekranı, kategori bazında ağ yazıcısı, hazırlama süresi |
| Paket | Müşteri ve adres kaydı, kurye ve kurye hesabı, teslimat durumu, haritada adres, arayan ekranı |
| Müşteri | Veresiye sınırı ve tahsilatı (otelde oda hesabı için "Oda 101" adıyla müşteri açın), puan, geçmiş, rezervasyon, etkinlik/catering teklifi ve kapora |
| Sipariş kanalı | Türkçe/İngilizce menü, masada QR, web'den gel-al/paket, kiosk, platformlar için sipariş API'si |
| Stok | Reçeteden düşüm, alış, fire, sayım, ortalama maliyet, kritik stok, ürün maliyet oranı |
| Yönetim | Rol bazında **Yapabilir / Onayla yapar / Yapamaz**, kasa açılış/kapanış, işlem kaydı, mesai, kampanya |
| Rapor | Gün sonu, tarih aralığı, saat, personel, kategori, kanal, KDV, uyarılar, ertesi gün tahmini, Excel (CSV), muhasebe dosyası, yazarkasa fişi işlenmeyen adisyonlar |
| Merkez | Şube karşılaştırma, toplu fiyat değiştirme, şube/anahtar yönetimi, sürüm dağıtımı |

### Satış ve destek için

- **Patron sayfası (`/patron/`):** Restoran sahibi cirosunu telefondan görür, hiçbir şeyi değiştiremez. Hesap panelde **Patronlar** bölümünden açılır.
- **Abonelik:** Panelde **Abonelikler** ücreti, ödenen son günü ve alınan ödemeleri tutar. Son 7 günde kasada yalnızca sahibine uyarı çıkar. Süre dolunca satış durmaz; **Şubeler > Düzenle > Etkin** kapatılırsa merkez aktarımı ve QR menü kesilir, kasa çalışmayı sürdürür.
- **Menüyü Excel'den yükleme**, ürün fotoğrafı ve **Ayarlar > Garson tableti** bağlantı kodu kasadadır.
- **Kılavuz:** Kasada sağ üstteki **Yardım**. Kurulum günü için `belgeler/restorana-kurulum-listesi.md`.

### Platform entegrasyonu

Panelde şubeye **Entegrasyon** anahtarı oluşturun. Köprü yazılımı siparişi şöyle gönderir (tutarlar kuruş):

```
POST /api/integration/orders      Authorization: Bearer ri_...
{ "source": "yemeksepeti", "external_ref": "12345", "type": "delivery", "name": "Ali", "phone": "05321234567",
  "address": "...", "prepaid": true, "items": [{ "name": "Lahmacun", "qty": 2, "price": 15500, "note": "" }] }
GET  /api/integration/orders/<id>         → status: pending | accepted | rejected, delivery_status
POST /api/integration/orders/<id>/cancel  → platform iptali; sonuç yukarıdaki durumdan okunur
GET  /api/integration/menu                → fiyat ve tükenen ürünler (sold_out)
```

Aynı `external_ref` ikinci kez sipariş açmaz. Ürünler menüdeki adla eşleşir; porsiyonu zorunlu üründe ilk seçenek alınır, seçim ayrıntısını `note` alanına yazın. Yemeksepeti, Getir, Trendyol ve Migros'un kendi API'lerine bağlanan köprü, bu firmalardan iş ortağı erişimi alınınca yazılacaktır.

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
- Müşteri adı, telefonu, adresi ve PIN bilgisi satış aktarımıyla merkeze gitmez. Web ve platform siparişindeki müşteri bilgisi, kasa siparişi işleyince merkezden silinir.
- `migrations/` altındaki yayınlanmış dosya **değiştirilmez**, yenisi eklenir.

## Canlı kullanımdan önce

- **Yazarkasa (ÖKC) ve e-belge bağlantısı yok.** Program yalnızca elle girilen fiş numarasını izler. Yasal belge restoranın mevcut yazarkasasından kesilmeli. Entegrasyon için cihaz markası seçilip üreticiyle anlaşılmalı, mali müşavire danışılmalı.
- Fiş yazıcısı yalnızca yazılımla sınandı; gerçek cihazda deneyin.
- **Kurulum gerçek bir Windows bilgisayarda henüz denenmedi.** Windows programları Wine 11 altında uçtan uca sınandı; açılışta otomatik başlama, hizmet hesabı, klasör izinleri ve güvenlik duvarı kuralı sınanamadı. GitHub Actions içindeki `windows` işi bunları dener. Restorandan önce o iş yeşil olmalı veya kurulum boş bir bilgisayarda denenmeli.
- Restoranla KVKK ve veri işleme sözleşmesi yapın. `belgeler/` altındaki metinler taslaktır, avukata gösterin. Müşterinin silme talebi Müşteriler ekranından yapılır; eski yedeklerdeki kopya, yedek süresi dolunca silinir. Yedeğe dönülürse silme yeniden yapılmalıdır.
