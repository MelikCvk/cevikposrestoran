// Köprü programının satır düzenini taklit eder; sürücü testinde kullanılır.
import { createInterface } from 'node:readline';
const out = (...x) => process.stdout.write(`${x.join('\t')}\n`);
out('A'); out('D', 1, 'AV0000000001');
createInterface({ input: process.stdin }).on('line', (l) => {
  const [no, cmd, body] = l.split('\t');
  if (cmd === 'M') out('Y', no, 0);
  if (cmd === 'I') out('Y', no, JSON.stringify({ sections: [{ sectionNo: 3, name: 'Yemek', taxPercent: 1000 }] }));
  if (cmd !== 'B') return;
  const b = JSON.parse(body);
  if (b.note === 'dus') process.exit(9);
  if (b.note === 'mesgul') { out('Y', no, 1); return out('S', 9, ''); }
  out('Y', no, b.note === 'red' ? 0 : 1);
  if (b.note === 'ok') out('S', 3, JSON.stringify({ basketID: b.basketID, status: 0, receiptNo: 7, zNo: 3 }));
});
