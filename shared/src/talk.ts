// Hablar con la corte: los reyes escriben a sus consejeros, herederos, bufón y
// súbditos; responde la IA local (o frases preparadas). Lo que piden o traman
// llega a la Mesa del Máster, que lo aprueba o lo rechaza; el rey recibe la
// respuesta en una carta lacrada.
import type { AvatarData } from './ruler';

export type CourtPersonKind = 'consejero' | 'heredero' | 'bufon' | 'cortesano' | 'subdito' | 'oficial';

export interface CourtPerson {
  /** «c5» consejero, «h0» heredero, «bufon», «x3» cortesano creado por el Máster, «p12» súbdito en audiencia. */
  key: string;
  kind: CourtPersonKind;
  name: string;
  /** Cargo o papel («canciller», «heredero», «bufón de la corte», «panadero de Villalba»…). */
  title: string;
  age: number;
  traits: string[];
  /** 0..100. Solo cuenta para consejeros, bufón y cortesanos. */
  loyalty: number | null;
  ambition: string;
  avatar: AvatarData;
  /** Lo que el Máster escribió de él (carácter, secretos). */
  persona?: string;
  /** Mensajes cruzados con el rey. */
  talks: number;
  /** El Máster le pone voz: las respuestas las escribe él. */
  possessed?: boolean;
  /** Cómo mira al rey. */
  rel?: import('./courtLife').KingRel;
  /** Enfermo de… */
  ill?: string;
  /** Facción a la que pertenece. */
  faction?: import('./courtLife').FactionId;
}

export interface TalkMsg {
  from: 'rey' | 'personaje' | 'narrador';
  text: string;
  at: number;
  year: number;
  /** Respuesta escrita por el Máster con la voz del personaje. */
  master?: boolean;
  /** Respuesta de frases preparadas (sin IA). */
  canned?: boolean;
}

export const COURT_REQUEST_KINDS = {
  oro: { name: 'Pide oro', icon: '🪙' },
  cargo: { name: 'Pide un cargo', icon: '📜' },
  favor: { name: 'Pide un favor', icon: '🤝' },
  tierras: { name: 'Pide tierras o títulos', icon: '🏰' },
  boda: { name: 'Pide una boda', icon: '💍' },
  perdon: { name: 'Pide perdón', icon: '🙏' },
  promesa: { name: 'El rey promete algo', icon: '✋' },
  orden: { name: 'El rey da una orden', icon: '⚜' },
  conspiracion: { name: 'Conspiración', icon: '🗡' },
  audiencia: { name: 'Audiencia de un súbdito', icon: '🙇' },
  destituir: { name: 'Destituir a alguien', icon: '🚪' },
  ejecutar: { name: 'Ejecutar a alguien', icon: '🪓' },
  guerra: { name: 'Orden que cambia el mapa', icon: '⚔' },
  plan: { name: 'Plan aceptado por el rey', icon: '📜' },
} as const;
export type CourtRequestKind = keyof typeof COURT_REQUEST_KINDS;

export interface CourtEffect {
  /** Oro que sale (negativo) o entra (positivo) del tesoro. */
  gold?: number;
  /** Cambio de lealtad del personaje. */
  loyalty?: number;
  /** Cambio de contento en una provincia (o en la capital). */
  contentment?: number;
  province?: number | null;
  /** Personas que dejan la corte (huyen, mueren o las destituyen). */
  removes?: string[];
}

/** Algo que sale de una conversación o de una audiencia y que decide el Máster. */
export interface CourtRequest {
  id: number;
  country: number;
  person: string;
  who: string;
  kind: CourtRequestKind;
  /** Lo que pide o lo que pasa, contado en una frase. */
  text: string;
  /** Lo que propone el juego si se aprueba (el Máster lo puede cambiar). */
  effect: CourtEffect;
  /** Lo que pasa si se rechaza. */
  onReject: CourtEffect;
  status: 'pending' | 'approved' | 'rejected';
  year: number;
  source: 'conversacion' | 'audiencia' | 'conspiracion' | 'plan';
  /** Plan que se ejecuta si el Máster lo aprueba. */
  plan?: import('./courtLife').PlanSpec;
  /** Oferta del rey de la que sale. */
  offer?: number;
  /** Lo que hará el plan, contado. */
  effects?: string[];
  /** Lo que el Máster le dice al rey en la carta. */
  note?: string;
}

export const PETITION_TRADES = [
  'panadero', 'molinera', 'herrero', 'viuda de un soldado', 'pastor', 'mercader de paños', 'tejedora', 'pescador', 'carbonero',
  'maestro albañil', 'boticaria', 'cantero', 'labrador', 'monje mendicante', 'ciego que pide limosna', 'alcalde de un pueblo', 'inventor', 'juglar',
] as const;

/** Un súbdito que espera audiencia en el salón del trono. */
export interface Petition {
  id: number;
  country: number;
  name: string;
  trade: string;
  province: number | null;
  place: string;
  /** Lo que viene a pedir, en sus palabras. */
  text: string;
  /** Oro que cuesta concederlo y contento que da en su tierra. */
  ask: { gold: number; contentment: number };
  avatar: AvatarData;
  status: 'esperando' | 'concedida' | 'negada' | 'se_marcho';
  year: number;
}

/** Una carta con sello y lacre que recibe el rey. */
export interface CourtLetter {
  id: number;
  country: number;
  from: string;
  title: string;
  text: string;
  /** Color del lacre. */
  wax: string;
  year: number;
  at: number;
  read: boolean;
}

export interface TalkView {
  people: CourtPerson[];
  petitions: Petition[];
  letters: CourtLetter[];
  /** Lo que el rey tiene pendiente de que decida el Máster. */
  requests: CourtRequest[];
  /** La IA local está encendida (si no, responden frases preparadas). */
  ai: boolean;
  year: number;
  /** Planes y dilemas que esperan respuesta del rey. */
  pendingLife?: number;
}

export interface TalkThread {
  person: CourtPerson;
  messages: TalkMsg[];
  /** Esperando respuesta (la IA piensa o el Máster tiene que contestar). */
  waiting: boolean;
}

export interface Plot {
  id: number;
  country: number;
  leader: string;
  leaderName: string;
  /** Qué traman. */
  aim: 'robar' | 'deponer' | 'vender_secretos' | 'envenenar';
  text: string;
  /** 0..100: cuanto más alto, más cerca de dar el golpe. */
  strength: number;
  /** El maestro espía lo sabe (y se lo puede contar al rey). */
  known: boolean;
  status: 'tramando' | 'descubierta' | 'hecha' | 'abortada';
  year: number;
}

export interface TalkMasterThread {
  country: number;
  countryName: string;
  key: string;
  name: string;
  title: string;
  count: number;
  last: TalkMsg | null;
  possessed: boolean;
  waiting: boolean;
}

export interface TalkMaster {
  threads: TalkMasterThread[];
  requests: CourtRequest[];
  plots: Plot[];
  petitions: Petition[];
  /** Cortesanos creados por el Máster, por reino. */
  custom: Record<number, CourtPerson[]>;
}

export const PLOT_AIMS: Record<Plot['aim'], string> = {
  robar: 'vaciar el tesoro y huir',
  deponer: 'apartar al rey y poner a otro en el trono',
  vender_secretos: 'vender los secretos del reino a un rey extranjero',
  envenenar: 'envenenar a un rival de la corte',
};
