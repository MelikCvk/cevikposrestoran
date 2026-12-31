// Plesk (IIS/iisnode) bu dosyayı başlatır. Program ES modülü olduğu için buradan yüklenir.
// Açılamazsa boş sayfa yerine nedeni gösterilir; sonraki istekte yeniden denenir.
const { join } = require('path'); const fs = require('fs');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
function show(title, text) {
  const server = require('http').createServer((req, res) => {
    res.writeHead(503, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(`<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ÇevikPOS Merkez</title><body style="font:18px/1.5 system-ui;max-width:560px;margin:40px auto;padding:0 20px"><h1 style="font-size:26px">${esc(title)}</h1><p>${esc(text)}</p>`);
    res.on('finish', () => setTimeout(() => process.exit(1), 500));
  });
  server.listen(process.env.PORT || 3000);
}
if (Number(process.versions.node.split('.')[0]) < 20) show('Node.js sürümü eski', `Sunucuda ${process.version} var. En az Node.js 20 gerekir.`);
else {
  // node_modules içinde bulunmayan parçalar depodaki onizleme/parcalar klasöründen alınır.
  require('module').register(require('url').pathToFileURL(join(__dirname, 'onizleme', 'cozucu.mjs')));
  import('./src/plesk/server.js').catch((e) => {
  console.error(e);
  try { const dir = join(__dirname, 'App_Data'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(join(dir, 'hata.txt'), `${new Date().toISOString()}\n${e.stack}\n`); } catch { /* yazma izni yoksa yalnız ekranda görünür */ }
  const missing = e.code === 'ERR_MODULE_NOT_FOUND' && /Cannot find package '([^']+)'/.exec(e.message);
  if (missing) show('NPM install gerekiyor', `Programın parçaları henüz inmemiş (eksik: ${missing[1]}). Plesk’te Node.js ekranında “NPM install” düğmesine basın, bitince uygulamayı yeniden başlatıp bu sayfayı yenileyin.`);
  else show('Merkez açılamadı', `${e.code ?? e.name}: ${String(e.message).split('\n')[0].split(__dirname).join('')}`);
});
}
