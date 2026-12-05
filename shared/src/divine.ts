// Lo divino y el rol del rey: panteón de cada fe (dioses con dominio, carácter y
// favor por reino), voluntad divina (actos que propone el juego y aprueba el
// Máster), sueños y pruebas, campeones y santos, herejías y cismas, lugares
// santos, guerras santas, órdenes sagradas, viajes del rey en etapas y las
// acciones de la corte (festín, duelo, educar al heredero, buscar consorte,
// rezar y hacer ofrendas).

export const DOMAINS = {
  guerra: { name: 'la guerra', icon: '⚔', color: '#a8322a' },
  cosecha: { name: 'la cosecha', icon: '🌾', color: '#c9a23a' },
  mar: { name: 'el mar', icon: '🌊', color: '#2f6f9a' },
  muerte: { name: 'la muerte', icon: '💀', color: '#4a4458' },
  sabiduria: { name: 'la sabiduría', icon: '📜', color: '#5a6fa8' },
  fuego: { name: 'el fuego', icon: '🔥', color: '#d8642a' },
  tormenta: { name: 'la tormenta', icon: '⛈', color: '#3d5466' },
  hogar: { name: 'el hogar y los hijos', icon: '🕯', color: '#c87a8a' },
  justicia: { name: 'la justicia', icon: '⚖', color: '#d8c9a0' },
  engano: { name: 'el engaño', icon: '🎭', color: '#6a3a7a' },
  caza: { name: 'la caza', icon: '🏹', color: '#5d7a3e' },
  sol: { name: 'el sol', icon: '☀', color: '#e8b830' },
} as const;
export type DomainId = keyof typeof DOMAINS;

export const TEMPERAMENTS = {
  benevolo: { name: 'benévolo', desc: 'Perdona con facilidad y premia la devoción.' },
  colerico: { name: 'colérico', desc: 'Castiga pronto y con dureza.' },
  caprichoso: { name: 'caprichoso', desc: 'Nadie sabe qué hará: igual bendice que maldice.' },
  severo: { name: 'severo', desc: 'Exige mucho y da poco, pero cumple su palabra.' },
  celoso: { name: 'celoso', desc: 'No soporta que se rece a otros dioses.' },
  sabio: { name: 'sabio', desc: 'Prefiere las señales y los sueños a los castigos.' },
} as const;
export type TemperamentId = keyof typeof TEMPERAMENTS;

export interface God {
  id: string;
  name: string;
  /** "la Señora de las Mieses", "el que Ríe en la Tormenta". */
  epithet: string;
  domain: DomainId;
  temperament: TemperamentId;
  female: boolean;
  /** Animal o símbolo sagrado. */
  symbol: string;
}

export type DivineActKind =
  | 'milagro_cosecha'
  | 'milagro_curacion'
  | 'bendicion_ejercito'
  | 'castigo_plaga'
  | 'castigo_tormenta'
  | 'castigo_terremoto'
  | 'castigo_sequia'
  | 'maldicion_ejercito'
  | 'senal'
  | 'sueno'
  | 'campeon'
  | 'cisma';

export const ACT_KINDS: Record<DivineActKind, { name: string; icon: string; good: boolean | null }> = {
  milagro_cosecha: { name: 'Milagro de la cosecha', icon: '🌾', good: true },
  milagro_curacion: { name: 'Milagro de sanación', icon: '✨', good: true },
  bendicion_ejercito: { name: 'Bendición de un ejército', icon: '🛡', good: true },
  castigo_plaga: { name: 'Plaga', icon: '☠', good: false },
  castigo_tormenta: { name: 'Tormenta divina', icon: '⛈', good: false },
  castigo_terremoto: { name: 'Terremoto', icon: '🌋', good: false },
  castigo_sequia: { name: 'Sequía divina', icon: '☀', good: false },
  maldicion_ejercito: { name: 'Maldición de un ejército', icon: '🩸', good: false },
  senal: { name: 'Señal y profecía', icon: '🌠', good: null },
  sueno: { name: 'Sueño con una petición', icon: '🌙', good: null },
  campeon: { name: 'Elegir un campeón', icon: '🌟', good: true },
  cisma: { name: 'Cisma', icon: '⚡', good: null },
};

export type GodRelationKind = 'esposos' | 'amantes' | 'hermanos' | 'padre' | 'rivales' | 'guerra' | 'aliados';
export const RELATION_NAMES: Record<GodRelationKind, { name: string; icon: string }> = {
  esposos: { name: 'esposos', icon: '💍' },
  amantes: { name: 'amantes', icon: '❤' },
  hermanos: { name: 'hermanos', icon: '👪' },
  padre: { name: 'padre o madre de', icon: '👑' },
  rivales: { name: 'rivales', icon: '🐍' },
  guerra: { name: 'en guerra', icon: '⚔' },
  aliados: { name: 'aliados', icon: '🤝' },
};
export interface GodRelation {
  a: string;
  b: string;
  kind: GodRelationKind;
  since: number;
  /** Amor secreto: los reyes no lo ven hasta que se descubre. */
  secret?: boolean;
}
export interface Gossip {
  religion: string;
  year: number;
  title: string;
  text: string;
}

/** Un acto divino que el juego propone y el Máster aprueba, cambia o rechaza. */
export interface DivineAct {
  id: number;
  year: number;
  religion: string;
  god: string;
  kind: DivineActKind;
  country: number | null;
  province: number | null;
  army: number | null;
  title: string;
  text: string;
  /** Fuerza del acto, de 1 a 3 (el Máster la puede subir o bajar). */
  power: number;
  /** Por qué lo propone el juego. */
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  /** Sueño: lo que pide el dios. */
  request?: QuestKind;
  /** Cisma: qué herejía se hace fe del reino. */
  heresy?: number;
}

export type QuestKind = 'ofrenda' | 'peregrinacion' | 'templo' | 'perdon' | 'guerra';
export const QUEST_NAMES: Record<QuestKind, string> = {
  ofrenda: 'una gran ofrenda de 300 de oro',
  peregrinacion: 'una peregrinación a un lugar santo',
  templo: 'levantar un templo (iglesia) en una provincia que no tenga',
  perdon: 'perdonar a los herejes: no perseguirlos este año',
  guerra: 'proclamar una guerra santa',
};

export interface Quest {
  id: number;
  country: number;
  god: string;
  kind: QuestKind;
  /** Año límite (incluido). */
  until: number;
  status: 'open' | 'done' | 'failed';
}

export interface Champion {
  country: number;
  god: string;
  name: string;
  /** Campeón (guerra: +ataque al ejército que lo lleva) o santo (+contento, +piedad). */
  kind: 'campeon' | 'santo';
  army: number | null;
  since: number;
}

export interface Heresy {
  id: number;
  name: string;
  /** Religión de la que nace. */
  religion: string;
  doctrine: string;
  prophet: string;
  provinces: number[];
  founded: number;
  /** Reino que la ha hecho su fe (cisma). */
  adoptedBy: number[];
}

export interface HolySite {
  province: number;
  name: string;
  /** Lo que se venera allí. */
  relic: string;
}

export interface HolyOrder {
  id: number;
  religion: string;
  name: string;
  kind: 'caballeros' | 'monjes';
  master: string;
  /** Reino que la tiene contratada y hasta qué año. */
  hiredBy: number | null;
  until: number;
  army: number | null;
}

export interface HolyWar {
  id: number;
  attacker: number;
  defender: number;
  site: number;
  since: number;
  until: number;
}

export const ORDER_COST = { caballeros: { gold: 400, piety: 50 }, monjes: { gold: 200, piety: 20 } } as const;
export const HOLY_WAR_PIETY = 100;
export const PERSECUTE_COST = 100;

// --- Viajes del rey ---

export type JourneyKind = 'peregrinacion' | 'visita' | 'caceria' | 'torneo' | 'incognito' | 'reliquia';
export const JOURNEYS: Record<JourneyKind, { name: string; icon: string; desc: string; cost: number; target: 'holy' | 'court' | 'own' | 'any' }> = {
  peregrinacion: { name: 'Peregrinación', icon: '🕯', desc: 'A un lugar santo de tu fe: piedad y favor de los dioses, si llegas.', cost: 80, target: 'holy' },
  visita: { name: 'Visita a otra corte', icon: '👑', desc: 'A la capital de otro reino: amistad, bodas, intrigas.', cost: 120, target: 'court' },
  caceria: { name: 'Cacería', icon: '🏹', desc: 'Por los bosques de tu reino: prestigio y descanso, con sus peligros.', cost: 50, target: 'own' },
  torneo: { name: 'Torneo', icon: '🏇', desc: 'Justas y combates: prestigio y oro para el campeón.', cost: 100, target: 'any' },
  incognito: { name: 'De incógnito', icon: '🎭', desc: 'Disfrazado entre el pueblo: secretos, sorpresas y peligro.', cost: 30, target: 'any' },
  reliquia: { name: 'Buscar una reliquia', icon: '🗝', desc: 'Tras la pista de un tesoro perdido: mucho riesgo, gran premio.', cost: 150, target: 'any' },
};

export interface JourneyOption {
  id: string;
  label: string;
}

export interface JourneyStage {
  scene: string;
  title: string;
  text: string;
  options: JourneyOption[];
  chosen?: string;
  /** Lo que pasó al elegir (se sabe solo después). */
  outcome?: string;
  effects?: string[];
}

export interface Journey {
  kind: JourneyKind;
  from: number;
  target: number;
  year: number;
  total: number;
  stages: JourneyStage[];
  done: boolean;
}

// --- Acciones de la corte ---

export type CourtActionKind = 'festin' | 'duelo' | 'educar' | 'consorte' | 'rezar' | 'ofrenda' | 'sacrificio';
export const COURT_ACTIONS: Record<CourtActionKind, { name: string; icon: string; desc: string; gold: number }> = {
  festin: { name: 'Festín', icon: '🍗', desc: 'Un banquete en la corte: invitados, prestigio, menos estrés… y lo que surja en la mesa.', gold: 150 },
  duelo: { name: 'Retar a duelo', icon: '🤺', desc: 'El rey se bate con un noble o un caballero de fama. Gloria o heridas.', gold: 0 },
  educar: { name: 'Educar al heredero', icon: '📚', desc: 'Elige su maestro: el heredero aprenderá algo que llevará al trono.', gold: 60 },
  consorte: { name: 'Buscar consorte', icon: '💍', desc: 'Los casamenteros traen candidatos para el rey o su heredero.', gold: 80 },
  rezar: { name: 'Rezar', icon: '🙏', desc: 'Una noche en vela ante el altar de un dios.', gold: 0 },
  ofrenda: { name: 'Ofrenda de oro', icon: '🪙', desc: 'Oro para el templo de un dios.', gold: 0 },
  sacrificio: { name: 'Gran sacrificio', icon: '🔥', desc: 'Una hecatombe de ganado en el altar: mucho favor, a costa de las cosechas.', gold: 120 },
};

export const EDUCATION_FOCUS = {
  guerrero: { name: 'Armas', tutor: 'un veterano de cien batallas', trait: 'guerrero' },
  diplomatico: { name: 'Diplomacia', tutor: 'un embajador viejo y astuto', trait: 'diplomatico' },
  mercader: { name: 'Administración', tutor: 'un tesorero de los gremios', trait: 'mercader' },
  piadoso: { name: 'Piedad', tutor: 'un monje de vida santa', trait: 'piadoso' },
  erudito: { name: 'Letras', tutor: 'un sabio de la universidad', trait: 'erudito' },
} as const;
export type EducationFocus = keyof typeof EDUCATION_FOCUS;

/** Candidato a consorte que proponen los casamenteros. */
export interface Suitor {
  name: string;
  age: number;
  origin: string;
  quality: string;
  dowry: number;
}

/** Estado de ánimo del retrato del rey. */
export type KingMood = 'feliz' | 'normal' | 'estresado' | 'enfermo' | 'herido' | 'viajando';
export function kingMood(r: { health?: number; stress?: number; wounds?: string[]; journey?: Journey | null }): KingMood {
  if (r.journey && !r.journey.done) return 'viajando';
  if ((r.health ?? 100) < 40) return 'enfermo';
  if ((r.wounds ?? []).length) return 'herido';
  if ((r.stress ?? 0) > 60) return 'estresado';
  if ((r.stress ?? 0) < 25) return 'feliz';
  return 'normal';
}

/** Lo que ve un rey de lo divino (su fe, sus dioses y lo que le piden). */
export interface DivineView {
  religion: string;
  sect: string | null;
  pantheon: (God & { favor: number })[];
  patron: string | null;
  piety: number;
  quests: Quest[];
  champions: Champion[];
  holySites: (HolySite & { owner: number | null; ownerName: string })[];
  heresies: { id: number; name: string; doctrine: string; prophet: string; provinces: number[]; mine: number[]; religion: string }[];
  orders: HolyOrder[];
  holyWars: HolyWar[];
  /** Apariciones aprobadas que el rey aún no ha visto. */
  visions: DivineAct[];
  /** Acciones de la corte ya usadas este año. */
  used: CourtActionKind[];
  journey: Journey | null;
  journeyUsed: boolean;
  suitors: Suitor[];
  /** Relaciones entre los dioses (sin los amores secretos) y el salseo reciente del cielo. */
  relations: GodRelation[];
  gossip: Gossip[];
  /** Lo ya hecho este año en los templos («rezar:dios», «ofrenda:dios», «sacrificio»). */
  done: string[];
}

/** Lo que ve el Máster: los actos propuestos y todo lo demás. */
export interface DivineMaster {
  acts: DivineAct[];
  pantheons: Record<string, God[]>;
  favor: Record<string, Record<string, number>>;
  piety: Record<string, number>;
  heresies: Heresy[];
  quests: Quest[];
  champions: Champion[];
  relations: Record<string, GodRelation[]>;
  gossip: Gossip[];
}
