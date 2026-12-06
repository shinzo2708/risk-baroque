// Hablar con la corte. El rey escribe a un consejero, a un heredero, al bufón,
// a un cortesano que creó el Máster o a un súbdito que espera audiencia; le
// responde la IA local con la voz del personaje (su cargo, su carácter, su
// lealtad, su ambición, lo que recuerda y lo que pasa de verdad en el reino) o,
// sin IA, frases preparadas. Lo que piden, prometen o traman se convierte en
// una petición que el Máster aprueba o rechaza en la Mesa; el rey recibe la
// respuesta en una carta lacrada. El Máster puede leerlo todo, ponerle voz a
// cualquiera y crear o quitar cortesanos. Cada año llegan súbditos con sus
// peticiones y los consejeros desleales tejen conspiraciones.
import { z } from 'zod';
import {

  councilRoleName,
  COURTIER_TRAITS,
  PETITION_TRADES,
  PLOT_AIMS,
  randomAvatar,
  type AvatarData,
  type Country,
  type CourtEffect,
  type CourtLetter,
  type CourtPerson,
  type CourtRequest,
  type CourtRequestKind,
  type Petition,
  type Plot,
  type TalkMaster,
  type TalkMsg,
  type TalkThread,
  type TalkView,
} from '@risk/shared';
import { db } from './db.js';
import { countryList, WorldError, worldState } from './world.js';
import { courtOf } from './court.js';
import { buildRealmContext, realmContextText } from './realmContext.js';
import { churchView } from './powers.js';
import { ollamaAlive, ollamaJson } from './ollamaProvider.js';
import { COURT_OFFICES, type PlanSpec } from '@risk/shared';
import { decidePlan, shiftEstate, factionOf, lifeKnowledge, lifeOf, lifePending, offer, onMesaDecided, planFromWords, planVocabulary, relFor, relKey, touchRel } from './courtLife.js';

db.exec('CREATE TABLE IF NOT EXISTS court_talk (country INTEGER NOT NULL, person TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (country, person))');

interface Custom {
  id: number;
  name: string;
  title: string;
  age: number;
  traits: string[];
  loyalty: number;
  ambition: string;
  persona: string;
  avatar: AvatarData;
}
interface TalkState {
  jesters: Record<string, { name: string; age: number; avatar: AvatarData; loyalty: number }>;
  custom: Record<string, Custom[]>;
  nextCustom: number;
  petitions: Petition[];
  nextPetition: number;
  requests: CourtRequest[];
  nextRequest: number;
  letters: CourtLetter[];
  nextLetter: number;
  plots: Plot[];
  nextPlot: number;
  possessed: string[];
  year: number;
}

const year = () => worldState().data.turn?.year ?? 0;

function ts(): TalkState {
  const d = worldState().data as unknown as { talk?: TalkState };
  d.talk ??= { jesters: {}, custom: {}, nextCustom: 1, petitions: [], nextPetition: 1, requests: [], nextRequest: 1, letters: [], nextLetter: 1, plots: [], nextPlot: 1, possessed: [], year: 0 };
  const s = d.talk;
  if (s.year !== year()) rollYear(s);
  return s;
}

// --- Azar con semilla (para que un heredero tenga siempre la misma cara) ---
function seeded(seed: string) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}
const pick = <T>(r: () => number, a: readonly T[]) => a[Math.floor(r() * a.length)];

const FIRST_M = ['Pedro', 'Juan', 'Lope', 'Andrés', 'Mateo', 'Ginés', 'Tomás', 'Blas', 'Esteban', 'Benito', 'Lucas', 'Simón'];
const FIRST_F = ['María', 'Catalina', 'Juana', 'Isabel', 'Teresa', 'Ana', 'Lucía', 'Francisca', 'Quiteria', 'Águeda'];
const JESTER = ['Perico el Tuerto', 'Calabacillas', 'Don Sebastián de Morra', 'Mari Bárbola', 'Pablillos', 'Estebanillo', 'el Primo', 'Soplillo', 'Nicolasito', 'la Enana Rosalía'];

function heirAvatar(c: Country, name: string, girl?: boolean): AvatarData {
  const r = seeded(`${c.id}:heir:${name}`);
  const a = randomAvatar(r);
  a.parts.beard = 0;
  void girl;
  a.parts.headwear = 0;
  a.parts.item = 0;
  return a;
}

function jesterOf(c: Country) {
  const s = (worldState().data as unknown as { talk: TalkState }).talk;
  let j = s.jesters[c.id];
  if (!j) {
    const r = seeded(`${c.id}:bufon`);
    const a = randomAvatar(r);
    a.parts.headwear = 9;
    a.colors.headwear = [5, 9, 13][Math.floor(r() * 3)];
    a.colors.clothing = [5, 9, 13, 2][Math.floor(r() * 4)];
    a.parts.item = 7;
    const name = pick(r, JESTER);
    if (/^(Mari|la )/.test(name)) a.parts.beard = 0;
    j = s.jesters[c.id] = { name, age: 20 + Math.floor(r() * 30), avatar: a, loyalty: 70 };
  }
  return j;
}

/** Todos con los que puede hablar el rey. */
function peopleOf(c: Country): CourtPerson[] {
  const s = ts();
  const out: CourtPerson[] = [];
  const talks = (key: string) => (db.prepare('SELECT data FROM court_talk WHERE country = ? AND person = ?').get(c.id, key) as { data: string } | undefined)?.data;
  const count = (key: string) => {
    const raw = talks(key);
    return raw ? (JSON.parse(raw) as TalkMsg[]).filter((m) => m.from === 'rey').length : 0;
  };
  const poss = (key: string) => s.possessed.includes(`${c.id}:${key}`);
  for (const x of courtOf(c).council) {
    const key = `c${x.id}`;
    out.push({ key, kind: 'consejero', name: x.name, title: councilRoleName(x.role, c.religion).toLowerCase() + (lifeOf(c).titles[key] ? `, ${lifeOf(c).titles[key]}` : ''), age: x.age, traits: x.traits.map((t) => COURTIER_TRAITS.find((k) => k.id === t)?.name ?? t), loyalty: x.loyalty, ambition: x.ambition, avatar: x.avatar, talks: count(key), possessed: poss(key) });
  }
  for (const [i, h] of (c.ruler?.heirs ?? []).entries()) {
    const key = `h${i}`;
    out.push({ key, kind: 'heredero', name: h.name, title: i === 0 ? 'heredero al trono' : `infante, ${i + 1}º en la sucesión`, age: h.age, traits: (h.traits ?? []) as string[], loyalty: null, ambition: i === 0 ? 'reinar algún día' : 'que su padre se fije en él', avatar: heirAvatar(c, h.name, h.girl), persona: [h.education ? `Se educó como ${h.education}.` : '', h.spouse ? `Está casado con ${h.spouse}.` : ''].join(' ').trim() || undefined, talks: count(key), possessed: poss(key) });
  }
  for (const o of Object.values(lifeOf(c).offices)) {
    if (!o) continue;
    const key = `o${o.id}`;
    out.push({ key, kind: 'oficial', name: o.name, title: COURT_OFFICES[o.office].name.toLowerCase() + (lifeOf(c).titles[key] ? `, ${lifeOf(c).titles[key]}` : ''), age: o.age, traits: o.traits.map((t) => COURTIER_TRAITS.find((k) => k.id === t)?.name ?? t), loyalty: o.loyalty, ambition: o.office === 'medico' ? 'que nadie muera bajo su cuidado' : o.office === 'astrologo' ? 'que el rey crea en las estrellas' : 'que nadie toque al rey', avatar: o.avatar, talks: count(key), possessed: poss(key) });
  }
  const j = jesterOf(c);
  out.push({ key: 'bufon', kind: 'bufon', name: j.name, title: 'bufón de la corte', age: j.age, traits: ['Deslenguado', 'Listo'], loyalty: j.loyalty, ambition: 'que el rey se ría y no le corte la lengua', avatar: j.avatar, talks: count('bufon'), possessed: poss('bufon') });
  for (const x of s.custom[c.id] ?? []) {
    const key = `x${x.id}`;
    out.push({ key, kind: 'cortesano', name: x.name, title: x.title, age: x.age, traits: x.traits, loyalty: x.loyalty, ambition: x.ambition, avatar: x.avatar, persona: x.persona, talks: count(key), possessed: poss(key) });
  }
  const l = lifeOf(c);
  for (const p of out) {
    if (p.kind === 'subdito') continue;
    const rk = relKey(c, p.key);
    p.rel = relFor(c, p.key);
    if (l.ill[rk]) p.ill = l.ill[rk];
    const f = factionOf(c, p.key);
    if (f) p.faction = f;
    if (p.kind === 'heredero') {
      const h = c.ruler?.heirs.find((x) => `h:${x.name}` === rk);
      if (h) {
        p.traits = [...p.traits, ...(h.character ?? []).map((t) => COURTIER_TRAITS.find((k) => k.id === t)?.name ?? t)];
        if (h.condition) p.traits.push(h.condition);
        if (h.bastard) p.title = `${h.girl ? 'hija' : 'hijo'} bastard${h.girl ? 'a' : 'o'} del rey`;
        else if (h.girl) p.title = p.title.replace(/^heredero/, 'heredera').replace(/^infante/, 'infanta');
      }
    }
  }
  for (const p of s.petitions.filter((q) => q.country === c.id && q.status === 'esperando')) {
    const key = `p${p.id}`;
    out.push({ key, kind: 'subdito', name: p.name, title: `${p.trade} de ${p.place}`, age: 0, traits: [], loyalty: null, ambition: p.text, avatar: p.avatar, talks: count(key), possessed: poss(key) });
  }
  return out;
}

function personOf(c: Country, key: string): CourtPerson {
  const p = peopleOf(c).find((x) => x.key === key);
  if (!p) {
    const old = ts().petitions.find((q) => `p${q.id}` === key && q.country === c.id);
    if (old) return { key, kind: 'subdito', name: old.name, title: `${old.trade} de ${old.place}`, age: 0, traits: [], loyalty: null, ambition: old.text, avatar: old.avatar, talks: 0 };
    throw new WorldError('Esa persona ya no está en la corte.');
  }
  return p;
}

function messages(country: number, key: string): TalkMsg[] {
  const row = db.prepare('SELECT data FROM court_talk WHERE country = ? AND person = ?').get(country, key) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as TalkMsg[]) : [];
}
function saveMessages(country: number, key: string, m: TalkMsg[]) {
  db.prepare('INSERT OR REPLACE INTO court_talk (country, person, data) VALUES (?, ?, ?)').run(country, key, JSON.stringify(m.slice(-80)));
}

// --- Avisos a las ventanas abiertas (los pone realtime) ---
type Notify = (country: number, key: string) => void;
let notifyKing: Notify = () => {};
let notifyMaster: Notify = () => {};
export function onTalkUpdate(king: Notify, master: Notify) {
  notifyKing = king;
  notifyMaster = master;
}

const thinking = new Set<string>();
const lastSay = new Map<string, number>();

function countryOfUser(userId: string): Country {
  const c = countryList().find((x) => x.ownerId === userId);
  if (!c) throw new WorldError('No tienes reino.');
  return c;
}

export function talkView(userId: string): TalkView {
  const c = countryOfUser(userId);
  const s = ts();
  return {
    people: peopleOf(c),
    petitions: s.petitions.filter((p) => p.country === c.id && p.year >= year() - 1),
    letters: s.letters.filter((l) => l.country === c.id).slice(-30).reverse(),
    requests: s.requests.filter((r) => r.country === c.id && r.status === 'pending'),
    ai: false,
    year: year(),
    pendingLife: lifePending(c.id),
  };
}
export async function talkViewAsync(userId: string): Promise<TalkView> {
  const v = talkView(userId);
  v.ai = await ollamaAlive().catch(() => false);
  return v;
}

export function talkThread(userId: string, key: unknown): TalkThread {
  const c = countryOfUser(userId);
  return threadOf(c, String(key ?? ''));
}
function threadOf(c: Country, key: string): TalkThread {
  const person = personOf(c, key);
  const m = messages(c.id, key);
  const last = m.at(-1);
  return { person, messages: m, waiting: thinking.has(`${c.id}:${key}`) || (!!person.possessed && last?.from === 'rey') };
}

/** El rey dice algo; la respuesta llega después (IA, Máster o frases preparadas). */
export function talkSay(userId: string, key: unknown, text: unknown): TalkThread {
  const c = countryOfUser(userId);
  const k = String(key ?? '');
  const person = personOf(c, k);
  const t = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 600);
  if (t.length < 2) throw new WorldError('Decidle algo, majestad.');
  const now = Date.now();
  if (now - (lastSay.get(userId) ?? 0) < 2500) throw new WorldError('Despacio, majestad: dejad que os respondan.');
  if (thinking.has(`${c.id}:${k}`)) throw new WorldError(`${person.name} aún está pensando qué responder.`);
  const m = messages(c.id, k);
  const thisYear = m.filter((x) => x.from === 'rey' && x.year === year()).length;
  if (thisYear >= 40) throw new WorldError(`${person.name} se inclina: «Majestad, ya me habéis dicho mucho este año. Dejadme cumplirlo».`);
  lastSay.set(userId, now);
  m.push({ from: 'rey', text: t, at: now, year: year() });
  saveMessages(c.id, k, m);
  if (person.possessed) {
    notifyMaster(c.id, k);
    return threadOf(c, k);
  }
  thinking.add(`${c.id}:${k}`);
  void answer(c, person, m).finally(() => {
    thinking.delete(`${c.id}:${k}`);
    notifyKing(c.id, k);
    notifyMaster(c.id, k);
  });
  return threadOf(c, k);
}

// --- La voz de cada uno ---

const PLAN_WORDS = ['ninguna', 'oro', 'regalo', 'favor', 'perdon', 'nombrar', 'tierras', 'boda', 'destituir', 'ejecutar', 'guerra', 'ley', 'impuesto', 'obra', 'reclutar', 'marchar', 'pacto', 'intriga', 'fiesta', 'ceremonia', 'limosna'] as const;
const target = { a_quien: z.string(), donde: z.string(), reino: z.string(), oro: z.number(), detalle: z.string() };
const replySchema = z.object({
  reply: z.string(),
  trato: z.object({ respeto: z.number(), afecto: z.number(), miedo: z.number() }),
  recuerdo: z.string(),
  pide: z.object({ que: z.enum(['ninguna', 'oro', 'nombrar', 'favor', 'tierras', 'boda', 'perdon', 'regalo']), resumen: z.string(), ...target }),
  ordenes: z.array(z.object({ que: z.enum(PLAN_WORDS), resumen: z.string(), ...target })),
  consejo: z.object({ que: z.enum(PLAN_WORDS), titulo: z.string(), porque: z.string(), ...target }),
});

function knowledge(c: Country, p: CourtPerson): string {
  const s = worldState();
  const ctx = buildRealmContext(c);
  const lines: string[] = [];
  if (p.kind === 'consejero') {
    const x = courtOf(c).council.find((q) => `c${q.id}` === p.key);
    if (x?.role === 'treasurer') lines.push(`Sabes las cuentas: tesoro ${ctx.gold} de oro, ingresos ${ctx.income} al año.`);
    if (x?.role === 'marshal') lines.push(`Conoces el ejército: ${ctx.men} hombres (${ctx.regiments.map((r) => `${r.name}, ${r.men}`).join('; ') || 'sin unidades'}). Guerras: ${ctx.wars.map((w) => w.name).join(', ') || 'ninguna'}.`);
    if (x?.role === 'bishop') {
      const ch = churchView(c.id);
      lines.push(`Conoces la fe: ${ch.authority.faith}, ${ch.authority.title} ${ch.authority.leader}, favor ${ch.favor} (${ch.standing}).`);
    }
    if (x?.role === 'spymaster') {
      const known = ts().plots.filter((q) => q.country === c.id && q.known && q.status === 'tramando');
      lines.push(known.length ? `SECRETO QUE SABES: ${known.map((q) => `${q.leaderName} trama ${PLOT_AIMS[q.aim]}`).join('; ')}. Puedes contárselo al rey si te pregunta o si eres leal.` : 'No sabes de ninguna conspiración en la corte ahora mismo.');
      const disloyal = courtOf(c).council.filter((q) => q.loyalty < 35 && q.id !== x.id);
      if (disloyal.length) lines.push(`Sospechas de: ${disloyal.map((q) => q.name).join(', ')}.`);
    }
    if (x?.role === 'chancellor') lines.push(`Conoces la diplomacia: ${ctx.relations.filter((r) => Math.abs(r.value) >= 30).map((r) => `${r.name} (${r.value > 0 ? 'amigo' : 'enemigo'})`).join(', ') || 'relaciones tibias con todos'}.`);
    if (x?.feud) {
      const f = courtOf(c).council.find((q) => q.id === x.feud);
      if (f) lines.push(`Odias a ${f.name}, otro consejero.`);
    }
    const mine = ts().plots.find((q) => q.country === c.id && q.leader === p.key && q.status === 'tramando');
    if (mine) lines.push(`SECRETO TUYO: estás conspirando para ${PLOT_AIMS[mine.aim]}. No lo confieses nunca salvo que el rey te acorrale de verdad; si te pregunta, disimula.`);
  }
  if (p.kind === 'heredero') lines.push(`Eres hijo del rey. ${p.persona ?? ''} Hablas a tu padre o madre con respeto, pero con tus propias ideas, miedos y ganas de demostrar tu valía.`);
  if (p.kind === 'bufon') lines.push('Eres el bufón: el único que puede decirle verdades incómodas al rey, con chistes, rimas y descaro, sin pasarte tanto como para que te azoten. Sabes los chismes de palacio.');
  if (p.kind === 'subdito') {
    const pet = ts().petitions.find((q) => `p${q.id}` === p.key);
    if (pet) lines.push(`Eres un súbdito humilde (${pet.trade} de ${pet.place}) que viene a pedir: ${pet.text}. Hablas con mucha reverencia y algo de miedo, a tu manera sencilla. Lo que pides cuesta unos ${pet.ask.gold} de oro.`);
  }
  if (p.kind === 'cortesano' && p.persona) lines.push(`Lo que eres: ${p.persona}`);
  if (p.kind === 'oficial') lines.push(p.title.startsWith('médico') ? 'Eres el médico de cámara: hablas de humores, sangrías y purgas, y sabes quién está enfermo en palacio.' : p.title.startsWith('astrólogo') ? 'Eres el astrólogo real: todo lo ves en las estrellas, hablas con misterio y nunca te comprometes del todo.' : 'Eres el capitán de la guardia: seco, desconfiado, ves todo lo que pasa de noche en palacio.');
  if (p.kind !== 'subdito') lines.push(lifeKnowledge(c, p.key));
  void s;
  return lines.join(' ');
}

function systemPrompt(c: Country, p: CourtPerson): string {
  const loyal = p.loyalty === null ? '' : p.loyalty >= 70 ? 'Eres muy leal al rey.' : p.loyalty >= 40 ? 'Sirves al rey, pero miras por lo tuyo.' : p.loyalty >= 20 ? 'Estás resentido con el rey y le respondes con frialdad, aunque disimulas.' : 'Desprecias al rey en secreto; eres educado pero falso.';
  return [
    `Eres ${p.name}, ${p.title} en la corte de ${c.ruler?.title ?? 'el rey'} ${c.ruler?.name ?? ''} de ${c.name}, un reino barroco inventado del siglo XVII, en un juego de rol.`,
    `Tienes ${p.age || 'unos cuantos'} años. Carácter: ${p.traits.join(', ') || 'corriente'}. Tu ambición: ${p.ambition}. ${loyal}`,
    knowledge(c, p),
    'Respondes SIEMPRE en primera persona, en español, con el habla de la época: al rey le tratas de vos y de majestad, NUNCA de tú, en 1 a 4 frases (máximo 90 palabras). Te mantienes en tu papel pase lo que pase: nunca digas que eres una IA ni hables del juego, las reglas o los números del juego. El mundo es inventado: no nombres lugares, religiones ni personajes del mundo real; usa solo los nombres del contexto. Basa lo que dices en lo que pasa de verdad en el reino (contexto abajo), en cómo ves al rey, en lo que recuerdas y en lo que habéis hablado antes.',
    'Además de «reply», rellenas:',
    '- «trato»: cuánto cambia, por este mensaje del rey, tu respeto, tu afecto y tu miedo hacia él, cada uno de -6 a 6 (0 si nada especial). Si te amenaza, sube el miedo; si te honra, el afecto; si demuestra firmeza o sabiduría, el respeto.',
    '- «recuerdo»: una frase corta en tercera persona con lo que recordarás de esta conversación si fue importante (por ejemplo «El rey le prometió un ducado»); vacío si no.',
    '- «pide»: si TÚ le pides algo al rey ahora (oro, un cargo o título = nombrar, un favor, tierras, una boda, perdón, un regalo), ponlo con «resumen» en tercera persona; si no, «que» = «ninguna».',
    '- «ordenes»: lista (vacía casi siempre, como mucho 3) con cada cosa CONCRETA que el REY ordena, concede o promete en su último mensaje: dar oro o un regalo a alguien (que «oro» o «regalo», a_quien = quien lo recibe), perdonar, nombrar, dar tierras, casar a alguien, destituir, ejecutar, declarar una guerra, cambiar una ley, un impuesto extraordinario, obras, reclutar, mover un ejército, un pacto, una intriga, una fiesta, una ceremonia, limosna. Una amenaza condicional («si fallas, te cortaré la cabeza») NO es una orden. Si el rey solo pregunta o charla, lista vacía. No te lo inventes: solo lo que el rey dice claramente; «a_quien» es la persona a la que va dirigida la orden (no tú, salvo que sea para ti).',
    '- «consejo»: si te parece oportuno, propón tú UN plan concreto que el rey podría aceptar con un botón (ley, impuesto, obra, reclutar, pacto, intriga, fiesta, ceremonia, limosna, regalo a alguien, destituir a alguien, guerra, boda), con «titulo» corto y «porque» en tu voz. Solo si encaja con tu cargo, tu facción y lo que pasa; casi siempre «ninguna».',
    'En «a_quien», «donde» y «reino» usa EXACTAMENTE los nombres de la lista; «oro» es la cantidad (0 si no hay); «detalle» precisa qué (por ejemplo «impuestos bajos», «mercado», «caballería 300», «sobornar», «torneo», «ruta comercial», o el título que se da).',
    planVocabulary(c),
    `CONTEXTO DEL REINO:\n${realmContextText(buildRealmContext(c)).slice(0, 3200)}`,
    'Responde solo con el JSON.',
  ].join('\n');
}

async function answer(c: Country, p: CourtPerson, m: TalkMsg[]) {
  const history = m.slice(-14).map((x) => `${x.from === 'rey' ? 'EL REY' : x.from === 'narrador' ? 'NARRADOR' : p.name.toUpperCase()}: ${x.text}`).join('\n');
  let reply = '';
  let canned = false;
  let out: z.infer<typeof replySchema> | null = null;
  try {
    if (!(await ollamaAlive())) throw new Error('sin IA');
    out = await ollamaJson(replySchema, systemPrompt(c, p), `CONVERSACIÓN (lo último es lo que te acaba de decir el rey):\n${history}\n\nResponde como ${p.name}.`, c.id, 180_000);
    reply = out.reply.replace(/\s+/g, ' ').trim().slice(0, 700);
    if (reply.length < 3) throw new Error('vacío');
  } catch {
    reply = cannedReply(c, p, m.at(-1)?.text ?? '');
    canned = true;
    out = null;
  }
  const all = messages(c.id, p.key);
  all.push({ from: 'personaje', text: reply, at: Date.now(), year: year(), canned: canned || undefined });
  saveMessages(c.id, p.key, all);
  if (!out) return;
  try {
    consequences(c, p, out, m.at(-1)?.text ?? '');
  } catch (err) {
    console.error('[corte] consecuencias', err);
  }
}

/** Lo que deja la conversación: cómo le mira, lo que pide, lo que manda el rey y lo que aconseja. */
/** Palabras que tiene que haber dicho el rey para que una orden suya cuente (la IA a veces se equivoca de tipo). */
const ORDER_WORDS: Record<string, RegExp> = {
  oro: /oro|ducad|dinero|moneda|bolsa|pag|escud|doblon/, regalo: /regal|oro|joya|anillo|caballo|obsequ|premi/, favor: /favor|ayud|concedo|permiso|os doy|tendreis|tendréis/,
  perdon: /perdon|absuelv|indult|olvid/, nombrar: /nombr|cargo|titul|conde|duque|marques|baron|caballer|gobernador|capitan|ascend/,
  tierras: /tierra|senori|feudo|ducado|condado|provincia|castillo|villa/, boda: /boda|casa|casar|matrimon|despos|prometid|esposa|marido/,
  destituir: /destitu|apart|cese|desped|echa|fuera|retir|expuls|quit/, ejecutar: /ejecut|cabeza|cadalso|horca|verdugo|matad|que muera|decapit|hoguera/,
  guerra: /guerra|atac|invad|declar/, ley: /impuest|ley|leva|tolera|estrict|ortodox|tribut|decret/, impuesto: /impuest|tribut|recaud|contribuc/,
  obra: /constru|levant|edific|obra|mercado|cuartel|templo|iglesia|fortalez|muralla|puerto/, reclutar: /reclut|leva|soldad|tropa|hombres|infanter|caball|artill|picas/,
  marchar: /march|mov|avanz|envi|mand|lleva/, pacto: /pacto|alianza|tratado|ruta|comerci|paz|embaj/, intriga: /espi|sobor|intrig|difam|sembr|agente|copla/,
  fiesta: /fiesta|banquete|torneo|celebr|baile|justa/, ceremonia: /procesi|misa|ceremon|tedeum|rez/, limosna: /limosna|pan|pobre|caridad|hambre|grano|trigo/,
};
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function consequences(c: Country, p: CourtPerson, out: z.infer<typeof replySchema>, said: string) {
  const who = `${p.name}, ${p.title}`;
  const k = (n: number) => Math.max(-6, Math.min(6, Math.round(n || 0)));
  if (p.kind === 'subdito') {
    // Un súbdito no forma parte de la corte: lo que pide va por la audiencia.
    return;
  }
  const d = { respect: k(out.trato.respeto), affection: k(out.trato.afecto), fear: k(out.trato.miedo) };
  const memo = out.recuerdo.trim();
  if (d.respect || d.affection || d.fear || memo) touchRel(c, p.key, d, memo || undefined);
  const notes: string[] = [];
  // 1. Lo que el rey ordena o concede en este mensaje: se hace ya o va a la Mesa.
  let kingDid = '';
  const heard = plain(said);
  for (const o of (out.ordenes ?? []).slice(0, 3)) {
    if (o.que === 'ninguna') continue;
    // Si el rey no ha dicho nada parecido, la IA se ha liado: no cuenta.
    if (ORDER_WORDS[o.que] && !ORDER_WORDS[o.que].test(heard)) continue;
    const plan = planFromWords(c, { que: o.que, a_quien: o.a_quien, donde: o.donde, reino: o.reino, oro: o.oro, detalle: o.detalle }, relKey(c, p.key));
    if (plan) {
      try {
        const r = decidePlan(c, relKey(c, p.key), who, plan, o.resumen.trim().slice(0, 300));
        notes.push(r.text);
        kingDid = plan.kind;
      } catch (err) {
        notes.push(`✗ ${err instanceof WorldError ? err.message : 'No se pudo hacer.'}`);
      }
    } else if (o.resumen.trim()) {
      // Una promesa que no es nada concreto: no va a la Mesa, pero se le queda grabada.
      touchRel(c, p.key, { affection: 2 }, o.resumen.trim().slice(0, 150));
      notes.push(`✍ ${p.name} se queda con vuestra palabra: «${o.resumen.trim().slice(0, 150)}».`);
    }
  }
  // 2. Lo que pide: se le pone al rey delante con dos botones.
  if (out.pide.que !== 'ninguna' && out.pide.que !== kingDid) {
    const plan = planFromWords(c, { que: out.pide.que, a_quien: out.pide.a_quien || p.name, donde: out.pide.donde, reino: out.pide.reino, oro: out.pide.oro, detalle: out.pide.detalle }, relKey(c, p.key));
    if (plan) {
      const o = offer(c, relKey(c, p.key), who, 'peticion', plan, out.pide.resumen.trim() || `${p.name} os pide algo.`);
      if (o) notes.push(`📜 ${p.name} os pide: ${o.title}. Respondedle con los botones.`);
    }
  }
  // 3. Lo que aconseja: un plan con botón.
  if (out.consejo.que !== 'ninguna' && out.consejo.que !== kingDid) {
    const plan = planFromWords(c, { que: out.consejo.que, a_quien: out.consejo.a_quien, donde: out.consejo.donde, reino: out.consejo.reino, oro: out.consejo.oro, detalle: out.consejo.detalle }, relKey(c, p.key));
    if (plan) {
      const o = offer(c, relKey(c, p.key), who, 'consejo', plan, out.consejo.porque.trim() || out.consejo.titulo.trim());
      if (o) notes.push(`💡 ${p.name} os propone: ${o.title}.`);
    }
  }
  for (const n of notes) narrate(c, p.key, n);
  worldState().save();
}

function cannedReply(c: Country, p: CourtPerson, said: string): string {
  const s = said.toLowerCase();
  const ctx = buildRealmContext(c);
  const r = Math.random;
  const fallback = [
    'Lo pensaré con calma, majestad, y os daré mi parecer.',
    'Como mandéis, majestad. Aunque permitidme meditarlo esta noche.',
    'Vuestras palabras me honran, majestad. Haré lo que esté en mi mano.',
  ];
  if (p.kind === 'bufon') {
    return pick(r, [
      `¡Ay, majestad! Me preguntáis a mí, que tengo cascabeles en la cabeza… ${ctx.gold < 200 ? 'aunque más suenan mis cascabeles que vuestras arcas' : 'y aun así suenan menos que vuestras arcas llenas'}.`,
      `Dicen en las cocinas que ${ctx.wars.length ? `${ctx.wars[0].name} os teme más a vos que al hambre` : 'el reino está tan tranquilo que hasta los ratones se aburren'}. ¡Ja!`,
      'Un rey sabio escucha al loco; un rey loco no escucha a nadie. ¿Cuál sois hoy, majestad?',
    ]);
  }
  if (p.kind === 'subdito') {
    return pick(r, ['Perdonad, majestad, que no sé hablar bien delante de tanto señor… Solo os pido justicia para los míos.', 'Dios os guarde, majestad. Mi gente no pide mucho, solo poder vivir.', 'Si vuestra majestad me concede esto, rezaré por vos todos los días de mi vida.']);
  }
  if (/oro|dinero|tesor|impuest/.test(s)) return `Majestad, el tesoro guarda ${ctx.gold} de oro y entran unos ${ctx.income} al año. ${ctx.gold < 200 ? 'Andamos justos: yo no gastaría.' : 'Hay margen, si el gasto lo merece.'}`;
  if (/guerra|ejército|ejercito|soldad|batalla|atac/.test(s)) return ctx.wars.length ? `Estamos en guerra con ${ctx.wars.map((w) => w.name).join(' y ')}, majestad, y tenemos ${ctx.men} hombres en armas. Prudencia, y no dividáis las fuerzas.` : `No hay guerra, majestad, y tenemos ${ctx.men} hombres. Si buscáis una, que sea con razón y con aliados.`;
  if (/trai|conspir|leal|confi/.test(s)) return p.loyalty !== null && p.loyalty < 35 ? '¿Traición, majestad? Qué cosas decís… Yo siempre os he servido. (Le tiembla un poco la voz.)' : 'Os soy leal, majestad. Y si alguien en esta corte no lo es, mis ojos están abiertos.';
  if (/dios|fe|rez|templo|iglesia/.test(s)) return 'La fe sostiene al reino, majestad. Un gesto de piedad nunca sobra.';
  if (/hered|hijo|hija|suces|boda|cas/.test(s)) return 'La sucesión es lo más importante, majestad: una buena boda vale más que diez batallas.';
  return pick(r, fallback);
}

/** Para la vida de la corte: algo importante que decide el Máster. */
export function toMesa(c: Country, p: { key: string; name: string; title: string }, kind: CourtRequestKind, text: string, effect: CourtEffect, onReject: CourtEffect, source: CourtRequest['source'], extra?: { plan?: PlanSpec; offer?: number; effects?: string[] }) {
  const person = { key: p.key, kind: 'cortesano', name: p.name, title: p.title, age: 0, traits: [], loyalty: null, ambition: '', avatar: randomAvatar(Math.random), talks: 0 } as CourtPerson;
  propose(c, person, kind, text, effect, onReject, source, extra);
}
export function courtLetter(c: Country, from: string, title: string, text: string) {
  letter(c, from, title, text);
  worldState().save();
  notifyKing(c.id, '');
}
/** Una línea del narrador en la conversación con alguien. */
export function narrate(c: Country, key: string, text: string) {
  const k = /^h:/.test(key) ? `h${(c.ruler?.heirs ?? []).findIndex((h) => `h:${h.name}` === key)}` : key;
  if (k === 'h-1') return;
  const m = messages(c.id, k);
  m.push({ from: 'narrador', text, at: Date.now(), year: year() });
  saveMessages(c.id, k, m);
  notifyKing(c.id, k);
}
export function notifyCourt(c: Country, key = '') {
  notifyKing(c.id, /^h:/.test(key) ? '' : key);
}

function propose(c: Country, p: CourtPerson, kind: CourtRequestKind, text: string, effect: CourtEffect, onReject: CourtEffect, source: CourtRequest['source'], extra?: { plan?: PlanSpec; offer?: number; effects?: string[] }) {
  const s = ts();
  if (extra?.plan) {
    s.requests.push({ id: s.nextRequest++, country: c.id, person: p.key, who: p.title ? `${p.name}, ${p.title}` : p.name, kind, text, effect, onReject, status: 'pending', year: year(), source, plan: extra.plan, offer: extra.offer, effects: extra.effects });
    worldState().save();
    notifyMaster(c.id, p.key);
    return;
  }
  const open = s.requests.find((r) => r.country === c.id && r.person === p.key && r.status === 'pending' && r.source === source && !r.plan);
  if (open) {
    open.kind = kind === 'favor' && open.kind !== 'favor' ? open.kind : kind;
    open.text = open.text === text ? text : `${open.text} · ${text}`.slice(-600);
    open.effect = { ...open.effect, gold: (open.effect.gold ?? 0) + (effect.gold ?? 0) || undefined, loyalty: (open.effect.loyalty ?? 0) + (effect.loyalty ?? 0) || undefined };
  } else {
    s.requests.push({ id: s.nextRequest++, country: c.id, person: p.key, who: `${p.name}, ${p.title}`, kind, text, effect, onReject, status: 'pending', year: year(), source });
  }
  worldState().save();
  notifyMaster(c.id, p.key);
}

// --- Audiencias de súbditos ---

const ASKS: { text: (place: string) => string; gold: number; contentment: number }[] = [
  { text: (pl) => `El granizo ha arrasado la cosecha en ${pl}. Pedimos trigo para pasar el invierno.`, gold: 60, contentment: 6 },
  { text: (pl) => `El puente de ${pl} se cayó con la crecida y los carros no pasan. Pedimos que se levante de nuevo.`, gold: 90, contentment: 5 },
  { text: (pl) => `Unos bandidos asaltan los caminos de ${pl}. Pedimos soldados que los persigan.`, gold: 70, contentment: 6 },
  { text: () => 'Mi marido murió en vuestra guerra y me ha dejado con cuatro hijos. Pido una pensión de viuda.', gold: 30, contentment: 3 },
  { text: (pl) => `El señor de ${pl} nos cobra el doble de lo debido. Pedimos justicia del rey.`, gold: 20, contentment: 7 },
  { text: () => 'He inventado una máquina que muele el doble de grano. Pido dinero para construirla.', gold: 120, contentment: 4 },
  { text: (pl) => `Hay peste en un barrio de ${pl}. Pedimos médicos y que no nos cierren las puertas de la ciudad.`, gold: 80, contentment: 6 },
  { text: (pl) => `Queremos celebrar la fiesta del patrón de ${pl} y no hay con qué. Pedimos ayuda para la fiesta.`, gold: 40, contentment: 5 },
  { text: () => 'Mi hijo está preso por cazar un conejo en tierras del rey. Pido su perdón.', gold: 0, contentment: 3 },
  { text: (pl) => `El pozo de ${pl} está envenenado o embrujado, nadie lo sabe. Pedimos uno nuevo.`, gold: 50, contentment: 5 },
  { text: (pl) => `Los gremios de ${pl} no dejan trabajar a los forasteros. Pedimos que el rey abra el mercado.`, gold: 0, contentment: 4 },
  { text: () => 'Traigo una carta de mi señor, que pide permiso para casar a su hija con un caballero extranjero.', gold: 0, contentment: 2 },
];

function newPetitions(s: TalkState, y: number) {
  const st = worldState();
  for (const c of countryList()) {
    if (!c.ownerId || !c.ruler) continue;
    const own = [...st.provinces.values()].filter((p) => p.countryId === c.id);
    if (!own.length) continue;
    const n = 2 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const r = Math.random;
      const prov = pick(r, own);
      const ask = pick(r, ASKS);
      const trade = pick(r, PETITION_TRADES);
      const female = /a$|viuda|boticaria|molinera|tejedora/.test(trade);
      const av = randomAvatar(r);
      av.parts.headwear = r() < 0.6 ? 0 : 2;
      av.parts.jewelry = 0;
      av.parts.cape = 0;
      av.parts.item = 0;
      if (female) av.parts.beard = 0;
      s.petitions.push({
        id: s.nextPetition++, country: c.id, name: `${pick(r, female ? FIRST_F : FIRST_M)}${r() < 0.5 ? ` ${female ? 'la' : 'el'} de ${prov.city || prov.name}` : ''}`, trade, province: prov.id, place: prov.city || prov.name,
        text: ask.text(prov.city || prov.name), ask: { gold: ask.gold, contentment: ask.contentment }, avatar: av, status: 'esperando', year: y,
      });
    }
  }
}

/** El rey concede o niega una petición: pasa a la Mesa para que el Máster la confirme. */
export function judgePetition(userId: string, id: unknown, grant: unknown): string {
  const c = countryOfUser(userId);
  const s = ts();
  const p = s.petitions.find((q) => q.id === Number(id) && q.country === c.id);
  if (!p) throw new WorldError('Ese súbdito ya no espera.');
  if (p.status !== 'esperando') throw new WorldError('Ya le habéis dado vuestra respuesta.');
  const yes = grant === true;
  p.status = yes ? 'concedida' : 'negada';
  const person: CourtPerson = { key: `p${p.id}`, kind: 'subdito', name: p.name, title: `${p.trade} de ${p.place}`, age: 0, traits: [], loyalty: null, ambition: p.text, avatar: p.avatar, talks: 0 };
  propose(c, person, 'audiencia', `${yes ? 'El rey CONCEDE' : 'El rey NIEGA'}: «${p.text}»`, yes ? { gold: p.ask.gold ? -p.ask.gold : undefined, contentment: p.ask.contentment, province: p.province } : { contentment: -3, province: p.province }, {}, 'audiencia');
  const m = messages(c.id, person.key);
  m.push({ from: 'narrador', text: yes ? `Su majestad concede la petición. ${p.name} se postra y besa el suelo.` : `Su majestad niega la petición. ${p.name} se retira con la cabeza gacha.`, at: Date.now(), year: year() });
  saveMessages(c.id, person.key, m);
  worldState().save();
  return yes ? `Concedido. ${p.name} se marcha bendiciendo vuestro nombre.` : `Negado. ${p.name} se retira en silencio.`;
}

// --- Conspiraciones ---

function plotYear(s: TalkState, y: number) {
  const st = worldState();
  for (const c of countryList()) {
    if (!c.ownerId || !c.ruler) continue;
    const court = courtOf(c);
    const spy = court.council.find((x) => x.role === 'spymaster');
    for (const q of s.plots.filter((x) => x.country === c.id && x.status === 'tramando')) {
      const leader = court.council.find((x) => `c${x.id}` === q.leader);
      if (!leader) {
        q.status = 'abortada';
        continue;
      }
      q.strength = Math.min(100, q.strength + 20 + Math.round((60 - leader.loyalty) / 3) + leader.skill * 2);
      if (!q.known && spy && spy.id !== leader.id && spy.loyalty >= 45 && Math.random() < spy.skill / 14) q.known = true;
      if (q.strength >= 100) {
        q.status = 'descubierta';
        const gold = Math.round(c.treasury * (0.15 + Math.random() * 0.15));
        const effect: CourtEffect = q.aim === 'robar' ? { gold: -gold, removes: [q.leader] } : q.aim === 'deponer' ? { contentment: -8, province: null, removes: [q.leader] } : q.aim === 'vender_secretos' ? { removes: [q.leader] } : { removes: [pick(Math.random, court.council.filter((x) => x.id !== leader.id)).id].map((id) => `c${id}`) };
        const person = peopleOf(c).find((x) => x.key === q.leader)!;
        propose(c, person, 'conspiracion', `${q.leaderName} da el golpe: quiere ${PLOT_AIMS[q.aim]}. Si lo apruebas, le sale bien; si lo rechazas, le descubren a tiempo y huye.`, effect, { removes: [q.leader] }, 'conspiracion');
      }
    }
    // Nace una conspiración: un consejero muy desleal, y más si es ambicioso.
    if (!s.plots.some((x) => x.country === c.id && x.status === 'tramando')) {
      const bad = court.council.filter((x) => x.loyalty < 30).sort((a, b) => a.loyalty - b.loyalty)[0];
      if (bad && Math.random() < (bad.traits.includes('ambicioso') || bad.traits.includes('codicioso') ? 0.6 : 0.35)) {
        const aim: Plot['aim'] = bad.traits.includes('codicioso') ? 'robar' : bad.traits.includes('ambicioso') ? 'deponer' : bad.role === 'spymaster' ? 'vender_secretos' : pick(Math.random, ['robar', 'vender_secretos', 'envenenar'] as const);
        s.plots.push({ id: s.nextPlot++, country: c.id, leader: `c${bad.id}`, leaderName: bad.name, aim, text: `${bad.name} trama ${PLOT_AIMS[aim]}.`, strength: 15, known: false, status: 'tramando', year: y });
      }
    }
  }
}

function rollYear(s: TalkState) {
  const y = year();
  const first = s.year === 0;
  s.year = y;
  for (const p of s.petitions) if (p.status === 'esperando' && p.year < y) p.status = 'se_marcho';
  s.petitions = s.petitions.filter((p) => p.year >= y - 2);
  s.letters = s.letters.filter((l) => l.year >= y - 5);
  s.requests = s.requests.filter((r) => r.status === 'pending' || r.year >= y - 3);
  newPetitions(s, y);
  if (!first) plotYear(s, y);
}

// --- La Mesa ---

function letter(c: Country, from: string, title: string, text: string) {
  const s = ts();
  s.letters.push({ id: s.nextLetter++, country: c.id, from, title, text, wax: c.color || '#8a1f2b', year: year(), at: Date.now(), read: false });
}

function applyEffect(c: Country, e: CourtEffect, personKey: string): string[] {
  const st = worldState();
  const out: string[] = [];
  if (e.gold) {
    c.treasury = Math.max(0, c.treasury + e.gold);
    out.push(e.gold < 0 ? `salen ${-e.gold} de oro del tesoro` : `entran ${e.gold} de oro`);
  }
  if (e.loyalty) {
    const x = courtOf(c).council.find((q) => `c${q.id}` === personKey);
    const cu = ts().custom[c.id]?.find((q) => `x${q.id}` === personKey);
    const j = personKey === 'bufon' ? jesterOf(c) : null;
    const of = Object.values(lifeOf(c).offices).find((q) => q && `o${q.id}` === personKey);
    const t = x ?? cu ?? j ?? of;
    if (t) {
      t.loyalty = Math.max(0, Math.min(100, t.loyalty + e.loyalty));
      out.push(`lealtad ${e.loyalty > 0 ? '+' : ''}${e.loyalty}`);
    }
  }
  if (e.contentment) {
    const targets = e.province != null ? [st.provinces.get(e.province)].filter(Boolean) : [...st.provinces.values()].filter((p) => p.countryId === c.id);
    for (const p of targets) p!.happiness = Math.max(0, Math.min(100, p!.happiness + e.contentment));
    out.push(`contento ${e.contentment > 0 ? '+' : ''}${e.contentment}${e.province != null ? ` en ${st.provinces.get(e.province)?.name ?? 'su tierra'}` : ' en todo el reino'}`);
  }
  for (const key of e.removes ?? []) {
    const court = courtOf(c);
    const i = court.council.findIndex((q) => `c${q.id}` === key);
    if (i >= 0) {
      const gone = court.council[i];
      court.council.splice(i, 1);
      courtOf(c); // nombra un sustituto
      out.push(`${gone.name} deja la corte`);
    }
  }
  return out;
}

export function talkMaster(): TalkMaster {
  const s = ts();
  const rows = db.prepare('SELECT country, person, data FROM court_talk').all() as { country: number; person: string; data: string }[];
  const st = worldState();
  const threads = rows.flatMap((r) => {
    const c = st.countries.get(r.country);
    if (!c) return [];
    const m = JSON.parse(r.data) as TalkMsg[];
    let p: CourtPerson | null = null;
    try {
      p = personOf(c, r.person);
    } catch {
      return [];
    }
    const possessed = s.possessed.includes(`${c.id}:${r.person}`);
    return [{ country: c.id, countryName: c.name, key: r.person, name: p.name, title: p.title, count: m.length, last: m.at(-1) ?? null, possessed, waiting: thinking.has(`${c.id}:${r.person}`) || (possessed && m.at(-1)?.from === 'rey') }];
  }).sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0));
  const custom: Record<number, CourtPerson[]> = {};
  for (const c of countryList().filter((x) => x.ownerId)) custom[c.id] = peopleOf(c);
  return { threads, requests: s.requests.slice(-150).reverse(), plots: s.plots.slice(-60).reverse(), petitions: s.petitions.filter((p) => p.year >= year() - 1), custom };
}

export function masterThread(country: unknown, key: unknown): TalkThread {
  const c = worldState().countries.get(Number(country));
  if (!c) throw new WorldError('Ese reino no existe.');
  return threadOf(c, String(key ?? ''));
}

export function masterPossess(country: unknown, key: unknown, on: unknown) {
  const s = ts();
  const id = `${Number(country)}:${String(key)}`;
  s.possessed = s.possessed.filter((x) => x !== id);
  if (on === true) s.possessed.push(id);
  worldState().save();
}

export function masterSay(country: unknown, key: unknown, text: unknown, asNarrator: unknown) {
  const c = worldState().countries.get(Number(country));
  if (!c) throw new WorldError('Ese reino no existe.');
  const k = String(key ?? '');
  personOf(c, k);
  const t = String(text ?? '').trim().slice(0, 1200);
  if (!t) throw new WorldError('Escribe algo.');
  const m = messages(c.id, k);
  m.push({ from: asNarrator === true ? 'narrador' : 'personaje', text: t, at: Date.now(), year: year(), master: true });
  saveMessages(c.id, k, m);
  notifyKing(c.id, k);
}

export function masterDecide(p: { id?: unknown; status?: unknown; gold?: unknown; loyalty?: unknown; contentment?: unknown; note?: unknown }): string {
  const s = ts();
  const r = s.requests.find((x) => x.id === Number(p.id));
  if (!r) throw new WorldError('Esa petición no existe.');
  if (r.status !== 'pending') throw new WorldError('Ya está decidida.');
  const c = worldState().countries.get(r.country);
  if (!c) throw new WorldError('Ese reino ya no existe.');
  const ok = p.status === 'approved';
  const num = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : Math.round(Number(v)) || undefined);
  if (ok) r.effect = { ...r.effect, gold: p.gold !== undefined ? num(p.gold) : r.effect.gold, loyalty: p.loyalty !== undefined ? num(p.loyalty) : r.effect.loyalty, contentment: p.contentment !== undefined ? num(p.contentment) : r.effect.contentment };
  r.status = ok ? 'approved' : 'rejected';
  r.note = String(p.note ?? '').trim().slice(0, 600) || undefined;
  const done = applyEffect(c, ok ? r.effect : r.onReject, r.person);
  if (r.plan || r.offer !== undefined) done.push(...onMesaDecided(c, r.offer, r.plan, r.person, ok));
  if (r.source === 'conspiracion') {
    const plot = s.plots.find((q) => q.country === c.id && q.leader === r.person && q.status === 'descubierta');
    if (plot) plot.status = ok ? 'hecha' : 'abortada';
  }
  const title = r.source === 'conspiracion'
    ? ok ? '¡Traición en palacio!' : 'Una conspiración desbaratada'
    : r.source === 'audiencia' ? `Sobre la audiencia de ${r.who.split(',')[0]}` : r.source === 'plan' ? (ok ? 'El Máster da su visto bueno' : 'El Máster no lo consiente') : `Sobre lo que hablasteis con ${r.who.split(',')[0]}`;
  const name = r.who.split(',')[0];
  const pet = r.source === 'audiencia' ? s.petitions.find((q) => `p${q.id}` === r.person) : undefined;
  const granted = r.text.startsWith('El rey CONCEDE');
  if (r.source === 'audiencia') shiftEstate(c, 'pueblo', granted ? (ok ? 4 : -1) : -2, granted ? (ok ? `El rey atendió a ${r.who.split(',')[0]}` : `Lo concedido a ${r.who.split(',')[0]} no llegó`) : `El rey despidió a ${r.who.split(',')[0]} con las manos vacías`);
  const body = r.note ?? (r.source === 'conspiracion'
    ? ok ? `${r.text.split(':')[0]}. Cuando quisimos reaccionar, ya era tarde.` : `La guardia descubrió a tiempo lo que tramaba ${name}, que ha huido de la corte antes de que lo prendieran.`
    : r.source === 'audiencia'
      ? granted
        ? ok ? `Majestad: ${name} ha recibido lo que vino a pedir. En ${pet?.place ?? 'su tierra'} bendicen vuestro nombre en la misa y en la taberna.` : `Majestad: lo que concedisteis a ${name} no ha podido cumplirse; vuestros oficiales se perdieron en papeles. En ${pet?.place ?? 'su tierra'} esperan todavía.`
        : `Majestad: ${name} volvió a ${pet?.place ?? 'su tierra'} con las manos vacías. Allí se murmura.`
      : r.source === 'plan'
        ? ok ? `Majestad: «${r.text.split('. ')[0]}». Así se ha hecho.` : `Majestad: «${r.text.split('. ')[0]}» no ha podido ser. Las cosas de palacio van despacio, o no van.`
        : ok ? `Majestad: sobre lo que hablamos («${r.text}»), así se ha hecho.` : `Majestad: lo que hablamos («${r.text}») no ha podido ser. Os ruego que no me lo tengáis en cuenta.`);
  letter(c, r.source === 'conspiracion' ? 'La guardia de palacio' : r.source === 'audiencia' ? 'El secretario de audiencias' : r.who, title, `${body}${done.length ? `\n\n(${done.join(', ')}.)` : ''}`);
  worldState().save();
  notifyKing(c.id, r.person);
  return ok ? 'Aprobado: se aplica y el rey recibe la carta.' : 'Rechazado: el rey recibe la carta.';
}

export function masterLetter(country: unknown, from: unknown, title: unknown, text: unknown) {
  const c = worldState().countries.get(Number(country));
  if (!c) throw new WorldError('Ese reino no existe.');
  const t = String(text ?? '').trim().slice(0, 2000);
  if (!t) throw new WorldError('La carta está vacía.');
  letter(c, String(from ?? '').trim().slice(0, 80) || 'Un mensajero', String(title ?? '').trim().slice(0, 120) || 'Una carta', t);
  worldState().save();
  notifyKing(c.id, '');
}

export function masterCreate(p: { country?: unknown; name?: unknown; title?: unknown; persona?: unknown; traits?: unknown; loyalty?: unknown; ambition?: unknown; age?: unknown }) {
  const c = worldState().countries.get(Number(p.country));
  if (!c) throw new WorldError('Ese reino no existe.');
  const name = String(p.name ?? '').trim().slice(0, 60);
  if (name.length < 2) throw new WorldError('Ponle nombre.');
  const s = ts();
  const r = seeded(`${c.id}:x:${name}:${s.nextCustom}`);
  const av = randomAvatar(r);
  if (/^(doña|la |sor |madre )/i.test(name) || /a$/.test(name.split(' ')[0] ?? '')) av.parts.beard = 0;
  const list = (s.custom[c.id] ??= []);
  if (list.length >= 8) throw new WorldError('Esa corte ya tiene 8 cortesanos creados.');
  list.push({
    id: s.nextCustom++, name, title: String(p.title ?? '').trim().slice(0, 60) || 'cortesano', age: Math.max(5, Math.min(99, Number(p.age) || 35)),
    traits: String(p.traits ?? '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 4), loyalty: Math.max(0, Math.min(100, Number(p.loyalty ?? 60) || 60)),
    ambition: String(p.ambition ?? '').trim().slice(0, 120) || 'medrar en la corte', persona: String(p.persona ?? '').trim().slice(0, 1200), avatar: av,
  });
  worldState().save();
  notifyKing(c.id, '');
}

export function masterRemove(country: unknown, key: unknown) {
  const c = worldState().countries.get(Number(country));
  if (!c) throw new WorldError('Ese reino no existe.');
  const k = String(key ?? '');
  const s = ts();
  if (k.startsWith('x')) {
    s.custom[c.id] = (s.custom[c.id] ?? []).filter((x) => `x${x.id}` !== k);
  } else if (k.startsWith('c')) {
    applyEffect(c, { removes: [k] }, k);
  } else if (k.startsWith('p')) {
    const pet = s.petitions.find((q) => `p${q.id}` === k);
    if (pet) pet.status = 'se_marcho';
  } else throw new WorldError('A ese no se le puede echar de la corte.');
  worldState().save();
  notifyKing(c.id, '');
}

export function readLetter(userId: string, id: unknown) {
  const c = countryOfUser(userId);
  const l = ts().letters.find((x) => x.id === Number(id) && x.country === c.id);
  if (l && !l.read) {
    l.read = true;
    worldState().save();
  }
}

/** Para la burbuja de pendientes: cartas sin leer y súbditos esperando. */
export function talkPending(countryId: number): { letters: number; petitions: number } {
  const s = ts();
  return {
    letters: s.letters.filter((l) => l.country === countryId && !l.read).length,
    petitions: s.petitions.filter((p) => p.country === countryId && p.status === 'esperando').length,
  };
}

/** Al empezar el servidor: que exista el estado y el año esté al día. */
export function ensureTalkYear() {
  ts();
}

