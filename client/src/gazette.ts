import type { Gazette } from '@risk/shared';
import { request, type GameSocket } from './net';
import { music } from './music';
import { openNavalScene } from './navalScene';

const KIND_LABEL: Record<string, string> = {
  naval: 'La mar',
  battle: 'Guerra',
  conquest: 'Fronteras',
  economy: 'Hacienda',
  revolt: 'Desórdenes',
  recruit: 'Ejércitos',
  rumor: 'Mentideros',
  event: 'Sucesos',
  decree: 'Decretos',
  propaganda: 'Comunicado',
  chronicle: 'Crónica',
  master: 'Crónicas de los reinos',
  communique: 'Por todas las cortes',
};

/** Último año de la Gaceta que este navegador ha leído. */
export function gazetteReadYear(): number {
  try {
    return Number(localStorage.getItem('rb-gz-read')) || 0;
  } catch {
    return 0;
  }
}

/** Ventana con la Gaceta del año (la última, o la que se elija). La promesa se cumple al cerrarla. */
export async function openGazette(socket: GameSocket, year?: number): Promise<void> {
  let resolveClosed: () => void = () => {};
  const closed = new Promise<void>((r) => (resolveClosed = r));
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = `<div class="modal-box gazette" role="dialog" aria-label="La Gaceta"><p class="hint">Cargando la Gaceta…</p></div>`;
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.gazette')!;
  music.pushOverlay('gaceta');
  const close = () => {
    music.popOverlay('gaceta');
    overlay.remove();
    resolveClosed();
  };
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  overlay.addEventListener('keydown', (e) => e.key === 'Escape' && close());

  const render = async (y?: number) => {
    let g: Gazette | null = null;
    let years: number[] = [];
    try {
      [g, years] = await Promise.all([request<Gazette | null>(socket, 'gazette:get', { year: y }), request<number[]>(socket, 'gazette:years')]);
    } catch (err) {
      box.innerHTML = `<p class="hint">${(err as Error).message}</p>`;
      return;
    }
    box.innerHTML = `
      <div class="gz-head">
        <div class="gz-top"><select class="gz-year" aria-label="Año">${years.map((v) => `<option value="${v}" ${v === g?.year ? 'selected' : ''}>Año ${v}</option>`).join('')}</select><button class="close" aria-label="Cerrar">✕</button></div>
        <div class="gz-title">La Gaceta Barroca</div>
        <div class="gz-sub">${g ? `Año de ${g.year} · Noticias de todos los reinos` : 'Todavía no se ha publicado ningún número'}</div>
      </div>
      <div class="gz-cols"></div>`;
    box.querySelector('.close')!.addEventListener('click', close);
    box.querySelector<HTMLSelectElement>('.gz-year')!.addEventListener('change', (e) => render(Number((e.target as HTMLSelectElement).value)));
    const cols = box.querySelector<HTMLElement>('.gz-cols')!;
    if (!g) {
      cols.innerHTML = '<p class="hint">La primera Gaceta sale al terminar el primer año de partida.</p>';
      return;
    }
    try {
      if (g.year > gazetteReadYear()) localStorage.setItem('rb-gz-read', String(g.year));
    } catch {
      /* */
    }
    for (const a of g.articles) {
      const art = document.createElement('article');
      art.className = `gz-art kind-${a.kind}`;
      const k = document.createElement('div');
      k.className = 'gz-kind';
      k.textContent = KIND_LABEL[a.kind] ?? '';
      const h = document.createElement('h3');
      h.textContent = a.title;
      art.append(k, h);
      for (const p of a.body) {
        const el = document.createElement('p');
        el.textContent = p;
        art.append(el);
      }
      if (a.scene) {
        const b = document.createElement('button');
        b.className = 'gz-scene';
        b.textContent = 'Ver la batalla';
        b.addEventListener('click', () => openNavalScene(a.scene!, a.title));
        art.append(b);
      }
      cols.append(art);
    }
  };
  await render(year);
  return closed;
}
