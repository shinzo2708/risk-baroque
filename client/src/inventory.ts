import { armySize, ITEM_KIND_NAMES, itemDef, type ItemDef } from '@risk/shared';
import { confirmIrreversible } from './confirm';
import { esc, request, type GameSocket } from './net';
import type { WorldModel } from './world';

/** Icono de un objeto en pixel art (16×16, se muestra ampliado). */
export function drawItemIcon(cv: HTMLCanvasElement, d: ItemDef) {
  cv.width = 16;
  cv.height = 16;
  const c = cv.getContext('2d')!;
  const px = (x: number, y: number, w: number, h: number, col: string) => {
    c.fillStyle = col;
    c.fillRect(x, y, w, h);
  };
  const INK = '#2a1f16', col = d.color;
  switch (d.kind) {
    case 'reliquia':
      // Cáliz o relicario con un brillo.
      px(4, 2, 8, 1, INK); px(3, 3, 10, 4, INK); px(4, 3, 8, 3, col);
      px(5, 4, 2, 1, '#fff6c8');
      px(7, 7, 2, 4, INK); px(7, 7, 2, 3, col);
      px(4, 11, 8, 3, INK); px(5, 12, 6, 1, col);
      px(1, 1, 1, 1, '#ffe07a'); px(14, 2, 1, 1, '#ffe07a'); px(13, 9, 1, 1, '#ffe07a');
      break;
    case 'joya':
      // Gema tallada con facetas.
      px(5, 3, 6, 1, INK); px(3, 4, 10, 1, INK); px(2, 5, 12, 3, INK); px(3, 8, 10, 2, INK); px(5, 10, 6, 2, INK); px(7, 12, 2, 1, INK);
      px(5, 4, 6, 1, col); px(3, 5, 10, 3, col); px(4, 8, 8, 2, col); px(6, 10, 4, 1, col);
      px(4, 5, 3, 1, '#ffffff'); px(9, 6, 2, 1, 'rgba(0,0,0,.25)'); px(6, 8, 4, 1, 'rgba(0,0,0,.2)');
      break;
    case 'mapa':
      // Pergamino enrollado con un mapa y una X.
      px(1, 3, 14, 10, INK); px(2, 4, 12, 8, '#efe4c8');
      px(1, 2, 2, 12, INK); px(13, 2, 2, 12, INK);
      px(3, 6, 4, 1, col); px(6, 7, 3, 1, col); px(8, 8, 3, 1, col);
      px(10, 5, 1, 1, '#c8102e'); px(11, 6, 1, 1, '#c8102e'); px(10, 7, 1, 1, '#c8102e'); px(12, 5, 1, 1, '#c8102e'); px(12, 7, 1, 1, '#c8102e');
      break;
    case 'carta':
      // Sobre lacrado.
      px(1, 4, 14, 9, INK); px(2, 5, 12, 7, col);
      for (let k = 0; k < 6; k++) { px(2 + k, 5 + k, 1, 1, INK); px(13 - k, 5 + k, 1, 1, INK); }
      px(7, 9, 3, 3, '#8a1f2b'); px(8, 10, 1, 1, '#c9921e');
      break;
    case 'arma':
      if (d.id.includes('arcabuz')) {
        px(1, 7, 13, 2, INK); px(2, 7, 11, 1, col); px(10, 9, 4, 3, INK); px(11, 9, 2, 2, '#7a4a2a'); px(5, 9, 1, 2, INK);
      } else if (d.id.includes('lanza') || d.id.includes('estandarte')) {
        for (let k = 0; k < 13; k++) px(2 + k, 13 - k, 1, 1, '#7a4a2a');
        px(12, 1, 3, 3, INK); px(13, 2, 1, 1, col);
        if (d.id.includes('estandarte')) { px(9, 2, 4, 3, col); px(9, 2, 4, 1, INK); }
      } else {
        // Espada en diagonal con guarda dorada.
        for (let k = 0; k < 9; k++) { px(5 + k, 10 - k, 2, 1, INK); px(5 + k, 9 - k, 1, 1, col); }
        px(3, 9, 5, 2, '#c9921e'); px(3, 9, 5, 1, INK);
        px(2, 11, 2, 3, '#5a3e26'); px(1, 13, 2, 2, '#c9921e');
      }
      break;
  }
}

function modal() {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = '<div class="modal-box inventory" role="dialog" aria-label="Inventario"></div>';
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.inventory')!;
  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  return { box, close };
}

/**
 * Inventario del rey: el tesoro real (reliquias, joyas, mapas, cartas y
 * armas, con lo que hacen y de dónde salieron) y el mercader del año.
 */
export function openInventory(socket: GameSocket, world: WorldModel, countryId: number) {
  const { box, close } = modal();
  let tab: 'mine' | 'shop' = 'mine';
  let msg = '';
  const fmt = new Intl.NumberFormat('es-ES');
  const render = async () => {
    const c = world.countries.get(countryId);
    if (!c) return close();
    const inv = c.inventory ?? [];
    const others = [...world.countries.values()].filter((o) => o.id !== countryId && o.ownerId);
    const myArmies = world.armies.filter((a) => a.countryId === countryId);
    let body = '';
    if (tab === 'mine') {
      body = inv.length
        ? `<div class="inv-grid">${inv
            .map((it) => {
              const d = itemDef(it.id);
              if (!d) return '';
              const army = it.equippedTo != null ? world.armies.find((a) => a.id === it.equippedTo) : undefined;
              const sel = (cls: string, opts: string) => `<select class="${cls}">${opts}</select>`;
              const kingdoms = others.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('');
              let actions = '';
              if (d.kind === 'arma')
                actions += `<div class="row">${sel('inv-army', `<option value="">— sin dueño —</option>${myArmies.map((a) => `<option value="${a.id}" ${a.id === it.equippedTo ? 'selected' : ''}>${esc(a.name)} (${fmt.format(armySize(a.units))})</option>`).join('')}`)}<button data-equip="${it.uid}">Dárselo</button></div>`;
              if (d.use === 'spy-one') actions += `<div class="row">${sel('inv-target', kingdoms)}<button data-use="${it.uid}">Usar contra</button></div>`;
              else if (d.use) actions += `<div class="row"><button data-use="${it.uid}">Usar</button></div>`;
              actions += `<div class="row">${sel('inv-to', kingdoms)}<button data-gift="${it.uid}">Regalar</button><button data-sell="${it.uid}" title="Se vende por la mitad de su valor">Vender (${Math.round(d.price / 2)})</button></div>`;
              return `<div class="inv-card kind-${d.kind}" data-uid="${it.uid}">
                <canvas class="inv-icon" data-item="${d.id}"></canvas>
                <div class="inv-info"><b>${esc(d.name)}</b><small class="inv-kind">${ITEM_KIND_NAMES[d.kind]}${army ? ` · lo lleva ${esc(army.name)}` : ''}</small>
                <p>${esc(d.desc)}</p><small class="inv-from">${esc(it.from ?? '')}</small>
                ${others.length || myArmies.length ? actions : ''}</div></div>`;
            })
            .join('')}</div>`
        : '<p class="hint">El tesoro real está vacío. Los objetos se encuentran en los sucesos, en el botín de las batallas, se compran al mercader o los concede el Máster.</p>';
    } else {
      let stock: { id: string; price: number }[] = [];
      try {
        stock = await request<{ id: string; price: number }[]>(socket, 'items:merchant');
      } catch (err) {
        msg = (err as Error).message;
      }
      body = `<p class="hint">Cada año llega un mercader con cuatro piezas. Lo que no compres, se lo lleva.</p><div class="inv-grid">${stock
        .map((o) => {
          const d = itemDef(o.id)!;
          return `<div class="inv-card kind-${d.kind}"><canvas class="inv-icon" data-item="${d.id}"></canvas><div class="inv-info"><b>${esc(d.name)}</b><small class="inv-kind">${ITEM_KIND_NAMES[d.kind]}</small><p>${esc(d.desc)}</p>
            <div class="row"><button data-buy="${d.id}" ${c.treasury < o.price ? 'disabled title="No tienes oro suficiente"' : ''}>Comprar por ${fmt.format(o.price)} oro</button></div></div></div>`;
        })
        .join('')}</div>`;
    }
    box.innerHTML = `
      <div class="re-head"><div class="hud-title">🎒 TESORO REAL DE ${esc(c.name.toUpperCase())}</div><button class="close" aria-label="Cerrar">✕</button></div>
      <div class="ns-tabs"><button data-tab="mine" class="${tab === 'mine' ? 'on' : ''}">🎒 Tus objetos (${inv.length})</button><button data-tab="shop" class="${tab === 'shop' ? 'on' : ''}">🧳 El mercader</button><span class="inv-gold">💰 ${fmt.format(Math.floor(c.treasury))} oro</span></div>
      <p class="inv-msg">${esc(msg)}</p>
      ${body}`;
    msg = '';
    box.querySelectorAll<HTMLCanvasElement>('canvas[data-item]').forEach((cv) => {
      const d = itemDef(cv.dataset.item!);
      if (d) drawItemIcon(cv, d);
    });
    box.querySelector('.close')!.addEventListener('click', close);
    box.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      tab = b.dataset.tab as typeof tab;
      void render();
    }));
    const act = async (fn: () => Promise<unknown>, ok: string) => {
      try {
        await fn();
        msg = ok;
      } catch (err) {
        msg = (err as Error).message;
      }
      setTimeout(() => void render(), 250);
    };
    const card = (b: HTMLElement) => b.closest<HTMLElement>('.inv-card')!;
    box.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) => b.addEventListener('click', () => act(() => request(socket, 'items:buy', { id: b.dataset.buy }), 'Comprado: ya está en tu tesoro.')));
    box.querySelectorAll<HTMLButtonElement>('[data-sell]').forEach((b) => b.addEventListener('click', () => {
      void confirmIrreversible({ title: 'Vender al mercader', lines: ['El mercader os paga la mitad de lo que vale.', 'El objeto se va para siempre.'], ok: 'Sí, venderlo' }).then((ok) => { if (ok) void act(() => request(socket, 'items:sell', { uid: Number(b.dataset.sell) }), 'Vendido.'); });
    }));
    box.querySelectorAll<HTMLButtonElement>('[data-gift]').forEach((b) => b.addEventListener('click', () => {
      const to = Number(card(b).querySelector<HTMLSelectElement>('.inv-to')?.value);
      if (!to) return;
      void confirmIrreversible({ title: `Regalar a ${world.countries.get(to)?.name ?? 'otro reino'}`, lines: ['El objeto pasa a ser suyo y no os lo pueden devolver desde aquí.'], ok: 'Sí, regalarlo' }).then((ok) => { if (ok) void act(() => request(socket, 'items:gift', { uid: Number(b.dataset.gift), to }), `Regalo enviado a ${world.countries.get(to)?.name}.`); });
    }));
    box.querySelectorAll<HTMLButtonElement>('[data-equip]').forEach((b) => b.addEventListener('click', () => {
      const v = card(b).querySelector<HTMLSelectElement>('.inv-army')!.value;
      void act(() => request(socket, 'items:equip', { uid: Number(b.dataset.equip), army: v ? Number(v) : null }), v ? 'El general ya la empuña.' : 'Vuelve al tesoro.');
    }));
    box.querySelectorAll<HTMLButtonElement>('[data-use]').forEach((b) => b.addEventListener('click', async () => {
      const t = card(b).querySelector<HTMLSelectElement>('.inv-target')?.value;
      try {
        const r = await request<{ country: string; treasury: number; armies: { name: string; men: number; province: string }[]; orders: string[]; secret?: string | null } | null>(socket, 'items:use', { uid: Number(b.dataset.use), ...(t ? { target: Number(t) } : {}) });
        if (r) {
          box.innerHTML = `<div class="re-head"><div class="hud-title">✉ LO QUE DICE LA CARTA</div><button class="close">✕</button></div>
            <div class="spy-report"><h3>${esc(r.country)}</h3><p><b>Tesoro:</b> ${fmt.format(r.treasury)} oro</p>
            <p><b>Ejércitos:</b></p><ul>${r.armies.map((a) => `<li>${esc(a.name)}: ${fmt.format(a.men)} hombres en ${esc(a.province)}</li>`).join('') || '<li>ninguno</li>'}</ul>
            <p><b>Órdenes de este año:</b></p><ul>${r.orders.map((o) => `<li>${esc(o)}</li>`).join('') || '<li>todavía no ha dado ninguna</li>'}</ul>${r.secret ? `<p><b>🎯 Un secreto de su corte:</b> ${esc(r.secret)}</p>` : ''}</div>
            <div class="le-actions"><button class="back">← Volver al tesoro</button></div>`;
          box.querySelector('.close')!.addEventListener('click', close);
          box.querySelector('.back')!.addEventListener('click', () => void render());
          return;
        }
        msg = 'Hecho.';
      } catch (err) {
        msg = (err as Error).message;
      }
      void render();
    }));
  };
  void render();
}
