// Escenas del mapa: lo que deciden los reinos se ve en el mapa. De lejos, un
// icono animado sobre la provincia (con bocadillo); de cerca, una escena en
// pixel art (banquete, obras, campamento, peste, procesión, gente caminando…).

export type SceneKind = 'event' | 'change' | 'monument';

export interface SceneDef {
  id: string;
  name: string;
  icon: string;
  /** event: solo ese año · change: dura mientras dura el efecto y se desvanece · monument: para siempre. */
  kind: SceneKind;
  /** Solo lo ve el rey que lo hace (y el admin). */
  secret?: boolean;
}

export const SCENES = [
  { id: 'banquete', name: 'Banquete', icon: '🍷', kind: 'event' },
  { id: 'fiesta', name: 'Fiestas populares', icon: '🎉', kind: 'event' },
  { id: 'torneo', name: 'Torneo', icon: '🏇', kind: 'event' },
  { id: 'feria', name: 'Feria', icon: '🎪', kind: 'event' },
  { id: 'procesion', name: 'Procesión', icon: '🕯', kind: 'event' },
  { id: 'propaganda', name: 'Pregoneros y carteles', icon: '📯', kind: 'event' },
  { id: 'desfile', name: 'Desfile militar', icon: '🎖', kind: 'event' },
  { id: 'leva', name: 'Campamento de leva', icon: '⛺', kind: 'change' },
  { id: 'saqueo', name: 'Saqueo', icon: '🔥', kind: 'event' },
  { id: 'obras', name: 'Obras en curso', icon: '🏗', kind: 'change' },
  { id: 'monumento', name: 'Gran obra', icon: '🏛', kind: 'monument' },
  { id: 'inmigracion', name: 'Llegan colonos', icon: '🚶', kind: 'change' },
  { id: 'emigracion', name: 'La gente se marcha', icon: '🧳', kind: 'change' },
  { id: 'refugiados', name: 'Refugiados', icon: '⛺', kind: 'change' },
  { id: 'peste', name: 'Peste', icon: '☠', kind: 'change' },
  { id: 'hambruna', name: 'Hambruna', icon: '🌾', kind: 'change' },
  { id: 'mercado', name: 'Caravanas de mercaderes', icon: '🐫', kind: 'change' },
  { id: 'expedicion', name: 'Expedición', icon: '🧭', kind: 'event' },
  { id: 'espionaje', name: 'Espías', icon: '🕵', kind: 'event', secret: true },
  { id: 'conspiracion', name: 'Conspiración', icon: '🗡', kind: 'event', secret: true },
] as const satisfies readonly SceneDef[];

export type SceneId = (typeof SCENES)[number]['id'];
export const SCENE_IDS = SCENES.map((s) => s.id) as SceneId[];

export function sceneDef(id: string): SceneDef | undefined {
  return (SCENES as readonly SceneDef[]).find((s) => s.id === id);
}

/** Una escena que pide el Máster para una acción (antes de aplicarse). */
export interface SceneOrder {
  scene: SceneId;
  /** Provincia donde ocurre (si no, la capital). */
  province?: number;
  /** Reino de origen o destino (migraciones, mercaderes). */
  realm?: number;
  /** 1 a 3: cuánta gente o cuánto ruido. */
  intensity?: number;
  /** Años que dura (si no, lo que diga el tipo de escena). */
  years?: number;
}

/** Una escena ya en el mapa. */
export interface MapMark {
  id: number;
  country: number;
  province: number;
  scene: SceneId;
  realm?: number;
  intensity: number;
  /** Año desde el que se ve y último año en que se ve (null = para siempre). */
  fromYear: number;
  untilYear: number | null;
  /** Texto del bocadillo: la acción que lo causó. */
  label: string;
  secret?: boolean;
  /** Reinos invitados (torneos): sus banderines ondean en la escena. */
  guests?: number[];
}

/** Años que dura una escena si el Máster no dice otra cosa. */
export function defaultYears(scene: SceneId): number | null {
  const k = sceneDef(scene)?.kind;
  return k === 'monument' ? null : k === 'change' ? 3 : 1;
}
