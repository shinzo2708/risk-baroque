import {
  BUILDING_MAX,
  BUILDING_NAMES,
  BUILDINGS,
  CULTURES,
  EDGE_RIVER,
  EDGE_ROAD,
  edgeId,
  hasEdge,
  MAP_CELLS,
  MAP_H,
  MAP_W,
  RELIGIONS,
  TERRAINS,
  type PaintLayer,
  type PaintOp,
  type PublicUser,
  type WorldSnapshot,
} from '@risk/shared';
import type { MapController, MapScene } from './scenes/MapScene';
import type { WorldModel } from './world';
import { esc, request, type GameSocket } from './net';
import { flagCanvas, flagDesigner } from './flag';
import { mapModeBar } from './modes';
import { provinceInfoHtml } from './provinceInfo';
import { openRulerEditor } from './rulerEditor';
import { openGazette } from './gazette';

type Layer = 'terrain' | 'river' | 'road' | 'province' | 'country';
type Tool = 'brush' | 'fill' | 'pick' | 'select' | 'pan';

/** Una acción que se puede deshacer. */
type HistoryEntry =
  | { kind: 'paint'; layer: PaintLayer; value: number; prev: Map<number, number> }
  | { kind: 'assign'; countryId: number | null; prev: Map<number, number | null> };

const TOOL_NAMES: Record<Tool, string> = {
  brush: 'Pincel',
  fill: 'Cubo',
  pick: 'Cuentagotas',
  select: 'Seleccionar',
  pan: 'Mover',
};
const LAYER_NAMES: Record<Layer, string> = {
  terrain: 'Terreno',
  river: 'Ríos',
  road: 'Caminos',
  province: 'Provincias',
  country: 'Países',
};
const EDGE_TOOLS: Tool[] = ['brush', 'select', 'pan'];

/**
 * Editor de mundo del admin. Todo se edita en vivo: cada cambio va al servidor,
 * que lo guarda y lo reenvía a todos los conectados.
 */
export class WorldEditor implements MapController {
  private layer: Layer = 'terrain';
  private tool: Tool = 'brush';
  private size = 1;
  private terrainValue = 1;
  private provinceValue = 0;
  private countryValue: number | null = null;
  private edgeValue = 1;
  private selectedProvince: number | null = null;
  private selectedCountry: number | null = null;
  private tab: 'province' | 'country' = 'province';
  private users: PublicUser[] = [];

  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private stroke: HistoryEntry | null = null;
  private pending: PaintOp[] = [];
  private flushTimer: number | null = null;
  private strokeProvinces = new Set<number>();

  private root: HTMLElement;
  private left!: HTMLElement;
  private right!: HTMLElement;
  private info!: HTMLElement;
  private toast!: HTMLElement;
  private unsub: () => void;
  private keyHandler = (e: KeyboardEvent) => this.onKey(e);

  constructor(
    private socket: GameSocket,
    private world: WorldModel,
    private scene: () => MapScene | null,
    private onExit: () => void,
  ) {
    this.root = document.getElementById('hud')!;
    this.root.innerHTML = '';
    this.root.hidden = false;
    this.left = this.el('aside', 'hud-panel hud-left');
    this.right = this.el('aside', 'hud-panel hud-right');
    this.info = this.el('div', 'hud-info');
    this.toast = this.el('div', 'hud-toast');
    this.toast.hidden = true;
    this.root.append(this.left, this.right, this.info, this.toast, mapModeBar(scene));
    this.unsub = world.on((e) => {
      if (e.type === 'cells') return;
      // No repintar el panel derecho mientras se edita un campo (perdería el foco).
      if (!this.right.contains(document.activeElement) || e.type === 'snapshot') this.renderRight();
      this.renderLeft();
      if (this.selectedProvince && !world.provinces.has(this.selectedProvince)) this.select(null);
      else if (e.type === 'snapshot') this.scene()?.showSelection(this.selectedProvince);
    });
    window.addEventListener('keydown', this.keyHandler);
    this.renderLeft();
    this.renderRight();
    this.info.textContent = 'Rueda: zoom · Botón derecho o espacio + arrastrar: mover el mapa';
    request<PublicUser[]>(socket, 'users:list')
      .then((u) => {
        this.users = u;
        this.renderRight();
      })
      .catch(() => {});
  }

  destroy() {
    this.unsub();
    window.removeEventListener('keydown', this.keyHandler);
    this.root.innerHTML = '';
    this.root.hidden = true;
  }

  private el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = ''): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
  }

  private notify(msg: string, error = false) {
    this.toast.textContent = msg;
    this.toast.classList.toggle('err', error);
    this.toast.hidden = false;
    window.clearTimeout(Number(this.toast.dataset.t));
    this.toast.dataset.t = String(window.setTimeout(() => (this.toast.hidden = true), 3500));
  }

  private async act<T>(event: Parameters<typeof request>[1], ...args: unknown[]): Promise<T | undefined> {
    try {
      return await request<T>(this.socket, event, ...args);
    } catch (err) {
      this.notify((err as Error).message, true);
      return undefined;
    }
  }

  // --- MapController ---

  fetchGazette() {
    return request<import('@risk/shared').Gazette | null>(this.socket, 'gazette:get', {}).catch(() => null);
  }

  leftDragPans() {
    return this.tool === 'pan';
  }

  brushSize() {
    if (this.tool === 'pan') return 0;
    return this.tool === 'brush' && (this.layer === 'terrain' || this.layer === 'province') ? this.size : 1;
  }

  onHover(cell: number | null) {
    if (cell === null) return;
    const w = this.world;
    const p = w.provinces.get(w.provinceMap[cell]);
    const c = w.countryOfCell(cell);
    this.info.textContent =
      `(${cell % MAP_W}, ${Math.floor(cell / MAP_W)}) · ${TERRAINS[w.terrain[cell]]?.name ?? '?'}` +
      ` · ${p ? `${p.name} · ${p.population.toLocaleString('es-ES')} hab. · ${p.happiness} %` : 'sin provincia'}` +
      (c ? ` · ${c.name}` : '');
  }

  onCellDown(cell: number, sub: { fx: number; fy: number }) {
    switch (this.tool) {
      case 'pan':
        return;
      case 'pick':
        return this.pick(cell);
      case 'select':
        return this.selectAt(cell);
      case 'fill':
        if (this.layer === 'country') return this.assignAt(cell, true);
        return this.fill(cell);
      case 'brush':
        if (this.layer === 'country') {
          this.strokeProvinces.clear();
          this.stroke = { kind: 'assign', countryId: this.countryValue, prev: new Map() };
          return this.assignAt(cell, false);
        }
        this.stroke = { kind: 'paint', layer: this.paintLayer(), value: this.paintValue(), prev: new Map() };
        return this.isEdgeLayer() ? this.edgeAt(cell, sub) : this.brushAt(cell);
    }
  }

  onCellDrag(cell: number, sub: { fx: number; fy: number }) {
    if (this.tool !== 'brush' || !this.stroke) return;
    if (this.layer === 'country') this.assignAt(cell, false);
    else if (this.isEdgeLayer()) this.edgeAt(cell, sub);
    else this.brushAt(cell);
  }

  onCellUp() {
    if (!this.stroke) return;
    const s = this.stroke;
    this.stroke = null;
    if (s.kind === 'paint') this.flushPaint();
    else this.sendAssign(s);
    if (s.prev.size) {
      this.undoStack.push(s);
      if (this.undoStack.length > 100) this.undoStack.shift();
      this.redoStack = [];
      this.renderLeft();
    }
  }

  // --- herramientas ---

  private isEdgeLayer() {
    return this.layer === 'river' || this.layer === 'road';
  }

  private paintLayer(): PaintLayer {
    return this.layer === 'country' ? 'province' : this.layer;
  }

  private paintValue(): number {
    if (this.isEdgeLayer()) return this.edgeValue;
    return this.layer === 'terrain' ? this.terrainValue : this.provinceValue;
  }

  private getValue(layer: PaintLayer, i: number): number {
    if (layer === 'terrain') return this.world.terrain[i];
    if (layer === 'province') return this.world.provinceMap[i];
    return hasEdge(this.world.edges, layer === 'river' ? EDGE_RIVER : EDGE_ROAD, i) ? 1 : 0;
  }

  private brushAt(center: number) {
    const s = this.stroke;
    if (!s || s.kind !== 'paint') return;
    const r = Math.floor(this.size / 2);
    const cx = center % MAP_W, cy = Math.floor(center / MAP_W);
    const cells: number[] = [];
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) continue;
        const i = y * MAP_W + x;
        const v = this.getValue(s.layer, i);
        if (v === s.value) continue;
        if (!s.prev.has(i)) s.prev.set(i, v);
        cells.push(i);
      }
    }
    if (cells.length) this.queuePaint({ layer: s.layer, cells, value: s.value });
  }

  /** Ríos y caminos: se pinta el lado de la casilla más cercano al ratón. */
  private edgeAt(cell: number, sub: { fx: number; fy: number }) {
    const s = this.stroke;
    if (!s || s.kind !== 'paint') return;
    const x = cell % MAP_W, y = Math.floor(cell / MAP_W);
    const d = [sub.fx, 1 - sub.fx, sub.fy, 1 - sub.fy];
    const side = d.indexOf(Math.min(...d));
    let e = -1;
    if (side === 0 && x > 0) e = edgeId(cell - 1, 0);
    if (side === 1 && x < MAP_W - 1) e = edgeId(cell, 0);
    if (side === 2 && y > 0) e = edgeId(cell - MAP_W, 1);
    if (side === 3 && y < MAP_H - 1) e = edgeId(cell, 1);
    if (e < 0) return;
    const v = this.getValue(s.layer, e);
    if (v === s.value) return;
    if (!s.prev.has(e)) s.prev.set(e, v);
    this.queuePaint({ layer: s.layer, cells: [e], value: s.value });
  }

  private fill(start: number) {
    if (this.isEdgeLayer()) return;
    const layer = this.paintLayer();
    const value = this.paintValue();
    const target = this.getValue(layer, start);
    if (target === value) return;
    const prev = new Map<number, number>();
    const stack = [start];
    const seen = new Uint8Array(MAP_CELLS);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      prev.set(i, target);
      const x = i % MAP_W;
      for (const j of [x > 0 ? i - 1 : -1, x < MAP_W - 1 ? i + 1 : -1, i - MAP_W, i + MAP_W]) {
        if (j < 0 || j >= MAP_CELLS || seen[j] || this.getValue(layer, j) !== target) continue;
        seen[j] = 1;
        stack.push(j);
      }
    }
    this.queuePaint({ layer, cells: [...prev.keys()], value });
    this.flushPaint();
    this.undoStack.push({ kind: 'paint', layer, value, prev });
    this.redoStack = [];
    this.renderLeft();
  }

  private pick(cell: number) {
    if (this.layer === 'terrain') this.terrainValue = this.world.terrain[cell];
    else if (this.layer === 'province') this.provinceValue = this.world.provinceMap[cell];
    else if (this.layer === 'country') this.countryValue = this.world.countryOfCell(cell)?.id ?? null;
    this.tool = 'brush';
    this.renderLeft();
  }

  private selectAt(cell: number) {
    const pid = this.world.provinceMap[cell];
    if (this.layer === 'country') {
      const c = this.world.countryOfCell(cell);
      if (c) {
        this.selectedCountry = c.id;
        this.tab = 'country';
      }
    }
    this.select(pid || null);
  }

  select(pid: number | null) {
    this.selectedProvince = pid;
    if (pid && this.layer !== 'country') this.tab = 'province';
    this.scene()?.showSelection(pid);
    this.renderRight();
  }

  private assignAt(cell: number, single: boolean) {
    const pid = this.world.provinceMap[cell];
    if (!pid) return;
    const prov = this.world.provinces.get(pid);
    if (!prov || prov.countryId === this.countryValue) return;
    if (single) {
      const entry: HistoryEntry = { kind: 'assign', countryId: this.countryValue, prev: new Map([[pid, prov.countryId]]) };
      this.sendAssign(entry);
      this.undoStack.push(entry);
      this.redoStack = [];
      this.renderLeft();
      return;
    }
    const s = this.stroke;
    if (!s || s.kind !== 'assign' || this.strokeProvinces.has(pid)) return;
    this.strokeProvinces.add(pid);
    s.prev.set(pid, prov.countryId);
    // Vista previa local inmediata; el servidor confirma al soltar.
    prov.countryId = this.countryValue;
    this.world.setProvinces([...this.world.provinces.values()]);
  }

  private sendAssign(entry: Extract<HistoryEntry, { kind: 'assign' }>) {
    if (!entry.prev.size) return;
    void this.act('province:assign', { ids: [...entry.prev.keys()], countryId: entry.countryId });
  }

  /** Aplica en local al momento y envía al servidor en lotes (cada 60 ms). */
  private queuePaint(op: PaintOp) {
    this.world.applyPaint(op);
    this.pending.push(op);
    if (this.flushTimer === null) this.flushTimer = window.setTimeout(() => this.flushPaint(), 60);
  }

  private flushPaint() {
    if (this.flushTimer !== null) {
      window.clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (!this.pending.length) return;
    const ops = this.pending;
    this.pending = [];
    request(this.socket, 'world:paint', ops).catch(async (err: Error) => {
      this.notify(`${err.message} Recargo el mapa.`, true);
      const snap = await request<WorldSnapshot>(this.socket, 'world:get').catch(() => null);
      if (snap) this.world.loadSnapshot(snap);
    });
  }

  private undo(redo = false) {
    const from = redo ? this.redoStack : this.undoStack;
    const to = redo ? this.undoStack : this.redoStack;
    const e = from.pop();
    if (!e) return;
    if (e.kind === 'paint') {
      if (redo) {
        this.queuePaint({ layer: e.layer, cells: [...e.prev.keys()], value: e.value });
      } else {
        const byValue = new Map<number, number[]>();
        for (const [cell, v] of e.prev) (byValue.get(v) ?? byValue.set(v, []).get(v)!).push(cell);
        for (const [v, cells] of byValue) this.queuePaint({ layer: e.layer, cells, value: v });
      }
      this.flushPaint();
    } else if (redo) {
      void this.act('province:assign', { ids: [...e.prev.keys()], countryId: e.countryId });
    } else {
      const byCountry = new Map<number | null, number[]>();
      for (const [pid, c] of e.prev) (byCountry.get(c) ?? byCountry.set(c, []).get(c)!).push(pid);
      for (const [c, ids] of byCountry) void this.act('province:assign', { ids, countryId: c });
    }
    to.push(e);
    this.renderLeft();
  }

  private onKey(e: KeyboardEvent) {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      this.undo(e.shiftKey);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      this.undo(true);
    }
  }

  // --- panel izquierdo: capas, herramientas, generación ---

  private renderLeft() {
    const w = this.world;
    const L = this.left;
    const tools = this.isEdgeLayer() ? EDGE_TOOLS : (Object.keys(TOOL_NAMES) as Tool[]);
    if (!tools.includes(this.tool)) this.tool = 'brush';
    L.innerHTML = `
      <div class="hud-title">EDITOR DE MUNDO</div>
      <div class="hud-label">Capa</div>
      <div class="seg wrap" id="ed-layers">${(Object.keys(LAYER_NAMES) as Layer[])
        .map((l) => `<button data-layer="${l}" class="${l === this.layer ? 'on' : ''}">${LAYER_NAMES[l]}</button>`)
        .join('')}</div>
      <div class="hud-label">Herramienta</div>
      <div class="seg wrap" id="ed-tools">${tools
        .map((t) => `<button data-tool="${t}" class="${t === this.tool ? 'on' : ''}">${TOOL_NAMES[t]}</button>`)
        .join('')}</div>
      ${this.layer === 'terrain' || this.layer === 'province' ? `
      <div class="hud-label">Tamaño del pincel</div>
      <div class="seg" id="ed-sizes">${[1, 3, 5, 9].map((s) => `<button data-size="${s}" class="${s === this.size ? 'on' : ''}">${s}</button>`).join('')}</div>` : ''}
      <div id="ed-context"></div>
      <div class="row">
        <button id="ed-undo" ${this.undoStack.length ? '' : 'disabled'} title="Ctrl+Z">Deshacer</button>
        <button id="ed-redo" ${this.redoStack.length ? '' : 'disabled'} title="Ctrl+Y">Rehacer</button>
      </div>
      <label class="check"><input type="checkbox" id="ed-started" ${w.meta.started ? 'checked' : ''}> Partida empezada</label>
      <p class="hint">Antes de empezar, los reyes eligen capital gratis. Después, trasladarla cuesta oro y contento.</p>
      ${w.meta.started ? `
      <div class="hud-label">Año ${w.turn.year}</div>
      <p class="hint">${w.turn.ready.length}/${[...w.countries.values()].filter((c) => c.ownerId).length} reyes listos. El año pasa cuando todos están listos o se acaba el plazo.</p>
      <div class="row"><label>Plazo por año (min; 1440 = 24 h, el valor por defecto) <input id="ed-deadline" type="number" min="0" max="43200" value="${w.turn.deadlineMinutes}"></label></div>
      <div class="row"><button id="ed-advance" class="danger">Pasar el año ya</button><button id="ed-gazette">Gaceta</button></div>` : ''}
      <details class="gen">
        <summary>Generar mundo</summary>
        <label>Semilla <input id="ed-seed" type="number" min="0" value="${Math.floor(Math.random() * 100000)}"></label>
        <label>Nº de provincias <input id="ed-count" type="number" min="1" max="4000" value="${Math.max(1, w.provinces.size || 240)}"></label>
        <label>Nº de países <input id="ed-countries" type="number" min="0" max="64" value="${Math.max(2, w.countries.size || 8)}"></label>
        <button id="ed-gen-terrain" class="danger">Mundo nuevo (terreno, provincias y países)</button>
        <button id="ed-gen-prov" class="danger">Solo provincias nuevas</button>
        <p class="hint">No se puede deshacer. "Mundo nuevo" crea ese número de países equilibrados, listos para el sorteo, y borra los que hubiera (con 0 países los conserva sin provincias). "Solo provincias" deja los países sin provincias.</p>
      </details>
      <details class="gen">
        <summary>Importar mapa de Azgaar</summary>
        <p class="hint">Crea el mapa en <a href="https://azgaar.github.io/Fantasy-Map-Generator/" target="_blank" rel="noopener">Azgaar's Fantasy Map Generator</a>, expórtalo con Export → "Full JSON" y súbelo aquí.</p>
        <input id="ed-azgaar-file" type="file" accept=".json,application/json">
        <label class="check"><input type="checkbox" id="ed-azgaar-countries" checked> Crear un país por cada estado</label>
        <button id="ed-azgaar" class="danger">Importar (sustituye el mapa)</button>
      </details>
      <button id="ed-exit" class="exit">Volver a la sala</button>`;

    const ctx = L.querySelector<HTMLElement>('#ed-context')!;
    if (this.layer === 'terrain') {
      ctx.innerHTML = `<div class="hud-label">Terreno</div><div class="swatches">${TERRAINS.map(
        (t) => `<button data-terrain="${t.id}" class="sw ${t.id === this.terrainValue ? 'on' : ''}" title="${t.name}"><i style="background:${t.color}"></i>${t.name}</button>`,
      ).join('')}</div>`;
    } else if (this.isEdgeLayer()) {
      const what = this.layer === 'river' ? 'río' : 'camino';
      ctx.innerHTML = `<div class="hud-label">Pincel</div>
        <div class="seg"><button data-edge="1" class="${this.edgeValue === 1 ? 'on' : ''}">Poner ${what}</button><button data-edge="0" class="${this.edgeValue === 0 ? 'on' : ''}">Quitar</button></div>
        <p class="hint">${this.layer === 'river'
          ? 'Arrastra por el borde entre casillas. Cruzar un río cuesta movimiento y da defensa (fase 4).'
          : 'Arrastra de casilla en casilla. Los caminos abaratan el movimiento (fase 4).'}</p>`;
    } else if (this.layer === 'province') {
      const cur = w.provinces.get(this.provinceValue);
      ctx.innerHTML = `<div class="hud-label">Pintar con</div>
        <select id="ed-prov-value">
          <option value="0" ${this.provinceValue === 0 ? 'selected' : ''}>— Sin provincia (borrar)</option>
          ${[...w.provinces.values()].sort((a, b) => a.name.localeCompare(b.name)).map(
            (p) => `<option value="${p.id}" ${p.id === this.provinceValue ? 'selected' : ''}>${esc(p.name)}</option>`,
          ).join('')}
        </select>
        <div class="row"><button id="ed-prov-new">Nueva provincia</button>${cur ? '<button id="ed-prov-edit">Ver datos</button>' : ''}</div>`;
    } else {
      ctx.innerHTML = `<div class="hud-label">Asignar provincias a</div>
        <select id="ed-country-value">
          <option value="" ${this.countryValue === null ? 'selected' : ''}>— Ningún país</option>
          ${[...w.countries.values()].map(
            (c) => `<option value="${c.id}" ${c.id === this.countryValue ? 'selected' : ''}>${esc(c.name)}</option>`,
          ).join('')}
        </select>
        <p class="hint">Pincel: arrastra sobre las provincias. Cubo: una provincia por clic.</p>`;
    }

    L.querySelectorAll<HTMLButtonElement>('[data-layer]').forEach((b) =>
      b.addEventListener('click', () => {
        this.layer = b.dataset.layer as Layer;
        if (this.layer === 'country') this.tab = 'country';
        this.renderLeft();
        this.renderRight();
        this.scene()?.refreshCursor();
      }),
    );
    L.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) =>
      b.addEventListener('click', () => {
        this.tool = b.dataset.tool as Tool;
        this.renderLeft();
        this.scene()?.refreshCursor();
      }),
    );
    L.querySelectorAll<HTMLButtonElement>('[data-size]').forEach((b) =>
      b.addEventListener('click', () => {
        this.size = Number(b.dataset.size);
        this.renderLeft();
        this.scene()?.refreshCursor();
      }),
    );
    L.querySelectorAll<HTMLButtonElement>('[data-edge]').forEach((b) =>
      b.addEventListener('click', () => {
        this.edgeValue = Number(b.dataset.edge);
        this.tool = 'brush';
        this.renderLeft();
      }),
    );
    L.querySelectorAll<HTMLButtonElement>('[data-terrain]').forEach((b) =>
      b.addEventListener('click', () => {
        this.terrainValue = Number(b.dataset.terrain);
        if (this.tool !== 'fill') this.tool = 'brush';
        this.renderLeft();
      }),
    );
    L.querySelector<HTMLSelectElement>('#ed-prov-value')?.addEventListener('change', (e) => {
      this.provinceValue = Number((e.target as HTMLSelectElement).value);
      this.renderLeft();
    });
    L.querySelector('#ed-prov-new')?.addEventListener('click', async () => {
      const id = await this.act<number>('province:create');
      if (id) {
        this.provinceValue = id;
        this.tool = 'brush';
        this.select(id);
        this.notify('Provincia creada. Píntala en el mapa.');
      }
    });
    L.querySelector('#ed-prov-edit')?.addEventListener('click', () => {
      this.tab = 'province';
      this.select(this.provinceValue);
      const area = this.world.areas.get(this.provinceValue);
      if (area) this.scene()?.focusCell(area.anchor);
    });
    L.querySelector<HTMLSelectElement>('#ed-country-value')?.addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      this.countryValue = v ? Number(v) : null;
    });
    L.querySelector<HTMLInputElement>('#ed-started')!.addEventListener('change', (e) => {
      void this.act('world:setMeta', { started: (e.target as HTMLInputElement).checked });
    });
    L.querySelector<HTMLInputElement>('#ed-deadline')?.addEventListener('change', (e) =>
      this.act('turn:setDeadline', { minutes: Math.max(0, Math.round(Number((e.target as HTMLInputElement).value) || 0)) }),
    );
    const adv = L.querySelector<HTMLButtonElement>('#ed-advance');
    if (adv) this.confirmButton(adv, async () => void (await this.act('turn:advance')));
    L.querySelector('#ed-gazette')?.addEventListener('click', () => openGazette(this.socket));
    L.querySelector('#ed-undo')?.addEventListener('click', () => this.undo());
    L.querySelector('#ed-redo')?.addEventListener('click', () => this.undo(true));
    this.confirmButton(L.querySelector('#ed-gen-terrain')!, async () => {
      const seed = Number(L.querySelector<HTMLInputElement>('#ed-seed')!.value) || 0;
      const count = Number(L.querySelector<HTMLInputElement>('#ed-count')!.value) || 240;
      const countries = Math.max(0, Math.min(64, Number(L.querySelector<HTMLInputElement>('#ed-countries')!.value) || 0));
      await this.act('world:generateTerrain', { seed, count, countries });
      this.clearHistory();
      this.select(null);
      this.notify('Mundo nuevo generado.');
    });
    this.confirmButton(L.querySelector('#ed-gen-prov')!, async () => {
      const seed = Number(L.querySelector<HTMLInputElement>('#ed-seed')!.value) || 0;
      const count = Number(L.querySelector<HTMLInputElement>('#ed-count')!.value) || 240;
      await this.act('world:generateProvinces', { count, seed });
      this.clearHistory();
      this.select(null);
      this.notify('Provincias generadas.');
    });
    this.confirmButton(L.querySelector('#ed-azgaar')!, async () => {
      const file = L.querySelector<HTMLInputElement>('#ed-azgaar-file')!.files?.[0];
      if (!file) return this.notify('Elige primero el archivo .json de Azgaar.', true);
      const countries = L.querySelector<HTMLInputElement>('#ed-azgaar-countries')!.checked ? '1' : '0';
      this.notify(`Subiendo ${(file.size / 1e6).toFixed(1)} MB…`);
      try {
        const res = await fetch(`/api/admin/import-azgaar?countries=${countries}`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: file,
        });
        const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; summary?: string; countries?: number };
        if (!res.ok || !body.ok) throw new Error(body.error || `Error ${res.status}`);
        this.clearHistory();
        this.select(null);
        this.notify(`Importado ${body.summary} Países creados: ${body.countries}.`);
      } catch (err) {
        this.notify(`No se pudo importar: ${(err as Error).message}`, true);
      }
    });
    L.querySelector('#ed-exit')!.addEventListener('click', () => this.onExit());
  }

  private clearHistory() {
    this.undoStack = [];
    this.redoStack = [];
    this.renderLeft();
  }

  /** Botón que pide un segundo clic para confirmar (no hay diálogos del navegador). */
  private confirmButton(btn: HTMLButtonElement, run: () => Promise<void> | void) {
    const label = btn.textContent ?? '';
    let armed = false;
    let timer = 0;
    btn.addEventListener('click', async () => {
      if (!armed) {
        armed = true;
        btn.textContent = '¿Seguro? Pulsa otra vez';
        btn.classList.add('armed');
        timer = window.setTimeout(() => {
          armed = false;
          btn.textContent = label;
          btn.classList.remove('armed');
        }, 4000);
        return;
      }
      window.clearTimeout(timer);
      armed = false;
      btn.textContent = label;
      btn.classList.remove('armed');
      btn.disabled = true;
      try {
        await run();
      } finally {
        btn.disabled = false;
      }
    });
  }

  // --- panel derecho: provincia seleccionada y países ---

  private renderRight() {
    const R = this.right;
    R.innerHTML = `<div class="seg tabs">
        <button data-tab="province" class="${this.tab === 'province' ? 'on' : ''}">Provincia</button>
        <button data-tab="country" class="${this.tab === 'country' ? 'on' : ''}">Países (${this.world.countries.size})</button>
      </div><div id="ed-tab"></div>`;
    R.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        this.tab = b.dataset.tab as 'province' | 'country';
        this.renderRight();
      }),
    );
    const body = R.querySelector<HTMLElement>('#ed-tab')!;
    if (this.tab === 'province') this.renderProvinceTab(body);
    else this.renderCountryTab(body);
  }

  private renderProvinceTab(body: HTMLElement) {
    const w = this.world;
    const p = this.selectedProvince ? w.provinces.get(this.selectedProvince) : undefined;
    if (!p) {
      body.innerHTML = `<p class="hint">Usa <b>Seleccionar</b> y haz clic en una provincia del mapa para editarla.</p>
        <p class="hint">${w.provinces.size} provincias en el mundo.</p>`;
      return;
    }
    const others = [...w.provinces.values()].filter((o) => o.id !== p.id).sort((a, b) => a.name.localeCompare(b.name));
    body.innerHTML = `
      ${provinceInfoHtml(w, p)}
      <details open class="edit"><summary>Editar datos</summary>
      <label>Nombre <input id="pv-name" maxlength="40" value="${esc(p.name)}"></label>
      <label>Ciudad <input id="pv-city" maxlength="40" value="${esc(p.city)}"></label>
      <div class="grid2">
        <label>Población <input id="pv-pop" type="number" min="0" max="2000000" step="100" value="${p.population}"></label>
        <label>Contento % <input id="pv-happy" type="number" min="0" max="100" value="${p.happiness}"></label>
        <label>Desarrollo <input id="pv-dev" type="number" min="1" max="10" value="${p.development}"></label>
        <label>País <select id="pv-country">
          <option value="">— Ninguno</option>
          ${[...w.countries.values()].map((c) => `<option value="${c.id}" ${c.id === p.countryId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select></label>
        <label>Cultura <select id="pv-culture">${CULTURES.map((c) => `<option value="${c.id}" ${c.id === p.culture ? 'selected' : ''}>${c.name}</option>`).join('')}</select></label>
        <label>Religión <select id="pv-religion">${RELIGIONS.map((c) => `<option value="${c.id}" ${c.id === p.religion ? 'selected' : ''}>${c.name}</option>`).join('')}</select></label>
        ${BUILDINGS.map((b) => `<label>${BUILDING_NAMES[b]} <select data-building="${b}">${Array.from({ length: BUILDING_MAX + 1 }, (_, n) => `<option value="${n}" ${n === p.buildings[b] ? 'selected' : ''}>${n === 0 ? 'No' : `Nivel ${n}`}</option>`).join('')}</select></label>`).join('')}
      </div>
      </details>
      <div class="row"><button id="pv-paint">Pintar con esta</button><button id="pv-split">Dividir en dos</button></div>
      <label>Fusionar con <select id="pv-merge-with">
        ${others.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}
      </select></label>
      <button id="pv-merge" ${others.length ? '' : 'disabled'}>Fusionar (la otra desaparece)</button>
      <button id="pv-delete" class="danger">Borrar provincia</button>`;

    const save = (patch: Record<string, unknown>) => this.act('province:update', { id: p.id, ...patch });
    const num = (sel: string, key: string, min: number, max: number) =>
      body.querySelector<HTMLInputElement>(sel)!.addEventListener('change', (e) => {
        const v = Math.max(min, Math.min(max, Math.round(Number((e.target as HTMLInputElement).value) || 0)));
        void save({ [key]: v });
      });
    body.querySelector<HTMLInputElement>('#pv-name')!.addEventListener('change', (e) => save({ name: (e.target as HTMLInputElement).value }));
    body.querySelector<HTMLInputElement>('#pv-city')!.addEventListener('change', (e) =>
      this.act('province:rename', { id: p.id, city: (e.target as HTMLInputElement).value }),
    );
    num('#pv-pop', 'population', 0, 2_000_000);
    num('#pv-happy', 'happiness', 0, 100);
    num('#pv-dev', 'development', 1, 10);
    body.querySelector<HTMLSelectElement>('#pv-country')!.addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      void save({ countryId: v ? Number(v) : null });
    });
    body.querySelector<HTMLSelectElement>('#pv-culture')!.addEventListener('change', (e) => save({ culture: (e.target as HTMLSelectElement).value }));
    body.querySelector<HTMLSelectElement>('#pv-religion')!.addEventListener('change', (e) => save({ religion: (e.target as HTMLSelectElement).value }));
    body.querySelectorAll<HTMLSelectElement>('[data-building]').forEach((s) =>
      s.addEventListener('change', () => save({ buildings: { [s.dataset.building!]: Number(s.value) } })),
    );
    body.querySelector('#pv-paint')!.addEventListener('click', () => {
      this.layer = 'province';
      this.tool = 'brush';
      this.provinceValue = p.id;
      this.renderLeft();
    });
    body.querySelector('#pv-split')!.addEventListener('click', async () => {
      const id = await this.act<number>('province:split', { id: p.id });
      if (id) this.notify('Provincia dividida. La nueva mitad termina en "II".');
    });
    this.confirmButton(body.querySelector('#pv-merge')!, async () => {
      const remove = Number(body.querySelector<HTMLSelectElement>('#pv-merge-with')!.value);
      if (remove) await this.act('province:merge', { keep: p.id, remove });
    });
    this.confirmButton(body.querySelector('#pv-delete')!, async () => {
      await this.act('province:delete', { id: p.id });
      this.select(null);
    });
  }

  private renderCountryTab(body: HTMLElement) {
    const w = this.world;
    const list = [...w.countries.values()];
    const c = this.selectedCountry ? w.countries.get(this.selectedCountry) : undefined;
    body.innerHTML = `<ul class="countries" id="ct-list"></ul><button id="ct-new">Nuevo país</button><div id="ct-edit"></div>`;
    const ul = body.querySelector<HTMLUListElement>('#ct-list')!;
    for (const k of list) {
      const li = document.createElement('li');
      li.className = k.id === c?.id ? 'on' : '';
      li.append(flagCanvas(k.flag, 1, 'flag mini'));
      const name = document.createElement('span');
      name.textContent = k.name;
      const sw = document.createElement('i');
      sw.style.background = k.color;
      const provs = [...w.provinces.values()].filter((p) => p.countryId === k.id).length;
      const n = document.createElement('small');
      n.textContent = `${provs} prov.`;
      li.append(sw, name, n);
      li.addEventListener('click', () => {
        this.selectedCountry = k.id;
        this.renderRight();
      });
      ul.append(li);
    }
    if (!list.length) ul.innerHTML = '<li class="empty">Aún no hay países.</li>';
    body.querySelector('#ct-new')!.addEventListener('click', async () => {
      const id = await this.act<number>('country:create');
      if (id) {
        this.selectedCountry = id;
        this.countryValue = id;
        this.renderLeft();
        this.renderRight();
      }
    });
    if (c) this.renderCountryEdit(body.querySelector<HTMLElement>('#ct-edit')!, c.id);
  }

  private renderCountryEdit(box: HTMLElement, id: number) {
    const w = this.world;
    const c = w.countries.get(id)!;
    const own = [...w.provinces.values()].filter((p) => p.countryId === id).sort((a, b) => a.name.localeCompare(b.name));
    box.innerHTML = `
      <hr>
      <label>Nombre <input id="ct-name" maxlength="40" value="${esc(c.name)}"></label>
      <div class="grid2">
        <label>Color <input id="ct-color" type="color" value="${c.color}"></label>
        <label>Tesoro (oro) <input id="ct-treasury" type="number" min="0" max="1000000" value="${c.treasury}"></label>
        <label>Cultura <select id="ct-culture">${CULTURES.map((k) => `<option value="${k.id}" ${k.id === c.culture ? 'selected' : ''}>${k.name}</option>`).join('')}</select></label>
        <label>Religión <select id="ct-religion">${RELIGIONS.map((k) => `<option value="${k.id}" ${k.id === c.religion ? 'selected' : ''}>${k.name}</option>`).join('')}</select></label>
      </div>
      <label>Capital <select id="ct-capital">
        <option value="">— Sin capital</option>
        ${own.map((p) => `<option value="${p.id}" ${p.id === c.capital ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
      </select></label>
      ${own.length ? '' : '<p class="hint">Asígnale provincias (capa Países) para poder elegir capital.</p>'}
      <label>Rey (jugador) <select id="ct-owner">
        <option value="">— Sin rey</option>
        ${this.users.map((u) => `<option value="${esc(u.id)}" ${u.id === c.ownerId ? 'selected' : ''}>${esc(u.globalName || u.username)} (@${esc(u.username)})${u.role === 'admin' ? ' · admin' : ''}</option>`).join('')}
      </select></label>
      ${c.ruler ? `<button id="ct-ruler">Ver o corregir al rey (${esc(c.ruler.title)} ${esc(c.ruler.name)})</button>` : ''}
      <p class="hint">La bandera, la capital, la cultura, la religión y el rey los elige el jugador desde "Ver mapa" o la sala. Aquí puedes corregirlos.</p>
      <details><summary>Bandera (corregir)</summary><div id="ct-flag"></div></details>
      <div class="row"><button id="ct-assign">Asignar provincias</button><button id="ct-delete" class="danger">Borrar país</button></div>`;

    const save = (patch: Record<string, unknown>) => this.act('country:update', { id, ...patch });
    box.querySelector<HTMLInputElement>('#ct-name')!.addEventListener('change', (e) => save({ name: (e.target as HTMLInputElement).value }));
    box.querySelector<HTMLInputElement>('#ct-color')!.addEventListener('change', (e) => save({ color: (e.target as HTMLInputElement).value }));
    box.querySelector<HTMLInputElement>('#ct-treasury')!.addEventListener('change', (e) =>
      save({ treasury: Math.max(0, Math.min(1_000_000, Math.round(Number((e.target as HTMLInputElement).value) || 0))) }),
    );
    box.querySelector<HTMLSelectElement>('#ct-culture')!.addEventListener('change', (e) => save({ culture: (e.target as HTMLSelectElement).value }));
    box.querySelector<HTMLSelectElement>('#ct-religion')!.addEventListener('change', (e) => save({ religion: (e.target as HTMLSelectElement).value }));
    box.querySelector<HTMLSelectElement>('#ct-capital')!.addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      void save({ capital: v ? Number(v) : null });
    });
    box.querySelector<HTMLSelectElement>('#ct-owner')!.addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      void save({ ownerId: v || null });
    });
    box.querySelector('#ct-ruler')?.addEventListener('click', () => openRulerEditor(this.socket, this.world.countries.get(id)!, () => this.renderRight()));
    box.querySelector('#ct-flag')!.append(
      flagDesigner(c.flag, async (flag) => {
        try {
          await request(this.socket, 'country:update', { id, flag });
          this.notify('Bandera guardada.');
          return true;
        } catch (err) {
          this.notify((err as Error).message, true);
          return false;
        }
      }),
    );
    box.querySelector('#ct-assign')!.addEventListener('click', () => {
      this.layer = 'country';
      this.tool = 'brush';
      this.countryValue = id;
      this.renderLeft();
      this.scene()?.refreshCursor();
    });
    this.confirmButton(box.querySelector('#ct-delete')!, async () => {
      await this.act('country:delete', { id });
      this.selectedCountry = null;
      if (this.countryValue === id) this.countryValue = null;
      this.renderLeft();
    });
  }
}
