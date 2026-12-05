// Retratos en pixel art de reyes y consejeros, para las cartas, la Gaceta, los
// despachos y las cumbres. Se ponen como huecos (<canvas data-pt>) y luego se
// pintan con el retrato de cada uno.
import type { CouncilRole } from '@risk/shared';
import type { WorldModel } from './world';
import { drawAvatar } from './avatar';

export type PortraitOf = 'ruler' | CouncilRole;

/** Hueco para el retrato del rey (o de un consejero) de un reino. */
export function portraitHtml(world: WorldModel | null, country: number | null | undefined, who: PortraitOf = 'ruler', size: 'sm' | 'md' = 'sm'): string {
  if (!world || country == null || !world.countries.get(country)) return '';
  return `<canvas class="pt pt-${size}" data-pt="${country}:${who}" width="64" height="64"></canvas>`;
}

/** Pinta los retratos que haya en un elemento. */
export function mountPortraits(root: HTMLElement, world: WorldModel) {
  root.querySelectorAll<HTMLCanvasElement>('canvas[data-pt]').forEach((cv) => {
    if (cv.dataset.done) return;
    const [cid, who] = (cv.dataset.pt ?? '').split(':');
    const c = world.countries.get(Number(cid));
    const avatar = who === 'ruler' ? c?.ruler?.avatar : c?.court?.council.find((x) => x.role === who)?.avatar;
    if (!avatar) {
      cv.remove();
      return;
    }
    drawAvatar(cv, avatar, 'idle0', 1);
    cv.dataset.done = '1';
    const name = who === 'ruler' ? (c?.ruler ? `${c.ruler.title} ${c.ruler.name}` : '') : c?.court?.council.find((x) => x.role === who)?.name ?? '';
    if (name) cv.title = name;
  });
}
