// Reglas del juego como funciones puras. El motor de turnos (fase 4) las usará;
// de momento sirven para mostrar oro, reclutas y riesgo de revuelta.
import { BUILDING_MAX, type Country, type Province, type ProvinceArea } from './world';
import { rulerModifiers } from './ruler';
import { lawOption } from './events';

export const RULES = {
  /** Contento al que tiende una provincia sin modificadores. */
  baseHappiness: 60,
  cultureMismatch: -15,
  religionMismatch: -20,
  capitalBonus: 10,
  marketBonus: 2, // por nivel
  wallsBonus: 2, // por nivel (seguridad)
  /** Castigo mientras dura el traslado de capital. */
  capitalMovePenalty: -15,
  capitalMovePenaltyTurns: 5,
  /** Contento que cambia por turno hacia el objetivo (fracción). */
  happinessDrift: 0.2,
  /** Por debajo de esto hay riesgo de revuelta; por debajo de independence, de independencia. */
  revoltBelow: 20,
  independenceBelow: 5,
  /** Crecimiento máximo de población por turno con contento 100. */
  maxGrowth: 0.02,
  /** Fracción de la población que se puede reclutar con contento 100. */
  recruitShare: 0.03,
  /** Oro por cada 1000 habitantes antes de modificadores. */
  goldPer1000: 0.5,
  capitalGoldBonus: 0.25,
};

/** Coste en oro de trasladar la capital a una provincia cuando la partida ya ha empezado. */
export function capitalMoveCost(target: Province): number {
  return 200 + 50 * target.development;
}

/** Capacidad de población: terreno × desarrollo × granjas. */
export function populationCapacity(p: Province, area: ProvinceArea | undefined): number {
  const base = area?.popCapacity ?? 0;
  return Math.round(base * (1 + 0.15 * (p.development - 1)) * (1 + 0.25 * p.buildings.farm));
}

export interface HappinessFactor {
  label: string;
  value: number;
}

/** Contento al que tiende la provincia y de dónde sale (para enseñarlo en el panel). */
export function happinessTarget(p: Province, country: Country | undefined): { target: number; factors: HappinessFactor[] } {
  const factors: HappinessFactor[] = [{ label: 'Base', value: RULES.baseHappiness }];
  if (country) {
    const tolerant = country.laws?.faith === 'tolerancia';
    const strict = country.laws?.faith === 'estricta';
    if (p.culture !== country.culture) factors.push({ label: 'Cultura distinta a la del rey', value: tolerant ? RULES.cultureMismatch / 2 : RULES.cultureMismatch });
    if (p.religion !== country.religion) factors.push({ label: 'Religión distinta a la del rey', value: (tolerant ? RULES.religionMismatch / 2 : RULES.religionMismatch) + (strict ? -10 : 0) });
    else if (strict) factors.push({ label: 'Ortodoxia estricta', value: 3 });
    const tax = lawOption(country.laws, 'tax');
    if (tax.happiness) factors.push({ label: `Impuestos ${tax.id}`, value: tax.happiness });
    const levy = lawOption(country.laws, 'levy');
    if (levy.happiness) factors.push({ label: 'Leva forzosa', value: levy.happiness });
    if (country.capital === p.id) factors.push({ label: 'Capital', value: RULES.capitalBonus });
    if (country.capitalPenaltyTurns > 0) factors.push({ label: 'Traslado de capital reciente', value: RULES.capitalMovePenalty });
    if (country.ruler) {
      const m = rulerModifiers(country.ruler.traits);
      if (m.happiness) factors.push({ label: 'Carácter del rey', value: m.happiness });
      if (m.sameReligionHappiness && p.religion === country.religion) factors.push({ label: 'Rey piadoso', value: m.sameReligionHappiness });
    }
  }
  if (p.buildings.market) factors.push({ label: 'Mercado', value: RULES.marketBonus * p.buildings.market });
  if (p.buildings.walls) factors.push({ label: 'Murallas', value: RULES.wallsBonus * p.buildings.walls });
  const target = Math.max(0, Math.min(100, factors.reduce((s, f) => s + f.value, 0)));
  return { target, factors };
}

/** Oro por turno: población × contento × desarrollo × mercado × terreno (× capital). */
export function provinceIncome(p: Province, area: ProvinceArea | undefined, country: Country | undefined): number {
  const terrain = area?.goldFactor ?? 1;
  const capital = (country?.capital === p.id ? 1 + RULES.capitalGoldBonus : 1) * (country?.ruler ? rulerModifiers(country.ruler.traits).goldMult : 1);
  const g =
    (p.population / 1000) *
    RULES.goldPer1000 *
    (0.4 + 0.6 * (p.happiness / 100)) *
    (1 + 0.1 * (p.development - 1)) *
    (1 + 0.3 * p.buildings.market) *
    terrain *
    capital *
    lawOption(country?.laws, 'tax').gold;
  return Math.round(g * 10) / 10;
}

/** Soldados que se pueden reclutar este turno. */
export function recruitLimit(p: Province, country?: Country): number {
  const levy = country ? lawOption(country.laws, 'levy').recruit : 1;
  return Math.floor(p.population * RULES.recruitShare * (p.happiness / 100) * (1 + 0.5 * p.buildings.barracks) * levy);
}

/** Probabilidad por turno de revuelta (0..1) y de independencia. */
export function revoltRisk(p: Province): { revolt: number; independence: number } {
  const h = p.happiness;
  const revolt = h >= RULES.revoltBelow ? 0 : ((RULES.revoltBelow - h) / RULES.revoltBelow) * 0.5;
  const independence = h >= RULES.independenceBelow ? 0 : ((RULES.independenceBelow - h) / RULES.independenceBelow) * 0.25;
  return { revolt, independence };
}

/** Crecimiento logístico: depende del contento, las granjas y lo lejos que esté de su capacidad. */
export function populationGrowth(
  p: Province,
  area: ProvinceArea | undefined,
  losses: { war?: number; recruited?: number } = {},
): number {
  const cap = Math.max(1, populationCapacity(p, area));
  const rate = RULES.maxGrowth * ((p.happiness - 30) / 70) * (1 + 0.1 * p.buildings.farm);
  const growth = p.population * rate * (rate > 0 ? 1 - p.population / cap : 1);
  return Math.round(growth - (losses.war ?? 0) - (losses.recruited ?? 0));
}

export interface TurnResult {
  population: number;
  happiness: number;
  revolt: boolean;
  independence: boolean;
}

/**
 * Lo que le pasa a una provincia en un turno (sin guerra). `rand` debe devolver
 * números en [0,1); se pasa para poder repetir resultados en pruebas.
 */
export function simulateProvinceTurn(
  p: Province,
  area: ProvinceArea | undefined,
  country: Country | undefined,
  rand: () => number,
  losses: { war?: number; recruited?: number } = {},
): TurnResult {
  const population = Math.max(0, p.population + populationGrowth(p, area, losses));
  const { target } = happinessTarget(p, country);
  const happiness = Math.round(p.happiness + (target - p.happiness) * RULES.happinessDrift);
  const risk = revoltRisk({ ...p, happiness });
  return {
    population,
    happiness: Math.max(0, Math.min(100, happiness)),
    revolt: rand() < risk.revolt,
    independence: rand() < risk.independence,
  };
}

export function clampBuildings(b: unknown): Record<'farm' | 'market' | 'barracks' | 'walls' | 'port', number> {
  const src = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
  const lvl = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? Math.max(0, Math.min(BUILDING_MAX, v)) : 0);
  return { farm: lvl(src.farm), market: lvl(src.market), barracks: lvl(src.barracks), walls: lvl(src.walls), port: lvl(src.port) };
}

/** Tamaño de asentamiento para el icono del mapa. */
export function settlementTier(population: number): 0 | 1 | 2 | 3 | 4 {
  if (population < 5_000) return 0; // aldea
  if (population < 20_000) return 1; // pueblo
  if (population < 60_000) return 2; // villa
  if (population < 150_000) return 3; // ciudad
  return 4; // gran ciudad
}
export const SETTLEMENT_NAMES = ['Aldea', 'Pueblo', 'Villa', 'Ciudad', 'Gran ciudad'];
