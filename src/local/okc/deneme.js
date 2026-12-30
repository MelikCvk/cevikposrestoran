// Cihaz gelmeden akışı görmek ve personeli eğitmek için. Gerçek fiş basmaz; numaralar DENEME ile başlar.
export function trialDriver({ onResult, delayMs = 3000 }) {
  let no = 0; let timer = null;
  const sections = [1, 10, 20].map((r, i) => ({ sectionNo: i + 1, name: `KDV %${r}`, taxPercent: r * 100 }));
  return {
    status: () => ({ connected: true, id: 'DENEME', model: 'Deneme cihazı (fiş basmaz)', sections, error: '' }),
    async send(b) { timer = setTimeout(() => onResult({ basketID: b.basketID, status: 0, message: 'OK', receiptNo: `DENEME-${++no}`, zNo: 0, paymentItems: b.paymentItems }), delayMs); return true; },
    async cancel() { clearTimeout(timer); return true; },
    close() { clearTimeout(timer); },
  };
}
