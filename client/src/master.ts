import { LAWS, type LawId, type MasterDraft, type MasterEffects, type MasterRow } from '@risk/shared';
import { request, type GameSocket } from './net';
import type { WorldModel } from './world';
import { openLoreEditor, openNationSheet } from './nation';
import { openReports } from './dispatch';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const UNITS = [
  ['infantry', 'Infantería'],
  ['cavalry', 'Caballería'],
  ['levies', 'Levas'],
  ['artillery', 'Artillería'],
] as const;

/**
 * La Mesa del Máster (admin): las acciones libres de todos los reyes este año.
 * Para cada una se eligen efectos rápidos, se pide un borrador narrado, se
 * retoca y se guarda. Todo se aplica y se publica al pasar el año.
 */
export async function openMaster(socket: GameSocket, world: WorldModel) {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = `<div class="modal-box master" role="dialog" aria-label="Mesa del Máster"><p class="hint">Cargando…</p></div>`;
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.modal-box')!;
  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  let rows: MasterRow[] = [];
  let ai: { enabled: boolean; alive: boolean; phase: 'apagada' | 'arrancando' | 'cargando' | 'activa'; model: string; calls: number; avgSeconds: number; failed: number } | null = null;
  let timer = 0;
  let sel: number | null = null;

  const load = async () => {
    try {
      rows = await request<MasterRow[]>(socket, 'master:list');
      ai = await request<NonNullable<typeof ai>>(socket, 'master:ai').catch(() => null);
    } catch (err) {
      box.innerHTML = `<p class="hint">${esc((err as Error).message)}</p>`;
      return;
    }
    if (sel === null || !rows.some((r) => r.country === sel)) sel = (rows.find((r) => r.action && !r.action.result) ?? rows[0])?.country ?? null;
    render();
    // Mientras la IA piensa alguna acción, la Mesa se refresca sola.
    window.clearTimeout(timer);
    if ((rows.some((r) => r.action?.auto?.pending) || aiBusy()) && document.body.contains(overlay)) timer = window.setTimeout(() => void load(), aiBusy() ? 3000 : 8000);
  };

  const status = (r: MasterRow) =>
    !r.action ? ['sin acción', 'st-none']
    : r.action.annulled ? ['anulada', 'st-none']
    : r.action.manual ? ['retocada', 'st-done']
    : r.action.auto?.review ? ['automática · revisar', 'st-todo']
    : r.action.result ? ['automática', 'st-done']
    : ['por resolver', 'st-todo'];

  const aiLine = () =>
    !ai?.enabled
      ? '⚙ IA sin configurar: se usan las reglas'
      : ai.phase === 'arrancando'
        ? '⏳ Encendiendo la IA local…'
        : ai.phase === 'cargando'
          ? `⏳ Cargando el modelo (${esc(ai.model)}) en la tarjeta gráfica…`
          : !ai.alive
            ? '⚠ IA local apagada: se usan las reglas'
            : `🧠 IA local activa (${esc(ai.model)}) · ${ai.calls} consultas este año · ${ai.avgSeconds} s de media${ai.failed ? ` · ${ai.failed} fallidas` : ''}`;
  const aiBusy = () => ai?.phase === 'arrancando' || ai?.phase === 'cargando';

  const render = () => {
    const r = rows.find((x) => x.country === sel);
    const others = [...world.countries.values()].filter((c) => c.id !== sel);
    const e: MasterEffects = r?.action?.effects ?? {};
    const res = r?.action?.result;
    const tr = (t: string) => e.troops?.find((x) => x.type === t)?.amount ?? '';
    box.innerHTML = `
      <div class="re-head"><div class="hud-title">⚖ MESA DEL MÁSTER · AÑO ${world.turn.year}</div><button class="close" aria-label="Cerrar">✕</button></div>
      <p class="hint">Cada acción se resuelve sola en cuanto el rey la envía: la Mesa detecta lo que quiere hacer y propone efectos con sus ventajas y desventajas, y un borrador narrado. Si no tocas nada, se aplica así al pasar el año. Puedes retocarla y guardar, recalcularla o anularla.</p>
      <details class="ms-bot"><summary>🤖 Bot de Discord</summary>
        <div class="le-actions"><label>Canal público para la Gaceta (ID) <input class="ms-chan" maxlength="22" placeholder="123456789012345678" value=""></label><button class="ms-chan-save">Guardar canal</button><button class="ms-bot-test">Mandarme un mensaje de prueba</button><span class="ms-bot-msg hint"></span></div>
        <p class="hint">Para el ID: en Discord, Ajustes → Avanzado → Modo desarrollador; luego clic derecho en el canal → Copiar ID. El bot necesita permiso para escribir en ese canal.</p>
      </details>
      <div class="le-actions"><button class="ms-all">⚡ Recalcular todas las automáticas</button><span class="ms-ai ${ai?.enabled && ai.alive ? 'on' : ''}">${aiLine()}</span>${ai?.enabled && !aiBusy() ? (ai.alive && ai.phase === 'activa' ? '<button class="ms-ai-stop" title="Descarga el modelo y cierra Ollama para liberar la tarjeta gráfica">⏻ Apagar IA</button>' : '<button class="ms-ai-start">⚡ Encender IA</button>') : ''}</div>
      <div class="ms-wrap">
        <ul class="ms-list">${rows
          .map((x) => {
            const [t, cls] = status(x);
            return `<li><button class="${x.country === sel ? 'on' : ''}" data-c="${x.country}"><b>${esc(x.name)}</b><small>${esc(x.king)}</small><span class="ms-st ${cls}">${t}</span></button></li>`;
          })
          .join('') || '<li class="hint">Ningún reino tiene rey todavía.</li>'}</ul>
        ${r ? `<div class="ms-detail">
          <div class="ms-links"><button class="ms-sheet">📜 Ficha</button><button class="ms-lore">✎ Historia</button><button class="ms-rep">🕵 Informes</button></div>
          ${r.action ? `<div class="ms-action"><div class="hud-label">Acción del rey</div><b>${esc(r.action.title)}</b><p>${esc(r.action.text)}</p></div>
          ${r.action.auto ? `<div class="ms-auto">
            <div class="hud-label">${r.action.auto.provider === 'IA' ? '🧠 IA' : '⚙ Reglas'}${r.action.auto.pending ? ' · la IA está pensando…' : ''} · Lo que ha entendido la Mesa${r.action.auto.review ? ' · <span class="st-todo">REVISAR</span>' : ''}${r.action.manual ? ' · retocada por ti' : ''}${r.action.annulled ? ' · <b>ANULADA</b>' : ''}</div>
            <div class="ms-intents">${r.action.auto.intents.map((i) => `<span class="ms-chip" title="Por: ${esc(i.words.join(', '))}">${esc(i.label)} <small>(${esc(i.words.slice(0, 2).join(', '))})</small></span>`).join('') || '<span class="ms-chip">Ninguna intención clara</span>'}</div>
            ${r.action.auto.notes.length ? `<ul class="ms-notes">${r.action.auto.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
          </div>` : ''}
          <div class="le-actions"><button class="ms-recalc">🎲 Recalcular</button><button class="ms-annul ${r.action.annulled ? 'on' : 'danger'}">${r.action.annulled ? 'Recuperar acción' : '✖ Anular'}</button></div>` : `<p class="hint">${esc(r.name)} no ha mandado acción este año. Puedes resolverle una crónica de oficio igualmente.</p><label>Título de la crónica <input class="ms-title" maxlength="90" value="Crónica del año"></label>`}
          <div class="hud-label">Efectos rápidos</div>
          <div class="ms-fx">
            <label>Oro ± <input type="number" class="fx-gold" step="50" value="${e.gold ?? ''}"></label>
            ${UNITS.map(([id, n]) => `<label>${n} ± <input type="number" class="fx-tr" data-t="${id}" step="100" value="${tr(id)}"></label>`).join('')}
            <label>Estabilidad ± % <input type="number" class="fx-stab" min="-50" max="50" value="${e.stability ?? ''}"></label>
            <label>Infraestructura ± <input type="number" class="fx-infra" min="-5" max="5" value="${e.infrastructure ?? ''}"></label>
            <label>Prestigio ± <input type="number" class="fx-prest" min="-50" max="50" value="${e.prestige ?? ''}"></label>
            <label>Relación con <select class="fx-relc"><option value="">—</option>${others.map((c) => `<option value="${c.id}" ${e.relations?.[0]?.country === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
            <label>relación ± <input type="number" class="fx-reld" min="-100" max="100" value="${e.relations?.[0]?.delta ?? ''}"></label>
            <label>Producción <select class="fx-war"><option value="">sin cambios</option><option value="on" ${e.warEconomy === true ? 'selected' : ''}>economía de guerra</option><option value="off" ${e.warEconomy === false ? 'selected' : ''}>economía de paz</option></select></label>
            ${(Object.keys(LAWS) as LawId[]).map((k) => `<label>${LAWS[k].name} <select class="fx-law" data-law="${k}"><option value="">sin cambios</option>${(LAWS[k].options as readonly { id: string; name: string }[]).map((o) => `<option value="${o.id}" ${e.laws?.[k] === o.id ? 'selected' : ''}>${o.name}</option>`).join('')}</select></label>`).join('')}
            <label>Diplomacia <select class="fx-diplo"><option value="">sin cambios</option>${others.map((c) => `<option value="war:${c.id}" ${e.declareWar === c.id ? 'selected' : ''}>Guerra con ${esc(c.name)}</option><option value="peace:${c.id}" ${e.makePeace === c.id ? 'selected' : ''}>Paz con ${esc(c.name)}</option>`).join('')}</select></label>
          </div>
          <div class="ms-fx">
            <label>Contratar mercenarios: capitán <input class="fx-mcap" maxlength="60" placeholder="Haldor el Tuerto" value="${esc(e.mercenary?.captain ?? '')}"></label>
            <label>compañía <input class="fx-mname" maxlength="60" placeholder="Perros de Guerra" value="${esc(e.mercenary?.name ?? '')}"></label>
            <label>hombres <input type="number" class="fx-mmen" step="100" value="${e.mercenary?.men ?? ''}"></label>
            <label>Licenciar compañía <select class="fx-mdis"><option value="">—</option>${r.mercenaries.map((m) => `<option value="${m.id}" ${e.dismissMercenary === m.id ? 'selected' : ''}>${esc(m.captain)} (${esc(m.name)})</option>`).join('')}</select></label>
          </div>
          <div class="ms-fx">
            <label>Nueva unidad con nombre <input class="fx-aname" maxlength="40" placeholder="Tercio de la Sal" value="${esc(e.newArmy?.name ?? '')}"></label>
            <label>tipo <select class="fx-atype">${UNITS.map(([id, n]) => `<option value="${id}" ${e.newArmy?.type === id ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
            <label>hombres <input type="number" class="fx-amen" step="100" value="${e.newArmy?.amount ?? ''}"></label>
            <label>Disolver unidad <select class="fx-adis"><option value="">—</option>${r.armies.map((a) => `<option value="${a.id}" ${e.removeArmy === a.id ? 'selected' : ''}>${esc(a.name)} (${a.men})</option>`).join('')}</select></label>
          </div>
          ${r.armies.length ? `<div class="hud-label">Ejércitos (ocultos o a la vista de los demás reyes)</div>
          <div class="ms-armies">${r.armies.map((a) => `<button data-hidearmy="${a.id}" data-h="${a.hidden ? 0 : 1}" class="${a.hidden ? 'on' : ''}" title="${a.hidden ? 'Oculto: pulsa para revelarlo' : 'A la vista: pulsa para ocultarlo'}">${a.hidden ? '🌫' : '👁'} ${esc(a.name)} (${a.men})</button>`).join('')}</div>` : ''}
          <div class="le-actions"><button class="ms-draft">✍ Redactar borrador con estos efectos</button></div>
          <div class="hud-label">Resultado narrado</div>
          <label>Localización <input class="ms-loc" maxlength="120" value="${esc(res?.location ?? '')}"></label>
          <label>Narración <textarea class="ms-narr" rows="7" maxlength="6000">${esc(res?.narrative ?? '')}</textarea></label>
          <label>Efectos inmediatos (una línea cada uno) <textarea class="ms-eff" rows="4">${esc((res?.effectsText ?? []).join('\n'))}</textarea></label>
          <label>COMUNICADO GLOBAL (vacío = no hay) <textarea class="ms-comm" rows="2" maxlength="1500">${esc(res?.communique ?? '')}</textarea></label>
          <label class="check"><span><input type="checkbox" class="ms-pub" ${r.action?.public === false ? '' : 'checked'}> Publicar la crónica en la Gaceta (los efectos solo los ve su rey)</span></label>
          <div class="le-actions"><button class="ms-save on">Guardar mis retoques</button><span class="ms-msg hint">${r.action?.annulled ? 'Anulada: no se aplicará nada.' : res ? 'Se aplicará al pasar el año.' : ''}</span></div>
        </div>` : ''}
      </div>`;
    box.querySelector('.close')!.addEventListener('click', close);
    void request<{ channel?: string }>(socket, 'notify:get').then((n) => {
      const inp = box.querySelector<HTMLInputElement>('.ms-chan');
      if (inp && n.channel) inp.value = n.channel;
    }).catch(() => {});
    box.querySelector('.ms-chan-save')?.addEventListener('click', async () => {
      const m = box.querySelector<HTMLElement>('.ms-bot-msg')!;
      try {
        await request(socket, 'notify:channel', { channel: box.querySelector<HTMLInputElement>('.ms-chan')!.value });
        m.textContent = 'Canal guardado.';
      } catch (err) {
        m.textContent = (err as Error).message;
      }
    });
    box.querySelector('.ms-bot-test')?.addEventListener('click', async () => {
      const m = box.querySelector<HTMLElement>('.ms-bot-msg')!;
      try {
        await request(socket, 'notify:test');
        m.textContent = 'Enviado: mira tus mensajes privados de Discord.';
      } catch (err) {
        m.textContent = (err as Error).message;
      }
    });
    box.querySelector('.ms-ai-start')?.addEventListener('click', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      b.textContent = 'Encendiendo…';
      try {
        await request(socket, 'master:aiStart');
      } catch (err) {
        b.textContent = (err as Error).message;
        return;
      }
      window.setTimeout(() => void load(), 1500);
    });
    box.querySelector('.ms-ai-stop')?.addEventListener('click', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      b.textContent = 'Apagando…';
      await request(socket, 'master:aiStop').catch(() => {});
      await load();
    });
    box.querySelector('.ms-all')?.addEventListener('click', async () => {
      try {
        const n = await request<number>(socket, 'master:autoAll');
        await load();
        box.querySelector('.ms-msg') && (box.querySelector('.ms-msg')!.textContent = `${n} acciones recalculadas.`);
      } catch {
        /* */
      }
    });
    box.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((b) =>
      b.addEventListener('click', () => {
        sel = Number(b.dataset.c);
        render();
      }),
    );
    if (!r) return;
    const q = <T extends HTMLElement>(c: string) => box.querySelector<T>(c)!;
    const num = (c: string) => Number(q<HTMLInputElement>(c).value) || 0;
    const msg = q('.ms-msg');
    const effects = (): MasterEffects => {
      const out: MasterEffects = {};
      if (num('.fx-gold')) out.gold = num('.fx-gold');
      const troops = [...box.querySelectorAll<HTMLInputElement>('.fx-tr')].filter((i) => Number(i.value)).map((i) => ({ type: i.dataset.t as 'infantry', amount: Number(i.value) }));
      if (troops.length) out.troops = troops;
      if (num('.fx-stab')) out.stability = num('.fx-stab');
      if (num('.fx-infra')) out.infrastructure = num('.fx-infra');
      if (num('.fx-prest')) out.prestige = num('.fx-prest');
      if (q<HTMLSelectElement>('.fx-relc').value && num('.fx-reld')) out.relations = [{ country: Number(q<HTMLSelectElement>('.fx-relc').value), delta: num('.fx-reld') }, ...(e.relations ?? []).slice(1)];
      const war = q<HTMLSelectElement>('.fx-war').value;
      if (war) out.warEconomy = war === 'on';
      const laws: Record<string, string> = {};
      box.querySelectorAll<HTMLSelectElement>('.fx-law').forEach((sl) => sl.value && (laws[sl.dataset.law!] = sl.value));
      if (Object.keys(laws).length) out.laws = laws as MasterEffects['laws'];
      const [k, id] = q<HTMLSelectElement>('.fx-diplo').value.split(':');
      if (k === 'war') out.declareWar = Number(id);
      if (k === 'peace') out.makePeace = Number(id);
      if (q<HTMLInputElement>('.fx-mname').value.trim() && num('.fx-mmen')) out.mercenary = { captain: q<HTMLInputElement>('.fx-mcap').value, name: q<HTMLInputElement>('.fx-mname').value, men: num('.fx-mmen') };
      if (q<HTMLSelectElement>('.fx-mdis').value) out.dismissMercenary = Number(q<HTMLSelectElement>('.fx-mdis').value);
      if (q<HTMLInputElement>('.fx-aname').value.trim() && num('.fx-amen')) out.newArmy = { name: q<HTMLInputElement>('.fx-aname').value, type: q<HTMLSelectElement>('.fx-atype').value as 'infantry', amount: num('.fx-amen') };
      if (q<HTMLSelectElement>('.fx-adis').value) out.removeArmy = Number(q<HTMLSelectElement>('.fx-adis').value);
      return out;
    };
    box.querySelectorAll<HTMLButtonElement>('[data-hidearmy]').forEach((b) =>
      b.addEventListener('click', async () => {
        try {
          await request(socket, 'army:setHidden', { id: Number(b.dataset.hidearmy), hidden: b.dataset.h === '1' });
          await load();
        } catch (err) {
          msg.textContent = (err as Error).message;
        }
      }),
    );
    q('.ms-sheet').addEventListener('click', () => void openNationSheet(socket, r.country, true));
    q('.ms-lore').addEventListener('click', () => void openLoreEditor(socket, r.country, r.name));
    q('.ms-rep').addEventListener('click', () => void openReports(socket, world, r.country, true));
    q('.ms-draft').addEventListener('click', async () => {
      try {
        const d = await request<MasterDraft>(socket, 'master:draft', { country: r.country, effects: effects() });
        q<HTMLInputElement>('.ms-loc').value = d.location;
        q<HTMLTextAreaElement>('.ms-narr').value = d.narrative;
        q<HTMLTextAreaElement>('.ms-eff').value = d.effectsText.join('\n');
        q<HTMLTextAreaElement>('.ms-comm').value = d.communique;
        msg.textContent = 'Borrador listo: retócalo a tu gusto y guárdalo.';
      } catch (err) {
        msg.textContent = (err as Error).message;
      }
    });
    q('.ms-save').addEventListener('click', async () => {
      try {
        await request(socket, 'master:save', {
          country: r.country,
          effects: effects(),
          location: q<HTMLInputElement>('.ms-loc').value,
          narrative: q<HTMLTextAreaElement>('.ms-narr').value,
          effectsText: q<HTMLTextAreaElement>('.ms-eff').value.split('\n').map((x) => x.trim()).filter(Boolean),
          communique: q<HTMLTextAreaElement>('.ms-comm').value,
          public: q<HTMLInputElement>('.ms-pub').checked,
          title: box.querySelector<HTMLInputElement>('.ms-title')?.value,
        });
        await load();
        box.querySelector('.ms-msg')!.textContent = 'Guardada: se aplicará al pasar el año.';
      } catch (err) {
        msg.textContent = (err as Error).message;
      }
    });
    box.querySelector('.ms-recalc')?.addEventListener('click', async () => {
      try {
        await request(socket, 'master:recalc', { country: r.country });
        await load();
      } catch (err) {
        msg.textContent = (err as Error).message;
      }
    });
    box.querySelector('.ms-annul')?.addEventListener('click', async () => {
      try {
        await request(socket, 'master:annul', { country: r.country, annulled: !r.action?.annulled });
        await load();
      } catch (err) {
        msg.textContent = (err as Error).message;
      }
    });
  };
  await load();
}
