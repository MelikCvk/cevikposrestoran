# Çalışma kuralları

- `README.md` bu projenin sistem rehberidir: neyin nerede olduğunu dosya ve satırla gösterir. Bir şey ararken önce oraya bakın.
- **Her değişiklikle birlikte README de güncellenir.** Aynı commit içinde:
  1. Yeni ekran, pencere, ayar, tablo, adres veya dosya eklendiyse ilgili bölüme satır ekleyin ("Nereyi değiştireceğim?", "Ekran haritası", "Hata nerede?").
  2. "Son değişiklikler" tablosunun en üstüne tarih, ne değişti ve nerede olduğunu yazın.
  3. `npm run rehber` çalıştırın. Satır numaralarını ve `otomatik` işaretli tabloları o yazar; elle düzenlemeyin.
  4. `npm test` çalıştırın; rehber eskiyse hata verir.
- Kod içindeki bir yere bağlantı şöyle yazılır: `[[src/local/orders.js|function addItem(]]`. Araç bunu dosya ve satır bağlantısına çevirir.
- Yayınlanmış migration dosyaları değiştirilmez; yeni numarayla yeni dosya açılır.
- Şifre, anahtar ve `.env` depoya konmaz.
