// «¿Seguro?» antes de lo que no tiene vuelta atrás: una ventana que explica qué
// pasará, con el botón de aceptar en rojo y «Mejor no» con el foco.

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface ConfirmOpts {
  title: string;
  /** Qué pasará, en líneas cortas. */
  lines: string[];
  ok?: string;
  cancel?: string;
}

export function confirmIrreversible(o: ConfirmOpts): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal confirm-overlay';
    overlay.innerHTML = `<div class="modal-box confirm-box" role="alertdialog" aria-label="${esc(o.title)}">
      <div class="hud-title">⚠ ${esc(o.title)}</div>
      <ul class="cf-lines">${o.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      <p class="hint">No tiene vuelta atrás.</p>
      <div class="le-actions cf-actions"><button class="cf-no">${esc(o.cancel ?? 'Mejor no')}</button><button class="cf-ok danger">${esc(o.ok ?? 'Sí, hacerlo')}</button></div>
    </div>`;
    document.body.append(overlay);
    const done = (v: boolean) => {
      overlay.remove();
      document.removeEventListener('keydown', key, true);
      resolve(v);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        done(false);
      }
    };
    document.addEventListener('keydown', key, true);
    overlay.addEventListener('click', (e) => e.target === overlay && done(false));
    overlay.querySelector('.cf-no')!.addEventListener('click', () => done(false));
    overlay.querySelector('.cf-ok')!.addEventListener('click', () => done(true));
    overlay.querySelector<HTMLButtonElement>('.cf-no')!.focus();
  });
}
