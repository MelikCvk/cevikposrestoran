# KVKK metinleri (TASLAK, hukuki görüş değildir)

Üç ayrı metin vardır. Hepsini yayınlamadan önce avukata okutun.

| Metin | Kimin için | Nerede |
|---|---|---|
| Gizlilik ve çerez sayfası | Firma, patron, QR menü ziyaretçisi. Veri sorumlusu: siz | Kurucu paneli > **Gizlilik metni**. Sayfa: `/gizlilik` |
| Müşteri aydınlatma metni | Restoranın müşterisi. Veri sorumlusu: restoran | Kasa > Arka Ofis > Ayarlar > Genel > **Hazır metni koy** |
| Veri işleme sözleşmesi | Siz ve restoran | [veri-isleme-sozlesmesi-taslak.md](veri-isleme-sozlesmesi-taslak.md) |

## Yayına çıkmadan önce

1. Ticari unvan, adres ve başvuru e-postasını panele yazın.
2. Sunucunun ve veritabanının hangi ülkede olduğunu yazın. Türkiye dışındaysa KVKK 9. madde gereği standart sözleşme imzalanır ve 5 iş günü içinde Kurum'a bildirilir. Gerçek müşteri verisi için Türkiye'deki sunucu en kolay yoldur; yurt dışındaki veritabanını yalnız örnek verilerle deneme için kullanın.
3. VERBİS kaydı gerekip gerekmediğini avukata veya mali müşavire sorun.
4. Her restoranla veri işleme sözleşmesi imzalayın.

## Çerez kuralı

Bugün reklam, takip ve ölçüm çerezi yoktur; bu yüzden onay penceresi gerekmez. Google Analytics, Meta pikseli veya reklam etiketi eklenirse **önce** onay penceresi yapılır, izin verilmeden hiçbiri çalıştırılmaz ve liste güncellenir (`src/central/yasal.js`).
