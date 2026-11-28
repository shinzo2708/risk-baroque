import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { GAME_VERSION } from '@risk/shared';
import { authRouter } from './auth.js';
import { config } from './config.js';
import { createRealtime, onlineUsers } from './realtime.js';

const app = express();
// cloudflared actúa como proxy: confiar en X-Forwarded-*.
app.set('trust proxy', true);
app.disable('x-powered-by');

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, version: GAME_VERSION, online: onlineUsers().length });
});

app.use(authRouter);

// Cliente compilado (npm run build). En desarrollo lo sirve Vite en el puerto 5173.
if (fs.existsSync(path.join(config.clientDist, 'index.html'))) {
  app.use(express.static(config.clientDist));
  app.get(/^\/(?!api\/|auth\/|socket\.io\/).*/, (_req, res) => {
    res.sendFile(path.join(config.clientDist, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res
      .type('html')
      .send('<h1>Risk Baroque</h1><p>El cliente no está compilado. Ejecuta <code>npm run build</code> o usa <code>npm run dev</code> y abre http://localhost:5173</p>');
  });
}

const server = http.createServer(app);
createRealtime(server);

server.listen(config.port, () => {
  console.log(`\nRisk Baroque ${GAME_VERSION}`);
  console.log(`  Local:   http://localhost:${config.port}`);
  console.log(`  Público: ${config.publicUrl}`);
  console.log(`  Redirect de Discord: ${config.discord.redirectUri}\n`);
});
