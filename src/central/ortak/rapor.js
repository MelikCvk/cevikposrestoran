// Rapor ekranı: merkez paneli ve patron sayfası birlikte kullanır.
import { copyText } from '/marka/kopyala.js';
const tl = (k) => (k / 100).toLocaleString('tr-TR', { style: 'currency', currency: 'TRY' });
const round = (k) => (k / 100).toLocaleString('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 });
const num = (n) => n.toLocaleString('tr-TR');
const short = (k) => (k / 100).toLocaleString('tr-TR', { notation: 'compact', maximumFractionDigits: 1 });
const date = (d, o = { day: 'numeric', month: 'short' }) => new Date(`${d}T12:00:00`).toLocaleDateString('tr-TR', o);
const add = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const METHOD = { cash: 'Nakit', card: 'Kart', meal: 'Yemek kartı', online: 'Online ödeme', account: 'Veresiye', points: 'Puan' };
const TYPE = { table: 'Masa', takeaway: 'Al götür', delivery: 'Paket' };
const SOURCE = { pos: 'Kasa', qr: 'QR menü', web: 'Web sipariş', kiosk: 'Kiosk', phone: 'Telefon', trendyol: 'Trendyol Go', getir: 'GetirYemek', yemeksepeti: 'Yemeksepeti' };
const DOW = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (v == null || v === false) continue; if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'value') el.value = v; else el.setAttribute(k, v === true ? '' : v); }
  el.append(...children.flat(3).filter((c) => c != null && c !== false && c !== '')); return el;
}
if (!document.querySelector('link[href="/ortak/rapor.css"]')) document.head.append(h('link', { rel: 'stylesheet', href: '/ortak/rapor.css' }));

const tip = h('div', { class: 'ipucu', hidden: true }); document.body.append(tip);
const hide = () => { tip.hidden = true; }; addEventListener('scroll', hide, true);
const hover = (title, ...lines) => {
  const show = (e) => { const r = e.currentTarget.getBoundingClientRect(); tip.replaceChildren(h('b', {}, title), ...lines.filter(Boolean).map((l) => h('div', {}, l))); tip.hidden = false;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, r.left + r.width / 2 - tip.offsetWidth / 2))}px`; tip.style.top = `${r.top > tip.offsetHeight + 12 ? r.top - tip.offsetHeight - 6 : r.bottom + 6}px`; };
  return { onpointerenter: show, onfocus: show, onpointerdown: show, onpointerleave: hide, onblur: hide };
};
const section = (title, note, ...c) => h('section', {}, h('h2', {}, title), note && h('p', { class: 'kucuk' }, note), ...c);
const table = (head, rows, empty = 'Bu dönemde kayıt yok.') => (rows.length ? h('div', { class: 'kaydir' }, h('table', {}, h('tr', {}, head.map(([t, n]) => h('th', { class: n && 'n' }, t))), rows.map((r) => h('tr', {}, r.map((v, i) => h('td', { class: head[i][1] && 'n' }, v)))))) : h('p', { class: 'kucuk' }, empty));
// up: artış iyi mi? İptal ve indirimde kötüdür.
function change(now, prev, up = true) {
  if (!prev) return h('span', { class: 'fark' }, now ? 'Önceki dönemde yok' : '–');
  const p = Math.round((now / prev - 1) * 100); if (!p) return h('span', { class: 'fark' }, 'Değişmedi');
  if (p > 900) return h('span', { class: 'fark' }, '10 kattan fazla'); // yeni açılan şubede dev yüzdeler anlamsız
  return h('span', { class: `fark ${p > 0 === up ? 'iyi' : 'kotu'}` }, `${p > 0 ? '▲' : '▼'} %${num(Math.abs(p))}`);
}
// 62 günden uzun aralıkta haftalık sütun: yüzlerce ince sütun okunmaz.
function columns(days) {
  let list = days.map((d) => ({ ...d, title: date(d.day, { weekday: 'long', day: 'numeric', month: 'long' }), label: date(d.day) }));
  if (days.length > 62) { const weeks = new Map(); for (const d of days) { const monday = add(d.day, -((new Date(d.day).getUTCDay() + 6) % 7)); const w = weeks.get(monday) ?? { total: 0, orders: 0, prev: 0, first: d.day }; w.total += d.total; w.orders += d.orders; w.prev += d.prev; w.last = d.day; weeks.set(monday, w); }
    list = [...weeks.values()].map((w) => ({ ...w, title: `${date(w.first)} - ${date(w.last)}`, label: date(w.first) })); }
  const max = Math.max(1, ...list.map((d) => d.total)); const unit = 10 ** Math.floor(Math.log10(max / 4)); const step = [1, 1.25, 1.5, 2, 2.5, 5, 10].map((x) => x * unit).find((x) => x * 4 >= max); const top = step * 4;
  return [h('div', { class: 'grafik' }, h('div', { class: 'eksen', 'aria-hidden': 'true' }, [4, 3, 2, 1, 0].map((n) => h('span', {}, short(step * n)))),
    h('div', { class: 'alanlar' }, list.map((d) => h('button', { type: 'button', 'aria-label': `${d.title}: ${tl(d.total)}`, ...hover(tl(d.total), d.title, `${num(d.orders)} adisyon`, `Önceki dönem: ${tl(d.prev)}`) }, d.total > 0 && h('i', { style: `height:${(d.total / top) * 100}%` })))),
    h('div', { class: 'gunler' }, [...new Set([list[0], list[Math.floor((list.length - 1) / 2)], list.at(-1)])].map((d) => h('span', {}, d.label)))),
  h('details', {}, h('summary', {}, 'Tablo olarak göster'), table([['Gün'], ['Ciro', 1], ['Önceki dönem', 1], ['Adisyon', 1]], list.map((d) => [d.title, tl(d.total), tl(d.prev), num(d.orders)])))];
}
const bars = (rows) => { const max = Math.max(1, ...rows.map((r) => r[1])); const all = rows.reduce((a, r) => a + r[1], 0); return rows.length ? rows.map(([name, v, extra]) => h('div', { class: 'cubuk', ...hover(tl(v), name, extra, all > 0 && `Payı %${num(Math.round((v / all) * 100))}`) }, h('span', {}, name), h('span', {}, h('i', { style: `width:${Math.max(0, v / max) * 100}%` })), h('b', {}, round(v)))) : h('p', { class: 'kucuk' }, 'Bu dönemde kayıt yok.'); };
const topBars = (rows, n = 8) => (rows.length > n + 1 ? bars([...rows.slice(0, n), [`Diğer (${rows.length - n})`, rows.slice(n).reduce((a, r) => a + r[1], 0)]]) : bars(rows));
// Açık turuncudan koyuya tek renk; değer, o güne ait ortalama saatlik cirodur.
function heatmap(d) {
  if (!d.heat.length) return h('p', { class: 'kucuk' }, 'Bu dönemde satış yok.');
  const count = Array(8).fill(0); for (const x of d.days) if (x.day <= d.today) count[((new Date(x.day).getUTCDay() + 6) % 7) + 1]++;
  const order = (x) => (x + 19) % 24; const used = d.heat.map((x) => order(x.hour)); const hours = []; for (let i = Math.min(...used); i <= Math.max(...used); i++) hours.push((i + 5) % 24);
  const at = new Map(d.heat.map((x) => [`${x.dow}-${x.hour}`, { total: x.total / (count[x.dow] || 1), orders: x.orders / (count[x.dow] || 1) }])); const max = Math.max(1, ...[...at.values()].map((x) => x.total));
  return [h('div', { class: 'kaydir' }, h('table', { class: 'isi' }, h('tr', {}, h('th', {}, ''), hours.map((x) => h('th', { scope: 'col' }, String(x).padStart(2, '0')))), DOW.map((n, i) => (count[i + 1] ? h('tr', {}, h('th', { scope: 'row' }, n), hours.map((x) => { const v = at.get(`${i + 1}-${x}`); const text = v ? tl(v.total) : 'Satış yok';
    return h('td', { tabindex: v ? 0 : null, 'aria-label': `${n} ${x}:00, ${text}`, style: `background:${v ? `color-mix(in oklab, #8a3807 ${Math.round((v.total / max) * 100)}%, #fdf0e7)` : '#f1f2f4'}`, ...hover(text, `${n} ${String(x).padStart(2, '0')}:00 - ${String((x + 1) % 24).padStart(2, '0')}:00`, v && `Günde ${num(Math.round(v.orders * 10) / 10)} adisyon`) }); })) : null)))), h('div', { class: 'olcek' }, 'Az', h('i', {}), 'Çok')];
}
const longList = (title, note, head, rows, n = 15) => { const box = section(title, note); box.classList.add('uzun'); const draw = (all) => box.replaceChildren(h('h2', {}, title), h('p', { class: 'kucuk' }, note), table(head, all ? rows : rows.slice(0, n)), !all && rows.length > n ? h('button', { type: 'button', style: 'margin-top:12px', onclick: () => draw(true) }, `Tümünü göster (${num(rows.length)})`) : ''); draw(false); return box; };

// Dünün özeti: panelin Özet ekranı ve patron sayfası birlikte gösterir.
export function briefView(b) {
  if (!b) return ''; const name = date(b.day, { weekday: 'long', day: 'numeric', month: 'long' });
  if (!b.total && !b.orders) return h('section', { class: 'sabah' }, h('h2', {}, 'Dün'), h('p', { class: 'kucuk' }, `${name}: satış kaydı yok.`));
  const text = [`${name}: ${tl(b.total)}, ${num(b.orders)} adisyon`, ...b.good, ...(b.watch.length ? ['Dikkat:', ...b.watch] : [])].join('\n');
  const share = h('button', { type: 'button', onclick: async () => { try { if (navigator.share) await navigator.share({ text }); else { if (await copyText(text)) share.textContent = 'Kopyalandı'; } } catch { /* vazgeçildi */ } } }, navigator.share ? 'Paylaş' : 'Kopyala');
  return h('section', { class: 'sabah' }, h('div', { class: 'ust' }, h('div', {}, h('h2', {}, `Dün, ${name}`), h('p', {}, h('b', {}, tl(b.total)), ` ${num(b.orders)} adisyon`)), share), h('ul', {}, b.good.map((t) => h('li', {}, t))), b.watch.length ? [h('h3', {}, 'Bugün bakılacaklar'), h('ul', { class: 'bak' }, b.watch.map((t) => h('li', {}, t)))] : null);
}
const GROUPS = [['star', 'Yıldızlar', 'Çok satıyor, çok kazandırıyor. Menüde öne koyun, kalitesini değiştirmeyin.'], ['cheap', 'Kârı düşük', 'Çok satıyor, az kazandırıyor. Fiyatını veya porsiyon maliyetini gözden geçirin.'], ['hidden', 'Gizli kazanç', 'Az satıyor, çok kazandırıyor. Garson önersin, menüde görünür yere alın.'], ['weak', 'Zayıflar', 'Az satıyor, az kazandırıyor. Yenileyin veya menüden çıkarın.']];
function menuView(m) {
  if (!m.list.length) return section('Menü kârlılık haritası', null, h('p', { class: 'kucuk' }, 'Ürünlere reçete ve malzemelere alış fiyatı girilince hangi ürünün kazandırdığı burada görünür.'));
  const group = ([key, name, advice]) => { const list = m.list.filter((p) => p.group === key); const box = h('div', { class: `grup ${key}` }); const draw = (n) => box.replaceChildren(h('h3', {}, `${name} (${num(list.length)})`), h('p', { class: 'kucuk' }, advice), ...list.slice(0, n).map((p) => h('div', { class: 'urun' }, h('span', {}, p.name), h('span', {}, h('b', {}, tl(p.each)), h('small', {}, `${num(p.qty)} adet${p.cost_pct === null ? '' : `, maliyet %${num(p.cost_pct)}`}`)))), list.length > n ? h('button', { type: 'button', onclick: () => draw(999) }, `Tümünü göster (${num(list.length)})`) : ''); draw(6); return box; };
  return section('Menü kârlılık haritası', `Sağdaki tutar bir porsiyonun brüt kârıdır: KDV ve indirim düşülür, reçete maliyeti çıkarılır. Ortalama ${tl(m.average)}. Ek seçenek ve yarım porsiyonda maliyet yaklaşıktır.`, h('div', { class: 'harita' }, GROUPS.map(group)),
    m.unknown.length ? h('p', { class: 'kucuk' }, `Reçetesi veya alış fiyatı eksik ${num(m.unknown.length)} ürün hesaba girmedi: ${m.unknown.slice(0, 8).join(', ')}${m.unknown.length > 8 ? '…' : ''}`) : null);
}
const PARTS = [['sales', 'Ciro'], ['lost', 'İptal, ikram'], ['cash', 'Kasa'], ['guests', 'Müşteri'], ['tasks', 'Görev']];
const mark = (v) => (v === null ? h('span', { class: 'kucuk' }, '–') : h('span', { class: v >= 75 ? 'fark iyi' : v < 50 ? 'fark kotu' : '' }, num(v)));
const scoreView = (list, label) => section('Şube karnesi', '100 üzerinden. Her sütun eşit ağırlıkta; verisi olmayan (–) ortalamaya girmez.', table([['Şube'], ['Puan', 1], ...PARTS.map(([, t]) => [t, 1])], list.map((b) => [label(b), h('b', {}, b.score === null ? '–' : num(b.score)), ...PARTS.map(([k]) => mark(b.parts[k]))])),
  h('details', {}, h('summary', {}, 'Puan nasıl hesaplanır?'), h('ul', {}, ['Ciro: önceki dönemle aynıysa 70; her %1 artış 1,5 puan ekler, her %1 düşüş 1,5 puan siler.', 'İptal, ikram: satışın %1\'ine kadar 100; sonraki her %1 için 20 puan düşer.', 'Kasa: kapanış farklarının toplamı (eksik ve fazla birlikte) cironun %1\'ine ulaşınca 0.', 'Müşteri: 5 yıldız 100, 1 yıldız 0. En az 3 değerlendirme gerekir.', 'Görev: süresinde biten görevlerin oranı.'].map((t) => h('li', {}, t)))));

// state: { from, to, branch } ekranda kalır. load(query) JSON, href(query) indirme adresi döndürür.
export async function reportView(el, state, { load, href, title = 'Raporlar' }) {
  const query = () => new URLSearchParams(Object.entries({ from: state.from, to: state.to, branch: state.branch }).filter(([, v]) => v));
  const turn = (state.turn = (state.turn ?? 0) + 1); const d = await load(query()); if (turn !== state.turn) return;
  const error = h('p', { class: 'uyari', role: 'alert' });
  const go = async (next) => { const old = { from: state.from, to: state.to, branch: state.branch }; Object.assign(state, next); try { await reportView(el, state, { load, href, title }); } catch (e) { Object.assign(state, old); error.textContent = e.message; } };
  const month = `${d.today.slice(0, 7)}-01`; const lastEnd = add(month, -1);
  const PRESETS = [['Bugün', d.today, d.today], ['Dün', add(d.today, -1), add(d.today, -1)], ['7 gün', add(d.today, -6), d.today], ['30 gün', add(d.today, -29), d.today], ['Bu ay', month, d.today], ['Geçen ay', `${lastEnd.slice(0, 7)}-01`, lastEnd]];
  const from = h('input', { type: 'date', 'aria-label': 'Başlangıç', max: d.today, value: d.from }); const to = h('input', { type: 'date', 'aria-label': 'Bitiş', max: d.today, value: d.to });
  const manyFirms = new Set(d.options.map((b) => b.company)).size > 1; const label = (b) => (manyFirms ? `${b.company}: ${b.name}` : b.name);
  const pick = h('select', { 'aria-label': 'Şube', onchange: () => go({ branch: pick.value }) }, h('option', { value: '' }, 'Bütün şubeler'), d.options.map((b) => h('option', { value: b.id }, label(b)))); pick.value = state.branch ?? '';
  const active = PRESETS.find(([, a, b]) => a === d.from && b === d.to)?.[0]; const { now, prev } = d; const avg = (x) => (x.orders ? x.total / x.orders : 0); const csv = query(); csv.set('from', d.from); csv.set('to', d.to); csv.set('format', 'csv');
  const span = (a, b) => (a === b ? date(a, { day: 'numeric', month: 'long', year: 'numeric' }) : `${date(a)} - ${date(b, { day: 'numeric', month: 'short', year: 'numeric' })}`);
  const box = (name, value, delta) => h('div', {}, h('span', {}, name), h('b', {}, value), delta);
  const stale = d.branches.filter((b) => b.stale && d.to >= d.today);
  const single = d.branches.length < 2; const share = (v) => (now.total ? `%${num(Math.round((v / now.total) * 100))}` : '–');
  el.replaceChildren(h('div', { class: 'rapor' }, h('h1', {}, title), h('p', { class: 'yazdir-baslik', hidden: true }, `${span(d.from, d.to)}${state.branch ? `, ${single ? d.branches[0]?.name ?? '' : ''}` : ''}`),
    h('div', { class: 'suzgec' }, PRESETS.map(([t, a, b]) => h('button', { type: 'button', 'aria-pressed': String(t === active), onclick: () => go({ from: a, to: b }) }, t)), from, to, h('button', { type: 'button', onclick: () => go({ from: from.value, to: to.value }) }, 'Göster'), d.options.length > 1 ? pick : null, h('span', { class: 'ara' }), h('a', { href: href(csv), download: true }, 'Excel'), h('button', { type: 'button', onclick: () => print() }, 'Yazdır / PDF')), error,
    h('section', {}, h('p', { class: 'kucuk' }, `Ciro, ${span(d.from, d.to)}`), h('div', { class: 'buyuk' }, tl(now.total)), h('p', {}, change(now.total, prev.total), h('span', { class: 'kucuk' }, ` ${span(d.prev_from, d.prev_to)}: ${tl(prev.total)}`)), d.to >= d.today ? h('p', { class: 'kucuk' }, 'Bugün henüz bitmedi, karşılaştırma gün sonunda netleşir.') : null,
      stale.length ? h('p', { class: 'uyari' }, `Bağlantı yok, rakam eksik olabilir: ${stale.map((b) => label(b)).join(', ')}`) : null,
      h('div', { class: 'kutular' }, box('Adisyon', num(now.orders), change(now.orders, prev.orders)), box('Adisyon başına', tl(avg(now)), change(avg(now), avg(prev))), now.guests ? box('Misafir', num(now.guests), change(now.guests, prev.guests)) : null, box('İndirim', tl(now.discounts), change(now.discounts, prev.discounts, false)), box('İptal', tl(now.voids), change(now.voids, prev.voids, false)), box('İkram', tl(now.comps), change(now.comps, prev.comps, false)), box('İade', tl(now.refunds), change(now.refunds, prev.refunds, false)), box('Kasa farkı', tl(now.cash_diff)))),
    d.days.length > 1 ? section(d.days.length > 62 ? 'Haftalara göre ciro' : 'Günlere göre ciro', null, columns(d.days)) : null,
    single ? null : section('Şubeler', null, table([['Şube'], ['Ciro', 1], ['Pay', 1], ['Değişim', 1], ['Adisyon', 1], ['Adisyon başına', 1], ['İndirim', 1], ['İptal', 1], ['İkram', 1], ['Kasa farkı', 1]], d.branches.map((b) => [label(b), tl(b.total), share(b.total), change(b.total, b.prev), num(b.orders), tl(avg(b)), tl(b.discounts), tl(b.voids), tl(b.comps), tl(b.cash_diff)]))),
    d.scores?.length > 1 ? scoreView(d.scores, label) : null,
    section('Yoğun saatler', 'O gün ve saatteki ortalama ciro. Vardiyayı buna göre planlayın.', heatmap(d)),
    h('div', { class: 'ikili' }, section('Kategoriler', 'İndirimden önceki tutar', topBars(d.categories.map((c) => [c.name, c.total, `${num(c.qty)} adet`]))), section('Ödeme türleri', 'Tahsil edilen tutar, iadeler düşülmüştür', bars(d.methods.map((m) => [METHOD[m.method] ?? m.method, m.total]))),
      section('Sipariş kanalları', null, topBars(d.channels.map((c) => [`${SOURCE[c.source] ?? c.source}, ${TYPE[c.type] ?? c.type}`, c.total, `${num(c.orders)} adisyon`]))), section('İptal ve ikram sebepleri', null, table([['Sebep'], ['Tür'], ['Kez', 1], ['Tutar', 1]], d.reasons.slice(0, 10).map((r) => [r.reason, r.action === 'item_void' ? 'İptal' : 'İkram', num(r.n), tl(r.total)])))),
    longList('Ürünler', 'İndirimden önceki tutar', [['Ürün'], ['Adet', 1], ['Tutar', 1], ['Değişim', 1]], d.products.map((p) => [p.name, num(p.qty), tl(p.total), change(p.total, p.prev)])),
    d.menu ? menuView(d.menu) : null,
    longList('Personel', 'Girdiği siparişler, indirimden önceki tutar', [['Ad'], ...(single ? [] : [['Şube']]), ['Adisyon', 1], ['Satış', 1], ['İptal', 1], ['İkram', 1]], d.staff.map((s) => [s.name, ...(single ? [] : [s.branch]), num(s.orders), tl(s.total), tl(s.voids), tl(s.comps)])),
    section('KDV', 'İndirim düşülmüş satış. Resmi beyan için mali müşavirinizin kayıtları geçerlidir.', table([['Oran'], ['KDV dahil satış', 1], ['KDV', 1], ['KDV hariç', 1]], d.vat.map((v) => [`%${v.rate}`, tl(v.gross), tl(v.vat), tl(v.gross - v.vat)])))));
}
