// Consejeros con voz: el canciller, el mariscal, el tesorero y el obispo dan
// un consejo breve en primera persona. Con la IA local encendida lo escriben
// ellos (con la historia, los personajes, los sucesos, los vecinos y los
// motivos secretos); si no, plantillas. Se guarda por año para no cargar la
// tarjeta gráfica.
import { z } from 'zod';
import { armySize, COUNCIL_ROLES, councilRoleName, OBJECTIVE_KINDS, toleranceLabel, type Counsel, type CounselLine, type CounselRole, type Country, type Councillor } from '@risk/shared';
import { db } from './db.js';
import { worldState } from './world.js';
import { courtOf } from './court.js';
import { atWarWith, relation } from './diplomacy.js';
import { buildRealmContext, realmContextText } from './realmContext.js';
import { churchView, powers, reputation } from './powers.js';
import { motiveHints } from './objectives.js';
import { ollamaAlive, ollamaJson } from './ollamaProvider.js';

db.exec('CREATE TABLE IF NOT EXISTS counsel_cache (country INTEGER NOT NULL, year INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (country, year))');

const ROLES: CounselRole[] = ['chancellor', 'marshal', 'treasurer', 'bishop'];
const roleName = (r: CounselRole) => COUNCIL_ROLES.find((x) => x.id === r)!.name;
const year = () => worldState().data.turn?.year ?? 0;
const thinking = new Set<string>();

function read(country: number, y: number): Counsel | null {
  const row = db.prepare('SELECT data FROM counsel_cache WHERE country = ? AND year = ?').get(country, y) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as Counsel) : null;
}
function write(country: number, c: Counsel) {
  db.prepare('INSERT OR REPLACE INTO counsel_cache (country, year, data) VALUES (?, ?, ?)').run(country, c.year, JSON.stringify(c));
}

/** Pista para un motivo (lo que diría el canciller para cumplirlo). */
function hint(c: Country): string {
  const o = motiveHints(c.id)[0];
  if (!o) return '';
  const t = o.target !== null ? worldState().countries.get(o.target)?.name ?? '' : '';
  const left = o.deadline - year();
  const how: Record<string, string> = {
    conquer: `para recuperar lo que es nuestro hará falta un ejército en la frontera de ${t}`,
    vengeance: `una sola victoria contra ${t} lavaría la afrenta`,
    tribute: `si ${t} se ve débil o amenazado, aceptará pagar tributo; proponédselo en Diplomacia`,
    excommunicate: `denunciad a ${t} ante nuestra sede sagrada; con nuestro favor alto, nos escucharán`,
    holyWar: `reunid un ejército en la frontera de ${t}: una sola victoria contentaría a nuestra fe`,
    trade: `proponed a ${t} una ruta comercial en Diplomacia, aunque haya que endulzarla`,
    ally: `ofreced a ${t} una alianza o un pacto defensivo, y cumplidlo`,
    marry: `buscad entre sus herederos y los nuestros una buena pareja y proponed la boda`,
    visit: `que vuestra majestad viaje a la capital de ${t}; llegaréis al acabar el año`,
    coalitionThreat: `fundad la coalición contra ${powers().threat.name} e invitad a los demás reyes`,
  };
  return ` Sobre nuestro asunto reservado (${OBJECTIVE_KINDS[o.kind].name.toLowerCase()}): ${how[o.kind]}. ${left <= 1 ? 'Y el tiempo se acaba.' : `Quedan ${left} años.`}`;
}

/** Consejos de plantilla según el estado del reino y el carácter de cada consejero. */
function templates(c: Country): CounselLine[] {
  const st = worldState();
  const ctx = buildRealmContext(c);
  const court = courtOf(c);
  const who = (r: CounselRole): Councillor | undefined => court.council.find((x) => x.role === r);
  const has = (x: Councillor | undefined, t: string) => !!x?.traits.includes(t as never);
  const wars = atWarWith(c.id).filter((id) => st.countries.get(id)?.ownerId);
  const threat = powers().threat;
  const threatNear = threat.active && !threat.defeated && threat.countryId !== null && (st.data.armies ?? []).some((a) => a.countryId === threat.countryId);
  const enemyMen = Math.max(0, ...wars.map((id) => (st.data.armies ?? []).filter((a) => a.countryId === id).reduce((s, a) => s + armySize(a.units), 0)));
  const ch = churchView(c.id);
  const worst = ctx.relations.filter((r) => st.countries.get(r.id)?.ownerId).sort((a, b) => a.value - b.value)[0];
  const best = ctx.relations.filter((r) => st.countries.get(r.id)?.ownerId).sort((a, b) => b.value - a.value)[0];
  const calls = powers().calls.filter((x) => x.ally === c.id);
  const lines: CounselLine[] = [];
  const add = (role: CounselRole, text: string, stance: CounselLine['stance']) => {
    const x = who(role);
    lines.push({ role, who: x?.name ?? `el ${councilRoleName(role, c.religion).toLowerCase()}`, title: councilRoleName(role, c.religion), text, stance });
  };

  // Canciller: diplomacia, llamadas a las armas y motivos.
  {
    let t = calls.length
      ? `Majestad, ${st.countries.get(calls[0].caller)?.name} nos llama a las armas por nuestro ${calls[0].bond}. Si no acudimos, todas las cortes sabrán que nuestra palabra no vale nada.`
      : wars.length
        ? `Majestad, la guerra con ${wars.map((id) => st.countries.get(id)?.name).join(' y ')} nos aísla. Buscad aliados antes que enemigos: una paz a tiempo vale más que una victoria tarde.`
        : worst && worst.value < -20
          ? `Majestad, ${worst.name} nos mira con malos ojos. Yo enviaría una embajada antes de que alguien les ofrezca una alianza contra nosotros.`
          : best && best.value > 20
            ? `Majestad, ${best.name} es hoy nuestro mejor amigo. Es el momento de atarlo con un pacto, antes de que cambie el viento.`
            : `Majestad, las cortes vecinas están tranquilas. Es buen momento para tejer alianzas sin prisa.`;
    if (reputation(c.id) < 35) t += ' Y os lo digo con respeto: nuestra fama de faltar a la palabra nos cierra puertas.';
    add('chancellor', t + hint(c), 'apoya');
  }
  // Mariscal: ejército, guerras y amenaza.
  {
    const m = who('marshal');
    const brave = has(m, 'valiente') || has(m, 'ambicioso');
    const t = threatNear
      ? `${threat.name} está a las puertas. Necesito hombres, majestad, y aliados que cubran nuestro flanco. Con lo que tenemos (${ctx.men.toLocaleString('es-ES')} hombres) no aguantaremos solos.`
      : wars.length
        ? enemyMen > ctx.men
          ? `El enemigo nos supera en número. Yo no atacaría: fortificad la frontera y que vengan ellos a romperse los dientes contra nuestras murallas.`
          : `Les superamos, majestad. Dadme la orden y en un año ondeará nuestra bandera en su capital.`
        : brave
          ? `Un ejército que no marcha se pudre en los cuarteles. ${worst ? `${worst.name} es débil y nos odia: ¿a qué esperamos?` : 'Buscadle un enemigo a nuestras espadas.'}`
          : `Tenemos ${ctx.men.toLocaleString('es-ES')} hombres bajo las armas. Mantenedlos pagados y entrenados: la paz se guarda con la mano en la espada.`;
    add('marshal', t, brave && !wars.length ? 'discrepa' : 'advierte');
  }
  // Tesorero: oro, ingresos y peticiones de la fe.
  {
    const tr = who('treasurer');
    const greedy = has(tr, 'codicioso');
    const t = ctx.gold < 150
      ? `Las arcas están vacías, majestad. Ni una leva más ni un banquete más: si no subimos los impuestos o firmamos rutas comerciales, el año que viene no pagaremos a la tropa.`
      : ctx.gold > ctx.income * 3
        ? `Tenemos ${ctx.gold.toLocaleString('es-ES')} de oro guardados. El oro quieto no da intereses: invertid en caminos, mercados o en una buena boda.`
        : `Ingresamos unos ${ctx.income.toLocaleString('es-ES')} de oro al año. Las cuentas cuadran, pero una guerra larga las desbarataría.`;
    const demand = ch.demands[0];
    add('treasurer', t + (demand ? ` Y ${ch.authority.faith} pide ${demand.gold} de oro ${demand.kind === 'diezmo' ? 'de diezmo' : 'para la guerra santa'}: ${greedy ? 'yo daría largas' : 'pagar es caro, negarse sale más caro'}.` : ''), greedy && demand ? 'discrepa' : 'advierte');
  }
  // El consejero de la fe (obispo, druida, cadí…): su fe y el ánimo del pueblo.
  {
    const au = ch.authority;
    const foe = ch.others.filter((o) => o.tolerance <= -50).sort((a, b) => a.tolerance - b.tolerance)[0];
    const t = ch.excommunicated
      ? `Majestad, ${au.faith} nos ha declarado anatema. Los templos cierran y el pueblo tiene miedo. Haced penitencia: pagad lo que pida ${au.seatName}, levantad templos, mostrad piedad, y el ${au.title} acabará perdonando.`
      : ch.favor >= 30
        ? `El ${au.title} ${au.leader} nos tiene en gran estima. Aprovechadlo: puede bendecir vuestras bodas y escuchar vuestras quejas contra otros reyes de nuestra fe.`
        : ch.favor <= -20
          ? `En ${au.seatName} están disgustados con nosotros, majestad. Si seguimos así, el ${au.title} podría declararnos anatema. Una procesión o un templo calmarían los ánimos.`
          : `El pueblo reza y paga el diezmo; ${au.faith} ni nos ama ni nos odia. Un gesto de piedad no nos vendría mal.`;
    const extra = foe ? ` Y no os fiéis de los fieles de ${foe.faith}: nuestra fe y la suya ${toleranceLabel(foe.tolerance)}.` : '';
    add('bishop', t + extra + (ctx.stability < 40 ? ' Y el pueblo está descontento: una fiesta religiosa lo calmaría.' : ''), ch.favor < 0 ? 'advierte' : 'apoya');
  }
  return lines;
}

/** La IA escribe el consejo de los cuatro (en segundo plano) y lo guarda. */
async function aiCounsel(c: Country, y: number) {
  const key = `${c.id}:${y}`;
  if (thinking.has(key)) return;
  thinking.add(key);
  try {
    const court = courtOf(c);
    const people = ROLES.map((r) => {
      const x = court.council.find((k) => k.role === r);
      return `${councilRoleName(r, c.religion)}: ${x ? `${x.name} (${x.traits.join(', ')}; ambición: ${x.ambition}; lealtad ${x.loyalty})` : 'vacante'}`;
    }).join('\n');
    const motives = motiveHints(c.id).map((o) => `- ${OBJECTIVE_KINDS[o.kind].name}: ${o.goal} (plazo: ${o.deadline})`).join('\n') || '- ninguno';
    const ch = churchView(c.id);
    const p = powers();
    const out = await ollamaJson(
      z.object({ lines: z.array(z.object({ role: z.enum(['chancellor', 'marshal', 'treasurer', 'bishop']), text: z.string(), stance: z.enum(['apoya', 'advierte', 'discrepa']) })) }),
      'Eres el consejo real de un reino barroco inventado (siglo XVII) en un juego de rol por turnos. Cuatro consejeros (canciller, mariscal, tesorero y el consejero de la fe del reino) dan cada uno un consejo breve al rey en primera persona, en español, con tratamiento de majestad: 2-3 frases, máximo 60 palabras cada uno. Cada uno habla según su cargo y su carácter, y pueden discrepar entre ellos. Se basan en la situación real del reino (guerras, oro, ejército, su fe, vecinos, sucesos, amenaza exterior). El mundo es inventado: no menciones lugares, religiones ni personajes del mundo real (nada de Roma, Papa, Cristo, Meca…); usa solo los nombres del contexto. El canciller da además una pista discreta para avanzar en los motivos secretos. Sin cifras de juego inventadas. Responde solo con el JSON.',
      `CONTEXTO DEL REINO:\n${realmContextText(buildRealmContext(c))}\n\nCONSEJEROS:\n${people}\n\nFE DEL REINO: ${ch.authority.faith}, guiada por el ${ch.authority.title} ${ch.authority.leader} desde ${ch.authority.seatName}; favor ${ch.favor} (${ch.standing}); otras fes: ${ch.others.map((o) => `${o.faith} (${toleranceLabel(o.tolerance)})`).join(', ') || 'ninguna'}${ch.demands.length ? `, pide ${ch.demands.map((d) => `${d.gold} de oro (${d.kind})`).join(', ')}` : ''}.\nAMENAZA EXTERIOR: ${p.threat.active && !p.threat.defeated ? `${p.threat.name}, de ${p.threat.leader}, por el ${p.threat.side}` : 'ninguna'}.\nREPUTACIÓN DEL REINO: ${reputation(c.id)}/100.\nMOTIVOS SECRETOS:\n${motives}\n\nEscribe los cuatro consejos.`,
      c.id,
    );
    const base = templates(c);
    const lines = ROLES.map((r) => {
      const ai = out.lines.find((l) => l.role === r);
      const t = base.find((l) => l.role === r)!;
      return ai && ai.text.trim().length > 20 ? { ...t, text: ai.text.trim().replace(/\s+/g, ' ').slice(0, 500), stance: ai.stance } : t;
    });
    write(c.id, { year: y, source: 'IA', lines });
  } catch {
    /* sin IA: se quedan las plantillas */
  } finally {
    thinking.delete(key);
  }
}

/** El consejo de este año (de la caché, de la IA o de plantillas). */
export async function counselFor(c: Country, refresh = false): Promise<Counsel> {
  const y = year();
  const cached = read(c.id, y);
  if (cached && !refresh && cached.source === 'IA') return cached;
  const base: Counsel = { year: y, source: 'plantillas', lines: templates(c) };
  if (await ollamaAlive()) {
    if (refresh || !cached) void aiCounsel(c, y);
    return { ...base, pending: thinking.has(`${c.id}:${y}`) };
  }
  return base;
}

/** Relación (para que la plantilla no dependa de importar todo). */
export { relation };
