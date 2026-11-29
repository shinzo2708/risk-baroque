// Avisos por mensaje privado de Discord: un bot (con DISCORD_BOT_TOKEN en .env)
// escribe a cada rey con un ping cuando empieza un año nuevo, cuando le
// atacan, cuando le escriben o le proponen un pacto y cuando se le acaba el
// plazo del turno. Además el rey le puede escribir: "estado", "turno",
// "gaceta", "listo", "avisos off" / "avisos on" y "ayuda".
//
// Usa la API de Discord directamente (REST para enviar y la pasarela por
// WebSocket para leer los mensajes privados), sin dependencias.
import { WEATHERS, type ChatMessage, type TreatyKind, TREATY_KINDS, type TurnSummary } from '@risk/shared';
import { config } from './config.js';
import { db } from './db.js';
import { worldState } from './world.js';
import { allReady, getGazette, setReady } from './turns.js';
import { readAction } from './lore.js';
import { goodsGoldOf, weatherOf } from './gm.js';
import { currentEvents } from './events.js';

const TOKEN = process.env.DISCORD_BOT_TOKEN?.trim() || '';
const API = 'https://discord.com/api/v10';
const GOLD = 0xc9921e;
const RED = 0x8a1f2b;

db.exec(`CREATE TABLE IF NOT EXISTS notify_prefs (user_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL)`);

/** Dirección para jugar: la página fija de GitHub Pages si la hay; si no, la del túnel. */
function playUrl(): string {
  if (process.env.PLAY_URL) return process.env.PLAY_URL;
  const r = config.discord.redirectUri;
  const m = r.match(/^(https:\/\/[^/]+\.github\.io\/[^/]+\/)/);
  return m ? m[1] : config.publicUrl;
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
  author?: { name: string };
}

function buttons(extra: { label: string; path: string }[] = []) {
  const base = playUrl();
  return [
    {
      type: 1,
      components: [{ label: 'Abrir Risk Baroque', path: '' }, ...extra].map((b) => ({ type: 2, style: 5, label: b.label, url: base + b.path })),
    },
  ];
}

/** Cola: los mensajes salen de uno en uno para no saturar a Discord. */
let queue = Promise.resolve();
function send(userId: string, embed: Embed, ping = true, extraButtons: { label: string; path: string }[] = []) {
  if (!TOKEN || !isEnabled(userId)) return;
  queue = queue
    .then(async () => {
      const ch = await dmChannel(userId);
      await api('POST', `/channels/${ch}/messages`, {
        content: ping ? `<@${userId}>` : undefined,
        embeds: [{ author: { name: '⚜ Risk Baroque' }, color: GOLD, ...embed }],
        components: buttons(extraButtons),
        allowed_mentions: { users: [userId] },
      });
      await new Promise((r) => setTimeout(r, 400));
    })
    .catch((err) => console.warn('[discord] No se pudo enviar el aviso:', (err as Error).message));
}

// --- estado del reino (para los avisos y para "estado") ---

function kingdomOf(userId: string) {
  return [...worldState().countries.values()].find((c) => c.ownerId === userId);
}

function statusFields(userId: string): { name: string; value: string; inline?: boolean }[] {
  const st = worldState();
  const c = kingdomOf(userId);
  if (!c) return [{ name: 'Sin reino', value: 'Todavía no tienes reino. Apúntate al sorteo en la web.' }];
  const year = st.data.turn!.year;
  const own = [...st.provinces.values()].filter((p) => p.countryId === c.id).length;
  const men = (st.data.armies ?? []).filter((a) => a.countryId === c.id).reduce((s, a) => s + a.units.levies + a.units.infantry + a.units.cavalry + a.units.artillery, 0);
  const w = WEATHERS[weatherOf(c.id)];
  const pend = currentEvents().filter((e) => e.countryId === c.id && !e.choice).length;
  const fmt = new Intl.NumberFormat('es-ES');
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

// --- avisos ---

/** Año nuevo: a cada rey, lo que le ha pasado y lo que tiene pendiente. */
export function yearResolved(s: TurnSummary) {
  if (!TOKEN) return;
  const st = worldState();
  const name = (id: number | null) => (id === null || id < 0 ? 'nadie' : st.countries.get(id)?.name ?? '?');
  const pname = (id: number) => st.provinces.get(id)?.name ?? '?';
  for (const c of st.countries.values()) {
    if (!c.ownerId) continue;
    const lines: string[] = [];
    for (const b of s.battles.filter((b) => b.attacker === c.id || b.defender === c.id)) {
      const won = b.winner === c.id;
      lines.push(`${won ? '🏆' : '💀'} Batalla en **${pname(b.province)}** contra ${name(b.attacker === c.id ? b.defender : b.attacker)}: ${won ? 'victoria' : 'derrota'}.`);
    }
    for (const q of s.conquests.filter((q) => q.from === c.id || q.to === c.id)) {
      lines.push(q.to === c.id ? `🚩 Conquistas **${pname(q.province)}**.` : `🔥 Pierdes **${pname(q.province)}** a manos de ${name(q.to)}.`);
    }
    const g = getGazette(s.year);
    const heads = (g?.articles ?? []).slice(0, 3).map((a) => `• ${a.title}`);
    send(
      c.ownerId,
      {
        title: `📰 Año de Gracia ${s.year + 1}`,
        description: `Ha terminado el año ${s.year}. ${lines.length ? '\n\n' + lines.join('\n') : 'En tus tierras ha sido un año tranquilo.'}${heads.length ? `\n\n**En la Gaceta:**\n${heads.join('\n')}` : ''}\n\nEscribe tu **acción del turno** y da tus órdenes.`,
        color: lines.some((l) => l.startsWith('💀') || l.startsWith('🔥')) ? RED : GOLD,
        fields: statusFields(c.ownerId),
        footer: { text: 'Contéstame «ayuda» para ver lo que puedo hacer' },
      },
      true,
    );
  }
}

/** Un rey le escribe a otro: aviso al que lo recibe. */
export function chatReceived(m: ChatMessage) {
  const st = worldState();
  const to = st.countries.get(m.to);
  const from = st.countries.get(m.from);
  if (!to?.ownerId || !from) return;
  send(to.ownerId, { title: `✉ Carta de ${from.name}`, description: `> ${m.text.slice(0, 400)}`, footer: { text: 'Contesta desde la web, en Diplomacia' } }, true);
}

/** Propuesta de pacto. */
export function proposalReceived(fromCountry: number, toCountry: number, kind: TreatyKind) {
  const st = worldState();
  const to = st.countries.get(toCountry);
  const from = st.countries.get(fromCountry);
  if (!to?.ownerId || !from) return;
  send(to.ownerId, { title: `🤝 ${from.name} te propone: ${TREATY_KINDS[kind].name}`, description: TREATY_KINDS[kind].desc, footer: { text: 'Acepta o rechaza en la web, en Diplomacia' } }, true);
}

/** Recordatorios del plazo: una hora antes y diez minutos antes, a quien no esté listo. */
const reminded = new Map<string, number>();
setInterval(() => {
  if (!TOKEN) return;
  const st = worldState();
  const t = st.data.turn!;
  if (!st.meta.started || !t.deadline) return;
  const left = t.deadline - Date.now();
  for (const [mark, limit] of [['60', 60 * 60_000], ['10', 10 * 60_000]] as const) {
    if (left > limit || left <= 0) continue;
    for (const c of st.countries.values()) {
      if (!c.ownerId || t.ready.includes(c.id)) continue;
      const key = `${t.year}:${mark}:${c.id}`;
      if (reminded.has(key)) continue;
      reminded.set(key, Date.now());
      send(c.ownerId, {
        title: `⌛ Te quedan ${mark === '60' ? 'menos de una hora' : 'diez minutos'} para el año ${t.year}`,
        description: `El año se resuelve <t:${Math.floor(t.deadline / 1000)}:R>. Si no das órdenes, tu reino se queda quieto.`,
        color: RED,
        fields: statusFields(c.ownerId),
      });
    }
  }
}, 30_000);

// --- pasarela: leer los mensajes privados que le mandan al bot ---

let gatewayUp = false;
let botId = '';

function help(): Embed {
  return {
    title: 'Lo que puedo hacer por vuestra majestad',
    description: [
      '**estado**: tu tesoro, tropas, clima y lo que te falta este año',
      '**turno**: qué tienes pendiente este año',
      '**gaceta**: los titulares del último año',
      '**listo**: marcar que ya has dado tus órdenes',
      '**avisos off** / **avisos on**: dejar o volver a recibir avisos',
    ].join('\n'),
  };
}

async function onDirectMessage(userId: string, text: string) {
  const t = text.trim().toLowerCase();
  const st = worldState();
  const c = kingdomOf(userId);
  const reply = (e: Embed) => {
    // Las respuestas a comandos salen aunque el rey tenga los avisos apagados.
    queue = queue
      .then(async () => {
        const ch = await dmChannel(userId);
        await api('POST', `/channels/${ch}/messages`, { embeds: [{ author: { name: '⚜ Risk Baroque' }, color: GOLD, ...e }], components: buttons() });
      })
      .catch((err) => console.warn('[discord] No se pudo responder:', (err as Error).message));
  };
  if (t.startsWith('avisos')) {
    const on = !/off|no|apaga/.test(t);
    setEnabled(userId, on);
    return reply({ title: on ? '🔔 Avisos encendidos' : '🔕 Avisos apagados', description: on ? 'Te escribiré cuando pase algo en tu reino.' : 'No te escribiré más hasta que me digas «avisos on».' });
  }
  if (t === 'estado') return reply({ title: c ? `${c.name}` : 'Sin reino', description: c?.ruler ? `${c.ruler.title} ${c.ruler.name}` : undefined, fields: statusFields(userId), footer: { text: `Año de Gracia ${st.data.turn!.year}` } });
  if (t === 'turno') {
    if (!c) return reply({ title: 'Sin reino', description: 'Todavía no tienes reino.' });
    const year = st.data.turn!.year;
    const todo: string[] = [];
    if (!readAction(c.id, year)) todo.push('✍ Escribir tu **acción del turno**');
    const pend = currentEvents().filter((e) => e.countryId === c.id && !e.choice).length;
    if (pend) todo.push(`📜 Decidir ${pend} suceso${pend > 1 ? 's' : ''}`);
    if (!st.data.turn!.ready.includes(c.id)) todo.push('⏳ Pulsar **Pasar el año** (o contestarme «listo»)');
    return reply({ title: `Tu año ${year}`, description: todo.length ? todo.join('\n') : 'Lo tienes todo hecho. ¡Buen gobierno!' });
  }
  if (t === 'gaceta') {
    const years = (db.prepare('SELECT year FROM gazettes ORDER BY year DESC LIMIT 1').all() as { year: number }[]).map((r) => r.year);
    const g = years.length ? getGazette(years[0]) : null;
    if (!g) return reply({ title: '📰 La Gaceta', description: 'Todavía no ha salido ninguna Gaceta.' });
    return reply({ title: `📰 La Gaceta del año ${g.year}`, description: g.articles.slice(0, 8).map((a) => `**${a.title}**\n${(a.body[0] ?? '').slice(0, 160)}`).join('\n\n').slice(0, 3900) });
  }
  if (t === 'listo') {
    try {
      setReady(userId, true);
      return reply({ title: '⏳ Listo', description: allReady() ? 'Eres el último: el año se resolverá en cuanto el Máster lo pase.' : 'Anotado. Cuando estén todos, pasa el año.' });
    } catch (err) {
      return reply({ title: 'No se ha podido', description: (err as Error).message });
    }
  }
  return reply(help());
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
      // Mensajes privados (1 << 12); el contenido de los privados llega sin intents especiales.
      ws.send(JSON.stringify({ op: 2, d: { token: TOKEN, intents: 1 << 12, properties: { os: 'windows', browser: 'risk-baroque', device: 'risk-baroque' } } }));
    } else if (msg.op === 0 && msg.t === 'READY') {
      gatewayUp = true;
      botId = msg.d.user.id;
      console.log(`[discord] Bot conectado como ${msg.d.user.username}.`);
    } else if (msg.op === 0 && msg.t === 'MESSAGE_CREATE') {
      const m = msg.d as { author: { id: string; bot?: boolean }; guild_id?: string; content: string };
      if (m.guild_id || m.author.bot || m.author.id === botId) return;
      void onDirectMessage(m.author.id, m.content);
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

if (TOKEN) connectGateway();
else console.log('[discord] Sin DISCORD_BOT_TOKEN en .env: los avisos por Discord están apagados.');
