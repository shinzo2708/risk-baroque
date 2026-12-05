// Mantiene el servidor vivo: lo arranca sin ninguna ventana (un Ctrl+C de otra
// consola no le llega) y, si se cae, lo vuelve a arrancar a los pocos segundos.
// Uso: node scripts/keepalive.cjs        (lo lanza en segundo plano y vuelve)
//      node scripts/keepalive.cjs --run  (el bucle en sí)
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const logs = path.join(root, 'logs');
fs.mkdirSync(logs, { recursive: true });

if (!process.argv.includes('--run')) {
  // En Windows se crea por WMI con la ventana oculta: no sale ninguna ventana (ni pestaña de
  // Windows Terminal), no depende de quien lo lanzó y un Ctrl+C de otra consola no le llega.
  if (process.platform === 'win32') {
    const q = (x) => x.replace(/'/g, "''");
    const cmd = q(`"${process.execPath}" "${__filename}" --run`);
    const ps = `$si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }; ` +
      `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '${cmd}'; CurrentDirectory = '${q(root)}'; ProcessStartupInformation = $si }; ` +
      `'keepalive lanzado, pid ' + $r.ProcessId`;
    const r = require('node:child_process').spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true });
    console.log((r.stdout || r.stderr).trim());
    process.exit(0);
  }
  const child = spawn(process.execPath, [__filename, '--run'], { cwd: root, detached: true, stdio: 'ignore' });
  child.unref();
  console.log('keepalive lanzado, pid', child.pid);
  process.exit(0);
}

fs.writeFileSync(path.join(logs, 'keepalive.pid'), String(process.pid));
const note = (m) => fs.appendFileSync(path.join(logs, 'keepalive.log'), `${new Date().toISOString()} ${m}\n`);
let fails = 0;
function start() {
  const out = fs.openSync(path.join(logs, 'server.log'), 'a');
  const err = fs.openSync(path.join(logs, 'server.err.log'), 'a');
  const t0 = Date.now();
  const srv = spawn(process.execPath, [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'src/index.ts'], {
    cwd: path.join(root, 'server'),
    stdio: ['ignore', out, err],
    windowsHide: true,
  });
  note(`servidor arrancado pid ${srv.pid}`);
  srv.on('exit', (code, sig) => {
    fails = Date.now() - t0 < 30000 ? fails + 1 : 0;
    const wait = Math.min(60000, 3000 * 2 ** Math.min(fails, 5));
    note(`servidor parado (código ${code}, señal ${sig}); vuelvo a arrancar en ${wait / 1000}s`);
    setTimeout(start, wait);
  });
}
start();
