// Registro de actividad: todo lo que hace cada reino, con fecha y hora, en
// vivo (no solo al cerrar el año). Lo ve el admin en la Mesa (📜 Registro).
// Cada acción de un rey se describe en una línea legible: órdenes (reclutar,
// marchar, licenciar…), acción del año, sucesos, diplomacia, fe, cambios del
// reino, espías y lo que resuelve la Mesa al cerrar el año.
import { EVENTS, OBJECTIVE_KINDS, TREATY_KINDS, type ActivityEntry, type ActivityKind, type Orders, type PublicUser } from '@risk/shared';
import { db } from './db.js';
import { worldState } from './world.js';

db.exec(`CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, year INTEGER NOT NULL,
  country INTEGER, who TEXT, kind TEXT NOT NULL, text TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'web')`);
db.exec('CREATE INDEX IF NOT EXISTS activity_at ON activity_log (at)');
// Texto completo (cartas privadas): solo lo ve el admin en la Mesa.
if (!(db.prepare("SELECT name FROM pragma_table_info('activity_log') WHERE name = 'detail'").get())) db.exec('ALTER TABLE activity_log ADD COLUMN detail TEXT');

const ins = db.prepare('INSERT INTO activity_log (at, year, country, who, kind, text, source, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
const year = () => worldState().data.turn?.year ?? 0;
const cname = (id: unknown) => (typeof id === 'number' ? worldState().countries.get(id)?.name : undefined) ?? '¿?';
const pname = (id: unknown) => (typeof id === 'number' ? worldState().provinces.get(id)?.name : undefined) ?? '¿?';
const aname = (id: number) => worldState().data.armies?.find((a) => a.id === id)?.name ?? `ejército #${id}`;
const clip = (s: unknown, n = 160) => {
  const t = typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '';
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const UNIT: Record<string, string> = { levies: 'levas', infantry: 'infantería', cavalry: 'caballería', artillery: 'artillería' };

/** Apunta una línea en el registro. */
export function record(country: number | null, kind: ActivityKind, text: string, opts: { who?: string; source?: 'web' | 'discord' | 'año' | 'copia'; at?: number; year?: number; detail?: string } = {}) {
  ins.run(opts.at ?? Date.now(), opts.year ?? year(), country, opts.who ?? null, kind, text.slice(0, 1000), opts.source ?? 'web', opts.detail ?? null);
}

function myCountry(user: PublicUser): number | null {
  return [...worldState().countries.values()].find((c) => c.ownerId === user.id)?.id ?? null;
}

/** Qué ha cambiado en las órdenes de ejército (para no apuntar la lista entera cada vez). */
export function describeOrders(before: Orders, after: Orders): string[] {
  const out: string[] = [];
  const dis0 = new Set(before.disband);
  const dis1 = new Set(after.disband);
  for (const id of dis1) if (!dis0.has(id)) out.push(`marca LICENCIAR ${aname(id)} (#${id})`);
  for (const id of dis0) if (!dis1.has(id)) out.push(`desmarca licenciar ${aname(id)} (#${id})`);
  const rk = (r: Orders['recruit'][number]) => `${r.amount} de ${UNIT[r.type] ?? r.type} en ${pname(r.province)}`;
  const rec0 = before.recruit.map(rk);
  const rec1 = after.recruit.map(rk);
  for (const r of rec1) if (!rec0.includes(r)) out.push(`recluta ${r}`);
  for (const r of rec0) if (!rec1.includes(r)) out.push(`quita la recluta de ${r}`);
  const mk = (m: Orders['moves'][number]) => `${m.armyId}>${m.to}>${m.hidden ? 1 : 0}`;
  const mv0 = new Map(before.moves.map((m) => [m.armyId, mk(m)]));
  for (const m of after.moves) {
    if (mv0.get(m.armyId) === mk(m)) continue;
    out.push(`${aname(m.armyId)} marcha hacia ${pname(m.to)}${m.hidden ? ' (oculta)' : ''}`);
  }
  for (const m of before.moves) if (!after.moves.some((x) => x.armyId === m.armyId)) out.push(`${aname(m.armyId)} se detiene`);
  const sh = (o: Orders) => (o.ships ?? []).map((s) => `${s.amount} ${s.type} en ${pname(s.province)}`);
  for (const s of sh(after)) if (!sh(before).includes(s)) out.push(`encarga barcos: ${s}`);
  const fm = (o: Orders) => (o.fleetMoves ?? []).map((f) => JSON.stringify(f));
  if (fm(after).some((x) => !fm(before).includes(x))) out.push('da órdenes a sus flotas');
  const em = (o: Orders) => (o.embark ?? []).map((e) => JSON.stringify(e));
  if (em(after).some((x) => !em(before).includes(x))) out.push('embarca tropas');
  const ld = (o: Orders) => (o.land ?? []).map((e) => JSON.stringify(e));
  if (ld(after).some((x) => !ld(before).includes(x))) out.push('ordena un desembarco');
  return out;
}

/**
 * Describe una acción de un rey que ha salido bien. `before` lleva lo que hace
 * falta saber de antes (las órdenes previas, el nombre antiguo…).
 */
export function logAction(user: PublicUser, event: string, p: Record<string, unknown> | undefined, before?: unknown) {
  const c = myCountry(user);
  const st = worldState();
  const who = user.username;
  const r = (kind: ActivityKind, text: string, country = c) => record(country, kind, text, { who });
  const arg = p ?? {};
  switch (event) {
    case 'turn:setOrders': {
      const lines = describeOrders(before as Orders, (st.data.orders?.[c ?? -1] as Orders | undefined) ?? (before as Orders));
      if (lines.length) r('ordenes', lines.join('; '));
      return;
    }
    case 'turn:ready':
      return r('turno', arg.ready ? 'pulsa «Listo» para pasar el año' : 'quita el «Listo»');
    case 'events:choose': {
      const ev = (st.data as { events?: { uid: number; def: string; labels?: Record<string, string> }[] }).events?.find((e) => e.uid === arg.uid);
      const def = ev ? EVENTS.find((d) => d.id === ev.def) : undefined;
      const label = ev?.labels?.[String(arg.option)] ?? def?.options.find((o) => o.id === arg.option)?.label ?? String(arg.option);
      return r('suceso', `elige en «${def?.title.replace(/\{[^}]+\}/g, '…') ?? 'un suceso'}»: ${label}`);
    }
    case 'action:set':
      return r('accion', `${before ? 'cambia' : 'escribe'} su acción del año: «${clip(arg.title, 90)}» — ${clip(arg.text, 300)}`);
    case 'diplo:propose':
      return r('diplomacia', `propone a ${cname(arg.to)}: ${TREATY_KINDS[arg.kind as keyof typeof TREATY_KINDS]?.name ?? arg.kind}${arg.gold ? ` (${arg.gold} oro/año)` : ''}${arg.mediated ? ' (con mediación de su fe)' : ''}`);
    case 'diplo:answer':
      return r('diplomacia', `${arg.accept ? 'acepta' : 'rechaza'} ${before ?? 'una propuesta'}`);
    case 'diplo:break':
      return r('diplomacia', `rompe ${before ?? 'un pacto'}`);
    case 'festival:hold':
      return r('reino', `celebra un festival${Array.isArray(arg.guests) && arg.guests.length ? ` con ${arg.guests.map(cname).join(', ')}` : ''}`);
    case 'king:travel':
      return r('reino', `el rey viaja a ${pname(arg.to)}`);
    case 'king:release':
      return r('diplomacia', `libera al rey de ${cname(arg.country)}`);
    case 'church:answer':
      return r('fe', `${arg.pay ? 'paga' : 'se niega a pagar'} lo que pide su fe`);
    case 'church:denounce':
      return r('fe', `denuncia a ${cname(arg.target)} ante su fe`);
    case 'church:mediate':
      return r('fe', `pide a su fe que medie la paz con ${cname(arg.target)}`);
    case 'coalition:create':
      return r('diplomacia', `funda la coalición «${clip(arg.name, 60)}» contra ${arg.against === 'threat' ? 'la amenaza exterior' : cname(arg.against)}`);
    case 'coalition:invite':
      return r('diplomacia', `invita a ${cname(arg.country)} a su coalición`);
    case 'coalition:answer':
      return r('diplomacia', `${arg.accept ? 'entra en' : 'rechaza'} una coalición`);
    case 'coalition:leave':
      return r('diplomacia', 'abandona una coalición');
    case 'call:answer':
      return r('diplomacia', `${arg.accept ? 'ACUDE a' : 'SE NIEGA a'} una llamada a las armas`);
    case 'court:dismiss':
      return r('reino', 'destituye a un consejero');
    case 'province:buildRoad':
      return r('reino', `paga un camino de ${pname(arg.from)} a ${pname(arg.to)}`);
    case 'province:build':
      return r('reino', `construye ${String(arg.building)} en ${pname(arg.id)}`);
    case 'items:buy':
      return r('reino', `compra al mercader: ${String(arg.id)}`);
    case 'items:sell':
      return r('reino', 'vende un objeto');
    case 'items:gift':
      return r('diplomacia', `regala un objeto a ${cname(arg.to)}`);
    case 'items:equip':
      return r('ordenes', 'equipa un arma a un ejército');
    case 'items:use':
      return r('espias', `usa ${before ?? 'un objeto'}${typeof arg.target === 'number' ? ` sobre ${cname(arg.target)}` : ''}`);
    case 'country:update': {
      const changes = Object.keys(arg).filter((k) => k !== 'id');
      const country = typeof arg.id === 'number' ? arg.id : c;
      return r('reino', `cambia ${changes.map((k) => ({ name: `el nombre a «${clip(arg.name, 40)}»`, flag: 'la bandera', color: 'el color', capital: `la capital a ${pname(arg.capital)}`, culture: 'la cultura', religion: `la religión a ${String(arg.religion)}` })[k] ?? k).join(', ')}`, country);
    }
    case 'ruler:update':
      return r('reino', 'retoca a su rey (retrato, rasgos o familia)');
    case 'country:found':
      return r('reino', `funda su reino${arg.name ? ` «${clip(arg.name, 40)}»` : ''}`);
    case 'province:rename':
      return r('reino', `renombra ${pname(arg.id)}${arg.name ? ` a «${clip(arg.name, 40)}»` : ''}${arg.city ? ` (ciudad «${clip(arg.city, 40)}»)` : ''}`);
    case 'chat:send':
      return record(c, 'diplomacia', `escribe una carta privada a ${cname(arg.to)}`, { who, detail: typeof arg.text === 'string' ? arg.text.slice(0, 2000) : undefined });
    case 'square:post':
      return r('diplomacia', `habla en la plaza: «${clip(arg.text, 200)}»`);
  }
}

/** Lo que resuelve la Mesa al cerrar el año (efectos de cada acción). */
export function logYearResults(y: number, lines: { country: number; text: string; kind: ActivityKind }[]) {
  const at = Date.now();
  for (const l of lines) record(l.country, l.kind, l.text, { source: 'año', at, year: y });
}

/** Para la Mesa: todo, lo más nuevo primero (hasta 3000 líneas). */
export function activityList(): ActivityEntry[] {
  return (db.prepare('SELECT id, at, year, country, who, kind, text, source, detail FROM activity_log ORDER BY at DESC, id DESC LIMIT 3000').all() as (ActivityEntry & { detail: string | null })[]).map(({ detail, ...e }) => ({ ...e, ...(detail ? { detail } : {}), countryName: e.country !== null ? cname(e.country) : 'Todos' }));
}

export const ACTIVITY_MOTIVE_NAMES = OBJECTIVE_KINDS;

// --- Reconstrucción de lo que pasó antes de que existiera el registro ---

import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { config } from './config.js';

/**
 * Si el registro está vacío, se rehace lo que se pueda: las órdenes que se ven
 * en cada copia de seguridad (con la hora de la copia), las órdenes finales de
 * cada año cerrado, las elecciones de sucesos (con su hora), las acciones del
 * año y lo que resolvió la Mesa, y los pactos de la Gaceta.
 */
export function backfillActivity() {
  if ((db.prepare('SELECT COUNT(*) AS n FROM activity_log').get() as { n: number }).n > 0) return;
  const rows: { at: number; year: number; country: number | null; kind: ActivityKind; text: string; source: string }[] = [];
  const names = new Map<number, string>();
  const st = worldState();
  for (const a of st.data.armies ?? []) names.set(a.id, a.name);
  // Copias de seguridad, de la más antigua a la más nueva.
  const dir = path.join(path.dirname(config.databasePath), 'copias');
  const files: string[] = [];
  const walk = (d: string) => {
    if (!fs.existsSync(d)) return;
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (p.endsWith('.db')) files.push(p);
    }
  };
  walk(dir);
  files.sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs);
  const snaps: { at: number; year: number; orders: Record<string, Orders>; started: boolean }[] = [];
  for (const f of files) {
    try {
      const bdb = new Database(f, { readonly: true, fileMustExist: true });
      const w = JSON.parse((bdb.prepare('SELECT data FROM world').get() as { data: string }).data);
      bdb.close();
      for (const a of w.armies ?? []) if (!names.has(a.id)) names.set(a.id, a.name);
      snaps.push({ at: fs.statSync(f).mtimeMs, year: w.turn?.year ?? 0, orders: w.orders ?? {}, started: !!w.meta?.started });
    } catch {
      /* copia ilegible: se salta */
    }
  }
  const hist = db.prepare('SELECT year, data, saved_at FROM world_history ORDER BY year').all() as { year: number; data: string; saved_at: number }[];
  const histSnaps = hist.map((h) => {
    const d = JSON.parse(h.data);
    for (const a of d.armies ?? []) if (!names.has(a.id)) names.set(a.id, a.name);
    return { at: h.saved_at - 1, year: h.year, orders: (d.orders ?? {}) as Record<string, Orders>, started: true, final: true };
  });
  const nameOf = (id: number) => names.get(id) ?? `ejército #${id}`;
  const describe = (before: Orders, after: Orders) => {
    const saved = st.data.armies;
    // describeOrders busca los nombres en los ejércitos actuales: se le dan todos los conocidos.
    (st.data as { armies?: unknown }).armies = [...names].map(([id, name]) => ({ id, name }));
    try {
      return describeOrders(before, after);
    } finally {
      (st.data as { armies?: unknown }).armies = saved;
    }
  };
  const empty: Orders = { recruit: [], moves: [], disband: [] };
  const all = [...snaps.map((s) => ({ ...s, final: false })), ...histSnaps].sort((a, b) => a.at - b.at);
  const last = new Map<string, Orders>();
  let lastYear = -1;
  for (const s of all) {
    if (!s.started) continue;
    if (s.year !== lastYear) last.clear();
    lastYear = s.year;
    for (const [cid, o] of Object.entries(s.orders)) {
      const lines = describe(last.get(cid) ?? empty, { ...empty, ...o });
      last.set(cid, { ...empty, ...o });
      if (lines.length) rows.push({ at: s.at, year: s.year, country: Number(cid), kind: 'ordenes', text: `${lines.join('; ')} ${s.final ? '(órdenes finales al cerrar el año)' : `(visto en la copia de seguridad de las ${new Date(s.at).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' })}; pudo hacerse antes)`}`, source: 'copia' });
    }
    if (s.final) last.clear();
  }
  void nameOf;
  // Elecciones de sucesos y su resultado.
  const closeAt = new Map(hist.map((h) => [h.year, h.saved_at]));
  for (const r of db.prepare('SELECT data FROM event_log').all() as { data: string }[]) {
    const e = JSON.parse(r.data) as { year: number; country: number | null; title: string; choice: string; auto: boolean; chosenAt?: number; via?: string; options: { id: string; label: string }[] };
    const label = e.options.find((o) => o.id === e.choice)?.label ?? e.choice;
    if (e.chosenAt) rows.push({ at: e.chosenAt, year: e.year, country: e.country, kind: 'suceso', text: `elige en «${e.title}»: ${label}${e.via === 'discord' ? ' (desde Discord)' : ''}`, source: 'copia' });
    rows.push({ at: closeAt.get(e.year) ?? Date.now(), year: e.year, country: e.country, kind: 'resultado', text: `Suceso «${e.title}»: se aplica «${label}»${e.auto ? ' (no eligió: lo decidió la corte)' : ''}.`, source: 'copia' });
  }
  // Acciones del año y lo que resolvió la Mesa.
  for (const r of db.prepare('SELECT country, year, data FROM turn_actions').all() as { country: number; year: number; data: string }[]) {
    const a = JSON.parse(r.data) as { title: string; text: string; result?: { effectsText: string[]; appliedAt: number } | null; published?: boolean; annulled?: boolean };
    const t = closeAt.get(r.year);
    rows.push({ at: (t ?? Date.now()) - 2, year: r.year, country: r.country, kind: 'accion', text: `acción del año: «${clip(a.title, 90)}» — ${clip(a.text, 300)} (hora exacta desconocida)`, source: 'copia' });
    if (a.published && a.result) rows.push({ at: a.result.appliedAt || t || Date.now(), year: r.year, country: r.country, kind: 'resultado', text: a.annulled ? `La Mesa anula «${a.title}».` : `La Mesa resuelve «${a.title}»: ${a.result.effectsText.join(' ') || 'sin efectos'}`, source: 'copia' });
  }
  // Pactos firmados (de la Gaceta).
  for (const g of db.prepare('SELECT year, data FROM gazettes').all() as { year: number; data: string }[]) {
    for (const art of JSON.parse(g.data).articles ?? []) {
      if (art.kind === 'event' && /pacto|firman|rompe|coalici/i.test(art.title)) rows.push({ at: (closeAt.get(g.year) ?? Date.now()) - 1, year: g.year, country: null, kind: 'diplomacia', text: `${art.title}: ${clip(art.body.join(' '), 250)}`, source: 'copia' });
    }
  }
  const tx = db.transaction(() => {
    for (const r of rows.sort((a, b) => a.at - b.at)) ins.run(Math.round(r.at), r.year, r.country, null, r.kind, r.text, r.source, null);
  });
  tx();
  console.log(`[registro] Reconstruidas ${rows.length} líneas de actividad de copias, historia y Gaceta.`);
}

/**
 * Cartas privadas ya guardadas: cada una queda en el registro con su texto
 * (se completa la línea si ya estaba apuntada sin texto). Se puede llamar
 * siempre: no duplica.
 */
export function importLetters() {
  const letters = db.prepare('SELECT id, a, b, sender, text, at FROM chat ORDER BY at').all() as { id: number; a: number; b: number; sender: number; text: string; at: number }[];
  const find = db.prepare("SELECT id, detail FROM activity_log WHERE country = ? AND kind = 'diplomacia' AND text = ? AND at BETWEEN ? AND ? LIMIT 1");
  const fill = db.prepare('UPDATE activity_log SET detail = ? WHERE id = ?');
  const yearAt = (at: number) => {
    const rows = db.prepare('SELECT year, saved_at FROM world_history ORDER BY year').all() as { year: number; saved_at: number }[];
    for (const r of rows) if (at <= r.saved_at) return r.year;
    return year();
  };
  let added = 0;
  const tx = db.transaction(() => {
    for (const l of letters) {
      const to = l.sender === l.a ? l.b : l.a;
      const text = `escribe una carta privada a ${cname(to)}`;
      const row = find.get(l.sender, text, l.at - 10_000, l.at + 10_000) as { id: number; detail: string | null } | undefined;
      if (row) {
        if (!row.detail) fill.run(l.text, row.id);
        continue;
      }
      ins.run(l.at, yearAt(l.at), l.sender, null, 'diplomacia', text, 'copia', l.text);
      added++;
    }
  });
  tx();
  if (added) console.log(`[registro] ${added} cartas privadas añadidas al registro.`);
}
