// La corte vista desde la Mesa: lo que piden, prometen o traman los cortesanos
// (para aprobar o rechazar, cambiando las cifras), las conversaciones de los
// reyes (para leerlas o ponerle voz a cualquiera), los cortesanos de cada
// reino (crear o quitar), las conspiraciones y las cartas al rey.
import { COURT_REQUEST_KINDS, PLOT_AIMS, type CourtRequest, type TalkMaster, type TalkThread } from '@risk/shared';
import { esc, request, type GameSocket } from './net';
import type { WorldModel } from './world';
import { animateAvatar } from './avatar';

type Tab = 'pend' | 'conv' | 'gente' | 'tramas' | 'carta';

export async function openTalkMaster(socket: GameSocket, world: WorldModel) {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = '<div class="modal-box master talk-master" role="dialog" aria-label="La corte"><p class="hint">Cargando…</p></div>';
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.talk-master')!;
  let tab: Tab = 'pend';
  let msg = '';
  let d: TalkMaster | null = null;
  let sel: { country: number; key: string } | null = null;
  let thread: TalkThread | null = null;
  let stops: (() => void)[] = [];
  const onUpdate = (p: { country: number; key: string }) => {
    if (tab === 'conv' && sel && sel.country === p.country && sel.key === p.key) void load(true);
    else if (tab === 'pend' || tab === 'conv') void load(false);
  };
  socket.on('talk:mupdate', onUpdate);
  const close = () => {
    stops.forEach((s) => s());
    socket.off('talk:mupdate', onUpdate);
    overlay.remove();
  };
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  const cname = (id: number) => world.countries.get(id)?.name ?? '?';
  const kings = () => [...world.countries.values()].filter((c) => c.ownerId);

  const reqCard = (r: CourtRequest) => {
    const k = COURT_REQUEST_KINDS[r.kind];
    const e = r.effect;
    const fx = [e.gold ? `${e.gold > 0 ? '+' : ''}${e.gold} oro` : '', e.loyalty ? `lealtad ${e.loyalty > 0 ? '+' : ''}${e.loyalty}` : '', e.contentment ? `contento ${e.contentment > 0 ? '+' : ''}${e.contentment}` : '', e.removes?.length ? `se va de la corte: ${e.removes.length}` : ''].filter(Boolean).join(', ');
    return `<div class="tm-req ${r.source}" data-id="${r.id}">
      <div>${k.icon} <b>${esc(k.name)}</b> · ${esc(cname(r.country))} · <b>${esc(r.who)}</b> · año ${r.year} <button class="tm-open" data-c="${r.country}" data-k="${r.person}">ver conversación</button></div>
      <p>${esc(r.text)}</p>
      ${r.effects?.length ? `<p class="hint">Si lo apruebas: ${r.effects.map(esc).join(' · ')}</p>` : ''}
      ${r.status === 'pending' ? `<div class="le-actions"><label>Oro <input class="tm-gold" type="number" value="${e.gold ?? ''}"></label><label>Lealtad <input class="tm-loy" type="number" value="${e.loyalty ?? ''}"></label><label>Contento <input class="tm-con" type="number" value="${e.contentment ?? ''}"></label>${e.removes?.length ? '<small>(y alguien deja la corte)</small>' : ''}</div>
      <textarea class="tm-note" rows="2" maxlength="600" placeholder="Carta al rey (opcional: si la dejas vacía, se escribe sola)"></textarea>
      <div class="le-actions"><button class="tm-ok on">✓ Aprobar</button><button class="tm-no danger">✗ Rechazar</button></div>` : `<small>${r.status === 'approved' ? '✓ Aprobado' : '✗ Rechazado'}${fx ? ` · ${esc(fx)}` : ''}${r.note ? ` · «${esc(r.note)}»` : ''}</small>`}
    </div>`;
  };

  const render = () => {
    stops.forEach((s) => s());
    stops = [];
    if (!d) return;
    const pend = d.requests.filter((r) => r.status === 'pending');
    const waiting = d.threads.filter((t) => t.waiting && t.possessed).length;
    let body = '';
    if (tab === 'pend') {
      body = `${pend.length > 1 ? '<div class="le-actions"><button class="tm-all on">✓ Aprobar todo tal cual</button></div>' : ''}
        ${pend.map(reqCard).join('') || '<p class="hint">Nada pendiente. Aquí llega lo que los cortesanos piden o lo que el rey les promete al hablar, cómo les trató (lealtad), las audiencias que el rey concede o niega y las conspiraciones a punto de estallar.</p>'}
        <details><summary>Decididas (${d.requests.length - pend.length})</summary>${d.requests.filter((r) => r.status !== 'pending').slice(0, 40).map(reqCard).join('')}</details>`;
    } else if (tab === 'conv') {
      body = `<div class="tm-grid"><div class="tm-list">${d.threads.map((t) => `<button class="tm-row ${sel && sel.country === t.country && sel.key === t.key ? 'on' : ''} ${t.waiting ? 'wait' : ''}" data-c="${t.country}" data-k="${t.key}"><b>${esc(t.countryName)}</b> · ${esc(t.name)} <small>${esc(t.title)} · ${t.count} mensajes${t.possessed ? ' · 🎭 voz tuya' : ''}${t.waiting ? ' · espera respuesta' : ''}</small><small>${t.last ? esc(t.last.text.slice(0, 90)) : ''}</small></button>`).join('') || '<p class="hint">Ningún rey ha hablado todavía con su corte.</p>'}</div>
        <div class="ct-chat tm-chat">${thread && sel ? `<div class="ct-who"><canvas class="ct-face"></canvas><div><b>${esc(thread.person.name)}</b><small>${esc(thread.person.title)} · ${esc(cname(sel.country))}</small>${thread.person.persona ? `<small>${esc(thread.person.persona)}</small>` : ''}<label><input type="checkbox" class="tm-poss" ${thread.person.possessed ? 'checked' : ''}> 🎭 Le pongo voz yo (la IA no responde)</label></div></div>
          <div class="ct-log">${thread.messages.map((m) => m.from === 'narrador' ? `<p class="ct-msg narr">${esc(m.text)}</p>` : `<div class="ct-msg ${m.from === 'rey' ? 'king' : 'them'}"><b>${m.from === 'rey' ? 'El rey' : esc(thread!.person.name)}${m.master ? ' (tú)' : m.canned ? ' (frase hecha)' : ''}</b><span>${esc(m.text)}</span></div>`).join('')}</div>
          <div class="ct-say"><textarea rows="2" maxlength="1200" placeholder="Responder como ${esc(thread.person.name)}…"></textarea><button class="tm-say on">Responder</button><button class="tm-narr" title="Un texto del narrador: lo que pasa en la sala">Narrar</button></div>` : '<p class="hint">Elige una conversación.</p>'}</div></div>`;
    } else if (tab === 'gente') {
      body = `<p class="hint">Los consejeros, herederos y bufón salen solos. Aquí puedes añadir cortesanos con su carácter y sus secretos (la IA los usará al hablar) o echar a alguien de la corte.</p>
        ${Object.entries(d.custom).map(([cid, people]) => `<details><summary><b>${esc(cname(Number(cid)))}</b> · ${people.length} personas</summary>${people.map((p) => `<p>${esc(p.name)} <small>(${esc(p.title)}${p.loyalty !== null ? `, lealtad ${p.loyalty}` : ''})</small> ${p.kind === 'cortesano' || p.kind === 'consejero' || p.kind === 'subdito' ? `<button class="danger tm-rm" data-c="${cid}" data-k="${p.key}">Quitar</button>` : ''}</p>`).join('')}</details>`).join('')}
        <div class="hud-label">Añadir un cortesano</div>
        <div class="le-grid"><label>Reino <select class="tc-country">${kings().map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>
          <label>Nombre <input class="tc-name" maxlength="60" placeholder="Doña Brianda de Haro"></label>
          <label>Cargo o papel <input class="tc-title" maxlength="60" placeholder="dama de compañía de la reina"></label>
          <label>Edad <input class="tc-age" type="number" value="35"></label>
          <label>Lealtad <input class="tc-loy" type="number" value="60"></label>
          <label>Rasgos (con comas) <input class="tc-traits" maxlength="80" placeholder="chismosa, astuta"></label>
          <label>Ambición <input class="tc-amb" maxlength="120" placeholder="casar a su sobrina con el heredero"></label></div>
        <label>Carácter y secretos (lo que sabe la IA) <textarea class="tc-persona" rows="3" maxlength="1200" placeholder="Sabe que el tesorero roba. Odia a la consorte. Habla con refranes."></textarea></label>
        <div class="le-actions"><button class="tc-go on">Añadir a la corte</button></div>`;
    } else if (tab === 'tramas') {
      body = `<p class="hint">Los consejeros con muy poca lealtad empiezan a conspirar. Cada año la trama crece; si el maestro espía es leal y hábil, puede descubrirla y contárselo al rey si este le pregunta. Cuando la trama está lista, te llega a «Por decidir»: si la apruebas, sale bien; si no, les descubren.</p>
        ${d.plots.map((p) => `<p>${p.status === 'tramando' ? '🗡' : p.status === 'hecha' ? '☠' : p.status === 'abortada' ? '✗' : '⚠'} <b>${esc(cname(p.country))}</b>: ${esc(p.leaderName)} trama ${esc(PLOT_AIMS[p.aim])} · ${p.strength}%${p.known ? ' · el espía lo sabe' : ''} · ${p.status} (${p.year})</p>`).join('') || '<p class="hint">Ninguna conspiración en marcha.</p>'}`;
    } else {
      body = `<p class="hint">Una carta lacrada que el rey recibe en su gabinete (de un noble, un espía, un enemigo, un dios disfrazado…).</p>
        <div class="le-grid"><label>Para <select class="tl-country">${kings().map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>
          <label>De <input class="tl-from" maxlength="80" placeholder="Un amigo que no puede dar su nombre"></label>
          <label>Título <input class="tl-title" maxlength="120" placeholder="Os quieren muerto"></label></div>
        <textarea class="tl-text" rows="6" maxlength="2000" style="width:100%"></textarea>
        <div class="le-actions"><button class="tl-go on">Lacrar y enviar</button></div>`;
    }
    box.innerHTML = `<div class="re-head"><div class="hud-title">🏛 LA CORTE (MESA)</div><button class="close" aria-label="Cerrar">✕</button></div>
      <div class="ns-tabs">${[['pend', `⏳ Por decidir (${pend.length})`], ['conv', `🗣 Conversaciones${waiting ? ` (${waiting} esperan)` : ''}`], ['gente', '👥 Cortesanos'], ['tramas', '🗡 Conspiraciones'], ['carta', '✉ Carta a un rey']].map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="rr-msg">${esc(msg)}</p><div class="dm-body">${body}</div>`;
    msg = '';
    box.querySelector('.close')!.addEventListener('click', close);
    box.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      tab = b.dataset.tab as Tab;
      render();
    }));
    const act = async (fn: () => Promise<unknown>, ok: string) => {
      try {
        const r = await fn();
        msg = typeof r === 'string' ? r : ok;
      } catch (err) {
        msg = (err as Error).message;
      }
      await load(tab === 'conv');
    };
    const num = (el: HTMLInputElement | null) => (el && el.value.trim() !== '' ? Number(el.value) : null);
    box.querySelectorAll<HTMLElement>('.tm-req').forEach((el) => {
      const id = Number(el.dataset.id);
      const send = (status: 'approved' | 'rejected') => act(() => request<string>(socket, 'talk:decide', {
        id, status,
        gold: num(el.querySelector('.tm-gold')), loyalty: num(el.querySelector('.tm-loy')), contentment: num(el.querySelector('.tm-con')),
        note: el.querySelector<HTMLTextAreaElement>('.tm-note')?.value ?? '',
      }), '');
      el.querySelector('.tm-ok')?.addEventListener('click', () => void send('approved'));
      el.querySelector('.tm-no')?.addEventListener('click', () => void send('rejected'));
    });
    box.querySelector('.tm-all')?.addEventListener('click', () => void act(async () => {
      for (const r of pend) await request(socket, 'talk:decide', { id: r.id, status: 'approved' });
      return `Aprobadas ${pend.length}.`;
    }, ''));
    box.querySelectorAll<HTMLButtonElement>('.tm-open, .tm-row').forEach((b) => b.addEventListener('click', () => {
      sel = { country: Number(b.dataset.c), key: b.dataset.k! };
      tab = 'conv';
      void load(true);
    }));
    if (tab === 'conv' && thread && sel) {
      const s = sel;
      const face = box.querySelector<HTMLCanvasElement>('.ct-face');
      if (face) stops.push(animateAvatar(face, () => thread!.person.avatar, 3));
      const log = box.querySelector<HTMLElement>('.ct-log');
      if (log) log.scrollTop = log.scrollHeight;
      box.querySelector<HTMLInputElement>('.tm-poss')?.addEventListener('change', (e) => void act(() => request(socket, 'talk:possess', { ...s, on: (e.target as HTMLInputElement).checked }), (e.target as HTMLInputElement).checked ? 'Ahora le pones voz tú: la IA no responderá.' : 'La IA vuelve a hablar por él.'));
      const ta = box.querySelector<HTMLTextAreaElement>('.tm-chat textarea');
      box.querySelector('.tm-say')?.addEventListener('click', () => void act(() => request(socket, 'talk:msay', { ...s, text: ta!.value }), 'Enviado.'));
      box.querySelector('.tm-narr')?.addEventListener('click', () => void act(() => request(socket, 'talk:msay', { ...s, text: ta!.value, narrator: true }), 'Narrado.'));
    }
    box.querySelectorAll<HTMLButtonElement>('.tm-rm').forEach((b) => b.addEventListener('click', () => void act(() => request(socket, 'talk:remove', { country: Number(b.dataset.c), key: b.dataset.k! }), 'Fuera de la corte.')));
    box.querySelector('.tc-go')?.addEventListener('click', () => {
      const v = (c: string) => box.querySelector<HTMLInputElement | HTMLTextAreaElement>(c)!.value;
      void act(() => request(socket, 'talk:create', { country: Number(v('.tc-country')), name: v('.tc-name'), title: v('.tc-title'), persona: v('.tc-persona'), traits: v('.tc-traits'), loyalty: Number(v('.tc-loy')), ambition: v('.tc-amb'), age: Number(v('.tc-age')) }), 'Nuevo cortesano en la corte.');
    });
    box.querySelector('.tl-go')?.addEventListener('click', () => {
      const v = (c: string) => box.querySelector<HTMLInputElement | HTMLTextAreaElement>(c)!.value;
      void act(() => request(socket, 'talk:letter', { country: Number(v('.tl-country')), from: v('.tl-from'), title: v('.tl-title'), text: v('.tl-text') }), 'Carta enviada: el rey la verá lacrada en su gabinete.');
    });
  };

  async function load(withThread: boolean) {
    try {
      d = await request<TalkMaster>(socket, 'talk:master');
      if (withThread && sel) thread = await request<TalkThread>(socket, 'talk:mthread', sel);
    } catch (err) {
      msg = (err as Error).message;
    }
    if (document.body.contains(overlay)) render();
  }
  await load(false);
}
