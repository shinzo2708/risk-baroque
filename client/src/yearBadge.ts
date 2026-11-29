import type { TurnAction } from '@risk/shared';
import type { WorldModel } from './world';
import { request, type GameSocket } from './net';
import { openTurnAction } from './turnAction';
import { openDecisions, pendingDecisions } from './decisions';
import { openGuide } from './guide';
import { pendingOf } from './pending';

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
        // "Tu año" en pasos numerados, con el siguiente bien visible.
        const p = pendingOf(world, mine);
        const step = (n: number, done: boolean, now: boolean, label: string, act: string) =>
          `<li class="${done ? 'done' : ''}${now ? ' now' : ''}"><button data-do="${act}"><span class="yt-n">${done ? '✓' : n}</span> ${label}</button></li>`;
        const nextLabel = p.next === 'action' ? '✍ Escribe tu acción del año' : p.next === 'decisions' ? `⚖ Decide ${p.decisions === 1 ? 'el suceso' : `los ${p.decisions} sucesos`}` : p.next === 'ready' ? '⏳ Pasa el año' : '';
        html += `<div class="yt-title">Tu año</div><ol class="year-todo" aria-label="Tu año">
          ${step(1, !p.action, p.next === 'action', 'Acción', 'action')}
          ${step(2, !p.decisions, p.next === 'decisions', p.decisions ? `Sucesos (${p.decisions})` : 'Sucesos', 'dec')}
          ${step(3, p.ready, p.next === 'ready', p.ready ? 'Listo' : 'Pasar el año', 'ready')}
        </ol>${p.next ? `<button class="yt-now" data-do="${p.next === 'decisions' ? 'dec' : p.next}">Ahora: ${nextLabel}</button>` : ''}<button class="yb-help" data-do="guide">❓ Guía</button>`;
      }
    }
    // El panel del reino se coloca justo debajo de este recuadro.
    requestAnimationFrame(() => document.documentElement.style.setProperty('--yb-bottom', `${Math.round(el.getBoundingClientRect().bottom)}px`));
    if (html === lastHtml) return;
    lastHtml = html;
    el.innerHTML = html;
    el.querySelectorAll('[data-do="action"]').forEach((b) => b.addEventListener('click', () => void openTurnAction(socket, world)));
    el.querySelectorAll('[data-do="dec"]').forEach((b) => b.addEventListener('click', () => openDecisions(socket, world, myCountry())));
    el.querySelectorAll('[data-do="ready"]').forEach((b) =>
      b.addEventListener('click', () => {
        const mine = myCountry();
        if (mine === null) return;
        void request(socket, 'turn:ready', { ready: !world.turn.ready.includes(mine) });
      }),
    );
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
  window.addEventListener('rb-pending', render);
  window.setInterval(render, 1000);
  render();
}
