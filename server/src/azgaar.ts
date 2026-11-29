// Importa un mapa de Azgaar's Fantasy Map Generator (exportado como "Full JSON")
// y lo pasa a nuestra cuadrícula de MAP_W×MAP_H casillas.
//
// El formato de Azgaar ha cambiado entre versiones, así que todo se lee con
// cuidado: si falta un campo se usa un valor por defecto en vez de fallar.
import {
  CULTURES,
  EDGE_ROAD,
  edgeBetween,
  isWater,
  MAP_CELLS,
  MAP_H,
  MAP_W,
  RELIGIONS,
  setEdge,
  Terrain,
  type Province,
} from '@risk/shared';
import { cityName, neighbors, rng } from './worldgen.js';

type AnyObj = Record<string, unknown>;

export interface AzgaarState {
  name: string;
  color: string;
  capitalProvince: number | null; // id de NUESTRA provincia
  culture: string;
  religion: string;
}

export interface AzgaarResult {
  terrain: Uint8Array;
  provinceMap: Uint16Array;
  edges: Uint8Array;
  provinces: Province[];
  /** Estados de Azgaar, ya con nuestras provincias; los ids de país se ponen al aplicarlo. */
  states: { state: AzgaarState; provinceIds: number[] }[];
  summary: string;
}

export class AzgaarError extends Error {}

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): AnyObj => (v && typeof v === 'object' ? (v as AnyObj) : {});

/** Biomas por defecto de Azgaar (por índice), traducidos a nuestro terreno. */
const DEFAULT_BIOMES = [
  'marine', 'hot desert', 'cold desert', 'savanna', 'grassland', 'tropical seasonal forest',
  'temperate deciduous forest', 'tropical rainforest', 'temperate rainforest', 'taiga', 'tundra', 'glacier', 'wetland',
];

function biomeToTerrain(name: string): number {
  const n = name.toLowerCase();
  if (n.includes('glacier') || n.includes('tundra') || n.includes('ice')) return Terrain.Snow;
  if (n.includes('desert')) return Terrain.Desert;
  if (n.includes('wetland') || n.includes('swamp') || n.includes('marsh')) return Terrain.Marsh;
  if (n.includes('forest') || n.includes('taiga') || n.includes('rainforest') || n.includes('jungle')) return Terrain.Forest;
  return Terrain.Plains; // savanna, grassland y cualquier otro
}

/** Lee las celdas tanto si vienen como lista de objetos como si vienen como columnas. */
function readCells(cellsRaw: unknown): AnyObj[] {
  if (Array.isArray(cellsRaw)) return cellsRaw.map(obj);
  const cols = obj(cellsRaw);
  const p = arr(cols.p);
  const n = p.length || arr(cols.h).length;
  const out: AnyObj[] = [];
  for (let i = 0; i < n; i++) {
    const c: AnyObj = { i };
    for (const k of ['p', 'h', 't', 'biome', 'state', 'province', 'culture', 'religion', 'pop', 'burg', 'r', 'fl']) {
      const col = cols[k] as ArrayLike<unknown> | undefined;
      if (col && typeof col === 'object' && 'length' in col) c[k] = col[i];
    }
    out.push(c);
  }
  return out;
}

/** Línea de casillas entre dos puntos (Bresenham) con pasos de 4 vecinos. */
function line4(x0: number, y0: number, x1: number, y1: number): number[] {
  const out: number[] = [];
  let x = x0, y = y0;
  const ddx = x1 - x0, ddy = y1 - y0;
  const sx = Math.sign(ddx), sy = Math.sign(ddy);
  // Distancia (sin normalizar) de un punto a la recta ideal.
  const off = (px: number, py: number) => Math.abs((px - x0) * ddy - (py - y0) * ddx);
  out.push(y * MAP_W + x);
  // Un solo eje por paso, para que las casillas queden unidas por un lado.
  while (x !== x1 || y !== y1) {
    const canX = x !== x1, canY = y !== y1;
    if (canX && (!canY || off(x + sx, y) <= off(x, y + sy))) x += sx;
    else y += sy;
    out.push(y * MAP_W + x);
  }
  return out;
}

export function importAzgaar(json: unknown, seed: number): AzgaarResult {
  const root = obj(json);
  const pack = obj(root.pack);
  const info = obj(root.info);
  const settings = obj(root.settings);
  const cells = readCells(pack.cells ?? root.cells);
  if (cells.length < 100) {
    throw new AzgaarError('No encuentro las celdas del mapa. Exporta desde Azgaar con Export → "Full JSON".');
  }

  // Tamaño del mapa de Azgaar en píxeles: de info o, si falta, de las celdas.
  let W = num(info.width), H = num(info.height);
  if (!W || !H) {
    for (const c of cells) {
      const p = arr(c.p);
      W = Math.max(W, num(p[0]));
      H = Math.max(H, num(p[1]));
    }
  }
  if (!W || !H) throw new AzgaarError('El mapa no tiene tamaño (faltan info.width/height).');

  // Índice espacial: rejilla de cubos con las celdas por su centro.
  const B = 48;
  const bw = W / B, bh = H / B;
  const buckets: number[][] = Array.from({ length: B * B }, () => []);
  cells.forEach((c, idx) => {
    const p = arr(c.p);
    const bx = Math.min(B - 1, Math.max(0, Math.floor(num(p[0]) / bw)));
    const by = Math.min(B - 1, Math.max(0, Math.floor(num(p[1]) / bh)));
    buckets[by * B + bx].push(idx);
  });
  const nearest = (x: number, y: number): number => {
    const bx = Math.floor(x / bw), by = Math.floor(y / bh);
    let best = -1, bd = Infinity;
    for (let r = 0; r < 4 && (best < 0 || r < 2); r++) {
      for (let yy = by - r; yy <= by + r; yy++) {
        for (let xx = bx - r; xx <= bx + r; xx++) {
          if (xx < 0 || yy < 0 || xx >= B || yy >= B) continue;
          if (r > 0 && Math.abs(xx - bx) !== r && Math.abs(yy - by) !== r) continue;
          for (const idx of buckets[yy * B + xx]) {
            const p = arr(cells[idx].p);
            const d = (num(p[0]) - x) ** 2 + (num(p[1]) - y) ** 2;
            if (d < bd) { bd = d; best = idx; }
          }
        }
      }
    }
    return best;
  };
  const toTile = (x: number, y: number) => {
    const tx = Math.min(MAP_W - 1, Math.max(0, Math.floor((x / W) * MAP_W)));
    const ty = Math.min(MAP_H - 1, Math.max(0, Math.floor((y / H) * MAP_H)));
    return [tx, ty] as const;
  };

  const biomeNames: string[] = (() => {
    const b = pack.biomes ?? root.biomes;
    const names = arr(obj(b).name);
    if (names.length) return names.map((n) => str(n));
    if (Array.isArray(b) && b.length) return b.map((x) => str(obj(x).name));
    return DEFAULT_BIOMES;
  })();

  // 1) Terreno y celda de origen de cada casilla.
  const terrain = new Uint8Array(MAP_CELLS);
  const src = new Int32Array(MAP_CELLS);
  for (let ty = 0; ty < MAP_H; ty++) {
    for (let tx = 0; tx < MAP_W; tx++) {
      const i = ty * MAP_W + tx;
      const idx = nearest(((tx + 0.5) / MAP_W) * W, ((ty + 0.5) / MAP_H) * H);
      src[i] = idx;
      const c = cells[idx];
      const h = num(c.h, 0);
      if (h < 20) {
        terrain[i] = num(c.t) === -1 || num(c.t) === -2 ? Terrain.Coast : Terrain.Sea;
        continue;
      }
      const base = biomeToTerrain(biomeNames[num(c.biome)] ?? 'grassland');
      if (h >= 70) terrain[i] = base === Terrain.Snow ? Terrain.Snow : Terrain.Mountain;
      else if (h >= 50) terrain[i] = base === Terrain.Forest ? Terrain.WoodedHills : base === Terrain.Snow ? Terrain.Snow : Terrain.Hill;
      else terrain[i] = base;
    }
  }
  // Costa poco profunda: el agua que toca tierra, aunque Azgaar no lo marcara.
  for (let i = 0; i < MAP_CELLS; i++) {
    if (terrain[i] === Terrain.Sea && neighbors(i).some((n) => !isWater(terrain[n]))) terrain[i] = Terrain.Coast;
  }

  // 2) Ríos: se trazan como casillas de río siguiendo sus celdas.
  const rivers = arr(pack.rivers);
  let riverCount = 0;
  const cellCenter = (idx: number) => {
    const p = arr(cells[idx]?.p);
    return toTile(num(p[0]), num(p[1]));
  };
  for (const rv of rivers) {
    const r = obj(rv);
    let path = arr(r.cells).map((v) => num(v, -1)).filter((v) => v >= 0 && v < cells.length);
    if (path.length < 2) {
      const id = num(r.i, -1);
      if (id <= 0) continue;
      path = cells.map((c, idx) => (num(c.r) === id ? idx : -1)).filter((v) => v >= 0);
      path.sort((a, b) => num(cells[a].fl) - num(cells[b].fl));
    }
    if (path.length < 2) continue;
    riverCount++;
    for (let k = 1; k < path.length; k++) {
      const [x0, y0] = cellCenter(path[k - 1]);
      const [x1, y1] = cellCenter(path[k]);
      for (const t of line4(x0, y0, x1, y1)) {
        if (!isWater(terrain[t]) && terrain[t] !== Terrain.Mountain && terrain[t] !== Terrain.Snow) terrain[t] = Terrain.River;
      }
    }
  }

  // 3) Provincias: cada provincia de Azgaar es una nuestra (con su nombre).
  const fmgProvinces = arr(pack.provinces).map(obj);
  const fmgStates = arr(pack.states).map(obj);
  const fmgCultures = arr(pack.cultures).map(obj);
  const fmgReligions = arr(pack.religions).map(obj);
  const burgs = arr(pack.burgs).map(obj);
  const provinceMap = new Uint16Array(MAP_CELLS);
  const idMap = new Map<number, number>(); // id provincia Azgaar -> nuestra
  let next = 1;
  for (let i = 0; i < MAP_CELLS; i++) {
    if (isWater(terrain[i])) continue;
    const fp = num(cells[src[i]].province);
    if (fp <= 0) continue;
    let id = idMap.get(fp);
    if (!id) {
      id = next++;
      idMap.set(fp, id);
    }
    provinceMap[i] = id;
  }
  // Tierra sin provincia en Azgaar: se crean provincias por estado y se unen a la vecina.
  const usedProvinces = idMap.size > 0;
  if (!usedProvinces) {
    // Mapa sin provincias: una por cada celda-estado agrupada (o todo a provincias generadas después).
    for (let i = 0; i < MAP_CELLS; i++) {
      if (isWater(terrain[i])) continue;
      const st = num(cells[src[i]].state);
      const key = 100000 + st;
      let id = idMap.get(key);
      if (!id) { id = next++; idMap.set(key, id); }
      provinceMap[i] = id;
    }
  } else {
    const queue: number[] = [];
    for (let i = 0; i < MAP_CELLS; i++) if (provinceMap[i]) queue.push(i);
    for (let h = 0; h < queue.length; h++) {
      const i = queue[h];
      for (const n of neighbors(i)) {
        if (!provinceMap[n] && !isWater(terrain[n])) {
          provinceMap[n] = provinceMap[i];
          queue.push(n);
        }
      }
    }
    // Islas sueltas que no tocaban ninguna provincia: una provincia cada una.
    for (let i = 0; i < MAP_CELLS; i++) {
      if (provinceMap[i] || isWater(terrain[i])) continue;
      const id = next++;
      provinceMap[i] = id;
      const q = [i];
      for (let h = 0; h < q.length; h++) for (const n of neighbors(q[h])) if (!provinceMap[n] && !isWater(terrain[n])) { provinceMap[n] = id; q.push(n); }
    }
  }
  if (next - 1 > 4000) throw new AzgaarError(`El mapa tiene ${next - 1} provincias; el máximo es 4000.`);

  // 4) Datos de cada provincia: población, cultura, religión y estado por mayoría.
  const popRate = num(settings.populationRate, 1000) || 1000;
  const urban = num(settings.urbanization, 1) || 1;
  const stats = new Map<number, { cells: Set<number>; culture: Map<number, number>; religion: Map<number, number>; state: Map<number, number> }>();
  for (let i = 0; i < MAP_CELLS; i++) {
    const id = provinceMap[i];
    if (!id) continue;
    let s = stats.get(id);
    if (!s) stats.set(id, (s = { cells: new Set(), culture: new Map(), religion: new Map(), state: new Map() }));
    const c = cells[src[i]];
    s.cells.add(src[i]);
    const inc = (m: Map<number, number>, k: number) => m.set(k, (m.get(k) ?? 0) + 1);
    inc(s.culture, num(c.culture));
    inc(s.religion, num(c.religion));
    inc(s.state, num(c.state));
  }
  const top = (m: Map<number, number>) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  const mapCulture = (fc: number) => CULTURES[Math.max(0, fc - 1) % CULTURES.length].id;
  const mapReligion = (fr: number) => (fr <= 0 ? 'pagana' : RELIGIONS[(fr - 1) % RELIGIONS.length].id);
  const burgPop = new Map<number, number>(); // celda -> población del burgo
  for (const b of burgs) {
    if (b.removed || num(b.i) <= 0) continue;
    burgPop.set(num(b.cell, -1), num(b.population) * popRate * urban);
  }
  const reverse = new Map<number, number>();
  for (const [fp, id] of idMap) if (fp < 100000) reverse.set(id, fp);
  const rand = rng(seed);
  const provinces: Province[] = [];
  const provinceState = new Map<number, number>();
  for (let id = 1; id < next; id++) {
    const s = stats.get(id);
    if (!s) continue;
    let pop = 0;
    for (const ci of s.cells) pop += num(cells[ci].pop) * popRate + (burgPop.get(ci) ?? 0);
    const fp = reverse.get(id);
    const fprov = fp ? fmgProvinces.find((p) => num(p.i) === fp) : undefined;
    const name = str(fprov?.name) || str(fprov?.fullName) || `Provincia ${id}`;
    provinceState.set(id, top(s.state));
    provinces.push({
      id,
      name: name.slice(0, 40),
      countryId: null,
      population: Math.min(2_000_000, Math.round(pop)),
      happiness: 50 + Math.floor(rand() * 25),
      development: Math.max(1, Math.min(10, Math.round(Math.log10(Math.max(10, pop)) * 2 - 5))),
      buildings: { market: pop > 30000 ? 1 : 0, barracks: 0, church: rand() < 0.3 ? 1 : 0, walls: pop > 60000 ? 1 : 0, port: 0 },
      culture: mapCulture(top(s.culture)),
      religion: mapReligion(top(s.religion)),
      // Ciudad: el burgo principal de la provincia en Azgaar, si lo tiene.
      city: (str(burgs.find((b) => num(b.i) > 0 && num(b.i) === num(fprov?.burg))?.name) || cityName(rand)).slice(0, 40),
    });
  }

  // 5) Caminos: rutas de Azgaar (lista de puntos) o, en versiones antiguas, celdas con camino.
  const edges = new Uint8Array(MAP_CELLS);
  let roadCount = 0;
  for (const rt of arr(pack.routes)) {
    const pts = arr(obj(rt).points).map(arr);
    if (pts.length < 2) continue;
    roadCount++;
    let prev: number | null = null;
    for (let k = 0; k < pts.length; k++) {
      const [tx, ty] = toTile(num(pts[k][0]), num(pts[k][1]));
      if (prev !== null) {
        const [px, py] = [prev % MAP_W, Math.floor(prev / MAP_W)];
        const path = line4(px, py, tx, ty);
        for (let s = 1; s < path.length; s++) {
          const e = edgeBetween(path[s - 1], path[s]);
          if (e >= 0 && !isWater(terrain[path[s]]) && !isWater(terrain[path[s - 1]])) setEdge(edges, EDGE_ROAD, e, true);
        }
      }
      prev = ty * MAP_W + tx;
    }
  }

  // 6) Estados -> países, con su capital (la provincia del burgo capital).
  const states: AzgaarResult['states'] = [];
  for (const st of fmgStates) {
    const sid = num(st.i);
    if (sid <= 0 || st.removed) continue;
    const ids = provinces.filter((p) => provinceState.get(p.id) === sid).map((p) => p.id);
    if (!ids.length) continue;
    let capitalProvince: number | null = null;
    const capBurg = burgs.find((b) => num(b.i) === num(st.capital));
    if (capBurg) {
      const [tx, ty] = toTile(num(capBurg.x), num(capBurg.y));
      const pid = provinceMap[ty * MAP_W + tx];
      if (ids.includes(pid)) capitalProvince = pid;
    }
    const ownProv = provinces.filter((p) => ids.includes(p.id));
    const majority = (key: 'culture' | 'religion') => {
      const m = new Map<string, number>();
      for (const p of ownProv) m.set(p[key], (m.get(p[key]) ?? 0) + p.population);
      return [...m].sort((a, b) => b[1] - a[1])[0][0];
    };
    const color = str(st.color);
    states.push({
      state: {
        name: (str(st.name) || `Estado ${sid}`).slice(0, 40),
        color: /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : '#7a1f2b',
        capitalProvince,
        culture: majority('culture'),
        religion: majority('religion'),
      },
      provinceIds: ids,
    });
  }

  void fmgCultures;
  void fmgReligions;
  const mapName = str(info.mapName) || str(settings.mapName) || 'mapa de Azgaar';
  return {
    terrain,
    provinceMap,
    edges,
    provinces,
    states,
    summary: `"${mapName}": ${provinces.length} provincias, ${states.length} estados, ${riverCount} ríos, ${roadCount} rutas.`,
  };
}
