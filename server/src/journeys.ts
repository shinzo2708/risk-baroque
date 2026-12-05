// Viajes del rey estilo Crusader Kings 3 (peregrinación, visita a otra corte,
// cacería, torneo, de incógnito, buscar una reliquia) en 3 a 5 etapas con
// decisiones cuyo resultado solo se sabe al elegir; y las acciones de la corte
// (festín, duelo, educar al heredero, buscar consorte).
import {
  armySize,
  COURT_ACTIONS,
  EDUCATION_FOCUS,
  findPath,
  JOURNEYS,
  type Country,
  type CourtActionKind,
  type EducationFocus,
  type Journey,
  type JourneyKind,
  type JourneyStage,
  type Suitor,
  type TraitId,
} from '@risk/shared';
import { WorldError, worldState } from './world.js';
import { addNews, masterRelation } from './diplomacy.js';
import { provinceGraphNow } from './turns.js';
import { giveItem, randomItemId } from './items.js';
import { addAllFavorPublic, addPiety, pantheonOf, addGodFavor } from './divine.js';

interface CourtState {
  /** Acciones ya hechas este año por reino. */
  used: Record<string, CourtActionKind[]>;
  /** Viaje ya hecho este año. */
  journeyYear: Record<string, number>;
  year: number;
}
function cs(): CourtState {
  const d = worldState().data as unknown as { courtActs?: CourtState };
  d.courtActs ??= { used: {}, journeyYear: {}, year: 0 };
  const y = worldState().data.turn!.year;
  if (d.courtActs.year !== y) d.courtActs = { used: {}, journeyYear: d.courtActs.journeyYear ?? {}, year: y };
  return d.courtActs;
}

function own(userId: string): Country {
  const c = [...worldState().countries.values()].find((x) => x.ownerId === userId);
  if (!c) throw new WorldError('No tienes reino.');
  if (!c.ruler) throw new WorldError('Tu reino no tiene rey.');
  return c;
}

const pick = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
const has = (c: Country, t: TraitId) => !!c.ruler?.traits.includes(t);
const pname = (id: number | null | undefined) => (id != null ? worldState().provinces.get(id)?.name ?? '?' : '?');
const cname = (id: number | null | undefined) => (id != null ? worldState().countries.get(id)?.name ?? '?' : '?');

// --- efectos ---

interface Ctx {
  c: Country;
  j: Journey | null;
  fx: string[];
}
function gold(x: Ctx, n: number) {
  x.c.treasury = Math.max(0, Math.round(x.c.treasury + n));
  x.fx.push(`${n >= 0 ? '+' : ''}${n} de oro`);
}
function prestige(x: Ctx, n: number) {
  x.c.court ??= { council: [], prestige: 0, nickname: null, deeds: {}, wonders: [], palace: 'barroco', order: null };
  x.c.court.prestige = Math.round((x.c.court.prestige ?? 0) + n);
  x.fx.push(`${n >= 0 ? '+' : ''}${n} de prestigio`);
}
function piety(x: Ctx, n: number) {
  addPiety(x.c.id, n);
  x.fx.push(`${n >= 0 ? '+' : ''}${n} de piedad`);
}
function stress(x: Ctx, n: number) {
  const r = x.c.ruler!;
  r.stress = Math.max(0, Math.min(100, (r.stress ?? 20) + n));
  x.fx.push(n < 0 ? `${n} de estrés` : `+${n} de estrés`);
}
function health(x: Ctx, n: number) {
  const r = x.c.ruler!;
  r.health = Math.max(1, Math.min(100, (r.health ?? 85) + n));
  x.fx.push(n < 0 ? `${n} de salud` : `+${n} de salud`);
}
function wound(x: Ctx, w: string) {
  const r = x.c.ruler!;
  r.wounds = [...(r.wounds ?? []), w].slice(-3);
  health(x, -12);
  x.fx.push(`herida: ${w}`);
}
function favorAll(x: Ctx, n: number) {
  addAllFavorPublic(x.c, n);
  x.fx.push(`${n >= 0 ? '+' : ''}${n} de favor de los dioses`);
}
function item(x: Ctx, kinds: Parameters<typeof randomItemId>[1], from: string) {
  const id = randomItemId(Math.random, kinds);
  giveItem(x.c, id, from);
  x.fx.push(`objeto: ${id.replace(/-/g, ' ')}`);
}
function relation(x: Ctx, other: number | null | undefined, n: number) {
  if (other == null) return;
  masterRelation(x.c.id, other, n);
  x.fx.push(`${n >= 0 ? '+' : ''}${n} de relación con ${cname(other)}`);
}
function happiness(x: Ctx, pid: number | null | undefined, n: number) {
  const p = pid != null ? worldState().provinces.get(pid) : undefined;
  if (!p) return;
  p.happiness = Math.max(0, Math.min(100, p.happiness + n));
  x.fx.push(`${n >= 0 ? '+' : ''}${n} de contento en ${p.name}`);
}

/** Probabilidad de salir bien, con rasgos y edad. */
function roll(x: Ctx, base: number, plus: TraitId[] = []): boolean {
  let p = base + plus.filter((t) => has(x.c, t)).length * 0.15;
  const age = x.c.ruler?.age ?? 30;
  if (age > 55) p -= 0.1;
  if ((x.c.ruler?.health ?? 80) < 40) p -= 0.1;
  return Math.random() < Math.max(0.05, Math.min(0.95, p));
}

// --- etapas del camino ---

interface StageDef {
  scene: string;
  title: (x: Ctx) => string;
  text: (x: Ctx) => string;
  options: { id: string; label: string; go: (x: Ctx) => string }[];
}

const ROAD: Record<string, StageDef> = {
  bandidos: {
    scene: 'bandits',
    title: () => 'Emboscada en el camino',
    text: () => 'Una partida de bandidos cierra el paso entre los árboles. Su jefe, con un ojo tapado, pide «el peaje del bosque».',
    options: [
      { id: 'luchar', label: 'Cargar contra ellos', go: (x) => (roll(x, 0.55, ['guerrero']) ? (gold(x, 60), prestige(x, 10), 'La escolta los desbanda. En su cueva hay un pequeño botín.') : (wound(x, 'un tajo en el brazo'), gold(x, -40), 'La refriega es dura: los bandidos huyen, pero el rey sangra y se pierden algunos cofres.')) },
      { id: 'pagar', label: 'Pagar el peaje', go: (x) => (gold(x, -50), stress(x, 5), 'El jefe cuenta las monedas, hace una reverencia burlona y se aparta.') },
      { id: 'hablar', label: 'Hablarles como a súbditos', go: (x) => (roll(x, 0.4, ['carismatico', 'diplomatico']) ? (prestige(x, 15), 'Sorprendidos por la voz del rey, varios bandidos piden perdón y se unen al séquito.') : (gold(x, -80), 'Se ríen del discurso y se llevan más de lo que pedían.')) },
    ],
  },
  tormenta: {
    scene: 'storm',
    title: () => 'La tormenta',
    text: () => 'El cielo se vuelve negro en pleno día. Los caballos no quieren seguir y el camino se convierte en barro.',
    options: [
      { id: 'cueva', label: 'Refugiarse en una cueva', go: (x) => (Math.random() < 0.35 ? (item(x, ['mapa', 'joya'], 'Hallazgo en una cueva'), 'Al fondo de la cueva, bajo el polvo, alguien escondió algo hace mucho tiempo.') : (stress(x, -5), 'Pasan la noche junto al fuego, oyendo los truenos.')) },
      { id: 'seguir', label: 'Seguir adelante', go: (x) => (roll(x, 0.5) ? (prestige(x, 5), 'Llegan empapados pero a tiempo. Los soldados admiran la terquedad del rey.') : (health(x, -15), 'El rey coge unas fiebres que tardarán en irse.')) },
      { id: 'rezar', label: 'Rezar a los dioses de la tormenta', go: (x) => (roll(x, 0.5, ['piadoso']) ? (favorAll(x, 5), 'La lluvia cesa de golpe. El séquito cae de rodillas.') : (stress(x, 5), 'Los dioses no responden. Sigue lloviendo.')) },
    ],
  },
  posada: {
    scene: 'inn',
    title: () => 'La posada del Cuervo',
    text: () => 'Una posada humeante al borde del camino. Hay mercaderes, soldados de permiso y una mesa de dados.',
    options: [
      { id: 'rumores', label: 'Escuchar a los mercaderes', go: (x) => {
        const others = [...worldState().countries.values()].filter((o) => o.id !== x.c.id && o.ownerId);
        const o = others.length ? pick(others) : null;
        return o ? `Un mercader bebido cuenta que en ${o.name} tienen ${Math.floor(o.treasury)} de oro y ${(worldState().data.armies ?? []).filter((a) => a.countryId === o.id).reduce((s, a) => s + armySize(a.units), 0)} soldados.` : 'Nada interesante: solo hablan del precio del trigo.';
      } },
      { id: 'dados', label: 'Jugar a los dados de incógnito', go: (x) => (Math.random() < 0.5 ? (gold(x, 70), stress(x, -10), 'La suerte sonríe al rey: se lleva el bote entre risas.') : (gold(x, -70), 'Un soldado con dados trucados le limpia la bolsa.')) },
      { id: 'descansar', label: 'Descansar junto al fuego', go: (x) => (stress(x, -15), health(x, 5), 'Una noche de sueño profundo, por fin.') },
    ],
  },
  enfermedad: {
    scene: 'sickness',
    title: () => 'Fiebres en el séquito',
    text: () => 'Varios hombres del séquito caen enfermos y el rey amanece con escalofríos.',
    options: [
      { id: 'medico', label: 'Buscar un médico en la aldea', go: (x) => (gold(x, -40), roll(x, 0.75) ? (health(x, 5), 'El médico, un viejo de manos sabias, cura al rey con hierbas.') : (health(x, -10), 'El médico resulta ser un charlatán.')) },
      { id: 'sangria', label: 'Que le hagan una sangría', go: (x) => (roll(x, 0.45) ? (health(x, 10), 'La sangría funciona: al día siguiente el rey monta a caballo.') : (health(x, -20), 'El rey queda pálido y débil durante semanas.')) },
      { id: 'rezar', label: 'Encomendarse a los dioses', go: (x) => (roll(x, 0.5, ['piadoso']) ? (health(x, 10), piety(x, 10), 'La fiebre remite al tercer día. Milagro, dicen.') : (health(x, -15), 'Los dioses callan y la fiebre sigue.')) },
    ],
  },
  ermitano: {
    scene: 'hermit',
    title: () => 'El ermitaño',
    text: () => 'En una cueva sobre el camino vive un ermitaño que, dicen, habla con los dioses. Mira al rey como si le conociera.',
    options: [
      { id: 'profecia', label: 'Pedirle una profecía', go: (x) => (piety(x, 10), `«${pick(['Tu sangre reinará cuando tú seas polvo', 'Un amigo te traicionará antes de que caiga la nieve', 'Ganarás una batalla que creías perdida', 'Cuídate del vino en las fiestas', 'Una corona extranjera llamará a tu puerta'])}», dice el ermitaño, y no dice nada más.`) },
      { id: 'bendicion', label: 'Pedirle su bendición', go: (x) => (favorAll(x, 4), stress(x, -10), 'Le traza un signo en la frente con ceniza. El rey se siente en paz.') },
      { id: 'limosna', label: 'Darle oro y seguir', go: (x) => (gold(x, -20), piety(x, 15), 'El ermitaño reparte el oro entre los pobres del valle. Se sabrá.') },
    ],
  },
  caballero: {
    scene: 'knight',
    title: () => 'Un caballero errante',
    text: () => 'Un caballero de armadura abollada cierra el puente y desafía a cualquiera que quiera cruzarlo.',
    options: [
      { id: 'retar', label: 'Aceptar el desafío', go: (x) => (roll(x, 0.5, ['guerrero']) ? (prestige(x, 25), 'El rey lo descabalga al segundo lance. El caballero, admirado, jura servirle.') : (wound(x, 'una costilla rota'), 'El caballero es mejor de lo que parecía. El rey besa el polvo.')) },
      { id: 'contratar', label: 'Ofrecerle un puesto en la corte', go: (x) => {
        gold(x, -60);
        const a = (worldState().data.armies ?? []).filter((y) => y.countryId === x.c.id).sort((p, q) => armySize(q.units) - armySize(p.units))[0];
        if (a) a.general = { name: `Sir ${pick(['Gualterio', 'Bermudo', 'Ricardo', 'Hugo', 'Lope', 'Godofredo'])} el Errante`, trait: 'agresivo' };
        prestige(x, 10);
        return a ? `Acepta, y le dais el mando de ${a.name}.` : 'Acepta y se une a vuestra guardia.';
      } },
      { id: 'rodear', label: 'Dar un rodeo', go: (x) => (stress(x, 5), prestige(x, -5), 'Se da un rodeo de dos días. Los soldados murmuran.') },
    ],
  },
  mercader: {
    scene: 'merchant',
    title: () => 'El buhonero',
    text: () => 'Un buhonero con un carro lleno de cachivaches jura tener «algo digno de un rey».',
    options: [
      { id: 'comprar', label: 'Comprarle lo que esconde (100 oro)', go: (x) => (gold(x, -100), Math.random() < 0.6 ? (item(x, ['joya', 'mapa', 'carta', 'reliquia'], 'Comprado a un buhonero'), 'Bajo una manta guarda algo de verdad valioso.') : 'Resulta ser una baratija pintada. El buhonero ya está lejos.') },
      { id: 'regatear', label: 'Regatear', go: (x) => (roll(x, 0.5, ['mercader']) ? (gold(x, -40), item(x, ['joya', 'mapa'], 'Regateado a un buhonero'), 'Lo consigue por menos de la mitad.') : 'El buhonero se ofende y se va con su carro.') },
      { id: 'seguir', label: 'Seguir camino', go: () => 'El buhonero se encoge de hombros.' },
    ],
  },
  ruinas: {
    scene: 'ruins',
    title: () => 'Ruinas antiguas',
    text: () => 'Entre la maleza asoman los muros de una ciudad que ya nadie recuerda.',
    options: [
      { id: 'explorar', label: 'Explorarlas con la escolta', go: (x) => (Math.random() < 0.4 ? (item(x, ['reliquia', 'arma', 'joya'], 'Hallado en unas ruinas'), 'En una cripta encuentran algo que brilla.') : Math.random() < 0.5 ? (wound(x, 'una pierna atrapada en un derrumbe'), 'Un techo se viene abajo.') : 'Solo hay huesos y polvo.') },
      { id: 'piedras', label: 'Llevarse sus piedras talladas', go: (x) => (gold(x, 40), 'Las piedras labradas se venden bien a los canteros.') },
      { id: 'seguir', label: 'No tentar a los muertos', go: (x) => (piety(x, 5), 'Mejor dejar a los antiguos en paz.') },
    ],
  },
  rio: {
    scene: 'river',
    title: () => 'El río crecido',
    text: () => 'El río baja crecido y el puente se lo llevó la última riada.',
    options: [
      { id: 'vadear', label: 'Vadearlo a caballo', go: (x) => (roll(x, 0.55, ['guerrero']) ? (prestige(x, 5), 'Cruzan con el agua al pecho de los caballos.') : (gold(x, -60), health(x, -10), 'La corriente arrastra un carro con oro y al rey casi con él.')) },
      { id: 'barquero', label: 'Pagar a un barquero', go: (x) => (gold(x, -20), 'El barquero cruza al séquito en cinco viajes.') },
      { id: 'esperar', label: 'Esperar a que baje', go: (x) => (stress(x, 10), 'Tres días de espera. El rey se impacienta.') },
    ],
  },
  aldea: {
    scene: 'village',
    title: () => 'Una aldea',
    text: () => 'Los aldeanos salen a ver pasar al rey. Un viejo pide justicia contra el señor del lugar.',
    options: [
      { id: 'justicia', label: 'Impartir justicia allí mismo', go: (x) => (happiness(x, x.c.capital, 3), prestige(x, 10), 'El señor abusador es multado y el pueblo vitorea al rey.') },
      { id: 'limosna', label: 'Repartir limosna', go: (x) => (gold(x, -30), piety(x, 10), happiness(x, x.c.capital, 2), 'Monedas para los pobres; bendiciones para el rey.') },
      { id: 'seguir', label: 'Pasar de largo', go: (x) => (prestige(x, -3), 'El rey no se detiene. El viejo escupe al suelo.') },
    ],
  },
  senal: {
    scene: 'omen',
    title: () => 'Una señal',
    text: () => 'Un ciervo blanco cruza el camino y se detiene a mirar al rey. Los soldados dicen que es un mensajero de los dioses.',
    options: [
      { id: 'seguir', label: 'Seguir al ciervo', go: (x) => (Math.random() < 0.5 ? (favorAll(x, 5), piety(x, 10), 'El ciervo lleva al séquito a un manantial sagrado.') : (stress(x, 10), 'El ciervo desaparece y se pierden un día en el bosque.')) },
      { id: 'cazar', label: 'Cazarlo', go: (x) => (favorAll(x, -8), prestige(x, 10), 'La cornamenta irá al salón del trono. Los sacerdotes callan, inquietos.') },
      { id: 'dejar', label: 'Dejarlo marchar', go: () => 'El ciervo inclina la cabeza y se pierde entre los árboles.' },
    ],
  },
};

const ARRIVAL: Record<JourneyKind, (target: number) => StageDef> = {
  peregrinacion: (t) => ({
    scene: 'temple',
    title: () => `Llegada a ${pname(t)}`,
    text: () => `Por fin, el santuario. Cientos de peregrinos esperan para ver la reliquia. Los sacerdotes reconocen al rey y abren paso.`,
    options: [
      { id: 'rezar', label: 'Rezar ante la reliquia', go: (x) => (piety(x, 60), favorAll(x, 12), stress(x, -20), roll(x, 0.3, ['piadoso']) ? (health(x, 20), 'Al tocar la reliquia, el rey siente que un peso le abandona. Dicen que ha sanado.') : 'Una paz profunda cae sobre el rey.') },
      { id: 'donar', label: 'Donar 100 de oro al santuario', go: (x) => (gold(x, -100), piety(x, 90), favorAll(x, 15), 'El nombre del rey se grabará en la piedra del santuario.') },
      { id: 'confesar', label: 'Confesar sus pecados en público', go: (x) => (stress(x, -35), piety(x, 40), prestige(x, -5), 'Los peregrinos lloran con el rey. Algunos nobles, en cambio, lo ven como debilidad.') },
    ],
  }),
  visita: (t) => {
    const host = worldState().provinces.get(t)?.countryId ?? null;
    return {
      scene: 'court',
      title: () => `En la corte de ${cname(host)}`,
      text: () => `El rey de ${cname(host)} os recibe en su salón, entre tapices y músicos. Todos esperan vuestro primer gesto.`,
      options: [
        { id: 'regalo', label: 'Ofrecer un regalo (100 oro)', go: (x) => (gold(x, -100), relation(x, host, 25), prestige(x, 5), 'El regalo es recibido con aplausos.') },
        { id: 'boda', label: 'Hablar de una boda entre casas', go: (x) => (relation(x, host, 15), addNews(`Rumores de boda entre ${x.c.name} y ${cname(host)}`, `${x.c.ruler!.title} ${x.c.ruler!.name} ha visitado la corte de ${cname(host)} y se habla de unir las dos casas.`, [x.c.id, ...(host != null ? [host] : [])]), 'Se brinda por una unión futura. Habrá que cerrarla en la diplomacia.') },
        { id: 'intriga', label: 'Sobornar a un criado para espiar', go: (x) => {
          if (host == null) return 'No hay nadie a quien espiar.';
          const o = worldState().countries.get(host)!;
          if (roll(x, 0.6, ['diplomatico'])) return `El criado os cuenta que ${o.name} guarda ${Math.floor(o.treasury)} de oro y que su rey ${pick(['duerme mal', 'teme a su heredero', 'prepara una guerra', 'está enfermo'])}.`;
          relation(x, host, -30);
          return 'El criado os delata. La visita termina con frialdad.';
        } },
      ],
    };
  },
  caceria: () => ({
    scene: 'hunt',
    title: () => 'La gran cacería',
    text: () => 'Los perros han levantado un ciervo enorme y, más allá, se oye a un jabalí.',
    options: [
      { id: 'ciervo', label: 'Cazar el gran ciervo', go: (x) => (roll(x, 0.6, ['guerrero']) ? (prestige(x, 20), stress(x, -20), 'Un tiro limpio. Su cornamenta presidirá el salón.') : (stress(x, -10), 'El ciervo escapa, pero la jornada ha sido buena.')) },
      { id: 'jabali', label: 'Ir a por el jabalí', go: (x) => (roll(x, 0.45, ['guerrero']) ? (prestige(x, 35), stress(x, -15), 'El rey lo remata con la lanza. Los nobles lo cuentan durante semanas.') : (wound(x, 'una cornada en el muslo'), 'El jabalí embiste. El rey vuelve en parihuelas.')) },
      { id: 'nobles', label: 'Dejar que cacen los nobles', go: (x) => (stress(x, -25), prestige(x, 5), 'El rey bebe vino bajo un roble mientras los nobles compiten por complacerle.') },
    ],
  }),
  torneo: () => ({
    scene: 'tournament',
    title: () => 'El torneo',
    text: () => 'Pabellones, estandartes y heraldos. Los mejores caballeros del orbe esperan su turno en la liza.',
    options: [
      { id: 'justar', label: 'Justar el rey en persona', go: (x) => (roll(x, 0.45, ['guerrero']) ? (prestige(x, 50), gold(x, 100), 'El rey gana el torneo. Las damas le lanzan flores.') : (wound(x, 'un hombro dislocado'), prestige(x, 5), 'Cae al tercer lance, aunque con honor.')) },
      { id: 'campeon', label: 'Patrocinar a un campeón (80 oro)', go: (x) => (gold(x, -80), roll(x, 0.5) ? (prestige(x, 25), 'Vuestro campeón gana la final con vuestros colores.') : (prestige(x, 5), 'Vuestro campeón cae en semifinales.')) },
      { id: 'apostar', label: 'Apostar fuerte', go: (x) => (Math.random() < 0.5 ? (gold(x, 150), 'Habéis apostado por el ganador.') : (gold(x, -150), 'Habéis apostado por el perdedor.')) },
    ],
  }),
  incognito: (t) => ({
    scene: 'tavern',
    title: () => `De incógnito en ${pname(t)}`,
    text: () => 'Con ropas de peregrino nadie reconoce al rey. En la taberna se habla de él sin rodeos.',
    options: [
      { id: 'escuchar', label: 'Escuchar lo que dice el pueblo', go: (x) => (happiness(x, x.c.capital, 4), stress(x, 5), `Dicen que el rey ${pick(['es justo pero frío', 'gasta demasiado en guerras', 'no conoce a su pueblo', 'es el mejor en cien años'])}. Tomará nota.`) },
      { id: 'ayudar', label: 'Ayudar a una familia pobre', go: (x) => (gold(x, -30), piety(x, 25), 'Al día siguiente, la familia descubre quién era el peregrino. La historia corre por todo el reino.') },
      { id: 'pelea', label: 'Meterse en una pelea de taberna', go: (x) => (roll(x, 0.5, ['guerrero']) ? (prestige(x, 15), stress(x, -20), 'El rey tumba a dos matones y paga una ronda.') : (wound(x, 'un ojo morado y la nariz rota'), 'Le dan una paliza antes de que llegue la escolta.')) },
    ],
  }),
  reliquia: (t) => ({
    scene: 'crypt',
    title: () => `La cripta de ${pname(t)}`,
    text: () => 'El mapa llevaba aquí: una escalera que baja a la oscuridad y, al fondo, un brillo.',
    options: [
      { id: 'bajar', label: 'Bajar el rey en persona', go: (x) => (roll(x, 0.55, ['guerrero', 'erudito']) ? (item(x, ['reliquia', 'arma'], 'Hallado en una cripta'), prestige(x, 30), 'Entre telarañas, la reliquia. Es real.') : (wound(x, 'quemaduras de una trampa'), 'Una trampa antigua salta. El rey sale a rastras, con las manos vacías.')) },
      { id: 'guias', label: 'Pagar a guías locales (100 oro)', go: (x) => (gold(x, -100), Math.random() < 0.7 ? (item(x, ['reliquia', 'joya'], 'Hallado con guías'), 'Los guías conocen el camino: vuelven con el tesoro.') : 'Los guías vuelven con las manos vacías… o eso dicen.') },
      { id: 'renunciar', label: 'Renunciar: no profanar a los muertos', go: (x) => (piety(x, 20), favorAll(x, 5), 'El rey ordena sellar la cripta. Los dioses lo ven.') },
    ],
  }),
};

// --- viajes ---

function journeyOf(c: Country): Journey | null {
  return c.ruler?.journey ?? null;
}

function makeStage(def: StageDef, x: Ctx): JourneyStage {
  return { scene: def.scene, title: def.title(x), text: def.text(x), options: def.options.map((o) => ({ id: o.id, label: o.label })) };
}

/** Las etapas se guardan por su clave para poder resolverlas después. */
function stageKey(j: Journey, i: number): string {
  return (j as Journey & { keys?: string[] }).keys?.[i] ?? '';
}

export function startJourney(userId: string, kind: unknown, target: unknown): Journey {
  const c = own(userId);
  const st = worldState();
  const s = cs();
  if (typeof kind !== 'string' || !(kind in JOURNEYS)) throw new WorldError('Elige un viaje.');
  const k = kind as JourneyKind;
  const def = JOURNEYS[k];
  const r = c.ruler!;
  if (r.journey && !r.journey.done) throw new WorldError('El rey ya está de viaje.');
  if (s.journeyYear[c.id] === st.data.turn!.year) throw new WorldError('El rey ya ha viajado este año.');
  if (r.king?.captiveOf != null) throw new WorldError('El rey está preso.');
  if (c.capital === null) throw new WorldError('Necesitas una capital.');
  if (c.treasury < def.cost) throw new WorldError(`El viaje cuesta ${def.cost} de oro.`);
  const p = typeof target === 'number' ? st.provinces.get(target) : undefined;
  if (!p) throw new WorldError('Elige el destino.');
  if (def.target === 'own' && p.countryId !== c.id) throw new WorldError('La cacería es en tus tierras.');
  if (def.target === 'court') {
    const host = p.countryId !== null ? st.countries.get(p.countryId) : undefined;
    if (!host || host.id === c.id || host.capital !== p.id) throw new WorldError('Elige la capital de otro reino.');
  }
  if (def.target === 'holy') {
    const sites = ((st.data as unknown as { divine?: { holySites: Record<string, { province: number }[]> } }).divine?.holySites?.[c.religion] ?? []).map((h) => h.province);
    if (!sites.includes(p.id)) throw new WorldError('Elige un lugar santo de tu fe.');
  }
  c.treasury -= def.cost;
  const path = findPath(provinceGraphNow(), c.capital, p.id) ?? [];
  const total = Math.max(3, Math.min(5, 2 + Math.ceil(path.length / 4)));
  const j: Journey & { keys?: string[]; path?: number[] } = { kind: k, from: c.capital, target: p.id, year: st.data.turn!.year, total, stages: [], done: false, keys: [], path };
  r.journey = j;
  s.journeyYear[c.id] = st.data.turn!.year;
  nextStage(c);
  addNews(`${r.title} ${r.name} parte de viaje`, `${def.icon} ${def.name}: el séquito real sale de ${pname(c.capital)} rumbo a ${p.name}.`, [c.id]);
  st.save();
  return j;
}

function nextStage(c: Country) {
  const j = c.ruler!.journey as Journey & { keys?: string[]; path?: number[] };
  const x: Ctx = { c, j, fx: [] };
  const i = j.stages.length;
  if (i >= j.total - 1) {
    j.keys!.push('arrival');
    j.stages.push(makeStage(ARRIVAL[j.kind](j.target), x));
  } else {
    // Más bandidos en tierra ajena; más señales en las peregrinaciones.
    const pool = Object.keys(ROAD).filter((k) => !j.keys!.includes(k));
    const weights = pool.map((k) => (k === 'bandidos' ? 2 : k === 'senal' && j.kind === 'peregrinacion' ? 3 : k === 'ermitano' && j.kind === 'peregrinacion' ? 2 : 1));
    let t = Math.random() * weights.reduce((a, b) => a + b, 0);
    let key = pool[0];
    for (let n = 0; n < pool.length; n++) {
      t -= weights[n];
      if (t <= 0) {
        key = pool[n];
        break;
      }
    }
    j.keys!.push(key);
    j.stages.push(makeStage(ROAD[key], x));
  }
  // El rey avanza por el mapa.
  const path = j.path ?? [];
  if (c.ruler!.king) c.ruler!.king.location = path.length ? path[Math.min(path.length - 1, Math.floor(((i + 1) / j.total) * path.length))] : j.target;
}

export function chooseJourney(userId: string, option: unknown): { stage: JourneyStage; next: JourneyStage | null; done: boolean } {
  const c = own(userId);
  const j = journeyOf(c) as (Journey & { keys?: string[] }) | null;
  if (!j || j.done) throw new WorldError('El rey no está de viaje.');
  const i = j.stages.length - 1;
  const stage = j.stages[i];
  const key = stageKey(j, i);
  const def = key === 'arrival' ? ARRIVAL[j.kind](j.target) : ROAD[key];
  const o = def?.options.find((x) => x.id === option);
  if (!o) throw new WorldError('Esa opción no existe.');
  const x: Ctx = { c, j, fx: [] };
  stage.chosen = o.id;
  stage.outcome = o.go(x);
  stage.effects = x.fx;
  let next: JourneyStage | null = null;
  if (key === 'arrival') {
    j.done = true;
    if (c.ruler!.king && c.capital !== null) c.ruler!.king.location = c.capital;
    addNews(`${c.ruler!.title} ${c.ruler!.name} vuelve de su viaje`, `${JOURNEYS[j.kind].icon} ${JOURNEYS[j.kind].name} a ${pname(j.target)}: ${stage.outcome}`, [c.id]);
  } else {
    nextStage(c);
    next = j.stages[j.stages.length - 1];
  }
  worldState().save();
  return { stage, next, done: j.done };
}

// --- acciones de la corte ---

const SUITOR_NAMES = ['Isabel', 'Blanca', 'Leonor', 'Constanza', 'Margarita', 'Beatriz', 'Urraca', 'Catalina', 'Alfonso', 'Enrique', 'Fadrique', 'Rodrigo', 'Tristán', 'Gastón', 'Felipe', 'Matilde'];
const SUITOR_ORIGIN = ['de una casa ducal del norte', 'hija de un rico banquero', 'de sangre imperial venida a menos', 'sobrina de un sumo sacerdote', 'de una familia de guerreros', 'de una casa de mercaderes del puerto', 'princesa de un reino lejano', 'viuda de un conde'];
const SUITOR_QUALITY = ['bella y astuta', 'piadosa y callada', 'culta y ambiciosa', 'valiente y testaruda', 'alegre y derrochadora', 'fría pero fiel', 'enfermiza pero sabia'];

export function suitors(userId: string): Suitor[] {
  const c = own(userId);
  const y = worldState().data.turn!.year;
  let a = (c.id * 7919 + y * 104729) >>> 0;
  const r = () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296;
  };
  return [0, 1, 2].map(() => ({ name: SUITOR_NAMES[Math.floor(r() * SUITOR_NAMES.length)], age: 16 + Math.floor(r() * 20), origin: SUITOR_ORIGIN[Math.floor(r() * SUITOR_ORIGIN.length)], quality: SUITOR_QUALITY[Math.floor(r() * SUITOR_QUALITY.length)], dowry: 50 + Math.floor(r() * 6) * 50 }));
}

export function usedActions(c: Country): CourtActionKind[] {
  return cs().used[c.id] ?? [];
}
export function journeyUsed(c: Country): boolean {
  return cs().journeyYear[c.id] === worldState().data.turn!.year;
}

export function courtAction(userId: string, p: { kind?: unknown; guests?: unknown; heir?: unknown; focus?: unknown; suitor?: unknown; forHeir?: unknown }): { title: string; scene: string; text: string; effects: string[] } {
  const c = own(userId);
  const s = cs();
  if (typeof p.kind !== 'string' || !(p.kind in COURT_ACTIONS)) throw new WorldError('Elige una acción.');
  const kind = p.kind as CourtActionKind;
  if (['rezar', 'ofrenda', 'sacrificio'].includes(kind)) throw new WorldError('Eso se hace en el templo (pestaña Dioses).');
  if ((s.used[c.id] ?? []).includes(kind)) throw new WorldError('Eso ya lo ha hecho el rey este año.');
  const cost = COURT_ACTIONS[kind].gold;
  if (c.treasury < cost) throw new WorldError(`Cuesta ${cost} de oro.`);
  const r = c.ruler!;
  const x: Ctx = { c, j: null, fx: [] };
  let text = '';
  let scene: string = kind;
  if (cost) gold(x, -cost);
  if (kind === 'festin') {
    const guests = (Array.isArray(p.guests) ? p.guests : []).filter((g): g is number => typeof g === 'number' && g !== c.id && worldState().countries.has(g)).slice(0, 3);
    for (const g of guests) relation(x, g, 10);
    prestige(x, 15);
    stress(x, -20);
    const roll2 = Math.random();
    const extra = roll2 < 0.15 ? (stress(x, 15), ' A los postres, un copero cae fulminado tras probar el vino del rey: alguien quería envenenarle.') : roll2 < 0.35 ? (prestige(x, -8), ' Un conde borracho se burla del rey delante de todos.') : roll2 < 0.6 ? (guests[0] != null ? (relation(x, guests[0], 8), ` El brindis de ${cname(guests[0])} por la amistad entre los reinos se recordará.`) : ' Los juglares improvisan una canción sobre las hazañas del rey.') : '';
    text = `Mesas largas, cisnes asados, músicos y malabaristas.${guests.length ? ` Asisten embajadores de ${guests.map(cname).join(', ')}.` : ''}${extra}`;
    addNews(`Gran festín en la corte de ${c.name}`, text, [c.id, ...guests]);
  } else if (kind === 'duelo') {
    const foe = `${pick(['el conde', 'el barón', 'sir', 'el caballero negro', 'el señor'])} ${pick(['Gonzalo de Haro', 'Bertrand du Lac', 'Ulrich von Stein', 'Ramiro el Rojo', 'Hugo de Montfort', 'Tancredo'])}`;
    const powerK = 0.5 + (has(c, 'guerrero') ? 0.2 : 0) - Math.max(0, r.age - 40) / 100 - (r.wounds?.length ?? 0) * 0.05;
    const roll3 = Math.random();
    if (roll3 < powerK) {
      prestige(x, 30);
      stress(x, -10);
      text = `El rey se bate con ${foe} ante toda la corte. Al tercer asalto, la espada del rival vuela por los aires. ¡Victoria!`;
    } else if (roll3 < powerK + 0.25) {
      prestige(x, 10);
      wound(x, 'un corte en la mejilla');
      text = `Un duelo igualado con ${foe}: los dos quedan heridos y se dan la mano. La cicatriz quedará.`;
    } else {
      prestige(x, -15);
      wound(x, 'una estocada en el costado');
      text = `${foe.charAt(0).toUpperCase() + foe.slice(1)} es demasiado rápido. El rey cae herido y los médicos corren.`;
    }
  } else if (kind === 'educar') {
    const heir = typeof p.heir === 'number' ? r.heirs[p.heir] : undefined;
    const f = p.focus as EducationFocus;
    if (!heir) throw new WorldError('Elige un heredero.');
    if (!(f in EDUCATION_FOCUS)) throw new WorldError('Elige qué estudiará.');
    const e = EDUCATION_FOCUS[f];
    (heir as typeof heir & { education?: string }).education = f;
    if (!heir.traits?.includes(e.trait)) heir.traits = [...(heir.traits ?? []), e.trait].slice(-3);
    stress(x, -5);
    scene = 'study';
    text = `${heir.name} estudiará ${e.name.toLowerCase()} con ${e.tutor}. Cuando reine, se notará.`;
    x.fx.push(`${heir.name}: rasgo ${e.trait}`);
  } else if (kind === 'consorte') {
    const list = suitors(userId);
    const sui = typeof p.suitor === 'number' ? list[p.suitor] : undefined;
    if (!sui) throw new WorldError('Elige un candidato.');
    const heirIdx = typeof p.forHeir === 'number' ? p.forHeir : null;
    if (heirIdx === null) {
      if (r.consort) throw new WorldError('El rey ya tiene consorte.');
      r.consort = { name: sui.name, age: sui.age };
      text = `${r.title} ${r.name} se casa con ${sui.name}, ${sui.origin}, ${sui.quality}. Las campanas repican en todo el reino.`;
      happiness(x, c.capital, 5);
    } else {
      const h = r.heirs[heirIdx];
      if (!h) throw new WorldError('Ese heredero no existe.');
      if (h.age < 14) throw new WorldError(`${h.name} tiene ${h.age} años: aún es pronto para casarle (desde los 14).`);
      if ((h as typeof h & { spouse?: string }).spouse) throw new WorldError('Ese heredero ya está casado.');
      (h as typeof h & { spouse?: string }).spouse = sui.name;
      text = `${h.name} se casa con ${sui.name}, ${sui.origin}, ${sui.quality}.`;
    }
    gold(x, sui.dowry);
    prestige(x, 10);
    scene = 'wedding';
    addNews(`Boda en la casa real de ${c.name}`, text, [c.id]);
  }
  s.used[c.id] = [...(s.used[c.id] ?? []), kind];
  worldState().save();
  return { title: `${COURT_ACTIONS[kind].icon} ${COURT_ACTIONS[kind].name}`, scene, text, effects: x.fx };
}

void pantheonOf;
void addGodFavor;
