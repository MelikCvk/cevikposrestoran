import { createPool } from '../src/shared/util.js';
import { addRestaurant } from '../src/central/app.js';

const name = process.argv[2]?.trim();
if (!name) throw new Error('Kullanım: npm run restoran:ekle -- "Restoran Adı"');
const db = createPool(process.env.CENTRAL_DATABASE_URL);
const { apiKey } = await addRestaurant(db, name);
await db.end();
console.log(`${name} eklendi.\nSYNC_API_KEY=${apiKey}\nBu anahtar bir daha gösterilmez; restoranın .env dosyasına yazın.`);
