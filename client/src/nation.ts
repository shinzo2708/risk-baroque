import { OBJECTIVE_KINDS, reputationLabel, type IntelReport, type Lore, type NationSheet } from '@risk/shared';
import { helpButton } from './wiki';
import { reportHtml } from './dispatch';
import { request, type GameSocket } from './net';
import { familyTreeHtml, goodsHtml, mountTreePortrait } from './familyTree';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmt = (n: number) => Math.round(n).toLocaleString('es-ES');
const paras = (t: string) => t.split(/\n{2,}/).map((p) => `<p>${esc(p.trim()).replace(/\n/g, '<br>')}</p>`).join('');

function modal(cls: string, label: string) {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = `<div class="modal-box ${cls}" role="dialog" aria-label="${label}"><p class="hint">Cargando…</p></div>`;
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.modal-box')!;
  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  overlay.addEventListener('keydown', (e) => e.key === 'Escape' && close());
  return { overlay, box, close };
}

/**
 * Ficha de nación al estilo de los Risk de foro: gobernante, capital, cultura,
 * población, tesoro con su desglose, fuerzas con nombre, flota, infraestructura,
 * producción y estabilidad, y la historia del reino. De los reinos ajenos solo
 * se ve lo público (historia, gobernante, capital, cultura y pactos).
 */
export async function openNationSheet(socket: GameSocket, countryId: number, isAdmin: boolean) {
  const { box, close } = modal('nation', 'Ficha de nación');
  let s: NationSheet;
  try {
    s = await request<NationSheet>(socket, 'nation:sheet', { country: countryId });
  } catch (err) {
    box.innerHTML = `<p class="hint">${esc((err as Error).message)}</p><button class="close">Cerrar</button>`;
    box.querySelector('.close')!.addEventListener('click', close);
    return;
  }
  const full = s.treasuryBreakdown.length > 0;
  const row = (k: string, v: string) => `<div class="ns-row"><b>${k}:</b> <span>${v}</span></div>`;
  const list = (items: string[]) => `<ul class="ns-list">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  box.innerHTML = `
    <div class="re-head"><div class="hud-title">FICHA DE NACIÓN · ${esc(s.name.toUpperCase())}</div>${helpButton('dinastia')}<button class="close" aria-label="Cerrar">✕</button></div>
    <div class="ns-tabs"><button class="on" data-tab="sheet">📜 Ficha</button><button data-tab="history">📖 Historia</button><button data-tab="tree">🌳 Árbol</button>${full ? '<button data-tab="reports">🕵 Informes</button>' : ''}${isAdmin ? '<button class="ns-edit">✎ Editar historia</button>' : ''}</div>
    <div class="ns-body ns-sheet">
      ${row('Gobernante', esc(s.ruler))}
      ${row('Dinastía', esc(s.dynasty))}
      ${row('Capital', esc(s.capital))}
      ${row('Cultura/Religión', `${esc(s.cultureReligion)}${s.focus ? ` <i>(enfoque: ${esc(s.focus)})</i>` : ''}`)}
      ${row('Población', `${fmt(s.population)} habitantes`)}
      ${goodsHtml(countryId)}
      ${full ? `
      ${row('Tesoro', `${fmt(s.treasury)} de oro`)}
      ${list(s.treasuryBreakdown)}
      ${row('Fuerzas militares totales', `${fmt(s.forces.total)} hombres`)}
      ${list(s.forces.lines)}
      ${row('Flota', '')}
      ${list(s.fleet)}
      ${row('Infraestructura', `${s.infrastructure.value}/10`)}
      <p class="ns-note">${esc(s.infrastructure.note)}</p>
      ${row('Producción mensual', `${fmt(s.production.tons)} toneladas`)}
      <p class="ns-note">${esc(s.production.use)}</p>
      ${row('Estabilidad social', `${s.stability.value} %`)}
      <p class="ns-note">${esc(s.stability.note)}</p>` : '<p class="hint">El tesoro, los ejércitos y la estabilidad de este reino son secretos de su corte. Lo que sabes de él está en su historia y en los informes de tus espías.</p>'}
      ${s.church ? row('Fe', `${esc(s.church.faith)}, guiada por el ${esc(s.church.leader)} desde ${esc(s.church.seatName)} · ${s.church.excommunicated ? '🔥 en anatema' : esc(s.church.standing)}${s.church.favor !== null ? ` (favor ${s.church.favor})` : ''}`) : ''}
      ${s.reputation !== undefined ? row('Reputación', `${s.reputation}/100 · ${esc(reputationLabel(s.reputation))}`) : ''}
      ${s.achievements?.length ? row('Logros', s.achievements.map((a) => `<span class="ns-ach" title="Año ${a.year}">${a.icon} ${esc(a.name)}</span>`).join(' ')) : ''}
      ${s.motives?.length ? `${row('🎯 Motivos secretos', '<small class="hint">(solo los ve su rey)</small>')}<ul class="ns-list">${s.motives.map((o) => `<li><b>${esc(OBJECTIVE_KINDS[o.kind].name)}:</b> ${esc(o.goal)} <small>(plazo ${o.deadline})</small></li>`).join('')}</ul>` : ''}
      ${row('Relaciones', s.diplomacy.length ? '' : 'sin pactos ni guerras declaradas')}
      ${s.diplomacy.length ? list(s.diplomacy) : ''}
      ${s.notables.length ? `${row('Personajes notables', '')}<ul class="ns-list">${s.notables.map((n) => `<li><b>${esc(n.name)}</b>, ${esc(n.role)}. ${esc(n.text)}</li>`).join('')}</ul>` : ''}
    </div>
    <div class="ns-body ns-history" hidden>${paras(s.history)}</div>
    <div class="ns-body ns-tree" hidden>${familyTreeHtml(countryId)}</div>
    <div class="ns-body ns-reports" hidden><p class="hint">Cargando…</p></div>`;
  box.querySelector('.close')!.addEventListener('click', close);
  mountTreePortrait(box, countryId);
  box.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      box.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b));
      box.querySelector<HTMLElement>('.ns-sheet')!.hidden = b.dataset.tab !== 'sheet';
      box.querySelector<HTMLElement>('.ns-history')!.hidden = b.dataset.tab !== 'history';
      box.querySelector<HTMLElement>('.ns-reports')!.hidden = b.dataset.tab !== 'reports';
      box.querySelector<HTMLElement>('.ns-tree')!.hidden = b.dataset.tab !== 'tree';
      if (b.dataset.tab === 'reports') void loadReports();
    }),
  );
  const rep = box.querySelector<HTMLElement>('.ns-reports')!;
  const loadReports = async (y?: number) => {
    try {
      const years = await request<number[]>(socket, 'report:years', { country: countryId });
      const r = await request<IntelReport | null>(socket, 'report:get', { country: countryId, year: y ?? years[0] });
      rep.innerHTML = r
        ? `${years.length > 1 ? `<select class="rp-year" aria-label="Año">${years.map((v) => `<option value="${v}" ${v === r.year ? 'selected' : ''}>Año ${v}</option>`).join('')}</select>` : ''}${reportHtml(r)}`
        : '<p class="hint">Tu maestro espía te escribirá al acabar el primer año.</p>';
      rep.querySelector<HTMLSelectElement>('.rp-year')?.addEventListener('change', (e) => void loadReports(Number((e.target as HTMLSelectElement).value)));
    } catch (err) {
      rep.innerHTML = `<p class="hint">${esc((err as Error).message)}</p>`;
    }
  };
  box.querySelector('.ns-edit')?.addEventListener('click', () => {
    close();
    void openLoreEditor(socket, countryId, s.name, () => void openNationSheet(socket, countryId, isAdmin));
  });
}

/**
 * Editor de la historia para el admin: la historia en texto libre y, en
 * líneas "a | b | c", los regimientos, los mercenarios y los personajes.
 */
export async function openLoreEditor(socket: GameSocket, countryId: number, name: string, onClose?: () => void) {
  const { box, close: rawClose } = modal('lore-editor', 'Editar historia');
  const close = () => {
    rawClose();
    onClose?.();
  };
  const load = async (fn: 'lore:get' | 'lore:regenerate') => {
    try {
      render(await request<Lore>(socket, fn, { country: countryId }));
    } catch (err) {
      box.innerHTML = `<p class="hint">${esc((err as Error).message)}</p>`;
    }
  };
  const unitName: Record<string, string> = { levies: 'levas', infantry: 'infantería', cavalry: 'caballería', artillery: 'artillería' };
  const unitId = (t: string) => Object.entries(unitName).find(([, v]) => v === t.trim().toLowerCase())?.[0] ?? 'infantry';
  const render = (l: Lore) => {
    box.innerHTML = `
      <div class="re-head"><div class="hud-title">HISTORIA DE ${esc(name.toUpperCase())}</div><button class="close" aria-label="Cerrar">✕</button></div>
      <p class="hint">Se escribe sola al crear el mundo; aquí la puedes corregir o reescribir entera antes de empezar. Si un rey cambia el nombre de su reino o el suyo, la historia se corrige sola.</p>
      <div class="le-grid">
        <label>Dinastía <input class="le-dyn" maxlength="60" value="${esc(l.dynasty)}"></label>
        <label>Enfoque de su cultura o fe <input class="le-focus" maxlength="120" value="${esc(l.focus)}"></label>
      </div>
      <label>Historia (separa los párrafos con una línea en blanco)<textarea class="le-hist" rows="14" maxlength="12000">${esc(l.history)}</textarea></label>
      <label>Regimientos — una línea cada uno: <i>nombre | tipo (levas, infantería, caballería, artillería) | hombres | general</i>. Al empezar la partida aparecen en la capital.
        <textarea class="le-reg" rows="4">${esc(l.regiments.map((r) => `${r.name} | ${unitName[r.type]} | ${r.men} | ${r.general}`).join('\n'))}</textarea></label>
      <label>Compañías de mercenarios — <i>capitán | compañía | hombres</i>
        <textarea class="le-merc" rows="3">${esc(l.mercenaries.map((m) => `${m.captain} | ${m.name} | ${m.men}`).join('\n'))}</textarea></label>
      <label>Personajes notables — <i>nombre | cargo | descripción</i>
        <textarea class="le-not" rows="4">${esc(l.notables.map((n) => `${n.name} | ${n.role} | ${n.text}`).join('\n'))}</textarea></label>
      <label>Nota de infraestructura para la ficha (vacía = automática) <input class="le-infra" maxlength="300" value="${esc(l.infrastructureNote)}"></label>
      <label class="check"><span><input type="checkbox" class="le-war" ${l.warEconomy ? 'checked' : ''}> Economía de guerra (ejército un 20 % más barato; −2 de contento al año)</span></label>
      <div class="le-actions"><button class="le-save on">Guardar historia</button><button class="le-regen">🎲 Escribir otra historia al azar</button><span class="le-msg hint"></span></div>`;
    box.querySelector('.close')!.addEventListener('click', close);
    const q = <T extends HTMLElement>(c: string) => box.querySelector<T>(c)!;
    const lines = (c: string) => q<HTMLTextAreaElement>(c).value.split('\n').map((x) => x.split('|').map((y) => y.trim())).filter((x) => x[0]);
    q('.le-regen').addEventListener('click', (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      if (b.dataset.sure !== '1') {
        b.dataset.sure = '1';
        b.textContent = '¿Seguro? Se pierde lo escrito. Pulsa otra vez';
        return;
      }
      void load('lore:regenerate');
    });
    q('.le-save').addEventListener('click', async () => {
      const msg = q('.le-msg');
      const next: Lore = {
        ...l,
        dynasty: q<HTMLInputElement>('.le-dyn').value,
        focus: q<HTMLInputElement>('.le-focus').value,
        history: q<HTMLTextAreaElement>('.le-hist').value,
        infrastructureNote: q<HTMLInputElement>('.le-infra').value,
        warEconomy: q<HTMLInputElement>('.le-war').checked,
        regiments: lines('.le-reg').map(([n, t, m, g]) => ({ name: n, type: unitId(t ?? '') as Lore['regiments'][number]['type'], men: Number(m) || 100, general: g ?? '' })),
        mercenaries: lines('.le-merc').map(([cap, n, m], i) => ({ id: l.mercenaries[i]?.id ?? -1, captain: cap, name: n ?? 'Compañía', men: Number(m) || 100, armyId: l.mercenaries[i]?.armyId ?? null })),
        notables: lines('.le-not').map(([n, r, t]) => ({ name: n, role: r ?? '', text: t ?? '' })),
      };
      try {
        render(await request<Lore>(socket, 'lore:save', { country: countryId, lore: next }));
        q('.le-msg').textContent = 'Guardado.';
      } catch (err) {
        msg.textContent = (err as Error).message;
      }
    });
  };
  await load('lore:get');
}
