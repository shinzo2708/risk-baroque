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

  const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({ withCredentials: true });

  socket.on('connect', () => {
    statusEl.textContent = 'Conectado';
    const t0 = performance.now();
    socket.emit('lobby:ping', () => {
      statusEl.textContent = `Conectado · ping ${Math.round(performance.now() - t0)} ms`;
    });
  });
  socket.on('disconnect', () => (statusEl.textContent = 'Desconectado, reintentando…'));
  socket.on('connect_error', (err) => {
    statusEl.textContent = err.message === 'unauthorized' ? 'Sesión caducada, vuelve a entrar.' : 'Error de conexión';
  });
  socket.on('lobby:users', (users) => {
    usersEl.innerHTML = users.map((u) => `<li>${avatar(u)}<span class="name">${displayName(u)}</span>${badge(u)}</li>`).join('');
  });

  document.getElementById('logout')!.addEventListener('click', async () => {
    socket.disconnect();
    await logout();
    renderLogin();
  });
}

fetchMe()
  .then((me) => (me ? renderLobby(me) : renderLogin()))
  .catch(() => renderLogin());
