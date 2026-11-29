// Lote de inicio de cada reino según su historia: cada uno fuerte en algo
// (guerra, mar, comercio, fe o murallas) y todos con el mismo poder total; el
// oro completa lo que falta para igualarlos.
import { armySize, BUILDING_COST, emptyShips, emptyUnits, itemDef, type Country } from '@risk/shared';
import { worldState } from './world.js';
import { loreOf } from './lore.js';
import { isCoastal, zonesOfProvince } from './naval.js';
import { giveItem, randomItemId } from './items.js';

export const KITS = {
  militar: { name: 'Tradición guerrera', desc: 'Guardia Real, cuartel en la capital y un arma legendaria.' },
  naval: { name: 'Potencia naval', desc: 'Una armada con galeones y galeras, puerto y un portulano.' },
  mercantil: { name: 'Casa de comercio', desc: 'Mercados en sus mejores ciudades, joyas y más oro.' },
  devoto: { name: 'Reino devoto', desc: 'Iglesias en sus provincias y una reliquia sagrada.' },
  fortificado: { name: 'Reino fortificado', desc: 'Fortalezas en la capital y la frontera, y una reliquia.' },
} as const;
export type KitId = keyof typeof KITS;

/** Valor en oro de lo que ya tiene (ejércitos de su historia y flotas). */
function powerOf(c: Country): number {
  const st = worldState();
  const men = (st.data.armies ?? []).filter((a) => a.countryId === c.id).reduce((s, a) => s + armySize(a.units), 0);
  return c.treasury + men * 0.3;
}

/** Cuánto encaja cada lote con la historia y las tierras de un reino. */
function kitScores(c: Country): Record<KitId, number> {
  const l = loreOf(c);
  const f = (l.focus + ' ' + l.history.slice(0, 800)).toLowerCase();
  const st = worldState();
  const own = [...st.provinces.values()].filter((p) => p.countryId === c.id);
  const coastal = own.filter((p) => isCoastal(p.id)).length / Math.max(1, own.length);
  const kw = (re: RegExp) => (f.match(re) ?? []).length;
  const men = (st.data.armies ?? []).filter((a) => a.countryId === c.id).reduce((s2, a) => s2 + armySize(a.units), 0);
  return {
    naval: coastal * 4 + kw(/(mar|mares|naval|naves|navegantes?|flotas?|puertos?|corsarios?|marinos?)/g),
    militar: men / 2500 + kw(/(guerra|guerras|bélic[ao]s?|conquistas?|espadas?|militar|huestes?|tercios?|batallas?)/g),
    mercantil: kw(/(comercio|mercaderes|mercados?|oro|banca|riquezas?|gremios?|plata|ferias?)/g) + (own.length > 25 ? 1 : 0),
    devoto: kw(/(fe|dios|dioses|sagrad[ao]s?|sant[oa]s?|iglesias?|religión|devoci[oó]n|divin[ao]|templos?|monjes?)/g),
    fortificado: kw(/(murallas?|fortalezas?|castillos?|asedios?|defensa|frontera)/g) + 0.5,
  };
}

/** Reparte lotes según la historia, sin que todos acaben con el mismo. */
function assignKits(kings: Country[]): Map<number, KitId> {
  const cap = Math.max(1, Math.ceil(kings.length / 5));
  const pairs: [number, Country, KitId][] = [];
  for (const c of kings) for (const [k, v] of Object.entries(kitScores(c))) pairs.push([v + Math.random() * 0.1, c, k as KitId]);
  pairs.sort((x, y) => y[0] - x[0]);
  const out = new Map<number, KitId>();
  const used = new Map<KitId, number>();
  for (const [, c, k] of pairs) {
    if (out.has(c.id) || (used.get(k) ?? 0) >= cap) continue;
    out.set(c.id, k);
    used.set(k, (used.get(k) ?? 0) + 1);
  }
  return out;
}

/** Da a cada reino con rey su lote de inicio (una sola vez por partida). */
export function grantStartKits() {
  const st = worldState();
  const kings = [...st.countries.values()].filter((c) => c.ownerId && c.capital !== null);
  if (!kings.length) return;
  const rand = Math.random;
  const spent = new Map<number, number>();
  const chosen = assignKits(kings.filter((c) => !c.startKit));
  for (const c of kings) {
    if (c.startKit) continue;
    const kit = chosen.get(c.id) ?? 'fortificado';
    c.startKit = kit;
    const cap = st.provinces.get(c.capital!)!;
    const own = [...st.provinces.values()].filter((p) => p.countryId === c.id).sort((a, b) => b.population - a.population);
    let value = 0;
    const build = (p: typeof cap | undefined, b: keyof typeof BUILDING_COST) => {
      if (!p || p.buildings[b]) return;
      p.buildings[b] = 1;
      value += BUILDING_COST[b];
    };
    const item = (id: string) => {
      giveItem(c, id, 'Herencia de la Corona');
      value += itemDef(id)!.price;
    };
    const fleet = (galleons: number, galleys: number, name: string) => {
      const zone = own.map((p) => zonesOfProvince(p.id)[0]).find(Boolean);
      if (!zone) return;
      const d = st.data as unknown as { fleets: { id: number; countryId: number; zone: number; name: string; admiral: { name: string; trait: string }; ships: ReturnType<typeof emptyShips>; morale: number; cargo: unknown[] }[]; nextFleetId: number };
      d.fleets ??= [];
      d.nextFleetId ??= 1;
      const ships = emptyShips();
      ships.galleon = galleons;
      ships.galley = galleys;
      d.fleets.push({ id: d.nextFleetId++, countryId: c.id, zone: zone.id, name: `${name} de ${c.name}`.slice(0, 40), admiral: { name: 'Almirante de la Corona', trait: 'cauteloso' }, ships, morale: 75, cargo: [] });
      value += galleons * 120 + galleys * 60;
    };
    switch (kit) {
      case 'militar': {
        const units = emptyUnits();
        units.infantry = 1200;
        units.cavalry = 300;
        st.data.armies!.push({ id: st.data.nextArmyId!++, countryId: c.id, province: cap.id, name: `Guardia Real de ${c.name}`.slice(0, 40), general: { name: c.ruler ? `${c.ruler.title} ${c.ruler.name}` : 'El Condestable', trait: 'agresivo' }, units, morale: 85 });
        value += 1500 * 0.3;
        build(cap, 'barracks');
        item(randomItemId(rand, ['arma']));
        break;
      }
      case 'naval':
        fleet(4, 4, 'Armada Real');
        build(own.find((p) => isCoastal(p.id)), 'port');
        item('carta-mares');
        break;
      case 'mercantil':
        build(cap, 'market');
        build(own[1], 'market');
        item(randomItemId(rand, ['joya']));
        item(randomItemId(rand, ['joya']));
        break;
      case 'devoto':
        for (const p of own.slice(0, 3)) build(p, 'church');
        item(randomItemId(rand, ['reliquia']));
        break;
      case 'fortificado': {
        build(cap, 'walls');
        build(own.find((p) => p.id !== cap.id), 'walls');
        item('corona-hierro');
        break;
      }
    }
    // Los reinos con costa y otro lote reciben al menos un par de galeras.
    if (kit !== 'naval' && own.some((p) => isCoastal(p.id))) fleet(0, 2, 'Escuadra');
    spent.set(c.id, value);
  }
  // Igualar: el oro completa hasta el reino más poderoso, más 300 para todos.
  const totals = kings.map((c) => powerOf(c) + (spent.get(c.id) ?? 0));
  const top = Math.max(...totals);
  kings.forEach((c, i) => {
    c.treasury = Math.round(c.treasury + (top - totals[i]) + 300);
  });
  st.save();
  console.log(`[inicio] Lotes de inicio repartidos a ${kings.length} reinos.`);
}

/**
 * Partidas que empezaron antes de que existieran los lotes: si la partida está
 * en su primer año y nadie tiene lote, se reparten ahora (una sola vez).
 */
export function catchUpStartKits(startYear: number) {
  const st = worldState();
  if (!st.meta.started || st.data.turn!.year !== startYear) return;
  if ([...st.countries.values()].some((c) => c.startKit)) return;
  grantStartKits();
}
