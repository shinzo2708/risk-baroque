// Mundo: mapa de casillas, provincias y países.
import type { Ruler } from './ruler';
import type { Army, TurnState } from './turns';
import type { GameEvent, Laws } from './events';

export const MAP_W = 300;
export const MAP_H = 180;
export const MAP_CELLS = MAP_W * MAP_H;
export const TILE_PX = 16;

/** Tipos de terreno. El número es lo que se guarda en cada casilla (no cambiar los existentes). */
export const Terrain = {
  Sea: 0,
  Plains: 1,
  Forest: 2,
  Hill: 3,
  Mountain: 4,
  Desert: 5,
  Coast: 6,
  River: 7,
  Marsh: 8,
  Snow: 9,
  WoodedHills: 10,
} as const;
export type TerrainId = (typeof Terrain)[keyof typeof Terrain];

export interface TerrainInfo {
  id: TerrainId;
  name: string;
  color: string;
  /** true = agua: no tiene provincias de tierra ni se cruza a pie. */
  water: boolean;
  /** Coste de movimiento por tierra (fase 4). */
  moveCost: number;
  /** Multiplicador de defensa (fase 4). */
  defense: number;
  /** Habitantes que puede sostener una casilla (antes de edificios y desarrollo). */
  popCapacity: number;
  /** Multiplicador de oro de la casilla. */
  gold: number;
}

export const TERRAINS: TerrainInfo[] = [
  { id: 0, name: 'Mar', color: '#1d3557', water: true, moveCost: Infinity, defense: 1, popCapacity: 0, gold: 0 },
  { id: 1, name: 'Llanura', color: '#6a8f3a', water: false, moveCost: 1, defense: 1, popCapacity: 2200, gold: 1 },
  { id: 2, name: 'Bosque', color: '#2f4a22', water: false, moveCost: 2, defense: 1.25, popCapacity: 900, gold: 0.7 },
  { id: 3, name: 'Colina', color: '#8a7a4a', water: false, moveCost: 2, defense: 1.5, popCapacity: 1200, gold: 0.8 },
  { id: 4, name: 'Montaña', color: '#7d6b5a', water: false, moveCost: 3, defense: 2, popCapacity: 300, gold: 0.5 },
  { id: 5, name: 'Desierto', color: '#c9b27c', water: false, moveCost: 2, defense: 1, popCapacity: 200, gold: 0.4 },
  { id: 6, name: 'Costa', color: '#2e5d8a', water: true, moveCost: Infinity, defense: 1, popCapacity: 0, gold: 0 },
  { id: 7, name: 'Río', color: '#3f7fb5', water: false, moveCost: 2, defense: 1.3, popCapacity: 2800, gold: 1.2 },
  { id: 8, name: 'Pantano', color: '#4f6b4a', water: false, moveCost: 3, defense: 1.2, popCapacity: 500, gold: 0.5 },
  { id: 9, name: 'Nieve', color: '#dfe6ea', water: false, moveCost: 3, defense: 1.1, popCapacity: 150, gold: 0.3 },
  { id: 10, name: 'Colinas boscosas', color: '#4a5a2c', water: false, moveCost: 3, defense: 1.75, popCapacity: 700, gold: 0.6 },
];

export function isWater(t: number): boolean {
  return TERRAINS[t]?.water ?? true;
}

// --- Ríos y caminos en los bordes de las casillas ---
// Cada casilla guarda 4 bits sobre sus lados DERECHO e INFERIOR (el izquierdo y
// el superior son el derecho/inferior de la vecina):
//   bit 0: río en el lado derecho     bit 1: río en el lado inferior
//   bit 2: camino hacia la derecha    bit 3: camino hacia abajo
// Un "id de borde" es casilla*2 + (0 = derecho, 1 = inferior).
export const EDGE_RIVER = 0;
export const EDGE_ROAD = 2;

export function edgeId(cell: number, side: 0 | 1): number {
  return cell * 2 + side;
}

/** Id del borde entre dos casillas vecinas, o -1 si no lo son. */
export function edgeBetween(a: number, b: number): number {
  if (b === a + 1 && a % MAP_W !== MAP_W - 1) return edgeId(a, 0);
  if (a === b + 1 && b % MAP_W !== MAP_W - 1) return edgeId(b, 0);
  if (b === a + MAP_W) return edgeId(a, 1);
  if (a === b + MAP_W) return edgeId(b, 1);
  return -1;
}

export function hasEdge(edges: Uint8Array, kind: typeof EDGE_RIVER | typeof EDGE_ROAD, edge: number): boolean {
  return ((edges[edge >> 1] >> (kind + (edge & 1))) & 1) === 1;
}

export function setEdge(edges: Uint8Array, kind: typeof EDGE_RIVER | typeof EDGE_ROAD, edge: number, on: boolean) {
  const bit = 1 << (kind + (edge & 1));
  const c = edge >> 1;
  edges[c] = on ? edges[c] | bit : edges[c] & ~bit;
}

// --- Cultura y religión ---

export interface Identity {
  id: string;
  name: string;
  color: string;
}

export const CULTURES: Identity[] = [
  { id: 'castellana', name: 'Castellana', color: '#c8102e' },
  { id: 'aragonesa', name: 'Aragonesa', color: '#f2c14e' },
  { id: 'lusa', name: 'Lusa', color: '#2e7d32' },
  { id: 'franca', name: 'Franca', color: '#1d4e89' },
  { id: 'italica', name: 'Itálica', color: '#9ccc65' },
  { id: 'germanica', name: 'Germánica', color: '#37474f' },
  { id: 'eslava', name: 'Eslava', color: '#5fa8d3' },
  { id: 'bizantina', name: 'Bizantina', color: '#6a1b9a' },
  { id: 'mora', name: 'Mora', color: '#f4a261' },
  { id: 'nordica', name: 'Nórdica', color: '#b0bec5' },
];

export const RELIGIONS: Identity[] = [
  { id: 'catolica', name: 'Católica', color: '#f2c14e' },
  { id: 'ortodoxa', name: 'Ortodoxa', color: '#6a1b9a' },
  { id: 'reformada', name: 'Reformada', color: '#1d4e89' },
  { id: 'islamica', name: 'Islámica', color: '#2e7d32' },
  { id: 'pagana', name: 'Pagana', color: '#8d6e63' },
];

export function isCulture(v: unknown): v is string {
  return typeof v === 'string' && CULTURES.some((c) => c.id === v);
}
export function isReligion(v: unknown): v is string {
  return typeof v === 'string' && RELIGIONS.some((c) => c.id === v);
}

// --- Provincias y países ---

/**
 * Cinco edificios de un solo nivel que el rey construye con un clic.
 * (Las granjas y los niveles 2-3 de antes se convierten al cargar el mundo.)
 */
export const BUILDINGS = ['market', 'barracks', 'church', 'walls', 'port'] as const;
export type BuildingId = (typeof BUILDINGS)[number];
export const BUILDING_NAMES: Record<BuildingId, string> = {
  market: 'Mercado',
  barracks: 'Cuartel',
  church: 'Templo',
  walls: 'Fortaleza',
  port: 'Puerto',
};
export const BUILDING_ICONS: Record<BuildingId, string> = { market: '⚖', barracks: '⚔', church: '⛪', walls: '🏰', port: '⚓' };
/** Lo que hace cada edificio, en una línea. */
export const BUILDING_DESC: Record<BuildingId, string> = {
  market: '+50 % de oro en la provincia',
  barracks: 'el doble de reclutas cada año',
  church: '+10 de contento: la provincia es más estable',
  walls: 'defensa mucho más dura y guarnición mayor',
  port: 'bota 6 barcos al año y abre la provincia al mar',
};
/** Precio en oro de cada edificio. */
export const BUILDING_COST: Record<BuildingId, number> = { market: 300, barracks: 250, church: 200, walls: 400, port: 300 };
export const BUILDING_MAX = 1;

export type Buildings = Record<BuildingId, number>;

export interface Province {
  id: number; // >= 1 (0 = casilla sin provincia)
  name: string;
  countryId: number | null;
  population: number;
  /** Contento 0..100. */
  happiness: number;
  /** Desarrollo 1..10. */
  development: number;
  buildings: Buildings;
  culture: string;
  religion: string;
  /** Nombre de la ciudad principal (el icono del mapa). */
  city: string;
}

export const FLAG_W = 24;
export const FLAG_H = 16;
export const FLAG_LEN = FLAG_W * FLAG_H;
export const FLAG_PALETTE = [
  '#000000', '#ffffff', '#c8102e', '#7a1f2b', '#f2c14e', '#e0b040', '#1d4e89', '#5fa8d3',
  '#2e7d32', '#9ccc65', '#6d4c41', '#f4a261', '#6a1b9a', '#ec407a', '#9e9e9e', '#37474f',
];

export interface Country {
  id: number;
  name: string;
  color: string; // #rrggbb
  capital: number | null; // id de provincia
  /** Bandera 24×16: 384 caracteres hex, cada uno un índice de FLAG_PALETTE. */
  flag: string;
  ownerId: string | null; // Discord ID del rey
  culture: string;
  religion: string;
  /** Tesoro en oro (la economía por turnos llega en la fase 4). */
  treasury: number;
  /** Turnos que quedan de castigo al contento por haber trasladado la capital. */
  capitalPenaltyTurns: number;
  /** El rey (gobernante) si el país tiene jugador. */
  ruler: Ruler | null;
  /** Leyes del reino (impuestos, reclutamiento, religión). */
  laws?: Laws;
  /** Consejo real, prestigio y apodo del rey. */
  court?: import('./court').Court;
  /** El rey ya ha fundado su reino (pre-tutorial: rey, bandera, nombre y capital). */
  founded?: boolean;
  /** Inventario del rey: reliquias, joyas, mapas, cartas y armas. */
  inventory?: import('./items').InventoryItem[];
  /** Efectos de mapas usados: hasta qué año duran. */
  spyAllUntil?: number;
  freeHiddenUntil?: number;
  /** Cisma: herejía que el reino ha hecho su fe. */
  sect?: string;
  /** Lote de inicio que le tocó según su historia (para la ficha). */
  startKit?: string;
  /** País que no es de ningún jugador: la amenaza exterior. */
  npc?: 'threat';
}

export interface WorldMeta {
  /** false: preparación (los reyes eligen capital gratis). true: partida en marcha. */
  started: boolean;
  turn: number;
  /** Discord IDs apuntados al sorteo de países. */
  raffle: string[];
}

export const LIMITS = {
  nameLen: 40,
  maxProvinces: 4000,
  maxCountries: 64,
  maxPopulation: 2_000_000,
  maxTreasury: 1_000_000,
  maxCellsPerPaint: MAP_CELLS * 2,
};

/** Estado completo del mundo tal como viaja por Socket.IO. */
export interface WorldSnapshot {
  width: number;
  height: number;
  /** Uint8Array (MAP_CELLS) en base64. */
  terrain: string;
  /** Uint16Array little-endian (MAP_CELLS) en base64. */
  provinceMap: string;
  /** Uint8Array (MAP_CELLS) con los bits de ríos y caminos, en base64. */
  edges: string;
  provinces: Province[];
  countries: Country[];
  meta: WorldMeta;
  armies: Army[];
  turn: TurnState;
  events: GameEvent[];
  diplomacy: DiplomacyState;
  naval: NavalState;
  /** Caminos (listas de provincias) de las rutas comerciales por tierra, para las caravanas. */
  tradeRoutes?: number[][];
  /** Escenas del mapa que ve este jugador. */
  marks?: import('./marks').MapMark[];
  /** Clima del año en cada reino. */
  weather?: import('./weather').WeatherState;
  /** Niebla de guerra: provincias que ve este rey (sin campo = lo ve todo). */
  visible?: number[];
}

export interface NavalState {
  /** Uint16Array (MAP_CELLS) con la zona marítima de cada casilla de agua (0 = tierra), en base64. */
  zoneMap: string;
  zones: import('./naval').SeaZone[];
  fleets: import('./naval').Fleet[];
  /** Zonas exploradas por cada reino (id de país → ids de zona). */
  explored: Record<string, number[]>;
}

export interface DiplomacyState {
  treaties: import('./diplomacy').Treaty[];
  proposals: import('./diplomacy').Proposal[];
  relations: Record<string, number>;
}

/**
 * Capas que se pintan. En 'terrain' y 'province' cada elemento de `cells` es una
 * casilla; en 'river' y 'road' es un id de borde y `value` es 0 o 1.
 */
export type PaintLayer = 'terrain' | 'province' | 'river' | 'road';

export interface PaintOp {
  layer: PaintLayer;
  cells: number[];
  value: number;
}

// --- codificación binaria (funciona en Node 20+ y en el navegador) ---

export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    s += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function encodeU16(arr: Uint16Array): string {
  const bytes = new Uint8Array(arr.length * 2);
  for (let i = 0; i < arr.length; i++) {
    bytes[i * 2] = arr[i] & 0xff;
    bytes[i * 2 + 1] = arr[i] >> 8;
  }
  return bytesToBase64(bytes);
}

export function decodeU16(b64: string): Uint16Array {
  const bytes = base64ToBytes(b64);
  const out = new Uint16Array(bytes.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = bytes[i * 2] | (bytes[i * 2 + 1] << 8);
  return out;
}

export function isValidFlag(flag: unknown): flag is string {
  return typeof flag === 'string' && flag.length === FLAG_LEN && /^[0-9a-f]+$/.test(flag);
}

export function isValidColor(c: unknown): c is string {
  return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
}

/** Resumen de las casillas de cada provincia: tamaño, capacidad, oro y casilla "centro" para el icono. */
export interface ProvinceArea {
  cells: number;
  popCapacity: number;
  goldFactor: number;
  anchor: number;
}

export function provinceAreas(terrain: Uint8Array, provinceMap: Uint16Array): Map<number, ProvinceArea> {
  const acc = new Map<number, { cells: number; cap: number; gold: number; sx: number; sy: number }>();
  for (let i = 0; i < provinceMap.length; i++) {
    const p = provinceMap[i];
    if (!p) continue;
    const t = TERRAINS[terrain[i]] ?? TERRAINS[0];
    let a = acc.get(p);
    if (!a) acc.set(p, (a = { cells: 0, cap: 0, gold: 0, sx: 0, sy: 0 }));
    a.cells++;
    a.cap += t.popCapacity;
    a.gold += t.gold;
    a.sx += i % MAP_W;
    a.sy += Math.floor(i / MAP_W);
  }
  const out = new Map<number, ProvinceArea>();
  for (const [id, a] of acc) {
    // Casilla de la provincia más cercana al centro de masas (para el icono de ciudad).
    const cx = a.sx / a.cells, cy = a.sy / a.cells;
    let anchor = -1, best = Infinity;
    const r = Math.ceil(Math.sqrt(a.cells)) + 2;
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(MAP_H - 1, Math.ceil(cy + r)); y++) {
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(MAP_W - 1, Math.ceil(cx + r)); x++) {
        const i = y * MAP_W + x;
        if (provinceMap[i] !== id) continue;
        const d = (x - cx) ** 2 + (y - cy) ** 2;
        if (d < best) { best = d; anchor = i; }
      }
    }
    if (anchor < 0) for (let i = 0; i < provinceMap.length; i++) if (provinceMap[i] === id) { anchor = i; break; }
    out.set(id, { cells: a.cells, popCapacity: a.cap, goldFactor: a.gold / a.cells, anchor });
  }
  return out;
}
