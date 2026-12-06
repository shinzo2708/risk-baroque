// La vida de la corte: lo que el rey hace se nota en cómo le miran los suyos
// (respeto, afecto, miedo), en las amistades y enemistades entre cortesanos,
// en las facciones, en el pueblo, la nobleza y el clero, en la salud y la
// muerte de cada uno, en los sobornos que llegan de fuera y en los herederos.
// Los consejeros proponen planes concretos que el rey acepta con un botón; lo
// que cambia el mapa o el destino de alguien lo decide el Máster.
import type { AvatarData } from './ruler';

/** Cómo mira alguien al rey (0..100 cada cosa) y lo que recuerda de él. */
export interface KingRel {
  respect: number;
  affection: number;
  fear: number;
  memories: { year: number; text: string; d: number }[];
}

export const TIE_KINDS = {
  amistad: { name: 'Amistad', icon: '🤝' },
  enemistad: { name: 'Enemistad', icon: '⚔' },
  amor: { name: 'Amores', icon: '❤' },
  rivalidad: { name: 'Rivalidad', icon: '♟' },
} as const;
export type TieKind = keyof typeof TIE_KINDS;

/** Lazo entre dos personas de la corte (claves de persona: «c5», «o2», «h:Alfonso»). */
export interface CourtTie {
  a: string;
  b: string;
  kind: TieKind;
  since: number;
  /** Solo lo saben el espía, el bufón o quien lo descubra. */
  secret?: boolean;
  /** Nombres, para pintarlo sin buscar. */
  names?: [string, string];
}

export const FACTIONS = {
  espada: { name: 'El partido de la espada', icon: '⚔', wants: 'guerra, ejército grande y gloria', people: 'capitanes y nobles de armas' },
  pluma: { name: 'El partido de la pluma', icon: '🪶', wants: 'paz, comercio y arcas llenas', people: 'letrados y mercaderes' },
  cruz: { name: 'El partido devoto', icon: '✝', wants: 'fe estricta, templos y el favor del cielo', people: 'clérigos y beatos' },
  sombra: { name: 'La camarilla', icon: '🕯', wants: 'intrigas, secretos y oro para los suyos', people: 'espías, validos y aduladores' },
} as const;
export type FactionId = keyof typeof FACTIONS;

export interface FactionView {
  id: FactionId;
  name: string;
  icon: string;
  wants: string;
  /** Claves de sus miembros. */
  members: string[];
  names: string[];
  leader: string | null;
  /** 0..100: lo contentos que están con el rey. */
  mood: number;
  /** Por qué están así, en frases cortas. */
  why: string[];
}

export const ESTATES = {
  pueblo: { name: 'El pueblo', icon: '🧺' },
  nobleza: { name: 'La nobleza', icon: '🛡' },
  clero: { name: 'El clero', icon: '⛪' },
} as const;
export type EstateId = keyof typeof ESTATES;

export interface EstateView {
  id: EstateId;
  name: string;
  icon: string;
  /** 0..100: su opinión del rey. */
  value: number;
  /** Lo último que la ha movido. */
  why: { year: number; text: string; d: number }[];
  /** Qué pasa si sigue así. */
  effect: string;
}

export const COURT_OFFICES = {
  medico: { name: 'Médico de cámara', icon: '⚕', salary: 40, desc: 'Cura a los enfermos de la corte, alarga la vida del rey y ayuda en los partos.' },
  astrologo: { name: 'Astrólogo real', icon: '✨', salary: 30, desc: 'Cada año lee los astros: avisa (no siempre bien) de traiciones, muertes y nacimientos.' },
  capitan: { name: 'Capitán de la guardia', icon: '🗝', salary: 50, desc: 'Vigila el palacio: descubre conspiraciones y sobornos, y protege de venenos y puñales.' },
} as const;
export type CourtOffice = keyof typeof COURT_OFFICES;

export interface Officer {
  id: number;
  office: CourtOffice;
  name: string;
  age: number;
  /** 1..10. */
  skill: number;
  loyalty: number;
  traits: string[];
  avatar: AvatarData;
}

// --- Planes y peticiones que el rey acepta o rechaza con un botón ---

export const PLAN_KINDS = {
  ley: { name: 'Cambiar una ley', icon: '📜' },
  impuesto: { name: 'Impuesto extraordinario', icon: '💰' },
  obra: { name: 'Obras en una provincia', icon: '🏗' },
  reclutar: { name: 'Reclutar tropas', icon: '⛺' },
  marchar: { name: 'Mover un ejército', icon: '🚩' },
  pacto: { name: 'Pacto con otro reino', icon: '🤝' },
  intriga: { name: 'Intriga contra otro reino', icon: '🕵' },
  fiesta: { name: 'Fiestas en la corte', icon: '🎉' },
  ceremonia: { name: 'Ceremonia religiosa', icon: '🕯' },
  regalo: { name: 'Regalo a un cortesano', icon: '🎁' },
  limosna: { name: 'Limosna y pan para el pueblo', icon: '🍞' },
  destituir: { name: 'Destituir a alguien', icon: '🚪' },
  ejecutar: { name: 'Ejecutar a alguien', icon: '🪓' },
  nombrar: { name: 'Dar un cargo o un título', icon: '📯' },
  guerra: { name: 'Declarar la guerra', icon: '⚔' },
  oro: { name: 'Dar oro', icon: '🪙' },
  favor: { name: 'Hacer un favor', icon: '🤲' },
  perdon: { name: 'Perdonar', icon: '🙏' },
  tierras: { name: 'Dar tierras o títulos', icon: '🏰' },
  boda: { name: 'Concertar una boda', icon: '💍' },
  legitimar: { name: 'Legitimar a un bastardo', icon: '👶' },
} as const;
export type PlanKind = keyof typeof PLAN_KINDS;

export const PLAN_INTRIGUES = {
  espiar: { name: 'Espiar sus cuentas y ejércitos', cost: 60, chance: 0.8, caught: 0.15 },
  sobornar: { name: 'Sobornar a uno de sus consejeros', cost: 150, chance: 0.6, caught: 0.3 },
  sembrar: { name: 'Sembrar descontento en una provincia suya', cost: 120, chance: 0.55, caught: 0.35 },
  difamar: { name: 'Difamar a su rey en las cortes', cost: 80, chance: 0.65, caught: 0.25 },
} as const;
export type PlanIntrigue = keyof typeof PLAN_INTRIGUES;

/** Lo concreto de un plan: solo se rellena lo que hace falta según el tipo. */
export interface PlanSpec {
  kind: PlanKind;
  law?: 'tax' | 'levy' | 'faith';
  value?: string;
  province?: number;
  building?: string;
  unit?: 'levies' | 'infantry' | 'cavalry' | 'artillery';
  amount?: number;
  army?: number;
  to?: number;
  realm?: number;
  treaty?: string;
  intrigue?: PlanIntrigue;
  /** Persona afectada (clave): a quién se destituye, regala, nombra… */
  target?: string;
  targetName?: string;
  gold?: number;
  /** Variante de fiesta: banquete, torneo, fiestas populares. */
  feast?: 'banquete' | 'fiesta' | 'torneo';
}

export type OfferStatus = 'abierta' | 'hecha' | 'rechazada' | 'en_mesa' | 'caducada' | 'fallida';

/** Algo que se le pone al rey delante: un plan de un consejero o una petición. */
export interface CourtOffer {
  id: number;
  country: number;
  /** Quién lo propone o lo pide (clave de persona). */
  person: string;
  who: string;
  /** consejo: un plan; peticion: alguien pide algo; suceso: lo trae la vida de la corte. */
  origin: 'consejo' | 'peticion' | 'suceso';
  title: string;
  /** Por qué, en boca de quien lo propone. */
  text: string;
  plan: PlanSpec;
  /** Oro que cuesta (0 si nada). */
  cost: number;
  /** Lo que pasará si se acepta. */
  effects: string[];
  /** Lo decide el Máster después de que el rey lo acepte. */
  important: boolean;
  status: OfferStatus;
  result?: string;
  year: number;
  at: number;
}

/** Un dilema de la corte: un duelo, un escándalo, un soborno descubierto… */
export interface CourtDilemma {
  id: number;
  country: number;
  year: number;
  icon: string;
  title: string;
  text: string;
  options: { id: string; label: string; effects: string[]; important?: boolean }[];
  chosen?: string;
  result?: string;
  /** Datos internos del suceso. */
  data?: Record<string, string | number>;
}

export const CHILD_CONDITIONS = ['enfermizo', 'cojo', 'ciego de un ojo', 'corto de entendederas', 'sordo', 'con el brazo torcido', 'de corazón débil'] as const;

export interface Pregnancy {
  /** Con la consorte o con otra persona (bastardo). */
  with: 'consorte' | 'amante';
  partner: string;
  year: number;
  /** El astrólogo lo leyó en las estrellas (puede fallar). */
  omen?: string;
}

export interface CourtGossip {
  year: number;
  from: string;
  text: string;
  at: number;
}

export interface CourtLifeView {
  year: number;
  rel: Record<string, KingRel>;
  ties: CourtTie[];
  factions: FactionView[];
  estates: EstateView[];
  offices: Officer[];
  /** Candidatos para los cargos vacíos (cambian cada año). */
  candidates: Partial<Record<CourtOffice, Officer[]>>;
  offers: CourtOffer[];
  dilemmas: CourtDilemma[];
  gossip: CourtGossip[];
  pregnancy: Pregnancy | null;
  /** Este año ya se ha intentado tener un hijo. */
  triedChild: boolean;
  canChild: { consorte: string | null; amante: string | null };
  /** Quién está enfermo (clave → mal). */
  ill: Record<string, string>;
  /** Sobornos que el rey sabe que reciben sus cortesanos. */
  bribes: { person: string; name: string; from: string; gold: number; year: number }[];
}
