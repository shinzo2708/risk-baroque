// Diplomacia entre reinos: pactos, tributos, bodas reales, festivales,
// relaciones, chat privado y el rey que viaja por el mapa.

export const TREATY_KINDS = {
  alliance: { name: 'Alianza militar', desc: 'Os defendéis juntos y no podéis atacaros. Si atacan a uno, el otro debe acudir o será un traidor.' },
  defensive: { name: 'Pacto defensivo', desc: 'Solo defensa: si atacan a uno, el otro debe acudir (o será un traidor). Sí podéis atacar a otros por vuestra cuenta.' },
  nonaggression: { name: 'No agresión', desc: 'Ninguno puede entrar con ejércitos en tierras del otro.' },
  peace: { name: 'Paz', desc: 'Fin de la guerra: no podéis atacaros durante 5 años.' },
  tribute: { name: 'Tributo', desc: 'Uno paga oro al otro cada año.' },
  marriage: { name: 'Boda real', desc: 'Un heredero de cada casa se casa: une a las familias y da derechos de herencia.' },
  trade: { name: 'Ruta comercial', desc: 'Comercio entre los dos reinos: barcos entre vuestros puertos y caravanas por los caminos que unen vuestras capitales. Oro para los dos cada año, salvo que el enemigo asalte la ruta.' },
} as const;
export type TreatyKind = keyof typeof TREATY_KINDS;

export interface Treaty {
  id: number;
  kind: TreatyKind;
  a: number; // país que lo propuso
  b: number; // país que aceptó
  since: number; // año
  /** Tributo: oro al año que paga `a` a `b`. Paz: año en que acaba. */
  gold?: number;
  until?: number;
  /** Boda: nombres de los contrayentes. */
  spouses?: [string, string];
}

export interface Proposal {
  id: number;
  kind: TreatyKind;
  from: number;
  to: number;
  year: number;
  gold?: number;
  /** Boda: índice del heredero de cada casa. */
  heirFrom?: number;
  heirTo?: number;
  /** Paz propuesta con la mediación de su fe: rechazarla cuesta favor. */
  mediated?: boolean;
}

export interface ChatMessage {
  id: number;
  from: number; // país
  to: number; // país
  text: string;
  at: number; // epoch ms
}

/** Relación entre dos reinos, de −100 (odio) a 100 (amistad). Clave: "menor-mayor". */
export function relationKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

export const FESTIVAL_COST = 200;
export const MAX_FESTIVAL_GUESTS = 6;

/** El rey en el mapa: dónde está y si viaja o está preso. */
export interface KingState {
  location: number; // provincia
  travelTo: number | null;
  captiveOf: number | null; // país que lo tiene preso
}

/** Probabilidad de que el rey muera este año según su edad. */
export function deathChance(age: number): number {
  if (age < 45) return 0.004;
  return Math.min(0.5, 0.004 + (age - 45) * 0.012);
}
