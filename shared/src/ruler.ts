// Rey: datos del gobernante, rasgos, familia, retrato en pixel art y costes de
// los cambios que hace el rey una vez empezada la partida.

export const AVATAR_SIZE = 64;
export const AVATAR_LEN = AVATAR_SIZE * AVATAR_SIZE;

/** Paleta del retrato: 32 colores (índice 0..31, en el retoque se escriben 0-9a-v). */
export const AVATAR_PALETTE = [
  '#000000', '#1f1b24', '#4a3a2a', '#7a5a3a', '#a87a4a', '#d8a878', '#f2d2b0', '#ffffff',
  '#5c2a1e', '#8d4a2a', '#c27a4a', '#e8b48a', '#3b2416', '#6b3f22', '#2b2b3b', '#9e9e9e',
  '#7a1f2b', '#c8102e', '#ec407a', '#f4a261', '#e0b040', '#f2c14e', '#fff1a8', '#2e7d32',
  '#9ccc65', '#1d4e89', '#5fa8d3', '#6a1b9a', '#b39ddb', '#37474f', '#8d6e63', '#c9b27c',
];
export const SKIN_TONES = [6, 11, 5, 10, 4, 9, 3, 13];

/** Capas del retrato, de atrás hacia delante, con cuántas variantes hay de cada una. */
export const AVATAR_PARTS = [
  { id: 'background', name: 'Fondo', count: 6 },
  { id: 'cape', name: 'Capa', count: 5 },
  { id: 'body', name: 'Complexión', count: 3 },
  { id: 'clothing', name: 'Ropa', count: 8 },
  { id: 'jewelry', name: 'Joyas', count: 5 },
  { id: 'face', name: 'Cara', count: 6 },
  { id: 'beard', name: 'Barba', count: 8 },
  { id: 'hair', name: 'Pelo', count: 10 },
  { id: 'headwear', name: 'Corona o tocado', count: 10 },
  { id: 'item', name: 'En la mano', count: 8 },
] as const;
export type AvatarPart = (typeof AVATAR_PARTS)[number]['id'];

export const AVATAR_VARIANT_NAMES: Record<AvatarPart, string[]> = {
  background: ['Liso', 'Partido', 'Cuartelado', 'Losanges', 'Estrellado', 'Cortinaje'],
  cape: ['Sin capa', 'Capa', 'Armiño', 'Esclavina', 'Manto con capucha'],
  body: ['Delgado', 'Normal', 'Corpulento'],
  clothing: ['Túnica', 'Toga', 'Armadura', 'Jubón', 'Vestido', 'Abrigo de piel', 'Gala con banda', 'Cota de malla'],
  jewelry: ['Ninguna', 'Collar', 'Medallón', 'Pendientes', 'Cadena de mando'],
  face: ['Sereno', 'Severo', 'Sonriente', 'Ojos rasgados', 'Parche', 'Cicatriz'],
  beard: ['Sin barba', 'Sombra', 'Bigote', 'Perilla', 'Barba', 'Barba larga', 'Barba partida', 'Patillas'],
  hair: ['Calvo', 'Corto', 'Largo', 'Rizado', 'Coleta', 'Melena', 'Trenzas', 'Media melena', 'Ondulado', 'Tonsura'],
  headwear: ['Nada', 'Corona', 'Corona alta', 'Diadema', 'Tiara', 'Corona imperial', 'Turbante', 'Yelmo', 'Capucha', 'Laurel'],
  item: ['Nada', 'Cetro', 'Espada', 'Orbe', 'Báculo', 'Hacha', 'Libro', 'Estandarte'],
};

export interface AvatarData {
  parts: Record<AvatarPart, number>;
  /** Color (índice de AVATAR_PALETTE) de cada capa; en 'face' es el tono de piel. */
  colors: Record<AvatarPart, number>;
  /** Segundo color por capa (pelo de la barba, detalles…). */
  hairColor: number;
  /** Retoque píxel a píxel: 4096 caracteres, '.' = sin cambio, '0'-'v' = color, 'x' = transparente. */
  retouch: string;
}

export const TRAITS = [
  { id: 'guerrero', name: 'Guerrero', desc: '+15 % reclutas, +10 % defensa' },
  { id: 'mercader', name: 'Mercader', desc: '+10 % oro' },
  { id: 'piadoso', name: 'Piadoso', desc: '+5 contento donde comparten su religión' },
  { id: 'diplomatico', name: 'Diplomático', desc: 'Mejor trato con otros reinos (fase 5)' },
  { id: 'constructor', name: 'Constructor', desc: 'Edificios un 20 % más baratos' },
  { id: 'erudito', name: 'Erudito', desc: 'El desarrollo sube más deprisa' },
  { id: 'carismatico', name: 'Carismático', desc: '+3 contento en todo el reino' },
  { id: 'cruel', name: 'Cruel', desc: '−5 contento, pero la mitad de revueltas' },
] as const;
export type TraitId = (typeof TRAITS)[number]['id'];
export const MAX_TRAITS = 3;

export const RULER_TITLES = ['Rey', 'Reina', 'Emperador', 'Emperatriz', 'Gran Duque', 'Gran Duquesa', 'Príncipe', 'Princesa', 'Sultán', 'Sultana', 'Zar', 'Zarina', 'Dux', 'Jarl'];

export interface FamilyMember {
  name: string;
  age: number;
  /** Rasgos del heredero (los hereda como rey). */
  traits?: TraitId[];
  /** Lo que estudió (acción de la corte). */
  education?: string;
  /** Con quién está casado. */
  spouse?: string;
  /** Carácter (rasgos de cortesano: ambicioso, piadoso…). */
  character?: string[];
  /** Nació con algún mal. */
  condition?: string;
  /** Hijo de otra persona que no es la consorte. */
  bastard?: boolean;
  mother?: string;
  /** Sexo, para hablar bien de él o de ella. */
  girl?: boolean;
}

export interface Ruler {
  /** Dónde está el rey en el mapa (fase 4). */
  king?: import('./diplomacy').KingState;
  name: string;
  title: string;
  age: number;
  traits: TraitId[];
  avatar: AvatarData;
  consort: FamilyMember | null;
  heirs: FamilyMember[];
  /** Salud (0-100), estrés (0-100) y heridas: cambian su retrato y su suerte. */
  health?: number;
  stress?: number;
  wounds?: string[];
  /** Viaje en curso (o el último del año). */
  journey?: import('./divine').Journey | null;
  /** Reyes anteriores de la casa, del más antiguo al último. */
  ancestors?: { name: string; title: string; age: number; died: number }[];
}

export const MAX_HEIRS = 6;

/** Efectos de los rasgos del rey (los usará el motor de turnos). */
export function rulerModifiers(traits: readonly string[]) {
  const has = (t: TraitId) => traits.includes(t);
  return {
    goldMult: has('mercader') ? 1.1 : 1,
    recruitMult: has('guerrero') ? 1.15 : 1,
    defenseMult: has('guerrero') ? 1.1 : 1,
    buildCostMult: has('constructor') ? 0.8 : 1,
    developmentGrowthMult: has('erudito') ? 1.5 : 1,
    happiness: (has('carismatico') ? 3 : 0) + (has('cruel') ? -5 : 0),
    sameReligionHappiness: has('piadoso') ? 5 : 0,
    revoltMult: has('cruel') ? 0.5 : 1,
  };
}

/** Costes de los cambios del rey una vez empezada la partida (antes son gratis). */
export const CHANGE_COSTS = {
  countryName: { gold: 100, happiness: -5, label: 'Cambiar el nombre del reino' },
  flag: { gold: 50, happiness: 0, label: 'Cambiar la bandera' },
  color: { gold: 50, happiness: 0, label: 'Cambiar el color del mapa' },
  culture: { gold: 300, happiness: -10, label: 'Cambiar la cultura oficial' },
  religion: { gold: 400, happiness: -15, label: 'Cambiar la religión oficial' },
  provinceName: { gold: 20, happiness: 0, label: 'Renombrar una provincia' },
  cityName: { gold: 20, happiness: 0, label: 'Renombrar una ciudad' },
} as const;
export type ChangeKind = keyof typeof CHANGE_COSTS;

/** Colores de país que puede elegir un rey (no se pueden repetir entre reinos). */
export const COUNTRY_COLORS = [
  '#c8102e', '#1d4e89', '#e0b040', '#2e7d32', '#6a1b9a', '#f4a261', '#00838f', '#ec407a',
  '#7a1f2b', '#5fa8d3', '#9ccc65', '#8d6e63', '#37474f', '#b39ddb', '#ff7043', '#26a69a',
  '#795548', '#3949ab', '#c0ca33', '#d81b60',
];

const PARTS_IDS = AVATAR_PARTS.map((p) => p.id);

/** Retrato al azar (para reyes recién llegados). */
export function randomAvatar(rand: () => number): AvatarData {
  const pick = (n: number) => Math.floor(rand() * n);
  const parts = {} as Record<AvatarPart, number>;
  const colors = {} as Record<AvatarPart, number>;
  for (const p of AVATAR_PARTS) {
    parts[p.id] = pick(p.count);
    colors[p.id] = pick(AVATAR_PALETTE.length);
  }
  parts.headwear = 1 + pick(5);
  colors.headwear = [20, 21, 15][pick(3)];
  colors.face = SKIN_TONES[pick(SKIN_TONES.length)];
  return { parts, colors, hairColor: [1, 2, 3, 8, 12, 15, 20, 7][pick(8)], retouch: '.'.repeat(AVATAR_LEN) };
}

export function isValidAvatar(a: unknown): a is AvatarData {
  if (!a || typeof a !== 'object') return false;
  const v = a as AvatarData;
  if (!v.parts || !v.colors || typeof v.retouch !== 'string') return false;
  if (v.retouch.length !== AVATAR_LEN || !/^[.0-9a-vx]+$/.test(v.retouch)) return false;
  const okColor = (c: unknown) => typeof c === 'number' && Number.isInteger(c) && c >= 0 && c < AVATAR_PALETTE.length;
  if (!okColor(v.hairColor)) return false;
  for (const p of AVATAR_PARTS) {
    const n = v.parts[p.id];
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n >= p.count) return false;
    if (!okColor(v.colors[p.id])) return false;
  }
  return Object.keys(v.parts).every((k) => (PARTS_IDS as string[]).includes(k));
}

export function defaultRuler(name: string, rand: () => number): Ruler {
  return {
    name: name.slice(0, 40) || 'Sin nombre',
    title: 'Rey',
    age: 25 + Math.floor(rand() * 25),
    traits: [],
    avatar: randomAvatar(rand),
    consort: null,
    heirs: [],
  };
}
