import { DEFAULT_LAWS, describeEffect, EVENTS, LAWS, type GameEvent, type LawId } from '@risk/shared';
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
        <p>${esc(fill(def.text, e))}</p>
        ${def.scope === 'global' ? `<p class="hint">Efecto al acabar el año: ${esc(describeEffect(def.options[0].effect))}</p>` : `
        <div class="ev-options">${def.options.map((o) => `
          <button data-uid="${e.uid}" data-opt="${o.id}" class="${chosen === o.id ? 'on' : ''}" ${countryId === null ? 'disabled' : ''}>
            <b>${esc(o.label)}</b><small>${esc(describeEffect(o.effect))}${def.scope === 'vote' ? ` · ${votes.filter((v) => v === o.id).length} votos` : ''}</small>
          </button>`).join('')}</div>
        <p class="hint">${def.scope === 'vote' ? 'Gana la opción más votada y se aplica a todos los reinos al acabar el año.' : chosen ? 'Puedes cambiar de idea hasta que acabe el año.' : 'Si no eliges, la corte elegirá la primera opción.'}</p>`}
      </article>`;
    };
    box.innerHTML = `
      <div class="re-head"><div class="hud-title">DECISIONES · AÑO ${world.turn.year}</div><button class="close" aria-label="Cerrar">✕</button></div>
      <div class="ev-grid">${[...mine, ...shared].map(card).join('') || '<p class="hint">Este año no hay sucesos que decidir.</p>'}</div>
      ${country ? `<div class="hud-label">Leyes de ${esc(country.name)}</div>
      <div class="laws">${(Object.keys(LAWS) as LawId[]).map((k) => `
        <div class="law"><b>${LAWS[k].name}</b>${(LAWS[k].options as readonly { id: string; name: string; desc: string }[]).map((o) => `
          <button data-law="${k}" data-val="${o.id}" class="${laws[k] === o.id ? 'on' : ''}"><b>${o.name}</b><small>${esc(o.desc)}</small></button>`).join('')}</div>`).join('')}
      </div>
      <div class="hud-label">La imprenta</div>
      <p class="hint">Paga para que la próxima Gaceta publique tu comunicado (100 oro) o un rumor sin firma (150 oro), cierto o no. Como mucho 3 textos por año.</p>
      <textarea class="press-text" maxlength="280" rows="3" placeholder="Por ejemplo: «El reino vecino esconde un ejército en las montañas…»"></textarea>
      <div class="row"><button class="press" data-kind="propaganda">Publicar comunicado (100 oro)</button><button class="press" data-kind="rumor">Difundir rumor (150 oro)</button></div>` : ''}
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
