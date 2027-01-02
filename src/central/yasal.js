// Gizlilik ve çerez sayfası (/gizlilik). Unvan ve adres kurucu panelinden gelir; çerez listesi koddaki gerçek çerezlerdir.
import express from 'express';
import { HttpError } from '../shared/util.js';

// Yeni çerez veya tarayıcı kaydı eklenirse buraya da yazılır (test/yasal.test.js denetler).
export const COOKIES = [
  ['panel', 'Zorunlu', 'Firma ve yönetim paneline girişi açık tutar.', '12 saat'],
  ['patron', 'Zorunlu', 'Patron ekranına girişi açık tutar.', '30 gün'],
  ['personel', 'Zorunlu', 'Personelin kendi telefonunda vardiya sayfasını açık tutar (tarayıcı kaydı).', 'Silinene kadar'],
  ['deneme', 'Zorunlu', 'Deneme kasasına izinli girişi tanır.', '30 gün'],
  ['pos_session', 'Zorunlu', 'Kasada PIN ile girişi açık tutar.', '16 saat'],
  ['pos_cihaz', 'Zorunlu', 'Kasaya bağlanan tablet veya bilgisayarı tanır.', '400 gün'],
  ['dil', 'İşlevsel', 'QR menüde seçtiğiniz dili hatırlar (tarayıcı kaydı).', 'Siz silene kadar'],
  ['ekran-klavyesi, mutfak-istasyon, pin-…', 'İşlevsel', 'Kasada klavye ve mutfak ekranı tercihini, PIN’in kendisini değil yalnız kaç rakam olduğunu hatırlar (tarayıcı kaydı).', 'Siz silene kadar'],
];
const KINDS = [['Zorunlu', 'Giriş ve güvenlik için gerekir, kapatılamaz.'], ['İşlevsel', 'Yalnız sizin yaptığınız seçimi hatırlar.'], ['Performans', 'Ziyaret ölçümü yapılmaz.'], ['Pazarlama', 'Reklam veya takip çerezi yoktur.']];
const FIELDS = { title: [150, 'ticari unvan'], address: [300, 'adres'], email: [120, 'e-posta'], kep: [120, 'KEP adresi'], host: [150, 'sunucu sağlayıcı'] };
const read = async (db) => JSON.parse((await db.query(`select value from central_settings where key = 'legal'`)).rows[0]?.value ?? '{}');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const list = (...x) => `<ul>${x.filter(Boolean).map((t) => `<li>${t}</li>`).join('')}</ul>`;

function page(d) {
  const ready = d.title && d.address && d.email; const who = ready ? esc(d.title) : 'ÇevikPOS';
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Gizlilik ve çerezler | ÇevikPOS</title><link rel="icon" href="/marka/ikon.svg"><link rel="stylesheet" href="/marka/marka.css">
<style>body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 var(--font)}main{max-width:780px;margin:0 auto;padding:28px 20px 60px}h1{font-size:30px;line-height:1.2}h2{font-size:20px;margin:34px 0 8px}li{margin:4px 0}.kay{overflow-x:auto}table{border-collapse:collapse;width:100%;background:var(--card)}th,td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--line);vertical-align:top}.soluk{color:var(--muted)}td:first-child{overflow-wrap:anywhere}</style></head><body><main>
<h1>Gizlilik ve çerez aydınlatma metni</h1>
<p>Bu metin; ÇevikPOS firma ve patron panelleri, deneme kasası ve QR menü sayfaları için, 6698 sayılı Kişisel Verilerin Korunması Kanunu’nun (KVKK) 10. maddesine göre hazırlanmıştır.</p>
<h2>1. Veri sorumlusu</h2>${ready ? list(`<b>${who}</b>`, esc(d.address), esc(d.email), d.kep && `KEP: ${esc(d.kep)}`) : '<p>Veri sorumlusu bilgileri henüz girilmedi.</p>'}
<p>QR menüden sipariş veya rezervasyon verdiğinizde <b>veri sorumlusu o restorandır</b>; ${who} veriyi restoran adına işler. Restoranın kendi aydınlatma metni sipariş ekranındadır.</p>
<h2>2. Hangi verileri, neden işliyoruz?</h2><div class="kay"><table><tr><th>Kimin</th><th>Veri</th><th>Amaç ve hukuki sebep</th></tr>
<tr><td>Restoran personeli</td><td>Ad, görev, vardiya, mesai saati ve izin isteği</td><td>İş sözleşmesinin yürütülmesi (KVKK 5/2-c)</td></tr>
<tr><td>Firma yetkilisi, patron, panel kullanıcısı</td><td>Ad, kullanıcı adı, telefon, yapılan işlem ve zamanı</td><td>Hizmeti vermek (KVKK 5/2-c), hesap güvenliği (5/2-f), fatura (5/2-ç)</td></tr>
<tr><td>Restoran personeli</td><td>Ad, rol, kasadaki işlem kaydı</td><td>Restoran adına işlenir</td></tr>
<tr><td>QR menü ve web sipariş müşterisi</td><td>Ad, telefon, adres, sipariş ve notu; yazarsa değerlendirme ve iletişim bilgisi</td><td>Restoran adına, siparişi ulaştırmak için işlenir</td></tr>
<tr><td>Restoranın kayıtlı müşterisi</td><td>Ad, telefon, adres, doğum günü, not, sipariş geçmişi, puan ve veresiye özeti</td><td>Restoran adına, müşteri kaydını şubelerinde ortak tutmak için işlenir</td></tr>
<tr><td>Bütün ziyaretçiler</td><td>IP adresi</td><td>Kötüye kullanımı önlemek (5/2-f)</td></tr></table></div>
<h2>3. Ne kadar saklıyoruz?</h2>${list('Web siparişinin iletimi için tutulan ad, telefon ve adres, sipariş restoranın kasasında işlenince silinir.', 'Restoranın müşteri kaydı, restoran veya müşteri silinmesini isteyene kadar saklanır.', 'Değerlendirmeye yazılan iletişim bilgisi 180 gün sonra silinir.', 'Panel işlem kaydı 1 yıl sonra silinir.', 'Fatura ve satış kayıtları kanunlardaki süre boyunca saklanır.')}
<h2>4. Kimlere aktarıyoruz?</h2>${list(d.host ? `Sunucu hizmeti: ${esc(d.host)}.` : 'Sunucunun barındırıldığı hizmet sağlayıcı.', 'Siparişi verdiğiniz restoran.', 'Kanunen istendiğinde yetkili kurumlar.')}${d.abroad ? '<p>Sunucu Türkiye dışındadır. Yurt dışına aktarım KVKK’nın 9. maddesine göre yapılır.</p>' : ''}<p>Kişisel veriler satılmaz, reklam amacıyla paylaşılmaz.</p>
<h2 id="cerezler">5. Çerezler</h2><p>Reklam, sosyal medya ve ziyaret ölçüm çerezi kullanmıyoruz. Yalnız aşağıdakiler var; bunlar istediğiniz işlem için gerektiğinden ayrıca onay penceresi çıkmaz.</p>
<div class="kay"><table><tr><th>Tür</th><th>Sayı</th><th>Açıklama</th></tr>${KINDS.map(([k, t]) => `<tr><td>${k}</td><td>${COOKIES.filter((c) => c[1] === k).length}</td><td>${t}</td></tr>`).join('')}</table></div><br>
<div class="kay"><table><tr><th>Ad</th><th>Tür</th><th>Ne işe yarar</th><th>Süre</th></tr>${COOKIES.map((c) => `<tr>${c.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</table></div>
<p>Çerezleri tarayıcınızın gizlilik ayarlarından silebilirsiniz. Zorunlu olanları silerseniz yeniden giriş yapmanız gerekir.</p>
<h2>6. Haklarınız</h2><p>KVKK’nın 11. maddesine göre;</p>${list('verinizin işlenip işlenmediğini ve amacını öğrenme, bilgi isteme,', 'yurt içinde veya dışında kime aktarıldığını bilme,', 'yanlışsa düzeltilmesini, şartları varsa silinmesini ve bunun aktarılanlara bildirilmesini isteme,', 'yalnız otomatik analizle aleyhinize çıkan sonuca itiraz etme,', 'kanuna aykırı işleme yüzünden zarar görürseniz giderilmesini isteme hakkınız vardır.')}
<p>${ready ? `Başvurunuzu <b>${esc(d.email)}</b> adresine veya yukarıdaki adrese yazılı olarak iletebilirsiniz. ` : ''}Başvurular en geç 30 gün içinde sonuçlandırılır. Restorana verdiğiniz veriler için restorana başvurun.</p>
${d.updated ? `<p class="soluk">Son güncelleme: ${new Date(`${d.updated}T12:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}</p>` : ''}</main></body></html>`;
}
export const mountPrivacyPage = (app, db) => app.get('/gizlilik', async (req, res) => res.set('cache-control', 'no-store').type('html').send(page(await read(db))));
// Yalnız ana şifreyle açılır (kullanici.js > PATHS listesinde yoktur).
export function mountLegalAdmin(app, db) {
  app.get('/api/panel/legal', async (req, res) => res.json(await read(db)));
  app.put('/api/panel/legal', express.json({ limit: '5kb' }), async (req, res) => {
    const d = Object.fromEntries(Object.entries(FIELDS).map(([k, [max, label]]) => { const v = typeof req.body?.[k] === 'string' ? req.body[k].trim() : ''; if (v.length > max) throw new HttpError(400, `Çok uzun: ${label}`); if (['title', 'address', 'email'].includes(k) && !v) throw new HttpError(400, `Yazın: ${label}`); return [k, v]; }));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) throw new HttpError(400, 'E-posta adresi hatalı');
    d.abroad = req.body.abroad === true; d.updated = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
    await db.query(`insert into central_settings values ('legal', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify(d)]); res.json(d);
  });
}
