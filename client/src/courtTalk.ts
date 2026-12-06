// La corte: el rey habla escribiendo con sus consejeros, herederos, bufón,
// cortesanos y súbditos en audiencia; responde la IA local con la voz de cada
// uno (o frases hechas si está apagada). Tres estancias con su pixel art y su
// sonido: la cámara del consejo, la sala de audiencias y el gabinete de cartas,
// donde llegan las cartas lacradas con lo que decide el Máster.
import { fxChips } from './consequences';
import {
  COURT_OFFICES,
  COURT_REQUEST_KINDS,
  COURTIER_TRAITS,
  FACTIONS,
  PALACE_STYLES,
  PLAN_KINDS,
  TIE_KINDS,
  type Country,
  type CourtDilemma,
  type CourtLetter,
  type CourtLifeView,
  type CourtOffer,
  type CourtOffice,
  type CourtPerson,
  type KingRel,
  type Officer,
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

type Tab = 'hablar' | 'despacho' | 'audiencias' | 'lazos' | 'cartas';
const ROOM: Record<Tab, Room> = { hablar: 'consejo', despacho: 'cartas', audiencias: 'audiencia', lazos: 'consejo', cartas: 'cartas' };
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
  } else if (tab === 'despacho') {
    // Despacho: la mesa de mapas con banderitas, legajos y un reloj de arena.
    px(70, 28, 130, 6, '#4a2e17');
    px(76, 34, 4, 14, '#3b2412');
    px(190, 34, 4, 14, '#3b2412');
    px(80, 20, 110, 9, '#d8c89c');
    px(84, 22, 30, 5, '#8fb07a');
    px(118, 21, 24, 7, '#b9a26a');
    px(146, 23, 38, 4, '#6f9bc0');
    for (let i = 0; i < 5; i++) {
      const fx = 88 + i * 21, fy = 18 + ((i * 3) % 4);
      px(fx, fy, 1, 4, '#3b2a1e');
      px(fx + 1, fy, 3, 2, ['#7a1f2b', '#1d4e89', '#c9921e', '#2e7d32', '#6a1b9a'][i]);
    }
    const sand = ((t / 60) % 100) / 100;
    px(56, 22, 7, 1, '#6b4a12');
    px(56, 34, 7, 1, '#6b4a12');
    px(57, 23, 5, Math.round(5 * (1 - sand)), '#e8c77a');
    px(57, 33 - Math.round(5 * sand), 5, Math.round(5 * sand), '#e8c77a');
    px(59, 28, 1, 2, '#e8c77a');
    for (let i = 0; i < 3; i++) px(206 + i * 6, 26 - i * 3, 14, 3, '#efe4c8');
    px(10, 8, 34, 26, '#2a1c11');
    ctx.drawImage(flag, 12, 10, 30, 22);
  } else if (tab === 'lazos') {
    // Galería de retratos: marcos dorados y cortesanos que pasean y cuchichean.
    for (let i = 0; i < 6; i++) {
      const fx = 12 + i * 38;
      px(fx, 8, 22, 26, st.trim);
      px(fx + 2, 10, 18, 22, ['#3b2a1e', '#1b2a3a', '#2e2418', '#30203a', '#1f2e22', '#3a2020'][i]);
      px(fx + 7, 14, 8, 8, '#d9a273');
      px(fx + 5, 22, 12, 10, ['#7a1f2b', '#1d4e89', '#2e7d32', '#6a1b9a', '#c9921e', '#37474f'][i]);
    }
    for (let i = 0; i < 3; i++) {
      const x = ((t / (40 + i * 13)) + i * 80) % (RW + 20) - 10;
      const near = i === 1 && Math.abs(x - (((t / 40) % (RW + 20)) - 10)) < 12;
      px(x, 30, 6, 12, ['#5b4636', '#4a3c6b', '#3e5a2e'][i]);
      px(x + 1, 25, 4, 5, '#d9a273');
      if (near && Math.sin(t / 200) > 0) px(x + 6, 22, 5, 3, '#efe4c8');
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
  let life: CourtLifeView | null = null;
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
  const kindLabel: Record<CourtPerson['kind'], string> = { consejero: 'Consejo', oficial: 'Cargos de palacio', heredero: 'Familia', bufon: 'Bufón', cortesano: 'Cortesanos', subdito: 'Súbditos' };
  const traitName = (t: string) => COURTIER_TRAITS.find((k) => k.id === t)?.name ?? t;
  /** Clave de relación (los herederos van por nombre). */
  const relKey = (k: string) => {
    const m = /^h(\d+)$/.exec(k);
    const h = m ? world.countries.get(countryId)?.ruler?.heirs[Number(m[1])] : undefined;
    return h ? `h:${h.name}` : k;
  };
  const relBars = (r: KingRel | undefined) => r ? `<div class="ct-rel">${([['respect', 'Respeto', '#c9921e'], ['affection', 'Afecto', '#c0566a'], ['fear', 'Miedo', '#5a6b8a']] as const).map(([k, n, col]) => `<span title="${n}: ${r[k]}/100"><small>${n}</small><b class="bar"><i style="width:${r[k]}%;background:${col}"></i></b></span>`).join('')}</div>` : '';
  const offerCard = (o: CourtOffer) => `<div class="ct-offer ${o.origin} ${o.status}" data-id="${o.id}">
      <div class="ct-oh">${PLAN_KINDS[o.plan.kind]?.icon ?? '📜'} <b>${esc(o.title)}</b>${o.cost ? ` <span class="ct-cost" title="Cuesta">🪙 ${o.cost}</span>` : ''}${o.important ? ' <span class="ct-mesa" title="Si lo aceptáis, lo decide el Máster en su Mesa y os llega carta">⚖ Máster</span>' : ''}</div>
      <p>«${esc(o.text)}» <small>— ${esc(o.who)}${o.origin === 'peticion' ? ' (os lo pide)' : o.origin === 'suceso' ? '' : ' (os lo aconseja)'}</small></p>
      ${fxChips({ does: o.effects.filter((e) => !/[+−-]\s?\d/.test(e)), likes: o.effects.filter((e) => /\+\s?\d/.test(e)), hates: o.effects.filter((e) => /[−-]\s?\d/.test(e) && !/\+\s?\d/.test(e)) })}
      ${o.status === 'abierta' ? `<div class="le-actions"><button data-acc="${o.id}" class="on">${o.origin === 'peticion' ? 'Conceder' : 'Aceptar'}</button><button data-rej="${o.id}" class="danger">${o.origin === 'peticion' ? 'Negar' : 'Rechazar'}</button></div>` : `<small class="ct-res">${o.status === 'hecha' ? '✓' : o.status === 'en_mesa' ? '⚖' : '✗'} ${esc(o.result ?? o.status)}</small>`}
    </div>`;
  const bindOffers = (root: HTMLElement) => {
    const go = async (id: number, accept: boolean) => {
      root.querySelectorAll<HTMLButtonElement>(`[data-acc="${id}"],[data-rej="${id}"]`).forEach((b) => (b.disabled = true));
      try {
        note.textContent = await request<string>(socket, 'life:offer', { id, accept });
        if (accept) roomSound.seal();
        else roomSound.paper(0.5);
      } catch (err) {
        note.textContent = (err as Error).message;
      }
      await refresh(true);
    };
    root.querySelectorAll<HTMLButtonElement>('[data-acc]').forEach((b) => b.addEventListener('click', () => void go(Number(b.dataset.acc), true)));
    root.querySelectorAll<HTMLButtonElement>('[data-rej]').forEach((b) => b.addEventListener('click', () => void go(Number(b.dataset.rej), false)));
  };

  const renderTabs = () => {
    const waiting = view?.petitions.filter((p) => p.status === 'esperando').length ?? 0;
    const unread = view?.letters.filter((l) => !l.read).length ?? 0;
    const desk = (life?.offers.filter((o) => o.status === 'abierta').length ?? 0) + (life?.dilemmas.filter((d) => !d.chosen).length ?? 0);
    const tabs = box.querySelector<HTMLElement>('.ct-tabs')!;
    tabs.innerHTML = [
      ['hablar', '🗣 Cámara del consejo'],
      ['despacho', `📜 Despacho${desk ? ` <b class="ct-badge">${desk}</b>` : ''}`],
      ['audiencias', `🙇 Audiencias${waiting ? ` <b class="ct-badge">${waiting}</b>` : ''}`],
      ['lazos', '🕸 Lazos y facciones'],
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
      pane.innerHTML = '<div class="ct-empty"><p>Elegid con quién queréis hablar.</p><p class="hint">Escribid lo que queráis: preguntad, ordenad, prometed o amenazad. Cada uno os responde según su cargo, su carácter, su facción y cómo os mira (respeto, afecto, miedo), y se acuerda de lo que le dijisteis. Lo pequeño que ordenéis se hace al momento; lo grande (guerras, cargos, tierras, bodas, destituir o ejecutar, mucho oro) lo decide el Máster y os llega por carta. Si os piden algo o os proponen un plan, os aparecerá con dos botones.</p></div>';
      return;
    }
    const p = thread.person;
    const rk = relKey(p.key);
    const rel = life?.rel[rk] ?? p.rel;
    const fac = p.faction ? FACTIONS[p.faction] : null;
    const facMood = p.faction ? life?.factions.find((f) => f.id === p.faction)?.mood : undefined;
    const mine = (life?.offers ?? []).filter((o) => o.person === rk && (o.status === 'abierta' || Date.now() - o.at < 600_000));
    const ties = (life?.ties ?? []).filter((t) => t.a === rk || t.b === rk);
    pane.innerHTML = `<div class="ct-who"><canvas class="ct-face"></canvas><div><b>${esc(p.name)}</b><small>${esc(p.title)}${p.age ? ` · ${p.age} años` : ''}</small>
        ${p.traits.length ? `<small class="ct-traits">${p.traits.map((t) => esc(traitName(t))).join(' · ')}</small>` : ''}
        ${p.ill ? `<small class="ct-ill">🤒 Enfermo: ${esc(p.ill)}</small>` : ''}
        ${fac ? `<small class="ct-fac" title="${esc(fac.wants)}">${fac.icon} ${esc(fac.name)}${facMood !== undefined ? ` · ${facMood >= 60 ? 'contentos con vos' : facMood <= 40 ? 'descontentos con vos' : 'a la espera'}` : ''}</small>` : ''}
        ${ties.length ? `<small class="ct-ties">${ties.map((t) => `${TIE_KINDS[t.kind].icon} ${esc((t.a === rk ? t.names?.[1] : t.names?.[0]) ?? '')}`).join(' · ')}</small>` : ''}
        ${p.talks >= 3 && p.kind !== 'subdito' ? `<small class="ct-amb" title="Lo que se cuenta en los pasillos">Dicen que ansía ${esc(p.ambition)}.</small>` : ''}
        ${loyaltyBar(p.loyalty)}${relBars(rel)}
        ${rel?.memories.length ? `<details class="ct-mem"><summary>Lo que recuerda de vos (${rel.memories.length})</summary><ul>${[...rel.memories].reverse().map((m) => `<li class="${m.d > 0 ? 'good' : m.d < 0 ? 'bad' : ''}">${esc(m.text)} <small>(${m.year})</small></li>`).join('')}</ul></details>` : ''}</div></div>
      <div class="ct-log"></div>
      ${mine.length ? `<div class="ct-offers">${mine.map(offerCard).join('')}</div>` : ''}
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
    bindOffers(pane);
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
    const groups = (['consejero', 'oficial', 'heredero', 'bufon', 'cortesano'] as const).map((k) => ({ k, list: people.filter((p) => p.kind === k) })).filter((g) => g.list.length);
    const asks = (k: string) => (life?.offers ?? []).filter((o) => o.person === relKey(k) && o.status === 'abierta').length;
    body.innerHTML = `<div class="ct-grid"><div class="ct-people">${groups.map((g) => `<div class="hud-label">${kindLabel[g.k]}</div>${g.list.map((p) => `<button class="ct-person ${p.key === key ? 'on' : ''}" data-key="${p.key}"><canvas></canvas><span><b>${esc(p.name)}${p.ill ? ' 🤒' : ''}${asks(p.key) ? ` <i class="ct-dot" title="Os espera una respuesta">📜</i>` : ''}</b><small>${esc(p.title)}</small>${loyaltyBar(p.loyalty)}</span></button>`).join('')}`).join('')}</div><div class="ct-chat"></div></div>`;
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

  const dilemmaCard = (d: CourtDilemma) => `<div class="ct-dilemma ${d.chosen ? 'done' : ''}" data-id="${d.id}">
      <div class="ct-oh">${d.icon} <b>${esc(d.title)}</b> <small>año ${d.year}</small></div>
      <p>${esc(d.text)}</p>
      ${d.chosen ? `<small class="ct-res">${esc(d.result ?? '')}</small>` : `<div class="ct-opts">${d.options.map((o) => `<button data-dil="${d.id}" data-opt="${o.id}"><b>${esc(o.label)}${o.important ? ' ⚖' : ''}</b><small>${o.effects.map(esc).join(' · ')}</small></button>`).join('')}</div>`}
    </div>`;

  const officerCard = (o: Officer, hired: boolean) => `<div class="ct-off" data-oid="${o.id}"><canvas></canvas><div><b>${esc(o.name)}</b><small>${o.age} años · habilidad ${o.skill}/10 · ${o.traits.map(traitName).map(esc).join(', ')}</small>${hired ? loyaltyBar(o.loyalty) : ''}
      <div class="le-actions">${hired ? `<button data-talk="o${o.id}">🗣 Hablar</button><button data-fire="${o.office}" class="danger">Despedir</button>` : `<button data-hire="${o.office}" data-id="${o.id}" class="on">Contratar (${COURT_OFFICES[o.office].salary} de oro al año)</button>`}</div></div></div>`;

  const renderDespacho = () => {
    if (!life) {
      body.innerHTML = '<p class="hint">Cargando el despacho…</p>';
      return;
    }
    const open = life.offers.filter((o) => o.status === 'abierta');
    const dil = life.dilemmas.filter((d) => !d.chosen);
    const done = [...life.offers.filter((o) => o.status !== 'abierta'), ...life.dilemmas.filter((d) => d.chosen)];
    const r = c.ruler;
    const heirs = world.countries.get(countryId)?.ruler?.heirs ?? r?.heirs ?? [];
    const can = life.canChild;
    const offices = Object.keys(COURT_OFFICES) as CourtOffice[];
    body.innerHTML = `<p class="hint">Lo que os proponen vuestros consejeros, lo que os piden y los asuntos de palacio. Lo pequeño se hace en cuanto decís que sí; lo marcado con ⚖ lo decide después el Máster y os llega carta. Lo que no respondáis antes de que acabe el año se queda en nada (y alguno se lo tomará a mal).</p>
      <div class="hud-label">📜 Sobre vuestra mesa</div>
      <div class="ct-offers">${open.map(offerCard).join('') || '<p class="hint">Nadie os propone nada ahora mismo. Hablad con vuestros consejeros: os sugerirán cosas.</p>'}</div>
      <div class="hud-label">⚖ Asuntos de palacio</div>
      <div class="ct-dilemmas">${dil.map(dilemmaCard).join('') || '<p class="hint">Palacio está tranquilo. Por ahora.</p>'}</div>
      <div class="hud-label">👶 La sucesión</div>
      <div class="ct-heirs">${heirs.map((h) => `<span class="ct-heir">${h.girl ? '👧' : '👦'} <b>${esc(h.name)}</b> <small>${h.age} años${h.condition ? ` · ${esc(h.condition)}` : ''}${h.bastard ? ' · bastardo' : ''}${h.character?.length ? ` · ${h.character.map(traitName).map(esc).join(', ')}` : ''}</small></span>`).join('') || '<p class="hint">No tenéis hijos. El reino os mira.</p>'}</div>
      ${life.pregnancy ? `<p class="ct-preg">🕯 ${life.pregnancy.with === 'consorte' ? `Lo habéis intentado con ${esc(life.pregnancy.partner)}` : `Pasasteis una noche con ${esc(life.pregnancy.partner)}`}. Al acabar el año se sabrá si hay criatura, y cómo nace.${life.pregnancy.omen ? ` El astrólogo dice: «${esc(life.pregnancy.omen)}»` : ''}</p>` : ''}
      <div class="le-actions"><button class="ct-child" data-with="consorte" ${can.consorte ? `disabled title="${esc(can.consorte)}"` : ''}>💞 Buscar un heredero${r?.consort ? ` con ${esc(r.consort.name)}` : ' con la consorte'}</button><button class="ct-child" data-with="amante" ${can.amante ? `disabled title="${esc(can.amante)}"` : ''}>🌙 Con otra persona (bastardo)</button></div>
      <p class="hint">Puede no haber suerte, la criatura puede nacer con algún mal o el parto salir mal. Un buen médico de cámara ayuda. Con otra persona, el hijo será bastardo y habrá escándalo.</p>
      <div class="hud-label">🏛 Cargos de palacio</div>
      <div class="ct-offices">${offices.map((k) => {
        const holder = life!.offices.find((o) => o.office === k);
        const cands = life!.candidates[k] ?? [];
        return `<div class="ct-office"><div class="ct-oh">${COURT_OFFICES[k].icon} <b>${esc(COURT_OFFICES[k].name)}</b></div><p class="hint">${esc(COURT_OFFICES[k].desc)}</p>${holder ? officerCard(holder, true) : cands.length ? `<small>Candidatos de este año:</small>${cands.map((o) => officerCard(o, false)).join('')}` : '<p class="hint">Este año no se presenta nadie.</p>'}</div>`;
      }).join('')}</div>
      ${done.length ? `<details><summary>Decidido últimamente (${done.length})</summary>${done.map((x) => ('plan' in x ? offerCard(x) : dilemmaCard(x))).join('')}</details>` : ''}`;
    bindOffers(body);
    body.querySelectorAll<HTMLButtonElement>('[data-dil]').forEach((b) => b.addEventListener('click', async () => {
      body.querySelectorAll<HTMLButtonElement>(`[data-dil="${b.dataset.dil}"]`).forEach((x) => (x.disabled = true));
      try {
        note.textContent = await request<string>(socket, 'life:dilemma', { id: Number(b.dataset.dil), option: b.dataset.opt! });
        roomSound.bell(0.5);
      } catch (err) {
        note.textContent = (err as Error).message;
      }
      await refresh(false);
    }));
    body.querySelectorAll<HTMLButtonElement>('.ct-child').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        note.textContent = await request<string>(socket, 'life:child', { with: b.dataset.with as 'consorte' | 'amante' });
        roomSound.door();
      } catch (err) {
        note.textContent = (err as Error).message;
      }
      await refresh(false);
    }));
    const allOff = [...life.offices, ...Object.values(life.candidates).flat()];
    body.querySelectorAll<HTMLElement>('.ct-off').forEach((el) => {
      const o = allOff.find((x) => x && x.id === Number(el.dataset.oid));
      if (o) stops.push(animateAvatar(el.querySelector('canvas')!, () => o.avatar, 2));
    });
    body.querySelectorAll<HTMLButtonElement>('[data-hire]').forEach((b) => b.addEventListener('click', async () => {
      try {
        note.textContent = await request<string>(socket, 'life:hire', { office: b.dataset.hire!, id: Number(b.dataset.id) });
        roomSound.seal();
      } catch (err) {
        note.textContent = (err as Error).message;
      }
      await refresh(false);
    }));
    body.querySelectorAll<HTMLButtonElement>('[data-fire]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('¿Despedirle de verdad?')) return;
      try {
        note.textContent = await request<string>(socket, 'life:fire', { office: b.dataset.fire! });
      } catch (err) {
        note.textContent = (err as Error).message;
      }
      await refresh(false);
    }));
    body.querySelectorAll<HTMLButtonElement>('[data-talk]').forEach((b) => b.addEventListener('click', () => {
      tab = 'hablar';
      void openThread(b.dataset.talk!);
    }));
  };

  const renderLazos = () => {
    if (!life) {
      body.innerHTML = '<p class="hint">Cargando…</p>';
      return;
    }
    const col = (v: number) => (v < 30 ? '#b3402e' : v < 50 ? '#c9921e' : v < 70 ? '#8a9a3a' : '#5d8a3a');
    const people = (view?.people ?? []).filter((p) => p.kind !== 'subdito');
    body.innerHTML = `<div class="hud-label">👑 Lo que el reino opina de vos</div>
      <div class="ct-estates">${life.estates.map((e) => `<div class="ct-estate"><div class="ct-oh">${e.icon} <b>${esc(e.name)}</b> <span>${e.value}/100</span></div><b class="bar big"><i style="width:${e.value}%;background:${col(e.value)}"></i></b><p class="hint">${esc(e.effect)}</p>${e.why.length ? `<ul>${e.why.slice(0, 4).map((w) => `<li class="${w.d > 0 ? 'good' : 'bad'}">${w.d > 0 ? '+' : ''}${w.d} · ${esc(w.text)} <small>(${w.year})</small></li>`).join('')}</ul>` : ''}</div>`).join('')}</div>
      <div class="hud-label">⚜ Las facciones de la corte</div>
      <div class="ct-factions">${life.factions.map((f) => `<div class="ct-faction"><div class="ct-oh">${f.icon} <b>${esc(f.name)}</b> <span>${f.mood >= 60 ? 'contentos' : f.mood <= 40 ? 'descontentos' : 'a la espera'}</span></div><b class="bar"><i style="width:${f.mood}%;background:${col(f.mood)}"></i></b>
        <small>Quieren ${esc(f.wants)}.</small><small>${f.names.length ? f.names.map((n, i) => `${f.members[i] === f.leader ? '★ ' : ''}${esc(n)}`).join(', ') : 'Nadie en el consejo es de los suyos.'}</small>${f.why.length ? `<ul>${f.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}</div>`).join('')}</div>
      <div class="hud-label">🕸 Amistades, enemistades y amores</div>
      <ul class="ct-tielist">${life.ties.map((t) => `<li>${TIE_KINDS[t.kind].icon} <b>${esc(t.names?.[0] ?? t.a)}</b> y <b>${esc(t.names?.[1] ?? t.b)}</b> · ${esc(TIE_KINDS[t.kind].name.toLowerCase())}${t.secret ? ' 🔒 (secreto)' : ''} <small>desde ${t.since}</small></li>`).join('') || '<li class="hint">No se sabe de lazos especiales.</li>'}</ul>
      ${life.bribes.length ? `<div class="hud-label">💰 Oro de fuera</div><ul>${life.bribes.map((b) => `<li><b>${esc(b.name)}</b> cobra de ${esc(b.from)} (${b.gold} de oro, ${b.year})</li>`).join('')}</ul>` : ''}
      <div class="hud-label">👂 Chismes de palacio</div>
      <ul class="ct-gossip">${life.gossip.map((g) => `<li><small>${esc(g.from)}, ${g.year}:</small> ${esc(g.text)}</li>`).join('') || '<li class="hint">Nadie cuenta nada. Raro.</li>'}</ul>
      <div class="hud-label">👁 Cómo os miran</div>
      <div class="ct-looks">${people.map((p) => `<div><b>${esc(p.name)}</b><small>${esc(p.title)}</small>${relBars(life!.rel[relKey(p.key)] ?? p.rel)}</div>`).join('')}</div>`;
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
    else if (tab === 'despacho') renderDespacho();
    else if (tab === 'audiencias') renderAudiencias();
    else if (tab === 'lazos') renderLazos();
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
      [view, life] = await Promise.all([request<TalkView>(socket, 'talk:view'), request<CourtLifeView>(socket, 'life:view').catch(() => life)]);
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
