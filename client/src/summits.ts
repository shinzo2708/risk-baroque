// Cumbres: la sala de una cumbre (chat en vivo entre 2-4 reyes, el tratado que
// se redacta y se firma) y, para el Máster, la revisión del tratado antes de
// aplicarlo. Desde ✉ Diplomacia (reyes) y desde la Mesa (admin).
import { SUMMIT_MAX_GUESTS, TERM_NAMES, type Summit, type SummitMessage, type TreatyTerm } from '@risk/shared';
import { esc, request, type GameSocket } from './net';
import type { WorldModel } from './world';
import { flagCanvas } from './flag';
import { portraitHtml, mountPortraits } from './portraits';

const STATUS: Record<Summit['status'], string> = { abierta: 'abierta', firmada: 'firmada · la revisa el Máster', aplicada: 'en vigor', rechazada: 'rechazada por el Máster', cerrada: 'cerrada' };

export function openSummits(socket: GameSocket, world: WorldModel, me: number | null, admin = false) {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = '<div class="modal-box summits" role="dialog" aria-label="Cumbres"><p class="hint">Cargando…</p></div>';
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.summits')!;
  let list: Summit[] = [];
  let sel: number | null = null;
  let msgs: SummitMessage[] = [];
  const cname = (id: number) => world.countries.get(id)?.name ?? '¿?';
  const onMsg = (m: SummitMessage) => {
    if (m.summit !== sel) return;
    msgs.push(m);
    drawLog();
  };
  const onChange = () => void load();
  socket.on('summit:message', onMsg);
  socket.on('summit:changed', onChange);
  const close = () => {
    socket.off('summit:message', onMsg);
    socket.off('summit:changed', onChange);
    overlay.remove();
  };
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  const say = (t: string, bad = false) => {
    const el = box.querySelector<HTMLElement>('.sm-msg');
    if (el) {
      el.textContent = t;
      el.classList.toggle('bad', bad);
    }
  };
  const act = async (event: Parameters<typeof request>[1], payload: unknown, ok: string) => {
    try {
      await request(socket, event, payload as never);
      say(ok);
      await load();
    } catch (err) {
      say((err as Error).message, true);
    }
  };

  const load = async () => {
    try {
      list = await request<Summit[]>(socket, 'summit:list');
    } catch (err) {
      box.innerHTML = `<p class="hint">${esc((err as Error).message)}</p>`;
      return;
    }
    if (sel !== null && list.some((s) => s.id === sel)) msgs = await request<SummitMessage[]>(socket, 'summit:history', { id: sel }).catch(() => []);
    render();
  };

  const drawLog = () => {
    const log = box.querySelector<HTMLElement>('.sm-log');
    if (!log) return;
    log.innerHTML = msgs.map((m) => `<div class="sm-line ${m.country === me ? 'mine' : ''}">${portraitHtml(world, m.country, 'ruler')}<div><b>${esc(cname(m.country))}</b> <small>${new Date(m.at).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small><p>${esc(m.text)}</p></div></div>`).join('') || '<p class="hint">Nadie ha hablado todavía.</p>';
    mountPortraits(log, world);
    log.scrollTop = log.scrollHeight;
  };

  const render = () => {
    const s = list.find((x) => x.id === sel) ?? null;
    const kings = [...world.countries.values()].filter((c) => c.ownerId && !c.npc && c.id !== me);
    box.innerHTML = `
      <div class="re-head"><div class="hud-title">🏛 CUMBRES${admin ? ' (MÁSTER)' : ''}</div><button class="close" aria-label="Cerrar">✕</button></div>
      <div class="sm-wrap">
        <div class="sm-side">
          ${list.map((x) => `<button class="sm-item ${x.id === sel ? 'on' : ''}" data-id="${x.id}"><b>${esc(x.title)}</b><small>${x.members.map(cname).map(esc).join(', ')}${x.invited.length ? ` · invitados: ${x.invited.map(cname).map(esc).join(', ')}` : ''}</small><small>${STATUS[x.status]}${x.secret ? ' · secreta' : ''}${me !== null && x.invited.includes(me) ? ' · <b>te invitan</b>' : ''}</small></button>`).join('') || '<p class="hint">No hay cumbres.</p>'}
          ${!admin && me !== null ? `<details class="sm-new" ${list.length ? '' : 'open'}><summary>+ Convocar una cumbre</summary>
            <input class="sm-title" maxlength="80" placeholder="Cumbre de los Tres Ríos">
            <div class="sm-guests">${kings.map((c) => `<label><input type="checkbox" value="${c.id}"> ${esc(c.name)}</label>`).join('')}</div>
            <label><input type="checkbox" class="sm-secret"> Secreta (no sale en la Gaceta)</label>
            <button class="sm-create">Convocar (hasta ${SUMMIT_MAX_GUESTS} reyes)</button></details>` : ''}
        </div>
        <div class="sm-main">${s ? room(s) : '<p class="hint">Elige una cumbre o convoca una nueva. En la sala habláis en privado, redactáis un tratado y, cuando todos firman, el Máster lo revisa y entra en vigor: pactos, tributos, bodas o cesiones de provincias.</p>'}</div>
      </div>
      <p class="sm-msg hint"></p>`;
    box.querySelector('.close')!.addEventListener('click', close);
    box.querySelectorAll<HTMLElement>('.sm-item').forEach((b) => b.addEventListener('click', async () => {
      sel = Number(b.dataset.id);
      msgs = await request<SummitMessage[]>(socket, 'summit:history', { id: sel }).catch(() => []);
      render();
    }));
    box.querySelector('.sm-create')?.addEventListener('click', () => {
      const invite = [...box.querySelectorAll<HTMLInputElement>('.sm-guests input:checked')].map((i) => Number(i.value));
      void act('summit:create', { title: box.querySelector<HTMLInputElement>('.sm-title')!.value, invite, secret: box.querySelector<HTMLInputElement>('.sm-secret')!.checked }, 'Cumbre convocada: los invitados reciben el aviso (también por Discord).');
    });
    if (s) wireRoom(s);
    drawLog();
  };

  const termRow = (t: TreatyTerm, i: number) => `<label class="sm-term"><input type="checkbox" data-t="${i}" checked> ${TERM_NAMES[t.kind]}: ${esc(cname(t.a))} ${t.kind === 'cession' ? `cede ${esc(world.provinces.get(t.province ?? -1)?.name ?? '¿?')} a` : t.kind === 'tribute' ? `paga ${t.gold} de oro al año a` : 'y'} ${esc(cname(t.b))}</label>`;

  const room = (s: Summit) => {
    const mine = me !== null && s.members.includes(me);
    const invited = me !== null && s.invited.includes(me);
    return `<div class="sm-head"><b>${esc(s.title)}</b> <small>${STATUS[s.status]} · convoca ${esc(cname(s.host))}</small>
        <div class="sm-flags">${s.members.map((m) => `<span data-flag="${m}" title="${esc(cname(m))}"></span>`).join('')}</div></div>
      ${invited ? `<div class="le-actions"><button class="sm-yes">Acudir a la cumbre</button><button class="sm-no danger">Rechazar</button></div>` : ''}
      <div class="sm-log"></div>
      ${mine && (s.status === 'abierta' || s.status === 'firmada') ? `<div class="sm-send"><input class="sm-text" maxlength="800" placeholder="Hablad en la cumbre…"><button class="sm-say">Enviar</button></div>` : ''}
      <div class="hud-label">📜 Tratado</div>
      ${s.treaty ? `<blockquote class="sm-treaty">${esc(s.treaty)}</blockquote><p class="hint">Redactado por ${esc(cname(s.treatyBy ?? s.host))} · firmas: ${s.signatures.map(cname).map(esc).join(', ') || 'ninguna'}${s.members.filter((m) => !s.signatures.includes(m)).length ? ` · faltan: ${s.members.filter((m) => !s.signatures.includes(m)).map(cname).map(esc).join(', ')}` : ''}</p>` : '<p class="hint">Todavía no hay tratado.</p>'}
      ${mine && s.status === 'abierta' ? `<textarea class="sm-draft" rows="4" maxlength="3000" placeholder="Los reinos de … acuerdan una alianza militar, una ruta comercial…; el Reino de X pagará 200 oro al año a…; X cede la provincia de … a …">${esc(s.treaty)}</textarea>
        <div class="le-actions"><button class="sm-save">Proponer este texto (borra las firmas)</button>${s.treaty && me !== null && !s.signatures.includes(me) ? '<button class="sm-sign">✒ Firmar el tratado</button>' : ''}<button class="sm-leave danger">Levantarse de la cumbre</button></div>` : ''}
      ${s.terms.length && s.status !== 'abierta' ? `<div class="hud-label">Lo que entiende la Mesa (${esc(s.termsBy ?? 'reglas')})</div><div class="sm-terms">${s.terms.map(termRow).join('')}</div>` : ''}
      ${admin && s.status === 'firmada' ? `<div class="le-actions"><button class="sm-apply">Aplicar lo marcado</button><button class="sm-reject danger">Rechazar el tratado</button></div>` : ''}`;
  };

  const wireRoom = (s: Summit) => {
    box.querySelectorAll<HTMLElement>('[data-flag]').forEach((el) => {
      const c = world.countries.get(Number(el.dataset.flag));
      if (c) el.append(flagCanvas(c.flag, 1, 'sm-flag'));
    });
    box.querySelector('.sm-yes')?.addEventListener('click', () => void act('summit:answer', { id: s.id, accept: true }, 'Acudís a la cumbre.'));
    box.querySelector('.sm-no')?.addEventListener('click', () => void act('summit:answer', { id: s.id, accept: false }, 'Invitación rechazada.'));
    const say1 = async () => {
      const inp = box.querySelector<HTMLInputElement>('.sm-text')!;
      if (!inp.value.trim()) return;
      try {
        await request(socket, 'summit:send', { id: s.id, text: inp.value });
        inp.value = '';
      } catch (err) {
        say((err as Error).message, true);
      }
    };
    box.querySelector('.sm-say')?.addEventListener('click', () => void say1());
    box.querySelector('.sm-text')?.addEventListener('keydown', (e) => (e as KeyboardEvent).key === 'Enter' && void say1());
    box.querySelector('.sm-save')?.addEventListener('click', () => void act('summit:draft', { id: s.id, text: box.querySelector<HTMLTextAreaElement>('.sm-draft')!.value }, 'Texto propuesto. Los demás deben firmarlo.'));
    box.querySelector('.sm-sign')?.addEventListener('click', () => void act('summit:sign', { id: s.id }, 'Habéis firmado el tratado.'));
    box.querySelector('.sm-leave')?.addEventListener('click', () => void act('summit:leave', { id: s.id }, 'Os habéis levantado de la cumbre.'));
    box.querySelector('.sm-apply')?.addEventListener('click', () => {
      const keep = [...box.querySelectorAll<HTMLInputElement>('.sm-term input')].filter((i) => i.checked).map((i) => s.terms[Number(i.dataset.t)]);
      void act('master:summitApply', { id: s.id, terms: keep }, 'Tratado aplicado: los pactos ya están en vigor.');
    });
    box.querySelector('.sm-reject')?.addEventListener('click', () => void act('master:summitReject', { id: s.id }, 'Tratado rechazado.'));
  };

  void load();
}
