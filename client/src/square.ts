import type { SquareMessage } from '@risk/shared';
import { request, type GameSocket } from './net';
import { flagCanvas } from './flag';

const KIND = { speech: 'Discurso', proclamation: 'Proclama', challenge: 'Reto' } as const;

/**
 * La plaza pública: lo que dicen los reyes en voz alta, firmado con su título
 * y su bandera. Discursos, proclamas y retos a otros reinos.
 */
export async function openSquare(socket: GameSocket, isKing: boolean) {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = `<div class="modal-box square" role="dialog" aria-label="Plaza pública">
      <div class="re-head"><div class="hud-title">LA PLAZA MAYOR</div><button class="close" aria-label="Cerrar">✕</button></div>
      <p class="hint">Lo que se dice aquí lo oyen todos los reinos. Habla como habla tu rey.</p>
      <div class="sq-feed"></div>
      ${isKing ? `<div class="sq-write">
        <select class="sq-kind" aria-label="Tipo"><option value="speech">Discurso</option><option value="proclamation">Proclama</option><option value="challenge">Reto</option></select>
        <textarea class="sq-text" maxlength="600" rows="2" placeholder="«¡Pueblos de los reinos! Hoy os hablo como…»"></textarea>
        <button class="sq-send">Proclamar</button>
      </div><p class="sq-msg hint"></p>` : '<p class="hint">Solo los reyes pueden hablar en la plaza.</p>'}
    </div>`;
  document.body.append(overlay);
  const feed = overlay.querySelector<HTMLElement>('.sq-feed')!;
  const add = (m: SquareMessage) => {
    const art = document.createElement('article');
    art.className = `sq-item kind-${m.kind}`;
    const head = document.createElement('div');
    head.className = 'sq-head';
    head.append(flagCanvas(m.flag, 1, 'flag mini'));
    const who = document.createElement('b');
    who.textContent = m.signature;
    const kind = document.createElement('span');
    kind.className = 'sq-kind-tag';
    kind.textContent = KIND[m.kind];
    head.append(who, kind);
    const p = document.createElement('p');
    p.textContent = m.text;
    art.append(head, p);
    feed.append(art);
    feed.scrollTop = feed.scrollHeight;
  };
  const onMsg = (m: SquareMessage) => add(m);
  socket.on('square:message', onMsg);
  const close = () => {
    socket.off('square:message', onMsg);
    overlay.remove();
  };
  overlay.querySelector('.close')!.addEventListener('click', close);
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  try {
    const list = await request<SquareMessage[]>(socket, 'square:history');
    if (!list.length) feed.innerHTML = '<p class="hint">Nadie ha hablado todavía. Sé el primero.</p>';
    for (const m of list) add(m);
  } catch {
    feed.innerHTML = '<p class="hint">No se pudo cargar la plaza.</p>';
  }
  const send = async () => {
    const ta = overlay.querySelector<HTMLTextAreaElement>('.sq-text')!;
    const kind = overlay.querySelector<HTMLSelectElement>('.sq-kind')!.value as SquareMessage['kind'];
    const msg = overlay.querySelector<HTMLElement>('.sq-msg')!;
    try {
      if (feed.querySelector('.hint')) feed.innerHTML = '';
      await request(socket, 'square:post', { kind, text: ta.value });
      ta.value = '';
      msg.textContent = '';
    } catch (err) {
      msg.textContent = (err as Error).message;
    }
  };
  overlay.querySelector('.sq-send')?.addEventListener('click', send);
}
