// Corte y roleplay: consejo real, intrigas, fiestas, maravillas, órdenes de
// caballería, prestigio, apodos, crónica y la plaza pública.
import type { AvatarData } from './ruler';

export const COUNCIL_ROLES = [
  { id: 'chancellor', name: 'Canciller', bonus: 'Mejores relaciones: +2 al año con cada reino con el que tengas pacto' },
  { id: 'marshal', name: 'Mariscal', bonus: '+5 de moral a tus ejércitos cada año y +10 % de reclutas' },
  { id: 'treasurer', name: 'Tesorero', bonus: '+1 % de oro por cada punto de habilidad' },
  { id: 'bishop', name: 'Obispo', bonus: '+2 de contento en provincias de tu religión' },
  { id: 'spymaster', name: 'Maestro espía', bonus: 'Más éxito en las intrigas y más difícil que te descubran' },
] as const;
export type CouncilRole = (typeof COUNCIL_ROLES)[number]['id'];

export const COURTIER_TRAITS = [
  { id: 'leal', name: 'Leal' },
  { id: 'ambicioso', name: 'Ambicioso' },
  { id: 'codicioso', name: 'Codicioso' },
  { id: 'piadoso', name: 'Piadoso' },
  { id: 'astuto', name: 'Astuto' },
  { id: 'honrado', name: 'Honrado' },
  { id: 'cobarde', name: 'Cobarde' },
  { id: 'valiente', name: 'Valiente' },
  { id: 'chismoso', name: 'Chismoso' },
  { id: 'erudito', name: 'Erudito' },
] as const;
export type CourtierTrait = (typeof COURTIER_TRAITS)[number]['id'];

export const AMBITIONS = [
  'casar a su hija con un príncipe',
  'conseguir un ducado para su familia',
  'ser recordado en las crónicas',
  'amasar una fortuna',
  'ver arder a los herejes',
  'que su rival caiga en desgracia',
  'mandar un ejército',
  'fundar una universidad',
  'llegar a ser regente',
  'vengar a su padre',
];

export interface Councillor {
  id: number;
  role: CouncilRole;
  name: string;
  age: number;
  /** Habilidad 1..10. */
  skill: number;
  /** Lealtad 0..100. Por debajo de 25 puede traicionar. */
  loyalty: number;
  traits: CourtierTrait[];
  ambition: string;
  avatar: AvatarData;
  /** Consejero con el que está enemistado (id), si lo hay. */
  feud: number | null;
}

// --- Intriga ---

export const INTRIGUES = [
  { id: 'spy', name: 'Espiar', cost: 80, desc: 'Informe secreto de sus ejércitos, su oro, sus pactos y la lealtad de su consejo', base: 0.75, discover: 0.15 },
  { id: 'bribe', name: 'Sobornar a un consejero', cost: 200, desc: 'Baja la lealtad de uno de sus consejeros', base: 0.55, discover: 0.3 },
  { id: 'sabotage_port', name: 'Sabotear un puerto', cost: 150, desc: 'Su mejor puerto pierde un nivel', base: 0.5, discover: 0.35 },
  { id: 'sabotage_granary', name: 'Quemar graneros', cost: 150, desc: 'Hambre: −3 % de población y −6 de contento en una provincia', base: 0.55, discover: 0.35 },
  { id: 'incite', name: 'Incitar una revuelta', cost: 200, desc: '−20 de contento en su provincia más descontenta', base: 0.5, discover: 0.4 },
  { id: 'assassinate_councillor', name: 'Asesinar a un consejero', cost: 300, desc: 'Muere uno de sus consejeros', base: 0.35, discover: 0.5 },
  { id: 'assassinate_heir', name: 'Asesinar a un heredero', cost: 450, desc: 'Muere su heredero mayor', base: 0.25, discover: 0.6 },
  { id: 'assassinate_king', name: 'Atentar contra el rey', cost: 700, desc: 'El rey muere (si sale bien)', base: 0.12, discover: 0.75 },
] as const;
export type IntrigueKind = (typeof INTRIGUES)[number]['id'];

export interface IntrigueOrder {
  kind: IntrigueKind;
  target: number; // país
}

// --- Fiestas de la corte ---

export const SOCIAL_EVENTS = [
  { id: 'tournament', name: 'Torneo de justas', cost: 250, desc: 'Los reinos invitados mandan a su campeón; el ganador gana prestigio' },
  { id: 'banquet', name: 'Banquete', cost: 120, desc: 'Brindis, discursos y algún escándalo; mejora la relación con los invitados' },
  { id: 'hunt', name: 'Cacería real', cost: 100, desc: 'Una jornada de caza con los invitados; a veces hay accidentes' },
] as const;
export type SocialKind = (typeof SOCIAL_EVENTS)[number]['id'];

// --- Maravillas y palacio ---

export const WONDERS = [
  { id: 'cathedral', name: 'Catedral', cost: 1500, years: 4, prestige: 30, desc: '+4 de contento en todo el reino' },
  { id: 'university', name: 'Universidad', cost: 1200, years: 3, prestige: 25, desc: '+1 de desarrollo en la capital cada 3 años' },
  { id: 'palace', name: 'Gran palacio', cost: 1000, years: 3, prestige: 25, desc: 'Las audiencias y fiestas dan más relación y prestigio' },
  { id: 'library', name: 'Biblioteca real', cost: 700, years: 2, prestige: 15, desc: 'El consejo gana +1 de habilidad' },
  { id: 'arsenal', name: 'Arsenal', cost: 900, years: 2, prestige: 15, desc: 'Reclutar cuesta un 15 % menos' },
  { id: 'lighthouse', name: 'Gran faro', cost: 800, years: 2, prestige: 15, desc: 'Tus flotas no sufren tormentas cerca de tus costas' },
] as const;
export type WonderId = (typeof WONDERS)[number]['id'];

export const PALACE_STYLES = [
  { id: 'barroco', name: 'Barroco', wall: '#7a1f2b', floor: '#c9b27c', trim: '#e0b040' },
  { id: 'gotico', name: 'Gótico', wall: '#37474f', floor: '#9e9e9e', trim: '#b0bec5' },
  { id: 'mudejar', name: 'Mudéjar', wall: '#2e7d32', floor: '#f4a261', trim: '#f2c14e' },
  { id: 'imperial', name: 'Imperial', wall: '#1d4e89', floor: '#efe4c8', trim: '#e0b040' },
  { id: 'nordico', name: 'Nórdico', wall: '#5d4037', floor: '#8d6e63', trim: '#d7ccc8' },
] as const;
export type PalaceStyle = (typeof PALACE_STYLES)[number]['id'];

export interface ChivalricOrder {
  name: string;
  motto: string;
  color: string;
  /** Miembros: nombres y de dónde son (consejero o rey de otro reino). */
  knights: { name: string; from: string }[];
}

/** Todo lo de la corte de un reino (va dentro del país). */
export interface Court {
  council: Councillor[];
  prestige: number;
  /** Apodo ganado por sus hechos ("el Grande", "el Cruel"…). */
  nickname: string | null;
  /** Contadores de hechos para los apodos. */
  deeds: Record<string, number>;
  wonders: { id: WonderId; progress: number; done: boolean }[];
  palace: PalaceStyle;
  order: ChivalricOrder | null;
}

export function emptyCourt(): Court {
  return { council: [], prestige: 0, nickname: null, deeds: {}, wonders: [], palace: 'barroco', order: null };
}

/** Apodo según lo que ha hecho el rey (el hecho más destacado). */
export function nicknameFor(deeds: Record<string, number>, prestige: number): string | null {
  const d = (k: string) => deeds[k] ?? 0;
  const options: [number, string][] = [
    [d('battlesWon') * 2 + d('conquests') * 3, d('conquests') >= 8 ? 'el Conquistador' : 'el Batallador'],
    [d('cruelty') * 4, 'el Cruel'],
    [d('festivals') * 3 + d('banquets') * 2, 'el Magnífico'],
    [d('piety') * 3, 'el Piadoso'],
    [d('wonders') * 6 + d('works') * 2, 'el Constructor'],
    [d('loyalty') * 3, 'el Fiel'],
    [d('betrayals') * 4, 'el Pérfido'],
    [d('mercy') * 3, 'el Justo'],
    [d('defeats') * 3, 'el Desdichado'],
    [d('intrigues') * 3, 'el Astuto'],
  ];
  if (prestige >= 200) return 'el Grande';
  const [score, name] = options.sort((a, b) => b[0] - a[0])[0];
  return score >= 9 ? name : null;
}

// --- Plaza pública y crónica ---

export interface SquareMessage {
  id: number;
  country: number;
  /** Lo firma así: "Rey Alfonso el Grande, de Castelmar". */
  signature: string;
  flag: string;
  kind: 'speech' | 'proclamation' | 'challenge';
  text: string;
  at: number;
}

export interface ChronicleEntry {
  year: number;
  kind: 'auto' | 'diary';
  text: string;
}

/** El consejero religioso se llama según la fe del reino (obispo, druida, cadí…). */
const FAITH_COUNSELLOR: Record<string, string> = {
  catolica: 'Obispo',
  ortodoxa: 'Metropolita',
  reformada: 'Pastor mayor',
  islamica: 'Cadí',
  pagana: 'Druida',
};
export function councilRoleName(role: CouncilRole, religion?: string): string {
  if (role === 'bishop' && religion && FAITH_COUNSELLOR[religion]) return FAITH_COUNSELLOR[religion];
  return COUNCIL_ROLES.find((r) => r.id === role)?.name ?? role;
}
