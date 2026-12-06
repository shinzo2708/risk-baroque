// «Lo urgente» de la Mesa: todo lo que espera al Máster, de lo más urgente a
// lo que puede esperar, con la recomendación de la IA (o de las reglas) y
// botones para decidir sin abrir cada ventana.
import { urgencyLevel, type InboxItem } from '@risk/shared';
import { esc, request, type GameSocket } from './net';

const VERDICT = {
  aprobar: { icon: '✓', name: 'Aprobar', cls: 'ok' },
  rechazar: { icon: '✗', name: 'Rechazar', cls: 'no' },
  revisar: { icon: '👁', name: 'Revisar', cls: 'look' },
} as const;

let filter: 'todo' | 'corte' | 'dios' | 'accion' = 'todo';

export function inboxHtml(items: InboxItem[] | null): string {
  if (!items) return '';
  const shown = items.filter((i) => filter === 'todo' || i.kind === filter);
  const count = (k: InboxItem['kind']) => items.filter((i) => i.kind === k).length;
  const urgent = items.filter((i) => i.urgency >= 75).length;
  const card = (i: InboxItem) => {
    const lvl = urgencyLevel(i.urgency);
    const v = VERDICT[i.advice.verdict];
    return `<article class="ib-item u-${lvl.min}" data-key="${esc(i.key)}">
      <div class="ib-top"><span class="ib-urg" title="Urgencia ${i.urgency} de 100: ${esc(i.urgencyWhy)}">${lvl.icon} ${lvl.name}</span><span class="ib-icon">${i.icon}</span><b>${esc(i.countryName)}</b><span class="ib-title">${esc(i.title)}</span></div>
      <p class="ib-text">${esc(i.text.length > 260 ? `${i.text.slice(0, 260)}…` : i.text)}</p>
      ${i.effects.length ? `<p class="ib-fx">Si lo apruebas: ${i.effects.map(esc).join(' · ')}</p>` : ''}
      <div class="ib-advice ${v.cls}"><span>${i.thinking ? '🧠 La IA lo está pensando… de momento, ' : i.advice.by === 'IA' ? '🧠 La IA recomienda' : '⚙ Las reglas recomiendan'}</span> <b>${v.icon} ${v.name}</b>: ${esc(i.advice.why)}</div>
      <div class="ib-actions">${i.kind === 'accion'
        ? `<button class="ib-open on" data-country="${i.id}">Abrir y resolver</button>`
        : `<button class="ib-yes ${i.advice.verdict === 'aprobar' ? 'on' : ''}">✓ Aprobar</button><button class="ib-no ${i.advice.verdict === 'rechazar' ? 'danger' : ''}">✗ Rechazar</button><button class="ib-more">Abrir con detalle</button>`}</div>
    </article>`;
  };
  return `<details class="ms-inbox" open><summary>🔥 Lo urgente · ${items.length ? `${items.length} cosas esperan${urgent ? `, ${urgent} urgente${urgent > 1 ? 's' : ''}` : ''}` : 'nada espera'}</summary>
    ${items.length ? `<div class="ib-filters">${([['todo', `Todo (${items.length})`], ['corte', `🏛 Corte (${count('corte')})`], ['dios', `✨ Dioses (${count('dios')})`], ['accion', `✍ Acciones (${count('accion')})`]] as const).map(([k, l]) => `<button data-ibf="${k}" class="${filter === k ? 'on' : ''}">${l}</button>`).join('')}
      ${items.some((i) => i.kind !== 'accion' && i.advice.verdict === 'aprobar') ? '<button class="ib-follow" title="Aprueba todo lo que la recomendación dice aprobar; lo demás se queda">✓ Seguir las recomendaciones de aprobar</button>' : ''}</div>` : ''}
    <div class="ib-list">${shown.map(card).join('') || '<p class="hint">Nada pendiente. Aquí aparece, de lo más urgente a lo que puede esperar, lo que piden las cortes, lo que quieren hacer los dioses y las acciones que la Mesa no supo resolver sola.</p>'}</div>
  </details>`;
}

export function bindInbox(box: HTMLElement, socket: GameSocket, items: InboxItem[] | null, h: { reload: () => void; rerender: () => void; openAction: (country: number) => void; openCourt: () => void; openDivine: () => void; msg: (t: string) => void }) {
  if (!items) return;
  box.querySelectorAll<HTMLButtonElement>('[data-ibf]').forEach((b) => b.addEventListener('click', () => {
    filter = b.dataset.ibf as typeof filter;
    h.rerender();
  }));
  const decide = async (i: InboxItem, ok: boolean) => {
    try {
      const r = i.kind === 'corte'
        ? await request<string>(socket, 'talk:decide', { id: i.id, status: ok ? 'approved' : 'rejected' })
        : (await request(socket, 'divine:decide', { id: i.id, status: ok ? 'approved' : 'rejected' }), ok ? 'Aprobado: los dioses actúan.' : 'Rechazado.');
      h.msg(typeof r === 'string' ? r : '');
    } catch (err) {
      h.msg((err as Error).message);
    }
  };
  box.querySelectorAll<HTMLElement>('.ib-item').forEach((el) => {
    const i = items.find((x) => x.key === el.dataset.key);
    if (!i) return;
    el.querySelector('.ib-yes')?.addEventListener('click', async () => {
      el.classList.add('gone');
      await decide(i, true);
      h.reload();
    });
    el.querySelector('.ib-no')?.addEventListener('click', async () => {
      el.classList.add('gone');
      await decide(i, false);
      h.reload();
    });
    el.querySelector('.ib-more')?.addEventListener('click', () => (i.kind === 'corte' ? h.openCourt() : h.openDivine()));
    el.querySelector('.ib-open')?.addEventListener('click', () => h.openAction(i.id));
  });
  box.querySelector('.ib-follow')?.addEventListener('click', async () => {
    const list = items.filter((i) => i.kind !== 'accion' && i.advice.verdict === 'aprobar');
    for (const i of list) await decide(i, true);
    h.msg(`Aprobadas ${list.length} según la recomendación.`);
    h.reload();
  });
}
