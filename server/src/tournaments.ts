// Torneos de justas. Un rey los convoca desde Diplomacia (paga 250 de oro:
// 200 de bolsa para el ganador y 50 de lizas y tribunas), invita a otros
// reinos y cada uno manda a su campeón: un general de sus ejércitos o uno
// inventado; el anfitrión puede justar en persona. Al pasar el año se justa
// por rondas (destreza + suerte), con crónica en la Gaceta (IA o plantilla),
// la escena del torneo con los banderines de los invitados en el mapa,
// premios (bolsa, prestigio, relación) y riesgo de heridas o muerte.
import { z } from 'zod';
import {
  GENERAL_JOUST,
  GENERAL_TRAITS,
  JOUST_DEATH,
  JOUST_INJURY,
  TOURNAMENT_COST,
  TOURNAMENT_MAX_GUESTS,
  TOURNAMENT_PRESTIGE,
  TOURNAMENT_PURSE,
  roundName,
  type JoustChampion,
  type ChampionChoice,
  type ChampionOption,
  type Country,
  type Joust,
  type MapMark,
  type PublicUser,
  type Tournament,
} from '@risk/shared';
import { db } from './db.js';
import { WorldError, worldState } from './world.js';
import { masterRelation } from './diplomacy.js';
import { courtOf } from './court.js';
import { deed, pushDeed } from './powers.js';
import { newGeneral } from './turns.js';
import { ollamaJson } from './ollamaProvider.js';
import { record } from './activity.js';

db.exec(`CREATE TABLE IF NOT EXISTS tournaments (id INTEGER PRIMARY KEY, data TEXT NOT NULL)`);

type News = { title: string; lines: string[]; countries: number[] };
type Data = ReturnType<typeof worldState>['data'] & { marks?: MapMark[]; nextMarkId?: number };

const year = () => worldState().data.turn?.year ?? 0;
const cname = (id: number) => worldState().countries.get(id)?.name ?? '¿?';

function all(): Tournament[] {
  return (db.prepare('SELECT data FROM tournaments ORDER BY id DESC').all() as { data: string }[]).map((r) => JSON.parse(r.data) as Tournament);
}
function get(id: unknown): Tournament {
  const row = typeof id === 'number' ? (db.prepare('SELECT data FROM tournaments WHERE id = ?').get(id) as { data: string } | undefined) : undefined;
  if (!row) throw new WorldError('Ese torneo no existe.');
  return JSON.parse(row.data) as Tournament;
}
function put(t: Tournament) {
  db.prepare('INSERT OR REPLACE INTO tournaments (id, data) VALUES (?, ?)').run(t.id, JSON.stringify(t));
}
function myCountry(userId: string): Country {
  const c = [...worldState().countries.values()].find((x) => x.ownerId === userId && !x.npc);
  if (!c) throw new WorldError('No tienes reino.');
  return c;
}
/** Reinos sin jugador: contestan solos al recibir la invitación. */
const isBot = (c: Country) => !c.ownerId || !!c.npc;

/** Los torneos que ve un rey: en los que está y los ya celebrados; el admin, todos. */
export function tournamentsFor(user: PublicUser): Tournament[] {
  if (user.role === 'admin') return all();
  const me = [...worldState().countries.values()].find((c) => c.ownerId === user.id)?.id;
  return all().filter((t) => t.status === 'celebrado' || (me !== undefined && [t.host, ...t.invited, ...t.accepted, ...t.declined].includes(me)));
}

/** Jugadores a los que avisar en vivo. */
export function tournamentOwners(t: Tournament): string[] {
  return [t.host, ...t.invited, ...t.accepted].map((id) => worldState().countries.get(id)?.ownerId).filter((x): x is string => !!x);
}

// --- campeones ---

const KNIGHT_FIRST = ['Bernal', 'Gastón', 'Ferrán', 'Godofredo', 'Tristán', 'Lanzarote', 'Gualterio', 'Ordoño', 'Rui', 'Arnau', 'Brianda', 'Mencía', 'Olalla', 'Sigerico', 'Hugo', 'Galván'];
const KNIGHT_LAST = ['de Valdecruz', 'Montoro', 'de la Peña', 'Albornoz', 'de Lerma', 'Quiñones', 'de Sotomayor', 'Barrientos', 'de Aguilar', 'Zapata', 'de Moncada', 'Villena'];
const KNIGHT_EPITHET = ['el Caballero del Cisne', 'la Lanza de Hierro', 'el Caballero Negro', 'el de la Celada Dorada', 'el Halcón', 'el Invicto de las Lizas', 'el Caballero de la Rosa', 'el Jabalí', 'el Caballero Pobre', 'el Sin Miedo'];

const traitName = (id: string) => GENERAL_TRAITS.find((t) => t.id === id)?.name ?? id;
const clampSkill = (n: number) => Math.max(1, Math.min(10, Math.round(n)));

function kingSkill(c: Country): number {
  const r = c.ruler;
  if (!r) return 4;
  return clampSkill(5 + (r.traits.includes('guerrero') ? 3 : 0) + (r.traits.includes('carismatico') ? 1 : 0) - Math.max(0, Math.floor((r.age - 40) / 6)));
}

/** Lo que puede elegir un reino como campeón (el rey solo si es el anfitrión). */
export function championOptions(userId: string): ChampionOption[] {
  const c = myCountry(userId);
  const out: ChampionOption[] = [];
  if (c.ruler) out.push({ choice: { king: true }, label: `${c.ruler.title} ${c.ruler.name} en persona (solo si sois el anfitrión)`, skill: kingSkill(c) });
  for (const a of worldState().data.armies ?? []) {
    if (a.countryId !== c.id) continue;
    out.push({ choice: { army: a.id }, label: `${a.general.name} (${traitName(a.general.trait)}) · ${a.name}`, skill: GENERAL_JOUST[a.general.trait] ?? 5 });
  }
  out.push({ choice: { generated: true }, label: 'Un caballero de la corte (se elige al azar)', skill: 5 });
  return out;
}

function makeChampion(c: Country, choice: unknown, isHost: boolean, rand: () => number): JoustChampion {
  const ch = (choice ?? { generated: true }) as Partial<ChampionChoice & { army: number; king: boolean; generated: boolean }>;
  if (ch.king) {
    if (!isHost) throw new WorldError('Solo el rey anfitrión puede justar en persona.');
    if (!c.ruler) throw new WorldError('Vuestro reino no tiene rey.');
    return { country: c.id, name: `${c.ruler.title} ${c.ruler.name}`, kind: 'rey', trait: c.ruler.traits.includes('guerrero') ? 'Guerrero' : 'Rey', skill: kingSkill(c) };
  }
  if (typeof ch.army === 'number') {
    const a = (worldState().data.armies ?? []).find((x) => x.id === ch.army && x.countryId === c.id);
    if (!a) throw new WorldError('Ese ejército no es vuestro.');
    return { country: c.id, name: a.general.name, kind: 'general', trait: traitName(a.general.trait), skill: GENERAL_JOUST[a.general.trait] ?? 5, army: a.id };
  }
  const pick = <T>(l: readonly T[]) => l[Math.floor(rand() * l.length)];
  return { country: c.id, name: `${pick(KNIGHT_FIRST)} ${pick(KNIGHT_LAST)}`, kind: 'campeon', trait: pick(KNIGHT_EPITHET), skill: clampSkill(4 + Math.floor(rand() * 4)) };
}

// --- la escena del mapa ---

function placeMark(t: Tournament) {
  const st = worldState();
  const d = st.data as Data;
  const host = st.countries.get(t.host);
  const province = host?.capital ?? [...st.provinces.values()].find((p) => p.countryId === t.host)?.id;
  if (province == null) return;
  d.marks ??= [];
  d.nextMarkId ??= 1;
  d.marks.push({ id: d.nextMarkId++, country: t.host, province, scene: 'torneo', intensity: 3, fromYear: t.year, untilYear: t.year + 1, label: t.title, guests: [...t.accepted] });
  (t as Tournament & { markId?: number }).markId = d.nextMarkId - 1;
  st.save();
}
function updateMark(t: Tournament, label?: string, remove = false) {
  const st = worldState();
  const d = st.data as Data;
  const id = (t as Tournament & { markId?: number }).markId;
  if (id === undefined || !d.marks) return;
  if (remove) d.marks = d.marks.filter((m) => m.id !== id);
  else {
    const m = d.marks.find((x) => x.id === id);
    if (m) {
      m.guests = [...t.accepted];
      if (label) m.label = label.slice(0, 120);
    }
  }
  st.save();
}

// --- convocar, contestar, cancelar ---

export function createTournament(userId: string, title: unknown, invite: unknown, champion: unknown): Tournament {
  const st = worldState();
  const c = myCountry(userId);
  const y = year();
  if (all().some((t) => t.host === c.id && t.year === y && t.status !== 'cancelado')) throw new WorldError('Ya habéis convocado un torneo este año.');
  const ids = Array.isArray(invite) ? [...new Set(invite.filter((x): x is number => typeof x === 'number' && x !== c.id && st.countries.has(x)))] : [];
  if (!ids.length) throw new WorldError('Invita al menos a un reino.');
  if (ids.length > TOURNAMENT_MAX_GUESTS) throw new WorldError(`Como mucho ${TOURNAMENT_MAX_GUESTS} reinos invitados.`);
  if (c.treasury < TOURNAMENT_COST) throw new WorldError(`Un torneo cuesta ${TOURNAMENT_COST} de oro (${TOURNAMENT_PURSE} de bolsa para el ganador) y tenéis ${c.treasury}.`);
  const city = c.capital != null ? st.provinces.get(c.capital)?.city || st.provinces.get(c.capital)?.name : undefined;
  const t0 = typeof title === 'string' ? title.trim().slice(0, 80) : '';
  const id = ((db.prepare('SELECT MAX(id) AS m FROM tournaments').get() as { m: number | null }).m ?? 0) + 1;
  const t: Tournament = {
    id,
    year: y,
    host: c.id,
    title: t0.length >= 3 ? t0 : `Torneo de ${city ?? c.name}`,
    invited: ids,
    accepted: [],
    declined: [],
    champions: [makeChampion(c, champion, true, Math.random)],
    status: 'convocado',
    jousts: [],
    winner: null,
    chronicle: '',
    created: Date.now(),
  };
  c.treasury -= TOURNAMENT_COST;
  // Los reinos sin jugador contestan solos: casi siempre acuden con un caballero.
  for (const g of ids.map((x) => st.countries.get(x)!).filter(isBot)) {
    t.invited = t.invited.filter((x) => x !== g.id);
    if (Math.random() < 0.75) {
      t.accepted.push(g.id);
      t.champions.push(makeChampion(g, { generated: true }, false, Math.random));
    } else t.declined.push(g.id);
  }
  placeMark(t);
  put(t);
  st.save();
  record(c.id, 'diplomacia', `convoca «${t.title}» (${TOURNAMENT_COST} de oro) e invita a ${ids.map(cname).join(', ')}; su campeón: ${t.champions[0].name}`);
  return t;
}

export function answerTournament(userId: string, id: unknown, accept: unknown, champion: unknown): Tournament {
  const c = myCountry(userId);
  const t = get(id);
  if (t.status !== 'convocado') throw new WorldError('Ese torneo ya no admite campeones.');
  if (!t.invited.includes(c.id)) throw new WorldError('No tenéis invitación a ese torneo (o ya contestasteis).');
  t.invited = t.invited.filter((x) => x !== c.id);
  if (accept) {
    const ch = makeChampion(c, champion, false, Math.random);
    t.accepted.push(c.id);
    t.champions.push(ch);
    record(c.id, 'diplomacia', `acude a «${t.title}» de ${cname(t.host)}; su campeón: ${ch.name} (${ch.trait})`);
  } else {
    t.declined.push(c.id);
    record(c.id, 'diplomacia', `rechaza la invitación a «${t.title}» de ${cname(t.host)}`);
  }
  put(t);
  updateMark(t);
  return t;
}

export function cancelTournament(userId: string, id: unknown) {
  const c = myCountry(userId);
  const t = get(id);
  if (t.host !== c.id) throw new WorldError('Solo el anfitrión puede suspender el torneo.');
  if (t.status !== 'convocado') throw new WorldError('Ese torneo ya no se puede suspender.');
  t.status = 'cancelado';
  c.treasury += TOURNAMENT_PURSE;
  put(t);
  updateMark(t, undefined, true);
  worldState().save();
  record(c.id, 'diplomacia', `suspende «${t.title}» (recupera los ${TOURNAMENT_PURSE} de oro de la bolsa)`);
}

// --- la justa ---

const PASS_HIT = ['rompe la lanza en el escudo de', 'golpea de lleno el yelmo de', 'desarzona a', 'hace tambalearse en la silla a', 'acierta en el peto de'];

function joust(a: JoustChampion, b: JoustChampion, round: number, rand: () => number): Joust {
  let pa = 0, pb = 0;
  const passes: string[] = [];
  for (let k = 0; k < 3 && pa < 2 && pb < 2; k++) {
    const sa = a.skill + rand() * 6, sb = b.skill + rand() * 6;
    if (Math.abs(sa - sb) < 0.6) {
      passes.push('las lanzas se cruzan sin tocarse');
      continue;
    }
    const [w, l] = sa > sb ? [a, b] : [b, a];
    sa > sb ? pa++ : pb++;
    passes.push(`${w.name} ${PASS_HIT[Math.floor(rand() * PASS_HIT.length)]} ${l.name}`);
  }
  if (pa === pb) (a.skill + rand() >= b.skill + rand() ? pa++ : pb++);
  const [w, l] = pa > pb ? [a, b] : [b, a];
  const out: Joust = { round, a: a.country, b: b.country, winner: w.country, text: `${passes.join('; ')}. Gana ${w.name}.` };
  const r = rand();
  if (r < JOUST_DEATH + JOUST_INJURY) {
    // El rey no muere en la liza: como mucho, herido.
    const dead = r < JOUST_DEATH && l.kind !== 'rey';
    out.hurt = { country: l.country, dead };
    out.text += dead ? ` ${l.name} cae del caballo y no se levanta: muere en la liza.` : ` ${l.name} sale de la liza herido.`;
  }
  return out;
}

/** Justa el torneo (al pasar el año o cuando el Máster lo manda). Devuelve la noticia para la Gaceta. */
function run(t: Tournament, rand: () => number): News {
  const st = worldState();
  // Quien no contestó, no viene.
  t.declined.push(...t.invited);
  t.invited = [];
  const host = st.countries.get(t.host);
  if (t.champions.length < 2 || !host) {
    t.status = 'cancelado';
    if (host) host.treasury += TOURNAMENT_PURSE;
    put(t);
    updateMark(t, undefined, true);
    record(t.host, 'resultado', `«${t.title}» se suspende: no acudió nadie (recupera ${TOURNAMENT_PURSE} de oro)`);
    return { title: `🏇 ${t.title}: las lizas vacías`, lines: [`Nadie acudió al torneo de ${host?.name ?? 'su anfitrión'}. Las tribunas se desmontan y la bolsa vuelve al tesoro.`], countries: [t.host] };
  }
  // Rondas: se emparejan al azar; si son impares, uno pasa sin justar.
  let alive = [...t.champions].sort(() => rand() - 0.5);
  let round = 1;
  while (alive.length > 1) {
    const next: JoustChampion[] = [];
    if (alive.length % 2) next.push(alive.pop()!);
    for (let k = 0; k < alive.length; k += 2) {
      const j = joust(alive[k], alive[k + 1], round, rand);
      t.jousts.push(j);
      next.push(j.winner === alive[k].country ? alive[k] : alive[k + 1]);
    }
    alive = next;
    round++;
  }
  const champ = alive[0];
  t.winner = champ.country;
  t.status = 'celebrado';
  // Premios.
  const w = st.countries.get(champ.country)!;
  w.treasury += TOURNAMENT_PURSE;
  courtOf(w).prestige += TOURNAMENT_PRESTIGE;
  deed(w, 'tournaments');
  courtOf(host).prestige += 10;
  const people = [t.host, ...t.accepted];
  for (let i = 0; i < people.length; i++) for (let k = i + 1; k < people.length; k++) masterRelation(people[i], people[k], 5);
  if (w.id !== t.host) masterRelation(w.id, t.host, 10);
  pushDeed(w.id, `${champ.name}, campeón de ${w.name}, gana «${t.title}» y se lleva ${TOURNAMENT_PURSE} de oro.`);
  // Heridas y muertes.
  const hurtLines: string[] = [];
  for (const j of t.jousts.filter((x) => x.hurt)) {
    const ch = t.champions.find((c) => c.country === j.hurt!.country)!;
    const army = ch.army !== undefined ? st.data.armies?.find((a) => a.id === ch.army) : undefined;
    if (j.hurt!.dead) {
      if (army) {
        const g = newGeneral(rand);
        army.general = { name: g.name, trait: g.trait };
        hurtLines.push(`Muere ${ch.name}, general de ${cname(ch.country)}: ${army.name} queda al mando de ${g.name}.`);
      } else hurtLines.push(`Muere ${ch.name}, campeón de ${cname(ch.country)}.`);
      pushDeed(ch.country, `${ch.name}, de ${cname(ch.country)}, muere en las lizas de «${t.title}».`);
    } else {
      if (army) army.morale = Math.max(5, army.morale - 10);
      hurtLines.push(`${ch.name} (${cname(ch.country)}) queda herido${army ? `: ${army.name} pierde moral mientras se recupera` : ''}.`);
    }
  }
  t.chronicle = templateChronicle(t);
  t.chronicleBy = 'plantilla';
  put(t);
  updateMark(t, `${t.title} · ganó ${champ.name} (${w.name})`);
  st.save();
  record(t.host, 'resultado', `«${t.title}»: gana ${champ.name} (${w.name}); ${t.jousts.length} lances${hurtLines.length ? `; ${hurtLines.join(' ')}` : ''}`);
  return { title: `🏇 ${t.title}`, lines: [t.chronicle, ...resultLines(t), ...hurtLines], countries: people };
}

function resultLines(t: Tournament): string[] {
  const rounds = Math.max(...t.jousts.map((j) => j.round), 1);
  const name = (id: number) => t.champions.find((c) => c.country === id)?.name ?? cname(id);
  const out: string[] = [];
  for (let r = 1; r <= rounds; r++) {
    const js = t.jousts.filter((j) => j.round === r);
    if (js.length) out.push(`${roundName(r, rounds)}: ${js.map((j) => `${name(j.winner)} vence a ${name(j.winner === j.a ? j.b : j.a)}`).join(' · ')}.`);
  }
  const w = t.winner !== null ? t.champions.find((c) => c.country === t.winner) : undefined;
  if (w) out.push(`Premio: ${TOURNAMENT_PURSE} de oro y +${TOURNAMENT_PRESTIGE} de prestigio para ${cname(w.country)}; +10 de relación con ${cname(t.host)}.`);
  return out;
}

function templateChronicle(t: Tournament): string {
  const st = worldState();
  const host = st.countries.get(t.host);
  const city = host?.capital != null ? st.provinces.get(host.capital)?.city || st.provinces.get(host.capital)?.name : null;
  const w = t.champions.find((c) => c.country === t.winner)!;
  const final = t.jousts[t.jousts.length - 1];
  const loser = t.champions.find((c) => c.country === (final.winner === final.a ? final.b : final.a));
  const guests = t.champions.filter((c) => c.country !== t.host).map((c) => `${c.name} por ${cname(c.country)}`);
  const kingJousts = t.champions.find((c) => c.kind === 'rey');
  return `En las lizas de ${city ?? host?.name ?? 'la corte'}, bajo los toldos de ${host?.name ?? 'su anfitrión'}, se dieron cita los campeones de los reinos: ${guests.join(', ')}.${kingJousts ? ` ${kingJousts.name} bajó en persona a la liza, para asombro de la corte.` : ''} Hubo ${t.jousts.length} lances, lanzas rotas y algún caballo desbocado. En la final, ${w.name} (${w.trait}) se impuso a ${loser?.name ?? 'su rival'}: el pueblo lo sacó a hombros y las damas le lanzaron flores.`;
}

/** Al pasar el año: se justan los torneos convocados ese año. */
export function resolveTournaments(rand: () => number, y: number): News[] {
  return all().filter((t) => t.status === 'convocado' && t.year <= y).map((t) => run(t, rand));
}

/** El Máster manda celebrar un torneo ya (sale en la Gaceta del año). */
export function masterRun(id: unknown): News {
  const t = get(id);
  if (t.status !== 'convocado') throw new WorldError('Ese torneo ya se celebró o se suspendió.');
  const n = run(t, Math.random);
  const d = worldState().data as Data & { news?: News[] };
  d.news ??= [];
  d.news.push(n);
  worldState().save();
  void enrichChronicles();
  return n;
}

/**
 * Después de cerrar el año: la IA (si está encendida) reescribe la crónica de
 * los torneos con plantilla y se cambia también en la Gaceta ya guardada.
 */
export async function enrichChronicles() {
  for (const t of all().filter((x) => x.status === 'celebrado' && x.chronicleBy === 'plantilla')) {
    try {
      const lines = t.jousts.map((j) => {
        const a = t.champions.find((c) => c.country === j.a)!, b = t.champions.find((c) => c.country === j.b)!;
        return `- ${roundName(j.round, Math.max(...t.jousts.map((x) => x.round)))}: ${a.name} (${a.trait}, de ${cname(a.country)}) contra ${b.name} (${b.trait}, de ${cname(b.country)}). ${j.text}`;
      });
      const out = await ollamaJson(
        z.object({ chronicle: z.string() }),
        'Eres el cronista de la Gaceta de un juego de rol barroco inventado (siglo XVII). Escribe en español la crónica de un torneo de justas: 120 a 220 palabras, tono de gaceta de la época, con colores, ruido, el público y los lances más vistosos. Respeta exactamente quién gana cada lance, quién queda herido y quién muere; no inventes otros resultados. El mundo es inventado: no uses nombres del mundo real. Responde solo con el JSON.',
        `TORNEO: ${t.title}\nANFITRIÓN: ${cname(t.host)}\nCAMPEONES:\n${t.champions.map((c) => `- ${c.name} (${c.trait}) por ${cname(c.country)}${c.kind === 'rey' ? ', el rey en persona' : ''}`).join('\n')}\nLANCES:\n${lines.join('\n')}\nGANADOR: ${t.champions.find((c) => c.country === t.winner)?.name} (${cname(t.winner ?? 0)})`,
        t.host,
        120_000,
      );
      const text = out.chronicle.trim().replace(/\s+/g, ' ').slice(0, 2500);
      if (text.length < 80) continue;
      const old = t.chronicle;
      t.chronicle = text;
      t.chronicleBy = 'ia';
      put(t);
      // La Gaceta del año en que se celebró (si ya está guardada).
      const row = db.prepare('SELECT year, data FROM gazettes WHERE year >= ? ORDER BY year LIMIT 2').all(t.year) as { year: number; data: string }[];
      for (const g of row) {
        const gz = JSON.parse(g.data) as { articles: { title: string; body: string[] }[] };
        const art = gz.articles.find((a) => a.title === `🏇 ${t.title}` && a.body[0] === old);
        if (!art) continue;
        art.body[0] = text;
        db.prepare('UPDATE gazettes SET data = ? WHERE year = ?').run(JSON.stringify(gz), g.year);
      }
    } catch {
      /* sin IA: se queda la plantilla */
    }
  }
}
