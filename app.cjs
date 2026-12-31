// Plesk (IIS/iisnode) bu dosyayı başlatır. Program ES modülü olduğu için buradan yüklenir.
const major = Number(process.versions.node.split('.')[0]);
if (major < 22) {
  require('http').createServer((req, res) => { res.writeHead(503, { 'content-type': 'text/html; charset=utf-8' }); res.end(`<h1>Node.js sürümü eski</h1><p>Sunucuda ${process.version} var. En az Node.js 22 gerekir.</p>`); }).listen(process.env.PORT || 3000);
} else import('./src/plesk/server.js').catch((e) => { console.error(e); process.exit(1); });
