// Bot de Discord (con DISCORD_BOT_TOKEN en .env). Escribe a cada rey por
// mensaje privado, en nombre de su canciller y con la bandera del reino:
//   - al empezar cada año: el despacho del Máster, la carta del espía, la
//     Gaceta, las alarmas (ataques y tropas enemigas en la frontera) y los
//     sucesos por decidir, con botones para decidirlos desde Discord;
//   - antes del plazo (24 h, 2 h y 10 min), solo a quien le falta algo;
//   - cartas y propuestas de pactos de otros reyes.
// Al admin le manda, con el aviso de 2 h, quién falta por escribir su acción.
// Publica la Gaceta, los comunicados globales y las guerras y paces en un
// canal público (el que elija el admin en la web, o RB_DISCORD_CHANNEL).
// Comandos de barra: /reino, /gaceta, /accion (con formulario) y /avisos; y
// por mensaje privado: estado, turno, gaceta, listo, avisos on/off, ayuda.
// Usa la API de Discord directamente (REST + pasarela WebSocket), sin dependencias.
import { armySize, EVENTS, TREATY_KINDS, WEATHERS, type ChatMessage, type Country, type TreatyKind, type TurnSummary } from '@risk/shared';
import { config } from './config.js';
import { db } from './db.js';
import { worldState } from './world.js';
import { allReady, getGazette, provinceAdjacency, setReady } from './turns.js';
import { getReport, publishedAction, readAction, setAction } from './lore.js';
import { goodsGoldOf, weatherOf } from './gm.js';
import { chooseOption, currentEvents } from './events.js';
import { takeAlerts } from './powers.js';
import { record } from './activity.js';

/** Lo que un rey hace desde Discord también va al registro de la Mesa. */
function fromDiscord(userId: string, kind: Parameters<typeof record>[1], text: string) {
  try {
    const c = [...worldState().countries.values()].find((x) => x.ownerId === userId);
    record(c?.id ?? null, kind, text, { source: 'discord', who: userId });
  } catch {
    /* */
  }
}
import { courtOf } from './court.js';
import { atWarWith, relation } from './diplomacy.js';

const TOKEN = process.env.DISCORD_BOT_TOKEN?.trim() || '';
const API = 'https://discord.com/api/v10';
const GOLD = 0xc9921e;
const RED = 0x8a1f2b;
const BLUE = 0x3a5f8a;

db.exec(`
  CREATE TABLE IF NOT EXISTS notify_prefs (user_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS notify_types (user_id TEXT NOT NULL, type TEXT NOT NULL, enabled INTEGER NOT NULL, PRIMARY KEY (user_id, type));
  CREATE TABLE IF NOT EXISTS bot_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);

/** Tipos de aviso que cada rey puede apagar por separado. */
export const NOTIFY_TYPES = {
  anio: 'Año nuevo (despacho, espía, Gaceta y sucesos)',
  plazo: 'Recordatorios del plazo',
  alarma: 'Alarmas: ataques y tropas enemigas en tu frontera',
  cartas: 'Cartas de otros reyes',
  pactos: 'Propuestas de pactos',
} as const;
export type NotifyType = keyof typeof NOTIFY_TYPES;

/** Dirección para jugar: la página fija de GitHub Pages si la hay; si no, la del túnel. */
function playUrl(): string {
  if (process.env.PLAY_URL) return process.env.PLAY_URL;
  const r = config.discord.redirectUri;
  const m = r.match(/^(https:\/\/[^/]+\.github\.io\/[^/]+\/)/);
  return m ? m[1] : config.publicUrl;
}

/** Imagen de la bandera de un reino (la sirve el propio servidor por el túnel). */
function flagUrl(c: Country): string {
  let h = 0;
  for (const ch of c.flag) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return `${config.publicUrl}/api/flag/${c.id}.png?v=${(h >>> 0).toString(36)}`;
}

export function botReady(): boolean {
  return !!TOKEN && gatewayUp;
}

export function isEnabled(userId: string): boolean {
  const row = db.prepare('SELECT enabled FROM notify_prefs WHERE user_id = ?').get(userId) as { enabled: number } | undefined;
  return row ? row.enabled === 1 : true;
}

export function setEnabled(userId: string, enabled: boolean) {
  db.prepare('INSERT OR REPLACE INTO notify_prefs (user_id, enabled) VALUES (?, ?)').run(userId, enabled ? 1 : 0);
}

export function typeEnabled(userId: string, type: NotifyType): boolean {
  if (!isEnabled(userId)) return false;
  const row = db.prepare('SELECT enabled FROM notify_types WHERE user_id = ? AND type = ?').get(userId, type) as { enabled: number } | undefined;
  return row ? row.enabled === 1 : true;
}

export function notifyPrefs(userId: string): Record<NotifyType, boolean> {
  const out = {} as Record<NotifyType, boolean>;
  for (const t of Object.keys(NOTIFY_TYPES) as NotifyType[]) {
    const row = db.prepare('SELECT enabled FROM notify_types WHERE user_id = ? AND type = ?').get(userId, t) as { enabled: number } | undefined;
    out[t] = row ? row.enabled === 1 : true;
  }
  return out;
}

export function setTypeEnabled(userId: string, type: unknown, enabled: boolean) {
  if (typeof type !== 'string' || !(type in NOTIFY_TYPES)) throw new Error('Tipo de aviso no válido.');
  db.prepare('INSERT OR REPLACE INTO notify_types (user_id, type, enabled) VALUES (?, ?, ?)').run(userId, type, enabled ? 1 : 0);
}

/** Canal público donde se publica la Gaceta (lo elige el admin; si no, RB_DISCORD_CHANNEL). */
export function publicChannel(): string {
  const row = db.prepare("SELECT value FROM bot_settings WHERE key = 'channel'").get() as { value: string } | undefined;
  return row?.value || process.env.RB_DISCORD_CHANNEL?.trim() || '';
}

export function setPublicChannel(id: unknown) {
  const v = typeof id === 'string' ? id.trim() : '';
  if (v && !/^\d{15,22}$/.test(v)) throw new Error('El ID del canal son solo números (actívalo con el modo desarrollador de Discord: clic derecho en el canal → Copiar ID).');
  db.prepare("INSERT OR REPLACE INTO bot_settings (key, value) VALUES ('channel', ?)").run(v);
}

/** Lo llama el módulo de tiempo real para avisar a la web cuando algo cambia desde Discord. */
let onChange: (what: 'events' | 'turn' | 'actions') => void = () => {};
export function setOnChange(fn: typeof onChange) {
  onChange = fn;
}

// --- REST ---

async function api(method: string, path: string, body?: unknown): Promise<unknown> {
  for (let tries = 0; tries < 3; tries++) {
    const res = await fetch(API + path, {
      method,
      headers: { Authorization: `Bot ${TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'DiscordBot (risk-baroque, 1.0)' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429) {
      const j = (await res.json().catch(() => ({}))) as { retry_after?: number };
      await new Promise((r) => setTimeout(r, Math.ceil((j.retry_after ?? 1) * 1000)));
      continue;
    }
    if (!res.ok) throw new Error(`Discord ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res.status === 204 ? null : res.json();
  }
  throw new Error('Discord: demasiados reintentos');
}

const dmChannels = new Map<string, string>();
async function dmChannel(userId: string): Promise<string> {
  const c = dmChannels.get(userId);
  if (c) return c;
  const ch = (await api('POST', '/users/@me/channels', { recipient_id: userId })) as { id: string };
  dmChannels.set(userId, ch.id);
  return ch.id;
}

interface Embed {
  title?: string;
  description?: string;
  color?: number;
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: { text: string };
  author?: { name: string; icon_url?: string };
  thumbnail?: { url: string };
}

type Component = Record<string, unknown>;

function linkRow(extra: { label: string; path: string }[] = []): Component {
  const base = playUrl();
  return { type: 1, components: [{ label: 'Abrir Risk Baroque', path: '' }, ...extra].map((b) => ({ type: 2, style: 5, label: b.label, url: base + b.path })) };
}

/** El canciller del reino firma los mensajes, con la bandera como miniatura. */
function signed(c: Country | undefined, e: Embed): Embed {
  if (!c) return { author: { name: '⚜ Risk Baroque' }, ...e };
  const ch = courtOf(c).council.find((x) => x.role === 'chancellor');
  return { author: { name: ch ? `${ch.name}, canciller de ${c.name}` : `La cancillería de ${c.name}` }, thumbnail: { url: flagUrl(c) }, ...e };
}

/** Cola: los mensajes salen de uno en uno para no saturar a Discord. */
let queue = Promise.resolve();
function post(channel: () => Promise<string>, payload: Record<string, unknown>) {
  queue = queue
    .then(async () => {
      await api('POST', `/channels/${await channel()}/messages`, payload);
      await new Promise((r) => setTimeout(r, 400));
    })
    .catch((err) => console.warn('[discord] No se pudo enviar:', (err as Error).message));
}

function dm(userId: string, type: NotifyType | 'admin', embeds: Embed[], opts: { ping?: boolean; rows?: Component[] } = {}) {
  if (!TOKEN) return;
  if (type === 'admin' ? !isEnabled(userId) : !typeEnabled(userId, type)) return;
  const ping = opts.ping ?? true;
  post(() => dmChannel(userId), {
    content: ping ? `<@${userId}>` : undefined,
    embeds: embeds.slice(0, 10).map((e) => ({ color: GOLD, ...e })),
    components: [...(opts.rows ?? []), linkRow()].slice(0, 5),
    allowed_mentions: { users: [userId] },
  });
}

// --- estado del reino ---

function kingdomOf(userId: string) {
  return [...worldState().countries.values()].find((c) => c.ownerId === userId);
}

const fmt = new Intl.NumberFormat('es-ES');
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function statusFields(userId: string): { name: string; value: string; inline?: boolean }[] {
  const st = worldState();
  const c = kingdomOf(userId);
  if (!c) return [{ name: 'Sin reino', value: 'Todavía no tienes reino. Apúntate al sorteo en la web.' }];
  const year = st.data.turn!.year;
  const own = [...st.provinces.values()].filter((p) => p.countryId === c.id).length;
  const men = (st.data.armies ?? []).filter((a) => a.countryId === c.id).reduce((s, a) => s + armySize(a.units), 0);
  const w = WEATHERS[weatherOf(c.id)];
  const pend = pendingEvents(c).length;
  return [
    { name: '💰 Tesoro', value: `${fmt.format(Math.floor(c.treasury))} oro (+${goodsGoldOf(c.id)} de bienes)`, inline: true },
    { name: '⚔ Tropas', value: `${fmt.format(men)} hombres`, inline: true },
    { name: '🏰 Provincias', value: String(own), inline: true },
    { name: `${w.icon} Clima`, value: w.name, inline: true },
    { name: '✍ Acción del turno', value: readAction(c.id, year) ? 'Enviada ✅' : 'Sin escribir ❌', inline: true },
    { name: '⏳ Listo', value: st.data.turn!.ready.includes(c.id) ? 'Sí ✅' : 'No ❌', inline: true },
    ...(pend ? [{ name: '📜 Sucesos', value: `${pend} por decidir` }] : []),
    ...(st.data.turn!.deadline ? [{ name: '⌛ Plazo', value: `<t:${Math.floor(st.data.turn!.deadline / 1000)}:R>` }] : []),
  ];
}

function pendingEvents(c: Country) {
  return currentEvents().filter((e) => e.countryId === c.id && !e.choice && EVENTS.find((d) => d.id === e.def)?.scope === 'country');
}

/** Lo que le falta al rey este año. */
function missing(c: Country): string[] {
  const st = worldState();
  const out: string[] = [];
  if (!readAction(c.id, st.data.turn!.year)) out.push('✍ escribir tu **acción del turno** (en la web o con `/accion`)');
  const n = pendingEvents(c).length;
  if (n) out.push(`📜 decidir ${n} suceso${n > 1 ? 's' : ''}`);
  if (!st.data.turn!.ready.includes(c.id)) out.push('⏳ pulsar **Pasar el año** (o contestarme «listo»)');
  return out;
}

/** Botones para decidir los sucesos del reino desde Discord (una fila por suceso, como mucho 3). */
function eventRows(c: Country): Component[] {
  return pendingEvents(c)
    .slice(0, 3)
    .map((e) => {
      const def = EVENTS.find((d) => d.id === e.def)!;
      return { type: 1, components: def.options.slice(0, 5).map((o) => ({ type: 2, style: 2, label: clip(e.labels?.[o.id] ?? o.label, 78), custom_id: `ev:${e.uid}:${o.id}` })) };
    });
}

function fillEvent(text: string, c: Country, provinceId: number | null) {
  const p = provinceId !== null ? worldState().provinces.get(provinceId)?.name ?? 'la provincia' : 'la provincia';
  return text.replaceAll('{reino}', c.name).replaceAll('{rey}', c.ruler ? `${c.ruler.title.toLowerCase()} ${c.ruler.name}` : 'el gobierno').replaceAll('{provincia}', p);
}

// --- avisos ---

/** Tropas enemigas (en guerra o con mala relación) en las tierras del rey o junto a su frontera. */
function borderThreats(c: Country): string[] {
  const st = worldState();
  const adj = provinceAdjacency();
  const own = new Set([...st.provinces.values()].filter((p) => p.countryId === c.id).map((p) => p.id));
  const near = new Set<number>();
  for (const p of own) for (const q of adj.get(p)?.keys() ?? []) if (!own.has(q)) near.add(q);
  const wars = new Set(atWarWith(c.id));
  const by = new Map<number, { men: number; where: Set<number> }>();
  for (const a of st.data.armies ?? []) {
    if (a.countryId === c.id || a.hidden || !(own.has(a.province) || near.has(a.province))) continue;
    if (!wars.has(a.countryId) && relation(c.id, a.countryId) > -20) continue;
    const v = by.get(a.countryId) ?? { men: 0, where: new Set<number>() };
    v.men += armySize(a.units);
    v.where.add(a.province);
    by.set(a.countryId, v);
  }
  return [...by].map(([id, v]) => {
    const inside = [...v.where].some((p) => own.has(p));
    return `${inside ? '🔥' : '⚠'} **${st.countries.get(id)?.name ?? '?'}**: unos ${fmt.format(Math.round(v.men / 500) * 500 || v.men)} hombres ${inside ? 'dentro de tus tierras' : 'junto a tu frontera'}, en ${[...v.where].map((p) => st.provinces.get(p)?.name).join(', ')}.`;
  });
}

/** Año nuevo: a cada rey, su despacho completo; y la Gaceta al canal público. */
export function yearResolved(s: TurnSummary) {
  if (!TOKEN) return;
  for (const c of worldState().countries.values()) {
    if (!c.ownerId) continue;
    dm(c.ownerId, 'anio', yearEmbeds(c, s), { rows: eventRows(c) });
    // Alarma aparte (aunque tenga apagado el despacho).
    const threats = borderThreats(c);
    if (threats.length) dm(c.ownerId, 'alarma', [signed(c, { title: '🚨 Alarma en la frontera', description: threats.join('\n'), color: RED })]);
  }
  // Avisos de los poderes: la amenaza exterior y los motivos secretos (cada uno al suyo).
  for (const a of takeAlerts()) {
    for (const id of a.countries) {
      const c = worldState().countries.get(id);
      if (c?.ownerId) dm(c.ownerId, a.type, [signed(c, { title: a.title, description: clip(a.text, 1800), ...(a.type === 'alarma' ? { color: RED } : {}) })]);
    }
  }
  publishGazette(s.year);
}

/** Vista previa del despacho de año nuevo de un reino, para el admin. */
export function previewYear(userId: string, countryId: number) {
  const st = worldState();
  const c = st.countries.get(countryId);
  if (!c) return;
  dm(userId, 'admin', yearEmbeds(c, { year: st.data.turn!.year - 1, battles: [], conquests: [] }), { rows: eventRows(c) });
  const threats = borderThreats(c);
  if (threats.length) dm(userId, 'admin', [signed(c, { title: '🚨 Alarma en la frontera', description: threats.join('\n'), color: RED })]);
}

/** El despacho de año nuevo de un reino: carta del canciller, Máster, espía, Gaceta y sucesos. */
function yearEmbeds(c: Country, s: TurnSummary): Embed[] {
  const st = worldState();
  const name = (id: number | null) => (id === null || id < 0 ? 'nadie' : st.countries.get(id)?.name ?? '?');
  const pname = (id: number) => st.provinces.get(id)?.name ?? '?';
  const g = getGazette(s.year);
  {
    const lines: string[] = [];
    for (const b of s.battles.filter((b) => b.attacker === c.id || b.defender === c.id)) {
      const won = b.winner === c.id;
      lines.push(`${won ? '🏆' : '💀'} Batalla en **${pname(b.province)}** contra ${name(b.attacker === c.id ? b.defender : b.attacker)}: ${won ? 'victoria' : 'derrota'}.`);
    }
    for (const q of s.conquests.filter((q) => q.from === c.id || q.to === c.id)) {
      lines.push(q.to === c.id ? `🚩 Conquistáis **${pname(q.province)}**.` : `🔥 Perdéis **${pname(q.province)}** a manos de ${name(q.to)}.`);
    }
    const king = c.ruler ? `${c.ruler.title === 'Reina' ? 'Majestad' : 'Majestad'}` : 'Señor';
    const embeds: Embed[] = [];
    // 1) La carta del canciller.
    embeds.push(
      signed(c, {
        title: `📜 Año de Gracia ${s.year + 1}`,
        description: `${king}: ha terminado el año ${s.year}.${lines.length ? '\n\n' + lines.join('\n') : ' En vuestras tierras ha sido un año sin batallas.'}\n\nEste año os falta:\n${missing(c).map((m) => `• ${m}`).join('\n') || '• nada: todo está en orden.'}`,
        color: lines.some((l) => l.startsWith('💀') || l.startsWith('🔥')) ? RED : GOLD,
        fields: c.ownerId ? statusFields(c.ownerId) : [],
      }),
    );
    // 2) El despacho del Máster: lo que pasó con la acción del rey.
    const act = publishedAction(c.id, s.year);
    if (act?.result) {
      embeds.push({
        title: `⚖ Vuestra orden: «${clip(act.title, 200)}»`,
        description: `${act.result.location ? `*${act.result.location}*\n\n` : ''}${clip(act.result.narrative, 1800)}${act.result.effectsText.length ? `\n\n**Efectos inmediatos**\n${act.result.effectsText.map((e) => `• ${e}`).join('\n')}` : ''}`,
        color: BLUE,
      });
    }
    // 3) La carta del espía.
    const rep = getReport(c.id, s.year);
    if (rep) {
      embeds.push({
        title: '🕵 Carta de vuestro maestro espía',
        description: clip(`*${rep.from}*\n\n${rep.facts.slice(0, 5).map((f) => `• ${f}`).join('\n')}\n\n**Situación:** ${rep.situation}`, 1800),
        color: 0x5a3d22,
      });
    }
    // 4) La Gaceta.
    if (g?.articles.length) {
      const top = g.articles[0];
      embeds.push({ title: `📰 La Gaceta: ${clip(top.title, 200)}`, description: clip(top.body.join(' '), 500) + (g.articles.length > 1 ? `\n\nY además: ${g.articles.slice(1, 4).map((a) => clip(a.title, 80)).join(' · ')}` : '') });
    }
    // 5) Sucesos por decidir, con botones.
    const pend = pendingEvents(c);
    if (pend.length) {
      embeds.push({
        title: '📜 Asuntos que esperan vuestra decisión',
        description: pend
          .slice(0, 3)
          .map((e) => {
            const def = EVENTS.find((d) => d.id === e.def)!;
            return `**${fillEvent(def.title, c, e.province)}**\n${clip(fillEvent(def.text, c, e.province), 250)}`;
          })
          .join('\n\n') + '\n\nPodéis decidir con los botones de abajo.',
      });
    }
    return embeds;
  }
}

/** La Gaceta, los comunicados globales y las guerras y paces, al canal público. */
function publishGazette(year: number) {
  const ch = publicChannel();
  const g = getGazette(year);
  if (!TOKEN || !ch || !g) return;
  const comms = g.articles.filter((a) => a.kind === 'communique');
  const war = g.articles.filter((a) => a.kind !== 'communique' && /guerra|paz|tregua|alianza/i.test(a.title));
  const rest = g.articles.filter((a) => !comms.includes(a) && !war.includes(a)).slice(0, 6);
  const embeds: Embed[] = [
    {
      author: { name: '⚜ La Gaceta Barroca' },
      title: `📰 Año de ${year}`,
      description: rest.map((a) => `**${clip(a.title, 120)}**\n${clip(a.body.join(' '), 220)}`).join('\n\n').slice(0, 3800) || 'Un año tranquilo en los reinos.',
    },
    ...comms.slice(0, 4).map((a) => ({ title: `📯 ${clip(a.title, 200)}`, description: clip(a.body.join(' '), 900), color: RED })),
    ...war.slice(0, 3).map((a) => ({ title: `⚔ ${clip(a.title, 200)}`, description: clip(a.body.join(' '), 600), color: BLUE })),
  ];
  post(async () => ch, { embeds: embeds.slice(0, 10).map((e) => ({ color: GOLD, ...e })), components: [linkRow()] });
}

/** Anuncio de época (cierre de una Edad o el cambio que elige el Máster) en el canal público. */
export function epochAnnounce(title: string, description: string, footer: string) {
  const ch = publicChannel();
  if (!TOKEN || !ch) return;
  post(async () => ch, { embeds: [{ color: GOLD, author: { name: '⚜ La Gaceta Barroca' }, title: clip(title, 250), description: clip(description, 3900), footer: { text: clip(footer, 2000) } }], components: [linkRow()] });
}

/** Un rey le escribe a otro: aviso al que lo recibe. */
export function chatReceived(m: ChatMessage) {
  const st = worldState();
  const to = st.countries.get(m.to);
  const from = st.countries.get(m.from);
  if (!to?.ownerId || !from) return;
  dm(to.ownerId, 'cartas', [signed(to, { title: `✉ Carta de ${from.name}`, description: `> ${clip(m.text, 400)}`, footer: { text: 'Contestad desde la web, en Diplomacia' } })]);
}

/** Propuesta de pacto. */
/** Invitación a una cumbre por mensaje privado. */
export function summitInvite(fromCountry: number, toCountry: number, title: string) {
  const st = worldState();
  const to = st.countries.get(toCountry);
  const from = st.countries.get(fromCountry);
  if (!to?.ownerId || !from) return;
  dm(to.ownerId, 'pactos', [signed(to, { title: `🏛 ${from.name} os convoca a una cumbre`, description: `«${clip(title, 120)}». Acudid o rechazad en la web: ✉ Diplomacia → 🏛 Cumbres.` })]);
}

/** Invitación a un torneo de justas. */
export function tournamentInvite(fromCountry: number, toCountry: number, title: string) {
  const st = worldState();
  const to = st.countries.get(toCountry);
  const from = st.countries.get(fromCountry);
  if (!to?.ownerId || !from) return;
  dm(to.ownerId, 'pactos', [signed(to, { title: `🏇 ${from.name} os invita a un torneo`, description: `«${clip(title, 120)}». Mandad a vuestro campeón (un general o un caballero de la corte) o rechazad en la web: ✉ Diplomacia → 🏇 Torneos. Se justa al pasar el año.` })]);
}

export function proposalReceived(fromCountry: number, toCountry: number, kind: TreatyKind) {
  const st = worldState();
  const to = st.countries.get(toCountry);
  const from = st.countries.get(fromCountry);
  if (!to?.ownerId || !from) return;
  dm(to.ownerId, 'pactos', [signed(to, { title: `🤝 ${from.name} os propone: ${TREATY_KINDS[kind].name}`, description: TREATY_KINDS[kind].desc, footer: { text: 'Aceptad o rechazad en la web, en Diplomacia' } })]);
}

/**
 * Recordatorios del plazo a quien le falta algo: 24 h antes (si el año dura
 * más de 24 h), 2 h y 10 min. Con el de 2 h, al admin, quién falta.
 */
const reminded = new Set<string>();
setInterval(() => {
  if (!TOKEN) return;
  const st = worldState();
  const t = st.data.turn!;
  if (!st.meta.started || !t.deadline) return;
  const left = t.deadline - Date.now();
  const marks: [string, number, string][] = [
    ['24h', 24 * 3600_000, 'un día'],
    ['2h', 2 * 3600_000, 'dos horas'],
    ['10m', 10 * 60_000, 'diez minutos'],
  ];
  for (const [mark, limit, words] of marks) {
    if (left > limit || left <= 0) continue;
    if (mark === '24h' && t.deadlineMinutes <= 24 * 60) continue;
    // Solo el aviso más cercano: si quedan 5 min no se manda también el de 2 h.
    const smaller = marks.filter(([, l]) => l < limit && left <= l);
    if (smaller.length) continue;
    const summary: string[] = [];
    for (const c of st.countries.values()) {
      if (!c.ownerId) continue;
      const todo = missing(c);
      if (!todo.length) continue;
      summary.push(`• **${c.name}** (${c.ruler ? `${c.ruler.title} ${c.ruler.name}` : '—'}): ${todo.map((x) => x.replace(/\*\*/g, '').split(' (')[0]).join(', ')}`);
      const key = `${t.year}:${mark}:${c.id}`;
      if (reminded.has(key)) continue;
      reminded.add(key);
      dm(c.ownerId, 'plazo', [
        signed(c, {
          title: `⌛ Majestad, queda ${words} para cerrar el año ${t.year}`,
          description: `El año se resuelve <t:${Math.floor(t.deadline / 1000)}:R>. Os falta:\n${todo.map((x) => `• ${x}`).join('\n')}\n\nSi no dais órdenes, el reino se queda quieto y la corte decidirá por vos.`,
          color: RED,
        }),
      ], { rows: eventRows(c) });
    }
    const adminKey = `${t.year}:${mark}:admin`;
    if (mark === '2h' && !reminded.has(adminKey)) {
      reminded.add(adminKey);
      dm(config.adminDiscordId, 'admin', [
        {
          author: { name: '⚖ Mesa del Máster' },
          title: `Quedan dos horas para cerrar el año ${t.year}`,
          description: summary.length ? `Falta:\n${summary.join('\n')}` : 'Todos los reyes lo tienen todo hecho.',
        },
      ]);
    }
  }
}, 30_000);

// --- comandos de barra e interacciones ---

const COMMANDS = [
  { name: 'reino', description: 'El estado de tu reino y lo que te falta este año' },
  { name: 'gaceta', description: 'Los titulares de la última Gaceta' },
  { name: 'accion', description: 'Escribir o cambiar tu acción del turno' },
  {
    name: 'avisos',
    description: 'Ver o cambiar los avisos que te manda el bot',
    options: [
      { type: 3, name: 'tipo', description: 'Qué aviso', required: false, choices: [{ name: 'Todos', value: 'todos' }, ...Object.entries(NOTIFY_TYPES).map(([value, name]) => ({ name: clip(name, 100), value }))] },
      { type: 5, name: 'activar', description: 'Encender (sí) o apagar (no)', required: false },
    ],
  },
].map((c) => ({ ...c, type: 1, integration_types: [0, 1], contexts: [0, 1, 2] }));

let appId = '';
async function registerCommands() {
  if (!appId) return;
  try {
    await api('PUT', `/applications/${appId}/commands`, COMMANDS);
    console.log('[discord] Comandos de barra registrados (/reino, /gaceta, /accion, /avisos).');
  } catch (err) {
    console.warn('[discord] No se pudieron registrar los comandos:', (err as Error).message);
  }
}

interface Interaction {
  id: string;
  token: string;
  type: number;
  data?: { name?: string; custom_id?: string; options?: { name: string; value: unknown }[]; components?: { components: { custom_id: string; value: string }[] }[] };
  user?: { id: string };
  member?: { user: { id: string } };
}

function respond(i: Interaction, body: Record<string, unknown>) {
  return fetch(`${API}/interactions/${i.id}/${i.token}/callback`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => undefined);
}

const ephemeral = (embeds: Embed[], rows: Component[] = []) => ({ type: 4, data: { flags: 64, embeds: embeds.map((e) => ({ color: GOLD, ...e })), components: rows } });

function prefsEmbed(userId: string): Embed {
  const p = notifyPrefs(userId);
  return {
    title: isEnabled(userId) ? '🔔 Tus avisos' : '🔕 Tienes todos los avisos apagados',
    description: (Object.keys(NOTIFY_TYPES) as NotifyType[]).map((t) => `${p[t] ? '✅' : '❌'} ${NOTIFY_TYPES[t]} (\`${t}\`)`).join('\n') + '\n\nCámbialos con `/avisos tipo:… activar:…` o en la web, en los ajustes del reino.',
  };
}

async function onInteraction(i: Interaction) {
  const userId = i.user?.id ?? i.member?.user.id ?? '';
  const c = kingdomOf(userId);
  const st = worldState();
  try {
    if (i.type === 2) {
      const cmd = i.data?.name;
      if (cmd === 'reino') return respond(i, ephemeral([signed(c, { title: c ? c.name : 'Sin reino', description: c ? `Os falta:\n${missing(c).map((m) => `• ${m}`).join('\n') || '• nada'}` : undefined, fields: statusFields(userId) })], c ? eventRows(c) : []));
      if (cmd === 'gaceta') {
        const row = db.prepare('SELECT year FROM gazettes ORDER BY year DESC LIMIT 1').get() as { year: number } | undefined;
        const g = row ? getGazette(row.year) : null;
        return respond(i, ephemeral([g ? { title: `📰 La Gaceta del año ${g.year}`, description: g.articles.slice(0, 8).map((a) => `**${a.title}**\n${clip(a.body[0] ?? '', 160)}`).join('\n\n').slice(0, 3900) } : { title: '📰 La Gaceta', description: 'Todavía no ha salido ninguna Gaceta.' }]));
      }
      if (cmd === 'accion') {
        if (!c) return respond(i, ephemeral([{ title: 'Sin reino', description: 'Todavía no tienes reino.' }]));
        const a = readAction(c.id, st.data.turn!.year);
        return respond(i, {
          type: 9,
          data: {
            custom_id: 'accion',
            title: clip(`Acción del año ${st.data.turn!.year}`, 45),
            components: [
              { type: 1, components: [{ type: 4, custom_id: 'titulo', label: 'Título', style: 1, min_length: 3, max_length: 90, required: true, value: a?.title ?? undefined, placeholder: 'Ej.: Reforma del ejército' }] },
              { type: 1, components: [{ type: 4, custom_id: 'texto', label: 'Qué hace tu reino este año', style: 2, min_length: 10, max_length: 4000, required: true, value: a?.text ?? undefined, placeholder: 'Su Majestad convoca a las Cortes para…' }] },
            ],
          },
        });
      }
      if (cmd === 'avisos') {
        const tipo = i.data?.options?.find((o) => o.name === 'tipo')?.value as string | undefined;
        const on = i.data?.options?.find((o) => o.name === 'activar')?.value as boolean | undefined;
        if (on !== undefined) {
          if (!tipo || tipo === 'todos') setEnabled(userId, on);
          else {
            if (on) setEnabled(userId, true);
            setTypeEnabled(userId, tipo, on);
          }
        }
        return respond(i, ephemeral([prefsEmbed(userId)]));
      }
    }
    if (i.type === 5 && i.data?.custom_id === 'accion') {
      const val = (id: string) => i.data?.components?.flatMap((r) => r.components).find((x) => x.custom_id === id)?.value ?? '';
      setAction(userId, val('titulo'), val('texto'));
      fromDiscord(userId, 'accion', `escribe su acción del año (desde Discord): «${clip(val('titulo'), 90)}» — ${clip(val('texto'), 300)}`);
      onChange('actions');
      return respond(i, ephemeral([signed(c, { title: '✍ Acción enviada', description: `«${clip(val('titulo'), 200)}»\n\nEl Máster la tendrá en cuenta al cerrar el año. Podéis cambiarla con \`/accion\` hasta entonces.` })]));
    }
    if (i.type === 3 && i.data?.custom_id?.startsWith('ev:')) {
      const [, uid, opt] = i.data.custom_id.split(':');
      chooseOption(userId, Number(uid), opt, 'discord');
      {
        const ev = currentEvents().find((x) => x.uid === Number(uid));
        const d = ev ? EVENTS.find((x) => x.id === ev.def) : undefined;
        fromDiscord(userId, 'suceso', `elige (desde Discord) en «${d?.title.replace(/\{[^}]+\}/g, '…') ?? 'un suceso'}»: ${ev?.labels?.[opt] ?? d?.options.find((o) => o.id === opt)?.label ?? opt}`);
      }
      onChange('events');
      const e = currentEvents().find((x) => x.uid === Number(uid));
      const def = e ? EVENTS.find((d) => d.id === e.def) : undefined;
      const label = def?.options.find((o) => o.id === opt)?.label ?? opt;
      return respond(i, ephemeral([{ title: '📜 Decidido', description: `${def && c ? `**${fillEvent(def.title, c, e!.province)}**: ` : ''}${label}.\n\nPodéis cambiar de idea en la web hasta que acabe el año.` }]));
    }
  } catch (err) {
    return respond(i, ephemeral([{ title: 'No se ha podido', description: (err as Error).message, color: RED }]));
  }
  return respond(i, ephemeral([{ title: 'No entiendo esa orden' }]));
}

// --- mensajes privados de texto ---

let gatewayUp = false;
let botId = '';

function help(): Embed {
  return {
    title: 'Lo que puedo hacer por vuestra majestad',
    description: [
      '`/reino` o **estado**: tu tesoro, tropas, clima y lo que te falta este año',
      '`/accion`: escribir o cambiar tu acción del turno',
      '`/gaceta` o **gaceta**: los titulares del último año',
      '**turno**: qué tienes pendiente este año',
      '**listo**: marcar que ya has dado tus órdenes',
      '`/avisos` o **avisos off** / **avisos on**: elegir qué avisos recibes',
    ].join('\n'),
  };
}

async function onDirectMessage(userId: string, text: string) {
  const t = text.trim().toLowerCase();
  const st = worldState();
  const c = kingdomOf(userId);
  const reply = (e: Embed, rows: Component[] = []) => {
    // Las respuestas a comandos salen aunque el rey tenga los avisos apagados.
    post(() => dmChannel(userId), { embeds: [{ color: GOLD, ...signed(c, e) }], components: [...rows, linkRow()] });
  };
  if (t.startsWith('avisos')) {
    const on = !/off|no|apaga/.test(t);
    setEnabled(userId, on);
    return reply({ title: on ? '🔔 Avisos encendidos' : '🔕 Avisos apagados', description: on ? 'Os escribiré cuando pase algo en vuestro reino. Con `/avisos` elegís cuáles.' : 'No os escribiré más hasta que me digáis «avisos on».' });
  }
  if (t === 'estado') return reply({ title: c ? `${c.name}` : 'Sin reino', description: c?.ruler ? `${c.ruler.title} ${c.ruler.name}` : undefined, fields: statusFields(userId), footer: { text: `Año de Gracia ${st.data.turn!.year}` } }, c ? eventRows(c) : []);
  if (t === 'turno') {
    if (!c) return reply({ title: 'Sin reino', description: 'Todavía no tienes reino.' });
    const todo = missing(c);
    return reply({ title: `Vuestro año ${st.data.turn!.year}`, description: todo.length ? todo.map((m) => `• ${m}`).join('\n') : 'Lo tenéis todo hecho. ¡Buen gobierno!' }, eventRows(c));
  }
  if (t === 'gaceta') {
    const row = db.prepare('SELECT year FROM gazettes ORDER BY year DESC LIMIT 1').get() as { year: number } | undefined;
    const g = row ? getGazette(row.year) : null;
    if (!g) return reply({ title: '📰 La Gaceta', description: 'Todavía no ha salido ninguna Gaceta.' });
    return reply({ title: `📰 La Gaceta del año ${g.year}`, description: g.articles.slice(0, 8).map((a) => `**${a.title}**\n${clip(a.body[0] ?? '', 160)}`).join('\n\n').slice(0, 3900) });
  }
  if (t === 'listo') {
    try {
      setReady(userId, true);
      fromDiscord(userId, 'turno', 'pulsa «Listo» (desde Discord)');
      onChange('turn');
      return reply({ title: '⏳ Listo', description: allReady() ? 'Sois el último: el año se resolverá en cuanto el Máster lo pase.' : 'Anotado. Cuando estén todos, pasa el año.' });
    } catch (err) {
      return reply({ title: 'No se ha podido', description: (err as Error).message });
    }
  }
  return reply(help());
}

/** Mensaje de prueba para el admin (para ver cómo quedan los avisos). */
export function sendTest(userId: string) {
  const c = kingdomOf(userId) ?? [...worldState().countries.values()].find((x) => x.ownerId) ?? [...worldState().countries.values()][0];
  dm(userId, 'admin', [
    signed(c, {
      title: '📜 Mensaje de prueba',
      description: `Así os escribirá el canciller de cada reino: al empezar el año, antes del plazo y cuando haya alarma en la frontera.${c ? `\n\nEste ejemplo está firmado en nombre de ${c.name}.` : ''}`,
      fields: c?.ownerId ? statusFields(c.ownerId) : [],
    }),
  ]);
}

function connectGateway() {
  if (!TOKEN || typeof WebSocket === 'undefined') return;
  let seq: number | null = null;
  let hb: ReturnType<typeof setInterval> | null = null;
  const ws = new WebSocket('wss://gateway.discord.gg/?v=10&encoding=json');
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data)) as { op: number; d: any; s: number | null; t: string | null };
    if (msg.s !== null) seq = msg.s;
    if (msg.op === 10) {
      hb = setInterval(() => ws.send(JSON.stringify({ op: 1, d: seq })), msg.d.heartbeat_interval);
      // Mensajes privados (1 << 12); las interacciones llegan sin intents especiales.
      ws.send(JSON.stringify({ op: 2, d: { token: TOKEN, intents: 1 << 12, properties: { os: 'windows', browser: 'risk-baroque', device: 'risk-baroque' } } }));
    } else if (msg.op === 0 && msg.t === 'READY') {
      gatewayUp = true;
      botId = msg.d.user.id;
      appId = msg.d.application?.id ?? config.discord.clientId;
      console.log(`[discord] Bot conectado como ${msg.d.user.username}.`);
      void registerCommands();
    } else if (msg.op === 0 && msg.t === 'MESSAGE_CREATE') {
      const m = msg.d as { author: { id: string; bot?: boolean }; guild_id?: string; content: string };
      if (m.guild_id || m.author.bot || m.author.id === botId) return;
      void onDirectMessage(m.author.id, m.content);
    } else if (msg.op === 0 && msg.t === 'INTERACTION_CREATE') {
      void onInteraction(msg.d as Interaction);
    } else if (msg.op === 7 || msg.op === 9) ws.close();
  });
  ws.addEventListener('close', () => {
    gatewayUp = false;
    if (hb) clearInterval(hb);
    setTimeout(connectGateway, 15_000);
  });
  ws.addEventListener('error', () => {
    /* se reintenta al cerrarse */
  });
}

if (TOKEN && process.env.RB_DISCORD_GATEWAY !== '0') connectGateway();
else if (!TOKEN) console.log('[discord] Sin DISCORD_BOT_TOKEN en .env: los avisos por Discord están apagados.');
