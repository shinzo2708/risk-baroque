// Escenas del mapa: cada acción resuelta por el Máster deja sus escenas en el
// mapa (banquetes, obras, campamentos, peste, migraciones…). Las secretas
// (espionaje, conspiraciones) solo las ve su rey y el admin. Las migraciones
// además mueven gente de verdad de unas provincias a otras.
import { defaultYears, sceneDef, SCENE_IDS, type Country, type MapMark, type MasterEffects, type PublicUser, type SceneId, type SceneOrder } from '@risk/shared';
import { worldState } from './world.js';
import { provinceAdjacency } from './turns.js';
import { sceneDeed } from './powers.js';

type Data = ReturnType<typeof worldState>['data'] & { marks?: MapMark[]; nextMarkId?: number };

function data(): Data {
  const d = worldState().data as Data;
  d.marks ??= [];
  d.nextMarkId ??= 1;
  return d;
}

/** Las escenas que se ven este año (sin las caducadas). */
export function activeMarks(): MapMark[] {
  const year = worldState().data.turn?.year ?? 0;
  return data().marks!.filter((m) => m.fromYear <= year && (m.untilYear === null || m.untilYear >= year));
}

/** Lo que ve cada jugador: todo menos lo secreto de otros reinos. */
export function marksFor(user: PublicUser): MapMark[] {
  if (user.role === 'admin') return activeMarks();
  const mine = [...worldState().countries.values()].find((c) => c.ownerId === user.id)?.id;
  return activeMarks().filter((m) => !m.secret || m.country === mine);
}

/** Validación de las escenas que pide el Máster (o la IA). */
export function sanitizeScenes(raw: unknown, countryId?: number): SceneOrder[] {
  const st = worldState();
  return (Array.isArray(raw) ? raw : [])
    .filter((o) => o && SCENE_IDS.includes(o.scene))
    .slice(0, 4)
    .map((o) => {
      const out: SceneOrder = { scene: o.scene as SceneId };
      if (typeof o.province === 'number' && st.provinces.has(o.province)) out.province = o.province;
      if (typeof o.realm === 'number' && st.countries.has(o.realm) && o.realm !== countryId) out.realm = o.realm;
      if (typeof o.intensity === 'number') out.intensity = Math.max(1, Math.min(3, Math.round(o.intensity)));
      if (typeof o.years === 'number') out.years = Math.max(1, Math.min(20, Math.round(o.years)));
      return out;
    });
}

/** Provincias propias que tocan la frontera (con un reino concreto, si se da). */
function borderProvinces(c: Country, realm?: number): number[] {
  const st = worldState();
  const adj = provinceAdjacency();
  const own = [...st.provinces.values()].filter((p) => p.countryId === c.id);
  return own
    .filter((p) => [...(adj.get(p.id)?.keys() ?? [])].some((q) => {
      const o = st.provinces.get(q)?.countryId ?? null;
      return o !== c.id && (realm === undefined || o === realm);
    }))
    .map((p) => p.id);
}

/** Dónde poner una escena: la provincia pedida, la frontera (migraciones) o la capital. */
function placeFor(c: Country, o: SceneOrder): number | null {
  const st = worldState();
  if (o.province !== undefined && st.provinces.get(o.province)) return o.province;
  // Los espías y las conspiraciones ocurren en el reino al que apuntan.
  if ((o.scene === 'espionaje' || o.scene === 'conspiracion') && o.realm !== undefined) {
    const cap = st.countries.get(o.realm)?.capital;
    if (cap != null) return cap;
  }
  if (['inmigracion', 'emigracion', 'refugiados', 'mercado'].includes(o.scene)) {
    const b = borderProvinces(c, o.realm);
    if (b.length) return b[Math.floor(Math.random() * b.length)];
  }
  return c.capital ?? [...st.provinces.values()].find((p) => p.countryId === c.id)?.id ?? null;
}

/** Al aplicar la acción: las escenas entran en el mapa desde el año que empieza. */
export function addMarks(c: Country, e: MasterEffects, label: string, resolvedYear: number) {
  const d = data();
  for (const o of e.scenes ?? []) {
    sceneDeed(c, o.scene);
    const province = placeFor(c, o);
    if (province === null) continue;
    const years = o.years ?? defaultYears(o.scene);
    d.marks!.push({
      id: d.nextMarkId!++,
      country: c.id,
      province,
      scene: o.scene,
      ...(o.realm !== undefined ? { realm: o.realm } : {}),
      intensity: o.intensity ?? 2,
      fromYear: resolvedYear + 1,
      untilYear: years === null ? null : resolvedYear + years,
      label: label.slice(0, 120),
      ...(sceneDef(o.scene)?.secret ? { secret: true } : {}),
    });
  }
  // Se borran las caducadas hace tiempo para no acumular.
  const year = worldState().data.turn?.year ?? resolvedYear;
  d.marks = d.marks!.filter((m) => m.untilYear === null || m.untilYear >= year - 2);
  worldState().save();
}

/**
 * Migración: gente que llega (amount > 0) desde los reinos vecinos (o el que se
 * nombre) a las provincias de frontera, o que se marcha (amount < 0).
 */
export function applyMigration(c: Country, m: NonNullable<MasterEffects['migration']>) {
  const st = worldState();
  const adj = provinceAdjacency();
  const ownBorder = borderProvinces(c, m.realm);
  if (!ownBorder.length || !m.amount) return;
  // Provincias del otro lado de la frontera.
  const other = new Set<number>();
  for (const p of ownBorder) for (const q of adj.get(p)?.keys() ?? []) {
    const o = st.provinces.get(q)?.countryId ?? null;
    if (o !== null && o !== c.id && (m.realm === undefined || o === m.realm)) other.add(q);
  }
  const from = m.amount > 0 ? [...other] : ownBorder;
  const to = m.amount > 0 ? ownBorder : [...other];
  if (!from.length || !to.length) return;
  let left = Math.abs(m.amount);
  // Nadie se lleva más del 5 % de una provincia.
  for (const id of from) {
    const p = st.provinces.get(id)!;
    const take = Math.min(Math.round(p.population * 0.05), Math.ceil(Math.abs(m.amount) / from.length), left);
    p.population -= take;
    left -= take;
    const dest = st.provinces.get(to[Math.floor(Math.random() * to.length)])!;
    dest.population += take;
  }
}
