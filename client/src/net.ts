import type { Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@risk/shared';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

type Result<T> = { ok: true; data?: T } | { ok: false; error: string };

/** Emite un evento con respuesta y lo convierte en promesa. Rechaza con el mensaje de error del servidor. */
export function request<T = undefined>(socket: GameSocket, event: keyof ClientToServerEvents, ...args: unknown[]): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('El servidor no responde.')), 15000);
    (socket.emit as (ev: string, ...a: unknown[]) => void)(event, ...args, (res: Result<T>) => {
      clearTimeout(timer);
      if (res && res.ok) resolve(res.data as T);
      else reject(new Error(res && !res.ok ? res.error : 'Respuesta no válida.'));
    });
  });
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
