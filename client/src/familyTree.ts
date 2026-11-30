import { GOODS, kingdomGoods, TRAITS } from '@risk/shared';
import { drawAvatar } from './avatar';
import type { WorldModel } from './world';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

let worldRef: WorldModel | null = null;
/** La ficha de nación pinta el árbol y los bienes con el mundo cargado. */
export function setTreeWorld(w: WorldModel) {
  worldRef = w;
}

/**
 * Árbol genealógico de la casa real: los reyes anteriores, el rey y su
 * consorte, y sus hijos, con las bodas pactadas con otras casas.
 */
export function familyTreeHtml(countryId: number): string {
  const w = worldRef;
  const c = w?.countries.get(countryId);
  const r = c?.ruler;
  if (!w || !c || !r) return '<p class="hint">Este reino no tiene casa real.</p>';
  const marriages = w.diplomacy.treaties.filter((t) => t.kind === 'marriage' && t.spouses && (t.a === countryId || t.b === countryId));
  const spouseOf = (name: string) => {
    for (const t of marriages) {
      const mine = t.a === countryId ? t.spouses![0] : t.spouses![1];
      const theirs = t.a === countryId ? t.spouses![1] : t.spouses![0];
      const other = w.countries.get(t.a === countryId ? t.b : t.a);
      if (mine === name) return `⚭ ${esc(theirs)}, de ${esc(other?.name ?? '?')}`;
    }
    return '';
  };
  const eldest = [...r.heirs].sort((a, b) => b.age - a.age)[0];
  const anc = r.ancestors ?? [];
  return `<div class="ft">
    ${anc.length ? `<div class="ft-anc">${anc.map((a) => `<div class="ft-card ft-old"><b>${esc(a.title)} ${esc(a.name)}</b><small>† ${a.died} · ${a.age} años</small></div>`).join('<div class="ft-line"></div>')}<div class="ft-line"></div></div>` : '<p class="hint">Primera generación de la dinastía.</p>'}
    <div class="ft-couple">
      <div class="ft-card ft-king"><canvas class="ft-portrait" width="64" height="64"></canvas><b>${esc(r.title)} ${esc(r.name)}</b><small>${r.age} años · reina hoy</small></div>
      ${r.consort ? `<span class="ft-ring">⚭</span><div class="ft-card"><b>${esc(r.consort.name)}</b><small>${r.consort.age} años · consorte</small></div>` : '<span class="ft-ring muted">sin consorte</span>'}
    </div>
    ${r.heirs.length ? `<div class="ft-line"></div><div class="ft-kids">${r.heirs.map((h) => `<div class="ft-card ${h === eldest ? 'ft-heir' : ''}"><b>${esc(h.name)}</b><small>${h.age} años${h === eldest ? ' · heredero' : ''}</small>${h.traits?.length ? `<small class="ft-trait">${h.traits.map((t) => esc(TRAITS.find((x) => x.id === t)?.name ?? t)).join(', ')}</small>` : ''}${spouseOf(h.name) ? `<small class="ft-wed">${spouseOf(h.name)}</small>` : ''}</div>`).join('')}</div>` : '<p class="hint">Sin hijos todavía: la sucesión está en el aire.</p>'}
  </div>`;
}

export function mountTreePortrait(root: HTMLElement, countryId: number) {
  const r = worldRef?.countries.get(countryId)?.ruler;
  const cv = root.querySelector<HTMLCanvasElement>('.ft-portrait');
  if (r && cv) drawAvatar(cv, r.avatar, 'idle0', 1);
}

/** Bienes del reino: propios y los que llegan por comercio, con su oro al año. */
export function goodsHtml(countryId: number): string {
  const w = worldRef;
  if (!w) return '';
  const partners = w.diplomacy.treaties.filter((t) => t.kind === 'trade' && (t.a === countryId || t.b === countryId)).map((t) => (t.a === countryId ? t.b : t.a));
  const g = kingdomGoods(countryId, w.provinces.values(), w.goods, partners);
  const KITS: Record<string, string> = { militar: '⚔ Tradición guerrera: Guardia Real, cuartel y un arma legendaria', naval: '⚓ Potencia naval: armada, puerto y un portulano', mercantil: '⚖ Casa de comercio: mercados y joyas', devoto: '⛪ Reino devoto: iglesias y una reliquia sagrada', fortificado: '🏰 Reino fortificado: fortalezas y la Corona de Hierro' };
  const kitC = w.countries.get(countryId)?.startKit;
  const kit = kitC && KITS[kitC] ? `<div class="ns-row" title="Lo que recibió al empezar la partida según su historia. Todos los reinos empiezan con el mismo poder total; el oro compensa las diferencias."><b>Herencia:</b> <span>${KITS[kitC]}</span></div>` : '';
  if (!g.own.length && !g.traded.length) return kit;
  const chip = (id: keyof typeof GOODS) => `<span class="good-chip" title="${GOODS[id].name}">${GOODS[id].icon} ${GOODS[id].name}</span>`;
  return `${kit}<div class="ns-row"><b>Bienes:</b> <span>+${g.gold} de oro al año</span></div>
    <div class="goods">${g.own.map(chip).join('')}</div>
    ${g.traded.length ? `<div class="ns-row"><b>Por comercio:</b></div><div class="goods traded">${g.traded.map(chip).join('')}</div>` : '<p class="ns-note">Una ruta comercial con otro reino trae sus bienes y más oro.</p>'}`;
}

/** El mundo cargado (para la Gaceta y otras ventanas sin acceso directo). */
export function loadedWorld(): WorldModel | null {
  return worldRef;
}
