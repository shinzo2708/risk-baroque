// Rol de foro: la historia de cada reino, sus mercenarios y personajes, la
// acción libre de cada turno que resuelve el Máster (el admin), el informe de
// inteligencia de cada año y la ficha de nación.

export interface MercenaryCompany {
  id: number;
  /** Nombre de la compañía: "los Perros de Guerra". */
  name: string;
  /** Capitán: "Haldor el Tuerto". */
  captain: string;
  men: number;
  /** Ejército del mapa que forma la compañía (si ya está en campaña). */
  armyId?: number | null;
}

/** Regimiento con nombre de la historia del reino: al empezar la partida es un ejército en el mapa. */
export interface Regiment {
  name: string;
  type: 'levies' | 'infantry' | 'cavalry' | 'artillery';
  men: number;
  general: string;
}

export interface Notable {
  name: string;
  role: string;
  text: string;
}

export interface Lore {
  /** Historia del reino (varios párrafos de texto). */
  history: string;
  dynasty: string;
  /** Enfoque de su cultura o religión: "Racionalismo bélico y soberanía". */
  focus: string;
  mercenaries: MercenaryCompany[];
  regiments: Regiment[];
  notables: Notable[];
  /** Reinos rivales y aliados de antaño (para los informes y la historia). */
  rivals: number[];
  friends: number[];
  /** Economía de guerra: más producción bélica, menos consumo civil. */
  warEconomy: boolean;
  /** Notas del Máster sobre la infraestructura (texto libre). */
  infrastructureNote: string;
  /** Ya recibió en el mapa los regimientos y mercenarios de su historia (una sola vez). */
  armiesSpawned?: boolean;
}

/** Oro al año por cada 100 mercenarios. */
export const MERCENARY_UPKEEP = 8;

// --- Acción del turno y su resolución ---

/** Efectos rápidos que aplica el Máster al resolver una acción. */
export interface MasterEffects {
  gold?: number;
  /** Tropas a sumar (o restar con negativo) por tipo, en el ejército más grande o uno nuevo en la capital. */
  troops?: { type: 'levies' | 'infantry' | 'cavalry' | 'artillery'; amount: number }[];
  /** Compañía de mercenarios nueva. */
  mercenary?: { name: string; captain: string; men: number };
  /** Licenciar una compañía de mercenarios. */
  dismissMercenary?: number;
  /** Estabilidad: puntos de contento en todas sus provincias. */
  stability?: number;
  /** Infraestructura: puntos de desarrollo en todas sus provincias. */
  infrastructure?: number;
  warEconomy?: boolean;
  /** Crear un ejército con nombre en la capital. */
  newArmy?: { name: string; type: 'levies' | 'infantry' | 'cavalry' | 'artillery'; amount: number };
  /** Disolver un ejército (por id). */
  removeArmy?: number;
  /** Escenas que deja la acción en el mapa. */
  scenes?: import('./marks').SceneOrder[];
  /** Gente que llega (+) o se marcha (−) por las fronteras; realm = reino concreto. */
  migration?: { amount: number; realm?: number };
  /** Prestigio del rey (±). */
  prestige?: number;
  /** Favor de la fe del reino (±). */
  churchFavor?: number;
  /** Relación con otros reinos (±). */
  relations?: { country: number; delta: number }[];
  /** Cambiar leyes del reino (impuestos, levas, fe). */
  laws?: Partial<import('./events').Laws>;
  /** Declarar la guerra a otro reino (rompe pactos y hunde la relación). */
  declareWar?: number;
  /** Firmar la paz con otro reino. */
  makePeace?: number;
}

export interface TurnAction {
  country: number;
  year: number;
  title: string;
  text: string;
  /** La escribió el consejo porque el rey no escribió ninguna. */
  byCouncil?: boolean;
  /** La resolución del Máster (null mientras no la haya). */
  result: {
    /** Lugar de la escena: "El Parlamento de Raxus Secundus". */
    location: string;
    narrative: string;
    effectsText: string[];
    communique: string;
    appliedAt: number;
  } | null;
}

export interface IntelReport {
  country: number;
  year: number;
  to: string;
  from: string;
  subject: string;
  /** Saludo y entradilla. */
  opening: string;
  facts: string[];
  situation: string;
  closing: string;
  /** Lo ha retocado el Máster. */
  edited: boolean;
}

/** Ficha de nación tal como se enseña (la calcula el servidor). */
export interface NationSheet {
  country: number;
  name: string;
  ruler: string;
  capital: string;
  cultureReligion: string;
  focus: string;
  dynasty: string;
  history: string;
  population: number;
  treasury: number;
  treasuryBreakdown: string[];
  forces: { total: number; lines: string[] };
  fleet: string[];
  infrastructure: { value: number; note: string };
  production: { tons: number; use: string };
  stability: { value: number; note: string };
  diplomacy: string[];
  notables: Notable[];
  /** Su fe: el anatema es público; el favor exacto, solo para su rey y el admin. */
  church?: { standing: string; favor: number | null; excommunicated: boolean; faith: string; leader: string; seatName: string };
  /** Reputación (pública): si cumple su palabra. */
  reputation?: number;
  /** Logros (públicos). */
  achievements?: { icon: string; name: string; year: number }[];
  /** Motivos secretos (solo su rey y el admin). */
  motives?: import('./powers').Objective[];
}

/** Acción tal como la ve el Máster: con los efectos elegidos y si ya se ha publicado. */
export interface MasterAction extends TurnAction {
  effects?: MasterEffects;
  /** Lo que ha entendido la Mesa automática: intenciones, palabras y notas. */
  auto?: {
    intents: { id: string; label: string; words: string[] }[];
    notes: string[];
    review: boolean;
    /** Quién hizo la propuesta: "IA" o "reglas". */
    provider?: string;
    /** La IA está trabajando en ella (de momento se ve la de las reglas). */
    pending?: boolean;
  };
  /** El Máster la ha retocado a mano (ya no se recalcula sola). */
  manual?: boolean;
  /** El Máster la ha anulado: no se aplica nada. */
  annulled?: boolean;
  /** Publicar la crónica en la Gaceta (si no, solo le llega al rey). */
  public?: boolean;
  published?: boolean;
}

/** Una fila de la Mesa del Máster. */
export interface MasterRow {
  country: number;
  name: string;
  king: string;
  action: MasterAction | null;
  armies: { id: number; name: string; men: number; hidden: boolean }[];
  mercenaries: { id: number; name: string; captain: string; men: number }[];
  warEconomy: boolean;
}

export interface MasterDraft {
  location: string;
  narrative: string;
  effectsText: string[];
  communique: string;
}
