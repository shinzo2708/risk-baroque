// «Antes de pulsar»: cuánto cuesta, qué pasará y a quién gusta o disgusta.
// Solo cuenta lo que el juego hace de verdad (mismas reglas que el servidor).
import { EVENT_FAVOR, type Effect, type TreatyKind } from '@risk/shared';
import { esc } from './net';

export interface Fx {
  /** Oro que sale (positivo = cuesta). */
  cost?: number;
  /** Oro que entra. */
  gain?: number;
  /** Lo que pasa, en frases cortas. */
  does?: string[];
  likes?: string[];
  hates?: string[];
  /** Lo decide el Máster antes de aplicarse. */
  mesa?: boolean;
  /** Coste o ganancia cada año. */
  yearly?: boolean;
}

const n = (v: number) => Math.round(v).toLocaleString('es-ES');

export function fxChips(f: Fx): string {
  const out: string[] = [];
  if (f.cost) out.push(`<span class="fx-cost" title="Lo que cuesta">💰 −${n(f.cost)} oro${f.yearly ? '/año' : ''}</span>`);
  if (f.gain) out.push(`<span class="fx-gain" title="Lo que se gana">💰 +${n(f.gain)} oro${f.yearly ? '/año' : ''}</span>`);
  for (const d of f.does ?? []) out.push(`<span class="fx-does" title="Lo que pasará">▶ ${esc(d)}</span>`);
  for (const l of f.likes ?? []) out.push(`<span class="fx-like" title="Se alegra">😊 ${esc(l)}</span>`);
  for (const h of f.hates ?? []) out.push(`<span class="fx-hate" title="Se enfada">😠 ${esc(h)}</span>`);
  if (f.mesa) out.push('<span class="fx-mesa" title="Antes de aplicarse lo mira el Máster">⚖ lo decide el Máster</span>');
  return out.length ? `<span class="fx-chips">${out.join('')}</span>` : '';
}

/** Una opción de un suceso. */
export function eventFx(def: string, opt: string, e: Effect): Fx {
  const sign = (v: number) => (v > 0 ? `+${v}` : `${v}`);
  const f: Fx = { does: [], likes: [], hates: [] };
  if (e.gold && e.gold < 0) f.cost = -e.gold;
  if (e.gold && e.gold > 0) f.gain = e.gold;
  if (e.happiness) (e.happiness > 0 ? f.likes : f.hates)!.push(`el pueblo (${sign(e.happiness)} contento)`);
  if (e.provinceHappiness) (e.provinceHappiness > 0 ? f.likes : f.hates)!.push(`la gente de la provincia (${sign(e.provinceHappiness)})`);
  if (e.morale) (e.morale > 0 ? f.likes : f.hates)!.push(`el ejército (${sign(e.morale)} moral)`);
  if (e.provincePopulation) f.does!.push(`${sign(Math.round(e.provincePopulation * 100))} % de gente en la provincia`);
  if (e.population) f.does!.push(`${sign(Math.round(e.population * 100))} % de gente en el reino`);
  if (e.development) f.does!.push(`${sign(e.development)} desarrollo`);
  if (e.walls) f.does!.push(`${sign(e.walls)} nivel de murallas`);
  const fav = EVENT_FAVOR[`${def}.${opt}`];
  if (fav) (fav > 0 ? f.likes : f.hates)!.push(`tu fe y el clero (${sign(fav)} favor)`);
  if (!f.cost && !f.gain && !f.does!.length && !f.likes!.length && !f.hates!.length) f.does!.push('sin efecto inmediato');
  return f;
}

/** Proponer un pacto. */
export function treatyFx(kind: TreatyKind): Fx {
  switch (kind) {
    case 'alliance':
      return { does: ['os defendéis juntos', 'si no acudís a su llamada sois traidores'], likes: ['tu aliado'], hates: ['sus enemigos'] };
    case 'defensive':
      return { does: ['si le atacan, debéis acudir', 'podéis atacar a otros'], likes: ['tu aliado'] };
    case 'nonaggression':
      return { does: ['ningún ejército entra en tierras del otro'] };
    case 'peace':
      return { does: ['fin de la guerra', '5 años sin atacaros'], likes: ['los mercaderes (partido de la pluma)'], hates: ['los capitanes, si no queda otra guerra (partido de la espada)'] };
    case 'trade':
      return { does: ['oro para los dos cada año', 'el enemigo puede asaltar la ruta'], likes: ['los mercaderes (partido de la pluma)'] };
    case 'marriage':
      return { does: ['une las dos casas', 'da derechos de herencia'], likes: ['las dos familias'] };
    default:
      return { does: ['uno paga oro al otro cada año'] };
  }
}

/** Romper un pacto. */
export const BREAK_FX: Fx = { does: ['baja tu reputación ante todos los reinos'], hates: ['tu pueblo', 'el otro rey'] };

/** Una opción de ley (mismas cifras que LAWS y que las facciones de la corte). */
export function lawFx(law: string, opt: string): Fx {
  const k = `${law}.${opt}`;
  const map: Record<string, Fx> = {
    'tax.bajos': { does: ['−25 % de oro de impuestos'], likes: ['el pueblo (+6 contento)', 'los mercaderes'] },
    'tax.normales': { does: ['sin efecto'] },
    'tax.altos': { does: ['+30 % de oro de impuestos'], hates: ['el pueblo (−8 contento)', 'los mercaderes'] },
    'levy.voluntarios': { does: ['sin efecto'] },
    'levy.leva': { does: ['+60 % de reclutas'], likes: ['los capitanes (partido de la espada)'], hates: ['el pueblo (−6 contento)'] },
    'faith.estricta': { does: ['más castigo a los de otra fe (−10)'], likes: ['los fieles (+3)', 'el clero (partido devoto)'], hates: ['los de otra fe'] },
    'faith.tolerancia': { does: ['el castigo por otra fe o cultura se reduce a la mitad'], likes: ['los de otra fe'], hates: ['el clero (partido devoto)'] },
  };
  return map[k] ?? {};
}
