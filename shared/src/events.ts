// Eventos anuales (uno por reino y, a veces, uno global), sus decisiones,
// las leyes de cada reino y las votaciones de todos los reyes.

/** Lo que hace una opción. Todo se aplica al reino que decide (en los globales, a todos). */
export interface Effect {
  gold?: number;
  /** Contento en todas sus provincias (puntos). */
  happiness?: number;
  /** Contento solo en la provincia del evento. */
  provinceHappiness?: number;
  /** Población de la provincia del evento (fracción: 0.05 = +5 %). */
  provincePopulation?: number;
  /** Población de todo el reino (fracción). */
  population?: number;
  /** Moral de todos sus ejércitos. */
  morale?: number;
  /** Desarrollo de la provincia del evento. */
  development?: number;
  /** Murallas de la provincia del evento (+1 nivel). */
  walls?: number;
}

export interface EventOption {
  id: string;
  label: string;
  effect: Effect;
}

export interface EventDef {
  id: string;
  scope: 'country' | 'global' | 'vote';
  title: string;
  /** Texto con {reino}, {rey} y {provincia}. */
  text: string;
  options: EventOption[];
  /** Solo si el reino tiene al menos este oro (para que la opción cara tenga sentido). */
  minGold?: number;
  /** No sale al azar: lo crea el juego (crisis de sucesión). */
  special?: boolean;
}

export const EVENTS: EventDef[] = [
  // --- de un reino ---
  { id: 'sucesion', scope: 'country', special: true, title: 'El trono vacante de {reino}', text: 'El rey ha muerto y el trono está en disputa. La regencia aguanta, pero el reino debe elegir: o se corona a uno de los aspirantes, o decide el consejo.', options: [
    { id: 'primero', label: 'Coronar al primer aspirante', effect: { happiness: 2 } },
    { id: 'segundo', label: 'Coronar al segundo aspirante', effect: { happiness: -2, morale: 5 } },
    { id: 'consejo', label: 'Que decida el consejo', effect: { happiness: -1, gold: -50 } },
  ] },
  { id: 'cosecha', scope: 'country', title: 'Cosecha abundante', text: 'Los graneros de {provincia} rebosan este año. Los campesinos esperan que {rey} lo celebre con ellos.', options: [
    { id: 'fiesta', label: 'Organizar fiestas de la cosecha (−60 oro)', effect: { gold: -60, happiness: 6 } },
    { id: 'vender', label: 'Vender el excedente en los mercados', effect: { gold: 150 } },
    { id: 'guardar', label: 'Guardarlo para los años malos', effect: { provincePopulation: 0.04 } },
  ] },
  { id: 'peste', scope: 'country', title: 'Brote de peste en {provincia}', text: 'Los médicos hablan de fiebres y bubas. Los vecinos piden a {rey} que haga algo.', options: [
    { id: 'cuarentena', label: 'Cerrar la provincia en cuarentena (−80 oro)', effect: { gold: -80, provincePopulation: -0.02, provinceHappiness: -5 } },
    { id: 'medicos', label: 'Pagar médicos y boticarios (−200 oro)', effect: { gold: -200, provincePopulation: -0.01 } },
    { id: 'rezar', label: 'Encomendarse a Dios', effect: { provincePopulation: -0.08, provinceHappiness: -10 } },
  ] },
  { id: 'bandidos', scope: 'country', title: 'Bandidos en los caminos', text: 'Una partida de salteadores asalta a los mercaderes cerca de {provincia}.', options: [
    { id: 'tropas', label: 'Mandar a la tropa a por ellos', effect: { morale: 5, provinceHappiness: 5 } },
    { id: 'perdon', label: 'Ofrecerles el perdón si se alistan', effect: { morale: -5, provinceHappiness: 2 } },
    { id: 'ignorar', label: 'No es asunto de la corona', effect: { provinceHappiness: -8, gold: -40 } },
  ] },
  { id: 'mercaderes', scope: 'country', title: 'Mercaderes extranjeros', text: 'Una compañía de mercaderes quiere instalarse en {provincia} a cambio de privilegios.', options: [
    { id: 'aceptar', label: 'Concederles privilegios', effect: { gold: 120, provinceHappiness: -4 } },
    { id: 'impuesto', label: 'Aceptar, pero con un fuerte arancel', effect: { gold: 60 } },
    { id: 'rechazar', label: 'Proteger a los gremios locales', effect: { provinceHappiness: 6 } },
  ] },
  { id: 'catedral', scope: 'country', title: 'Una catedral para {provincia}', text: 'El obispo propone levantar una catedral que sería la envidia de los reinos vecinos.', minGold: 300, options: [
    { id: 'construir', label: 'Financiarla (−300 oro)', effect: { gold: -300, happiness: 5, development: 1 } },
    { id: 'modesta', label: 'Un templo más modesto (−80 oro)', effect: { gold: -80, provinceHappiness: 4 } },
    { id: 'no', label: 'No hay dinero para templos', effect: { provinceHappiness: -4 } },
  ] },
  { id: 'motin', scope: 'country', title: 'Motín en el ejército', text: 'Los soldados se quejan de la paga y la comida. Un sargento habla en nombre de todos.', options: [
    { id: 'pagar', label: 'Pagar un extra a la tropa (−120 oro)', effect: { gold: -120, morale: 15 } },
    { id: 'castigar', label: 'Ahorcar a los cabecillas', effect: { morale: -10, happiness: -2 } },
    { id: 'promesas', label: 'Prometer mejoras', effect: { morale: -5 } },
  ] },
  { id: 'inventor', scope: 'country', title: 'Un inventor en la corte', text: 'Un ingenioso artesano asegura haber creado una máquina que multiplicará el trabajo de los telares de {provincia}.', options: [
    { id: 'apoyar', label: 'Financiar su taller (−150 oro)', effect: { gold: -150, development: 1 } },
    { id: 'gremios', label: 'Los gremios se oponen: echarlo', effect: { provinceHappiness: 3 } },
  ] },
  { id: 'sequia', scope: 'country', title: 'Sequía', text: 'No llueve desde hace meses en {provincia}. Los ríos bajan secos.', options: [
    { id: 'grano', label: 'Repartir grano de los almacenes reales (−100 oro)', effect: { gold: -100, provinceHappiness: 4 } },
    { id: 'canales', label: 'Ordenar cavar canales (−180 oro)', effect: { gold: -180, development: 1, provinceHappiness: 2 } },
    { id: 'nada', label: 'Que se las arreglen', effect: { provincePopulation: -0.05, provinceHappiness: -10 } },
  ] },
  { id: 'nobles', scope: 'country', title: 'Los nobles conspiran', text: 'Varios nobles se reúnen a escondidas. Se dice que no les gusta cómo gobierna {rey}.', options: [
    { id: 'regalos', label: 'Comprar su lealtad (−150 oro)', effect: { gold: -150, happiness: 2 } },
    { id: 'arrestar', label: 'Arrestarlos y confiscar sus bienes', effect: { gold: 200, happiness: -6 } },
    { id: 'dialogo', label: 'Convocarlos a cortes', effect: { happiness: 1 } },
  ] },
  { id: 'murallas', scope: 'country', title: 'Murallas viejas', text: 'Las murallas de {provincia} se caen a pedazos. El alcaide pide fondos.', minGold: 200, options: [
    { id: 'reforzar', label: 'Reforzarlas (−200 oro)', effect: { gold: -200, walls: 1 } },
    { id: 'parchear', label: 'Un parche barato (−50 oro)', effect: { gold: -50 } },
  ] },
  { id: 'feria', scope: 'country', title: 'Gran feria en {provincia}', text: 'Comerciantes de todos los reinos llegan a la feria anual de {provincia}.', options: [
    { id: 'tasas', label: 'Cobrar tasas a los feriantes', effect: { gold: 100, provinceHappiness: -2 } },
    { id: 'libre', label: 'Feria franca, sin impuestos', effect: { provinceHappiness: 6, development: 1 } },
  ] },
  { id: 'misioneros', scope: 'country', title: 'Misioneros de otra fe', text: 'Predicadores de una fe extranjera llegan a {provincia} y ganan adeptos en los mercados. Los sacerdotes del reino piden a {rey} que actúe.', options: [
    { id: 'tolerar', label: 'Tolerarlos: que cada cual crea en lo suyo', effect: { provinceHappiness: 3, development: 1 } },
    { id: 'expulsar', label: 'Expulsarlos del reino', effect: { provinceHappiness: -2 } },
    { id: 'debate', label: 'Un gran debate público (−60 oro)', effect: { gold: -60, provinceHappiness: 2 } },
  ] },
  { id: 'hereje', scope: 'country', title: 'Un predicador incendiario', text: 'Un predicador recorre {provincia} y llena las plazas. Sus sermones atacan a la corona.', options: [
    { id: 'tolerar', label: 'Dejarle hablar', effect: { provinceHappiness: -3 } },
    { id: 'expulsar', label: 'Expulsarlo del reino', effect: { provinceHappiness: 2, happiness: -1 } },
    { id: 'comprar', label: 'Ofrecerle un obispado (−100 oro)', effect: { gold: -100, provinceHappiness: 5 } },
  ] },
  // --- globales (afectan a todos, sin elección) ---
  { id: 'invierno', scope: 'global', title: 'El Gran Invierno', text: 'Un invierno terrible congela los ríos de todos los reinos. Mueren el ganado y los viejos.', options: [
    { id: 'ok', label: 'Resistir', effect: { population: -0.03, happiness: -3 } },
  ] },
  { id: 'cometa', scope: 'global', title: 'Un cometa en el cielo', text: 'Un cometa cruza el cielo durante semanas. Los astrólogos de todas las cortes discuten qué presagia.', options: [
    { id: 'ok', label: 'Mirar al cielo', effect: { happiness: -2, morale: 5 } },
  ] },
  { id: 'plata', scope: 'global', title: 'Llega la plata de ultramar', text: 'Una flota cargada de plata inunda los mercados. Los precios suben y los mercaderes se frotan las manos.', options: [
    { id: 'ok', label: 'Aprovechar', effect: { gold: 120, happiness: -1 } },
  ] },
  { id: 'paz_dios', scope: 'global', title: 'Año santo', text: 'Los sumos sacerdotes de todas las fes proclaman un año santo. Peregrinos de todos los reinos recorren los caminos.', options: [
    { id: 'ok', label: 'Celebrar', effect: { happiness: 4 } },
  ] },
  // --- votaciones (todos los reyes votan; gana la mayoría y se aplica a todos) ---
  { id: 'concilio', scope: 'vote', title: 'Concilio de los reinos', text: 'Los reyes se reúnen para decidir si se prohíbe el saqueo de ciudades en las guerras.', options: [
    { id: 'si', label: 'Prohibir el saqueo', effect: { happiness: 3, morale: -5 } },
    { id: 'no', label: 'Que cada rey haga la guerra a su manera', effect: { morale: 5 } },
  ] },
  { id: 'moneda', scope: 'vote', title: 'Una moneda común', text: 'Los mercaderes piden a los reyes una moneda común que facilite el comercio entre reinos.', options: [
    { id: 'si', label: 'Acuñarla', effect: { gold: 100, happiness: -2 } },
    { id: 'no', label: 'Cada reino con su moneda', effect: { happiness: 1 } },
  ] },
  { id: 'cruzada', scope: 'vote', title: 'Llamada a la cruzada', text: 'Un legado pide a todos los reyes hombres y oro para una cruzada lejana.', options: [
    { id: 'si', label: 'Enviar ayuda (−100 oro)', effect: { gold: -100, happiness: 4, morale: 5 } },
    { id: 'no', label: 'Negarse', effect: { happiness: -2 } },
  ] },
];

export interface GameEvent {
  /** Id único de esta aparición del evento. */
  uid: number;
  def: string;
  year: number;
  /** Reino al que le toca (null en los globales y votaciones). */
  countryId: number | null;
  province: number | null;
  /** Elección del reino (eventos de reino). */
  choice: string | null;
  /** Votos por reino (votaciones). */
  votes: Record<string, string>;
  /** El gran asunto del año para ese reino: efectos más fuertes. */
  major?: boolean;
  /** Etiquetas propias de las opciones (crisis de sucesión: nombres de los candidatos). */
  labels?: Record<string, string>;
  /** Texto que se añade al del suceso. */
  note?: string;
  /** Quién eligió (id de Discord), cuándo y desde dónde. */
  chosenBy?: string;
  chosenAt?: number;
  via?: 'web' | 'discord';
}

/** Registro de sucesos (Mesa del Máster): cada suceso ya resuelto. */
export interface EventLogEntry {
  uid: number;
  year: number;
  def: string;
  scope: EventDef['scope'];
  title: string;
  country: number | null;
  countryName: string;
  province: number | null;
  provinceName: string;
  major: boolean;
  options: { id: string; label: string; effect: Effect }[];
  /** Opción aplicada (o la ganadora en votaciones). */
  choice: string;
  /** true si nadie eligió y la corte aplicó la primera. */
  auto: boolean;
  chosenBy?: string;
  chosenAt?: number;
  via?: 'web' | 'discord';
  /** Efecto aplicado de verdad (con el x1,5 del gran asunto). */
  applied: Effect;
  votes?: Record<string, string>;
  /** Sacado de la Gaceta (años de antes del registro): sin provincia ni hora. */
  reconstructed?: boolean;
}

/** Escena del mapa que deja cada decisión de un suceso (def.opción o def). */
export const EVENT_SCENES: Record<string, import('./marks').SceneId | null> = {
  'cosecha.fiesta': 'fiesta',
  'cosecha.vender': 'mercado',
  'cosecha.guardar': null,
  peste: 'peste',
  'bandidos.tropas': 'leva',
  'mercaderes.aceptar': 'mercado',
  'mercaderes.impuesto': 'mercado',
  'catedral.construir': 'monumento',
  'catedral.modesta': 'obras',
  'catedral.no': null,
  'motin.castigar': 'desfile',
  'inventor.apoyar': 'obras',
  sequia: 'hambruna',
  'sequia.canales': 'obras',
  'nobles.arrestar': 'desfile',
  'nobles.dialogo': 'banquete',
  'nobles.regalos': 'banquete',
  'murallas.reforzar': 'obras',
  feria: 'feria',
  'misioneros.expulsar': 'emigracion',
  'misioneros.debate': 'procesion',
};

export function eventScene(def: string, option: string): import('./marks').SceneId | null {
  const k = `${def}.${option}`;
  if (k in EVENT_SCENES) return EVENT_SCENES[k];
  return EVENT_SCENES[def] ?? null;
}

// --- Leyes / edictos de cada reino ---

export const LAWS = {
  tax: {
    name: 'Impuestos',
    options: [
      { id: 'bajos', name: 'Bajos', desc: '−25 % de oro, +6 contento', gold: 0.75, happiness: 6, recruit: 1 },
      { id: 'normales', name: 'Normales', desc: 'Sin efecto', gold: 1, happiness: 0, recruit: 1 },
      { id: 'altos', name: 'Altos', desc: '+30 % de oro, −8 contento', gold: 1.3, happiness: -8, recruit: 1 },
    ],
  },
  levy: {
    name: 'Reclutamiento',
    options: [
      { id: 'voluntarios', name: 'Voluntarios', desc: 'Sin efecto', gold: 1, happiness: 0, recruit: 1 },
      { id: 'leva', name: 'Leva forzosa', desc: '+60 % de reclutas, −6 contento', gold: 1, happiness: -6, recruit: 1.6 },
    ],
  },
  faith: {
    name: 'Religión',
    options: [
      { id: 'estricta', name: 'Ortodoxia estricta', desc: 'Más castigo a quien no comparte tu fe (−10 extra), +3 contento a los fieles', gold: 1, happiness: 0, recruit: 1 },
      { id: 'tolerancia', name: 'Tolerancia', desc: 'El castigo por otra religión o cultura se reduce a la mitad', gold: 1, happiness: 0, recruit: 1 },
    ],
  },
} as const;
export type LawId = keyof typeof LAWS;
export type Laws = { tax: 'bajos' | 'normales' | 'altos'; levy: 'voluntarios' | 'leva'; faith: 'estricta' | 'tolerancia' };
export const DEFAULT_LAWS: Laws = { tax: 'normales', levy: 'voluntarios', faith: 'tolerancia' };

export function lawOption<K extends LawId>(laws: Laws | undefined, k: K) {
  const v = (laws ?? DEFAULT_LAWS)[k];
  return (LAWS[k].options as readonly { id: string; gold: number; happiness: number; recruit: number }[]).find((o) => o.id === v)!;
}

/** Texto corto de un efecto, para los botones. */
export function describeEffect(e: Effect): string {
  const parts: string[] = [];
  const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);
  if (e.gold) parts.push(`${sign(e.gold)} oro`);
  if (e.happiness) parts.push(`${sign(e.happiness)} contento en el reino`);
  if (e.provinceHappiness) parts.push(`${sign(e.provinceHappiness)} contento en la provincia`);
  if (e.provincePopulation) parts.push(`${sign(Math.round(e.provincePopulation * 100))} % población en la provincia`);
  if (e.population) parts.push(`${sign(Math.round(e.population * 100))} % población`);
  if (e.morale) parts.push(`${sign(e.morale)} moral`);
  if (e.development) parts.push(`${sign(e.development)} desarrollo`);
  if (e.walls) parts.push(`${sign(e.walls)} murallas`);
  return parts.join(', ') || 'Sin efecto';
}

/** Cuánto gusta a la fe del reino cada decisión (def.opción). */
export const EVENT_FAVOR: Record<string, number> = {
  'catedral.construir': 8,
  'catedral.modesta': 4,
  'catedral.no': -3,
  'hereje.comprar': 4,
  'hereje.expulsar': 2,
  'hereje.tolerar': -3,
  'peste.rezar': 3,
  'cruzada.si': 8,
  'cruzada.no': -4,
  'nobles.arrestar': -1,
  'misioneros.tolerar': -4,
  'misioneros.expulsar': 4,
  'misioneros.debate': 2,
};

/** Registro de actividad (Mesa): qué tipo de cosa hizo un reino. */
export type ActivityKind = 'accion' | 'suceso' | 'ordenes' | 'diplomacia' | 'fe' | 'reino' | 'espias' | 'mesa' | 'turno' | 'resultado';

export const ACTIVITY_KINDS: { id: ActivityKind; icon: string; name: string }[] = [
  { id: 'accion', icon: '✍', name: 'Acción del año' },
  { id: 'suceso', icon: '⚖', name: 'Sucesos' },
  { id: 'ordenes', icon: '⚔', name: 'Órdenes de ejércitos' },
  { id: 'diplomacia', icon: '✉', name: 'Diplomacia' },
  { id: 'fe', icon: '🕯', name: 'Fe' },
  { id: 'reino', icon: '👑', name: 'Cambios del reino' },
  { id: 'espias', icon: '🕵', name: 'Espías' },
  { id: 'mesa', icon: '⚖', name: 'La Mesa' },
  { id: 'turno', icon: '⏳', name: 'Listo / turno' },
  { id: 'resultado', icon: '📜', name: 'Resultados al cerrar el año' },
];

export interface ActivityEntry {
  id: number;
  at: number;
  year: number;
  country: number | null;
  countryName?: string;
  who: string | null;
  kind: ActivityKind;
  text: string;
  /** web, discord, año (al cerrar el año) o copia (reconstruido de copias de seguridad). */
  source: string;
  /** Texto completo (las cartas privadas), solo para el admin. */
  detail?: string;
}
