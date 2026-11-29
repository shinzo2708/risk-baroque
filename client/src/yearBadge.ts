import type { WorldModel } from './world';

/** Año siempre visible arriba a la izquierda, con los reyes listos y el plazo. */
export function mountYearBadge(world: WorldModel) {
  const el = document.createElement('div');
  el.className = 'year-badge';
  el.title = 'Año de la partida. El año pasa cuando todos los reyes están listos o se acaba el plazo.';
  document.body.append(el);
  const render = () => {
    const t = world.turn;
    if (!world.meta.started) {
      el.innerHTML = '<b>Preparación</b><small>La partida aún no ha empezado</small>';
      return;
    }
    const kings = [...world.countries.values()].filter((c) => c.ownerId).length;
    let left = '';
    if (t.deadline) {
      const s = Math.max(0, Math.round((t.deadline - Date.now()) / 1000));
      const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
      left = ` · quedan ${h ? `${h} h ` : ''}${m}:${String(sec).padStart(2, '0')}`;
    }
    el.innerHTML = `<b>Año de Gracia ${t.year}</b><small>${t.ready.length}/${kings} reyes listos${left}</small>`;
  };
  world.on((e) => (e.type === 'turn' || e.type === 'meta' || e.type === 'snapshot' || e.type === 'countries') && render());
  window.setInterval(render, 1000);
  render();
}
