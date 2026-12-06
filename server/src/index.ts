import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { GAME_VERSION, START_YEAR } from '@risk/shared';
import { authRouter } from './auth.js';
import { config } from './config.js';
import { createRealtime, onlineUsers } from './realtime.js';
import { ensureRoads } from './roads.js';
import { setAnalysisProvider } from './analysisProvider.js';
import { ollamaAlive, ollamaEnabled, ollamaProvider, OLLAMA_MODEL, watchOllama } from './ollamaProvider.js';
import { catchUpStartKits } from './startKit.js';
import { ensureDivineYear } from './divine.js';
import { ensureTalkYear } from './talk.js';
import { ensureLifeYear } from './courtLife.js';
import { applyAzgaar, flushWorld, snapshot, worldState } from './world.js';
import { flagPng } from './png.js';
import { AzgaarError, importAzgaar } from './azgaar.js';
import { getUser } from './db.js';
import { sessionUserId } from './session.js';
import { roleOf } from './users.js';

const app = express();
// cloudflared actúa como proxy: confiar en X-Forwarded-*.
app.set('trust proxy', true);
app.disable('x-powered-by');

// Bandera de un reino en PNG (miniatura de los avisos de Discord).
app.get(/^\/api\/flag\/(\d+)\.png$/, (req, res) => {
  const c = worldState().countries.get(Number((req.params as Record<string, string>)[0]));
  if (!c) {
    res.status(404).end();
    return;
  }
  res.type('png').set('Cache-Control', 'public, max-age=86400').send(flagPng(c.flag));
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, version: GAME_VERSION, online: onlineUsers().length });
});

app.use(authRouter);

// Importar un mapa de Azgaar (Full JSON). Solo el admin. El archivo puede pesar
// decenas de MB, por eso va por HTTP y no por Socket.IO.
let io: ReturnType<typeof createRealtime> | null = null;
// Mesa del Máster: con RB_AI_PROVIDER=ollama en el .env, la IA local resuelve las acciones; si no, las reglas.
if (ollamaEnabled()) {
  setAnalysisProvider(ollamaProvider);
  // Al abrir el juego se enciende Ollama si estaba apagado.
  // La IA no se enciende sola (por rendimiento): se enciende con el botón de la Mesa.
  watchOllama();
  void ollamaAlive().then((ok) =>
    console.log(ok ? `[mesa] IA local activa (Ollama, ${OLLAMA_MODEL}).` : '[mesa] IA local apagada: se enciende con el botón de la Mesa del Máster. Mientras, se usan las reglas.'),
  );
} else console.log('[mesa] Sin IA configurada: la Mesa usa las reglas.');
ensureRoads();
// Partidas de antes: lotes de inicio y propuestas de los dioses de este año.
catchUpStartKits(START_YEAR);
ensureDivineYear();
ensureTalkYear();
ensureLifeYear();
app.post('/api/admin/import-azgaar', express.json({ limit: '200mb' }), (req, res) => {
  const uid = sessionUserId(req);
  if (!uid || !getUser(uid) || roleOf(uid) !== 'admin') {
    res.status(403).json({ ok: false, error: 'Solo el admin puede importar mapas.' });
    return;
  }
  try {
    const result = importAzgaar(req.body, Date.now() & 0x7fffffff);
    const created = applyAzgaar(result, req.query.countries !== '0');
    ensureRoads();
    io?.emit('world:snapshot', { ...snapshot(), armies: [] });
    console.log('[world] Mapa de Azgaar importado:', result.summary);
    res.json({ ok: true, summary: result.summary, countries: created });
  } catch (err) {
    if (err instanceof AzgaarError) res.status(400).json({ ok: false, error: err.message });
    else {
      console.error('[world] Error importando el mapa de Azgaar:', err);
      res.status(500).json({ ok: false, error: 'No se pudo leer el archivo. ¿Es el "Full JSON" de Azgaar?' });
    }
  }
});

// Cliente compilado (npm run build). En desarrollo lo sirve Vite en el puerto 5173.
if (fs.existsSync(path.join(config.clientDist, 'index.html'))) {
  app.use(express.static(config.clientDist));
  app.get(/^\/(?!api\/|auth\/|socket\.io\/).*/, (_req, res) => {
    // Si justo se está actualizando la web, una página que se recarga sola en vez de un error.
    res.sendFile(path.join(config.clientDist, 'index.html'), (err) => {
      if (err && !res.headersSent) res.status(503).type('html').send('<!doctype html><meta charset=utf-8><meta http-equiv=refresh content=3><body style="background:#140d09;color:#e0b040;font-family:monospace;display:flex;align-items:center;justify-content:center;height:100vh">Risk Baroque se está actualizando… vuelve en unos segundos.</body>');
    });
  });
} else {
  app.get('/', (_req, res) => {
    res
      .type('html')
      .send('<h1>Risk Baroque</h1><p>El cliente no está compilado. Ejecuta <code>npm run build</code> o usa <code>npm run dev</code> y abre http://localhost:5173</p>');
  });
}

const server = http.createServer(app);
io = createRealtime(server);

server.listen(config.port, () => {
  console.log(`\nRisk Baroque ${GAME_VERSION}`);
  console.log(`  Local:   http://localhost:${config.port}`);
  console.log(`  Público: ${config.publicUrl}`);
  console.log(`  Redirect de Discord: ${config.discord.redirectUri}\n`);
});

// Guarda el mundo antes de salir (Ctrl+C).
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    flushWorld();
    process.exit(0);
  });
}
