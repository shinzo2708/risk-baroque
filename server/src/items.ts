// Inventario de los reyes: dar, comprar al mercader, usar, regalar, vender y
// equipar armas legendarias; botín de batallas, hallazgos en sucesos, bonos de
// las reliquias y lo que da el Máster.
import { discoverMotive } from './objectives.js';
import { armySize, itemDef, ITEMS, relicBonuses, type Country, type InventoryItem, type ItemKind } from '@risk/shared';
import { WorldError, worldState } from './world.js';
import { addNews } from './diplomacy.js';
import { explored } from './naval.js';
import { seaZones } from './naval.js';

type Data = { nextItemUid?: number; orders?: Record<string, unknown> };
const data = () => worldState().data as unknown as Data;

function own(userId: string): Country {
  const c = [...worldState().countries.values()].find((x) => x.ownerId === userId);
  if (!c) throw new WorldError('No tienes reino.');
  return c;
}

function needItem(c: Country, uid: unknown): InventoryItem {
  const it = (c.inventory ?? []).find((x) => x.uid === uid);
  if (!it) throw new WorldError('Ese objeto no está en tu inventario.');
  return it;
}

export function giveItem(c: Country, id: string, from: string) {
  if (!itemDef(id)) return;
  const d = data();
  d.nextItemUid ??= 1;
  c.inventory ??= [];
  c.inventory.push({ uid: d.nextItemUid++, id, equippedTo: null, from });
}

export function randomItemId(rand: () => number, kinds?: ItemKind[]): string {
  const pool = kinds ? ITEMS.filter((i) => kinds.includes(i.kind)) : ITEMS;
  return pool[Math.floor(rand() * pool.length)].id;
}

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** El mercader del año: cuatro objetos distintos, iguales para todos. */
export function merchantStock(): { id: string; price: number }[] {
  const year = worldState().data.turn!.year;
  const r = seeded(year * 7919);
  const ids = new Set<string>();
  while (ids.size < 4) ids.add(randomItemId(r));
  return [...ids].map((id) => ({ id, price: itemDef(id)!.price }));
}

export function buyItem(userId: string, id: unknown) {
  const c = own(userId);
  if (!worldState().meta.started) throw new WorldError('El mercader llega cuando empieza la partida.');
  const offer = merchantStock().find((o) => o.id === id);
  if (!offer) throw new WorldError('El mercader no tiene eso este año.');
  const bought = (c.inventory ?? []).some((x) => x.id === offer.id && x.from === `Mercader (${worldState().data.turn!.year})`);
  if (bought) throw new WorldError('Ya le compraste eso al mercader este año.');
  if (c.treasury < offer.price) throw new WorldError(`Cuesta ${offer.price} de oro y tienes ${Math.floor(c.treasury)}.`);
  c.treasury = Math.round((c.treasury - offer.price) * 10) / 10;
  giveItem(c, offer.id, `Mercader (${worldState().data.turn!.year})`);
  worldState().save();
}

export function sellItem(userId: string, uid: unknown) {
  const c = own(userId);
  const it = needItem(c, uid);
  unequip(it);
  const d = itemDef(it.id)!;
  c.inventory = c.inventory!.filter((x) => x !== it);
  c.treasury = Math.round((c.treasury + d.price / 2) * 10) / 10;
  worldState().save();
}

function unequip(it: InventoryItem) {
  if (it.equippedTo == null) return;
  const a = worldState().data.armies?.find((x) => x.id === it.equippedTo);
  if (a && a.weapon === it.id) delete a.weapon;
  it.equippedTo = null;
}

/** Pone (o quita, con army = null) un arma legendaria a un ejército propio. */
export function equipItem(userId: string, uid: unknown, army: unknown) {
  const c = own(userId);
  const it = needItem(c, uid);
  const d = itemDef(it.id)!;
  if (d.kind !== 'arma') throw new WorldError('Solo las armas se le dan a un general.');
  unequip(it);
  if (army !== null) {
    const a = worldState().data.armies?.find((x) => x.id === army && x.countryId === c.id);
    if (!a) throw new WorldError('Ese ejército no es tuyo.');
    // Si ese general ya llevaba otra, vuelve al inventario.
    for (const o of c.inventory!) if (o.equippedTo === a.id) o.equippedTo = null;
    a.weapon = it.id;
    it.equippedTo = a.id;
  }
  worldState().save();
}

/** Regala un objeto a otro rey: con las joyas, la relación sube mucho. */
export function giftItem(userId: string, uid: unknown, to: unknown) {
  const c = own(userId);
  const it = needItem(c, uid);
  const other = typeof to === 'number' ? worldState().countries.get(to) : undefined;
  if (!other || other.id === c.id) throw new WorldError('Elige otro reino.');
  unequip(it);
  const d = itemDef(it.id)!;
  c.inventory = c.inventory!.filter((x) => x !== it);
  other.inventory ??= [];
  other.inventory.push({ ...it, equippedTo: null, from: `Regalo de ${c.name}` });
  const rel = worldState().data as unknown as { diplomacy?: { relations: Record<string, number> } };
  const key = c.id < other.id ? `${c.id}-${other.id}` : `${other.id}-${c.id}`;
  if (rel.diplomacy) rel.diplomacy.relations[key] = Math.max(-100, Math.min(100, (rel.diplomacy.relations[key] ?? 0) + (d.favor ?? 10)));
  addNews(`${c.name} agasaja a ${other.name}`, `${c.ruler ? `${c.ruler.title} ${c.ruler.name}` : 'La Corona'} ha enviado ${d.name} a la corte de ${other.name} como muestra de amistad.`, [c.id, other.id]);
  worldState().save();
}

export interface SpyReport {
  country: string;
  /** Un motivo secreto suyo, si el espía lo descubre. */
  secret?: string | null;
  treasury: number;
  armies: { name: string; men: number; province: string }[];
  orders: string[];
}

/** Usa un mapa o una carta. Las cartas devuelven el informe del reino espiado. */
export function useItem(userId: string, uid: unknown, target: unknown): SpyReport | null {
  const c = own(userId);
  const it = needItem(c, uid);
  const d = itemDef(it.id)!;
  const st = worldState();
  const year = st.data.turn!.year;
  let report: SpyReport | null = null;
  switch (d.use) {
    case 'explore': {
      const set = explored(c.id);
      for (const z of seaZones().zones) set.add(z.id);
      (st.data as unknown as { explored: Record<string, number[]> }).explored[c.id] = [...set];
      break;
    }
    case 'spy-all':
      c.spyAllUntil = year + 1;
      break;
    case 'free-hidden':
      c.freeHiddenUntil = year + 2;
      break;
    case 'spy-one': {
      const o = typeof target === 'number' ? st.countries.get(target) : undefined;
      if (!o || o.id === c.id) throw new WorldError('Elige el reino que quieres espiar.');
      const pname = (id: number) => st.provinces.get(id)?.name ?? '?';
      const ord = (st.data.orders?.[o.id] ?? { moves: [], recruit: [] }) as { moves: { armyId: number; to: number }[]; recruit: { province: number; amount: number }[] };
      report = {
        country: o.name,
        treasury: Math.floor(o.treasury),
        armies: (st.data.armies ?? []).filter((a) => a.countryId === o.id).map((a) => ({ name: a.name, men: armySize(a.units), province: pname(a.province) })),
        secret: discoverMotive(c.id, o.id),
        orders: [
          ...ord.moves.map((m) => `Marcha: ${st.data.armies?.find((a) => a.id === m.armyId)?.name ?? 'un ejército'} hacia ${pname(m.to)}`),
          ...ord.recruit.map((r) => `Recluta ${r.amount} hombres en ${pname(r.province)}`),
        ],
      };
      break;
    }
    default:
      throw new WorldError('Este objeto no se usa: se guarda, se regala o se equipa.');
  }
  c.inventory = c.inventory!.filter((x) => x !== it);
  st.save();
  return report;
}

// --- Máster ---

export function gmGiveItem(country: unknown, id: unknown) {
  const c = typeof country === 'number' ? worldState().countries.get(country) : undefined;
  if (!c) throw new WorldError('Ese reino no existe.');
  if (typeof id !== 'string' || !itemDef(id)) throw new WorldError('Ese objeto no existe.');
  giveItem(c, id, 'Don del Máster');
  worldState().save();
}

export function gmTakeItem(country: unknown, uid: unknown) {
  const c = typeof country === 'number' ? worldState().countries.get(country) : undefined;
  if (!c) throw new WorldError('Ese reino no existe.');
  const it = needItem(c, uid);
  unequip(it);
  c.inventory = c.inventory!.filter((x) => x !== it);
  worldState().save();
}

// --- cada año ---

/** Botín: quien gana una batalla tiene una de cinco de llevarse algo. */
export function battleLoot(battles: { province: number; attacker: number; defender: number | null; attackerWins: boolean }[], rand: () => number) {
  const st = worldState();
  const out: { title: string; lines: string[]; countries: number[] }[] = [];
  for (const b of battles) {
    const winner = b.attackerWins ? b.attacker : b.defender;
    const c = winner !== null ? st.countries.get(winner) : undefined;
    if (!c?.ownerId || rand() > 0.2) continue;
    const id = randomItemId(rand, ['arma', 'joya', 'reliquia']);
    const where = st.provinces.get(b.province)?.name ?? 'el campo de batalla';
    giveItem(c, id, `Botín de ${where}`);
    out.push({ title: `Botín en ${where}`, lines: [`Entre los despojos de la batalla, los soldados de ${c.name} encuentran ${itemDef(id)!.name} y lo llevan a la corte.`], countries: [c.id] });
  }
  return out;
}

/** Al decidir un suceso, a veces aparece algo. */
export function eventFind(c: Country, rand: () => number) {
  if (rand() > 0.12) return;
  const id = randomItemId(rand, ['mapa', 'carta', 'joya', 'reliquia']);
  giveItem(c, id, 'Hallazgo');
  addNews(`Hallazgo en ${c.name}`, `Unos criados de palacio encuentran ${itemDef(id)!.name} en un arcón olvidado. Ya está en el tesoro real.`, [c.id]);
}

/** Reliquias: contento y moral al año; y armas de ejércitos que ya no existen, de vuelta al inventario. */
export function yearlyItems() {
  const st = worldState();
  const armies = st.data.armies ?? [];
  for (const c of st.countries.values()) {
    const b = relicBonuses(c.inventory);
    if (b.happiness) for (const p of st.provinces.values()) if (p.countryId === c.id) p.happiness = Math.min(100, p.happiness + b.happiness);
    if (b.morale) for (const a of armies) if (a.countryId === c.id) a.morale = Math.min(100, a.morale + b.morale);
    for (const it of c.inventory ?? []) {
      if (it.equippedTo != null && !armies.some((a) => a.id === it.equippedTo && a.weapon === it.id)) it.equippedTo = null;
    }
  }
}

/** Oro extra de las reliquias (fracción). */
export function relicGoldPct(c: Country): number {
  return relicBonuses(c.inventory).goldPct;
}
