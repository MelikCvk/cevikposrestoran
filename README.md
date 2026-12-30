# Restoran POS

Restoranda yerel veritabanıyla çalışan POS ve verileri merkeze aktaran sync client.
İnternet kesilince satış sürer, kayıtlar sırada bekler.

```
Restoran PC: POS (3000) → yerel PostgreSQL → sync client ──HTTPS──► Merkez API + panel (4000) → merkez PostgreSQL
```

## Çalıştırma

Gerekenler: Node.js 22.9+ ve PostgreSQL 14+ (Docker varsa `docker compose up -d` yeterli).

```
npm install
npm run setup     # veritabanları, örnek menü, .env
npm run dev       # POS + merkez + sync client
```

- POS: http://127.0.0.1:3000 (ilk açılışta işletme sahibini oluşturur)
- Merkez panel: http://127.0.0.1:4000 (kullanıcı adı serbest, şifre `.env` içindeki `PANEL_PASSWORD`)

PostgreSQL adresiniz farklıysa `npm run setup` öncesinde `PG_ADMIN_URL` ortam değişkenini verin.

| Komut | İş |
|---|---|
| `npm test` | Testler (geçici veritabanı açıp siler) |
| `npm run restoran:ekle -- "Ad"` | Merkeze restoran ekler, API anahtarını bir kez gösterir |
| `npm run pos` / `sync` / `merkez` | Parçaları tek tek çalıştırır |

## Neler var

- Masa ve gel-al adisyonu, porsiyon/ekstra, ürün notu, parçalı ödeme, masa taşıma ve birleştirme
- PIN'li personel girişi; her işlem rol bazında **Yapabilir / Onayla yapar / Yapamaz**
- İptal, ikram, indirim, iade ve ödeme türü düzeltme; değiştirilemeyen işlem kaydı
- Kasa açılış/kapanış, para giriş/çıkışı, sayım farkı, gün sonu raporu
- Ağ fiş yazıcısı (ESC/POS, port 9100), kategori bazında yazıcı; hesap fişi için bilgisayarın kendi yazıcısı
- Merkez panelinde ciro, iptal, ikram, indirim, kasa farkı ve şube sürümü

## Temel kurallar

- Tutarlar kuruş cinsinden tam sayıdır. İş günü saat 05:00'te döner.
- Kayıt silinmez. İade, eksi tutarlı ayrı bir ödeme satırıdır.
- Her değişiklik satışla aynı işlemde `outbox` kuyruğuna yazılır. Merkez tekrar gelen kaydı çoğaltmaz, eski kayıtla yeniyi ezmez. PIN bilgisi merkeze gitmez.
- Günde bir kez son 7 günün tahsilatı merkezle karşılaştırılır, fark varsa o gün yeniden gönderilir.
- Veritabanı değişiklikleri `migrations/` altında numaralıdır ve açılışta kendiliğinden uygulanır. **Yayınlanmış dosya değiştirilmez, yenisi eklenir.** Önce merkez, sonra şubeler güncellenir.

## Yerel ağdaki tablet ve bilgisayarlar

İlk kurulumu kasa bilgisayarında bitirin, sonra `.env` içinde `POS_HOST=0.0.0.0` yapıp yeniden başlatın. Diğer cihazlar `http://KASA-IP:3000` adresini açar. Trafik şifresizdir: misafir wifi'ından ayrı, parolalı bir ağ kullanın ve portu internete açmayın.

## Gerçek restorandan önce tamamlanacaklar

- Yazarkasa (ÖKC) / e-belge entegrasyonu ve mali uyum
- Windows kurulum paketi, otomatik başlatma, otomatik güncelleme
- Yerel veritabanı için otomatik yedek
- Gerçek fiş yazıcısıyla deneme
- Merkez için HTTPS, giriş denemesi sınırı, KVKK ve veri aktarım sözleşmesi
