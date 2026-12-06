import { setDiplomacyOpen } from './pending';
import { mountPortraits, portraitHtml } from './portraits';
import { openSummits } from './summits';
import { openTournaments } from './tournaments';
import { confirmIrreversible } from './confirm';
import { helpButton } from './wiki';
import { BREAK_FX, fxChips, treatyFx } from './consequences';
import { FESTIVAL_COST, MAX_FESTIVAL_GUESTS, relationKey, TREATY_KINDS, type ChatMessage, type TreatyKind } from '@risk/shared';
import type { WorldModel } from './world';
import { esc, request, type GameSocket } from './net';
import { flagCanvas } from './flag';
import { music } from './music';

/** Propuestas recibidas sin contestar. */
export function pendingProposals(world: WorldModel, countryId: number | null): number {
  return countryId === null ? 0 : world.diplomacy.proposals.filter((p) => p.to === countryId).length;
}

/**
 * Ventana de diplomacia: reinos con su relación y pactos, propuestas,
 * chat privado con cada rey, festival y prisioneros.
 */
export function openDiplomacy(socket: GameSocket, world: WorldModel, countryId: number) {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = '<div class="modal-box diplomacy" role="dialog" aria-label="Diplomacia"></div>';
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.diplomacy')!;
  let selected: number | null = null;
  let chat: ChatMessage[] = [];
  setDiplomacyOpen(true);
  const close = () => {
    setDiplomacyOpen(false);
    unsub();
    socket.off('chat:message', onChat);
    overlay.remove();
  };
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  const onChat = (m: ChatMessage) => {
    if (selected !== null && (m.from === selected || m.to === selected)) {
      chat.push(m);
      renderChat();
    }
  };
  socket.on('chat:message', onChat);

  const name = (id: number) => world.countries.get(id)?.name ?? '?';
  const msg = (t: string) => {
    const el = box.querySelector<HTMLElement>('.dp-msg');
    if (el) el.textContent = t;
  };
  const act = async (event: Parameters<typeof request>[1], payload: unknown, ok?: string) => {
    try {
      await request(socket, event, payload);
      if (ok) msg(ok);
    } catch (err) {
      msg((err as Error).message);
    }
  };

  const renderChat = () => {
    const log = box.querySelector<HTMLElement>('.dp-chatlog');
    if (!log) return;
    log.innerHTML = '';
    for (const m of chat) {
      const p = document.createElement('p');
      p.className = m.from === countryId ? 'me' : 'them';
      const who = document.createElement('b');
      who.textContent = m.from === countryId ? 'Tú' : name(m.from);
      p.append(who, document.createTextNode(`: ${m.text}`));
      p.insertAdjacentHTML('afterbegin', portraitHtml(world, m.from));
      log.append(p);
    }
    mountPortraits(log, world);
    log.scrollTop = log.scrollHeight;
  };

  const render = () => {
    const d = world.diplomacy;
    const me = world.countries.get(countryId);
    const others = [...world.countries.values()].filter((c) => c.id !== countryId);
    const incoming = d.proposals.filter((p) => p.to === countryId);
    const prisoners = [...world.countries.values()].filter((c) => c.ruler?.king?.captiveOf === countryId);
    box.innerHTML = `
      <div class="re-head"><div class="hud-title">DIPLOMACIA</div><button class="dp-summits" title="Reunir a varios reyes en una sala privada y firmar un tratado">🏛 Cumbres</button><button class="dp-tourneys" title="Convocar un torneo de justas o mandar a vuestro campeón">🏇 Torneos</button>${helpButton('diplomacia')}<button class="close" aria-label="Cerrar">✕</button></div>
      ${incoming.length ? `<div class="hud-label">Propuestas para ti</div><ul class="factors">${incoming.map((p) => `
        <li><span>${esc(name(p.from))} propone <b>${TREATY_KINDS[p.kind].name.toLowerCase()}</b>${p.gold ? ` (${p.gold} oro/año que pagaría ${esc(name(p.from))})` : ''}${p.kind === 'marriage' ? ` entre ${esc(world.countries.get(p.from)?.ruler?.heirs[p.heirFrom ?? -1]?.name ?? '?')} y ${esc(me?.ruler?.heirs[p.heirTo ?? -1]?.name ?? '?')}` : ''}</span>
          <span class="row"><button data-answer="${p.id}" data-accept="1">Aceptar</button><button data-answer="${p.id}" data-accept="0">Rechazar</button></span></li>`).join('')}</ul>` : ''}
      ${prisoners.length ? `<div class="hud-label">Tus prisioneros</div><ul class="factors">${prisoners.map((c) => `<li><span>${esc(c.ruler!.title)} ${esc(c.ruler!.name)} (${esc(c.name)})</span><button data-release="${c.id}">Liberar</button></li>`).join('')}</ul>` : ''}
      <div class="dp-body">
        <ul class="dp-list"></ul>
        <div class="dp-detail"></div>
      </div>
      <div class="hud-label">Festival en tu capital (${FESTIVAL_COST} oro)</div>
      <div class="dp-guests">${others.filter((c) => c.ownerId).map((c) => `<label class="check"><input type="checkbox" value="${c.id}"> ${esc(c.name)}</label>`).join('') || '<span class="hint">No hay otros reyes que invitar.</span>'}</div>
      <button class="festival">Celebrar festival (+contento, mejor relación con los invitados; máx. ${MAX_FESTIVAL_GUESTS})</button>
      <p class="dp-msg hint"></p>`;
    box.querySelector('.close')!.addEventListener('click', close);
    box.querySelector('.dp-summits')?.addEventListener('click', () => openSummits(socket, world, countryId));
    box.querySelector('.dp-tourneys')?.addEventListener('click', () => openTournaments(socket, world, countryId));
    const list = box.querySelector<HTMLElement>('.dp-list')!;
    for (const c of others) {
      const li = document.createElement('li');
      li.className = c.id === selected ? 'on' : '';
      const rel = d.relations[relationKey(countryId, c.id)] ?? 0;
      li.append(flagCanvas(c.flag, 1, 'flag mini'));
      const span = document.createElement('span');
      span.textContent = c.name + (c.ownerId ? '' : ' (sin rey)');
      const r = document.createElement('small');
      r.textContent = `${rel > 0 ? '+' : ''}${rel}`;
      r.className = rel > 20 ? 'good' : rel < -20 ? 'bad' : '';
      li.append(span, r);
      li.addEventListener('click', async () => {
        selected = c.id;
        chat = [];
        render();
        try {
          chat = await request<ChatMessage[]>(socket, 'chat:history', { with: c.id });
          renderChat();
        } catch {
          /* sin rey: no hay chat */
        }
      });
      list.append(li);
    }
    const det = box.querySelector<HTMLElement>('.dp-detail')!;
    const other = selected !== null ? world.countries.get(selected) : undefined;
    if (!other) {
      det.innerHTML = '<p class="hint">Elige un reino para ver vuestra relación, proponerle pactos o escribir a su rey.</p>';
    } else {
      const treaties = d.treaties.filter((t) => (t.a === countryId && t.b === other.id) || (t.b === countryId && t.a === other.id));
      const myHeirs = me?.ruler?.heirs ?? [];
      const theirHeirs = other.ruler?.heirs ?? [];
      det.innerHTML = `
        <b>${esc(other.name)}</b>${other.ruler ? ` · ${esc(other.ruler.title)} ${esc(other.ruler.name)}, ${other.ruler.age} años` : ''}
        <div class="hud-label">Pactos</div>
        <ul class="factors">${treaties.map((t) => `<li><span>${TREATY_KINDS[t.kind].name}${t.gold ? ` · ${t.gold} oro/año (${t.a === countryId ? 'pagas tú' : 'te pagan'})` : ''}${t.spouses ? ` · ${esc(t.spouses[0])} y ${esc(t.spouses[1])}` : ''}${t.until ? ` · hasta ${t.until}` : ''}</span>${t.kind !== 'marriage' ? `<button data-break="${t.id}" title="${esc(BREAK_FX.does!.join('; '))}; se enfadan: ${esc(BREAK_FX.hates!.join(', '))}">Romper</button>` : ''}</li>`).join('') || '<li class="hint">Ninguno. Sin pactos, podéis atacaros.</li>'}</ul>
        ${other.ownerId ? `
        <div class="hud-label">Proponer</div>
        <div class="dp-propose">${(['alliance', 'defensive', 'nonaggression', 'peace', 'trade'] as TreatyKind[]).map((k) => `<button data-propose="${k}" class="dp-prop" title="${esc(TREATY_KINDS[k].desc)}"><b>${TREATY_KINDS[k].name}</b>${fxChips(treatyFx(k))}</button>`).join('')}</div>
        <div class="row"><input class="dp-gold" type="number" min="10" max="5000" value="50" aria-label="Oro al año"><button data-propose="tribute">Ofrecer tributo (pagas tú)</button></div>
        ${myHeirs.length && theirHeirs.length ? `<div class="row"><select class="dp-heir-me">${myHeirs.map((h, i) => `<option value="${i}">${esc(h.name)} (${h.age})</option>`).join('')}</select><select class="dp-heir-them">${theirHeirs.map((h, i) => `<option value="${i}">${esc(h.name)} (${h.age})</option>`).join('')}</select><button data-propose="marriage" class="dp-prop"><b>Boda real</b>${fxChips(treatyFx('marriage'))}</button></div>` : '<p class="hint">Para una boda real los dos reyes necesitan herederos.</p>'}
        <div class="hud-label">Cartas privadas</div>
        <div class="dp-chatlog"></div>
        <div class="row"><input class="dp-text" maxlength="500" placeholder="Escribe a ${esc(other.ruler ? other.ruler.name : 'su rey')}…"><button class="dp-send">Enviar</button></div>` : '<p class="hint">Este reino no tiene rey: no se puede negociar con él.</p>'}`;
      det.querySelectorAll<HTMLButtonElement>('[data-propose]').forEach((b) =>
        b.addEventListener('click', () => {
          const kind = b.dataset.propose as TreatyKind;
          const payload: Record<string, unknown> = { to: other.id, kind };
          if (kind === 'tribute') payload.gold = Math.round(Number(det.querySelector<HTMLInputElement>('.dp-gold')!.value));
          if (kind === 'marriage') {
            payload.heirFrom = Number(det.querySelector<HTMLSelectElement>('.dp-heir-me')!.value);
            payload.heirTo = Number(det.querySelector<HTMLSelectElement>('.dp-heir-them')!.value);
          }
          void act('diplo:propose', payload, 'Propuesta enviada.');
        }),
      );
      det.querySelectorAll<HTMLButtonElement>('[data-break]').forEach((b) => b.addEventListener('click', async () => {
        const ok = await confirmIrreversible({
          title: 'Romper el pacto',
          lines: ['El pacto se anula al momento.', 'Vuestra relación con ese reino cae mucho (−30) y tu reputación baja.', 'Tu pueblo y tu fe lo ven con malos ojos (contento −5 en todo el reino).', 'La Gaceta lo contará.'],
          ok: 'Sí, romperlo',
        });
        if (ok) act('diplo:break', { treatyId: Number(b.dataset.break) }, 'Pacto roto. Tu pueblo no lo ve con buenos ojos.');
      }));
      const send = async () => {
        const inp = det.querySelector<HTMLInputElement>('.dp-text')!;
        if (!inp.value.trim()) return;
        await act('chat:send', { to: other.id, text: inp.value });
        inp.value = '';
      };
      det.querySelector('.dp-send')?.addEventListener('click', send);
      det.querySelector<HTMLInputElement>('.dp-text')?.addEventListener('keydown', (e) => e.key === 'Enter' && send());
      renderChat();
    }
    box.querySelectorAll<HTMLButtonElement>('[data-answer]').forEach((b) => b.addEventListener('click', () => act('diplo:answer', { id: Number(b.dataset.answer), accept: b.dataset.accept === '1' })));
    box.querySelectorAll<HTMLButtonElement>('[data-release]').forEach((b) => b.addEventListener('click', () => act('king:release', { country: Number(b.dataset.release) })));
    box.querySelector('.festival')!.addEventListener('click', () => {
      const guests = [...box.querySelectorAll<HTMLInputElement>('.dp-guests input:checked')].map((i) => Number(i.value));
      void act('festival:hold', { guests }, '¡Festival celebrado! Saldrá en la Gaceta.').then(() => {
        if (box.querySelector('.dp-msg')?.textContent?.startsWith('¡Festival')) music.pushOverlay('fiesta', 90_000);
      });
    });
  };
  const unsub = world.on((e) => (e.type === 'diplomacy' || e.type === 'countries') && !box.contains(document.activeElement) && render());
  render();
}
