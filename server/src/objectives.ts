// Motivos secretos: cada rey tiene dos o tres razones dentro del mundo
// (reclamaciones, agravios, deudas, encargos de su fe, guerras santas, rutas, pactos
// antiguos, bodas prometidas) que le obligan a tratar con reyes concretos.
// No hay marcador: cumplirlos da recompensas de verdad y no cumplirlos a
// tiempo trae disgustos. Algunos chocan a propósito entre reinos.
import { z } from 'zod';
import { COUNCIL_ROLES, OBJECTIVE_KINDS, rewardText, type Country, type Objective, type ObjectiveKind, type ObjectiveReward, type ObjectivesView, type PublicUser } from '@risk/shared';
import { WorldError, worldState } from './world.js';
import { diplomacyState, relation } from './diplomacy.js';
import { courtOf } from './court.js';
import { addFavor, addReputation, authorityOf, grant, isExcommunicated, powers, pushDeed, tolerance } from './powers.js';
import { loreOf } from './lore.js';
import { provinceAdjacency } from './turns.js';
import { buildRealmContext, realmContextText } from './realmContext.js';
import { ollamaJson } from './ollamaProvider.js';
import type { BattleLog } from './gazette.js';

type News = { title: string; lines: string[]; countries: number[] };

const year = () => worldState().data.turn?.year ?? 0;
const kings = () => [...worldState().countries.values()].filter((c) => c.ownerId && !c.npc);
const cname = (id: number | null | undefined) => (id != null ? worldState().countries.get(id)?.name : undefined) ?? 'otro reino';
const pick = <T>(a: readonly T[], rand: () => number) => a[Math.floor(rand() * a.length)];

/** Qué motivo le sale al otro reino para que choquen (a veces). */
const COUNTER: Partial<Record<ObjectiveKind, ObjectiveKind>> = {
  conquer: 'ally',
  vengeance: 'vengeance',
  holyWar: 'holyWar',
  tribute: 'vengeance',
  excommunicate: 'excommunicate',
  trade: 'tribute',
  ally: 'conquer',
  marry: 'marry',
};

const REWARDS: Record<ObjectiveKind, ObjectiveReward> = {
  conquer: { happiness: 5, prestige: 15, title: 'el Restaurador' },
  vengeance: { prestige: 10, happiness: 5, title: 'el Vengador' },
  tribute: { gold: 300, prestige: 5 },
  excommunicate: { favor: 15, happiness: 4 },
  holyWar: { favor: 20, prestige: 10, title: 'el Defensor de la Fe' },
  trade: { gold: 200, happiness: 3 },
  ally: { reputation: 10, happiness: 4 },
  marry: { favor: 8, prestige: 10 },
  visit: { reputation: 8, prestige: 5 },
  coalitionThreat: { favor: 20, prestige: 20, title: 'el Escudo de los Reinos' },
};

const PENALTIES = [
  'El pueblo esperaba ver cumplida la promesa y se desanima (−5 de contento).',
  'La nobleza se inquieta: el consejo pierde lealtad.',
  'Aparece un pretendiente que discute vuestra legitimidad (−10 de prestigio).',
];

const RESOURCES = ['la sal', 'el hierro', 'la madera de sus bosques', 'el trigo', 'la lana', 'el vino', 'la plata', 'los caballos'];
const SEERS = ['la vidente Ismera', 'el ermitaño de los Cuervos', 'la Sibila del Lago', 'el profeta ciego Orlam', 'la anciana de las Piedras'];

/** Provincia del rival que reclamar: mejor una que toque con nuestra tierra. */
function claimProvince(c: Country, target: Country, rand: () => number): number | null {
  const st = worldState();
  const adj = provinceAdjacency();
  const theirs = [...st.provinces.values()].filter((p) => p.countryId === target.id && p.id !== target.capital);
  if (!theirs.length) return null;
  const border = theirs.filter((p) => [...(adj.get(p.id)?.keys() ?? [])].some((q) => st.provinces.get(q)?.countryId === c.id));
  return pick(border.length ? border : theirs, rand).id;
}

/** La historia del motivo, como la contaría el consejero (plantillas). */
function story(c: Country, kind: ObjectiveKind, target: Country | null, province: number | null, rand: () => number): string {
  const st = worldState();
  const ctx = buildRealmContext(c);
  const t = target?.name ?? '';
  const ancestor = c.ruler?.ancestors?.at(-1)?.name ?? `el abuelo de vuestra majestad`;
  const war = ctx.namedWars[0] ?? 'la última guerra';
  const prov = province ? st.provinces.get(province)?.name ?? 'aquella provincia' : 'aquella provincia';
  switch (kind) {
    case 'conquer':
      return `Majestad, ${prov} fue de la casa ${ctx.dynasty} hasta que ${t} se la quedó con malas artes. ${ancestor} juró recuperarla y los papeles del archivo nos dan la razón. Es un derecho dinástico: ninguna corte podrá llamarlo agresión.`;
    case 'vengeance':
      return `No olvidamos ${war}. ${t} humilló a nuestros padres y aún brinda por ello en sus banquetes. El pueblo pide que se salde la cuenta: una victoria en el campo de batalla contra ${t} o una provincia suya bastarían.`;
    case 'tribute':
      return `En el archivo del tesoro hay pagarés firmados por la casa de ${t}: ${(800 + Math.floor(rand() * 12) * 100).toLocaleString('es-ES')} ducados que nunca devolvieron. Que paguen tributo, por las buenas o por las malas.`;
    case 'excommunicate':
      return `Llega una carta lacrada desde ${authorityOf(c).seatName}: el ${authorityOf(c).title} ${authorityOf(c).leader} sospecha de la piedad de ${t} y nos pide pruebas. Si ${t} cae en desgracia ante nuestra fe y acaba en anatema, ${authorityOf(c).faith} sabrá a quién agradecérselo.`;
    case 'holyWar':
      return `El ${authorityOf(c).title} ${authorityOf(c).leader} ha hablado desde ${authorityOf(c).seatName}: los fieles de ${target ? authorityOf(target).faith : 'la otra fe'} que siguen a ${t} profanan nuestros santuarios de la frontera. Nos pide la espada: una victoria contra ${t} sería una obra santa.`;
    case 'trade':
      return `Nos falta ${pick(RESOURCES, rand)} y ${t} la tiene de sobra. Sin una ruta comercial con ellos, nuestros talleres se paran y los precios suben. Hay que firmarla, aunque haya que tragarse el orgullo.`;
    case 'ally':
      return `Hace cien años nuestra casa y la de ${t} firmaron el Pacto de ${pick(['las Dos Coronas', 'la Concordia', 'la Piedra Partida', 'los Tres Ríos'], rand)}. Se ha dejado morir, y los enemigos lo saben. Renovad la alianza con ${t} y mantenedla unos años: el reino dormirá tranquilo.`;
    case 'marry':
      return `${ancestor} prometió a la casa de ${t} un matrimonio entre nuestras familias, y una promesa real no se rompe. Casad a un heredero nuestro con uno suyo, o ellos lo tomarán como una ofensa.`;
    case 'visit':
      return `Cuando nuestra casa pasó apuros, la corte de ${t} nos dio cobijo. Es una deuda de honor: el rey debe ir en persona a su capital a dar las gracias.`;
    case 'coalitionThreat':
      return `Una vieja profecía de ${pick(SEERS, rand)} dice que vendrán del ${powers().threat.side} hombres sin fe, y que solo el rey que una a los demás reinos bajo su estandarte los detendrá. El pueblo cree que sois vos.`;
  }
}

function goalText(kind: ObjectiveKind, target: Country | null, province: number | null): string {
  const st = worldState();
  switch (kind) {
    case 'conquer': return `Que ${province ? st.provinces.get(province)?.name : 'la provincia reclamada'} (hoy de ${target?.name}) sea vuestra.`;
    case 'vengeance': return `Vencer a ${target?.name} en una batalla o arrebatarle una provincia.`;
    case 'tribute': return `Que ${target?.name} os pague tributo (pacto de tributo).`;
    case 'excommunicate': return `Que vuestra fe declare anatema a ${target?.name}.`;
    case 'holyWar': return `Vencer a ${target?.name} en una batalla o arrebatarle una provincia.`;
    case 'trade': return `Firmar una ruta comercial con ${target?.name}.`;
    case 'ally': return `Alianza militar o pacto defensivo con ${target?.name} durante 2 años.`;
    case 'marry': return `Una boda real con la casa de ${target?.name}.`;
    case 'visit': return `Que el rey viaje a la capital de ${target?.name}.`;
    case 'coalitionThreat': return `Encabezar una coalición de al menos dos reinos contra ${powers().threat.name}.`;
  }
}

function newMotive(c: Country, kind: ObjectiveKind, target: Country | null, rand: () => number): Objective | null {
  const p = powers();
  const province = kind === 'conquer' && target ? claimProvince(c, target, rand) : null;
  if (kind === 'conquer' && !province) return null;
  const y = year();
  return {
    id: p.nextId++,
    country: c.id,
    kind,
    target: target?.id ?? null,
    ...(province ? { province } : {}),
    ...(kind === 'ally' ? { years: 2, progress: 0 } : {}),
    text: story(c, kind, target, province, rand),
    goal: goalText(kind, target, province),
    reward: { ...REWARDS[kind] },
    penalty: pick(PENALTIES, rand),
    since: y,
    deadline: y + OBJECTIVE_KINDS[kind].years,
    knownBy: [],
  };
}

const active = (id: number) => powers().objectives.filter((o) => o.country === id && !o.done && !o.failed);

/** Elige motivo y reino: los de rivalidad contra rivales, los de cooperación con amigos (si los hay). */
function rollMotive(c: Country, rand: () => number): Objective | null {
  const p = powers();
  const others = kings().filter((o) => o.id !== c.id);
  const kinds = (Object.keys(OBJECTIVE_KINDS) as ObjectiveKind[]).filter((k) => k !== 'coalitionThreat' || (p.threat.active && !p.threat.defeated));
  const mine = active(c.id);
  const lore = loreOf(c);
  for (let tries = 0; tries < 20; tries++) {
    const kind = pick(kinds, rand);
    if (mine.some((o) => o.kind === kind)) continue;
    if (kind === 'coalitionThreat') return newMotive(c, kind, null, rand);
    const coop = OBJECTIVE_KINDS[kind].coop;
    const pref = others.filter((o) => (coop ? lore.friends.includes(o.id) || relation(c.id, o.id) > 10 : lore.rivals.includes(o.id) || relation(c.id, o.id) < -10));
    const pool = (pref.length && rand() < 0.7 ? pref : others).filter((o) => !mine.some((m) => m.target === o.id));
    if (!pool.length) continue;
    const target = pick(pool, rand);
    if (kind === 'marry' && !(c.ruler?.heirs.length && target.ruler?.heirs.length) && rand() < 0.7) continue;
    if (kind === 'excommunicate' && (isExcommunicated(target.id) || target.religion !== c.religion)) continue;
    if (kind === 'holyWar' && (target.religion === c.religion || tolerance(c.religion, target.religion) > -30)) continue;
    const m = newMotive(c, kind, target, rand);
    if (m) return m;
  }
  return null;
}

/** Cada rey con menos de 2 motivos abiertos recibe los que le falten (3 la primera vez). */
export function assignMotives(rand: () => number = Math.random): Objective[] {
  const p = powers();
  const added: Objective[] = [];
  for (const c of kings()) {
    const first = !p.objectives.some((o) => o.country === c.id);
    const want = first ? 2 + (rand() < 0.5 ? 1 : 0) : 2;
    while (active(c.id).length < want) {
      const m = rollMotive(c, rand);
      if (!m) break;
      p.objectives.push(m);
      added.push(m);
      // A veces el otro reino recibe un motivo que choca con este.
      const other = m.target !== null ? worldState().countries.get(m.target) : undefined;
      const counter = COUNTER[m.kind];
      if (other?.ownerId && counter && rand() < 0.4 && active(other.id).length < 3 && !active(other.id).some((o) => o.target === c.id)) {
        const k = newMotive(other, counter, c, rand);
        if (k) {
          p.objectives.push(k);
          added.push(k);
        }
      }
    }
  }
  worldState().save();
  for (const m of added) void aiRewrite(m);
  return added;
}

/** Con la IA encendida, el consejero cuenta el motivo con sus palabras (en segundo plano). */
async function aiRewrite(m: Objective) {
  const st = worldState();
  const c = st.countries.get(m.country);
  if (!c) return;
  const chancellor = courtOf(c).council.find((x) => x.role === 'chancellor');
  try {
    const out = await ollamaJson(
      z.object({ text: z.string() }),
      'Eres el canciller de un reino barroco inventado (siglo XVII) en un juego de rol. Hablas al rey en primera persona, con tratamiento de majestad, en español, en 2-4 frases (máximo 70 palabras). Explicas un motivo secreto del reino: de dónde viene (historia, agravio, deuda, profecía, pacto, promesa) y por qué es un derecho o una necesidad. Sin cifras de juego. Responde solo con el JSON.',
      `CONTEXTO DEL REINO:\n${realmContextText(buildRealmContext(c))}\n\nCANCILLER: ${chancellor?.name ?? 'el canciller'}\n\nMOTIVO: ${OBJECTIVE_KINDS[m.kind].name}. Objetivo: ${m.goal}\nBorrador: ${m.text}\n\nEscribe el motivo con tus palabras, citando nombres del contexto si encajan.`,
      c.id,
    );
    const text = out.text.trim().replace(/\s+/g, ' ').slice(0, 600);
    if (text.length > 40) {
      m.text = text;
      st.save();
    }
  } catch {
    /* sin IA: se queda la plantilla */
  }
}

/** Cumplido, mantenido, fallido o sin sentido: se mira al acabar el año. */
function isMet(o: Objective, battles: BattleLog[], conquests: { province: number; from: number | null; to: number }[]): boolean {
  const st = worldState();
  const d = diplomacyState();
  const c = st.countries.get(o.country);
  if (!c) return false;
  const pact = (kind: string, a: number, b: number) => d.treaties.some((t) => t.kind === kind && ((t.a === a && t.b === b) || (t.a === b && t.b === a)));
  switch (o.kind) {
    case 'conquer':
      return o.province != null && st.provinces.get(o.province)?.countryId === c.id;
    case 'vengeance':
    case 'holyWar':
      return battles.some((b) => (b.attackerWins ? b.attacker === c.id && b.defender === o.target : b.defender === c.id && b.attacker === o.target)) || conquests.some((q) => q.to === c.id && q.from === o.target);
    case 'tribute':
      return d.treaties.some((t) => t.kind === 'tribute' && t.a === o.target && t.b === c.id);
    case 'excommunicate':
      return o.target !== null && isExcommunicated(o.target);
    case 'trade':
      return o.target !== null && pact('trade', c.id, o.target);
    case 'ally':
      if (o.target !== null && (pact('alliance', c.id, o.target) || pact('defensive', c.id, o.target))) o.progress = (o.progress ?? 0) + 1;
      else o.progress = 0;
      return (o.progress ?? 0) >= (o.years ?? 2);
    case 'marry':
      return o.target !== null && d.treaties.some((t) => t.kind === 'marriage' && t.since >= o.since && ((t.a === c.id && t.b === o.target) || (t.b === c.id && t.a === o.target)));
    case 'visit': {
      const cap = o.target !== null ? st.countries.get(o.target)?.capital : null;
      return cap != null && c.ruler?.king?.location === cap;
    }
    case 'coalitionThreat':
      return powers().coalitions.some((x) => x.against === 'threat' && x.leader === c.id && x.members.length >= 2);
  }
}

function applyReward(c: Country, o: Objective) {
  const st = worldState();
  const r = o.reward;
  const own = [...st.provinces.values()].filter((p) => p.countryId === c.id);
  if (r.happiness) for (const p of own) p.happiness = Math.min(100, p.happiness + r.happiness);
  if (r.prestige) courtOf(c).prestige += r.prestige;
  if (r.favor) addFavor(c.id, r.favor);
  if (r.gold) c.treasury += r.gold;
  if (r.reputation) addReputation(c.id, r.reputation);
  if (r.title) courtOf(c).nickname = r.title;
  // Provincia reclamada: el pueblo la acepta como legítima.
  if (o.province != null) {
    const p = st.provinces.get(o.province);
    if (p && p.countryId === c.id) p.happiness = Math.min(100, p.happiness + 20);
  }
  grant(c.id, 'objective');
}

function applyPenalty(c: Country, o: Objective) {
  const st = worldState();
  if (o.penalty.includes('contento')) {
    for (const p of st.provinces.values()) if (p.countryId === c.id) p.happiness = Math.max(0, p.happiness - 5);
  } else if (o.penalty.includes('nobleza')) {
    for (const x of courtOf(c).council) x.loyalty = Math.max(0, x.loyalty - 10);
  } else courtOf(c).prestige -= 10;
}

/** Al acabar el año: cumplidos (recompensa y motivo nuevo) y caducados (castigo). Avisos privados. */
export function checkMotives(battles: BattleLog[], conquests: { province: number; from: number | null; to: number }[]): { country: number; title: string; text: string }[] {
  const st = worldState();
  const p = powers();
  const y = year();
  const notes: { country: number; title: string; text: string }[] = [];
  for (const o of p.objectives.filter((x) => !x.done && !x.failed)) {
    const c = st.countries.get(o.country);
    // Si el otro reino ya no tiene rey, el motivo pierde sentido: se cierra sin castigo.
    if (!c?.ownerId || (o.target !== null && !st.countries.get(o.target)?.ownerId && o.kind !== 'conquer')) {
      o.failed = true;
      o.closedYear = y;
      continue;
    }
    if (isMet(o, battles, conquests)) {
      o.done = true;
      o.closedYear = y;
      applyReward(c, o);
      pushDeed(c.id, `🎯 ${c.ruler ? `${c.ruler.title} ${c.ruler.name}` : c.name} ve cumplido un viejo propósito de su casa. En ${c.name} se celebra; en otras cortes se preguntan cuál era.`);
      notes.push({ country: c.id, title: `🎯 Motivo cumplido: ${OBJECTIVE_KINDS[o.kind].name}`, text: `${o.goal}\nRecompensa: ${rewardText(o.reward)}.` });
    } else if (y >= o.deadline) {
      o.failed = true;
      o.closedYear = y;
      applyPenalty(c, o);
      pushDeed(c.id, `⌛ La corte de ${c.name} no logra lo que su casa se había propuesto. Los nobles murmuran.`);
      notes.push({ country: c.id, title: `⌛ Motivo incumplido: ${OBJECTIVE_KINDS[o.kind].name}`, text: `${o.goal}\n${o.penalty}` });
    }
  }
  assignMotives();
  return notes;
}

/** Un espía descubre uno de los motivos de otro reino. Devuelve el texto o null. */
export function discoverMotive(spy: number, target: number): string | null {
  const list = active(target).filter((o) => !(o.knownBy ?? []).includes(spy));
  if (!list.length) return null;
  const o = list[Math.floor(Math.random() * list.length)];
  (o.knownBy ??= []).push(spy);
  worldState().save();
  return `${OBJECTIVE_KINDS[o.kind].name}: ${o.goal}`;
}

/** Lo que ve un rey: sus motivos y los que han descubierto sus espías. */
export function objectivesView(user: PublicUser): ObjectivesView {
  const mine = kings().find((c) => c.ownerId === user.id);
  if (!mine) return { mine: [], discovered: [] };
  const p = powers();
  return {
    mine: p.objectives.filter((o) => o.country === mine.id).sort((a, b) => Number(!!a.done || !!a.failed) - Number(!!b.done || !!b.failed) || b.since - a.since),
    discovered: p.objectives.filter((o) => o.country !== mine.id && !o.done && !o.failed && (o.knownBy ?? []).includes(mine.id)).map((o) => ({ ...o, countryName: cname(o.country) })),
  };
}

/** Pistas para el consejero: el motivo abierto más urgente del reino. */
export function motiveHints(countryId: number): Objective[] {
  return active(countryId).sort((a, b) => a.deadline - b.deadline);
}

/** Admin: todos los motivos. */
export function allMotives(): Objective[] {
  return powers().objectives;
}

/** Admin: editar el texto, el objetivo o el plazo, borrar, o dar uno nuevo a un reino. */
export function masterMotive(p: { op?: unknown; id?: unknown; country?: unknown; text?: unknown; goal?: unknown; deadline?: unknown }) {
  const pw = powers();
  if (p.op === 'new') {
    const c = typeof p.country === 'number' ? worldState().countries.get(p.country) : undefined;
    if (!c?.ownerId) throw new WorldError('Elige un reino con rey.');
    const m = rollMotive(c, Math.random);
    if (!m) throw new WorldError('No se ha podido sacar un motivo nuevo para ese reino.');
    pw.objectives.push(m);
    void aiRewrite(m);
  } else {
    const o = pw.objectives.find((x) => x.id === p.id);
    if (!o) throw new WorldError('Ese motivo no existe.');
    if (p.op === 'delete') pw.objectives = pw.objectives.filter((x) => x !== o);
    else {
      if (typeof p.text === 'string' && p.text.trim()) o.text = p.text.trim().slice(0, 1200);
      if (typeof p.goal === 'string' && p.goal.trim()) o.goal = p.goal.trim().slice(0, 300);
      if (typeof p.deadline === 'number' && Number.isInteger(p.deadline)) o.deadline = p.deadline;
    }
  }
  worldState().save();
}

export const MOTIVE_ROLES = COUNCIL_ROLES;
