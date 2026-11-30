// Mesa del Máster → ⛪ Poderes y motivos (admin): las fes (una autoridad por
// religión: nombre, líder, título, sede, tolerancias; favor y anatema), la amenaza exterior (despertarla, nombre, lado y año),
// coaliciones y llamadas a las armas, y los motivos secretos de todos.
import { faithKey, OBJECTIVE_KINDS, RELIGIONS, toleranceLabel, type FaithAuthority, rewardText, THREAT_SIDES, type Coalition, type CallToArms, type Objective, type ThreatState } from '@risk/shared';
import { request, type GameSocket } from './net';
import type { WorldModel } from './world';
import { helpButton } from './wiki';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

interface MasterPowers {
  church: { faiths: FaithAuthority[]; relations: Record<string, number>; rows: { id: number; name: string; religion: string; favor: number; excommunicated: boolean; reputation: number }[] };
  threat: ThreatState;
  presets: { name: string; leader: string; color: string }[];
  coalitions: Coalition[];
  calls: CallToArms[];
}

export async function openMasterPowers(socket: GameSocket, world: WorldModel) {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = `<div class="modal-box master mp" role="dialog" aria-label="Poderes y motivos"><p class="hint">Cargando…</p></div>`;
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.modal-box')!;
  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  const rel = (id: string) => RELIGIONS.find((r) => r.id === id)?.name ?? id;
  const cname = (id: number | null) => (id !== null ? world.countries.get(id)?.name ?? '¿?' : '—');
  let tab = 'iglesia';
  let realm = '';

  const render = async (msg = '') => {
    let p: MasterPowers;
    let motives: Objective[];
    try {
      p = await request<MasterPowers>(socket, 'master:powers');
      motives = await request<Objective[]>(socket, 'master:objectives');
    } catch (err) {
      box.innerHTML = `<p class="hint">${esc((err as Error).message)}</p>`;
      return;
    }
    const t = p.threat;
    const y = world.turn.year;
    const open = motives.filter((o) => !o.done && !o.failed && (!realm || String(o.country) === realm));
    const kings = [...world.countries.values()].filter((c) => c.ownerId && !c.npc);
    box.innerHTML = `
      <div class="re-head"><div class="hud-title">⛪ PODERES Y MOTIVOS</div>${helpButton('mesa')}<button class="close" aria-label="Cerrar">✕</button></div>
      <div class="ns-tabs">${[['iglesia', '🕯 Fes'], ['amenaza', '🔥 Amenaza'], ['coaliciones', '🤝 Coaliciones'], ['motivos', '🎯 Motivos']].map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="mp-msg hint">${esc(msg)}</p>
      <div class="mp-body" ${tab === 'iglesia' ? '' : 'hidden'}>
        <p class="hint">Una autoridad por cada religión del mundo. Cada reino trata solo con la de su fe oficial.</p>
        ${p.church.faiths.map((f) => `<div class="th-coal mp-faith" data-rel="${esc(f.religion)}"><b>${esc(rel(f.religion))}</b>
          <div class="le-actions"><label>Institución <input class="mf-faith" value="${esc(f.faith)}" maxlength="60"></label><label>Título <input class="mf-title" value="${esc(f.title)}" maxlength="60"></label><label>Líder <input class="mf-leader" value="${esc(f.leader)}" maxlength="60"></label></div>
          <div class="le-actions"><label>Sede <select class="mf-seat">${[...world.provinces.values()].filter((pr) => pr.religion === f.religion).sort((a, b) => b.population - a.population).map((pr) => `<option value="${pr.id}" ${pr.id === f.seat ? 'selected' : ''}>${esc(pr.city || pr.name)}</option>`).join('')}</select></label><button class="mf-save">Guardar</button></div>
          <small>${p.church.faiths.filter((o) => o.religion !== f.religion).map((o) => `${esc(rel(o.religion))}: <input type="number" class="mf-tol" data-other="${esc(o.religion)}" min="-100" max="100" value="${p.church.relations[faithKey(f.religion, o.religion)] ?? 0}" style="width:56px"> (${esc(toleranceLabel(p.church.relations[faithKey(f.religion, o.religion)] ?? 0))})`).join(' · ')}</small></div>`).join('')}
        <table class="mp-table"><tr><th>Reino</th><th>Fe</th><th>Favor</th><th>Reputación</th><th></th></tr>
        ${p.church.rows.map((r) => `<tr><td>${esc(r.name)}${r.excommunicated ? ' 🔥' : ''}</td><td>${esc(rel(r.religion))}</td><td>${r.favor}</td><td>${r.reputation}</td><td>
          <button data-fav="${r.id}" data-d="-10">−10</button><button data-fav="${r.id}" data-d="10">+10</button>
          ${r.excommunicated ? `<button data-exc="${r.id}" data-v="0">Levantar anatema</button>` : `<button data-exc="${r.id}" data-v="1" class="danger">Anatema</button>`}</td></tr>`).join('')}</table>
        <p class="hint">Al pasar el año: bendición con favor ≥ 50 (cada 3 años como mucho), anatema con ≤ −50 y perdón al superar −20. Los diezmos sin respuesta y las denuncias se aplican entonces.</p>
      </div>
      <div class="mp-body" ${tab === 'amenaza' ? '' : 'hidden'}>
        <p>${t.active ? (t.defeated ? '✓ Vencida.' : y >= t.arrival ? `🔥 <b>${esc(t.name)}</b> está en el mapa (desde ${t.arrival}). Próxima oleada: ${t.wave.toLocaleString('es-ES')} hombres.` : `⏳ Despierta: llega en ${t.arrival} por el ${t.side} (presagios el año antes).`) : 'Dormida: no aparece hasta que la despiertes.'}</p>
        <div class="le-actions">
          <label>Quién <select class="mp-preset">${p.presets.map((x, i) => `<option value="${i}" ${x.name === t.name ? 'selected' : ''}>${esc(x.name)} (${esc(x.leader)})</option>`).join('')}</select></label>
          <label>Lado <select class="mp-side">${THREAT_SIDES.map((s) => `<option ${s === t.side ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
          <label>Llega en <input type="number" class="mp-arrival" value="${Math.max(t.arrival, y + 2)}" min="${y + 1}"></label>
        </div>
        <div class="le-actions"><label>Nombre propio <input class="mp-tname" value="${esc(t.name)}" maxlength="50"></label><label>Caudillo <input class="mp-tleader" value="${esc(t.leader)}" maxlength="50"></label></div>
        <div class="le-actions">${t.active ? '<button class="mp-t-save">Guardar cambios</button><button class="mp-t-off danger">Dormirla</button>' : '<button class="mp-t-on">🔥 Despertar la amenaza</button>'}</div>
        <p class="hint">Entra por la provincia más extrema de ese lado (mejor sin dueño), recibe una oleada nueva cada dos años (+25 % cada vez, como mucho 4 ejércitos) y marcha hacia la tierra de reyes más cercana. Avisa por la Gaceta y por Discord a los reinos amenazados. Con 2 años sin ejércitos ni tierras, se da por vencida.</p>
      </div>
      <div class="mp-body" ${tab === 'coaliciones' ? '' : 'hidden'}>
        ${p.coalitions.map((c) => `<div class="th-coal"><b>«${esc(c.name)}»</b> contra ${c.against === 'threat' ? esc(t.name) : esc(cname(c.against))} · desde ${c.since}<br><small>${c.members.map((m) => `${esc(cname(m))}${m === c.leader ? ' (cabeza)' : ''}`).join(', ')}${c.invited.length ? ` · invitados: ${c.invited.map((m) => esc(cname(m))).join(', ')}` : ''}</small> <button data-dis="${c.id}" class="danger">Disolver</button></div>`).join('') || '<p class="hint">No hay coaliciones.</p>'}
        <div class="hud-label">Llamadas a las armas pendientes</div>
        ${p.calls.map((c) => `<p>${esc(cname(c.caller))} llama a <b>${esc(cname(c.ally))}</b> contra ${esc(cname(c.enemy))} (${esc(c.bond)}), para ${c.year}.</p>`).join('') || '<p class="hint">Ninguna.</p>'}
      </div>
      <div class="mp-body" ${tab === 'motivos' ? '' : 'hidden'}>
        <div class="le-actions"><label>Reino <select class="mp-realm"><option value="">Todos</option>${kings.map((c) => `<option value="${c.id}" ${String(c.id) === realm ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
          <select class="mp-new-realm">${kings.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select><button class="mp-new">+ Motivo nuevo al azar</button></div>
        <p class="hint">Sin marcador: son razones dentro del mundo. Cada rey solo ve los suyos (y los que descubran sus espías).</p>
        ${open.map((o) => `<div class="th-motive" data-id="${o.id}"><div class="th-mk"><b>${esc(cname(o.country))}</b> · ${esc(OBJECTIVE_KINDS[o.kind].name)}${o.target !== null ? ` → ${esc(cname(o.target))}` : ''} <small>plazo ${o.deadline}${o.knownBy?.length ? ` · lo saben: ${o.knownBy.map((k) => esc(cname(k))).join(', ')}` : ''}</small></div>
          <textarea class="mp-text" rows="3">${esc(o.text)}</textarea>
          <div class="le-actions"><label>Objetivo <input class="mp-goal" value="${esc(o.goal)}"></label><label>Plazo <input type="number" class="mp-dl" value="${o.deadline}" style="width:70px"></label><button class="mp-save">Guardar</button><button class="mp-del danger">Quitar</button></div>
          <small class="hint">Recompensa: ${esc(rewardText(o.reward))} · Si falla: ${esc(o.penalty)}</small></div>`).join('') || '<p class="hint">Ningún motivo abierto.</p>'}
        <details><summary>Cerrados (${motives.filter((o) => o.done || o.failed).length})</summary>${motives.filter((o) => o.done || o.failed).map((o) => `<p>${o.done ? '✓' : '✗'} ${esc(cname(o.country))}: ${esc(o.goal)} (${o.closedYear})</p>`).join('')}</details>
      </div>`;
    const q = <T extends Element = HTMLElement>(s: string) => box.querySelector<T>(s);
    q('.close')!.addEventListener('click', close);
    box.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      tab = b.dataset.tab!;
      void render();
    }));
    const call = async (event: Parameters<typeof request>[1], payload: unknown, ok: string) => {
      try {
        await request(socket, event, payload as never);
        await render(ok);
      } catch (err) {
        const m = q('.mp-msg');
        if (m) m.textContent = (err as Error).message;
      }
    };
    box.querySelectorAll<HTMLElement>('[data-fav]').forEach((b) => b.addEventListener('click', () => void call('master:church', { country: Number(b.dataset.fav), delta: Number(b.dataset.d) }, 'Favor cambiado.')));
    box.querySelectorAll<HTMLElement>('[data-exc]').forEach((b) => b.addEventListener('click', () => void call('master:church', { country: Number(b.dataset.exc), excommunicate: b.dataset.v === '1' }, b.dataset.v === '1' ? 'Anatema declarado.' : 'Anatema levantado.')));
    box.querySelectorAll<HTMLElement>('.mp-faith').forEach((row) => {
      const religion = row.dataset.rel!;
      row.querySelector('.mf-save')?.addEventListener('click', async () => {
        const v = (c: string) => row.querySelector<HTMLInputElement>(c)!.value;
        await request(socket, 'master:church', { religion, faith: v('.mf-faith'), title: v('.mf-title'), leader: v('.mf-leader'), seat: Number(row.querySelector<HTMLSelectElement>('.mf-seat')?.value) || undefined }).catch(() => {});
        for (const inp of row.querySelectorAll<HTMLInputElement>('.mf-tol')) await request(socket, 'master:church', { religion, other: inp.dataset.other!, tolerance: Number(inp.value) }).catch(() => {});
        await render('Fe guardada.');
      });
    });
    const threatPayload = (active?: boolean) => ({
      ...(active !== undefined ? { active } : {}),
      side: q<HTMLSelectElement>('.mp-side')!.value,
      arrival: Number(q<HTMLInputElement>('.mp-arrival')!.value),
      name: q<HTMLInputElement>('.mp-tname')!.value,
      leader: q<HTMLInputElement>('.mp-tleader')!.value,
    });
    q('.mp-preset')?.addEventListener('change', () => {
      const pr = p.presets[Number(q<HTMLSelectElement>('.mp-preset')!.value)];
      q<HTMLInputElement>('.mp-tname')!.value = pr.name;
      q<HTMLInputElement>('.mp-tleader')!.value = pr.leader;
    });
    q('.mp-t-on')?.addEventListener('click', () => void call('master:threat', { preset: Number(q<HTMLSelectElement>('.mp-preset')!.value), ...threatPayload(true) }, 'La amenaza despierta.'));
    q('.mp-t-save')?.addEventListener('click', () => void call('master:threat', threatPayload(), 'Guardado.'));
    q('.mp-t-off')?.addEventListener('click', () => void call('master:threat', { active: false }, 'La amenaza duerme.'));
    box.querySelectorAll<HTMLElement>('[data-dis]').forEach((b) => b.addEventListener('click', () => void call('master:dissolve', { id: Number(b.dataset.dis) }, 'Coalición disuelta.')));
    q('.mp-realm')?.addEventListener('change', () => {
      realm = q<HTMLSelectElement>('.mp-realm')!.value;
      void render();
    });
    q('.mp-new')?.addEventListener('click', () => void call('master:objective', { op: 'new', country: Number(q<HTMLSelectElement>('.mp-new-realm')!.value) }, 'Motivo nuevo.'));
    box.querySelectorAll<HTMLElement>('.th-motive[data-id]').forEach((row) => {
      const id = Number(row.dataset.id);
      row.querySelector('.mp-save')?.addEventListener('click', () => void call('master:objective', { op: 'edit', id, text: row.querySelector<HTMLTextAreaElement>('.mp-text')!.value, goal: row.querySelector<HTMLInputElement>('.mp-goal')!.value, deadline: Number(row.querySelector<HTMLInputElement>('.mp-dl')!.value) }, 'Motivo guardado.'));
      row.querySelector('.mp-del')?.addEventListener('click', () => void call('master:objective', { op: 'delete', id }, 'Motivo quitado.'));
    });
  };
  await render();
}
