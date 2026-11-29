// Proveedores de análisis para la Mesa automática. Hoy solo hay uno, el motor
// de reglas (sin servicios externos). La interfaz está lista para enchufar
// después una IA: recibe la acción y el contexto del reino y devuelve JSON con
// efectos y narración. Lo que devuelva se valida y se limita, y si falla o
// tarda demasiado se usa el motor de reglas.
import type { Country, MasterEffects } from '@risk/shared';
import { analyzeAction, type DetectedIntent } from './autoMaster.js';
import { buildRealmContext, realmContextText, type RealmContext } from './realmContext.js';

export interface AnalysisInput {
  country: Country;
  title: string;
  text: string;
  context: RealmContext;
  /** El contexto como texto (para un modelo de lenguaje). */
  contextText: string;
  seed: number;
}

export interface AnalysisOutput {
  intents: DetectedIntent[];
  effects: MasterEffects;
  notes: string[];
  review: boolean;
  /** Frases de la narración que citan gente y hechos del reino. */
  flavor: string[];
  /** Si el proveedor escribe la narración entera, sustituye al borrador de plantillas. */
  narrative?: string;
  location?: string;
  communique?: string;
}

export interface AnalysisProvider {
  name: string;
  analyze(input: AnalysisInput): Promise<AnalysisOutput>;
}

/** El motor de reglas: siempre disponible, instantáneo y gratis. */
export const rulesProvider: AnalysisProvider = {
  name: 'reglas',
  async analyze(i) {
    return analyzeAction(i.country, i.title, i.text, i.seed, i.context);
  },
};

let active: AnalysisProvider = rulesProvider;

/** Para enchufar otro proveedor (p. ej. una IA) cuando se decida. */
export function setAnalysisProvider(p: AnalysisProvider | null) {
  active = p ?? rulesProvider;
}

export function activeProvider(): AnalysisProvider {
  return active;
}

export function analysisInput(c: Country, title: string, text: string, seed = Date.now()): AnalysisInput {
  const context = buildRealmContext(c);
  return { country: c, title, text, context, contextText: realmContextText(context), seed };
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, max) : undefined);

/** Lo que devuelve un proveedor externo se comprueba y se recorta antes de usarse. */
export function validateOutput(raw: unknown): AnalysisOutput | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Partial<AnalysisOutput>;
  if (!o.effects || typeof o.effects !== 'object') return null;
  const intents = (Array.isArray(o.intents) ? o.intents : [])
    .filter((i) => i && typeof i.label === 'string')
    .slice(0, 10)
    .map((i) => ({ id: str(i.id, 30) ?? 'otro', label: str(i.label, 60)!, words: (Array.isArray(i.words) ? i.words : []).map((w) => str(w, 40)).filter((w): w is string => !!w).slice(0, 6) }));
  return {
    intents,
    // Los efectos se vuelven a validar y limitar en lore.sanitizeEffects.
    effects: o.effects,
    notes: (Array.isArray(o.notes) ? o.notes : []).map((n) => str(n, 300)).filter((n): n is string => !!n).slice(0, 10),
    review: o.review === true,
    flavor: (Array.isArray(o.flavor) ? o.flavor : []).map((n) => str(n, 400)).filter((n): n is string => !!n).slice(0, 8),
    narrative: str(o.narrative, 6000),
    location: str(o.location, 120),
    communique: str(o.communique, 1500),
  };
}

/** Analiza con el proveedor activo; si falla, tarda más de `timeoutMs` o devuelve basura, con las reglas. */
export async function analyzeWithFallback(input: AnalysisInput, timeoutMs = 60_000): Promise<{ output: AnalysisOutput; provider: string }> {
  if (active !== rulesProvider) {
    try {
      const out = await Promise.race([
        active.analyze(input),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('tiempo agotado')), timeoutMs)),
      ]);
      const ok = validateOutput(out);
      if (ok) return { output: ok, provider: active.name };
      console.warn(`[mesa] El proveedor ${active.name} devolvió algo no válido; uso las reglas.`);
    } catch (err) {
      console.warn(`[mesa] El proveedor ${active.name} falló (${(err as Error).message}); uso las reglas.`);
    }
  }
  return { output: await rulesProvider.analyze(input), provider: rulesProvider.name };
}
