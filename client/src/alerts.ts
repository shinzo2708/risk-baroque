// Tarjetas de aviso en la pantalla principal: lo que pide tu fe, el motivo que
// vence, la amenaza que se acerca, la llamada a las armas, invitaciones y
// propuestas. Se cierran (hasta el año que viene) y llevan a su pantalla.
import { OBJECTIVE_KINDS, type ObjectivesView, type PowersView, type Tournament } from '@risk/shared';
import { request, type GameSocket } from './net';
import type { WorldModel } from './world';
import { openThrone } from './throne';
import { openDiplomacy } from './diplomacyPanel';
import { goToPlace } from './placeSearch';
import { openTournaments } from './tournaments';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

interface Card {
  key: string;
  icon: string;
  text: string;
  tone: 'info' | 'warn' | 'danger';
  go: () => void;
}

const HIDDEN_KEY = 'rb-alerts-hidden';
function hidden(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}
function hide(key: string, year: number) {
  try {
    const h = hidden();
    h[key] = year;
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(h));
  } catch {
    /* */
  }
}

/** Distancia (en provincias) de lo más cercano de la amenaza a tu tierra (hasta 5). */
function threatDistance(world: WorldModel, mine: number, threat: number): { d: number; at: number } | null {
  const starts = world.armies.filter((a) => a.countryId === threat).map((a) => a.province);
  for (const p of world.provinces.values()) if (p.countryId === threat) starts.push(p.id);
  if (!starts.length) return null;
  const seen = new Map<number, number>(starts.map((s) => [s, 0]));
  const queue = [...starts];
  while (queue.length) {
    const cur = queue.shift()!;
    const d = seen.get(cur)!;
    if (world.provinces.get(cur)?.countryId === mine) return { d, at: cur };
    if (d >= 5) continue;
    for (const n of world.graph.adj.get(cur)?.keys() ?? []) if (!seen.has(n)) {
      seen.set(n, d + 1);
      queue.push(n);
    }
  }
  return null;
}

export function mountAlerts(socket: GameSocket, world: WorldModel, myCountry: () => number | null) {
  const box = document.createElement('div');
  box.className = 'alert-cards';
  document.body.append(box);
  let timer = 0;
  let expanded = false;

  const build = async () => {
    const me = myCountry();
    if (me === null || !world.meta.started) {
      box.innerHTML = '';
      return;
    }
    const y = world.turn.year;
    const cards: Card[] = [];
    let pw: PowersView | null = null;
    let ov: ObjectivesView | null = null;
    let tn: Tournament[] = [];
    try {
      [pw, ov, tn] = await Promise.all([request<PowersView>(socket, 'powers:get'), request<ObjectivesView>(socket, 'objectives:get'), request<Tournament[]>(socket, 'tournament:list').catch(() => [])]);
    } catch {
      /* sin datos: solo lo que se sabe del mundo */
    }
    const throne = (tab: string) => () => void openThrone(socket, world, me, false, tab);
    // Llamadas a las armas (lo más urgente).
    for (const c of pw?.calls.filter((x) => x.ally === me) ?? []) {
      cards.push({ key: `call-${c.id}`, icon: '⚔', tone: 'danger', text: `${world.countries.get(c.caller)?.name ?? 'Tu aliado'} te llama a las armas contra ${world.countries.get(c.enemy)?.name ?? 'su enemigo'}. Si no respondes este año, será traición.`, go: throne('alianzas') });
    }
    // La amenaza cerca.
    const t = pw?.threat;
    if (t?.active && t.arrived && !t.defeated && t.countryId !== null) {
      const near = threatDistance(world, me, t.countryId);
      if (near) cards.push({ key: `threat-${y}`, icon: '🔥', tone: near.d <= 1 ? 'danger' : 'warn', text: near.d === 0 ? `${t.name} ya está en tus tierras.` : `${t.name} está a ${near.d} ${near.d === 1 ? 'provincia' : 'provincias'} de tu frontera.`, go: () => goToPlace(near.at) });
    }
    // Lo que pide tu fe.
    for (const d of pw?.church?.demands ?? []) {
      cards.push({ key: `faith-${d.id}`, icon: '🕯', tone: 'warn', text: `Tu fe te pide ${d.gold} de oro ${d.kind === 'diezmo' ? 'de diezmo' : 'para la guerra santa'}. Si no respondes este año, perderás su favor.`, go: throne('iglesia') });
    }
    if (pw?.church?.excommunicated) cards.push({ key: `anatema-${y}`, icon: '🔥', tone: 'danger', text: 'Tu fe te ha declarado anatema: tus provincias sufren cada año. Haz penitencia para recuperar su favor.', go: throne('iglesia') });
    // Motivos que vencen pronto.
    for (const o of ov?.mine.filter((x) => !x.done && !x.failed) ?? []) {
      const left = o.deadline - y;
      if (left > 1) continue;
      cards.push({ key: `motive-${o.id}-${left}`, icon: '🎯', tone: left <= 0 ? 'danger' : 'warn', text: `Tu motivo «${OBJECTIVE_KINDS[o.kind].name}» ${left <= 0 ? 'vence este año' : 'vence el año que viene'}: ${o.goal}`, go: throne('motivos') });
    }
    // Invitaciones y propuestas.
    for (const c of pw?.coalitions.filter((x) => x.invited.includes(me)) ?? []) {
      cards.push({ key: `coal-${c.id}`, icon: '🤝', tone: 'info', text: `Te invitan a la coalición «${c.name}».`, go: throne('alianzas') });
    }
    for (const t of tn.filter((x) => x.status === 'convocado' && x.invited.includes(me))) {
      cards.push({ key: `tourney-${t.id}`, icon: '🏇', tone: 'info', text: `${world.countries.get(t.host)?.name ?? 'Un reino'} os invita a «${t.title}». Mandad a vuestro campeón antes de que acabe el año.`, go: () => openTournaments(socket, world, me) });
    }
    const props = world.diplomacy.proposals.filter((p) => p.to === me);
    if (props.length) cards.push({ key: `props-${props.map((p) => p.id).join('-')}`, icon: '✉', tone: 'info', text: props.length === 1 ? `${world.countries.get(props[0].from)?.name ?? 'Un reino'} te propone un pacto.` : `Tienes ${props.length} propuestas de pacto.`, go: () => openDiplomacy(socket, world, me) });

    const h = hidden();
    const show = cards.filter((c) => h[c.key] === undefined).slice(0, 4);
    // En el móvil, plegadas tras un botón para no tapar la barra de abajo.
    const small = window.innerWidth < 700;
    box.classList.toggle('compact', small);
    box.classList.toggle('open', small && expanded);
    const pill = small && show.length ? `<button class="ac-pill ${show.some((c) => c.tone === 'danger') ? 'danger' : ''}">🔔 ${show.length} ${show.length === 1 ? 'aviso' : 'avisos'} ${expanded ? '▲' : '▼'}</button>` : '';
    box.innerHTML = pill + show.map((c) => `<div class="alert-card ${c.tone}" data-key="${esc(c.key)}"><span class="ac-ico">${c.icon}</span><button class="ac-text">${esc(c.text)}</button><button class="ac-x" title="Ocultar hasta el año que viene" aria-label="Cerrar">✕</button></div>`).join('');
    box.querySelector('.ac-pill')?.addEventListener('click', () => {
      expanded = !expanded;
      void build();
    });
    box.querySelectorAll<HTMLElement>('.alert-card').forEach((el) => {
      const card = show.find((c) => c.key === el.dataset.key)!;
      el.querySelector('.ac-text')!.addEventListener('click', () => card.go());
      el.querySelector('.ac-x')!.addEventListener('click', () => {
        hide(card.key, y);
        el.remove();
      });
    });
  };
  const soon = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void build(), 600);
  };
  world.on((e) => {
    if (['snapshot', 'armies', 'diplomacy', 'turn', 'resolved', 'countries', 'events', 'marks'].includes(e.type)) soon();
  });
  window.setInterval(() => void build(), 60_000);
  soon();
}
