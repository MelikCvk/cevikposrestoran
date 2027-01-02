// Bildirilmesi gereken 14 alerjen. Kasa, kiosk, QR menü ve merkez aynı listeyi kullanır: [anahtar, Türkçe, İngilizce].
export const ALLERGENS = [
  ['gluten', 'Gluten', 'Gluten'], ['crustacean', 'Kabuklu deniz ürünü', 'Crustaceans'], ['egg', 'Yumurta', 'Egg'], ['fish', 'Balık', 'Fish'],
  ['peanut', 'Yer fıstığı', 'Peanut'], ['soy', 'Soya', 'Soy'], ['milk', 'Süt', 'Milk'], ['nuts', 'Sert kabuklu yemiş', 'Tree nuts'],
  ['celery', 'Kereviz', 'Celery'], ['mustard', 'Hardal', 'Mustard'], ['sesame', 'Susam', 'Sesame'], ['sulphite', 'Sülfit', 'Sulphites'],
  ['lupin', 'Acı bakla', 'Lupin'], ['mollusc', 'Yumuşakça (midye, kalamar)', 'Molluscs'],
];
const KEYS = new Set(ALLERGENS.map(([k]) => k));
// Tanınmayan anahtar atılır; null "bilgi girilmedi" demektir ve korunur.
export const cleanAllergens = (v) => (Array.isArray(v) ? [...new Set(v.filter((k) => KEYS.has(k)))] : null);
export const allergenNames = (list, en = false) => ALLERGENS.filter(([k]) => list?.includes(k)).map((a) => a[en ? 2 : 1]).join(', ');
