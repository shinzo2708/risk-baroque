// El Salón del trono: la corte del rey en pixel art animado (retrato, banderas,
// consejeros de pie, cortesanos y peticionarios) que cambia con el reino
// (fiesta, luto, guerra, pobreza, riqueza, excomunión, amenaza). Desde aquí se
// escucha al consejo y se llevan los motivos, la fe, las alianzas y los logros.
import { confirmIrreversible } from './confirm';
import {
  ACHIEVEMENTS,
  councilRoleName,
  OBJECTIVE_KINDS,
  PALACE_STYLES,
  relationKey,
  reputationLabel,
  toleranceLabel,
  rewardText,
  type Coalition,
  type Counsel,
  type Country,
  type ObjectivesView,
  type PowersView,
} from '@risk/shared';
import { request, type GameSocket } from './net';
import type { WorldModel } from './world';
import { avatarImageData } from './avatar';
import { drawFlag } from './flag';
import { openCouncillor } from './council';
import { openCourtTalk } from './courtTalk';
import { openNationSheet } from './nation';
import { openTurnAction } from './turnAction';
import { openDecisions } from './decisions';
import { openDiplomacy } from './diplomacyPanel';
import { helpButton } from './wiki';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const W = 256, H = 144;

type Mood = 'fiesta' | 'luto' | 'guerra' | 'pobreza' | 'riqueza' | 'excomunion' | 'amenaza' | 'calma';

const MOOD_TEXT: Record<Mood, string> = {
  fiesta: 'La corte está de fiesta: músicos, bailes y vino para todos.',
  luto: 'La corte está de luto. Crespones negros y velas por el rey difunto.',
  guerra: 'Hay guerra: soldados en las puertas y mapas sobre la mesa.',
  pobreza: 'Las arcas están vacías: peticionarios y mendigos esperan audiencia.',
  riqueza: 'El tesoro rebosa: cofres de oro junto al trono y cortesanos que adulan.',
  excomunion: 'Vuestra fe os ha declarado anatema: la capilla está cerrada y la corte, en penumbra.',
  amenaza: 'Arden hogueras en el horizonte: la amenaza exterior está cerca.',
  calma: 'Un año tranquilo en la corte: audiencias, chismes y algún peticionario.',
};

function moodOf(world: WorldModel, c: Country, pw: PowersView | null): Mood {
  const year = world.turn.year;
  const r = c.ruler;
  if (r && (r.title === 'Regente' || r.ancestors?.at(-1)?.died === year - 1)) return 'luto';
  if (pw?.church?.excommunicated) return 'excomunion';
  const wars = [...world.countries.values()].some((o) => o.id !== c.id && o.ownerId && (world.diplomacy.relations[relationKey(c.id, o.id)] ?? 0) <= -100);
  if (pw?.threat?.active && pw.threat.arrived && !pw.threat.defeated && pw.threat.countryId !== null) {
    const near = world.armies.some((a) => a.countryId === pw.threat!.countryId);
    if (near) return 'amenaza';
  }
  if (wars) return 'guerra';
  if (c.treasury < 150) return 'pobreza';
  const own = [...world.provinces.values()].filter((p) => p.countryId === c.id);
  const happy = own.length ? own.reduce((s, p) => s + p.happiness, 0) / own.length : 50;
  const party = world.marks.some((m) => m.country === c.id && ['banquete', 'fiesta', 'torneo', 'feria'].includes(m.scene));
  if (party || happy >= 72) return 'fiesta';
  if (c.treasury > 2000) return 'riqueza';
  return 'calma';
}

/** Retrato 64×64 a un canvas pequeño (para pintarlo escalado). */
function avatarCanvas(a: Parameters<typeof avatarImageData>[0], frame: Parameters<typeof avatarImageData>[1] = 'idle0'): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 64;
  // Sin el fondo del retrato: se pinta dos veces con fondos distintos y lo que cambia es fondo.
  const one = avatarImageData({ ...a, colors: { ...a.colors, background: 0 } }, frame);
  const two = avatarImageData({ ...a, colors: { ...a.colors, background: 7 } }, frame);
  for (let i = 0; i < one.data.length; i += 4) {
    if (one.data[i] !== two.data[i] || one.data[i + 1] !== two.data[i + 1] || one.data[i + 2] !== two.data[i + 2]) one.data[i + 3] = 0;
  }
  cv.getContext('2d')!.putImageData(one, 0, 0);
  return cv;
}

interface Walker {
  x: number;
  y: number;
  vx: number;
  kind: 'noble' | 'peticionario' | 'mendigo' | 'soldado' | 'bailarin' | 'musico' | 'monje' | 'paje';
  color: string;
  wait: number;
}

const ROLE_COLOR: Record<string, string> = { chancellor: '#1d4e89', marshal: '#7a1f2b', treasurer: '#2e7d32', bishop: '#6a1b9a', spymaster: '#2b2b3b' };

/** El dibujo del salón (se llama cada fotograma). */
function drawHall(ctx: CanvasRenderingContext2D, t: number, st: { c: Country; mood: Mood; king: HTMLCanvasElement | null; kingBlink: HTMLCanvasElement | null; council: { role: string; head: HTMLCanvasElement; x: number }[]; flag: HTMLCanvasElement; walkers: Walker[]; sparks: { x: number; y: number; c: string; v: number }[] }) {
  const style = PALACE_STYLES.find((p) => p.id === (st.c.court?.palace ?? 'barroco')) ?? PALACE_STYLES[0];
  const m = st.mood;
  const px = (x: number, y: number, w: number, h: number, col: string) => {
    ctx.fillStyle = col;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  };
  // Pared y suelo.
  px(0, 0, W, 92, style.wall);
  for (let x = 0; x < W; x += 16) px(x, 0, 1, 92, 'rgba(0,0,0,0.12)');
  px(0, 88, W, 4, style.trim);
  for (let y = 92; y < H; y += 8) for (let x = (y / 8) % 2 ? 0 : 8; x < W; x += 16) px(x, y, 8, 8, 'rgba(0,0,0,0.18)');
  px(0, 92, W, H - 92, 'transparent');
  ctx.globalCompositeOperation = 'destination-over';
  px(0, 92, W, H - 92, style.floor);
  ctx.globalCompositeOperation = 'source-over';
  // Ventanas con el cielo (con hogueras si llega la amenaza).
  for (const wx of [44, 196]) {
    px(wx, 14, 16, 34, '#2a1f16');
    const sky = m === 'amenaza' ? '#7a2a14' : m === 'luto' || m === 'excomunion' ? '#3a4458' : '#8fc3e6';
    px(wx + 2, 18, 12, 28, sky);
    px(wx + 4, 15, 8, 3, sky);
    if (m === 'amenaza') for (let k = 0; k < 3; k++) px(wx + 3 + k * 4, 40 - ((t / 120 + k) % 3), 2, 3, k % 2 ? '#f4a261' : '#e0b040');
    px(wx + 7, 18, 2, 28, '#2a1f16');
    px(wx + 2, 30, 12, 1, '#2a1f16');
    // Rayo de luz en el suelo.
    if (m !== 'luto' && m !== 'excomunion') {
      ctx.fillStyle = 'rgba(255,240,190,0.10)';
      ctx.beginPath();
      ctx.moveTo(wx + 2, 46);
      ctx.lineTo(wx + 14, 46);
      ctx.lineTo(wx + 34, 140);
      ctx.lineTo(wx + 8, 140);
      ctx.fill();
    }
  }
  // Columnas.
  for (const cx of [20, 82, 168, 230]) {
    px(cx, 6, 8, 82, style.trim);
    px(cx + 1, 8, 2, 78, 'rgba(255,255,255,0.25)');
    px(cx - 2, 4, 12, 4, style.trim);
    px(cx - 2, 84, 12, 4, style.trim);
    if (m === 'pobreza') px(cx + 4, 30, 1, 14, 'rgba(0,0,0,0.4)');
  }
  // Banderas del reino (con crespón negro en el luto).
  for (const bx of [100, 144]) {
    px(bx - 1, 8, 14, 2, '#5a3d22');
    ctx.drawImage(st.flag, bx, 10, 12, 24);
    const wave = Math.sin(t / 400 + bx) * 1;
    px(bx, 34 + wave, 12, 2, 'rgba(0,0,0,0.25)');
    if (m === 'luto') px(bx + 4, 10, 4, 26, '#111');
  }
  // Guirnaldas en la fiesta.
  if (m === 'fiesta') for (let x = 0; x < W; x += 6) px(x, 6 + Math.sin(x / 9) * 3, 3, 3, ['#c8102e', '#e0b040', '#2e7d32', '#1d4e89'][(x / 6) % 4]);
  // Alfombra y estrado.
  px(116, 92, 24, H - 92, '#8a1f2b');
  px(118, 92, 2, H - 92, '#e0b040');
  px(136, 92, 2, H - 92, '#e0b040');
  px(96, 80, 64, 6, style.trim);
  px(92, 86, 72, 6, '#5a3d22');
  // Trono.
  px(114, 36, 28, 46, '#5c2a1e');
  px(116, 38, 24, 42, '#8d1d2b');
  px(112, 34, 32, 4, '#e0b040');
  px(126, 28, 4, 6, '#e0b040');
  px(112, 64, 4, 18, '#e0b040');
  px(140, 64, 4, 18, '#e0b040');
  // El rey (respira y parpadea).
  const breathe = Math.round(Math.sin(t / 700));
  const kc = Math.floor(t / 3000) % 7 === 0 && (t % 3000) < 180 ? st.kingBlink : st.king;
  if (kc) ctx.drawImage(kc, 104, 34 + breathe, 48, 48);
  // Cofres de oro (riqueza).
  if (m === 'riqueza') for (const [x, y] of [[96, 96], [150, 98], [86, 104]]) {
    px(x, y, 12, 8, '#6b3f22');
    px(x, y, 12, 3, '#e0b040');
    if ((t / 200 + x) % 10 < 1) px(x + 4, y - 2, 2, 2, '#fff1a8');
  }
  // Mesa de mapas (guerra).
  if (m === 'guerra' || m === 'amenaza') {
    px(196, 104, 40, 4, '#6b3f22');
    px(198, 108, 3, 12, '#3b2416');
    px(231, 108, 3, 12, '#3b2416');
    px(198, 100, 36, 4, '#efe4c8');
    px(206, 101, 3, 2, '#c8102e');
    px(220, 102, 3, 1, '#1d4e89');
  }
  // Velas (luto, excomunión) que titilan.
  if (m === 'luto' || m === 'excomunion') for (const x of [60, 76, 180, 196]) {
    px(x, 92, 2, 8, '#efe4c8');
    if (Math.sin(t / 90 + x) > -0.6) px(x, 89 + (Math.sin(t / 60 + x) > 0 ? 0 : 1), 2, 3, '#f2c14e');
  }
  // Consejeros de pie.
  for (const k of st.council) {
    const y = 96;
    px(k.x - 5, y + 10, 10, 22, ROLE_COLOR[k.role] ?? '#444');
    px(k.x - 5, y + 30, 4, 3, '#2a1f16');
    px(k.x + 1, y + 30, 4, 3, '#2a1f16');
    ctx.drawImage(k.head, 14, 8, 36, 36, k.x - 7, y - 2 + (Math.sin(t / 900 + k.x) > 0.95 ? -1 : 0), 14, 14);
  }
  // Gente que va y viene.
  for (const w of st.walkers) {
    const step = Math.floor(t / 180 + w.x) % 2;
    const dance = w.kind === 'bailarin' ? Math.round(Math.sin(t / 150 + w.x) * 2) : 0;
    const body = w.kind === 'mendigo' ? '#7a6a58' : w.kind === 'soldado' ? '#9e9e9e' : w.kind === 'monje' ? '#3b2416' : w.color;
    px(w.x - 3, w.y - 12 + dance, 6, 9, body);
    px(w.x - 2, w.y - 16 + dance, 4, 4, '#d8a878');
    if (w.kind === 'noble' || w.kind === 'paje') px(w.x - 3, w.y - 17 + dance, 6, 2, w.kind === 'noble' ? '#2a1f16' : '#c8102e');
    if (w.kind === 'monje') px(w.x - 3, w.y - 17, 6, 3, '#3b2416');
    if (w.kind === 'soldado') {
      px(w.x - 2, w.y - 17, 4, 2, '#cfd8dc');
      px(w.x + 4, w.y - 24, 1, 22, '#8d6e63');
      px(w.x + 3, w.y - 26, 3, 3, '#cfd8dc');
    }
    if (w.kind === 'musico') px(w.x + 3, w.y - 10, 4, 3, '#a87a4a');
    if (w.kind === 'peticionario' || w.kind === 'mendigo') px(w.x + 3, w.y - 9, 3, 4, '#efe4c8');
    px(w.x - 3 + (step ? 1 : 0), w.y - 3, 2, 3, '#2a1f16');
    px(w.x + 1 - (step ? 1 : 0), w.y - 3, 2, 3, '#2a1f16');
  }
  // Confeti (fiesta) y destellos.
  for (const s of st.sparks) px(s.x, s.y, 1, 2, s.c);
  // Luz general.
  if (m === 'luto') px(0, 0, W, H, 'rgba(10,10,30,0.35)');
  if (m === 'excomunion') px(0, 0, W, H, 'rgba(40,0,50,0.35)');
  if (m === 'amenaza') px(0, 0, W, H, `rgba(120,30,0,${0.08 + 0.04 * Math.sin(t / 300)})`);
}

/** Abre el Salón del trono del rey. */
export async function openThrone(socket: GameSocket, world: WorldModel, countryId: number, isAdmin: boolean, startTab = 'consejo') {
  const c = world.countries.get(countryId);
  if (!c) return;
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = `<div class="modal-box throne" role="dialog" aria-label="Salón del trono">
    <div class="re-head"><div class="hud-title">🏰 SALÓN DEL TRONO · ${esc(c.name.toUpperCase())}</div>${helpButton('salon')}<button class="close" aria-label="Cerrar">✕</button></div>
    <div class="th-wrap">
      <div class="th-stage"><canvas width="${W}" height="${H}"></canvas><div class="th-hot"></div><p class="th-mood hint"></p>
        <div class="le-actions th-go"><button class="th-action">✍ Acción del año</button><button class="th-dec">⚖ Sucesos</button><button class="th-sheet">📜 Ficha del reino</button><button class="th-diplo">✉ Diplomacia</button><button class="th-talk">🗣 Hablar con la corte</button><button class="th-aud">🙇 Audiencias</button></div>
      </div>
      <div class="th-side">
        <div class="ns-tabs"><button data-tab="consejo" class="on">🗣 Consejo</button><button data-tab="motivos">🎯 Motivos</button><button data-tab="iglesia">🕯 Fe</button><button data-tab="alianzas">🤝 Alianzas</button><button data-tab="logros">🏆 Logros</button></div>
        <div class="th-body"><p class="hint">Cargando…</p></div>
      </div>
    </div></div>`;
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.modal-box')!;
  let raf = 0;
  let poll = 0;
  const close = () => {
    cancelAnimationFrame(raf);
    window.clearTimeout(poll);
    overlay.remove();
  };
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  box.querySelector('.close')!.addEventListener('click', close);
  box.querySelector('.th-action')!.addEventListener('click', () => void openTurnAction(socket, world));
  box.querySelector('.th-dec')!.addEventListener('click', () => openDecisions(socket, world, countryId));
  box.querySelector('.th-sheet')!.addEventListener('click', () => void openNationSheet(socket, countryId, isAdmin));
  box.querySelector('.th-diplo')!.addEventListener('click', () => openDiplomacy(socket, world, countryId));
  box.querySelector('.th-talk')!.addEventListener('click', () => void openCourtTalk(socket, world, countryId));
  box.querySelector('.th-aud')!.addEventListener('click', () => void openCourtTalk(socket, world, countryId, { tab: 'audiencias' }));

  let pw: PowersView | null = null;
  let ov: ObjectivesView | null = null;
  let counsel: Counsel | null = null;
  let lifeV: import('@risk/shared').CourtLifeView | null = null;
  const [a, b, k, lv] = await Promise.allSettled([
    request<PowersView>(socket, 'powers:get'),
    request<ObjectivesView>(socket, 'objectives:get'),
    request<Counsel>(socket, 'counsel:get', {}),
    request<import('@risk/shared').CourtLifeView>(socket, 'life:view'),
  ]);
  if (lv.status === 'fulfilled') lifeV = lv.value;
  if (a.status === 'fulfilled') pw = a.value;
  if (b.status === 'fulfilled') ov = b.value;
  if (k.status === 'fulfilled') counsel = k.value;

  // --- La escena ---
  const cv = box.querySelector('canvas')!;
  const ctx = cv.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const mood = moodOf(world, c, pw);
  box.querySelector('.th-mood')!.textContent = MOOD_TEXT[mood];
  const flag = document.createElement('canvas');
  drawFlag(flag, c.flag, 1);
  const council = (c.court?.council ?? []).slice(0, 5).map((x, i) => ({ role: x.role, head: avatarCanvas(x.avatar), x: [66, 84, 172, 190, 50][i], id: x.id }));
  const scene = {
    c,
    mood,
    king: c.ruler && c.ruler.title !== 'Regente' ? avatarCanvas(c.ruler.avatar) : null,
    kingBlink: c.ruler && c.ruler.title !== 'Regente' ? avatarCanvas(c.ruler.avatar, 'idle1') : null,
    council,
    flag,
    walkers: [] as Walker[],
    sparks: [] as { x: number; y: number; c: string; v: number }[],
  };
  const crowd: Walker['kind'][] = {
    fiesta: ['bailarin', 'bailarin', 'musico', 'noble', 'noble', 'paje', 'bailarin', 'musico'],
    luto: ['monje', 'noble'],
    guerra: ['soldado', 'soldado', 'noble', 'paje', 'soldado'],
    pobreza: ['mendigo', 'peticionario', 'mendigo', 'peticionario', 'peticionario'],
    riqueza: ['noble', 'noble', 'paje', 'noble', 'musico'],
    excomunion: ['monje', 'peticionario'],
    amenaza: ['soldado', 'soldado', 'peticionario', 'mendigo', 'soldado'],
    calma: ['noble', 'peticionario', 'paje', 'monje'],
  }[mood] as Walker['kind'][];
  // El humor del reino también se ve en el salón: mendigos si el pueblo sufre, monjes si el clero manda, nobles si la nobleza os quiere.
  const est = (id: string) => lifeV?.estates.find((e) => e.id === id)?.value ?? 50;
  if (est('pueblo') < 35) crowd.push('mendigo', 'peticionario');
  if (est('clero') > 65) crowd.push('monje');
  if (est('nobleza') > 65) crowd.push('noble', 'paje');
  if (est('nobleza') < 30) crowd.splice(0, crowd.filter((x) => x === 'noble').length ? 1 : 0);
  if (lifeV?.offices.some((o) => o.office === 'capitan')) crowd.push('soldado');
  if (lifeV?.pregnancy) crowd.push('musico');
  const colors = ['#7a1f2b', '#1d4e89', '#2e7d32', '#6a1b9a', '#c9921e', '#37474f'];
  scene.walkers = crowd.map((kind, i) => ({ kind, x: 14 + ((i * 53) % 228), y: 112 + ((i * 7) % 26), vx: (i % 2 ? 1 : -1) * (kind === 'soldado' ? 0 : 0.25 + (i % 3) * 0.1), color: colors[i % colors.length], wait: 0 }));
  // Puntos para pinchar a los consejeros.
  const hot = box.querySelector<HTMLElement>('.th-hot')!;
  for (const k2 of council) {
    const x = c.court?.council.find((q) => q.id === k2.id);
    if (!x) continue;
    const btn = document.createElement('button');
    btn.className = 'th-person';
    btn.style.left = `${((k2.x - 8) / W) * 100}%`;
    btn.style.top = `${(92 / H) * 100}%`;
    btn.style.width = `${(16 / W) * 100}%`;
    btn.style.height = `${(40 / H) * 100}%`;
    btn.title = `${councilRoleName(x.role, c.religion)}: ${x.name}`;
    btn.addEventListener('click', () => openCouncillor(socket, world, c, x, () => {}));
    hot.append(btn);
  }
  let last = 0;
  const frame = (t: number) => {
    raf = requestAnimationFrame(frame);
    if (t - last < 80) return;
    last = t;
    for (const w of scene.walkers) {
      if (w.wait > 0) {
        w.wait--;
        continue;
      }
      w.x += w.vx;
      if (w.x < 8 || w.x > W - 8 || (w.x > 108 && w.x < 148 && Math.random() < 0.02)) {
        w.vx = -w.vx;
        w.wait = 10 + Math.floor(Math.random() * 30);
      }
    }
    if (mood === 'fiesta' && scene.sparks.length < 40) scene.sparks.push({ x: Math.random() * W, y: 0, c: ['#c8102e', '#e0b040', '#2e7d32', '#5fa8d3'][Math.floor(Math.random() * 4)], v: 0.6 + Math.random() });
    if (mood === 'riqueza' && Math.random() < 0.2) scene.sparks.push({ x: 90 + Math.random() * 76, y: 90 + Math.random() * 20, c: '#fff1a8', v: -0.3 });
    scene.sparks = scene.sparks.filter((s) => (s.y += s.v) < H && s.y > 60 - (s.v < 0 ? 30 : 999));
    ctx.clearRect(0, 0, W, H);
    drawHall(ctx, t, scene);
  };
  raf = requestAnimationFrame(frame);

  // --- Las pestañas ---
  const body = box.querySelector<HTMLElement>('.th-body')!;
  const cname = (id: number) => world.countries.get(id)?.name ?? '¿?';
  const kingsList = () => [...world.countries.values()].filter((o) => o.ownerId && !o.npc && o.id !== countryId);
  const say = (m: string, bad = false) => {
    const el = body.querySelector<HTMLElement>('.th-msg');
    if (el) {
      el.textContent = m;
      el.classList.toggle('bad', bad);
    }
  };
  const act = async (event: Parameters<typeof request>[1], payload: unknown, ok: string) => {
    try {
      await request(socket, event, payload as never);
      pw = await request<PowersView>(socket, 'powers:get');
      show(tab);
      say(ok);
    } catch (err) {
      say((err as Error).message, true);
    }
  };
  let tab = 'consejo';

  const courtMood = () => {
    if (!lifeV) return '';
    const col = (v: number) => (v < 30 ? '#b3402e' : v < 50 ? '#c9921e' : v < 70 ? '#8a9a3a' : '#5d8a3a');
    const open = lifeV.offers.filter((o) => o.status === 'abierta').length + lifeV.dilemmas.filter((d) => !d.chosen).length;
    return `<div class="th-estates">${lifeV.estates.map((e) => `<span title="${esc(e.effect)}">${e.icon} ${esc(e.name)} <b class="bar"><i style="width:${e.value}%;background:${col(e.value)}"></i></b></span>`).join('')}</div>
      <div class="th-facs">${lifeV.factions.map((f) => `<span title="${esc(f.wants)}">${f.icon} ${f.mood >= 60 ? 'contentos' : f.mood <= 40 ? '<b>descontentos</b>' : 'a la espera'}</span>`).join(' · ')}</div>
      ${open ? `<p class="hint">📜 Tenéis ${open} ${open === 1 ? 'asunto' : 'asuntos'} esperando en el despacho (🗣 Hablar con la corte → Despacho).</p>` : ''}`;
  };
  const tabConsejo = () => {
    if (!counsel) return `${courtMood()}<p class="hint">El consejo no se ha reunido todavía.</p>`;
    return `${courtMood()}${counsel.pending ? '<p class="hint">⏳ Los consejeros están pensando qué deciros (IA)… de momento, lo de siempre.</p>' : counsel.source === 'IA' ? '<p class="hint">🧠 Este año hablan con sus propias palabras.</p>' : ''}
      ${counsel.lines.map((l) => `<div class="th-voice st-${l.stance}"><b>${esc(l.who)}</b> <small>${esc(l.title)} · ${l.stance}</small><p>«${esc(l.text)}»</p></div>`).join('')}`;
  };
  const tabMotivos = () => {
    if (!ov) return '<p class="hint">Sin motivos.</p>';
    const y = world.turn.year;
    const open = ov.mine.filter((o) => !o.done && !o.failed);
    const closed = ov.mine.filter((o) => o.done || o.failed);
    return `<p class="hint">Solo vos y el Máster conocéis estos motivos. No hay marcador: son razones para tratar con otros reyes. ${helpButton('motivos', '¿Cómo funcionan?')}</p>
      ${open.map((o) => `<div class="th-motive"><div class="th-mk">${esc(OBJECTIVE_KINDS[o.kind].name)}${o.target !== null ? ` · ${esc(cname(o.target))}` : ''} <small>${o.deadline - y <= 0 ? 'último año' : `quedan ${o.deadline - y} ${o.deadline - y === 1 ? "año" : "años"}`}</small></div>
        <p class="th-story">«${esc(o.text)}»</p>
        <p><b>Objetivo:</b> ${esc(o.goal)}${o.kind === 'ally' ? ` (${o.progress ?? 0}/${o.years} años)` : ''}</p>
        <p><b>Si lo lográis:</b> ${esc(rewardText(o.reward))}.</p>
        <p class="hint"><b>Si no:</b> ${esc(o.penalty)}</p></div>`).join('') || '<p class="hint">Ningún motivo abierto: el canciller os traerá uno nuevo al acabar el año.</p>'}
      ${closed.length ? `<details><summary>Motivos cerrados (${closed.length})</summary>${closed.map((o) => `<p>${o.done ? '✓' : '✗'} ${esc(OBJECTIVE_KINDS[o.kind].name)}: ${esc(o.goal)} <small>(${o.closedYear})</small></p>`).join('')}</details>` : ''}
      ${ov.discovered.length ? `<div class="hud-label">🕵 Lo que vuestros espías saben de otros</div>${ov.discovered.map((o) => `<p><b>${esc(o.countryName)}</b> — ${esc(OBJECTIVE_KINDS[o.kind].name)}: ${esc(o.goal)}</p>`).join('')}` : ''}`;
  };
  const tabIglesia = () => {
    const ch = pw?.church;
    if (!ch) return '<p class="hint">Vuestra fe aún no os conoce.</p>';
    const au = ch.authority;
    const faithful = kingsList().filter((o) => o.religion === c.religion);
    const wars = faithful.filter((o) => (world.diplomacy.relations[relationKey(countryId, o.id)] ?? 0) <= -100);
    const pct = (ch.favor + 100) / 2;
    const vs = (d: (typeof ch.demands)[number]) => (d.against === 'amenaza' ? ` contra ${esc(pw?.threat?.name ?? 'la amenaza')}` : d.against ? ` contra los fieles de ${esc(ch.others.find((o) => o.religion === d.against)?.faith ?? 'otra fe')}` : '');
    return `<p>Vuestra fe es <b>${esc(au.faith)}</b>, guiada por el <b>${esc(au.title)} ${esc(au.leader)}</b> desde su sede sagrada de <b>${esc(au.seatName)}</b>. ${helpButton('iglesia')}</p>
      <div class="th-favor"><i style="width:${pct}%;background:${ch.favor >= 15 ? '#5d8a3a' : ch.favor > -15 ? '#c9921e' : '#b3402e'}"></i></div>
      <p>Favor: <b>${ch.favor}</b> · <b>${esc(ch.standing)}</b>${ch.blessedThisYear ? ' · ✨ os bendijo el año pasado' : ''}</p>
      ${ch.demands.map((d) => `<div class="th-demand">El ${esc(au.title)} pide <b>${d.gold} de oro</b> ${d.kind === 'diezmo' ? 'de diezmo' : `para la guerra santa${vs(d)}`}. <button data-pay="${d.id}">Pagar</button> <button data-deny="${d.id}" class="danger">Negarse</button></div>`).join('')}
      <div class="hud-label">Denunciar a un rey de vuestra fe ante el ${esc(au.title)} (150 de oro)</div>
      ${faithful.length ? `<div class="le-actions"><select class="th-den">${faithful.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select><button class="th-den-go">Denunciar</button></div>` : '<p class="hint">Ningún otro rey comparte vuestra fe.</p>'}
      <div class="hud-label">Pedir al ${esc(au.title)} que medie la paz con un rey de vuestra fe (100 de oro)</div>
      ${wars.length ? `<div class="le-actions"><select class="th-med">${wars.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select><button class="th-med-go">Pedir mediación</button></div>` : '<p class="hint">No estáis en guerra con ningún rey de vuestra fe.</p>'}
      ${ch.excommunicatedRealms.length ? `<p class="hint">En anatema: ${ch.excommunicatedRealms.map((id) => esc(cname(id))).join(', ')}.</p>` : ''}
      ${ch.others.length ? `<div class="hud-label">Las otras fes</div>${ch.others.map((o) => `<p>${esc(o.faith)} <small>(${esc(o.title)} ${esc(o.leader)}, en ${esc(o.seatName)})</small> · <b>${esc(toleranceLabel(o.tolerance))}</b></p>`).join('')}` : ''}
      <p class="th-msg hint"></p>`;
  };
  const tabAlianzas = () => {
    if (!pw) return '';
    const mine = pw.coalitions.filter((x) => x.members.includes(countryId));
    const invites = pw.coalitions.filter((x) => x.invited.includes(countryId));
    const others = pw.coalitions.filter((x) => !x.members.includes(countryId) && !x.invited.includes(countryId));
    const against = (x: Coalition) => (x.against === 'threat' ? pw!.threat?.name ?? 'la amenaza' : cname(x.against));
    const threatOn = pw.threat?.active && !pw.threat.defeated;
    return `${pw.calls.filter((x) => x.ally === countryId).map((x) => `<div class="th-call">⚔ <b>${esc(cname(x.caller))}</b> os llama a las armas contra <b>${esc(cname(x.enemy))}</b> por vuestro ${esc(x.bond)}. Si no respondéis este año, será traición.<br><button data-acudir="${x.id}">Acudir</button> <button data-negar="${x.id}" class="danger">Negarse</button></div>`).join('')}
      <p>Vuestra reputación: <b>${pw.reputation[countryId] ?? 50}</b> (${esc(reputationLabel(pw.reputation[countryId] ?? 50))}). ${helpButton('coaliciones')}</p>
      ${invites.map((x) => `<div class="th-call">🤝 Os invitan a «${esc(x.name)}» contra ${esc(against(x))}. <button data-join="${x.id}">Unirse</button> <button data-nojoin="${x.id}">Rechazar</button></div>`).join('')}
      ${mine.map((x) => `<div class="th-coal"><b>«${esc(x.name)}»</b> contra ${esc(against(x))}<br><small>Miembros: ${x.members.map((m) => `${esc(cname(m))}${m === x.leader ? ' (cabeza)' : ''}`).join(', ')}</small>
        <div class="le-actions"><select data-inv-sel="${x.id}">${kingsList().filter((o) => !x.members.includes(o.id) && o.id !== x.against).map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select><button data-inv="${x.id}">Invitar</button><button data-leave="${x.id}" class="danger">Salir</button></div></div>`).join('')}
      ${others.length ? `<p class="hint">Otras coaliciones: ${others.map((x) => `«${esc(x.name)}» (${x.members.map(cname).map(esc).join(', ')}) contra ${esc(against(x))}`).join('; ')}.</p>` : ''}
      <div class="hud-label">Fundar una coalición</div>
      <div class="le-actions"><input class="th-cname" maxlength="60" placeholder="Liga de …"><select class="th-cagainst">${threatOn ? `<option value="threat">${esc(pw.threat!.name)}</option>` : ''}${kingsList().map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select><button class="th-cgo">Fundar</button></div>
      <p class="hint">Los pactos de dos (alianza militar, pacto defensivo, rutas, bodas) se firman en ✉ Diplomacia.</p>
      <p class="th-msg hint"></p>`;
  };
  const tabLogros = () => {
    const got = pw?.achievements ?? {};
    return `<p>${c.court?.nickname ? `Le llaman <b>${esc(c.ruler?.name ?? '')} ${esc(c.court.nickname)}</b>. ` : 'Aún no le han puesto apodo. '}Prestigio: <b>${Math.round(c.court?.prestige ?? 0)}</b>. ${helpButton('dinastia')}</p>
      <div class="th-ach">${ACHIEVEMENTS.map((x) => `<div class="${got[x.id] !== undefined ? 'on' : ''}" title="${got[x.id] !== undefined ? `Año ${got[x.id]}` : 'Todavía no'}">${x.icon}<small>${esc(x.name)}</small></div>`).join('')}</div>`;
  };

  const show = (t: string) => {
    tab = t;
    box.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((x) => x.classList.toggle('on', x.dataset.tab === t));
    body.innerHTML = t === 'consejo' ? tabConsejo() : t === 'motivos' ? tabMotivos() : t === 'iglesia' ? tabIglesia() : t === 'alianzas' ? tabAlianzas() : tabLogros();
    const on = (sel: string, fn: (el: HTMLElement) => void) => body.querySelectorAll<HTMLElement>(sel).forEach((el) => el.addEventListener('click', () => fn(el)));
    on('[data-pay]', (el) => void act('church:answer', { id: Number(el.dataset.pay), pay: true }, 'Pagado. Vuestra fe lo agradece.'));
    on('[data-deny]', (el) => void confirmIrreversible({ title: 'Negarse a vuestra fe', lines: ['Vuestra fe pierde favor con el reino (−12).', 'La Gaceta contará el desaire.'], ok: 'Sí, negarse' }).then((ok) => { if (ok) void act('church:answer', { id: Number(el.dataset.deny), pay: false }, 'Os habéis negado. En la sede sagrada toman nota.'); }));
    on('.th-den-go', () => void act('church:denounce', { target: Number(body.querySelector<HTMLSelectElement>('.th-den')!.value) }, 'La denuncia viaja a la sede sagrada; se sabrá al acabar el año.'));
    on('.th-med-go', () => void act('church:mediate', { target: Number(body.querySelector<HTMLSelectElement>('.th-med')!.value) }, 'Vuestra fe propone la paz en vuestro nombre.'));
    on('[data-acudir]', (el) => void act('call:answer', { id: Number(el.dataset.acudir), accept: true }, 'Acudís a la llamada: todas las cortes lo verán.'));
    on('[data-negar]', (el) => void confirmIrreversible({ title: 'Negarse a la llamada a las armas', lines: ['Es una traición a vuestro aliado: el pacto o la coalición se rompe.', 'Reputación −20, favor de vuestra fe −10 y relación con el aliado −30.', 'Ganáis el logro «Traidor» y la Gaceta lo contará.'], ok: 'Sí, negarse' }).then((ok) => { if (ok) void act('call:answer', { id: Number(el.dataset.negar), accept: false }, 'Os habéis negado. Habrá consecuencias.'); }));
    on('[data-join]', (el) => void act('coalition:answer', { id: Number(el.dataset.join), accept: true }, 'Os habéis unido a la coalición.'));
    on('[data-nojoin]', (el) => void act('coalition:answer', { id: Number(el.dataset.nojoin), accept: false }, 'Invitación rechazada.'));
    on('[data-leave]', (el) => void confirmIrreversible({ title: 'Abandonar la coalición', lines: ['Salís de la coalición al momento.', 'Si hay guerra contra su enemigo, es casi una traición: reputación −12 y favor de vuestra fe −5 (si no, solo −3 de reputación).', 'Los demás miembros y la Gaceta lo sabrán.'], ok: 'Sí, abandonarla' }).then((ok) => { if (ok) void act('coalition:leave', { id: Number(el.dataset.leave) }, 'Habéis salido de la coalición.'); }));
    on('[data-inv]', (el) => {
      const sel = body.querySelector<HTMLSelectElement>(`[data-inv-sel="${el.dataset.inv}"]`);
      if (sel?.value) void act('coalition:invite', { id: Number(el.dataset.inv), country: Number(sel.value) }, 'Invitación enviada.');
    });
    on('.th-cgo', () => {
      const v = body.querySelector<HTMLSelectElement>('.th-cagainst')!.value;
      void act('coalition:create', { name: body.querySelector<HTMLInputElement>('.th-cname')!.value, against: v === 'threat' ? 'threat' : Number(v) }, 'Coalición fundada. Invitad a los demás.');
    });
  };
  box.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((x) => x.addEventListener('click', () => show(x.dataset.tab!)));
  show(startTab);
  // Si la IA está pensando el consejo, se vuelve a preguntar un rato después.
  const repoll = (n: number) => {
    if (!counsel?.pending || n > 12 || !document.body.contains(overlay)) return;
    poll = window.setTimeout(async () => {
      counsel = await request<Counsel>(socket, 'counsel:get', {}).catch(() => counsel);
      if (tab === 'consejo') show('consejo');
      repoll(n + 1);
    }, 10_000);
  };
  repoll(0);
}
