import { withTx } from '../src/shared/util.js';

const MENU = {
  'Çorbalar': [['Mercimek Çorbası', 12000], ['Ezogelin Çorbası', 12000]],
  'Ana Yemek': [['Adana Kebap', 38000], ['Tavuk Şiş', 32000], ['Izgara Köfte', 34000], ['Lahmacun', 14000], ['Kaşarlı Pide', 26000]],
  'Salata & Meze': [['Çoban Salata', 13000], ['Haydari', 11000], ['Patates Kızartması', 12000]],
  'İçecekler': [['Ayran', 4500], ['Kola', 7000], ['Su', 2000], ['Çay', 2500], ['Türk Kahvesi', 9000]],
  'Tatlılar': [['Künefe', 21000], ['Sütlaç', 14000]],
};
const AREAS = { Salon: 10, 'Bahçe': 6 };

export async function seedDemo(db) {
  return withTx(db, async (c) => {
    if ((await c.query('select 1 from dining_tables limit 1')).rowCount) return false;
    let sort = 0;
    for (const [category, products] of Object.entries(MENU)) {
      const { rows } = await c.query('insert into categories(name, sort) values ($1, $2) returning id', [category, ++sort]);
      for (const [name, price] of products) {
        await c.query('insert into products(category_id, name, price) values ($1, $2, $3)', [rows[0].id, name, price]);
      }
    }
    sort = 0;
    for (const [area, count] of Object.entries(AREAS)) {
      for (let i = 1; i <= count; i++) {
        await c.query('insert into dining_tables(area, name, sort) values ($1, $2, $3)', [area, String(i), ++sort]);
      }
    }
    return true;
  });
}
