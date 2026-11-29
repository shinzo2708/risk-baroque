// Plantillas y emblemas para que cada rey diseñe su bandera 24×16.
import { FLAG_H, FLAG_LEN, FLAG_W } from './world';

export const FLAG_TEMPLATES = [
  { id: 'plain', name: 'Liso' },
  { id: 'h2', name: 'Dos franjas' },
  { id: 'h3', name: 'Tres franjas' },
  { id: 'v3', name: 'Tres bandas' },
  { id: 'quarters', name: 'Cuartelado' },
  { id: 'cross', name: 'Cruz' },
  { id: 'nordic', name: 'Cruz nórdica' },
  { id: 'saltire', name: 'Aspa' },
  { id: 'border', name: 'Bordura' },
  { id: 'diagonal', name: 'Tajado' },
  { id: 'chevron', name: 'Cuña' },
] as const;
export type FlagTemplate = (typeof FLAG_TEMPLATES)[number]['id'];

/** Emblemas de 8×8 ('#' = píxel del emblema). */
const EMBLEM_ART: Record<string, string[]> = {
  lion: [
    '.##.....',
    '####....',
    '.###.##.',
    '..#####.',
    '..######',
    '..##.##.',
    '.##..##.',
    '.#....#.',
  ],
  eagle: [
    '...##...',
    '#..##..#',
    '##.##.##',
    '########',
    '.######.',
    '...##...',
    '..#..#..',
    '.#....#.',
  ],
  cross: [
    '...##...',
    '...##...',
    '########',
    '########',
    '...##...',
    '...##...',
    '...##...',
    '...##...',
  ],
  tower: [
    '#.#..#.#',
    '########',
    '.######.',
    '.##..##.',
    '.######.',
    '.###.##.',
    '.##...#.',
    '########',
  ],
  crown: [
    '........',
    '#..##..#',
    '#..##..#',
    '##.##.##',
    '########',
    '########',
    '#.#.#.##',
    '########',
  ],
  star: [
    '...##...',
    '...##...',
    '########',
    '.######.',
    '..####..',
    '.##..##.',
    '.#....#.',
    '........',
  ],
  fleur: [
    '...##...',
    '..####..',
    '#..##..#',
    '##.##.##',
    '.######.',
    '...##...',
    '..####..',
    '...##...',
  ],
  sword: [
    '......##',
    '.....###',
    '....###.',
    '#..###..',
    '.####...',
    '..##....',
    '.#.#....',
    '#.......',
  ],
  moon: [
    '..####..',
    '.##.....',
    '##......',
    '##......',
    '##......',
    '##......',
    '.##.....',
    '..####..',
  ],
};

export const FLAG_EMBLEMS = [
  { id: 'none', name: 'Sin emblema' },
  { id: 'lion', name: 'León' },
  { id: 'eagle', name: 'Águila' },
  { id: 'cross', name: 'Cruz' },
  { id: 'tower', name: 'Torre' },
  { id: 'crown', name: 'Corona' },
  { id: 'star', name: 'Estrella' },
  { id: 'fleur', name: 'Flor de lis' },
  { id: 'sword', name: 'Espada' },
  { id: 'moon', name: 'Luna' },
];

export interface FlagDesign {
  template: FlagTemplate;
  /** Índices de FLAG_PALETTE: fondo, segundo color, tercer color. */
  colors: [number, number, number];
  emblem: string;
  emblemColor: number;
}

/** Genera la bandera (384 caracteres hex) a partir de una plantilla, colores y emblema. */
export function makeFlag(d: FlagDesign): string {
  const [a, b, c] = d.colors;
  const px = new Array<number>(FLAG_LEN).fill(a);
  const set = (x: number, y: number, v: number) => {
    if (x >= 0 && y >= 0 && x < FLAG_W && y < FLAG_H) px[y * FLAG_W + x] = v;
  };
  for (let y = 0; y < FLAG_H; y++) {
    for (let x = 0; x < FLAG_W; x++) {
      let v = a;
      switch (d.template) {
        case 'h2': v = y < FLAG_H / 2 ? a : b; break;
        case 'h3': v = y < 5 ? a : y < 11 ? b : c; break;
        case 'v3': v = x < 8 ? a : x < 16 ? b : c; break;
        case 'quarters': v = (x < 12) === (y < 8) ? a : b; break;
        case 'cross': v = (x >= 10 && x < 14) || (y >= 6 && y < 10) ? b : a; break;
        case 'nordic': v = (x >= 7 && x < 10) || (y >= 6 && y < 9) ? b : a; break;
        case 'saltire': {
          const d1 = Math.abs(x * (FLAG_H / FLAG_W) - y), d2 = Math.abs((FLAG_W - 1 - x) * (FLAG_H / FLAG_W) - y);
          v = d1 < 1.3 || d2 < 1.3 ? b : a;
          break;
        }
        case 'border': v = x < 2 || y < 2 || x >= FLAG_W - 2 || y >= FLAG_H - 2 ? b : a; break;
        case 'diagonal': v = x * (FLAG_H / FLAG_W) + y < FLAG_H ? a : b; break;
        case 'chevron': v = x < 10 - Math.abs(y - 7.5) * 1.2 ? b : y < 8 ? a : c; break;
      }
      px[y * FLAG_W + x] = v;
    }
  }
  const art = EMBLEM_ART[d.emblem];
  if (art) {
    const ox = d.template === 'nordic' ? 1 : d.template === 'chevron' ? 1 : 8;
    const oy = 4;
    art.forEach((row, y) => [...row].forEach((ch, x) => ch === '#' && set(ox + x, oy + y, d.emblemColor)));
  }
  return px.map((v) => v.toString(16)).join('');
}

/** Bandera por defecto de un país nuevo según su número. */
export function defaultFlag(seed: number): string {
  const tpl = FLAG_TEMPLATES[seed % FLAG_TEMPLATES.length].id;
  const pairs: [number, number, number][] = [[2, 4, 1], [6, 1, 4], [8, 1, 2], [3, 5, 0], [12, 4, 1], [0, 5, 2]];
  const colors = pairs[seed % pairs.length];
  return makeFlag({ template: tpl, colors, emblem: 'none', emblemColor: 4 });
}
