// La vida de la corte. Cada persona de palacio mira al rey con respeto, afecto
// y miedo, y recuerda lo que le hizo; los cortesanos tienen amigos, enemigos,
// amores y facciones; el pueblo, la nobleza y el clero opinan del rey. Cada año
// la gente envejece, enferma y muere, hay duelos, escándalos y sobornos de
// reinos extranjeros, y los consejeros proponen planes concretos que el rey
// acepta con un botón. Lo pequeño se aplica al momento; lo que cambia el mapa
// o el destino de alguien (guerras, cargos, tierras, bodas, destituir,
// ejecutar, mucho oro) va a la Mesa del Máster.
import {
  BUILDING_COST,
  BUILDING_NAMES,
  BUILDINGS,
  CHILD_CONDITIONS,
  COUNCIL_ROLES,
  COURT_OFFICES,
  COURTIER_TRAITS,
  ESTATES,
  FACTIONS,
  LAWS,
  PLAN_INTRIGUES,
  PLAN_KINDS,
  randomAvatar,
  recruitCost,
  TREATY_KINDS,
  UNIT_BLOCK,
  UNIT_TYPES,
  deathChance,
  type BuildingId,
  type Country,
  type CourtDilemma,
  type CourtEffect,
  type CourtLifeView,
  type CourtOffer,
  type CourtOffice,
  type CourtRequestKind,
  type CourtTie,
  type EstateId,
  type EstateView,
  type FactionId,
  type FactionView,
  type CourtGossip,
  type KingRel,
  type Laws,
  type Officer,
  type PlanIntrigue,
  type PlanKind,
  type PlanSpec,
  type Pregnancy,
  type TieKind,
  type TreatyKind,
  type UnitType,
} from '@risk/shared';
import { buildBuilding, countryList, WorldError, worldState } from './world.js';
import { courtOf } from './court.js';
import { addFavor, churchView, deed } from './powers.js';
import { addNews, atWarWith, masterRelation, masterWarState, propose as diploPropose, relation, treatiesBetween } from './diplomacy.js';
import { getOrders, provinceAdjacency, setOrders } from './turns.js';
import { addMarks } from './marks.js';
import { isCoastal } from './naval.js';
import { courtLetter, narrate, notifyCourt, toMesa } from './talk.js';
import { buildRealmContext } from './realmContext.js';
import { ollamaAlive, ollamaJson } from './ollamaProvider.js';
import { z } from 'zod';

const year = () => worldState().data.turn?.year ?? 0;
const rnd = () => Math.random();
const pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, Math.round(v)));

interface Life {
  rel: Record<string, KingRel>;
  ties: CourtTie[];
  estates: Record<EstateId, number>;
  estateWhy: Record<EstateId, { year: number; text: string; d: number }[]>;
  bias: Partial<Record<FactionId, number>>;
  offices: Partial<Record<CourtOffice, Officer>>;
  candidates: { year: number; list: Partial<Record<CourtOffice, Officer[]>> };
  ill: Record<string, string>;
  pregnancy: Pregnancy | null;
  childYear: number;
  bribes: { person: string; name: string; from: number; gold: number; year: number; known: boolean }[];
  gossip: CourtGossip[];
  titles: Record<string, string>;
  seeded: boolean;
}
interface LifeState {
  by: Record<string, Life>;
  offers: CourtOffer[];
  nextOffer: number;
  dilemmas: CourtDilemma[];
  nextDilemma: number;
  nextOfficer: number;
  suggestYear?: number;
}

function ls(): LifeState {
  const d = worldState().data as unknown as { courtLife?: LifeState };
  d.courtLife ??= { by: {}, offers: [], nextOffer: 1, dilemmas: [], nextDilemma: 1, nextOfficer: 1 };
  return d.courtLife;
}

export function lifeOf(c: Country): Life {
  const s = ls();
  const l = (s.by[c.id] ??= {
    rel: {}, ties: [], estates: { pueblo: 50, nobleza: 50, clero: 50 }, estateWhy: { pueblo: [], nobleza: [], clero: [] }, bias: {}, offices: {},
    candidates: { year: 0, list: {} }, ill: {}, pregnancy: null, childYear: 0, bribes: [], gossip: [], titles: {}, seeded: false,
  });
  if (!l.seeded) seedTies(c, l);
  return l;
}

const female = (name: string) => /^(doña|la |sor |madre |dama )/i.test(name) || /^(María|Catalina|Juana|Isabel|Teresa|Ana|Lucía|Francisca|Leonor|Urraca|Mencía|Elvira|Ximena|Sancha|Constanza|Brianda|Inés|Aldonza|Blanca|Berenguela|Beatriz|Violante|Margarita)\b/.test(name);
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// --- Quién es quién (claves estables: «c5», «o2», «x3», «bufon», «h:Alfonso») ---

export interface Someone {
  key: string;
  name: string;
  title: string;
  loyalty: number | null;
  kind: 'consejero' | 'oficial' | 'cortesano' | 'bufon' | 'heredero';
  age: number;
  traits: string[];
  setLoyalty?: (v: number) => void;
}

/** Todos los de palacio a los que les afecta lo que hace el rey. */
export function household(c: Country): Someone[] {
  const out: Someone[] = [];
  for (const x of courtOf(c).council) {
    out.push({ key: `c${x.id}`, name: x.name, title: COUNCIL_ROLES.find((r) => r.id === x.role)!.name.toLowerCase(), loyalty: x.loyalty, kind: 'consejero', age: x.age, traits: x.traits, setLoyalty: (v) => (x.loyalty = clamp(v)) });
  }
  const l = ls().by[c.id];
  for (const o of Object.values(l?.offices ?? {})) {
    if (o) out.push({ key: `o${o.id}`, name: o.name, title: COURT_OFFICES[o.office].name.toLowerCase(), loyalty: o.loyalty, kind: 'oficial', age: o.age, traits: o.traits, setLoyalty: (v) => (o.loyalty = clamp(v)) });
  }
  const talk = (worldState().data as unknown as { talk?: { custom?: Record<string, { id: number; name: string; title: string; loyalty: number; age: number; traits: string[] }[]>; jesters?: Record<string, { name: string; loyalty: number; age: number }> } }).talk;
  for (const x of talk?.custom?.[c.id] ?? []) out.push({ key: `x${x.id}`, name: x.name, title: x.title, loyalty: x.loyalty, kind: 'cortesano', age: x.age, traits: x.traits, setLoyalty: (v) => (x.loyalty = clamp(v)) });
  const j = talk?.jesters?.[c.id];
  if (j) out.push({ key: 'bufon', name: j.name, title: 'bufón', loyalty: j.loyalty, kind: 'bufon', age: j.age, traits: ['deslenguado'], setLoyalty: (v) => (j.loyalty = clamp(v)) });
  for (const h of c.ruler?.heirs ?? []) out.push({ key: `h:${h.name}`, name: h.name, title: h.girl ? 'infanta' : 'infante', loyalty: null, kind: 'heredero', age: h.age, traits: h.character ?? [] });
  return out;
}

/** Clave de relación de una persona del chat («h0» → «h:Alfonso»). */
export function relKey(c: Country, key: string): string {
  const m = /^h(\d+)$/.exec(key);
  if (m) {
    const h = c.ruler?.heirs[Number(m[1])];
    return h ? `h:${h.name}` : key;
  }
  return key;
}
function someone(c: Country, key: string): Someone | undefined {
  return household(c).find((x) => x.key === relKey(c, key));
}

// --- Cómo mira cada uno al rey ---

export function relFor(c: Country, key: string): KingRel {
  const l = lifeOf(c);
  const k = relKey(c, key);
  let r = l.rel[k];
  if (!r) {
    const p = someone(c, k);
    const loy = p?.loyalty ?? 60;
    const cruel = c.ruler?.traits.includes('cruel' as never) ? 20 : 0;
    r = l.rel[k] = { respect: clamp(35 + loy / 3 + (p?.kind === 'consejero' ? 5 : 0)), affection: clamp(p?.kind === 'heredero' ? 65 : loy), fear: clamp(20 + cruel + (p?.kind === 'bufon' ? 15 : 0)), memories: [] };
  }
  return r;
}

/** Cambia cómo mira alguien al rey (y, con ello, su lealtad) y deja un recuerdo. */
export function touchRel(c: Country, key: string, d: { respect?: number; affection?: number; fear?: number }, memory?: string) {
  const r = relFor(c, key);
  r.respect = clamp(r.respect + (d.respect ?? 0));
  r.affection = clamp(r.affection + (d.affection ?? 0));
  r.fear = clamp(r.fear + (d.fear ?? 0));
  const p = someone(c, key);
  const dl = Math.round((d.affection ?? 0) * 0.6 + (d.respect ?? 0) * 0.4 + (d.fear ?? 0) * 0.1);
  if (p?.setLoyalty && p.loyalty !== null && dl) p.setLoyalty(p.loyalty + dl);
  if (memory) {
    const w = (d.affection ?? 0) + (d.respect ?? 0) - Math.max(0, d.fear ?? 0) / 2;
    r.memories.push({ year: year(), text: memory.slice(0, 160), d: Math.round(w) });
    r.memories = r.memories.slice(-8);
  }
}

/** A todos los de palacio a la vez (menos a quien se diga). */
function touchAll(c: Country, d: { respect?: number; affection?: number; fear?: number }, memory?: string, except?: string) {
  for (const p of household(c)) if (p.key !== except) touchRel(c, p.key, d, memory);
}

// --- Lazos entre cortesanos ---

function tieName(c: Country, key: string): string {
  return someone(c, key)?.name ?? (key.startsWith('fuera:') ? key.slice(6) : key);
}
function addTie(c: Country, a: string, b: string, kind: TieKind, secret = false) {
  const l = lifeOf(c);
  l.ties = l.ties.filter((t) => !((t.a === a && t.b === b) || (t.a === b && t.b === a)));
  l.ties.push({ a, b, kind, since: year(), ...(secret ? { secret } : {}), names: [tieName(c, a), tieName(c, b)] });
  l.ties = l.ties.slice(-40);
}
function tiesOf(c: Country, key: string): CourtTie[] {
  return lifeOf(c).ties.filter((t) => t.a === key || t.b === key);
}
function seedTies(c: Country, l: Life) {
  l.seeded = true;
  const council = courtOf(c).council;
  for (const x of council) if (x.feud) {
    const f = council.find((q) => q.id === x.feud);
    if (f) l.ties.push({ a: `c${x.id}`, b: `c${f.id}`, kind: 'enemistad', since: year(), names: [x.name, f.name] });
  }
  const fac = (k: string) => factionOfKey(c, k);
  for (let i = 0; i < council.length; i++) for (let j = i + 1; j < council.length; j++) {
    const a = `c${council[i].id}`, b = `c${council[j].id}`;
    if (l.ties.some((t) => (t.a === a && t.b === b) || (t.a === b && t.b === a))) continue;
    if (fac(a) === fac(b) && rnd() < 0.5) l.ties.push({ a, b, kind: 'amistad', since: year(), names: [council[i].name, council[j].name] });
    else if (fac(a) !== fac(b) && rnd() < 0.12) l.ties.push({ a, b, kind: 'rivalidad', since: year(), names: [council[i].name, council[j].name] });
  }
  const hs = c.ruler?.heirs ?? [];
  if (hs.length >= 2 && Math.abs(hs[0].age - hs[1].age) <= 6) l.ties.push({ a: `h:${hs[0].name}`, b: `h:${hs[1].name}`, kind: 'rivalidad', since: year(), names: [hs[0].name, hs[1].name] });
}

// --- Facciones ---

function factionOfKey(c: Country, key: string): FactionId | undefined {
  const score: Record<FactionId, number> = { espada: 0, pluma: 0, cruz: 0, sombra: 0 };
  if (key.startsWith('c')) {
    const x = courtOf(c).council.find((q) => `c${q.id}` === key);
    if (!x) return undefined;
    const base: Record<string, FactionId> = { marshal: 'espada', chancellor: 'pluma', treasurer: 'pluma', bishop: 'cruz', spymaster: 'sombra' };
    score[base[x.role]] += 3;
    for (const t of x.traits) {
      if (t === 'valiente' || t === 'ambicioso') score.espada += 2;
      if (t === 'honrado' || t === 'erudito' || t === 'cobarde') score.pluma += 2;
      if (t === 'piadoso') score.cruz += 3;
      if (t === 'astuto' || t === 'chismoso' || t === 'codicioso') score.sombra += 2;
    }
  } else if (key.startsWith('o')) {
    const o = Object.values(lifeOf(c).offices).find((q) => q && `o${q.id}` === key);
    if (!o) return undefined;
    score[o.office === 'capitan' ? 'espada' : o.office === 'medico' ? 'pluma' : 'sombra'] += 3;
  } else return undefined;
  return (Object.entries(score) as [FactionId, number][]).sort((a, b) => b[1] - a[1])[0][0];
}
export function factionOf(c: Country, key: string): FactionId | undefined {
  return factionOfKey(c, relKey(c, key));
}

function factionMood(c: Country, f: FactionId): { mood: number; why: string[] } {
  const why: string[] = [];
  let m = 50;
  const add = (d: number, t: string) => {
    if (!d) return;
    m += d;
    why.push(`${d > 0 ? '+' : '−'} ${t}`);
  };
  const laws = { tax: 'normales', levy: 'voluntarios', faith: 'tolerancia', ...(c.laws ?? {}) } as Laws;
  const wars = atWarWith(c.id).length;
  const ctx = buildRealmContext(c);
  const trades = countryList().filter((o) => o.id !== c.id && treatiesBetween(c.id, o.id).some((t) => t.kind === 'trade')).length;
  if (f === 'espada') {
    add(wars ? 15 : -6, wars ? 'hay guerra y gloria que ganar' : 'tanta paz les aburre');
    add(ctx.men >= 3000 ? 8 : -6, ctx.men >= 3000 ? 'el ejército es grande' : 'el ejército es pequeño');
    add(laws.levy === 'leva' ? 8 : 0, 'hay leva forzosa');
  } else if (f === 'pluma') {
    add(-Math.min(20, wars * 9), 'las guerras arruinan el comercio');
    add(Math.min(18, trades * 6), 'hay rutas de comercio');
    add(c.treasury > 1000 ? 10 : c.treasury < 150 ? -10 : 0, c.treasury > 1000 ? 'las arcas están llenas' : 'las arcas están vacías');
    add(laws.tax === 'altos' ? -6 : laws.tax === 'bajos' ? 5 : 0, laws.tax === 'altos' ? 'los impuestos ahogan a los mercaderes' : 'los impuestos son bajos');
  } else if (f === 'cruz') {
    add(laws.faith === 'estricta' ? 15 : -8, laws.faith === 'estricta' ? 'la fe es estricta' : 'se tolera a los de otra fe');
    try {
      const fav = churchView(c.id).favor;
      add(Math.max(-15, Math.min(15, Math.round(fav / 3))), fav >= 0 ? 'la fe os favorece' : 'la fe os mira mal');
    } catch {
      /* sin iglesia */
    }
  } else {
    add(c.treasury > 600 ? 8 : -4, c.treasury > 600 ? 'hay oro que repartir' : 'no hay nada que rascar');
    add(Math.min(12, (courtOf(c).deeds.intrigues ?? 0) * 3), 'el rey sabe intrigar');
  }
  const b = lifeOf(c).bias[f] ?? 0;
  add(Math.round(b), b >= 0 ? 'el rey ha seguido sus consejos' : 'el rey ha despreciado sus consejos');
  return { mood: clamp(m), why };
}

export function factionsOf(c: Country): FactionView[] {
  const hh = household(c).filter((p) => p.kind === 'consejero' || p.kind === 'oficial');
  return (Object.keys(FACTIONS) as FactionId[]).map((f) => {
    const members = hh.filter((p) => factionOfKey(c, p.key) === f);
    const council = courtOf(c).council;
    const leader = [...members].sort((a, b) => (council.find((q) => `c${q.id}` === b.key)?.skill ?? 3) - (council.find((q) => `c${q.id}` === a.key)?.skill ?? 3))[0];
    const fm = factionMood(c, f);
    return { id: f, name: FACTIONS[f].name, icon: FACTIONS[f].icon, wants: FACTIONS[f].wants, members: members.map((m) => m.key), names: members.map((m) => m.name), leader: leader?.key ?? null, mood: fm.mood, why: fm.why };
  });
}
function nudgeFaction(c: Country, f: FactionId | undefined, d: number) {
  if (!f) return;
  const l = lifeOf(c);
  l.bias[f] = Math.max(-25, Math.min(25, (l.bias[f] ?? 0) + d));
}

// --- Pueblo, nobleza y clero ---

export function shiftEstate(c: Country, e: EstateId, d: number, why: string) {
  if (!d) return;
  const l = lifeOf(c);
  l.estates[e] = clamp(l.estates[e] + d);
  l.estateWhy[e].push({ year: year(), text: why.slice(0, 140), d: Math.round(d) });
  l.estateWhy[e] = l.estateWhy[e].slice(-6);
}
function avgHappiness(c: Country): number {
  const own = [...worldState().provinces.values()].filter((p) => p.countryId === c.id);
  return own.length ? own.reduce((s, p) => s + p.happiness, 0) / own.length : 50;
}
export function estateValue(c: Country, e: EstateId): number {
  const l = lifeOf(c);
  return e === 'pueblo' ? clamp(l.estates.pueblo * 0.5 + avgHappiness(c) * 0.5) : l.estates[e];
}
export function estatesOf(c: Country): EstateView[] {
  const l = lifeOf(c);
  const effect: Record<EstateId, [string, string, string]> = {
    pueblo: ['Hay motines: baja el contento y puede estallar una revuelta.', 'Murmura, pero aguanta.', 'Os aclama por las calles: sube el contento.'],
    nobleza: ['Los nobles conspiran: vuestros consejeros pierden lealtad.', 'Os sirve sin entusiasmo.', 'Os sirve con gusto: vuestros consejeros ganan lealtad.'],
    clero: ['Los púlpitos os critican: baja el favor de vuestra fe.', 'Reza por vos lo justo.', 'Reza por vos en cada misa: sube el favor de vuestra fe.'],
  };
  return (Object.keys(ESTATES) as EstateId[]).map((e) => {
    const v = estateValue(c, e);
    return { id: e, name: ESTATES[e].name, icon: ESTATES[e].icon, value: v, why: [...l.estateWhy[e]].reverse(), effect: effect[e][v < 30 ? 0 : v > 70 ? 2 : 1] };
  });
}

// --- Cargos nuevos: médico, astrólogo, capitán de la guardia ---

const OFF_M = ['Andrés', 'Bernardino', 'Cosme', 'Damián', 'Ezequiel', 'Fabián', 'Hernando', 'Jerónimo', 'Lorenzo', 'Nicolás', 'Sebastián', 'Tadeo'];
const OFF_F = ['Beatriz', 'Casilda', 'Dorotea', 'Eulalia', 'Jimena', 'Luisa', 'Olalla', 'Petronila'];
const OFF_LAST = ['de Laguna', 'Vesalio', 'Paracelso', 'de Torres', 'Arias', 'de Monzón', 'Villalobos', 'de Castro', 'Herrera', 'de Ávila', 'Ruiz', 'Montoya', 'del Pino'];
const OFF_TITLE: Record<CourtOffice, [string, string]> = { medico: ['el doctor', 'la doctora'], astrologo: ['maese', 'la sabia'], capitan: ['el capitán', 'la capitana'] };

function newOfficer(office: CourtOffice): Officer {
  const s = ls();
  const girl = office !== 'capitan' ? rnd() < 0.3 : rnd() < 0.15;
  const av = randomAvatar(rnd);
  if (girl) av.parts.beard = 0;
  if (office === 'capitan') av.parts.item = 2;
  const t1 = pick(COURTIER_TRAITS).id;
  const t2 = pick(COURTIER_TRAITS).id;
  return { id: s.nextOfficer++, office, name: `${OFF_TITLE[office][girl ? 1 : 0]} ${pick(girl ? OFF_F : OFF_M)} ${pick(OFF_LAST)}`, age: 26 + Math.floor(rnd() * 34), skill: 3 + Math.floor(rnd() * 7), loyalty: 55 + Math.floor(rnd() * 30), traits: t1 === t2 ? [t1] : [t1, t2], avatar: av };
}
function candidatesOf(c: Country): Partial<Record<CourtOffice, Officer[]>> {
  const l = lifeOf(c);
  if (l.candidates.year !== year()) {
    l.candidates = { year: year(), list: {} };
    for (const o of Object.keys(COURT_OFFICES) as CourtOffice[]) if (!l.offices[o]) l.candidates.list[o] = [newOfficer(o), newOfficer(o)];
  }
  return l.candidates.list;
}
export function officerOf(c: Country, office: CourtOffice): Officer | undefined {
  return lifeOf(c).offices[office];
}
const officeSkill = (c: Country, o: CourtOffice) => {
  const x = officerOf(c, o);
  return x && x.loyalty >= 25 ? x.skill : 0;
};

// --- Ofertas: planes y peticiones que el rey acepta o rechaza ---

const IMPORTANT: PlanKind[] = ['destituir', 'ejecutar', 'nombrar', 'tierras', 'guerra', 'boda', 'legitimar'];
function isImportant(p: PlanSpec): boolean {
  if (IMPORTANT.includes(p.kind)) return true;
  if (p.kind === 'oro' && (p.gold ?? 0) > 200) return true;
  return false;
}

const provName = (id?: number) => (id === undefined ? '' : worldState().provinces.get(id)?.name ?? '?');
const realmName = (id?: number) => (id === undefined ? '' : worldState().countries.get(id)?.name ?? '?');

/** Lo que cuesta y lo que hará un plan, contado al rey. Lanza si no tiene sentido. */
export function describePlan(c: Country, p: PlanSpec): { title: string; cost: number; effects: string[] } {
  const st = worldState();
  const own = (id?: number) => id !== undefined && st.provinces.get(id)?.countryId === c.id;
  const who = p.target ? someone(c, p.target)?.name ?? p.targetName ?? 'alguien' : p.targetName ?? '';
  switch (p.kind) {
    case 'ley': {
      const law = p.law && LAWS[p.law];
      const opt = law && (law.options as readonly { id: string; name: string; desc: string }[]).find((o) => o.id === p.value);
      if (!law || !opt) throw new WorldError('Esa ley no existe.');
      if ((c.laws ?? ({} as Partial<Laws>))[p.law!] === p.value) throw new WorldError('Esa ley ya está en vigor.');
      const est: Record<string, string> = { bajos: 'el pueblo lo agradecerá', altos: 'el pueblo y la nobleza protestarán', leva: 'el pueblo lo odiará y los capitanes lo aplaudirán', voluntarios: 'el pueblo respira', estricta: 'el clero lo celebrará', tolerancia: 'el clero refunfuñará' };
      return { title: `${law.name}: ${opt.name.toLowerCase()}`, cost: 0, effects: [opt.desc, est[opt.id] ?? ''].filter(Boolean) };
    }
    case 'impuesto': {
      const g = Math.max(80, Math.round(buildRealmContext(c).income * 0.4));
      return { title: 'Impuesto extraordinario', cost: 0, effects: [`Entran unos ${g} de oro ahora`, '−5 de contento en todo el reino', 'El pueblo y la nobleza se quejarán'] };
    }
    case 'obra': {
      if (!own(p.province)) throw new WorldError('Esa provincia no es vuestra.');
      const b = p.building as BuildingId;
      if (!BUILDINGS.includes(b)) throw new WorldError('Ese edificio no existe.');
      if (st.provinces.get(p.province!)!.buildings[b]) throw new WorldError(`${provName(p.province)} ya tiene ${BUILDING_NAMES[b].toLowerCase()}.`);
      if (b === 'port' && !isCoastal(p.province!)) throw new WorldError('Un puerto solo se puede hacer en la costa.');
      return { title: `${BUILDING_NAMES[b]} en ${provName(p.province)}`, cost: BUILDING_COST[b], effects: [`Se levanta ${BUILDING_NAMES[b].toLowerCase()} en ${provName(p.province)}`, 'Se verán las obras en el mapa', b === 'church' ? 'El clero lo agradecerá' : 'Da trabajo: el pueblo lo agradecerá'] };
    }
    case 'reclutar': {
      const u = UNIT_TYPES.find((x) => x.id === p.unit);
      if (!u) throw new WorldError('Ese tipo de tropa no existe.');
      const amount = Math.max(UNIT_BLOCK, Math.round((p.amount ?? 300) / UNIT_BLOCK) * UNIT_BLOCK);
      p.amount = amount;
      if (!own(p.province)) p.province = c.capital ?? undefined;
      if (!own(p.province)) throw new WorldError('No hay dónde reclutar.');
      return { title: `Reclutar ${amount} de ${u.name.toLowerCase()} en ${provName(p.province)}`, cost: recruitCost(u.id as UnitType, amount), effects: ['Se suma a vuestras órdenes del año (las podéis cambiar en el panel de órdenes)', 'Se verá el campamento en el mapa'] };
    }
    case 'marchar': {
      const a = (st.data.armies ?? []).find((x) => x.id === p.army && x.countryId === c.id);
      if (!a) throw new WorldError('Ese ejército no es vuestro.');
      if (p.to === undefined || !st.provinces.has(p.to)) throw new WorldError('No se sabe adónde marchar.');
      return { title: `${a.name} marcha a ${provName(p.to)}`, cost: 0, effects: ['Se suma a vuestras órdenes del año', st.provinces.get(p.to)!.countryId !== c.id && st.provinces.get(p.to)!.countryId !== null ? `Entrar en ${provName(p.to)} es atacar a ${realmName(st.provinces.get(p.to)!.countryId!)}` : 'Marcha por tierras propias o libres'] };
    }
    case 'pacto': {
      const o = p.realm !== undefined ? st.countries.get(p.realm) : undefined;
      if (!o || o.id === c.id) throw new WorldError('Ese reino no existe.');
      const k = p.treaty as TreatyKind;
      if (!(k in TREATY_KINDS) || k === 'marriage' || k === 'tribute') throw new WorldError('Ese pacto no se puede proponer así.');
      return { title: `${TREATY_KINDS[k].name} con ${o.name}`, cost: 0, effects: [o.ownerId ? `Se envía la propuesta al rey de ${o.name}; él decide` : `Una embajada va a ${o.name}: mejora la relación`, TREATY_KINDS[k].desc] };
    }
    case 'intriga': {
      const o = p.realm !== undefined ? st.countries.get(p.realm) : undefined;
      if (!o || o.id === c.id) throw new WorldError('Ese reino no existe.');
      const it = PLAN_INTRIGUES[p.intrigue as PlanIntrigue];
      if (!it) throw new WorldError('Esa intriga no existe.');
      return { title: `${it.name} (${o.name})`, cost: it.cost, effects: [`Sale bien más o menos ${Math.round(chanceOf(c, p.intrigue as PlanIntrigue) * 100)} de cada 100 veces`, 'Si pillan al agente, la relación se hunde y se sabrá en las cortes'] };
    }
    case 'fiesta': {
      const f = p.feast ?? 'banquete';
      const cost = f === 'torneo' ? 250 : f === 'fiesta' ? 150 : 120;
      return { title: f === 'torneo' ? 'Un torneo en la corte' : f === 'fiesta' ? 'Fiestas populares en la capital' : 'Un gran banquete', cost, effects: [f === 'fiesta' ? 'El pueblo lo celebrará' : 'La nobleza lo celebrará', 'La corte os querrá un poco más', '+ prestigio', 'Se verá en el mapa'] };
    }
    case 'ceremonia':
      return { title: 'Una procesión solemne', cost: 80, effects: ['El clero lo celebrará', 'Sube el favor de vuestra fe', 'Se verá la procesión en el mapa'] };
    case 'limosna':
      return { title: 'Reparto de pan y limosna', cost: 100, effects: ['+ contento en las provincias más pobres', 'El pueblo y el clero lo agradecerán'] };
    case 'regalo': {
      if (!p.target || !someone(c, p.target)) throw new WorldError('¿A quién?');
      const g = Math.max(10, Math.min(500, Math.round(p.gold ?? 50)));
      p.gold = g;
      return { title: `Regalo a ${who}`, cost: g, effects: [`${who} os lo agradecerá`, 'Sus rivales lo verán con envidia'] };
    }
    case 'oro': {
      const g = Math.max(10, Math.min(2000, Math.round(p.gold ?? 50)));
      p.gold = g;
      return { title: `${g} de oro para ${who}`, cost: g, effects: [`${who} os lo agradecerá`] };
    }
    case 'favor':
      return { title: `Un favor a ${who}`, cost: 0, effects: [`${who} os lo agradecerá`] };
    case 'perdon':
      return { title: `Perdonar a ${who}`, cost: 0, effects: ['Os llamarán justo', `${who} os lo agradecerá`] };
    case 'destituir':
      if (!p.target || !someone(c, p.target) || p.target.startsWith('h:')) throw new WorldError('A esa persona no se la puede destituir.');
      return { title: `Destituir a ${who}`, cost: 0, effects: [`${who} deja la corte`, 'Los demás os temerán un poco más', 'Sus amigos os lo tendrán en cuenta'] };
    case 'ejecutar':
      if (!p.target || !someone(c, p.target)) throw new WorldError('¿A quién?');
      return { title: `Ejecutar a ${who}`, cost: 0, effects: [`${who} muere en el cadalso`, 'Todos os temerán', 'La nobleza se escandaliza', 'Os llamarán cruel'] };
    case 'nombrar':
      return { title: `Dar a ${who} ${p.value ? `el título de ${p.value}` : 'un cargo'}`, cost: 0, effects: [`${who} os será más leal`, 'Sus rivales se morderán las uñas'] };
    case 'tierras':
      return { title: `Tierras para ${who}${p.province !== undefined ? ` en ${provName(p.province)}` : ''}`, cost: 0, effects: [`${who} os será mucho más leal`, 'La nobleza lo verá bien', p.province !== undefined ? `${provName(p.province)} tendrá nuevo señor` : ''].filter(Boolean) };
    case 'guerra': {
      const o = p.realm !== undefined ? st.countries.get(p.realm) : undefined;
      if (!o || o.id === c.id) throw new WorldError('Ese reino no existe.');
      return { title: `Declarar la guerra a ${o.name}`, cost: 0, effects: ['Se rompen los pactos y empieza la guerra', 'El partido de la espada lo celebrará; el de la pluma, no'] };
    }
    case 'boda':
      return { title: `Una boda para ${who || 'la casa'}${p.realm !== undefined ? ` con ${realmName(p.realm)}` : ''}`, cost: 0, effects: ['Une a las familias', 'La nobleza lo celebrará'] };
    case 'legitimar':
      return { title: `Legitimar a ${who}`, cost: 0, effects: [`${who} entra en la sucesión como hijo legítimo`, 'El clero y la nobleza murmurarán'] };
  }
  throw new WorldError('Ese plan no existe.');
}

function chanceOf(c: Country, it: PlanIntrigue): number {
  const spy = courtOf(c).council.find((x) => x.role === 'spymaster');
  return Math.min(0.95, PLAN_INTRIGUES[it].chance + (spy && spy.loyalty >= 35 ? spy.skill * 0.025 : 0));
}

/** Pone una oferta delante del rey (si no hay ya una igual abierta). */
export function offer(c: Country, person: string, who: string, origin: CourtOffer['origin'], plan: PlanSpec, text: string): CourtOffer | null {
  let d: ReturnType<typeof describePlan>;
  try {
    d = describePlan(c, plan);
  } catch {
    return null;
  }
  const s = ls();
  const same = s.offers.find((o) => o.country === c.id && o.status === 'abierta' && o.plan.kind === plan.kind && (o.person === person || JSON.stringify(o.plan) === JSON.stringify(plan)));
  if (same) return null;
  if (s.offers.filter((o) => o.country === c.id && o.status === 'abierta').length >= 12) return null;
  const o: CourtOffer = { id: s.nextOffer++, country: c.id, person, who, origin, title: d.title, text: text.slice(0, 400), plan, cost: d.cost, effects: d.effects, important: isImportant(plan), status: 'abierta', year: year(), at: Date.now() };
  s.offers.push(o);
  s.offers = s.offers.filter((x) => x.status === 'abierta' || x.year >= year() - 2);
  worldState().save();
  notifyCourt(c, person);
  return o;
}

const REQ_KIND: Partial<Record<PlanKind, CourtRequestKind>> = { destituir: 'destituir', ejecutar: 'ejecutar', guerra: 'guerra', nombrar: 'cargo', tierras: 'tierras', boda: 'boda', oro: 'oro' };

/** Lo que el rey decide (en el chat o con el botón): se aplica ya o va a la Mesa. */
export function decidePlan(c: Country, person: string, who: string, plan: PlanSpec, why: string, offerId?: number, how: 'consejo' | 'peticion' | 'orden' = 'orden'): { mesa: boolean; text: string } {
  const d = describePlan(c, plan);
  if (isImportant(plan)) {
    const name = who.split(',')[0];
    toMesa(c, { key: person, name, title: who.split(',').slice(1).join(',').trim() || '' }, REQ_KIND[plan.kind] ?? 'plan', `${d.title}. ${why}`.slice(0, 500), {}, {}, 'plan', { plan, offer: offerId, effects: d.effects });
    return { mesa: true, text: `⚖ «${d.title}»: lo decidirá el Máster. Os llegará carta.` };
  }
  const lines = execPlan(c, plan, person, how);
  return { mesa: false, text: `✓ ${d.title}. ${lines.join('. ')}.` };
}

function mark(c: Country, scene: string, label: string, province?: number, years = 1) {
  addMarks(c, { scenes: [{ scene: scene as never, ...(province !== undefined ? { province } : {}), years }] }, label, year() - 1);
}
function payOrFail(c: Country, cost: number) {
  if (cost > c.treasury) throw new WorldError(`Cuesta ${cost} de oro y en el tesoro hay ${Math.floor(c.treasury)}.`);
  c.treasury = Math.round((c.treasury - cost) * 10) / 10;
}

/** Hace el plan. Devuelve lo que ha pasado, en frases cortas. */
export function execPlan(c: Country, p: PlanSpec, by: string, how: 'consejo' | 'peticion' | 'orden' = 'consejo'): string[] {
  const st = worldState();
  const d = describePlan(c, p);
  const out: string[] = [];
  const byFaction = by ? factionOf(c, by) : undefined;
  const target = p.target ? someone(c, p.target) : undefined;
  const tname = target?.name ?? p.targetName ?? 'alguien';
  switch (p.kind) {
    case 'ley': {
      c.laws = { tax: 'normales', levy: 'voluntarios', faith: 'tolerancia', ...(c.laws ?? {}), [p.law!]: p.value } as Laws;
      const fx: Record<string, [EstateId, number][]> = { bajos: [['pueblo', 8], ['nobleza', 3]], altos: [['pueblo', -10], ['nobleza', -5]], normales: [], leva: [['pueblo', -8], ['nobleza', 4]], voluntarios: [['pueblo', 4]], estricta: [['clero', 12], ['pueblo', -3]], tolerancia: [['clero', -8], ['pueblo', 2]] };
      for (const [e, v] of fx[p.value!] ?? []) shiftEstate(c, e, v, `Nueva ley: ${d.title.toLowerCase()}`);
      mark(c, 'propaganda', `Pregón: ${d.title}`);
      out.push('Los pregoneros lo anuncian en cada plaza');
      break;
    }
    case 'impuesto': {
      const g = Math.max(80, Math.round(buildRealmContext(c).income * 0.4));
      c.treasury = Math.round(c.treasury + g);
      for (const pr of st.provinces.values()) if (pr.countryId === c.id) pr.happiness = clamp(pr.happiness - 5);
      shiftEstate(c, 'pueblo', -8, 'Un impuesto extraordinario');
      shiftEstate(c, 'nobleza', -4, 'Un impuesto extraordinario');
      mark(c, 'propaganda', 'Recaudadores del impuesto extraordinario');
      out.push(`Entran ${g} de oro`, 'el reino refunfuña');
      break;
    }
    case 'obra': {
      if (!c.ownerId) throw new WorldError('Ese reino no tiene rey.');
      buildBuilding(c.ownerId, p.province, p.building);
      mark(c, 'obras', d.title, p.province, 2);
      deed(c, 'works');
      if (p.building === 'church') shiftEstate(c, 'clero', 5, d.title);
      else shiftEstate(c, 'pueblo', 2, d.title);
      out.push(`Salen ${d.cost} de oro`, 'ya se ven los andamios');
      break;
    }
    case 'reclutar': {
      if (!c.ownerId) throw new WorldError('Ese reino no tiene rey.');
      const o = getOrders(c.ownerId);
      o.recruit.push({ province: p.province!, type: p.unit as UnitType, amount: p.amount!, armyId: null });
      setOrders(c.ownerId, o);
      mark(c, 'leva', d.title, p.province);
      nudgeFaction(c, 'espada', 4);
      out.push('Queda en vuestras órdenes del año: se reclutan al resolverse');
      break;
    }
    case 'marchar': {
      if (!c.ownerId) throw new WorldError('Ese reino no tiene rey.');
      const a = st.data.armies!.find((x) => x.id === p.army)!;
      const path = routeTo(a.province, p.to!);
      if (!path) throw new WorldError(`No hay camino de ${provName(a.province)} a ${provName(p.to)}.`);
      const o = getOrders(c.ownerId);
      o.moves = o.moves.filter((m) => m.armyId !== a.id);
      o.moves.push({ armyId: a.id, to: p.to!, path });
      setOrders(c.ownerId, o);
      out.push(`Queda en vuestras órdenes del año: ${path.length} jornadas de marcha`);
      break;
    }
    case 'pacto': {
      const o = st.countries.get(p.realm!)!;
      if (o.ownerId && c.ownerId) {
        diploPropose(c.ownerId, { to: o.id, kind: p.treaty });
        out.push(`La propuesta viaja a ${o.name}`);
      } else {
        masterRelation(c.id, o.id, 12);
        out.push(`La embajada vuelve de ${o.name} con buenas palabras (+12 de relación)`);
      }
      nudgeFaction(c, 'pluma', 4);
      break;
    }
    case 'intriga': {
      payOrFail(c, d.cost);
      out.push(...runIntrigue(c, p.realm!, p.intrigue as PlanIntrigue));
      deed(c, 'intrigues');
      mark(c, 'espionaje', d.title);
      nudgeFaction(c, 'sombra', 5);
      break;
    }
    case 'fiesta': {
      payOrFail(c, d.cost);
      const f = p.feast ?? 'banquete';
      for (const pr of st.provinces.values()) if (pr.countryId === c.id) pr.happiness = clamp(pr.happiness + (pr.id === c.capital ? 8 : 2));
      shiftEstate(c, f === 'fiesta' ? 'pueblo' : 'nobleza', 8, d.title);
      if (f === 'fiesta') shiftEstate(c, 'nobleza', 2, d.title);
      courtOf(c).prestige = (courtOf(c).prestige ?? 0) + (f === 'torneo' ? 12 : 6);
      touchAll(c, { affection: 3 }, `Disfrutó de ${d.title.toLowerCase()} en ${year()}`);
      mark(c, f === 'torneo' ? 'torneo' : f === 'fiesta' ? 'fiesta' : 'banquete', d.title);
      addNews(`${f === 'torneo' ? 'Torneo' : f === 'fiesta' ? 'Fiestas' : 'Banquete'} en la corte de ${c.name}`, f === 'torneo' ? `Lanzas rotas, damas en las tribunas y un campeón aclamado en ${provName(c.capital ?? undefined)}.` : f === 'fiesta' ? `Hogueras, vino y baile en las calles de ${provName(c.capital ?? undefined)}: el rey invita.` : `Cisnes asados, músicos y brindis hasta el alba en el palacio de ${c.name}.`, [c.id]);
      out.push(`Salen ${d.cost} de oro`, 'la corte y la capital lo celebran');
      break;
    }
    case 'ceremonia': {
      payOrFail(c, d.cost);
      addFavor(c.id, 2);
      shiftEstate(c, 'clero', 10, 'Una procesión solemne');
      shiftEstate(c, 'pueblo', 3, 'Una procesión solemne');
      mark(c, 'procesion', 'Procesión solemne por el rey');
      nudgeFaction(c, 'cruz', 5);
      out.push(`Salen ${d.cost} de oro`, 'cirios, incienso y campanas: el clero bendice al rey');
      break;
    }
    case 'limosna': {
      payOrFail(c, d.cost);
      const poor = [...st.provinces.values()].filter((pr) => pr.countryId === c.id).sort((a, b) => a.happiness - b.happiness).slice(0, 3);
      for (const pr of poor) pr.happiness = clamp(pr.happiness + 6);
      shiftEstate(c, 'pueblo', 10, 'Reparto de pan y limosna');
      shiftEstate(c, 'clero', 3, 'Reparto de pan y limosna');
      deed(c, 'mercy');
      if (poor[0]) mark(c, 'fiesta', 'Reparto de pan del rey', poor[0].id);
      out.push(`Salen ${d.cost} de oro`, `pan para ${poor.map((x) => x.name).join(', ') || 'los pobres'}`);
      break;
    }
    case 'regalo':
    case 'oro': {
      payOrFail(c, d.cost);
      if (target) {
        touchRel(c, target.key, { affection: Math.min(15, 4 + Math.round(d.cost / 25)), respect: 1 }, `El rey le dio ${d.cost} de oro (${year()})`);
        for (const t of tiesOf(c, target.key).filter((x) => x.kind === 'enemistad' || x.kind === 'rivalidad')) touchRel(c, t.a === target.key ? t.b : t.a, { affection: -2 }, `Vio cómo el rey colmaba de oro a ${target.name}`);
      }
      out.push(`Salen ${d.cost} de oro`, `${tname} se inclina agradecid${female(tname) ? 'a' : 'o'}`);
      break;
    }
    case 'favor':
      if (target) touchRel(c, target.key, { affection: 6, respect: 1 }, `El rey le hizo un favor en ${year()}`);
      out.push(`${tname} queda en deuda con vos`);
      break;
    case 'perdon':
      if (target) touchRel(c, target.key, { affection: 8, fear: -4 }, `El rey le perdonó en ${year()}`);
      deed(c, 'mercy');
      out.push(`${tname} besa vuestra mano`);
      break;
    case 'destituir': {
      if (!target) throw new WorldError('Esa persona ya no está en la corte.');
      removePerson(c, target.key);
      touchAll(c, { fear: 5, affection: -1 }, `Vio caer a ${target.name} en ${year()}`);
      for (const t of tiesOf(c, target.key).filter((x) => x.kind === 'amistad' || x.kind === 'amor')) touchRel(c, t.a === target.key ? t.b : t.a, { affection: -8 }, `El rey destituyó a su amigo ${target.name}`);
      shiftEstate(c, 'nobleza', -3, `Destituyen a ${target.name}`);
      addNews(`Caída en desgracia en ${c.name}`, `${target.name}, ${target.title}, ha sido apartado de la corte por orden del rey.`, [c.id]);
      out.push(`${target.name} recoge sus cosas y deja palacio`);
      break;
    }
    case 'ejecutar': {
      if (!target) throw new WorldError('Esa persona ya no está en la corte.');
      if (target.kind === 'heredero') {
        c.ruler!.heirs = c.ruler!.heirs.filter((h) => `h:${h.name}` !== target.key);
      } else removePerson(c, target.key);
      touchAll(c, { fear: 12, affection: -4 }, `Vio rodar la cabeza de ${target.name} en ${year()}`);
      shiftEstate(c, 'nobleza', -8, `Ejecutan a ${target.name}`);
      shiftEstate(c, 'pueblo', rnd() < 0.5 ? 3 : -3, `Ejecución pública de ${target.name}`);
      deed(c, 'cruelty', 2);
      mark(c, 'propaganda', `Cadalso: ejecución de ${target.name}`);
      addNews(`Cadalso en ${c.name}`, `${target.name}, ${target.title}, ha sido ejecutado en la plaza mayor ante una multitud. Nadie en la corte se atreve a hablar.`, [c.id]);
      out.push(`${target.name} sube al cadalso`, 'la corte tiembla');
      break;
    }
    case 'nombrar':
    case 'tierras': {
      if (target) {
        const title = p.kind === 'tierras' ? `señor${female(target.name) ? 'a' : ''} de ${p.province !== undefined ? provName(p.province) : 'unas tierras del rey'}` : p.value || 'un nuevo cargo';
        lifeOf(c).titles[target.key] = title.slice(0, 60);
        touchRel(c, target.key, { affection: p.kind === 'tierras' ? 15 : 10, respect: 5 }, `El rey le hizo ${title} en ${year()}`);
        for (const t of tiesOf(c, target.key).filter((x) => x.kind === 'rivalidad' || x.kind === 'enemistad')) touchRel(c, t.a === target.key ? t.b : t.a, { affection: -6 }, `El rey encumbró a su rival ${target.name}`);
        out.push(`${target.name} es ahora ${title}`);
      }
      if (p.kind === 'tierras') {
        shiftEstate(c, 'nobleza', 4, `${tname} recibe tierras`);
        if (p.province !== undefined) {
          const pr = st.provinces.get(p.province);
          if (pr) pr.happiness = clamp(pr.happiness - 3);
        }
      }
      break;
    }
    case 'guerra': {
      masterWarState(c.id, p.realm!, true);
      nudgeFaction(c, 'espada', 12);
      nudgeFaction(c, 'pluma', -8);
      mark(c, 'desfile', `Guerra a ${realmName(p.realm)}`);
      addNews(`¡${c.name} declara la guerra a ${realmName(p.realm)}!`, `Los heraldos de ${c.name} han arrojado el guante: hay guerra con ${realmName(p.realm)}.`, [c.id, p.realm!]);
      out.push(`Guerra con ${realmName(p.realm)}`);
      break;
    }
    case 'boda': {
      if (p.realm !== undefined) masterRelation(c.id, p.realm, 20);
      if (target) touchRel(c, target.key, { affection: 10 }, `El rey concertó una boda para los suyos en ${year()}`);
      shiftEstate(c, 'nobleza', 3, 'Una boda en la corte');
      mark(c, 'banquete', `Boda: ${d.title}`);
      out.push('Se fija la fecha y se encargan los vestidos');
      break;
    }
    case 'legitimar': {
      const h = c.ruler?.heirs.find((x) => `h:${x.name}` === p.target);
      if (h) h.bastard = false;
      shiftEstate(c, 'clero', -5, `${tname} legitimado`);
      shiftEstate(c, 'nobleza', -4, `${tname} legitimado`);
      out.push(`${tname} ya es hijo legítimo del rey`);
      break;
    }
  }
  if (how === 'consejo') {
    nudgeFaction(c, byFaction, 4);
    if (by && someone(c, by)) touchRel(c, by, { respect: 2, affection: 2 }, `El rey siguió su consejo: ${d.title.toLowerCase()} (${year()})`);
  } else if (how === 'peticion' && by && someone(c, by) && by !== p.target) touchRel(c, by, { affection: 4 }, `El rey le concedió: ${d.title.toLowerCase()} (${year()})`);
  else if (how === 'orden' && by && someone(c, by) && by !== p.target) touchRel(c, by, { respect: 1 }, `El rey le encargó: ${d.title.toLowerCase()} (${year()})`);
  worldState().save();
  return out;
}

function routeTo(from: number, to: number): number[] | null {
  const adj = provinceAdjacency();
  const prev = new Map<number, number>([[from, from]]);
  const q = [from];
  while (q.length) {
    const cur = q.shift()!;
    if (cur === to) break;
    for (const n of adj.get(cur)?.keys() ?? []) if (!prev.has(n)) {
      prev.set(n, cur);
      q.push(n);
    }
  }
  if (!prev.has(to)) return null;
  const path: number[] = [];
  for (let x = to; x !== from; x = prev.get(x)!) path.unshift(x);
  return path.slice(0, 40);
}

function removePerson(c: Country, key: string) {
  const l = lifeOf(c);
  if (key.startsWith('c')) {
    const court = courtOf(c);
    const i = court.council.findIndex((q) => `c${q.id}` === key);
    if (i >= 0) {
      court.council.splice(i, 1);
      courtOf(c);
    }
  } else if (key.startsWith('o')) {
    for (const k of Object.keys(l.offices) as CourtOffice[]) if (l.offices[k] && `o${l.offices[k]!.id}` === key) delete l.offices[k];
  } else if (key.startsWith('x')) {
    const t = (worldState().data as unknown as { talk?: { custom?: Record<string, { id: number }[]> } }).talk;
    if (t?.custom?.[c.id]) t.custom[c.id] = t.custom[c.id].filter((x) => `x${x.id}` !== key);
  }
  l.ties = l.ties.filter((t) => t.a !== key && t.b !== key);
  delete l.rel[key];
  delete l.ill[key];
  delete l.titles[key];
  l.bribes = l.bribes.filter((b) => b.person !== key);
}

// --- Intrigas contra otros reinos (y sobornos a sus cortesanos) ---

function runIntrigue(c: Country, realm: number, it: PlanIntrigue): string[] {
  const st = worldState();
  const t = st.countries.get(realm)!;
  const ok = rnd() < chanceOf(c, it);
  const guard = t.ruler ? officeSkill(t, 'capitan') : 0;
  const caught = rnd() < PLAN_INTRIGUES[it].caught + guard * 0.03;
  const out: string[] = [];
  if (ok) {
    if (it === 'espiar') {
      const ctx = buildRealmContext(t);
      const council = t.ruler ? courtOf(t).council : [];
      courtLetter(c, 'Vuestro agente en ' + t.name, `Informe secreto sobre ${t.name}`, `Majestad: en ${t.name} el tesoro guarda unos ${Math.round(ctx.gold)} de oro y entran ${Math.round(ctx.income)} al año. Tienen ${ctx.men} hombres en armas (${ctx.regiments.map((r) => `${r.name}, ${r.men}`).join('; ') || 'sin unidades'}). Guerras: ${ctx.wars.map((w) => w.name).join(', ') || 'ninguna'}.${council.length ? ` En su consejo, los menos leales son ${council.filter((x) => x.loyalty < 45).map((x) => x.name).join(', ') || 'ninguno: le son fieles'}.` : ''}`);
      out.push('el informe llegará lacrado a vuestro gabinete');
    } else if (it === 'sobornar') {
      const council = t.ruler ? courtOf(t).council : [];
      const v = [...council].sort((a, b) => a.loyalty - b.loyalty)[0];
      if (v) {
        v.loyalty = clamp(v.loyalty - 12);
        const tl = lifeOf(t);
        tl.bribes.push({ person: `c${v.id}`, name: v.name, from: c.id, gold: PLAN_INTRIGUES.sobornar.cost, year: year(), known: false });
        out.push(`${v.name} acepta vuestro oro: os contará lo que pase en su corte`);
      } else out.push('no había nadie a quien sobornar');
    } else if (it === 'sembrar') {
      const prov = [...st.provinces.values()].filter((p) => p.countryId === t.id).sort((a, b) => a.happiness - b.happiness)[0];
      if (prov) {
        prov.happiness = clamp(prov.happiness - 10);
        if (t.ruler) shiftEstate(t, 'pueblo', -5, `Pasquines contra el rey en ${prov.name}`);
        addMarks(t, { scenes: [{ scene: 'propaganda', province: prov.id, years: 1 }] }, 'Pasquines contra el rey', year() - 1);
        out.push(`aparecen pasquines contra su rey en ${prov.name}`);
      }
    } else {
      if (t.ruler) courtOf(t).prestige = Math.max(0, (courtOf(t).prestige ?? 0) - 10);
      addNews(`Rumores sobre el rey de ${t.name}`, `Corren coplas burlonas por las cortes sobre ${t.ruler ? `${t.ruler.title.toLowerCase()} ${t.ruler.name}` : 'el señor'} de ${t.name}. Nadie sabe quién las escribió.`, [t.id]);
      out.push(`las coplas contra el rey de ${t.name} corren por las cortes`);
    }
  } else out.push('el agente no logró nada');
  if (caught) {
    masterRelation(c.id, t.id, -25);
    addNews(`Un espía de ${c.name} en ${t.name}`, `La guardia de ${t.name} ha prendido a un agente de ${c.name}. Las dos cortes se cruzan cartas furiosas.`, [c.id, t.id]);
    if (t.ruler) courtLetter(t, 'La guardia de palacio', `Hemos prendido a un espía de ${c.name}`, `Majestad: hemos cogido a un agente de ${c.name} que andaba ${it === 'sobornar' ? 'repartiendo oro entre vuestros consejeros' : it === 'sembrar' ? 'pegando pasquines contra vos' : it === 'difamar' ? 'escribiendo coplas contra vos' : 'copiando vuestras cuentas'}. Espera vuestra justicia en la mazmorra.`);
    out.push('pero ¡han prendido al agente! La relación se hunde');
  }
  return out;
}

// --- Lo que pide el rey (botones) ---

function countryOf(userId: string): Country {
  const c = countryList().find((x) => x.ownerId === userId);
  if (!c || !c.ruler) throw new WorldError('No tienes reino.');
  return c;
}

export function answerOffer(userId: string, id: unknown, accept: unknown): string {
  const c = countryOf(userId);
  const s = ls();
  const o = s.offers.find((x) => x.id === Number(id) && x.country === c.id);
  if (!o) throw new WorldError('Eso ya no está sobre la mesa.');
  if (o.status !== 'abierta') throw new WorldError('Eso ya está decidido.');
  if (accept !== true) {
    o.status = 'rechazada';
    o.result = 'El rey dijo que no.';
    const f = factionOf(c, o.person);
    nudgeFaction(c, f, -3);
    if (someone(c, o.person)) touchRel(c, o.person, { affection: o.origin === 'peticion' ? -4 : -1, respect: o.origin === 'consejo' ? -1 : 0 }, `El rey rechazó ${o.origin === 'peticion' ? 'lo que le pidió' : 'su consejo'}: ${o.title.toLowerCase()}`);
    narrate(c, o.person, `✗ El rey rechaza: ${o.title}.`);
    worldState().save();
    return `Rechazado: ${o.title}.`;
  }
  try {
    const r = decidePlan(c, o.person, o.who, o.plan, o.text, o.id, o.origin === 'consejo' ? 'consejo' : 'peticion');
    o.status = r.mesa ? 'en_mesa' : 'hecha';
    o.result = r.text;
    narrate(c, o.person, r.text);
    worldState().save();
    return r.text;
  } catch (err) {
    if (err instanceof WorldError) {
      o.status = 'fallida';
      o.result = err.message;
      worldState().save();
    }
    throw err;
  }
}

/** El Máster decidió algo que venía de un plan: se ejecuta (o no) y se apunta en la oferta. */
export function onMesaDecided(c: Country, offerId: number | undefined, plan: PlanSpec | undefined, person: string, ok: boolean): string[] {
  const o = offerId !== undefined ? ls().offers.find((x) => x.id === offerId) : undefined;
  let lines: string[] = [];
  if (ok && plan) {
    try {
      lines = execPlan(c, plan, person);
    } catch (err) {
      lines = [err instanceof WorldError ? `no pudo hacerse: ${err.message}` : 'no pudo hacerse'];
    }
  } else if (!ok && someone(c, person)) touchRel(c, person, { affection: -4 }, 'Lo que pidió se quedó en nada');
  if (o) {
    o.status = ok ? 'hecha' : 'rechazada';
    o.result = ok ? lines.join('. ') : 'El Máster lo rechazó.';
  }
  return lines;
}

// --- Dilemas de la corte ---

function dilemma(c: Country, d: Omit<CourtDilemma, 'id' | 'country' | 'year'>) {
  const s = ls();
  if (s.dilemmas.filter((x) => x.country === c.id && !x.chosen).length >= 5) return;
  s.dilemmas.push({ ...d, id: s.nextDilemma++, country: c.id, year: year() });
}

export function chooseDilemma(userId: string, id: unknown, option: unknown): string {
  const c = countryOf(userId);
  const s = ls();
  const d = s.dilemmas.find((x) => x.id === Number(id) && x.country === c.id);
  if (!d) throw new WorldError('Ese asunto ya no existe.');
  if (d.chosen) throw new WorldError('Ya lo decidisteis.');
  const opt = d.options.find((o) => o.id === option);
  if (!opt) throw new WorldError('Elegid una opción.');
  const text = resolveDilemma(c, d, opt.id);
  d.chosen = opt.id;
  d.result = text;
  worldState().save();
  return text;
}

function resolveDilemma(c: Country, d: CourtDilemma, opt: string): string {
  const k = (x: string) => String(d.data?.[x] ?? '');
  const a = someone(c, k('a'));
  const b = someone(c, k('b'));
  const an = a?.name ?? k('an'), bn = b?.name ?? k('bn');
  const key = `${k('type')}:${opt}`;
  switch (key) {
    case 'duelo:prohibir':
      if (a) touchRel(c, a.key, { affection: -3, fear: 3 }, `El rey le prohibió batirse con ${bn}`);
      if (b) touchRel(c, b.key, { affection: -3, fear: 3 }, `El rey le prohibió batirse con ${an}`);
      return `Prohibís el duelo. ${an} y ${bn} envainan, pero se miran con odio.`;
    case 'duelo:permitir': {
      const loser = rnd() < 0.5 ? a : b;
      const winner = loser === a ? b : a;
      if (!loser || !winner) return 'Uno de los dos no se presentó.';
      const dies = rnd() < 0.3;
      if (dies) {
        removePerson(c, loser.key);
        addNews(`Duelo a muerte en la corte de ${c.name}`, `${winner.name} ha matado en duelo a ${loser.name} al amanecer, junto a las murallas. El rey lo permitió.`, [c.id]);
        touchAll(c, { fear: 3 }, `Vio morir a ${loser.name} en duelo`);
        deed(c, 'cruelty');
        return `Al amanecer, ${winner.name} atraviesa a ${loser.name}. Muere en la hierba. La corte calla.`;
      }
      touchRel(c, winner.key, { respect: 4, affection: 3 }, `Ganó un duelo a ${loser.name} con permiso del rey`);
      touchRel(c, loser.key, { affection: -5 }, `Perdió un duelo ante ${winner.name}`);
      lifeOf(c).ill[loser.key] = 'una herida de espada';
      return `${winner.name} hiere a ${loser.name} en el brazo y se da por satisfecho. ${loser.name} guarda cama.`;
    }
    case 'duelo:reconciliar':
      payOrFail(c, 80);
      if (a && b) {
        lifeOf(c).ties = lifeOf(c).ties.filter((t) => !((t.a === a.key && t.b === b.key) || (t.a === b.key && t.b === a.key)));
        touchRel(c, a.key, { respect: 3, affection: 2 }, `El rey le reconcilió con ${bn} en un banquete`);
        touchRel(c, b.key, { respect: 3, affection: 2 }, `El rey le reconcilió con ${an} en un banquete`);
      }
      mark(c, 'banquete', `Banquete de reconciliación: ${an} y ${bn}`);
      return `Un banquete (80 de oro) y un brindis forzado: ${an} y ${bn} se dan la mano. De momento.`;
    case 'amores:ignorar':
      return 'Hacéis como que no sabéis nada. Los pasillos siguen murmurando.';
    case 'amores:desterrar':
      if (a) touchRel(c, a.key, { affection: -10, fear: 6 }, `El rey desterró a su amante ${bn}`);
      lifeOf(c).ties = lifeOf(c).ties.filter((t) => !(t.kind === 'amor' && (t.a === k('a') || t.b === k('a'))));
      shiftEstate(c, 'clero', 3, 'El rey castiga unos amores ilícitos');
      return `${bn} sale de la corte antes del alba, en un carro cerrado. ${an} no os lo perdonará fácilmente.`;
    case 'amores:casar':
      if (a) touchRel(c, a.key, { affection: 12 }, `El rey le casó con ${bn}`);
      shiftEstate(c, 'clero', 4, 'Una boda que acalla un escándalo');
      mark(c, 'banquete', `Boda de ${an} y ${bn}`);
      return `Boda deprisa y corriendo en la capilla de palacio: ${an} y ${bn} ya son marido y mujer.`;
    case 'consorte:perdonar':
      touchAll(c, { respect: -3 }, 'Vio al rey perdonar la infidelidad de su consorte');
      if (c.ruler) c.ruler.stress = clamp((c.ruler.stress ?? 0) + 10);
      return `Perdonáis a ${c.ruler?.consort?.name ?? 'vuestra consorte'}. La corte lo llama bondad o flaqueza, según a quién se pregunte.`;
    case 'consorte:desterrar':
      if (a) removePerson(c, a.key);
      if (c.ruler) c.ruler.stress = clamp((c.ruler.stress ?? 0) + 15);
      touchAll(c, { fear: 6 }, `Vio al rey desterrar a ${an}`);
      return `${an} sale de la corte para siempre. ${c.ruler?.consort?.name ?? 'Vuestra consorte'} llora encerrada en sus aposentos.`;
    case 'consorte:ignorar':
      if (c.ruler) c.ruler.stress = clamp((c.ruler.stress ?? 0) + 8);
      return 'Hacéis como si nada. Pero lo sabéis, y ellos saben que lo sabéis.';
    case 'soborno:perdonar':
      if (a) touchRel(c, a.key, { affection: 6, fear: 10 }, `El rey le perdonó un soborno de ${k('fromName')}`);
      lifeOf(c).bribes = lifeOf(c).bribes.filter((x) => x.person !== k('a'));
      return `Llamáis a ${an} a solas y le decís que lo sabéis. Palidece, jura lealtad y devuelve el oro.`;
    case 'soborno:doble': {
      lifeOf(c).bribes = lifeOf(c).bribes.filter((x) => x.person !== k('a'));
      const from = worldState().countries.get(Number(k('from')));
      if (from) {
        const ctx = buildRealmContext(from);
        courtLetter(c, an, `Lo que he sabido de ${from.name}`, `Majestad: como me ordenasteis, sigo cobrando de ${from.name} y les cuento mentiras. A cambio he sabido que tienen ${ctx.men} hombres en armas y unos ${Math.round(ctx.gold)} de oro en el tesoro.`);
        if (from.ruler && from.ownerId) courtLetter(from, 'Vuestro agente', `Noticias de ${c.name}`, `Majestad: nuestro hombre en ${c.name} dice que su rey está débil y sin oro. (No sabéis que os miente.)`);
      }
      if (a) touchRel(c, a.key, { respect: 5, fear: 5 }, 'Hace de doble agente para el rey');
      return `${an} seguirá cobrando de ${k('fromName')}, pero ahora trabaja para vos. Ya os ha contado algo.`;
    }
    case 'herederos:mayor':
    case 'herederos:menor': {
      const fav = opt === 'mayor' ? a : b, other = opt === 'mayor' ? b : a;
      if (fav) touchRel(c, fav.key, { affection: 10 }, 'El rey le dio su favor ante su hermano');
      if (other) touchRel(c, other.key, { affection: -10 }, 'El rey prefirió a su hermano');
      if (opt === 'menor') shiftEstate(c, 'nobleza', -3, 'El rey favorece al hijo menor');
      return `${fav?.name ?? 'Uno'} sonríe; ${other?.name ?? 'el otro'} se marcha sin decir palabra. La rivalidad no termina aquí.`;
    }
    case 'herederos:estudiar':
      payOrFail(c, 80);
      if (b) touchRel(c, b.key, { affection: -2, respect: 4 }, 'El rey le mandó a estudiar lejos');
      lifeOf(c).ties = lifeOf(c).ties.filter((t) => !(t.kind === 'rivalidad' && t.a.startsWith('h:') && t.b.startsWith('h:')));
      return `${bn} parte a una universidad lejana (80 de oro). La paz vuelve a la mesa familiar.`;
    case 'nobleza:conceder':
      c.laws = { tax: 'normales', levy: 'voluntarios', faith: 'tolerancia', ...(c.laws ?? {}) } as Laws;
      payOrFail(c, 100);
      shiftEstate(c, 'nobleza', 15, 'El rey concede sus privilegios a los grandes');
      shiftEstate(c, 'pueblo', -5, 'El rey concede privilegios a los grandes');
      return 'Firmáis los privilegios (100 de oro en mercedes). Los grandes os besan la mano; el pueblo, que paga, no tanto.';
    case 'nobleza:negar':
      shiftEstate(c, 'nobleza', -6, 'El rey niega sus privilegios a los grandes');
      shiftEstate(c, 'pueblo', 3, 'El rey niega privilegios a los grandes');
      return 'Les negáis los privilegios. Se marchan ofendidos, murmurando en voz baja.';
    case 'clero:pagar':
      payOrFail(c, 120);
      shiftEstate(c, 'clero', 12, 'El rey paga las obras del clero');
      addFavor(c.id, 4);
      return 'Pagáis las obras (120 de oro). Los obispos cantan un tedeum por vos.';
    case 'clero:negar':
      shiftEstate(c, 'clero', -6, 'El rey niega dinero al clero');
      return 'Les negáis el dinero. El domingo, el sermón va contra los reyes avaros.';
    case 'enfermo:medico': {
      const ok = rnd() < 0.5 + officeSkill(c, 'medico') * 0.05;
      payOrFail(c, 40);
      if (ok) delete lifeOf(c).ill[k('a')];
      if (a) touchRel(c, a.key, { affection: 6 }, 'El rey le mandó a su médico cuando estaba enfermo');
      return ok ? `El médico sangra, purga y receta: ${an} se levanta de la cama.` : `El médico hace lo que puede (40 de oro), pero ${an} sigue mal.`;
    }
    case 'enfermo:rezar':
      shiftEstate(c, 'clero', 2, 'El rey manda rezar por un enfermo');
      if (a) touchRel(c, a.key, { affection: 3 }, 'El rey mandó rezar por su salud');
      if (rnd() < 0.3) delete lifeOf(c).ill[k('a')];
      return `Se dicen misas por ${an}. Que Dios decida.`;
  }
  return 'Así se hará.';
}

// --- Herederos: el rey lo intenta con la consorte o con otra persona ---

const BABY_M = ['Alfonso', 'Fernando', 'Enrique', 'Juan', 'Felipe', 'Carlos', 'Sancho', 'Pedro', 'Jaime', 'Luis'];
const BABY_F = ['Isabel', 'Juana', 'Leonor', 'Blanca', 'María', 'Berenguela', 'Catalina', 'Margarita', 'Violante', 'Beatriz'];
const LOVERS = ['doña Mencía de Haro', 'una dama de la reina', 'la hija del jardinero', 'doña Brianda Osorio', 'una actriz de la corte', 'la viuda del contador', 'don Íñigo de Lara', 'un paje de cámara'];

function canChild(c: Country): { consorte: string | null; amante: string | null } {
  const r = c.ruler!;
  const l = lifeOf(c);
  const tried = l.childYear === year() ? 'Ya lo habéis intentado este año.' : null;
  const full = r.heirs.length >= 6 ? 'Ya tenéis seis hijos: bastantes bocas.' : null;
  const old = r.age >= 66 ? 'A vuestra edad, majestad, ya no.' : null;
  return {
    consorte: tried ?? full ?? old ?? (!r.consort ? 'No tenéis consorte (buscadla en las acciones de la corte).' : r.consort.age >= 48 ? `${r.consort.name} ya no está en edad.` : null),
    amante: tried ?? full ?? old,
  };
}

export function tryForChild(userId: string, withWho: unknown): string {
  const c = countryOf(userId);
  const w = withWho === 'amante' ? 'amante' : 'consorte';
  const why = canChild(c)[w];
  if (why) throw new WorldError(why);
  const l = lifeOf(c);
  const r = c.ruler!;
  l.childYear = year();
  const partner = w === 'consorte' ? r.consort!.name : pick(LOVERS);
  l.pregnancy = { with: w, partner, year: year() };
  const astro = officerOf(c, 'astrologo');
  if (astro && astro.loyalty >= 25) l.pregnancy.omen = pick(['Las estrellas anuncian un varón fuerte.', 'Veo una niña bajo el signo de Venus.', 'Marte y Saturno se cruzan: cuidado con el parto.', 'Los astros callan este año… mala señal.', 'Veo gemelos, o eso creo.']);
  if (w === 'amante') {
    if (r.consort) {
      shiftEstate(c, 'clero', -3, 'El rey tiene amores fuera del matrimonio');
      l.gossip.push({ year: year(), from: 'El bufón', text: `Dicen en las cocinas que el rey visita de noche a ${partner}. ${r.consort.name} lo sabe, o lo sabrá.`, at: Date.now() });
    }
    deed(c, 'betrayals');
  }
  worldState().save();
  return w === 'consorte' ? `Pasáis la noche con ${partner}. Se sabrá al acabar el año si Dios quiere daros un hijo.${l.pregnancy.omen ? ` El astrólogo dice: «${l.pregnancy.omen}»` : ''}` : `Pasáis la noche con ${partner}. Nadie debería saberlo… pero en palacio las paredes oyen. Se sabrá al acabar el año.${l.pregnancy.omen ? ` El astrólogo dice: «${l.pregnancy.omen}»` : ''}`;
}

function resolveBirth(c: Country): { title: string; lines: string[]; countries: number[] } | null {
  const l = lifeOf(c);
  const p = l.pregnancy;
  if (!p || p.year !== year()) return null;
  l.pregnancy = null;
  const r = c.ruler!;
  const med = officeSkill(c, 'medico');
  const mAge = p.with === 'consorte' ? r.consort?.age ?? 30 : 25;
  const fertile = Math.max(0.15, 0.62 - Math.max(0, mAge - 32) * 0.03 - Math.max(0, r.age - 50) * 0.015 + med * 0.01);
  if (rnd() > fertile) {
    courtLetter(c, 'El médico de cámara', 'No hubo suerte', p.with === 'consorte' ? `Majestad: este año ${p.partner} no ha quedado encinta. El año que viene, si Dios quiere.` : 'Majestad: aquella noche no dio fruto. Mejor así, dirán algunos.');
    return null;
  }
  const roll = rnd();
  const stillborn = 0.06 - med * 0.004;
  const motherDies = 0.04 - med * 0.003;
  const cond = 0.11 - med * 0.007;
  const twins = 0.04;
  const girl = rnd() < 0.5;
  const used = new Set(r.heirs.map((h) => h.name));
  const nameOf = (g: boolean) => (g ? BABY_F : BABY_M).find((n) => !used.has(n) && !used.add(n) === false) ?? pick(g ? BABY_F : BABY_M);
  if (roll < stillborn) {
    if (r) r.stress = clamp((r.stress ?? 0) + 20);
    courtLetter(c, 'El médico de cámara', 'Un parto triste', `Majestad: la criatura nació sin vida. ${p.partner} está débil, pero vivirá. Os acompaño en el dolor.`);
    mark(c, 'procesion', 'Luto por un recién nacido');
    return { title: `Luto en la corte de ${c.name}`, lines: [`El hijo que esperaba ${p.with === 'consorte' ? `${r.title.toLowerCase()} ${r.name}` : 'la casa real'} nació sin vida. Las campanas tocan a muerto.`], countries: [c.id] };
  }
  const baby = { name: nameOf(girl), age: 0, traits: [] as never[], character: [pick(COURTIER_TRAITS).id], girl, ...(p.with === 'amante' ? { bastard: true, mother: p.partner } : {}) } as NonNullable<typeof r.heirs>[number];
  if (rnd() < cond) baby.condition = pick(CHILD_CONDITIONS);
  const born = [baby];
  if (roll > 1 - twins) {
    const g2 = rnd() < 0.5;
    born.push({ name: nameOf(g2), age: 0, traits: [], character: [pick(COURTIER_TRAITS).id], girl: g2, ...(p.with === 'amante' ? { bastard: true, mother: p.partner } : {}) } as typeof baby);
  }
  r.heirs.push(...born.slice(0, Math.max(0, 6 - r.heirs.length)));
  const names = born.map((b) => b.name).join(' y ');
  const lines: string[] = [];
  let title = '';
  if (p.with === 'consorte') {
    title = `${born.length > 1 ? 'Nacen gemelos' : girl ? 'Nace una infanta' : 'Nace un infante'} en ${c.name}`;
    lines.push(`${r.title} ${r.name} y ${p.partner} celebran el nacimiento de ${names}. Repican las campanas y se reparte vino en la plaza.`);
    shiftEstate(c, 'pueblo', 4, `Nace ${names}`);
    shiftEstate(c, 'nobleza', 3, `Nace ${names}`);
    mark(c, 'fiesta', `Nace ${names}`);
  } else {
    title = `Un bastardo real en ${c.name}`;
    lines.push(`Todo el reino sabe ya que ${p.partner} ha dado a luz ${born.length > 1 ? 'a dos criaturas' : girl ? 'a una niña' : 'a un niño'} del rey: ${names}.${r.consort ? ` ${r.consort.name} no ha salido de sus aposentos.` : ''}`);
    shiftEstate(c, 'clero', -6, `Nace un bastardo del rey: ${names}`);
    shiftEstate(c, 'nobleza', -3, `Nace un bastardo del rey: ${names}`);
    for (const b of born) offer(c, `h:${b.name}`, `${b.name}, hijo del rey`, 'suceso', { kind: 'legitimar', target: `h:${b.name}`, targetName: b.name }, `${p.partner} os ruega que reconozcáis a ${b.name} como hijo legítimo.`);
  }
  if (baby.condition) lines.push(`Los médicos dicen en voz baja que ${baby.name} nació ${baby.condition}.`);
  if (baby.condition) shiftEstate(c, 'nobleza', -2, `${baby.name} nació ${baby.condition}`);
  if (p.with === 'consorte' && r.consort && rnd() < motherDies) {
    lines.push(`Pero ${r.consort.name} no sobrevivió al parto. El rey es viudo.`);
    courtLetter(c, 'El médico de cámara', 'Lo siento, majestad', `${r.consort.name} se desangró después del parto. No pudimos hacer nada. ${names} vive.`);
    r.consort = null;
    r.stress = clamp((r.stress ?? 0) + 30);
    mark(c, 'procesion', 'Funeral de la consorte');
  }
  const hs = r.heirs;
  if (hs.length >= 2 && born.length && !lifeOf(c).ties.some((t) => t.kind === 'rivalidad' && t.a.startsWith('h:'))) {
    const older = hs.find((h) => !born.includes(h) && h.age <= 8);
    if (older) addTie(c, `h:${older.name}`, `h:${born[0].name}`, 'rivalidad');
  }
  return { title, lines, countries: [c.id] };
}

// --- Contratar y despedir ---

export function hireOfficer(userId: string, office: unknown, id: unknown): string {
  const c = countryOf(userId);
  const o = office as CourtOffice;
  if (!(o in COURT_OFFICES)) throw new WorldError('Ese cargo no existe.');
  const l = lifeOf(c);
  if (l.offices[o]) throw new WorldError('Ese cargo ya está ocupado.');
  const cand = candidatesOf(c)[o]?.find((x) => x.id === Number(id));
  if (!cand) throw new WorldError('Ese candidato ya se fue.');
  payOrFail(c, COURT_OFFICES[o].salary);
  l.offices[o] = cand;
  delete l.candidates.list[o];
  relFor(c, `o${cand.id}`);
  worldState().save();
  notifyCourt(c);
  return `${cand.name} jura su cargo de ${COURT_OFFICES[o].name.toLowerCase()} (${COURT_OFFICES[o].salary} de oro al año).`;
}

export function fireOfficer(userId: string, office: unknown): string {
  const c = countryOf(userId);
  const o = office as CourtOffice;
  const x = lifeOf(c).offices[o];
  if (!x) throw new WorldError('Ese cargo está vacío.');
  removePerson(c, `o${x.id}`);
  worldState().save();
  notifyCourt(c);
  return `${x.name} deja el cargo de ${COURT_OFFICES[o].name.toLowerCase()}.`;
}

// --- Vista ---

export function lifeView(userId: string): CourtLifeView {
  const c = countryOf(userId);
  const l = lifeOf(c);
  const s = ls();
  for (const p of household(c)) relFor(c, p.key);
  const known = (t: CourtTie) => !t.secret || (officeSkill(c, 'capitan') + (courtOf(c).council.find((x) => x.role === 'spymaster')?.skill ?? 0) >= 12);
  return {
    year: year(),
    rel: l.rel,
    ties: l.ties.filter(known).map((t) => ({ ...t, names: [tieName(c, t.a), tieName(c, t.b)] as [string, string] })),
    factions: factionsOf(c),
    estates: estatesOf(c),
    offices: Object.values(l.offices).filter((x): x is Officer => !!x),
    candidates: candidatesOf(c),
    offers: s.offers.filter((o) => o.country === c.id && (o.status === 'abierta' || o.year >= year() - 1)).slice(-40).reverse(),
    dilemmas: s.dilemmas.filter((d) => d.country === c.id && (!d.chosen || d.year >= year() - 1)).slice(-20).reverse(),
    gossip: l.gossip.slice(-12).reverse(),
    pregnancy: l.pregnancy,
    triedChild: l.childYear === year(),
    canChild: canChild(c),
    ill: l.ill,
    bribes: l.bribes.filter((b) => b.known).map((b) => ({ person: b.person, name: b.name, from: realmName(b.from), gold: b.gold, year: b.year })),
  };
}

export function lifePending(countryId: number): number {
  const s = ls();
  return s.offers.filter((o) => o.country === countryId && o.status === 'abierta').length + s.dilemmas.filter((d) => d.country === countryId && !d.chosen).length;
}

/** Lo que sabe cada uno de la vida de palacio (para la IA). */
export function lifeKnowledge(c: Country, key: string): string {
  const l = lifeOf(c);
  const k = relKey(c, key);
  const out: string[] = [];
  const r = relFor(c, k);
  out.push(`Cómo ves al rey: respeto ${r.respect}/100, afecto ${r.affection}/100, miedo ${r.fear}/100.${r.memories.length ? ` Recuerdas: ${r.memories.map((m) => `${m.text} (${m.year})`).join('; ')}.` : ''}`);
  const f = factionOfKey(c, k);
  if (f) {
    const fm = factionMood(c, f);
    out.push(`Eres de ${FACTIONS[f].name} (quieren ${FACTIONS[f].wants}); ahora ${fm.mood >= 60 ? 'están contentos con el rey' : fm.mood <= 40 ? 'están descontentos con el rey' : 'esperan a ver'} (${fm.why.slice(0, 3).join(', ')}).`);
  }
  for (const t of tiesOf(c, k)) {
    const other = tieName(c, t.a === k ? t.b : t.a);
    out.push(t.kind === 'amistad' ? `Eres amigo de ${other}.` : t.kind === 'enemistad' ? `Odias a ${other}.` : t.kind === 'rivalidad' ? `Compites con ${other} por el favor del rey.` : `SECRETO: tienes amores con ${other}; lo niegas.`);
  }
  if (l.ill[k]) out.push(`Estás enfermo: ${l.ill[k]}. Se te nota al hablar.`);
  if (l.titles[k]) out.push(`El rey te hizo ${l.titles[k]}.`);
  const br = l.bribes.find((b) => b.person === k);
  if (br) out.push(`SECRETO: cobras oro de ${realmName(br.from)} a cambio de contarles cosas. Si te preguntan, lo niegas con indignación.`);
  const spyLike = k === 'bufon' || /^c/.test(k) && courtOf(c).council.find((x) => `c${x.id}` === k)?.role === 'spymaster';
  if (spyLike) {
    const sec = l.ties.filter((t) => t.secret && t.a !== k && t.b !== k).map((t) => `${tieName(c, t.a)} y ${tieName(c, t.b)} tienen amores`);
    const kb = l.bribes.filter((b) => b.person !== k).map((b) => `${b.name} recibe oro de ${realmName(b.from)}`);
    if (sec.length || kb.length) out.push(`Chismes que sabes y puedes contar al rey si viene a cuento: ${[...sec, ...kb.slice(0, 1)].join('; ')}.`);
  }
  if (/^c|^o|^bufon/.test(k)) {
    const es = estatesOf(c).map((e) => `${e.name.toLowerCase()} ${e.value}/100`).join(', ');
    out.push(`Humor del reino: ${es}.`);
  }
  const gos = l.gossip.slice(-3).map((g) => g.text);
  if (gos.length) out.push(`Lo último que se dice en palacio: ${gos.join(' / ')}`);
  const heir = c.ruler?.heirs.find((h) => `h:${h.name}` === k);
  if (heir) {
    if (heir.character?.length) out.push(`Tu carácter: ${heir.character.join(', ')}.`);
    if (heir.condition) out.push(`Naciste ${heir.condition}; te pesa y a veces te avergüenza.`);
    if (heir.bastard) out.push(`Eres hijo bastardo del rey (tu madre es ${heir.mother ?? 'una dama de la corte'}); ansías que te reconozca.`);
    if (heir.age < 7) out.push('Eres un niño pequeño: hablas como un niño de tu edad.');
  }
  return out.join(' ');
}

/** Nombres para que la IA proponga cosas concretas. */
export function planVocabulary(c: Country): string {
  const st = worldState();
  const own = [...st.provinces.values()].filter((p) => p.countryId === c.id).slice(0, 14).map((p) => p.name);
  const realms = countryList().filter((o) => o.id !== c.id && o.ruler).slice(0, 14).map((o) => o.name);
  const people = household(c).map((p) => p.name);
  return `Nombres que puedes usar en «a_quien», «donde» y «reino»: personas: ${people.join(', ')}. Provincias del reino: ${own.join(', ')}. Otros reinos: ${realms.join(', ')}. Leyes: impuestos bajos/normales/altos, leva forzosa o voluntarios, fe estricta o tolerancia. Obras: mercado, cuartel, templo, fortaleza, puerto. Tropas: levas, infantería, caballería, artillería. Intrigas: espiar, sobornar, sembrar descontento, difamar. Fiestas: banquete, torneo, fiestas populares. Pactos: alianza, pacto defensivo, no agresión, ruta comercial, paz.`;
}

/** Convierte lo que dice la IA en un plan concreto (o null si no encaja). */
export function planFromWords(c: Country, w: { que: string; a_quien?: string; donde?: string; reino?: string; detalle?: string; oro?: number }, self: string): PlanSpec | null {
  const st = worldState();
  const kind = w.que as PlanKind;
  if (!(kind in PLAN_KINDS)) return null;
  const det = norm(`${w.detalle ?? ''} ${w.donde ?? ''}`);
  const findPerson = (n?: string) => {
    if (!n) return undefined;
    const x = norm(n);
    if (!x) return undefined;
    return household(c).find((p) => norm(p.name).includes(x) || x.includes(norm(p.name)) || x.split(' ').filter((t) => t.length > 3).some((t) => norm(p.name).split(' ').includes(t)));
  };
  const findProv = (n?: string) => {
    if (!n) return undefined;
    const x = norm(n);
    return [...st.provinces.values()].find((p) => p.countryId === c.id && (norm(p.name) === x || x.includes(norm(p.name)) || (p.city && x.includes(norm(p.city)))));
  };
  const findRealm = (n?: string) => {
    if (!n) return undefined;
    const x = norm(n);
    return countryList().find((o) => o.id !== c.id && (norm(o.name) === x || x.includes(norm(o.name)) || norm(o.name).includes(x)));
  };
  const target = findPerson(w.a_quien);
  const p: PlanSpec = { kind };
  switch (kind) {
    case 'ley':
      if (/baj|reduc|rebaj|alivi|menos/.test(det) && !/leva|fe |toleran/.test(det)) Object.assign(p, { law: 'tax', value: 'bajos' });
      else if (/alto|sub|aument|mas impuest/.test(det) && /impuest|tribut/.test(det)) Object.assign(p, { law: 'tax', value: 'altos' });
      else if (/normal/.test(det)) Object.assign(p, { law: 'tax', value: 'normales' });
      else if (/leva/.test(det)) Object.assign(p, { law: 'levy', value: 'leva' });
      else if (/volunt/.test(det)) Object.assign(p, { law: 'levy', value: 'voluntarios' });
      else if (/estrict|ortodox|herej/.test(det)) Object.assign(p, { law: 'faith', value: 'estricta' });
      else if (/toleran|libertad/.test(det)) Object.assign(p, { law: 'faith', value: 'tolerancia' });
      else if (/alto|sub/.test(det)) Object.assign(p, { law: 'tax', value: 'altos' });
      else return null;
      return p;
    case 'obra': {
      const b: Record<string, BuildingId> = { mercado: 'market', cuartel: 'barracks', templo: 'church', iglesia: 'church', fortaleza: 'walls', muralla: 'walls', puerto: 'port' };
      const k = Object.keys(b).find((x) => det.includes(x));
      const prov = findProv(w.donde) ?? findProv(w.detalle) ?? (c.capital !== null ? st.provinces.get(c.capital) : undefined);
      if (!k || !prov) return null;
      return { kind, building: b[k], province: prov.id };
    }
    case 'reclutar': {
      const u = /caball/.test(det) ? 'cavalry' : /artill|cañon/.test(det) ? 'artillery' : /leva/.test(det) ? 'levies' : 'infantry';
      const n = Number(/(\d{3,5})/.exec(det)?.[1] ?? 300);
      const prov = findProv(w.donde);
      return { kind, unit: u, amount: Math.min(2000, n), province: prov?.id ?? c.capital ?? undefined };
    }
    case 'marchar': {
      const to = [...st.provinces.values()].find((pr) => norm(pr.name) === norm(w.donde ?? '') || det.includes(norm(pr.name)));
      const army = (st.data.armies ?? []).filter((a) => a.countryId === c.id).sort((a, b) => Object.values(b.units).reduce((s, v) => s + v, 0) - Object.values(a.units).reduce((s, v) => s + v, 0))[0];
      if (!to || !army) return null;
      return { kind, army: army.id, to: to.id };
    }
    case 'pacto': {
      const r = findRealm(w.reino);
      if (!r) return null;
      const t: TreatyKind = /comerc|ruta/.test(det) ? 'trade' : /defens/.test(det) ? 'defensive' : /agresi/.test(det) ? 'nonaggression' : /paz/.test(det) ? 'peace' : 'alliance';
      return { kind, realm: r.id, treaty: t };
    }
    case 'intriga': {
      const r = findRealm(w.reino);
      if (!r) return null;
      const it: PlanIntrigue = /sobor|compr/.test(det) ? 'sobornar' : /sembr|descont|revuel|pasquin/.test(det) ? 'sembrar' : /difam|copla|rumor|calumn/.test(det) ? 'difamar' : 'espiar';
      return { kind, realm: r.id, intrigue: it };
    }
    case 'fiesta':
      return { kind, feast: /torneo|justa/.test(det) ? 'torneo' : /popul|pueblo|calle/.test(det) ? 'fiesta' : 'banquete' };
    case 'ceremonia':
    case 'limosna':
    case 'impuesto':
      return p;
    case 'guerra': {
      const r = findRealm(w.reino);
      return r ? { kind, realm: r.id } : null;
    }
    case 'regalo':
    case 'oro':
    case 'favor':
    case 'perdon':
    case 'nombrar':
    case 'tierras':
    case 'boda': {
      const t = target ?? (w.a_quien && /^(mi|me|yo|para mi)/.test(norm(w.a_quien)) ? someone(c, self) : undefined) ?? (kind !== 'boda' ? someone(c, self) : undefined);
      if (!t && kind !== 'boda') return null;
      return {
        kind, target: t?.key, targetName: t?.name ?? w.a_quien, gold: kind === 'regalo' || kind === 'oro' ? Math.max(10, Math.round(w.oro || 50)) : undefined,
        value: kind === 'nombrar' ? (w.detalle ?? '').slice(0, 50) : undefined,
        province: kind === 'tierras' ? findProv(w.donde)?.id : undefined, realm: kind === 'boda' ? findRealm(w.reino)?.id : undefined,
      };
    }
    case 'destituir':
    case 'ejecutar':
      return target ? { kind, target: target.key, targetName: target.name } : null;
  }
  return null;
}

// --- El año en la corte ---

const ILLS = ['fiebres tercianas', 'gota', 'un mal de pecho', 'calenturas', 'la pierna hinchada', 'melancolía', 'el mal de piedra', 'una tos que no se va'];

/** Planes que los consejeros traen cada año según lo que pasa. */
function yearlySuggestions(c: Country) {
  const st = worldState();
  const council = courtOf(c).council;
  const by = (role: string) => council.find((x) => x.role === role);
  const say = (role: string, plan: PlanSpec, why: string) => {
    const x = by(role);
    if (x) offer(c, `c${x.id}`, `${x.name}, ${COUNCIL_ROLES.find((r) => r.id === x.role)!.name.toLowerCase()}`, 'consejo', plan, why);
  };
  const laws = { tax: 'normales', levy: 'voluntarios', faith: 'tolerancia', ...(c.laws ?? {}) } as Laws;
  const own = [...st.provinces.values()].filter((p) => p.countryId === c.id);
  const wars = atWarWith(c.id);
  const pueblo = estateValue(c, 'pueblo'), nobleza = estateValue(c, 'nobleza'), clero = estateValue(c, 'clero');
  const ideas: (() => void)[] = [];
  // Tesorero
  if (c.treasury < 200) ideas.push(() => say('treasurer', laws.tax === 'normales' ? { kind: 'ley', law: 'tax', value: 'altos' } : { kind: 'impuesto' }, 'Las arcas están casi vacías, majestad. O subimos los impuestos o no llegamos al invierno.'));
  else if (laws.tax === 'altos' && pueblo < 40) ideas.push(() => say('treasurer', { kind: 'ley', law: 'tax', value: 'normales' }, 'El pueblo ya no puede más con lo que paga. Bajemos los impuestos antes de que se amotine.'));
  const rich = own.filter((p) => !p.buildings.market).sort((a, b) => b.development - a.development)[0];
  if (rich && c.treasury > BUILDING_COST.market * 2) ideas.push(() => say('treasurer', { kind: 'obra', province: rich.id, building: 'market' }, `${rich.name} es rica y no tiene mercado. Uno allí pagaría solo en pocos años.`));
  // Mariscal
  if (wars.length && c.treasury > 400) ideas.push(() => say('marshal', { kind: 'reclutar', unit: 'infantry', amount: 400, province: c.capital ?? undefined }, `Estamos en guerra con ${wars.map(realmName).join(' y ')}. Necesito más picas, majestad.`));
  const cap = c.capital !== null ? st.provinces.get(c.capital) : undefined;
  if (cap && !cap.buildings.walls && c.treasury > BUILDING_COST.walls * 1.5) ideas.push(() => say('marshal', { kind: 'obra', province: cap.id, building: 'walls' }, `${cap.name} no tiene murallas dignas. Si llega el enemigo, la capital caerá en una semana.`));
  if (wars.length && laws.levy === 'voluntarios') ideas.push(() => say('marshal', { kind: 'ley', law: 'levy', value: 'leva' }, 'Con voluntarios no ganaremos esta guerra. Decretad la leva.'));
  // Obispo
  if (clero < 45 && c.treasury > 120) ideas.push(() => say('bishop', { kind: 'ceremonia' }, 'El clero murmura contra vos en los púlpitos. Una procesión solemne, con vos bajo palio, acallaría las bocas.'));
  const noChurch = own.filter((p) => !p.buildings.church).sort((a, b) => a.happiness - b.happiness)[0];
  if (noChurch && noChurch.happiness < 45 && c.treasury > BUILDING_COST.church * 1.5) ideas.push(() => say('bishop', { kind: 'obra', province: noChurch.id, building: 'church' }, `En ${noChurch.name} la gente vive sin templo y sin consuelo. Así andan de descontentos.`));
  if (pueblo < 38 && c.treasury > 150) ideas.push(() => say('bishop', { kind: 'limosna' }, 'Hay hambre en las provincias más pobres. Pan y limosna, majestad, antes de que llegue el motín.'));
  // Canciller
  const friend = countryList().filter((o) => o.id !== c.id && o.ruler && relation(c.id, o.id) >= 20 && !treatiesBetween(c.id, o.id).some((t) => t.kind === 'trade')).sort((a, b) => relation(c.id, b.id) - relation(c.id, a.id))[0];
  if (friend) ideas.push(() => say('chancellor', { kind: 'pacto', realm: friend.id, treaty: 'trade' }, `${friend.name} nos mira con buenos ojos. Una ruta comercial nos haría ricos a los dos.`));
  if (wars.length && c.treasury < 300) ideas.push(() => say('chancellor', { kind: 'pacto', realm: wars[0], treaty: 'peace' }, `Esta guerra con ${realmName(wars[0])} nos desangra. Ofrezcamos la paz mientras podamos negociar.`));
  if (nobleza < 40 && c.treasury > 200) ideas.push(() => say('chancellor', { kind: 'fiesta', feast: 'banquete' }, 'Los grandes se sienten olvidados. Un banquete con sus esposas y sus hijos lo arreglaría.'));
  // Espía
  const foe = countryList().filter((o) => o.id !== c.id && o.ruler && relation(c.id, o.id) <= -20).sort((a, b) => relation(c.id, a.id) - relation(c.id, b.id))[0];
  if (foe && c.treasury > 200) ideas.push(() => say('spymaster', { kind: 'intriga', realm: foe.id, intrigue: rnd() < 0.5 ? 'espiar' : 'sobornar' }, `No me fío de ${foe.name}. Dejadme meter a alguien en su corte.`));
  // Facciones descontentas: su cabeza viene a pedir.
  for (const f of factionsOf(c)) {
    if (f.mood >= 40 || !f.leader) continue;
    const x = someone(c, f.leader);
    if (!x) continue;
    if (f.id === 'espada' && foe) ideas.push(() => offer(c, x.key, `${x.name}, ${x.title}`, 'consejo', { kind: 'guerra', realm: foe.id }, `El partido de la espada está harto de esperar, majestad. ${foe.name} nos insulta: que hablen las armas.`));
    if (f.id === 'cruz' && laws.faith !== 'estricta') ideas.push(() => offer(c, x.key, `${x.name}, ${x.title}`, 'consejo', { kind: 'ley', law: 'faith', value: 'estricta' }, 'Los devotos no toleran más herejes en el reino. Decretad la ortodoxia.'));
    if (f.id === 'pluma' && laws.tax === 'altos') ideas.push(() => offer(c, x.key, `${x.name}, ${x.title}`, 'consejo', { kind: 'ley', law: 'tax', value: 'normales' }, 'Los mercaderes se van a otros reinos por los impuestos. Bajadlos.'));
  }
  if (pueblo > 65 && c.treasury > 300 && rnd() < 0.4) ideas.push(() => say('chancellor', { kind: 'fiesta', feast: 'fiesta' }, 'El pueblo os quiere: celebradlo con ellos. Una fiesta en la capital lo sellará.'));
  // Dos o tres al año, al azar entre las que tienen sentido.
  for (const f of ideas.sort(() => rnd() - 0.5).slice(0, 2 + (rnd() < 0.4 ? 1 : 0))) f();
}

function yearPeople(c: Country, news: { title: string; lines: string[]; countries: number[] }[]) {
  const l = lifeOf(c);
  const med = officeSkill(c, 'medico');
  const r = c.ruler!;
  // Los cargos envejecen y cobran.
  for (const o of Object.keys(l.offices) as CourtOffice[]) {
    const x = l.offices[o]!;
    x.age++;
    const pay = COURT_OFFICES[o].salary;
    if (c.treasury >= pay) c.treasury = Math.round((c.treasury - pay) * 10) / 10;
    else {
      x.loyalty = clamp(x.loyalty - 15);
      if (x.loyalty < 20) {
        courtLetter(c, x.name, 'Me marcho', `Majestad: llevo un año sin cobrar. Con todo el respeto, me voy a servir a otro rey.`);
        removePerson(c, `o${x.id}`);
      }
    }
  }
  // Enfermedades y muertes (consejeros, cargos, cortesanos).
  for (const p of household(c)) {
    if (p.kind === 'heredero' || p.kind === 'bufon' && p.age < 50) continue;
    const ill = l.ill[p.key];
    const die = deathChance(p.age) * 0.5 * (ill ? 2.5 : 1) * (med ? 1 - med * 0.06 : 1);
    if (rnd() < die) {
      removePerson(c, p.key);
      courtLetter(c, 'El capellán de palacio', `Ha muerto ${p.name}`, `Majestad: ${p.name}, ${p.title}, entregó su alma a Dios${ill ? ` después de mucho sufrir ${ill}` : ' mientras dormía'}. Tenía ${p.age} años.${p.kind === 'consejero' ? ' Ya hemos buscado a quien ocupe su silla en el consejo.' : ''}`);
      news.push({ title: `Luto en la corte de ${c.name}`, lines: [`Ha muerto ${p.name}, ${p.title}, a los ${p.age} años.`], countries: [c.id] });
      mark(c, 'procesion', `Funeral de ${p.name}`);
      touchAll(c, { affection: 1 }, `Lloró la muerte de ${p.name}`);
      continue;
    }
    if (ill) {
      if (rnd() < 0.45 + med * 0.05) {
        delete l.ill[p.key];
        l.gossip.push({ year: year(), from: 'El bufón', text: `${p.name} ya se levanta de la cama. Dicen que de puro miedo al médico.`, at: Date.now() });
      }
    } else if (rnd() < 0.05 + (p.age > 55 ? 0.06 : 0) + (p.age > 68 ? 0.1 : 0)) {
      const what = pick(ILLS);
      l.ill[p.key] = what;
      dilemma(c, {
        icon: '🤒', title: `${p.name} ha caído enfermo`, text: `${p.name}, ${p.title}, guarda cama con ${what}. Su familia espera un gesto del rey.`,
        options: [
          { id: 'medico', label: 'Mandarle a mi médico (40 de oro)', effects: [`Más probable que sane${officerOf(c, 'medico') ? '' : ' (sin médico de cámara, va uno de la ciudad)'}`, 'Os lo agradecerá'] },
          { id: 'rezar', label: 'Que se rece por su salud', effects: ['Sale gratis', 'Que Dios decida'] },
        ],
        data: { type: 'enfermo', a: p.key, an: p.name },
      });
    }
  }
  // Herederos: crecen, enferman, a veces mueren de niños.
  for (const h of [...r.heirs]) {
    if (!h.character?.length) h.character = [pick(COURTIER_TRAITS).id];
    if (h.age === 10 && h.character.length < 2) h.character.push(pick(COURTIER_TRAITS).id);
    const sickly = h.condition === 'enfermizo' || h.condition === 'de corazón débil' ? 2 : 1;
    const childDeath = h.age < 5 ? 0.035 : h.age < 14 ? 0.008 : deathChance(h.age);
    if (rnd() < childDeath * sickly * (med ? 1 - med * 0.06 : 1)) {
      r.heirs = r.heirs.filter((x) => x !== h);
      r.stress = clamp((r.stress ?? 0) + 25);
      courtLetter(c, 'El médico de cámara', `Ha muerto ${h.name}`, `Majestad: ${h.name} se nos fue esta noche, ${h.age < 5 ? 'de unas fiebres que no supimos parar' : 'después de una enfermedad corta'}. Tenía ${h.age} años. Que Dios os dé fuerzas.`);
      news.push({ title: `Muere ${h.girl ? 'la infanta' : 'el infante'} ${h.name}`, lines: [`${c.name} está de luto: ${h.name}, ${h.girl ? 'hija' : 'hijo'} de ${r.title.toLowerCase()} ${r.name}, ha muerto a los ${h.age} años.`], countries: [c.id] });
      mark(c, 'procesion', `Funeral de ${h.name}`);
      const l2 = lifeOf(c);
      l2.ties = l2.ties.filter((t) => t.a !== `h:${h.name}` && t.b !== `h:${h.name}`);
    }
  }
  // El rey: el médico le cuida.
  if (med) r.health = clamp((r.health ?? 100) + 3 + Math.round(med / 3));
}

function yearTies(c: Country) {
  const l = lifeOf(c);
  const hh = household(c).filter((p) => p.kind !== 'heredero');
  if (hh.length < 2) return;
  // Nuevas enemistades y amistades.
  if (rnd() < 0.25) {
    const [a, b] = [...hh].sort(() => rnd() - 0.5);
    if (!l.ties.some((t) => (t.a === a.key && t.b === b.key) || (t.a === b.key && t.b === a.key))) {
      const enemy = factionOfKey(c, a.key) !== factionOfKey(c, b.key) || rnd() < 0.4;
      addTie(c, a.key, b.key, enemy ? 'enemistad' : 'amistad');
      l.gossip.push({ year: year(), from: 'El bufón', text: enemy ? `${a.name} y ${b.name} se dijeron cosas muy feas en el banquete de San Juan. Hubo que separarlos.` : `${a.name} y ${b.name} salen juntos de caza todas las semanas. Algo traman, o se quieren mucho.`, at: Date.now() });
    }
  }
  // Amores secretos.
  if (rnd() < 0.15) {
    const a = pick(hh);
    const lover = pick(LOVERS.filter((x) => x !== 'un paje de cámara'));
    if (!tiesOf(c, a.key).some((t) => t.kind === 'amor')) {
      addTie(c, a.key, `fuera:${lover}`, 'amor', true);
      const spy = courtOf(c).council.find((x) => x.role === 'spymaster');
      if (spy && rnd() < 0.35 + spy.skill * 0.04 + officeSkill(c, 'capitan') * 0.03) {
        dilemma(c, {
          icon: '❤', title: `Los amores de ${a.name}`, text: `Vuestro maestro espía os cuenta en voz baja que ${a.name} visita de noche a ${lover}. Si se sabe, será un escándalo.`,
          options: [
            { id: 'ignorar', label: 'Hacer como que no lo sé', effects: ['Nada, de momento', 'El chisme puede crecer'] },
            { id: 'desterrar', label: `Desterrar a ${lover}`, effects: [`${a.name} os guardará rencor`, 'El clero lo verá bien'] },
            { id: 'casar', label: 'Casarlos y que no se hable más', effects: [`${a.name} os lo agradecerá mucho`, 'El clero respira'] },
          ],
          data: { type: 'amores', a: a.key, an: a.name, bn: lover },
        });
      }
    }
  }
  // Un amante de la consorte (rara vez).
  const r = c.ruler!;
  if (r.consort && rnd() < 0.04) {
    const a = pick(hh.filter((p) => p.kind !== 'bufon' && !female(p.name)));
    if (a) {
      const cap = officerOf(c, 'capitan');
      if (cap && rnd() < 0.4 + cap.skill * 0.05) {
        dilemma(c, {
          icon: '🗝', title: 'Lo que vio la guardia', text: `El capitán de la guardia os pide audiencia a solas. Anoche vio salir a ${a.name} de los aposentos de ${r.consort.name}.`,
          options: [
            { id: 'perdonar', label: 'Perdonar a mi consorte', effects: ['La corte os verá blando', 'Más estrés para el rey'] },
            { id: 'desterrar', label: `Echar de la corte a ${a.name}`, effects: [`${a.name} deja la corte`, 'Todos os temerán un poco más'] },
            { id: 'ignorar', label: 'No hacer nada', effects: ['Más estrés para el rey'] },
          ],
          data: { type: 'consorte', a: a.key, an: a.name },
        });
      } else l.gossip.push({ year: year(), from: 'El bufón', text: `Una copla que canta el pueblo: «La reina reza de noche, y el que reza con ella es ${a.name.split(' ').slice(-2).join(' ')}». No es mía, majestad, lo juro.`, at: Date.now() });
    }
  }
  // Duelo entre enemigos.
  const feud = l.ties.find((t) => t.kind === 'enemistad' && someone(c, t.a) && someone(c, t.b));
  if (feud && rnd() < 0.35) {
    const a = someone(c, feud.a)!, b = someone(c, feud.b)!;
    dilemma(c, {
      icon: '🤺', title: `${a.name} reta a ${b.name}`, text: `La enemistad ha estallado: ${a.name} ha arrojado el guante a ${b.name} delante de todos. Quieren batirse al amanecer.`,
      options: [
        { id: 'prohibir', label: 'Prohibir el duelo', effects: ['Los dos os guardarán un poco de rencor', 'La enemistad sigue'] },
        { id: 'permitir', label: 'Que se batan', effects: ['Uno puede morir', 'El ganador os lo agradecerá'] },
        { id: 'reconciliar', label: 'Reconciliarlos en un banquete (80 de oro)', effects: ['Se acaba la enemistad', 'Los dos os respetarán más'] },
      ],
      data: { type: 'duelo', a: a.key, b: b.key, an: a.name, bn: b.name },
    });
  }
  // Herederos rivales.
  const hs = r.heirs.filter((h) => h.age >= 12);
  if (hs.length >= 2 && rnd() < 0.3) {
    const [x, y] = hs;
    dilemma(c, {
      icon: '♟', title: `${x.name} y ${y.name} se disputan vuestro favor`, text: `${y.name} ha dicho delante de la corte que sería mejor rey que ${x.name}. ${x.name} exige que le pongáis en su sitio.`,
      options: [
        { id: 'mayor', label: `Dar la razón a ${x.name}`, effects: [`${y.name} os guardará rencor`] },
        { id: 'menor', label: `Dar la razón a ${y.name}`, effects: [`${x.name} os guardará rencor`, 'La nobleza murmura'] },
        { id: 'estudiar', label: `Mandar a ${y.name} a estudiar lejos (80 de oro)`, effects: ['Se acaba la rivalidad'] },
      ],
      data: { type: 'herederos', a: `h:${x.name}`, b: `h:${y.name}`, an: x.name, bn: y.name },
    });
    addTie(c, `h:${x.name}`, `h:${y.name}`, 'rivalidad');
  }
}

function yearEstates(c: Country, news: { title: string; lines: string[]; countries: number[] }[]) {
  const l = lifeOf(c);
  const st = worldState();
  const laws = { tax: 'normales', levy: 'voluntarios', faith: 'tolerancia', ...(c.laws ?? {}) } as Laws;
  if (laws.tax === 'altos') shiftEstate(c, 'pueblo', -3, 'Los impuestos altos');
  if (laws.tax === 'bajos') shiftEstate(c, 'pueblo', 2, 'Los impuestos bajos');
  if (laws.levy === 'leva') shiftEstate(c, 'pueblo', -2, 'La leva forzosa');
  if (laws.faith === 'estricta') shiftEstate(c, 'clero', 2, 'La fe estricta');
  if (laws.faith === 'tolerancia') shiftEstate(c, 'clero', -1, 'La tolerancia con otras fes');
  try {
    const fav = churchView(c.id).favor;
    if (Math.abs(fav) >= 20) shiftEstate(c, 'clero', fav > 0 ? 2 : -2, fav > 0 ? 'La fe os bendice' : 'La fe os mira mal');
  } catch {
    /* */
  }
  for (const e of ['pueblo', 'nobleza', 'clero'] as EstateId[]) l.estates[e] = clamp(l.estates[e] + (50 - l.estates[e]) * 0.08);
  const own = [...st.provinces.values()].filter((p) => p.countryId === c.id);
  const pueblo = estateValue(c, 'pueblo'), nobleza = estateValue(c, 'nobleza'), clero = estateValue(c, 'clero');
  if (pueblo < 30 && own.length) {
    for (const p of own) p.happiness = clamp(p.happiness - 3);
    const worst = [...own].sort((a, b) => a.happiness - b.happiness)[0];
    mark(c, 'saqueo', `Motín contra el rey en ${worst.name}`, worst.id);
    news.push({ title: `Motín en ${worst.name}`, lines: [`El pueblo de ${worst.name} se ha echado a la calle contra ${c.ruler!.title.toLowerCase()} ${c.ruler!.name}: queman la casa del recaudador y piden pan.`], countries: [c.id] });
  } else if (pueblo > 70) for (const p of own) p.happiness = clamp(p.happiness + 2);
  const council = courtOf(c).council;
  if (nobleza < 30) {
    for (const x of council) x.loyalty = clamp(x.loyalty - 4);
    if (rnd() < 0.5) dilemma(c, {
      icon: '🛡', title: 'Los grandes del reino piden privilegios', text: 'Una comisión de duques y condes os entrega un memorial: quieren no pagar impuestos y cargos para sus hijos. Si no, amenazan con no acudir a la próxima guerra.',
      options: [
        { id: 'conceder', label: 'Conceder (100 de oro en mercedes)', effects: ['La nobleza os querrá mucho más', 'El pueblo, que paga, menos'] },
        { id: 'negar', label: 'Negarlo', effects: ['La nobleza se ofende', 'El pueblo lo aplaude'] },
      ],
      data: { type: 'nobleza' },
    });
  } else if (nobleza > 70) for (const x of council) x.loyalty = clamp(x.loyalty + 3);
  if (clero < 30) {
    addFavor(c.id, -5);
    if (rnd() < 0.5) dilemma(c, {
      icon: '⛪', title: 'El clero pide dinero', text: 'Los obispos piden 120 de oro para reparar los templos. Dicen que el reino ha olvidado a Dios.',
      options: [
        { id: 'pagar', label: 'Pagar (120 de oro)', effects: ['El clero os bendice', 'Sube el favor de la fe'] },
        { id: 'negar', label: 'Negarse', effects: ['Sermones contra vos'] },
      ],
      data: { type: 'clero' },
    });
  } else if (clero > 70) addFavor(c.id, 4);
  // Las facciones: contentas suben la lealtad de los suyos; descontentas la bajan.
  for (const f of factionsOf(c)) for (const k of f.members) {
    const p = someone(c, k);
    if (p?.setLoyalty && p.loyalty !== null) p.setLoyalty(p.loyalty + Math.round((f.mood - 50) / 8));
  }
  for (const f of Object.keys(l.bias) as FactionId[]) l.bias[f] = Math.round((l.bias[f] ?? 0) * 0.6);
}

/** Oro de fuera: otros reinos sobornan (en secreto) o regalan (a la vista) a tus cortesanos. */
function yearForeign(c: Country) {
  const l = lifeOf(c);
  const hh = household(c).filter((p) => p.kind === 'consejero' || p.kind === 'oficial');
  const foes = countryList().filter((o) => o.id !== c.id && o.ruler && (relation(c.id, o.id) <= -10 || atWarWith(c.id).includes(o.id)));
  if (foes.length && rnd() < 0.3) {
    const target = [...hh].sort((a, b) => (a.loyalty ?? 50) - (b.loyalty ?? 50) - (a.traits.includes('codicioso') ? 20 : 0))[0];
    const from = pick(foes);
    if (target && !l.bribes.some((b) => b.person === target.key)) {
      const gold = 50 + Math.floor(rnd() * 4) * 50;
      l.bribes.push({ person: target.key, name: target.name, from: from.id, gold, year: year(), known: false });
      target.setLoyalty?.((target.loyalty ?? 50) - 8);
    }
  }
  // ¿Lo descubre el espía o la guardia?
  const spy = courtOf(c).council.find((x) => x.role === 'spymaster');
  for (const b of l.bribes.filter((x) => !x.known)) {
    if (spy && `c${spy.id}` === b.person) continue;
    if (rnd() < (spy && spy.loyalty >= 35 ? spy.skill * 0.05 : 0) + officeSkill(c, 'capitan') * 0.04) {
      b.known = true;
      dilemma(c, {
        icon: '💰', title: `${b.name} cobra de ${realmName(b.from)}`, text: `Hemos interceptado una carta: ${b.name} recibe ${b.gold} de oro de ${realmName(b.from)} a cambio de contarles lo que pasa en vuestro consejo.`,
        options: [
          { id: 'destituir', label: `Destituirle (lo decide el Máster)`, effects: [`${b.name} sale de la corte`], important: true },
          { id: 'perdonar', label: 'Perdonarle y vigilarle', effects: ['Os temerá y os lo agradecerá', 'Deja de cobrar'] },
          { id: 'doble', label: 'Que siga cobrando, pero para mí', effects: ['Doble agente: os contará cosas de ellos', 'Ellos recibirán mentiras'] },
        ],
        data: { type: 'soborno', a: b.person, an: b.name, from: b.from, fromName: realmName(b.from) },
      });
    }
  }
  // Los sobornados filtran: el rey que paga recibe noticias.
  for (const b of l.bribes) {
    const payer = worldState().countries.get(b.from);
    if (!payer?.ownerId || !payer.ruler || !someone(c, b.person)) continue;
    const ctx = buildRealmContext(c);
    courtLetter(payer, `Vuestro hombre en ${c.name}`, `Lo que se cuece en ${c.name}`, `Majestad: ${b.name} os manda decir que en ${c.name} el tesoro guarda unos ${Math.round(ctx.gold)} de oro, que tienen ${ctx.men} hombres y que el humor de la corte es ${estateValue(c, 'nobleza') < 40 ? 'malo: los nobles murmuran' : 'tranquilo'}.`);
  }
  // Regalos a la vista de reinos amigos.
  const friends = countryList().filter((o) => o.id !== c.id && o.ruler && relation(c.id, o.id) >= 30);
  if (friends.length && rnd() < 0.2) {
    const from = pick(friends);
    const ch = courtOf(c).council.find((x) => x.role === 'chancellor');
    if (ch) {
      l.gossip.push({ year: year(), from: 'El bufón', text: `${ch.name} luce un anillo nuevo, regalo de ${from.name}. Ahora habla muy bien de ellos en el consejo.`, at: Date.now() });
      courtLetter(c, 'El secretario de cámara', `Regalos de ${from.name}`, `Majestad: el embajador de ${from.name} ha traído regalos para la corte: un anillo para ${ch.name}, encajes para las damas y un halcón para vos.`);
    }
  }
}

/** Los consejeros hablan entre ellos; el bufón o el espía os lo cuentan. */
async function overhear(c: Country) {
  const council = courtOf(c).council;
  if (council.length < 2) return;
  const l = lifeOf(c);
  const tie = l.ties.find((t) => !t.secret && t.a.startsWith('c') && t.b.startsWith('c') && someone(c, t.a) && someone(c, t.b));
  const [a, b] = tie ? [someone(c, tie.a)!, someone(c, tie.b)!] : [...household(c).filter((p) => p.kind === 'consejero')].sort(() => rnd() - 0.5);
  const facs = factionsOf(c);
  const ctx = buildRealmContext(c);
  const facts = `Tesoro ${Math.round(ctx.gold)} de oro; ${ctx.men} hombres en armas; guerras: ${ctx.wars.map((w) => w.name).join(', ') || 'ninguna'}. ${estatesOf(c).map((e) => `${e.name}: ${e.value}/100`).join(', ')}. Facciones: ${facs.map((f) => `${f.name} ${f.mood >= 60 ? 'contenta' : f.mood <= 40 ? 'descontenta' : 'tibia'}`).join(', ')}.`;
  let text = '';
  try {
    if (!(await ollamaAlive())) throw new Error('sin IA');
    const out = await ollamaJson(z.object({ dialogo: z.string() }), `Escribes en español, en tono de novela barroca, una conversación breve (4 a 6 réplicas, 110 palabras como máximo) que el bufón de la corte escuchó a escondidas entre dos consejeros del rey de ${c.name}, un reino inventado del siglo XVII. Hablan de lo que pasa de verdad en el reino y opinan del rey, ${tie?.kind === 'enemistad' ? 'con odio entre ellos' : tie?.kind === 'amistad' ? 'como amigos que se fían' : 'con recelo'}. Formato: «Nombre: frase» una por línea. Sin nombres del mundo real, sin cifras ni porcentajes. Responde solo con el JSON.`, `Consejeros: ${a.name} (${a.title}, ${a.traits.join(', ')}, lealtad ${a.loyalty}) y ${b.name} (${b.title}, ${b.traits.join(', ')}, lealtad ${b.loyalty}). Lo que pasa: ${facts}`, c.id, 120_000);
    text = out.dialogo.trim().slice(0, 900);
  } catch {
    const worst = [...facs].sort((x, y) => x.mood - y.mood)[0];
    text = `${a.name}: ¿Habéis visto cómo anda ${worst.name.toLowerCase()}? ${worst.mood <= 40 ? 'No aguantarán mucho más.' : 'Están tranquilos, por ahora.'}\n${b.name}: ${ctx.gold < 200 ? 'Con las arcas así, cualquiera aguanta.' : 'Mientras haya oro, nadie levanta la voz.'}\n${a.name}: El rey debería escuchar más a los suyos.\n${b.name}: El rey escucha a quien le conviene. Bajad la voz, que viene el bufón.`;
  }
  if (!text) return;
  l.gossip.push({ year: year(), from: 'El bufón', text: text.replace(/\n/g, ' · ').slice(0, 400), at: Date.now() });
  courtLetter(c, 'Vuestro bufón', `Lo que oí detrás de un tapiz`, `Majestad, escondido tras el tapiz de la sala de armas oí esto:\n\n${text}\n\nYo no he dicho nada.`);
  worldState().save();
}

/** Al resolverse el año. Devuelve noticias para la Gaceta. */
export function courtLifeYear(): { title: string; lines: string[]; countries: number[] }[] {
  const news: { title: string; lines: string[]; countries: number[] }[] = [];
  const s = ls();
  for (const o of s.offers) if (o.status === 'abierta' && o.year < year()) o.status = 'caducada';
  for (const o of s.offers) if (o.status === 'abierta' && o.origin === 'consejo') {
    o.status = 'caducada';
    o.result = 'El año pasó sin respuesta.';
  }
  for (const d of s.dilemmas) if (!d.chosen) {
    d.chosen = 'sin_respuesta';
    d.result = 'El rey no dijo nada; la corte sacó sus propias conclusiones.';
    const c = worldState().countries.get(d.country);
    if (c) for (const k of ['a', 'b']) if (d.data?.[k] && someone(c, String(d.data[k]))) touchRel(c, String(d.data[k]), { respect: -2 }, `El rey no hizo caso de su asunto: ${d.title.toLowerCase()}`);
  }
  s.dilemmas = s.dilemmas.filter((d) => d.year >= year() - 2);
  s.offers = s.offers.filter((o) => o.status === 'abierta' || o.year >= year() - 2);
  for (const c of countryList()) {
    if (!c.ownerId || !c.ruler || c.ruler.title === 'Regente') continue;
    try {
      const birth = resolveBirth(c);
      if (birth) news.push(birth);
      yearPeople(c, news);
      yearTies(c);
      yearEstates(c, news);
      yearForeign(c);
      astrologer(c);
      const l = lifeOf(c);
      l.gossip = l.gossip.slice(-20);
    } catch (err) {
      console.error('[corte]', c.name, err);
    }
  }
  return news;
}

/** Al empezar el año nuevo: planes de los consejeros y chismes escuchados (con IA, sin bloquear). */
export function courtLifeNewYear() {
  ls().suggestYear = year();
  for (const c of countryList()) {
    if (!c.ownerId || !c.ruler || c.ruler.title === 'Regente') continue;
    try {
      yearlySuggestions(c);
    } catch (err) {
      console.error('[corte] planes', c.name, err);
    }
    if (rnd() < 0.7) void overhear(c).catch(() => {});
  }
  worldState().save();
}

/** Al arrancar el servidor: si este año aún no han hablado los consejeros, que hablen. */
export function ensureLifeYear() {
  if (ls().suggestYear !== year() && worldState().meta.started) courtLifeNewYear();
}

function astrologer(c: Country) {
  const a = officerOf(c, 'astrologo');
  if (!a || a.loyalty < 25) return;
  const plots = (worldState().data as unknown as { talk?: { plots?: { country: number; leaderName: string; status: string }[] } }).talk?.plots?.filter((p) => p.country === c.id && p.status === 'tramando') ?? [];
  const truthful = rnd() < 0.4 + a.skill * 0.05;
  const lies = household(c).filter((p) => p.kind === 'consejero');
  const lines: string[] = [];
  if (plots.length) lines.push(truthful ? `Saturno en la casa octava: alguien cercano, ${plots[0].leaderName.split(' ').slice(0, 2).join(' ')} o alguien de su sangre, trama contra vos.` : `Veo traición… en ${pick(lies)?.name ?? 'vuestra mesa'}. O eso parece; las nubes no dejan ver bien.`);
  else lines.push(pick(['Júpiter os sonríe: será un año de buenas cosechas.', 'Marte asoma rojo en el horizonte: cuidad las fronteras.', 'Venus está en su casa: tiempo de bodas y de hijos.', 'Un cometa cruzará el cielo en primavera. No temáis: anuncia gloria. Creo.']));
  const old = household(c).filter((p) => p.age >= 60);
  if (old.length) lines.push(`Las estrellas se apagan para alguien de edad en palacio. Quizá ${truthful ? old[0].name : pick(household(c)).name}.`);
  courtLetter(c, a.name, 'Lo que dicen las estrellas', `Majestad, he pasado las noches de diciembre en la torre. Esto he visto:\n\n${lines.join('\n')}\n\nLos astros inclinan, no obligan.`);
}

/** Resumen de la corte para el salón del trono y el contexto de la IA. */
export function lifeSummary(c: Country): string {
  const es = estatesOf(c).map((e) => `${e.name} ${e.value}/100`).join(', ');
  const fs = factionsOf(c).map((f) => `${f.name} ${f.mood}/100`).join(', ');
  return `Opinión del reino sobre el rey: ${es}. Facciones de la corte: ${fs}.`;
}

export type { CourtEffect };
