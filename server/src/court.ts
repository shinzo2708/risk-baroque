// Consejo real y plaza pública.
// Cada reino con rey tiene cinco consejeros (canciller, mariscal, tesorero,
// obispo y maestro espía) con retrato, rasgos, lealtad y ambición. Cada año
// su lealtad cambia; los desleales pueden robar o filtrar secretos.
import {
  AMBITIONS,
  COUNCIL_ROLES,
  COURTIER_TRAITS,
  emptyCourt,
  randomAvatar,
  type Country,
  type Court,
  type Councillor,
  type CouncilRole,
  type SquareMessage,
} from '@risk/shared';
import { db } from './db.js';
import { addSnapshotHook, WorldError, worldState } from './world.js';

db.exec(`CREATE TABLE IF NOT EXISTS square (
  id INTEGER PRIMARY KEY AUTOINCREMENT, country INTEGER NOT NULL, signature TEXT NOT NULL,
  flag TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL)`);

type WithCourt = Country & { court?: Court };
type Data = ReturnType<typeof worldState>['data'] & { nextCouncillorId?: number };

const FIRST_M = ['Gonzalo', 'Beltrán', 'Íñigo', 'Fadrique', 'Rodrigo', 'Tello', 'Bermudo', 'Alonso', 'Diego', 'Garci', 'Martín', 'Nuño'];
const FIRST_F = ['Leonor', 'Urraca', 'Mencía', 'Elvira', 'Ximena', 'Sancha', 'Constanza', 'Brianda', 'Inés', 'Aldonza'];
const LAST = ['de Mendoza', 'Osorio', 'de Lara', 'Manrique', 'Pimentel', 'de Haro', 'Girón', 'de Zúñiga', 'Enríquez', 'de Guzmán', 'Ponce', 'de Velasco', 'Quiñones', 'de Acuña', 'Sarmiento', 'de Toledo'];
// Tratamientos según el cargo: [hombre, mujer].
const TITLES: Record<CouncilRole, [string[], string[]]> = {
  chancellor: [['don', 'el licenciado', 'el conde'], ['doña', 'la licenciada', 'la condesa']],
  marshal: [['el capitán', 'el maestre de campo', 'el coronel'], ['la capitana', 'la maestra de campo', 'la coronela']],
  treasurer: [['el contador', 'el mercader', 'don'], ['la contadora', 'la mercadera', 'doña']],
  bishop: [['fray', 'el obispo', 'el padre'], ['sor', 'la abadesa', 'la madre']],
  spymaster: [['el señor', 'el llamado'], ['la dama', 'la llamada']],
};

function rand() {
  return Math.random();
}
const pick = <T>(a: readonly T[]) => a[Math.floor(rand() * a.length)];

function newCouncillor(role: CouncilRole): Councillor {
  const data = worldState().data as Data;
  data.nextCouncillorId ??= 1;
  const traits = [pick(COURTIER_TRAITS).id];
  const second = pick(COURTIER_TRAITS).id;
  if (second !== traits[0]) traits.push(second);
  const female = rand() < 0.4;
  const avatar = randomAvatar(rand);
  if (female) avatar.parts.beard = 0;
  avatar.parts.headwear = role === 'bishop' ? 8 : rand() < 0.5 ? 0 : 3; // capucha para el obispo
  avatar.parts.item = role === 'marshal' ? 2 : role === 'bishop' ? 6 : role === 'treasurer' ? 3 : role === 'spymaster' ? 0 : 6;
  return {
    id: data.nextCouncillorId++,
    role,
    name: `${pick(TITLES[role][female ? 1 : 0])} ${pick(female ? FIRST_F : FIRST_M)} ${pick(LAST)}`,
    age: 25 + Math.floor(rand() * 40),
    skill: 3 + Math.floor(rand() * 6),
    loyalty: 50 + Math.floor(rand() * 40),
    traits: traits as Councillor['traits'],
    ambition: pick(AMBITIONS),
    avatar,
    feud: null,
  };
}

/**
 * Consejeros de partidas viejas: el tratamiento se eligió sin mirar si el
 * nombre es de hombre o de mujer ("el llamado Ximena"). Se corrige al vuelo.
 */
function fixTitleGender(x: Councillor) {
  const [male, female] = TITLES[x.role];
  if (x.name.split(' ').some((w) => FIRST_F.includes(w))) x.avatar.parts.beard = 0;
  for (const [i, t] of male.entries()) {
    const rest = x.name.startsWith(t + ' ') ? x.name.slice(t.length + 1) : null;
    if (rest && FIRST_F.includes(rest.split(' ')[0])) {
      x.name = `${female[Math.min(i, female.length - 1)]} ${rest}`;
      x.avatar.parts.beard = 0;
      return;
    }
  }
  for (const [i, t] of female.entries()) {
    const rest = x.name.startsWith(t + ' ') ? x.name.slice(t.length + 1) : null;
    if (rest && FIRST_M.includes(rest.split(' ')[0])) {
      x.name = `${male[Math.min(i, male.length - 1)]} ${rest}`;
      return;
    }
  }
}

/** El consejo de un reino (se crea la primera vez que se pide). */
export function courtOf(c: Country): Court {
  const w = c as WithCourt;
  w.court ??= emptyCourt();
  for (const r of COUNCIL_ROLES) if (!w.court.council.some((x) => x.role === r.id)) w.court.council.push(newCouncillor(r.id));
  for (const x of w.court.council) fixTitleGender(x);
  return w.court;
}

/** Destituye a un consejero y nombra a otro (los demás lo ven y pierden un poco de lealtad). */
export function dismiss(userId: string, councillorId: unknown): string {
  const s = worldState();
  const c = [...s.countries.values()].find((x) => x.ownerId === userId);
  if (!c) throw new WorldError('No tienes reino.');
  const court = courtOf(c);
  const i = court.council.findIndex((x) => x.id === councillorId);
  if (i < 0) throw new WorldError('Ese consejero no es de tu corte.');
  const old = court.council[i];
  court.council[i] = newCouncillor(old.role);
  for (const x of court.council) if (x !== court.council[i]) x.loyalty = Math.max(0, x.loyalty - 3);
  s.save();
  return `${old.name} ha sido apartado de la corte. Le sustituye ${court.council[i].name}.`;
}

/**
 * Al acabar el año: la lealtad sube o baja según el rasgo y el oro del reino;
 * los desleales pueden robar del tesoro. Devuelve noticias para la Gaceta.
 */
export function resolveCourt(): { title: string; lines: string[]; countries: number[] }[] {
  const s = worldState();
  const out: { title: string; lines: string[]; countries: number[] }[] = [];
  for (const c of s.countries.values()) {
    if (!c.ruler) continue;
    const court = courtOf(c);
    for (const x of court.council) {
      x.age++;
      let d = Math.round((rand() - 0.5) * 10);
      if (x.traits.includes('leal')) d += 3;
      if (x.traits.includes('ambicioso') || x.traits.includes('codicioso')) d -= 2;
      if (c.treasury < 100) d -= 3; // sin oro no hay mercedes
      x.loyalty = Math.max(0, Math.min(100, x.loyalty + d));
      if (x.loyalty < 20 && rand() < 0.3) {
        const stolen = Math.round(c.treasury * (0.05 + rand() * 0.1));
        c.treasury -= stolen;
        out.push({ title: `Escándalo en la corte de ${c.name}`, lines: [`${x.name}, ${COUNCIL_ROLES.find((r) => r.id === x.role)!.name.toLowerCase()} del reino, ha huido con ${stolen} de oro del tesoro. Se dice que lo esperaba un barco en el puerto.`], countries: [c.id] });
        courtOf(c).council[court.council.indexOf(x)] = newCouncillor(x.role);
      }
    }
  }
  return out;
}

/** Bonos del consejo que ya cuentan: el tesorero suma oro y el mariscal moral. */
export function applyCouncilBonuses() {
  const s = worldState();
  for (const c of s.countries.values()) {
    if (!c.ruler) continue;
    const court = courtOf(c);
    const t = court.council.find((x) => x.role === 'treasurer');
    if (t && t.loyalty >= 30) c.treasury = Math.round(c.treasury * (1 + t.skill / 200) * 10) / 10;
    const m = court.council.find((x) => x.role === 'marshal');
    if (m && m.loyalty >= 30) for (const a of s.data.armies ?? []) if (a.countryId === c.id) a.morale = Math.min(100, a.morale + 5);
  }
}

// --- Plaza pública ---

export function postSquare(userId: string, kind: unknown, text: unknown): SquareMessage {
  const s = worldState();
  const c = [...s.countries.values()].find((x) => x.ownerId === userId);
  if (!c || !c.ruler) throw new WorldError('Solo los reyes hablan en la plaza.');
  if (kind !== 'speech' && kind !== 'proclamation' && kind !== 'challenge') throw new WorldError('Tipo de mensaje no válido.');
  const clean = typeof text === 'string' ? text.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 600) : '';
  if (clean.length < 3) throw new WorldError('Escribe algo.');
  const nick = (c as WithCourt).court?.nickname;
  const signature = `${c.ruler.title} ${c.ruler.name}${nick ? ` ${nick}` : ''}, de ${c.name}`;
  const at = Date.now();
  const r = db.prepare('INSERT INTO square (country, signature, flag, kind, text, at) VALUES (?, ?, ?, ?, ?, ?)').run(c.id, signature, c.flag, kind, clean, at);
  return { id: Number(r.lastInsertRowid), country: c.id, signature, flag: c.flag, kind, text: clean, at };
}

export function squareHistory(): SquareMessage[] {
  const rows = db.prepare('SELECT id, country, signature, flag, kind, text, at FROM square ORDER BY id DESC LIMIT 80').all() as SquareMessage[];
  return rows.reverse();
}

export function clearSquare() {
  db.exec('DELETE FROM square');
}

// Que todos los reinos con rey tengan su consejo antes de mandar el mundo.
addSnapshotHook(() => {
  for (const c of worldState().countries.values()) if (c.ruler) courtOf(c);
  return {};
});
