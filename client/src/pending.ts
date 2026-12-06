// Lo que el rey tiene pendiente: acción del año, sucesos, pactos, cartas sin
// leer y Gaceta nueva. Lo usan las burbujas de los botones y "Tu año".
import type { ChatMessage, TalkView, TurnAction } from '@risk/shared';
import type { WorldModel } from './world';
import { request, type GameSocket } from './net';
import { pendingDecisions } from './decisions';
import { pendingProposals } from './diplomacyPanel';
import { gazetteReadYear } from './gazette';

let sentYear = -1;
let checkedYear = -1;
let unreadLetters = 0;
let diploOpen = false;
let latestGazette = 0;
/** Cartas lacradas sin abrir y súbditos que esperan audiencia. */
let courtCount = 0;

const changed = () => window.dispatchEvent(new Event('rb-pending'));

export function mountPending(socket: GameSocket, world: WorldModel, myCountry: () => number | null) {
  const check = async () => {
    const y = world.turn.year;
    if (myCountry() === null || !world.meta.started || checkedYear === y) return;
    checkedYear = y;
    try {
      const list = await request<TurnAction[]>(socket, 'action:mine');
      if (list.some((a) => a.year === y)) sentYear = y;
    } catch {
      /* */
    }
    changed();
  };
  const gz = async () => {
    try {
      const ys = await request<number[]>(socket, 'gazette:years');
      latestGazette = ys[0] ?? 0;
      changed();
    } catch {
      /* */
    }
  };
  window.addEventListener('rb-action-sent', () => {
    sentYear = world.turn.year;
    changed();
  });
  socket.on('chat:message', (m: ChatMessage) => {
    const me = myCountry();
    if (me !== null && m.to === me && !diploOpen) {
      unreadLetters++;
      changed();
    }
  });
  world.on((e) => {
    if (e.type === 'turn' || e.type === 'snapshot' || e.type === 'meta') void check();
    if (e.type === 'resolved' || e.type === 'snapshot') void gz();
    if (e.type === 'events' || e.type === 'diplomacy' || e.type === 'turn' || e.type === 'countries') changed();
  });
  window.addEventListener('rb-gazette-read', changed);
  const court = async () => {
    if (myCountry() === null || !world.meta.started) return;
    try {
      const v = await request<TalkView>(socket, 'talk:view');
      courtCount = v.letters.filter((l) => !l.read).length + v.petitions.filter((p) => p.status === 'esperando').length + (v.pendingLife ?? 0);
      changed();
    } catch {
      /* */
    }
  };
  socket.on('talk:update', () => void court());
  window.addEventListener('rb-court-changed', () => void court());
  world.on((e) => {
    if (e.type === 'turn' || e.type === 'snapshot') void court();
  });
  void court();
  void check();
  void gz();
}

export function setDiplomacyOpen(open: boolean) {
  diploOpen = open;
  if (open && unreadLetters) {
    unreadLetters = 0;
    changed();
  }
}

export interface Pending {
  action: boolean;
  decisions: number;
  diplomacy: number;
  gazette: boolean;
  /** Cartas de la corte sin abrir y súbditos esperando. */
  court: number;
  ready: boolean;
  /** El siguiente paso del año: lo que conviene hacer ahora. */
  next: 'action' | 'decisions' | 'ready' | null;
}

export function pendingOf(world: WorldModel, mine: number | null): Pending {
  const started = world.meta.started && mine !== null;
  const action = started && sentYear !== world.turn.year;
  const decisions = started ? pendingDecisions(world, mine) : 0;
  const diplomacy = started ? pendingProposals(world, mine) + unreadLetters : 0;
  const ready = started && world.turn.ready.includes(mine!);
  const gazette = latestGazette > gazetteReadYear();
  const next = !started || ready ? null : action ? 'action' : decisions ? 'decisions' : 'ready';
  return { action, decisions, diplomacy, gazette, court: started ? courtCount : 0, ready, next };
}

export function actionSentThisYear(world: WorldModel): boolean {
  return sentYear === world.turn.year;
}
