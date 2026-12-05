import { kingMood, capitalMoveCost, CHANGE_COSTS, COUNTRY_COLORS, CULTURES, MAP_W, provinceIncome, RELIGIONS, TERRAINS, type PublicUser } from '@risk/shared';
import { confirmIrreversible } from './confirm';
import { mountMapSearch, setPlaceHandler } from './placeSearch';
import { animateAvatar } from './avatar';
import { openRulerEditor } from './rulerEditor';
import { TurnPanel } from './turnPanel';
import { councilBlock } from './council';
import { openNationSheet } from './nation';
import type { MapController, MapScene } from './scenes/MapScene';
import type { WorldModel } from './world';
import { esc, request, type GameSocket } from './net';
import { flagCanvas, flagDesigner } from './flag';
import { mapModeBar } from './modes';
import { provinceInfoHtml } from './provinceInfo';
import { GmEye } from './gmEye';
import { openHistory } from './history';

/**
 * Vista de rey: el mapa en solo lectura, con su país resaltado. Desde aquí el
 * rey diseña su bandera y elige capital, cultura y religión. Clic en cualquier
 * provincia: ficha con sus datos (también de las ajenas, en solo lectura).
 */
export class WorldViewer implements MapController {
  private root: HTMLElement;
  private left: HTMLElement;
  private right: HTMLElement;
  private info: HTMLElement;
  private toast: HTMLElement;
  private selected: number | null = null;
  private unsub: () => void;
  private unmountSearch: (() => void) | null = null;
  private lastCountryId: number | null = null;
  private stopAvatar: (() => void) | null = null;
  private editorOpen = false;
  private leftCollapsed = window.innerWidth < 760;
  private turn: TurnPanel;
  private gm: GmEye | null = null;

  constructor(
    private socket: GameSocket,
    private me: PublicUser,
    private world: WorldModel,
    private scene: () => MapScene | null,
    private onExit: () => void,
  ) {
    this.root = document.getElementById('hud')!;
    this.root.innerHTML = '';
    this.root.hidden = false;
    this.left = document.createElement('aside');
    this.left.className = 'hud-panel hud-left viewer';
    this.right = document.createElement('aside');
    this.right.className = 'hud-panel hud-right';
    this.right.hidden = true;
    this.info = document.createElement('div');
    this.info.className = 'hud-info';
    this.info.textContent = 'Arrastra para moverte · rueda para hacer zoom · clic en una provincia para ver sus datos';
    this.toast = document.createElement('div');
    this.toast.className = 'hud-toast';
    this.toast.hidden = true;
    this.root.append(this.left, this.right, this.info, this.toast, mapModeBar(scene));
    this.turn = new TurnPanel(socket, world, () => this.highlightCountry(), (m, e) => this.notify(m, e), () => this.scene()?.drawArmies(), this.root);
    this.turn.isAdmin = me.role === 'admin';
    if (me.role === 'admin')
      this.gm = new GmEye(socket, world, this.root, (m, e) => this.notify(m, e), () => {
        this.scene()?.drawArmies();
        this.scene()?.refreshOverlay();
      });
    this.turn.onGm = () => this.gm?.toggle();
    this.turn.gmOn = () => !!this.gm?.on;
    this.turn.onHistory = () => void openHistory(socket, world, this.root, (m, e) => this.notify(m, e), () => this.scene());
    this.turn.onFocusCell = (cell) => this.scene()?.focusCell(cell);
    // Buscador del mapa y enlaces a sitios: vuelan hasta la provincia y la marcan.
    setPlaceHandler(world, (pid) => this.scene()?.flyToProvince(pid));
    this.unmountSearch = mountMapSearch(this.root, socket, world, () => this.highlightCountry());
    this.turn.onFocus = (pid) => {
      const area = this.world.areas.get(pid);
      if (area) this.scene()?.focusCell(area.anchor);
    };
    this.lastCountryId = this.highlightCountry();
    this.unsub = world.on((e) => {
      if (e.type === 'cells') return;
      // Si al rey le acaban de asignar (o quitar) un país, se repinta el resaltado.
      const now = this.highlightCountry();
      if (now !== this.lastCountryId) {
        this.lastCountryId = now;
        this.scene()?.refreshOverlay();
      }
      if (!this.left.contains(document.activeElement) && !this.editorOpen) this.renderLeft();
      if (!this.right.contains(document.activeElement)) this.renderRight();
    });
    this.renderLeft();
  }

  destroy() {
    this.turn.destroy();
    this.gm?.destroy();
    this.world.setHistory(null);
    this.stopAvatar?.();
    this.unmountSearch?.();
    this.unsub();
    this.root.innerHTML = '';
    this.root.hidden = true;
  }

  private notify(msg: string, error = false) {
    this.toast.textContent = msg;
    this.toast.classList.toggle('err', error);
    this.toast.hidden = false;
    window.clearTimeout(Number(this.toast.dataset.t));
    this.toast.dataset.t = String(window.setTimeout(() => (this.toast.hidden = true), 4000));
  }

  private myCountry() {
    for (const c of this.world.countries.values()) if (c.ownerId === this.me.id) return c;
    return undefined;
  }

  highlightCountry() {
    return this.myCountry()?.id ?? null;
  }

  fetchGazette() {
    return request<import('@risk/shared').Gazette | null>(this.socket, 'gazette:get', {}).catch(() => null);
  }

  leftDragPans() {
    return true;
  }

  brushSize() {
    return 0;
  }

  pendingMoves() {
    return this.turn.pendingMoves();
  }

  pendingRoutes() {
    return this.gm?.on ? this.gm.routes() : this.turn.pendingRoutes();
  }

  canDragArmy(id: number) {
    return this.gm?.on ? true : this.turn.canDrag(id);
  }

  onArmyDrop(id: number, cell: number) {
    if (this.gm?.on) void this.gm.moveArmy(id, cell);
    else void this.turn.armyDropped(id, cell);
  }

  gmMode() {
    return !!this.gm?.on;
  }

  selectedArmy() {
    return this.turn.selectedArmy;
  }

  onArmyClick(id: number) {
    if (this.gm?.on) this.gm.selectArmy(id);
    this.turn.selectArmy(id);
  }

  viewerCountry() {
    return this.highlightCountry();
  }

  pendingFleetMoves() {
    return this.turn.pendingFleetMoves();
  }

  pendingLandings() {
    return this.turn.pendingLandings();
  }

  selectedFleet() {
    return this.turn.selectedFleet;
  }

  onFleetClick(id: number) {
    this.turn.selectFleet(id);
  }

  onCellDown(cell: number, sub?: { shift?: boolean }) {
    const pid = this.world.provinceMap[cell];
    if (sub?.shift && pid) {
      void this.turn.addWaypoint(pid);
      return;
    }
    if (pid && this.gm?.on && this.gm.hasTool()) {
      void this.gm.cell(pid);
      return;
    }
    if (this.turn.waitingClick()) {
      void this.turn.cellClicked(cell);
      return;
    }
    this.selected = pid || null;
    this.scene()?.showSelection(this.selected);
    this.renderRight();
  }

  onHover(cell: number | null) {
    if (cell === null) return;
    const w = this.world;
    const p = w.provinces.get(w.provinceMap[cell]);
    const c = w.countryOfCell(cell);
    this.info.textContent =
      `${TERRAINS[w.terrain[cell]]?.name ?? '?'} · ${p ? `${p.name} · ${p.population.toLocaleString('es-ES')} hab.` : 'sin provincia'}` +
      ` · ${c ? c.name : 'sin país'} · (${cell % MAP_W}, ${Math.floor(cell / MAP_W)})`;
  }

  /** Con la partida empezada, los cambios grandes del reino cuestan y no se deshacen: se pregunta antes. */
  private async confirmChange(kind: 'countryName' | 'culture' | 'religion' | 'capital'): Promise<boolean> {
    if (!this.world.meta.started) return true;
    const lines: Record<typeof kind, string[]> = {
      countryName: [`Cuesta ${CHANGE_COSTS.countryName.gold} de oro y ${Math.abs(CHANGE_COSTS.countryName.happiness)} de contento en todo el reino.`, 'Volver al nombre de antes costaría lo mismo otra vez.'],
      culture: [`Cuesta ${CHANGE_COSTS.culture.gold} de oro y ${Math.abs(CHANGE_COSTS.culture.happiness)} de contento en todo el reino.`, 'Las provincias de la cultura antigua estarán menos contentas.'],
      religion: [`Cuesta ${CHANGE_COSTS.religion.gold} de oro y ${Math.abs(CHANGE_COSTS.religion.happiness)} de contento en todo el reino.`, 'Cambiáis de autoridad religiosa: vuestro favor con la nueva fe empieza de cero y se pierden las bendiciones de la antigua.', 'Las provincias de la fe antigua estarán menos contentas.'],
      capital: ['Trasladar la capital cuesta oro y unos años de descontento.', 'La corte se muda: volver atrás costaría lo mismo.'],
    };
    const ok = await confirmIrreversible({ title: { countryName: 'Cambiar el nombre del reino', culture: 'Cambiar la cultura oficial', religion: 'Cambiar la religión oficial', capital: 'Trasladar la capital' }[kind], lines: lines[kind], ok: 'Sí, cambiarlo' });
    if (!ok) this.renderLeft();
    return ok;
  }

  private async save(patch: Record<string, unknown>): Promise<boolean> {
    const c = this.myCountry();
    if (!c) return false;
    try {
      await request(this.socket, 'country:update', { id: c.id, ...patch });
      return true;
    } catch (err) {
      this.notify((err as Error).message, true);
      this.renderLeft();
      return false;
    }
  }

  private renderRight() {
    const p = this.selected ? this.world.provinces.get(this.selected) : undefined;
    this.right.hidden = !p;
    if (!p) return;
    const mine = this.myCountry();
    const own = mine && p.countryId === mine.id;
    const cost = (k: 'provinceName' | 'cityName') => (this.world.meta.started ? ` (${CHANGE_COSTS[k].gold} oro)` : '');
    this.right.innerHTML = `${provinceInfoHtml(this.world, p, !!own, this.world.meta.started)}
      ${own ? `<details class="edit"><summary>Renombrar</summary>
        <label>Provincia${cost('provinceName')} <input id="pr-name" maxlength="40" value="${esc(p.name)}"></label>
        <label>Ciudad${cost('cityName')} <input id="pr-city" maxlength="40" value="${esc(p.city)}"></label>
      </details>` : ''}
      ${mine?.ruler && this.world.meta.started ? `<button class="travel">${mine.ruler.king?.travelTo === p.id ? 'El rey ya va hacia aquí' : `Que ${esc(mine.ruler.title.toLowerCase())} ${esc(mine.ruler.name)} viaje aquí`}</button>` : ''}
      ${p.countryId !== null ? `<button class="sheet">📜 Historia de ${esc(this.world.countries.get(p.countryId)?.name ?? '')}</button>` : ''}
      <button class="close">Cerrar</button>`;
    this.right.querySelectorAll<HTMLButtonElement>('[data-build]').forEach((b) =>
      b.addEventListener('click', async () => {
        try {
          await request(this.socket, 'province:build', { id: p.id, building: b.dataset.build as 'market' });
          this.notify('Las obras han terminado. ¡Edificio construido!');
          b.blur();
          this.renderRight();
        } catch (err) {
          this.notify((err as Error).message, true);
        }
      }),
    );
    this.right.querySelector('.road-build')?.addEventListener('click', async (e) => {
      const to = Number(this.right.querySelector<HTMLSelectElement>('.road-to')?.value);
      try {
        await request(this.socket, 'province:buildRoad', { from: p.id, to });
        this.notify('Los canteros han abierto el camino.');
        (e.target as HTMLElement).blur();
        this.renderRight();
      } catch (err) {
        this.notify((err as Error).message, true);
      }
    });
    this.right.querySelector('.sheet')?.addEventListener('click', () => p.countryId !== null && void openNationSheet(this.socket, p.countryId, this.me.role === 'admin'));
    this.right.querySelector('.travel')?.addEventListener('click', async () => {
      try {
        await request(this.socket, 'king:travel', { to: p.id });
        this.notify('El rey se pone en camino. Llegará al acabar el año.');
      } catch (err) {
        this.notify((err as Error).message, true);
      }
    });
    if (own) {
      const rename = async (patch: Record<string, string>) => {
        try {
          await request(this.socket, 'province:rename', { id: p.id, ...patch });
          this.notify('Nombre cambiado.');
        } catch (err) {
          this.notify((err as Error).message, true);
        }
      };
      this.right.querySelector<HTMLInputElement>('#pr-name')!.addEventListener('change', (e) => rename({ name: (e.target as HTMLInputElement).value }));
      this.right.querySelector<HTMLInputElement>('#pr-city')!.addEventListener('change', (e) => rename({ city: (e.target as HTMLInputElement).value }));
    }
    this.right.querySelector('.close')!.addEventListener('click', () => {
      this.selected = null;
      this.scene()?.showSelection(null);
      this.renderRight();
    });
  }

  private renderLeft() {
    const w = this.world;
    const c = this.myCountry();
    const L = this.left;
    this.stopAvatar?.();
    this.stopAvatar = null;
    L.innerHTML = '';
    L.classList.toggle('collapsed', this.leftCollapsed);
    const tog = document.createElement('button');
    tog.className = 'kl-toggle';
    tog.textContent = this.leftCollapsed ? `▸ ${c?.name ?? 'Tu reino'}` : '▾ Plegar';
    tog.addEventListener('click', () => {
      this.leftCollapsed = !this.leftCollapsed;
      this.renderLeft();
    });
    L.append(tog);
    if (!c) {
      L.insertAdjacentHTML('beforeend', '<p class="hint">Todavía no tienes país. El admin te lo asignará.</p>');
    } else {
      const own = [...w.provinces.values()].filter((p) => p.countryId === c.id).sort((a, b) => a.name.localeCompare(b.name));
      const pop = own.reduce((s, p) => s + p.population, 0);
      const men = w.armies.filter((a) => a.countryId === c.id).reduce((t, a) => t + a.units.levies + a.units.infantry + a.units.cavalry + a.units.artillery, 0);
      const stab = own.length ? Math.round(own.reduce((t, p) => t + p.happiness, 0) / own.length) : 0;
      void provinceIncome;
      const head = document.createElement('div');
      head.className = 'my-country';
      head.append(flagCanvas(c.flag, 3, 'flag'));
      const txt = document.createElement('div');
      void pop;
      txt.innerHTML = `<strong></strong><div class="kn-nums"><span title="Tesoro real: lo que tienes para reclutar, construir, comprar y pactar. Cada año entra lo que rinden tus provincias y tus bienes, y sale el mantenimiento de ejércitos y flotas.">💰 ${Math.floor(c.treasury).toLocaleString('es-ES')}</span><span title="Soldados en pie entre todos tus ejércitos. Cada 100 cuestan su mantenimiento al año; si no hay oro, desertan.">⚔ ${men.toLocaleString('es-ES')}</span><span title="Estabilidad: el contento medio de tus provincias. Por debajo de 35 % hay riesgo de revueltas, y por debajo de 15 % de que una provincia se independice.">⚖ ${stab} %</span></div>`;
      txt.querySelector('strong')!.textContent = c.name;
      const sheetBtn = document.createElement('button');
      sheetBtn.className = 'sheet-btn';
      sheetBtn.textContent = '📜 Mi reino';
      sheetBtn.title = 'Ficha de nación, historia e informes del espía';
      sheetBtn.addEventListener('click', () => void openNationSheet(this.socket, c.id, this.me.role === 'admin'));
      txt.append(document.createElement('br'), sheetBtn);
      head.append(txt);
      L.append(head);
      if (c.ruler) {
        const king = document.createElement('div');
        king.className = 'kingdom-card';
        const cv = document.createElement('canvas');
        cv.className = 'avatar';
        this.stopAvatar = animateAvatar(cv, () => this.world.countries.get(c.id)?.ruler?.avatar ?? c.ruler!.avatar, 2);
        {
          const mood = kingMood(c.ruler);
          cv.classList.add('king-portrait', `mood-${mood}`);
          cv.title = { feliz: 'El rey está contento', normal: 'El rey está sereno', estresado: `El rey está estresado (${c.ruler.stress})`, enfermo: `El rey está enfermo (salud ${c.ruler.health})`, herido: `El rey está herido: ${(c.ruler.wounds ?? []).join(', ')}`, viajando: 'El rey está de viaje' }[mood];
        }
        const kt = document.createElement('div');
        const kn = document.createElement('strong');
        kn.textContent = `${c.ruler.title} ${c.ruler.name}`;
        const ks = document.createElement('small');
        const kk = c.ruler.king;
        const where = kk ? this.world.provinces.get(kk.location)?.name : undefined;
        ks.textContent = `${c.ruler.age} años${c.ruler.heirs.length ? ` · ${c.ruler.heirs.length} herederos` : ''}${kk?.captiveOf ? ` · PRESO de ${this.world.countries.get(kk.captiveOf)?.name ?? '?'}` : where ? ` · en ${where}` : ''}${kk?.travelTo ? ` → ${this.world.provinces.get(kk.travelTo)?.name ?? ''}` : ''}`;
        const kb = document.createElement('button');
        kb.textContent = 'Editar mi rey';
        kb.addEventListener('click', () => {
          this.editorOpen = true;
          openRulerEditor(this.socket, this.world.countries.get(c.id)!, () => {
            this.editorOpen = false;
            this.renderLeft();
          });
        });
        kt.append(kn, document.createElement('br'), ks, document.createElement('br'), kb);
        king.append(cv, kt);
        L.append(king);
        L.append(councilBlock(this.socket, this.world, c, (m, e) => this.notify(m, e)));
      }

      const started = w.meta.started;
      const form = document.createElement('details');
      form.className = 'king-form admin-block';
      form.innerHTML = `
        <summary title="Nombre, capital, cultura, religión, color y bandera">⚙ Ajustes del reino</summary>
        <label>Nombre del reino <input id="k-name" maxlength="40" value="${esc(c.name)}"></label>
        <label>Capital <select id="k-capital">
          ${c.capital === null ? '<option value="">— Elige tu capital</option>' : ''}
          ${own.map((p) => {
            const cost = started && c.capital !== null && p.id !== c.capital ? ` (${capitalMoveCost(p)} oro)` : '';
            return `<option value="${p.id}" ${p.id === c.capital ? 'selected' : ''}>${esc(p.name)}${cost}</option>`;
          }).join('')}
        </select></label>
        <p class="hint">${started
          ? 'La partida ha empezado: trasladar la capital cuesta oro y baja el contento de todo el reino durante 5 turnos.'
          : 'Antes de que empiece la partida puedes elegir y cambiar la capital gratis.'}</p>
        <div class="grid2">
          <label>Cultura <select id="k-culture">${CULTURES.map((k) => `<option value="${k.id}" ${k.id === c.culture ? 'selected' : ''}>${k.name}</option>`).join('')}</select></label>
          <label>Religión <select id="k-religion">${RELIGIONS.map((k) => `<option value="${k.id}" ${k.id === c.religion ? 'selected' : ''}>${k.name}</option>`).join('')}</select></label>
        </div>
        <p class="hint">Las provincias con otra cultura o religión estarán menos contentas.</p>
        <div class="hud-label">Color en el mapa</div>
        <div class="avatar-palette country-colors">${COUNTRY_COLORS.map((col) => {
          const taken = [...w.countries.values()].some((o) => o.id !== c.id && o.color.toLowerCase() === col);
          return `<button data-ccolor="${col}" class="${col === c.color ? 'on' : ''}" style="background:${col}" ${taken ? 'disabled title="Ya lo usa otro reino"' : ''}></button>`;
        }).join('')}</div>
        ${started ? `<details><summary>Lo que cuesta cambiar cosas</summary><ul class="factors">${Object.values(CHANGE_COSTS).map((k) => `<li><span>${k.label}</span><b>${k.gold} oro${k.happiness ? ` · ${k.happiness} contento` : ''}</b></li>`).join('')}</ul></details>` : ''}
        <details><summary>Diseñar la bandera</summary><div id="k-flag"></div></details>
        <details class="notify-box"><summary>🔔 Avisos por Discord <small class="k-notify-state"></small></summary>
          <label class="notify-row"><input type="checkbox" id="k-notify"> Recibir avisos por mensaje privado</label>
          <div class="k-notify-types"></div>
          <p class="hint">El canciller de tu reino te escribe al empezar el año, antes del plazo y cuando hay peligro. También puedes usar <b>/avisos</b>, <b>/reino</b> y <b>/accion</b> en Discord.</p>
        </details>`;
      L.append(form);
      const nb = form.querySelector<HTMLInputElement>('#k-notify')!;
      void request<{ enabled: boolean; botReady: boolean; types: Record<string, boolean>; labels: Record<string, string> }>(this.socket, 'notify:get').then((n) => {
        nb.checked = n.enabled;
        form.querySelector('.k-notify-state')!.textContent = n.botReady ? '' : '(el bot aún no está conectado)';
        const box = form.querySelector<HTMLElement>('.k-notify-types')!;
        box.innerHTML = Object.entries(n.labels).map(([k, label]) => `<label class="notify-row sub"><input type="checkbox" data-ntype="${k}" ${n.types[k] ? 'checked' : ''} ${n.enabled ? '' : 'disabled'}> ${label}</label>`).join('');
        box.querySelectorAll<HTMLInputElement>('[data-ntype]').forEach((cb) =>
          cb.addEventListener('change', () => void request(this.socket, 'notify:set', { enabled: cb.checked, type: cb.dataset.ntype }).catch((err) => this.notify((err as Error).message, true))),
        );
      }).catch(() => {});
      nb.addEventListener('change', () => void request(this.socket, 'notify:set', { enabled: nb.checked }).then(() => this.notify(nb.checked ? 'Te avisaré por Discord.' : 'Avisos por Discord apagados.')).catch((err) => this.notify((err as Error).message, true)));
      form.querySelector<HTMLInputElement>('#k-name')!.addEventListener('change', async (e) => (await this.confirmChange('countryName')) && this.save({ name: (e.target as HTMLInputElement).value }));
      form.querySelector<HTMLSelectElement>('#k-capital')!.addEventListener('change', async (e) => {
        const v = Number((e.target as HTMLSelectElement).value);
        if (v && (await this.confirmChange('capital')) && (await this.save({ capital: v }))) this.notify('Capital elegida.');
      });
      form.querySelectorAll<HTMLButtonElement>('[data-ccolor]').forEach((b) => b.addEventListener('click', () => this.save({ color: b.dataset.ccolor })));
      form.querySelector<HTMLSelectElement>('#k-culture')!.addEventListener('change', async (e) => (await this.confirmChange('culture')) && this.save({ culture: (e.target as HTMLSelectElement).value }));
      form.querySelector<HTMLSelectElement>('#k-religion')!.addEventListener('change', async (e) => (await this.confirmChange('religion')) && this.save({ religion: (e.target as HTMLSelectElement).value }));
      form.querySelector('#k-flag')!.append(
        flagDesigner(c.flag, async (flag) => {
          const ok = await this.save({ flag });
          if (ok) this.notify('Bandera guardada.');
          return ok;
        }),
      );
    }

    const back = document.createElement('button');
    back.className = 'exit';
    back.textContent = 'Volver a la sala';
    back.addEventListener('click', () => this.onExit());
    L.append(back);
  }
}
