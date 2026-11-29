// Bienes: cada provincia produce uno según su terreno (trigo, vino, hierro…).
// Cada bien distinto que un reino tiene le da oro al año; los que consigue por
// rutas comerciales con otros reinos, algo menos. Así el comercio importa.
import { isWater, MAP_CELLS, MAP_W, Terrain } from './world';

export const GOODS = {
  trigo: { name: 'Trigo', icon: '🌾', value: 1, color: '#e3c766' },
  vino: { name: 'Vino', icon: '🍷', value: 1.5, color: '#8a2a4a' },
  hierro: { name: 'Hierro', icon: '⚒', value: 1.5, color: '#6d6a72' },
  madera: { name: 'Madera', icon: '🪵', value: 1, color: '#7a5634' },
  lana: { name: 'Lana', icon: '🐑', value: 1, color: '#efe8d6' },
  pescado: { name: 'Pescado', icon: '🐟', value: 1, color: '#4f7fa8' },
  sal: { name: 'Sal', icon: '🧂', value: 1.2, color: '#f4f1ea' },
  caballos: { name: 'Caballos', icon: '🐎', value: 1.5, color: '#8a5a3a' },
  piedra: { name: 'Piedra', icon: '🪨', value: 0.8, color: '#b9b2a2' },
  pieles: { name: 'Pieles', icon: '🦊', value: 1.2, color: '#b0583a' },
  oro: { name: 'Oro', icon: '🪙', value: 2, color: '#c9921e' },
} as const;
export type GoodId = keyof typeof GOODS;

/** Oro al año por cada bien distinto propio, y por los que llegan por comercio. */
export const GOOD_GOLD_OWN = 10;
export const GOOD_GOLD_TRADED = 6;

function h(i: number, salt: number): number {
  let x = Math.imul(i ^ (0x9e3779b9 + salt * 0x632be5ab), 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** Bien de cada provincia según su terreno dominante (y si da al mar). */
export function provinceGoods(terrain: Uint8Array, provinceMap: Uint16Array): Map<number, GoodId> {
  const counts = new Map<number, Map<number, number>>();
  const coastal = new Set<number>();
  for (let i = 0; i < MAP_CELLS; i++) {
    const p = provinceMap[i];
    if (!p || isWater(terrain[i])) continue;
    if (!counts.has(p)) counts.set(p, new Map());
    const m = counts.get(p)!;
    m.set(terrain[i], (m.get(terrain[i]) ?? 0) + 1);
    const x = i % MAP_W;
    for (const n of [x > 0 ? i - 1 : -1, x < MAP_W - 1 ? i + 1 : -1, i - MAP_W, i + MAP_W]) {
      if (n >= 0 && n < MAP_CELLS && isWater(terrain[n]) && terrain[n] !== Terrain.River) coastal.add(p);
    }
  }
  const out = new Map<number, GoodId>();
  for (const [p, m] of counts) {
    const t = [...m].sort((a, b) => b[1] - a[1])[0][0];
    const r = h(p, 77);
    let g: GoodId;
    switch (t) {
      case Terrain.Forest: g = r < 0.7 ? 'madera' : 'pieles'; break;
      case Terrain.Hill: g = r < 0.5 ? 'vino' : r < 0.9 ? 'lana' : 'piedra'; break;
      case Terrain.WoodedHills: g = r < 0.5 ? 'madera' : 'lana'; break;
      case Terrain.Mountain: g = r < 0.6 ? 'hierro' : r < 0.85 ? 'piedra' : 'oro'; break;
      case Terrain.Desert: g = r < 0.6 ? 'sal' : 'caballos'; break;
      case Terrain.Marsh: g = r < 0.5 ? 'sal' : 'pescado'; break;
      case Terrain.Snow: g = 'pieles'; break;
      case Terrain.River: g = 'trigo'; break;
      default: g = r < 0.6 ? 'trigo' : r < 0.8 ? 'caballos' : 'vino';
    }
    if (coastal.has(p) && h(p, 78) < 0.3) g = 'pescado';
    out.set(p, g);
  }
  return out;
}

/** Bienes de un reino: los propios y los que le llegan por sus rutas comerciales. */
export function kingdomGoods(
  countryId: number,
  provinces: Iterable<{ id: number; countryId: number | null }>,
  goods: Map<number, GoodId>,
  tradePartners: number[],
): { own: GoodId[]; traded: GoodId[]; gold: number } {
  const byCountry = new Map<number, Set<GoodId>>();
  for (const p of provinces) {
    if (p.countryId === null) continue;
    const g = goods.get(p.id);
    if (!g) continue;
    if (!byCountry.has(p.countryId)) byCountry.set(p.countryId, new Set());
    byCountry.get(p.countryId)!.add(g);
  }
  const own = [...(byCountry.get(countryId) ?? [])];
  const traded = new Set<GoodId>();
  for (const t of tradePartners) for (const g of byCountry.get(t) ?? []) if (!own.includes(g)) traded.add(g);
  const gold = own.reduce((s, g) => s + GOODS[g].value * GOOD_GOLD_OWN, 0) + [...traded].reduce((s, g) => s + GOODS[g].value * GOOD_GOLD_TRADED, 0);
  return { own, traded: [...traded], gold: Math.round(gold) };
}
