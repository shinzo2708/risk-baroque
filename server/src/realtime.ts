import type { Server as HttpServer } from 'node:http';
import * as summits from './summits.js';
import * as tourneys from './tournaments.js';
import * as epochs from './epochs.js';
import { Server, type Socket } from 'socket.io';
import { GAME_VERSION, type Ack, type ClientToServerEvents, type PublicUser, type ServerToClientEvents } from '@risk/shared';
import { getUser, listUsers } from './db.js';
import { readCookies, SESSION_COOKIE, verifySessionValue } from './session.js';
import { toPublicUser } from './users.js';
import * as world from './world.js';
import * as turns from './turns.js';
import * as events from './events.js';
import * as diplo from './diplomacy.js';
import * as naval from './naval.js';
import * as court from './court.js';
import * as lore from './lore.js';
import { aiStatus, ensureOllama, ollamaAlive, stopOllama } from './ollamaProvider.js';
import * as vis from './visibility.js';
import * as roads from './roads.js';
import * as marks from './marks.js';
import * as gm from './gm.js';
import * as notify from './discord.js';
import * as items from './items.js';
import * as divine from './divine.js';
import * as journeys from './journeys.js';
import * as talk from './talk.js';
import * as life from './courtLife.js';
import * as powers from './powers.js';
import * as motives from './objectives.js';
import { counselFor } from './counsel.js';
import * as activity from './activity.js';
import { councilTick } from './regency.js';
import { masterInbox } from './masterInbox.js';

interface SocketData {
  user: PublicUser;
}

type IO = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type ClientSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

/** Usuarios conectados: Discord ID -> nº de pestañas abiertas + datos. */
const online = new Map<string, { user: PublicUser; sockets: number }>();

export function onlineUsers(): PublicUser[] {
  return [...online.values()].map((o) => o.user);
}

/** Qué hay que retransmitir a todos tras una acción del editor. */
type Broadcast = 'snapshot' | 'provinces' | 'countries' | 'both' | 'meta' | 'all' | 'none' | 'events' | 'diplomacy' | 'armies';

export function createRealtime(httpServer: HttpServer) {
  const io: IO = new Server(httpServer, { maxHttpBufferSize: 2e6 });
  // La corte avisa cuando alguien responde: al rey de ese reino y a los admins.
  talk.onTalkUpdate(
    (country, key) => {
      const owner = world.worldState().countries.get(country)?.ownerId;
      for (const sk of io.sockets.sockets.values()) if (owner && sk.data.user?.id === owner) sk.emit('talk:update', { key });
    },
    (country, key) => {
      for (const sk of io.sockets.sockets.values()) if (sk.data.user?.role === 'admin') sk.emit('talk:mupdate', { country, key });
    },
  );

  // Solo usuarios con sesión válida pueden abrir un socket.
  io.use((socket, next) => {
    const uid = verifySessionValue(readCookies(socket.handshake.headers.cookie)[SESSION_COOKIE]);
    const row = uid ? getUser(uid) : undefined;
    if (!row) return next(new Error('unauthorized'));
    socket.data.user = toPublicUser(row);
    next();
  });

  const broadcastLobby = () => io.emit('lobby:users', onlineUsers());

  /** Resuelve el año y se lo cuenta a todos (mundo, ejércitos, estado del turno y resumen para animar). */
  function advanceYear() {
    const summary = turns.resolveYear();
    io.emit('world:provinces', world.provinceList());
    io.emit('world:countries', world.countryList());
    emitArmies();
    for (const sk of io.sockets.sockets.values()) sk.emit('world:marks', marks.marksFor(sk.data.user));
    io.emit('turn:state', world.worldState().data.turn!);
    io.emit('world:events', events.currentEvents());
    io.emit('world:diplomacy', diplo.diplomacyState());
    io.emit('world:naval', naval.navalState());
    io.emit('turn:resolved', summary);
    notify.yearResolved(summary);
    void tourneys.enrichChronicles().then(() => io.emit('tournament:changed'));
    void epochs.enrichAndAnnounce().then(() => io.emit('epoch:changed'));
    console.log(`[turnos] Año ${summary.year} resuelto: ${summary.battles.length} batallas, ${summary.conquests.length} cambios de dueño.`);
  }

  // Motivos secretos: cada rey con partida en marcha tiene los suyos (solo se rellenan los que falten).
  if (world.worldState().meta.started) motives.assignMotives();
  // Tropas de la historia de los reinos que no tenían capital al empezar.
  lore.markLoreArmiesOnce();
  for (const c of world.worldState().countries.values()) lore.ensureLoreArmies(c);
  // Registro de actividad: si está vacío, se rehace de las copias, la historia y la Gaceta.
  try {
    activity.backfillActivity();
    activity.importLetters();
  } catch (err) {
    console.warn('[registro] No se pudo reconstruir:', (err as Error).message);
  }

  // Plazo de cada año: si se acaba, el año se resuelve solo.
  setInterval(() => {
    const st = world.worldState();
    const t = st.data.turn!;
    // A menos de 3 horas del cierre, el consejo escribe por los reyes que no han escrito acción.
    try {
      councilTick();
    } catch (err) {
      console.warn('[consejo]', (err as Error).message);
    }
    if (st.meta.started && t.deadline && Date.now() >= t.deadline) {
      try {
        advanceYear();
      } catch (err) {
        console.error('[turnos] Error al resolver el año por plazo:', err);
        t.deadline = Date.now() + 60_000;
      }
    }
  }, 10_000);

  /** Cada jugador recibe los ejércitos tal como los ve su reino. */
  const snapshotFor = (u: PublicUser) => {
    const fog = vis.visibleProvinces(u);
    return { ...world.snapshot(), armies: vis.armiesFor(u), tradeRoutes: roads.tradeRoutes(), marks: marks.marksFor(u), ...(fog ? { visible: [...fog] } : {}) };
  };
  const emitArmies = () => {
    for (const sk of io.sockets.sockets.values()) {
      sk.emit('world:armies', vis.armiesFor(sk.data.user));
      const fog = vis.visibleProvinces(sk.data.user);
      sk.emit('world:visible', { visible: fog ? [...fog] : null, weather: (world.worldState().data as { weather?: import('@risk/shared').WeatherState }).weather ?? null });
    }
  };
  notify.setOnChange((what) => {
    if (what === 'events') io.emit('world:events', events.currentEvents());
    if (what === 'turn') io.emit('turn:state', world.worldState().data.turn!);
  });
  const broadcast = (what: Broadcast) => {
    if (what === 'snapshot') for (const sk of io.sockets.sockets.values()) sk.emit('world:snapshot', snapshotFor(sk.data.user));
    if (what === 'armies') emitArmies();
    if (what === 'provinces' || what === 'both') io.emit('world:provinces', world.provinceList());
    if (what === 'countries' || what === 'both') io.emit('world:countries', world.countryList());
    if (what === 'all') {
      io.emit('world:provinces', world.provinceList());
      io.emit('world:countries', world.countryList());
      io.emit('world:events', events.currentEvents());
    }
    if (what === 'events') io.emit('world:events', events.currentEvents());
    if (what === 'diplomacy' || what === 'all') io.emit('world:diplomacy', diplo.diplomacyState());
    if (what === 'all' || what === 'snapshot') io.emit('world:naval', naval.navalState());
    if (what === 'meta' || what === 'all') io.emit('world:meta', world.getMeta());
  };

  /**
   * Registra una acción solo para el admin: valida el rol, ejecuta, contesta al
   * cliente y retransmite el cambio a todos (edición en vivo).
   */
  function adminAction<A extends unknown[], R>(
    socket: ClientSocket,
    event: keyof ClientToServerEvents,
    run: (...args: A) => R,
    after: Broadcast | null,
  ) {
    socket.on(event, ((...raw: unknown[]) => {
      const ack = raw.pop();
      const reply: Ack<R> = typeof ack === 'function' ? (ack as Ack<R>) : () => {};
      if (socket.data.user.role !== 'admin') return reply({ ok: false, error: 'Solo el admin puede editar el mundo.' });
      try {
        const result = run(...(raw as A));
        reply({ ok: true, data: result });
        if (after) broadcast(after);
      } catch (err) {
        if (err instanceof world.WorldError) reply({ ok: false, error: err.message });
        else {
          console.error(`[world] Error en ${String(event)}:`, err);
          reply({ ok: false, error: 'Error interno del servidor.' });
        }
      }
    }) as never);
  }

  io.on('connection', (socket) => {
    const user = socket.data.user;
    const entry = online.get(user.id);
    online.set(user.id, { user, sockets: (entry?.sockets ?? 0) + 1 });
    console.log(`[io] conectado ${user.username} (${user.role})`);

    socket.emit('server:hello', { version: GAME_VERSION, you: user });
    broadcastLobby();

    socket.on('lobby:ping', (ack) => {
      if (typeof ack === 'function') ack(Date.now());
    });

    // Todos pueden ver el mundo (los líderes en solo lectura).
    socket.on('world:get', (ack) => {
      if (typeof ack === 'function') ack({ ok: true, data: snapshotFor(user) });
    });

    // Pintado: se retransmite solo lo pintado, no el mundo entero.
    socket.on('world:paint', (ops, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      if (user.role !== 'admin') return reply({ ok: false, error: 'Solo el admin puede editar el mundo.' });
      try {
        const applied = world.paint(ops);
        reply({ ok: true });
        for (const op of applied) socket.broadcast.emit('world:paint', op);
      } catch (err) {
        reply({ ok: false, error: err instanceof world.WorldError ? err.message : 'Error interno del servidor.' });
      }
    });

    adminAction(socket, 'world:generateTerrain', (o: { seed: number; count: number; countries: number }) => { world.regenerateTerrain(o?.seed, o?.count, o?.countries); roads.ensureRoads(); }, 'snapshot');
    adminAction(socket, 'world:generateProvinces', (o: { count: number; seed: number }) => { const r = world.regenerateProvinces(o?.count, o?.seed); roads.ensureRoads(); return r; }, 'snapshot');
    adminAction(socket, 'province:create', () => world.createProvince(), 'provinces');
    adminAction(socket, 'province:update', (p: Parameters<typeof world.updateProvince>[0]) => world.updateProvince(p), 'both');
    adminAction(socket, 'province:assign', (p: { ids: unknown; countryId: unknown }) => world.assignProvinces(p?.ids, p?.countryId), 'both');
    adminAction(socket, 'province:merge', (p: { keep: unknown; remove: unknown }) => world.mergeProvinces(p?.keep, p?.remove), 'snapshot');
    adminAction(socket, 'province:split', (p: { id: unknown }) => world.splitProvince(p?.id), 'snapshot');
    adminAction(socket, 'province:delete', (p: { id: unknown }) => world.deleteProvince(p?.id), 'snapshot');
    adminAction(socket, 'country:create', () => world.createCountry(), 'countries');
    // El rey también puede cambiar su país (bandera, capital, cultura…): la comprobación está en world.updateCountry.
    socket.on('country:update', (c, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        const oldName = typeof c?.id === 'number' ? world.worldState().countries.get(c.id)?.name : undefined;
        world.updateCountry(c, { id: user.id, admin: user.role === 'admin' });
        {
          const cc = typeof c?.id === 'number' ? world.worldState().countries.get(c.id) : undefined;
          if (cc && lore.ensureLoreArmies(cc)) emitArmies();
        }
        if (user.role !== 'admin' || world.worldState().countries.get(c?.id as number)?.ownerId === user.id) safeLog('country:update', c, null);
        const newName = typeof c?.id === 'number' ? world.worldState().countries.get(c.id)?.name : undefined;
        if (oldName && newName) lore.renameInLore(oldName, newName);
        reply({ ok: true });
        // Los cambios del rey pueden cobrar oro y bajar el contento de sus provincias.
        broadcast('both');
      } catch (err) {
        reply({ ok: false, error: err instanceof world.WorldError ? err.message : 'Error interno del servidor.' });
        if (!(err instanceof world.WorldError)) console.error('[world] Error en country:update:', err);
      }
    });
    adminAction(
      socket,
      'world:setMeta',
      (m: { started?: boolean }) => {
        const wasStarted = world.getMeta().started;
        const r = world.setMeta(m);
        if (!wasStarted && world.getMeta().started) turns.resetTurns();
        return r;
      },
      'all',
    );

    // --- Turnos ---
    playerAction('turn:setOrders', (o: unknown) => turns.setOrders(user.id, o), 'none');
    socket.on('turn:getOrders', (ack) => typeof ack === 'function' && ack({ ok: true, data: turns.getOrders(user.id) }));
    playerAction('turn:ready', (p: { ready?: unknown }) => {
      turns.setReady(user.id, p?.ready === true);
      io.emit('turn:state', world.worldState().data.turn!);
      if (turns.allReady()) advanceYear();
    }, 'none');
    adminAction(socket, 'turn:advance', () => advanceYear(), null);
    adminAction(socket, 'turn:setDeadline', (p: { minutes: unknown }) => {
      turns.setDeadline(p?.minutes);
      io.emit('turn:state', world.worldState().data.turn!);
    }, null);
    socket.on('gazette:get', (p, ack) => typeof ack === 'function' && ack({ ok: true, data: turns.getGazette(typeof p?.year === 'number' ? p.year : undefined) }));
    playerAction('events:choose', (p: { uid: unknown; option: unknown }) => events.chooseOption(user.id, p?.uid, p?.option), 'events');
    const countryName = (id: number) => world.countryList().find((c) => c.id === id)?.name ?? '';
    playerAction('diplo:propose', (p: Parameters<typeof diplo.propose>[1]) => {
      diplo.propose(user.id, p);
      const mine = world.countryList().find((c) => c.ownerId === user.id);
      if (mine && typeof p?.to === 'number' && typeof p?.kind === 'string') notify.proposalReceived(mine.id, p.to, p.kind as import('@risk/shared').TreatyKind);
    }, 'diplomacy');
    playerAction('diplo:answer', (p: { id: unknown; accept: unknown }) => {
      const line = diplo.answer(user.id, p?.id, p?.accept === true);
      if (line) diplo.addNews('Se firma un pacto', line, []);
      broadcast('both');
    }, 'diplomacy');
    playerAction('diplo:break', (p: { treatyId: unknown }) => {
      diplo.addNews('Escándalo en las cortes', diplo.breakTreaty(user.id, p?.treatyId), []);
      broadcast('provinces');
    }, 'diplomacy');
    playerAction('festival:hold', (p: { guests: unknown }) => diplo.addNews('Fiestas reales', diplo.holdFestival(user.id, p?.guests), []), 'all');
    playerAction('king:travel', (p: { to: unknown }) => diplo.travel(user.id, p?.to), 'countries');
    playerAction('king:release', (p: { country: unknown }) => diplo.addNews('Un rey recupera la libertad', diplo.release(user.id, p?.country), []), 'countries');
    // Poderes: las fes, coaliciones y llamadas a las armas.
    const answerWith = <T>(ack: unknown, fn: () => T) => {
      if (typeof ack !== 'function') return;
      try { ack({ ok: true, data: fn() }); } catch (err) { ack({ ok: false, error: err instanceof world.WorldError ? err.message : 'Error interno del servidor.' }); if (!(err instanceof world.WorldError)) console.error('[poderes]', err); }
    };
    socket.on('powers:get', (ack) => answerWith(ack, () => powers.powersView(user)));
    socket.on('objectives:get', (ack) => answerWith(ack, () => motives.objectivesView(user)));
    socket.on('counsel:get', async (p, ack) => {
      if (typeof ack !== 'function') return;
      const mine = world.countryList().find((c) => c.ownerId === user.id);
      if (!mine) return ack({ ok: false, error: 'No tienes reino.' });
      try { ack({ ok: true, data: await counselFor(mine, user.role === 'admin' && p?.refresh === true) }); } catch (err) { console.error('[consejo]', err); ack({ ok: false, error: 'El consejo no responde.' }); }
    });
    playerAction('church:answer', (p: { id: unknown; pay: unknown }) => powers.answerDemand(user.id, p?.id, p?.pay === true), 'countries');
    playerAction('church:denounce', (p: { target: unknown }) => powers.denounce(user.id, p?.target), 'countries');
    playerAction('church:mediate', (p: { target: unknown }) => {
      const target = powers.requestMediation(user.id, p?.target);
      diplo.propose(user.id, { to: target, kind: 'peace', mediated: true });
    }, 'diplomacy');
    playerAction('coalition:create', (p: { name: unknown; against: unknown }) => void powers.createCoalition(user.id, p?.name, p?.against), 'diplomacy');
    playerAction('coalition:invite', (p: { id: unknown; country: unknown }) => powers.inviteCoalition(user.id, p?.id, p?.country), 'diplomacy');
    playerAction('coalition:answer', (p: { id: unknown; accept: unknown }) => powers.answerCoalition(user.id, p?.id, p?.accept === true), 'diplomacy');
    playerAction('coalition:leave', (p: { id: unknown }) => powers.leaveCoalition(user.id, p?.id), 'diplomacy');
    // Cumbres: lista, crear, contestar, hablar, redactar, firmar y salir (avisos en vivo a sus miembros).
    const toSummit = (s: import('@risk/shared').Summit, ev: 'summit:changed') => {
      const owners = new Set(summits.summitOwners(s));
      for (const sk of io.sockets.sockets.values()) if (owners.has(sk.data.user?.id) || sk.data.user?.role === 'admin') sk.emit(ev);
    };
    socket.on('summit:list', (ack) => answerWith(ack, () => summits.summitsFor(user)));
    socket.on('summit:history', (p, ack) => answerWith(ack, () => summits.summitHistory(user, p?.id)));
    socket.on('summit:create', (p, ack) => answerWith(ack, () => {
      const s = summits.createSummit(user.id, p?.title, p?.invite, p?.secret);
      for (const id of s.invited) notify.summitInvite(s.host, id, s.title);
      toSummit(s, 'summit:changed');
      return s;
    }));
    socket.on('summit:answer', (p, ack) => answerWith(ack, () => {
      summits.answerSummit(user.id, p?.id, p?.accept === true);
      for (const s of summits.summitsFor(user).filter((x) => x.id === p?.id)) toSummit(s, 'summit:changed');
    }));
    socket.on('summit:send', (p, ack) => answerWith(ack, () => {
      const { msg, s } = summits.sendToSummit(user.id, p?.id, p?.text);
      const owners = new Set(summits.summitOwners(s));
      for (const sk of io.sockets.sockets.values()) if (owners.has(sk.data.user?.id) || sk.data.user?.role === 'admin') sk.emit('summit:message', msg);
    }));
    socket.on('summit:draft', (p, ack) => answerWith(ack, () => toSummit(summits.draftTreaty(user.id, p?.id, p?.text), 'summit:changed')));
    socket.on('summit:sign', (p, ack) => answerWith(ack, () => toSummit(summits.signTreaty(user.id, p?.id), 'summit:changed')));
    socket.on('summit:leave', (p, ack) => answerWith(ack, () => {
      summits.leaveSummit(user.id, p?.id);
      io.emit('summit:changed');
    }));
    // Torneos: convocar, contestar con un campeón y suspender (la escena del mapa cambia para todos).
    const tourneyChanged = () => {
      for (const sk of io.sockets.sockets.values()) sk.emit('world:marks', marks.marksFor(sk.data.user));
      io.emit('tournament:changed');
      io.emit('world:countries', world.countryList());
    };
    socket.on('tournament:list', (ack) => answerWith(ack, () => tourneys.tournamentsFor(user)));
    socket.on('epoch:list', (ack) => answerWith(ack, () => epochs.epochList()));
    socket.on('tournament:options', (ack) => answerWith(ack, () => tourneys.championOptions(user.id)));
    socket.on('tournament:create', (p, ack) => answerWith(ack, () => {
      const t = tourneys.createTournament(user.id, p?.title, p?.invite, p?.champion);
      for (const id of t.invited) notify.tournamentInvite(t.host, id, t.title);
      tourneyChanged();
      return t;
    }));
    socket.on('tournament:answer', (p, ack) => answerWith(ack, () => {
      tourneys.answerTournament(user.id, p?.id, p?.accept === true, p?.champion);
      tourneyChanged();
    }));
    socket.on('tournament:cancel', (p, ack) => answerWith(ack, () => {
      tourneys.cancelTournament(user.id, p?.id);
      tourneyChanged();
    }));
    playerAction('call:answer', (p: { id: unknown; accept: unknown }) => powers.answerCall(user.id, p?.id, p?.accept === true), 'diplomacy');
    socket.on('chat:history', (p, ack) => {
      if (typeof ack !== 'function') return;
      try { ack({ ok: true, data: diplo.chatHistory(user.id, p?.with) }); } catch (err) { ack({ ok: false, error: (err as Error).message }); }
    });
    socket.on('chat:send', (p, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        const m = diplo.sendChat(user.id, p?.to, p?.text);
        safeLog('chat:send', p, null);
        // Solo les llega a los dos reyes.
        const owners = new Set([world.countryList().find((c) => c.id === m.from)?.ownerId, world.countryList().find((c) => c.id === m.to)?.ownerId]);
        for (const s of io.sockets.sockets.values()) if (owners.has(s.data.user?.id)) s.emit('chat:message', m);
        notify.chatReceived(m);
        reply({ ok: true });
      } catch (err) {
        reply({ ok: false, error: err instanceof world.WorldError ? err.message : 'Error interno del servidor.' });
      }
    });
    void countryName;
    playerAction('court:dismiss', (p: { id: unknown }) => diplo.addNews('Cambios en la corte', court.dismiss(user.id, p?.id), []), 'countries');
    adminAction(socket, 'raffle:set', (p: { userId: unknown; joined: unknown }) => world.raffleSet(p?.userId, p?.joined), 'meta');
    socket.on('square:history', (ack) => typeof ack === 'function' && ack({ ok: true, data: court.squareHistory() }));
    socket.on('square:post', (p, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        io.emit('square:message', court.postSquare(user.id, p?.kind, p?.text));
        safeLog('square:post', p, null);
        reply({ ok: true });
      } catch (err) {
        reply({ ok: false, error: err instanceof world.WorldError ? err.message : 'Error interno del servidor.' });
      }
    });
    // Leyes e imprenta ya no las toca el rey: las pide en su acción del turno y las resuelve el Máster.
    playerAction('province:buildRoad', (p: { from: unknown; to: unknown }) => roads.buildRoad(user.id, p?.from, p?.to), 'snapshot');
    // Ojo del Máster.
    adminAction(socket, 'gm:overview', () => gm.gmOverview(), null);
    adminAction(socket, 'gm:moveArmy', (p: { id: unknown; province: unknown }) => gm.gmMoveArmy(p?.id, p?.province), 'armies');
    adminAction(socket, 'gm:createArmy', (p: { country: unknown; province: unknown; men: unknown }) => gm.gmCreateArmy(p?.country, p?.province, p?.men), 'armies');
    adminAction(socket, 'gm:deleteArmy', (p: { id: unknown }) => gm.gmDeleteArmy(p?.id), 'armies');
    adminAction(socket, 'gm:setOwner', (p: { province: unknown; country: unknown }) => gm.gmSetOwner(p?.province, p?.country), 'both');
    adminAction(socket, 'gm:gold', (p: { country: unknown; delta: unknown }) => gm.gmGold(p?.country, p?.delta), 'countries');
    adminAction(socket, 'gm:event', (p: { province: unknown; def: unknown }) => gm.gmEvent(p?.province, p?.def), 'events');
    query('history:years', () => gm.historyYears());
    query('history:owners', (p: { year?: unknown }) => gm.historyOwners(p?.year));
    query('notify:get', () => ({
      enabled: notify.isEnabled(user.id),
      botReady: notify.botReady(),
      types: notify.notifyPrefs(user.id),
      labels: { ...notify.NOTIFY_TYPES },
      ...(user.role === 'admin' ? { channel: notify.publicChannel() } : {}),
    }));
    query('notify:set', (p: { enabled?: unknown; type?: unknown }) => {
      if (p?.type) notify.setTypeEnabled(user.id, p.type, p.enabled === true);
      else notify.setEnabled(user.id, p?.enabled === true);
    });
    adminAction(socket, 'notify:channel', (p: { channel: unknown }) => notify.setPublicChannel(p?.channel), null);
    adminAction(socket, 'notify:test', () => notify.sendTest(user.id), null);
    // Lo divino y el rol del rey.
    const myC = () => world.worldState().countries.get(world.countryList().find((c) => c.ownerId === user.id)?.id ?? -1);
    query('divine:get', () => {
      const v = divine.divineView(user.id);
      const c = myC()!;
      return { ...v, used: journeys.usedActions(c), journey: c.ruler?.journey ?? null, journeyUsed: journeys.journeyUsed(c), suitors: journeys.suitors(user.id) };
    });
    playerAction('divine:patron', (p: { god: unknown }) => divine.setPatron(user.id, p?.god), 'none');
    query('divine:worship', (p: { god?: unknown; kind?: unknown; gold?: unknown }) => {
      const r = divine.worship(user.id, p?.god, p?.kind, p?.gold);
      broadcast('countries');
      return r;
    });
    playerAction('divine:seen', (p: { id: unknown }) => divine.seenVision(user.id, p?.id), 'none');
    query('divine:persecute', (p: { heresy?: unknown; province?: unknown }) => {
      const r = divine.persecute(user.id, p?.heresy, p?.province);
      broadcast('both');
      return r;
    });
    query('divine:holyWar', (p: { site?: unknown }) => {
      const r = divine.declareHolyWar(user.id, p?.site);
      broadcast('diplomacy');
      return r;
    });
    query('divine:hireOrder', (p: { id?: unknown }) => {
      const r = divine.hireOrder(user.id, p?.id);
      broadcast('countries');
      emitArmies();
      return r;
    });
    query('journey:start', (p: { kind?: unknown; target?: unknown }) => {
      const r = journeys.startJourney(user.id, p?.kind, p?.target);
      broadcast('countries');
      return r;
    });
    query('journey:choose', (p: { option?: unknown }) => {
      const r = journeys.chooseJourney(user.id, p?.option);
      broadcast('countries');
      return r;
    });
    query('court:act', (p: Parameters<typeof journeys.courtAction>[1]) => {
      const r = journeys.courtAction(user.id, p ?? {});
      broadcast('both');
      return r;
    });
    const sendVision = (a: import('@risk/shared').DivineAct | null) => {
      if (!a || a.country === null) return;
      const owner = world.worldState().countries.get(a.country)?.ownerId;
      for (const sk of io.sockets.sockets.values()) if (sk.data.user?.id === owner) sk.emit('divine:vision', a);
    };
    adminAction(socket, 'divine:master', () => divine.divineMaster(), null);
    // Hablar con la corte.
    socket.on('talk:view', async (ack) => {
      if (typeof ack !== 'function') return;
      try { ack({ ok: true, data: await talk.talkViewAsync(user.id) }); } catch (err) { ack({ ok: false, error: err instanceof world.WorldError ? err.message : 'La corte no responde.' }); if (!(err instanceof world.WorldError)) console.error('[corte]', err); }
    });
    query('talk:thread', (p: { key?: unknown }) => talk.talkThread(user.id, p?.key));
    query('talk:say', (p: { key?: unknown; text?: unknown }) => talk.talkSay(user.id, p?.key, p?.text));
    query('talk:petition', (p: { id?: unknown; grant?: unknown }) => talk.judgePetition(user.id, p?.id, p?.grant));
    query('talk:read', (p: { id?: unknown }) => talk.readLetter(user.id, p?.id));
    // La vida de la corte: planes con botón, dilemas, cargos y herederos.
    const lifeChanged = () => {
      io.emit('world:provinces', world.provinceList());
      io.emit('world:countries', world.countryList());
      io.emit('world:diplomacy', diplo.diplomacyState());
      for (const sk of io.sockets.sockets.values()) sk.emit('world:marks', marks.marksFor(sk.data.user));
    };
    query('life:view', () => life.lifeView(user.id));
    const lifeAct = (event: 'life:offer' | 'life:dilemma' | 'life:hire' | 'life:fire' | 'life:child', run: (p: Record<string, unknown>) => string) => {
      socket.on(event, ((p: unknown, ack?: unknown) => {
        if (typeof ack !== 'function') return;
        try {
          const out = run((p ?? {}) as Record<string, unknown>);
          ack({ ok: true, data: out });
          lifeChanged();
        } catch (err) {
          ack({ ok: false, error: err instanceof world.WorldError ? err.message : 'La corte no responde.' });
          if (!(err instanceof world.WorldError)) console.error('[corte]', event, err);
        }
      }) as never);
    };
    lifeAct('life:offer', (p) => life.answerOffer(user.id, p.id, p.accept));
    lifeAct('life:dilemma', (p) => life.chooseDilemma(user.id, p.id, p.option));
    lifeAct('life:hire', (p) => life.hireOfficer(user.id, p.office, p.id));
    lifeAct('life:fire', (p) => life.fireOfficer(user.id, p.office));
    lifeAct('life:child', (p) => life.tryForChild(user.id, p.with));
    adminAction(socket, 'talk:master', () => talk.talkMaster(), null);
    adminAction(socket, 'master:inbox', () => masterInbox(), null);
    adminAction(socket, 'talk:mthread', (p: { country?: unknown; key?: unknown }) => talk.masterThread(p?.country, p?.key), null);
    adminAction(socket, 'talk:possess', (p: { country?: unknown; key?: unknown; on?: unknown }) => talk.masterPossess(p?.country, p?.key, p?.on), null);
    adminAction(socket, 'talk:msay', (p: { country?: unknown; key?: unknown; text?: unknown; narrator?: unknown }) => talk.masterSay(p?.country, p?.key, p?.text, p?.narrator), null);
    adminAction(socket, 'talk:decide', (p: Parameters<typeof talk.masterDecide>[0]) => {
      const r = talk.masterDecide(p ?? {});
      lifeChanged();
      return r;
    }, 'countries');
    adminAction(socket, 'talk:letter', (p: { country?: unknown; from?: unknown; title?: unknown; text?: unknown }) => talk.masterLetter(p?.country, p?.from, p?.title, p?.text), null);
    adminAction(socket, 'talk:create', (p: Parameters<typeof talk.masterCreate>[0]) => talk.masterCreate(p ?? {}), null);
    adminAction(socket, 'talk:remove', (p: { country?: unknown; key?: unknown }) => talk.masterRemove(p?.country, p?.key), 'countries');
    adminAction(socket, 'divine:decide', (p: Parameters<typeof divine.decideAct>[0]) => sendVision(divine.decideAct(p ?? {})), 'both');
    adminAction(socket, 'divine:create', (p: Parameters<typeof divine.createAct>[0]) => sendVision(divine.createAct(p ?? {})), 'both');
    // Inventario de los reyes.
    query('items:merchant', () => items.merchantStock());
    playerAction('items:buy', (p: { id: unknown }) => items.buyItem(user.id, p?.id), 'countries');
    playerAction('items:sell', (p: { uid: unknown }) => items.sellItem(user.id, p?.uid), 'countries');
    playerAction('items:gift', (p: { uid: unknown; to: unknown }) => items.giftItem(user.id, p?.uid, p?.to), 'countries');
    playerAction('items:equip', (p: { uid: unknown; army: unknown }) => {
      items.equipItem(user.id, p?.uid, p?.army ?? null);
      emitArmies();
    }, 'countries');
    query('items:use', (p: { uid?: unknown; target?: unknown }) => {
      const r = items.useItem(user.id, p?.uid, p?.target);
      broadcast('countries');
      emitArmies();
      io.emit('world:naval', naval.navalState());
      return r;
    });
    adminAction(socket, 'gm:giveItem', (p: { country: unknown; id: unknown }) => items.gmGiveItem(p?.country, p?.id), 'countries');
    adminAction(socket, 'gm:takeItem', (p: { country: unknown; uid: unknown }) => items.gmTakeItem(p?.country, p?.uid), 'countries');
    adminAction(socket, 'army:setHidden', (p: { id: unknown; hidden: unknown }) => vis.setArmyHidden(p?.id, p?.hidden), 'armies');
    playerAction('province:build', (p: { id: unknown; building: unknown }) => {
      if (p?.building === 'port' && !(typeof p.id === 'number' && naval.isCoastal(p.id))) throw new world.WorldError('Un puerto solo se puede construir en la costa.');
      world.buildBuilding(user.id, p?.id, p?.building);
    }, 'both');
    // --- Rol de foro: historia, acción del turno, Mesa del Máster e informes ---
    const isAdmin = () => user.role === 'admin';
    const myCountryId = () => world.countryList().find((c) => c.ownerId === user.id)?.id ?? null;
    function query<P, R>(event: keyof ClientToServerEvents, run: (p: P) => R) {
      socket.on(event, ((p: unknown, ack?: unknown) => {
        const reply = (typeof ack === 'function' ? ack : typeof p === 'function' ? p : () => {}) as Ack<R>;
        try {
          const before = event === 'action:set' || event === 'items:use' ? beforeOf(event, p) : undefined;
          reply({ ok: true, data: run((typeof p === 'function' ? undefined : p) as P) });
          if (event === 'action:set' || event === 'items:use') safeLog(event, p, before);
        } catch (err) {
          if (!(err instanceof world.WorldError)) console.error('[lore] Error en ' + String(event) + ':', err);
          reply({ ok: false, error: err instanceof world.WorldError ? err.message : 'Error interno del servidor.' });
        }
      }) as never);
    }
    const ownOrAdmin = (country: unknown): number => {
      if (isAdmin() && typeof country === 'number') return country;
      const mine = myCountryId();
      if (mine === null) throw new world.WorldError('No tienes reino.');
      if (country !== undefined && country !== mine) throw new world.WorldError('Ese informe no es tuyo.');
      return mine;
    };
    query('nation:sheet', (p: { country?: unknown }) => lore.nationSheet(p?.country, isAdmin() || p?.country === myCountryId()));
    adminAction(socket, 'lore:get', (p: { country: unknown }) => {
      const c = typeof p?.country === 'number' ? world.worldState().countries.get(p.country) : undefined;
      if (!c) throw new world.WorldError('Ese reino no existe.');
      return lore.loreOf(c);
    }, null);
    adminAction(socket, 'lore:save', (p: { country: unknown; lore: unknown }) => lore.saveLore(p?.country, p?.lore), null);
    adminAction(socket, 'lore:regenerate', (p: { country: unknown }) => lore.regenerateLore(p?.country), null);
    query('action:mine', () => lore.myActions(user.id));
    query('action:set', (p: { title?: unknown; text?: unknown }) => lore.setAction(user.id, p?.title, p?.text));
    adminAction(socket, 'master:list', () => lore.masterList(), null);
    adminAction(socket, 'master:draft', (p: { country: unknown; effects: unknown }) => lore.draftResult(p?.country, p?.effects), null);
    adminAction(socket, 'master:save', (p: unknown) => void lore.saveResolution(p), null);
    adminAction(socket, 'master:clear', (p: { country: unknown }) => lore.clearResolution(p?.country), null);
    adminAction(socket, 'master:recalc', (p: { country: unknown }) => lore.masterRecalc(p?.country), null);
    adminAction(socket, 'master:annul', (p: { country: unknown; annulled: unknown }) => lore.masterAnnul(p?.country, p?.annulled), null);
    adminAction(socket, 'master:autoAll', () => lore.masterAutoAll(), null);
    adminAction(socket, 'master:eventLog', () => events.eventLog(), null);
    adminAction(socket, 'master:activity', () => activity.activityList(), null);
    adminAction(socket, 'master:summitApply', (p: { id: unknown; terms: unknown }) => { summits.applySummit(p?.id, p?.terms); io.emit('summit:changed'); }, 'diplomacy');
    adminAction(socket, 'master:tournamentRun', (p: { id: unknown }) => {
      tourneys.masterRun(p?.id);
      for (const sk of io.sockets.sockets.values()) sk.emit('world:marks', marks.marksFor(sk.data.user));
      io.emit('tournament:changed');
      emitArmies();
    }, 'countries');
    adminAction(socket, 'master:epochChoose', (p: { id: unknown; kind: unknown }) => {
      epochs.chooseChange(p?.id, p?.kind);
      io.emit('epoch:changed');
      emitArmies();
    }, 'all');
    adminAction(socket, 'master:epochClose', () => {
      epochs.masterClose();
      io.emit('epoch:changed');
    }, null);
    adminAction(socket, 'master:summitReject', (p: { id: unknown }) => { summits.rejectSummit(p?.id); io.emit('summit:changed'); }, null);
    adminAction(socket, 'master:powers', () => powers.masterPowers(), null);
    adminAction(socket, 'master:church', (p: Parameters<typeof powers.masterChurch>[0]) => powers.masterChurch(p ?? {}), 'countries');
    adminAction(socket, 'master:threat', (p: Parameters<typeof powers.masterThreat>[0]) => powers.masterThreat(p ?? {}), null);
    adminAction(socket, 'master:dissolve', (p: { id: unknown }) => powers.masterDissolve(p?.id), 'diplomacy');
    adminAction(socket, 'master:objectives', () => motives.allMotives(), null);
    adminAction(socket, 'master:objective', (p: Parameters<typeof motives.masterMotive>[0]) => motives.masterMotive(p ?? {}), null);
    socket.on('master:aiStart', (ack) => {
      if (typeof ack !== 'function') return;
      if (user.role !== 'admin') return ack({ ok: false, error: 'Solo el admin.' });
      // Se contesta enseguida; la Mesa va viendo el estado (arrancando → cargando → activa).
      void ensureOllama(true);
      ack({ ok: true, data: true });
    });
    socket.on('master:aiStop', async (ack) => {
      if (typeof ack !== 'function') return;
      if (user.role !== 'admin') return ack({ ok: false, error: 'Solo el admin.' });
      await stopOllama();
      ack({ ok: true });
    });
    socket.on('master:ai', async (ack) => {
      if (typeof ack !== 'function') return;
      if (user.role !== 'admin') return ack({ ok: false, error: 'Solo el admin.' });
      const alive = await ollamaAlive();
      const status = aiStatus();
      // Si se cayó, que no siga diciendo "activa".
      ack({ ok: true, data: { ...status, phase: status.phase === 'activa' && !alive ? 'apagada' : status.phase, alive } });
    });
    query('report:years', (p: { country?: unknown }) => lore.reportYears(ownOrAdmin(p?.country)));
    query('report:get', (p: { country?: unknown; year?: unknown }) => lore.getReport(ownOrAdmin(p?.country), typeof p?.year === 'number' ? p.year : undefined));
    adminAction(socket, 'report:save', (r: unknown) => lore.saveReport(r), null);
    query('dispatch:get', (p: { year?: unknown }) => {
      const mine = myCountryId();
      if (mine === null || typeof p?.year !== 'number') return { action: null, report: null };
      return { action: lore.publishedAction(mine, p.year), report: lore.getReport(mine, p.year) };
    });
    socket.on('gazette:years', (ack) => typeof ack === 'function' && ack({ ok: true, data: turns.gazetteYears() }));

    // Acciones del jugador: la comprobación de permisos está en world.ts.
    /** Lo que hay que saber de antes para describir la acción en el registro. */
    function beforeOf(event: string, arg: unknown): unknown {
      try {
        const p = (arg ?? {}) as Record<string, unknown>;
        if (event === 'turn:setOrders') return JSON.parse(JSON.stringify(turns.getOrders(user.id)));
        if (event === 'action:set') {
          const mine = world.countryList().find((c) => c.ownerId === user.id);
          return mine ? lore.readAction(mine.id, world.worldState().data.turn!.year) : null;
        }
        if (event === 'diplo:answer') {
          const pr = diplo.diplomacyState().proposals.find((x) => x.id === p.id);
          return pr ? `la propuesta de ${world.worldState().countries.get(pr.from)?.name}: ${pr.kind}` : null;
        }
        if (event === 'diplo:break') {
          const t = diplo.diplomacyState().treaties.find((x) => x.id === p.treatyId);
          return t ? `su ${t.kind} con ${world.worldState().countries.get(t.a)?.name} y ${world.worldState().countries.get(t.b)?.name}` : null;
        }
        if (event === 'items:use') {
          const mine = world.countryList().find((c) => c.ownerId === user.id);
          const it = mine?.inventory?.find((x) => x.uid === p.uid);
          return it ? `«${it.id}»` : null;
        }
      } catch {
        /* */
      }
      return undefined;
    }
    /** Apuntar en el registro nunca puede romper la acción. */
    function safeLog(event: string, arg: unknown, before: unknown) {
      try {
        activity.logAction(user, event, (typeof arg === 'function' ? undefined : arg) as Record<string, unknown> | undefined, before);
      } catch (err) {
        console.warn('[registro]', (err as Error).message);
      }
    }
    function playerAction(event: keyof ClientToServerEvents, run: (arg: never) => void, after: Broadcast) {
      socket.on(event, ((arg: unknown, ack?: unknown) => {
        const reply: Ack = typeof ack === 'function' ? (ack as Ack) : typeof arg === 'function' ? (arg as Ack) : () => {};
        try {
          const before = beforeOf(event, arg);
          run(arg as never);
          reply({ ok: true });
          broadcast(after);
          safeLog(event, arg, before);
        } catch (err) {
          reply({ ok: false, error: err instanceof world.WorldError ? err.message : 'Error interno del servidor.' });
          if (!(err instanceof world.WorldError)) console.error(`[world] Error en ${String(event)}:`, err);
        }
      }) as never);
    }
    const actor = () => ({ id: user.id, admin: user.role === 'admin' });
    playerAction('raffle:join', () => world.raffleJoin(user.id), 'meta');
    playerAction('raffle:leave', () => world.raffleLeave(user.id), 'meta');
    playerAction('ruler:update', (p: { countryId: unknown; ruler: unknown }) => {
      const c = typeof p?.countryId === 'number' ? world.worldState().countries.get(p.countryId) : undefined;
      const oldName = c?.ruler?.name;
      world.updateRuler(p?.countryId, p?.ruler, actor());
      if (oldName && c?.ruler?.name) lore.renameInLore(oldName, c.ruler.name);
    }, 'countries');
    playerAction('country:found', (p: Parameters<typeof world.foundCountry>[0]) => {
      const c = typeof p?.countryId === 'number' ? world.worldState().countries.get(p.countryId) : undefined;
      const oldName = c?.name, oldKing = c?.ruler?.name;
      world.foundCountry(p, actor());
      if (c && lore.ensureLoreArmies(c)) emitArmies();
      if (oldName && c && oldName !== c.name) lore.renameInLore(oldName, c.name);
      if (oldKing && c?.ruler && oldKing !== c.ruler.name) lore.renameInLore(oldKing, c.ruler.name);
    }, 'all');
    playerAction('province:rename', (p: { id: unknown; name?: unknown; city?: unknown }) => world.renameProvince(p, actor()), 'all');
    socket.on('raffle:draw', (ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      if (user.role !== 'admin') return reply({ ok: false, error: 'Solo el admin puede hacer el sorteo.' });
      try {
        const result = world.raffleDraw();
        reply({ ok: true, data: result.length });
        broadcast('all');
        io.emit('raffle:result', result);
        console.log('[world] Sorteo:', result.map((r) => `${r.userName} → ${r.countryName}`).join(', '));
      } catch (err) {
        reply({ ok: false, error: err instanceof world.WorldError ? err.message : 'Error interno del servidor.' });
      }
    });
    adminAction(socket, 'country:delete', (p: { id: unknown }) => world.deleteCountry(p?.id), 'both');
    adminAction(socket, 'users:list', () => listUsers().map(toPublicUser), null);

    socket.on('disconnect', () => {
      const e = online.get(user.id);
      if (!e) return;
      if (e.sockets <= 1) online.delete(user.id);
      else e.sockets -= 1;
      broadcastLobby();
    });
  });

  return io;
}
