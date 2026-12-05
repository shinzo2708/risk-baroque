// Poderes que no son jugadores (las autoridades de cada fe y la amenaza
// exterior), coaliciones, llamadas a las armas, reputación, motivos y logros.

// --- Las fes: una autoridad religiosa por cada religión del mundo ---

/** Favor de su fe con un reino: de −100 a 100. */
export const FAVOR_BLESS = 50;
export const FAVOR_EXCOMMUNICATE = -50;
/** Por encima de esto se levanta el anatema. */
export const FAVOR_LIFT = -20;

export interface ChurchDemand {
  id: number;
  country: number;
  kind: 'diezmo' | 'guerraSanta';
  gold: number;
  year: number;
  /** Guerra santa: contra qué fe (religión) o contra la amenaza. */
  against?: string;
}

/** La autoridad de una fe: su institución, su líder, su título y su sede sagrada. */
export interface FaithAuthority {
  /** Id de la religión (RELIGIONS). */
  religion: string;
  /** Nombre de la institución ("el Círculo de los Robles"). */
  faith: string;
  /** Título del líder ("Archidruida", "Gran Patriarca"…). */
  title: string;
  leader: string;
  /** Provincia de la sede sagrada. */
  seat: number | null;
  seatName: string;
}

export interface ChurchState {
  /** Autoridad de cada religión (clave: id de la religión). */
  faiths: Record<string, FaithAuthority>;
  /** Tolerancia entre fes (clave "a|b" ordenada): de −100 (odio) a 100. */
  relations: Record<string, number>;
  /** Favor por reino con la autoridad de SU religión (clave: id del país). */
  favor: Record<string, number>;
  /** Con qué religión se cuenta el favor (si el rey cambia de fe, empieza de cero). */
  favorFaith: Record<string, string>;
  /** Reinos en anatema (repudiados por su propia fe). */
  excommunicated: number[];
  /** Reino → último año con bendición. */
  blessed: Record<string, number>;
  demands: ChurchDemand[];
  /** Denuncias pendientes: quién denuncia a quién este año. */
  denunciations: { from: number; to: number; year: number }[];
}

export const DENOUNCE_COST = 150;
export const MEDIATION_COST = 100;

export function faithKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function toleranceLabel(v: number): string {
  if (v >= 40) return 'hermanas';
  if (v >= 10) return 'se toleran';
  if (v > -30) return 'se recelan';
  if (v > -60) return 'hostiles';
  return 'enemigas a muerte';
}

export type FavorStanding = 'anatema' | 'en desgracia' | 'tibio' | 'en gracia' | 'bendecido';
export function favorStanding(favor: number, excommunicated: boolean): FavorStanding {
  if (excommunicated) return 'anatema';
  if (favor >= FAVOR_BLESS) return 'bendecido';
  if (favor >= 15) return 'en gracia';
  if (favor > -15) return 'tibio';
  return 'en desgracia';
}

/** Lo que ve cada reino de su fe (su favor, lo que le pide y cómo se lleva con las otras). */
export interface ChurchView {
  authority: FaithAuthority;
  favor: number;
  standing: FavorStanding;
  excommunicated: boolean;
  blessedThisYear: boolean;
  demands: ChurchDemand[];
  /** Reinos de su misma fe en anatema (es público). */
  excommunicatedRealms: number[];
  /** Las demás fes y cómo se lleva la suya con ellas. */
  others: { religion: string; faith: string; title: string; leader: string; seat: number | null; seatName: string; tolerance: number }[];
}

// --- La amenaza exterior ---

export const THREAT_SIDES = ['norte', 'sur', 'este', 'oeste'] as const;
export type ThreatSide = (typeof THREAT_SIDES)[number];

export interface ThreatState {
  /** El admin la despierta; mientras tanto no existe. */
  active: boolean;
  name: string;
  /** Su caudillo. */
  leader: string;
  side: ThreatSide;
  /** Año en que llega (antes, solo presagios). */
  arrival: number;
  /** País NPC que la representa en el mapa (sus ejércitos y conquistas). */
  countryId: number | null;
  /** Años seguidos sin ejércitos ni tierras: a los 2, se da por vencida. */
  quietYears: number;
  defeated: boolean;
  /** Hombres con los que llega cada oleada (crece cada año). */
  wave: number;
  /** Su propia fe (para la guerra santa y la Gaceta). */
  faith?: string;
}

export const THREAT_PRESETS = [
  { name: 'la Horda del Este', leader: 'Temur el Cojo', color: '#2b2b2b', faith: 'el Cielo Azul Eterno' },
  { name: 'el Imperio del Sol Negro', leader: 'el Gran Visir Kara Melek', color: '#3b2416', faith: 'el Culto del Sol Negro' },
  { name: 'los Hombres del Norte', leader: 'Ulfric Mano Roja', color: '#37474f', faith: 'los Dioses del Hielo' },
  { name: 'la Peste Gris de los Desiertos', leader: 'el Profeta sin Rostro', color: '#5c2a1e', faith: 'la Llama sin Rostro' },
];

// --- Coaliciones, llamadas a las armas y reputación ---

export interface Coalition {
  id: number;
  name: string;
  leader: number;
  members: number[];
  /** Contra un reino (id) o contra la amenaza exterior. */
  against: number | 'threat';
  since: number;
  /** Invitaciones pendientes. */
  invited: number[];
}

export interface CallToArms {
  id: number;
  /** Quien debe acudir. */
  ally: number;
  /** Quien pide ayuda (el atacado). */
  caller: number;
  /** El agresor. */
  enemy: number;
  year: number;
  /** Por qué: el pacto o la coalición que obliga. */
  bond: string;
}

/** Reputación de 0 (traidor) a 100 (palabra de oro). Empieza en 50. */
export function reputationLabel(r: number): string {
  if (r >= 80) return 'palabra de oro';
  if (r >= 60) return 'de fiar';
  if (r >= 40) return 'ni fu ni fa';
  if (r >= 20) return 'poco de fiar';
  return 'traidor';
}

// --- Motivos secretos (objetivos) ---
// No hay marcador ni ganador: son razones dentro del mundo (reclamaciones,
// agravios, deudas, profecías, rutas, pactos antiguos, bodas prometidas) que
// empujan a cada rey a tratar, aliarse o pelearse con otros reyes concretos.

export const OBJECTIVE_KINDS = {
  conquer: { name: 'Reclamación dinástica', goal: 'Recuperar la provincia reclamada a', coop: false, years: 6 },
  vengeance: { name: 'Agravio histórico', goal: 'Vengar el agravio de', coop: false, years: 6 },
  tribute: { name: 'Deuda pendiente', goal: 'Que pague lo que debe', coop: false, years: 5 },
  excommunicate: { name: 'Encargo de tu fe', goal: 'Que tu fe declare anatema a', coop: false, years: 5 },
  holyWar: { name: 'Guerra santa', goal: 'Vencer a los infieles de', coop: false, years: 6 },
  trade: { name: 'Ruta necesaria', goal: 'Abrir una ruta comercial con', coop: true, years: 4 },
  ally: { name: 'Pacto antiguo', goal: 'Renovar la vieja alianza con', coop: true, years: 6 },
  marry: { name: 'Matrimonio prometido', goal: 'Casar a tu casa con la de', coop: true, years: 6 },
  visit: { name: 'Deuda de honor', goal: 'Visitar en persona la corte de', coop: true, years: 4 },
  coalitionThreat: { name: 'Profecía', goal: 'Encabezar la coalición contra la amenaza', coop: true, years: 6 },
} as const;
export type ObjectiveKind = keyof typeof OBJECTIVE_KINDS;

/** Recompensas tangibles (nunca puntos). */
export interface ObjectiveReward {
  happiness?: number;
  prestige?: number;
  favor?: number;
  gold?: number;
  reputation?: number;
  /** Apodo o título que gana el rey. */
  title?: string;
  /** Provincia reclamada que pasa a ser suya (si ya la tiene, se la queda en paz). */
  province?: number;
}

export interface Objective {
  id: number;
  country: number;
  kind: ObjectiveKind;
  /** Reino con el que hay que tratar (salvo coalitionThreat). */
  target: number | null;
  /** Provincia concreta (reclamación). */
  province?: number | null;
  /** Años seguidos que hay que mantenerlo (pacto antiguo). */
  years?: number;
  /** Años que lleva cumplido. */
  progress?: number;
  /** La historia del motivo, en boca del consejero. */
  text: string;
  /** Qué hay que conseguir, en una línea. */
  goal: string;
  reward: ObjectiveReward;
  /** Lo que pasa si no se cumple a tiempo. */
  penalty: string;
  since: number;
  /** Año límite. */
  deadline: number;
  done?: boolean;
  failed?: boolean;
  closedYear?: number;
  /** Lo han descubierto los espías de estos reinos. */
  knownBy?: number[];
}

export interface ObjectivesView {
  mine: Objective[];
  /** Motivos de otros reinos que han descubierto mis espías. */
  discovered: (Objective & { countryName: string })[];
}

/** Recompensa en palabras. */
export function rewardText(r: ObjectiveReward): string {
  const out: string[] = [];
  if (r.province) out.push('la provincia reclamada');
  if (r.happiness) out.push(`+${r.happiness} de contento en todo el reino`);
  if (r.prestige) out.push(`+${r.prestige} de prestigio`);
  if (r.favor) out.push(`+${r.favor} de favor de vuestra fe`);
  if (r.gold) out.push(`${r.gold} de oro`);
  if (r.reputation) out.push(`+${r.reputation} de reputación`);
  if (r.title) out.push(`el título «${r.title}»`);
  return out.join(', ');
}

// --- Logros ---

export const ACHIEVEMENTS = [
  { id: 'firstConquest', icon: '⚔', name: 'Primera conquista' },
  { id: 'conqueror', icon: '🗡', name: 'Conquistador (5 provincias)' },
  { id: 'builder', icon: '🏛', name: 'Constructor de maravillas' },
  { id: 'blessed', icon: '✨', name: 'Bendecido por su fe' },
  { id: 'excommunicated', icon: '🔥', name: 'Anatema de su propia fe' },
  { id: 'matchmaker', icon: '💍', name: 'Casamentero (2 bodas)' },
  { id: 'merchant', icon: '⚖', name: 'Príncipe mercader (3 rutas)' },
  { id: 'peacemaker', icon: '🕊', name: 'Pacificador' },
  { id: 'loyal', icon: '🤝', name: 'Fiel a su palabra (acudió a la llamada)' },
  { id: 'traitor', icon: '🐍', name: 'Traidor (faltó a su palabra)' },
  { id: 'hordeSlayer', icon: '🛡', name: 'Azote de la amenaza' },
  { id: 'longReign', icon: '👑', name: 'Reinado largo (10 años)' },
  { id: 'rich', icon: '💰', name: 'Tesoro rebosante (5000 oro)' },
  { id: 'objective', icon: '🎯', name: 'Cumplió un motivo secreto' },
] as const;
export type AchievementId = (typeof ACHIEVEMENTS)[number]['id'];

/** Todo lo de los poderes en los datos del mundo. */
export interface PowersState {
  church: ChurchState;
  threat: ThreatState;
  coalitions: Coalition[];
  calls: CallToArms[];
  reputation: Record<string, number>;
  objectives: Objective[];
  /** Logros por reino: id → año. */
  achievements: Record<string, Partial<Record<AchievementId, number>>>;
  /** Sucesiones pendientes (crisis): país → candidatos. */
  successions: Record<string, { deceased: string; candidates: { name: string; age: number; claim: string }[] }>;
  nextId: number;
  /** Hazañas y traiciones del año, para la Gaceta. */
  deeds?: { country: number; line: string }[];
}

/** Lo que cada rey ve de la diplomacia de poderes. */
export interface PowersView {
  church: ChurchView | null;
  threat: { active: boolean; arrived: boolean; name: string; leader: string; side: ThreatSide; countryId: number | null; defeated: boolean } | null;
  coalitions: Coalition[];
  calls: CallToArms[];
  reputation: Record<string, number>;
  achievements: Partial<Record<AchievementId, number>>;
}
