// Lo naval en el servidor: zonas marítimas (se generan a partir del agua del
// mapa), flotas, órdenes navales y lo que pasa en el mar al acabar el año.
import {
  ADMIRAL_TRAITS,
  armySize,
  emptyShips,
  encodeU16,
  fleetCapacity,
  fleetStrength,
  fleetUpkeep,
  isWater,
  MAP_CELLS,
  MAP_H,
  MAP_W,
  portCapacity,
  provinceIncome,
  provinceAreas,
  SEA_DANGERS,
  shipCost,
  shipCount,
  SHIP_TYPES,
  tradeIncome,
  type Army,
  type Fleet,
  type NavalState,
  type Orders,
  type SeaZone,
  type ShipType,
} from '@risk/shared';
import { addSnapshotHook, WorldError, worldState } from './world.js';
import { canAttack, diplomacyState } from './diplomacy.js';
import { neighbors, rng } from './worldgen.js';

interface NavalData {
  key: string;
  zoneMap: Uint16Array;
  zones: SeaZone[];
}
type Data = ReturnType<typeof worldState>['data'] & { fleets?: Fleet[]; nextFleetId?: number; explored?: Record<string, number[]> };

let cache: NavalData | null = null;

function st() {
  const s = worldState();
  const data = s.data as Data;
  data.fleets ??= [];
  data.nextFleetId ??= 1;
  data.explored ??= {};
  return { ...s, data };
}

// --- zonas marítimas ---

const SEA_A = ['Mar', 'Mar', 'Golfo', 'Bahía', 'Estrecho', 'Canal'];
const SEA_OPEN = ['Océano', 'Mar Abierto', 'Piélago', 'Mar de las Tinieblas'];
const SEA_B = ['Cerúleo', 'de Plata', 'de los Náufragos', 'Bermejo', 'de las Sirenas', 'del Ámbar', 'Tenebroso', 'de los Vientos', 'de Coral', 'del Norte', 'del Sur', 'de Levante', 'de Poniente', 'Esmeralda', 'de la Bruma'];

/** Zonas marítimas: el agua se reparte en trozos de ~350 casillas, cada uno con su nombre. */
export function seaZones(): NavalData {
  const { terrain, provinceMap, provinces } = worldState();
  let h = 0;
  for (let i = 0; i < MAP_CELLS; i += 5) h = (h * 31 + terrain[i]) | 0;
  const key = String(h);
  if (cache?.key === key) {
    refreshCoasts(cache);
    return cache;
  }
  const rand = rng(Math.abs(h) || 1);
  const water: number[] = [];
  for (let i = 0; i < MAP_CELLS; i++) if (isWater(terrain[i])) water.push(i);
  const zoneMap = new Uint16Array(MAP_CELLS);
  const target = Math.max(1, Math.round(water.length / 350));
  const minDist = Math.sqrt(water.length / target) * 0.8;
  const seeds: number[] = [];
  for (let tries = 0; seeds.length < target && tries < target * 50; tries++) {
    const c = water[Math.floor(rand() * water.length)];
    const cx = c % MAP_W, cy = Math.floor(c / MAP_W);
    if (seeds.every((s) => Math.hypot((s % MAP_W) - cx, Math.floor(s / MAP_W) - cy) >= minDist)) seeds.push(c);
  }
  let n = 0;
  const q: number[] = [];
  for (const s of seeds) {
    zoneMap[s] = ++n;
    q.push(s);
  }
  const grow = (queue: number[]) => {
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k];
      for (const j of neighbors(i)) {
        if (!zoneMap[j] && isWater(terrain[j])) {
          zoneMap[j] = zoneMap[i];
          queue.push(j);
        }
      }
    }
  };
  grow(q);
  for (const i of water) if (!zoneMap[i]) { zoneMap[i] = ++n; grow([i]); } // lagos sueltos

  const zones: SeaZone[] = [];
  const sx = new Float64Array(n + 1), sy = new Float64Array(n + 1), cnt = new Uint32Array(n + 1);
  const nb = Array.from({ length: n + 1 }, () => new Set<number>());
  const coast = Array.from({ length: n + 1 }, () => new Set<number>());
  for (const i of water) {
    const z = zoneMap[i];
    sx[z] += i % MAP_W; sy[z] += Math.floor(i / MAP_W); cnt[z]++;
    for (const j of neighbors(i)) {
      if (zoneMap[j] && zoneMap[j] !== z) nb[z].add(zoneMap[j]);
      else if (!zoneMap[j] && provinceMap[j]) coast[z].add(provinceMap[j]);
    }
  }
  const used = new Set<string>();
  for (let z = 1; z <= n; z++) {
    // Ancla: la casilla de la zona más cercana a su centro.
    const cx = sx[z] / cnt[z], cy = sy[z] / cnt[z];
    let anchor = -1, best = Infinity;
    for (let y = Math.max(0, Math.floor(cy - 12)); y <= Math.min(MAP_H - 1, cy + 12); y++)
      for (let x = Math.max(0, Math.floor(cx - 12)); x <= Math.min(MAP_W - 1, cx + 12); x++) {
        const i = y * MAP_W + x;
        if (zoneMap[i] !== z) continue;
        const d = (x - cx) ** 2 + (y - cy) ** 2;
        if (d < best) { best = d; anchor = i; }
      }
    if (anchor < 0) anchor = water.find((i) => zoneMap[i] === z)!;
    const open = coast[z].size === 0;
    let name = '';
    for (let k = 0; k < 8 && (!name || used.has(name)); k++) {
      const near = [...coast[z]][0];
      const pn = near ? provinces.get(near)?.name : undefined;
      name = cnt[z] < 40 ? `Lago ${SEA_B[Math.floor(rand() * SEA_B.length)].replace(/^de (los |las |la )?/, '')}`
        : open ? `${SEA_OPEN[Math.floor(rand() * SEA_OPEN.length)]} ${SEA_B[Math.floor(rand() * SEA_B.length)]}`
        : pn && rand() < 0.5 ? `${SEA_A[Math.floor(rand() * SEA_A.length)]} de ${pn}`
        : `${SEA_A[Math.floor(rand() * SEA_A.length)]} ${SEA_B[Math.floor(rand() * SEA_B.length)]}`;
    }
    used.add(name);
    zones.push({ id: z, name, anchor, neighbors: [...nb[z]], coast: [...coast[z]], open });
  }
  cache = { key, zoneMap, zones };
  // Flotas en zonas que ya no existen: a la primera zona.
  for (const f of st().data.fleets!) if (!zones.some((z) => z.id === f.zone)) f.zone = zones[0]?.id ?? 1;
  return cache;
}

/** Las provincias costeras cambian si se repintan provincias (no el agua). */
function refreshCoasts(c: NavalData) {
  const { provinceMap } = worldState();
  const coast = new Map<number, Set<number>>();
  for (let i = 0; i < MAP_CELLS; i++) {
    const z = c.zoneMap[i];
    if (!z) continue;
    for (const j of neighbors(i)) if (!c.zoneMap[j] && provinceMap[j]) (coast.get(z) ?? coast.set(z, new Set()).get(z)!).add(provinceMap[j]);
  }
  for (const z of c.zones) z.coast = [...(coast.get(z.id) ?? [])];
}

export function zoneById(id: number): SeaZone | undefined {
  return seaZones().zones.find((z) => z.id === id);
}

/** Zonas que tocan una provincia. */
export function zonesOfProvince(pid: number): SeaZone[] {
  return seaZones().zones.filter((z) => z.coast.includes(pid));
}

export function isCoastal(pid: number): boolean {
  return zonesOfProvince(pid).length > 0;
}

/** Zonas exploradas por un reino (las que tocan sus provincias, como mínimo). */
export function explored(countryId: number): Set<number> {
  const s = st();
  const set = new Set(s.data.explored![countryId] ?? []);
  for (const z of seaZones().zones) if (z.coast.some((p) => s.provinces.get(p)?.countryId === countryId)) set.add(z.id);
  s.data.explored![countryId] = [...set];
  return set;
}

export function navalState(): NavalState {
  const s = st();
  const nz = seaZones();
  const exp: Record<string, number[]> = {};
  for (const c of s.countries.values()) exp[c.id] = [...explored(c.id)];
  return { zoneMap: encodeU16(nz.zoneMap), zones: nz.zones, fleets: s.data.fleets!, explored: exp };
}

// --- nombres ---

const A_NAMES = ['Álvaro de Bazán', 'Blas de Lezo', 'Andrea Doria', 'Juan de Austria', 'Pedro Menéndez', 'Fadrique de Toledo', 'Luis de Requesens', 'Miguel de Oquendo', 'Antonio de Oquendo', 'Martín de Bertendona', 'Catalina de Erauso', 'Grace O\'Malley'];
const F_NAMES = ['Armada', 'Escuadra', 'Flota', 'Flotilla'];
const F_SUFFIX = ['del Rey', 'de la Mar Océana', 'de Indias', 'de Levante', 'de Poniente', 'Invencible', 'de la Guardia', 'del Estrecho'];

function newFleet(countryId: number, zone: number, rand: () => number): Fleet {
  const pick = <T>(a: readonly T[]) => a[Math.floor(rand() * a.length)];
  return {
    id: st().data.nextFleetId!++,
    countryId,
    zone,
    name: `${pick(F_NAMES)} ${pick(F_SUFFIX)}`,
    admiral: { name: pick(A_NAMES), trait: pick(ADMIRAL_TRAITS).id },
    ships: emptyShips(),
    morale: 70,
    cargo: [],
  };
}

// --- validación de órdenes navales (desde turns.setOrders) ---

export function validateNaval(countryId: number, o: Partial<Orders>, out: Orders, treasuryLeft: number): number {
  const s = st();
  const nz = seaZones();
  const fleets = s.data.fleets!.filter((f) => f.countryId === countryId);
  const armies = (s.data.armies ?? []).filter((a) => a.countryId === countryId);
  let cost = 0;
  const byProv = new Map<number, number>();
  for (const b of Array.isArray(o.ships) ? o.ships.slice(0, 20) : []) {
    const prov = s.provinces.get(b?.province as number);
    if (!prov || prov.countryId !== countryId) throw new WorldError('Solo puedes construir barcos en tus provincias.');
    if (!prov.buildings.port) throw new WorldError(`${prov.name} no tiene puerto. Constrúyelo antes.`);
    if (!SHIP_TYPES.some((t) => t.id === b.type)) throw new WorldError('Tipo de barco no válido.');
    if (typeof b.amount !== 'number' || !Number.isInteger(b.amount) || b.amount < 1) throw new WorldError('Pon cuántos barcos.');
    const total = (byProv.get(prov.id) ?? 0) + b.amount;
    if (total > portCapacity(prov.buildings.port)) throw new WorldError(`El puerto de ${prov.name} (nivel ${prov.buildings.port}) bota como mucho ${portCapacity(prov.buildings.port)} barcos al año.`);
    byProv.set(prov.id, total);
    cost += shipCost(b.type as ShipType, b.amount);
    out.ships!.push({ province: prov.id, type: b.type as ShipType, amount: b.amount });
  }
  if (cost > treasuryLeft) throw new WorldError(`Los barcos cuestan ${cost} de oro y te quedan ${Math.floor(treasuryLeft)}.`);

  const moved = new Set<number>();
  for (const m of Array.isArray(o.fleetMoves) ? o.fleetMoves.slice(0, 30) : []) {
    const f = fleets.find((x) => x.id === m?.fleetId);
    if (!f) throw new WorldError('Esa flota no es tuya.');
    const z = nz.zones.find((x) => x.id === f.zone);
    if (!z?.neighbors.includes(m.to)) throw new WorldError(`${f.name} solo puede navegar a una zona vecina.`);
    if (moved.has(f.id)) throw new WorldError(`${f.name} ya tiene rumbo.`);
    moved.add(f.id);
    out.fleetMoves!.push({ fleetId: f.id, to: m.to });
  }
  const load = new Map<number, number>();
  for (const e of Array.isArray(o.embark) ? o.embark.slice(0, 30) : []) {
    const a = armies.find((x) => x.id === e?.armyId);
    const f = fleets.find((x) => x.id === e?.fleetId);
    if (!a || !f) throw new WorldError('Ese ejército o esa flota no son tuyos.');
    if (!nz.zones.find((z) => z.id === f.zone)?.coast.includes(a.province)) throw new WorldError(`${a.name} tiene que estar en una provincia de la costa donde está ${f.name}.`);
    if (out.moves.some((mv) => mv.armyId === a.id)) throw new WorldError(`${a.name} no puede marchar y embarcar a la vez.`);
    const l = (load.get(f.id) ?? f.cargo.reduce((s2, c) => s2 + armySize(c.units), 0)) + armySize(a.units);
    if (l > fleetCapacity(f)) throw new WorldError(`${f.name} solo lleva ${fleetCapacity(f)} soldados.`);
    load.set(f.id, l);
    out.embark!.push({ armyId: a.id, fleetId: f.id });
  }
  for (const l of Array.isArray(o.land) ? o.land.slice(0, 30) : []) {
    const f = fleets.find((x) => x.id === l?.fleetId);
    if (!f) throw new WorldError('Esa flota no es tuya.');
    const prov = s.provinces.get(l.province as number);
    if (!prov) throw new WorldError('Esa provincia no existe.');
    const owner = prov.countryId;
    if (owner !== null && owner !== countryId && !canAttack(countryId, owner)) throw new WorldError(`Tienes un pacto con ${s.countries.get(owner)?.name}: no puedes desembarcar en sus tierras.`);
    out.land!.push({ fleetId: f.id, province: prov.id });
  }
  return cost;
}

// --- resolución del año ---

export interface NavalLog {
  title: string;
  lines: string[];
  countries: number[];
  scene?: import('@risk/shared').Article['scene'];
}

export interface NavalResult {
  logs: NavalLog[];
  /** Ejércitos que desembarcan este año (luchan con penalización anfibia). */
  amphibious: Set<number>;
  /** Provincias bloqueadas y su dueño en ese momento (sus murallas cuentan un nivel menos). */
  blockaded: Map<number, number>;
  naval: { zone: number; winner: number; a: number; b: number }[];
}

/** Paso 1 (antes de las batallas en tierra): construir, embarcar, navegar, combatir, desembarcar. */
export function resolveNavalMoves(rand: () => number): NavalResult {
  const s = st();
  const nz = seaZones();
  const fleets = s.data.fleets!;
  const armies = s.data.armies!;
  const res: NavalResult = { logs: [], amphibious: new Set(), blockaded: new Map(), naval: [] };
  const zname = (id: number) => nz.zones.find((z) => z.id === id)?.name ?? 'alta mar';
  const cname = (id: number) => s.countries.get(id)?.name ?? '?';

  for (const [cid, o] of Object.entries(s.data.orders ?? {})) {
    const c = s.countries.get(Number(cid));
    if (!c) continue;
    // Botar barcos: en la flota del reino que esté en la costa del puerto, o una nueva.
    let built = 0;
    for (const b of o.ships ?? []) {
      const prov = s.provinces.get(b.province);
      const zone = zonesOfProvince(b.province)[0];
      const cost = shipCost(b.type, b.amount);
      if (!prov || prov.countryId !== c.id || !zone || cost > c.treasury) continue;
      c.treasury -= cost;
      let f = fleets.find((x) => x.countryId === c.id && x.zone === zone.id);
      if (!f) fleets.push((f = newFleet(c.id, zone.id, rand)));
      f.ships[b.type] += b.amount;
      built += b.amount;
    }
    if (built >= 3) res.logs.push({ title: `Los astilleros de ${c.name} no descansan`, lines: [`${c.name} ha botado ${built} barcos este año.`], countries: [c.id] });
    // Embarcar.
    for (const e of o.embark ?? []) {
      const ai = armies.findIndex((a) => a.id === e.armyId && a.countryId === c.id);
      const f = fleets.find((x) => x.id === e.fleetId && x.countryId === c.id);
      if (ai < 0 || !f) continue;
      const a = armies[ai];
      if (!nz.zones.find((z) => z.id === f.zone)?.coast.includes(a.province)) continue;
      if (f.cargo.reduce((t, x) => t + armySize(x.units), 0) + armySize(a.units) > fleetCapacity(f)) continue;
      armies.splice(ai, 1);
      f.cargo.push(a);
    }
  }
  // Navegar (todas a la vez).
  const origin = new Map<number, number>();
  for (const o of Object.values(s.data.orders ?? {})) {
    for (const m of o.fleetMoves ?? []) {
      const f = fleets.find((x) => x.id === m.fleetId);
      if (!f || !nz.zones.find((z) => z.id === f.zone)?.neighbors.includes(m.to)) continue;
      origin.set(f.id, f.zone);
      f.zone = m.to;
    }
  }
  // Batallas navales: flotas de reinos sin pacto en la misma zona.
  const byZone = new Map<number, Fleet[]>();
  for (const f of fleets) (byZone.get(f.zone) ?? byZone.set(f.zone, []).get(f.zone)!).push(f);
  for (const [zid, here] of byZone) {
    const zone = nz.zones.find((z) => z.id === zid);
    if (!zone) continue;
    const sides = [...new Set(here.map((f) => f.countryId))];
    for (let i = 0; i < sides.length; i++) {
      for (let j = i + 1; j < sides.length; j++) {
        const a = sides[i], b = sides[j];
        if (!canAttack(a, b)) continue;
        const fa = here.filter((f) => f.countryId === a && shipCount(f.ships) > 0);
        const fb = here.filter((f) => f.countryId === b && shipCount(f.ships) > 0);
        if (!fa.length || !fb.length) continue;
        const before = (list: Fleet[]) => list.reduce((acc, f) => ({ galleon: acc.galleon + f.ships.galleon, galley: acc.galley + f.ships.galley, transport: acc.transport + f.ships.transport }), emptyShips());
        const shipsA = before(fa), shipsB = before(fb);
        const sA = fa.reduce((t, f) => t + fleetStrength(f, zone, 'attack'), 0) * (0.8 + rand() * 0.4);
        const sB = fb.reduce((t, f) => t + fleetStrength(f, zone, 'defense'), 0) * (0.8 + rand() * 0.4);
        const aWins = sA > sB;
        const [win, lose] = aWins ? [fa, fb] : [fb, fa];
        const sunkW = sinkShips(win, 0.1 + 0.15 * rand(), rand);
        const sunkL = sinkShips(lose, 0.4 + 0.3 * rand(), rand);
        for (const f of win) f.morale = Math.min(100, f.morale + 10);
        for (const f of lose) {
          f.morale = Math.max(5, f.morale - 25);
          const back = origin.get(f.id);
          if (back !== undefined) f.zone = back;
          else {
            const own = zone.neighbors.find((n) => nz.zones.find((z) => z.id === n)?.coast.some((p) => s.provinces.get(p)?.countryId === f.countryId));
            if (own !== undefined) f.zone = own;
          }
        }
        res.naval.push({ zone: zid, winner: aWins ? a : b, a, b });
        const ca = s.countries.get(a), cb = s.countries.get(b);
        res.logs.push({
          title: `Batalla naval en ${zname(zid)}`,
          lines: [
            `Despliegue. ${fa[0].name} de ${cname(a)}, al mando de ${fa[0].admiral.name}, avistó a ${fb[0].name} de ${cname(b)} en ${zname(zid)}.`,
            `Choque. ${zone.open ? 'En alta mar, con olas como montañas,' : 'Cerca de la costa, entre bajíos y rocas,'} los galeones se cañonearon a toda vela${shipsA.galley + shipsB.galley ? ' y las galeras intentaron el abordaje' : ''}.`,
            `Desenlace. ${aWins ? cname(a) : cname(b)} se adueñó del mar; los vencidos huyeron con las velas rotas.`,
            `Barcos hundidos: ${cname(a)} ${aWins ? sunkW : sunkL}, ${cname(b)} ${aWins ? sunkL : sunkW}.`,
          ],
          countries: [a, b],
          scene: { a: shipsA, b: shipsB, colorA: ca?.color ?? '#7a1f2b', colorB: cb?.color ?? '#1d4e89', nameA: cname(a), nameB: cname(b), winner: aWins ? 'a' : 'b' },
        });
      }
    }
  }
  // Desembarcar: la flota tiene que estar en una zona que toque la provincia.
  for (const [cid, o] of Object.entries(s.data.orders ?? {})) {
    for (const l of o.land ?? []) {
      const f = fleets.find((x) => x.id === l.fleetId && x.countryId === Number(cid));
      if (!f || !f.cargo.length) continue;
      if (!nz.zones.find((z) => z.id === f.zone)?.coast.includes(l.province)) {
        res.logs.push({ title: 'Un desembarco frustrado', lines: [`${f.name} no llegó a la costa de ${s.provinces.get(l.province)?.name} y sus tropas siguen a bordo.`], countries: [f.countryId] });
        continue;
      }
      const foreign = s.provinces.get(l.province)?.countryId !== f.countryId;
      for (const a of f.cargo) {
        a.province = l.province;
        armies.push(a);
        if (foreign) res.amphibious.add(a.id);
      }
      f.cargo = [];
    }
  }
  // Bloqueos: flota enemiga junto a un puerto.
  for (const f of fleets) {
    const zone = nz.zones.find((z) => z.id === f.zone);
    for (const p of zone?.coast ?? []) {
      const prov = s.provinces.get(p);
      if (prov?.buildings.port && prov.countryId !== null && prov.countryId !== f.countryId && canAttack(f.countryId, prov.countryId) && shipCount(f.ships) - f.ships.transport > 0) res.blockaded.set(p, prov.countryId);
    }
  }
  for (let i = fleets.length - 1; i >= 0; i--) if (shipCount(fleets[i].ships) === 0) fleets.splice(i, 1);
  return res;
}

/** Hunde una fracción de los barcos; los soldados de los transportes hundidos se ahogan. */
function sinkShips(list: Fleet[], frac: number, _rand: () => number): number {
  let sunk = 0;
  for (const f of list) {
    const transportsBefore = f.ships.transport;
    for (const t of SHIP_TYPES) {
      const d = Math.min(f.ships[t.id], Math.round(f.ships[t.id] * frac));
      f.ships[t.id] -= d;
      sunk += d;
    }
    if (transportsBefore && f.cargo.length) {
      const lost = 1 - f.ships.transport / transportsBefore;
      for (const a of f.cargo) for (const k of Object.keys(a.units) as (keyof Army['units'])[]) a.units[k] = Math.round(a.units[k] * (1 - lost));
    }
    // Sin sitio a bordo: los ejércitos que ya no caben se pierden con los barcos.
    while (f.cargo.length && fleetCapacity(f) < f.cargo.reduce((t, a) => t + armySize(a.units), 0)) f.cargo.pop();
  }
  return sunk;
}

/** Paso 2 (tras la economía): bloqueos, rutas comerciales, tormentas, piratas, exploración y mantenimiento. */
export function resolveNavalYear(rand: () => number, blockaded: Map<number, number>): NavalLog[] {
  const s = st();
  const nz = seaZones();
  const fleets = s.data.fleets!;
  const logs: NavalLog[] = [];
  const areas = provinceAreas(s.terrain, s.provinceMap);
  const zname = (id: number) => nz.zones.find((z) => z.id === id)?.name ?? 'alta mar';

  // Bloqueo: el puerto pierde la mitad de su oro del año.
  for (const [pid, ownerThen] of blockaded) {
    const p = s.provinces.get(pid);
    // Si el puerto ha cambiado de manos este año, el bloqueo ya no cuenta.
    if (!p || p.countryId !== ownerThen) continue;
    const c = s.countries.get(ownerThen);
    if (!c) continue;
    const loss = Math.round(provinceIncome(p, areas.get(p.id), c) / 2);
    c.treasury = Math.max(0, c.treasury - loss);
    logs.push({ title: `Bloqueo del puerto de ${p.name}`, lines: [`Barcos enemigos impiden la entrada y salida de mercancías de ${p.city}. ${c.name} pierde ${loss} de oro.`], countries: [c.id] });
  }

  // Rutas comerciales.
  const portLevels = (cid: number) => [...s.provinces.values()].filter((p) => p.countryId === cid && p.buildings.port).reduce((t, p) => t + p.buildings.port, 0);
  for (const t of diplomacyState().treaties.filter((x) => x.kind === 'trade')) {
    const a = s.countries.get(t.a), b = s.countries.get(t.b);
    if (!a || !b) continue;
    const la = portLevels(a.id), lb = portLevels(b.id);
    if (!la || !lb) continue;
    // Asalto: flota hostil junto a un puerto de los dos, o piratas (menos con un almirante mercante).
    const escorts = fleets.some((f) => (f.countryId === a.id || f.countryId === b.id) && f.admiral.trait === 'mercante');
    const raider = fleets.find((f) => f.countryId !== a.id && f.countryId !== b.id && (canAttack(f.countryId, a.id) || canAttack(f.countryId, b.id)) &&
      nz.zones.find((z) => z.id === f.zone)?.coast.some((p) => { const pr = s.provinces.get(p); return pr?.buildings.port && (pr.countryId === a.id || pr.countryId === b.id); }));
    const pirates = rand() < SEA_DANGERS.piratesRoute * (escorts ? 0.3 : 1);
    if (raider || pirates) {
      logs.push({ title: 'Asaltan una ruta comercial', lines: [`${raider ? `Barcos de ${s.countries.get(raider.countryId)?.name}` : 'Piratas berberiscos'} asaltaron a los mercantes entre ${a.name} y ${b.name}. Este año no hay ganancias.`], countries: [a.id, b.id] });
      continue;
    }
    const g = tradeIncome(la, lb);
    a.treasury += g;
    b.treasury += g;
  }

  for (let i = fleets.length - 1; i >= 0; i--) {
    const f = fleets[i];
    const c = s.countries.get(f.countryId);
    if (!c) { fleets.splice(i, 1); continue; }
    const zone = nz.zones.find((z) => z.id === f.zone);
    // Mantenimiento.
    c.treasury = Math.max(0, c.treasury - fleetUpkeep(f));
    // Tormenta.
    const stormP = (zone?.open ? SEA_DANGERS.stormOpenSea : SEA_DANGERS.stormCoast) * (f.admiral.trait === 'navegante' ? 0.5 : 1);
    if (rand() < stormP) {
      const sunk = sinkShips([f], 0.1 + 0.25 * rand() * (f.admiral.trait === 'navegante' ? 0.5 : 1), rand);
      logs.push({ title: `Tormenta en ${zname(f.zone)}`, lines: [`Un temporal sorprendió a ${f.name} de ${c.name}. ${sunk ? `Se hundieron ${sunk} barcos.` : 'Por suerte, no se perdió ningún barco.'}`], countries: [c.id] });
    }
    // Piratas contra flotas sin barcos de guerra.
    if (f.ships.galleon + f.ships.galley === 0 && f.ships.transport > 0 && rand() < SEA_DANGERS.piratesUnescorted) {
      const sunk = sinkShips([f], 0.2 + 0.3 * rand(), rand);
      logs.push({ title: `Piratas atacan a ${f.name}`, lines: [`Sin escolta de guerra, los transportes de ${c.name} fueron presa fácil en ${zname(f.zone)}: ${sunk} barcos perdidos.`], countries: [c.id] });
    }
    if (shipCount(f.ships) === 0) {
      fleets.splice(i, 1);
      continue;
    }
    // Exploración: la zona y sus vecinas.
    const ex = explored(c.id);
    const fresh = [f.zone, ...(zone?.neighbors ?? [])].filter((z) => !ex.has(z));
    for (const z of fresh) ex.add(z);
    s.data.explored![c.id] = [...ex];
    if (fresh.length && rand() < SEA_DANGERS.discovery) {
      const zz = nz.zones.find((x) => x.id === fresh[0]);
      const freeIsland = zz?.coast.map((p) => s.provinces.get(p)).find((p) => p && p.countryId === null);
      if (freeIsland) {
        logs.push({ title: `Descubierta la isla de ${freeIsland.name}`, lines: [`${f.name} de ${c.name} ha avistado tierras sin señor junto a ${zz!.name}: ${freeIsland.name}, con ${freeIsland.population.toLocaleString('es-ES')} almas. Quien desembarque primero, se la queda.`], countries: [c.id] });
      } else if (rand() < 0.5) {
        const g = 100 + Math.round(rand() * 150);
        c.treasury += g;
        logs.push({ title: 'Un galeón hundido', lines: [`Los buzos de ${f.name} sacaron del fondo de ${zz?.name ?? 'el mar'} un tesoro de ${g} de oro para ${c.name}.`], countries: [c.id] });
      } else {
        f.morale = Math.max(5, f.morale - 10);
        logs.push({ title: `Monstruos en ${zz?.name ?? 'el mar'}`, lines: [`Los marineros de ${f.name} juran haber visto una serpiente marina. La moral de la tripulación se resiente.`], countries: [c.id] });
      }
    }
  }
  return logs;
}

/** Al empezar partida: sin flotas y con puertos en algunas provincias costeras. */
export function resetNaval() {
  const s = st();
  s.data.fleets = [];
  s.data.explored = {};
  placeDefaultPorts();
}

/** Pone puerto (nivel 1) en las provincias costeras más pobladas, si nadie ha puesto ninguno. */
export function placeDefaultPorts() {
  const s = st();
  const coastal = [...s.provinces.values()].filter((p) => isCoastal(p.id));
  if (coastal.some((p) => p.buildings.port)) return;
  coastal.sort((a, b) => b.population - a.population);
  for (const p of coastal.slice(0, Math.ceil(coastal.length * 0.35))) p.buildings.port = 1;
}

addSnapshotHook(() => ({ naval: navalState() }));
