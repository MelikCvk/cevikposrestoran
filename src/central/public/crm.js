// Firma panelindeki Müşteriler (CRM) ekranı. Buradaki değişiklik bütün kasalara gider.
const LIST = [['all', 'Hepsi'], ['loyal', 'Müdavimler'], ['top', 'En çok harcayan'], ['fresh', 'Yeni gelen'], ['lost', 'Gelmeyen'], ['birthday', 'Doğum günü yakın'], ['debt', 'Borcu olan']];
const HINT = { loyal: 'Son 30 günde en az 4 kez gelenler.', top: 'Son 30 günde en çok harcayanlar.', fresh: 'İlk kez son 30 günde gelenler.', lost: 'En az 2 kez gelip son 30 gündür gelmeyenler.', birthday: 'Bugün ve önümüzdeki 6 gün.', debt: 'Veresiye borcu olanlar.' };
const phoneText = (p) => (p ? `0${p.slice(0, 3)} ${p.slice(3, 6)} ${p.slice(6, 8)} ${p.slice(8)}` : '');

export const crm = ({ h, tl, when, api, guard, table, form, field, scope }) => {
  const state = { q: '', group: 'all', page: 0 }; const view = () => document.getElementById('view'); const redraw = guard(() => views.crm[1](view()));
  const day = (d) => (d ? new Date(d).toLocaleDateString('tr-TR') : '');
  const edit = (c, after) => {
    const input = (v, props) => h('input', { value: v ?? '', ...props }); const name = input(c?.name, { required: true, maxlength: 60 }); const phone = input(phoneText(c?.phone), { type: 'tel', maxlength: 20, placeholder: '05xx xxx xx xx' });
    const birthday = input(c?.birthday, { type: 'date' }); const cardNo = input(c?.card_no, { maxlength: 40 }); const note = h('textarea', { rows: 2, maxlength: 300 }); note.value = c?.note ?? '';
    const box = h('div', { style: 'display:grid;gap:8px' }); const rows = [];
    const add = (a) => { const label = input(a?.label ?? 'Ev', { maxlength: 30, 'aria-label': 'Adres adı', style: 'width:110px' }); const address = input(a?.address, { maxlength: 300, 'aria-label': 'Adres', style: 'flex:1;min-width:180px' }); const r = { label, address }; rows.push(r);
      const el = h('div', { class: 'row' }, label, address, h('button', { type: 'button', onclick: () => { rows.splice(rows.indexOf(r), 1); el.remove(); } }, 'Sil')); box.append(el); };
    (c?.addresses ?? []).forEach(add);
    form(c ? 'Müşteriyi düzenle' : 'Yeni müşteri', [field('Ad', name), field('Telefon', phone), field('Doğum günü', birthday), field('Kart numarası', cardNo), field('Not', note), h('p', { class: 'muted' }, 'Adresler'), box, h('div', {}, h('button', { type: 'button', onclick: () => add() }, 'Adres ekle'))], async () => {
      const r = await api(`/crm${c ? `/${c.id}` : ''}${scope()}`, { name: name.value, phone: phone.value, birthday: birthday.value || null, card_no: cardNo.value, note: note.value, active: true, addresses: rows.filter((x) => x.address.value.trim()).map((x) => ({ label: x.label.value, address: x.address.value })) }, c ? 'PUT' : 'POST');
      guard(after)(r);
    });
  };
  const share = guard(async () => {
    const d = await api('/crm/share'); const box = (v) => h('input', { type: 'checkbox', checked: v }); const points = box(d.points); const credit = box(d.credit); const side = (v, plus, minus) => (v ? `${tl(Math.abs(v))} ${v > 0 ? plus : minus}` : '');
    form('Ortak puan ve veresiye', [h('label', { class: 'row' }, points, 'Kazanılan puan bütün şubelerde kullanılsın'), h('label', { class: 'row' }, credit, 'Veresiye ve kapora bütün şubelerde ortak olsun'),
      h('p', { class: 'muted' }, 'Veresiyede şubelerdeki en yüksek sınır geçerli olur. Kasanın interneti kesikse öbür şubelerin puanı ve kaporası harcanmaz, borcu yine sayılır.'), d.old.length > 0 && h('p', { class: 'stale', role: 'alert' }, `Açmak için önce kasası güncellenecek şubeler: ${d.old.join(', ')}`),
      h('h3', { style: 'margin:0' }, 'Şubelerin hesabı'), table([['Şube'], ['Puan', 1], ['Veresiye', 1]], d.branches.map((b) => [b.name, side(b.points, 'verdi', 'fazla harcandı'), side(b.balance, 'alacağı var', 'kapora aldı')])), h('p', { class: 'muted' }, 'Bir şubede kazanılan puan başka şubede harcanınca aradaki fark burada görünür; şubelerin sahibi ayrıysa hesaplaşmada kullanın.')],
    async () => { await api(`/crm/share${scope()}`, { points: points.checked, credit: credit.checked }); redraw(); });
  });
  async function detail(id) {
    const c = await api(`/crm/${id}`); const again = () => detail(id);
    const limit = (b) => { const v = h('input', { value: String(b.credit_limit / 100).replace('.', ','), inputmode: 'decimal', required: true });
      form(`${b.name}: veresiye sınırı`, [field('Sınır (TL, 0 = veresiye yok)', v), h('p', { class: 'muted' }, 'Şubede Ayarlar > Genel bölümünden merkeze izin verilmiş olmalı. Sonucu Şubelere gönder ekranında görürsünüz.')], async () => {
        const n = Math.round(Number(v.value.trim().replace(/\.(?=\d{3})/g, '').replace(',', '.')) * 100); if (!Number.isInteger(n) || n < 0) throw new Error('Tutarı 500 veya 500,50 gibi yazın');
        await api(`/crm/${id}/limit${scope()}`, { restaurant_id: b.id, credit_limit: n }); }, 'Şubeye gönder'); };
    view().replaceChildren(h('div', { class: 'top' }, h('div', {}, h('button', { onclick: redraw }, '‹ Müşteriler'), h('h1', {}, c.name)), h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => edit(c, again) }, 'Düzenle'),
      h('button', { onclick: () => form('KVKK: müşteriyi sil', [h('p', {}, `${c.name} için ad, telefon ve adresler burada ve bütün şubelerde kalıcı olarak silinir. Satış tutarları kalır.`)], async () => { await api(`/crm/${id}/erase${scope()}`, {}); redraw(); }, 'Kalıcı olarak sil') }, 'KVKK: sil'))),
    h('section', {}, h('p', {}, [phoneText(c.phone), c.birthday && `Doğum günü ${day(`${c.birthday}T12:00`)}`, c.card_no && `Kart ${c.card_no}`].filter(Boolean).join(' · ') || 'Telefon kayıtlı değil'), c.note && h('p', {}, c.note), c.addresses.map((a) => h('p', { class: 'muted' }, `${a.label}: ${a.address}`)),
      h('p', {}, h('b', {}, `${c.visits} ziyaret, toplam ${tl(c.total)}`), c.visits ? `, ortalama ${tl(Math.round(c.total / c.visits))}. Son geliş ${day(c.last)}.` : '')),
    c.favorites.length ? h('section', {}, h('h2', {}, 'En çok aldıkları'), h('p', {}, c.favorites.map((f) => `${f.name} (${f.qty})`).join(', '))) : '',
    h('section', {}, h('h2', {}, 'Şubelerdeki hesabı'), h('p', { class: 'muted' }, c.share.points && c.share.credit ? 'Puan ve veresiye bütün şubelerde ortaktır.' : c.share.points ? 'Puan ortaktır. Veresiye her şubenin kendi hesabıdır.' : c.share.credit ? 'Veresiye ortaktır; şubelerdeki en yüksek sınır geçerlidir. Puan her şubenin kendi hesabıdır.' : 'Puan ve veresiye her şubenin kendi hesabıdır, kazanıldığı şubede kullanılır.'),
      (c.share.points || c.share.credit) && c.branches.length ? h('p', {}, h('b', {}, [c.share.points && `Ortak puan ${tl(c.branches.reduce((a, b) => a + b.points, 0))}`, c.share.credit && ((b) => (b < 0 ? `${tl(-b)} alacaklı` : `ortak veresiye ${tl(b)}`))(c.branches.reduce((a, b) => a + b.balance, 0))].filter(Boolean).join(', '))) : '', table([['Şube'], ['Veresiye', 1], ['Puan', 1], ['Veresiye sınırı', 1], ['']], c.branches.map((b) => [b.name, b.balance < 0 ? `${tl(-b.balance)} alacaklı` : tl(b.balance), tl(b.points), tl(b.credit_limit), h('button', { onclick: () => limit(b) }, 'Sınırı değiştir')]), 'Henüz hiçbir şubede işlemi yok.')),
    h('section', {}, h('h2', {}, 'Son siparişleri'), table([['Tarih'], ['Şube'], ['İçerik'], ['Tutar', 1]], c.orders.map((o) => [when(o.closed_at), o.branch, h('span', { style: 'white-space:normal' }, o.items ?? ''), tl(o.total)]), 'Kapanmış siparişi yok.')));
    scrollTo(0, 0);
  }
  const views = { crm: ['Müşteriler (CRM)', async (el) => {
    if (!scope.ready()) { el.replaceChildren(h('h1', {}, 'Müşteriler (CRM)'), h('p', {}, 'Önce üstten firma seçin.')); return; }
    const d = await api(`/crm?group=${state.group}&page=${state.page}&q=${encodeURIComponent(state.q)}`); const pages = Math.ceil(d.total / 100);
    const q = h('input', { type: 'search', value: state.q, placeholder: 'Ad, telefon veya kart numarası', 'aria-label': 'Müşteri ara', style: 'flex:1;min-width:220px' });
    el.replaceChildren(h('div', { class: 'top' }, h('h1', {}, 'Müşteriler (CRM)'), h('div', { class: 'row' }, h('button', { onclick: share }, 'Ortak puan ve veresiye'), h('button', { class: 'primary', onclick: () => edit(null, (r) => detail(r.id)) }, 'Müşteri ekle'))),
      h('form', { class: 'row', style: 'margin-top:14px', onsubmit: (e) => { e.preventDefault(); state.q = q.value.trim(); state.page = 0; redraw(); } }, q, h('button', {}, 'Ara')),
      h('div', { class: 'row', role: 'group', 'aria-label': 'Müşteri grubu', style: 'flex-wrap:wrap;margin:12px 0' }, LIST.map(([k, t]) => h('button', { class: k === state.group && 'primary', 'aria-pressed': String(k === state.group), onclick: () => { state.group = k; state.page = 0; redraw(); } }, t))),
      h('p', { class: 'muted' }, HINT[state.group] ?? 'Kasada veya burada yapılan değişiklik bütün şubelere gider.'),
      h('section', {}, table([['Ad'], ['Telefon'], ['Ziyaret', 1], ['Son geliş'], ['Toplam', 1], ['Veresiye', 1], ['']], d.customers.map((c) => [c.name, phoneText(c.phone), c.visits, day(c.last), tl(c.total), c.balance ? (c.balance < 0 ? `${tl(-c.balance)} alacaklı` : tl(c.balance)) : '', h('button', { 'aria-label': `${c.name} ayrıntısı`, onclick: guard(() => detail(c.id)) }, 'Aç')]),
        state.q || state.group !== 'all' ? 'Bu ölçüye uyan müşteri yok.' : 'Henüz müşteri yok. Kasada kaydedilen müşteriler birkaç saniye içinde burada görünür.')),
      h('div', { class: 'row' }, h('span', { class: 'muted' }, `${d.total} müşteri`), pages > 1 && [h('button', { disabled: state.page === 0, onclick: () => { state.page--; redraw(); } }, 'Önceki'), h('span', {}, `${state.page + 1} / ${pages}`), h('button', { disabled: state.page >= pages - 1, onclick: () => { state.page++; redraw(); } }, 'Sonraki')]));
    q.addEventListener('search', () => { if (!q.value && state.q) { state.q = ''; state.page = 0; redraw(); } });
  }] };
  return views;
};
