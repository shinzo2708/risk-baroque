// Mesa del Máster automática: lee la acción libre de un rey (reglas por
// palabras y frases en español, con sinónimos y negaciones), detecta una o
// varias intenciones y propone efectos con ventajas y desventajas según el
// estado del reino, la intensidad del texto y algo de azar controlado.
// El Máster puede retocarlo; si no lo toca, se aplica tal cual al pasar el año.
import { armySize, provinceAreas, provinceIncome, recruitCost, type Country, type MasterEffects } from '@risk/shared';
import { worldState } from './world.js';
import { rng } from './worldgen.js';
import { atWarWith } from './diplomacy.js';
import { buildRealmContext, type RealmContext } from './realmContext.js';

export interface DetectedIntent {
  id: string;
  label: string;
  /** Palabras del texto que la han activado. */
  words: string[];
}

export interface AutoAnalysis {
  intents: DetectedIntent[];
  effects: MasterEffects;
  notes: string[];
  /** No se ha entendido bien: conviene que el Máster lo mire. */
  review: boolean;
  /** Frases para la narración que citan a la gente y los hechos del reino. */
  flavor: string[];
}

/** Minúsculas y sin tildes, para comparar. */
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const NEG = ['no', 'sin', 'nunca', 'jamas', 'evitar', 'evitando', 'ni', 'rechaza', 'rechazar', 'renuncia', 'renunciar', 'prohibe', 'prohibir', 'caso', 'temor', 'miedo', 'prevenir'];

type UnitId = 'levies' | 'infantry' | 'cavalry' | 'artillery';

interface Rule {
  id: string;
  label: string;
  /** Raíces o frases (ya normalizadas). Una raíz casa con cualquier palabra que empiece por ella. */
  keys: string[];
}

const RULES: Rule[] = [
  { id: 'war', label: 'Guerra o movilización', keys: ['guerra', 'invadir', 'invasion', 'atacar', 'ataque', 'conquist', 'moviliz', 'asedi', 'campana militar', 'marchar contra', 'ofensiva', 'hostilidades', 'estado de guerra', 'declarar la guerra', 'declaramos la guerra'] },
  { id: 'recruit', label: 'Reclutar tropas', keys: ['reclut', 'alist', 'leva', 'levar', 'enganche', 'nuevo ejercito', 'nuevas tropas', 'formar un ejercito', 'regimiento', 'tercio', 'soldados', 'milicia', 'caballeria', 'artilleria', 'canones', 'jinetes', 'arcabuc', 'piquer', 'reforzar el ejercito', 'reforzar las tropas', 'reforzarse', 'reforzar nuestras fuerzas', 'fuerzas del ejercito'] },
  { id: 'mercs', label: 'Mercenarios', keys: ['mercenari', 'condotier', 'compania libre', 'soldados de fortuna', 'a sueldo', 'contratar tropas', 'contratamos a'] },
  { id: 'build', label: 'Obras e infraestructura', keys: ['constru', 'edific', 'levantar', 'obras', 'infraestructura', 'camino', 'calzada', 'puente', 'muralla', 'fortale', 'fortific', 'canal', 'acueducto', 'puerto', 'astillero', 'granero', 'urbaniz'] },
  { id: 'trade', label: 'Comercio', keys: ['comerci', 'mercader', 'feria', 'mercado', 'ruta comercial', 'export', 'import', 'gremio', 'banco', 'banquero', 'compania de indias', 'tratado comercial', 'aduana'] },
  { id: 'taxUp', label: 'Subir impuestos', keys: ['subir impuesto', 'subir los impuesto', 'aumentar impuesto', 'aumentar los impuesto', 'elevar impuesto', 'nuevo impuesto', 'impuesto extraordinario', 'tributo extraordinario', 'un impuesto', 'impuesto del', 'impuesto de un', 'nuevo tributo', 'un tributo', 'gravar', 'recaudar', 'recaudacion', 'diezmo', 'alcabala', 'confiscar', 'requisar'] },
  { id: 'taxDown', label: 'Bajar impuestos', keys: ['bajar impuesto', 'bajar los impuesto', 'reducir impuesto', 'reducir los impuesto', 'rebaj', 'condon', 'perdonar deudas', 'exim', 'exencion', 'reducir los tributo', 'bajar los tributo', 'eliminar impuesto', 'suprimir impuesto'] },
  { id: 'fest', label: 'Fiestas y propaganda', keys: ['fiesta', 'festival', 'torneo', 'justa', 'banquete', 'celebra', 'desfile', 'propaganda', 'pregon', 'proclama', 'discurso', 'coronacion', 'teatro', 'corrida'] },
  { id: 'faith', label: 'Fe y religión', keys: ['iglesia', 'catedral', 'misa', ' fe ', 'obispo', 'clero', 'peregrin', 'santo', 'monasterio', 'convento', 'cruzada', 'conversion', 'inquisicion', 'reliquia', 'templo', 'mezquita', 'rezar', 'oracion', 'procesion', 'romeria', 'misa mayor'] },
  { id: 'spy', label: 'Espionaje e intriga', keys: ['espia', 'espiar', 'sabot', 'infiltr', 'asesin', 'envenen', 'conspir', 'intriga', 'complot', 'robar', 'soborn', 'chantaj', 'agentes secretos'] },
  { id: 'diplo', label: 'Diplomacia', keys: ['alianza', 'aliarnos', 'aliarse', 'pacto', 'embajad', 'embajador', 'matrimonio', 'boda', 'casar', 'regalo', 'amistad', 'negociar', 'diplomac', 'enviado'] },
  { id: 'peace', label: 'Paz', keys: ['paz', 'armisticio', 'tregua', 'rendicion', 'cese de hostilidades', 'reconcili'] },
  { id: 'reform', label: 'Reformas y leyes', keys: ['reforma', ' ley ', 'leyes', 'codigo', 'decreto', 'edicto', 'administracion', 'burocracia', 'universidad', 'academia', 'censo', 'cortes', 'parlamento', 'leva forzosa', 'servicio obligatorio', 'tolerancia', 'libertad de culto', 'religion oficial', 'ortodoxia'] },
  { id: 'explore', label: 'Exploración', keys: ['explor', 'expedicion', 'descubri', 'cartograf', 'colonia', 'coloniz', 'ultramar', 'nuevas tierras'] },
  { id: 'econ', label: 'Impulsar la economía', keys: ['alzar la economia', 'mejorar la economia', 'impulsar la economia', 'reactivar la economia', 'economia del reino', 'prosperidad', 'agricultur', 'cosecha', 'industria', 'manufactur', 'artesan', 'riqueza', 'campos de cultivo', 'regadio'] },
  { id: 'warEco', label: 'Economía de guerra', keys: ['economia de guerra', 'forja', 'fundicion', 'fabricar armas', 'produccion de armas', 'polvora', 'arsenal'] },
  { id: 'demob', label: 'Desmovilizar', keys: ['desmoviliz', 'licenciar', 'economia de paz', 'volver a casa', 'reducir el ejercito'] },
  { id: 'repress', label: 'Mano dura', keys: ['reprim', 'aplastar', 'ahorcar', 'castig', 'purga', 'ley marcial', 'mano dura', 'ejecutar', 'encarcel'] },
  { id: 'immig', label: 'Abrir las fronteras', keys: ['inmigra', 'colonos', 'abrir las fronteras', 'abrir fronteras', 'abrimos las fronteras', 'acoger', 'refugiad', 'repoblar', 'atraer pobladores', 'nuevos pobladores'] },
  { id: 'emig', label: 'Expulsar o cerrar fronteras', keys: ['expuls', 'destierr', 'desterrar', 'cerrar las fronteras', 'cerrar fronteras', 'deportar'] },
  { id: 'relief', label: 'Ayuda al pueblo', keys: ['hambruna', 'repartir pan', 'trigo para', 'grano', 'limosna', 'hospital', 'caridad', 'socorr', 'epidemia', 'peste', 'medicos'] },
];

const STRONG = ['todo el ejercito', 'todas las tropas', 'todo el reino', 'masiv', 'general', 'total', 'enorme', 'gran ', 'grandes', 'inmens', 'todos los', 'toda la', 'a cualquier precio', 'sin piedad', 'maximo'];
const WEAK = ['algunas', 'algunos', 'pequen', 'unos pocos', 'unas pocas', 'modest', 'discret', 'poco a poco', 'prudente', 'limitad'];

function matchKey(text: string, words: string[], key: string): { hit: boolean; negated: boolean } {
  if (key.includes(' ')) {
    const i = text.indexOf(key);
    if (i < 0) return { hit: false, negated: false };
    const before = text.slice(Math.max(0, i - 30), i).split(/\s+/).filter(Boolean).slice(-4);
    return { hit: true, negated: before.some((w) => NEG.includes(w)) };
  }
  for (let k = 0; k < words.length; k++) {
    if (!words[k].startsWith(key)) continue;
    const before = words.slice(Math.max(0, k - 3), k);
    return { hit: true, negated: before.some((w) => NEG.includes(w)) };
  }
  return { hit: false, negated: false };
}

/** Otros reinos nombrados en el texto (por su nombre o la parte tras "Reino de", "República de"…). */
function mentionedCountries(text: string, me: Country): Country[] {
  const out: Country[] = [];
  for (const c of worldState().countries.values()) {
    if (c.id === me.id) continue;
    const full = norm(c.name);
    const short = full.replace(/^(gran ducado|reino|imperio|ducado|principado|sultanato|senorio|marca|condado|republica|confederacion|zarato|califato|khanato)\s+(de|del)\s+/, '');
    if (text.includes(full) || (short.length >= 4 && text.includes(short))) out.push(c);
  }
  return out;
}

/** Hombres pedidos en el texto ("3000 hombres", "5.000 soldados"), si los hay. */
function askedMen(text: string): number | null {
  const m = text.match(/(\d[\d.]{2,})\s*(hombres|soldados|jinetes|lanzas|infantes|mercenarios|efectivos|tropas)/);
  if (!m) return null;
  const n = Number(m[1].replace(/\./g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

const round100 = (n: number) => Math.max(100, Math.round(n / 100) * 100);

export function analyzeAction(c: Country, title: string, body: string, seed = Date.now(), context?: RealmContext): AutoAnalysis {
  const s = worldState();
  const ctx = context ?? buildRealmContext(c);
  const flavor: string[] = [];
  const rand = rng((seed ^ (c.id * 7919)) >>> 0);
  const jitter = () => 0.85 + rand() * 0.3;
  const text = ` ${norm(`${title}. ${body}`)} `;
  const words = text.split(/[^a-z0-9ñ]+/).filter(Boolean);
  const intents: DetectedIntent[] = [];
  for (const r of RULES) {
    const hits: string[] = [];
    let negs = 0;
    for (const k of r.keys) {
      const m = matchKey(text, words, k);
      if (!m.hit) continue;
      if (m.negated) negs++;
      else hits.push(k.trim());
    }
    if (hits.length && hits.length > negs) intents.push({ id: r.id, label: r.label, words: hits.slice(0, 4) });
  }
  // "Guerra" a secas no basta (p. ej. "para pagar la guerra").
  const war = intents.find((i) => i.id === 'war');
  if (war && war.words.every((w) => w === 'guerra') && !/contra|declar|invad|atac/.test(text)) intents.splice(intents.indexOf(war), 1);
  // "Campaña militar" sin enemigo ni palabras de ataque = reforzar el ejército, no guerra.
  const war2 = intents.find((i) => i.id === 'war');
  if (war2 && !/declar|invad|atac|conquist|contra |estado de guerra|moviliz/.test(text)) {
    intents.splice(intents.indexOf(war2), 1);
    if (!intents.some((i) => i.id === 'recruit')) intents.push({ id: 'recruit', label: 'Reclutar tropas', words: war2.words });
  }
  // Con mercenarios, "soldados" no es una leva aparte.
  if (intents.some((i) => i.id === 'mercs')) {
    const r = intents.findIndex((i) => i.id === 'recruit');
    if (r >= 0 && intents[r].words.every((w) => w === 'soldados')) intents.splice(r, 1);
  }
  // "Bajar impuestos" gana a "subir" si aparecen los dos con la misma fuerza.
  if (intents.some((i) => i.id === 'taxDown') && intents.some((i) => i.id === 'taxUp')) {
    const up = intents.find((i) => i.id === 'taxUp')!, down = intents.find((i) => i.id === 'taxDown')!;
    intents.splice(intents.indexOf(up.words.length > down.words.length ? down : up), 1);
  }
  const has = (id: string) => intents.some((i) => i.id === id);
  const intensity = STRONG.some((k) => text.includes(k)) ? 1.5 : WEAK.some((k) => text.includes(k)) ? 0.6 : 1;

  // Estado del reino.
  const own = [...s.provinces.values()].filter((p) => p.countryId === c.id);
  const areas = provinceAreas(s.terrain, s.provinceMap);
  const income = Math.max(100, own.reduce((t, p) => t + provinceIncome(p, areas.get(p.id), c), 0));
  const pop = own.reduce((t, p) => t + p.population, 0);
  const men = (s.data.armies ?? []).filter((a) => a.countryId === c.id).reduce((t, a) => t + armySize(a.units), 0);
  const happy = own.length ? own.reduce((t, p) => t + p.happiness, 0) / own.length : 50;
  const targets = mentionedCountries(text, c);
  const target = targets[0];
  const warTarget = targets.find((t) => {
    const full = norm(t.name);
    const short = full.replace(/^\S+(\s+\S+)?\s+(de|del)\s+/, '');
    for (const n of [full, short]) {
      const i = text.indexOf(n);
      if (i < 0) continue;
      const near = text.slice(Math.max(0, i - 60), i);
      if (/(contra|invadir|invasion de|atacar|ataque a|conquistar|guerra a|guerra con|declar\w* la guerra|marchar sobre|asediar)/.test(near)) return true;
    }
    return false;
  });
  const wars = atWarWith(c.id);

  const e: MasterEffects = {};
  const notes: string[] = [];
  const addGold = (n: number) => (e.gold = Math.round((e.gold ?? 0) + n));
  const addStab = (n: number) => (e.stability = Math.round((e.stability ?? 0) + n));
  const addPrestige = (n: number) => (e.prestige = Math.round((e.prestige ?? 0) + n));
  const addTroops = (type: UnitId, n: number) => {
    e.troops ??= [];
    const t = e.troops.find((x) => x.type === type);
    if (t) t.amount += round100(n);
    else e.troops.push({ type, amount: round100(n) });
  };
  const addRel = (country: number, delta: number) => {
    e.relations ??= [];
    const r = e.relations.find((x) => x.country === country);
    if (r) r.delta = Math.max(-100, Math.min(100, r.delta + Math.round(delta)));
    else e.relations.push({ country, delta: Math.round(delta) });
  };
  const unitFromText = (): UnitId => (/caballeri|jinete|lancer|coracer|dragon/.test(text) ? 'cavalry' : /artilleri|canon|bombard|culebrin/.test(text) ? 'artillery' : /milicia|campesin|levas|leva /.test(text) ? 'levies' : 'infantry');

  if (has('war')) {
    if (warTarget && !wars.includes(warTarget.id)) {
      e.declareWar = warTarget.id;
      notes.push(`Guerra contra ${warTarget.name}.`);
    } else if (!warTarget && !wars.length) notes.push('Habla de guerra pero no nombra a ningún enemigo: solo se moviliza.');
    // Movilización: levas, oro y cansancio; más prestigio si es una guerra declarada.
    const levy = round100(Math.min(pop * 0.003 * intensity * jitter(), 15000));
    addTroops('levies', levy);
    addGold(-recruitCost('levies', levy));
    addStab(-3 * intensity);
    addPrestige(warTarget ? 4 : 1);
    if (intensity > 1.2 || /estado de guerra|movilizacion general/.test(text)) e.warEconomy = true;
    if (warTarget) addRel(warTarget.id, -40);
  }
  if (has('recruit') && !has('mercs')) {
    const type = unitFromText();
    const n = askedMen(text) ?? pop * 0.003 * intensity * jitter();
    const amount = round100(Math.min(n, pop * 0.02));
    addTroops(type, amount);
    addGold(-recruitCost(type, amount));
    addStab(-(amount > pop * 0.006 ? 3 : 1));
    if (askedMen(text) && askedMen(text)! > pop * 0.02) notes.push('Pedía más hombres de los que el reino puede dar: se recortan.');
  }
  if (has('mercs')) {
    const n = round100(Math.min(askedMen(text) ?? 600 * intensity * jitter(), 5000));
    const captain = (body.match(/(?:capit[aá]n|a)\s+([A-ZÁÉÍÓÚÑ][\wáéíóúñ]+(?:\s+(?:el|la)\s+[A-ZÁÉÍÓÚÑ][\wáéíóúñ]+)?)/) ?? [])[1] ?? pickName(rand);
    const company = (body.match(/((?:la\s+)?[Cc]ompa[ñn][ií]a\s+[A-ZÁÉÍÓÚÑ][\wáéíóúñ]+(?:\s+(?:de|del)\s+[A-ZÁÉÍÓÚÑ][\wáéíóúñ]+)?)/) ?? body.match(/((?:los|las)\s+[A-ZÁÉÍÓÚÑ][\wáéíóúñ]+(?:\s+(?:de|del)\s+[A-ZÁÉÍÓÚÑ][\wáéíóúñ]+)?)/) ?? [])[1] ?? pickCompany(rand);
    e.mercenary = { captain, name: company, men: n };
    addGold(-Math.round(n * 0.4));
    if (rand() < 0.2) {
      addStab(-2);
      notes.push('Los mercenarios causan algún desorden en los pueblos por donde pasan.');
    }
  }
  if (has('build')) {
    const big = intensity > 1.2 || own.length > 30;
    e.infrastructure = (e.infrastructure ?? 0) + (big ? 2 : 1);
    addGold(-Math.round((big ? 600 : 300) * jitter()));
    addStab(1);
  }
  if (has('trade')) {
    addGold(Math.round(income * 0.15 * intensity * jitter()));
    addStab(1);
    if (target) addRel(target.id, 10);
  }
  if (has('taxUp')) {
    addGold(Math.round(income * 0.35 * intensity * jitter()));
    addStab(-6 * intensity);
    if (/permanente|ley|para siempre|cada ano/.test(text)) e.laws = { ...(e.laws ?? {}), tax: 'altos' };
    if (happy < 40) {
      addStab(-3);
      notes.push('El reino ya estaba descontento: el impuesto cae muy mal.');
    }
  }
  if (has('taxDown')) {
    addGold(-Math.round(income * 0.15 * jitter()));
    addStab(6 * intensity);
    if (/permanente|ley|para siempre|cada ano/.test(text)) e.laws = { ...(e.laws ?? {}), tax: 'bajos' };
  }
  // Afrentas a la fe: saquear templos, confiscar bienes del clero, desafiar al sumo sacerdote.
  if (/saquear (la |las |los )?(iglesia|templo|convento|monasterio)|bienes (de la iglesia|del clero)|confiscar (las )?tierras de la iglesia|desafiar al (papa|sumo sacerdote|patriarca)|contra el (papa|sumo sacerdote)|quemar (la |las )?iglesia|profan/.test(text)) {
    e.churchFavor = (e.churchFavor ?? 0) - 20;
    notes.push('Tocar los templos enfada a la fe del reino: su favor cae en picado.');
  }
  if (has('fest')) {
    addGold(-Math.round(180 * intensity * jitter()));
    addStab(4 * intensity);
    addPrestige(3);
  }
  if (has('faith')) {
    addGold(-Math.round(150 * intensity * jitter()));
    addStab(3);
    addPrestige(2);
    // La fe del reino lo ve: templos, ritos y procesiones suben el favor; profanar lo hunde.
    e.churchFavor = (e.churchFavor ?? 0) + Math.round(6 * intensity);
    if (/cruzada|guerra santa|diezmo|sumo sacerdote|sede sagrada/.test(text)) e.churchFavor += 4;
    if (/inquisicion|conversion forzosa|quemar herejes|ortodoxia/.test(text)) {
      e.laws = { ...(e.laws ?? {}), faith: 'estricta' };
      addStab(-3);
      notes.push('La mano dura religiosa contenta al clero y asusta a las minorías.');
    }
  }
  if (has('spy')) {
    addGold(-Math.round(200 * jitter()));
    const spy = ctx.council.spymaster;
    const risk = Math.max(0.08, 0.5 - (spy ? spy.skill * 0.04 : 0) + (spy && spy.loyalty < 30 ? 0.15 : 0));
    const caught = rand() < risk;
    if (spy) flavor.push(caught ? `Los hombres de ${spy.name} fueron vistos donde no debían; el maestro espía jura que no volverá a pasar.` : `${spy.name} sonrió al leer el último mensaje cifrado: todo había salido según lo previsto.`);
    if (target) addRel(target.id, caught ? -30 : -5);
    if (caught) {
      addPrestige(-3);
      notes.push(`Los agentes fueron descubiertos${target ? ` por ${target.name}` : ''}: escándalo diplomático.`);
    } else notes.push('La intriga sale bien; el Máster decide qué se consigue exactamente.');
  }
  if (has('diplo')) {
    addGold(-100);
    addPrestige(2);
    if (target) addRel(target.id, /matrimonio|boda|casar/.test(text) ? 25 : 15);
    else notes.push('Diplomacia sin reino nombrado: solo prestigio.');
  }
  if (has('peace')) {
    if (target && wars.includes(target.id)) e.makePeace = target.id;
    else if (wars.length === 1) e.makePeace = wars[0];
    addStab(3);
    if (e.makePeace !== undefined) addRel(e.makePeace, 20);
  }
  if (has('reform')) {
    addGold(-100);
    e.infrastructure = (e.infrastructure ?? 0) + 1;
    addStab(-1);
    addPrestige(1);
    if (/leva forzosa|servicio obligatorio|reclutamiento obligatorio/.test(text)) e.laws = { ...(e.laws ?? {}), levy: 'leva' };
    if (/voluntari/.test(text)) e.laws = { ...(e.laws ?? {}), levy: 'voluntarios' };
    if (/tolerancia|libertad de culto/.test(text)) e.laws = { ...(e.laws ?? {}), faith: 'tolerancia' };
  }
  if (has('explore')) {
    addGold(-200);
    addPrestige(4);
    if (rand() < 0.3) {
      addGold(Math.round(income * 0.3));
      notes.push('¡La expedición vuelve con riquezas!');
    } else notes.push('La expedición vuelve con mapas, pero sin oro.');
  }
  if (has('econ')) {
    addGold(Math.round(income * 0.12 * intensity * jitter()) - 150);
    e.infrastructure = Math.max(e.infrastructure ?? 0, 1);
    addStab(1);
  }
  if (has('warEco')) {
    e.warEconomy = true;
    addStab(-2);
  }
  if (has('demob')) {
    e.warEconomy = false;
    addStab(2);
    if (men > 0) addTroops('levies', -Math.min(men * 0.3, 3000));
  }
  if (has('repress')) {
    addGold(-100);
    addStab(happy < 35 ? 4 : -2);
    addPrestige(-2);
  }
  if (has('relief')) {
    addGold(-Math.round(220 * intensity * jitter()));
    addStab(5 * intensity);
    addPrestige(1);
  }

  // --- El reino y su gente modulan el resultado ---
  const scaleTroops = (k: number) => e.troops?.forEach((t) => t.amount > 0 && (t.amount = round100(t.amount * k)));
  const scaleGoldGain = (k: number) => {
    if ((e.gold ?? 0) > 0) e.gold = Math.round(e.gold! * k);
  };
  const scaleRel = (k: number, only?: number) => e.relations?.forEach((r) => (only === undefined || r.country === only) && r.delta > 0 && (r.delta = Math.round(r.delta * k)));
  const up = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const traits = ctx.ruler?.traits ?? [];
  const military = has('war') || has('recruit');
  const marshal = ctx.council.marshal, treasurer = ctx.council.treasurer, bishop = ctx.council.bishop, chancellor = ctx.council.chancellor;
  if (military && marshal) {
    if (marshal.skill <= 4) {
      scaleTroops(0.85);
      addStab(-1);
      notes.push(`El mariscal ${marshal.name} es poco hábil (${marshal.skill}/10): la leva rinde menos.`);
      flavor.push(`${marshal.name} se enredó con las listas de revista, y no pocos reclutas se perdieron por el camino.`);
    } else if (marshal.skill >= 7) {
      scaleTroops(1.15);
      flavor.push(`${up(marshal.name)} pasó revista en persona; dicen que sabía el nombre de cada sargento.`);
    } else flavor.push(`${up(marshal.name)} se encargó de que cada compañía tuviera sus picas y su pan.`);
    if (marshal.traits.includes('cobarde' as never)) {
      scaleTroops(0.9);
      notes.push(`${up(marshal.name)} es cobarde: los reclutas lo notan.`);
    }
    if (marshal.loyalty < 30) notes.push(`Ojo: ${marshal.name} es poco leal (${marshal.loyalty}).`);
  }
  if (military && traits.includes('guerrero')) {
    scaleTroops(1.15);
    flavor.push(`El propio ${ctx.ruler!.title.toLowerCase()} ${ctx.ruler!.name}, hombre de armas, arengó a los soldados desde su caballo.`);
  }
  if (military && e.troops?.some((t) => t.amount > 0) && ctx.regiments[0]) flavor.push(`Los nuevos hombres engrosaron las filas de «${ctx.regiments[0].name}», a las órdenes de ${ctx.regiments[0].general}.`);
  if ((has('taxUp') || has('trade') || has('econ')) && treasurer) {
    scaleGoldGain(0.8 + treasurer.skill * 0.04);
    if (treasurer.loyalty < 30 && (e.gold ?? 0) > 0) {
      const lost = Math.round(e.gold! * 0.2);
      e.gold = e.gold! - lost;
      notes.push(`El tesorero ${treasurer.name} (lealtad ${treasurer.loyalty}) se queda con ${lost} de oro.`);
      flavor.push(`Las cuentas de ${treasurer.name} no cuadran del todo; en la corte ya se murmura.`);
    } else flavor.push(`${up(treasurer.name)} lo anotó todo en su libro de cuentas, moneda a moneda.`);
  }
  if ((has('taxUp') || has('trade')) && traits.includes('mercader')) scaleGoldGain(1.1);
  if (has('faith')) {
    if (bishop) {
      addStab(Math.floor(bishop.skill / 3));
      flavor.push(`${bishop.name} ofició el gran rito en ${ctx.capital}; el templo mayor se quedó pequeño.`);
    }
    if (traits.includes('piadoso')) addStab(2);
  }
  if (has('fest') && traits.includes('carismatico')) addStab(2);
  if (has('repress') && traits.includes('cruel')) addStab(2);
  if (has('build')) {
    if (traits.includes('constructor') && (e.gold ?? 0) < 0) e.gold = Math.round(e.gold! * 0.8);
    const builder = ctx.notables.find((n) => /obras|arquitect|ingenier/i.test(n.role));
    if (builder) flavor.push(`${builder.name}, ${builder.role}, dirigió las obras con su habitual cabezonería.`);
  }
  if ((has('taxUp') || has('trade')) && !has('build')) {
    const banker = ctx.notables.find((n) => /banquer|contrabandista|mercader/i.test(n.role));
    if (banker) flavor.push(`Dicen que ${banker.name} (${banker.role}) sacó buena tajada del asunto.`);
  }
  if (has('diplo') || has('peace')) {
    if (chancellor) {
      scaleRel(0.8 + chancellor.skill * 0.05);
      flavor.push(`${up(chancellor.name)}, canciller del reino, llevó las conversaciones con paciencia de monje.`);
    }
    if (traits.includes('diplomatico')) scaleRel(1.2);
  }
  // Rivales y viejos amigos de la historia del reino.
  const war0 = ctx.namedWars[0];
  for (const r of ctx.rivals) {
    const rel = e.relations?.find((x) => x.country === r.id);
    if (rel && rel.delta > 0) {
      scaleRel(0.5, r.id);
      notes.push(`${r.name} es rival histórico: la reconciliación cuesta el doble.`);
      flavor.push(`En ${r.name} nadie ha olvidado ${war0 ?? 'las viejas guerras'}; los embajadores fueron recibidos con frialdad.`);
    }
    if (e.declareWar === r.id) {
      addPrestige(2);
      addStab(2);
      flavor.push(`En las tabernas de ${ctx.capital} se canta otra vez la copla de ${war0 ?? 'la última guerra'}: el pueblo quiere revancha contra ${r.name}.`);
    }
  }
  for (const fr of ctx.friends) {
    if (e.relations?.some((x) => x.country === fr.id && x.delta > 0)) {
      scaleRel(1.5, fr.id);
      if (has('trade')) scaleGoldGain(1.2);
      flavor.push(`La vieja amistad con ${fr.name} facilitó las cosas.`);
    }
  }
  // Lo que ya se hizo los años anteriores rinde menos.
  const repeats = intents.filter((i) => ctx.past.slice(0, 2).some((p) => p.intents.includes(i.id))).map((i) => i.label);
  if (repeats.length && repeats.length === intents.length) {
    scaleGoldGain(0.75);
    scaleTroops(0.75);
    if ((e.stability ?? 0) > 0) e.stability = Math.round(e.stability! * 0.75);
    notes.push(`Repite lo de años anteriores (${repeats.join(', ')}): rinde menos.`);
  }
  // Sucesos del año.
  const plague = ctx.troubles.some((t) => t.id === 'peste'), drought = ctx.troubles.some((t) => t.id === 'sequia');
  if ((plague || drought) && (has('relief') || has('faith') || has('build'))) {
    addStab(3);
    notes.push(`Llega en buen momento: el reino sufre ${plague ? 'la peste' : 'la sequía'}.`);
  }
  if ((plague || drought) && has('taxUp')) {
    addStab(-3);
    notes.push(`Cobrar impuestos en plena ${plague ? 'peste' : 'sequía'} enfada mucho al pueblo.`);
  }

  // Un contratiempo de vez en cuando: nada sale perfecto.
  if (intents.length && rand() < 0.15) {
    const bad = rand() < 0.5;
    if (bad) {
      addGold(-Math.round(income * 0.05));
      notes.push('Contratiempo: los gastos se disparan un poco.');
    } else {
      addStab(-2);
      notes.push('Contratiempo: hay murmullos en las plazas.');
    }
  }
  // Sin oro suficiente, el pueblo paga la diferencia.
  if ((e.gold ?? 0) < 0 && c.treasury + (e.gold ?? 0) < 0) {
    addStab(-3);
    notes.push('El tesoro no llega: se pagará con deudas y el pueblo lo nota.');
  }
  const review = !intents.length;
  if (review) {
    addStab(1);
    notes.push('No se ha reconocido ninguna intención clara: efecto neutro pequeño. Revisar.');
  }
  // --- Migraciones ---
  if (has('immig')) {
    const people = Math.round(Math.min(30000, ctx.population * 0.012 * intensity * jitter()) / 100) * 100;
    e.migration = { amount: people, ...(target ? { realm: target.id } : {}) };
    addStab(-1);
    notes.push('La llegada de forasteros trae brazos y oro, pero también recelos en los pueblos.');
  }
  if (has('emig')) {
    const people = Math.round(Math.min(20000, ctx.population * 0.008 * intensity * jitter()) / 100) * 100;
    e.migration = { amount: -people, ...(target ? { realm: target.id } : {}) };
    addStab(1);
    notes.push('Los que se van se llevan sus oficios; los que se quedan, más tranquilos.');
  }
  // --- Escenas en el mapa ---
  const ownProv = [...s.provinces.values()].filter((p) => p.countryId === c.id);
  const namedProv = ownProv.find((p) => p.name.length > 3 && text.includes(norm(p.name))) ?? ownProv.find((p) => p.city && p.city.length > 3 && text.includes(norm(p.city)));
  const scenes: NonNullable<MasterEffects['scenes']> = [];
  const add = (scene: NonNullable<MasterEffects['scenes']>[number]['scene'], extra: { realm?: number } = {}) => {
    if (!scenes.some((x) => x.scene === scene)) scenes.push({ scene, ...(namedProv ? { province: namedProv.id } : {}), intensity: intensity > 1.2 ? 3 : intensity < 0.8 ? 1 : 2, ...extra });
  };
  if (has('immig')) add('inmigracion', target ? { realm: target.id } : {});
  if (has('emig')) add('emigracion', target ? { realm: target.id } : {});
  if (has('war') || has('recruit') || has('mercs')) add(/desfile|parada/.test(text) ? 'desfile' : 'leva');
  if (has('build')) add(/catedral|palacio|monumento|basilica|gran obra|acueducto|universidad/.test(text) ? 'monumento' : 'obras');
  if (has('fest')) add(/banquete|cena|festin/.test(text) ? 'banquete' : /torneo|justa/.test(text) ? 'torneo' : /feria/.test(text) ? 'feria' : /pregon|propaganda|proclama|cartel/.test(text) ? 'propaganda' : 'fiesta');
  if (has('trade')) add(/feria/.test(text) ? 'feria' : 'mercado', target ? { realm: target.id } : {});
  if (has('faith')) add('procesion');
  if (has('diplo') && /boda|matrimonio|casar/.test(text)) add('banquete');
  if (has('spy')) add(/conspir|complot|asesin/.test(text) ? 'conspiracion' : 'espionaje', target ? { realm: target.id } : {});
  if (has('explore')) add('expedicion');
  if (has('relief') && /peste|epidemia/.test(text)) add('peste');
  else if (has('relief') && /hambr|sequia|grano|trigo/.test(text)) add('hambruna');
  if (scenes.length) e.scenes = scenes.slice(0, 3);
  for (const k of Object.keys(e) as (keyof MasterEffects)[]) if (e[k] === 0) delete e[k];
  if (e.stability) e.stability = Math.max(-25, Math.min(25, e.stability));
  return { intents, effects: e, notes, review, flavor: flavor.slice(0, 5) };
}

const CAPTAINS = ['Haldor el Tuerto', 'Ulrico Mediodedo', 'Bartolomé el Manco', 'Gerda la Loba', 'Corvino el Rojo', 'Sven Barbanegra', 'Ottón el Sordo', 'Lázaro Cien Cicatrices'];
const COMPANIES = ['los Perros de Guerra', 'la Compañía Gris', 'los Cuervos Negros', 'los Hijos del Trueno', 'las Lanzas Rotas', 'la Hermandad del Hierro'];
const pickName = (r: () => number) => CAPTAINS[Math.floor(r() * CAPTAINS.length)];
const pickCompany = (r: () => number) => COMPANIES[Math.floor(r() * COMPANIES.length)];
