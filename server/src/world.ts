import {
  bytesToBase64,
  capitalMoveCost,
  clampBuildings,
  BUILDINGS,
  BUILDING_COST,
  BUILDING_NAMES,
  type BuildingId,
  CULTURES,
  defaultFlag,
  EDGE_RIVER,
  EDGE_ROAD,
  encodeU16,
  isCulture,
  isReligion,
  isValidColor,
  isValidFlag,
  LIMITS,
  MAP_CELLS,
  MAP_H,
  MAP_W,
  RELIGIONS,
  RULES,
  setEdge,
  TERRAINS,
  CHANGE_COSTS,
  COUNTRY_COLORS,
  defaultRuler,
  isValidAvatar,
  MAX_HEIRS,
  MAX_TRAITS,
  TRAITS,
  START_YEAR,
  type Army,
  type Orders,
  type TurnState,
  type ChangeKind,
  type Ruler,
  type Country,
  type CountryPatch,
  type PaintOp,
  type Province,
  type ProvincePatch,
  type WorldMeta,
  type WorldSnapshot,
} from '@risk/shared';
import type { AzgaarResult } from './azgaar.js';
import { db, getUser } from './db.js';
import { cityName, generateProvinces, generateProvinceStats, generateTerrain, partitionCountries, rng, splitCells } from './worldgen.js';
import { toPublicUser } from './users.js';

/**
 * Único mundo del juego. Vive en memoria (lo manda el servidor) y se guarda en
 * SQLite poco después de cada cambio.
 */

db.exec(`
  CREATE TABLE IF NOT EXISTS world (
    id            INTEGER PRIMARY KEY CHECK (id = 1),
    width         INTEGER NOT NULL,
    height        INTEGER NOT NULL,
    terrain       BLOB NOT NULL,
    province_map  BLOB NOT NULL,
    data          TEXT NOT NULL,
    updated_at    INTEGER NOT NULL
  );
`);
// Fase 2.5: ríos y caminos.
if (!(db.prepare('PRAGMA table_info(world)').all() as { name: string }[]).some((c) => c.name === 'edges')) {
  db.exec('ALTER TABLE world ADD COLUMN edges BLOB');
}

interface WorldData {
  provinces: Province[];
  countries: Country[];
  nextProvinceId: number;
  nextCountryId: number;
  meta?: WorldMeta;
  // Fase 4: turnos.
  armies?: Army[];
  nextArmyId?: number;
  /** Órdenes secretas del año en curso, por id de país. */
  orders?: Record<string, Orders>;
  turn?: TurnState;
}

/** Otros módulos (lo naval) añaden sus datos a la foto del mundo. */
const snapshotHooks: (() => Partial<WorldSnapshot>)[] = [];
export function addSnapshotHook(fn: () => Partial<WorldSnapshot>) {
  snapshotHooks.push(fn);
}

/** Acceso del motor de turnos (turns.ts) al estado del mundo. */
export function worldState() {
  data.armies ??= [];
  data.nextArmyId ??= 1;
  data.orders ??= {};
  data.turn ??= { year: START_YEAR, ready: [], deadline: null, deadlineMinutes: 1440 };
  // Sin plazo puesto: 24 h por año (lo cambia el admin en la web).
  if (!data.turn.deadlineMinutes) data.turn.deadlineMinutes = 1440;
  if (meta.started && !data.turn.deadline) data.turn.deadline = Date.now() + data.turn.deadlineMinutes * 60_000;
  return { terrain, provinceMap, edges, provinces, countries, data, meta, save: scheduleSave, saveNow, syncLists };
}

export class WorldError extends Error {}

/** Quién hace la acción: el admin puede todo; un rey, solo lo de su país. */
export interface Actor {
  id: string;
  admin: boolean;
}

const terrain = new Uint8Array(MAP_CELLS);
const provinceMap = new Uint16Array(MAP_CELLS);
const edges = new Uint8Array(MAP_CELLS);
let data: WorldData = { provinces: [], countries: [], nextProvinceId: 1, nextCountryId: 1 };
let meta: WorldMeta = { started: false, turn: 0, raffle: [] };
const provinces = new Map<number, Province>();
const countries = new Map<number, Country>();

function rebuildIndexes() {
  provinces.clear();
  countries.clear();
  for (const p of data.provinces) provinces.set(p.id, p);
  for (const c of data.countries) countries.set(c.id, c);
}

function syncLists() {
  data.provinces = [...provinces.values()].sort((a, b) => a.id - b.id);
  data.countries = [...countries.values()].sort((a, b) => a.id - b.id);
  data.meta = meta;
}

/** Completa países guardados con versiones anteriores (bandera 16×16, sin cultura…). */
function upgradeCountry(c: Partial<Country> & { id: number; name: string; color: string }): Country {
  return {
    id: c.id,
    name: c.name,
    color: c.color,
    capital: c.capital ?? null,
    flag: isValidFlag(c.flag) ? c.flag : defaultFlag(c.id),
    ownerId: c.ownerId ?? null,
    culture: isCulture(c.culture) ? c.culture : CULTURES[(c.id - 1) % CULTURES.length].id,
    religion: isReligion(c.religion) ? c.religion : RELIGIONS[0].id,
    treasury: typeof c.treasury === 'number' ? c.treasury : 0,
    capitalPenaltyTurns: typeof c.capitalPenaltyTurns === 'number' ? c.capitalPenaltyTurns : 0,
    ruler: c.ruler ?? null,
    ...(c.laws ? { laws: c.laws } : {}),
    ...(c.court ? { court: c.court } : {}),
    ...(typeof c.founded === 'boolean' ? { founded: c.founded } : {}),
    ...(c.inventory ? { inventory: c.inventory } : {}),
    ...(typeof c.spyAllUntil === 'number' ? { spyAllUntil: c.spyAllUntil } : {}),
    ...(typeof c.freeHiddenUntil === 'number' ? { freeHiddenUntil: c.freeHiddenUntil } : {}),
    ...(c.startKit ? { startKit: c.startKit } : {}),
    ...(c.sect ? { sect: c.sect } : {}),
    ...(c.npc ? { npc: c.npc } : {}),
  };
}

/** Completa provincias guardadas con versiones anteriores (sin ciudad). */
function upgradeProvince(p: Province, rand: () => number): Province {
  // Edificios de antes: las granjas pasan a desarrollo y los niveles 2-3 se quedan en 1.
  const old = (p.buildings ?? {}) as Record<string, number | undefined>;
  const farm = old.farm ?? 0;
  return {
    ...p,
    development: Math.min(10, (p.development ?? 1) + (farm > 0 ? 1 : 0)),
    city: typeof p.city === 'string' && p.city ? p.city : cityName(rand),
    buildings: clampBuildings(old),
  };
}

/** El rey construye un edificio en una provincia suya con un clic. */
export function buildBuilding(userId: string, id: unknown, building: unknown) {
  const p = typeof id === 'number' ? provinces.get(id) : undefined;
  if (!p) throw new WorldError('Esa provincia no existe.');
  const c = p.countryId !== null ? countries.get(p.countryId) : undefined;
  if (!c || c.ownerId !== userId) throw new WorldError('Solo puedes construir en tus provincias.');
  if (!BUILDINGS.includes(building as BuildingId)) throw new WorldError('Ese edificio no existe.');
  const b = building as BuildingId;
  if (p.buildings[b]) throw new WorldError(`${p.name} ya tiene ${BUILDING_NAMES[b].toLowerCase()}.`);
  const cost = BUILDING_COST[b];
  if (c.treasury < cost) throw new WorldError(`${BUILDING_NAMES[b]} cuesta ${cost} de oro y tienes ${Math.floor(c.treasury)}.`);
  c.treasury = Math.round((c.treasury - cost) * 10) / 10;
  p.buildings[b] = 1;
  scheduleSave();
}

function upgradeMeta(m: Partial<WorldMeta> | undefined): WorldMeta {
  return { started: m?.started ?? false, turn: m?.turn ?? 0, raffle: Array.isArray(m?.raffle) ? m.raffle : [] };
}

// --- carga / guardado ---

type Row = { width: number; height: number; terrain: Buffer; province_map: Buffer; edges: Buffer | null; data: string };

/** Carga el mundo de SQLite. Si no hay o es de otro tamaño, genera uno conservando los países. */
function loadWorld() {
  const row = db.prepare<[], Row>('SELECT width, height, terrain, province_map, edges, data FROM world WHERE id = 1').get();
  if (row && row.width === MAP_W && row.height === MAP_H) {
    terrain.set(row.terrain);
    const pm = row.province_map;
    for (let i = 0; i < MAP_CELLS; i++) provinceMap[i] = pm[i * 2] | (pm[i * 2 + 1] << 8);
    if (row.edges && row.edges.length === MAP_CELLS) edges.set(row.edges);
    data = JSON.parse(row.data) as WorldData;
    meta = upgradeMeta(data.meta);
    data.countries = data.countries.map(upgradeCountry);
    const rand = rng(7);
    data.provinces = data.provinces.map((p) => upgradeProvince(p, rand));
    // Países con jugador de antes de la fase 3: se les crea un rey por defecto.
    for (const c of data.countries) if (c.ownerId && !c.ruler) c.ruler = defaultRuler(displayName(c.ownerId), Math.random);
    // Reinos de antes del pre-tutorial: si el rey ya retocó a su gobernante, se da por fundado.
    for (const c of data.countries) if (c.founded === undefined) c.founded = !!c.ownerId && rulerCustomized(c);
    rebuildIndexes();
    console.log(`[world] Mundo cargado: ${provinces.size} provincias, ${countries.size} países.`);
    return;
  }
  // Primer arranque o cambio de tamaño del mapa.
  if (row) {
    const old = JSON.parse(row.data) as WorldData;
    data.countries = old.countries.map(upgradeCountry).map((c) => ({ ...c, capital: null }));
    data.nextCountryId = old.nextCountryId;
    meta = upgradeMeta(old.meta);
    rebuildIndexes();
    console.log(`[world] El mapa pasa de ${row.width}×${row.height} a ${MAP_W}×${MAP_H}: mundo nuevo, se conservan ${countries.size} países (sin provincias).`);
  }
  const seed = Math.floor(Math.random() * 1e9);
  terrain.set(generateTerrain(seed));
  edges.fill(0);
  applyProvinceGeneration(240, seed);
  // Si no había países, el mundo nuevo trae 8 ya hechos para el sorteo.
  if (countries.size === 0) createPremadeCountries(8, seed);
  saveNow();
  console.log('[world] Mundo nuevo generado.');
}

const saveStmt = db.prepare(`
  INSERT INTO world (id, width, height, terrain, province_map, edges, data, updated_at)
  VALUES (1, @width, @height, @terrain, @province_map, @edges, @data, @now)
  ON CONFLICT(id) DO UPDATE SET width = excluded.width, height = excluded.height, terrain = excluded.terrain,
    province_map = excluded.province_map, edges = excluded.edges, data = excluded.data, updated_at = excluded.updated_at
`);

function saveNow() {
  syncLists();
  saveStmt.run({
    width: MAP_W,
    height: MAP_H,
    terrain: Buffer.from(terrain),
    province_map: Buffer.from(provinceMap.buffer, provinceMap.byteOffset, provinceMap.byteLength),
    edges: Buffer.from(edges),
    data: JSON.stringify(data),
    now: Date.now(),
  });
}

let saveTimer: NodeJS.Timeout | null = null;
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveNow();
  }, 500);
}

export function flushWorld() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  saveNow();
}

// --- lectura ---

export function snapshot(): WorldSnapshot {
  syncLists();
  // Ejércitos de países o provincias que ya no existen (mundo regenerado, país borrado…).
  const st = worldState();
  st.data.armies = st.data.armies!.filter((a) => countries.has(a.countryId) && provinces.has(a.province));
  return {
    width: MAP_W,
    height: MAP_H,
    terrain: bytesToBase64(terrain),
    provinceMap: encodeU16(provinceMap),
    edges: bytesToBase64(edges),
    provinces: data.provinces,
    countries: data.countries,
    meta,
    armies: worldState().data.armies!,
    turn: worldState().data.turn!,
    events: (worldState().data as { events?: import('@risk/shared').GameEvent[] }).events ?? [],
    diplomacy: (worldState().data as { diplomacy?: import('@risk/shared').DiplomacyState }).diplomacy ?? { treaties: [], proposals: [], relations: {} },
    naval: { zoneMap: '', zones: [], fleets: [], explored: {} },
    ...Object.assign({}, ...snapshotHooks.map((h) => h())),
  };
}

export function provinceList(): Province[] {
  syncLists();
  return data.provinces;
}

export function countryList(): Country[] {
  syncLists();
  return data.countries;
}

export function getMeta(): WorldMeta {
  return meta;
}

// --- validación ---

function cleanName(v: unknown, fallback: string): string {
  if (typeof v !== 'string') return fallback;
  const s = v.replace(/[\u0000-\u001f]/g, '').trim().slice(0, LIMITS.nameLen);
  return s || fallback;
}

function intIn(v: unknown, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new WorldError('Valor fuera de rango.');
  return v;
}

function needProvince(id: unknown): Province {
  const p = typeof id === 'number' ? provinces.get(id) : undefined;
  if (!p) throw new WorldError('Esa provincia no existe.');
  return p;
}

function needCountry(id: unknown): Country {
  const c = typeof id === 'number' ? countries.get(id) : undefined;
  if (!c) throw new WorldError('Ese país no existe.');
  return c;
}

// --- edición ---

/** Pinta casillas o bordes. Devuelve las operaciones aplicadas (ya validadas) para retransmitir. */
export function paint(ops: unknown): PaintOp[] {
  if (!Array.isArray(ops) || ops.length > 64) throw new WorldError('Pintado no válido.');
  const applied: PaintOp[] = [];
  for (const raw of ops) {
    const op = raw as PaintOp;
    const layers = ['terrain', 'province', 'river', 'road'];
    if (!op || !layers.includes(op.layer) || !Array.isArray(op.cells)) throw new WorldError('Pintado no válido.');
    if (op.cells.length > LIMITS.maxCellsPerPaint) throw new WorldError('Demasiadas casillas.');
    const isEdge = op.layer === 'river' || op.layer === 'road';
    const value =
      op.layer === 'terrain' ? intIn(op.value, 0, TERRAINS.length - 1)
      : op.layer === 'province' ? intIn(op.value, 0, 65535)
      : intIn(op.value, 0, 1);
    if (op.layer === 'province' && value !== 0) needProvince(value);
    const max = isEdge ? MAP_CELLS * 2 : MAP_CELLS;
    const cells: number[] = [];
    for (const c of op.cells) {
      if (typeof c !== 'number' || !Number.isInteger(c) || c < 0 || c >= max) continue;
      if (op.layer === 'terrain') terrain[c] = value;
      else if (op.layer === 'province') provinceMap[c] = value;
      else setEdge(edges, op.layer === 'river' ? EDGE_RIVER : EDGE_ROAD, c, value === 1);
      cells.push(c);
    }
    if (cells.length) applied.push({ layer: op.layer, cells, value });
  }
  if (applied.length) scheduleSave();
  return applied;
}

/**
 * Mundo nuevo: terreno, provincias y `countriesCount` países ya hechos y
 * equilibrados (sustituyen a los que hubiera). Con 0 países se conservan los
 * actuales, sin provincias.
 */
export function regenerateTerrain(seed: unknown, count: unknown, countriesCount: unknown = 0) {
  if (meta.started) throw new WorldError('La partida ya ha empezado: no se puede generar otro mundo.');
  const s = intIn(seed, 0, 2 ** 31);
  const nCountries = intIn(countriesCount ?? 0, 0, LIMITS.maxCountries);
  terrain.set(generateTerrain(s));
  edges.fill(0);
  applyProvinceGeneration(intIn(count, 1, LIMITS.maxProvinces), s);
  if (nCountries > 0) {
    if (nCountries > provinces.size) throw new WorldError('Hay más países que provincias.');
    countries.clear();
    createPremadeCountries(nCountries, s);
  }
  scheduleSave();
}

/** Crea `n` países equilibrados con las provincias actuales (nombre, color, capital, bandera, cultura y religión). */
function createPremadeCountries(n: number, seed: number) {
  const list = [...provinces.values()];
  if (!list.length) return;
  const { owner, names } = partitionCountries(provinceMap, list, n, seed);
  const ids: number[] = [];
  for (let k = 0; k < n; k++) {
    const id = data.nextCountryId++;
    ids.push(id);
    countries.set(id, upgradeCountry({ id, name: names[k], color: COUNTRY_COLORS[k % COUNTRY_COLORS.length] }));
  }
  for (const p of list) {
    const k = owner.get(p.id);
    p.countryId = k === undefined ? null : ids[k];
  }
  for (const id of ids) {
    const c = countries.get(id)!;
    const own = list.filter((p) => p.countryId === id);
    if (!own.length) continue;
    own.sort((a, b) => b.population - a.population);
    c.capital = own[0].id;
    const majority = (key: 'culture' | 'religion') => {
      const m = new Map<string, number>();
      for (const p of own) m.set(p[key], (m.get(p[key]) ?? 0) + p.population);
      return [...m].sort((a, b) => b[1] - a[1])[0][0];
    };
    c.culture = majority('culture');
    c.religion = majority('religion');
  }
  syncLists();
}

function applyProvinceGeneration(count: number, seed: number) {
  const { map, n } = generateProvinces(terrain, count, seed);
  provinceMap.set(map);
  provinces.clear();
  for (const p of generateProvinceStats(terrain, map, n, seed)) provinces.set(p.id, p);
  data.nextProvinceId = n + 1;
  for (const c of countries.values()) c.capital = null;
  syncLists();
}

export function regenerateProvinces(count: unknown, seed: unknown) {
  applyProvinceGeneration(intIn(count, 1, LIMITS.maxProvinces), intIn(seed, 0, 2 ** 31));
  scheduleSave();
}

/**
 * Empezar la partida: los países que nadie ha elegido desaparecen y sus
 * provincias quedan libres (sin dueño), listas para ocuparse más adelante.
 * Devuelve cuántos países se han liberado.
 */
export function setMeta(m: Partial<WorldMeta>): number {
  let freed = 0;
  if (m?.started !== undefined) {
    if (typeof m.started !== 'boolean') throw new WorldError('Valor no válido.');
    if (m.started && !meta.started) {
      for (const c of [...countries.values()]) {
        if (c.ownerId) continue;
        for (const p of provinces.values()) if (p.countryId === c.id) p.countryId = null;
        countries.delete(c.id);
        freed++;
      }
      meta.raffle = [];
    }
    meta.started = m.started;
  }
  scheduleSave();
  return freed;
}

// --- sorteo de países ---

export function raffleJoin(userId: string) {
  if (meta.started) throw new WorldError('La partida ya ha empezado.');
  if ([...countries.values()].some((c) => c.ownerId === userId)) throw new WorldError('Ya tienes un país.');
  if (!meta.raffle.includes(userId)) meta.raffle.push(userId);
  scheduleSave();
}

/** Admin: apuntar o borrar del sorteo a cualquier usuario registrado (aunque no esté conectado). */
export function raffleSet(userId: unknown, joined: unknown) {
  if (typeof userId !== 'string' || !getUser(userId)) throw new WorldError('Ese usuario no existe.');
  if (joined === true) {
    if (meta.started) throw new WorldError('La partida ya ha empezado.');
    if (!meta.raffle.includes(userId)) meta.raffle.push(userId);
  } else meta.raffle = meta.raffle.filter((u) => u !== userId);
  scheduleSave();
}

export function raffleLeave(userId: string) {
  meta.raffle = meta.raffle.filter((u) => u !== userId);
  scheduleSave();
}

/** Reparte al azar los países sin rey entre los apuntados (en el servidor). */
export function raffleDraw(): { userId: string; userName: string; countryId: number; countryName: string }[] {
  if (meta.started) throw new WorldError('La partida ya ha empezado.');
  const free = [...countries.values()].filter((c) => !c.ownerId && !c.npc);
  const players = meta.raffle.filter((u) => getUser(u) && ![...countries.values()].some((c) => c.ownerId === u));
  if (!players.length) throw new WorldError('No hay nadie apuntado al sorteo.');
  if (!free.length) throw new WorldError('No quedan países libres.');
  const shuffle = <T>(a: T[]) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  shuffle(free);
  shuffle(players);
  const out: { userId: string; userName: string; countryId: number; countryName: string }[] = [];
  players.slice(0, free.length).forEach((u, k) => {
    const c = free[k];
    setOwner(c, u);
    out.push({ userId: u, userName: displayName(u), countryId: c.id, countryName: c.name });
  });
  meta.raffle = meta.raffle.filter((u) => !out.some((o) => o.userId === u));
  scheduleSave();
  return out;
}

function displayName(uid: string): string {
  const row = getUser(uid);
  if (!row) return 'Alguien';
  const u = toPublicUser(row);
  return u.globalName || u.username;
}

/** Da un país a un jugador. Si no tenía rey, se crea uno con su nombre y un retrato al azar. */
function setOwner(c: Country, userId: string | null) {
  if (userId === null) {
    c.ownerId = null;
    c.ruler = null;
    return;
  }
  for (const other of countries.values()) {
    if (other.ownerId === userId && other.id !== c.id) {
      other.ownerId = null;
      other.ruler = null;
    }
  }
  if (c.ownerId !== userId) {
    c.ruler = defaultRuler(displayName(userId), Math.random);
    c.founded = false;
  }
  c.ownerId = userId;
  meta.raffle = meta.raffle.filter((u) => u !== userId);
}

/** ¿El gobernante ya no es el que se crea por defecto con el nombre del jugador? */
function rulerCustomized(c: Country): boolean {
  const r = c.ruler;
  if (!r || !c.ownerId) return false;
  return r.title !== 'Rey' || r.name !== displayName(c.ownerId) || r.traits.length > 0 || r.heirs.length > 0 || r.consort !== null;
}

/**
 * Pre-tutorial: el rey funda su reino una sola vez y sin pagar nada: su
 * gobernante, la bandera, el nombre del país, la capital y el nombre de su ciudad.
 */
export function foundCountry(p: { countryId?: unknown; ruler?: unknown; flag?: unknown; name?: unknown; capital?: unknown; city?: unknown }, actor: Actor) {
  const country = needCountry(p?.countryId);
  if (country.ownerId !== actor.id) throw new WorldError('Solo el rey de este país puede fundarlo.');
  if (country.founded && country.capital !== null) throw new WorldError('Tu reino ya está fundado.');
  if (p.ruler !== undefined) updateRuler(country.id, p.ruler, actor);
  updateCountry(
    {
      id: country.id,
      ...(typeof p.name === 'string' ? { name: p.name } : {}),
      ...(typeof p.flag === 'string' ? { flag: p.flag } : {}),
      ...(typeof p.capital === 'number' ? { capital: p.capital } : {}),
    } as CountryPatch,
    actor,
    true,
  );
  if (typeof p.city === 'string' && country.capital !== null) {
    const cap = provinces.get(country.capital);
    if (cap) cap.city = cleanName(p.city, cap.city);
  }
  if (country.capital === null) throw new WorldError('Elige la capital de tu reino.');
  country.founded = true;
  scheduleSave();
}

/** Cobra un cambio del rey cuando la partida ya ha empezado (antes es gratis). */
function chargeChange(country: Country, kind: ChangeKind, actor: Actor) {
  if (!meta.started || actor.admin) return;
  const cost = CHANGE_COSTS[kind];
  if (country.treasury < cost.gold) throw new WorldError(`${cost.label} cuesta ${cost.gold} de oro y tienes ${country.treasury}.`);
  country.treasury -= cost.gold;
  if (cost.happiness) {
    for (const p of provinces.values()) if (p.countryId === country.id) p.happiness = Math.max(0, p.happiness + cost.happiness);
  }
}

// --- rey ---

function cleanMember(m: unknown): { name: string; age: number } | null {
  if (!m || typeof m !== 'object') return null;
  const v = m as { name?: unknown; age?: unknown };
  return { name: cleanName(v.name, 'Sin nombre'), age: intIn(v.age, 0, 120) };
}

/** El rey (o el admin) cambia los datos de su gobernante y su retrato. */
export function updateRuler(countryId: unknown, ruler: unknown, actor: Actor) {
  const country = needCountry(countryId);
  if (!actor.admin && country.ownerId !== actor.id) throw new WorldError('Solo el rey de este país puede cambiar a su gobernante.');
  if (!country.ownerId) throw new WorldError('Este país no tiene rey.');
  const r = (ruler ?? {}) as Partial<Ruler>;
  if (!isValidAvatar(r.avatar)) throw new WorldError('Retrato no válido.');
  const traits = Array.isArray(r.traits) ? [...new Set(r.traits)] : [];
  if (traits.length > MAX_TRAITS || traits.some((t) => !TRAITS.some((x) => x.id === t))) {
    throw new WorldError(`Elige como mucho ${MAX_TRAITS} rasgos de la lista.`);
  }
  const heirs = Array.isArray(r.heirs) ? r.heirs.slice(0, MAX_HEIRS).map(cleanMember).filter((h) => h !== null) : [];
  country.ruler = {
    name: cleanName(r.name, country.ruler?.name ?? 'Sin nombre'),
    title: cleanName(r.title, 'Rey').slice(0, 20),
    age: intIn(r.age, 14, 110),
    traits: traits as Ruler['traits'],
    avatar: r.avatar,
    consort: r.consort ? cleanMember(r.consort) : null,
    heirs,
    // Lo que el rey no edita: dónde está y los reyes anteriores de la casa.
    ...(country.ruler?.king ? { king: country.ruler.king } : {}),
    ...(country.ruler?.ancestors ? { ancestors: country.ruler.ancestors } : {}),
    ...(typeof country.ruler?.health === 'number' ? { health: country.ruler.health } : {}),
    ...(typeof country.ruler?.stress === 'number' ? { stress: country.ruler.stress } : {}),
    ...(country.ruler?.wounds ? { wounds: country.ruler.wounds } : {}),
    ...(country.ruler?.journey ? { journey: country.ruler.journey } : {}),
  };
  scheduleSave();
}

/** El rey renombra una provincia suya o su ciudad (con coste si la partida ha empezado). */
export function renameProvince(p: { id: unknown; name?: unknown; city?: unknown }, actor: Actor) {
  const prov = needProvince(p?.id);
  const country = prov.countryId !== null ? countries.get(prov.countryId) : undefined;
  if (!actor.admin && (!country || country.ownerId !== actor.id)) throw new WorldError('Solo puedes renombrar provincias de tu reino.');
  if (p.name !== undefined && p.name !== prov.name) {
    if (country) chargeChange(country, 'provinceName', actor);
    prov.name = cleanName(p.name, prov.name);
  }
  if (p.city !== undefined && p.city !== prov.city) {
    if (country) chargeChange(country, 'cityName', actor);
    prov.city = cleanName(p.city, prov.city);
  }
  scheduleSave();
}

export function createProvince(): number {
  if (provinces.size >= LIMITS.maxProvinces) throw new WorldError('Demasiadas provincias.');
  const id = data.nextProvinceId++;
  provinces.set(id, {
    id,
    name: `Provincia ${id}`,
    countryId: null,
    population: 1000,
    happiness: 60,
    development: 1,
    buildings: { market: 0, barracks: 0, church: 0, walls: 0, port: 0 },
    culture: CULTURES[0].id,
    religion: RELIGIONS[0].id,
    city: `Ciudad ${id}`,
  });
  scheduleSave();
  return id;
}

export function updateProvince(p: ProvincePatch) {
  const prov = needProvince(p?.id);
  if (p.name !== undefined) prov.name = cleanName(p.name, prov.name);
  if (p.population !== undefined) prov.population = intIn(p.population, 0, LIMITS.maxPopulation);
  if (p.happiness !== undefined) prov.happiness = intIn(p.happiness, 0, 100);
  if (p.development !== undefined) prov.development = intIn(p.development, 1, 10);
  if (p.buildings !== undefined) prov.buildings = clampBuildings({ ...prov.buildings, ...p.buildings });
  if (p.culture !== undefined) {
    if (!isCulture(p.culture)) throw new WorldError('Cultura no válida.');
    prov.culture = p.culture;
  }
  if (p.religion !== undefined) {
    if (!isReligion(p.religion)) throw new WorldError('Religión no válida.');
    prov.religion = p.religion;
  }
  if (p.countryId !== undefined) setProvinceCountry(prov, p.countryId);
  scheduleSave();
}

function setProvinceCountry(prov: Province, countryId: unknown) {
  const newId = countryId === null ? null : needCountry(countryId).id;
  if (prov.countryId !== null && prov.countryId !== newId) {
    const old = countries.get(prov.countryId);
    if (old && old.capital === prov.id) old.capital = null;
  }
  prov.countryId = newId;
}

export function assignProvinces(ids: unknown, countryId: unknown) {
  if (!Array.isArray(ids) || ids.length > LIMITS.maxProvinces) throw new WorldError('Lista no válida.');
  const list = ids.map((id) => needProvince(id));
  for (const prov of list) setProvinceCountry(prov, countryId);
  scheduleSave();
}

export function mergeProvinces(keepId: unknown, removeId: unknown) {
  const keep = needProvince(keepId);
  const remove = needProvince(removeId);
  if (keep.id === remove.id) throw new WorldError('Elige dos provincias distintas.');
  for (let i = 0; i < MAP_CELLS; i++) if (provinceMap[i] === remove.id) provinceMap[i] = keep.id;
  // Población sumada; contento y desarrollo ponderados por población.
  const total = keep.population + remove.population || 1;
  keep.happiness = Math.round((keep.happiness * keep.population + remove.happiness * remove.population) / total);
  keep.development = Math.round((keep.development * keep.population + remove.development * remove.population) / total) || 1;
  keep.population = Math.min(LIMITS.maxPopulation, keep.population + remove.population);
  for (const b of Object.keys(keep.buildings) as (keyof Province['buildings'])[]) {
    keep.buildings[b] = Math.max(keep.buildings[b], remove.buildings[b]);
  }
  for (const c of countries.values()) if (c.capital === remove.id) c.capital = keep.countryId === c.id ? keep.id : null;
  provinces.delete(remove.id);
  scheduleSave();
}

export function splitProvince(id: unknown): number {
  const prov = needProvince(id);
  const cells: number[] = [];
  for (let i = 0; i < MAP_CELLS; i++) if (provinceMap[i] === prov.id) cells.push(i);
  if (cells.length < 2) throw new WorldError('La provincia es demasiado pequeña para dividirla.');
  if (provinces.size >= LIMITS.maxProvinces) throw new WorldError('Demasiadas provincias.');
  const { a, b } = splitCells(cells, Date.now() & 0x7fffffff);
  const newId = data.nextProvinceId++;
  for (const c of b) provinceMap[c] = newId;
  const share = b.length / cells.length;
  const popB = Math.round(prov.population * share);
  prov.population -= popB;
  provinces.set(newId, {
    ...prov,
    id: newId,
    name: `${prov.name} II`.slice(0, LIMITS.nameLen),
    city: cityName(Math.random),
    population: popB,
    buildings: { ...prov.buildings },
  });
  void a;
  scheduleSave();
  return newId;
}

export function deleteProvince(id: unknown) {
  const prov = needProvince(id);
  for (let i = 0; i < MAP_CELLS; i++) if (provinceMap[i] === prov.id) provinceMap[i] = 0;
  for (const c of countries.values()) if (c.capital === prov.id) c.capital = null;
  provinces.delete(prov.id);
  scheduleSave();
}

export function createCountry(): number {
  if (countries.size >= LIMITS.maxCountries) throw new WorldError('Demasiados países.');
  const id = data.nextCountryId++;
  countries.set(id, upgradeCountry({ id, name: `País ${id}`, color: COUNTRY_COLORS[(id - 1) % COUNTRY_COLORS.length] }));
  scheduleSave();
  return id;
}

/** Campos que el rey de un país puede cambiar él mismo. */
const KING_FIELDS = new Set(['id', 'name', 'flag', 'color', 'capital', 'culture', 'religion']);

/**
 * Cambia un país. El admin puede todo y gratis. El rey (ownerId) puede el
 * nombre, la bandera, el color, la capital, la cultura y la religión: gratis
 * antes de empezar la partida y, después, pagando lo que dice CHANGE_COSTS (la
 * capital, capitalMoveCost y unos turnos de descontento).
 */
export function updateCountry(c: CountryPatch, actor: Actor, free = false) {
  const country = needCountry(c?.id);
  const isKing = country.ownerId !== null && country.ownerId === actor.id;
  if (!actor.admin) {
    if (!isKing) throw new WorldError('Solo el rey de este país o el admin pueden cambiarlo.');
    const extra = Object.keys(c).filter((k) => !KING_FIELDS.has(k) && (c as unknown as Record<string, unknown>)[k] !== undefined);
    if (extra.length) throw new WorldError('Eso solo lo puede cambiar el admin.');
  }
  // 1) Validar todo antes de cobrar nada.
  const name = c.name !== undefined ? cleanName(c.name, country.name) : undefined;
  if (c.color !== undefined) {
    if (!isValidColor(c.color)) throw new WorldError('Color no válido.');
    const taken = [...countries.values()].some((o) => o.id !== country.id && o.color.toLowerCase() === c.color!.toLowerCase());
    if (taken && !actor.admin) throw new WorldError('Ese color ya lo usa otro reino.');
  }
  if (c.flag !== undefined && !isValidFlag(c.flag)) throw new WorldError('Bandera no válida.');
  if (c.culture !== undefined && !isCulture(c.culture)) throw new WorldError('Cultura no válida.');
  if (c.religion !== undefined && !isReligion(c.religion)) throw new WorldError('Religión no válida.');
  let capitalProv: Province | null | undefined;
  if (c.capital !== undefined && c.capital !== country.capital) {
    if (c.capital === null) {
      if (!actor.admin) throw new WorldError('Un rey no puede quedarse sin capital.');
      capitalProv = null;
    } else {
      capitalProv = needProvince(c.capital);
      if (capitalProv.countryId !== country.id) throw new WorldError('La capital tiene que ser una provincia de tu país.');
    }
  }
  if (c.ownerId !== undefined && c.ownerId !== null && (typeof c.ownerId !== 'string' || !getUser(c.ownerId))) {
    throw new WorldError('Ese jugador no existe.');
  }
  // 2) Comprobar que llega el oro para todo junto y cobrarlo.
  if (meta.started && !actor.admin && !free) {
    const kinds: ChangeKind[] = [];
    if (name !== undefined && name !== country.name) kinds.push('countryName');
    if (c.flag !== undefined && c.flag !== country.flag) kinds.push('flag');
    if (c.color !== undefined && c.color.toLowerCase() !== country.color) kinds.push('color');
    if (c.culture !== undefined && c.culture !== country.culture) kinds.push('culture');
    if (c.religion !== undefined && c.religion !== country.religion) kinds.push('religion');
    const capCost = capitalProv && country.capital !== null ? capitalMoveCost(capitalProv) : 0;
    const total = kinds.reduce((s, k) => s + CHANGE_COSTS[k].gold, 0) + capCost;
    if (country.treasury < total) throw new WorldError(`Esos cambios cuestan ${total} de oro y tienes ${country.treasury}.`);
    for (const k of kinds) chargeChange(country, k, actor);
    if (capCost) {
      country.treasury -= capCost;
      country.capitalPenaltyTurns = RULES.capitalMovePenaltyTurns;
      for (const p of provinces.values()) {
        if (p.countryId === country.id) p.happiness = Math.max(0, p.happiness + RULES.capitalMovePenalty);
      }
    }
  }
  // 3) Aplicar.
  if (name !== undefined) country.name = name;
  if (c.color !== undefined) country.color = c.color.toLowerCase();
  if (c.flag !== undefined) country.flag = c.flag;
  if (c.culture !== undefined) country.culture = c.culture;
  if (c.religion !== undefined) country.religion = c.religion;
  if (c.treasury !== undefined) country.treasury = intIn(c.treasury, 0, LIMITS.maxTreasury);
  if (capitalProv !== undefined) country.capital = capitalProv ? capitalProv.id : null;
  if (c.ownerId !== undefined) setOwner(country, c.ownerId);
  scheduleSave();
}

/**
 * Sustituye el mapa por uno importado de Azgaar. Los países actuales se
 * conservan (sin provincias); con `createCountries`, cada estado de Azgaar se
 * convierte además en un país nuevo sin rey.
 */
export function applyAzgaar(r: AzgaarResult, createCountries: boolean) {
  terrain.set(r.terrain);
  provinceMap.set(r.provinceMap);
  edges.set(r.edges);
  provinces.clear();
  for (const p of r.provinces) provinces.set(p.id, p);
  data.nextProvinceId = r.provinces.reduce((m, p) => Math.max(m, p.id), 0) + 1;
  for (const c of countries.values()) c.capital = null;
  let created = 0;
  if (createCountries) {
    for (const { state, provinceIds } of r.states) {
      if (countries.size >= LIMITS.maxCountries) break;
      const id = data.nextCountryId++;
      const c = upgradeCountry({ id, name: state.name, color: state.color });
      c.culture = state.culture;
      c.religion = state.religion;
      c.capital = state.capitalProvince;
      countries.set(id, c);
      for (const pid of provinceIds) {
        const p = provinces.get(pid);
        if (p) p.countryId = id;
      }
      created++;
    }
  }
  syncLists();
  scheduleSave();
  return created;
}

export function deleteCountry(id: unknown) {
  const country = needCountry(id);
  for (const p of provinces.values()) if (p.countryId === country.id) p.countryId = null;
  countries.delete(country.id);
  scheduleSave();
}

loadWorld();
