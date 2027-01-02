// Ürün seçeneklerinin yazı hali. Kasa ve merkez aynı biçimi kullanır: "Porsiyon*: Tam, Bir buçuk +150" (* zorunlu, + birden çok seçim, +2 iki seçim). @Ayran: menü parçası, kendi stoğundan düşer.
const money = (k) => `${Math.floor(k / 100)}${k % 100 ? `.${String(k % 100).padStart(2, '0')}` : ''}`;
export const optionsToText = (groups) => (groups ?? []).map((g) => `${g.name}${g.required ? '*' : ''}${g.multi ? '+' : ''}${g.count ?? ''}: ${g.choices.map((c) => (c.product_id || c.part ? '@' : '') + c.name + (c.price ? ` +${money(c.price)}` : '') + (c.factor ? ` x${c.factor}` : '')).join(', ')}`).join('\n');
// find(ad): menü parçasını bulur, seçeneğe eklenecek alanları döner; bulamazsa null.
export function textToOptions(t, find) {
  return t.split('\n').map((l) => l.trim()).filter(Boolean).map((line) => {
    const m = /^([^:*+]+?)\s*([*+]*)(\d*)\s*:\s*(.+)$/.exec(line);
    if (!m) throw new Error(`Seçenek satırı anlaşılamadı: ${line}`);
    return { name: m[1], required: m[2].includes('*'), multi: m[2].includes('+'), ...(m[3] && { count: Number(m[3]) }), choices: m[4].split(',').map((c) => {
      const [, name, price, factor] = /^(.*?)(?:\s*\+\s*([\d.]+))?(?:\s+x([\d.]+))?$/.exec(c.trim());
      const kurus = price ? Math.round(Number(price.replace(/\.(?=\d{3}(\D|$))/g, '')) * 100) : 0;
      if (!name || !Number.isInteger(kurus)) throw new Error(`Seçenek anlaşılamadı: ${c}`);
      if (!name.startsWith('@')) return { name, price: kurus, ...(factor && { factor: Number(factor) }) };
      const part = find(name.slice(1).trim()); if (!part) throw new Error(`Menü parçası bulunamadı: ${name.slice(1).trim()}. Ürün adını aynen yazın.`);
      return { price: kurus, ...part, ...(factor && { factor: Number(factor) }) };
    }) };
  });
}
