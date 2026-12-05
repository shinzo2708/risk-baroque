// Poderes que no son jugadores: una autoridad por cada fe (favor, bendiciones, diezmos,
// excomuniones, mediación y bodas) y la amenaza exterior (un país NPC que
// llega por un borde del mapa y crece cada año). También coaliciones,
// llamadas a las armas, reputación, hechos del rey (apodos), logros y crisis
// de sucesión.
import {
  ACHIEVEMENTS,
  armySize,
  DENOUNCE_COST,
  emptyUnits,
  FAVOR_BLESS,
  FAVOR_EXCOMMUNICATE,
  FAVOR_LIFT,
  favorStanding,
  faithKey,
  MAP_W,
  MEDIATION_COST,
  nicknameFor,
  RELIGIONS,
  THREAT_PRESETS,
  THREAT_SIDES,
  TRAITS,
  type AchievementId,
  type Army,
  type CallToArms,
  type ChurchView,
  type FaithAuthority,
  type Coalition,
  type Country,
  type PowersState,
  type PowersView,
  type PublicUser,
  type SceneId,
  type ThreatSide,
  type TraitId,
} from '@risk/shared';
import { WorldError, worldState } from './world.js';
import { addNews, atWarWith, diplomacyState, masterRelation, masterWarState, relation, treatiesBetween } from './diplomacy.js';
import { courtOf } from './court.js';
import { provinceAdjacency } from './turns.js';
import type { BattleLog } from './gazette.js';

type News = { title: string; lines: string[]; countries: number[] };
type Data = ReturnType<typeof worldState>['data'] & { powers?: PowersState };

/** Estado de los poderes (se crea con valores por defecto la primera vez). */
export function powers(): PowersState {
  const d = worldState().data as Data;
  d.powers ??= {
    church: { faiths: {}, relations: {}, favor: {}, favorFaith: {}, excommunicated: [], blessed: {}, demands: [], denunciations: [] },
    threat: { active: false, name: THREAT_PRESETS[0].name, leader: THREAT_PRESETS[0].leader, side: 'este', arrival: 0, countryId: null, quietYears: 0, defeated: false, wave: 3000 },
    coalitions: [],
    calls: [],
    reputation: {},
    objectives: [],
    achievements: {},
    successions: {},
    nextId: 1,
  };
  // Datos de antes (una sola autoridad para todos): pasan a una autoridad por religión.
  const ch = d.powers.church as typeof d.powers.church & { name?: string; pope?: string };
  if (!ch.faiths) {
    ch.faiths = {};
    ch.relations = {};
    ch.favorFaith = {};
    delete ch.name;
    delete ch.pope;
    for (const dm of ch.demands) if ((dm.kind as string) === 'cruzada') dm.kind = 'guerraSanta';
  }
  return d.powers;
}

const year = () => worldState().data.turn?.year ?? 0;
const save = () => worldState().save();
const cname = (id: number | null | undefined) => (id != null ? worldState().countries.get(id)?.name : undefined) ?? 'un reino';
const kingName = (c: Country) => (c.ruler ? `${c.ruler.title} ${c.ruler.name}` : c.name);
const kings = () => [...worldState().countries.values()].filter((c) => c.ownerId && !c.npc);

function myCountry(userId: string): Country {
  const c = kings().find((x) => x.ownerId === userId);
  if (!c) throw new WorldError('No tienes reino.');
  return c;
}

// --- Reputación, hechos y logros ---

export function reputation(id: number): number {
  return powers().reputation[id] ?? 50;
}

export function addReputation(id: number, d: number) {
  const p = powers();
  p.reputation[id] = Math.max(0, Math.min(100, reputation(id) + d));
}

/** Suma un hecho del rey (para su apodo). */
export function deed(c: Country, key: string, n = 1) {
  const court = courtOf(c);
  court.deeds[key] = (court.deeds[key] ?? 0) + n;
}

export function grant(id: number, a: AchievementId) {
  const p = powers();
  p.achievements[id] ??= {};
  p.achievements[id][a] ??= year();
}

/** Hechos que deja cada escena del mapa (banquetes, saqueos, procesiones…). */
const SCENE_DEEDS: Partial<Record<SceneId, string>> = {
  banquete: 'banquets', fiesta: 'festivals', torneo: 'festivals', feria: 'festivals',
  procesion: 'piety', saqueo: 'cruelty', inmigracion: 'mercy', refugiados: 'mercy',
  espionaje: 'intrigues', conspiracion: 'intrigues', monumento: 'wonders', obras: 'works',
};
export function sceneDeed(c: Country, scene: SceneId) {
  const k = SCENE_DEEDS[scene];
  if (k) deed(c, k);
  // Su fe ve con buenos ojos las procesiones y mal los saqueos.
  if (scene === 'procesion') addFavor(c.id, 4);
  if (scene === 'saqueo') addFavor(c.id, -4);
  if (scene === 'monumento') addFavor(c.id, 2);
}

// --- Las fes: una autoridad por cada religión del mundo ---

/** Cómo se llaman las instituciones y los líderes de cada religión (inventado, nada del mundo real). */
const FAITH_STYLE: Record<string, { faiths: string[]; titles: string[]; names: string[] }> = {
  catolica: { faiths: ['la Cátedra de la Luz Perpetua', 'la Santa Asamblea del Alba', 'el Trono de las Siete Lámparas'], titles: ['Gran Patriarca', 'Primado de la Luz', 'Custodio de las Lámparas'], names: ['Teodaro', 'Aurelio', 'Casimiro', 'Leandro', 'Benito', 'Severo', 'Ambrosio'] },
  ortodoxa: { faiths: ['el Sínodo de los Iconos Dorados', 'la Casa de las Cúpulas', 'el Concilio del Incienso'], titles: ['Gran Metropolita', 'Archimandrita Mayor', 'Patriarca de las Cúpulas'], names: ['Basilio', 'Atanasio', 'Gregorio', 'Kyrill', 'Demetrio', 'Focio'] },
  reformada: { faiths: ['la Asamblea de los Justos', 'la Congregación del Libro', 'la Hermandad de la Palabra Desnuda'], titles: ['Gran Moderador', 'Primer Predicador', 'Guardián del Libro'], names: ['Joris', 'Adalberto', 'Matías', 'Esdras', 'Calixto', 'Ulrico'] },
  islamica: { faiths: ['el Diván de la Fe Verdadera', 'la Casa de la Media Luna Blanca', 'el Consejo de los Sabios del Pozo'], titles: ['Gran Muftí', 'Señor de los Sabios', 'Guardián del Pozo Sagrado'], names: ['Harun', 'Yusuf', 'Ismail', 'Tarik', 'Selim', 'Rashid'] },
  pagana: { faiths: ['el Círculo de los Robles', 'el Templo de los Mil Dioses', 'la Hermandad de las Piedras que Hablan'], titles: ['Archidruida', 'Oráculo de las Piedras', 'Gran Vidente'], names: ['Bran', 'Morvana', 'Cadoc', 'Elowen', 'Taranis', 'Gwyneth'] },
};
const GENERIC_STYLE = { faiths: ['el Templo Mayor', 'la Orden de la Llama'], titles: ['Sumo Sacerdote', 'Archimago del Templo'], names: ['Ostrav', 'Meliad', 'Torvin', 'Ilsa'] };
const EPITHETS = ['el Sabio', 'el Severo', 'el Ciego', 'el Joven', 'el Penitente', 'el Elocuente', 'el Viejo', 'de la Montaña'];

function pickR<T>(a: readonly T[], rand: () => number): T {
  return a[Math.floor(rand() * a.length)];
}

function religionName(id: string): string {
  return RELIGIONS.find((r) => r.id === id)?.name ?? id;
}

function newLeader(religion: string, rand: () => number): string {
  const st = FAITH_STYLE[religion] ?? GENERIC_STYLE;
  return rand() < 0.5 ? `${pickR(st.names, rand)} ${pickR(['II', 'III', 'IV', 'V', 'VI', 'VII'], rand)}` : `${pickR(st.names, rand)} ${pickR(EPITHETS, rand)}`;
}

/** Sede sagrada: la provincia más poblada de esa fe. */
function seatFor(religion: string): { seat: number | null; seatName: string } {
  const p = [...worldState().provinces.values()].filter((x) => x.religion === religion).sort((a, b) => b.population - a.population)[0];
  return p ? { seat: p.id, seatName: p.city || p.name } : { seat: null, seatName: 'una ermita perdida' };
}

/** Las religiones que hay en el mundo (en provincias o reinos). */
function religionsInWorld(): string[] {
  const st = worldState();
  return [...new Set([...[...st.provinces.values()].map((p) => p.religion), ...kings().map((c) => c.religion)])].filter(Boolean);
}

/** Crea (o completa) la autoridad de cada religión y las tolerancias entre ellas. */
export function ensureFaiths(rand: () => number = Math.random) {
  const ch = powers().church;
  const list = religionsInWorld();
  const family = new Set(['catolica', 'ortodoxa', 'reformada']);
  for (const r of list) {
    if (ch.faiths[r]) continue;
    const st = FAITH_STYLE[r] ?? GENERIC_STYLE;
    ch.faiths[r] = { religion: r, faith: pickR(st.faiths, rand), title: pickR(st.titles, rand), leader: newLeader(r, rand), ...seatFor(r) };
  }
  for (const a of list) for (const b of list) {
    if (a >= b) continue;
    const k = faithKey(a, b);
    if (ch.relations[k] !== undefined) continue;
    ch.relations[k] = family.has(a) && family.has(b) ? Math.round(-40 + rand() * 60) : Math.round(-70 + rand() * 80);
  }
}

/** La autoridad de la fe de un reino. */
export function authorityOf(c: Country): FaithAuthority {
  ensureFaiths();
  return powers().church.faiths[c.religion] ?? { religion: c.religion, faith: `la fe ${religionName(c.religion).toLowerCase()}`, title: 'Sumo Sacerdote', leader: 'un anciano', seat: null, seatName: '' };
}

const authName = (c: Country) => {
  const a = authorityOf(c);
  return `${a.title} ${a.leader}`;
};

export function tolerance(a: string, b: string): number {
  if (a === b) return 100;
  ensureFaiths();
  return powers().church.relations[faithKey(a, b)] ?? 0;
}

/** Si el reino ha cambiado de religión, su favor empieza de cero con su nueva fe (y sin anatema). */
function syncFaith(id: number) {
  const ch = powers().church;
  const c = worldState().countries.get(id);
  if (!c) return;
  if (ch.favorFaith[id] !== c.religion) {
    if (ch.favorFaith[id] !== undefined) {
      ch.favor[id] = 0;
      ch.excommunicated = ch.excommunicated.filter((x) => x !== id);
      delete ch.blessed[id];
    }
    ch.favorFaith[id] = c.religion;
  }
}

export function favor(id: number): number {
  syncFaith(id);
  return powers().church.favor[id] ?? 0;
}

export function addFavor(id: number, d: number) {
  const ch = powers().church;
  ch.favor[id] = Math.max(-100, Math.min(100, Math.round((favor(id) + d) * 10) / 10));
}

export function isExcommunicated(id: number): boolean {
  syncFaith(id);
  return powers().church.excommunicated.includes(id);
}

export function churchView(id: number): ChurchView {
  const ch = powers().church;
  const c = worldState().countries.get(id)!;
  const auth = authorityOf(c);
  return {
    authority: auth,
    favor: Math.round(favor(id)),
    standing: favorStanding(favor(id), isExcommunicated(id)),
    excommunicated: isExcommunicated(id),
    blessedThisYear: ch.blessed[id] === year() - 1,
    demands: ch.demands.filter((x) => x.country === id),
    excommunicatedRealms: ch.excommunicated.filter((x) => worldState().countries.get(x)?.religion === c.religion),
    others: Object.values(ch.faiths).filter((f) => f.religion !== c.religion).map((f) => ({ religion: f.religion, faith: f.faith, title: f.title, leader: f.leader, seat: f.seat, seatName: f.seatName, tolerance: tolerance(c.religion, f.religion) })),
  };
}

/** El rey paga (o no) lo que pide su fe. */
export function answerDemand(userId: string, id: unknown, pay: unknown) {
  const c = myCountry(userId);
  const ch = powers().church;
  const dm = ch.demands.find((x) => x.id === id && x.country === c.id);
  if (!dm) throw new WorldError('Esa petición ya no está.');
  ch.demands = ch.demands.filter((x) => x !== dm);
  const a = authorityOf(c);
  if (pay) {
    if (c.treasury < dm.gold) throw new WorldError(`Hacen falta ${dm.gold} de oro.`);
    c.treasury -= dm.gold;
    addFavor(c.id, dm.kind === 'guerraSanta' ? 15 : 10);
    deed(c, 'piety');
    if (dm.kind === 'guerraSanta') addNews('Oro para la guerra santa', `${kingName(c)} envía ${dm.gold} de oro a ${a.faith} para la guerra santa. El ${a.title} ${a.leader} le bendice desde ${a.seatName}.`, [c.id]);
  } else {
    addFavor(c.id, -12);
    addNews(`${c.name} desaira a ${a.faith}`, `${kingName(c)} se niega a pagar ${dm.kind === 'diezmo' ? 'el diezmo' : 'la guerra santa'}. En ${a.seatName} no gusta nada.`, [c.id]);
  }
  save();
}

/** Denunciar a otro rey de tu misma fe ante tu autoridad religiosa. */
export function denounce(userId: string, target: unknown) {
  const c = myCountry(userId);
  const t = typeof target === 'number' ? worldState().countries.get(target) : undefined;
  if (!t || t.id === c.id) throw new WorldError('Elige a quién denunciar.');
  const a = authorityOf(c);
  if (t.religion !== c.religion) throw new WorldError(`El ${a.title} no tiene autoridad sobre los fieles de otra fe.`);
  const ch = powers().church;
  if (ch.denunciations.some((x) => x.from === c.id && x.year === year())) throw new WorldError('Ya has denunciado a alguien este año.');
  if (c.treasury < DENOUNCE_COST) throw new WorldError(`Denunciar cuesta ${DENOUNCE_COST} de oro (en ofrendas para la sede).`);
  c.treasury -= DENOUNCE_COST;
  ch.denunciations.push({ from: c.id, to: t.id, year: year() });
  save();
}

/** Pedir que tu autoridad religiosa medie en una guerra con un rey de tu misma fe. */
export function requestMediation(userId: string, target: unknown): number {
  const c = myCountry(userId);
  const t = typeof target === 'number' ? worldState().countries.get(target) : undefined;
  if (!t || !atWarWith(c.id).includes(t.id)) throw new WorldError('Solo se pide mediación en una guerra declarada.');
  const a = authorityOf(c);
  if (t.religion !== c.religion) throw new WorldError(`El ${a.title} solo media entre reyes de su fe.`);
  if (favor(c.id) < 10 || isExcommunicated(c.id)) throw new WorldError(`El ${a.title} no media por quien no goza de su favor (hace falta 10 o más).`);
  if (c.treasury < MEDIATION_COST) throw new WorldError(`La mediación cuesta ${MEDIATION_COST} de oro.`);
  c.treasury -= MEDIATION_COST;
  addNews(`${a.faith[0].toUpperCase() + a.faith.slice(1)} media`, `A petición de ${kingName(c)}, el ${a.title} ${a.leader} pide a ${t.name} que firme la paz.`, [c.id, t.id]);
  save();
  return t.id;
}

/** Al responder una paz con mediación religiosa: quien la rechaza pierde favor con su fe. */
export function mediationAnswered(refuser: number) {
  addFavor(refuser, -15);
  addReputation(refuser, -5);
}

/** Boda real: cada fe bendice a los suyos; entre fes que se odian, nadie la bendice. */
export function marriageBlessing(a: number, b: number): string {
  const st = worldState();
  const ca = st.countries.get(a);
  const cb = st.countries.get(b);
  if (!ca || !cb) return '';
  if (isExcommunicated(a) || isExcommunicated(b)) return ' Ninguna fe bendice la boda: uno de los contrayentes es de casa en anatema.';
  if (ca.religion !== cb.religion && tolerance(ca.religion, cb.religion) < -30) {
    addFavor(a, -3);
    addFavor(b, -3);
    return ` ${authorityOf(ca).faith[0].toUpperCase() + authorityOf(ca).faith.slice(1)} y ${authorityOf(cb).faith} miran con recelo una boda entre fieles de credos enfrentados: no la bendicen.`;
  }
  for (const c of [ca, cb]) {
    courtOf(c).prestige += 5;
    addFavor(c.id, 3);
  }
  if (treatiesBetweenCount(a, 'marriage') >= 2) grant(a, 'matchmaker');
  if (treatiesBetweenCount(b, 'marriage') >= 2) grant(b, 'matchmaker');
  return ca.religion === cb.religion
    ? ` El ${authorityOf(ca).title} ${authorityOf(ca).leader} bendice la unión (+5 de prestigio para las dos casas).`
    : ` Cada fe bendice a los suyos: ${authName(ca)} y ${authName(cb)} dan su visto bueno (+5 de prestigio para las dos casas).`;
}

function treatiesBetweenCount(id: number, kind: string): number {
  return diplomacyState().treaties.filter((t) => t.kind === kind && (t.a === id || t.b === id)).length;
}

/** El admin ajusta el favor, el anatema, la autoridad de una fe o la tolerancia entre dos. */
export function masterChurch(p: { country?: unknown; delta?: unknown; excommunicate?: unknown; religion?: unknown; faith?: unknown; title?: unknown; leader?: unknown; seat?: unknown; tolerance?: unknown; other?: unknown }) {
  ensureFaiths();
  const ch = powers().church;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : null);
  if (typeof p.religion === 'string' && ch.faiths[p.religion]) {
    const f = ch.faiths[p.religion];
    if (str(p.faith)) f.faith = str(p.faith)!;
    if (str(p.title)) f.title = str(p.title)!;
    if (str(p.leader)) f.leader = str(p.leader)!;
    if (typeof p.seat === 'number') {
      const pr = worldState().provinces.get(p.seat);
      if (pr) {
        f.seat = pr.id;
        f.seatName = pr.city || pr.name;
      }
    }
    if (typeof p.other === 'string' && ch.faiths[p.other] && typeof p.tolerance === 'number' && Number.isFinite(p.tolerance)) {
      ch.relations[faithKey(p.religion, p.other)] = Math.max(-100, Math.min(100, Math.round(p.tolerance)));
    }
  }
  const c = typeof p.country === 'number' ? worldState().countries.get(p.country) : undefined;
  if (c) {
    if (typeof p.delta === 'number' && Number.isFinite(p.delta)) ch.favor[c.id] = Math.max(-100, Math.min(100, favor(c.id) + p.delta));
    if (p.excommunicate === true && !isExcommunicated(c.id)) excommunicate(c);
    if (p.excommunicate === false) ch.excommunicated = ch.excommunicated.filter((x) => x !== c.id);
  }
  save();
}

function excommunicate(c: Country) {
  const ch = powers().church;
  ch.excommunicated.push(c.id);
  grant(c.id, 'excommunicated');
  addReputation(c.id, -10);
  for (const o of kings()) if (o.id !== c.id && o.religion === c.religion) masterRelation(c.id, o.id, -10);
}

/** Lo que hacen las fes al acabar el año. */
export function resolveChurch(rand: () => number): News[] {
  ensureFaiths(rand);
  const st = worldState();
  const ch = powers().church;
  const y = year();
  const out: News[] = [];
  // Diezmos y guerras santas sin respuesta: desaire.
  for (const dm of ch.demands) {
    addFavor(dm.country, -15);
    const c = st.countries.get(dm.country);
    if (c) out.push({ title: `${c.name} ignora a ${authorityOf(c).faith}`, lines: [`El ${authName(c)} pidió ${dm.gold} de oro ${dm.kind === 'diezmo' ? 'de diezmo' : 'para la guerra santa'} y no recibió respuesta. En ${authorityOf(c).seatName} toman nota.`], countries: [dm.country] });
  }
  ch.demands = [];
  // Denuncias: pesan según el favor de quien denuncia.
  for (const dn of ch.denunciations.filter((x) => x.year === y)) {
    const hit = favor(dn.from) >= 30 ? -15 : favor(dn.from) >= 0 ? -6 : 0;
    addFavor(dn.to, hit);
    if (hit < 0) addFavor(dn.from, -2);
    const c = st.countries.get(dn.from);
    out.push({ title: `Denuncia ante ${c ? authorityOf(c).faith : 'la fe'}`, lines: [`${cname(dn.from)} ha acusado a ${cname(dn.to)} ante el ${c ? authName(c) : 'sumo sacerdote'}. ${hit <= -15 ? 'En la sede le creen.' : hit < 0 ? 'Algunos sacerdotes le escuchan.' : 'Nadie le hace caso: su propia fama le precede.'}`], countries: [dn.from, dn.to] });
  }
  ch.denunciations = [];
  const t = powers().threat;
  for (const c of kings()) {
    const a = authorityOf(c);
    const f = favor(c.id);
    if (Math.abs(f) > 2) addFavor(c.id, f > 0 ? -2 : 2);
    const own = [...st.provinces.values()].filter((p) => p.countryId === c.id);
    if (isExcommunicated(c.id)) {
      if (favor(c.id) > FAVOR_LIFT) {
        ch.excommunicated = ch.excommunicated.filter((x) => x !== c.id);
        out.push({ title: `Se levanta el anatema de ${c.name}`, lines: [`Tras mucha penitencia, ${a.faith} acoge de nuevo a ${kingName(c)}.`], countries: [c.id] });
      } else {
        for (const p of own) if (p.religion === c.religion) p.happiness = Math.max(0, p.happiness - 4);
      }
    } else if (favor(c.id) <= FAVOR_EXCOMMUNICATE) {
      excommunicate(c);
      out.push({ title: `¡Anatema sobre ${kingName(c)}!`, lines: [`Desde ${a.seatName}, el ${a.title} ${a.leader} declara anatema a ${kingName(c)} y a todo ${c.name}. Los templos callan y los fieles murmuran.`], countries: [c.id] });
    } else if (favor(c.id) >= FAVOR_BLESS && (ch.blessed[c.id] ?? -99) <= y - 3) {
      ch.blessed[c.id] = y;
      for (const p of own) p.happiness = Math.min(100, p.happiness + 5);
      courtOf(c).prestige += 5;
      deed(c, 'piety', 2);
      grant(c.id, 'blessed');
      out.push({ title: `${a.faith[0].toUpperCase() + a.faith.slice(1)} bendice a ${c.name}`, lines: [`El ${a.title} ${a.leader} concede su bendición solemne a ${kingName(c)}. Hay procesiones y el pueblo se siente protegido.`], countries: [c.id] });
    }
    // Peticiones nuevas: diezmo, o guerra santa contra una fe enemiga o contra la amenaza.
    if (rand() < 0.25 && c.treasury >= 150) {
      const enemies = Object.keys(ch.faiths).filter((r) => r !== c.religion && tolerance(c.religion, r) <= -50);
      const vsThreat = t.active && !t.defeated && rand() < 0.5;
      const holy = vsThreat || (enemies.length > 0 && rand() < 0.3);
      const against = vsThreat ? 'amenaza' : holy ? pickR(enemies, rand) : undefined;
      const gold = Math.max(50, Math.round((c.treasury * (holy ? 0.12 : 0.08)) / 10) * 10);
      ch.demands.push({ id: powers().nextId++, country: c.id, kind: holy ? 'guerraSanta' : 'diezmo', gold, year: y + 1, ...(against ? { against } : {}) });
      const vs = against === 'amenaza' ? (t.faith ? `los de ${t.faith}` : t.name) : against ? `los fieles de ${ch.faiths[against]?.faith ?? religionName(against)}` : '';
      pushAlerts([{ countries: [c.id], type: 'anio', title: `🕯 ${a.faith[0].toUpperCase() + a.faith.slice(1)} os pide ${gold} de oro`, text: `El ${a.title} ${a.leader} pide ${holy ? `oro para la guerra santa contra ${vs}` : 'el diezmo'}. Respondedle este año en el Salón del trono (🕯 Fe): pagar sube su favor y callar o negarse lo baja.` }]);
    }
  }
  // De vez en cuando muere el líder de una fe.
  for (const f of Object.values(ch.faiths)) {
    if (rand() < 0.05) {
      const old = f.leader;
      f.leader = newLeader(f.religion, rand);
      out.push({ title: `Nuevo ${f.title}`, lines: [`Ha muerto ${old}, ${f.title} de ${f.faith}. En ${f.seatName} eligen a ${f.leader}.`], countries: [] });
    }
  }
  return out;
}

// --- La amenaza exterior ---

function centroids(): Map<number, { x: number; y: number; n: number }> {
  const st = worldState();
  const acc = new Map<number, { x: number; y: number; n: number }>();
  for (let i = 0; i < st.provinceMap.length; i++) {
    const p = st.provinceMap[i];
    if (!p) continue;
    let a = acc.get(p);
    if (!a) acc.set(p, (a = { x: 0, y: 0, n: 0 }));
    a.x += i % MAP_W;
    a.y += Math.floor(i / MAP_W);
    a.n++;
  }
  for (const a of acc.values()) {
    a.x /= a.n;
    a.y /= a.n;
  }
  return acc;
}

/** Provincia por la que entra la amenaza: la más extrema de su lado, mejor sin dueño. */
function spawnProvince(side: ThreatSide): number | null {
  const st = worldState();
  const cs = centroids();
  const score = (id: number) => {
    const c = cs.get(id);
    if (!c) return -Infinity;
    return side === 'este' ? c.x : side === 'oeste' ? -c.x : side === 'sur' ? c.y : -c.y;
  };
  const capitals = new Set([...st.countries.values()].map((c) => c.capital));
  const list = [...st.provinces.values()].filter((p) => cs.has(p.id) && !capitals.has(p.id)).sort((a, b) => score(b.id) - score(a.id));
  const top = list.slice(0, 6);
  return (top.find((p) => p.countryId === null || worldState().countries.get(p.countryId)?.npc) ?? top[0])?.id ?? null;
}

function threatCountry(): Country | null {
  const t = powers().threat;
  return t.countryId !== null ? worldState().countries.get(t.countryId) ?? null : null;
}

function ensureThreatCountry(createCountry: () => number): Country {
  const t = powers().threat;
  let c = threatCountry();
  if (!c) {
    const id = createCountry();
    c = worldState().countries.get(id)!;
    t.countryId = id;
  }
  const preset = THREAT_PRESETS.find((x) => x.name === t.name);
  c.name = t.name.charAt(0).toUpperCase() + t.name.slice(1);
  c.color = preset?.color ?? '#2b2b2b';
  c.npc = 'threat';
  c.ownerId = null;
  c.treasury = 0;
  // Bandera negra con una franja roja.
  c.flag = Array.from({ length: 384 }, (_, i) => (Math.floor(i / 24) >= 6 && Math.floor(i / 24) <= 9 ? '2' : '0')).join('');
  return c;
}

/** El admin despierta (o duerme) la amenaza. */
export function masterThreat(p: { active?: unknown; preset?: unknown; side?: unknown; arrival?: unknown; name?: unknown; leader?: unknown; faith?: unknown }) {
  const t = powers().threat;
  if (typeof p.preset === 'number' && THREAT_PRESETS[p.preset]) {
    t.name = THREAT_PRESETS[p.preset].name;
    t.leader = THREAT_PRESETS[p.preset].leader;
    t.faith = THREAT_PRESETS[p.preset].faith;
  }
  if (typeof p.name === 'string' && p.name.trim()) t.name = p.name.trim().slice(0, 50);
  if (typeof p.leader === 'string' && p.leader.trim()) t.leader = p.leader.trim().slice(0, 50);
  if (typeof p.faith === 'string' && p.faith.trim()) t.faith = p.faith.trim().slice(0, 60);
  if (typeof p.side === 'string' && (THREAT_SIDES as readonly string[]).includes(p.side)) t.side = p.side as ThreatSide;
  if (typeof p.arrival === 'number' && Number.isInteger(p.arrival)) t.arrival = Math.max(year() + 1, p.arrival);
  if (typeof p.active === 'boolean') {
    t.active = p.active;
    if (p.active) {
      t.defeated = false;
      t.quietYears = 0;
      if (t.arrival <= year()) t.arrival = year() + 1;
    }
  }
  save();
}

/** Camino más corto (por provincias vecinas) hasta la tierra de algún rey. */
function pathToKings(from: number, adj: Map<number, Map<number, boolean>>, me: number): number[] {
  const st = worldState();
  const prev = new Map<number, number>([[from, from]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    const owner = st.provinces.get(cur)?.countryId ?? null;
    if (cur !== from && owner !== null && owner !== me && st.countries.get(owner)?.ownerId) {
      const path = [cur];
      let k = cur;
      while (prev.get(k) !== from) {
        k = prev.get(k)!;
        path.unshift(k);
      }
      return path;
    }
    for (const n of adj.get(cur)?.keys() ?? []) if (!prev.has(n)) {
      prev.set(n, cur);
      queue.push(n);
    }
  }
  return [];
}

/**
 * Antes de las marchas: presagios, llegada, refuerzos y hacia dónde marchan
 * sus ejércitos. Devuelve las noticias y a qué reinos avisar.
 */
export function planThreat(rand: () => number, createCountry: () => number, newGeneral: (r: () => number) => Army['general']): { news: News[]; alerts: { countries: number[]; title: string; text: string }[] } {
  const t = powers().threat;
  const st = worldState();
  const y = year();
  const news: News[] = [];
  const alerts: { countries: number[]; title: string; text: string }[] = [];
  if (!t.active || t.defeated) return { news, alerts };
  if (y === t.arrival - 1) {
    news.push({ title: 'Presagios en el ' + t.side, lines: [`Los viajeros que llegan del ${t.side} hablan de aldeas quemadas y de un caudillo, ${t.leader}, que reúne a ${t.name}. Dicen que el año que viene cruzarán la frontera.`], countries: [] });
    alerts.push({ countries: kings().map((c) => c.id), title: '⚠ Presagios', text: `${t.name} se reúne en el ${t.side}. Llegará el año que viene.` });
    return { news, alerts };
  }
  if (y < t.arrival) return { news, alerts };
  const c = ensureThreatCountry(createCountry);
  const armies = st.data.armies!;
  const mine = armies.filter((a) => a.countryId === c.id);
  const own = [...st.provinces.values()].filter((p) => p.countryId === c.id);
  // Nueva oleada el año de llegada y luego cada dos años (hasta 4 ejércitos).
  if ((y === t.arrival || (y - t.arrival) % 2 === 0) && mine.length < 4) {
    const where = own[Math.floor(rand() * own.length)]?.id ?? spawnProvince(t.side);
    if (where !== null) {
      const prov = st.provinces.get(where)!;
      if (prov.countryId === null) prov.countryId = c.id;
      if (c.capital === null && prov.countryId === c.id) c.capital = prov.id;
      const n = Math.round(t.wave);
      const units = { ...emptyUnits(), infantry: Math.round(n * 0.45 / 100) * 100, cavalry: Math.round(n * 0.35 / 100) * 100, levies: Math.round(n * 0.2 / 100) * 100 };
      armies.push({ id: st.data.nextArmyId!++, countryId: c.id, province: where, name: `${['Vanguardia', 'Hueste', 'Ala', 'Tumen'][mine.length % 4]} de ${t.leader.split(' ')[0]}`, general: newGeneral(rand), units, morale: 80 });
      news.push({ title: y === t.arrival ? `¡Llega ${t.name}!` : `${t.name} recibe refuerzos`, lines: [y === t.arrival ? `${t.leader} cruza la frontera del ${t.side} con unos ${n.toLocaleString('es-ES')} hombres y acampa en ${prov.name}.${t.faith ? ` Sus estandartes llevan los signos de ${t.faith}.` : ''} Ningún rey puede mirar hacia otro lado.` : `Una nueva oleada de ${n.toLocaleString('es-ES')} hombres se une a ${t.name} en ${prov.name}.`], countries: [] });
      t.wave = Math.round(t.wave * 1.25);
    }
  }
  // Rumbo: a por la tierra de reyes más cercana.
  const adj = provinceAdjacency();
  const threatened = new Set<number>();
  for (const a of armies.filter((x) => x.countryId === c.id)) {
    const path = pathToKings(a.province, adj, c.id);
    a.route = path.slice(0, 3);
    for (const pid of path.slice(0, 3)) {
      const owner = st.provinces.get(pid)?.countryId;
      if (owner != null && owner !== c.id) threatened.add(owner);
    }
  }
  if (threatened.size) {
    alerts.push({ countries: [...threatened], title: `⚔ ${t.name} marcha hacia tus tierras`, text: `Los exploradores ven a ${t.name} en camino. Este año puede caer sobre tu frontera: refuerza, pide ayuda o forma una coalición.` });
  }
  return { news, alerts };
}

/** Tras las batallas: gloria para quien vence a la amenaza, y su retirada si se queda sin nada. */
export function threatAfterBattles(battles: BattleLog[]): News[] {
  const t = powers().threat;
  const st = worldState();
  const out: News[] = [];
  const c = threatCountry();
  if (!t.active || !c) return out;
  for (const b of battles) {
    const threatAttacked = b.attacker === c.id;
    const threatDefended = b.defender === c.id;
    if (!threatAttacked && !threatDefended) continue;
    const victor = threatAttacked ? (b.attackerWins ? null : b.defender) : b.attackerWins ? b.attacker : null;
    if (victor === null) continue;
    const v = st.countries.get(victor);
    if (!v?.ownerId) continue;
    courtOf(v).prestige += 8;
    deed(v, 'battlesWon', 2);
    grant(v.id, 'hordeSlayer');
    addFavor(v.id, 5);
    // La coalición contra la amenaza comparte la gloria.
    for (const co of powers().coalitions.filter((x) => x.against === 'threat' && x.members.includes(v.id))) {
      for (const m of co.members) if (m !== v.id) {
        const mc = st.countries.get(m);
        if (mc) courtOf(mc).prestige += 3;
      }
    }
  }
  const alive = (st.data.armies ?? []).some((a) => a.countryId === c.id && armySize(a.units) > 0);
  const land = [...st.provinces.values()].some((p) => p.countryId === c.id);
  if (!alive && !land && year() > t.arrival) {
    t.quietYears++;
    if (t.quietYears >= 2) {
      t.defeated = true;
      out.push({ title: `${t.name}, vencida`, lines: [`${t.leader} se retira con lo que le queda de su gente. Los reinos respiran; los cronistas discuten quién merece la gloria.`], countries: [] });
      for (const co of powers().coalitions.filter((x) => x.against === 'threat')) {
        for (const m of co.members) {
          const mc = st.countries.get(m);
          if (mc) courtOf(mc).prestige += 15;
        }
      }
    }
  } else t.quietYears = 0;
  return out;
}

// --- Coaliciones ---

export function createCoalition(userId: string, name: unknown, against: unknown): Coalition {
  const c = myCountry(userId);
  const p = powers();
  const nm = typeof name === 'string' ? name.trim().slice(0, 60) : '';
  if (!nm) throw new WorldError('Ponle nombre a la coalición.');
  let target: number | 'threat';
  if (against === 'threat') {
    if (!p.threat.active || p.threat.defeated) throw new WorldError('No hay amenaza exterior contra la que unirse.');
    target = 'threat';
  } else {
    const t = typeof against === 'number' ? worldState().countries.get(against) : undefined;
    if (!t || t.id === c.id) throw new WorldError('Elige contra quién es la coalición.');
    target = t.id;
  }
  if (p.coalitions.some((x) => x.members.includes(c.id) && x.against === target)) throw new WorldError('Ya estás en una coalición contra ese enemigo.');
  const co: Coalition = { id: p.nextId++, name: nm, leader: c.id, members: [c.id], against: target, since: year(), invited: [] };
  p.coalitions.push(co);
  addNews('Nace una coalición', `${kingName(c)} funda «${nm}» contra ${target === 'threat' ? p.threat.name : cname(target)}.`, [c.id]);
  save();
  return co;
}

export function inviteCoalition(userId: string, id: unknown, country: unknown) {
  const c = myCountry(userId);
  const co = powers().coalitions.find((x) => x.id === id && x.members.includes(c.id));
  if (!co) throw new WorldError('No estás en esa coalición.');
  const t = typeof country === 'number' ? worldState().countries.get(country) : undefined;
  if (!t?.ownerId || co.members.includes(t.id) || co.against === t.id) throw new WorldError('No se puede invitar a ese reino.');
  if (!co.invited.includes(t.id)) co.invited.push(t.id);
  save();
}

export function answerCoalition(userId: string, id: unknown, accept: unknown) {
  const c = myCountry(userId);
  const co = powers().coalitions.find((x) => x.id === id && x.invited.includes(c.id));
  if (!co) throw new WorldError('Esa invitación ya no está.');
  co.invited = co.invited.filter((x) => x !== c.id);
  if (accept) {
    co.members.push(c.id);
    addNews(`${c.name} entra en «${co.name}»`, `${kingName(c)} se une a la coalición contra ${co.against === 'threat' ? powers().threat.name : cname(co.against)}.`, co.members);
  }
  save();
}

export function leaveCoalition(userId: string, id: unknown) {
  const c = myCountry(userId);
  const p = powers();
  const co = p.coalitions.find((x) => x.id === id && x.members.includes(c.id));
  if (!co) throw new WorldError('No estás en esa coalición.');
  co.members = co.members.filter((x) => x !== c.id);
  // Salir con la guerra encendida es feo.
  const hot = co.against === 'threat' ? p.threat.active && !p.threat.defeated : atWarWith(c.id).includes(co.against) || co.members.some((m) => atWarWith(m).includes(co.against as number));
  addReputation(c.id, hot ? -12 : -3);
  if (hot) addFavor(c.id, -5);
  if (co.leader === c.id) co.leader = co.members[0] ?? -1;
  if (!co.members.length) p.coalitions = p.coalitions.filter((x) => x !== co);
  addNews(`${c.name} abandona «${co.name}»`, `${kingName(c)} deja la coalición${hot ? ' en plena guerra. Sus antiguos socios no lo olvidarán.' : '.'}`, [c.id, ...co.members]);
  save();
}

/** El admin disuelve una coalición. */
export function masterDissolve(id: unknown) {
  const p = powers();
  p.coalitions = p.coalitions.filter((x) => x.id !== id);
  save();
}

// --- Llamadas a las armas ---

/** Tras las batallas: los aliados del atacado deben acudir (el año que empieza). */
export function issueCalls(battles: BattleLog[]): News[] {
  const st = worldState();
  const p = powers();
  const out: News[] = [];
  const y = year() + 1;
  const threatId = p.threat.countryId;
  for (const b of battles) {
    const victim = b.defender;
    if (victim === null || b.attacker === victim) continue;
    const vc = st.countries.get(victim);
    if (!vc?.ownerId) continue;
    const bonds: { ally: number; bond: string }[] = [];
    for (const t of diplomacyState().treaties) {
      if (t.kind !== 'alliance' && t.kind !== 'defensive') continue;
      if (t.a !== victim && t.b !== victim) continue;
      bonds.push({ ally: t.a === victim ? t.b : t.a, bond: t.kind === 'alliance' ? 'alianza militar' : 'pacto defensivo' });
    }
    for (const co of p.coalitions) {
      if (!co.members.includes(victim)) continue;
      if (co.against === b.attacker || (co.against === 'threat' && b.attacker === threatId)) {
        for (const m of co.members) if (m !== victim) bonds.push({ ally: m, bond: `coalición «${co.name}»` });
      }
    }
    for (const { ally, bond } of bonds) {
      if (ally === b.attacker || !st.countries.get(ally)?.ownerId) continue;
      if (b.attacker !== threatId && atWarWith(ally).includes(b.attacker)) continue;
      if (p.calls.some((x) => x.ally === ally && x.enemy === b.attacker && x.year === y)) continue;
      p.calls.push({ id: p.nextId++, ally, caller: victim, enemy: b.attacker, year: y, bond });
      out.push({ title: 'Llamada a las armas', lines: [`${cname(victim)}, atacado por ${cname(b.attacker)}, llama a ${cname(ally)} a cumplir su ${bond}.`], countries: [victim, ally] });
    }
  }
  return out;
}

export function answerCall(userId: string, id: unknown, accept: unknown) {
  const c = myCountry(userId);
  const p = powers();
  const call = p.calls.find((x) => x.id === id && x.ally === c.id);
  if (!call) throw new WorldError('Esa llamada ya no está.');
  p.calls = p.calls.filter((x) => x !== call);
  if (accept) {
    if (call.enemy !== p.threat.countryId) masterWarState(c.id, call.enemy, true);
    addReputation(c.id, 6);
    masterRelation(c.id, call.caller, 10);
    grant(c.id, 'loyal');
    deed(c, 'loyalty');
    pushDeed(c.id, `🛡 ${kingName(c)} cumplió su palabra y acudió en ayuda de ${cname(call.caller)}.`);
    addNews(`${c.name} acude a la llamada`, `${kingName(c)} cumple su ${call.bond} y entra en guerra contra ${cname(call.enemy)} junto a ${cname(call.caller)}.`, [c.id, call.caller, call.enemy]);
  } else betray(call, 'se niega a acudir');
  save();
}

function betray(call: CallToArms, how: string) {
  const st = worldState();
  const p = powers();
  const c = st.countries.get(call.ally);
  if (!c) return;
  addReputation(c.id, -20);
  addFavor(c.id, -10);
  masterRelation(c.id, call.caller, -30);
  grant(c.id, 'traitor');
  deed(c, 'betrayals');
  // El pacto que no cumplió se rompe; de la coalición, fuera.
  const d = diplomacyState();
  d.treaties = d.treaties.filter((t) => !((t.kind === 'alliance' || t.kind === 'defensive') && ((t.a === c.id && t.b === call.caller) || (t.b === c.id && t.a === call.caller))));
  for (const co of p.coalitions) if (co.members.includes(c.id) && co.members.includes(call.caller)) {
    co.members = co.members.filter((m) => m !== c.id);
    if (co.leader === c.id) co.leader = co.members[0] ?? -1;
  }
  p.coalitions = p.coalitions.filter((co) => co.members.length);
  pushDeed(c.id, `🐍 ${kingName(c)} faltó a su ${call.bond} con ${cname(call.caller)}.`);
  addNews(`¡Traición! ${c.name} abandona a ${cname(call.caller)}`, `${kingName(c)} ${how} pese a su ${call.bond}. La palabra de ${c.name} vale hoy menos que ayer.`, [c.id, call.caller]);
}

/** Al acabar el año: quien no respondió a su llamada, traiciona. */
export function expireCalls() {
  const p = powers();
  const y = year();
  for (const call of p.calls.filter((x) => x.year <= y)) betray(call, 'no ha respondido a la llamada');
  p.calls = p.calls.filter((x) => x.year > y);
}

/** Romper un pacto por las buenas también pesa en la reputación. */
export function treatyBroken(country: number) {
  const c = worldState().countries.get(country);
  if (c) deed(c, 'betrayals');
  addReputation(country, -10);
  addFavor(country, -3);
}

// --- Logros, apodos y familia ---

export function yearlyHonours(log: { battles: BattleLog[]; conquests: { from: number | null; to: number }[] }): News[] {
  const st = worldState();
  const out: News[] = [];
  for (const b of log.battles) {
    const win = b.attackerWins ? b.attacker : b.defender;
    const lose = b.attackerWins ? b.defender : b.attacker;
    const w = win !== null ? st.countries.get(win) : undefined;
    const l = lose !== null ? st.countries.get(lose) : undefined;
    if (w?.ownerId) deed(w, 'battlesWon');
    if (l?.ownerId) deed(l, 'defeats');
  }
  for (const q of log.conquests) {
    const w = st.countries.get(q.to);
    if (w?.ownerId) deed(w, 'conquests');
  }
  const d = diplomacyState();
  for (const c of kings()) {
    const court = courtOf(c);
    const dd = court.deeds;
    if ((dd.conquests ?? 0) >= 1) grant(c.id, 'firstConquest');
    if ((dd.conquests ?? 0) >= 5) grant(c.id, 'conqueror');
    if ((dd.wonders ?? 0) >= 1 || court.wonders.some((w) => w.done)) grant(c.id, 'builder');
    if (d.treaties.filter((t) => t.kind === 'trade' && (t.a === c.id || t.b === c.id)).length >= 3) grant(c.id, 'merchant');
    if (d.treaties.some((t) => t.kind === 'peace' && (t.a === c.id || t.b === c.id))) grant(c.id, 'peacemaker');
    if (c.treasury >= 5000) grant(c.id, 'rich');
    const reignStart = c.ruler?.ancestors?.at(-1)?.died ?? (worldState().data as { startYear?: number }).startYear ?? 1600;
    if (year() - reignStart >= 10) grant(c.id, 'longReign');
    // Apodo nuevo.
    const nick = nicknameFor(dd, court.prestige);
    if (nick && nick !== court.nickname && c.ruler) {
      court.nickname = nick;
      out.push({ title: `Le llaman «${nick}»`, lines: [`En las tabernas y en las cortes ya no se dice ${c.ruler.title.toLowerCase()} ${c.ruler.name} a secas: ahora es ${c.ruler.name} ${nick}.`], countries: [c.id] });
    }
    // Herederos sin rasgos (de antes): uno al azar.
    for (const h of c.ruler?.heirs ?? []) h.traits ??= [randomTrait(Math.random)];
  }
  return out;
}

export function randomTrait(rand: () => number): TraitId {
  return TRAITS[Math.floor(rand() * TRAITS.length)].id;
}

// --- Crisis de sucesión ---

/**
 * Al morir el rey: ¿hay crisis? Sin herederos, o con el mayor menor de edad y
 * otro adulto, o (a veces) con varios hijos que se disputan el trono. Devuelve
 * true si el trono queda en disputa (y se crea el suceso de decisión).
 */
export function maybeSuccessionCrisis(c: Country, deceased: string, rand: () => number): boolean {
  const r = c.ruler;
  if (!r) return false;
  const heirs = [...r.heirs].sort((a, b) => b.age - a.age);
  const adults = heirs.filter((h) => h.age >= 16);
  const crisis = !heirs.length || (heirs[0].age < 16 && adults.length > 0) || (heirs.length >= 2 && rand() < 0.35);
  if (!crisis) return false;
  const court = courtOf(c);
  const ambitious = court.council.find((x) => x.traits.includes('ambicioso')) ?? court.council[0];
  const candidates = heirs.length
    ? heirs.slice(0, 2).map((h, i) => ({ name: h.name, age: h.age, claim: i === 0 ? 'primogénito' : `el más ${h.traits?.length ? (TRAITS.find((t) => t.id === h.traits![0])?.name.toLowerCase() ?? 'capaz') : 'capaz'}` }))
    : [
        { name: ambitious ? ambitious.name : 'un noble del reino', age: ambitious?.age ?? 40, claim: 'el consejero más ambicioso' },
        { name: `${['Diego', 'Fernando', 'Beatriz', 'Isabel'][Math.floor(rand() * 4)]}, bastardo del difunto`, age: 18 + Math.floor(rand() * 15), claim: 'bastardo del rey' },
      ];
  if (candidates.length < 2) candidates.push({ name: ambitious ? ambitious.name : 'un primo lejano', age: ambitious?.age ?? 40, claim: 'el consejero más ambicioso' });
  powers().successions[c.id] = { deceased, candidates };
  return true;
}

/** Quién reina mientras dura la crisis. */
export function successionPending(id: number) {
  return powers().successions[id];
}

/** Al resolver el suceso: corona al elegido (opción 0, 1 o el consejo, que elige al mayor). */
export function crown(c: Country, option: string, rand: () => number): string {
  const p = powers();
  const s = p.successions[c.id];
  if (!s || !c.ruler) return '';
  delete p.successions[c.id];
  const idx = option === 'segundo' ? 1 : option === 'primero' ? 0 : s.candidates[0].age >= s.candidates[1].age ? 0 : 1;
  const chosen = s.candidates[idx];
  const loser = s.candidates[1 - idx];
  const heir = c.ruler.heirs.find((h) => h.name === chosen.name);
  const title = c.ruler.ancestors?.at(-1)?.title ?? 'Rey';
  c.ruler.name = chosen.name;
  c.ruler.age = chosen.age;
  c.ruler.title = title;
  c.ruler.traits = heir?.traits ?? [];
  c.ruler.heirs = c.ruler.heirs.filter((h) => h !== heir);
  let line = `${chosen.name} (${chosen.claim}) es coronado en ${c.name}.`;
  if (loser && loser.age >= 16 && rand() < 0.45) {
    for (const pr of worldState().provinces.values()) if (pr.countryId === c.id) pr.happiness = Math.max(0, pr.happiness - 5);
    line += ` ${loser.name} no lo acepta y se marcha de la corte con sus partidarios: habrá quien le dé cobijo.`;
  }
  return line;
}

// --- Lo que ve cada uno ---

export function powersView(user: PublicUser): PowersView {
  const p = powers();
  const mine = kings().find((c) => c.ownerId === user.id);
  const t = p.threat;
  return {
    church: mine ? churchView(mine.id) : null,
    threat: t.active || t.defeated ? { active: t.active, arrived: year() >= t.arrival, name: t.name, leader: t.leader, side: t.side, countryId: t.countryId, defeated: t.defeated } : null,
    coalitions: p.coalitions,
    calls: user.role === 'admin' ? p.calls : p.calls.filter((x) => x.ally === mine?.id || x.caller === mine?.id),
    reputation: Object.fromEntries(kings().map((c) => [c.id, reputation(c.id)])),
    achievements: mine ? p.achievements[mine.id] ?? {} : {},
  };
}

/** Para el admin: las fes y la amenaza enteras. */
export function masterPowers() {
  const p = powers();
  return {
    church: { faiths: (ensureFaiths(), Object.values(p.church.faiths)), relations: p.church.relations, rows: kings().map((c) => ({ id: c.id, name: c.name, religion: c.religion, favor: Math.round(favor(c.id)), excommunicated: isExcommunicated(c.id), reputation: reputation(c.id) })) },
    threat: p.threat,
    presets: THREAT_PRESETS,
    coalitions: p.coalitions,
    calls: p.calls,
  };
}

export const ACHIEVEMENT_IDS = ACHIEVEMENTS.map((a) => a.id);
export { relation, treatiesBetween };

// --- Avisos privados por Discord (los manda el bot después de resolver el año) ---

export interface PowerAlert {
  countries: number[];
  title: string;
  text: string;
  type: 'alarma' | 'anio';
}
let alerts: PowerAlert[] = [];
export function pushAlerts(list: PowerAlert[]) {
  alerts.push(...list);
}
export function takeAlerts(): PowerAlert[] {
  const out = alerts;
  alerts = [];
  return out;
}

// --- Hazañas y traiciones del año (sección de la Gaceta; sin revelar motivos) ---

/** Se guardan en los datos del mundo (sobreviven a un reinicio a mitad de año). */
export function pushDeed(country: number, line: string) {
  const p = powers();
  (p.deeds ??= []).push({ country, line });
  save();
}
export function takeDeeds(): { line: string; country: number }[] {
  const p = powers();
  const out = p.deeds ?? [];
  p.deeds = [];
  return out;
}
