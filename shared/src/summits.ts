// Embajadas y cumbres: un rey convoca a 2-4 reyes a una sala privada. Se
// habla, se redacta un tratado y, cuando todos lo firman, la Mesa lo convierte
// en pactos (con IA o reglas) y el Máster lo revisa antes de aplicarlo.

export type SummitStatus = 'abierta' | 'firmada' | 'aplicada' | 'rechazada' | 'cerrada';

export interface SummitMessage {
  id: number;
  summit: number;
  country: number;
  text: string;
  at: number;
}

/** Lo que la Mesa entiende que dice el tratado. */
export interface TreatyTerm {
  kind: 'alliance' | 'defensive' | 'nonaggression' | 'peace' | 'trade' | 'tribute' | 'marriage' | 'cession';
  a: number;
  b: number;
  /** Tributo: oro al año que paga a a b. */
  gold?: number;
  /** Cesión: provincia que pasa de a a b. */
  province?: number;
  /** Boda: nombres de los novios (si los da el texto). */
  note?: string;
}

export interface Summit {
  id: number;
  year: number;
  title: string;
  host: number;
  /** Reinos que han aceptado (incluye al anfitrión). */
  members: number[];
  /** Invitados que aún no han contestado. */
  invited: number[];
  secret: boolean;
  status: SummitStatus;
  /** Texto del tratado que se propone (el último que alguien escribió). */
  treaty: string;
  /** Quién lo redactó por última vez. */
  treatyBy: number | null;
  /** Reinos que han firmado ese texto. */
  signatures: number[];
  /** Lo que la Mesa propone aplicar (cuando todos firman). */
  terms: TreatyTerm[];
  /** Quién lo interpretó: «IA» o «reglas». */
  termsBy?: string;
  created: number;
}

export const SUMMIT_MAX_GUESTS = 3;

export const TERM_NAMES: Record<TreatyTerm['kind'], string> = {
  alliance: 'Alianza militar',
  defensive: 'Pacto defensivo',
  nonaggression: 'No agresión',
  peace: 'Paz',
  trade: 'Ruta comercial',
  tribute: 'Tributo',
  marriage: 'Boda real',
  cession: 'Cesión de provincia',
};
