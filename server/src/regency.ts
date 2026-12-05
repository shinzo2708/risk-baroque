// El consejo actúa por el rey ausente: si un rey no escribe su acción del año,
// a pocas horas del cierre (o al cerrarse) su canciller escribe una prudente,
// acorde al reino y a sus motivos: con la IA local si está encendida, si no
// con plantillas. Nunca guerras, licencias ni grandes levas. Va marcada «del
// consejo» y el Máster la ve y la retoca en la Mesa como cualquier otra.
import { z } from 'zod';
import { OBJECTIVE_KINDS, type Country } from '@risk/shared';
import { worldState } from './world.js';
import { courtOf } from './court.js';
import { atWarWith } from './diplomacy.js';
import { readAction, setCouncilAction } from './lore.js';
import { buildRealmContext, realmContextText } from './realmContext.js';
import { motiveHints } from './objectives.js';
import { churchView, powers } from './powers.js';
import { ollamaAlive, ollamaJson } from './ollamaProvider.js';
import { record } from './activity.js';

/** Con cuánto tiempo antes del cierre el consejo se pone a escribir (3 horas). */
export const COUNCIL_LEAD_MS = 3 * 60 * 60 * 1000;

const year = () => worldState().data.turn?.year ?? 0;
const thinking = new Set<number>();

function kingsWithoutAction(): Country[] {
  const y = year();
  return [...worldState().countries.values()].filter((c) => c.ownerId && !c.npc && c.capital !== null && !readAction(c.id, y));
}

/** Acción prudente de plantilla, según cómo va el reino y su motivo más urgente. */
export function councilTemplate(c: Country, salt = 0): { title: string; text: string } {
  const st = worldState();
  const ctx = buildRealmContext(c);
  const chancellor = courtOf(c).council.find((x) => x.role === 'chancellor')?.name ?? 'el canciller';
  const king = c.ruler ? `${c.ruler.title.toLowerCase()} ${c.ruler.name}` : 'su majestad';
  const intro = `Sin órdenes de ${king} este año, ${chancellor} reúne al consejo y decide, con prudencia,`;
  const t = powers().threat;
  const threatNear = t.active && !t.defeated && t.countryId !== null && (st.data.armies ?? []).some((a) => a.countryId === t.countryId);
  const parts: { title: string; text: string }[] = []; // lo urgente primero
  if (atWarWith(c.id).length || threatNear) parts.push({ title: 'El consejo refuerza las defensas', text: `${intro} revisar las murallas de las provincias de frontera, abastecer los graneros de las plazas fuertes y doblar la guardia en los caminos. No se recluta a nadie nuevo ni se mueve el ejército: solo se prepara el reino para resistir.` });
  if (ctx.gold < 200) parts.push({ title: 'Austeridad en la corte', text: `${intro} recortar los gastos de la corte, revisar las cuentas de los recaudadores y aplazar las obras que no sean urgentes, sin subir los impuestos al pueblo.` });
  if (ctx.stability < 45) parts.push({ title: 'Pan y fiestas para el pueblo', text: `${intro} repartir grano de los almacenes reales en ${ctx.capital} y celebrar unas fiestas modestas en la plaza mayor para calmar los ánimos.` });
  const ch = churchView(c.id);
  if (ch.favor < -10) parts.push({ title: 'Una ofrenda en el templo mayor', text: `${intro} hacer una ofrenda en el templo mayor de ${ctx.capital} y celebrar una procesión para recuperar el favor de ${ch.authority.faith}.` });
  const motive = motiveHints(c.id).find((o) => ['trade', 'ally', 'marry', 'visit'].includes(o.kind) && o.target !== null);
  if (motive) {
    const other = st.countries.get(motive.target!)?.name ?? 'un reino vecino';
    parts.push({ title: `Embajada de cortesía a ${other}`, text: `${intro} enviar una embajada de cortesía a la corte de ${other}, con regalos modestos y una carta de amistad, para tantear ${OBJECTIVE_KINDS[motive.kind].name.toLowerCase() === 'matrimonio prometido' ? 'una futura boda' : 'un acuerdo'} sin comprometer al reino.` });
  }
  if (parts.length) return parts[0];
  const calm = [
    { title: 'Caminos y graneros', text: `${intro} arreglar los caminos que unen ${ctx.capital} con las provincias y llenar los graneros reales por si viene un mal año.` },
    { title: 'Mercados en orden', text: `${intro} poner orden en los mercados del reino, revisar pesos y medidas y proteger a los mercaderes en los caminos.` },
  ];
  return calm[salt % calm.length];
}

/** La IA escribe la acción prudente del consejo (si está encendida). */
async function councilWithAi(c: Country): Promise<{ title: string; text: string } | null> {
  if (!(await ollamaAlive())) return null;
  const chancellor = courtOf(c).council.find((x) => x.role === 'chancellor')?.name ?? 'el canciller';
  const motives = motiveHints(c.id).map((o) => `- ${OBJECTIVE_KINDS[o.kind].name}: ${o.goal}`).join('\n') || '- ninguno';
  try {
    const out = await ollamaJson(
      z.object({ title: z.string(), text: z.string() }),
      'Eres el canciller de un reino barroco inventado (siglo XVII) en un juego de rol. El rey no ha dado órdenes este año, así que el consejo decide por él. Escribe en español una acción del año PRUDENTE: título corto y texto de 60 a 140 palabras, en tercera persona («El canciller X, sin órdenes de su majestad, …»). Debe encajar con la situación del reino y, si se puede, acercarlo con cuidado a uno de sus motivos. PROHIBIDO: declarar guerras, atacar, conquistar, licenciar o disolver ejércitos, reclutar grandes levas, cambiar leyes, subir impuestos con fuerza, romper pactos, intrigas o asesinatos. Valen: obras, graneros, defensa pasiva, fiestas modestas, ofrendas, embajadas de cortesía, comercio. El mundo es inventado: no uses nombres del mundo real. Responde solo con el JSON.',
      `CONTEXTO DEL REINO:\n${realmContextText(buildRealmContext(c))}\n\nCANCILLER: ${chancellor}\nMOTIVOS SECRETOS:\n${motives}\n\nEscribe la acción prudente del consejo.`,
      c.id,
    );
    const title = out.title.trim().slice(0, 90);
    const text = out.text.trim().replace(/\s+/g, ' ').slice(0, 1500);
    // Por si acaso: si se le escapa algo arriesgado, se usa la plantilla.
    if (title.length < 3 || text.length < 40 || /guerra|atac|invad|conquist|licenci|disolv|asesin|leva masiva|romper el pacto/i.test(`${title} ${text}`)) return null;
    return { title, text };
  } catch {
    return null;
  }
}

/** Escribe la acción del consejo de un reino (si el rey sigue sin escribir la suya). */
async function actFor(c: Country) {
  if (thinking.has(c.id)) return;
  thinking.add(c.id);
  try {
    const t = (await councilWithAi(c)) ?? councilTemplate(c, c.id + year());
    if (readAction(c.id, year())) return; // el rey escribió mientras tanto
    setCouncilAction(c, t.title, t.text);
    record(c.id, 'accion', `el consejo escribe la acción del año (el rey no la había escrito): «${t.title}»`, { who: 'consejo' });
    console.log(`[consejo] ${c.name}: «${t.title}»`);
  } finally {
    thinking.delete(c.id);
  }
}

/** Cada poco: si quedan menos de 3 horas para el cierre, el consejo actúa por los reyes que faltan. */
export function councilTick() {
  const st = worldState();
  const t = st.data.turn;
  if (!st.meta.started || !t?.deadline) return;
  const left = t.deadline - Date.now();
  if (left > COUNCIL_LEAD_MS || left <= 0) return;
  for (const c of kingsWithoutAction()) void actFor(c);
}

/** Al cerrar el año, por si no dio tiempo: plantilla al momento (sin IA) para los que falten. */
export function councilAtClose() {
  for (const c of kingsWithoutAction()) {
    const t = councilTemplate(c, c.id + year());
    setCouncilAction(c, t.title, t.text);
    record(c.id, 'accion', `el consejo escribe la acción del año al cerrarse (el rey no la había escrito): «${t.title}»`, { who: 'consejo', source: 'año' });
  }
}
