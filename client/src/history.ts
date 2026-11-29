import type { HistoryFrame } from '@risk/shared';
import { request, type GameSocket } from './net';
import type { WorldModel } from './world';

/**
 * Historia del mapa: una barra con los años pasados; al moverla, el mapa
 * político muestra de quién era cada provincia ese año. ▶ lo repite solo.
 */
export async function openHistory(socket: GameSocket, world: WorldModel, root: HTMLElement, notify: (m: string, err?: boolean) => void) {
  if (root.querySelector('.history-bar')) return;
  let years: number[];
  try {
    years = await request<number[]>(socket, 'history:years');
  } catch (err) {
    return notify((err as Error).message, true);
  }
  if (!years.length) return notify('Todavía no ha pasado ningún año: no hay historia que ver.');
  const bar = document.createElement('div');
  bar.className = 'hud-panel history-bar';
  bar.innerHTML = `<div class="hud-title">📜 HISTORIA DEL MAPA</div>
    <div class="row"><button class="h-play" title="Reproducir">▶</button><input class="h-range" type="range" min="0" max="${years.length}" value="${years.length}"><b class="h-year"></b></div>
    <div class="row"><button class="h-close">Volver al presente</button></div>`;
  root.append(bar);
  const range = bar.querySelector<HTMLInputElement>('.h-range')!;
  const label = bar.querySelector<HTMLElement>('.h-year')!;
  const playBtn = bar.querySelector<HTMLButtonElement>('.h-play')!;
  const cache = new Map<number, HistoryFrame>();
  let playing: number | null = null;
  const show = async () => {
    const i = Number(range.value);
    if (i >= years.length) {
      label.textContent = 'Hoy';
      world.setHistory(null);
      return;
    }
    const y = years[i];
    label.textContent = `Año ${y}`;
    try {
      let f = cache.get(y);
      if (!f) {
        f = await request<HistoryFrame>(socket, 'history:owners', { year: y });
        cache.set(y, f);
      }
      if (Number(range.value) === i) world.setHistory(f);
    } catch (err) {
      notify((err as Error).message, true);
    }
  };
  range.addEventListener('input', () => void show());
  const stop = () => {
    if (playing) clearInterval(playing);
    playing = null;
    playBtn.textContent = '▶';
  };
  playBtn.addEventListener('click', () => {
    if (playing) return stop();
    if (Number(range.value) >= years.length) range.value = '0';
    playBtn.textContent = '⏸';
    void show();
    playing = window.setInterval(() => {
      const next = Number(range.value) + 1;
      range.value = String(next);
      void show();
      if (next >= years.length) stop();
    }, 1200);
  });
  bar.querySelector('.h-close')!.addEventListener('click', () => {
    stop();
    world.setHistory(null);
    bar.remove();
  });
  range.value = String(Math.max(0, years.length - 1));
  void show();
}
