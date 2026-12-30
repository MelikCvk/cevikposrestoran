// Token (Beko X30TR ve 300TR) sürücüsü. Üretici kitaplığını ayrı bir köprü programı çalıştırır.
import { spawn } from 'node:child_process';
import { existsSync, copyFileSync, mkdirSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BRIDGE = fileURLToPath(new URL('./okc-koprusu.exe', import.meta.url));
const MODELS = { 0: 'Beko X30TR', 1: 'Beko 300TR' };
export const LIBRARY = 'IntegrationHubCpp.dll';

export function tokenDriver({ dir, workDir = dir, onResult, onBusy, command = null, retryMs = 5000 }) {
  const st = { connected: false, id: '', model: '', sections: [], error: '' };
  let child = null; let closed = false; let seq = 0; let model = -1; let timer = null; let noted = '';
  const waiting = new Map();

  function call(cmd, body = '', ms = 20_000) {
    return new Promise((resolve, reject) => {
      if (!child) return reject(new Error('Yazarkasa programı çalışmıyor'));
      const id = String(++seq);
      const t = setTimeout(() => { waiting.delete(id); reject(new Error('Yazarkasa yanıt vermedi')); }, ms);
      waiting.set(id, (v) => { clearTimeout(t); resolve(v); });
      child.stdin.write(`${id}\t${cmd}\t${body}\n`);
    });
  }
  // Üretici kuralı: her bağlantıda önce kısımlar okunur, okunmadan satış gönderilmez.
  async function connected(id) {
    try {
      model = Number(await call('M'));
      const info = JSON.parse((await call('I')) || 'null');
      if (!info?.sections?.length) throw new Error('Yazarkasadaki KDV kısımları okunamadı');
      Object.assign(st, { connected: true, id, model: MODELS[model] ?? 'Token yazarkasa', sections: info.sections.map(({ sectionNo, name, taxPercent }) => ({ sectionNo, name, taxPercent })), error: '' });
    } catch (e) {
      Object.assign(st, { connected: false, error: e.message });
      if (child && !closed) setTimeout(() => { if (child && !closed && !st.connected) connected(id); }, retryMs).unref();
    }
  }
  function line(text) {
    const [kind, a, ...rest] = text.split('\t');
    const value = rest.join(' ');
    if (kind === 'Y') { waiting.get(a)?.(value); waiting.delete(a); }
    else if (kind === 'H') st.error = a;
    else if (kind === 'D') { if (a === '1') connected(value); else Object.assign(st, { connected: false, error: '' }); }
    else if (kind === 'S' && a === '9') onBusy();
    else if (kind === 'S' && a === '3') { try { onResult(JSON.parse(value)); } catch (e) { console.error('Yazarkasa yanıtı okunamadı:', e.message); } }
  }
  function start() {
    if (closed) return;
    const again = (error) => { Object.assign(st, { connected: false, error }); if (noted !== error) { noted = error; console.error('Yazarkasa:', error); } if (!closed) timer = setTimeout(start, retryMs); };
    const dll = join(dir, LIBRARY);
    if (!command) {
      if (process.platform !== 'win32') return again('Yazarkasa bağlantısı yalnızca Windows kasada çalışır');
      if (!existsSync(dll)) return again(`Yazarkasa kitaplığı bulunamadı. Token'ın ${LIBRARY} ve yanındaki dosyalarını ${dir} klasörüne kopyalayın.`);
      // Token'ın bazı paketlerinde bu dosya, kitaplığın aradığından farklı adla geliyor.
      const [have, want] = ['libcrypto-3-64.dll', 'libcrypto-3-x64.dll'].map((f) => join(dir, f));
      try { if (existsSync(have) && !existsSync(want)) copyFileSync(have, want); } catch { /* yükleme hatası zaten bildirilir */ }
    }
    mkdirSync(workDir, { recursive: true });
    const [file, ...args] = command ?? [BRIDGE, dll, 'CevikPOS', join(dirname(process.execPath), '..', 'pgsql', 'bin')];
    st.error = '';
    child = spawn(file, args, { cwd: workDir, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    child.stdin.on('error', () => {});
    createInterface({ input: child.stdout }).on('line', line);
    let over = false;
    const end = (message) => {
      if (over) return;
      over = true; child = null;
      for (const done of waiting.values()) done('');
      waiting.clear();
      again(st.error || message);
    };
    child.on('error', (e) => end(`Yazarkasa programı başlatılamadı: ${e.message}`));
    child.on('close', (code) => end(`Yazarkasa programı kapandı (${code})`));
  }
  start();
  return {
    status: () => ({ ...st }),
    // true: cihaz aldı. false: cihaz almadı, fiş basılmaz. Hata: belirsiz, sonuç sonra gelebilir.
    async send(basket) { const r = await call('B', JSON.stringify(basket), 60_000); if (r === '') throw new Error('Yazarkasa programı kapandı'); return r === '1'; },
    // 300TR kasadan iptal edilebilir; X30TR'de iptal cihazın üstünden yapılır.
    async cancel() { return model === 1 && (await call('O', '{"isVoid":true}').catch(() => '')) === '1'; },
    close() { closed = true; clearTimeout(timer); child?.stdin.end(); const c = child; if (c) setTimeout(() => c.kill(), 3000).unref(); },
  };
}
