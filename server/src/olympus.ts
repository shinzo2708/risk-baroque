// El salseo de los dioses, al estilo de los panteones griegos: esposos,
// amantes secretos, hermanos, padres e hijos, rivales y guerras entre dioses.
// Cada año pasa algo en el cielo (infidelidades descubiertas, robos, duelos,
// reconciliaciones, semidioses nacidos de mortales, guerras divinas) y los
// reinos de sus fieles acaban en medio.
import { RELIGIONS, type God, type GodRelation, type GodRelationKind, type Gossip } from '@risk/shared';
import { worldState } from './world.js';

interface OlympusState {
  relations: Record<string, GodRelation[]>;
  gossip: Gossip[];
}

function os(): OlympusState {
  const d = worldState().data as unknown as { olympus?: OlympusState; divine?: { pantheons: Record<string, God[]> } };
  d.olympus ??= { relations: {}, gossip: [] };
  const o = d.olympus;
  for (const rel of RELIGIONS) {
    const gods = d.divine?.pantheons?.[rel.id] ?? [];
    if (gods.length >= 2 && !o.relations[rel.id]?.length) o.relations[rel.id] = initialRelations(rel.id, gods);
  }
  return o;
}

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(r: () => number, a: readonly T[]) => a[Math.floor(r() * a.length)];

/** Un panteón nace con su matrimonio, su familia, sus rivalidades… y un amor secreto. */
function initialRelations(religion: string, gods: God[]): GodRelation[] {
  let h = 2166136261;
  for (const ch of 'olimpo:' + religion) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const r = seeded(h >>> 0);
  const out: GodRelation[] = [];
  const taken = new Set<string>();
  const add = (a: God, b: God, kind: GodRelationKind, secret = false) => {
    const k = [a.id, b.id].sort().join('|');
    if (a.id === b.id || taken.has(k)) return false;
    taken.add(k);
    out.push({ a: a.id, b: b.id, kind, since: 0, ...(secret ? { secret: true } : {}) });
    return true;
  };
  const males = gods.filter((g) => !g.female), females = gods.filter((g) => g.female);
  // El matrimonio divino: el dios de la guerra o el del sol suelen ser el rey del cielo.
  const king = gods.find((g) => g.domain === 'sol' || g.domain === 'tormenta') ?? gods[0];
  const queen = (king.female ? males : females).find((g) => g.id !== king.id) ?? gods.find((g) => g.id !== king.id)!;
  add(king, queen, 'esposos');
  // Familia.
  const rest = gods.filter((g) => g.id !== king.id && g.id !== queen.id);
  if (rest[0]) add(king, rest[0], 'padre');
  if (rest[1]) add(queen, rest[1], 'padre');
  if (rest[0] && rest[1]) add(rest[0], rest[1], 'hermanos');
  // El amor secreto: uno de los esposos con otro dios.
  const lover = rest.find((g) => g.female !== queen.female) ?? rest[0];
  if (lover) add(queen, lover, 'amantes', true);
  // Rivalidades.
  for (let i = 0; i < 2; i++) {
    const a = pick(r, gods), b = pick(r, gods);
    add(a, b, 'rivales');
  }
  return out;
}

export function relationsOf(religion: string): GodRelation[] {
  return os().relations[religion] ?? [];
}
export function gossipOf(religion: string): Gossip[] {
  return os().gossip.filter((g) => g.religion === religion).slice(-12).reverse();
}

function between(rel: GodRelation[], a: string, b: string): GodRelation | undefined {
  return rel.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
}

/** Dioses que se ofenden si se honra a `god`: sus rivales y sus enemigos en guerra. */
export function jealousOf(religion: string, god: string): { id: string; how: number }[] {
  return relationsOf(religion)
    .filter((x) => (x.a === god || x.b === god) && (x.kind === 'rivales' || x.kind === 'guerra'))
    .map((x) => ({ id: x.a === god ? x.b : x.a, how: x.kind === 'guerra' ? 6 : 3 }));
}

/** Guerras divinas: el dios enemigo de `god`, si lo hay. */
export function warsOf(religion: string, god: string): string[] {
  return relationsOf(religion).filter((x) => x.kind === 'guerra' && (x.a === god || x.b === god)).map((x) => (x.a === god ? x.b : x.a));
}

/**
 * El salseo del año en cada panteón. Devuelve noticias para la Gaceta y los
 * semidioses nacidos (para que el Máster decida si son campeones).
 */
export function olympusYear(rand: () => number, pantheons: Record<string, God[]>): { news: { title: string; lines: string[]; countries: number[] }[]; demigods: { religion: string; god: string; name: string; country: number; girl: boolean }[] } {
  const o = os();
  const st = worldState();
  const year = st.data.turn!.year;
  const news: { title: string; lines: string[]; countries: number[] }[] = [];
  const demigods: { religion: string; god: string; name: string; country: number; girl: boolean }[] = [];
  for (const rel of RELIGIONS) {
    const gods = pantheons[rel.id] ?? [];
    if (gods.length < 2 || rand() > 0.65) continue;
    const R = (o.relations[rel.id] ??= []);
    const g = (id: string) => gods.find((x) => x.id === id)!;
    const name = (id: string) => g(id)?.name ?? '?';
    const ella = (id: string) => (g(id)?.female ? 'ella' : 'él');
    const tell = (title: string, text: string) => {
      o.gossip.push({ religion: rel.id, year, title, text });
      // Solo los fieles de esa fe se enteran en sus despachos; la Gaceta lo cuenta a todos.
      const faithful = [...st.countries.values()].filter((c) => c.religion === rel.id && c.ownerId).map((c) => c.id);
      news.push({ title: `☁ Rumores del cielo: ${title}`, lines: [text], countries: faithful });
    };
    const secret = R.find((x) => x.kind === 'amantes' && x.secret);
    const rivals = R.filter((x) => x.kind === 'rivales');
    const wars = R.filter((x) => x.kind === 'guerra');
    const roll = rand();
    // Las guerras divinas acaban tarde o temprano.
    const oldWar = wars.find((w) => year - w.since >= 2 && rand() < 0.5);
    if (oldWar) {
      oldWar.kind = rand() < 0.5 ? 'rivales' : 'aliados';
      tell(`Paz en el cielo entre ${name(oldWar.a)} y ${name(oldWar.b)}`, `Tras ${year - oldWar.since} años de guerra, ${name(oldWar.a)} y ${name(oldWar.b)} ${oldWar.kind === 'aliados' ? 'se abrazan ante todo el panteón' : 'firman una tregua de mala gana'}. Los reinos que se mataban en su nombre se quedan mirando al cielo.`);
      continue;
    }
    if (secret && roll < 0.35) {
      // ¡Se descubre la infidelidad!
      const married = R.find((x) => x.kind === 'esposos' && (x.a === secret.a || x.b === secret.a || x.a === secret.b || x.b === secret.b));
      const cheater = married ? (married.a === secret.a || married.b === secret.a ? secret.a : secret.b) : secret.a;
      const lover = cheater === secret.a ? secret.b : secret.a;
      const spouse = married ? (married.a === cheater ? married.b : married.a) : null;
      delete secret.secret;
      if (spouse) {
        const r2 = between(R, spouse, lover);
        if (r2) r2.kind = 'guerra', r2.since = year;
        else R.push({ a: spouse, b: lover, kind: 'guerra', since: year });
        tell(`¡${name(cheater)} engaña a ${name(spouse)} con ${name(lover)}!`, `Lo ha visto toda la corte celestial: ${name(cheater)} y ${name(lover)} juntos al amanecer. ${name(spouse)} ha jurado venganza y ${ella(spouse)} y ${name(lover)} están en guerra. Sus fieles harán bien en elegir bando.`);
      } else tell(`${name(cheater)} y ${name(lover)}, amantes`, `Ya no es un secreto: ${name(cheater)} y ${name(lover)} se aman. Los poetas no hablan de otra cosa.`);
      continue;
    }
    if (roll < 0.5) {
      // Nuevo amor secreto (solo como rumor).
      const a = pick(rand, gods), b = pick(rand, gods.filter((x) => x.id !== a.id && x.female !== a.female));
      if (a && b && !between(R, a.id, b.id)) {
        R.push({ a: a.id, b: b.id, kind: 'amantes', since: year, secret: true });
        tell(`¿${a.name} y ${b.name}?`, `Las sacerdotisas cuchichean: alguien vio a ${a.name} salir de los aposentos de ${b.name} antes del alba. Nadie se atreve a decirlo en voz alta.`);
        continue;
      }
    }
    if (rivals.length && roll < 0.7) {
      const rv = pick(rand, rivals);
      const kind = rand();
      if (kind < 0.4) {
        rv.kind = 'guerra';
        rv.since = year;
        tell(`¡Guerra entre ${name(rv.a)} y ${name(rv.b)}!`, `La rivalidad estalla: ${name(rv.a)} y ${name(rv.b)} se declaran la guerra en el cielo. Los reinos que les rezan sentirán el choque en la tierra.`);
      } else if (kind < 0.7) {
        const thief = rand() < 0.5 ? rv.a : rv.b, victim = thief === rv.a ? rv.b : rv.a;
        tell(`${name(thief)} roba a ${name(victim)}`, `${name(thief)} se ha llevado ${g(victim)?.symbol ?? 'su tesoro'}, el símbolo sagrado de ${name(victim)}. El cielo entero se ríe; ${name(victim)} no.`);
      } else {
        const win = rand() < 0.5 ? rv.a : rv.b, lose = win === rv.a ? rv.b : rv.a;
        tell(`Duelo divino: ${name(win)} vence a ${name(lose)}`, `En la cima del mundo, ${name(win)} y ${name(lose)} se baten durante tres días. Cae un rayo, tiembla la tierra y al final ${name(lose)} hinca la rodilla.`);
      }
      continue;
    }
    if (roll < 0.85) {
      // Un semidiós: hijo de un dios y de un mortal en un reino de esa fe.
      const parent = pick(rand, gods);
      const realm = [...st.countries.values()].filter((c) => c.religion === rel.id && c.ownerId);
      if (realm.length) {
        const c = pick(rand, realm);
        const girl = rand() < 0.5;
        const child = pick(rand, girl ? ['Alcina', 'Calíope', 'Electra', 'Ariadna', 'Ismenia', 'Dorótea'] : ['Heracleo', 'Teseón', 'Aquiles', 'Perseo', 'Leandro', 'Orestes']);
        demigods.push({ religion: rel.id, god: parent.id, name: child, country: c.id, girl });
        tell(`Nace un semidiós en ${c.name}`, `${parent.name} ha tenido ${girl ? 'una hija' : 'un hijo'} con ${parent.female ? 'un mortal' : 'una mortal'} de ${c.name}: ${girl ? 'la' : 'le'} llaman ${child}. ${R.find((x) => x.kind === 'esposos' && (x.a === parent.id || x.b === parent.id)) ? `Su divin${parent.female ? 'o esposo' : 'a esposa'} está furios${parent.female ? 'o' : 'a'}.` : 'El cielo celebra el nacimiento.'}`);
        continue;
      }
    }
    // Reconciliación.
    const rv = rivals[0];
    if (rv) {
      rv.kind = 'aliados';
      tell(`${name(rv.a)} y ${name(rv.b)} hacen las paces`, `Después de siglos de rencor, ${name(rv.a)} y ${name(rv.b)} brindan juntos con néctar. Nadie sabe cuánto durará.`);
    }
  }
  o.gossip = o.gossip.slice(-60);
  return { news, demigods };
}

/** Para la Mesa: el Máster puede cambiar una relación a mano. */
export function setRelation(religion: unknown, a: unknown, b: unknown, kind: unknown) {
  if (typeof religion !== 'string' || typeof a !== 'string' || typeof b !== 'string' || a === b) throw new Error('Datos no válidos.');
  const R = (os().relations[religion] ??= []);
  const cur = between(R, a, b);
  if (kind === 'ninguna') {
    if (cur) R.splice(R.indexOf(cur), 1);
  } else if (typeof kind === 'string') {
    if (cur) {
      cur.kind = kind as GodRelationKind;
      cur.since = worldState().data.turn!.year;
      delete cur.secret;
    } else R.push({ a, b, kind: kind as GodRelationKind, since: worldState().data.turn!.year });
  }
  worldState().save();
}
