import { $, h, tl, clock, guard, toast, dialog, field, check, pinPad, api, can, state } from './core.js';
import * as orders from './orders.js';
import './klavye.js';
import * as cash from './cash.js';
import * as admin from './admin.js';
import * as modules from './modules.js';
import { office } from './ofis.js';
import { license } from './lisans.js';
import { staff } from './personel.js';
import { icon, logo } from '/marka/simge.js';

const main = $('#main');
const VIEWS = {
  tables: { label: 'Masalar', load: orders.load, render: orders.render, ok: () => true },
  takeaway: { label: 'Al Götür', load: orders.load, render: orders.renderTakeaway, ok: () => can('order') },
  delivery: { label: 'Paket Servis', ...modules.delivery, ok: () => can('order') },
  kitchen: { label: 'Mutfak', load: () => api('/kitchen'), render: orders.renderKitchen, ok: () => true },
  cash: { label: 'Kasa', load: cash.load, render: cash.render, ok: () => can('payment') },
  customers: { label: 'Müşteriler', ...modules.customers, ok: () => can('customers') },
  reservations: { label: 'Rezervasyon', ...modules.reservations, ok: () => can('order') },
  stock: { label: 'Stok', ...modules.stock, ok: () => can('stock') && (!state.modules || state.modules.includes('stock')) },
  office: { label: 'Alış ve gider', ...office, ok: () => can('finance') },
  staff: { label: 'Personel', ...staff, ok: () => can('staff') },
  mine: { label: 'Vardiyam', ...staff, ok: () => !can('staff') },
  menu: { label: 'Menü', load: admin.loadMenu, render: admin.renderMenu, ok: () => can('menu') },
  license: { label: 'Lisans', ...license, ok: () => state.user.is_owner },
  report: { label: 'Gün Sonu', ok: () => can('reports') },
  analysis: { label: 'Ayrıntılı raporlar', ok: () => can('reports') },
  ...Object.fromEntries([['general', 'Genel'], ['people', 'Personel ve yetki'], ['layout', 'Masalar ve tablet'], ['printers', 'Yazıcılar'], ['links', 'Bağlantılar'], ['backup', 'Yedek ve güncelleme']].map(([tab, label]) => [tab,
    { label, load: admin.loadSettings, render: (d, ui) => admin.renderSettings(d, ui, tab, label), ok: () => state.user.is_owner || (tab === 'layout' && can('tables')) }])),
};
// İki alan vardır: Satış herkese açık, Arka Ofis yetkili PIN'iyle açılır.
const SALES = [['Satış', ['tables', 'takeaway', 'delivery', 'kitchen', 'cash', 'reservations', 'customers', 'mine']]];
const OFFICE = [['İşletme', ['menu', 'stock', 'office', 'staff']], ['Raporlar', ['report', 'analysis']], ['Ayarlar', ['general', 'people', 'layout', 'printers', 'links', 'backup', 'license']]];
const inOffice = (k) => k === 'back' || OFFICE.some(([, v]) => v.includes(k));
const locked = () => state.settings?.office_lock !== false;
const ICONS = { general: 'settings', people: 'users', layout: 'tables', printers: 'printer', links: 'link', license: 'shield', takeaway: 'shop', mine: 'staff', back: 'shield' };
for (const [k, v] of Object.entries(VIEWS)) if (k !== 'kitchen') { const ok = v.ok; v.ok = () => state.user?.device_kind !== 'kitchen' && ok(); }
const allowed = (keys) => keys.filter((k) => VIEWS[k].ok());
const groups = (list) => list.map(([label, keys]) => [label, allowed(keys)]).filter(([, keys]) => keys.length);
const hasOffice = () => locked() || groups(OFFICE).length > 0;
const sum = (keys) => keys.reduce((n, k) => n + (counts[k] ?? 0), 0);
const badge = (n) => (n ? h('b', { class: 'count' }, String(n)) : null);
const tile = (k) => h('button', { class: 'kart', onclick: () => go(k) }, icon(ICONS[k] ?? k), h('span', {}, VIEWS[k].label), badge(counts[k]));
VIEWS.home = {
  label: 'Ana Sayfa', ok: () => state.user?.device_kind !== 'kitchen',
  load: async () => { const [t, today] = await Promise.all([api('/tables'), can('reports') ? api('/reports/today') : null]); return { ...t, today, counts }; },
  render({ tables, takeaway, today }) {
    const open = [...tables.filter((t) => t.order_id), ...takeaway]; const fact = (label, value) => h('div', {}, h('span', { class: 'muted' }, label), h('b', {}, value));
    const area = (name, text, ic, n, onclick, lock) => h('button', { class: 'alan-dugme', 'aria-label': name, onclick }, icon(ic), h('span', {}, h('b', {}, name), h('span', {}, text)), lock ? h('span', { class: 'kilit' }, icon('shield'), 'PIN ister') : null, badge(n));
    return [h('div', { class: 'ana' },
      h('div', { class: 'spread wrap' }, h('div', {}, h('h1', {}, `Merhaba, ${state.user.name}`), h('span', { class: 'muted' }, new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' }))),
        h('div', { class: 'durum' }, today ? fact('Bugünkü tahsilat', tl(today.total)) : null, fact('Dolu masa', `${tables.filter((t) => t.order_id).length} / ${tables.length}`), fact('Açık hesap', tl(open.reduce((n, t) => n + t.due, 0))))),
      h('div', { class: 'iki-alan' }, area('Satış', 'Masa, al götür, paket servis, mutfak ve kasa', 'cash', sum(SALES[0][1]), () => go('tables')),
        hasOffice() ? area('Arka Ofis', 'Menü, stok, personel, raporlar ve ayarlar', 'office', sum(OFFICE.flatMap(([, k]) => k)), () => go('back'), locked()) : null))];
  },
};
VIEWS.back = {
  label: 'Arka Ofis', ok: () => state.user?.device_kind !== 'kitchen', load: async () => ({ counts }),
  render: () => [h('div', { class: 'ana' }, h('div', {}, h('h1', {}, 'Arka Ofis'), h('span', { class: 'muted' }, state.office ? `${state.user.name} olarak açık. Satışa dönünce kilitlenir.` : '')),
    groups(OFFICE).map(([label, keys]) => h('section', {}, h('h2', {}, label), h('div', { class: 'kartlar buyuk' }, keys.map(tile)))))],
};
let last = {};
let view = null;
let lastData = '';
let generation = 0;

let counts = {};
function drawNav() {
  const item = (k, label, name, n, current) => h('button', { 'aria-current': current && 'page', onclick: () => go(k) }, icon(name), label, badge(n));
  const back = inOffice(view); const list = view === 'home' ? [] : groups(back ? OFFICE : SALES); const shown = list.flatMap(([, k]) => k); const others = Object.keys(counts).filter((k) => view !== 'home' && !shown.includes(k) && VIEWS[k]?.ok());
  $('#nav').replaceChildren(...(VIEWS.home.ok() ? [item('home', 'Ana Sayfa', 'home', sum(others), view === 'home')] : []),
    ...(view === 'home' ? [item('tables', 'Satış', 'cash', sum(SALES[0][1]), false), hasOffice() ? item('back', 'Arka Ofis', 'office', 0, false) : ''] : []),
    ...list.flatMap(([label, keys]) => [h('span', { class: 'alan' }, label), ...keys.map((k) => item(k, VIEWS[k].label, ICONS[k] ?? k, counts[k], k === view))]));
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
  orders.openOrder(table);
  drawNav();
  main.replaceChildren();
  ui.reload();
}
state.onOffice = () => { if (!state.office) return; document.querySelectorAll('dialog').forEach((d) => d.close()); go('home'); toast('Arka ofis kilitlendi'); };
const ui = {
  // Veri değişmediyse ekran yeniden çizilmez; dokunma ve yazma bölünmez.
  show(data, force) {
    generation++;
    const key = JSON.stringify(data) + (view === 'kitchen' || view === 'reservations' || (['tables', 'takeaway'].includes(view) && !orders.isOpen()) ? Math.floor(Date.now() / 60000) : '');
    if (key === lastData && !force) return;
    lastData = key;
    const scroll = ['.lines', '.products'].map((s) => $(s)?.scrollTop ?? 0);
    main.replaceChildren(...(orders.isOpen() ? orders : VIEWS[view]).render(data, ui));
    ['.lines', '.products'].forEach((s, i) => { if ($(s)) $(s).scrollTop = scroll[i]; });
  },
  openOrder(t) { go(['takeaway', 'delivery'].includes(view) ? view : 'tables', t); }, // adisyon kapanınca açıldığı ekrana dönülür
  newOrder: (type, phone) => orders.newOrder(type, ui, phone),
  reload() { lastData = ''; generation++; return refresh(); },
};
const refresh = guard(async () => {
  if (!state.user || !view) return;
  const g = generation;
  if (view === 'report') { if (!main.children.length) await cash.loadReport(main, () => g === generation); return; }
  if (view === 'analysis') { if (!main.children.length) await modules.loadAnalysis(main, () => g === generation); return; }
  const data = await (orders.isOpen() ? orders : VIEWS[view]).load();
  if (g === generation && state.user) ui.show(data); // bu arada ekran değiştiyse eski veri atılır
});

// Giriş -------------------------------------------------------------------------
async function showLogin() {
  generation++;
  if (state.user && view) last = { user: (state.login ?? state.user).id, view: inOffice(view) && locked() ? 'home' : view };
  state.user = null; state.login = null; state.office = false; view = null; lastData = '';
  document.querySelectorAll('dialog').forEach((d) => d.close());
  document.body.classList.add('locked');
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
  const first = user.device_kind === 'kitchen' ? 'kitchen' : can('reports') ? 'home' : 'tables';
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

let lastIncoming = 0; let lastReady = 0; let badges = '';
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
    if (JSON.stringify(state.modules ?? null) !== JSON.stringify(s.modules)) { state.modules = s.modules; drawNav(); }
    const days = s.subscription_days; const due = s.license_due;
    $('#subscription').hidden = days == null && !due;
    $('#subscription').textContent = due ? `Ödenmemiş fatura: ${tl(due.total)}. ${due.days_left < 0 ? 'Son ödeme günü geçti.' : 'Son ödeme günü yaklaşıyor.'} Ayrıntı Ayarlar > Lisans ekranında.` : days == null ? '' : s.subscription_locked ? 'Süre doldu. Satış sürer; menü ve masa düzenleme kapalı. Yenilemek için satıcınızı arayın.' : days < 0 ? `Süre doldu. Satış sürer; ${s.subscription_lock_in} gün sonra menü ve masa düzenleme kapanır. Yenilemek için satıcınızı arayın.` : days === 0 ? 'Aboneliğin son günü bugün. Yenilemek için satıcınızı arayın.' : `Aboneliğin bitmesine ${days} gün kaldı. Yenilemek için satıcınızı arayın.`;
    $('#clock').textContent = s.working ? 'Mesai bitir' : 'Mesai başlat';
    const waiting = s.incoming + s.platform_cancels + s.platform_notices;
    $('#incoming').hidden = !waiting || !can('order');
    $('#incoming').textContent = s.platform_cancels ? `Platform iptal etti: ${s.platform_cancels}` : s.platform_notices ? `Platform uyarısı: ${s.platform_notices}` : `Yeni sipariş: ${s.incoming}`;
    if (waiting > lastIncoming && can('order')) beep();
    lastIncoming = waiting;
    $('#ready').hidden = !s.ready; $('#ready').textContent = `Servise hazır: ${s.ready}`;
    if (s.ready > lastReady && view !== 'kitchen') beep();
    lastReady = s.ready;
    $('#messages').hidden = !s.messages; $('#messages').textContent = `Mesaj: ${s.messages}`;
    counts = { reservations: s.reservation_requests, stock: s.transfers };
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

$('#brand').replaceWith(Object.assign(logo(), { id: 'brand', onclick: () => state.user && go('home') }));
guard(showLogin)();
setInterval(() => { if (!document.hidden) refresh(); }, 3000);
setInterval(refreshStatus, 5000);
