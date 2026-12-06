// Paneles a gusto de cada uno: cualquier panel del mapa (ejércitos, ficha,
// reino) y cualquier ventana se puede mover arrastrando su título, cambiar de
// tamaño con la esquina y agrandar o achicar la letra con A− / A+. Se recuerda
// en este navegador.

const STORE = 'rb-panels';
type Saved = { w?: number; h?: number; x?: number; y?: number; z?: number };
let saved: Record<string, Saved> = {};
try {
  saved = JSON.parse(localStorage.getItem(STORE) ?? '{}');
} catch {
  saved = {};
}
const persist = () => {
  try {
    localStorage.setItem(STORE, JSON.stringify(saved));
  } catch {
    /* */
  }
};

/** Nombre estable del panel para recordar su tamaño. */
function keyOf(el: HTMLElement): string | null {
  for (const c of ['hud-orders', 'hud-left', 'hud-right', 'hud-gm']) if (el.classList.contains(c)) return c;
  if (el.classList.contains('modal-box')) {
    const other = [...el.classList].find((c) => c !== 'modal-box' && c !== 'master');
    return `modal:${other ?? (el.classList.contains('master') ? 'master' : 'box')}`;
  }
  return null;
}

const isModal = (el: HTMLElement) => el.classList.contains('modal-box');
/** Paneles pegados a la derecha: crecen hacia la izquierda (la esquina va a la izquierda). */
const rightAnchored = (el: HTMLElement) => !isModal(el) && !el.style.left && (el.classList.contains('hud-right') || el.classList.contains('hud-orders'));

function apply(el: HTMLElement) {
  const k = keyOf(el);
  if (!k) return;
  const s = saved[k];
  el.style.zoom = s?.z && s.z !== 1 ? String(s.z) : '';
  if (s?.w) el.style.setProperty('width', `${s.w}px`, 'important');
  if (s?.h) {
    const z = s.z ?? 1;
    const top = el.getBoundingClientRect().top;
    const h = isModal(el) ? s.h : Math.max(160, Math.min(s.h, (window.innerHeight - Math.max(0, top) - 8) / z));
    el.style.setProperty('height', `${h}px`, 'important');
    el.style.setProperty('max-height', `${h}px`, 'important');
  }
  if (!isModal(el) && s?.x !== undefined && s?.y !== undefined) {
    const x = Math.max(0, Math.min(window.innerWidth - 80, s.x));
    const y = Math.max(0, Math.min(window.innerHeight - 40, s.y));
    // Con «zoom», left y top también se agrandan: se dividen para que quede donde se soltó.
    const z = s.z ?? 1;
    el.style.setProperty('left', `${x / z}px`, 'important');
    el.style.setProperty('top', `${y / z}px`, 'important');
    el.style.setProperty('right', 'auto', 'important');
    el.style.setProperty('bottom', 'auto', 'important');
  }
}

/**
 * Una sola esquina y una sola botonera para todos los paneles: flotan sobre el
 * panel que tiene el ratón encima (así no se van con el scroll ni se pierden
 * cuando el panel se repinta).
 */
let current: HTMLElement | null = null;
let grip: HTMLElement;
let tools: HTMLElement;
let hideTimer = 0;

function place() {
  const el = current;
  if (!el || !el.isConnected || el.hidden || el.offsetParent === null) {
    grip.hidden = tools.hidden = true;
    current = null;
    return;
  }
  const r = el.getBoundingClientRect();
  grip.hidden = tools.hidden = false;
  const left = rightAnchored(el);
  grip.classList.toggle('left', left);
  grip.style.left = `${left ? r.left : r.right - 18}px`;
  grip.style.top = `${r.bottom - 18}px`;
  // Dentro del panel, arriba, dejando sitio para la ✕ de cerrar.
  tools.style.left = `${r.right - tools.offsetWidth - 50}px`;
  tools.style.top = `${r.top + 5}px`;
}

function setCurrent(el: HTMLElement | null) {
  window.clearTimeout(hideTimer);
  if (el) {
    current = el;
    place();
  } else hideTimer = window.setTimeout(() => {
    current = null;
    place();
  }, 600);
}

function mountHandles() {
  tools = document.createElement('div');
  tools.className = 'pz-tools';
  tools.hidden = true;
  tools.innerHTML = '<button class="pz-small" title="Letra más pequeña" aria-label="Letra más pequeña">A−</button><button class="pz-big" title="Letra más grande" aria-label="Letra más grande">A+</button><button class="pz-reset" title="Volver al tamaño y sitio de siempre" aria-label="Tamaño normal">⟲</button>';
  grip = document.createElement('div');
  grip.className = 'pz-grip';
  grip.hidden = true;
  grip.title = 'Arrastra para cambiar el tamaño';
  document.body.append(tools, grip);
  for (const h of [tools, grip]) {
    h.addEventListener('pointerenter', () => window.clearTimeout(hideTimer));
    h.addEventListener('pointerleave', () => setCurrent(null));
  }
  const zoomBy = (d: number) => {
    if (!current) return;
    const k = keyOf(current)!;
    const s = (saved[k] ??= {});
    s.z = Math.round(Math.max(0.7, Math.min(1.8, (s.z ?? 1) + d)) * 10) / 10;
    persist();
    apply(current);
    place();
  };
  tools.querySelector('.pz-small')!.addEventListener('click', () => zoomBy(-0.1));
  tools.querySelector('.pz-big')!.addEventListener('click', () => zoomBy(0.1));
  tools.querySelector('.pz-reset')!.addEventListener('click', () => {
    if (!current) return;
    delete saved[keyOf(current)!];
    persist();
    for (const p of ['width', 'height', 'max-height', 'left', 'top', 'right', 'bottom', 'zoom', 'translate']) current.style.removeProperty(p);
    place();
  });
  grip.addEventListener('pointerdown', (e) => {
    const el = current;
    if (!el) return;
    e.preventDefault();
    const k = keyOf(el)!;
    const z = Number(el.style.zoom) || 1;
    const r = el.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY;
    const w0 = r.width / z, h0 = r.height / z;
    grip.setPointerCapture(e.pointerId);
    el.classList.add('pz-active');
    const move = (ev: PointerEvent) => {
      const s = (saved[k] ??= {});
      // En las ventanas centradas, crecer por los dos lados: se duplica el gesto.
      const f = isModal(el) ? 2 : rightAnchored(el) ? -1 : 1;
      s.w = Math.round(Math.max(220, Math.min(window.innerWidth / z, w0 + ((ev.clientX - sx) * f) / z)));
      const room = isModal(el) ? window.innerHeight - 24 : window.innerHeight - el.getBoundingClientRect().top - 8;
      s.h = Math.round(Math.max(160, Math.min(room / z, h0 + ((ev.clientY - sy) * (isModal(el) ? 2 : 1)) / z)));
      apply(el);
      place();
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      el.classList.remove('pz-active');
      persist();
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up, { once: true });
    grip.addEventListener('pointercancel', up, { once: true });
  });
}

/** Arrastrar por el título: paneles del mapa (se recuerda) y ventanas (solo mientras está abierta). */
function startDrag(el: HTMLElement, e: PointerEvent) {
  const k = keyOf(el)!;
  const r = el.getBoundingClientRect();
  const sx = e.clientX, sy = e.clientY;
  const modal = isModal(el);
  const [tx0, ty0] = (el.style.translate || '0px 0px').split(' ').map((v) => parseFloat(v) || 0);
  el.classList.add('pz-active');
  const move = (ev: PointerEvent) => {
    const dx = ev.clientX - sx, dy = ev.clientY - sy;
    if (modal) {
      el.style.translate = `${tx0 + dx}px ${ty0 + dy}px`;
      place();
      return;
    }
    const s = (saved[k] ??= {});
    s.x = Math.round(r.left + dx);
    s.y = Math.round(r.top + dy);
    apply(el);
    place();
  };
  const up = () => {
    document.removeEventListener('pointermove', move);
    el.classList.remove('pz-active');
    if (!modal) persist();
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up, { once: true });
}

export function mountPanels() {
  mountHandles();
  document.addEventListener('pointerover', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest?.('.pz-grip, .pz-tools')) return;
    const el = t.closest?.<HTMLElement>('.hud-panel, .modal-box') ?? null;
    if (el && keyOf(el)) setCurrent(el);
    else if (current) setCurrent(null);
  });
  document.addEventListener('scroll', () => current && place(), true);
  window.setInterval(() => current && place(), 400);
  const seen = new WeakSet<HTMLElement>();
  const scan = () => {
    document.querySelectorAll<HTMLElement>('.hud-panel, .modal-box').forEach((el) => {
      if (!keyOf(el)) return;
      if (!seen.has(el)) {
        seen.add(el);
        apply(el);
      }
    });
  };
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      scan();
    });
  }).observe(document.body, { childList: true, subtree: true });
  scan();
  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    const head = t.closest<HTMLElement>('.re-head, .hud-title, .pz-handle');
    if (!head || t.closest('button, input, select, textarea, a, label')) return;
    const el = head.closest<HTMLElement>('.hud-panel, .modal-box');
    if (!el || !keyOf(el)) return;
    e.preventDefault();
    startDrag(el, e);
  });
  window.addEventListener('resize', () => document.querySelectorAll<HTMLElement>('.hud-panel').forEach(apply));
}
