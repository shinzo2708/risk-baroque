import Phaser from 'phaser';
import { mountAlerts } from './alerts';
import { installPlaceLinks, installSelectFilters } from './placeSearch';
import { io } from 'socket.io-client';
import type { PublicUser, WorldSnapshot } from '@risk/shared';
import { fetchMe, logout } from './api';
import { TitleScene } from './scenes/TitleScene';
import { MapScene, type MapController } from './scenes/MapScene';
import { WorldModel } from './world';
import { WorldEditor } from './editor';
import { WorldViewer } from './viewer';
import { esc, request, type GameSocket } from './net';
import { mountKingdomPanel } from './kingdomPanel';
import { animateAvatar } from './avatar';
import { mountMusicButton } from './music';
import { mountMusicDirector } from './musicDirector';
import { mountYearBadge } from './yearBadge';
import { mountTurnFlow } from './turnFlow';
import { mountPending } from './pending';
import { mountVisions } from './realmRole';
import { mountTooltips } from './tooltips';
import { mountPanels } from './panels';
mountTooltips();
mountPanels();
import { setTreeWorld } from './familyTree';
import { installGuideButtons } from './wiki';

installGuideButtons();
installSelectFilters();
installPlaceLinks();
import './style.css';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  pixelArt: true,
  backgroundColor: '#140d09',
  scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
  scene: [TitleScene, MapScene],
});

const ui = document.getElementById('ui')!;

function displayName(u: PublicUser) {
  return esc(u.globalName || u.username);
}

function avatar(u: PublicUser) {
  return u.avatarUrl ? `<img class="avatar" src="${esc(u.avatarUrl)}" alt="">` : `<span class="avatar"></span>`;
}

function badge(u: PublicUser) {
  return u.role === 'admin' ? '<span class="badge admin">ADMIN</span>' : '<span class="badge">REY</span>';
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
      <div id="kingdom" class="kingdom"></div>
      <div class="lobby-actions">
        ${me.role === 'admin' ? '<button class="btn gold" id="open-editor">Editor de mundo</button>' : ''}
        <button class="btn" id="open-map">Ver mapa</button>
        <button class="btn ghost" id="logout">Salir</button>
      </div>
      <div class="status" id="status">Conectando…</div>
    </div>`;

  const usersEl = document.getElementById('users')!;
  const statusEl = document.getElementById('status')!;

  // Directo por WebSocket: sin la fase inicial de long-polling HTTP, que a
  // través del túnel de Cloudflare añade mucha latencia.
  const socket: GameSocket = io({ withCredentials: true, transports: ['websocket'] });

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
      const el = document.getElementById('status');
      if (el) el.textContent = `Conectado · ping ${Math.round(sorted[Math.floor(sorted.length / 2)])} ms`;
    });
  };

  // El mundo se mantiene sincronizado mientras haya conexión (edición en vivo).
  const world = new WorldModel();
  // Para depurar desde la consola del navegador.
  (window as unknown as { __rb: unknown }).__rb = { game, world };
  let worldLoaded = false;
  const loadWorld = async () => {
    const snap = await request<WorldSnapshot>(socket, 'world:get');
    world.loadSnapshot(snap);
    worldLoaded = true;
  };
  socket.on('world:snapshot', (s) => world.loadSnapshot(s));
  socket.on('world:paint', (op) => worldLoaded && world.applyPaint(op));
  socket.on('world:provinces', (list) => world.setProvinces(list));
  socket.on('world:countries', (list) => world.setCountries(list));
  socket.on('world:meta', (m) => world.setMeta(m));
  socket.on('world:armies', (a) => world.setArmies(a));
  socket.on('turn:state', (t) => world.setTurn(t));
  socket.on('world:events', (e) => world.setEvents(e));
  socket.on('world:diplomacy', (d) => world.setDiplomacy(d));
  socket.on('world:naval', (n) => world.setNaval(n));
  socket.on('world:marks', (m) => world.setMarks(m));
  socket.on('world:visible', (v) => world.setVisible(v));
  setTreeWorld(world);
  socket.on('turn:resolved', (s) => world.resolved(s));

  socket.on('connect', () => {
    statusEl.textContent = 'Conectado';
    // El mundo hace falta ya en la sala (reinos, sorteo, retratos).
    loadWorld().catch(() => {});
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
  let onlineList: PublicUser[] = [];
  const userStops: (() => void)[] = [];
  const renderUsers = () => {
    for (const s of userStops.splice(0)) s();
    usersEl.innerHTML = onlineList.map((u) => `<li data-user="${esc(u.id)}">${avatar(u)}<span class="name">${displayName(u)}</span>${badge(u)}</li>`).join('');
    usersEl.querySelectorAll<HTMLLIElement>('[data-user]').forEach((li) => {
      const c = [...world.countries.values()].find((k) => k.ownerId === li.dataset.user && k.ruler);
      if (!c) return;
      const cv = document.createElement('canvas');
      cv.className = 'avatar mini';
      cv.title = `${c.ruler!.title} ${c.ruler!.name} · ${c.name}`;
      li.insertBefore(cv, li.querySelector('.name'));
      userStops.push(animateAvatar(cv, () => world.countries.get(c.id)?.ruler?.avatar ?? c.ruler!.avatar, 1));
    });
  };
  world.on((e) => (e.type === 'countries' || e.type === 'snapshot') && renderUsers());
  mountMusicDirector(world, () => [...world.countries.values()].find((c) => c.ownerId === me.id)?.id ?? null);
  mountPending(socket, world, () => [...world.countries.values()].find((c) => c.ownerId === me.id)?.id ?? null);
  mountVisions(socket, world, () => [...world.countries.values()].find((c) => c.ownerId === me.id)?.id ?? null);
  mountAlerts(socket, world, () => [...world.countries.values()].find((c) => c.ownerId === me.id)?.id ?? null);
  mountYearBadge(world, socket, () => [...world.countries.values()].find((c) => c.ownerId === me.id)?.id ?? null);
  mountTurnFlow(socket, world, () => [...world.countries.values()].find((c) => c.ownerId === me.id)?.id ?? null);
  const kingdom = mountKingdomPanel(document.getElementById('kingdom')!, socket, me, world, () => onlineList);
  socket.on('lobby:users', (users) => {
    onlineList = users;
    renderUsers();
    kingdom.refresh();
  });

  // --- abrir y cerrar el mapa ---
  let view: (MapController & { destroy(): void }) | null = null;
  const mapScene = () => (game.scene.isActive('map') ? (game.scene.getScene('map') as MapScene) : null);

  const closeMap = () => {
    view?.destroy();
    view = null;
    game.scene.stop('map');
    game.scene.start('title');
    ui.hidden = false;
  };

  const openMap = async (edit: boolean) => {
    statusEl.textContent = 'Cargando el mapa…';
    try {
      if (!worldLoaded) await loadWorld();
    } catch (err) {
      statusEl.textContent = `No se pudo cargar el mapa: ${(err as Error).message}`;
      return;
    }
    view = edit ? new WorldEditor(socket, world, mapScene, closeMap) : new WorldViewer(socket, me, world, mapScene, closeMap);
    ui.hidden = true;
    game.scene.stop('title');
    game.scene.start('map', { world, controller: view });
  };

  document.getElementById('open-editor')?.addEventListener('click', () => openMap(true));
  document.getElementById('open-map')!.addEventListener('click', () => openMap(false));

  document.getElementById('logout')!.addEventListener('click', async () => {
    window.clearInterval(pingTimer);
    socket.disconnect();
    await logout();
    renderLogin();
  });
}

mountMusicButton();

fetchMe()
  .then((me) => (me ? renderLobby(me) : renderLogin()))
  .catch(() => renderLogin());
