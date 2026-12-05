import type { Gazette } from '@risk/shared';
import { mountPortraits, portraitHtml } from './portraits';
import { request, type GameSocket } from './net';
import { music } from './music';
import { openNavalScene } from './navalScene';
import { drawEngraving, sceneOf } from './gazetteArt';
import { loadedWorld } from './familyTree';
import { flagCanvas } from './flag';
import { WEATHERS, type Article } from '@risk/shared';

const KIND_LABEL: Record<string, string> = {
  naval: 'La mar',
  battle: 'Guerra',
  conquest: 'Fronteras',
  economy: 'Hacienda',
  revolt: 'Desórdenes',
  recruit: 'Ejércitos',
  rumor: 'Mentideros',
  event: 'Sucesos',
  decree: 'Decretos',
  propaganda: 'Comunicado',
  chronicle: 'Crónica',
  master: 'Crónicas de los reinos',
  communique: 'Por todas las cortes',
  church: 'Templos y fes',
  threat: 'La amenaza',
};

/** Último año de la Gaceta que este navegador ha leído. */
export function gazetteReadYear(): number {
  try {
    return Number(localStorage.getItem('rb-gz-read')) || 0;
  } catch {
    return 0;
  }
}

/** Ventana con la Gaceta del año (la última, o la que se elija). La promesa se cumple al cerrarla. */
export async function openGazette(socket: GameSocket, year?: number): Promise<void> {
  let resolveClosed: () => void = () => {};
  const closed = new Promise<void>((r) => (resolveClosed = r));
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = `<div class="modal-box gazette" role="dialog" aria-label="La Gaceta"><p class="hint">Cargando la Gaceta…</p></div>`;
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.gazette')!;
  music.pushOverlay('gaceta');
  const close = () => {
    music.popOverlay('gaceta');
    overlay.remove();
    resolveClosed();
  };
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  overlay.addEventListener('keydown', (e) => e.key === 'Escape' && close());

  const render = async (y?: number) => {
    let g: Gazette | null = null;
    let years: number[] = [];
    try {
      [g, years] = await Promise.all([request<Gazette | null>(socket, 'gazette:get', { year: y }), request<number[]>(socket, 'gazette:years')]);
    } catch (err) {
      box.innerHTML = `<p class="hint">${(err as Error).message}</p>`;
      return;
    }
    box.innerHTML = `
      <div class="gz-head">
        <div class="gz-top"><select class="gz-year" aria-label="Año">${years.map((v) => `<option value="${v}" ${v === g?.year ? 'selected' : ''}>Año ${v}</option>`).join('')}</select><button class="close" aria-label="Cerrar">✕</button></div>
        <div class="gz-title">La Gaceta Barroca</div>
        <div class="gz-sub">${g ? `Año de ${g.year} · Noticias de todos los reinos` : 'Todavía no se ha publicado ningún número'}</div>
      </div>
      <div class="gz-cols"></div>`;
    box.querySelector('.close')!.addEventListener('click', close);
    box.querySelector<HTMLSelectElement>('.gz-year')!.addEventListener('change', (e) => render(Number((e.target as HTMLSelectElement).value)));
    const cols = box.querySelector<HTMLElement>('.gz-cols')!;
    if (!g) {
      cols.innerHTML = '<p class="hint">La primera Gaceta sale al terminar el primer año de partida.</p>';
      return;
    }
    try {
      if (g.year > gazetteReadYear()) {
        localStorage.setItem('rb-gz-read', String(g.year));
        window.dispatchEvent(new Event('rb-gazette-read'));
      }
    } catch {
      /* */
    }
    renderIssue(cols, g);
  };
  await render(year);
  return closed;
}

/** Prioridad para la portada: lo más gordo del año. */
function weight(a: Article): number {
  const t = a.title.toLowerCase();
  if (a.kind === 'conquest' && t.includes('capital')) return 100;
  if (a.kind === 'battle') return 80;
  if (a.kind === 'threat') return 75;
  if (t.includes('independiente')) return 75;
  if (a.kind === 'naval') return 70;
  if (a.kind === 'conquest') return 60;
  if (t.includes('muere') || t.includes('prisionero')) return 55;
  if (a.kind === 'revolt') return 45;
  if (a.kind === 'master' || a.kind === 'communique') return 40;
  if (a.kind === 'event') return 30;
  return 10;
}

function articleEl(a: Article, idx: string, big = false): HTMLElement {
  const w = loadedWorld();
  const art = document.createElement('article');
  art.className = `gz-art kind-${a.kind}${big ? ' gz-lead' : ''}`;
  const cv = document.createElement('canvas');
  cv.className = 'gz-engraving';
  const colors = a.countries.map((id) => w?.countries.get(id)?.color).filter((x): x is string => !!x);
  drawEngraving(cv, sceneOf(a), `${a.title}|${idx}`, colors, big ? 220 : 140, big ? 92 : 72);
  const k = document.createElement('div');
  k.className = 'gz-kind';
  k.textContent = KIND_LABEL[a.kind] ?? '';
  const h = document.createElement(big ? 'h2' : 'h3');
  h.textContent = a.title;
  art.append(k, h, cv);
  // El retrato del rey cuando la noticia es de un solo reino.
  if (a.countries.length === 1 && w && ['master', 'communique', 'propaganda', 'event', 'church', 'recruit', 'economy'].includes(a.kind)) {
    h.insertAdjacentHTML('afterbegin', portraitHtml(w, a.countries[0], 'ruler', big ? 'md' : 'sm'));
    mountPortraits(h, w);
  }
  a.body.forEach((p, i) => {
    const el = document.createElement('p');
    el.textContent = p;
    if (i === 0 && big) el.className = 'gz-dropcap';
    art.append(el);
  });
  if (a.countries.length > 1 && w) {
    const tags = document.createElement('div');
    tags.className = 'gz-tags';
    for (const id of a.countries) {
      const c = w.countries.get(id);
      if (!c) continue;
      const t = document.createElement('span');
      t.append(flagCanvas(c.flag, 1), document.createTextNode(c.name));
      tags.append(t);
    }
    art.append(tags);
  }
  if (a.scene) {
    const b = document.createElement('button');
    b.className = 'gz-scene';
    b.textContent = 'Ver la batalla';
    b.addEventListener('click', () => openNavalScene(a.scene!, a.title));
    art.append(b);
  }
  return art;
}

/**
 * Número de la Gaceta: portada con la noticia del año y su grabado grande,
 * «Por todo el orbe» con lo que toca a todos y una sección por cada reino,
 * con su bandera, su rey y el clima que ha tenido.
 */
function renderIssue(cols: HTMLElement, g: { year: number; articles: Article[] }) {
  const w = loadedWorld();
  cols.className = 'gz-issue';
  cols.innerHTML = '';
  const list = g.articles.map((a, i) => ({ a, i }));
  const lead = [...list].sort((x, y) => weight(y.a) - weight(x.a))[0];
  if (lead) {
    const front = document.createElement('section');
    front.className = 'gz-front';
    front.append(articleEl(lead.a, String(lead.i), true));
    cols.append(front);
  }
  const rest = list.filter((x) => x !== lead);
  const world = rest.filter((x) => x.a.countries.length === 0 || x.a.kind === 'rumor');
  const byNation = new Map<number, typeof rest>();
  for (const x of rest) {
    if (world.includes(x)) continue;
    const id = x.a.countries[0];
    if (!byNation.has(id)) byNation.set(id, []);
    byNation.get(id)!.push(x);
  }
  const section = (title: HTMLElement, items: typeof rest) => {
    const s = document.createElement('section');
    s.className = 'gz-section';
    s.append(title);
    const body = document.createElement('div');
    body.className = 'gz-cols';
    for (const x of items) body.append(articleEl(x.a, String(x.i)));
    s.append(body);
    cols.append(s);
  };
  if (world.length) {
    const t = document.createElement('div');
    t.className = 'gz-sec-title';
    t.innerHTML = '<span>❦ Por todo el orbe ❦</span>';
    section(t, world);
  }
  const nations = [...byNation].sort((x, y) => y[1].length - x[1].length);
  for (const [id, items] of nations) {
    const c = w?.countries.get(id);
    const t = document.createElement('div');
    t.className = 'gz-sec-title gz-nation';
    if (c && w) {
      t.append(flagCanvas(c.flag, 2));
      const name = document.createElement('span');
      const wx = w.weatherOf(id);
      const b = document.createElement('b');
      b.textContent = c.name;
      const sm = document.createElement('small');
      sm.textContent = `${c.ruler ? `${c.ruler.title} ${c.ruler.name}` : 'Sin rey'}${wx !== 'normal' ? ` · ${WEATHERS[wx].icon} ${WEATHERS[wx].name}` : ''}`;
      name.append(b, sm);
      t.append(name);
    } else t.innerHTML = '<span>Noticias de un reino lejano</span>';
    section(t, items);
  }
}
