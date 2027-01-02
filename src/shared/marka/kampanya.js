// Kampanya türü alanları: kasa menüsü ve merkez paneli aynı formu kullanır.
export function dealFields({ h, field, pick }, c) {
  const n = (value, min, max) => h('input', { type: 'number', inputmode: 'numeric', min, max, value }); const kind = pick([['percent', 'Yüzde indirim'], ['deal', '3 al 2 öde gibi'], ['gift', 'Alana hediye ürün']], c?.kind ?? 'percent');
  const pct = n(c?.percent ?? 20, 1, 100); const buy = n(c?.buy_qty ?? 3, 1, 50); const pay = n(c?.pay_qty ?? 2, 1, 49); const gift = n(c?.gift_qty ?? 1, 1, 20); const sum = h('p', { class: 'muted' }); const hooks = [];
  const boxes = { percent: [field('İndirim (%)', pct)], deal: [field('Kaç tane alınca', buy), field('Kaç tanesi ödensin', pay)], gift: [] }; const buy2 = n(c?.buy_qty ?? 1, 1, 50); boxes.gift = [field('Kaç tane alınca', buy2), field('Kaç hediye verilsin', gift)];
  const draw = () => { for (const [k, list] of Object.entries(boxes)) list.forEach((b) => { b.hidden = k !== kind.value; }); sum.textContent = { percent: 'Ürün eklenirken fiyatı düşer.', deal: `${buy.value} ürün alan ${pay.value} tanesini öder. Ucuz olanlar bedava olur, yeni ${buy.value} ürün yeni hak verir.`, gift: 'Hak kazanılınca adisyonda yeşil “Hediyeyi ekle” düğmesi çıkar.' }[kind.value]; hooks.forEach((f) => f(kind.value)); };
  [kind, buy, pay].forEach((x) => x.addEventListener('input', draw)); draw();
  return { el: h('div', { class: 'stack' }, field('Kampanya türü', kind), Object.values(boxes).flat(), sum), onKind: (f) => { hooks.push(f); f(kind.value); }, get value() { return { kind: kind.value, percent: Number(pct.value), buy_qty: Number(kind.value === 'gift' ? buy2.value : buy.value), pay_qty: Number(pay.value), gift_qty: Number(gift.value) }; } };
}
export const dealText = (c, gift) => ({ deal: `${c.buy_qty} al ${c.pay_qty} öde`, gift: `${c.buy_qty} alana ${c.gift_qty} ${gift ?? 'hediye'}` }[c.kind] ?? `%${c.percent}`);
