// Kurulumun yönetici yetkisi isteyen adımları. Tekrar çalıştırmak ayarları ve veriyi korur.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const [command, answersFile] = process.argv.slice(2);
const home = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const data = join(process.env.ProgramData, 'CevikPOS');
const configFile = join(data, 'ayar.json');
const TASK = 'CevikPOS';
const shortcut = join(process.env.PUBLIC, 'Desktop', 'CevikPOS Kasa.url');
const run = (file, args) => execFileSync(file, args, { stdio: 'pipe', windowsHide: true, timeout: 60_000 });
const quiet = (file, args) => { try { run(file, args); return true; } catch { return false; } };
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8').replace(/^\ufeff/, '')); } catch { return null; } };
const free = (port) => new Promise((r) => { const s = createServer().once('error', () => r(false)).listen(port, '127.0.0.1', () => s.close(() => r(true))); });
const pick = async (port) => { while (!(await free(port))) port++; return port; };

async function stopService() {
  if (existsSync(join(data, 'istek')) && quiet('schtasks', ['/query', '/tn', TASK])) {
    rmSync(join(data, 'kapandi'), { force: true });
    writeFileSync(join(data, 'istek', 'kapat.json'), '{}');
    const running = String(run('schtasks', ['/query', '/tn', TASK, '/fo', 'csv', '/nh'])).includes('Running') || !(await free(readJson(configFile)?.port ?? 3000));
    for (let i = 0; running && i < 90 && !existsSync(join(data, 'kapandi')); i++) await sleep(1000);
    rmSync(join(data, 'istek', 'kapat.json'), { force: true });
  }
  quiet('schtasks', ['/end', '/tn', TASK]);
  await sleep(1000);
}

async function install() {
  const answers = readJson(answersFile) ?? {};
  mkdirSync(join(data, 'istek'), { recursive: true });
  const old = readJson(configFile);
  if (!old && existsSync(join(data, 'veri', 'PG_VERSION'))) throw new Error(`${configFile} okunamıyor. Veri korunuyor; dosyayı onarmadan kurulum sürdürülemez.`);
  const config = {
    port: old?.port ?? await pick(3000), db_port: old?.db_port ?? await pick(54329), db_password: old?.db_password ?? randomBytes(24).toString('hex'),
    ...old, lan: answers.lan ?? old?.lan ?? false,
    central_url: answers.central_url || old?.central_url || '', api_key: answers.api_key || old?.api_key || '',
  };
  writeFileSync(configFile, JSON.stringify(config, null, 2));
  // Veriyi yalnızca yöneticiler ve hizmet hesabı (LOCAL SERVICE) okuyabilir.
  run('icacls', [data, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', '*S-1-5-19:(OI)(CI)F', '/q']);
  quiet('netsh', ['advfirewall', 'firewall', 'delete', 'rule', 'name=CevikPOS']);
  // Yeniden kurulumda ağ seçeneği işaretli gelsin.
  if (config.lan) writeFileSync(join(data, 'ag-acik'), ''); else rmSync(join(data, 'ag-acik'), { force: true });
  if (config.lan) run('netsh', ['advfirewall', 'firewall', 'add', 'rule', 'name=CevikPOS', 'dir=in', 'action=allow', 'protocol=TCP', `localport=${config.port}`, 'profile=private,domain', 'remoteip=localsubnet']);
  const xmlText = (v) => v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
  const xml = `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers><BootTrigger><Enabled>true</Enabled></BootTrigger></Triggers>
  <Principals><Principal id="A"><UserId>S-1-5-19</UserId><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings><MultipleInstancesPolicy>Queue</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit><Priority>5</Priority><RestartOnFailure><Interval>PT1M</Interval><Count>999</Count></RestartOnFailure></Settings>
  <Actions Context="A"><Exec><Command>${xmlText(join(home, 'node', 'node.exe'))}</Command><Arguments>${xmlText(`"${join(home, 'baslatici', 'baslatici.mjs')}" "${data}"`)}</Arguments></Exec></Actions>
</Task>`;
  const xmlFile = join(data, 'gorev.xml');
  writeFileSync(xmlFile, `\ufeff${xml}`, 'utf16le');
  run('schtasks', ['/create', '/tn', TASK, '/xml', xmlFile, '/f']);
  rmSync(xmlFile);
  run('schtasks', ['/run', '/tn', TASK]);
  const url = `http://127.0.0.1:${config.port}`;
  writeFileSync(shortcut, `[InternetShortcut]\r\nURL=${url}/\r\nIconFile=${join(home, 'ikon.ico')}\r\nIconIndex=0\r\n`);
  for (let i = 0; i < 180; i++) {
    if (await fetch(`${url}/healthz`).then((r) => r.ok, () => false)) return;
    await sleep(1000);
  }
  throw new Error(`Program açılmadı. Günlük: ${join(data, 'gunluk', 'cevikpos.log')}`);
}

try {
  if (command === 'kur') await install();
  else if (command === 'durdur') await stopService();
  else if (command === 'kaldir') {
    await stopService();
    quiet('schtasks', ['/delete', '/tn', TASK, '/f']);
    quiet('netsh', ['advfirewall', 'firewall', 'delete', 'rule', 'name=CevikPOS']);
    rmSync(shortcut, { force: true });
  }
} catch (e) {
  if (answersFile) writeFileSync(`${answersFile}.hata`, `\ufeff${e.stderr?.length ? e.stderr : e.message}`);
  console.error(e);
  process.exitCode = 1;
}
