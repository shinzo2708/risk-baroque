// Contexto de un reino para resolver su acción del turno: su historia, su
// gente con nombre, su estado actual y lo que hizo en años anteriores. Lo usa
// el motor de reglas de la Mesa automática y, en el futuro, un proveedor de IA
// (que lo recibiría tal cual, como texto y como datos).
import { armySize, CULTURES, provinceAreas, provinceIncome, RELIGIONS, TRAITS, type Country, type Councillor, type MasterAction, type Notable } from '@risk/shared';
import { worldState } from './world.js';
import { db } from './db.js';
import { atWarWith, diplomacyState, relation } from './diplomacy.js';
import { courtOf } from './court.js';
import { loreOf } from './lore.js';
import { currentEvents } from './events.js';

export interface RealmContext {
  country: Country;
  name: string;
  ruler: { title: string; name: string; age: number; traits: string[]; prestige: number; nickname: string | null } | null;
  capital: string;
  culture: string;
  religion: string;
  dynasty: string;
  focus: string;
  history: string;
  /** Guerras con nombre que aparecen en la historia ("la Guerra de la Sal"). */
  namedWars: string[];
  rivals: { id: number; name: string }[];
  friends: { id: number; name: string }[];
  council: Record<string, Councillor | undefined>;
  notables: Notable[];
  regiments: { id: number; name: string; men: number; general: string }[];
  mercenaries: { name: string; captain: string; men: number }[];
  gold: number;
  income: number;
  population: number;
  men: number;
  stability: number;
  laws: Record<string, string>;
  wars: { id: number; name: string }[];
  treaties: string[];
  relations: { id: number; name: string; value: number }[];
  /** Sucesos del año que tocan al reino (peste, sequía, motín…). */
  troubles: { id: string; title: string }[];
  /** Acciones de años anteriores y lo que se detectó en ellas. */
  past: { year: number; title: string; intents: string[] }[];
}

export function buildRealmContext(c: Country): RealmContext {
  const s = worldState();
  const l = loreOf(c);
  const court = courtOf(c);
  const own = [...s.provinces.values()].filter((p) => p.countryId === c.id);
  const areas = provinceAreas(s.terrain, s.provinceMap);
  const cap = c.capital !== null ? s.provinces.get(c.capital) : undefined;
  const armies = (s.data.armies ?? []).filter((a) => a.countryId === c.id).sort((a, b) => armySize(b.units) - armySize(a.units));
  const cname = (id: number) => s.countries.get(id)?.name ?? '¿?';
  const council: Record<string, Councillor | undefined> = {};
  for (const x of court.council) council[x.role] = x;
  const d = diplomacyState();
  const year = s.data.turn?.year ?? 0;
  const pastRows = db.prepare('SELECT data FROM turn_actions WHERE country = ? AND year < ? ORDER BY year DESC LIMIT 4').all(c.id, year) as { data: string }[];
  const troubles = currentEvents()
    .filter((e) => e.countryId === c.id || e.countryId === null)
    .map((e) => ({ id: e.def, title: e.def }));
  return {
    country: c,
    name: c.name,
    ruler: c.ruler
      ? { title: c.ruler.title, name: c.ruler.name, age: c.ruler.age, traits: c.ruler.traits.map((t) => TRAITS.find((x) => x.id === t)?.id ?? t), prestige: court.prestige ?? 0, nickname: court.nickname ?? null }
      : null,
    capital: cap ? cap.city || cap.name : c.name,
    culture: CULTURES.find((x) => x.id === c.culture)?.name ?? c.culture,
    religion: RELIGIONS.find((x) => x.id === c.religion)?.name ?? c.religion,
    dynasty: l.dynasty,
    focus: l.focus,
    history: l.history,
    namedWars: [...new Set((l.history.match(/la Guerra de [^,.;]+/g) ?? []).map((w) => w.replace(/\s+contra\s.*$/, '')))],
    rivals: l.rivals.filter((id) => s.countries.has(id)).map((id) => ({ id, name: cname(id) })),
    friends: l.friends.filter((id) => s.countries.has(id)).map((id) => ({ id, name: cname(id) })),
    council,
    notables: l.notables,
    regiments: armies.map((a) => ({ id: a.id, name: a.name, men: armySize(a.units), general: a.general.name })),
    mercenaries: l.mercenaries.map((m) => ({ name: m.name, captain: m.captain, men: m.men })),
    gold: Math.round(c.treasury),
    income: Math.round(own.reduce((t, p) => t + provinceIncome(p, areas.get(p.id), c), 0)),
    population: own.reduce((t, p) => t + p.population, 0),
    men: armies.reduce((t, a) => t + armySize(a.units), 0),
    stability: own.length ? Math.round(own.reduce((t, p) => t + p.happiness, 0) / own.length) : 50,
    laws: { ...(c.laws ?? {}) } as Record<string, string>,
    wars: atWarWith(c.id).map((id) => ({ id, name: cname(id) })),
    treaties: d.treaties.filter((t) => t.a === c.id || t.b === c.id).map((t) => `${t.kind} con ${cname(t.a === c.id ? t.b : t.a)}`),
    relations: [...s.countries.values()].filter((x) => x.id !== c.id).map((x) => ({ id: x.id, name: x.name, value: relation(c.id, x.id) })),
    troubles,
    past: pastRows.map((r) => {
      const a = JSON.parse(r.data) as MasterAction;
      return { year: a.year, title: a.title, intents: (a.auto?.intents ?? []).map((i) => i.id) };
    }),
  };
}

/** El contexto como texto, para leerlo (o pasárselo a un proveedor de IA). */
export function realmContextText(x: RealmContext): string {
  const who = (c: Councillor | undefined, role: string) => (c ? `${role}: ${c.name} (habilidad ${c.skill}/10, lealtad ${c.loyalty}, ${c.traits.join(', ')}, ambición: ${c.ambition})` : `${role}: vacante`);
  return [
    `REINO: ${x.name}. Capital: ${x.capital}. Cultura ${x.culture}, fe ${x.religion}. Dinastía: ${x.dynasty}. Enfoque: ${x.focus}.`,
    x.ruler ? `GOBERNANTE: ${x.ruler.title} ${x.ruler.name}${x.ruler.nickname ? ` ${x.ruler.nickname}` : ''}, ${x.ruler.age} años, rasgos: ${x.ruler.traits.join(', ') || 'ninguno'}, prestigio ${x.ruler.prestige}.` : 'GOBERNANTE: trono vacante.',
    `CONSEJO: ${[who(x.council.chancellor, 'canciller'), who(x.council.marshal, 'mariscal'), who(x.council.treasurer, 'tesorero'), who(x.council.bishop, 'obispo'), who(x.council.spymaster, 'maestro espía')].join('; ')}.`,
    `PERSONAJES: ${x.notables.map((n) => `${n.name} (${n.role}): ${n.text}`).join(' | ') || 'ninguno'}.`,
    `EJÉRCITO: ${x.men} hombres. Unidades: ${x.regiments.map((r) => `${r.name} (${r.men}, ${r.general})`).join(', ') || 'ninguna'}. Mercenarios: ${x.mercenaries.map((m) => `${m.captain} y ${m.name} (${m.men})`).join(', ') || 'ninguno'}.`,
    `ESTADO: tesoro ${x.gold} oro, ingresos ${x.income}/año, población ${x.population}, estabilidad ${x.stability} %. Leyes: ${Object.entries(x.laws).map(([k, v]) => `${k}=${v}`).join(', ') || 'por defecto'}.`,
    `DIPLOMACIA: guerras con ${x.wars.map((w) => w.name).join(', ') || 'nadie'}; pactos: ${x.treaties.join(', ') || 'ninguno'}; rivales históricos: ${x.rivals.map((r) => r.name).join(', ') || 'ninguno'}; viejos amigos: ${x.friends.map((r) => r.name).join(', ') || 'ninguno'}.`,
    `SUCESOS DEL AÑO: ${x.troubles.map((t) => t.title).join(', ') || 'ninguno'}.`,
    `ACCIONES ANTERIORES: ${x.past.map((p) => `${p.year}: «${p.title}» (${p.intents.join(', ')})`).join(' | ') || 'ninguna'}.`,
    `HISTORIA:\n${x.history}`,
  ].join('\n');
}
