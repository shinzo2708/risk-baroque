// Rol de foro: la historia escrita de cada reino (fundación, guerras, tratados,
// rivales, dinastía, mercenarios, regimientos y personajes), la acción libre de
// cada turno que resuelve el Máster con efectos rápidos y una crónica narrada,
// el informe de inteligencia de cada año y la ficha de nación.
import { record } from './activity.js';
import {
  ACHIEVEMENTS,
  armySize,
  armyUpkeep,
  CULTURES,
  DEFAULT_LAWS,
  LAWS,
  emptyUnits,
  fleetUpkeep,
  provinceAreas,
  provinceIncome,
  RELIGIONS,
  SHIP_TYPES,
  TREATY_KINDS,
  UNIT_BLOCK,
  UNIT_TYPES,
  type Army,
  type Country,
  type IntelReport,
  type Lore,
  sceneDef,
  type MasterAction,
  type MasterEffects,
  type MasterRow,
  type NationSheet,
  type Notable,
  type TurnAction,
} from '@risk/shared';
import { db } from './db.js';
import { addSnapshotHook, WorldError, worldState } from './world.js';
import { rng } from './worldgen.js';
import { atWarWith, diplomacyState, masterRelation, masterWarState, relation, treatiesBetween } from './diplomacy.js';
import { analyzeAction } from './autoMaster.js';
import { addMarks, applyMigration, sanitizeScenes } from './marks.js';
import { activeProvider, analysisInput, analyzeWithFallback, rulesProvider, type AnalysisOutput } from './analysisProvider.js';
import { courtOf } from './court.js';
import { addFavor, churchView, powers as powersState, reputation as reputationOf } from './powers.js';
import { discoverMotive } from './objectives.js';
import type { YearLog } from './gazette.js';

db.exec(`
  CREATE TABLE IF NOT EXISTS turn_actions (country INTEGER NOT NULL, year INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (country, year));
  CREATE TABLE IF NOT EXISTS intel_reports (country INTEGER NOT NULL, year INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (country, year));
`);

type Data = ReturnType<typeof worldState>['data'] & { lore?: Record<string, Lore>; nextMercId?: number };
type UnitId = 'levies' | 'infantry' | 'cavalry' | 'artillery';

type StoredAction = MasterAction;

const st = () => {
  const s = worldState();
  const data = s.data as Data;
  data.lore ??= {};
  data.nextMercId ??= 1;
  return { ...s, data };
};
const year = () => worldState().data.turn?.year ?? 0;
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, max) : '');
const fmt = (n: number) => Math.round(n).toLocaleString('es-ES');
const UNIT_NAME: Record<UnitId, string> = { levies: 'levas', infantry: 'infantería', cavalry: 'caballería', artillery: 'artillería' };

// ---------------------------------------------------------------------------
// Plantillas de la historia
// ---------------------------------------------------------------------------

const DYNASTIES = ['Valdeorras', 'Altamira', 'Montenegro', 'Peñafiel', 'Villahermosa', 'Benavente', 'Lemos', 'Monterrey', 'Santisteban', 'Oropesa', 'Castrojeriz', 'Albornoz', 'Trastámara del Norte', 'Aguilafuerte', 'Torrelobatón', 'Castañar', 'Sotomayor', 'Valderrobres', 'Miraflores', 'Belmonte'];
const FOUNDERS = ['Aldemar', 'Ordoño', 'Fruela', 'Gundisalvo', 'Wamba', 'Teodomiro', 'Ramiro', 'Sisebuto', 'Adosinda', 'Munia', 'Bermudo', 'Odoario', 'Egilona', 'Froila', 'Recaredo', 'Hermesinda'];
const EPITHETS = ['el Fundador', 'el Grande', 'Mano de Hierro', 'el Pastor', 'la Reina Loba', 'el Tuerto', 'el Bendito', 'el Usurpador', 'Barba de Ceniza', 'el Constructor', 'el Navegante', 'el Viejo'];
const RIVERS = ['Albar', 'Sorbe', 'Duratón', 'Garona Negra', 'Valcárcel', 'Jalón', 'Riaza', 'Tormes Chico', 'Arlanza', 'Esla Viejo', 'Cega', 'Pisuerga Alto'];
const WAR_NAMES = ['la Guerra de las Campanas', 'la Guerra de la Sal', 'la Guerra de los Dos Obispos', 'la Guerra de las Lanzas Rotas', 'la Guerra del Vado Rojo', 'la Guerra de la Novia Robada', 'la Guerra del Trigo', 'la Guerra de las Siete Torres', 'la Guerra de los Mil Ahorcados', 'la Guerra del Estandarte Perdido', 'la Guerra de la Lluvia', 'la Guerra del Peaje'];
const WAR_CAUSES = [
  'por un peaje en un puente que ninguno de los dos quiso pagar',
  'cuando un embajador de {B} fue devuelto a su señor sin orejas',
  'por la herencia de un condado fronterizo que los dos reclamaban',
  'después de que una boda real terminara a cuchilladas en el banquete',
  'por el control de las minas de sal de la frontera',
  'porque los sacerdotes de los dos reinos se maldijeron mutuamente',
  'por unas reses robadas que acabaron costando diez mil vidas',
];
const WAR_ENDS_WIN = [
  '{A} ganó la guerra y se quedó con media frontera y con el orgullo de {B}',
  'terminó con los estandartes de {B} colgados en la catedral de {capital}',
  '{A} venció, pero la victoria salió tan cara que aún se pagan sus deudas',
];
const WAR_ENDS_LOSE = [
  '{A} la perdió, y en {capital} todavía se juran venganzas en las bodas',
  'terminó con las tropas de {B} acampadas a la vista de {capital} y una paz humillante',
  '{A} la perdió en una sola tarde de lluvia y barro que los cronistas prefieren no contar',
];
const WAR_ENDS_DRAW = [
  'nadie la ganó: la frontera quedó donde estaba y los cementerios, llenos',
  'acabó por puro agotamiento, cuando ya no quedaban hombres ni trigo a ningún lado',
];
const TREATY_NAMES = ['el Tratado de {city}', 'la Paz de {city}', 'la Concordia de {city}', 'el Pacto del Puente de {city}', 'las Capitulaciones de {city}'];
const TREATY_TERMS = [
  'que garantiza el libre paso de mercaderes y peregrinos entre los dos reinos',
  'que selló una alianza contra {R} con la boda de dos infantes',
  'por el que ambos reinos se prometen ayuda si uno de ellos es atacado',
  'que repartió las pesquerías y los pastos de la frontera',
  'que todavía hoy se lee en voz alta cada vez que un rey nuevo sube al trono',
];
const FOCUS_BY_RELIGION: Record<string, string[]> = {
  catolica: ['Fe y Corona', 'Contrarreforma y misiones', 'Cruzada y caballería'],
  ortodoxa: ['Tradición imperial', 'Liturgia y autocracia', 'Monasterios y frontera'],
  reformada: ['Trabajo y Escrituras', 'Libertad de conciencia y comercio', 'Disciplina y ahorro'],
  islamica: ['Ciencia y comercio', 'La ley del Libro', 'Caravanas y astrolabios'],
  pagana: ['Los viejos dioses', 'Honor de los clanes', 'Sangre, fuego y juramento'],
};
const FOCUS_EXTRA = ['racionalismo bélico', 'soberanía de la Corona', 'mercantilismo', 'honor caballeresco', 'centralismo burocrático', 'puertos abiertos', 'tolerancia interesada', 'disciplina militar', 'mecenazgo de las artes'];
const MERC_FIRST = ['Haldor', 'Ulrico', 'Bartolomé', 'Jacobo', 'Ragnar', 'Corvino', 'Matías', 'Gerda', 'Brígida', 'Sven', 'Ottón', 'Lázaro', 'Wendel', 'Ansgar', 'Dagmar', 'Teobaldo'];
const MERC_NICK = ['el Tuerto', 'el Manco', 'Mediodedo', 'el Cojo', 'Barbanegra', 'el Carnicero', 'el Tartamudo', 'el Sordo', 'la Loba', 'el Ahorcado', 'Cien Cicatrices', 'el Rojo', 'el Calvo', 'Pelo de Lino', 'Sin Nariz', 'la Viuda'];
const MERC_COMPANY = ['Perros de Guerra', 'Cuervos Negros', 'Hijos del Trueno', 'Lanzas Rotas', 'la Compañía Gris', 'la Hermandad del Hierro', 'Lobos de Invierno', 'Hombres de la Horca', 'la Compañía del Ojo', 'Calaveras Alegres', 'la Mesnada Errante', 'Hijos de Nadie'];
const MERC_FLAVOR = [
  'han servido a cinco reyes y no han guardado lealtad a ninguno',
  'cobran por adelantado y saquean por costumbre',
  'presumen de no haber perdido nunca una bandera, ni de haber devuelto nunca un botín',
  'llegaron del norte hace diez inviernos y nadie se atreve a pedirles que se vayan',
  'pelean como demonios mientras la paga llega a tiempo',
];
const NOTABLE_FIRST_M = ['Rodrigo', 'Fadrique', 'Gaspar', 'Melchor', 'Íñigo', 'Lope', 'Baltasar', 'Tristán', 'Hernando', 'Nuño'];
const NOTABLE_FIRST_F = ['Brianda', 'Mencía', 'Leonor', 'Aldonza', 'Ximena', 'Catalina', 'Beatriz', 'Urraca', 'Inés', 'Guiomar'];
const NOTABLE_LAST = ['de Lara', 'Osorio', 'Pimentel', 'de Haro', 'Girón', 'de Acuña', 'Sarmiento', 'Fajardo', 'de Velasco', 'Coloma', 'Spínola', 'de Toledo'];
const NOTABLES: { role: [string, string]; nick: [string, string]; text: string }[] = [
  { role: ['Gran Maestre de la Artillería', 'Gran Maestra de la Artillería'], nick: ['el Sordo', 'la Sorda'], text: 'Funde los cañones del reino y los prueba en persona; dicen que oye mejor el bronce que a la gente.' },
  { role: ['banquero de la Corona', 'banquera de la Corona'], nick: ['el Prestamista', 'la Viuda de Hierro'], text: 'Media nobleza le debe dinero y la otra media se lo quiere deber.' },
  { role: ['arzobispo de {capital}', 'abadesa de {capital}'], nick: ['el Severo', 'la Santa'], text: 'Su palabra pesa más que la de muchos ministros, y lo sabe.' },
  { role: ['poeta de la corte', 'poetisa de la corte'], nick: ['Pluma de Plata', 'Pluma de Plata'], text: 'Escribe sonetos al rey por la mañana y sátiras anónimas contra él por la noche.' },
  { role: ['almirante retirado', 'almiranta retirada'], nick: ['el Ahogado', 'la Ahogada'], text: 'Sobrevivió a tres naufragios y no ha vuelto a pisar un barco. Sus consejos siguen siendo oro.' },
  { role: ['contrabandista de sal', 'contrabandista de sal'], nick: ['el Zorro', 'la Zorra'], text: 'Nadie sabe cómo cruza la frontera, pero su sal llega a todas las mesas del reino.' },
  { role: ['heredero bastardo del rey anterior', 'heredera bastarda del rey anterior'], nick: ['el Sin Tierra', 'la Sin Tierra'], text: 'Tiene sangre real, ambición de sobra y amigos en el ejército. Vigiladle.' },
  { role: ['inquisidor mayor', 'inquisidora mayor'], nick: ['el Ciego', 'la Ciega'], text: 'Ve herejes donde otros ven vecinos. Hasta el rey baja la voz cuando entra.' },
  { role: ['maestro de obras', 'maestra de obras'], nick: ['Mil Puentes', 'Mil Puentes'], text: 'Ha levantado la mitad de los puentes del reino; la otra mitad la quiere tirar y empezar de nuevo.' },
];

function pickWith(rand: () => number) {
  return <T>(a: readonly T[]): T => a[Math.floor(rand() * a.length)];
}
const fill = (t: string, v: Record<string, string>) => t.replace(/\{([\wñ]+)\}/g, (_, k) => v[k] ?? `{${k}}`);

/** Centro aproximado de un reino (media de sus provincias), para buscar vecinos. */
function countryCenters(): Map<number, { x: number; y: number }> {
  const s = worldState();
  const areas = provinceAreas(s.terrain, s.provinceMap);
  const acc = new Map<number, { x: number; y: number; n: number }>();
  for (const p of s.provinces.values()) {
    if (p.countryId === null) continue;
    const a = areas.get(p.id);
    if (!a) continue;
    const x = a.anchor % 300, y = Math.floor(a.anchor / 300);
    const v = acc.get(p.countryId) ?? { x: 0, y: 0, n: 0 };
    v.x += x;
    v.y += y;
    v.n++;
    acc.set(p.countryId, v);
  }
  return new Map([...acc].map(([id, v]) => [id, { x: v.x / v.n, y: v.y / v.n }]));
}

/** Historia nueva para un reino a partir de las plantillas. */
export function generateLore(c: Country, salt = 0): Lore {
  const s = st();
  const rand = rng((c.id * 9973 + salt * 131 + (s.data.turn?.year ?? 0)) >>> 0);
  const pick = pickWith(rand);
  const own = [...s.provinces.values()].filter((p) => p.countryId === c.id);
  const capitalProv = c.capital !== null ? s.provinces.get(c.capital) : own[0];
  const capital = capitalProv?.city || capitalProv?.name || c.name;
  const pop = own.reduce((t, p) => t + p.population, 0);
  // Vecinos por cercanía: el más cercano es el rival; el siguiente, el viejo aliado.
  const centers = countryCenters();
  const me = centers.get(c.id);
  const others = [...s.countries.values()].filter((x) => x.id !== c.id);
  if (me) others.sort((a, b) => dist(centers.get(a.id), me) - dist(centers.get(b.id), me));
  const rival = others[Math.floor(rand() * Math.min(2, others.length))];
  const friend = others.find((x) => x !== rival && x.id !== rival?.id);
  const culture = CULTURES.find((x) => x.id === c.culture)?.name ?? 'antigua';
  const religion = RELIGIONS.find((x) => x.id === c.religion)?.name ?? 'de sus mayores';
  const dynasty = `Casa de ${pick(DYNASTIES)}`;
  const founded = (s.data.turn?.year ?? 1600) - 180 - Math.floor(rand() * 320);
  const female = rand() < 0.3;
  const founder = `${pick(FOUNDERS)} ${pick(EPITHETS)}`;
  const otherProv = own.filter((p) => p.id !== capitalProv?.id);
  const prov = () => (otherProv.length ? pick(otherProv).name : capital);
  const v: Record<string, string> = { reino: c.name, capital, fundador: founder, año: String(founded), rio: `río ${pick(RIVERS)}`, A: c.name, B: rival?.name ?? 'los bárbaros del este', R: rival?.name ?? 'sus enemigos' };

  const p1 = fill(pick([
    'Corría el año {año} cuando {fundador} levantó un fuerte de piedra a orillas del {rio}. Lo que empezó como un campamento de pastores y contrabandistas acabó siendo {capital}, y de sus murallas nació {reino}.',
    'Cuentan los cronistas que {fundador} llegó a estas tierras con trescientas lanzas y una cruz de hierro, y que en el año {año} se coronó sobre el altar de {capital} sin esperar la bendición de nadie.',
    '{reino} nació de una traición: en el año {año}, {fundador}, entonces mayordomo de un rey que nadie recuerda, encerró a su señor en una torre y se hizo aclamar en la plaza de {capital}.',
    'En el año {año}, las siete villas del valle del {rio} juraron obediencia a {fundador} en el robledal de {capital}. Aquel juramento, escrito en una piel de buey que aún se guarda en la catedral, es la carta fundacional de {reino}.',
    'Los pescadores dicen que a {reino} lo fundó el mar: en el año {año} una tormenta varó la nave de {fundador} en la playa de {capital}, y allí decidió quedarse. Reinó cuarenta años.',
  ]), v);
  const dynYear = founded + 60 + Math.floor(rand() * ((s.data.turn?.year ?? 1600) - founded - 80));
  const p2 = `Desde el año ${dynYear} gobierna la ${dynasty}, que llegó al trono ${pick([
    'tras la muerte sin herederos del último rey de la casa fundadora',
    'por una boda que medio reino consideró un error y el otro medio una bendición',
    `a punta de espada, después de la Noche de los Cuchillos de ${capital}`,
    'por elección de las Cortes, cansadas de regentes y validos',
    'cuando el viejo linaje se extinguió de viruelas en un solo invierno',
  ])}. Su gente es de cultura ${culture.toLowerCase()} y su fe, la ${religion.toLowerCase()}.`;

  const wars: string[] = [];
  if (rival) {
    const warYear = dynYear + 5 + Math.floor(rand() * Math.max(10, (s.data.turn?.year ?? 1600) - dynYear - 20));
    const r = rand();
    const end = fill(pick(r < 0.4 ? WAR_ENDS_WIN : r < 0.8 ? WAR_ENDS_LOSE : WAR_ENDS_DRAW), v);
    const len = 2 + Math.floor(rand() * 12);
    wars.push(`En el año ${warYear} estalló ${pick(WAR_NAMES)} contra ${rival.name}, ${fill(pick(WAR_CAUSES), v)}. Duró ${len} años y ${end}. La batalla de ${prov()} aún se canta en las tabernas.`);
    wars.push(`Hoy la enemistad con ${rival.name} sigue viva: ${pick(['los mercaderes de un reino no pueden dormir en las posadas del otro', 'en la frontera los niños juegan a ahorcar soldados del otro bando', 'los dos reyes se envían regalos envenenados de cortesía cada Navidad', 'ningún noble de ' + c.name + ' se casaría con alguien de ' + rival.name + ' ni aunque se lo ordenara el Papa'])}.`);
  }
  if (friend) {
    const tYear = (s.data.turn?.year ?? 1600) - 10 - Math.floor(rand() * 60);
    const name = fill(pick(TREATY_NAMES), { city: capitalProv?.city || capital });
    wars.push(`Con ${friend.name}, en cambio, une a ${c.name} ${name} (${tYear}), ${fill(pick(TREATY_TERMS), v)}.`);
  }

  // Mercenarios y regimientos.
  const regular = Math.max(600, Math.min(4000, Math.round((pop * 0.002) / UNIT_BLOCK) * UNIT_BLOCK));
  const blocks = (f: number) => Math.max(UNIT_BLOCK, Math.round((regular * f) / UNIT_BLOCK) * UNIT_BLOCK);
  const gen = () => `${pick(rand() < 0.75 ? NOTABLE_FIRST_M : NOTABLE_FIRST_F)} ${pick(NOTABLE_LAST)}`;
  const regiments: Lore['regiments'] = [
    { name: pick([`Tercio Viejo de ${capital}`, `Guardia de la Corona`, `Tercio de ${capital}`]), type: 'infantry', men: blocks(0.4), general: gen() },
    { name: pick([`Lanzas de ${prov()}`, `Coraceros de ${dynasty.replace('Casa de ', '')}`, `Jinetes de ${prov()}`]), type: 'cavalry', men: blocks(0.15), general: gen() },
    { name: pick([`Leva de ${prov()}`, `Milicia de ${prov()}`, `Hermandad de ${prov()}`]), type: 'levies', men: blocks(0.35), general: gen() },
  ];
  if (pop > 900_000) regiments.push({ name: `Batería Real de ${capital}`, type: 'artillery', men: blocks(0.1), general: gen() });
  const merc = { id: s.data.nextMercId!++, name: pick(MERC_COMPANY), captain: `${pick(MERC_FIRST)} ${pick(MERC_NICK)}`, men: 200 + Math.floor(rand() * 4) * 100, armyId: null };
  const mercLine = `Entre las tropas a sueldo de la Corona destaca ${mercWith(merc.captain, merc.name)}: ${merc.men} espadas que ${pick(MERC_FLAVOR)}.`;
  const regLine = `El orgullo del ejército es su regimiento más antiguo, «${regiments[0].name}», al mando de ${regiments[0].general}; ${pick(['dicen que nunca ha retrocedido sin una orden escrita', 'lleva en su bandera los agujeros de cien balas', 'sus veteranos se reconocen por la cicatriz que todos lucen en la mejilla'])}. Junto a él forman ${andList(regiments.slice(1).map((r) => `«${r.name}»`))}.`;

  const notables: Notable[] = [];
  const used = new Set<number>();
  while (notables.length < 3) {
    const i = Math.floor(rand() * NOTABLES.length);
    if (used.has(i)) continue;
    used.add(i);
    const f = rand() < 0.4 ? 1 : 0;
    const n = NOTABLES[i];
    notables.push({ name: `${pick(f ? NOTABLE_FIRST_F : NOTABLE_FIRST_M)} ${pick(NOTABLE_LAST)}, ${n.nick[f]}`, role: fill(n.role[f], { capital }), text: n.text });
  }
  const notLine = `En la corte se habla mucho de ${andList(notables.map((n) => `${n.name} (${n.role})`), '; ')}.`;
  void female;

  const focus = `${pick(FOCUS_BY_RELIGION[c.religion] ?? ['Costumbre y Corona'])}; ${pick(FOCUS_EXTRA)}`;
  return {
    history: [p1, p2, ...wars, regLine + ' ' + mercLine, notLine].join('\n\n'),
    dynasty,
    focus,
    mercenaries: [merc],
    regiments,
    notables,
    rivals: rival ? [rival.id] : [],
    friends: friend ? [friend.id] : [],
    warEconomy: false,
    infrastructureNote: '',
  };
}

function andList(items: string[], sep = ', '): string {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(sep)} y ${items[items.length - 1]}`;
}

function dist(a: { x: number; y: number } | undefined, b: { x: number; y: number }) {
  return a ? Math.hypot(a.x - b.x, a.y - b.y) : 1e9;
}

/** La historia de un reino (se escribe la primera vez que se pide). */
export function loreOf(c: Country): Lore {
  const s = st();
  const key = String(c.id);
  if (!s.data.lore![key]) {
    s.data.lore![key] = generateLore(c);
    s.save();
  }
  return s.data.lore![key];
}

export function regenerateLore(countryId: unknown): Lore {
  const s = st();
  const c = typeof countryId === 'number' ? s.countries.get(countryId) : undefined;
  if (!c) throw new WorldError('Ese reino no existe.');
  const was = loreOf(c).armiesSpawned;
  s.data.lore![String(c.id)] = { ...generateLore(c, Math.floor(Math.random() * 1e6)), ...(was ? { armiesSpawned: true } : {}) };
  s.save();
  return s.data.lore![String(c.id)];
}

/** El admin guarda la historia editada a mano. */
export function saveLore(countryId: unknown, raw: unknown): Lore {
  const s = st();
  const c = typeof countryId === 'number' ? s.countries.get(countryId) : undefined;
  if (!c) throw new WorldError('Ese reino no existe.');
  const r = (raw ?? {}) as Partial<Lore>;
  const old = loreOf(c);
  const units = ['levies', 'infantry', 'cavalry', 'artillery'];
  const men = (n: unknown, max: number) => Math.max(0, Math.min(max, Math.round(Number(n) / UNIT_BLOCK) * UNIT_BLOCK || 0));
  const lore: Lore = {
    history: clean(r.history, 12000) || old.history,
    dynasty: clean(r.dynasty, 60) || old.dynasty,
    focus: clean(r.focus, 120),
    infrastructureNote: clean(r.infrastructureNote, 300),
    warEconomy: !!r.warEconomy,
    ...(old.armiesSpawned ? { armiesSpawned: true } : {}),
    rivals: old.rivals,
    friends: old.friends,
    mercenaries: (Array.isArray(r.mercenaries) ? r.mercenaries : old.mercenaries).slice(0, 12).map((m) => {
      const prev = old.mercenaries.find((x) => x.id === m?.id);
      return { id: prev?.id ?? st().data.nextMercId!++, name: clean(m?.name, 60) || 'Compañía sin nombre', captain: clean(m?.captain, 60) || 'un capitán sin nombre', men: men(m?.men, 20000) || UNIT_BLOCK, armyId: prev?.armyId ?? null };
    }),
    regiments: (Array.isArray(r.regiments) ? r.regiments : old.regiments).slice(0, 12).map((g) => ({
      name: clean(g?.name, 40) || 'Regimiento',
      type: (units.includes(g?.type as string) ? g!.type : 'infantry') as UnitId,
      men: men(g?.men, 20000) || UNIT_BLOCK,
      general: clean(g?.general, 50) || 'un oficial',
    })),
    notables: (Array.isArray(r.notables) ? r.notables : old.notables).slice(0, 12).map((n) => ({ name: clean(n?.name, 80) || 'Alguien', role: clean(n?.role, 80), text: clean(n?.text, 400) })),
  };
  s.data.lore![String(c.id)] = lore;
  s.save();
  return lore;
}

/** Si un reino o un rey cambian de nombre, la historia se corrige sola. */
export function renameInLore(oldName: string, newName: string) {
  if (!oldName || !newName || oldName === newName || oldName.length < 3) return;
  const s = st();
  const re = new RegExp(oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
  for (const l of Object.values(s.data.lore!)) {
    l.history = l.history.replace(re, newName);
    for (const n of l.notables) n.text = n.text.replace(re, newName);
  }
  s.save();
}

/** Un ejército licenciado que era una compañía de mercenarios: la compañía se marcha del reino. */
export function mercenaryGone(c: Country, armyId: number) {
  const l = loreOf(c);
  if (l.mercenaries.some((m) => m.armyId === armyId)) {
    l.mercenaries = l.mercenaries.filter((m) => m.armyId !== armyId);
    st().save();
  }
}

/** Al empezar la partida, los regimientos y mercenarios de la historia aparecen en la capital. */
export function spawnLoreArmies() {
  const s = st();
  for (const c of s.countries.values()) spawnFor(c);
  s.save();
}

/** Crea las tropas de la historia de un reino en su capital (una sola vez). Devuelve si lo ha hecho. */
function spawnFor(c: Country): boolean {
  const s = st();
  const armies = s.data.armies!;
  if (c.capital === null || !s.provinces.has(c.capital)) return false;
  const l = loreOf(c);
  if (l.armiesSpawned) return false;
  l.armiesSpawned = true;
  {
    for (const r of l.regiments) {
      const units = emptyUnits();
      units[r.type] = r.men;
      armies.push({ id: s.data.nextArmyId!++, countryId: c.id, province: c.capital, name: r.name.slice(0, 40), general: { name: r.general, trait: 'prudente' }, units, morale: 75 });
    }
    for (const m of l.mercenaries) {
      const units = emptyUnits();
      units.infantry = m.men;
      const a: Army = { id: s.data.nextArmyId!++, countryId: c.id, province: c.capital, name: mercArmyName(m).slice(0, 40), general: { name: m.captain, trait: 'agresivo' }, units, morale: 65 };
      if (m.armyId != null && armies.some((x) => x.id === m.armyId)) continue;
      armies.push(a);
      m.armyId = a.id;
    }
  }
  return true;
}

/**
 * Un reino que no tenía capital al empezar la partida (o que la elige después)
 * recibe las tropas de su historia en cuanto la tiene. Devuelve si las ha recibido.
 */
export function ensureLoreArmies(c: Country): boolean {
  if (!st().meta.started || c.npc) return false;
  const done = spawnFor(c);
  if (done) {
    st().save();
    console.log(`[historia] ${c.name} recibe las tropas de su historia en su capital.`);
  }
  return done;
}

/**
 * Al arrancar el servidor (una sola vez por partida): los reinos de antes de
 * esta marca ya recibieron sus tropas (o las perdieron jugando), así que se
 * marcan como servidos; solo los que no tenían capital siguen pendientes.
 */
export function markLoreArmiesOnce() {
  const s = st();
  const d = s.data as typeof s.data & { loreArmiesMarked?: boolean };
  if (!s.meta.started || d.loreArmiesMarked) return;
  d.loreArmiesMarked = true;
  for (const c of s.countries.values()) {
    const l = loreOf(c);
    const hasAny = (s.data.armies ?? []).some((a) => a.countryId === c.id) || l.mercenaries.some((m) => m.armyId != null);
    if (hasAny || c.capital !== null) l.armiesSpawned = true;
  }
  s.save();
}

/** "Haldor el Tuerto y sus Perros de Guerra" / "y la Compañía Gris" / "y su Mesnada". */
export function mercWith(captain: string, name: string): string {
  if (/^(la|el|los|las) /i.test(name)) return `${captain} y ${name.replace(/^(\S+)/, (x) => x.toLowerCase())}`;
  return `${captain} y ${/s$/i.test(name.split(' ')[0]) ? 'sus' : 'su'} ${name}`;
}

const mercArmyName = (m: { name: string }) =>
  /^(la|el|los|las) /i.test(m.name) ? m.name.replace(/^./, (x) => x.toUpperCase()) : /s$/i.test(m.name.split(" ")[0]) ? `${/as$/i.test(m.name.split(" ")[0]) ? "Las" : "Los"} ${m.name}` : m.name;

// Que todos los reinos tengan historia antes de mandar el mundo (no viaja en la foto).
addSnapshotHook(() => {
  for (const c of worldState().countries.values()) loreOf(c);
  return {};
});

// ---------------------------------------------------------------------------
// Ficha de nación
// ---------------------------------------------------------------------------

export function nationSheet(countryId: unknown, full: boolean): NationSheet {
  const s = st();
  const c = typeof countryId === 'number' ? s.countries.get(countryId) : undefined;
  if (!c) throw new WorldError('Ese reino no existe.');
  const l = loreOf(c);
  const own = [...s.provinces.values()].filter((p) => p.countryId === c.id);
  const areas = provinceAreas(s.terrain, s.provinceMap);
  const cap = c.capital !== null ? s.provinces.get(c.capital) : undefined;
  const nick = courtOf(c).nickname;
  const culture = CULTURES.find((x) => x.id === c.culture)?.name ?? '—';
  const religion = RELIGIONS.find((x) => x.id === c.religion)?.name ?? '—';
  const population = own.reduce((t, p) => t + p.population, 0);
  const sheet: NationSheet = {
    country: c.id,
    name: c.name,
    ruler: c.ruler ? `${c.ruler.title} ${c.ruler.name}${nick ? ` ${nick}` : ''} (${c.ruler.age} años)` : 'Trono vacante',
    capital: cap ? `${cap.city || cap.name}${cap.city && cap.city !== cap.name ? `, en ${cap.name}` : ''}` : 'Sin capital',
    cultureReligion: `${culture} / ${religion}`,
    focus: l.focus,
    dynasty: l.dynasty,
    history: l.history,
    population,
    treasury: 0,
    treasuryBreakdown: [],
    forces: { total: 0, lines: [] },
    fleet: [],
    infrastructure: { value: 0, note: '' },
    production: { tons: 0, use: '' },
    stability: { value: 0, note: '' },
    diplomacy: [],
    notables: l.notables,
  };
  {
    const ch = churchView(c.id);
    sheet.church = { standing: ch.standing, favor: full ? ch.favor : null, excommunicated: ch.excommunicated, faith: ch.authority.faith, leader: `${ch.authority.title} ${ch.authority.leader}`, seatName: ch.authority.seatName };
    sheet.reputation = reputationOf(c.id);
    const got = powersState().achievements[c.id] ?? {};
    sheet.achievements = ACHIEVEMENTS.filter((a) => got[a.id] !== undefined).map((a) => ({ icon: a.icon, name: a.name, year: got[a.id]! }));
    if (full) sheet.motives = powersState().objectives.filter((o) => o.country === c.id && !o.done && !o.failed);
  }
  // Lo que todos saben: historia, gobernante, capital, cultura y pactos públicos.
  const d = diplomacyState();
  for (const t of d.treaties.filter((t) => t.a === c.id || t.b === c.id)) {
    const other = s.countries.get(t.a === c.id ? t.b : t.a)?.name ?? '—';
    sheet.diplomacy.push(`${TREATY_KINDS[t.kind].name} con ${other}${t.until ? ` (hasta ${t.until})` : ''}${t.gold ? `, ${t.gold} oro/año` : ''}`);
  }
  for (const w of atWarWith(c.id)) sheet.diplomacy.push(`En guerra con ${s.countries.get(w)?.name}`);
  if (!full) return sheet;

  // Hacienda prevista para este año.
  const income = own.reduce((t, p) => t + provinceIncome(p, areas.get(p.id), c), 0);
  const armies = s.data.armies!.filter((a) => a.countryId === c.id);
  const mercIds = new Set(l.mercenaries.map((m) => m.armyId).filter((x): x is number => typeof x === 'number'));
  const regUp = armies.filter((a) => !mercIds.has(a.id)).reduce((t, a) => t + armyUpkeep(a), 0);
  const mercUp = armies.filter((a) => mercIds.has(a.id)).reduce((t, a) => t + armyUpkeep(a), 0);
  const fleets = ((s.data as { fleets?: import('@risk/shared').Fleet[] }).fleets ?? []).filter((f) => f.countryId === c.id);
  const fleetUp = fleets.reduce((t, f) => t + fleetUpkeep(f), 0);
  const tributes = d.treaties.filter((t) => t.kind === 'tribute' && (t.until === undefined || t.until >= year()));
  const tribIn = tributes.filter((t) => t.b === c.id).reduce((x, t) => x + (t.gold ?? 0), 0);
  const tribOut = tributes.filter((t) => t.a === c.id).reduce((x, t) => x + (t.gold ?? 0), 0);
  const war = l.warEconomy ? Math.round((regUp + mercUp) * 0.2) : 0;
  const balance = income + tribIn - tribOut - regUp - mercUp - fleetUp + war;
  sheet.treasury = Math.round(c.treasury);
  sheet.treasuryBreakdown = [
    `Impuestos y rentas de ${own.length} provincias: +${fmt(income)}`,
    ...(tribIn ? [`Tributos cobrados: +${fmt(tribIn)}`] : []),
    ...(tribOut ? [`Tributos pagados: −${fmt(tribOut)}`] : []),
    `Paga del ejército regular: −${fmt(regUp)}`,
    ...(mercUp ? [`Contratos de mercenarios: −${fmt(mercUp)}`] : []),
    ...(fleetUp ? [`Mantenimiento de la flota: −${fmt(fleetUp)}`] : []),
    ...(war ? [`Ahorro por economía de guerra: +${fmt(war)}`] : []),
    `Balance previsto del año: ${balance >= 0 ? '+' : '−'}${fmt(Math.abs(balance))}`,
  ];
  // Fuerzas armadas.
  for (const a of armies) {
    const merc = l.mercenaries.find((m) => m.armyId === a.id);
    const parts = UNIT_TYPES.filter((t) => a.units[t.id]).map((t) => `${fmt(a.units[t.id])} ${UNIT_NAME[t.id as UnitId]}`);
    sheet.forces.lines.push(`${a.name}${merc ? ` (mercenarios de ${merc.captain})` : ''}: ${parts.join(', ') || 'sin tropas'} — ${a.general.name}, en ${s.provinces.get(a.province)?.name ?? '¿?'} · moral ${a.morale}`);
    sheet.forces.total += armySize(a.units);
  }
  for (const m of l.mercenaries.filter((m) => m.armyId == null || !armies.some((a) => a.id === m.armyId))) {
    sheet.forces.lines.push(`${mercArmyName(m)} de ${m.captain}: ${fmt(m.men)} hombres a sueldo, esperando órdenes fuera de campaña`);
  }
  if (!sheet.forces.lines.length) sheet.forces.lines.push('Ningún ejército en pie.');
  for (const f of fleets) {
    const ships = SHIP_TYPES.filter((t) => f.ships[t.id]).map((t) => `${f.ships[t.id]} ${t.name.toLowerCase()}${f.ships[t.id] > 1 ? (t.name.endsWith('n') ? 'es' : 's') : ''}`);
    sheet.fleet.push(`${f.name}: ${ships.join(', ')} — almirante ${f.admiral.name}`);
  }
  if (!sheet.fleet.length) sheet.fleet.push('Sin flota.');
  // Infraestructura (desarrollo medio 1..10).
  const dev = own.length ? own.reduce((t, p) => t + p.development, 0) / own.length : 0;
  const roads = own.reduce((t, p) => t + p.buildings.market + p.buildings.port, 0);
  sheet.infrastructure = {
    value: Math.round(dev * 10) / 10,
    note: l.infrastructureNote || (dev >= 7 ? 'Calzadas empedradas, puertos activos y correos regulares entre las villas.' : dev >= 4 ? `Caminos reales transitables; ${roads} mercados y puertos sostienen el comercio, pero el interior sigue aislado en invierno.` : 'Sendas de barro, puentes de madera y aldeas que no ven a un recaudador en años.'),
  };
  // Producción mensual (toneladas): granjas, cuarteles y desarrollo.
  const tons = own.reduce((t, p) => t + (p.population / 1000) * (1 + 0.3 * p.buildings.market + 0.3 * p.buildings.barracks) * (0.5 + p.development / 10), 0) / 12;
  sheet.production = {
    tons: Math.round(tons),
    use: l.warEconomy ? 'Economía de guerra: 70 % a pólvora, armas y víveres para el ejército; 30 % al consumo civil.' : 'Economía de paz: 75 % a víveres y comercio civil; 25 % a los arsenales y la flota.',
  };
  // Estabilidad social.
  const happy = own.length ? own.reduce((t, p) => t + p.happiness, 0) / own.length : 0;
  const reasons: string[] = [];
  if (c.laws?.tax === 'altos') reasons.push('los impuestos altos pesan en el campo');
  if (c.laws?.tax === 'bajos') reasons.push('los impuestos bajos tienen contento al pueblo');
  if (c.capitalPenaltyTurns > 0) reasons.push('el traslado de la capital aún escuece');
  if (atWarWith(c.id).length) reasons.push('la guerra se lleva a los hijos y el trigo');
  if (l.warEconomy) reasons.push('la economía de guerra vacía los mercados');
  const low = own.filter((p) => p.happiness < 35).map((p) => p.name);
  if (low.length) reasons.push(`hay descontento en ${low.slice(0, 3).join(', ')}${low.length > 3 ? ' y otras' : ''}`);
  sheet.stability = {
    value: Math.round(happy),
    note: `${happy >= 70 ? 'El reino está en calma y el rey es aclamado cuando sale a la calle.' : happy >= 50 ? 'El pueblo obedece, aunque murmura en las tabernas.' : happy >= 35 ? 'Hay tensión: los alguaciles patrullan de dos en dos.' : 'El reino está al borde de la revuelta.'}${reasons.length ? ' ' + reasons.join('; ').replace(/^./, (x) => x.toUpperCase()) + '.' : ''}`,
  };
  return sheet;
}

// ---------------------------------------------------------------------------
// Acción del turno y Mesa del Máster
// ---------------------------------------------------------------------------

export function readAction(country: number, y: number): StoredAction | null {
  const row = db.prepare('SELECT data FROM turn_actions WHERE country = ? AND year = ?').get(country, y) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as StoredAction) : null;
}
function writeAction(a: StoredAction) {
  db.prepare('INSERT OR REPLACE INTO turn_actions (country, year, data) VALUES (?, ?, ?)').run(a.country, a.year, JSON.stringify(a));
}
/** Lo que ve el rey: sin efectos internos y sin la resolución hasta que se publica. */
function publicAction(a: StoredAction): TurnAction {
  return { country: a.country, year: a.year, title: a.title, text: a.text, result: a.published ? a.result : null, ...(a.byCouncil ? { byCouncil: true } : {}) };
}

function myCountry(userId: string): Country {
  for (const c of worldState().countries.values()) if (c.ownerId === userId) return c;
  throw new WorldError('No tienes reino.');
}

/** Las acciones del rey: la de este año y las de años pasados con su resultado. */
export function myActions(userId: string): TurnAction[] {
  const c = myCountry(userId);
  const rows = db.prepare('SELECT data FROM turn_actions WHERE country = ? ORDER BY year DESC LIMIT 30').all(c.id) as { data: string }[];
  return rows.map((r) => publicAction(JSON.parse(r.data) as StoredAction));
}

export function setAction(userId: string, title: unknown, text: unknown): TurnAction {
  const s = worldState();
  if (!s.meta.started) throw new WorldError('La partida todavía no ha empezado.');
  const c = myCountry(userId);
  const t = clean(title, 90);
  const body = clean(text, 4000);
  if (t.length < 3) throw new WorldError('Ponle un título a tu acción.');
  if (body.length < 10) throw new WorldError('Cuenta qué hace tu reino este año.');
  const y = year();
  const old = readAction(c.id, y);
  const a: StoredAction = { ...(old ?? { country: c.id, year: y, result: null }), title: t, text: body };
  // Si la había escrito el consejo, ahora manda el rey: se resuelve de nuevo.
  if (a.byCouncil) {
    delete a.byCouncil;
    a.manual = false;
  }
  if (!a.manual) autoResolve(c, a);
  writeAction(a);
  return publicAction(a);
}

/** El consejo escribe la acción del año de un rey que no la ha escrito (prudente). */
export function setCouncilAction(c: Country, title: string, text: string): TurnAction {
  const y = year();
  const a: StoredAction = { country: c.id, year: y, result: null, title: clean(title, 90), text: clean(text, 4000), byCouncil: true };
  autoResolve(c, a);
  writeAction(a);
  return publicAction(a);
}

/** Mesa del Máster: todos los reinos con rey y su acción del año. */
export function masterList(): MasterRow[] {
  const s = st();
  const y = year();
  // Acciones enviadas antes de la Mesa automática (o sin resolver): se calculan solas al abrir la Mesa.
  for (const row of db.prepare('SELECT data FROM turn_actions WHERE year = ?').all(y) as { data: string }[]) {
    const act = JSON.parse(row.data) as StoredAction;
    const c = s.countries.get(act.country);
    if (!c || act.result || act.manual || act.annulled || act.published) continue;
    autoResolve(c, act);
    writeAction(act);
  }
  return [...s.countries.values()]
    .filter((c) => c.ownerId || readAction(c.id, y))
    .map((c) => {
      const l = loreOf(c);
      return {
        country: c.id,
        name: c.name,
        king: c.ruler ? `${c.ruler.title} ${c.ruler.name}` : '—',
        action: readAction(c.id, y),
        armies: s.data.armies!.filter((a) => a.countryId === c.id).map((a) => ({ id: a.id, name: a.name, men: armySize(a.units), hidden: !!a.hidden })),
        mercenaries: l.mercenaries.map((m) => ({ id: m.id, name: m.name, captain: m.captain, men: m.men })),
        warEconomy: l.warEconomy,
      };
    });
}

function sanitizeEffects(raw: unknown): MasterEffects {
  const e = (raw ?? {}) as MasterEffects;
  const out: MasterEffects = {};
  const int = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : 0);
  const types = ['levies', 'infantry', 'cavalry', 'artillery'];
  if (int(e.gold, -100000, 100000)) out.gold = int(e.gold, -100000, 100000);
  const troops = (Array.isArray(e.troops) ? e.troops : []).filter((t) => types.includes(t?.type) && int(t.amount, -50000, 50000)).slice(0, 4);
  if (troops.length) out.troops = troops.map((t) => ({ type: t.type, amount: Math.round(int(t.amount, -50000, 50000) / UNIT_BLOCK) * UNIT_BLOCK }));
  if (e.mercenary && clean(e.mercenary.name, 60) && int(e.mercenary.men, 100, 20000)) {
    out.mercenary = { name: clean(e.mercenary.name, 60), captain: clean(e.mercenary.captain, 60) || 'un capitán sin nombre', men: Math.round(int(e.mercenary.men, 100, 20000) / UNIT_BLOCK) * UNIT_BLOCK };
  }
  if (typeof e.dismissMercenary === 'number') out.dismissMercenary = e.dismissMercenary;
  if (int(e.stability, -50, 50)) out.stability = int(e.stability, -50, 50);
  if (int(e.infrastructure, -5, 5)) out.infrastructure = int(e.infrastructure, -5, 5);
  if (typeof e.warEconomy === 'boolean') out.warEconomy = e.warEconomy;
  if (e.newArmy && clean(e.newArmy.name, 40) && types.includes(e.newArmy.type) && int(e.newArmy.amount, 100, 50000)) {
    out.newArmy = { name: clean(e.newArmy.name, 40), type: e.newArmy.type, amount: Math.round(int(e.newArmy.amount, 100, 50000) / UNIT_BLOCK) * UNIT_BLOCK };
  }
  if (typeof e.removeArmy === 'number') out.removeArmy = e.removeArmy;
  if (e.laws && typeof e.laws === 'object') {
    const l: MasterEffects['laws'] = {};
    for (const [k, v] of Object.entries(e.laws)) {
      const law = LAWS[k as keyof typeof LAWS];
      if (law && (law.options as readonly { id: string }[]).some((o) => o.id === v)) (l as Record<string, string>)[k] = v as string;
    }
    if (Object.keys(l).length) out.laws = l;
  }
  if (int(e.prestige, -50, 50)) out.prestige = int(e.prestige, -50, 50);
  if (int(e.churchFavor, -40, 40)) out.churchFavor = int(e.churchFavor, -40, 40);
  const rels = (Array.isArray(e.relations) ? e.relations : []).filter((r) => typeof r?.country === 'number' && worldState().countries.has(r.country) && int(r.delta, -100, 100)).slice(0, 6);
  if (rels.length) out.relations = rels.map((r) => ({ country: r.country, delta: int(r.delta, -100, 100) }));
  if (typeof e.declareWar === 'number' && worldState().countries.has(e.declareWar)) out.declareWar = e.declareWar;
  if (typeof e.makePeace === 'number' && worldState().countries.has(e.makePeace)) out.makePeace = e.makePeace;
  const scenes = sanitizeScenes(e.scenes);
  if (scenes.length) out.scenes = scenes;
  if (e.migration && int(e.migration.amount, -200000, 200000)) {
    out.migration = { amount: int(e.migration.amount, -200000, 200000), ...(typeof e.migration.realm === 'number' && worldState().countries.has(e.migration.realm) ? { realm: e.migration.realm } : {}) };
  }
  return out;
}

/** Texto de "Efectos inmediatos" a partir de los efectos elegidos. */
function effectLines(c: Country, e: MasterEffects): string[] {
  const s = st();
  const l = loreOf(c);
  const lines: string[] = [];
  const sign = (n: number) => (n >= 0 ? `+${fmt(n)}` : `−${fmt(Math.abs(n))}`);
  if (e.gold) lines.push(`${sign(e.gold)} de oro ${e.gold >= 0 ? 'al tesoro real' : 'del tesoro real'}.`);
  for (const t of e.troops ?? []) lines.push(`${sign(t.amount)} de ${UNIT_NAME[t.type]} ${t.amount >= 0 ? 'se suman al ejército' : 'bajas en el ejército'}.`);
  if (e.newArmy) lines.push(`Nueva unidad: «${e.newArmy.name}» (${fmt(e.newArmy.amount)} de ${UNIT_NAME[e.newArmy.type]}), formada en la capital.`);
  if (e.removeArmy !== undefined) {
    const a = s.data.armies!.find((x) => x.id === e.removeArmy);
    if (a) lines.push(`«${a.name}» se disuelve.`);
  }
  if (e.mercenary) lines.push(`Contrato firmado: ${mercWith(e.mercenary.captain, e.mercenary.name)} (${fmt(e.mercenary.men)} hombres) entran a sueldo de la Corona.`);
  if (e.dismissMercenary !== undefined) {
    const m = l.mercenaries.find((x) => x.id === e.dismissMercenary);
    if (m) lines.push(`${mercWith(m.captain, m.name)} cobran su último jornal y se marchan.`);
  }
  if (e.stability) lines.push(`Estabilidad social ${e.stability > 0 ? '+' : '−'}${Math.abs(e.stability)} %.`);
  if (e.infrastructure) lines.push(`Infraestructura ${e.infrastructure > 0 ? '+' : '−'}${Math.abs(e.infrastructure)} en todas las provincias.`);
  if (e.warEconomy === true && !l.warEconomy) lines.push('El reino pasa a economía de guerra: la producción se vuelca en el ejército.');
  if (e.warEconomy === false && l.warEconomy) lines.push('Se levanta la economía de guerra: vuelven los mercados.');
  for (const [k, v] of Object.entries(e.laws ?? {})) {
    const law = LAWS[k as keyof typeof LAWS];
    const opt = (law?.options as readonly { id: string; name: string }[] | undefined)?.find((o) => o.id === v);
    if (law && opt) lines.push(`Nueva ley: ${law.name.toLowerCase()}, ${opt.name.toLowerCase()}.`);
  }
  if (e.prestige) lines.push(`Prestigio del rey ${e.prestige > 0 ? '+' : '−'}${Math.abs(e.prestige)}.`);
  if (e.churchFavor) lines.push(`Favor de su fe ${e.churchFavor > 0 ? '+' : '−'}${Math.abs(e.churchFavor)}.`);
  for (const r of e.relations ?? []) lines.push(`Relación con ${s.countries.get(r.country)?.name ?? '?'} ${r.delta > 0 ? '+' : '−'}${Math.abs(r.delta)}.`);
  if (e.declareWar !== undefined) lines.push(`Estado de guerra con ${s.countries.get(e.declareWar)?.name}.`);
  if (e.makePeace !== undefined) lines.push(`Paz firmada con ${s.countries.get(e.makePeace)?.name} por cinco años.`);
  if (e.migration) lines.push(`${e.migration.amount > 0 ? 'Llegan' : 'Se marchan'} unas ${fmt(Math.abs(e.migration.amount))} personas por la frontera${e.migration.realm !== undefined ? ` ${e.migration.amount > 0 ? 'desde' : 'hacia'} ${s.countries.get(e.migration.realm)?.name}` : ''}.`);
  for (const o of e.scenes ?? []) {
    const def = sceneDef(o.scene);
    if (def) lines.push(`En el mapa: ${def.icon} ${def.name}${o.province !== undefined ? ` en ${s.provinces.get(o.province)?.name}` : ''}${def.secret ? ' (solo lo ves tú)' : ''}.`);
  }
  return lines;
}

/** Borrador narrado de la resolución, para que el Máster lo retoque. */
export function draftResult(countryId: unknown, rawEffects: unknown, override?: { title: string; text: string }) {
  const s = st();
  const c = typeof countryId === 'number' ? s.countries.get(countryId) : undefined;
  if (!c) throw new WorldError('Ese reino no existe.');
  const a = override ?? readAction(c.id, year());
  const e = sanitizeEffects(rawEffects);
  const rand = rng((Date.now() & 0xffffff) ^ c.id);
  const pick = pickWith(rand);
  const cap = c.capital !== null ? s.provinces.get(c.capital) : undefined;
  const capital = cap?.city || cap?.name || c.name;
  const king = c.ruler ? `${c.ruler.title} ${c.ruler.name}` : 'el gobierno';
  const text = `${a?.title ?? ''} ${a?.text ?? ''}`.toLowerCase();
  const has = (re: RegExp) => re.test(text);
  const army = s.data.armies!.filter((x) => x.countryId === c.id).sort((x, y) => armySize(y.units) - armySize(x.units))[0];
  const coast = [...s.provinces.values()].find((p) => p.countryId === c.id && p.buildings.port > 0);
  const location = has(/parlament|cortes|consejo|nobles|ley/) ? `Las Cortes de ${capital}`
    : has(/puerto|flota|barco|naval|\bmar\b|galeon|galeón/) ? `El puerto de ${coast?.city || coast?.name || capital}`
    : has(/frontera|ejército|ejercito|tropa|marcha|ataque|campaña|asedio|soldad/) ? (army ? `El campamento de «${army.name}», en ${s.provinces.get(army.province)?.name}` : `La plaza de armas de ${capital}`)
    : has(/iglesia|obispo|fe\b|templo|catedral|misa|religi/) ? `El templo mayor de ${capital}`
    : has(/mercado|comercio|oro|impuesto|banco|hacienda|deuda/) ? `La Casa de Contratación de ${capital}`
    : has(/espía|espia|secreto|asesin|veneno|intriga/) ? `Un sótano sin nombre de ${capital}`
    : has(/merceneri|mercenari|contrat/) ? `La posada del Cuervo, a las afueras de ${capital}`
    : `El salón del trono de ${capital}`;
  const parts: string[] = [];
  parts.push(pick([
    `La orden de ${king} corrió por ${capital} antes del amanecer: «${a?.title ?? 'que se cumpla la voluntad del rey'}».`,
    `Nadie en ${capital} durmió aquella noche. ${king} había decidido: «${a?.title ?? 'que se cumpla la voluntad del rey'}».`,
    `Bajo una lluvia fina, los heraldos de ${king} leyeron el bando en las plazas: «${a?.title ?? 'que se cumpla la voluntad del rey'}».`,
  ]));
  if (e.gold && e.gold > 0) parts.push(pick(['Las arcas, que llevaban meses resonando a hueco, volvieron a llenarse; el tesorero contó las monedas dos veces por si era un sueño.', 'Los carros de oro entraron por la puerta de palacio escoltados por más guardias de los que había en la frontera.']));
  if (e.gold && e.gold < 0) parts.push(pick(['El tesorero firmó los pagarés con la mano temblorosa: aquello iba a costar caro.', 'Hubo que fundir la vajilla de plata del palacio para pagarlo todo.']));
  for (const t of e.troops ?? []) parts.push(t.amount > 0 ? `Al redoble de los tambores, ${fmt(t.amount)} hombres de ${UNIT_NAME[t.type]} se presentaron en la plaza de armas, unos con botas y otros sin ellas.` : `Las listas de revista llegaron con ${fmt(-t.amount)} nombres tachados de ${UNIT_NAME[t.type]}: muertos, desertores o simplemente desaparecidos.`);
  if (e.newArmy) parts.push(`Así nació «${e.newArmy.name}»: ${fmt(e.newArmy.amount)} hombres de ${UNIT_NAME[e.newArmy.type]} juraron bandera frente a la catedral, y el obispo bendijo su estandarte nuevo.`);
  if (e.mercenary) parts.push(`${e.mercenary.captain} entró en la sala sin quitarse el sombrero, contó el oro delante de todos y escupió en el suelo para cerrar el trato. Sus ${fmt(e.mercenary.men)} hombres ya afilan las espadas.`);
  if (e.dismissMercenary !== undefined) parts.push('Los mercenarios se marcharon cantando y llevándose, de paso, algunas gallinas de los pueblos del camino.');
  if (e.stability && e.stability > 0) parts.push('En las calles se cantó el nombre del rey y las tabernas brindaron a su salud hasta bien entrada la noche.');
  if (e.stability && e.stability < 0) parts.push('En las tabernas se murmura, y alguien ha pintado en la muralla una corona cabeza abajo.');
  if (e.infrastructure && e.infrastructure > 0) parts.push('Cuadrillas de canteros y carpinteros salieron hacia las provincias: caminos, puentes y graneros nuevos.');
  if (e.laws && Object.keys(e.laws).length) parts.push('El escribano leyó en voz alta las nuevas leyes del reino, y los pregoneros las repitieron en cada plaza.');
  if (e.warEconomy === true) parts.push('Las fraguas no se apagan ni de noche: todo el hierro del reino es ahora para el ejército.');
  if (e.declareWar !== undefined) parts.push(`Se ha roto el último hilo de la diplomacia: los heraldos parten hacia ${s.countries.get(e.declareWar)?.name} con la declaración de guerra cosida en el jubón.`);
  if (e.makePeace !== undefined) parts.push(`Los embajadores se dieron la mano sobre la mesa de roble, y por primera vez en años nadie llevaba un puñal escondido. Paz con ${s.countries.get(e.makePeace)?.name}.`);
  if (parts.length === 1) parts.push(pick(['El reino tomó nota y se puso a la obra. Los resultados, como siempre, tardarán más de lo que prometen los ministros.', 'Los consejeros asintieron, el escribano lo anotó todo y el reino siguió adelante, un poco distinto de como era ayer.']));
  let communique = '';
  if (e.declareWar !== undefined) communique = `${c.name} declara formalmente la guerra a ${s.countries.get(e.declareWar)?.name}. Que Dios reconozca a los suyos.`;
  else if (e.makePeace !== undefined) communique = `${c.name} y ${s.countries.get(e.makePeace)?.name} firman la paz. Las campanas repican en ambos reinos.`;
  else if (e.newArmy && e.newArmy.amount >= 2000) communique = `${c.name} presenta ante el mundo a «${e.newArmy.name}», ${fmt(e.newArmy.amount)} hombres en armas.`;
  else if (e.mercenary && e.mercenary.men >= 1000) communique = `${mercWith(e.mercenary.captain, e.mercenary.name)} se ponen al servicio de ${c.name}.`;
  return { location, narrative: parts.join(' '), effectsText: effectLines(c, e), communique };
}

/** El Máster guarda la resolución de una acción (se aplica y se publica al pasar el año). */
export function saveResolution(raw: unknown) {
  const s = st();
  const r = (raw ?? {}) as { country?: unknown; effects?: unknown; location?: unknown; narrative?: unknown; effectsText?: unknown; communique?: unknown; public?: unknown; title?: unknown };
  const c = typeof r.country === 'number' ? s.countries.get(r.country) : undefined;
  if (!c) throw new WorldError('Ese reino no existe.');
  const y = year();
  // El Máster puede resolver también reinos que no han mandado acción (una "acción de oficio").
  const a: StoredAction = readAction(c.id, y) ?? { country: c.id, year: y, title: clean(r.title, 90) || 'Crónica del año', text: '(Sin acción del rey: resolución del Máster.)', result: null };
  const narrative = clean(r.narrative, 6000);
  if (narrative.length < 5) throw new WorldError('Escribe la narración del resultado.');
  a.effects = sanitizeEffects(r.effects);
  a.public = r.public !== false;
  a.manual = true;
  a.annulled = false;
  a.result = {
    location: clean(r.location, 120),
    narrative,
    effectsText: (Array.isArray(r.effectsText) ? r.effectsText : []).map((x) => clean(x, 300)).filter(Boolean).slice(0, 20),
    communique: clean(r.communique, 1500),
    appliedAt: 0,
  };
  writeAction(a);
  return a;
}

/** Resolución automática: intenciones, efectos y borrador narrado. */
function autoResolve(c: Country, a: StoredAction, seed = Date.now()) {
  const inp = analysisInput(c, a.title, a.text, seed);
  applyAnalysis(c, a, analyzeAction(c, a.title, a.text, seed, inp.context), 'reglas');
  // Si hay un proveedor de IA enchufado, afina después sin hacer esperar al rey.
  if (activeProvider() !== rulesProvider) {
    const y = a.year, text = a.text;
    a.auto!.pending = true;
    void analyzeWithFallback(inp, 300_000).then(({ output, provider }) => {
      const cur = readAction(c.id, y);
      if (!cur || cur.manual || cur.annulled || cur.published || cur.text !== text) return;
      if (provider === 'reglas') {
        // La IA falló: se queda la propuesta de las reglas, sin la marca de "pensando".
        if (cur.auto) cur.auto.pending = false;
      } else applyAnalysis(c, cur, output, provider);
      writeAction(cur);
    });
  }
}

/**
 * Lo que decide el consejo por un rey ausente es prudente: poco gasto, nada de
 * guerras, leyes, licencias, mercenarios ni levas, y efectos suaves.
 */
function councilSafe(c: Country, e: MasterEffects): MasterEffects {
  const out: MasterEffects = { ...e };
  const cap = Math.min(150, Math.round(Math.max(0, c.treasury) * 0.1));
  if (out.gold !== undefined && out.gold < -cap) out.gold = -cap;
  for (const k of ['troops', 'mercenary', 'dismissMercenary', 'newArmy', 'removeArmy', 'laws', 'declareWar', 'makePeace', 'warEconomy', 'migration'] as const) delete out[k];
  if (out.stability !== undefined) out.stability = Math.max(-2, Math.min(4, out.stability));
  if (out.infrastructure !== undefined) out.infrastructure = Math.max(0, Math.min(1, out.infrastructure));
  if (out.prestige !== undefined) out.prestige = Math.max(-2, Math.min(3, out.prestige));
  if (out.relations) out.relations = out.relations.map((r) => ({ ...r, delta: Math.max(-5, Math.min(10, r.delta)) }));
  if (out.scenes) out.scenes = out.scenes.filter((x) => !['hambruna', 'saqueo', 'leva', 'peste', 'espionaje', 'conspiracion', 'emigracion'].includes(x.scene)).slice(0, 1);
  return out;
}

function applyAnalysis(c: Country, a: StoredAction, an: AnalysisOutput, provider: string) {
  const d = draftResult(c.id, an.effects, { title: a.title, text: a.text });
  a.effects = sanitizeEffects(an.effects);
  if (a.byCouncil) a.effects = councilSafe(c, a.effects);
  a.auto = { intents: an.intents, notes: an.notes, review: an.review, provider, pending: false };
  a.manual = false;
  a.public = a.public ?? true;
  const narrative = an.narrative ?? [d.narrative, ...an.flavor].join(' ');
  a.result = { location: an.location ?? d.location, narrative, effectsText: effectLines(c, a.effects), communique: an.communique ?? d.communique, appliedAt: 0 };
}

export function masterRecalc(countryId: unknown) {
  const s = st();
  const c = typeof countryId === 'number' ? s.countries.get(countryId) : undefined;
  const a = c ? readAction(c.id, year()) : null;
  if (!c || !a) throw new WorldError('Ese reino no ha mandado acción este año.');
  autoResolve(c, a);
  writeAction(a);
}

export function masterAnnul(countryId: unknown, annulled: unknown) {
  const a = typeof countryId === 'number' ? readAction(countryId, year()) : null;
  if (!a) throw new WorldError('Ese reino no ha mandado acción este año.');
  a.annulled = annulled === true;
  writeAction(a);
}

/** Las acciones del año que tienen la propuesta de las reglas (no de la IA) se vuelven a pensar. */
export function recalcRulesProposals(): number {
  const s = st();
  let n = 0;
  for (const row of db.prepare('SELECT data FROM turn_actions WHERE year = ?').all(year()) as { data: string }[]) {
    const a = JSON.parse(row.data) as StoredAction;
    const c = s.countries.get(a.country);
    if (!c || a.manual || a.annulled || a.published || a.auto?.provider === 'IA' || a.auto?.pending) continue;
    autoResolve(c, a);
    writeAction(a);
    n++;
  }
  return n;
}

/** Recalcula todas las acciones del año que el Máster no ha retocado ni anulado. */
export function masterAutoAll(): number {
  const s = st();
  let n = 0;
  for (const row of db.prepare('SELECT data FROM turn_actions WHERE year = ?').all(year()) as { data: string }[]) {
    const a = JSON.parse(row.data) as StoredAction;
    const c = s.countries.get(a.country);
    if (!c || a.manual || a.annulled || a.published) continue;
    autoResolve(c, a);
    writeAction(a);
    n++;
  }
  return n;
}

export function clearResolution(countryId: unknown) {
  const a = typeof countryId === 'number' ? readAction(countryId, year()) : null;
  if (!a) return;
  a.result = null;
  delete a.effects;
  writeAction(a);
}

function applyEffects(c: Country, e: MasterEffects) {
  const s = st();
  const l = loreOf(c);
  const armies = s.data.armies!;
  const own = [...s.provinces.values()].filter((p) => p.countryId === c.id);
  const home = c.capital !== null && s.provinces.has(c.capital) ? c.capital : own[0]?.id;
  const newArmy = (name: string, general: string, trait: Army['general']['trait']): Army | null => {
    if (home === undefined) return null;
    const a: Army = { id: s.data.nextArmyId!++, countryId: c.id, province: home, name: name.slice(0, 40), general: { name: general, trait }, units: emptyUnits(), morale: 70 };
    armies.push(a);
    return a;
  };
  if (e.gold) c.treasury = Math.max(0, Math.round((c.treasury + e.gold) * 10) / 10);
  for (const t of e.troops ?? []) {
    const mine = armies.filter((a) => a.countryId === c.id).sort((x, y) => armySize(y.units) - armySize(x.units));
    if (t.amount > 0) {
      const a = mine[0] ?? newArmy(`Hueste de ${c.name}`, 'un capitán de la Corona', 'prudente');
      if (a) a.units[t.type] += t.amount;
    } else {
      let left = -t.amount;
      for (const a of mine) {
        const d = Math.min(left, a.units[t.type]);
        a.units[t.type] -= d;
        left -= d;
        if (!left) break;
      }
    }
  }
  if (e.newArmy) {
    const a = newArmy(e.newArmy.name, 'un oficial nombrado por el rey', 'prudente');
    if (a) a.units[e.newArmy.type] = e.newArmy.amount;
  }
  if (e.removeArmy !== undefined) {
    const i = armies.findIndex((a) => a.id === e.removeArmy && a.countryId === c.id);
    if (i >= 0) armies.splice(i, 1);
  }
  if (e.mercenary) {
    const m = { id: s.data.nextMercId!++, name: e.mercenary.name, captain: e.mercenary.captain, men: e.mercenary.men, armyId: null as number | null };
    const a = newArmy(mercArmyName(m), m.captain, 'agresivo');
    if (a) {
      a.units.infantry = m.men;
      m.armyId = a.id;
    }
    l.mercenaries.push(m);
  }
  if (e.dismissMercenary !== undefined) {
    const m = l.mercenaries.find((x) => x.id === e.dismissMercenary);
    if (m) {
      const i = armies.findIndex((a) => a.id === m.armyId);
      if (i >= 0) armies.splice(i, 1);
      l.mercenaries = l.mercenaries.filter((x) => x !== m);
    }
  }
  if (e.stability) for (const p of own) p.happiness = Math.max(0, Math.min(100, p.happiness + e.stability));
  if (e.infrastructure) for (const p of own) p.development = Math.max(1, Math.min(10, p.development + e.infrastructure));
  if (typeof e.warEconomy === 'boolean') l.warEconomy = e.warEconomy;
  if (e.laws && Object.keys(e.laws).length) c.laws = { ...DEFAULT_LAWS, ...(c.laws ?? {}), ...e.laws };
  if (e.prestige) {
    const court = courtOf(c);
    court.prestige = Math.max(0, (court.prestige ?? 0) + e.prestige);
  }
  if (e.churchFavor) addFavor(c.id, e.churchFavor);
  for (const r of e.relations ?? []) masterRelation(c.id, r.country, r.delta);
  if (e.declareWar !== undefined && e.declareWar !== c.id) masterWarState(c.id, e.declareWar, true);
  if (e.makePeace !== undefined && e.makePeace !== c.id) masterWarState(c.id, e.makePeace, false);
  for (let i = armies.length - 1; i >= 0; i--) if (armies[i].countryId === c.id && armySize(armies[i].units) <= 0) armies.splice(i, 1);
}

export interface MasterArticle {
  kind: 'master' | 'communique';
  title: string;
  body: string[];
  countries: number[];
}

/** Al pasar el año: se aplican los efectos y salen las crónicas y los comunicados. */
export function applyMasterResults(y: number): MasterArticle[] {
  const s = st();
  const out: MasterArticle[] = [];
  const rows = db.prepare('SELECT data FROM turn_actions WHERE year = ?').all(y) as { data: string }[];
  for (const row of rows) {
    const a = JSON.parse(row.data) as StoredAction;
    if (a.published) continue;
    const c = s.countries.get(a.country);
    if (!c) continue;
    if (a.annulled) {
      a.result = { location: '', narrative: 'El Máster ha decidido que esta orden no prospera este año. Las cosas, a veces, no salen como el rey quiere.', effectsText: [], communique: '', appliedAt: Date.now() };
      a.published = true;
      writeAction(a);
      continue;
    }
    if (!a.result) autoResolve(c, a);
    const res = a.result!;
    applyEffects(c, a.effects ?? {});
    if (a.effects?.migration) applyMigration(c, a.effects.migration);
    addMarks(c, a.effects ?? {}, a.title, y);
    record(c.id, 'resultado', `La Mesa resuelve «${a.title}»: ${res.effectsText.join(' ') || 'sin efectos'}`, { source: 'año', year: y });
    // Los espías del rey pueden descubrir un motivo secreto del reino espiado.
    for (const sc of a.effects?.scenes ?? []) {
      if (sc.scene === 'espionaje' && sc.realm !== undefined && Math.random() < 0.6) {
        const found = discoverMotive(c.id, sc.realm);
        if (found) res.effectsText = [...res.effectsText, `Vuestros espías descubren un secreto de ${s.countries.get(sc.realm)?.name}: ${found}`];
      }
    }
    a.published = true;
    res.appliedAt = Date.now();
    writeAction(a);
    if (a.public !== false) {
      out.push({ kind: 'master', title: `${c.name}: ${a.title}${a.byCouncil ? ' (por su consejo)' : ''}`, body: [`Localización: ${res.location}`, ...(a.byCouncil ? ['El rey no dio órdenes este año: decidió su consejo.'] : []), res.narrative], countries: [c.id] });
    }
    if (res.communique) out.push({ kind: 'communique', title: `COMUNICADO GLOBAL · ${c.name}`, body: [res.communique], countries: [c.id] });
  }
  s.save();
  return out;
}

/** Economía de guerra: el ejército cuesta un 20 % menos, pero el pueblo lo nota. */
export function applyWarEconomy(log: YearLog) {
  const s = st();
  for (const c of s.countries.values()) {
    const l = s.data.lore![String(c.id)];
    if (!l?.warEconomy) continue;
    const upkeep = log.income.get(c.id)?.upkeep ?? 0;
    c.treasury = Math.round((c.treasury + upkeep * 0.2) * 10) / 10;
    for (const p of s.provinces.values()) if (p.countryId === c.id) p.happiness = Math.max(0, p.happiness - 2);
  }
}

// ---------------------------------------------------------------------------
// Informes de inteligencia
// ---------------------------------------------------------------------------

const OPENINGS = [
  'Majestad: os escribo a la luz de una vela que no debería estar encendida, en una habitación que no existe. Lo que sigue lo han visto ojos de confianza.',
  'Majestad: mis informadores han vuelto de los caminos con las botas gastadas y la bolsa vacía. Esto es lo que traen.',
  'Majestad: como cada año, he escuchado en tabernas, sacristías y burdeles para que vos no tengáis que hacerlo.',
  'Majestad: el correo de esta carta ha cambiado tres veces de caballo y dos de nombre. Leedla deprisa.',
];
const CLOSINGS = [
  'Quemad esta carta cuando la hayáis leído.',
  'Vuestro humilde servidor, que nunca estuvo aquí.',
  'Seguiré escuchando. Las paredes de este reino tienen más oídos que ladrillos.',
  'Que Dios guarde a Vuestra Majestad, y que nadie más lea esto.',
];

export function generateReports(log: YearLog, adj: Map<number, Map<number, boolean>>) {
  const s = st();
  const rand = rng((log.year * 31337) ^ (Date.now() & 0xffff));
  const pick = pickWith(rand);
  const pname = (id: number) => s.provinces.get(id)?.name ?? 'una provincia';
  const cname = (id: number | null) => (id === null || id < 0 ? 'rebeldes' : s.countries.get(id)?.name ?? 'un reino desaparecido');
  const round = (n: number) => (n >= 1000 ? `unos ${fmt(Math.round(n / 500) * 500)}` : `unos ${fmt(Math.max(100, Math.round(n / 100) * 100))}`);
  const fleets = (s.data as { fleets?: import('@risk/shared').Fleet[] }).fleets ?? [];
  const zoneOf = (s.data as { navalZones?: unknown }).navalZones;
  void zoneOf;
  for (const c of s.countries.values()) {
    if (!c.ownerId || !c.ruler) continue;
    const l = loreOf(c);
    const own = new Set([...s.provinces.values()].filter((p) => p.countryId === c.id).map((p) => p.id));
    const border = new Set<number>();
    for (const pid of own) for (const n of adj.get(pid)?.keys() ?? []) if (!own.has(n)) border.add(n);
    const facts: string[] = [];
    // Batallas propias y cercanas.
    for (const b of log.battles) {
      const mine = b.attacker === c.id || b.defender === c.id;
      if (mine) {
        const weAtt = b.attacker === c.id;
        const won = weAtt === b.attackerWins;
        const other = weAtt ? (b.garrison ? `la guarnición de ${pname(b.province)}` : cname(b.defender)) : cname(b.attacker);
        facts.push(`En ${pname(b.province)} nuestras tropas ${won ? 'vencieron' : 'fueron derrotadas'} frente a ${other}: ${fmt(weAtt ? b.attLoss : b.defLoss)} bajas propias y ${fmt(weAtt ? b.defLoss : b.attLoss)} del enemigo.`);
      } else if (border.has(b.province) || own.has(b.province)) {
        facts.push(`Se ha combatido en ${pname(b.province)}, a un paso de nuestra frontera: ${cname(b.attacker)} contra ${b.garrison ? 'la guarnición local' : cname(b.defender)}. ${b.attackerWins ? 'Ganó el atacante.' : 'El atacante tuvo que retirarse.'}`);
      }
    }
    for (const q of log.conquests) {
      if (q.from === c.id) facts.push(`Hemos perdido ${pname(q.province)} a manos de ${cname(q.to)}.`);
      else if (q.to === c.id) facts.push(`${pname(q.province)} es nuestra: las banderas de ${c.name} ondean en sus murallas.`);
      else if (border.has(q.province)) facts.push(`${pname(q.province)}, en nuestra frontera, ha pasado de ${cname(q.from)} a ${cname(q.to)}.`);
    }
    // Ejércitos extranjeros en la frontera.
    const seen = new Map<number, { men: number; where: Set<number>; general: string }>();
    for (const a of s.data.armies!) {
      if (a.countryId === c.id || !(border.has(a.province) || own.has(a.province))) continue;
      const v = seen.get(a.countryId) ?? { men: 0, where: new Set<number>(), general: a.general.name };
      v.men += armySize(a.units);
      v.where.add(a.province);
      seen.set(a.countryId, v);
    }
    let threat = 0;
    const wars = atWarWith(c.id);
    for (const [cid, v] of [...seen].sort((a, b) => b[1].men - a[1].men).slice(0, 4)) {
      const hostile = wars.includes(cid) || relation(c.id, cid) < -20 || l.rivals.includes(cid);
      const friendly = treatiesBetween(c.id, cid).some((t) => t.kind === 'alliance');
      if (!friendly) threat += v.men * (hostile ? 1.5 : 0.7);
      const where = [...v.where].map(pname).slice(0, 2).join(' y ');
      facts.push(`Movimientos de tropas de ${cname(cid)} cerca de nuestra frontera: ${round(v.men)} hombres en ${where}${rand() < 0.5 ? `, al mando de ${v.general}` : ''}.${friendly ? ' Son aliados, pero conviene saberlo.' : hostile ? ' No vienen de visita.' : ''}`);
    }
    // Marchas ocultas descubiertas por nuestros espías, o las nuestras descubiertas.
    const spotted = (s.data as { spotted?: { viewer: number; owner: number; army: string; province: number; men: number }[] }).spotted ?? [];
    for (const x of spotted.filter((x) => x.viewer === c.id)) facts.push(`Nuestros espías han descubierto una marcha oculta: «${x.army}», de ${cname(x.owner)}, con ${round(x.men)} hombres, en ${pname(x.province)}.`);
    for (const x of spotted.filter((x) => x.owner === c.id)) facts.push(`Malas noticias: los espías de ${cname(x.viewer)} han descubierto a «${x.army}» en ${pname(x.province)}. Ya no marcha en secreto.`);
    // Velas en nuestras costas.
    const coastZones = new Set<number>();
    for (const f of fleets) if (f.countryId === c.id) coastZones.add(f.zone);
    for (const f of fleets) {
      if (f.countryId === c.id) continue;
      if (coastZones.has(f.zone) || rand() < 0.15) {
        const n = SHIP_TYPES.reduce((t, x) => t + f.ships[x.id], 0);
        facts.push(`Nuestros vigías han contado ${n} velas de ${cname(f.countryId)} (${f.name}) en aguas cercanas.`);
        break;
      }
    }
    // Desórdenes y economía.
    for (const r of log.revolts.filter((r) => r.country === c.id)) facts.push(`Disturbios en ${pname(r.province)}: el pueblo pide pan y menos recaudadores.`);
    for (const r of log.independences.filter((r) => r.from === c.id)) facts.push(`${pname(r.province)} se ha declarado independiente.`);
    const inc = log.income.get(c.id);
    if (inc) facts.push(`Las provincias han rendido ${fmt(inc.income)} de oro y el ejército se ha comido ${fmt(inc.upkeep)}. El tesoro queda en ${fmt(c.treasury)}.`);
    if (log.bankrupt.includes(c.id)) facts.push('Las arcas están vacías: los soldados llevan meses sin paga y muchos han desertado.');
    // Un rumor sobre un rival (unas veces cierto y otras no).
    const rivalId = l.rivals[0] ?? [...s.countries.keys()].find((x) => x !== c.id);
    const rival = rivalId !== undefined ? s.countries.get(rivalId) : undefined;
    if (rival) {
      const rArmies = s.data.armies!.filter((a) => a.countryId === rival.id);
      const truth = rand() < 0.6;
      const r = truth
        ? pick([
            `En la corte de ${rival.name} se dice que su tesoro ${rival.treasury > c.treasury ? 'es mayor que el nuestro' : 'anda escaso'}.`,
            `${rival.name} tiene ${rArmies.length} ${rArmies.length === 1 ? 'ejército' : 'ejércitos'} en pie, con ${round(rArmies.reduce((t, a) => t + armySize(a.units), 0))} hombres.`,
            `${rival.ruler ? `${rival.ruler.title} ${rival.ruler.name}` : 'El gobierno de ' + rival.name} ${rival.ruler && rival.ruler.age > 55 ? 'está viejo y tose sangre, según su barbero' : 'pasa más tiempo con sus generales que con su familia'}.`,
          ])
        : pick([
            `Un mercader asegura que ${rival.name} negocia en secreto con nuestros enemigos. No he podido confirmarlo.`,
            `Se rumorea que ${rival.name} prepara una gran flota. Mis fuentes no se ponen de acuerdo.`,
            `Dicen que en ${rival.name} han encontrado una mina de plata. Puede ser un cuento para asustar a los acreedores.`,
          ]);
      facts.push(`Rumor: ${r}`);
    }
    if (!facts.length) facts.push('Un año tranquilo: ni tropas extranjeras en la frontera ni sobresaltos en las provincias.');
    // Estado de la situación.
    const ownMen = s.data.armies!.filter((a) => a.countryId === c.id).reduce((t, a) => t + armySize(a.units), 0);
    const happy = own.size ? [...own].reduce((t, id) => t + (s.provinces.get(id)?.happiness ?? 0), 0) / own.size : 0;
    const situation: string[] = [];
    if (threat > ownMen * 1.2 && threat > 0) situation.push(`La situación es crítica: hay más tropas extranjeras junto a nuestra frontera (${round(threat)}) que soldados nuestros en pie (${round(ownMen)}).`);
    else if (threat > ownMen * 0.5) situation.push('La situación es tensa: nuestros vecinos se arman y la frontera no está tan segura como antes.');
    else situation.push('La frontera está tranquila por ahora; ningún vecino parece capaz de amenazarnos este año.');
    if (wars.length) situation.push(`Seguimos en guerra con ${wars.map((w) => cname(w)).join(' y ')}.`);
    situation.push(happy >= 60 ? 'Dentro del reino, el pueblo está contento y la autoridad de la Corona no se discute.' : happy >= 40 ? 'Dentro del reino hay murmullos, nada que una buena cosecha no arregle.' : 'Dentro del reino el descontento crece; os ruego que lo atendáis antes de que llegue a las armas.');
    if (inc && inc.upkeep > inc.income * 0.7) situation.push('El ejército cuesta casi todo lo que rinde el reino; así no se aguantan muchos años.');
    const spy = courtOf(c).council.find((x) => x.role === 'spymaster');
    const late = spy && spy.loyalty < 30 ? ' (La carta llegó tarde y con el sello roto.)' : '';
    const report: IntelReport = {
      country: c.id,
      year: log.year,
      to: `${c.ruler.title} ${c.ruler.name}, ${c.name}`,
      from: spy ? `${spy.name}, ${/^(la|sor|doña) /i.test(spy.name) ? 'maestra espía' : 'maestro espía'}` : 'El servicio secreto de la Corona',
      subject: `Informe de inteligencia — Año de Gracia ${log.year}`,
      opening: pick(OPENINGS),
      facts,
      situation: situation.join(' '),
      closing: pick(CLOSINGS) + late,
      edited: false,
    };
    db.prepare('INSERT OR REPLACE INTO intel_reports (country, year, data) VALUES (?, ?, ?)').run(c.id, log.year, JSON.stringify(report));
  }
}

export function reportYears(countryId: number): number[] {
  return (db.prepare('SELECT year FROM intel_reports WHERE country = ? ORDER BY year DESC').all(countryId) as { year: number }[]).map((r) => r.year);
}

export function getReport(countryId: number, y?: number): IntelReport | null {
  const row = (y === undefined
    ? db.prepare('SELECT data FROM intel_reports WHERE country = ? ORDER BY year DESC LIMIT 1').get(countryId)
    : db.prepare('SELECT data FROM intel_reports WHERE country = ? AND year = ?').get(countryId, y)) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as IntelReport) : null;
}

export function saveReport(raw: unknown): IntelReport {
  const r = (raw ?? {}) as Partial<IntelReport>;
  if (typeof r.country !== 'number' || typeof r.year !== 'number') throw new WorldError('Informe no válido.');
  const old = getReport(r.country, r.year);
  if (!old) throw new WorldError('Ese informe no existe.');
  const rep: IntelReport = {
    ...old,
    to: clean(r.to, 120) || old.to,
    from: clean(r.from, 120) || old.from,
    subject: clean(r.subject, 150) || old.subject,
    opening: clean(r.opening, 1500),
    facts: (Array.isArray(r.facts) ? r.facts : old.facts).map((x) => clean(x, 600)).filter(Boolean).slice(0, 30),
    situation: clean(r.situation, 3000),
    closing: clean(r.closing, 600),
    edited: true,
  };
  db.prepare('INSERT OR REPLACE INTO intel_reports (country, year, data) VALUES (?, ?, ?)').run(rep.country, rep.year, JSON.stringify(rep));
  return rep;
}

/** Resultado publicado de la acción del rey en un año (para su despacho). */
export function publishedAction(countryId: number, y: number): TurnAction | null {
  const a = readAction(countryId, y);
  return a && a.published ? publicAction(a) : null;
}

/** Partida nueva: fuera acciones, informes e historias viejas (se reescriben). */
export function resetLore() {
  db.exec('DELETE FROM turn_actions; DELETE FROM intel_reports;');
}
