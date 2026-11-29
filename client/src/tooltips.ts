/**
 * Explicaciones al pasar el ratón (o al mantener pulsado en el móvil): todo
 * lo que tiene title muestra un cartel con estilo del juego en vez del
 * recuadro gris del navegador.
 */
export function mountTooltips() {
  const tip = document.createElement('div');
  tip.className = 'rb-tip';
  tip.hidden = true;
  document.body.append(tip);
  let current: HTMLElement | null = null;
  let timer = 0;
  const show = (el: HTMLElement, x: number, y: number) => {
    const text = el.dataset.tip ?? '';
    if (!text) return;
    tip.textContent = text;
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    tip.style.left = `${Math.max(6, Math.min(window.innerWidth - r.width - 6, x + 12))}px`;
    tip.style.top = `${y + 18 + r.height > window.innerHeight ? y - r.height - 10 : y + 18}px`;
  };
  const hide = () => {
    clearTimeout(timer);
    tip.hidden = true;
    current = null;
  };
  const adopt = (el: HTMLElement) => {
    // Se guarda el texto en data-tip y se quita el title (así no salen los dos).
    if (el.title) {
      el.dataset.tip = el.title;
      el.removeAttribute('title');
    }
  };
  document.addEventListener('pointerover', (e) => {
    const el = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[title], [data-tip]');
    if (!el || el === current) return;
    adopt(el);
    current = el;
    clearTimeout(timer);
    const { clientX, clientY } = e;
    timer = window.setTimeout(() => current === el && show(el, clientX, clientY), e.pointerType === 'touch' ? 450 : 250);
  });
  document.addEventListener('pointerout', (e) => {
    if (current && !current.contains(e.relatedTarget as Node)) hide();
  });
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') hide();
  });
  document.addEventListener('scroll', hide, true);
}
