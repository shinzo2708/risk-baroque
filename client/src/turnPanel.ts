import { fxChips } from './consequences';
import { pendingOf, type Pending } from './pending';
import { openCourtTalk } from './courtTalk';
import { confirmIrreversible } from './confirm';
import { destinationInput } from './placeSearch';
import { openInventory } from './inventory';
import { openRealmRole } from './realmRole';
import { armyStrength, itemDef as itemDefOf } from '@risk/shared';
import {
  armySize,
  armyUpkeep,
  emptyOrders,
  findPath,
  hiddenMarchCost,
  routeYears,
  GENERAL_TRAITS,
  provinceIncome,
  recruitCost,
  recruitLimit,
  UNIT_BLOCK,
  UNIT_TYPES,
  type Orders,
  type UnitType,
  ADMIRAL_TRAITS,
  armySize as menOf,
  fleetCapacity,
  fleetUpkeep,
  portCapacity,
  shipCost,
  SHIP_TYPES,
  type ShipType,
} from '@risk/shared';
import type { WorldModel } from './world';
import { esc, request, type GameSocket } from './net';
import { openGazette } from './gazette';
import { openDecisions, pendingDecisions } from './decisions';
import { openDiplomacy, pendingProposals } from './diplomacyPanel';
import { openSquare } from './square';
import { openTurnAction } from './turnAction';
import { openMaster } from './master';
import { openReports } from './dispatch';
import { openNationSheet } from './nation';
import { openThrone } from './throne';
import { openGuide } from './wiki';

const fmt = (n: number) => Math.round(n).toLocaleString('es-ES');

/**
 * Barra del año (arriba) y panel de órdenes del rey: ejércitos, reclutar,
 * marchar y licenciar. Las órdenes se guardan en el servidor al momento y son
 * secretas hasta que termina el año.
 */
export class TurnPanel {
  orders: Orders = emptyOrders();
  selectedArmy: number | null = null;
  /** Ojo del Máster e historia del mapa (los pone la vista). */
  onGm?: () => void;
  gmOn?: () => boolean;
  onHistory?: () => void;
  /** Ejército esperando a que se haga clic en la provincia de destino. */
  moveArmy: number | null = null;
  selectedFleet: number | null = null;
  /** Flota esperando a que se haga clic en una zona de mar (navegar) o en una costa (desembarcar). */
  moveFleet: number | null = null;
  landFleet: number | null = null;
  /** Lo pone la vista: centra el mapa en una provincia. */
  onFocus: ((province: number) => void) | null = null;
  onFocusCell: ((cell: number) => void) | null = null;
  private bar: HTMLElement;
  private panel: HTMLElement;
  private open = false;
  /** Menú de la barra que está abierto («reino», «mundo»). */
  private openMenu: string | null = null;
  private drop: HTMLElement | null = null;
  /** Pestaña del panel de órdenes. */
  private sec: 'army' | 'fleet' | 'recruit' = 'army';
  /** Lo pone el visor: el admin ve la Mesa del Máster. */
  private admin = false;
  get isAdmin() {
    return this.admin;
  }
  set isAdmin(v: boolean) {
    this.admin = v;
    this.renderBar();
    window.addEventListener('rb-pending', () => this.renderBar());
  }
  private timer: number;
  private unsub: () => void;

  constructor(
    private socket: GameSocket,
    private world: WorldModel,
    private myCountryId: () => number | null,
    private notify: (msg: string, err?: boolean) => void,
    private onOrdersChanged: () => void,
    root: HTMLElement,
  ) {
    this.bar = document.createElement('div');
    this.bar.className = 'turn-bar';
    this.panel = document.createElement('aside');
    this.panel.className = 'hud-panel hud-orders';
    this.panel.hidden = true;
    root.append(this.bar, this.panel);
    this.timer = 0;
    this.unsub = world.on((e) => {
      if (e.type === 'turn' || e.type === 'meta' || e.type === 'countries' || e.type === 'events' || e.type === 'diplomacy') this.renderBar();
      if (e.type === 'resolved') {
        // Año nuevo: órdenes en blanco y aviso.
        this.orders = emptyOrders();
        this.moveArmy = null;
        this.onOrdersChanged();
        this.notify(`Ha terminado el año ${e.summary.year}. Ya está la Gaceta.`);
      }
      if (this.open && e.type !== 'cells' && !this.panel.contains(document.activeElement)) this.renderPanel();
    });
    request<Orders>(socket, 'turn:getOrders')
      .then((o) => {
        this.orders = { ...emptyOrders(), ...o };
        this.onOrdersChanged();
        this.renderPanel();
      })
      .catch(() => {});
    this.renderBar();
    const outside = (e: Event) => {
      if (this.openMenu && !(e.target as HTMLElement).closest?.('.tb-menu')) {
        this.openMenu = null;
        this.renderBar();
      }
    };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', (e) => e.key === 'Escape' && outside(e));
    this.stopOutside = () => document.removeEventListener('pointerdown', outside);
  }
  private stopOutside: () => void = () => {};

  destroy() {
    this.stopOutside();
    this.drop?.remove();
    window.clearInterval(this.timer);
    this.unsub();
  }

  isOpen() {
    return this.open;
  }

  toggle(force?: boolean) {
    this.open = force ?? !this.open;
    this.panel.hidden = !this.open;
    if (this.open) this.renderPanel();
  }

  pendingMoves() {
    return this.orders.moves
      .map((m) => {
        const a = this.world.armies.find((x) => x.id === m.armyId);
        return a ? { from: a.province, to: m.to } : null;
      })
      .filter((m): m is { from: number; to: number } => m !== null);
  }

  pendingFleetMoves() {
    return (this.orders.fleetMoves ?? [])
      .map((m) => {
        const f = this.world.fleets.find((x) => x.id === m.fleetId);
        return f ? { from: f.zone, to: m.to } : null;
      })
      .filter((m): m is { from: number; to: number } => m !== null);
  }

  pendingLandings() {
    return (this.orders.land ?? [])
      .map((l) => {
        const f = this.world.fleets.find((x) => x.id === l.fleetId);
        if (!f) return null;
        const to = this.orders.fleetMoves?.find((m) => m.fleetId === f.id)?.to ?? f.zone;
        return { zone: to, province: l.province };
      })
      .filter((m): m is { zone: number; province: number } => m !== null);
  }

  /** ¿Está esperando un clic en el mapa? */
  waitingClick() {
    return this.moveArmy !== null || this.moveFleet !== null || this.landFleet !== null;
  }

  /** Clic en una casilla mientras algo espera destino. */
  async cellClicked(cell: number): Promise<void> {
    const pid = this.world.provinceMap[cell];
    if (this.moveFleet !== null) {
      const id = this.moveFleet;
      this.moveFleet = null;
      const zone = this.world.zoneMap[cell];
      if (!zone) {
        this.notify('Haz clic en el mar, en una zona vecina a la de la flota.', true);
        this.renderPanel();
        return;
      }
      await this.save({ ...this.orders, fleetMoves: [...(this.orders.fleetMoves ?? []).filter((m) => m.fleetId !== id), { fleetId: id, to: zone }] });
      return;
    }
    if (this.landFleet !== null) {
      const id = this.landFleet;
      this.landFleet = null;
      if (!pid) {
        this.notify('Haz clic en una provincia de la costa.', true);
        this.renderPanel();
        return;
      }
      await this.save({ ...this.orders, land: [...(this.orders.land ?? []).filter((l) => l.fleetId !== id), { fleetId: id, province: pid }] });
      return;
    }
    if (pid) await this.provinceClicked(pid);
  }

  selectFleet(id: number) {
    const f = this.world.fleets.find((x) => x.id === id);
    if (!f) return;
    this.selectedFleet = id;
    this.sec = 'fleet';
    if (f.countryId === this.myCountryId()) this.toggle(true);
    this.onOrdersChanged();
    this.renderPanel();
  }

  /** Clic en una provincia mientras un ejército espera destino. Devuelve true si lo ha usado. */
  async provinceClicked(pid: number): Promise<boolean> {
    if (this.moveArmy === null) return false;
    const armyId = this.moveArmy;
    this.moveArmy = null;
    await this.marchTo(armyId, pid, false);
    return true;
  }

  /** Ruta que lleva un ejército: la de la orden de este año o la que traía de antes. */
  planOf(armyId: number): { path: number[]; hidden: boolean } {
    const a = this.world.armies.find((x) => x.id === armyId);
    const m = this.orders.moves.find((x) => x.armyId === armyId);
    if (m) return { path: m.path ?? [m.to], hidden: !!m.hidden };
    return { path: a?.route ?? [], hidden: !!a?.hidden };
  }

  /** Marcha hasta una provincia por la ruta más corta (con "añadir" sigue desde el final de la ruta actual). */
  async marchTo(armyId: number, pid: number, append: boolean) {
    const a = this.world.armies.find((x) => x.id === armyId);
    if (!a || a.countryId !== this.myCountryId()) return;
    const plan = this.planOf(armyId);
    const start = append && plan.path.length ? plan.path[plan.path.length - 1] : a.province;
    if (pid === start) return;
    const leg = findPath(this.world.graph, start, pid, plan.hidden);
    if (!leg) {
      this.notify('No hay camino por tierra hasta allí. Para cruzar el mar, embarca el ejército en una flota.', true);
      this.renderPanel();
      return;
    }
    const path = append ? [...plan.path, ...leg] : leg;
    const next: Orders = {
      ...this.orders,
      moves: [...this.orders.moves.filter((m) => m.armyId !== armyId), { armyId, to: path[path.length - 1], path, hidden: plan.hidden }],
      disband: this.orders.disband.filter((d) => d !== armyId),
    };
    await this.save(next);
    const years = routeYears(this.world.graph, a.province, path, plan.hidden);
    this.notify(`${a.name} marchará a ${this.world.provinces.get(pid)?.name ?? 'su destino'}: ${years <= 1 ? 'llega este año' : `tarda ${years} años`}. Mayús + clic añade otra parada.`);
  }

  /** Arrastrar el estandarte: ruta hasta la provincia donde se suelta. */
  async armyDropped(armyId: number, cell: number) {
    const pid = this.world.provinceMap[cell];
    if (!pid) return;
    this.selectedArmy = armyId;
    this.moveArmy = null;
    await this.marchTo(armyId, pid, false);
  }

  /** Mayús + clic con un ejército seleccionado: añade una parada al final de su ruta. */
  async addWaypoint(pid: number): Promise<boolean> {
    const id = this.selectedArmy;
    const a = id !== null ? this.world.armies.find((x) => x.id === id) : undefined;
    if (!a || a.countryId !== this.myCountryId()) return false;
    await this.marchTo(a.id, pid, true);
    return true;
  }

  canDrag(armyId: number): boolean {
    const a = this.world.armies.find((x) => x.id === armyId);
    return !!a && this.world.meta.started && a.countryId === this.myCountryId();
  }

  /** Rutas propias para dibujar: punteadas, con los años de marcha. */
  pendingRoutes() {
    const mine = this.myCountryId();
    return this.world.armies
      .filter((a) => a.countryId === mine)
      .map((a) => {
        const p = this.planOf(a.id);
        return { from: a.province, path: p.path, hidden: p.hidden, years: routeYears(this.world.graph, a.province, p.path, p.hidden) };
      })
      .filter((r) => r.path.length);
  }

  selectArmy(id: number) {
    const a = this.world.armies.find((x) => x.id === id);
    if (!a) return;
    this.selectedArmy = id;
    if (a.countryId === this.myCountryId()) {
      this.sec = 'army';
      this.toggle(true);
    }
    else {
      // Ejército ajeno: de lejos solo se sabe más o menos cuántos son.
      const where = this.world.provinces.get(a.province)?.name ?? '?';
      const men = new Intl.NumberFormat('es-ES').format(armySize(a.units));
      this.notify(
        a.approx
          ? `${a.name} en ${where}: unos ${men} hombres. Con un buen maestro espía o junto a tu frontera sabrías más.`
          : `${a.name} (${this.world.countries.get(a.countryId)?.name ?? '?'}) en ${where}: ${men} hombres, ${UNIT_TYPES.filter((u) => a.units[u.id]).map((u) => `${new Intl.NumberFormat('es-ES').format(a.units[u.id])} ${u.name.toLowerCase()}`).join(', ')}; al mando de ${a.general.name}, moral ${a.morale}.`,
      );
    }
    this.onOrdersChanged();
    this.renderPanel();
  }

  private async save(next: Orders) {
    try {
      await request(this.socket, 'turn:setOrders', next);
      this.orders = next;
    } catch (err) {
      this.notify((err as Error).message, true);
    }
    this.onOrdersChanged();
    this.renderPanel();
  }

  private renderBar() {
    const w = this.world;
    const t = w.turn;
    const kings = [...w.countries.values()].filter((c) => c.ownerId);
    const mine = this.myCountryId();
    const ready = mine !== null && t.ready.includes(mine);
    let left = '';
    if (t.deadline) {
      const s = Math.max(0, Math.round((t.deadline - Date.now()) / 1000));
      left = ` · quedan ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }
    void kings;
    void left;
    const nOrders = this.orders.recruit.length + this.orders.moves.length + this.orders.disband.length + (this.orders.fleetMoves?.length ?? 0) + (this.orders.ships?.length ?? 0) + (this.orders.embark?.length ?? 0) + (this.orders.land?.length ?? 0);
    const pend = pendingOf(w, mine);
    const nDec = pend.decisions;
    const nProp = pend.diplomacy;
    const bubble = (n: number | boolean) => (n ? `<i class="bubble">${n === true ? '!' : n}</i>` : '');
    const glow = (k: Pending['next']) => (pend.next === k ? ' next-step' : '');
    const started = w.meta.started;
    const admin = this.admin;
    const journey = (() => { const j = mine !== null ? w.countries.get(mine)?.ruler?.journey : undefined; return !!j && !j.done; })();
    const item = (cls: string, icon: string, name: string, desc: string, extra = '') =>
      `<button class="${cls} tb-item" role="menuitem"><span class="tbi-icon">${icon}</span><span class="tbi-text"><b>${name}${extra}</b><small>${desc}</small></span></button>`;
    const reino = mine !== null && started ? [
      item('tb-throne', '🏰', 'Salón del trono', 'Tu corte en pixel art: consejo, motivos secretos, fe, alianzas y logros'),
      item('tb-talk', '🗣', 'La corte', 'Habla con consejeros y herederos, decide planes, audiencias y cartas', bubble(pend.court)),
      item('tb-role', '👑', 'Corte y dioses', 'Tus dioses, festines, duelos, educar al heredero y viajes del rey', journey ? '<i class="bubble">🐎</i>' : ''),
      item('tb-inv', '🎒', 'Inventario', 'Reliquias, joyas, cartas secretas, armas legendarias y el mercader'),
    ] : mine !== null ? [item('tb-inv', '🎒', 'Inventario', 'Reliquias, joyas, cartas secretas, armas legendarias y el mercader')] : [];
    const mundo = [
      ...(mine !== null && started ? [item('tb-diplo', '✉', 'Diplomacia', 'Cartas privadas, pactos, bodas y festivales con otros reyes', bubble(nProp))] : []),
      item('tb-gazette', '📰', 'La Gaceta', 'El periódico del año: batallas, crónicas, rumores', bubble(pend.gazette)),
      item('tb-square', '📢', 'La plaza', 'Discursos, proclamas y retos ante todos los reinos'),
      item('tb-history', '📜', 'Historia', 'Cómo ha cambiado el mapa año a año'),
    ];
    const group = (id: string, label: string, items: string[], n: number) => items.length
      ? `<div class="tb-menu ${this.openMenu === id ? 'open' : ''}" data-menu="${id}"><button class="tb-group" aria-haspopup="menu" aria-expanded="${this.openMenu === id}">${label} <span class="tb-caret">▾</span>${n ? `<i class="bubble">${n}</i>` : ''}</button></div>`
      : '';
    const menus: Record<string, string[]> = { reino, mundo };
    this.bar.innerHTML = `
      ${group('reino', '🏰 Mi reino', reino, (mine !== null && started ? Number(pend.court) || 0 : 0))}
      ${mine !== null && started ? `<button class="tb-action${glow('action')}" title="Cuenta en texto libre qué hace tu reino este año: leyes, impuestos, obras, intrigas… El Máster lo resuelve">✍ Acción del año${bubble(pend.action)}</button>
      <button class="tb-dec${glow('decisions')}" title="Los sucesos del año que esperan tu decisión: cada opción dice cuánto cuesta y a quién gusta">⚖ Sucesos${bubble(nDec)}</button>
      <button class="tb-orders ${this.open ? 'on' : ''}" title="Tus ejércitos y flotas: reclutar, marchar, navegar">⚔ Ejércitos${nOrders ? ` (${nOrders})` : ''}</button>` : ''}
      ${group('mundo', '🌍 El mundo', mundo, (Number(nProp) || 0) + (Number(pend.gazette) || 0))}
      <button class="tb-guide" title="El manual ilustrado del reino: cómo funciona cada cosa">📖 Manual</button>
      ${admin ? `<button class="tb-master" title="Resolver lo que espera: lo urgente primero">⚖ Mesa</button>
      <button class="tb-gm ${this.gmOn?.() ? 'on' : ''}" title="Verlo todo y tocar el mapa: ejércitos, dueños, sucesos y oro">👁 Ojo</button>` : ''}
      ${mine !== null && started ? `<button class="tb-ready ${ready ? 'on' : ''}${glow('ready')}" title="Cuando todos los reyes estén listos, pasa el año">${ready ? 'Listo ✓' : 'Pasar el año ⏳'}</button>` : ''}`;
    // El menú abierto va fuera de la barra (la barra recorta lo que sobresale).
    this.drop?.remove();
    this.drop = null;
    const openBtn = this.openMenu ? this.bar.querySelector<HTMLElement>(`.tb-menu[data-menu="${this.openMenu}"] .tb-group`) : null;
    if (openBtn && menus[this.openMenu!]?.length) {
      const drop = document.createElement('div');
      drop.className = 'tb-drop tb-menu';
      drop.setAttribute('role', 'menu');
      drop.innerHTML = menus[this.openMenu!].join('');
      this.bar.parentElement?.append(drop);
      const r = openBtn.getBoundingClientRect();
      const below = r.bottom + 300 < window.innerHeight;
      drop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 340))}px`;
      drop.style.top = below ? `${r.bottom + 6}px` : '';
      drop.style.bottom = below ? '' : `${window.innerHeight - r.top + 6}px`;
      drop.addEventListener('click', () => {
        this.openMenu = null;
        window.setTimeout(() => this.renderBar(), 0);
      });
      this.drop = drop;
    }
    this.bar.querySelectorAll<HTMLElement>('.tb-menu').forEach((m) =>
      m.querySelector('.tb-group')!.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openMenu = this.openMenu === m.dataset.menu ? null : m.dataset.menu!;
        this.renderBar();
      }),
    );
    const $ = (sel: string) => this.bar.querySelector(sel) ?? this.drop?.querySelector(sel) ?? null;
    $('.tb-gazette')?.addEventListener('click', () => openGazette(this.socket));
    $('.tb-history')?.addEventListener('click', () => this.onHistory?.());
    $('.tb-guide')?.addEventListener('click', () => openGuide('inicio'));
    $('.tb-throne')?.addEventListener('click', () => mine !== null && void openThrone(this.socket, this.world, mine, admin));
    $('.tb-talk')?.addEventListener('click', () => mine !== null && void openCourtTalk(this.socket, this.world, mine).then(() => window.dispatchEvent(new Event('rb-court-changed'))));
    $('.tb-inv')?.addEventListener('click', () => mine !== null && openInventory(this.socket, this.world, mine));
    $('.tb-role')?.addEventListener('click', () => mine !== null && void openRealmRole(this.socket, this.world, mine, (() => { const j = this.world.countries.get(mine)?.ruler?.journey; return j && !j.done ? 'viajes' : 'dioses'; })()));
    $('.tb-gm')?.addEventListener('click', () => {
      this.onGm?.();
      this.renderBar();
    });
    $('.tb-action')?.addEventListener('click', () => void openTurnAction(this.socket, this.world));
    $('.tb-sheet')?.addEventListener('click', () => mine !== null && void openNationSheet(this.socket, mine, admin));
    $('.tb-reports')?.addEventListener('click', () => void openReports(this.socket, this.world, mine, admin));
    $('.tb-master')?.addEventListener('click', () => void openMaster(this.socket, this.world));
    $('.tb-diplo')?.addEventListener('click', () => mine !== null && openDiplomacy(this.socket, this.world, mine));
    $('.tb-square')?.addEventListener('click', () => openSquare(this.socket, mine !== null));
    const dd = this.bar.querySelector<HTMLElement>('.tb-dropdown');
    $('.tb-admin')?.addEventListener('click', (e) => {
      if (!dd) return;
      dd.hidden = !dd.hidden;
      // La barra se desliza de lado: el menú se coloca fijo bajo (o sobre) su botón.
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const below = r.bottom + 4 + 140 < window.innerHeight;
      dd.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 250))}px`;
      dd.style.top = below ? `${r.bottom + 4}px` : '';
      dd.style.bottom = below ? '' : `${window.innerHeight - r.top + 4}px`;
      dd.style.right = 'auto';
    });
    $('.tb-dec')?.addEventListener('click', () => openDecisions(this.socket, this.world, this.myCountryId()));
    $('.tb-laws')?.addEventListener('click', () => openDecisions(this.socket, this.world, this.myCountryId()));
    $('.tb-eco')?.addEventListener('click', () => {
      this.toggle(true);
      this.renderBar();
    });
    $('.tb-orders')?.addEventListener('click', () => {
      this.toggle();
      this.renderBar();
    });
    $('.tb-ready')?.addEventListener('click', async () => {
      try {
        await request(this.socket, 'turn:ready', { ready: !ready });
      } catch (err) {
        this.notify((err as Error).message, true);
      }
    });
  }

  private renderPanel() {
    if (!this.open) return;
    const w = this.world;
    const cid = this.myCountryId();
    const c = cid !== null ? w.countries.get(cid) : undefined;
    const P = this.panel;
    if (!c) {
      P.innerHTML = '<p class="hint">No tienes reino.</p>';
      return;
    }
    const own = [...w.provinces.values()].filter((p) => p.countryId === c.id).sort((a, b) => a.name.localeCompare(b.name));
    const armies = w.armies.filter((a) => a.countryId === c.id);
    const income = own.reduce((s, p) => s + provinceIncome(p, w.areas.get(p.id), c), 0);
    const upkeep = armies.reduce((s, a) => s + armyUpkeep(a), 0);
    const spend = this.orders.recruit.reduce((s, r) => s + recruitCost(r.type, r.amount), 0) + (this.orders.ships ?? []).reduce((s, b) => s + shipCost(b.type, b.amount), 0);
    const pname = (id: number) => esc(w.provinces.get(id)?.name ?? '?');
    const fleets = w.fleets.filter((f) => f.countryId === c.id);
    const ports = own.filter((p) => p.buildings.port);
    // Flota propia en una zona que toca la provincia del ejército (para embarcar).
    const fleetFor = (pid: number) => fleets.find((f) => w.zones.get(f.zone)?.coast.includes(pid));
    const trait = (id: string) => GENERAL_TRAITS.find((t) => t.id === id);

    P.innerHTML = `
      <div class="re-head"><div class="hud-title">ÓRDENES · AÑO ${w.turn.year}</div><button class="close" aria-label="Cerrar">✕</button></div>
      <dl class="treasury">
        <dt title="El oro que tienes ahora">Tesoro</dt><dd>${fmt(c.treasury)} oro</dd>
        <dt title="Lo que entrará de tus provincias y lo que costará mantener ejércitos y flotas al pasar el año">Este año</dt><dd>+${fmt(income)} ingresos · −${fmt(upkeep)} tropas</dd>
        <dt title="Lo que cuestan los reclutamientos que has pedido este año">Reclutar</dt><dd>${fmt(spend)} oro${spend > c.treasury ? ' <b class="warn">¡no llega!</b>' : ''}</dd>
      </dl>
      <div class="op-tabs" role="tablist">${([['army', `⚔ Ejércitos (${armies.length})`], ['fleet', `⚓ Flotas (${fleets.length})`], ['recruit', `⛺ Reclutar${this.orders.recruit.length ? ` (${this.orders.recruit.length})` : ''}`]] as const).map(([k, l]) => `<button data-osec="${k}" class="${this.sec === k ? 'on' : ''}" role="tab">${l}</button>`).join('')}</div>
      <div class="op-sec" data-sec="army">
      <div class="hud-label">Tus ejércitos (${armies.length})</div>
      <ul class="armies">${armies.map((a) => {
        const move = this.orders.moves.find((m) => m.armyId === a.id);
        const dis = this.orders.disband.includes(a.id);
        const t = trait(a.general.trait);
        return `<li class="${a.id === this.selectedArmy ? 'on' : ''}" data-army="${a.id}">
          <div><b>${esc(a.name)}</b> · ${fmt(armySize(a.units))} hombres · moral ${a.morale}</div>
          <details class="army-detail"><summary title="Qué tropas lleva, cuánto rinden y cuánto cuestan">${UNIT_TYPES.filter((u) => a.units[u.id]).map((u) => `${fmt(a.units[u.id])} ${u.name.toLowerCase()}`).join(', ')} · ver desglose</summary>
            <table class="breakdown"><tr><th>Tropa</th><th title="Hombres">Hombres</th><th title="Fuerza al atacar por cada hombre">Ataque</th><th title="Fuerza al defender por cada hombre">Defensa</th><th title="Oro al año">Mant.</th></tr>
            ${UNIT_TYPES.filter((u) => a.units[u.id]).map((u) => `<tr><td>${u.name}</td><td>${fmt(a.units[u.id])}</td><td>×${u.attack}</td><td>×${u.defense}</td><td>${fmt(Math.round((a.units[u.id] / 100) * u.upkeep))}</td></tr>`).join('')}</table>
            <small title="Fuerza en llanura, sin murallas ni ríos: sirve para comparar ejércitos">Fuerza en campo abierto: ⚔ ${fmt(Math.round(armyStrength(a, 'attack', { terrain: 1, walls: 0, riverCrossing: false })))} al atacar · 🛡 ${fmt(Math.round(armyStrength(a, 'defense', { terrain: 1, walls: 0, riverCrossing: false })))} al defender</small>
            <small title="La moral multiplica la fuerza: con 100 rinde un 100 %, con 50 un 75 %">Moral ${a.morale}: rinde al ${Math.round((0.5 + a.morale / 200) * 100)} %</small>
            ${a.weapon && itemDefOf(a.weapon) ? `<small title="Arma legendaria del general">🗡 ${esc(itemDefOf(a.weapon)!.name)}: ${esc(itemDefOf(a.weapon)!.desc)}</small>` : ''}
            <small>Mantenimiento total: ${fmt(Math.round(armyUpkeep(a)))} oro al año</small>
          </details>
          <small>En ${pname(a.province)} · ${esc(a.general.name)}${t ? ` (${t.name}: ${t.desc})` : ''}</small>
          ${(() => {
            const plan = this.planOf(a.id);
            if (!plan.path.length) return '';
            const yrs = routeYears(w.graph, a.province, plan.path, plan.hidden);
            return `<small class="order">→ ${plan.hidden ? 'Marcha oculta' : 'Marcha'} a ${pname(plan.path[plan.path.length - 1])} · ${yrs <= 1 ? 'llega este año' : `${yrs} años`}${plan.path.length > 1 ? ` (pasa por ${plan.path.slice(0, -1).slice(0, 3).map(pname).join(', ')}${plan.path.length > 4 ? '…' : ''})` : ''}</small>`;
          })()}${dis ? '<small class="order">→ Se disuelve para siempre al acabar el año</small>' : ''}
          <div class="row">
            <button data-move="${a.id}" class="${this.moveArmy === a.id ? 'armed' : ''}">${this.moveArmy === a.id ? 'Elige destino en el mapa…' : 'Marchar'}</button>
            ${this.planOf(a.id).path.length ? `<button data-halt="${a.id}">Detenerse</button>` : ''}
            <button data-hide="${a.id}" class="${this.planOf(a.id).hidden ? 'on' : ''}" title="Marcha oculta: cuesta ${hiddenMarchCost(armySize(a.units))} oro al año, no usa los caminos y los espías pueden descubrirla">${this.planOf(a.id).hidden ? '🌫 Oculta' : '🌫 Ocultar'}</button>
            <button data-disband="${a.id}" class="${dis ? 'on' : ''}" title="Licenciar es disolver: al acabar el año el ejército desaparece para siempre y sus hombres vuelven a casa (suman población). Ya no cuesta mantenimiento, pero no se recupera: habría que reclutar de nuevo.">${dis ? 'No licenciar' : 'Licenciar (disolver)'}</button>
            ${fleetFor(a.province) && !(this.orders.embark ?? []).some((e) => e.armyId === a.id) ? `<button data-embark="${a.id}" data-efleet="${fleetFor(a.province)!.id}">Embarcar</button>` : ''}
          </div>
        </li>`;
      }).join('') || '<li class="empty">Aún no tienes ejércitos. Recluta abajo.</li>'}</ul>
      </div>
      <div class="op-sec" data-sec="fleet">
      <div class="hud-label">Tus flotas (${fleets.length})</div>
      <ul class="armies">${fleets.map((f) => {
        const mv = (this.orders.fleetMoves ?? []).find((m) => m.fleetId === f.id);
        const ld = (this.orders.land ?? []).find((l) => l.fleetId === f.id);
        const tr = ADMIRAL_TRAITS.find((t) => t.id === f.admiral.trait);
        const cargo = f.cargo.reduce((t, a) => t + menOf(a.units), 0) + (this.orders.embark ?? []).filter((e) => e.fleetId === f.id).reduce((t, e) => t + menOf(armies.find((a) => a.id === e.armyId)?.units ?? { levies: 0, infantry: 0, cavalry: 0, artillery: 0 }), 0);
        return `<li class="${f.id === this.selectedFleet ? 'on' : ''}" data-fleet="${f.id}">
          <div><b>⚓ ${esc(f.name)}</b> · ${SHIP_TYPES.filter((t) => f.ships[t.id]).map((t) => `${f.ships[t.id]} ${t.name.toLowerCase()}${f.ships[t.id] > 1 ? 's' : ''}`).join(', ')}</div>
          <small>En ${esc(w.zones.get(f.zone)?.name ?? '?')} · ${esc(f.admiral.name)}${tr ? ` (${tr.name}: ${tr.desc})` : ''} · moral ${f.morale}</small>
          <small>A bordo ${fmt(cargo)}/${fmt(fleetCapacity(f))} soldados · mantenimiento ${fmt(fleetUpkeep(f))} oro/año</small>
          <details class="army-detail"><summary title="Barcos, su fuerza y su carga">Ver desglose de la flota</summary>
            <table class="breakdown"><tr><th>Barco</th><th>Nº</th><th title="Fuerza al atacar por barco">Ataque</th><th title="Fuerza al defender por barco">Defensa</th><th title="Soldados que lleva cada barco">Carga</th><th title="Oro al año">Mant.</th></tr>
            ${SHIP_TYPES.filter((t) => f.ships[t.id]).map((t) => `<tr title="${t.desc}"><td>${t.name}</td><td>${f.ships[t.id]}</td><td>${t.attack}</td><td>${t.defense}</td><td>${t.capacity}</td><td>${t.upkeep * f.ships[t.id]}</td></tr>`).join('')}</table>
            <small title="Suma de ataque y defensa de todos sus barcos">Fuerza: ⚔ ${SHIP_TYPES.reduce((s, t) => s + f.ships[t.id] * t.attack, 0)} · 🛡 ${SHIP_TYPES.reduce((s, t) => s + f.ships[t.id] * t.defense, 0)}</small>
          </details>
          ${mv ? `<small class="order">→ Navega a ${esc(w.zones.get(mv.to)?.name ?? '?')}</small>` : ''}${ld ? `<small class="order">→ Desembarca en ${pname(ld.province)}</small>` : ''}
          <div class="row">
            <button data-fmove="${f.id}" class="${this.moveFleet === f.id ? 'armed' : ''}">${this.moveFleet === f.id ? 'Elige zona de mar…' : 'Navegar'}</button>
            <button data-fland="${f.id}" class="${this.landFleet === f.id ? 'armed' : ''}">${this.landFleet === f.id ? 'Elige costa…' : 'Desembarcar'}</button>
            ${mv || ld ? `<button data-fstay="${f.id}">Anular</button>` : ''}
          </div>
        </li>`;
      }).join('') || '<li class="empty">Sin flotas. Construye barcos en un puerto.</li>'}</ul>
      ${ports.length ? `<div class="hud-label">Astilleros</div>
      <div class="grid2">
        <label>Puerto <select id="sh-prov">${ports.map((p) => `<option value="${p.id}">${esc(p.name)} (hasta ${portCapacity(p.buildings.port)} barcos al año)</option>`).join('')}</select></label>
        <label>Barco <select id="sh-type">${SHIP_TYPES.map((t) => `<option value="${t.id}">${t.name} · ${t.cost} oro · ${t.desc}</option>`).join('')}</select></label>
        <label>Cuántos <input id="sh-amount" type="number" min="1" max="10" value="1"></label>
        <label>&nbsp;<button id="sh-add">Encargar</button></label>
      </div>` : '<p class="hint">No tienes puertos. Las provincias de costa pueden tener puerto (nivel 1–3).</p>'}
      ${(this.orders.ships ?? []).length ? `<ul class="factors">${(this.orders.ships ?? []).map((b, i) => `<li><span>${b.amount} ${SHIP_TYPES.find((t) => t.id === b.type)!.name.toLowerCase()} en ${pname(b.province)} (${shipCost(b.type, b.amount)} oro)</span><button data-unship="${i}" aria-label="Quitar">✕</button></li>`).join('')}</ul>` : ''}
      ${(this.orders.embark ?? []).length ? `<ul class="factors">${(this.orders.embark ?? []).map((e, i) => `<li><span>${esc(armies.find((a) => a.id === e.armyId)?.name ?? '?')} embarca en ${esc(fleets.find((f) => f.id === e.fleetId)?.name ?? '?')}</span><button data-unembark="${i}" aria-label="Quitar">✕</button></li>`).join('')}</ul>` : ''}
      </div>
      <div class="op-sec" data-sec="recruit">
      <div class="hud-label">Reclutar</div>
      <div class="grid2">
        <label>Provincia <select id="rc-prov">${own.map((p) => `<option value="${p.id}">${esc(p.name)} (máx. ${fmt(recruitLimit(p, c))})</option>`).join('')}</select></label>
        <label>Tropa <select id="rc-type">${UNIT_TYPES.map((u) => `<option value="${u.id}">${u.name} · ${u.cost} oro/100</option>`).join('')}</select></label>
        <label>Hombres <input id="rc-amount" type="number" min="${UNIT_BLOCK}" step="${UNIT_BLOCK}" value="500"></label>
        <label>&nbsp;<button id="rc-add">Añadir orden</button></label>
      </div>
      <p class="rc-preview"></p>
      <p class="hint">Las tropas salen de la población de la provincia. Si ya tienes un ejército allí, se unen a él. Cada 100 hombres cuestan oro al reclutar y cada año en mantenimiento.</p>
      ${this.orders.recruit.length ? `<div class="hud-label">Reclutamientos pedidos</div><ul class="factors">${this.orders.recruit.map((r, i) => `<li><span>${fmt(r.amount)} ${UNIT_TYPES.find((u) => u.id === r.type)!.name.toLowerCase()} en ${pname(r.province)} (${recruitCost(r.type, r.amount)} oro)</span><button data-unrecruit="${i}" aria-label="Quitar">✕</button></li>`).join('')}</ul>` : ''}
      </div>
      <p class="hint">Todo se resuelve a la vez al acabar el año. Nadie ve tus órdenes hasta entonces.</p>`;
    P.dataset.sec = this.sec;
    P.querySelectorAll<HTMLButtonElement>('[data-osec]').forEach((b) =>
      b.addEventListener('click', () => {
        this.sec = b.dataset.osec as typeof this.sec;
        this.renderPanel();
      }),
    );

    P.querySelector('.close')!.addEventListener('click', () => {
      this.toggle(false);
      this.renderBar();
    });
    P.querySelectorAll<HTMLElement>('[data-army]').forEach((li) =>
      li.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).tagName === 'BUTTON') return;
        this.selectedArmy = Number(li.dataset.army);
        const a = this.world.armies.find((x) => x.id === this.selectedArmy);
        if (a) this.onFocus?.(a.province);
        this.onOrdersChanged();
        this.renderPanel();
      }),
    );
    // Destino escribiendo (también provincias extranjeras, por cercanía).
    P.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((b) => {
      const id = Number(b.dataset.move);
      const a = this.world.armies.find((x) => x.id === id);
      if (!a) return;
      b.closest('.row')?.after(destinationInput(this.world, a.province, (pid) => void this.marchTo(id, pid, false)));
    });
    P.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = Number(b.dataset.move);
        this.moveArmy = this.moveArmy === id ? null : id;
        this.selectedArmy = id;
        const a = this.world.armies.find((x) => x.id === id);
        if (a && this.moveArmy !== null) this.onFocus?.(a.province);
        this.onOrdersChanged();
        this.renderPanel();
        if (this.moveArmy !== null) this.notify('Haz clic en la provincia de destino (o arrastra el estandarte). El camino lo traza el juego.');
      }),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-halt]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = Number(b.dataset.halt);
        const a = this.world.armies.find((x) => x.id === id);
        if (a) void this.save({ ...this.orders, moves: [...this.orders.moves.filter((m) => m.armyId !== id), { armyId: id, to: a.province, path: [], hidden: !!a.hidden }] });
      }),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-hide]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = Number(b.dataset.hide);
        const a = this.world.armies.find((x) => x.id === id);
        if (!a) return;
        const plan = this.planOf(id);
        void this.save({ ...this.orders, moves: [...this.orders.moves.filter((m) => m.armyId !== id), { armyId: id, to: plan.path[plan.path.length - 1] ?? a.province, path: plan.path, hidden: !plan.hidden }] });
      }),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-stay]').forEach((b) =>
      b.addEventListener('click', () => this.save({ ...this.orders, moves: this.orders.moves.filter((m) => m.armyId !== Number(b.dataset.stay)) })),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-disband]').forEach((b) =>
      b.addEventListener('click', async () => {
        const id = Number(b.dataset.disband);
        const on = this.orders.disband.includes(id);
        if (!on) {
          const a = this.world.armies.find((x) => x.id === id);
          const men = a ? Object.values(a.units).reduce((s, n) => s + n, 0) : 0;
          const ok = await confirmIrreversible({
            title: `Licenciar ${a?.name ?? 'el ejército'}`,
            lines: [
              `Al acabar el año, ${a?.name ?? 'este ejército'} (${men.toLocaleString('es-ES')} hombres) se disuelve para siempre.`,
              'Sus soldados vuelven a casa y suman población, y dejas de pagar su mantenimiento.',
              'No se puede recuperar: habría que reclutar de nuevo. Puedes desmarcarlo antes de que acabe el año.',
            ],
            ok: 'Sí, licenciarlo',
          });
          if (!ok) return;
        }
        void this.save({
          ...this.orders,
          moves: this.orders.moves.filter((m) => m.armyId !== id),
          disband: on ? this.orders.disband.filter((d) => d !== id) : [...this.orders.disband, id],
        });
      }),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-unrecruit]').forEach((b) =>
      b.addEventListener('click', () => this.save({ ...this.orders, recruit: this.orders.recruit.filter((_, i) => i !== Number(b.dataset.unrecruit)) })),
    );
    P.querySelectorAll<HTMLElement>('[data-fleet]').forEach((li) =>
      li.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).tagName === 'BUTTON') return;
        this.selectedFleet = Number(li.dataset.fleet);
        const f = this.world.fleets.find((x) => x.id === this.selectedFleet);
        const z = f ? this.world.zones.get(f.zone) : undefined;
        if (z) this.onFocusCell?.(z.anchor);
        this.onOrdersChanged();
        this.renderPanel();
      }),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-fmove]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = Number(b.dataset.fmove);
        this.moveFleet = this.moveFleet === id ? null : id;
        this.landFleet = null;
        this.moveArmy = null;
        this.selectedFleet = id;
        this.renderPanel();
        if (this.moveFleet !== null) this.notify('Haz clic en una zona de mar vecina.');
      }),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-fland]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = Number(b.dataset.fland);
        this.landFleet = this.landFleet === id ? null : id;
        this.moveFleet = null;
        this.moveArmy = null;
        this.selectedFleet = id;
        this.renderPanel();
        if (this.landFleet !== null) this.notify('Haz clic en la provincia de costa donde quieres desembarcar (tras navegar, si navegas).');
      }),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-fstay]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = Number(b.dataset.fstay);
        void this.save({ ...this.orders, fleetMoves: (this.orders.fleetMoves ?? []).filter((m) => m.fleetId !== id), land: (this.orders.land ?? []).filter((l) => l.fleetId !== id) });
      }),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-embark]').forEach((b) =>
      b.addEventListener('click', () => {
        const armyId = Number(b.dataset.embark), fleetId = Number(b.dataset.efleet);
        void this.save({ ...this.orders, moves: this.orders.moves.filter((m) => m.armyId !== armyId), embark: [...(this.orders.embark ?? []), { armyId, fleetId }] });
      }),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-unembark]').forEach((b) =>
      b.addEventListener('click', () => this.save({ ...this.orders, embark: (this.orders.embark ?? []).filter((_, i) => i !== Number(b.dataset.unembark)) })),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-unship]').forEach((b) =>
      b.addEventListener('click', () => this.save({ ...this.orders, ships: (this.orders.ships ?? []).filter((_, i) => i !== Number(b.dataset.unship)) })),
    );
    P.querySelector('#sh-add')?.addEventListener('click', () => {
      const province = Number(P.querySelector<HTMLSelectElement>('#sh-prov')!.value);
      const type = P.querySelector<HTMLSelectElement>('#sh-type')!.value as ShipType;
      const amount = Math.max(1, Math.round(Number(P.querySelector<HTMLInputElement>('#sh-amount')!.value) || 1));
      void this.save({ ...this.orders, ships: [...(this.orders.ships ?? []), { province, type, amount }] });
    });
    const rcPreview = () => {
      const el = P.querySelector<HTMLElement>('.rc-preview');
      if (!el) return;
      const prov = this.world.provinces.get(Number(P.querySelector<HTMLSelectElement>('#rc-prov')?.value));
      const type = P.querySelector<HTMLSelectElement>('#rc-type')?.value as UnitType;
      const amount = Math.round(Number(P.querySelector<HTMLInputElement>('#rc-amount')?.value) / UNIT_BLOCK) * UNIT_BLOCK;
      const u = UNIT_TYPES.find((x) => x.id === type);
      if (!prov || !u || amount < UNIT_BLOCK) return void (el.innerHTML = '');
      const cost = recruitCost(type, amount);
      const limit = recruitLimit(prov, c);
      el.innerHTML = fxChips({
        cost,
        does: [`${fmt(amount)} ${u.name.toLowerCase()} en ${prov.name}`, `−${fmt(Math.round((amount / 100) * u.upkeep))} oro/año de mantenimiento`, `${prov.name} pierde ${fmt(amount)} habitantes`],
        hates: amount > limit ? [`no hay tantos: máximo ${fmt(limit)}`] : cost > c.treasury - spend ? ['no llega el oro'] : [],
      });
    };
    P.querySelectorAll('#rc-prov, #rc-type, #rc-amount').forEach((x) => x.addEventListener('input', rcPreview));
    rcPreview();
    P.querySelector('#rc-add')?.addEventListener('click', () => {
      const province = Number(P.querySelector<HTMLSelectElement>('#rc-prov')!.value);
      const type = P.querySelector<HTMLSelectElement>('#rc-type')!.value as UnitType;
      const raw = Math.round(Number(P.querySelector<HTMLInputElement>('#rc-amount')!.value) / UNIT_BLOCK) * UNIT_BLOCK;
      if (!province || raw < UNIT_BLOCK) return this.notify(`Recluta al menos ${UNIT_BLOCK} hombres.`, true);
      void this.save({ ...this.orders, recruit: [...this.orders.recruit, { province, type, amount: raw, armyId: null }] });
    });
  }
}
