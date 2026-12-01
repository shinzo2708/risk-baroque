// Eventos del año: uno por reino con rey, a veces uno global y a veces una
// votación de todos los reyes. Se eligen durante el año y se aplican al acabarlo.
import { record } from './activity.js';
import { DEFAULT_LAWS, EVENT_FAVOR, EVENTS, eventScene, LAWS, type Country, type Effect, type EventDef, type EventLogEntry, type GameEvent, type LawId, type Laws } from '@risk/shared';
import { db, getUser } from './db.js';
import { eventFind } from './items.js';
import { WorldError, worldState } from './world.js';
import { addMarks } from './marks.js';
import { addFavor, crown, successionPending } from './powers.js';

export interface PressItem {
  country: number;
  kind: 'propaganda' | 'rumor';
  text: string;
}
type Data = ReturnType<typeof worldState>['data'] & { events?: GameEvent[]; nextEventUid?: number; press?: PressItem[] };

/** Lo que cuesta publicar en la próxima Gaceta. */
export const PRESS_COST = { propaganda: 100, rumor: 150 } as const;

function state() {
  const st = worldState();
  const data = st.data as Data;
  data.events ??= [];
  data.nextEventUid ??= 1;
  return { ...st, data };
}

export function currentEvents(): GameEvent[] {
  return state().data.events!;
}

const fill = (text: string, c: Country | undefined, provinceName: string) =>
  text
    .replaceAll('{reino}', c?.name ?? 'el reino')
    .replaceAll('{rey}', c?.ruler ? `${c.ruler.title.toLowerCase()} ${c.ruler.name}` : 'el gobierno')
    .replaceAll('{provincia}', provinceName);

/** Título y texto con los nombres ya puestos (para la Gaceta y el cliente). */
export function eventText(ev: GameEvent): { title: string; text: string; def: EventDef } {
  const st = state();
  const def = EVENTS.find((d) => d.id === ev.def)!;
  const c = ev.countryId !== null ? st.countries.get(ev.countryId) : undefined;
  const pn = ev.province !== null ? st.provinces.get(ev.province)?.name ?? 'la provincia' : 'la provincia';
  return { title: fill(def.title, c, pn), text: fill(def.text, c, pn), def };
}

/** Sortea los eventos del año que empieza. */
export function generateEvents(year: number, rand: () => number) {
  const st = state();
  const pick = <T>(a: T[]) => a[Math.floor(rand() * a.length)];
  const events: GameEvent[] = [];
  const kings = [...st.countries.values()].filter((c) => c.ownerId);
  for (const c of kings) {
    const own = [...st.provinces.values()].filter((p) => p.countryId === c.id);
    if (!own.length) continue;
    // Trono en disputa: la crisis de sucesión es el gran asunto del año.
    const succ = successionPending(c.id);
    if (succ) {
      const [a, b] = succ.candidates;
      events.push({
        uid: st.data.nextEventUid!++, def: 'sucesion', year, countryId: c.id, province: c.capital ?? pick(own).id, choice: null, votes: {}, major: true,
        labels: { primero: `Coronar a ${a.name} (${a.claim}, ${a.age} años)`, segundo: `Coronar a ${b.name} (${b.claim}, ${b.age} años)`, consejo: 'Que decida el consejo (el de más edad)' },
        note: `Ha muerto ${succ.deceased}. Aspiran al trono ${a.name}, ${a.claim}, y ${b.name}, ${b.claim}.`,
      });
    }
    const pool = EVENTS.filter((d) => d.scope === 'country' && !d.special && (!d.minGold || c.treasury >= d.minGold));
    // Un gran asunto y uno o dos menores, sin repetir.
    const n = 2 + (rand() < 0.5 ? 1 : 0);
    const used = new Set<string>();
    for (let k = succ ? 1 : 0; k < n && used.size < pool.length; k++) {
      let def = pick(pool);
      for (let tries = 0; used.has(def.id) && tries < 20; tries++) def = pick(pool);
      if (used.has(def.id)) break;
      used.add(def.id);
      events.push({ uid: st.data.nextEventUid!++, def: def.id, year, countryId: c.id, province: pick(own).id, choice: null, votes: {}, ...(k === 0 ? { major: true } : {}) });
    }
  }
  if (rand() < 0.35) {
    events.push({ uid: st.data.nextEventUid!++, def: pick(EVENTS.filter((d) => d.scope === 'global')).id, year, countryId: null, province: null, choice: 'ok', votes: {} });
  }
  if (kings.length >= 2 && rand() < 0.25) {
    events.push({ uid: st.data.nextEventUid!++, def: pick(EVENTS.filter((d) => d.scope === 'vote')).id, year, countryId: null, province: null, choice: null, votes: {} });
  }
  st.data.events = events;
  st.save();
}

function ownCountry(userId: string) {
  for (const c of state().countries.values()) if (c.ownerId === userId) return c;
  return undefined;
}

export function chooseOption(userId: string, uid: unknown, option: unknown, via: 'web' | 'discord' = 'web') {
  const st = state();
  const c = ownCountry(userId);
  if (!c) throw new WorldError('No tienes reino.');
  const ev = st.data.events!.find((e) => e.uid === uid);
  if (!ev) throw new WorldError('Ese evento ya no está.');
  const def = EVENTS.find((d) => d.id === ev.def)!;
  if (!def.options.some((o) => o.id === option)) throw new WorldError('Opción no válida.');
  if (def.scope === 'country') {
    if (ev.countryId !== c.id) throw new WorldError('Ese evento no es de tu reino.');
    if (!ev.choice) eventFind(c, Math.random);
    ev.choice = option as string;
    ev.chosenBy = userId;
    ev.chosenAt = Date.now();
    ev.via = via;
  } else if (def.scope === 'vote') {
    ev.votes[c.id] = option as string;
  } else throw new WorldError('En los eventos globales no se elige.');
  st.save();
}

export function setLaws(userId: string, patch: unknown) {
  const st = state();
  const c = ownCountry(userId);
  if (!c) throw new WorldError('No tienes reino.');
  const laws: Laws = { ...DEFAULT_LAWS, ...(c.laws ?? {}) };
  for (const [k, v] of Object.entries((patch ?? {}) as Record<string, unknown>)) {
    const law = LAWS[k as LawId];
    if (!law || !(law.options as readonly { id: string }[]).some((o) => o.id === v)) throw new WorldError('Ley no válida.');
    (laws as Record<string, string>)[k] = v as string;
  }
  c.laws = laws;
  st.save();
}

/** Aplica un efecto a un reino (en la provincia del evento cuando toca). */
/** El gran asunto del año: sus efectos pesan un 50 % más. */
function scaleEffect(e: Effect, k: number): Effect {
  const out = { ...e } as Record<string, unknown>;
  for (const [key, v] of Object.entries(out)) if (typeof v === 'number') out[key] = Math.abs(v) < 1 ? Math.round(v * k * 1000) / 1000 : Math.round(v * k);
  return out as Effect;
}

function applyEffect(c: Country, e: Effect, provinceId: number | null) {
  const st = state();
  const own = [...st.provinces.values()].filter((p) => p.countryId === c.id);
  const prov = provinceId !== null ? st.provinces.get(provinceId) : undefined;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));
  if (e.gold) c.treasury = Math.max(0, Math.round((c.treasury + e.gold) * 10) / 10);
  if (e.happiness) for (const p of own) p.happiness = clamp(p.happiness + e.happiness, 0, 100);
  if (e.population) for (const p of own) p.population = Math.max(0, Math.round(p.population * (1 + e.population)));
  if (e.morale) for (const a of st.data.armies ?? []) if (a.countryId === c.id) a.morale = clamp(a.morale + e.morale, 5, 100);
  if (prov && prov.countryId === c.id) {
    if (e.provinceHappiness) prov.happiness = clamp(prov.happiness + e.provinceHappiness, 0, 100);
    if (e.provincePopulation) prov.population = Math.max(0, Math.round(prov.population * (1 + e.provincePopulation)));
    if (e.development) prov.development = clamp(prov.development + e.development, 1, 10);
    if (e.walls) prov.buildings.walls = clamp(prov.buildings.walls + e.walls, 0, 1);
  }
}

export interface EventOutcome {
  title: string;
  lines: string[];
  countries: number[];
}

/** Al acabar el año: aplica lo elegido (o la primera opción si nadie eligió) y cuenta lo que pasó. */
export function resolveEvents(): EventOutcome[] {
  const st = state();
  const out: EventOutcome[] = [];
  const log = (ev: GameEvent, title: string, def: EventDef, choice: string, applied: Effect, auto: boolean) => {
    const c = ev.countryId !== null ? st.countries.get(ev.countryId) : undefined;
    const entry: EventLogEntry = {
      uid: ev.uid, year: ev.year, def: def.id, scope: def.scope, title,
      country: ev.countryId, countryName: c?.name ?? 'Todos los reinos',
      province: ev.province, provinceName: ev.province !== null ? st.provinces.get(ev.province)?.name ?? '' : '',
      major: !!ev.major,
      options: def.options.map((o) => ({ id: o.id, label: o.label, effect: o.effect })),
      choice, auto, applied,
      ...(ev.chosenBy ? { chosenBy: getUser(ev.chosenBy)?.global_name ?? getUser(ev.chosenBy)?.username ?? ev.chosenBy, chosenAt: ev.chosenAt, via: ev.via } : {}),
      ...(def.scope === 'vote' ? { votes: Object.fromEntries(Object.entries(ev.votes).map(([k, v]) => [st.countries.get(Number(k))?.name ?? k, v])) } : {}),
    };
    logStmt.run(ev.year, ev.uid, JSON.stringify(entry));
    record(ev.countryId, 'resultado', `Suceso «${title}»: se aplica «${def.options.find((o) => o.id === choice)?.label ?? choice}»${auto ? ' (no eligió: lo decidió la corte)' : ''}.`, { source: 'año', year: ev.year });
  };
  for (const ev of st.data.events!) {
    const { title, def } = eventText(ev);
    if (def.scope === 'country') {
      const c = ev.countryId !== null ? st.countries.get(ev.countryId) : undefined;
      if (!c) continue;
      const opt = def.options.find((o) => o.id === ev.choice) ?? def.options[0];
      const eff = ev.major ? scaleEffect(opt.effect, 1.5) : opt.effect;
      applyEffect(c, eff, ev.province);
      log(ev, title, def, opt.id, eff, !ev.choice);
      if (EVENT_FAVOR[`${def.id}.${opt.id}`]) addFavor(c.id, EVENT_FAVOR[`${def.id}.${opt.id}`]);
      const crowned = def.id === 'sucesion' ? crown(c, opt.id, Math.random) : '';
      const scene = eventScene(def.id, opt.id);
      if (scene) addMarks(c, { scenes: [{ scene, ...(ev.province !== null ? { province: ev.province } : {}), intensity: ev.major ? 3 : 2 }] }, title, ev.year);
      out.push({ title, lines: [`${def.id === 'sucesion' ? `El consejo de regencia de ${c.name}` : c.ruler ? `${c.ruler.title} ${c.ruler.name}` : c.name} decidió: «${(ev.labels?.[opt.id] ?? opt.label).replace(/ \(.*\)$/, '')}».${ev.choice ? '' : ' (La corte decidió por él, que no dijo nada.)'}`, ...(crowned ? [crowned] : [])], countries: [c.id] });
    } else if (def.scope === 'global') {
      const opt = def.options[0];
      for (const c of st.countries.values()) applyEffect(c, opt.effect, null);
      log(ev, title, def, opt.id, opt.effect, false);
      out.push({ title, lines: [eventText(ev).text], countries: [] });
    } else {
      const tally = new Map<string, number>();
      for (const v of Object.values(ev.votes)) tally.set(v, (tally.get(v) ?? 0) + 1);
      const winner = def.options.reduce((best, o) => ((tally.get(o.id) ?? 0) > (tally.get(best.id) ?? 0) ? o : best), def.options[0]);
      for (const c of st.countries.values()) applyEffect(c, winner.effect, null);
      for (const [cid, v] of Object.entries(ev.votes)) if (EVENT_FAVOR[`${def.id}.${v}`]) addFavor(Number(cid), EVENT_FAVOR[`${def.id}.${v}`]);
      log(ev, title, def, winner.id, winner.effect, !Object.keys(ev.votes).length);
      const votes = def.options.map((o) => `${o.label.replace(/ \(.*\)$/, '')}: ${tally.get(o.id) ?? 0}`).join(' · ');
      out.push({ title, lines: [eventText(ev).text, `Votos — ${votes}.`, `Se impone: «${winner.label.replace(/ \(.*\)$/, '')}».`], countries: [] });
    }
  }
  st.data.events = [];
  return out;
}

db.exec('CREATE TABLE IF NOT EXISTS event_log (year INTEGER NOT NULL, uid INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (year, uid))');
const logStmt = db.prepare('INSERT OR REPLACE INTO event_log (year, uid, data) VALUES (?, ?, ?)');

const bare = (label: string) => label.replace(/ \(.*\)$/, '');

/**
 * Los años de antes del registro se rehacen a partir de la Gaceta: título del
 * suceso, reino, opción elegida y si la decidió la corte. Sin provincia exacta
 * ni hora, y con los efectos tal como están definidos.
 */
function backfillFromGazettes() {
  const st = state();
  const done = new Set((db.prepare('SELECT DISTINCT year FROM event_log').all() as { year: number }[]).map((r) => r.year));
  const rows = db.prepare('SELECT year, data FROM gazettes').all() as { year: number; data: string }[];
  for (const g of rows) {
    if (done.has(g.year)) continue;
    let uid = -1;
    const articles = (JSON.parse(g.data).articles ?? []) as { kind: string; title: string; body: string[]; countries?: number[] }[];
    for (const a of articles) {
      if (a.kind !== 'event') continue;
      const country = a.countries?.length === 1 ? a.countries[0] : null;
      const said = /decidió: «(.+?)»/.exec(a.body[0] ?? '')?.[1];
      const prov = [...st.provinces.values()].find((p) => a.title.includes(p.name));
      const def = EVENTS.find((d) =>
        country !== null
          ? d.scope === 'country' && d.options.some((o) => bare(o.label) === said) && a.title.startsWith(d.title.split('{')[0].trim())
          : d.scope !== 'country' && d.title === a.title,
      );
      if (!def) continue;
      const winner = def.scope === 'vote' ? /Se impone: «(.+?)»/.exec(a.body.join(' '))?.[1] : said;
      const opt = def.options.find((o) => bare(o.label) === winner) ?? def.options[0];
      const entry: EventLogEntry = {
        uid: uid, year: g.year, def: def.id, scope: def.scope, title: a.title,
        country, countryName: country !== null ? st.countries.get(country)?.name ?? '' : 'Todos los reinos',
        province: prov?.id ?? null, provinceName: prov?.name ?? '', major: false,
        options: def.options.map((o) => ({ id: o.id, label: o.label, effect: o.effect })),
        choice: opt.id, auto: def.scope === 'country' && (a.body[0] ?? '').includes('La corte decidió'), applied: opt.effect, reconstructed: true,
      };
      logStmt.run(g.year, uid--, JSON.stringify(entry));
    }
  }
}

/** Registro de sucesos para la Mesa (más recientes primero). */
export function eventLog(): EventLogEntry[] {
  backfillFromGazettes();
  return (db.prepare('SELECT data FROM event_log ORDER BY year DESC, abs(uid) ASC').all() as { data: string }[]).map((r) => JSON.parse(r.data) as EventLogEntry);
}

/** El rey paga para publicar un comunicado o difundir un rumor en la próxima Gaceta. */
export function publishPress(userId: string, kind: unknown, text: unknown) {
  const st = state();
  const c = ownCountry(userId);
  if (!c) throw new WorldError('No tienes reino.');
  if (kind !== 'propaganda' && kind !== 'rumor') throw new WorldError('Tipo de texto no válido.');
  const clean = typeof text === 'string' ? text.replace(/[ -]/g, ' ').trim().slice(0, 280) : '';
  if (clean.length < 10) throw new WorldError('Escribe al menos 10 letras.');
  st.data.press ??= [];
  if (st.data.press.filter((p) => p.country === c.id).length >= 3) throw new WorldError('Como mucho 3 textos por año.');
  const cost = PRESS_COST[kind];
  if (c.treasury < cost) throw new WorldError(`Publicar cuesta ${cost} de oro y tienes ${c.treasury}.`);
  c.treasury -= cost;
  st.data.press.push({ country: c.id, kind, text: clean });
  st.save();
}

/** Los textos pagados de este año (y se vacía la lista). */
export function takePress(): PressItem[] {
  const st = state();
  const out = st.data.press ?? [];
  st.data.press = [];
  return out;
}
