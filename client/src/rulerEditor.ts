import {
  AVATAR_PALETTE,
  AVATAR_PARTS,
  AVATAR_SIZE,
  AVATAR_VARIANT_NAMES,
  MAX_HEIRS,
  MAX_TRAITS,
  randomAvatar,
  RULER_TITLES,
  SKIN_TONES,
  TRAITS,
  type AvatarPart,
  type Country,
  type Ruler,
} from '@risk/shared';
import { animateAvatar, drawAvatar } from './avatar';
import { esc, request, type GameSocket } from './net';

/**
 * Ventana para crear y vestir al rey: retrato por capas con colores, retoque
 * píxel a píxel, datos del gobernante, rasgos y familia.
 */
export function openRulerEditor(socket: GameSocket, country: Country, onClose: () => void) {
  if (!country.ruler) return;
  const r: Ruler = structuredClone(country.ruler);
  const a = r.avatar;
  let mode: 'parts' | 'retouch' | 'data' = 'parts';
  let brush: string = '1';
  let paletteFor: AvatarPart | 'hair' | null = null;

  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = `
    <div class="modal-box ruler-editor" role="dialog" aria-label="Tu rey">
      <div class="re-head"><div class="hud-title">TU REY</div><button class="close" aria-label="Cerrar">✕</button></div>
      <div class="re-body">
        <div class="re-preview">
          <canvas class="avatar big" width="256" height="256"></canvas>
          <div class="re-caption"></div>
          <div class="seg re-tabs">
            <button data-mode="parts">Aspecto</button><button data-mode="retouch">Retoque</button><button data-mode="data">Datos y familia</button>
          </div>
        </div>
        <div class="re-panel"></div>
      </div>
      <div class="re-foot"><span class="re-msg"></span><button class="save">Guardar</button></div>
    </div>`;
  document.body.append(overlay);

  const preview = overlay.querySelector<HTMLCanvasElement>('canvas.avatar')!;
  const panel = overlay.querySelector<HTMLElement>('.re-panel')!;
  const msg = overlay.querySelector<HTMLElement>('.re-msg')!;
  const caption = overlay.querySelector<HTMLElement>('.re-caption')!;
  const stop = animateAvatar(preview, () => a, 4);
  const close = () => {
    stop();
    overlay.remove();
    onClose();
  };
  overlay.querySelector('.close')!.addEventListener('click', close);
  overlay.addEventListener('keydown', (e) => e.key === 'Escape' && close());

  const setCaption = () => (caption.textContent = `${r.title} ${r.name} · ${r.age} años`);
  setCaption();

  // Retoque: se pinta sobre el retrato grande.
  let painting = false;
  const paintAt = (ev: PointerEvent) => {
    if (mode !== 'retouch') return;
    const rect = preview.getBoundingClientRect();
    const x = Math.floor(((ev.clientX - rect.left) / rect.width) * AVATAR_SIZE);
    const y = Math.floor(((ev.clientY - rect.top) / rect.height) * AVATAR_SIZE);
    if (x < 0 || y < 0 || x >= AVATAR_SIZE || y >= AVATAR_SIZE) return;
    const i = y * AVATAR_SIZE + x;
    if (a.retouch[i] === brush) return;
    a.retouch = a.retouch.slice(0, i) + brush + a.retouch.slice(i + 1);
    drawAvatar(preview, a, 'idle0', 4);
  };
  preview.addEventListener('pointerdown', (ev) => {
    if (mode !== 'retouch') return;
    painting = true;
    preview.setPointerCapture(ev.pointerId);
    paintAt(ev);
  });
  preview.addEventListener('pointermove', (ev) => painting && paintAt(ev));
  preview.addEventListener('pointerup', () => (painting = false));

  const paletteHtml = (selected: number, only?: number[]) =>
    `<div class="avatar-palette">${(only ?? AVATAR_PALETTE.map((_, i) => i))
      .map((i) => `<button data-pal="${i}" class="${i === selected ? 'on' : ''}" style="background:${AVATAR_PALETTE[i]}" title="Color ${i + 1}"></button>`)
      .join('')}</div>`;

  const render = () => {
    overlay.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    preview.classList.toggle('painting', mode === 'retouch');
    if (mode === 'parts') renderParts();
    else if (mode === 'retouch') renderRetouch();
    else renderData();
  };

  const renderParts = () => {
    panel.innerHTML = `
      <div class="row"><button class="random">Al azar</button></div>
      <div class="parts">${AVATAR_PARTS.map((p) => `
        <div class="part">
          <span class="pname">${p.name}</span>
          <button data-prev="${p.id}" aria-label="Anterior">◀</button>
          <span class="pval">${AVATAR_VARIANT_NAMES[p.id][a.parts[p.id]]}</span>
          <button data-next="${p.id}" aria-label="Siguiente">▶</button>
          <button data-color="${p.id}" class="swatch" style="background:${AVATAR_PALETTE[a.colors[p.id]]}" title="${p.id === 'face' ? 'Tono de piel' : 'Color'}"></button>
        </div>
        ${paletteFor === p.id ? paletteHtml(a.colors[p.id], p.id === 'face' ? SKIN_TONES : undefined) : ''}`).join('')}
        <div class="part"><span class="pname">Color del pelo</span><span></span><span></span><span></span>
          <button data-color="hair" class="swatch" style="background:${AVATAR_PALETTE[a.hairColor]}"></button></div>
        ${paletteFor === 'hair' ? paletteHtml(a.hairColor) : ''}
      </div>`;
    panel.querySelector('.random')!.addEventListener('click', () => {
      const keep = a.retouch;
      Object.assign(a, randomAvatar(Math.random), { retouch: keep });
      renderParts();
    });
    const step = (part: AvatarPart, d: number) => {
      const n = AVATAR_PARTS.find((p) => p.id === part)!.count;
      a.parts[part] = (a.parts[part] + d + n) % n;
      renderParts();
    };
    panel.querySelectorAll<HTMLButtonElement>('[data-prev]').forEach((b) => b.addEventListener('click', () => step(b.dataset.prev as AvatarPart, -1)));
    panel.querySelectorAll<HTMLButtonElement>('[data-next]').forEach((b) => b.addEventListener('click', () => step(b.dataset.next as AvatarPart, 1)));
    panel.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.color as AvatarPart | 'hair';
        paletteFor = paletteFor === id ? null : id;
        renderParts();
      }),
    );
    panel.querySelectorAll<HTMLButtonElement>('[data-pal]').forEach((b) =>
      b.addEventListener('click', () => {
        const v = Number(b.dataset.pal);
        if (paletteFor === 'hair') a.hairColor = v;
        else if (paletteFor) a.colors[paletteFor] = v;
        paletteFor = null;
        renderParts();
      }),
    );
  };

  const renderRetouch = () => {
    panel.innerHTML = `
      <p class="hint">Pinta encima del retrato grande. El retoque se mantiene aunque cambies las piezas.</p>
      <div class="hud-label">Pincel</div>
      <div class="avatar-palette">${AVATAR_PALETTE.map((c, i) => {
        const ch = i.toString(32);
        return `<button data-brush="${ch}" class="${brush === ch ? 'on' : ''}" style="background:${c}"></button>`;
      }).join('')}</div>
      <div class="row">
        <button data-brush="." class="${brush === '.' ? 'on' : ''}">Goma (vuelve a la pieza)</button>
        <button data-brush="x" class="${brush === 'x' ? 'on' : ''}">Transparente</button>
      </div>
      <button class="clear danger">Borrar todo el retoque</button>`;
    panel.querySelectorAll<HTMLButtonElement>('[data-brush]').forEach((b) =>
      b.addEventListener('click', () => {
        brush = b.dataset.brush!;
        renderRetouch();
      }),
    );
    panel.querySelector('.clear')!.addEventListener('click', () => {
      a.retouch = '.'.repeat(AVATAR_SIZE * AVATAR_SIZE);
      drawAvatar(preview, a, 'idle0', 4);
    });
  };

  const renderData = () => {
    panel.innerHTML = `
      <div class="grid2">
        <label>Nombre <input id="re-name" maxlength="40" value="${esc(r.name)}"></label>
        <label>Título <select id="re-title">${RULER_TITLES.map((t) => `<option ${t === r.title ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>Edad <input id="re-age" type="number" min="14" max="110" value="${r.age}"></label>
      </div>
      <div class="hud-label">Rasgos (hasta ${MAX_TRAITS})</div>
      <div class="traits">${TRAITS.map((t) => `
        <label class="trait"><input type="checkbox" data-trait="${t.id}" ${r.traits.includes(t.id) ? 'checked' : ''}><b>${t.name}</b><small>${t.desc}</small></label>`).join('')}
      </div>
      <div class="hud-label">Consorte</div>
      <div class="grid2 member">
        <label>Nombre <input id="re-consort" maxlength="40" value="${esc(r.consort?.name ?? '')}" placeholder="Sin consorte"></label>
        <label>Edad <input id="re-consort-age" type="number" min="14" max="110" value="${r.consort?.age ?? 25}"></label>
      </div>
      <div class="hud-label">Herederos (${r.heirs.length}/${MAX_HEIRS})</div>
      <div class="heirs">${r.heirs.map((h, i) => `
        <div class="grid2 member">
          <label>Nombre <input data-heir-name="${i}" maxlength="40" value="${esc(h.name)}"></label>
          <label>Edad <span class="row"><input data-heir-age="${i}" type="number" min="0" max="110" value="${h.age}"><button data-heir-del="${i}" aria-label="Quitar">✕</button></span></label>
        </div>`).join('')}
      </div>
      <button class="add-heir" ${r.heirs.length >= MAX_HEIRS ? 'disabled' : ''}>Añadir heredero</button>`;
    const val = (sel: string) => panel.querySelector<HTMLInputElement>(sel)!.value;
    panel.querySelector('#re-name')!.addEventListener('input', () => { r.name = val('#re-name'); setCaption(); });
    panel.querySelector('#re-title')!.addEventListener('change', () => { r.title = val('#re-title'); setCaption(); });
    panel.querySelector('#re-age')!.addEventListener('change', () => { r.age = Math.max(14, Math.min(110, Number(val('#re-age')) || 30)); setCaption(); });
    panel.querySelectorAll<HTMLInputElement>('[data-trait]').forEach((cb) =>
      cb.addEventListener('change', () => {
        const id = cb.dataset.trait as Ruler['traits'][number];
        if (cb.checked) {
          if (r.traits.length >= MAX_TRAITS) {
            cb.checked = false;
            msg.textContent = `Como mucho ${MAX_TRAITS} rasgos.`;
            return;
          }
          r.traits.push(id);
        } else r.traits = r.traits.filter((t) => t !== id);
        msg.textContent = '';
      }),
    );
    const syncConsort = () => {
      const name = val('#re-consort').trim();
      r.consort = name ? { name, age: Math.max(14, Math.min(110, Number(val('#re-consort-age')) || 25)) } : null;
    };
    panel.querySelector('#re-consort')!.addEventListener('change', syncConsort);
    panel.querySelector('#re-consort-age')!.addEventListener('change', syncConsort);
    panel.querySelectorAll<HTMLInputElement>('[data-heir-name]').forEach((inp) =>
      inp.addEventListener('change', () => (r.heirs[Number(inp.dataset.heirName)].name = inp.value.trim() || 'Sin nombre')),
    );
    panel.querySelectorAll<HTMLInputElement>('[data-heir-age]').forEach((inp) =>
      inp.addEventListener('change', () => (r.heirs[Number(inp.dataset.heirAge)].age = Math.max(0, Math.min(110, Number(inp.value) || 0)))),
    );
    panel.querySelectorAll<HTMLButtonElement>('[data-heir-del]').forEach((b) =>
      b.addEventListener('click', () => {
        r.heirs.splice(Number(b.dataset.heirDel), 1);
        renderData();
      }),
    );
    panel.querySelector('.add-heir')!.addEventListener('click', () => {
      r.heirs.push({ name: 'Heredero', age: 5 });
      renderData();
    });
  };

  overlay.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) =>
    b.addEventListener('click', () => {
      mode = b.dataset.mode as typeof mode;
      paletteFor = null;
      render();
    }),
  );
  overlay.querySelector<HTMLButtonElement>('.save')!.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    msg.textContent = 'Guardando…';
    try {
      await request(socket, 'ruler:update', { countryId: country.id, ruler: r });
      msg.textContent = 'Guardado.';
    } catch (err) {
      msg.textContent = (err as Error).message;
    } finally {
      btn.disabled = false;
    }
  });
  render();
}
