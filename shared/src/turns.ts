import { itemDef } from './items';
// Turnos: 1 turno = 1 año. Ejércitos, órdenes, combate y la Gaceta.
import { TERRAINS } from './world';

export const START_YEAR = 1600;

// --- Ejércitos ---

export const UNIT_TYPES = [
  { id: 'levies', name: 'Levas', attack: 0.6, defense: 0.8, cost: 10, upkeep: 2, popCost: 1 },
  { id: 'infantry', name: 'Infantería', attack: 1, defense: 1.2, cost: 30, upkeep: 5, popCost: 1 },
  { id: 'cavalry', name: 'Caballería', attack: 1.8, defense: 0.9, cost: 60, upkeep: 10, popCost: 1 },
  { id: 'artillery', name: 'Artillería', attack: 2.2, defense: 0.7, cost: 90, upkeep: 15, popCost: 1 },
] as const;
export type UnitType = (typeof UNIT_TYPES)[number]['id'];
export type Units = Record<UnitType, number>;
/** Precios y mantenimiento por cada 100 soldados. */
export const UNIT_BLOCK = 100;

export const GENERAL_TRAITS = [
  { id: 'agresivo', name: 'Agresivo', desc: '+15 % de ataque' },
  { id: 'prudente', name: 'Prudente', desc: '+20 % de defensa, −5 % de ataque' },
  { id: 'carismatico', name: 'Carismático', desc: 'La moral cae la mitad tras una derrota' },
  { id: 'intendente', name: 'Intendente', desc: '−25 % de mantenimiento' },
  { id: 'jinete', name: 'Jinete', desc: '+25 % a la caballería' },
  { id: 'artillero', name: 'Artillero', desc: '+25 % a la artillería y asedios' },
  { id: 'novato', name: 'Novato', desc: '−10 % en todo' },
] as const;
export type GeneralTrait = (typeof GENERAL_TRAITS)[number]['id'];

export interface General {
  name: string;
  trait: GeneralTrait;
}

export interface Army {
  id: number;
  countryId: number;
  province: number;
  name: string;
  general: General;
  units: Units;
  /** Moral 0..100: multiplica la fuerza. */
  morale: number;
  /** Provincias que le quedan por recorrer (sigue marchando los años siguientes). */
  route?: number[];
  /** Marcha oculta: los demás reyes no la ven salvo que sus espías la descubran. */
  hidden?: boolean;
  /** Para quien lo mira de lejos: solo se sabe más o menos cuántos son (`units.infantry`). */
  approx?: boolean;
  /** Arma legendaria que lleva su general (id de objeto). */
  weapon?: string;
  /** Bendición (>1) o maldición (<1) de los dioses. */
  divine?: number;
}

export function emptyUnits(): Units {
  return { levies: 0, infantry: 0, cavalry: 0, artillery: 0 };
}

export function armySize(u: Units): number {
  return u.levies + u.infantry + u.cavalry + u.artillery;
}

/** Mantenimiento anual en oro. */
export function armyUpkeep(a: Pick<Army, 'units' | 'general'>): number {
  let g = 0;
  for (const t of UNIT_TYPES) g += (a.units[t.id] / UNIT_BLOCK) * t.upkeep;
  if (a.general.trait === 'intendente') g *= 0.75;
  return Math.round(g * 10) / 10;
}

export function recruitCost(type: UnitType, amount: number): number {
  const t = UNIT_TYPES.find((x) => x.id === type)!;
  return Math.ceil((amount / UNIT_BLOCK) * t.cost);
}

/**
 * Fuerza de un ejército en una batalla. Defensor: terreno, murallas y río a
 * favor. Atacante: penalización si cruza un río.
 */
export function armyStrength(
  a: Pick<Army, 'units' | 'general' | 'morale'> & { weapon?: string; divine?: number },
  role: 'attack' | 'defense',
  ctx: { terrain: number; walls: number; riverCrossing: boolean; defenseMult?: number },
): number {
  let s = 0;
  for (const t of UNIT_TYPES) {
    let v = a.units[t.id] * (role === 'attack' ? t.attack : t.defense);
    if (t.id === 'cavalry' && a.general.trait === 'jinete') v *= 1.25;
    if (t.id === 'artillery' && a.general.trait === 'artillero') v *= 1.25;
    // La caballería rinde poco en bosque, montaña y pantano.
    if (t.id === 'cavalry' && [2, 4, 8, 10].includes(ctx.terrain)) v *= 0.6;
    s += v;
  }
  const g = a.general.trait;
  if (g === 'agresivo' && role === 'attack') s *= 1.15;
  if (g === 'prudente') s *= role === 'defense' ? 1.2 : 0.95;
  if (g === 'novato') s *= 0.9;
  s *= 0.5 + a.morale / 200;
  // Bendición o maldición de los dioses.
  if (a.divine) s *= a.divine;
  // Arma legendaria del general.
  const wpn = a.weapon ? itemDef(a.weapon) : undefined;
  if (wpn) s *= (role === 'attack' ? wpn.attack : wpn.defense) ?? 1;
  if (role === 'defense') {
    s *= TERRAINS[ctx.terrain]?.defense ?? 1;
    // Murallas: +25 % por nivel, menos si el atacante lleva artillería (se calcula fuera).
    s *= 1 + 0.5 * ctx.walls;
    s *= ctx.defenseMult ?? 1;
  } else if (ctx.riverCrossing) s *= 0.75;
  return s;
}

// --- Órdenes de un año (secretas hasta que se resuelve) ---

export interface RecruitOrder {
  province: number;
  type: UnitType;
  amount: number;
  /** Ejército que recibe las tropas; null = ejército nuevo en esa provincia. */
  armyId: number | null;
}

export interface MoveOrder {
  armyId: number;
  to: number;
  /** Ruta completa hasta `to` (provincias vecinas una tras otra). Vacía = detenerse. */
  path?: number[];
  /** Marcha oculta: cuesta oro y no aprovecha los caminos. */
  hidden?: boolean;
}

export interface Orders {
  recruit: RecruitOrder[];
  moves: MoveOrder[];
  disband: number[];
  /** Naval: construir barcos, navegar, embarcar y desembarcar. */
  ships?: import('./naval').ShipBuildOrder[];
  fleetMoves?: import('./naval').FleetMoveOrder[];
  embark?: import('./naval').EmbarkOrder[];
  land?: import('./naval').LandOrder[];
}

export function emptyOrders(): Orders {
  return { recruit: [], moves: [], disband: [], ships: [], fleetMoves: [], embark: [], land: [] };
}

// --- La Gaceta ---

export type ArticleKind = 'naval' | 'battle' | 'conquest' | 'economy' | 'revolt' | 'recruit' | 'rumor' | 'event' | 'decree' | 'propaganda' | 'chronicle' | 'master' | 'communique' | 'church' | 'threat';

export interface Article {
  kind: ArticleKind;
  title: string;
  body: string[];
  /** Países a los que afecta (para filtrar y colorear). */
  countries: number[];
  /** Batalla naval: datos para la escena de cañonazos. */
  scene?: { a: import('./naval').Ships; b: import('./naval').Ships; colorA: string; colorB: string; nameA: string; nameB: string; winner: 'a' | 'b' };
}

export interface Gazette {
  year: number;
  articles: Article[];
}

/** Lo que el cliente anima al resolverse un año: provincias que cambian de dueño y batallas. */
export interface TurnSummary {
  year: number;
  conquests: { province: number; from: number | null; to: number }[];
  battles: { province: number; winner: number | null; attacker: number; defender: number | null }[];
  /** Batallas navales (zona marítima). */
  naval?: { zone: number; winner: number; a: number; b: number }[];
}

export interface TurnState {
  year: number;
  /** Países que han pulsado "Listo" este año. */
  ready: number[];
  /** Fin del plazo (epoch ms) o null si no hay plazo. */
  deadline: number | null;
  /** Minutos que dura cada año si el admin fija un plazo (0 = sin plazo). */
  deadlineMinutes: number;
}
