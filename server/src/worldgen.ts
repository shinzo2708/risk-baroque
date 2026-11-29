import {
  CULTURES,
  isWater,
  MAP_CELLS,
  MAP_H,
  MAP_W,
  RELIGIONS,
  Terrain,
  TERRAINS,
  type Province,
} from '@risk/shared';

/** PRNG determinista (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ruido de valor suavizado con varias octavas, en [0,1]. */
function noiseField(seed: number, scale: number, octaves: number): Float32Array {
  const rand = rng(seed);
  const out = new Float32Array(MAP_CELLS);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const step = scale / 2 ** o;
    const gw = Math.ceil(MAP_W / step) + 2;
    const gh = Math.ceil(MAP_H / step) + 2;
    const grid = new Float32Array(gw * gh);
    for (let i = 0; i < grid.length; i++) grid[i] = rand();
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const fx = x / step, fy = y / step;
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const tx = fx - x0, ty = fy - y0;
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const a = grid[y0 * gw + x0], b = grid[y0 * gw + x0 + 1];
        const c = grid[(y0 + 1) * gw + x0], d = grid[(y0 + 1) * gw + x0 + 1];
        out[y * MAP_W + x] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < MAP_CELLS; i++) out[i] /= total;
  return out;
}

export function neighbors(i: number): number[] {
  const x = i % MAP_W;
  const out: number[] = [];
  if (x > 0) out.push(i - 1);
  if (x < MAP_W - 1) out.push(i + 1);
  if (i >= MAP_W) out.push(i - MAP_W);
  if (i < MAP_CELLS - MAP_W) out.push(i + MAP_W);
  return out;
}

/**
 * Continentes e islas rodeados de mar, con costa poco profunda, nieve en los
 * polos, pantanos en zonas bajas y húmedas, colinas boscosas y ríos que bajan
 * de las montañas al mar.
 */
export function generateTerrain(seed: number): Uint8Array {
  const elev = noiseField(seed, 48, 6);
  const moist = noiseField(seed ^ 0x9e3779b9, 36, 4);
  const out = new Uint8Array(MAP_CELLS);
  const e = new Float32Array(MAP_CELLS);
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const i = y * MAP_W + x;
      const dx = Math.min(x, MAP_W - 1 - x) / (MAP_W * 0.1);
      const dy = Math.min(y, MAP_H - 1 - y) / (MAP_H * 0.1);
      const edge = Math.min(1, Math.min(dx, dy));
      e[i] = elev[i] * (0.55 + 0.45 * edge) - (1 - edge) * 0.2;
    }
  }
  for (let y = 0; y < MAP_H; y++) {
    // Latitud: 0 en el ecuador, 1 en los polos.
    const lat = Math.abs(y - MAP_H / 2) / (MAP_H / 2);
    for (let x = 0; x < MAP_W; x++) {
      const i = y * MAP_W + x;
      const h = e[i], m = moist[i];
      let t: number;
      if (h < 0.47) t = Terrain.Sea;
      else if (lat > 0.82 || (lat > 0.7 && h > 0.6)) t = Terrain.Snow;
      else if (h > 0.72) t = Terrain.Mountain;
      else if (h > 0.64) t = m > 0.55 ? Terrain.WoodedHills : Terrain.Hill;
      else if (h < 0.5 && m > 0.6) t = Terrain.Marsh;
      else if (m < 0.38 && lat < 0.55) t = Terrain.Desert;
      else if (m > 0.58) t = Terrain.Forest;
      else t = Terrain.Plains;
      out[i] = t;
    }
  }

  // Ríos: desde algunas montañas, siempre cuesta abajo hasta el agua.
  const rand = rng(seed ^ 0x5bd1e995);
  const sources: number[] = [];
  for (let i = 0; i < MAP_CELLS; i++) if (out[i] === Terrain.Mountain || out[i] === Terrain.Hill) sources.push(i);
  const nRivers = Math.min(sources.length, 26);
  for (let r = 0; r < nRivers; r++) {
    let cur = sources[Math.floor(rand() * sources.length)];
    const seen = new Set<number>();
    for (let step = 0; step < 220; step++) {
      seen.add(cur);
      if (isWater(out[cur])) break;
      if (out[cur] !== Terrain.Mountain && out[cur] !== Terrain.Snow) out[cur] = Terrain.River;
      let next = -1, best = Infinity;
      for (const n of neighbors(cur)) {
        if (seen.has(n)) continue;
        const v = e[n] + rand() * 0.01;
        if (v < best) { best = v; next = n; }
      }
      if (next < 0) break;
      cur = next;
    }
  }

  // Costa: agua a 1–2 casillas de tierra.
  const dist = new Int8Array(MAP_CELLS).fill(-1);
  let frontier: number[] = [];
  for (let i = 0; i < MAP_CELLS; i++) if (!isWater(out[i])) { dist[i] = 0; frontier.push(i); }
  for (let d = 1; d <= 2; d++) {
    const nextF: number[] = [];
    for (const i of frontier) for (const n of neighbors(i)) if (dist[n] === -1) { dist[n] = d; nextF.push(n); }
    frontier = nextF;
  }
  for (let i = 0; i < MAP_CELLS; i++) if (out[i] === Terrain.Sea && dist[i] > 0) out[i] = Terrain.Coast;
  return out;
}

/**
 * Reparte las casillas de tierra en `count` provincias de tamaño parecido
 * (crecimiento simultáneo desde semillas separadas). El agua queda sin provincia.
 */
export function generateProvinces(terrain: Uint8Array, count: number, seed: number): { map: Uint16Array; n: number } {
  const rand = rng(seed);
  const land: number[] = [];
  for (let i = 0; i < MAP_CELLS; i++) if (!isWater(terrain[i])) land.push(i);
  const map = new Uint16Array(MAP_CELLS);
  if (land.length === 0) return { map, n: 0 };
  count = Math.max(1, Math.min(count, land.length));

  const minDist = Math.sqrt(land.length / count) * 0.75;
  const seeds: number[] = [];
  for (let tries = 0; seeds.length < count && tries < count * 60; tries++) {
    const c = land[Math.floor(rand() * land.length)];
    const cx = c % MAP_W, cy = (c / MAP_W) | 0;
    if (seeds.every((s) => Math.hypot((s % MAP_W) - cx, ((s / MAP_W) | 0) - cy) >= minDist)) seeds.push(c);
  }

  let n = 0;
  const queue: number[] = [];
  for (const s of seeds) {
    map[s] = ++n;
    queue.push(s);
  }
  const grow = (q: number[]) => {
    let head = 0;
    while (head < q.length) {
      const i = q[head++];
      const nb = neighbors(i);
      for (let k = nb.length - 1; k > 0; k--) {
        const j = Math.floor(rand() * (k + 1));
        [nb[k], nb[j]] = [nb[j], nb[k]];
      }
      for (const j of nb) {
        if (map[j] === 0 && !isWater(terrain[j])) {
          map[j] = map[i];
          q.push(j);
        }
      }
    }
  };
  grow(queue);
  for (const i of land) {
    if (map[i] === 0) {
      map[i] = ++n;
      grow([i]);
    }
  }
  return { map, n };
}

/** Divide las casillas `cells` en dos mitades por crecimiento desde dos puntos alejados. */
export function splitCells(cells: number[], seed: number): { a: number[]; b: number[] } {
  if (cells.length < 2) return { a: cells, b: [] };
  const rand = rng(seed);
  const set = new Set(cells);
  const pos = (i: number) => [i % MAP_W, (i / MAP_W) | 0] as const;
  const farthest = (from: number) => {
    const [fx, fy] = pos(from);
    let best = from, bd = -1;
    for (const c of cells) {
      const [x, y] = pos(c);
      const d = (x - fx) ** 2 + (y - fy) ** 2;
      if (d > bd) { bd = d; best = c; }
    }
    return best;
  };
  const p = farthest(cells[Math.floor(rand() * cells.length)]);
  const q = farthest(p);
  const owner = new Map<number, 0 | 1>([[p, 0], [q, 1]]);
  const queue = [p, q];
  let head = 0;
  while (head < queue.length) {
    const i = queue[head++];
    for (const j of neighbors(i)) {
      if (set.has(j) && !owner.has(j)) {
        owner.set(j, owner.get(i)!);
        queue.push(j);
      }
    }
  }
  const a: number[] = [], b: number[] = [];
  for (const c of cells) (owner.get(c) === 1 ? b : a).push(c);
  return { a, b };
}

const SYL_A = ['Al', 'Ber', 'Cas', 'Dor', 'El', 'Fon', 'Gra', 'Hel', 'Il', 'Lor', 'Mar', 'Nav', 'Or', 'Pal', 'Ros', 'San', 'Tor', 'Val', 'Ver', 'Zar', 'Mon', 'Bel', 'Car', 'Leo', 'Bra', 'Cor', 'Fer', 'Lu', 'Sal', 'Tre'];
const SYL_B = ['ba', 'ce', 'da', 'go', 'li', 'ma', 'no', 'ra', 'te', 'vi', 'sa', 'lo', 'ri', 'nu', 'ga', 'me'];
const SYL_C = ['nia', 'via', 'ria', 'gal', 'mont', 'dor', 'lle', 'zana', 'burgo', 'stella', 'ona', 'eda', 'vel', 'cia', 'mar', 'ena', 'ozo', 'illa'];

export function provinceName(rand: () => number): string {
  const pick = (arr: string[]) => arr[Math.floor(rand() * arr.length)];
  // Sin tres letras iguales seguidas ("Vallle" → "Valle").
  return (pick(SYL_A) + (rand() < 0.5 ? pick(SYL_B) : '') + pick(SYL_C)).replace(/(.)\1\1+/g, '$1$1');
}

/**
 * Datos iniciales de las provincias generadas: población según terreno,
 * contento y desarrollo con algo de azar, y regiones de cultura y religión.
 */
export function generateProvinceStats(
  terrain: Uint8Array,
  map: Uint16Array,
  n: number,
  seed: number,
): Province[] {
  const rand = rng(seed ^ 0x51ed);
  const cap = new Float64Array(n + 1);
  const sx = new Float64Array(n + 1), sy = new Float64Array(n + 1), cnt = new Uint32Array(n + 1);
  for (let i = 0; i < MAP_CELLS; i++) {
    const p = map[i];
    if (!p) continue;
    cap[p] += TERRAINS[terrain[i]]?.popCapacity ?? 0;
    sx[p] += i % MAP_W;
    sy[p] += Math.floor(i / MAP_W);
    cnt[p]++;
  }
  // Regiones: unas pocas semillas de cultura y religión; cada provincia toma la más cercana.
  const centers = Array.from({ length: n + 1 }, (_, p) => (cnt[p] ? [sx[p] / cnt[p], sy[p] / cnt[p]] : [0, 0]));
  const regionSeeds = (k: number) =>
    Array.from({ length: k }, () => [rand() * MAP_W, rand() * MAP_H] as [number, number]);
  const cultureSeeds = regionSeeds(CULTURES.length);
  const religionSeeds = regionSeeds(RELIGIONS.length);
  const nearest = (pt: number[], seeds: [number, number][]) => {
    let best = 0, bd = Infinity;
    seeds.forEach(([x, y], k) => {
      const d = (x - pt[0]) ** 2 + (y - pt[1]) ** 2 + rand() * 40;
      if (d < bd) { bd = d; best = k; }
    });
    return best;
  };

  const used = new Set<string>();
  const out: Province[] = [];
  for (let id = 1; id <= n; id++) {
    let name = provinceName(rand);
    for (let k = 0; used.has(name) && k < 6; k++) name = provinceName(rand);
    used.add(name);
    const development = 1 + Math.floor(rand() * 4 + (cap[id] > 40000 ? 2 : 0));
    out.push({
      id,
      name,
      countryId: null,
      population: Math.round(cap[id] * (0.35 + rand() * 0.35)),
      happiness: 45 + Math.floor(rand() * 30),
      development: Math.min(10, development),
      buildings: {
        church: rand() < 0.3 ? 1 : 0,
        market: rand() < 0.15 ? 1 : 0,
        barracks: 0,
        walls: rand() < 0.1 ? 1 : 0,
        port: 0,
      },
      culture: CULTURES[nearest(centers[id], cultureSeeds)].id,
      religion: RELIGIONS[nearest(centers[id], religionSeeds)].id,
      city: cityName(rand),
    });
  }
  return out;
}

const CITY_PRE = ['San ', 'Villa', 'Puerto ', 'Castel', 'Monte', 'Torre', 'Santa ', 'Burgo ', '', '', '', ''];
const CITY_A = ['Alba', 'Brava', 'Cieza', 'Dorna', 'Eresma', 'Fresno', 'Gema', 'Huerta', 'Iruña', 'Jara', 'Loma', 'Mirón', 'Nava', 'Olmo', 'Peña', 'Quejo', 'Roble', 'Sauce', 'Tejo', 'Ulla', 'Vado', 'Zarza', 'Aldán', 'Breña'];
const CITY_B = ['', '', 'real', 'mayor', 'nueva', 'vieja', 'del Río', 'de Oro', 'alta', 'baja'];

export function cityName(rand: () => number): string {
  const pick = (arr: string[]) => arr[Math.floor(rand() * arr.length)];
  const pre = pick(CITY_PRE);
  const core = pick(CITY_A);
  const post = pick(CITY_B);
  const name = pre && !pre.endsWith(' ') ? pre + core.toLowerCase() : pre + core;
  return (post ? `${name} ${post}` : name).trim();
}

const STATE_FORMS = ['Reino de', 'Ducado de', 'Principado de', 'Imperio de', 'Gran Ducado de', 'Condado de', 'Señorío de', 'República de', 'Marca de', 'Sultanato de'];
const STATE_ROOTS = ['Valdoria', 'Castelmar', 'Aurenza', 'Brisalia', 'Corvenia', 'Drostavia', 'Esmerán', 'Feldoria', 'Galmora', 'Hesperia', 'Iberna', 'Lusitra', 'Montaria', 'Norvalia', 'Orisca', 'Pradenia', 'Quenmar', 'Rosvalia', 'Saldoria', 'Tarvenia', 'Umbría', 'Verancia', 'Zaldivia', 'Altamira', 'Belcastro', 'Cordelia', 'Doranza', 'Estrelia'];

/**
 * Reparte las provincias en `n` países de tamaño parecido. Semillas alejadas
 * entre sí y crecimiento por vecindad, dando siempre el siguiente turno al país
 * con menos población. Devuelve, por provincia, el índice de país (0..n-1).
 */
export function partitionCountries(
  provinceMap: Uint16Array,
  provinces: Province[],
  n: number,
  seed: number,
): { owner: Map<number, number>; names: string[] } {
  const rand = rng(seed ^ 0xc0ffee);
  const ids = provinces.map((p) => p.id);
  const pop = new Map(provinces.map((p) => [p.id, Math.max(1, p.population)]));
  // Vecindad entre provincias y centro aproximado de cada una.
  const adj = new Map<number, Set<number>>();
  const cx = new Map<number, number>(), cy = new Map<number, number>(), cnt = new Map<number, number>();
  for (let i = 0; i < MAP_CELLS; i++) {
    const p = provinceMap[i];
    if (!p) continue;
    cx.set(p, (cx.get(p) ?? 0) + (i % MAP_W));
    cy.set(p, (cy.get(p) ?? 0) + Math.floor(i / MAP_W));
    cnt.set(p, (cnt.get(p) ?? 0) + 1);
    for (const nb of [i + 1, i + MAP_W]) {
      if (nb >= MAP_CELLS || (nb === i + 1 && nb % MAP_W === 0)) continue;
      const q = provinceMap[nb];
      if (q && q !== p) {
        if (!adj.has(p)) adj.set(p, new Set());
        if (!adj.has(q)) adj.set(q, new Set());
        adj.get(p)!.add(q);
        adj.get(q)!.add(p);
      }
    }
  }
  const center = (p: number) => [cx.get(p)! / cnt.get(p)!, cy.get(p)! / cnt.get(p)!];
  n = Math.max(1, Math.min(n, ids.length));

  // Semillas: la primera al azar entre las pobladas; las demás, lo más lejos posible.
  const seeds: number[] = [];
  const sorted = [...ids].sort((a, b) => pop.get(b)! - pop.get(a)!);
  seeds.push(sorted[Math.floor(rand() * Math.min(20, sorted.length))]);
  while (seeds.length < n) {
    let best = -1, bd = -1;
    for (const p of ids) {
      if (seeds.includes(p)) continue;
      const [x, y] = center(p);
      const d = Math.min(...seeds.map((s) => { const [sx, sy] = center(s); return (sx - x) ** 2 + (sy - y) ** 2; }));
      const score = d * (0.8 + rand() * 0.4);
      if (score > bd) { bd = score; best = p; }
    }
    seeds.push(best);
  }

  const owner = new Map<number, number>();
  const total = new Array(n).fill(0);
  seeds.forEach((s, k) => { owner.set(s, k); total[k] += pop.get(s)!; });
  const frontier: Set<number>[] = seeds.map((s) => new Set(adj.get(s) ?? []));
  // Siempre crece el país con menos población. Si ya no tiene vecinos libres
  // (una isla, por ejemplo), salta a la provincia libre más cercana a su
  // territorio, aunque sea cruzando el mar: así todos acaban parecidos.
  const ownedBy: number[][] = seeds.map((s) => [s]);
  let remaining = ids.length - seeds.length;
  while (remaining > 0) {
    let k = 0;
    for (let c = 1; c < n; c++) if (total[c] < total[k]) k = c;
    for (const f of frontier[k]) if (owner.has(f)) frontier[k].delete(f);
    let pick = -1;
    if (frontier[k].size) {
      // La provincia de la frontera más cercana a su semilla (países compactos).
      const [sx, sy] = center(seeds[k]);
      let pd = Infinity;
      for (const f of frontier[k]) {
        const [x, y] = center(f);
        const d = (x - sx) ** 2 + (y - sy) ** 2;
        if (d < pd) { pd = d; pick = f; }
      }
    } else {
      let pd = Infinity;
      for (const p of ids) {
        if (owner.has(p)) continue;
        const [x, y] = center(p);
        for (const q of ownedBy[k]) {
          const [qx, qy] = center(q);
          const d = (x - qx) ** 2 + (y - qy) ** 2;
          if (d < pd) { pd = d; pick = p; }
        }
      }
    }
    if (pick < 0) break;
    owner.set(pick, k);
    ownedBy[k].push(pick);
    total[k] += pop.get(pick)!;
    remaining--;
    frontier[k].delete(pick);
    for (const nb of adj.get(pick) ?? []) if (!owner.has(nb)) frontier[k].add(nb);
  }

  const roots = [...STATE_ROOTS].sort(() => rand() - 0.5);
  const names = Array.from({ length: n }, (_, k) => {
    const form = STATE_FORMS[Math.floor(rand() * STATE_FORMS.length)];
    return `${form} ${roots[k % roots.length]}${k >= roots.length ? ` ${k}` : ''}`;
  });
  return { owner, names };
}
