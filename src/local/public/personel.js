import { h, tl, clock, plain, needTl, toast, guard, dialog, formDialog, field, select, check, api, can, state, shrink } from './core.js';
import { payrollPanel } from './bordro.js';
import { table, panel, head, today, shortDay, dateInput } from './ofis.js';

const input = (value = '', props = {}) => h('input', { value, autocomplete: 'off', ...props });
const PLAN = { work: 'Çalışıyor', off: 'İzinli', annual: 'Yıllık izin', sick: 'Raporlu' };
const PAY = { advance: 'Avans', salary: 'Maaş ödemesi', bonus: 'Prim', deduction: 'Kesinti' };
const addDays = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const monday = (d) => addDays(d, -((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7));
let week = null; let month = null;
const planText = (p) => (!p ? '–' : p.kind === 'work' ? `${p.start_time}-${p.end_time}` : PLAN[p.kind]);

export const staff = {
  load: async () => {
    week ??= monday(today());
    const [myLeaves, tasks, lists, mine, manage] = await Promise.all([api('/my-leaves'), api('/tasks'), api('/checklists'), api('/my-shifts'), can('staff') ? Promise.all([api('/leaves'), api(`/shifts?start=${week}`), api(`/payroll${month ? `?month=${month}` : ''}`), api('/assets'), api(`/payslips?month=${month ?? today().slice(0, 7)}`)]) : null]);
    return { myLeaves, tasks, lists, mine, leaves: manage?.[0], shifts: manage?.[1], payroll: manage?.[2], assets: manage?.[3], slips: manage?.[4] };
  },
  render({ myLeaves, tasks, lists, mine, leaves, shifts, payroll, assets, slips }, ui) {
    const done = () => ui.reload();
    const run = (l) => () => {
      const rows = l.items.map((i) => { const c = i.kind === 'check' ? check(i.label, false) : null; const n = c ? null : input('', { inputmode: 'decimal', required: true }); const note = input('', { maxlength: 200, placeholder: 'Açıklama (sorun varsa)', 'aria-label': `${i.label} açıklama` });
        const limits = c || (i.min === null && i.max === null) ? '' : ` (${i.min ?? '…'} ile ${i.max ?? '…'} arası)`; const photo = i.photo ? h('input', { type: 'file', accept: 'image/*', capture: 'environment', required: true }) : null; return { c, n, note, photo, el: h('div', { class: 'stack flat' }, c ? c.el : field(`${i.label}${limits}`, n), photo ? field(`${i.label} fotoğrafı`, photo) : null, note) }; });
      formDialog(l.name, rows.map((r) => r.el), async () => {
        const photos = []; for (const [item, x] of rows.entries()) if (x.photo) photos.push({ item, data: await shrink(x.photo.files[0]) });
        const r = await api(`/checklists/${l.id}/runs`, { answers: rows.map((x) => { const v = x.c ? x.c.value : Number(x.n.value.replace(',', '.')); return { value: v, note: x.note.value }; }) });
        let missed = 0; for (const p of photos) await api(`/checklist-runs/${r.id}/photos`, p).catch(() => { missed++; });
        if (missed) toast(`Liste kaydedildi ama ${missed} fotoğraf yüklenemedi`); else
        toast(r.problems ? `Kaydedildi, ${r.problems} sorun var` : 'Kaydedildi'); done();
      }, 'Listeyi tamamla');
    };
    const showRun = (r) => () => dialog('Kontrol kaydı', (close) => h('div', { class: 'stack' }, h('h2', {}, `${r.user_name}, ${clock(r.created_at)}`), r.answers.map((a, n) => h('div', {}, r.photos.filter((f) => f.item === n).map((f) => h('img', { src: `/api/checklist-photos/${f.id}`, alt: `${a.label} fotoğrafı`, style: 'width:100%;border-radius:8px' })), h('div', { class: 'spread' }, a.label, h('b', { class: a.ok ? '' : 'bad' }, a.kind === 'check' ? (a.value ? 'Tamam' : 'Yapılmadı') : a.value.toLocaleString('tr-TR'))), a.note ? h('p', { class: 'muted' }, a.note) : null)), h('button', { class: 'quiet', onclick: close }, 'Kapat')));
    // Madde yazımı: "Buzdolabı sıcaklığı: 0-5" sayı sorar, düz satır işaret kutusudur.
    const editList = (l) => {
      const name = input(l?.name, { required: true, maxlength: 60, placeholder: 'Açılış kontrolü' }); const per = h('input', { type: 'number', min: 1, max: 24, value: l?.per_day ?? 1 }); const on = check('Kullanımda', l?.active ?? true);
      const items = h('textarea', { rows: 6, placeholder: 'Ocaklar temizlendi\nDolap sıcaklığı: 0..5' }, (l?.items ?? []).map((i) => (i.kind === 'check' ? i.label : `${i.label}: ${i.min ?? ''}..${i.max ?? ''}`) + (i.photo ? ' (foto)' : '')).join('\n'));
      formDialog(l ? 'Listeyi düzenle' : 'Yeni kontrol listesi', [field('Ad', name), field('Maddeler (her satıra bir tane)', items), h('p', { class: 'muted' }, 'Ölçüm istenen maddenin sonuna sınırlarını yazın: Dolap sıcaklığı: 0..5. Fotoğraf istenen maddenin sonuna (foto) ekleyin.'), field('Günde kaç kez', per), on.el], async () => {
        const list = items.value.split('\n').map((x) => x.trim()).filter(Boolean).map((line) => { const photo = /\(foto\)$/i.test(line); const x = line.replace(/\s*\(foto\)$/i, ''); const m = /^(.*?):\s*(-?[\d.,]*)\s*\.\.\s*(-?[\d.,]*)$/.exec(x); const n = (v) => (v === '' ? null : Number(v.replace(',', '.'))); return { ...(m ? { label: m[1], kind: 'number', min: n(m[2]), max: n(m[3]) } : { label: x, kind: 'check' }), photo }; });
        await api(l ? `/checklists/${l.id}` : '/checklists', { name: name.value, items: list, per_day: Number(per.value), active: on.value }, l ? 'PUT' : 'POST'); done();
      });
    };
    const clockQr = guard(async () => { const box = h('div', { style: 'width:280px;margin:auto' }); const draw = async () => { box.innerHTML = (await api('/clock-code')).svg; }; await draw();
      dialog('Mesai karekodu', (close) => h('div', { class: 'stack' }, h('h2', {}, 'Mesai karekodu'), h('p', {}, 'Personel kendi telefonuyla okutsun. Önce “Telefondan görsünler” ile sayfası açılmış olmalı.'), box, h('p', { class: 'muted' }, 'Kod 20 saniyede bir değişir. Girişe tablet koyacaksanız Salon ekranları > Mesai karekodu sayfasını açın.'), h('button', { class: 'quiet', onclick: close }, 'Kapat')));
      const timer = setInterval(() => { if (box.isConnected) draw().catch(() => {}); else clearInterval(timer); }, 20_000); });
    const out = [h('h1', { class: 'head' }, 'Personel')];
    const addTask = () => { const title = input('', { required: true, maxlength: 120 }); const who = select([['', 'Herkes'], ...shifts.users.map((u) => [u.id, u.name])]); const due = h('input', { type: 'date' }); const note = h('textarea', { rows: 3, maxlength: 500 });
      formDialog('Görev ver', [field('Görev', title), field('Kime', who), field('Son gün (isteğe bağlı)', due), field('Açıklama', note)], async () => { await api('/tasks', { title: title.value, user_id: who.value || null, due_day: due.value || null, note: note.value }); toast('Görev verildi'); done(); }, 'Görevi ver'); };
    const finish = (t) => () => { const note = input('', { maxlength: 300 }); formDialog(t.title, [t.note ? h('p', {}, t.note) : null, field('Not (isteğe bağlı)', note)], async () => { await api(`/tasks/${t.id}/done`, { note: note.value }); toast('Görev bitti'); done(); }, 'Bitti'); };
    if (tasks.length || can('staff')) out.push(h('section', { class: 'panel scroll' }, head('Görevler', can('staff') ? h('button', { onclick: addTask }, 'Görev ver') : null), table([['Görev'], ['Kime'], ['Son gün'], ['', 1]], tasks.map((t) => [h('span', {}, h('b', {}, t.title), t.central ? h('small', { class: 'muted' }, ' Merkezden') : null), t.user_name ?? 'Herkes', t.due_day ? h('span', { class: t.late && t.status === 'open' ? 'bad' : '' }, shortDay(t.due_day) + (t.late && t.status === 'open' ? ', gecikti' : '')) : '–',
      t.status === 'done' ? `${t.done_by} bitirdi` : h('span', { class: 'row end' }, can('staff') && !t.central ? h('button', { 'aria-label': `${t.title} görevini kaldır`, onclick: () => formDialog('Görevi kaldır', [h('p', {}, t.title)], async () => { await api(`/tasks/${t.id}`, undefined, 'DELETE'); done(); }, 'Kaldır') }, 'Kaldır') : null, h('button', { class: 'onay', 'aria-label': `${t.title} bitti`, onclick: finish(t) }, 'Bitti'))]), 'Açık görev yok.')));
    out.push(h('section', { class: 'panel scroll' }, head('Bugünkü kontrol listeleri', can('staff') ? h('button', { onclick: () => editList() }, 'Liste ekle') : null), table([['Liste'], ['Durum'], ['', 1]], lists.lists.filter((l) => l.active || can('staff')).map((l) => { const n = lists.runs.filter((r) => r.checklist_id === l.id); const bad = n.filter((r) => r.problems).length;
      return [l.name + (l.active ? '' : ' (kapalı)'), h('span', { class: bad ? 'bad' : '' }, `${n.length}/${l.per_day} yapıldı${bad ? `, ${bad} kayıtta sorun` : ''}`), h('span', { class: 'row end' }, n.length ? h('button', { 'aria-label': `${l.name} son kayıt`, onclick: showRun(n[0]) }, 'Son kayıt') : null, l.active ? h('button', { class: n.length < l.per_day ? 'primary' : '', 'aria-label': `${l.name} doldur`, onclick: run(l) }, 'Doldur') : null, can('staff') ? h('button', { 'aria-label': `${l.name} düzenle`, onclick: () => editList(l) }, 'Düzenle') : null)]; }), 'Açılış, kapanış ve hijyen kontrolleri için liste ekleyin.')));
    if (mine.length) out.push(panel('Benim vardiyam', table([['Gün'], ['Plan'], ['Not']], mine.map((p) => [new Date(`${p.day}T12:00:00`).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' }), planText(p), p.note]))));
    const span = (l) => `${shortDay(l.from_day)}${l.days > 1 ? ` - ${shortDay(l.to_day)} (${l.days} gün)` : ''}`; const LEAVE = { pending: 'Bekliyor', approved: 'Onaylandı', rejected: 'Reddedildi' };
    const ask = () => { const kind = select([['off', 'İzin'], ['annual', 'Yıllık izin'], ['sick', 'Rapor']]); const from = dateInput(); const to = dateInput(); from.addEventListener('change', () => { if (to.value < from.value) to.value = from.value; }); const note = input('', { maxlength: 200 });
      formDialog('İzin iste', [field('Tür', kind), h('div', { class: 'actions' }, field('İlk gün', from), field('Son gün', to)), field('Not', note)], async () => { await api('/my-leaves', { kind: kind.value, from_day: from.value, to_day: to.value, note: note.value }); toast('İstek müdüre iletildi'); done(); }, 'İste'); };
    out.push(h('section', { class: 'panel scroll' }, head('İzinlerim', h('button', { onclick: ask }, 'İzin iste')), table([['Gün'], ['Tür'], ['Durum']], myLeaves.slice(0, 5).map((l) => [span(l), PLAN[l.kind], h('span', { class: l.status === 'rejected' ? 'bad' : '' }, LEAVE[l.status])]), 'İzin isteğiniz yok.')));
    const waitingLeaves = leaves?.list.filter((l) => l.status === 'pending') ?? [];
    if (waitingLeaves.length) { const decide = (l, a) => guard(async () => { await api(`/leaves/${l.id}/${a}`, {}); toast(a === 'approve' ? 'Onaylandı, vardiya planına işlendi' : 'Reddedildi'); done(); });
      out.push(h('section', { class: 'panel scroll' }, head('Bekleyen izin istekleri'), table([['Ad'], ['Gün'], ['Tür'], ['Not'], ['', 1]], waitingLeaves.map((l) => [l.user_name, span(l), `${PLAN[l.kind]}${l.kind === 'annual' ? ` (bu yıl ${leaves.annual[l.user_id] ?? 0} gün kullandı)` : ''}`, l.note, h('span', { class: 'row end' }, h('button', { class: 'danger', 'aria-label': `${l.user_name} iznini reddet`, onclick: decide(l, 'reject') }, 'Reddet'), h('button', { class: 'onay', 'aria-label': `${l.user_name} iznini onayla`, onclick: decide(l, 'approve') }, 'Onayla'))])))); }
    if (shifts) {
      const days = Array.from({ length: 7 }, (_, i) => addDays(shifts.start, i));
      const editPlan = (u, d) => {
        const p = shifts.plans.find((x) => x.user_id === u.id && x.day === d); const kind = select([['', 'Plan yok'], ...Object.entries(PLAN)], p?.kind ?? 'work');
        const a = h('input', { type: 'time', value: p?.start_time ?? '09:00' }); const b = h('input', { type: 'time', value: p?.end_time ?? '18:00' }); const note = input(p?.note, { maxlength: 100 });
        const hours = h('div', { class: 'actions' }, field('Başlangıç', a), field('Bitiş', b)); const sync = () => { hours.hidden = kind.value !== 'work'; }; kind.addEventListener('change', sync); sync();
        formDialog(`${u.name}, ${shortDay(d)}`, [field('Durum', kind), hours, field('Not', note)], async () => { await api('/shifts', { user_id: u.id, day: d, kind: kind.value, start_time: a.value, end_time: b.value, note: note.value }, 'PUT'); done(); });
      };
      const phones = () => { const show = (u) => guard(async () => { const r = await api(`/staff/${u.id}/phone`, {}); const qr = h('div', { style: 'width:240px;margin:auto' }); qr.innerHTML = r.svg;
          dialog(`${u.name}: telefon sayfası`, (close) => h('div', { class: 'stack' }, h('h2', {}, u.name), h('p', {}, 'Personel bu kodu kendi telefonuyla okutsun. Vardiyasını ve mesaisini görür, izin ister. Ücret bilgisi görünmez.'), qr, h('p', { class: 'muted' }, 'Kod kişiye özeldir; başkasına göstermeyin. Yeniden açarsanız eskisi kapanır.'), h('button', { class: 'quiet', onclick: () => { close(); done(); } }, 'Kapat'))); });
        dialog('Telefon sayfaları', (close) => h('div', { class: 'stack' }, h('h2', {}, 'Personel telefon sayfası'), shifts.users.map((u) => { const on = leaves.phones.includes(u.id); return h('div', { class: 'spread' }, h('span', {}, u.name, on ? h('span', { class: 'muted' }, ' (açık)') : ''), h('span', { class: 'row' }, on ? h('button', { 'aria-label': `${u.name} sayfasını kapat`, onclick: guard(async () => { await api(`/staff/${u.id}/phone`, undefined, 'DELETE'); close(); done(); }) }, 'Kapat') : null, h('button', { 'aria-label': `${u.name} kodunu göster`, onclick: () => { close(); show(u)(); } }, on ? 'Yeni kod' : 'Kodu göster'))); }), h('button', { class: 'quiet', onclick: close }, 'Kapat'))); };
      const go = (n) => () => { week = addDays(shifts.start, n); done(); };
      out.push(h('section', { class: 'panel scroll' }, head('Vardiya planı', h('button', { 'aria-label': 'Önceki hafta', onclick: go(-7) }, '‹'), h('span', {}, `${shortDay(days[0])} - ${shortDay(days[6])}`), h('button', { 'aria-label': 'Sonraki hafta', onclick: go(7) }, '›'),
        h('button', { onclick: clockQr }, 'Mesai karekodu'), h('button', { onclick: () => phones() }, 'Telefondan görsünler'), h('button', { onclick: guard(async () => { const r = await api('/shifts/copy', { start: shifts.start }); toast(`${r.copied} plan sonraki haftaya kopyalandı`); week = addDays(shifts.start, 7); done(); }) }, 'Sonraki haftaya kopyala')),
      h('table', { class: 'week' }, h('tr', {}, h('th', {}, 'Ad'), days.map((d) => h('th', {}, new Date(`${d}T12:00:00`).toLocaleDateString('tr-TR', { weekday: 'short', day: 'numeric' })))), shifts.users.map((u) => h('tr', {}, h('td', {}, u.name), days.map((d) => { const p = shifts.plans.find((x) => x.user_id === u.id && x.day === d); return h('td', {}, h('button', { class: p && p.kind !== 'work' ? 'reserved' : '', 'aria-label': `${u.name} ${shortDay(d)}: ${planText(p)}`, onclick: () => editPlan(u, d) }, planText(p))); }))))));
    }
    if (payroll) {
      const terms = (u) => () => { const type = select([['monthly', 'Aylık'], ['hourly', 'Saatlik']], u.pay_type ?? 'monthly'); const a = input(plain(u.amount ?? 0), { inputmode: 'decimal' }); const target = input(plain(u.sales_target), { inputmode: 'decimal' });
        formDialog(`${u.name}: ücret`, [field('Ücret türü', type), field('Tutar (TL)', a), field('Aylık satış hedefi (TL, 0 = yok)', target)], async () => { await api(`/staff/${u.id}/terms`, { pay_type: type.value, amount: needTl(a), sales_target: needTl(target, 'Hedef') }, 'PUT'); done(); }); };
      const pay = (u) => () => { const kind = select(Object.entries(PAY)); const a = input('', { inputmode: 'decimal', required: true }); const m = select([['cash', 'Nakit (kasadan)'], ['bank', 'Havale']]); const day = dateInput(); const note = input('', { maxlength: 200 }); const mf = field('Ödeme', m); kind.addEventListener('change', () => { mf.hidden = ['bonus', 'deduction'].includes(kind.value); });
        formDialog(u.name, [field('Kayıt', kind), field('Tutar (TL)', a), mf, field('Tarih', day), field('Not', note)], async () => { await api(`/staff/${u.id}/payments`, { kind: kind.value, amount: needTl(a), method: m.value, day: day.value, note: note.value }); done(); }); };
      const pick = h('input', { type: 'month', class: 'auto', 'aria-label': 'Ay', value: payroll.month, onchange: (e) => { if (e.target.value) { month = e.target.value; done(); } } });
      out.push(h('section', { class: 'panel scroll' }, head('Puantaj ve hakediş', pick), table([['Ad'], ['Gün', 1], ['Saat', 1], ['Geç / gelmedi', 1], ['İzin', 1], ['Rapor', 1], ['Satış', 1], ['Hakediş', 1], ['Ödenecek', 1], ['', 1]], payroll.staff.map((u) => [u.name, u.days, u.hours.toLocaleString('tr-TR'), u.late || '–', u.annual || '–', u.sick || '–', u.sales_target ? `${tl(u.sales)} (%${Math.round((u.sales * 100) / u.sales_target)})` : tl(u.sales), tl(u.earned), tl(u.due),
        h('span', { class: 'row end' }, h('button', { 'aria-label': `${u.name} avans ve ödeme`, onclick: pay(u) }, 'Avans / ödeme'), h('button', { 'aria-label': `${u.name} ücreti`, onclick: terms(u) }, 'Ücret'))])),
      h('p', { class: 'muted', style: 'margin-top:10px' }, 'Bu tablo vergi ve SGK içermez; onlar aşağıdaki Bordro bölümünde. Saatler “Mesai başlat” ve “Mesai bitir” düğmelerinden gelir.')));
    }
    if (slips) out.push(payrollPanel(slips, done));
    if (assets) {
      const edit = (a) => { const name = input(a?.name, { required: true, maxlength: 80 }); const serial = input(a?.serial, { maxlength: 60 }); const place = input(a?.place, { maxlength: 60 }); const u = select([['', 'Kimsede değil'], ...(shifts?.users ?? []).map((x) => [x.id, x.name])], a?.user_id ?? ''); const note = input(a?.note, { maxlength: 200 }); const on = check('Kullanımda', a?.active ?? true);
        formDialog(a ? 'Demirbaşı düzenle' : 'Yeni demirbaş', [field('Ad', name), field('Seri no', serial), field('Yer', place), field('Zimmetli personel', u), field('Not', note), on.el], async () => { await api(a ? `/assets/${a.id}` : '/assets', { name: name.value, serial: serial.value, place: place.value, user_id: u.value || null, note: note.value, active: on.value }, a ? 'PUT' : 'POST'); done(); }); };
      const print = (a) => () => { const area = h('div', { id: 'print' }, h('h2', {}, state.settings.restaurant_name), h('p', {}, 'Zimmet tutanağı'), h('p', {}, `${a.name}${a.serial ? `, seri no ${a.serial}` : ''}`), h('p', {}, `${a.user_name}, ${a.given_on ? shortDay(a.given_on) : ''}`), h('p', { style: 'margin-top:12mm' }, 'Teslim eden:'), h('p', { style: 'margin-top:12mm' }, 'Teslim alan:')); document.body.append(area); window.print(); area.remove(); };
      out.push(h('section', { class: 'panel scroll' }, head('Demirbaş ve zimmet', h('button', { onclick: () => edit() }, 'Demirbaş ekle')), table([['Ad'], ['Seri no'], ['Yer'], ['Kimde'], ['', 1]], assets.map((a) => [a.name + (a.active ? '' : ' (kullanım dışı)'), a.serial || '–', a.place || '–', a.user_name ? `${a.user_name}, ${shortDay(a.given_on)}` : '–', h('span', { class: 'row end' }, a.user_name ? h('button', { 'aria-label': `${a.name} tutanağı`, onclick: print(a) }, 'Tutanak') : null, h('button', { 'aria-label': `${a.name} düzenle`, onclick: () => edit(a) }, 'Düzenle'))]), 'Tablet, telsiz, üniforma gibi teslim ettiklerinizi yazın.')));
    }
    return out;
  },
};
