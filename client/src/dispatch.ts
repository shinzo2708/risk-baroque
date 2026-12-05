import type { IntelReport, TurnAction } from '@risk/shared';
import { loadedWorld } from './familyTree';
import { mountPortraits, portraitHtml } from './portraits';
import { request, type GameSocket } from './net';
import type { WorldModel } from './world';
import { resultHtml } from './turnAction';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** La carta del espía: Para / De / Asunto, hechos constatados y estado de la situación. */
export function reportHtml(r: IntelReport): string {
  return `<div class="letter">
    <div class="lt-head"><div><b>Para:</b> ${esc(r.to)}</div><div><b>De:</b> ${esc(r.from)}</div><div><b>Asunto:</b> ${esc(r.subject)}</div></div>
    <p class="lt-open">${esc(r.opening)}</p>
    <div class="lt-sec">Hechos constatados</div>
    <ul>${r.facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
    <div class="lt-sec">Estado de la situación</div>
    <p>${esc(r.situation)}</p>
    <p class="lt-close"><i>${esc(r.closing)}</i></p>
  </div>`;
}

/** Último año cuyo despacho ha visto este navegador. */
export function dispatchReadYear(): number {
  try {
    return Number(localStorage.getItem('rb-desp-read')) || 0;
  } catch {
    return 0;
  }
}

/**
 * El despacho del año para el rey, al pasar el turno: el resultado narrado de
 * su acción y el informe de su maestro espía. La promesa se cumple al cerrarlo.
 */
export async function openDispatch(socket: GameSocket, year: number): Promise<void> {
  let d: { action: TurnAction | null; report: IntelReport | null };
  try {
    d = await request(socket, 'dispatch:get', { year });
  } catch {
    return;
  }
  try {
    localStorage.setItem('rb-desp-read', String(Math.max(year, dispatchReadYear())));
  } catch {
    /* */
  }
  if (!d.action?.result && !d.report) return;
  const w = loadedWorld();
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal';
    overlay.innerHTML = `<div class="modal-box dispatch cine-parchment-in" role="dialog" aria-label="Despacho del año">
      <div class="re-head"><div class="hud-title">DESPACHOS DEL AÑO ${year}</div><button class="close" aria-label="Cerrar">✕</button></div>
      ${d.action?.result ? `<div class="hud-label dp-who">${portraitHtml(w, d.action.country, 'chancellor', 'md')}<span>Vuestro canciller os cuenta lo que ocurrió con vuestra orden: «${esc(d.action.title)}»</span></div>${resultHtml(d.action)}` : ''}
      ${d.report ? `<div class="hud-label dp-who">${portraitHtml(w, d.report.country, 'spymaster', 'md')}<span>Carta de vuestro maestro espía</span></div>${reportHtml(d.report)}` : ''}
      <div class="le-actions"><button class="ok on">Entendido</button></div>
    </div>`;
    document.body.append(overlay);
    if (w) mountPortraits(overlay, w);
    const close = () => {
      overlay.remove();
      resolve();
    };
    overlay.querySelector('.close')!.addEventListener('click', close);
    overlay.querySelector('.ok')!.addEventListener('click', close);
  });
}

/**
 * Archivo de informes: el rey ve los suyos; el admin, los de cualquier reino,
 * y puede reescribirlos (el rey ve la versión retocada).
 */
export async function openReports(socket: GameSocket, world: WorldModel, countryId: number | null, isAdmin: boolean) {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = `<div class="modal-box dispatch" role="dialog" aria-label="Informes"><p class="hint">Cargando…</p></div>`;
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.modal-box')!;
  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  const country = countryId ?? undefined;
  const name = countryId !== null ? world.countries.get(countryId)?.name ?? '' : '';
  let years: number[] = [];
  try {
    years = await request<number[]>(socket, 'report:years', { country });
  } catch (err) {
    box.innerHTML = `<p class="hint">${esc((err as Error).message)}</p>`;
    return;
  }
  const show = async (y?: number) => {
    let r: IntelReport | null = null;
    try {
      r = await request<IntelReport | null>(socket, 'report:get', { country, year: y });
    } catch (err) {
      box.innerHTML = `<p class="hint">${esc((err as Error).message)}</p>`;
      return;
    }
    box.innerHTML = `
      <div class="re-head"><div class="hud-title">🕵 INFORMES DE INTELIGENCIA${name ? ` · ${esc(name.toUpperCase())}` : ''}</div><button class="close" aria-label="Cerrar">✕</button></div>
      ${years.length ? `<select class="rp-year" aria-label="Año">${years.map((v) => `<option value="${v}" ${v === r?.year ? 'selected' : ''}>Año ${v}</option>`).join('')}</select>` : ''}
      ${r ? reportHtml(r) + (r.edited ? '<p class="hint">Retocado por el Máster.</p>' : '') : '<p class="hint">Todavía no hay informes: el primero llega al pasar el primer año.</p>'}
      ${r && isAdmin ? '<div class="le-actions"><button class="rp-edit">✎ Reescribir este informe</button></div>' : ''}`;
    box.querySelector('.close')!.addEventListener('click', close);
    box.querySelector<HTMLSelectElement>('.rp-year')?.addEventListener('change', (e) => void show(Number((e.target as HTMLSelectElement).value)));
    box.querySelector('.rp-edit')?.addEventListener('click', () => r && edit(r));
  };
  const edit = (r: IntelReport) => {
    box.innerHTML = `
      <div class="re-head"><div class="hud-title">REESCRIBIR INFORME · AÑO ${r.year}</div><button class="close" aria-label="Cerrar">✕</button></div>
      <label>Para <input class="e-to" value="${esc(r.to)}"></label>
      <label>De <input class="e-from" value="${esc(r.from)}"></label>
      <label>Asunto <input class="e-subj" value="${esc(r.subject)}"></label>
      <label>Saludo <textarea class="e-open" rows="2">${esc(r.opening)}</textarea></label>
      <label>Hechos constatados (uno por línea) <textarea class="e-facts" rows="8">${esc(r.facts.join('\n'))}</textarea></label>
      <label>Estado de la situación <textarea class="e-sit" rows="4">${esc(r.situation)}</textarea></label>
      <label>Despedida <input class="e-close" value="${esc(r.closing)}"></label>
      <div class="le-actions"><button class="e-save on">Guardar</button><button class="e-back">Volver</button><span class="e-msg hint"></span></div>`;
    const v = (c: string) => box.querySelector<HTMLInputElement | HTMLTextAreaElement>(c)!.value;
    box.querySelector('.close')!.addEventListener('click', close);
    box.querySelector('.e-back')!.addEventListener('click', () => void show(r.year));
    box.querySelector('.e-save')!.addEventListener('click', async () => {
      try {
        await request(socket, 'report:save', { ...r, to: v('.e-to'), from: v('.e-from'), subject: v('.e-subj'), opening: v('.e-open'), facts: v('.e-facts').split('\n').map((x) => x.trim()).filter(Boolean), situation: v('.e-sit'), closing: v('.e-close') });
        await show(r.year);
      } catch (err) {
        box.querySelector('.e-msg')!.textContent = (err as Error).message;
      }
    });
  };
  await show(years[0]);
}
