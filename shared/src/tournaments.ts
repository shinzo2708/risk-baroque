// Torneos de justas: un rey los convoca desde Diplomacia, invita a otros
// reinos, cada uno manda a su campeón (un general o uno inventado) y al pasar
// el año se justa por rondas. Premios: bolsa, prestigio y relación. Riesgo:
// heridas y, rara vez, la muerte del campeón.

export const TOURNAMENT_COST = 250;
export const TOURNAMENT_PURSE = 200;
export const TOURNAMENT_MAX_GUESTS = 7;
export const TOURNAMENT_PRESTIGE = 20;
/** Probabilidad, en cada lance perdido, de que el campeón muera o quede herido. */
export const JOUST_DEATH = 0.04;
export const JOUST_INJURY = 0.15;

export type ChampionKind = 'general' | 'rey' | 'campeon';

export interface JoustChampion {
  country: number;
  name: string;
  kind: ChampionKind;
  /** Rasgo que se ve ("Jinete", "Agresivo", "la Lanza de Hierro"…). */
  trait: string;
  /** Destreza en la liza, de 1 a 10. */
  skill: number;
  /** Ejército del general (si es un general). */
  army?: number;
}

/** Lo que elige quien manda campeón: un general de sus ejércitos, el rey (solo el anfitrión) o uno inventado. */
export type ChampionChoice = { army: number } | { king: true } | { generated: true };

export interface Joust {
  round: number;
  a: number;
  b: number;
  winner: number;
  text: string;
  /** País cuyo campeón cae herido o muerto en este lance. */
  hurt?: { country: number; dead: boolean };
}

export type TournamentStatus = 'convocado' | 'celebrado' | 'cancelado';

export interface Tournament {
  id: number;
  year: number;
  host: number;
  title: string;
  invited: number[];
  accepted: number[];
  declined: number[];
  champions: JoustChampion[];
  status: TournamentStatus;
  jousts: Joust[];
  winner: number | null;
  /** Crónica (IA o plantilla) para la Gaceta. */
  chronicle: string;
  chronicleBy?: 'ia' | 'plantilla';
  created: number;
}

/** Lo que un rey puede elegir como campeón (para el formulario). */
export interface ChampionOption {
  choice: ChampionChoice;
  label: string;
  skill: number;
}

/** Destreza de un general según su rasgo. */
export const GENERAL_JOUST: Record<string, number> = { jinete: 8, agresivo: 7, carismatico: 6, prudente: 6, artillero: 5, intendente: 4, novato: 3 };

export const ROUND_NAMES = ['Primera ronda', 'Cuartos', 'Semifinal', 'Final'];
export function roundName(round: number, rounds: number): string {
  const fromEnd = rounds - round;
  if (fromEnd === 0) return 'Final';
  if (fromEnd === 1) return 'Semifinal';
  if (fromEnd === 2) return 'Cuartos';
  return `Ronda ${round}`;
}
