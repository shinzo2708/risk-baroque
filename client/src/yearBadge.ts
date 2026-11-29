import type { TurnAction } from '@risk/shared';
import type { WorldModel } from './world';
import { request, type GameSocket } from './net';
import { openTurnAction } from './turnAction';
import { openDecisions, pendingDecisions } from './decisions';
import { openGuide } from './guide';

/**
 * Año siempre visible arriba a la izquierda, con los reyes listos y el plazo.
 * Para el rey, debajo, "Tu año": lo que le queda por hacer.
 */
export function mountYearBadge(world: WorldModel, socket: GameSocket, myCountry: () => number | null) {
  const el = document.createElement('div');
  el.className = 'year-badge';
  el.title = 'Año de la partida. El año pasa cuando todos los reyes están listos o se acaba el plazo.';
  document.body.append(el);
  let actionYear = -1;
  let sentYear = -1;
  const checkAction = async () => {
    const y = world.turn.year;
    if (myCountry() === null || !world.meta.started || actionYear === y) return;
    actionYear = y;
    try {
      const list = await request<TurnAction[]>(socket, 'action:mine');
      if (list.some((a) => a.year === y)) sentYear = y;
    } catch {
      /* */
    }
    render();
  };
  window.addEventListener('rb-action-sent', () => {
    sentYear = world.turn.year;
    render();
  });
  let lastHtml = '';
  const render = () => {
    const t = world.turn;
    let html: string;
    if (!world.meta.started) {
      html = '<b>Preparación</b><small>La partida aún no ha empezado</small>';
    } else {
      const kings = [...world.countries.values()].filter((c) => c.ownerId).length;
      let left = '';
      if (t.deadline) {
        const s = Math.max(0, Math.round((t.deadline - Date.now()) / 1000));
        const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
        left = ` · quedan ${h ? `${h} h ` : ''}${m}:${String(sec).padStart(2, '0')}`;
      }
      html = `<b>Año de Gracia ${t.year}</b><small>${t.ready.length}/${kings} reyes listos${left}</small>`;
      const mine = myCountry();
      if (mine !== null) {
        const nDec = pendingDecisions(world, mine);
        const sent = sentYear === t.year;
        const ready = t.ready.includes(mine);
        html += `<ul class="year-todo" aria-label="Tu año">
          <li class="${sent ? 'done' : ''}"><button data-do="action">${sent ? '✓' : '○'} Acción del turno ${sent ? 'enviada' : 'por escribir'}</button></li>
          <li class="${nDec ? '' : 'done'}"><button data-do="dec">${nDec ? '○' : '✓'} ${nDec ? `${nDec} ${nDec === 1 ? 'suceso' : 'sucesos'} por decidir` : 'Sucesos decididos'}</button></li>
          <li class="${ready ? 'done' : ''}">${ready ? '✓ Listo para pasar el año' : '○ Pasar el año cuando acabes'}</li>
        </ul><button class="yb-help" data-do="guide">❓ Guía</button>`;
      }
    }
    if (html === lastHtml) return;
    lastHtml = html;
    el.innerHTML = html;
    el.querySelector('[data-do="action"]')?.addEventListener('click', () => void openTurnAction(socket, world));
    el.querySelector('[data-do="dec"]')?.addEventListener('click', () => openDecisions(socket, world, myCountry()));
    el.querySelector('[data-do="guide"]')?.addEventListener('click', () => {
      const c = myCountry();
      if (c !== null) void openGuide(world, c);
    });
  };
  world.on((e) => {
    if (e.type === 'turn' || e.type === 'meta' || e.type === 'snapshot' || e.type === 'countries' || e.type === 'events') {
      render();
      void checkAction();
    }
  });
  window.setInterval(render, 1000);
  render();
}
