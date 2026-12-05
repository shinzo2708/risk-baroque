// Épocas: las «Edades» que se cierran cada 10 años, con su crónica, su resumen
// y el cambio del mundo que elige el Máster. Todos las leen (desde la Historia
// del mapa); el Máster elige el cambio desde la Mesa.
import { EPOCH_CHANGES, type Epoch } from '@risk/shared';
import { esc, request, type GameSocket } from './net';
import { confirmIrreversible } from './confirm';

export function openEpochs(socket: GameSocket, admin = false) {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = '<div class="modal-box epochs" role="dialog" aria-label="Épocas"><p class="hint">Cargando…</p></div>';
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.epochs')!;
  const onChange = () => void load();
  socket.on('epoch:changed', onChange);
  const close = () => {
    socket.off('epoch:changed', onChange);
    overlay.remove();
  };
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  let msg = '';

  const load = async () => {
    let list: Epoch[];
    try {
      list = await request<Epoch[]>(socket, 'epoch:list');
    } catch (err) {
      box.innerHTML = `<p class="hint">${esc((err as Error).message)}</p>`;
      return;
    }
    box.innerHTML = `<div class="re-head"><div class="hud-title">📜 ÉPOCAS${admin ? ' (MÁSTER)' : ''}</div><button class="close" aria-label="Cerrar">✕</button></div>
      <p class="hint">Cada 10 años (1610, 1620…) se cierra una Edad: su nombre, su crónica y lo que pasó. Después el Máster elige qué cambia en el mundo.</p>
      ${admin ? '<div class="le-actions"><button class="ep-close">Cerrar la época ahora (hasta el año pasado)</button></div>' : ''}
      ${msg ? `<p class="sm-msg hint">${esc(msg)}</p>` : ''}
      <div class="ep-list">${list.map((e) => `<article class="ep">
        <h3>${esc(e.name)} <small>${e.from}–${e.to}</small></h3>
        <blockquote class="sm-treaty">${esc(e.chronicle)}</blockquote>
        <ul class="ep-sum">${e.summary.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
        <div class="hud-label">${e.status === 'aplicada' ? 'Lo que vino después' : admin ? 'Elige lo que viene' : 'El Máster elegirá entre'}</div>
        <div class="ep-props">${e.proposals.map((p) => {
          const d = EPOCH_CHANGES[p.kind];
          const on = e.chosen === p.kind;
          return `<div class="ep-prop ${on ? 'on' : e.status === 'aplicada' ? 'off' : ''}"><b>${d.icon} ${esc(d.title)}</b><p>${esc(p.text)}</p><small>${esc(d.effect)}</small>${admin && e.status === 'pendiente' ? `<button class="ep-choose" data-id="${e.id}" data-kind="${p.kind}">Elegir este</button>` : ''}${on ? '<span class="ep-chosen">✔ elegido</span>' : ''}</div>`;
        }).join('')}</div>
      </article>`).join('') || '<p class="hint">Todavía no se ha cerrado ninguna época: la primera se cierra al llegar a 1610.</p>'}</div>`;
    box.querySelector('.close')!.addEventListener('click', close);
    box.querySelector('.ep-close')?.addEventListener('click', async () => {
      try {
        await request(socket, 'master:epochClose');
        msg = 'Época cerrada: sale en la Gaceta del año y se anuncia en Discord.';
      } catch (err) {
        msg = (err as Error).message;
      }
      void load();
    });
    box.querySelectorAll<HTMLButtonElement>('.ep-choose').forEach((b) => b.addEventListener('click', () => {
      const d = EPOCH_CHANGES[b.dataset.kind as keyof typeof EPOCH_CHANGES];
      void confirmIrreversible({ title: `Elegir: ${d.title}`, lines: [d.effect, 'Se aplica ya a todos los reinos, sale en la Gaceta y se anuncia en Discord.'], ok: 'Elegir' }).then(async (ok) => {
        if (!ok) return;
        try {
          await request(socket, 'master:epochChoose', { id: Number(b.dataset.id), kind: b.dataset.kind! });
          msg = `Elegido: ${d.title}.`;
        } catch (err) {
          msg = (err as Error).message;
        }
        void load();
      });
    }));
  };
  void load();
}
