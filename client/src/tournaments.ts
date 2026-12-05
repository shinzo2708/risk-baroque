// Torneos de justas: convocar (desde ✉ Diplomacia), contestar a una invitación
// mandando campeón, ver los lances, la crónica y quién ganó. El Máster los ve
// todos desde la Mesa y puede mandar celebrar uno ya.
import { TOURNAMENT_COST, TOURNAMENT_MAX_GUESTS, TOURNAMENT_PURSE, TOURNAMENT_PRESTIGE, roundName, type ChampionChoice, type ChampionOption, type Tournament } from '@risk/shared';
import { esc, request, type GameSocket } from './net';
import type { WorldModel } from './world';
import { flagCanvas } from './flag';
import { portraitHtml, mountPortraits } from './portraits';
import { confirmIrreversible } from './confirm';

const STATUS: Record<Tournament['status'], string> = { convocado: 'convocado · se justa al pasar el año', celebrado: 'celebrado', cancelado: 'suspendido' };

export function openTournaments(socket: GameSocket, world: WorldModel, me: number | null, admin = false) {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = '<div class="modal-box summits tourneys" role="dialog" aria-label="Torneos"><p class="hint">Cargando…</p></div>';
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.tourneys')!;
  let list: Tournament[] = [];
  let options: ChampionOption[] = [];
  let sel: number | null = null;
  const cname = (id: number) => world.countries.get(id)?.name ?? '¿?';
  const onChange = () => void load();
  socket.on('tournament:changed', onChange);
  const close = () => {
    socket.off('tournament:changed', onChange);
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
      await load();
      say(ok);
    } catch (err) {
      say((err as Error).message, true);
    }
  };
  const choiceOf = (v: string): ChampionChoice => (v === 'king' ? { king: true } : v.startsWith('army:') ? { army: Number(v.slice(5)) } : { generated: true });
  const valueOf = (c: ChampionChoice) => ('king' in c ? 'king' : 'army' in c ? `army:${c.army}` : 'gen');
  const champSelect = (cls: string, host: boolean) =>
    `<select class="${cls}">${options.filter((o) => host || !('king' in o.choice)).map((o) => `<option value="${valueOf(o.choice)}" ${'generated' in o.choice ? 'selected' : ''}>${esc(o.label.replace(' (solo si sois el anfitrión)', ''))} · destreza ${o.skill}</option>`).join('')}</select>`;

  const load = async () => {
    try {
      [list, options] = await Promise.all([request<Tournament[]>(socket, 'tournament:list'), me !== null && !admin ? request<ChampionOption[]>(socket, 'tournament:options').catch(() => []) : Promise.resolve([])]);
    } catch (err) {
      box.innerHTML = `<p class="hint">${esc((err as Error).message)}</p>`;
      return;
    }
    if (sel === null && list.length) sel = (list.find((t) => me !== null && t.invited.includes(me)) ?? list[0]).id;
    render();
  };

  const render = () => {
    const t = list.find((x) => x.id === sel) ?? null;
    const others = [...world.countries.values()].filter((c) => c.id !== me && c.ruler).sort((a, b) => Number(!a.ownerId || !!a.npc) - Number(!b.ownerId || !!b.npc) || a.name.localeCompare(b.name));
    const myGold = me !== null ? world.countries.get(me)?.treasury ?? 0 : 0;
    box.innerHTML = `
      <div class="re-head"><div class="hud-title">🏇 TORNEOS${admin ? ' (MÁSTER)' : ''}</div><button class="close" aria-label="Cerrar">✕</button></div>
      <div class="sm-wrap">
        <div class="sm-side">
          ${list.map((x) => `<button class="sm-item ${x.id === sel ? 'on' : ''}" data-id="${x.id}"><b>${esc(x.title)}</b><small>${x.year} · ${esc(cname(x.host))}</small><small>${STATUS[x.status]}${x.winner !== null ? ` · ganó ${esc(cname(x.winner))}` : ''}${me !== null && x.invited.includes(me) ? ' · <b>os invitan</b>' : ''}</small></button>`).join('') || '<p class="hint">Todavía no se ha convocado ningún torneo.</p>'}
          ${!admin && me !== null ? `<details class="sm-new" ${list.length ? '' : 'open'}><summary>+ Convocar un torneo</summary>
            <p class="hint">Cuesta ${TOURNAMENT_COST} de oro (${TOURNAMENT_PURSE} son la bolsa del ganador). Tenéis ${myGold}. Se justa al pasar el año.</p>
            <input class="sm-title" maxlength="80" placeholder="Torneo de San Jorge">
            <div class="hud-label">Invitados (hasta ${TOURNAMENT_MAX_GUESTS})</div>
            <div class="sm-guests">${others.map((c) => `<label><input type="checkbox" value="${c.id}"> ${esc(c.name)}${!c.ownerId || c.npc ? ' <small>(sin jugador: contesta solo)</small>' : ''}</label>`).join('')}</div>
            <div class="hud-label">Vuestro campeón</div>
            ${champSelect('tn-champ', true)}
            <button class="tn-create">🏇 Convocar el torneo</button></details>` : ''}
        </div>
        <div class="sm-main">${t ? detail(t) : `<p class="hint">Un rey convoca el torneo y paga las lizas; los invitados mandan a su campeón (un general o un caballero de la corte) y el anfitrión puede justar en persona. Al pasar el año se justa por rondas: cuenta la destreza y la suerte. El ganador se lleva ${TOURNAMENT_PURSE} de oro y +${TOURNAMENT_PRESTIGE} de prestigio; todos ganan relación. Ojo: en la liza hay heridos y, alguna vez, muertos.</p>`}</div>
      </div>
      <p class="sm-msg hint"></p>`;
    box.querySelector('.close')!.addEventListener('click', close);
    box.querySelectorAll<HTMLElement>('.sm-item').forEach((b) => b.addEventListener('click', () => {
      sel = Number(b.dataset.id);
      render();
    }));
    box.querySelector('.tn-create')?.addEventListener('click', () => {
      const invite = [...box.querySelectorAll<HTMLInputElement>('.sm-guests input:checked')].map((i) => Number(i.value));
      const champion = choiceOf(box.querySelector<HTMLSelectElement>('.tn-champ')!.value);
      void confirmIrreversible({ title: 'Convocar el torneo', lines: [`Pagáis ${TOURNAMENT_COST} de oro ahora (si lo suspendéis recuperáis ${TOURNAMENT_PURSE}).`, 'king' in champion ? 'El rey justará en persona: puede salir herido.' : 'Vuestro campeón puede salir herido o morir en la liza.'], ok: 'Convocar' }).then((ok) => {
        if (ok) void act('tournament:create', { title: box.querySelector<HTMLInputElement>('.sm-title')!.value, invite, champion }, 'Torneo convocado: los invitados reciben el aviso (también por Discord).').then(() => {
          sel = list[0]?.id ?? sel;
          render();
        });
      });
    });
    if (t) wire(t);
  };

  const champLine = (t: Tournament, country: number) => {
    const c = t.champions.find((x) => x.country === country);
    if (!c) return '';
    const hurt = t.jousts.find((j) => j.hurt?.country === country)?.hurt;
    return `<div class="tn-champ-row ${t.winner === country ? 'win' : ''}"><span data-flag="${country}"></span>${c.kind === 'rey' ? portraitHtml(world, country, 'ruler') : ''}<div><b>${esc(c.name)}</b> <small>${esc(c.trait)} · ${esc(cname(country))}${c.kind === 'rey' ? ' · el rey en persona' : ''}</small>
      <div class="tn-skill" title="Destreza ${c.skill} de 10"><i style="width:${c.skill * 10}%"></i></div></div>${t.winner === country ? '<span class="tn-crown">🏆</span>' : ''}${hurt ? `<span class="tn-hurt">${hurt.dead ? '✝ muerto' : '🩹 herido'}</span>` : ''}</div>`;
  };

  const detail = (t: Tournament) => {
    const invited = me !== null && t.invited.includes(me) && t.status === 'convocado';
    const rounds = Math.max(1, ...t.jousts.map((j) => j.round));
    const name = (id: number) => t.champions.find((c) => c.country === id)?.name ?? cname(id);
    return `<div class="sm-head"><b>${esc(t.title)}</b> <small>${t.year} · ${STATUS[t.status]} · convoca ${esc(cname(t.host))}</small></div>
      ${invited ? `<div class="tn-answer"><div class="hud-label">Os invitan: mandad a vuestro campeón</div>${champSelect('tn-my', false)}<div class="le-actions"><button class="tn-yes">🏇 Acudir con este campeón</button><button class="tn-no danger">Rechazar</button></div></div>` : ''}
      <div class="hud-label">Campeones</div>
      <div class="tn-champs">${[t.host, ...t.accepted].map((c) => champLine(t, c)).join('')}</div>
      ${t.invited.length ? `<p class="hint">Sin contestar: ${t.invited.map(cname).map(esc).join(', ')}</p>` : ''}
      ${t.declined.length ? `<p class="hint">No acuden: ${t.declined.map(cname).map(esc).join(', ')}</p>` : ''}
      ${t.jousts.length ? `<div class="hud-label">Lances</div>${Array.from({ length: rounds }, (_, k) => k + 1).map((r) => `<div class="tn-round"><b>${roundName(r, rounds)}</b>${t.jousts.filter((j) => j.round === r).map((j) => `<p><span class="tn-vs">${esc(name(j.a))} ⚔ ${esc(name(j.b))}</span> ${esc(j.text)}</p>`).join('')}</div>`).join('')}` : ''}
      ${t.chronicle ? `<div class="hud-label">Crónica de la Gaceta${t.chronicleBy === 'ia' ? '' : ' (plantilla; la IA la reescribe si está encendida)'}</div><blockquote class="sm-treaty">${esc(t.chronicle)}</blockquote>` : ''}
      <div class="le-actions">
        ${me === t.host && t.status === 'convocado' && !admin ? `<button class="tn-cancel danger">Suspender el torneo (recuperáis ${TOURNAMENT_PURSE})</button>` : ''}
        ${admin && t.status === 'convocado' ? '<button class="tn-run">⚔ Celebrar ya (sale en la Gaceta del año)</button>' : ''}
      </div>`;
  };

  const wire = (t: Tournament) => {
    box.querySelectorAll<HTMLElement>('[data-flag]').forEach((el) => {
      const c = world.countries.get(Number(el.dataset.flag));
      if (c) el.append(flagCanvas(c.flag, 1, 'sm-flag'));
    });
    mountPortraits(box, world);
    box.querySelector('.tn-yes')?.addEventListener('click', () => void act('tournament:answer', { id: t.id, accept: true, champion: choiceOf(box.querySelector<HTMLSelectElement>('.tn-my')!.value) }, 'Vuestro campeón ya va de camino a las lizas.'));
    box.querySelector('.tn-no')?.addEventListener('click', () => void act('tournament:answer', { id: t.id, accept: false }, 'Invitación rechazada.'));
    box.querySelector('.tn-cancel')?.addEventListener('click', () => void confirmIrreversible({ title: 'Suspender el torneo', lines: [`Recuperáis ${TOURNAMENT_PURSE} de oro; los ${TOURNAMENT_COST - TOURNAMENT_PURSE} de las lizas ya están gastados.`, 'Los invitados se quedan sin justa.'], ok: 'Suspender' }).then((ok) => {
      if (ok) void act('tournament:cancel', { id: t.id }, 'Torneo suspendido.');
    }));
    box.querySelector('.tn-run')?.addEventListener('click', () => void act('master:tournamentRun', { id: t.id }, 'Torneo celebrado: ya está en la Gaceta del año.'));
  };

  void load();
}
