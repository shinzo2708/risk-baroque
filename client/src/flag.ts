import {
  FLAG_EMBLEMS,
  FLAG_H,
  FLAG_LEN,
  FLAG_PALETTE,
  FLAG_TEMPLATES,
  FLAG_W,
  makeFlag,
  type FlagDesign,
  type FlagTemplate,
} from '@risk/shared';

/** Dibuja una bandera 24×16 en un canvas, escalada a píxeles enteros. */
export function drawFlag(canvas: HTMLCanvasElement, flag: string, scale: number) {
  canvas.width = FLAG_W * scale;
  canvas.height = FLAG_H * scale;
  const ctx = canvas.getContext('2d')!;
  for (let i = 0; i < FLAG_LEN; i++) {
    ctx.fillStyle = FLAG_PALETTE[parseInt(flag[i] ?? '0', 16)] ?? '#000';
    ctx.fillRect((i % FLAG_W) * scale, Math.floor(i / FLAG_W) * scale, scale, scale);
  }
}

export function flagCanvas(flag: string, scale: number, className = 'flag'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.className = className;
  drawFlag(c, flag, scale);
  return c;
}

/**
 * Diseñador de banderas: plantilla + colores + emblema, y después retoque píxel
 * a píxel. `onSave` recibe la bandera final (384 caracteres hex).
 */
export function flagDesigner(initial: string, onSave: (flag: string) => Promise<boolean>, onChange?: (flag: string) => void): HTMLElement {
  const box = document.createElement('div');
  box.className = 'flag-designer';
  const design: FlagDesign = { template: 'h3', colors: [2, 4, 2], emblem: 'none', emblemColor: 0 };
  let flag = initial.split('');
  let brush = 0;
  let dirty = false;

  box.innerHTML = `
    <canvas class="flag big"></canvas>
    <div class="hud-label">1 · Plantilla</div>
    <div class="tpl-grid">${FLAG_TEMPLATES.map((t) => `<button data-tpl="${t.id}" title="${t.name}"><canvas class="flag tpl"></canvas></button>`).join('')}</div>
    <div class="hud-label">2 · Colores (fondo, segundo, tercero)</div>
    <div class="color-slots">${[0, 1, 2].map((s) => `<button data-slot="${s}" class="slot"></button>`).join('')}</div>
    <div class="hud-label">3 · Emblema</div>
    <div class="row wrap">
      <select class="emblem">${FLAG_EMBLEMS.map((e) => `<option value="${e.id}">${e.name}</option>`).join('')}</select>
      <button data-slot="e" class="slot" title="Color del emblema"></button>
    </div>
    <button class="apply">Aplicar plantilla</button>
    <div class="hud-label">4 · Retoque a píxel (elige color y pinta)</div>
    <div class="palette">${FLAG_PALETTE.map((col, i) => `<button data-color="${i}" style="background:${col}" title="Color ${i + 1}"></button>`).join('')}</div>
    <button class="save">Guardar bandera</button>`;

  const canvas = box.querySelector<HTMLCanvasElement>('canvas.big')!;
  const SCALE = 10;
  const redraw = () => drawFlag(canvas, flag.join(''), SCALE);
  redraw();

  // Miniaturas de plantillas con los colores elegidos.
  const drawTemplates = () =>
    box.querySelectorAll<HTMLButtonElement>('[data-tpl]').forEach((b) => {
      drawFlag(b.querySelector('canvas')!, makeFlag({ ...design, template: b.dataset.tpl as FlagTemplate, emblem: 'none' }), 2);
      b.classList.toggle('on', b.dataset.tpl === design.template);
    });

  // Ranura de color activa: la paleta se usa para ella hasta que pintas a mano.
  let activeSlot: string | null = null;
  const paintSlots = () =>
    box.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach((b) => {
      const s = b.dataset.slot!;
      const idx = s === 'e' ? design.emblemColor : design.colors[Number(s)];
      b.style.background = FLAG_PALETTE[idx];
      b.classList.toggle('on', s === activeSlot);
    });
  const paintPalette = () =>
    box.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((b) => b.classList.toggle('on', activeSlot === null && Number(b.dataset.color) === brush));

  drawTemplates();
  paintSlots();
  paintPalette();

  const saveBtn = box.querySelector<HTMLButtonElement>('.save')!;
  const markDirty = () => {
    onChange?.(flag.join(''));
    dirty = true;
    saveBtn.classList.add('armed');
  };

  box.querySelectorAll<HTMLButtonElement>('[data-tpl]').forEach((b) =>
    b.addEventListener('click', () => {
      design.template = b.dataset.tpl as FlagTemplate;
      flag = makeFlag(design).split('');
      redraw();
      drawTemplates();
      markDirty();
    }),
  );
  box.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach((b) =>
    b.addEventListener('click', () => {
      activeSlot = activeSlot === b.dataset.slot ? null : b.dataset.slot!;
      paintSlots();
      paintPalette();
    }),
  );
  box.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((b) =>
    b.addEventListener('click', () => {
      const i = Number(b.dataset.color);
      if (activeSlot !== null) {
        if (activeSlot === 'e') design.emblemColor = i;
        else design.colors[Number(activeSlot)] = i;
        activeSlot = null;
        paintSlots();
        drawTemplates();
      } else brush = i;
      paintPalette();
    }),
  );
  box.querySelector<HTMLSelectElement>('.emblem')!.addEventListener('change', (e) => {
    design.emblem = (e.target as HTMLSelectElement).value;
  });
  box.querySelector('.apply')!.addEventListener('click', () => {
    flag = makeFlag(design).split('');
    redraw();
    markDirty();
  });

  let drawing = false;
  const paintAt = (ev: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    const x = Math.floor(((ev.clientX - r.left) / r.width) * FLAG_W);
    const y = Math.floor(((ev.clientY - r.top) / r.height) * FLAG_H);
    if (x < 0 || y < 0 || x >= FLAG_W || y >= FLAG_H) return;
    const hex = brush.toString(16);
    if (flag[y * FLAG_W + x] === hex) return;
    flag[y * FLAG_W + x] = hex;
    redraw();
    markDirty();
  };
  canvas.addEventListener('pointerdown', (ev) => {
    drawing = true;
    canvas.setPointerCapture(ev.pointerId);
    paintAt(ev);
  });
  canvas.addEventListener('pointermove', (ev) => drawing && paintAt(ev));
  canvas.addEventListener('pointerup', () => (drawing = false));

  saveBtn.addEventListener('click', async () => {
    if (!dirty) return;
    saveBtn.disabled = true;
    const ok = await onSave(flag.join(''));
    saveBtn.disabled = false;
    if (ok) {
      dirty = false;
      saveBtn.classList.remove('armed');
    }
  });
  return box;
}
