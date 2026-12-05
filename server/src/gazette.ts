// La Gaceta: periódico anual escrito a partir de lo que ha pasado en el año
// (batallas, conquistas, revueltas, economía) más rumores, ciertos o no.
import { GENERAL_TRAITS, TERRAINS, UNIT_TYPES, type Article, type Gazette, type Units } from '@risk/shared';
import type { worldState } from './world.js';
import type { EventOutcome } from './events.js';

type State = ReturnType<typeof worldState>;

export interface BattleLog {
  province: number;
  terrain: number;
  attacker: number;
  defender: number | null;
  attackerArmies: { name: string; general: string; trait: string; units: Units }[];
  defenderArmies: { name: string; general: string; trait: string; units: Units }[];
  attMen: number;
  defMen: number;
  attLoss: number;
  defLoss: number;
  attackerWins: boolean;
  river: boolean;
  walls: number;
  garrison: boolean;
}

export interface YearLog {
  year: number;
  battles: BattleLog[];
  conquests: { province: number; from: number | null; to: number }[];
  recruits: { country: number; province: number; type: string; amount: number }[];
  revolts: { province: number; country: number }[];
  independences: { province: number; from: number }[];
  bankrupt: number[];
  disbanded: { country: number; army: string; men?: number }[];
  income: Map<number, { income: number; upkeep: number }>;
  capitalsLost?: { country: number; province: number; newCapital: number | null }[];
  events?: EventOutcome[];
  press?: { country: number; kind: 'propaganda' | 'rumor'; text: string }[];
  diplo?: { title: string; lines: string[]; countries: number[] }[];
  church?: { title: string; lines: string[]; countries: number[] }[];
  threat?: { title: string; lines: string[]; countries: number[] }[];
  deeds?: { line: string; country: number }[];
  naval?: import('./naval.js').NavalLog[];
  master?: import('./lore.js').MasterArticle[];
}

const fmt = (n: number) => Math.round(n).toLocaleString('es-ES');

export function buildGazette(log: YearLog, st: State, rand: () => number): Gazette {
  const pick = <T>(a: readonly T[]) => a[Math.floor(rand() * a.length)];
  const cname = (id: number | null) => (id === null || id < 0 ? 'tierras libres' : st.countries.get(id)?.name ?? 'un reino desaparecido');
  const pname = (id: number) => st.provinces.get(id)?.name ?? 'una provincia olvidada';
  const king = (id: number | null) => {
    const r = id !== null ? st.countries.get(id)?.ruler : null;
    return r ? `${r.title} ${r.name}` : 'su gobierno';
  };
  const articles: Article[] = [];
  const rumorsPaid: string[] = [];

  // Batallas, narradas por fases.
  for (const b of log.battles) {
    const att = cname(b.attacker);
    const def = b.garrison ? `la guarnición de ${pname(b.province)}` : cname(b.defender);
    const terrain = TERRAINS[b.terrain]?.name.toLowerCase() ?? 'campo abierto';
    const ga = b.attackerArmies[0];
    const gd = b.defenderArmies[0];
    const comp = (u: Units) => UNIT_TYPES.filter((t) => u[t.id] > 0).map((t) => `${fmt(u[t.id])} de ${t.name.toLowerCase()}`).join(', ');
    const traitName = (id: string) => GENERAL_TRAITS.find((t) => t.id === id)?.name.toLowerCase() ?? '';
    const winner = b.attackerWins ? att : def;
    const body = [
      `Despliegue. ${ga ? `${ga.general}, general ${traitName(ga.trait)} de ${att}, avanzó sobre ${pname(b.province)} con ${fmt(b.attMen)} hombres (${comp(b.attackerArmies.reduce((s, a) => addUnits(s, a.units), zero()))})` : `Las tropas de ${att} avanzaron sobre ${pname(b.province)}`}. ` +
        (b.garrison
          ? `Los esperaba la guarnición, unos ${fmt(b.defMen)} vecinos armados${b.walls ? ` tras sus murallas` : ''}.`
          : `${gd ? `${gd.general} los esperaba con ${fmt(b.defMen)} soldados` : `Los esperaban ${fmt(b.defMen)} soldados`} de ${def}.`),
      `Choque. ${pick([
        `La lucha se libró en ${terrain}, entre el barro y el humo de la pólvora.`,
        `Sobre el ${terrain} se oyeron los tambores desde el alba hasta la caída del sol.`,
        `El ${terrain} decidió buena parte de la jornada.`,
      ])}${b.river ? ' Los atacantes tuvieron que cruzar el río bajo el fuego enemigo.' : ''}${b.walls && b.defenderArmies.length ? ' Las murallas dieron ventaja a los defensores.' : ''}`,
      `Desenlace. ${b.attackerWins
        ? pick([`${att} rompió las líneas y se adueñó del campo.`, `Los defensores cedieron y ${att} se quedó con la plaza.`, `La victoria fue para ${att}, que persiguió a los vencidos hasta el anochecer.`])
        : pick([`${def} resistió y los atacantes se retiraron.`, `El asalto fracasó: ${def} conserva ${pname(b.province)}.`, `Tras horas de combate, ${att} tuvo que replegarse.`])}`,
      `Bajas. ${att}: ${fmt(b.attLoss)} caídos. ${b.garrison ? 'Guarnición' : def}: ${fmt(b.defLoss)} caídos.`,
    ];
    articles.push({
      kind: 'battle',
      title: `${b.attackerWins ? 'Victoria' : 'Derrota'} de ${att} en ${pname(b.province)}`,
      body,
      countries: [b.attacker, ...(b.defender !== null ? [b.defender] : [])],
    });
    void winner;
  }

  // Conquistas sin batalla e independencias.
  for (const c of log.conquests) {
    if (log.battles.some((b) => b.province === c.province)) continue;
    articles.push({
      kind: 'conquest',
      title: `${cname(c.to)} ocupa ${pname(c.province)}`,
      body: [`Las tropas de ${cname(c.to)} entraron en ${pname(c.province)} sin encontrar resistencia. ${c.from !== null ? `${cname(c.from)} pierde así una de sus provincias.` : 'Hasta ahora eran tierras sin señor.'}`],
      countries: [c.to, ...(c.from !== null ? [c.from] : [])],
    });
  }
  for (const lost of log.capitalsLost ?? []) {
    articles.push({
      kind: 'conquest',
      title: `¡Cae la capital de ${cname(lost.country)}!`,
      body: [`La corte de ${king(lost.country)} ha tenido que huir de ${pname(lost.province)}.${lost.newCapital ? ` La nueva capital es ${pname(lost.newCapital)}.` : ' El reino se queda sin capital.'}`],
      countries: [lost.country],
    });
  }
  for (const r of log.independences) {
    articles.push({
      kind: 'revolt',
      title: `${pname(r.province)} se declara independiente`,
      body: [`Hartos del gobierno de ${cname(r.from)}, los vecinos de ${pname(r.province)} expulsaron a los recaudadores y se proclaman libres.`],
      countries: [r.from],
    });
  }
  if (log.revolts.length) {
    articles.push({
      kind: 'revolt',
      title: log.revolts.length === 1 ? `Disturbios en ${pname(log.revolts[0].province)}` : `Revueltas en ${log.revolts.length} provincias`,
      body: [log.revolts.map((r) => `${pname(r.province)} (${cname(r.country)})`).join(', ') + '. Las autoridades piden calma; los campesinos, pan.'],
      countries: [...new Set(log.revolts.map((r) => r.country))],
    });
  }

  // Lo que los reyes han pagado por publicar.
  for (const p of log.press ?? []) {
    if (p.kind === 'propaganda') articles.push({ kind: 'propaganda', title: `Comunicado de ${cname(p.country)}`, body: [p.text], countries: [p.country] });
    else rumorsPaid.push(`${p.text} (Fuente: alguien bien informado.)`);
  }

  // El mar.
  for (const n of log.naval ?? []) articles.push({ kind: 'naval', title: n.title, body: n.lines, countries: n.countries, ...(n.scene ? { scene: n.scene } : {}) });

  // Cortes y diplomacia.
  for (const n of log.diplo ?? []) articles.push({ kind: 'event', title: n.title, body: n.lines, countries: n.countries });
  for (const n of log.church ?? []) articles.push({ kind: 'church', title: n.title, body: n.lines, countries: n.countries });
  for (const n of log.threat ?? []) articles.push({ kind: 'threat', title: n.title, body: n.lines, countries: n.countries });
  if (log.deeds?.length) articles.push({ kind: 'chronicle', title: 'Hazañas y traiciones', body: log.deeds.map((d) => d.line), countries: [...new Set(log.deeds.map((d) => d.country))] });

  // Sucesos y decisiones del año.
  for (const e of log.events ?? []) articles.push({ kind: e.countries.length ? 'event' : 'decree', title: e.title, body: e.lines, countries: e.countries });

  // Economía.
  const ranking = [...log.income].filter(([id]) => st.countries.has(id)).sort((a, b) => b[1].income - a[1].income);
  if (ranking.length) {
    const [rich, data] = ranking[0];
    articles.push({
      kind: 'economy',
      title: `${cname(rich)}, el reino más próspero del año`,
      body: [
        `Sus provincias rindieron ${fmt(data.income)} de oro, con ${fmt(data.upkeep)} gastados en mantener sus ejércitos.`,
        ...log.bankrupt.map((id) => `En cambio, las arcas de ${cname(id)} están vacías: sus soldados llevan meses sin paga y muchos han desertado.`),
      ],
      countries: [rich, ...log.bankrupt],
    });
  }
  const recruitsBy = new Map<number, number>();
  for (const r of log.recruits) recruitsBy.set(r.country, (recruitsBy.get(r.country) ?? 0) + r.amount);
  const topRecruit = [...recruitsBy].sort((a, b) => b[1] - a[1])[0];
  if (topRecruit && topRecruit[1] >= 500) {
    articles.push({
      kind: 'recruit',
      title: `${cname(topRecruit[0])} llama a filas`,
      body: [`Los banderines de enganche de ${king(topRecruit[0])} han reclutado ${fmt(topRecruit[1])} hombres este año. En las cortes vecinas se preguntan para qué.`],
      countries: [topRecruit[0]],
    });
  }

  // Tropas licenciadas: se cuenta para que el rey sepa que se han ido (y a dónde).
  const disbandedBy = new Map<number, { army: string; men?: number }[]>();
  for (const d of log.disbanded) disbandedBy.set(d.country, [...(disbandedBy.get(d.country) ?? []), d]);
  for (const [cid, list] of disbandedBy) {
    articles.push({
      kind: 'recruit',
      title: `${cname(cid)} licencia tropas`,
      body: [`Por orden de ${king(cid)} se disuelven ${list.map((d) => `${d.army}${d.men ? ` (${fmt(d.men)} hombres)` : ''}`).join(', ')}. Los soldados cuelgan las armas y vuelven a sus casas.`],
      countries: [cid],
    });
  }

  // Rumores: unos ciertos (sacados de los hechos) y otros inventados.
  const kings = [...st.countries.values()].filter((c) => c.ruler);
  const rumors: string[] = [...rumorsPaid];
  if (kings.length) {
    for (let i = 0; i < 2 + Math.floor(rand() * 2); i++) {
      const c = pick(kings);
      const r = c.ruler!;
      const armies = (st.data.armies ?? []).filter((a) => a.countryId === c.id);
      const truths = [
        armies.length ? `Dicen que ${r.title.toLowerCase()} ${r.name} tiene ${armies.length} ${armies.length === 1 ? 'ejército listo' : 'ejércitos listos'} para marchar.` : `Dicen que ${cname(c.id)} no tiene un solo soldado en pie de guerra.`,
        `Se comenta que el tesoro de ${cname(c.id)} ${c.treasury > 500 ? 'rebosa de oro' : 'apenas da para pagar a la guardia'}.`,
        r.heirs.length ? `En la corte de ${cname(c.id)} ya se apuesta por quién sucederá a ${r.name}: ${r.heirs[0].name} parte con ventaja.` : `${r.title} ${r.name} no tiene herederos, y eso preocupa a sus nobles.`,
      ];
      const lies = [
        `Hay quien jura haber visto a ${r.title.toLowerCase()} ${r.name} reunirse en secreto con embajadores extranjeros.`,
        `Se rumorea que ${r.name} padece una enfermedad que oculta a la corte.`,
        `Algunos mercaderes aseguran que ${cname(c.id)} prepara una gran flota.`,
        `Corre la voz de que un tesoro enterrado ha aparecido en ${cname(c.id)}.`,
      ];
      const base = rand() < 0.55 ? pick(truths) : pick(lies);
      if (rumors.some((x) => x.startsWith(base))) continue;
      rumors.push(base + ' ' + pick(['(Fuente: una taberna del puerto.)', '(Fuente: un fraile que pasaba.)', '(Fuente: la lavandera de palacio.)', '(Fuente: un soldado borracho.)']));
    }
  }
  if (rumors.length) articles.push({ kind: 'rumor', title: 'Se dice, se comenta…', body: [...new Set(rumors)], countries: [] });

  // Crónica, si el año fue tranquilo.
  if (!log.battles.length && !log.conquests.length) {
    articles.unshift({
      kind: 'chronicle',
      title: pick(['Un año de paz', 'Calma en los reinos', 'Cosechas y silencio']),
      body: [pick([
        'No sonaron los cañones este año. Los campos dieron su fruto y los mercaderes recorrieron los caminos sin sobresaltos.',
        'Los reinos se observan en silencio. En las cortes se habla más de bodas que de batallas.',
        'Ni una sola batalla en todo el año. Los cronistas se aburren; los campesinos lo agradecen.',
      ])],
      countries: [],
    });
  }
  // Lo que ha resuelto el Máster va en portada: primero los comunicados globales.
  const master = log.master ?? [];
  articles.unshift(...master.filter((m) => m.kind === 'communique'), ...master.filter((m) => m.kind === 'master'));
  return { year: log.year, articles };
}

function zero(): Units {
  return { levies: 0, infantry: 0, cavalry: 0, artillery: 0 };
}

function addUnits(a: Units, b: Units): Units {
  return { levies: a.levies + b.levies, infantry: a.infantry + b.infantry, cavalry: a.cavalry + b.cavalry, artillery: a.artillery + b.artillery };
}
