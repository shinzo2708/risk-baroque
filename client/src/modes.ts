import { MAP_MODES, type MapScene } from './scenes/MapScene';

/** Barra de modos de mapa (abajo a la derecha). */
export function mapModeBar(scene: () => MapScene | null): HTMLElement {
  const bar = document.createElement('div');
  bar.className = 'hud-modes';
  const render = () => {
    const cur = scene()?.getMode() ?? 'political';
    bar.innerHTML = MAP_MODES.map((m) => `<button data-mode="${m.id}" class="${m.id === cur ? 'on' : ''}">${m.name}</button>`).join('');
    bar.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) =>
      b.addEventListener('click', () => {
        scene()?.setMode(b.dataset.mode as (typeof MAP_MODES)[number]['id']);
        render();
      }),
    );
  };
  render();
  return bar;
}
