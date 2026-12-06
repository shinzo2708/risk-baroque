// Motor de turnos: 1 turno = 1 año. Las órdenes de los reyes son secretas y
// se resuelven todas a la vez al final del año (como en Diplomacy).
import { record } from './activity.js';
import {
  armySize,
  armyStrength,
  armyUpkeep,
  emptyOrders,
  emptyUnits,
  GENERAL_TRAITS,
  MAP_CELLS,
  hiddenMarchCost,
  provinceGraph,
  stepsThisYear,
  type ProvinceGraph,
  provinceAreas,
  provinceIncome,
  recruitCost,
  recruitLimit,
  simulateProvinceTurn,
  START_YEAR,
  TERRAINS,
  Terrain,
  UNIT_BLOCK,
  UNIT_TYPES,
  type Army,
  type Gazette,
  type Orders,
  type TurnSummary,
  type UnitType,
} from '@risk/shared';
import { db } from './db.js';
import { createCountry, WorldError, worldState } from './world.js';
import { expireCalls, issueCalls, pushAlerts, planThreat, resolveChurch, takeDeeds, threatAfterBattles, yearlyHonours } from './powers.js';
import { checkMotives } from './objectives.js';
import { councilAtClose } from './regency.js';
import { resolveTournaments } from './tournaments.js';
import { epochAtClose } from './epochs.js';
import { rng } from './worldgen.js';
import { buildGazette, type YearLog } from './gazette.js';
import { generateEvents, resolveEvents, takePress } from './events.js';
import { canAttack, resolveDiplomacy, takeNews } from './diplomacy.js';
import { resetNaval, resolveNavalMoves, resolveNavalYear, validateNaval } from './naval.js';
import { applyCouncilBonuses, clearSquare, resolveCourt } from './court.js';
import { courtLifeNewYear, courtLifeYear } from './courtLife.js';
import { applyMasterResults, applyWarEconomy, generateReports, mercenaryGone, resetLore, spawnLoreArmies } from './lore.js';
import { resolveLandTrade } from './roads.js';
import { goodsGoldOf, rollYearWeather, weatherNews, weatherOf } from './gm.js';
import { battleLoot, relicGoldPct, yearlyItems } from './items.js';
import { holyWarMult, proposeDivineActs, yearlyDivine } from './divine.js';
import { grantStartKits } from './startKit.js';
import { WEATHERS } from '@risk/shared';

db.exec(`
  CREATE TABLE IF NOT EXISTS gazettes (year INTEGER PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS world_history (year INTEGER PRIMARY KEY, data TEXT NOT NULL, saved_at INTEGER NOT NULL);
`);

// --- vecindad entre provincias (con ríos en la frontera) ---

let graphCache: { key: string; g: ProvinceGraph } | null = null;

/** Vecindad entre provincias con ríos y caminos (se recalcula si cambia el mapa o los caminos). */
export function provinceGraphNow(): ProvinceGraph {
  const { provinceMap, terrain, edges } = worldState();
  // Clave barata para saber si el mapa ha cambiado.
  let h = 0;
  for (let i = 0; i < MAP_CELLS; i += 3) h = (h * 31 + provinceMap[i] * 3 + terrain[i] + edges[i] * 7) | 0;
  const key = String(h);
  if (graphCache?.key === key) return graphCache.g;
  graphCache = { key, g: provinceGraph(terrain, provinceMap, edges) };
  return graphCache.g;
}

/** Vecinas de cada provincia por tierra; el valor dice si la frontera cruza un río. */
export function provinceAdjacency(): Map<number, Map<number, boolean>> {
  return provinceGraphNow().adj;
}

// --- nombres de generales y ejércitos ---

const G_NAMES = ['Gonzalo', 'Rodrigo', 'Íñigo', 'Beltrán', 'Álvaro', 'Fadrique', 'Sancho', 'Lope', 'Diego', 'Martín', 'Guzmán', 'Tello', 'Nuño', 'Pedro', 'Hernando', 'Ramiro', 'Bermudo', 'Leonor', 'Urraca', 'Catalina', 'Juana', 'Isabel', 'Elvira', 'Teresa'];
const G_LAST = ['de Ávalos', 'Manrique', 'de Mendoza', 'Ponce', 'de Lara', 'Osorio', 'de Haro', 'Pimentel', 'Girón', 'de Toledo', 'Enríquez', 'de Castro', 'Fajardo', 'de Vega', 'Coloma', 'Spínola'];
const ARMY_NAMES = ['Tercio', 'Hueste', 'Mesnada', 'Legión', 'Columna', 'Compañía'];
const ORDINALS = ['Primera', 'Segunda', 'Tercera', 'Cuarta', 'Quinta', 'Sexta', 'Séptima', 'Octava', 'Novena', 'Décima'];

export function newGeneral(rand: () => number) {
  const pick = <T>(a: readonly T[]) => a[Math.floor(rand() * a.length)];
  return { name: `${pick(G_NAMES)} ${pick(G_LAST)}`, trait: pick(GENERAL_TRAITS).id };
}

export function armyName(countryArmies: number, provinceName: string, rand: () => number) {
  const kind = ARMY_NAMES[Math.floor(rand() * ARMY_NAMES.length)];
  return `${kind} de ${provinceName}`.slice(0, 40) || `${ORDINALS[countryArmies % ORDINALS.length]} hueste`;
}

// --- órdenes ---

function ownCountryOf(userId: string) {
  const { countries } = worldState();
  for (const c of countries.values()) if (c.ownerId === userId) return c;
  return undefined;
}

export function getOrders(userId: string): Orders {
  const c = ownCountryOf(userId);
  if (!c) return emptyOrders();
  return worldState().data.orders![c.id] ?? emptyOrders();
}

const intOk = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** Guarda las órdenes del rey para este año, validadas (se sustituyen las anteriores). */
export function setOrders(userId: string, raw: unknown) {
  const st = worldState();
  if (!st.meta.started) throw new WorldError('La partida todavía no ha empezado.');
  const c = ownCountryOf(userId);
  if (!c) throw new WorldError('No tienes reino.');
  const o = (raw ?? {}) as Partial<Orders>;
  const armies = st.data.armies!.filter((a) => a.countryId === c.id);
  const adj = provinceAdjacency();
  const out: Orders = emptyOrders();

  const recruitBy = new Map<number, number>();
  let cost = 0;
  for (const r of Array.isArray(o.recruit) ? o.recruit.slice(0, 40) : []) {
    const prov = st.provinces.get(r?.province as number);
    if (!prov || prov.countryId !== c.id) throw new WorldError('Solo puedes reclutar en tus provincias.');
    if (!UNIT_TYPES.some((t) => t.id === r.type)) throw new WorldError('Tipo de tropa no válido.');
    if (!intOk(r.amount, UNIT_BLOCK, 1_000_000) || r.amount % UNIT_BLOCK) throw new WorldError(`Se recluta de ${UNIT_BLOCK} en ${UNIT_BLOCK}.`);
    const target = r.armyId === null || r.armyId === undefined ? null : armies.find((a) => a.id === r.armyId);
    if (r.armyId != null && (!target || target.province !== prov.id)) throw new WorldError('Las tropas solo se unen a un ejército que esté en esa provincia.');
    const total = (recruitBy.get(prov.id) ?? 0) + r.amount;
    if (total > recruitLimit(prov, c)) throw new WorldError(`${prov.name} solo puede dar ${recruitLimit(prov, c)} reclutas este año.`);
    recruitBy.set(prov.id, total);
    cost += recruitCost(r.type as UnitType, r.amount);
    out.recruit.push({ province: prov.id, type: r.type as UnitType, amount: r.amount, armyId: target ? target.id : null });
  }
  if (cost > c.treasury) throw new WorldError(`Reclutar todo eso cuesta ${cost} de oro y tienes ${c.treasury}.`);

  const moved = new Set<number>();
  for (const m of Array.isArray(o.moves) ? o.moves.slice(0, 64) : []) {
    const a = armies.find((x) => x.id === m?.armyId);
    if (!a) throw new WorldError('Ese ejército no es tuyo.');
    if (moved.has(a.id)) throw new WorldError(`${a.name} ya tiene una orden de marcha.`);
    // Ruta: provincias vecinas una tras otra (sin ruta = un paso a "to"; ruta vacía = detenerse).
    const path = Array.isArray(m.path) ? m.path.slice(0, 40) : [m.to];
    let cur = a.province;
    for (const p of path) {
      if (typeof p !== 'number' || !adj.get(cur)?.has(p)) throw new WorldError(`La ruta de ${a.name} salta de una provincia a otra que no es vecina.`);
      const owner = st.provinces.get(p)?.countryId ?? null;
      if (owner !== null && owner !== c.id && !canAttack(c.id, owner)) {
        throw new WorldError(`Tienes un pacto con ${st.countries.get(owner)?.name}: no puedes entrar en sus tierras sin romperlo antes.`);
      }
      cur = p;
    }
    moved.add(a.id);
    out.moves.push({ armyId: a.id, to: path.length ? path[path.length - 1] : a.province, path, hidden: m.hidden === true });
  }
  for (const id of Array.isArray(o.disband) ? o.disband.slice(0, 64) : []) {
    if (!armies.some((a) => a.id === id)) throw new WorldError('Ese ejército no es tuyo.');
    if (moved.has(id as number)) throw new WorldError('Un ejército no puede marchar y licenciarse a la vez.');
    out.disband.push(id as number);
  }
  validateNaval(c.id, o, out, c.treasury - cost);
  st.data.orders![c.id] = out;
  st.save();
}

export function setReady(userId: string, ready: boolean) {
  const st = worldState();
  if (!st.meta.started) throw new WorldError('La partida todavía no ha empezado.');
  const c = ownCountryOf(userId);
  if (!c) throw new WorldError('No tienes reino.');
  const t = st.data.turn!;
  t.ready = t.ready.filter((id) => id !== c.id);
  if (ready) t.ready.push(c.id);
  st.save();
}

/** true si todos los reinos con rey han pulsado "Listo". */
export function allReady(): boolean {
  const st = worldState();
  const kings = [...st.countries.values()].filter((c) => c.ownerId);
  return kings.length > 0 && kings.every((c) => st.data.turn!.ready.includes(c.id));
}

export function setDeadline(minutes: unknown) {
  if (!intOk(minutes, 0, 60 * 24 * 30)) throw new WorldError('Pon un plazo entre 10 y 43200 minutos.');
  const t = worldState().data.turn!;
  // 0 ya no es "sin plazo": vuelve a las 24 h por defecto.
  t.deadlineMinutes = (minutes as number) >= 10 ? (minutes as number) : 1440;
  t.deadline = t.deadlineMinutes ? Date.now() + t.deadlineMinutes * 60_000 : null;
  worldState().save();
}

export function getGazette(year?: number): Gazette | null {
  const row = (year === undefined
    ? db.prepare('SELECT data FROM gazettes ORDER BY year DESC LIMIT 1').get()
    : db.prepare('SELECT data FROM gazettes WHERE year = ?').get(year)) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as Gazette) : null;
}

export function gazetteYears(): number[] {
  return (db.prepare('SELECT year FROM gazettes ORDER BY year DESC').all() as { year: number }[]).map((r) => r.year);
}

// --- resolución del año ---

export function resolveYear(): TurnSummary {
  const st = worldState();
  if (!st.meta.started) throw new WorldError('La partida todavía no ha empezado.');
  const year = st.data.turn!.year;
  const rand = rng((year * 7919) ^ (Date.now() & 0xffff));
  const armies = st.data.armies!;
  const adj = provinceAdjacency();
  const areas = provinceAreas(st.terrain, st.provinceMap);
  const log: YearLog = { year, battles: [], conquests: [], recruits: [], revolts: [], independences: [], bankrupt: [], disbanded: [], income: new Map(), capitalsLost: [] };
  const summary: TurnSummary = { year, conquests: [], battles: [] };

  // 0) El consejo escribe la acción de los reyes que no la escribieron; luego, lo que resolvió el Máster.
  councilAtClose();
  log.master = applyMasterResults(year);

  // 0b) Decisiones de los eventos del año.
  log.events = resolveEvents();
  log.press = takePress();

  // 0c) La amenaza exterior: presagios, llegada, refuerzos y rumbo de sus ejércitos.
  const threat = planThreat(rand, createCountry, newGeneral);
  log.threat = [...threat.news];
  pushAlerts(threat.alerts.map((a) => ({ ...a, type: 'alarma' as const })));

  // 1) Licenciar y reclutar.
  for (const [cid, o] of Object.entries(st.data.orders!)) {
    const c = st.countries.get(Number(cid));
    if (!c) continue;
    for (const id of o.disband) {
      const i = armies.findIndex((a) => a.id === id && a.countryId === c.id);
      if (i < 0) continue;
      const a = armies[i];
      const prov = st.provinces.get(a.province);
      if (prov && prov.countryId === c.id) prov.population += armySize(a.units); // vuelven a casa
      armies.splice(i, 1);
      // Si era una compañía de mercenarios, se va también de la historia del reino.
      mercenaryGone(c, a.id);
      log.disbanded.push({ country: c.id, army: a.name, men: armySize(a.units) });
      record(c.id, 'resultado', `Se disuelve ${a.name} (#${a.id}, ${armySize(a.units)} hombres): vuelven a casa.`, { source: 'año', year });
    }
    for (const r of o.recruit) {
      const prov = st.provinces.get(r.province);
      if (!prov || prov.countryId !== c.id) continue;
      const cost = recruitCost(r.type, r.amount);
      const amount = Math.min(r.amount, Math.floor(prov.population / UNIT_BLOCK) * UNIT_BLOCK);
      if (amount <= 0 || cost > c.treasury) continue;
      c.treasury -= cost;
      prov.population -= amount;
      let a = r.armyId !== null ? armies.find((x) => x.id === r.armyId && x.province === prov.id) : undefined;
      if (!a) a = armies.find((x) => x.countryId === c.id && x.province === prov.id);
      if (!a) {
        a = {
          id: st.data.nextArmyId!++,
          countryId: c.id,
          province: prov.id,
          name: armyName(armies.filter((x) => x.countryId === c.id).length, prov.name, rand),
          general: newGeneral(rand),
          units: emptyUnits(),
          morale: 70,
        };
        armies.push(a);
      }
      a.units[r.type] += amount;
      log.recruits.push({ country: c.id, province: prov.id, type: r.type, amount });
      record(c.id, 'resultado', `Recluta ${amount} de ${r.type} en ${prov.name} (${a.name}).`, { source: 'año', year });
    }
  }

  // 2) Marchas, todas a la vez. Las órdenes nuevas fijan la ruta; sin orden,
  //    el ejército sigue la ruta que llevaba. Por camino se avanza el doble.
  const graph = provinceGraphNow();
  for (const o of Object.values(st.data.orders!)) {
    for (const m of o.moves) {
      const a = armies.find((x) => x.id === m.armyId);
      if (!a) continue;
      a.route = (m.path ?? [m.to]).filter((p) => p !== a.province || false);
      if (m.hidden) a.hidden = true;
      else if (a.hidden && m.hidden === false && a.route.length) a.hidden = false;
    }
  }
  const origin = new Map<number, number>();
  const occupiedBy = (pid: number, me: number) => armies.some((x) => x.province === pid && x.countryId !== me);
  for (const a of armies) {
    if (!a.route?.length) continue;
    const c = st.countries.get(a.countryId);
    // Marcha oculta: cuesta oro cada año; sin oro, se ve.
    if (a.hidden && c) {
      // Con el Mapa de los Pasos Ocultos, la marcha oculta sale gratis.
      const cost = (c.freeHiddenUntil ?? 0) >= year ? 0 : hiddenMarchCost(armySize(a.units));
      if (c.treasury >= cost) c.treasury -= cost;
      else a.hidden = false;
    }
    let n = stepsThisYear(graph, a.province, a.route, !!a.hidden);
    // Lluvias e invierno crudo embarran y nievan los caminos: se marcha una provincia menos.
    const here = st.provinces.get(a.province)?.countryId;
    const wx = here != null ? weatherOf(here) : 'normal';
    if ((wx === 'lluvias' || wx === 'invierno') && n > 1) n -= 1;
    for (let k = 0; k < n; k++) {
      const next = a.route[0];
      if (!adj.get(a.province)?.has(next)) {
        a.route = [];
        break;
      }
      origin.set(a.id, a.province);
      a.province = next;
      a.route.shift();
      // Se detiene al entrar en tierra ajena o donde hay tropas de otro reino.
      const owner = st.provinces.get(next)?.countryId ?? null;
      if ((owner !== null && owner !== a.countryId) || occupiedBy(next, a.countryId)) break;
    }
  }

  // 2b) El mar: barcos nuevos, embarques, travesías, batallas navales y desembarcos.
  const nav = resolveNavalMoves(rand);
  summary.naval = nav.naval;

  // 3) Batallas: en cada provincia donde coinciden ejércitos de varios reinos,
  //    o donde un invasor llega a tierra ajena (contra la guarnición).
  const fought = new Set<number>();
  const byProvince = new Map<number, Army[]>();
  for (const a of armies) {
    if (!byProvince.has(a.province)) byProvince.set(a.province, []);
    byProvince.get(a.province)!.push(a);
  }
  for (const [pid, here] of byProvince) {
    const prov = st.provinces.get(pid);
    if (!prov) continue;
    const sides = new Map<number, Army[]>();
    for (const a of here) {
      if (!sides.has(a.countryId)) sides.set(a.countryId, []);
      sides.get(a.countryId)!.push(a);
    }
    const owner = prov.countryId;
    const invaders = [...sides.keys()].filter((k) => k !== owner);
    if (!invaders.length) continue;
    const terrain = dominantTerrain(pid, st.provinceMap, st.terrain);
    // Cada invasor, del más fuerte al más débil, se enfrenta a quien defiende la provincia en ese momento.
    invaders.sort((x, y) => sum(sides.get(y)!) - sum(sides.get(x)!));
    // Defiende el dueño (con su ejército o, si no tiene, con la guarnición de la provincia).
    let defenderId: number | null = owner;
    for (const inv of invaders) {
      const att = sides.get(inv)!.filter((a) => armies.includes(a));
      if (!att.length) continue;
      const def = defenderId !== null ? (sides.get(defenderId) ?? []).filter((a) => armies.includes(a)) : [];
      // Sin ejército defensor: lucha la guarnición de la provincia (más fuerte con murallas).
      const garrisonMen = def.length || defenderId !== owner ? 0 : Math.round(prov.population * 0.004 * (1 + 2 * prov.buildings.walls));
      // Cruzar un río o desembarcar desde el mar penaliza al atacante.
      const fromRiver = att.some((a) => (origin.has(a.id) && adj.get(origin.get(a.id)!)?.get(pid)) || nav.amphibious.has(a.id));
      const hasArtillery = att.some((a) => a.units.artillery > 0);
      const walls = Math.max(0, 2 * prov.buildings.walls - (hasArtillery ? 1 : 0) - (nav.blockaded.has(pid) ? 1 : 0));
      const ctx = { terrain, walls: defenderId === owner ? walls : 0, riverCrossing: !!fromRiver };
      // Guerra santa: +10 % de ataque contra el reino que guarda el lugar santo.
      const aS = att.reduce((s, a) => s + armyStrength(a, 'attack', ctx), 0) * (0.85 + rand() * 0.3) * holyWarMult(inv, defenderId);
      const garrison = { units: { ...emptyUnits(), levies: garrisonMen }, general: { name: 'la guarnición', trait: 'prudente' as const }, morale: 60 };
      const dS = (def.length ? def.reduce((s, a) => s + armyStrength(a, 'defense', ctx), 0) : armyStrength(garrison, 'defense', ctx)) * (0.85 + rand() * 0.3);
      const attMen = att.reduce((s, a) => s + armySize(a.units), 0);
      const defMen = def.length ? def.reduce((s, a) => s + armySize(a.units), 0) : garrisonMen;
      if (defMen === 0) continue; // tierra indefensa: se ocupa sin batalla
      const attBefore = att.map((a) => ({ name: a.name, general: a.general.name, trait: a.general.trait, units: { ...a.units } }));
      const defBefore = def.map((a) => ({ name: a.name, general: a.general.name, trait: a.general.trait, units: { ...a.units } }));
      const attackerWins = aS > dS;
      const ratio = attackerWins ? dS / Math.max(1, aS) : aS / Math.max(1, dS);
      const lossW = 0.08 + 0.25 * ratio; // el ganador pierde más cuanto más igualado
      const lossL = 0.35 + 0.3 * rand();
      const attLoss = applyLosses(att, attackerWins ? lossW : lossL);
      const defLoss = def.length ? applyLosses(def, attackerWins ? lossL : lossW) : Math.round(garrisonMen * (attackerWins ? 1 : lossW));
      if (!attackerWins || defLoss === garrisonMen) prov.population = Math.max(0, prov.population - (def.length ? 0 : defLoss));
      for (const a of att) a.morale = clampMorale(a.morale + (attackerWins ? 10 : moraleLoss(a)));
      for (const a of def) a.morale = clampMorale(a.morale + (attackerWins ? moraleLoss(a) : 10));
      // El perdedor se retira a donde vino o a una provincia propia vecina; si no puede, se rinde.
      const losers = attackerWins ? def : att;
      for (const a of losers) retreat(a, origin, adj, armies);
      for (const a of [...att, ...def]) {
        fought.add(a.id);
        a.hidden = false;
      }
      for (const a of losers) a.route = [];
      log.battles.push({
        province: pid,
        terrain,
        attacker: inv,
        defender: defenderId,
        attackerArmies: attBefore,
        defenderArmies: defBefore,
        attMen,
        defMen,
        attLoss,
        defLoss,
        attackerWins,
        river: !!fromRiver,
        walls: prov.buildings.walls,
        garrison: !def.length,
      });
      summary.battles.push({ province: pid, winner: attackerWins ? inv : defenderId, attacker: inv, defender: defenderId });
      if (attackerWins) defenderId = inv;
    }
  }

  // 4) Conquista: provincia ocupada solo por ejércitos de un reino que no es su dueño.
  for (const prov of st.provinces.values()) {
    const here = armies.filter((a) => a.province === prov.id && armySize(a.units) > 0);
    const owners = new Set(here.map((a) => a.countryId));
    if (owners.size !== 1) continue;
    const winner = [...owners][0];
    if (prov.countryId === winner) continue;
    const from = prov.countryId;
    prov.countryId = winner;
    prov.happiness = Math.max(0, prov.happiness - 20);
    if (from !== null) {
      const old = st.countries.get(from);
      if (old && old.capital === prov.id) {
        // La capital ha caído: se traslada a la provincia más poblada que le quede.
        const rest = [...st.provinces.values()].filter((p) => p.countryId === from).sort((a, b) => b.population - a.population);
        old.capital = rest[0]?.id ?? null;
        log.capitalsLost!.push({ country: from, province: prov.id, newCapital: old.capital });
      }
    }
    log.conquests.push({ province: prov.id, from, to: winner });
    record(winner, 'resultado', `Conquista ${prov.name}${from !== null ? ` a ${st.countries.get(from)?.name}` : ''}.`, { source: 'año', year });
    summary.conquests.push({ province: prov.id, from, to: winner });
  }
  // Ejércitos vacíos fuera.
  for (let i = armies.length - 1; i >= 0; i--) if (armySize(armies[i].units) <= 0) armies.splice(i, 1);

  // 4a) Gloria contra la amenaza, llamadas a las armas (las del año pasado sin respuesta son traición).
  log.threat!.push(...threatAfterBattles(log.battles));
  expireCalls();
  const calls = issueCalls(log.battles);

  // 4b) Espías: cada reino vigila sus tierras y sus fronteras.
  (st.data as { spotted?: unknown[] }).spotted = spotHiddenArmies(adj, rand);

  // 5) Economía: ingresos, mantenimiento y bancarrota.
  for (const c of st.countries.values()) {
    // La amenaza no paga soldadas: vive del saqueo.
    if (c.npc) continue;
    const own = [...st.provinces.values()].filter((p) => p.countryId === c.id);
    // Clima del año y bienes (los propios y los de las rutas comerciales).
    const weather = WEATHERS[weatherOf(c.id)];
    const income = own.reduce((s, p) => s + provinceIncome(p, areas.get(p.id), c), 0) * weather.income * (1 + relicGoldPct(c)) + (c.ownerId ? goodsGoldOf(c.id) : 0);
    if (weather.happiness) for (const p of own) p.happiness = Math.max(0, Math.min(100, p.happiness + weather.happiness));
    const myArmies = armies.filter((a) => a.countryId === c.id);
    if (weatherOf(c.id) === 'invierno') applyLosses(myArmies, 0.05);
    const upkeep = myArmies.reduce((s, a) => s + armyUpkeep(a), 0);
    c.treasury = Math.round((c.treasury + income - upkeep) * 10) / 10;
    log.income.set(c.id, { income: Math.round(income), upkeep: Math.round(upkeep) });
    if (c.treasury < 0) {
      // Sin paga: deserción del 15 % y moral por los suelos.
      c.treasury = 0;
      for (const a of myArmies) {
        applyLosses([a], 0.15);
        a.morale = clampMorale(a.morale - 20);
      }
      log.bankrupt.push(c.id);
    }
    if (c.capitalPenaltyTurns > 0) c.capitalPenaltyTurns--;
    if (c.ruler) c.ruler.age++;
  }

  applyWarEconomy(log);

  // 5b) Diplomacia: tributos, viajes del rey, capturas, familia y sucesión.
  applyCouncilBonuses();
  yearlyItems();
  const divineNews = yearlyDivine(rand, log);
  log.diplo = [...divineNews, ...weatherNews(), ...battleLoot(log.battles, rand), ...takeNews(), ...resolveTournaments(rand, year), ...calls, ...resolveDiplomacy(rand), ...resolveCourt(), ...courtLifeYear(), ...resolveLandTrade(), ...yearlyHonours(log)];
  log.church = resolveChurch(rand);
  // Motivos secretos: cumplidos y caducados (avisos privados).
  pushAlerts(checkMotives(log.battles, log.conquests).map((n) => ({ countries: [n.country], title: n.title, text: n.text, type: 'anio' as const })));
  log.naval = [...nav.logs, ...resolveNavalYear(rand, nav.blockaded)];

  // 6) Provincias: población, contento, revueltas.
  for (const p of st.provinces.values()) {
    const c = p.countryId !== null ? st.countries.get(p.countryId) : undefined;
    const r = simulateProvinceTurn(p, areas.get(p.id), c, rand);
    p.population = r.population;
    p.happiness = r.happiness;
    if (!c) continue;
    if (r.independence && c.capital !== p.id) {
      p.countryId = null;
      log.independences.push({ province: p.id, from: c.id });
      summary.conquests.push({ province: p.id, from: c.id, to: -1 });
    } else if (r.revolt) {
      p.population = Math.round(p.population * 0.97);
      log.revolts.push({ province: p.id, country: c.id });
    }
  }
  // La moral se recupera poco a poco si no han combatido.
  for (const a of armies) if (!fought.has(a.id)) a.morale = clampMorale(a.morale + (a.morale < 70 ? 5 : 0));

  // 7) La Gaceta, la foto del año y el año siguiente.
  log.deeds = takeDeeds();
  const gazette = buildGazette(log, st, rand);
  generateReports(log, adj);
  db.prepare('INSERT OR REPLACE INTO gazettes (year, data) VALUES (?, ?)').run(year, JSON.stringify(gazette));
  // Cada 10 años se cierra una época (con la Gaceta de este año ya guardada, para contarla también).
  const epoch = epochAtClose(year);
  if (epoch.length) {
    gazette.articles.unshift(...epoch.map((n) => ({ kind: 'chronicle' as const, title: n.title, body: n.lines, countries: n.countries })));
    db.prepare('INSERT OR REPLACE INTO gazettes (year, data) VALUES (?, ?)').run(year, JSON.stringify(gazette));
  }
  st.syncLists();
  db.prepare('INSERT OR REPLACE INTO world_history (year, data, saved_at) VALUES (?, ?, ?)').run(year, JSON.stringify(st.data), Date.now());
  const t = st.data.turn!;
  t.year = year + 1;
  t.ready = [];
  t.deadline = t.deadlineMinutes ? Date.now() + t.deadlineMinutes * 60_000 : null;
  st.data.orders = {};
  rollYearWeather(t.year, rand);
  proposeDivineActs(t.year, rand);
  generateEvents(t.year, rand);
  courtLifeNewYear();
  st.saveNow();
  return summary;
}

function sum(list: Army[]) {
  return list.reduce((s, a) => s + armySize(a.units), 0);
}

function clampMorale(m: number) {
  return Math.max(5, Math.min(100, Math.round(m)));
}

function moraleLoss(a: Army) {
  return a.general.trait === 'carismatico' ? -15 : -30;
}

/** Quita una fracción de cada tipo de tropa; devuelve los caídos. */
function applyLosses(list: Army[], frac: number): number {
  let dead = 0;
  for (const a of list) {
    for (const t of UNIT_TYPES) {
      const d = Math.round(a.units[t.id] * Math.min(1, frac));
      a.units[t.id] -= d;
      dead += d;
    }
  }
  return dead;
}

function retreat(a: Army, origin: Map<number, number>, adj: Map<number, Map<number, boolean>>, armies: Army[]) {
  const { provinces } = worldState();
  const back = origin.get(a.id);
  if (back !== undefined) {
    a.province = back;
    return;
  }
  const own = [...(adj.get(a.province)?.keys() ?? [])].find((p) => provinces.get(p)?.countryId === a.countryId);
  if (own !== undefined) a.province = own;
  else armies.splice(armies.indexOf(a), 1); // rodeado: se rinde
}

/** Los reinos con tierras en la provincia del ejército oculto o junto a ella pueden descubrirlo. */
function spotHiddenArmies(adj: Map<number, Map<number, boolean>>, rand: () => number) {
  const st = worldState();
  const out: { viewer: number; owner: number; army: string; province: number; men: number }[] = [];
  for (const a of st.data.armies!) {
    if (!a.hidden) continue;
    const here = st.provinces.get(a.province);
    const near = [a.province, ...(adj.get(a.province)?.keys() ?? [])];
    const viewers = new Set(near.map((p) => st.provinces.get(p)?.countryId).filter((x): x is number => typeof x === 'number' && x !== a.countryId));
    const t = dominantTerrain(a.province, st.provinceMap, st.terrain);
    const cover = t === Terrain.Forest || t === Terrain.Mountain || t === Terrain.Hill || t === Terrain.WoodedHills ? 0.5 : 1;
    for (const v of viewers) {
      const c = st.countries.get(v);
      const spy = c?.court?.council.find((x) => x.role === 'spymaster');
      const inside = here?.countryId === v;
      const chance = inside ? 0.8 * cover + 0.2 : (0.2 + 0.04 * (spy && spy.loyalty >= 30 ? spy.skill : 0)) * cover;
      if (rand() < chance) {
        a.hidden = false;
        out.push({ viewer: v, owner: a.countryId, army: a.name, province: a.province, men: armySize(a.units) });
        break;
      }
    }
  }
  return out;
}

export function dominantTerrain(pid: number, provinceMap: Uint16Array, terrain: Uint8Array): number {
  const count = new Map<number, number>();
  for (let i = 0; i < MAP_CELLS; i++) if (provinceMap[i] === pid) count.set(terrain[i], (count.get(terrain[i]) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? Terrain.Plains;
}

/** Al empezar la partida, el año vuelve al inicial y se borran órdenes viejas. */
export function resetTurns() {
  const st = worldState();
  // Partida nueva: fuera las Gacetas, las fotos anuales y las cartas de la anterior.
  db.exec('DELETE FROM gazettes; DELETE FROM world_history;');
  try {
    db.exec('DELETE FROM chat;');
  } catch {
    /* la tabla de cartas se crea al cargar la diplomacia */
  }
  st.data.armies = [];
  resetNaval();
  clearSquare();
  resetLore();
  (st.data as { diplomacy?: unknown }).diplomacy = { treaties: [], proposals: [], relations: {} };
  const mins = st.data.turn?.deadlineMinutes || 1440;
  st.data.turn = { year: START_YEAR, ready: [], deadline: Date.now() + mins * 60_000, deadlineMinutes: mins };
  st.data.orders = {};
  generateEvents(START_YEAR, rng(Date.now() & 0x7fffffff));
  // Los regimientos y mercenarios de la historia de cada reino entran en el mapa,
  // y cada reino recibe su lote de inicio (oro, flota, edificios y objetos).
  spawnLoreArmies();
  for (const c of st.countries.values()) {
    delete c.startKit;
    delete c.spyAllUntil;
    delete c.freeHiddenUntil;
    c.inventory = [];
  }
  grantStartKits();
  st.save();
}

void TERRAINS;
