// Lo urgente de la Mesa: junta lo que espera al Máster (peticiones y planes de
// la corte, actos de los dioses, acciones por revisar), lo ordena por urgencia
// y le pone una recomendación. Las reglas la dan al momento; si la IA local
// está encendida, la afina por detrás y se guarda para no repetirla.
import { z } from 'zod';
import { ACT_KINDS, COURT_REQUEST_KINDS, armySize, type CourtRequest, type DivineAct, type InboxAdvice, type InboxItem, type MasterRow } from '@risk/shared';
import { worldState } from './world.js';
import { talkMaster } from './talk.js';
import { divineMaster } from './divine.js';
import { masterList } from './lore.js';
import { ollamaAlive, ollamaJson } from './ollamaProvider.js';

const year = () => worldState().data.turn?.year ?? 0;
const aiAdvice = new Map<string, InboxAdvice>();
const thinking = new Set<string>();

const KIND_URGENCY: Partial<Record<CourtRequest['kind'], [number, string]>> = {
  conspiracion: [92, 'Una trama a punto de estallar'],
  guerra: [86, 'Cambia el mapa este año'],
  ejecutar: [80, 'Una vida en juego'],
  destituir: [66, 'Un cargo de la corte'],
  boda: [60, 'Una boda pendiente'],
  tierras: [56, 'Tierras o títulos'],
  orden: [50, 'Una orden del rey'],
  plan: [48, 'Un plan aceptado por el rey'],
  cargo: [46, 'Un cargo pedido'],
  oro: [40, 'Oro pedido'],
  perdon: [36, 'Un perdón'],
  audiencia: [32, 'Un súbdito espera'],
  favor: [30, 'Un favor'],
  promesa: [28, 'Una promesa del rey'],
};
const PLAN_URGENCY: Record<string, [number, string]> = {
  guerra: [88, 'Declarar la guerra'],
  marchar: [78, 'Ejércitos en marcha'],
  ejecutar: [80, 'Una vida en juego'],
  destituir: [66, 'Echar a alguien de la corte'],
  boda: [60, 'Una boda'],
  tierras: [56, 'Tierras o títulos'],
  nombrar: [52, 'Un cargo o título'],
  legitimar: [50, 'La sucesión'],
  oro: [42, 'Mucho oro'],
};

function menOf(country: number) {
  return (worldState().data.armies ?? []).filter((a) => a.countryId === country).reduce((s, a) => s + armySize(a.units), 0);
}

function courtItem(r: CourtRequest, loyaltyOf: (country: number, key: string) => number | null, plots: { country: number; leader: string; strength: number }[]): InboxItem {
  const st = worldState();
  const c = st.countries.get(r.country);
  const k = COURT_REQUEST_KINDS[r.kind];
  const planU = r.plan ? PLAN_URGENCY[r.plan.kind] : undefined;
  let [urgency, why] = planU ?? KIND_URGENCY[r.kind] ?? [35, 'Pendiente'];
  const old = year() - r.year;
  if (old > 0) {
    urgency += 8 * old;
    why += ` · espera desde hace ${old} año${old > 1 ? 's' : ''}`;
  }
  const cost = -(r.effect.gold ?? 0);
  const treasury = c?.treasury ?? 0;
  const target = r.plan?.target ?? r.effect.removes?.[0] ?? null;
  const loy = target ? loyaltyOf(r.country, target) : loyaltyOf(r.country, r.person);
  let advice: InboxAdvice;
  if (cost > 0 && cost > treasury) advice = { verdict: 'rechazar', why: `No hay oro: cuesta ${cost} y en las arcas hay ${Math.round(treasury)}.`, by: 'reglas' };
  else if (r.kind === 'conspiracion') {
    const plot = plots.find((p) => p.country === r.country && p.leader === r.person);
    const s = plot?.strength ?? 50;
    advice = s >= 70
      ? { verdict: 'aprobar', why: `La trama es fuerte (${s} %) y el rey no la vio venir: que salga bien da una historia.`, by: 'reglas' }
      : { verdict: 'rechazar', why: `La trama es débil (${s} %): lo lógico es que la guardia la descubra.`, by: 'reglas' };
  } else if (r.plan?.kind === 'guerra' || r.plan?.kind === 'marchar' || r.kind === 'guerra') {
    const mine = menOf(r.country);
    const foe = r.plan?.realm != null ? menOf(r.plan.realm) : 0;
    const foeName = r.plan?.realm != null ? st.countries.get(r.plan.realm)?.name ?? 'el enemigo' : 'el enemigo';
    advice = !foe || mine >= foe * 1.2
      ? { verdict: 'aprobar', why: `Tiene con qué: ${mine.toLocaleString('es-ES')} hombres${foe ? ` contra ${foe.toLocaleString('es-ES')} de ${foeName}` : ''}.`, by: 'reglas' }
      : mine < foe * 0.7
        ? { verdict: 'revisar', why: `Arriesgado: ${mine.toLocaleString('es-ES')} hombres contra ${foe.toLocaleString('es-ES')} de ${foeName}. Es su decisión, pero avísale.`, by: 'reglas' }
        : { verdict: 'aprobar', why: `Fuerzas parecidas con ${foeName}: será una guerra larga, pero es coherente.`, by: 'reglas' };
  } else if (r.plan?.kind === 'ejecutar' || r.plan?.kind === 'destituir' || r.kind === 'ejecutar' || r.kind === 'destituir') {
    advice = loy !== null && loy < 35
      ? { verdict: 'aprobar', why: `Es desleal (lealtad ${loy}): la corte lo entenderá.`, by: 'reglas' }
      : { verdict: 'revisar', why: `Es leal${loy !== null ? ` (lealtad ${loy})` : ''}: parecerá un capricho y su facción se enfadará. Aprueba si el rey lo quiere de verdad.`, by: 'reglas' };
  } else if (['tierras', 'nombrar', 'boda', 'legitimar', 'cargo'].includes(r.plan?.kind ?? r.kind)) {
    advice = loy === null || loy >= 50
      ? { verdict: 'aprobar', why: `${loy !== null ? `Es leal (${loy}) y ` : ''}es lo que el rey ha pedido.`, by: 'reglas' }
      : { verdict: 'revisar', why: `Poca lealtad (${loy}): darle poder puede volverse en contra del rey.`, by: 'reglas' };
  } else if (r.kind === 'audiencia') {
    advice = { verdict: 'aprobar', why: r.text.startsWith('El rey CONCEDE') ? 'El rey ya lo concedió: aprobar es cumplir su palabra.' : 'El rey lo negó: aprobar solo confirma que se fue con las manos vacías.', by: 'reglas' };
  } else advice = { verdict: 'aprobar', why: 'Es coherente con lo que habló el rey y no rompe nada.', by: 'reglas' };
  const fx = r.effects?.length ? r.effects : [r.effect.gold ? `${r.effect.gold > 0 ? '+' : ''}${r.effect.gold} oro` : '', r.effect.loyalty ? `lealtad ${r.effect.loyalty > 0 ? '+' : ''}${r.effect.loyalty}` : '', r.effect.contentment ? `contento ${r.effect.contentment > 0 ? '+' : ''}${r.effect.contentment}` : ''].filter(Boolean);
  return {
    key: `corte:${r.id}`, kind: 'corte', id: r.id, country: r.country, countryName: c?.name ?? '?', icon: k.icon,
    title: `${k.name} · ${r.who.split(',')[0]}`, text: r.text, effects: fx, urgency: Math.min(100, urgency), urgencyWhy: why, advice,
  };
}

function divineItem(a: DivineAct, d: ReturnType<typeof divineMaster>): InboxItem {
  const st = worldState();
  const god = Object.values(d.pantheons).flat().find((g) => g.id === a.god);
  const k = ACT_KINDS[a.kind];
  const fav = a.country !== null ? d.favor[a.country]?.[a.god] ?? 0 : 0;
  const urgency = 40 + a.power * 12 + (k.good === false ? 8 : 0) + (year() - a.year) * 8;
  const advice: InboxAdvice = k.good === false && fav > 10
    ? { verdict: 'revisar', why: `Es un castigo, pero ese reino tiene favor ${fav} con ${god?.name ?? 'el dios'}: quizá bajarle la fuerza.`, by: 'reglas' }
    : k.good === true && fav < -10
      ? { verdict: 'revisar', why: `Es un regalo, pero el favor es ${fav}: no lo merece mucho.`, by: 'reglas' }
      : { verdict: 'aprobar', why: `Encaja: ${a.reason}`, by: 'reglas' };
  return {
    key: `dios:${a.id}`, kind: 'dios', id: a.id, country: a.country, countryName: a.country !== null ? st.countries.get(a.country)?.name ?? '?' : 'El mundo', icon: k.icon,
    title: `${k.name} · ${god?.name ?? '?'}`, text: `${a.title}. ${a.text}`, effects: [`Fuerza ${a.power} de 3`], urgency: Math.min(100, urgency), urgencyWhy: a.power >= 3 ? 'Un acto muy fuerte' : k.good === false ? 'Un castigo divino' : 'Un acto de los dioses', advice,
  };
}

function actionItem(r: MasterRow): InboxItem | null {
  const a = r.action;
  if (!a || a.annulled) return null;
  const review = !!a.auto?.review && !a.manual;
  const council = !!a.byCouncil && !a.manual;
  const unsolved = !a.result && !a.manual;
  if (!review && !council && !unsolved) return null;
  return {
    key: `accion:${r.country}`, kind: 'accion', id: r.country, country: r.country, countryName: r.name, icon: '✍',
    title: `Acción del año · ${a.title}`, text: a.text.slice(0, 400), effects: (a.result?.effectsText ?? []).slice(0, 6),
    urgency: review ? 70 : unsolved ? 62 : 38, urgencyWhy: review ? 'La Mesa no la entendió del todo' : unsolved ? 'Aún sin resolver' : 'La escribió el consejo, no el rey',
    advice: { verdict: 'revisar', why: review ? 'Léela y retoca los efectos: la Mesa automática dudó.' : unsolved ? 'Pulsa «Abrir» para resolverla.' : 'El rey no escribió nada: mira si te vale lo del consejo.', by: 'reglas' },
  };
}

const adviceSchema = z.object({ veredicto: z.enum(['aprobar', 'rechazar', 'revisar']), porque: z.string().max(400) });

function askAi(item: InboxItem) {
  if (thinking.has(item.key) || aiAdvice.has(item.key) || item.kind === 'accion') return;
  thinking.add(item.key);
  void (async () => {
    try {
      if (!(await ollamaAlive())) return;
      const c = item.country !== null ? worldState().countries.get(item.country) : undefined;
      const ctx = c ? `Reino: ${c.name}. Oro en las arcas: ${Math.round(c.treasury)}. Hombres en armas: ${menOf(c.id)}.` : 'Afecta a todo el mundo.';
      const out = await ollamaJson(adviceSchema,
        'Eres el ayudante del Máster de un juego de rol por turnos de reyes barrocos. Le recomiendas si aprobar, rechazar o revisar algo que espera su decisión. Piensa en que la historia sea buena, coherente con el reino y justa con los jugadores. Responde en español, en una o dos frases cortas, sin inventar cifras.',
        `${ctx}\nQué espera: ${item.title}.\n${item.text}\nSi se aprueba: ${item.effects.join('; ') || 'nada concreto'}.\nLo que dicen las reglas: ${item.advice.verdict} (${item.advice.why}).`,
        item.country ?? 0, 90_000);
      aiAdvice.set(item.key, { verdict: out.veredicto, why: out.porque.trim().slice(0, 300), by: 'IA' });
    } catch {
      /* se queda la de las reglas */
    } finally {
      thinking.delete(item.key);
    }
  })();
}

export function masterInbox(): InboxItem[] {
  const t = talkMaster();
  const loyaltyOf = (country: number, key: string) => t.custom[country]?.find((p) => p.key === key)?.loyalty ?? null;
  const items: InboxItem[] = [];
  for (const r of t.requests.filter((x) => x.status === 'pending')) items.push(courtItem(r, loyaltyOf, t.plots));
  const d = divineMaster();
  for (const a of d.acts.filter((x) => x.status === 'pending')) items.push(divineItem(a, d));
  for (const r of masterList()) {
    const it = actionItem(r);
    if (it) items.push(it);
  }
  items.sort((a, b) => b.urgency - a.urgency);
  for (const it of items) {
    const ai = aiAdvice.get(it.key);
    if (ai) it.advice = ai;
    // De dos en dos y de lo más urgente a lo menos: la IA también la usan las cortes de los reyes.
    else if (thinking.size < 2) askAi(it);
    if (thinking.has(it.key)) it.thinking = true;
  }
  return items;
}
