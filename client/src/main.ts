import Phaser from 'phaser';
import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, PublicUser, ServerToClientEvents } from '@risk/shared';
import { fetchMe, logout } from './api';
import { TitleScene } from './scenes/TitleScene';
import './style.css';

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  pixelArt: true,
  backgroundColor: '#140d09',
  scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
  scene: [TitleScene],
});

const ui = document.getElementById('ui')!;

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function displayName(u: PublicUser) {
  return esc(u.globalName || u.username);
}

function avatar(u: PublicUser) {
  return u.avatarUrl ? `<img class="avatar" src="${esc(u.avatarUrl)}" alt="">` : `<span class="avatar"></span>`;
}

function badge(u: PublicUser) {
  return u.role === 'admin' ? '<span class="badge admin">ADMIN</span>' : '<span class="badge">LÍDER</span>';
}

function renderLogin() {
  ui.innerHTML = `
    <div class="panel">
      <h1>RISK BAROQUE</h1>
      <p class="sub">Estrategia multijugador en pixel art</p>
      <a class="btn" href="/auth/discord">Entrar con Discord</a>
    </div>`;
}

function renderLobby(me: PublicUser) {
  ui.innerHTML = `
    <div class="panel">
      <h1>RISK BAROQUE</h1>
      <p class="sub">Sala de espera</p>
      <div class="me">${avatar(me)} <strong>${displayName(me)}</strong> ${badge(me)}</div>
      <div style="text-align:left;font-size:13px">Conectados:</div>
      <ul class="users" id="users"><li>…</li></ul>
      ${me.role === 'admin' ? '<p class="sub">El editor de mundo llegará en la fase 2.</p>' : ''}
      <button class="btn ghost" id="logout">Salir</button>
      <div class="status" id="status">Conectando…</div>
    </div>`;

  const usersEl = document.getElementById('users')!;
  const statusEl = document.getElementById('status')!;

  // Directo por WebSocket: sin la fase inicial de long-polling HTTP, que a
  // través del túnel de Cloudflare añade mucha latencia.
  const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({
    withCredentials: true,
    transports: ['websocket'],
  });

  // Ping medido cada 2 s; se muestra la mediana de las últimas 5 medidas
  // para que un pico suelto no lo dispare.
  const samples: number[] = [];
  let pingTimer: number | undefined;
  const measurePing = () => {
    const t0 = performance.now();
    socket.emit('lobby:ping', () => {
      samples.push(performance.now() - t0);
      if (samples.length > 5) samples.shift();
      const sorted = [...samples].sort((a, b) => a - b);
      statusEl.textContent = `Conectado · ping ${Math.round(sorted[Math.floor(sorted.length / 2)])} ms`;
    });
  };

  socket.on('connect', () => {
    statusEl.textContent = 'Conectado';
    samples.length = 0;
    measurePing();
    window.clearInterval(pingTimer);
    pingTimer = window.setInterval(measurePing, 2000);
  });
  socket.on('disconnect', () => {
    window.clearInterval(pingTimer);
    statusEl.textContent = 'Desconectado, reintentando…';
  });
  socket.on('connect_error', (err) => {
    statusEl.textContent = err.message === 'unauthorized' ? 'Sesión caducada, vuelve a entrar.' : 'Error de conexión';
  });
  socket.on('lobby:users', (users) => {
    usersEl.innerHTML = users.map((u) => `<li>${avatar(u)}<span class="name">${displayName(u)}</span>${badge(u)}</li>`).join('');
  });

  document.getElementById('logout')!.addEventListener('click', async () => {
    window.clearInterval(pingTimer);
    socket.disconnect();
    await logout();
    renderLogin();
  });
}

fetchMe()
  .then((me) => (me ? renderLobby(me) : renderLogin()))
  .catch(() => renderLogin());
