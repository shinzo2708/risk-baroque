import { armySize, COUNCIL_ROLES, councilRoleName, COURTIER_TRAITS, relationKey, RELIGIONS, type Councillor, type Counsel, type Country } from '@risk/shared';
import { openCourtTalk } from './courtTalk';
import type { WorldModel } from './world';
import { request, type GameSocket } from './net';
import { drawAvatar } from './avatar';

const fmt = (n: number) => Math.round(n).toLocaleString('es-ES');
const roleName = (r: Councillor['role']) => COUNCIL_ROLES.find((x) => x.id === r)!.name;
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/** Lo que dice cada consejero según cómo va el reino (plantillas, sin IA). */
function advice(x: Councillor, c: Country, w: WorldModel): string[] {
  const own = [...w.provinces.values()].filter((p) => p.countryId === c.id);
  const armies = w.armies.filter((a) => a.countryId === c.id);
  const men = armies.reduce((s, a) => s + armySize(a.units), 0);
  const lines: string[] = [];
  switch (x.role) {
    case 'treasurer':
      lines.push(c.treasury < 200
        ? 'Majestad, las arcas están casi vacías. Si no subimos los impuestos o licenciamos tropas, los soldados se marcharán sin paga.'
        : `El tesoro guarda ${fmt(c.treasury)} piezas de oro. ${c.treasury > 3000 ? 'Es mucho oro ocioso: una catedral o un buen ejército no vendrían mal.' : 'Podemos permitirnos algún gasto, con prudencia.'}`);
      break;
    case 'marshal': {
      const enemies = w.armies.filter((a) => a.countryId !== c.id);
      lines.push(men
        ? `Tenemos ${fmt(men)} hombres en armas en ${armies.length} ${armies.length === 1 ? 'ejército' : 'ejércitos'}. ${enemies.length ? `Nuestros vecinos suman ${fmt(enemies.reduce((s, a) => s + armySize(a.units), 0))}.` : 'Nadie más se arma, de momento.'}`
        : 'Majestad, no tenemos un solo soldado en pie de guerra. Si alguien cruza la frontera, solo nos defenderán las guarniciones.');
      break;
    }
    case 'chancellor': {
      const rel = [...w.countries.values()]
        .filter((o) => o.id !== c.id && o.ownerId)
        .map((o) => ({ o, r: w.diplomacy.relations[relationKey(c.id, o.id)] ?? 0 }))
        .sort((a, b) => a.r - b.r);
      const pend = w.diplomacy.proposals.filter((p) => p.to === c.id).length;
      if (pend) lines.push(`Hay ${pend} ${pend === 1 ? 'propuesta' : 'propuestas'} de otras cortes esperando respuesta.`);
      if (rel.length) {
        lines.push(`${rel[rel.length - 1].o.name} es lo más parecido que tenemos a un amigo.`);
        if (rel[0].r < 0) lines.push(`Desconfiad de ${rel[0].o.name}: sus embajadores apenas nos saludan.`);
      } else lines.push('No hay otros reyes con los que tratar. Por ahora reinamos en paz.');
      break;
    }
    case 'bishop': {
      const other = own.filter((p) => p.religion !== c.religion).length;
      const happy = own.length ? Math.round(own.reduce((s, p) => s + p.happiness, 0) / own.length) : 0;
      lines.push(other
        ? `${other} de nuestras provincias no profesan la fe ${RELIGIONS.find((r) => r.id === c.religion)?.name.toLowerCase() ?? 'verdadera'}. La tolerancia o un buen sermón podrían calmar los ánimos.`
        : 'Todo el reino reza a un mismo Dios. Es una bendición.');
      lines.push(`El pueblo está ${happy >= 60 ? 'contento' : happy >= 40 ? 'inquieto' : 'al borde de la revuelta'} (${happy} %).`);
      break;
    }
    case 'spymaster': {
      const rivals = [...w.countries.values()].filter((o) => o.id !== c.id && o.ruler);
      if (rivals.length) {
        const r = pick(rivals);
        const theirMen = w.armies.filter((a) => a.countryId === r.id).reduce((s, a) => s + armySize(a.units), 0);
        lines.push(pick([
          `Mis pájaros cantan que ${r.ruler!.title.toLowerCase()} ${r.ruler!.name} tiene ${theirMen ? `unos ${fmt(Math.round(theirMen / 500) * 500)} hombres` : 'sus cuarteles vacíos'}.`,
          `En la corte de ${r.name} se habla de ${r.ruler!.heirs.length ? `quién sucederá al rey: ${r.ruler!.heirs[0].name} parte con ventaja` : 'que el rey no tiene herederos'}.`,
          `${r.name} guarda ${r.treasury > 2000 ? 'un tesoro considerable' : 'poco oro'} en sus arcas, si mis fuentes no mienten.`,
        ]));
      } else lines.push('No hay nadie a quien espiar… de momento.');
      break;
    }
  }
  lines.push(x.loyalty >= 70
    ? 'Os sirvo con lealtad, majestad, como sirvió mi padre al vuestro.'
    : x.loyalty >= 40
      ? `Sigo a vuestro servicio. Aunque, si me lo permitís, mi mayor deseo es ${x.ambition}.`
      : 'Hace tiempo que no se me escucha en esta corte… (Se le ve cuchichear con desconocidos en los pasillos.)');
  return lines;
}

/** Bloque "Tu consejo" con los cinco retratos. */
export function councilBlock(socket: GameSocket, world: WorldModel, c: Country, notify: (m: string, e?: boolean) => void): HTMLElement {
  const box = document.createElement('div');
  box.className = 'council';
  const court = c.court;
  box.innerHTML = '<div class="hud-label" title="Tus consejeros te aconsejan y dan bonos. Si su lealtad baja de 20, pueden traicionarte.">Tu consejo</div>';
  if (!court?.council.length) {
    box.insertAdjacentHTML('beforeend', '<p class="hint">El consejo se reunirá cuando empiece la partida.</p>');
    return box;
  }
  const row = document.createElement('div');
  row.className = 'council-row';
  for (const x of court.council) {
    const b = document.createElement('button');
    b.className = 'councillor';
    b.title = `${councilRoleName(x.role, c.religion)}: ${x.name} · lealtad ${x.loyalty}`;
    const cv = document.createElement('canvas');
    cv.className = 'avatar';
    drawAvatar(cv, x.avatar, 'idle0', 1);
    const r = document.createElement('small');
    r.textContent = councilRoleName(x.role, c.religion);
    const bar = document.createElement('span');
    bar.className = 'bar';
    bar.innerHTML = `<i style="width:${x.loyalty}%;background:${x.loyalty < 25 ? '#b3402e' : x.loyalty < 50 ? '#c9921e' : '#5d8a3a'}"></i>`;
    b.append(cv, r, bar);
    b.addEventListener('click', () => openCouncillor(socket, world, c, x, notify));
    row.append(b);
  }
  box.append(row);
  return box;
}

export function openCouncillor(socket: GameSocket, world: WorldModel, c: Country, x: Councillor, notify: (m: string, e?: boolean) => void) {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = `<div class="modal-box councillor-audience" role="dialog" aria-label="Audiencia">
    <div class="re-head"><div class="hud-title">AUDIENCIA</div><button class="close" aria-label="Cerrar">✕</button></div>
    <div class="ca-body"><canvas class="avatar big"></canvas><div class="ca-text">
      <b class="ca-name"></b><small class="ca-meta"></small>
      <div class="ca-lines"></div>
    </div></div>
    <div class="row"><button class="ca-talk on">🗣 Hablar en privado</button><button class="ca-dismiss danger">Destituirle (otro ocupará su cargo)</button><button class="ca-close">Puede retirarse</button></div>
  </div>`;
  document.body.append(overlay);
  drawAvatar(overlay.querySelector('canvas')!, x.avatar, 'idle0', 3);
  overlay.querySelector('.ca-name')!.textContent = `${x.name}, ${councilRoleName(x.role, c.religion).toLowerCase()}`;
  overlay.querySelector('.ca-meta')!.textContent = `${x.age} años · ${x.traits.map((t) => COURTIER_TRAITS.find((k) => k.id === t)?.name).join(', ')} · habilidad ${x.skill}/10 · lealtad ${x.loyalty}/100`;
  const lines = overlay.querySelector<HTMLElement>('.ca-lines')!;
  for (const l of advice(x, c, world)) {
    const p = document.createElement('p');
    p.textContent = `«${l}»`;
    lines.append(p);
  }
  // Su consejo de este año (con voz de IA si el Máster la tiene encendida).
  void request<Counsel>(socket, 'counsel:get', {}).then((k) => {
    const mine = k.lines.find((l) => l.role === x.role);
    if (!mine) return;
    const p = document.createElement('p');
    p.className = `ca-voice st-${mine.stance}`;
    p.textContent = `«${mine.text}»`;
    lines.prepend(p);
  }).catch(() => {});
  const close = () => overlay.remove();
  overlay.querySelector('.close')!.addEventListener('click', close);
  overlay.querySelector('.ca-close')!.addEventListener('click', close);
  overlay.querySelector('.ca-talk')!.addEventListener('click', () => {
    close();
    void openCourtTalk(socket, world, c.id, { key: `c${x.id}` });
  });
  let armed = false;
  overlay.querySelector<HTMLButtonElement>('.ca-dismiss')!.addEventListener('click', async (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    if (!armed) {
      armed = true;
      b.textContent = '¿Seguro? Los demás consejeros lo verán con malos ojos';
      return;
    }
    try {
      await request(socket, 'court:dismiss', { id: x.id });
      notify(`${x.name} abandona la corte.`);
      close();
    } catch (err) {
      notify((err as Error).message, true);
    }
  });
}
