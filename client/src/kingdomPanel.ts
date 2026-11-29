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

    // Jugadores (no admin): cuántos hay apuntados.
    if (!started && me.role !== 'admin' && world.meta.raffle.length) {
      const list = document.createElement('div');
      list.className = 'raffle-list';
      list.textContent = `Apuntados al sorteo: ${world.meta.raffle.length}`;
      box.append(list);
    }
    // Admin: todos los usuarios registrados con su cuenta de Discord, aunque no estén conectados.
    if (me.role === 'admin') box.append(adminPlayers());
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

  /** Panel del admin: apuntar/quitar del sorteo, sortear y asignar o quitar países a cualquiera. */
  let allUsers: PublicUser[] = [];
  let usersLoaded = false;
  const loadUsers = async () => {
    try {
      allUsers = await request<PublicUser[]>(socket, 'users:list');
    } catch {
      allUsers = [];
    }
    usersLoaded = true;
    render();
  };
  function adminPlayers(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'admin-players';
    if (!usersLoaded) {
      void loadUsers();
      wrap.textContent = 'Cargando jugadores…';
      return wrap;
    }
    const started = world.meta.started;
    const free = [...world.countries.values()].filter((c) => !c.ownerId);
    const err = document.createElement('div');
    err.className = 'status';
    const head = document.createElement('div');
    head.className = 'ap-head';
    head.innerHTML = `<b>Jugadores registrados (${allUsers.length})</b><button class="ap-reload" title="Volver a cargar la lista">↻</button>`;
    head.querySelector('.ap-reload')!.addEventListener('click', () => void loadUsers());
    wrap.append(head);
    const ul = document.createElement('ul');
    ul.className = 'ap-list';
    for (const u of allUsers) {
      const li = document.createElement('li');
      const img = document.createElement(u.avatarUrl ? 'img' : 'span');
      img.className = 'avatar';
      if (u.avatarUrl) (img as HTMLImageElement).src = u.avatarUrl;
      const who = document.createElement('div');
      who.className = 'ap-who';
      const n = document.createElement('b');
      n.textContent = u.globalName || u.username;
      const at = document.createElement('small');
      at.textContent = `@${u.username}${u.role === 'admin' ? ' · admin' : ''}`;
      who.append(n, at);
      li.append(img, who);
      const country = [...world.countries.values()].find((c) => c.ownerId === u.id);
      if (!started) {
        const lab = document.createElement('label');
        lab.className = 'check';
        lab.title = 'Apuntado al sorteo de países';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = world.meta.raffle.includes(u.id);
        cb.disabled = !!country;
        cb.addEventListener('change', async () => {
          try {
            await request(socket, 'raffle:set', { userId: u.id, joined: cb.checked });
          } catch (e) {
            err.textContent = (e as Error).message;
          }
        });
        lab.append(cb, document.createTextNode(' Sorteo'));
        li.append(lab);
      }
      const sel = document.createElement('select');
      sel.title = 'Reino de este jugador';
      sel.innerHTML = `<option value="">— Sin reino</option>${[...world.countries.values()].map((c) => `<option value="${c.id}" ${c.id === country?.id ? 'selected' : ''}>${c.name.replace(/[<>&"]/g, '')}${c.ownerId && c.ownerId !== u.id ? ' (ocupado)' : ''}</option>`).join('')}`;
      sel.addEventListener('change', async () => {
        try {
          if (sel.value) await request(socket, 'country:update', { id: Number(sel.value), ownerId: u.id });
          else if (country) await request(socket, 'country:update', { id: country.id, ownerId: null });
        } catch (e) {
          err.textContent = (e as Error).message;
        }
      });
      li.append(sel);
      ul.append(li);
    }
    if (!allUsers.length) ul.innerHTML = '<li class="hint">Nadie ha entrado todavía con Discord.</li>';
    wrap.append(ul);
    if (!started) {
      const btn = document.createElement('button');
      btn.className = 'btn gold small';
      btn.textContent = `Sortear países entre los apuntados (${world.meta.raffle.length} apuntados, ${free.length} reinos libres)`;
      btn.disabled = !world.meta.raffle.length || !free.length;
      btn.addEventListener('click', () => act('raffle:draw', err));
      wrap.append(btn);
    }
    wrap.append(err);
    return wrap;
  }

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
