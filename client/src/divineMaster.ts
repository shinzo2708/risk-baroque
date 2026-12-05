// Voluntad divina (Mesa del Máster): los actos que el juego propone para los
// dioses (milagros, castigos, señales, sueños, campeones, bendiciones y
// maldiciones, cismas). El Máster los lee, cambia el texto o la fuerza, y los
// aprueba o rechaza; también puede hacer que un dios actúe cuando quiera.
import { ACT_KINDS, DOMAINS, QUEST_NAMES, RELATION_NAMES, RELIGIONS, type DivineAct, type DivineActKind, type DivineMaster } from '@risk/shared';
import { esc, request, type GameSocket } from './net';
import type { WorldModel } from './world';
import { ACT_SCENE, playScene } from './pixelScene';

export async function openDivineMaster(socket: GameSocket, world: WorldModel) {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = `<div class="modal-box master divine-master" role="dialog" aria-label="Voluntad divina"><p class="hint">Cargando…</p></div>`;
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.divine-master')!;
  let stops: (() => void)[] = [];
  const close = () => {
    stops.forEach((s) => s());
    overlay.remove();
  };
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  let tab: 'pend' | 'hist' | 'crear' | 'fe' = 'pend';
  let msg = '';
  const cname = (id: number | null) => (id !== null ? world.countries.get(id)?.name ?? '?' : 'el mundo');
  const rel = (id: string) => RELIGIONS.find((r) => r.id === id)?.name ?? id;

  const render = async () => {
    stops.forEach((s) => s());
    stops = [];
    let d: DivineMaster;
    try {
      d = await request<DivineMaster>(socket, 'divine:master');
    } catch (err) {
      box.innerHTML = `<p class="hint">${esc((err as Error).message)}</p>`;
      return;
    }
    const god = (id: string) => Object.values(d.pantheons).flat().find((g) => g.id === id);
    const pending = d.acts.filter((a) => a.status === 'pending');
    const card = (a: DivineAct, editable: boolean) => {
      const g = god(a.god);
      const dom = g ? DOMAINS[g.domain] : null;
      return `<div class="dm-act ${a.status}" data-id="${a.id}" style="--gc:${dom?.color ?? '#c9921e'}">
        <canvas class="dm-art" data-scene="${ACT_SCENE[a.kind] ?? 'sign'}" data-god="${a.god}"></canvas>
        <div class="dm-info">
          <div class="dm-kind">${ACT_KINDS[a.kind].icon} ${esc(ACT_KINDS[a.kind].name)} · ${dom?.icon ?? ''} ${esc(g?.name ?? '?')}, ${esc(g?.epithet ?? '')} · <b>${esc(cname(a.country))}</b> · año ${a.year}</div>
          <small class="dm-reason">Por qué: ${esc(a.reason)}${a.request ? ` · Pide: ${esc(QUEST_NAMES[a.request])}` : ''}</small>
          ${editable ? `<input class="dm-title" maxlength="120" value="${esc(a.title)}">
          <textarea class="dm-text" rows="4" maxlength="1200">${esc(a.text)}</textarea>
          <div class="le-actions"><label title="1 suave, 3 muy fuerte">Fuerza <select class="dm-power">${[1, 2, 3].map((n) => `<option ${n === a.power ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          <button class="dm-ok on">✨ Aprobar</button><button class="dm-no danger">Rechazar</button></div>` : `<b>${esc(a.title)}</b><p>${esc(a.text)}</p><small>${a.status === 'approved' ? '✓ Aprobado' : '✗ Rechazado'} · fuerza ${a.power}</small>`}
        </div></div>`;
    };
    const kings = [...world.countries.values()].filter((c) => c.ownerId);
    let body = '';
    if (tab === 'pend') body = pending.length ? pending.map((a) => card(a, true)).join('') : '<p class="hint">No hay nada pendiente. Al empezar cada año, el juego propone lo que harían los dioses según el favor, la piedad, las guerras y las herejías de cada reino.</p>';
    else if (tab === 'hist') body = d.acts.filter((a) => a.status !== 'pending').slice().reverse().slice(0, 40).map((a) => card(a, false)).join('') || '<p class="hint">Todavía no ha actuado ningún dios.</p>';
    else if (tab === 'crear') {
      body = `<p class="hint">Haced que un dios actúe ahora. Se aplica en el momento, sale en la próxima Gaceta y el rey lo ve como una aparición.</p>
        <div class="le-grid">
          <label>Reino <select class="dc-country">${kings.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>
          <label>Dios <select class="dc-god"></select></label>
          <label>Qué hace <select class="dc-kind">${(Object.keys(ACT_KINDS) as DivineActKind[]).filter((k) => k !== 'cisma').map((k) => `<option value="${k}">${ACT_KINDS[k].icon} ${esc(ACT_KINDS[k].name)}</option>`).join('')}</select></label>
          <label>Provincia (opcional) <select class="dc-prov"><option value="">— la capital —</option></select></label>
          <label>Si es un sueño, pide <select class="dc-req">${Object.entries(QUEST_NAMES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
          <label>Fuerza <select class="dc-power"><option>1</option><option selected>2</option><option>3</option></select></label>
        </div>
        <label>Título (opcional) <input class="dc-title" maxlength="120"></label>
        <label>Texto (opcional: si lo dejáis vacío, se escribe solo) <textarea class="dc-text" rows="4" maxlength="1200"></textarea></label>
        <div class="le-actions"><button class="dc-go on">✨ Que actúe</button></div>`;
    } else {
      body = `${Object.entries(d.pantheons).map(([r, gods]) => `<div class="th-coal"><b>${esc(rel(r))}</b><br>${gods.map((g) => `${DOMAINS[g.domain].icon} <b>${esc(g.name)}</b> <small>${esc(g.epithet)} (${g.temperament})</small>`).join(' · ')}</div>`).join('')}
        <table class="mp-table"><tr><th>Reino</th><th>Piedad</th><th>Favor por dios</th></tr>${kings.map((c) => `<tr><td>${esc(c.name)}</td><td>${d.piety[c.id] ?? 0}</td><td><small>${(d.pantheons[c.religion] ?? []).map((g) => `${esc(g.name)} ${d.favor[c.id]?.[g.id] ?? 0}`).join(' · ')}</small></td></tr>`).join('')}</table>
        <div class="hud-label">El salseo del cielo</div>${Object.entries(d.relations).map(([r, rels]) => `<p><b>${esc(rel(r))}</b>: ${rels.map((x) => `${RELATION_NAMES[x.kind].icon} ${esc(god(x.a)?.name ?? '?')} y ${esc(god(x.b)?.name ?? '?')} ${RELATION_NAMES[x.kind].name}${x.secret ? ' (en secreto)' : ''}`).join(' · ')}</p>`).join('')}
        ${d.gossip.slice(0, 10).map((g) => `<p>☁ <b>${esc(g.title)}</b> (${g.year}): ${esc(g.text)}</p>`).join('')}
        <div class="hud-label">Herejías</div>${d.heresies.map((h) => `<p><b>${esc(h.name)}</b> (${esc(rel(h.religion))}) · ${h.provinces.length} provincias${h.adoptedBy.length ? ` · fe de ${h.adoptedBy.map(cname).map(esc).join(', ')}` : ''}<br><small>${esc(h.doctrine)}</small></p>`).join('') || '<p class="hint">Ninguna.</p>'}
        <div class="hud-label">Pruebas abiertas (sueños)</div>${d.quests.map((q) => `<p>${esc(cname(q.country))}: ${esc(god(q.god)?.name ?? '?')} pide ${esc(QUEST_NAMES[q.kind])} (hasta ${q.until})</p>`).join('') || '<p class="hint">Ninguna.</p>'}`;
    }
    box.innerHTML = `
      <div class="re-head"><div class="hud-title">✨ VOLUNTAD DIVINA</div><button class="close" aria-label="Cerrar">✕</button></div>
      <div class="ns-tabs">${[['pend', `⏳ Por decidir (${pending.length})`], ['hist', '📜 Hechos'], ['crear', '✨ Hacer actuar'], ['fe', '⛪ Panteones y favor']].map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="rr-msg">${esc(msg)}</p>
      <div class="dm-body">${body}</div>`;
    msg = '';
    box.querySelector('.close')!.addEventListener('click', close);
    box.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      tab = b.dataset.tab as typeof tab;
      void render();
    }));
    box.querySelectorAll<HTMLCanvasElement>('canvas.dm-art').forEach((cv) => {
      const g = god(cv.dataset.god!);
      stops.push(playScene(cv, cv.dataset.scene!, { god: g ? { color: DOMAINS[g.domain].color, icon: DOMAINS[g.domain].icon, female: g.female } : undefined }));
    });
    box.querySelectorAll<HTMLElement>('.dm-act.pending').forEach((el) => {
      const id = Number(el.dataset.id);
      const send = async (status: 'approved' | 'rejected') => {
        try {
          await request(socket, 'divine:decide', {
            id,
            status,
            title: el.querySelector<HTMLInputElement>('.dm-title')!.value,
            text: el.querySelector<HTMLTextAreaElement>('.dm-text')!.value,
            power: Number(el.querySelector<HTMLSelectElement>('.dm-power')!.value),
          });
          msg = status === 'approved' ? 'Hecho: los dioses han hablado. El rey lo verá y saldrá en la Gaceta.' : 'Rechazado: los dioses callan.';
        } catch (err) {
          msg = (err as Error).message;
        }
        void render();
      };
      el.querySelector('.dm-ok')!.addEventListener('click', () => void send('approved'));
      el.querySelector('.dm-no')!.addEventListener('click', () => void send('rejected'));
    });
    if (tab === 'crear') {
      const cSel = box.querySelector<HTMLSelectElement>('.dc-country')!;
      const gSel = box.querySelector<HTMLSelectElement>('.dc-god')!;
      const pSel = box.querySelector<HTMLSelectElement>('.dc-prov')!;
      const fill = () => {
        const c = world.countries.get(Number(cSel.value));
        gSel.innerHTML = (d.pantheons[c?.religion ?? ''] ?? []).map((g) => `<option value="${g.id}">${DOMAINS[g.domain].icon} ${esc(g.name)}</option>`).join('');
        pSel.innerHTML = '<option value="">— la capital —</option>' + [...world.provinces.values()].filter((p) => p.countryId === c?.id).map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
      };
      cSel.addEventListener('change', fill);
      fill();
      box.querySelector('.dc-go')!.addEventListener('click', async () => {
        try {
          await request(socket, 'divine:create', {
            kind: box.querySelector<HTMLSelectElement>('.dc-kind')!.value,
            god: gSel.value,
            country: Number(cSel.value),
            province: pSel.value ? Number(pSel.value) : null,
            title: box.querySelector<HTMLInputElement>('.dc-title')!.value,
            text: box.querySelector<HTMLTextAreaElement>('.dc-text')!.value,
            power: Number(box.querySelector<HTMLSelectElement>('.dc-power')!.value),
            request: box.querySelector<HTMLSelectElement>('.dc-req')!.value,
          });
          msg = 'El dios ha actuado.';
          tab = 'hist';
        } catch (err) {
          msg = (err as Error).message;
        }
        void render();
      });
    }
  };
  await render();
}
