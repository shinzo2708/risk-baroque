import { DEFAULT_LAWS, describeEffect, EVENTS, LAWS, type GameEvent, type LawId } from '@risk/shared';
import { helpButton } from './wiki';
import type { WorldModel } from './world';
import { esc, request, type GameSocket } from './net';

/** Eventos del rey pendientes de decidir (incluye votaciones sin su voto). */
export function pendingDecisions(world: WorldModel, countryId: number | null): number {
  if (countryId === null) return 0;
  return world.events.filter((e) => {
    const def = EVENTS.find((d) => d.id === e.def);
    if (!def) return false;
    if (def.scope === 'country') return e.countryId === countryId && !e.choice;
    if (def.scope === 'vote') return !e.votes[countryId];
    return false;
  }).length;
}

/** Ventana de decisiones del año: eventos del reino, eventos globales, votaciones y leyes. */
export function openDecisions(socket: GameSocket, world: WorldModel, countryId: number | null) {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = '<div class="modal-box decisions" role="dialog" aria-label="Decisiones"></div>';
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.decisions')!;
  const close = () => {
    unsub();
    overlay.remove();
  };
  overlay.addEventListener('click', (e) => e.target === overlay && close());

  const fill = (text: string, e: GameEvent) => {
    const c = e.countryId !== null ? world.countries.get(e.countryId) : undefined;
    const p = e.province !== null ? world.provinces.get(e.province)?.name ?? 'la provincia' : 'la provincia';
    return text
      .replaceAll('{reino}', c?.name ?? 'el reino')
      .replaceAll('{rey}', c?.ruler ? `${c.ruler.title.toLowerCase()} ${c.ruler.name}` : 'el gobierno')
      .replaceAll('{provincia}', p);
  };

  const render = () => {
    const mine = world.events.filter((e) => e.countryId === countryId);
    const shared = world.events.filter((e) => e.countryId === null);
    const country = countryId !== null ? world.countries.get(countryId) : undefined;
    const laws = { ...DEFAULT_LAWS, ...(country?.laws ?? {}) };
    const card = (e: GameEvent) => {
      const def = EVENTS.find((d) => d.id === e.def)!;
      const chosen = def.scope === 'vote' ? (countryId !== null ? e.votes[countryId] : undefined) : e.choice;
      const votes = def.scope === 'vote' ? Object.values(e.votes) : [];
      return `<article class="ev-card scope-${def.scope}">
        <div class="ev-kind">${def.scope === 'country' ? 'Tu reino' : def.scope === 'global' ? 'Todos los reinos' : 'Votación de los reyes'}</div>
        <h3>${esc(fill(def.title, e))}</h3>
        <p>${esc(fill(def.text, e))}${e.note ? `<br><i>${esc(e.note)}</i>` : ""}</p>
        ${def.scope === 'global' ? `<p class="hint">Se sabrá qué trae al acabar el año.</p>` : `
        <div class="ev-options">${def.options.map((o) => `
          <button data-uid="${e.uid}" data-opt="${o.id}" class="${chosen === o.id ? 'on' : ''}" ${countryId === null ? 'disabled' : ''}>
            <b>${esc(e.labels?.[o.id] ?? o.label)}</b><small>${def.scope === 'vote' ? `${votes.filter((v) => v === o.id).length} votos` : ''}</small>
          </button>`).join('')}</div>
        <p class="hint">${def.scope === 'vote' ? 'Gana la opción más votada y se aplica a todos los reinos al acabar el año.' : chosen ? 'Puedes cambiar de idea hasta que acabe el año.' : 'Si no eliges, la corte elegirá la primera opción.'}</p>`}
      </article>`;
    };
    box.innerHTML = `
      <div class="re-head"><div class="hud-title">DECISIONES · AÑO ${world.turn.year}</div>${helpButton('sucesos')}<button class="close" aria-label="Cerrar">✕</button></div>
      <div class="ev-grid">${[...mine, ...shared].map(card).join('') || '<p class="hint">Este año no hay sucesos que decidir.</p>'}</div>
      ${country ? `<div class="hud-label">Leyes de ${esc(country.name)}</div>
      <p class="laws-ro">${(Object.keys(LAWS) as LawId[]).map((k) => `${LAWS[k].name}: <b>${(LAWS[k].options as readonly { id: string; name: string }[]).find((o) => o.id === laws[k])?.name ?? laws[k]}</b>`).join(' · ')}</p>
      <p class="hint">Para cambiar una ley, subir impuestos o publicar en la Gaceta, pídelo en tu <b>✍ Acción del turno</b>: el Máster lo resuelve.</p>` : ''}
      <p class="ev-msg hint"></p>`;
    box.querySelector('.close')!.addEventListener('click', close);
    const msg = box.querySelector<HTMLElement>('.ev-msg')!;
    box.querySelectorAll<HTMLButtonElement>('[data-uid]').forEach((b) =>
      b.addEventListener('click', async () => {
        try {
          await request(socket, 'events:choose', { uid: Number(b.dataset.uid), option: b.dataset.opt });
        } catch (err) {
          msg.textContent = (err as Error).message;
        }
      }),
    );
    box.querySelectorAll<HTMLButtonElement>('.press').forEach((b) =>
      b.addEventListener('click', async () => {
        const ta = box.querySelector<HTMLTextAreaElement>('.press-text')!;
        try {
          await request(socket, 'press:publish', { kind: b.dataset.kind as 'propaganda' | 'rumor', text: ta.value });
          ta.value = '';
          msg.textContent = 'Pagado. Saldrá en la Gaceta de este año.';
        } catch (err) {
          msg.textContent = (err as Error).message;
        }
      }),
    );
    box.querySelectorAll<HTMLButtonElement>('[data-law]').forEach((b) =>
      b.addEventListener('click', async () => {
        try {
          await request(socket, 'laws:set', { [b.dataset.law!]: b.dataset.val });
        } catch (err) {
          msg.textContent = (err as Error).message;
        }
      }),
    );
  };
  const unsub = world.on((e) => (e.type === 'events' || e.type === 'countries' || e.type === 'resolved') && render());
  render();
}
