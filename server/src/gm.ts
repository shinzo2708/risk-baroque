// Ojo del Máster: todo lo que pasa en el mundo (para el admin) y sus poderes
// sobre el mapa; también la historia del mapa año a año, el clima y los bienes.
import {
  armySize,
  armyUpkeep,
  emptyUnits,
  EVENTS,
  kingdomGoods,
  provinceAreas,
  provinceGoods,
  provinceIncome,
  revoltRisk,
  rollWeather,
  WEATHERS,
  type GmOverview,
  type GoodId,
  type HistoryFrame,
  type WeatherId,
  type WeatherState,
} from '@risk/shared';
import { db } from './db.js';
import { addSnapshotHook, assignProvinces, WorldError, worldState } from './world.js';
import { armyName, newGeneral } from './turns.js';
import { diplomacyState } from './diplomacy.js';
import { readAction } from './lore.js';

type Data = { weather?: WeatherState; spotted?: GmOverview['spotted']; events?: { uid: number; def: string; year: number; countryId: number | null; province: number | null; choice: string | null; votes: Record<string, string> }[]; nextEventUid?: number };
const data = () => worldState().data as unknown as Data;

// --- bienes (cacheados mientras no cambie el mapa) ---

let goodsCache: { key: string; goods: Map<number, GoodId> } | null = null;
export function goodsNow(): Map<number, GoodId> {
  const { terrain, provinceMap } = worldState();
  let h = 0;
  for (let i = 0; i < provinceMap.length; i += 5) h = (h * 31 + provinceMap[i] * 3 + terrain[i]) | 0;
  const key = String(h);
  if (goodsCache?.key !== key) goodsCache = { key, goods: provinceGoods(terrain, provinceMap) };
  return goodsCache.goods;
}

export function tradePartners(countryId: number): number[] {
  return diplomacyState()
    .treaties.filter((t) => t.kind === 'trade' && (t.a === countryId || t.b === countryId))
    .map((t) => (t.a === countryId ? t.b : t.a));
}

export function goodsGoldOf(countryId: number): number {
  const st = worldState();
  return kingdomGoods(countryId, st.provinces.values(), goodsNow(), tradePartners(countryId)).gold;
}

// --- clima ---

export function weatherOf(countryId: number): WeatherId {
  const w = data().weather;
  return (w && w.year === worldState().data.turn!.year ? w.byCountry[countryId] : undefined) ?? 'normal';
}

/** Clima del año que empieza (se llama al resolver el año). */
export function rollYearWeather(year: number, rand: () => number) {
  const st = worldState();
  data().weather = { year, byCountry: rollWeather([...st.countries.keys()], rand) };
}

/** Noticias del clima del año que se resuelve, para la Gaceta. */
export function weatherNews(): { title: string; lines: string[]; countries: number[] }[] {
  const st = worldState();
  const out: { title: string; lines: string[]; countries: number[] }[] = [];
  for (const c of st.countries.values()) {
    const w = weatherOf(c.id);
    if (w === 'normal' || !c.ownerId) continue;
    out.push({ title: `${WEATHERS[w].icon} ${WEATHERS[w].name} en ${c.name}`, lines: [WEATHERS[w].desc], countries: [c.id] });
  }
  return out;
}

addSnapshotHook(() => {
  const w = data().weather;
  return w ? { weather: w } : {};
});

// --- vista del Máster ---

export function gmOverview(): GmOverview {
  const st = worldState();
  const areas = provinceAreas(st.terrain, st.provinceMap);
  const year = st.data.turn!.year;
  const armies = st.data.armies ?? [];
  const kingdoms = [...st.countries.values()].map((c) => {
    const own = [...st.provinces.values()].filter((p) => p.countryId === c.id);
    const mine = armies.filter((a) => a.countryId === c.id);
    return {
      id: c.id,
      name: c.name,
      king: c.ruler ? `${c.ruler.title} ${c.ruler.name}` : '—',
      owner: c.ownerId,
      treasury: Math.floor(c.treasury),
      income: Math.round(own.reduce((s, p) => s + provinceIncome(p, areas.get(p.id), c), 0)),
      upkeep: Math.round(mine.reduce((s, a) => s + armyUpkeep(a), 0)),
      goodsGold: goodsGoldOf(c.id),
      men: mine.reduce((s, a) => s + armySize(a.units), 0),
      armies: mine.length,
      provinces: own.length,
      actionSent: !!readAction(c.id, year),
      ready: st.data.turn!.ready.includes(c.id),
      weather: weatherOf(c.id),
    };
  });
  const revolt: [number, number][] = [];
  for (const p of st.provinces.values()) if (p.countryId !== null) revolt.push([p.id, Math.round(revoltRisk(p).revolt * 100) / 100]);
  return {
    year,
    kingdoms,
    orders: st.data.orders ?? {},
    spotted: data().spotted ?? [],
    revolt,
    eventDefs: EVENTS.filter((e) => e.scope === 'country').map((e) => ({ id: e.id, title: e.title.replace(/\{[a-z]+\}/g, '…') })),
  };
}

// --- poderes del Máster ---

function needArmy(id: unknown) {
  const a = worldState().data.armies?.find((x) => x.id === id);
  if (!a) throw new WorldError('Ese ejército no existe.');
  return a;
}
function needProvince(id: unknown) {
  const p = typeof id === 'number' ? worldState().provinces.get(id) : undefined;
  if (!p) throw new WorldError('Esa provincia no existe.');
  return p;
}

/** El Máster pone un ejército en otra provincia al momento (sin marcha). */
export function gmMoveArmy(id: unknown, province: unknown) {
  const a = needArmy(id);
  a.province = needProvince(province).id;
  a.route = [];
  worldState().save();
}

export function gmCreateArmy(country: unknown, province: unknown, men: unknown) {
  const st = worldState();
  const c = typeof country === 'number' ? st.countries.get(country) : undefined;
  if (!c) throw new WorldError('Ese reino no existe.');
  const p = needProvince(province);
  const n = typeof men === 'number' && Number.isFinite(men) ? Math.max(100, Math.min(100_000, Math.round(men / 100) * 100)) : 1000;
  const units = emptyUnits();
  units.infantry = n;
  const armies = st.data.armies!;
  armies.push({ id: st.data.nextArmyId!++, countryId: c.id, province: p.id, name: armyName(armies.filter((x) => x.countryId === c.id).length, p.name, Math.random), general: newGeneral(Math.random), units, morale: 70 });
  st.save();
}

export function gmDeleteArmy(id: unknown) {
  const st = worldState();
  const a = needArmy(id);
  st.data.armies!.splice(st.data.armies!.indexOf(a), 1);
  st.save();
}

export function gmSetOwner(province: unknown, country: unknown) {
  needProvince(province);
  if (country !== null && !(typeof country === 'number' && worldState().countries.has(country))) throw new WorldError('Ese reino no existe.');
  assignProvinces([province], country);
}

export function gmGold(country: unknown, delta: unknown) {
  const st = worldState();
  const c = typeof country === 'number' ? st.countries.get(country) : undefined;
  if (!c) throw new WorldError('Ese reino no existe.');
  if (typeof delta !== 'number' || !Number.isFinite(delta)) throw new WorldError('Cantidad no válida.');
  c.treasury = Math.max(0, Math.round((c.treasury + delta) * 10) / 10);
  st.save();
}

/** El Máster lanza un suceso en una provincia: le llega al rey de esa provincia. */
export function gmEvent(province: unknown, def: unknown) {
  const st = worldState();
  const p = needProvince(province);
  const d = EVENTS.find((e) => e.id === def && e.scope === 'country');
  if (!d) throw new WorldError('Ese suceso no existe.');
  if (p.countryId === null) throw new WorldError('Esa provincia no tiene reino.');
  const dd = data();
  dd.nextEventUid ??= 1;
  dd.events ??= [];
  dd.events.push({ uid: dd.nextEventUid++, def: d.id, year: st.data.turn!.year, countryId: p.countryId, province: p.id, choice: null, votes: {} });
  st.save();
}

// --- historia del mapa ---

export function historyYears(): number[] {
  return (db.prepare('SELECT year FROM world_history ORDER BY year').all() as { year: number }[]).map((r) => r.year);
}

export function historyOwners(year: unknown): HistoryFrame {
  if (typeof year !== 'number') throw new WorldError('Año no válido.');
  const row = db.prepare('SELECT data FROM world_history WHERE year = ?').get(year) as { data: string } | undefined;
  if (!row) throw new WorldError('No hay mapa guardado de ese año.');
  const d = JSON.parse(row.data) as { provinces: { id: number; name: string; countryId: number | null }[]; countries: { id: number; name: string; color: string }[]; marks?: { province: number; scene: string; country: number; fromYear: number; untilYear: number | null; secret?: boolean }[] };
  // Lo que cambió respecto al año anterior.
  const prevRow = db.prepare('SELECT data FROM world_history WHERE year < ? ORDER BY year DESC LIMIT 1').get(year) as { data: string } | undefined;
  const prev = prevRow ? new Map((JSON.parse(prevRow.data).provinces as { id: number; countryId: number | null }[]).map((p) => [p.id, p.countryId])) : null;
  const conquests = prev ? d.provinces.filter((p) => prev.has(p.id) && prev.get(p.id) !== p.countryId).map((p) => ({ province: p.id, to: p.countryId })) : [];
  // Batallas y titulares, de la Gaceta de ese año.
  const g = db.prepare('SELECT data FROM gazettes WHERE year = ?').get(year) as { data: string } | undefined;
  const arts = g ? (JSON.parse(g.data).articles as { kind: string; title: string; countries: number[] }[]) : [];
  const byName = new Map(d.provinces.map((p) => [p.name, p.id]));
  const battles: { province: number; winner: number | null; title: string }[] = [];
  for (const a of arts) {
    if (a.kind !== 'battle') continue;
    const m = / en (.+)$/.exec(a.title);
    const pid = m ? byName.get(m[1]) : undefined;
    if (pid === undefined) continue;
    battles.push({ province: pid, winner: (a.title.startsWith('Victoria') ? a.countries[0] : a.countries[1]) ?? null, title: a.title });
  }
  const scenes = (d.marks ?? []).filter((m) => !m.secret && m.fromYear <= year && (m.untilYear === null || m.untilYear >= year)).map((m) => ({ province: m.province, scene: m.scene as import('@risk/shared').SceneId, country: m.country }));
  const pick = ['conquest', 'battle', 'threat', 'master', 'church', 'event'];
  const headlines = arts.filter((a) => pick.includes(a.kind)).sort((a, b) => pick.indexOf(a.kind) - pick.indexOf(b.kind)).slice(0, 3).map((a) => a.title);
  return { year, owners: d.provinces.map((p) => [p.id, p.countryId]), countries: d.countries.map((c) => ({ id: c.id, name: c.name, color: c.color })), battles, conquests, scenes, headlines };
}
