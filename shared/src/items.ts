// Inventario de los reyes: reliquias con bonos, joyas para regalar, mapas y
// cartas secretas que se usan una vez, y armas legendarias para los generales.
export type ItemKind = 'reliquia' | 'joya' | 'mapa' | 'carta' | 'arma';

export interface ItemDef {
  id: string;
  kind: ItemKind;
  name: string;
  desc: string;
  /** Precio con el mercader (y valor para el reparto inicial). */
  price: number;
  /** Colores del icono en pixel art. */
  color: string;
  /** Reliquias (mientras estén en el inventario). */
  goldPct?: number;
  happiness?: number;
  morale?: number;
  /** Armas: multiplicadores del ejército que las lleva. */
  attack?: number;
  defense?: number;
  /** Joyas: relación que da regalarla. */
  favor?: number;
  /** Mapas y cartas: qué hacen al usarlos. */
  use?: 'explore' | 'spy-all' | 'spy-one' | 'free-hidden';
}

export const ITEM_KIND_NAMES: Record<ItemKind, string> = {
  reliquia: 'Reliquia',
  joya: 'Joya',
  mapa: 'Mapa',
  carta: 'Carta secreta',
  arma: 'Arma legendaria',
};

export const ITEMS: ItemDef[] = [
  { id: 'santo-grial', kind: 'reliquia', name: 'Cáliz de los Mártires', desc: 'Los peregrinos acuden a verlo: +3 de contento al año en todo el reino.', price: 420, color: '#c9921e', happiness: 3 },
  { id: 'manto-rey', kind: 'reliquia', name: 'Manto del Rey Santo', desc: 'Los soldados juran ante él: +5 de moral al año a todos tus ejércitos.', price: 380, color: '#8a1f2b', morale: 5 },
  { id: 'libro-cuentas', kind: 'reliquia', name: 'Libro de Cuentas de los Fugger', desc: 'Sus secretos contables dan +8 % de oro al año.', price: 450, color: '#5a3e26', goldPct: 0.08 },
  { id: 'astrolabio', kind: 'reliquia', name: 'Astrolabio de Al-Zarqali', desc: 'Guía a los mercaderes: +5 % de oro y +1 de contento.', price: 360, color: '#b08a58', goldPct: 0.05, happiness: 1 },
  { id: 'reliquia-hueso', kind: 'reliquia', name: 'Hueso de San Jorge', desc: 'Protege a la Corona: +2 de contento y +3 de moral al año.', price: 340, color: '#efe4c8', happiness: 2, morale: 3 },
  { id: 'corona-hierro', kind: 'reliquia', name: 'Corona de Hierro', desc: 'Símbolo de legitimidad: +4 de contento al año.', price: 480, color: '#6d6a72', happiness: 4 },
  { id: 'esmeralda', kind: 'joya', name: 'Esmeralda de Muzo', desc: 'Regalo digno de un rey: +30 de relación con quien la reciba. Se vende por la mitad.', price: 260, color: '#3f9a5a', favor: 30 },
  { id: 'perla', kind: 'joya', name: 'La Peregrina', desc: 'La perla más famosa del orbe: +40 de relación con quien la reciba.', price: 340, color: '#f4f1ea', favor: 40 },
  { id: 'rubi', kind: 'joya', name: 'Rubí del Príncipe Negro', desc: 'Sella alianzas: +35 de relación con quien lo reciba.', price: 300, color: '#c8102e', favor: 35 },
  { id: 'tapiz', kind: 'joya', name: 'Tapiz de Flandes', desc: 'Un regalo elegante: +20 de relación.', price: 180, color: '#3f6fa0', favor: 20 },
  { id: 'caballo-blanco', kind: 'joya', name: 'Corcel andaluz', desc: 'Un caballo de rey: +25 de relación con quien lo reciba.', price: 220, color: '#e8e2d6', favor: 25 },
  { id: 'carta-mares', kind: 'mapa', name: 'Portulano de los Mares', desc: 'Al usarlo, tu flota conoce todas las zonas del mar.', price: 240, color: '#4f7fa8', use: 'explore' },
  { id: 'mapa-pasos', kind: 'mapa', name: 'Mapa de los Pasos Ocultos', desc: 'Al usarlo, tus marchas ocultas no cuestan oro durante 3 años.', price: 260, color: '#8a6440', use: 'free-hidden' },
  { id: 'mapa-espias', kind: 'mapa', name: 'Red de Confidentes', desc: 'Al usarlo, ves la cifra exacta de todos los ejércitos durante 2 años.', price: 300, color: '#2a1f16', use: 'spy-all' },
  { id: 'carta-interceptada', kind: 'carta', name: 'Carta interceptada', desc: 'Al usarla contra un reino, sabes su oro, sus ejércitos y sus órdenes de este año.', price: 200, color: '#efe8d6', use: 'spy-one' },
  { id: 'carta-traidor', kind: 'carta', name: 'Carta de un traidor', desc: 'Un consejero ajeno te vende secretos: como la carta interceptada, sobre el reino que elijas.', price: 220, color: '#8a1f2b', use: 'spy-one' },
  { id: 'tizona', kind: 'arma', name: 'La Tizona', desc: 'La espada del Cid: +15 % de ataque al ejército que la lleve.', price: 400, color: '#d8dee2', attack: 1.15 },
  { id: 'colada', kind: 'arma', name: 'La Colada', desc: 'Espada de campeón: +10 % de ataque y +5 % de defensa.', price: 380, color: '#c9c9d2', attack: 1.1, defense: 1.05 },
  { id: 'durandarte', kind: 'arma', name: 'Durandarte', desc: 'Nunca se rompe: +15 % de defensa al ejército que la lleve.', price: 380, color: '#b9c4cc', defense: 1.15 },
  { id: 'lanza-longinos', kind: 'arma', name: 'Lanza del Centurión', desc: '+10 % de ataque y de defensa.', price: 460, color: '#a07a4a', attack: 1.1, defense: 1.1 },
  { id: 'arcabuz-oro', kind: 'arma', name: 'Arcabuz de oro de Toledo', desc: '+12 % de ataque.', price: 340, color: '#c9921e', attack: 1.12 },
  { id: 'estandarte', kind: 'arma', name: 'Estandarte de las Navas', desc: '+8 % de ataque y +8 % de defensa.', price: 360, color: '#3f6fa0', attack: 1.08, defense: 1.08 },
];

export function itemDef(id: string): ItemDef | undefined {
  return ITEMS.find((i) => i.id === id);
}

export interface InventoryItem {
  uid: number;
  id: string;
  /** Arma puesta a un ejército (id del ejército). */
  equippedTo?: number | null;
  /** De dónde salió: "Herencia", "Botín de Casmamont", "Mercader"... */
  from?: string;
}

/** Bonos de las reliquias de un inventario. */
export function relicBonuses(inv: InventoryItem[] | undefined): { goldPct: number; happiness: number; morale: number } {
  const out = { goldPct: 0, happiness: 0, morale: 0 };
  for (const it of inv ?? []) {
    const d = itemDef(it.id);
    if (!d || d.kind !== 'reliquia') continue;
    out.goldPct += d.goldPct ?? 0;
    out.happiness += d.happiness ?? 0;
    out.morale += d.morale ?? 0;
  }
  return out;
}
