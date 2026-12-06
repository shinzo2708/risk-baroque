// Tipos comunes entre servidor y cliente.
import type { Buildings, Country, PaintOp, Province, WorldMeta, WorldSnapshot } from './world';
import type { Ruler } from './ruler';
import type { Army, Gazette, Orders, TurnState, TurnSummary } from './turns';
import type { GameEvent, Laws } from './events';
import type { ChatMessage, TreatyKind } from './diplomacy';
import type { DiplomacyState, NavalState } from './world';

export * from './world';
export * from './rules';
export * from './flags';
export * from './ruler';
export * from './turns';
export * from './events';
export * from './diplomacy';
export * from './naval';
export * from './court';
export * from './lore';
export * from './routes';
export * from './marks';
export * from './goods';
export * from './weather';
export * from './gm';
export * from './items';
export * from './divine';
export * from './powers';
export * from './counsel';
export * from './summits';
export * from './tournaments';
export * from './epochs';
export * from './talk';
export * from './courtLife';
export * from './inbox';

export type Role = 'admin' | 'leader';

/** Usuario tal como lo ve el cliente. */
export interface PublicUser {
  id: string; // Discord ID
  username: string;
  globalName: string | null;
  avatarUrl: string | null;
  role: Role;
}

/** Respuesta de GET /api/me */
export type MeResponse = { user: PublicUser } | { user: null };

/** Respuesta genérica de las acciones del editor. */
export type Ack<T = undefined> = (res: { ok: true; data?: T } | { ok: false; error: string }) => void;

export interface ProvincePatch {
  id: number;
  name?: string;
  countryId?: number | null;
  population?: number;
  happiness?: number;
  development?: number;
  buildings?: Partial<Buildings>;
  culture?: string;
  religion?: string;
}

export interface CountryPatch {
  id: number;
  name?: string;
  color?: string;
  capital?: number | null;
  flag?: string;
  ownerId?: string | null;
  culture?: string;
  religion?: string;
  treasury?: number;
}

/** Eventos servidor -> cliente */
export interface ServerToClientEvents {
  /** Mensaje nuevo en una cumbre (solo a sus miembros) y cambios de cumbre. */
  'summit:message': (m: import('./summits').SummitMessage) => void;
  'summit:changed': () => void;
  'tournament:changed': () => void;
  'epoch:changed': () => void;
  'lobby:users': (users: PublicUser[]) => void;
  'server:hello': (info: { version: string; you: PublicUser }) => void;
  /** Mundo completo (al generar, fusionar, dividir…). */
  'world:snapshot': (world: WorldSnapshot) => void;
  /** Casillas o bordes pintados (edición en vivo). */
  'world:paint': (op: PaintOp) => void;
  'world:provinces': (provinces: Province[]) => void;
  'world:countries': (countries: Country[]) => void;
  'world:meta': (meta: WorldMeta) => void;
  'world:armies': (armies: Army[]) => void;
  'world:diplomacy': (d: DiplomacyState) => void;
  'world:naval': (n: NavalState) => void;
  /** Escenas del mapa (banquetes, obras, migraciones…) que ve este jugador. */
  'world:marks': (m: import('./marks').MapMark[]) => void;
  /** Niebla de guerra (provincias que ve este rey) y clima del año. */
  /** Un dios se aparece al rey (acto aprobado por el Máster). */
  'divine:vision': (a: import('./divine').DivineAct) => void;
  /** Hay respuesta nueva en una conversación con la corte (o una carta). */
  'talk:update': (p: { key: string }) => void;
  /** Para el Máster: algo nuevo en una conversación o en las peticiones de la corte. */
  'talk:mupdate': (p: { country: number; key: string }) => void;
  'world:visible': (v: { visible: number[] | null; weather: import('./weather').WeatherState | null }) => void;
  /** Mensaje nuevo en la plaza pública. */
  'square:message': (m: import('./court').SquareMessage) => void;
  /** Mensaje privado entre reyes (solo les llega a los dos). */
  'chat:message': (m: ChatMessage) => void;
  /** Eventos, decisiones y votaciones del año en curso. */
  'world:events': (events: GameEvent[]) => void;
  'turn:state': (t: TurnState) => void;
  /** Se ha resuelto un año: el cliente anima conquistas y batallas. */
  'turn:resolved': (s: TurnSummary) => void;
  /** Resultado del sorteo: qué país le ha tocado a cada rey. */
  'raffle:result': (r: { userId: string; userName: string; countryId: number; countryName: string }[]) => void;
}

/**
 * Eventos cliente -> servidor. Los que modifican el mundo son del admin, salvo
 * `country:update`, que el rey de ese país puede usar para su nombre, bandera,
 * capital, cultura y religión.
 */
export interface ClientToServerEvents {
  'lobby:ping': (ack: (serverTime: number) => void) => void;
  'world:get': (ack: Ack<WorldSnapshot>) => void;
  'world:paint': (ops: PaintOp[], ack: Ack) => void;
  /** Mundo nuevo: terreno y provincias (`count`). Los países se conservan sin provincias. */
  'world:generateTerrain': (opts: { seed: number; count: number; countries: number }, ack: Ack) => void;
  'world:generateProvinces': (opts: { count: number; seed: number }, ack: Ack) => void;
  'world:setMeta': (meta: Partial<WorldMeta>, ack: Ack) => void;
  'province:create': (ack: Ack<number>) => void;
  'province:update': (p: ProvincePatch, ack: Ack) => void;
  'province:merge': (p: { keep: number; remove: number }, ack: Ack) => void;
  'province:split': (p: { id: number }, ack: Ack<number>) => void;
  'province:delete': (p: { id: number }, ack: Ack) => void;
  /** Asigna varias provincias a un país (o a ninguno) de una vez. */
  'province:assign': (p: { ids: number[]; countryId: number | null }, ack: Ack) => void;
  'country:create': (ack: Ack<number>) => void;
  'country:update': (c: CountryPatch, ack: Ack) => void;
  'country:delete': (p: { id: number }, ack: Ack) => void;
  /** Todos los usuarios que han entrado alguna vez (para asignar países). */
  'users:list': (ack: Ack<PublicUser[]>) => void;
  /** El jugador se apunta o se borra del sorteo de países. */
  'raffle:join': (ack: Ack) => void;
  'raffle:leave': (ack: Ack) => void;
  /** Admin: reparte al azar los países libres entre los apuntados. */
  'raffle:draw': (ack: Ack<number>) => void;
  /** Pre-tutorial: el rey funda su reino (rey, bandera, nombre, capital y su ciudad), gratis y una sola vez. */
  'country:found': (p: { countryId: number; ruler?: import('./ruler').Ruler; flag?: string; name?: string; capital?: number; city?: string }, ack: Ack) => void;
  /** El rey (o el admin) cambia los datos y el retrato del gobernante. */
  'ruler:update': (p: { countryId: number; ruler: Ruler }, ack: Ack) => void;
  /** El rey renombra una provincia suya o su ciudad. */
  'province:rename': (p: { id: number; name?: string; city?: string }, ack: Ack) => void;
  /** El rey guarda sus órdenes del año (sustituyen a las anteriores; son secretas). */
  'turn:setOrders': (o: Orders, ack: Ack) => void;
  'turn:getOrders': (ack: Ack<Orders>) => void;
  'turn:ready': (p: { ready: boolean }, ack: Ack) => void;
  /** Admin: pasar el año ya, y fijar el plazo de cada año en minutos (0 = sin plazo). */
  'turn:advance': (ack: Ack) => void;
  'turn:setDeadline': (p: { minutes: number }, ack: Ack) => void;
  'gazette:get': (p: { year?: number }, ack: Ack<Gazette | null>) => void;
  'gazette:years': (ack: Ack<number[]>) => void;
  /** El rey elige una opción de un evento de su reino, o vota en una votación global. */
  'events:choose': (p: { uid: number; option: string }, ack: Ack) => void;
  /** Diplomacia: proponer un pacto, contestar una propuesta o romper un pacto. */
  'diplo:propose': (p: { to: number; kind: TreatyKind; gold?: number; heirFrom?: number; heirTo?: number }, ack: Ack) => void;
  'diplo:answer': (p: { id: number; accept: boolean }, ack: Ack) => void;
  'diplo:break': (p: { treatyId: number }, ack: Ack) => void;
  'chat:send': (p: { to: number; text: string }, ack: Ack) => void;
  'chat:history': (p: { with: number }, ack: Ack<ChatMessage[]>) => void;
  /** Festival en la capital: cuesta oro, alegra al reino y mejora la relación con los invitados. */
  'festival:hold': (p: { guests: number[] }, ack: Ack) => void;
  /** El rey viaja a una provincia (llega al acabar el año). */
  'king:travel': (p: { to: number }, ack: Ack) => void;
  /** Liberar a un rey preso. */
  'king:release': (p: { country: number }, ack: Ack) => void;
  /** Consejo: destituir a un consejero (se nombra otro). */
  'court:dismiss': (p: { id: number }, ack: Ack) => void;
  /** Plaza pública: discurso, proclama o reto, firmado por el rey. */
  'square:post': (p: { kind: 'speech' | 'proclamation' | 'challenge'; text: string }, ack: Ack) => void;
  'square:history': (ack: Ack<import('./court').SquareMessage[]>) => void;
  /** Admin: apuntar o borrar del sorteo a cualquier usuario registrado. */
  'raffle:set': (p: { userId: string; joined: boolean }, ack: Ack) => void;
  /** Ficha de nación: completa la propia (o todas, el admin); de los demás, solo lo público. */
  'nation:sheet': (p: { country: number }, ack: Ack<import('./lore').NationSheet>) => void;
  /** Admin: historia de un reino para editarla, guardarla o escribirla de nuevo. */
  'lore:get': (p: { country: number }, ack: Ack<import('./lore').Lore>) => void;
  'lore:save': (p: { country: number; lore: import('./lore').Lore }, ack: Ack<import('./lore').Lore>) => void;
  'lore:regenerate': (p: { country: number }, ack: Ack<import('./lore').Lore>) => void;
  /** El rey: su acción libre del año (título y texto) y las de años pasados con su resultado. */
  'action:mine': (ack: Ack<import('./lore').TurnAction[]>) => void;
  'action:set': (p: { title: string; text: string }, ack: Ack<import('./lore').TurnAction>) => void;
  /** Mesa del Máster (admin): acciones del año, borrador narrado y resolución. */
  'master:list': (ack: Ack<import('./lore').MasterRow[]>) => void;
  'master:draft': (p: { country: number; effects: import('./lore').MasterEffects }, ack: Ack<import('./lore').MasterDraft>) => void;
  'master:save': (p: { country: number; effects: import('./lore').MasterEffects; location: string; narrative: string; effectsText: string[]; communique: string; public: boolean; title?: string }, ack: Ack) => void;
  'master:clear': (p: { country: number }, ack: Ack) => void;
  /** Volver a calcular la resolución automática de una acción (descarta los retoques). */
  'master:recalc': (p: { country: number }, ack: Ack) => void;
  /** Anular (o recuperar) la acción de un rey: no se aplica nada. */
  'master:annul': (p: { country: number; annulled: boolean }, ack: Ack) => void;
  /** Resolver de nuevo, automáticamente, todas las acciones que el Máster no ha retocado. */
  'master:autoAll': (ack: Ack<number>) => void;
  /** Poderes: las fes, la amenaza, coaliciones, llamadas a las armas, reputación y logros. */
  'powers:get': (ack: Ack<import('./powers').PowersView>) => void;
  'church:answer': (p: { id: number; pay: boolean }, ack: Ack) => void;
  'church:denounce': (p: { target: number }, ack: Ack) => void;
  'church:mediate': (p: { target: number }, ack: Ack) => void;
  'coalition:create': (p: { name: string; against: number | 'threat' }, ack: Ack) => void;
  'coalition:invite': (p: { id: number; country: number }, ack: Ack) => void;
  'coalition:answer': (p: { id: number; accept: boolean }, ack: Ack) => void;
  'coalition:leave': (p: { id: number }, ack: Ack) => void;
  'call:answer': (p: { id: number; accept: boolean }, ack: Ack) => void;
  /** Motivos secretos del rey (y los que han descubierto sus espías). */
  'objectives:get': (ack: Ack<import('./powers').ObjectivesView>) => void;
  /** Lo que aconseja cada consejero este año. */
  'counsel:get': (p: { refresh?: boolean }, ack: Ack<import('./counsel').Counsel>) => void;
  /** Admin: las fes, la amenaza, coaliciones y motivos de todos. */
  'master:powers': (ack: Ack<unknown>) => void;
  'master:church': (p: { country?: number; delta?: number; excommunicate?: boolean; religion?: string; faith?: string; title?: string; leader?: string; seat?: number; other?: string; tolerance?: number }, ack: Ack) => void;
  'master:threat': (p: { active?: boolean; preset?: number; side?: string; arrival?: number; name?: string; leader?: string; faith?: string }, ack: Ack) => void;
  'master:dissolve': (p: { id: number }, ack: Ack) => void;
  'master:objectives': (ack: Ack<import('./powers').Objective[]>) => void;
  'master:objective': (p: { op: 'edit' | 'delete' | 'new'; id?: number; country?: number; text?: string; goal?: string; deadline?: number }, ack: Ack) => void;
  /** Cumbres: las del rey (o todas, el admin), crear, contestar, hablar, redactar, firmar y salir. */
  'summit:list': (ack: Ack<import('./summits').Summit[]>) => void;
  'summit:create': (p: { title: string; invite: number[]; secret: boolean }, ack: Ack<import('./summits').Summit>) => void;
  'summit:answer': (p: { id: number; accept: boolean }, ack: Ack) => void;
  'summit:history': (p: { id: number }, ack: Ack<import('./summits').SummitMessage[]>) => void;
  'summit:send': (p: { id: number; text: string }, ack: Ack) => void;
  'summit:draft': (p: { id: number; text: string }, ack: Ack) => void;
  'summit:sign': (p: { id: number }, ack: Ack) => void;
  'summit:leave': (p: { id: number }, ack: Ack) => void;
  'tournament:list': (ack: Ack<import('./tournaments').Tournament[]>) => void;
  'tournament:options': (ack: Ack<import('./tournaments').ChampionOption[]>) => void;
  'tournament:create': (p: { title: string; invite: number[]; champion: import('./tournaments').ChampionChoice }, ack: Ack<import('./tournaments').Tournament>) => void;
  'tournament:answer': (p: { id: number; accept: boolean; champion?: import('./tournaments').ChampionChoice }, ack: Ack) => void;
  'tournament:cancel': (p: { id: number }, ack: Ack) => void;
  'epoch:list': (ack: Ack<import('./epochs').Epoch[]>) => void;
  /** Admin: aplicar (con los términos retocados) o rechazar el tratado de una cumbre. */
  'master:summitApply': (p: { id: number; terms: import('./summits').TreatyTerm[] }, ack: Ack) => void;
  'master:summitReject': (p: { id: number }, ack: Ack) => void;
  'master:tournamentRun': (p: { id: number }, ack: Ack) => void;
  'master:epochChoose': (p: { id: number; kind: string }, ack: Ack) => void;
  'master:epochClose': (ack: Ack) => void;
  /** Registro de actividad de todos los reinos, en vivo (admin). */
  'master:activity': (ack: Ack<import('./events').ActivityEntry[]>) => void;
  /** Registro de sucesos resueltos (admin). */
  'master:eventLog': (ack: Ack<import('./events').EventLogEntry[]>) => void;
  /** Estado de la IA local de la Mesa (Ollama): si está activa, si responde, modelo y tiempos. */
  /** Admin: encender la IA local (Ollama) desde la Mesa. */
  'master:aiStart': (ack: Ack<boolean>) => void;
  /** Admin: apagar la IA local para liberar la tarjeta gráfica. */
  'master:aiStop': (ack: Ack) => void;
  'master:ai': (ack: Ack<{ enabled: boolean; alive: boolean; phase: 'apagada' | 'arrancando' | 'cargando' | 'activa'; model: string; year: number; calls: number; avgSeconds: number; failed: number }>) => void;
  /** Informes de inteligencia: los del rey (o de cualquier reino, el admin). */
  'report:years': (p: { country?: number }, ack: Ack<number[]>) => void;
  'report:get': (p: { country?: number; year?: number }, ack: Ack<import('./lore').IntelReport | null>) => void;
  'report:save': (r: import('./lore').IntelReport, ack: Ack<import('./lore').IntelReport>) => void;
  /** El despacho del año para el rey: el resultado de su acción y su informe. */
  'dispatch:get': (p: { year: number }, ack: Ack<{ action: import('./lore').TurnAction | null; report: import('./lore').IntelReport | null }>) => void;
  /** El rey paga un camino desde una provincia suya hasta una vecina. */
  'province:buildRoad': (p: { from: number; to: number }, ack: Ack) => void;
  /** Admin (Mesa del Máster): ocultar o revelar un ejército. */
  'army:setHidden': (p: { id: number; hidden: boolean }, ack: Ack) => void;
  /** Ojo del Máster (admin): todo lo que pasa, y sus poderes sobre el mapa. */
  'gm:overview': (ack: Ack<import('./gm').GmOverview>) => void;
  'gm:moveArmy': (p: { id: number; province: number }, ack: Ack) => void;
  'gm:createArmy': (p: { country: number; province: number; men: number }, ack: Ack) => void;
  'gm:deleteArmy': (p: { id: number }, ack: Ack) => void;
  'gm:setOwner': (p: { province: number; country: number | null }, ack: Ack) => void;
  'gm:gold': (p: { country: number; delta: number }, ack: Ack) => void;
  'gm:event': (p: { province: number; def: string }, ack: Ack) => void;
  /** Historia del mapa: años guardados y quién tenía cada provincia ese año. */
  'history:years': (ack: Ack<number[]>) => void;
  'history:owners': (p: { year: number }, ack: Ack<import('./gm').HistoryFrame>) => void;
  /** Avisos por Discord del rey: encender o apagar. */
  'notify:get': (ack: Ack<{ enabled: boolean; botReady: boolean; types: Record<string, boolean>; labels: Record<string, string>; channel?: string }>) => void;
  /** Encender o apagar todos los avisos, o uno solo (type). */
  'notify:set': (p: { enabled: boolean; type?: string }, ack: Ack) => void;
  /** Admin: canal público de Discord donde se publica la Gaceta. */
  'notify:channel': (p: { channel: string }, ack: Ack) => void;
  /** Admin: mandarse un mensaje de prueba del bot. */
  'notify:test': (ack: Ack) => void;
  /** Inventario: el mercader del año, comprar, vender, usar, regalar y equipar armas. */
  'items:merchant': (ack: Ack<{ id: string; price: number }[]>) => void;
  'items:buy': (p: { id: string }, ack: Ack) => void;
  'items:sell': (p: { uid: number }, ack: Ack) => void;
  'items:use': (p: { uid: number; target?: number }, ack: Ack<{ country: string; treasury: number; armies: { name: string; men: number; province: string }[]; orders: string[] } | null>) => void;
  'items:gift': (p: { uid: number; to: number }, ack: Ack) => void;
  'items:equip': (p: { uid: number; army: number | null }, ack: Ack) => void;
  'gm:giveItem': (p: { country: number; id: string }, ack: Ack) => void;
  'gm:takeItem': (p: { country: number; uid: number }, ack: Ack) => void;
  /** Lo divino y el rol del rey. */
  'divine:get': (ack: Ack<import('./divine').DivineView>) => void;
  'divine:patron': (p: { god: string }, ack: Ack) => void;
  'divine:worship': (p: { god: string; kind: 'rezar' | 'ofrenda' | 'sacrificio'; gold?: number }, ack: Ack<{ title: string; text: string; scene: string }>) => void;
  'divine:seen': (p: { id: number }, ack: Ack) => void;
  'divine:persecute': (p: { heresy: number; province: number }, ack: Ack<string>) => void;
  'divine:holyWar': (p: { site: number }, ack: Ack<string>) => void;
  'divine:hireOrder': (p: { id: number }, ack: Ack<string>) => void;
  'journey:start': (p: { kind: string; target: number }, ack: Ack<import('./divine').Journey>) => void;
  'journey:choose': (p: { option: string }, ack: Ack<{ stage: import('./divine').JourneyStage; next: import('./divine').JourneyStage | null; done: boolean }>) => void;
  'court:act': (p: { kind: string; guests?: number[]; heir?: number; focus?: string; suitor?: number; forHeir?: number | null }, ack: Ack<{ title: string; scene: string; text: string; effects: string[] }>) => void;
  'divine:master': (ack: Ack<import('./divine').DivineMaster>) => void;
  'talk:view': (ack: Ack<import('./talk').TalkView>) => void;
  'life:view': (ack: Ack<import('./courtLife').CourtLifeView>) => void;
  'life:offer': (p: { id: number; accept: boolean }, ack: Ack<string>) => void;
  'life:dilemma': (p: { id: number; option: string }, ack: Ack<string>) => void;
  'life:hire': (p: { office: string; id: number }, ack: Ack<string>) => void;
  'life:fire': (p: { office: string }, ack: Ack<string>) => void;
  'life:child': (p: { with: 'consorte' | 'amante' }, ack: Ack<string>) => void;
  'talk:thread': (p: { key: string }, ack: Ack<import('./talk').TalkThread>) => void;
  'talk:say': (p: { key: string; text: string }, ack: Ack<import('./talk').TalkThread>) => void;
  'talk:petition': (p: { id: number; grant: boolean }, ack: Ack<string>) => void;
  'talk:read': (p: { id: number }, ack: Ack) => void;
  'talk:master': (ack: Ack<import('./talk').TalkMaster>) => void;
  'master:inbox': (ack: Ack<import('./inbox').InboxItem[]>) => void;
  'talk:mthread': (p: { country: number; key: string }, ack: Ack<import('./talk').TalkThread>) => void;
  'talk:possess': (p: { country: number; key: string; on: boolean }, ack: Ack) => void;
  'talk:msay': (p: { country: number; key: string; text: string; narrator?: boolean }, ack: Ack) => void;
  'talk:decide': (p: { id: number; status: 'approved' | 'rejected'; gold?: number | null; loyalty?: number | null; contentment?: number | null; note?: string }, ack: Ack<string>) => void;
  'talk:letter': (p: { country: number; from: string; title: string; text: string }, ack: Ack) => void;
  'talk:create': (p: { country: number; name: string; title: string; persona: string; traits: string; loyalty: number; ambition: string; age: number }, ack: Ack) => void;
  'talk:remove': (p: { country: number; key: string }, ack: Ack) => void;
  'divine:decide': (p: { id: number; status: 'approved' | 'rejected'; title?: string; text?: string; power?: number }, ack: Ack) => void;
  'divine:create': (p: { kind: string; god: string; country: number | null; province?: number | null; title?: string; text?: string; power?: number; request?: string }, ack: Ack) => void;
  /** El rey construye un edificio en una provincia suya (paga en oro). */
  'province:build': (p: { id: number; building: import('./world').BuildingId }, ack: Ack) => void;
  /** El rey cambia una ley de su reino. */
  'laws:set': (p: Partial<Laws>, ack: Ack) => void;
  /** El rey paga por un comunicado (propaganda, 100 oro) o un rumor (150 oro) en la próxima Gaceta. */
  'press:publish': (p: { kind: 'propaganda' | 'rumor'; text: string }, ack: Ack) => void;
}

export const GAME_VERSION = '0.4.0-fase4';
