// Épocas: cada 10 años (al llegar a 1610, 1620…) se cierra una «Edad» con
// nombre, una crónica larga y el resumen de la década, y el Máster elige un
// cambio del mundo entre 2-3 propuestas. Sale en la Gaceta y en Discord.

export type EpochChangeKind = 'imprenta' | 'artilleria' | 'cisma' | 'peste' | 'comercio' | 'glaciacion' | 'navegacion';

export interface EpochChangeDef {
  kind: EpochChangeKind;
  icon: string;
  title: string;
  /** Lo que pasa en el mundo (se aplica una vez, al elegirlo). */
  effect: string;
}

export const EPOCH_CHANGES: Record<EpochChangeKind, EpochChangeDef> = {
  imprenta: { kind: 'imprenta', icon: '📚', title: 'La imprenta llega a las cortes', effect: '+1 de desarrollo y +3 de contento en la capital de cada reino.' },
  artilleria: { kind: 'artilleria', icon: '💣', title: 'Los cañones de bronce', effect: 'Cada reino recibe 100 de artillería en su ejército más grande (o 90 de oro si no tiene ejércitos).' },
  cisma: { kind: 'cisma', icon: '⛪', title: 'Cisma en la fe mayoritaria', effect: '−6 de contento en todas las provincias de la religión con más fieles: predicadores y quemas de libros.' },
  peste: { kind: 'peste', icon: '☠', title: 'La gran peste', effect: '−5 % de población y −3 de contento en todas las provincias.' },
  comercio: { kind: 'comercio', icon: '⚖', title: 'Edad de oro del comercio', effect: 'Cada reino gana un 15 % de su tesoro (al menos 100 de oro).' },
  glaciacion: { kind: 'glaciacion', icon: '❄', title: 'Los inviernos largos', effect: '−4 de contento en todas las provincias y −3 % de población en las más pobladas.' },
  navegacion: { kind: 'navegacion', icon: '🧭', title: 'Nuevas cartas de navegar', effect: '+5 de contento en las provincias con puerto y +50 de oro a cada reino con algún puerto.' },
};

export interface EpochProposal {
  kind: EpochChangeKind;
  /** Texto de ambiente (IA o plantilla) para el anuncio. */
  text: string;
}

export interface Epoch {
  id: number;
  /** Primer y último año de la época. */
  from: number;
  to: number;
  name: string;
  chronicle: string;
  chronicleBy: 'ia' | 'plantilla';
  /** Resumen de la década en líneas cortas. */
  summary: string[];
  proposals: EpochProposal[];
  chosen: EpochChangeKind | null;
  status: 'pendiente' | 'aplicada';
  created: number;
}

/** El año que abre una época nueva (1610, 1620…). */
export const isEpochYear = (year: number) => year % 10 === 0;
