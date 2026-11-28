import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { GAME_VERSION, type ClientToServerEvents, type PublicUser, type ServerToClientEvents } from '@risk/shared';
import { getUser } from './db.js';
import { readCookies, SESSION_COOKIE, verifySessionValue } from './session.js';
import { toPublicUser } from './users.js';

interface SocketData {
  user: PublicUser;
}

/** Usuarios conectados: Discord ID -> nº de pestañas abiertas + datos. */
const online = new Map<string, { user: PublicUser; sockets: number }>();

export function onlineUsers(): PublicUser[] {
  return [...online.values()].map((o) => o.user);
}

export function createRealtime(httpServer: HttpServer) {
  const io = new Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(httpServer);

  // Solo usuarios con sesión válida pueden abrir un socket.
  io.use((socket, next) => {
    const uid = verifySessionValue(readCookies(socket.handshake.headers.cookie)[SESSION_COOKIE]);
    const row = uid ? getUser(uid) : undefined;
    if (!row) return next(new Error('unauthorized'));
    socket.data.user = toPublicUser(row);
    next();
  });

  const broadcastLobby = () => io.emit('lobby:users', onlineUsers());

  io.on('connection', (socket) => {
    const user = socket.data.user;
    const entry = online.get(user.id);
    online.set(user.id, { user, sockets: (entry?.sockets ?? 0) + 1 });
    console.log(`[io] conectado ${user.username} (${user.role})`);

    socket.emit('server:hello', { version: GAME_VERSION, you: user });
    broadcastLobby();

    socket.on('lobby:ping', (ack) => {
      if (typeof ack === 'function') ack(Date.now());
    });

    socket.on('disconnect', () => {
      const e = online.get(user.id);
      if (!e) return;
      if (e.sockets <= 1) online.delete(user.id);
      else e.sockets -= 1;
      broadcastLobby();
    });
  });

  return io;
}
