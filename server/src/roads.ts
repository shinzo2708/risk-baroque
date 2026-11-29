// Red de caminos: se genera sola al crear o importar el mapa (y en los mundos
// que no la tenían), los reyes pueden pagar caminos nuevos, y los pactos de
// ruta comercial dan oro por tierra si las capitales están unidas por caminos.
// En guerra, un ejército enemigo sobre la ruta la corta y saquea la caravana.
import {
  EDGE_ROAD,
  edgeBetween,
  hasEdge,
  isWater,
  LAND_TRADE_GOLD,
  MAP_CELLS,
  MAP_W,
  provinceAreas,
  ROAD_BUILD_COST,
  setEdge,
  Terrain,
} from '@risk/shared';
import { WorldError, worldState } from './world.js';
import { provinceGraphNow } from './turns.js';
import { atWarWith, diplomacyState } from './diplomacy.js';

function roadCount(): number {
  const { edges } = worldState();
  let n = 0;
  for (let i = 0; i < MAP_CELLS; i++) if (edges[i] & 0b1100) n++;
  return n;
}

/** Coste de pisar una casilla al trazar un camino. */
function cellCost(t: number): number {
  if (isWater(t)) return Infinity;
  if (t === Terrain.Mountain || t === Terrain.Snow) return 6;
  if (t === Terrain.Marsh) return 4;
  if (t === Terrain.Forest || t === Terrain.WoodedHills || t === Terrain.Hill) return 2;
  if (t === Terrain.River) return 3;
  return 1;
}

/** Traza un camino de casilla a casilla (A*) entre dos casillas, por las provincias permitidas. */
function traceRoad(from: number, to: number, allowed: Set<number>): boolean {
  const { terrain, provinceMap, edges } = worldState();
  const h = (i: number) => Math.abs((i % MAP_W) - (to % MAP_W)) + Math.abs(Math.floor(i / MAP_W) - Math.floor(to / MAP_W));
  const g = new Map<number, number>([[from, 0]]);
  const prev = new Map<number, number>();
  const open: [number, number][] = [[h(from), from]];
  let found = false;
  let guard = 0;
  while (open.length && guard++ < 20000) {
    open.sort((a, b) => a[0] - b[0]);
    const [, c] = open.shift()!;
    if (c === to) {
      found = true;
      break;
    }
    const x = c % MAP_W;
    for (const n of [x > 0 ? c - 1 : -1, x < MAP_W - 1 ? c + 1 : -1, c - MAP_W, c + MAP_W]) {
      if (n < 0 || n >= MAP_CELLS || !allowed.has(provinceMap[n])) continue;
      const cost = cellCost(terrain[n]);
      if (!Number.isFinite(cost)) continue;
      // Reutilizar un camino que ya existe sale casi gratis.
      const e = edgeBetween(c, n);
      const ng = g.get(c)! + (e >= 0 && hasEdge(edges, EDGE_ROAD, e) ? 0.3 : cost);
      if (ng < (g.get(n) ?? Infinity)) {
        g.set(n, ng);
        prev.set(n, c);
        open.push([ng + h(n), n]);
      }
    }
  }
  if (!found) return false;
  for (let c = to; c !== from; c = prev.get(c)!) {
    const e = edgeBetween(prev.get(c)!, c);
    if (e >= 0) setEdge(edges, EDGE_ROAD, e, true);
  }
  return true;
}

function roadBetween(a: number, b: number): boolean {
  const areas = provinceAreas(worldState().terrain, worldState().provinceMap);
  const A = areas.get(a), B = areas.get(b);
  if (!A || !B || A.anchor < 0 || B.anchor < 0) return false;
  return traceRoad(A.anchor, B.anchor, new Set([a, b]));
}

/**
 * Red de caminos: un árbol que une todas las provincias vecinas por la vía más
 * corta (las ciudades quedan conectadas) y, además, enlaces directos entre
 * ciudades grandes vecinas y entre capitales vecinas.
 */
export function generateRoadNetwork() {
  const st = worldState();
  const areas = provinceAreas(st.terrain, st.provinceMap);
  const g = provinceGraphNow();
  const pos = (id: number) => {
    const a = areas.get(id)!;
    return [a.anchor % MAP_W, Math.floor(a.anchor / MAP_W)];
  };
  const pairs: [number, number, number][] = [];
  for (const [a, m] of g.adj) {
    if (!areas.has(a)) continue;
    for (const b of m.keys()) {
      if (b <= a || !areas.has(b)) continue;
      const [x1, y1] = pos(a), [x2, y2] = pos(b);
      pairs.push([Math.hypot(x1 - x2, y1 - y2) * (m.get(b) ? 1.3 : 1), a, b]);
    }
  }
  pairs.sort((x, y) => x[0] - y[0]);
  // Kruskal.
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    while ((parent.get(x) ?? x) !== x) x = parent.get(x)!;
    return x;
  };
  const capitals = new Set([...st.countries.values()].map((c) => c.capital).filter((x): x is number => x !== null));
  let built = 0;
  for (const [, a, b] of pairs) {
    const ra = find(a), rb = find(b);
    const big = (p: number) => (st.provinces.get(p)?.population ?? 0) >= 60_000 || capitals.has(p);
    if (ra !== rb) {
      parent.set(ra, rb);
      if (roadBetween(a, b)) built++;
    } else if (big(a) && big(b)) {
      if (roadBetween(a, b)) built++;
    }
  }
  st.save();
  return built;
}

/** Si el mundo casi no tiene caminos, se genera la red (no toca los que ya hay). */
export function ensureRoads() {
  const st = worldState();
  if (st.provinces.size < 2) return 0;
  if (roadCount() >= st.provinces.size * 4) return 0;
  const n = generateRoadNetwork();
  if (n) console.log(`[caminos] Red de caminos generada: ${n} tramos.`);
  return n;
}

/** El rey paga un camino desde una provincia suya hasta una vecina. */
export function buildRoad(userId: string, from: unknown, to: unknown) {
  const st = worldState();
  const a = typeof from === 'number' ? st.provinces.get(from) : undefined;
  const b = typeof to === 'number' ? st.provinces.get(to) : undefined;
  if (!a || !b) throw new WorldError('Esa provincia no existe.');
  const c = a.countryId !== null ? st.countries.get(a.countryId) : undefined;
  if (!c || c.ownerId !== userId) throw new WorldError('Solo puedes construir caminos desde tus provincias.');
  const g = provinceGraphNow();
  if (!g.adj.get(a.id)?.has(b.id)) throw new WorldError(`${b.name} no es vecina de ${a.name} por tierra.`);
  if (g.road.get(a.id)?.has(b.id)) throw new WorldError(`Ya hay camino entre ${a.name} y ${b.name}.`);
  if (b.countryId !== null && b.countryId !== c.id && atWarWith(c.id).includes(b.countryId)) throw new WorldError('No se construyen caminos hacia un reino con el que estás en guerra.');
  if (c.treasury < ROAD_BUILD_COST) throw new WorldError(`Un camino cuesta ${ROAD_BUILD_COST} de oro y tienes ${Math.floor(c.treasury)}.`);
  if (!roadBetween(a.id, b.id)) throw new WorldError('Los ingenieros no encuentran por dónde pasar.');
  c.treasury = Math.round((c.treasury - ROAD_BUILD_COST) * 10) / 10;
  st.save();
}

/** Ruta por caminos entre dos provincias (búsqueda en anchura solo por tramos con camino). */
export function roadPath(from: number, to: number): number[] | null {
  const g = provinceGraphNow();
  const prev = new Map<number, number>([[from, from]]);
  const q = [from];
  while (q.length) {
    const p = q.shift()!;
    if (p === to) break;
    for (const n of g.road.get(p) ?? []) if (!prev.has(n)) {
      prev.set(n, p);
      q.push(n);
    }
  }
  if (!prev.has(to)) return null;
  const path = [to];
  for (let p = to; p !== from; p = prev.get(p)!) path.unshift(prev.get(p)!);
  return path;
}

/**
 * Rutas comerciales por tierra: cada pacto de ruta comercial da oro a los dos
 * reinos si sus capitales están unidas por caminos. Un ejército de un reino en
 * guerra con alguno de los dos sobre la ruta la corta y saquea la caravana.
 */
export function resolveLandTrade(): { title: string; lines: string[]; countries: number[] }[] {
  const st = worldState();
  const out: { title: string; lines: string[]; countries: number[] }[] = [];
  const armies = st.data.armies ?? [];
  for (const t of diplomacyState().treaties.filter((x) => x.kind === 'trade')) {
    const a = st.countries.get(t.a), b = st.countries.get(t.b);
    if (!a || !b || a.capital === null || b.capital === null) continue;
    const path = roadPath(a.capital, b.capital);
    if (!path) continue;
    const enemies = new Set([...atWarWith(a.id), ...atWarWith(b.id)]);
    const raider = armies.find((x) => enemies.has(x.countryId) && path.includes(x.province));
    if (raider) {
      const where = st.provinces.get(raider.province)?.name ?? 'el camino';
      const loot = LAND_TRADE_GOLD;
      const rc = st.countries.get(raider.countryId);
      if (rc) rc.treasury = Math.round((rc.treasury + loot) * 10) / 10;
      out.push({
        title: `Caravana saqueada en ${where}`,
        lines: [`Los soldados de ${rc?.name ?? 'un reino enemigo'} cortaron el camino real entre ${a.name} y ${b.name} y se quedaron con las mercancías. Este año no hay comercio por tierra.`],
        countries: [a.id, b.id, raider.countryId],
      });
      continue;
    }
    a.treasury = Math.round((a.treasury + LAND_TRADE_GOLD) * 10) / 10;
    b.treasury = Math.round((b.treasury + LAND_TRADE_GOLD) * 10) / 10;
  }
  return out;
}

/** Caminos que unen las capitales con pacto comercial (para dibujar las caravanas). */
export function tradeRoutes(): number[][] {
  const st = worldState();
  const out: number[][] = [];
  for (const t of diplomacyState().treaties.filter((x) => x.kind === 'trade')) {
    const a = st.countries.get(t.a), b = st.countries.get(t.b);
    if (!a || !b || a.capital === null || b.capital === null) continue;
    const p = roadPath(a.capital, b.capital);
    if (p) out.push(p);
  }
  return out;
}
