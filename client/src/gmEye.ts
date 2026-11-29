import { ITEMS, itemDef, armySize, GOODS, kingdomGoods, routeYears, WEATHERS, type GmOverview, type WeatherId } from '@risk/shared';
import { esc, request, type GameSocket } from './net';
import type { WorldModel } from './world';
import { flagCanvas } from './flag';

type Tool = 'none' | 'owner' | 'create' | 'event';

/**
 * Ojo del Máster: con él encendido el admin ve todo (ejércitos ocultos,
 * órdenes y rutas de todos, oro, guerras y pactos, revueltas, espías y quién
 * falta por jugar) y puede tocar el mapa: arrastrar cualquier ejército,
 * crear o borrar ejércitos, pintar el dueño de las provincias, lanzar
 * sucesos y dar o quitar oro.
 */
export class GmEye {
  on = false;
  private tool: Tool = 'none';
  private brush: number | null = null;
  private createCountry: number | null = null;
  private createMen = 1000;
  private eventDef = '';
  private selArmy: number | null = null;
  private data: GmOverview | null = null;
  private panel: HTMLElement;
  private timer: number | null = null;
  private unsub: () => void;

  constructor(
    private socket: GameSocket,
    private world: WorldModel,
    root: HTMLElement,
    private notify: (m: string, err?: boolean) => void,
    private redraw: () => void,
  ) {
    this.panel = document.createElement('aside');
    this.panel.className = 'hud-panel gm-panel';
    this.panel.hidden = true;
    root.append(this.panel);
    this.unsub = world.on((e) => {
      if (!this.on) return;
      if (e.type === 'countries' || e.type === 'turn' || e.type === 'armies' || e.type === 'resolved') void this.load();
    });
  }

  destroy() {
    this.unsub();
    if (this.timer) clearInterval(this.timer);
    this.panel.remove();
  }

  toggle() {
    this.on = !this.on;
    this.panel.hidden = !this.on;
    this.tool = 'none';
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.on) {
      void this.load();
      // Lo que mandan los reyes cambia sin avisar: se refresca cada 15 s.
      this.timer = window.setInterval(() => void this.load(), 15_000);
      this.notify('👁 Ojo del Máster: lo ves todo. Arrastra cualquier estandarte para moverlo.');
    }
    this.redraw();
  }

  private async load() {
    try {
      this.data = await request<GmOverview>(this.socket, 'gm:overview');
      this.render();
      this.redraw();
    } catch (err) {
      this.notify((err as Error).message, true);
    }
  }

  /** Rutas de todos los ejércitos: las órdenes de este año o la ruta que llevan. */
  routes() {
    const w = this.world;
    const out: { from: number; path: number[]; years: number; hidden: boolean }[] = [];
    for (const a of w.armies) {
      const m = this.data?.orders[a.countryId]?.moves.find((x) => x.armyId === a.id);
      const path = m ? (m.path ?? [m.to]) : (a.route ?? []);
      if (!path.length) continue;
      const hidden = m ? !!m.hidden : !!a.hidden;
      out.push({ from: a.province, path, hidden, years: routeYears(w.graph, a.province, path, hidden) });
    }
    return out;
  }

  hasTool() {
    return this.tool !== 'none';
  }

  /** Clic en una provincia con una herramienta puesta. true = lo ha usado el Máster. */
  async cell(pid: number): Promise<boolean> {
    if (!this.on || this.tool === 'none') return false;
    const pname = this.world.provinces.get(pid)?.name ?? '?';
    try {
      if (this.tool === 'owner') {
        await request(this.socket, 'gm:setOwner', { province: pid, country: this.brush });
        this.notify(`${pname} pasa a ${this.brush === null ? 'no tener dueño' : this.world.countries.get(this.brush)?.name}.`);
      } else if (this.tool === 'create') {
        if (this.createCountry === null) throw new Error('Elige primero de qué reino es el ejército.');
        await request(this.socket, 'gm:createArmy', { country: this.createCountry, province: pid, men: this.createMen });
        this.notify(`Nuevo ejército de ${this.createMen} hombres en ${pname}.`);
      } else if (this.tool === 'event') {
        if (!this.eventDef) throw new Error('Elige primero el suceso.');
        await request(this.socket, 'gm:event', { province: pid, def: this.eventDef });
        this.notify(`Suceso lanzado en ${pname}: le llegará al rey.`);
      }
    } catch (err) {
      this.notify((err as Error).message, true);
    }
    return true;
  }

  async moveArmy(id: number, cell: number) {
    const pid = this.world.provinceMap[cell];
    if (!pid) return;
    try {
      await request(this.socket, 'gm:moveArmy', { id, province: pid });
      this.notify(`Ejército llevado a ${this.world.provinces.get(pid)?.name}.`);
    } catch (err) {
      this.notify((err as Error).message, true);
    }
  }

  selectArmy(id: number) {
    this.selArmy = id;
    this.render();
  }

  private render() {
    const d = this.data;
    if (!d || !this.on) return;
    const w = this.world;
    const fmt = new Intl.NumberFormat('es-ES');
    const sel = this.selArmy !== null ? w.armies.find((a) => a.id === this.selArmy) : undefined;
    const kings = d.kingdoms.filter((k) => k.owner);
    const missing = kings.filter((k) => !k.actionSent || !k.ready);
    const partners = (id: number) => w.diplomacy.treaties.filter((t) => t.kind === 'trade' && (t.a === id || t.b === id)).map((t) => (t.a === id ? t.b : t.a));
    this.panel.innerHTML = `
      <div class="re-head"><div class="hud-title">👁 OJO DEL MÁSTER · ${d.year}</div><button class="close gm-close" aria-label="Cerrar">✕</button></div>
      <p class="hint">${missing.length ? `Faltan por jugar: <b>${missing.map((k) => esc(k.name)).join(', ')}</b>` : 'Todos los reyes han jugado este año.'}</p>
      <div class="hud-label">Reinos</div>
      <ul class="gm-kingdoms">${d.kingdoms
        .map((k) => {
          const wx = WEATHERS[k.weather as WeatherId] ?? WEATHERS.normal;
          const goods = kingdomGoods(k.id, w.provinces.values(), w.goods, partners(k.id));
          return `<li data-k="${k.id}">
          <div class="gm-k-head"><span class="gm-flag" data-flag="${k.id}"></span><b>${esc(k.name)}</b> <small>${esc(k.king)}</small></div>
          <div class="gm-k-stats">
            <span title="Tesoro">💰 ${fmt.format(k.treasury)}</span>
            <span title="Ingresos − mantenimiento + bienes, al año">${k.income - k.upkeep + k.goodsGold >= 0 ? '+' : ''}${fmt.format(k.income - k.upkeep + k.goodsGold)}/año</span>
            <span title="Tropas">⚔ ${fmt.format(k.men)} (${k.armies})</span>
            <span title="Provincias">🏰 ${k.provinces}</span>
            <span title="${esc(wx.name)}">${wx.icon}</span>
          </div>
          <div class="gm-k-stats">
            ${k.owner ? `<span class="${k.actionSent ? 'ok' : 'bad'}">✍ ${k.actionSent ? 'acción' : 'sin acción'}</span><span class="${k.ready ? 'ok' : 'bad'}">⏳ ${k.ready ? 'listo' : 'no listo'}</span>` : '<span>sin rey</span>'}
            <span title="Bienes">${goods.own.map((g) => GOODS[g].icon).join('')}${goods.traded.length ? ` + ${goods.traded.map((g) => GOODS[g].icon).join('')}` : ''}</span>
          </div>
          <div class="row gm-k-btns">
            <button data-gold="-100" title="Quitar 100 de oro">−100</button><button data-gold="100" title="Dar 100 de oro">+100</button>
            <input class="gm-gold-amt" type="number" step="50" placeholder="oro">
            <button data-gold="x" title="Dar (o quitar, en negativo) esa cantidad">Dar</button>
            <select class="gm-item"><option value="">objeto…</option>${ITEMS.map((i) => `<option value="${i.id}">${esc(i.name)}</option>`).join('')}</select><button data-give="${k.id}" title="Darle este objeto">🎁</button>
            <button data-brush="${k.id}" class="${this.tool === 'owner' && this.brush === k.id ? 'on' : ''}" title="Pintar provincias de este reino">🖌</button>
          </div>
        </li>`;
        })
        .join('')}</ul>
      <div class="hud-label">Herramientas (clic en el mapa)</div>
      <div class="gm-tools">
        <label><input type="radio" name="gmtool" value="none" ${this.tool === 'none' ? 'checked' : ''}> Solo mirar y arrastrar ejércitos</label>
        <label><input type="radio" name="gmtool" value="owner" ${this.tool === 'owner' ? 'checked' : ''}> Pintar dueño: <b>${this.brush === null ? 'sin dueño' : esc(w.countries.get(this.brush)?.name ?? '?')}</b> <button class="gm-nobrush">sin dueño</button></label>
        <label><input type="radio" name="gmtool" value="create" ${this.tool === 'create' ? 'checked' : ''}> Crear ejército</label>
        <div class="row"><select class="gm-ccountry"><option value="">— reino —</option>${d.kingdoms.map((k) => `<option value="${k.id}" ${this.createCountry === k.id ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select><input class="gm-cmen" type="number" step="100" min="100" value="${this.createMen}"></div>
        <label><input type="radio" name="gmtool" value="event" ${this.tool === 'event' ? 'checked' : ''}> Lanzar suceso</label>
        <select class="gm-event"><option value="">— suceso —</option>${d.eventDefs.map((e) => `<option value="${e.id}" ${this.eventDef === e.id ? 'selected' : ''}>${esc(e.title)}</option>`).join('')}</select>
      </div>
      ${sel ? `<div class="hud-label">Ejército seleccionado</div>
      <div class="gm-army"><b>${esc(sel.name)}</b> · ${esc(w.countries.get(sel.countryId)?.name ?? '?')}<br>
        ${fmt.format(armySize(sel.units))} hombres · moral ${sel.morale} · en ${esc(w.provinces.get(sel.province)?.name ?? '?')}${sel.hidden ? ' · 🌫 oculto' : ''}
        <div class="row"><button class="gm-hide">${sel.hidden ? 'Revelar' : 'Ocultar'}</button><button class="gm-del">🗑 Borrar</button></div></div>` : ''}
      <div class="hud-label">Espías: marchas ocultas descubiertas</div>
      ${d.spotted.length ? `<ul class="gm-spotted">${d.spotted.map((s) => `<li>${esc(w.countries.get(s.viewer)?.name ?? '?')} descubrió «${esc(s.army)}» de ${esc(w.countries.get(s.owner)?.name ?? '?')} en ${esc(w.provinces.get(s.province)?.name ?? '?')} (${fmt.format(s.men)})</li>`).join('')}</ul>` : '<p class="hint">Nada este año.</p>'}
      <div class="hud-label">Leyenda del mapa</div>
      <p class="hint gm-legend"><span style="color:#c8102e">━ guerra</span> <span style="color:#3f8ad8">━ alianza</span> <span style="color:#e0b040">━ comercio</span> <span style="color:#e07ab0">━ boda</span> <span style="color:#9b59b6">━ tributo</span> <span style="color:#b8c4cc">━ no agresión</span> · rutas punteadas: órdenes de todos · modo «Revueltas» abajo.</p>`;
    this.panel.querySelectorAll<HTMLElement>('[data-flag]').forEach((el) => {
      const c = w.countries.get(Number(el.dataset.flag));
      if (c) el.append(flagCanvas(c.flag, 1));
    });
    this.panel.querySelector('.gm-close')!.addEventListener('click', () => this.toggle());
    this.panel.querySelectorAll<HTMLButtonElement>('[data-gold]').forEach((b) =>
      b.addEventListener('click', async () => {
        const li = b.closest<HTMLElement>('[data-k]')!;
        const country = Number(li.dataset.k);
        const delta = b.dataset.gold === 'x' ? Number(li.querySelector<HTMLInputElement>('.gm-gold-amt')!.value) : Number(b.dataset.gold);
        if (!delta) return;
        try {
          await request(this.socket, 'gm:gold', { country, delta });
          void this.load();
        } catch (err) {
          this.notify((err as Error).message, true);
        }
      }),
    );
    this.panel.querySelectorAll<HTMLButtonElement>('[data-give]').forEach((b) =>
      b.addEventListener('click', async () => {
        const li = b.closest<HTMLElement>('[data-k]')!;
        const id = li.querySelector<HTMLSelectElement>('.gm-item')!.value;
        if (!id) return;
        try {
          await request(this.socket, 'gm:giveItem', { country: Number(b.dataset.give), id });
          this.notify(`${itemDef(id)?.name} entregado a ${w.countries.get(Number(b.dataset.give))?.name}.`);
        } catch (err) {
          this.notify((err as Error).message, true);
        }
      }),
    );
    this.panel.querySelectorAll<HTMLButtonElement>('[data-brush]').forEach((b) =>
      b.addEventListener('click', () => {
        this.brush = Number(b.dataset.brush);
        this.tool = 'owner';
        this.render();
        this.notify(`Pinta provincias de ${w.countries.get(this.brush)?.name} haciendo clic en el mapa.`);
      }),
    );
    this.panel.querySelector('.gm-nobrush')!.addEventListener('click', (e) => {
      e.preventDefault();
      this.brush = null;
      this.tool = 'owner';
      this.render();
    });
    this.panel.querySelectorAll<HTMLInputElement>('input[name=gmtool]').forEach((r) => r.addEventListener('change', () => {
      this.tool = r.value as Tool;
      this.render();
    }));
    this.panel.querySelector<HTMLSelectElement>('.gm-ccountry')!.addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      this.createCountry = v ? Number(v) : null;
      this.tool = 'create';
      this.render();
    });
    this.panel.querySelector<HTMLInputElement>('.gm-cmen')!.addEventListener('change', (e) => (this.createMen = Math.max(100, Number((e.target as HTMLInputElement).value) || 1000)));
    this.panel.querySelector<HTMLSelectElement>('.gm-event')!.addEventListener('change', (e) => {
      this.eventDef = (e.target as HTMLSelectElement).value;
      this.tool = 'event';
      this.render();
    });
    this.panel.querySelector('.gm-hide')?.addEventListener('click', async () => {
      if (!sel) return;
      try {
        await request(this.socket, 'army:setHidden', { id: sel.id, hidden: !sel.hidden });
      } catch (err) {
        this.notify((err as Error).message, true);
      }
    });
    this.panel.querySelector('.gm-del')?.addEventListener('click', async () => {
      if (!sel || !confirm(`¿Borrar «${sel.name}»? No se puede deshacer.`)) return;
      try {
        await request(this.socket, 'gm:deleteArmy', { id: sel.id });
        this.selArmy = null;
      } catch (err) {
        this.notify((err as Error).message, true);
      }
    });
  }
}
