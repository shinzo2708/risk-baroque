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
} from '@risk/shared';
import type { WorldModel } from './world';
import { esc, request, type GameSocket } from './net';
import { openGazette } from './gazette';
import { openDecisions, pendingDecisions } from './decisions';
import { openDiplomacy, pendingProposals } from './diplomacyPanel';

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
  /** Lo pone la vista: centra el mapa en una provincia. */
  onFocus: ((province: number) => void) | null = null;
  private bar: HTMLElement;
  private panel: HTMLElement;
  private open = false;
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
    this.timer = window.setInterval(() => this.renderBar(), 1000);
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
        this.orders = o;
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
    if (!w.meta.started) {
      this.bar.innerHTML = `<span class="tb-year">Preparación</span><span class="tb-info">La partida aún no ha empezado</span><button class="tb-gazette">Gaceta</button>`;
    } else {
      this.bar.innerHTML = `
        <span class="tb-year">Año ${t.year}</span>
        <span class="tb-info">${t.ready.length}/${kings.length} reyes listos${left}</span>
        ${mine !== null ? `<button class="tb-orders ${this.open ? 'on' : ''}">Órdenes${this.orders.recruit.length + this.orders.moves.length + this.orders.disband.length ? ` (${this.orders.recruit.length + this.orders.moves.length + this.orders.disband.length})` : ''}</button>
        <button class="tb-decisions ${pendingDecisions(w, mine) ? 'armed' : ''}">Decisiones${pendingDecisions(w, mine) ? ` (${pendingDecisions(w, mine)})` : ''}</button>
        <button class="tb-diplo ${pendingProposals(w, mine) ? 'armed' : ''}">Diplomacia${pendingProposals(w, mine) ? ` (${pendingProposals(w, mine)})` : ''}</button>
        <button class="tb-ready ${ready ? 'on' : ''}">${ready ? 'Listo ✓' : 'Pasar el año'}</button>` : ''}
        <button class="tb-gazette">Gaceta</button>`;
    }
    this.bar.querySelector('.tb-gazette')!.addEventListener('click', () => openGazette(this.socket));
    this.bar.querySelector('.tb-diplo')?.addEventListener('click', () => mine !== null && openDiplomacy(this.socket, this.world, mine));
    this.bar.querySelector('.tb-decisions')?.addEventListener('click', () => openDecisions(this.socket, this.world, this.myCountryId()));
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
    const spend = this.orders.recruit.reduce((s, r) => s + recruitCost(r.type, r.amount), 0);
    const pname = (id: number) => esc(w.provinces.get(id)?.name ?? '?');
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
          </div>
        </li>`;
      }).join('') || '<li class="empty">Aún no tienes ejércitos. Recluta abajo.</li>'}</ul>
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
    P.querySelector('#rc-add')?.addEventListener('click', () => {
      const province = Number(P.querySelector<HTMLSelectElement>('#rc-prov')!.value);
      const type = P.querySelector<HTMLSelectElement>('#rc-type')!.value as UnitType;
      const raw = Math.round(Number(P.querySelector<HTMLInputElement>('#rc-amount')!.value) / UNIT_BLOCK) * UNIT_BLOCK;
      if (!province || raw < UNIT_BLOCK) return this.notify(`Recluta al menos ${UNIT_BLOCK} hombres.`, true);
      void this.save({ ...this.orders, recruit: [...this.orders.recruit, { province, type, amount: raw, armyId: null }] });
    });
  }
}
