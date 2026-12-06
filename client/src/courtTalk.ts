// La corte: el rey habla escribiendo con sus consejeros, herederos, bufón,
// cortesanos y súbditos en audiencia; responde la IA local con la voz de cada
// uno (o frases hechas si está apagada). Tres estancias con su pixel art y su
// sonido: la cámara del consejo, la sala de audiencias y el gabinete de cartas,
// donde llegan las cartas lacradas con lo que decide el Máster.
import {
  COURT_REQUEST_KINDS,
  PALACE_STYLES,
  type Country,
  type CourtLetter,
  type CourtPerson,
  type TalkMsg,
  type TalkThread,
  type TalkView,
} from '@risk/shared';
import { esc, request, type GameSocket } from './net';
import type { WorldModel } from './world';
import { animateAvatar, drawAvatar } from './avatar';
import { drawFlag } from './flag';
import { music } from './music';
import { roomSound, type Room } from './roomSound';

type Tab = 'hablar' | 'audiencias' | 'cartas';
const ROOM: Record<Tab, Room> = { hablar: 'consejo', audiencias: 'audiencia', cartas: 'cartas' };
const RW = 240, RH = 54;

/** Dibuja la estancia en pixel art (la chimenea, la sala de audiencias o el gabinete). */
function drawRoom(ctx: CanvasRenderingContext2D, tab: Tab, t: number, c: Country, flag: HTMLCanvasElement, queue: number) {
  const st = PALACE_STYLES.find((p) => p.id === c.court?.palace) ?? PALACE_STYLES[0];
  const px = (x: number, y: number, w: number, h: number, col: string) => {
    ctx.fillStyle = col;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  };
  px(0, 0, RW, RH, st.wall);
  // Friso y suelo
  px(0, 0, RW, 3, st.trim);
  px(0, 40, RW, RH - 40, st.floor);
  for (let x = 0; x < RW; x += 12) px(x + ((x / 12) % 2 ? 6 : 0), 40, 6, RH - 40, 'rgba(0,0,0,.12)');
  px(0, 39, RW, 1, '#000');
  const flick = (n: number) => Math.sin(t / 90 + n) * 0.5 + Math.sin(t / 37 + n * 3) * 0.5;
  if (tab === 'hablar') {
    // Chimenea a la izquierda, tapiz con la bandera, mesa del consejo con velas.
    px(10, 12, 36, 28, '#5b4636');
    px(14, 20, 28, 20, '#140c06');
    px(8, 10, 40, 3, '#3b2a1e');
    for (let i = 0; i < 6; i++) {
      const h = 6 + Math.round((flick(i) + 1) * 4);
      px(17 + i * 4, 40 - h, 3, h, i % 2 ? '#e0662a' : '#f2b233');
      px(18 + i * 4, 40 - h + 2, 1, Math.max(1, h - 4), '#fff1a8');
    }
    ctx.globalAlpha = 0.15 + 0.05 * flick(9);
    px(0, 0, 80, RH, '#f2b233');
    ctx.globalAlpha = 1;
    px(108, 6, 30, 26, '#000');
    ctx.drawImage(flag, 109, 7, 28, 24);
    px(70, 34, 120, 4, '#4a2e17');
    px(74, 38, 3, 10, '#3b2412');
    px(182, 38, 3, 10, '#3b2412');
    for (const x of [86, 120, 156]) {
      px(x, 29, 2, 5, '#efe4c8');
      if (Math.sin(t / 120 + x) > -0.6) px(x, 26 + (Math.sin(t / 80 + x) > 0 ? 0 : 1), 2, 3, '#f2b233');
    }
    px(96, 32, 10, 2, '#efe4c8');
    px(140, 32, 8, 2, '#d8c89c');
    px(206, 8, 20, 30, '#2a1c11');
    px(208, 10, 16, 26, '#1b2a3a');
    px(215, 10, 2, 26, '#2a1c11');
    px(208, 22, 16, 2, '#2a1c11');
  } else if (tab === 'audiencias') {
    // Columnas, alfombra hasta el trono y una fila de súbditos que espera.
    for (const x of [20, 70, 170, 220]) {
      px(x, 6, 8, 34, '#d8ccb0');
      px(x - 2, 4, 12, 3, st.trim);
      px(x - 2, 38, 12, 2, st.trim);
    }
    px(100, 40, 40, RH - 40, '#7a1f2b');
    px(104, 40, 32, RH - 40, '#8e2a36');
    px(110, 14, 20, 24, '#6b4a12');
    px(112, 10, 16, 6, st.trim);
    px(112, 18, 16, 14, '#7a1f2b');
    ctx.drawImage(flag, 113, 19, 14, 12);
    const n = Math.min(queue, 6);
    for (let i = 0; i < n; i++) {
      const x = 12 + i * 15 + (i > 2 ? 160 : 0);
      const bob = Math.round(Math.sin(t / 300 + i) * 0.6);
      px(x, 30 + bob, 6, 12, ['#5b4636', '#3e5a2e', '#4a3c6b', '#6b3a2e'][i % 4]);
      px(x + 1, 25 + bob, 4, 5, '#d9a273');
      px(x, 24 + bob, 6, 2, '#3b2a1e');
    }
    if (!n) {
      ctx.fillStyle = 'rgba(0,0,0,.35)';
      ctx.font = '8px monospace';
      ctx.fillText('nadie espera', 12, 30);
    }
  } else {
    // Gabinete: escritorio, vela, tintero, pergaminos y la ventana de noche.
    px(30, 8, 30, 24, '#0e1a2b');
    px(44, 8, 2, 24, '#3b2a1e');
    px(30, 19, 30, 2, '#3b2a1e');
    for (let i = 0; i < 5; i++) if ((t / 700 + i * 7) % 5 > 1) px(33 + ((i * 13) % 24), 10 + ((i * 7) % 18), 1, 1, '#fff1a8');
    px(90, 30, 110, 5, '#4a2e17');
    px(96, 35, 4, 13, '#3b2412');
    px(190, 35, 4, 13, '#3b2412');
    px(120, 26, 30, 4, '#efe4c8');
    px(152, 27, 14, 3, '#e0d4b0');
    px(176, 26, 5, 4, '#111');
    px(179, 18, 1, 9, '#e0d4b0');
    px(102, 22, 3, 8, '#efe4c8');
    const fl = flick(2);
    px(102, 18 + (fl > 0 ? 0 : 1), 3, 4, '#f2b233');
    px(103, 19, 1, 2, '#fff1a8');
    ctx.globalAlpha = 0.12 + 0.04 * fl;
    ctx.beginPath();
    ctx.arc(103, 20, 40, 0, Math.PI * 2);
    ctx.fillStyle = '#f2b233';
    ctx.fill();
    ctx.globalAlpha = 1;
    px(210, 14, 16, 26, '#5b4636');
    for (let i = 0; i < 4; i++) px(212, 16 + i * 6, 12, 4, ['#7a1f2b', '#1d4e89', '#2e7d32', '#c9921e'][i]);
  }
}

/** Escribe el texto poco a poco, como quien habla. */
function typewrite(el: HTMLElement, text: string, onTick?: () => void) {
  let i = 0;
  el.textContent = '';
  const step = () => {
    if (!el.isConnected) return;
    i = Math.min(text.length, i + 2);
    el.textContent = text.slice(0, i);
    onTick?.();
    if (i < text.length) window.setTimeout(step, 22);
  };
  step();
}

export async function openCourtTalk(socket: GameSocket, world: WorldModel, countryId: number, start: { tab?: Tab; key?: string } = {}) {
  const c = world.countries.get(countryId);
  if (!c) return;
  const overlay = document.createElement('div');
  overlay.className = 'modal court-modal';
  overlay.innerHTML = `<div class="modal-box court-talk" role="dialog" aria-label="La corte">
    <div class="re-head"><div class="hud-title">🏛 LA CORTE DE ${esc(c.name.toUpperCase())}</div><button class="close" aria-label="Cerrar">✕</button></div>
    <div class="ns-tabs ct-tabs"></div>
    <canvas class="ct-room" width="${RW}" height="${RH}"></canvas>
    <p class="ct-note hint"></p>
    <div class="ct-body"><p class="hint">Cargando…</p></div>
  </div>`;
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.court-talk')!;
  const body = box.querySelector<HTMLElement>('.ct-body')!;
  const note = box.querySelector<HTMLElement>('.ct-note')!;
  const cv = box.querySelector<HTMLCanvasElement>('.ct-room')!;
  const ctx = cv.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const flag = document.createElement('canvas');
  drawFlag(flag, c.flag, 1);
  let tab: Tab = start.tab ?? 'hablar';
  let key: string | null = start.key ?? null;
  let view: TalkView | null = null;
  let thread: TalkThread | null = null;
  let stops: (() => void)[] = [];
  let raf = 0;
  let lastSeen = 0;
  music.pushOverlay('corte');
  const frame = (t: number) => {
    raf = requestAnimationFrame(frame);
    drawRoom(ctx, tab, t, c, flag, view?.petitions.filter((p) => p.status === 'esperando').length ?? 0);
  };
  raf = requestAnimationFrame(frame);
  const onUpdate = (p: { key: string }) => {
    void refresh(!!p.key && p.key === key);
  };
  socket.on('talk:update', onUpdate);
  const close = () => {
    cancelAnimationFrame(raf);
    stops.forEach((s) => s());
    socket.off('talk:update', onUpdate);
    roomSound.set(null);
    music.popOverlay('corte');
    overlay.remove();
  };
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  box.querySelector('.close')!.addEventListener('click', close);

  const loyaltyBar = (l: number | null) => (l === null ? '' : `<span class="bar" title="Lealtad ${l}/100"><i style="width:${l}%;background:${l < 25 ? '#b3402e' : l < 50 ? '#c9921e' : '#5d8a3a'}"></i></span>`);
  const kindLabel: Record<CourtPerson['kind'], string> = { consejero: 'Consejo', heredero: 'Familia', bufon: 'Bufón', cortesano: 'Cortesanos', subdito: 'Súbditos' };

  const renderTabs = () => {
    const waiting = view?.petitions.filter((p) => p.status === 'esperando').length ?? 0;
    const unread = view?.letters.filter((l) => !l.read).length ?? 0;
    const tabs = box.querySelector<HTMLElement>('.ct-tabs')!;
    tabs.innerHTML = [
      ['hablar', '🗣 Cámara del consejo'],
      ['audiencias', `🙇 Audiencias${waiting ? ` <b class="ct-badge">${waiting}</b>` : ''}`],
      ['cartas', `✉ Gabinete de cartas${unread ? ` <b class="ct-badge">${unread}</b>` : ''}`],
    ].map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('');
    tabs.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      tab = b.dataset.tab as Tab;
      if (tab !== 'hablar') key = null;
      render();
    }));
  };

  const msgHtml = (m: TalkMsg, p: CourtPerson) => m.from === 'narrador'
    ? `<p class="ct-msg narr">${esc(m.text)}</p>`
    : `<div class="ct-msg ${m.from === 'rey' ? 'king' : 'them'}"><b>${m.from === 'rey' ? esc(c.ruler ? `${c.ruler.title} ${c.ruler.name}` : 'El rey') : esc(p.name)}</b><span>${esc(m.text)}</span></div>`;

  const renderChat = (pane: HTMLElement, fresh: boolean) => {
    if (!thread) {
      pane.innerHTML = '<div class="ct-empty"><p>Elegid con quién queréis hablar.</p><p class="hint">Escribid lo que queráis: preguntad, ordenad, prometed o amenazad. Cada uno os responde según su cargo, su carácter y su lealtad, y se acuerda de lo que le dijisteis. Lo que os pidan o lo que prometáis lo decide el Máster, y os llegará por carta.</p></div>';
      return;
    }
    const p = thread.person;
    pane.innerHTML = `<div class="ct-who"><canvas class="ct-face"></canvas><div><b>${esc(p.name)}</b><small>${esc(p.title)}${p.age ? ` · ${p.age} años` : ''}</small>
        ${p.traits.length ? `<small class="ct-traits">${p.traits.map(esc).join(' · ')}</small>` : ''}
        ${p.talks >= 3 && p.kind !== 'subdito' ? `<small class="ct-amb" title="Lo que se cuenta en los pasillos">Dicen que ansía ${esc(p.ambition)}.</small>` : ''}
        ${loyaltyBar(p.loyalty)}</div></div>
      <div class="ct-log"></div>
      <p class="ct-wait hint"></p>
      <div class="ct-say"><textarea rows="2" maxlength="600" placeholder="Hablad, majestad…"></textarea><button class="on">Decir</button></div>`;
    const face = pane.querySelector<HTMLCanvasElement>('.ct-face')!;
    stops.push(animateAvatar(face, () => p.avatar, 3));
    const log = pane.querySelector<HTMLElement>('.ct-log')!;
    const msgs = thread.messages;
    log.innerHTML = msgs.length ? msgs.map((m) => msgHtml(m, p)).join('') : `<p class="ct-msg narr">${esc(p.name)} ${p.kind === 'subdito' ? 'se arrodilla ante el trono, con la gorra entre las manos.' : p.kind === 'bufon' ? 'hace una reverencia exagerada y suenan sus cascabeles.' : 'se acerca y espera a que habléis.'}</p>`;
    // La última respuesta, escrita poco a poco si acaba de llegar.
    const last = msgs.at(-1);
    if (fresh && last && last.from === 'personaje' && last.at > lastSeen) {
      const span = log.querySelector<HTMLElement>('.ct-msg.them:last-of-type span');
      if (span) typewrite(span, last.text, () => (log.scrollTop = log.scrollHeight));
      face.classList.add('talking');
      window.setTimeout(() => face.classList.remove('talking'), Math.min(6000, last.text.length * 25));
      roomSound.paper(0.3);
    }
    lastSeen = Math.max(lastSeen, last?.at ?? 0);
    log.scrollTop = log.scrollHeight;
    const wait = pane.querySelector<HTMLElement>('.ct-wait')!;
    wait.textContent = thread.waiting ? `✒ ${p.name} medita su respuesta…` : '';
    const ta = pane.querySelector('textarea')!;
    const send = pane.querySelector<HTMLButtonElement>('.ct-say button')!;
    ta.disabled = send.disabled = thread.waiting;
    ta.addEventListener('input', () => roomSound.quill());
    const go = async () => {
      const text = ta.value.trim();
      if (!text) return;
      send.disabled = true;
      try {
        thread = await request<TalkThread>(socket, 'talk:say', { key: p.key, text });
        ta.value = '';
        renderChat(pane, false);
      } catch (err) {
        wait.textContent = (err as Error).message;
        send.disabled = false;
      }
    };
    send.addEventListener('click', () => void go());
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        void go();
      }
    });
    if (!thread.waiting) ta.focus();
  };

  const renderHablar = () => {
    const people = (view?.people ?? []).filter((p) => p.kind !== 'subdito');
    const groups = (['consejero', 'heredero', 'bufon', 'cortesano'] as const).map((k) => ({ k, list: people.filter((p) => p.kind === k) })).filter((g) => g.list.length);
    body.innerHTML = `<div class="ct-grid"><div class="ct-people">${groups.map((g) => `<div class="hud-label">${kindLabel[g.k]}</div>${g.list.map((p) => `<button class="ct-person ${p.key === key ? 'on' : ''}" data-key="${p.key}"><canvas></canvas><span><b>${esc(p.name)}</b><small>${esc(p.title)}</small>${loyaltyBar(p.loyalty)}</span></button>`).join('')}`).join('')}</div><div class="ct-chat"></div></div>`;
    body.querySelectorAll<HTMLButtonElement>('.ct-person').forEach((b) => {
      const p = people.find((x) => x.key === b.dataset.key)!;
      drawAvatar(b.querySelector('canvas')!, p.avatar, 'idle0', 1);
      b.addEventListener('click', () => void openThread(p.key));
    });
    renderChat(body.querySelector<HTMLElement>('.ct-chat')!, false);
  };

  const renderAudiencias = () => {
    const list = view?.petitions ?? [];
    const waiting = list.filter((p) => p.status === 'esperando');
    const done = list.filter((p) => p.status !== 'esperando');
    const label = { concedida: '✓ Concedida', negada: '✗ Negada', se_marcho: '… Se marchó sin respuesta', esperando: '' };
    body.innerHTML = `<p class="hint">Cada año llegan súbditos de todo el reino con sus súplicas. Podéis hablar con ellos y luego conceder o negar. Lo que decidáis pasa por la Mesa del Máster y os llegará por carta. Si nadie les atiende, se marchan al acabar el año.</p>
      <div class="ct-petitions">${waiting.map((p) => `<div class="ct-pet" data-id="${p.id}"><canvas></canvas><div><b>${esc(p.name)}</b> <small>${esc(p.trade)} de ${esc(p.place)}</small><p>«${esc(p.text)}»</p>
        <div class="le-actions"><button data-talk="p${p.id}">🗣 Hablar</button><button data-grant="${p.id}" class="on">Conceder</button><button data-deny="${p.id}" class="danger">Negar</button></div></div></div>`).join('') || '<p class="hint">Hoy no espera nadie en la antesala.</p>'}</div>
      ${done.length ? `<details><summary>Audiencias pasadas (${done.length})</summary>${done.map((p) => `<p>${label[p.status]} · <b>${esc(p.name)}</b>, ${esc(p.trade)} de ${esc(p.place)}: «${esc(p.text)}»</p>`).join('')}</details>` : ''}`;
    body.querySelectorAll<HTMLElement>('.ct-pet').forEach((el) => {
      const p = waiting.find((x) => x.id === Number(el.dataset.id))!;
      stops.push(animateAvatar(el.querySelector('canvas')!, () => p.avatar, 2));
    });
    body.querySelectorAll<HTMLButtonElement>('[data-talk]').forEach((b) => b.addEventListener('click', () => {
      tab = 'hablar';
      void openThread(b.dataset.talk!);
    }));
    const judge = async (id: number, grant: boolean) => {
      try {
        note.textContent = await request<string>(socket, 'talk:petition', { id, grant });
        roomSound.bell(0.6);
        await refresh(false);
      } catch (err) {
        note.textContent = (err as Error).message;
      }
    };
    body.querySelectorAll<HTMLButtonElement>('[data-grant]').forEach((b) => b.addEventListener('click', () => void judge(Number(b.dataset.grant), true)));
    body.querySelectorAll<HTMLButtonElement>('[data-deny]').forEach((b) => b.addEventListener('click', () => void judge(Number(b.dataset.deny), false)));
  };

  const letterHtml = (l: CourtLetter) => `<div class="ct-letter ${l.read ? 'read' : ''}" data-id="${l.id}" style="--wax:${esc(l.wax)}">
      <div class="ct-env"><span class="ct-seal"><i>${esc(c.name.slice(0, 1))}</i></span><b>${esc(l.title)}</b><small>De ${esc(l.from)} · año ${l.year}</small></div>
      <div class="ct-paper"><h4>${esc(l.title)}</h4><p>${esc(l.text).replace(/\n/g, '<br>')}</p><p class="ct-sign">— ${esc(l.from)}</p></div>
    </div>`;

  const renderCartas = () => {
    const reqs = view?.requests ?? [];
    body.innerHTML = `${reqs.length ? `<div class="hud-label">⏳ Esperando la decisión del Máster</div><ul class="ct-reqs">${reqs.map((r) => `<li>${COURT_REQUEST_KINDS[r.kind].icon} <b>${esc(r.who)}</b>: ${esc(r.text)}</li>`).join('')}</ul>` : ''}
      <div class="hud-label">Cartas recibidas</div>
      <div class="ct-letters">${(view?.letters ?? []).map(letterHtml).join('') || '<p class="hint">No ha llegado ninguna carta. Cuando el Máster decida lo que os piden o prometéis, aquí llegará su respuesta, lacrada.</p>'}</div>`;
    body.querySelectorAll<HTMLElement>('.ct-letter').forEach((el) => el.querySelector('.ct-env')!.addEventListener('click', async () => {
      const opened = el.classList.toggle('open');
      if (!opened) return;
      if (!el.classList.contains('read')) {
        el.classList.add('breaking');
        roomSound.seal();
        window.setTimeout(() => roomSound.paper(), 250);
        window.setTimeout(() => el.classList.replace('breaking', 'read'), 700);
        await request(socket, 'talk:read', { id: Number(el.dataset.id) }).catch(() => {});
        const l = view?.letters.find((x) => x.id === Number(el.dataset.id));
        if (l) l.read = true;
        renderTabs();
      } else roomSound.paper(0.6);
    }));
  };

  const render = () => {
    stops.forEach((s) => s());
    stops = [];
    renderTabs();
    roomSound.set(ROOM[tab]);
    note.textContent = view && !view.ai ? 'La IA del Máster está apagada: os responderán con lo que tengan preparado. Cuando la encienda, hablarán con sus propias palabras.' : '';
    if (tab === 'hablar') renderHablar();
    else if (tab === 'audiencias') renderAudiencias();
    else renderCartas();
  };

  const openThread = async (k: string) => {
    key = k;
    try {
      thread = await request<TalkThread>(socket, 'talk:thread', { key: k });
      lastSeen = thread.messages.at(-1)?.at ?? 0;
      roomSound.door();
    } catch (err) {
      note.textContent = (err as Error).message;
      thread = null;
    }
    render();
  };

  async function refresh(threadToo: boolean) {
    try {
      view = await request<TalkView>(socket, 'talk:view');
    } catch (err) {
      body.innerHTML = `<p class="hint">${esc((err as Error).message)}</p>`;
      return;
    }
    if (threadToo && key) {
      thread = await request<TalkThread>(socket, 'talk:thread', { key }).catch(() => thread);
      if (tab === 'hablar') {
        renderTabs();
        const pane = body.querySelector<HTMLElement>('.ct-chat');
        if (pane) {
          stops.forEach((s) => s());
          stops = [];
          renderChat(pane, true);
          body.querySelectorAll<HTMLCanvasElement>('.ct-person canvas').forEach((cv2) => {
            const p = view!.people.find((x) => x.key === (cv2.parentElement as HTMLElement).dataset.key);
            if (p) drawAvatar(cv2, p.avatar, 'idle0', 1);
          });
          return;
        }
      }
    }
    render();
  }

  await refresh(false);
  if (key) await openThread(key);
}
