// Clima del año en cada reino y estación del año en el mapa.
export const WEATHERS = {
  normal: { name: 'Año templado', icon: '🌤', income: 1, happiness: 0, desc: 'Ni bueno ni malo: el campo da lo de siempre.' },
  bonanza: { name: 'Cosecha abundante', icon: '🌾', income: 1.15, happiness: 3, desc: '+15 % de oro y algo más de contento.' },
  lluvias: { name: 'Lluvias y crecidas', icon: '🌧', income: 0.95, happiness: -1, desc: '−5 % de oro; los caminos se embarran y los ejércitos marchan una provincia menos.' },
  sequia: { name: 'Sequía', icon: '☀', income: 0.85, happiness: -4, desc: '−15 % de oro y la gente protesta.' },
  invierno: { name: 'Invierno crudo', icon: '❄', income: 0.9, happiness: -2, desc: '−10 % de oro; los ejércitos pierden un 5 % de hombres por el frío y marchan una provincia menos por la nieve.' },
} as const;
export type WeatherId = keyof typeof WEATHERS;

export interface WeatherState {
  year: number;
  byCountry: Record<string, WeatherId>;
}

export type Season = 'primavera' | 'verano' | 'otono' | 'invierno';
export const SEASON_NAMES: Record<Season, string> = { primavera: 'Primavera', verano: 'Verano', otono: 'Otoño', invierno: 'Invierno' };

/** La estación del mapa sigue al calendario de verdad (hemisferio norte). */
export function seasonOf(date: Date): Season {
  const m = date.getMonth();
  if (m >= 2 && m <= 4) return 'primavera';
  if (m >= 5 && m <= 7) return 'verano';
  if (m >= 8 && m <= 10) return 'otono';
  return 'invierno';
}

/** Tira el clima de cada reino para el año que empieza. */
export function rollWeather(countryIds: number[], rand: () => number): Record<string, WeatherId> {
  const out: Record<string, WeatherId> = {};
  for (const id of countryIds) {
    const r = rand();
    out[id] = r < 0.45 ? 'normal' : r < 0.62 ? 'bonanza' : r < 0.77 ? 'lluvias' : r < 0.89 ? 'sequia' : 'invierno';
  }
  return out;
}
