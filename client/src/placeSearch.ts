// Encontrar sitios: el buscador del mapa (🔍, «/» o Ctrl+F), los selectores
// que se filtran escribiendo y los nombres de provincias, ciudades y reinos
// que se vuelven enlaces en los textos (Gaceta, despachos, cartas, fichas…).
// Solo usa lo que el jugador ya ve: nada de ejércitos ocultos ni secretos.
import { MAP_W, RELIGIONS, sceneDef, type PowersView } from '@risk/shared';
import { request, type GameSocket } from './net';
import type { WorldModel } from './world';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

let goTo: ((pid: number) => void) | null = null;
let worldRef: WorldModel | null = null;

/** El visor dice cómo volar a una provincia (la escena del mapa). */
export function setPlaceHandler(world: WorldModel, fn: (pid: number) => void) {
  worldRef = world;
  goTo = fn;
}

/** Ir a una provincia: se cierran las ventanas para ver el mapa. */
export function goToPlace(pid: number) {
  document.querySelectorAll('.modal').forEach((m) => {
    if (!m.classList.contains('guide-overlay')) m.remove();
  });
  goTo?.(pid);
}

// --- distancias (para ordenar por cercanía) ---

function anchorXY(world: WorldModel, pid: number): [number, number] | null {
  const a = world.areas.get(pid);
  return a && a.anchor >= 0 ? [a.anchor % MAP_W, Math.floor(a.anchor / MAP_W)] : null;
}

/** Provincia "de casa" del jugador: su capital (o la primera suya). */
function homeOf(world: WorldModel, countryId: number | null): number | null {
  if (countryId === null) return null;
  const c = world.countries.get(countryId);
  return c?.capital ?? [...world.provinces.values()].find((p) => p.countryId === countryId)?.id ?? null;
}

/** Provincias con su reino, ordenadas por cercanía a `from` (o por nombre). */
export function provinceChoices(world: WorldModel, from: number | null) {
  const o = from !== null ? anchorXY(world, from) : null;
  return [...world.provinces.values()]
    .map((p) => {
      const xy = anchorXY(world, p.id);
      const owner = p.countryId !== null ? world.countries.get(p.countryId)?.name ?? '' : 'sin dueño';
      return { id: p.id, label: `${p.name}${p.city && p.city !== p.name ? ` (${p.city})` : ''} — ${owner}`, d: o && xy ? Math.hypot(xy[0] - o[0], xy[1] - o[1]) : 0, name: p.name };
    })
    .sort((a, b) => a.d - b.d || a.name.localeCompare(b.name));
}

// --- buscador del mapa ---

interface Hit {
  icon: string;
  label: string;
  sub: string;
  pid: number;
  key: string;
}

function index(world: WorldModel, mine: number | null, pw: PowersView | null): Hit[] {
  const out: Hit[] = [];
  for (const p of world.provinces.values()) {
    const owner = p.countryId !== null ? world.countries.get(p.countryId)?.name ?? '' : 'sin dueño';
    out.push({ icon: '📍', label: p.name, sub: `provincia · ${owner}`, pid: p.id, key: norm(`${p.name} ${owner}`) });
    if (p.city && p.city !== p.name) out.push({ icon: '🏘', label: p.city, sub: `ciudad de ${p.name} · ${owner}`, pid: p.id, key: norm(`${p.city} ${p.name}`) });
  }
  for (const c of world.countries.values()) {
    if (c.capital === null) continue;
    out.push({ icon: '👑', label: c.name, sub: `reino · capital ${world.provinces.get(c.capital)?.name ?? ''}`, pid: c.capital, key: norm(c.name) });
  }
  // Ejércitos: solo los que el servidor deja ver a este jugador.
  for (const a of world.armies) {
    const c = world.countries.get(a.countryId);
    out.push({ icon: '⚔', label: a.name, sub: `${a.countryId === mine ? 'tu ejército' : `ejército de ${c?.name ?? '¿?'}`} · en ${world.provinces.get(a.province)?.name ?? ''}`, pid: a.province, key: norm(`${a.name} ${c?.name ?? ''}`) });
  }
  // Sedes de las fes.
  const seats = pw?.church ? [{ ...pw.church.authority, mine: true }, ...pw.church.others.map((o) => ({ ...o, mine: false }))] : [];
  for (const f of seats) {
    if (f.seat === null || f.seat === undefined) continue;
    const rel = RELIGIONS.find((r) => r.id === f.religion)?.name ?? f.religion;
    out.push({ icon: '🕯', label: f.seatName, sub: `sede de ${f.faith} (${rel})${f.mine ? ' · tu fe' : ''}`, pid: f.seat, key: norm(`${f.seatName} ${f.faith} ${rel} sede`) });
  }
  // Escenas del mapa (las que ve este jugador).
  for (const m of world.marks) {
    const def = sceneDef(m.scene);
    out.push({ icon: def?.icon ?? '•', label: `${def?.name ?? m.scene} en ${world.provinces.get(m.province)?.name ?? ''}`, sub: `${world.countries.get(m.country)?.name ?? ''} · ${m.label}`, pid: m.province, key: norm(`${def?.name ?? m.scene} ${m.label} ${world.provinces.get(m.province)?.name ?? ''}`) });
  }
  return out;
}

const RECENT_KEY = 'rb-search-recent';
function recent(): Hit[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as Hit[];
  } catch {
    return [];
  }
}
function remember(h: Hit) {
  try {
    const list = [h, ...recent().filter((x) => x.label !== h.label || x.pid !== h.pid)].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    /* */
  }
}

/** Monta el buscador del mapa (arriba a la derecha). */
export function mountMapSearch(root: HTMLElement, socket: GameSocket, world: WorldModel, myCountry: () => number | null) {
  const box = document.createElement('div');
  box.className = 'map-search';
  box.innerHTML = `<button class="ms-open" title="Buscar en el mapa (tecla / o Ctrl+F)">🔍 Buscar</button>
    <div class="ms-panel" hidden><input class="ms-q" placeholder="Provincia, ciudad, reino, ejército…" autocomplete="off" spellcheck="false"><ul class="ms-res"></ul></div>`;
  root.append(box);
  const panel = box.querySelector<HTMLElement>('.ms-panel')!;
  const input = box.querySelector<HTMLInputElement>('.ms-q')!;
  const list = box.querySelector<HTMLElement>('.ms-res')!;
  let pw: PowersView | null = null;
  let hits: Hit[] = [];
  let sel = 0;
  const open = () => {
    panel.hidden = false;
    input.value = '';
    draw();
    input.focus();
    if (!pw) void request<PowersView>(socket, 'powers:get').then((v) => (pw = v)).catch(() => {});
  };
  const close = () => {
    panel.hidden = true;
  };
  const pick = (h: Hit) => {
    remember(h);
    close();
    goToPlace(h.pid);
  };
  const draw = () => {
    const q = norm(input.value);
    if (!q) {
      hits = recent();
      list.innerHTML = hits.length ? `<li class="ms-head">Búsquedas recientes</li>${hits.map((h, i) => row(h, i)).join('')}` : '<li class="ms-head">Escribe el nombre de una provincia, ciudad, reino o ejército.</li>';
    } else {
      const words = q.split(/\s+/);
      const all = index(world, myCountry(), pw);
      hits = all
        .filter((h) => words.every((w) => h.key.includes(w)))
        .sort((a, b) => Number(!norm(a.label).startsWith(words[0])) - Number(!norm(b.label).startsWith(words[0])) || a.label.length - b.label.length)
        .slice(0, 12);
      list.innerHTML = hits.map((h, i) => row(h, i)).join('') || '<li class="ms-head">No hay nada con ese nombre.</li>';
    }
    sel = 0;
    mark();
    list.querySelectorAll<HTMLElement>('[data-i]').forEach((li) => li.addEventListener('mousedown', (e) => {
      e.preventDefault();
      pick(hits[Number(li.dataset.i)]);
    }));
  };
  const row = (h: Hit, i: number) => `<li data-i="${i}"><span class="ms-ico">${h.icon}</span><b>${esc(h.label)}</b><small>${esc(h.sub)}</small></li>`;
  const mark = () => list.querySelectorAll<HTMLElement>('[data-i]').forEach((li) => li.classList.toggle('on', Number(li.dataset.i) === sel));
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') sel = Math.min(hits.length - 1, sel + 1);
    else if (e.key === 'ArrowUp') sel = Math.max(0, sel - 1);
    else if (e.key === 'Enter' && hits[sel]) pick(hits[sel]);
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
    mark();
  });
  input.addEventListener('blur', () => window.setTimeout(close, 150));
  box.querySelector('.ms-open')!.addEventListener('click', () => (panel.hidden ? open() : close()));
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    if ((e.key === '/' && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f')) {
      e.preventDefault();
      open();
    }
  };
  document.addEventListener('keydown', onKey);
  return () => {
    document.removeEventListener('keydown', onKey);
    box.remove();
  };
}

// --- selectores que se filtran escribiendo ---

/** Cualquier selector con muchas opciones lleva encima una caja para filtrarlo. */
export function installSelectFilters() {
  const enhance = (sel: HTMLSelectElement) => {
    if (sel.dataset.filtered || sel.options.length < 10 || sel.closest('.map-search')) return;
    sel.dataset.filtered = '1';
    const inp = document.createElement('input');
    inp.className = 'sel-filter';
    inp.placeholder = '🔍 escribe para filtrar…';
    inp.autocomplete = 'off';
    sel.before(inp);
    inp.addEventListener('input', () => {
      const q = norm(inp.value);
      let first: HTMLOptionElement | null = null;
      for (const o of [...sel.options]) {
        const ok = !q || norm(o.textContent ?? '').includes(q);
        o.hidden = !ok;
        if (ok && !first && o.value) first = o;
      }
      if (q && first && sel.selectedOptions[0]?.hidden) {
        sel.value = first.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  };
  const scan = (root: ParentNode) => root.querySelectorAll?.('select').forEach((s) => enhance(s as HTMLSelectElement));
  scan(document);
  new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) if (n instanceof HTMLElement) {
      if (n.tagName === 'SELECT') enhance(n as HTMLSelectElement);
      else scan(n);
    }
  }).observe(document.body, { childList: true, subtree: true });
}

// --- nombres que llevan al mapa ---

/** Zonas de texto donde los nombres se vuelven enlaces. */
const LINK_AREAS = '.modal-box.gazette, .modal-box.dispatch, .modal-box.turn-action, .dp-chatlog, .modal-box.nation .ns-body, .modal-box.master .act-list, .modal-box.master .ms-res, .th-motive, .th-voice, .modal-box.decisions';
const SKIP = new Set(['A', 'BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'SCRIPT', 'STYLE', 'CANVAS']);

let nameRe: RegExp | null = null;
let nameMap = new Map<string, number>();
let builtFor = '';

function buildNames(world: WorldModel) {
  const sig = `${world.provinces.size}|${world.countries.size}|${[...world.provinces.values()].slice(0, 5).map((p) => p.name).join(',')}`;
  if (sig === builtFor && nameRe) return;
  builtFor = sig;
  nameMap = new Map();
  for (const c of world.countries.values()) if (c.capital !== null && c.name.length >= 3) nameMap.set(c.name, c.capital);
  for (const p of world.provinces.values()) {
    if (p.name.length >= 3) nameMap.set(p.name, p.id);
    if (p.city && p.city.length >= 3 && !nameMap.has(p.city)) nameMap.set(p.city, p.id);
  }
  const names = [...nameMap.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  nameRe = names.length ? new RegExp(`(?<![\\p{L}\\p{N}])(${names.join('|')})(?![\\p{L}\\p{N}])`, 'gu') : null;
}

/** Convierte en enlaces los nombres de sitios dentro de un elemento. */
export function linkifyPlaces(el: HTMLElement) {
  const world = worldRef;
  if (!world) return;
  buildNames(world);
  if (!nameRe) return;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      let p = n.parentElement;
      while (p && p !== el) {
        if (SKIP.has(p.tagName) || p.classList.contains('place-link')) return NodeFilter.FILTER_REJECT;
        p = p.parentElement;
      }
      return n.nodeValue && n.nodeValue.length >= 3 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const t of nodes) {
    const text = t.nodeValue!;
    nameRe.lastIndex = 0;
    if (!nameRe.test(text)) continue;
    nameRe.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let last = 0;
    for (const m of text.matchAll(nameRe)) {
      const pid = nameMap.get(m[1]);
      if (pid === undefined) continue;
      if (m.index! > last) frag.append(text.slice(last, m.index));
      const a = document.createElement('a');
      a.className = 'place-link';
      a.href = '#';
      a.dataset.pid = String(pid);
      a.title = 'Ver en el mapa';
      a.textContent = m[1];
      frag.append(a);
      last = m.index! + m[1].length;
    }
    if (last === 0) continue;
    frag.append(text.slice(last));
    t.replaceWith(frag);
  }
}

/** Vigila las ventanas de texto y convierte los nombres en enlaces; un clic lleva al mapa. */
export function installPlaceLinks() {
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('.place-link');
    if (!a) return;
    e.preventDefault();
    goToPlace(Number(a.dataset.pid));
  });
  let pending = new Set<HTMLElement>();
  let timer = 0;
  const flush = () => {
    timer = 0;
    for (const el of pending) if (el.isConnected) linkifyPlaces(el);
    pending = new Set();
  };
  new MutationObserver((muts) => {
    for (const m of muts) {
      const target = m.target instanceof HTMLElement ? m.target : m.target.parentElement;
      const area = target?.closest<HTMLElement>(LINK_AREAS) ?? (target?.matches?.(LINK_AREAS) ? target : null);
      if (area) pending.add(area);
      for (const n of m.addedNodes) if (n instanceof HTMLElement) n.querySelectorAll<HTMLElement>(LINK_AREAS).forEach((x) => pending.add(x));
    }
    if (pending.size && !timer) timer = window.setTimeout(flush, 120);
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}

/** Lista para elegir destino escribiendo (con provincias extranjeras y su reino, por cercanía). */
export function destinationInput(world: WorldModel, from: number | null, onPick: (pid: number) => void, placeholder = 'Marchar a… (escribe)'): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'dest-pick';
  const id = `dl-${Math.random().toString(36).slice(2)}`;
  const opts = provinceChoices(world, from);
  wrap.innerHTML = `<input list="${id}" placeholder="${esc(placeholder)}" autocomplete="off"><datalist id="${id}">${opts.map((o) => `<option value="${esc(o.label)}"></option>`).join('')}</datalist>`;
  const inp = wrap.querySelector('input')!;
  const choose = () => {
    const v = inp.value.trim();
    if (!v) return;
    const exact = opts.find((o) => o.label === v);
    const q = norm(v);
    const hit = exact ?? opts.find((o) => norm(o.name) === q) ?? opts.find((o) => norm(o.label).includes(q));
    if (hit) {
      onPick(hit.id);
      inp.value = '';
    }
  };
  inp.addEventListener('change', choose);
  inp.addEventListener('keydown', (e) => e.key === 'Enter' && choose());
  return wrap;
}

export { homeOf };
