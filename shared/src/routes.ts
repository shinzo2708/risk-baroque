// Marchas por el mapa: vecindad entre provincias (con ríos y caminos en la
// frontera), rutas más cortas y años de marcha. Lo usan el servidor (para
// validar y mover) y el cliente (para dibujar la ruta y su duración).
import { EDGE_RIVER, EDGE_ROAD, edgeBetween, hasEdge, isWater, MAP_CELLS, MAP_W, Terrain } from './world';

export interface ProvinceGraph {
  /** Vecinas por tierra; el valor dice si la frontera cruza un río. */
  adj: Map<number, Map<number, boolean>>;
  /** Pares de provincias unidas por un camino que cruza su frontera. */
  road: Map<number, Set<number>>;
}

/** Coste de un paso de marcha en años: 1 sin camino, ½ por camino. */
export const STEP_COST = 1;
export const ROAD_STEP_COST = 0.5;
/** Precio de construir un camino hasta una provincia vecina. */
export const ROAD_BUILD_COST = 150;
/** Oro al año que cuesta mantener oculta una marcha (por cada 1000 hombres, mínimo 20). */
export function hiddenMarchCost(men: number): number {
  return Math.max(20, Math.round(men / 1000) * 10);
}
/** Oro al año que da a cada reino una ruta comercial por tierra (caminos entre sus capitales). */
export const LAND_TRADE_GOLD = 30;

export function provinceGraph(terrain: Uint8Array, provinceMap: Uint16Array, edges: Uint8Array): ProvinceGraph {
  const adj = new Map<number, Map<number, boolean>>();
  const road = new Map<number, Set<number>>();
  const link = (a: number, b: number, river: boolean) => {
    if (!adj.has(a)) adj.set(a, new Map());
    const m = adj.get(a)!;
    m.set(b, (m.get(b) ?? false) || river);
  };
  const linkRoad = (a: number, b: number) => {
    if (!road.has(a)) road.set(a, new Set());
    road.get(a)!.add(b);
  };
  for (let i = 0; i < MAP_CELLS; i++) {
    const p = provinceMap[i];
    if (!p || isWater(terrain[i])) continue;
    for (const j of [i + 1, i + MAP_W]) {
      if (j >= MAP_CELLS || (j === i + 1 && j % MAP_W === 0)) continue;
      const q = provinceMap[j];
      if (!q || q === p || isWater(terrain[j])) continue;
      const e = edgeBetween(i, j);
      const river = (e >= 0 && hasEdge(edges, EDGE_RIVER, e)) || terrain[i] === Terrain.River || terrain[j] === Terrain.River;
      link(p, q, river);
      link(q, p, river);
      if (e >= 0 && hasEdge(edges, EDGE_ROAD, e)) {
        linkRoad(p, q);
        linkRoad(q, p);
      }
    }
  }
  return { adj, road };
}

export function stepCost(g: ProvinceGraph, a: number, b: number, hidden = false): number {
  return !hidden && g.road.get(a)?.has(b) ? ROAD_STEP_COST : STEP_COST;
}

/** Ruta más corta (en años de marcha) de `from` a `to`. `blocked` excluye provincias de paso. Null si no hay. */
export function findPath(g: ProvinceGraph, from: number, to: number, hidden = false, blocked?: (pid: number) => boolean): number[] | null {
  if (from === to) return [];
  const dist = new Map<number, number>([[from, 0]]);
  const prev = new Map<number, number>();
  const open: [number, number][] = [[0, from]];
  while (open.length) {
    open.sort((x, y) => x[0] - y[0]);
    const [d, p] = open.shift()!;
    if (p === to) break;
    if (d > (dist.get(p) ?? Infinity)) continue;
    for (const q of g.adj.get(p)?.keys() ?? []) {
      if (q !== to && blocked?.(q)) continue;
      const nd = d + stepCost(g, p, q, hidden);
      if (nd < (dist.get(q) ?? Infinity)) {
        dist.set(q, nd);
        prev.set(q, p);
        open.push([nd, q]);
      }
    }
  }
  if (!prev.has(to)) return null;
  const path: number[] = [];
  for (let p = to; p !== from; p = prev.get(p)!) path.unshift(p);
  return path;
}

/** Cuántos pasos de la ruta se recorren en un año (con 1 año de marcha por año). */
export function stepsThisYear(g: ProvinceGraph, from: number, route: number[], hidden = false): number {
  let budget = 1;
  let cur = from;
  let n = 0;
  for (const p of route) {
    const c = stepCost(g, cur, p, hidden);
    if (c > budget + 1e-9) break;
    budget -= c;
    cur = p;
    n++;
  }
  return Math.max(n, route.length ? 1 : 0);
}

/** Años que tarda en recorrerse una ruta. */
export function routeYears(g: ProvinceGraph, from: number, path: number[], hidden = false): number {
  let years = 0;
  let cur = from;
  let rest = path;
  while (rest.length) {
    const n = stepsThisYear(g, cur, rest, hidden);
    cur = rest[n - 1];
    rest = rest.slice(n);
    years++;
  }
  return years;
}
