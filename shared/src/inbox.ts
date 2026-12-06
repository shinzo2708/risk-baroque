// Lo urgente de la Mesa del Máster: todo lo que espera su decisión (la corte,
// los dioses y las acciones por revisar), ordenado por urgencia y con una
// recomendación (de la IA si está encendida, si no de las reglas).

export type InboxKind = 'corte' | 'dios' | 'accion';

export interface InboxAdvice {
  verdict: 'aprobar' | 'rechazar' | 'revisar';
  why: string;
  by: 'IA' | 'reglas';
}

export interface InboxItem {
  /** «corte:12», «dios:4», «accion:7». */
  key: string;
  kind: InboxKind;
  id: number;
  country: number | null;
  countryName: string;
  icon: string;
  title: string;
  text: string;
  /** Lo que pasa si se aprueba. */
  effects: string[];
  /** 0..100. */
  urgency: number;
  /** Por qué corre prisa, en pocas palabras. */
  urgencyWhy: string;
  advice: InboxAdvice;
  /** La IA está pensando su recomendación. */
  thinking?: boolean;
}

export const URGENCY_LEVELS = [
  { min: 75, name: 'Urgente', icon: '🔥' },
  { min: 50, name: 'Importante', icon: '⚠' },
  { min: 0, name: 'Cuando podáis', icon: '🕯' },
] as const;

export function urgencyLevel(n: number) {
  return URGENCY_LEVELS.find((l) => n >= l.min) ?? URGENCY_LEVELS[2];
}
