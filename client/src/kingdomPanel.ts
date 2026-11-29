import type { PublicUser } from '@risk/shared';
import type { WorldModel } from './world';
import { animateAvatar } from './avatar';
import { flagCanvas } from './flag';
import { request, type GameSocket } from './net';
import { openRulerEditor } from './rulerEditor';

/**
 * Bloque de la sala con "Tu reino" (rey animado, bandera, botón para editarlo)
 * y el sorteo de países (apuntarse, ver apuntados y, el admin, sortear).
 */
export function mountKingdomPanel(box: HTMLElement, socket: GameSocket, me: PublicUser, world: WorldModel, users: () => PublicUser[]) {
  const stops: (() => void)[] = [];
  let editorOpen = false;
  let lastResult: string[] = [];

  const nameOf = (id: string) => {
    const u = users().find((x) => x.id === id);
    return u ? u.globalName || u.username : 'Jugador';
  };

  const act = async (event: Parameters<typeof request>[1], el: HTMLElement) => {
    try {
      await request(socket, event);
      el.textContent = '';
    } catch (err) {
      el.textContent = (err as Error).message;
    }
  };

  const render = () => {
    for (const s of stops.splice(0)) s();
    box.innerHTML = '';
    const mine = [...world.countries.values()].find((c) => c.ownerId === me.id);
    const free = [...world.countries.values()].filter((c) => !c.ownerId);
    const started = world.meta.started;

    if (mine?.ruler) {
      const card = document.createElement('div');
      card.className = 'kingdom-card';
      const cv = document.createElement('canvas');
      cv.className = 'avatar';
      stops.push(animateAvatar(cv, () => world.countries.get(mine.id)?.ruler?.avatar ?? mine.ruler!.avatar, 2));
      const info = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = `${mine.ruler.title} ${mine.ruler.name}`;
      const sub = document.createElement('div');
      sub.className = 'kc-country';
      sub.append(flagCanvas(mine.flag, 1, 'flag mini'), document.createTextNode(` ${mine.name}`));
      const edit = document.createElement('button');
      edit.className = 'btn small';
      edit.textContent = 'Editar mi rey';
      edit.addEventListener('click', () => {
        editorOpen = true;
        openRulerEditor(socket, world.countries.get(mine.id)!, () => {
          editorOpen = false;
          render();
        });
      });
      info.append(title, sub, edit);
      card.append(cv, info);
      box.append(card);
    } else if (!started && me.role !== 'admin') {
      const joined = world.meta.raffle.includes(me.id);
      const p = document.createElement('p');
      p.className = 'sub';
      p.textContent = joined
        ? 'Estás apuntado al sorteo. Cuando el admin sortee te tocará un reino al azar.'
        : `Hay ${free.length} reinos esperando rey. Apúntate al sorteo para que te toque uno.`;
      const btn = document.createElement('button');
      btn.className = joined ? 'btn ghost small' : 'btn gold';
      btn.textContent = joined ? 'Borrarme del sorteo' : 'Apuntarme al sorteo';
      const err = document.createElement('div');
      err.className = 'status';
      btn.addEventListener('click', () => act(joined ? 'raffle:leave' : 'raffle:join', err));
      box.append(p, btn, err);
    } else if (started && !mine && me.role !== 'admin') {
      const p = document.createElement('p');
      p.className = 'sub';
      p.textContent = 'La partida ya ha empezado y no tienes reino.';
      box.append(p);
    }

    // Lista de apuntados y botón de sortear (admin).
    if (!started && (world.meta.raffle.length || me.role === 'admin')) {
      const list = document.createElement('div');
      list.className = 'raffle-list';
      list.textContent = world.meta.raffle.length
        ? `Apuntados (${world.meta.raffle.length}): ${world.meta.raffle.map(nameOf).join(', ')}`
        : 'Nadie apuntado al sorteo todavía.';
      box.append(list);
    }
    if (me.role === 'admin' && !started) {
      const err = document.createElement('div');
      err.className = 'status';
      const btn = document.createElement('button');
      btn.className = 'btn gold small';
      btn.textContent = `Sortear países (${free.length} libres)`;
      btn.disabled = !world.meta.raffle.length || !free.length;
      btn.addEventListener('click', () => act('raffle:draw', err));
      box.append(btn, err);
    }
    if (lastResult.length) {
      const res = document.createElement('ul');
      res.className = 'raffle-result';
      for (const line of lastResult) {
        const li = document.createElement('li');
        li.textContent = line;
        res.append(li);
      }
      box.append(res);
    }
  };

  socket.on('raffle:result', (r) => {
    lastResult = r.map((x) => `${x.userName} → ${x.countryName}`);
    render();
  });
  world.on((e) => {
    if (e.type === 'cells' || editorOpen) return;
    render();
  });
  render();
  return { refresh: () => !editorOpen && render() };
}
