// Ojo del Máster: la foto completa del mundo que solo ve el admin.
import type { Orders } from './turns';

export interface GmKingdom {
  id: number;
  name: string;
  king: string;
  owner: string | null;
  treasury: number;
  income: number;
  upkeep: number;
  goodsGold: number;
  men: number;
  armies: number;
  provinces: number;
  /** Ha escrito su acción del turno. */
  actionSent: boolean;
  /** Ha pulsado "listo". */
  ready: boolean;
  weather: string;
}

export interface GmOverview {
  year: number;
  kingdoms: GmKingdom[];
  /** Órdenes secretas de cada reino (por id). */
  orders: Record<string, Orders>;
  /** Marchas ocultas descubiertas este año. */
  spotted: { viewer: number; owner: number; army: string; province: number; men: number }[];
  /** Riesgo de revuelta (0..1) de cada provincia con dueño. */
  revolt: [number, number][];
  /** Sucesos que el Máster puede lanzar. */
  eventDefs: { id: string; title: string }[];
}

export interface HistoryFrame {
  year: number;
  owners: [number, number | null][];
  countries: { id: number; name: string; color: string }[];
  /** Batallas de ese año (provincia y quién ganó). */
  battles?: { province: number; winner: number | null; title: string }[];
  /** Provincias que cambiaron de dueño ese año. */
  conquests?: { province: number; to: number | null }[];
  /** Escenas del mapa de ese año (sin las secretas). */
  scenes?: { province: number; scene: import('./marks').SceneId; country: number }[];
  /** Titulares de la Gaceta de ese año. */
  headlines?: string[];
}
