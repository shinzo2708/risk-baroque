// Diplomacia: pactos, tributos, bodas reales, festivales, relaciones, chat
// privado, el rey que viaja (y puede caer preso), vejez, muerte y sucesión.
import {
  deathChance,
  defaultRuler,
  FESTIVAL_COST,
  MAX_FESTIVAL_GUESTS,
  randomAvatar,
  relationKey,
  TREATY_KINDS,
  type ChatMessage,
  type Country,
  type DiplomacyState,
  type KingState,
  type Proposal,
  type Treaty,
  type TreatyKind,
} from '@risk/shared';
import { db } from './db.js';
import { WorldError, worldState } from './world.js';
import { maybeSuccessionCrisis, marriageBlessing, mediationAnswered, pushDeed, randomTrait, treatyBroken } from './powers.js';

db.exec(`CREATE TABLE IF NOT EXISTS chat (
  id INTEGER PRIMARY KEY AUTOINCREMENT, a INTEGER NOT NULL, b INTEGER NOT NULL,
  sender INTEGER NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL)`);

type News = { title: string; lines: string[]; countries: number[] };
type Data = ReturnType<typeof worldState>['data'] & { diplomacy?: DiplomacyState; nextTreatyId?: number; news?: News[] };

/** Noticias diplomáticas del año (firmas, rupturas, festivales…) para la Gaceta. */
export function addNews(title: string, line: string, countries: number[]) {
  const s = st();
  s.data.news ??= [];
  s.data.news.push({ title, lines: [line], countries });
  s.save();
}

export function takeNews(): News[] {
  const s = st();
  const n = s.data.news ?? [];
  s.data.news = [];
  return n;
}

function st() {
  const s = worldState();
  const data = s.data as Data;
  data.diplomacy ??= { treaties: [], proposals: [], relations: {} };
  data.nextTreatyId ??= 1;
  return { ...s, data, d: data.diplomacy };
}

export function diplomacyState(): DiplomacyState {
  return st().d;
}

function myCountry(userId: string): Country {
  for (const c of worldState().countries.values()) if (c.ownerId === userId) return c;
  throw new WorldError('No tienes reino.');
}

function needCountry(id: unknown): Country {
  const c = typeof id === 'number' ? worldState().countries.get(id) : undefined;
  if (!c) throw new WorldError('Ese reino no existe.');
  return c;
}

export function relation(a: number, b: number): number {
  return st().d.relations[relationKey(a, b)] ?? 0;
}

function addRelation(a: number, b: number, delta: number) {
  const d = st().d;
  const k = relationKey(a, b);
  d.relations[k] = Math.max(-100, Math.min(100, (d.relations[k] ?? 0) + delta));
}

const year = () => worldState().data.turn?.year ?? 0;

/** Pactos vigentes entre dos reinos. */
export function treatiesBetween(a: number, b: number): Treaty[] {
  return st().d.treaties.filter((t) => ((t.a === a && t.b === b) || (t.a === b && t.b === a)) && (t.until === undefined || t.until >= year()));
}

/** ¿Puede `a` entrar con ejércitos en tierras de `b`? (alianza, no agresión y paz lo impiden) */
export function canAttack(a: number, b: number): boolean {
  return !treatiesBetween(a, b).some((t) => t.kind === 'alliance' || t.kind === 'defensive' || t.kind === 'nonaggression' || t.kind === 'peace');
}

// --- propuestas ---

export function propose(userId: string, p: { to?: unknown; kind?: unknown; gold?: unknown; heirFrom?: unknown; heirTo?: unknown; mediated?: boolean }) {
  const s = st();
  const me = myCountry(userId);
  const other = needCountry(p?.to);
  if (other.id === me.id) throw new WorldError('No puedes pactar contigo mismo.');
  if (!other.ownerId) throw new WorldError('Ese reino no tiene rey.');
  const kind = p.kind as TreatyKind;
  if (!(kind in TREATY_KINDS)) throw new WorldError('Pacto no válido.');
  if (kind !== 'tribute' && kind !== 'marriage' && treatiesBetween(me.id, other.id).some((t) => t.kind === kind)) throw new WorldError('Ya tenéis ese pacto.');
  if (s.d.proposals.some((x) => x.from === me.id && x.to === other.id && x.kind === kind)) throw new WorldError('Ya le has propuesto eso; espera su respuesta.');
  const prop: Proposal = { id: s.data.nextTreatyId!++, kind, from: me.id, to: other.id, year: year(), ...(p.mediated && kind === 'peace' ? { mediated: true } : {}) };
  if (kind === 'tribute') {
    const g = p.gold;
    if (typeof g !== 'number' || !Number.isInteger(g) || g < 10 || g > 5000) throw new WorldError('El tributo va de 10 a 5000 oro al año.');
    prop.gold = g;
  }
  if (kind === 'marriage') {
    const hf = p.heirFrom, ht = p.heirTo;
    if (typeof hf !== 'number' || !me.ruler?.heirs[hf]) throw new WorldError('Elige uno de tus herederos.');
    if (typeof ht !== 'number' || !other.ruler?.heirs[ht]) throw new WorldError('Elige uno de sus herederos.');
    prop.heirFrom = hf;
    prop.heirTo = ht;
  }
  s.d.proposals.push(prop);
  s.save();
}

export function answer(userId: string, id: unknown, accept: unknown): string | null {
  const s = st();
  const me = myCountry(userId);
  const i = s.d.proposals.findIndex((x) => x.id === id && x.to === me.id);
  if (i < 0) throw new WorldError('Esa propuesta ya no está.');
  const p = s.d.proposals[i];
  s.d.proposals.splice(i, 1);
  const from = s.countries.get(p.from);
  if (!accept || !from) {
    if (from) addRelation(from.id, me.id, -5);
    if (p.mediated) mediationAnswered(me.id);
    s.save();
    return null;
  }
  const t: Treaty = { id: s.data.nextTreatyId!++, kind: p.kind, a: p.from, b: me.id, since: year() };
  if (p.kind === 'tribute') t.gold = p.gold;
  if (p.kind === 'peace') t.until = year() + 5;
  if (p.kind === 'marriage') {
    const h1 = from.ruler?.heirs[p.heirFrom ?? -1];
    const h2 = me.ruler?.heirs[p.heirTo ?? -1];
    if (!h1 || !h2) throw new WorldError('Alguno de los novios ya no está.');
    t.spouses = [h1.name, h2.name];
  }
  // La paz termina las demás hostilidades; una alianza sustituye a la no agresión.
  if (p.kind === 'alliance' || p.kind === 'defensive') s.d.treaties = s.d.treaties.filter((x) => !(x.kind === 'nonaggression' && treatiesBetween(p.from, me.id).includes(x)));
  s.d.treaties.push(t);
  const blessing = p.kind === 'marriage' ? marriageBlessing(p.from, me.id) : '';
  addRelation(p.from, me.id, p.kind === 'marriage' ? 25 : p.kind === 'alliance' ? 20 : 10);
  s.save();
  return `${from.name} y ${me.name} firman: ${TREATY_KINDS[p.kind].name.toLowerCase()}${t.spouses ? ` (${t.spouses[0]} y ${t.spouses[1]})` : ''}${t.gold ? ` de ${t.gold} oro al año` : ''}.${p.mediated ? ' Los sacerdotes bendicen la paz.' : ''}${blessing}`;
}

export function breakTreaty(userId: string, treatyId: unknown): string {
  const s = st();
  const me = myCountry(userId);
  const t = s.d.treaties.find((x) => x.id === treatyId && (x.a === me.id || x.b === me.id));
  if (!t) throw new WorldError('Ese pacto no es tuyo.');
  if (t.kind === 'tribute' && t.b === me.id) {
    // Quien cobra puede renunciar sin escándalo.
  } else if (t.kind === 'marriage') throw new WorldError('Una boda no se rompe.');
  s.d.treaties = s.d.treaties.filter((x) => x !== t);
  const other = t.a === me.id ? t.b : t.a;
  addRelation(me.id, other, -30);
  treatyBroken(me.id);
  pushDeed(me.id, `💔 ${me.name} rompió su ${TREATY_KINDS[t.kind].name.toLowerCase()} con ${s.countries.get(other)?.name ?? 'su antiguo socio'}.`);
  // Romper la palabra dada indigna al pueblo.
  for (const p of s.provinces.values()) if (p.countryId === me.id) p.happiness = Math.max(0, p.happiness - 5);
  s.save();
  return `${me.name} rompe su ${TREATY_KINDS[t.kind].name.toLowerCase()} con ${s.countries.get(other)?.name ?? 'su antiguo socio'}.`;
}

// --- chat privado ---

export function sendChat(userId: string, to: unknown, text: unknown): ChatMessage {
  const me = myCountry(userId);
  const other = needCountry(to);
  const clean = typeof text === 'string' ? text.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 500) : '';
  if (!clean) throw new WorldError('Escribe algo.');
  const at = Date.now();
  const r = db.prepare('INSERT INTO chat (a, b, sender, text, at) VALUES (?, ?, ?, ?, ?)').run(Math.min(me.id, other.id), Math.max(me.id, other.id), me.id, clean, at);
  return { id: Number(r.lastInsertRowid), from: me.id, to: other.id, text: clean, at };
}

export function chatHistory(userId: string, withId: unknown): ChatMessage[] {
  const me = myCountry(userId);
  const other = needCountry(withId);
  const rows = db
    .prepare('SELECT id, sender, text, at FROM chat WHERE a = ? AND b = ? ORDER BY id DESC LIMIT 100')
    .all(Math.min(me.id, other.id), Math.max(me.id, other.id)) as { id: number; sender: number; text: string; at: number }[];
  return rows.reverse().map((r) => ({ id: r.id, from: r.sender, to: r.sender === me.id ? other.id : me.id, text: r.text, at: r.at }));
}

// --- festivales ---

export function holdFestival(userId: string, guests: unknown): string {
  const s = st();
  const me = myCountry(userId);
  const list = Array.isArray(guests) ? [...new Set(guests)].slice(0, MAX_FESTIVAL_GUESTS) : [];
  const invited = list.map(needCountry).filter((c) => c.id !== me.id);
  if (me.treasury < FESTIVAL_COST) throw new WorldError(`Un festival cuesta ${FESTIVAL_COST} de oro y tienes ${me.treasury}.`);
  if ((me as Country & { festivalYear?: number }).festivalYear === year()) throw new WorldError('Ya has celebrado un festival este año.');
  me.treasury -= FESTIVAL_COST;
  (me as Country & { festivalYear?: number }).festivalYear = year();
  for (const p of s.provinces.values()) {
    if (p.countryId !== me.id) continue;
    p.happiness = Math.min(100, p.happiness + (p.id === me.capital ? 10 : 3));
  }
  for (const g of invited) addRelation(me.id, g.id, 10);
  s.save();
  const city = me.capital ? s.provinces.get(me.capital)?.city : undefined;
  return `${me.ruler ? `${me.ruler.title} ${me.ruler.name}` : me.name} celebra un gran festival${city ? ` en ${city}` : ''}${invited.length ? ` con invitados de ${invited.map((c) => c.name).join(', ')}` : ''}. Hubo justas, banquetes y fuegos artificiales.`;
}

// --- el rey en el mapa ---

export function kingOf(c: Country): KingState | null {
  if (!c.ruler) return null;
  c.ruler.king ??= { location: c.capital ?? 0, travelTo: null, captiveOf: null };
  if (!c.ruler.king.location && c.capital) c.ruler.king.location = c.capital;
  return c.ruler.king;
}

export function travel(userId: string, to: unknown) {
  const s = st();
  const me = myCountry(userId);
  const k = kingOf(me);
  if (!k) throw new WorldError('Tu reino no tiene rey.');
  if (k.captiveOf !== null) throw new WorldError('Tu rey está preso y no puede viajar.');
  const prov = typeof to === 'number' ? s.provinces.get(to) : undefined;
  if (!prov) throw new WorldError('Esa provincia no existe.');
  k.travelTo = prov.id === k.location ? null : prov.id;
  s.save();
}

export function release(userId: string, country: unknown): string {
  const s = st();
  const me = myCountry(userId);
  const c = needCountry(country);
  const k = kingOf(c);
  if (!k || k.captiveOf !== me.id) throw new WorldError('Ese rey no es tu prisionero.');
  k.captiveOf = null;
  k.location = c.capital ?? k.location;
  addRelation(me.id, c.id, 15);
  s.save();
  return `${me.name} libera a ${c.ruler!.title.toLowerCase()} ${c.ruler!.name}, que vuelve a su corte.`;
}

/**
 * Al acabar el año: tributos, viajes del rey (visitas y capturas), vejez,
 * nacimientos, muertes y sucesión. Devuelve líneas para la Gaceta.
 */
export function resolveDiplomacy(rand: () => number): { title: string; lines: string[]; countries: number[] }[] {
  const s = st();
  const out: { title: string; lines: string[]; countries: number[] }[] = [];
  const y = year();

  // Tributos.
  for (const t of s.d.treaties.filter((x) => x.kind === 'tribute')) {
    const payer = s.countries.get(t.a), receiver = s.countries.get(t.b);
    if (!payer || !receiver) continue;
    const g = Math.min(payer.treasury, t.gold ?? 0);
    payer.treasury -= g;
    receiver.treasury += g;
  }
  // Pactos de reinos desaparecidos o paces caducadas.
  s.d.treaties = s.d.treaties.filter((t) => s.countries.has(t.a) && s.countries.has(t.b) && (t.until === undefined || t.until >= y));
  s.d.proposals = s.d.proposals.filter((p) => s.countries.has(p.from) && s.countries.has(p.to) && p.year >= y - 1);

  for (const c of s.countries.values()) {
    const r = c.ruler;
    const k = kingOf(c);
    if (!r || !k) continue;
    // Viaje: llega al acabar el año.
    if (k.travelTo !== null && k.captiveOf === null) {
      k.location = k.travelTo;
      k.travelTo = null;
      const where = s.provinces.get(k.location);
      const host = where?.countryId != null ? s.countries.get(where.countryId) : undefined;
      if (host && host.id !== c.id) {
        const atCapital = host.capital === where!.id;
        addRelation(c.id, host.id, atCapital ? 15 : 5);
        out.push({ title: `Visita real a ${host.name}`, lines: [`${r.title} ${r.name} ha viajado hasta ${where!.name}${atCapital ? `, donde fue recibido en la corte de ${host.ruler ? `${host.ruler.title.toLowerCase()} ${host.ruler.name}` : host.name}` : ''}.`], countries: [c.id, host.id] });
      }
    }
    // Captura: el rey está donde hay tropas de otro reino con el que no hay pacto, y ninguna suya.
    if (k.captiveOf === null) {
      const armies = s.data.armies ?? [];
      const here = armies.filter((a) => a.province === k.location);
      const guards = here.some((a) => a.countryId === c.id);
      const enemy = here.find((a) => a.countryId !== c.id && canAttack(a.countryId, c.id));
      if (enemy && !guards) {
        k.captiveOf = enemy.countryId;
        addRelation(c.id, enemy.countryId, -40);
        out.push({ title: `¡${r.title} ${r.name} cae prisionero!`, lines: [`Las tropas de ${s.countries.get(enemy.countryId)?.name} han apresado a ${r.title.toLowerCase()} ${r.name} en ${s.provinces.get(k.location)?.name}. Su reino espera noticias.`], countries: [c.id, enemy.countryId] });
      }
    }
    if (k.captiveOf !== null) for (const p of s.provinces.values()) if (p.countryId === c.id) p.happiness = Math.max(0, p.happiness - 3);

    // Familia: los herederos crecen y, con consorte, puede nacer otro.
    for (const h of r.heirs) h.age++;
    if (r.consort) r.consort.age++;
    // Los reinos con rey jugador tienen hijos cuando el rey lo intenta (la corte); los demás, al azar.
    if (!c.ownerId && r.consort && r.consort.age < 45 && r.age < 60 && r.heirs.length < 6 && rand() < 0.15) {
      const names = ['Alfonso', 'Fernando', 'Enrique', 'Juan', 'Felipe', 'Carlos', 'Isabel', 'Juana', 'Leonor', 'Blanca', 'María', 'Berenguela'];
      const name = names[Math.floor(rand() * names.length)];
      r.heirs.push({ name, age: 0, traits: [randomTrait(rand)] });
      out.push({ title: `Nace un heredero en ${c.name}`, lines: [`${r.title} ${r.name} y ${r.consort.name} celebran el nacimiento de ${name}. Repican las campanas.`], countries: [c.id] });
    }

    // Muerte y sucesión (r.age ya ha subido este año en el motor de turnos).
    if (rand() < deathChance(r.age) * ((r.health ?? 100) < 30 ? 3 : 1)) {
      const old = `${r.title} ${r.name}`;
      const adults = [...r.heirs].sort((a, b) => b.age - a.age);
      const heir = adults[0];
      // Trono en disputa: gobierna un regente hasta que el reino decida (suceso del año que empieza).
      if (c.ownerId && maybeSuccessionCrisis(c, old, rand)) {
        c.ruler = {
          ...r,
          ancestors: [...(r.ancestors ?? []), { name: r.name, title: r.title, age: r.age, died: year() }].slice(-12),
          name: 'el Consejo de Regencia',
          title: 'Regente',
          consort: null,
          traits: [],
          king: { location: c.capital ?? k.location, travelTo: null, captiveOf: null },
          health: 90,
          stress: 10,
          wounds: [],
          journey: null,
        };
        for (const p of s.provinces.values()) if (p.countryId === c.id) p.happiness = Math.max(0, p.happiness - 5);
        out.push({ title: `Muere ${old}: el trono, en disputa`, lines: [`${old} ha muerto a los ${r.age} años y no está claro quién debe sucederle. Un consejo de regencia gobierna ${c.name} mientras los aspirantes reúnen partidarios.`], countries: [c.id] });
        continue;
      }
      if (heir) {
        c.ruler = {
          ...r,
          ancestors: [...(r.ancestors ?? []), { name: r.name, title: r.title, age: r.age, died: year() }].slice(-12),
          name: heir.name,
          age: heir.age,
          heirs: r.heirs.filter((h) => h !== heir),
          consort: null,
          traits: heir.traits ?? [],
          avatar: randomAvatar(rand),
          king: { location: c.capital ?? k.location, travelTo: null, captiveOf: null },
          health: 90,
          stress: 10,
          wounds: [],
          journey: null,
        };
        out.push({ title: `Muere ${old}`, lines: [`${old} ha muerto a los ${r.age} años. Le sucede ${heir.name}, de ${heir.age} años${heir.age < 16 ? ', bajo una regencia hasta su mayoría de edad' : ''}. ¡Larga vida al nuevo soberano!`], countries: [c.id] });
      } else {
        const regent = defaultRuler('Regente', rand);
        regent.title = 'Regente';
        c.ruler = { ...regent, ancestors: [...(r.ancestors ?? []), { name: r.name, title: r.title, age: r.age, died: year() }].slice(-12), king: { location: c.capital ?? k.location, travelTo: null, captiveOf: null } };
        for (const p of s.provinces.values()) if (p.countryId === c.id) p.happiness = Math.max(0, p.happiness - 10);
        out.push({ title: `Muere ${old} sin herederos`, lines: [`${old} ha muerto a los ${r.age} años sin dejar heredero. Un regente gobierna ${c.name} y los nobles ya se disputan el trono.`], countries: [c.id] });
      }
    }
  }
  s.save();
  return out;
}

/** El Máster declara la guerra (rompe pactos menos bodas, relación al mínimo) o impone una paz de 5 años. */
export function masterWarState(a: number, b: number, war: boolean) {
  const s = st();
  if (a === b || !s.countries.has(a) || !s.countries.has(b)) throw new WorldError('Reinos no válidos.');
  if (war) {
    s.d.treaties = s.d.treaties.filter((t) => t.kind === 'marriage' || !((t.a === a && t.b === b) || (t.a === b && t.b === a)));
    s.d.relations[relationKey(a, b)] = -100;
  } else {
    s.d.treaties = s.d.treaties.filter((t) => !(t.kind === 'peace' && ((t.a === a && t.b === b) || (t.a === b && t.b === a))));
    s.d.treaties.push({ id: s.data.nextTreatyId!++, kind: 'peace', a, b, since: year(), until: year() + 5 });
    s.d.relations[relationKey(a, b)] = Math.max(0, relation(a, b));
  }
  s.save();
}

/** Reinos con los que `a` está en guerra declarada (relación −100 y sin pactos). */
export function atWarWith(a: number): number[] {
  const out: number[] = [];
  for (const c of worldState().countries.values()) if (c.id !== a && relation(a, c.id) <= -100 && !treatiesBetween(a, c.id).length) out.push(c.id);
  return out;
}

/** El Máster sube o baja la relación entre dos reinos. */
export function masterRelation(a: number, b: number, delta: number) {
  if (a === b) return;
  addRelation(a, b, delta);
  st().save();
}
