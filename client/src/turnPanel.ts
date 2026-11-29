import {
  armySize,
  armyUpkeep,
  emptyOrders,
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

const fmt = (n: number) => Math.round(n).toLocaleString('es-ES');

/**
 * Barra del año (arriba) y panel de órdenes del rey: ejércitos, reclutar,
 * marchar y licenciar. Las órdenes se guardan en el servidor al momento y son
 * secretas hasta que termina el año.
 */
export class TurnPanel {
  orders: Orders = emptyOrders();
  selectedArmy: number | null = null;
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
  /** Lo pone el visor: el admin ve la Mesa del Máster. */
  private admin = false;
  get isAdmin() {
    return this.admin;
  }
  set isAdmin(v: boolean) {
    this.admin = v;
    this.renderBar();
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
  }

  destroy() {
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
    if (f.countryId === this.myCountryId()) this.toggle(true);
    this.onOrdersChanged();
    this.renderPanel();
  }

  /** Clic en una provincia mientras un ejército espera destino. Devuelve true si lo ha usado. */
  async provinceClicked(pid: number): Promise<boolean> {
    if (this.moveArmy === null) return false;
    const armyId = this.moveArmy;
    this.moveArmy = null;
    const next: Orders = { ...this.orders, moves: [...this.orders.moves.filter((m) => m.armyId !== armyId), { armyId, to: pid }], disband: this.orders.disband.filter((d) => d !== armyId) };
    await this.save(next);
    return true;
  }

  selectArmy(id: number) {
    const a = this.world.armies.find((x) => x.id === id);
    if (!a) return;
    this.selectedArmy = id;
    if (a.countryId === this.myCountryId()) this.toggle(true);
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
    const nDec = pendingDecisions(w, mine);
    const nProp = pendingProposals(w, mine);
    const started = w.meta.started;
    const admin = this.admin;
    this.bar.innerHTML = `
      ${mine !== null && started ? `<button class="tb-action" title="Cuenta en texto libre qué hace tu reino este año; el Máster lo resuelve">✍ Acción del turno</button>
      <button class="tb-sheet" title="Tu ficha de nación y la historia de tu reino">📜 Mi reino</button>
      <button class="tb-reports" title="Las cartas de tu maestro espía">🕵 Informes</button>` : ''}
      ${admin ? `<button class="tb-master" title="Resolver las acciones de los reyes">⚖ Mesa del Máster</button>` : ''}
      ${mine !== null && started ? `<button class="tb-orders ${this.open ? 'on' : ''}" title="Tus ejércitos y flotas: reclutar, marchar, navegar">⚔ Ejércitos${nOrders ? ` (${nOrders})` : ''}</button>
      <button class="tb-diplo ${nProp ? 'armed' : ''}" title="Cartas privadas, pactos, bodas y festivales con otros reyes">✉ Diplomacia${nProp ? ` (${nProp})` : ''}</button>` : ''}
      <button class="tb-square" title="La plaza pública: discursos, proclamas y retos ante todos los reinos">🗣 Plaza</button>
      <button class="tb-gazette" title="El periódico de todos los reinos">📰 Gaceta</button>
      ${mine !== null && started ? `<span class="tb-menu">
        <button class="tb-admin ${nDec ? 'armed' : ''}" title="Sucesos del año, leyes, imprenta y economía">⚙ Gobierno${nDec ? ` (${nDec})` : ''} ▾</button>
        <span class="tb-dropdown" hidden>
          <button class="tb-dec">Sucesos y decisiones del año</button>
          <button class="tb-laws">Leyes, impuestos e imprenta</button>
          <button class="tb-eco">Economía, reclutas y astilleros</button>
        </span>
      </span>
      <button class="tb-ready ${ready ? 'on' : ''}" title="Cuando todos los reyes estén listos, pasa el año">${ready ? 'Listo ✓' : 'Pasar el año ⏳'}</button>` : ''}`;
    this.bar.querySelector('.tb-gazette')!.addEventListener('click', () => openGazette(this.socket));
    this.bar.querySelector('.tb-action')?.addEventListener('click', () => void openTurnAction(this.socket, this.world));
    this.bar.querySelector('.tb-sheet')?.addEventListener('click', () => mine !== null && void openNationSheet(this.socket, mine, admin));
    this.bar.querySelector('.tb-reports')?.addEventListener('click', () => void openReports(this.socket, this.world, mine, admin));
    this.bar.querySelector('.tb-master')?.addEventListener('click', () => void openMaster(this.socket, this.world));
    this.bar.querySelector('.tb-diplo')?.addEventListener('click', () => mine !== null && openDiplomacy(this.socket, this.world, mine));
    this.bar.querySelector('.tb-square')!.addEventListener('click', () => openSquare(this.socket, mine !== null));
    const dd = this.bar.querySelector<HTMLElement>('.tb-dropdown');
    this.bar.querySelector('.tb-admin')?.addEventListener('click', (e) => {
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
    this.bar.querySelector('.tb-dec')?.addEventListener('click', () => openDecisions(this.socket, this.world, this.myCountryId()));
    this.bar.querySelector('.tb-laws')?.addEventListener('click', () => openDecisions(this.socket, this.world, this.myCountryId()));
    this.bar.querySelector('.tb-eco')?.addEventListener('click', () => {
      this.toggle(true);
      this.renderBar();
    });
    this.bar.querySelector('.tb-orders')?.addEventListener('click', () => {
      this.toggle();
      this.renderBar();
    });
    this.bar.querySelector('.tb-ready')?.addEventListener('click', async () => {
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
        <dt>Tesoro</dt><dd>${fmt(c.treasury)} oro</dd>
        <dt>Este año</dt><dd>+${fmt(income)} ingresos · −${fmt(upkeep)} tropas</dd>
        <dt>Reclutar</dt><dd>${fmt(spend)} oro${spend > c.treasury ? ' <b class="warn">¡no llega!</b>' : ''}</dd>
      </dl>
      <div class="hud-label">Tus ejércitos (${armies.length})</div>
      <ul class="armies">${armies.map((a) => {
        const move = this.orders.moves.find((m) => m.armyId === a.id);
        const dis = this.orders.disband.includes(a.id);
        const t = trait(a.general.trait);
        return `<li class="${a.id === this.selectedArmy ? 'on' : ''}" data-army="${a.id}">
          <div><b>${esc(a.name)}</b> · ${fmt(armySize(a.units))} hombres · moral ${a.morale}</div>
          <small>${UNIT_TYPES.filter((u) => a.units[u.id]).map((u) => `${fmt(a.units[u.id])} ${u.name.toLowerCase()}`).join(', ')}</small>
          <small>En ${pname(a.province)} · ${esc(a.general.name)}${t ? ` (${t.name}: ${t.desc})` : ''}</small>
          ${move ? `<small class="order">→ Marcha a ${pname(move.to)}</small>` : ''}${dis ? '<small class="order">→ Se licencia</small>' : ''}
          <div class="row">
            <button data-move="${a.id}" class="${this.moveArmy === a.id ? 'armed' : ''}">${this.moveArmy === a.id ? 'Elige destino en el mapa…' : 'Marchar'}</button>
            ${move ? `<button data-stay="${a.id}">Quedarse</button>` : ''}
            <button data-disband="${a.id}" class="${dis ? 'on' : ''}">${dis ? 'No licenciar' : 'Licenciar'}</button>
            ${fleetFor(a.province) && !(this.orders.embark ?? []).some((e) => e.armyId === a.id) ? `<button data-embark="${a.id}" data-efleet="${fleetFor(a.province)!.id}">Embarcar</button>` : ''}
          </div>
        </li>`;
      }).join('') || '<li class="empty">Aún no tienes ejércitos. Recluta abajo.</li>'}</ul>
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
        <label>Puerto <select id="sh-prov">${ports.map((p) => `<option value="${p.id}">${esc(p.name)} (nivel ${p.buildings.port}, máx. ${portCapacity(p.buildings.port)})</option>`).join('')}</select></label>
        <label>Barco <select id="sh-type">${SHIP_TYPES.map((t) => `<option value="${t.id}">${t.name} · ${t.cost} oro · ${t.desc}</option>`).join('')}</select></label>
        <label>Cuántos <input id="sh-amount" type="number" min="1" max="10" value="1"></label>
        <label>&nbsp;<button id="sh-add">Encargar</button></label>
      </div>` : '<p class="hint">No tienes puertos. Las provincias de costa pueden tener puerto (nivel 1–3).</p>'}
      ${(this.orders.ships ?? []).length ? `<ul class="factors">${(this.orders.ships ?? []).map((b, i) => `<li><span>${b.amount} ${SHIP_TYPES.find((t) => t.id === b.type)!.name.toLowerCase()} en ${pname(b.province)} (${shipCost(b.type, b.amount)} oro)</span><button data-unship="${i}" aria-label="Quitar">✕</button></li>`).join('')}</ul>` : ''}
      ${(this.orders.embark ?? []).length ? `<ul class="factors">${(this.orders.embark ?? []).map((e, i) => `<li><span>${esc(armies.find((a) => a.id === e.armyId)?.name ?? '?')} embarca en ${esc(fleets.find((f) => f.id === e.fleetId)?.name ?? '?')}</span><button data-unembark="${i}" aria-label="Quitar">✕</button></li>`).join('')}</ul>` : ''}
      <div class="hud-label">Reclutar</div>
      <div class="grid2">
        <label>Provincia <select id="rc-prov">${own.map((p) => `<option value="${p.id}">${esc(p.name)} (máx. ${fmt(recruitLimit(p, c))})</option>`).join('')}</select></label>
        <label>Tropa <select id="rc-type">${UNIT_TYPES.map((u) => `<option value="${u.id}">${u.name} · ${u.cost} oro/100</option>`).join('')}</select></label>
        <label>Hombres <input id="rc-amount" type="number" min="${UNIT_BLOCK}" step="${UNIT_BLOCK}" value="500"></label>
        <label>&nbsp;<button id="rc-add">Añadir orden</button></label>
      </div>
      <p class="hint">Las tropas salen de la población de la provincia. Si ya tienes un ejército allí, se unen a él. Cada 100 hombres cuestan oro al reclutar y cada año en mantenimiento.</p>
      ${this.orders.recruit.length ? `<div class="hud-label">Reclutamientos pedidos</div><ul class="factors">${this.orders.recruit.map((r, i) => `<li><span>${fmt(r.amount)} ${UNIT_TYPES.find((u) => u.id === r.type)!.name.toLowerCase()} en ${pname(r.province)} (${recruitCost(r.type, r.amount)} oro)</span><button data-unrecruit="${i}" aria-label="Quitar">✕</button></li>`).join('')}</ul>` : ''}
      <p class="hint">Todo se resuelve a la vez al acabar el año. Nadie ve tus órdenes hasta entonces.</p>`;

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
    P.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = Number(b.dataset.move);
        this.moveArmy = this.moveArmy === id ? null : id;
        this.selectedArmy = id;
        const a = this.world.armies.find((x) => x.id === id);
        if (a && this.moveArmy !== null) this.onFocus?.(a.province);
        this.onOrdersChanged();
        this.renderPanel();
        if (this.moveArmy !== null) this.notify('Haz clic en una provincia vecina para marchar allí.');
      }),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-stay]').forEach((b) =>
      b.addEventListener('click', () => this.save({ ...this.orders, moves: this.orders.moves.filter((m) => m.armyId !== Number(b.dataset.stay)) })),
    );
    P.querySelectorAll<HTMLButtonElement>('[data-disband]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = Number(b.dataset.disband);
        const on = this.orders.disband.includes(id);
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
    P.querySelector('#rc-add')?.addEventListener('click', () => {
      const province = Number(P.querySelector<HTMLSelectElement>('#rc-prov')!.value);
      const type = P.querySelector<HTMLSelectElement>('#rc-type')!.value as UnitType;
      const raw = Math.round(Number(P.querySelector<HTMLInputElement>('#rc-amount')!.value) / UNIT_BLOCK) * UNIT_BLOCK;
      if (!province || raw < UNIT_BLOCK) return this.notify(`Recluta al menos ${UNIT_BLOCK} hombres.`, true);
      void this.save({ ...this.orders, recruit: [...this.orders.recruit, { province, type, amount: raw, armyId: null }] });
    });
  }
}
