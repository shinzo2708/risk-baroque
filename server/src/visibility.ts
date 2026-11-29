// Lo que cada rey ve de los ejércitos ajenos.
// - Los suyos y los de sus aliados: todo.
// - Los que están en sus tierras o junto a su frontera: todo (los ven sus vigías).
// - Si su maestro espía es hábil (7+) y leal: todo.
// - El resto: el estandarte y "unos 5.000 hombres", sin tipos ni general.
// - Las marchas ocultas no se ven salvo que pisen sus tierras.
// El admin lo ve todo.
import { armySize, emptyUnits, type Army, type PublicUser } from '@risk/shared';
import { WorldError, worldState } from './world.js';
import { provinceAdjacency } from './turns.js';
import { treatiesBetween } from './diplomacy.js';

/** "Unos 500", "unos 1.000", "unos 5.000": de lejos no se cuentan las lanzas. */
const approxMen = (n: number) => (n < 1500 ? Math.max(500, Math.round(n / 500) * 500) : Math.round(n / 1000) * 1000);

/**
 * Niebla de guerra: lo que ve un rey son sus tierras, las de sus aliados y dos
 * provincias más allá. Null = lo ve todo (admin, sin reino o antes de empezar).
 */
export function visibleProvinces(user: PublicUser): Set<number> | null {
  const st = worldState();
  if (user.role === 'admin' || !st.meta.started) return null;
  const me = [...st.countries.values()].find((c) => c.ownerId === user.id);
  if (!me) return null;
  const friends = new Set([me.id, ...[...st.countries.keys()].filter((id) => id !== me.id && treatiesBetween(me.id, id).some((t) => t.kind === 'alliance'))]);
  const seen = new Set<number>();
  let frontier: number[] = [];
  for (const p of st.provinces.values()) if (p.countryId !== null && friends.has(p.countryId)) {
    seen.add(p.id);
    frontier.push(p.id);
  }
  // Donde está el rey (viajando) también se ve.
  const k = me.ruler?.king?.location;
  if (typeof k === 'number' && !seen.has(k)) {
    seen.add(k);
    frontier.push(k);
  }
  const adj = provinceAdjacency();
  for (let step = 0; step < 2; step++) {
    const next: number[] = [];
    for (const p of frontier) for (const q of adj.get(p)?.keys() ?? []) if (!seen.has(q)) {
      seen.add(q);
      next.push(q);
    }
    frontier = next;
  }
  return seen;
}

export function armiesFor(user: PublicUser): Army[] {
  const st = worldState();
  const all = st.data.armies ?? [];
  if (user.role === 'admin') return all;
  const me = [...st.countries.values()].find((c) => c.ownerId === user.id);
  const own = new Set<number>();
  const near = new Set<number>();
  if (me) {
    for (const p of st.provinces.values()) if (p.countryId === me.id) own.add(p.id);
    const adj = provinceAdjacency();
    for (const p of own) for (const q of adj.get(p)?.keys() ?? []) near.add(q);
  }
  const spy = me?.court?.council.find((x) => x.role === 'spymaster');
  // Con la Red de Confidentes (mapa) se ve todo durante un tiempo.
  const confidants = !!me && (me.spyAllUntil ?? 0) >= st.data.turn!.year;
  const goodSpy = (!!spy && spy.skill >= 7 && spy.loyalty >= 50) || confidants;
  const fog = confidants ? null : visibleProvinces(user);
  const out: Army[] = [];
  for (const a of all) {
    if (me && a.countryId === me.id) {
      out.push(a);
      continue;
    }
    const { route: _r, ...pub } = a;
    void _r;
    if (a.hidden) {
      // Una marcha oculta solo se ve si entra en las tierras de quien mira.
      if (own.has(a.province)) out.push({ ...pub, hidden: false });
      continue;
    }
    const allied = !!me && treatiesBetween(me.id, a.countryId).some((t) => t.kind === 'alliance');
    if (allied || own.has(a.province) || near.has(a.province) || goodSpy) {
      out.push(pub);
      continue;
    }
    // Entre la niebla no se ve nada, salvo que el espía sea bueno.
    if (fog && !fog.has(a.province)) continue;
    const units = emptyUnits();
    units.infantry = approxMen(armySize(a.units));
    out.push({ id: a.id, countryId: a.countryId, province: a.province, name: `Tropas de ${st.countries.get(a.countryId)?.name ?? 'un reino'}`, general: { name: '—', trait: 'prudente' }, units, morale: 0, approx: true });
  }
  return out;
}

/** El admin oculta o revela un ejército desde la Mesa del Máster. */
export function setArmyHidden(id: unknown, hidden: unknown) {
  const a = worldState().data.armies?.find((x) => x.id === id);
  if (!a) throw new WorldError('Ese ejército no existe.');
  a.hidden = hidden === true;
  worldState().save();
}
