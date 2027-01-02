import { h, tl } from '../core.js';

const main = document.getElementById('main'); const mode = new URLSearchParams(location.search).get('m');
const get = async (path) => { const r = await fetch(`/api/display${path}`); const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error ?? 'Ekran açılamadı'); return d; };
let audio = null; let called = null;
function beep() {
  if (!audio || audio.state !== 'running') return;
  [660, 880].forEach((f, i) => { const o = audio.createOscillator(); const g = audio.createGain(); o.connect(g).connect(audio.destination); o.frequency.value = f; g.gain.value = 0.25; o.start(audio.currentTime + i * 0.25); o.stop(audio.currentTime + i * 0.25 + 0.22); });
}
// Tarayıcı, ekrana bir kez dokunulmadan ses çalmaz. Dokununca tam ekran da olur.
addEventListener('pointerdown', () => { audio ??= new AudioContext(); audio.resume(); document.documentElement.requestFullscreen?.().catch(() => {}); });

const views = {
  siparis: async () => {
    const d = await get('/orders');
    if (called && d.ready.some((n) => !called.has(n))) beep();
    called = new Set(d.ready);
    const box = (title, list, cls) => h('section', { class: cls }, h('h2', {}, title), h('div', { class: 'nos' }, list.map((n) => h('span', {}, String(n)))));
    return [h('h1', {}, d.name), h('div', { class: 'two' }, box('Hazırlanıyor', d.preparing), box('Teslime hazır', d.ready, 'ready'))];
  },
  mesai: async () => { const d = await get('/clock'); const qr = h('div', { class: 'kod' }); qr.innerHTML = d.svg; return [h('h1', {}, d.name), h('div', { class: 'mesai' }, qr, h('div', {}, h('b', {}, 'Mesai giriş ve çıkış'), h('p', {}, 'Telefonunuzun kamerasıyla okutun. Kod sürekli değişir, fotoğrafı işe yaramaz.')))]; },
  menu: async () => {
    const d = await get(`/menu?e=${Number(new URLSearchParams(location.search).get('e')) || 1}`);
    return [h('h1', {}, d.name), h('div', { class: 'menu' }, d.categories.map((c) => [c, d.products.filter((p) => p.category_id === c.id)]).filter(([, l]) => l.length).map(([c, list]) => h('section', {}, h('h2', {}, c.name),
      list.map((p) => h('div', { class: `item${p.sold_out ? ' out' : ''}` }, p.image && d.products.length <= 40 ? h('img', { src: `/api/public/images/${p.id}?v=${p.image}`, alt: '' }) : null, h('span', { class: 'ad' }, p.name, p.description ? h('small', {}, p.description) : null), h('span', { class: 'num' }, p.sold_out ? 'Tükendi' : `${tl(p.price)}${p.unit === 'kg' ? ' / kg' : ''}`))))))];
  },
};
if (mode === 'musteri') {
  // Kasayla aynı bilgisayardaki ikinci monitör: kasa penceresi açık adisyonu buraya gönderir.
  const draw = (o) => main.replaceChildren(...(o?.items.length ? [h('h1', {}, o.name), h('div', { class: 'bill' }, h('div', { class: 'lines' }, o.items.map((i) => h('div', { class: 'item' }, h('span', {}, `${i.qty} × ${i.name}`), h('span', { class: 'num' }, i.total ? tl(i.total) : 'İkram'))),
    o.discount ? h('div', { class: 'item' }, 'İndirim', h('span', { class: 'num' }, `−${tl(o.discount)}`)) : null, o.paid ? h('div', { class: 'item' }, 'Ödenen', h('span', { class: 'num' }, tl(o.paid))) : null), h('div', { class: 'total' }, h('span', {}, o.paid ? 'Kalan' : 'Toplam'), h('span', { class: 'num' }, tl(o.due))))] : [h('p', { class: 'idle' }, 'Hoş geldiniz')]));
  new BroadcastChannel('musteri-ekrani').onmessage = (e) => draw(e.data); draw(null);
} else if (views[mode]) {
  let last = '';
  const run = async () => {
    try { const els = await views[mode](); const key = els.map((e) => e.outerHTML).join(''); if (key !== last) { last = key; main.replaceChildren(...els); } } catch (e) { last = ''; main.replaceChildren(h('p', { class: 'warn', role: 'alert' }, e instanceof TypeError ? 'Kasa bilgisayarına ulaşılamıyor' : e.message)); }
  };
  // Ekrana sığmayan menü sayfa sayfa döner.
  if (mode === 'menu') setInterval(() => { const end = scrollY + innerHeight >= document.documentElement.scrollHeight - 4; scrollTo({ top: end ? 0 : scrollY + innerHeight * 0.9, behavior: 'smooth' }); }, 12_000);
  run(); setInterval(run, { menu: 15_000, mesai: 20_000 }[mode] ?? 3_000);
} else {
  main.append(h('div', { class: 'pick' }, h('h1', {}, 'Salon ekranı'), h('p', {}, 'Bu ekranda ne görünsün? Seçince adresi bu cihazda açılış sayfası yapın.'),
    [['siparis', 'Sipariş durumu', 'Al götür numaraları: hazırlanan ve teslime hazır olanlar'], ['menu', 'Menü ekranı', 'Güncel fiyatlar ve tükenen ürünler'], ['mesai', 'Mesai karekodu', 'Personel telefonuyla okutup giriş çıkış yapar'], ['musteri', 'Müşteri ekranı', 'Kasa bilgisayarının ikinci monitöründe açık adisyon']].map(([m, t, d]) => h('a', { href: `?m=${m}` }, t, h('span', {}, d)))));
}
