// Tras compilar: borra de dist/assets lo que ya no usa index.html. Se compila
// sin vaciar dist (emptyOutDir: false) para que la web nunca se quede sin
// página mientras se actualiza; así no se acumulan versiones viejas.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const assets = path.join(dist, 'assets');
let removed = 0;
for (const f of fs.existsSync(assets) ? fs.readdirSync(assets) : []) {
  if (html.includes(`assets/${f}`)) continue;
  // Se deja un rato lo viejo por si alguien estaba cargando la página justo ahora.
  const st = fs.statSync(path.join(assets, f));
  if (Date.now() - st.mtimeMs < 10 * 60_000) continue;
  fs.rmSync(path.join(assets, f));
  removed++;
}
if (removed) console.log(`[clean-dist] ${removed} archivos viejos borrados.`);
