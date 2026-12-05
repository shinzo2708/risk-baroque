import type { TurnAction } from '@risk/shared';
import { helpButton } from './wiki';
import { request, type GameSocket } from './net';
import type { WorldModel } from './world';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Resultado narrado de una acción: localización, narración en cursiva y efectos. */
export function resultHtml(a: TurnAction): string {
  if (!a.result) return '';
  const r = a.result;
  return `<div class="ta-result">
    ${r.location ? `<div class="ta-loc"><b>Localización:</b> ${esc(r.location)}</div>` : ''}
    <div class="ta-narr">${r.narrative.split(/\n{2,}/).map((p) => `<p><i>${esc(p).replace(/\n/g, '<br>')}</i></p>`).join('')}</div>
    ${r.effectsText.length ? `<div class="ta-eff"><b>Efectos inmediatos</b><ul>${r.effectsText.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    ${r.communique ? `<div class="ta-comm"><b>COMUNICADO GLOBAL</b><p>${esc(r.communique)}</p></div>` : ''}
  </div>`;
}

/**
 * La acción del turno: el rey cuenta en texto libre qué hace su reino este año
 * (título + texto). El Máster la resuelve y el resultado llega al pasar el año.
 */
export async function openTurnAction(socket: GameSocket, world: WorldModel) {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = `<div class="modal-box turn-action" role="dialog" aria-label="Acción del turno"><p class="hint">Cargando…</p></div>`;
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.modal-box')!;
  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  let list: TurnAction[] = [];
  try {
    list = await request<TurnAction[]>(socket, 'action:mine');
  } catch (err) {
    box.innerHTML = `<p class="hint">${esc((err as Error).message)}</p>`;
    return;
  }
  const year = world.turn.year;
  const cur = list.find((a) => a.year === year);
  const past = list.filter((a) => a.year !== year);
  box.innerHTML = `
    <div class="re-head"><div class="hud-title">ACCIÓN DEL TURNO · AÑO DE GRACIA ${year}</div>${helpButton('accion')}<button class="close" aria-label="Cerrar">✕</button></div>
    <p class="hint">Cuenta con tus palabras qué hace tu reino este año: una reforma, una campaña, contratar mercenarios, una boda, una conspiración… El Máster lo lee, decide qué pasa y te lo narra cuando pase el año. Puedes cambiarla hasta entonces.</p>
    <label>Título <input class="ta-title" maxlength="90" placeholder="Ej.: Reforma del ejército y leva en las montañas" value="${esc(cur?.title ?? '')}"></label>
    <label>Qué hace tu reino <textarea class="ta-text" rows="9" maxlength="4000" placeholder="«Su Majestad convoca a las Cortes en la capital para…»">${esc(cur?.text ?? '')}</textarea></label>
    <div class="le-actions"><button class="ta-send on">${cur ? 'Guardar cambios' : 'Enviar al Máster'}</button><span class="ta-msg hint">${cur?.byCouncil ? '🗝 Como no escribiste tu acción, tu consejo escribió esta por ti. Puedes cambiarla hasta el cierre.' : cur ? 'Ya has enviado tu acción de este año.' : ''}</span></div>
    ${past.length ? `<div class="hud-label">Acciones de años pasados</div>${past
      .map((a) => `<details class="ta-past"><summary>Año ${a.year} · ${esc(a.title)}${a.result ? '' : ' (sin resolver)'}</summary><p class="ta-orig">${esc(a.text)}</p>${resultHtml(a)}</details>`)
      .join('')}` : ''}`;
  box.querySelector('.close')!.addEventListener('click', close);
  box.querySelector('.ta-send')!.addEventListener('click', async () => {
    const msg = box.querySelector<HTMLElement>('.ta-msg')!;
    try {
      await request(socket, 'action:set', { title: box.querySelector<HTMLInputElement>('.ta-title')!.value, text: box.querySelector<HTMLTextAreaElement>('.ta-text')!.value });
      msg.textContent = 'Enviada. El Máster la resolverá antes de que pase el año.';
      window.dispatchEvent(new Event('rb-action-sent'));
      box.querySelector('.ta-send')!.textContent = 'Guardar cambios';
    } catch (err) {
      msg.textContent = (err as Error).message;
    }
  });
}
