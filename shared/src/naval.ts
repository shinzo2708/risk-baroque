// Lo naval: zonas marítimas, barcos, flotas, almirantes, puertos, bloqueos,
// rutas comerciales, tormentas, piratas y exploración.

export const SHIP_TYPES = [
  { id: 'galleon', name: 'Galeón', attack: 3, defense: 3, cost: 120, upkeep: 12, capacity: 300, desc: 'Fuerte en alta mar' },
  { id: 'galley', name: 'Galera', attack: 2, defense: 1.5, cost: 60, upkeep: 6, capacity: 100, desc: 'Rápida; fuerte cerca de la costa' },
  { id: 'transport', name: 'Transporte', attack: 0.3, defense: 0.6, cost: 50, upkeep: 4, capacity: 1000, desc: 'Lleva hasta 1000 soldados' },
] as const;
export type ShipType = (typeof SHIP_TYPES)[number]['id'];
export type Ships = Record<ShipType, number>;

export const ADMIRAL_TRAITS = [
  { id: 'corsario', name: 'Corsario', desc: '+20 % de ataque; mejor contra rutas comerciales' },
  { id: 'cauteloso', name: 'Cauteloso', desc: '+20 % de defensa' },
  { id: 'navegante', name: 'Navegante', desc: 'Las tormentas le hacen la mitad de daño' },
  { id: 'mercante', name: 'Mercante', desc: 'Protege las rutas comerciales de su reino' },
  { id: 'novato', name: 'Novato', desc: '−10 % en todo' },
] as const;
export type AdmiralTrait = (typeof ADMIRAL_TRAITS)[number]['id'];

export interface Fleet {
  id: number;
  countryId: number;
  zone: number;
  name: string;
  admiral: { name: string; trait: AdmiralTrait };
  ships: Ships;
  morale: number;
  /** Ejércitos embarcados (salen del mapa mientras navegan). */
  cargo: import('./turns').Army[];
}

export interface SeaZone {
  id: number;
  name: string;
  /** Casilla central (para el nombre y las flotas). */
  anchor: number;
  /** Zonas vecinas. */
  neighbors: number[];
  /** Provincias de tierra que tocan esta zona. */
  coast: number[];
  /** true si no toca tierra (alta mar: más tormentas, las galeras rinden menos). */
  open: boolean;
}

export function emptyShips(): Ships {
  return { galleon: 0, galley: 0, transport: 0 };
}

export function shipCount(s: Ships): number {
  return s.galleon + s.galley + s.transport;
}

/** Soldados que caben en la flota. */
export function fleetCapacity(f: Pick<Fleet, 'ships'>): number {
  return SHIP_TYPES.reduce((s, t) => s + f.ships[t.id] * t.capacity, 0);
}

export function fleetUpkeep(f: Pick<Fleet, 'ships'>): number {
  return SHIP_TYPES.reduce((s, t) => s + f.ships[t.id] * t.upkeep, 0);
}

export function shipCost(type: ShipType, n: number): number {
  return SHIP_TYPES.find((t) => t.id === type)!.cost * n;
}

/** Fuerza en combate naval. Las galeras rinden más cerca de la costa. */
export function fleetStrength(f: Pick<Fleet, 'ships' | 'admiral' | 'morale'>, zone: Pick<SeaZone, 'open'>, role: 'attack' | 'defense'): number {
  let s = 0;
  for (const t of SHIP_TYPES) {
    let v = f.ships[t.id] * (role === 'attack' ? t.attack : t.defense);
    if (t.id === 'galley') v *= zone.open ? 0.7 : 1.4;
    s += v;
  }
  const tr = f.admiral.trait;
  if (tr === 'corsario' && role === 'attack') s *= 1.2;
  if (tr === 'cauteloso' && role === 'defense') s *= 1.2;
  if (tr === 'novato') s *= 0.9;
  return s * (0.5 + f.morale / 200);
}

/** Barcos que un puerto puede botar en un año según su nivel. */
export function portCapacity(level: number): number {
  return level <= 0 ? 0 : level === 1 ? 3 : level === 2 ? 6 : 10;
}

// --- órdenes navales del año ---

export interface ShipBuildOrder {
  province: number;
  type: ShipType;
  amount: number;
}

export interface FleetMoveOrder {
  fleetId: number;
  to: number; // zona
}

export interface EmbarkOrder {
  armyId: number;
  fleetId: number;
}

export interface LandOrder {
  fleetId: number;
  province: number;
}

/** Rutas comerciales: oro al año para cada reino por la ruta (más con puertos mejores). */
export function tradeIncome(portLevelsA: number, portLevelsB: number): number {
  return 40 + 10 * (portLevelsA + portLevelsB);
}

/** Probabilidades por año. */
export const SEA_DANGERS = {
  stormOpenSea: 0.12,
  stormCoast: 0.03,
  piratesUnescorted: 0.15,
  piratesRoute: 0.1,
  discovery: 0.25,
};
