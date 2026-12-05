// Épocas: al llegar a 1610, 1620… se cierra una «Edad». Se le pone nombre
// según lo que pasó (guerras, pactos, revueltas…), se escribe su crónica
// (IA si está encendida; si no, plantilla) con el resumen de la década, y se
// proponen 3 cambios del mundo para que el Máster elija uno. Todo sale en la
// Gaceta y en el canal de Discord.
import { z } from 'zod';
import { EPOCH_CHANGES, isEpochYear, type EpochChangeKind, type Epoch, type EpochProposal, type Gazette } from '@risk/shared';
import { db } from './db.js';
import { WorldError, worldState } from './world.js';
import { addNews } from './diplomacy.js';
import { ollamaJson } from './ollamaProvider.js';
import { record } from './activity.js';
import { epochAnnounce } from './discord.js';

db.exec(`CREATE TABLE IF NOT EXISTS epochs (id INTEGER PRIMARY KEY, data TEXT NOT NULL)`);

type News = { title: string; lines: string[]; countries: number[] };

function all(): Epoch[] {
  return (db.prepare('SELECT data FROM epochs ORDER BY id DESC').all() as { data: string }[]).map((r) => JSON.parse(r.data) as Epoch);
}
function get(id: unknown): Epoch {
  const row = typeof id === 'number' ? (db.prepare('SELECT data FROM epochs WHERE id = ?').get(id) as { data: string } | undefined) : undefined;
  if (!row) throw new WorldError('Esa época no existe.');
  return JSON.parse(row.data) as Epoch;
}
function put(e: Epoch) {
  db.prepare('INSERT OR REPLACE INTO epochs (id, data) VALUES (?, ?)').run(e.id, JSON.stringify(e));
}

export function epochList(): Epoch[] {
  return all();
}

// --- lo que pasó en la década ---

interface Decade {
  from: number;
  to: number;
  battles: number;
  conquests: number;
  revolts: number;
  pacts: number;
  deeds: string[];
  headlines: string[];
  growth: { name: string; delta: number; now: number }[];
}

function decadeStats(from: number, to: number): Decade {
  const rows = db.prepare('SELECT year, data FROM gazettes WHERE year BETWEEN ? AND ? ORDER BY year').all(from, to) as { year: number; data: string }[];
  const d: Decade = { from, to, battles: 0, conquests: 0, revolts: 0, pacts: 0, deeds: [], headlines: [], growth: [] };
  for (const r of rows) {
    const g = JSON.parse(r.data) as Gazette;
    for (const a of g.articles) {
      if (a.kind === 'battle' || a.kind === 'naval') d.battles++;
      if (a.kind === 'conquest') d.conquests++;
      if (a.kind === 'revolt') d.revolts++;
      if (/alianza|pacto|paz|tratado|boda/i.test(a.title)) d.pacts++;
      if (a.kind === 'chronicle' && a.title === 'Hazañas y traiciones') d.deeds.push(...a.body);
    }
    const top = g.articles.find((a) => ['battle', 'conquest', 'event', 'church', 'threat'].includes(a.kind));
    if (top) d.headlines.push(`${r.year}: ${top.title}`);
  }
  // Quién creció y quién menguó: provincias al empezar la época y ahora.
  const st = worldState();
  const first = db.prepare('SELECT data FROM world_history WHERE year >= ? ORDER BY year LIMIT 1').get(from - 1) as { data: string } | undefined;
  const before = new Map<number, number>();
  if (first) for (const p of (JSON.parse(first.data) as { provinces: { countryId: number | null }[] }).provinces) if (p.countryId !== null) before.set(p.countryId, (before.get(p.countryId) ?? 0) + 1);
  const now = new Map<number, number>();
  for (const p of st.provinces.values()) if (p.countryId !== null) now.set(p.countryId, (now.get(p.countryId) ?? 0) + 1);
  d.growth = [...st.countries.values()].map((c) => ({ name: c.name, now: now.get(c.id) ?? 0, delta: (now.get(c.id) ?? 0) - (before.get(c.id) ?? now.get(c.id) ?? 0) })).sort((a, b) => b.delta - a.delta);
  d.deeds = [...new Set(d.deeds)];
  // Las conquistas que no salen como noticia propia se ven en lo que creció cada reino.
  d.conquests = Math.max(d.conquests, d.growth.reduce((n, g) => n + Math.max(0, g.delta), 0));
  return d;
}

function summaryLines(d: Decade): string[] {
  const out = [`${d.battles} batallas, ${d.conquests} conquistas, ${d.revolts} revueltas y ${d.pacts} pactos en ${d.to - d.from + 1} años.`];
  const up = d.growth.filter((g) => g.delta > 0).slice(0, 3);
  const down = d.growth.filter((g) => g.delta < 0).slice(-3).reverse();
  if (up.length) out.push(`Crecieron: ${up.map((g) => `${g.name} (+${g.delta})`).join(', ')}.`);
  if (down.length) out.push(`Menguaron: ${down.map((g) => `${g.name} (${g.delta})`).join(', ')}.`);
  if (!up.length && !down.length) out.push('Las fronteras apenas se movieron.');
  for (const l of d.deeds.slice(0, 3)) out.push(l);
  return out;
}

const NAMES: { when: (d: Decade) => boolean; names: string[] }[] = [
  { when: (d) => d.conquests >= 8 || d.battles >= 15, names: ['Edad de Hierro', 'Edad de las Espadas', 'Edad de las Coronas Caídas'] },
  { when: (d) => d.revolts >= 6, names: ['Edad de las Revueltas', 'Edad de las Horcas', 'Edad del Pueblo Airado'] },
  { when: (d) => d.pacts >= 5, names: ['Edad de los Pactos', 'Edad de los Embajadores', 'Edad de las Bodas Reales'] },
  { when: (d) => d.battles >= 5, names: ['Edad de las Banderas', 'Edad de la Pólvora', 'Edad de los Tercios'] },
  { when: () => true, names: ['Edad de la Paz Dorada', 'Edad de los Mercaderes', 'Edad de las Catedrales'] },
];

function templateName(d: Decade): string {
  const opts = NAMES.find((n) => n.when(d))!.names;
  return opts[d.from % opts.length];
}

function templateChronicle(name: string, d: Decade): string {
  const lead = d.growth[0];
  const war = d.battles + d.conquests;
  return `Así se cerró la ${name}, de ${d.from} a ${d.to}. ${war > 10 ? 'Fueron años de humo y pólvora: los tercios cruzaron las fronteras una y otra vez y más de una corona rodó por el barro.' : war > 3 ? 'Hubo guerras, aunque no tantas como temían los astrólogos, y entre batalla y batalla los reyes se escribieron cartas.' : 'Fueron años tranquilos: los reyes prefirieron los banquetes a las batallas y los mercaderes llenaron los caminos.'} ${d.revolts ? `El pueblo se levantó ${d.revolts} veces contra sus señores.` : 'El pueblo, por una vez, no se levantó.'} ${lead && lead.delta > 0 ? `Nadie creció como ${lead.name}, que terminó la época con ${lead.now} provincias.` : ''} ${d.headlines.length ? `Los cronistas recuerdan sobre todo esto: ${d.headlines.slice(-3).map((h) => h.replace(/^\d+: /, '')).join('; ')}.` : ''} Ahora empieza otra edad, y nadie sabe todavía cómo la llamarán.`.replace(/\s+/g, ' ').trim();
}

const PROPOSAL_TEXT: Record<EpochChangeKind, string> = {
  imprenta: 'Unos impresores del sur llegan con sus prensas: pliegos, gacetas y libelos corren de corte en corte.',
  artilleria: 'Los fundidores aprenden a hacer cañones más ligeros y baratos: todos los reinos quieren los suyos.',
  cisma: 'Un predicador clava sus tesis en la puerta de un templo y la fe más grande se parte en dos.',
  peste: 'Las ratas de los barcos traen una fiebre negra que vacía pueblos enteros.',
  comercio: 'Las rutas se llenan de caravanas y el oro corre como nunca: banqueros, letras de cambio y ferias.',
  glaciacion: 'Los ríos se hielan en abril y las cosechas no maduran: empiezan los inviernos largos.',
  navegacion: 'Cartógrafos y pilotos dibujan cartas nuevas: los puertos bullen y el mar se vuelve más seguro.',
};

function pickProposals(seed: number): EpochProposal[] {
  const kinds = Object.keys(EPOCH_CHANGES) as EpochChangeKind[];
  // Mezcla fija según la década, para que no cambie si se recalcula.
  const order = kinds.map((k, i) => ({ k, r: Math.sin(seed * 31 + i * 7.3) })).sort((a, b) => a.r - b.r).map((x) => x.k);
  return order.slice(0, 3).map((k) => ({ kind: k, text: PROPOSAL_TEXT[k] }));
}

/** Cierra la época que termina en `to` (sin IA: plantilla). Devuelve la noticia para la Gaceta. */
export function closeEpoch(to: number): News | null {
  const prev = all()[0];
  const from = prev ? prev.to + 1 : (worldState().data.turn as { startYear?: number } | undefined)?.startYear ?? Math.min(to, (db.prepare('SELECT MIN(year) AS y FROM gazettes').get() as { y: number | null }).y ?? to);
  if (prev && prev.to >= to) return null;
  const d = decadeStats(from, to);
  const name = templateName(d);
  const id = (prev?.id ?? 0) + 1;
  const e: Epoch = { id, from, to, name, chronicle: templateChronicle(name, d), chronicleBy: 'plantilla', summary: summaryLines(d), proposals: pickProposals(to), chosen: null, status: 'pendiente', created: Date.now() };
  put(e);
  record(null, 'turno', `se cierra la ${name} (${from}-${to}); el Máster elegirá entre: ${e.proposals.map((p) => EPOCH_CHANGES[p.kind].title).join(', ')}`);
  return { title: `📜 Se cierra la ${name} (${from}-${to})`, lines: [e.chronicle, ...e.summary, `Lo que viene: el Máster elegirá entre ${e.proposals.map((p) => `«${EPOCH_CHANGES[p.kind].title}»`).join(', ')}.`], countries: [] };
}

/** Al pasar el año: si el año nuevo es 1610, 1620…, se cierra la época. */
export function epochAtClose(resolvedYear: number): News[] {
  if (!isEpochYear(resolvedYear + 1)) return [];
  const n = closeEpoch(resolvedYear);
  return n ? [n] : [];
}

/** Después de cerrar: la IA pone nombre y crónica (si está), se cambia en la Gaceta y se anuncia en Discord. */
export async function enrichAndAnnounce() {
  const e = all().find((x) => x.chronicleBy === 'plantilla' && x.status === 'pendiente' && !(x as Epoch & { announced?: boolean }).announced);
  if (!e) return;
  const oldTitle = `📜 Se cierra la ${e.name} (${e.from}-${e.to})`;
  const oldChron = e.chronicle;
  try {
    const d = decadeStats(e.from, e.to);
    const out = await ollamaJson(
      z.object({ name: z.string(), chronicle: z.string() }),
      'Eres el gran cronista de un juego de rol barroco inventado (siglo XVII). Se cierra una época de diez años. Dale un nombre evocador que empiece por «Edad de» o «Edad del» (máximo 6 palabras) y escribe su crónica en español: 250 a 450 palabras, tono solemne de cronista de la época, contando lo que pasó con los datos que te doy (sin inventar batallas ni resultados que no estén). El mundo es inventado: no uses nombres del mundo real. Responde solo con el JSON.',
      `AÑOS: ${e.from}-${e.to}\nCIFRAS: ${e.summary[0]}\nCRECIERON Y MENGUARON: ${d.growth.map((g) => `${g.name} ${g.delta >= 0 ? '+' : ''}${g.delta} (ahora ${g.now})`).join(', ')}\nTITULARES:\n${d.headlines.slice(-12).join('\n')}\nHAZAÑAS Y TRAICIONES:\n${d.deeds.slice(0, 12).join('\n') || 'ninguna'}`,
      0,
      180_000,
    );
    const name = out.name.trim().replace(/^la\s+/i, '').slice(0, 60);
    const chron = out.chronicle.trim().replace(/\s+/g, ' ').slice(0, 4000);
    if (/^Edad d/i.test(name) && chron.length > 200) {
      e.name = name;
      e.chronicle = chron;
      e.chronicleBy = 'ia';
      for (const g of db.prepare('SELECT year, data FROM gazettes WHERE year >= ? ORDER BY year LIMIT 2').all(e.to) as { year: number; data: string }[]) {
        const gz = JSON.parse(g.data) as Gazette;
        const art = gz.articles.find((a) => a.title === oldTitle && a.body[0] === oldChron);
        if (!art) continue;
        art.title = `📜 Se cierra la ${e.name} (${e.from}-${e.to})`;
        art.body[0] = chron;
        db.prepare('UPDATE gazettes SET data = ? WHERE year = ?').run(JSON.stringify(gz), g.year);
      }
    }
  } catch {
    /* sin IA: plantilla */
  }
  (e as Epoch & { announced?: boolean }).announced = true;
  put(e);
  epochAnnounce(`📜 Se cierra la ${e.name} (${e.from}-${e.to})`, `${e.chronicle.slice(0, 2500)}\n\n${e.summary.slice(0, 3).join('\n')}`, `El Máster elegirá lo que viene: ${e.proposals.map((p) => `${EPOCH_CHANGES[p.kind].icon} ${EPOCH_CHANGES[p.kind].title}`).join(' · ')}`);
}

// --- el cambio que elige el Máster ---

function apply(kind: EpochChangeKind): string[] {
  const st = worldState();
  const provs = [...st.provinces.values()];
  const out: string[] = [];
  switch (kind) {
    case 'imprenta':
      for (const c of st.countries.values()) {
        const p = c.capital != null ? st.provinces.get(c.capital) : undefined;
        if (!p) continue;
        p.development = Math.min(10, p.development + 1);
        p.happiness = Math.min(100, p.happiness + 3);
      }
      out.push('Cada capital gana +1 de desarrollo y +3 de contento.');
      break;
    case 'artilleria':
      for (const c of st.countries.values()) {
        const mine = (st.data.armies ?? []).filter((a) => a.countryId === c.id);
        const big = mine.sort((a, b) => Object.values(b.units).reduce((s, n) => s + n, 0) - Object.values(a.units).reduce((s, n) => s + n, 0))[0];
        if (big) big.units.artillery = (big.units.artillery ?? 0) + 100;
        else c.treasury += 90;
      }
      out.push('Cada reino recibe 100 de artillería en su ejército más grande (o 90 de oro).');
      break;
    case 'cisma': {
      const count = new Map<string, number>();
      for (const p of provs) if (p.countryId !== null) count.set(p.religion, (count.get(p.religion) ?? 0) + 1);
      const faith = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (faith) for (const p of provs) if (p.religion === faith) p.happiness = Math.max(0, p.happiness - 6);
      out.push(`Cisma en la fe ${faith ?? 'mayoritaria'}: −6 de contento en sus provincias.`);
      break;
    }
    case 'peste':
      for (const p of provs) {
        p.population = Math.round(p.population * 0.95);
        p.happiness = Math.max(0, p.happiness - 3);
      }
      out.push('La peste se lleva a uno de cada veinte: −5 % de población y −3 de contento en todas partes.');
      break;
    case 'comercio':
      for (const c of st.countries.values()) c.treasury += Math.max(100, Math.round(c.treasury * 0.15));
      out.push('Cada reino gana un 15 % de su tesoro (al menos 100 de oro).');
      break;
    case 'glaciacion': {
      const top = [...provs].sort((a, b) => b.population - a.population).slice(0, Math.ceil(provs.length / 5));
      for (const p of provs) p.happiness = Math.max(0, p.happiness - 4);
      for (const p of top) p.population = Math.round(p.population * 0.97);
      out.push('−4 de contento en todas partes y −3 % de población en las provincias más pobladas.');
      break;
    }
    case 'navegacion': {
      const withPort = new Set<number>();
      for (const p of provs) if ((p.buildings.port ?? 0) > 0) {
        p.happiness = Math.min(100, p.happiness + 5);
        if (p.countryId !== null) withPort.add(p.countryId);
      }
      for (const id of withPort) {
        const c = st.countries.get(id);
        if (c) c.treasury += 50;
      }
      out.push(`+5 de contento en los puertos y +50 de oro para ${withPort.size} reinos con puerto.`);
      break;
    }
  }
  st.save();
  return out;
}

/** El Máster elige el cambio de la época: se aplica, sale en la Gaceta y en Discord. */
export function chooseChange(id: unknown, kind: unknown) {
  const e = get(id);
  if (e.status !== 'pendiente') throw new WorldError('Esa época ya tiene su cambio.');
  const p = e.proposals.find((x) => x.kind === kind);
  if (!p) throw new WorldError('Ese cambio no está entre las propuestas.');
  const def = EPOCH_CHANGES[p.kind];
  const lines = apply(p.kind);
  e.chosen = p.kind;
  e.status = 'aplicada';
  put(e);
  addNews(`${def.icon} Empieza una nueva edad: ${def.title}`, `${p.text} ${lines.join(' ')}`, []);
  record(null, 'mesa', `elige el cambio de la ${e.name}: ${def.title} (${lines.join(' ')})`);
  epochAnnounce(`${def.icon} ${def.title}`, `${p.text}\n\n${lines.join('\n')}`, `Así empieza la época que sigue a la ${e.name}`);
}

/** El Máster cierra la época ahora (por si quiere hacerlo a mano). */
export function masterClose() {
  const y = worldState().data.turn?.year ?? 0;
  const n = closeEpoch(y - 1);
  if (!n) throw new WorldError('Ya hay una época cerrada hasta el año pasado.');
  const d = worldState().data as { news?: News[] };
  d.news ??= [];
  d.news.push(n);
  worldState().save();
  void enrichAndAnnounce();
}
