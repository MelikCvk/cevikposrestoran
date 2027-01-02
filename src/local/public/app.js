import { $, h, tl, clock, guard, toast, dialog, field, check, pinPad, api, can, state } from './core.js';
import * as orders from './orders.js';
import './klavye.js';
import * as cash from './cash.js';
import * as admin from './admin.js';
import * as modules from './modules.js';
import { office } from './ofis.js';
import { license } from './lisans.js';
import { staff } from './personel.js';
import { bank } from './banka.js';
import { logView } from './kayit.js';
import { MODULES, moduleOpen, licensed } from './moduller.js';
import { icon, logo } from '/marka/simge.js';

const main = $('#main');
const VIEWS = {
  tables: { label: 'Masalar', load: orders.load, render: orders.render, ok: () => true },
  takeaway: { label: 'Al Götür', load: orders.load, render: orders.renderTakeaway, ok: () => can('order') },
  delivery: { label: 'Paket Servis', ...modules.delivery, ok: () => can('order') && (isOn('delivery') || deliveries > 0) },
  kitchen: { label: 'Mutfak', load: () => api('/kitchen'), render: orders.renderKitchen, ok: () => true },
  cash: { label: 'Kasa', load: cash.load, render: cash.render, ok: () => can('payment') },
  customers: { label: 'Müşteriler', ...modules.customers, ok: () => can('customers') },
  reservations: { label: 'Rezervasyon', ...modules.reservations, ok: () => can('order') && isOn('reservations') },
  stock: { label: 'Stok', ...modules.stock, ok: () => can('stock') },
  office: { label: 'Alış ve gider', ...office, ok: () => can('finance') }, bank: { label: 'Banka ve çek', ...bank, ok: () => can('finance') },
  staff: { label: 'Personel', ...staff, ok: () => can('staff') },
  mine: { label: 'Vardiyam', ...staff, ok: () => isOn('staff') && !can('staff') },
  crm: { label: 'Müşteriler', ...modules.customers, ok: () => can('customers') },
  bookings: { label: 'Rezervasyonlar', ...modules.reservations, ok: () => can('order') && isOn('reservations') },
  modules: { label: 'Modüller', load: async () => ({ off: state.settings.modules_off }), render: renderModules, ok: () => state.user.is_owner },
  menu: { label: 'Menü', load: admin.loadMenu, render: admin.renderMenu, ok: () => can('menu') },
  license: { label: 'Lisans', ...license, ok: () => state.user.is_owner },
  report: { label: 'Gün Sonu', ok: () => can('reports') },
  analysis: { label: 'Ayrıntılı raporlar', ok: () => can('reports') }, log: { label: 'İşlem kayıtları', ...logView, ok: () => can('reports') },
  ...Object.fromEntries([['general', 'Genel'], ['people', 'Personel ve yetki'], ['layout', 'Masalar ve tablet'], ['printers', 'Yazıcılar'], ['cashset', 'Yazarkasa ve e-Fatura'], ['loyalty', 'Sadakat'], ['delset', 'Paket ayarları'], ['online', 'QR ve online sipariş'], ['backup', 'Yedek ve güncelleme']].map(([tab, label]) => [tab,
    { label, load: admin.loadSettings, render: (d, ui) => admin.renderSettings(d, ui, tab, label), ok: () => state.user.is_owner || (tab === 'layout' && can('tables')) }])),
};
// İki alan vardır: Satış herkese açık, Arka Ofis yetkili PIN'iyle açılır. Arka Ofis modüllere, modüller sekmelere ayrılır (moduller.js).
const TABS = ['general', 'people', 'layout', 'printers', 'cashset', 'loyalty', 'delset', 'online', 'backup'];
const isOn = (k) => moduleOpen(state.settings, k); let deliveries = 0;
const SALES = [['Satış', ['tables', 'takeaway', 'delivery', 'kitchen', 'cash', 'reservations', 'customers', 'mine']]];
const inOffice = (k) => k === 'back' || MODULES.some((m) => m.views.includes(k));
const moduleOf = (k) => MODULES.find((m) => m.views.includes(k));
const screens = (m) => allowed(m.views.filter((v) => isOn(m.key) || m.keep?.includes(v)));
const openModules = () => MODULES.map((m) => [m, screens(m)]).filter(([, v]) => v.length);
const locked = () => state.settings?.office_lock !== false;
const ICONS = { general: 'settings', people: 'users', layout: 'tables', printers: 'printer', cashset: 'cash', loyalty: 'customers', delset: 'delivery', online: 'link', crm: 'customers', bookings: 'reservations', modules: 'settings', license: 'shield', takeaway: 'shop', mine: 'staff', back: 'shield', bank: 'cash', log: 'report' };
for (const [k, v] of Object.entries(VIEWS)) if (k !== 'kitchen') { const ok = v.ok; v.ok = () => state.user?.device_kind !== 'kitchen' && ok(); }
const allowed = (keys) => keys.filter((k) => VIEWS[k].ok());
const groups = (list) => list.map(([label, keys]) => [label, allowed(keys)]).filter(([, keys]) => keys.length);
const hasOffice = () => locked() || openModules().length > 0;
const sum = (keys) => keys.reduce((n, k) => n + (counts[k] ?? 0), 0);
const badge = (n) => (n ? h('b', { class: 'count' }, String(n)) : null);
// Ekranların rengi ve bir satırlık açıklaması; başlıklarda, menü kutularında ve Ana Sayfa'da aynıdır.
const LOOK = { tables: ['turuncu', 'Masaya dokunun, siparişi girin.'], takeaway: ['mavi', 'Tezgâhtan verilen siparişler.'], delivery: ['yesil', 'Paketler, kuryeler ve yol durumu.'], kitchen: ['kirmizi', 'Hazırlanacak ürünler.'], cash: ['yesil', 'Kasa açma, kapama ve para hareketleri.'], reservations: ['mor', 'Masa ayırma ve bekleyen misafirler.'], customers: ['mavi', 'Müşteri kaydı, puan ve veresiye.'], mine: ['mor', 'Vardiya ve mesai saatleriniz.'],
  menu: ['turuncu', 'Ürünler, fiyatlar ve kampanyalar.'], stock: ['mavi', 'Malzeme, depo ve sayım.'], office: ['yesil', 'Alış faturaları, tedarikçiler ve giderler.'], bank: ['mavi', 'Hesaplar, karttan yatanlar, çek ve senetler.'], staff: ['mor', 'Vardiya, mesai ve bordro.'], report: ['turuncu', 'Günün satışı ve kasa durumu.'], analysis: ['mavi', 'Tarih aralığına göre satışlar.'],
  log: ['gri', 'Kim, ne zaman, ne yaptı.'], general: ['gri', 'Restoran bilgileri ve çalışma ayarları.'], people: ['mor', 'Kim neyi yapabilir.'], layout: ['turuncu', 'Masa düzeni ve garson tabletleri.'], printers: ['mavi', 'Mutfak ve hesap yazıcıları.'], cashset: ['yesil', 'Fiş ve fatura bağlantıları.'], loyalty: ['mavi', 'Puan, seviye ve damga kartı.'], delset: ['yesil', 'Kurye firması ve arayan numara.'], online: ['mavi', 'QR menü, web sipariş ve kiosk.'], crm: ['mavi', 'Müşteri kaydı, puan ve veresiye.'], bookings: ['mor', 'Masa ayırma ve bekleyen misafirler.'], modules: ['gri', 'Kullanmadığınız bölümü kapatın, gerekince açın.'], backup: ['gri', 'Yedekler ve program sürümü.'], license: ['turuncu', 'Lisans süresi ve cihazlar.'], back: ['gri', ''] };
const box = (k) => h('span', { class: `kutu ${LOOK[k]?.[0] ?? 'gri'}` }, icon(ICONS[k] ?? k));
// Ekran başlığına renkli simge ve açıklama ekler.
function dress() {
  const t = main.querySelector('h1'); if (!t || !LOOK[view] || view === 'back' || orders.isOpen() || t.closest('.ekran-bas')) return;
  const own = t.nextElementSibling?.matches('span.muted') ? t.nextElementSibling : null; own?.remove(); // ekranın kendi durum yazısı açıklamanın yerine geçer
  const w = h('div', { class: 'ekran-bas' }); t.replaceWith(w); w.append(box(view), h('div', {}, t, h('p', {}, own?.textContent ?? LOOK[view][1])));
}
VIEWS.home = {
  label: 'Ana Sayfa', ok: () => state.user?.device_kind !== 'kitchen',
  load: async () => { const [t, today] = await Promise.all([api('/tables'), can('reports') ? api('/reports/today') : null]); return { ...t, today, counts, minute: Math.floor(Date.now() / 60000) }; },
  render({ tables, takeaway, today }) {
    const busy = tables.filter((t) => t.order_id); const open = [...busy, ...takeaway].sort((a, b) => new Date(a.opened_at) - new Date(b.opened_at)); const now = new Date();
    const fact = (tone, ic, label, value, note) => h('div', { class: 'bilgi' }, h('span', { class: `kutu yuvarlak ${tone}` }, icon(ic)), h('div', {}, h('span', {}, label), h('b', { class: 'num' }, value), note ? h('small', {}, note) : null));
    const live = { tables: `${busy.length} / ${tables.length} dolu`, takeaway: `${takeaway.filter((t) => t.type !== 'delivery').length} açık`, delivery: `${takeaway.filter((t) => t.type === 'delivery').length} açık`, kitchen: 'Siparişler', cash: 'Aç, kapat', reservations: 'Masa ayır', customers: 'Kayıt, puan', mine: 'Mesai' };
    const mine = openModules().flatMap(([, k]) => k); const shown = ['menu', 'stock', 'report', 'crm', 'staff', 'analysis', 'office', 'general'].filter((k) => mine.includes(k)).slice(0, 6);
    return [h('div', { class: 'ana' },
      h('div', { class: 'spread' }, h('div', {}, h('h1', {}, `Merhaba, ${state.user.name}`), h('span', { class: 'muted' }, now.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' }))), h('b', { class: 'saat num' }, now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }))),
      h('div', { class: 'bilgiler' }, today ? fact('yesil', 'cash', 'Bugünkü tahsilat', tl(today.total), `Geçen hafta bu saatte ${tl(today.last_week)}`) : null,
        fact('turuncu', 'tables', 'Dolu masa', `${busy.length} / ${tables.length}`, tables.length ? `Doluluk %${Math.round((busy.length / tables.length) * 100)}` : null), fact('mavi', 'office', 'Açık hesap', tl(open.reduce((n, t) => n + t.due, 0)), `${open.length} adisyon`),
        fact('mor', 'report', 'Hesap bekleyen', String(open.filter((t) => t.billed).length), open.some((t) => t.unsent) ? `${open.filter((t) => t.unsent).length} adisyon mutfağa gitmedi` : 'Mutfağa gitmeyen yok')),
      h('div', { class: 'iki-alan' },
        h('section', { class: 'alan-kart satis' }, h('h2', {}, 'Satış'),
          h('div', { class: 'kisayol' }, allowed(SALES[0][1]).map((k) => h('button', { class: LOOK[k][0], 'aria-label': `${VIEWS[k].label} aç`, onclick: () => go(k) }, icon(ICONS[k] ?? k), h('span', {}, h('b', {}, VIEWS[k].label), h('span', {}, live[k])), badge(counts[k]))))),
        hasOffice() ? h('section', { class: 'alan-kart ofis' }, h('button', { class: 'alan-dugme', 'aria-label': 'Arka Ofis', onclick: () => go('back') }, icon('shield'), h('span', {}, h('b', {}, 'Arka Ofis'), h('span', {}, locked() ? 'Yetkili PIN’i ile açılır' : 'Yönetim ekranları'))),
          shown.length ? h('div', { class: 'kisayol' }, shown.map((k) => h('button', { 'aria-label': `${VIEWS[k].label} aç`, onclick: () => go(k) }, icon(ICONS[k] ?? k), h('b', {}, k === 'report' ? 'Gün Sonu' : moduleOf(k).label)))) : null) : null),
      h('section', { class: 'panel acik' }, h('div', { class: 'spread' }, h('h2', {}, 'Açık hesaplar'), h('span', { class: 'muted' }, open.length > 8 ? `En eski 8 / ${open.length}` : 'En eskisi başta')),
        open.length ? h('div', { class: 'acik-liste' }, open.slice(0, 8).map((t) => h('button', { onclick: () => (t.id ? go('tables', t) : go(t.type === 'delivery' ? 'delivery' : 'takeaway', { orderId: t.order_id, name: t.name })) },
          h('span', { class: `kutu ${t.id ? 'turuncu' : t.type === 'delivery' ? 'yesil' : 'mavi'}` }, icon(t.id ? 'tables' : t.type === 'delivery' ? 'delivery' : 'shop')), h('span', {}, h('b', {}, t.id ? `${t.area} ${t.name}` : t.name), h('span', {}, `${orders.age(t.opened_at)}${t.billed ? ', hesap istendi' : t.unsent ? ', gönderilmedi' : ''}`)), h('b', { class: 'num' }, tl(t.due)))))
          : h('p', { class: 'muted' }, 'Açık hesap yok. Satışa girip masaya dokunun.')))];
  },
};
VIEWS.back = {
  label: 'Arka Ofis', ok: () => state.user?.device_kind !== 'kitchen', load: async () => ({ counts }),
  render: () => [h('div', { class: 'ana' }, h('div', { class: 'ekran-bas' }, h('span', { class: 'kutu koyu' }, icon('shield')), h('div', {}, h('h1', {}, 'Arka Ofis'), h('p', {}, state.office ? `${state.user.name} olarak açık. Satışa dönünce kilitlenir.` : 'Yönetim ekranları'))),
    h('div', { class: 'kartlar buyuk' }, openModules().map(([m, v]) => h('button', { class: 'kart', 'aria-label': m.label, onclick: () => go(v[0]) }, h('span', { class: `kutu ${m.tone}` }, icon(m.icon)), h('span', {}, h('b', {}, m.label), h('span', {}, m.text)), badge(sum(v))))),
    VIEWS.modules.ok() && MODULES.some((m) => !isOn(m.key)) ? h('p', { class: 'row wrap' }, h('span', { class: 'muted' }, `Kapalı: ${MODULES.filter((m) => !isOn(m.key)).map((m) => m.label).join(', ')}`), h('button', { onclick: () => go('modules') }, 'Modülleri yönet')) : null)],
};
let last = {};
let view = null;
let lastData = '';
let generation = 0;

let counts = {};
function drawNav() {
  const item = (k, label, name, n, current) => h('button', { 'aria-current': current && 'page', onclick: () => go(k) }, icon(name), label, badge(n));
  const back = inOffice(view); const list = view === 'home' || back ? [] : groups(SALES); const mods = back ? openModules() : []; const now = moduleOf(view); const shown = [...list.flatMap(([, k]) => k), ...mods.flatMap(([, k]) => k)]; const others = Object.keys(counts).filter((k) => view !== 'home' && !shown.includes(k) && VIEWS[k]?.ok());
  $('#nav').replaceChildren(...(VIEWS.home.ok() ? [item('home', 'Ana Sayfa', 'home', sum(others), view === 'home')] : []),
    ...(view === 'home' ? [item('tables', 'Satış', 'cash', sum(SALES[0][1]), false), hasOffice() ? item('back', 'Arka Ofis', 'office', 0, false) : ''] : []),
    ...list.flatMap(([label, keys]) => [h('span', { class: 'alan' }, label), ...keys.map((k) => item(k, VIEWS[k].label, ICONS[k] ?? k, counts[k], k === view))]),
    ...(back ? [h('span', { class: 'alan' }, 'Modüller'), ...mods.map(([m, v]) => item(v[0], m.label, m.icon, sum(v), m === now))] : []));
  $('#nav').classList.toggle('sik', back);
  const tabs = now ? screens(now) : []; const bar = $('#sekmeler'); bar.hidden = tabs.length < 2;
  bar.replaceChildren(...(bar.hidden ? [] : tabs.map((k) => h('button', { 'aria-current': k === view && 'page', onclick: () => go(k) }, VIEWS[k].label, badge(counts[k])))));
}
// Modül aç/kapat. Kapatınca kayıt silinmez; lisansı olmayan modülü satıcı açar.
function renderModules(_, ui) {
  const save = async (m, open) => { state.settings = await api('/settings', { modules_off: state.settings.modules_off.filter((k) => k !== m.key).concat(open ? [] : m.key) }, 'PUT'); toast(`${m.label} ${open ? 'açıldı' : 'kapatıldı'}`); drawNav(); ui.reload(); };
  const close = (m) => dialog(`${m.label} kapatılsın mı?`, (shut) => h('div', { class: 'stack' }, h('h2', {}, `${m.label} kapatılsın mı?`), h('p', {}, m.closing), h('p', { class: 'muted' }, 'Kayıtlar silinmez, istediğiniz zaman yeniden açılır.'),
    h('div', { class: 'actions' }, h('button', { onclick: shut }, 'Vazgeç'), h('button', { class: 'primary', onclick: guard(async () => { await save(m, false); shut(); }) }, 'Kapat'))));
  const row = (m) => { const on = isOn(m.key); const has = m.core || licensed(state.settings, m.key);
    return h('section', { class: `panel modul${on ? '' : ' kapali'}` }, h('span', { class: `kutu ${on ? m.tone : 'gri'}` }, icon(m.icon)), h('div', {}, h('b', {}, m.label), h('span', { class: 'muted' }, m.text)),
      m.core ? h('span', { class: 'muted' }, 'Her zaman açık') : !has ? h('span', { class: 'muted' }, 'Lisansta yok. Satıcınızı arayın.') : on ? h('button', { 'aria-label': `${m.label} modülünü kapat`, onclick: () => close(m) }, 'Kapat') : h('button', { class: 'primary', 'aria-label': `${m.label} modülünü aç`, onclick: guard(() => save(m, true)) }, 'Aç')); };
  return [h('h1', { class: 'head' }, 'Modüller'), h('div', { class: 'moduller' }, [...MODULES.filter((m) => !m.core), ...MODULES.filter((m) => m.core)].map(row))];
}
// Arka ofise giriş: PIN'i giren yetkilinin ekranları açılır, satışa dönünce kendiliğinden kapanır.
const askOffice = guard(async (next) => {
  const people = await api('/office'); let who = people[0];
  dialog('Arka Ofis', (close) => { const box = h('div', { class: 'stack' }); const draw = () => box.replaceChildren(h('h2', {}, 'Arka Ofis'), h('p', { class: 'muted' }, 'Yetkili PIN’i ile açılır.'),
    people.length > 1 ? h('div', { class: 'row wrap' }, people.map((p) => h('button', { 'aria-pressed': String(p.id === who.id), class: p.id === who.id ? 'primary' : '', onclick: () => { who = p; draw(); } }, p.name))) : '',
    pinPad(`${who.name}, PIN girin`, async (pin) => { const r = await api('/office', { user_id: who.id, pin }); close(); setOffice(r.user); go(VIEWS[next].ok() ? next : 'back'); }, `pin-${who.id}`), h('button', { class: 'quiet', onclick: close }, 'Vazgeç')); draw(); return box; });
});
function setOffice(user) {
  if (user) { state.login ??= state.user; state.user = user; state.office = true; } else { state.user = state.login ?? state.user; state.login = null; state.office = false; }
  $('#user').textContent = state.office ? `${state.user.name} (Arka Ofis)` : state.user.name;
}
function go(next, table = null) {
  if (inOffice(next) && !state.office && locked()) { askOffice(next); return; }
  if (!inOffice(next) && state.office) { api('/office/close', {}).catch(() => {}); setOffice(null); }
  view = next;
  // Tezgâh satışı: al götür, liste yerine boş adisyonla açılır; listeye “Geri” ile dönülür.
  orders.openOrder(table ?? (next === 'takeaway' && state.settings?.counter_start && can('order') ? orders.counter() : null));
  drawNav();
  main.replaceChildren();
  ui.reload();
}
state.onOffice = () => { if (!state.office) return; document.querySelectorAll('dialog').forEach((d) => d.close()); go('home'); toast('Arka ofis kilitlendi'); };
const ui = {
  // Veri değişmediyse ekran yeniden çizilmez; dokunma ve yazma bölünmez.
  show(data, force) {
    generation++;
    const key = JSON.stringify(data) + (view === 'kitchen' || ['reservations', 'bookings'].includes(view) || (['tables', 'takeaway'].includes(view) && !orders.isOpen()) ? Math.floor(Date.now() / 60000) : '');
    if (key === lastData && !force) return;
    lastData = key;
    const scroll = ['.lines', '.products'].map((s) => $(s)?.scrollTop ?? 0);
    main.replaceChildren(...(orders.isOpen() ? orders : VIEWS[view]).render(data, ui)); dress();
    ['.lines', '.products'].forEach((s, i) => { if ($(s)) $(s).scrollTop = scroll[i]; });
  },
  openOrder(t) { go(['takeaway', 'delivery'].includes(view) ? view : 'tables', t); }, // adisyon kapanınca açıldığı ekrana dönülür
  newOrder: (type, phone) => orders.newOrder(type, ui, phone),
  reload() { lastData = ''; generation++; return refresh(); },
};
const refresh = guard(async () => {
  if (!state.user || !view) return;
  document.body.classList.toggle('satista', orders.isOpen()); document.body.classList.toggle('mutfakta', view === 'kitchen' && state.user.device_kind === 'kitchen'); main.classList.toggle('ayar', TABS.includes(view)); // satışta yan menü kapanır, ekranın tamamı ürüne kalır
  const g = generation;
  if (view === 'report') { if (!main.children.length) await cash.loadReport(main, () => g === generation); if (g === generation) dress(); return; }
  if (view === 'analysis') { if (!main.children.length) await modules.loadAnalysis(main, () => g === generation); if (g === generation) dress(); return; }
  const data = await (orders.isOpen() ? orders : VIEWS[view]).load();
  if (g === generation && state.user) ui.show(data); // bu arada ekran değiştiyse eski veri atılır
});

// Giriş -------------------------------------------------------------------------
async function showLogin() {
  generation++;
  if (state.user && view) last = { user: (state.login ?? state.user).id, view: inOffice(view) && locked() ? 'home' : view };
  state.user = null; state.login = null; state.office = false; view = null; lastData = '';
  document.querySelectorAll('dialog').forEach((d) => d.close());
  document.body.classList.remove('satista', 'mutfakta'); main.classList.remove('ayar'); document.body.classList.add('locked');
  const s = await api('/session');
  if (s.user) { await api('/office/close', {}); return enter(s.user); } // sayfa yenilenince arka ofis açık kalmaz
  if (!s.users.length) return main.replaceChildren(setupForm());
  const pick = (u) => dialog(u.name, (close) => h('div', { class: 'stack' }, pinPad(u.name, async (pin) => {
    const login = async (kind) => { const r = await api('/login', { user_id: u.id, pin, device_kind: kind }); close(); await enter(r.user); };
    try { await login(); } catch (err) {
      if (!err.data?.device_choices) throw err;
      close(); dialog('Bu cihaz ne için kullanılacak?', (shut) => h('div', { class: 'stack' }, h('h2', {}, 'Bu cihaz ne için kullanılacak?'), h('p', {}, 'Bir kez sorulur ve lisansınızdan bir cihaz hakkı kullanır.'),
        err.data.device_choices.map((x) => h('button', { disabled: !x.free, onclick: guard(async () => { await login(x.kind); shut(); }) }, x.free ? `${x.label} (${x.free} boş)` : `${x.label} (dolu)`)), h('button', { class: 'quiet', onclick: shut }, 'Vazgeç')));
    }
  }, `pin-${u.id}`), h('button', { class: 'quiet', onclick: close }, 'Vazgeç')));
  main.replaceChildren(h('div', { class: 'karsila' }, h('aside', { class: 'tanitim' }, logo(), h('p', { class: 'soz' }, 'Hoş geldiniz, ', h('em', {}, 'hızlıca devam edin.')),
    h('ul', { class: 'maddeler' }, [['shield', 'Yetkili', 'Herkes kendi PIN\'iyle girer, işlemler kaydedilir.'], ['wifi', 'Kesintisiz', 'İnternet gitse de satış sürer.'], ['analysis', 'Tek ekranda', 'Masa, mutfak, kasa ve rapor bir arada.']].map(([i, t, x]) => h('li', {}, icon(i), h('div', {}, h('b', {}, t), h('span', {}, x)))))),
  h('section', { class: 'islem' }, h('div', { class: 'baslik' }, icon('users'), h('div', {}, h('h1', {}, s.restaurant_name ?? 'Kullanıcı Seçimi'), h('p', {}, 'Adınızı seçip PIN girin.'))),
    h('div', { class: 'kisiler' }, s.users.map((u) => h('button', { 'aria-label': u.name, onclick: () => pick(u) }, h('span', { class: 'harf' }, u.name.split(/\s+/).slice(0, 2).map((x) => [...x][0]).join('').toLocaleUpperCase('tr')), h('span', {}, h('b', {}, u.name), h('span', {}, u.role)), icon('next')))))));
  if (s.users.length === 1) pick(s.users[0]);
}
// İlk açılış: işletme, sahibin hesabı, çalışma ayarları.
function setupForm() {
  const secret = () => h('input', { type: 'password', inputmode: 'numeric', required: true, maxlength: 8, autocomplete: 'new-password' });
  const f = { restaurant: h('input', { required: true, maxlength: 80, placeholder: 'Örn. Lezzet Lokantası' }), name: h('input', { required: true, maxlength: 60 }), pin: secret(), pin2: secret() };
  const opts = [['require_shift', 'Kasa açılmadan ödeme alınmasın'], ['ask_guests', 'Masa açılırken kişi sayısı sor'], ['serve_tracking', 'Hazır ürünü garsona bildir']].map(([k, t]) => [k, check(t, false)]);
  const STEPS = [['İşletme', 'İşletmenizin adı', 'shop'], ['Sahip Hesabı', 'Yönetici adı ve PIN', 'users'], ['Çalışma Ayarları', 'Sonra değiştirilebilir', 'settings']];
  const root = h('div', { class: 'karsila' }); let step = 0; let user = null;
  const next = guard(async () => {
    if (step === 1) { if (f.pin.value !== f.pin2.value) throw new Error('PIN\'ler aynı değil'); ({ user } = await api('/setup', { restaurant_name: f.restaurant.value, name: f.name.value, pin: f.pin.value })); }
    if (step === 2) { await api('/settings', Object.fromEntries(opts.map(([k, c]) => [k, c.value])), 'PUT'); await enter(user); const l = await api('/license'); if (l.can_activate && !l.linked) { setOffice(user); go('license'); } return; }
    step++; draw();
  });
  const draw = () => {
    const body = [[field('Restoran adı', f.restaurant)], [field('Adınız', f.name), field('PIN (4-8 rakam)', f.pin), field('PIN tekrar', f.pin2), h('p', { class: 'muted' }, 'Bu hesap her şeyi yapabilir. Personeli sonra Ayarlar ekranından eklersiniz.')], opts.map(([, c]) => c.el)][step];
    root.replaceChildren(h('aside', { class: 'tanitim' }, logo(), h('ol', { class: 'adimlar' }, STEPS.map(([t, x], i) => h('li', { class: i < step ? 'bitti' : i === step ? 'simdi' : '' }, h('i', {}, i < step ? icon('done') : String(i + 1)), h('div', {}, h('b', {}, t), h('span', {}, i < step ? 'Tamamlandı' : x)))))),
      h('section', { class: 'islem' }, h('div', { class: 'baslik' }, icon(STEPS[step][2]), h('div', {}, h('h1', {}, STEPS[step][0]), h('p', {}, 'İlk kurulum'))),
        h('form', { class: 'kur', onsubmit: (e) => { e.preventDefault(); next(); } }, body, h('div', { class: 'spread' }, step === 1 ? h('button', { type: 'button', onclick: () => { step--; draw(); } }, 'Geri') : h('span', {}), h('button', { class: 'primary' }, step === 2 ? 'Kurulumu bitir' : 'İleri')))));
    root.querySelector('.kur input:not([type=checkbox])')?.focus();
  };
  draw(); return root;
}
async function enter(user) {
  state.user = user;
  state.settings = await api('/settings');
  $('#user').textContent = user.name;
  $('#isletme').textContent = state.settings.restaurant_name;
  document.body.classList.remove('locked');
  lastActive = Date.now();
  // Yönetici Ana Sayfa'dan başlar, satış personeli doğrudan masalardan. Kilit açılınca aynı kişi kaldığı ekrana döner.
  const first = user.device_kind === 'kitchen' ? 'kitchen' : state.settings.counter_start && can('order') ? 'takeaway' : can('reports') ? 'home' : 'tables';
  go(last.user === user.id && VIEWS[last.view]?.ok() ? last.view : first);
  refreshStatus();
}
const logout = guard(async () => { await api('/logout', {}); await showLogin(); });
state.onLogout = guard(showLogin);
$('#logout').addEventListener('click', logout);

// Kullanılmayan ekran kilitlenir; mutfak ekranı açık kalır.
let lastActive = Date.now();
for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { lastActive = Date.now(); }, true);
setInterval(() => {
  const min = state.settings?.auto_lock_minutes;
  if (state.office && Date.now() - lastActive > 5 * 60000) state.onOffice(); // başında kimse yoksa arka ofis açık kalmaz
  if (state.user && min && view !== 'kitchen' && Date.now() - lastActive > min * 60000) logout();
}, 5000);

let lastModules = ''; let lastIncoming = 0; let lastReady = 0; let badges = '';
let lastCall = null;
function beep() {
  try {
    const ctx = new AudioContext(); const osc = ctx.createOscillator(); const gain = ctx.createGain();
    osc.connect(gain).connect(ctx.destination); osc.frequency.value = 880; gain.gain.value = 0.2; osc.start(); osc.stop(ctx.currentTime + 0.35); osc.onended = () => ctx.close();
  } catch { /* ses çalınamıyorsa düğme yine görünür */ }
}
$('#incoming').addEventListener('click', () => modules.showIncoming(() => { ui.reload(); refreshStatus(); }));
$('#ready').addEventListener('click', () => orders.showReady(() => refreshStatus()));
$('#messages').addEventListener('click', guard(async () => {
  const list = await api('/messages');
  dialog('Mesajlar', (close) => h('div', { class: 'stack' }, h('h2', {}, 'Mesajlar'), list.slice(0, 20).map((m) => h('section', { class: 'panel flat' }, h('b', {}, m.title), h('span', { class: 'muted' }, new Date(m.created_at).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })), m.body ? h('p', { style: 'white-space:pre-line' }, m.body) : null)), h('button', { class: 'primary', onclick: guard(async () => { await api('/messages/seen', {}); close(); refreshStatus(); }) }, 'Okudum')));
}));
$('#fiscal').addEventListener('click', () => go('cash'));
$('#clock').addEventListener('click', guard(async () => { const r = await api('/clock', {}); toast(r.working ? 'Mesai başladı' : 'Mesai bitti'); refreshStatus(); }));
async function refreshStatus() {
  if (!state.user) return;
  const el = $('#sync');
  try {
    const s = await api('/status');
    el.className = s.last_error ? 'warn' : '';
    el.title = s.last_error ?? '';
    el.textContent = s.last_error ? `Merkeze aktarılamıyor, ${s.pending} kayıt sırada` : s.pending ? `${s.pending} kayıt sırada` : s.last_success_at ? `Merkezle eşit, ${clock(s.last_success_at)}` : 'Henüz aktarım yok';
    if (s.update_urgent && !$('#toast').dataset.urgent && state.user.is_owner) { $('#toast').dataset.urgent = 1; toast('Önemli bir güncelleme hazır: Ayarlar > Yedek ve güncelleme'); }
    const mods = { modules: s.modules, closed_modules: s.closed_modules, modules_off: s.modules_off }; const key = JSON.stringify([mods, s.open_deliveries > 0]);
    if (key !== lastModules) { lastModules = key; Object.assign(state.settings, mods); deliveries = s.open_deliveries; drawNav(); if (!VIEWS[view].ok() && !orders.isOpen()) go('home'); else if (['home', 'back', 'modules'].includes(view)) refresh(); }
    const days = s.subscription_days; const due = s.license_due;
    $('#subscription').hidden = days == null && !due;
    $('#subscription').textContent = due ? `Ödenmemiş fatura: ${tl(due.total)}. ${due.days_left < 0 ? 'Son ödeme günü geçti.' : 'Son ödeme günü yaklaşıyor.'} Ayrıntı Ayarlar > Lisans ekranında.` : days == null ? '' : s.subscription_locked ? 'Süre doldu. Satış sürer; menü ve masa düzenleme kapalı. Yenilemek için satıcınızı arayın.' : days < 0 ? `Süre doldu. Satış sürer; ${s.subscription_lock_in} gün sonra menü ve masa düzenleme kapanır. Yenilemek için satıcınızı arayın.` : days === 0 ? 'Aboneliğin son günü bugün. Yenilemek için satıcınızı arayın.' : `Aboneliğin bitmesine ${days} gün kaldı. Yenilemek için satıcınızı arayın.`;
    $('#clock').hidden = !isOn('staff') && !s.working;
    $('#clock').textContent = s.working ? 'Mesai bitir' : 'Mesai başlat';
    const waiting = s.incoming + s.platform_cancels + s.platform_notices;
    $('#incoming').hidden = !(waiting || s.planned) || !can('order'); $('#incoming').classList.toggle('planli', !waiting);
    $('#incoming').textContent = s.platform_cancels ? `Platform iptal etti: ${s.platform_cancels}` : s.platform_notices ? `Platform uyarısı: ${s.platform_notices}` : s.incoming ? `Yeni sipariş: ${s.incoming}` : `İleri saatli: ${s.planned}`;
    if (waiting > lastIncoming && can('order')) beep();
    lastIncoming = waiting;
    $('#ready').hidden = !s.ready; $('#ready').textContent = `Servise hazır: ${s.ready}`;
    if (s.ready > lastReady && view !== 'kitchen') beep();
    lastReady = s.ready;
    $('#messages').hidden = !s.messages; $('#messages').textContent = `Mesaj: ${s.messages}`;
    counts = { reservations: s.reservation_requests, stock: s.transfers, office: can('finance') ? s.purchase_requests : 0, bank: can('finance') ? s.cheques_due : 0, staff: can('staff') ? s.leaves + s.tasks : 0, mine: can('staff') ? 0 : s.tasks };
    if (JSON.stringify(counts) !== badges) { badges = JSON.stringify(counts); drawNav(); if (view === 'home') refresh(); }
    if (s.call && s.call.id !== lastCall && can('order') && can('customers')) {
      lastCall = s.call.id;
      dialog('Gelen arama', (close) => h('div', { class: 'stack' }, h('h2', {}, `Arayan: ${s.call.customer?.name ?? 'Kayıtsız numara'}`), h('p', {}, `0${s.call.phone}`),
        h('button', { class: 'primary', onclick: () => { close(); orders.newOrder('delivery', ui, s.call.phone); } }, 'Paket siparişi aç'), h('button', { class: 'quiet', onclick: close }, 'Kapat')));
    }
    const f = s.fiscal;
    $('#fiscal').hidden = !f || !can('payment') || (f.connected && !f.trial && !f.conflicts);
    $('#fiscal').textContent = !f ? '' : f.conflicts ? `İşlenemeyen fiş: ${f.conflicts}` : f.connected ? 'Yazarkasa: deneme' : 'Yazarkasa bağlı değil';
    $('#fiscal').title = f?.error ?? '';
    const p = $('#printer');
    p.hidden = !s.print_problems.length;
    p.textContent = `Basılamayan fiş: ${s.print_problems.length}`;
    p.onclick = () => dialog('Basılamayan fişler', (close) => {
      const run = (path) => guard(async () => { await api(path, {}); close(); refreshStatus(); });
      return h('div', { class: 'stack' }, h('h2', {}, 'Basılamayan fişler'),
        s.print_problems.map((j) => h('p', {}, `${j.title}: ${j.printer} (${j.status === 'failed' ? 'zaman aşımı' : `yeniden deneniyor, ${j.last_error}`})`)),
        h('button', { class: 'primary', onclick: run('/print-jobs/retry') }, 'Tekrar yazdır'), h('button', { onclick: run('/print-jobs/dismiss') }, 'Zaman aşımına uğrayanları kaldır'),
        h('button', { class: 'quiet', onclick: close }, 'Kapat'));
    });
  } catch { el.className = 'warn'; el.textContent = 'Kasa bağlantısı yok'; }
}

// Satırın veya ayar kutusunun her yeri, içindeki tek Düzenle/Ayrıntı düğmesi gibi çalışır.
main.addEventListener('click', (e) => {
  if (e.target.closest('button, a, input, select, textarea, label, summary') || getSelection()?.toString()) return;
  const list = e.target.closest('tr, .ayar > section.panel')?.querySelectorAll('button:not(:disabled), a, input, select') ?? [];
  if (list.length === 1 && ['Düzenle', 'Ayrıntı'].includes(list[0].textContent)) list[0].click();
});
$('#brand').replaceWith(Object.assign(logo(), { id: 'brand', onclick: () => state.user && go('home') }));
guard(showLogin)();
setInterval(() => { if (!document.hidden) refresh(); }, 3000);
setInterval(refreshStatus, 5000);
