// Lo divino: panteón de cada fe, favor de cada dios con cada reino, piedad,
// actos divinos que propone el juego y aprueba el Máster (milagros, castigos,
// señales, sueños con pruebas, campeones, bendiciones y maldiciones de
// ejércitos, cismas), herejías que nacen y se extienden, lugares santos,
// guerras santas y órdenes sagradas.
import {
  ACT_KINDS,
  armySize,
  DOMAINS,
  emptyUnits,
  HOLY_WAR_PIETY,
  ORDER_COST,
  PERSECUTE_COST,
  QUEST_NAMES,
  RELIGIONS,
  TEMPERAMENTS,
  type Champion,
  type Country,
  type DivineAct,
  type DivineActKind,
  type DivineMaster,
  type DivineView,
  type DomainId,
  type God,
  type Heresy,
  type HolyOrder,
  type HolySite,
  type HolyWar,
  type Quest,
  type QuestKind,
  type TemperamentId,
  type WeatherState,
} from '@risk/shared';
import { WorldError, worldState } from './world.js';
import { addNews, masterRelation, masterWarState } from './diplomacy.js';
import { provinceAdjacency } from './turns.js';
import { authorityOf } from './powers.js';
import { gossipOf, jealousOf, olympusYear, relationsOf, warsOf } from './olympus.js';

interface DivineState {
  pantheons: Record<string, God[]>;
  favor: Record<string, Record<string, number>>;
  piety: Record<string, number>;
  patron: Record<string, string>;
  acts: DivineAct[];
  nextAct: number;
  /** Apariciones aprobadas que cada rey aún no ha visto (ids de actos). */
  unseen: Record<string, number[]>;
  quests: Quest[];
  nextQuest: number;
  champions: Champion[];
  heresies: Heresy[];
  nextHeresy: number;
  holySites: Record<string, HolySite[]>;
  orders: HolyOrder[];
  nextOrder: number;
  holyWars: HolyWar[];
  nextHolyWar: number;
  /** Bendiciones y maldiciones de ejércitos: id → año hasta el que duran. */
  armyMarks: Record<string, number>;
  /** Este año: ofrendas por reino y dios, persecuciones, templos al empezar la prueba. */
  offered: Record<string, Record<string, number>>;
  persecuted: number[];
  churchesAt: Record<string, number>;
  /** Lo hecho este año en los templos por reino (una vez al año por dios). */
  worshipped: Record<string, string[]>;
  year: number;
}

function ds(): DivineState {
  const d = worldState().data as unknown as { divine?: DivineState };
  d.divine ??= {
    pantheons: {}, favor: {}, piety: {}, patron: {}, acts: [], nextAct: 1, unseen: {}, quests: [], nextQuest: 1, champions: [],
    heresies: [], nextHeresy: 1, holySites: {}, orders: [], nextOrder: 1, holyWars: [], nextHolyWar: 1, armyMarks: {}, offered: {}, persecuted: [], churchesAt: {}, worshipped: {}, year: 0,
  };
  const s = d.divine;
  s.unseen ??= {};
  s.armyMarks ??= {};
  s.offered ??= {};
  s.persecuted ??= [];
  s.churchesAt ??= {};
  s.worshipped ??= {};
  ensurePantheons(s);
  return s;
}

// --- generadores de nombres (originales, sin términos religiosos del mundo real) ---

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
function hashStr(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const pick = <T>(r: () => number, a: readonly T[]) => a[Math.floor(r() * a.length)];

/** Sílabas por fe: cada panteón suena distinto. */
const STYLE: Record<string, { a: string[]; b: string[]; c: string[] }> = {
  catolica: { a: ['Aur', 'Val', 'Sev', 'Cel', 'Lum', 'Ver', 'Ign', 'Clar'], b: ['e', 'i', 'a', 'o', 'eli', 'ari'], c: ['lion', 'ria', 'nus', 'tia', 'nor', 'sa'] },
  ortodoxa: { a: ['Theo', 'Kal', 'Zoe', 'Ana', 'Pyr', 'Dra', 'Xen', 'Myr'], b: ['o', 'i', 'a', 'e', 'ou'], c: ['dakos', 'phine', 'tor', 'nia', 'ras', 'kis'] },
  reformada: { a: ['Hald', 'Wol', 'Brun', 'Sig', 'Eir', 'Grim', 'Thor', 'Ul'], b: ['a', 'e', 'i', 'o', ''], c: ['rim', 'hild', 'mar', 'win', 'gard', 'dis'] },
  islamica: { a: ['Az', 'Nur', 'Sa', 'Ka', 'Zah', 'Ra', 'Mir', 'Ash'], b: ['a', 'i', 'ra', 'ha', 'mi'], c: ['har', 'mun', 'lia', 'diq', 'sif', 'naz'] },
  pagana: { a: ['Bran', 'Mor', 'Cer', 'Epo', 'Lugh', 'Dan', 'Tar', 'Ogm'], b: ['a', 'o', 'u', 'i', 'e'], c: ['noc', 'rigan', 'nunnos', 'na', 'ach', 'ios'] },
};
const EPITHETS: Record<DomainId, [string, string][]> = {
  guerra: [['el Señor de las Lanzas', 'la Señora de las Lanzas'], ['el que Rompe Murallas', 'la que Rompe Murallas'], ['el Padre de la Victoria', 'la Madre de la Victoria']],
  cosecha: [['el Sembrador', 'la Señora de las Mieses'], ['el Padre del Trigo', 'la Madre del Trigo'], ['el que Llena los Graneros', 'la que Llena los Graneros']],
  mar: [['el Rey de las Mareas', 'la Reina de las Mareas'], ['el que Guarda a los Marinos', 'la que Guarda a los Marinos'], ['el Señor de los Abismos', 'la Señora de los Abismos']],
  muerte: [['el Barquero', 'la Barquera'], ['el Guardián de los Huesos', 'la Dama de los Huesos'], ['el que Espera al Final', 'la que Espera al Final']],
  sabiduria: [['el Que Todo lo Escribe', 'la Que Todo lo Escribe'], ['el Ojo Abierto', 'la del Ojo Abierto'], ['el Maestro de los Sabios', 'la Maestra de los Sabios']],
  fuego: [['el Herrero Eterno', 'la Llama Eterna'], ['el que Arde sin Consumirse', 'la que Arde sin Consumirse'], ['el Señor de las Forjas', 'la Señora de las Forjas']],
  tormenta: [['el que Ríe en la Tormenta', 'la que Ríe en la Tormenta'], ['el Martillo del Cielo', 'la Voz del Trueno'], ['el Señor de los Vientos', 'la Señora de los Vientos']],
  hogar: [['el Padre de las Cunas', 'la Madre de las Cunas'], ['el Guardián del Fuego del Hogar', 'la Guardiana del Hogar'], ['el que Bendice los Partos', 'la que Bendice los Partos']],
  justicia: [['el Juez de los Reyes', 'la Jueza de los Reyes'], ['el de la Balanza', 'la de la Balanza'], ['el que No Olvida', 'la que No Olvida']],
  engano: [['el de las Mil Caras', 'la de las Mil Caras'], ['el Señor de los Secretos', 'la Señora de los Secretos'], ['el que Sonríe en la Sombra', 'la que Sonríe en la Sombra']],
  caza: [['el Cazador del Alba', 'la Cazadora del Alba'], ['el Señor del Bosque', 'la Señora del Bosque'], ['el del Arco de Plata', 'la del Arco de Plata']],
  sol: [['el Sol Invicto', 'la Luz del Alba'], ['el Ojo del Día', 'la Corona de Oro'], ['el que Vence a la Noche', 'la que Vence a la Noche']],
};
const SYMBOLS: Record<DomainId, string[]> = {
  guerra: ['el lobo', 'la lanza rota', 'el halcón'], cosecha: ['la gavilla', 'la hoz', 'el buey'], mar: ['la caracola', 'el delfín', 'el ancla'],
  muerte: ['el cuervo', 'la calavera coronada', 'la vela negra'], sabiduria: ['la lechuza', 'el libro', 'la llave'], fuego: ['el yunque', 'la salamandra', 'la antorcha'],
  tormenta: ['el rayo', 'el carnero', 'el cuerno'], hogar: ['la cuna', 'la cigüeña', 'el hogar encendido'], justicia: ['la balanza', 'la espada recta', 'el ojo'],
  engano: ['la máscara', 'el zorro', 'la serpiente'], caza: ['el ciervo blanco', 'el arco', 'el jabalí'], sol: ['el disco de oro', 'el gallo', 'el león'],
};

function godName(r: () => number, religion: string): string {
  const s = STYLE[religion] ?? STYLE.pagana;
  return pick(r, s.a) + pick(r, s.b) + pick(r, s.c);
}

/** Cada fe tiene su panteón: guerra, cosecha y muerte siempre; y dos dioses más. */
function ensurePantheons(s: DivineState) {
  for (const rel of RELIGIONS) {
    if (s.pantheons[rel.id]?.length) continue;
    const r = seeded(hashStr('panteon:' + rel.id));
    const extra = (Object.keys(DOMAINS) as DomainId[]).filter((d) => !['guerra', 'cosecha', 'muerte'].includes(d));
    const domains: DomainId[] = ['guerra', 'cosecha', 'muerte'];
    while (domains.length < 5) {
      const d = pick(r, extra);
      if (!domains.includes(d)) domains.push(d);
    }
    const used = new Set<string>();
    s.pantheons[rel.id] = domains.map((d, i) => {
      let name = godName(r, rel.id);
      while (used.has(name)) name = godName(r, rel.id);
      used.add(name);
      const female = r() < 0.45;
      const temps = Object.keys(TEMPERAMENTS) as TemperamentId[];
      return { id: `${rel.id}-${i}`, name, epithet: pick(r, EPITHETS[d])[female ? 1 : 0], domain: d, temperament: pick(r, temps), female, symbol: pick(r, SYMBOLS[d]) };
    });
  }
}

export function pantheonOf(religion: string): God[] {
  return ds().pantheons[religion] ?? [];
}
function godOf(id: string): God | undefined {
  for (const list of Object.values(ds().pantheons)) for (const g of list) if (g.id === id) return g;
  return undefined;
}
const godLabel = (g: God | undefined) => (g ? `${g.name}, ${g.epithet}` : 'los dioses');

export function favorOf(country: number, god: string): number {
  return ds().favor[country]?.[god] ?? 0;
}
export function addGodFavor(country: number, god: string, d: number) {
  const s = ds();
  s.favor[country] ??= {};
  s.favor[country][god] = Math.max(-100, Math.min(100, Math.round((s.favor[country][god] ?? 0) + d)));
}
export function addAllFavorPublic(c: Country, d: number) {
  addAllFavor(c, d);
}
function addAllFavor(c: Country, d: number) {
  for (const g of pantheonOf(c.religion)) addGodFavor(c.id, g.id, d);
}
export function piety(country: number): number {
  return ds().piety[country] ?? 0;
}
export function addPiety(country: number, d: number) {
  const s = ds();
  s.piety[country] = Math.max(0, Math.round((s.piety[country] ?? 0) + d));
}

function own(userId: string): Country {
  const c = [...worldState().countries.values()].find((x) => x.ownerId === userId);
  if (!c) throw new WorldError('No tienes reino.');
  return c;
}

// --- lugares santos y órdenes ---

const RELIC_A = ['el Cáliz', 'la Corona', 'el Manto', 'la Lanza', 'el Cuerno', 'el Libro', 'la Piedra', 'el Árbol', 'la Fuente', 'el Escudo'];
const RELIC_B = ['del Primer Rey', 'de las Siete Lunas', 'de la Aurora', 'del Mártir', 'de los Gigantes', 'de la Promesa', 'del Último Profeta', 'de Ceniza'];
const ORDER_A = ['Orden de', 'Hermandad de', 'Caballeros de', 'Compañía de'];
const ORDER_B = ['la Espada Ardiente', 'la Torre Blanca', 'la Rosa Negra', 'la Llama Velada', 'los Siete Escudos', 'la Estrella del Alba', 'la Mano de Hierro'];
const MONK_A = ['Monjes de', 'Hermanos de', 'Penitentes de', 'Guardianes de'];
const MONK_B = ['la Ceniza', 'la Montaña Callada', 'la Vela Eterna', 'la Fuente Clara', 'los Mil Pasos', 'la Lámpara'];

function ensureHolyPlaces() {
  const s = ds();
  const st = worldState();
  for (const rel of RELIGIONS) {
    const r = seeded(hashStr('santos:' + rel.id));
    if (!s.holySites[rel.id]?.length) {
      const provs = [...st.provinces.values()].filter((p) => p.religion === rel.id).sort((a, b) => b.population - a.population);
      if (provs.length) {
        let seat: number | null = null;
        try {
          const anyC = [...st.countries.values()].find((c) => c.religion === rel.id);
          seat = anyC ? authorityOf(anyC).seat : null;
        } catch {
          seat = null;
        }
        const chosen: number[] = [];
        if (seat !== null && st.provinces.has(seat)) chosen.push(seat);
        for (const p of provs) {
          if (chosen.length >= 3) break;
          if (!chosen.includes(p.id) && r() < 0.6) chosen.push(p.id);
        }
        for (const p of provs) if (chosen.length < 3 && !chosen.includes(p.id)) chosen.push(p.id);
        s.holySites[rel.id] = chosen.map((id) => ({ province: id, name: `Santuario de ${st.provinces.get(id)?.city || st.provinces.get(id)?.name}`, relic: `${pick(r, RELIC_A)} ${pick(r, RELIC_B)}` }));
      }
    }
    if (!s.orders.some((o) => o.religion === rel.id)) {
      s.orders.push({ id: s.nextOrder++, religion: rel.id, name: `${pick(r, ORDER_A)} ${pick(r, ORDER_B)}`, kind: 'caballeros', master: `Gran Maestre ${godName(r, rel.id)}`, hiredBy: null, until: 0, army: null });
      s.orders.push({ id: s.nextOrder++, religion: rel.id, name: `${pick(r, MONK_A)} ${pick(r, MONK_B)}`, kind: 'monjes', master: `Abad ${godName(r, rel.id)}`, hiredBy: null, until: 0, army: null });
    }
  }
}

// --- vista del rey y del Máster ---

export function divineView(userId: string): DivineView {
  const c = own(userId);
  const s = ds();
  ensureHolyPlaces();
  const st = worldState();
  const year = st.data.turn!.year;
  const sites = (s.holySites[c.religion] ?? []).map((h) => {
    const owner = st.provinces.get(h.province)?.countryId ?? null;
    return { ...h, owner, ownerName: owner !== null ? st.countries.get(owner)?.name ?? '?' : 'tierra libre' };
  });
  const mineProvs = new Set([...st.provinces.values()].filter((p) => p.countryId === c.id).map((p) => p.id));
  return {
    religion: c.religion,
    sect: (c as Country & { sect?: string }).sect ?? null,
    pantheon: pantheonOf(c.religion).map((g) => ({ ...g, favor: favorOf(c.id, g.id) })),
    patron: s.patron[c.id] ?? null,
    piety: piety(c.id),
    quests: s.quests.filter((q) => q.country === c.id && q.status === 'open'),
    champions: s.champions.filter((x) => x.country === c.id),
    holySites: sites,
    heresies: s.heresies.filter((h) => h.religion === c.religion || h.provinces.some((p) => mineProvs.has(p))).map((h) => ({ id: h.id, name: h.name, doctrine: h.doctrine, prophet: h.prophet, provinces: h.provinces, mine: h.provinces.filter((p) => mineProvs.has(p)), religion: h.religion })),
    orders: s.orders.filter((o) => o.religion === c.religion),
    holyWars: s.holyWars.filter((w) => (w.attacker === c.id || w.defender === c.id) && w.until >= year),
    relations: relationsOf(c.religion).filter((x) => !x.secret),
    gossip: gossipOf(c.religion),
    done: s.worshipped[c.id] ?? [],
    visions: (s.unseen[c.id] ?? []).map((id) => s.acts.find((a) => a.id === id)).filter((a): a is DivineAct => !!a),
    used: [],
    journey: null,
    journeyUsed: false,
    suitors: [],
  };
}

export function divineMaster(): DivineMaster {
  const s = ds();
  ensureHolyPlaces();
  const rels: Record<string, ReturnType<typeof relationsOf>> = {};
  for (const r of Object.keys(s.pantheons)) rels[r] = relationsOf(r);
  return { acts: s.acts.slice(-120), pantheons: s.pantheons, favor: s.favor, piety: s.piety, heresies: s.heresies, quests: s.quests.filter((q) => q.status === 'open'), champions: s.champions, relations: rels, gossip: Object.keys(s.pantheons).flatMap((r) => gossipOf(r)) };
}

export function setPatron(userId: string, god: unknown) {
  const c = own(userId);
  const g = pantheonOf(c.religion).find((x) => x.id === god);
  if (!g) throw new WorldError('Ese dios no es de tu fe.');
  ds().patron[c.id] = g.id;
  addGodFavor(c.id, g.id, 5);
  worldState().save();
}

export function seenVision(userId: string, id: unknown) {
  const c = own(userId);
  const s = ds();
  s.unseen[c.id] = (s.unseen[c.id] ?? []).filter((x) => x !== id);
  worldState().save();
}

// --- rezar, ofrendas y sacrificios ---

export function worship(userId: string, god: unknown, kind: unknown, gold: unknown): { title: string; text: string; scene: string } {
  const c = own(userId);
  const s = ds();
  const g = pantheonOf(c.religion).find((x) => x.id === god);
  if (!g) throw new WorldError('Ese dios no es de tu fe.');
  const r = c.ruler;
  if (!r) throw new WorldError('Tu reino no tiene rey.');
  const jealous = (d: number) => {
    for (const o of pantheonOf(c.religion)) if (o.id !== g.id && o.temperament === 'celoso') addGodFavor(c.id, o.id, -d);
  };
  const key = kind === 'sacrificio' ? 'sacrificio' : `${String(kind)}:${g.id}`;
  const done = (s.worshipped[c.id] ??= []);
  if (done.includes(key)) {
    throw new WorldError(kind === 'rezar' ? `Ya habéis velado ante ${g.name} este año. Los dioses no escuchan a quien les agobia.` : kind === 'ofrenda' ? `${g.name} ya recibió vuestra ofrenda este año.` : 'Ya hubo un gran sacrificio este año: el reino no tiene más reses.');
  }
  let text = '';
  let scene = 'prayer';
  if (kind === 'rezar') {
    const gain = g.temperament === 'benevolo' ? 7 : g.temperament === 'severo' ? 3 : 5;
    addGodFavor(c.id, g.id, gain);
    addPiety(c.id, 5);
    r.stress = Math.max(0, (r.stress ?? 20) - 10);
    jealous(2);
    text = `${r.title} ${r.name} pasa la noche en vela ante el altar de ${godLabel(g)}. Al alba, el humo del incienso sube recto: buena señal, dicen los sacerdotes.`;
  } else if (kind === 'ofrenda') {
    const amount = typeof gold === 'number' && Number.isFinite(gold) ? Math.max(50, Math.min(1000, Math.round(gold))) : 100;
    if (c.treasury < amount) throw new WorldError(`No tienes ${amount} de oro.`);
    c.treasury -= amount;
    addGodFavor(c.id, g.id, Math.min(40, Math.round(amount / 20)));
    addPiety(c.id, Math.round(amount / 10));
    s.offered[c.id] ??= {};
    s.offered[c.id][g.id] = (s.offered[c.id][g.id] ?? 0) + amount;
    jealous(3);
    scene = 'offering';
    text = `Cofres con ${amount} monedas de oro entran en el templo de ${godLabel(g)}. Los sacerdotes cantan el nombre del rey en la misa mayor.`;
  } else if (kind === 'sacrificio') {
    if (c.treasury < 120) throw new WorldError('Un gran sacrificio cuesta 120 de oro en ganado.');
    c.treasury -= 120;
    const cap = c.capital !== null ? worldState().provinces.get(c.capital) : undefined;
    if (cap) cap.happiness = Math.max(0, cap.happiness - 3);
    addGodFavor(c.id, g.id, g.temperament === 'colerico' ? 30 : 22);
    addPiety(c.id, 20);
    jealous(4);
    scene = 'sacrifice';
    text = `Cien reses arden en el altar de ${godLabel(g)}. El humo cubre la ciudad durante tres días; el pueblo murmura por la carne perdida, pero ${g.name} ha sido honrad${g.female ? 'a' : 'o'}.`;
  } else throw new WorldError('Eso no se hace en un templo.');
  done.push(key);
  // Celos del cielo: honrar a un dios ofende a sus rivales y a sus enemigos.
  const jealous2 = jealousOf(c.religion, g.id);
  for (const j of jealous2) addGodFavor(c.id, j.id, -j.how);
  if (jealous2.length) text += ` En el cielo, ${jealous2.map((j) => pantheonOf(c.religion).find((x) => x.id === j.id)?.name).filter(Boolean).join(' y ')} lo ${jealous2.length > 1 ? 'han visto' : 'ha visto'}, y no ${jealous2.length > 1 ? 'les' : 'le'} ha gustado nada.`;
  worldState().save();
  return { title: `${g.name}, ${g.epithet}`, text, scene };
}

// --- herejías ---

const HERESY_A = ['los Penitentes', 'los Desnudos', 'los Hijos', 'los Iluminados', 'los Hermanos', 'los Pobres', 'los Flagelantes', 'los Puros'];
const HERESY_B = ['de la Ceniza', 'del Alba Roja', 'de la Luz Interior', 'del Pozo', 'de la Última Hora', 'de la Rueda', 'del Ayuno', 'de la Llama Fría'];
const DOCTRINES = [
  'Dicen que los sacerdotes son ladrones y que cada cual puede hablar con los dioses sin intermediarios.',
  'Predican que el fin del mundo llegará antes de diez años y que hay que repartirlo todo.',
  'Creen que uno de los dioses es en verdad un demonio disfrazado y se niegan a honrarlo.',
  'Enseñan que el rey no tiene derecho divino y que los dioses solo escuchan a los pobres.',
  'Sostienen que el dolor purifica y recorren los caminos azotándose.',
  'Afirman que un profeta nuevo ha recibido una revelación que corrige los libros sagrados.',
];

export function persecute(userId: string, heresy: unknown, province: unknown): string {
  const c = own(userId);
  const s = ds();
  const h = s.heresies.find((x) => x.id === heresy);
  const p = typeof province === 'number' ? worldState().provinces.get(province) : undefined;
  if (!h || !p || !h.provinces.includes(p.id)) throw new WorldError('Esa herejía no está en esa provincia.');
  if (p.countryId !== c.id) throw new WorldError('Solo puedes perseguir herejes en tus tierras.');
  if (c.treasury < PERSECUTE_COST) throw new WorldError(`Perseguir cuesta ${PERSECUTE_COST} de oro.`);
  c.treasury -= PERSECUTE_COST;
  p.happiness = Math.max(0, p.happiness - 5);
  if (!s.persecuted.includes(c.id)) s.persecuted.push(c.id);
  const ok = Math.random() < 0.7;
  if (ok) h.provinces = h.provinces.filter((x) => x !== p.id);
  for (const g of pantheonOf(c.religion)) if (g.domain === 'justicia' || g.temperament === 'severo') addGodFavor(c.id, g.id, 4);
  worldState().save();
  return ok ? `Los soldados dispersan a ${h.name} en ${p.name}. La herejía se apaga allí, aunque el pueblo no olvida.` : `${h.name} se esconde en los montes de ${p.name}. La persecución no ha servido de nada… todavía.`;
}

// --- guerras santas y órdenes ---

export function declareHolyWar(userId: string, site: unknown): string {
  const c = own(userId);
  const s = ds();
  ensureHolyPlaces();
  const st = worldState();
  const h = (s.holySites[c.religion] ?? []).find((x) => x.province === site);
  if (!h) throw new WorldError('Ese no es un lugar santo de tu fe.');
  const owner = st.provinces.get(h.province)?.countryId ?? null;
  if (owner === null || owner === c.id) throw new WorldError('Ese lugar santo no está en manos de otro reino.');
  if (piety(c.id) < HOLY_WAR_PIETY) throw new WorldError(`Proclamar una guerra santa cuesta ${HOLY_WAR_PIETY} de piedad.`);
  const year = st.data.turn!.year;
  if (s.holyWars.some((w) => w.attacker === c.id && w.defender === owner && w.until >= year)) throw new WorldError('Ya hay guerra santa contra ese reino.');
  addPiety(c.id, -HOLY_WAR_PIETY);
  s.holyWars.push({ id: s.nextHolyWar++, attacker: c.id, defender: owner, site: h.province, since: year, until: year + 5 });
  masterWarState(c.id, owner, true);
  for (const g of pantheonOf(c.religion)) if (g.domain === 'guerra') addGodFavor(c.id, g.id, 15);
  const enemy = st.countries.get(owner)!;
  addNews(`¡Guerra santa contra ${enemy.name}!`, `${c.ruler ? `${c.ruler.title} ${c.ruler.name}` : c.name} jura liberar ${h.name}, donde se guarda ${h.relic}. Sus ejércitos marchan con el favor de los dioses: +10 % de ataque contra ${enemy.name} durante cinco años.`, [c.id, owner]);
  st.save();
  return `Habéis proclamado la guerra santa por ${h.name}.`;
}

export function hireOrder(userId: string, id: unknown): string {
  const c = own(userId);
  const s = ds();
  ensureHolyPlaces();
  const st = worldState();
  const o = s.orders.find((x) => x.id === id && x.religion === c.religion);
  if (!o) throw new WorldError('Esa orden no es de tu fe.');
  const year = st.data.turn!.year;
  if (o.hiredBy !== null && o.until >= year) throw new WorldError(`${o.name} ya sirve a ${st.countries.get(o.hiredBy)?.name}.`);
  const cost = ORDER_COST[o.kind];
  if (c.treasury < cost.gold || piety(c.id) < cost.piety) throw new WorldError(`Cuesta ${cost.gold} de oro y ${cost.piety} de piedad.`);
  if (c.capital === null) throw new WorldError('Necesitas una capital.');
  c.treasury -= cost.gold;
  addPiety(c.id, -cost.piety);
  o.hiredBy = c.id;
  o.until = year + 4;
  if (o.kind === 'caballeros') {
    const units = emptyUnits();
    units.cavalry = 400;
    units.infantry = 600;
    const a = { id: st.data.nextArmyId!++, countryId: c.id, province: c.capital, name: o.name.slice(0, 40), general: { name: o.master, trait: 'agresivo' as const }, units, morale: 95, divine: 1.1 };
    st.data.armies!.push(a);
    o.army = a.id;
  }
  addNews(`${o.name} sirve a ${c.name}`, `${o.master} y ${o.kind === 'caballeros' ? 'sus caballeros' : 'sus monjes'} juran servir a la Corona de ${c.name} durante cinco años.`, [c.id]);
  st.save();
  return `${o.name} os sirve hasta el año ${o.until}.`;
}

/** Multiplicador de ataque por guerra santa (de atacante a defensor). */
export function holyWarMult(attacker: number, defender: number | null): number {
  if (defender === null) return 1;
  const year = worldState().data.turn!.year;
  return ds().holyWars.some((w) => w.attacker === attacker && w.defender === defender && w.until >= year) ? 1.1 : 1;
}

// --- actos divinos: aplicar ---

function capitalOf(c: Country) {
  return c.capital !== null ? worldState().provinces.get(c.capital) : undefined;
}

function applyAct(a: DivineAct) {
  const st = worldState();
  const s = ds();
  const c = a.country !== null ? st.countries.get(a.country) : undefined;
  const p = a.province !== null ? st.provinces.get(a.province) : c ? capitalOf(c) : undefined;
  const k = a.power;
  const year = st.data.turn!.year;
  const army = a.army !== null ? st.data.armies?.find((x) => x.id === a.army) : undefined;
  switch (a.kind) {
    case 'milagro_cosecha':
      if (c) c.treasury += 80 * k;
      if (p) p.happiness = Math.min(100, p.happiness + 5 * k);
      break;
    case 'milagro_curacion':
      if (p) {
        p.population = Math.round(p.population * (1 + 0.02 * k));
        p.happiness = Math.min(100, p.happiness + 4 * k);
      }
      if (c?.ruler) c.ruler.health = Math.min(100, (c.ruler.health ?? 80) + 25 * k);
      break;
    case 'bendicion_ejercito':
    case 'maldicion_ejercito':
      if (army) {
        (army as { divine?: number }).divine = a.kind === 'bendicion_ejercito' ? 1 + 0.1 * k : Math.max(0.5, 1 - 0.1 * k);
        s.armyMarks[army.id] = year + 1;
      }
      break;
    case 'castigo_plaga':
      if (p) {
        p.population = Math.round(p.population * (1 - 0.03 * k));
        p.happiness = Math.max(0, p.happiness - 6 * k);
      }
      if (c?.ruler) c.ruler.stress = Math.min(100, (c.ruler.stress ?? 20) + 10);
      break;
    case 'castigo_tormenta': {
      const fleets = ((st.data as unknown as { fleets?: { countryId: number; morale: number; ships: Record<string, number> }[] }).fleets ?? []).filter((f) => f.countryId === a.country);
      for (const f of fleets) {
        f.morale = Math.max(5, f.morale - 15 * k);
        for (const t of Object.keys(f.ships)) f.ships[t] = Math.floor(f.ships[t] * (1 - 0.1 * k));
      }
      if (p) p.happiness = Math.max(0, p.happiness - 3 * k);
      break;
    }
    case 'castigo_terremoto':
      if (p) {
        p.population = Math.round(p.population * (1 - 0.02 * k));
        p.happiness = Math.max(0, p.happiness - 8);
        if (k >= 2) {
          const b = (Object.keys(p.buildings) as (keyof typeof p.buildings)[]).find((x) => p.buildings[x]);
          if (b) p.buildings[b] = 0;
        }
      }
      break;
    case 'castigo_sequia': {
      const w = (st.data as unknown as { weather?: WeatherState }).weather;
      if (w && c) w.byCountry[c.id] = 'sequia';
      break;
    }
    case 'sueno':
      if (c && a.request) {
        const q: Quest = { id: s.nextQuest++, country: c.id, god: a.god, kind: a.request, until: year + (a.request === 'peregrinacion' || a.request === 'guerra' ? 1 : 0), status: 'open' };
        s.quests.push(q);
        s.churchesAt[q.id] = [...st.provinces.values()].filter((x) => x.countryId === c.id && x.buildings.church).length;
      }
      break;
    case 'campeon':
      if (c) {
        const strongest = [...(st.data.armies ?? [])].filter((x) => x.countryId === c.id).sort((x, y) => armySize(y.units) - armySize(x.units))[0];
        if (strongest && godOf(a.god)?.domain === 'guerra') {
          (strongest as { divine?: number }).divine = 1 + 0.1 * k;
          s.armyMarks[strongest.id] = year + 5;
          s.champions.push({ country: c.id, god: a.god, name: strongest.general.name, kind: 'campeon', army: strongest.id, since: year });
        } else {
          const heir = c.ruler?.heirs[0];
          s.champions.push({ country: c.id, god: a.god, name: heir ? heir.name : c.ruler?.name ?? 'el rey', kind: 'santo', army: null, since: year });
          addPiety(c.id, 30);
        }
      }
      break;
    case 'cisma': {
      const h = s.heresies.find((x) => x.id === a.heresy);
      if (c && h) {
        (c as Country & { sect?: string }).sect = h.name;
        if (!h.adoptedBy.includes(c.id)) h.adoptedBy.push(c.id);
        for (const pr of st.provinces.values()) if (pr.countryId === c.id) pr.happiness = Math.max(0, Math.min(100, pr.happiness + (h.provinces.includes(pr.id) ? 6 : -3)));
      }
      break;
    }
    case 'senal':
      break;
  }
  if (c) {
    const good = ACT_KINDS[a.kind].good;
    if (good === true) addGodFavor(c.id, a.god, 3);
    s.unseen[c.id] = [...(s.unseen[c.id] ?? []), a.id];
  }
  addNews(`${ACT_KINDS[a.kind].icon} ${a.title}`, a.text, c ? [c.id] : []);
}

/** El Máster aprueba, cambia o rechaza un acto propuesto. Devuelve el acto para avisar al rey. */
export function decideAct(p: { id?: unknown; status?: unknown; title?: unknown; text?: unknown; power?: unknown }): DivineAct | null {
  const s = ds();
  const a = s.acts.find((x) => x.id === p.id);
  if (!a) throw new WorldError('Ese acto no existe.');
  if (a.status !== 'pending') throw new WorldError('Ese acto ya está decidido.');
  if (typeof p.title === 'string' && p.title.trim()) a.title = p.title.trim().slice(0, 120);
  if (typeof p.text === 'string' && p.text.trim()) a.text = p.text.trim().slice(0, 1200);
  if (typeof p.power === 'number' && Number.isFinite(p.power)) a.power = Math.max(1, Math.min(3, Math.round(p.power)));
  if (p.status === 'rejected') {
    a.status = 'rejected';
    worldState().save();
    return null;
  }
  if (p.status !== 'approved') throw new WorldError('Decide «aprobar» o «rechazar».');
  a.status = 'approved';
  applyAct(a);
  worldState().save();
  return a;
}

/** El Máster crea un acto a su gusto (se aplica en el acto). */
export function createAct(p: { kind?: unknown; god?: unknown; country?: unknown; province?: unknown; army?: unknown; title?: unknown; text?: unknown; power?: unknown; request?: unknown }): DivineAct {
  const s = ds();
  const st = worldState();
  if (typeof p.kind !== 'string' || !(p.kind in ACT_KINDS)) throw new WorldError('Elige qué hacen los dioses.');
  const g = typeof p.god === 'string' ? godOf(p.god) : undefined;
  if (!g) throw new WorldError('Elige un dios.');
  const country = typeof p.country === 'number' && st.countries.has(p.country) ? p.country : null;
  const kind = p.kind as DivineActKind;
  const a: DivineAct = {
    id: s.nextAct++,
    year: st.data.turn!.year,
    religion: g.id.split('-')[0],
    god: g.id,
    kind,
    country,
    province: typeof p.province === 'number' && st.provinces.has(p.province) ? p.province : null,
    army: typeof p.army === 'number' ? p.army : null,
    title: typeof p.title === 'string' && p.title.trim() ? p.title.trim().slice(0, 120) : `${ACT_KINDS[kind].name}: ${g.name}`,
    text: typeof p.text === 'string' && p.text.trim() ? p.text.trim().slice(0, 1200) : actText(kind, g, country !== null ? st.countries.get(country) : undefined, null),
    power: typeof p.power === 'number' ? Math.max(1, Math.min(3, Math.round(p.power))) : 2,
    reason: 'Voluntad del Máster',
    status: 'pending',
    ...(kind === 'sueno' ? { request: (typeof p.request === 'string' && p.request in QUEST_NAMES ? p.request : 'ofrenda') as QuestKind } : {}),
  };
  if (kind === 'sueno' && !a.text.includes('pide')) a.text += ` En el sueño, ${g.name} pide ${QUEST_NAMES[a.request!]}.`;
  if ((kind === 'bendicion_ejercito' || kind === 'maldicion_ejercito') && a.army === null && country !== null) {
    a.army = [...(st.data.armies ?? [])].filter((x) => x.countryId === country).sort((x, y) => armySize(y.units) - armySize(x.units))[0]?.id ?? null;
  }
  s.acts.push(a);
  a.status = 'approved';
  applyAct(a);
  st.save();
  return a;
}

// --- actos divinos: proponer ---

function actText(kind: DivineActKind, g: God, c: Country | undefined, provName: string | null): string {
  const who = c?.ruler ? `${c.ruler.title.toLowerCase()} ${c.ruler.name}` : c?.name ?? 'el mundo';
  const where = provName ?? (c ? c.name : 'los reinos');
  switch (kind) {
    case 'milagro_cosecha': return `Las espigas de ${where} crecen doradas en pleno invierno. Los campesinos juran haber visto a ${g.name} caminando entre los surcos con ${g.symbol}. Los graneros rebosan y el oro llega a las arcas de ${who}.`;
    case 'milagro_curacion': return `Una luz baja sobre ${where} y los enfermos se levantan de sus lechos. Dicen que ${g.name}, ${g.epithet}, ha escuchado las súplicas de ${who}.`;
    case 'bendicion_ejercito': return `Antes del alba, los soldados de ${who} ven a ${g.name} cabalgar sobre las nubes. Sus estandartes brillan: marcharán bendecidos en la próxima batalla.`;
    case 'castigo_plaga': return `Una fiebre negra se extiende por ${where}. Los sacerdotes no dudan: ${g.name}, ${g.epithet}, está ofendid${g.female ? 'a' : 'o'} con ${who}.`;
    case 'castigo_tormenta': return `${g.name} desata su furia sobre las costas de ${where}: olas como torres hunden barcos y arrancan los tejados de los puertos.`;
    case 'castigo_terremoto': return `La tierra ruge bajo ${where}. Caen torres y murallas, y entre el polvo se oye una voz que repite el nombre de ${who}.`;
    case 'castigo_sequia': return `No cae una gota en ${where}. Los pozos se secan y ${g.symbol} aparece pintado con ceniza en las puertas de los templos: ${g.name} castiga la soberbia de ${who}.`;
    case 'maldicion_ejercito': return `Los caballos de ${who} se espantan sin motivo y los soldados sueñan con ${g.symbol}. ${g.name} ha maldecido sus armas: lucharán sin fuerza.`;
    case 'senal': return `Sobre ${where} se ve una señal: ${pick(Math.random, ['un cometa de doble cola', 'un eclipse a mediodía', 'una lluvia de estrellas rojas', 'un ternero con dos cabezas', 'una fuente que mana sangre durante una hora'])}. Los adivinos de ${g.name} anuncian que ${pick(Math.random, ['un trono caerá antes de tres inviernos', 'un rey será traicionado por su propia sangre', 'llegará un tiempo de abundancia para los justos', 'la guerra despertará en el norte', 'un heredero inesperado reclamará una corona'])}.`;
    case 'sueno': return `${who.charAt(0).toUpperCase() + who.slice(1)} despierta empapado en sudor: en sueños, ${g.name}, ${g.epithet}, se le ha aparecido envuelt${g.female ? 'a' : 'o'} en ${DOMAINS[g.domain].name}.`;
    case 'campeon': return `${g.name} ha posado su mano sobre un hombre de ${where}. Desde hoy le llaman el Elegido de ${g.name}, y donde va, los fieles le siguen.`;
    case 'cisma': return `El reino de ${where} rompe con la fe de sus padres y abraza la nueva doctrina. Los sacerdotes antiguos huyen; los nuevos predicadores toman los púlpitos.`;
  }
}

function proposeFor(c: Country, year: number, r: () => number) {
  const s = ds();
  const st = worldState();
  const gods = pantheonOf(c.religion);
  if (!gods.length) return;
  const myPatron = s.patron[c.id];
  if (myPatron && r() < 0.7) {
    for (const enemyGod of warsOf(c.religion, myPatron)) {
      const foe = [...st.countries.values()].find((o) => o.id !== c.id && o.religion === c.religion && s.patron[o.id] === enemyGod);
      const foeArmy = foe ? [...(st.data.armies ?? [])].filter((a) => a.countryId === foe.id).sort((a, b) => armySize(b.units) - armySize(a.units))[0] : undefined;
      const g = godOf(myPatron)!;
      const eg = godOf(enemyGod)!;
      if (foe && foeArmy) {
        s.acts.push({ id: s.nextAct++, year, religion: c.religion, god: myPatron, kind: 'maldicion_ejercito', country: foe.id, province: null, army: foeArmy.id, title: `${g.name} maldice a los fieles de ${eg.name}`, text: `La guerra del cielo baja a la tierra: ${g.name}, patrón de ${c.name}, maldice las armas de ${foe.name}, que reza a ${eg.name}. Los soldados de ${foeArmy.name} despiertan con las espadas oxidadas.`, power: 2, reason: `Guerra entre dioses: ${g.name} contra ${eg.name}.`, status: 'pending' });
        s.acts.push({ id: s.nextAct++, year, religion: c.religion, god: myPatron, kind: 'bendicion_ejercito', country: c.id, province: null, army: [...(st.data.armies ?? [])].filter((a) => a.countryId === c.id).sort((a, b) => armySize(b.units) - armySize(a.units))[0]?.id ?? null, title: `${g.name} arma a ${c.name} contra ${eg.name}`, text: `${g.name} baja del cielo y bendice los estandartes de ${c.name}: que los fieles de ${eg.name} aprendan quién manda.`, power: 2, reason: `Guerra entre dioses: ${g.name} contra ${eg.name}.`, status: 'pending' });
        return;
      }
    }
  }
  // El dios que más se mueve: el más contento o el más ofendido, o uno al azar.
  const ranked = [...gods].sort((a, b) => Math.abs(favorOf(c.id, b.id)) - Math.abs(favorOf(c.id, a.id)));
  const g = r() < 0.7 ? ranked[0] : pick(r, gods);
  const fav = favorOf(c.id, g.id);
  const t = g.temperament;
  const goodAt = t === 'benevolo' ? 25 : t === 'severo' ? 50 : 35;
  const badAt = t === 'colerico' ? -20 : t === 'benevolo' ? -50 : -35;
  const myArmies = (st.data.armies ?? []).filter((x) => x.countryId === c.id);
  const atWar = myArmies.length > 0 && Object.entries((st.data as unknown as { diplomacy?: { relations: Record<string, number> } }).diplomacy?.relations ?? {}).some(([k, v]) => v <= -100 && k.split('-').map(Number).includes(c.id));
  const own = [...st.provinces.values()].filter((p) => p.countryId === c.id);
  const prov = own.length ? pick(r, own) : undefined;
  let kind: DivineActKind | null = null;
  let reason = '';
  if (t === 'caprichoso' && r() < 0.3) {
    kind = pick(r, ['milagro_cosecha', 'castigo_tormenta', 'senal', 'sueno'] as DivineActKind[]);
    reason = `${g.name} es caprichos${g.female ? 'a' : 'o'}: actúa sin motivo.`;
  } else if (fav >= goodAt) {
    const opts: DivineActKind[] = ['milagro_cosecha', 'milagro_curacion'];
    if (atWar) opts.push('bendicion_ejercito', 'bendicion_ejercito');
    if (piety(c.id) >= 120 && !s.champions.some((x) => x.country === c.id && x.god === g.id)) opts.push('campeon');
    if (g.domain === 'guerra' && atWar) opts.push('bendicion_ejercito');
    kind = pick(r, opts);
    reason = `Favor de ${g.name}: ${fav}.`;
  } else if (fav <= badAt) {
    const opts: DivineActKind[] = ['castigo_plaga', 'castigo_terremoto', 'castigo_sequia'];
    if (g.domain === 'mar' || g.domain === 'tormenta') opts.push('castigo_tormenta', 'castigo_tormenta');
    if (atWar) opts.push('maldicion_ejercito');
    kind = pick(r, opts);
    reason = `${g.name} está ofendid${g.female ? 'a' : 'o'}: favor ${fav}.`;
  } else if (r() < (t === 'sabio' ? 0.6 : 0.35)) {
    kind = r() < 0.5 ? 'senal' : 'sueno';
    reason = kind === 'senal' ? 'Los dioses hablan con señales.' : `${g.name} quiere algo de ${c.ruler?.name ?? 'este reino'}.`;
  }
  if (!kind) return;
  const army = kind === 'bendicion_ejercito' || kind === 'maldicion_ejercito' ? [...myArmies].sort((a, b) => armySize(b.units) - armySize(a.units))[0]?.id ?? null : null;
  const request: QuestKind | undefined = kind === 'sueno' ? pick(r, ['ofrenda', 'peregrinacion', 'templo', ...(s.heresies.some((h) => h.provinces.some((p) => own.some((o) => o.id === p))) ? ['perdon' as const] : []), ...(g.domain === 'guerra' ? ['guerra' as const] : [])] as QuestKind[]) : undefined;
  const provName = kind === 'milagro_cosecha' || kind === 'milagro_curacion' || kind.startsWith('castigo') ? prov?.name ?? null : null;
  let text = actText(kind, g, c, provName);
  if (request) text += ` Le pide ${QUEST_NAMES[request]}${request === 'peregrinacion' || request === 'guerra' ? ' antes de que acabe el año que viene' : ' antes de que acabe este año'}. Si cumple, ${g.name} le premiará; si no…`;
  s.acts.push({
    id: s.nextAct++,
    year,
    religion: c.religion,
    god: g.id,
    kind,
    country: c.id,
    province: provName ? prov?.id ?? null : null,
    army,
    title: `${ACT_KINDS[kind].name}: ${g.name} y ${c.name}`,
    text,
    power: Math.abs(fav) >= 70 ? 3 : Math.abs(fav) >= 45 ? 2 : 1,
    reason,
    status: 'pending',
    ...(request ? { request } : {}),
  });
}

/** Al empezar cada año, el juego propone lo que harán los dioses (el Máster decide). */
export function proposeDivineActs(year: number, rand: () => number) {
  const s = ds();
  const st = worldState();
  // Lo que no se decidió el año pasado caduca.
  for (const a of s.acts) if (a.status === 'pending' && a.year < year - 1) a.status = 'rejected';
  for (const c of st.countries.values()) {
    if (!c.ownerId || (c as Country & { npc?: boolean }).npc) continue;
    proposeFor(c, year, rand);
    // Cisma: una herejía que domina medio reino.
    const own = [...st.provinces.values()].filter((p) => p.countryId === c.id);
    for (const h of s.heresies) {
      if (h.adoptedBy.includes(c.id) || h.religion !== c.religion) continue;
      const n = own.filter((p) => h.provinces.includes(p.id)).length;
      if (own.length && n / own.length >= 0.5 && !s.acts.some((a) => a.kind === 'cisma' && a.heresy === h.id && a.country === c.id && a.status === 'pending')) {
        const g = pick(rand, pantheonOf(c.religion));
        s.acts.push({ id: s.nextAct++, year, religion: c.religion, god: g.id, kind: 'cisma', country: c.id, province: null, army: null, title: `Cisma en ${c.name}: ${h.name}`, text: `${h.name} domina ya más de la mitad de ${c.name}. ${h.doctrine} El profeta ${h.prophet} exige que la Corona abrace la nueva fe.`, power: 2, reason: `${n} de ${own.length} provincias siguen a ${h.name}.`, status: 'pending', heresy: h.id });
      }
    }
  }
  s.offered = {};
  s.worshipped = {};
  s.persecuted = [];
  s.year = year;
}

// --- cada año ---

/** Lo que pasa con lo divino al cerrar el año: favor, piedad, pruebas, herejías, órdenes y salud del rey. */
export function yearlyDivine(rand: () => number, log: { battles: { attacker: number; defender: number | null; attackerWins: boolean }[] }): { title: string; lines: string[]; countries: number[] }[] {
  const s = ds();
  ensureHolyPlaces();
  const st = worldState();
  const year = st.data.turn!.year;
  const out: { title: string; lines: string[]; countries: number[] }[] = [];
  const adj = provinceAdjacency();
  for (const c of st.countries.values()) {
    if (!c.ownerId) continue;
    // El favor vuelve poco a poco a la calma.
    for (const g of pantheonOf(c.religion)) addGodFavor(c.id, g.id, -Math.round(favorOf(c.id, g.id) * 0.1));
    // Lugares santos en sus manos: favor y piedad.
    const held = (s.holySites[c.religion] ?? []).filter((h) => st.provinces.get(h.province)?.countryId === c.id).length;
    addPiety(c.id, 5 + held * 10 + (c.ruler?.traits.includes('piadoso') ? 10 : 0));
    if (held) addAllFavor(c, held * 2);
    const patron = s.patron[c.id];
    if (patron && piety(c.id) > 50) addGodFavor(c.id, patron, 3);
    // Herejías en sus tierras ofenden a los dioses.
    const heretical = s.heresies.reduce((n, h) => n + (h.adoptedBy.includes(c.id) ? 0 : h.provinces.filter((p) => st.provinces.get(p)?.countryId === c.id).length), 0);
    if (heretical) addAllFavor(c, -Math.min(15, heretical * 3));
    // Guerras: el dios de la guerra disfruta.
    const fought = log.battles.filter((b) => b.attacker === c.id || b.defender === c.id);
    for (const g of pantheonOf(c.religion)) if (g.domain === 'guerra' && fought.length) addGodFavor(c.id, g.id, 3 * fought.length);
    // Santos: contento y piedad.
    for (const ch of s.champions.filter((x) => x.country === c.id && x.kind === 'santo')) {
      addPiety(c.id, 10);
      const cap = capitalOf(c);
      if (cap) cap.happiness = Math.min(100, cap.happiness + 2);
      void ch;
    }
    // Salud y estrés del rey.
    const r = c.ruler;
    if (r) {
      r.stress = Math.max(0, Math.min(100, (r.stress ?? 20) - 5 + fought.filter((b) => (b.attacker === c.id) !== b.attackerWins).length * 8));
      r.health = Math.max(0, Math.min(100, (r.health ?? 85) + 5 - Math.max(0, r.age - 50) / 3 - ((r.stress ?? 0) > 80 ? 5 : 0)));
      if (r.wounds?.length && rand() < 0.35) r.wounds.shift();
      if (r.journey?.done) r.journey = null;
    }
  }
  // Pruebas (sueños): cumplidas o fallidas.
  for (const q of s.quests.filter((x) => x.status === 'open')) {
    const c = st.countries.get(q.country);
    const g = godOf(q.god);
    if (!c || !g) {
      q.status = 'failed';
      continue;
    }
    const done =
      q.kind === 'ofrenda' ? (s.offered[c.id]?.[g.id] ?? 0) >= 300 :
      q.kind === 'peregrinacion' ? !!c.ruler?.journey && c.ruler.journey.kind === 'peregrinacion' && c.ruler.journey.done :
      q.kind === 'templo' ? [...st.provinces.values()].filter((p) => p.countryId === c.id && p.buildings.church).length > (s.churchesAt[q.id] ?? 0) :
      q.kind === 'perdon' ? !s.persecuted.includes(c.id) :
      s.holyWars.some((w) => w.attacker === c.id && w.since >= year - 1);
    if (done) {
      q.status = 'done';
      addGodFavor(c.id, g.id, 25);
      addPiety(c.id, 40);
      out.push({ title: `${g.name} queda complacid${g.female ? 'a' : 'o'}`, lines: [`${c.ruler ? `${c.ruler.title} ${c.ruler.name}` : c.name} ha cumplido lo que ${g.name} le pidió en sueños. Los sacerdotes hablan de un reinado bendito.`], countries: [c.id] });
    } else if (year >= q.until) {
      q.status = 'failed';
      addGodFavor(c.id, g.id, -30);
      out.push({ title: `${g.name} no olvida`, lines: [`${c.ruler ? `${c.ruler.title} ${c.ruler.name}` : c.name} no cumplió lo que ${g.name} pidió en sueños. En los templos se reza con miedo.`], countries: [c.id] });
    }
  }
  // Bendiciones y maldiciones de ejércitos que caducan.
  for (const [id, until] of Object.entries(s.armyMarks)) {
    if (until > year) continue;
    const a = st.data.armies?.find((x) => x.id === Number(id));
    if (a) delete (a as { divine?: number }).divine;
    delete s.armyMarks[id];
  }
  s.champions = s.champions.filter((ch) => ch.army === null || st.data.armies?.some((a) => a.id === ch.army));
  // El salseo del cielo: amores, celos, robos, duelos, semidioses y guerras.
  const oly = olympusYear(rand, s.pantheons);
  out.push(...oly.news);
  for (const d of oly.demigods) {
    const g = godOf(d.god);
    if (!g) continue;
    s.acts.push({ id: s.nextAct++, year: year + 1, religion: d.religion, god: d.god, kind: 'campeon', country: d.country, province: null, army: null, title: `${d.name}, ${d.girl ? 'hija' : 'hijo'} de ${g.name}`, text: `${d.name}, ${d.girl ? 'nacida' : 'nacido'} de ${g.name} y de ${g.female ? 'un mortal' : 'una mortal'} de ${st.countries.get(d.country)?.name}, crece con una fuerza que no es de este mundo. ¿Será el campeón de su reino?`, power: 2, reason: 'Ha nacido un semidiós.', status: 'pending' });
  }
  // Herejías: nacen, se extienden y se apagan.
  for (const rel of RELIGIONS) {
    const active = s.heresies.filter((h) => h.religion === rel.id && h.provinces.length);
    const unhappy = [...st.provinces.values()].filter((p) => p.religion === rel.id && p.happiness < 45 && p.countryId !== null).sort((a, b) => a.happiness - b.happiness);
    if (active.length < 3 && unhappy.length && rand() < 0.15) {
      const p = unhappy[0];
      const name = `${pick(rand, HERESY_A)} ${pick(rand, HERESY_B)}`;
      const prophet = `${pick(rand, ['el hermano', 'la hermana', 'el predicador', 'la profetisa', 'el ciego'])} ${godName(rand, rel.id)}`;
      s.heresies.push({ id: s.nextHeresy++, name, religion: rel.id, doctrine: pick(rand, DOCTRINES), prophet, provinces: [p.id], founded: year, adoptedBy: [] });
      out.push({ title: `Nace una herejía en ${p.name}: ${name}`, lines: [`${prophet.charAt(0).toUpperCase() + prophet.slice(1)} predica en las plazas de ${p.name}. ${pick(rand, DOCTRINES)}`], countries: p.countryId !== null ? [p.countryId] : [] });
    }
  }
  for (const h of s.heresies) {
    if (!h.provinces.length) continue;
    const add: number[] = [];
    for (const pid of h.provinces) {
      for (const q of adj.get(pid)?.keys() ?? []) {
        if (add.length >= 3 || h.provinces.includes(q) || add.includes(q)) continue;
        const qp = st.provinces.get(q);
        if (!qp || qp.religion !== h.religion) continue;
        if (rand() < 0.12 + Math.max(0, 60 - qp.happiness) / 200) add.push(q);
      }
    }
    h.provinces.push(...add);
    for (const pid of h.provinces) {
      const p = st.provinces.get(pid);
      if (!p) continue;
      const adopted = p.countryId !== null && h.adoptedBy.includes(p.countryId);
      p.happiness = Math.max(0, Math.min(100, p.happiness + (adopted ? 1 : -2)));
    }
    if (add.length >= 2) out.push({ title: `${h.name} se extiende`, lines: [`La herejía llega a ${add.map((x) => st.provinces.get(x)?.name).join(', ')}.`], countries: [...new Set(add.map((x) => st.provinces.get(x)?.countryId).filter((x): x is number => typeof x === 'number'))] });
  }
  // Monjes contratados: apagan una herejía al año en las tierras de su señor.
  for (const o of s.orders) {
    if (o.hiredBy === null) continue;
    if (o.until < year) {
      if (o.army !== null) {
        const i = st.data.armies?.findIndex((a) => a.id === o.army) ?? -1;
        if (i >= 0) st.data.armies!.splice(i, 1);
      }
      out.push({ title: `${o.name} se retira`, lines: [`Acaba su contrato con ${st.countries.get(o.hiredBy)?.name}. ${o.master} vuelve a su casa madre.`], countries: [o.hiredBy] });
      o.hiredBy = null;
      o.army = null;
      continue;
    }
    if (o.kind === 'monjes') {
      for (const h of s.heresies) {
        const pid = h.provinces.find((p) => st.provinces.get(p)?.countryId === o.hiredBy);
        if (pid !== undefined) {
          h.provinces = h.provinces.filter((x) => x !== pid);
          break;
        }
      }
      const c = st.countries.get(o.hiredBy);
      const cap = c ? capitalOf(c) : undefined;
      if (cap) cap.happiness = Math.min(100, cap.happiness + 2);
    }
  }
  for (const h of s.heresies.filter((x) => !x.provinces.length && !x.adoptedBy.length)) out.push({ title: `${h.name} desaparece`, lines: [`Ya nadie sigue a ${h.prophet}. La herejía se apaga.`], countries: [] });
  s.heresies = s.heresies.filter((x) => x.provinces.length || x.adoptedBy.length);
  return out;
}

/** Para el Máster: los nombres de los dioses de cada fe en las listas. */
export function godsFor(religion: string): God[] {
  return pantheonOf(religion);
}

void TEMPERAMENTS;
void masterRelation;

/** Al arrancar: si este año aún no tiene propuestas de los dioses (partidas de antes), se hacen ahora. */
export function ensureDivineYear() {
  const st = worldState();
  if (!st.meta.started) return;
  const y = st.data.turn!.year;
  if (ds().year !== y) {
    proposeDivineActs(y, Math.random);
    st.save();
  }
}
