// İşlem kayıtları ekranı ve adisyon geçmişi: kim, ne zaman, hangi cihazdan ne yaptı.
import { h, guard, dialog, select, api, clock } from './core.js';
import { today, dateInput } from './ofis.js';

const TONE = { Adisyon: 'turuncu', Ödeme: 'yesil', Mutfak: 'kirmizi', Kasa: 'yesil', Paket: 'yesil', Menü: 'turuncu', Stok: 'mavi', Müşteri: 'mavi', Personel: 'mor', 'Alış ve gider': 'yesil', Rezervasyon: 'mor', Ayarlar: 'gri', Giriş: 'gri' };
const who = (r) => [h('b', {}, r.user), r.approver ? h('span', { class: 'muted' }, `Onay: ${r.approver}`) : null, r.device ? h('span', { class: 'muted' }, r.device) : null];
const what = (r) => [h('b', {}, r.title), r.detail ? h('span', {}, r.detail) : null];
const shortDay = (d) => new Date(d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
const row = (r, day, open) => h('div', { class: 'kayit' }, h('span', { class: 'num vakit' }, clock(r.at), day ? h('span', { class: 'muted' }, shortDay(r.at)) : null), h('span', { class: `etiket ${TONE[r.area] ?? 'gri'}` }, r.area), h('div', { class: 'ne' }, what(r)), h('div', { class: 'kim' }, who(r)),
  open && r.order_id ? h('button', { 'aria-label': `Adisyon ${r.order_no} geçmişi`, onclick: () => orderHistory(r.order_id, r.order_no) }, `Adisyon ${r.order_no}`) : null);

export const orderHistory = guard(async (id, no) => { const list = await api(`/orders/${id}/log`);
  dialog('Adisyon geçmişi', (close) => h('div', { class: 'stack genis' }, h('h2', {}, `Adisyon ${no} geçmişi`), list.length ? h('div', { class: 'kayitlar' }, list.map((r) => row(r, false, false))) : h('p', { class: 'muted' }, 'Bu adisyon için kayıt yok. Kayıtlar bu sürümden sonraki işlemlerle başlar.'), h('button', { class: 'quiet', onclick: close }, 'Kapat'))); });

const filter = { from: '', to: '', area: '', user: '', q: '' };
export const logView = {
  load: async () => { const t = today(); filter.from ||= t; filter.to ||= t; return { first: true }; },
  render() {
    const from = dateInput(filter.from); const to = dateInput(filter.to); from.setAttribute('aria-label', 'İlk gün'); to.setAttribute('aria-label', 'Son gün');
    const box = h('div', { class: 'kayitlar' }); const more = h('button', { hidden: true }, 'Daha eskiler'); const q = h('input', { type: 'search', placeholder: 'Masa, ürün veya kişi ara', 'aria-label': 'Kayıtlarda ara', autocomplete: 'off', value: filter.q });
    const area = h('div', { class: 'row wrap suzgec', role: 'group', 'aria-label': 'Alan' }); const user = h('span', {}); const file = h('a', { class: 'button', download: true }, 'Excel’e aktar'); let turn = 0; let last = null;
    const query = (extra = {}) => new URLSearchParams(Object.entries({ ...filter, ...extra }).filter(([, v]) => v)).toString();
    const load = guard(async (add = false) => {
      const g = ++turn; const r = await api(`/log?${query(add && last ? { before: last.cursor, before_id: last.id } : {})}`); if (g !== turn) return;
      last = r.rows.at(-1) ?? last; more.hidden = !r.more; file.href = `/api/log.csv?${query()}`; const many = filter.from !== filter.to;
      const nodes = r.rows.map((x) => row(x, many, true)); if (add) box.append(...nodes); else box.replaceChildren(...(nodes.length ? nodes : [h('p', { class: 'muted' }, 'Bu seçimle kayıt bulunamadı.')]));
      area.replaceChildren(...['', ...r.areas].map((a) => h('button', { 'aria-pressed': String(filter.area === a), onclick: () => { filter.area = a; load(); } }, a || 'Hepsi')));
      const s = select([['', 'Herkes'], ...r.users.map((n) => [n, n])], filter.user); s.setAttribute('aria-label', 'Personel'); s.addEventListener('change', () => { filter.user = s.value; load(); }); user.replaceChildren(s);
    });
    from.addEventListener('change', () => { if (!from.value) return; filter.from = from.value; if (filter.to < filter.from) filter.to = to.value = filter.from; load(); });
    to.addEventListener('change', () => { if (!to.value) return; filter.to = to.value; if (filter.from > filter.to) filter.from = from.value = filter.to; load(); });
    let wait; q.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(() => { filter.q = q.value.trim(); load(); }, 300); }); more.addEventListener('click', () => load(true)); load();
    return [h('div', { class: 'spread head' }, h('h1', {}, 'İşlem kayıtları'), file), h('section', { class: 'panel' }, h('div', { class: 'kayit-suz' }, from, to, user, q), area), h('section', { class: 'panel' }, box, more)];
  },
};
