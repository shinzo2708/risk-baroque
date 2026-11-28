// Tipos comunes entre servidor y cliente.

export type Role = 'admin' | 'leader';

/** Usuario tal como lo ve el cliente. */
export interface PublicUser {
  id: string; // Discord ID
  username: string;
  globalName: string | null;
  avatarUrl: string | null;
  role: Role;
}

/** Respuesta de GET /api/me */
export type MeResponse = { user: PublicUser } | { user: null };

/** Eventos servidor -> cliente */
export interface ServerToClientEvents {
  'lobby:users': (users: PublicUser[]) => void;
  'server:hello': (info: { version: string; you: PublicUser }) => void;
}

/** Eventos cliente -> servidor */
export interface ClientToServerEvents {
  'lobby:ping': (ack: (serverTime: number) => void) => void;
}

export const GAME_VERSION = '0.1.0-fase1';
